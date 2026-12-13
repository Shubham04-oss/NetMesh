// Left pane: brand, agent, new chat / search, chat list, account (Main.dc.html <nav>).
import type { User } from "@netmesh/shared";
import type { Agent, Conversation } from "./mock";
import type { Avatar } from "../lib/settings";
import { ORBS } from "./settings/AgentFields";
import { ChatIcon, ChevronDown, CloseIcon, Logo, SearchIcon, SidebarIcon } from "./icons";
import { isMac, MOD } from "../lib/commands";

const WORKSPACE = "Personal workspace"; // static until the server has workspaces

/** Full name when the account has one, else the email (names are optional). */
export function displayName(user: User | null): string {
  const name = [user?.firstName, user?.lastName].map((s) => s?.trim()).filter(Boolean).join(" ");
  return name || user?.email || "You";
}

export function Sidebar({ agent, avatar = "silver", chats, currentId, needsYou, userName, onPick, onChatMenu, onNew, onSearch, onAccount, onCollapse, onClose }: {
  agent: Agent;
  /** The orb colour chosen in Settings. */
  avatar?: Avatar;
  chats: Conversation[];
  currentId: string | null;
  needsYou: (c: Conversation) => boolean;
  userName: string;
  onPick: (id: string) => void;
  /** Right-click on a chat. */
  onChatMenu?: (c: Conversation, e: React.MouseEvent) => void;
  onNew: () => void;
  onSearch: () => void;
  onAccount: () => void;
  onCollapse: () => void;
  onClose: () => void;
}) {
  const words = userName.trim().split(/\s+/);
  const initials = (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
  const groups = (["Today", "Earlier"] as const).map((g) => ({ label: g, items: chats.filter((c) => c.group === g) })).filter((g) => g.items.length);
  return (
    <nav aria-label="Sidebar" id="ws-chats" className="ws-nav">
      <div className="ws-drag" data-tauri-drag-region />
      <div className="ws-brand" data-tauri-drag-region>
        <Logo />
        <span className="ws-brand-name" data-tauri-drag-region>oryxa</span>
        <button type="button" className="btn-quiet ws-icon-btn" aria-label="Collapse sidebar" onClick={onCollapse}><SidebarIcon /></button>
      </div>
      <button type="button" className="btn-quiet ws-close" aria-label="Close chats" onClick={onClose}><CloseIcon /></button>

      <section aria-label="Your agent" className="ws-agent">
        <span aria-hidden="true" className="ws-agent-orb" style={{ background: ORBS[avatar].sphere }} />
        <p className="ws-agent-name">{agent.name}</p>
        <p className="ws-agent-status">{agent.status}</p>
      </section>

      <div className="ws-actions">
        <button type="button" className="btn-ghost ws-new" onClick={onNew} aria-keyshortcuts={isMac ? "Meta+N" : "Control+N"}>
          <ChatIcon />New chat<kbd>{MOD}N</kbd>
        </button>
        <button type="button" className="btn-ghost ws-round" aria-label="Search chats" onClick={onSearch} aria-keyshortcuts={isMac ? "Meta+K" : "Control+K"}>
          <SearchIcon />
        </button>
      </div>

      <div className="ws-chats">
        {!chats.length && (
          <div className="ws-empty-note"><p>No chats yet</p><p>Your conversations with Atlas show up here.</p></div>
        )}
        {groups.map((g) => (
          <div key={g.label} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <p className="ws-group-label" id={`grp-${g.label}`}>{g.label}</p>
            <ul className="ws-group" aria-labelledby={`grp-${g.label}`}>
              {g.items.map((c) => (
                <li key={c.id}>
                  <button type="button" className="row ws-chat" aria-current={c.id === currentId ? "page" : undefined} title={c.title} onClick={() => onPick(c.id)}
                    onContextMenu={onChatMenu && ((e) => onChatMenu(c, e))}>
                    <span className="ws-chat-title">{c.title}</span>
                    {needsYou(c) && <span className="ws-chat-needs">Needs you</span>}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <button type="button" className="row ws-account" aria-label={`${userName}, ${WORKSPACE}`} aria-haspopup="menu" onClick={onAccount}>
        <span aria-hidden="true" className="ws-avatar">{initials}</span>
        <span className="ws-account-text"><span className="trunc" title={userName}>{userName}</span><span>{WORKSPACE}</span></span>
        <ChevronDown />
      </button>
    </nav>
  );
}
