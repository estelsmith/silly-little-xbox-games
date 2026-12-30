import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Engine as BabylonEngine } from "@babylonjs/core/Engines/engine";
import { FloatingOriginCurrentScene } from "@babylonjs/core/Materials/floatingOriginMatrixOverrides";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { Scene as BabylonScene } from "@babylonjs/core/scene";
import { isXboxHostApp } from "./hostBridge.ts";
import type { CustomGameContext, GameRuntimeHandle } from "./types.ts";

const DEFAULT_LOGICAL_WIDTH = 1280;
const DEFAULT_LOGICAL_HEIGHT = 720;
const DEFAULT_MAX_PIXEL_RATIO = 2;
const DEFAULT_MAX_BACKING_WIDTH = 2560;
const DEFAULT_MAX_BACKING_HEIGHT = 1440;
const XBOX_MAX_BACKING_WIDTH = 1920;
const XBOX_MAX_BACKING_HEIGHT = 1080;
const DEFAULT_MAX_DELTA_SECONDS = 0.1;

export interface FittedViewport {
  readonly width: number;
  readonly height: number;
}

export function computeFittedViewport(
  viewportWidth: number,
  viewportHeight: number,
  logicalWidth = DEFAULT_LOGICAL_WIDTH,
  logicalHeight = DEFAULT_LOGICAL_HEIGHT,
): FittedViewport {
  if (viewportWidth <= 0 || viewportHeight <= 0 || logicalWidth <= 0 || logicalHeight <= 0) {
    return {
      width: Math.max(1, Math.round(logicalWidth)),
      height: Math.max(1, Math.round(logicalHeight)),
    };
  }

  const targetAspect = logicalWidth / logicalHeight;
  const viewportAspect = viewportWidth / viewportHeight;

  if (viewportAspect > targetAspect) {
    const height = Math.max(1, Math.round(viewportHeight));
    const width = Math.max(1, Math.round(height * targetAspect));
    return { width, height };
  }

  const width = Math.max(1, Math.round(viewportWidth));
  const height = Math.max(1, Math.round(width / targetAspect));
  return { width, height };
}

interface BabylonSetupArgs {
  readonly engine: AbstractEngine;
  readonly scene: BabylonScene;
  readonly canvas: HTMLCanvasElement;
  readonly context: CustomGameContext;
  readonly logicalWidth: number;
  readonly logicalHeight: number;
  readonly fittedWidth: number;
  readonly fittedHeight: number;
}

interface BabylonSceneCallbacks {
  onUpdate?(dtSeconds: number): void;
  onResize?(width: number, height: number): void;
  onDispose?(): void;
}

export interface BabylonGameConfig {
  readonly gameId: string;
  readonly logicalWidth?: number;
  readonly logicalHeight?: number;
  readonly maxPixelRatio?: number;
  readonly maxBackingWidth?: number;
  readonly maxBackingHeight?: number;
  readonly clearColor?: Color4;
  readonly antialias?: boolean;
  readonly preserveDrawingBuffer?: boolean;
  readonly stencil?: boolean;
  readonly doNotHandleContextLost?: boolean;
  readonly maxDeltaSeconds?: number;
  readonly engineFactory?: (canvas: HTMLCanvasElement) => AbstractEngine;
  setup(args: BabylonSetupArgs): BabylonSceneCallbacks | undefined;
}

export function resolvePreserveDrawingBuffer(
  explicit: boolean | undefined,
  env?: { readonly DEV?: boolean; readonly VITE_ENABLE_DEBUG?: string },
): boolean {
  if (explicit !== undefined) {
    return explicit;
  }
  if (env !== undefined) {
    return env.DEV === true || env.VITE_ENABLE_DEBUG === "true";
  }
  return import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEBUG === "true";
}

