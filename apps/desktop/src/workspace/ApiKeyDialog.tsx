// Reconnect Claude: the optional Anthropic API key the local agent uses instead of Claude Code's own sign-in.
import { useEffect, useRef, useState } from "react";
import { clearApiKey, loadApiKey, saveApiKey } from "../lib/native/agent";

export function ApiKeyDialog({ agentName, onClose, onDone }: { agentName: string; onClose: () => void; onDone: (text: string) => void }) {
  const [draft, setDraft] = useState("");
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    input.current?.focus();
    loadApiKey().then((k) => setSaved(!!k), (e) => setErr(String(e)));
    return () => back?.focus();
  }, []);
  const run = (op: Promise<void>, text: string) => op.then(() => { onClose(); onDone(text); }, (e) => setErr(String(e)));
  const key = draft.trim();
  return (
    <div className="ov" onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
      <div className="ov-scrim" onClick={onClose} />
      <form className="cm-dlg ov-glass" role="dialog" aria-modal="true" aria-labelledby="ak-t" aria-describedby="ak-d"
        onSubmit={(e) => { e.preventDefault(); if (key) void run(saveApiKey(key), "API key saved. Choose Try again to use it."); }}>
        <h2 id="ak-t">Reconnect Claude</h2>
        <p id="ak-d">{agentName} uses your Claude Code sign-in. To use an Anthropic API key instead, paste it here. It stays in your keychain.</p>
        <label htmlFor="ak-key" className="sr-only">Anthropic API key</label>
        <input id="ak-key" ref={input} className="cm-input" type="password" autoComplete="off" spellCheck={false}
          placeholder={saved ? "Paste a new key to replace yours" : "sk-ant-…"} value={draft} onChange={(e) => setDraft(e.target.value)} />
        {err && <p role="alert" style={{ color: "var(--ox-danger)" }}>{err}</p>}
        <div className="cm-dlg-row">
          {saved && <button type="button" className="ov-btn ov-quiet" onClick={() => void run(clearApiKey(), `API key removed. ${agentName} uses your Claude Code sign-in.`)}>Remove key</button>}
          <button type="button" className="ov-btn ov-quiet" style={{ marginLeft: "auto" }} onClick={onClose}>Cancel</button>
          <button type="submit" className="ov-btn" disabled={!key}>Save</button>
        </div>
      </form>
    </div>
  );
}
