import { ImageFiltering, ImageSource, SpriteSheet, vec, type Sprite } from "excalibur";

export interface SpriteAnimationDefinition {
  readonly frames: readonly number[];
  readonly fps: number;
  readonly loop: boolean;
}

export interface CompiledSpriteAsset {
  readonly id: string;
  readonly url: string;
  readonly kind: "sprite" | "spritesheet" | "preview" | "background";
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly logicalWidth: number;
  readonly logicalHeight: number;
  readonly hiDpiScale: number;
  readonly columns: number;
  readonly rows: number;
  readonly frameCount: number;
  readonly frameNames: readonly string[];
  readonly animations: Readonly<Record<string, SpriteAnimationDefinition>>;
}

export function selectAnimationFrameIndex(
  animation: SpriteAnimationDefinition,
  elapsedSec: number,
): number {
  if (animation.frames.length === 0) {
    return 0;
  }
  const safeElapsed = Math.max(0, Number.isFinite(elapsedSec) ? elapsedSec : 0);
  const rawStep = Math.floor(safeElapsed * animation.fps);
  const idx = animation.loop
    ? rawStep % animation.frames.length
    : Math.min(animation.frames.length - 1, rawStep);
  return animation.frames[idx] ?? animation.frames[0] ?? 0;
}

export class ManagedSpriteSheet {
  readonly asset: CompiledSpriteAsset;

  private imageSource: ImageSource | null = null;
  private sheet: SpriteSheet | null = null;
  private readonly frameCache = new Map<number, Sprite>();
  private readonly loadedListeners = new Set<() => void>();
  private loadPromise: Promise<boolean> | null = null;
  private disposalGeneration = 0;

  constructor(asset: CompiledSpriteAsset) {
    this.asset = asset;
    if (typeof Image !== "undefined") {
      this.imageSource = new ImageSource(asset.url, {
        filtering: ImageFiltering.Blended,
      });
    }
  }

  getImageSource(): ImageSource | null {
    if (!this.imageSource && typeof Image !== "undefined") {
      this.imageSource = new ImageSource(this.asset.url, {
        filtering: ImageFiltering.Blended,
      });
    }
    return this.imageSource;
  }

  isLoaded(): boolean {
    return this.imageSource?.isLoaded ?? false;
  }

  ensureLoaded(): Promise<boolean> {
    const image = this.getImageSource();
    if (!image) {
      return Promise.resolve(false);
    }
    if (image.isLoaded) {
      this.ensureSheetBuilt(image);
      return Promise.resolve(true);
    }
    if (this.loadPromise) {
      return this.loadPromise;
    }
    const generation = this.disposalGeneration;
    this.loadPromise = image
      .load()
      .then(() => {
        if (generation !== this.disposalGeneration) {
          if (typeof Image !== "undefined") {
            image.unload();
          }
          return false;
        }
        this.ensureSheetBuilt(image);
        const listeners = Array.from(this.loadedListeners);
        this.loadedListeners.clear();
        for (const listener of listeners) {
          listener();
        }
        return true;
      })
      .catch(() => false)
      .finally(() => {
        if (generation === this.disposalGeneration) {
          this.loadPromise = null;
        }
      });
    return this.loadPromise;
  }

  onLoaded(listener: () => void): () => void {
    if (this.isLoaded()) {
      listener();
      return () => {};
    }
    this.loadedListeners.add(listener);
    return () => {
      this.loadedListeners.delete(listener);
    };
  }

  getFrameSprite(frameIndex: number): Sprite | null {
    const image = this.imageSource;
    if (!image?.isLoaded) {
      return null;
    }
    const safeFrameIndex = Number.isFinite(frameIndex) ? Math.floor(frameIndex) : 0;
    const clampedIndex = Math.max(0, Math.min(this.asset.frameCount - 1, safeFrameIndex));
    const cached = this.frameCache.get(clampedIndex);
    if (cached) {
      return cached.clone();
    }

    const sheet = this.ensureSheetBuilt(image);
    const col = clampedIndex % this.asset.columns;
    const row = Math.floor(clampedIndex / this.asset.columns);
    const sprite = sheet.getSprite(col, row);

    const scaleX = this.asset.logicalWidth / this.asset.cellWidth;
    const scaleY = this.asset.logicalHeight / this.asset.cellHeight;
    sprite.scale = vec(scaleX, scaleY);

    this.frameCache.set(clampedIndex, sprite);
    return sprite.clone();
  }

  getFrameSpriteByName(frameName: string): Sprite | null {
    const idx = this.asset.frameNames.indexOf(frameName);
    if (idx < 0) {
      return null;
    }
    return this.getFrameSprite(idx);
  }

  getAnimationSprite(animationName: string, elapsedSec: number): Sprite | null {
    const anim = this.asset.animations[animationName];
    if (!anim) {
      return this.getFrameSprite(0);
    }
    const frameIndex = selectAnimationFrameIndex(anim, elapsedSec);
    return this.getFrameSprite(frameIndex);
  }

  dispose(): void {
    this.disposalGeneration += 1;
    this.loadPromise = null;
    this.frameCache.clear();
    this.loadedListeners.clear();
    this.sheet = null;
    if (this.imageSource) {
      if (typeof Image !== "undefined") {
        this.imageSource.unload();
      }
      this.imageSource = null;
    }
  }

  private ensureSheetBuilt(image: ImageSource): SpriteSheet {
    if (!this.sheet) {
      this.sheet = SpriteSheet.fromImageSource({
        image,
        grid: {
          rows: this.asset.rows,
          columns: this.asset.columns,
          spriteWidth: this.asset.cellWidth,
          spriteHeight: this.asset.cellHeight,
        },
      });
    }
    return this.sheet;
  }
}

export function createManagedSpriteSheet(asset: CompiledSpriteAsset): ManagedSpriteSheet {
  return new ManagedSpriteSheet(asset);
}
