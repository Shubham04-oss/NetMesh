# Oryxa desktop: UI plan for wave 2

Status: draft for Shubham, 2026-12-13. Follows the approved spec `2026-12-12-oryxa-desktop-ui-design.md` (slices 5–7) and ORY-343, ORY-353, ORY-357 and ORY-360.

Wave 1, still being built by other agents: chat history (ORY-339), Markdown replies, the menu bar with its command list, and the real activity panel. This plan assumes their results and avoids their files where it can.

## Ground rules for every screen

- **A quiet Mac reading tool.** Lists, rows and sheets, not cards and heroes. Jakarta stays only for the wordmark, the greeting and the onboarding headings.
- **Units.** The webview zoom is 0.9, so 1 CSS px = 0.9 pt. All sizes below are CSS px, with points in brackets where ORY-360 set them.
- **Shared tokens** (added to `src/styles/tokens.css` by slice A; other slices use the names before it merges):

| Token | Value | Use |
|---|---|---|
| `--ox-font-ui` | `-apple-system, BlinkMacSystemFont, system-ui, sans-serif` | all interface text |
| `--ox-text` | 14.5px (13pt) | rows, buttons, body of settings |
| `--ox-text-sm` | 12.5px (11pt) | secondary lines, meta |
| `--ox-row` | 31px (28pt) | rows, buttons, inputs |
| `--ox-tab` | 27px (24pt) | tabs, segmented controls |
| `--ox-radius` | 7px | rows, buttons, inputs |
| `--ox-selected` | `#ffffff1f` | selected row |
| `--ox-focus` | `AccentColor`, falling back to `--ox-accent` | focus ring, switch "on" |

- **Controls.** Arrow cursor everywhere except links and text fields. No `scale` on press. Focus ring: 2px `--ox-focus` outline, 2px offset. Switches 42×24 px, white knob, `--ox-focus` when on, 150ms with no overshoot. `user-select: none` on the side panes, headers, sheets and onboarding (text fields excepted).
- **Motion.** Durations 150–250ms with `--ease`. Under Reduce Motion, every move or scale becomes an opacity fade of 150ms or less, and loops stop.
- **Commands.** Every action named below that has a shortcut comes from the one command list (menu-bar PR). The menu bar, right-click menus and ⌘K read the same entry, so the name, shortcut and disabled rule match everywhere.
- **Left out everywhere:** app connections (ORY-354), autonomy levels (ORY-341), memory (ORY-337), account deletion and the list of sign-in methods (ORY-355). There are no "Coming soon" controls.

## 1. Settings

**Decision: a sheet inside the main window, not a separate window.**
- One React tree already holds the signed-in user, the settings, the Claude Code status and `signOut`. A second Tauri window would need its own auth state and cross-window messages for all four.
- There are only three short tabs, and the design draws Settings over the workspace.
- It still behaves like Mac settings: Settings… ⌘, opens it, Escape and ⌘W close it, and changes save as you make them, with no Save button.

**Opens from:** Settings… ⌘, (menu bar and ⌘K), the account menu, and the agent row in the sidebar (on the Agent tab).

### Layout

```
┌────────────────────────────────────────────────────────┐
│ Settings          │                                [x] │
│ ▸ Agent           │  Agent                             │
│   Claude          │  ─────────────────────────────     │
│   Account         │  Name      [ Atlas              ]  │
│                   │  Avatar    ( ) ( ) ( ) ( ) ( )     │
│                   │  Folder    NetMesh  [Change…]      │
│                   │  Model     Opus 5.5 · Auto  [▾]    │
│                   │  Can do    Reads files in …        │
└────────────────────────────────────────────────────────┘
```

- Sheet: 720×560 px, at most `100% − 48px` each way, radius 12px, `--ox-glass` background. The workspace behind gets a flat 15% black backdrop with no blur.
- Tab column: 180px, with tabs as `--ox-row` rows. Content: 24px padding, form rows on a two-column grid (label column 120px, right-aligned labels, as in macOS settings).
- Below 860px wide, the sheet fills the window (ORY-343 asks for a full-screen sheet on narrow widths), and the tab column becomes a 27px segmented control at the top.

