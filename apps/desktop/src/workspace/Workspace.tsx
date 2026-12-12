// The Oryxa workspace: sidebar, chat, activity. State lives here; panes are presentational.
import { useCallback, useEffect, useRef, useState } from "react";
import "./Workspace.css";
import type { AssistantMessage, Conversation, Message, StepStatus } from "./mock";
import { agents, conversations, scriptedTurn, tools as initialTools } from "./mock";
import { Sidebar } from "./Sidebar";
import { ChatPane } from "./ChatPane";
import { ActivityPanel, type PanelTab } from "./ActivityPanel";
import { ChatMenu, DeleteDialog, RenameBar, Toast } from "./ChatOptions";
import { SearchDialog } from "./SearchDialog";
import { BUSY, replyWords, type TurnActions } from "./Turn";
import { applyAgentEvent } from "./agentTurn";
import { askLocalAgent, localAgentsAvailable, pickFolder } from "../lib/native/agent";

type Overlay = "none" | "menu" | "rename" | "delete" | "search";
type ToastState = { text: string; undo?: () => void } | null;
type Patch = Partial<AssistantMessage> | ((m: AssistantMessage) => Partial<AssistantMessage>);

const WAIT: StepStatus[] = ["wait", "wait", "wait"];
const needsYou = (c: Conversation) => c.messages.some((m) => m.role === "assistant" && m.phase === "approval" && !!m.approval);

