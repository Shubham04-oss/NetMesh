import { z } from "zod";

// Contract between apps/desktop (custom login screens) and apps/api (WorkOS User Management).
// All routes are under /auth on the API, JSON in/out. Errors: { error: { code, message } } with a 4xx/5xx status.

export const Email = z.email();
export const Password = z.string().min(10).max(256);

export const User = z.object({
  id: z.string(),
  email: z.email(),
  emailVerified: z.boolean(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  profilePictureUrl: z.string().nullable(),
});
export type User = z.infer<typeof User>;

export const Session = z.object({
  accessToken: z.string(), // WorkOS-issued JWT, verified by the API via JWKS
  refreshToken: z.string(), // desktop stores this in the OS keychain only
});
export type Session = z.infer<typeof Session>;

export const AuthResult = z.discriminatedUnion("status", [
  z.object({ status: z.literal("authenticated"), user: User, session: Session }),
  z.object({
    status: z.literal("email_verification_required"),
    email: z.string(), // may be "" when WorkOS omits it (OAuth, email verify)
    pendingAuthenticationToken: z.string(),
  }),
]);
export type AuthResult = z.infer<typeof AuthResult>;

export const OAuthProvider = z.enum(["GoogleOAuth", "GitHubOAuth", "MicrosoftOAuth", "AppleOAuth"]);

// Request bodies, keyed by route.
export const SignUpBody = z.object({ email: Email, password: Password, firstName: z.string().optional(), lastName: z.string().optional() }); // POST /auth/sign-up -> AuthResult
export const SignInBody = z.object({ email: Email, password: z.string().min(1) }); // POST /auth/sign-in -> AuthResult
export const MagicSendBody = z.object({ email: Email }); // POST /auth/magic/send -> Ok
export const MagicVerifyBody = z.object({ email: Email, code: z.string().length(6) }); // POST /auth/magic/verify -> AuthResult
export const VerifyEmailBody = z.object({ pendingAuthenticationToken: z.string(), code: z.string().length(6) }); // POST /auth/email/verify -> AuthResult
export const ResendVerificationBody = z.object({ email: Email }); // POST /auth/email/resend -> Ok (always, no account enumeration)
export const ForgotPasswordBody = z.object({ email: Email }); // POST /auth/password/forgot -> Ok (always, no account enumeration)
export const ResetPasswordBody = z.object({ token: z.string(), newPassword: Password }); // POST /auth/password/reset -> Ok
export const OAuthUrlBody = z.object({ provider: OAuthProvider, codeChallenge: z.string().min(43), state: z.string().min(16) }); // POST /auth/oauth/url -> OAuthUrlResult
export const OAuthExchangeBody = z.object({ code: z.string(), codeVerifier: z.string().min(43) }); // POST /auth/oauth/exchange -> AuthResult
export const RefreshBody = z.object({ refreshToken: z.string() }); // POST /auth/refresh -> Session
export const SignOutBody = z.object({ refreshToken: z.string().optional() }); // POST /auth/sign-out (Bearer) -> Ok
// GET /auth/me (Bearer accessToken) -> User
// GET /auth/sign-in-methods (Bearer) -> SignInMethods
export const ChangePasswordBody = z.object({ currentPassword: z.string().min(1), newPassword: Password }); // POST /auth/password/change (Bearer) -> Ok
export const DeleteAccountBody = z.object({ email: Email }); // POST /auth/account/delete (Bearer) -> Ok; email must be the signed-in user's

export const Ok = z.object({ ok: z.literal(true) });
export const OAuthUrlResult = z.object({ url: z.url() });
export const SignInMethods = z.object({
  password: z.boolean(), // WorkOS has no "has a password" flag: true once one of the user's sessions signed in with a password
  oauth: z.array(z.string()), // linked OAuth providers, e.g. "GoogleOAuth"
  emailCode: z.boolean(), // Magic Auth
});
export const ApiError = z.object({ error: z.object({ code: z.string(), message: z.string() }) });

// OAuth redirect URI registered in WorkOS: the desktop deep link.
export const OAUTH_REDIRECT_URI = "oryxa://auth/callback";

export type Ok = z.infer<typeof Ok>;
export type ApiError = z.infer<typeof ApiError>;
export type OAuthUrlResult = z.infer<typeof OAuthUrlResult>;
export type SignInMethods = z.infer<typeof SignInMethods>;
