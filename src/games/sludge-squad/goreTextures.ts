import { Constants } from "@babylonjs/core/Engines/constants";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { Scene } from "@babylonjs/core/scene";
import { canCreateProceduralTexture } from "./worldTextures.ts";

export interface GoreTexturePack {
  readonly enabled: boolean;
  readonly crimson: DynamicTexture | null;
  readonly acidPuddle: DynamicTexture | null;
  readonly fireballCloud: DynamicTexture | null;
  readonly smokePlume: DynamicTexture | null;
  readonly sparkStreak: DynamicTexture | null;
  readonly blastScorch: DynamicTexture | null;
  /** 4x2 cells of 128 px: see `synthesizeGoreSplashAtlas`. */
  readonly splashAtlas: RawTexture | null;
  dispose(): void;
}

interface PeriodicLattice {
  readonly size: number;
  readonly mask: number;
  readonly values: Float32Array;
}

interface PoolStreak {
  readonly ang: number;
  readonly startR: number;
  readonly endR: number;
  readonly halfAng: number;
}

interface AcidBubble {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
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

function clamp01(value: number): number {
  if (value <= 0) {
    return 0;
  }
  if (value >= 1) {
    return 1;
  }
  return value;
}

function clampByte(value: number): number {
  if (value <= 0) {
    return 0;
  }
  if (value >= 255) {
    return 255;
  }
  return (value + 0.5) | 0;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function wrapAngleDelta(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) {
    d -= Math.PI * 2;
  }
  while (d < -Math.PI) {
    d += Math.PI * 2;
  }
  return d;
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
      if (!lat) {
        continue;
      }
      total += sampleLattice(lat, u, v) * amp;
      amp *= 0.5;
    }
    return total * invNorm;
  };
}

function finalizeAlphaTexture(tex: DynamicTexture): DynamicTexture {
  tex.update(true);
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = 4;
  return tex;
}

/**
 * 256×256 bubbling toxic-lime/emerald caustic sludge puddle with glowing inner veins
 * and ragged translucent rim for lingering Spitter acid hazards.
 */
function generateAcidPuddleTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const invHalf = 1 / (size * 0.5);
  const invSize = 1 / size;

  const rng = createRng(9701);
  const fbmShape = createFbmSampler(4, 3, 9719);
  const fbmVeins = createFbmSampler(6, 3, 9733);

  const bubbles: AcidBubble[] = [];
  for (let i = 0; i < 16; i += 1) {
    const ang = rng() * Math.PI * 2;
    const dist = 0.08 + rng() * 0.52;
    const radius = 0.035 + rng() * 0.065;
    bubbles.push({
      cx: Math.cos(ang) * dist,
      cy: Math.sin(ang) * dist,
      r: radius,
    });
  }

  const tex = new DynamicTexture(
    "toxic-tex-gore-acid-puddle",
    { width: size, height: size },
    scene,
    true,
  );
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;

  let offset = 0;
  for (let y = 0; y < size; y += 1) {
    const v = (y + 0.5) * invSize;
    const ny = (y + 0.5) * invHalf - 1;
    for (let x = 0; x < size; x += 1) {
      const u = (x + 0.5) * invSize;
      const nx = (x + 0.5) * invHalf - 1;
      const r = Math.hypot(nx, ny);

      if (r >= 0.96) {
        data[offset] = 0;
        data[offset + 1] = 0;
        data[offset + 2] = 0;
        data[offset + 3] = 0;
        offset += 4;
        continue;
      }

      const shapeNoise = fbmShape(u * 1.2, v * 1.2);
      const edgeDist = r + (shapeNoise - 0.5) * 0.34;
      const mask = smoothstep01((0.86 - edgeDist) / 0.24) * smoothstep01((0.96 - r) / 0.12);

      if (mask <= 0.008) {
        data[offset] = 0;
        data[offset + 1] = 0;
        data[offset + 2] = 0;
        data[offset + 3] = 0;
        offset += 4;
        continue;
      }

      // Ridged glowing inner caustic veins
      const veinSample = fbmVeins(u * 1.65, v * 1.65);
      const ridge = 1 - Math.abs(veinSample * 2 - 1);
      const coreMask = smoothstep01((0.72 - edgeDist) / 0.38);
      const veinGlow = Math.pow(clamp01(ridge), 3.6) * coreMask;

      let red = lerp(18, 52, coreMask) + veinGlow * 108;
      let green = lerp(96, 186, coreMask) + veinGlow * 86;
      let blue = lerp(22, 34, coreMask) + veinGlow * 42;

      // Bubbling caustic pockets with bright yellow-lime rim & specular glint
      for (let i = 0; i < bubbles.length; i += 1) {
        const b = bubbles[i];
        if (!b) {
          continue;
        }
        const dx = nx - b.cx;
        const dy = ny - b.cy;
        const bd = Math.hypot(dx, dy) / b.r;
        if (bd < 1.15) {
          const ring = Math.exp(-Math.pow((bd - 0.78) / 0.18, 2));
          const centerDip = smoothstep01((0.65 - bd) / 0.5);
          red = lerp(red, 22, centerDip * 0.55) + ring * 124;
          green = lerp(green, 128, centerDip * 0.45) + ring * 94;
          blue = lerp(blue, 24, centerDip * 0.55) + ring * 52;

          const glintDist = Math.hypot(dx + b.r * 0.28, dy + b.r * 0.28) / (b.r * 0.34);
          if (glintDist < 1) {
            const glint = (1 - glintDist * glintDist) * 0.82;
            red = lerp(red, 232, glint);
            green = lerp(green, 255, glint);
            blue = lerp(blue, 182, glint);
          }
        }
      }

      const alphaF = clamp01(mask * lerp(0.74, 0.95, coreMask + veinGlow * 0.4));
      data[offset] = clampByte(red);
      data[offset + 1] = clampByte(green);
      data[offset + 2] = clampByte(blue);
      data[offset + 3] = clampByte(alphaF * 255);
      offset += 4;
    }
  }

  ctx.putImageData(img, 0, 0);
  return finalizeAlphaTexture(tex);
}

/**
 * 128×128 multi-lobe turbulent billowing fireball alpha/luminance cloud texture
 * with jagged swirling flame tongues and feathered edges (zero hard circle border).
 */
function generateFireballCloudTexture(scene: Scene): DynamicTexture {
  const size = 128;
  const invHalf = 1 / (size * 0.5);
  const invSize = 1 / size;

  const fbmFlame = createFbmSampler(4, 4, 9901);
  const fbmWarpX = createFbmSampler(3, 2, 9923);
  const fbmWarpY = createFbmSampler(3, 2, 9941);
  const fbmDetail = createFbmSampler(8, 2, 9967);

  const tex = new DynamicTexture(
    "toxic-tex-vfx-fireball-cloud",
    { width: size, height: size },
    scene,
    true,
  );
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;

  let offset = 0;
  for (let y = 0; y < size; y += 1) {
    const v = (y + 0.5) * invSize;
    const ny = (y + 0.5) * invHalf - 1;
    for (let x = 0; x < size; x += 1) {
      const u = (x + 0.5) * invSize;
      const nx = (x + 0.5) * invHalf - 1;
      const r = Math.hypot(nx, ny);

      if (r >= 0.96) {
        data[offset] = 0;
        data[offset + 1] = 0;
        data[offset + 2] = 0;
        data[offset + 3] = 0;
        offset += 4;
        continue;
      }

      const ang = Math.atan2(ny, nx);
      const warpX = (fbmWarpX(u * 1.3, v * 1.3) - 0.5) * 0.34;
      const warpY = (fbmWarpY(u * 1.3, v * 1.3) - 0.5) * 0.34;
      const flame = fbmFlame(u * 1.5 + warpX, v * 1.5 + warpY);
      const detail = fbmDetail(u * 1.8 - warpY * 0.6, v * 1.8 + warpX * 0.6);

      // Jagged multi-lobe flame silhouette tongues protruding radially
      const lobeOffset =
        0.13 * Math.sin(ang * 5 + 0.4) +
        0.09 * Math.cos(ang * 7 - 1.2) +
        0.06 * Math.sin(ang * 3 + 2.1) +
        (flame - 0.5) * 0.36;
      const effR = Math.max(0, r - lobeOffset * (0.28 + r * 0.72));

      const coreMask = smoothstep01((0.92 - effR) / 0.86);
      const outerFeather = smoothstep01((0.96 - r) / 0.24);
      const billow = 0.52 + 0.62 * flame + 0.22 * (detail - 0.5);
      const alphaF = clamp01(coreMask * coreMask * outerFeather * billow * 1.18);

      if (alphaF <= 0.005) {
        data[offset] = 0;
        data[offset + 1] = 0;
        data[offset + 2] = 0;
        data[offset + 3] = 0;
        offset += 4;
        continue;
      }

      // Bright incandescent core folding into rich turbulent wisps
      const hotCore = smoothstep01((0.52 - effR) / 0.52);
      const lum = clamp01(0.72 + 0.28 * hotCore + (detail - 0.5) * 0.16);
      data[offset] = clampByte(lum * 255);
      data[offset + 1] = clampByte(lerp(0.84, 1.0, hotCore) * lum * 255);
      data[offset + 2] = clampByte(lerp(0.68, 0.96, hotCore) * lum * 255);
      data[offset + 3] = clampByte(alphaF * 255);
      offset += 4;
    }
  }

  ctx.putImageData(img, 0, 0);
  return finalizeAlphaTexture(tex);
}

