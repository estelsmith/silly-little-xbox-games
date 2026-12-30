import { describe, expect, it } from "vitest";
import { createScreenGrimeCanvas } from "./screenGrime.ts";

/** Records the film bitmap; drops and drips are gradient fills the stub ignores. */
function paint(kind: "blood" | "tar"): { width: number; height: number; data: Uint8ClampedArray } {
  const painted: Uint8ClampedArray[] = [];
  const noop = (): void => {};
  const gradient = { addColorStop: noop };
  const ctx = {
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: (image: { data: Uint8ClampedArray }) => {
      painted.push(image.data);
    },
    createRadialGradient: () => gradient,
    createLinearGradient: () => gradient,
    save: noop,
    restore: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    closePath: noop,
    fill: noop,
  };
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  const doc = { createElement: () => canvas } as unknown as Document;
  createScreenGrimeCanvas(doc, kind);
  const film = painted.at(-1);
  if (!film) {
    throw new Error("nothing painted");
  }
  return { width: canvas.width, height: canvas.height, data: film };
}

describe("screen grime", () => {
  it.each(["blood", "tar"] as const)(
    "%s covers the edges and leaves the aiming area clear",
    (kind) => {
      const { width, height, data } = paint(kind);
      const alphaAt = (x: number, y: number): number => data[(y * width + x) * 4 + 3] ?? 0;
      let centre = 0;
      for (let y = Math.floor(height * 0.35); y < height * 0.65; y += 1) {
        for (let x = Math.floor(width * 0.35); x < width * 0.65; x += 1) {
          centre = Math.max(centre, alphaAt(x, y));
        }
      }
      expect(centre).toBe(0);

      let corner = 0;
      for (let i = 0; i < 20; i += 1) {
        corner += alphaAt(i, i) / 20;
      }
      expect(corner).toBeGreaterThan(150);
    },
  );
});
