import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { mountBabylonGame } from "../../shared/babylonHost.ts";
import type { StorageLike } from "../../shared/storage.ts";
import type { CustomGameContext, GameRuntimeHandle } from "../../shared/types.ts";
import { GAME_ID } from "./constants.ts";
import { HellbreakerSceneController } from "./sceneController.ts";

export interface MountHellbreakerOptions {
  readonly engineFactory?: (canvas: HTMLCanvasElement) => AbstractEngine;
  readonly storage?: StorageLike | null;
  readonly startInTitle?: boolean;
}

export function mountHellbreaker(
  container: HTMLElement,
  context: CustomGameContext,
  options: MountHellbreakerOptions = {},
): GameRuntimeHandle {
  return mountBabylonGame(container, context, {
    gameId: GAME_ID,
    // Storm-slate sky (#3A414A)
    clearColor: new Color4(58 / 255, 65 / 255, 74 / 255, 1),
    // The scene renders into an HDR DefaultRenderingPipeline, so a 4x MSAA default backbuffer is unused.
    antialias: false,
    engineFactory: options.engineFactory,
    setup({ scene, canvas, fittedWidth, fittedHeight }) {
      const controller = new HellbreakerSceneController({
        scene,
        canvas,
        container,
        context,
        fittedWidth,
        fittedHeight,
        ...(options.storage !== undefined ? { storage: options.storage } : {}),
        ...(options.startInTitle !== undefined ? { startInTitle: options.startInTitle } : {}),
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
