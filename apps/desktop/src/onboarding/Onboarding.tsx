// First run on this Mac (ui plan §2): name the agent, check Claude Code, choose a folder. Shown between AuthGate and Workspace.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import "../workspace/Workspace.css"; // SetupCard and ApiKeyDialog styles
import "../workspace/settings/Settings.css"; // NameField and AvatarPicker styles
import "./Onboarding.css";
import { agentNameOf, avatarOf, checkAgentName, folderName, loadSettings, saveSettings, truncateMiddle, type Settings } from "../lib/settings";
import { localAgentStatus, localAgentsAvailable, pickFolder } from "../lib/native/agent";
import { openExternal } from "../lib/native/auth";
import { AvatarPicker, NameField } from "../workspace/settings/AgentFields";
import { SetupCard } from "../workspace/Setup";
import { ApiKeyDialog } from "../workspace/ApiKeyDialog";
import { Logo } from "../workspace/icons";
import { Scene } from "./Scene";

type Status = Awaited<ReturnType<typeof localAgentStatus>> | { error: string };
export type Claude =
  | { state: "checking" }
  | { state: "ready"; line: string }
  | { state: "install" }
  | { state: "signin" }
  | { state: "error"; error: string };

export const STEPS = 3;
/** Onboarding shows once per Mac, until it is finished. */
export const needsOnboarding = (s: Settings) => !s.onboarded;

/** Claude Code's status as one of step 2's states; null while the check runs. */
export function claudeOf(status: Status | null): Claude {
  if (!status) return { state: "checking" };
  if ("error" in status) return { state: "error", error: status.error };
  if (!status.installed) return { state: "install" };
  if (!status.billing) return { state: "signin" };
  if (status.billing === "apiKey") return { state: "ready", line: "Using your Anthropic API key" };
  const plan = status.plan ? status.plan[0].toUpperCase() + status.plan.slice(1) : "";
  return { state: "ready", line: [status.email ? `Signed in as ${status.email}` : "Signed in", plan].filter(Boolean).join(" · ") };
}

/** The primary button: Claude Code that isn't ready can be set up later, from the workspace. */
export const primaryLabel = (step: number, claude: Claude) =>
  step === 0 ? "Continue" : step === 1 ? (claude.state === "ready" ? "Continue" : "Set up later") : "Start";

const TIMEOUT = 10_000;
/** The status check, failing after 10s without an answer. */
function checkClaude(): Promise<Status> {
  if (!localAgentsAvailable()) return Promise.resolve({ error: "Claude Code can only be checked in the Oryxa app." });
  let timer = 0;
  return Promise.race([
    localAgentStatus(),
    new Promise<never>((_, reject) => { timer = window.setTimeout(() => reject(new Error("Claude Code didn’t answer.")), TIMEOUT); }),
  ]).then((s): Status => s, (e: unknown) => ({ error: e instanceof Error ? e.message : String(e) })).finally(() => clearTimeout(timer));
}

/** Saves over what is stored now, so nothing else in the settings is lost. */
const save = (patch: Partial<Settings>) => saveSettings({ ...loadSettings(), ...patch });

