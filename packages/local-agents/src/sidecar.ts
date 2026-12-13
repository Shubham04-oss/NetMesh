// Local agent sidecar: reads AgentRequest lines on stdin, writes AgentEvent lines on stdout.
import { tmpdir } from "node:os";
import { archiveSession, deleteSession, getSessionMessages, listSessions, query, renameSession, type Query, tagSession, unarchiveSession } from "@anthropic-ai/claude-agent-sdk";
import type { AgentEvent, AgentRequest } from "@netmesh/shared";
import { type Approval, workspaceAgent, workspaceOptions } from "./index";
import { eventMapper, ORYXA_TAG, toHistory, toSessions, toStatus, toUsage } from "./events";
import { findClaude } from "./claude-path";

const running = new Map<string, AbortController>();
/** Changes waiting for the user, by `${ask id} ${toolId}`: each settles its canUseTool call with the answer. */
const approvals = new Map<string, (allowed: boolean) => void>();
const emit = (e: AgentEvent) => process.stdout.write(JSON.stringify(e) + "\n");

async function ask({ id, prompt, cwd, sessionId, apiKey, model, effort, fork, access }: Extract<AgentRequest, { type: "ask" }>) {
  const claude = findClaude();
  if (!claude) return emit({ id, type: "error", message: "Claude Code isn't installed. Install it from claude.com/claude-code, sign in once, then try again." });
  const abortController = new AbortController();
  running.set(id, abortController);
  let started: string | undefined;
  /** Shows a change as an "approval" event and waits for the user's answer. Stop, or Claude Code dropping the request, declines it. */
  const approve = (change: Approval, signal: AbortSignal) => new Promise<boolean>((resolve) => {
    const key = `${id} ${change.toolId}`;
    const settle = (allowed: boolean) => {
      if (!approvals.delete(key)) return;
      // After Stop the app no longer listens, and already shows the card declined.
      if (!abortController.signal.aborted) emit({ id, type: "approval_done", toolId: change.toolId, allowed });
      resolve(allowed);
    };
    approvals.set(key, settle);
    for (const s of [signal, abortController.signal]) s.addEventListener("abort", () => settle(false), { once: true });
    if (signal.aborted || abortController.signal.aborted) settle(false);
    else emit({ id, type: "approval", ...change });
  });
  try {
    const turn = workspaceAgent(prompt, cwd, {
      // A branch: a new session holding the saved chat up to the reply it was made from.
      ...(fork ? { resume: fork.sessionId, forkSession: true, resumeSessionAt: fork.at } : { resume: sessionId }),
      model,
      effort,
      pathToClaudeCodeExecutable: claude,
      // Claude Code prefers ANTHROPIC_API_KEY over its own sign-in, so a saved key is what gets billed.
      ...(apiKey ? { env: { ...process.env, ANTHROPIC_API_KEY: apiKey } } : {}),
      ...(access === "ask" ? { approve } : {}),
    });
    // Not passed to the SDK: its own abort only ends Claude Code's stdin and kills it ~2 s later, and in that gap it kept
    // calling tools. interrupt() stops the turn at once; close() then ends the process (SIGTERM, then SIGKILL).
    // A waiting card is declined (approve's own abort listener) and that answer written before the interrupt, so the saved chat says so.
    abortController.signal.addEventListener("abort", () => {
      void Bun.sleep(0).then(() => Promise.race([turn.interrupt(), Bun.sleep(2000)])).catch(() => {}).finally(() => turn.close());
    }, { once: true });
    const toEvents = eventMapper(id, cwd, !!apiKey);
    for await (const msg of turn) {
      if (msg.type === "system" && msg.subtype === "init") started = msg.session_id;
      if (abortController.signal.aborted) continue; // the app already showed the stop
      for (const e of toEvents(msg)) {
        emit(e);
        // Claude Code is still open after the result, so it can say how full the context is (from the last response, no extra API call).
        if (e.type !== "done") continue;
        const u = await Promise.race([turn.getContextUsage({ detail: "summary" }), Bun.sleep(5000)]).catch(() => undefined);
        if (u && u.maxTokens > 0 && !abortController.signal.aborted) emit({ id, type: "context", used: u.totalTokens, max: u.maxTokens });
      }
    }
  } catch (err) {
    if (!abortController.signal.aborted) emit({ id, type: "error", message: err instanceof Error ? err.message : String(err) });
  } finally {
    running.delete(id);
    for (const [key, settle] of approvals) if (key.startsWith(`${id} `)) settle(false); // a turn that ended can't run them
    // Marks the chat as Oryxa's so the chat list shows it. After the turn, when its transcript exists; a failed turn may have none.
    // ponytail: a chat whose first turn never ends (the app quit mid-turn) stays untagged and out of the list.
    if (started && started !== sessionId) await tagSession(started, ORYXA_TAG).catch(() => {});
  }
}

/** Starts Claude Code without a prompt, so nothing reaches the model, runs `fn` once it is up, then ends it. */
async function idle<T>(claude: string, apiKey: string | undefined, fn: (q: Query) => Promise<T>): Promise<T> {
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
    return await Promise.race([fn(q), timeout]);
  } finally {
    clearTimeout(timer);
    stop?.();
    q.close();
  }
}

async function status({ id, apiKey }: Extract<AgentRequest, { type: "status" }>) {
  const claude = findClaude();
  if (!claude) return emit({ id, type: "status", installed: false });
  await answer(id, async () => toStatus(id, claude, await idle(claude, apiKey, (q) => q.initializationResult())));
}

async function usage({ id, apiKey }: Extract<AgentRequest, { type: "usage" }>) {
  const claude = findClaude();
  if (!claude) return emit({ id, type: "usage" });
  // skipBehaviors: only the plan windows, without scanning a week of local transcripts.
  await answer(id, async () => toUsage(id, await idle(claude, apiKey, (q) => q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }))));
}

/** Answers a request about saved chats with `work`'s event, or with its error. */
async function answer(id: string, work: () => Promise<AgentEvent>) {
  try {
    emit(await work());
  } catch (err) {
    emit({ id, type: "error", message: err instanceof Error ? err.message : String(err) });
  }
}

function sessions(req: Extract<AgentRequest, { type: "sessions" | "history" | "rename" | "archive" | "unarchive" | "delete" }>) {
  const { id } = req;
  const ok = (): AgentEvent => ({ id, type: "ok" });
  switch (req.type) {
    case "sessions": return answer(id, async () => ({ id, type: "sessions", sessions: toSessions(await listSessions()) }));
    case "history": return answer(id, async () => ({ id, type: "history", turns: toHistory(id, await getSessionMessages(req.sessionId), req.cwd ?? "/") }));
    case "rename": return answer(id, () => renameSession(req.sessionId, req.title).then(ok));
    case "archive": return answer(id, () => archiveSession(req.sessionId).then(ok));
    case "unarchive": return answer(id, () => unarchiveSession(req.sessionId).then(ok));
    case "delete": return answer(id, () => deleteSession(req.sessionId).then(ok));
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
    else if (req.type === "approve") approvals.get(`${req.id} ${req.toolId}`)?.(req.allow === true); // anything but true declines
    else if (req.type === "status") void status(req);
    else if (req.type === "usage") void usage(req);
    else void sessions(req);
  }
});
process.stdin.on("end", () => process.exit(0)); // the app quit
