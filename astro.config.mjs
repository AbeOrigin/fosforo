import { defineConfig } from "astro/config";
import amplify from "@aws-amplifygen3/adapter-astro";

export default defineConfig({
  output: "server",
  adapter: amplify(),
  // Nothing inline: the CSP is default-src 'self' with no inline scripts (§5).
  vite: { build: { assetsInlineLimit: 0 } },
});
