import { UI_FONT_FAMILY } from "../../../shared/ui.ts";
import { INK, type InkName, SHADOW } from "./palette.ts";
import { createCutRng, type Pt } from "./paperCut.ts";

export interface PaperPanelOptions {
  /** Seeds the cut edge, so the same panel always has the same outline. */
  readonly key: string;
  readonly fill: InkName;
  /** 5 px mustard outline. */
  readonly focused?: boolean;
  readonly dashed?: boolean;
}

const EDGE_STEP = 90;
const CONTOUR = 3;
const FOCUS = 5;

/** Rectangle cut with scissors: snipped corners and slightly wandering edges. */
function cutPanel(x: number, y: number, w: number, h: number, key: string): Pt[] {
  const rng = createCutRng(key);
  const wander = (): number => (rng.next() - 0.5) * 2.4;
  const snip = Math.min(7, w * 0.12, h * 0.12);
  const points: Pt[] = [];
  const edge = (x0: number, y0: number, x1: number, y1: number): void => {
    const steps = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / EDGE_STEP));
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      points.push({ x: x0 + (x1 - x0) * t + wander(), y: y0 + (y1 - y0) * t + wander() });
    }
  };
  edge(x + snip, y, x + w - snip, y);
  edge(x + w, y + snip, x + w, y + h - snip);
  edge(x + w - snip, y + h, x + snip, y + h);
  edge(x, y + h - snip, x, y + snip);
  return points;
}

function trace(ctx: CanvasRenderingContext2D, points: readonly Pt[], dx = 0, dy = 0): void {
  ctx.beginPath();
  points.forEach((p, i) => {
    if (i === 0) ctx.moveTo(p.x + dx, p.y + dy);
    else ctx.lineTo(p.x + dx, p.y + dy);
  });
  ctx.closePath();
}

/** Plain paper with an ink edge and a hard shadow. No gouges or wear: text goes on top. */
export function drawPaperPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  options: PaperPanelOptions,
): void {
  const points = cutPanel(x, y, w, h, options.key);
  ctx.save();
  ctx.lineJoin = "round";
  ctx.fillStyle = SHADOW;
  trace(ctx, points, 4, 5);
  ctx.fill();
  if (options.focused) {
    ctx.strokeStyle = INK.ink;
    ctx.lineWidth = (FOCUS + CONTOUR + 1.5) * 2;
    trace(ctx, points);
    ctx.stroke();
    ctx.strokeStyle = INK.mustard;
    ctx.lineWidth = (FOCUS + CONTOUR / 2) * 2;
    ctx.stroke();
  }
  ctx.fillStyle = INK[options.fill];
  trace(ctx, points);
  ctx.fill();
  if (options.dashed) ctx.setLineDash([12, 8]);
  ctx.strokeStyle = options.fill === "ink" ? INK.cream : INK.ink;
  ctx.lineWidth = CONTOUR;
  ctx.stroke();
  ctx.restore();
}

interface PaperTextOptions {
  readonly size: number;
  readonly ink: InkName;
  readonly bold?: boolean;
  readonly align?: CanvasTextAlign;
  /** Shrinks the type to fit. */
  readonly maxWidth?: number;
}

/** One line of type, vertically centred on y. */
export function drawPaperText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  options: PaperTextOptions,
): void {
  const font = (size: number): string =>
    `${options.bold ? "bold " : ""}${size.toFixed(1)}px ${UI_FONT_FAMILY}`;
  ctx.save();
  ctx.font = font(options.size);
  if (options.maxWidth !== undefined) {
    const { width } = ctx.measureText(text);
    if (width > options.maxWidth) ctx.font = font((options.size * options.maxWidth) / width);
  }
  ctx.fillStyle = INK[options.ink];
  ctx.textAlign = options.align ?? "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y);
  ctx.restore();
}
