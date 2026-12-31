import fs from "node:fs";
import path from "node:path";
import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

const gamesRoot = path.join(import.meta.dirname, "src", "games");
const gameIds = fs
  .readdirSync(gamesRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

const gameIsolationConfigs = gameIds.map((gameId) => {
  const otherGamePatterns = gameIds
    .filter((otherId) => otherId !== gameId)
    .flatMap((otherId) => [
      `../${otherId}`,
      `../${otherId}/**`,
      `../**/${otherId}`,
      `../**/${otherId}/**`,
      `**/games/${otherId}`,
      `**/games/${otherId}/**`,
    ]);

  return {
    files: [`src/games/${gameId}/**/*.ts`],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: otherGamePatterns,
              message: `Games must stay isolated and cannot import internals from another game module.`,
            },
            {
              group: ["../launcher/**", "../../launcher/**", "**/launcher/**"],
              message: "Games cannot import internals from src/launcher/.",
            },
            {
              group: ["../registry*", "../../registry*", "../**/registry*", "**/games/registry*"],
              message: "Games cannot import the central game registry.",
            },
          ],
        },
      ],
    },
  };
});

export default tseslint.config(
  {
    ignores: [
      ".cache/**",
      "dist/**",
      "dist-e2e/**",
      "node_modules/**",
      "coverage/**",
      "playwright-report/**",
      "test-results/**",
      "xbox-uwp/**",
      "public/ktx2/**",
      "public/meshopt/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      // Babylon.js 9 uses TypeScript class-mixin declarations (e.g. StandardMaterialBase)
      // that trigger false positives on valid Material/Mesh subclass assignments.
      "@typescript-eslint/no-unsafe-class-instance-assignment": "off",
    },
  },
  {
    files: ["src/**/*.ts"],
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
  },
  {
    files: ["*.config.{js,ts}", "scripts/**/*.ts"],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
  {
    files: ["tests/**/*.ts", "e2e/**/*.ts"],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.browser,
      },
    },
  },
  {
    files: ["src/shared/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["../games/**", "../launcher/**", "**/games/**", "**/launcher/**"],
              message: "Shared modules in src/shared/ must remain game-agnostic.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/games/**/*.ts", "src/launcher/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: {
      "no-restricted-properties": [
        "error",
        {
          object: "navigator",
          property: "getGamepads",
          message: "Route all gamepad polling through src/shared/input.ts.",
        },
        {
          object: "input",
          property: "keyboard",
          message: "Route all keyboard polling through src/shared/input.ts.",
        },
        {
          object: "input",
          property: "gamepads",
          message: "Route all gamepad polling through src/shared/input.ts.",
        },
      ],
    },
  },
  {
    files: ["e2e/**/*.ts"],
    rules: {
      "no-restricted-properties": [
        "error",
        {
          property: "waitForTimeout",
          message:
            "Avoid fixed waitForTimeout sleeps in E2E tests; use waitForAnimationFrames or waitForFunction.",
        },
      ],
    },
  },
  ...gameIsolationConfigs,
  {
    files: ["eslint.config.js"],
    ...tseslint.configs.disableTypeChecked,
  },
);
