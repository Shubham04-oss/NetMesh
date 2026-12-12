import { env } from "cloudflare:workers";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from "jose";
import { beforeAll, describe, expect, it, vi } from "vitest";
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
const token = () => new SignJWT({ sid: "s1" }).setProtectedHeader({ alg: "RS256", kid: "k1" }).setSubject("user_1").setExpirationTime("5m").sign(key);
const chat = async (body: unknown, auth = true) =>
  app.request("/agents/atlas/chat", {
    method: "POST",
    headers: { "content-type": "application/json", ...(auth ? { authorization: `Bearer ${await token()}` } : {}) },
    body: JSON.stringify(body),
  }, env);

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
});
