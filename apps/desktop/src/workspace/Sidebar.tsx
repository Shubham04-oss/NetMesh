// Left pane: header buttons, agent, chat list, account (Main.dc.html <nav>).
import { useRef, useState } from "react";
import type { User } from "@netmesh/shared";
import type { Agent, Conversation } from "./mock";
import type { Avatar } from "../lib/settings";
import { ORBS } from "./settings/AgentFields";
import { ChatIcon, ChevronDown, SearchIcon, SidebarIcon } from "./icons";
import { isMac, MOD } from "../lib/commands";

const WORKSPACE = "Personal workspace"; // static until the server has workspaces

/** Full name when the account has one, else the email (names are optional). */
export function displayName(user: User | null): string {
  const name = [user?.firstName, user?.lastName].map((s) => s?.trim()).filter(Boolean).join(" ");
  return name || user?.email || "You";
}

/**
 * Type-to-jump: the index of the first title after `current` (wrapping) that starts with `typed`, ignoring case; -1 if none.
 * A longer prefix may stay on the current title. One letter typed again ("aa") steps through the titles that start with it.
 */
export function jumpTo(titles: string[], typed: string, current: number): number {
  const cycle = /^(.)\1*$/su.test(typed);
  const q = (cycle ? [...typed][0] : typed).toLocaleLowerCase();
  const start = cycle ? current + 1 : Math.max(current, 0);
  for (let k = 0; k < titles.length; k++) {
    const i = (start + k) % titles.length;
    if (titles[i].toLocaleLowerCase().startsWith(q)) return i;
  }
  return -1;
}

/** Sidebar toggle, Search and New chat: in the sidebar's title-bar row, or in the chat header with the sidebar hidden. */
export function NavButtons({ sidebarShown, onToggleSidebar, onSearch, onNew }: { sidebarShown: boolean; onToggleSidebar: () => void; onSearch: () => void; onNew: () => void }) {
  return (
    <div className="ws-navbtns">
      <button type="button" className="btn-quiet ws-navbtn ws-toggle" aria-label={sidebarShown ? "Hide sidebar" : "Show sidebar"} aria-expanded={sidebarShown}
        aria-controls="ws-chats" onClick={onToggleSidebar}><SidebarIcon /></button>
      <button type="button" className="btn-quiet ws-navbtn" aria-label="Search" title={`Search (${MOD}K)`} onClick={onSearch}
        aria-keyshortcuts={isMac ? "Meta+K" : "Control+K"}><SearchIcon /></button>
      <button type="button" className="btn-quiet ws-navbtn" aria-label="New chat" title={`New chat (${MOD}N)`} onClick={onNew}
        aria-keyshortcuts={isMac ? "Meta+N" : "Control+N"}><ChatIcon /></button>
    </div>
  );
}

