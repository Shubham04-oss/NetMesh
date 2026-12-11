import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import type { Health } from "@netmesh/shared";
import { authRoutes, type ApiErrorBody } from "./auth";

// ponytail: hono pinned to 4.13.x until @mastra/hono supports Hono 5
const app = new Hono<{ Bindings: Env }>()
  // Desktop webview origins: macOS/Linux, Windows, and Vite dev.
  .use(cors({ origin: ["tauri://localhost", "http://tauri.localhost", "http://localhost:1420"] }))
  .get("/health", (c) => c.json<Health>({ ok: true, service: "netmesh-api" }))
  .route("/auth", authRoutes);

app.onError((e, c) => {
  // e.g. malformed JSON body from the validator
  if (e instanceof HTTPException && e.status < 500) return c.json<ApiErrorBody>({ error: { code: "invalid_request", message: "Request is invalid." } }, e.status);
  console.error(e);
  return c.json<ApiErrorBody>({ error: { code: "server_error", message: "Something went wrong. Try again later." } }, 500);
});

export type AppType = typeof app;
export default app;
