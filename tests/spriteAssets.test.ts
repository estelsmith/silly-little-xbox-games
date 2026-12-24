import { Sprite } from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  createManagedSpriteSheet,
  selectAnimationFrameIndex,
  type CompiledSpriteAsset,
} from "../src/shared/spriteAssets.ts";
import { installCanvasMock } from "./helpers/canvasMock.ts";

const SAMPLE_ASSET: CompiledSpriteAsset = {
  id: "frog",
  url: "data:image/png;base64,iVBORw0KGgo=",
  kind: "spritesheet",
  cellWidth: 112,
  cellHeight: 112,
  logicalWidth: 56,
  logicalHeight: 56,
  hiDpiScale: 2,
  columns: 4,
  rows: 1,
  frameCount: 4,
  frameNames: ["idle", "crouch", "leap_launch", "leap_stretch"],
  animations: {
    idle: { frames: [0, 1], fps: 2, loop: true },
    hop: { frames: [1, 2, 3, 0], fps: 20, loop: false },
  },
};

class FakeImage {
  src = "";
  width = 0;
  height = 0;
  naturalWidth = 0;
  naturalHeight = 0;
  addEventListener = vi.fn();
  removeEventListener = vi.fn();
}

describe("shared spriteAssets runtime helpers", () => {
  let restoreCanvas: () => void;

  beforeAll(() => {
    restoreCanvas = installCanvasMock();
  });

  afterAll(() => {
    restoreCanvas();
  });

  it("selectAnimationFrameIndex handles looping, clamping, empty frames, and non-finite time", () => {
    const loopAnim = { frames: [0, 1, 2], fps: 4, loop: true };
    expect(selectAnimationFrameIndex(loopAnim, 0)).toBe(0);
    expect(selectAnimationFrameIndex(loopAnim, 0.25)).toBe(1);
    expect(selectAnimationFrameIndex(loopAnim, 0.75)).toBe(0);
    expect(selectAnimationFrameIndex(loopAnim, -5)).toBe(0);
    expect(selectAnimationFrameIndex(loopAnim, Number.NaN)).toBe(0);

    const onceAnim = { frames: [1, 2, 3], fps: 10, loop: false };
    expect(selectAnimationFrameIndex(onceAnim, 0.05)).toBe(1);
    expect(selectAnimationFrameIndex(onceAnim, 0.15)).toBe(2);
    expect(selectAnimationFrameIndex(onceAnim, 5.0)).toBe(3);

    expect(selectAnimationFrameIndex({ frames: [], fps: 10, loop: true }, 1)).toBe(0);
  });

  it("degrades safely in headless environments without global Image", async () => {
    const originalImage = globalThis.Image;
    Object.defineProperty(globalThis, "Image", { configurable: true, value: undefined });
    try {
      const managed = createManagedSpriteSheet(SAMPLE_ASSET);
      expect(managed.getImageSource()).toBeNull();
      expect(managed.isLoaded()).toBe(false);
      expect(await managed.ensureLoaded()).toBe(false);
      expect(managed.getFrameSprite(0)).toBeNull();
    } finally {
      Object.defineProperty(globalThis, "Image", { configurable: true, value: originalImage });
    }
  });

  it("manages lazy ImageSource loading, HiDPI sprite scaling, named frames, animations, and disposal", async () => {
    const originalImage = globalThis.Image;
    Object.defineProperty(globalThis, "Image", { configurable: true, value: FakeImage });
    try {
      const managed = createManagedSpriteSheet(SAMPLE_ASSET);
      const image = managed.getImageSource();
      expect(image).not.toBeNull();
      if (!image) return;

      expect(managed.isLoaded()).toBe(false);
      expect(managed.getFrameSprite(0)).toBeNull();
      expect(managed.getFrameSpriteByName("idle")).toBeNull();
      expect(managed.getFrameSpriteByName("nonexistent")).toBeNull();

      // Simulate load failure first so retry recovery is verified
      const loadSpy = vi.spyOn(image, "load").mockRejectedValueOnce(new Error("offline"));
      expect(await managed.ensureLoaded()).toBe(false);

      // Now simulate successful decode
      let loadedFlag = false;
      vi.spyOn(image, "isLoaded", "get").mockImplementation(() => loadedFlag);
      loadSpy.mockImplementation(async () => {
        loadedFlag = true;
        return Promise.resolve({} as HTMLImageElement);
      });
      Object.defineProperty(image, "width", { configurable: true, value: 448 });
      Object.defineProperty(image, "height", { configurable: true, value: 112 });

      const onLoaded = vi.fn();
      const unsubscribe = managed.onLoaded(onLoaded);

      const [ok1, ok2] = await Promise.all([managed.ensureLoaded(), managed.ensureLoaded()]);
      expect(ok1).toBe(true);
      expect(ok2).toBe(true);
      expect(onLoaded).toHaveBeenCalledTimes(1);
      expect(managed.isLoaded()).toBe(true);

      // Subsequent onLoaded registers immediately when already loaded
      const immediateCb = vi.fn();
      managed.onLoaded(immediateCb);
      expect(immediateCb).toHaveBeenCalledTimes(1);
      expect(await managed.ensureLoaded()).toBe(true);

      const idleSprite = managed.getFrameSprite(0);
      expect(idleSprite).toBeInstanceOf(Sprite);
      expect(idleSprite?.scale.x).toBeCloseTo(0.5);
      expect(idleSprite?.scale.y).toBeCloseTo(0.5);
      // Subsequent fetches return independent clones so mutating one actor's sprite never corrupts another
      const idleSprite2 = managed.getFrameSprite(0);
      expect(idleSprite2).toBeInstanceOf(Sprite);
      expect(idleSprite2).not.toBe(idleSprite);
      expect(idleSprite2?.sourceView).toEqual(idleSprite?.sourceView);
      if (idleSprite) {
        idleSprite.flipHorizontal = true;
        idleSprite.opacity = 0.25;
      }
      expect(idleSprite2?.flipHorizontal).toBe(false);
      expect(idleSprite2?.opacity).toBe(1);

      expect(managed.getFrameSpriteByName("idle")?.sourceView).toEqual(idleSprite?.sourceView);
      expect(managed.getFrameSpriteByName("unknown")).toBeNull();
      // C25: Non-finite frame index clamps cleanly to frame 0
      expect(managed.getFrameSprite(Number.NaN)?.sourceView).toEqual(idleSprite?.sourceView);
      expect(managed.getFrameSprite(Number.POSITIVE_INFINITY)?.sourceView).toEqual(
        idleSprite?.sourceView,
      );

      // Animation frame lookup & fallback for unknown animation
      const hopPeak = managed.getAnimationSprite("hop", 0.11);
      expect(hopPeak?.sourceView).toEqual(managed.getFrameSprite(3)?.sourceView);
      expect(managed.getAnimationSprite("missing-anim", 0.5)?.sourceView).toEqual(
        idleSprite?.sourceView,
      );

      // External unload clears loaded state and allows ensureLoaded() to reload cleanly
      loadedFlag = false;
      expect(await managed.ensureLoaded()).toBe(true);
      expect(loadSpy).toHaveBeenCalledTimes(3);

      const unloadSpy = vi.spyOn(image, "unload");
      unsubscribe();
      managed.dispose();
      expect(unloadSpy).toHaveBeenCalledOnce();
      expect(managed.isLoaded()).toBe(false);
    } finally {
      Object.defineProperty(globalThis, "Image", { configurable: true, value: originalImage });
    }
  });

  it("unloads stale in-flight load completions after dispose() and fires one-shot onLoaded listeners only once", async () => {
    const originalImage = globalThis.Image;
    Object.defineProperty(globalThis, "Image", { configurable: true, value: FakeImage });
    try {
      const managed = createManagedSpriteSheet(SAMPLE_ASSET);
      const image = managed.getImageSource();
      expect(image).not.toBeNull();
      if (!image) return;

      const deferred: { resolve?: (img: HTMLImageElement) => void } = {};
      vi.spyOn(image, "load").mockImplementation(
        () =>
          new Promise<HTMLImageElement>((resolve) => {
            deferred.resolve = resolve;
          }),
      );
      const unloadSpy = vi.spyOn(image, "unload");

      const listener = vi.fn();
      managed.onLoaded(listener);

      const loadPromise = managed.ensureLoaded();
      managed.dispose();
      expect(unloadSpy).toHaveBeenCalledTimes(1);
      deferred.resolve?.({} as HTMLImageElement);

      expect(await loadPromise).toBe(false);
      // Stale completion calls image.unload() so decoded bitmap data is not leaked
      expect(unloadSpy).toHaveBeenCalledTimes(2);
      expect(managed.isLoaded()).toBe(false);
      expect(listener).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(globalThis, "Image", { configurable: true, value: originalImage });
    }
  });
});
