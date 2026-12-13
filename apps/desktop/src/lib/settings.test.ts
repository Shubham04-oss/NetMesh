import { describe, expect, it } from "vitest";
import { agentNameOf, avatarOf, checkAgentName, truncateMiddle, type Settings } from "./settings";

describe("settings defaults", () => {
  it("names the agent Atlas until the user picks a name", () => {
    expect(agentNameOf({})).toBe("Atlas");
    expect(agentNameOf({ agentName: "   " })).toBe("Atlas");
    expect(agentNameOf({ agentName: " Nova " })).toBe("Nova");
  });

  it("uses silver for a missing or unknown avatar", () => {
    expect(avatarOf({})).toBe("silver");
    expect(avatarOf({ avatar: "gold" } as unknown as Settings)).toBe("silver");
    expect(avatarOf({ avatar: "rose" })).toBe("rose");
  });
});

describe("checkAgentName", () => {
  it("trims and keeps at most 24 characters", () => {
    expect(checkAgentName("  Nova ")).toEqual({ name: "Nova" });
    expect(checkAgentName("x".repeat(30))).toEqual({ name: "x".repeat(24) });
  });

  it("refuses an empty name", () => {
    expect(checkAgentName("   ")).toEqual({ error: "Enter a name for your agent." });
  });
});

describe("truncateMiddle", () => {
  it("leaves short paths alone and keeps both ends of long ones", () => {
    expect(truncateMiddle("/Users/me/NetMesh")).toBe("/Users/me/NetMesh");
    const long = "/Users/someone/Library/Mobile Documents/com~apple~CloudDocs/Projects/NetMesh";
    const short = truncateMiddle(long, 30);
    expect(short).toHaveLength(30);
    expect(short.startsWith("/Users/")).toBe(true);
    expect(short.endsWith("Projects/NetMesh")).toBe(true);
  });
});
