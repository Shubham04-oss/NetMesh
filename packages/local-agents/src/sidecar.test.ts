// Drives the real sidecar against a fake Claude Code, so Stop is checked without Claude Code installed (CI).
import { afterEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentEvent, AgentRequest } from "@netmesh/shared";
import { DECLINED } from "./confine";

// Speaks just enough of Claude Code's stream-json protocol, keeps "working" until it is signalled, and logs what it gets.
// With FAKE_DONE it instead saves a transcript, finishes the turn (then answers the context request with a suggestion) and exits once its input ends.
const SID = "11111111-1111-4111-8111-111111111111";
const FAKE = `#!${process.execPath}
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
const log = (s) => appendFileSync(process.env.FAKE_LOG, s + "\\n");
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
const tool = (n) => out({ type: "assistant", session_id: "${SID}", parent_tool_use_id: null, uuid: "u" + n,
  message: { role: "assistant", content: [{ type: "tool_use", id: "t" + n, name: "Read", input: { file_path: process.cwd() + "/f" + n } }] } });
log("pid " + process.pid);
log("argv " + process.argv.slice(2).join(" "));
process.on("SIGTERM", () => { log("SIGTERM"); process.exit(0); });
let buf = "";
process.stdin.on("data", (c) => {
  buf += c;
  for (let nl = buf.indexOf("\\n"); nl >= 0; nl = buf.indexOf("\\n")) {
    const m = JSON.parse(buf.slice(0, nl)); buf = buf.slice(nl + 1);
    const ok = (response) => out({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response } });
    if (m.type === "control_response" && m.response.request_id === "p1") log("permission " + JSON.stringify(m.response.response ?? m.response));
    if (m.type === "control_request" && m.request.subtype === "initialize") ok({ claude_code_version: "99.0.0", commands: [], models: [] });
    if (m.type === "control_request" && m.request.subtype === "interrupt") { log("interrupt"); ok({}); tool(99); } // a late message the app must not see
    if (m.type === "control_request" && m.request.subtype === "get_context_usage") {
      ok({ totalTokens: 42000, maxTokens: 100000, categories: [] });
      out({ type: "prompt_suggestion", suggestion: "Which file sets the port?", session_id: "${SID}", uuid: "u7" });
      out({ type: "system", subtype: "session_state_changed", state: "idle", sdk_host_only: true, session_id: "${SID}", uuid: "u8" });
    }
    if (m.type === "control_request" && m.request.subtype === "get_usage") ok({ subscription_type: "max", rate_limits_available: true,
      rate_limits: { five_hour: { utilization: 42, resets_at: "2026-12-13T16:30:00Z" }, seven_day: { utilization: 18, resets_at: null } } });
    if (m.type === "user") {
      if (process.env.FAKE_DONE) out({ type: "system", subtype: "session_state_changed", state: "running", sdk_host_only: true, session_id: "${SID}", uuid: "u5" });
      out({ type: "system", subtype: "init", session_id: "${SID}", uuid: "u0" });
      if (JSON.stringify(m).includes("near my limit")) out({ type: "rate_limit_event", session_id: "${SID}", uuid: "u8",
        rate_limit_info: { status: "allowed_warning", rateLimitType: "five_hour", utilization: 0.85, resetsAt: 1797179400 } });
      if (process.env.FAKE_ASK) { // asks permission for one tool call, as Claude Code does before a change
        const { tool, input } = JSON.parse(process.env.FAKE_ASK.replaceAll("$CWD", process.cwd()));
        out({ type: "assistant", session_id: "${SID}", parent_tool_use_id: null, uuid: "u1", message: { role: "assistant", content: [{ type: "tool_use", id: "t1", name: tool, input }] } });
        out({ type: "control_request", request_id: "p1", request: { subtype: "can_use_tool", tool_name: tool, input, tool_use_id: "t1" } });
        continue;
      }
      if (!process.env.FAKE_DONE) { tool(1); continue; }
      const dir = process.env.CLAUDE_CONFIG_DIR + "/projects/-w";
      mkdirSync(dir, { recursive: true });
      writeFileSync(dir + "/${SID}.jsonl", JSON.stringify({ type: "user", sessionId: "${SID}", uuid: "a1", parentUuid: null, cwd: "/w",
        timestamp: "2026-12-01T10:00:00Z", message: { role: "user", content: "hi" } }) + "\\n");
      out({ type: "assistant", session_id: "${SID}", parent_tool_use_id: null, uuid: "u6", message: { id: "msg1", role: "assistant", content: [{ type: "text", text: "Port 8080." }] } });
      out({ type: "result", subtype: "success", is_error: false, num_turns: 1, duration_ms: 5, result: "", session_id: "${SID}", uuid: "u9" });
    }
  }
});
process.stdin.on("end", () => { log("stdin end"); if (process.env.FAKE_DONE) process.exit(0); }); // otherwise, unlike the real one, stays alive: it has to be killed
setInterval(() => {}, 1000);
`;

