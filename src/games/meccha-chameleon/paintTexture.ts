import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";
import { BODY_ZONE_ORDER, DEFAULT_CHAMELEON_HEX, MAX_PAINT_OPS } from "./constants.ts";
import { hexToRgb, normalizeHex } from "./paintMath.ts";
import type { BodyZoneId, ChameleonPaintState, PatternStampId } from "./types.ts";

export interface UvRect {
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
}

const THIRD = 1 / 3;
const TWO_THIRDS = 2 / 3;

/**
 * 3×2 UV atlas partition for the 6 marshmallow chameleon body zones.
 * `v = 0` is bottom of UV space (`y = height` on canvas with Babylon's `invertY = true`).
 */
export const BODY_ZONE_UV_RECTS: Readonly<Record<BodyZoneId, UvRect>> = {
  head: { u0: 0, v0: 0.5, u1: THIRD, v1: 1.0 },
  torso: { u0: THIRD, v0: 0.5, u1: TWO_THIRDS, v1: 1.0 },
  leftArm: { u0: TWO_THIRDS, v0: 0.5, u1: 1.0, v1: 1.0 },
  rightArm: { u0: 0, v0: 0.0, u1: THIRD, v1: 0.5 },
  leftLeg: { u0: THIRD, v0: 0.0, u1: TWO_THIRDS, v1: 0.5 },
  rightLeg: { u0: TWO_THIRDS, v0: 0.0, u1: 1.0, v1: 0.5 },
};

export type RoomTextureStyle =
  | PatternStampId
  | "damask-green"
  | "walnut-panel"
  | "marble-diamond"
  | "barn-sky"
  | "barn-turf"
  | "barn-wood"
  | "backrooms-damask"
  | "backrooms-carpet";

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function setColor3FromHex(target: Color3, hex: string): void {
  const rgb = hexToRgb(hex);
  target.set(rgb.r / 255, rgb.g / 255, rgb.b / 255);
}

const document2dCanvasSupport = new WeakMap<Document, boolean>();

/**
 * Returns `true` only when the Babylon scene is backed by a real browser rendering canvas
 * and 2D `<canvas>` contexts are available (returns `false` in headless `NullEngine` Vitest).
 * Memoizes the 2D `<canvas>` capability probe per `document` to avoid throwaway probes.
 */
export function canCreateDynamicTexture(scene: Scene): boolean {
  if (!scene.getEngine().getRenderingCanvas() || typeof document === "undefined") {
    return false;
  }
  const cached = document2dCanvasSupport.get(document);
  if (cached !== undefined) {
    return cached;
  }
  let supported = false;
  try {
    const probe = document.createElement("canvas");
    probe.width = 4;
    probe.height = 4;
    supported = probe.getContext("2d") !== null;
  } catch {
    // Headless or restricted environments without 2D canvas support stay false
  }
  document2dCanvasSupport.set(document, supported);
  return supported;
}

/**
 * Maps chameleon paint roughness (`0.0` super-glossy latex balloon → `0.95` chalky matte)
 * into Babylon `StandardMaterial` specular power and specular intensity.
 */
export function roughnessToSpecularParams(roughness: number): {
  readonly specularPower: number;
  readonly specularIntensity: number;
} {
  const clamped = clamp(Number.isFinite(roughness) ? roughness : 0.75, 0, 0.95);
  const smoothness = 1 - clamped / 0.95;
  const specularPower = Math.round(6 + Math.pow(smoothness, 1.8) * 122);
  const specularIntensity = Math.round((0.06 + Math.pow(smoothness, 1.35) * 0.86) * 1000) / 1000;
  return { specularPower, specularIntensity };
}

/**
 * Remaps a primitive mesh's `[0..1] × [0..1]` UV buffer cleanly into a single body-zone
 * tile of `BODY_ZONE_UV_RECTS` with an inner gutter to prevent cross-zone bilinear bleed.
 */