/**
 * 128×128 billowing turbulent charcoal smoke plume cloud texture with soft
 * domain-warped fBM puffs fading smoothly to (0,0,0,0) well inside border.
 */
function generateSmokePlumeTexture(scene: Scene): DynamicTexture {
  const size = 128;
  const invHalf = 1 / (size * 0.5);
  const invSize = 1 / size;

  const fbmCloud = createFbmSampler(4, 4, 10007);
  const fbmWarpX = createFbmSampler(3, 2, 10037);
  const fbmWarpY = createFbmSampler(3, 2, 10061);

  const tex = new DynamicTexture(
    "toxic-tex-vfx-smoke-plume",
    { width: size, height: size },
    scene,
    true,
  );
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;

  let offset = 0;
  for (let y = 0; y < size; y += 1) {
    const v = (y + 0.5) * invSize;
    const ny = (y + 0.5) * invHalf - 1;
    for (let x = 0; x < size; x += 1) {
      const u = (x + 0.5) * invSize;
      const nx = (x + 0.5) * invHalf - 1;
      const r = Math.hypot(nx, ny);

      if (r >= 0.96) {
        data[offset] = 0;
        data[offset + 1] = 0;
        data[offset + 2] = 0;
        data[offset + 3] = 0;
        offset += 4;
        continue;
      }

      const ang = Math.atan2(ny, nx);
      const warpX = (fbmWarpX(u * 1.15, v * 1.15) - 0.5) * 0.28;
      const warpY = (fbmWarpY(u * 1.15, v * 1.15) - 0.5) * 0.28;
      const cloud = fbmCloud(u * 1.35 + warpX, v * 1.35 + warpY);

      const puffLobes =
        0.1 * Math.sin(ang * 3 - 0.5) + 0.07 * Math.cos(ang * 4 + 1.3) + (cloud - 0.5) * 0.28;
      const effR = Math.max(0, r - puffLobes * (0.3 + r * 0.7));

      const bodyMask = smoothstep01((0.92 - effR) / 0.8);
      const edgeFeather = smoothstep01((0.96 - r) / 0.24);
      const density = bodyMask * (0.48 + 0.68 * cloud);
      const alphaF = clamp01(density * edgeFeather * 0.96);

      if (alphaF <= 0.005) {
        data[offset] = 0;
        data[offset + 1] = 0;
        data[offset + 2] = 0;
        data[offset + 3] = 0;
        offset += 4;
        continue;
      }

      // Soft top-lit billowing soot variation so smoke reads volumetrically
      const billowShade = clamp01(0.56 + cloud * 0.34 - ny * 0.14);
      const gray = clampByte(billowShade * 255);
      data[offset] = gray;
      data[offset + 1] = gray;
      data[offset + 2] = gray;
      data[offset + 3] = clampByte(alphaF * 255);
      offset += 4;
    }
  }

  ctx.putImageData(img, 0, 0);
  return finalizeAlphaTexture(tex);
}

