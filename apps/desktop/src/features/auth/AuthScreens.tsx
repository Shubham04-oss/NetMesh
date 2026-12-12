import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ForgotPasswordBody, MagicSendBody, ResetPasswordBody, SignInBody, SignUpBody, type AuthResult } from "@netmesh/shared";
import { AuthError, authApi } from "./api";
import { onAuthCallback } from "./native";
import { runOAuth, type Provider } from "./pkce";
import { useAuthStore } from "./session";
import { CodeInput, ErrorReveal, Field, GoogleButton, PasswordField, PrimaryButton, Spinner, rememberProvider, useCooldown, useShake } from "./ui";
import "@fontsource-variable/plus-jakarta-sans";
import "./auth.css";

/* One flow, as in SignIn.dc.html: every page stays mounted in a grid and cross-fades; pages with a
   different scene also swap the picture on the right and burst streaks from its subject. Pages 4-7 are
   not in the design; they cover contract steps (email verification, forgot/reset password, OAuth wait). */
const PAGES = ["sign-in", "sign-up", "code-email", "code-entry", "verify-email", "forgot", "reset", "oauth"] as const;
type Page = (typeof PAGES)[number];
type Scene = "in" | "up" | "code";
const SCENE: Record<Page, Scene> = {
  "sign-in": "in",
  "sign-up": "up",
  "code-email": "code",
  "code-entry": "code",
  "verify-email": "code",
  forgot: "in",
  reset: "in",
  oauth: "in",
};
const SCENE_LABEL: Record<Scene, string> = {
  in: "A tilted spiral galaxy in a dark sky",
  up: "A ring nebula glowing in a dark sky",
  code: "A total eclipse with its corona",
};

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// 64 streaks, fixed per load: angle, delay, length, width, brightness (same generator as the design).
const STREAKS = (() => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: 64 }, (_, i) => ({
    "--a": (i * 360) / 64 + rnd() * 5 + "deg",
    "--d": Math.round(rnd() * 700) + "ms",
    "--l": Math.round(40 + rnd() * 140) + "px",
    "--w": (1 + rnd() * 1.4).toFixed(1) + "px",
    "--o": (0.45 + rnd() * 0.55).toFixed(2),
  }));
})();

function message(e: unknown) {
  if (!(e instanceof AuthError)) return "Something went wrong. Please try again.";
  if (e.code === "unsupported_auth_step") return "This sign-in method needs a step Oryxa doesn’t support yet. Try another way to sign in.";
  if (e.code === "rate_limited") return "Too many tries. Wait a minute, then try again.";
  return e.message;
}
const d = (ms: number) => ({ ["--d" as string]: `${ms}ms` });

/** Fields of `value` that fail `schema`, by top-level key. */
function invalid(schema: { safeParse(v: unknown): { success: boolean; error?: { issues: { path: PropertyKey[] }[] } } }, value: object) {
  const r = schema.safeParse(value);
  return new Set(r.success ? [] : r.error!.issues.map((i) => String(i.path[0])));
}

function useBusy() {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  return [busy, run] as const;
}

type Nav = {
  go: (p: Page) => void;
  done: (r: AuthResult) => Promise<void>;
  oauth: (p: Provider, from: Page) => void;
  email: string;
  setEmail: (e: string) => void;
};

