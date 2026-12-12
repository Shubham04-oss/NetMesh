import type { AssistantMessage, Approval, ReplyBlock, StepStatus } from "./mock";
import { scriptedTurn } from "./mock";
import {
  ArrowRight, CheckIcon, ChevronRight, CrossSmall, GmailMark, MailIcon, SpinnerIcon, StepGlyph, TickSmall,
} from "./icons";

export const BUSY = ["thinking", "tools", "streaming"];

export type TurnActions = {
  toggleSteps: () => void;
  resume: () => void;
  retry: () => void;
  approve: () => void;
  undo: () => void;
  /** Local agent only: change how it signs in to Claude. */
  reconnect?: () => void;
};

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
  // A finished history turn (Main.dc.html): summary pill, reply, approval card.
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
        {m.reply && <StaticReply blocks={m.reply} />}
        <ApprovalArea m={m} act={act} history />
      </div>
    );
  }
  // A live turn (Chat.dc.html): tool steps, streamed reply, then approval / stopped / error.
  const status = m.stepStatus ?? [];
  const done = ["streaming", "approval", "sent", "stopped", "undone", "done"].includes(ph);
  const open = !done || !!m.open;
  const words = replyWords(m.reply ?? []).slice(0, m.words ?? Infinity);
  const blocks: { bullet: boolean; words: string[] }[] = [];
  for (const w of words) (blocks[w.b] ??= { bullet: !!m.reply?.[w.b].bullet, words: [] }).words.push(w.t);
  const term = m.steps[2]?.term ?? [];
  return (
    <>
      <div className="c-work">
        {done && (
          <button type="button" className="c-chip fadein" aria-expanded={open} aria-controls={`steps-${m.id}`} onClick={act.toggleSteps}>
            <span className="c-moon" aria-hidden="true" />
            {m.prompt ? m.chip ?? "Working…" : scriptedTurn.chipLabel}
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
                const meta = s === "run" && st.term ? "0:0" + Math.min(9, (m.term ?? 0) + 1) : s === "done" ? st.meta ?? "" : "";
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
                    {st.term && (m.term ?? 0) > 0 && (
                      <pre className="c-term fadein">
                        {term.slice(0, m.term).map((line) => <span key={line} className="fadein">{line + "\n"}</span>)}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      {words.length > 0 && ph !== "error" && (
        // Streams word by word; aria-live announces the reply once per block as it grows.
        <div className="msg-body msg-stream" aria-live="polite" aria-busy={ph === "streaming"}>
          {blocks.filter(Boolean).map((b, i) => (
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
      <ApprovalArea m={m} act={act} />
      {ph === "error" && m.error && (
        <div role="alert" className="c-error rise-sm">
          <p><b>{m.error.title}</b> {m.error.body}</p>
          <div className="ap-actions">
            <button type="button" className="btn-ghost" onClick={act.retry}>Try again</button>
            {act.reconnect && <button type="button" className="btn-quiet" onClick={act.reconnect}>Reconnect {m.error.app}</button>}
          </div>
        </div>
      )}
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

function ApprovalArea({ m, act, history }: { m: AssistantMessage; act: TurnActions; history?: boolean }) {
  const a = m.approval;
  if (!a) return null;
  const left = m.undoLeft ?? 8;
  if (m.phase === "approval") return <ApprovalCard a={a} sending={!!m.sending} onApprove={act.approve} history={history} />;
  if (m.phase === "sent") {
    return (
      <>
        <div role="status" className="card c-sent rise-sm">
          <svg className="c-check" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6fd0a0" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5 9.5 17 19 7" /></svg>
          <span style={{ flex: 1, minWidth: 0 }}><b>Sent to {a.recipient}</b><span style={{ color: "var(--ox-ink-muted)" }}> · {a.to}</span></span>
          {left > 0 && (
            <button type="button" className="btn-ghost c-pill-sm" onClick={act.undo}>
              Undo <span style={{ color: "var(--ox-ink-muted)", fontVariantNumeric: "tabular-nums" }}>{left}s</span>
            </button>
          )}
        </div>
        {left < 8 && <p className="rise-sm msg-body" style={{ margin: 0 }}>Sent. I’ll let you know as soon as {a.recipient} replies.</p>}
      </>
    );
  }
  if (m.phase === "undone") {
    return <p role="status" className="rise-sm" style={{ margin: 0, color: "var(--ox-ink-quiet)", fontSize: 14 }}>Unsent. The draft is back in Gmail, untouched.</p>;
  }
  return null;
}

function ApprovalCard({ a, sending, onApprove, history }: { a: Approval; sending: boolean; onApprove: () => void; history?: boolean }) {
  return (
    <article aria-label={`Draft ${a.title[0].toLowerCase()}${a.title.slice(1)}`} id={`approval-${a.id}`} className={`card ap${history ? "" : " rise"}`}>
      <div className="ap-head">
        {history
          ? <span aria-hidden="true" className="ap-icon"><MailIcon /></span>
          : <span aria-hidden="true" className="c-am" style={{ width: 36, height: 36 }}><GmailMark size={17} /></span>}
        <span className="ap-title"><b>{a.title}</b><span>{a.app} · {a.to}</span></span>
        <span className="needs-badge">Needs you</span>
      </div>
      <p className="ap-body">{a.body}</p>
      <div className="ap-actions">
        <button type="button" className="btn-primary pill-lg" onClick={() => !sending && onApprove()} aria-busy={sending}>
          <span className="c-sw" data-on={sending} style={{ justifyItems: "start" }}><span>Approve and send</span><span>Sending</span></span>
          <span className="c-sw" data-on={sending}><ArrowRight className="arrow" /><SpinnerIcon className="spin" /></span>
        </button>
        <button type="button" className="btn-ghost pill-lg">Edit draft</button>
      </div>
    </article>
  );
}
