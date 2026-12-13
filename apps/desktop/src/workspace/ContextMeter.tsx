// How full the local agent's context window is: a 16px ring left of Send.
import "./ContextMeter.css";

export function ContextMeter({ used, max }: { used: number; max: number }) {
  const pct = Math.min(100, Math.max(0, Math.round((used / max) * 100)));
  const high = pct >= 80;
  const label = `Context ${pct}% full${high ? ". Older messages get summarized soon." : ""}`;
  return (
    <span className="ctx-meter" role="img" aria-label={label} title={label} data-high={high || undefined}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="6" pathLength={100} className="ctx-track" />
        <circle cx="8" cy="8" r="6" pathLength={100} strokeDasharray={`${pct} 100`} transform="rotate(-90 8 8)" />
      </svg>
    </span>
  );
}
