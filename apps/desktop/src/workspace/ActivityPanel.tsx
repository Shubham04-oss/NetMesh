// Right pane: activity, tools and files (Main.dc.html <aside>).
import type { Approval, Tool } from "./mock";
import { activity, apps, files, sandboxRun } from "./mock";
import { CloseIcon, DriveColor, GmailColor, RowIcon, SlackColor } from "./icons";

export type PanelTab = "activity" | "tools" | "files";
const TABS: [PanelTab, string][] = [["activity", "Activity"], ["tools", "Tools"], ["files", "Files"]];
const APP_ICON = { gmail: <GmailColor />, drive: <DriveColor />, slack: <SlackColor /> };

// Paths differ at the end, so truncate in the middle and keep the full path in the title.
const mid = (p: string) => (p.length > 30 ? p.slice(0, 15) + "…" + p.slice(-13) : p);

export function ActivityPanel({ tab, onTab, tools, onToggleTool, pending, empty, onShowApproval, onClose }: {
  tab: PanelTab;
  onTab: (t: PanelTab) => void;
  tools: Tool[];
  onToggleTool: (id: string) => void;
  pending: Approval[];
  empty: boolean;
  onShowApproval: (a: Approval) => void;
  onClose: () => void;
}) {
  const idx = TABS.findIndex(([id]) => id === tab);
  const onTabKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const next = TABS[(idx + (e.key === "ArrowRight" ? 1 : 2)) % 3][0];
    onTab(next);
    (e.currentTarget.querySelector(`#tab-${next}`) as HTMLElement | null)?.focus();
  };
  return (
    <aside aria-label="Activity and tools" id="ws-activity" className="ws-aside">
      <div className="ws-drag" data-tauri-drag-region />
      <button type="button" className="btn-quiet ws-close" aria-label="Close activity" onClick={onClose}><CloseIcon /></button>
      <div role="tablist" aria-label="Panel view" className="seg" onKeyDown={onTabKey}>
        <span aria-hidden="true" className="seg-pill" style={{ transform: `translateX(${idx * 100}%)` }} />
        {TABS.map(([id, label]) => (
          <button key={id} id={`tab-${id}`} type="button" role="tab" aria-selected={tab === id} aria-controls="ws-panel"
            tabIndex={tab === id ? 0 : -1} onClick={() => onTab(id)}>{label}</button>
        ))}
      </div>

      <div id="ws-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === "activity" && (empty ? (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6, padding: "8px 6px" }}>
            <p style={{ margin: 0, fontSize: 13.5, fontWeight: 600 }}>Nothing here yet</p>
            <p style={{ margin: 0, fontSize: 12.5, color: "var(--ox-ink-muted)" }}>What Atlas does shows up here, along with anything that needs you.</p>
            <button type="button" className="btn-ghost pill-md" style={{ marginTop: 10, fontSize: 13 }} onClick={() => onTab("tools")}>Connect an app</button>
          </div>
        ) : (
          <div className="ws-panel">
            <section aria-label="Now" className="card ws-now">
              <div className="ws-now-head"><b>{sandboxRun.title}</b><span>{sandboxRun.elapsed}</span></div>
              <pre><span style={{ color: "var(--ox-ink-faint)" }}>$</span> {sandboxRun.command}{"\n"}{sandboxRun.output.join("\n")}</pre>
              <div role="progressbar" aria-label="Sandbox task progress" aria-valuenow={sandboxRun.progress} aria-valuemin={0} aria-valuemax={100} className="ws-progress">
                <span style={{ width: `${sandboxRun.progress}%` }} />
              </div>
            </section>

            {pending.length > 0 && (
              <section aria-label="Needs you" className="ws-needs">
                <h2>Needs you<span>{pending.length}</span></h2>
                {pending.map((a) => (
                  <div key={a.id} className="card ws-needs-card">
                    <span><b>{a.needsTitle}</b><span>{a.needsMeta}</span></span>
                    <button type="button" className="btn-ghost pill-md" style={{ fontSize: 13 }} onClick={() => onShowApproval(a)}>Show in chat</button>
                  </div>
                ))}
              </section>
            )}

            <section aria-label="Recent activity" className="ws-sec">
              <h2>Recently</h2>
              {activity.map((a) => (
                <div key={a.title} className="ws-item">
                  <span aria-hidden="true" className="ws-item-icon"><RowIcon name={a.icon} /></span>
                  <span className="ws-item-text"><span>{a.title}</span><span>{a.meta}</span></span>
                  <span className="ws-item-time">{a.time}</span>
                </div>
              ))}
            </section>
          </div>
        ))}

        {tab === "tools" && (
          <div className="ws-panel">
            <section aria-label="Built-in tools" className="ws-sec">
              <h2>Built in</h2>
              {tools.map((t) => (
                <div key={t.id} className="ws-item tall">
                  <span aria-hidden="true" className="ws-item-icon"><RowIcon name={t.icon} /></span>
                  <span className="ws-item-text"><span>{t.name}</span><span>{t.note}</span></span>
                  <button type="button" role="switch" aria-checked={t.on} aria-label={t.name} className="switch" onClick={() => onToggleTool(t.id)}><span /></button>
                </div>
              ))}
            </section>
            <section aria-label="Apps" className="ws-sec">
              <h2>Apps</h2>
              {apps.map((a) => (
                <div key={a.id} className="ws-item">
                  <span aria-hidden="true" className="ws-item-icon">{APP_ICON[a.id]}</span>
                  <span style={{ flex: 1, fontSize: 13.5 }}>{a.name}</span>
                  {a.connected
                    ? <span className="ws-item-status">Connected</span>
                    : <button type="button" className="btn-ghost pill-sm">Connect</button>}
                </div>
              ))}
            </section>
          </div>
        )}

        {tab === "files" && (
          <section aria-label="Atlas’s files" className="ws-panel ws-sec" style={{ gap: 4 }}>
            <h2>Atlas’s home</h2>
            {files.map((f) => (
              <button key={f.path} type="button" className="row ws-item">
                <span aria-hidden="true" className="ws-item-icon"><RowIcon name="file" /></span>
                <span className="ws-item-text"><span title={f.path} style={{ whiteSpace: "nowrap" }}>{mid(f.path)}</span><span>{f.meta}</span></span>
              </button>
            ))}
          </section>
        )}
      </div>
    </aside>
  );
}
