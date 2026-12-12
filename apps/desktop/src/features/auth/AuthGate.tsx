import type { ReactNode } from "react";
import { AuthScreens } from "./AuthScreens";
import { useAuth } from "./session";
import { Spinner } from "./ui";

/** Shows the sign-in flow until there is a session, then the app. */
export function AuthGate({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  if (status === "signed_in") return <>{children}</>;
  if (status === "signed_out") return <AuthScreens />;
  return (
    <div className="ox-auth" aria-busy="true">
      <p className="ox-boot" role="status">
        <Spinner /> Restoring your session…
      </p>
    </div>
  );
}
