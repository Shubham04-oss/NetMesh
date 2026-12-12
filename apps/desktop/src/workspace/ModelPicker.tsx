// Composer control: which Claude model answers, and how hard it thinks (models from the Claude Code status check).
import { useEffect, useRef, useState } from "react";
import type { AgentEvent, Effort } from "@netmesh/shared";
import { CheckIcon, ChevronDown } from "./icons";

export type ModelOption = NonNullable<Extract<AgentEvent, { type: "status" }>["models"]>[number];

const EFFORT: Record<Effort, string> = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max" };

/** "Default (recommended)" is labelled with the model it stands for ("Opus 5.5 · Best for…"). */
const shortName = (m: ModelOption) => (m.value === "default" && m.description.split(" · ")[0]) || m.name;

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
  const current = models.find((m) => m.value === model) ?? models[0];
  const level = effort && current?.efforts?.includes(effort) ? effort : undefined;
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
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
            <p className="mp-h" id="mp-models">Model</p>
            <div role="group" aria-labelledby="mp-models">
              {models.map((m) => (
                <button key={m.value} type="button" className="mp-item" aria-pressed={m === current} onClick={() => pickModel(m)}>
                  <span><b>{m.name}</b><span>{m.description}</span></span>
                  {m === current && <CheckIcon />}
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
