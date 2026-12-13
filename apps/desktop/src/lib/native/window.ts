import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isMac } from "../commands";

export type WindowMaterial = "vibrancy" | "mica" | "acrylic" | "none";

/**
 * macOS traffic-light area (titleBarStyle "Overlay", trafficLightPosition {x:16,y:20}
 * in src-tauri/tauri.macos.conf.json). Keep in sync if that position changes.
 */
export const MACOS_TITLEBAR_INSET = { left: 84, top: 40 } as const;

/** Webview zoom on macOS. Keep in sync with `MACOS_ZOOM` in src-tauri/src/lib.rs. */
export const MACOS_ZOOM = 0.9;

/** Native window material in effect; "none" outside Tauri or where unsupported (Linux). */
export async function windowMaterial(): Promise<WindowMaterial> {
  if (!isTauri()) return "none";
  return invoke<WindowMaterial>("window_material");
}

/**
 * Sets `data-material` on <html>, and on macOS the CSS variables
 * `--titlebar-inset-left` / `--titlebar-inset-top` (0px elsewhere) for padding around the traffic lights.
 * On macOS, Reduce Transparency makes the material "none" (an opaque page) while it is on.
 */
export async function applyWindowMaterial(): Promise<WindowMaterial> {
  const root = document.documentElement;
  if (isTauri()) void listen<WindowMaterial>("window-material", (e) => { root.dataset.material = e.payload; });
  const material = await windowMaterial();
  // The inset is in points; the zoomed page measures in CSS px.
  const mac = isTauri() && isMac;
  root.dataset.material = material;
  root.style.setProperty("--titlebar-inset-left", `${mac ? MACOS_TITLEBAR_INSET.left / MACOS_ZOOM : 0}px`);
  root.style.setProperty("--titlebar-inset-top", `${mac ? MACOS_TITLEBAR_INSET.top / MACOS_ZOOM : 0}px`);
  return material;
}

/** The window's title: the Window menu, Mission Control and ⌘` show it (the title bar hides it). */
export async function setWindowTitle(title: string) {
  if (isTauri()) await getCurrentWindow().setTitle(title).catch(() => {});
}