let cleanup: () => void = () => {};
afterEach(() => cleanup());

function start(env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "sidecar-test-"));
  const fake = join(dir, "claude"), log = join(dir, "fake.log"), config = join(dir, "config");
  writeFileSync(fake, FAKE);
  chmodSync(fake, 0o755);
  const sidecar = Bun.spawn(["bun", join(import.meta.dir, "sidecar.ts")], {
    stdin: "pipe", stdout: "pipe", stderr: "inherit",
    // Saved sessions live under CLAUDE_CONFIG_DIR, so the tests never touch the user's own.
    env: { ...process.env, ORYXA_CLAUDE_BIN: fake, FAKE_LOG: log, CLAUDE_CONFIG_DIR: config, ...env },
  });
  const events: AgentEvent[] = [];
  void (async () => {
    let buf = "";
    for await (const chunk of sidecar.stdout.pipeThrough(new TextDecoderStream())) {
      buf += chunk;
      for (let nl = buf.indexOf("\n"); nl >= 0; nl = buf.indexOf("\n")) { events.push(JSON.parse(buf.slice(0, nl))); buf = buf.slice(nl + 1); }
    }
  })();
  const send = (o: object) => { sidecar.stdin.write(JSON.stringify(o) + "\n"); sidecar.stdin.flush(); };
  const fakeLog = () => (existsSync(log) ? readFileSync(log, "utf8") : "");
  const fakePid = () => Number(/pid (\d+)/.exec(fakeLog())?.[1]);
  cleanup = () => {
    sidecar.kill();
    try { process.kill(fakePid(), "SIGKILL"); } catch {}
    rmSync(dir, { recursive: true, force: true });
  };
  return { dir, config, sidecar, events, send, fakeLog, fakePid };
}

