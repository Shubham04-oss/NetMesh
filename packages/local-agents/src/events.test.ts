import { expect, test } from "bun:test";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { BAD_KEY, SIGNED_OUT, eventMapper, toEvents, toolLabels } from "./events";

const m = (x: unknown) => x as SDKMessage;

test("labels paths relative to the folder", () => {
  expect(toolLabels("Read", { file_path: "/w/src/a.ts" }, "/w")).toEqual({ label: "Reading src/a.ts", doneLabel: "Read src/a.ts" });
  expect(toolLabels("Grep", { pattern: "login" }, "/w").doneLabel).toBe("Searched for “login”");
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
  expect(map(finished)).toEqual([{ id: "1", type: "tool", toolId: "t1", label: "Reading a.ts", doneLabel: "Read a.ts" }]);
  // Claude Code's own notices are never streamed, so their text still shows.
  expect(map(m({ type: "assistant", message: { id: "msg2", content: [{ type: "text", text: "Notice" }] } })))
    .toEqual([{ id: "1", type: "text", text: "Notice" }]);
});
