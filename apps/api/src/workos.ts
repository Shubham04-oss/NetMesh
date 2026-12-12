// The only module that talks to WorkOS: tests mock it.
import { WorkOS } from "@workos-inc/node";
import { createRemoteJWKSet } from "jose";

export const userManagement = (env: Env) =>
  new WorkOS(env.WORKOS_API_KEY, { clientId: env.WORKOS_CLIENT_ID }).userManagement;

// Cached per isolate so keys are fetched once, not per request.
const jwksByClient = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
export const jwks = (env: Env) => {
  let set = jwksByClient.get(env.WORKOS_CLIENT_ID);
  if (!set) {
    set = createRemoteJWKSet(new URL(userManagement(env).getJwksUrl(env.WORKOS_CLIENT_ID)));
    jwksByClient.set(env.WORKOS_CLIENT_ID, set);
  }
  return set;
};
