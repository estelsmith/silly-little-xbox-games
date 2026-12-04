import { Actor, vec } from "excalibur";
import { StageHazardComponent, type StageHazardKind } from "../components/stageHazardComponent.ts";
import {
  FLAME_VENT_ACTIVE_SEC,
  FLAME_VENT_ENEMY_DAMAGE,
  FLAME_VENT_PLAYER_DAMAGE,
  FLAME_VENT_RADIUS,
  FLAME_VENT_TELEGRAPH_SEC,
  MORTAR_ACTIVE_SEC,
  MORTAR_ENEMY_DAMAGE,
  MORTAR_PLAYER_DAMAGE,
  MORTAR_RADIUS,
  MORTAR_TELEGRAPH_SEC,
} from "../config.ts";

export interface StageHazardOptions {
  readonly radius?: number;
  readonly telegraphSec?: number;
  readonly activeSec?: number;
  readonly enemyDamage?: number;
  readonly playerDamage?: number;
}

export function createStageHazardEntity(
  kind: StageHazardKind,
  x: number,
  y: number,
  options: StageHazardOptions = {},
): Actor {
  const isMortar = kind === "mortar";
  const radius = options.radius ?? (isMortar ? MORTAR_RADIUS : FLAME_VENT_RADIUS);
  const telegraphSec =
    options.telegraphSec ?? (isMortar ? MORTAR_TELEGRAPH_SEC : FLAME_VENT_TELEGRAPH_SEC);
  const activeSec = options.activeSec ?? (isMortar ? MORTAR_ACTIVE_SEC : FLAME_VENT_ACTIVE_SEC);
  const enemyDamage =
    options.enemyDamage ?? (isMortar ? MORTAR_ENEMY_DAMAGE : FLAME_VENT_ENEMY_DAMAGE);
  const playerDamage =
    options.playerDamage ?? (isMortar ? MORTAR_PLAYER_DAMAGE : FLAME_VENT_PLAYER_DAMAGE);

  const hazard = new Actor({
    pos: vec(x, y),
    width: radius * 2,
    height: radius * 2,
    z: 9,
  });

  hazard.addComponent(
    new StageHazardComponent({
      kind,
      radius,
      telegraphSec,
      activeSec,
      enemyDamage,
      playerDamage,
    }),
  );

  return hazard;
}
