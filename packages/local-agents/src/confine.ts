import { realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

/** The only tools the workspace agent gets. */
export const AGENT_TOOLS = ["Read", "Glob", "Grep"] as const;

const OUTSIDE = "Denied: that path is outside the folder you were given, or doesn't exist. Only files inside the folder can be read.";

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

/** A glob is only safe if it can't name anything above or outside the search root. */
function globEscapes(pattern: string): boolean {
  return isAbsolute(pattern) || pattern.startsWith("~") || pattern.includes("..") || pattern.includes("\\");
}

/**
 * Checks one tool call against the chosen folder. `root` must be the realpath of the folder.
 * Returns null to allow, or a short reason to deny.
 */
export function checkToolCall(root: string, tool: string, input: Record<string, unknown>): string | null {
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
    default:
      return `Denied: ${tool} isn't available. Only Read, Glob and Grep inside the folder are allowed.`;
  }
}
