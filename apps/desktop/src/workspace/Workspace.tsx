// The Oryxa workspace: sidebar, chat, activity. State lives here; panes are presentational.
import { useCallback, useEffect, useRef, useState } from "react";
import "./Workspace.css";
import type { AssistantMessage, Conversation, Message } from "./mock";
import { agents, conversations, scriptedTurn, tools as initialTools } from "./mock";
import { Sidebar, displayName } from "./Sidebar";
import { ChatPane } from "./ChatPane";
import { ActivityPanel, type PanelTab } from "./ActivityPanel";
import { AccountMenu, ChatMenu, DeleteDialog, RenameBar, Toast } from "./ChatOptions";
import { SearchDialog } from "./SearchDialog";
import { ApiKeyDialog } from "./ApiKeyDialog";
import { BUSY, replyWords, type TurnActions } from "./Turn";
import { applyAgentEvent } from "./agentTurn";
import { archiveChat, askLocalAgent, deleteChat, listChats, loadChat, localAgentStatus, localAgentsAvailable, pickFolder, renameChat, unarchiveChat } from "../lib/native/agent";
import { replayTurns, toConversation } from "./history";
import { openExternal } from "../lib/native/auth";
import { folderName, loadSettings, saveSettings, type Settings } from "../lib/settings";
import { SetupCard, type Blocker } from "./Setup";
import { ModelPicker } from "./ModelPicker";
import type { Effort } from "@netmesh/shared";
import { useAuth } from "../features/auth";
import { askAtlas, toCloudMessages } from "./cloud";
import type { AgentEvent } from "@netmesh/shared";

const LOCAL = "workspace-reader";
/** Matches Workspace.css: at this width and up the activity panel docks beside the chat; below it, it is a drawer. */
const DOCKED_ASIDE = "(min-width: 1101px)";

type Overlay = "none" | "menu" | "rename" | "delete" | "search" | "key" | "account";
type ToastState = { text: string; undo?: () => void } | null;
type Patch = Partial<AssistantMessage> | ((m: AssistantMessage) => Partial<AssistantMessage>);

const needsYou = (c: Conversation) => c.messages.some((m) => m.role === "assistant" && m.phase === "approval" && !!m.approval);

