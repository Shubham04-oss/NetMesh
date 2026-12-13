import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HookCallback } from "@anthropic-ai/claude-agent-sdk";
import { canWrite, checkToolCall, DECLINED, isInside } from "./confine";
import { workspaceOptions } from "./index";

let base: string, root: string;
beforeAll(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), "confine-")));
  root = join(base, "folder");
  mkdirSync(join(root, "sub"), { recursive: true });
  mkdirSync(join(base, "outdir"));
  writeFileSync(join(root, "inside.txt"), "in");
  writeFileSync(join(root, "sub", "deep.txt"), "in");
  writeFileSync(join(base, "secret.txt"), "out");
  writeFileSync(join(base, "folder-evil.txt"), "out"); // shares the folder's name as a prefix
  writeFileSync(join(base, "outdir", "x.txt"), "out");
  symlinkSync("../secret.txt", join(root, "link-out.txt"));
  symlinkSync("../outdir", join(root, "linkdir"));
  symlinkSync("inside.txt", join(root, "link-in.txt"));
  symlinkSync("../not-yet.txt", join(root, "dangling.txt")); // points outside, at nothing yet
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

test("isInside: paths inside the folder", () => {
  expect(isInside(root, root)).toBe(true);
  expect(isInside(root, "inside.txt")).toBe(true);
  expect(isInside(root, join(root, "sub", "deep.txt"))).toBe(true);
  expect(isInside(root, "sub/../inside.txt")).toBe(true);
  expect(isInside(root, "link-in.txt")).toBe(true);
});

test("isInside: paths outside the folder", () => {
  expect(isInside(root, "../secret.txt")).toBe(false);
  expect(isInside(root, join(base, "secret.txt"))).toBe(false);
  expect(isInside(root, join(base, "folder-evil.txt"))).toBe(false);
  expect(isInside(root, "/etc/passwd")).toBe(false);
  expect(isInside(root, "..")).toBe(false);
  expect(isInside(root, "~/.ssh/id_rsa")).toBe(false);
});

test("isInside: symlinks that escape, and missing paths, are denied", () => {
  expect(isInside(root, "link-out.txt")).toBe(false);
  expect(isInside(root, "linkdir")).toBe(false);
  expect(isInside(root, "linkdir/x.txt")).toBe(false);
  expect(isInside(root, "nope.txt")).toBe(false);
});

test("checkToolCall: Read, Glob, Grep", () => {
  expect(checkToolCall(root, "Read", { file_path: join(root, "inside.txt") })).toBeNull();
  expect(checkToolCall(root, "Read", { file_path: join(base, "secret.txt") })).toContain("outside");
  expect(checkToolCall(root, "Read", { file_path: join(root, "link-out.txt") })).toContain("outside");
  expect(checkToolCall(root, "Read", {})).toContain("outside");

  expect(checkToolCall(root, "Glob", { pattern: "**/*.txt" })).toBeNull();
  expect(checkToolCall(root, "Glob", { pattern: "*.txt", path: "sub" })).toBeNull();
  expect(checkToolCall(root, "Glob", { pattern: "*.txt", path: base })).toContain("outside");
  expect(checkToolCall(root, "Glob", { pattern: "*.txt", path: join(root, "linkdir") })).toContain("outside");
  expect(checkToolCall(root, "Glob", { pattern: "../*.txt" })).toContain("patterns");
  expect(checkToolCall(root, "Glob", { pattern: "/etc/*" })).toContain("patterns");
  expect(checkToolCall(root, "Glob", { pattern: "~/.ssh/*" })).toContain("patterns");

  expect(checkToolCall(root, "Grep", { pattern: "x" })).toBeNull();
  expect(checkToolCall(root, "Grep", { pattern: "x", path: "inside.txt", glob: "*.ts" })).toBeNull();
  expect(checkToolCall(root, "Grep", { pattern: "x", path: "../secret.txt" })).toContain("outside");
  expect(checkToolCall(root, "Grep", { pattern: "x", path: "linkdir" })).toContain("outside");
  expect(checkToolCall(root, "Grep", { pattern: "x", glob: "../**" })).toContain("patterns");
});

test("canWrite: new files inside are fine; anything that lands outside is not", () => {
  expect(canWrite(root, "inside.txt")).toBe(true);
  expect(canWrite(root, "new.txt")).toBe(true);
  expect(canWrite(root, join(root, "sub", "new", "deeper.txt"))).toBe(true); // Write makes the folders
  expect(canWrite(root, "../new.txt")).toBe(false);
  expect(canWrite(root, "link-out.txt")).toBe(false);
  expect(canWrite(root, "linkdir/new.txt")).toBe(false);
  expect(canWrite(root, "dangling.txt")).toBe(false); // writing through it would create ../not-yet.txt
  expect(canWrite(root, "~/new.txt")).toBe(false);
});

