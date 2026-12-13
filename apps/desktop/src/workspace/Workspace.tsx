// The Oryxa workspace: sidebar, chat, activity. State lives here; panes are presentational.
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import "./Workspace.css";
import type { AssistantMessage, Conversation, Message } from "./mock";
import { agents, conversations } from "./mock";
import { NavButtons, Sidebar, displayName } from "./Sidebar";
import { ChatPane } from "./ChatPane";
import { ActivityPanel, toolsFor, type PanelTab } from "./ActivityPanel";
import { needsYou, nowRun, readFiles, recentSteps } from "./activity";
import { AccountMenu, ChatMenu, DeleteDialog, RenameBar, Toast } from "./ChatOptions";
import { SearchDialog } from "./SearchDialog";
import { ApiKeyDialog } from "./ApiKeyDialog";
import { Settings as SettingsSheet, type SettingsTab } from "./settings/Settings";
import { AgentTab } from "./settings/AgentTab";
import { AccountTab } from "./settings/AccountTab";
import { ClaudeTab } from "./settings/ClaudeTab";
import { LimitHint } from "./LimitHint";
import { limitHint, type Limit } from "../lib/usage";
import { BUSY, type TurnActions } from "./Turn";
import { applyAgentEvent, stopTurn } from "./agentTurn";
import { answerApproval, archiveChat, askLocalAgent, deleteChat, listChats, loadChat, localAgentStatus, localAgentsAvailable, pickFolder, renameChat, revealFile, unarchiveChat } from "../lib/native/agent";
import { replayTurns, toConversation } from "./history";
import { branchChat, canBranch } from "./branch";
import { openExternal } from "../lib/native/auth";
import { accessOf, agentNameOf, avatarOf, folderName, loadSettings, saveSettings, type Settings } from "../lib/settings";
import { SetupCard, type Blocker } from "./Setup";
import { ModelPicker } from "./ModelPicker";
import type { Effort } from "@netmesh/shared";
import { useAuth } from "../features/auth";
import { askAtlas, toCloudMessages } from "./cloud";
import type { AgentEvent } from "@netmesh/shared";
import { COMMANDS, type Actions } from "../lib/commands";
import { showContextMenu, useCommands } from "../lib/native/menu";
import { setWindowTitle } from "../lib/native/window";
import { PANES, Splitter, paneWidth } from "./Splitter";

const LOCAL = "workspace-reader";
/** Matches Workspace.css: at this width and up the activity panel docks beside the chat; below it, it is a drawer. */
const DOCKED_ASIDE = "(min-width: 1101px)";
/** Matches Workspace.css: at this width and below the sidebar is a drawer. */
const NARROW = "(max-width: 860px)";

type Overlay = "none" | "menu" | "rename" | "delete" | "search" | "key" | "account";
type ToastState = { text: string; undo?: () => void } | null;
type Patch = Partial<AssistantMessage> | ((m: AssistantMessage) => Partial<AssistantMessage>);

