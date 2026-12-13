# Oryxa: infrastructure and agentic tools (Session B plan)

Status: draft for Shubham, 2026-12-13. Plan only, no code. This is Session B's half of the agent foundation. Session A plans the agent runtime: sidecar, providers, loop, sessions, permissions and the protocol in `packages/shared/src/agent.ts`. UI is planned later and is out of scope here.

**Priority (Shubham, 2026-12-13): the native macOS app comes first. A decent web app comes second.** Everything below is ordered so that the Mac path never waits on cloud work. The web app reuses the same contracts once they exist.

## Summary

- **On the Mac, Oryxa's cloud is optional.** The local agent runs on the user's own Claude Code sign-in or key (BYO). It keeps working with no Oryxa servers except sign-in. Cloud tools add to it and never gate it.
- **Infra work for the Mac comes first:**
  - Developer ID signing and notarization, with the hardened runtime back on. The sidecar gets the `allow-jit` entitlement.
  - A stable signature, so the Keychain stops asking for permission after every update.
  - Signed auto-updates, with the update manifest on R2.
  - A production API with a staging copy.
- **Tools reach the agent through one manifest.** `GET /tools/manifest` returns the remote MCP servers this user may use right now, each with short-lived credentials and a per-tool policy. Session A passes them to Claude Code with `setMcpServers`. Any other MCP-capable CLI can use the same list.
- **There are three kinds of tools:**
  - local built-ins (Read, Edit, Bash…; Session A);
  - connectors: vendors' own remote MCP servers, signed in through our OAuth broker (adopts ORY-354);
  - **Oryxa tools:** one Streamable-HTTP MCP server on Workers, `tools.oryxa.in`, offering web fetch, browse and search, and later a code sandbox.
- **Cloud agents are the web app's engine, built after the Mac milestones.** The same sidecar, built for Linux, runs in a Cloudflare Sandbox container behind a Durable Object. It speaks the same NDJSON protocol over a WebSocket and uses the same BYO credentials and the same tool manifest.
- **Cloudflare is the primary cloud.** AWS is used where it is better:
  - Bedrock, as a BYO model provider in the user's own AWS account (early, cheap);
  - AgentCore Runtime, as a later option for 8-hour sessions or running inside a customer's AWS account (a spike, not a commitment).

## What exists today (grounding)

| Piece | Where | Relevant facts |
|---|---|---|
| API Worker `netmesh-api` | `apps/api/src/index.ts`, `wrangler.jsonc` | <ul><li>Hono 4.13 (pinned for Mastra).</li><li>Routes: `/auth/*`, `/agents/atlas/chat`.</li><li>CORS allows only `tauri://localhost`, `http://tauri.localhost` and `:1420`.</li><li>Rate limiters `AUTH_RATE_LIMITER` and `ATLAS_RATE_LIMITER`.</li><li>Not yet deployed to production (ORY-334).</li></ul> |
| Per-user Durable Object | `apps/api/src/limits.ts` (`UserStore`, SQLite, migration v1) | <ul><li>Holds the Atlas daily count.</li><li>`clear()` on account delete.</li><li>The natural home for per-user tool state.</li></ul> |
| Auth | `apps/api/src/auth.ts`, `packages/shared/src/auth.ts` | <ul><li>WorkOS. `requireAuth` checks the JWT against the JWKS and requires `sid`.</li><li>`OAUTH_REDIRECT_URI = "oryxa://auth/callback"` is a constant: desktop only.</li></ul> |
| Atlas (cloud agent, on hold) | `apps/api/src/atlas.ts` | <ul><li>Mastra agent.</li><li>A `fetchPage` tool with no size cap before `res.text()`.</li><li>We pay for its inference.</li></ul> |
| Local agent | `packages/local-agents/src/index.ts`, `confine.ts`, `sidecar.ts` | <ul><li>`mcpServers: {}`, `strictMcpConfig: true` and `settingSources: []`.</li><li>`checkToolCall` denies every `mcp__*` tool (tested in `confine.test.ts`).</li><li>Sidecar protocol: one JSON object per line on stdin and stdout.</li></ul> |
| Sidecar build | `packages/local-agents/scripts/build-sidecar.ts` | `bun build --compile` for the host's `rustc` triple only, into `src-tauri/binaries/`. |
| Deep links | `apps/desktop/src-tauri/src/lib.rs` | <ul><li>Only URLs starting with `oryxa://auth/` reach the page (`AUTH_URL_PREFIX`).</li><li>ORY-354's proposed `oryxa://apps/callback` would be dropped silently.</li></ul> |
| Keychain | `lib.rs` `KEYRING_ACCOUNTS = ["refresh_token", "anthropic_api_key"]` | An allowlist, so each new secret (a Bedrock token, say) needs a Rust change. |
| Mac signing | `tauri.macos.conf.json`; PRs #24 and #28 | <ul><li>Ad-hoc signing (`"-"`), `hardenedRuntime: false`.</li><li>The Bun sidecar crashes under the hardened runtime without `com.apple.security.cs.allow-jit`.</li><li>Notarization needs the hardened runtime.</li></ul> |
| Mac build CI | `.github/workflows/desktop-mac.yml` | Unsigned arm64 `.dmg`, uploaded as a workflow artifact. No updater, no release, no API deploy workflow. |
| Connectors plan | `docs/superpowers/specs/2026-12-13-connect-apps-plan.md` (ORY-354) | Vendor MCP servers, an OAuth broker in Workers, encrypted tokens in `UserStore`, the hand-off through `setMcpServers`. **This plan adopts it.** |

