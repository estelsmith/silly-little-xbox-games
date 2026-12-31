import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  SIM_TEST_FILTER,
  SIM_TEST_GLOB,
  VERIFY_LANE_IDS,
  buildVerifyLanes,
  isUsableGitRef,
  normalizeRepoPath,
  resolveVerifyPlan,
  shouldForceBuild,
} from "../scripts/ci/verifyScope.ts";

const GAMES = [
  "highway-interceptor",
  "hoppers-crossing",
  "im-diggin-your-hole",
  "night-of-the-shape",
  "paint-the-bar-red",
  "riff-and-reload",
  "squirrel-with-a-gun",
] as const;

describe("CI verify scope helpers", () => {
  it("normalizes repo paths and validates git refs", () => {
    expect(normalizeRepoPath(" ./src\\games\\hoppers-crossing\\index.ts ")).toBe(
      "src/games/hoppers-crossing/index.ts",
    );
    expect(isUsableGitRef(undefined)).toBe(false);
    expect(isUsableGitRef("")).toBe(false);
    expect(isUsableGitRef("0000000000000000000000000000000000000000")).toBe(false);
    expect(isUsableGitRef("0524134")).toBe(true);
    expect(isUsableGitRef("HEAD~1")).toBe(true);
  });

  it("falls back to full mode when diff is unavailable, empty, or forced", () => {
    expect(
      resolveVerifyPlan({
        changedFiles: null,
        existingGameIds: GAMES,
      }),
    ).toMatchObject({
      mode: "full",
      prettierTargets: "all",
      eslintTargets: "all",
      vitestTargets: "all",
    });

    expect(
      resolveVerifyPlan({
        changedFiles: [],
        existingGameIds: GAMES,
      }).mode,
    ).toBe("full");

    expect(
      resolveVerifyPlan({
        changedFiles: ["src/games/hoppers-crossing/index.ts"],
        existingGameIds: GAMES,
        forceFullReason: "workflow_dispatch",
      }),
    ).toMatchObject({
      mode: "full",
      reason: "workflow_dispatch",
    });
  });

  it("scopes verification to changed game(s) plus gameContracts when only game files change", () => {
    const plan = resolveVerifyPlan({
      changedFiles: [
        "src/games/paint-the-bar-red/simulation.ts",
        "src/games/paint-the-bar-red/worldRenderer.ts",
        "assets-src/paint-the-bar-red/models.json",
      ],
      existingGameIds: GAMES,
    });

    expect(plan).toEqual({
      mode: "scoped",
      reason: "Scoped verification (game(s): paint-the-bar-red)",
      docsOnly: false,
      changedGames: ["paint-the-bar-red"],
      registryChanged: false,
      prettierTargets: [
        "assets-src/paint-the-bar-red/models.json",
        "src/games/paint-the-bar-red/simulation.ts",
        "src/games/paint-the-bar-red/worldRenderer.ts",
      ],
      eslintTargets: ["src/games/paint-the-bar-red"],
      vitestTargets: ["src/games/paint-the-bar-red", "tests/gameContracts.test.ts"],
    });
  });

  it("handles multi-game + registry + e2e + docs edits in scoped mode", () => {
    const plan = resolveVerifyPlan({
      changedFiles: [
        "src/games/squirrel-with-a-gun/levels.ts",
        "src/games/hoppers-crossing/scene/hoppersScene.ts",
        "src/games/registry.ts",
        "e2e/squirrel-with-a-gun.spec.ts",
        "e2e/__screenshots__/squirrel-with-a-gun/title.png",
        "README.md",
      ],
      existingGameIds: GAMES,
    });

    expect(plan.mode).toBe("scoped");
    expect(plan.changedGames).toEqual(["hoppers-crossing", "squirrel-with-a-gun"]);
    expect(plan.registryChanged).toBe(true);
    expect(plan.eslintTargets).toEqual([
      "src/games/hoppers-crossing",
      "src/games/squirrel-with-a-gun",
      "src/games/registry.ts",
      "e2e/squirrel-with-a-gun.spec.ts",
    ]);
    expect(plan.vitestTargets).toEqual([
      "src/games/hoppers-crossing",
      "src/games/squirrel-with-a-gun",
      "tests/gameContracts.test.ts",
      "tests/navigation.test.ts",
    ]);
    expect(plan.prettierTargets).toContain("README.md");
    expect(plan.prettierTargets).toContain("e2e/__screenshots__/squirrel-with-a-gun/title.png");
  });

  it("skips eslint and vitest targets for docs-only or xbox-uwp-only changes", () => {
    const plan = resolveVerifyPlan({
      changedFiles: ["README.md", "AGENTS.md", "xbox-uwp/README.md"],
      existingGameIds: GAMES,
    });

    expect(plan.mode).toBe("scoped");
    expect(plan.docsOnly).toBe(true);
    expect(plan.changedGames).toEqual([]);
    expect(plan.eslintTargets).toEqual([]);
    expect(plan.vitestTargets).toEqual([]);
    expect(plan.prettierTargets).toEqual(["AGENTS.md", "README.md", "xbox-uwp/README.md"]);
  });

  it("falls back to full mode when shared, launcher, test helpers, scripts, configs, public assets, or deleted/unknown games change", () => {
    const fullTriggerExamples: readonly (readonly string[])[] = [
      ["src/shared/input.ts", "src/games/hoppers-crossing/index.ts"],
      ["src/launcher/launcherScene.ts"],
      ["src/main.ts"],
      ["tests/helpers/canvasMock.ts"],
      ["tests/navigation.test.ts", "tests/helpers/canvasMock.ts"],
      ["scripts/ci/verifyScope.ts"],
      ["scripts/assets/compiler.ts"],
      ["public/ktx2/msc_basis_transcoder.wasm"],
      ["package.json"],
      ["vite.config.ts"],
      [".github/workflows/deploy.yml"],
      ["src/games/deleted-game/index.ts"],
      ["assets-src/deleted-game/manifest.json"],
    ];

    for (const files of fullTriggerExamples) {
      const plan = resolveVerifyPlan({
        changedFiles: files,
        existingGameIds: GAMES,
      });
      expect(plan.mode, `Expected full mode for ${files.join(", ")}`).toBe("full");
    }
  });
});

