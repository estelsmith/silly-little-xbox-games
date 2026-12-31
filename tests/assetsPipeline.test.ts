import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { compareRgbaBuffers, runAssetPipeline } from "../scripts/assets/compiler.ts";
import {
  auditCellQuality,
  blitIntoCell,
  computeAnchorPlacement,
  computeOpaqueBounds,
  cropRgbaRegion,
  detectCornerChromaKey,
  parseHexRgb,
  removeChromaKey,
  renderContactSheetOverlay,
} from "../scripts/assets/imageOps.ts";
import { validateGameAssetManifest } from "../scripts/assets/manifest.ts";

function makeSolidRgba(
  width: number,
  height: number,
  r: number,
  g: number,
  b: number,
  a = 255,
): Uint8Array {
  const buf = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    buf[i * 4] = r;
    buf[i * 4 + 1] = g;
    buf[i * 4 + 2] = b;
    buf[i * 4 + 3] = a;
  }
  return buf;
}

function fillRect(
  rgba: Uint8Array,
  width: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
  a = 255,
): void {
  for (let y = y0; y < y0 + h; y += 1) {
    for (let x = x0; x < x0 + w; x += 1) {
      const idx = (y * width + x) * 4;
      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = a;
    }
  }
}

describe("2D asset pipeline manifest validation", () => {
  it("validates a spritesheet manifest and applies sensible defaults", () => {
    const manifest = validateGameAssetManifest(
      {
        version: 1,
        gameId: "demo-game",
        assets: [
          {
            id: "hero-frog",
            kind: "spritesheet",
            cellSize: [112, 112],
            frames: [
              { name: "idle", source: "idle.raw.png" },
              { name: "leap", source: "leap.raw.png" },
            ],
            animations: {
              hop: { frames: [0, 1], fps: 12 },
            },
          },
        ],
      },
      "demo-game",
    );

    expect(manifest.assets).toHaveLength(1);
    const frog = manifest.assets[0];
    expect(frog?.hiDpiScale).toBe(2);
    expect(frog?.logicalSize).toEqual([56, 56]);
    expect(frog?.padding).toBe(4);
    expect(frog?.scaleMode).toBe("match-base");
    expect(frog?.chromaKey.color).toBe("auto-corner");
    expect(frog?.columns).toBe(2);
    expect(frog?.rows).toBe(1);
    expect(frog?.bleed).toBe(false);
    expect(frog?.animations["hop"]?.loop).toBe(true);
  });

  it("rejects malformed manifests, mismatched gameId, out-of-range animations, and path traversal", () => {
    expect(() => validateGameAssetManifest({ version: 2, gameId: "g", assets: [] }, "g")).toThrow(
      /version/,
    );
    expect(() =>
      validateGameAssetManifest({ version: 1, gameId: "other", assets: [] }, "expected"),
    ).toThrow(/match directory/);
    expect(() =>
      validateGameAssetManifest(
        {
          version: 1,
          gameId: "g",
          assets: [
            {
              id: "hero",
              kind: "sprite",
              cellSize: [64, 64],
              frames: [{ source: "../escape.png" }],
            },
          ],
        },
        "g",
      ),
    ).toThrow(/stay inside/);
    expect(() =>
      validateGameAssetManifest(
        {
          version: 1,
          gameId: "g",
          assets: [
            {
              id: "hero",
              kind: "spritesheet",
              cellSize: [64, 64],
              frames: [{ source: "a.png" }],
              animations: { run: { frames: [0, 3], fps: 10 } },
            },
          ],
        },
        "g",
      ),
    ).toThrow(/\[0, 0\]/);
    expect(() =>
      validateGameAssetManifest(
        {
          version: 1,
          gameId: "g",
          assets: [
            {
              id: "hero",
              kind: "sprite",
              cellSize: [64, 64],
              chromaKey: { color: "not-a-color" as "#ffffff" },
              frames: [{ source: "a.png" }],
            },
          ],
        },
        "g",
      ),
    ).toThrow(/chromaKey.color/);
  });

  it("validates frame source path containment across POSIX, Windows, and traversal forms", () => {
    const buildManifestWithSource = (source: string) =>
      validateGameAssetManifest(
        {
          version: 1,
          gameId: "g",
          assets: [
            {
              id: "hero",
              kind: "sprite",
              cellSize: [64, 64],
              frames: [{ source }],
            },
          ],
        },
        "g",
      );

    const rejectedSources = [
      "/etc/passwd.png",
      "\\rooted\\sprite.png",
      "C:\\sprites\\hero.png",
      "C:/sprites/hero.png",
      "D:hero.png",
      "../escape.png",
      "sub/../escape.png",
      "sub\\..\\escape.png",
      "..",
      ".",
      "./",
      "hero\0.png",
    ];
    for (const badSource of rejectedSources) {
      expect(() => buildManifestWithSource(badSource), badSource).toThrow(/stay inside/);
    }

    const allowedSources = ["hero.raw.png", "frames/hero.raw.png", "./frames/hero..v2.raw.png"];
    for (const goodSource of allowedSources) {
      const parsed = buildManifestWithSource(goodSource);
      expect(parsed.assets[0]?.frames[0]?.source).toBe(goodSource);
    }
  });

  it("rejects trailing or consecutive hyphens in asset ids", () => {
    const buildWithId = (id: string) =>
      validateGameAssetManifest(
        {
          version: 1,
          gameId: "g",
          assets: [
            {
              id,
              kind: "sprite",
              cellSize: [64, 64],
              frames: [{ source: "a.png" }],
            },
          ],
        },
        "g",
      );

    expect(() => buildWithId("hero-")).toThrow(/\.id must match/);
    expect(() => buildWithId("hero--walk")).toThrow(/\.id must match/);
    expect(buildWithId("hero-walk-2").assets[0]?.id).toBe("hero-walk-2");
  });

  it("enforces atlas sheet dimension and uncompressed RGBA VRAM caps", () => {
    // 5 frames * 512px = 2560px > default 2048px maxSheetDimension
    expect(() =>
      validateGameAssetManifest(
        {
          version: 1,
          gameId: "g",
          assets: [
            {
              id: "wide-sheet",
              kind: "spritesheet",
              cellSize: [512, 512],
              frames: [
                { source: "f0.png" },
                { source: "f1.png" },
                { source: "f2.png" },
                { source: "f3.png" },
                { source: "f4.png" },
              ],
            },
          ],
        },
        "g",
      ),
    ).toThrow(/maxSheetDimension/);

    // Explicit maxVramBytes rejection
    expect(() =>
      validateGameAssetManifest(
        {
          version: 1,
          gameId: "g",
          assets: [
            {
              id: "vram-heavy",
              kind: "sprite",
              cellSize: [512, 512],
              maxVramBytes: 512 * 512,
              frames: [{ source: "a.png" }],
            },
          ],
        },
        "g",
      ),
    ).toThrow(/maxVramBytes/);

    // Hard cap > 4096px rejected
    expect(() =>
      validateGameAssetManifest(
        {
          version: 1,
          gameId: "g",
          assets: [
            {
              id: "too-big",
              kind: "sprite",
              cellSize: [64, 64],
              maxSheetDimension: 8192,
              frames: [{ source: "a.png" }],
            },
          ],
        },
        "g",
      ),
    ).toThrow(/cannot exceed 4096px/);
  });
});