// kill(pid, 0) also succeeds for a zombie, so on Linux check the process state too.
function alive(pid: number) {
  try { process.kill(pid, 0); } catch { return false; }
  try { return !/^\d+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { return true; }
}

async function until(cond: () => boolean, ms = 8000) {
  for (const end = Date.now() + ms; !cond(); await Bun.sleep(50)) if (Date.now() > end) throw new Error("timed out");
}

test("cancel interrupts Claude Code, ends its process and emits nothing more", async () => {
  const { dir, events, send, fakeLog, fakePid } = start();
  send({ type: "ask", id: "a1", prompt: "read everything", cwd: dir });
  await until(() => events.some((e) => e.type === "tool"));
  expect(events.map((e) => e.type)).toEqual(["session", "tool"]);
  const pid = fakePid();
  expect(alive(pid)).toBe(true);

  send({ type: "cancel", id: "a1" });
  await until(() => !alive(pid));
  expect(fakeLog()).toContain("interrupt"); // the turn was stopped, not just left to run out its grace period
  expect(fakeLog()).toContain("SIGTERM"); // and the process was killed, since this fake ignores stdin closing
  await Bun.sleep(200);
  expect(events.map((e) => e.type)).toEqual(["session", "tool"]); // the tool call sent after the interrupt was dropped
}, 15_000);

test("closing the sidecar's stdin (the app quit) ends a running Claude Code", async () => {
  const { dir, sidecar, events, send, fakePid } = start();
  send({ type: "ask", id: "a1", prompt: "read everything", cwd: dir });
  await until(() => events.some((e) => e.type === "tool"));
  const pid = fakePid();
  sidecar.stdin.end();
  expect(await sidecar.exited).toBe(0);
  await until(() => !alive(pid));
}, 15_000);

/** Saves a session transcript the way Claude Code does: one JSON entry per line. */
function saveSession(config: string, sessionId: string, entries: object[]) {
  const dir = join(config, "projects", "-w");
  mkdirSync(dir, { recursive: true });
  let parentUuid: string | null = null;
  const lines = entries.map((e, i) => {
    const line = { sessionId, cwd: "/w", uuid: `${sessionId}-${i}`, parentUuid, timestamp: "2026-12-01T10:00:00Z", ...e };
    parentUuid = line.uuid;
    return JSON.stringify(line);
  });
  writeFileSync(join(dir, `${sessionId}.jsonl`), lines.join("\n") + "\n");
}

/** Sends one request and waits for its answer. */
async function ask(t: ReturnType<typeof start>, req: AgentRequest) {
  t.send(req);
  await until(() => t.events.some((e) => e.id === req.id));
  return t.events.find((e) => e.id === req.id)!;
}

test("a new chat is tagged oryxa when its first turn ends", async () => {
  const t = start({ FAKE_DONE: "1" });
  t.send({ type: "ask", id: "a1", prompt: "hi", cwd: t.dir });
  await until(() => t.events.some((e) => e.type === "done"));
  await until(() => readFileSync(join(t.config, "projects", "-w", `${SID}.jsonl`), "utf8").includes("oryxa"));
  expect(await ask(t, { type: "sessions", id: "l1" })).toMatchObject({ type: "sessions", sessions: [{ sessionId: SID, title: "hi", cwd: "/w" }] });
}, 15_000);

test("lists, loads, renames, archives, unarchives and deletes saved chats", async () => {
  const t = start();
  const A = "22222222-2222-4222-8222-222222222222", B = "33333333-3333-4333-8333-333333333333";
  const user = (content: unknown) => ({ type: "user", message: { role: "user", content } });
  const assistant = (content: unknown) => ({ type: "assistant", message: { id: "m", role: "assistant", content } });
  saveSession(t.config, A, [
    user("What is here?"),
    assistant([{ type: "tool_use", id: "t1", name: "Read", input: { file_path: "/w/a.md" } }]),
    user([{ type: "tool_result", tool_use_id: "t1", content: "x" }]),
    assistant([{ type: "text", text: "A readme." }]),
    { type: "tag", tag: "oryxa" },
  ]);
  saveSession(t.config, B, [user("A terminal chat"), assistant([{ type: "text", text: "Hi" }])]); // not Oryxa's

  expect(await ask(t, { type: "sessions", id: "l1" })).toMatchObject({ sessions: [{ sessionId: A, title: "What is here?", cwd: "/w" }] });
  expect(await ask(t, { type: "history", id: "h1", sessionId: A, cwd: "/w" })).toEqual({ id: "h1", type: "history", turns: [{ prompt: "What is here?", events: [
    { id: "h1", type: "tool", toolId: "t1", label: "Reading a.md", doneLabel: "Read a.md", path: "/w/a.md" },
    { id: "h1", type: "tool_done", toolId: "t1", ok: true },
    { id: "h1", type: "text", text: "A readme." },
  ], messageId: `${A}-3` }] }); // the reply's saved id, so a chat loaded from history can be branched

  expect(await ask(t, { type: "rename", id: "r1", sessionId: A, title: "Readme" })).toEqual({ id: "r1", type: "ok" });
  expect(await ask(t, { type: "sessions", id: "l2" })).toMatchObject({ sessions: [{ sessionId: A, title: "Readme" }] });
  expect(await ask(t, { type: "archive", id: "x1", sessionId: A })).toEqual({ id: "x1", type: "ok" });
  expect(await ask(t, { type: "sessions", id: "l3" })).toMatchObject({ sessions: [] });
  expect(await ask(t, { type: "unarchive", id: "x2", sessionId: A })).toEqual({ id: "x2", type: "ok" });
  expect(await ask(t, { type: "sessions", id: "l4" })).toMatchObject({ sessions: [{ sessionId: A }] });
  expect(await ask(t, { type: "delete", id: "d1", sessionId: A })).toEqual({ id: "d1", type: "ok" });
  expect(await ask(t, { type: "sessions", id: "l5" })).toMatchObject({ sessions: [] });
  // A chat that's gone answers with an error, not silence.
  expect(await ask(t, { type: "delete", id: "d2", sessionId: A })).toMatchObject({ id: "d2", type: "error" });
}, 15_000);

test("after a finished turn, reports how full the context is and the suggested next prompt", async () => {
  const { dir, events, send } = start({ FAKE_DONE: "1" });
  send({ type: "ask", id: "a1", prompt: "where is the port set?", cwd: dir });
  await until(() => events.some((e) => e.type === "suggestions"));
  expect(events.filter((e) => e.type !== "session")).toEqual([
    { id: "a1", type: "text", text: "Port 8080." },
    { id: "a1", type: "done", turns: 1, ms: 5, messageId: "u6" },
    { id: "a1", type: "context", used: 42000, max: 100000 },
    { id: "a1", type: "suggestions", items: ["Which file sets the port?"] },
  ]);
}, 15_000);

test("answers usage from Claude Code's plan windows", async () => {
  const { events, send } = start();
  send({ type: "usage", id: "u1" });
  await until(() => events.length > 0);
  expect(events).toEqual([{ id: "u1", type: "usage", windows: [
    { kind: "five_hour", used: 42, resetsAt: Date.parse("2026-12-13T16:30:00Z") }, { kind: "seven_day", used: 18 },
  ] }]);
}, 15_000);

test("passes rate limit changes during an ask on as limit events", async () => {
  const { dir, events, send } = start();
  send({ type: "ask", id: "a1", prompt: "am I near my limit?", cwd: dir });
  await until(() => events.some((e) => e.type === "tool"));
  expect(events.find((e) => e.type === "limit"))
    .toEqual({ id: "a1", type: "limit", status: "allowed_warning", window: "five_hour", used: 85, resetsAt: 1797179400000 });
}, 15_000);

test("a branch resumes the saved chat as a new session, cut at the reply, and is tagged oryxa", async () => {
  const t = start({ FAKE_DONE: "1" });
  const A = "44444444-4444-4444-8444-444444444444";
  t.send({ type: "ask", id: "b1", prompt: "and then?", cwd: t.dir, fork: { sessionId: A, at: "r7" } });
  await until(() => t.events.some((e) => e.type === "done"));
  const argv = /argv (.*)/.exec(t.fakeLog())?.[1] ?? "";
  expect(argv).toMatch(new RegExp(`--resume[ =]${A}`));
  expect(argv).toContain("--fork-session");
  expect(argv).toMatch(/--resume-session-at[ =]r7/);
  await until(() => readFileSync(join(t.config, "projects", "-w", `${SID}.jsonl`), "utf8").includes("oryxa"));
}, 15_000);

/** An ask with "ask" access whose fake Claude Code asks permission for `tool` with `input` ("$CWD" becomes the folder). */
function askChange(tool: string, input: object) {
  const t = start({ FAKE_ASK: JSON.stringify({ tool, input }) });
  writeFileSync(join(t.dir, "notes.txt"), "a");
  t.send({ type: "ask", id: "a1", prompt: "change it", cwd: t.dir, access: "ask" });
  return { ...t, permission: () => JSON.parse(/permission (.*)/.exec(t.fakeLog())?.[1] ?? "null") };
}

test("ask access: a change waits for the user, and runs once approved", async () => {
  const t = askChange("Edit", { file_path: "$CWD/notes.txt", old_string: "a", new_string: "b" });
  await until(() => t.events.some((e) => e.type === "approval"));
  expect(t.events.find((e) => e.type === "approval"))
    .toEqual({ id: "a1", type: "approval", toolId: "t1", tool: "Edit", summary: "Edit a file", target: "notes.txt", preview: "- a\n+ b" });
  await Bun.sleep(200);
  expect(t.permission()).toBeNull(); // nothing is answered until the user is

  t.send({ type: "approve", id: "a1", toolId: "t1", allow: true });
  await until(() => !!t.permission());
  expect(t.permission()).toMatchObject({ behavior: "allow" });
  expect(t.events.at(-1)).toEqual({ id: "a1", type: "approval_done", toolId: "t1", allowed: true });
  // The change tools are on, and commands run in Claude Code's sandbox: offline, unable to leave it, and never without it.
  const argv = /argv (.*)/.exec(t.fakeLog())?.[1] ?? "";
  expect(argv).toMatch(/--tools[ =]Read,Glob,Grep,Edit,Write,Bash /);
  expect(JSON.parse(/--settings (\{.*\})/.exec(argv)?.[1] ?? "{}").sandbox).toEqual({
    enabled: true, autoAllowBashIfSandboxed: false, allowUnsandboxedCommands: false, network: { strictAllowlist: true }, failIfUnavailable: true,
  });
}, 15_000);

test("ask access: denying tells the agent the user declined, and the turn carries on", async () => {
  const t = askChange("Bash", { command: "rm -rf build", description: "Delete the build folder" });
  await until(() => t.events.some((e) => e.type === "approval"));
  expect(t.events.find((e) => e.type === "approval"))
    .toEqual({ id: "a1", type: "approval", toolId: "t1", tool: "Bash", summary: "Delete the build folder", target: "rm -rf build" });
  t.send({ type: "approve", id: "a1", toolId: "t1", allow: false });
  await until(() => !!t.permission());
  expect(t.permission()).toMatchObject({ behavior: "deny", message: DECLINED });
  expect(t.permission().interrupt).toBeUndefined(); // the agent goes on
  expect(t.events.at(-1)).toEqual({ id: "a1", type: "approval_done", toolId: "t1", allowed: false });
  expect(alive(t.fakePid())).toBe(true);
}, 15_000);

test("ask access: a change outside the folder is denied without asking", async () => {
  const t = askChange("Write", { file_path: "$CWD/../escaped.txt", content: "x" });
  await until(() => !!t.permission());
  expect(t.permission()).toMatchObject({ behavior: "deny", message: expect.stringContaining("outside the folder") });
  expect(t.events.some((e) => e.type === "approval")).toBe(false);
}, 15_000);

test("ask access: Stop while a card waits declines it, then ends the turn", async () => {
  const t = askChange("Edit", { file_path: "$CWD/notes.txt", old_string: "a", new_string: "b" });
  await until(() => t.events.some((e) => e.type === "approval"));
  const pid = t.fakePid();
  t.send({ type: "cancel", id: "a1" });
  await until(() => !alive(pid));
  expect(t.permission()).toMatchObject({ behavior: "deny", message: DECLINED });
  expect(t.fakeLog().indexOf("permission")).toBeLessThan(t.fakeLog().indexOf("interrupt")); // declined first, so the saved chat says so
  expect(t.events.map((e) => e.type)).toEqual(["session", "tool", "approval"]); // nothing after Stop
}, 15_000);
