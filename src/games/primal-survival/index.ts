import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { mountBabylonGame } from "../../shared/babylonHost.ts";
import { nowPerfMs } from "../../shared/babylonLoading.ts";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import type { StorageLike } from "../../shared/storage.ts";
import type { CustomGameContext, GameRuntimeHandle } from "../../shared/types.ts";
import { GAME_ID } from "./constants.ts";
import { PrimalSceneController } from "./sceneController.ts";

export interface MountPrimalSurvivalOptions {
  readonly engineFactory?: (canvas: HTMLCanvasElement) => AbstractEngine;
  readonly modelLoader?: ModelContainerLoader;
  readonly storage?: StorageLike | null;
  readonly startInMenu?: boolean;
  readonly progressiveLoading?: boolean;
  readonly yieldFrame?: () => Promise<void>;
}

export function mountPrimalSurvival(
  container: HTMLElement,
  context: CustomGameContext,
  options: MountPrimalSurvivalOptions = {},
): GameRuntimeHandle {
  const mountStartMs = nowPerfMs();

  return mountBabylonGame(container, context, {
    gameId: GAME_ID,
    clearColor: new Color4(0.169, 0.475, 0.82, 1),
    // The scene renders into an HDR DefaultRenderingPipeline with FXAA, so a 4x MSAA default backbuffer is unused.
    antialias: false,
    engineFactory: options.engineFactory,
    setup({ scene, canvas, fittedWidth, fittedHeight }) {
      const controller = new PrimalSceneController({
        scene,
        canvas,
        container,
        context,
        fittedWidth,
        fittedHeight,
        ...(options.modelLoader ? { modelLoader: options.modelLoader } : {}),
        ...(options.storage !== undefined ? { storage: options.storage } : {}),
        ...(options.startInMenu !== undefined ? { startInMenu: options.startInMenu } : {}),
        ...(options.progressiveLoading !== undefined
          ? { progressiveLoading: options.progressiveLoading }
          : {}),
        ...(options.yieldFrame ? { yieldFrame: options.yieldFrame } : {}),
        mountStartMs,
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
