import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import type { AgentEvent, Health } from "@netmesh/shared";
import { authRoutes, requireAuth, type ApiErrorBody } from "./auth";
import { atlas, chunkMapper } from "./atlas";
import { atlasLimits } from "./limits";

export { UserStore } from "./limits";

const CloudChatBody = z.object({
  id: z.string().min(1).max(100),
  messages: z.array(z.discriminatedUnion("role", [
    z.object({ role: z.literal("user"), content: z.string().min(1).max(20_000) }),
    z.object({ role: z.literal("assistant"), content: z.string().min(1).max(20_000) }),
  ])).min(1).max(50),
});

// ponytail: hono pinned to 4.13.x until @mastra/hono supports Hono 5
const app = new Hono<{ Bindings: Env }>()
  // Desktop webview origins: macOS/Linux, Windows, and Vite dev.
  .use(cors({ origin: ["tauri://localhost", "http://tauri.localhost", "http://localhost:1420"] }))
  .get("/health", (c) => c.json<Health>({ ok: true, service: "netmesh-api" }))
  .route("/auth", authRoutes)
  // Streams AgentEvent lines. The conversation is sent whole each time.
  // ponytail: no server-side memory yet; move threads into a Durable Object when chats need to sync across devices.
  .post("/agents/atlas/chat", requireAuth, zValidator("json", CloudChatBody), atlasLimits, async (c) => {
    const { id, messages } = c.req.valid("json");
    const started = Date.now();
    const { map, flush } = chunkMapper(id);
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async start(ctl) {
        const send = (e: AgentEvent) => ctl.enqueue(enc.encode(JSON.stringify(e) + "\n"));
        let failed = false;
        try {
          const out = await atlas.stream(messages, { abortSignal: c.req.raw.signal });
          for await (const chunk of out.fullStream) for (const e of map(chunk)) { failed ||= e.type === "error"; send(e); }
          flush().forEach(send);
          if (!failed) send({ id, type: "done", turns: 1, ms: Date.now() - started });
        } catch (err) {
          console.error(err);
          if (!c.req.raw.signal.aborted) send({ id, type: "error", message: "Atlas ran into a problem. Try again." });
        } finally {
          ctl.close();
        }
      },
    });
    return new Response(body, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
  });

app.onError((e, c) => {
  // e.g. malformed JSON body from the validator
  if (e instanceof HTTPException && e.status < 500) return c.json<ApiErrorBody>({ error: { code: "invalid_request", message: "Request is invalid." } }, e.status);
  console.error(e);
  return c.json<ApiErrorBody>({ error: { code: "server_error", message: "Something went wrong. Try again later." } }, 500);
});

export type AppType = typeof app;
export default app;
