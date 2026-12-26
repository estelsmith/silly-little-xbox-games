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

const GORE_PALETTES: Readonly<Record<BloodKind, GorePalette>> = {
  crimson: {
    seed: 9101,
    coreRgba: "rgba(74, 4, 8, 0.96)",
    midRgba: "rgba(142, 11, 18, 0.90)",
    edgeRgba: "rgba(104, 6, 12, 0)",
    streakColor: "rgba(128, 9, 16, 0.88)",
    dropColor: "rgba(154, 12, 20, 0.92)",
    highlightRgba: "rgba(255, 198, 202, 0.24)",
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

  tex.update(true);
  tex.hasAlpha = true;
  tex.wrapU = Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = Texture.CLAMP_ADDRESSMODE;
  tex.anisotropicFilteringLevel = 4;
  return tex;
}

export function createGoreTexturePack(scene: Scene): GoreTexturePack {
  if (!canCreateProceduralTexture(scene)) {
    return {
      enabled: false,
      crimson: null,
      toxic: null,
      molten: null,
      dispose(): void {
        // Headless fallback: no textures allocated.
      },
    };
  }

  const crimson = generateBloodSplatterTexture(scene, "crimson");
  const toxic = generateBloodSplatterTexture(scene, "toxic");
  const molten = generateBloodSplatterTexture(scene, "molten");

  let disposed = false;
  return {
    enabled: true,
    crimson,
    toxic,
    molten,
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      crimson.dispose();
      toxic.dispose();
      molten.dispose();
    },
  };
}
