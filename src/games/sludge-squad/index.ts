import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { mountBabylonGame } from "../../shared/babylonHost.ts";
import { nowPerfMs } from "../../shared/babylonLoading.ts";
import { isXboxHostApp } from "../../shared/hostBridge.ts";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import type { StorageLike } from "../../shared/storage.ts";
import type { CustomGameContext, GameRuntimeHandle } from "../../shared/types.ts";
import { GAME_ID } from "./constants.ts";
import { SludgeSquadSceneController } from "./sceneController.ts";

const DESKTOP_MAX_BACKING_WIDTH = 1600;
const DESKTOP_MAX_BACKING_HEIGHT = 900;
const XBOX_MAX_BACKING_WIDTH = 1280;
const XBOX_MAX_BACKING_HEIGHT = 720;

export interface MountSludgeSquadOptions {
  readonly engineFactory?: (canvas: HTMLCanvasElement) => AbstractEngine;
  readonly modelLoader?: ModelContainerLoader;
  readonly storage?: StorageLike | null;
  readonly startInTitle?: boolean;
  readonly progressiveLoading?: boolean;
  readonly yieldFrame?: () => Promise<void>;
}

export function mountSludgeSquad(
  container: HTMLElement,
  context: CustomGameContext,
  options: MountSludgeSquadOptions = {},
): GameRuntimeHandle {
  const mountStartMs = nowPerfMs();
  const xboxHost = isXboxHostApp();

  return mountBabylonGame(container, context, {
    gameId: GAME_ID,
    maxPixelRatio: xboxHost ? 1.0 : 1.25,
    maxBackingWidth: xboxHost ? XBOX_MAX_BACKING_WIDTH : DESKTOP_MAX_BACKING_WIDTH,
    maxBackingHeight: xboxHost ? XBOX_MAX_BACKING_HEIGHT : DESKTOP_MAX_BACKING_HEIGHT,
    clearColor: new Color4(0.106, 0.141, 0.18, 1),
    // The scene renders into a 1-sample HDR pipeline with FXAA, so a 4x MSAA backbuffer adds nothing.
    antialias: false,
    engineFactory: options.engineFactory,
    setup({ scene, canvas, fittedWidth, fittedHeight }) {
      const controller = new SludgeSquadSceneController({
        scene,
        canvas,
        container,
        context,
        fittedWidth,
        fittedHeight,
        mountStartMs,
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
