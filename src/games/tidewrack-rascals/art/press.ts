import { type Plate, plateColor, plateSlip } from "./palette.ts";
import {
  createCutRng,
  type CutRng,
  fillGougePlane,
  type GougePlane,
  printCutShape,
  type Pt,
  traceCutPath,
} from "./paperCut.ts";

/** x, y, x, y, ... in logical pixels. */
type Outline = readonly number[];

interface Gouge {
  readonly ink: Plate;
  readonly angle: number;
  readonly pitch: number;
  readonly length: number;
  readonly width: number;
  readonly density: number;
}

export function gouge(
  ink: Plate,
  angle: number,
  pitch = 6,
  length = 9,
  width = 1.3,
  density = 0.7,
): Gouge {
  return { ink, angle, pitch, length, width, density };
}

interface CutOptions {
  /** Key-ink contour, px. */
  readonly c?: number;
  readonly jitter?: number;
  readonly bow?: number;
  readonly gouge?: Gouge;
  /** Key plate colour. */
  readonly key?: Plate;
}

/** One sprite being printed. Every shape has its own seed, so adding one never disturbs the rest. */
export class Press {
  readonly ctx: CanvasRenderingContext2D;
  private readonly key: string;

  constructor(ctx: CanvasRenderingContext2D, key: string) {
    this.ctx = ctx;
    this.key = key;
  }

  rng(part: string): CutRng {
    return createCutRng(`${this.key}|${part}`);
  }

