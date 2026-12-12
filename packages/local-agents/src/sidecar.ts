// Local agent sidecar: reads AgentRequest lines on stdin, writes AgentEvent lines on stdout.
import { tmpdir } from "node:os";
import { query } from "@anthropic-ai/claude-agent-sdk";
import type { AgentEvent, AgentRequest } from "@netmesh/shared";
import { workspaceAgent, workspaceOptions } from "./index";
import { eventMapper, toStatus } from "./events";
import { findClaude } from "./claude-path";

const running = new Map<string, AbortController>();
const emit = (e: AgentEvent) => process.stdout.write(JSON.stringify(e) + "\n");

async function ask({ id, prompt, cwd, sessionId, apiKey, model, effort }: Extract<AgentRequest, { type: "ask" }>) {
  const claude = findClaude();
  if (!claude) return emit({ id, type: "error", message: "Claude Code isn't installed. Install it from claude.com/claude-code, sign in once, then try again." });
  const abortController = new AbortController();
  running.set(id, abortController);
  try {
    const turn = workspaceAgent(prompt, cwd, {
      resume: sessionId,
      model,
      effort,
      pathToClaudeCodeExecutable: claude,
      // Claude Code prefers ANTHROPIC_API_KEY over its own sign-in, so a saved key is what gets billed.
      ...(apiKey ? { env: { ...process.env, ANTHROPIC_API_KEY: apiKey } } : {}),
    });
    // Not passed to the SDK: its own abort only ends Claude Code's stdin and kills it ~2 s later, and in that gap it kept
    // calling tools. interrupt() stops the turn at once; close() then ends the process (SIGTERM, then SIGKILL).
    abortController.signal.addEventListener("abort", () => {
      void Promise.race([turn.interrupt(), Bun.sleep(2000)]).catch(() => {}).finally(() => turn.close());
    }, { once: true });
    const toEvents = eventMapper(id, cwd, !!apiKey);
    for await (const msg of turn) {
      if (abortController.signal.aborted) continue; // the app already showed the stop
      for (const e of toEvents(msg)) emit(e);
    }
  } catch (err) {
    if (!abortController.signal.aborted) emit({ id, type: "error", message: err instanceof Error ? err.message : String(err) });
  } finally {
    running.delete(id);
  }
}

async function status({ id, apiKey }: Extract<AgentRequest, { type: "status" }>) {
  const claude = findClaude();
  if (!claude) return emit({ id, type: "status", installed: false });
  // A prompt stream that never yields: Claude Code starts and reports its account, and no message reaches the model.
  let stop!: () => void;
  const prompt = (async function* () { await new Promise<void>((r) => (stop = r)); })();
  const q = query({ prompt, options: workspaceOptions(tmpdir(), {
    pathToClaudeCodeExecutable: claude,
    ...(apiKey ? { env: { ...process.env, ANTHROPIC_API_KEY: apiKey } } : {}),
  }) });
  let timer: Timer | undefined;
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Claude Code didn't answer in time.")), 20_000); });
  try {
    emit(toStatus(id, claude, await Promise.race([q.initializationResult(), timeout])));
  } catch (err) {
    emit({ id, type: "error", message: err instanceof Error ? err.message : String(err) });
  } finally {
    clearTimeout(timer);
    stop?.();
    q.close();
  }
}

let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk: string) => {
  buf += chunk;
  for (let nl = buf.indexOf("\n"); nl >= 0; nl = buf.indexOf("\n")) {
    const line = buf.slice(0, nl).trim();
    buf = buf.slice(nl + 1);
    if (!line) continue;
    let req: AgentRequest;
    try { req = JSON.parse(line); } catch { continue; } // only the app writes here; ignore garbage
    if (req.type === "ask") void ask(req);
    else if (req.type === "cancel") running.get(req.id)?.abort();
    else if (req.type === "status") void status(req);
  }
});
process.stdin.on("end", () => process.exit(0)); // the app quit
