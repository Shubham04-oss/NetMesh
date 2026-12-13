// Composer control: which Claude model answers, and how hard it thinks (models from the Claude Code status check).
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { AgentEvent, Effort } from "@netmesh/shared";
import { CheckIcon, ChevronDown } from "./icons";

export type ModelOption = NonNullable<Extract<AgentEvent, { type: "status" }>["models"]>[number];

const EFFORT: Record<Effort, string> = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max" };

/** "Opus 5.5" from "Opus 5.5 · Best for…" or "Use the default model (currently Opus 5.5)"; other models keep their name unless the description names its version. */
export const shortName = (m: ModelOption) => {
  const head = m.description.match(/currently ([^)]+)\)/)?.[1] ?? m.description.split(" · ")[0];
  return ((m.value === "default" || head.startsWith(m.name)) && head) || m.name;
};

/** One row per model: the entry the default stands for folds into the default row. */
export const modelRows = (models: ModelOption[]) => {
  const def = models.find((m) => m.value === "default");
  return models.filter((m) => m === def || !def || shortName(m) !== shortName(def));
};

export function ModelPicker({ models, model, effort, onChange }: {
  models: ModelOption[];
  /** Chosen model value; unset means Claude Code's default (the first option). */
  model?: string;
  /** Chosen effort; unset means the model decides. */
  effort?: Effort;
  onChange: (model: string, effort: Effort | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const current = models.find((m) => m.value === model) ?? models[0];
  const level = effort && current?.efforts?.includes(effort) ? effort : undefined;
  const rows = modelRows(models);
  const selected = current && (rows.includes(current) ? current : rows.find((r) => shortName(r) === shortName(current)));
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
    // On the window, not the panel: WebKit doesn't focus a button on click, so focus may still be outside.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation(); // the workspace would also close a drawer
      setOpen(false);
      trigger.current?.focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);
  if (!current) return null;

  // Switching models keeps the effort when the new model offers that level.
  const pickModel = (m: ModelOption) => onChange(m.value, level && m.efforts?.includes(level) ? level : undefined);
  // ↑/↓ move between rows and typing jumps to a name, as in a Mac list; Return picks (the row is a button).
  const onListKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>(".mp-item")];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      items[Math.min(items.length - 1, Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
    } else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
      const t = typed.current;
      t.text = (e.timeStamp - t.at < 700 ? t.text : "") + e.key.toLowerCase();
      t.at = e.timeStamp;
      items[rows.findIndex((r) => shortName(r).toLowerCase().startsWith(t.text))]?.focus();
    }
  };
  return (
    <div className="mp">
      <button ref={trigger} type="button" className="btn-ghost ws-tools-btn" aria-haspopup="dialog" aria-expanded={open}
        aria-label={`Model: ${shortName(current)}${level ? `, ${EFFORT[level]} effort` : ""}. Change model`} onClick={() => setOpen((o) => !o)}>
        <span>{shortName(current)}</span>{level && <span className="mp-level">{EFFORT[level]}</span>}<ChevronDown size={13} />
      </button>
      {open && (
        <>
          <div className="mp-scrim" aria-hidden="true" onClick={() => setOpen(false)} />
          <div ref={panel} className="mp-panel ov-glass" role="dialog" aria-label="Model and effort">
            <div role="listbox" aria-label="Model" onKeyDown={onListKey}>
              {rows.map((m) => (
                <button key={m.value} type="button" role="option" className="mp-item" title={m.description}
                  aria-selected={m === selected} tabIndex={m === selected ? 0 : -1} onClick={() => pickModel(m)}>
                  <span className="mp-check">{m === selected && <CheckIcon />}</span>
                  <span className="trunc">{shortName(m)}</span>
                  {m.value === "default" && <span className="mp-tag">Default</span>}
                </button>
              ))}
            </div>
            {current.efforts && (
              <>
                <p className="mp-h" id="mp-effort">Effort</p>
                <div className="mp-seg" role="group" aria-labelledby="mp-effort">
                  <button type="button" aria-pressed={!level} onClick={() => onChange(current.value, undefined)}>Auto</button>
                  {current.efforts.map((lv) => (
                    <button key={lv} type="button" aria-pressed={lv === level} onClick={() => onChange(current.value, lv)}>{EFFORT[lv]}</button>
                  ))}
                </div>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