export function AuthScreens() {
  const store = useAuthStore();
  const [page, setPage] = useState<Page>("sign-in");
  const [prevScene, setPrevScene] = useState<Scene | null>(null);
  const [scenic, setScenic] = useState(false);
  const [go, setGo] = useState<"none" | "burst" | "jump">("none");
  const [phase, setPhase] = useState<"idle" | "jump">("idle");
  const [dark, setDark] = useState(false);
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState<{ email: string; token: string } | null>(null);
  const [resetToken, setResetToken] = useState("");
  const [notice, setNotice] = useState<string | null>(() => store.getState().notice);
  const [oauthFrom, setOauthFrom] = useState<Page>("sign-in");
  const oauthAbort = useRef<AbortController | null>(null);
  const headings = useRef<Partial<Record<Page, HTMLHeadingElement | null>>>({});
  const first = useRef(true);

  const nav = (to: Page) => {
    if (to === page) return;
    const change = SCENE[to] !== SCENE[page];
    setScenic(change);
    if (change) {
      setPrevScene(SCENE[page]);
      setGo("burst");
      setTimeout(() => setGo("none"), 1000);
    }
    setPage(to);
  };

  // Move focus into the new page so keyboard and screen-reader users land on the step.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    // Code steps start in the first box; other steps on the heading.
    // A page that swaps the scene stays hidden for 0.55s (see .ox-pages[data-scenic]); wait for it.
    const t = setTimeout(() => {
      const h = headings.current[page];
      const box = h?.parentElement?.querySelector<HTMLInputElement>(".ox-code input");
      (box ?? h)?.focus({ preventScroll: true });
    }, scenic && !reducedMotion() ? 700 : 0);
    return () => clearTimeout(t);
  }, [page]);

  // Password reset links arrive as oryxa://auth/reset?token=...
  useEffect(() => {
    let off = () => {};
    let live = true;
    onAuthCallback((raw) => {
      try {
        const url = new URL(raw);
        const token = url.searchParams.get("token");
        if (url.protocol === "oryxa:" && url.host === "auth" && url.pathname === "/reset" && token) {
          setResetToken(token);
          setPage("reset");
        }
      } catch {
        /* not a URL we handle */
      }
    }).then((f) => (live ? (off = f) : f()));
    return () => {
      live = false;
      off();
    };
  }, []);

  // Light-speed jump into the workspace, then hand the session to the store.
  const done = async (r: AuthResult) => {
    if (r.status === "email_verification_required") {
      setPending({ email: r.email, token: r.pendingAuthenticationToken }); // email may be "": the page falls back to the form's
      nav("verify-email");
      return;
    }
    const quick = reducedMotion();
    setPhase("jump");
    setGo("jump");
    setTimeout(() => setDark(true), quick ? 0 : 1150);
    await new Promise((res) => setTimeout(res, quick ? 300 : 1350));
    try {
      await store.complete(r);
    } catch (e) {
      setPhase("idle");
      setGo("none");
      setDark(false);
      setNotice(message(e));
    }
  };

  const oauth = (provider: Provider, from: Page) => {
    const ctl = new AbortController();
    oauthAbort.current = ctl;
    setOauthFrom(from);
    setNotice(null);
    nav("oauth");
    rememberProvider(provider);
    runOAuth(provider, { signal: ctl.signal })
      .then(done)
      .catch((e) => {
        if (ctl.signal.aborted) return;
        setNotice(message(e));
        setPage(from);
      });
  };

  const ctx: Nav = { go: nav, done, oauth, email, setEmail };
  const cur = SCENE[page];
  const from = phase === "jump" ? cur : (prevScene ?? cur);
  const sceneState = (s: Scene) => (s === cur ? "on" : s === prevScene ? "out" : "idle");
  const pageProps = (p: Page) => {
    const i = PAGES.indexOf(p),
      at = PAGES.indexOf(page);
    return {
      className: "ox-page",
      "data-on": p === page,
      "data-side": i < at ? "before" : i > at ? "after" : "none",
      "aria-hidden": p !== page,
      inert: p !== page,
    };
  };
  const h1 = (p: Page, text: ReactNode, animate = true) => (
    <h1 ref={(el) => void (headings.current[p] = el)} tabIndex={-1} className={animate ? "ox-in" : undefined}>
      {text}
    </h1>
  );

  return (
    <div className="ox-auth" data-phase={phase} data-from={from}>
      <div className="ox-scene" role="img" aria-label={SCENE_LABEL[cur]}>
        {(["in", "up", "code"] as const).map((s) => (
          <div key={s} className={`ox-scn bg-${s}`} data-s={sceneState(s)} />
        ))}
        <Overlay s={sceneState("in")} title="Atlas kept watch" sub={<><em>3 things</em> need you this morning</>} big="One crew. Every ask answered." small="Your team and its agents, in one place." />
        <Overlay s={sceneState("up")} title="Atlas is ready" sub="Say hi once you’re in" big="Hire your first agent in a minute." small="It learns your tools, then gets to work." />
        <Overlay s={sceneState("code")} title="Nothing leaves without a yes" sub="Atlas asks before it acts for you" big="Sign in without a password." small="A fresh code every time, sent to your inbox." />
      </div>

      <div className="ox-side">
        <span className="ox-glow" aria-hidden="true" />
        <div className="ox-brand" aria-label="oryxa">
          <Mark />
          <span aria-hidden="true">oryxa</span>
        </div>

        <main className="ox-pages" data-scenic={scenic}>
          <section {...pageProps("sign-in")}>
            {h1("sign-in", "Welcome back")}
            <SignIn ctx={ctx} notice={notice} clearNotice={() => setNotice(null)} />
          </section>
          <section {...pageProps("sign-up")}>
            {h1("sign-up", "Create your account")}
            <SignUp ctx={ctx} notice={page === "sign-up" ? notice : null} />
          </section>
          <section {...pageProps("code-email")}>
            {h1("code-email", "Sign in with a code")}
            <CodeEmail ctx={ctx} onSent={() => nav("code-entry")} />
          </section>
          <section {...pageProps("code-entry")}>
            {h1("code-entry", "Check your email", false)}
            <CodeEntry key={`${email}:${page === "code-entry"}`} ctx={ctx} active={page === "code-entry"} />
          </section>
          <section {...pageProps("verify-email")}>
            {h1("verify-email", "Verify your email", false)}
            {pending && <VerifyEmail key={pending.token} ctx={ctx} pending={pending} />}
          </section>
          <section {...pageProps("forgot")}>
            {h1("forgot", "Reset your password")}
            <Forgot key={String(page === "forgot")} ctx={ctx} />
          </section>
          <section {...pageProps("reset")}>
            {h1("reset", "Choose a new password")}
            <Reset key={resetToken} ctx={ctx} token={resetToken} onDone={() => setNotice("Password updated. Sign in with your new password.")} />
          </section>
          <section {...pageProps("oauth")}>
            {h1("oauth", "Continue in your browser")}
            <p className="ox-lead ox-in">We opened Google in your browser. Finish signing in there and you’ll come right back here.</p>
            <p className="ox-row ox-in" style={{ ...d(80), justifyContent: "flex-start", alignItems: "center" }} role="status">
              <Spinner /> Waiting for Google…
            </p>
            <button
              type="button"
              className="ox-btn ox-ghost ox-in"
              style={d(120)}
              onClick={() => {
                oauthAbort.current?.abort();
                nav(oauthFrom);
              }}
            >
              Cancel
            </button>
          </section>
        </main>

        <div className="ox-footer">© 2026 oryxa</div>
      </div>

      <div className="ox-warp" data-go={go} aria-hidden="true">
        {go !== "none" && STREAKS.map((s, i) => <i key={i} style={s as React.CSSProperties} />)}
      </div>
      <div className="ox-dark" data-on={dark} aria-hidden="true" />
    </div>
  );
}

