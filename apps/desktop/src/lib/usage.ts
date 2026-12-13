// Words for the Claude plan's usage limits: the meter in Settings and the hint above the composer.
import type { AgentEvent } from "@netmesh/shared";

export type Limit = Extract<AgentEvent, { type: "limit" }>;
export type UsageWindow = NonNullable<Extract<AgentEvent, { type: "usage" }>["windows"]>[number];

/** "5-hour limit", "weekly limit", … from Claude Code's window name. */
export function limitName(window: string): string {
  if (window === "five_hour") return "5-hour limit";
  if (window === "seven_day_opus") return "weekly Opus limit";
  if (window === "seven_day_sonnet") return "weekly Sonnet limit";
  if (window.startsWith("seven_day")) return "weekly limit";
  return "usage limit";
}

/** "at 4:30 PM" later today, otherwise "Mon 9:00 AM". */
export function resetTime(at: number, now = Date.now(), locale?: string): string {
  const d = new Date(at);
  // Newer ICU puts a narrow no-break space before AM/PM; keep plain text the same everywhere.
  const fmt = (s: string) => s.replace(/[\u202f\u00a0]/g, " ");
  const time = { hour: "numeric", minute: "2-digit" } as const;
  if (d.toDateString() === new Date(now).toDateString()) return `at ${fmt(d.toLocaleTimeString(locale, time))}`;
  return fmt(d.toLocaleString(locale, { weekday: "short", ...time }).replace(",", ""));
}

/** "42% used · resets at 4:30 PM", for a usage bar. */
export function usedLine(w: UsageWindow, now = Date.now(), locale?: string): string {
  return `${Math.round(w.used)}% used${w.resetsAt ? ` · resets ${resetTime(w.resetsAt, now, locale)}` : ""}`;
}

/** The bar's colour: normal, "needs" from 80% and "full" at 100%. */
export const usageLevel = (used: number) => (used >= 100 ? "full" : used >= 80 ? "needs" : "ok");

/** The composer hint for the latest limit event, or null when there's nothing to say (allowed, or the window has reset). */
export function limitHint(l: Limit, agentName: string, now = Date.now(), locale?: string): string | null {
  if (l.status === "allowed" || (l.resetsAt && l.resetsAt <= now)) return null;
  const name = limitName(l.window);
  const when = l.resetsAt ? resetTime(l.resetsAt, now, locale) : null;
  if (l.status === "rejected") return `You’ve reached your ${name}.${when ? ` ${agentName} can answer again ${when}.` : ""}`;
  const used = l.used != null ? `You’ve used ${Math.round(l.used)}% of your ${name}.` : `You’re close to your ${name}.`;
  return `${used}${when ? ` It resets ${when}.` : ""}`;
}
