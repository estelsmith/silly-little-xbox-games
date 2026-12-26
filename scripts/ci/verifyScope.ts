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
  readonly changedGames: readonly string[];
  readonly registryChanged: boolean;
  readonly prettierTargets: readonly string[] | "all";
  readonly eslintTargets: readonly string[] | "all";
  readonly vitestTargets: readonly string[] | "all";
  readonly vitestCoverage: boolean;
}

const ALL_ZEROS_SHA_RE = /^0+$/;
const GAME_FILE_RE = /^src\/games\/([^/]+)\/(.+)$/;
const ASSET_SRC_FILE_RE = /^assets-src\/([^/]+)\/(.+)$/;
const LINTABLE_CODE_EXT_RE = /\.(?:[cm]?[jt]s)$/;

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
    changedGames: [],
    registryChanged: false,
    prettierTargets: "all",
    eslintTargets: "all",
    vitestTargets: "all",
    vitestCoverage: true,
  };
}

function isIsolatedDocOrHostPath(filePath: string): boolean {
  return (
    filePath === "README.md" ||
    filePath === "AGENTS.md" ||
    filePath.startsWith("docs/") ||
    filePath.startsWith("xbox-uwp/")
  );
}

/**
 * Classifies a set of changed repo-relative paths into either a `"full"` or `"scoped"`
 * verification plan.
 *
 * Uses a strict allowlist backed by ESLint's game-isolation rules: only changes confined to
 * existing `src/games/<id>/` modules, `assets-src/<id>/`, `src/games/registry.ts`, `e2e/`,
 * docs, or `xbox-uwp/` qualify for scoped linting/formatting/testing. Any shared/core/config
 * file or deleted game directory falls back to `"full"` verification.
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
  const fullTriggerFiles: string[] = [];
  let registryChanged = false;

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
      if (existingGames.has(gameId)) {
        changedGames.add(gameId);
      }
      prettierFiles.add(filePath);
      continue;
    }

    if (filePath.startsWith("e2e/")) {
      prettierFiles.add(filePath);
      if (LINTABLE_CODE_EXT_RE.test(filePath)) {
        e2eLintFiles.add(filePath);
      }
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
  eslintTargets.push(...[...e2eLintFiles].sort());

  const vitestTargets: string[] = sortedGames.map((gameId) => `src/games/${gameId}`);
  if (sortedGames.length > 0 || registryChanged) {
    vitestTargets.push("tests/gameContracts.test.ts");
  }
  if (registryChanged) {
    vitestTargets.push("tests/navigation.test.ts");
  }

  const reasonParts: string[] = [];
  if (sortedGames.length > 0) {
    reasonParts.push(`game(s): ${sortedGames.join(", ")}`);
  }
  if (registryChanged) {
    reasonParts.push("registry");
  }
  if (e2eLintFiles.size > 0) {
    reasonParts.push("e2e");
  }
  if (reasonParts.length === 0) {
    reasonParts.push("docs/assets/host only");
  }

  return {
    mode: "scoped",
    reason: `Scoped verification (${reasonParts.join("; ")})`,
    changedGames: sortedGames,
    registryChanged,
    prettierTargets: [...prettierFiles].sort(),
    eslintTargets,
    vitestTargets,
    vitestCoverage: false,
  };
}

export type VerifyStepTool = "node" | "prettier" | "tsc" | "eslint" | "knip" | "vitest" | "vite";

export interface VerifyCommandSpec {
  readonly label: string;
  readonly tool: VerifyStepTool;
  readonly args: readonly string[];
}

export interface VerifyLaneSpec {
  readonly id: "static" | "typecheck" | "lint" | "test";
  readonly commands: readonly VerifyCommandSpec[];
  readonly skipReason?: string;
}

export interface BuildVerifyLanesOptions {
  readonly includeBuild: boolean;
  readonly tscCacheFile?: string;
  readonly vitestMaxWorkers?: number;
  readonly pathExists?: (repoRelativePath: string) => boolean;
}

export function buildVerifyLanes(
  plan: VerifyPlan,
  options: BuildVerifyLanesOptions,
): readonly VerifyLaneSpec[] {
  const pathExists = options.pathExists ?? (() => true);

  const staticCommands: VerifyCommandSpec[] = [
    { label: "assets:check", tool: "node", args: ["scripts/assets/cli.ts", "check"] },
    { label: "assets3d:check", tool: "node", args: ["scripts/assets3d/cli.ts", "check"] },
    { label: "audio:check", tool: "node", args: ["scripts/audio/cli.ts", "check"] },
  ];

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

  if (options.includeBuild) {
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

  const testLane: VerifyLaneSpec = (() => {
    const workerArgs =
      options.vitestMaxWorkers !== undefined && options.vitestMaxWorkers > 0
        ? ["--maxWorkers", String(options.vitestMaxWorkers)]
        : [];

    if (plan.vitestTargets === "all") {
      const args = ["run", ...(plan.vitestCoverage ? ["--coverage"] : []), ...workerArgs];
      return {
        id: "test",
        commands: [{ label: "vitest (full + coverage)", tool: "vitest", args }],
      };
    }

    const existingTestTargets = plan.vitestTargets.filter(pathExists);
    if (existingTestTargets.length === 0) {
      return {
        id: "test",
        commands: [],
        skipReason: "No game or shared code test targets changed",
      };
    }

    const args = [
      "run",
      ...(plan.vitestCoverage ? ["--coverage"] : []),
      ...workerArgs,
      ...existingTestTargets,
    ];
    return {
      id: "test",
      commands: [
        {
          label: `vitest (${String(existingTestTargets.length)} target${existingTestTargets.length === 1 ? "" : "s"})`,
          tool: "vitest",
          args,
        },
      ],
    };
  })();

  return [
    { id: "static", commands: staticCommands },
    { id: "typecheck", commands: [{ label: "tsc --noEmit", tool: "tsc", args: tscArgs }] },
    lintLane,
    testLane,
  ];
}
