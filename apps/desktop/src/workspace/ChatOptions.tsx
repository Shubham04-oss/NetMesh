// Chat options (ChatOptions.dc.html): menu, inline rename, hold-to-delete dialog.
import { useEffect, useRef, useState } from "react";
import { ArchiveIcon, PencilIcon, TrashIcon } from "./icons";
import { MOD } from "../lib/commands";

const KEYS = ["rename", "archive", "delete"] as const;
type Key = (typeof KEYS)[number];

export function ChatMenu({ title, onPick, onClose }: { title: string; onPick: (k: Key) => void; onClose: () => void }) {
  const [hi, setHi] = useState(0);
  const [closing, setClosing] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus(); }, []);
  // The menu shrinks back toward ⋯ before it goes (150ms), then the chosen action runs.
  const close = (then?: () => void) => { setClosing(true); setTimeout(() => (then ? then() : onClose()), 150); };
  const act = (k: Key) => close(() => onPick(k));
  const move = (i: number) => { setHi(i); ref.current?.querySelectorAll<HTMLElement>("[role=menuitem]")[i]?.focus(); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); return close(); }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); return move((hi + (e.key === "ArrowDown" ? 1 : 2)) % 3); }
    if (e.key === "Tab") { e.preventDefault(); return close(); }
    const k = ({ r: "rename", e: "archive", Backspace: "delete", Delete: "delete" } as Record<string, Key>)[e.key];
    if (k) { e.preventDefault(); act(k); }
  };
  const item = (k: Key, i: number, icon: React.ReactNode, label: string, kbd: string, danger?: boolean) => (
    <button type="button" role="menuitem" className="cm-item" data-danger={danger ? "" : undefined} tabIndex={hi === i ? 0 : -1}
      onClick={() => act(k)} onMouseMove={() => hi !== i && setHi(i)} onFocus={() => hi !== i && setHi(i)}>
      {icon}{label}<kbd aria-hidden="true">{kbd}</kbd>
    </button>
  );
  return (
    <div className="ov" onKeyDown={onKey}>
      <div style={{ position: "absolute", inset: 0 }} onClick={() => close()} />
      <div ref={ref} className="cm-menu ov-glass" role="menu" aria-label={`Chat options for ${title}`} data-closing={closing}>
        <i className="cm-hl" aria-hidden="true" data-danger={hi === 2} style={{ transform: `translateY(${hi * 38 + (hi === 2 ? 13 : 0)}px)` }} />
        {item("rename", 0, <PencilIcon />, "Rename", "R")}
        {item("archive", 1, <ArchiveIcon />, "Archive", "E")}
        <div className="cm-sep" role="separator" />
        {item("delete", 2, <TrashIcon />, "Delete chat", "⌫", true)}
      </div>
    </div>
  );
}

/** The account row's menu: ChatMenu's look, opening upward from the bottom of the sidebar. */
export function AccountMenu({ onSignOut, onSettings, onClose }: { onSignOut: () => void; onSettings: () => void; onClose: () => void }) {
  const [closing, setClosing] = useState(false);
  const [hi, setHi] = useState(0);
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  const close = (then = onClose) => { setClosing(true); setTimeout(then, 150); };
  return (
    // Above the narrow layout's chats drawer (z-index 40), which this menu opens from.
    <div className="ov" style={{ zIndex: 41 }} onKeyDown={(e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { // two items: either arrow moves to the other one
        e.preventDefault();
        const items = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=menuitem]")];
        items[(items.indexOf(document.activeElement as HTMLElement) + 1) % items.length]?.focus();
        return;
      }
      if (e.key !== "Escape" && e.key !== "Tab") return;
      e.preventDefault();
      e.stopPropagation(); // Escape would also close the drawer and lose the focus target
      close();
    }}>
      <div style={{ position: "absolute", inset: 0 }} onClick={() => close()} />
      <div className="cm-menu ov-glass" role="menu" aria-label="Account" data-closing={closing}
        style={{ top: "auto", right: "auto", bottom: 72, left: 16, transformOrigin: "bottom left" }}>
        <i className="cm-hl" aria-hidden="true" style={{ transform: `translateY(${hi * 38}px)` }} />
        <button ref={ref} type="button" role="menuitem" className="cm-item" onClick={() => close(onSettings)}
          onFocus={() => setHi(0)} onMouseMove={() => hi !== 0 && setHi(0)}>Settings…<kbd aria-hidden="true">{MOD},</kbd></button>
        <button type="button" role="menuitem" className="cm-item" onClick={() => close(onSignOut)}
          onFocus={() => setHi(1)} onMouseMove={() => hi !== 1 && setHi(1)}>Sign out</button>
      </div>
    </div>
  );
}

