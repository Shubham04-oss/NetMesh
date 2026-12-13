// Settings › Account: who is signed in, Sign out, and the app version.
import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { useAuth } from "../../features/auth";
import { displayName } from "../Sidebar";

export function AccountTab() {
  const { user, signOut } = useAuth();
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState<string | null>(null);
  // Outside the desktop app (browser dev builds) there is no version to show.
  useEffect(() => { getVersion().then(setVersion, () => {}); }, []);
  const name = displayName(user);
  const words = name.trim().split(/\s+/);
  const initials = (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : "")).toUpperCase();
  return (
    <div className="st-form">
      <div className="st-label"><span>Name</span></div>
      <div className="st-value st-person">
        <span className="st-initials" aria-hidden="true">{initials}</span>
        <span className="trunc" title={name}>{name}</span>
      </div>

      {user?.email && <>
        <div className="st-label"><span>Email</span></div>
        <p className="st-value st-text st-selectable">{user.email}</p>
      </>}

      <div className="st-label" />
      <div className="st-value st-stack">
        {/* Signing out unmounts the workspace (AuthGate shows sign-in), so success needs no handling here. */}
        <button type="button" className="st-btn" onClick={() => { setFailed(false); signOut().catch(() => setFailed(true)); }}>Sign out</button>
        {failed && <p className="st-error" role="alert">Couldn’t sign out. Try again.</p>}
      </div>

      {version && <>
        <div className="st-label"><span>Version</span></div>
        <p className="st-value st-text st-muted">Oryxa {version}</p>
      </>}
    </div>
  );
}
