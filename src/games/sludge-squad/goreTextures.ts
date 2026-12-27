import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import type { Scene } from "@babylonjs/core/scene";
import type { BloodKind } from "./types.ts";
import { canCreateProceduralTexture } from "./worldTextures.ts";

export interface GoreTexturePack {
  readonly enabled: boolean;
  readonly crimson: DynamicTexture | null;
  readonly toxic: DynamicTexture | null;
  readonly molten: DynamicTexture | null;
  readonly bloodMist: DynamicTexture | null;
  readonly bloodPoolAtlas: DynamicTexture | null;
  readonly acidPuddle: DynamicTexture | null;
  readonly mudClod: DynamicTexture | null;
  readonly fireballCloud: DynamicTexture | null;
  readonly smokePlume: DynamicTexture | null;
  readonly sparkStreak: DynamicTexture | null;
  readonly blastScorch: DynamicTexture | null;
  dispose(): void;
}

interface GorePalette {
  readonly seed: number;
  readonly coreRgba: string;
  readonly midRgba: string;
  readonly edgeRgba: string;
  readonly streakColor: string;
  readonly dropColor: string;
  readonly highlightRgba: string;
}

interface PeriodicLattice {
  readonly size: number;
  readonly mask: number;
  readonly values: Float32Array;
}

interface PoolLobe {
  readonly cx: number;
  readonly cy: number;
  readonly invRx: number;
  readonly invRy: number;
  readonly cos: number;
  readonly sin: number;
}

interface PoolStreak {
  readonly ang: number;
  readonly startR: number;
  readonly endR: number;
  readonly halfAng: number;
}

interface PoolDroplet {
  readonly cx: number;
  readonly cy: number;
  readonly invRx: number;
  readonly invRy: number;
  readonly cos: number;
  readonly sin: number;
}

interface PoolSheen {
  readonly cx: number;
  readonly cy: number;
  readonly invRx: number;
  readonly invRy: number;
  readonly cos: number;
  readonly sin: number;
}

interface AcidBubble {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
}

const GORE_PALETTES: Readonly<Record<BloodKind, GorePalette>> = {
  crimson: {
    seed: 9101,
    coreRgba: "rgba(142, 10, 14, 0.97)",
    midRgba: "rgba(196, 20, 24, 0.94)",
    edgeRgba: "rgba(142, 10, 14, 0)",
    streakColor: "rgba(182, 16, 22, 0.92)",
    dropColor: "rgba(224, 24, 34, 0.96)",
    highlightRgba: "rgba(255, 208, 212, 0.32)",
  },
  toxic: {
    seed: 9203,
    coreRgba: "rgba(28, 110, 24, 0.94)",
    midRgba: "rgba(82, 240, 56, 0.86)",
    edgeRgba: "rgba(44, 158, 28, 0)",
    streakColor: "rgba(56, 184, 36, 0.86)",
    dropColor: "rgba(90, 242, 62, 0.90)",
    highlightRgba: "rgba(218, 255, 174, 0.36)",
  },
  molten: {
    seed: 9311,
    coreRgba: "rgba(30, 10, 8, 0.96)",
    midRgba: "rgba(204, 34, 16, 0.88)",
    edgeRgba: "rgba(36, 12, 8, 0)",
    streakColor: "rgba(158, 26, 12, 0.86)",
    dropColor: "rgba(216, 48, 20, 0.90)",
    highlightRgba: "rgba(255, 148, 56, 0.42)",
  },
};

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

