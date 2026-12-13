// What the activity panel shows, worked out from the tool steps of real agent turns in this session.
import type { Conversation, StepStatus, ToolStep } from "./mock";
import { BUSY } from "./Turn";

type Step = ToolStep & { status: StepStatus; chat: Conversation };

/** Steps with a start time: the ones real agent turns made since the app opened. */
const steps = (chats: Conversation[]): Step[] =>
  chats.flatMap((c) => c.messages.flatMap((m) => m.role !== "assistant" || !m.steps ? [] :
    m.steps.flatMap((s, i) => (s.at ? [{ ...s, status: m.stepStatus?.[i] ?? "wait", chat: c }] : []))));

/** A live turn in this chat waits on the user's approval. */
export const needsYou = (c: Conversation) =>
  c.messages.some((m) => m.role === "assistant" && !!m.live && BUSY.includes(m.phase) && !!m.waiting?.length);

/** The run in progress to show: one waiting on the user (`needs`) first, else the latest. Null when nothing runs. */
type Run = { chat: string; step: string; started: number; needs?: boolean };
export function nowRun(chats: Conversation[]): Run | null {
  const runs = chats.flatMap((c) => c.messages.flatMap((m): Run[] => {
    if (m.role !== "assistant" || !m.live || !m.started || !BUSY.includes(m.phase)) return [];
    if (m.waiting?.length) return [{ chat: c.title, step: "Needs you", started: m.started, needs: true }];
    const i = m.stepStatus?.lastIndexOf("run") ?? -1;
    const step = i >= 0 && m.steps?.[i] ? m.steps[i].runLabel : m.phase === "streaming" ? "Writing the answer" : "Thinking";
    return [{ chat: c.title, step, started: m.started }];
  }));
  return runs.sort((a, b) => Number(!!b.needs) - Number(!!a.needs) || b.started - a.started)[0] ?? null;
}

/** Finished tool calls, newest first. */
export function recentSteps(chats: Conversation[], limit = 12) {
  return steps(chats).filter((s) => s.status === "done" || s.status === "fail").sort((a, b) => b.at! - a.at!).slice(0, limit)
    .map((s) => ({ id: s.id, title: s.doneLabel, meta: s.status === "fail" ? `Failed · ${s.chat.title}` : s.chat.title, at: s.at! }));
}

/** Files and folders the agent looked at, newest first, each once. `label` is the path inside the chat's folder. */
export function readFiles(chats: Conversation[]) {
  const seen = new Set<string>();
  return steps(chats).filter((s) => s.path && s.status === "done" && s.path.replace(/\/$/, "") !== s.chat.cwd?.replace(/\/$/, ""))
    .sort((a, b) => b.at! - a.at!)
    .filter((s) => !seen.has(s.path!) && !!seen.add(s.path!))
    .map((s) => {
      const cwd = s.chat.cwd?.replace(/\/$/, "");
      const label = cwd && s.path!.startsWith(cwd + "/") ? s.path!.slice(cwd.length + 1) : s.path!;
      return { path: s.path!, label, chat: s.chat.title, at: s.at! };
    });
}

/** "now", "5m", "2h", "3d". */
export const ago = (at: number, now: number) => {
  const m = Math.floor((now - at) / 60000);
  return m < 1 ? "now" : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
};

/** "0:42", "12:05". */
export const elapsed = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
