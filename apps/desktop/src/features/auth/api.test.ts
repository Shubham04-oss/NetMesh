import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthError, authApi } from "./api";

const user = { id: "user_1", email: "ada@oryxa.in", emailVerified: true, firstName: "Ada", lastName: null, profilePictureUrl: null };
const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

afterEach(() => vi.unstubAllGlobals());

describe("authApi AuthResult handling", () => {
  it("parses an authenticated result and posts JSON to the route", async () => {
    const fetch = reply(200, { status: "authenticated", user, session: { accessToken: "a", refreshToken: "r" } });
    vi.stubGlobal("fetch", fetch);
    const r = await authApi.signIn({ email: "ada@oryxa.in", password: "pw" });
    expect(r.status).toBe("authenticated");
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://localhost:8787/auth/sign-in");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ email: "ada@oryxa.in", password: "pw" });
  });

  it("parses email_verification_required", async () => {
    vi.stubGlobal("fetch", reply(200, { status: "email_verification_required", email: "ada@oryxa.in", pendingAuthenticationToken: "pat" }));
    const r = await authApi.signUp({ email: "ada@oryxa.in", password: "long-enough-pw" });
    expect(r).toEqual({ status: "email_verification_required", email: "ada@oryxa.in", pendingAuthenticationToken: "pat" });
  });

  it("rejects a response that does not match the contract", async () => {
    vi.stubGlobal("fetch", reply(200, { status: "authenticated", user }));
    await expect(authApi.signIn({ email: "ada@oryxa.in", password: "pw" })).rejects.toMatchObject({ code: "bad_response" });
  });

  it("maps the error envelope to AuthError", async () => {
    vi.stubGlobal("fetch", reply(401, { error: { code: "invalid_credentials", message: "Wrong email or password." } }));
    const e = await authApi.signIn({ email: "ada@oryxa.in", password: "pw" }).catch((x) => x);
    expect(e).toBeInstanceOf(AuthError);
    expect(e).toMatchObject({ code: "invalid_credentials", message: "Wrong email or password.", status: 401, rejected: true });
  });

  it("treats rate limits as not rejected and network failures as network_error", async () => {
    vi.stubGlobal("fetch", reply(429, { error: { code: "rate_limited", message: "Slow down." } }));
    expect(await authApi.forgotPassword({ email: "a@b.co" }).catch((x) => x)).toMatchObject({ code: "rate_limited", rejected: false });
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
    expect(await authApi.forgotPassword({ email: "a@b.co" }).catch((x) => x)).toMatchObject({ code: "network_error" });
  });

  it("posts the email to /auth/email/resend", async () => {
    const fetch = reply(200, { ok: true });
    vi.stubGlobal("fetch", fetch);
    expect(await authApi.resendVerification({ email: "ada@oryxa.in" })).toEqual({ ok: true });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://localhost:8787/auth/email/resend");
    expect(JSON.parse(init.body as string)).toEqual({ email: "ada@oryxa.in" });
  });

  it("parses the OAuth URL and rejects a non-URL", async () => {
    const b = { provider: "GoogleOAuth" as const, codeChallenge: "c".repeat(43), state: "s".repeat(16) };
    vi.stubGlobal("fetch", reply(200, { url: "https://auth.example/x" }));
    expect(await authApi.oauthUrl(b)).toEqual({ url: "https://auth.example/x" });
    vi.stubGlobal("fetch", reply(200, { url: "nope" }));
    expect(await authApi.oauthUrl(b).catch((x) => x)).toMatchObject({ code: "bad_response" });
  });

  it("sends the bearer token on /auth/me", async () => {
    const fetch = reply(200, user);
    vi.stubGlobal("fetch", fetch);
    expect(await authApi.me("tok")).toEqual(user);
    const init = (fetch.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.method).toBe("GET");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer tok");
  });

  it("sends the bearer token on the account routes", async () => {
    const calls: [string, RequestInit][] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      calls.push([url, init]);
      return new Response(JSON.stringify(url.endsWith("/sign-in-methods") ? { password: true, oauth: ["GoogleOAuth"], emailCode: true } : { ok: true }), { status: 200 });
    }));
    expect(await authApi.signInMethods("tok")).toEqual({ password: true, oauth: ["GoogleOAuth"], emailCode: true });
    await authApi.changePassword("tok", { currentPassword: "old", newPassword: "new-password-1" });
    await authApi.deleteAccount("tok", { email: "ada@oryxa.in" });
    expect(calls.map(([u, i]) => [u.replace("http://localhost:8787", ""), i.method, (i.headers as Record<string, string>).authorization, i.body && JSON.parse(i.body as string)])).toEqual([
      ["/auth/sign-in-methods", "GET", "Bearer tok", undefined],
      ["/auth/password/change", "POST", "Bearer tok", { currentPassword: "old", newPassword: "new-password-1" }],
      ["/auth/account/delete", "POST", "Bearer tok", { email: "ada@oryxa.in" }],
    ]);
  });
});
