# Agent runtime: bring your own agents and subscriptions

Status: draft for Shubham, 2026-12-13. Session A of two. Session B plans infrastructure and tools, in its own doc. Plan only: no code ships with this doc, and UI comes in a later plan.

**Priority (Shubham, 2026-12-13):** the native macOS app comes first. A decent web app comes second. The plan must support the web app, but must not block or complicate the Mac path.

## Summary

- **One runtime, two hosts.** The agent runtime stays in TypeScript. On the Mac it runs in the existing sidecar (`oryxa-agent`). For the web, the same code runs as a host process in a cloud container that Session B provides. The protocol is the same in both places; only the transport differs (stdio on the Mac, WebSocket for the web).
- **Users bring the agent and the model access; we don't pay for inference.** An *agent* is the program that runs the loop and its tools: Claude Code, Codex or any ACP agent. *Model access* is what pays for the model calls: a Claude plan, an Anthropic API key, Bedrock, Vertex, a ChatGPT plan, an OpenAI or Gemini key. The runtime keeps the two apart.
- **Three drivers, not one.** Claude Code runs through the Agent SDK, as today, because that gives us the deepest control. Codex runs through its app-server, the only sanctioned way to use a user's ChatGPT plan in a third-party app. Every other agent runs through ACP.
- **Subscriptions follow each vendor's rules.**
  - A Claude plan needs Anthropic's approval (ORY-351). Until then, release builds use an Anthropic key, Bedrock or Vertex.
  - A ChatGPT plan is allowed through Sign in with ChatGPT.
  - A consumer Google login is not allowed, so Gemini needs a key.
- **The Mac comes first.** First, harden what ships today: two leaks remain after ORY-331 and ORY-332. Then refactor the runtime behind a driver interface, add warm sessions, more ways to pay, and signing-safe secrets. After that come more agents.
- **The web comes after the Mac is ready to launch.** The Mac work keeps the web possible: a transport-agnostic protocol checked with Zod, a runtime core with nothing Tauri-only in it, and credentials referred to by name. The cloud host itself is built last.
- **Tools reach the runtime only as MCP servers.** Session B decides where tools run and how they're reached. The runtime decides when a tool call needs the user's approval.

## Where we are today

| Piece | Today | Gap this plan closes |
|---|---|---|
| Sidecar | `packages/local-agents/src/sidecar.ts`: JSON lines over stdin and stdout. Each `ask` starts a fresh `query()` with `resume`, which means a new Claude Code process for every turn. `status` and `usage` each start one too (`idle()`). | The first token is slow, and every status check costs a process. Only one agent, Claude Code. |
| Lock-down | `index.ts` `workspaceOptions`: `settingSources: []`, `strictMcpConfig`, empty plugins, skills and agents, a `PreToolUse` hook plus `canUseTool` running `confine.ts`, and the Bash sandbox (no network, writes only inside the folder) in ask mode. | The user's Claude Code **auto memory** still loads into the system prompt: `settingSources` doesn't control it, and we don't set `CLAUDE_CODE_DISABLE_AUTO_MEMORY`. A command the user approves can still **read** outside the folder (#35). Both are leftovers of ORY-332 and ORY-331. |
| Protocol | `packages/shared/src/agent.ts`: plain TypeScript types with no runtime check, and no version or handshake. Errors are free text. | It isn't safe to send over a network yet, and it can't describe more than one agent. |
| Model access | Claude Code's own sign-in, or an Anthropic key from the Keychain sent on each request (`apiKey`) and passed in as `ANTHROPIC_API_KEY`. | No Bedrock, Vertex, Foundry or gateway. The plan path isn't gated for release (ORY-351). |
| Secrets | Rust `lib.rs` holds a fixed allowlist of two Keychain items: `refresh_token` and `anthropic_api_key`. | Doesn't scale to more credentials. Ad-hoc signing brings the Keychain prompt back on every build (ORY-336). |
| Sessions | Claude Code's own session store under `~/.claude/projects`, filtered by the `oryxa` tag (`events.ts` `toSessions`). | Specific to one agent. A chat whose first turn never ends stays untagged and out of the list. |
| Cloud | Atlas: a Mastra agent on Workers, paid on our key, on hold (`apps/api/src/atlas.ts`). | Atlas has no files and no shell, and it isn't BYO. There's no cloud runtime for the web. |
| Finding the CLI | `claude-path.ts`: `Bun.which` over `PATH` plus four install folders. | Covers Claude only. Apps opened from Finder don't get the user's shell `PATH`. |

## Terms

| Term | Means | Examples |
|---|---|---|
| **Agent** | The program that runs the loop and owns the built-in tools | Claude Code, Codex, Gemini CLI, OpenCode, Goose |
| **Model access** | What pays for the model calls | Claude plan, Anthropic key, Bedrock, Vertex, Foundry, LLM gateway; ChatGPT plan, OpenAI key; Gemini key |
| **Driver** | The runtime's adapter for one family of agents | `claude` (Agent SDK), `codex` (app-server), `acp` (any ACP agent) |
| **Host** | Where the runtime process lives, and its transport | Mac: the sidecar, over stdio. Cloud: a container, over WebSocket |
| **Chat** | Oryxa's conversation; it points to one agent session | `{ chatId, agent, sessionId, cwd }` |

## Architecture

### Mac (first)

