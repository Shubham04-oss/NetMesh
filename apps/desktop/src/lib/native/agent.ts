// Bridge to the local agent sidecar (packages/local-agents, shipped as binaries/oryxa-agent).
import { isTauri } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { Command, type Child } from "@tauri-apps/plugin-shell";
import type { AgentEvent, AgentRequest } from "@netmesh/shared";

/** Local agents run only inside the desktop app. */
export const localAgentsAvailable = isTauri;

let child: Promise<Child> | null = null;
const listeners = new Map<string, (e: AgentEvent) => void>();

function start(): Promise<Child> {
  const cmd = Command.sidecar("binaries/oryxa-agent");
  let buf = "";
  cmd.stdout.on("data", (chunk: string) => {
    buf += chunk;
    for (let nl = buf.indexOf("\n"); nl >= 0; nl = buf.indexOf("\n")) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      try {
        const e = JSON.parse(line) as AgentEvent;
        listeners.get(e.id)?.(e);
      } catch { /* not an event line */ }
    }
  });
  cmd.on("close", () => {
    child = null; // restart on the next ask
    for (const [id, fn] of listeners) fn({ id, type: "error", message: "The local agent stopped unexpectedly." });
    listeners.clear();
  });
  return cmd.spawn();
}

async function send(req: AgentRequest) {
  await (await (child ??= start())).write(JSON.stringify(req) + "\n");
}

/** Ask the local agent about `cwd`. Events stream to `onEvent` until "done" or "error". Returns a cancel function. */
export function askLocalAgent(prompt: string, cwd: string, sessionId: string | undefined, onEvent: (e: AgentEvent) => void): () => void {
  const id = crypto.randomUUID();
  listeners.set(id, (e) => {
    if (e.type === "done" || e.type === "error") listeners.delete(id);
    onEvent(e);
  });
  send({ type: "ask", id, prompt, cwd, sessionId }).catch((err) => listeners.get(id)?.({ id, type: "error", message: String(err) }));
  return () => {
    listeners.delete(id);
    void send({ type: "cancel", id }).catch(() => {});
  };
}

/** Folder picker for the folder a local agent works in. */
export async function pickFolder(): Promise<string | null> {
  const dir = await open({ directory: true, title: "Choose a folder for the agent" });
  return typeof dir === "string" ? dir : null;
}
