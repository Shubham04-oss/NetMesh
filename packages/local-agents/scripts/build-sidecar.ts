// Compiles the agent sidecar to apps/desktop/src-tauri/binaries/oryxa-agent-<target-triple>,
// the name Tauri's externalBin expects. Claude Code itself is not embedded (300 MB): the sidecar uses the user's install.
import { $ } from "bun";
import { join } from "node:path";

const triple = (await $`rustc -vV`.text()).match(/^host: (.+)$/m)?.[1];
if (!triple) throw new Error("rustc -vV printed no host triple");
const exe = process.platform === "win32" ? ".exe" : "";
const out = join(import.meta.dir, `../../../apps/desktop/src-tauri/binaries/oryxa-agent-${triple}${exe}`);
await $`bun build ${join(import.meta.dir, "../src/sidecar.ts")} --compile --minify --outfile ${out}`;
console.log(`built ${out}`);
