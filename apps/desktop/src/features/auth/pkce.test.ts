import { beforeEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({ handler: null as null | ((url: string) => void), opened: [] as string[] }));
vi.mock("./native", () => ({
  onAuthCallback: async (h: (url: string) => void) => {
    native.handler = h;
    return () => (native.handler = null);
  },
  openExternal: async (url: string) => void native.opened.push(url),
}));

const { createPkce, randomString, runOAuth } = await import("./pkce");

const user = { id: "u", email: "ada@oryxa.in", emailVerified: true, firstName: null, lastName: null, profilePictureUrl: null };
let bodies: Record<string, any> = {};
const b64u = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

beforeEach(() => {
  native.handler = null;
  native.opened = [];
  bodies = {};
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      bodies[path] = JSON.parse(init.body as string);
      const out =
        path === "/auth/oauth/url"
          ? { url: `https://auth.example.com/authorize?state=${bodies[path].state}` }
          : { status: "authenticated", user, session: { accessToken: "a", refreshToken: "r" } };
      return new Response(JSON.stringify(out), { status: 200 });
    }),
  );
});

/** Waits until the browser was opened, then returns the state the flow sent. */
async function opened() {
  await vi.waitFor(() => expect(native.opened).toHaveLength(1));
  return bodies["/auth/oauth/url"].state as string;
}

describe("pkce", () => {
  it("makes a 43-char base64url verifier and its S256 challenge", async () => {
    const { verifier, challenge } = await createPkce();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    expect(challenge).toBe(b64u(digest));
    expect(randomString()).not.toBe(randomString());
  });

  it("matches the RFC 7636 test vector", async () => {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"));
    expect(b64u(digest)).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });
});

describe("runOAuth", () => {
  it("exchanges the code with the verifier when the state matches", async () => {
    const result = runOAuth("GoogleOAuth");
    const state = await opened();
    expect(bodies["/auth/oauth/url"]).toMatchObject({ provider: "GoogleOAuth" });
    native.handler!(`oryxa://auth/callback?code=abc&state=${state}`);
    await expect(result).resolves.toMatchObject({ status: "authenticated" });
    const { codeChallenge } = bodies["/auth/oauth/url"];
    const { code, codeVerifier } = bodies["/auth/oauth/exchange"];
    expect(code).toBe("abc");
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codeVerifier));
    expect(b64u(digest)).toBe(codeChallenge);
    expect(native.handler).toBeNull(); // unsubscribed
  });

  it("rejects a callback whose state does not match, without exchanging", async () => {
    const result = runOAuth("GitHubOAuth");
    await opened();
    native.handler!("oryxa://auth/callback?code=abc&state=forged-state-value");
    await expect(result).rejects.toMatchObject({ code: "state_mismatch" });
    expect(bodies["/auth/oauth/exchange"]).toBeUndefined();
  });

  it("ignores unrelated deep links and surfaces provider errors", async () => {
    const result = runOAuth("GoogleOAuth");
    const state = await opened();
    native.handler!("oryxa://auth/reset?token=t");
    native.handler!(`oryxa://auth/callback?error=access_denied&error_description=Nope&state=${state}`);
    await expect(result).rejects.toMatchObject({ code: "access_denied", message: "Nope" });
  });

  it("can be cancelled and times out", async () => {
    const ctl = new AbortController();
    const cancelled = runOAuth("GoogleOAuth", { signal: ctl.signal });
    await opened();
    ctl.abort();
    await expect(cancelled).rejects.toMatchObject({ code: "cancelled" });
    expect(native.handler).toBeNull();

    native.opened = [];
    await expect(runOAuth("GoogleOAuth", { timeoutMs: 20 })).rejects.toMatchObject({ code: "timeout" });
  });
});
