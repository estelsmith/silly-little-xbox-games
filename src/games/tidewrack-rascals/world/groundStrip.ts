import { type Actor, BoundingBox, type ExcaliburGraphicsContext } from "excalibur";
import { VecPool } from "../../../shared/vecPool.ts";
import { type ExtraArtId, getArt } from "../art/artRegistry.ts";
import { CELL, VIEW_H, VIEW_W } from "../contracts.ts";
import { createDrawnActor, paint, type SpriteHost } from "./entityPools.ts";

const FILL_BOTTOM = VIEW_H + 8;
const EDGE_W = 3.4;

/** Straight to the batch: `Canvas.draw` would save and restore the whole context per tile. */
function drawTile(ctx: ExcaliburGraphicsContext, id: ExtraArtId, x: number, y: number): void {
  const art = getArt(id);
  if (art.dirty) {
    art.rasterize();
  }
  const bitmap = art.ctx.canvas;
  ctx.drawImage(bitmap, 0, 0, CELL * art.quality, CELL * art.quality, x, y, CELL, CELL);
}

/** Turfed earth in 64 px columns, drawn by one actor so a whole island costs one entity. */
export class GroundStrip {
  readonly actor: Actor;
  /** World y of the turf, one per column. */
  readonly tops: number[] = [];
  /** World x at the left edge of the screen. */
  scrollX = 0;
  private readonly corners = new VecPool(64);

  constructor(host: SpriteHost, name: string, z: number, worldWidth: number) {
    this.actor = createDrawnActor(
      host,
      name,
      z,
      new BoundingBox(0, 0, worldWidth, FILL_BOTTOM),
      (ctx) => {
        this.draw(ctx);
      },
    );
  }

  private draw(ctx: ExcaliburGraphicsContext): void {
    this.corners.reset();
    const left = this.scrollX;
    const first = Math.max(0, Math.floor(left / CELL));
    const last = Math.min(this.tops.length - 1, Math.floor((left + VIEW_W) / CELL));
    for (let tile = first; tile <= last; tile += 1) {
      const x = tile * CELL;
      const top = this.tops[tile] ?? FILL_BOTTOM;
      drawTile(ctx, tile % 2 === 0 ? "set/groundTopA" : "set/groundTopB", x, top);
      for (let y = top + CELL; y < FILL_BOTTOM; y += CELL) {
        drawTile(ctx, "set/groundFill", x, y);
      }
    }
    // Inked cliff edges wherever two columns differ, and at the ends.
    for (let tile = first; tile <= last + 1; tile += 1) {
      const here = this.tops[tile] ?? FILL_BOTTOM;
      const before = tile > 0 ? (this.tops[tile - 1] ?? FILL_BOTTOM) : here;
      if (here !== before) {
        const x = tile * CELL - (here < before ? 0 : EDGE_W);
        const top = Math.min(here, before);
        const height = Math.abs(here - before) + EDGE_W;
        ctx.drawRectangle(this.corners.next(x, top), EDGE_W, height, paint("ink"));
      }
    }
  }
}
