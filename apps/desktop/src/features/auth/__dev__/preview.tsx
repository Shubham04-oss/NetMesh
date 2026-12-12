// Dev-only harness: http://localhost:1420/src/features/auth/__dev__/preview.html
// Fakes the API so the flow can be clicked through without the Worker. Password "wrong" and code 000000 fail.
import { createRoot } from "react-dom/client";
import { AuthGate, AuthProvider, useAuth } from "..";

const user = { id: "u", email: "ada@oryxa.in", emailVerified: true, firstName: "Ada", lastName: null, profilePictureUrl: null };
const authed = () => ({ status: "authenticated", user, session: { accessToken: "h.eyJleHAiOjk5OTk5OTk5OTl9.s", refreshToken: "r" } });
const routes: Record<string, (b: any) => [number, unknown]> = {
  "/auth/refresh": () => [401, { error: { code: "invalid_refresh_token", message: "No session." } }],
  "/auth/sign-in": (b) => (b.password === "wrong" ? [401, { error: { code: "invalid_credentials", message: "Wrong email or password." } }] : [200, authed()]),
  "/auth/sign-up": (b) => [200, { status: "email_verification_required", email: b.email, pendingAuthenticationToken: "p" }],
  "/auth/magic/send": () => [200, { ok: true }],
  "/auth/magic/verify": (b) => (b.code === "000000" ? [400, { error: { code: "invalid_request", message: "Invalid code." } }] : [200, authed()]),
  "/auth/email/verify": (b) => (b.code === "000000" ? [400, { error: { code: "invalid_request", message: "Invalid code." } }] : [200, authed()]),
  "/auth/email/resend": () => [200, { ok: true }],
  "/auth/password/forgot": () => [200, { ok: true }],
  "/auth/password/reset": () => [200, { ok: true }],
  "/auth/oauth/url": (b) => [200, { url: `https://example.com/?state=${b.state}` }],
  "/auth/sign-out": () => [200, { ok: true }],
};
window.fetch = async (input, init) => {
  const path = new URL(String(input)).pathname;
  await new Promise((r) => setTimeout(r, 600));
  const [status, body] = routes[path]?.(init?.body ? JSON.parse(String(init.body)) : {}) ?? [404, { error: { code: "not_found", message: path } }];
  return new Response(JSON.stringify(body), { status });
};

function Signed() {
  const { user, signOut } = useAuth();
  return (
    <div style={{ color: "#ededed", fontFamily: "sans-serif", padding: 40 }}>
      Signed in as {user?.email} <button onClick={signOut}>Sign out</button>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <AuthProvider>
    <AuthGate>
      <Signed />
    </AuthGate>
  </AuthProvider>,
);
