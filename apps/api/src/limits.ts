import { DurableObject } from "cloudflare:workers";
import { createMiddleware } from "hono/factory";
import type { AccessClaims, ApiErrorBody } from "./auth";

/** Per-user state, one instance per WorkOS user id. Today it only counts Atlas requests. */
export class UserStore extends DurableObject<Env> {
  /** Counts one Atlas request for today (UTC). Returns false, without counting, once `limit` is used up. */
  async takeAtlasRequest(limit: number): Promise<boolean> {
    const day = new Date().toISOString().slice(0, 10);
    const saved = await this.ctx.storage.get<{ day: string; used: number }>("atlas");
    const used = saved?.day === day ? saved.used : 0;
    if (!(used < limit)) return false; // also blocks when the limit is not a number, so a broken setting cannot switch the cap off
    await this.ctx.storage.put("atlas", { day, used: used + 1 });
    return true;
  }

  /** Deletes everything kept for this user, when their account is deleted. */
  async clear(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}

const tooMany = (message: string) => Response.json({ error: { code: "rate_limited", message } } satisfies ApiErrorBody, { status: 429 });

/** Per-user short-term rate limit, then the daily cap. Runs after auth and validation, before the model. */
// ponytail: counts requests, not tokens; count usage tokens per user if long chats make cost per request uneven.
export const atlasLimits = createMiddleware<{ Bindings: Env; Variables: { auth: AccessClaims } }>(async (c, next) => {
  const user = c.var.auth.sub;
  if (!(await c.env.ATLAS_RATE_LIMITER.limit({ key: user })).success)
    return tooMany("You’re sending messages to Atlas too quickly. Wait a minute and try again.");
  const limit = Number(c.env.ATLAS_DAILY_LIMIT);
  if (!(await c.env.USER_STORE.getByName(user).takeAtlasRequest(limit)))
    return tooMany(`You’ve used all ${limit} of today’s Atlas messages. The limit resets at midnight UTC.`);
  await next();
});
