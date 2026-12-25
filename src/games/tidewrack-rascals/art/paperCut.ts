import { shrink } from "./bitmaps.ts";

export interface Pt {
  readonly x: number;
  readonly y: number;
}

export interface CutRng {
  next(): number;
}

/** FNV-1a hash -> mulberry32, so every asset id always bakes the same print. */
export function createCutRng(key: string): CutRng {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i += 1) {
    h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  }
  let a = h >>> 0;
  return {
    next(): number {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

/** Jitters corners and bows each edge slightly inward: scissors, not vectors. */
export function traceCutPath(
  ctx: CanvasRenderingContext2D,
  points: readonly Pt[],
  rng: CutRng,
  jitter: number,
  bow: number,
): void {
  const cut = points.map((p) => ({
    x: p.x + (rng.next() - 0.5) * 2 * jitter,
    y: p.y + (rng.next() - 0.5) * 2 * jitter,
  }));
  const first = cut[0];
  if (!first) return;
  let cx = 0;
  let cy = 0;
  for (const p of cut) {
    cx += p.x / cut.length;
    cy += p.y / cut.length;
  }
  ctx.beginPath();
  ctx.moveTo(first.x, first.y);
  for (let i = 0; i < cut.length; i += 1) {
    const a = cut[i];
    const b = cut[(i + 1) % cut.length];
    if (!a || !b) continue;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const d = Math.max(1, Math.hypot(cx - mx, cy - my));
    ctx.quadraticCurveTo(mx + ((cx - mx) / d) * bow, my + ((cy - my) / d) * bow, b.x, b.y);
  }
  ctx.closePath();
}

/** One tapered lens-shaped gouge centred at (x, y). */
export function fillGouge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  length: number,
  width: number,
  angleRad: number,
): void {
  const dx = Math.cos(angleRad) * length * 0.5;
  const dy = Math.sin(angleRad) * length * 0.5;
  const nx = -Math.sin(angleRad) * width;
  const ny = Math.cos(angleRad) * width;
  ctx.beginPath();
  ctx.moveTo(x - dx, y - dy);
  ctx.quadraticCurveTo(x + nx, y + ny, x + dx, y + dy);
  ctx.quadraticCurveTo(x - nx, y - ny, x - dx, y - dy);
  ctx.closePath();
  ctx.fill();
}

export interface GougePlane {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly angleRad: number;
  /** Distance between gouge rows, px. */
  readonly pitch: number;
  readonly length: number;
  readonly width: number;
  /** 0..1 fraction of gouges kept. */
  readonly density: number;
}

/** Combed gouges in one direction. Caller sets fillStyle and clips first. */
export function fillGougePlane(
  ctx: CanvasRenderingContext2D,
  plane: GougePlane,
  rng: CutRng,
): void {
  const reach = Math.hypot(plane.w, plane.h) / 2;
  const ux = Math.cos(plane.angleRad);
  const uy = Math.sin(plane.angleRad);
  const cx = plane.x + plane.w / 2;
  const cy = plane.y + plane.h / 2;
  for (let v = -reach; v <= reach; v += plane.pitch) {
    for (let u = -reach; u <= reach; u += plane.length * 1.25) {
      const keep = rng.next() <= plane.density;
      const ju = u + (rng.next() - 0.5) * plane.length * 0.5;
      const jv = v + (rng.next() - 0.5) * plane.pitch * 0.3;
      const len = plane.length * (0.7 + rng.next() * 0.6);
      const wid = plane.width * (0.75 + rng.next() * 0.5);
      const x = cx + ux * ju - uy * jv;
      const y = cy + uy * ju + ux * jv;
      const inside = x > plane.x && x < plane.x + plane.w && y > plane.y && y < plane.y + plane.h;
      if (keep && inside) fillGouge(ctx, x, y, len, wid, plane.angleRad);
    }
  }
}

interface CutShape {
  readonly points: readonly Pt[];
  /** Colour plate; null leaves the shape as solid key ink. */
  readonly fill: string | null;
  /** Plate slip for the fill colour, px. */
  readonly slipX: number;
  readonly slipY: number;
  readonly ink: string;
  readonly contour: number;
  readonly jitter: number;
  readonly bow: number;
  readonly gouge?: Omit<GougePlane, "x" | "y" | "w" | "h"> & { readonly color: string };
}

/** Key plate first (solid ink), then the smaller slipped colour plate, then gouges clipped to it. */
export function printCutShape(ctx: CanvasRenderingContext2D, shape: CutShape, rng: CutRng): void {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of shape.points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  ctx.fillStyle = shape.ink;
  traceCutPath(ctx, shape.points, rng, shape.jitter, shape.bow);
  ctx.fill();
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const sx = Math.max(0.1, 1 - (shape.contour * 2) / Math.max(1, maxX - minX));
  const sy = Math.max(0.1, 1 - (shape.contour * 2) / Math.max(1, maxY - minY));
  ctx.save();
  if (shape.fill !== null) {
    const inner = shape.points.map((p) => ({
      x: cx + (p.x - cx) * sx + shape.slipX,
      y: cy + (p.y - cy) * sy + shape.slipY,
    }));
    ctx.fillStyle = shape.fill;
    traceCutPath(ctx, inner, rng, shape.jitter * 0.6, shape.bow);
    ctx.fill();
  } else {
    traceCutPath(ctx, shape.points, rng, 0, shape.bow);
  }
  if (shape.gouge) {
    ctx.clip();
    ctx.fillStyle = shape.gouge.color;
    fillGougePlane(ctx, { ...shape.gouge, x: minX, y: minY, w: maxX - minX, h: maxY - minY }, rng);
  }
  ctx.restore();
}

/** Punches streaky specks out of whatever is already painted. coverage 0.01-0.02. */
function wearInk(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  coverage: number,
  rng: CutRng,
): void {
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
  const count = Math.round((w * h * coverage) / 3);
  for (let i = 0; i < count; i += 1) {
    const r = 0.4 + rng.next() * 0.9;
    ctx.fillRect(rng.next() * w, rng.next() * h, r * 2.2, r);
  }
}

const BAKE_SCALE = 2;

function layer(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(w * BAKE_SCALE);
  canvas.height = Math.ceil(h * BAKE_SCALE);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(BAKE_SCALE, BAKE_SCALE);
  return [canvas, ctx];
}

function silhouette(source: HTMLCanvasElement, w: number, h: number, color: string) {
  const made = layer(w, h);
  if (!made) return null;
  const [canvas, ctx] = made;
  ctx.drawImage(source, 0, 0, w, h);
  ctx.globalCompositeOperation = "source-in";
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  return canvas;
}

interface PrintOptions {
  readonly key: string;
  readonly w: number;
  readonly h: number;
  readonly wear: number;
  /** Cream paper left around the print, px. 2 for animals so they read on dark parts; 0 otherwise. */
  readonly margin: number;
  readonly marginColor: string;
  /** Hard shadow offset; 0 for pieces that sit flush in a raft. */
  readonly liftX: number;
  readonly liftY: number;
  readonly shadowColor: string;
}

/** Full pipeline: paint -> wear -> paper margin -> hard shadow. Runs once, inside a cached Canvas. */
export function bakePrint(
  target: CanvasRenderingContext2D,
  options: PrintOptions,
  paint: (ctx: CanvasRenderingContext2D) => void,
): void {
  const { w, h, margin } = options;
  const made = layer(w, h);
  if (!made) return;
  const [print, ctx] = made;
  ctx.save();
  paint(ctx);
  ctx.restore();
  ctx.save();
  wearInk(ctx, w, h, options.wear, createCutRng(`${options.key}|wear`));
  ctx.restore();

  if (options.liftX !== 0 || options.liftY !== 0) {
    const shadow = silhouette(print, w, h, options.shadowColor);
    if (shadow) {
      target.drawImage(shadow, options.liftX, options.liftY, w, h);
      shrink(shadow);
    }
  }
  if (margin > 0) {
    const paper = silhouette(print, w, h, options.marginColor);
    for (let i = 0; paper && i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      target.drawImage(paper, Math.cos(a) * margin, Math.sin(a) * margin, w, h);
    }
    if (paper) shrink(paper);
  }
  target.drawImage(print, 0, 0, w, h);
  shrink(print);
}
