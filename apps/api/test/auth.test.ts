import { env } from "cloudflare:workers";
import { AuthenticationException, GenericServerException } from "@workos-inc/node";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from "jose";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../src/index";

const h = vi.hoisted(() => ({ um: {} as Record<string, ReturnType<typeof vi.fn>>, jwks: null as unknown }));
vi.mock("../src/workos", () => ({ userManagement: () => h.um, jwks: () => h.jwks }));

const workosUser = { object: "user", id: "user_1", email: "a@b.co", emailVerified: true, firstName: "A", lastName: null, profilePictureUrl: null };
const user = { id: "user_1", email: "a@b.co", emailVerified: true, firstName: "A", lastName: null, profilePictureUrl: null };

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  app.request(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }, env);

let key: CryptoKey;
const token = (claims: Record<string, unknown>, k = key) =>
  new SignJWT(claims).setProtectedHeader({ alg: "RS256", kid: "k1" }).setSubject("user_1").setIssuedAt().setExpirationTime("5m").sign(k);

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  key = pair.privateKey;
  h.jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256" }] });
});
beforeEach(() => {
  h.um = {
    authenticateWithPassword: vi.fn(),
    createPasswordReset: vi.fn(),
    deleteUser: vi.fn(),
    getUser: vi.fn(),
    getUserIdentities: vi.fn(),
    listSessions: vi.fn(),
    listUsers: vi.fn(),
    revokeSession: vi.fn(),
    sendVerificationEmail: vi.fn(),
    updateUser: vi.fn(),
  };
});

