// Middle pane: header, thread, composer (Main.dc.html <main> + Chat.dc.html states).
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Access } from "@netmesh/shared";
import type { AssistantMessage, Conversation } from "./mock";
import { suggestions } from "./mock";
import { AssistantTurn, type TurnActions } from "./Turn";
import { ContextMeter } from "./ContextMeter";
import { FollowUps } from "./FollowUps";
import { ArrowUp, FolderIcon, MoreIcon, PulseIcon, SidebarIcon, SlidersIcon, StopIcon } from "./icons";
import { folderName } from "../lib/settings";
import { copyText, selectionIn, showContextMenu } from "../lib/native/menu";
import { COMMANDS } from "../lib/commands";

/** The reply as Markdown: what the agent sent, or the blocks of a reply loaded from history. */
export function replyMarkdown(m: AssistantMessage): string {
  return m.raw ?? (m.reply ?? []).map((b) => (b.bullet ? `- ${b.text}` : b.text)).join("\n\n");
}

/** Copy (the selection, else the reply as shown), Copy as Markdown, and New Chat from Here on finished replies. */
function replyMenu(m: AssistantMessage, e: React.MouseEvent<HTMLElement>, branch?: () => void) {
  const markdown = replyMarkdown(m);
  if (!markdown.trim()) return;
  const text = selectionIn(e.currentTarget) || e.currentTarget.querySelector<HTMLElement>(".msg-body")?.innerText || markdown;
  showContextMenu(e, [
    { label: "Copy", action: () => void copyText(text) },
    { label: "Copy as Markdown", action: () => void copyText(markdown) },
    ...(m.phase === "done" ? ["separator" as const, { label: COMMANDS.branch.label, action: () => branch?.(), enabled: !!branch }] : []),
  ]);
}

const greeting = (h = new Date().getHours()) => (h < 5 || h >= 17 ? "Good evening" : h < 12 ? "Good morning" : "Good afternoon");
/** Only a message sent a moment ago rises; reopening a chat shows it still (ids are `u${Date.now()}`, see addTurn). */
const sentJustNow = (id: string) => id.startsWith("u") && Date.now() - Number(id.slice(1)) < 1000;

