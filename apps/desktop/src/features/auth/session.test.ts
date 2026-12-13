import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const kc = vi.hoisted(() => ({ token: null as string | null }));
vi.mock("./native", () => ({
  saveRefreshToken: async (t: string) => void (kc.token = t),
  loadRefreshToken: async () => kc.token,
  clearRefreshToken: async () => void (kc.token = null),
}));
const { createAuthStore, jwtExpiry } = await import("./session");

const user = { id: "u", email: "ada@oryxa.in", emailVerified: true, firstName: null, lastName: null, profilePictureUrl: null };
const jwt = (exp: number) => `h.${btoa(JSON.stringify({ exp })).replace(/=+$/, "")}.s`;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

beforeEach(() => void (kc.token = null));
afterEach(() => vi.unstubAllGlobals());

describe("session store", () => {
  it("decodes exp from a JWT", () => {
    expect(jwtExpiry(jwt(1_700_000_000))).toBe(1_700_000_000_000);
    expect(jwtExpiry("garbage")).toBeNull();
  });

  it("restores from the keychain, keeps the rotated refresh token, and refreshes only once at a time", async () => {
    kc.token = "r1";
    const fetch = vi.fn(async (url: string) =>
      url.endsWith("/auth/refresh") ? json(200, { accessToken: jwt(Date.now() / 1000 + 3600), refreshToken: "r2" }) : json(200, user),
    );
    vi.stubGlobal("fetch", fetch);
    const store = createAuthStore();
    await Promise.all([store.init(), store.init()]);
    expect(store.getState()).toMatchObject({ status: "signed_in", user });
    expect(kc.token).toBe("r2");
    expect(fetch.mock.calls.filter(([u]) => String(u).endsWith("/auth/refresh"))).toHaveLength(1);
    expect(await store.getAccessToken()).toMatch(/^h\./);
  });

  it("signs out locally and clears the keychain when the refresh token is rejected", async () => {
    kc.token = "stale";
    vi.stubGlobal("fetch", vi.fn(async () => json(401, { error: { code: "invalid_refresh_token", message: "x" } })));
    const store = createAuthStore();
    await store.init();
    expect(store.getState().status).toBe("signed_out");
    expect(kc.token).toBeNull();
  });

  it("keeps the refresh token when the server is unreachable", async () => {
    kc.token = "r1";
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
    const store = createAuthStore();
    await store.init();
    expect(store.getState()).toMatchObject({ status: "signed_out", notice: expect.any(String) });
    expect(kc.token).toBe("r1");
  });

  it("complete() stores the session; email_verification_required does not sign in", async () => {
    const store = createAuthStore();
    await store.complete({ status: "email_verification_required", email: "", pendingAuthenticationToken: "p" });
    expect(store.getState().status).toBe("loading");
    await store.complete({ status: "authenticated", user, session: { accessToken: jwt(Date.now() / 1000 + 3600), refreshToken: "r9" } });
    expect(store.getState().status).toBe("signed_in");
    expect(kc.token).toBe("r9");
    vi.stubGlobal("fetch", vi.fn(async () => json(200, { ok: true })));
    await store.signOut();
    expect(store.getState().status).toBe("signed_out");
    expect(kc.token).toBeNull();
  });

  it("deleteAccount signs out and clears the keychain only once the server deleted the account", async () => {
    const store = createAuthStore();
    await store.complete({ status: "authenticated", user, session: { accessToken: jwt(Date.now() / 1000 + 3600), refreshToken: "r1" } });
    vi.stubGlobal("fetch", vi.fn(async () => json(400, { error: { code: "email_mismatch", message: "That email doesn’t match your account." } })));
    await expect(store.deleteAccount("other@oryxa.in")).rejects.toMatchObject({ code: "email_mismatch" });
    expect(store.getState().status).toBe("signed_in");
    expect(kc.token).toBe("r1");
    const fetch = vi.fn(async () => json(200, { ok: true }));
    vi.stubGlobal("fetch", fetch);
    await store.deleteAccount("ada@oryxa.in");
    expect(String((fetch.mock.calls[0] as unknown as [string])[0])).toMatch(/\/auth\/account\/delete$/);
    expect(store.getState()).toMatchObject({ status: "signed_out", user: null, notice: "Your account is deleted." });
    expect(kc.token).toBeNull();
  });
});
