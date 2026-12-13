import { realpathSync } from "node:fs";
import { query, type CanUseTool, type HookCallback, type Options } from "@anthropic-ai/claude-agent-sdk";
import type { AgentEvent } from "@netmesh/shared";
import { AGENT_TOOLS, CHANGE_TOOLS, DECLINED, checkToolCall, isChange } from "./confine";
import { describeChange } from "./events";

/** A change waiting for the user: the "approval" event without its routing fields. */
export type Approval = Omit<Extract<AgentEvent, { type: "approval" }>, "id" | "type">;

/**
 * The only options a caller may set. Everything else is fixed so the lock-down can't be overridden. Model and effort change nothing it may touch.
 * `approve` turns on "ask" access: Edit, Write and Bash join the tools, and each call runs only if it resolves true.
 */
export type WorkspaceExtra = Pick<Options, "abortController" | "resume" | "forkSession" | "resumeSessionAt" | "pathToClaudeCodeExecutable" | "env" | "model" | "effort"> & {
  approve?: (change: Approval, signal: AbortSignal) => Promise<boolean>;
};

/** Options for the workspace agent: confined to `cwd`, none of the user's Claude Code setup; read-only unless `extra.approve` is set. */
export function workspaceOptions(cwd: string, extra: WorkspaceExtra = {}): Options {
  const root = realpathSync(cwd); // throws if the folder doesn't exist
  const access = extra.approve ? "ask" : "read";
  const deny = (reason: string) => ({ behavior: "deny" as const, message: reason });
  const check = (tool: string, input: Record<string, unknown>) => {
    try {
      return checkToolCall(root, tool, input, access);
    } catch {
      return "Denied: the path couldn't be checked.";
    }
  };
  // Runs for every tool call, including ones Claude Code would auto-approve without asking canUseTool.
  const guard: HookCallback = async (input) => {
    if (input.hook_event_name !== "PreToolUse") return {};
    const reason = check(input.tool_name, (input.tool_input ?? {}) as Record<string, unknown>);
    if (reason) return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } };
    // Every change goes to canUseTool, even one Claude Code would allow by itself (a read-only command, say).
    return isChange(input.tool_name) ? { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "ask" } } : {};
  };
  // Second layer for anything that reaches a permission prompt, and the user's approval for changes.
  const canUseTool: CanUseTool = async (tool, input, { signal, toolUseID, defaultToNo }) => {
    const reason = check(tool, input);
    if (reason) return deny(reason);
    if (!extra.approve || !isChange(tool)) return { behavior: "allow" };
    const ok = await extra.approve({ toolId: toolUseID, ...describeChange(tool, input, root), ...(defaultToNo ? { defaultToNo } : {}) }, signal);
    return ok ? { behavior: "allow" } : deny(DECLINED);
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
        (access === "ask"
          ? "You are Oryxa's workspace agent. You can read, edit and create files inside the current folder and run commands there. " +
            "The user approves each edit and command before it runs; if they decline one, don't retry it or work around it. " +
            "Commands run in a sandbox: they can only change files inside the folder and have no network access. "
          : "You are Oryxa's workspace agent. Explore and explain; never modify files. You can only read inside the current folder. ") +
        "Your reply is rendered as Markdown: use short paragraphs, headings, lists, **bold**, `inline code`, fenced code blocks with a language and https links where they help. " +
        "Tables, images and raw HTML are not rendered, so don't use them.",
    },
    // The whole built-in tool set: never Agent, Skill, ToolSearch, WebFetch, ...
    tools: access === "ask" ? [...AGENT_TOOLS, ...CHANGE_TOOLS] : [...AGENT_TOOLS],
    // Commands may only write inside the folder (and temp folders), can't reach the network, and can't ask to leave the sandbox.
    // Claude Code refuses to start rather than run them unsandboxed (failIfUnavailable defaults to true).
    ...(access === "ask" ? { sandbox: { enabled: true, autoAllowBashIfSandboxed: false, allowUnsandboxedCommands: false, network: { strictAllowlist: true } } } : {}),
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

// First local agent: answers questions about a folder on the user's machine. Read-only unless `extra.approve` is set.
export function workspaceAgent(prompt: string, cwd: string, extra: WorkspaceExtra = {}) {
  return query({ prompt, options: workspaceOptions(cwd, extra) });
}
