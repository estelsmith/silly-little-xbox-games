import { defineConfig } from "vitest/config";

export default defineConfig({
  assetsInclude: ["**/*.glb"],
  test: {
    testTimeout: 30_000,
    setupFiles: ["tests/helpers/yieldBetweenTests.ts"],
    include: ["tests/**/*.test.ts", "src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/**/*.worker.ts", "src/vite-env.d.ts"],
      thresholds: {
        lines: 85,
        statements: 85,
        functions: 85,
        branches: 75,
      },
    },
  },
});
