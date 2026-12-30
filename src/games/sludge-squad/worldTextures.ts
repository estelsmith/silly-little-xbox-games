import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { Scene } from "@babylonjs/core/scene";
import type { CompiledSpriteAsset } from "../../shared/spriteAssets.ts";
import {
  FOLIAGE_DOUGLAS_FIR_ASSET,
  GROUND_ASPHALT_ALBEDO_ASSET,
  GROUND_ASPHALT_NORMAL_ASSET,
  GROUND_CONCRETE_ALBEDO_ASSET,
  GROUND_CONCRETE_NORMAL_ASSET,
  GROUND_MUD_ALBEDO_ASSET,
  GROUND_MUD_NORMAL_ASSET,
  SKY_DAYLIGHT_PNW_ASSET,
  SKY_HUB_SUNSET_ASSET,
  SKY_MOTEL_SUNRISE_ASSET,
  SKY_SWAMP_TWILIGHT_ASSET,
} from "./assets/assets.generated.ts";
import type { BiomeId, OperationId, SkyDomeBiomeId } from "./types.ts";

export type BiomeSkyKey = SkyDomeBiomeId | BiomeId | OperationId | "hub-outpost";

export interface ToxicWorldTextureOptions {
  readonly skipHeavyBumps?: boolean;
}

export interface ProgressiveWorldTexturesOptions extends ToxicWorldTextureOptions {
  readonly yieldFrame?: () => Promise<void>;
  readonly isCancelled?: () => boolean;
  readonly onProgress?: (ratio: number, detail: string) => void;
}

export interface ToxicWorldTexturePack {
  readonly enabled: boolean;
  readonly terrainDiffuse: Texture | null;
  readonly terrainBump: Texture | null;
  readonly roadDiffuse: Texture | null;
  readonly roadBump: Texture | null;
  readonly mudSludgeDiffuse: DynamicTexture | null;
  readonly mudSludgeBump: DynamicTexture | null;
  readonly mudBankDiffuse: Texture | null;
  readonly concreteDiffuse: Texture | null;
  readonly concreteBump: Texture | null;
  readonly wallDiffuse: DynamicTexture | null;
  readonly buildingDiffuse: DynamicTexture | null;
  readonly barrierDiffuse: DynamicTexture | null;
  readonly gateDiffuse: DynamicTexture | null;
  readonly gateHazardDiffuse: DynamicTexture | null;
  readonly cliffDiffuse: DynamicTexture | null;
  readonly cliffBump: DynamicTexture | null;
  readonly woodDiffuse: DynamicTexture | null;
  readonly skyDiffuse: DynamicTexture | null;
  readonly helipadDiffuse: DynamicTexture | null;
  readonly reedDiffuse: DynamicTexture | null;
  readonly scrubDiffuse: DynamicTexture | null;
  dispose(): void;
}

/**
 * Headless-safe capability probe: returns `false` on Babylon `NullEngine` or
 * non-DOM test environments so procedural textures cleanly fall back to solid colors.
 */
