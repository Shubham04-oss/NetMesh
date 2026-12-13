// Settings › Account: who is signed in, how they sign in, their password, Sign out, the app version and deleting the account.
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { Password, type SignInMethods } from "@netmesh/shared";
import { AuthError, useAuth } from "../../features/auth";
import { authApi } from "../../features/auth/api";
import { displayName } from "../Sidebar";

const PROVIDERS: Record<string, string> = { GoogleOAuth: "Google", GitHubOAuth: "GitHub", MicrosoftOAuth: "Microsoft", AppleOAuth: "Apple" };

/** The Sign-in list: linked accounts first, as in the design. */
export function methodRows(m: SignInMethods): { name: string; detail: string }[] {
  return [
    ...m.oauth.map((p) => ({ name: PROVIDERS[p] ?? p.replace(/OAuth$/, ""), detail: "Linked" })),
    ...(m.password ? [{ name: "Password", detail: "Set" }] : []),
    ...(m.emailCode ? [{ name: "Code by email", detail: "Sign in without a password" }] : []),
  ];
}

type FieldError = { field: "current" | "next" | "form"; text: string };

/** What's wrong with a change-password form before it's sent, if anything. */
export function passwordProblem(current: string, next: string): FieldError | null {
  if (!current) return { field: "current", text: "Enter your current password." };
  if (!Password.safeParse(next).success) return { field: "next", text: next.length < 10 ? "Use at least 10 characters." : "Use 256 characters or fewer." };
  if (next === current) return { field: "next", text: "Choose a password that’s different from your current one." };
  return null;
}

export const sameEmail = (typed: string, email: string) => typed.trim().toLowerCase() === email.toLowerCase();

function message(e: unknown) {
  if (!(e instanceof AuthError)) return "Something went wrong. Try again.";
  if (e.code === "rate_limited") return "Too many tries. Wait a minute, then try again.";
  return e.message;
}

/** The access token for an account call, or a "sign in again" error. */
async function token(get: () => Promise<string | null>) {
  const t = await get();
  if (!t) throw new AuthError("no_session", "Sign in again, then try again.");
  return t;
}

export function AccountTab() {
  const { user, signOut, getAccessToken, deleteAccount } = useAuth();
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState<string | null>(null);
  const [methods, setMethods] = useState<SignInMethods | null>(null);
  const [methodsError, setMethodsError] = useState("");
  const [deleting, setDeleting] = useState(false);
  // Outside the desktop app (browser dev builds) there is no version to show.
  useEffect(() => { getVersion().then(setVersion, () => {}); }, []);
  const loadMethods = () => {
    setMethodsError("");
    setMethods(null);
    token(getAccessToken).then(authApi.signInMethods).then(setMethods, (e) => setMethodsError(message(e)));
  };
  useEffect(loadMethods, []);
  const name = displayName(user);
  const words = name.trim().split(/\s+/);
  const initials = (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
  return (
    <div className="st-form">
      <div className="st-label"><span>Name</span></div>
      <div className="st-value st-person">
        <span className="st-initials" aria-hidden="true">{initials}</span>
        <span className="trunc" title={name}>{name}</span>
      </div>

      {user?.email && <>
        <div className="st-label"><span>Email</span></div>
        <p className="st-value st-text st-selectable">{user.email}</p>
      </>}

      <div className="st-label"><span id="st-signin">Sign-in</span></div>
      <div className="st-value st-stack" aria-busy={(!methods && !methodsError) || undefined}>
        {methods ? (
          <ul className="st-methods" aria-labelledby="st-signin">
            {methodRows(methods).map((m) => <li key={m.name}><span>{m.name}</span><span className="st-muted">{m.detail}</span></li>)}
          </ul>
        ) : methodsError ? <>
          <p className="st-error" role="alert">Couldn’t load how you sign in. {methodsError}</p>
          <button type="button" className="st-btn" onClick={loadMethods}>Try again</button>
        </> : <span className="st-muted st-text">Loading…</span>}
      </div>

      {methods?.password && <ChangePassword getAccessToken={getAccessToken} />}

      <div className="st-label" />
      <div className="st-value st-stack">
        {/* Signing out unmounts the workspace (AuthGate shows sign-in), so success needs no handling here. */}
        <button type="button" className="st-btn" onClick={() => { setFailed(false); signOut().catch(() => setFailed(true)); }}>Sign out</button>
        {failed && <p className="st-error" role="alert">Couldn’t sign out. Try again.</p>}
      </div>

      {version && <>
        <div className="st-label"><span>Version</span></div>
        <p className="st-value st-text st-muted">Oryxa {version}</p>
      </>}

      <div className="st-label"><span>Danger zone</span></div>
      <div className="st-value st-stack">
        <span className="st-muted st-text">Deletes your Oryxa account and signs you out on every device.</span>
        <button type="button" className="st-btn st-btn-danger" aria-haspopup="dialog" onClick={() => setDeleting(true)}>Delete account…</button>
      </div>

      {deleting && user && <DeleteAccountSheet email={user.email} onClose={() => setDeleting(false)} onDelete={deleteAccount} />}
    </div>
  );
}

/** "Change password…" opens the form in place. Return sends it; Escape or Cancel closes it. */
function ChangePassword({ getAccessToken }: { getAccessToken: () => Promise<string | null> }) {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<FieldError | null>(null);
  const [changed, setChanged] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const currentRef = useRef<HTMLInputElement>(null);
  const nextRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) currentRef.current?.focus(); }, [open]);

  const close = () => {
    setOpen(false); setCurrent(""); setNext(""); setError(null);
    requestAnimationFrame(() => opener.current?.focus());
  };
  const fail = (err: FieldError) => {
    setError(err);
    const el = err.field === "current" ? currentRef.current : err.field === "next" ? nextRef.current : null;
    el?.focus();
    el?.select();
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const problem = passwordProblem(current, next);
    if (problem) return fail(problem);
    setBusy(true);
    setError(null);
    try {
      await authApi.changePassword(await token(getAccessToken), { currentPassword: current, newPassword: next });
      setChanged(true);
      close();
    } catch (x) {
      const code = x instanceof AuthError ? x.code : "";
      fail({ field: code === "wrong_password" ? "current" : code === "password_rejected" ? "next" : "form", text: message(x) });
    } finally {
      setBusy(false);
    }
  };
  const onKey = (e: KeyboardEvent) => {
    // Escape closes the form, not the sheet.
    if (e.key === "Escape" && !busy) { e.preventDefault(); e.stopPropagation(); close(); }
  };
  const err = (field: FieldError["field"]) => error?.field === field ? error.text : null;
  const described = (field: FieldError["field"]) => err(field) ? `st-pw-${field}-err` : undefined;

  return <>
    <div className="st-label"><span>Password</span></div>
    {!open ? (
      <div className="st-value st-stack">
        <button ref={opener} type="button" className="st-btn" onClick={() => { setChanged(false); setOpen(true); }}>Change password…</button>
        {changed && <span className="st-muted st-text" role="status">Password changed.</span>}
      </div>
    ) : (
      <form className="st-value st-stack" aria-label="Change password" aria-busy={busy || undefined} onSubmit={submit} onKeyDown={onKey} noValidate>
        <label className="st-field st-pw">
          <span className="st-muted">Current password</span>
          <input ref={currentRef} className="st-input" type="password" autoComplete="current-password" value={current} readOnly={busy}
            aria-invalid={!!err("current") || undefined} aria-describedby={described("current")}
            onChange={(e) => { setCurrent(e.target.value); setError(null); }} />
        </label>
        {err("current") && <p id="st-pw-current-err" className="st-error" role="alert">{err("current")}</p>}
        <label className="st-field st-pw">
          <span className="st-muted">New password</span>
          <input ref={nextRef} className="st-input" type="password" autoComplete="new-password" placeholder="At least 10 characters" value={next} readOnly={busy}
            aria-invalid={!!err("next") || undefined} aria-describedby={described("next")}
            onChange={(e) => { setNext(e.target.value); setError(null); }} />
        </label>
        {err("next") && <p id="st-pw-next-err" className="st-error" role="alert">{err("next")}</p>}
        {err("form") && <p className="st-error" role="alert">{err("form")}</p>}
        <div className="st-row">
          {/* aria-disabled, not disabled: a disabled button drops focus out of the form mid-request. */}
          <button type="submit" className="st-btn" aria-disabled={busy || undefined}>{busy ? "Changing…" : "Change password"}</button>
          <button type="button" className="st-btn st-btn-quiet" onClick={close} disabled={busy}>Cancel</button>
        </div>
      </form>
    )}
  </>;
}

