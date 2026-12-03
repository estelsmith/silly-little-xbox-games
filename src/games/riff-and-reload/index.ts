import type { Scene } from "excalibur";
import type { GameContext } from "../../shared/types.ts";
import { RiffAndReloadScene } from "./scene/riffAndReloadScene.ts";

export function createRiffAndReloadScene(context: GameContext): Scene {
  return new RiffAndReloadScene(context);
}
