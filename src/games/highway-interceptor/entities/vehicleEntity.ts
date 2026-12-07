import { Actor, CollisionType, vec } from "excalibur";
import {
  CIVILIAN_SPECS,
  CRUISE_SPEED_MPH,
  ENEMY_SPECS,
  LANE_CENTERS,
  PLAYER_BASE_Y,
  PLAYER_HEIGHT,
  PLAYER_MAX_HP,
  PLAYER_WIDTH,
  VAN_CRUISE_SPEED_MPH,
  VAN_HEIGHT,
  VAN_WIDTH,
  type ActiveGadgetKind,
  type CivilianArchetype,
  type EnemyArchetype,
} from "../config.ts";
import { VehicleComponent } from "../components/vehicleComponent.ts";
import {
  getCivilianVehicleGraphic,
  getEnemyVehicleGraphic,
  getPlayerVehicleGraphic,
  getWeaponsVanGraphic,
} from "./vehicleGraphics.ts";

export function createPlayerVehicleEntity(): Actor {
  const startLane = 1;
  const startX = LANE_CENTERS[startLane] ?? 562.5;
  const actor = new Actor({
    name: "highway-player",
    pos: vec(startX, PLAYER_BASE_Y),
    z: 18,
    collisionType: CollisionType.PreventCollision,
  });
  actor.graphics.use(getPlayerVehicleGraphic(false, false));
  actor.addComponent(
    new VehicleComponent({
      kind: "player",
      laneIndex: startLane,
      targetLaneX: startX,
      speedMph: CRUISE_SPEED_MPH,
      width: PLAYER_WIDTH,
      height: PLAYER_HEIGHT,
      hp: PLAYER_MAX_HP,
      maxHp: PLAYER_MAX_HP,
      mass: 1.3,
    }),
  );
  return actor;
}

export function createEnemyVehicleEntity(
  archetype: EnemyArchetype,
  x: number,
  y: number,
  laneIndex: number,
): Actor {
  const actor = new Actor({
    name: `highway-enemy-${archetype}`,
    pos: vec(x, y),
    z: 16,
    collisionType: CollisionType.PreventCollision,
  });
  const spec = ENEMY_SPECS[archetype];
  actor.addComponent(
    new VehicleComponent({
      kind: "enemy",
      enemyArchetype: archetype,
      laneIndex,
      targetLaneX: LANE_CENTERS[laneIndex] ?? x,
      speedMph: CRUISE_SPEED_MPH + spec.cruiseOffsetMph,
      width: spec.width,
      height: spec.height,
      hp: spec.hp,
      maxHp: spec.hp,
      mass: spec.mass,
      mgDamageScale: spec.mgDamageScale,
      scoreValue: spec.score,
    }),
  );
  configureEnemyVehicleEntity(actor, archetype, x, y, laneIndex);
  return actor;
}

export function configureEnemyVehicleEntity(
  actor: Actor,
  archetype: EnemyArchetype,
  x: number,
  y: number,
  laneIndex: number,
): void {
  const spec = ENEMY_SPECS[archetype];
  actor.name = `highway-enemy-${archetype}`;
  actor.pos.setTo(x, y);
  actor.vel.setTo(0, 0);
  actor.rotation = 0;
  actor.angularVelocity = 0;
  actor.scale.setTo(1, 1);
  actor.z = 16;
  actor.graphics.opacity = 1;
  actor.graphics.isVisible = true;
  actor.graphics.use(getEnemyVehicleGraphic(archetype));

  const vehicle = actor.get(VehicleComponent);
  vehicle.reconfigure({
    kind: "enemy",
    enemyArchetype: archetype,
    laneIndex,
    targetLaneX: LANE_CENTERS[laneIndex] ?? x,
    speedMph: CRUISE_SPEED_MPH + spec.cruiseOffsetMph,
    width: spec.width,
    height: spec.height,
    hp: spec.hp,
    maxHp: spec.hp,
    mass: spec.mass,
    mgDamageScale: spec.mgDamageScale,
    scoreValue: spec.score,
  });
}

