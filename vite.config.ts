import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  server: {
    port: 5180,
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
