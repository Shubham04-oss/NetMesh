import { AuthGate, AuthProvider } from "./features/auth";
import { Workspace } from "./workspace/Workspace";

export default function App() {
  return (
    <AuthProvider>
      <AuthGate>
        <Workspace />
      </AuthGate>
    </AuthProvider>
  );
}