/**
 * 64×128 elongated incandescent ballistic spark-streak texture: hot leading teardrop head
 * tapering into a bright feathered plasma/ember tail with clean transparent border.
 */
function generateSparkStreakTexture(scene: Scene): DynamicTexture {
  const width = 64;
  const height = 128;
  const invHalfW = 1 / (width * 0.5);
  const invHeight = 1 / height;

  const tex = new DynamicTexture("toxic-tex-vfx-spark-streak", { width, height }, scene, true);
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, width, height);
  const data = img.data;

  let offset = 0;
  for (let y = 0; y < height; y += 1) {
    // DynamicTexture invertY=true: y=0 -> top (+Y leading head), y=height-1 -> bottom (-Y trailing tail)
    const v = 1 - (y + 0.5) * invHeight;
    const borderY = smoothstep01(Math.min(v, 1 - v) / 0.08);
    // Bright hot teardrop head near v=0.80, long tapering tail toward v=0.04
    const headDistY = (v - 0.8) / 0.16;
    const headHalfW = Math.max(0.06, 0.42 * smoothstep01(v / 0.82) * smoothstep01((1 - v) / 0.16));

    for (let x = 0; x < width; x += 1) {
      const nx = (x + 0.5) * invHalfW - 1;
      const absX = Math.abs(nx);

      if (absX >= 0.94 || borderY <= 0.002) {
        data[offset] = 0;
        data[offset + 1] = 0;
        data[offset + 2] = 0;
        data[offset + 3] = 0;
        offset += 4;
        continue;
      }

      const headR = Math.hypot(nx / 0.34, headDistY);
      const headGlow = Math.exp(-headR * headR * 2.2);
      const tailCross = Math.exp(-Math.pow(absX / Math.max(0.05, headHalfW), 2) * 2.4);
      const tailLong = v < 0.82 ? Math.pow(clamp01(v / 0.82), 1.35) : smoothstep01((1 - v) / 0.18);
      const tailGlow = tailCross * tailLong * 0.88;

      const edgeX = smoothstep01((0.94 - absX) / 0.22);
      const alphaF = clamp01(Math.max(headGlow, tailGlow) * edgeX * borderY);

      if (alphaF <= 0.004) {
        data[offset] = 0;
        data[offset + 1] = 0;
        data[offset + 2] = 0;
        data[offset + 3] = 0;
        offset += 4;
        continue;
      }

      const hot = clamp01(headGlow * 1.15);
      data[offset] = 255;
      data[offset + 1] = clampByte(lerp(184, 252, hot));
      data[offset + 2] = clampByte(lerp(86, 232, hot));
      data[offset + 3] = clampByte(alphaF * 255);
      offset += 4;
    }
  }

  ctx.putImageData(img, 0, 0);
  return finalizeAlphaTexture(tex);
}

/**
 * 256×256 charred blast scorch crater ground decal texture with pitch-black carbonized pit,
 * moonlit ash-gray outer scorch ring + radial soot rays, faint glowing cooling-ember cracks
 * near center, and feathered edge transition to (0,0,0,0).
 */
function generateBlastScorchTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const invHalf = 1 / (size * 0.5);
  const invSize = 1 / size;

  const fbmChar = createFbmSampler(5, 4, 10103);
  const fbmGrit = createFbmSampler(12, 2, 10133);
  const fbmCracks = createFbmSampler(6, 3, 10169);
  const rng = createRng(10151);

  const rays: PoolStreak[] = [];
  for (let i = 0; i < 16; i += 1) {
    const ang = (i / 16) * Math.PI * 2 + (rng() - 0.5) * 0.34;
    const startR = 0.2 + rng() * 0.12;
    const endR = 0.62 + rng() * 0.28;
    const halfAng = 0.055 + rng() * 0.06;
    rays.push({ ang, startR, endR, halfAng });
  }

  const emberCracks: PoolStreak[] = [];
  for (let i = 0; i < 9; i += 1) {
    const ang = (i / 9) * Math.PI * 2 + (rng() - 0.5) * 0.36;
    const startR = 0.03 + rng() * 0.05;
    const endR = 0.34 + rng() * 0.18;
    const halfAng = 0.022 + rng() * 0.02;
    emberCracks.push({ ang, startR, endR, halfAng });
  }

  const tex = new DynamicTexture(
    "toxic-tex-vfx-blast-scorch",
    { width: size, height: size },
    scene,
    true,
  );
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;

  let offset = 0;
  for (let y = 0; y < size; y += 1) {
    const v = (y + 0.5) * invSize;
    const ny = (y + 0.5) * invHalf - 1;
    for (let x = 0; x < size; x += 1) {
      const u = (x + 0.5) * invSize;
      const nx = (x + 0.5) * invHalf - 1;
      const r = Math.hypot(nx, ny);

      if (r >= 0.95) {
        data[offset] = 0;
        data[offset + 1] = 0;
        data[offset + 2] = 0;
        data[offset + 3] = 0;
        offset += 4;
        continue;
      }

      const charNoise = fbmChar(u * 1.4, v * 1.4);
      const grit = fbmGrit(u * 1.9, v * 1.9);
      const crackNoise = fbmCracks(u * 2.2, v * 2.2);
      const effR = r + (charNoise - 0.5) * 0.26;

      // Carbonized inner blast pit + readable moonlit ash-gray outer scorch ring
      const innerPit = smoothstep01((0.46 - effR) / 0.26);
      const ashRing =
        smoothstep01((0.86 - effR) / 0.34) * smoothstep01((effR - 0.24) / 0.26) * 0.58;
      const outerSoot = smoothstep01((0.9 - effR) / 0.36) * 0.42;

      // Radial blast-scorch rays fanning outward from detonation center
      const theta = Math.atan2(ny, nx);
      let rayMask = 0;
      for (let i = 0; i < rays.length; i += 1) {
        const ray = rays[i];
        if (!ray || r < ray.startR || r > ray.endR) {
          continue;
        }
        const tAlong = clamp01((r - ray.startR) / Math.max(0.01, ray.endR - ray.startR));
        const angDist = Math.abs(wrapAngleDelta(theta, ray.ang));
        const halfW = ray.halfAng * lerp(1.0, 0.36, tAlong);
        if (angDist < halfW * 1.4) {
          const s =
            smoothstep01((halfW * 1.4 - angDist) / (halfW * 0.65)) *
            smoothstep01((ray.endR - r) / 0.16) *
            (0.45 + 0.55 * charNoise);
          if (s > rayMask) {
            rayMask = s;
          }
        }
      }

      // Faint glowing cooling-ember radial fissures near crater center
      let emberCrack = 0;
      if (r < 0.54) {
        const warpedTheta = theta + (crackNoise - 0.5) * 0.36;
        for (let i = 0; i < emberCracks.length; i += 1) {
          const crack = emberCracks[i];
          if (!crack || r < crack.startR || r > crack.endR) {
            continue;
          }
          const tAlong = clamp01((r - crack.startR) / Math.max(0.01, crack.endR - crack.startR));
          const angDist = Math.abs(wrapAngleDelta(warpedTheta, crack.ang));
          const halfW = crack.halfAng * lerp(1.15, 0.28, tAlong);
          if (angDist < halfW * 1.6) {
            const s =
              smoothstep01((halfW * 1.6 - angDist) / (halfW * 0.85)) *
              smoothstep01((crack.endR - r) / 0.12) *
              (0.55 + 0.45 * grit);
            if (s > emberCrack) {
              emberCrack = s;
            }
          }
        }
        // Subtle hot ridge cracks & ember coals inside the very center of the pit
        const ridge = 1 - Math.abs(crackNoise * 2 - 1);
        const centerEmber = Math.pow(clamp01(ridge), 4.2) * smoothstep01((0.36 - r) / 0.24) * 0.72;
        if (centerEmber > emberCrack) {
          emberCrack = centerEmber;
        }
      }

      const edgeGuard = smoothstep01((0.95 - r) / 0.16);
      const density = Math.max(innerPit * 0.96, ashRing * 0.95, outerSoot, rayMask * 0.74);
      const alphaF = clamp01(Math.max(density, emberCrack * 0.85) * edgeGuard * 0.94);

      if (alphaF <= 0.005) {
        data[offset] = 0;
        data[offset + 1] = 0;
        data[offset + 2] = 0;
        data[offset + 3] = 0;
        offset += 4;
        continue;
      }

      // Pitch-black carbonized crater center -> moonlit ash-gray outer scorch ring (rgba(72, 74, 80, 0.55))
      const ashMix = clamp01((1 - innerPit) * 0.82 + ashRing * 0.48 + (grit - 0.5) * 0.24);
      let red = lerp(10, 72, ashMix) + (grit - 0.5) * 14;
      let green = lerp(9, 74, ashMix) + (grit - 0.5) * 14;
      let blue = lerp(10, 80, ashMix) + (grit - 0.5) * 15;

      // Blend glowing cooling-ember radial cracks (rgba(215, 88, 22, 0.62)) into crater center
      if (emberCrack > 0.01) {
        const emberWeight = clamp01(emberCrack * 0.62);
        red = lerp(red, 215, emberWeight);
        green = lerp(green, 88, emberWeight);
        blue = lerp(blue, 22, emberWeight);
      }

      data[offset] = clampByte(red);
      data[offset + 1] = clampByte(green);
      data[offset + 2] = clampByte(blue);
      data[offset + 3] = clampByte(alphaF * 255);
      offset += 4;
    }
  }

  ctx.putImageData(img, 0, 0);
  return finalizeAlphaTexture(tex);
}

