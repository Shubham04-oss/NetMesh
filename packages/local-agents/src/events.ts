import { relative, resolve } from "node:path";
import type { AccountInfo, ModelInfo, SDKControlGetUsageResponse, SDKMessage, SDKSessionInfo, SessionMessage } from "@anthropic-ai/claude-agent-sdk";
import type { AgentEvent, HistoryTurn, SessionSummary } from "@netmesh/shared";

type Input = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Human labels for the read-only tools the workspace agent may use. */
export function toolLabels(name: string, input: Input, cwd: string): { label: string; doneLabel: string; path?: string } {
  const path = (p: unknown) => relative(cwd, str(p)) || ".";
  // Glob and Grep name a folder only when they search somewhere other than the working folder.
  const where = str(input.path) ? { path: resolve(cwd, str(input.path)) } : {};
  switch (name) {
    case "Read": return { label: `Reading ${path(input.file_path)}`, doneLabel: `Read ${path(input.file_path)}`, path: resolve(cwd, str(input.file_path)) };
    case "Glob": return { label: `Finding files matching ${str(input.pattern)}`, doneLabel: `Found files matching ${str(input.pattern)}`, ...where };
    case "Grep": return { label: `Searching for “${str(input.pattern)}”`, doneLabel: `Searched for “${str(input.pattern)}”`, ...where };
    default: return { label: `Using ${name}`, doneLabel: `Used ${name}` };
  }
}

export const SIGNED_OUT = "Claude Code isn’t signed in. Open Terminal, run claude and sign in, or choose Reconnect Claude to add an Anthropic API key.";
export const BAD_KEY = "Claude rejected your Anthropic API key. Choose Reconnect Claude to change it, or remove it to use your Claude Code sign-in.";

/** Turns one SDK message into the app's events. Messages the app doesn't show map to []. `usingKey`: the turn runs on the user's API key. */
export function toEvents(id: string, msg: SDKMessage, cwd: string, usingKey = false): AgentEvent[] {
  if (msg.type === "system" && msg.subtype === "init") return [{ id, type: "session", sessionId: msg.session_id }];
  if (msg.type === "assistant") {
    // Claude Code's own text ("Not logged in · Please run /login") means nothing inside Oryxa.
    if (msg.error === "authentication_failed") return [{ id, type: "error", message: usingKey ? BAD_KEY : SIGNED_OUT }];
    return msg.message.content.flatMap((b): AgentEvent[] => {
      if (b.type === "text" && b.text.trim()) return [{ id, type: "text", text: b.text }];
      if (b.type === "tool_use") return [{ id, type: "tool", toolId: b.id, ...toolLabels(b.name, b.input as Input, cwd) }];
      return [];
    });
  }
  if (msg.type === "user" && Array.isArray(msg.message.content)) {
    return msg.message.content.flatMap((b): AgentEvent[] =>
      b.type === "tool_result" ? [{ id, type: "tool_done", toolId: b.tool_use_id, ok: !b.is_error }] : []);
  }
  if (msg.type === "prompt_suggestion") return msg.suggestion.trim() ? [{ id, type: "suggestions", items: [msg.suggestion.trim()] }] : [];
  if (msg.type === "result") {
    if (msg.subtype === "success" && !msg.is_error) return [{ id, type: "done", turns: msg.num_turns, ms: msg.duration_ms }];
    const detail = msg.subtype === "success" ? msg.result : ("errors" in msg ? msg.errors?.join("; ") : "") || msg.subtype;
    return [{ id, type: "error", message: detail || "The agent stopped with an error." }];
  }
  if (msg.type === "rate_limit_event") {
    const { status, rateLimitType, utilization, resetsAt } = msg.rate_limit_info;
    // ponytail: utilization is a 0–1 fraction (Claude Code's ratelimit header) and resetsAt epoch seconds, per Claude Code's docs; the SDK types don't say which.
    return [{ id, type: "limit", status, window: rateLimitType ?? "unknown",
      ...(utilization != null ? { used: utilization * 100 } : {}), ...(resetsAt ? { resetsAt: resetsAt * 1000 } : {}) }];
  }
  return [];
}

