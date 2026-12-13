import { describe, expect, it } from "vitest";
import { replayTurns, toConversation } from "./history";

describe("saved chats", () => {
  const now = new Date(2026, 11, 13, 15, 0);
  const summary = (updated: Date) => ({ sessionId: "s1", title: "Readme", updated: updated.getTime(), cwd: "/w" });

  it("lists a saved chat by when it last changed, with its session to resume", () => {
    expect(toConversation(summary(new Date(2026, 11, 13, 14, 59, 30)), "local", now)).toEqual({
      id: "s1", sessionId: "s1", title: "Readme", group: "Today", agentId: "local", preview: "", updated: "now", messages: [], cwd: "/w",
    });
    expect(toConversation(summary(new Date(2026, 11, 13, 14, 20)), "local", now).updated).toBe("40m");
    expect(toConversation(summary(new Date(2026, 11, 13, 9, 0)), "local", now).updated).toBe("6h");
    expect(toConversation(summary(new Date(2026, 11, 12, 23, 0)), "local", now).group).toBe("Earlier");
  });

  it("replays each saved turn into a question and a finished answer", () => {
    const [q1, a1, q2, a2] = replayTurns([
      { prompt: "What is here?", events: [
        { id: "h", type: "tool", toolId: "t1", label: "Reading a.md", doneLabel: "Read a.md" },
        { id: "h", type: "tool_done", toolId: "t1", ok: true },
        { id: "h", type: "tool", toolId: "t2", label: "Reading b.md", doneLabel: "Read b.md" }, // cut off by Stop
        { id: "h", type: "text", text: "A readme.\n- one" },
      ] },
      { prompt: "And now?", events: [{ id: "h", type: "text", text: "Still a readme." }], messageId: "r2" },
    ]);
    expect(q1).toEqual({ id: "h0u", role: "user", text: "What is here?" });
    expect(a1).toMatchObject({ phase: "done", open: false, chip: "2 steps", stepStatus: ["done", "fail"], prompt: "What is here?",
      reply: [{ text: "A readme." }, { text: "one", bullet: true }] });
    expect(a1).not.toHaveProperty("live");
    expect(q2).toMatchObject({ role: "user", text: "And now?" });
    expect(a2).toMatchObject({ phase: "done", steps: undefined, reply: [{ text: "Still a readme." }], messageId: "r2" }); // so it can be branched
  });

  it("replays past approvals as settled steps, never as cards to answer", () => {
    const [, a] = replayTurns([{ prompt: "Tidy up", events: [
      { id: "h", type: "tool", toolId: "e1", label: "Editing a.ts", doneLabel: "Edit a.ts" },
      { id: "h", type: "tool_done", toolId: "e1", ok: true },
      { id: "h", type: "approval_done", toolId: "e1", allowed: true },
      { id: "h", type: "tool", toolId: "b1", label: "Running rm -rf build", doneLabel: "Run rm -rf build" },
      { id: "h", type: "tool_done", toolId: "b1", ok: false },
      { id: "h", type: "approval_done", toolId: "b1", allowed: false },
    ] }]);
    expect(a).toMatchObject({ phase: "done", stepStatus: ["done", "fail"] });
    expect(a.role === "assistant" && a.steps?.map((s) => s.approved)).toEqual([true, false]);
    expect(a.role === "assistant" && a.waiting).toBeUndefined();
  });
});
