// Bundles one page entry into a single script that runs from file://, for
// screenshots where a headless browser cannot reach the dev server.
// Usage: see shot.sh.
import path from "node:path";
import { defineConfig } from "vite";

const web = path.resolve(import.meta.dirname, "..");
const entry = process.env.SHOT_ENTRY ?? "main";
const out = process.env.SHOT_OUT ?? "/dev/shm/ccstream-shot";

export default defineConfig({
  root: web,
  logLevel: "warn",
  build: {
    outDir: path.join(out, "build"),
    emptyOutDir: true,
    assetsInlineLimit: 100_000_000,
    cssCodeSplit: false,
    minify: false,
    lib: { entry: path.join(web, "src", `${entry}.ts`), formats: ["iife"], name: "ccstream", fileName: () => "page.js", cssFileName: "page" },
  },
});