export const GORE_ATLAS_COLS = 4;
export const GORE_ATLAS_ROWS = 2;
export const GORE_ATLAS_CELL = 128;
/** First frame and frame count of each kind of cell in the splash atlas. */
export const GORE_FRAME_SPLASH = 0;
export const GORE_SPLASH_FRAMES = 4;
export const GORE_FRAME_STREAK = 4;
export const GORE_STREAK_FRAMES = 2;
export const GORE_FRAME_PUFF = 6;
export const GORE_PUFF_FRAMES = 2;

/**
 * Colourless splash atlas shared by blood, bile, mud and dust. RG = surface slope, B = thickness,
 * A = height field: the sprite shader erodes A over a splash's life, so it tears into strands and
 * drops instead of fading as a solid card. Frames 0-3 radial splashes, 4-5 flying streaks (head at
 * the top), 6-7 soft puffs.
 */
export function synthesizeGoreSplashAtlas(): Uint8Array {
  const cell = GORE_ATLAS_CELL;
  const width = cell * GORE_ATLAS_COLS;
  const out = new Uint8Array(width * cell * GORE_ATLAS_ROWS * 4);
  const height = new Float32Array(cell * cell);
  const invHalf = 2 / cell;

  for (let frame = 0; frame < GORE_ATLAS_COLS * GORE_ATLAS_ROWS; frame += 1) {
    const rng = createRng(7121 + frame * 409);
    const fbm = createFbmSampler(4, 3, 7307 + frame * 131);
    const fine = createFbmSampler(10, 2, 7507 + frame * 173);
    const rim = createFbmSampler(8, 2, 7703 + frame * 211);
    const isStreak = frame >= GORE_FRAME_STREAK && frame < GORE_FRAME_PUFF;
    const isPuff = frame >= GORE_FRAME_PUFF;

    // Drops thrown clear of the body: x, y, direction cos/sin, half length, half width
    const drops: number[] = [];
    const dropCount = isPuff ? 0 : isStreak ? 9 : 30;
    for (let i = 0; i < dropCount; i += 1) {
      if (isStreak) {
        const along = 0.2 - rng() * 1.05;
        const size = 0.025 + rng() * 0.055;
        drops.push((rng() - 0.5) * 0.42, along, 0, 1, size * (1.4 + rng()), size);
      } else {
        const ang = rng() * Math.PI * 2;
        const dist = 0.34 + Math.sqrt(rng()) * 0.5;
        const size = (0.018 + rng() * rng() * 0.075) * (1.2 - dist * 0.6);
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        drops.push(c * dist, s * dist, c, s, size * (1 + rng() * 1.8), size);
      }
    }

    for (let y = 0; y < cell; y += 1) {
      const ny = (y + 0.5) * invHalf - 1;
      const v = (y + 0.5) / cell;
      for (let x = 0; x < cell; x += 1) {
        const nx = (x + 0.5) * invHalf - 1;
        const u = (x + 0.5) / cell;
        const cloud = fbm(u, v);
        const grain = fine(u, v);
        const r = Math.hypot(nx, ny);
        let h: number;
        if (isPuff) {
          const billow = rim(u * 0.7 + cloud * 0.12, v * 0.7);
          h = smoothstep01((0.94 - r) / 0.86) * (cloud * 0.95 + billow * 0.7) - (1 - billow) * 0.14;
        } else if (isStreak) {
          // Blunt wet head near the top, tail thinning and wandering towards the bottom
          const along = clamp01((ny + 0.92) / 1.7);
          const wander = (fbm(0.5, v * 1.6) - 0.5) * 0.34 * (1 - along);
          const headRound = Math.sqrt(clamp01((0.86 - ny) / 0.34));
          const halfWidth = 0.035 + 0.2 * Math.pow(along, 1.7) * headRound;
          const across = Math.abs(nx - wander) / Math.max(0.02, halfWidth);
          h = clamp01(1.25 - across) * smoothstep01((ny + 0.95) / 0.35);
          h *= (0.5 + cloud * 0.75) * smoothstep01((0.88 - ny) / 0.08);
        } else {
          // Ragged body whose radius swings hard with direction, so it throws uneven ligaments
          const wx = nx + (cloud - 0.5) * 0.3;
          const wy = ny + (fbm(v + 0.37, u + 0.61) - 0.5) * 0.3;
          const wr = Math.hypot(wx, wy);
          const swing = rim(0.5 + (wx / (wr + 1e-3)) * 0.24, 0.5 + (wy / (wr + 1e-3)) * 0.24);
          const spike = Math.pow(clamp01((swing - 0.34) * 2.3), 1.8);
          const reach = 0.24 + spike * 0.66;
          h = clamp01((1 - wr / reach) * 1.7) * (0.5 + cloud * 0.75);
          h -= Math.max(0, grain - 0.5) * 1.3 * smoothstep01((r - 0.12) / 0.4);
        }
        for (let i = 0; i < drops.length; i += 6) {
          const dx = nx - (drops[i] ?? 0);
          const dy = ny - (drops[i + 1] ?? 0);
          const c = drops[i + 2] ?? 1;
          const s = drops[i + 3] ?? 0;
          const d = Math.hypot(
            (dx * c + dy * s) / (drops[i + 4] ?? 1),
            (-dx * s + dy * c) / (drops[i + 5] ?? 1),
          );
          if (d < 1.2) {
            h = Math.max(h, clamp01((1.2 - d) * 1.1) * (0.62 + cloud * 0.35));
          }
        }
        const edge = Math.max(Math.abs(nx), Math.abs(ny));
        height[y * cell + x] = clamp01(h) * smoothstep01((0.97 - edge) / 0.12);
      }
    }

    const ox = (frame % GORE_ATLAS_COLS) * cell;
    const oy = Math.floor(frame / GORE_ATLAS_COLS) * cell;
    const slopeGain = isPuff ? 3.2 : 4.6;
    for (let y = 0; y < cell; y += 1) {
      for (let x = 0; x < cell; x += 1) {
        const at = (px: number, py: number): number =>
          height[
            Math.min(cell - 1, Math.max(0, py)) * cell + Math.min(cell - 1, Math.max(0, px))
          ] ?? 0;
        const h = at(x, y);
        const sx = (at(x - 1, y) - at(x + 1, y)) * slopeGain;
        const sy = (at(x, y - 1) - at(x, y + 1)) * slopeGain;
        const o = ((oy + y) * width + ox + x) * 4;
        out[o] = clampByte((sx * 0.5 + 0.5) * 255);
        out[o + 1] = clampByte((sy * 0.5 + 0.5) * 255);
        out[o + 2] = clampByte(h * 255);
        out[o + 3] = clampByte(h * 255);
      }
    }
  }
  return out;
}