function computeBabylonPixelRatio(
  fitted: FittedViewport,
  dpr: number,
  maxPixelRatio: number,
  maxBackingWidth: number,
  maxBackingHeight: number,
): number {
  const safeDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const clampedDpr = Math.max(1, Math.min(maxPixelRatio, safeDpr));
  const widthCapRatio =
    maxBackingWidth > 0 ? maxBackingWidth / Math.max(1, fitted.width) : clampedDpr;
  const heightCapRatio =
    maxBackingHeight > 0 ? maxBackingHeight / Math.max(1, fitted.height) : clampedDpr;
  const effectiveRatio = Math.min(clampedDpr, widthCapRatio, heightCapRatio);
  const minRatio = 1 / Math.max(1, Math.max(fitted.width, fitted.height));
  return Math.max(minRatio, effectiveRatio);
}

function getViewportSize(
  container: HTMLElement,
  fallbackWidth: number,
  fallbackHeight: number,
): { readonly width: number; readonly height: number } {
  const containerWidth = container.clientWidth;
  const containerHeight = container.clientHeight;
  if (containerWidth > 0 && containerHeight > 0) {
    return { width: containerWidth, height: containerHeight };
  }
  if (typeof window !== "undefined" && window.innerWidth > 0 && window.innerHeight > 0) {
    return { width: window.innerWidth, height: window.innerHeight };
  }
  return { width: fallbackWidth, height: fallbackHeight };
}

function releaseCanvasElement(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
  canvas.remove();
}

/**
 * Disposes a scene and drops the last references Babylon keeps to it.
 *
 * Babylon stores a callback of the last rendered scene in a module-level variable, which kept every
 * mesh and material of a closed game in memory while the launcher was open. Resetting it is safe for
 * any other scene: `Scene.render()` sets it again before each frame.
 */
function disposeScene(scene: BabylonScene): void {
  scene.dispose();
  scene.objectRenderers.length = 0;
  FloatingOriginCurrentScene.getScene = () => undefined;
}