export function remapMeshUvsToRect(mesh: Mesh, rect: UvRect, gutter = 0.012): void {
  const raw = mesh.getVerticesData(VertexBuffer.UVKind);
  if (!raw || raw.length < 2) {
    return;
  }
  const uMin = rect.u0 + gutter;
  const uSpan = Math.max(0.01, rect.u1 - rect.u0 - gutter * 2);
  const vMin = rect.v0 + gutter;
  const vSpan = Math.max(0.01, rect.v1 - rect.v0 - gutter * 2);
  const remapped = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i += 2) {
    const u = clamp(raw[i] ?? 0, 0, 1);
    const v = clamp(raw[i + 1] ?? 0, 0, 1);
    remapped[i] = uMin + u * uSpan;
    remapped[i + 1] = vMin + v * vSpan;
  }
  mesh.setVerticesData(VertexBuffer.UVKind, remapped, false);
}

/** Resolves which of the 6 body zones contains UV coordinate `(u, v)`. */
export function resolveBodyZoneFromUv(u: number, v: number): BodyZoneId {
  const cu = clamp(u, 0, 0.9999);
  const cv = clamp(v, 0, 0.9999);
  const topRow = cv >= 0.5;
  if (cu < THIRD) {
    return topRow ? "head" : "rightArm";
  }
  if (cu < TWO_THIRDS) {
    return topRow ? "torso" : "leftLeg";
  }
  return topRow ? "leftArm" : "rightLeg";
}

function getZoneCanvasRect(
  zone: BodyZoneId,
  size: number,
): { readonly x: number; readonly y: number; readonly w: number; readonly h: number } {
  const rect = BODY_ZONE_UV_RECTS[zone];
  const x = Math.floor(rect.u0 * size);
  const y = Math.floor((1 - rect.v1) * size);
  const x1 = Math.ceil(rect.u1 * size);
  const y1 = Math.ceil((1 - rect.v0) * size);
  return { x, y, w: x1 - x, h: y1 - y };
}

function adjustHexBrightness(hex: string, factor: number): string {
  const rgb = hexToRgb(hex);
  const r = clamp(Math.round(rgb.r * factor), 0, 255);
  const g = clamp(Math.round(rgb.g * factor), 0, 255);
  const b = clamp(Math.round(rgb.b * factor), 0, 255);
  return `rgb(${String(r)},${String(g)},${String(b)})`;
}

