import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import {
  buildVerifyLanes,
  isUsableGitRef,
  isVerifyLaneId,
  normalizeRepoPath,
  resolveVerifyPlan,
  shouldForceBuild,
  SIM_TEST_FILTER,
  VERIFY_LANE_IDS,
  type VerifyCommandSpec,
  type VerifyLaneId,
  type VerifyLaneSpec,
  type VerifyStepTool,
} from "./verifyScope.ts";

interface ParsedCliArgs {
  readonly baseRef?: string;
  readonly headRef: string;
  readonly forceFull: boolean;
  readonly includeBuild: boolean;
  readonly explicitBuildFlag: boolean;
  readonly tscCacheFile?: string;
  readonly vitestMaxWorkers?: number;
  /** Lanes to run, so CI can spread them over several jobs. */
  readonly laneIds: readonly VerifyLaneId[];
  readonly dryRun: boolean;
}

interface LaneRunResult {
  readonly id: VerifyLaneSpec["id"];
  readonly ok: boolean;
  readonly skipped: boolean;
  readonly durationMs: number;
  readonly summary: string;
  readonly output: string;
}

function parseArgs(argv: readonly string[]): ParsedCliArgs {
  let baseRef: string | undefined;
  let headRef = "HEAD";
  let forceFull = false;
  let includeBuild = true;
  let explicitBuildFlag = false;
  let tscCacheFile: string | undefined;
  let vitestMaxWorkers: number | undefined;
  let laneIds: readonly VerifyLaneId[] = VERIFY_LANE_IDS;
  let dryRun = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--base") {
      const next = argv[i + 1];
      if (next === undefined) {
        throw new Error("--base requires a git ref argument");
      }
      baseRef = next;
      i += 1;
    } else if (arg === "--head") {
      const next = argv[i + 1];
      if (!next) {
        throw new Error("--head requires a git ref argument");
      }
      headRef = next;
      i += 1;
    } else if (arg === "--full") {
      forceFull = true;
    } else if (arg === "--build") {
      includeBuild = true;
      explicitBuildFlag = true;
    } else if (arg === "--no-build") {
      includeBuild = false;
      explicitBuildFlag = false;
    } else if (arg === "--tsc-cache") {
      const next = argv[i + 1];
      if (!next) {
        throw new Error("--tsc-cache requires a file path argument");
      }
      tscCacheFile = next;
      i += 1;
    } else if (arg === "--vitest-max-workers") {
      const next = argv[i + 1];
      const parsed = next ? Number.parseInt(next, 10) : Number.NaN;
      if (!Number.isFinite(parsed) || parsed < 1) {
        throw new Error("--vitest-max-workers requires a positive integer");
      }
      vitestMaxWorkers = parsed;
      i += 1;
    } else if (arg === "--lanes") {
      const names = (argv[i + 1] ?? "").split(",");
      const valid = names.filter(isVerifyLaneId);
      if (valid.length !== names.length) {
        throw new Error(
          `--lanes requires a comma-separated list of: ${VERIFY_LANE_IDS.join(", ")}`,
        );
      }
      laneIds = valid;
      i += 1;
    } else if (arg === "--dry-run") {
      dryRun = true;
    } else {
      throw new Error(`Unknown argument: ${String(arg)}`);
    }
  }

  return {
    ...(baseRef !== undefined ? { baseRef } : {}),
    headRef,
    forceFull,
    includeBuild,
    explicitBuildFlag,
    ...(tscCacheFile !== undefined ? { tscCacheFile } : {}),
    ...(vitestMaxWorkers !== undefined ? { vitestMaxWorkers } : {}),
    laneIds,
    dryRun,
  };
}

function listExistingGameIds(rootDir: string): string[] {
  const gamesRoot = path.join(rootDir, "src", "games");
  if (!fs.existsSync(gamesRoot)) {
    return [];
  }
  return fs
    .readdirSync(gamesRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

function findSimTestFilesInGame(rootDir: string, gameId: string): string[] {
  const gameDir = path.join(rootDir, "src", "games", gameId);
  if (!fs.existsSync(gameDir)) {
    return [];
  }
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && entry.name.endsWith(SIM_TEST_FILTER)) {
        found.push(normalizeRepoPath(path.relative(rootDir, fullPath)));
      }
    }
  };
  walk(gameDir);
  return found.sort();
}

