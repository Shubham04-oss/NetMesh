import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from "react";
import type { Provider } from "./pkce";

// Icons are the inline SVGs from SignIn.dc.html (Pika arrow, eye, eye-off, spinner, Google G).
const Arrow = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M15.17 6C17.27 7.56 19.16 9.37 20.79 11.41C20.93 11.58 21 11.79 21 12M15.17 18C17.27 16.44 19.16 14.63 20.79 12.59C20.93 12.42 21 12.21 21 12M21 12H3" />
  </svg>
);
export const Spinner = () => (
  <svg className="ox-spin" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
    <path d="M12 3a9 9 0 1 0 9 9" />
  </svg>
);
const Eye = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);
const EyeOff = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
    <path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61M14.12 14.12a3 3 0 1 1-4.24-4.24M2 2l20 20" />
  </svg>
);
const Google = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
  </svg>
);
const LAST_PROVIDER = "oryxa.auth.lastProvider";
export const rememberProvider = (p: Provider) => localStorage.setItem(LAST_PROVIDER, p);

// The design offers Google only. The contract also allows GitHubOAuth, MicrosoftOAuth and AppleOAuth:
// add buttons here when the design draws them.
export function GoogleButton({ verb, onPick, disabled }: { verb: "Continue" | "Sign up"; onPick: (p: Provider) => void; disabled?: boolean }) {
  const last = localStorage.getItem(LAST_PROVIDER);
  return (
    <button type="button" className="ox-btn ox-ghost ox-in" style={{ ["--d" as string]: "80ms" }} onClick={() => onPick("GoogleOAuth")} disabled={disabled}>
      <Google />
      {verb} with Google
      {verb === "Continue" && last === "GoogleOAuth" && <span className="ox-ghost-note">Last used</span>}
    </button>
  );
}

export function PrimaryButton({ busy, idle, working, type = "submit", onClick, delay }: { busy: boolean; idle: string; working: string; type?: "submit" | "button"; onClick?: () => void; delay?: number }) {
  return (
    <button
      type={type}
      onClick={onClick}
      className={`ox-btn ox-primary${delay === undefined ? "" : " ox-in"}`}
      style={delay === undefined ? undefined : { ["--d" as string]: `${delay}ms` }}
      data-busy={busy}
      aria-busy={busy}
      aria-disabled={busy}
    >
      <span className="ox-sw">
        <span className="ox-sw-a" aria-hidden={busy}>{idle}</span>
        <span className="ox-sw-b" aria-hidden={!busy}>{working}</span>
      </span>
      <span className="ox-sw" aria-hidden="true">
        <span className="ox-ic ox-sw-a">
          <span className="ox-arr" style={{ display: "flex" }}>
            <Arrow />
          </span>
        </span>
        <span className="ox-ic ox-sw-b">
          <Spinner />
        </span>
      </span>
    </button>
  );
}

