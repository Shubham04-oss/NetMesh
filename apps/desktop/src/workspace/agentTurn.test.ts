import { describe, expect, it } from "vitest";
import { applyAgentEvent, toBlocks } from "./agentTurn";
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
});