export function Workspace() {
  // Sample chats are for browser development only; in the desktop app the list is Claude Code's saved sessions.
  const samples = import.meta.env.DEV && !localAgentsAvailable();
  const [chats, setChats] = useState<Conversation[]>(samples ? conversations : []);
  const [currentId, setCurrentId] = useState<string | null>(samples ? "c1" : null);
  const [tab, setTab] = useState<PanelTab>("activity");
  const [tools, setTools] = useState(initialTools);
  const [overlay, setOverlay] = useState<Overlay>("none");
  const [drawer, setDrawer] = useState<"none" | "chats" | "activity">("none");
  const [navOpen, setNavOpen] = useState(true);
  const [asideOpen, setAsideOpen] = useState(true);
  const [asideDocked, setAsideDocked] = useState(() => matchMedia(DOCKED_ASIDE).matches);
  // Crossing a layout breakpoint closes any drawer, so it doesn't pop open in a layout where it wasn't opened.
  useEffect(() => {
    const queries = [matchMedia(DOCKED_ASIDE), matchMedia("(max-width: 860px)")];
    const onChange = () => { setAsideDocked(queries[0].matches); setDrawer("none"); };
    queries.forEach((q) => q.addEventListener("change", onChange));
    return () => queries.forEach((q) => q.removeEventListener("change", onChange));
  }, []);
  const showActivity = () => (asideDocked ? setAsideOpen(true) : setDrawer("activity"));
  const [toast, setToastState] = useState<ToastState>(null);
  const timers = useRef<Record<string, number[]>>({});
  const toastTimer = useRef(0);
  const cancels = useRef<Record<string, () => void>>({});
  const { getAccessToken, user, signOut } = useAuth();
  const [settings, setSettings] = useState(loadSettings);
  const updateSettings = (patch: Partial<Settings>) => setSettings((s) => { const next = { ...s, ...patch }; saveSettings(next); return next; });

  // Can Claude Code answer? null while the first check runs, or outside the desktop app.
  const [status, setStatus] = useState<Awaited<ReturnType<typeof localAgentStatus>> | { error: string } | null>(null);
  const checkStatus = useCallback(() => {
    if (localAgentsAvailable()) localAgentStatus().then(setStatus, (e: unknown) => setStatus({ error: e instanceof Error ? e.message : String(e) }));
  }, []);
  useEffect(checkStatus, [checkStatus]);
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
  const pending = chats.flatMap((c) => c.messages.flatMap((m) => (m.role === "assistant" && m.phase === "approval" && m.approval ? [m.approval] : [])));
  const lastMsg = conv?.messages[conv.messages.length - 1];
  const busy = !!lastMsg && lastMsg.role === "assistant" && !!lastMsg.live && BUSY.includes(lastMsg.phase);
  const agent = {
    ...(agents.find((a) => a.id === agentId) ?? agents[0]),
    ...(agentId === LOCAL ? { name: settings.agentName?.trim() || "Atlas" } : {}),
    status: busy ? (folder ? `Reading ${folderName(folder)}` : "Working…") : blocker ? "Needs setup" : "Ready when you are",
  };

  const showToast = useCallback((text: string, undo?: () => void) => {
    setToastState({ text, undo });
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastState(null), 5000);
  }, []);

  // Saved chats join the list without replacing chats started before they arrived.
  useEffect(() => {
    if (!localAgentsAvailable()) return;
    listChats().then(
      (list) => setChats((cs) => [...cs, ...list.filter((s) => !cs.some((c) => c.sessionId === s.sessionId)).map((s) => toConversation(s, LOCAL))]),
      () => showToast("Couldn’t load your chats. Restart Oryxa to try again."),
    );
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

  // ---- Mock turn engine: timers per conversation patch one assistant message. ----
  const patch = (cid: string, mid: string, p: Patch) =>
    setChats((cs) => cs.map((c) => c.id !== cid ? c : {
      ...c, messages: c.messages.map((m) => m.id !== mid || m.role !== "assistant" ? m : { ...m, ...(typeof p === "function" ? p(m) : p) }),
    }));
  const later = (cid: string, ms: number, fn: () => void) => { (timers.current[cid] ??= []).push(window.setTimeout(fn, ms)); };
  const clear = (cid: string) => { (timers.current[cid] ?? []).forEach(clearTimeout); timers.current[cid] = []; };
  useEffect(() => () => { Object.keys(timers.current).forEach(clear); Object.values(cancels.current).forEach((c) => c()); }, []);

  /** Think, run three tools, stream the answer, ask for the OK. */
  const run = (cid: string, mid: string, fromTools: boolean) => {
    clear(cid);
    let t = 0;
    const at = (ms: number, p: Patch) => later(cid, ms, () => patch(cid, mid, p));
    if (!fromTools) { patch(cid, mid, { phase: "thinking" }); t = 1100; }
    at(t, { phase: "tools", stepStatus: ["run", "wait", "wait"], term: 0, words: 0, open: true });
    at(t += 800, { stepStatus: ["done", "run", "wait"] });
    at(t += 1100, { stepStatus: ["done", "done", "run"] });
    for (let i = 1; i <= 4; i++) at(t += 380, { term: i });
    at(t += 350, { stepStatus: ["done", "done", "done"] });
    at(t += 350, { phase: "streaming", open: false });
    const n = replyWords(scriptedTurn.reply).length;
    for (let i = 1; i <= n; i++) at(t += 38, { words: i });
    at(t += 300, { phase: "approval" });
  };

  // ---- Real local agent (desktop app only): events patch the same live message the mock engine drives. ----
  const runAgent = (cid: string, mid: string, prompt: string, cwd: string, opts: { sessionId?: string; model?: string; effort?: Effort }) => {
    cancels.current[cid]?.();
    patch(cid, mid, { phase: "thinking", live: true, steps: [], stepStatus: [], reply: [], raw: "", error: undefined, chip: undefined, prompt });
    cancels.current[cid] = askLocalAgent(prompt, cwd, opts, (e) => {
      if (e.type === "session") setChats((cs) => cs.map((c) => (c.id === cid ? { ...c, sessionId: e.sessionId } : c)));
      else patch(cid, mid, (m) => applyAgentEvent(m, e));
    });
  };

  const runAtlas = async (cid: string, mid: string, history: Message[]) => {
    cancels.current[cid]?.();
    patch(cid, mid, { phase: "thinking", live: true, steps: [], stepStatus: [], reply: [], raw: "", error: undefined, chip: undefined });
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
      runAgent(cid, mid, text, cwd, { sessionId: target?.sessionId, ...choiceFor(target) });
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
    clear(conv.id);
    cancels.current[conv.id]?.();
    patch(conv.id, lastMsg.id, (m) => (m.words || (m.prompt && m.reply?.length) ? { phase: "stopped" } : { phase: "idle", steps: undefined, live: false }));
  };

  /** Re-runs a real agent turn in place. */
  const again = (m: AssistantMessage, prompt: string) => {
    if (!conv) return;
    if (conv.agentId === LOCAL && conv.cwd) return runAgent(conv.id, m.id, prompt, conv.cwd, { sessionId: conv.sessionId, ...choiceFor(conv) });
    void runAtlas(conv.id, m.id, conv.messages.slice(0, conv.messages.findIndex((x) => x.id === m.id)));
  };

  const actionsFor = (m: AssistantMessage): TurnActions => {
    const cid = conv!.id;
    return {
      toggleSteps: () => patch(cid, m.id, (x) => ({ open: !x.open })),
      resume: () => (m.prompt ? again(m, "Continue where you left off.") : run(cid, m.id, true)),
      retry: () => (m.prompt ? again(m, m.prompt) : (patch(cid, m.id, { live: true }), run(cid, m.id, true))),
      approve: () => {
        if (m.sending) return;
        patch(cid, m.id, { sending: true });
        later(cid, 800, () => {
          patch(cid, m.id, { phase: "sent", sending: false, undoLeft: 8 });
          for (let i = 1; i <= 8; i++) later(cid, i * 1000, () => patch(cid, m.id, { undoLeft: 8 - i }));
        });
      },
      undo: () => { clear(cid); patch(cid, m.id, { phase: "undone" }); },
      reconnect: conv!.agentId === LOCAL ? () => setOverlay("key") : undefined,
    };
  };

  // ---- Navigation ----
  const pick = (id: string) => { setCurrentId(id); setDrawer("none"); setOverlay("none"); loadMessages(chats.find((c) => c.id === id)); };
  const newChat = () => { setCurrentId(null); setDrawer("none"); setOverlay("none"); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); setOverlay((o) => (o === "search" ? "none" : "search")); }
      else if (mod && e.key.toLowerCase() === "n") { e.preventDefault(); newChat(); }
      else if (e.key === "Escape" && drawer !== "none") setDrawer("none");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer]);

  // Return focus to the options button after the menu / dialogs close.
  const optionsReturn = () => document.querySelector<HTMLElement>(".ws-more")?.focus();
  const closeOverlay = () => { setOverlay("none"); requestAnimationFrame(optionsReturn); };

  const removeCurrent = (verb: "archived" | "deleted") => {
    if (!conv) return;
    const idx = chats.findIndex((c) => c.id === conv.id);
    const removed = conv;
    const rest = chats.filter((c) => c.id !== conv.id);
    setChats(rest);
    setCurrentId(rest[Math.min(idx, rest.length - 1)]?.id ?? null);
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
      clear(removed.id);
      cancels.current[removed.id]?.();
      if (!sid) showToast("Chat deleted");
      else deleteChat(sid).then(() => showToast("Chat deleted"), () => { restore(); showToast("Couldn’t delete this chat. Try again."); });
    }
  };

  const showApproval = (apId: string) => {
    const owner = chats.find((c) => c.messages.some((m) => m.role === "assistant" && m.approval?.id === apId));
    if (!owner) return;
    pick(owner.id);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const el = document.getElementById(`approval-${apId}`);
      el?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
      el?.querySelector<HTMLElement>(".btn-primary")?.focus({ preventScroll: true });
    }));
  };

  const modal = overlay !== "none";
  return (
    <div className="ws" data-drawer={drawer} data-nav={navOpen ? "open" : "closed"} data-aside={asideOpen ? "open" : "closed"}>
      <div className="ws-panes" style={{ display: "contents" }} aria-hidden={modal || undefined} inert={modal || undefined}>
        <Sidebar
          agent={agent} chats={chats} currentId={currentId} needsYou={needsYou} userName={displayName(user)}
          onPick={pick} onNew={newChat} onSearch={() => setOverlay("search")} onAccount={() => setOverlay("account")}
          onCollapse={() => { setNavOpen(false); requestAnimationFrame(() => document.querySelector<HTMLElement>(".ws-expand")?.focus()); }}
          onClose={() => setDrawer("none")}
        />
        <ChatPane
          conv={conv} agentName={agent.name} firstName={user?.firstName?.trim() || null} busy={busy}
          folder={folder} onChangeFolder={localAgentsAvailable() ? changeFolder : undefined}
          picker={agentId === LOCAL && models.length > 0 && <ModelPicker models={models} {...choiceFor(conv)} onChange={pickModel} />} blocked={!!blocker && blocker !== "error"}
          setup={(blocker ?? (localAgentsAvailable() && !folder ? "folder" : null)) && (
            <SetupCard blocker={blocker ?? "folder"} agentName={agent.name} error={status && "error" in status ? status.error : undefined}
              onInstall={() => void openExternal("https://claude.com/claude-code")} onUseKey={() => setOverlay("key")}
              onChooseFolder={() => void chooseDefaultFolder()} onCheck={checkStatus} />
          )} toolsOn={tools.filter((t) => t.on).length} needsCount={pending.length}
          actionsFor={actionsFor} onSend={send} onStop={stop} onOptions={() => setOverlay("menu")}
          onTools={() => { setTab("tools"); showActivity(); }}
          onExpand={() => { setNavOpen(true); requestAnimationFrame(() => document.querySelector<HTMLElement>(".ws-brand .ws-icon-btn")?.focus()); }}
          asideOpen={asideDocked ? asideOpen : drawer === "activity"}
          onToggleAside={() => (asideDocked ? setAsideOpen((o) => !o) : setDrawer((d) => (d === "activity" ? "none" : "activity")))}
          onOpenDrawer={setDrawer} drawer={drawer}
        />
        <ActivityPanel
          tab={tab} onTab={setTab} tools={tools} pending={pending} empty={!chats.length}
          onToggleTool={(id) => setTools((ts) => ts.map((t) => (t.id === id ? { ...t, on: !t.on } : t)))}
          onShowApproval={(a) => showApproval(a.id)} onClose={() => setDrawer("none")}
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
        <RenameBar title={conv.title} onCancel={closeOverlay} onSave={(t) => {
          const retitle = (title: string) => setChats((cs) => cs.map((c) => (c.id === conv.id ? { ...c, title } : c)));
          retitle(t);
          closeOverlay();
          showToast(`Renamed to “${t}”`);
          if (conv.sessionId) renameChat(conv.sessionId, t).catch(() => { retitle(conv.title); showToast("Couldn’t rename this chat. Try again."); });
        }} />
      )}
      {overlay === "delete" && conv && <DeleteDialog title={conv.title} remembers={agent.kind === "cloud"} onCancel={closeOverlay} onDelete={() => removeCurrent("deleted")} />}
      {overlay === "search" && (
        <SearchDialog chats={chats} onClose={() => setOverlay("none")} onOpenChat={pick}
          onOpenFile={(p) => { setOverlay("none"); setTab("files"); showToast(`Opening ${p}`); }}
          onAsk={(q) => { setOverlay("none"); send(q, true); }} />
      )}
      {overlay === "account" && (
        // Signing out unmounts the workspace (AuthGate shows sign-in); its cleanup stops timers and agent turns.
        <AccountMenu
          onClose={() => { setOverlay("none"); requestAnimationFrame(() => document.querySelector<HTMLElement>(".ws-account")?.focus()); }}
          onSignOut={() => { setOverlay("none"); signOut().catch(() => showToast("Couldn’t sign out. Try again.")); }} />
      )}
      {overlay === "key" && <ApiKeyDialog onClose={() => setOverlay("none")} onDone={(t) => { showToast(t); checkStatus(); }} />}
      {toast && <Toast text={toast.text} onUndo={toast.undo} />}
    </div>
  );

}