type FieldProps = {
  id: string;
  label: ReactNode;
  aside?: ReactNode;
  invalid?: boolean;
  describedBy?: string;
  delay?: number;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "id">;

export function Field({ id, label, aside, invalid, describedBy, delay, ...input }: FieldProps) {
  return (
    <div className={`ox-field${delay === undefined ? "" : " ox-in"}`} style={delay === undefined ? undefined : { ["--d" as string]: `${delay}ms` }}>
      <div className="ox-label">
        <label htmlFor={id}>{label}</label>
        {aside}
      </div>
      <input id={id} className="ox-input" aria-invalid={invalid || undefined} aria-describedby={describedBy} {...input} />
    </div>
  );
}

export function PasswordField({ id, label, aside, invalid, describedBy, delay, children, ...input }: FieldProps & { children?: ReactNode }) {
  const [shown, setShown] = useState(false);
  return (
    <div className={`ox-field${delay === undefined ? "" : " ox-in"}`} style={delay === undefined ? undefined : { ["--d" as string]: `${delay}ms` }}>
      <div className="ox-label">
        <label htmlFor={id}>{label}</label>
        {aside}
      </div>
      <div className="ox-pw">
        <input id={id} className="ox-input" type={shown ? "text" : "password"} aria-invalid={invalid || undefined} aria-describedby={describedBy} {...input} />
        <button type="button" className="ox-pw-toggle" onClick={() => setShown((s) => !s)} aria-label={shown ? "Hide password" : "Show password"} aria-pressed={shown} data-busy={shown}>
          <span className="ox-sw">
            <span className="ox-ic ox-sw-a">
              <Eye />
            </span>
            <span className="ox-ic ox-sw-b">
              <EyeOff />
            </span>
          </span>
        </button>
      </div>
      {children}
    </div>
  );
}

/** Error line that opens under a field group (role=alert so screen readers announce it). */
export function ErrorReveal({ id, message }: { id: string; message: ReactNode | null }) {
  return (
    <div className="ox-reveal" data-on={!!message}>
      <div>
        <p id={id} className="ox-error" role="alert">
          <span className="ox-msg">{message}</span>
        </p>
      </div>
    </div>
  );
}

/** Re-runs the shake animation every time `key` changes to a truthy value. */
export function useShake(trigger: unknown) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (trigger) setN((x) => x + 1);
  }, [trigger]);
  return n > 0 && trigger ? `ox-shake s${n % 2}` : "";
}

/** Six one-digit boxes as in the design: typing advances, Backspace goes back, paste fills all. */
export function CodeInput({ value, onChange, invalid, describedBy, disabled, autoFocus }: { value: string; onChange: (v: string) => void; invalid?: boolean; describedBy?: string; disabled?: boolean; autoFocus?: boolean }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? "");
  const focus = (i: number) => refs.current[Math.max(0, Math.min(5, i))]?.focus();

  const put = (i: number, raw: string) => {
    const typed = raw.replace(/\D/g, "");
    if (typed) onChange((value.slice(0, i) + typed).slice(0, 6));
  };
  // Follow the caret after each change, but only while the user is in the boxes.
  useEffect(() => {
    if (refs.current.includes(document.activeElement as HTMLInputElement)) focus(value.length);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const onKeyDown = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace") {
      e.preventDefault();
      const at = digits[i] ? i : i - 1;
      if (at < 0) return;
      onChange(value.slice(0, at));
    } else if (e.key === "ArrowLeft") focus(i - 1);
    else if (e.key === "ArrowRight") focus(i + 1);
  };
  const onPaste = (i: number, e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    put(i, e.clipboardData.getData("text"));
  };

  return (
    <div role="group" aria-label="6-digit code" aria-describedby={describedBy} className="ox-code">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          className="ox-input"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={i === 0 ? 6 : 1} // the first box takes a whole one-time-code autofill
          autoComplete={i === 0 ? "one-time-code" : "off"}
          aria-label={`Digit ${i + 1} of 6`}
          aria-invalid={invalid || undefined}
          autoFocus={autoFocus && i === 0}
          disabled={disabled}
          value={d}
          onFocus={(e) => {
            if (i > value.length) focus(value.length); // no gaps: always type into the next empty box
            else e.currentTarget.select();
          }}
          onChange={(e) => put(i, e.currentTarget.value.slice(d ? 1 : 0) || e.currentTarget.value)}
          onKeyDown={(e) => onKeyDown(i, e)}
          onPaste={(e) => onPaste(i, e)}
        />
      ))}
    </div>
  );
}

/** Seconds left on a resend cooldown, restartable. */
export function useCooldown(seconds: number) {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until <= now) return;
    const t = setTimeout(() => setNow(Date.now()), 250);
    return () => clearTimeout(t);
  }, [until, now]);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  return {
    left,
    label: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`,
    start: () => {
      const t = Date.now();
      setNow(t);
      setUntil(t + seconds * 1000);
    },
  };
}
