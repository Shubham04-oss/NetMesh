import { lstatSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import type { Access } from "@netmesh/shared";

/** The tools the workspace agent always gets. */
export const AGENT_TOOLS = ["Read", "Glob", "Grep"] as const;
/** Added with "ask" access. Every call waits for the user's approval. */
export const CHANGE_TOOLS = ["Edit", "Write", "Bash"] as const;
export const isChange = (tool: string) => (CHANGE_TOOLS as readonly string[]).includes(tool);

// Every automatic denial starts with "Denied:", so a saved chat can tell it from the user declining (events.ts).
const OUTSIDE = "Denied: that path is outside the folder you were given, or doesn't exist. Only files inside the folder can be read.";
const OUTSIDE_WRITE = "Denied: that path is outside the folder you were given. Only files inside the folder can be changed.";
/** What the agent is told when the user declines a change, or stops the turn while it waits. */
export const DECLINED = "The user declined this. Don't retry it or work around it: carry on without it, or ask them what they'd like instead.";

/** True if `target` (resolved against `root`, symlinks followed) exists and is `root` or inside it. `root` must already be a realpath. */
export function isInside(root: string, target: string): boolean {
  if (target.startsWith("~")) return false; // Claude Code expands "~" to the home folder itself
  let real: string;
  try {
    real = realpathSync(resolve(root, target));
  } catch {
    return false; // doesn't exist (or can't be resolved): deny rather than guess
  }
  const rel = relative(root, real);
  return rel === "" || (rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel));
}

/** For Edit and Write, whose file may not exist yet: the nearest part of the path that exists (the file, or a folder above it) must be inside. */
export function canWrite(root: string, target: string): boolean {
  if (target.startsWith("~")) return false;
  let p = resolve(root, target);
  // lstat, not exists: a link that points nowhere stops the walk and fails isInside, so Write can't follow it out.
  for (;;) { try { lstatSync(p); break; } catch { p = dirname(p); } }
  return isInside(root, p);
}

/** A glob is only safe if it can't name anything above or outside the search root. */
function globEscapes(pattern: string): boolean {
  return isAbsolute(pattern) || pattern.startsWith("~") || pattern.includes("..") || pattern.includes("\\");
}

/**
 * Checks one tool call against the chosen folder and the agent's access. `root` must be the realpath of the folder.
 * Returns null to allow (changes still wait for the user), or a short reason to deny.
 */
export function checkToolCall(root: string, tool: string, input: Record<string, unknown>, access: Access = "read"): string | null {
  const str = (k: string) => (typeof input[k] === "string" ? (input[k] as string) : undefined);
  switch (tool) {
    case "Read": {
      const p = str("file_path");
      return p && isInside(root, p) ? null : OUTSIDE;
    }
    case "Glob":
    case "Grep": {
      const p = str("path");
      if (p !== undefined && !isInside(root, p)) return OUTSIDE;
      const g = tool === "Glob" ? str("pattern") : str("glob");
      if (g !== undefined && globEscapes(g)) return "Denied: file patterns must stay inside the folder (no absolute paths, '~' or '..').";
      return null;
    }
    case "Edit":
    case "Write": {
      if (access !== "ask") break;
      const p = str("file_path");
      return p && canWrite(root, p) ? null : OUTSIDE_WRITE;
    }
    case "Bash":
      if (access === "ask") return null; // confined by Claude Code's sandbox (index.ts)
  }
  return access === "ask"
    ? `Denied: ${tool} isn't available. Only Read, Glob, Grep, Edit, Write and Bash inside the folder are allowed.`
    : `Denied: ${tool} isn't available. Only Read, Glob and Grep inside the folder are allowed.`;
}