  /** Runs `paint` turned by `angle` about (x, y), after moving it by (dx, dy). */
  posed(x: number, y: number, angle: number, dx: number, dy: number, paint: () => void): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x + dx, y + dy);
    ctx.rotate(angle);
    ctx.translate(-x, -y);
    paint();
    ctx.restore();
  }

  /** Convex-ish shape: the colour plate shrinks toward the middle, so the contour swells and tapers. */
  cut(part: string, outline: Outline, fill: Plate | null, options: CutOptions = {}): void {
    const slip = fill === null ? { x: 0, y: 0 } : plateSlip(fill);
    const contour = options.c ?? 3;
    const slipScale = Math.min(1, contour / 2.4);
    const cut = options.gouge;
    printCutShape(
      this.ctx,
      {
        points: toPoints(outline),
        fill: fill === null ? null : plateColor(fill),
        slipX: slip.x * slipScale,
        slipY: slip.y * slipScale,
        ink: plateColor(options.key ?? "ink"),
        contour,
        jitter: options.jitter ?? 0.8,
        bow: options.bow ?? 1,
        ...(cut
          ? {
              gouge: {
                color: plateColor(cut.ink),
                angleRad: cut.angle,
                pitch: cut.pitch,
                length: cut.length,
                width: cut.width,
                density: cut.density,
              },
            }
          : {}),
      },
      this.rng(part),
    );
  }

  /** Bent shape: the contour is stroked inside the cut edge, which survives concave outlines. */
  hollow(part: string, outline: Outline, fill: Plate, options: CutOptions = {}): void {
    const { ctx } = this;
    const jitter = options.jitter ?? 0.8;
    const bow = options.bow ?? 1;
    const contour = options.c ?? 3;
    const points = toPoints(outline);
    ctx.save();
    traceCutPath(ctx, points, this.rng(part), jitter, bow);
    ctx.fillStyle = plateColor(fill);
    ctx.fill();
    ctx.clip();
    if (options.gouge) this.comb(part, outline, options.gouge);
    if (contour > 0) {
      traceCutPath(ctx, points, this.rng(part), jitter, bow);
      ctx.strokeStyle = plateColor(options.key ?? "ink");
      ctx.lineWidth = contour * 2;
      ctx.lineJoin = "round";
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Flat plate with no contour. */
  flat(part: string, outline: Outline, ink: Plate, jitter = 0.6, bow = 0.6): void {
    traceCutPath(this.ctx, toPoints(outline), this.rng(part), jitter, bow);
    this.ctx.fillStyle = plateColor(ink);
    this.ctx.fill();
  }

  /** Gouges clipped to an outline that is already printed. */
  gouged(part: string, outline: Outline, cut: Gouge): void {
    const { ctx } = this;
    ctx.save();
    traceCutPath(ctx, toPoints(outline), this.rng(part), 0, 0);
    ctx.clip();
    this.comb(part, outline, cut);
    ctx.restore();
  }

  /** Tapered band along a line: tails, limbs, ropes and creases. */
  ribbon(
    part: string,
    spine: Outline,
    fromWidth: number,
    toWidth: number,
    fill: Plate | null,
    options: CutOptions = {},
  ): void {
    const outline = bandOutline(spine, fromWidth, toWidth);
    if (fill === null) this.flat(part, outline, options.key ?? "ink", options.jitter ?? 0.3, 0);
    else this.hollow(part, outline, fill, { bow: 0, jitter: 0.4, ...options });
  }

  /** Smooth ink stroke for mouths and creases. */
  curve(outline: Outline, width: number, ink: Plate = "ink"): void {
    const { ctx } = this;
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0, x2 = 0, y2 = 0] = outline;
    ctx.strokeStyle = plateColor(ink);
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(x1, y1, x2, y2);
    ctx.stroke();
  }

  dot(x: number, y: number, rx: number, ry = rx, ink: Plate = "ink"): void {
    const { ctx } = this;
    ctx.fillStyle = plateColor(ink);
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  private comb(part: string, outline: Outline, cut: Gouge): void {
    const box = bounds(outline);
    const plane: GougePlane = {
      ...box,
      angleRad: cut.angle,
      pitch: cut.pitch,
      length: cut.length,
      width: cut.width,
      density: cut.density,
    };
    this.ctx.fillStyle = plateColor(cut.ink);
    fillGougePlane(this.ctx, plane, this.rng(`${part}|gouge`));
  }
}

function toPoints(outline: Outline): Pt[] {
  const points: Pt[] = [];
  for (let i = 0; i + 1 < outline.length; i += 2) {
    points.push({ x: outline[i] ?? 0, y: outline[i + 1] ?? 0 });
  }
  return points;
}

function bounds(outline: Outline): { x: number; y: number; w: number; h: number } {
  const xs = outline.filter((_, i) => i % 2 === 0);
  const ys = outline.filter((_, i) => i % 2 === 1);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Polygon around a spine, wide at one end and narrow at the other. */
function bandOutline(spine: Outline, fromWidth: number, toWidth: number): number[] {
  const points = toPoints(spine);
  const left: number[] = [];
  const right: number[] = [];
  points.forEach((p, i) => {
    const before = points[Math.max(0, i - 1)] ?? p;
    const after = points[Math.min(points.length - 1, i + 1)] ?? p;
    const length = Math.max(0.001, Math.hypot(after.x - before.x, after.y - before.y));
    const half = (fromWidth + ((toWidth - fromWidth) * i) / Math.max(1, points.length - 1)) / 2;
    const nx = (-(after.y - before.y) / length) * half;
    const ny = ((after.x - before.x) / length) * half;
    left.push(p.x + nx, p.y + ny);
    right.unshift(p.x - nx, p.y - ny);
  });
  return [...left, ...right];
}

/** Hand-cut oval. */
export function oval(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  sides = 12,
  from = 0,
): number[] {
  const outline: number[] = [];
  for (let i = 0; i < sides; i += 1) {
    const a = from + (i / sides) * Math.PI * 2;
    outline.push(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry);
  }
  return outline;
}

export function box(x: number, y: number, w: number, h: number): number[] {
  return [x, y, x + w, y, x + w, y + h, x, y + h];
}

/** Everything needed to bake one art id. */
export interface ArtSheet {
  readonly width: number;
  readonly height: number;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly wear: number;
  readonly margin: number;
  readonly lift: boolean;
  /** 1 for the big sky, 2 for everything else. */
  readonly quality?: 1 | 2;
  /** Skips the wear, margin and shadow passes: big flat backdrops. */
  readonly plain?: boolean;
  readonly paint: (press: Press) => void;
}
