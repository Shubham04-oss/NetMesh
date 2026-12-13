import { env } from "cloudflare:workers";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from "jose";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";
import app from "../src/index";
import { atlas, chunkMapper } from "../src/atlas";

const h = vi.hoisted(() => ({ jwks: null as unknown }));
vi.mock("../src/workos", () => ({ userManagement: () => ({}), jwks: () => h.jwks }));

let key: CryptoKey;
beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  key = pair.privateKey;
  h.jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256" }] });
});
const token = (sub: string) => new SignJWT({ sid: "s1" }).setProtectedHeader({ alg: "RS256", kid: "k1" }).setSubject(sub).setExpirationTime("5m").sign(key);
const chat = async (body: unknown, auth = true, sub = "user_1", e: Env = env) =>
  app.request("/agents/atlas/chat", {
    method: "POST",
    headers: { "content-type": "application/json", ...(auth ? { authorization: `Bearer ${await token(sub)}` } : {}) },
    body: JSON.stringify(body),
  }, e);
const hi = { id: "x", messages: [{ role: "user", content: "hi" }] };
const reply = () => vi.spyOn(atlas, "stream").mockImplementation(async () => ({ fullStream: (async function* () { yield* chunks; })() }) as never);

const chunks = [
  { type: "text-delta", payload: { text: "Let me " } },
  { type: "text-delta", payload: { text: "look." } },
  { type: "tool-call", payload: { toolCallId: "t1", toolName: "fetchPage", args: { url: "https://oryxa.in/about" } } },
  { type: "tool-result", payload: { toolCallId: "t1", toolName: "fetchPage", result: {} } },
  { type: "text-delta", payload: { text: "Done." } },
];

describe("atlas", () => {
  it("buffers text around tool calls", () => {
    const { map, flush } = chunkMapper("x");
    expect([...chunks.flatMap(map), ...flush()]).toEqual([
      { id: "x", type: "text", text: "Let me look." },
      { id: "x", type: "tool", toolId: "t1", label: "Reading oryxa.in", doneLabel: "Read oryxa.in" },
      { id: "x", type: "tool_done", toolId: "t1", ok: true },
      { id: "x", type: "text", text: "Done." },
    ]);
  });

  it("needs a signed-in user", async () => {
    expect((await chat({ id: "x", messages: [{ role: "user", content: "hi" }] }, false)).status).toBe(401);
  });

  it("rejects a bad body", async () => {
    expect((await chat({ id: "x", messages: [] })).status).toBe(400);
  });

  it("streams events and ends with done", async () => {
    vi.spyOn(atlas, "stream").mockResolvedValue({ fullStream: (async function* () { yield* chunks; })() } as never);
    const res = await chat({ id: "x", messages: [{ role: "user", content: "What is oryxa.in?" }] });
    expect(res.headers.get("content-type")).toBe("application/x-ndjson");
    const events = (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
    expect(events.map((e) => e.type)).toEqual(["text", "tool", "tool_done", "text", "done"]);
    expect(atlas.stream).toHaveBeenCalledWith([{ role: "user", content: "What is oryxa.in?" }], expect.anything());
  });

  it("turns a model failure into an error event", async () => {
    vi.spyOn(atlas, "stream").mockRejectedValue(new Error("401 from provider"));
    const events = (await (await chat({ id: "x", messages: [{ role: "user", content: "hi" }] })).text()).trim().split("\n").map((l) => JSON.parse(l));
    expect(events).toEqual([{ id: "x", type: "error", message: "Atlas ran into a problem. Try again." }]);
  });

  it("rate-limits each user on their own", async () => {
    // The local limiter's 60-second windows follow the wall clock, so a run that crosses a minute boundary
    // starts a fresh window and the 11th request passes. Count per key here instead, like the real limit of 10.
    const used = new Map<string, number>();
    const limiter = vi.spyOn(env.ATLAS_RATE_LIMITER, "limit").mockImplementation(async ({ key }) => {
      used.set(key, (used.get(key) ?? 0) + 1);
      return { success: used.get(key)! <= 10 };
    });
    onTestFinished(() => limiter.mockRestore());
    const stream = reply();
    stream.mockClear();
    for (let i = 0; i < 10; i++) expect((await chat(hi, true, "rate_a")).status).toBe(200);
    const res = await chat(hi, true, "rate_a");
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: { code: "rate_limited", message: expect.stringContaining("too quickly") } });
    expect(stream).toHaveBeenCalledTimes(10);
    expect((await chat(hi, true, "rate_b")).status).toBe(200);
  });

  it("caps each user's messages per day", async () => {
    const stream = reply();
    stream.mockClear();
    const capped = { ...env, ATLAS_DAILY_LIMIT: "2" };
    expect((await chat({ id: "x", messages: [] }, true, "day_a", capped)).status).toBe(400); // not counted
    for (let i = 0; i < 2; i++) expect((await chat(hi, true, "day_a", capped)).status).toBe(200);
    const res = await chat(hi, true, "day_a", capped);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: { code: "rate_limited", message: "You’ve used all 2 of today’s Atlas messages. The limit resets at midnight UTC." } });
    expect(stream).toHaveBeenCalledTimes(2);
    expect((await chat(hi, true, "day_b", capped)).status).toBe(200);
    expect((await chat(hi, true, "day_c", { ...env, ATLAS_DAILY_LIMIT: "oops" })).status).toBe(429); // a broken setting blocks
  });
});