export function RenameBar({ title, onSave, onCancel }: { title: string; onSave: (t: string) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(title);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.select(); }, []);
  const save = () => { const t = draft.trim(); if (!t || t === title) onCancel(); else onSave(t); };
  return (
    <div className="ov" onKeyDown={(e) => {
      if (e.key === "Enter") { e.preventDefault(); save(); }
      if (e.key === "Escape") { e.preventDefault(); onCancel(); }
    }}>
      <div style={{ position: "absolute", inset: 0 }} onClick={save} />
      <div className="cm-rename ov-glass">
        <label htmlFor="cm-name" className="sr-only">Chat name</label>
        <input id="cm-name" ref={ref} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={80} autoComplete="off" />
        <button type="button" className="ov-btn" onClick={save} style={{ height: 34, borderRadius: 10 }}>Save</button>
      </div>
    </div>
  );
}

/** Hold for 900ms to delete; a plain press (keyboard, screen reader) arms it and a second press within 3s deletes. */
export function DeleteDialog({ title, remembers, onDelete, onCancel }: { title: string; remembers: boolean; onDelete: () => void; onCancel: () => void }) {
  const [holding, setHolding] = useState(false);
  const [armed, setArmed] = useState(false);
  const t = useRef({ hold: 0, arm: 0, pressAt: 0, kbAt: 0, held: false });
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancelRef.current?.focus();
    const r = t.current;
    return () => { clearTimeout(r.hold); clearTimeout(r.arm); };
  }, []);
  const start = () => {
    if (holding) return;
    setHolding(true);
    t.current.held = false;
    t.current.pressAt = Date.now();
    t.current.hold = window.setTimeout(() => { t.current.held = true; onDelete(); }, 900);
  };
  const end = () => { clearTimeout(t.current.hold); setHolding(false); };
  const press = () => {
    if (armed) { clearTimeout(t.current.arm); return onDelete(); }
    setArmed(true);
    clearTimeout(t.current.arm);
    t.current.arm = window.setTimeout(() => setArmed(false), 3000);
  };
  const short = () => Date.now() - t.current.pressAt < 400;
  return (
    <div className="ov" onKeyDown={(e) => {
      if (e.key === "Escape") { e.preventDefault(); onCancel(); }
      if (e.key === "Tab") { // keep focus inside the dialog
        const els = [...e.currentTarget.querySelectorAll<HTMLElement>("button")];
        const i = els.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        els[(i + (e.shiftKey ? els.length - 1 : 1)) % els.length]?.focus();
      }
    }}>
      <div className="ov-scrim" onClick={onCancel} />
      <div className="cm-dlg ov-glass" role="alertdialog" aria-modal="true" aria-labelledby="cm-dt" aria-describedby="cm-dd">
        <h2 id="cm-dt">Delete “{title}”?</h2>
        <p id="cm-dd">The chat and its history go for good.{remembers && " Anything Atlas remembered from it stays in Memory."}</p>
        <div className="cm-dlg-row">
          <span className="cm-hint" aria-live="polite">{holding ? "Keep holding" : armed ? "Press again to confirm" : "Hold, or press twice"}</span>
          <button ref={cancelRef} type="button" className="ov-btn ov-quiet" onClick={onCancel} style={{ marginLeft: "auto" }}>Cancel</button>
          <button type="button" className="cm-hold" data-holding={holding} data-armed={armed}
            aria-label={armed ? "Press again to delete the chat" : "Hold to delete the chat"}
            onPointerDown={(e) => { e.preventDefault(); start(); }} onPointerUp={end} onPointerLeave={end}
            onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) { e.preventDefault(); t.current.kbAt = Date.now(); start(); } }}
            onKeyUp={(e) => { if (e.key === "Enter" || e.key === " ") { const s = short(); end(); if (s && !t.current.held) press(); } }}
            onClick={(e) => {
              // A click with no pointer behind it (a screen reader) arms the second press.
              if (e.detail === 0) { if (Date.now() - t.current.kbAt < 1000) return; return press(); }
              if (short() && !t.current.held) press();
            }}>
            <i aria-hidden="true" />
            <span aria-hidden="true"><span>Hold to delete</span><span>Press again to delete</span></span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function Toast({ text, onUndo }: { text: string; onUndo?: () => void }) {
  return (
    <div className="ov-toast" role="status">
      <span style={{ flex: 1 }}>{text}</span>
      {onUndo && <><button type="button" className="ov-btn ov-text" onClick={onUndo}>Undo</button><i className="ov-drain" aria-hidden="true" /></>}
    </div>
  );
}