function Overlay({ s, title, sub, big, small }: { s: string; title: string; sub: ReactNode; big: string; small: string }) {
  return (
    <div className="ox-ovl" data-s={s} aria-hidden="true">
      <div className="ox-glass">
        <span className="ox-orb" />
        <span>
          <b>{title}</b>
          <small>{sub}</small>
        </span>
      </div>
      <div className="ox-caption">
        <strong>{big}</strong>
        <span>{small}</span>
      </div>
    </div>
  );
}

/** The Orbit mark, as drawn inline in SignIn.dc.html. */
function Mark() {
  return (
    <svg width="22" height="22" viewBox="0 0 150 150" aria-hidden="true">
      <mask id="oxM" maskUnits="userSpaceOnUse" x="-20" y="-20" width="200" height="200">
        <rect x="-20" y="-20" width="200" height="200" fill="#fff" />
        <circle cx="103.56" cy="103.81" r="31" fill="#000" />
      </mask>
      <circle cx="66.6" cy="72.8" r="48.25" fill="none" stroke="#ededed" strokeWidth="28.5" mask="url(#oxM)" />
      <rect x="87.31" y="87.56" width="32.5" height="32.5" fill="#d98e62" />
    </svg>
  );
}

function Notice({ text }: { text: string | null }) {
  return text ? (
    <p className="ox-notice" role="status">
      {text}
    </p>
  ) : null;
}

