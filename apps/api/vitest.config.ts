import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: { bindings: { WORKOS_API_KEY: "sk_test", WORKOS_CLIENT_ID: "client_test", ANTHROPIC_API_KEY: "sk-ant-test" } },
    }),
  ],
});