export function Workspace() {
  const [chats, setChats] = useState<Conversation[]>(conversations);
  const [currentId, setCurrentId] = useState<string | null>("c1");
  const [tab, setTab] = useState<PanelTab>("activity");
  const [tools, setTools] = useState(initialTools);
  const [overlay, setOverlay] = useState<Overlay>("none");
  const [drawer, setDrawer] = useState<"none" | "chats" | "activity">("none");
  const [collapsed, setCollapsed] = useState(false);
  const [toast, setToastState] = useState<ToastState>(null);
  const timers = useRef<Record<string, number[]>>({});
  const toastTimer = useRef(0);
  const cancels = useRef<Record<string, () => void>>({});

  const conv = chats.find((c) => c.id === currentId) ?? null;
  const agent = agents.find((a) => a.id === (conv?.agentId ?? (localAgentsAvailable() ? "workspace-reader" : "atlas"))) ?? agents[0];
  const pending = chats.flatMap((c) => c.messages.flatMap((m) => (m.role === "assistant" && m.phase === "approval" && m.approval ? [m.approval] : [])));
  const lastMsg = conv?.messages[conv.messages.length - 1];
  const busy = !!lastMsg && lastMsg.role === "assistant" && !!lastMsg.live && BUSY.includes(lastMsg.phase);

  const showToast = useCallback((text: string, undo?: () => void) => {
    setToastState({ text, undo });
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastState(null), 5000);
  }, []);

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
  const runAgent = (cid: string, mid: string, prompt: string, cwd: string, sessionId?: string) => {
    cancels.current[cid]?.();
    patch(cid, mid, { phase: "thinking", live: true, steps: [], stepStatus: [], reply: [], error: undefined, chip: undefined, prompt });
    cancels.current[cid] = askLocalAgent(prompt, cwd, sessionId, (e) => {
      if (e.type === "session") setChats((cs) => cs.map((c) => (c.id === cid ? { ...c, sessionId: e.sessionId } : c)));
      else patch(cid, mid, (m) => applyAgentEvent(m, e));
    });
  };

  const sendToAgent = async (text: string, intoNew: boolean) => {
    const existing = intoNew ? null : conv;
    const cwd = existing?.cwd ?? (await pickFolder());
    if (!cwd) return; // picker cancelled: keep the draft unsent
    const now = Date.now();
    const user: Message = { id: `u${now}`, role: "user", text };
    const reply: AssistantMessage = { id: `a${now}`, role: "assistant", phase: "thinking", live: true, steps: [], stepStatus: [], reply: [], prompt: text };
    const cid = existing?.id ?? `c${now}`;
    if (existing) setChats((cs) => cs.map((c) => (c.id === cid ? { ...c, messages: [...c.messages, user, reply] } : c)));
    else {
      const title = text.length > 40 ? text.slice(0, 40).trimEnd() + "…" : text;
      setChats((cs) => [{ id: cid, title, group: "Today", agentId: "workspace-reader", preview: text, updated: "now", messages: [user, reply], cwd }, ...cs]);
      setCurrentId(cid);
    }
    runAgent(cid, reply.id, text, cwd, existing?.sessionId);
  };

  const send = (text: string, intoNew = false) => {
    if (localAgentsAvailable()) return void sendToAgent(text, intoNew);
    const now = Date.now();
    const user: Message = { id: `u${now}`, role: "user", text };
    const reply: AssistantMessage = {
      id: `a${now}`, role: "assistant", phase: "thinking", live: true, steps: scriptedTurn.steps, stepStatus: WAIT,
      term: 0, words: 0, open: true, reply: scriptedTurn.reply, approval: { ...scriptedTurn.approval, id: `ap${now}` },
    };
    let cid = currentId;
    if (!conv || intoNew) {
      cid = `c${now}`;
      const title = text.length > 40 ? text.slice(0, 40).trimEnd() + "…" : text;
      setChats((cs) => [{ id: cid!, title, group: "Today", agentId: "atlas", preview: text, updated: "now", messages: [user, reply] }, ...cs]);
      setCurrentId(cid);
    } else {
      setChats((cs) => cs.map((c) => (c.id === cid ? { ...c, messages: [...c.messages, user, reply] } : c)));
    }
    run(cid!, reply.id, false);
  };

  const stop = () => {
    if (!conv || !lastMsg || lastMsg.role !== "assistant") return;
    clear(conv.id);
    cancels.current[conv.id]?.();
    patch(conv.id, lastMsg.id, (m) => (m.words || (m.prompt && m.reply?.length) ? { phase: "stopped" } : { phase: "idle", steps: undefined, live: false }));
  };

  const actionsFor = (m: AssistantMessage): TurnActions => {
    const cid = conv!.id;
    return {
      toggleSteps: () => patch(cid, m.id, (x) => ({ open: !x.open })),
      resume: () => (m.prompt && conv?.cwd ? runAgent(cid, m.id, "Continue where you left off.", conv.cwd, conv.sessionId) : run(cid, m.id, true)),
      retry: () => (m.prompt && conv?.cwd ? runAgent(cid, m.id, m.prompt, conv.cwd, conv.sessionId) : (patch(cid, m.id, { live: true }), run(cid, m.id, true))),
      approve: () => {
        if (m.sending) return;
        patch(cid, m.id, { sending: true });
        later(cid, 800, () => {
          patch(cid, m.id, { phase: "sent", sending: false, undoLeft: 8 });
          for (let i = 1; i <= 8; i++) later(cid, i * 1000, () => patch(cid, m.id, { undoLeft: 8 - i }));
        });
      },
      undo: () => { clear(cid); patch(cid, m.id, { phase: "undone" }); },
    };
  };

  // ---- Navigation ----
  const pick = (id: string) => { setCurrentId(id); setDrawer("none"); setOverlay("none"); };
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
    if (verb === "archived") {
      showToast("Chat archived", () => {
        setChats((cs) => { const next = [...cs]; next.splice(idx, 0, removed); return next; });
        setCurrentId(removed.id);
        showToast("Chat is back in your list");
      });
    } else {
      clear(removed.id);
      showToast("Chat deleted");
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
    <div className="ws" data-drawer={drawer} data-collapsed={collapsed}>
      <div className="ws-panes" style={{ display: "contents" }} aria-hidden={modal || undefined} inert={modal || undefined}>
        <Sidebar
          agent={agent} chats={chats} currentId={currentId} needsYou={needsYou}
          onPick={pick} onNew={newChat} onSearch={() => setOverlay("search")}
          onCollapse={() => { setCollapsed(true); requestAnimationFrame(() => document.querySelector<HTMLElement>(".ws-expand")?.focus()); }}
          onClose={() => setDrawer("none")}
        />
        <ChatPane
          conv={conv} agentName={agent.name} busy={busy} toolsOn={tools.filter((t) => t.on).length} needsCount={pending.length}
          actionsFor={actionsFor} onSend={send} onStop={stop} onOptions={() => setOverlay("menu")}
          onTools={() => { setTab("tools"); setDrawer("activity"); }}
          onExpand={() => setCollapsed(false)} onOpenDrawer={setDrawer} drawer={drawer}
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
          setChats((cs) => cs.map((c) => (c.id === conv.id ? { ...c, title: t } : c)));
          closeOverlay();
          showToast(`Renamed to “${t}”`);
        }} />
      )}
      {overlay === "delete" && conv && <DeleteDialog title={conv.title} onCancel={closeOverlay} onDelete={() => removeCurrent("deleted")} />}
      {overlay === "search" && (
        <SearchDialog chats={chats} onClose={() => setOverlay("none")} onOpenChat={pick}
          onOpenFile={(p) => { setOverlay("none"); setTab("files"); showToast(`Opening ${p}`); }}
          onAsk={(q) => { setOverlay("none"); send(q, true); }} />
      )}
      {toast && <Toast text={toast.text} onUndo={toast.undo} />}
    </div>
  );

}
