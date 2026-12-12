// Drives the real sidecar against a fake Claude Code, so Stop is checked without Claude Code installed (CI).
import { afterEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentEvent } from "@netmesh/shared";

// Speaks just enough of Claude Code's stream-json protocol, keeps "working" until it is signalled, and logs what it gets.
const FAKE = `#!${process.execPath}
import { appendFileSync } from "node:fs";
const log = (s) => appendFileSync(process.env.FAKE_LOG, s + "\\n");
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
const tool = (n) => out({ type: "assistant", session_id: "s1", parent_tool_use_id: null, uuid: "u" + n,
  message: { role: "assistant", content: [{ type: "tool_use", id: "t" + n, name: "Read", input: { file_path: process.cwd() + "/f" + n } }] } });
log("pid " + process.pid);
process.on("SIGTERM", () => { log("SIGTERM"); process.exit(0); });
let buf = "";
process.stdin.on("data", (c) => {
  buf += c;
  for (let nl = buf.indexOf("\\n"); nl >= 0; nl = buf.indexOf("\\n")) {
    const m = JSON.parse(buf.slice(0, nl)); buf = buf.slice(nl + 1);
    const ok = (response) => out({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response } });
    if (m.type === "control_request" && m.request.subtype === "initialize") ok({ claude_code_version: "99.0.0", commands: [], models: [] });
    if (m.type === "control_request" && m.request.subtype === "interrupt") { log("interrupt"); ok({}); tool(99); } // a late message the app must not see
    if (m.type === "user") { out({ type: "system", subtype: "init", session_id: "s1", uuid: "u0" }); tool(1); }
  }
});
process.stdin.on("end", () => log("stdin end")); // unlike the real one, stays alive: it has to be killed
setInterval(() => {}, 1000);
`;

let cleanup: () => void = () => {};
afterEach(() => cleanup());

function start() {
  const dir = mkdtempSync(join(tmpdir(), "sidecar-test-"));
  const fake = join(dir, "claude"), log = join(dir, "fake.log");
  writeFileSync(fake, FAKE);
  chmodSync(fake, 0o755);
  const sidecar = Bun.spawn(["bun", join(import.meta.dir, "sidecar.ts")], {
    stdin: "pipe", stdout: "pipe", stderr: "inherit",
    env: { ...process.env, ORYXA_CLAUDE_BIN: fake, FAKE_LOG: log },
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
  return { dir, sidecar, events, send, fakeLog, fakePid };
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
