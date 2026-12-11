import { query, type Options } from "@anthropic-ai/claude-agent-sdk";

// First local agent: answers questions about a folder on the user's machine. Read-only.
export function workspaceAgent(prompt: string, cwd: string, extra: Options = {}) {
  return query({
    prompt,
    options: {
      cwd,
      systemPrompt: {
        type: "preset",
        preset: "claude_code",
        append: "You are NetMesh's workspace agent. Explore and explain; never modify files.",
      },
      allowedTools: ["Read", "Glob", "Grep"],
      disallowedTools: ["Write", "Edit", "Bash", "NotebookEdit"],
      permissionMode: "default",
      maxTurns: 20,
      ...extra,
    },
  });
}
