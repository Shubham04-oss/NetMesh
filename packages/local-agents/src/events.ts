import { relative } from "node:path";
import type { AccountInfo, ModelInfo, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { AgentEvent } from "@netmesh/shared";

type Input = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Human labels for the read-only tools the workspace agent may use. */
export function toolLabels(name: string, input: Input, cwd: string): { label: string; doneLabel: string } {
  const path = (p: unknown) => relative(cwd, str(p)) || ".";
  switch (name) {
    case "Read": return { label: `Reading ${path(input.file_path)}`, doneLabel: `Read ${path(input.file_path)}` };
    case "Glob": return { label: `Finding files matching ${str(input.pattern)}`, doneLabel: `Found files matching ${str(input.pattern)}` };
    case "Grep": return { label: `Searching for “${str(input.pattern)}”`, doneLabel: `Searched for “${str(input.pattern)}”` };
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
  if (msg.type === "result") {
    if (msg.subtype === "success" && !msg.is_error) return [{ id, type: "done", turns: msg.num_turns, ms: msg.duration_ms }];
    const detail = msg.subtype === "success" ? msg.result : ("errors" in msg ? msg.errors?.join("; ") : "") || msg.subtype;
    return [{ id, type: "error", message: detail || "The agent stopped with an error." }];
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

/**
 * Events for one ask, with the reply streamed: text arrives as "delta" pieces while the model writes, so the whole
 * text block in the finished message is dropped. A message that was never streamed (Claude Code's own notices) keeps it.
 */
export function eventMapper(id: string, cwd: string, usingKey = false) {
  const streamed = new Set<string>();
  return (msg: SDKMessage): AgentEvent[] => {
    if (msg.type === "stream_event") {
      const ev = msg.event;
      if (ev.type === "message_start") streamed.add(ev.message.id);
      return ev.type === "content_block_delta" && ev.delta.type === "text_delta" && ev.delta.text ? [{ id, type: "delta", text: ev.delta.text }] : [];
    }
    const events = toEvents(id, msg, cwd, usingKey);
    return msg.type === "assistant" && streamed.has(msg.message.id) ? events.filter((e) => e.type !== "text") : events;
  };
}