function SignIn({ ctx, notice, clearNotice }: { ctx: Nav; notice: string | null; clearNotice: () => void }) {
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<ReactNode | null>(null);
  const [bad, setBad] = useState(false);
  const [busy, run] = useBusy();
  const shake = useShake(err);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    clearNotice();
    const fields = invalid(SignInBody, { email: ctx.email, password });
    if (fields.size) {
      setBad(true);
      return setErr(fields.has("email") ? "Enter a valid email address." : "Enter your password.");
    }
    run(async () => {
      setErr(null);
      try {
        await ctx.done(await authApi.signIn({ email: ctx.email, password }));
      } catch (e) {
        const wrong = e instanceof AuthError && e.code === "invalid_credentials";
        setBad(wrong);
        setErr(
          wrong ? (
            <>
              That email and password don’t match. No account yet?{" "}
              <button type="button" className="ox-linkish" onClick={() => ctx.go("sign-up")}>
                Create one
              </button>
            </>
          ) : (
            message(e)
          ),
        );
      }
    });
  };

  return (
    <form className="ox-stack" onSubmit={submit} noValidate>
      <p className="ox-lead ox-in">Sign in to pick up where your agents left off.</p>
      <Notice text={notice} />
      <GoogleButton verb="Continue" onPick={(p) => ctx.oauth(p, "sign-in")} />
      <div className="ox-or ox-fade-in" style={d(120)}>
        or with email
      </div>
      <div className={`ox-stack ${shake}`}>
        <Field id="email" label="Email" delay={150} type="email" inputMode="email" autoComplete="email" placeholder="you@company.com" invalid={bad} describedBy="signin-error" value={ctx.email} onChange={(e) => ctx.setEmail(e.currentTarget.value)} />
        <PasswordField
          id="password"
          label="Password"
          delay={175}
          aside={
            <button type="button" className="ox-linkish ox-muted" onClick={() => ctx.go("code-email")}>
              Email me a code instead
            </button>
          }
          autoComplete="current-password"
          placeholder="Your password"
          invalid={bad}
          describedBy="signin-error"
          value={password}
          onChange={(e) => setPassword(e.currentTarget.value)}
        >
          <ErrorReveal id="signin-error" message={err} />
        </PasswordField>
      </div>
      <PrimaryButton busy={busy} idle="Sign in" working="Signing in" delay={200} />
      <p className="ox-foot ox-fade-in" style={d(240)}>
        New to oryxa?{" "}
        <button type="button" className="ox-linkish" onClick={() => ctx.go("sign-up")}>
          Create an account
        </button>
        <br />
        <button type="button" className="ox-linkish ox-muted" onClick={() => ctx.go("forgot")}>
          Forgot your password?
        </button>
      </p>
    </form>
  );
}

function strength(pw: string) {
  // The design scores 8/12 characters; the contract's minimum is 10, so the steps move up by two.
  const score = !pw ? 0 : Math.min(4, +(pw.length >= 10) + +(pw.length >= 14) + +(/[0-9]/.test(pw) && /[a-zA-Z]/.test(pw)) + +/[^a-zA-Z0-9]/.test(pw));
  const help =
    !pw || pw.length < 10 ? "Use at least 10 characters." : score < 3 ? "Good. A number or a symbol makes it stronger." : score < 4 ? "Strong. One more symbol and it’s very strong." : "Very strong.";
  return { score, help };
}

