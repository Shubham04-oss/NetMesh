// ⌘K search over chats and files (Search.dc.html).
import { useEffect, useRef, useState } from "react";
import type { Conversation } from "./mock";
import { BubbleIcon, ClearIcon, DocIcon, SearchThin } from "./icons";

type Row = { kind: "chat" | "file" | "ask"; id: string; title: string; sub: string; meta: string };
const SCOPES = ["all", "chats", "files"] as const;
type Scope = (typeof SCOPES)[number];

export function SearchDialog({ chats, files, agentName, onOpenChat, onOpenFile, onAsk, onClose }: {
  chats: Conversation[];
  /** Files the agent read: absolute path, path shown, and the chat it was read in. */
  files: { path: string; label: string; chat: string }[];
  agentName: string;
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

  const needle = q.trim().toLowerCase();
  const hit = (t: string, sub: string) => !needle || t.toLowerCase().includes(needle) || sub.toLowerCase().includes(needle);
  const chatRows: Row[] = scope === "files" ? [] : chats.filter((c) => hit(c.title, c.preview)).slice(0, needle ? 6 : 5)
    .map((c) => ({ kind: "chat", id: c.id, title: c.title, sub: c.preview, meta: c.updated }));
  const fileRows: Row[] = scope === "chats" || (!needle && scope === "all") ? [] : files.filter((f) => hit(f.label, f.chat))
    .map((f) => ({ kind: "file", id: f.path, title: f.label, sub: f.chat, meta: "" }));
  const flat: Row[] = [...chatRows, ...fileRows, ...(needle ? [{ kind: "ask", id: "ask", title: q.trim(), sub: "", meta: "" } as Row] : [])];
  const act = Math.min(active, Math.max(0, flat.length - 1));
  const none = !!needle && !chatRows.length && !fileRows.length;

  // Where the highlight sits: 4px list padding, 32px per group header, 52px per row, 44px for the empty note.
  let y = 4;
  const tops: number[] = [];
  const place = (rows: Row[]) => { if (rows.length) y += 32; rows.forEach(() => { tops.push(y); y += 52; }); };
  place(chatRows);
  place(fileRows);
  if (none) y += 44;
  tops.push(y);

  const open = (r: Row) => (r.kind === "chat" ? onOpenChat(r.id) : r.kind === "file" ? onOpenFile(r.id) : onAsk(r.title));
  const cut = (t: string) => {
    const i = needle ? t.toLowerCase().indexOf(needle) : -1;
    return i < 0 ? [t, "", ""] : [t.slice(0, i), t.slice(i, i + needle.length), t.slice(i + needle.length)];
  };
  const option = (r: Row, i: number) => {
    const [a, m, b] = cut(r.title);
    return (
      <div key={r.id} id={`sp-${i}`} className="sp-opt" role="option" aria-selected={i === act} onClick={() => open(r)}
        onMouseMove={() => i !== act && setActive(i)} style={{ animationDelay: `${Math.min(i, 6) * 20}ms` }}>
        <span className="sp-ic">{r.kind === "chat" ? <BubbleIcon /> : <DocIcon />}</span>
        <span className="sp-t"><span>{a}{m && <mark>{m}</mark>}{b}</span><span>{r.sub}</span></span>
        <span className="sp-meta">{r.meta}</span>
      </div>
    );
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return q ? (setQ(""), setActive(0)) : onClose(); }
    if (e.key === "Tab" && e.target === input.current) {
      e.preventDefault();
      setScope(SCOPES[(SCOPES.indexOf(scope) + (e.shiftKey ? 2 : 1)) % 3]);
      return setActive(0);
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (flat.length) setActive((act + (e.key === "ArrowDown" ? 1 : -1) + flat.length) % flat.length);
      return;
    }
    if (e.key === "Enter" && flat[act]) { e.preventDefault(); open(flat[act]); }
  };

  let i = 0;
  return (
    <div className="ov" onKeyDown={onKey}>
      <div className="ov-scrim" onClick={onClose} />
      <div className="sp ov-glass" role="dialog" aria-modal="true" aria-label="Search chats and files">
        <div className="sp-in">
          <SearchThin />
          <input ref={input} type="text" role="combobox" aria-expanded="true" aria-controls="sp-list" aria-autocomplete="list"
            aria-activedescendant={flat.length ? `sp-${act}` : undefined} placeholder="Search chats and files" value={q}
            onChange={(e) => { setQ(e.target.value); setActive(0); }} autoComplete="off" spellCheck={false} aria-label="Search chats and files" />
          <button type="button" className="sp-clear" data-on={!!q} aria-label="Clear search" tabIndex={q ? 0 : -1}
            onClick={() => { setQ(""); setActive(0); input.current?.focus(); }}><ClearIcon /></button>
          <span className="ov-kbd" aria-hidden="true">esc</span>
        </div>
        <div className="sp-seg" role="tablist" aria-label="Search in">
          <i className="sp-slab" aria-hidden="true" style={{ transform: `translateX(${SCOPES.indexOf(scope) * 76}px)` }} />
          {SCOPES.map((s) => (
            <button key={s} type="button" role="tab" aria-selected={scope === s} tabIndex={scope === s ? 0 : -1}
              onClick={() => { setScope(s); setActive(0); }}>{s[0].toUpperCase() + s.slice(1)}</button>
          ))}
        </div>
        <div className="sp-list" id="sp-list" role="listbox" aria-label="Results">
          <i className="sp-hl" aria-hidden="true" style={{ transform: `translateY(${tops[act] ?? 4}px)`, opacity: flat.length ? 1 : 0 }} />
          {chatRows.length > 0 && (
            <div role="group" aria-label={needle ? "Chats" : "Recent"}>
              <div className="sp-h" aria-hidden="true">{needle ? "Chats" : "Recent"}</div>
              {chatRows.map((r) => option(r, i++))}
            </div>
          )}
          {fileRows.length > 0 && (
            <div role="group" aria-label="Files">
              <div className="sp-h" aria-hidden="true">Files</div>
              {fileRows.map((r) => option(r, i++))}
            </div>
          )}
          {none && (
            <p className="sp-none" role="status">
              Nothing in {{ all: "your chats or files", chats: "your chats", files: "your files" }[scope]} matches “{q.trim()}”.
            </p>
          )}
          {needle && (
            <div className="sp-opt" role="option" id={`sp-${flat.length - 1}`} aria-selected={act === flat.length - 1}
              onClick={() => onAsk(q.trim())} onMouseMove={() => act !== flat.length - 1 && setActive(flat.length - 1)}>
              <span className="sp-ic"><span className="sphere" aria-hidden="true" /></span>
              <span className="sp-t"><span>Ask {agentName}: “{q.trim()}”</span><span>Starts a new chat with this</span></span>
              <span className="sp-meta">↵</span>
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