/** One atlas splash baked to colour, for the lit gore cards on vehicle bodywork. */
function generateDriedBloodTexture(scene: Scene, atlas: Uint8Array): DynamicTexture {
  const size = GORE_ATLAS_CELL;
  const tex = new DynamicTexture(
    "toxic-tex-gore-crimson",
    { width: size, height: size },
    scene,
    true,
  );
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;
  const stride = size * GORE_ATLAS_COLS * 4;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const thickness = (atlas[y * stride + x * 4 + 3] ?? 0) / 255;
      const o = (y * size + x) * 4;
      const alpha = smoothstep01((thickness - 0.1) / 0.16);
      if (alpha <= 0) {
        continue;
      }
      const dark = smoothstep01((thickness - 0.25) / 0.6);
      data[o] = clampByte(lerp(118, 52, dark));
      data[o + 1] = clampByte(lerp(10, 4, dark));
      data[o + 2] = clampByte(lerp(12, 6, dark));
      data[o + 3] = clampByte(alpha * 245);
    }
  }
  ctx.putImageData(img, 0, 0);
  return finalizeAlphaTexture(tex);
}

function createGoreSplashAtlasTexture(scene: Scene, pixels: Uint8Array): RawTexture {
  const tex = new RawTexture(
    pixels,
    GORE_ATLAS_CELL * GORE_ATLAS_COLS,
    GORE_ATLAS_CELL * GORE_ATLAS_ROWS,
    Constants.TEXTUREFORMAT_RGBA,
    scene,
    true,
    false,
    Constants.TEXTURE_TRILINEAR_SAMPLINGMODE,
  );
  tex.name = "toxic-tex-gore-splash-atlas";
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  return tex;
}

