import { expect, test } from "bun:test";
import type { SDKMessage, SDKSessionInfo, SessionMessage } from "@anthropic-ai/claude-agent-sdk";
import { BAD_KEY, SIGNED_OUT, describeChange, eventMapper, toEvents, toHistory, toSessions, toUsage, toolLabels } from "./events";
import { DECLINED } from "./confine";

const m = (x: unknown) => x as SDKMessage;

test("labels paths relative to the folder", () => {
  expect(toolLabels("Read", { file_path: "/w/src/a.ts" }, "/w")).toEqual({ label: "Reading src/a.ts", doneLabel: "Read src/a.ts", path: "/w/src/a.ts" });
  expect(toolLabels("Grep", { pattern: "login" }, "/w")).toEqual({ label: "Searching for “login”", doneLabel: "Searched for “login”" });
  expect(toolLabels("Glob", { pattern: "*.md", path: "docs" }, "/w").path).toBe("/w/docs");
});

test("labels changes as what was asked, approved or not", () => {
  expect(toolLabels("Edit", { file_path: "/w/src/a.ts" }, "/w")).toEqual({ label: "Editing src/a.ts", doneLabel: "Edit src/a.ts" });
  expect(toolLabels("Write", { file_path: "/w/new.md" }, "/w")).toEqual({ label: "Writing new.md", doneLabel: "Write new.md" });
  expect(toolLabels("Bash", { command: "npm test" }, "/w")).toEqual({ label: "Running npm test", doneLabel: "Run npm test" });
  expect(toolLabels("Bash", { command: "cat <<EOF > x\nhi\nEOF" }, "/w").doneLabel).toBe("Run cat <<EOF > x…");
});

test("describes a change for its approval card", () => {
  expect(describeChange("Edit", { file_path: "/w/a.ts", old_string: "one\ntwo", new_string: "three", replace_all: true }, "/w"))
    .toEqual({ tool: "Edit", summary: "Edit a file, every match", target: "a.ts", preview: "- one\n- two\n+ three" });
  expect(describeChange("Write", { file_path: "/w/missing.md", content: "# Hi" }, "/w")).toEqual({ tool: "Write", summary: "Create a file", target: "missing.md", preview: "# Hi" });
  expect(describeChange("Write", { file_path: import.meta.path, content: "" }, "/").summary).toBe("Replace a file");
  expect(describeChange("Bash", { command: "ls -la" }, "/w")).toEqual({ tool: "Bash", summary: "Run a command", target: "ls -la" });
  // A long change is cut, so the card stays readable.
  const preview = describeChange("Write", { file_path: "/w/big", content: "x\n".repeat(100) }, "/w").preview!;
  expect(preview.split("\n")).toHaveLength(41);
  expect(preview.endsWith("…")).toBe(true);
});