export function createCivilianVehicleEntity(
  archetype: CivilianArchetype,
  x: number,
  y: number,
  laneIndex: number,
): Actor {
  const actor = new Actor({
    name: `highway-civilian-${archetype}`,
    pos: vec(x, y),
    z: 14,
    collisionType: CollisionType.PreventCollision,
  });
  const spec = CIVILIAN_SPECS[archetype];
  actor.addComponent(
    new VehicleComponent({
      kind: "civilian",
      civilianArchetype: archetype,
      laneIndex,
      targetLaneX: LANE_CENTERS[laneIndex] ?? x,
      speedMph: spec.speedMph,
      width: spec.width,
      height: spec.height,
      hp: 30,
      maxHp: 30,
      mass: 0.9,
    }),
  );
  configureCivilianVehicleEntity(actor, archetype, x, y, laneIndex);
  return actor;
}

export function configureCivilianVehicleEntity(
  actor: Actor,
  archetype: CivilianArchetype,
  x: number,
  y: number,
  laneIndex: number,
): void {
  const spec = CIVILIAN_SPECS[archetype];
  actor.name = `highway-civilian-${archetype}`;
  actor.pos.setTo(x, y);
  actor.vel.setTo(0, 0);
  actor.rotation = 0;
  actor.angularVelocity = 0;
  actor.scale.setTo(1, 1);
  actor.z = 14;
  actor.graphics.opacity = 1;
  actor.graphics.isVisible = true;
  actor.graphics.use(getCivilianVehicleGraphic(archetype));

  const vehicle = actor.get(VehicleComponent);
  vehicle.reconfigure({
    kind: "civilian",
    civilianArchetype: archetype,
    laneIndex,
    targetLaneX: LANE_CENTERS[laneIndex] ?? x,
    speedMph: spec.speedMph,
    width: spec.width,
    height: spec.height,
    hp: 30,
    maxHp: 30,
    mass: 0.9,
  });
}

export function createWeaponsVanEntity(
  x: number,
  y: number,
  laneIndex: number,
  gadget: ActiveGadgetKind,
): Actor {
  const actor = new Actor({
    name: "highway-weapons-van",
    pos: vec(x, y),
    z: 15,
    collisionType: CollisionType.PreventCollision,
  });
  actor.addComponent(
    new VehicleComponent({
      kind: "weapons_van",
      laneIndex,
      targetLaneX: LANE_CENTERS[laneIndex] ?? x,
      speedMph: VAN_CRUISE_SPEED_MPH,
      width: VAN_WIDTH,
      height: VAN_HEIGHT,
      hp: 9999,
      maxHp: 9999,
      mass: 10,
      vanGadget: gadget,
    }),
  );
  configureWeaponsVanEntity(actor, x, y, laneIndex, gadget);
  return actor;
}

export function configureWeaponsVanEntity(
  actor: Actor,
  x: number,
  y: number,
  laneIndex: number,
  gadget: ActiveGadgetKind,
): void {
  actor.name = "highway-weapons-van";
  actor.pos.setTo(x, y);
  actor.vel.setTo(0, 0);
  actor.rotation = 0;
  actor.angularVelocity = 0;
  actor.scale.setTo(1, 1);
  actor.z = 15;
  actor.graphics.opacity = 1;
  actor.graphics.isVisible = true;
  actor.graphics.use(getWeaponsVanGraphic(true));

  const vehicle = actor.get(VehicleComponent);
  vehicle.reconfigure({
    kind: "weapons_van",
    laneIndex,
    targetLaneX: LANE_CENTERS[laneIndex] ?? x,
    speedMph: VAN_CRUISE_SPEED_MPH,
    width: VAN_WIDTH,
    height: VAN_HEIGHT,
    hp: 9999,
    maxHp: 9999,
    mass: 10,
    vanGadget: gadget,
  });
}
