import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";

// WRANGLER_CONFIG lets an existing deployment build with its own git-ignored
// config (for example wrangler.local.jsonc) while the repo keeps a placeholder.
const configPath = process.env.WRANGLER_CONFIG || "wrangler.jsonc";

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare({ configPath })],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@shared": fileURLToPath(new URL("./shared", import.meta.url)),
    },
  },
  server: { port: 5173 },
});
