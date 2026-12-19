import { defineConfig } from "astro/config";
import amplify from "@aws-amplifygen3/adapter-astro";

export default defineConfig({
  output: "server",
  adapter: amplify(),
  // Nada inline: la CSP es default-src 'self' sin scripts inline (§5).
  vite: { build: { assetsInlineLimit: 0 } },
});
