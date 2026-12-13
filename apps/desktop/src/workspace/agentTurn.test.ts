import { describe, expect, it } from "vitest";
import { applyAgentEvent, stopTurn, toBlocks } from "./agentTurn";
import type { AssistantMessage } from "./mock";

const base: AssistantMessage = { id: "a", role: "assistant", phase: "thinking", live: true, steps: [], stepStatus: [], reply: [] };
const step = (m: AssistantMessage, e: Parameters<typeof applyAgentEvent>[1]) => ({ ...m, ...applyAgentEvent(m, e) });

describe("agent turn", () => {
  it("splits text into paragraphs and bullets", () => {
    expect(toBlocks("Hi there\n\n- one\n* two\n")).toEqual([{ text: "Hi there" }, { text: "one", bullet: true }, { text: "two", bullet: true }]);
  });

  it("runs tools, streams text and finishes", () => {
    let m = step(base, { id: "x", type: "tool", toolId: "t1", label: "Reading a", doneLabel: "Read a" });
    m = step(m, { id: "x", type: "tool", toolId: "t2", label: "Reading b", doneLabel: "Read b" });
    m = step(m, { id: "x", type: "tool_done", toolId: "t1", ok: true });
    m = step(m, { id: "x", type: "tool_done", toolId: "t2", ok: false });
    expect(m.stepStatus).toEqual(["done", "fail"]);
    m = step(m, { id: "x", type: "text", text: "Answer" });
    expect(m).toMatchObject({ phase: "streaming", reply: [{ text: "Answer" }] });
    m = step(m, { id: "x", type: "done", turns: 2, ms: 6400, messageId: "r1" });
    expect(m).toMatchObject({ phase: "done", chip: "Worked for 6s · 2 steps", messageId: "r1" });
  });

  it("ignores results for unknown tools and shows errors", () => {
    expect(applyAgentEvent(base, { id: "x", type: "tool_done", toolId: "nope", ok: true })).toEqual({});
    expect(applyAgentEvent(base, { id: "x", type: "error", message: "No key" })).toMatchObject({ phase: "error", error: { body: "No key" } });
  });

  it("builds the reply from streamed pieces, a new paragraph after each tool call", () => {
    let m = step(base, { id: "x", type: "delta", text: "Look" });
    m = step(m, { id: "x", type: "delta", text: "ing now" });
    expect(m.reply).toEqual([{ text: "Looking now" }]);
    m = step(m, { id: "x", type: "tool", toolId: "t1", label: "Reading a", doneLabel: "Read a" });
    m = step(m, { id: "x", type: "delta", text: "Found it:\n- one" });
    expect(m).toMatchObject({ phase: "streaming", reply: [{ text: "Looking now" }, { text: "Found it:" }, { text: "one", bullet: true }] });
  });

  it("keeps the context and suggestions that arrive after the turn, dropping stale suggestions", () => {
    let m = step({ ...base, suggestions: ["old"] }, { id: "x", type: "done", turns: 1, ms: 900 });
    expect(m.suggestions).toBeUndefined();
    m = step(m, { id: "x", type: "context", used: 42000, max: 100000 });
    m = step(m, { id: "x", type: "suggestions", items: ["a", "b", "c", "d"] });
    expect(m).toMatchObject({ phase: "done", context: { used: 42000, max: 100000 }, suggestions: ["a", "b", "c"] });
  });

  describe("approval cards", () => {
    const edit = { id: "ask1", type: "approval" as const, toolId: "t1", tool: "Edit", summary: "Edit a file", target: "a.ts", preview: "- a\n+ b" };
    const waiting = () => step(step({ ...base, prompt: "fix it" }, { id: "ask1", type: "tool", toolId: "t1", label: "Editing a.ts", doneLabel: "Edit a.ts" }), edit);

    it("waits on a change until it is answered, then shows the answer on its step", () => {
      let m = waiting();
      expect(m.waiting).toEqual([{ id: "ask1", toolId: "t1", tool: "Edit", summary: "Edit a file", target: "a.ts", preview: "- a\n+ b" }]);
      expect(step(m, edit).waiting).toHaveLength(1); // the same request twice is one card
      m = step(m, { id: "ask1", type: "approval_done", toolId: "t1", allowed: true });
      expect(m.waiting).toBeUndefined();
      expect(m.steps?.[0].approved).toBe(true);
      // The sidecar's own confirmation, after the app settled it, changes nothing.
      expect(step(m, { id: "ask1", type: "approval_done", toolId: "t1", allowed: true })).toEqual(m);
    });

    it("settles only the card answered when several wait", () => {
      let m = step(step(waiting(), { id: "ask1", type: "tool", toolId: "t2", label: "Running ls", doneLabel: "Run ls" }),
        { ...edit, toolId: "t2", tool: "Bash", summary: "Run a command", target: "ls", preview: undefined });
      m = step(m, { id: "ask1", type: "approval_done", toolId: "t2", allowed: false });
      expect(m.waiting?.map((a) => a.toolId)).toEqual(["t1"]);
      expect(m.steps?.map((s) => s.approved)).toEqual([undefined, false]);
    });

    it("never outlives its turn: the end, an error or Stop declines it", () => {
      for (const end of [{ id: "x", type: "done", turns: 1, ms: 10 }, { id: "x", type: "error", message: "gone" }] as const) {
        const m = step(waiting(), end);
        expect(m.waiting).toBeUndefined();
        expect(m.steps?.[0].approved).toBe(false);
      }
      const stopped = { ...waiting(), ...stopTurn(waiting()) };
      expect(stopped).toMatchObject({ phase: "stopped", waiting: undefined });
      expect(stopped.steps?.[0].approved).toBe(false); // the steps stay: an approved change may already have run
    });

    it("Stop still clears a turn that showed nothing", () => {
      expect(stopTurn({ ...base, prompt: "hi" })).toEqual({ phase: "idle", steps: undefined, live: false, waiting: undefined });
    });
  });
});
