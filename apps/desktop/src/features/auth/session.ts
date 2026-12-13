import { createContext, createElement, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { AuthResult, Session, User } from "@netmesh/shared";
import { AuthError, authApi } from "./api";
import { clearRefreshToken, loadRefreshToken, saveRefreshToken } from "./native";

export type AuthStatus = "loading" | "signed_out" | "signed_in";
export type AuthState = { status: AuthStatus; user: User | null; notice: string | null };

const REFRESH_LEAD_MS = 60_000;
const RETRY_MS = 30_000;

/** Reads `exp` (seconds) from a JWT payload without verifying it; the API verifies. */
export function jwtExpiry(token: string): number | null {
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const { exp } = JSON.parse(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, "="))) as { exp?: unknown };
    return typeof exp === "number" ? exp * 1000 : null;
  } catch {
    return null;
  }
}

export function createAuthStore() {
  let state: AuthState = { status: "loading", user: null, notice: null };
  let accessToken: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inflight: Promise<string> | null = null;
  let started: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  const set = (next: Partial<AuthState>) => {
    state = { ...state, ...next };
    listeners.forEach((l) => l());
  };

  function schedule(delay: number) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      refresh().catch(() => {}); // refresh() already handles state; this only keeps the timer quiet
    }, delay);
  }

  async function adopt(session: Session) {
    await saveRefreshToken(session.refreshToken); // WorkOS rotates refresh tokens: always keep the latest
    accessToken = session.accessToken;
    const exp = jwtExpiry(session.accessToken);
    // Capped: setTimeout fires at once for delays past 2^31 ms.
    schedule(exp ? Math.min(86_400_000, Math.max(5_000, exp - Date.now() - REFRESH_LEAD_MS)) : 4 * 60_000);
  }

  async function dropLocal(notice: string | null = null) {
    clearTimeout(timer);
    accessToken = null;
    await clearRefreshToken();
    set({ status: "signed_out", user: null, notice });
  }

  // One refresh at a time: a rotated refresh token is single-use.
  function refresh(): Promise<string> {
    inflight ??= (async () => {
      try {
        const refreshToken = await loadRefreshToken();
        if (!refreshToken) throw new AuthError("no_session", "Not signed in.");
        await adopt(await authApi.refresh({ refreshToken }));
        if (!state.user) set({ user: await authApi.me(accessToken!) });
        if (state.status !== "signed_in") set({ status: "signed_in", notice: null });
        return accessToken!;
      } catch (e) {
        if (e instanceof AuthError && (e.rejected || e.code === "no_session")) {
          await dropLocal(state.status === "signed_in" ? "Your session ended. Please sign in again." : null);
        } else if (state.status === "signed_in") {
          schedule(RETRY_MS); // offline or server trouble: keep the session and try again
        } else {
          set({ status: "signed_out", notice: "Couldn’t reach the server to restore your session." });
        }
        throw e;
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  async function getAccessToken(): Promise<string | null> {
    if (state.status !== "signed_in") return null;
    const exp = accessToken ? jwtExpiry(accessToken) : null;
    if (accessToken && (exp === null || exp - Date.now() > 10_000)) return accessToken;
    return refresh().catch(() => null);
  }

  return {
    getState: () => state,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    /** Restore the session from the keychain. Safe to call more than once. */
    init() {
      started ??= refresh().then(
        () => {},
        () => {},
      );
      return started;
    },
    /** Apply an authenticated AuthResult from any sign-in path. Other statuses are the caller's next step. */
    async complete(result: AuthResult) {
      if (result.status !== "authenticated") return;
      await adopt(result.session);
      set({ status: "signed_in", user: result.user, notice: null });
    },
    getAccessToken,
    /** Deletes the account on the server, then forgets this Mac's session so the sign-in screen shows. */
    async deleteAccount(email: string) {
      const token = await getAccessToken();
      if (!token) throw new AuthError("no_session", "Sign in again, then try again.");
      await authApi.deleteAccount(token, { email });
      await dropLocal("Your account is deleted.");
    },
    async signOut() {
      const token = accessToken;
      const refreshToken = await loadRefreshToken();
      await dropLocal();
      // Best effort: the local session is already gone even if the API is unreachable.
      if (token) await authApi.signOut(token, { refreshToken: refreshToken ?? undefined }).catch(() => {});
    },
  };
}

export type AuthStore = ReturnType<typeof createAuthStore>;

const Ctx = createContext<AuthStore | null>(null);

export function AuthProvider({ children, store: given }: { children: ReactNode; store?: AuthStore }) {
  const [store] = useState(() => given ?? createAuthStore());
  useEffect(() => {
    store.init();
  }, [store]);
  return createElement(Ctx.Provider, { value: store }, children);
}

export function useAuthStore(): AuthStore {
  const store = useContext(Ctx);
  if (!store) throw new Error("useAuth must be used inside <AuthProvider>");
  return store;
}

export function useAuth() {
  const store = useAuthStore();
  const { status, user } = useSyncExternalStore(store.subscribe, store.getState);
  return { status, user, signOut: store.signOut, getAccessToken: store.getAccessToken, deleteAccount: store.deleteAccount };
}