function drawDamaskMotif(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: string,
): void {
  ctx.fillStyle = color;
  // Center diamond medallion
  ctx.beginPath();
  ctx.moveTo(cx, cy - ry);
  ctx.quadraticCurveTo(cx + rx * 0.62, cy - ry * 0.3, cx + rx * 0.48, cy);
  ctx.quadraticCurveTo(cx + rx * 0.62, cy + ry * 0.3, cx, cy + ry);
  ctx.quadraticCurveTo(cx - rx * 0.62, cy + ry * 0.3, cx - rx * 0.48, cy);
  ctx.quadraticCurveTo(cx - rx * 0.62, cy - ry * 0.3, cx, cy - ry);
  ctx.closePath();
  ctx.fill();

  // Four baroque side curls
  const curls: readonly (readonly [number, number])[] = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];
  for (const [sx, sy] of curls) {
    ctx.beginPath();
    ctx.ellipse(
      cx + sx * rx * 0.62,
      cy + sy * ry * 0.42,
      rx * 0.28,
      ry * 0.16,
      sx * sy * 0.55,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
}

/**
 * Draws any of the 8 `PatternStampId`s inside a rectangular region on a 2D canvas.
 * Shared by both chameleon paint zones and procedural room textures.
 */
export function drawPatternInRect(
  ctx: CanvasRenderingContext2D,
  pattern: PatternStampId,
  primaryHex: string,
  secondaryHex: string | undefined,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const main = normalizeHex(primaryHex);
  const sec = secondaryHex ? normalizeHex(secondaryHex) : adjustHexBrightness(main, 0.68);

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  ctx.fillStyle = main;
  ctx.fillRect(x, y, w, h);

  if (pattern === "stripes") {
    const stripeCount = 6;
    const sw = w / stripeCount;
    ctx.fillStyle = sec;
    for (let i = 0; i < stripeCount; i += 2) {
      ctx.fillRect(x + i * sw, y, sw * 0.52, h);
    }
  } else if (pattern === "checker") {
    const cols = 6;
    const rows = 6;
    const cw = w / cols;
    const ch = h / rows;
    ctx.fillStyle = sec;
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if ((r + c) % 2 === 1) {
          ctx.fillRect(x + c * cw, y + r * ch, cw + 0.5, ch + 0.5);
        }
      }
    }
  } else if (pattern === "brick") {
    const rows = 6;
    const cols = 4;
    const rh = h / rows;
    const cw = w / cols;
    const mortar = Math.max(2, Math.round(Math.min(w, h) * 0.024));
    ctx.fillStyle = sec;
    ctx.fillRect(x, y, w, h);
    for (let r = 0; r < rows; r += 1) {
      const offset = r % 2 === 0 ? 0 : cw * 0.5;
      for (let c = -1; c <= cols; c += 1) {
        const shade = (r * 3 + c * 5) % 3 === 0 ? 0.92 : (r + c) % 2 === 0 ? 1.0 : 1.07;
        ctx.fillStyle = adjustHexBrightness(main, shade);
        ctx.fillRect(
          x + c * cw + offset + mortar * 0.5,
          y + r * rh + mortar * 0.5,
          cw - mortar,
          rh - mortar,
        );
      }
    }
  } else if (pattern === "spots") {
    ctx.fillStyle = sec;
    const spots: readonly (readonly [number, number, number])[] = [
      [0.2, 0.24, 0.14],
      [0.68, 0.2, 0.16],
      [0.44, 0.52, 0.17],
      [0.82, 0.62, 0.13],
      [0.22, 0.78, 0.15],
      [0.62, 0.84, 0.12],
    ];
    const baseR = Math.min(w, h);
    for (const [sx, sy, sr] of spots) {
      ctx.beginPath();
      ctx.ellipse(
        x + sx * w,
        y + sy * h,
        sr * baseR * 1.15,
        sr * baseR * 0.85,
        sx * 2.1,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  } else if (pattern === "wood") {
    const planks = 5;
    const pw = w / planks;
    for (let i = 0; i < planks; i += 1) {
      const factor = i % 2 === 0 ? 0.96 : 1.05;
      ctx.fillStyle = adjustHexBrightness(main, factor);
      ctx.fillRect(x + i * pw, y, pw, h);
      ctx.fillStyle = sec;
      ctx.fillRect(x + i * pw, y, Math.max(1.5, w * 0.012), h);
      // Subtle grain streaks
      ctx.fillStyle = adjustHexBrightness(main, 0.86);
      ctx.fillRect(x + i * pw + pw * 0.32, y, Math.max(1, w * 0.008), h);
      ctx.fillRect(x + i * pw + pw * 0.68, y, Math.max(1, w * 0.006), h);
    }
  } else if (pattern === "gradient") {
    const grad = ctx.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, sec);
    grad.addColorStop(1, main);
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);
  } else if (pattern === "smiley") {
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const r = Math.min(w, h) * 0.3;
    ctx.fillStyle = "#18181C";
    // Goofy eyes
    ctx.beginPath();
    ctx.arc(cx - r * 0.42, cy - r * 0.25, r * 0.16, 0, Math.PI * 2);
    ctx.arc(cx + r * 0.42, cy - r * 0.25, r * 0.16, 0, Math.PI * 2);
    ctx.fill();
    // Wide smile arc
    ctx.strokeStyle = "#18181C";
    ctx.lineWidth = Math.max(3, r * 0.14);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(cx, cy + r * 0.04, r * 0.55, 0.2, Math.PI - 0.2);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draws a procedural room surface texture onto any 2D canvas context.
 * Shared by `createProceduralRoomTexture` and unit tests.
 */
export function paintRoomTextureToContext(
  ctx: CanvasRenderingContext2D,
  size: number,
  pattern: RoomTextureStyle,
  primaryHex: string,
  secondaryHex?: string,
): void {
  const main = normalizeHex(primaryHex);
  const sec = secondaryHex ? normalizeHex(secondaryHex) : adjustHexBrightness(main, 0.72);

  if (pattern === "damask-green" || pattern === "backrooms-damask") {
    // Rich baroque damask wallpaper (Refs #01, #04, #08)
    ctx.fillStyle = sec;
    ctx.fillRect(0, 0, size, size);

    // Subtle vertical woven sheen stripes
    ctx.fillStyle = adjustHexBrightness(sec, 1.12);
    for (let i = 0; i < 8; i += 2) {
      ctx.fillRect((i * size) / 8, 0, size / 16, size);
    }

    // Staggered baroque damask medallions
    const cell = size / 4;
    const motifBright = adjustHexBrightness(main, 1.14);
    const motifInner = adjustHexBrightness(sec, 0.85);
    for (let row = -1; row <= 4; row += 1) {
      for (let col = -1; col <= 4; col += 1) {
        const cx = (col + (row % 2 === 0 ? 0.5 : 0)) * cell;
        const cy = (row + 0.5) * cell;
        drawDamaskMotif(ctx, cx, cy, cell * 0.42, cell * 0.44, main);
        drawDamaskMotif(ctx, cx, cy, cell * 0.25, cell * 0.28, motifBright);
        drawDamaskMotif(ctx, cx, cy, cell * 0.11, cell * 0.13, motifInner);
      }
    }
  } else if (pattern === "walnut-panel") {
    // Grand Party Mansion walnut wall paneling with raised recessed molding (Ref #07)
    ctx.fillStyle = main;
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 24; i += 1) {
      ctx.fillStyle = adjustHexBrightness(main, i % 3 === 0 ? 0.92 : 1.04);
      ctx.fillRect((i * size) / 24, 0, size / 24, size);
    }
    const pad = Math.round(size * 0.1);
    const innerW = size - pad * 2;
    const innerH = size - pad * 2;
    ctx.strokeStyle = adjustHexBrightness(main, 0.55);
    ctx.lineWidth = 8;
    ctx.strokeRect(pad, pad, innerW, innerH);
    ctx.strokeStyle = adjustHexBrightness(main, 1.32);
    ctx.lineWidth = 3;
    ctx.strokeRect(pad + 5, pad + 5, innerW - 10, innerH - 10);
    ctx.fillStyle = sec;
    ctx.fillRect(0, size - 14, size, 14);
  } else if (pattern === "marble-diamond") {
    // Cream marble ballroom tile with dark corner diamonds (Ref #07)
    ctx.fillStyle = main;
    ctx.fillRect(0, 0, size, size);
    const tiles = 4;
    const step = size / tiles;
    ctx.strokeStyle = adjustHexBrightness(main, 0.91);
    ctx.lineWidth = 2;
    for (let i = 0; i < 10; i += 1) {
      ctx.beginPath();
      ctx.moveTo(0, (i * size) / 10);
      ctx.bezierCurveTo(
        size * 0.35,
        (i * size) / 10 + 18,
        size * 0.68,
        (i * size) / 10 - 16,
        size,
        (i * size) / 10 + 6,
      );
      ctx.stroke();
    }
    ctx.strokeStyle = adjustHexBrightness(main, 0.8);
    ctx.lineWidth = 2;
    for (let i = 0; i <= tiles; i += 1) {
      const p = i * step;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }
    const dSize = step * 0.14;
    ctx.fillStyle = sec;
    for (let r = 0; r <= tiles; r += 1) {
      for (let c = 0; c <= tiles; c += 1) {
        const cx = c * step;
        const cy = r * step;
        ctx.beginPath();
        ctx.moveTo(cx, cy - dSize);
        ctx.lineTo(cx + dSize, cy);
        ctx.lineTo(cx, cy + dSize);
        ctx.lineTo(cx - dSize, cy);
        ctx.closePath();
        ctx.fill();
      }
    }
  } else if (pattern === "barn-sky") {
    // Theatrical painted turquoise studio sky backdrop with wispy clouds (Ref #02)
    const grad = ctx.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0, main);
    grad.addColorStop(0.55, sec);
    grad.addColorStop(1, main);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    ctx.fillStyle = "rgba(242, 255, 252, 0.42)";
    const puffs: readonly (readonly [number, number, number, number])[] = [
      [0.24, 0.34, 0.22, 0.09],
      [0.34, 0.3, 0.16, 0.08],
      [0.72, 0.42, 0.25, 0.1],
      [0.82, 0.38, 0.17, 0.08],
      [0.52, 0.64, 0.2, 0.07],
    ];
    for (const [px, py, rx, ry] of puffs) {
      ctx.beginPath();
      ctx.ellipse(px * size, py * size, rx * size, ry * size, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (pattern === "barn-turf") {
    // Mowed striped indoor studio lawn (Ref #02)
    const stripes = 4;
    const sw = size / stripes;
    for (let i = 0; i < stripes; i += 1) {
      ctx.fillStyle = i % 2 === 0 ? main : sec;
      ctx.fillRect(i * sw, 0, sw + 1, size);
    }
    for (let i = 0; i < 160; i += 1) {
      const gx = ((i * 73) % 251) * (size / 251);
      const gy = ((i * 139) % 251) * (size / 251);
      ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.08)" : "rgba(25,55,15,0.12)";
      ctx.fillRect(gx, gy, 2, 7);
    }
  } else if (pattern === "barn-wood") {
    // Deep red barn siding planks with crisp white horizontal trim (Ref #02)
    drawPatternInRect(ctx, "wood", main, adjustHexBrightness(main, 0.65), 0, 0, size, size);
    ctx.fillStyle = sec;
    ctx.fillRect(0, 0, size, 12);
    ctx.fillRect(0, size - 12, size, 12);
  } else if (pattern === "backrooms-carpet") {
    // Warm liminal speckled cream carpet (Ref #04)
    ctx.fillStyle = main;
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 240; i += 1) {
      const cx = ((i * 67) % 251) * (size / 251);
      const cy = ((i * 157) % 251) * (size / 251);
      ctx.fillStyle = i % 3 === 0 ? sec : adjustHexBrightness(main, 1.04);
      ctx.fillRect(cx, cy, 3, 2);
    }
  } else {
    drawPatternInRect(ctx, pattern, main, sec, 0, 0, size, size);
  }
}

