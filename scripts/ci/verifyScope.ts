type VerifyMode = "full" | "scoped";

export interface VerifyScopeInput {
  /** Repo-relative changed file paths, or `null` when a diff could not be computed. */
  readonly changedFiles: readonly string[] | null;
  /** Existing game directory IDs under `src/games/`. */
  readonly existingGameIds: readonly string[];
  /** Optional explicit reason to force full verification. */
  readonly forceFullReason?: string;
}

export interface VerifyPlan {
  readonly mode: VerifyMode;
  readonly reason: string;
  readonly docsOnly: boolean;
  readonly changedGames: readonly string[];
  readonly registryChanged: boolean;
  readonly prettierTargets: readonly string[] | "all";
  readonly eslintTargets: readonly string[] | "all";
  readonly vitestTargets: readonly string[] | "all";
}

const ALL_ZEROS_SHA_RE = /^0+$/;
const GAME_FILE_RE = /^src\/games\/([^/]+)\/(.+)$/;
const ASSET_SRC_FILE_RE = /^assets-src\/([^/]+)\/(.+)$/;
const TOP_LEVEL_TEST_FILE_RE = /^tests\/[^/]+\.test\.ts$/;
const LINTABLE_CODE_EXT_RE = /\.(?:[cm]?[jt]s)$/;

/**
 * Long simulation tests, named `*.sim.test.ts`. V8 coverage makes their tight loops about three
 * times slower and they add almost nothing to it, so full mode runs them in their own lane without
 * coverage. `test:coverage` in package.json does the same.
 */
export const SIM_TEST_GLOB = "**/*.sim.test.ts";
export const SIM_TEST_FILTER = ".sim.test.ts";

