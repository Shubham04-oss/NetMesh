// Preferences that belong to this Mac (folder paths only make sense here), kept in the webview's local storage.
// ponytail: local storage is fine for a few preferences; move to a Tauri store if they ever hold more than that.
import type { Access, Effort } from "@netmesh/shared";

export type Settings = {
  /** Folder new chats read by default. */
  folder?: string;
  /** What the user named their agent; "Atlas" when unset. */
  agentName?: string;
  /** Model and effort new chats ask with; unset means Claude Code's default. */
  model?: string;
  effort?: Effort;
  /** The agent's orb colour; "silver" when unset. */
  avatar?: Avatar;
  /** Set once onboarding is finished on this Mac. */
  onboarded?: boolean;
  /** What the local agent may do; read only when unset. */
  access?: Access;
  /** Sidebar and activity panel widths in CSS px, from their dividers (PANES in workspace/Splitter.tsx). */
  navWidth?: number;
  asideWidth?: number;
};

export const AVATARS = ["silver", "ember", "violet", "ice", "rose"] as const;
export type Avatar = (typeof AVATARS)[number];
export const NAME_MAX = 24;

/** The agent's name, falling back to "Atlas". */
export const agentNameOf = (s: Settings) => s.agentName?.trim() || "Atlas";
/** The saved orb colour, or silver when unset or no longer offered. */
export const avatarOf = (s: Settings): Avatar => (AVATARS.includes(s.avatar as Avatar) ? s.avatar! : "silver");
/** The saved access, or read only when unset or damaged. */
export const accessOf = (s: Settings): Access => (s.access === "ask" ? "ask" : "read");
/** A typed agent name, trimmed, or the message to show when it can't be saved. */
export const checkAgentName = (raw: string): { name: string } | { error: string } => {
  const name = raw.trim().slice(0, NAME_MAX);
  return name ? { name } : { error: "Enter a name for your agent." };
};
/** Shortens a long path in the middle, keeping the folder name: "/Users/me/…/Projects/NetMesh". */
export const truncateMiddle = (text: string, max = 36) =>
  text.length <= max ? text : `${text.slice(0, Math.ceil((max - 1) * 0.4))}…${text.slice(-Math.floor((max - 1) * 0.6))}`;

const KEY = "oryxa.settings";

export function loadSettings(): Settings {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Settings) : {};
  } catch {
    return {}; // blocked storage or a damaged value: start from defaults
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Blocked storage: the in-memory copy still works for this session.
  }
}

/** Last part of a path, for labels: "/Users/me/Projects/NetMesh" → "NetMesh". */
export const folderName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