function readChangedFilesFromGit(
  rootDir: string,
  baseRef: string | undefined,
  headRef: string,
): { readonly files: readonly string[] | null; readonly fallbackReason?: string } {
  if (!isUsableGitRef(baseRef)) {
    return {
      files: null,
      fallbackReason: "No usable --base git ref provided; running full verification",
    };
  }

  try {
    execFileSync("git", ["cat-file", "-e", `${baseRef}^{commit}`], {
      cwd: rootDir,
      stdio: ["ignore", "ignore", "ignore"],
    });
  } catch {
    return {
      files: null,
      fallbackReason: `Base commit ${baseRef.slice(0, 12)} is unavailable locally; running full verification`,
    };
  }

  try {
    // Without --no-renames, a file moved out of src/shared/ would only show its new path, and a
    // shared change could pass as a scoped one.
    const raw = execFileSync("git", ["diff", "--name-only", "--no-renames", baseRef, headRef], {
      cwd: rootDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    const files = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    return { files };
  } catch {
    return {
      files: null,
      fallbackReason: `git diff ${baseRef.slice(0, 12)}..${headRef} failed; running full verification`,
    };
  }
}

function resolveToolExecutable(rootDir: string, tool: VerifyStepTool): string {
  if (tool === "node") {
    return process.execPath;
  }
  const suffix = process.platform === "win32" ? ".cmd" : "";
  return path.join(rootDir, "node_modules", ".bin", `${tool}${suffix}`);
}

function runCommandSpec(
  rootDir: string,
  spec: VerifyCommandSpec,
): Promise<{ readonly ok: boolean; readonly durationMs: number; readonly output: string }> {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const executable = resolveToolExecutable(rootDir, spec.tool);
    const child = spawn(executable, [...spec.args], {
      cwd: rootDir,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const chunks: string[] = [];
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      chunks.push(chunk);
    });
    child.stderr.on("data", (chunk: string) => {
      chunks.push(chunk);
    });

    child.on("error", (error: Error) => {
      chunks.push(`${error.message}\n`);
      resolve({
        ok: false,
        durationMs: Date.now() - startedAt,
        output: chunks.join(""),
      });
    });

    child.on("close", (code: number | null) => {
      resolve({
        ok: code === 0,
        durationMs: Date.now() - startedAt,
        output: chunks.join(""),
      });
    });
  });
}

function formatDuration(durationMs: number): string {
  return `${(durationMs / 1000).toFixed(2)}s`;
}

function printLaneBlock(result: LaneRunResult, isGitHubActions: boolean): void {
  const status = result.skipped ? "SKIP" : result.ok ? "PASS" : "FAIL";
  const header = `[verify:${result.id}] ${status} (${formatDuration(result.durationMs)}) — ${result.summary}`;
  const trimmedOutput = result.output.trimEnd();

  if (isGitHubActions && trimmedOutput.length > 0 && result.ok) {
    console.log(`::group::${header}`);
    console.log(trimmedOutput);
    console.log("::endgroup::");
    return;
  }

  console.log(header);
  if (trimmedOutput.length > 0) {
    console.log(trimmedOutput);
  }
}