test("maps text, tool use, tool results and results", () => {
  expect(toEvents("1", m({ type: "system", subtype: "init", session_id: "s" }), "/w")).toEqual([{ id: "1", type: "session", sessionId: "s" }]);
  expect(toEvents("1", m({ type: "assistant", message: { content: [
    { type: "text", text: "Hi" }, { type: "tool_use", id: "t1", name: "Glob", input: { pattern: "*.ts" } },
  ] } }), "/w")).toEqual([
    { id: "1", type: "text", text: "Hi" },
    { id: "1", type: "tool", toolId: "t1", label: "Finding files matching *.ts", doneLabel: "Found files matching *.ts" },
  ]);
  expect(toEvents("1", m({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", is_error: true }] } }), "/w"))
    .toEqual([{ id: "1", type: "tool_done", toolId: "t1", ok: false }]);
  expect(toEvents("1", m({ type: "result", subtype: "success", is_error: false, num_turns: 2, duration_ms: 900 }), "/w"))
    .toEqual([{ id: "1", type: "done", turns: 2, ms: 900 }]);
  expect(toEvents("1", m({ type: "result", subtype: "success", is_error: true, result: "Invalid API key" }), "/w"))
    .toEqual([{ id: "1", type: "error", message: "Invalid API key" }]);
  expect(toEvents("1", m({ type: "result", subtype: "error_max_turns", errors: [] }), "/w"))
    .toEqual([{ id: "1", type: "error", message: "error_max_turns" }]);
  expect(toEvents("1", m({ type: "prompt_suggestion", suggestion: " Which file sets the port? " }), "/w"))
    .toEqual([{ id: "1", type: "suggestions", items: ["Which file sets the port?"] }]);
  expect(toEvents("1", m({ type: "prompt_suggestion", suggestion: "  " }), "/w")).toEqual([]);
});

test("explains sign-in failures instead of showing Claude Code's text", () => {
  const authFailed = m({ type: "assistant", error: "authentication_failed", message: { content: [{ type: "text", text: "Not logged in · Please run /login" }] } });
  expect(toEvents("1", authFailed, "/w")).toEqual([{ id: "1", type: "error", message: SIGNED_OUT }]);
  expect(toEvents("1", authFailed, "/w", true)).toEqual([{ id: "1", type: "error", message: BAD_KEY }]);
});

test("streams reply text as deltas and drops the same text from the finished message", () => {
  const map = eventMapper("1", "/w");
  const start = m({ type: "stream_event", event: { type: "message_start", message: { id: "msg1" } } });
  const delta = (text: string) => m({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } } });
  expect(map(start)).toEqual([]);
  expect([...map(delta("Hel")), ...map(delta("lo"))]).toEqual([{ id: "1", type: "delta", text: "Hel" }, { id: "1", type: "delta", text: "lo" }]);
  const finished = m({ type: "assistant", message: { id: "msg1", content: [
    { type: "text", text: "Hello" }, { type: "tool_use", id: "t1", name: "Read", input: { file_path: "/w/a.ts" } },
  ] } });
  expect(map(finished)).toEqual([{ id: "1", type: "tool", toolId: "t1", label: "Reading a.ts", doneLabel: "Read a.ts", path: "/w/a.ts" }]);
  // Claude Code's own notices are never streamed, so their text still shows.
  expect(map(m({ type: "assistant", message: { id: "msg2", content: [{ type: "text", text: "Notice" }] } })))
    .toEqual([{ id: "1", type: "text", text: "Notice" }]);
});

test("lists only Oryxa's chats that aren't archived, newest first", () => {
  const info = (sessionId: string, x: Partial<SDKSessionInfo>): SDKSessionInfo => ({ sessionId, summary: sessionId, lastModified: 0, ...x });
  expect(toSessions([
    info("old", { tag: "oryxa", lastModified: 1, cwd: "/w" }),
    info("mine", { tag: "oryxa", lastModified: 5 }),
    info("terminal", { lastModified: 9 }), // the user's own Claude Code session
    info("other-tag", { tag: "work", lastModified: 9 }),
    info("archived", { tag: "oryxa", lastModified: 9, archived: true }),
    info("unarchived", { tag: "oryxa", lastModified: 3, archived: false }),
  ])).toEqual([
    { sessionId: "mine", title: "mine", updated: 5, cwd: undefined },
    { sessionId: "unarchived", title: "unarchived", updated: 3, cwd: undefined },
    { sessionId: "old", title: "old", updated: 1, cwd: "/w" },
  ]);
});

test("splits a saved transcript into prompts and the events that answered them", () => {
  const msg = (type: "user" | "assistant", content: unknown) => ({ type, message: { role: type, content } }) as SessionMessage;
  expect(toHistory("h", [
    msg("user", "What is here?"),
    msg("assistant", [{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "/w/a.md" } }]),
    msg("user", [{ type: "tool_result", tool_use_id: "t1" }]),
    msg("assistant", [{ type: "text", text: "A readme." }]),
    msg("user", [{ type: "text", text: "[Request interrupted by user]" }]),
    msg("user", [{ type: "text", text: "And now?" }]),
    msg("assistant", [{ type: "text", text: "Still a readme." }]),
  ], "/w")).toEqual([
    { prompt: "What is here?", events: [
      { id: "h", type: "tool", toolId: "t1", label: "Reading a.md", doneLabel: "Read a.md", path: "/w/a.md" },
      { id: "h", type: "tool_done", toolId: "t1", ok: true },
      { id: "h", type: "text", text: "A readme." },
    ] },
    { prompt: "And now?", events: [{ id: "h", type: "text", text: "Still a readme." }] },
  ]);
});

test("a saved chat shows each change it asked about as settled, never as a live card", () => {
  const msg = (type: "user" | "assistant", content: unknown) => ({ type, message: { role: type, content } }) as SessionMessage;
  const use = (id: string, name: string, input: object) => msg("assistant", [{ type: "tool_use", id, name, input }]);
  const result = (tool_use_id: string, content: unknown, is_error?: boolean) => msg("user", [{ type: "tool_result", tool_use_id, content, is_error }]);
  const [turn] = toHistory("h", [
    msg("user", "Tidy up"),
    use("e1", "Edit", { file_path: "/w/a.ts" }), result("e1", "Updated a.ts"),
    use("b1", "Bash", { command: "rm -rf build" }), result("b1", [{ type: "text", text: DECLINED }], true),
    use("b2", "Bash", { command: "npm test" }), result("b2", "Exit code 1", true), // approved, then failed
    use("w1", "Write", { file_path: "/etc/x" }), result("w1", "Denied: that path is outside the folder you were given.", true), // never asked
    use("r1", "Read", { file_path: "/w/a.ts" }), result("r1", "x"),
  ], "/w");
  expect(turn.events.filter((e) => e.type === "approval_done")).toEqual([
    { id: "h", type: "approval_done", toolId: "e1", allowed: true },
    { id: "h", type: "approval_done", toolId: "b1", allowed: false },
    { id: "h", type: "approval_done", toolId: "b2", allowed: true },
  ]);
  expect(turn.events.some((e) => e.type === "approval")).toBe(false);
});

test("maps rate limit events to limit events, in percent and epoch ms", () => {
  const ev = (info: object) => toEvents("1", m({ type: "rate_limit_event", rate_limit_info: info }), "/w");
  expect(ev({ status: "rejected", rateLimitType: "seven_day", utilization: 1, resetsAt: 1797000000 }))
    .toEqual([{ id: "1", type: "limit", status: "rejected", window: "seven_day", used: 100, resetsAt: 1797000000000 }]);
  expect(ev({ status: "allowed" })).toEqual([{ id: "1", type: "limit", status: "allowed", window: "unknown" }]);
});

test("maps plan usage windows; none when plan limits don't apply", () => {
  expect(toUsage("1", { rate_limits: { five_hour: { utilization: 42, resets_at: "2026-12-13T16:30:00Z" }, seven_day: { utilization: null, resets_at: null } } }))
    .toEqual({ id: "1", type: "usage", windows: [{ kind: "five_hour", used: 42, resetsAt: Date.parse("2026-12-13T16:30:00Z") }] });
  expect(toUsage("1", { rate_limits: null })).toEqual({ id: "1", type: "usage" });
});
