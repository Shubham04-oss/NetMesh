// The draggable dividers between the sidebar, the chat and the activity panel.
import { useRef } from "react";

export type Pane = { min: number; max: number; initial: number };
/** Pane widths in CSS px. The defaults match --nav-size and --aside-size in Workspace.css. */
export const PANES = {
  nav: { min: 200, max: 400, initial: 264 },
  aside: { min: 260, max: 480, initial: 320 },
} satisfies Record<string, Pane>;

const clamp = (w: number, p: Pane) => Math.round(Math.min(p.max, Math.max(p.min, w)));
/** A saved width kept within the pane's limits, or the default when it is missing or damaged. */
export const paneWidth = (saved: unknown, p: Pane) => (typeof saved === "number" && Number.isFinite(saved) ? clamp(saved, p) : p.initial);

/** The width after a key on a divider, or null for other keys. Arrows move the divider 10px; Home and End go to the limits. */
export function keyWidth(key: string, width: number, p: Pane, side: "left" | "right"): number | null {
  const step = key === "ArrowRight" ? 10 : key === "ArrowLeft" ? -10 : 0;
  if (step) return clamp(width + (side === "left" ? step : -step), p);
  return key === "Home" ? p.min : key === "End" ? p.max : null;
}

/**
 * A pane's divider: drag it, move it with the arrow keys, or double-click it for the default width.
 * `side` is the side of the divider the pane is on. `onResize` runs live while dragging, then with `done` once it ends.
 */
export function Splitter({ name, label, controls, side, width, pane, onResize }: {
  name: string; label: string; controls: string; side: "left" | "right"; width: number; pane: Pane;
  onResize: (width: number, done: boolean) => void;
}) {
  const drag = useRef<{ x: number; from: number; to: number } | null>(null);
  // Pointer up, or a lost capture (a cancelled drag): the width where it stopped is saved.
  const finish = () => {
    if (!drag.current) return;
    onResize(drag.current.to, true);
    drag.current = null;
    delete document.documentElement.dataset.resizing;
  };
  return (
    <div role="separator" aria-orientation="vertical" aria-label={label} aria-controls={controls} tabIndex={0}
      aria-valuenow={width} aria-valuemin={pane.min} aria-valuemax={pane.max} className={`ws-split ws-split-${name}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, from: width, to: width };
        document.documentElement.dataset.resizing = ""; // keeps the resize cursor, and stops text selection, off the divider
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const dx = e.clientX - drag.current.x;
        drag.current.to = clamp(drag.current.from + (side === "left" ? dx : -dx), pane);
        onResize(drag.current.to, false);
      }}
      onPointerUp={finish}
      onLostPointerCapture={finish}
      onDoubleClick={() => onResize(pane.initial, true)}
      onKeyDown={(e) => {
        const w = keyWidth(e.key, width, pane, side);
        if (w === null) return;
        e.preventDefault();
        onResize(w, true);
      }} />
  );
}
