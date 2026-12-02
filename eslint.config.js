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
      `../../${otherId}/**`,
      `../../../${otherId}/**`,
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
              group: ["../launcher/**", "../../launcher/**", "../../../launcher/**"],
              message: "Games cannot import internals from src/launcher/.",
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
      "dist/**",
      "node_modules/**",
      "coverage/**",
      "playwright-report/**",
      "test-results/**",
      "xbox-uwp/**",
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
    files: ["*.config.{js,ts}"],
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
              group: ["../games/**", "../launcher/**"],
              message: "Shared modules in src/shared/ must remain game-agnostic.",
            },
          ],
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
