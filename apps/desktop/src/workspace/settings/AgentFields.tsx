// The agent's name and avatar fields, shared by Settings › Agent and onboarding.
import { useEffect, useState } from "react";
import { AVATARS, NAME_MAX, checkAgentName, type Avatar } from "../../lib/settings";

export const ORBS: Record<Avatar, { label: string; sphere: string }> = {
  silver: { label: "Silver", sphere: "var(--ox-sphere)" },
  ember: { label: "Ember", sphere: "radial-gradient(circle at 34% 28%, #ffcfae 0%, #e8a27a 45%, #3a1d10 100%)" },
  violet: { label: "Violet", sphere: "radial-gradient(circle at 34% 28%, #cbc2ff 0%, #9d8fe0 45%, #221a3b 100%)" },
  ice: { label: "Ice", sphere: "radial-gradient(circle at 34% 28%, #c4d9ff 0%, #8fb3ee 45%, #13293a 100%)" },
  rose: { label: "Rose", sphere: "radial-gradient(circle at 34% 28%, #ffc6d6 0%, #e49ab2 45%, #3a1420 100%)" },
};

/** Saves on blur or Return. Left empty, it shows an error and goes back to the saved name; Escape reverts an edit. */
export function NameField({ id, name, onSave }: { id: string; name: string; onSave: (name: string) => void }) {
  const [draft, setDraft] = useState(name);
  const [error, setError] = useState("");
  useEffect(() => setDraft(name), [name]);
  const commit = () => {
    const r = checkAgentName(draft);
    if ("error" in r) { setError(r.error); setDraft(name); return; }
    setDraft(r.name);
    if (r.name !== name) onSave(r.name);
  };
  return (
    <div className="st-field">
      <input id={id} className="st-input" value={draft} maxLength={NAME_MAX} autoComplete="off" spellCheck={false} placeholder="Atlas"
        aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-err` : undefined}
        onChange={(e) => { setDraft(e.target.value); setError(""); }} onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); commit(); }
          // An unsaved edit or a shown error is undone first; the next Escape closes the sheet.
          else if (e.key === "Escape" && (draft !== name || error)) { e.preventDefault(); e.stopPropagation(); setDraft(name); setError(""); }
        }} />
      {error && <p id={`${id}-err`} className="st-error" role="alert">{error}</p>}
    </div>
  );
}

/** Native radios: arrow keys move and pick, with one tab stop for the group. */
export function AvatarPicker({ value, onChange, labelledBy }: { value: Avatar; onChange: (a: Avatar) => void; labelledBy: string }) {
  return (
    <div className="st-orbs" role="radiogroup" aria-labelledby={labelledBy}>
      {AVATARS.map((a) => (
        <label key={a} className="st-orb-pick" title={ORBS[a].label}>
          <input type="radio" className="sr-only" name="oryxa-avatar" value={a} checked={a === value} onChange={() => onChange(a)} aria-label={ORBS[a].label} />
          <span className="st-orb" style={{ background: ORBS[a].sphere }} aria-hidden="true" />
        </label>
      ))}
    </div>
  );
}
