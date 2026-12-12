import { describe, expect, it } from "vitest";
import type { AgentEvent } from "@netmesh/shared";
import { askAtlas, toCloudMessages } from "./cloud";

const stream = (parts: string[]) => new ReadableStream({ start(c) { parts.forEach((p) => c.enqueue(new TextEncoder().encode(p))); c.close(); } });
const run = (res: Response) => new Promise<AgentEvent[]>((resolve) => {
  const got: AgentEvent[] = [];
  askAtlas([{ role: "user", content: "hi" }], "tok", (e) => { got.push(e); if (e.type === "done" || e.type === "error") resolve(got); }, async () => res);
});

describe("cloud", () => {
  it("builds the conversation from user text and finished replies", () => {
    expect(toCloudMessages([
      { id: "1", role: "user", text: "Hi" },
      { id: "2", role: "assistant", phase: "done", reply: [{ text: "Hello" }, { text: "one", bullet: true }] },
      { id: "3", role: "assistant", phase: "thinking", reply: [] },
    ])).toEqual([{ role: "user", content: "Hi" }, { role: "assistant", content: "Hello\n- one" }]);
  });

  it("parses events split across chunks", async () => {
    const res = new Response(stream(['{"id":"a","type":"text","te', 'xt":"Hi"}\n{"id":"a","type":"done","turns":1,"ms":5}\n']));
    expect((await run(res)).map((e) => e.type)).toEqual(["text", "done"]);
  });

  it("reports an ended session", async () => {
    expect(await run(new Response("{}", { status: 401 }))).toEqual([expect.objectContaining({ type: "error", message: "Your session ended. Sign in again." })]);
  });

  it("shows the API's message when a usage limit is hit", async () => {
    const res = Response.json({ error: { code: "rate_limited", message: "Limit hit." } }, { status: 429 });
    expect(await run(res)).toEqual([expect.objectContaining({ type: "error", message: "Limit hit." })]);
  });
});
