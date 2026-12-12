import { beforeEach, describe, expect, it, vi } from "vitest";

// Mirrors the Rust side: one auth URL slot that take_auth_url empties, plus a bare "auth-callback" signal.
const tauri = vi.hoisted(() => ({ slot: null as string | null, listeners: [] as (() => void)[] }));
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => true,
  invoke: async (cmd: string) => {
    if (cmd !== "take_auth_url") throw new Error(`unexpected ${cmd}`);
    const url = tauri.slot;
    tauri.slot = null;
    return url;
  },
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (_event: string, cb: () => void) => {
    tauri.listeners.push(cb);
    return () => (tauri.listeners = tauri.listeners.filter((l) => l !== cb));
  },
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: async () => {} }));

let onAuthCallback: typeof import("./auth").onAuthCallback;
const tick = () => new Promise((r) => setTimeout(r, 0));
const arrive = async (url: string) => {
  tauri.slot = url;
  for (const l of tauri.listeners) l();
  await tick();
};

beforeEach(async () => {
  tauri.slot = null;
  tauri.listeners = [];
  vi.resetModules();
  ({ onAuthCallback } = await import("./auth"));
});

describe("onAuthCallback", () => {
  it("delivers each link to every registered handler", async () => {
    const reset: string[] = [];
    const oauth: string[] = [];
    await onAuthCallback((u) => reset.push(u));
    await onAuthCallback((u) => oauth.push(u));
    await arrive("oryxa://auth/callback?code=c&state=s");
    expect(reset).toEqual(["oryxa://auth/callback?code=c&state=s"]);
    expect(oauth).toEqual(["oryxa://auth/callback?code=c&state=s"]);
  });

  it("delivers the launch link to a handler that registers after it arrived", async () => {
    tauri.slot = "oryxa://auth/reset?token=t";
    const got: string[] = [];
    await onAuthCallback((u) => got.push(u));
    expect(got).toEqual(["oryxa://auth/reset?token=t"]);
  });

  it("stops delivering after unsubscribe and keeps a link that arrives with no handler", async () => {
    const got: string[] = [];
    const off = await onAuthCallback((u) => got.push(u));
    off();
    await arrive("oryxa://auth/reset?token=t");
    expect(got).toEqual([]);
    expect(tauri.slot).toBe("oryxa://auth/reset?token=t");
    const later: string[] = [];
    await onAuthCallback((u) => later.push(u));
    expect(later).toEqual(["oryxa://auth/reset?token=t"]);
  });
});
