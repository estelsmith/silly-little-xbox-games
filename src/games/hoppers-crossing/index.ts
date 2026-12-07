import type { Scene } from "excalibur";
import type { GameContext } from "../../shared/types.ts";
import { HoppersCrossingScene } from "./scene/hoppersScene.ts";

export function createHoppersCrossingScene(context: GameContext): Scene {
  return new HoppersCrossingScene(context);
}
