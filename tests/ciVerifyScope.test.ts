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
    expect(plan.changedGames).toEqual([]);
    expect(plan.eslintTargets).toEqual([]);
    expect(plan.vitestTargets).toEqual([]);
    expect(plan.prettierTargets).toEqual(["AGENTS.md", "README.md", "xbox-uwp/README.md"]);
  });

  it("falls back to full mode when shared, launcher, test helpers, scripts, configs, or deleted games change", () => {
    const fullTriggerExamples: readonly (readonly string[])[] = [
      ["src/shared/input.ts", "src/games/hoppers-crossing/index.ts"],
      ["src/launcher/launcherScene.ts"],
      ["src/main.ts"],
      ["tests/helpers/canvasMock.ts"],
      ["tests/navigation.test.ts", "tests/helpers/canvasMock.ts"],
      ["scripts/ci/verifyScope.ts"],
      ["package.json"],
      ["vite.config.ts"],
      [".github/workflows/deploy.yml"],
      ["src/games/deleted-game/index.ts"],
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

  it("filters deleted files from scoped prettier/eslint targets and skips empty lanes", () => {
    const plan = resolveVerifyPlan({
      changedFiles: ["README.md", "docs/deleted.md"],
      existingGameIds: GAMES,
    });

    const lanes = buildVerifyLanes(plan, {
      includeBuild: false,
      pathExists: (relPath) => relPath !== "docs/deleted.md",
    });

    const staticLane = lanes[0];
    expect(staticLane?.commands.map((cmd) => cmd.tool)).toEqual([
      "node",
      "node",
      "node",
      "prettier",
      "knip",
    ]);
    expect(staticLane?.commands[3]?.args).toEqual(["--check", "--ignore-unknown", "README.md"]);

    const lintLane = lanes[2];
    expect(lintLane?.commands).toEqual([]);
    expect(lintLane?.skipReason).toBeTruthy();

    const testLane = lanes[3];
    expect(testLane?.commands).toEqual([]);
    expect(testLane?.skipReason).toBeTruthy();
  });

  it("constructs scoped eslint and vitest commands without coverage for single-game edits", () => {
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
    });

    const staticLane = lanes[0];
    expect(staticLane?.commands[3]?.args).toEqual([
      "--check",
      "--ignore-unknown",
      "src/games/squirrel-with-a-gun/simulation.ts",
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
      "--maxWorkers",
      "2",
      "src/games/squirrel-with-a-gun",
      "tests/gameContracts.test.ts",
    ]);
    expect(lanes[4]?.commands).toEqual([]);
  });
});
