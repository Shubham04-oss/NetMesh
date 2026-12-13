// Right pane: activity, tools and files (Main.dc.html <aside>).
import { useEffect, useState } from "react";
import type { Access } from "@netmesh/shared";
import { ago, elapsed, type nowRun, type readFiles, type recentSteps } from "./activity";
import { CloseIcon, RowIcon } from "./icons";

export type PanelTab = "activity" | "tools" | "files";
const TABS: [PanelTab, string][] = [["activity", "Activity"], ["tools", "Tools"], ["files", "Files"]];

/** The local agent's tools: AGENT_TOOLS in packages/local-agents, plus CHANGE_TOOLS with "ask" access. Fixed, so no toggles. */
const READ_TOOLS = [
  { id: "Read", name: "Read files", note: "Opens files in your folder", icon: "file" },
  { id: "Glob", name: "Find files", note: "Finds files by name", icon: "search" },
  { id: "Grep", name: "Search inside files", note: "Finds text in your files", icon: "search" },
] as const;
const CHANGE_TOOLS = [
  { id: "Edit", name: "Edit files", note: "Changes files in your folder once you approve", icon: "file" },
  { id: "Write", name: "Create files", note: "Writes files in your folder once you approve", icon: "file" },
  { id: "Bash", name: "Run commands", note: "Runs in a sandbox once you approve", icon: "term" },
] as const;
export const toolsFor = (access: Access) => (access === "ask" ? [...READ_TOOLS, ...CHANGE_TOOLS] : READ_TOOLS);

// Paths differ at the end, so truncate in the middle and keep the full path in the title.
const mid = (p: string) => (p.length > 30 ? p.slice(0, 15) + "…" + p.slice(-13) : p);

/** The current time, updated every `ms`. */
function useNow(ms: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function ActivityPanel({ tab, onTab, agentName, access, run, recent, files, onOpenFile, onClose }: {
  tab: PanelTab;
  onTab: (t: PanelTab) => void;
  agentName: string;
  access: Access;
  run: ReturnType<typeof nowRun>;
  recent: ReturnType<typeof recentSteps>;
  files: ReturnType<typeof readFiles>;
  onOpenFile: (path: string) => void;
  onClose: () => void;
}) {
  const now = useNow(run ? 1000 : 30000);
  const idx = TABS.findIndex(([id]) => id === tab);
  const onTabKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const next = TABS[(idx + (e.key === "ArrowRight" ? 1 : 2)) % 3][0];
    onTab(next);
    (e.currentTarget.querySelector(`#tab-${next}`) as HTMLElement | null)?.focus();
  };
  const empty = (text: string) => (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6, padding: "8px 6px" }}>
      <p style={{ margin: 0, fontSize: 13.5, fontWeight: 600 }}>Nothing here yet</p>
      <p style={{ margin: 0, fontSize: 12.5, color: "var(--ox-ink-muted)" }}>{text}</p>
    </div>
  );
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
        {tab === "activity" && (!run && !recent.length ? empty(`What ${agentName} does shows up here.`) : (
          <div className="ws-panel">
            {run && (
              <section aria-label="Now" className="card ws-now">
                <div className="ws-now-head"><b className="trunc">{run.chat}</b><span>{elapsed(now - run.started)}</span></div>
                <p className="ws-now-step">
                  {run.needs ? <span style={{ color: "var(--ox-needs)" }}>{run.step}</span> : <span className="shimmer" data-text={run.step}>{run.step}</span>}
                </p>
              </section>
            )}

            {recent.length > 0 && (
              <section aria-label="Recent activity" className="ws-sec">
                <h2>Recently</h2>
                {recent.map((a) => (
                  <div key={a.id} className="ws-item">
                    <span aria-hidden="true" className="ws-item-icon"><RowIcon name="file" /></span>
                    <span className="ws-item-text"><span>{a.title}</span><span>{a.meta}</span></span>
                    <span className="ws-item-time">{ago(a.at, now)}</span>
                  </div>
                ))}
              </section>
            )}
          </div>
        ))}

        {tab === "tools" && (
          <section aria-label="Tools" className="ws-panel ws-sec">
            <h2>Built in</h2>
            {toolsFor(access).map((t) => (
              <div key={t.id} className="ws-item tall">
                <span aria-hidden="true" className="ws-item-icon"><RowIcon name={t.icon} /></span>
                <span className="ws-item-text"><span>{t.name}</span><span>{t.note}</span></span>
              </div>
            ))}
            <p className="ws-note">{access === "ask"
              ? `${agentName} asks before each change or command. Commands can only change files in your folder and can’t go online.`
              : `${agentName} only reads. It can’t change, move or delete your files.`}</p>
          </section>
        )}

        {tab === "files" && (!files.length ? empty(`Files ${agentName} reads show up here.`) : (
          <section aria-label={`Files ${agentName} read`} className="ws-panel ws-sec" style={{ gap: 4 }}>
            <h2>Files {agentName} read</h2>
            {files.map((f) => (
              <button key={f.path} type="button" className="row ws-item" title={f.path} onClick={() => onOpenFile(f.path)}>
                <span aria-hidden="true" className="ws-item-icon"><RowIcon name="file" /></span>
                <span className="ws-item-text"><span style={{ whiteSpace: "nowrap" }}>{mid(f.label)}</span><span>{f.chat} · {ago(f.at, now)}</span></span>
              </button>
            ))}
          </section>
        ))}
      </div>
    </aside>
  );
}
