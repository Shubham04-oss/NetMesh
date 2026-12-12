# Slice 1: Window, Zoom, Blur, Collapsible Panels — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Mac app opens at a sensible size, centered, with Mac-sized text and visible blur. Both side panels collapse smoothly, and the layout holds from the minimum size to full screen.

**Architecture:** The window gets its size, minimum and Dark theme in the Tauri config. Rust sets the macOS webview zoom, and JS converts the traffic-light inset from points to CSS px with the same factor. CSS lets the native material show under the side panes. Collapsing uses a negative inline margin with a transition, so a pane keeps its width and slides out along the path it came in on.

**Tech Stack:** Tauri 2.13 (Rust), React 19, plain CSS.

**Spec:** `docs/superpowers/specs/2026-12-12-oryxa-desktop-ui-design.md`, slice 1.

## Global Constraints

- Default window 1280×820 pt, centered, `preventOverflow`; minimum 720×560 pt.
- macOS only: webview zoom `0.9`, theme `Dark`. Windows and Linux are unchanged (not verified on hardware).
- The traffic-light inset stays 84×40 pt. In CSS px it is `84 / 0.9` × `40 / 0.9`.
- The chat pane stays opaque, and only the sidebar and activity panel show the material.
- `prefers-reduced-motion`: collapsing is instant. `prefers-reduced-transparency`: the panes are opaque.
- Tell Shubham before quitting or replacing `/Applications/Oryxa.app`.

## Review Focus

- At the 720 pt minimum, the app is in the drawer layout (800 CSS px). Its top bar must clear the traffic lights, and the bar must still drag the window.
- With the left panel collapsed, the "Expand sidebar" button in the chat header must clear the traffic lights.
- Collapsing a panel while it is still animating must reverse from where it is. A CSS transition does this; a keyframe animation would not.
- A collapsed panel must be out of the tab order and hidden from VoiceOver (`visibility: hidden` after the slide).
- Opening a drawer in the narrow layout must not be affected by the collapse state of the wide layout.

---

### Task 1: Window config and zoom

**Files:** `apps/desktop/src-tauri/tauri.conf.json`, `apps/desktop/src-tauri/tauri.macos.conf.json`, `apps/desktop/src-tauri/src/lib.rs` (macOS `apply_window_material`), `apps/desktop/src/lib/native/window.ts`

- [ ] Both window configs: `width 1280`, `height 820`, `minWidth 720`, `minHeight 560`, `center true`, `preventOverflow true`. macOS also gets `theme "Dark"`. The macOS file replaces the whole `windows` array, so repeat the fields there.
- [ ] `lib.rs` (macOS): `const MACOS_ZOOM: f64 = 0.9;`. `apply_window_material` calls `set_zoom(MACOS_ZOOM)` on the `main` webview window, logs an error instead of panicking, and returns `"vibrancy"`.
- [ ] `window.ts`: `export const MACOS_ZOOM = 0.9` (keep in sync with lib.rs). The inset CSS variables become `84 / MACOS_ZOOM` and `40 / MACOS_ZOOM` px when the material is `"vibrancy"`.
- [ ] `cargo test` in `src-tauri`, `bun run typecheck`, then commit.

### Task 2: Blur visible, Dark-only, reduced transparency

**Files:** `apps/desktop/src/workspace/Workspace.css` (lines 15–18), `apps/desktop/src/styles/global.css`

- [ ] Under `html[data-material="vibrancy"]`, `.ws-nav` and `.ws-aside` use the design's tints at roughly 45–70% alpha instead of 80–92%. Tune against a bright window behind the app, using captures.
- [ ] `@media (prefers-reduced-transparency: reduce)`: the panes are opaque (`--ox-window-bg`).
- [ ] Commit.

### Task 3: Traffic-light clearance

**Files:** `apps/desktop/src/workspace/Workspace.css`, `apps/desktop/src/workspace/ChatPane.tsx`

- [ ] Narrow layout: `.ws-bar { padding-left: max(6px, var(--titlebar-inset-left)) }` (physical left, because the traffic lights are physical). Add `data-tauri-drag-region` to `.ws-bar` and `.ws-who`.
- [ ] Wide layout with the left panel collapsed: `.ws-header` gets `padding-left: max(28px, var(--titlebar-inset-left))`.
- [ ] Commit.

### Task 4: Both panels collapsible, with motion

**Files:** `apps/desktop/src/workspace/Workspace.tsx`, `apps/desktop/src/workspace/ChatPane.tsx`, `apps/desktop/src/workspace/Workspace.css`

**Interfaces:**
- `Workspace` state `collapsed: { nav: boolean; aside: boolean }`, mirrored to `data-nav` and `data-aside` (`"open" | "closed"`) on `.ws`. It replaces `data-collapsed`, and every `data-collapsed` selector moves to `data-nav="closed"`.
- New `ChatPane` props `asideOpen: boolean` and `onToggleAside: () => void`. The new header button is labelled "Hide activity" or "Show activity", with `aria-expanded` and `aria-controls="ws-activity"`, and shows the mirrored `SidebarIcon`.

- [ ] Wide layout only (`min-width: 861px`): a closed pane gets `margin-inline-start: -264px` for the nav or `margin-inline-end: -320px` for the aside, plus `visibility: hidden`, with `transition: margin .32s var(--ease), visibility 0s linear .32s`. Opening transitions visibility with no delay.
- [ ] Focus moves to the opposite toggle after collapsing or expanding, the same way as the existing nav collapse.
- [ ] Reduced motion: `transition: none`.
- [ ] Narrow layout: drawers ignore `data-nav` and `data-aside`.
- [ ] `bun run --cwd apps/desktop test`, typecheck, then commit.

### Task 5: Check in the real app

- [ ] Run `VITE_API_URL=https://netmesh-api.s-tanwar.workers.dev bun run --cwd apps/desktop tauri build --bundles app`.
- [ ] Tell Shubham, quit the app, `ditto` the build into `/Applications`, then run `lsregister -u` on the build and `lsregister -f` on `/Applications/Oryxa.app`.
- [ ] Capture the window and check:
  - the default size, centered;
  - dragging to the minimum size;
  - half screen and full screen;
  - blur with a bright window behind;
  - the narrow layout's bar and drawers;
  - both collapses, including toggling mid-animation;
  - the Light mode appearance.
- [ ] Run a `better-interface` review pass, then open a PR with `Fixes` lines and the screenshots.
