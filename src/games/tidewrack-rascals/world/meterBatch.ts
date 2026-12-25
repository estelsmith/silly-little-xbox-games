import { type Actor, BoundingBox, type ExcaliburGraphicsContext } from "excalibur";
import { VecPool } from "../../../shared/vecPool.ts";
import type { InkName } from "../art/palette.ts";
import { createDrawnActor, paint, type SpriteHost } from "./entityPools.ts";

const HEIGHT = 10;
const EDGE = 2.5;

/** Small paper gauges over things that are being hurt, mended or dug. One entity for all of them. */
export class MeterBatch {
  readonly actor: Actor;
  private readonly xs: number[] = [];
  private readonly ys: number[] = [];
  private readonly widths: number[] = [];
  private readonly ratios: number[] = [];
  private readonly inks: InkName[] = [];
  private readonly corners: VecPool;
  private count = 0;

  constructor(
    host: SpriteHost,
    private readonly capacity: number,
    z: number,
  ) {
    this.corners = new VecPool(capacity * 3);
    this.actor = createDrawnActor(host, "meters", z, new BoundingBox(0, 0, 1280, 720), (ctx) => {
      this.draw(ctx);
    });
  }

  get active(): number {
    return this.count;
  }

  begin(): void {
    this.count = 0;
  }

  /** Centred on x, with y at its top edge. */
  add(x: number, y: number, width: number, ratio: number, ink: InkName): void {
    if (this.count >= this.capacity) {
      return;
    }
    const i = this.count;
    this.xs[i] = x - width / 2;
    this.ys[i] = y;
    this.widths[i] = width;
    this.ratios[i] = Math.min(1, Math.max(0, ratio));
    this.inks[i] = ink;
    this.count += 1;
  }

  private draw(ctx: ExcaliburGraphicsContext): void {
    this.corners.reset();
    for (let i = 0; i < this.count; i += 1) {
      const x = this.xs[i] ?? 0;
      const y = this.ys[i] ?? 0;
      const width = this.widths[i] ?? 0;
      const inside = width - EDGE * 2;
      ctx.drawRectangle(this.corners.next(x, y), width, HEIGHT, paint("ink"));
      ctx.drawRectangle(
        this.corners.next(x + EDGE, y + EDGE),
        inside,
        HEIGHT - EDGE * 2,
        paint("cream"),
      );
      ctx.drawRectangle(
        this.corners.next(x + EDGE, y + EDGE),
        inside * (this.ratios[i] ?? 0),
        HEIGHT - EDGE * 2,
        paint(this.inks[i] ?? "coral"),
      );
    }
  }
}
