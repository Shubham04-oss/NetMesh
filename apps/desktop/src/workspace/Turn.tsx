import type { Approval, AssistantMessage, ReplyBlock, StepStatus } from "./mock";
import { Markdown } from "./Markdown";
import { ApprovalCard } from "./Approval";
import { COMMANDS } from "../lib/commands";
import { CheckIcon, ChevronRight, CrossSmall, StepGlyph, TickSmall } from "./icons";

export const BUSY = ["thinking", "tools", "streaming"];

export type TurnActions = {
  toggleSteps: () => void;
  resume: () => void;
  retry: () => void;
  /** Local agent only: change how it signs in to Claude. */
  reconnect?: () => void;
  /** New Chat from Here; missing while the chat replies, and on Atlas chats. */
  branch?: () => void;
  /** Answers a change waiting for the user (local agent with "ask" access). */
  approve?: (a: Approval, allow: boolean) => void;
};

/** Under a finished reply. */
function ReplyActions({ m, act }: { m: AssistantMessage; act: TurnActions }) {
  if (m.phase !== "done") return null;
  return (
    <div className="ap-actions">
      <button type="button" className="btn-quiet c-pill-sm" disabled={!act.branch} onClick={act.branch}>{COMMANDS.branch.label}</button>
    </div>
  );
}

/** The reply split into words, in the order they stream. */
export function replyWords(reply: ReplyBlock[]) {
  return reply.flatMap((b, bi) => b.text.split(" ").map((t, i) => ({ b: bi, t: (i ? " " : "") + t })));
}

const SR: Record<StepStatus, string> = { run: ", in progress", done: ", done", fail: ", failed", wait: ", not started" };

export function AssistantTurn({ m, act, agentName }: { m: AssistantMessage; act: TurnActions; agentName: string }) {
  const ph = m.phase;
  if (ph === "thinking") {
    return (
      <div role="status" className="c-thinking fadein">
        <span className="c-moon" aria-hidden="true"><i className="c-orb" /></span>
        <span className="shimmer" data-text="Thinking">Thinking</span>
      </div>
    );
  }
  // A history turn still in progress (Main.dc.html): sphere plus a shimmering line.
  if (m.working) {
    return (
      <div role="status" className="msg-working">
        <span className="sphere" aria-hidden="true" />
        <span className="shimmer" data-text={m.working}>{m.working}</span>
      </div>
    );
  }
  // A finished history turn (Main.dc.html): summary pill and reply.
  if (!m.steps) {
    return (
      <div className="msg-turn">
        {m.summary && (
          <div className="msg-summary">
            <span className="sphere" aria-hidden="true" />
            {m.summary}
            <CheckIcon role="img" aria-label="Done" aria-hidden={undefined} />
          </div>
        )}
        {m.raw ? <div className="msg-body"><Markdown text={m.raw} /></div> : m.reply && <StaticReply blocks={m.reply} />}
        <ReplyActions m={m} act={act} />
      </div>
    );
  }
  // A live turn (Chat.dc.html): tool steps, streamed reply, then stopped / error.
  const status = m.stepStatus ?? [];
  const done = ["streaming", "stopped", "done"].includes(ph);
  const open = !done || !!m.open;
  const words = replyWords(m.reply ?? []).slice(0, m.words ?? Infinity);
  const blocks: { bullet: boolean; words: string[] }[] = [];
  for (const w of words) (blocks[w.b] ??= { bullet: !!m.reply?.[w.b].bullet, words: [] }).words.push(w.t);
  // Agent replies arrive as Markdown in `raw`; `reply` blocks (sample chats) stream word by word.
  const md = m.raw ? <Markdown text={m.raw} streaming={BUSY.includes(ph)} fade /> : null;
  return (
    <>
      <div className="c-work">
        {done && (
          <button type="button" className="c-chip fadein" aria-expanded={open} aria-controls={`steps-${m.id}`} onClick={act.toggleSteps}>
            <span className="c-moon" aria-hidden="true" />
            {m.chip ?? "Working…"}
            <ChevronRight />
          </button>
        )}
        <div id={`steps-${m.id}`} className="c-steps" data-open={open}>
          <div>
            <div role="log" aria-label={`What ${agentName} did`} className="c-log">
              {m.steps.map((st, i) => {
                const s = status[i] ?? "wait";
                if (s === "wait") return null;
                const label = s === "fail" ? st.failLabel ?? st.doneLabel : s === "run" ? st.runLabel : st.doneLabel;
                const answer = st.approved === undefined ? "" : st.approved ? "Approved" : "Declined";
                const meta = [s === "done" ? st.meta : "", answer].filter(Boolean).join(" · ");
                return (
                  <div key={st.id} className="c-step rise-sm" data-s={s}>
                    <span className="c-am">
                      <StepGlyph icon={st.icon} />
                      <i className="c-st" aria-hidden="true" />
                      <i className="c-ok" aria-hidden="true">
                        <span className="c-sw" data-on={s === "fail"}><TickSmall /><CrossSmall /></span>
                      </i>
                    </span>
                    <span>
                      <span className={s === "run" ? "shimmer" : undefined} data-text={label}>{label}</span>
                      <span className="sr-only">{SR[s]}</span>
                    </span>
                    <span className="c-step-meta">{meta}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      {/* Only a turn still running can be answered; settled approvals show on their steps. */}
      {m.live && BUSY.includes(ph) && m.waiting?.map((a) => (
        <ApprovalCard key={a.toolId} a={a} agentName={agentName} onAnswer={(allow) => act.approve?.(a, allow)} />
      ))}
      {(md || words.length > 0) && ph !== "error" && (
        // Streams word by word; aria-live announces the reply once per block as it grows.
        <div className="msg-body msg-stream" aria-live="polite" aria-busy={ph === "streaming"}>
          {md ?? blocks.filter(Boolean).map((b, i) => (
            <p key={i} className={b.bullet ? "bullet" : undefined}>
              {b.bullet && "• "}
              {b.words.map((w, j) => <span key={j} className="w">{w}</span>)}
            </p>
          ))}
          {ph === "stopped" && (
            <div className="c-stopped fadein">
              <span>You stopped {agentName} here.</span>
              <button type="button" className="btn-ghost c-pill-sm" onClick={act.resume}>Continue</button>
            </div>
          )}
        </div>
      )}
      {ph === "error" && m.error && (
        <div role="alert" className="c-error rise-sm">
          <p><b>{m.error.title}</b> {m.error.body}</p>
          <div className="ap-actions">
            <button type="button" className="btn-ghost" onClick={act.retry}>Try again</button>
            {act.reconnect && <button type="button" className="btn-quiet" onClick={act.reconnect}>Reconnect {m.error.app}</button>}
          </div>
        </div>
      )}
      <ReplyActions m={m} act={act} />
    </>
  );
}

function StaticReply({ blocks }: { blocks: ReplyBlock[] }) {
  // Consecutive bullets render as one list, as in the design.
  const out: (ReplyBlock | ReplyBlock[])[] = [];
  for (const b of blocks) {
    const last = out[out.length - 1];
    if (b.bullet && Array.isArray(last)) last.push(b);
    else out.push(b.bullet ? [b] : b);
  }
  return (
    <div className="msg-body">
      {out.map((b, i) => Array.isArray(b)
        ? <ul key={i}>{b.map((li) => <li key={li.text}>{li.text}</li>)}</ul>
        : <p key={i}>{b.text}</p>)}
    </div>
  );
}
