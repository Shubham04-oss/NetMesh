# Oryxa desktop: window, real data and the remaining screens

Status: approved 2026-12-12 (see Decisions). Linear project "Oryxa Desktop".

## Why

Shubham ran the app on his Mac and found that it opens too small, looks zoomed in and broken, has no minimum size, and shows almost no blur. Much of the workspace still runs on `src/workspace/mock.ts`. The onboarding and settings screens in the design are not built.

Product direction (decided by Shubham, recorded on the Linear project): the local agent is the main agent. It runs on the user's own Claude subscription through their installed Claude Code, and an optional Anthropic API key takes over when one is saved. Atlas, the cloud agent, is on hold: its code and the deployed API stay, but nothing new is built on it.

## What we found

- **Window:** 800×600, not centered, no minimum. Below 860 px the CSS switches to the phone layout (drawers and a 56 px top bar). That bar's first button sits under the traffic lights.
- **Zoom:** there is no zoom bug. The app draws the design 1:1 (1 CSS px = 1 pt), and the design's text is 14–15 px against macOS's 13 pt, so everything reads about 15% too big.
- **Blur:** the window capture shows the `sidebar` material is applied, but `.ws-nav` and `.ws-aside` paint 80–92% black over it and the chat pane is opaque. No `theme` is set, so a Mac in Light mode would get a light material behind the dark UI.
- **Data:** chats exist only in memory. Nothing in the UI calls `signOut`. The design has no Anthropic key, no model choice, and no Claude connection screen.
- **Claude Code owns the history:** it saves every session on the Mac. The Agent SDK (0.3.341) provides `listSessions`, `getSessionMessages`, `renameSession`, `archiveSession`/`unarchiveSession`, `deleteSession` and `tagSession`. On a live `Query` it also provides `accountInfo()`, `supportedModels()` and the experimental `usage_EXPERIMENTAL_…()`.
- **Rate limits:** `rate_limit_event.rate_limit_info` has `status`, `rateLimitType`, `utilization` and `resetsAt` for one window per event. The SDK types have no `unifiedWindows`.

## Approaches considered

1. **Build only what works today (chosen, pending OK).** Design parts with no backend are left out, and each gets a Linear issue: app connections, autonomy (needs ORY-341), memory, account deletion, the list of sign-in methods.
2. **Build every screen as drawn, with "Coming soon" on dead controls.** It looks complete but ships buttons that do nothing, which ORY-340 exists to remove.
3. **Build the backends too.** Each is its own project. Gmail alone needs Google's restricted-scope security review.

For chat history, Claude Code's session store beats a second copy in the app or in the API. It needs no new storage and no API work, and resume already uses `sessionId`. The cost: Oryxa chats also show in `claude --resume` for that folder.

## Slices (one PR each, each checked in the installed app)

1. **Window, zoom, blur (ORY-335).**
   - The window opens at 1280×820, centered, with a 720×560 minimum, and the theme is forced Dark.
   - The macOS webview zoom is set to about 0.9, and Shubham judges it in the app.
   - The panes become translucent enough to show the material, while the chat stays solid.
   - The narrow layout's top bar is padded clear of the traffic lights.
2. **Local agent by default; Atlas on hold (new issue).**
   - New chats go to the local agent.
   - A default folder is saved on this Mac, and each chat can change its folder (a new folder starts a new session).
   - The sidecar gets a `status` request: installed, path, version and `accountInfo()`.
   - The empty chat and the composer show a fix for each problem: Claude Code not installed, signed out (`SIGNED_OUT`), or key rejected (`BAD_KEY`).
3. **Chat history (ORY-339).**
   - The sidecar gets requests to list, load, rename, archive, unarchive and delete sessions, limited to sessions tagged `oryxa`.
   - Loading a chat replays its messages through `toEvents` → `applyAgentEvent`.
4. **Real activity, files and tools, and the dead buttons (ORY-339, ORY-340).**
   - The "Now" card shows the live run, and "Recently" shows recent tool calls.
   - Files lists the files the agent read; clicking one reveals it in Finder.
   - Tools lists Read, Glob and Grep as fixed tools, with a read-only note.
   - The account menu opens Settings and has Sign out.
   - The agent's name replaces "Atlas" wherever it is hardcoded.
   - The mock engine and fixtures are deleted.
5. **Settings (ORY-343 and the new issue "Settings: Claude connection and usage").**
   - **Agent tab:** name, avatar, default folder, and what the agent may do.
   - **Claude tab:** connection, whether usage is billed to the plan or the key, 5-hour and weekly usage, and the API key via `ApiKeyDialog`.
   - **Account tab:** name, email, sign out and app version.
   - A quiet hint appears near the composer on `allowed_warning` or `rejected`.
6. **Onboarding (ORY-343).** It runs once per Mac after the first sign-in: name and avatar (from the design), then a Claude check and a default folder (not in the design; built in its style).
7. **Search and final review (ORY-343).** The search action reads "Ask {name}", file results come from real files, and the slice ends with a `better-interface` review.

Settings that belong to this Mac (agent name and avatar, default folder, onboarding done) are kept on this Mac, so they need no API work.

## Mock data and its real source

| mock.ts | Real source |
|---|---|
| `agents` (Atlas, Workspace reader, status text) | the local agent; name and avatar from settings; status from the live run |
| `conversations` | Claude Code sessions tagged `oryxa` |
| `DANA`, `scriptedTurn`, the mock turn engine | deleted (approvals come with ORY-341) |
| `sandboxRun` | the live run: current step and elapsed time |
| `activity` | tool calls from recent runs |
| `tools` | Read, Glob, Grep (`AGENT_TOOLS`), fixed |
| `apps` | left out until app connections exist |
| `files`, `searchFiles` | files the agent read in chats |
| `suggestions` | prompts for a folder reader, rewritten with `better-writing` |
| types | stay, moved out of mock.ts |

## Decisions (Shubham, 2026-12-12: "use anything that makes sense")

1. Oryxa chats may also appear in `claude --resume` for their folder.
2. The local agent's default name stays "Atlas", the design's default, and the user can rename it.
3. The usage meter uses the experimental SDK usage call and hides itself if the call fails.
4. The design parts with no backend are left out, each with its own Linear issue.
5. **Agent SDK, group A, built now:**
   - a model picker per chat (`supportedModels`, `setModel`), with a default in Settings;
   - effort and thinking, where the model supports them;
   - token-by-token streaming (`includePartialMessages`);
   - a context meter (`getContextUsage`);
   - suggested follow-ups (`promptSuggestions`);
   - branching a chat from a message (`forkSession` / `resumeSessionAt`);
   - stopping mid-reply (`interrupt`).

   These go into slices 2–5.
6. **Agent SDK, group B, next project, starting with approvals (ORY-341):** file edits and commands, permission modes, rewinding the agent's file changes, MCP servers, skills and plugins, and the user's own settings.
7. Both side panels collapse. Below 1100 CSS px, the activity panel is a drawer, so medium windows keep the sidebar docked (shipped in slice 1).
8. Motion gets smoother throughout (drawers, collapsing, streaming, settings, onboarding), and respects Reduce Motion.

## Left to the builder

Exact zoom factor and pane alphas (judged in the app), the icons for new rows (Pikaicons stroke set), and the copy for the setup states (`better-writing`).
