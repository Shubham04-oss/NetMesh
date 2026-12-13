// One line above the composer when the Claude plan's usage limit is near or reached.
import { useEffect, useState } from "react";
import { limitHint, type Limit } from "../lib/usage";
import "./LimitHint.css";

export function LimitHint({ limit, agentName, onUseKey }: {
  /** The latest limit event; a later "allowed" one clears the hint. */
  limit: Limit | null;
  agentName: string;
  /** Billing is the Claude plan: offer an API key once the limit is reached. */
  onUseKey?: () => void;
}) {
  // Re-render once the window resets, so the hint goes away on its own.
  const [, tick] = useState(0);
  useEffect(() => {
    if (!limit?.resetsAt) return;
    const t = window.setTimeout(() => tick((n) => n + 1), Math.max(0, limit.resetsAt - Date.now()) + 500);
    return () => clearTimeout(t);
  }, [limit]);
  const text = limit && limitHint(limit, agentName);
  // The live region stays mounted so screen readers announce the line when it appears.
  return (
    <p className="limit-hint" role="status">
      {text}
      {text && limit.status === "rejected" && onUseKey && <> <button type="button" className="limit-hint-link" onClick={onUseKey}>Use an API key</button></>}
    </p>
  );
}
