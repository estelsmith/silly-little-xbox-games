/** For tests only: an engine that owns nothing but textures, and says which ones it let go. */
import { type Engine, ExcaliburGraphicsContextWebGL, type Scene } from "excalibur";
import { type Mock, vi } from "vitest";

export function createTextureEngine(): {
  readonly engine: Engine;
  readonly freed: Mock<(bitmap: HTMLCanvasElement) => void>;
} {
  const freed = vi.fn<(bitmap: HTMLCanvasElement) => void>();
  const graphicsContext = Object.create(ExcaliburGraphicsContextWebGL.prototype, {
    textureLoader: { value: { delete: freed } },
  }) as ExcaliburGraphicsContextWebGL;
  return { engine: { graphicsContext } as unknown as Engine, freed };
}

export function watchTextures(scene: Scene): Mock<(bitmap: HTMLCanvasElement) => void> {
  const { engine, freed } = createTextureEngine();
  Object.defineProperty(scene, "engine", { configurable: true, value: engine });
  return freed;
}
