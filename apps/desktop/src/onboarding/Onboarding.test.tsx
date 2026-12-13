import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Onboarding, claudeOf, needsOnboarding, primaryLabel } from "./Onboarding";

const status = { id: "s", type: "status" as const, installed: true };

describe("when onboarding shows", () => {
  it("shows until it is finished on this Mac, for new and existing users alike", () => {
    expect(needsOnboarding({})).toBe(true);
    expect(needsOnboarding({ agentName: "Nova", folder: "/Users/me/Projects" })).toBe(true);
    expect(needsOnboarding({ onboarded: true })).toBe(false);
  });
});

describe("Claude Code step", () => {
  it("maps the status check to a state", () => {
    expect(claudeOf(null)).toEqual({ state: "checking" });
    expect(claudeOf({ error: "Claude Code didn’t answer." })).toEqual({ state: "error", error: "Claude Code didn’t answer." });
    expect(claudeOf({ ...status, installed: false })).toEqual({ state: "install" });
    expect(claudeOf(status)).toEqual({ state: "signin" });
  });

  it("says who is signed in, or that a key is used", () => {
    expect(claudeOf({ ...status, billing: "plan", email: "me@example.com", plan: "max" })).toEqual({ state: "ready", line: "Signed in as me@example.com · Max" });
    expect(claudeOf({ ...status, billing: "plan" })).toEqual({ state: "ready", line: "Signed in" });
    expect(claudeOf({ ...status, billing: "apiKey", email: "me@example.com" })).toEqual({ state: "ready", line: "Using your Anthropic API key" });
  });

  it("offers Set up later until Claude Code is ready", () => {
    const ready = claudeOf({ ...status, billing: "plan" });
    expect(primaryLabel(0, { state: "checking" })).toBe("Continue");
    expect(primaryLabel(1, ready)).toBe("Continue");
    for (const c of [{ state: "checking" }, { state: "install" }, { state: "signin" }, { state: "error", error: "x" }] as const) expect(primaryLabel(1, c)).toBe("Set up later");
    expect(primaryLabel(2, { state: "install" })).toBe("Start");
  });
});

describe("first step", () => {
  it("names the agent, with no Back and step 1 of 3 announced", () => {
    const html = renderToStaticMarkup(<Onboarding onDone={() => {}} />);
    expect(html).toContain("Name your agent");
    expect(html).toContain("Step 1 of 3");
    expect(html).toContain('placeholder="Atlas"');
    expect(html).not.toContain("Back");
    expect(html).toContain("Atlas, your agent, as a moon orbiting your planet");
  });
});