export function canCreateProceduralTexture(scene: Scene): boolean {
  if (!scene.getEngine().getRenderingCanvas() || typeof document === "undefined") {
    return false;
  }
  try {
    const probe = document.createElement("canvas");
    probe.width = 4;
    probe.height = 4;
    return probe.getContext("2d") !== null;
  } catch {
    return false;
  }
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampByte(v: number): number {
  if (v <= 0) return 0;
  if (v >= 255) return 255;
  return (v + 0.5) | 0;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

interface PeriodicLattice {
  readonly size: number;
  readonly mask: number;
  readonly values: Float32Array;
}

function makeLattice(size: number, seed: number): PeriodicLattice {
  let pow2 = 1;
  while (pow2 < size) {
    pow2 <<= 1;
  }
  const rng = createRng(seed);
  const values = new Float32Array(pow2 * pow2);
  for (let i = 0; i < values.length; i += 1) {
    values[i] = rng();
  }
  return { size: pow2, mask: pow2 - 1, values };
}

function sampleLattice(lat: PeriodicLattice, u: number, v: number): number {
  const s = lat.size;
  const mask = lat.mask;
  const fx = u * s;
  const fy = v * s;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const x0 = ix & mask;
  const y0 = iy & mask;
  const x1 = (x0 + 1) & mask;
  const y1 = (y0 + 1) & mask;
  const dx = fx - ix;
  const dy = fy - iy;
  const tx = dx * dx * (3 - 2 * dx);
  const ty = dy * dy * (3 - 2 * dy);

  const vals = lat.values;
  const row0 = y0 * s;
  const row1 = y1 * s;
  const v00 = vals[row0 + x0] ?? 0;
  const v10 = vals[row0 + x1] ?? 0;
  const v01 = vals[row1 + x0] ?? 0;
  const v11 = vals[row1 + x1] ?? 0;

  const top = v00 + (v10 - v00) * tx;
  const bot = v01 + (v11 - v01) * tx;
  return top + (bot - top) * ty;
}

function createFbmSampler(
  baseGrid: number,
  octaves: number,
  seed: number,
): (u: number, v: number) => number {
  const lattices: PeriodicLattice[] = [];
  let norm = 0;
  let ampInit = 0.5;
  for (let i = 0; i < octaves; i += 1) {
    lattices.push(makeLattice(baseGrid << i, seed + i * 7919));
    norm += ampInit;
    ampInit *= 0.5;
  }
  const invNorm = norm > 0 ? 1 / norm : 0;
  return (u: number, v: number): number => {
    let total = 0;
    let amp = 0.5;
    for (let i = 0; i < lattices.length; i += 1) {
      const lat = lattices[i];
      if (!lat) continue;
      total += sampleLattice(lat, u, v) * amp;
      amp *= 0.5;
    }
    return total * invNorm;
  };
}

function configureTexture(
  tex: DynamicTexture,
  options: {
    readonly uScale?: number;
    readonly vScale?: number;
    readonly wrapU?: number;
    readonly wrapV?: number;
    readonly hasAlpha?: boolean;
    readonly anisotropy?: number;
  } = {},
): DynamicTexture {
  tex.wrapU = options.wrapU ?? Texture.WRAP_ADDRESSMODE;
  tex.wrapV = options.wrapV ?? Texture.WRAP_ADDRESSMODE;
  tex.uScale = options.uScale ?? 1;
  tex.vScale = options.vScale ?? 1;
  tex.anisotropicFilteringLevel = options.anisotropy ?? 1;
  if (options.hasAlpha) {
    tex.hasAlpha = true;
  }
  return tex;
}

function buildNormalTexture(
  scene: Scene,
  name: string,
  size: number,
  heights: Float32Array,
  strength: number,
  uScale: number,
  vScale: number,
  anisotropy = 1,
): DynamicTexture {
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, true);
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;

  const mask = size - 1;
  for (let y = 0; y < size; y += 1) {
    const row = y * size;
    const rowU = ((y - 1) & mask) * size;
    const rowD = ((y + 1) & mask) * size;
    for (let x = 0; x < size; x += 1) {
      const xL = (x - 1) & mask;
      const xR = (x + 1) & mask;

      const hL = heights[row + xL] ?? 0;
      const hR = heights[row + xR] ?? 0;
      const hU = heights[rowU + x] ?? 0;
      const hD = heights[rowD + x] ?? 0;

      const dx = (hR - hL) * strength;
      const dy = (hD - hU) * strength;
      const invLen = 1 / Math.hypot(dx, dy, 1);
      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = invLen;

      const idx = (row + x) * 4;
      data[idx] = clampByte(nx * 127.5 + 128);
      data[idx + 1] = clampByte(ny * 127.5 + 128);
      data[idx + 2] = clampByte(nz * 127.5 + 128);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  tex.update(true);
  return configureTexture(tex, { uScale, vScale, anisotropy });
}

function loadCompiledPbrTexture(
  scene: Scene,
  url: string,
  name: string,
  options: {
    readonly uScale?: number;
    readonly vScale?: number;
    readonly wrapU?: number;
    readonly wrapV?: number;
    readonly invertY?: boolean;
    readonly hasAlpha?: boolean;
    readonly anisotropy?: number;
  } = {},
): Texture {
  const tex = new Texture(
    url,
    scene,
    false,
    options.invertY ?? true,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  tex.name = name;
  tex.wrapU = options.wrapU ?? Texture.WRAP_ADDRESSMODE;
  tex.wrapV = options.wrapV ?? Texture.WRAP_ADDRESSMODE;
  tex.uScale = options.uScale ?? 1;
  tex.vScale = options.vScale ?? 1;
  tex.anisotropicFilteringLevel = options.anisotropy ?? 4;
  if (options.hasAlpha) {
    tex.hasAlpha = true;
  }
  return tex;
}

function loadTerrainPbrPair(
  scene: Scene,
  includeBump = true,
): {
  readonly diffuse: Texture;
  readonly bump: Texture | null;
} {
  const diffuse = loadCompiledPbrTexture(
    scene,
    GROUND_MUD_ALBEDO_ASSET.url,
    "toxic-tex-terrain-diff",
    { uScale: 28, vScale: 28, anisotropy: 4 },
  );
  const bump = includeBump
    ? loadCompiledPbrTexture(scene, GROUND_MUD_NORMAL_ASSET.url, "toxic-tex-terrain-bump", {
        uScale: 28,
        vScale: 28,
        anisotropy: 4,
      })
    : null;
  return { diffuse, bump };
}

function loadRoadPbrPair(scene: Scene): {
  readonly diffuse: Texture;
  readonly bump: Texture;
} {
  const diffuse = loadCompiledPbrTexture(
    scene,
    GROUND_ASPHALT_ALBEDO_ASSET.url,
    "toxic-tex-road-diff",
    { uScale: 1, vScale: 5, anisotropy: 4 },
  );
  const bump = loadCompiledPbrTexture(
    scene,
    GROUND_ASPHALT_NORMAL_ASSET.url,
    "toxic-tex-road-bump",
    {
      uScale: 1,
      vScale: 5,
      anisotropy: 4,
    },
  );
  return { diffuse, bump };
}

/**
 * Resolves any Sludge Squad biome/operation identifier to its compiled 1024x512
 * horizontally seamless equirectangular WebP sky-dome asset descriptor.
 */
export function resolveBiomeSkyAsset(biome: BiomeSkyKey): CompiledSpriteAsset {
  switch (biome) {
    case "hub-outpost":
    case "hub-sunset":
      return SKY_HUB_SUNSET_ASSET;
    case "red-tide":
    case "church-daylight":
    case "church-damned":
      return SKY_DAYLIGHT_PNW_ASSET;
    case "slob-blitz":
    case "motel-sunrise":
    case "neon-motel":
    case "cataclysm-crimson":
      return SKY_MOTEL_SUNRISE_ASSET;
    case "sludge-valley":
      return SKY_SWAMP_TWILIGHT_ASSET;
  }
}

/**
 * Loads the compiled 1024x512 equirectangular `.webp` sky dome texture for the given biome.
 * Uses `invertY = false` so image row 0 aligns with Babylon `CreateSphere` zenith (`uv.v = 0`).
 * Returns `null` on headless `NullEngine` without a rendering canvas.
 */
export function createBiomeSkyTexture(scene: Scene, biome: BiomeSkyKey): Texture | null {
  if (!canCreateProceduralTexture(scene)) {
    return null;
  }
  const asset = resolveBiomeSkyAsset(biome);
  return loadCompiledPbrTexture(scene, asset.url, `toxic-tex-sky-env-${asset.id}`, {
    uScale: 1,
    vScale: 1,
    wrapU: Texture.WRAP_ADDRESSMODE,
    wrapV: Texture.CLAMP_ADDRESSMODE,
    invertY: false,
    anisotropy: 4,
  });
}

/**
 * Loads the compiled 512x512 cracked PNW mountain highway asphalt albedo + tangent normal pair.
 * Returns `null` on headless `NullEngine` without a rendering canvas.
 */
export function createHighwayAsphaltPbrPair(scene: Scene): {
  readonly diffuse: Texture;
  readonly bump: Texture;
} | null {
  if (!canCreateProceduralTexture(scene)) {
    return null;
  }
  const diffuse = loadCompiledPbrTexture(
    scene,
    GROUND_ASPHALT_ALBEDO_ASSET.url,
    "op2-tex-highway-asphalt-diff",
    { uScale: 1, vScale: 8, anisotropy: 4 },
  );
  const bump = loadCompiledPbrTexture(
    scene,
    GROUND_ASPHALT_NORMAL_ASSET.url,
    "op2-tex-highway-asphalt-bump",
    { uScale: 1, vScale: 8, anisotropy: 4 },
  );
  return { diffuse, bump };
}

/**
 * Loads the compiled 512x512 despilled alpha-cutout Douglas fir bough foliage card texture.
 * Returns `null` on headless `NullEngine` without a rendering canvas.
 */
export function createDouglasFirFoliageTexture(scene: Scene): Texture | null {
  if (!canCreateProceduralTexture(scene)) {
    return null;
  }
  return loadCompiledPbrTexture(scene, FOLIAGE_DOUGLAS_FIR_ASSET.url, "toxic-tex-douglas-fir", {
    uScale: 1,
    vScale: 1,
    wrapU: Texture.CLAMP_ADDRESSMODE,
    wrapV: Texture.CLAMP_ADDRESSMODE,
    hasAlpha: true,
    anisotropy: 4,
  });
}

function generateMudSludgePair(scene: Scene): {
  readonly diffuse: DynamicTexture;
  readonly bump: DynamicTexture;
} {
  const size = 256;
  const warpX = createFbmSampler(4, 3, 7211);
  const warpY = createFbmSampler(4, 3, 8221);
  const fbmMain = createFbmSampler(4, 4, 9239);
  const fbmRipples = createFbmSampler(16, 3, 10247);
  const fbmVeins = createFbmSampler(8, 3, 10939);
  const heights = new Float32Array(size * size);

  const diffuse = new DynamicTexture(
    "toxic-tex-mud-sludge-diff",
    { width: size, height: size },
    scene,
    true,
  );
  const ctx = diffuse.getContext();
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      // Domain-warped viscous glossy obsidian-black tar laced with volcanic arterial crimson veins
      const wx = (warpX(u, v) - 0.5) * 0.28;
      const wy = (warpY(u, v) - 0.5) * 0.28;
      const swirl = fbmMain(u + wx, v + wy);
      const ripple = fbmRipples(u + wx * 0.65, v + wy * 0.65);
      const veinField = fbmVeins(u + wx * 0.85, v + wy * 0.85);
      const fiber = Math.sin((u * 3 + wx * 3.4) * Math.PI * 2 + swirl * 5.6) * 0.5 + 0.5;

      // Wet glossy obsidian-black tar base (#10161C -> #281D22) — zero neon-lime!
      let r = lerp(14, 39, swirl);
      let g = lerp(19, 29, swirl);
      let b = lerp(24, 34, swirl);

      // Fibrous stretched viscous tar sheen ridges
      r += (fiber - 0.5) * 8;
      g += (fiber - 0.5) * 6;
      b += (fiber - 0.5) * 7;

      // Mirror-slick deep obsidian-slate troughs catching teal-slate sky specular
      if (swirl < 0.42) {
        const trough = smoothstep((0.42 - swirl) / 0.42);
        r = lerp(r, 15, trough * 0.68);
        g = lerp(g, 24, trough * 0.62);
        b = lerp(b, 30, trough * 0.66);
      }

      // Organic branching arterial crimson bio-veins (#9A001F -> #EB1618 -> #FF5A1E)
      let veinRelief = 0;
      const veinBand = Math.abs(veinField - 0.52);
      const veinGate = smoothstep(Math.max(0, Math.min(1, (swirl - 0.36) / 0.28)));
      if (veinBand < 0.056 && veinGate > 0.05) {
        const outerT = smoothstep(1 - veinBand / 0.056) * veinGate;
        r = lerp(r, 154, outerT * 0.74);
        g = lerp(g, 10, outerT * 0.68);
        b = lerp(b, 31, outerT * 0.64);
        veinRelief = outerT * 0.22;

        if (veinBand < 0.024) {
          const coreT = smoothstep(1 - veinBand / 0.024) * veinGate;
          r = lerp(r, 235, coreT * 0.86);
          g = lerp(g, 22, coreT * 0.72);
          b = lerp(b, 24, coreT * 0.62);
          // Hot volcanic ember-amber arterial nodes along brightest vein intersections
          if (ripple > 0.64) {
            const emberT = smoothstep((ripple - 0.64) / 0.36) * coreT;
            r = lerp(r, 255, emberT * 0.82);
            g = lerp(g, 90, emberT * 0.78);
            b = lerp(b, 30, emberT * 0.65);
          }
        }
      }

      // Recessed ruby-crimson bio-pores dotting the black veined tar carpet
      if (ripple > 0.76 && swirl > 0.48) {
        const pore = smoothstep((ripple - 0.76) / 0.24);
        r = lerp(r, 184, pore * 0.66);
        g = lerp(g, 18, pore * 0.58);
        b = lerp(b, 28, pore * 0.54);
        veinRelief -= pore * 0.16;
      }

      const idx = (y * size + x) * 4;
      data[idx] = clampByte(r);
      data[idx + 1] = clampByte(g);
      data[idx + 2] = clampByte(b);
      data[idx + 3] = 255;

      heights[y * size + x] = swirl * 0.52 + ripple * 0.32 + fiber * 0.16 + veinRelief;
    }
  }

  ctx.putImageData(img, 0, 0);
  diffuse.update(true);
  configureTexture(diffuse, { uScale: 4.5, vScale: 4.5, anisotropy: 1 });
  const bump = buildNormalTexture(
    scene,
    "toxic-tex-mud-sludge-bump",
    size,
    heights,
    6.2,
    4.5,
    4.5,
    1,
  );
  return { diffuse, bump };
}

function loadMudBankTexture(scene: Scene): Texture {
  return loadCompiledPbrTexture(scene, GROUND_MUD_ALBEDO_ASSET.url, "toxic-tex-mud-bank", {
    uScale: 6,
    vScale: 6,
    anisotropy: 4,
  });
}

function loadConcretePbrPair(scene: Scene): {
  readonly diffuse: Texture;
  readonly bump: Texture;
} {
  const diffuse = loadCompiledPbrTexture(
    scene,
    GROUND_CONCRETE_ALBEDO_ASSET.url,
    "toxic-tex-concrete",
    { uScale: 6, vScale: 5, anisotropy: 4 },
  );
  const bump = loadCompiledPbrTexture(
    scene,
    GROUND_CONCRETE_NORMAL_ASSET.url,
    "toxic-tex-concrete-bump",
    { uScale: 6, vScale: 5, anisotropy: 4 },
  );
  return { diffuse, bump };
}

function generateWallTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const fbm = createFbmSampler(8, 3, 14519);
  const fbmMoss = createFbmSampler(10, 3, 14561);
  const rng = createRng(14533);

  const tex = new DynamicTexture("toxic-tex-wall", { width: size, height: size }, scene, true);
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    // Bottom mud splash & damp dark Pacific Northwest moss creeping up from base
    const mudSplash = v > 0.64 ? smoothstep((v - 0.64) / 0.36) : 0;
    const topDamp = v < 0.2 ? smoothstep((0.2 - v) / 0.2) : 0;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const n = fbm(u, v);
      const mossNoise = fbmMoss(u, v);
      // Subtle vertical concrete formwork ribbing & shadow troughs
      const rib = Math.sin(u * Math.PI * 16) * 0.5 + 0.5;
      let r = lerp(64, 100, n) + (rib - 0.5) * 14;
      let g = lerp(70, 108, n) + (rib - 0.5) * 14;
      let b = lerp(76, 114, n) + (rib - 0.5) * 14;

      // Vertical damp moss bands near lower third & dark water-runoff near coping
      const mossPatch =
        smoothstep(Math.max(0, Math.min(1, (mossNoise - 0.44) / 0.36))) *
        (mudSplash * 0.72 + topDamp * 0.38);
      r = lerp(r, 34, mossPatch * 0.68);
      g = lerp(g, 52, mossPatch * 0.62);
      b = lerp(b, 32, mossPatch * 0.68);

      r = lerp(r, 34, mudSplash * 0.66);
      g = lerp(g, 32, mudSplash * 0.66);
      b = lerp(b, 28, mudSplash * 0.66);
      r = lerp(r, 38, topDamp * 0.36);
      g = lerp(g, 44, topDamp * 0.36);
      b = lerp(b, 46, topDamp * 0.36);

      const idx = (y * size + x) * 4;
      data[idx] = clampByte(r);
      data[idx + 1] = clampByte(g);
      data[idx + 2] = clampByte(b);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Horizontal precast military concrete seams & deep shadow bevels
  for (const py of [64, 128, 192]) {
    ctx.fillStyle = "rgba(12, 16, 20, 0.78)";
    ctx.fillRect(0, py - 2, size, 4);
    ctx.fillStyle = "rgba(128, 144, 158, 0.2)";
    ctx.fillRect(0, py + 2, size, 2);
  }
  // Vertical recessed panel joints & shadow ribs
  for (const px of [0, 64, 128, 192]) {
    ctx.fillStyle = "rgba(14, 18, 22, 0.72)";
    ctx.fillRect(px, 0, px % 128 === 0 ? 4 : 2, size);
    ctx.fillStyle = "rgba(118, 134, 146, 0.14)";
    ctx.fillRect(px + (px % 128 === 0 ? 4 : 2), 0, 2, size);
  }

  // Heavy vertical rain, soot, moss & rust streaks draining from coping
  for (let i = 0; i < 42; i += 1) {
    const sx = rng() * size;
    const len = 54 + rng() * 185;
    const w = 2 + rng() * 6.5;
    const kind = rng();
    const grad = ctx.createLinearGradient(sx, 0, sx, len);
    if (kind > 0.65) {
      grad.addColorStop(0, "rgba(84, 44, 22, 0.5)");
    } else if (kind > 0.35) {
      grad.addColorStop(0, "rgba(26, 44, 26, 0.48)");
    } else {
      grad.addColorStop(0, "rgba(16, 22, 26, 0.54)");
    }
    grad.addColorStop(1, "rgba(18, 24, 28, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(sx, 0, w, len);
  }

  // Industrial steel tie-rod bolt pockets
  ctx.fillStyle = "rgba(24, 28, 34, 0.8)";
  for (const py of [32, 96, 160]) {
    for (const px of [24, 104, 152, 232]) {
      ctx.beginPath();
      ctx.arc(px, py, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  tex.update(true);
  return configureTexture(tex, { uScale: 9, vScale: 1, anisotropy: 1 });
}

function generateBuildingTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const fbm = createFbmSampler(8, 3, 15607);
  const rng = createRng(15641);

  const tex = new DynamicTexture("toxic-tex-building", { width: size, height: size }, scene, true);
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    const grimeBottom = v > 0.78 ? smoothstep((v - 0.78) / 0.22) : 0;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const n = fbm(u, v);
      // Corrugated vertical steel siding ribs (mid-tone weathered military steel — never crushes black)
      const rib = Math.sin(u * Math.PI * 32) * 0.5 + 0.5;
      let r = lerp(76, 112, n) + (rib - 0.5) * 20;
      let g = lerp(84, 120, n) + (rib - 0.5) * 22;
      let b = lerp(92, 128, n) + (rib - 0.5) * 24;

      r = lerp(r, 48, grimeBottom * 0.58);
      g = lerp(g, 44, grimeBottom * 0.58);
      b = lerp(b, 38, grimeBottom * 0.58);

      const idx = (y * size + x) * 4;
      data[idx] = clampByte(r);
      data[idx + 1] = clampByte(g);
      data[idx + 2] = clampByte(b);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Horizontal steel girts & rivet strips
  for (const py of [8, 86, 170, 246]) {
    ctx.fillStyle = "rgba(22, 28, 34, 0.78)";
    ctx.fillRect(0, py, size, 7);
    ctx.fillStyle = "rgba(120, 138, 154, 0.26)";
    ctx.fillRect(0, py + 7, size, 2);
  }

  // Rust drip stains beneath horizontal girts
  for (let i = 0; i < 24; i += 1) {
    const rx = rng() * size;
    const ry = rng() > 0.5 ? 92 : 176;
    const len = 18 + rng() * 44;
    const grad = ctx.createLinearGradient(rx, ry, rx, ry + len);
    grad.addColorStop(0, "rgba(104, 52, 24, 0.45)");
    grad.addColorStop(1, "rgba(104, 52, 24, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(rx, ry, 2 + rng() * 4, len);
  }

  tex.update(true);
  return configureTexture(tex, { uScale: 3, vScale: 2, anisotropy: 1 });
}

function generateBarrierTexture(scene: Scene): DynamicTexture {
  const width = 256;
  const height = 128;
  const fbm = createFbmSampler(8, 3, 16729);
  const tex = new DynamicTexture("toxic-tex-barrier", { width, height }, scene, true);
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, width, height);
  const data = img.data;

  for (let y = 0; y < height; y += 1) {
    const v = y / height;
    const mud = v > 0.68 ? smoothstep((v - 0.68) / 0.32) : 0;
    for (let x = 0; x < width; x += 1) {
      const u = x / width;
      const n = fbm(u, v);
      let r = lerp(80, 114, n);
      let g = lerp(88, 122, n);
      let b = lerp(96, 130, n);
      r = lerp(r, 38, mud * 0.72);
      g = lerp(g, 33, mud * 0.72);
      b = lerp(b, 28, mud * 0.72);
      const idx = (y * width + x) * 4;
      data[idx] = clampByte(r);
      data[idx + 1] = clampByte(g);
      data[idx + 2] = clampByte(b);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Weathered orange & charcoal military checkpoint chevron band across top third
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 14, width, 28);
  ctx.clip();
  ctx.fillStyle = "rgba(218, 108, 28, 0.85)";
  ctx.fillRect(0, 14, width, 28);
  ctx.fillStyle = "rgba(22, 26, 30, 0.86)";
  for (let x = -32; x < width + 32; x += 36) {
    ctx.beginPath();
    ctx.moveTo(x, 42);
    ctx.lineTo(x + 18, 42);
    ctx.lineTo(x + 34, 14);
    ctx.lineTo(x + 16, 14);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  tex.update(true);
  return configureTexture(tex, { uScale: 2, vScale: 1, anisotropy: 1 });
}

function generateGateArmorTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const fbm = createFbmSampler(8, 3, 17837);
  const rng = createRng(17863);
  const tex = new DynamicTexture(
    "toxic-tex-gate-armor",
    { width: size, height: size },
    scene,
    true,
  );
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const n = fbm(u, v);
      const brush = fbm(u * 3, v * 0.5);
      const r = lerp(38, 62, n) + (brush - 0.5) * 14;
      const g = lerp(45, 70, n) + (brush - 0.5) * 14;
      const b = lerp(54, 80, n) + (brush - 0.5) * 16;
      const idx = (y * size + x) * 4;
      data[idx] = clampByte(r);
      data[idx + 1] = clampByte(g);
      data[idx + 2] = clampByte(b);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Welded vertical armor plate seams
  for (const px of [64, 128, 192]) {
    ctx.fillStyle = "rgba(14, 18, 22, 0.85)";
    ctx.fillRect(px - 2, 0, 4, size);
    ctx.fillStyle = "rgba(130, 146, 162, 0.25)";
    ctx.fillRect(px + 2, 0, 2, size);
  }

  // Heavy hex rivet rows
  for (const px of [12, 52, 76, 116, 140, 180, 204, 244]) {
    for (let py = 16; py < size; py += 28) {
      ctx.fillStyle = "rgba(16, 20, 24, 0.85)";
      ctx.beginPath();
      ctx.arc(px + 1, py + 1, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(116, 130, 144, 0.72)";
      ctx.beginPath();
      ctx.arc(px, py, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Claw scrapes & rust streaks from zombie horde impacts
  for (let i = 0; i < 18; i += 1) {
    const sx = rng() * size;
    const sy = rng() * size;
    ctx.strokeStyle = rng() > 0.45 ? "rgba(112, 54, 24, 0.35)" : "rgba(155, 170, 184, 0.28)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + (rng() - 0.5) * 32, sy + 14 + rng() * 34);
    ctx.stroke();
  }

  tex.update(true);
  return configureTexture(tex, { uScale: 2, vScale: 1, anisotropy: 1 });
}

function generateGateHazardTexture(scene: Scene): DynamicTexture {
  const width = 512;
  const height = 128;
  const rng = createRng(18911);
  const tex = new DynamicTexture("toxic-tex-gate-hazard", { width, height }, scene, true);
  const ctx = tex.getContext();

  // Industrial hazard yellow base
  ctx.fillStyle = "#C9922A";
  ctx.fillRect(0, 0, width, height);

  // Diagonal black chevron stripes. The stride divides the width so the pattern tiles.
  ctx.fillStyle = "#1A1C1E";
  const stride = width / 6;
  for (let x = -height; x < width + height; x += stride) {
    ctx.beginPath();
    ctx.moveTo(x, height);
    ctx.lineTo(x + stride * 0.48, height);
    ctx.lineTo(x + stride * 0.48 + height * 0.72, 0);
    ctx.lineTo(x + height * 0.72, 0);
    ctx.closePath();
    ctx.fill();
  }

  // Chipped paint and grime: many small soft-edged scratches, no blocks that read as pixels up close
  for (let i = 0; i < 420; i += 1) {
    const px = rng() * width;
    const py = rng() * height;
    const length = 2 + rng() * 16;
    const lean = (rng() - 0.5) * 0.9;
    ctx.strokeStyle =
      rng() > 0.4
        ? `rgba(40, 40, 40, ${(0.12 + rng() * 0.3).toFixed(2)})`
        : `rgba(96, 62, 30, ${(0.1 + rng() * 0.25).toFixed(2)})`;
    ctx.lineWidth = 0.6 + rng() * 1.8;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + length, py + length * lean);
    ctx.stroke();
  }

  // Dark steel border top/bottom
  ctx.fillStyle = "rgba(18, 22, 26, 0.9)";
  ctx.fillRect(0, 0, width, 8);
  ctx.fillRect(0, height - 8, width, 8);

  tex.update(true);
  return configureTexture(tex, { uScale: 3, vScale: 1, anisotropy: 4 });
}

function generateCliffTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const fbmMacro = createFbmSampler(4, 4, 20011);
  const fbmFacet = createFbmSampler(8, 4, 20543);
  const fbmCracks = createFbmSampler(16, 3, 21023);
  const fbmMoss = createFbmSampler(8, 3, 22037);
  const fbmStreak = createFbmSampler(4, 3, 22717);

  const diffuse = new DynamicTexture(
    "toxic-tex-cliff-diff",
    { width: size, height: size },
    scene,
    true,
  );
  const ctx = diffuse.getContext();
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      // Organic multi-octave fractured basalt & dark granite (zero periodic zebra striping)
      const macro = fbmMacro(u, v);
      const warpU = u + (macro - 0.5) * 0.14;
      const warpV = v + (fbmMacro(u + 0.37, v + 0.61) - 0.5) * 0.14;
      const facet = fbmFacet(warpU, warpV);
      const crack = fbmCracks(warpU, warpV);
      const moss = fbmMoss(u + 0.3, v + 0.15);
      // Seamless vertical rain-streak weathering (integer U multiplier wraps cleanly)
      const rainStreak = fbmStreak(u * 4, v);

      const rockTone = macro * 0.45 + facet * 0.4 + crack * 0.15;
      let r = lerp(21, 52, rockTone);
      let g = lerp(27, 61, rockTone);
      let b = lerp(34, 71, rockTone);

      // Sharp fractured dark basalt crevices (both deep troughs and ridge seams)
      const ridge = 1 - Math.abs(crack * 2 - 1);
      let creviceDepth = 0;
      if (crack < 0.34) {
        creviceDepth = Math.max(creviceDepth, smoothstep((0.34 - crack) / 0.34));
      }
      if (ridge > 0.84) {
        creviceDepth = Math.max(creviceDepth, smoothstep((ridge - 0.84) / 0.16) * 0.8);
      }
      if (creviceDepth > 0) {
        r *= 1 - creviceDepth * 0.52;
        g *= 1 - creviceDepth * 0.52;
        b *= 1 - creviceDepth * 0.48;
      }

      // Wet vertical rain-streak darkening down the basalt face
      if (rainStreak < 0.46) {
        const st = smoothstep((0.46 - rainStreak) / 0.46);
        r *= 1 - st * 0.3;
        g *= 1 - st * 0.26;
        b *= 1 - st * 0.2;
      }

      // Damp Pacific Northwest cliff moss & dark lichen patches
      if (moss > 0.58 && macro > 0.42) {
        const mt = smoothstep((moss - 0.58) / 0.42);
        r = lerp(r, 27, mt * 0.52);
        g = lerp(g, 45, mt * 0.58);
        b = lerp(b, 30, mt * 0.48);
      }

      const idx = (y * size + x) * 4;
      data[idx] = clampByte(r);
      data[idx + 1] = clampByte(g);
      data[idx + 2] = clampByte(b);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  diffuse.update(true);
  return configureTexture(diffuse, { uScale: 2, vScale: 2, anisotropy: 1 });
}

function generateWoodTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const fbmGrain = createFbmSampler(8, 3, 23053);
  const rng = createRng(23081);

  const tex = new DynamicTexture("toxic-tex-wood", { width: size, height: size }, scene, true);
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;

  const plankCount = 4;
  const plankTint = [0.88, 1.04, 0.94, 1.08];

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    const plankIdx = Math.min(plankCount - 1, Math.floor(v * plankCount));
    const localV = (v * plankCount) % 1;
    const tint = plankTint[plankIdx] ?? 1;
    const inGap = localV < 0.05 || localV > 0.95;

    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      // Longitudinal wood grain
      const grain = fbmGrain(u * 0.5 + plankIdx * 0.37, v * 4.5);
      const fiber = Math.sin((v * 42 + grain * 5) * Math.PI) * 0.5 + 0.5;
      let r = lerp(42, 78, grain * 0.7 + fiber * 0.3) * tint;
      let g = lerp(34, 64, grain * 0.7 + fiber * 0.3) * tint;
      let b = lerp(27, 50, grain * 0.7 + fiber * 0.3) * tint;

      // Subtle dark swamp algae edge tint
      if (localV < 0.14 || localV > 0.86) {
        r *= 0.82;
        g *= 0.9;
        b *= 0.78;
      }
      if (inGap) {
        r = 12;
        g = 11;
        b = 10;
      }

      const idx = (y * size + x) * 4;
      data[idx] = clampByte(r);
      data[idx + 1] = clampByte(g);
      data[idx + 2] = clampByte(b);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Rusted nail heads along plank cross-joints
  for (let p = 0; p < plankCount; p += 1) {
    const cy = (p + 0.5) * (size / plankCount);
    for (const nx of [22, 128, 234]) {
      for (const dy of [-14, 14]) {
        ctx.fillStyle = "rgba(18, 15, 13, 0.88)";
        ctx.beginPath();
        ctx.arc(nx + (rng() - 0.5) * 3, cy + dy, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  tex.update(true);
  return configureTexture(tex, { uScale: 1, vScale: 2, anisotropy: 1 });
}

interface SkyBiomePalette {
  readonly zenith: readonly [number, number, number];
  readonly mid: readonly [number, number, number];
  readonly horizon: readonly [number, number, number];
  readonly cloudLift: readonly [number, number, number];
  readonly wispGlow: readonly [number, number, number];
  readonly mistAdd: readonly [number, number, number];
  readonly lowerMist: readonly [number, number, number];
  readonly nadir: readonly [number, number, number];
  readonly orbU: number;
  readonly orbV: number;
  readonly orbRadius: number;
  readonly orbCoreRadius: number;
  readonly orbGlow: readonly [number, number, number];
  readonly orbStrength: number;
  readonly cloudShadeStrength: number;
  readonly cloudSeedOffset: number;
}

const BIOME_SKY_PALETTES: Readonly<
  Record<Exclude<SkyDomeBiomeId, "sludge-valley">, SkyBiomePalette>
> = {
  "hub-sunset": {
    // Rich multi-band indigo-zenith to golden-orange Outpost Sunset (#22203E -> #B05030 -> #F29452 -> #FCE4B4)
    // Babylon CreateSphere u = 0.75 points directly +Z (North over Outpost Gate)
    zenith: [34, 32, 62],
    mid: [176, 80, 48],
    horizon: [242, 148, 82],
    cloudLift: [254, 218, 158],
    wispGlow: [255, 206, 138],
    mistAdd: [28, 20, 10],
    lowerMist: [138, 78, 56],
    nadir: [26, 20, 34],
    orbU: 0.73,
    orbV: 0.42,
    orbRadius: 0.42,
    orbCoreRadius: 0.09,
    orbGlow: [255, 228, 170],
    orbStrength: 0.78,
    cloudShadeStrength: 0.28,
    cloudSeedOffset: 1301,
  },
  "church-daylight": {
    // Rich misty Pacific Northwest emerald-teal valley daylight sky (ref-church-road-daylight.jpg!)
    zenith: [66, 110, 104],
    mid: [96, 142, 132],
    horizon: [148, 178, 162],
    cloudLift: [216, 232, 222],
    wispGlow: [248, 240, 210],
    mistAdd: [14, 28, 24],
    lowerMist: [108, 148, 134],
    nadir: [42, 68, 60],
    orbU: 0.72,
    orbV: 0.27,
    orbRadius: 0.42,
    orbCoreRadius: 0.08,
    orbGlow: [255, 244, 204],
    orbStrength: 0.62,
    cloudShadeStrength: 0.2,
    cloudSeedOffset: 2609,
  },
  "motel-sunrise": {
    // Iconic ref-hud-motel-ping.jpg golden-amber-to-teal mist gradient (#FFF4C4 -> #F0C478 -> #7C9A96 -> #164860)
    // CRITICAL: orbU = 0.75 aligns with Babylon CreateSphere +Z (North, dead-center above Motel approach road!)
    zenith: [14, 52, 78],
    mid: [22, 72, 96],
    horizon: [44, 108, 126],
    cloudLift: [124, 154, 150],
    wispGlow: [240, 196, 120],
    mistAdd: [18, 28, 30],
    lowerMist: [24, 72, 96],
    nadir: [10, 26, 42],
    orbU: 0.75,
    orbV: 0.435,
    orbRadius: 0.48,
    orbCoreRadius: 0.095,
    orbGlow: [248, 222, 126],
    orbStrength: 0.96,
    cloudShadeStrength: 0.24,
    cloudSeedOffset: 3917,
  },
  "cataclysm-crimson": {
    // Turbulent apocalyptic charcoal-obsidian & magma-crimson storm vortex (never flat red!)
    zenith: [36, 9, 14],
    mid: [112, 22, 22],
    horizon: [196, 52, 34],
    cloudLift: [242, 92, 46],
    wispGlow: [255, 136, 62],
    mistAdd: [28, 12, 8],
    lowerMist: [128, 28, 24],
    nadir: [26, 8, 10],
    orbU: 0.52,
    orbV: 0.39,
    orbRadius: 0.36,
    orbCoreRadius: 0.072,
    orbGlow: [255, 122, 54],
    orbStrength: 0.54,
    cloudShadeStrength: 0.34,
    cloudSeedOffset: 5227,
  },
};

/**
 * Generates a 512x256 spherical sky-dome texture for any of the 5 biomes.
 * CRITICAL: Uploads with `tex.update(false)` because Babylon `CreateSphere` uses
 * `uv.v = 0` at `+Y` zenith and `uv.v = 1` at `-Y` nadir.
 */
export function generateBiomeSkyDomeTexture(
  scene: Scene,
  biome: SkyDomeBiomeId = "sludge-valley",
): DynamicTexture {
  const width = 512;
  const height = 256;

  if (biome === "sludge-valley") {
    const fbmClouds = createFbmSampler(8, 4, 24103);
    const fbmWisps = createFbmSampler(16, 3, 25117);
    const fbmStorm = createFbmSampler(4, 3, 25771);

    const tex = new DynamicTexture("toxic-tex-sky-dome", { width, height }, scene, true);
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, width, height);
    const data = img.data;

    // Babylon CreateSphere uses useOpenGLOrientationForUV = false (uv.v = 0 at +Y zenith,
    // uv.v = 0.5 at horizon equator, uv.v = 1 at -Y nadir). Uploading with tex.update(false)
    // maps canvas y = 0 directly to zenith (+Y) and canvas y = height to nadir (-Y).
    for (let y = 0; y < height; y += 1) {
      const v = y / height;
      for (let x = 0; x < width; x += 1) {
        const u = x / width;

        let r: number;
        let g: number;
        let b: number;

        const horizR = 82;
        const horizG = 133;
        const horizB = 142;

        if (v <= 0.5) {
          // Smooth monotonic PNW overcast twilight sky matching ref-world-atmosphere.png:
          // Brooding zenith (#1C2B3E) -> slate-teal mid-sky (#345764) -> luminous misty horizon (#52858E)
          const skyT = v / 0.5;
          const zenithR = 28;
          const zenithG = 43;
          const zenithB = 62;

          const midR = 52;
          const midG = 87;
          const midB = 100;

          // Smooth cubic smoothstep + quadratic Bezier blend across zenith -> mid -> horizon
          const s = smoothstep(skyT);
          const w0 = (1 - s) * (1 - s);
          const w1 = 2 * (1 - s) * s;
          const w2 = s * s;
          r = zenithR * w0 + midR * w1 + horizR * w2;
          g = zenithG * w0 + midG * w1 + horizG * w2;
          b = zenithB * w0 + midB * w1 + horizB * w2;

          // Soft high-altitude storm cloud decks & feathered wisps across v = 0.04..0.50 (zero dark shelf)
          const cloudFadeIn = smoothstep(Math.max(0, Math.min(1, (v - 0.04) / 0.12)));
          const cloudFadeOut = smoothstep(Math.max(0, Math.min(1, (0.5 - v) / 0.14)));
          const cloudMask = cloudFadeIn * cloudFadeOut;
          const stormBank = fbmStorm(u * 2, skyT * 1.15);
          const cloud = fbmClouds(u * 2 + (stormBank - 0.5) * 0.12, skyT * 1.4);
          const wisp = fbmWisps(u * 3.5 + (stormBank - 0.5) * 0.18 + 0.25, skyT * 2.4);

          // Gentle atmospheric cloud shading relative to local sky tone (prevents dark horizontal band)
          if (cloud < 0.52) {
            const shade = smoothstep((0.52 - cloud) / 0.52) * cloudMask * 0.14;
            r = lerp(r, r * 0.76, shade);
            g = lerp(g, g * 0.8, shade);
            b = lerp(b, b * 0.84, shade);
          }

          // Luminous pale silvery-teal storm cloud rifts (#8CB8C2)
          const moonAzimuth = Math.cos((u - 0.62) * Math.PI * 2) * 0.5 + 0.5;
          if (cloud > 0.5) {
            const silver =
              smoothstep((cloud - 0.5) / 0.5) * cloudMask * (0.45 + 0.55 * moonAzimuth);
            r = lerp(r, 134, silver * 0.34);
            g = lerp(g, 178, silver * 0.36);
            b = lerp(b, 188, silver * 0.38);
          }

          // Soft high-altitude storm cloud wisps feathered smoothly across upper sky (v = 0.04..0.48)
          const highWispMask =
            smoothstep(Math.max(0, Math.min(1, (v - 0.04) / 0.09))) *
            smoothstep(Math.max(0, Math.min(1, (0.48 - v) / 0.16)));
          if (wisp > 0.52) {
            const wispGlow = smoothstep((wisp - 0.52) / 0.48) * highWispMask;
            r = lerp(r, 146, wispGlow * 0.22);
            g = lerp(g, 188, wispGlow * 0.24);
            b = lerp(b, 198, wispGlow * 0.26);
          }

          // Subtle misty texture variation
          r += (wisp - 0.5) * 7 * cloudMask;
          g += (wisp - 0.5) * 9 * cloudMask;
          b += (wisp - 0.5) * 10 * cloudMask;

          // Luminous Pacific Northwest teal-slate horizon mist glow smoothly merging into v = 0.50
          const mistBand = Math.exp(-Math.pow((v - 0.5) / 0.115, 2));
          r += mistBand * 16;
          g += mistBand * 26;
          b += mistBand * 25;

          // Soft overcast lunar glow diffusing through upper storm cloud deck
          const du = Math.min(Math.abs(u - 0.62), 1 - Math.abs(u - 0.62));
          const dv = v - 0.28;
          const moonDist = Math.hypot(du * 2.0, dv * 1.9);
          if (moonDist < 0.3) {
            const glow = Math.pow(1 - moonDist / 0.3, 2.2) * 0.28;
            r = lerp(r, 172, glow);
            g = lerp(g, 212, glow);
            b = lerp(b, 222, glow);
          }
        } else {
          // Below horizon (v = 0.50..1.00): seamless C1 handoff from exact equator mist glow
          // -> matching horizon mist (#4C7F89) -> deep twilight ground haze (#1D2C3A) with zero hard cutoff
          const mistT = smoothstep(Math.min(1, (v - 0.5) / 0.14));
          const groundT = smoothstep(Math.max(0, (v - 0.56) / 0.44));
          const mistR = lerp(horizR + 16, 76, mistT);
          const mistG = lerp(horizG + 26, 127, mistT);
          const mistB = lerp(horizB + 25, 137, mistT);
          r = lerp(mistR, 29, groundT);
          g = lerp(mistG, 44, groundT);
          b = lerp(mistB, 58, groundT);
        }

        const idx = (y * width + x) * 4;
        data[idx] = clampByte(r);
        data[idx + 1] = clampByte(g);
        data[idx + 2] = clampByte(b);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // invertY = false aligns canvas y = 0 with Babylon CreateSphere's uv.v = 0 (+Y zenith)
    tex.update(false);
    return configureTexture(tex, {
      uScale: 1,
      vScale: 1,
      wrapU: Texture.WRAP_ADDRESSMODE,
      wrapV: Texture.CLAMP_ADDRESSMODE,
      anisotropy: 1,
    });
  }

  const pal = BIOME_SKY_PALETTES[biome];
  const fbmClouds = createFbmSampler(8, 4, 24103 + pal.cloudSeedOffset);
  const fbmWisps = createFbmSampler(16, 3, 25117 + pal.cloudSeedOffset);
  const fbmStorm = createFbmSampler(4, 3, 25771 + pal.cloudSeedOffset);

  const tex = new DynamicTexture(`toxic-tex-sky-dome-${biome}`, { width, height }, scene, true);
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, width, height);
  const data = img.data;

  const [zenR, zenG, zenB] = pal.zenith;
  const [midR, midG, midB] = pal.mid;
  const [horR, horG, horB] = pal.horizon;
  const [liftR, liftG, liftB] = pal.cloudLift;
  const [wispR, wispG, wispB] = pal.wispGlow;
  const [mistAddR, mistAddG, mistAddB] = pal.mistAdd;
  const [lowR, lowG, lowB] = pal.lowerMist;
  const [nadR, nadG, nadB] = pal.nadir;
  const [orbR, orbG, orbB] = pal.orbGlow;

  for (let y = 0; y < height; y += 1) {
    const v = y / height;
    for (let x = 0; x < width; x += 1) {
      const u = x / width;

      let r: number;
      let g: number;
      let b: number;

      if (v <= 0.5) {
        const skyT = v / 0.5;
        const s = smoothstep(skyT);
        const w0 = (1 - s) * (1 - s);
        const w1 = 2 * (1 - s) * s;
        const w2 = s * s;
        r = zenR * w0 + midR * w1 + horR * w2;
        g = zenG * w0 + midG * w1 + horG * w2;
        b = zenB * w0 + midB * w1 + horB * w2;

        const cloudFadeIn = smoothstep(Math.max(0, Math.min(1, (v - 0.04) / 0.12)));
        const cloudFadeOut = smoothstep(Math.max(0, Math.min(1, (0.5 - v) / 0.14)));
        const cloudMask = cloudFadeIn * cloudFadeOut;
        const stormBank = fbmStorm(u * 2, skyT * 1.15);
        // Horizontally stratified cloud bands for hub-sunset & turbulent vortex banks for cataclysm
        const cloudVScale =
          biome === "hub-sunset" ? 2.6 : biome === "cataclysm-crimson" ? 1.85 : 1.45;
        const cloudUScale = biome === "hub-sunset" ? 1.6 : 2.0;
        const cloud = fbmClouds(u * cloudUScale + (stormBank - 0.5) * 0.14, skyT * cloudVScale);
        const wisp = fbmWisps(u * 3.5 + (stormBank - 0.5) * 0.2 + 0.25, skyT * 2.5);

        if (cloud < 0.52) {
          const shade = smoothstep((0.52 - cloud) / 0.52) * cloudMask * pal.cloudShadeStrength;
          const darkFactor =
            biome === "cataclysm-crimson" ? 0.52 : biome === "motel-sunrise" ? 0.62 : 0.72;
          r = lerp(r, r * darkFactor, shade);
          g = lerp(g, g * (darkFactor + 0.03), shade);
          b = lerp(b, b * (darkFactor + 0.06), shade);
        }

        const orbAzimuth = Math.cos((u - pal.orbU) * Math.PI * 2) * 0.5 + 0.5;
        if (cloud > 0.48) {
          const lift = smoothstep((cloud - 0.48) / 0.52) * cloudMask * (0.42 + 0.58 * orbAzimuth);
          const liftWeight =
            biome === "hub-sunset" ? 0.48 : biome === "cataclysm-crimson" ? 0.46 : 0.4;
          r = lerp(r, liftR, lift * liftWeight);
          g = lerp(g, liftG, lift * liftWeight);
          b = lerp(b, liftB, lift * liftWeight);
        }

        const highWispMask =
          smoothstep(Math.max(0, Math.min(1, (v - 0.04) / 0.09))) *
          smoothstep(Math.max(0, Math.min(1, (0.48 - v) / 0.15)));
        if (wisp > 0.52) {
          const wg = smoothstep((wisp - 0.52) / 0.48) * highWispMask * (0.45 + 0.55 * orbAzimuth);
          r = lerp(r, wispR, wg * 0.3);
          g = lerp(g, wispG, wg * 0.3);
          b = lerp(b, wispB, wg * 0.3);
        }

        // Biome-signature atmospheric sky features (pixel-synthesized, zero hard polygon cutoffs)
        if (biome === "hub-sunset") {
          // Stratified backlit golden-amber cloud ribbons across mid-lower sunset sky
          const bandWave = Math.sin(skyT * Math.PI * 7.5 + stormBank * 3.8) * 0.5 + 0.5;
          const bandMask =
            smoothstep(Math.max(0, Math.min(1, (v - 0.18) / 0.12))) *
            smoothstep(Math.max(0, Math.min(1, (0.49 - v) / 0.1)));
          const strata = Math.pow(bandWave, 2.2) * bandMask * (0.35 + 0.65 * orbAzimuth);
          r = lerp(r, 254, strata * 0.28);
          g = lerp(g, 198, strata * 0.26);
          b = lerp(b, 134, strata * 0.22);
        } else if (biome === "church-daylight") {
          // Soft sunlit olive-sage PNW mountain ridge haze along the horizon (v = 0.44..0.50)
          const ridgeHeight =
            0.472 -
            0.022 * Math.sin(u * Math.PI * 6 + 0.5) -
            0.012 * Math.cos(u * Math.PI * 14 - 0.9) -
            0.006 * Math.sin(u * Math.PI * 26);
          if (v > ridgeHeight) {
            const ridgeT = smoothstep(Math.min(1, (v - ridgeHeight) / 0.018));
            r = lerp(r, 134, ridgeT * 0.4);
            g = lerp(g, 158, ridgeT * 0.4);
            b = lerp(b, 146, ridgeT * 0.4);
          }
        } else if (biome === "motel-sunrise") {
          // Exact ref-hud-motel-ping.jpg 4-stop +Z sunrise flood (#164860 -> #7C9A96 -> #F0C478 -> #FFF4C4)
          const cosAz = Math.max(0, Math.cos((u - pal.orbU) * Math.PI * 2));
          const sunAzimWide = Math.pow(cosAz, 1.45);
          const sunAzimMid = Math.pow(cosAz, 2.8);
          const sunAzimCore = Math.pow(cosAz, 5.5);

          // Mid-horizon misty sage-teal band (#7C9A96) lifting out of deep teal sky (#164860)
          const sageBand = Math.exp(-Math.pow((v - 0.42) / 0.135, 2)) * sunAzimWide;
          r = lerp(r, 124, sageBand * 0.72);
          g = lerp(g, 154, sageBand * 0.72);
          b = lerp(b, 150, sageBand * 0.68);

          // Wide warm golden-amber horizon flood (#F0C478) behind the Motel treeline
          const amberFlood = Math.exp(-Math.pow((v - 0.46) / 0.105, 2)) * sunAzimMid;
          r = lerp(r, 240, amberFlood * 0.86);
          g = lerp(g, 196, amberFlood * 0.82);
          b = lerp(b, 120, amberFlood * 0.72);

          // Incandescent pale-gold sunrise wash (#FFF4C4) right above the +Z approach road horizon
          const paleGoldWash = Math.exp(-Math.pow((v - 0.45) / 0.068, 2)) * sunAzimCore;
          r = lerp(r, 255, paleGoldWash * 0.88);
          g = lerp(g, 244, paleGoldWash * 0.86);
          b = lerp(b, 196, paleGoldWash * 0.82);
        } else {
          // cataclysm-crimson: subtle glowing magma cloud-fissures & distant forked sky-lightning veins in upper storm rifts
          const fissure = 1 - Math.abs(wisp * 2 - 1);
          if (fissure > 0.92 && cloud < 0.46 && highWispMask > 0.2) {
            const bolt = smoothstep((fissure - 0.92) / 0.08) * highWispMask;
            r = lerp(r, 255, bolt * 0.72);
            g = lerp(g, 168, bolt * 0.58);
            b = lerp(b, 92, bolt * 0.42);
          }
        }

        r += (wisp - 0.5) * 7 * cloudMask;
        g += (wisp - 0.5) * 8 * cloudMask;
        b += (wisp - 0.5) * 8 * cloudMask;

        const mistBand = Math.exp(-Math.pow((v - 0.5) / 0.115, 2));
        r += mistBand * mistAddR;
        g += mistBand * mistAddG;
        b += mistBand * mistAddB;

        const du = Math.min(Math.abs(u - pal.orbU), 1 - Math.abs(u - pal.orbU));
        const dv = v - pal.orbV;
        const orbDist = Math.hypot(du * 2.0, dv * 1.9);
        if (orbDist < pal.orbRadius) {
          const corona = Math.pow(1 - orbDist / pal.orbRadius, 2.0) * pal.orbStrength;
          r = lerp(r, orbR, corona);
          g = lerp(g, orbG, corona);
          b = lerp(b, orbB, corona);
        }
        if (orbDist < pal.orbCoreRadius) {
          const core =
            smoothstep(1 - orbDist / pal.orbCoreRadius) * Math.min(0.98, pal.orbStrength + 0.24);
          const coreR = biome === "motel-sunrise" ? 255 : Math.min(255, orbR + 18);
          const coreG = biome === "motel-sunrise" ? 248 : Math.min(255, orbG + 18);
          const coreB = biome === "motel-sunrise" ? 216 : Math.min(255, orbB + 20);
          r = lerp(r, coreR, core);
          g = lerp(g, coreG, core);
          b = lerp(b, coreB, core);
        }
      } else {
        const mistT = smoothstep(Math.min(1, (v - 0.5) / 0.14));
        const groundT = smoothstep(Math.max(0, (v - 0.56) / 0.44));
        let eqR = horR + mistAddR;
        let eqG = horG + mistAddG;
        let eqB = horB + mistAddB;
        if (biome === "motel-sunrise") {
          const cosAz = Math.max(0, Math.cos((u - pal.orbU) * Math.PI * 2));
          const amberEq = Math.pow(cosAz, 2.8) * 0.72;
          eqR = lerp(eqR, 240, amberEq);
          eqG = lerp(eqG, 196, amberEq);
          eqB = lerp(eqB, 120, amberEq * 0.85);
        }
        const mistR = lerp(eqR, lowR, mistT);
        const mistG = lerp(eqG, lowG, mistT);
        const mistB = lerp(eqB, lowB, mistT);
        r = lerp(mistR, nadR, groundT);
        g = lerp(mistG, nadG, groundT);
        b = lerp(mistB, nadB, groundT);
      }

      const idx = (y * width + x) * 4;
      data[idx] = clampByte(r);
      data[idx + 1] = clampByte(g);
      data[idx + 2] = clampByte(b);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // CRITICAL: invertY = false aligns canvas y = 0 with Babylon CreateSphere's uv.v = 0 (+Y zenith)
  tex.update(false);
  return configureTexture(tex, {
    uScale: 1,
    vScale: 1,
    wrapU: Texture.WRAP_ADDRESSMODE,
    wrapV: Texture.CLAMP_ADDRESSMODE,
    anisotropy: 1,
  });
}

/**
 * Generates the retro glowing cyan (#19C8FF) & red-orange (#FF4E2A) roadside Neon MOTEL sign texture.
 */
export function generateNeonMotelSignTexture(scene: Scene): DynamicTexture {
  const width = 512;
  const height = 256;
  const rng = createRng(33109);
  const tex = new DynamicTexture("toxic-tex-neon-motel-sign", { width, height }, scene, true);
  const ctx = tex.getContext();

  // Weathered rusted dark steel motel signboard cabinet
  const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
  bgGrad.addColorStop(0, "#101822");
  bgGrad.addColorStop(0.55, "#16202A");
  bgGrad.addColorStop(1, "#0B1016");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Grime & weathered rust streaks across dark metal face
  for (let i = 0; i < 64; i += 1) {
    const sx = rng() * width;
    const sy = rng() * height;
    const sw = 4 + rng() * 18;
    const sh = 6 + rng() * 28;
    ctx.fillStyle = rng() > 0.5 ? "rgba(76, 36, 20, 0.24)" : "rgba(8, 12, 18, 0.32)";
    ctx.fillRect(sx, sy, sw, sh);
  }

  // Soft radial cyan & red-orange neon tube back-wash onto cabinet sheet metal
  const cyanHalo = ctx.createRadialGradient(
    width * 0.5,
    height * 0.42,
    16,
    width * 0.5,
    height * 0.42,
    220,
  );
  cyanHalo.addColorStop(0, "rgba(25, 200, 255, 0.44)");
  cyanHalo.addColorStop(0.55, "rgba(25, 200, 255, 0.14)");
  cyanHalo.addColorStop(1, "rgba(25, 200, 255, 0)");
  ctx.fillStyle = cyanHalo;
  ctx.fillRect(0, 0, width, height);

  const orangeHalo = ctx.createRadialGradient(
    width * 0.5,
    height * 0.78,
    8,
    width * 0.5,
    height * 0.78,
    155,
  );
  orangeHalo.addColorStop(0, "rgba(255, 78, 42, 0.5)");
  orangeHalo.addColorStop(0.55, "rgba(255, 78, 42, 0.16)");
  orangeHalo.addColorStop(1, "rgba(255, 78, 42, 0)");
  ctx.fillStyle = orangeHalo;
  ctx.fillRect(0, 0, width, height);

  // Outer glowing cyan neon frame tubes
  ctx.strokeStyle = "rgba(25, 200, 255, 0.45)";
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.rect(14, 14, width - 28, height - 28);
  ctx.stroke();

  ctx.strokeStyle = "#19C8FF";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.rect(14, 14, width - 28, height - 28);
  ctx.stroke();

  ctx.strokeStyle = "#CCF4FF";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.rect(14, 14, width - 28, height - 28);
  ctx.stroke();

  // Horizontal red-orange divider bar above VACANCY strip
  ctx.fillStyle = "rgba(255, 78, 42, 0.42)";
  ctx.fillRect(34, 160, width - 68, 10);
  ctx.fillStyle = "#FF4E2A";
  ctx.fillRect(38, 163, width - 76, 4);

  // Corner starburst / neon indicator nodes
  for (const [nx, ny] of [
    [42, 42],
    [width - 42, 42],
    [42, height - 42],
    [width - 42, height - 42],
  ] as const) {
    ctx.fillStyle = "#FF4E2A";
    ctx.beginPath();
    ctx.arc(nx, ny, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#FFD6C4";
    ctx.beginPath();
    ctx.arc(nx, ny, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Bold glowing neon MOTEL & VACANCY typography
  const rawCtx = ctx as unknown as {
    font?: string;
    textAlign?: string;
    textBaseline?: string;
    fillText?: (text: string, x: number, y: number, maxWidth?: number) => void;
  };
  if (typeof rawCtx.fillText === "function") {
    rawCtx.textAlign = "center";
    rawCtx.textBaseline = "middle";

    // Cyan outer bloom + electric core for "MOTEL"
    rawCtx.font = '900 108px Impact, "Arial Black", sans-serif';
    ctx.fillStyle = "rgba(25, 200, 255, 0.45)";
    rawCtx.fillText("MOTEL", width * 0.5 - 3, height * 0.41, width - 72);
    rawCtx.fillText("MOTEL", width * 0.5 + 3, height * 0.41, width - 72);
    ctx.fillStyle = "#19C8FF";
    rawCtx.fillText("MOTEL", width * 0.5, height * 0.41, width - 72);
    rawCtx.font = '900 102px Impact, "Arial Black", sans-serif';
    ctx.fillStyle = "#E0FAFF";
    rawCtx.fillText("MOTEL", width * 0.5, height * 0.41, width - 76);

    // Red-orange glowing neon "VACANCY" sub-bar
    rawCtx.font = '900 44px Impact, "Arial Black", sans-serif';
    ctx.fillStyle = "rgba(255, 78, 42, 0.48)";
    rawCtx.fillText("VACANCY", width * 0.5 + 2, height * 0.8, width - 96);
    ctx.fillStyle = "#FF4E2A";
    rawCtx.fillText("VACANCY", width * 0.5, height * 0.8, width - 96);
    rawCtx.font = '900 41px Impact, "Arial Black", sans-serif';
    ctx.fillStyle = "#FFD8C8";
    rawCtx.fillText("VACANCY", width * 0.5, height * 0.8, width - 100);
  }

  tex.update(true);
  return configureTexture(tex, {
    uScale: 1,
    vScale: 1,
    wrapU: Texture.CLAMP_ADDRESSMODE,
    wrapV: Texture.CLAMP_ADDRESSMODE,
    anisotropy: 1,
  });
}

/**
 * Generates weathered poured-concrete Containment Dam A-11 stencil facade texture for OP 02.
 */
export function generateDamStencilTexture(scene: Scene): DynamicTexture {
  const width = 512;
  const height = 256;
  const fbm = createFbmSampler(8, 3, 34211);
  const rng = createRng(34259);
  const tex = new DynamicTexture("toxic-tex-dam-a11-stencil", { width, height }, scene, true);
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, width, height);
  const data = img.data;

  for (let y = 0; y < height; y += 1) {
    const v = y / height;
    const baseDamp = v > 0.72 ? smoothstep((v - 0.72) / 0.28) : 0;
    for (let x = 0; x < width; x += 1) {
      const u = x / width;
      const n = fbm(u * 2, v);
      let r = lerp(128, 158, n);
      let g = lerp(138, 168, n);
      let b = lerp(132, 160, n);
      // Damp olive-moss & spillway mineral darkening near base
      r = lerp(r, 82, baseDamp * 0.48);
      g = lerp(g, 94, baseDamp * 0.44);
      b = lerp(b, 84, baseDamp * 0.48);
      const idx = (y * width + x) * 4;
      data[idx] = clampByte(r);
      data[idx + 1] = clampByte(g);
      data[idx + 2] = clampByte(b);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Horizontal concrete pour seams & vertical monolith buttress expansion joints
  ctx.fillStyle = "rgba(38, 44, 48, 0.45)";
  for (const py of [48, 108, 168, 224]) {
    ctx.fillRect(0, py, width, 3);
  }
  for (const px of [84, 170, 342, 428]) {
    ctx.fillRect(px, 0, 4, height);
  }

  // Vertical spillway rain streaks
  for (let i = 0; i < 36; i += 1) {
    const sx = rng() * width;
    const len = 60 + rng() * 170;
    const grad = ctx.createLinearGradient(sx, 0, sx, len);
    grad.addColorStop(0, "rgba(42, 48, 52, 0.34)");
    grad.addColorStop(1, "rgba(42, 48, 52, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(sx, 0, 2 + rng() * 5, len);
  }

  // Industrial safety stripe band above stencil
  ctx.fillStyle = "rgba(42, 48, 52, 0.62)";
  ctx.fillRect(148, 42, width - 296, 8);
  ctx.fillStyle = "rgba(212, 164, 44, 0.58)";
  ctx.fillRect(148, 52, width - 296, 6);

  // Stenciled "A-11" & "CONTAINMENT DAM" typography
  const rawCtx = ctx as unknown as {
    font?: string;
    textAlign?: string;
    textBaseline?: string;
    fillText?: (text: string, x: number, y: number, maxWidth?: number) => void;
  };
  if (typeof rawCtx.fillText === "function") {
    rawCtx.textAlign = "center";
    rawCtx.textBaseline = "middle";
    rawCtx.font = '900 104px Impact, "Arial Black", sans-serif';
    ctx.fillStyle = "rgba(36, 44, 48, 0.78)";
    rawCtx.fillText("A-11", width * 0.5, height * 0.52, width - 160);
    rawCtx.font = '700 24px "Courier New", monospace';
    ctx.fillStyle = "rgba(40, 48, 52, 0.72)";
    rawCtx.fillText("CONTAINMENT DAM", width * 0.5, height * 0.81, width - 140);
  }

  tex.update(true);
  return configureTexture(tex, {
    uScale: 1,
    vScale: 1,
    wrapU: Texture.CLAMP_ADDRESSMODE,
    wrapV: Texture.CLAMP_ADDRESSMODE,
    anisotropy: 1,
  });
}

/**
 * Generates weathered PNW mountain asphalt highway texture with cracked aggregate, tar seams,
 * rain puddle patches, mossy gravel shoulders & double-yellow centerline stripes for OP 02.
 */
export function generateHighwayAsphaltTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const fbm = createFbmSampler(8, 4, 35317);
  const fbmGrit = createFbmSampler(16, 2, 36341);
  const fbmCrack = createFbmSampler(8, 3, 37363);
  const fbmPuddle = createFbmSampler(4, 3, 38377);
  const rng = createRng(39409);
  const tex = new DynamicTexture(
    "toxic-tex-highway-asphalt",
    { width: size, height: size },
    scene,
    true,
  );
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const n = fbm(u, v);
      const grit = fbmGrit(u, v);
      const crackField = fbmCrack(u * 1.4, v * 1.4);
      const puddleField = fbmPuddle(u + 0.19, v + 0.37);

      // Sun-bleached weathered charcoal-slate PNW mountain asphalt base
      let r = lerp(52, 78, n);
      let g = lerp(56, 82, n);
      let b = lerp(58, 84, n);

      // Darker twin tire-wear wheel ruts around u = 0.27 and u = 0.73
      const dLaneL = Math.abs(u - 0.27);
      const dLaneR = Math.abs(u - 0.73);
      const laneWear = Math.max(0, 1 - dLaneL / 0.14) + Math.max(0, 1 - dLaneR / 0.14);
      r -= laneWear * 12;
      g -= laneWear * 12;
      b -= laneWear * 10;

      // Damp rainwater puddle patches reflecting overcast mint-teal sky
      if (puddleField < 0.36 && u > 0.13 && u < 0.87) {
        const wet = smoothstep((0.36 - puddleField) / 0.36);
        r = lerp(r, 34, wet * 0.54);
        g = lerp(g, 46, wet * 0.48);
        b = lerp(b, 50, wet * 0.44);
      }

      // Meandering black tar crack-seals across aged mountain asphalt
      const crackRidge = 1 - Math.abs(crackField * 2 - 1);
      if (crackRidge > 0.91 && u > 0.12 && u < 0.88) {
        const crackAmt = smoothstep((crackRidge - 0.91) / 0.09);
        r = lerp(r, 18, crackAmt * 0.78);
        g = lerp(g, 20, crackAmt * 0.78);
        b = lerp(b, 22, crackAmt * 0.76);
      }

      // Lush green-gold mossy road shoulders blending smoothly into damp weathered asphalt (ref-church-road-daylight.jpg!)
      const shoulderNoise = (n - 0.5) * 0.065 + (puddleField - 0.5) * 0.04;
      const edgeDist = Math.min(u, 1 - u) + shoulderNoise;
      if (edgeDist < 0.21) {
        const sh = smoothstep(1 - Math.max(0, edgeDist) / 0.21);
        const goldMix = smoothstep(Math.max(0, Math.min(1, (grit - 0.25) / 0.6)));
        const mossR = lerp(52, 92, goldMix);
        const mossG = lerp(82, 114, goldMix);
        const mossB = lerp(38, 48, goldMix);
        r = lerp(r, mossR, sh * 0.84);
        g = lerp(g, mossG, sh * 0.84);
        b = lerp(b, mossB, sh * 0.82);
      }

      // Subtle damp mossy algae streaks creeping across mid-asphalt near shoulders
      if (puddleField > 0.58 && u > 0.16 && u < 0.84) {
        const shoulderProx =
          1 - Math.min(1, Math.abs(u - 0.5) < 0.12 ? 1 : (0.38 - Math.min(u, 1 - u)) / 0.22);
        const algae = smoothstep((puddleField - 0.58) / 0.42) * (1 - shoulderProx) * 0.46;
        r = lerp(r, 64, algae);
        g = lerp(g, 92, algae);
        b = lerp(b, 50, algae);
      }

      // Weathered chipped white outer shoulder edge lines (u ~ 0.12 & 0.88)
      const edgeLine = Math.abs(u - 0.12) < 0.013 || Math.abs(u - 0.88) < 0.013;
      if (edgeLine && grit > 0.28) {
        const wear = 0.62 + grit * 0.38;
        r = lerp(r, 204, wear * 0.74);
        g = lerp(g, 208, wear * 0.74);
        b = lerp(b, 202, wear * 0.74);
      }

      // Signature double-yellow PNW mountain highway centerline (u ~ 0.478 & 0.522)
      const doubleYellow = Math.abs(u - 0.478) < 0.014 || Math.abs(u - 0.522) < 0.014;
      if (doubleYellow && grit > 0.18) {
        const paint = 0.72 + grit * 0.28;
        r = lerp(r, 224, paint * 0.86);
        g = lerp(g, 182, paint * 0.86);
        b = lerp(b, 42, paint * 0.86);
      }

      const grain = (grit - 0.5) * 24;
      const idx = (y * size + x) * 4;
      data[idx] = clampByte(r + grain);
      data[idx + 1] = clampByte(g + grain);
      data[idx + 2] = clampByte(b + grain * 0.95);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Subtle scattered leaf/pine needle debris along road shoulders
  for (let i = 0; i < 42; i += 1) {
    const leftSide = i % 2 === 0;
    const sx = leftSide ? rng() * size * 0.17 : size * (0.83 + rng() * 0.17);
    const sy = rng() * size;
    ctx.fillStyle = rng() > 0.5 ? "rgba(74, 88, 42, 0.52)" : "rgba(62, 50, 34, 0.48)";
    ctx.fillRect(sx, sy, 2 + rng() * 4, 1.5 + rng() * 3);
  }

  tex.update(true);
  return configureTexture(tex, { uScale: 1, vScale: 8, anisotropy: 4 });
}

/**
 * Generates matte weathered mossy-slate granite cliff albedo + tangent-space normal map
 * for OP 02 Daylight Church canyon escarpments (zero glossy dark-blue plastic look).
 */
export function generateMossySlateCliffPair(scene: Scene): {
  readonly diffuse: DynamicTexture;
  readonly bump: DynamicTexture;
} {
  const size = 256;
  const fbmMacro = createFbmSampler(4, 4, 41117);
  const fbmFacet = createFbmSampler(8, 4, 41227);
  const fbmCracks = createFbmSampler(16, 3, 41341);
  const fbmMoss = createFbmSampler(8, 3, 41453);
  const heights = new Float32Array(size * size);

  const diffuse = new DynamicTexture(
    "op2-tex-mossy-cliff-diff",
    { width: size, height: size },
    scene,
    true,
  );
  const ctx = diffuse.getContext();
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const macro = fbmMacro(u, v);
      const warpU = u + (macro - 0.5) * 0.14;
      const warpV = v + (fbmMacro(u + 0.31, v + 0.57) - 0.5) * 0.14;
      const facet = fbmFacet(warpU, warpV);
      const crack = fbmCracks(warpU, warpV);
      const moss = fbmMoss(u + 0.22, v + 0.41);

      // Sunlit weathered Pacific Northwest slate-granite stone (#484E49 -> #848B80)
      const rockTone = macro * 0.42 + facet * 0.42 + crack * 0.16;
      let r = lerp(64, 128, rockTone);
      let g = lerp(69, 133, rockTone);
      let b = lerp(64, 122, rockTone);

      // Sharp jagged strata crevices & rocky fracture ledges
      const ridge = 1 - Math.abs(crack * 2 - 1);
      let crevice = 0;
      if (crack < 0.35) {
        crevice = Math.max(crevice, smoothstep((0.35 - crack) / 0.35));
      }
      if (ridge > 0.82) {
        crevice = Math.max(crevice, smoothstep((ridge - 0.82) / 0.18) * 0.85);
      }
      if (crevice > 0) {
        r *= 1 - crevice * 0.56;
        g *= 1 - crevice * 0.54;
        b *= 1 - crevice * 0.52;
      }

      // Rich olive-moss & pale sage lichen clinging to upper rock shelves
      let mossLift = 0;
      if (moss > 0.5 && macro > 0.38) {
        const mt = smoothstep((moss - 0.5) / 0.5);
        r = lerp(r, 58, mt * 0.64);
        g = lerp(g, 82, mt * 0.68);
        b = lerp(b, 44, mt * 0.62);
        mossLift = mt * 0.12;
      }

      const idx = (y * size + x) * 4;
      data[idx] = clampByte(r);
      data[idx + 1] = clampByte(g);
      data[idx + 2] = clampByte(b);
      data[idx + 3] = 255;

      heights[y * size + x] = rockTone * 0.68 - crevice * 0.42 + mossLift;
    }
  }

  ctx.putImageData(img, 0, 0);
  diffuse.update(true);
  configureTexture(diffuse, { uScale: 2, vScale: 2, anisotropy: 1 });
  const bump = buildNormalTexture(scene, "op2-tex-mossy-cliff-bump", size, heights, 5.4, 2, 2, 1);
  return { diffuse, bump };
}

/**
 * Generates weathered 1970s roadside highway billboard texture for OP 03 Neon Motel
 * (peeling faded poster paint, rusted metal backing, rain streaks & worn graphics, ref-hud-motel-ping.jpg).
 */
export function generateRoadsideBillboardTexture(scene: Scene): DynamicTexture {
  const width = 512;
  const height = 256;
  const fbm = createFbmSampler(8, 3, 40507);
  const rng = createRng(40529);
  const tex = new DynamicTexture("toxic-tex-motel-billboard", { width, height }, scene, true);
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, width, height);
  const data = img.data;

  for (let y = 0; y < height; y += 1) {
    const v = y / height;
    for (let x = 0; x < width; x += 1) {
      const u = x / width;
      const n = fbm(u * 2, v);
      // Faded bleached 1970s parchment/teal-grey poster surface
      let r = lerp(116, 154, n) * (1 - v * 0.18);
      let g = lerp(124, 158, n) * (1 - v * 0.15);
      let b = lerp(118, 150, n) * (1 - v * 0.12);

      // Peeling torn corners & lower rust-steel backing bleed-through
      const cornerTear =
        (u < 0.18 && v < 0.28 && n < 0.48) ||
        (u > 0.78 && v > 0.62 && n < 0.52) ||
        (v > 0.84 && n < 0.46);
      if (cornerTear) {
        r = lerp(54, 82, n);
        g = lerp(38, 52, n);
        b = lerp(32, 42, n);
      }

      const idx = (y * width + x) * 4;
      data[idx] = clampByte(r);
      data[idx + 1] = clampByte(g);
      data[idx + 2] = clampByte(b);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Vintage dark-teal mountain & pine silhouette horizon banner across lower third
  ctx.fillStyle = "rgba(24, 52, 62, 0.76)";
  ctx.beginPath();
  ctx.moveTo(16, height - 16);
  ctx.lineTo(16, 168);
  ctx.lineTo(96, 140);
  ctx.lineTo(182, 162);
  ctx.lineTo(278, 132);
  ctx.lineTo(372, 158);
  ctx.lineTo(448, 138);
  ctx.lineTo(width - 16, 164);
  ctx.lineTo(width - 16, height - 16);
  ctx.closePath();
  ctx.fill();

  // Faded weathered terracotta-red vintage accent stripe
  ctx.fillStyle = "rgba(156, 56, 38, 0.68)";
  ctx.fillRect(22, 174, width - 44, 14);

  // Distressed billboard typography
  const rawCtx = ctx as unknown as {
    font?: string;
    textAlign?: string;
    textBaseline?: string;
    fillText?: (text: string, x: number, y: number, maxWidth?: number) => void;
  };
  if (typeof rawCtx.fillText === "function") {
    rawCtx.textAlign = "center";
    rawCtx.textBaseline = "middle";
    rawCtx.font = '900 56px Impact, "Arial Black", sans-serif';
    ctx.fillStyle = "rgba(26, 38, 46, 0.86)";
    rawCtx.fillText("PINECREST MOTEL", width * 0.5, 82, width - 64);

    rawCtx.font = '700 28px "Courier New", monospace';
    ctx.fillStyle = "rgba(44, 52, 56, 0.82)";
    rawCtx.fillText("VACANCY  •  NEXT EXIT", width * 0.5, 132, width - 80);

    rawCtx.font = '700 22px Impact, "Arial Black", sans-serif';
    ctx.fillStyle = "rgba(224, 212, 184, 0.72)";
    rawCtx.fillText("SLUDGE VALLEY HWY 11", width * 0.5, 214, width - 90);
  }

  // Vertical rain-grime streaks, graffiti scrawls & rust blotches matching ref-hud-motel-ping.jpg
  for (let i = 0; i < 38; i += 1) {
    const sx = 16 + rng() * (width - 32);
    const len = 48 + rng() * 175;
    const isRust = rng() > 0.65;
    const grad = ctx.createLinearGradient(sx, 0, sx, len);
    grad.addColorStop(0, isRust ? "rgba(88, 44, 24, 0.44)" : "rgba(20, 26, 30, 0.42)");
    grad.addColorStop(1, "rgba(20, 26, 30, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(sx, 0, 2 + rng() * 5, len);
  }

  // Weathered dark spray-paint scrawl lines across lower half
  ctx.strokeStyle = "rgba(18, 22, 26, 0.52)";
  ctx.lineWidth = 2.4;
  for (let g = 0; g < 6; g += 1) {
    let gx = 48 + rng() * (width - 140);
    let gy = 148 + rng() * 64;
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    for (let s = 0; s < 5; s += 1) {
      gx += 10 + rng() * 22;
      gy += (rng() - 0.5) * 24;
      ctx.lineTo(gx, gy);
    }
    ctx.stroke();
  }

  // Heavy riveted rusted steel billboard border frame
  ctx.strokeStyle = "rgba(28, 32, 36, 0.92)";
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.rect(7, 7, width - 14, height - 14);
  ctx.stroke();

  tex.update(true);
  return configureTexture(tex, {
    uScale: 1,
    vScale: 1,
    wrapU: Texture.CLAMP_ADDRESSMODE,
    wrapV: Texture.CLAMP_ADDRESSMODE,
    anisotropy: 4,
  });
}

function generateHelipadTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const fbm = createFbmSampler(8, 4, 27319);
  const rng = createRng(27361);

  const tex = new DynamicTexture("toxic-tex-helipad", { width: size, height: size }, scene, true);
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;

  const half = size * 0.5;
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const n = fbm(u, v);
      const dist = Math.hypot(x - half, y - half) / half;
      const edgeMud = dist > 0.78 ? smoothstep((dist - 0.78) / 0.22) : 0;

      let r = lerp(56, 86, n);
      let g = lerp(63, 93, n);
      let b = lerp(70, 102, n);

      // Mud encroaching onto concrete helipad rim
      r = lerp(r, 26, edgeMud * 0.7);
      g = lerp(g, 24, edgeMud * 0.68);
      b = lerp(b, 21, edgeMud * 0.65);

      const idx = (y * size + x) * 4;
      data[idx] = clampByte(r);
      data[idx + 1] = clampByte(g);
      data[idx + 2] = clampByte(b);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Radial concrete expansion seams
  ctx.strokeStyle = "rgba(22, 26, 30, 0.55)";
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 8; i += 1) {
    const ang = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(half, half);
    ctx.lineTo(half + Math.cos(ang) * half, half + Math.sin(ang) * half);
    ctx.stroke();
  }

  // Weathered painted yellow outer helipad safety ring (dashed)
  ctx.strokeStyle = "rgba(218, 166, 44, 0.88)";
  ctx.lineWidth = 7;
  ctx.setLineDash([14, 8]);
  ctx.beginPath();
  ctx.arc(half, half, half * 0.76, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Inner solid weathered yellow ring
  ctx.strokeStyle = "rgba(214, 162, 42, 0.85)";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(half, half, half * 0.56, 0, Math.PI * 2);
  ctx.stroke();

  // Bold weathered stencil yellow "H"
  ctx.fillStyle = "rgba(224, 174, 48, 0.9)";
  const barW = 17;
  const barH = 98;
  ctx.fillRect(half - 42 - barW * 0.5, half - barH * 0.5, barW, barH);
  ctx.fillRect(half + 42 - barW * 0.5, half - barH * 0.5, barW, barH);
  ctx.fillRect(half - 42, half - barW * 0.5, 84, barW);

  // Scuff wear, scorch marks & mud splatters across painted markings so it looks lived-in
  for (let i = 0; i < 120; i += 1) {
    const ang = rng() * Math.PI * 2;
    const rad = rng() * half * 0.88;
    const px = half + Math.cos(ang) * rad;
    const py = half + Math.sin(ang) * rad;
    const rw = 2.5 + rng() * 9;
    const rh = 1.5 + rng() * 5;
    ctx.fillStyle = rng() > 0.45 ? "rgba(42, 46, 52, 0.45)" : "rgba(30, 26, 22, 0.36)";
    ctx.fillRect(px - rw * 0.5, py - rh * 0.5, rw, rh);
  }

  tex.update(true);
  return configureTexture(tex, {
    uScale: 1,
    vScale: 1,
    wrapU: Texture.CLAMP_ADDRESSMODE,
    wrapV: Texture.CLAMP_ADDRESSMODE,
    anisotropy: 1,
  });
}

function generateMarshReedTexture(scene: Scene): DynamicTexture {
  const width = 128;
  const height = 256;
  const rng = createRng(28411);

  const tex = new DynamicTexture("toxic-tex-marsh-reed", { width, height }, scene, true);
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, width, height);

  // Draw dense organic Pacific Northwest swamp reeds & golden-olive sedge blades (Ref 08!)
  const bladeCount = 19;
  for (let i = 0; i < bladeCount; i += 1) {
    const baseX = 16 + (i / (bladeCount - 1)) * (width - 32) + (rng() - 0.5) * 10;
    const lean = (rng() - 0.5) * 44;
    const tipY = 18 + rng() * 98;
    const baseW = 4.2 + rng() * 3.8;

    const grad = ctx.createLinearGradient(baseX, height, baseX + lean, tipY);
    const deadStraw = rng() > 0.58;
    if (deadStraw) {
      grad.addColorStop(0, "#1E2218");
      grad.addColorStop(0.55, "#4E4D32");
      grad.addColorStop(1, "#7B7249");
    } else {
      grad.addColorStop(0, "#182419");
      grad.addColorStop(0.55, "#364A2E");
      grad.addColorStop(1, "#5C6D41");
    }

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(baseX - baseW * 0.5, height);
    ctx.quadraticCurveTo(
      baseX + lean * 0.35 - baseW * 0.25,
      (height + tipY) * 0.5,
      baseX + lean,
      tipY,
    );
    ctx.quadraticCurveTo(
      baseX + lean * 0.35 + baseW * 0.35,
      (height + tipY) * 0.5,
      baseX + baseW * 0.5,
      height,
    );
    ctx.closePath();
    ctx.fill();
  }

  // 3 signature brown marsh cattails standing tall above the sedge blades
  const cattailX = [34, 66, 94];
  for (let i = 0; i < cattailX.length; i += 1) {
    const bx = (cattailX[i] ?? 64) + (rng() - 0.5) * 8;
    const lean = (rng() - 0.5) * 18;
    const topY = 24 + rng() * 34;

    ctx.strokeStyle = "#3E4B2E";
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(bx, height);
    ctx.quadraticCurveTo(bx + lean * 0.4, (height + topY) * 0.5, bx + lean, topY);
    ctx.stroke();

    // Brown velvety cattail cylinder head
    const headX = bx + lean * 0.88;
    const headY = topY + 22;
    const rot = lean * 0.008;
    ctx.save();
    ctx.translate(headX, headY);
    ctx.rotate(rot);
    ctx.scale(5.2, 18);
    ctx.fillStyle = "#3A2316";
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(headX - 1.2, headY - 2);
    ctx.rotate(rot);
    ctx.scale(2.2, 13);
    ctx.fillStyle = "#523523";
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  tex.update(true);
  return configureTexture(tex, {
    uScale: 1,
    vScale: 1,
    wrapU: Texture.CLAMP_ADDRESSMODE,
    wrapV: Texture.CLAMP_ADDRESSMODE,
    hasAlpha: true,
    anisotropy: 1,
  });
}

function generateScrubGrassTexture(scene: Scene): DynamicTexture {
  const width = 128;
  const height = 128;
  const rng = createRng(29501);

  const tex = new DynamicTexture("toxic-tex-scrub-grass", { width, height }, scene, true);
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, width, height);

  for (let i = 0; i < 22; i += 1) {
    const bx = 22 + rng() * (width - 44);
    const spread = (bx - width * 0.5) * 0.85 + (rng() - 0.5) * 30;
    const tipY = 14 + rng() * 54;
    const w = 3.6 + rng() * 3.4;

    const grad = ctx.createLinearGradient(bx, height, bx + spread, tipY);
    if (rng() > 0.45) {
      grad.addColorStop(0, "#1F1D15");
      grad.addColorStop(0.55, "#4A432C");
      grad.addColorStop(1, "#6C603E");
    } else {
      grad.addColorStop(0, "#1A2118");
      grad.addColorStop(0.55, "#344129");
      grad.addColorStop(1, "#4E5B3A");
    }

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(bx - w * 0.5, height);
    ctx.quadraticCurveTo(bx + spread * 0.45, (height + tipY) * 0.55, bx + spread, tipY);
    ctx.quadraticCurveTo(
      bx + spread * 0.35 + w * 0.4,
      (height + tipY) * 0.55,
      bx + w * 0.5,
      height,
    );
    ctx.closePath();
    ctx.fill();
  }

  tex.update(true);
  return configureTexture(tex, {
    uScale: 1,
    vScale: 1,
    wrapU: Texture.CLAMP_ADDRESSMODE,
    wrapV: Texture.CLAMP_ADDRESSMODE,
    hasAlpha: true,
    anisotropy: 1,
  });
}

function createEmptyWorldTexturePack(): ToxicWorldTexturePack {
  return {
    enabled: false,
    terrainDiffuse: null,
    terrainBump: null,
    roadDiffuse: null,
    roadBump: null,
    mudSludgeDiffuse: null,
    mudSludgeBump: null,
    mudBankDiffuse: null,
    concreteDiffuse: null,
    concreteBump: null,
    wallDiffuse: null,
    buildingDiffuse: null,
    barrierDiffuse: null,
    gateDiffuse: null,
    gateHazardDiffuse: null,
    cliffDiffuse: null,
    cliffBump: null,
    woodDiffuse: null,
    skyDiffuse: null,
    helipadDiffuse: null,
    reedDiffuse: null,
    scrubDiffuse: null,
    dispose: () => {},
  };
}

function defaultYieldFrame(): Promise<void> {
  return new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        resolve();
      });
    } else {
      setTimeout(resolve, 0);
    }
  });
}

/**
 * Generates a seamless 128x128 tangent-space normal map of subtle wind & raindrop ripples
 * for physical PBR wet mud puddles (`roughness = 0.14`, dark obsidian `#0E161C` tint).
 */
export function generatePuddleRippleNormalTexture(scene: Scene): DynamicTexture {
  const size = 128;
  const fbmWave = createFbmSampler(6, 3, 21107);
  const heights = new Float32Array(size * size);

  const ringCenters: readonly [number, number, number][] = [
    [0.24, 0.32, 18],
    [0.68, 0.22, 22],
    [0.52, 0.74, 16],
    [0.82, 0.68, 20],
  ];

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      let h = fbmWave(u * 1.5, v * 1.5) * 0.65;
      // Subtle wind micro-waves
      h += Math.sin(u * Math.PI * 8 + v * Math.PI * 4) * 0.08;
      // Subtle raindrop concentric capillary rings (toroidally wrapped)
      for (let i = 0; i < ringCenters.length; i += 1) {
        const ring = ringCenters[i];
        if (!ring) continue;
        let dx = Math.abs(u - ring[0]);
        let dy = Math.abs(v - ring[1]);
        if (dx > 0.5) dx = 1 - dx;
        if (dy > 0.5) dy = 1 - dy;
        const dist = Math.hypot(dx, dy);
        if (dist < 0.22) {
          const env = 1 - dist / 0.22;
          h += Math.sin(dist * Math.PI * ring[2]) * env * env * 0.14;
        }
      }
      heights[y * size + x] = h;
    }
  }

  return buildNormalTexture(scene, "toxic-tex-puddle-ripple-bump", size, heights, 1.9, 3, 3, 2);
}

export function createToxicWorldTextures(
  scene: Scene,
  options?: ToxicWorldTextureOptions,
): ToxicWorldTexturePack {
  if (!canCreateProceduralTexture(scene)) {
    return createEmptyWorldTexturePack();
  }

  const includeHeavyBumps = options?.skipHeavyBumps !== true;
  const owned: Texture[] = [];
  const track = <T extends Texture>(tex: T): T => {
    owned.push(tex);
    return tex;
  };
  const trackOpt = <T extends Texture>(tex: T | null): T | null => {
    if (tex) {
      owned.push(tex);
    }
    return tex;
  };

  const terrain = loadTerrainPbrPair(scene, includeHeavyBumps);
  const road = loadRoadPbrPair(scene);
  const mudSludge = generateMudSludgePair(scene);
  const concrete = loadConcretePbrPair(scene);
  const cliffDiffuse = generateCliffTexture(scene);

  const pack: ToxicWorldTexturePack = {
    enabled: true,
    terrainDiffuse: track(terrain.diffuse),
    terrainBump: trackOpt(terrain.bump),
    roadDiffuse: track(road.diffuse),
    roadBump: track(road.bump),
    mudSludgeDiffuse: track(mudSludge.diffuse),
    mudSludgeBump: track(mudSludge.bump),
    mudBankDiffuse: track(loadMudBankTexture(scene)),
    concreteDiffuse: track(concrete.diffuse),
    concreteBump: track(concrete.bump),
    wallDiffuse: track(generateWallTexture(scene)),
    buildingDiffuse: track(generateBuildingTexture(scene)),
    barrierDiffuse: track(generateBarrierTexture(scene)),
    gateDiffuse: track(generateGateArmorTexture(scene)),
    gateHazardDiffuse: track(generateGateHazardTexture(scene)),
    cliffDiffuse: track(cliffDiffuse),
    cliffBump: null,
    woodDiffuse: track(generateWoodTexture(scene)),
    skyDiffuse: track(generateBiomeSkyDomeTexture(scene, "sludge-valley")),
    helipadDiffuse: track(generateHelipadTexture(scene)),
    reedDiffuse: track(generateMarshReedTexture(scene)),
    scrubDiffuse: track(generateScrubGrassTexture(scene)),
    dispose: () => {
      for (const tex of owned) {
        tex.dispose();
      }
      owned.length = 0;
    },
  };

  return pack;
}

export async function createToxicWorldTexturesProgressive(
  scene: Scene,
  options?: ProgressiveWorldTexturesOptions,
): Promise<ToxicWorldTexturePack> {
  const isCancelled = (): boolean => (options?.isCancelled?.() ?? false) || scene.isDisposed;
  if (!canCreateProceduralTexture(scene) || isCancelled()) {
    return createEmptyWorldTexturePack();
  }

  const includeHeavyBumps = options?.skipHeavyBumps !== true;
  const yieldFrame = options?.yieldFrame ?? defaultYieldFrame;
  const onProgress = options?.onProgress;

  const owned: Texture[] = [];
  const track = <T extends Texture>(tex: T): T => {
    owned.push(tex);
    return tex;
  };
  const trackOpt = <T extends Texture>(tex: T | null): T | null => {
    if (tex) {
      owned.push(tex);
    }
    return tex;
  };
  const abort = (): ToxicWorldTexturePack => {
    for (const tex of owned) {
      tex.dispose();
    }
    owned.length = 0;
    return createEmptyWorldTexturePack();
  };

  let terrainDiffuse: Texture | null = null;
  let terrainBump: Texture | null = null;
  let roadDiffuse: Texture | null = null;
  let roadBump: Texture | null = null;
  let mudSludgeDiffuse: DynamicTexture | null = null;
  let mudSludgeBump: DynamicTexture | null = null;
  let mudBankDiffuse: Texture | null = null;
  let concreteDiffuse: Texture | null = null;
  let concreteBump: Texture | null = null;
  let wallDiffuse: DynamicTexture | null = null;
  let buildingDiffuse: DynamicTexture | null = null;
  let barrierDiffuse: DynamicTexture | null = null;
  let gateDiffuse: DynamicTexture | null = null;
  let gateHazardDiffuse: DynamicTexture | null = null;
  let cliffDiffuse: DynamicTexture | null = null;
  const cliffBump: DynamicTexture | null = null;
  let woodDiffuse: DynamicTexture | null = null;
  let skyDiffuse: DynamicTexture | null = null;
  let helipadDiffuse: DynamicTexture | null = null;
  let reedDiffuse: DynamicTexture | null = null;
  let scrubDiffuse: DynamicTexture | null = null;

  const chunks: readonly { readonly detail: string; readonly run: () => void }[] = [
    {
      detail: "Valley soil & terrain",
      run: () => {
        const pair = loadTerrainPbrPair(scene, includeHeavyBumps);
        terrainDiffuse = track(pair.diffuse);
        terrainBump = trackOpt(pair.bump);
      },
    },
    {
      detail: "Cracked PNW highway asphalt",
      run: () => {
        const pair = loadRoadPbrPair(scene);
        roadDiffuse = track(pair.diffuse);
        roadBump = track(pair.bump);
      },
    },
    {
      detail: "Toxic swamp sludge",
      run: () => {
        const pair = generateMudSludgePair(scene);
        mudSludgeDiffuse = track(pair.diffuse);
        mudSludgeBump = track(pair.bump);
      },
    },
    {
      detail: "Basalt perimeter cliffs",
      run: () => {
        cliffDiffuse = track(generateCliffTexture(scene));
      },
    },
    {
      detail: "Mud banks & concrete pads",
      run: () => {
        mudBankDiffuse = track(loadMudBankTexture(scene));
        const pair = loadConcretePbrPair(scene);
        concreteDiffuse = track(pair.diffuse);
        concreteBump = track(pair.bump);
      },
    },
    {
      detail: "Outpost walls & steel siding",
      run: () => {
        wallDiffuse = track(generateWallTexture(scene));
        buildingDiffuse = track(generateBuildingTexture(scene));
      },
    },
    {
      detail: "Checkpoint barriers & blast gate",
      run: () => {
        barrierDiffuse = track(generateBarrierTexture(scene));
        gateDiffuse = track(generateGateArmorTexture(scene));
      },
    },
    {
      detail: "Hazard chevrons & pier timber",
      run: () => {
        gateHazardDiffuse = track(generateGateHazardTexture(scene));
        woodDiffuse = track(generateWoodTexture(scene));
      },
    },
    {
      detail: "Stormy twilight sky dome",
      run: () => {
        skyDiffuse = track(generateBiomeSkyDomeTexture(scene, "sludge-valley"));
      },
    },
    {
      detail: "Helipad & marsh foliage",
      run: () => {
        helipadDiffuse = track(generateHelipadTexture(scene));
        reedDiffuse = track(generateMarshReedTexture(scene));
        scrubDiffuse = track(generateScrubGrassTexture(scene));
      },
    },
  ];

  onProgress?.(0, "Preparing world textures...");

  for (let i = 0; i < chunks.length; i += 1) {
    if (isCancelled()) {
      return abort();
    }
    const chunk = chunks[i];
    if (!chunk) continue;
    chunk.run();
    onProgress?.((i + 1) / chunks.length, chunk.detail);
    if (i < chunks.length - 1) {
      await yieldFrame();
      if (isCancelled()) {
        return abort();
      }
    }
  }

  return {
    enabled: true,
    terrainDiffuse,
    terrainBump,
    roadDiffuse,
    roadBump,
    mudSludgeDiffuse,
    mudSludgeBump,
    mudBankDiffuse,
    concreteDiffuse,
    concreteBump,
    wallDiffuse,
    buildingDiffuse,
    barrierDiffuse,
    gateDiffuse,
    gateHazardDiffuse,
    cliffDiffuse,
    cliffBump,
    woodDiffuse,
    skyDiffuse,
    helipadDiffuse,
    reedDiffuse,
    scrubDiffuse,
    dispose: () => {
      for (const tex of owned) {
        tex.dispose();
      }
      owned.length = 0;
    },
  };
}

/**
 * Generates a high-contrast 4×4 animated fire flipbook sprite sheet (`512×512`, 16 cells of `128×128`)
 * with incandescent yellow-white cores, saturated fiery orange tongues, crisp curling charred soot
 * fringes, and scattered hot spark flecks (replaces soft radial alpha blobs).
 */
export function generateFireFlipbook4x4Texture(scene: Scene): DynamicTexture {
  const sheetSize = 512;
  const cells = 4;
  const cellSize = sheetSize / cells;
  const invCell = 1 / cellSize;

  const fbmMain = createFbmSampler(4, 3, 21107);
  const fbmWarp = createFbmSampler(3, 2, 21139);
  const fbmFine = createFbmSampler(8, 2, 21163);
  const sparkRng = createRng(21211);

  const tex = new DynamicTexture(
    "toxic-tex-vfx-fire-flipbook-4x4",
    { width: sheetSize, height: sheetSize },
    scene,
    true,
  );
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, sheetSize, sheetSize);
  const data = img.data;

  // Deterministic spark specks per frame orbiting flame tongues
  const frameSparks: {
    readonly x: number;
    readonly y: number;
    readonly r: number;
    readonly bright: number;
  }[][] = [];
  for (let f = 0; f < 16; f += 1) {
    const sparks: {
      readonly x: number;
      readonly y: number;
      readonly r: number;
      readonly bright: number;
    }[] = [];
    for (let s = 0; s < 6; s += 1) {
      const ang = (s / 6) * Math.PI * 2 + f * 0.24 + (sparkRng() - 0.5) * 0.6;
      const rad = 0.48 + sparkRng() * 0.36;
      sparks.push({
        x: Math.cos(ang) * rad,
        y: Math.sin(ang) * rad - 0.08 - (f / 16) * 0.12,
        r: 0.024 + sparkRng() * 0.022,
        bright: 0.78 + sparkRng() * 0.22,
      });
    }
    frameSparks.push(sparks);
  }

  for (let row = 0; row < cells; row += 1) {
    for (let col = 0; col < cells; col += 1) {
      const frame = row * cells + col;
      const phase = frame / 16;
      const scrollY = phase * 1.45;
      const scrollX = Math.sin(phase * Math.PI * 2) * 0.16;
      const cellX0 = col * cellSize;
      const cellY0 = row * cellSize;
      const sparks = frameSparks[frame] ?? [];

      for (let ly = 0; ly < cellSize; ly += 1) {
        const v = (ly + 0.5) * invCell;
        // ny: -1 at top (flame tips), +1 at bottom (hot flame root)
        const ny = v * 2 - 1;
        const py = cellY0 + ly;
        for (let lx = 0; lx < cellSize; lx += 1) {
          const u = (lx + 0.5) * invCell;
          const nx = u * 2 - 1;
          const px = cellX0 + lx;
          const idx = (py * sheetSize + px) * 4;

          // Tapered upward flame-lick coordinate domain
          const tipTaper = 1 + Math.max(0, -ny) * 0.42;
          const r = Math.hypot(nx * tipTaper, ny * 0.92 + 0.08);
          const edgeClip = Math.max(Math.abs(nx), Math.abs(ny));
          if (edgeClip >= 0.94) {
            data[idx] = 0;
            data[idx + 1] = 0;
            data[idx + 2] = 0;
            data[idx + 3] = 0;
            continue;
          }

          const su = u * 1.45 + scrollX;
          const sv = v * 1.55 + scrollY;
          const warp = (fbmWarp(su * 0.9, sv * 0.9) - 0.5) * 0.34;
          const nMain = fbmMain(su + warp, sv - warp * 0.6);
          const nFine = fbmFine(su * 1.6 - warp * 0.5, sv * 1.6 + phase * 0.8);

          // High-contrast turbulent flame silhouette with licking upward tongues
          const tongueBias = (0.5 - v) * 0.18 + (nMain - 0.48) * 0.68 + (nFine - 0.5) * 0.28;
          const field = 0.82 - r + tongueBias;
          const borderGuard = smoothstep(Math.max(0, Math.min(1, (0.94 - edgeClip) / 0.1)));

          // Check orbiting crisp incandescent spark flecks
          let sparkGlow = 0;
          for (let s = 0; s < sparks.length; s += 1) {
            const sp = sparks[s];
            if (!sp) continue;
            const sd = Math.hypot(nx - sp.x, ny - sp.y);
            if (sd < sp.r * 1.6) {
              const sg =
                smoothstep(Math.max(0, Math.min(1, (sp.r * 1.6 - sd) / (sp.r * 1.1)))) * sp.bright;
              if (sg > sparkGlow) sparkGlow = sg;
            }
          }

          // Razor-crisp eroded alpha edge (0.14 band -> ZERO soft blurry circular glow!)
          const flameAlpha =
            smoothstep(Math.max(0, Math.min(1, (field - 0.06) / 0.16))) * borderGuard;
          const alpha = Math.max(flameAlpha, sparkGlow * borderGuard);
          if (alpha <= 0.01) {
            data[idx] = 0;
            data[idx + 1] = 0;
            data[idx + 2] = 0;
            data[idx + 3] = 0;
            continue;
          }

          // High-contrast heat ramp: crisp charred soot edge -> crimson -> blazing orange -> incandescent yellow-white core
          const heat = Math.max(
            0,
            Math.min(1, (field - 0.08) * 1.55 + (nFine - 0.48) * 0.34 + (v - 0.45) * 0.22),
          );
          let red: number;
          let green: number;
          let blue: number;
          if (sparkGlow > flameAlpha * 0.85) {
            red = 255;
            green = lerp(205, 252, sparkGlow);
            blue = lerp(90, 215, sparkGlow);
          } else if (heat < 0.16) {
            // Crisp dark-charred charcoal/crimson soot curling rim
            const k = heat / 0.16;
            red = lerp(24, 118, k);
            green = lerp(14, 24, k);
            blue = lerp(14, 10, k);
          } else if (heat < 0.42) {
            // Deep fiery ember crimson -> blazing orange
            const k = (heat - 0.16) / 0.26;
            red = lerp(118, 250, k);
            green = lerp(24, 104, k);
            blue = lerp(10, 14, k);
          } else if (heat < 0.72) {
            // Blazing orange -> molten gold
            const k = (heat - 0.42) / 0.3;
            red = 255;
            green = lerp(104, 218, k);
            blue = lerp(14, 68, k);
          } else {
            // Incandescent white-yellow plasma core
            const k = (heat - 0.72) / 0.28;
            red = 255;
            green = lerp(218, 253, k);
            blue = lerp(68, 224, k);
          }

          data[idx] = clampByte(red);
          data[idx + 1] = clampByte(green);
          data[idx + 2] = clampByte(blue);
          data[idx + 3] = clampByte(alpha * 255);
        }
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.hasAlpha = true;
  tex.anisotropicFilteringLevel = 2;
  tex.update(true);
  return tex;
}

/**
 * Generates a high-contrast 4×4 animated dark-smoke flipbook sprite sheet (`512×512`, 16 cells of `128×128`)
 * with curling dark-charcoal cauliflower soot billows and crisp eroded silhouette edges.
 */
export function generateSmokeFlipbook4x4Texture(scene: Scene): DynamicTexture {
  const sheetSize = 512;
  const cells = 4;
  const cellSize = sheetSize / cells;
  const invCell = 1 / cellSize;

  const fbmBillow = createFbmSampler(4, 3, 22109);
  const fbmWarp = createFbmSampler(3, 2, 22147);
  const fbmCurl = createFbmSampler(7, 2, 22189);

  const tex = new DynamicTexture(
    "toxic-tex-vfx-smoke-flipbook-4x4",
    { width: sheetSize, height: sheetSize },
    scene,
    true,
  );
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, sheetSize, sheetSize);
  const data = img.data;

  for (let row = 0; row < cells; row += 1) {
    for (let col = 0; col < cells; col += 1) {
      const frame = row * cells + col;
      const phase = frame / 16;
      const swirlAng = phase * Math.PI * 0.55;
      const cosS = Math.cos(swirlAng);
      const sinS = Math.sin(swirlAng);
      const cellX0 = col * cellSize;
      const cellY0 = row * cellSize;

      for (let ly = 0; ly < cellSize; ly += 1) {
        const v = (ly + 0.5) * invCell;
        const ny = v * 2 - 1;
        const py = cellY0 + ly;
        for (let lx = 0; lx < cellSize; lx += 1) {
          const u = (lx + 0.5) * invCell;
          const nx = u * 2 - 1;
          const px = cellX0 + lx;
          const idx = (py * sheetSize + px) * 4;

          const edgeClip = Math.max(Math.abs(nx), Math.abs(ny));
          if (edgeClip >= 0.94) {
            data[idx] = 0;
            data[idx + 1] = 0;
            data[idx + 2] = 0;
            data[idx + 3] = 0;
            continue;
          }

          const rx = nx * cosS - ny * sinS;
          const ry = nx * sinS + ny * cosS;
          const r = Math.hypot(nx, ny);
          const su = (rx * 0.5 + 0.5) * 1.4 + phase * 0.32;
          const sv = (ry * 0.5 + 0.5) * 1.4 + phase * 0.85;
          const warp = (fbmWarp(su * 0.95, sv * 0.95) - 0.5) * 0.3;
          const billow = fbmBillow(su + warp, sv - warp * 0.7);
          const curl = fbmCurl(su * 1.45 - warp * 0.6, sv * 1.45 + phase * 0.4);

          const ang = Math.atan2(ry, rx);
          const cauliflower =
            0.12 * Math.sin(ang * 4 + phase * 3.1) +
            0.08 * Math.cos(ang * 6 - phase * 2.4) +
            (billow - 0.48) * 0.58 +
            (curl - 0.5) * 0.24;
          const field = 0.84 - r + cauliflower;
          const borderGuard = smoothstep(Math.max(0, Math.min(1, (0.94 - edgeClip) / 0.12)));
          // Crisp billowing smoke edge (tight erosion band, dense soot core)
          const alpha = smoothstep(Math.max(0, Math.min(1, (field - 0.04) / 0.22))) * borderGuard;
          if (alpha <= 0.01) {
            data[idx] = 0;
            data[idx + 1] = 0;
            data[idx + 2] = 0;
            data[idx + 3] = 0;
            continue;
          }

          // Directional rim-lit billowing charcoal shading (dark soot creases vs warm ash upper-left folds)
          const foldShade = Math.max(
            0,
            Math.min(1, 0.22 + billow * 0.46 + (curl - 0.5) * 0.3 - ny * 0.16 - nx * 0.08),
          );
          const lum = lerp(16, 108, foldShade);
          data[idx] = clampByte(lum * 1.04);
          data[idx + 1] = clampByte(lum * 0.98);
          data[idx + 2] = clampByte(lum * 0.96);
          data[idx + 3] = clampByte(alpha * 0.96 * 255);
        }
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.hasAlpha = true;
  tex.anisotropicFilteringLevel = 2;
  tex.update(true);
  return tex;
}
