// Left pane: brand, agent, new chat / search, chat list, account (Main.dc.html <nav>).
import type { Agent, Conversation } from "./mock";
import { user } from "./mock";
import { ChatIcon, ChevronDown, CloseIcon, Logo, SearchIcon, SidebarIcon } from "./icons";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = isMac ? "⌘" : "Ctrl+";

export function Sidebar({ agent, chats, currentId, needsYou, onPick, onNew, onSearch, onCollapse, onClose }: {
  agent: Agent;
  chats: Conversation[];
  currentId: string | null;
  needsYou: (c: Conversation) => boolean;
  onPick: (id: string) => void;
  onNew: () => void;
  onSearch: () => void;
  onCollapse: () => void;
  onClose: () => void;
}) {
  const words = user.name.trim().split(/\s+/);
  const initials = (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
  const groups = (["Today", "Earlier"] as const).map((g) => ({ label: g, items: chats.filter((c) => c.group === g) })).filter((g) => g.items.length);
  return (
    <nav aria-label="Sidebar" id="ws-chats" className="ws-nav">
      <div className="ws-drag" data-tauri-drag-region />
      <span aria-hidden="true" className="ws-nav-glow" />
      <div className="ws-brand" data-tauri-drag-region>
        <Logo />
        <span className="ws-brand-name" data-tauri-drag-region>oryxa</span>
        <button type="button" className="btn-quiet ws-icon-btn" aria-label="Collapse sidebar" onClick={onCollapse}><SidebarIcon /></button>
      </div>
      <button type="button" className="btn-quiet ws-close" aria-label="Close chats" onClick={onClose}><CloseIcon /></button>

      <section aria-label="Your agent" className="ws-agent">
        <span aria-hidden="true" className="ws-agent-orb" />
        <p className="ws-agent-name">{agent.name}</p>
        <p className="ws-agent-status">{chats.length ? agent.status : "Ready when you are"}</p>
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
                  <button type="button" className="row ws-chat" aria-current={c.id === currentId ? "page" : undefined} title={c.title} onClick={() => onPick(c.id)}>
                    <span className="ws-chat-title">{c.title}</span>
                    {needsYou(c) && <span className="ws-chat-needs">Needs you</span>}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <button type="button" className="row ws-account" aria-label={`${user.name}, ${user.workspace}`}>
        <span aria-hidden="true" className="ws-avatar">{initials}</span>
        <span className="ws-account-text"><span className="trunc" title={user.name}>{user.name}</span><span>{user.workspace}</span></span>
        <ChevronDown />
      </button>
    </nav>
  );
}