function NewPassword({ id, value, onChange, invalid: bad, describedBy, delay, label = "Password" }: { id: string; value: string; onChange: (v: string) => void; invalid?: boolean; describedBy?: string; delay?: number; label?: string }) {
  const { score, help } = strength(value);
  return (
    <PasswordField id={id} label={label} delay={delay} autoComplete="new-password" placeholder="At least 10 characters" invalid={bad} describedBy={`${id}-help${describedBy ? " " + describedBy : ""}`} value={value} onChange={(e) => onChange(e.currentTarget.value)}>
      <div className="ox-bars" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <i key={i} data-on={i < score} />
        ))}
      </div>
      <span id={`${id}-help`} className="ox-help" role="status">
        {help}
      </span>
    </PasswordField>
  );
}

function SignUp({ ctx, notice }: { ctx: Nav; notice: string | null }) {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [bad, setBad] = useState<Set<string>>(new Set());
  const [busy, run] = useBusy();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    // The design asks for one "Full name"; the contract takes first and last name.
    const [firstName, ...rest] = name.trim().split(/\s+/);
    const body = { email: ctx.email, password, firstName: firstName || undefined, lastName: rest.join(" ") || undefined };
    const fields = invalid(SignUpBody, body);
    setBad(fields);
    if (fields.size) return setErr(fields.has("email") ? "Enter a valid work email." : "Use at least 10 characters for your password.");
    run(async () => {
      setErr(null);
      try {
        await ctx.done(await authApi.signUp(body));
      } catch (e) {
        setErr(message(e));
      }
    });
  };

  return (
    <form className="ox-stack" onSubmit={submit} noValidate>
      <p className="ox-lead ox-in">Free for your first crew. No card needed.</p>
      <Notice text={notice} />
      <GoogleButton verb="Sign up" onPick={(p) => ctx.oauth(p, "sign-up")} />
      <div className="ox-or ox-fade-in" style={d(120)}>
        or with email
      </div>
      <Field id="name" label="Full name" delay={150} type="text" autoComplete="name" placeholder="Ada Lovelace" value={name} onChange={(e) => setName(e.currentTarget.value)} />
      <Field id="email-up" label="Work email" delay={175} type="email" inputMode="email" autoComplete="email" placeholder="you@company.com" invalid={bad.has("email")} describedBy="signup-error" value={ctx.email} onChange={(e) => ctx.setEmail(e.currentTarget.value)} />
      <NewPassword id="password-up" delay={195} value={password} onChange={setPassword} invalid={bad.has("password")} describedBy="signup-error" />
      <ErrorReveal id="signup-error" message={err} />
      <PrimaryButton busy={busy} idle="Create account" working="Creating your account" delay={215} />
      <p className="ox-foot ox-fade-in" style={d(250)}>
        Already have an account?{" "}
        <button type="button" className="ox-linkish" onClick={() => ctx.go("sign-in")}>
          Sign in
        </button>
      </p>
    </form>
  );
}

function CodeEmail({ ctx, onSent }: { ctx: Nav; onSent: () => void }) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, run] = useBusy();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (invalid(MagicSendBody, { email: ctx.email }).size) return setErr("Enter a valid email address.");
    run(async () => {
      setErr(null);
      try {
        await authApi.sendMagicCode({ email: ctx.email });
        onSent();
      } catch (e) {
        setErr(message(e));
      }
    });
  };
  return (
    <form className="ox-stack" onSubmit={submit} noValidate>
      <p className="ox-lead ox-in">We’ll email you a 6-digit code. No password needed.</p>
      <Field id="email-code" label="Email" delay={100} type="email" inputMode="email" autoComplete="email" placeholder="you@company.com" invalid={!!err} describedBy="code-email-error" value={ctx.email} onChange={(e) => ctx.setEmail(e.currentTarget.value)} />
      <ErrorReveal id="code-email-error" message={err} />
      <PrimaryButton busy={busy} idle="Send code" working="Sending code" delay={140} />
      <p className="ox-foot ox-fade-in" style={d(200)}>
        <button type="button" className="ox-linkish" onClick={() => ctx.go("sign-in")}>
          Use your password instead
        </button>
      </p>
    </form>
  );
}

