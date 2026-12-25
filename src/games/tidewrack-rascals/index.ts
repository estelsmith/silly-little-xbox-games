import type { Scene } from "excalibur";
import type { GameContext } from "../../shared/types.ts";
import { TidewrackScene } from "./scene/tidewrackScene.ts";

export function createTidewrackRascalsScene(context: GameContext): Scene {
  return new TidewrackScene(context);
}
