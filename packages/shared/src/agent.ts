// Wire protocol between the desktop app and the local agent sidecar: one JSON object per line.

/**
 * App -> sidecar. `sessionId` continues an earlier conversation with the agent.
 * `apiKey` is the user's Anthropic API key; without it Claude Code uses its own sign-in (e.g. a Claude subscription).
 */
/** How hard the model thinks before answering, where the model supports it. */
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";
/** What the local agent may do: only read (the default), or also edit files and run commands, each after the user approves it. */
export type Access = "read" | "ask";

export type AgentRequest =
  | {
      type: "ask"; id: string; prompt: string; cwd: string; sessionId?: string; apiKey?: string; model?: string; effort?: Effort;
      /** Start a new chat from saved chat `sessionId`, keeping its messages up to and including the reply `at` (a "done" event's `messageId`). */
      fork?: { sessionId: string; at: string };
      access?: Access;
    }
  | { type: "cancel"; id: string }
  /** The user's answer to ask `id`'s "approval" event for `toolId`. */
  | { type: "approve"; id: string; toolId: string; allow: boolean }
  /** Is Claude Code installed and signed in? Answered by one "status" event; sends nothing to the model. */
  | { type: "status"; id: string; apiKey?: string }
  /** Oryxa's saved chats (Claude Code sessions tagged "oryxa"), newest first. Answered by one "sessions" event. */
  | { type: "sessions"; id: string }
  /** A saved chat's turns, for showing it again. `cwd` is the chat's folder, for tool labels. Answered by one "history" event. */
  | { type: "history"; id: string; sessionId: string; cwd?: string }
  /** Changes to a saved chat. Each is answered by one "ok" event. */
  | { type: "rename"; id: string; sessionId: string; title: string }
  | { type: "archive" | "unarchive" | "delete"; id: string; sessionId: string }
  /** Claude plan usage for the meter in Settings. Answered by one "usage" event; sends nothing to the model. */
  | { type: "usage"; id: string; apiKey?: string };

/** One saved chat. `updated`: last change, in ms since the epoch. */
export type SessionSummary = { sessionId: string; title: string; updated: number; cwd?: string };
/** One question and the events that answered it, as they were saved. */
export type HistoryTurn = { prompt: string; events: AgentEvent[]; /** The reply's id, as "done" gives it. */ messageId?: string };

/** Sidecar -> app. Every event carries the `id` of the request it belongs to. */
export type AgentEvent =
  | { id: string; type: "session"; sessionId: string }
  /** `path`: the absolute file or folder a Read, Glob or Grep call looks at, when it names one. */
  | { id: string; type: "tool"; toolId: string; label: string; doneLabel: string; path?: string }
  | { id: string; type: "tool_done"; toolId: string; ok: boolean }
  /**
   * "ask" access: tool call `toolId` (Edit, Write or Bash) waits for the user, who answers with an "approve" request.
   * `target`: the file, relative to the folder, or the command. `preview`: the change, when it is cheap to show.
   * `defaultToNo`: Claude Code asks that no single keystroke can approve this one.
   */
  | { id: string; type: "approval"; toolId: string; tool: string; summary: string; target: string; preview?: string; defaultToNo?: boolean }
  /** The approval for `toolId` is settled. Saved chats replay one for each change that was asked about. */
  | { id: string; type: "approval_done"; toolId: string; allowed: boolean }
  /** A whole block of reply text. */
  | { id: string; type: "text"; text: string }
  /** The next piece of reply text, as the model writes it. */
  | { id: string; type: "delta"; text: string }
  /** `messageId`: the finished reply's id, for starting a new chat from it (`fork`). */
  | { id: string; type: "done"; turns: number; ms: number; messageId?: string }
  | { id: string; type: "error"; message: string }
  | { id: string; type: "sessions"; sessions: SessionSummary[] }
  | { id: string; type: "history"; turns: HistoryTurn[] }
  | { id: string; type: "ok" }
  /**
   * Answer to a "status" request. Fields that can't be known are left out. `billing`: what an ask would be billed to,
   * the Claude plan or an API key (the request's `apiKey`, or one Claude Code itself is set up with); absent when neither works.
   */
  | {
      id: string; type: "status"; installed: boolean; path?: string; version?: string;
      signedIn?: boolean; email?: string; organization?: string; plan?: string; billing?: "plan" | "apiKey";
      /** Models this Claude Code offers, its default first; `efforts` when the model takes an effort level. */
      models?: { value: string; name: string; description: string; efforts?: Effort[] }[];
    }
  /** After a finished turn: how full the model's context window is, in tokens. */
  | { id: string; type: "context"; used: number; max: number }
  /** After a finished turn: prompts the user might send next (at most 3). */
  | { id: string; type: "suggestions"; items: string[] }
  /** Answer to a "usage" request. `used` is a percentage (0–100), `resetsAt` epoch ms. No `windows`: plan limits don't apply or aren't known, so hide the meter. */
  | { id: string; type: "usage"; windows?: { kind: "five_hour" | "seven_day"; used: number; resetsAt?: number }[] }
  /** During an ask: the Claude plan's rate limit changed. `window` is Claude Code's rateLimitType ("five_hour", "seven_day", …). Units as in "usage". */
  | { id: string; type: "limit"; status: "allowed" | "allowed_warning" | "rejected"; window: string; used?: number; resetsAt?: number };

/** POST /agents/atlas/chat body. The reply streams back as AgentEvent lines (application/x-ndjson). */
export type CloudChatRequest = { id: string; messages: { role: "user" | "assistant"; content: string }[] };
