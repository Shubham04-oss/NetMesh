// ⌘K search over chats and files, with "Ask {name}" last (UI plan, section 3).
import { useEffect, useRef, useState } from "react";
import "./Search.css";
import type { Conversation } from "./mock";
import { ago } from "./activity";
import { folderName } from "../lib/settings";
import { COMMANDS, isMac, type Action, type Actions, type CommandId } from "../lib/commands";
import { BubbleIcon, ClearIcon, DocIcon, SearchThin } from "./icons";

export type SearchFile = { path: string; label: string; chat: string; at: number };
type Row = { kind: "chat" | "file" | "command"; id: string; title: string; sub: string; meta: string };
type SearchCommand = { id: CommandId; label: string; shortcut?: string };
type Group = { label: string; rows: Row[]; loading?: boolean };
const SCOPES = ["all", "chats", "files"] as const;
type Scope = (typeof SCOPES)[number];
/** Most rows a group shows under All; a single scope shows every match. */
const ALL_LIMIT = 6;

const MAC_KEYS: Record<string, string> = { Ctrl: "⌃", Alt: "⌥", Shift: "⇧", Cmd: "⌘", CmdOrCtrl: "⌘", Backspace: "⌫" };
/** A Tauri accelerator as the menu bar shows it: "Alt+CmdOrCtrl+0" is "⌥⌘0" on a Mac, "Alt+Ctrl+0" elsewhere. */
export function shortcutHint(accel: string, mac = isMac) {
  const parts = accel.split("+");
  const key = parts.pop()!;
  if (!mac) return [...parts.map((m) => (m === "CmdOrCtrl" ? "Ctrl" : m)), key].join("+");
  const order = ["Ctrl", "Alt", "Shift", "Cmd", "CmdOrCtrl"]; // Apple's order: ⌃⌥⇧⌘
  return parts.sort((a, b) => order.indexOf(a) - order.indexOf(b)).map((m) => MAC_KEYS[m]).join("") + (MAC_KEYS[key] ?? key.toUpperCase());
}

/** Commands that apply now, from the menu bar's list. Search itself is left out: it's already open. */
export const enabledCommands = (actions: Actions, labels: Partial<Record<CommandId, string>>): SearchCommand[] =>
  (Object.keys(COMMANDS) as CommandId[]).filter((id) => id !== "search" && actions[id])
    .map((id) => ({ id, label: labels[id] ?? COMMANDS[id].label, shortcut: COMMANDS[id].shortcut }));

/** The groups to show, in order. Matches titles and first prompts of chats, file paths and command names; no full-text search. */
export function searchGroups(q: string, scope: Scope, chats: Conversation[], files: SearchFile[], loading: boolean, commands: SearchCommand[] = [], now = Date.now()) {
  const needle = q.trim().toLowerCase();
  const hit = (...texts: string[]) => texts.some((t) => t.toLowerCase().includes(needle));
  const cap = <T,>(xs: T[]) => (scope === "all" ? xs.slice(0, ALL_LIMIT) : xs);
  const groups: Group[] = [];
  if (scope !== "files") {
    const rows = (needle ? cap(chats.filter((c) => hit(c.title, c.preview))) : chats.slice(0, 5))
      .map((c): Row => ({ kind: "chat", id: c.id, title: c.title, sub: c.preview, meta: c.updated }));
    if (rows.length || loading) groups.push({ label: needle ? "Chats" : "Recent", rows, loading });
  }
  // Under All the files wait for a query; Recent is chats only.
  if (scope === "files" || (scope === "all" && needle)) {
    const rows = cap(files.filter((f) => hit(f.label))).map((f): Row => {
      const dir = f.path.length > f.label.length ? f.path.slice(0, -f.label.length - 1) : "";
      const when = ago(f.at, now);
      return { kind: "file", id: f.path, title: f.label, sub: `${dir ? `${folderName(dir)} · ` : ""}read ${when === "now" ? "just now" : `${when} ago`}`, meta: "" };
    });
    if (rows.length) groups.push({ label: "Files", rows });
  }
  if (scope === "all" && needle) {
    const rows = commands.filter((c) => hit(c.label))
      .map((c): Row => ({ kind: "command", id: c.id, title: c.label, sub: "", meta: c.shortcut ? shortcutHint(c.shortcut) : "" }));
    if (rows.length) groups.push({ label: "Commands", rows });
  }
  return { groups, none: !!needle && !groups.length };
}

