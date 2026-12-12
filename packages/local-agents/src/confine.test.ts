import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HookCallback } from "@anthropic-ai/claude-agent-sdk";
import { checkToolCall, isInside } from "./confine";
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
