import { describe, expect, it } from "vitest";
import { PANES, keyWidth, paneWidth } from "./Splitter";

const nav = PANES.nav; // 200–400, default 264

describe("paneWidth", () => {
  it("uses the saved width", () => expect(paneWidth(300, nav)).toBe(300));
  it("keeps a saved width within the limits", () => {
    expect(paneWidth(50, nav)).toBe(200);
    expect(paneWidth(9000, nav)).toBe(400);
  });
  it("falls back to the default for a missing or damaged value", () => {
    expect(paneWidth(undefined, nav)).toBe(264);
    expect(paneWidth("300", nav)).toBe(264);
    expect(paneWidth(NaN, nav)).toBe(264);
  });
});

describe("keyWidth", () => {
  it("moves the divider with the arrows: a pane on the left grows to the right", () => {
    expect(keyWidth("ArrowRight", 264, nav, "left")).toBe(274);
    expect(keyWidth("ArrowLeft", 264, nav, "left")).toBe(254);
  });
  it("grows a pane on the right when the divider moves left", () => {
    expect(keyWidth("ArrowLeft", 320, PANES.aside, "right")).toBe(330);
    expect(keyWidth("ArrowRight", 320, PANES.aside, "right")).toBe(310);
  });
  it("stops at the limits", () => {
    expect(keyWidth("ArrowLeft", 205, nav, "left")).toBe(200);
    expect(keyWidth("ArrowRight", 398, nav, "left")).toBe(400);
  });
  it("goes to the limits with Home and End", () => {
    expect(keyWidth("Home", 300, nav, "left")).toBe(200);
    expect(keyWidth("End", 300, nav, "left")).toBe(400);
  });
  it("ignores other keys", () => expect(keyWidth("a", 300, nav, "left")).toBeNull());
});