/**
 * Generates a crisp procedural tiled `DynamicTexture` for room walls, floors, and architectural
 * surfaces matching Refs `#01`, `#02`, `#04`, `#07`, and `#08`.
 * Returns `null` safely in headless `NullEngine` environments.
 */
export function createProceduralRoomTexture(
  scene: Scene,
  name: string,
  pattern: RoomTextureStyle,
  primaryHex: string,
  secondaryHex?: string,
  tileScale = 1,
): DynamicTexture | null {
  if (!canCreateDynamicTexture(scene)) {
    return null;
  }

  const size =
    pattern === "damask-green" || pattern === "backrooms-damask" || pattern === "marble-diamond"
      ? 512
      : 256;
  const tex = new DynamicTexture(name, { width: size, height: size }, scene, true);
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  tex.uScale = tileScale;
  tex.vScale = tileScale;

  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D | null;
  if (!ctx) {
    tex.dispose();
    return null;
  }

  paintRoomTextureToContext(ctx, size, pattern, primaryHex, secondaryHex);
  tex.update(true);
  return tex;
}

/**
 * Renders a `ChameleonPaintState` (baseline zones + fills + pattern stamps + freehand UV brush
 * strokes) onto a square `size × size` 2D canvas context.
 */
export function paintChameleonAtlasToContext(
  ctx: CanvasRenderingContext2D,
  size: number,
  paint: ChameleonPaintState,
): void {
  const zonesWithFillInOps = new Set<BodyZoneId>();
  for (const op of paint.ops) {
    if (op.kind === "fill" || op.kind === "pattern") {
      if (op.zone === "all") {
        for (const z of BODY_ZONE_ORDER) {
          zonesWithFillInOps.add(z);
        }
      } else {
        zonesWithFillInOps.add(op.zone);
      }
    }
  }

  ctx.fillStyle = DEFAULT_CHAMELEON_HEX;
  ctx.fillRect(0, 0, size, size);

  // Paint persistent per-zone base coats for any zone whose fill/pattern op is not present
  // in `paint.ops` (e.g., evicted after MAX_PAINT_OPS strokes or synthetic state). When an
  // unpainted zone only has localized strokes, its base coat stays porcelain-white so stroke
  // #64 never snaps the entire zone solid and evicted 2-color patterns keep both colors.
  const baseZoneHex = paint.baseZoneHex;
  const baseZonePattern = paint.baseZonePattern;
  const baseZoneSecondaryHex = paint.baseZoneSecondaryHex;
  if (baseZoneHex !== undefined) {
    for (const zone of BODY_ZONE_ORDER) {
      if (zonesWithFillInOps.has(zone)) {
        continue;
      }
      const zonePattern = baseZonePattern?.[zone] ?? "solid";
      const zoneColor = normalizeHex(baseZoneHex[zone]);
      if (zonePattern === "solid" && zoneColor === DEFAULT_CHAMELEON_HEX) {
        continue;
      }
      const rect = getZoneCanvasRect(zone, size);
      drawPatternInRect(
        ctx,
        zonePattern,
        zoneColor,
        baseZoneSecondaryHex?.[zone],
        rect.x,
        rect.y,
        rect.w,
        rect.h,
      );
    }
  } else if (paint.ops.length === 0 || paint.ops.length >= MAX_PAINT_OPS) {
    for (const zone of BODY_ZONE_ORDER) {
      if (!zonesWithFillInOps.has(zone)) {
        const zonePattern = paint.zonePattern[zone];
        const zoneColor = normalizeHex(paint.zoneHex[zone]);
        if (zonePattern === "solid" && zoneColor === DEFAULT_CHAMELEON_HEX) {
          continue;
        }
        const rect = getZoneCanvasRect(zone, size);
        drawPatternInRect(ctx, zonePattern, zoneColor, undefined, rect.x, rect.y, rect.w, rect.h);
      }
    }
  }

  for (const op of paint.ops) {
    if (op.kind === "fill" || op.kind === "pattern") {
      const pattern: PatternStampId = op.kind === "pattern" ? (op.pattern ?? "solid") : "solid";
      const targets: readonly BodyZoneId[] = op.zone === "all" ? BODY_ZONE_ORDER : [op.zone];
      for (const zone of targets) {
        const rect = getZoneCanvasRect(zone, size);
        drawPatternInRect(
          ctx,
          pattern,
          op.colorHex,
          op.secondaryHex,
          rect.x,
          rect.y,
          rect.w,
          rect.h,
        );
      }
    } else {
      const u = clamp(op.u ?? 0.5, 0, 1);
      const v = clamp(op.v ?? 0.5, 0, 1);
      const radiusPx = Math.max(3, clamp(op.radiusUv ?? 0.06, 0.015, 0.14) * size);
      const cx = u * size;
      const cy = (1 - v) * size;
      const zone: BodyZoneId = op.zone === "all" ? resolveBodyZoneFromUv(u, v) : op.zone;
      const clipRect = getZoneCanvasRect(zone, size);

      ctx.save();
      ctx.beginPath();
      ctx.rect(clipRect.x, clipRect.y, clipRect.w, clipRect.h);
      ctx.clip();
      ctx.fillStyle = normalizeHex(op.colorHex);
      ctx.beginPath();
      ctx.arc(cx, cy, radiusPx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

/**
 * Manages a single chameleon's real-time painted `StandardMaterial` + UV-atlas `DynamicTexture`.
 * Redraws and uploads to WebGL ONLY when `paint.revision` changes (zero per-frame GPU churn).
 * Gracefully falls back to a solid-colored `StandardMaterial` under headless `NullEngine`.
 */
export class ChameleonPaintSurface {
  readonly material: StandardMaterial;
  readonly resolution: number;

  private readonly texture: DynamicTexture | null;
  private readonly specularScratch = new Color3(0.2, 0.2, 0.2);
  private lastRevision = -1;
  private lastRoughness = -1;
  private disposed = false;

  constructor(scene: Scene, name: string, resolution: number, maxSimultaneousLights = 4) {
    this.resolution = resolution;
    this.material = new StandardMaterial(`${name}-mat`, scene);
    this.material.maxSimultaneousLights = maxSimultaneousLights;
    this.material.ambientColor = new Color3(0.28, 0.28, 0.28);
    this.material.emissiveColor = Color3.Black();

    if (canCreateDynamicTexture(scene)) {
      const dynTex = new DynamicTexture(
        `${name}-tex`,
        { width: resolution, height: resolution },
        scene,
        false, // generateMipMaps = false for fast real-time brush updates
      );
      dynTex.wrapU = Texture.CLAMP_ADDRESSMODE;
      dynTex.wrapV = Texture.CLAMP_ADDRESSMODE;
      this.texture = dynTex;
      this.material.diffuseTexture = dynTex;
      this.material.diffuseColor = Color3.White();
    } else {
      this.texture = null;
      this.material.diffuseColor = Color3.FromHexString(DEFAULT_CHAMELEON_HEX);
    }
  }

  /**
   * Synchronizes the chameleon's painted coat and roughness glossiness.
   * Returns `true` if a texture or material update occurred.
   */
  sync(paint: ChameleonPaintState): boolean {
    if (this.disposed) {
      return false;
    }

    let updated = false;

    if (paint.roughness !== this.lastRoughness) {
      this.lastRoughness = paint.roughness;
      const spec = roughnessToSpecularParams(paint.roughness);
      this.material.specularPower = spec.specularPower;
      this.specularScratch.set(
        spec.specularIntensity,
        spec.specularIntensity,
        spec.specularIntensity,
      );
      this.material.specularColor.copyFrom(this.specularScratch);
      updated = true;
    }

    if (paint.revision !== this.lastRevision) {
      this.lastRevision = paint.revision;
      if (this.texture) {
        this.redrawAtlas(paint);
      } else {
        setColor3FromHex(this.material.diffuseColor, paint.baseHex);
      }
      updated = true;
    }

    return updated;
  }

  /** Applies or clears a subtle emissive highlight rim during Spotted / Reveal finale. */
  setRevealHighlight(color: Color3 | null): void {
    if (this.disposed) {
      return;
    }
    if (color) {
      this.material.emissiveColor.copyFrom(color);
    } else {
      this.material.emissiveColor.set(0, 0, 0);
    }
  }

  private redrawAtlas(paint: ChameleonPaintState): void {
    if (!this.texture) {
      return;
    }
    const ctx = this.texture.getContext() as unknown as CanvasRenderingContext2D | null;
    if (!ctx) {
      return;
    }
    paintChameleonAtlasToContext(ctx, this.resolution, paint);
    this.texture.update(true);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.texture?.dispose();
    this.material.dispose();
  }
}
