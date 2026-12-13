// Native menus: the macOS menu bar, keyboard shortcuts and right-click menus, all from the command list in ../commands.
import { useEffect } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";
import { COMMANDS, commandForKey, isMac, type Actions, type CommandId } from "../commands";
import { openExternal } from "./auth";

/** The actions of the screen on show (the workspace); the menu bar and the keyboard run these. */
let actions: Actions = {};
const barItems = new Map<CommandId, MenuItem>();

const run = (id: CommandId) => {
  const act = actions[id];
  if (act) act();
};

const isTextField = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !["checkbox", "radio", "button", "submit"].includes((el as HTMLInputElement).type)));

/** "empty" for a text field with nothing in it, true for one with text, false outside text fields. */
const textField = (el: EventTarget | null): boolean | "empty" =>
  isTextField(el) && ((el as HTMLInputElement).value ?? (el as HTMLElement).textContent) === "" ? "empty" : isTextField(el);

let labels: Partial<Record<CommandId, string>> = {};

/** Enables the menu bar's items that apply now, and keeps their labels current (e.g. "Hide Sidebar"). */
function syncMenuBar() {
  for (const [id, item] of barItems) {
    void item.setEnabled(!!actions[id]);
    void item.setText(labels[id] ?? COMMANDS[id].label);
  }
}

/**
 * Registers what the menu bar items and keyboard shortcuts do while the calling screen is shown.
 * A command whose action is missing doesn't apply now: its menu item is disabled and its shortcut does nothing.
 */
export function useCommands(next: Actions, nextLabels: Partial<Record<CommandId, string>> = {}) {
  // Every render: the menu bar and the keyboard always run the latest handlers.
  useEffect(() => { actions = next; labels = nextLabels; });
  // Only when what applies (or a label) changes: that's a round trip to the native menu.
  const state = (Object.keys(COMMANDS) as CommandId[]).map((id) => (next[id] ? `${id}:${nextLabels[id] ?? ""}` : "")).join();
  useEffect(syncMenuBar, [state]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const id = commandForKey(e, actions, textField(e.target));
      if (!id) return;
      // Handled here, so the menu bar doesn't also run it. Holding the keys down runs it once.
      e.preventDefault();
      if (!e.repeat) run(id);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      actions = {};
      labels = {};
      syncMenuBar();
    };
  }, []);
}

const separator = () => PredefinedMenuItem.new({ item: "Separator" });
const commandItem = async (id: CommandId) => {
  const item = await MenuItem.new({ id: `cmd.${id}`, text: COMMANDS[id].label, accelerator: COMMANDS[id].shortcut, enabled: !!actions[id], action: () => run(id) });
  barItems.set(id, item);
  return item;
};

