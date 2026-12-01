import { defineConfig } from "vite";

/** The renderer is served on loopback only; the stream server accepts http://localhost origins. */
export default defineConfig({
  root: import.meta.dirname,
  server: { host: "127.0.0.1", port: 4781, strictPort: true },
  preview: { host: "127.0.0.1", port: 4781, strictPort: true },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: `${import.meta.dirname}/index.html`,
        kit: `${import.meta.dirname}/kit.html`,
        hall: `${import.meta.dirname}/hall.html`,
        sound: `${import.meta.dirname}/sound.html`,
      },
    },
  },
});