export function SearchDialog({ chats, files, loading, agentName, folder, blocked, actions, labels, onOpenChat, onOpenFile, onAsk, onClose }: {
  chats: Conversation[];
  /** Files the agent read: absolute path, path inside its folder, its chat and when. */
  files: SearchFile[];
  /** Saved chats are still loading. */
  loading: boolean;
  agentName: string;
  /** Where Ask starts its chat: a folder, null when one will be asked for, undefined when there's no folder (cloud). */
  folder: string | null | undefined;
  /** Claude Code isn't set up, so Ask can't run. */
  blocked: boolean;
  /** The menu bar's commands and their current labels (lib/commands). */
  actions: Actions;
  labels: Partial<Record<CommandId, string>>;
  onOpenChat: (id: string) => void;
  onOpenFile: (path: string) => void;
  onAsk: (q: string) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<Scope>("all");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);

  const query = q.trim();
  const { groups, none } = searchGroups(q, scope, chats, files, loading, enabledCommands(actions, labels));
  const rows = groups.flatMap((g) => g.rows);
  const count = rows.length + (query ? 1 : 0); // the Ask row is last
  const act = Math.min(active, Math.max(0, count - 1));
  useEffect(() => { document.getElementById(`sp-${act}`)?.scrollIntoView({ block: "nearest" }); }, [act]);

  const ask = () => { if (!blocked) onAsk(query); };
  const open = (i: number) => {
    const r = rows[i];
    if (!r) return ask();
    if (r.kind === "chat") onOpenChat(r.id);
    else if (r.kind === "file") onOpenFile(r.id);
    else { onClose(); (actions[r.id as CommandId] as Action)(); } // close first, so a command that opens a sheet wins
  };
  const reset = (next = "") => { setQ(next); setActive(0); };

  const needle = query.toLowerCase();
  const cut = (t: string) => {
    const i = needle ? t.toLowerCase().indexOf(needle) : -1;
    return i < 0 ? [t, "", ""] : [t.slice(0, i), t.slice(i, i + needle.length), t.slice(i + needle.length)];
  };
  const option = (r: Row, i: number) => {
    const [a, m, b] = cut(r.title);
    return (
      <div key={r.id} id={`sp-${i}`} className="sp-opt" data-kind={r.kind} role="option" aria-selected={i === act} onClick={() => open(i)}
        onMouseMove={() => i !== act && setActive(i)}>
        <span className="sp-ic" aria-hidden="true">{r.kind === "chat" ? <BubbleIcon /> : r.kind === "file" ? <DocIcon /> : "⌘"}</span>
        <span className="sp-t"><span>{a}{m && <mark>{m}</mark>}{b}</span>{r.sub && <span>{r.sub}</span>}</span>
        <span className="sp-meta">{r.meta}</span>
      </div>
    );
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return q ? reset() : onClose(); }
    if (e.key === "Tab" && e.target === input.current) {
      e.preventDefault();
      setScope(SCOPES[(SCOPES.indexOf(scope) + (e.shiftKey ? 2 : 1)) % 3]);
      return setActive(0);
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (count) setActive((act + (e.key === "ArrowDown" ? 1 : -1) + count) % count);
      return;
    }
    if (e.key === "Enter" && count) { e.preventDefault(); open(act); }
  };

  const askSub = blocked ? "Finish setting up Claude Code first"
    : folder === null ? "Starts a new chat and asks for a folder"
    : folder ? `Starts a new chat in ${folderName(folder)}` : "Starts a new chat";
  let i = 0;
  return (
    <div className="ov" onKeyDown={onKey}>
      <div className="ov-scrim" onClick={onClose} />
      <div className="sp ov-glass" role="dialog" aria-modal="true" aria-label="Search chats and files">
        <div className="sp-in">
          <SearchThin />
          <input ref={input} type="text" role="combobox" aria-expanded="true" aria-controls="sp-list" aria-autocomplete="list"
            aria-activedescendant={count ? `sp-${act}` : undefined} placeholder="Search chats and files" value={q}
            onChange={(e) => reset(e.target.value)} autoComplete="off" spellCheck={false} aria-label="Search chats and files" />
          <button type="button" className="sp-clear" data-on={!!q} aria-label="Clear search" tabIndex={q ? 0 : -1}
            onClick={() => { reset(); input.current?.focus(); }}><ClearIcon /></button>
          <span className="ov-kbd" aria-hidden="true">esc</span>
        </div>
        <div className="sp-seg" role="tablist" aria-label="Search in">
          {SCOPES.map((s) => (
            <button key={s} type="button" role="tab" aria-selected={scope === s} tabIndex={scope === s ? 0 : -1}
              onClick={() => { setScope(s); setActive(0); }}>{s[0].toUpperCase() + s.slice(1)}</button>
          ))}
        </div>
        <div className="sp-list" id="sp-list" role="listbox" aria-label="Results">
          {groups.map((g) => (
            <div key={g.label} role="group" aria-label={g.label}>
              <div className="sp-h" aria-hidden="true">{g.label}</div>
              {g.rows.map((r) => option(r, i++))}
              {g.loading && <p className="sp-note" role="status">Loading chats…</p>}
            </div>
          ))}
          {none && <p className="sp-note" role="status">Nothing matches “{query}”.</p>}
          {query && (
            <div className="sp-opt" role="option" id={`sp-${count - 1}`} aria-selected={act === count - 1} aria-disabled={blocked || undefined}
              onClick={ask} onMouseMove={() => act !== count - 1 && setActive(count - 1)}>
              <span className="sp-ic"><span className="sphere" aria-hidden="true" /></span>
              <span className="sp-t"><span>Ask {agentName}: “{query}”</span><span>{askSub}</span></span>
              {!blocked && <span className="sp-meta">↵</span>}
            </div>
          )}
        </div>
        <div className="sp-foot" aria-hidden="true">
          <span><span className="ov-kbd">↑</span> <span className="ov-kbd">↓</span> to move</span>
          <span><span className="ov-kbd">↵</span> to open</span>
          <span><span className="ov-kbd">tab</span> to switch</span>
        </div>
      </div>
    </div>
  );
}
