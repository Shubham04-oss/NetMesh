import { describe, expect, test } from "vitest";
import { limitHint, resetTime, usageLevel, usedLine, type Limit } from "./usage";

// Local times, so the test holds in any time zone.
const now = new Date(2026, 11, 13, 14, 0).getTime(); // Sun 2:00 PM
const today = new Date(2026, 11, 13, 16, 30).getTime();
const monday = new Date(2026, 11, 14, 9, 0).getTime();
const en = "en-US";

describe("reset times", () => {
  test("later today reads as a time, another day as weekday and time", () => {
    expect(resetTime(today, now, en)).toBe("at 4:30 PM");
    expect(resetTime(monday, now, en)).toBe("Mon 9:00 AM");
  });

  test("usage bar line, with or without a reset time", () => {
    expect(usedLine({ kind: "five_hour", used: 42.4, resetsAt: today }, now, en)).toBe("42% used · resets at 4:30 PM");
    expect(usedLine({ kind: "seven_day", used: 18, resetsAt: monday }, now, en)).toBe("18% used · resets Mon 9:00 AM");
    expect(usedLine({ kind: "seven_day", used: 18 }, now, en)).toBe("18% used");
  });

  test("bar colour turns at 80% and 100%", () => {
    expect([usageLevel(79), usageLevel(80), usageLevel(100)]).toEqual(["ok", "needs", "full"]);
  });
});

describe("composer hint", () => {
  const limit = (l: Partial<Limit>): Limit => ({ id: "1", type: "limit", status: "allowed_warning", window: "five_hour", ...l });

  test("warns near a limit and says when it resets", () => {
    expect(limitHint(limit({ used: 85, resetsAt: today }), "Atlas", now, en)).toBe("You’ve used 85% of your 5-hour limit. It resets at 4:30 PM.");
    expect(limitHint(limit({ window: "seven_day", used: 90.2, resetsAt: monday }), "Atlas", now, en))
      .toBe("You’ve used 90% of your weekly limit. It resets Mon 9:00 AM.");
    expect(limitHint(limit({}), "Atlas", now, en)).toBe("You’re close to your 5-hour limit.");
  });

  test("names the agent when the limit is reached", () => {
    expect(limitHint(limit({ status: "rejected", resetsAt: today }), "Atlas", now, en))
      .toBe("You’ve reached your 5-hour limit. Atlas can answer again at 4:30 PM.");
    expect(limitHint(limit({ status: "rejected", window: "seven_day", resetsAt: monday }), "Nova", now, en))
      .toBe("You’ve reached your weekly limit. Nova can answer again Mon 9:00 AM.");
  });

  test("says nothing once allowed again or past the reset", () => {
    expect(limitHint(limit({ status: "allowed" }), "Atlas", now)).toBeNull();
    expect(limitHint(limit({ status: "rejected", resetsAt: now - 1 }), "Atlas", now)).toBeNull();
  });
});
