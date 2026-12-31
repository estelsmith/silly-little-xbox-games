import path from "node:path";
import process from "node:process";
import type { ModelPivot } from "../../src/shared/modelAssets.ts";
import { renderStandaloneModel, runModelAssetPipeline } from "./compiler.ts";
import type { TextureCompressionMode } from "./manifest.ts";

type ParsedCliArgs =
  | {
      readonly mode: "build" | "check";
      readonly gameFilter?: string;
      readonly assetFilter?: string;
      readonly force?: boolean;
      readonly blenderBin?: string;
    }
  | {
      readonly mode: "render";
      readonly sourcePath: string;
      readonly outDir: string;
      readonly name?: string;
      readonly editScriptPath?: string;
      readonly pivot?: ModelPivot;
      readonly targetHeight?: number;
      readonly targetMaxExtent?: number;
      readonly flatShading?: boolean;
      readonly renderHero?: boolean;
      readonly textureCompression?: TextureCompressionMode;
      readonly doubleSidedMaterials?: readonly string[];
      readonly blenderBin?: string;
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
  if (rawMode === "build" || rawMode === "check") {
    let gameFilter: string | undefined;
    let assetFilter: string | undefined;
    let force = false;
    let blenderBin: string | undefined;

    for (let i = 1; i < argv.length; i += 1) {
      const arg = argv[i];
      if (arg === "--game") {
        gameFilter = requireArg(argv, i, "--game");
        i += 1;
      } else if (arg === "--asset") {
        assetFilter = requireArg(argv, i, "--asset");
        i += 1;
      } else if (arg === "--force" && rawMode === "build") {
        force = true;
      } else if (arg === "--blender") {
        blenderBin = requireArg(argv, i, "--blender");
        i += 1;
      } else {
        throw new Error(`Unknown argument: ${String(arg)}`);
      }
    }

    return {
      mode: rawMode,
      ...(gameFilter !== undefined ? { gameFilter } : {}),
      ...(assetFilter !== undefined ? { assetFilter } : {}),
      ...(force ? { force } : {}),
      ...(blenderBin !== undefined ? { blenderBin } : {}),
    };
  }

  if (rawMode === "render") {
    const sourcePath = argv[1];
    if (!sourcePath || sourcePath.startsWith("--")) {
      throw new Error(
        "Usage: node scripts/assets3d/cli.ts render <source-file> --out <dir> [--name <id>] [--edit <script.py>] [--pivot bottom-center|center|preserve] [--height <m>] [--max-extent <m>] [--flat] [--hero] [--ktx2 none|auto|uastc|etc1s] [--double-sided <mat1,mat2>] [--blender <path>]",
      );
    }

    let outDir: string | undefined;
    let name: string | undefined;
    let editScriptPath: string | undefined;
    let pivot: ModelPivot | undefined;
    let targetHeight: number | undefined;
    let targetMaxExtent: number | undefined;
    let flatShading = false;
    let renderHero = false;
    let textureCompression: TextureCompressionMode | undefined;
    let doubleSidedMaterials: string[] | undefined;
    let blenderBin: string | undefined;

    for (let i = 2; i < argv.length; i += 1) {
      const arg = argv[i];
      if (arg === "--out") {
        outDir = requireArg(argv, i, "--out");
        i += 1;
      } else if (arg === "--name") {
        name = requireArg(argv, i, "--name");
        i += 1;
      } else if (arg === "--edit") {
        editScriptPath = requireArg(argv, i, "--edit");
        i += 1;
      } else if (arg === "--pivot") {
        const val = requireArg(argv, i, "--pivot");
        if (val !== "bottom-center" && val !== "center" && val !== "preserve") {
          throw new Error("--pivot must be one of: bottom-center, center, preserve");
        }
        pivot = val;
        i += 1;
      } else if (arg === "--height") {
        targetHeight = Number(requireArg(argv, i, "--height"));
        if (!Number.isFinite(targetHeight) || targetHeight <= 0) {
          throw new Error("--height must be a positive number");
        }
        i += 1;
      } else if (arg === "--max-extent") {
        targetMaxExtent = Number(requireArg(argv, i, "--max-extent"));
        if (!Number.isFinite(targetMaxExtent) || targetMaxExtent <= 0) {
          throw new Error("--max-extent must be a positive number");
        }
        i += 1;
      } else if (arg === "--flat") {
        flatShading = true;
      } else if (arg === "--hero") {
        renderHero = true;
      } else if (arg === "--ktx2") {
        const val = requireArg(argv, i, "--ktx2");
        if (val !== "none" && val !== "auto" && val !== "uastc" && val !== "etc1s") {
          throw new Error("--ktx2 must be one of: none, auto, uastc, etc1s");
        }
        textureCompression = val;
        i += 1;
      } else if (arg === "--double-sided") {
        const rawMats = requireArg(argv, i, "--double-sided");
        const parsedMats = rawMats
          .split(",")
          .map((item) => item.trim())
          .filter((item) => item.length > 0);
        if (parsedMats.length === 0) {
          throw new Error("--double-sided requires one or more comma-separated material names");
        }
        doubleSidedMaterials = [...(doubleSidedMaterials ?? []), ...parsedMats];
        i += 1;
      } else if (arg === "--blender") {
        blenderBin = requireArg(argv, i, "--blender");
        i += 1;
      } else {
        throw new Error(`Unknown argument: ${String(arg)}`);
      }
    }

    if (!outDir) {
      throw new Error("render mode requires --out <dir>");
    }

    return {
      mode: "render",
      sourcePath,
      outDir,
      ...(name !== undefined ? { name } : {}),
      ...(editScriptPath !== undefined ? { editScriptPath } : {}),
      ...(pivot !== undefined ? { pivot } : {}),
      ...(targetHeight !== undefined ? { targetHeight } : {}),
      ...(targetMaxExtent !== undefined ? { targetMaxExtent } : {}),
      flatShading,
      renderHero,
      ...(textureCompression !== undefined ? { textureCompression } : {}),
      ...(doubleSidedMaterials !== undefined ? { doubleSidedMaterials } : {}),
      ...(blenderBin !== undefined ? { blenderBin } : {}),
    };
  }

  throw new Error(
    "Usage: node scripts/assets3d/cli.ts <build|check|render> [--game <id>] [--asset <id>] [--force] [--blender <path>]",
  );
}

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));
  const rootDir = path.resolve(import.meta.dirname, "..", "..");

  if (parsed.mode === "render") {
    const rendered = await renderStandaloneModel({
      rootDir,
      sourcePath: parsed.sourcePath,
      outDir: parsed.outDir,
      ...(parsed.name !== undefined ? { name: parsed.name } : {}),
      ...(parsed.editScriptPath !== undefined ? { editScriptPath: parsed.editScriptPath } : {}),
      ...(parsed.pivot !== undefined ? { pivot: parsed.pivot } : {}),
      ...(parsed.targetHeight !== undefined ? { targetHeight: parsed.targetHeight } : {}),
      ...(parsed.targetMaxExtent !== undefined ? { targetMaxExtent: parsed.targetMaxExtent } : {}),
      ...(parsed.flatShading !== undefined ? { flatShading: parsed.flatShading } : {}),
      ...(parsed.renderHero !== undefined ? { renderHero: parsed.renderHero } : {}),
      ...(parsed.textureCompression !== undefined
        ? { textureCompression: parsed.textureCompression }
        : {}),
      ...(parsed.doubleSidedMaterials !== undefined
        ? { doubleSidedMaterials: parsed.doubleSidedMaterials }
        : {}),
      ...(parsed.blenderBin !== undefined ? { blenderBin: parsed.blenderBin } : {}),
    });

    const kb = (rendered.inspection.byteLength / 1024).toFixed(1);
    const { width, height, depth } = rendered.inspection.bounds;
    const texNote =
      rendered.inspection.ktx2TextureCount > 0
        ? `, ${String(rendered.inspection.ktx2TextureCount)} KTX2 tex`
        : "";
    console.log(
      `3D model render [${rendered.modelId}]: ${String(rendered.inspection.triangleCount)} tris, ${String(rendered.inspection.materialCount)} mats${texNote}, ${width.toFixed(2)}x${height.toFixed(2)}x${depth.toFixed(2)}m, ${kb} KB`,
    );
    console.log(`  GLB:     ${rendered.glbPath}`);
    console.log(`  Contact: ${rendered.contactSheetPath}`);
    if (rendered.heroRenderPath) {
      console.log(`  Hero:    ${rendered.heroRenderPath}`);
    }
    return;
  }

  const result = await runModelAssetPipeline({
    rootDir,
    mode: parsed.mode,
    ...(parsed.gameFilter !== undefined ? { gameFilter: parsed.gameFilter } : {}),
    ...(parsed.assetFilter !== undefined ? { assetFilter: parsed.assetFilter } : {}),
    ...(parsed.force ? { force: parsed.force } : {}),
    ...(parsed.blenderBin !== undefined ? { blenderBin: parsed.blenderBin } : {}),
  });

  if (!result.ok) {
    console.error(
      `3D asset pipeline ${parsed.mode} failed with ${String(result.errors.length)} error(s):`,
    );
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exitCode = 1;
    return;
  }

  if (result.games.length === 0) {
    console.log(`3D asset pipeline ${parsed.mode}: OK (no 3D model manifests declared yet).`);
    return;
  }

  for (const game of result.games) {
    const kb = (game.totalBytes / 1024).toFixed(1);
    console.log(
      `3D asset pipeline ${parsed.mode}: [${game.gameId}] ${String(game.modelCount)} model(s), ${String(game.totalTriangles)} tris, ${kb} KB`,
    );
  }
}

await main();
