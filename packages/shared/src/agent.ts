// Wire protocol between the desktop app and the local agent sidecar: one JSON object per line.

/**
 * App -> sidecar. `sessionId` continues an earlier conversation with the agent.
 * `apiKey` is the user's Anthropic API key; without it Claude Code uses its own sign-in (e.g. a Claude subscription).
 */
export type AgentRequest =
  | { type: "ask"; id: string; prompt: string; cwd: string; sessionId?: string; apiKey?: string }
  | { type: "cancel"; id: string }
  /** Is Claude Code installed and signed in? Answered by one "status" event; sends nothing to the model. */
  | { type: "status"; id: string; apiKey?: string };

/** Sidecar -> app. Every event carries the `id` of the request it belongs to. */
export type AgentEvent =
  | { id: string; type: "session"; sessionId: string }
  | { id: string; type: "tool"; toolId: string; label: string; doneLabel: string }
  | { id: string; type: "tool_done"; toolId: string; ok: boolean }
  | { id: string; type: "text"; text: string }
  | { id: string; type: "done"; turns: number; ms: number }
  | { id: string; type: "error"; message: string }
  /**
   * Answer to a "status" request. Fields that can't be known are left out. `billing`: what an ask would be billed to,
   * the Claude plan or an API key (the request's `apiKey`, or one Claude Code itself is set up with); absent when neither works.
   */
  | {
      id: string; type: "status"; installed: boolean; path?: string; version?: string;
      signedIn?: boolean; email?: string; organization?: string; plan?: string; billing?: "plan" | "apiKey";
    };

/** POST /agents/atlas/chat body. The reply streams back as AgentEvent lines (application/x-ndjson). */
export type CloudChatRequest = { id: string; messages: { role: "user" | "assistant"; content: string }[] };