function fillEllipse(
  ctx: ReturnType<DynamicTexture["getContext"]>,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rot: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.scale(rx, ry);
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function generateBloodSplatterTexture(scene: Scene, kind: BloodKind): DynamicTexture {
  const size = 256;
  const half = size * 0.5;
  const palette = GORE_PALETTES[kind];
  const rng = createRng(palette.seed);

  const tex = new DynamicTexture(
    `toxic-tex-gore-${kind}`,
    { width: size, height: size },
    scene,
    true,
  );
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, size, size);

  // 1. Organic multi-lobe central blood pool
  for (let i = 0; i < 8; i += 1) {
    const ang = (i / 8) * Math.PI * 2 + (rng() - 0.5) * 0.55;
    const dist = i === 0 ? 0 : 12 + rng() * 28;
    const cx = half + Math.cos(ang) * dist;
    const cy = half + Math.sin(ang) * dist;
    const rad = i === 0 ? 58 : 30 + rng() * 28;
    const grad = ctx.createRadialGradient(cx, cy, rad * 0.14, cx, cy, rad);
    grad.addColorStop(0, palette.coreRgba);
    grad.addColorStop(0.62, palette.midRgba);
    grad.addColorStop(1, palette.edgeRgba);
    ctx.fillStyle = grad;
    fillEllipse(ctx, cx, cy, rad, rad * (0.76 + rng() * 0.34), rng() * Math.PI);
  }

  // 2. Radial directional spatter streaks bursting outward
  ctx.fillStyle = palette.streakColor;
  for (let i = 0; i < 14; i += 1) {
    const ang = (i / 14) * Math.PI * 2 + (rng() - 0.5) * 0.32;
    const len = 46 + rng() * 58;
    const baseW = 5.5 + rng() * 6.5;
    const tipR = 2.2 + rng() * 3.8;
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    const px = -sin;
    const py = cos;
    const startR = 24 + rng() * 14;
    const sx = half + cos * startR;
    const sy = half + sin * startR;
    const ex = half + cos * (startR + len);
    const ey = half + sin * (startR + len);

    ctx.beginPath();
    ctx.moveTo(sx + px * baseW, sy + py * baseW);
    ctx.quadraticCurveTo(
      half + cos * (startR + len * 0.52) + px * (baseW * 0.42),
      half + sin * (startR + len * 0.52) + py * (baseW * 0.42),
      ex + px * tipR,
      ey + py * tipR,
    );
    ctx.arc(ex, ey, tipR, ang - Math.PI * 0.5, ang + Math.PI * 0.5);
    ctx.quadraticCurveTo(
      half + cos * (startR + len * 0.52) - px * (baseW * 0.42),
      half + sin * (startR + len * 0.52) - py * (baseW * 0.42),
      sx - px * baseW,
      sy - py * baseW,
    );
    ctx.closePath();
    ctx.fill();
  }

  // 3. Satellite splatter droplets around outer rim
  ctx.fillStyle = palette.dropColor;
  for (let i = 0; i < 28; i += 1) {
    const ang = rng() * Math.PI * 2;
    const dist = 56 + rng() * 60;
    const rx = 1.8 + rng() * 4.4;
    const ry = rx * (0.65 + rng() * 0.85);
    const dx = half + Math.cos(ang) * dist;
    const dy = half + Math.sin(ang) * dist;
    fillEllipse(ctx, dx, dy, rx * 1.25, ry, ang);
  }

  // 4. Glossy wet highlight sheen / molten core embers near center
  ctx.fillStyle = palette.highlightRgba;
  for (let i = 0; i < 5; i += 1) {
    const ang = rng() * Math.PI * 2;
    const dist = 6 + rng() * 24;
    const hx = half + Math.cos(ang) * dist;
    const hy = half + Math.sin(ang) * dist;
    const hr = 5 + rng() * 11;
    fillEllipse(ctx, hx, hy, hr, hr * 0.45, ang + 0.5);
  }

  return finalizeAlphaTexture(tex);
}

/**
 * 256×256 soft wispy organic crimson aerosol cloud fading smoothly to (0,0,0,0)
 * around edges for directional PS3 blood-mist billboards.
 */
function generateBloodMistTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const invHalf = 1 / (size * 0.5);
  const invSize = 1 / size;

  const fbmCloud = createFbmSampler(4, 4, 9401);
  const fbmWarpX = createFbmSampler(3, 2, 9419);
  const fbmWarpY = createFbmSampler(3, 2, 9437);
  const fbmSpeckle = createFbmSampler(12, 2, 9461);

  const tex = new DynamicTexture(
    "toxic-tex-gore-blood-mist",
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

      const warpX = (fbmWarpX(u, v) - 0.5) * 0.24;
      const warpY = (fbmWarpY(u, v) - 0.5) * 0.24;
      const cloud = fbmCloud(u + warpX, v + warpY);
      const speckle = fbmSpeckle(u, v);

      const radial = smoothstep01((0.95 - r) / 0.95);
      const coreFade = radial * radial;
      const edgeMask = smoothstep01((0.96 - r) / 0.22);

      let density =
        coreFade * (0.44 + 0.9 * cloud) + coreFade * radial * 0.24 - (1 - radial) * 0.16;
      if (r > 0.24 && speckle > 0.68) {
        density += (speckle - 0.68) * 1.75 * radial;
      }

      const alphaF = clamp01(density * edgeMask * 0.9);
      if (alphaF <= 0.004) {
        data[offset] = 0;
        data[offset + 1] = 0;
        data[offset + 2] = 0;
        data[offset + 3] = 0;
        offset += 4;
        continue;
      }

      const coreMix = clamp01(coreFade * 0.78 + cloud * 0.24);
      const red = lerp(228, 142, coreMix) + (speckle - 0.5) * 26;
      const green = lerp(22, 8, coreMix);
      const blue = lerp(28, 12, coreMix);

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
 * 512×512 2×2 UV atlas containing 4 distinct organic ragged arterial blood pools
 * with satellite spatter droplets, glossy dark-red coagulated centers, and clean margins.
 */
function generateBloodPoolAtlasTexture(scene: Scene): DynamicTexture {
  const atlasSize = 512;
  const tileSize = 256;
  const invHalfTile = 1 / (tileSize * 0.5);
  const invTile = 1 / tileSize;

  const tex = new DynamicTexture(
    "toxic-tex-gore-blood-pool-atlas",
    { width: atlasSize, height: atlasSize },
    scene,
    true,
  );
  const ctx = tex.getContext();
  const img = ctx.getImageData(0, 0, atlasSize, atlasSize);
  const data = img.data;

  for (let tileIdx = 0; tileIdx < 4; tileIdx += 1) {
    const col = tileIdx & 1;
    const row = tileIdx >> 1;
    const ox = col * tileSize;
    const oy = row * tileSize;

    const rng = createRng(9503 + tileIdx * 197);
    const tileFbm = createFbmSampler(4, 3, 9547 + tileIdx * 233);

    const lobes: PoolLobe[] = [];
    for (let i = 0; i < 7; i += 1) {
      const ang = (i / 7) * Math.PI * 2 + (rng() - 0.5) * 0.65;
      const dist = i === 0 ? 0 : 0.08 + rng() * 0.24;
      const rx = i === 0 ? 0.42 : 0.22 + rng() * 0.22;
      const ry = rx * (0.72 + rng() * 0.36);
      const rot = rng() * Math.PI;
      lobes.push({
        cx: Math.cos(ang) * dist,
        cy: Math.sin(ang) * dist,
        invRx: 1 / rx,
        invRy: 1 / ry,
        cos: Math.cos(rot),
        sin: Math.sin(rot),
      });
    }

    const streaks: PoolStreak[] = [];
    for (let i = 0; i < 9; i += 1) {
      const ang = (i / 9) * Math.PI * 2 + (rng() - 0.5) * 0.42;
      const startR = 0.24 + rng() * 0.14;
      const endR = startR + 0.26 + rng() * 0.26;
      const halfAng = 0.045 + rng() * 0.045;
      streaks.push({ ang, startR, endR, halfAng });
    }

    const droplets: PoolDroplet[] = [];
    for (let i = 0; i < 20; i += 1) {
      const ang = rng() * Math.PI * 2;
      const dist = 0.48 + rng() * 0.34;
      const rx = 0.022 + rng() * 0.044;
      const ry = rx * (0.58 + rng() * 0.55);
      droplets.push({
        cx: Math.cos(ang) * dist,
        cy: Math.sin(ang) * dist,
        invRx: 1 / rx,
        invRy: 1 / ry,
        cos: Math.cos(ang),
        sin: Math.sin(ang),
      });
    }

    const sheens: PoolSheen[] = [];
    for (let i = 0; i < 4; i += 1) {
      const ang = rng() * Math.PI * 2;
      const dist = 0.05 + rng() * 0.2;
      const rx = 0.06 + rng() * 0.11;
      const ry = rx * 0.42;
      const rot = ang + 0.45;
      sheens.push({
        cx: Math.cos(ang) * dist,
        cy: Math.sin(ang) * dist,
        invRx: 1 / rx,
        invRy: 1 / ry,
        cos: Math.cos(rot),
        sin: Math.sin(rot),
      });
    }

    for (let ly = 0; ly < tileSize; ly += 1) {
      const v = (ly + 0.5) * invTile;
      const ny = (ly + 0.5) * invHalfTile - 1;
      const rowOffset = (oy + ly) * atlasSize;
      for (let lx = 0; lx < tileSize; lx += 1) {
        const u = (lx + 0.5) * invTile;
        const nx = (lx + 0.5) * invHalfTile - 1;
        const idx = (rowOffset + ox + lx) * 4;

        // Clean margin guard so UV atlas quadrants never bleed across tile edges
        if (Math.abs(nx) >= 0.94 || Math.abs(ny) >= 0.94) {
          data[idx] = 0;
          data[idx + 1] = 0;
          data[idx + 2] = 0;
          data[idx + 3] = 0;
          continue;
        }

        const edgeNoise = (tileFbm(u * 1.4, v * 1.4) - 0.5) * 0.28;
        let poolStrength = 0;

        for (let i = 0; i < lobes.length; i += 1) {
          const lobe = lobes[i];
          if (!lobe) {
            continue;
          }
          const dx = nx - lobe.cx;
          const dy = ny - lobe.cy;
          const rx = (dx * lobe.cos + dy * lobe.sin) * lobe.invRx;
          const ry = (-dx * lobe.sin + dy * lobe.cos) * lobe.invRy;
          const d = Math.hypot(rx, ry) + edgeNoise;
          const s = smoothstep01((1.0 - d) / 0.24);
          if (s > poolStrength) {
            poolStrength = s;
          }
        }

        const r = Math.hypot(nx, ny);
        const theta = Math.atan2(ny, nx);
        for (let i = 0; i < streaks.length; i += 1) {
          const st = streaks[i];
          if (!st) {
            continue;
          }
          if (r >= st.startR && r <= st.endR + 0.05) {
            const tAlong = clamp01((r - st.startR) / Math.max(0.01, st.endR - st.startR));
            const taper = lerp(1.0, 0.28, tAlong);
            const angDist = Math.abs(wrapAngleDelta(theta, st.ang));
            const halfW = st.halfAng * taper;
            if (angDist < halfW * 1.35) {
              const streakS =
                smoothstep01((halfW * 1.35 - angDist) / (halfW * 0.55)) *
                smoothstep01((st.endR + 0.04 - r) / 0.08);
              if (streakS > poolStrength) {
                poolStrength = streakS;
              }
            }
          }
        }

        let dropletStrength = 0;
        for (let i = 0; i < droplets.length; i += 1) {
          const drop = droplets[i];
          if (!drop) {
            continue;
          }
          const dx = nx - drop.cx;
          const dy = ny - drop.cy;
          const rx = (dx * drop.cos + dy * drop.sin) * drop.invRx;
          const ry = (-dx * drop.sin + dy * drop.cos) * drop.invRy;
          const d = Math.hypot(rx, ry);
          if (d < 1.15) {
            const ds = smoothstep01((1.15 - d) / 0.3);
            if (ds > dropletStrength) {
              dropletStrength = ds;
            }
          }
        }

        const combined = Math.max(poolStrength, dropletStrength);
        if (combined <= 0.01) {
          data[idx] = 0;
          data[idx + 1] = 0;
          data[idx + 2] = 0;
          data[idx + 3] = 0;
          continue;
        }

        // Saturated arterial crimson core -> deep wet crimson rim
        const coreWeight = smoothstep01((0.52 - r + edgeNoise * 0.5) / 0.44) * poolStrength;
        let red = lerp(196, 94, coreWeight) + edgeNoise * 30;
        let green = lerp(18, 6, coreWeight);
        let blue = lerp(22, 10, coreWeight);

        // Subtle wet glossy moonlight sheen inside the coagulated pool center
        let sheenFactor = 0;
        if (poolStrength > 0.65) {
          for (let i = 0; i < sheens.length; i += 1) {
            const sh = sheens[i];
            if (!sh) {
              continue;
            }
            const dx = nx - sh.cx;
            const dy = ny - sh.cy;
            const rx = (dx * sh.cos + dy * sh.sin) * sh.invRx;
            const ry = (-dx * sh.sin + dy * sh.cos) * sh.invRy;
            const d = Math.hypot(rx, ry);
            if (d < 1) {
              const sf = (1 - d * d) * 0.4;
              if (sf > sheenFactor) {
                sheenFactor = sf;
              }
            }
          }
        }

        red = lerp(red, 232, sheenFactor);
        green = lerp(green, 178, sheenFactor);
        blue = lerp(blue, 186, sheenFactor);

        const alphaF = clamp01(combined * lerp(0.88, 0.97, coreWeight));
        data[idx] = clampByte(red);
        data[idx + 1] = clampByte(green);
        data[idx + 2] = clampByte(blue);
        data[idx + 3] = clampByte(alphaF * 255);
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  return finalizeAlphaTexture(tex);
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
 * 128×128 dark wet mud splatter chunk texture for Maverick spinning-tire rooster-tails.
 */
function generateMudClodTexture(scene: Scene): DynamicTexture {
  const size = 128;
  const invHalf = 1 / (size * 0.5);
  const invSize = 1 / size;

  const rng = createRng(9803);
  const fbmLump = createFbmSampler(4, 3, 9817);
  const fbmGrit = createFbmSampler(10, 2, 9839);

  const specks: PoolDroplet[] = [];
  for (let i = 0; i < 10; i += 1) {
    const ang = rng() * Math.PI * 2;
    const dist = 0.54 + rng() * 0.3;
    const rx = 0.04 + rng() * 0.055;
    const ry = rx * (0.65 + rng() * 0.55);
    specks.push({
      cx: Math.cos(ang) * dist,
      cy: Math.sin(ang) * dist,
      invRx: 1 / rx,
      invRy: 1 / ry,
      cos: Math.cos(ang),
      sin: Math.sin(ang),
    });
  }

  const tex = new DynamicTexture(
    "toxic-tex-gore-mud-clod",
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

      const lump = fbmLump(u * 1.25, v * 1.25);
      const grit = fbmGrit(u * 1.5, v * 1.5);

      const dist = r + (lump - 0.5) * 0.44;
      let mask = smoothstep01((0.68 - dist) / 0.16);

      for (let i = 0; i < specks.length; i += 1) {
        const sp = specks[i];
        if (!sp) {
          continue;
        }
        const dx = nx - sp.cx;
        const dy = ny - sp.cy;
        const rx = (dx * sp.cos + dy * sp.sin) * sp.invRx;
        const ry = (-dx * sp.sin + dy * sp.cos) * sp.invRy;
        const d = Math.hypot(rx, ry);
        if (d < 1.15) {
          const s = smoothstep01((1.15 - d) / 0.32);
          if (s > mask) {
            mask = s;
          }
        }
      }

      mask *= smoothstep01((0.95 - r) / 0.1);
      if (mask <= 0.01) {
        data[offset] = 0;
        data[offset + 1] = 0;
        data[offset + 2] = 0;
        data[offset + 3] = 0;
        offset += 4;
        continue;
      }

      // Dark wet peat/mud tones with gritty pebbles & subtle top-left moisture glint
      const shade = clamp01(0.35 + lump * 0.45 + (grit - 0.5) * 0.35);
      const wetGlint =
        smoothstep01((0.55 - Math.hypot(nx + 0.22, ny + 0.22)) / 0.45) *
        smoothstep01((lump - 0.48) / 0.35);

      const red = lerp(24, 60, shade) + wetGlint * 38;
      const green = lerp(19, 46, shade) + wetGlint * 34;
      const blue = lerp(15, 34, shade) + wetGlint * 30;

      data[offset] = clampByte(red);
      data[offset + 1] = clampByte(green);
      data[offset + 2] = clampByte(blue);
      data[offset + 3] = clampByte(clamp01(mask * 0.96) * 255);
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

export function createGoreTexturePack(scene: Scene): GoreTexturePack {
  if (!canCreateProceduralTexture(scene)) {
    return {
      enabled: false,
      crimson: null,
      toxic: null,
      molten: null,
      bloodMist: null,
      bloodPoolAtlas: null,
      acidPuddle: null,
      mudClod: null,
      fireballCloud: null,
      smokePlume: null,
      sparkStreak: null,
      blastScorch: null,
      dispose(): void {
        // Headless fallback: no textures allocated.
      },
    };
  }

  const crimson = generateBloodSplatterTexture(scene, "crimson");
  const toxic = generateBloodSplatterTexture(scene, "toxic");
  const molten = generateBloodSplatterTexture(scene, "molten");
  const bloodMist = generateBloodMistTexture(scene);
  const bloodPoolAtlas = generateBloodPoolAtlasTexture(scene);
  const acidPuddle = generateAcidPuddleTexture(scene);
  const mudClod = generateMudClodTexture(scene);
  const fireballCloud = generateFireballCloudTexture(scene);
  const smokePlume = generateSmokePlumeTexture(scene);
  const sparkStreak = generateSparkStreakTexture(scene);
  const blastScorch = generateBlastScorchTexture(scene);

  let disposed = false;
  return {
    enabled: true,
    crimson,
    toxic,
    molten,
    bloodMist,
    bloodPoolAtlas,
    acidPuddle,
    mudClod,
    fireballCloud,
    smokePlume,
    sparkStreak,
    blastScorch,
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      crimson.dispose();
      toxic.dispose();
      molten.dispose();
      bloodMist.dispose();
      bloodPoolAtlas.dispose();
      acidPuddle.dispose();
      mudClod.dispose();
      fireballCloud.dispose();
      smokePlume.dispose();
      sparkStreak.dispose();
      blastScorch.dispose();
    },
  };
}
