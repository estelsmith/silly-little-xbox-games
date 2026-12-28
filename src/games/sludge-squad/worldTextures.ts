import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { Scene } from "@babylonjs/core/scene";
import type { SkyDomeBiomeId } from "./types.ts";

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
  readonly terrainDiffuse: DynamicTexture | null;
  readonly terrainBump: DynamicTexture | null;
  readonly roadDiffuse: DynamicTexture | null;
  readonly roadBump: DynamicTexture | null;
  readonly mudSludgeDiffuse: DynamicTexture | null;
  readonly mudSludgeBump: DynamicTexture | null;
  readonly mudBankDiffuse: DynamicTexture | null;
  readonly concreteDiffuse: DynamicTexture | null;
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

function generateTerrainPair(
  scene: Scene,
  includeBump = true,
): {
  readonly diffuse: DynamicTexture;
  readonly bump: DynamicTexture | null;
} {
  const size = 256;
  const fbmSoil = createFbmSampler(8, 4, 1013);
  const fbmMoss = createFbmSampler(4, 3, 2029);
  const fbmGravel = createFbmSampler(16, 2, 3037);
  const heights = includeBump ? new Float32Array(size * size) : null;

  const diffuse = new DynamicTexture(
    "toxic-tex-terrain-diff",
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
      const soil = fbmSoil(u, v);
      const moss = fbmMoss(u + 0.17, v + 0.31);
      const gravel = fbmGravel(u, v);

      // Wet Pacific Northwest dark umber earth + slate-mud depressions + damp olive moss
      let r = lerp(24, 58, soil);
      let g = lerp(22, 49, soil);
      let b = lerp(19, 39, soil);

      // Damp dark mud hollows
      if (soil < 0.42) {
        const wet = smoothstep((0.42 - soil) / 0.42);
        r = lerp(r, 20, wet * 0.65);
        g = lerp(g, 25, wet * 0.55);
        b = lerp(b, 28, wet * 0.45);
      }

      // Mossy tufts in mid-high patches
      if (moss > 0.56) {
        const mt = smoothstep((moss - 0.56) / 0.44);
        r = lerp(r, 34, mt * 0.52);
        g = lerp(g, 52, mt * 0.62);
        b = lerp(b, 30, mt * 0.52);
      }

      // Scattered coarse gravel & wet grit
      const grit = (gravel - 0.5) * 26;
      r += grit;
      g += grit * 0.95;
      b += grit * 0.9;

      const idx = (y * size + x) * 4;
      data[idx] = clampByte(r);
      data[idx + 1] = clampByte(g);
      data[idx + 2] = clampByte(b);
      data[idx + 3] = 255;

      if (heights) {
        heights[y * size + x] = soil * 0.68 + gravel * 0.32;
      }
    }
  }

  ctx.putImageData(img, 0, 0);

  // Deterministic scattered pebbles & dead pine needles on earth
  const rng = createRng(4111);
  for (let i = 0; i < 190; i += 1) {
    const px = rng() * size;
    const py = rng() * size;
    const rad = 0.9 + rng() * 2.1;
    const shade = Math.round(42 + rng() * 34);
    ctx.fillStyle = `rgb(${String(shade)},${String(shade - 2)},${String(shade - 4)})`;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  diffuse.update(true);
  configureTexture(diffuse, { uScale: 28, vScale: 28, anisotropy: 4 });
  const bump = heights
    ? buildNormalTexture(scene, "toxic-tex-terrain-bump", size, heights, 4.2, 28, 28, 1)
    : null;
  return { diffuse, bump };
}