export function Workspace() {
  // Sample chats are for browser development only; in the desktop app the list is Claude Code's saved sessions.
  const samples = import.meta.env.DEV && !localAgentsAvailable();
  const [chats, setChats] = useState<Conversation[]>(samples ? conversations : []);
  const [currentId, setCurrentId] = useState<string | null>(samples ? "c1" : null);
  const [tab, setTab] = useState<PanelTab>("activity");
  const [overlay, setOverlay] = useState<Overlay>("none");
  const [drawer, setDrawer] = useState<"none" | "chats" | "activity">("none");
  const [navOpen, setNavOpen] = useState(true);
  const [asideOpen, setAsideOpen] = useState(true);
  const [asideDocked, setAsideDocked] = useState(() => matchMedia(DOCKED_ASIDE).matches);
  // Crossing a layout breakpoint closes any drawer, so it doesn't pop open in a layout where it wasn't opened.
  useEffect(() => {
    const queries = [matchMedia(DOCKED_ASIDE), matchMedia(NARROW)];
    const onChange = () => { setAsideDocked(queries[0].matches); setDrawer("none"); };
    queries.forEach((q) => q.addEventListener("change", onChange));
    return () => queries.forEach((q) => q.removeEventListener("change", onChange));
  }, []);
  const showActivity = () => (asideDocked ? setAsideOpen(true) : setDrawer("activity"));
  const [toast, setToastState] = useState<ToastState>(null);
  const toastTimer = useRef(0);
  const cancels = useRef<Record<string, () => void>>({});
  const { getAccessToken, user, signOut } = useAuth();
  const [settings, setSettings] = useState(loadSettings);
  const updateSettings = (patch: Partial<Settings>) => setSettings((s) => { const next = { ...s, ...patch }; saveSettings(next); return next; });
  // Pane widths follow a divider live while it is dragged, and are saved when the drag ends.
  const navWidth = paneWidth(settings.navWidth, PANES.nav);
  const asideWidth = paneWidth(settings.asideWidth, PANES.aside);
  const resize = (patch: Partial<Settings>, done: boolean) => (done ? updateSettings(patch) : setSettings((s) => ({ ...s, ...patch })));
  // The Settings sheet: its tab while open, and what to focus again when it closes.
  const [sheet, setSheet] = useState<SettingsTab | null>(null);
  const sheetOpener = useRef<HTMLElement | null>(null);
  const openSettings = (tab: SettingsTab = "agent", from?: HTMLElement | null) => {
    sheetOpener.current = from ?? (document.activeElement as HTMLElement | null);
    setSheet(tab);
  };

  // Can Claude Code answer? null while the first check runs, or outside the desktop app.
  const [status, setStatus] = useState<Awaited<ReturnType<typeof localAgentStatus>> | { error: string } | null>(null);
  const checkStatus = useCallback(() => {
    if (localAgentsAvailable()) localAgentStatus().then(setStatus, (e: unknown) => setStatus({ error: e instanceof Error ? e.message : String(e) }));
  }, []);
  useEffect(checkStatus, [checkStatus]);
  // The Claude plan's latest rate limit, from the local agent's turns: the hint above the composer.
  const [limit, setLimit] = useState<Limit | null>(null);
  const blocker: Blocker | null = !status ? null : "error" in status ? "error" : !status.installed ? "install" : !status.billing ? "signin" : null;
  // Coming back from Terminal or the installer: check again so the fix shows up without a click.
  useEffect(() => {
    if (!blocker) return;
    window.addEventListener("focus", checkStatus);
    return () => window.removeEventListener("focus", checkStatus);
  }, [blocker, checkStatus]);

  const conv = chats.find((c) => c.id === currentId) ?? null;
  // The local agent is the main agent; Atlas in the cloud only answers outside the desktop app (browser dev builds).
  const agentId = conv?.agentId ?? (localAgentsAvailable() ? LOCAL : "atlas");
  const folder = conv ? conv.cwd ?? null : settings.folder ?? null;
  const access = accessOf(settings);
  const run = nowRun(chats);
  const files = readFiles(chats);
  const lastMsg = conv?.messages[conv.messages.length - 1];
  const busy = !!lastMsg && lastMsg.role === "assistant" && !!lastMsg.live && BUSY.includes(lastMsg.phase);
  const agent = {
    ...(agents.find((a) => a.id === agentId) ?? agents[0]),
    ...(agentId === LOCAL ? { name: agentNameOf(settings) } : {}),
    status: run ? run.step : blocker ? "Needs setup" : "Ready when you are",
  };

  const showToast = useCallback((text: string, undo?: () => void) => {
    setToastState({ text, undo });
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastState(null), 5000);
  }, []);

  // Saved chats join the list without replacing chats started before they arrived.
  const [chatsLoading, setChatsLoading] = useState(localAgentsAvailable);
  useEffect(() => {
    if (!localAgentsAvailable()) return;
    listChats().then(
      (list) => setChats((cs) => [...cs, ...list.filter((s) => !cs.some((c) => c.sessionId === s.sessionId)).map((s) => toConversation(s, LOCAL))]),
      () => showToast("Couldn’t load your chats. Restart Oryxa to try again."),
    ).finally(() => setChatsLoading(false));
  }, [showToast]);

  /** Loads a saved chat's messages the first time it is opened. A failed load leaves it as it was, to try again. */
  const loading = useRef(new Set<string>());
  const loadMessages = (c: Conversation | undefined) => {
    if (!c?.sessionId || c.messages.length || loading.current.has(c.id)) return;
    loading.current.add(c.id);
    loadChat(c.sessionId, c.cwd)
      // Anything sent while it loaded stays after the saved turns.
      .then((turns) => setChats((cs) => cs.map((x) => (x.id === c.id ? { ...x, messages: [...replayTurns(turns), ...x.messages] } : x))))
      .catch(() => showToast("Couldn’t open this chat. Try again."))
      .finally(() => loading.current.delete(c.id));
  };

  // Agent events patch one assistant message.
  const patch = (cid: string, mid: string, p: Patch) =>
    setChats((cs) => cs.map((c) => c.id !== cid ? c : {
      ...c, messages: c.messages.map((m) => m.id !== mid || m.role !== "assistant" ? m : { ...m, ...(typeof p === "function" ? p(m) : p) }),
    }));
  useEffect(() => () => Object.values(cancels.current).forEach((c) => c()), []);

  // ---- Real local agent (desktop app only). ----
  const runAgent = (cid: string, mid: string, prompt: string, cwd: string, opts: { sessionId?: string; model?: string; effort?: Effort; fork?: Conversation["fork"] }) => {
    cancels.current[cid]?.();
    patch(cid, mid, { phase: "thinking", live: true, started: Date.now(), steps: [], stepStatus: [], reply: [], raw: "", error: undefined, chip: undefined, prompt, messageId: undefined, waiting: undefined });
    let rejected: Limit | undefined;
    // A branch's first send forks the saved chat; the new session keeps the branch's title, not the original's.
    const branchTitle = opts.fork && chats.find((c) => c.id === cid)?.title;
    cancels.current[cid] = askLocalAgent(prompt, cwd, { ...opts, access }, (e) => {
      if (e.type === "session") {
        setChats((cs) => cs.map((c) => (c.id === cid ? { ...c, sessionId: e.sessionId, fork: undefined } : c)));
        if (branchTitle) renameChat(e.sessionId, branchTitle).catch(() => {});
      }
      else if (e.type === "limit") { rejected = e.status === "rejected" ? e : undefined; setLimit(e); }
      // Out of plan usage: the error says what the hint says, not Claude Code's own text.
      else if (e.type === "error" && rejected) {
        const message = limitHint(rejected, agent.name) ?? e.message;
        patch(cid, mid, (m) => applyAgentEvent(m, { ...e, message }));
      }
      else patch(cid, mid, (m) => applyAgentEvent(m, e));
    });
  };

  const runAtlas = async (cid: string, mid: string, history: Message[]) => {
    cancels.current[cid]?.();
    patch(cid, mid, { phase: "thinking", live: true, started: Date.now(), steps: [], stepStatus: [], reply: [], raw: "", error: undefined, chip: undefined });
    const token = await getAccessToken();
    const onEvent = (e: AgentEvent) => patch(cid, mid, (m) => applyAgentEvent(m, e));
    if (!token) return onEvent({ id: mid, type: "error", message: "Your session ended. Sign in again." });
    cancels.current[cid] = askAtlas(toCloudMessages(history), token, onEvent);
  };

  /** Adds the user's message and an empty live reply, in this chat or a new one. */
  const addTurn = (text: string, target: Conversation | null, agentId: string, cwd?: string) => {
    const now = Date.now();
    const user: Message = { id: `u${now}`, role: "user", text };
    const reply: AssistantMessage = { id: `a${now}`, role: "assistant", phase: "thinking", live: true, steps: [], stepStatus: [], reply: [], prompt: text };
    const cid = target?.id ?? `c${now}`;
    if (target) setChats((cs) => cs.map((c) => (c.id === cid ? { ...c, messages: [...c.messages, user, reply] } : c)));
    else {
      const title = text.length > 40 ? text.slice(0, 40).trimEnd() + "…" : text;
      setChats((cs) => [{ id: cid, title, group: "Today", agentId, preview: text, updated: "now", messages: [user, reply], cwd }, ...cs]);
      setCurrentId(cid);
    }
    return { cid, mid: reply.id, history: [...(target?.messages ?? []), user] };
  };

  // Model and effort: a chat keeps what was picked in it; otherwise the last pick is the default.
  const models = status && "models" in status ? status.models ?? [] : [];
  const choiceFor = (c: Conversation | null) => ({ model: c?.model ?? settings.model, effort: c?.model ? c.effort : settings.effort });
  const pickModel = (model: string, effort: Effort | undefined) => {
    updateSettings({ model, effort });
    if (conv) setChats((cs) => cs.map((c) => (c.id === conv.id ? { ...c, model, effort } : c)));
  };

  /** Asks for a folder and makes it the default for new chats. */
  const chooseDefaultFolder = async () => {
    const dir = await pickFolder();
    if (dir) updateSettings({ folder: dir });
    return dir;
  };

  // New chats go to the local agent in the default folder (asked for once if there isn't one).
  const send = async (text: string, intoNew = false) => {
    const target = intoNew ? null : conv;
    if ((target?.agentId ?? (localAgentsAvailable() ? LOCAL : "atlas")) === LOCAL) {
      const cwd = target?.cwd ?? settings.folder ?? (await chooseDefaultFolder());
      if (!cwd) return; // picker cancelled: keep the draft unsent
      const { cid, mid } = addTurn(text, target, LOCAL, cwd);
      runAgent(cid, mid, text, cwd, { sessionId: target?.sessionId, fork: target?.fork, ...choiceFor(target) });
    } else {
      const { cid, mid, history } = addTurn(text, target, "atlas");
      void runAtlas(cid, mid, history);
    }
  };

  /** Points this chat at another folder (a fresh Claude Code session there), or changes the default for new chats. */
  const changeFolder = async () => {
    const dir = await pickFolder();
    if (!dir) return;
    if (conv) {
      setChats((cs) => cs.map((c) => (c.id === conv.id ? { ...c, agentId: LOCAL, cwd: dir, sessionId: undefined } : c)));
      showToast(`${agent.name} reads ${folderName(dir)} from your next message`);
    } else {
      updateSettings({ folder: dir });
      showToast(`New chats read ${folderName(dir)}`);
    }
  };

  const stop = () => {
    if (!conv || !lastMsg || lastMsg.role !== "assistant") return;
    cancels.current[conv.id]?.(); // the sidecar declines a waiting card, then ends the turn
    patch(conv.id, lastMsg.id, stopTurn);
  };

  /** Re-runs a real agent turn in place. */
  const again = (m: AssistantMessage, prompt: string) => {
    if (!conv) return;
    if (conv.agentId === LOCAL && conv.cwd) return runAgent(conv.id, m.id, prompt, conv.cwd, { sessionId: conv.sessionId, fork: conv.fork, ...choiceFor(conv) });
    void runAtlas(conv.id, m.id, conv.messages.slice(0, conv.messages.findIndex((x) => x.id === m.id)));
  };

  const actionsFor = (m: AssistantMessage): TurnActions => {
    const cid = conv!.id;
    return {
      toggleSteps: () => patch(cid, m.id, (x) => ({ open: !x.open })),
      resume: () => m.prompt && again(m, "Continue where you left off."),
      retry: () => m.prompt && again(m, m.prompt),
      reconnect: conv!.agentId === LOCAL ? () => setOverlay("key") : undefined,
      branch: !busy && canBranch(conv!, m) ? () => branchFrom(conv!, m) : undefined,
      // Settled here at once, so the card can't be answered twice; the sidecar confirms with its own approval_done.
      approve: (a, allow) => {
        patch(cid, m.id, (x) => applyAgentEvent(x, { id: a.id, type: "approval_done", toolId: a.toolId, allowed: allow }));
        answerApproval(a.id, a.toolId, allow).catch(() => {}); // a sidecar that's gone already ended the turn with an error
      },
    };
  };

  /** New Chat from Here: opens the branch with the composer focused (ChatPane focuses it on a chat switch). */
  const branchFrom = (c: Conversation, m: AssistantMessage) => {
    const b = branchChat(c, m);
    setChats((cs) => [b, ...cs]);
    setCurrentId(b.id);
    setDrawer("none");
    setOverlay("none");
  };

  // ---- Navigation ----
  const pick = (id: string, fromKeys = false) => {
    setCurrentId(id);
    if (!fromKeys) setDrawer("none");
    setOverlay("none");
    loadMessages(chats.find((c) => c.id === id));
  };
  const newChat = () => { setCurrentId(null); setDrawer("none"); setOverlay("none"); };

  // The window's title (Window menu, Mission Control, ⌘`) follows the chat on show.
  const title = conv?.title;
  useEffect(() => { void setWindowTitle(title ?? "Oryxa"); }, [title]);
  useEffect(() => () => void setWindowTitle("Oryxa"), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (!sheet && e.key === "Escape" && drawer !== "none") setDrawer("none"); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer, sheet]);

  // Return focus to the options button after the menu / dialogs close.
  const optionsReturn = () => document.querySelector<HTMLElement>(".ws-more")?.focus();
  const closeOverlay = () => { setOverlay("none"); requestAnimationFrame(optionsReturn); };

  const removeCurrent = (verb: "archived" | "deleted", chat = conv) => {
    if (!chat) return;
    // Closing a chat whose card waits declines it and ends the turn, as Stop does; the chat comes back (Undo) stopped.
    const waiting = needsYou(chat);
    if (waiting) cancels.current[chat.id]?.();
    const removed = !waiting ? chat
      : { ...chat, messages: chat.messages.map((m) => (m.role === "assistant" && m.waiting?.length ? { ...m, ...stopTurn(m) } : m)) };
    const idx = chats.findIndex((c) => c.id === removed.id);
    const rest = chats.filter((c) => c.id !== removed.id);
    setChats((cs) => cs.filter((c) => c.id !== removed.id));
    setCurrentId((cur) => (cur !== removed.id ? cur : rest[Math.min(idx, rest.length - 1)]?.id ?? null));
    setOverlay("none");
    const restore = () => {
      setChats((cs) => { const next = [...cs]; next.splice(idx, 0, removed); return next; });
      setCurrentId(removed.id);
    };
    const sid = removed.sessionId; // unset until the chat's first turn starts: then there is nothing saved to change
    if (verb === "archived") {
      if (sid) archiveChat(sid).catch(() => { restore(); showToast("Couldn’t archive this chat. Try again."); });
      showToast("Chat archived", () => {
        restore();
        showToast("Chat is back in your list");
        if (sid) unarchiveChat(sid).catch(() => showToast("Couldn’t bring this chat back. Try again."));
      });
    } else {
      cancels.current[removed.id]?.();
      if (!sid) showToast("Chat deleted");
      else deleteChat(sid).then(() => showToast("Chat deleted"), () => { restore(); showToast("Couldn’t delete this chat. Try again."); });
    }
  };

  const rename = (c: Conversation, t: string) => {
    const retitle = (title: string) => setChats((cs) => cs.map((x) => (x.id === c.id ? { ...x, title } : x)));
    retitle(t);
    showToast(`Renamed to “${t}”`);
    if (c.sessionId) renameChat(c.sessionId, t).catch(() => { retitle(c.title); showToast("Couldn’t rename this chat. Try again."); });
  };

  const openFile = (path: string) => void revealFile(path).catch(() => showToast("Couldn’t show that file in Finder"));

  // ---- Menu bar, keyboard shortcuts and right-click menus (lib/commands) ----
  const sidebarShown = matchMedia(NARROW).matches ? drawer === "chats" : navOpen;
  const activityShown = asideDocked ? asideOpen : drawer === "activity";
  const toggleSidebar = () => (matchMedia(NARROW).matches ? setDrawer((d) => (d === "chats" ? "none" : "chats")) : setNavOpen((o) => !o));
  const toggleActivity = () => (asideDocked ? setAsideOpen((o) => !o) : setDrawer((d) => (d === "activity" ? "none" : "activity")));
  const commands: Actions = {
    settings: () => { setOverlay("none"); openSettings(); },
    newChat,
    chooseFolder: localAgentsAvailable() && (() => void changeFolder()),
    search: () => setOverlay((o) => (o === "search" ? "none" : "search")),
    toggleSidebar,
    toggleActivity,
    stop: busy && stop,
    rename: conv && (() => setOverlay("rename")),
    archive: conv && (() => removeCurrent("archived")),
    delete: conv && (() => setOverlay("delete")),
    undo: toast?.undo,
  };
  const commandLabels = {
    toggleSidebar: sidebarShown ? "Hide Sidebar" : "Show Sidebar",
    toggleActivity: activityShown ? "Hide Activity" : "Show Activity",
  };
  useCommands(sheet ? {} : commands, commandLabels);
  const chatMenu = (c: Conversation, e: React.MouseEvent) => showContextMenu(e, [
    { label: COMMANDS.rename.label, action: () => { pick(c.id); setOverlay("rename"); } },
    { label: COMMANDS.archive.label, action: () => removeCurrent("archived", c) },
    "separator",
    { label: COMMANDS.delete.label, action: () => { pick(c.id); setOverlay("delete"); } },
  ]);

  // The sidebar toggle, Search and New chat; the toggle hands focus to its twin on the other side.
  const navButtons = (
    <NavButtons sidebarShown={sidebarShown} onSearch={() => setOverlay("search")} onNew={newChat} onToggleSidebar={() => {
      toggleSidebar();
      requestAnimationFrame(() => document.querySelector<HTMLElement>(sidebarShown ? ".ws-header .ws-toggle" : ".ws-top .ws-toggle")?.focus());
    }} />
  );

  const modal = overlay !== "none" || !!sheet;
  return (
    <div className="ws" data-drawer={drawer} data-nav={navOpen ? "open" : "closed"} data-aside={asideOpen ? "open" : "closed"}
      style={{ "--nav-size": `${navWidth}px`, "--aside-size": `${asideWidth}px` } as CSSProperties}>
      <div className="ws-panes" style={{ display: "contents" }} aria-hidden={modal || undefined} inert={modal || undefined}>
        <Sidebar
          agent={agent} avatar={avatarOf(settings)} chats={chats} currentId={currentId} needsYou={needsYou} userName={displayName(user)}
          onPick={pick} onRename={rename} onChatMenu={chatMenu} onAgent={(e) => openSettings("agent", e.currentTarget)} nav={navButtons} onAccount={() => setOverlay("account")}
        />
        <Splitter name="nav" label="Sidebar" controls="ws-chats" side="left" width={navWidth} pane={PANES.nav} onResize={(w, done) => resize({ navWidth: w }, done)} />
        <ChatPane
          conv={conv} agentName={agent.name} access={access} firstName={user?.firstName?.trim() || null} busy={busy}
          folder={folder} onChangeFolder={localAgentsAvailable() ? changeFolder : undefined}
          picker={agentId === LOCAL && models.length > 0 && <ModelPicker models={models} {...choiceFor(conv)} onChange={pickModel} />} blocked={!!blocker && blocker !== "error"}
          setup={(blocker ?? (localAgentsAvailable() && !folder ? "folder" : null)) && (
            <SetupCard blocker={blocker ?? "folder"} agentName={agent.name} error={status && "error" in status ? status.error : undefined}
              onInstall={() => void openExternal("https://claude.com/claude-code")} onUseKey={() => setOverlay("key")}
              onChooseFolder={() => void chooseDefaultFolder()} onCheck={checkStatus} />
          )} toolsOn={toolsFor(access).length}
          hint={agentId === LOCAL && <LimitHint limit={limit} agentName={agent.name}
            onUseKey={status && "billing" in status && status.billing === "plan" ? () => setOverlay("key") : undefined} />}
          actionsFor={actionsFor} onSend={send} onStop={stop} onOptions={() => setOverlay("menu")}
          onTools={() => { setTab("tools"); showActivity(); }}
          nav={!navOpen && navButtons}
          asideOpen={activityShown}
          onToggleAside={toggleActivity}
          onOpenDrawer={setDrawer} drawer={drawer}
        />
        <Splitter name="aside" label="Activity" controls="ws-activity" side="right" width={asideWidth} pane={PANES.aside} onResize={(w, done) => resize({ asideWidth: w }, done)} />
        <ActivityPanel
          tab={tab} onTab={setTab} agentName={agent.name} access={access} run={run} recent={recentSteps(chats)} files={files}
          onOpenFile={openFile} onClose={() => setDrawer("none")}
        />
        <div className="ws-scrim" aria-hidden="true" onClick={() => setDrawer("none")} />
      </div>

      {overlay === "menu" && conv && (
        <ChatMenu title={conv.title} onClose={closeOverlay} onPick={(k) => {
          if (k === "rename") setOverlay("rename");
          else if (k === "archive") removeCurrent("archived");
          else setOverlay("delete");
        }} />
      )}
      {overlay === "rename" && conv && (
        <RenameBar title={conv.title} onCancel={closeOverlay} onSave={(t) => { closeOverlay(); rename(conv, t); }} />
      )}
      {overlay === "delete" && conv && <DeleteDialog title={conv.title} onCancel={closeOverlay} onDelete={() => removeCurrent("deleted")} />}
      {overlay === "search" && (
        <SearchDialog chats={chats} files={files} loading={chatsLoading} agentName={agent.name}
          folder={localAgentsAvailable() ? settings.folder ?? null : undefined} blocked={!!blocker}
          actions={commands} labels={commandLabels} onClose={() => setOverlay("none")} onOpenChat={pick}
          onOpenFile={(p) => { setOverlay("none"); openFile(p); }}
          onAsk={(q) => { setOverlay("none"); send(q, true); }} />
      )}
      {overlay === "account" && (
        // Signing out unmounts the workspace (AuthGate shows sign-in); its cleanup stops agent turns.
        <AccountMenu
          onClose={() => { setOverlay("none"); requestAnimationFrame(() => document.querySelector<HTMLElement>(".ws-account")?.focus()); }}
          onSignOut={() => { setOverlay("none"); signOut().catch(() => showToast("Couldn’t sign out. Try again.")); }}
          onSettings={() => { setOverlay("none"); openSettings("agent", document.querySelector<HTMLElement>(".ws-account")); }} />
      )}
      {sheet && (
        <SettingsSheet tab={sheet} onTab={setSheet}
          onClose={() => { setSheet(null); requestAnimationFrame(() => sheetOpener.current?.focus()); }}
          panels={{
            agent: <AgentTab settings={settings} onChange={updateSettings} models={models} onChooseFolder={localAgentsAvailable() ? chooseDefaultFolder : undefined} />,
            claude: <ClaudeTab agentName={agent.name} onKeyChange={(msg) => { showToast(msg); checkStatus(); }} />,
            account: <AccountTab />,
          }} />
      )}
      {overlay === "key" && <ApiKeyDialog agentName={agent.name} onClose={() => setOverlay("none")} onDone={(t) => { showToast(t); checkStatus(); }} />}
      {toast && <Toast text={toast.text} onUndo={toast.undo} />}
    </div>
  );

}
