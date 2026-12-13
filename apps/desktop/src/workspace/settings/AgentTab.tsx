// Settings › Agent: name, avatar, default folder, default model, and what the agent can do. Every change saves at once.
import { useEffect, useRef, useState } from "react";
import type { Access, Effort } from "@netmesh/shared";
import { accessOf, agentNameOf, avatarOf, folderName, truncateMiddle, type Settings } from "../../lib/settings";
import { ModelPicker, type ModelOption } from "../ModelPicker";
import { AvatarPicker, NameField } from "./AgentFields";

type Row = "name" | "avatar" | "folder" | "model" | "access";

const ACCESS: [Access, string, string][] = [
  ["read", "Read only", "Reads files in the folder you choose. It can’t change them, run commands or go online."],
  ["ask", "Ask before changes", "Also edits files and runs commands in the folder, each once you approve it. Commands can’t go online."],
];

export function AgentTab({ settings, onChange, models, onChooseFolder }: {
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  /** Claude Code's models; empty until it is set up. */
  models: ModelOption[];
  /** Opens the folder picker and saves the choice; unset outside the desktop app. */
  onChooseFolder?: () => Promise<string | null>;
}) {
  // A muted "Saved" beside the row's label for 1.5s.
  const [saved, setSaved] = useState<Row | null>(null);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const save = (row: Row, patch?: Partial<Settings>) => {
    if (patch) onChange(patch);
    setSaved(row);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSaved(null), 1500);
  };
  const label = (row: Row, text: string, htmlFor?: string) => (
    <div className="st-label">
      {htmlFor ? <label htmlFor={htmlFor}>{text}</label> : <span id={`st-${row}`}>{text}</span>}
      <span className="st-saved" aria-live="polite">{saved === row ? "Saved" : ""}</span>
    </div>
  );
  const folder = settings.folder;
  return (
    <div className="st-form">
      {label("name", "Name", "st-name")}
      <NameField id="st-name" name={agentNameOf(settings)} onSave={(agentName) => save("name", { agentName })} />

      {label("avatar", "Avatar")}
      <AvatarPicker value={avatarOf(settings)} labelledBy="st-avatar" onChange={(avatar) => save("avatar", { avatar })} />

      {label("folder", "Folder")}
      <div className="st-value st-folder" role="group" aria-labelledby="st-folder">
        {folder
          ? <span className="st-folder-text"><span className="trunc">{folderName(folder)}</span><span className="st-muted" title={folder}>{truncateMiddle(folder)}</span></span>
          : <span className="st-muted">No folder yet</span>}
        {onChooseFolder && (
          <button type="button" className="st-btn" onClick={() => void onChooseFolder().then((dir) => dir && save("folder"))}>
            {folder ? "Change…" : "Choose…"}
          </button>
        )}
      </div>

      {label("model", "Model")}
      <div className="st-value" role="group" aria-labelledby="st-model">
        {models.length
          ? <ModelPicker models={models} model={settings.model} effort={settings.effort}
              onChange={(model: string, effort: Effort | undefined) => save("model", { model, effort })} />
          : <span className="st-muted">Available once Claude Code is set up</span>}
      </div>

      {label("access", "Can do")}
      {/* Native radios: arrow keys move and pick, with one tab stop for the group. Applies from the next message. */}
      <div className="st-value st-stack" role="radiogroup" aria-labelledby="st-access">
        {ACCESS.map(([value, name, note]) => (
          <label key={value} className="st-choice">
            <input type="radio" name="oryxa-access" value={value} checked={accessOf(settings) === value}
              onChange={() => save("access", { access: value })} aria-describedby={`st-access-${value}`} />
            <span><span>{name}</span><span id={`st-access-${value}`} className="st-muted">{note}</span></span>
          </label>
        ))}
      </div>
    </div>
  );
}
