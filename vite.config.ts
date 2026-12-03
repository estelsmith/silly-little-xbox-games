import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  server: {
    port: 5180,
    open: true,
  },
  preview: {
    port: 4180,
  },
  build: {
    outDir: "dist",
    assetsDir: "assets",
    sourcemap: false,
  },
});