### Agent tab

| Row | Control | Data source | Saves to |
|---|---|---|---|
| Name | text field, at most 24 characters, saved on blur or Return | `settings.agentName` (default "Atlas") | `settings.agentName` |
| Avatar | radio group of 5 orbs, 28px each: Silver, Ember, Violet, Ice, Rose (the design's colours) | `settings.avatar` (new; default `silver`) | `settings.avatar`; the sidebar orb and the Ask row in ⌘K use it |
| Folder | folder name plus a muted, middle-truncated path; **Change…** opens the folder picker | `settings.folder` | `settings.folder` |
| Model | the composer's `ModelPicker`, set to the default for new chats | `status.models`, `settings.model`, `settings.effort` | `settings.model`, `settings.effort` |
| Can do | two radios: **Read only** (default) and **Ask before changes** (ORY-341), each with a muted line; applies from the next message | `settings.access` (default `read`) | `settings.access` |

Copy:
- Name error, shown when the field is left empty: "Enter a name for your agent." The field goes back to the last saved name.
- Folder empty: "No folder yet" with a **Choose…** button.
- Model, when Claude Code isn't ready: "Available once Claude Code is set up", with the picker disabled.
- Can do, Read only: "Reads files in the folder you choose. It can’t change them, run commands or go online."
- Can do, Ask before changes: "Also edits files and runs commands in the folder, each once you approve it. Commands can’t go online."
- Save feedback: a muted "Saved" beside the label for 1.5s. No toast.

### Claude tab (ORY-353)

| Row | Data source | Copy |
|---|---|---|
| Claude Code | `status.installed`, `status.version`, `status.path` | "Claude Code 2.1.4", path muted underneath, **Show in Finder** |
| Signed in as | `status.email`, `status.organization`, `status.plan` | "shubham@… · Oryxa AI · Max" |
| Billed to | `status.billing` | "Your Claude plan" or "Your Anthropic API key" |
| API key | `loadApiKey()` | "Not added" with **Add key…**, or "Added · in use" with **Change…**. Both open `ApiKeyDialog` above the sheet, and its Remove button stays where it is. |
| 5-hour limit | `usage` event, `five_hour` | bar, then "42% used · resets at 4:30 PM" |
| Weekly limit | `usage` event, `seven_day` | bar, then "18% used · resets Mon 9:00 AM" |

States:
- **Checking:** each value shows a 12px spinner and "Checking…" (only after 200ms).
- **No Claude Code:** one row reading "Claude Code isn’t installed on this Mac.", with **Get Claude Code** and **Check again**. The other rows are hidden.
- **Signed out:** "Not signed in. Open Terminal, run `claude` and sign in, or add an API key." with **Check again** and **Add key…**.
- **Error:** "Couldn’t reach Claude Code. {error}" with **Check again**.
- **Usage call fails, or billing is a key:** both usage rows are hidden. Plan limits don't apply to a key.

Usage bars are 4px tall on a `--ox-hair` track. The fill is `--ox-ink-soft`, turns `--ox-needs` at 80% and `--ox-danger` at 100%. Numbers use tabular figures. Usage loads each time the tab opens, with no live polling.

`ApiKeyDialog` copy fix: replace "The workspace reader" with the agent's name in its description and its removal toast.

**Composer hint** (the same slice): one line above the composer, 12.5px, `--ox-ink-muted`. It comes from the latest `limit` event of the current turn.
- `allowed_warning`: "You’ve used 85% of your 5-hour limit. It resets at 4:30 PM."
- `rejected`: "You’ve reached your 5-hour limit. {name} can answer again at 4:30 PM." When billing is the plan, it adds a link button, **Use an API key**.
- Weekly window: the same sentences with "weekly limit" and "Mon 9:00 AM".
- It hides when a later event says `allowed`, or when `resetsAt` passes. A turn that fails while the hint says `rejected` shows the same sentence as its error, not Claude Code's raw text.

### Account tab

| Row | Data source | Copy |
|---|---|---|
| Name | `displayName(user)`, with initials in a 40px circle | — |
| Email | `user.email` | — |
| Sign out | `signOut()` | button **Sign out**, with no confirmation (signing in again is easy) |
| Version | `getVersion()` from `@tauri-apps/api/app` | "Oryxa 0.1.0" |

If sign-out fails, an inline line reads "Couldn’t sign out. Try again." The user is never signed out inside Settings by anything else, because AuthGate unmounts the whole workspace.

### Keyboard and focus

- When the sheet opens, focus goes to the selected tab. ↑/↓ move between tabs and Tab moves into the content (the tablist is vertical, `aria-orientation="vertical"`).
- ⌘1, ⌘2 and ⌘3 jump to a tab. Escape or ⌘W closes the sheet, unless a field has an unsaved error, in which case it reverts the field first.
- On close, focus goes back to whatever opened the sheet.

**Motion:** the sheet fades in and scales from 0.98 over 200ms, and fades out over 150ms. Tab content changes in place, with no swap animation. Reduce Motion: fade only.

**Left out:** the design's Apps and tools tab, "What {name} can do alone", Memory, the Danger zone, and the Sign-in list (see the ground rules). The design's orbit of app moons around the avatar goes with them.

## 2. Onboarding

**When:** once per Mac, after sign-in, while `settings.onboarded` is unset. Existing users see it once too, prefilled with their current values, so for them it's three clicks. `App.tsx` renders it between `AuthGate` and `Workspace`.

### Layout

- The design's split: a 640px left column with the wordmark at the top and a 400px form centred in it. The space scene fills the rest.
- At 1100px and below, the scene is hidden and the form is centred in the window.
- Above the form: three 3px progress bars on the left and **Back** on the right (Back is hidden on step 1).
- Headings: Jakarta 32px/500. Lead text: system font 15px, `--ox-ink-quiet`. Controls follow the ground rules (31px rows, not the design's 44px inputs).
- The moon in the scene takes the chosen avatar colour and the typed name, as in the design.

### Steps

| Step | Heading / lead | Controls | Data |
|---|---|---|---|
| 1 Name | "Name your agent" / "It works only for you. You can rename it anytime." | Name field (placeholder "Atlas"), Avatar radio group, **Continue** | saves `agentName` and `avatar` on Continue |
| 2 Claude | "{name} runs on Claude Code" / "It uses Claude Code on this Mac and your Claude plan." | status block (below), **Continue** | `localAgentStatus()` |
| 3 Folder | "Choose a folder for {name}" / "{name} reads the files in it to answer you. It can’t change them." | **Choose folder…**, then the chosen folder name and path; **Start** | saves `folder`, then `onboarded: true` |

Step 2 states (the copy matches the workspace's `SetupCard` so the two never disagree):
- **Checking:** "Looking for Claude Code…" with a spinner. After 10s with no answer it becomes the error state.
- **Ready:** a check mark, then "Signed in as {email} · {plan}" (with a key: "Using your Anthropic API key"). **Continue** is primary.
- **Not installed:** "Install Claude Code, sign in once, then come back here." with **Get Claude Code** and **Check again**. The window's focus event checks again, as the workspace does.
- **Signed out:** "Open Terminal, run `claude` and sign in. Or use an Anthropic API key instead." with **Check again** and **Use an API key** (which opens `ApiKeyDialog`).
- **Error:** "Couldn’t reach Claude Code. {error}" with **Check again**.
- When the state isn't Ready, the primary button becomes a quiet **Set up later**. The workspace's setup card picks it up from there.

Step 3: with no folder chosen, **Start** stays enabled and a muted line reads "You can choose one when you send your first message."

**Keyboard and focus:** each step focuses its first control. Return triggers the primary button. ⌘[ goes back. The avatar radios use arrow keys with roving focus, as in the design. Each step change is announced as "Step 2 of 3".

**Motion:** steps slide 12px and fade over 250ms. On **Start**, the onboarding fades out over 200ms and the workspace fades in over 300ms. Reduce Motion: fades only, and the scene's drift stops.

**Left out:** the Connect apps step and the Autonomy step (ORY-354, ORY-341), and the design's light-speed jump (a question for Shubham below). Onboarding is never shown signed out: AuthGate comes first.

## 3. Search and ⌘K

The current `SearchDialog` stays, with these changes.

```
┌ 🔍 Search chats, files and commands        esc ┐
│ [All] [Chats] [Files]                          │
│ Chats                                          │
│  💬 Acme renewal              Draft reply… 2m  │
│ Files                                          │
│  📄 docs/plan.md          NetMesh · read 1h    │
│ Commands                                       │
│  ⌘  New Chat                              ⌘N   │
│  ◯  Ask Atlas: "plan"                      ↵   │
└────────────────────────────────────────────────┘
```

| Group | Data source | Row | Enter does |
|---|---|---|---|
| Recent (empty query) | the 5 latest sessions from chat history | title, first prompt, relative time | opens the chat |
| Chats | session titles and first prompts (no full-text search) | same | opens the chat |
| Files | files the agent read, from the activity PR's list | path relative to its folder; "{folder} · read 1h ago" | Reveal in Finder |
| Commands (All only, query only) | the command list, enabled commands only | name, with the shortcut at the right | runs the command |
| Ask | always last when there's a query | "Ask {name}: “{query}”" / "Starts a new chat in {folder}" | `send(q, true)` |

- **Sizes:** the panel is 600px wide, 13vh from the top. The input row is 44px at 15px text. Two-line rows are 44px (40pt), command rows 31px (28pt), and group labels 24px at 12px.
- **States:**
  - Chats not loaded yet: "Loading chats…" under Chats.
  - No match: "Nothing matches “{q}”.", with the Ask row kept.
  - Claude Code not ready: the Ask row's second line reads "Finish setting up Claude Code first", and the row is disabled.
  - No folder: "Starts a new chat and asks for a folder".
- **Keyboard:** ↑/↓ move and wrap. Return opens. Tab and ⇧Tab switch the scope. Escape clears the query first, then closes. ⌘K toggles. The rows use combobox and listbox semantics with `aria-activedescendant`, as today.
- **Motion:**
  - Drop the sliding highlight slab, the 20ms row stagger and the row blur. The selected row just gets `--ox-selected`, and scrolls into view with `block: "nearest"`.
  - Open: a 150ms fade and scale from 0.98. Reduce Motion: fade only.
- **Left out:** searching inside chat messages, and the design's MEMORY.md and AGENT.md rows (there's no memory).

## 4. Native pass, part 2 (the rest of ORY-360)

The menu bar and right-click menus come from the wave-1 menu-bar PR. This part covers the rest.

| Item | Change |
|---|---|
| Type and controls | Apply the ground-rule tokens to existing CSS: the system font for interface text, 31px rows and buttons, 27px tabs and segments, arrow cursor, no press-shrink, the focus ring, `--ox-selected`, `user-select: none`. |
| Window tint | One flat `#000000 55%` tint over the vibrancy on the sidebar and activity panel. Remove `.ws-nav-glow`. |
| Sidebar header | No wordmark row. The traffic-light row (40px tall, starting after the 93px inset) holds the sidebar toggle, Search and New chat as 28px icon buttons, right-aligned. With the sidebar collapsed, the same three sit in the chat header after the traffic lights. |
| Agent row | The 72px orb becomes a 31px row: an 18px orb, the name, and the status (`--ox-text-sm`, muted) on the right. Clicking it opens Settings › Agent. |
| Empty chat | No galaxy banner and no stars. With a setup step showing, the step comes first and alone. Otherwise a Jakarta 28px greeting ("Good evening, Shubham"), one line "{name} reads {folder} and can’t change your files.", and three 31px suggestion rows. |
| Read-only note | Said once, in the greeting. The composer note shows only when blocked ("Finish setting up Claude Code to send messages."). Drop "only you can see this" from the header. |
| Narrow window | The drawer backdrop is 12% black with no blur. No close button inside drawers. The sidebar icon replaces the hamburger. Drawers slide 200ms with `--ease`; Reduce Motion: no slide. |
| Motion fixes | No rise when switching chats (only a newly sent message rises). Streamed words fade in over 120ms with no blur. Switches animate for 150ms with no overshoot. |
| Model picker | One-line rows (31px): "Opus 5.5" with a muted "Default" tag on the default entry (not two entries). The description becomes the row's tooltip. ↑/↓ move, typing jumps to a name, and Return picks. Effort is a 27px segmented control under the list. |
| Window title | `getCurrentWindow().setTitle()` to the current chat's title, or "Oryxa" with no chat. It shows in the Window menu, Mission Control and ⌘\`. |
| Chat list keyboard | The list is a listbox. ↑/↓ select and open, as in Mail. Typing jumps by title. Return renames inline. ⌘⌫ asks with a standard sheet: "Delete “{title}”?", "This can’t be undone.", **Cancel** and **Delete**. This replaces hold-to-delete. Archive keeps its toast Undo and also answers ⌘Z. |

Not covered in this wave: draggable pane dividers with remembered widths (ORY-360 says "later"), Reduce Transparency and Increase Contrast, and 100+ chats.

## 5. ORY-357 leftovers

| Feature | Where it lives in the UI | Data | States and copy |
|---|---|---|---|
| **Context meter** | A 16px ring in the composer toolbar, left of Send, after the model picker. Hidden until the chat has a finished reply. | New `context` event after each `done`, from `query.getContextUsage()`. | Tooltip and `aria-label`: "Context 42% full". From 80% the ring turns `--ox-needs` and the tooltip adds "Older messages get summarized soon." Atlas cloud chats have no ring. |
| **Suggested follow-ups** | Up to 3 rows under the last finished reply only, each 31px, ghost style, left-aligned. | `promptSuggestions: true` on ask; a new `suggestions` event. | Click or Return puts the text in the composer and focuses it; it doesn't send. Rows hide when a new turn starts, and never show after an error or Stop. Under Reduce Motion they appear without the 150ms fade. |
| **Branch from a message** | On each finished reply's action row, and in its right-click menu: **New Chat from Here**. | Ask gains `fork: { sessionId, at }` → `resume`, `forkSession: true`, `resumeSessionAt`. `done` gains `messageId` (the reply's uuid); loaded history already has uuids. | Opens a new chat titled "{title} (branch)" with the messages up to that reply, the composer focused, and the header line "Branched from “{title}”". The fork happens on the first send, so an unused branch leaves nothing behind. It's disabled while that chat is replying, and on cloud chats. |

## Protocol additions (shared by slices C, D and I)

Each is appended to `packages/shared/src/agent.ts`. With every slice only appending, conflicts there are trivial.

```ts
// request
| { type: "usage"; id: string; apiKey?: string }
// ask gains
fork?: { sessionId: string; at: string }
// events
| { id: string; type: "usage"; windows?: { kind: "five_hour" | "seven_day"; used: number; resetsAt?: number }[] } // no windows: hide the meter
| { id: string; type: "limit"; status: "allowed" | "allowed_warning" | "rejected"; window: string; used?: number; resetsAt?: number }
| { id: string; type: "context"; used: number; max: number }
| { id: string; type: "suggestions"; items: string[] }
// "done" gains
messageId?: string
```

`lib/settings.ts` gains `avatar?: "silver" | "ember" | "violet" | "ice" | "rose"` and `onboarded?: boolean`. Slice B adds them; F only reads `onboarded` and writes it once.

## Build slices for parallel agents

Rules:
- New UI gets its own CSS file. Only slices A, G and H edit `Workspace.css`, each in its own section.
- Each slice ends with a check in the installed app (see the Mac build checks memory).

| # | Slice | Issue | Owns | Shared files touched | Order |
|---|---|---|---|---|---|
| **A** | Native base: tokens, control rules, tint | ORY-360 | `src/styles/tokens.css` | `Workspace.css` (control rules only), `auth.css` (font only) | Start now; small, merge first |
| **B** | Settings sheet with the Agent and Account tabs; the ⌘, command | ORY-343 | `workspace/settings/{Settings,AgentTab,AccountTab,AgentFields}.tsx`, `Settings.css` | `lib/settings.ts`, `Workspace.tsx` (overlay `"settings"`), `ChatOptions.tsx` (account menu item), the command list (one entry), `Sidebar.tsx` (orb colour only) | Start now |
| **C** | Claude tab, usage, composer hint | ORY-353 | `workspace/settings/ClaudeTab.tsx`, `workspace/LimitHint.tsx`, `lib/usage.ts` and its test | `shared/agent.ts`, `local-agents/{events,sidecar}.ts` and tests, `lib/native/agent.ts`, `ApiKeyDialog.tsx` (copy), `ChatPane.tsx` (hint slot), `Workspace.tsx` (limit state), `Settings.tsx` (one tab entry) | Start now; mounts its tab after B |
| **D** | Context meter and follow-ups | ORY-357 | `workspace/ContextMeter.tsx`, `workspace/FollowUps.tsx` | `shared/agent.ts`, `local-agents/{events,sidecar}.ts`, `agentTurn.ts`, `Turn.tsx`, `ChatPane.tsx` (composer toolbar) | Start now |
| **E** | Search and ⌘K | ORY-343 | `SearchDialog.tsx`, its CSS moved to `Search.css` | `Workspace.tsx` (props) | Start now on the Ask row and the native rows; real files, chats and commands after the activity, chat-history and menu-bar PRs |
| **F** | Onboarding | ORY-343 | `onboarding/{Onboarding,Scene}.tsx`, `Onboarding.css` | `App.tsx`; reuses `AgentFields` (B), `SetupCard` and `ApiKeyDialog` | Steps 2–3 and the scene can start now; step 1 after B |
| **G** | Sidebar header, agent row, chat list keyboard, window title, delete sheet | ORY-360 | — | `Sidebar.tsx`, the sidebar section of `Workspace.css`, `lib/native/window.ts`, `ChatOptions.tsx` (delete sheet), `Workspace.tsx` (keys) | After A and the chat-history and menu-bar PRs |
| **H** | Calm empty and setup screens, drawers, motion, model picker rows | ORY-360 | `ModelPicker.tsx` | `ChatPane.tsx`, `Setup.tsx`, the chat and drawer sections of `Workspace.css` | After A; rebase after D (both touch the composer) |
| **I** | Branch from a message | ORY-357 | `workspace/branch.ts` and its test | `shared/agent.ts`, `local-agents/sidecar.ts`, `Turn.tsx` (action), `Workspace.tsx`, the command list (right-click entry) | After the chat-history and menu-bar PRs, and after D |
| **J** | Final review: `better-interface`, accessibility, installed-app check of every screen | ORY-343 | — | fixes only | Last |

**Parallel waves:** A, B, C, D and E start now (five agents). F, G and H follow once A and B merge. I starts after wave 1's chat history. J comes last.

## Open questions for Shubham

1. Settings as a sheet in the main window (chosen above) rather than its own window: is that fine?
2. Onboarding: keep the design's space scene but drop the light-speed jump at the end, for a 300ms fade?
3. Suggested follow-ups: put the text in the composer (chosen above, so it can be edited), or send it at once as claude.ai does?
4. Existing users: show onboarding once (prefilled), or skip it for anyone who already has a folder set?
5. Context meter: always visible after the first reply (chosen above), or only from 50% full?