```
Oryxa.app
 ├─ Rust (Tauri)       Keychain, deep links (oryxa://), window, sidecar process
 ├─ Webview (React)    UI; talks to the sidecar through lib/native/agent.ts
 └─ oryxa-agent        Bun sidecar = runtime core + Mac host (stdin/stdout, protocol v2)
      ├─ claude driver ── Agent SDK, stdio ───────▶ user's `claude` ─▶ Anthropic / Bedrock / Vertex / gateway
      ├─ codex driver  ── app-server, stdio ──────▶ user's `codex`  ─▶ OpenAI (key, or ChatGPT plan via SIWC)
      ├─ acp driver    ── ACP JSON-RPC, stdio ────▶ `gemini`, `opencode`, … ─▶ the user's own keys
      └─ every driver  ── MCP over HTTPS ─────────▶ Session B's tool servers (optional)
```

### Web (second)

```
Browser (same React UI)
   └─ WSS, protocol v2 ─▶ Worker + Durable Object (Session B: auth, routing, replay buffer)
                            └─▶ container (Session B) running oryxa-agent-host = the same runtime core
                                  └─ claude driver ─▶ Claude Code bundled with the SDK
                                        └─▶ egress proxy (Session B) adds the user's key ─▶ Anthropic / Bedrock
```

### Layers inside the runtime

| Layer | What it does | Today's code it grows from |
|---|---|---|
| **Host** | Transport, framing, handshake, process lifetime. `MacHost` (stdio) and `CloudHost` (WebSocket) | `sidecar.ts` stdin loop |
| **Session manager** | One entry per open chat: state machine, warm process, queue of turns, idle close, caps | `running`, `approvals` maps in `sidecar.ts` |
| **Drivers** | `ClaudeDriver`, `CodexDriver`, `AcpDriver`, each mapping its agent's events to `AgentEvent` | `index.ts`, `events.ts` |
| **Policy** | Folder confinement, access level, approval rules for built-in and MCP tools, spend limits | `confine.ts`, the hook and `canUseTool` in `index.ts` |
| **Stores** | Chat index, credentials (resolved by the host), long-term memory | `toSessions` (tag filter) |
| **Protocol** | Zod schemas, version, capability exchange | `packages/shared/src/agent.ts` |

The core imports nothing from Tauri and nothing that touches the Keychain. Anything only the Mac can do (Keychain, the folder picker, Finder) stays in Rust or the webview, and reaches the runtime as values in requests. That one rule is what lets the web reuse the core later.

## Decisions

Each decision names the options, the pick, and what it costs.

### D1. One TypeScript runtime, hosted twice

- **Options:**
  1. Keep the runtime in the Bun sidecar and add a cloud host (picked).
  2. An ACP client in Tauri's Rust side, the suggestion in ORY-342.
  3. A different runtime on each platform.
- **Why:**
  - The Agent SDK is TypeScript. Our lock-down lives in its hooks and `canUseTool`.
  - The web needs the same code in a Linux container, and Rust inside Tauri can't run there.
  - Option 2 would split agent logic across two languages, and drop the Claude features we already ship: fork, usage, context, suggestions and session tags.
- **Cost:** a ~110 MB sidecar (ORY-347). Shrinking it stays a separate task. Bun runs in both hosts, so no Node port is needed.

### D2. Three drivers: Agent SDK for Claude, app-server for Codex, ACP for everyone else

- **Options:**
  1. Everything over ACP, with Claude through `claude-agent-acp`.
  2. A native driver for every agent.
  3. A hybrid (picked).
- **Why:**
  - **Claude:** ACP would cost us the hooks, `canUseTool`, `settings`, `sandbox`, `sessionStore`, `forkSession`/`resumeSessionAt`, `getContextUsage`, the usage call and session tags. Those features are the product today.
  - **Codex:**
    - Its app-server is a JSON-RPC protocol over stdio.
    - It takes an external ChatGPT-plan token (`chatgptAuthTokens`, or the `openai_chatgpt_plan` provider with `ACCESS_TOKEN`), which is how Sign in with ChatGPT works.
    - It has typed approvals (`item/commandExecution/requestApproval`, `item/fileChange/requestApproval`) and sandbox policies (`readOnly`, `workspaceWrite`).
    - `codex-acp` stays the fallback.
  - **ACP:** one client reaches 50+ registry agents: Gemini CLI natively, and OpenCode, Goose, Copilot CLI, Cursor, Kiro and more. The coverage is wide but shallow.
- **Cost:** three drivers to maintain. Each declares its capabilities (D9), so features missing in shallow drivers just switch off.

### D3. Model access is separate from the agent, and the vendor's rules set the defaults

| Agent | Model access we offer | Rule |
|---|---|---|
| Claude Code | Anthropic key, Bedrock, Vertex, Foundry, gateway (`ANTHROPIC_BASE_URL`) | Fine for third parties. |
| Claude Code | The user's Claude plan, through their own Claude Code sign-in | "Unless previously approved, Anthropic does not allow third party developers to offer claude.ai login or rate limits for their products, including agents built on the Claude Agent SDK." **Dev builds only, until ORY-351 is approved.** |
| Codex | OpenAI key; ChatGPT plan through **Sign in with ChatGPT** (SIWC) | SIWC terms, effective 2026-11-04: "Requests must originate from the user's local runtime or a remote runtime only that user controls", and the plan must be usable "without paying you". **Allowed on the Mac** once we have a client ID. |
| Gemini CLI, Antigravity | Gemini API key or Vertex only | Google's terms forbid reaching Gemini Code Assist from third-party software through a consumer login, and Google has suspended accounts for it. **Never drive these with the user's Google sign-in.** |
| Other ACP agents | Whatever the agent's own keys are | We pass env vars and never handle their logins. |

