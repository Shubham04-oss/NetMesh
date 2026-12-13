// Suggested next prompts under the last finished reply. Picking one fills the composer; it doesn't send.
import "./FollowUps.css";

export function FollowUps({ items, onPick }: { items: string[]; onPick: (text: string) => void }) {
  return (
    <ul className="fu" aria-label="Suggested follow-ups">
      {items.slice(0, 3).map((s) => (
        <li key={s}>
          <button type="button" className="btn-quiet fu-row" title={s} onClick={() => onPick(s)}><span className="trunc">{s}</span></button>
        </li>
      ))}
    </ul>
  );
}