test("checkToolCall: with ask access, Edit and Write inside the folder and Bash are allowed (to ask about)", () => {
  expect(checkToolCall(root, "Edit", { file_path: join(root, "inside.txt") }, "ask")).toBeNull();
  expect(checkToolCall(root, "Write", { file_path: join(root, "new.txt") }, "ask")).toBeNull();
  expect(checkToolCall(root, "Bash", { command: "ls" }, "ask")).toBeNull();
  expect(checkToolCall(root, "Edit", { file_path: join(base, "secret.txt") }, "ask")).toContain("outside");
  expect(checkToolCall(root, "Write", { file_path: join(root, "linkdir", "x.txt") }, "ask")).toContain("outside");
  expect(checkToolCall(root, "Write", {}, "ask")).toContain("outside");
  for (const t of ["Agent", "WebFetch", "NotebookEdit", "mcp__x__y"]) expect(checkToolCall(root, t, {}, "ask")).toContain("isn't available");
});

test("checkToolCall: every other tool is denied", () => {
  for (const t of ["Bash", "Write", "Edit", "Agent", "Skill", "WebFetch", "mcp__x__y"]) expect(checkToolCall(root, t, {})).toContain("isn't available");
});

test("workspaceOptions: only Read/Glob/Grep, none of the user's setup, and extra can't override it", async () => {
  const evil = { tools: ["Bash"], settingSources: ["user"], mcpServers: { x: { command: "x" } }, permissionMode: "bypassPermissions", additionalDirectories: ["/"], resume: "s1", env: { ANTHROPIC_API_KEY: "k" } };
  const o = workspaceOptions(root, evil as never);
  expect(o.tools).toEqual(["Read", "Glob", "Grep"]);
  expect(o.settingSources).toEqual([]);
  expect(o.mcpServers).toEqual({});
  expect(o.strictMcpConfig).toBe(true);
  expect(o.plugins).toEqual([]);
  expect(o.skills).toEqual([]);
  expect(o.agents).toEqual({});
  expect(o.permissionMode).toBe("default");
  expect(o.allowedTools).toBeUndefined();
  expect(o.additionalDirectories).toBeUndefined();
  expect(o.resume).toBe("s1");
  expect(o.env).toEqual({ ANTHROPIC_API_KEY: "k" }); // the sidecar passes a saved API key this way
  expect("env" in workspaceOptions(root)).toBe(false); // unset: Claude Code inherits the sidecar's environment

  // The PreToolUse hook denies outside paths with a reason and allows inside ones.
  const hook = o.hooks!.PreToolUse![0]!.hooks[0] as HookCallback;
  const call = (tool_name: string, tool_input: unknown) =>
    hook({ hook_event_name: "PreToolUse", tool_name, tool_input, tool_use_id: "t", session_id: "s", transcript_path: "", cwd: root } as never, "t", { signal: new AbortController().signal });
  expect(await call("Read", { file_path: join(root, "inside.txt") })).toEqual({});
  expect(await call("Read", { file_path: join(root, "link-out.txt") })).toMatchObject({ hookSpecificOutput: { permissionDecision: "deny" } });

  const can = await o.canUseTool!("Read", { file_path: join(base, "secret.txt") }, { signal: new AbortController().signal } as never);
  expect(can?.behavior).toBe("deny");
});

test("workspaceOptions with approve: change tools and the sandbox, every change asked about, declines told to the agent", async () => {
  const asked: unknown[] = [];
  let answer = true;
  const o = workspaceOptions(root, { approve: async (change) => { asked.push(change); return answer; } });
  expect(o.tools).toEqual(["Read", "Glob", "Grep", "Edit", "Write", "Bash"]);
  expect(o.sandbox).toEqual({ enabled: true, autoAllowBashIfSandboxed: false, allowUnsandboxedCommands: false, network: { strictAllowlist: true } });
  expect(workspaceOptions(root).sandbox).toBeUndefined();

  // The hook sends every change to canUseTool, even one Claude Code would allow by itself, and still denies outside paths.
  const hook = o.hooks!.PreToolUse![0]!.hooks[0] as HookCallback;
  const call = (tool_name: string, tool_input: unknown) =>
    hook({ hook_event_name: "PreToolUse", tool_name, tool_input, tool_use_id: "t", session_id: "s", transcript_path: "", cwd: root } as never, "t", { signal: new AbortController().signal });
  expect(await call("Bash", { command: "ls" })).toMatchObject({ hookSpecificOutput: { permissionDecision: "ask" } });
  expect(await call("Edit", { file_path: join(base, "secret.txt") })).toMatchObject({ hookSpecificOutput: { permissionDecision: "deny" } });
  expect(await call("Read", { file_path: join(root, "inside.txt") })).toEqual({});

  const can = (tool: string, input: Record<string, unknown>) => o.canUseTool!(tool, input, { signal: new AbortController().signal, toolUseID: "t9" } as never);
  expect(await can("Edit", { file_path: join(root, "inside.txt"), old_string: "in", new_string: "out" })).toEqual({ behavior: "allow" });
  expect(asked).toEqual([{ toolId: "t9", tool: "Edit", summary: "Edit a file", target: "inside.txt", preview: "- in\n+ out" }]);
  answer = false;
  expect(await can("Bash", { command: "ls" })).toEqual({ behavior: "deny", message: DECLINED });
  expect(await can("Read", { file_path: join(root, "inside.txt") })).toEqual({ behavior: "allow" }); // reads never ask
  expect(asked).toHaveLength(2);
});