- **Release gate:** a build flag, `allowClaudePlan`, set from ORY-351's outcome. With it off, the Claude driver only reports `billing: "plan"` as a reason to ask for a key.
- **Cost:** release users without an Anthropic key can't use Claude until ORY-351 is approved. Codex through SIWC is the only subscription path we can ship on day one.

### D4. Secrets: Rust reads them, the runtime gets them per request, children get them through env

- **Mac:**
  - Rust keeps every secret in the Keychain.
  - `KEYRING_ACCOUNTS` becomes a validated namespace, for example `cred:anthropic:key` or `cred:openai:siwc-refresh`, instead of a fixed list of two.
  - The webview reads a secret only when it sends a request, as `askLocalAgent` does today. The runtime passes it to the agent through env, never `argv`, never logs, never the `status` event.
  - The runtime never touches the Keychain itself, so a hardened, notarized build needs no Keychain entitlement in the sidecar.
- **Cloud:**
  - The browser never holds a provider key. A request carries only `credential: { ref }`.
  - Session B's vault stores keys encrypted in `UserStore`, and its egress proxy adds them to outbound calls. The container gets `ANTHROPIC_BASE_URL` pointing at the proxy and a placeholder key. This is the proxy pattern Anthropic's hosting guide recommends.
- **SIWC tokens:**
  - The OAuth flow reuses `runOAuth`'s PKCE pattern on a new deep link, `oryxa://providers/openai/callback`. Rust's `is_auth_url` filter widens to accept it.
  - The refresh token lives in the Keychain. The app refreshes the access token and sends it with each ask.
- **Cost:** a secret crosses the stdin pipe on each request. That pipe is private to the two processes, and we accept it, as today.

### D5. Confinement in layers, with a level each agent reports