ORY-331 and ORY-332 (confinement and lock-down) are **Done** (PR #6). Any widening of the tool set now has to keep their guarantees: folder confinement and no user settings, MCP servers or plugins. That is a constraint on both sessions.

## Principles

1. **Mac first: the local path is self-sufficient.**
   - Sign-in needs the API. Nothing else does.
   - If `/tools/manifest` fails, the agent runs with local tools only and says so. It never stops.
2. **BYO inference, metered tool compute.**
   - We never pay for model tokens for users' agents.
   - We do pay for hosted tool compute (browser hours, containers, search calls). So every hosted tool is metered per user in `UserStore` and capped, the way `atlasLimits` caps Atlas today.
3. **One contract for every agent host.** The tool manifest and the NDJSON protocol are the same:
   - on the Mac: sidecar over stdio;
   - in the cloud: sidecar in a container, over WebSocket;
   - for third-party CLIs, which read only the manifest.
4. **Web second, never in the Mac's way.**
   - Web work lives in new routes and new Workers.
   - The only shared code it touches is additions to `packages/shared`.
   - The Mac app never imports web-only code.
5. **Least privilege on every credential.**
   - Tool servers get short-lived, audience-scoped tokens, never the user's WorkOS access token.
   - Refresh tokens never leave the API.
   - Credentials never go on a command line (`ps` shows it).
6. **Content from tools is untrusted.** Web pages, mail and issues can carry prompt injection. Every write, and every call that could exfiltrate data, goes through Session A's approval path.

## Contract with Session A

### What B provides

```ts
// packages/shared/src/tools.ts (proposed; B owns it, A reviews)
export type ToolServer = {
  /** Server key: tools appear as mcp__<name>__<tool>. [a-z0-9_]{1,32}, unique in a manifest. */
  name: string;
  kind: "connector" | "oryxa";
  /** Display name for tool labels and approval cards: "Linear", "Web". */
  label: string;
  /** Remote MCP endpoint, Streamable HTTP. */
  url: string;
  /** Short-lived credentials, e.g. { authorization: "Bearer …" }. Never logged, never put on a command line. */
  headers: Record<string, string>;
  /** Epoch ms. Fetch the manifest again before this. */
  expiresAt: number;
  /** Tools that may run without an approval card. */
  readOnly: string[];
  /** Tools never offered. Everything not in readOnly or deny asks the user. */
  deny: string[];
};
/** GET /tools/manifest (Bearer WorkOS access token) -> ToolManifest. Empty `servers` is valid. */
export type ToolManifest = { servers: ToolServer[] };
```

- `GET /tools/manifest` merges connected apps (ORY-354's `POST /apps/tokens` becomes part of it) with Oryxa tools.
  - It refreshes vendor tokens when needed.
  - It mints Oryxa tool tokens.
  - It is cheap enough to call before every turn.
- **Oryxa tool tokens** are JWTs signed by the API with a key of our own, published at `/.well-known/jwks.json`:
  - `aud: "oryxa-tools"`, `sub`: the WorkOS user, `exp` ≤ 15 min;
  - verified by the tools Worker.
- **Status codes** follow the API's current error shape (`{ error: { code, message } }`):
  - `401` means the user is signed out;
  - `200` with fewer servers means the user is signed in but a vendor's token is gone (reconnect needed).

### What B assumes from A (to confirm)

| # | Assumption |
|---|---|
| A1 | The sidecar protocol stays one JSON object per line and doesn't care about its transport. The same `AgentRequest` and `AgentEvent` work over stdio (Mac) and WebSocket (cloud host). Nothing in it assumes a local path exists, except the `cwd` the host provides. |
| A2 | A adds remote servers with `query.setMcpServers(...)` per turn, never through the `mcpServers` option or a CLI flag. The SDK passes `mcpServers` as `--mcp-config`, where `ps` can see the tokens. A keeps `strictMcpConfig: true` and `settingSources: []`. |
| A3 | A maps the manifest to the SDK's per-tool policy: `readOnly` → `permission_policy: "always_allow"`, `deny` → `"always_deny"`. The rest falls to `canUseTool` and A's approval event. A also adds an `mcp__<server>__` branch to `checkToolCall` that allows only servers in the current manifest. |
| A4 | A labels MCP tool calls with the manifest's `label` (for example "Linear: Create issue"). A also reports a server's `mcpServerStatus()` of `needs-auth` or `failed` as an event, so the app can offer Reconnect. |
| A5 | A owns providers: Claude Code with a plan sign-in, an Anthropic key or Bedrock (`CLAUDE_CODE_USE_BEDROCK=1`, `AWS_REGION`, a Bedrock API key or an AWS profile), plus other CLIs. B owns where the credentials live (Keychain allowlist, any server-side storage) and the cloud host's environment. `status.billing` needs a value for Bedrock: today it is only `"plan"` or `"apiKey"`. |
| A6 | Other local CLIs Session A supports (Codex, Gemini CLI and others) can reach a Streamable-HTTP MCP server with custom headers. If one can't, it gets no remote tools; nothing else changes. |
| A7 | Whether Claude Code's own `WebSearch` and `WebFetch` are switched on is A's permission decision. They cost us nothing on a Claude plan. B's web tools add JavaScript-rendered pages and screenshots, and cover providers that have no built-in search. |
| A8 | Memory and session sync (ORY-337 and later) are A's design. If they need cloud storage, B provides it: rows in `UserStore`, blobs in R2. |

## Architecture

```
 macOS app (first)                                 Web app (second)
 ┌─────────────────────────────┐                   ┌──────────────────────┐
 │ Tauri + React               │                   │ React on app.oryxa.in│
 │  Keychain: refresh token,   │                   │  httpOnly session    │
 │  BYO keys (Anthropic/AWS)   │                   │  cookie (via API)    │
 │  sidecar (stdio NDJSON)     │                   └─────────┬────────────┘
 │   └ user's Claude Code /CLI │                             │ WSS: same NDJSON
 └───────┬─────────────────────┘                             │
         │ HTTPS: /auth, /apps, /tools/manifest              │
         ▼                                                   ▼
 ┌────────────────────────── Cloudflare ────────────────────────────────────┐
 │ netmesh-api (Worker)          tools Worker (tools.oryxa.in/mcp)          │
 │  /auth  /apps  /tools/manifest  web_fetch · web_browse · web_search      │
 │  JWKS for tool tokens           (later) sandbox_run                      │
 │        │                              │            │                     │
 │   UserStore DO (per user: app tokens, quotas, run index)                 │
 │   R2: update manifests, screenshots, artifacts, workspace snapshots      │
 │   AgentRun DO + Sandbox container (Linux sidecar + Claude Code)  [web]   │
 │   Workflows: scheduled runs [later]   Browser Run: headless Chrome       │
 └─────────────────────────────────────────────────────────────────────────┘
         │ MCP (Bearer per user)                   │ model calls with the user's credentials
         ▼                                         ▼
  Vendor MCP: Linear, Notion, GitHub,      Anthropic API / AWS Bedrock (the user's account)
  Google Calendar/Gmail
```

### 1. Tools

| Kind | Runs where | Reached how | Credentials | Owner |
|---|---|---|---|---|
| Built-in (Read, Glob, Grep, Edit, Write, Bash) | in Claude Code, on the host | in process | none | A |
| Connectors (Linear, Notion, GitHub, Calendar, Gmail) | the vendor's remote MCP server | Streamable HTTP from the agent host | the vendor's OAuth access token, minted by our broker | B |
| Oryxa tools (web, later sandbox) | `tools` Worker on Cloudflare | Streamable HTTP | Oryxa tool token (15 min) | B |

**Oryxa tools Worker (`apps/tools`, new):**

- **Why a second Worker, not routes in `netmesh-api`:**
  - It processes untrusted pages. Keeping it apart from the code that handles auth and stores tokens limits what a bug there can reach.
  - It scales on its own.
  - It is free of the Hono 4.13 pin that Mastra imposes.
- **Server:** stateless MCP with the Agents SDK's `createMcpHandler`. `McpAgent` is now marked deprecated, and these tools need no per-session state.
- **Shared state:** quotas and usage go to the API's `UserStore` through a service binding, so there is one per-user store.
- **Tools at first:**
  - `web_fetch(url)`: https only, public internet only (a Worker can't reach private networks: SSRF protection for free). Caps the response size before reading the body, returns Markdown and follows redirects carefully. It replaces Atlas's `fetchPage`.
  - `web_browse(url, wait?, screenshot?)`: Browser Run (Cloudflare's headless Chrome) for JavaScript-heavy pages. A screenshot goes to R2 and comes back as a signed URL that expires within a day, with an R2 lifecycle rule as a backstop.
  - `web_search(query)`: provider still to be chosen (open question 2).
- **Policy defaults:**
  - Web tools are reads, but a GET can carry data out in its URL. In chats that can read a folder, `web_*` asks by default. In chats with no folder they are `readOnly`. A decides the final rule, since it owns permissions.
- **Later:** `sandbox_run(language, code, files?)` in a Cloudflare Sandbox container. It covers cloud agents, Atlas, and hosts that have no local sandbox.

**Connectors** follow ORY-354, with three changes:

1. The hand-off is `GET /tools/manifest`, not a separate `POST /apps/tokens`.
2. **The deep link:** `lib.rs` lets only `oryxa://auth/*` through. Either the callback becomes `oryxa://auth/apps` (no Rust change, and it reuses the ORY-349 listener) or `lib.rs` gets a second prefix. **Recommend `oryxa://auth/apps`.**
3. **The web app's callback:** the broker's final redirect depends on the client. It goes to `oryxa://auth/apps` for the Mac and to `https://app.oryxa.in/apps/callback` for the web app, chosen from a fixed allowlist, never from a URL in the request.

### 2. Data stores (Cloudflare)

| Store | Use | Why not something else |
|---|---|---|
| `UserStore` DO (exists) | Connector tokens (AES-GCM, `APPS_TOKEN_KEY`, the user ID as additional data); pending OAuth `state`; per-user tool quotas; later an index of cloud runs | One instance per user, single-threaded, so token refreshes can't race. It already holds per-user data and is wiped on account deletion. |
| R2 | Update manifests and DMGs (`releases.oryxa.in`); screenshots; sandbox outputs; later, cloud workspace snapshots | No egress fees; public or signed URLs. |
| Workers Analytics Engine | Tool calls per user, tool and outcome; browser seconds | Cheap counters for cost and abuse dashboards without a database. |
| Workflows (later) | Scheduled and background cloud runs: durable steps, retries, sleeps | DO alarms would work for one timer, but runs need retries and multi-step state. |
| Queues (later) | Incoming connector webhooks (for example "new Linear issue" triggers) | Only when triggers exist. |
| D1, KV | **Not used now.** | Nothing needs queries across users yet. Add D1 when billing, admin or a team directory does. |

### 3. Mac platform infra (first)

This is release and runtime infra the Mac path needs, which Session B owns.

- **Developer ID signing and notarization (ORY-336):**
  - Sign with an Apple Developer ID and turn the hardened runtime back on.
  - Add `Entitlements.plist` with `com.apple.security.cs.allow-jit`, which the Bun sidecar needs (PR #28).
  - Check that Tauri signs `externalBin` with the same entitlements. If it doesn't, sign the sidecar in a step before the app bundle.
  - Notarize with an App Store Connect API key in CI.
  - Re-run the sidecar `status` check from PR #28 on the notarized build.
- **Keychain prompts.** With ad-hoc signing, every build has a new code signature. The Keychain items `keyring` creates under `in.oryxa.desktop` trust the old signature, so macOS asks again after each install. A Developer ID signature gives a stable designated requirement (team ID plus bundle ID), and the prompts stop across updates.
  - One prompt after moving from ad-hoc to Developer ID is expected.
  - Test: install build N, save a key, install build N+1, and the key loads with no prompt.
- **Keychain allowlist.** Each new BYO secret goes into `KEYRING_ACCOUNTS` (for example `aws_bedrock_token` for A's Bedrock provider). A decides the names; B makes the Rust change and its test (`keychain_only_allows_known_items`).
- **Auto-updates:**
  - Tauri updater keys: the private key is a CI secret, backed up offline, because losing it strands every installed copy.
  - `tauri-action` builds, signs and notarizes, then uploads the `.dmg`, the `.app.tar.gz` and `latest.json` to R2 behind `releases.oryxa.in`.
  - A channel per environment (`stable`, `beta`).
- **Architectures:** today's build is arm64 only, and `build-sidecar.ts` builds only for the host's triple. Intel support needs the sidecar built for both triples and a universal bundle (open question 6).
- **API environments:**
  - Add `wrangler` `env.staging` and `env.production`, each with its own WorkOS environment, secrets and Durable Object namespaces.
  - `VITE_API_URL` per build channel.
  - A GitHub Actions deploy job running Node 22 and `bunx wrangler deploy`, never `--bun`.
  - It is the existing ORY-334, made repeatable.

### 4. Web app infra (second)

The web app can't use the Keychain, the sidecar, Claude Code on `PATH`, `oryxa://` deep links or a local folder. Substitutes:

| Mac piece | Web substitute |
|---|---|
| Refresh token in the Keychain | The API holds the session. `/auth/*` gains a cookie mode: an httpOnly, Secure, SameSite=Lax cookie on `api.oryxa.in`, with the page on `app.oryxa.in`. CORS adds `https://app.oryxa.in` with credentials. No tokens in `localStorage`. |
| `OAUTH_REDIRECT_URI = "oryxa://auth/callback"` | The redirect is chosen per client from a fixed allowlist (`oryxa://auth/callback`, `https://app.oryxa.in/auth/callback`). The constant becomes a map, and the WorkOS dashboard registers both. |
| Local sidecar plus the user's Claude Code | **Cloud agent host:** an `AgentRun` Durable Object per run. It holds the run state and an event log in SQLite, accepts WebSocket clients with hibernation, and drives a Sandbox container. The container runs the Linux build of the same sidecar and a pinned Claude Code. The browser speaks the same `AgentRequest`/`AgentEvent` over WSS (A1). |
| The user's Claude plan sign-in | **Not in the cloud** until ORY-351 settles whether Anthropic allows it. Cloud runs use an Anthropic API key or a Bedrock token from the user. At first it is sent per run and held only in the container's environment. Storing it encrypted for scheduled runs is opt-in and comes later. |
| A local folder | A git repository cloned through the GitHub connector's token, or an upload to R2. Syncing a Mac folder is out of scope. |
| Local Bash sandbox | The container is the sandbox. Outbound traffic is limited to the model endpoint, the git host and the manifest's MCP URLs; whether Sandbox can enforce this is open question 8. |

The tools need no change for the web app. The cloud host fetches the same manifest and calls the same MCP servers. The browser never talks to an MCP server directly.

**Cost check** for the cloud host on `standard-2` (1 vCPU, 6 GiB, 12 GB), at Workers Paid rates:

| Resource | Basis | Per hour |
|---|---|---|
| Memory | billed on size | ≈ $0.054 |
| CPU | billed only while busy; assumes 30% busy | ≈ $0.022 |
| Disk | billed on size | ≈ $0.003 |
| **Total** | about **$0.08 per run-hour** | |

Browser Run costs about $0.09 per browser-hour. These are hosted compute costs. The model calls are the user's.

### 5. AWS: where it is better than Cloudflare

| Use | Verdict | Why |
|---|---|---|
| **Bedrock as a BYO model provider** | **Yes, early (Mac milestone).** Mostly A's work; B does credentials and docs. | Claude Code supports it natively (`CLAUDE_CODE_USE_BEDROCK=1`, `AWS_REGION`, Bedrock API keys or AWS profiles). Users bill their own AWS account, which suits companies with AWS commitments. We run no AWS infrastructure for it. |
| AgentCore Runtime as a cloud host | **Spike later, no commitment.** | <ul><li>For: 8-hour microVM sessions with a 15-minute idle limit, IAM, and the option to run inside a customer's own AWS account.</li><li>Against: a second cloud to run, and its auth, logs and deploys are separate from ours.</li><li>Worth it if enterprise customers ask for runs in their own account, or runs longer than a container should hold.</li></ul> |
| AgentCore Browser and Code Interpreter | No for now | Browser Run and Sandbox cover the same ground inside our one cloud. Revisit for data-residency deals. |
| Lambda, ECS, S3 | No | They would duplicate Workers, Containers and R2. |

## Decisions and trade-offs

| # | Decision | Chosen | Alternatives and trade-off |
|---|---|---|---|
| D1 | How tools reach agents | **Remote MCP over Streamable HTTP, listed in a per-user manifest** | <ul><li>*In-process SDK MCP servers in the sidecar:* no network hop, but only our sidecar could use them, and each would need its own HTTP client to our API.</li><li>*Remote MCP* works for the local sidecar, the cloud host and other CLIs alike.</li></ul> |
| D2 | Where Oryxa tools run | **Cloudflare Worker (`apps/tools`)** | <ul><li>*In the sidecar on the Mac:* free for us, but it fetches from the user's network (risk of hitting private hosts), has no headless browser, and the web app couldn't use it.</li><li>*Workers:* public-only egress, Browser Run next door, and it costs us compute, so it is metered.</li></ul> |
| D3 | Credentials for tool servers | **Short-lived, audience-scoped JWTs from our own key** | <ul><li>*Forwarding the WorkOS access token:* simpler, but it is the user's full API credential, now inside the agent process and sent to a second service.</li></ul> |
| D4 | Connector OAuth | **Our broker (ORY-354 option 2)** | Adopted as planned: see that plan for the comparison with Claude Code's own sign-in and with connector services. |
| D5 | Cloud agent runtime | **The same sidecar and Claude Code in a Cloudflare Sandbox** | <ul><li>*Extend Atlas on Mastra and Workers:* light and cheap per request, but a second runtime with different tools and behaviour, and its inference is ours.</li><li>*Sidecar in a container:* one runtime and one protocol, BYO credentials. It costs cold starts and container bills.</li><li>Atlas stays frozen.</li></ul> |
| D6 | Cloud agent host vendor | **Cloudflare first; AgentCore only as a spike** | One cloud to run, next to `UserStore` and R2. AgentCore's advantages (8-hour sessions, running in a customer's account) are not needed for v1 of the web app. |
| D7 | Claude plan sign-in in the cloud | **No, until ORY-351** | Cloud runs use an API key or Bedrock. This keeps us inside Anthropic's terms and puts no plan credentials on our servers. |
| D8 | Session store for the web app | **The API holds the session in an httpOnly cookie** | <ul><li>*Tokens in the browser:* simpler, but any script injected into the page can steal them.</li><li>*Cookie session:* needs CORS with credentials and CSRF protection on POST (SameSite=Lax plus an Origin check).</li></ul> |
| D9 | Where updates are hosted | **R2 behind `releases.oryxa.in`** | <ul><li>*GitHub Releases:* free, but ties update checks to GitHub's availability and limits, and the repository would have to be public.</li><li>*R2:* our domain, no egress fees.</li></ul> |
| D10 | Hosted tool cost | **Per-user caps in `UserStore`, the same pattern as `atlasLimits`** | <ul><li>*Unmetered:* a runaway agent loop costs us money.</li><li>*Paid plans:* a product decision (open question 1).</li></ul> |

## Milestones (Mac first)

Each milestone ends with a check on a real Mac (installed, signed build), as the repo's slices do today. **M0 to M3 are the Mac path and none of them needs M4 or M5.** M4 starts only once M0 has shipped and M2 is in progress. M4 doesn't change any Mac code path; it only adds to `packages/shared`.

| Milestone | Target | Contents | Done when |
|---|---|---|---|
| **M0: Ship-ready Mac** | Mac | <ul><li>API staging and production plus a deploy workflow (ORY-334).</li><li>Developer ID signing, hardened runtime with `allow-jit`, notarization (ORY-336).</li><li>Tauri updater with R2 releases.</li><li>Logs and alerts on the API.</li></ul> | A notarized DMG installs with no Gatekeeper warning. The sidecar answers `status`. An update installs over it with no Keychain prompt. Sign-in works against production. |
| **M1: Tool contract and BYO credentials** | Mac | <ul><li>`packages/shared/src/tools.ts`.</li><li>`GET /tools/manifest` (empty list at first).</li><li>The tool-token JWKS.</li><li>Keychain allowlist entries for A's providers (Bedrock).</li><li>A behaviour: no manifest means local tools only.</li></ul> | A's sidecar fetches the manifest each turn and handles empty, expired and failed responses. A Bedrock-billed turn works on a Mac. |
| **M2: Connectors** (ORY-354 phases 0–2) | Mac | <ul><li>Broker routes and encrypted storage in `UserStore`.</li><li>The `oryxa://auth/apps` callback.</li><li>Linear.</li><li>Google Calendar (start Google's verification on day 1).</li><li>GitHub and Notion.</li></ul> | On a Mac: connect Linear, read issues without a card, create one after approving, disconnect. Tokens refresh without the user. |
| **M3: Oryxa web tools** | Mac (usable by the web app later) | <ul><li>The `apps/tools` Worker.</li><li>`web_fetch`, `web_browse` (Browser Run, R2 screenshots), `web_search`.</li><li>Quotas and usage counters.</li></ul> | On a Mac: the agent reads a JavaScript-rendered page and returns a screenshot. The quota stops a loop. No private-network fetch succeeds. |
| **M4: Cloud agent host and web foundations** | Web | <ul><li>Linux sidecar build and container image (Claude Code pinned).</li><li>`AgentRun` DO with Sandbox and WSS transport.</li><li>Cookie sessions, the redirect allowlist, CORS for `app.oryxa.in`.</li><li>Git workspaces through the GitHub connector.</li><li>BYO key per run.</li></ul> | From a browser: sign in, start a run on a repository with an API key, watch it stream, approve an edit, see the diff. The Mac app is unchanged. |
| **M5: Background and scale** | Web, then Mac | <ul><li>Scheduled runs (Workflows).</li><li>Opt-in encrypted BYO keys for scheduled runs.</li><li>`sandbox_run` tool.</li><li>AI Gateway in front of cloud model calls (logs, caching, limits).</li><li>AgentCore spike.</li><li>Connector webhooks (Queues).</li></ul> | Each item has its own acceptance check. The spike ends with a written recommendation. |

## Proposed Linear tickets (team Oryxa, project "Oryxa Desktop" unless noted)

These are proposals, not created yet. Sizes are rough (S ≈ 1 day, M ≈ 2–4 days, L ≈ a week). "A" marks tickets that need Session A's sign-off.

**M0: Ship-ready Mac**
1. **API: staging and production environments with a deploy workflow** (extends ORY-334), M.
   - `wrangler` envs, separate WorkOS environments and secrets.
   - A GitHub Actions deploy on Node 22.
   - A smoke test of `/health` and `/auth/me`.
2. **Mac: Developer ID signing, hardened runtime and notarization** (part of ORY-336), M.
   - `Entitlements.plist` with `allow-jit`, sidecar signing checked, an App Store Connect API key in CI.
   - Depends on the Apple Developer account.
3. **Mac: Keychain survives updates**, S.
   - Test that items saved by build N load in build N+1 with no prompt, and write down the one-time prompt when moving from ad-hoc signing.
   - Depends on 2.
4. **Mac: signed auto-updates from R2** (part of ORY-336), M.
   - Updater keys with an offline backup, `tauri-action` release workflow, `releases.oryxa.in`, stable and beta channels.
5. **API: logs, request IDs and alerts**, S.
   - Workers Logs, an error-rate alert, an Analytics Engine dataset for tool usage.

**M1: Tool contract and BYO credentials**

6. **Shared: tool manifest types and `GET /tools/manifest`** (A), M.
   - `packages/shared/src/tools.ts`, an empty manifest, tests in `apps/api/test`.
7. **API: tool tokens** (short-lived JWT, JWKS endpoint, key rotation), S.
8. **Mac: Keychain items for BYO providers** (A), S.
   - Extend `KEYRING_ACCOUNTS` for Bedrock (and any others A names), with Rust tests.
   - Write up the Bedrock setup: region, models, API key or profile.

**M2: Connectors** (ORY-354; split that issue into these)

9. **API: OAuth broker core**, L.
   - `/apps/*` routes, AES-GCM storage in `UserStore`, `state` that expires after 10 minutes.
   - Redirects to `oryxa://auth/apps` or the web URL from the allowlist; the manifest hand-off.
10. **Connector: Linear** (dynamic client registration, `/mcp/readonly` option, read allowlist), M.
11. **Connector: Google Calendar and Google's sensitive-scope verification**, M, plus calendar time for Google's review.
12. **Connectors: GitHub and Notion**, M.
13. **Connectors: revoke and delete on disconnect and on account deletion** (`clear()` already wipes `UserStore`), S.

**M3: Oryxa web tools**

14. **Tools Worker: MCP server with token auth and quotas**, M.
    - `apps/tools`, `createMcpHandler`, a service binding to `UserStore`, per-user caps.
15. **Tool: `web_fetch`** (size caps, redirects, HTML to Markdown, replaces Atlas's `fetchPage`), S.
16. **Tool: `web_browse` on Browser Run, with screenshots in R2**, M.
17. **Tool: `web_search`**, a provider spike, then the tool, M. Depends on open question 2.

**M4: Cloud agent host and web foundations** (project: new "Oryxa Web" or a milestone)

18. **Linux sidecar build and container image** (A), M.
    - `build-sidecar.ts --target`, a pinned Claude Code, a Dockerfile for Sandbox.
19. **Cloud host: `AgentRun` Durable Object with Sandbox and the WebSocket transport** (A), L.
20. **API: cookie sessions, the redirect allowlist and CORS for the web app**, M.
21. **Cloud workspaces: git clone through the GitHub connector, R2 snapshots**, M.

**M5: Background and scale**

22. **Scheduled cloud runs with Workflows, and opt-in encrypted BYO keys**, L.
23. **Tool: `sandbox_run`**, M.
24. **AI Gateway in front of cloud model calls**, S.
25. **Spike: the same image on AgentCore Runtime in a test AWS account**, M. Output: a recommendation.

## Risks

- **Custody of refresh tokens.** One leaked `APPS_TOKEN_KEY` exposes every user's connected apps.
  - Rotate the key with versioned encryption.
  - Keep the key only in Worker secrets.
  - Log no token material.
- **Prompt injection through tools.** Pages, mail and issues can tell the agent to exfiltrate data. Writes and folder-chat web calls go through approval (A); Oryxa tools strip active content and cap sizes.
- **Hosted tool costs** grow with use while inference is BYO. Caps from day one (D10).
- **Signing changes break the sidecar.** The hardened runtime without `allow-jit` crashes it (PR #28). M0 re-checks `status` on every signed build.
- **Updater key loss** strands every installed copy. Offline backup, with two people holding access.
- **Policy:** running Claude plan sign-ins in the cloud is blocked on ORY-351. Google's restricted scopes (Gmail) need CASA.
- **Platform churn:**
  - The Cloudflare Agents SDK has already deprecated `McpAgent`.
  - Claude Code and the Agent SDK change often.
  - Pin versions in the container image and in `bun.lock`, and run the sidecar's tests against each update.
- **Cold starts:** a Sandbox container takes seconds to start. The web app needs a "starting" state; keep warm containers for active users only if the numbers justify it.

## Open questions for Shubham

1. Who pays for hosted tool compute (browser, search, later sandboxes)? A free daily cap for everyone, with more on a paid plan?
2. Which search provider for `web_search` (for example Brave, Exa or Tavily)? Or rely on Claude Code's built-in WebSearch where the user's provider has it, and offer none otherwise? Its availability on Bedrock needs checking.
3. For scheduled cloud runs, may we store users' Anthropic or Bedrock keys server-side, encrypted and opt-in? Or must every run be started from a signed-in client?
4. Cloud runs on a Claude plan: wait for ORY-351, or ship web cloud runs as API-key and Bedrock only?
5. Domains: `api.oryxa.in`, `tools.oryxa.in`, `releases.oryxa.in`, `app.oryxa.in` (ORY-31 already sends sign-ups to `app.oryxa.in`). Are these right?
6. Intel Macs: support them (universal build, two sidecar targets) or Apple Silicon only?
7. Should Oryxa tools be usable from the user's own MCP clients (Cursor, plain Claude Code)? That needs a full OAuth server (`workers-oauth-provider`) instead of our short-lived tokens. Suggest later.
8. Cloud sandbox egress: confirm what outbound control Cloudflare Sandbox offers (allowlists). If it is weak, route model traffic through AI Gateway and add an egress proxy.
9. Data residency: should Durable Objects for EU users use the `eu` jurisdiction from the start? Changing it later means migrating data.
10. Enterprise BYO cloud: is there demand to run agents inside a customer's own AWS account? It decides whether the AgentCore spike (ticket 25) moves earlier.

## Sources

- Repo: `apps/api/src/{index,auth,limits,atlas,workos}.ts`, `apps/api/wrangler.jsonc`, `packages/local-agents/src/{index,confine,sidecar,events,claude-path}.ts`, `packages/local-agents/scripts/build-sidecar.ts`, `apps/desktop/src-tauri/{src/lib.rs,tauri.conf.json,tauri.macos.conf.json,capabilities/default.json}`, `.github/workflows/*.yml`; PRs #24 and #28; `docs/superpowers/specs/2026-12-13-connect-apps-plan.md`.
- Agent SDK 0.3.341 types (`node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts`): `McpHttpServerConfig` (`headers`, `tools`), `McpServerToolPolicy` (`always_allow`, `always_ask`, `always_deny`; `always_allow` is ignored on `sdk` servers but honoured on http and sse), `setMcpServers`, `mcpServerStatus` (`needs-auth`), `spawnClaudeCodeProcess` (to run Claude Code "in VMs, containers, or remote environments").
- Cloudflare Containers pricing and instance types: https://developers.cloudflare.com/containers/platform/pricing/
- Containers and Sandboxes GA: https://developers.cloudflare.com/changelog/post/2026-04-13-containers-sandbox-ga/
- Sandbox limits: https://developers.cloudflare.com/sandbox/platform/limits/
- Running Claude Code on a Sandbox: https://developers.cloudflare.com/sandbox/tutorials/claude-code/ and https://developers.cloudflare.com/sandbox/get-started/build-a-coding-agent-runner/
- Browser Run (Browser Rendering) pricing: https://developers.cloudflare.com/browser-run/pricing/
- Agents SDK MCP servers (`createMcpHandler`, `McpAgent` deprecated): https://developers.cloudflare.com/agents/model-context-protocol/apis/agent-api/ and https://developers.cloudflare.com/agents/model-context-protocol/guides/remote-mcp-server/
- Claude Code on Amazon Bedrock: https://code.claude.com/docs/en/amazon-bedrock
- AgentCore pricing: https://aws.amazon.com/bedrock/agentcore/pricing/
- AgentCore Runtime sessions (8 hours, 15-minute idle): https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/runtime-sessions.html and https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/runtime-lifecycle-settings.html
