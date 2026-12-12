// Wire protocol between the desktop app and the local agent sidecar: one JSON object per line.

/** App -> sidecar. `sessionId` continues an earlier conversation with the agent. */
export type AgentRequest =
  | { type: "ask"; id: string; prompt: string; cwd: string; sessionId?: string }
  | { type: "cancel"; id: string };

/** Sidecar -> app. Every event carries the `id` of the ask it belongs to. */
export type AgentEvent =
  | { id: string; type: "session"; sessionId: string }
  | { id: string; type: "tool"; toolId: string; label: string; doneLabel: string }
  | { id: string; type: "tool_done"; toolId: string; ok: boolean }
  | { id: string; type: "text"; text: string }
  | { id: string; type: "done"; turns: number; ms: number }
  | { id: string; type: "error"; message: string };

/** POST /agents/atlas/chat body. The reply streams back as AgentEvent lines (application/x-ndjson). */
export type CloudChatRequest = { id: string; messages: { role: "user" | "assistant"; content: string }[] };