const WRONG_CODE = "That code didn’t work. Check the email and try again.";

/** Shared by the magic-code and email-verification pages: 6 boxes, auto-submit, wrong-code shake. */
function CodeForm({ verify, idle, children, errorId }: { verify: (code: string) => Promise<unknown>; idle: string; children?: ReactNode; errorId: string }) {
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, run] = useBusy();
  const shake = useShake(err);

  const check = (value = code) => {
    if (value.length !== 6) return setErr("Enter all 6 digits.");
    run(async () => {
      setErr(null);
      try {
        await verify(value);
      } catch (e) {
        setErr(e instanceof AuthError && e.rejected ? WRONG_CODE : message(e));
      }
    });
  };

  return (
    <form
      className="ox-stack"
      onSubmit={(e) => {
        e.preventDefault();
        check();
      }}
      noValidate
    >
      <div className="ox-field">
        <div className={shake}>
          <CodeInput
            value={code}
            invalid={!!err}
            describedBy={errorId}
            onChange={(v) => {
              setCode(v);
              if (err) setErr(null);
              if (v.length === 6) check(v);
            }}
          />
        </div>
        <ErrorReveal id={errorId} message={err} />
      </div>
      <PrimaryButton busy={busy} idle={idle} working="Checking code" />
      {children}
    </form>
  );
}

function CodeEntry({ ctx, active }: { ctx: Nav; active: boolean }) {
  const cooldown = useCooldown(30);
  const [resent, setResent] = useState<string | null>(null);
  const started = useRef(false);
  useEffect(() => {
    if (active && !started.current) {
      started.current = true;
      cooldown.start();
    }
  }, [active, cooldown]);

  const resend = async () => {
    cooldown.start();
    try {
      await authApi.sendMagicCode({ email: ctx.email });
      setResent("We sent a new code.");
    } catch (e) {
      setResent(message(e));
    }
  };

  return (
    <>
      <p className="ox-lead">
        Enter the 6-digit code we sent to <b>{ctx.email}</b>. It works for 10 minutes.
      </p>
      <CodeForm idle="Sign in" errorId="code-error" verify={async (code) => {
        const r = await authApi.verifyMagicCode({ email: ctx.email, code });
        await ctx.done(r);
      }}>
        <div className="ox-row">
          <button type="button" className="ox-linkish" onClick={() => ctx.go("code-email")}>
            Use a different email
          </button>
          {cooldown.left > 0 ? (
            <span className="ox-tabular">Resend code in {cooldown.label}</span>
          ) : (
            <button type="button" className="ox-linkish" onClick={resend}>
              Resend code
            </button>
          )}
        </div>
        <span className="ox-help" role="status">
          {resent}
        </span>
      </CodeForm>
    </>
  );
}

