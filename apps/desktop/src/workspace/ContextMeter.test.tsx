import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ContextMeter } from "./ContextMeter";

describe("context meter", () => {
  it("says how full the context is, and warns from 80%", () => {
    expect(renderToStaticMarkup(<ContextMeter used={42_000} max={100_000} />)).toContain('aria-label="Context 42% full"');
    const high = renderToStaticMarkup(<ContextMeter used={80_000} max={100_000} />);
    expect(high).toContain('aria-label="Context 80% full. Older messages get summarized soon."');
    expect(high).toContain("data-high");
  });
});