export function mountBabylonGame(
  container: HTMLElement,
  context: CustomGameContext,
  config: BabylonGameConfig,
): GameRuntimeHandle {
  if (context.isCancelled?.()) {
    return {
      start(): void {},
      dispose(): void {},
    };
  }

  const logicalWidth = config.logicalWidth ?? DEFAULT_LOGICAL_WIDTH;
  const logicalHeight = config.logicalHeight ?? DEFAULT_LOGICAL_HEIGHT;
  const maxPixelRatio = config.maxPixelRatio ?? DEFAULT_MAX_PIXEL_RATIO;
  const isXbox = isXboxHostApp();
  const maxBackingWidth =
    config.maxBackingWidth ?? (isXbox ? XBOX_MAX_BACKING_WIDTH : DEFAULT_MAX_BACKING_WIDTH);
  const maxBackingHeight =
    config.maxBackingHeight ?? (isXbox ? XBOX_MAX_BACKING_HEIGHT : DEFAULT_MAX_BACKING_HEIGHT);
  const maxDeltaSeconds = config.maxDeltaSeconds ?? DEFAULT_MAX_DELTA_SECONDS;

  const ownerDoc = container.ownerDocument;
  const canvas = ownerDoc.createElement("canvas");
  canvas.dataset["gameRuntime"] = "babylon";
  canvas.dataset["gameId"] = config.gameId;
  canvas.style.display = "block";
  canvas.style.touchAction = "none";
  canvas.style.outline = "none";
  canvas.tabIndex = 0;

  const computeSizing = (): { readonly fitted: FittedViewport; readonly pixelRatio: number } => {
    const viewport = getViewportSize(container, logicalWidth, logicalHeight);
    const fitted = computeFittedViewport(
      viewport.width,
      viewport.height,
      logicalWidth,
      logicalHeight,
    );
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const pixelRatio = computeBabylonPixelRatio(
      fitted,
      dpr,
      maxPixelRatio,
      maxBackingWidth,
      maxBackingHeight,
    );
    return { fitted, pixelRatio };
  };

  const initialSizing = computeSizing();
  canvas.style.width = `${String(initialSizing.fitted.width)}px`;
  canvas.style.height = `${String(initialSizing.fitted.height)}px`;
  canvas.width = Math.max(1, Math.round(initialSizing.fitted.width * initialSizing.pixelRatio));
  canvas.height = Math.max(1, Math.round(initialSizing.fitted.height * initialSizing.pixelRatio));
  container.appendChild(canvas);

  const engine = config.engineFactory
    ? config.engineFactory(canvas)
    : new BabylonEngine(
        canvas,
        config.antialias ?? true,
        {
          preserveDrawingBuffer: resolvePreserveDrawingBuffer(config.preserveDrawingBuffer),
          stencil: config.stencil ?? false,
          doNotHandleContextLost: config.doNotHandleContextLost ?? true,
          loseContextOnDispose: true,
          powerPreference: "high-performance",
          failIfMajorPerformanceCaveat: false,
        },
        false,
      );

  engine.setHardwareScalingLevel(1 / initialSizing.pixelRatio);

  const scene = new BabylonScene(engine);
  scene.detachControl();
  scene.skipPointerMovePicking = true;
  scene.skipPointerDownPicking = true;
  scene.skipPointerUpPicking = true;
  scene.clearColor = config.clearColor ?? new Color4(12 / 255, 15 / 255, 20 / 255, 1);

  let callbacks: BabylonSceneCallbacks | undefined;
  try {
    callbacks = config.setup({
      engine,
      scene,
      canvas,
      context,
      logicalWidth,
      logicalHeight,
      fittedWidth: initialSizing.fitted.width,
      fittedHeight: initialSizing.fitted.height,
    });
  } catch (error) {
    context.debug?.unregister(config.gameId);
    disposeScene(scene);
    engine.dispose();
    releaseCanvasElement(canvas);
    throw error;
  }

  let started = false;
  let disposed = false;
  const isDisposed = (): boolean => disposed;

  const handleContextLost = (event: Event): void => {
    if (typeof event.preventDefault === "function") {
      event.preventDefault();
    }
    if (!isDisposed()) {
      context.returnToLauncher();
    }
  };

  if (typeof canvas.addEventListener === "function") {
    canvas.addEventListener("webglcontextlost", handleContextLost);
  }

  const handleResize = (): void => {
    if (isDisposed()) {
      return;
    }
    const { fitted, pixelRatio } = computeSizing();
    canvas.style.width = `${String(fitted.width)}px`;
    canvas.style.height = `${String(fitted.height)}px`;
    // Let Babylon resize the backing buffer and fire onResizeObservable once (setHardwareScalingLevel calls resize()).
    engine.setHardwareScalingLevel(1 / pixelRatio);
    callbacks?.onResize?.(fitted.width, fitted.height);
  };

  if (typeof window !== "undefined") {
    window.addEventListener("resize", handleResize);
  }

  const renderFrame = (): void => {
    if (isDisposed()) {
      return;
    }
    context.pollInput();

    const rawDtSec = engine.getDeltaTime() / 1000;
    const clampedDtSec = Number.isFinite(rawDtSec)
      ? Math.max(0, Math.min(maxDeltaSeconds, rawDtSec))
      : 0;

    callbacks?.onUpdate?.(clampedDtSec);
    if (isDisposed()) {
      return;
    }
    scene.render();
  };

  return {
    start(): void {
      if (started || disposed) {
        return;
      }
      started = true;
      context.debug?.setScene(config.gameId);
      engine.runRenderLoop(renderFrame);
    },
    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;
      if (typeof window !== "undefined") {
        window.removeEventListener("resize", handleResize);
      }
      if (typeof canvas.removeEventListener === "function") {
        canvas.removeEventListener("webglcontextlost", handleContextLost);
      }
      engine.stopRenderLoop(renderFrame);
      const canvasWasConnected = (canvas as Partial<HTMLCanvasElement>).isConnected !== false;
      try {
        callbacks?.onDispose?.();
      } finally {
        context.debug?.unregister(config.gameId);
        disposeScene(scene);
        engine.dispose();
        releaseCanvasElement(canvas);
        container.style.cursor = "default";
        if (canvasWasConnected && typeof document !== "undefined") {
          document.body.style.cursor = "default";
        }
      }
    },
  };
}