function VerifyEmail({ ctx, pending }: { ctx: Nav; pending: { email: string; token: string } }) {
  const email = pending.email || ctx.email;
  const cooldown = useCooldown(30);
  const [resent, setResent] = useState<string | null>(null);
  // WorkOS sent a code just before this page opened.
  useEffect(() => {
    cooldown.start();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const resend = async () => {
    cooldown.start();
    try {
      await authApi.resendVerification({ email });
      setResent("We sent a new code.");
    } catch (e) {
      setResent(message(e));
    }
  };

  return (
    <>
      <p className="ox-lead">
        {email ? (
          <>
            Enter the 6-digit code we sent to <b>{email}</b> to confirm it’s you.
          </>
        ) : (
          "Check your email for a 6-digit code and enter it here to confirm it’s you."
        )}
      </p>
      <CodeForm idle="Verify email" errorId="verify-error" verify={async (code) => {
        const r = await authApi.verifyEmail({ pendingAuthenticationToken: pending.token, code });
        await ctx.done(r);
      }}>
        {email && (
          <>
            <div className="ox-row">
              {cooldown.left > 0 ? (
                <span className="ox-tabular">Resend code in {cooldown.label}</span>
              ) : (
                <button type="button" className="ox-linkish" onClick={resend}>
                  Resend code
                </button>
              )}
            </div>
            <span className="ox-help" role="status">
              {resent}
            </span>
          </>
        )}
        <p className="ox-foot">
          <button type="button" className="ox-linkish" onClick={() => ctx.go("sign-in")}>
            Back to sign in
          </button>
        </p>
      </CodeForm>
    </>
  );
}

function Forgot({ ctx }: { ctx: Nav }) {
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, run] = useBusy();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (invalid(ForgotPasswordBody, { email: ctx.email }).size) return setErr("Enter a valid email address.");
    run(async () => {
      setErr(null);
      try {
        await authApi.forgotPassword({ email: ctx.email });
        setSent(true);
      } catch (e) {
        // Only transport trouble is shown; any answer from the API gets the same neutral message.
        if (e instanceof AuthError && e.rejected) setSent(true);
        else setErr(message(e));
      }
    });
  };
  if (sent)
    return (
      <div className="ox-stack">
        <p className="ox-lead" role="status">
          If an account exists for <b>{ctx.email}</b>, we’ve sent a link to reset your password. Open it on this computer.
        </p>
        <p className="ox-foot">
          <button type="button" className="ox-linkish" onClick={() => ctx.go("sign-in")}>
            Back to sign in
          </button>
        </p>
      </div>
    );
  return (
    <form className="ox-stack" onSubmit={submit} noValidate>
      <p className="ox-lead ox-in">Enter your email and we’ll send you a link to choose a new one.</p>
      <Field id="email-forgot" label="Email" delay={100} type="email" inputMode="email" autoComplete="email" placeholder="you@company.com" invalid={!!err} describedBy="forgot-error" value={ctx.email} onChange={(e) => ctx.setEmail(e.currentTarget.value)} />
      <ErrorReveal id="forgot-error" message={err} />
      <PrimaryButton busy={busy} idle="Send reset link" working="Sending link" delay={140} />
      <p className="ox-foot ox-fade-in" style={d(200)}>
        <button type="button" className="ox-linkish" onClick={() => ctx.go("sign-in")}>
          Back to sign in
        </button>
      </p>
    </form>
  );
}

function Reset({ ctx, token, onDone }: { ctx: Nav; token: string; onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<ReactNode | null>(null);
  const [busy, run] = useBusy();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (invalid(ResetPasswordBody, { token, newPassword: password }).size) return setErr("Use at least 10 characters.");
    run(async () => {
      setErr(null);
      try {
        await authApi.resetPassword({ token, newPassword: password });
        onDone();
        ctx.go("sign-in");
      } catch (e) {
        setErr(
          e instanceof AuthError && e.rejected ? (
            <>
              {e.message}{" "}
              <button type="button" className="ox-linkish" onClick={() => ctx.go("forgot")}>
                Get a new link
              </button>
            </>
          ) : (
            message(e)
          ),
        );
      }
    });
  };
  return (
    <form className="ox-stack" onSubmit={submit} noValidate>
      <p className="ox-lead ox-in">Pick something you don’t use anywhere else.</p>
      <NewPassword id="password-reset" label="New password" delay={100} value={password} onChange={setPassword} invalid={!!err} describedBy="reset-error" />
      <ErrorReveal id="reset-error" message={err} />
      <PrimaryButton busy={busy} idle="Save password" working="Saving password" delay={140} />
    </form>
  );
}