/** Replaces Tauri's default macOS menu bar with Oryxa's. Does nothing outside the desktop app or off macOS. */
export async function installMenuBar() {
  if (!isTauri() || !isMac) return;
  const version = await getVersion();
  const app = await Submenu.new({
    text: "Oryxa",
    items: [
      await PredefinedMenuItem.new({ item: { About: { name: "Oryxa", version } }, text: "About Oryxa" }),
      await separator(),
      await commandItem("settings"),
      await separator(),
      await PredefinedMenuItem.new({ item: "Services" }),
      await separator(),
      await PredefinedMenuItem.new({ item: "Hide", text: "Hide Oryxa" }),
      await PredefinedMenuItem.new({ item: "HideOthers" }),
      await PredefinedMenuItem.new({ item: "ShowAll" }),
      await separator(),
      await PredefinedMenuItem.new({ item: "Quit", text: "Quit Oryxa" }),
    ],
  });
  const file = await Submenu.new({
    text: "File",
    items: [await commandItem("newChat"), await commandItem("chooseFolder"), await separator(), await PredefinedMenuItem.new({ item: "CloseWindow", text: "Close Window" })],
  });
  // Text fields need these for ⌘C, ⌘V and the rest to work.
  const edit = await Submenu.new({
    text: "Edit",
    items: [
      await PredefinedMenuItem.new({ item: "Undo" }),
      await PredefinedMenuItem.new({ item: "Redo" }),
      await separator(),
      await PredefinedMenuItem.new({ item: "Cut" }),
      await PredefinedMenuItem.new({ item: "Copy" }),
      await PredefinedMenuItem.new({ item: "Paste" }),
      await PredefinedMenuItem.new({ item: "SelectAll" }),
    ],
  });
  const view = await Submenu.new({
    text: "View",
    items: [
      await commandItem("search"),
      await separator(),
      await commandItem("toggleSidebar"),
      await commandItem("toggleActivity"),
      await separator(),
      // macOS keeps the label in step ("Exit Full Screen").
      await PredefinedMenuItem.new({ item: "Fullscreen", text: "Enter Full Screen" }),
    ],
  });
  const chat = await Submenu.new({
    text: "Chat",
    items: [await commandItem("stop"), await separator(), await commandItem("rename"), await commandItem("archive"), await commandItem("delete")],
  });
  const windowMenu = await Submenu.new({
    text: "Window",
    items: [
      await PredefinedMenuItem.new({ item: "Minimize" }),
      await PredefinedMenuItem.new({ item: "Maximize", text: "Zoom" }),
      await separator(),
      await PredefinedMenuItem.new({ item: "BringAllToFront" }),
    ],
  });
  const help = await Submenu.new({
    text: "Help",
    items: [
      await MenuItem.new({ text: "Oryxa Website", action: () => void openExternal("https://oryxa.in") }),
      await MenuItem.new({ text: "Claude Code Setup", action: () => void openExternal("https://claude.com/claude-code") }),
    ],
  });
  await windowMenu.setAsWindowsMenuForNSApp();
  await help.setAsHelpMenuForNSApp();
  await (await Menu.new({ items: [app, file, edit, view, chat, windowMenu, help] })).setAsAppMenu();
  syncMenuBar();
}

export type ContextItem = { label: string; action: () => void; enabled?: boolean } | "separator";

let openContext: { close: () => Promise<void> }[] = [];

/**
 * Shows a native right-click menu at the pointer. Call it from a contextmenu handler.
 * Returns false outside the desktop app, where the browser's own menu stays.
 */
export function showContextMenu(e: { preventDefault: () => void }, items: ContextItem[]): boolean {
  if (!isTauri()) return false;
  e.preventDefault();
  void (async () => {
    // The last menu's items are done with by now; free them (and their event handlers).
    await Promise.all(openContext.map((r) => r.close().catch(() => {})));
    const made = await Promise.all(items.map((i) => (i === "separator" ? separator() : MenuItem.new({ text: i.label, enabled: i.enabled ?? true, action: i.action }))));
    const menu = await Menu.new({ items: made });
    openContext = [menu, ...made];
    await menu.popup();
  })();
  return true;
}

/** The selection when the right mouse button went down, before WebKit selects the word under the pointer. */
let rightClickSelection: { text: string; node: Node | null } = { text: "", node: null };
/** Text the user had selected inside `el` when they right-clicked, or "". */
export function selectionIn(el: Element): string {
  const { text, node } = rightClickSelection;
  return node && el.contains(node) ? text : "";
}

/** Copies text to the clipboard: the Clipboard API, else the older copy command. */
export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.cssText = "position:fixed;opacity:0;pointer-events:none";
    document.body.append(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
}

/**
 * Release builds show no WebKit menu (Reload, Inspect Element): a right-click does nothing unless the app
 * offers its own menu there. Text fields keep their Cut, Copy and Paste menu. Dev builds keep Inspect Element.
 */
export function setUpContextMenus() {
  addEventListener("pointerdown", (e) => {
    if (e.button !== 2) return;
    const sel = getSelection();
    rightClickSelection = { text: sel?.toString() ?? "", node: sel?.anchorNode ?? null };
  }, true);
  if (!import.meta.env.PROD) return;
  addEventListener("contextmenu", (e) => {
    if (!isTextField(e.target)) e.preventDefault();
  });
}