describe("auth", () => {
  it("signs in", async () => {
    h.um.authenticateWithPassword.mockResolvedValue({ user: workosUser, accessToken: "at", refreshToken: "rt" });
    const res = await post("/auth/sign-in", { email: "a@b.co", password: "pw" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "authenticated", user, session: { accessToken: "at", refreshToken: "rt" } });
  });

  it("returns 401 invalid_credentials on a wrong password", async () => {
    h.um.authenticateWithPassword.mockRejectedValue(new GenericServerException(400, "Invalid credentials.", { code: "invalid_credentials" }, "req_1"));
    const res = await post("/auth/sign-in", { email: "a@b.co", password: "pw" });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: { code: "invalid_credentials", message: expect.any(String) } });
  });

  it("maps email_verification_required", async () => {
    h.um.authenticateWithPassword.mockRejectedValue(
      new AuthenticationException(400, { code: "email_verification_required", message: "verify", pending_authentication_token: "pat_1", email: "a@b.co" }, "req_1"),
    );
    const res = await post("/auth/sign-in", { email: "a@b.co", password: "pw" });
    expect(await res.json()).toEqual({ status: "email_verification_required", email: "a@b.co", pendingAuthenticationToken: "pat_1" });
  });

  it("maps other auth steps to unsupported_auth_step", async () => {
    h.um.authenticateWithPassword.mockRejectedValue(new AuthenticationException(400, { code: "mfa_challenge", pending_authentication_token: "pat_1" }, "req_1"));
    const res = await post("/auth/sign-in", { email: "a@b.co", password: "pw" });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("unsupported_auth_step");
  });

  it("does not leak WorkOS server errors", async () => {
    h.um.authenticateWithPassword.mockRejectedValue(new GenericServerException(500, "internal db detail", {}, "req_1"));
    const res = await post("/auth/sign-in", { email: "a@b.co", password: "pw" });
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("db detail");
  });

  it("password reset page hands the token to the app", async () => {
    const res = await app.request("/auth/reset?token=Z1uX3_b-9", {}, env);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.text()).toContain('href="oryxa://auth/reset?token=Z1uX3_b-9"');
    for (const bad of ["", "?token=", '?token=a"><script>alert(1)</script>', "?token=a%26b"]) {
      const r = await app.request(`/auth/reset${bad}`, {}, env);
      expect(r.status).toBe(400);
      expect(await r.text()).not.toContain("oryxa://");
    }
  });

  it("forgot password is always ok", async () => {
    h.um.createPasswordReset.mockRejectedValue(new GenericServerException(404, "User not found", {}, "req_1"));
    const res = await post("/auth/password/forgot", { email: "nobody@b.co" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("resends the verification code to an unverified user", async () => {
    h.um.listUsers.mockResolvedValue({ data: [{ ...workosUser, emailVerified: false }] });
    const res = await post("/auth/email/resend", { email: "a@b.co" });
    expect(await res.json()).toEqual({ ok: true });
    expect(h.um.listUsers).toHaveBeenCalledWith({ email: "a@b.co" });
    expect(h.um.sendVerificationEmail).toHaveBeenCalledWith({ userId: "user_1" });
  });

  it("resend is ok without sending for unknown or verified accounts and on WorkOS failure", async () => {
    for (const setup of [
      () => h.um.listUsers.mockResolvedValue({ data: [] }),
      () => h.um.listUsers.mockResolvedValue({ data: [workosUser] }),
      () => h.um.listUsers.mockRejectedValue(new GenericServerException(500, "down", {}, "req_1")),
    ]) {
      setup();
      const res = await post("/auth/email/resend", { email: "a@b.co" });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
    }
    expect(h.um.sendVerificationEmail).not.toHaveBeenCalled();
    h.um.listUsers.mockResolvedValue({ data: [{ ...workosUser, emailVerified: false }] });
    h.um.sendVerificationEmail.mockRejectedValue(new GenericServerException(429, "slow", {}, "req_1"));
    expect(await (await post("/auth/email/resend", { email: "a@b.co" })).json()).toEqual({ ok: true });
  });

  it("resend is rate limited", async () => {
    vi.spyOn(env.AUTH_RATE_LIMITER, "limit").mockResolvedValueOnce({ success: false });
    const res = await post("/auth/email/resend", { email: "a@b.co" });
    expect(res.status).toBe(429);
    expect(h.um.listUsers).not.toHaveBeenCalled();
  });

  it("rejects an invalid body with 400 invalid_request", async () => {
    for (const res of [
      await post("/auth/sign-in", { email: "not-an-email", password: "pw" }),
      await app.request("/auth/sign-in", { method: "POST", headers: { "content-type": "application/json" }, body: "{" }, env),
    ]) {
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("invalid_request");
    }
    expect(h.um.authenticateWithPassword).not.toHaveBeenCalled();
  });

  it("/auth/me returns the user for a valid token", async () => {
    h.um.getUser.mockResolvedValue(workosUser);
    const res = await app.request("/auth/me", { headers: { authorization: `Bearer ${await token({ sid: "session_1" })}` } }, env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(user);
    expect(h.um.getUser).toHaveBeenCalledWith("user_1");
  });

  it("/auth/me rejects missing, foreign-key, expired and non-session tokens", async () => {
    const other = (await generateKeyPair("RS256")).privateKey;
    const expired = await new SignJWT({ sid: "s" }).setProtectedHeader({ alg: "RS256", kid: "k1" }).setSubject("user_1").setExpirationTime(0).sign(key);
    for (const auth of ["", "Bearer garbage", `Bearer ${await token({ sid: "s" }, other)}`, `Bearer ${expired}`, `Bearer ${await token({})}`]) {
      const res = await app.request("/auth/me", { headers: auth ? { authorization: auth } : {} }, env);
      expect(res.status).toBe(401);
      expect((await res.json()).error.code).toBe("unauthorized");
    }
    expect(h.um.getUser).not.toHaveBeenCalled();
  });

  it("allows only desktop origins in CORS", async () => {
    const ok = await app.request("/health", { headers: { origin: "tauri://localhost" } }, env);
    expect(ok.headers.get("access-control-allow-origin")).toBe("tauri://localhost");
    const bad = await app.request("/health", { headers: { origin: "https://evil.example" } }, env);
    expect(bad.headers.get("access-control-allow-origin")).toBeNull();
  });
});

const authed = async () => ({ authorization: `Bearer ${await token({ sid: "session_1" })}` });
const sessions = (...list: { id: string; authMethod: string; status: string }[]) => ({ autoPagination: async () => list });

describe("account", () => {
  it("rejects every account route without a sign-in", async () => {
    for (const res of [
      await app.request("/auth/sign-in-methods", {}, env),
      await post("/auth/password/change", { currentPassword: "old-password", newPassword: "new-password-1" }),
      await post("/auth/account/delete", { email: "a@b.co" }),
    ]) {
      expect(res.status).toBe(401);
      expect((await res.json()).error.code).toBe("unauthorized");
    }
    expect(Object.values(h.um).every((f) => f.mock.calls.length === 0)).toBe(true);
  });

  it("lists sign-in methods from identities and how sessions signed in", async () => {
    h.um.getUserIdentities.mockResolvedValue([{ idpId: "g1", type: "OAuth", provider: "GoogleOAuth" }]);
    h.um.listSessions.mockResolvedValue(sessions({ id: "s1", authMethod: "oauth", status: "active" }, { id: "s2", authMethod: "password", status: "expired" }));
    const res = await app.request("/auth/sign-in-methods", { headers: await authed() }, env);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ password: true, oauth: ["GoogleOAuth"], emailCode: true });
    expect(h.um.getUserIdentities).toHaveBeenCalledWith("user_1");
    expect(h.um.listSessions).toHaveBeenCalledWith("user_1");

    h.um.getUserIdentities.mockResolvedValue([]);
    h.um.listSessions.mockResolvedValue(sessions({ id: "s1", authMethod: "magic_code", status: "active" }));
    expect(await (await app.request("/auth/sign-in-methods", { headers: await authed() }, env)).json()).toEqual({ password: false, oauth: [], emailCode: true });
  });

  it("changes the password after checking the current one, and ends the check's session", async () => {
    h.um.getUser.mockResolvedValue(workosUser);
    h.um.authenticateWithPassword.mockResolvedValue({ user: workosUser, accessToken: await token({ sid: "session_check" }), refreshToken: "rt_check" });
    h.um.revokeSession.mockResolvedValue(undefined);
    h.um.updateUser.mockResolvedValue(workosUser);
    const res = await post("/auth/password/change", { currentPassword: "old-password", newPassword: "new-password-1" }, await authed());
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ ok: true });
    expect(text).not.toContain("rt_check");
    expect(h.um.authenticateWithPassword).toHaveBeenCalledWith(expect.objectContaining({ email: "a@b.co", password: "old-password" }));
    expect(h.um.revokeSession).toHaveBeenCalledWith({ sessionId: "session_check" });
    expect(h.um.updateUser).toHaveBeenCalledWith({ userId: "user_1", password: "new-password-1" });
  });

  it("refuses a wrong current password with wrong_password and keeps the old one", async () => {
    h.um.getUser.mockResolvedValue(workosUser);
    h.um.authenticateWithPassword.mockRejectedValue(new GenericServerException(400, "Invalid credentials.", { code: "invalid_credentials" }, "req_1"));
    const res = await post("/auth/password/change", { currentPassword: "nope", newPassword: "new-password-1" }, await authed());
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("wrong_password");
    expect(h.um.updateUser).not.toHaveBeenCalled();
  });

  it("checks the new password's length and rate limits password changes", async () => {
    const short = await post("/auth/password/change", { currentPassword: "old-password", newPassword: "short" }, await authed());
    expect(short.status).toBe(400);
    expect((await short.json()).error.code).toBe("invalid_request");
    vi.spyOn(env.AUTH_RATE_LIMITER, "limit").mockResolvedValueOnce({ success: false });
    const limited = await post("/auth/password/change", { currentPassword: "old-password", newPassword: "new-password-1" }, await authed());
    expect(limited.status).toBe(429);
    expect(h.um.authenticateWithPassword).not.toHaveBeenCalled();
  });

  it("deletes the account: signs out every device, clears stored data, then deletes the user", async () => {
    const store = env.USER_STORE.getByName("user_1");
    await store.takeAtlasRequest(1);
    expect(await store.takeAtlasRequest(1)).toBe(false); // today's one message is used
    h.um.getUser.mockResolvedValue(workosUser);
    h.um.listSessions.mockResolvedValue(sessions({ id: "s1", authMethod: "password", status: "active" }, { id: "s2", authMethod: "oauth", status: "revoked" }, { id: "s3", authMethod: "oauth", status: "active" }));
    h.um.revokeSession.mockResolvedValue(undefined);
    h.um.deleteUser.mockResolvedValue(undefined);
    const res = await post("/auth/account/delete", { email: "A@B.co" }, await authed());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(h.um.revokeSession.mock.calls).toEqual([[{ sessionId: "s1" }], [{ sessionId: "s3" }]]);
    expect(h.um.deleteUser).toHaveBeenCalledWith("user_1");
    expect(Math.max(...h.um.revokeSession.mock.invocationCallOrder)).toBeLessThan(h.um.deleteUser.mock.invocationCallOrder[0]);
    expect(await store.takeAtlasRequest(1)).toBe(true); // the count was cleared
  });

  it("refuses to delete when the email does not match, and changes nothing", async () => {
    h.um.getUser.mockResolvedValue(workosUser);
    const res = await post("/auth/account/delete", { email: "someone@else.co" }, await authed());
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("email_mismatch");
    expect(h.um.listSessions).not.toHaveBeenCalled();
    expect(h.um.deleteUser).not.toHaveBeenCalled();
  });

  it("keeps the account and its data when signing devices out fails", async () => {
    const store = env.USER_STORE.getByName("user_1");
    await store.takeAtlasRequest(1);
    h.um.getUser.mockResolvedValue(workosUser);
    h.um.listSessions.mockResolvedValue(sessions({ id: "s1", authMethod: "password", status: "active" }));
    h.um.revokeSession.mockRejectedValue(new GenericServerException(500, "down", {}, "req_1"));
    const res = await post("/auth/account/delete", { email: "a@b.co" }, await authed());
    expect(res.status).toBe(500);
    expect(h.um.deleteUser).not.toHaveBeenCalled();
    expect(await store.takeAtlasRequest(1)).toBe(false); // not cleared
  });
});
