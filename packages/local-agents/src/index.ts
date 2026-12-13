import { realpathSync } from "node:fs";
import { query, type CanUseTool, type HookCallback, type Options } from "@anthropic-ai/claude-agent-sdk";
import { AGENT_TOOLS, checkToolCall } from "./confine";

/** The only options a caller may set. Everything else is fixed so the lock-down can't be overridden. Model and effort change nothing it may touch. */
export type WorkspaceExtra = Pick<Options, "abortController" | "resume" | "forkSession" | "resumeSessionAt" | "pathToClaudeCodeExecutable" | "env" | "model" | "effort">;

/** Options for the workspace agent: read-only, confined to `cwd`, none of the user's Claude Code setup. */
export function workspaceOptions(cwd: string, extra: WorkspaceExtra = {}): Options {
  const root = realpathSync(cwd); // throws if the folder doesn't exist
  const deny = (reason: string) => ({ behavior: "deny" as const, message: reason });
  // Runs for every tool call, including ones Claude Code would auto-approve without asking canUseTool.
  const guard: HookCallback = async (input) => {
    if (input.hook_event_name !== "PreToolUse") return {};
    let reason: string | null;
    try {
      reason = checkToolCall(root, input.tool_name, (input.tool_input ?? {}) as Record<string, unknown>);
    } catch {
      reason = "Denied: the path couldn't be checked.";
    }
    return reason
      ? { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }
      : {};
  };
  // Second layer for anything that reaches a permission prompt.
  const canUseTool: CanUseTool = async (tool, input) => {
    const reason = checkToolCall(root, tool, input);
    return reason ? deny(reason) : { behavior: "allow" };
  };
  return {
    abortController: extra.abortController,
    resume: extra.resume,
    ...(extra.forkSession ? { forkSession: true, resumeSessionAt: extra.resumeSessionAt } : {}),
    ...(extra.model ? { model: extra.model } : {}),
    ...(extra.effort ? { effort: extra.effort } : {}),
    includePartialMessages: true, // the reply streams to the app as it is written
    promptSuggestions: true, // a likely next question arrives after the result, shown as a follow-up
    pathToClaudeCodeExecutable: extra.pathToClaudeCodeExecutable,
    // Allowed because the sidecar's own environment already reaches Claude Code; a caller-set env grants nothing new.
    ...(extra.env ? { env: extra.env } : {}),
    cwd,
    systemPrompt: {
      type: "preset",
      preset: "claude_code",
      append:
        "You are Oryxa's workspace agent. Explore and explain; never modify files. You can only read inside the current folder. " +
        "Your reply is rendered as Markdown: use short paragraphs, headings, lists, **bold**, `inline code`, fenced code blocks with a language and https links where they help. " +
        "Tables, images and raw HTML are not rendered, so don't use them.",
    },
    tools: [...AGENT_TOOLS], // the whole built-in tool set: no Bash, Agent, Skill, ToolSearch, ...
    settingSources: [], // no user/project/local settings, so no user plugins, hooks, permission rules or CLAUDE.md
    mcpServers: {},
    strictMcpConfig: true, // ignore every MCP config not passed above (.mcp.json, user settings, plugins)
    plugins: [],
    skills: [],
    agents: {},
    hooks: { PreToolUse: [{ hooks: [guard] }] },
    canUseTool,
    permissionMode: "default",
    maxTurns: 20,
  };
}

// First local agent: answers questions about a folder on the user's machine. Read-only.
export function workspaceAgent(prompt: string, cwd: string, extra: WorkspaceExtra = {}) {
  return query({ prompt, options: workspaceOptions(cwd, extra) });
}