function generateRoadPair(scene: Scene): {
  readonly diffuse: DynamicTexture;
  readonly bump: DynamicTexture;
} {
  const size = 256;
  const fbm = createFbmSampler(8, 4, 5119);
  const fbmFine = createFbmSampler(16, 2, 6131);
  const heights = new Float32Array(size * size);

  const diffuse = new DynamicTexture(
    "toxic-tex-road-diff",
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
      const n = fbm(u, v);
      const fine = fbmFine(u, v);
      const wander = (fbm(0.15, v * 0.5) - 0.5) * 0.04;

      // Dual churned tire ruts at u ≈ 0.28 and 0.72
      const dLeft = Math.abs(u - (0.28 + wander));
      const dRight = Math.abs(u - (0.72 + wander));
      const rut =
        Math.max(0, 1 - dLeft / 0.13) * Math.max(0, 1 - dLeft / 0.13) +
        Math.max(0, 1 - dRight / 0.13) * Math.max(0, 1 - dRight / 0.13);
      const rutClamped = Math.min(1, rut);

      // Shoulder fade to darker mud on outer edges
      const edgeDist = Math.min(u, 1 - u);
      const shoulder = edgeDist < 0.12 ? smoothstep(1 - edgeDist / 0.12) : 0;

      // Base wet gravel-clay track
      let r = lerp(46, 70, n);
      let g = lerp(40, 59, n);
      let b = lerp(34, 48, n);

      // Tire ruts are deep wet dark slate-brown mud with subtle puddle sheen
      r = lerp(r, 22, rutClamped * 0.75);
      g = lerp(g, 25, rutClamped * 0.65);
      b = lerp(b, 27, rutClamped * 0.55);

      // Tire tread ribs inside ruts
      const tread = rutClamped * (0.5 + 0.5 * Math.sin(v * Math.PI * 52));
      r -= tread * 5;
      g -= tread * 5;
      b -= tread * 4;

      // Muddy shoulders
      r = lerp(r, 28, shoulder * 0.7);
      g = lerp(g, 25, shoulder * 0.7);
      b = lerp(b, 21, shoulder * 0.7);

      const grit = (fine - 0.5) * 24;
      const idx = (y * size + x) * 4;
      data[idx] = clampByte(r + grit);
      data[idx + 1] = clampByte(g + grit);
      data[idx + 2] = clampByte(b + grit * 0.9);
      data[idx + 3] = 255;

      // Height drops in tire ruts and rises slightly on rut ridges
      const ridge =
        Math.exp(-Math.pow((dLeft - 0.13) / 0.04, 2)) +
        Math.exp(-Math.pow((dRight - 0.13) / 0.04, 2));
      heights[y * size + x] =
        0.55 - rutClamped * 0.36 + ridge * 0.16 + n * 0.18 + fine * 0.12 - tread * 0.05;
    }
  }

  ctx.putImageData(img, 0, 0);
  diffuse.update(true);
  configureTexture(diffuse, { uScale: 1, vScale: 5, anisotropy: 4 });
  const bump = buildNormalTexture(scene, "toxic-tex-road-bump", size, heights, 5.2, 1, 5, 1);
  return { diffuse, bump };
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

function generateMudBankTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const fbm = createFbmSampler(8, 4, 11317);
  const fbmFine = createFbmSampler(16, 2, 12329);

  const tex = new DynamicTexture("toxic-tex-mud-bank", { width: size, height: size }, scene, true);
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const n = fbm(u, v);
      const f = fbmFine(u, v);
      const r = lerp(24, 52, n) + (f - 0.5) * 18;
      const g = lerp(21, 43, n) + (f - 0.5) * 16;
      const b = lerp(18, 34, n) + (f - 0.5) * 14;
      const idx = (y * size + x) * 4;
      data[idx] = clampByte(r);
      data[idx + 1] = clampByte(g);
      data[idx + 2] = clampByte(b);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  tex.update(true);
  return configureTexture(tex, { uScale: 6, vScale: 6, anisotropy: 1 });
}

function generateConcreteTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const fbm = createFbmSampler(8, 4, 13411);
  const rng = createRng(13457);

  const tex = new DynamicTexture("toxic-tex-concrete", { width: size, height: size }, scene, true);
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const n = fbm(u, v);
      const r = lerp(64, 96, n);
      const g = lerp(71, 103, n);
      const b = lerp(78, 111, n);
      const idx = (y * size + x) * 4;
      data[idx] = clampByte(r);
      data[idx + 1] = clampByte(g);
      data[idx + 2] = clampByte(b);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Slab expansion joints (2x2 concrete slabs per tile)
  ctx.strokeStyle = "rgba(22, 26, 30, 0.72)";
  ctx.lineWidth = 3;
  for (const p of [0, size * 0.5]) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Oil stains & damp grime pools
  for (let i = 0; i < 8; i += 1) {
    const ox = rng() * size;
    const oy = rng() * size;
    const rad = 12 + rng() * 24;
    const grad = ctx.createRadialGradient(ox, oy, 2, ox, oy, rad);
    grad.addColorStop(0, "rgba(18, 22, 24, 0.42)");
    grad.addColorStop(1, "rgba(18, 22, 24, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(ox, oy, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Hairline concrete cracks
  ctx.strokeStyle = "rgba(24, 28, 32, 0.55)";
  ctx.lineWidth = 1.2;
  for (let c = 0; c < 6; c += 1) {
    let cx = rng() * size;
    let cy = rng() * size;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < 5; s += 1) {
      cx += (rng() - 0.5) * 34;
      cy += (rng() - 0.5) * 34;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }

  tex.update(true);
  return configureTexture(tex, { uScale: 6, vScale: 5, anisotropy: 1 });
}

function generateWallTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const fbm = createFbmSampler(8, 3, 14519);
  const rng = createRng(14533);

  const tex = new DynamicTexture("toxic-tex-wall", { width: size, height: size }, scene, true);
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    // Bottom mud splash (y near bottom = size)
    const mudSplash = v > 0.72 ? smoothstep((v - 0.72) / 0.28) : 0;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const n = fbm(u, v);
      let r = lerp(62, 92, n);
      let g = lerp(70, 102, n);
      let b = lerp(80, 114, n);
      r = lerp(r, 34, mudSplash * 0.72);
      g = lerp(g, 30, mudSplash * 0.72);
      b = lerp(b, 25, mudSplash * 0.72);
      const idx = (y * size + x) * 4;
      data[idx] = clampByte(r);
      data[idx + 1] = clampByte(g);
      data[idx + 2] = clampByte(b);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Horizontal precast military concrete seams & chamfer bevels
  for (const py of [64, 128, 192]) {
    ctx.fillStyle = "rgba(18, 22, 28, 0.65)";
    ctx.fillRect(0, py - 2, size, 3);
    ctx.fillStyle = "rgba(130, 148, 165, 0.22)";
    ctx.fillRect(0, py + 1, size, 2);
  }
  // Vertical panel joints
  for (const px of [0, 128]) {
    ctx.fillStyle = "rgba(18, 22, 28, 0.62)";
    ctx.fillRect(px, 0, 3, size);
  }

  // Vertical rain & rust streaks draining from coping
  for (let i = 0; i < 28; i += 1) {
    const sx = rng() * size;
    const len = 36 + rng() * 140;
    const w = 1.5 + rng() * 4.5;
    const isRust = rng() > 0.55;
    const grad = ctx.createLinearGradient(sx, 0, sx, len);
    grad.addColorStop(0, isRust ? "rgba(86, 46, 26, 0.42)" : "rgba(24, 30, 36, 0.42)");
    grad.addColorStop(1, "rgba(24, 30, 36, 0)");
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
      // Corrugated vertical steel siding ribs
      const rib = Math.sin(u * Math.PI * 32) * 0.5 + 0.5;
      let r = lerp(46, 74, n) + (rib - 0.5) * 18;
      let g = lerp(55, 84, n) + (rib - 0.5) * 20;
      let b = lerp(64, 96, n) + (rib - 0.5) * 22;

      r = lerp(r, 34, grimeBottom * 0.65);
      g = lerp(g, 30, grimeBottom * 0.65);
      b = lerp(b, 26, grimeBottom * 0.65);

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
  const width = 256;
  const height = 64;
  const rng = createRng(18911);
  const tex = new DynamicTexture("toxic-tex-gate-hazard", { width, height }, scene, true);
  const ctx = tex.getContext();

  // Industrial hazard yellow base
  ctx.fillStyle = "#D99F24";
  ctx.fillRect(0, 0, width, height);

  // Diagonal black chevron stripes
  ctx.fillStyle = "#161A1E";
  const stride = 42;
  for (let x = -height; x < width + height; x += stride) {
    ctx.beginPath();
    ctx.moveTo(x, height);
    ctx.lineTo(x + stride * 0.48, height);
    ctx.lineTo(x + stride * 0.48 + height * 0.72, 0);
    ctx.lineTo(x + height * 0.72, 0);
    ctx.closePath();
    ctx.fill();
  }

  // Paint chipping, grime & scorch wear
  for (let i = 0; i < 140; i += 1) {
    const px = rng() * width;
    const py = rng() * height;
    const w = 2 + rng() * 7;
    const h = 1.5 + rng() * 4;
    ctx.fillStyle = rng() > 0.5 ? "rgba(32, 36, 42, 0.42)" : "rgba(74, 46, 22, 0.28)";
    ctx.fillRect(px, py, w, h);
  }

  // Dark steel border top/bottom
  ctx.fillStyle = "rgba(18, 22, 26, 0.9)";
  ctx.fillRect(0, 0, width, 4);
  ctx.fillRect(0, height - 4, width, 4);

  tex.update(true);
  return configureTexture(tex, { uScale: 3, vScale: 1, anisotropy: 1 });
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
    // Golden-peach Outpost Sunset (#3D3642 zenith -> #A46652 mid -> #E8925A horizon + #FCE4B4 sun band)
    zenith: [61, 54, 66],
    mid: [164, 102, 82],
    horizon: [232, 146, 90],
    cloudLift: [252, 228, 180],
    wispGlow: [250, 212, 162],
    mistAdd: [20, 16, 12],
    lowerMist: [132, 86, 68],
    nadir: [34, 24, 28],
    orbU: 0.56,
    orbV: 0.43,
    orbRadius: 0.36,
    orbCoreRadius: 0.085,
    orbGlow: [252, 228, 180],
    orbStrength: 0.56,
    cloudShadeStrength: 0.16,
    cloudSeedOffset: 1301,
  },
  "church-daylight": {
    // Crisp bright overcast PNW mountain daylight (#7FA3A8 zenith -> #9BBABA mid -> #B8D0CE horizon)
    zenith: [127, 163, 168],
    mid: [155, 186, 186],
    horizon: [184, 208, 206],
    cloudLift: [228, 238, 236],
    wispGlow: [238, 244, 242],
    mistAdd: [14, 16, 15],
    lowerMist: [146, 168, 166],
    nadir: [72, 88, 90],
    orbU: 0.44,
    orbV: 0.27,
    orbRadius: 0.32,
    orbCoreRadius: 0.06,
    orbGlow: [246, 250, 244],
    orbStrength: 0.34,
    cloudShadeStrength: 0.1,
    cloudSeedOffset: 2609,
  },
  "motel-sunrise": {
    // Bioluminescent cerulean blue sunrise (#0D344E zenith -> #146894 horizon + #F8DE7E sunrise sun)
    zenith: [13, 52, 78],
    mid: [17, 78, 115],
    horizon: [20, 104, 148],
    cloudLift: [110, 198, 220],
    wispGlow: [248, 222, 126],
    mistAdd: [14, 26, 30],
    lowerMist: [18, 72, 104],
    nadir: [10, 28, 44],
    orbU: 0.5,
    orbV: 0.43,
    orbRadius: 0.34,
    orbCoreRadius: 0.075,
    orbGlow: [248, 222, 126],
    orbStrength: 0.78,
    cloudShadeStrength: 0.15,
    cloudSeedOffset: 3917,
  },
  "cataclysm-crimson": {
    // Apocalyptic crimson cataclysm storm (#360D12 zenith -> #8E1E1A mid -> #B83024 horizon)
    zenith: [54, 13, 18],
    mid: [118, 24, 24],
    horizon: [184, 48, 36],
    cloudLift: [232, 84, 48],
    wispGlow: [255, 118, 56],
    mistAdd: [22, 12, 8],
    lowerMist: [122, 28, 24],
    nadir: [30, 9, 12],
    orbU: 0.52,
    orbV: 0.4,
    orbRadius: 0.35,
    orbCoreRadius: 0.07,
    orbGlow: [255, 110, 52],
    orbStrength: 0.46,
    cloudShadeStrength: 0.22,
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
        const cloud = fbmClouds(u * 2 + (stormBank - 0.5) * 0.12, skyT * 1.4);
        const wisp = fbmWisps(u * 3.5 + (stormBank - 0.5) * 0.18 + 0.25, skyT * 2.4);

        if (cloud < 0.52) {
          const shade = smoothstep((0.52 - cloud) / 0.52) * cloudMask * pal.cloudShadeStrength;
          r = lerp(r, r * 0.72, shade);
          g = lerp(g, g * 0.75, shade);
          b = lerp(b, b * 0.78, shade);
        }

        const orbAzimuth = Math.cos((u - pal.orbU) * Math.PI * 2) * 0.5 + 0.5;
        if (cloud > 0.48) {
          const lift = smoothstep((cloud - 0.48) / 0.52) * cloudMask * (0.4 + 0.6 * orbAzimuth);
          r = lerp(r, liftR, lift * 0.38);
          g = lerp(g, liftG, lift * 0.38);
          b = lerp(b, liftB, lift * 0.38);
        }

        const highWispMask =
          smoothstep(Math.max(0, Math.min(1, (v - 0.04) / 0.09))) *
          smoothstep(Math.max(0, Math.min(1, (0.48 - v) / 0.15)));
        if (wisp > 0.52) {
          const wg = smoothstep((wisp - 0.52) / 0.48) * highWispMask * (0.45 + 0.55 * orbAzimuth);
          r = lerp(r, wispR, wg * 0.26);
          g = lerp(g, wispG, wg * 0.26);
          b = lerp(b, wispB, wg * 0.26);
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
          const corona = Math.pow(1 - orbDist / pal.orbRadius, 2.1) * pal.orbStrength;
          r = lerp(r, orbR, corona);
          g = lerp(g, orbG, corona);
          b = lerp(b, orbB, corona);
        }
        if (orbDist < pal.orbCoreRadius) {
          const core =
            smoothstep(1 - orbDist / pal.orbCoreRadius) * Math.min(0.92, pal.orbStrength + 0.22);
          r = lerp(r, Math.min(255, orbR + 18), core);
          g = lerp(g, Math.min(255, orbG + 18), core);
          b = lerp(b, Math.min(255, orbB + 20), core);
        }
      } else {
        const mistT = smoothstep(Math.min(1, (v - 0.5) / 0.14));
        const groundT = smoothstep(Math.max(0, (v - 0.56) / 0.44));
        const mistR = lerp(horR + mistAddR, lowR, mistT);
        const mistG = lerp(horG + mistAddG, lowG, mistT);
        const mistB = lerp(horB + mistAddB, lowB, mistT);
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
      let r = lerp(112, 148, n);
      let g = lerp(118, 154, n);
      let b = lerp(120, 155, n);
      // Damp moss & spillway mineral darkening near base
      r = lerp(r, 64, baseDamp * 0.58);
      g = lerp(g, 74, baseDamp * 0.52);
      b = lerp(b, 68, baseDamp * 0.56);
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
 * Generates weathered PNW mountain asphalt highway texture with double-yellow centerline stripes for OP 02.
 */
export function generateHighwayAsphaltTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const fbm = createFbmSampler(8, 4, 35317);
  const fbmGrit = createFbmSampler(16, 2, 36341);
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

      // Damp slate-charcoal PNW asphalt base
      let r = lerp(48, 72, n);
      let g = lerp(52, 76, n);
      let b = lerp(54, 78, n);

      // Slightly darker twin tire-wear lanes around u = 0.27 and u = 0.73
      const dLaneL = Math.abs(u - 0.27);
      const dLaneR = Math.abs(u - 0.73);
      const laneWear = Math.max(0, 1 - dLaneL / 0.14) + Math.max(0, 1 - dLaneR / 0.14);
      r -= laneWear * 10;
      g -= laneWear * 10;
      b -= laneWear * 9;

      // Mossy gravel highway shoulders along outer 10%
      const edgeDist = Math.min(u, 1 - u);
      if (edgeDist < 0.1) {
        const sh = smoothstep(1 - edgeDist / 0.1);
        r = lerp(r, 54, sh * 0.72);
        g = lerp(g, 64, sh * 0.68);
        b = lerp(b, 44, sh * 0.72);
      }

      // Crisp weathered white outer shoulder edge lines (u ~ 0.115 & 0.885)
      const edgeLine = Math.abs(u - 0.115) < 0.014 || Math.abs(u - 0.885) < 0.014;
      if (edgeLine && grit > 0.22) {
        const wear = 0.68 + grit * 0.32;
        r = lerp(r, 206, wear * 0.78);
        g = lerp(g, 210, wear * 0.78);
        b = lerp(b, 204, wear * 0.78);
      }

      // Signature double-yellow PNW mountain highway centerline (u ~ 0.478 & 0.522)
      const doubleYellow = Math.abs(u - 0.478) < 0.014 || Math.abs(u - 0.522) < 0.014;
      if (doubleYellow && grit > 0.16) {
        const paint = 0.74 + grit * 0.26;
        r = lerp(r, 224, paint * 0.88);
        g = lerp(g, 182, paint * 0.88);
        b = lerp(b, 42, paint * 0.88);
      }

      const grain = (grit - 0.5) * 20;
      const idx = (y * size + x) * 4;
      data[idx] = clampByte(r + grain);
      data[idx + 1] = clampByte(g + grain);
      data[idx + 2] = clampByte(b + grain * 0.95);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  tex.update(true);
  return configureTexture(tex, { uScale: 1, vScale: 8, anisotropy: 4 });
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

export function createToxicWorldTextures(
  scene: Scene,
  options?: ToxicWorldTextureOptions,
): ToxicWorldTexturePack {
  if (!canCreateProceduralTexture(scene)) {
    return createEmptyWorldTexturePack();
  }

  const includeHeavyBumps = options?.skipHeavyBumps !== true;
  const owned: DynamicTexture[] = [];
  const track = <T extends DynamicTexture>(tex: T): T => {
    owned.push(tex);
    return tex;
  };
  const trackOpt = (tex: DynamicTexture | null): DynamicTexture | null => {
    if (tex) {
      owned.push(tex);
    }
    return tex;
  };

  const terrain = generateTerrainPair(scene, includeHeavyBumps);
  const road = generateRoadPair(scene);
  const mudSludge = generateMudSludgePair(scene);
  const cliffDiffuse = generateCliffTexture(scene);

  const pack: ToxicWorldTexturePack = {
    enabled: true,
    terrainDiffuse: track(terrain.diffuse),
    terrainBump: trackOpt(terrain.bump),
    roadDiffuse: track(road.diffuse),
    roadBump: track(road.bump),
    mudSludgeDiffuse: track(mudSludge.diffuse),
    mudSludgeBump: track(mudSludge.bump),
    mudBankDiffuse: track(generateMudBankTexture(scene)),
    concreteDiffuse: track(generateConcreteTexture(scene)),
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

  const owned: DynamicTexture[] = [];
  const track = <T extends DynamicTexture>(tex: T): T => {
    owned.push(tex);
    return tex;
  };
  const trackOpt = (tex: DynamicTexture | null): DynamicTexture | null => {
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

  let terrainDiffuse: DynamicTexture | null = null;
  let terrainBump: DynamicTexture | null = null;
  let roadDiffuse: DynamicTexture | null = null;
  let roadBump: DynamicTexture | null = null;
  let mudSludgeDiffuse: DynamicTexture | null = null;
  let mudSludgeBump: DynamicTexture | null = null;
  let mudBankDiffuse: DynamicTexture | null = null;
  let concreteDiffuse: DynamicTexture | null = null;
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
        const pair = generateTerrainPair(scene, includeHeavyBumps);
        terrainDiffuse = track(pair.diffuse);
        terrainBump = trackOpt(pair.bump);
      },
    },
    {
      detail: "Churned gravel roads",
      run: () => {
        const pair = generateRoadPair(scene);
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
        mudBankDiffuse = track(generateMudBankTexture(scene));
        concreteDiffuse = track(generateConcreteTexture(scene));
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
