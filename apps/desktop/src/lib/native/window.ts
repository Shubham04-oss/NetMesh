import { invoke, isTauri } from "@tauri-apps/api/core";

export type WindowMaterial = "vibrancy" | "mica" | "acrylic" | "none";

/**
 * macOS traffic-light area (titleBarStyle "Overlay", trafficLightPosition {x:16,y:20}
 * in src-tauri/tauri.macos.conf.json). Keep in sync if that position changes.
 */
export const MACOS_TITLEBAR_INSET = { left: 84, top: 40 } as const;

/** Native window material in effect; "none" outside Tauri or where unsupported (Linux). */
export async function windowMaterial(): Promise<WindowMaterial> {
  if (!isTauri()) return "none";
  return invoke<WindowMaterial>("window_material");
}

/**
 * Sets `data-material` on <html>, and on macOS the CSS variables
 * `--titlebar-inset-left` / `--titlebar-inset-top` (0px elsewhere) for padding around the traffic lights.
 */
export async function applyWindowMaterial(): Promise<WindowMaterial> {
  const material = await windowMaterial();
  const root = document.documentElement;
  const inset = material === "vibrancy" ? MACOS_TITLEBAR_INSET : { left: 0, top: 0 };
  root.dataset.material = material;
  root.style.setProperty("--titlebar-inset-left", `${inset.left}px`);
  root.style.setProperty("--titlebar-inset-top", `${inset.top}px`);
  return material;
}
