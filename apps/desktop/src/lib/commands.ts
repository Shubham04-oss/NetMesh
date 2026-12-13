// The app's commands, in one list: the macOS menu bar, keyboard shortcuts and right-click menus all read it.

export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
/** Prefix for shortcut hints in the UI: "⌘N" on a Mac, "Ctrl+N" elsewhere. */
export const MOD = isMac ? "⌘" : "Ctrl+";

export type Command = {
  label: string;
  /** In Tauri's accelerator syntax: the menu bar shows it, and `matchesShortcut` matches it for the keyboard. */
  shortcut?: string;
  /** A focused text field keeps this shortcut (⌘⌫ deletes to the start of the line there). "unlessEmpty": not an empty one. */
  textFieldWins?: boolean | "unlessEmpty";
};

export type CommandId = "settings" | "newChat" | "chooseFolder" | "search" | "toggleSidebar" | "toggleActivity" | "stop" | "rename" | "archive" | "delete" | "undo" | "branch";

export const COMMANDS: Record<CommandId, Command> = {
  settings: { label: "Settings…", shortcut: "CmdOrCtrl+," },
  newChat: { label: "New Chat", shortcut: "CmdOrCtrl+N" },
  chooseFolder: { label: "Choose Folder…", shortcut: "CmdOrCtrl+O" },
  search: { label: "Search", shortcut: "CmdOrCtrl+K" },
  toggleSidebar: { label: "Show/Hide Sidebar", shortcut: isMac ? "Ctrl+Cmd+S" : "Ctrl+Shift+S" },
  toggleActivity: { label: "Show/Hide Activity", shortcut: "Alt+CmdOrCtrl+0" },
  stop: { label: "Stop", shortcut: "CmdOrCtrl+." },
  rename: { label: "Rename…" },
  archive: { label: "Archive" },
  delete: { label: "Delete…", shortcut: "CmdOrCtrl+Backspace", textFieldWins: true },
  /** Takes back an archive while its toast shows. Not a menu bar item: Edit › Undo stays the text fields' own.
   *  An empty field doesn't keep ⌘Z: archiving leaves focus in the empty composer, where it would do nothing. */
  undo: { label: "Undo", shortcut: "CmdOrCtrl+Z", textFieldWins: "unlessEmpty" },
  /** On a reply's right-click menu and action row only. */
  branch: { label: "New Chat from Here" },
};

/** What a command does right now; missing means it doesn't apply (its menu item is disabled). */
export type Action = () => void;
export type Actions = Partial<Record<CommandId, Action | false | null | undefined>>;

type Keys = Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

/** Does this key press match a shortcut like "CmdOrCtrl+N" or "Alt+CmdOrCtrl+0"? */
export function matchesShortcut(e: Keys, shortcut: string, mac = isMac): boolean {
  const parts = shortcut.split("+");
  const key = parts.pop()!;
  const want = { meta: false, ctrl: false, alt: false, shift: false };
  for (const m of parts) {
    if (m === "CmdOrCtrl") want[mac ? "meta" : "ctrl"] = true;
    else if (m === "Cmd") want.meta = true;
    else if (m === "Ctrl") want.ctrl = true;
    else if (m === "Alt") want.alt = true;
    else if (m === "Shift") want.shift = true;
  }
  if (e.metaKey !== want.meta || e.ctrlKey !== want.ctrl || e.altKey !== want.alt || e.shiftKey !== want.shift) return false;
  if (e.key.toLowerCase() === key.toLowerCase()) return true;
  // Option changes the character typed (⌥0 types "º"), so with Alt held match the physical key instead.
  const code = /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : /^\d$/.test(key) ? `Digit${key}` : key === "." ? "Period" : key;
  return e.altKey && e.code === code;
}

/** The command a key press runs: one that applies now, and isn't left to a focused text field. */
export function commandForKey(e: Keys, actions: Actions, inTextField: boolean | "empty", mac = isMac): CommandId | null {
  for (const [id, c] of Object.entries(COMMANDS) as [CommandId, Command][]) {
    const fieldKeeps = inTextField && c.textFieldWins && !(inTextField === "empty" && c.textFieldWins === "unlessEmpty");
    if (!c.shortcut || !actions[id] || fieldKeeps) continue;
    if (matchesShortcut(e, c.shortcut, mac)) return id;
  }
  return null;
}
