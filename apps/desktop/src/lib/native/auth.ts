import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";

// Outside Tauri (plain `vite` in a browser) there is no keychain; dev-only fallback.
const DEV_TOKEN_KEY = "oryxa.dev.refresh_token";

function warnDevFallback() {
  console.warn("[native/auth] Not running in Tauri: refresh token kept in sessionStorage (dev only).");
}

export async function saveRefreshToken(token: string): Promise<void> {
  if (!isTauri()) {
    warnDevFallback();
    sessionStorage.setItem(DEV_TOKEN_KEY, token);
    return;
  }
  await invoke("save_secret", { name: "refresh_token", value: token });
}

export async function loadRefreshToken(): Promise<string | null> {
  if (!isTauri()) {
    warnDevFallback();
    return sessionStorage.getItem(DEV_TOKEN_KEY);
  }
  return invoke<string | null>("load_secret", { name: "refresh_token" });
}

export async function clearRefreshToken(): Promise<void> {
  if (!isTauri()) {
    sessionStorage.removeItem(DEV_TOKEN_KEY);
    return;
  }
  await invoke("clear_secret", { name: "refresh_token" });
}

export async function openExternal(url: string): Promise<void> {
  if (new URL(url).protocol !== "https:") {
    throw new Error("openExternal only allows https: URLs");
  }
  if (!isTauri()) {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  await openUrl(url);
}

/**
 * Calls `handler` with each `oryxa://auth/...` deep link, including the one
 * that launched the app (delivered once). Resolves to an unsubscribe function.
 */
export async function onAuthCallback(handler: (url: string) => void): Promise<() => void> {
  if (!isTauri()) return () => {};
  // Rust keeps the latest auth URL until taken; the event is only a "something arrived" signal.
  const drain = async () => {
    const url = await invoke<string | null>("take_auth_url");
    if (url) handler(url);
  };
  const unlisten = await listen("auth-callback", () => void drain());
  await drain();
  return unlisten;
}