/** The confirm sheet: Delete stays off until the account's email is typed. Escape or Cancel closes it. */
export function DeleteAccountSheet({ email, onClose, onDelete }: { email: string; onClose: () => void; onDelete: (email: string) => Promise<void> }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    input.current?.focus();
    return () => back?.focus();
  }, []);
  const matches = sameEmail(typed, email);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!matches || busy) return;
    setBusy(true);
    setError("");
    // Success ends the session and AuthGate replaces the workspace, so only a failure lands back here.
    onDelete(typed.trim()).catch((x) => { setBusy(false); setError(message(x)); input.current?.focus(); });
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation(); // the Settings sheet's own keys (Escape, ⌘W, ⌘1–3) wait until this closes
    if (e.key === "Escape") { e.preventDefault(); if (!busy) onClose(); }
    if (e.key === "Tab") { // keep focus inside the sheet
      const els = [...e.currentTarget.querySelectorAll<HTMLElement>("input, button:not(:disabled)")];
      const i = els.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      els[(i + (e.shiftKey ? els.length - 1 : 1)) % els.length]?.focus();
    }
  };
  return (
    <div className="ov" onKeyDown={onKey}>
      <div className="ov-scrim" onClick={() => !busy && onClose()} />
      <form className="cm-dlg ov-glass" role="alertdialog" aria-modal="true" aria-labelledby="st-del-t" aria-describedby="st-del-d"
        aria-busy={busy || undefined} onSubmit={submit} noValidate>
        <h2 id="st-del-t">Delete your account?</h2>
        <p id="st-del-d">This deletes your Oryxa account and signs you out on every device. Chats saved on this Mac stay. This can’t be undone.</p>
        <label htmlFor="st-del-in" className="st-del-label">Type your email to confirm</label>
        <input id="st-del-in" ref={input} className="cm-input" type="email" autoComplete="off" spellCheck={false} placeholder={email}
          value={typed} readOnly={busy} aria-invalid={!!error || undefined} aria-describedby={error ? "st-del-err" : undefined}
          onChange={(e) => { setTyped(e.target.value); setError(""); }} />
        {error && <p id="st-del-err" className="st-error" role="alert">{error}</p>}
        <div className="cm-dlg-row">
          <button type="button" className="ov-btn ov-quiet" style={{ marginLeft: "auto" }} onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="ov-btn cm-delete" disabled={!matches} aria-disabled={busy || undefined}>{busy ? "Deleting…" : "Delete account"}</button>
        </div>
      </form>
    </div>
  );
}
