import { homedir } from "node:os";
import { delimiter, join } from "node:path";

// Apps opened from Finder or a launcher don't get the shell's PATH, so also look where Claude Code installs itself.
const EXTRA = [join(homedir(), ".claude", "local"), join(homedir(), ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin"];

/** The user's Claude Code executable, or null if it isn't installed. */
export function findClaude(): string | null {
  return process.env.ORYXA_CLAUDE_BIN || Bun.which("claude", { PATH: [process.env.PATH ?? "", ...EXTRA].join(delimiter) });
}
