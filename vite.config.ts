import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";

export default defineConfig(({ mode }) => ({
  root: resolve(import.meta.dirname, "web"),
  plugins: [react(), {
    name: "prayer-sprite",
    transformIndexHtml(html) {
      const sprite = readFileSync(resolve(import.meta.dirname, "web/assets/prayer-girl.png")).toString("base64");
      return html.replace("__PRAYER_SPRITE__", "data:image/png;base64," + sprite);
    },
  }],
  build: { outDir: resolve(import.meta.dirname, mode === "desktop" ? "dist/desktop" : "dist/web"), emptyOutDir: true, rollupOptions: { output: { inlineDynamicImports: mode === "desktop" } } },
  server: { host: "127.0.0.1" },
}));