async function executeLane(rootDir: string, lane: VerifyLaneSpec): Promise<LaneRunResult> {
  if (lane.commands.length === 0) {
    return {
      id: lane.id,
      ok: true,
      skipped: true,
      durationMs: 0,
      summary: lane.skipReason ?? "Skipped",
      output: "",
    };
  }

  const startedAt = Date.now();
  const outputParts: string[] = [];
  const stepSummaries: string[] = [];

  for (const spec of lane.commands) {
    const res = await runCommandSpec(rootDir, spec);
    stepSummaries.push(`${spec.label} ${formatDuration(res.durationMs)}`);
    outputParts.push(`$ ${spec.label} (${spec.tool} ${spec.args.join(" ")})`);
    if (res.output.trim().length > 0) {
      outputParts.push(res.output.trimEnd());
    }
    if (!res.ok) {
      return {
        id: lane.id,
        ok: false,
        skipped: false,
        durationMs: Date.now() - startedAt,
        summary: `Failed at ${spec.label}`,
        output: outputParts.join("\n"),
      };
    }
  }

  return {
    id: lane.id,
    ok: true,
    skipped: false,
    durationMs: Date.now() - startedAt,
    summary: stepSummaries.join(", "),
    output: outputParts.join("\n"),
  };
}

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));
  const rootDir = path.resolve(import.meta.dirname, "..", "..");
  const isGitHubActions = process.env["GITHUB_ACTIONS"] === "true";

  const existingGameIds = listExistingGameIds(rootDir);
  const diffResult = parsed.forceFull
    ? { files: null, fallbackReason: "Full verification forced via --full" }
    : readChangedFilesFromGit(rootDir, parsed.baseRef, parsed.headRef);

  const plan = resolveVerifyPlan({
    changedFiles: diffResult.files,
    existingGameIds,
    ...(diffResult.fallbackReason ? { forceFullReason: diffResult.fallbackReason } : {}),
  });

  if (parsed.tscCacheFile && !parsed.dryRun) {
    const resolvedCachePath = path.resolve(rootDir, parsed.tscCacheFile);
    fs.mkdirSync(path.dirname(resolvedCachePath), { recursive: true });
  }

  const githubEventName = process.env["GITHUB_EVENT_NAME"];
  const forceBuild = shouldForceBuild({
    explicitBuildFlag: parsed.explicitBuildFlag,
    ...(githubEventName !== undefined ? { githubEventName } : {}),
  });

  const lanes = buildVerifyLanes(plan, {
    includeBuild: parsed.includeBuild,
    forceBuild,
    ...(parsed.tscCacheFile ? { tscCacheFile: parsed.tscCacheFile } : {}),
    ...(parsed.vitestMaxWorkers !== undefined ? { vitestMaxWorkers: parsed.vitestMaxWorkers } : {}),
    pathExists: (relPath) => fs.existsSync(path.join(rootDir, relPath)),
    findSimTestFiles: (gameId) => findSimTestFilesInGame(rootDir, gameId),
  }).filter((lane) => parsed.laneIds.includes(lane.id));

  console.log(`[verify] Mode: ${plan.mode.toUpperCase()} — ${plan.reason}`);
  if (plan.changedGames.length > 0) {
    console.log(`[verify] Changed game(s): ${plan.changedGames.join(", ")}`);
  }
  if (plan.docsOnly && parsed.includeBuild && !forceBuild) {
    console.log("[verify] Docs-only change: skipping vite build");
  }

  if (parsed.dryRun) {
    for (const lane of lanes) {
      if (lane.commands.length === 0) {
        console.log(`  [${lane.id}] SKIP (${lane.skipReason ?? "no targets"})`);
      } else {
        for (const cmd of lane.commands) {
          console.log(`  [${lane.id}] ${cmd.label}: ${cmd.tool} ${cmd.args.join(" ")}`);
        }
      }
    }
    return;
  }

  const startedAt = Date.now();
  const results = await Promise.all(
    lanes.map(async (lane) => {
      const result = await executeLane(rootDir, lane);
      printLaneBlock(result, isGitHubActions);
      return result;
    }),
  );

  const totalMs = Date.now() - startedAt;
  const failed = results.filter((r) => !r.ok);

  console.log("");
  console.log(
    `[verify] Summary (${plan.mode}, wall time ${formatDuration(totalMs)}): ` +
      results
        .map(
          (r) =>
            `${r.id}=${r.skipped ? "skip" : r.ok ? "ok" : "FAIL"}(${formatDuration(r.durationMs)})`,
        )
        .join(" | "),
  );

  if (failed.length > 0) {
    console.error(`[verify] Failed lane(s): ${failed.map((r) => r.id).join(", ")}`);
    process.exitCode = 1;
  }
}

await main();
