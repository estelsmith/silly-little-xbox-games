import { vec, type Vector } from "excalibur";

/**
 * Pre-allocated growable `Vector` pool for Excalibur `onPostDraw` callbacks.
 *
 * Excalibur's WebGL context queues `drawLine` / `drawCircle` / `drawRectangle`
 * `Vector` arguments by reference until end-of-frame `flush()`, so every draw
 * call within a frame needs a distinct `Vector` instance. Call `reset()` at the
 * start of `onPostDraw` and `next(x, y)` for each coordinate to avoid per-frame
 * allocations and endpoint aliasing.
 */
export class VecPool {
  private readonly items: Vector[];
  private cursor = 0;

  constructor(initialSize = 64) {
    const safeSize = Math.max(0, Math.floor(initialSize));
    this.items = Array.from({ length: safeSize }, () => vec(0, 0));
  }

  reset(): void {
    this.cursor = 0;
  }

  next(x: number, y: number): Vector {
    let v = this.items[this.cursor];
    if (!v) {
      v = vec(x, y);
      this.items.push(v);
    } else {
      v.setTo(x, y);
    }
    this.cursor += 1;
    return v;
  }
}
