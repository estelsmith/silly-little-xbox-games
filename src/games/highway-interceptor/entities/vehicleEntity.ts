import { Actor, CollisionType, vec } from "excalibur";
import {
  CIVILIAN_HP,
  CIVILIAN_MASS,
  CIVILIAN_SPECS,
  CRUISE_SPEED_MPH,
  ENEMY_SPECS,
  PLAYER_BASE_Y,
  PLAYER_HEIGHT,
  PLAYER_MASS,
  PLAYER_MAX_HP,
  PLAYER_WIDTH,
  ROAD_LORD_INITIAL_FIRE_DELAY_SEC,
  VAN_CRUISE_SPEED_MPH,
  VAN_HEIGHT,
  VAN_WIDTH,
  getLaneCenter,
  type ActiveGadgetKind,
  type CivilianArchetype,
  type EnemyArchetype,
} from "../config.ts";
import { VehicleComponent, type VehicleConfig } from "../components/vehicleComponent.ts";
import {
  getCivilianVehicleGraphic,
  getEnemyVehicleGraphic,
  getPlayerVehicleGraphic,
  getWeaponsVanGraphic,
} from "./vehicleGraphics.ts";

function buildEnemyConfig(
  archetype: EnemyArchetype,
  laneIndex: number,
  initialSpeedMph?: number,
): VehicleConfig {
  const spec = ENEMY_SPECS[archetype];
  return {
    kind: "enemy",
    enemyArchetype: archetype,
    laneIndex,
    speedMph: initialSpeedMph ?? CRUISE_SPEED_MPH + spec.cruiseOffsetMph,
    width: spec.width,
    height: spec.height,
    hp: spec.hp,
    maxHp: spec.hp,
    mass: spec.mass,
    mgDamageScale: spec.mgDamageScale,
    scoreValue: spec.score,
    initialFireCooldownSec: archetype === "road_lord" ? ROAD_LORD_INITIAL_FIRE_DELAY_SEC : 0,
  };
}

function buildCivilianConfig(archetype: CivilianArchetype, laneIndex: number): VehicleConfig {
  const spec = CIVILIAN_SPECS[archetype];
  return {
    kind: "civilian",
    civilianArchetype: archetype,
    laneIndex,
    speedMph: spec.speedMph,
    width: spec.width,
    height: spec.height,
    hp: CIVILIAN_HP,
    maxHp: CIVILIAN_HP,
    mass: CIVILIAN_MASS,
  };
}

function buildWeaponsVanConfig(laneIndex: number, gadget: ActiveGadgetKind): VehicleConfig {
  return {
    kind: "weapons_van",
    laneIndex,
    speedMph: VAN_CRUISE_SPEED_MPH,
    width: VAN_WIDTH,
    height: VAN_HEIGHT,
    hp: 9999,
    maxHp: 9999,
    mass: 10,
    vanGadget: gadget,
  };
}

export function createPlayerVehicleEntity(): Actor {
  const startLane = 1;
  const startX = getLaneCenter(startLane);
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
      speedMph: CRUISE_SPEED_MPH,
      width: PLAYER_WIDTH,
      height: PLAYER_HEIGHT,
      hp: PLAYER_MAX_HP,
      maxHp: PLAYER_MAX_HP,
      mass: PLAYER_MASS,
    }),
  );
  return actor;
}

export function createEnemyVehicleEntity(
  archetype: EnemyArchetype,
  x: number,
  y: number,
  laneIndex: number,
  initialSpeedMph?: number,
): Actor {
  const actor = new Actor({
    name: `highway-enemy-${archetype}`,
    pos: vec(x, y),
    z: 16,
    collisionType: CollisionType.PreventCollision,
  });
  actor.graphics.use(getEnemyVehicleGraphic(archetype));
  actor.addComponent(new VehicleComponent(buildEnemyConfig(archetype, laneIndex, initialSpeedMph)));
  return actor;
}

export function configureEnemyVehicleEntity(
  actor: Actor,
  archetype: EnemyArchetype,
  x: number,
  y: number,
  laneIndex: number,
  initialSpeedMph?: number,
): void {
  actor.name = `highway-enemy-${archetype}`;
  actor.pos.setTo(x, y);
  actor.vel.setTo(0, 0);
  actor.rotation = 0;
  actor.angularVelocity = 0;
  actor.scale.setTo(1, 1);
  actor.z = 16;
  actor.graphics.opacity = 1;
  actor.graphics.isVisible = true;
  const nextGraphic = getEnemyVehicleGraphic(archetype);
  if (actor.graphics.current !== nextGraphic) {
    actor.graphics.use(nextGraphic);
  }
  actor.get(VehicleComponent).reconfigure(buildEnemyConfig(archetype, laneIndex, initialSpeedMph));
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
  actor.graphics.use(getCivilianVehicleGraphic(archetype));
  actor.addComponent(new VehicleComponent(buildCivilianConfig(archetype, laneIndex)));
  return actor;
}

export function configureCivilianVehicleEntity(
  actor: Actor,
  archetype: CivilianArchetype,
  x: number,
  y: number,
  laneIndex: number,
): void {
  actor.name = `highway-civilian-${archetype}`;
  actor.pos.setTo(x, y);
  actor.vel.setTo(0, 0);
  actor.rotation = 0;
  actor.angularVelocity = 0;
  actor.scale.setTo(1, 1);
  actor.z = 14;
  actor.graphics.opacity = 1;
  actor.graphics.isVisible = true;
  const nextGraphic = getCivilianVehicleGraphic(archetype);
  if (actor.graphics.current !== nextGraphic) {
    actor.graphics.use(nextGraphic);
  }
  actor.get(VehicleComponent).reconfigure(buildCivilianConfig(archetype, laneIndex));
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
  actor.graphics.use(getWeaponsVanGraphic(true));
  actor.addComponent(new VehicleComponent(buildWeaponsVanConfig(laneIndex, gadget)));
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
  const nextGraphic = getWeaponsVanGraphic(true);
  if (actor.graphics.current !== nextGraphic) {
    actor.graphics.use(nextGraphic);
  }
  actor.get(VehicleComponent).reconfigure(buildWeaponsVanConfig(laneIndex, gadget));
}
