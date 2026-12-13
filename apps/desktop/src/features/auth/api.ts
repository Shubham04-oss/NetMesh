import { z } from "zod";
import {
  ApiError,
  AuthResult,
  ChangePasswordBody,
  DeleteAccountBody,
  ForgotPasswordBody,
  MagicSendBody,
  MagicVerifyBody,
  OAuthExchangeBody,
  OAuthUrlBody,
  OAuthUrlResult,
  Ok,
  RefreshBody,
  ResendVerificationBody,
  ResetPasswordBody,
  Session,
  SignInBody,
  SignInMethods,
  SignOutBody,
  SignUpBody,
  User,
  VerifyEmailBody,
} from "@netmesh/shared";

export const BASE_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:8787";

export class AuthError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "AuthError";
  }
  /** The server refused the credentials, code or token (400/401), as opposed to rate limits, network or server trouble. */
  get rejected() {
    return this.status === 400 || this.status === 401;
  }
}

async function call<S extends z.ZodType>(path: string, schema: S, body?: unknown, bearer?: string): Promise<z.output<S>> {
  let res: Response;
  try {
    res = await fetch(BASE_URL + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new AuthError("network_error", "Can’t reach the server. Check your connection and try again.");
  }
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = ApiError.safeParse(json);
    if (err.success) throw new AuthError(err.data.error.code, err.data.error.message, res.status);
    throw new AuthError(`http_${res.status}`, "Something went wrong. Please try again.", res.status);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new AuthError("bad_response", "Unexpected response from the server. Please try again.", res.status);
  return parsed.data;
}

type In<S extends z.ZodType> = z.input<S>;

export const authApi = {
  signUp: (b: In<typeof SignUpBody>) => call("/auth/sign-up", AuthResult, b),
  signIn: (b: In<typeof SignInBody>) => call("/auth/sign-in", AuthResult, b),
  sendMagicCode: (b: In<typeof MagicSendBody>) => call("/auth/magic/send", Ok, b),
  verifyMagicCode: (b: In<typeof MagicVerifyBody>) => call("/auth/magic/verify", AuthResult, b),
  verifyEmail: (b: In<typeof VerifyEmailBody>) => call("/auth/email/verify", AuthResult, b),
  resendVerification: (b: In<typeof ResendVerificationBody>) => call("/auth/email/resend", Ok, b),
  forgotPassword: (b: In<typeof ForgotPasswordBody>) => call("/auth/password/forgot", Ok, b),
  resetPassword: (b: In<typeof ResetPasswordBody>) => call("/auth/password/reset", Ok, b),
  oauthUrl: (b: In<typeof OAuthUrlBody>) => call("/auth/oauth/url", OAuthUrlResult, b),
  oauthExchange: (b: In<typeof OAuthExchangeBody>) => call("/auth/oauth/exchange", AuthResult, b),
  refresh: (b: In<typeof RefreshBody>) => call("/auth/refresh", Session, b),
  signOut: (accessToken: string, b: In<typeof SignOutBody>) => call("/auth/sign-out", Ok, b, accessToken),
  me: (accessToken: string) => call("/auth/me", User, undefined, accessToken),
  signInMethods: (accessToken: string) => call("/auth/sign-in-methods", SignInMethods, undefined, accessToken),
  changePassword: (accessToken: string, b: In<typeof ChangePasswordBody>) => call("/auth/password/change", Ok, b, accessToken),
  deleteAccount: (accessToken: string, b: In<typeof DeleteAccountBody>) => call("/auth/account/delete", Ok, b, accessToken),
};