describe("2D asset pipeline imageOps", () => {
  it("strips exterior magenta chroma-key, removes enclosed pure-key gaps, despills fringes, and drops tiny specks", () => {
    const w = 32;
    const h = 32;
    const rgba = makeSolidRgba(w, h, 255, 0, 255, 255);

    // Draw green frog ring with an enclosed pure magenta gap in the center
    fillRect(rgba, w, 6, 6, 20, 20, 34, 197, 94, 255);
    fillRect(rgba, w, 13, 13, 6, 6, 255, 0, 255, 255);
    // Magenta-tinted anti-aliased fringe pixel adjacent to exterior
    fillRect(rgba, w, 5, 10, 1, 4, 210, 40, 210, 255);
    // Dark JPEG-compressed magenta-contaminated outline pixel adjacent to exterior
    fillRect(rgba, w, 6, 6, 1, 4, 88, 22, 88, 255);
    // Tiny 2px stray background noise speck
    fillRect(rgba, w, 1, 1, 2, 1, 34, 197, 94, 255);

    const detected = detectCornerChromaKey(rgba, w, h);
    expect(detected).toEqual({ r: 255, g: 0, b: 255 });
    expect(parseHexRgb("#ff00ff")).toEqual({ r: 255, g: 0, b: 255 });

    const cleaned = removeChromaKey(rgba, w, h, {
      color: "#ff00ff",
      tolerance: 52,
      feather: 32,
      despill: 0.9,
      removeInteriorKey: true,
      minIslandPixels: 6,
    });

    // Exterior corner is transparent AND has zeroed RGB channels (no leftover chroma-key RGB)
    expect([cleaned[0], cleaned[1], cleaned[2], cleaned[3]]).toEqual([0, 0, 0, 0]);
    // Tiny 2px stray speck was removed with RGB zeroed
    const speckIdx = (1 * w + 1) * 4;
    expect([
      cleaned[speckIdx],
      cleaned[speckIdx + 1],
      cleaned[speckIdx + 2],
      cleaned[speckIdx + 3],
    ]).toEqual([0, 0, 0, 0]);
    // Enclosed pure-magenta hole was cleared with RGB zeroed
    const holeIdx = (15 * w + 15) * 4;
    expect([
      cleaned[holeIdx],
      cleaned[holeIdx + 1],
      cleaned[holeIdx + 2],
      cleaned[holeIdx + 3],
    ]).toEqual([0, 0, 0, 0]);
    // Solid green interior stays opaque and intact
    const solidIdx = (8 * w + 8) * 4;
    expect(cleaned[solidIdx]).toBe(34);
    expect(cleaned[solidIdx + 1]).toBe(197);
    expect(cleaned[solidIdx + 2]).toBe(94);
    expect(cleaned[solidIdx + 3]).toBe(255);

    // Anti-aliased magenta fringe pixel gets soft alpha + green despill
    const fringeIdx = (10 * w + 5) * 4;
    expect(cleaned[fringeIdx + 3]).toBeGreaterThan(0);
    expect(cleaned[fringeIdx + 3]).toBeLessThan(255);
    expect(cleaned[fringeIdx + 1]).toBeGreaterThan(cleaned[fringeIdx] ?? 0);

    // Dark JPEG-blended purple outline pixel is hue-despilled away from magenta toward green
    const darkFringeIdx = (7 * w + 6) * 4;
    expect(cleaned[darkFringeIdx + 3]).toBe(255);
    expect(cleaned[darkFringeIdx + 1]).toBeGreaterThan(cleaned[darkFringeIdx] ?? 0);

    const bounds = computeOpaqueBounds(cleaned, w, h);
    expect(bounds).toEqual({ left: 5, top: 6, width: 21, height: 20 });
    if (bounds) {
      const cropped = cropRgbaRegion(cleaned, w, bounds);
      expect(cropped.length).toBe(21 * 20 * 4);
    }
  });

  it("computes anchor placements, audits quality gates, and renders checkerboard contact overlays", () => {
    expect(computeAnchorPlacement(64, 64, 40, 30, 4, "center", [2, -1])).toEqual({ x: 14, y: 16 });
    expect(computeAnchorPlacement(64, 64, 40, 30, 4, "bottom-center", [0, 0])).toEqual({
      x: 12,
      y: 30,
    });
    expect(computeAnchorPlacement(64, 64, 40, 30, 4, "top-center", [0, 0])).toEqual({
      x: 12,
      y: 4,
    });

    const sprite = makeSolidRgba(16, 16, 40, 200, 80, 255);
    const cleanCell = blitIntoCell(sprite, 16, 16, 32, 32, 8, 8);
    const passAudit = auditCellQuality(cleanCell, 32, 32, {
      expectTransparency: true,
      allowEdgeBleed: false,
      frameLabel: "frog/idle",
    });
    expect(passAudit.errors).toEqual([]);

    const clippedCell = blitIntoCell(sprite, 16, 16, 32, 32, 0, 8);
    const clipAudit = auditCellQuality(clippedCell, 32, 32, {
      expectTransparency: true,
      allowEdgeBleed: false,
      frameLabel: "frog/clipped",
    });
    expect(clipAudit.clippedSides).toContain("left");
    expect(clipAudit.errors.length).toBeGreaterThan(0);

    const opaqueBlock = makeSolidRgba(16, 16, 10, 20, 30, 255);
    const noAlphaAudit = auditCellQuality(opaqueBlock, 16, 16, {
      expectTransparency: true,
      allowEdgeBleed: true,
      frameLabel: "frog/opaque",
    });
    expect(noAlphaAudit.errors[0]).toMatch(/0% transparent/);

    const contact = renderContactSheetOverlay(cleanCell, 32, 32, 32, 32, 1, 1, 4, "center");
    // Top-left pixel is the cyan border
    expect([contact[0], contact[1], contact[2], contact[3]]).toEqual([14, 165, 233, 255]);
  });

  it("skips transparent corners in detectCornerChromaKey and leaves pre-transparent sprites intact", () => {
    const w = 16;
    const h = 16;
    const rgba = makeSolidRgba(w, h, 0, 0, 0, 0);
    // Opaque black sprite in the center on an already-transparent background
    fillRect(rgba, w, 4, 4, 8, 8, 0, 0, 0, 255);

    expect(detectCornerChromaKey(rgba, w, h)).toBeNull();

    const cleaned = removeChromaKey(rgba, w, h, {
      color: "auto-corner",
      tolerance: 52,
      feather: 28,
      despill: 0.85,
      removeInteriorKey: true,
      minIslandPixels: 6,
    });
    // Center opaque black pixel must remain opaque (not mistakenly keyed out against transparent #000000 corners)
    expect(cleaned[(8 * w + 8) * 4 + 3]).toBe(255);
  });
});

