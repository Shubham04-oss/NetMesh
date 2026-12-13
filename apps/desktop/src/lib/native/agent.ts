// Bridge to the local agent sidecar (packages/local-agents, shipped as binaries/oryxa-agent).
import { invoke, isTauri } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { Command, type Child } from "@tauri-apps/plugin-shell";
import type { Access, AgentEvent, AgentRequest, Effort, HistoryTurn, SessionSummary } from "@netmesh/shared";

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

// Optional Anthropic API key, kept in the keychain. Without one the agent uses Claude Code's own sign-in.
const API_KEY = { name: "anthropic_api_key" };
export const loadApiKey = () => invoke<string | null>("load_secret", API_KEY);
export const saveApiKey = (value: string) => invoke<void>("save_secret", { ...API_KEY, value });
export const clearApiKey = () => invoke<void>("clear_secret", API_KEY);

/**
 * Ask the local agent about `cwd`. Events stream to `onEvent` until "error" or the returned cancel function runs; "context" and
 * "suggestions" arrive after "done", so a finished ask keeps listening until the chat's next turn cancels it.
 */
export function askLocalAgent(prompt: string, cwd: string, opts: { sessionId?: string; model?: string; effort?: Effort; fork?: { sessionId: string; at: string }; access?: Access }, onEvent: (e: AgentEvent) => void): () => void {
  const id = crypto.randomUUID();
  let cancelled = false;
  listeners.set(id, (e) => {
    if (e.type === "error") listeners.delete(id);
    onEvent(e);
  });
  loadApiKey()
    .then((apiKey) => cancelled ? undefined : send({ type: "ask", id, prompt, cwd, ...opts, apiKey: apiKey ?? undefined }))
    .catch((err) => listeners.get(id)?.({ id, type: "error", message: String(err) }));
  return () => {
    cancelled = true;
    listeners.delete(id);
    void send({ type: "cancel", id }).catch(() => {});
  };
}

/** The user's answer to an "approval" event; `askId` is the event's `id`. */
export const answerApproval = (askId: string, toolId: string, allow: boolean) => send({ type: "approve", id: askId, toolId, allow });

/** Is Claude Code installed and signed in, and what would an ask be billed to? Costs no usage. Rejects with the sidecar's error. */
export function localAgentStatus(): Promise<Extract<AgentEvent, { type: "status" }>> {
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    listeners.set(id, (e) => {
      listeners.delete(id);
      if (e.type === "status") resolve(e);
      else reject(new Error(e.type === "error" ? e.message : `Unexpected ${e.type} event`));
    });
    loadApiKey()
      .then((apiKey) => send({ type: "status", id, apiKey: apiKey ?? undefined }))
      .catch((err) => listeners.get(id)?.({ id, type: "error", message: String(err) }));
  });
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** Sends one request and resolves with its single answer of type `want`. Rejects with the sidecar's error. */
function call<T extends AgentEvent["type"]>(req: DistributiveOmit<AgentRequest, "id">, want: T): Promise<Extract<AgentEvent, { type: T }>> {
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    listeners.set(id, (e) => {
      listeners.delete(id);
      if (e.type === want) resolve(e as Extract<AgentEvent, { type: T }>);
      else reject(new Error(e.type === "error" ? e.message : `Unexpected ${e.type} event`));
    });
    send({ ...req, id } as AgentRequest).catch((err) => listeners.get(id)?.({ id, type: "error", message: String(err) }));
  });
}

// Oryxa's chats, as Claude Code saved them. These read and change files on disk only; they cost no usage.
export const listChats = (): Promise<SessionSummary[]> => call({ type: "sessions" }, "sessions").then((e) => e.sessions);
export const loadChat = (sessionId: string, cwd?: string): Promise<HistoryTurn[]> => call({ type: "history", sessionId, cwd }, "history").then((e) => e.turns);
export const renameChat = (sessionId: string, title: string) => call({ type: "rename", sessionId, title }, "ok");
export const archiveChat = (sessionId: string) => call({ type: "archive", sessionId }, "ok");
export const unarchiveChat = (sessionId: string) => call({ type: "unarchive", sessionId }, "ok");
export const deleteChat = (sessionId: string) => call({ type: "delete", sessionId }, "ok");

/** How much of the Claude plan's 5-hour and weekly limits is used, with the saved API key. No `windows` when plan limits don't apply. */
export const localAgentUsage = () => loadApiKey().then((apiKey) => call({ type: "usage", apiKey: apiKey ?? undefined }, "usage"));

/** Folder picker for the folder a local agent works in. */
export async function pickFolder(): Promise<string | null> {
  const dir = await open({ directory: true, title: "Choose a folder for the agent" });
  return typeof dir === "string" ? dir : null;
}

/** Shows a file the agent read in Finder. */
export const revealFile = (path: string) => revealItemInDir(path);
