// Settings: a sheet over the workspace with Agent, Claude and Account tabs. Changes save as they're made.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import "./Settings.css";
import { CloseIcon } from "../icons";

export const SETTINGS_TABS = [
  { id: "agent", label: "Agent" },
  { id: "claude", label: "Claude" },
  { id: "account", label: "Account" },
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number]["id"];

/** Matches Settings.css: below this width the sheet fills the window and the tabs sit in a row on top. */
const NARROW = "(max-width: 860px)";
const subscribe = (cb: () => void) => { const q = matchMedia(NARROW); q.addEventListener("change", cb); return () => q.removeEventListener("change", cb); };

export function Settings({ tab, onTab, onClose, panels }: {
  tab: SettingsTab;
  onTab: (t: SettingsTab) => void;
  /** Called after the closing fade; the opener puts focus back. */
  onClose: () => void;
  panels: Record<SettingsTab, ReactNode>;
}) {
  const [closing, setClosing] = useState(false);
  const narrow = useSyncExternalStore(subscribe, () => matchMedia(NARROW).matches);
  const tabs = useRef<HTMLDivElement>(null);
  const focusTab = (t: SettingsTab) => tabs.current?.querySelector<HTMLElement>(`#st-tab-${t}`)?.focus();
  useEffect(() => focusTab(tab), []); // on open only
  const close = () => { if (!closing) { setClosing(true); window.setTimeout(onClose, 150); } };

  const onKey = (e: React.KeyboardEvent) => {
    const mod = e.metaKey || e.ctrlKey;
    if (e.key === "Escape" || (mod && e.key.toLowerCase() === "w")) { e.preventDefault(); e.stopPropagation(); close(); return; }
    const n = mod ? Number(e.key) : 0;
    if (n >= 1 && n <= SETTINGS_TABS.length) { e.preventDefault(); onTab(SETTINGS_TABS[n - 1].id); focusTab(SETTINGS_TABS[n - 1].id); }
  };
  // Automatic activation: arrows pick the tab and move focus with it.
  const onTabKey = (e: React.KeyboardEvent) => {
    const back = narrow ? "ArrowLeft" : "ArrowUp", next = narrow ? "ArrowRight" : "ArrowDown";
    const i = SETTINGS_TABS.findIndex((t) => t.id === tab);
    const to = e.key === back ? i - 1 : e.key === next ? i + 1 : e.key === "Home" ? 0 : e.key === "End" ? SETTINGS_TABS.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    const t = SETTINGS_TABS[(to + SETTINGS_TABS.length) % SETTINGS_TABS.length].id;
    onTab(t);
    focusTab(t);
  };

  return (
    <div className="st-ov" data-closing={closing || undefined} onKeyDown={onKey}>
      <div className="st-backdrop" aria-hidden="true" onClick={close} />
      <div className="st-sheet" role="dialog" aria-modal="true" aria-labelledby="st-title">
        <div className="st-side">
          <h2 id="st-title" className="st-title">Settings</h2>
          <div ref={tabs} className="st-tabs" role="tablist" aria-orientation={narrow ? "horizontal" : "vertical"} onKeyDown={onTabKey}>
            {SETTINGS_TABS.map((t) => (
              <button key={t.id} id={`st-tab-${t.id}`} type="button" role="tab" className="st-tab" aria-selected={t.id === tab}
                aria-controls="st-panel" tabIndex={t.id === tab ? 0 : -1} onClick={() => onTab(t.id)}>{t.label}</button>
            ))}
          </div>
        </div>
        <section id="st-panel" className="st-panel" role="tabpanel" aria-labelledby={`st-tab-${tab}`}>
          <h3 className="st-heading">{SETTINGS_TABS.find((t) => t.id === tab)!.label}</h3>
          {panels[tab]}
        </section>
        <button type="button" className="st-close" aria-label="Close settings" onClick={close}><CloseIcon /></button>
      </div>
    </div>
  );
}
