import { describe, expect, it } from "vitest";
import { modelRows, shortName } from "./ModelPicker";

const def = { value: "default", name: "Default (recommended)", description: "Opus 5.5 · Best for everyday, complex tasks", efforts: ["low" as const] };
const opus = { value: "opus", name: "Opus", description: "Opus 5.5 · Best for everyday, complex tasks" };
const haiku = { value: "haiku", name: "Haiku", description: "Fastest for quick answers" };

describe("model picker rows", () => {
  it("names the default by the model it stands for", () => {
    expect(shortName(def)).toBe("Opus 5.5");
    expect(shortName({ ...def, description: "Use the default model (currently Sonnet 5.5)" })).toBe("Sonnet 5.5");
    expect(shortName({ ...def, description: "" })).toBe("Default (recommended)");
  });
  it("keeps other names unless the description gives the version", () => {
    expect(shortName(opus)).toBe("Opus 5.5");
    expect(shortName(haiku)).toBe("Haiku");
  });
  it("folds the model the default stands for into the default row", () => {
    expect(modelRows([def, opus, haiku])).toEqual([def, haiku]);
    expect(modelRows([opus, haiku])).toEqual([opus, haiku]);
  });
});