export function ChatPane({ conv, agentName, access, firstName, folder, onChangeFolder, picker, setup, hint, blocked, busy, toolsOn, actionsFor, onSend, onStop, onOptions, onTools, nav, asideOpen, onToggleAside, onOpenDrawer, drawer }: {
  conv: Conversation | null;
  agentName: string;
  /** What the local agent may do, for the greeting. */
  access: Access;
  /** Signed-in user's first name; the greeting drops it when missing. */
  firstName: string | null;
  /** The folder this chat reads, or the default for a new chat. */
  folder: string | null;
  /** Desktop only: point this chat (or new chats) at another folder. */
  onChangeFolder?: () => void;
  /** Model and effort control for the composer. */
  picker?: ReactNode;
  /** Shown alone in place of the greeting until the agent can answer. */
  setup?: ReactNode;
  /** One line above the composer, e.g. the Claude plan limit. */
  hint?: ReactNode;
  /** Claude Code can't answer yet (not installed, signed out): sending waits for setup. */
  blocked: boolean;
  busy: boolean;
  toolsOn: number;
  actionsFor: (m: AssistantMessage) => TurnActions;
  onSend: (text: string) => void;
  onStop: () => void;
  onOptions: () => void;
  onTools: () => void;
  /** The sidebar's header buttons, shown here while the sidebar is hidden. */
  nav?: ReactNode;
  /** Whether the activity panel is showing, docked (wide windows) or as a drawer (medium windows). */
  asideOpen: boolean;
  onToggleAside: () => void;
  onOpenDrawer: (d: "chats" | "activity") => void;
  drawer: string;
}) {
  const [draft, setDraft] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const title = conv?.title ?? "New chat";
  const asked = !!conv?.messages.some((m) => m.role === "assistant");
  const last = conv?.messages[conv.messages.length - 1];
  // Both come only from the local agent, after a finished turn, so Atlas chats show neither.
  const context = conv?.messages.filter((m): m is AssistantMessage => m.role === "assistant" && !!m.context).pop()?.context;
  const followUps = last?.role === "assistant" && last.phase === "done" ? last.suggestions : undefined;
  const pickFollowUp = (text: string) => { setDraft(text); input.current?.focus(); };

  // Follow the reply as it streams, unless the user scrolled up.
  useEffect(() => {
    const el = scroller.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 160) el.scrollTop = el.scrollHeight;
  }, [last]);
  // Focus the composer when switching chats, but not on first paint.
  const mounted = useRef(false);
  useEffect(() => {
    setDraft("");
    // Not while ↑/↓ walk the chat list, or when the chat opened on a card waiting for the user (it took focus).
    if (mounted.current && !document.activeElement?.closest("[role=listbox], [data-approval]")) input.current?.focus();
    mounted.current = true;
  }, [conv?.id]);

  const send = (text = draft) => {
    const q = text.trim();
    if (!q || busy || blocked) return;
    onSend(q);
    setDraft("");
  };
  const n = toolsOn;
  return (
    <main aria-label={`Chat with ${agentName}`} className="ws-main">
      <div className="ws-drag" data-tauri-drag-region />

      <div className="ws-bar" data-tauri-drag-region>
        <button type="button" className="btn-quiet ws-ic" aria-label="Your chats" aria-controls="ws-chats" aria-expanded={drawer === "chats"} onClick={() => onOpenDrawer("chats")}><SidebarIcon /></button>
        <div className="ws-who" data-tauri-drag-region><span aria-hidden="true" className="sphere" /><span className="trunc">{title}</span></div>
        <button type="button" className="btn-quiet ws-ic" aria-label="Activity" aria-controls="ws-activity" aria-expanded={drawer === "activity"}
          onClick={() => onOpenDrawer("activity")}><PulseIcon /></button>
      </div>

      <header className="ws-header fade" data-tauri-drag-region>
        {nav}
        <div className="ws-header-text" data-tauri-drag-region>
          <h1 className="trunc" title={title}>{title}</h1>
          <span className="ws-header-sub" title={folder ?? undefined}>{folder ? `${agentName} · ${folderName(folder)}` : `With ${agentName}`}</span>
          {conv?.branchedFrom && <span className="ws-header-sub trunc">Branched from “{conv.branchedFrom}”</span>}
        </div>
        {conv && (
          <button type="button" className="btn-quiet ws-icon-btn ws-more" aria-label="Chat options" aria-haspopup="menu" onClick={onOptions}><MoreIcon /></button>
        )}
        <button type="button" className="btn-quiet ws-icon-btn ws-aside-toggle" aria-label={asideOpen ? "Hide activity" : "Show activity"}
          aria-expanded={asideOpen} aria-controls="ws-activity" onClick={onToggleAside}><SidebarIcon /></button>
      </header>

      <div className="ws-scroll" ref={scroller}>
        {!conv ? (
          <div className="ws-hello fade">
            {setup ?? (
              <>
                <h2>{greeting()}{firstName ? `, ${firstName}` : ""}</h2>
                <p>{access === "ask"
                  ? `${agentName} works in ${folder ? folderName(folder) : "the folder you choose"} and asks before changing anything.`
                  : `${agentName} reads ${folder ? folderName(folder) : "the folder you choose"} and can’t change your files.`}</p>
                <div className="ws-suggest">
                  {suggestions.map((s) => <button key={s} type="button" className="btn-quiet" onClick={() => send(s)}>{s}</button>)}
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="ws-thread" key={conv.id}>
            {conv.messages.map((m) => m.role === "user"
              ? <p key={m.id} className={`msg-user${sentJustNow(m.id) ? " rise-sm" : ""}`}>{m.text}</p>
              : (
                <div key={m.id} style={{ display: "contents" }} onContextMenu={(e) => replyMenu(m, e, actionsFor(m).branch)}>
                  <AssistantTurn m={m} act={actionsFor(m)} agentName={agentName} />
                </div>
              ))}
            {!!followUps?.length && <FollowUps items={followUps} onPick={pickFollowUp} />}
          </div>
        )}
      </div>

      <div className="ws-composer rise-sm" style={{ animationDelay: ".14s" }}>
        {hint}
        <form className="field" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <label htmlFor="ask" className="sr-only">Message {agentName}</label>
          <textarea id="ask" ref={input} rows={2} placeholder={asked ? `Reply to ${agentName}` : `Ask ${agentName} anything`} value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
          <div className="ws-composer-row">
            {onChangeFolder && (
              <button type="button" className="btn-ghost ws-tools-btn ws-folder" title={folder ?? undefined} onClick={onChangeFolder}
                aria-label={folder ? `Reads ${folderName(folder)}. Change folder` : "Choose a folder"}>
                <FolderIcon /><span>{folder ? folderName(folder) : "Choose folder"}</span>
              </button>
            )}
            {picker}
            <button type="button" className="btn-ghost ws-tools-btn" onClick={onTools}><SlidersIcon />{n === 1 ? "1 tool on" : `${n} tools on`}</button>
            {context && <ContextMeter {...context} />}
            <button type={busy ? "button" : "submit"} className={`${busy ? "btn-primary" : "btn-ghost"} ws-icon-btn ws-send`} style={{ width: 36, height: 36 }}
              aria-label={busy ? `Stop ${agentName}` : "Send"} aria-disabled={!busy && blocked} onClick={busy ? onStop : undefined}>
              <span className="c-sw" data-on={busy}><ArrowUp /><StopIcon /></span>
            </button>
          </div>
        </form>
        {blocked && <p className="ws-composer-note">Finish setting up Claude Code to send messages.</p>}
      </div>
    </main>
  );
}
