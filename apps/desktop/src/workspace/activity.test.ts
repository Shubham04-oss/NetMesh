import { afterEach, describe, expect, it, vi } from "vitest";
import { ago, elapsed, needsYou, nowRun, readFiles, recentSteps } from "./activity";
import { applyAgentEvent } from "./agentTurn";
import type { AssistantMessage, Conversation } from "./mock";

const chat = (id: string, m: AssistantMessage): Conversation =>
  ({ id, title: `Chat ${id}`, group: "Today", agentId: "workspace-reader", preview: "", updated: "now", cwd: "/w", messages: [m] });
const turn = (started: number): AssistantMessage =>
  ({ id: "a", role: "assistant", phase: "thinking", live: true, started, steps: [], stepStatus: [], reply: [] });
const apply = (m: AssistantMessage, ...events: Parameters<typeof applyAgentEvent>[1][]) =>
  events.reduce((x, e) => ({ ...x, ...applyAgentEvent(x, e) }), m);
const tool = (toolId: string, label: string, path?: string) => ({ id: "x", type: "tool" as const, toolId, label: `Reading ${label}`, doneLabel: `Read ${label}`, path });
const done = (toolId: string, ok = true) => ({ id: "x", type: "tool_done" as const, toolId, ok });

afterEach(() => vi.restoreAllMocks());

describe("activity", () => {
  it("shows the latest run in progress and its current step", () => {
    expect(nowRun([chat("1", turn(5))])).toEqual({ chat: "Chat 1", step: "Thinking", started: 5 });
    const older = chat("1", apply(turn(5), tool("t1", "a", "/w/a")));
    const newer = chat("2", apply(turn(9), tool("t2", "b", "/w/b"), done("t2"), tool("t3", "c", "/w/c")));
    expect(nowRun([older, newer])).toEqual({ chat: "Chat 2", step: "Reading c", started: 9 });
    expect(nowRun([chat("1", apply(turn(5), { id: "x", type: "done", turns: 1, ms: 10 }))])).toBeNull();
  });

  it("says Needs you while a card waits, ahead of newer runs elsewhere", () => {
    const ask = { id: "x", type: "approval" as const, toolId: "t1", tool: "Bash", summary: "Run a command", target: "ls" };
    const waits = chat("1", apply(turn(5), { ...tool("t1", "a"), label: "Running ls" }, ask));
    const newer = chat("2", apply(turn(9), tool("t2", "b")));
    expect(needsYou(waits)).toBe(true);
    expect(needsYou(newer)).toBe(false);
    expect(nowRun([newer, waits])).toEqual({ chat: "Chat 1", step: "Needs you", started: 5, needs: true });
    // Answered, or its turn over: nobody waits.
    expect(needsYou(chat("1", apply(waits.messages[0] as AssistantMessage, { id: "x", type: "approval_done", toolId: "t1", allowed: true })))).toBe(false);
    expect(needsYou(chat("1", { ...(waits.messages[0] as AssistantMessage), phase: "stopped" }))).toBe(false);
  });

  it("lists finished tool calls newest first, with failures marked", async () => {
    let m = apply(turn(1), tool("t1", "a"));
    await new Promise((r) => setTimeout(r, 2));
    m = apply(m, tool("t2", "b"), tool("t3", "c"), done("t1"), done("t2", false));
    expect(recentSteps([chat("1", m)]).map((s) => [s.title, s.meta])).toEqual([["Read b", "Failed · Chat 1"], ["Read a", "Chat 1"]]);
  });

  it("lists files read once each, newest first, relative to the folder, skipping failed calls and the folder itself", () => {
    // Steps take their time from Date.now(): pin it per batch, so calls made together tie and keep their order.
    vi.spyOn(Date, "now").mockReturnValue(1000);
    let m = apply(turn(1), tool("t1", "a", "/w/src/a.ts"), done("t1"));
    vi.spyOn(Date, "now").mockReturnValue(2000);
    m = apply(m, tool("t2", "b", "/elsewhere/b"), done("t2"), tool("t3", "a", "/w/src/a.ts"), done("t3"),
      tool("t4", "x", "/w/x"), done("t4", false), tool("t5", "no path"), done("t5"), tool("t6", "glob", "/w/"), done("t6"));
    expect(readFiles([chat("1", m)]).map((f) => [f.path, f.label])).toEqual([["/elsewhere/b", "/elsewhere/b"], ["/w/src/a.ts", "src/a.ts"]]);
  });

  it("ignores steps from loaded history", () => {
    const old = apply({ ...turn(1), live: undefined, started: undefined }, tool("t1", "a", "/w/a"), done("t1"));
    expect(recentSteps([chat("1", old)])).toEqual([]);
    expect(readFiles([chat("1", old)])).toEqual([]);
  });

  it("formats times", () => {
    expect([ago(0, 30_000), ago(0, 5 * 60_000), ago(0, 3 * 3600_000), ago(0, 50 * 3600_000)]).toEqual(["now", "5m", "3h", "2d"]);
    expect([elapsed(42_000), elapsed(725_000), elapsed(-5)]).toEqual(["0:42", "12:05", "0:00"]);
  });
});
