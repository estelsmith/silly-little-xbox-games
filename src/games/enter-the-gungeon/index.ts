import type { Scene } from "excalibur";
import type { GameContext } from "../../shared/types.ts";
import { EnterTheGungeonScene } from "./scene.ts";

export function createEnterTheGungeonScene(context: GameContext): Scene {
  return new EnterTheGungeonScene(context);
}