export function Sidebar({ agent, avatar = "silver", chats, currentId, needsYou, userName, onPick, onRename, onChatMenu, onAgent, nav, onAccount }: {
  agent: Agent;
  /** The orb colour chosen in Settings. */
  avatar?: Avatar;
  chats: Conversation[];
  currentId: string | null;
  needsYou: (c: Conversation) => boolean;
  userName: string;
  /** Opens a chat. `fromKeys`: ↑/↓ in the list, which keeps a narrow window's chats drawer open. */
  onPick: (id: string, fromKeys?: boolean) => void;
  onRename: (c: Conversation, title: string) => void;
  /** Right-click on a chat. */
  onChatMenu?: (c: Conversation, e: React.MouseEvent) => void;
  /** Clicking the agent row: Settings › Agent. */
  onAgent: (e: React.MouseEvent<HTMLElement>) => void;
  /** The header buttons (NavButtons). */
  nav: React.ReactNode;
  onAccount: () => void;
}) {
  const words = userName.trim().split(/\s+/);
  const initials = (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
  const groups = (["Today", "Earlier"] as const).map((g) => ({ label: g, items: chats.filter((c) => c.group === g) })).filter((g) => g.items.length);
  // The list in the order shown, for ↑/↓ and type-to-jump.
  const order = groups.flatMap((g) => g.items);
  const at = order.findIndex((c) => c.id === currentId);
  const list = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const [editing, setEditing] = useState<string | null>(null);

  const focusRow = (id: string) => list.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus();
  const go = (i: number) => {
    const c = order[Math.max(0, Math.min(order.length - 1, i))];
    if (!c) return;
    if (c.id !== currentId) onPick(c.id, true);
    focusRow(c.id);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    if (k === "ArrowDown" || k === "ArrowUp" || k === "Home" || k === "End") {
      e.preventDefault();
      return go(k === "Home" ? 0 : k === "End" ? order.length - 1 : at < 0 ? 0 : at + (k === "ArrowDown" ? 1 : -1));
    }
    if (k === "Enter" && at >= 0) { e.preventDefault(); return setEditing(order[at].id); }
    if ([...k].length !== 1 || (k === " " && !typed.current.text)) return;
    e.preventDefault();
    const t = typed.current;
    t.text = Date.now() - t.at < 700 ? t.text + k : k;
    t.at = Date.now();
    const i = jumpTo(order.map((c) => c.title), t.text, at);
    if (i >= 0) go(i);
  };
  const finishEdit = (c: Conversation, value: string) => {
    setEditing(null);
    const t = value.trim();
    if (t && t !== c.title) onRename(c, t);
    requestAnimationFrame(() => focusRow(c.id));
  };

  return (
    <nav aria-label="Sidebar" id="ws-chats" className="ws-nav">
      <div className="ws-top" data-tauri-drag-region>{nav}</div>

      <button type="button" className="row ws-agent" aria-haspopup="dialog" onClick={onAgent}>
        <span aria-hidden="true" className="ws-agent-orb" style={{ background: ORBS[avatar].sphere }} />
        <span className="ws-agent-name trunc">{agent.name}</span>
        <span className="ws-agent-status trunc" title={agent.status}>{agent.status}</span>
      </button>

      <div className="ws-chats">
        {!chats.length && (
          <div className="ws-empty-note"><p>No chats yet</p><p>Your conversations with Atlas show up here.</p></div>
        )}
        {!!chats.length && (
          <div ref={list} role="listbox" aria-label="Chats" className="ws-list" onKeyDown={onKey}>
            {groups.map((g) => (
              <div key={g.label} role="group" aria-labelledby={`grp-${g.label}`} className="ws-group">
                <p className="ws-group-label" id={`grp-${g.label}`} role="presentation">{g.label}</p>
                {g.items.map((c) => (
                  <div key={c.id} data-id={c.id} role="option" aria-selected={c.id === currentId} className="row ws-chat" title={c.title}
                    tabIndex={c.id === (order[at] ?? order[0]).id ? 0 : -1}
                    // A click opens the chat and leaves focus where it was (the composer takes it); keys move focus here.
                    onMouseDown={(e) => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault(); }} onClick={() => onPick(c.id)}
                    onContextMenu={onChatMenu && ((e) => onChatMenu(c, e))}>
                    {editing === c.id ? (
                      <input className="ws-chat-edit" aria-label="Chat name" defaultValue={c.title} maxLength={80} autoComplete="off" autoFocus
                        onFocus={(e) => e.currentTarget.select()} onBlur={(e) => finishEdit(c, e.currentTarget.value)}
                        onKeyDown={(e) => {
                          e.stopPropagation(); // the list's keys and the app's shortcuts leave the field alone
                          if (e.key === "Escape") e.currentTarget.value = c.title;
                          if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); e.currentTarget.blur(); }
                        }} />
                    ) : (
                      <span className="ws-chat-title">{c.title}</span>
                    )}
                    {needsYou(c) && <span className="ws-chat-needs">Needs you</span>}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      <button type="button" className="row ws-account" aria-label={`${userName}, ${WORKSPACE}`} aria-haspopup="menu" onClick={onAccount}>
        <span aria-hidden="true" className="ws-avatar">{initials}</span>
        <span className="ws-account-text"><span className="trunc" title={userName}>{userName}</span><span>{WORKSPACE}</span></span>
        <ChevronDown />
      </button>
    </nav>
  );
}