describe("agent docs and top-level tests", () => {
  it("treats agent docs as docs", () => {
    const plan = resolveVerifyPlan({
      changedFiles: [".agents/skills/x/SKILL.md", ".agents/rules/y.md", ".claude/rules"],
      existingGameIds: GAMES,
    });
    expect(plan).toMatchObject({ mode: "scoped", eslintTargets: [], vitestTargets: [] });
    expect(plan.prettierTargets).toContain(".agents/rules/y.md");
  });

  it("runs and lints only the test files that changed, each once", () => {
    const plan = resolveVerifyPlan({
      changedFiles: ["tests/navigation.test.ts", "tests/input.test.ts"],
      existingGameIds: GAMES,
    });
    const files = ["tests/input.test.ts", "tests/navigation.test.ts"];
    expect(plan).toMatchObject({
      mode: "scoped",
      reason: "Scoped verification (tests)",
      prettierTargets: files,
      eslintTargets: files,
      vitestTargets: files,
    });

    const withGame = resolveVerifyPlan({
      changedFiles: ["tests/gameContracts.test.ts", "src/games/hoppers-crossing/index.ts"],
      existingGameIds: GAMES,
    });
    expect(withGame.vitestTargets).toEqual([
      "src/games/hoppers-crossing",
      "tests/gameContracts.test.ts",
    ]);
  });

  it("runs everything when a move takes a file out of shared code", () => {
    // `git diff --no-renames` lists both ends of the move.
    const plan = resolveVerifyPlan({
      changedFiles: ["src/games/hoppers-crossing/x.ts", "src/shared/x.ts"],
      existingGameIds: GAMES,
    });
    expect(plan.mode).toBe("full");
    const cli = fs.readFileSync(path.resolve("scripts/ci/cli.ts"), "utf8");
    expect(cli).toContain('"--no-renames"');
  });
});

describe("no lane or test is left out", () => {
  it("runs every lane in exactly one job of the CI workflow", () => {
    const workflow = fs.readFileSync(path.resolve(".github/workflows/verify.yml"), "utf8");
    const lanes = [...workflow.matchAll(/--lanes (\S+)/g)].flatMap((m) => (m[1] ?? "").split(","));
    expect(lanes.sort()).toEqual([...VERIFY_LANE_IDS].sort());
  });

  it("runs the simulation tests that the coverage pass leaves out", () => {
    const { scripts } = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    expect(scripts["test:coverage"]).toBe(
      `vitest run --coverage --exclude "${SIM_TEST_GLOB}" && vitest run ${SIM_TEST_FILTER}`,
    );
    expect(SIM_TEST_GLOB).toBe(`**/*${SIM_TEST_FILTER}`);
  });
});

