// Preferences that belong to this Mac (folder paths only make sense here), kept in the webview's local storage.
// ponytail: local storage is fine for a few preferences; move to a Tauri store if they ever hold more than that.
import type { Effort } from "@netmesh/shared";

export type Settings = {
  /** Folder new chats read by default. */
  folder?: string;
  /** What the user named their agent; "Atlas" when unset. */
  agentName?: string;
  /** Model and effort new chats ask with; unset means Claude Code's default. */
  model?: string;
  effort?: Effort;
};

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
