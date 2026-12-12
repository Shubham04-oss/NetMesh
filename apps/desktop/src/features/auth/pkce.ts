import type { z } from "zod";
import type { AuthResult, OAuthProvider } from "@netmesh/shared";
import { AuthError, authApi } from "./api";
import { onAuthCallback, openExternal } from "./native";

export type Provider = z.infer<typeof OAuthProvider>;

function base64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function randomString(byteLength = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(byteLength)));
}

/** RFC 7636 S256: 32 random bytes -> 43-char verifier; challenge = base64url(sha256(verifier)). */
export async function createPkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = randomString(32);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64url(new Uint8Array(digest)) };
}

export const OAUTH_TIMEOUT_MS = 5 * 60_000;

/**
 * Opens the provider sign-in in the system browser and resolves with the AuthResult once the
 * oryxa://auth/callback deep link comes back. Rejects on state mismatch, provider error, timeout or abort.
 */
export async function runOAuth(
  provider: Provider,
  { signal, timeoutMs = OAUTH_TIMEOUT_MS }: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<z.infer<typeof AuthResult>> {
  const { verifier, challenge } = await createPkce();
  const state = randomString(24);

  let unlisten = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort = () => {};
  try {
    const code = await new Promise<string>((resolve, reject) => {
      if (signal?.aborted) return reject(new AuthError("cancelled", "Sign-in was cancelled."));
      onAbort = () => reject(new AuthError("cancelled", "Sign-in was cancelled."));
      signal?.addEventListener("abort", onAbort);
      timer = setTimeout(
        () => reject(new AuthError("timeout", "Sign-in took too long. Please try again.")),
        timeoutMs,
      );

      // Listen before opening the browser so a fast redirect is not missed.
      onAuthCallback((raw) => {
        let url: URL;
        try {
          url = new URL(raw);
        } catch {
          return;
        }
        if (url.protocol !== "oryxa:" || url.host !== "auth" || url.pathname !== "/callback") return;
        const p = url.searchParams;
        if (p.get("state") !== state) {
          return reject(new AuthError("state_mismatch", "Sign-in response didn't match this request. Please try again."));
        }
        const error = p.get("error");
        if (error) return reject(new AuthError(error, p.get("error_description") ?? "The provider declined the sign-in."));
        const code = p.get("code");
        if (!code) return reject(new AuthError("missing_code", "Sign-in response was incomplete. Please try again."));
        resolve(code);
      })
        .then(async (off) => {
          unlisten = off;
          const { url } = await authApi.oauthUrl({ provider, codeChallenge: challenge, state });
          await openExternal(url);
        })
        .catch(reject);
    });
    return await authApi.oauthExchange({ code, codeVerifier: verifier });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
    unlisten();
  }
}
