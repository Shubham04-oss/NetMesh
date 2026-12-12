# NetMesh

Internal codename for **Oryxa** ([oryxa.in](https://oryxa.in)). User-facing names, the bundle ID (`in.oryxa.desktop`), the deep-link scheme (`oryxa://`) and domains all use Oryxa; NetMesh appears only in the repo and package names (`@netmesh/*`).

Desktop agent app: a Tauri 2 shell, cloud agents on Cloudflare Workers, and local agents driven through existing agent SDKs.

| Path | What |
|---|---|
| `apps/desktop` | Tauri 2 + React + Vite desktop app |
| `apps/api` | Hono 4.13 API on Cloudflare Workers (Mastra and Durable Objects come next) |
| `packages/shared` | Zod schemas and types shared by app and API |
| `packages/local-agents` | Local agents. First one: read-only workspace agent on the Claude Agent SDK |

## Requirements
- Bun 1.4+ (package manager and scripts)
- Node 22.19+ (Wrangler runs on Node: use `bunx wrangler`, never `bunx --bun wrangler`)
- Rust 1.94+ and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS
- Claude Code login or `ANTHROPIC_API_KEY` for local agents

## Run
```bash
bun install
bun run dev:api        # http://localhost:8787/health
bun run dev:desktop    # Tauri app
bun run --cwd packages/local-agents start "What does this project do?" /path/to/folder
```

Local agents run in a sidecar (`packages/local-agents/src/sidecar.ts`) compiled to `apps/desktop/src-tauri/binaries/oryxa-agent-<target-triple>`. `tauri dev` and `tauri build` build it first; for `cargo check` on a fresh clone run `bun run --cwd packages/local-agents build:sidecar` once. The sidecar drives the user's installed Claude Code (`claude` on PATH or its usual install folders), so users need Claude Code installed and signed in.

## Notes
- Hono is pinned to 4.13.x until `@mastra/hono` supports Hono 5.
- When Mastra is added, set `MASTRA_TELEMETRY_DISABLED=1` and do not run `mastra build` in `apps/api`: it overwrites `wrangler.jsonc`.
