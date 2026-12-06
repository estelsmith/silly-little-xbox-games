import { Actor, CollisionType, vec } from "excalibur";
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

export function configureStageHazardEntity(
  hazard: Actor,
  kind: StageHazardKind,
  x: number,
  y: number,
  options: StageHazardOptions = {},
): void {
  const isMortar = kind === "mortar";
  const radius = options.radius ?? (isMortar ? MORTAR_RADIUS : FLAME_VENT_RADIUS);
  const telegraphSec =
    options.telegraphSec ?? (isMortar ? MORTAR_TELEGRAPH_SEC : FLAME_VENT_TELEGRAPH_SEC);
  const activeSec = options.activeSec ?? (isMortar ? MORTAR_ACTIVE_SEC : FLAME_VENT_ACTIVE_SEC);
  const enemyDamage =
    options.enemyDamage ?? (isMortar ? MORTAR_ENEMY_DAMAGE : FLAME_VENT_ENEMY_DAMAGE);
  const playerDamage =
    options.playerDamage ?? (isMortar ? MORTAR_PLAYER_DAMAGE : FLAME_VENT_PLAYER_DAMAGE);

  hazard.pos.setTo(x, y);
  hazard.vel.setTo(0, 0);
  hazard.graphics.isVisible = true;
  hazard.get(StageHazardComponent).reset({
    kind,
    radius,
    telegraphSec,
    activeSec,
    enemyDamage,
    playerDamage,
  });
}

export function createStageHazardEntity(
  kind: StageHazardKind,
  x: number,
  y: number,
  options: StageHazardOptions = {},
): Actor {
  const isMortar = kind === "mortar";
  const radius = options.radius ?? (isMortar ? MORTAR_RADIUS : FLAME_VENT_RADIUS);
  const hazard = new Actor({
    pos: vec(x, y),
    z: 9,
    collisionType: CollisionType.PreventCollision,
  });

  hazard.addComponent(
    new StageHazardComponent({
      kind,
      radius,
      telegraphSec:
        options.telegraphSec ?? (isMortar ? MORTAR_TELEGRAPH_SEC : FLAME_VENT_TELEGRAPH_SEC),
      activeSec: options.activeSec ?? (isMortar ? MORTAR_ACTIVE_SEC : FLAME_VENT_ACTIVE_SEC),
      enemyDamage:
        options.enemyDamage ?? (isMortar ? MORTAR_ENEMY_DAMAGE : FLAME_VENT_ENEMY_DAMAGE),
      playerDamage:
        options.playerDamage ?? (isMortar ? MORTAR_PLAYER_DAMAGE : FLAME_VENT_PLAYER_DAMAGE),
    }),
  );

  return hazard;
}
