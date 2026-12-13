import { describe, expect, it } from "vitest";
import { enabledCommands, searchGroups, shortcutHint } from "./SearchDialog";
import type { Conversation } from "./mock";

const chat = (id: string, title: string, preview = ""): Conversation =>
  ({ id, title, preview, group: "Today", agentId: "local", updated: "2m", messages: [] });
const chats = ["a", "b", "c", "d", "e", "f", "g"].map((x) => chat(x, `Chat ${x}`));
const now = 10 * 3_600_000;
const files = [
  { path: "/w/NetMesh/docs/plan.md", label: "docs/plan.md", chat: "Plan", at: now - 3_600_000 },
  { path: "/elsewhere/notes.txt", label: "/elsewhere/notes.txt", chat: "Notes", at: now },
];
const labels = (r: ReturnType<typeof searchGroups>) => r.groups.map((g) => `${g.label}: ${g.rows.map((x) => x.title).join(", ")}`);

describe("searchGroups", () => {
  it("shows the 5 latest chats as Recent when the query is empty", () => {
    expect(labels(searchGroups("  ", "all", chats, files, false, [], now))).toEqual(["Recent: Chat a, Chat b, Chat c, Chat d, Chat e"]);
  });

  it("matches chat titles and first prompts, ignoring case", () => {
    const cs = [chat("1", "Acme renewal"), chat("2", "Other", "draft the ACME reply"), chat("3", "Unrelated")];
    expect(labels(searchGroups("acme", "all", cs, [], false, [], now))).toEqual(["Chats: Acme renewal, Other"]);
  });

  it("matches file paths and says where and when each was read", () => {
    const r = searchGroups("plan", "all", [], files, false, [], now);
    expect(r.groups).toEqual([{ label: "Files", rows: [{ kind: "file", id: files[0].path, title: "docs/plan.md", sub: "NetMesh · read 1h ago", meta: "" }] }]);
    expect(searchGroups("notes", "files", [], files, false, [], now).groups[0].rows[0].sub).toBe("read just now");
  });

  it("keeps each scope to its own group, and lists files only once there's a query under All", () => {
    expect(labels(searchGroups("", "files", chats, files, false, [], now))).toEqual(["Files: docs/plan.md, /elsewhere/notes.txt"]);
    expect(labels(searchGroups("plan", "chats", [chat("p", "plan it")], files, false, [], now))).toEqual(["Chats: plan it"]);
  });

  it("caps each group under All but not in its own scope", () => {
    expect(searchGroups("chat", "all", chats, [], false, [], now).groups[0].rows).toHaveLength(6);
    expect(searchGroups("chat", "chats", chats, [], false, [], now).groups[0].rows).toHaveLength(7);
  });

  it("says when nothing matches, but not while chats are still loading", () => {
    expect(searchGroups("zzz", "all", chats, files, false, [], now)).toEqual({ groups: [], none: true });
    expect(searchGroups("zzz", "all", chats, files, true, [], now)).toEqual({ groups: [{ label: "Chats", rows: [], loading: true }], none: false });
    expect(searchGroups("", "all", [], [], false, [], now).none).toBe(false);
  });

  it("lists enabled commands with their shortcuts, only under All and only with a query", () => {
    const commands = enabledCommands({ newChat: () => {}, search: () => {}, stop: false, toggleSidebar: () => {} }, { toggleSidebar: "Hide Sidebar" });
    expect(commands.map((c) => c.label)).toEqual(["New Chat", "Hide Sidebar"]);
    const r = searchGroups("new", "all", [], [], false, commands, now);
    expect(r.groups).toEqual([{ label: "Commands", rows: [{ kind: "command", id: "newChat", title: "New Chat", sub: "", meta: shortcutHint("CmdOrCtrl+N") }] }]);
    expect(searchGroups("new", "chats", [], [], false, commands, now).groups).toEqual([]);
    expect(labels(searchGroups("", "all", [], [], false, commands, now))).toEqual([]);
  });
});

describe("shortcutHint", () => {
  it("writes shortcuts the way the Mac menu bar does", () => {
    expect(shortcutHint("CmdOrCtrl+N", true)).toBe("⌘N");
    expect(shortcutHint("Alt+CmdOrCtrl+0", true)).toBe("⌥⌘0");
    expect(shortcutHint("Ctrl+Cmd+S", true)).toBe("⌃⌘S");
    expect(shortcutHint("CmdOrCtrl+Backspace", true)).toBe("⌘⌫");
  });
  it("spells them out elsewhere", () => expect(shortcutHint("Alt+CmdOrCtrl+0", false)).toBe("Alt+Ctrl+0"));
});