export function Onboarding({ onDone }: { onDone: () => void }) {
  // Existing users see their current values.
  const [initial] = useState(loadSettings);
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [name, setName] = useState(() => agentNameOf(initial));
  const [typed, setTyped] = useState(name); // what the name field holds right now, for the moon
  const [avatar, setAvatar] = useState(() => avatarOf(initial));
  const [folder, setFolder] = useState(initial.folder);
  const [status, setStatus] = useState<Status | null>(null);
  const [keyOpen, setKeyOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const section = useRef<HTMLElement>(null);
  const claude = claudeOf(status);

  // Only the latest check may answer; `quiet` keeps the current state on screen while it runs.
  const seq = useRef(0);
  const check = useCallback((quiet = false) => {
    const run = ++seq.current;
    if (!quiet) setStatus(null);
    void checkClaude().then((s) => { if (run === seq.current) setStatus(s); });
  }, []);
  useEffect(() => check(), [check]);
  // Back from Terminal or the installer: check again so the fix shows without a click.
  const ready = claude.state === "ready";
  useEffect(() => {
    if (ready) return;
    const onFocus = () => check(true);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [ready, check]);

  const go = (to: number) => { setDir(to > step ? 1 : -1); setStep(to); };
  const next = () => {
    if (leaving) return;
    if (step === 0) {
      // Read the field itself: a name typed and confirmed with Return hasn't reached state yet.
      const input = document.getElementById("ob-name") as HTMLInputElement | null;
      const r = checkAgentName(input?.value ?? name);
      if ("error" in r) return input?.focus(); // the field shows its own error
      save({ agentName: r.name, avatar });
      setName(r.name);
      setTyped(r.name);
      go(1);
    } else if (step === 1) go(2);
    else {
      save({ ...(folder ? { folder } : {}), onboarded: true });
      setLeaving(true);
      window.setTimeout(onDone, 200); // matches the fade-out in Onboarding.css
    }
  };
  const back = () => { if (step > 0 && !leaving) go(step - 1); };

  // Return triggers the primary button and ⌘[ goes back. Capture phase: the field's value is still what was typed.
  const keys = useRef({ next, back });
  keys.current = { next, back };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (keyOpen) return;
      if (e.key === "[" && e.metaKey && !e.altKey && !e.ctrlKey) { e.preventDefault(); keys.current.back(); return; }
      if (e.key !== "Enter" || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const t = e.target as HTMLElement;
      if (t.closest("button, a, textarea")) return; // those keep Return for themselves
      e.preventDefault();
      keys.current.next();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [keyOpen]);

  // Each step focuses its first control.
  useEffect(() => { section.current?.querySelector<HTMLElement>("input, button")?.focus(); }, [step]);

  const chooseFolder = () => pickFolder().then((dir) => dir && setFolder(dir), () => {});

  const shown = step === 0 ? typed.trim() || "Your agent" : name;
  const primary = primaryLabel(step, claude);
  return (
    <div className="ob" data-leaving={leaving || undefined}>
      <div className="ob-drag" data-tauri-drag-region />
      <Scene step={step} name={shown} avatar={avatar} />
      <div className="ob-side">
        <span className="ob-glow" aria-hidden="true" />
        <div className="ob-brand"><Logo /><span aria-hidden="true">oryxa</span></div>
        <main className="ob-main">
          <div className="ob-top">
            <div className="ob-prog" aria-hidden="true">
              {Array.from({ length: STEPS }, (_, i) => <i key={i} data-on={i <= step || undefined} />)}
            </div>
            {step > 0 && (
              <button type="button" className="ob-back" onClick={back} aria-keyshortcuts="Meta+BracketLeft">
                <ArrowIcon back />Back
              </button>
            )}
          </div>
          <p className="sr-only" aria-live="polite">Step {step + 1} of {STEPS}</p>

          <section key={step} ref={section} className="ob-step" style={{ "--from": `${dir * 12}px` } as CSSProperties}
            aria-labelledby="ob-h">
            {step === 0 && <>
              <h1 id="ob-h">Name your agent</h1>
              <p className="ob-lead">It works only for you. You can rename it anytime.</p>
              <div className="ob-field">
                <label htmlFor="ob-name" className="ob-label">Name</label>
                <div onInput={(e) => setTyped((e.target as HTMLInputElement).value)}>
                  <NameField id="ob-name" name={name} onSave={(n) => { setName(n); setTyped(n); }} />
                </div>
              </div>
              <div className="ob-field">
                <span id="ob-avatar" className="ob-label">Avatar</span>
                <AvatarPicker value={avatar} onChange={setAvatar} labelledBy="ob-avatar" />
              </div>
            </>}

            {step === 1 && <>
              <h1 id="ob-h">{name} runs on Claude Code</h1>
              <p className="ob-lead">It uses Claude Code on this Mac and your Claude plan.</p>
              {claude.state === "checking" && (
                <p className="ob-status" role="status"><SpinIcon />Looking for Claude Code…</p>
              )}
              {claude.state === "ready" && (
                <p className="ob-status" role="status"><CheckIcon /><span className="ob-selectable">{claude.line}</span></p>
              )}
              {(claude.state === "install" || claude.state === "signin" || claude.state === "error") && (
                <SetupCard blocker={claude.state} agentName={name} error={claude.state === "error" ? claude.error : undefined}
                  onInstall={() => void openExternal("https://claude.com/claude-code")} onUseKey={() => setKeyOpen(true)}
                  onChooseFolder={() => {}} onCheck={() => check()} />
              )}
            </>}

            {step === 2 && <>
              <h1 id="ob-h">Choose a folder for {name}</h1>
              <p className="ob-lead">{name} reads the files in it to answer you. It can’t change them.</p>
              <div className="ob-folder">
                <button type="button" className="ob-btn" onClick={() => void chooseFolder()}>{folder ? "Change…" : "Choose folder…"}</button>
                {folder
                  ? <span className="ob-folder-text"><span className="trunc">{folderName(folder)}</span><span className="ob-muted" title={folder}>{truncateMiddle(folder)}</span></span>
                  : <span className="ob-muted">You can choose one when you send your first message.</span>}
              </div>
            </>}

            <button type="button" className={primary === "Set up later" ? "ob-primary ob-quiet" : "ob-primary"} onClick={next}>
              {primary}{primary !== "Set up later" && <ArrowIcon />}
            </button>
          </section>
        </main>
      </div>
      {keyOpen && <ApiKeyDialog agentName={name} onClose={() => setKeyOpen(false)} onDone={() => check()} />}
    </div>
  );
}

const ArrowIcon = ({ back = false }: { back?: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true" style={back ? { rotate: "180deg" } : undefined}>
    <path d="M15.17 6C17.27 7.56 19.16 9.37 20.79 11.41C20.93 11.58 21 11.79 21 12M15.17 18C17.27 16.44 19.16 14.63 20.79 12.59C20.93 12.42 21 12.21 21 12M21 12H3" />
  </svg>
);
const SpinIcon = () => (
  <svg className="spin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
    <path d="M12 3a9 9 0 1 0 9 9" />
  </svg>
);
const CheckIcon = () => (
  <svg className="ob-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12.5 9.5 17 19 7" />
  </svg>
);
