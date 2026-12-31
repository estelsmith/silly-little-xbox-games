import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { mountBabylonGame } from "../../shared/babylonHost.ts";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import type { StorageLike } from "../../shared/storage.ts";
import type { CustomGameContext, GameRuntimeHandle } from "../../shared/types.ts";
import { GAME_ID } from "./constants.ts";
import { TeardownSceneController } from "./sceneController.ts";

export interface MountTeardownOptions {
  readonly engineFactory?: (canvas: HTMLCanvasElement) => AbstractEngine;
  readonly modelLoader?: ModelContainerLoader;
  readonly storage?: StorageLike | null;
  readonly startInTitle?: boolean;
  readonly progressiveLoading?: boolean;
  readonly yieldFrame?: () => Promise<void>;
}

export function mountTeardown(
  container: HTMLElement,
  context: CustomGameContext,
  options: MountTeardownOptions = {},
): GameRuntimeHandle {
  return mountBabylonGame(container, context, {
    gameId: GAME_ID,
    clearColor: new Color4(0.925, 0.878, 0.753, 1),
    engineFactory: options.engineFactory,
    setup({ scene, canvas, fittedWidth, fittedHeight }) {
      const controller = new TeardownSceneController({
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
