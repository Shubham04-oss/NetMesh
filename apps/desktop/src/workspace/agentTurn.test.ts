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
    m = step(m, { id: "x", type: "done", turns: 2, ms: 6400 });
    expect(m).toMatchObject({ phase: "done", chip: "Worked for 6s · 2 steps" });
  });

  it("ignores results for unknown tools and shows errors", () => {
    expect(applyAgentEvent(base, { id: "x", type: "tool_done", toolId: "nope", ok: true })).toEqual({});
    expect(applyAgentEvent(base, { id: "x", type: "error", message: "No key" })).toMatchObject({ phase: "error", error: { body: "No key" } });
  });
});