describe("2D asset pipeline compiler & check mode", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  async function writeTestRawPng(
    filePath: string,
    width: number,
    height: number,
    rect: { x: number; y: number; w: number; h: number },
  ): Promise<void> {
    const rgba = makeSolidRgba(width, height, 255, 0, 255, 255);
    fillRect(rgba, width, rect.x, rect.y, rect.w, rect.h, 34, 197, 94, 255);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const buf = await sharp(rgba, { raw: { width, height, channels: 4 } })
      .png({ compressionLevel: 9 })
      .toBuffer();
    fs.writeFileSync(filePath, buf);
  }

  it("compiles spritesheets deterministically, enforces sync in check mode, and rejects rogue raster files", async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "slxg-assets-test-"));
    tempDirs.push(tmpRoot);

    fs.mkdirSync(path.join(tmpRoot, "src", "games", "test-game"), { recursive: true });
    fs.writeFileSync(
      path.join(tmpRoot, ".prettierrc.json"),
      JSON.stringify({ semi: true, singleQuote: false, trailingComma: "all", printWidth: 100 }),
    );

    // Frame 0 is tucked (40x40), Frame 1 is stretched taller (40x64) -> match-base preserves width!
    await writeTestRawPng(path.join(tmpRoot, "assets-src", "test-game", "idle.raw.png"), 96, 96, {
      x: 28,
      y: 28,
      w: 40,
      h: 40,
    });
    await writeTestRawPng(path.join(tmpRoot, "assets-src", "test-game", "leap.raw.png"), 96, 96, {
      x: 28,
      y: 16,
      w: 40,
      h: 64,
    });

    fs.writeFileSync(
      path.join(tmpRoot, "assets-src", "test-game", "manifest.json"),
      JSON.stringify({
        version: 1,
        gameId: "test-game",
        assets: [
          {
            id: "frog",
            kind: "spritesheet",
            cellSize: [64, 64],
            hiDpiScale: 2,
            padding: 4,
            anchor: "center",
            scaleMode: "match-base",
            chromaKey: { color: "#ff00ff" },
            frames: [
              { name: "idle", source: "idle.raw.png" },
              { name: "leap", source: "leap.raw.png" },
            ],
            animations: {
              hop: { frames: [0, 1], fps: 12, loop: false },
            },
          },
        ],
      }),
    );

    const buildRes = await runAssetPipeline({ rootDir: tmpRoot, mode: "build" });
    expect(buildRes.ok).toBe(true);
    expect(buildRes.games).toHaveLength(1);

    const sheetPath = path.join(tmpRoot, "src", "games", "test-game", "assets", "frog.png");
    const generatedTsPath = path.join(
      tmpRoot,
      "src",
      "games",
      "test-game",
      "assets",
      "assets.generated.ts",
    );
    const contactPath = path.join(
      tmpRoot,
      "assets-src",
      "test-game",
      ".preview",
      "frog.contact.png",
    );
    expect(fs.existsSync(sheetPath)).toBe(true);
    expect(fs.existsSync(generatedTsPath)).toBe(true);
    expect(fs.existsSync(contactPath)).toBe(true);

    const sheetMeta = await sharp(sheetPath).metadata();
    expect(sheetMeta.width).toBe(128);
    expect(sheetMeta.height).toBe(64);

    // Check mode passes cleanly right after build
    const checkOk = await runAssetPipeline({ rootDir: tmpRoot, mode: "check" });
    expect(checkOk.ok).toBe(true);

    // Re-encoding with different zlib compression level (different bytes, same decoded RGBA) still passes check mode
    const originalBytes = fs.readFileSync(sheetPath);
    const reencodedBytes = await sharp(originalBytes)
      .png({ compressionLevel: 1, palette: false })
      .toBuffer();
    expect(reencodedBytes.equals(originalBytes)).toBe(false);
    fs.writeFileSync(sheetPath, reencodedBytes);
    const checkReencoded = await runAssetPipeline({ rootDir: tmpRoot, mode: "check" });
    expect(checkReencoded.ok).toBe(true);
    // Check mode measures the committed file; it does not encode a fresh copy.
    expect(checkReencoded.games[0]?.totalBytes).toBe(reencodedBytes.byteLength);
    fs.writeFileSync(sheetPath, originalBytes);

    // Bounded 1-LSB comparison helper accepts ±1 channel delta and rejects >= 2 channel drift
    expect(
      compareRgbaBuffers(new Uint8Array([10, 20, 30, 255]), new Uint8Array([11, 19, 30, 255]))
        .matches,
    ).toBe(true);
    expect(
      compareRgbaBuffers(new Uint8Array([10, 20, 30, 255]), new Uint8Array([12, 20, 30, 255]))
        .matches,
    ).toBe(false);

    // Dropping an untracked raster image into src/games/test-game/assets/ must fail check mode
    const roguePath = path.join(tmpRoot, "src", "games", "test-game", "assets", "rogue.png");
    fs.copyFileSync(sheetPath, roguePath);
    const checkRogue = await runAssetPipeline({ rootDir: tmpRoot, mode: "check" });
    expect(checkRogue.ok).toBe(false);
    expect(checkRogue.errors.some((e) => e.includes("Untracked raster asset"))).toBe(true);
    fs.unlinkSync(roguePath);

    // Tampering with generated TS must fail check mode
    fs.appendFileSync(generatedTsPath, "\n// manual edit\n");
    const checkDrift = await runAssetPipeline({ rootDir: tmpRoot, mode: "check" });
    expect(checkDrift.ok).toBe(false);
    expect(checkDrift.errors.some((e) => e.includes("out of sync"))).toBe(true);
  });

  it("prunes stale compiled raster assets and stale contact previews on build", async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "slxg-assets-prune-"));
    tempDirs.push(tmpRoot);

    fs.mkdirSync(path.join(tmpRoot, "src", "games", "test-game"), { recursive: true });
    fs.writeFileSync(
      path.join(tmpRoot, ".prettierrc.json"),
      JSON.stringify({ semi: true, singleQuote: false, trailingComma: "all", printWidth: 100 }),
    );

    await writeTestRawPng(path.join(tmpRoot, "assets-src", "test-game", "frog.raw.png"), 64, 64, {
      x: 16,
      y: 16,
      w: 32,
      h: 32,
    });
    await writeTestRawPng(path.join(tmpRoot, "assets-src", "test-game", "log.raw.png"), 64, 64, {
      x: 12,
      y: 20,
      w: 40,
      h: 24,
    });

    const manifestPath = path.join(tmpRoot, "assets-src", "test-game", "manifest.json");
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({
        version: 1,
        gameId: "test-game",
        assets: [
          {
            id: "frog",
            kind: "sprite",
            cellSize: [64, 64],
            chromaKey: { color: "#ff00ff" },
            frames: [{ name: "idle", source: "frog.raw.png" }],
          },
          {
            id: "legacy-log",
            kind: "sprite",
            cellSize: [64, 64],
            chromaKey: { color: "#ff00ff" },
            frames: [{ name: "idle", source: "log.raw.png" }],
          },
        ],
      }),
    );

    const firstBuild = await runAssetPipeline({ rootDir: tmpRoot, mode: "build" });
    expect(firstBuild.ok).toBe(true);

    const outAssetsDir = path.join(tmpRoot, "src", "games", "test-game", "assets");
    const previewDir = path.join(tmpRoot, "assets-src", "test-game", ".preview");
    const frogPng = path.join(outAssetsDir, "frog.png");
    const legacyLogPng = path.join(outAssetsDir, "legacy-log.png");
    const frogContact = path.join(previewDir, "frog.contact.png");
    const legacyLogContact = path.join(previewDir, "legacy-log.contact.png");
    const staleNestedRaster = path.join(outAssetsDir, "old", "stale.webp");
    const keepSvg = path.join(outAssetsDir, "keep.svg");
    const keepPreviewNote = path.join(previewDir, "notes.txt");

    fs.mkdirSync(path.dirname(staleNestedRaster), { recursive: true });
    fs.copyFileSync(frogPng, staleNestedRaster);
    fs.writeFileSync(keepSvg, "<svg></svg>", "utf8");
    fs.writeFileSync(keepPreviewNote, "keep me", "utf8");

    expect(fs.existsSync(legacyLogPng)).toBe(true);
    expect(fs.existsSync(legacyLogContact)).toBe(true);
    expect(fs.existsSync(staleNestedRaster)).toBe(true);

    // Remove legacy-log from the manifest and rebuild
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({
        version: 1,
        gameId: "test-game",
        assets: [
          {
            id: "frog",
            kind: "sprite",
            cellSize: [64, 64],
            chromaKey: { color: "#ff00ff" },
            frames: [{ name: "idle", source: "frog.raw.png" }],
          },
        ],
      }),
    );

    const secondBuild = await runAssetPipeline({ rootDir: tmpRoot, mode: "build" });
    expect(secondBuild.ok).toBe(true);
    expect(fs.existsSync(frogPng)).toBe(true);
    expect(fs.existsSync(frogContact)).toBe(true);
    expect(fs.existsSync(legacyLogPng)).toBe(false);
    expect(fs.existsSync(legacyLogContact)).toBe(false);
    expect(fs.existsSync(staleNestedRaster)).toBe(false);
    expect(fs.existsSync(keepSvg)).toBe(true);
    expect(fs.existsSync(keepPreviewNote)).toBe(true);

    const checkAfterPrune = await runAssetPipeline({ rootDir: tmpRoot, mode: "check" });
    expect(checkAfterPrune.ok).toBe(true);
  });

  it("records corrupt source decode errors cleanly without cascading into untracked raster errors", async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "slxg-assets-corrupt-"));
    tempDirs.push(tmpRoot);

    fs.mkdirSync(path.join(tmpRoot, "src", "games", "test-game", "assets"), { recursive: true });
    fs.mkdirSync(path.join(tmpRoot, "assets-src", "test-game"), { recursive: true });
    fs.writeFileSync(
      path.join(tmpRoot, ".prettierrc.json"),
      JSON.stringify({ semi: true, singleQuote: false, trailingComma: "all", printWidth: 100 }),
    );
    fs.writeFileSync(
      path.join(tmpRoot, "assets-src", "test-game", "bad.raw.png"),
      "not-a-valid-png",
    );
    // Existing compiled file should NOT produce a bogus "Untracked raster asset" error when compilation fails
    await writeTestRawPng(
      path.join(tmpRoot, "src", "games", "test-game", "assets", "frog.png"),
      32,
      32,
      { x: 8, y: 8, w: 16, h: 16 },
    );
    fs.writeFileSync(
      path.join(tmpRoot, "assets-src", "test-game", "manifest.json"),
      JSON.stringify({
        version: 1,
        gameId: "test-game",
        assets: [
          {
            id: "frog",
            kind: "sprite",
            cellSize: [64, 64],
            chromaKey: { color: "#ff00ff" },
            frames: [{ name: "idle", source: "bad.raw.png" }],
          },
        ],
      }),
    );

    const res = await runAssetPipeline({ rootDir: tmpRoot, mode: "check" });
    expect(res.ok).toBe(false);
    expect(res.errors.some((e) => e.includes("failed to decode raw source"))).toBe(true);
    expect(res.errors.some((e) => e.includes("Untracked raster asset"))).toBe(false);
  });

  it("ignores audio-only games in assets-src during assets:check", async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "slxg-assets-audio-only-"));
    tempDirs.push(tmpRoot);

    fs.mkdirSync(path.join(tmpRoot, "src", "games", "audio-only-game"), { recursive: true });
    fs.mkdirSync(path.join(tmpRoot, "assets-src", "audio-only-game"), { recursive: true });
    fs.writeFileSync(
      path.join(tmpRoot, "assets-src", "audio-only-game", "audio.json"),
      JSON.stringify({ version: 1, gameId: "audio-only-game", clips: [] }),
      "utf8",
    );

    const res = await runAssetPipeline({ rootDir: tmpRoot, mode: "check" });
    expect(res.ok).toBe(true);
    expect(res.errors).toEqual([]);
  });

  it("supports --asset filter during build and check without touching sibling assets", async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "slxg-assets-filter-"));
    tempDirs.push(tmpRoot);

    fs.mkdirSync(path.join(tmpRoot, "src", "games", "filter-game"), { recursive: true });
    fs.writeFileSync(
      path.join(tmpRoot, ".prettierrc.json"),
      JSON.stringify({ semi: true, singleQuote: false, trailingComma: "all", printWidth: 100 }),
    );

    const frogRaw = path.join(tmpRoot, "assets-src", "filter-game", "frog.raw.png");
    const logRaw = path.join(tmpRoot, "assets-src", "filter-game", "log.raw.png");
    await writeTestRawPng(frogRaw, 64, 64, { x: 16, y: 16, w: 32, h: 32 });
    await writeTestRawPng(logRaw, 64, 64, { x: 12, y: 20, w: 40, h: 24 });

    fs.writeFileSync(
      path.join(tmpRoot, "assets-src", "filter-game", "manifest.json"),
      JSON.stringify({
        version: 1,
        gameId: "filter-game",
        assets: [
          {
            id: "frog",
            kind: "sprite",
            cellSize: [64, 64],
            chromaKey: { color: "#ff00ff" },
            frames: [{ name: "idle", source: "frog.raw.png" }],
          },
          {
            id: "log",
            kind: "sprite",
            cellSize: [64, 64],
            chromaKey: { color: "#ff00ff" },
            frames: [{ name: "idle", source: "log.raw.png" }],
          },
        ],
      }),
    );

    const fullBuild = await runAssetPipeline({ rootDir: tmpRoot, mode: "build" });
    expect(fullBuild.ok).toBe(true);

    const outAssetsDir = path.join(tmpRoot, "src", "games", "filter-game", "assets");
    const frogOut = path.join(outAssetsDir, "frog.png");
    const logOut = path.join(outAssetsDir, "log.png");
    const logBytesBefore = fs.readFileSync(logOut);

    // Mutate BOTH raw sources, rebuild ONLY frog with assetFilter
    await writeTestRawPng(frogRaw, 64, 64, { x: 10, y: 10, w: 44, h: 44 });
    await writeTestRawPng(logRaw, 64, 64, { x: 8, y: 8, w: 48, h: 48 });

    const filteredBuild = await runAssetPipeline({
      rootDir: tmpRoot,
      mode: "build",
      gameFilter: "filter-game",
      assetFilter: "frog",
    });
    expect(filteredBuild.ok).toBe(true);
    expect(filteredBuild.games[0]?.assetCount).toBe(1);
    expect(fs.existsSync(frogOut)).toBe(true);
    // Sibling log.png must remain untouched
    expect(fs.readFileSync(logOut).equals(logBytesBefore)).toBe(true);

    // Filtered check on frog passes while unfiltered check catches stale log
    const checkFrog = await runAssetPipeline({
      rootDir: tmpRoot,
      mode: "check",
      gameFilter: "filter-game",
      assetFilter: "frog",
    });
    expect(checkFrog.ok).toBe(true);

    const checkAll = await runAssetPipeline({
      rootDir: tmpRoot,
      mode: "check",
      gameFilter: "filter-game",
    });
    expect(checkAll.ok).toBe(false);
    expect(checkAll.errors.some((e) => e.includes("log.png"))).toBe(true);
  });
});
