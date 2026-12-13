// A change the agent wants to make, waiting for the user (ORY-341). Return approves, Escape denies.
import { useEffect, useRef } from "react";
import type { Approval } from "./mock";
import { RowIcon } from "./icons";

/** How long after the card appears before Return can approve it, so a Return already on its way (the user was typing) can't. */
const ARM_MS = 500;

export function ApprovalCard({ a, agentName, onAnswer }: { a: Approval; agentName: string; onAnswer: (allow: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const armed = useRef(false);
  useEffect(() => {
    // The first waiting card takes focus; one that arrives while another is focused waits its turn.
    if (!document.activeElement?.closest("[data-approval]")) ref.current?.focus();
    const t = window.setTimeout(() => (armed.current = true), ARM_MS);
    return () => clearTimeout(t);
  }, []);
  const answer = (allow: boolean) => {
    onAnswer(allow);
    // This card goes away: focus moves to the next waiting card, or back to the composer.
    requestAnimationFrame(() => (document.querySelector<HTMLElement>("[data-approval]") ?? document.getElementById("ask"))?.focus());
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); answer(false); }
    // On the buttons Return presses the button; on the card it approves, unless Claude Code asked for no one-key approval.
    else if (e.key === "Enter" && e.target === e.currentTarget && !e.repeat && armed.current && !a.defaultToNo) { e.preventDefault(); answer(true); }
  };
  const command = a.tool === "Bash";
  const code = command ? a.target : a.preview;
  const id = `ap-${a.toolId}`;
  return (
    <div ref={ref} tabIndex={-1} role="group" data-approval className="card ap rise-sm" onKeyDown={onKey}
      aria-labelledby={`${id}-title`} aria-describedby={`${id}-hint`}>
      <div className="ap-head">
        <span className="ap-icon" aria-hidden="true"><RowIcon name={command ? "term" : "file"} /></span>
        <span className="ap-title" id={`${id}-title`}>
          <b>{a.summary}</b>
          {!command && <span>{a.target}</span>}
        </span>
        <span className="needs-badge" aria-hidden="true">Needs you</span>
      </div>
      {code && <pre className="c-term" aria-label={command ? "Command" : "Change"}>{code}</pre>}
      <p id={`${id}-hint`} className="sr-only">
        {agentName} is waiting for you. {a.defaultToNo ? "Choose Approve or Deny." : "Press Return to approve or Escape to deny."}
      </p>
      <div className="ap-actions">
        <button type="button" className="btn-primary pill-lg" onClick={() => answer(true)}>Approve</button>
        <button type="button" className="btn-ghost pill-lg" onClick={() => answer(false)}>Deny</button>
      </div>
    </div>
  );
}
