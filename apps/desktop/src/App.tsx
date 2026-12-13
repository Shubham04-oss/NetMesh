import { useState } from "react";
import { AuthGate, AuthProvider } from "./features/auth";
import { Workspace } from "./workspace/Workspace";
import { Onboarding, needsOnboarding } from "./onboarding/Onboarding";
import { loadSettings } from "./lib/settings";

/** Onboarding once per Mac, then the workspace, which fades in when it follows onboarding. */
function Main() {
  const [onboarding, setOnboarding] = useState(() => needsOnboarding(loadSettings()));
  const [arrived, setArrived] = useState(false);
  if (onboarding) return <Onboarding onDone={() => { setOnboarding(false); setArrived(true); }} />;
  return arrived ? <div className="ob-arrive"><Workspace /></div> : <Workspace />;
}

export default function App() {
  return (
    <AuthProvider>
      <AuthGate>
        <Main />
      </AuthGate>
    </AuthProvider>
  );
}