export function createGoreTexturePack(scene: Scene): GoreTexturePack {
  if (!canCreateProceduralTexture(scene)) {
    return {
      enabled: false,
      crimson: null,
      acidPuddle: null,
      fireballCloud: null,
      smokePlume: null,
      sparkStreak: null,
      blastScorch: null,
      splashAtlas: null,
      dispose(): void {
        // Headless fallback: no textures allocated.
      },
    };
  }

  const acidPuddle = generateAcidPuddleTexture(scene);
  const fireballCloud = generateFireballCloudTexture(scene);
  const smokePlume = generateSmokePlumeTexture(scene);
  const sparkStreak = generateSparkStreakTexture(scene);
  const blastScorch = generateBlastScorchTexture(scene);
  const splashPixels = synthesizeGoreSplashAtlas();
  const splashAtlas = createGoreSplashAtlasTexture(scene, splashPixels);
  const crimson = generateDriedBloodTexture(scene, splashPixels);

  let disposed = false;
  return {
    enabled: true,
    crimson,
    acidPuddle,
    fireballCloud,
    smokePlume,
    sparkStreak,
    blastScorch,
    splashAtlas,
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      crimson.dispose();
      acidPuddle.dispose();
      fireballCloud.dispose();
      smokePlume.dispose();
      sparkStreak.dispose();
      blastScorch.dispose();
      splashAtlas.dispose();
    },
  };
}
