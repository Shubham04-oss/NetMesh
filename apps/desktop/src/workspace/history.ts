// Saved chats (Claude Code sessions) shown in the workspace.
import type { HistoryTurn, SessionSummary } from "@netmesh/shared";
import type { AssistantMessage, Conversation, Message } from "./mock";
import { applyAgentEvent } from "./agentTurn";

/** A saved chat in the list. Its messages load when it is opened. */
export function toConversation(s: SessionSummary, agentId: string, now = new Date()): Conversation {
  const at = new Date(s.updated);
  const mins = Math.floor((now.getTime() - s.updated) / 60_000);
  const today = at.toDateString() === now.toDateString();
  const updated = mins < 1 ? "now" : mins < 60 ? `${mins}m` : today ? `${Math.floor(mins / 60)}h`
    : mins < 6 * 24 * 60 ? at.toLocaleDateString(undefined, { weekday: "short" })
    : at.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return { id: s.sessionId, sessionId: s.sessionId, title: s.title, group: today ? "Today" : "Earlier", agentId, preview: "", updated, messages: [], cwd: s.cwd };
}

/** Saved turns as messages: each answer is rebuilt by replaying its events the way they arrived live. */
export function replayTurns(turns: HistoryTurn[]): Message[] {
  return turns.flatMap((t, i): Message[] => {
    let m: AssistantMessage = { id: `h${i}a`, role: "assistant", phase: "thinking", steps: [], stepStatus: [], reply: [], prompt: t.prompt };
    for (const e of t.events) m = { ...m, ...applyAgentEvent(m, e) };
    const n = m.steps?.length ?? 0;
    const end: Partial<AssistantMessage> = n
      // A tool that never answered was cut off by Stop.
      ? { phase: "done", open: false, chip: `${n} step${n === 1 ? "" : "s"}`, stepStatus: m.stepStatus?.map((s) => (s === "run" ? "fail" : s)) }
      : { phase: "done", steps: undefined }; // no tools: shown like any finished reply
    return [{ id: `h${i}u`, role: "user", text: t.prompt }, { ...m, ...end, messageId: t.messageId }];
  });
}
