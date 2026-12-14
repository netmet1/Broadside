/**
 * Bundles the wheel test's probe page: the real xterm plus `src/lib`, through
 * the `@/` alias the app uses. Separate from the app's config, like the help
 * PDF's: no Tailwind, no Tauri, one page.
 */

import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  logLevel: "warn",
  base: "./",
  resolve: { alias: { "@": fileURLToPath(new URL("../../src", import.meta.url)) } },
  build: {
    // Inside node_modules so it is already ignored by git and every tool.
    outDir: fileURLToPath(new URL("../../node_modules/.cache/wheel-test", import.meta.url)),
    emptyOutDir: true,
    minify: false,
  },
});
