// Atlas: Oryxa's cloud agent, a Mastra agent running on Workers.
import { Agent } from "@mastra/core/agent";
import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import type { AgentEvent } from "@netmesh/shared";

const MAX_PAGE_CHARS = 20_000;

export const fetchPage = createTool({
  id: "fetch-page",
  description: "Fetch a public web page (https only) and return its text.",
  inputSchema: z.object({ url: z.url({ protocol: /^https$/ }) }),
  execute: async ({ url }) => {
    const res = await fetch(url, { headers: { "user-agent": "OryxaAtlas/0.1" }, redirect: "follow" });
    const html = await res.text();
    const text = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    return { status: res.status, text: text.slice(0, MAX_PAGE_CHARS) };
  },
});

// The model router reads ANTHROPIC_API_KEY from process.env, which nodejs_compat fills from Worker vars and secrets.
export const atlas = new Agent({
  id: "atlas",
  name: "Atlas",
  model: "anthropic/claude-sonnet-5-5",
  instructions:
    "You are Atlas, Oryxa's assistant. Be brief and concrete. Use fetch-page when the user gives you a link or asks about a public page. " +
    "Your reply is shown as plain text: write short paragraphs and '- ' bullets only, with no Markdown tables, headings, bold or code fences.",
  tools: { fetchPage },
});

const TOOL_LABELS: Record<string, (args: Record<string, unknown>) => [string, string]> = {
  fetchPage: (a) => [`Reading ${hostOf(a.url)}`, `Read ${hostOf(a.url)}`],
};
function hostOf(u: unknown) {
  try { return new URL(String(u)).host; } catch { return "a page"; }
}

type Chunk = { type: string; payload?: any };

/** Maps Mastra stream chunks to the app's AgentEvents. Text deltas are buffered and sent whole, before each tool call and at the end. */
export function chunkMapper(id: string) {
  let text = "";
  const flush = (): AgentEvent[] => {
    const out: AgentEvent[] = text.trim() ? [{ id, type: "text", text: text.trim() }] : [];
    text = "";
    return out;
  };
  const map = (c: Chunk): AgentEvent[] => {
    switch (c.type) {
      case "text-delta": text += c.payload.text; return [];
      case "tool-call": {
        const [label, doneLabel] = (TOOL_LABELS[c.payload.toolName] ?? ((): [string, string] => [`Using ${c.payload.toolName}`, `Used ${c.payload.toolName}`]))(c.payload.args ?? {});
        return [...flush(), { id, type: "tool", toolId: c.payload.toolCallId, label, doneLabel }];
      }
      case "tool-result": return [{ id, type: "tool_done", toolId: c.payload.toolCallId, ok: !c.payload.isError }];
      case "tool-error": return [{ id, type: "tool_done", toolId: c.payload.toolCallId, ok: false }];
      case "error": return [...flush(), { id, type: "error", message: "Atlas ran into a problem. Try again." }];
      default: return [];
    }
  };
  return { map, flush };
}
