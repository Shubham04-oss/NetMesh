// Browser stand-in for src/lib/native/auth.ts (Tauri keychain + deep links), used only until the native module lands.
// In devtools: window.dispatchEvent(new CustomEvent("oryxa:deeplink", { detail: "oryxa://auth/reset?token=abc" }))
let token: string | null = null;

export async function saveRefreshToken(t: string): Promise<void> {
  token = t;
}
export async function loadRefreshToken(): Promise<string | null> {
  return token;
}
export async function clearRefreshToken(): Promise<void> {
  token = null;
}
export async function openExternal(url: string): Promise<void> {
  window.open(url, "_blank", "noopener");
}
export async function onAuthCallback(handler: (url: string) => void): Promise<() => void> {
  const listener = (e: Event) => handler((e as CustomEvent<string>).detail);
  window.addEventListener("oryxa:deeplink", listener);
  return () => window.removeEventListener("oryxa:deeplink", listener);
}
