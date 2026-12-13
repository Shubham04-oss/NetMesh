// New Chat from Here: a new chat holding a saved chat's messages up to one of its replies.
import type { AssistantMessage, Conversation } from "./mock";

/** Only a finished reply Claude Code saved can start a branch. Atlas (cloud) chats have no saved session or reply id. */
export const canBranch = (c: Conversation, m: AssistantMessage) => m.phase === "done" && !!c.sessionId && !!m.messageId;

/**
 * The branch, made from a reply that `canBranch` allows. Claude Code forks the saved chat only when the branch's
 * first message is sent (`fork`), so a branch that is never used leaves nothing behind.
 */
export function branchChat(c: Conversation, m: AssistantMessage, now = Date.now()): Conversation {
  const upTo = c.messages.findIndex((x) => x.id === m.id);
  return {
    id: `c${now}`, title: `${c.title} (branch)`, group: "Today", agentId: c.agentId, preview: c.preview, updated: "now",
    // Steps lose their start time, so the activity panel doesn't list the original chat's tool calls again.
    messages: c.messages.slice(0, upTo + 1).map((x) => (x.role === "assistant" && x.steps ? { ...x, steps: x.steps.map(({ at: _, ...s }) => s) } : x)),
    cwd: c.cwd, model: c.model, effort: c.effort,
    fork: { sessionId: c.sessionId!, at: m.messageId! }, branchedFrom: c.title,
  };
}
