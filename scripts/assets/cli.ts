import path from "node:path";
import process from "node:process";
import { runAssetPipeline } from "./compiler.ts";

function parseArgs(argv: readonly string[]): {
  readonly mode: "build" | "check";
  readonly gameFilter?: string;
} {
  const rawMode = argv[0];
  if (rawMode !== "build" && rawMode !== "check") {
    throw new Error("Usage: node scripts/assets/cli.ts <build|check> [--game <game-id>]");
  }

  let gameFilter: string | undefined;
  for (let i = 1; i < argv.length; i += 1) {
    if (argv[i] === "--game") {
      const next = argv[i + 1];
      if (!next) {
        throw new Error("--game requires a game id argument");
      }
      gameFilter = next;
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${String(argv[i])}`);
    }
  }

  return {
    mode: rawMode,
    ...(gameFilter !== undefined ? { gameFilter } : {}),
  };
}

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));
  const rootDir = path.resolve(import.meta.dirname, "..", "..");
  const result = await runAssetPipeline({
    rootDir,
    mode: parsed.mode,
    ...(parsed.gameFilter !== undefined ? { gameFilter: parsed.gameFilter } : {}),
  });

  if (!result.ok) {
    console.error(
      `Asset pipeline ${parsed.mode} failed with ${String(result.errors.length)} error(s):`,
    );
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exitCode = 1;
    return;
  }

  if (result.games.length === 0) {
    console.log(`Asset pipeline ${parsed.mode}: OK (no manifests declared yet).`);
    return;
  }

  for (const game of result.games) {
    const kb = (game.totalBytes / 1024).toFixed(1);
    console.log(
      `Asset pipeline ${parsed.mode}: [${game.gameId}] ${String(game.assetCount)} asset(s), ${kb} KB`,
    );
  }
}

await main();
