// Turns local agent events into updates of one live assistant message.
import type { AgentEvent } from "@netmesh/shared";
import type { AssistantMessage, ReplyBlock } from "./mock";

/** Splits agent text into paragraphs; "- " and "* " lines become bullets. */
export function toBlocks(text: string): ReplyBlock[] {
  return text.split("\n").map((l) => l.trim()).filter(Boolean)
    .map((l) => (/^[-*] /.test(l) ? { text: l.slice(2), bullet: true } : { text: l }));
}

export function applyAgentEvent(m: AssistantMessage, e: AgentEvent): Partial<AssistantMessage> {
  const steps = m.steps ?? [];
  const status = m.stepStatus ?? [];
  switch (e.type) {
    case "tool":
      return {
        phase: "tools",
        steps: [...steps, { id: e.toolId, icon: "terminal", runLabel: e.label, doneLabel: e.doneLabel, path: e.path, at: m.live ? Date.now() : undefined }], // replayed history has no start time
        stepStatus: [...status, "run"],
        raw: m.raw && m.raw + "\n\n", // text after a tool call starts a new paragraph
      };
    case "tool_done": {
      const i = steps.findIndex((s) => s.id === e.toolId);
      return i < 0 ? {} : { stepStatus: status.map((s, j) => (j === i ? (e.ok ? "done" : "fail") : s)) };
    }
    case "text": // a whole block (Atlas, or a notice Claude Code didn't stream)
    case "delta": { // the next piece of a streamed reply
      const raw = e.type === "text" && m.raw ? `${m.raw}\n\n${e.text}` : (m.raw ?? "") + e.text;
      return { phase: "streaming", raw, reply: toBlocks(raw), words: undefined };
    }
    case "done": {
      const n = steps.length;
      const secs = Math.max(1, Math.round(e.ms / 1000));
      // Suggestions from an earlier run of this turn (Retry) are stale; new ones arrive after "done".
      return { phase: "done", messageId: e.messageId, open: false, chip: n ? `Worked for ${secs}s · ${n} step${n === 1 ? "" : "s"}` : `Worked for ${secs}s`, suggestions: undefined };
    }
    case "context":
      return { context: { used: e.used, max: e.max } };
    case "suggestions":
      return { suggestions: e.items.slice(0, 3) };
    case "error":
      return { phase: "error", error: { title: "The agent couldn’t finish.", body: e.message, app: "Claude" } };
    default:
      return {};
  }
}
