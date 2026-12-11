import { Hono } from "hono";
import type { Health } from "@netmesh/shared";

// ponytail: hono pinned to 4.13.x until @mastra/hono supports Hono 5
const app = new Hono<{ Bindings: Env }>().get("/health", (c) =>
  c.json<Health>({ ok: true, service: "netmesh-api" }),
);

export type AppType = typeof app;
export default app;