/** The "status" answer for Claude Code at `path`, from its initialize response. Never logged: it holds the user's email. */
export function toStatus(id: string, path: string, init: { account: AccountInfo; claude_code_version?: string; models?: ModelInfo[] }): AgentEvent {
  const { email, organization, subscriptionType, tokenSource, apiKeySource } = init.account;
  // With an API key Claude Code reports no email, only tokenSource ("none" when there's no sign-in).
  const signedIn = !!email || (!!tokenSource && tokenSource !== "none");
  const usingKey = !!apiKeySource && apiKeySource !== "none";
  const billing = usingKey ? "apiKey" : signedIn ? "plan" : undefined;
  // Undefined fields vanish when the event is written as JSON.
  const models = init.models?.map((m) => ({ value: m.value, name: m.displayName, description: m.description,
    ...(m.supportsEffort && m.supportedEffortLevels?.length ? { efforts: m.supportedEffortLevels } : {}) }));
  return { id, type: "status", installed: true, path, version: init.claude_code_version, signedIn, email, organization, plan: subscriptionType, billing, models };
}

/** The "usage" answer from Claude Code's experimental usage call: the 5-hour and weekly plan windows it knows. */
export function toUsage(id: string, res: Pick<SDKControlGetUsageResponse, "rate_limits">): AgentEvent {
  const windows = (["five_hour", "seven_day"] as const).flatMap((kind) => {
    const w = res.rate_limits?.[kind];
    if (w?.utilization == null) return [];
    const resetsAt = w.resets_at ? Date.parse(w.resets_at) : NaN;
    return [{ kind, used: w.utilization, ...(Number.isFinite(resetsAt) ? { resetsAt } : {}) }];
  });
  return { id, type: "usage", ...(windows.length ? { windows } : {}) };
}

/**
 * Events for one ask, with the reply streamed: text arrives as "delta" pieces while the model writes, so the whole
 * text block in the finished message is dropped. A message that was never streamed (Claude Code's own notices) keeps it.
 */
export function eventMapper(id: string, cwd: string, usingKey = false) {
  const streamed = new Set<string>();
  let lastReply: string | undefined; // the saved id of the turn's last assistant message: where a branch of this chat starts
  return (msg: SDKMessage): AgentEvent[] => {
    if (msg.type === "stream_event") {
      const ev = msg.event;
      if (ev.type === "message_start") streamed.add(ev.message.id);
      return ev.type === "content_block_delta" && ev.delta.type === "text_delta" && ev.delta.text ? [{ id, type: "delta", text: ev.delta.text }] : [];
    }
    if (msg.type === "assistant" && !msg.parent_tool_use_id) lastReply = msg.uuid;
    const events = toEvents(id, msg, cwd, usingKey).map((e) => (e.type === "done" && lastReply ? { ...e, messageId: lastReply } : e));
    return msg.type === "assistant" && streamed.has(msg.message.id) ? events.filter((e) => e.type !== "text") : events;
  };
}

/** Tag on every session Oryxa starts, so its chat list holds only Oryxa's chats, not the user's other Claude Code sessions. */
export const ORYXA_TAG = "oryxa";

/** Oryxa's chats among Claude Code's saved sessions, newest first. Archived ones are left out. */
export function toSessions(infos: SDKSessionInfo[]): SessionSummary[] {
  return infos.filter((s) => s.tag === ORYXA_TAG && !s.archived)
    .sort((a, b) => b.lastModified - a.lastModified)
    .map((s) => ({ sessionId: s.sessionId, title: s.summary, updated: s.lastModified, cwd: s.cwd }));
}

/** A saved transcript as turns: each prompt the user typed, then the events that answered it, mapped as they were live. */
export function toHistory(id: string, messages: SessionMessage[], cwd: string): HistoryTurn[] {
  const turns: HistoryTurn[] = [];
  for (const m of messages) {
    const content = (m.message as { content?: unknown } | null)?.content;
    if (m.type === "user") {
      const blocks = Array.isArray(content) ? (content as { type: string; text?: string }[]) : [];
      const prompt = typeof content === "string" ? content : blocks.every((b) => b.type === "text") ? blocks.map((b) => b.text).join("\n") : "";
      if (prompt.trim()) {
        if (!prompt.startsWith("[Request interrupted")) turns.push({ prompt, events: [] }); // Claude Code's note when Stop was pressed
        continue;
      }
    }
    if (!Array.isArray(content)) continue;
    const turn = turns.at(-1);
    if (turn && m.type === "assistant" && !m.parent_tool_use_id) turn.messageId = m.uuid;
    // A saved message has the live message's type and content, which is all toEvents reads.
    turn?.events.push(...toEvents(id, m as unknown as SDKMessage, cwd));
  }
  return turns;
}
