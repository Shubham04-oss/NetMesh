// Local agent sidecar: reads AgentRequest lines on stdin, writes AgentEvent lines on stdout.
import type { AgentEvent, AgentRequest } from "@netmesh/shared";
import { workspaceAgent } from "./index";
import { toEvents } from "./events";
import { findClaude } from "./claude-path";

const running = new Map<string, AbortController>();
const emit = (e: AgentEvent) => process.stdout.write(JSON.stringify(e) + "\n");

async function ask({ id, prompt, cwd, sessionId, apiKey }: Extract<AgentRequest, { type: "ask" }>) {
  const claude = findClaude();
  if (!claude) return emit({ id, type: "error", message: "Claude Code isn't installed. Install it from claude.com/claude-code, sign in once, then try again." });
  const abortController = new AbortController();
  running.set(id, abortController);
  try {
    const turn = workspaceAgent(prompt, cwd, {
      abortController,
      resume: sessionId,
      pathToClaudeCodeExecutable: claude,
      // Claude Code prefers ANTHROPIC_API_KEY over its own sign-in, so a saved key is what gets billed.
      ...(apiKey ? { env: { ...process.env, ANTHROPIC_API_KEY: apiKey } } : {}),
    });
    for await (const msg of turn) for (const e of toEvents(id, msg, cwd, !!apiKey)) emit(e);
  } catch (err) {
    if (!abortController.signal.aborted) emit({ id, type: "error", message: err instanceof Error ? err.message : String(err) });
  } finally {
    running.delete(id);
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
  }
});
process.stdin.on("end", () => process.exit(0)); // the app quit
