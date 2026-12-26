import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { mountBabylonGame } from "../../shared/babylonHost.ts";
import { isXboxHostApp } from "../../shared/hostBridge.ts";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import type { StorageLike } from "../../shared/storage.ts";
import type { CustomGameContext, GameRuntimeHandle } from "../../shared/types.ts";
import { GAME_ID } from "./constants.ts";
import { ToxicCommandoSceneController } from "./sceneController.ts";

const XBOX_MAX_BACKING_WIDTH = 1600;
const XBOX_MAX_BACKING_HEIGHT = 900;

export interface MountToxicCommandoOptions {
  readonly engineFactory?: (canvas: HTMLCanvasElement) => AbstractEngine;
  readonly modelLoader?: ModelContainerLoader;
  readonly storage?: StorageLike | null;
  readonly startInTitle?: boolean;
  readonly progressiveLoading?: boolean;
  readonly yieldFrame?: () => Promise<void>;
}

export function mountToxicCommando(
  container: HTMLElement,
  context: CustomGameContext,
  options: MountToxicCommandoOptions = {},
): GameRuntimeHandle {
  const xboxHost = isXboxHostApp();

  return mountBabylonGame(container, context, {
    gameId: GAME_ID,
    maxPixelRatio: 1.5,
    ...(xboxHost
      ? {
          maxBackingWidth: XBOX_MAX_BACKING_WIDTH,
          maxBackingHeight: XBOX_MAX_BACKING_HEIGHT,
        }
      : {}),
    clearColor: new Color4(0.106, 0.141, 0.18, 1),
    engineFactory: options.engineFactory,
    setup({ scene, canvas, fittedWidth, fittedHeight }) {
      const controller = new ToxicCommandoSceneController({
        scene,
        canvas,
        container,
        context,
        fittedWidth,
        fittedHeight,
        ...(options.modelLoader ? { modelLoader: options.modelLoader } : {}),
        ...(options.storage !== undefined ? { storage: options.storage } : {}),
        ...(options.startInTitle !== undefined ? { startInTitle: options.startInTitle } : {}),
        ...(options.progressiveLoading !== undefined
          ? { progressiveLoading: options.progressiveLoading }
          : {}),
        ...(options.yieldFrame ? { yieldFrame: options.yieldFrame } : {}),
      });

      return {
        onUpdate(dtSeconds: number): void {
          controller.update(dtSeconds);
        },
        onResize(width: number, height: number): void {
          controller.resize(width, height);
        },
        onDispose(): void {
          controller.dispose();
        },
      };
    },
  });
}