describe("buildVerifyLanes", () => {
  it("constructs all 5 parallel lanes for full mode with tsc cache and build", () => {
    const plan = resolveVerifyPlan({
      changedFiles: ["src/shared/ui.ts"],
      existingGameIds: GAMES,
    });

    const lanes = buildVerifyLanes(plan, {
      includeBuild: true,
      tscCacheFile: ".cache/tsc.tsbuildinfo",
      vitestMaxWorkers: 2,
    });

    expect(lanes.map((lane) => lane.id)).toEqual(["static", "typecheck", "lint", "test", "sims"]);

    const staticLane = lanes[0];
    expect(staticLane?.commands.map((cmd) => cmd.tool)).toEqual([
      "node",
      "node",
      "node",
      "prettier",
      "knip",
      "vite",
    ]);
    expect(staticLane?.commands[3]?.args).toEqual(["--check", "."]);

    const typecheckLane = lanes[1];
    expect(typecheckLane?.commands[0]?.args).toEqual([
      "--noEmit",
      "--incremental",
      "--tsBuildInfoFile",
      ".cache/tsc.tsbuildinfo",
    ]);

    const lintLane = lanes[2];
    expect(lintLane?.commands[0]?.args).toEqual([".", "--max-warnings", "0"]);

    const testLane = lanes[3];
    expect(testLane?.commands[0]?.args).toEqual([
      "run",
      "--coverage",
      "--exclude",
      SIM_TEST_GLOB,
      "--maxWorkers",
      "2",
    ]);

    const simsLane = lanes[4];
    expect(simsLane?.commands[0]?.args).toEqual(["run", "--maxWorkers", "2", SIM_TEST_FILTER]);
  });

  it("filters deleted files from scoped prettier/eslint targets and skips empty lanes, asset checks, and vite build on docs-only PRs", () => {
    const plan = resolveVerifyPlan({
      changedFiles: ["README.md", "docs/deleted.md"],
      existingGameIds: GAMES,
    });

    expect(plan.docsOnly).toBe(true);

    const prLanes = buildVerifyLanes(plan, {
      includeBuild: true,
      forceBuild: shouldForceBuild({ explicitBuildFlag: true, githubEventName: "pull_request" }),
      pathExists: (relPath) => relPath !== "docs/deleted.md",
    });

    const prStaticLane = prLanes[0];
    expect(prStaticLane?.commands.map((cmd) => cmd.tool)).toEqual(["prettier", "knip"]);
    expect(prStaticLane?.commands[0]?.args).toEqual(["--check", "--ignore-unknown", "README.md"]);

    const lintLane = prLanes[2];
    expect(lintLane?.commands).toEqual([]);
    expect(lintLane?.skipReason).toBeTruthy();

    const testLane = prLanes[3];
    expect(testLane?.commands).toEqual([]);
    expect(testLane?.skipReason).toBeTruthy();

    const simsLane = prLanes[4];
    expect(simsLane?.commands).toEqual([]);
    expect(simsLane?.skipReason).toBeTruthy();

    // Deploy pushes to main still build `dist/` when `--build` is passed so GitHub Pages upload works.
    const deployLanes = buildVerifyLanes(plan, {
      includeBuild: true,
      forceBuild: shouldForceBuild({ explicitBuildFlag: true, githubEventName: "push" }),
      pathExists: (relPath) => relPath !== "docs/deleted.md",
    });
    expect(deployLanes[0]?.commands.map((cmd) => cmd.tool)).toEqual(["prettier", "knip", "vite"]);
  });

  it("evaluates shouldForceBuild for PR, deploy, and local invocations", () => {
    expect(shouldForceBuild({ explicitBuildFlag: true, githubEventName: "pull_request" })).toBe(
      false,
    );
    expect(
      shouldForceBuild({ explicitBuildFlag: true, githubEventName: "pull_request_target" }),
    ).toBe(false);
    expect(shouldForceBuild({ explicitBuildFlag: true, githubEventName: "push" })).toBe(true);
    expect(
      shouldForceBuild({ explicitBuildFlag: true, githubEventName: "workflow_dispatch" }),
    ).toBe(true);
    expect(shouldForceBuild({ explicitBuildFlag: false, githubEventName: "push" })).toBe(false);
    expect(shouldForceBuild({ explicitBuildFlag: false })).toBe(false);
    expect(shouldForceBuild({ explicitBuildFlag: true })).toBe(true);
  });

  it("constructs scoped --game asset checks, per-game coverage, and sims lane for single-game edits", () => {
    const plan = resolveVerifyPlan({
      changedFiles: [
        "src/games/squirrel-with-a-gun/simulation.ts",
        "src/games/squirrel-with-a-gun/deleted-helper.ts",
      ],
      existingGameIds: GAMES,
    });

    const lanes = buildVerifyLanes(plan, {
      includeBuild: true,
      vitestMaxWorkers: 2,
      pathExists: (relPath) => relPath !== "src/games/squirrel-with-a-gun/deleted-helper.ts",
      findSimTestFiles: () => [],
    });

    const staticLane = lanes[0];
    expect(staticLane?.commands).toEqual([
      {
        label: "assets:check (squirrel-with-a-gun)",
        tool: "node",
        args: ["scripts/assets/cli.ts", "check", "--game", "squirrel-with-a-gun"],
      },
      {
        label: "assets3d:check (squirrel-with-a-gun)",
        tool: "node",
        args: ["scripts/assets3d/cli.ts", "check", "--game", "squirrel-with-a-gun"],
      },
      {
        label: "audio:check (squirrel-with-a-gun)",
        tool: "node",
        args: ["scripts/audio/cli.ts", "check", "--game", "squirrel-with-a-gun"],
      },
      {
        label: "format:check (scoped)",
        tool: "prettier",
        args: ["--check", "--ignore-unknown", "src/games/squirrel-with-a-gun/simulation.ts"],
      },
      { label: "lint:unused", tool: "knip", args: [] },
      { label: "vite build", tool: "vite", args: ["build"] },
    ]);

    const lintLane = lanes[2];
    expect(lintLane?.commands[0]?.args).toEqual([
      "--max-warnings",
      "0",
      "--no-error-on-unmatched-pattern",
      "src/games/squirrel-with-a-gun",
    ]);

    const testLane = lanes[3];
    expect(testLane?.commands[0]?.args).toEqual([
      "run",
      "--coverage",
      "--coverage.include",
      "src/games/squirrel-with-a-gun/**/*.ts",
      "--exclude",
      SIM_TEST_GLOB,
      "--maxWorkers",
      "2",
      "src/games/squirrel-with-a-gun",
      "tests/gameContracts.test.ts",
    ]);

    const simsLane = lanes[4];
    expect(simsLane?.commands).toEqual([]);
    expect(simsLane?.skipReason).toContain(".sim.test.ts");
  });

  it("scopes per-game coverage, --game asset checks, and sims lane across multiple games and non-game tests", () => {
    const plan = resolveVerifyPlan({
      changedFiles: [
        "src/games/hoppers-crossing/index.ts",
        "src/games/paint-the-bar-red/simulation.ts",
        "src/games/registry.ts",
        "tests/navigation.test.ts",
      ],
      existingGameIds: GAMES,
    });

    const lanes = buildVerifyLanes(plan, {
      includeBuild: true,
      vitestMaxWorkers: 4,
      findSimTestFiles: (gameId) =>
        gameId === "paint-the-bar-red" ? ["src/games/paint-the-bar-red/balance.sim.test.ts"] : [],
    });

    const staticLane = lanes[0];
    const assetArgs = staticLane?.commands
      .filter((cmd) => cmd.tool === "node")
      .map((cmd) => cmd.args);
    expect(assetArgs).toEqual([
      ["scripts/assets/cli.ts", "check", "--game", "hoppers-crossing"],
      ["scripts/assets3d/cli.ts", "check", "--game", "hoppers-crossing"],
      ["scripts/audio/cli.ts", "check", "--game", "hoppers-crossing"],
      ["scripts/assets/cli.ts", "check", "--game", "paint-the-bar-red"],
      ["scripts/assets3d/cli.ts", "check", "--game", "paint-the-bar-red"],
      ["scripts/audio/cli.ts", "check", "--game", "paint-the-bar-red"],
    ]);

    const testLane = lanes[3];
    expect(testLane?.commands[0]?.args).toEqual([
      "run",
      "--coverage",
      "--coverage.include",
      "src/games/hoppers-crossing/**/*.ts",
      "--coverage.include",
      "src/games/paint-the-bar-red/**/*.ts",
      "--exclude",
      SIM_TEST_GLOB,
      "--maxWorkers",
      "4",
      "src/games/hoppers-crossing",
      "src/games/paint-the-bar-red",
      "tests/gameContracts.test.ts",
      "tests/navigation.test.ts",
    ]);

    const simsLane = lanes[4];
    expect(simsLane?.commands).toEqual([
      {
        label: "vitest (scoped simulations: 1 file)",
        tool: "vitest",
        args: ["run", "--maxWorkers", "4", "src/games/paint-the-bar-red/balance.sim.test.ts"],
      },
    ]);
  });

  it("runs scoped non-game tests without coverage and skips asset checks when no games changed", () => {
    const plan = resolveVerifyPlan({
      changedFiles: ["tests/navigation.test.ts"],
      existingGameIds: GAMES,
    });

    expect(plan.docsOnly).toBe(false);

    const lanes = buildVerifyLanes(plan, {
      includeBuild: false,
      vitestMaxWorkers: 2,
    });

    expect(lanes[0]?.commands.map((cmd) => cmd.tool)).toEqual(["prettier", "knip"]);
    expect(lanes[3]?.commands[0]?.args).toEqual([
      "run",
      "--maxWorkers",
      "2",
      "tests/navigation.test.ts",
    ]);
    expect(lanes[4]?.commands).toEqual([]);
  });
});
