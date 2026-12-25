import { type Canvas, type Engine, ExcaliburGraphicsContextWebGL } from "excalibur";

/**
 * Gives a picture's memory back at once: its texture, and the pixels behind it. Left alone, both
 * would wait for the engine's texture sweep, so quick visits would pile up. Take the picture off
 * every actor first, and never draw it again.
 */
export function freePicture(picture: Canvas, engine: Engine | undefined): void {
  const bitmap = picture.ctx.canvas;
  const context = engine?.graphicsContext;
  if (context instanceof ExcaliburGraphicsContextWebGL) {
    context.textureLoader.delete(bitmap);
  }
  shrink(bitmap);
}

/** One pixel, not none: drawing an empty canvas throws. */
export function shrink(bitmap: HTMLCanvasElement): void {
  bitmap.width = 1;
  bitmap.height = 1;
}
