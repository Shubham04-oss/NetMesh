import { workspaceAgent } from "./index";

const [prompt, cwd = process.cwd()] = process.argv.slice(2);
if (!prompt) {
  console.error('usage: bun src/cli.ts "<question>" [folder]');
  process.exit(1);
}

for await (const msg of workspaceAgent(prompt, cwd)) {
  if (msg.type === "assistant") {
    for (const block of msg.message.content) if (block.type === "text") process.stdout.write(block.text + "\n");
  } else if (msg.type === "result") {
    console.error(`\n[${msg.subtype}] turns=${msg.num_turns} cost=$${msg.total_cost_usd.toFixed(4)}`);
  }
}
