import { describe, expect, it } from "vitest";
import { commandForKey, matchesShortcut } from "./commands";

const key = (k: string, code: string, mods: Partial<Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>> = {}) =>
  ({ key: k, code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });

describe("matchesShortcut", () => {
  it("reads CmdOrCtrl as ⌘ on a Mac and Ctrl elsewhere", () => {
    expect(matchesShortcut(key("n", "KeyN", { metaKey: true }), "CmdOrCtrl+N", true)).toBe(true);
    expect(matchesShortcut(key("n", "KeyN", { ctrlKey: true }), "CmdOrCtrl+N", true)).toBe(false);
    expect(matchesShortcut(key("n", "KeyN", { ctrlKey: true }), "CmdOrCtrl+N", false)).toBe(true);
  });

  it("needs exactly the modifiers the shortcut names", () => {
    expect(matchesShortcut(key("N", "KeyN", { metaKey: true, shiftKey: true }), "CmdOrCtrl+N", true)).toBe(false);
    expect(matchesShortcut(key("n", "KeyN"), "CmdOrCtrl+N", true)).toBe(false);
    expect(matchesShortcut(key("s", "KeyS", { metaKey: true, ctrlKey: true }), "Ctrl+Cmd+S", true)).toBe(true);
    expect(matchesShortcut(key("s", "KeyS", { metaKey: true }), "Ctrl+Cmd+S", true)).toBe(false);
  });

  it("matches the character typed, so other keyboard layouts work", () => {
    // Dvorak: the key that types "k" sits where QWERTY has V.
    expect(matchesShortcut(key("k", "KeyV", { metaKey: true }), "CmdOrCtrl+K", true)).toBe(true);
    expect(matchesShortcut(key("v", "KeyK", { metaKey: true }), "CmdOrCtrl+K", true)).toBe(false);
  });

  it("matches the physical key when Option changes the character", () => {
    expect(matchesShortcut(key("º", "Digit0", { metaKey: true, altKey: true }), "Alt+CmdOrCtrl+0", true)).toBe(true);
    expect(matchesShortcut(key(".", "Period", { metaKey: true }), "CmdOrCtrl+.", true)).toBe(true);
    expect(matchesShortcut(key("Backspace", "Backspace", { metaKey: true }), "CmdOrCtrl+Backspace", true)).toBe(true);
  });
});

describe("commandForKey", () => {
  const all = { newChat: () => {}, stop: () => {}, delete: () => {} };

  it("runs only commands that apply now", () => {
    expect(commandForKey(key(".", "Period", { metaKey: true }), all, false, true)).toBe("stop");
    expect(commandForKey(key(".", "Period", { metaKey: true }), { ...all, stop: false }, false, true)).toBeNull();
    expect(commandForKey(key("k", "KeyK", { metaKey: true }), all, false, true)).toBeNull();
  });

  it("leaves ⌘⌫ to a focused text field, but not ⌘N", () => {
    const cmdBackspace = key("Backspace", "Backspace", { metaKey: true });
    expect(commandForKey(cmdBackspace, all, false, true)).toBe("delete");
    expect(commandForKey(cmdBackspace, all, true, true)).toBeNull();
    expect(commandForKey(key("n", "KeyN", { metaKey: true }), all, true, true)).toBe("newChat");
  });

  it("lets ⌘Z undo an archive from an empty text field, but leaves it to a field with text", () => {
    const cmdZ = key("z", "KeyZ", { metaKey: true });
    const undo = { ...all, undo: () => {} };
    expect(commandForKey(cmdZ, undo, "empty", true)).toBe("undo");
    expect(commandForKey(cmdZ, undo, true, true)).toBeNull();
    expect(commandForKey(key("Backspace", "Backspace", { metaKey: true }), all, "empty", true)).toBeNull();
  });
});
