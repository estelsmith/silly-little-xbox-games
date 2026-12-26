import { spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { runAudioAssetPipeline } from "./compiler.ts";

type ParsedCliArgs =
  | {
      readonly mode: "setup";
      readonly target: "all" | "tangoflux" | "acestep";
    }
  | {
      readonly mode: "generate";
      readonly gameFilter?: string;
      readonly assetFilter?: string;
      readonly force: boolean;
    }
  | {
      readonly mode: "build";
      readonly gameFilter?: string;
      readonly assetFilter?: string;
      readonly ffmpegBin?: string;
    }
  | {
      readonly mode: "check";
      readonly gameFilter?: string;
      readonly assetFilter?: string;
    };

function requireArg(argv: readonly string[], index: number, flag: string): string {
  const next = argv[index + 1];
  if (!next) {
    throw new Error(`${flag} requires an argument`);
  }
  return next;
}

function parseArgs(argv: readonly string[]): ParsedCliArgs {
  const rawMode = argv[0];

  if (rawMode === "setup") {
    const rawTarget = argv[1] ?? "all";
    if (rawTarget !== "all" && rawTarget !== "tangoflux" && rawTarget !== "acestep") {
      throw new Error("Usage: node scripts/audio/cli.ts setup [all|tangoflux|acestep]");
    }
    if (argv.length > 2) {
      throw new Error(`Unknown argument: ${String(argv[2])}`);
    }
    return { mode: "setup", target: rawTarget };
  }

  if (rawMode === "generate") {
    let gameFilter: string | undefined;
    let assetFilter: string | undefined;
    let force = false;

    for (let i = 1; i < argv.length; i += 1) {
      const arg = argv[i];
      if (arg === "--game") {
        gameFilter = requireArg(argv, i, "--game");
        i += 1;
      } else if (arg === "--asset") {
        assetFilter = requireArg(argv, i, "--asset");
        i += 1;
      } else if (arg === "--force") {
        force = true;
      } else {
        throw new Error(`Unknown argument: ${String(arg)}`);
      }
    }

    return {
      mode: "generate",
      ...(gameFilter !== undefined ? { gameFilter } : {}),
      ...(assetFilter !== undefined ? { assetFilter } : {}),
      force,
    };
  }

  if (rawMode === "build") {
    let gameFilter: string | undefined;
    let assetFilter: string | undefined;
    let ffmpegBin: string | undefined;

    for (let i = 1; i < argv.length; i += 1) {
      const arg = argv[i];
      if (arg === "--game") {
        gameFilter = requireArg(argv, i, "--game");
        i += 1;
      } else if (arg === "--asset") {
        assetFilter = requireArg(argv, i, "--asset");
        i += 1;
      } else if (arg === "--ffmpeg") {
        ffmpegBin = requireArg(argv, i, "--ffmpeg");
        i += 1;
      } else {
        throw new Error(`Unknown argument: ${String(arg)}`);
      }
    }

    return {
      mode: "build",
      ...(gameFilter !== undefined ? { gameFilter } : {}),
      ...(assetFilter !== undefined ? { assetFilter } : {}),
      ...(ffmpegBin !== undefined ? { ffmpegBin } : {}),
    };
  }

  if (rawMode === "check") {
    let gameFilter: string | undefined;
    let assetFilter: string | undefined;

    for (let i = 1; i < argv.length; i += 1) {
      const arg = argv[i];
      if (arg === "--game") {
        gameFilter = requireArg(argv, i, "--game");
        i += 1;
      } else if (arg === "--asset") {
        assetFilter = requireArg(argv, i, "--asset");
        i += 1;
      } else {
        throw new Error(`Unknown argument: ${String(arg)}`);
      }
    }

    return {
      mode: "check",
      ...(gameFilter !== undefined ? { gameFilter } : {}),
      ...(assetFilter !== undefined ? { assetFilter } : {}),
    };
  }

  throw new Error("Usage: node scripts/audio/cli.ts <setup|generate|build|check> [options]");
}

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));
  const rootDir = path.resolve(import.meta.dirname, "..", "..");

  if (parsed.mode === "setup") {
    const setupScript = path.join(rootDir, "scripts", "audio", "setup-tools.sh");
    const proc = spawnSync("bash", [setupScript, parsed.target], {
      cwd: rootDir,
      stdio: "inherit",
    });
    if (proc.error) {
      console.error(`Audio setup failed: ${proc.error.message}`);
      process.exitCode = 1;
      return;
    }
    if (proc.status !== 0) {
      process.exitCode = proc.status ?? 1;
    }
    return;
  }

  const result = await runAudioAssetPipeline({
    rootDir,
    mode: parsed.mode,
    ...(parsed.gameFilter !== undefined ? { gameFilter: parsed.gameFilter } : {}),
    ...(parsed.assetFilter !== undefined ? { assetFilter: parsed.assetFilter } : {}),
    ...(parsed.mode === "generate" ? { force: parsed.force } : {}),
    ...(parsed.mode === "build" && parsed.ffmpegBin !== undefined
      ? { ffmpegBin: parsed.ffmpegBin }
      : {}),
  });

  if (!result.ok) {
    console.error(
      `Audio asset pipeline ${parsed.mode} failed with ${String(result.errors.length)} error(s):`,
    );
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exitCode = 1;
    return;
  }

  if (result.games.length === 0) {
    console.log(`Audio asset pipeline ${parsed.mode}: OK (no audio manifests declared yet).`);
    return;
  }

  for (const game of result.games) {
    if (parsed.mode === "generate") {
      console.log(
        `Audio asset pipeline generate: [${game.gameId}] generated ${String(game.generatedCount)} of ${String(game.clipCount)} clip(s)`,
      );
    } else {
      const kb = (game.totalBytes / 1024).toFixed(1);
      console.log(
        `Audio asset pipeline ${parsed.mode}: [${game.gameId}] ${String(game.clipCount)} clip(s), ${game.totalDurationSec.toFixed(1)}s, ${kb} KB`,
      );
    }
  }
}

await main();
