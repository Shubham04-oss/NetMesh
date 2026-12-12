import { expect, test } from "bun:test";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { toStatus } from "./events";

const at = "/bin/claude";

test("maps a Claude plan sign-in", () => {
  expect(toStatus("1", at, { claude_code_version: "2.1.3", account: { email: "a@b.c", organization: "Org", subscriptionType: "Claude Team", apiProvider: "firstParty" } }))
    .toEqual({ id: "1", type: "status", installed: true, path: at, version: "2.1.3", signedIn: true, email: "a@b.c", organization: "Org", plan: "Claude Team", billing: "plan" });
});

test("maps an API key, signed in or not", () => {
  expect(toStatus("1", at, { account: { tokenSource: "claude.ai", apiKeySource: "ANTHROPIC_API_KEY" } }))
    .toEqual({ id: "1", type: "status", installed: true, path: at, signedIn: true, billing: "apiKey" });
  expect(toStatus("1", at, { account: { tokenSource: "none", apiKeySource: "ANTHROPIC_API_KEY" } }))
    .toMatchObject({ signedIn: false, billing: "apiKey" });
});

test("maps signed out", () => {
  const e = toStatus("1", at, { claude_code_version: "2.1.3", account: { tokenSource: "none", apiProvider: "firstParty" } });
  expect(JSON.parse(JSON.stringify(e))).toEqual({ id: "1", type: "status", installed: true, path: at, version: "2.1.3", signedIn: false });
});

// findClaude also looks in these two folders whatever PATH says, so the test cannot run on a machine with Claude Code there.
test.skipIf(["/opt/homebrew/bin/claude", "/usr/local/bin/claude"].some((p) => existsSync(p)))("sidecar answers status when Claude Code isn't installed", async () => {
  const home = mkdtempSync(join(tmpdir(), "oryxa-home-"));
  const proc = Bun.spawn([process.execPath, join(import.meta.dir, "sidecar.ts")], {
    env: { HOME: home, PATH: home }, stdin: "pipe", stdout: "pipe",
  });
  proc.stdin.write(JSON.stringify({ type: "status", id: "s1" }) + "\n");
  proc.stdin.end();
  expect(JSON.parse(await new Response(proc.stdout).text())).toEqual({ id: "s1", type: "status", installed: false });
});

test("lists the models Claude Code offers, with effort levels where they apply", () => {
  const e = toStatus("1", at, { account: { email: "a@b.c" }, models: [
    { value: "default", displayName: "Default (recommended)", description: "Opus", supportsEffort: true, supportedEffortLevels: ["low", "high"] },
    { value: "haiku", displayName: "Haiku", description: "Fast" },
  ] });
  expect(e).toMatchObject({ models: [
    { value: "default", name: "Default (recommended)", description: "Opus", efforts: ["low", "high"] },
    { value: "haiku", name: "Haiku", description: "Fast" },
  ] });
});