- **Claude** gets four layers, strongest first:
  1. **Claude Code's own settings**, through the `settings` option (the `--settings` flag tier):
     - `blockReadsOutsideWorkingDirectories: true` and `blockWritesOutsideWorkingDirectories: true`. "No allow rule lifts it." With the sandbox on, sandboxed shell commands are also refused reads outside the folder.
     - In ask mode, `sandbox.filesystem.denyRead: ["~"]` plus `allowRead: [<folder>]`, as a backup for Bash. This closes the read gap #35 left open.
     - `credentials.preset` stays `"standard"`, so the credential stores in their usual places (SSH, AWS, gcloud, Claude Code's sign-in files) are hidden from commands.
     - **Folder rule:** the runtime refuses a folder that is the home folder, or contains one of those stores. `allowRead` beats `denyRead`, so `allowRead: [<folder>]` would otherwise open them again.
     - **Not covered:** the macOS Keychain. An approved command could run `security` to ask the Keychain for an item. macOS then asks the user before handing it over, and the approval card shows the exact command, but no Oryxa layer blocks it. Listed under Risks.
  2. **Our `PreToolUse` hook and `canUseTool`** (`confine.ts`). They stay as defence in depth, and they're the approval gate.
  3. **`CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`** in env. It stops the user's per-folder memory loading. `strictMcpConfig: true` already keeps claude.ai connectors out.
  4. **Managed policy on the Mac.** We keep it: IT's MDM or managed settings still apply, and that is correct.
- **Codex:** `sandboxPolicy` maps from access. Read-only maps to `readOnly` with read roots limited to the folder. Ask maps to `workspaceWrite` with `writableRoots: [folder]` and no network. Every approval request becomes an `approval` event.
- **ACP agents:**
  - Their file and terminal calls through ACP's `fs/*` and `terminal/*` methods go through `checkToolCall`.
  - Their built-in tools don't go through us. They're confined only by the agent's own sandbox flags and by the `session/request_permission` calls we answer.
  - They report `confinement: "agent"`. Read-only, with every permission asked, is their default.
- **Cost:** only Claude is fully enforced by Oryxa. The level is in the protocol, so a later UI can say so plainly.
- **Residual gaps** (from #6):
  - a symlink swapped between check and read (TOCTOU);
  - hard links to files outside the folder;
  - searches over the whole folder walking into symlinked folders. Claude Code's Glob and Grep skip them today, but nothing of ours enforces it.

  The Claude Code settings in layer 1 narrow these, because Claude Code checks at the moment of access. We don't claim to close them.

### D6. Transcripts stay in each agent's store; Oryxa keeps a thin chat index

- **Options:**
  1. Copy every transcript into our own store.
  2. Keep the agent's store and add an index (picked).
  3. Use the tag filter only, as today.
- **Why:**
  - Each agent already saves and resumes its own sessions: Claude's JSONL files, Codex threads, ACP `session/load`.
  - Copies drift, and every agent's resume needs its native format anyway.
  - The tag filter only works for Claude.
- **The index:**
  - One JSON file in the app's data folder, which Tauri passes to the sidecar in env.
  - Each entry is `{ chatId, agent, sessionId, cwd, title, updated, archived }`.
  - It's written when a turn starts, not after it ends, which fixes the `ponytail:` gap in `sidecar.ts` where a chat whose first turn never ends stays untagged.
  - On the web, the index lives in Session B's storage behind the same interface.
- **Migration:** existing `oryxa`-tagged Claude sessions are imported into the index the first time the new runtime starts.
- **Cost:** a second source of truth for titles. The rule: the index wins, and renames are also written to the agent where it supports them.
- **Kept on purpose:** Oryxa's Claude chats still show in `claude --resume`, per decision 1 of 2026-12-12. Moving them under an Oryxa-only `CLAUDE_CONFIG_DIR` is open question 5.

### D7. Warm sessions instead of a process per turn

- **Today:** each turn runs `query({ prompt: string, resume })`. That starts Claude Code, loads the transcript, answers and exits.
- **Picked:** each open chat keeps one `Query` in streaming-input mode (`streamInput`), and each turn is a message on it.
  - `status` and `usage` run on a warm process instead of starting one (`idle()` goes away).
  - Idle chats close after 10 minutes.
  - At most 3 warm chat processes on a Mac.
  - On the live process, a model change uses `setModel`, and an effort change uses `applyFlagSettings({ effortLevel })`.
  - A change to access, folder or credential closes the process and starts a fresh one. The lock-down, the tools and the process's env (including `ANTHROPIC_API_KEY`) are all fixed at start.
- **A spare process (`prewarm()`, alpha):** only if RT-8's measurements show it pays.
  - A spare fixes its env, hooks, `canUseTool`, tools and MCP servers when it starts. A claim can only add the folder, the model and three named env vars; `ANTHROPIC_API_KEY` isn't one of them.
  - So one spare serves one combination: read-only access with the current credential, the most common one.
  - Our hook and `canUseTool` must look up the chat's folder when they're called, instead of capturing it when the options are built (today's `workspaceOptions` captures it).
  - Signing out or changing the credential closes the spare.
- **Memory:** the SDK puts a *parked, idle* process at about 230–260 MB. A working chat uses more, and grows with the length of the session. RT-8 measures the real figure before the cap is settled.
- **Cost:** more memory while chats are open, and a lifecycle to manage: crash restart, a turn queued while one runs, and the Mac sleeping. The state machine:

```
starting → ready ⇄ running ⇄ waiting_for_user (approval)
              ↘ closing (idle, folder or access change, sign-out) → closed
running → error → ready (the process is restarted on the next turn)
```

### D8. Memory: Oryxa's own, given to every agent as a tool

- **Options:**
  1. Use Claude Code's auto memory.
  2. Oryxa's own memory, exposed as an MCP server (picked).
- **Why:**
  - Claude Code's memory is per folder, works for Claude only, and is shared with the user's own CLI, which is today's leak.
  - An Oryxa memory server works with all three drivers: in process for Claude (`createSdkMcpServer`), and a local MCP endpoint the runtime serves for Codex and ACP.
- **Storage:** local first, in the app's data folder. Session B syncs it later. This replaces ORY-337's plan of keeping Atlas memory in a Durable Object: the same idea, but no longer limited to Atlas.
- **Cost:** we write and test the memory tools (remember, recall, forget, list), and the model has to choose to use them.

### D9. Protocol v2: versioned, checked, any transport, only additions

- The shapes stay those of `agent.ts`. Zod schemas join them, so both hosts check every line they receive: the cloud host because it faces a network, the Mac host as cheap insurance.
- Each event gets a `seq` number from the host, so a WebSocket that reconnects can ask to replay from the last one it saw.
- v1 clients keep working: every new field is optional, and a missing `agent` means `claude`.

```ts
// New first request on any transport, and its answer.
| { type: "hello"; id: string; protocol: 2; client: "desktop" | "web" }
| { id: string; type: "ready"; protocol: 2; runtime: string; agents: AgentInfo[] }

type AgentId = "claude" | "codex" | `acp:${string}`;
type AgentInfo = {
  id: AgentId; name: string; installed: boolean; version?: string; tooOld?: boolean;
  access: ModelAccessKind[];              // what it can bill to on this host
  caps: { stream; approvals; fork; history; rename; usage; context; suggestions; models; effort: boolean };
  confinement: "oryxa" | "agent" | "none"; // D5
};
type ModelAccessKind = "claude-plan" | "anthropic-key" | "bedrock" | "vertex" | "foundry" | "gateway"
  | "chatgpt-plan" | "openai-key" | "gemini-key" | "agent-own";

// "ask" gains (apiKey stays, as v1)
agent?: AgentId;
credential?: { kind: ModelAccessKind; secret?: string; ref?: string; env?: Record<string, string> };
//   Mac: secret (from the Keychain); cloud: ref only. env carries non-secret settings (AWS_REGION, ANTHROPIC_BASE_URL, …).
budgetUsd?: number;                       // the chat's spending limit, for key users (enforced by the runtime, see RT-11)
chatId?: string;                          // the index entry (D6)

// "approval" gains, and "approve" gains a decision (allow: boolean stays, as v1)
choices?: ("allow" | "allowForChat" | "deny")[];
decision?: "allow" | "allowForChat" | "deny";
// "tool" gains
source?: "builtin" | "mcp"; server?: string; readOnly?: boolean;
// "error" gains
code?: "not_installed" | "too_old" | "signed_out" | "bad_credential" | "rate_limited" | "budget"
     | "sandbox_unavailable" | "agent_crashed" | "policy" | "internal";
// "done" gains
costUsd?: number;                         // this turn only: the change in the SDK's total_cost_usd, which counts from query() start
// every event, on the cloud transport
seq?: number;
```

- Spending limits are the runtime's job, not `maxBudgetUsd`'s. In a warm session, `maxBudgetUsd` is fixed when the process starts and counts everything since then. Instead, the runtime adds up each turn's `costUsd` and stops the turn (`interrupt`, error code `budget`) once the chat's limit is passed. `maxBudgetUsd` stays as a hard ceiling per process.

- `allowForChat` maps to Codex's `acceptForSession`, to ACP's permission options, and for Claude to a session-scoped `PermissionUpdate`. Whether any UI offers it is the UI plan's call.

### D10. Tools: MCP is the only way in; Session B owns where tools run, and the runtime owns approvals

- **The runtime's side:**
  - Built-in tools stay per agent, and the access level decides them.
  - Remote tools arrive as MCP servers over Streamable HTTP, attached per turn:
    - Claude: `query.setMcpServers` on the warm process (D7). It goes over the control channel, so tokens never reach the command line, which is how the connect-apps plan avoids `ps`. Servers that must exist from the first message can go in the `mcpServers` option instead. Its default delivery (`'initialize'`) also keeps them off the command line, but needs Claude Code 2.1.326 or newer (RT-4's minimum).
    - ACP: the `mcpServers` of `session/new`.
    - Codex: `mcp_servers` config overrides.
  - Tool names stay `mcp__<server>__<tool>`.
- **Approval policy** (from ORY-354's plan):
  - Read tools on the registry's allowlist run without asking.
  - Every other MCP call is an `approval` event showing the server, the tool and the exact input.
  - No answer means deny.
  - Tool output is untrusted text, and is never a reason to skip a card.
- **Session B's side (assumed, see the contract below):** where tools run, the OAuth broker and tokens, the tool registry with its metadata, and the sandbox for cloud code execution.
- **Cost:** a tool that isn't MCP has to be wrapped by Session B before an agent can use it.

### D11. Local and cloud are split by where the work happens

|  | Local agent (Mac) | Cloud agent (web; later also the Mac) |
|---|---|---|
| Runs on | The user's Mac, in their folder | A container from Session B, in a cloud workspace (a git clone or uploaded files) |
| Agents | Claude, Codex, ACP agents | Claude first (bundled with the SDK). Codex later |
| Model access | Everything in D3, including subscriptions as allowed | API credentials only: Anthropic key, Bedrock, Vertex. Claude plans never; ChatGPT plan is open question 6 |
| Secrets | Keychain → request → env | Vault → egress proxy. Never in the container |
| Transcripts | The agent's local store | `SessionStore` adapter → Session B's storage. This is the "hybrid" pattern in Anthropic's hosting guide |

- **Atlas:**
  - Atlas stays on hold.
  - It's a different runtime (Mastra, no files, no shell) paid on our key, which is the opposite of BYO.
  - Once the cloud host ships, `/agents/atlas/chat` either goes away or becomes a small trial on our key (open question 7).

### D12. Keep driving the user's installed Claude Code on the Mac

- **Options:**
  1. Keep using the user's install, through `pathToClaudeCodeExecutable` (picked for now).
  2. Bundle the native Claude Code binary that the SDK ships.
- **Why:** bundling adds roughly 200–300 MB to the app, and users signed in to Claude Code already have it.
- **Cost:**
  - Key-only users must still install Claude Code.
  - Version skew: the SDK's options need a recent Claude Code. `status` gets a minimum version, `tooOld`, and the error code `too_old`.
  - If ORY-351 isn't approved, most release users are key users, and bundling looks better. That's open question 2.

## Contract with Session B

**Session A defines:**
- the protocol (D9),
- the host process that runs inside a container: `oryxa-agent-host`, one Bun program that reads protocol lines from a WebSocket or stdio,
- when the runtime attaches MCP servers and asks for tokens,
- approval rules,
- the `SessionStore` and chat index interfaces.

**What Session A assumes about Session B.** If any of these is wrong, these sections change: Architecture › Web, D4, D10, D11 and M4.

1. **Cloud host placement:** one isolated container or sandbox per user (or per session), on Linux, with:
   - Bun or Node 22, and room for the bundled Claude Code (the SDK guide suggests 1 GiB RAM, 5 GiB disk and 1 CPU per agent);
   - a writable workspace folder;
   - outbound HTTPS only, through an egress proxy.
   It doesn't matter to A whether this is Cloudflare Containers, the Sandbox SDK or AWS.
2. **Routing:**
   - A Worker authenticates the browser with the existing WorkOS check (`requireAuth`).
   - A Durable Object per session relays protocol lines to the host, and keeps a short replay buffer keyed by `seq`.
3. **Credentials:**
   - BYO keys are stored encrypted (`UserStore`, with a key such as `APPS_TOKEN_KEY` in ORY-354).
   - The egress proxy adds them for `api.anthropic.com` and Bedrock or Vertex endpoints.
   - The host refers to a credential only by `ref`.
4. **Storage:**
   - An endpoint that implements `SessionStore`: `append`, `load`, `listSessions`, `listSubkeys`, `delete`, with `uuid` as the idempotency key.
   - A chat index per user, and memory sync (D8).
5. **Tools:**
   - Remote tools are MCP servers over Streamable HTTP at stable URLs, with short-lived bearer tokens from an API route (ORY-354's `POST /apps/tokens`).
   - A registry endpoint returns each tool's `readOnly` flag and display label.
   - Cloud code execution happens inside the agent's own container, so nothing runs code outside it.
6. **AWS:** Bedrock appears to A only as one kind of model access, `bedrock` with region and credentials. If B hosts compute on AWS, A doesn't change.

## Mac specifics (first target)

- **Signing and notarization (ORY-336):**
  - The notarized build needs the hardened runtime.
  - The Bun sidecar then needs `com.apple.security.cs.allow-jit`, or it crashes at start (`SharedArrayBuffer is not defined`, #28). It may also need `allow-unsigned-executable-memory`, to be measured.
  - The user's `claude`, `codex` and `gemini` are separately signed programs we start. The hardened runtime limits our own process, not theirs.
  - Done when a notarized build answers `status` and runs an approved Bash command in the sandbox.
- **Keychain:**
  - Only Rust touches it.
  - With a stable Developer ID, the per-build prompt goes away. Until then, every ad-hoc build asks again.
  - Claude Code keeps its own sign-in in its own Keychain item; we never read it.
- **Privacy prompts (TCC):**
  - When the agent reads `~/Documents`, `~/Desktop` or `~/Downloads`, macOS asks on behalf of Oryxa (the responsible process), even though a child process does the reading.
  - Check this with a notarized build. An unstable signature can make macOS ask again.
- **Finding CLIs:**
  - Ask the user's login shell for its `PATH` once (`$SHELL -lc 'printf %s "$PATH"'`, with a 2-second timeout), then add the known install folders.
  - This replaces `findClaude` with a `findCli(name)` that every driver uses.
- **Updates:**
  - The sidecar ships inside the app bundle, so the app and the runtime always speak the same protocol version.
  - Users' CLIs update on their own schedule, so each driver checks a minimum version.
  - The `hello`/`ready` handshake catches a mismatch between the app and the runtime in development.
- **Memory and battery:** at most 3 warm processes, plus a spare only if it pays (D7). The Mac sleeping closes warm processes; the next turn starts them again.

## Web specifics (second target, kept unblocked)

- **What the web needs from this plan:**
  - D1's rule that the core is free of Tauri.
  - D9's checked protocol with `seq`.
  - D4's references to credentials.
  - D6's chat index behind an interface.
  - D11's split.
  - All of these land in M0–M1 as part of the Mac work, at little extra cost.
- **What the web doesn't get:**
  - local folders, local CLIs, Claude plans, the Keychain;
  - a bridge from a browser into a local sidecar on the user's Mac. That's out of scope for this plan.
- **Client side:**
  - `lib/native/agent.ts` is today the only seam between the UI and the runtime.
  - The web gets a module with the same functions over WebSocket.
  - Choosing between the two is the UI plan's business.

## Milestones

Ordered for the Mac first. Each milestone ends with the install-and-check on Shubham's Mac, as every desktop slice does.

| # | Milestone | Target | Ends when |
|---|---|---|---|
| **M0** | Harden what ships | Mac | Auto memory is off. Bash can't read outside the folder. `hello`/`ready` and Zod checks are in. The ORY-351 gate is in place. A notarized test build runs the sidecar. |
| **M1** | Runtime core and the Claude driver | Mac | Today's behaviour runs through `ClaudeDriver` behind the driver interface, with warm sessions, the chat index, more ways to pay (key, Bedrock, Vertex, Foundry, gateway), Keychain namespaces and spend limits. |
| **M2** | Bring your own agents | Mac | Codex runs through app-server on an OpenAI key and, with a SIWC client ID, on a ChatGPT plan. Gemini CLI and one more ACP agent run with their own keys. Every agent reports its capabilities and confinement. |
| **M3** | Tools contract | Mac (Claude part parallel with M2) | Remote MCP servers from Session B attach per turn with registry-driven approvals, and Oryxa memory works as an MCP server. Claude first; Codex and ACP as soon as their M2 drivers land. |
| — | **Mac launch-ready** | | M0–M2 done, ORY-336 notarized, ORY-351 decided. |
| **M4** | Cloud host | Web | The same core runs in Session B's container behind a WebSocket: Claude on API credentials, `SessionStore` into Session B's storage, chats listed from the cloud index. |
| **M5** | Later | Both | The Mac app also uses cloud agents (long tasks while the laptop sleeps), Codex in the cloud, subagents under the same lock-down, Windows and Linux sandboxing. |

M3's Claude part depends only on Session B's broker (ORY-354) and M1, and can slip without touching M0–M2. Its Codex and ACP parts follow RT-13 and RT-15. M4 starts only once the Mac is launch-ready, unless Session B's containers are ready earlier and someone is free.

## Proposed Linear tickets

Project "Oryxa Desktop", team ORY. IDs come when they're filed. Sizes: S is a day or less, M is 2–4 days, L is 1–2 weeks.

| Ticket | Milestone | Size | Depends on | Done when |
|---|---|---|---|---|
| **RT-1** Close ORY-332's leftover: turn off the user's auto memory | M0 | S | — | `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` is set for every query, and a sidecar test checks the env that reaches Claude Code. |
| **RT-2** Close ORY-331's leftover: Claude Code's own read and write limits, plus sandbox read limits for Bash | M0 | M | — | `blockReads/WritesOutsideWorkingDirectories` and `filesystem.denyRead`/`allowRead` reach `--settings` (test). The home folder, and any folder holding a credential store, is refused (test). On a Mac, an approved `cat` of a file outside the folder fails, and one inside works. |
| **RT-3** Protocol v2 groundwork: Zod schemas, `hello`/`ready`, error codes, the optional `seq` field | M0 | M | — | Both ends check every line. v1 messages still pass. Unknown lines are dropped with a log, not a crash. `seq` is in the schema; the Mac host leaves it unset, and RT-19 fills it. |
| **RT-4** Minimum Claude Code version | M0 | S | RT-3 | `status` reports `tooOld` below the minimum, and an ask returns `too_old`. |
| **RT-5** Release gate for Claude plans (ORY-351) | M0 | S | — | With `allowClaudePlan` off, a plan-only setup counts as "needs a key", and asks don't run on the plan. |
| **RT-6** Notarization-ready sidecar (runtime part of ORY-336) | M0 | M | ORY-336 certificate | Entitlements file committed. A notarized build answers `status`, streams a turn and runs a sandboxed command. Privacy prompts noted. |
| **RT-7** Runtime core: driver interface, session manager, policy module; `ClaudeDriver` from today's code | M1 | L | RT-3 | No behaviour change. Every existing test passes, moved where needed. The core imports nothing from Tauri. |
| **RT-8** Warm sessions | M1 | L | RT-7 | Streaming input per chat, idle close, a cap of 3. Model through `setModel` and effort through `applyFlagSettings` on the live process; access, folder or credential changes restart it. `status`/`usage` reuse a warm process. The PR records first-token time and peak memory per working chat, before and after, and says whether a `prewarm` spare pays for itself (D7). |
| **RT-9** Chat index, and import of tagged sessions | M1 | M | RT-7 | The list comes from the index. A chat whose first turn never ends still appears. Existing chats survive the upgrade. |
| **RT-10** Model access for Claude: Bedrock, Vertex, Foundry, gateway; Keychain namespaces in Rust | M1 | M | RT-7 | Each kind starts a turn with only env (no argv). `status` names the provider. The Rust allowlist accepts `cred:<provider>:<name>` and nothing else (test). |
| **RT-11** Spend guardrails for key users | M1 | S | RT-8 | `done.costUsd` is the turn's own cost (the change in `total_cost_usd`). The runtime adds turns up per chat and interrupts with `budget` past `budgetUsd`. A test covers several turns on one warm process. |
| **RT-12** `findCli` from the login shell's PATH | M2 | S | RT-7 | Finds `claude`, `codex` and `gemini` in an app opened from Finder. Times out safely. |
| **RT-13** Codex driver over app-server | M2 | L | RT-7, RT-12 | Read-only and ask access map to sandbox policies. Approvals map to `approval` events. History, fork and interrupt work. OpenAI key only. |
| **RT-14** Sign in with ChatGPT | M2 | M | RT-10, RT-13, a client ID | OAuth through `oryxa://providers/openai/callback`: Rust's `is_auth_url` filter accepts that link (test). The refresh token lives under a `cred:` Keychain name, the access token is sent per ask, and refresh is handled. |
| **RT-15** ACP driver (folds in ORY-342) | M2 | L | RT-7, RT-12 | Gemini CLI on a Gemini key and one more registry agent can chat, ask for permissions and stop. ACP `fs/*` calls are confined. Each reports `confinement: "agent"`. Google sign-in is refused. |
| **RT-16** Remote MCP servers per turn, for Claude | M3 | M | RT-8, Session B's broker | Servers from Session B attach through `setMcpServers` with short-lived tokens. Nothing sensitive appears in `ps`. The tool event carries `source` and `server`. |
| **RT-16b** Remote MCP servers for Codex and ACP | M3 | S | RT-16, RT-13, RT-15 | The same servers reach Codex (config overrides) and ACP agents (`session/new`). |
| **RT-17** Approval rules for MCP tools from the registry | M3 | M | RT-16 | Allowlisted read tools run. Everything else waits for a card. No answer denies. |
| **RT-18** Oryxa memory server (reframes ORY-337) | M3 | M | RT-7; RT-13 and RT-15 for those drivers | remember, recall, forget and list, stored in the app's data folder. Works with Claude first, then with each driver as it lands. |
| **RT-19** Cloud host: `oryxa-agent-host` over WebSocket | M4 | L | RT-7, Session B containers | The same core in a container. `seq` replay works after a reconnect. Per-tenant `CLAUDE_CONFIG_DIR`, `settingSources: []`, auto memory off. Credentials through the proxy. |
| **RT-20** `SessionStore` and chat index on Session B's storage | M4 | M | RT-19, Session B storage | A cloud chat resumes after its container is recycled. |
| **RT-21** Retire Atlas or turn it into a trial | M4 | S | RT-19, open question 7 | `/agents/atlas/chat` is gone, or limited to a trial on our key. |

ORY-347 (sidecar size) stays as it is: measure after RT-6, because the entitlements and minify settings change the binary.

## Risks

| Risk | Effect | What we do |
|---|---|---|
| Anthropic doesn't approve plan sign-in (ORY-351) | Release users need a key, Bedrock or Vertex | RT-5 ships the gate early. D12 and open question 2 weigh bundling Claude Code. |
| Codex app-server's external-token auth is marked experimental | SIWC may break with a Codex update | Pin a minimum Codex version. Fall back to an OpenAI key, or `codex-acp`. |
| A user's own CLI updates and changes behaviour | Turns fail in the field | Minimum versions, error codes, and a nightly CI job against the latest Claude Code and Codex (later). |
| ACP agents are confined only by themselves | An agent could read outside the folder | Read-only by default, every permission asked, the level reported in the protocol (D5). |
| `SessionStore`, `prewarm` and the usage call are alpha or experimental in the SDK | Changes when the SDK updates | Pin the SDK, check the changelog before each minor bump (Anthropic's own advice), and hide usage if the call fails (as today). A spare is optional (D7). |
| Warm processes cost at least 230–260 MB each while parked, and more while working | Memory pressure on 8 GB Macs | A cap of 3, idle close, close on sleep. RT-8 measures peak memory per working chat. |
| An approved command reads a Keychain item through `security` | A secret reaches the model's context | macOS asks the user before releasing an item, and the card shows the exact command. The sandbox has no network. No Oryxa layer blocks it, so we say so rather than claim it's closed (D5). |
| Notarization breaks the sidecar again | The local agent dies at start | RT-6's check is part of every release build. |
| Prompt injection through MCP tool output | The agent acts on attacker text | Writes are always approved, and the card shows the exact input (D10). |
| Oryxa chats are shared with the user's Claude Code store | Their `claude --resume` shows Oryxa chats; deleting in one deletes in both | Accepted on 2026-12-12. Open question 5 revisits it. |

## Open questions

**For Shubham:**

1. **ORY-351:** has Anthropic been asked? If there's no approval by launch, is a Mac launch that needs a key, Bedrock or Vertex acceptable?
2. **Bundle Claude Code (≈ +200–300 MB)** so key users don't have to install it, or keep requiring the user's install (D12)? My pick: keep requiring it until ORY-351 is decided.
3. **Which agent after Claude:** Codex first (it has a sanctioned subscription path through SIWC), or Gemini CLI (key only)? My pick: Codex.
4. **SIWC client ID:** who registers Oryxa with OpenAI, and under which legal entity and domain? Google's verification for ORY-354 needs the same answers.
5. **Keep sharing Claude Code's session store** (chats show in `claude --resume`), or give Oryxa its own `CLAUDE_CONFIG_DIR` when the user runs on a key? A separate store also isolates `~/.claude.json`. Running on a plan needs a spike first, to see where Claude Code keeps the sign-in for another config folder.
6. **Web and subscriptions:** cloud agents run on API credentials only. Should we ask OpenAI whether a container per user counts as "a remote runtime only that user controls", so a ChatGPT plan could work on the web?
7. **Atlas:** delete it once the cloud host ships, or keep it as a small trial on our key, so web users can try Oryxa before adding a key?
8. **Warm-session cap:** is 3 warm chats acceptable on the Macs we target? That's at least 750 MB parked, more while they work; RT-8 gives the real number.
9. **Approvals:** should the runtime support "allow for this chat" now (all three agents can), leaving the UI plan to decide whether to show it?

**For Session B:**

1. Is the container one per user or one per session, and how long does it live while idle? This decides whether `SessionStore` (the hybrid pattern) is required from day one. My assumption: it is.
2. Can the egress proxy add provider keys for Anthropic, Bedrock and Vertex, so no key enters the container?
3. Will the Durable Object relay keep a replay buffer keyed by `seq`, and how many events?
4. Which storage holds `SessionStore` entries: Durable Object SQLite, D1 or R2? A needs `append` with `uuid` deduplication and `listSessions` sorted by modification time.
5. Does the tool registry give a `readOnly` flag and a display label for each tool?

## Sources

1. Agent SDK overview (claude.ai login rule, branding): https://code.claude.com/docs/en/agent-sdk/overview
2. Agent SDK hosting (subprocess model, `SessionStore`, hybrid pattern, resources, proxy for keys, tenant isolation): https://code.claude.com/docs/en/agent-sdk/hosting
3. What `settingSources` doesn't control (auto memory, claude.ai connectors, managed policy): https://code.claude.com/docs/en/agent-sdk/claude-code-features
4. Agent SDK 0.3.341 types in `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts`:
   - `Options`: `settings`, `sandbox`, `sessionStore`, `mcpServersDelivery`, `maxBudgetUsd`
   - `Query`: `streamInput`, `setModel`, `applyFlagSettings`, `setMcpServers`, `interrupt`
   - `prewarm` and what a claim may change (alpha)
   - `total_cost_usd`, counted from the start of `query()`
   - `blockReadsOutsideWorkingDirectories`
   - `sandbox.filesystem.denyRead`/`allowRead`, `credentials.preset`
   - the allowed API providers (`bedrock`, `vertex`, `foundry`, `customEndpoint`)
5. Codex app-server (transport, threads and turns, approvals, sandbox policies, auth modes): https://learn.chatgpt.com/docs/app-server
6. Codex app-server on a ChatGPT plan (`openai_chatgpt_plan`, `ACCESS_TOKEN`): https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server
7. Sign in with ChatGPT terms (effective 2026-11-04): https://openai.com/policies/sign-in-with-chatgpt-terms/
8. Agent Client Protocol: overview https://agentclientprotocol.com/protocol/overview and agents and registry https://agentclientprotocol.com/overview/agents
9. Gemini CLI terms on third-party software and OAuth: https://geminicli.com/docs/tos-privacy
10. Linear: ORY-331, ORY-332, ORY-333, ORY-336, ORY-337, ORY-341, ORY-342, ORY-347, ORY-351, ORY-354
11. This repo:
    - `packages/local-agents/src/{sidecar,index,confine,events,claude-path}.ts`
    - `packages/shared/src/agent.ts`
    - `apps/desktop/src/lib/native/agent.ts`
    - `apps/desktop/src-tauri/src/lib.rs`
    - `apps/api/src/{atlas,limits}.ts`
    - `docs/superpowers/specs/2026-12-13-connect-apps-plan.md`
    - PRs #6, #28 and #35
