import type { Scene } from "excalibur";
import type { GameContext } from "../../shared/types.ts";
import { HighwayInterceptorScene } from "./scene/highwayScene.ts";

export function createHighwayInterceptorScene(context: GameContext): Scene {
  return new HighwayInterceptorScene(context);
}
