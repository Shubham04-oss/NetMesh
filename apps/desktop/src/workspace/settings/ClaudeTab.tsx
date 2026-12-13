// Settings > Claude: the Claude Code this Mac runs, who it bills, the optional API key and the plan's usage limits.
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { loadApiKey, localAgentStatus, localAgentUsage, revealFile } from "../../lib/native/agent";
import { openExternal } from "../../lib/native/auth";
import { usageLevel, usedLine, type UsageWindow } from "../../lib/usage";
import { ApiKeyDialog } from "../ApiKeyDialog";
import "./ClaudeTab.css";

type Status = Awaited<ReturnType<typeof localAgentStatus>>;
const Spinner = () => (
  <svg className="spin" width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9" /></svg>
);
const WINDOW_LABEL = { five_hour: "5-hour limit", seven_day: "Weekly limit" } as const;

export function ClaudeTab({ agentName, onKeyChange }: {
  agentName: string;
  /** The API key was saved or removed: `message` is the confirmation to show, and the app should check Claude Code again. */
  onKeyChange?: (message: string) => void;
}) {
  const [status, setStatus] = useState<Status | { error: string } | null>(null);
  const [windows, setWindows] = useState<UsageWindow[] | null>(null);
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [slow, setSlow] = useState(false);
  const [keyOpen, setKeyOpen] = useState(false);
  const run = useRef(0);

  // Runs each time the tab opens and on Check again; usage is never polled.
  const check = useCallback(() => {
    const me = ++run.current;
    const current = () => me === run.current;
    setStatus(null);
    setWindows(null);
    setSlow(false);
    const t = window.setTimeout(() => current() && setSlow(true), 200);
    loadApiKey().then((k) => current() && setHasKey(!!k), () => current() && setHasKey(false));
    localAgentStatus().then((s) => {
      if (!current()) return;
      setStatus(s);
      // Plan limits don't apply to an API key; if the usage call fails the meter just stays hidden.
      if (s.billing === "plan") localAgentUsage().then((u) => current() && setWindows(u.windows ?? null), () => {});
    }, (e: unknown) => current() && setStatus({ error: e instanceof Error ? e.message : String(e) }))
      .finally(() => clearTimeout(t));
  }, []);
  useEffect(check, [check]);

  const btn = (label: string, onClick: () => void) => <button type="button" className="ov-btn ct-btn" onClick={onClick}>{label}</button>;
  const checkAgain = btn("Check again", check);
  const addKey = btn("Add key…", () => setKeyOpen(true));
  const row = (label: string, value: ReactNode, action?: ReactNode) => (
    <div className="ct-row">
      <span className="ct-label">{label}</span>
      <div className="ct-value">{value}</div>
      {action && <div className="ct-action">{action}</div>}
    </div>
  );
  const message = (text: ReactNode, actions: ReactNode) => (
    <div className="ct-message" role="status"><p>{text}</p><div className="ct-actions">{actions}</div></div>
  );

  let body: ReactNode;
  if (!status) {
    const checking = slow && <span className="ct-checking"><Spinner />Checking…</span>;
    body = <>{row("Claude Code", checking)}{row("Signed in as", checking)}{row("Billed to", checking)}</>;
  } else if ("error" in status) {
    body = message(`Couldn’t reach Claude Code. ${status.error}`, checkAgain);
  } else if (!status.installed) {
    body = message("Claude Code isn’t installed on this Mac.",
      <>{btn("Get Claude Code", () => void openExternal("https://claude.com/claude-code"))}{checkAgain}</>);
  } else {
    const path = status.path;
    const account = [status.email, status.organization, status.plan && status.plan[0].toUpperCase() + status.plan.slice(1)].filter(Boolean).join(" · ");
    body = (
      <>
        {row("Claude Code",
          <><span>{status.version ? `Claude Code ${status.version}` : "Claude Code"}</span>{path && <span className="ct-meta ct-path" title={path}>{path}</span>}</>,
          path && btn("Show in Finder", () => void revealFile(path).catch(() => {})))}
        {!status.billing ? message(<>Not signed in. Open Terminal, run <code>claude</code> and sign in, or add an API key.</>, <>{checkAgain}{addKey}</>) : <>
          {account && row("Signed in as", account)}
          {row("Billed to", status.billing === "plan" ? "Your Claude plan" : "Your Anthropic API key")}
          {hasKey !== null && row("API key",
            hasKey ? (status.billing === "apiKey" ? "Added · in use" : "Added") : "Not added",
            hasKey ? btn("Change…", () => setKeyOpen(true)) : addKey)}
          {status.billing === "plan" && windows?.map((w) => <Fragment key={w.kind}>{row(WINDOW_LABEL[w.kind],
            <div className="ct-usage">
              <div className="ct-bar" role="meter" aria-label={WINDOW_LABEL[w.kind]} aria-valuemin={0} aria-valuemax={100}
                aria-valuenow={Math.round(Math.min(100, w.used))} aria-valuetext={usedLine(w)} data-level={usageLevel(w.used)}>
                <span style={{ width: `${Math.min(100, w.used)}%` }} />
              </div>
              <span className="ct-meta">{usedLine(w)}</span>
            </div>)}</Fragment>)}
        </>}
      </>
    );
  }

  return (
    <div className="ct" aria-busy={!status || undefined}>
      {body}
      {/* Over the whole window, not inside the sheet (its open animation would contain a positioned child), and above the sheet. */}
      {keyOpen && createPortal(<div className="st-above"><ApiKeyDialog agentName={agentName} onClose={() => setKeyOpen(false)} onDone={(t) => { onKeyChange?.(t); check(); }} /></div>,
        document.querySelector(".ws") ?? document.body)}
    </div>
  );
}