export function normalizeRepoPath(rawPath: string): string {
  return rawPath.trim().replace(/\\/g, "/").replace(/^\.\//, "");
}

export function isUsableGitRef(ref: string | undefined): ref is string {
  if (!ref) {
    return false;
  }
  const trimmed = ref.trim();
  return trimmed.length > 0 && !ALL_ZEROS_SHA_RE.test(trimmed);
}

function buildFullVerifyPlan(reason: string): VerifyPlan {
  return {
    mode: "full",
    reason,
    docsOnly: false,
    changedGames: [],
    registryChanged: false,
    prettierTargets: "all",
    eslintTargets: "all",
    vitestTargets: "all",
  };
}

function isIsolatedDocOrHostPath(filePath: string): boolean {
  return (
    filePath === "README.md" ||
    filePath === "AGENTS.md" ||
    filePath.startsWith("docs/") ||
    filePath.startsWith(".agents/") ||
    filePath.startsWith(".claude/") ||
    filePath.startsWith("xbox-uwp/")
  );
}

/**
 * Classifies a set of changed repo-relative paths into either a `"full"` or `"scoped"`
 * verification plan.
 *
 * Uses a strict allowlist backed by ESLint's game-isolation rules: only changes confined to
 * existing `src/games/<id>/` modules, `assets-src/<id>/`, `src/games/registry.ts`, `e2e/`,
 * top-level `tests/*.test.ts` files, docs, agent docs, or `xbox-uwp/` qualify for scoped
 * linting/formatting/testing. Any shared/core/config file (including `tests/helpers/`) or deleted
 * game directory falls back to `"full"` verification.
 */
export function resolveVerifyPlan(input: VerifyScopeInput): VerifyPlan {
  if (input.forceFullReason) {
    return buildFullVerifyPlan(input.forceFullReason);
  }

  if (input.changedFiles === null) {
    return buildFullVerifyPlan("No base commit available for diff");
  }

  const normalizedFiles = input.changedFiles
    .map(normalizeRepoPath)
    .filter((filePath) => filePath.length > 0);

  if (normalizedFiles.length === 0) {
    return buildFullVerifyPlan("No changed files detected; running full verification");
  }

  const existingGames = new Set(input.existingGameIds);
  const changedGames = new Set<string>();
  const prettierFiles = new Set<string>();
  const e2eLintFiles = new Set<string>();
  const testFiles = new Set<string>();
  const fullTriggerFiles: string[] = [];
  let registryChanged = false;
  let e2eChanged = false;

  for (const filePath of normalizedFiles) {
    if (filePath === "src/games/registry.ts") {
      registryChanged = true;
      prettierFiles.add(filePath);
      continue;
    }

    const gameMatch = GAME_FILE_RE.exec(filePath);
    if (gameMatch) {
      const gameId = gameMatch[1] ?? "";
      if (!existingGames.has(gameId)) {
        fullTriggerFiles.push(filePath);
        continue;
      }
      changedGames.add(gameId);
      prettierFiles.add(filePath);
      continue;
    }

    const assetSrcMatch = ASSET_SRC_FILE_RE.exec(filePath);
    if (assetSrcMatch) {
      const gameId = assetSrcMatch[1] ?? "";
      if (!existingGames.has(gameId)) {
        fullTriggerFiles.push(filePath);
        continue;
      }
      changedGames.add(gameId);
      prettierFiles.add(filePath);
      continue;
    }

    if (filePath.startsWith("e2e/")) {
      e2eChanged = true;
      prettierFiles.add(filePath);
      if (LINTABLE_CODE_EXT_RE.test(filePath)) {
        e2eLintFiles.add(filePath);
      }
      continue;
    }

    // Nothing imports a test file, so changing one can only affect itself.
    if (TOP_LEVEL_TEST_FILE_RE.test(filePath)) {
      prettierFiles.add(filePath);
      testFiles.add(filePath);
      continue;
    }

    if (isIsolatedDocOrHostPath(filePath)) {
      prettierFiles.add(filePath);
      continue;
    }

    fullTriggerFiles.push(filePath);
  }

  if (fullTriggerFiles.length > 0) {
    const preview = fullTriggerFiles.slice(0, 3).join(", ");
    const suffix =
      fullTriggerFiles.length > 3 ? ` (+${String(fullTriggerFiles.length - 3)} more)` : "";
    return buildFullVerifyPlan(`Shared/core files changed: ${preview}${suffix}`);
  }

  const sortedGames = [...changedGames].sort();

  const eslintTargets: string[] = sortedGames.map((gameId) => `src/games/${gameId}`);
  if (registryChanged) {
    eslintTargets.push("src/games/registry.ts");
  }
  eslintTargets.push(...[...e2eLintFiles].sort(), ...[...testFiles].sort());

  const vitestTargets = new Set(sortedGames.map((gameId) => `src/games/${gameId}`));
  if (sortedGames.length > 0 || registryChanged) {
    vitestTargets.add("tests/gameContracts.test.ts");
  }
  if (registryChanged) {
    vitestTargets.add("tests/navigation.test.ts");
  }
  for (const testFile of [...testFiles].sort()) {
    vitestTargets.add(testFile);
  }

  const docsOnly =
    sortedGames.length === 0 && !registryChanged && !e2eChanged && testFiles.size === 0;

  const reasonParts: string[] = [];
  if (sortedGames.length > 0) {
    reasonParts.push(`game(s): ${sortedGames.join(", ")}`);
  }
  if (registryChanged) {
    reasonParts.push("registry");
  }
  if (e2eChanged) {
    reasonParts.push("e2e");
  }
  if (testFiles.size > 0) {
    reasonParts.push("tests");
  }
  if (reasonParts.length === 0) {
    reasonParts.push("docs/host only");
  }

  return {
    mode: "scoped",
    reason: `Scoped verification (${reasonParts.join("; ")})`,
    docsOnly,
    changedGames: sortedGames,
    registryChanged,
    prettierTargets: [...prettierFiles].sort(),
    eslintTargets,
    vitestTargets: [...vitestTargets],
  };
}

export type VerifyStepTool = "node" | "prettier" | "tsc" | "eslint" | "knip" | "vitest" | "vite";

export interface VerifyCommandSpec {
  readonly label: string;
  readonly tool: VerifyStepTool;
  readonly args: readonly string[];
}

export const VERIFY_LANE_IDS = ["static", "typecheck", "lint", "test", "sims"] as const;
export type VerifyLaneId = (typeof VERIFY_LANE_IDS)[number];

export function isVerifyLaneId(value: string): value is VerifyLaneId {
  return (VERIFY_LANE_IDS as readonly string[]).includes(value);
}

export interface VerifyLaneSpec {
  readonly id: VerifyLaneId;
  readonly commands: readonly VerifyCommandSpec[];
  readonly skipReason?: string;
}

export interface BuildVerifyLanesOptions {
  readonly includeBuild: boolean;
  /**
   * When true, always run `vite build` if `includeBuild` is true — even on `docsOnly` changes
   * (needed by `deploy.yml` so `dist/` is produced for GitHub Pages upload).
   */
  readonly forceBuild?: boolean;
  readonly tscCacheFile?: string;
  readonly vitestMaxWorkers?: number;
  readonly pathExists?: (repoRelativePath: string) => boolean;
  /** Lists repo-relative `*.sim.test.ts` paths inside a game directory for scoped `sims` runs. */
  readonly findSimTestFiles?: (gameId: string) => readonly string[];
}

export function shouldForceBuild(options: {
  readonly explicitBuildFlag: boolean;
  readonly githubEventName?: string;
}): boolean {
  // PR workflows (`ci.yml`) do not upload Pages artifacts, so docs-only PRs can safely skip
  // `vite build` even though shared `verify.yml` passes `--build`. Deploy workflows (`push`,
  // `workflow_dispatch`) still build `dist/` for Pages upload.
  if (
    options.githubEventName === "pull_request" ||
    options.githubEventName === "pull_request_target"
  ) {
    return false;
  }
  return options.explicitBuildFlag;
}

export function buildVerifyLanes(
  plan: VerifyPlan,
  options: BuildVerifyLanesOptions,
): readonly VerifyLaneSpec[] {
  const pathExists = options.pathExists ?? (() => true);
  const findSimTestFiles = options.findSimTestFiles ?? (() => []);

  const staticCommands: VerifyCommandSpec[] = [];
  if (plan.mode === "full") {
    staticCommands.push(
      { label: "assets:check", tool: "node", args: ["scripts/assets/cli.ts", "check"] },
      { label: "assets3d:check", tool: "node", args: ["scripts/assets3d/cli.ts", "check"] },
      { label: "audio:check", tool: "node", args: ["scripts/audio/cli.ts", "check"] },
    );
  } else {
    for (const gameId of plan.changedGames) {
      staticCommands.push(
        {
          label: `assets:check (${gameId})`,
          tool: "node",
          args: ["scripts/assets/cli.ts", "check", "--game", gameId],
        },
        {
          label: `assets3d:check (${gameId})`,
          tool: "node",
          args: ["scripts/assets3d/cli.ts", "check", "--game", gameId],
        },
        {
          label: `audio:check (${gameId})`,
          tool: "node",
          args: ["scripts/audio/cli.ts", "check", "--game", gameId],
        },
      );
    }
  }

  if (plan.prettierTargets === "all") {
    staticCommands.push({ label: "format:check", tool: "prettier", args: ["--check", "."] });
  } else {
    const existingPrettierTargets = plan.prettierTargets.filter(pathExists);
    if (existingPrettierTargets.length > 0) {
      staticCommands.push({
        label: "format:check (scoped)",
        tool: "prettier",
        args: ["--check", "--ignore-unknown", ...existingPrettierTargets],
      });
    }
  }

  staticCommands.push({ label: "lint:unused", tool: "knip", args: [] });

  const shouldRunBuild = options.includeBuild && (!plan.docsOnly || Boolean(options.forceBuild));
  if (shouldRunBuild) {
    staticCommands.push({ label: "vite build", tool: "vite", args: ["build"] });
  }

  const tscArgs: string[] = ["--noEmit"];
  if (options.tscCacheFile) {
    tscArgs.push("--incremental", "--tsBuildInfoFile", options.tscCacheFile);
  }

  const lintLane: VerifyLaneSpec = (() => {
    if (plan.eslintTargets === "all") {
      return {
        id: "lint",
        commands: [{ label: "eslint (full)", tool: "eslint", args: [".", "--max-warnings", "0"] }],
      };
    }
    const existingLintTargets = plan.eslintTargets.filter(pathExists);
    if (existingLintTargets.length === 0) {
      return {
        id: "lint",
        commands: [],
        skipReason: "No lintable TypeScript/JavaScript targets changed",
      };
    }
    return {
      id: "lint",
      commands: [
        {
          label: `eslint (${String(existingLintTargets.length)} target${existingLintTargets.length === 1 ? "" : "s"})`,
          tool: "eslint",
          args: ["--max-warnings", "0", "--no-error-on-unmatched-pattern", ...existingLintTargets],
        },
      ],
    };
  })();

  const workerArgs =
    options.vitestMaxWorkers !== undefined && options.vitestMaxWorkers > 0
      ? ["--maxWorkers", String(options.vitestMaxWorkers)]
      : [];

  const existingScopedTestTargets =
    plan.vitestTargets === "all" ? null : plan.vitestTargets.filter(pathExists);

  const testLane: VerifyLaneSpec = (() => {
    if (existingScopedTestTargets === null) {
      const args = ["run", "--coverage", "--exclude", SIM_TEST_GLOB, ...workerArgs];
      return {
        id: "test",
        commands: [{ label: "vitest (full + coverage)", tool: "vitest", args }],
      };
    }

    if (existingScopedTestTargets.length === 0) {
      return {
        id: "test",
        commands: [],
        skipReason: "No game or shared code test targets changed",
      };
    }

    if (plan.changedGames.length > 0) {
      const coverageIncludeArgs = plan.changedGames.flatMap((gameId) => [
        "--coverage.include",
        `src/games/${gameId}/**/*.ts`,
      ]);
      const args = [
        "run",
        "--coverage",
        ...coverageIncludeArgs,
        "--exclude",
        SIM_TEST_GLOB,
        ...workerArgs,
        ...existingScopedTestTargets,
      ];
      return {
        id: "test",
        commands: [
          {
            label: `vitest (${String(existingScopedTestTargets.length)} target${existingScopedTestTargets.length === 1 ? "" : "s"} + coverage)`,
            tool: "vitest",
            args,
          },
        ],
      };
    }

    const args = ["run", ...workerArgs, ...existingScopedTestTargets];
    return {
      id: "test",
      commands: [
        {
          label: `vitest (${String(existingScopedTestTargets.length)} target${existingScopedTestTargets.length === 1 ? "" : "s"})`,
          tool: "vitest",
          args,
        },
      ],
    };
  })();

  const simsLane: VerifyLaneSpec = (() => {
    if (existingScopedTestTargets === null) {
      return {
        id: "sims",
        commands: [
          {
            label: "vitest (long simulations)",
            tool: "vitest",
            args: ["run", ...workerArgs, SIM_TEST_FILTER],
          },
        ],
      };
    }

    if (existingScopedTestTargets.length === 0) {
      return {
        id: "sims",
        commands: [],
        skipReason: "No game or shared code test targets changed",
      };
    }

    if (plan.changedGames.length === 0) {
      return {
        id: "sims",
        commands: [],
        skipReason: "Scoped non-game tests run directly in the test lane",
      };
    }

    const simTargets = new Set<string>();
    for (const gameId of plan.changedGames) {
      for (const simFile of findSimTestFiles(gameId)) {
        const normalized = normalizeRepoPath(simFile);
        if (normalized.length > 0 && pathExists(normalized)) {
          simTargets.add(normalized);
        }
      }
    }
    for (const target of existingScopedTestTargets) {
      if (target.endsWith(SIM_TEST_FILTER)) {
        simTargets.add(target);
      }
    }

    const sortedSimTargets = [...simTargets].sort();
    if (sortedSimTargets.length === 0) {
      return {
        id: "sims",
        commands: [],
        skipReason: "No long simulation tests (*.sim.test.ts) in changed game(s)",
      };
    }

    return {
      id: "sims",
      commands: [
        {
          label: `vitest (scoped simulations: ${String(sortedSimTargets.length)} file${sortedSimTargets.length === 1 ? "" : "s"})`,
          tool: "vitest",
          args: ["run", ...workerArgs, ...sortedSimTargets],
        },
      ],
    };
  })();

  return [
    { id: "static", commands: staticCommands },
    { id: "typecheck", commands: [{ label: "tsc --noEmit", tool: "tsc", args: tscArgs }] },
    lintLane,
    testLane,
    simsLane,
  ];
}
