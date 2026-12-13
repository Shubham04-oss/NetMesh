import { Hono, type Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { zValidator } from "@hono/zod-validator";
import { decodeJwt, jwtVerify, type JWTPayload } from "jose";
import { AuthenticationException, RateLimitExceededException, type User as WorkOSUser } from "@workos-inc/node";
import type { z } from "zod";
import {
  ChangePasswordBody,
  DeleteAccountBody,
  ForgotPasswordBody,
  MagicSendBody,
  MagicVerifyBody,
  OAUTH_REDIRECT_URI,
  OAuthExchangeBody,
  OAuthUrlBody,
  RefreshBody,
  ResendVerificationBody,
  ResetPasswordBody,
  SignInBody,
  SignOutBody,
  SignUpBody,
  VerifyEmailBody,
  ApiError,
  type AuthResult,
  type OAuthUrlResult,
  type Session,
  type SignInMethods,
  type User,
} from "@netmesh/shared";
import { jwks, userManagement } from "./workos";

type Err<S extends ContentfulStatusCode = ContentfulStatusCode> = readonly [S, string, string];
// ponytail: contract exports no ApiError type yet
export type ApiErrorBody = z.infer<typeof ApiError>;

const INVALID_CREDENTIALS = [401, "invalid_credentials", "Invalid email, password or code."] as const;
const SERVER_ERROR = [500, "server_error", "Something went wrong. Try again later."] as const;
const SIGN_IN_AGAIN = [401, "unauthorized", "Sign in again."] as const;

const apiError = <S extends ContentfulStatusCode>(c: Context, [status, code, message]: Err<S>) =>
  c.json<ApiErrorBody, S>({ error: { code, message } }, status);

const body = <T extends z.ZodType>(schema: T) =>
  zValidator("json", schema, (r, c) => {
    if (!r.success) return apiError(c, [400, "invalid_request", "Request body is invalid."]);
  });

const toUser = (u: WorkOSUser): User => ({
  id: u.id,
  email: u.email,
  emailVerified: u.emailVerified,
  firstName: u.firstName,
  lastName: u.lastName,
  profilePictureUrl: u.profilePictureUrl,
});

const clientMeta = (c: Context) => ({
  ipAddress: c.req.header("cf-connecting-ip"),
  userAgent: c.req.header("user-agent"),
});

// Maps a WorkOS error to a safe ApiError; `fallback` covers expected 4xx (bad password, expired token...).
const fail = <S extends ContentfulStatusCode>(c: Context, e: unknown, fallback: Err<S>) => {
  if (e instanceof RateLimitExceededException) return apiError(c, [429, "rate_limited", "Too many attempts. Try again later."]);
  // ponytail: MFA, org selection, Radar and SSO-required steps are not supported by the desktop UI yet
  if (e instanceof AuthenticationException) return apiError(c, [403, "unsupported_auth_step", "This sign-in step is not supported yet."]);
  const status = (e as { status?: unknown })?.status;
  // WorkOS 401 means our API key is wrong, not the user's credentials.
  if (typeof status === "number" && status >= 400 && status < 500 && status !== 401) return apiError(c, fallback);
  console.error("WorkOS error", e);
  return apiError(c, SERVER_ERROR);
};

// Every authenticate* call ends here: tokens, email verification, or an error.
const authResult = async (c: Context, run: () => Promise<{ user: WorkOSUser; accessToken: string; refreshToken: string }>, email?: string) => {
  try {
    const r = await run();
    return c.json<AuthResult, 200>({ status: "authenticated", user: toUser(r.user), session: { accessToken: r.accessToken, refreshToken: r.refreshToken } }, 200);
  } catch (e) {
    if (e instanceof AuthenticationException && e.code === "email_verification_required" && e.pendingAuthenticationToken) {
      const raw = e.rawData as { email?: string; user?: { email?: string } };
      const verify: AuthResult = {
        status: "email_verification_required",
        email: raw.email ?? raw.user?.email ?? email ?? "",
        pendingAuthenticationToken: e.pendingAuthenticationToken,
      };
      return c.json(verify, 200);
    }
    return fail(c, e, INVALID_CREDENTIALS);
  }
};

const rateLimit = createMiddleware<{ Bindings: Env }>(async (c, next) => {
  const ip = c.req.header("cf-connecting-ip") ?? "unknown";
  const { success } = await c.env.AUTH_RATE_LIMITER.limit({ key: `${c.req.path}:${ip}` });
  if (!success) return apiError(c, [429, "rate_limited", "Too many attempts. Try again later."]);
  await next();
});

export type AccessClaims = JWTPayload & { sub: string; sid: string };

/** Verifies the WorkOS access token (Bearer) and exposes its claims as c.var.auth. */
export const requireAuth = createMiddleware<{ Bindings: Env; Variables: { auth: AccessClaims } }>(async (c, next) => {
  const token = c.req.header("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  // ponytail: iss is not pinned (custom auth domains change it); the per-client JWKS already binds tokens to this client
  const claims = token ? await jwtVerify(token, jwks(c.env)).then((r) => r.payload, () => null) : null;
  // sid separates user access tokens from other tokens WorkOS signs with the same keys.
  if (!claims?.sub || typeof claims.sid !== "string") return apiError(c, [401, "unauthorized", "Sign in again."]);
  c.set("auth", claims as AccessClaims);
  await next();
});

const ok = (c: Context) => c.json({ ok: true as const }, 200);

const allSessions = async (um: ReturnType<typeof userManagement>, userId: string) => (await um.listSessions(userId)).autoPagination();

// WorkOS only sends password reset links to an https URL, so this page passes the token on to the desktop app.
const resetPage = (body: string) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Reset your Oryxa password</title><body style="font:16px/1.5 system-ui;max-width:28rem;margin:15vh auto;padding:0 16px">${body}`;

export const authRoutes = new Hono<{ Bindings: Env }>()
  .get("/reset", (c) => {
    const token = c.req.query("token") ?? "";
    const noStore = { "cache-control": "no-store", "referrer-policy": "no-referrer" };
    // Only [A-Za-z0-9_-] reaches the HTML below, so nothing needs escaping.
    if (!/^[\w-]{1,512}$/.test(token)) return c.html(resetPage("<p>This reset link is incomplete. Ask for a new one from the Oryxa app.</p>"), 400, noStore);
    const link = `oryxa://auth/reset?token=${token}`;
    return c.html(resetPage(`<p><a href="${link}">Open Oryxa to choose a new password</a></p>
<p style="color:#666">Open this link on the computer where Oryxa is installed.</p><script>location.href = "${link}"</script>`), 200, noStore);
  })
  .post("/sign-up", rateLimit, body(SignUpBody), async (c) => {
    const b = c.req.valid("json");
    const um = userManagement(c.env);
    try {
      await um.createUser({ email: b.email, password: b.password, firstName: b.firstName, lastName: b.lastName, ...clientMeta(c) });
    } catch (e) {
      return fail(c, e, [400, "sign_up_failed", "Could not create the account. The email may be taken or the password too weak."]);
    }
    return authResult(c, () => um.authenticateWithPassword({ email: b.email, password: b.password, ...clientMeta(c) }), b.email);
  })
  .post("/sign-in", rateLimit, body(SignInBody), (c) => {
    const b = c.req.valid("json");
    return authResult(c, () => userManagement(c.env).authenticateWithPassword({ ...b, ...clientMeta(c) }), b.email);
  })
  .post("/magic/send", rateLimit, body(MagicSendBody), async (c) => {
    // Always ok: no account enumeration.
    await userManagement(c.env).createMagicAuth({ email: c.req.valid("json").email, ...clientMeta(c) }).catch((e) => console.error("createMagicAuth", e));
    return ok(c);
  })
  .post("/magic/verify", rateLimit, body(MagicVerifyBody), (c) => {
    const b = c.req.valid("json");
    return authResult(c, () => userManagement(c.env).authenticateWithMagicAuth({ ...b, ...clientMeta(c) }), b.email);
  })
  .post("/email/verify", rateLimit, body(VerifyEmailBody), (c) =>
    authResult(c, () => userManagement(c.env).authenticateWithEmailVerification({ ...c.req.valid("json"), ...clientMeta(c) })),
  )
  .post("/email/resend", rateLimit, body(ResendVerificationBody), async (c) => {
    // Always ok: no account enumeration. The pending token is not checkable, so the email is the key.
    const um = userManagement(c.env);
    await um
      .listUsers({ email: c.req.valid("json").email })
      .then(async ({ data: [u] }) => {
        if (u && !u.emailVerified) await um.sendVerificationEmail({ userId: u.id });
      })
      .catch((e) => console.error("sendVerificationEmail", e));
    return ok(c);
  })
  .post("/password/forgot", rateLimit, body(ForgotPasswordBody), async (c) => {
    // Always ok: no account enumeration.
    await userManagement(c.env).createPasswordReset({ email: c.req.valid("json").email }).catch((e) => console.error("createPasswordReset", e));
    return ok(c);
  })
  .post("/password/reset", rateLimit, body(ResetPasswordBody), async (c) => {
    try {
      await userManagement(c.env).resetPassword(c.req.valid("json"));
      return ok(c);
    } catch (e) {
      return fail(c, e, [400, "reset_failed", "The reset link is invalid or expired, or the password was rejected."]);
    }
  })
  .post("/oauth/url", body(OAuthUrlBody), (c) => {
    const b = c.req.valid("json");
    const url = userManagement(c.env).getAuthorizationUrl({
      clientId: c.env.WORKOS_CLIENT_ID,
      provider: b.provider,
      redirectUri: OAUTH_REDIRECT_URI,
      state: b.state,
      codeChallenge: b.codeChallenge,
      codeChallengeMethod: "S256",
    });
    return c.json<OAuthUrlResult, 200>({ url }, 200);
  })
  .post("/oauth/exchange", rateLimit, body(OAuthExchangeBody), (c) =>
    authResult(c, () => userManagement(c.env).authenticateWithCode({ ...c.req.valid("json"), ...clientMeta(c) })),
  )
  .post("/refresh", body(RefreshBody), async (c) => {
    try {
      const r = await userManagement(c.env).authenticateWithRefreshToken({ ...c.req.valid("json"), ...clientMeta(c) });
      return c.json<Session, 200>({ accessToken: r.accessToken, refreshToken: r.refreshToken }, 200);
    } catch (e) {
      return fail(c, e, [401, "invalid_refresh_token", "Sign in again."]);
    }
  })
  // Revoking the session (sid) also invalidates its refresh token, so the optional body refreshToken is not needed.
  .post("/sign-out", requireAuth, body(SignOutBody), async (c) => {
    try {
      await userManagement(c.env).revokeSession({ sessionId: c.var.auth.sid });
      return ok(c);
    } catch (e) {
      return fail(c, e, SIGN_IN_AGAIN);
    }
  })
  .get("/me", requireAuth, async (c) => {
    try {
      return c.json<User, 200>(toUser(await userManagement(c.env).getUser(c.var.auth.sub)), 200);
    } catch (e) {
      return fail(c, e, SIGN_IN_AGAIN);
    }
  })
  .get("/sign-in-methods", requireAuth, async (c) => {
    const um = userManagement(c.env);
    try {
      const [identities, sessions] = await Promise.all([um.getUserIdentities(c.var.auth.sub), allSessions(um, c.var.auth.sub)]);
      return c.json<SignInMethods, 200>({
        // ponytail: WorkOS has no "has a password" flag; a password used only on sessions WorkOS no longer lists is missed. Use the flag if WorkOS adds one.
        password: sessions.some((s) => s.authMethod === "password"),
        oauth: [...new Set(identities.map((i) => i.provider))],
        emailCode: true, // the sign-in screen offers a code to every account
      }, 200);
    } catch (e) {
      return fail(c, e, SIGN_IN_AGAIN);
    }
  })
  .post("/password/change", requireAuth, rateLimit, body(ChangePasswordBody), async (c) => {
    const { currentPassword, newPassword } = c.req.valid("json");
    const um = userManagement(c.env);
    let email: string;
    try {
      email = (await um.getUser(c.var.auth.sub)).email;
    } catch (e) {
      return fail(c, e, SIGN_IN_AGAIN);
    }
    try {
      const check = await um.authenticateWithPassword({ email, password: currentPassword, ...clientMeta(c) });
      // The check signs in a new session: end it so its tokens are worthless. They are never sent back.
      const { sid } = decodeJwt(check.accessToken);
      if (typeof sid === "string") await um.revokeSession({ sessionId: sid }).catch((e) => console.error("revokeSession", e));
    } catch (e) {
      return fail(c, e, [400, "wrong_password", "That’s not your current password."]);
    }
    try {
      await um.updateUser({ userId: c.var.auth.sub, password: newPassword });
      return ok(c);
    } catch (e) {
      return fail(c, e, [400, "password_rejected", "That password can’t be used. Try a different one."]);
    }
  })
  .post("/account/delete", requireAuth, body(DeleteAccountBody), async (c) => {
    const id = c.var.auth.sub;
    const um = userManagement(c.env);
    try {
      const { email } = await um.getUser(id);
      if (email.toLowerCase() !== c.req.valid("json").email.toLowerCase())
        return apiError(c, [400, "email_mismatch", "That email doesn’t match your account."]);
      // Deleting the WorkOS user goes last: if an earlier step fails, the account still exists and the user can sign in again.
      const sessions = await allSessions(um, id);
      await Promise.all(sessions.filter((s) => s.status === "active").map((s) => um.revokeSession({ sessionId: s.id })));
      await c.env.USER_STORE.getByName(id).clear();
      await um.deleteUser(id);
      return ok(c);
    } catch (e) {
      return fail(c, e, [400, "delete_failed", "Couldn’t delete your account. Try again."]);
    }
  });
