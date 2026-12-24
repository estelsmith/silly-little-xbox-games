import { Actor, Scene, vec, type ExcaliburGraphicsContext } from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  createEmptyActionMap,
  type ActionMap,
  type InputBinding,
  type InputReader,
  type InputSnapshot,
} from "../../shared/input.ts";
import { installCanvasMock } from "../../../tests/helpers/canvasMock.ts";
import { HighwayAudioEngine } from "./audio/highwayAudio.ts";
import { HazardComponent } from "./components/hazardComponent.ts";
import {
  freezeActors,
  isLiveActor,
  releaseEntity,
  unfreezeActors,
  type SavedMotion,
} from "../../shared/poolable.ts";
import { ProjectileComponent } from "./components/projectileComponent.ts";
import { VehicleComponent } from "./components/vehicleComponent.ts";
import {
  ALL_CIVILIAN_ARCHETYPES,
  ALL_ENEMY_ARCHETYPES,
  CRUISE_SPEED_MPH,
  HIGHWAY_HEIGHT,
  LANE_CENTERS,
  MAX_FLOATING_TEXT_POOL_SIZE,
  MAX_SPEED_MPH,
  MAX_VFX_POOL_SIZE,
  MIN_SPEED_MPH,
  PLAYER_MAX_X,
  PLAYER_MIN_X,
  ROAD_LEFT_X,
  ROAD_LORD_INITIAL_FIRE_DELAY_SEC,
  ROAD_RIGHT_X,
  SECTOR_DISTANCE_METERS,
  VAN_DOCK_DURATION_SEC,
  VAN_FIRST_SPAWN_METERS,
  VAN_LIFETIME_SEC,
  VAN_REPAIR_HP,
  getLaneCenter,
  getSectorTheme,
} from "./config.ts";
import { createHighwayVignetteEntity } from "./entities/damageVignetteEntity.ts";
import {
  clearHighwayBackdropCache,
  createHighwayBackdropEntity,
} from "./entities/highwayBackdropEntity.ts";
import { createPlayerVehicleEntity } from "./entities/vehicleEntity.ts";
import {
  clearVehicleGraphicsCache,
  getCivilianVehicleGraphic,
  getEnemyVehicleGraphic,
  getHazardGraphic,
  getPlayerVehicleGraphic,
  getProjectileGraphic,
  getWeaponsVanGraphic,
} from "./entities/vehicleGraphics.ts";
import { clearVfxGraphicsCache } from "./entities/vfxEntity.ts";
import { HighwayEntityPools } from "./scene/entityPools.ts";
import { loadHighwayHighScore, saveHighwayHighScore } from "./state/highScore.ts";
import {
  HighwayMatchState,
  computeComboMultiplier,
  computeSectorForDistance,
  getComboTierInfo,
} from "./state/matchState.ts";
import { triggerEnemyTakedown } from "./systems/combatEffects.ts";
import { HighwayCollisionSystem } from "./systems/highwayCollisionSystem.ts";
import { LifetimeSystem } from "./systems/lifetimeSystem.ts";
import { PlayerDriveSystem, readDriveControls } from "./systems/playerDriveSystem.ts";
import {
  TrafficSpawnSystem,
  pickCivilianArchetype,
  pickEnemyArchetypeForSector,
} from "./systems/trafficSpawnSystem.ts";
import { VehicleAiSystem } from "./systems/vehicleAiSystem.ts";

interface MutableInputState {
  held: ActionMap;
  justPressed: ActionMap;
  moveX: number;
  moveY: number;
  gamepadConnected: boolean;
  kbHeld: ActionMap;
  kbJustPressed: ActionMap;
  kbMoveX: number;
}

function createControllableInput(): {
  readonly state: MutableInputState;
  readonly reader: InputReader;
  readonly rumble: ReturnType<typeof vi.fn>;
  resetFrame(): void;
} {
  const state: MutableInputState = {
    held: createEmptyActionMap(),
    justPressed: createEmptyActionMap(),
    moveX: 0,
    moveY: 0,
    gamepadConnected: false,
    kbHeld: createEmptyActionMap(),
    kbJustPressed: createEmptyActionMap(),
    kbMoveX: 0,
  };
  const rumble = vi.fn();

  const reader: InputReader = {
    getSnapshot: (): InputSnapshot => ({
      held: state.held,
      justPressed: state.justPressed,
      moveX: Math.abs(state.moveX) > Math.abs(state.kbMoveX) ? state.moveX : state.kbMoveX,
      moveY: state.moveY,
      aimX: 0,
      aimY: 0,
      gamepadConnected: state.gamepadConnected,
    }),
    getConnectedGamepadIndices: () => (state.gamepadConnected ? [0] : []),
    getChannelSnapshot: (binding: InputBinding): InputSnapshot => ({
      held: binding.kind === "keyboard-mouse" ? state.kbHeld : state.held,
      justPressed: binding.kind === "keyboard-mouse" ? state.kbJustPressed : state.justPressed,
      moveX: binding.kind === "keyboard-mouse" ? state.kbMoveX : state.moveX,
      moveY: state.moveY,
      aimX: 0,
      aimY: 0,
      gamepadConnected: binding.kind === "gamepad" && state.gamepadConnected,
    }),
    isHeld: (action) => state.held[action] || state.kbHeld[action],
    justPressed: (action) => state.justPressed[action] || state.kbJustPressed[action],
    rumble,
  };

  return {
    state,
    reader,
    rumble,
    resetFrame(): void {
      state.justPressed = createEmptyActionMap();
      state.kbJustPressed = createEmptyActionMap();
    },
  };
}

function createFakeAudioContext(): {
  readonly ctx: AudioContext;
  readonly resume: ReturnType<typeof vi.fn>;
  readonly oscStart: ReturnType<typeof vi.fn>;
  readonly oscStop: ReturnType<typeof vi.fn>;
} {
  const resume = vi.fn().mockResolvedValue(undefined);
  const oscStart = vi.fn();
  const oscStop = vi.fn();
  const ctx = {
    state: "running",
    currentTime: 1,
    destination: {},
    resume,
    close: vi.fn().mockResolvedValue(undefined),
    createGain: () => ({
      gain: {
        value: 1,
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
        setTargetAtTime: vi.fn(),
      },
      connect: vi.fn(),
      disconnect: vi.fn(),
    }),
    createOscillator: () => ({
      type: "sine",
      frequency: {
        value: 100,
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
        setTargetAtTime: vi.fn(),
      },
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: oscStart,
      stop: oscStop,
      onended: null as (() => void) | null,
    }),
  } as unknown as AudioContext;

  return { ctx, resume, oscStart, oscStop };
}

describe("Highway Interceptor core state, graphics, audio & ECS systems", () => {
  let restoreCanvas: () => void;

  beforeAll(() => {
    restoreCanvas = installCanvasMock();
  });

  afterAll(() => {
    restoreCanvas();
  });

  it("computes combo multipliers, sector progression, gadgets & high-score persistence", () => {
    expect(computeComboMultiplier(0)).toBe(1);
    expect(computeComboMultiplier(2)).toBe(2);
    expect(computeComboMultiplier(4)).toBe(3);
    expect(computeComboMultiplier(7)).toBe(4);
    expect(computeComboMultiplier(11)).toBe(6);
    expect(computeComboMultiplier(16)).toBe(8);
    expect(getComboTierInfo(16).label).toBe("INTERCEPTOR ACE");
    expect(getComboTierInfo(0).label).toBe("");

    expect(computeSectorForDistance(0)).toBe(1);
    expect(computeSectorForDistance(SECTOR_DISTANCE_METERS)).toBe(2);
    expect(getSectorTheme(1).name).toBe("SUNSET COAST");
    expect(getSectorTheme(5).name).toBe("SUNSET COAST");

    const state = new HighwayMatchState();
    state.reset();
    expect(state.shouldUpdateSim()).toBe(true);
    expect(state.pickNextVanGadget()).toBe("smoke_screen");
    expect(state.pickNextVanGadget()).toBe("oil_slick");
    expect(state.pickNextVanGadget()).toBe("roof_rockets");

    state.equipGadget("roof_rockets");
    expect(state.activeGadget).toBe("roof_rockets");
    expect(state.gadgetAmmo).toBe(5);
    expect(state.consumeGadgetCharge()).toBe("roof_rockets");
    // Respects cooldown
    expect(state.consumeGadgetCharge()).toBeNull();
    state.stepTimers(1.0);
    expect(state.consumeGadgetCharge()).toBe("roof_rockets");

    const gained = state.registerEnemyTakedown(250);
    expect(gained).toBe(250);
    const gained2 = state.registerEnemyTakedown(250);
    expect(gained2).toBe(500);
    state.deductScore(100);
    expect(state.score).toBe(650);
    state.stepTimers(6.0);
    expect(state.combo).toBe(0);

    // High score helpers never throw even without storage
    saveHighwayHighScore(1200, 900);
    const rec = loadHighwayHighScore();
    expect(rec.bestScore).toBeGreaterThanOrEqual(0);
  });

  it("maps Xbox gamepad controls and desktop keyboard/mouse controls cleanly", () => {
    const input = createControllableInput();
    input.state.gamepadConnected = true;
    input.state.moveX = 0.75;
    input.state.held.up = true; // Left stick pushed slightly up on Xbox must NOT accelerate
    input.state.held.triggerRight = false;
    input.state.held.bumperRight = true;
    input.state.justPressed.actionPrimary = true;

    const xboxControls = readDriveControls(input.reader);
    expect(xboxControls.steerX).toBe(0.75);
    expect(xboxControls.accelerate).toBe(false);
    expect(xboxControls.brake).toBe(false);
    expect(xboxControls.fireGuns).toBe(true);
    expect(xboxControls.deployGadget).toBe(true);

    input.state.held.triggerRight = true;
    input.state.held.triggerLeft = true;
    const triggers = readDriveControls(input.reader);
    expect(triggers.accelerate).toBe(true);
    expect(triggers.brake).toBe(true);

    // Desktop keyboard/mouse: W/S accelerate/brake, Left Click fires MGs, Right Click deploys gadget;
    // F (bumperRight), Shift (bumperLeft), Space/Enter (actionPrimary) do nothing!
    input.state.gamepadConnected = false;
    input.state.moveX = 0;
    input.state.held = createEmptyActionMap();
    input.state.justPressed = createEmptyActionMap();

    input.state.kbHeld.bumperRight = true; // F
    input.state.kbHeld.bumperLeft = true; // Shift
    input.state.kbHeld.actionPrimary = true; // Space / Enter
    input.state.kbJustPressed.actionPrimary = true; // Space / Enter
    const ignoredKeys = readDriveControls(input.reader);
    expect(ignoredKeys.accelerate).toBe(false);
    expect(ignoredKeys.brake).toBe(false);
    expect(ignoredKeys.fireGuns).toBe(false);
    expect(ignoredKeys.deployGadget).toBe(false);

    input.state.kbHeld = createEmptyActionMap();
    input.state.kbJustPressed = createEmptyActionMap();
    input.state.kbHeld.up = true; // W / Up
    input.state.kbHeld.triggerRight = true; // Left Click -> fires machine guns, not accelerate
    input.state.kbJustPressed.triggerLeft = true; // Right Click -> deploys heavy gadget, not brake
    const kbMouse = readDriveControls(input.reader);
    expect(kbMouse.accelerate).toBe(true);
    expect(kbMouse.brake).toBe(false);
    expect(kbMouse.fireGuns).toBe(true);
    expect(kbMouse.deployGadget).toBe(true);

    // Left Click alone must NOT accelerate; Right Click alone must NOT brake
    input.state.kbHeld.up = false;
    input.state.kbHeld.triggerLeft = true;
    const mouseOnly = readDriveControls(input.reader);
    expect(mouseOnly.accelerate).toBe(false);
    expect(mouseOnly.brake).toBe(false);
    expect(mouseOnly.fireGuns).toBe(true);
    expect(mouseOnly.deployGadget).toBe(true);
  });

  it("drives acceleration, braking, steering, guardrail bounce, twin MGs & all 3 heavy gadgets", () => {
    const scene = new Scene();
    const state = new HighwayMatchState();
    state.reset();
    const audio = new HighwayAudioEngine(() => null);
    const pools = new HighwayEntityPools(scene);
    pools.attachAndWarm();
    const input = createControllableInput();
    input.state.gamepadConnected = true;
    const player = createPlayerVehicleEntity();
    scene.add(player);

    const drive = new PlayerDriveSystem(scene.world, input.reader, state, audio, pools);

    // Accelerate with RT
    input.state.held.triggerRight = true;
    for (let i = 0; i < 25; i += 1) {
      drive.onUpdate(40);
    }
    expect(state.speedMph).toBeGreaterThan(CRUISE_SPEED_MPH + 40);
    expect(state.speedMph).toBeLessThanOrEqual(MAX_SPEED_MPH);

    // Brake with LT
    input.state.held.triggerRight = false;
    input.state.held.triggerLeft = true;
    for (let i = 0; i < 35; i += 1) {
      drive.onUpdate(40);
    }
    expect(state.speedMph).toBeLessThan(CRUISE_SPEED_MPH);
    expect(state.speedMph).toBeGreaterThanOrEqual(MIN_SPEED_MPH);

    // Steer left continuously then return to center — Excalibur's [0, 2π) rotation canonicalization
    // must never cause the car to spin around backward!
    input.state.held.triggerLeft = false;
    input.state.moveX = -1;
    for (let i = 0; i < 30; i += 1) {
      drive.onUpdate(16);
      expect(Math.cos(player.rotation)).toBeGreaterThan(0.95);
      expect(Math.abs(Math.sin(player.rotation))).toBeLessThanOrEqual(0.25);
    }
    input.state.moveX = 0;
    for (let i = 0; i < 30; i += 1) {
      drive.onUpdate(16);
      expect(Math.cos(player.rotation)).toBeGreaterThan(0.95);
      expect(Math.abs(Math.sin(player.rotation))).toBeLessThanOrEqual(0.25);
    }

    // Steer hard right into guardrail -> clamps to PLAYER_MAX_X and sparks
    input.state.moveX = 1;
    for (let i = 0; i < 40; i += 1) {
      drive.onUpdate(40);
    }
    expect(player.pos.x).toBeLessThanOrEqual(PLAYER_MAX_X);
    expect(player.pos.x).toBeGreaterThanOrEqual(PLAYER_MIN_X);

    // Fire twin machine guns (RB)
    input.state.moveX = 0;
    input.state.held.bumperRight = true;
    drive.onUpdate(16);
    const mgCount = scene.actors.filter(
      (a) =>
        isLiveActor(a) && a.has(ProjectileComponent) && a.get(ProjectileComponent).kind === "mg",
    ).length;
    expect(mgCount).toBe(2);

    // Deploy Smoke Screen, Oil Slick, and Roof Rockets via A button
    input.state.held.bumperRight = false;
    state.equipGadget("smoke_screen");
    input.state.justPressed.actionPrimary = true;
    drive.onUpdate(16);
    expect(
      scene.actors.some(
        (a) =>
          isLiveActor(a) && a.has(HazardComponent) && a.get(HazardComponent).kind === "smoke_cloud",
      ),
    ).toBe(true);

    state.equipGadget("oil_slick");
    input.state.justPressed.actionPrimary = true;
    drive.onUpdate(16);
    expect(
      scene.actors.some(
        (a) =>
          isLiveActor(a) && a.has(HazardComponent) && a.get(HazardComponent).kind === "player_oil",
      ),
    ).toBe(true);

    state.equipGadget("roof_rockets");
    input.state.justPressed.actionPrimary = true;
    drive.onUpdate(16);
    const rocketCount = scene.actors.filter(
      (a) =>
        isLiveActor(a) &&
        a.has(ProjectileComponent) &&
        a.get(ProjectileComponent).kind === "rocket",
    ).length;
    expect(rocketCount).toBe(2);
  });

  it("handles ramming enemies off-road, Weapons Van docking, hazards, civilians & Rocket AOE", () => {
    const scene = new Scene();
    const state = new HighwayMatchState();
    state.reset();
    const audio = new HighwayAudioEngine(() => null);
    const pools = new HighwayEntityPools(scene);
    pools.attachAndWarm();
    const input = createControllableInput();
    const onGameOver = vi.fn();

    const player = createPlayerVehicleEntity();
    scene.add(player);

    const drive = new PlayerDriveSystem(scene.world, input.reader, state, audio, pools);
    const ai = new VehicleAiSystem(scene.world, state, audio, pools);
    const collision = new HighwayCollisionSystem(
      scene.world,
      state,
      audio,
      input.reader,
      pools,
      onGameOver,
    );
    const lifetime = new LifetimeSystem(scene.world, state, pools);

    // 1. Weapons Van Docking triggers, repairs hull, and equips heavy weapon
    const pVeh = player.get(VehicleComponent);
    pVeh.hp = 50;
    state.playerHp = 50;
    const van = pools.spawnWeaponsVan(562.5, 430, 1, "roof_rockets");
    player.pos.setTo(562.5, 535); // Right inside the glowing rear ramp zone
    collision.onUpdate();
    expect(state.isDocking).toBe(true);

    for (let i = 0; i < 20; i += 1) {
      drive.onUpdate((VAN_DOCK_DURATION_SEC * 1000) / 10);
      ai.onUpdate(30);
    }
    expect(state.isDocking).toBe(false);
    expect(state.vansDocked).toBe(1);
    expect(state.activeGadget).toBe("roof_rockets");
    expect(pVeh.hp).toBe(50 + VAN_REPAIR_HP);
    expect(van.get(VehicleComponent).vanDocked).toBe(true);
    releaseEntity(van);

    // 2. Ramming an enemy near the right road edge shoves it off-road into a fiery takedown!
    pVeh.invulnTimerSec = 0;
    pVeh.lateralVel = 360;
    player.pos.setTo(ROAD_RIGHT_X - 42, 520);
    const switcher = pools.spawnEnemy("switcher", ROAD_RIGHT_X - 10, 520, 3);
    collision.onUpdate();
    expect(switcher.get(VehicleComponent).lateralVel).toBeGreaterThan(200);
    // Step AI so switcher slides off road edge, spins out, and detonates
    for (let i = 0; i < 30; i += 1) {
      ai.onUpdate(35);
      lifetime.onUpdate(35);
    }
    expect(state.enemiesDestroyed).toBeGreaterThanOrEqual(1);
    expect(state.score).toBeGreaterThan(0);

    // 3. Player Oil Slick spins out a pursuing enemy
    const slasher = pools.spawnEnemy("tire_slasher", 562.5, 420, 1);
    const oil = pools.spawnHazard({ kind: "player_oil", x: 562.5, y: 420 });
    collision.onUpdate();
    expect(slasher.get(VehicleComponent).isSpinningOut).toBe(true);
    releaseEntity(slasher);
    releaseEntity(oil);

    // 4. World Oil Slick makes player fishtail
    pVeh.invulnTimerSec = 0;
    pVeh.spinTimerSec = 0;
    const worldOil = pools.spawnHazard({ kind: "world_oil", x: player.pos.x, y: player.pos.y });
    collision.onUpdate();
    expect(pVeh.isSpinningOut).toBe(true);
    releaseEntity(worldOil);
    pVeh.isSpinningOut = false;
    pVeh.spinTimerSec = 0;

    // 5. Roof Rocket obliterates armored Enforcer in AOE blast
    const enforcer = pools.spawnEnemy("enforcer", 562.5, 300, 1);
    pools.spawnProjectile({
      x: 562.5,
      y: 300,
      vx: 0,
      vy: -900,
      kind: "rocket",
      faction: "player",
      damage: 145,
      radius: 10,
      lifetimeSec: 1,
      blastRadius: 120,
    });
    const killsBeforeRocket = state.enemiesDestroyed;
    collision.onUpdate();
    expect(state.enemiesDestroyed).toBe(killsBeforeRocket + 1);
    expect(isLiveActor(enforcer)).toBe(false);

    // 6. Civilian collision deducts score, resets combo, and damages player; 0 HP triggers Game Over
    pVeh.hp = 8;
    pVeh.invulnTimerSec = 0;
    state.combo = 5;
    const civ = pools.spawnCivilian("hatch_yellow", player.pos.x, player.pos.y, 1);
    collision.onUpdate();
    expect(state.civiliansHit).toBe(1);
    expect(state.combo).toBe(0);
    expect(civ.get(VehicleComponent).isSpinningOut).toBe(true);
    expect(onGameOver).toHaveBeenCalledOnce();
  });

  it("lets the player catch up to the Weapons Van by accelerating and drop back by braking", () => {
    const scene = new Scene();
    const state = new HighwayMatchState();
    state.reset();
    const audio = new HighwayAudioEngine(() => null);
    const pools = new HighwayEntityPools(scene);
    pools.attachAndWarm();
    const input = createControllableInput();
    input.state.gamepadConnected = true;
    const onGameOver = vi.fn();

    const player = createPlayerVehicleEntity();
    scene.add(player);

    const drive = new PlayerDriveSystem(scene.world, input.reader, state, audio, pools);
    const ai = new VehicleAiSystem(scene.world, state, audio, pools);
    const collision = new HighwayCollisionSystem(
      scene.world,
      state,
      audio,
      input.reader,
      pools,
      onGameOver,
    );

    const laneX = LANE_CENTERS[1] ?? 562.5;
    player.pos.setTo(laneX, 540);
    const van = pools.spawnWeaponsVan(laneX, 220, 1, "oil_slick");

    // Braking below the van's cruise speed lets the van pull forward (y decreases)
    input.state.held.triggerLeft = true;
    state.speedMph = 60;
    const yBeforeBrake = van.pos.y;
    for (let i = 0; i < 10; i += 1) {
      drive.onUpdate(30);
      ai.onUpdate(30);
    }
    expect(van.pos.y).toBeLessThan(yBeforeBrake);

    // Accelerating (RT) catches up to the van's glowing rear ramp and docks cleanly!
    input.state.held.triggerLeft = false;
    input.state.held.triggerRight = true;
    let dockedStarted = false;
    for (let i = 0; i < 120; i += 1) {
      drive.onUpdate(30);
      ai.onUpdate(30);
      collision.onUpdate();
      if (state.isDocking) {
        dockedStarted = true;
      }
      if (state.vansDocked > 0) {
        break;
      }
    }
    expect(dockedStarted).toBe(true);
    expect(state.vansDocked).toBe(1);
    expect(state.activeGadget).toBe("oil_slick");
  });

  it("lets the player slingshot past enemy pursuit cars to deploy rear gadgets", () => {
    const scene = new Scene();
    const state = new HighwayMatchState();
    state.reset();
    const audio = new HighwayAudioEngine(() => null);
    const pools = new HighwayEntityPools(scene);
    pools.attachAndWarm();
    const input = createControllableInput();
    input.state.gamepadConnected = true;

    const player = createPlayerVehicleEntity();
    scene.add(player);

    const drive = new PlayerDriveSystem(scene.world, input.reader, state, audio, pools);
    const ai = new VehicleAiSystem(scene.world, state, audio, pools);

    const playerLaneX = LANE_CENTERS[1] ?? 562.5;
    const enemyLaneX = LANE_CENTERS[2] ?? 717.5;
    player.pos.setTo(playerLaneX, 540);
    // Enemy starts ahead of the player at cruise speed
    const switcher = pools.spawnEnemy("switcher", enemyLaneX, 460, 2);
    switcher.get(VehicleComponent).speedMph = CRUISE_SPEED_MPH;

    // Floor throttle (RT) to slingshot past the enemy
    input.state.held.triggerRight = true;
    for (let i = 0; i < 45; i += 1) {
      drive.onUpdate(30);
      ai.onUpdate(30);
    }

    // Player should now be cleanly ahead of the enemy (enemy behind player's rear bumper)
    expect(state.speedMph).toBeGreaterThan(switcher.get(VehicleComponent).speedMph + 25);
    expect(switcher.pos.y).toBeGreaterThan(player.pos.y + 40);
  });

  it("spawns fair traffic, escalates sectors, and spawns the Weapons Van on cadence", () => {
    const scene = new Scene();
    const state = new HighwayMatchState();
    state.reset();
    const audio = new HighwayAudioEngine(() => null);
    const pools = new HighwayEntityPools(scene);
    pools.attachAndWarm();

    const spawner = new TrafficSpawnSystem(scene.world, state, audio, pools);

    expect(pickEnemyArchetypeForSector(1, 0.2)).toBe("switcher");
    expect(pickEnemyArchetypeForSector(1, 0.9)).toBe("enforcer");
    expect(pickEnemyArchetypeForSector(2, 0.6)).toBe("tire_slasher");
    expect(pickEnemyArchetypeForSector(3, 0.95)).toBe("road_lord");
    expect(ALL_CIVILIAN_ARCHETYPES).toContain(pickCivilianArchetype(0.5));

    // Advance highway to trigger civilian, enemy, oil slick, and Weapons Van announcement/spawn
    state.distanceMeters = VAN_FIRST_SPAWN_METERS - 1;
    let sawVanBanner = false;
    for (let i = 0; i < 120; i += 1) {
      spawner.onUpdate(50);
      if (state.statusBannerText === "WEAPONS VAN APPROACHING") {
        sawVanBanner = true;
      }
    }
    expect(sawVanBanner).toBe(true);
    expect(state.roadScrollY).toBeGreaterThan(0);
    expect(state.vanActive).toBe(true);

    // Advance past sector boundary
    state.distanceMeters = SECTOR_DISTANCE_METERS + 10;
    spawner.onUpdate(50);
    expect(state.sector).toBe(2);

    // Road Lord AI fires rear warning bolts when cruising ahead
    const player = createPlayerVehicleEntity();
    scene.add(player);
    const roadLord = pools.spawnEnemy("road_lord", LANE_CENTERS[1] ?? 562.5, 210, 1);
    const ai = new VehicleAiSystem(scene.world, state, audio, pools);
    roadLord.get(VehicleComponent).fireCooldownSec = 0;
    ai.onUpdate(40);
    const hasEnemyShot = scene.actors.some(
      (a) =>
        isLiveActor(a) &&
        a.has(ProjectileComponent) &&
        a.get(ProjectileComponent).kind === "enemy_shot",
    );
    expect(hasEnemyShot).toBe(true);
  });

  it("renders cached graphics, backdrop, vignette, particles, pauseFreeze, and audio cleanly", () => {
    const state = new HighwayMatchState();
    state.reset();
    state.speedMph = 175;
    state.vanApproachTimerSec = 1.5;
    state.damageFlashAlpha = 0.4;
    state.dockingFlashAlpha = 0.3;

    // Exercise all cached supersampled vehicle/hazard/projectile canvases
    expect(getPlayerVehicleGraphic(false, false)).toBe(getPlayerVehicleGraphic(false, false));
    expect(getPlayerVehicleGraphic(true, true)).toBeDefined();
    for (const enemyType of ALL_ENEMY_ARCHETYPES) {
      expect(getEnemyVehicleGraphic(enemyType)).toBeDefined();
    }
    for (const civType of ALL_CIVILIAN_ARCHETYPES) {
      expect(getCivilianVehicleGraphic(civType)).toBeDefined();
    }
    const vanOpen = getWeaponsVanGraphic(true);
    const vanClosed = getWeaponsVanGraphic(false);
    expect(vanOpen).toBeDefined();
    expect(vanClosed).toBeDefined();
    const fillText = vi.fn();
    const vanMockCtx = new Proxy<Record<string, unknown>>(
      {},
      {
        get: (_target, prop) => (prop === "fillText" ? fillText : () => {}),
      },
    ) as unknown as CanvasRenderingContext2D;
    vanOpen.execute(vanMockCtx);
    vanClosed.execute(vanMockCtx);
    expect(fillText).not.toHaveBeenCalled();
    expect(getHazardGraphic("world_oil")).toBeDefined();
    expect(getHazardGraphic("player_oil")).toBeDefined();
    expect(getHazardGraphic("smoke_cloud")).toBeDefined();
    expect(getProjectileGraphic("mg")).toBeDefined();
    expect(getProjectileGraphic("rocket")).toBeDefined();
    expect(getProjectileGraphic("enemy_shot")).toBeDefined();

    // Exercise backdrop & vignette custom onPostDraw hooks
    clearHighwayBackdropCache();
    const drawImage = vi.fn();
    const drawRectangle = vi.fn();
    const fakeDrawCtx = {
      opacity: 1,
      z: 0,
      save: vi.fn(),
      restore: vi.fn(),
      drawImage,
      drawRectangle,
      drawCircle: vi.fn(),
      drawLine: vi.fn(),
    } as unknown as ExcaliburGraphicsContext;

    const backdrop = createHighwayBackdropEntity(state);
    backdrop.graphics.onPostDraw?.(fakeDrawCtx, 16);
    expect(drawImage).toHaveBeenCalled();
    expect(drawImage.mock.calls.length).toBeLessThan(30);
    expect(drawRectangle).not.toHaveBeenCalled();
    const firstBandImage: unknown = drawImage.mock.calls[0]?.[0];
    clearHighwayBackdropCache();
    drawImage.mockClear();
    backdrop.graphics.onPostDraw?.(fakeDrawCtx, 16);
    expect(drawImage.mock.calls[0]?.[0]).not.toBe(firstBandImage);

    const vignette = createHighwayVignetteEntity(state);
    vignette.graphics.onPostDraw?.(fakeDrawCtx, 16);
    expect(drawRectangle).toHaveBeenCalled();

    // Exercise pauseFreeze
    const mover = new Actor({ pos: vec(100, 100), vel: vec(50, -30) });
    mover.angularVelocity = 2;
    const saved = new Map<Actor, SavedMotion>();
    freezeActors([mover], saved);
    expect(mover.vel.x).toBe(0);
    expect(mover.angularVelocity).toBe(0);
    unfreezeActors(saved);
    expect(mover.vel.x).toBe(50);
    expect(mover.angularVelocity).toBe(2);

    // Exercise HighwayAudioEngine with mock AudioContext
    vi.useFakeTimers();
    try {
      const { ctx, oscStart, oscStop } = createFakeAudioContext();
      const audio = new HighwayAudioEngine(() => ctx);
      audio.start();
      expect(audio.isRunning).toBe(true);
      audio.setSpeedMph(165);
      audio.playMachineGun();
      audio.playRocketLaunch();
      audio.playSmokeDeploy();
      audio.playOilDeploy();
      audio.playRamImpact();
      audio.playExplosion();
      audio.playSpinOut();
      audio.playVanAlert();
      audio.playVanDock();
      audio.playCivilianPenalty();
      audio.playPlayerHit();
      audio.playEnemyShot();
      vi.advanceTimersByTime(320);
      expect(oscStart).toHaveBeenCalled();
      audio.stop();
      expect(audio.isRunning).toBe(false);
      expect(oscStop).toHaveBeenCalled();
      audio.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("accumulates distance trickle score at 60/120 FPS, supports Xbox D-pad steering, and guards gameplay edge cases", () => {
    // 1. Xbox D-pad steering fallback when Left Stick is neutral
    const input = createControllableInput();
    input.state.gamepadConnected = true;
    input.state.moveX = 0;
    input.state.held.dpadLeft = true;
    expect(readDriveControls(input.reader).steerX).toBe(-1);
    input.state.held.dpadLeft = false;
    input.state.held.dpadRight = true;
    expect(readDriveControls(input.reader).steerX).toBe(1);
    input.state.held.dpadRight = false;

    const scene = new Scene();
    const state = new HighwayMatchState();
    state.reset();
    const audio = new HighwayAudioEngine(() => null);
    const pools = new HighwayEntityPools(scene);
    pools.attachAndWarm();
    const player = createPlayerVehicleEntity();
    scene.add(player);

    const drive = new PlayerDriveSystem(scene.world, input.reader, state, audio, pools);
    const spawner = new TrafficSpawnSystem(scene.world, state, audio, pools);
    const ai = new VehicleAiSystem(scene.world, state, audio, pools, input.reader);
    const collision = new HighwayCollisionSystem(
      scene.world,
      state,
      audio,
      input.reader,
      pools,
      vi.fn(),
    );

    // 2. Frame-rate-independent distance score awards 10-pt batches identically at 60 FPS (16ms) and 120 FPS (8ms)
    state.score = 0;
    for (let i = 0; i < 160; i += 1) {
      spawner.onUpdate(16);
    }
    const scoreAt60Fps = state.score;
    expect(scoreAt60Fps).toBeGreaterThanOrEqual(10);

    state.reset();
    spawner.reset();
    for (let i = 0; i < 320; i += 1) {
      spawner.onUpdate(8);
    }
    expect(state.score).toBe(scoreAt60Fps);

    // 3. Guardrail-hugging exploit fixed: unrammed enemy never steers itself off-road into RAMMED!
    pools.releaseTrafficAndHazards();
    state.reset();
    player.pos.setTo(PLAYER_MIN_X, 520);
    const chaser = pools.spawnEnemy("switcher", getLaneCenter(0), 520, 0);
    for (let i = 0; i < 60; i += 1) {
      ai.onUpdate(30);
    }
    expect(chaser.get(VehicleComponent).isSpinningOut).toBe(false);
    expect(chaser.pos.x).toBeGreaterThanOrEqual(ROAD_LEFT_X);
    expect(state.enemiesDestroyed).toBe(0);
    releaseEntity(chaser);

    // 4. Stray player MG bullet does not steal spin-out bonus; spin-out takedown rumbles controller
    const spinner = pools.spawnEnemy("switcher", getLaneCenter(1), 400, 1);
    spinner.get(VehicleComponent).startSpinOut(1, "oil", 0.15);
    pools.spawnProjectile({
      x: spinner.pos.x,
      y: spinner.pos.y,
      vx: 0,
      vy: -1200,
      kind: "mg",
      faction: "player",
      damage: 200,
      radius: 6,
      lifetimeSec: 0.5,
    });
    collision.onUpdate();
    expect(isLiveActor(spinner)).toBe(true);
    expect(state.enemiesDestroyed).toBe(0);
    input.rumble.mockClear();
    for (let i = 0; i < 10; i += 1) {
      ai.onUpdate(30);
    }
    expect(state.enemiesDestroyed).toBe(1);
    expect(state.score).toBeGreaterThanOrEqual(300);
    expect(input.rumble).toHaveBeenCalled();

    // 5. Rocket hitting a civilian both penalizes civilian and detonates AOE against nearby enemy
    pools.releaseTrafficAndHazards();
    const civ = pools.spawnCivilian("sedan_blue", getLaneCenter(1), 320, 1);
    const nearbyEnforcer = pools.spawnEnemy("enforcer", getLaneCenter(1) + 45, 320, 1);
    pools.spawnProjectile({
      x: civ.pos.x,
      y: civ.pos.y,
      vx: 0,
      vy: -960,
      kind: "rocket",
      faction: "player",
      damage: 145,
      radius: 10,
      lifetimeSec: 1,
      blastRadius: 120,
    });
    const killsBefore = state.enemiesDestroyed;
    collision.onUpdate();
    expect(civ.get(VehicleComponent).isSpinningOut).toBe(true);
    expect(state.enemiesDestroyed).toBe(killsBefore + 1);
    expect(isLiveActor(nearbyEnforcer)).toBe(false);

    // 6. Weapons Van never times out mid-dock and full-HP dock shows READY instead of +35 HULL
    pools.releaseTrafficAndHazards();
    const pVeh = player.get(VehicleComponent);
    pVeh.hp = pVeh.maxHp;
    const van = pools.spawnWeaponsVan(getLaneCenter(2), 420, 2, "smoke_screen");
    van.get(VehicleComponent).ageSec = VAN_LIFETIME_SEC + 5;
    state.isDocking = true;
    state.dockingTimerSec = VAN_DOCK_DURATION_SEC;
    ai.onUpdate(16);
    expect(van.get(VehicleComponent).vanLeaving).toBe(false);
    for (let i = 0; i < 20; i += 1) {
      drive.onUpdate(40);
      ai.onUpdate(40);
    }
    expect(state.isDocking).toBe(false);
    expect(van.get(VehicleComponent).vanLeaving).toBe(true);
    expect(
      scene.actors.some(
        (a) => isLiveActor(a) && "text" in a && (a as { text: string }).text === "SMOKE READY",
      ),
    ).toBe(true);
    releaseEntity(van);

    // 7. Enemy lateral separation pushes overlapping enemies apart, and Road Lord respects initial fire delay
    const e1 = pools.spawnEnemy("switcher", getLaneCenter(1), 300, 1);
    const e2 = pools.spawnEnemy("enforcer", getLaneCenter(1), 300, 1);
    for (let i = 0; i < 15; i += 1) {
      ai.onUpdate(30);
    }
    expect(Math.abs(e1.pos.x - e2.pos.x)).toBeGreaterThan(5);
    releaseEntity(e1);
    releaseEntity(e2);

    const roadLord = pools.spawnEnemy("road_lord", getLaneCenter(2), 210, 2);
    expect(roadLord.get(VehicleComponent).fireCooldownSec).toBe(ROAD_LORD_INITIAL_FIRE_DELAY_SEC);
    ai.onUpdate(50);
    expect(
      scene.actors.some(
        (a) =>
          isLiveActor(a) &&
          a.has(ProjectileComponent) &&
          a.get(ProjectileComponent).kind === "enemy_shot",
      ),
    ).toBe(false);
    releaseEntity(roadLord);

    // 8. Enemy spin-out skid marks are rate-limited (not 1 per 8ms frame)
    pools.particles.clear();
    const skidSpinner = pools.spawnEnemy("switcher", getLaneCenter(1), 350, 1);
    skidSpinner.get(VehicleComponent).startSpinOut(1, "oil", 0.5);
    for (let i = 0; i < 10; i += 1) {
      ai.onUpdate(8);
    }
    expect(pools.particles.activeSkids).toBeLessThanOrEqual(2);
    releaseEntity(skidSpinner);
  });

  it("keeps pooled entities safe across pauseFreeze, bounds VFX pools, guards suspended audio, and renders top van beacon", () => {
    const scene = new Scene();
    const pools = new HighwayEntityPools(scene);
    pools.attachAndWarm();

    // 1. Releasing a frozen pooled projectile before unfreeze must NOT restore velocity onto the parked entity
    const proj = pools.spawnProjectile({
      x: 560,
      y: 400,
      vx: 0,
      vy: -1200,
      kind: "mg",
      faction: "player",
      damage: 15,
      radius: 6,
      lifetimeSec: 0.7,
    });
    const saved = new Map<Actor, SavedMotion>();
    freezeActors(scene.actors, saved);
    expect(proj.vel.y).toBe(0);
    releaseEntity(proj);
    unfreezeActors(saved);
    expect(proj.vel.y).toBe(0);

    // 2. Transient VFX & floating text pools stay strictly bounded under burst spam
    const actorCountBefore = scene.actors.length;
    for (let i = 0; i < MAX_VFX_POOL_SIZE + 30; i += 1) {
      pools.spawnFlash(560, 400, 8, "#fde047", 0.5);
    }
    for (let i = 0; i < MAX_FLOATING_TEXT_POOL_SIZE + 20; i += 1) {
      pools.spawnFloatingText(560, 400, "+250");
    }
    const maxAllowedGrowth = MAX_VFX_POOL_SIZE - 24 + (MAX_FLOATING_TEXT_POOL_SIZE - 12);
    expect(scene.actors.length - actorCountBefore).toBeLessThanOrEqual(maxAllowedGrowth);

    // 3. Suspended AudioContext does not leak oscillators on playTone()
    const { ctx, resume, oscStart } = createFakeAudioContext();
    Object.defineProperty(ctx, "state", { value: "suspended", configurable: true });
    const audio = new HighwayAudioEngine(() => ctx);
    audio.playMachineGun();
    audio.playEnemyShot();
    expect(resume).toHaveBeenCalled();
    expect(oscStart).not.toHaveBeenCalled();
    audio.dispose();

    // 4. Weapons Van approach beacon renders below the top HUD stack (y = 205) with chevron above dark badge in z-order
    const state = new HighwayMatchState();
    state.reset();
    state.vanLaneIndex = 2;
    state.vanApproachTimerSec = 1.5;
    state.vanActive = false;
    const beaconZLog: Array<{ kind: string; z: number }> = [];
    const drawCircle = vi.fn();
    const drawLine = vi.fn();
    const fakeCtx = {
      opacity: 1,
      z: 0,
      save: vi.fn(),
      restore: vi.fn(),
      drawImage: vi.fn(),
      drawRectangle: vi.fn(),
      drawCircle: (...args: unknown[]) => {
        beaconZLog.push({ kind: "circle", z: fakeCtx.z });
        drawCircle(...args);
      },
      drawLine: (...args: unknown[]) => {
        beaconZLog.push({ kind: "line", z: fakeCtx.z });
        drawLine(...args);
      },
    } as unknown as ExcaliburGraphicsContext;
    const backdrop = createHighwayBackdropEntity(state);
    backdrop.graphics.onPostDraw?.(fakeCtx, 16);
    const beaconCall = drawCircle.mock.calls.find(
      (call) =>
        (call[0] as { x: number; y: number }).x === getLaneCenter(2) &&
        (call[0] as { x: number; y: number }).y === 205,
    );
    expect(beaconCall).toBeDefined();
    expect(beaconZLog).toEqual([
      { kind: "circle", z: 0.1 },
      { kind: "line", z: 0.2 },
      { kind: "line", z: 0.2 },
    ]);
  });

  it("guards docking-frame ramming, post-GameOver collisions, spinning rocket targets, oil-spin dock recovery & lane occupancy", () => {
    const scene = new Scene();
    const state = new HighwayMatchState();
    state.reset();
    const audio = new HighwayAudioEngine(() => null);
    const pools = new HighwayEntityPools(scene);
    pools.attachAndWarm();
    const input = createControllableInput();
    const onGameOver = vi.fn(() => {
      state.isGameOver = true;
    });

    const player = createPlayerVehicleEntity();
    scene.add(player);

    const drive = new PlayerDriveSystem(scene.world, input.reader, state, audio, pools);
    const collision = new HighwayCollisionSystem(
      scene.world,
      state,
      audio,
      input.reader,
      pools,
      onGameOver,
    );
    const spawner = new TrafficSpawnSystem(scene.world, state, audio, pools);

    // 1. Entering Weapons Van docking ramp on the same frame as an overlapping civilian skips ram damage & penalty
    const pVeh = player.get(VehicleComponent);
    pVeh.hp = 80;
    state.playerHp = 80;
    const dockX = getLaneCenter(1);
    const van = pools.spawnWeaponsVan(dockX, 430, 1, "smoke_screen");
    const overlappingCiv = pools.spawnCivilian("sedan_blue", dockX, 535, 1);
    player.pos.setTo(dockX, 535);
    collision.onUpdate();
    expect(state.isDocking).toBe(true);
    expect(pVeh.hp).toBe(80);
    expect(state.civiliansHit).toBe(0);
    expect(overlappingCiv.get(VehicleComponent).isSpinningOut).toBe(false);

    // 2. Active oil-slick spin is cleared on docking so exiting the Weapons Van does not resume spinning
    pVeh.startSpinOut(1, "oil", 0.65);
    expect(pVeh.isSpinningOut).toBe(true);
    for (let i = 0; i < 20; i += 1) {
      drive.onUpdate((VAN_DOCK_DURATION_SEC * 1000) / 10);
    }
    expect(state.isDocking).toBe(false);
    expect(pVeh.isSpinningOut).toBe(false);
    expect(pVeh.spinTimerSec).toBe(0);
    expect(pVeh.spinReason).toBe("none");
    releaseEntity(van);
    releaseEntity(overlappingCiv);

    // 3. Rocket AOE skips already-spinning enemies so it never steals spin-out takedowns
    const solidTarget = pools.spawnEnemy("switcher", getLaneCenter(1), 300, 1);
    const spinningTarget = pools.spawnEnemy("switcher", getLaneCenter(1) + 40, 300, 1);
    spinningTarget.get(VehicleComponent).startSpinOut(1, "oil", 0.5);
    pools.spawnProjectile({
      x: solidTarget.pos.x,
      y: solidTarget.pos.y,
      vx: 0,
      vy: -960,
      kind: "rocket",
      faction: "player",
      damage: 145,
      radius: 10,
      lifetimeSec: 1,
      blastRadius: 120,
    });
    const killsBeforeRocket = state.enemiesDestroyed;
    collision.onUpdate();
    expect(state.enemiesDestroyed).toBe(killsBeforeRocket + 1);
    expect(isLiveActor(solidTarget)).toBe(false);
    expect(isLiveActor(spinningTarget)).toBe(true);
    releaseEntity(spinningTarget);

    // 4. Fatal enemy collision immediately exits resolveVehicleRamming before overlapping civilian mutates score
    state.reset();
    pVeh.hp = 5;
    pVeh.invulnTimerSec = 0;
    pVeh.ramCooldownSec = 0;
    pVeh.lateralVel = 0;
    state.score = 1000;
    player.pos.setTo(getLaneCenter(1), 520);
    const lethalEnforcer = pools.spawnEnemy("enforcer", getLaneCenter(1), 520, 1);
    const extraCiv = pools.spawnCivilian("hatch_yellow", getLaneCenter(1), 520, 1);
    onGameOver.mockClear();
    collision.onUpdate();
    expect(onGameOver).toHaveBeenCalledOnce();
    expect(state.isGameOver).toBe(true);
    expect(state.civiliansHit).toBe(0);
    expect(state.score).toBe(1000);
    expect(extraCiv.get(VehicleComponent).isSpinningOut).toBe(false);
    releaseEntity(lethalEnforcer);
    releaseEntity(extraCiv);

    // 5. Fatal enemy projectile immediately exits resolveProjectiles & onUpdate before ramming/civilian mutation
    state.reset();
    pVeh.hp = 5;
    pVeh.invulnTimerSec = 0;
    state.score = 900;
    player.pos.setTo(getLaneCenter(2), 520);
    const firstShot = pools.spawnProjectile({
      x: player.pos.x,
      y: player.pos.y,
      vx: 0,
      vy: 420,
      kind: "enemy_shot",
      faction: "enemy",
      damage: 14,
      radius: 9,
      lifetimeSec: 1,
    });
    const secondShot = pools.spawnProjectile({
      x: player.pos.x,
      y: player.pos.y,
      vx: 0,
      vy: 420,
      kind: "enemy_shot",
      faction: "enemy",
      damage: 14,
      radius: 9,
      lifetimeSec: 1,
    });
    const civDuringShot = pools.spawnCivilian("coupe_mint", player.pos.x, player.pos.y, 2);
    onGameOver.mockClear();
    collision.onUpdate();
    expect(onGameOver).toHaveBeenCalledOnce();
    expect(state.isGameOver).toBe(true);
    // Exactly one fatal shot was processed before early exit; the second stays untouched
    expect(Number(isLiveActor(firstShot)) + Number(isLiveActor(secondShot))).toBe(1);
    expect(state.civiliansHit).toBe(0);
    expect(state.score).toBe(900);
    releaseEntity(firstShot);
    releaseEntity(secondShot);
    releaseEntity(civDuringShot);

    // 6. TrafficSpawnSystem tracks enemy lane occupancy by actual pos.x (not stale laneIndex)
    pools.releaseTrafficAndHazards();
    state.reset();
    spawner.reset();
    // Occupy lanes 0 & 1 with civilians, and place an enemy with stale laneIndex=0 physically in lane 2
    pools.spawnCivilian("sedan_blue", getLaneCenter(0), 60, 0);
    pools.spawnCivilian("hatch_yellow", getLaneCenter(1), 60, 1);
    const laneChanger = pools.spawnEnemy("switcher", getLaneCenter(2), 60, 0);
    expect(laneChanger.get(VehicleComponent).laneIndex).toBe(0);
    // Advance cooldowns so a civilian attempts to spawn at top — lanes 0, 1, 2 are occupied so it must NOT spawn in lane 2
    for (let i = 0; i < 30; i += 1) {
      spawner.onUpdate(50);
    }
    const newlySpawnedCivs = scene.actors.filter(
      (a) =>
        isLiveActor(a) &&
        a.has(VehicleComponent) &&
        a.get(VehicleComponent).kind === "civilian" &&
        a.pos.y < 0,
    );
    for (const civ of newlySpawnedCivs) {
      expect(civ.pos.x).not.toBe(getLaneCenter(2));
    }

    // 7. cancelPendingVan prevents immediate Weapons Van spawn after clearing a pending countdown
    pools.releaseTrafficAndHazards();
    state.reset();
    spawner.reset();
    state.distanceMeters = VAN_FIRST_SPAWN_METERS + 5;
    spawner.onUpdate(50); // Arms vanPendingSpawn & sets vanApproachTimerSec
    expect(state.vanApproachTimerSec).toBeGreaterThan(0);
    spawner.cancelPendingVan();
    state.vanApproachTimerSec = 0;
    state.nextVanDistanceMeters = state.distanceMeters + 500;
    spawner.onUpdate(50);
    expect(state.vanActive).toBe(false);
  });

  it("preserves peak bestScore across late deductions, sanitizes high-score writes, and disconnects failed engine audio", () => {
    // 1. Late civilian penalty before death never lowers persisted bestScore
    const store = new Map<string, string>();
    const setItem = vi.fn((k: string, v: string) => {
      store.set(k, v);
    });
    const fakeStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem,
    };
    const origWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: { localStorage: fakeStorage },
    });

    try {
      const state = new HighwayMatchState();
      state.reset();
      state.addScore(1500, false);
      expect(state.bestScore).toBe(1500);
      state.deductScore(250);
      expect(state.score).toBe(1250);
      state.persistRecords();
      expect(state.bestScore).toBe(1500);
      expect(loadHighwayHighScore().bestScore).toBe(1500);
      expect(setItem).toHaveBeenCalledTimes(1);

      // 2. Non-finite inputs sanitize to 0 and non-improving calls skip storage.setItem
      setItem.mockClear();
      const unchanged = saveHighwayHighScore(Number.NaN, Number.POSITIVE_INFINITY);
      expect(unchanged.bestScore).toBe(1500);
      expect(setItem).not.toHaveBeenCalled();

      const lower = saveHighwayHighScore(100, 0);
      expect(lower.bestScore).toBe(1500);
      expect(setItem).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: origWindow,
      });
    }

    // 3. startEngineLoop disconnects osc & gain when osc.start() throws
    const oscDisconnect = vi.fn();
    const gainDisconnect = vi.fn();
    const failingCtx = {
      state: "running",
      currentTime: 0,
      destination: {},
      resume: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
      createGain: () => ({
        gain: { value: 1, setTargetAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: gainDisconnect,
      }),
      createOscillator: () => ({
        type: "sawtooth",
        frequency: { value: 68, setTargetAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: oscDisconnect,
        start: () => {
          throw new Error("Audio start failed");
        },
        stop: vi.fn(),
      }),
    } as unknown as AudioContext;

    const audio = new HighwayAudioEngine(() => failingCtx);
    audio.start();
    expect(oscDisconnect).toHaveBeenCalledTimes(1);
    expect(gainDisconnect).toHaveBeenCalledTimes(1);
    audio.dispose();
  });

  it("clears graphics caches & detaches pooled graphics without breaking labels, throttles engine AudioParams, and avoids hot-path input allocations", () => {
    // 1. Vehicle & VFX graphics caches clear cleanly and rebuild on next request
    const cachedPlayer = getPlayerVehicleGraphic(false, false);
    clearVehicleGraphicsCache();
    expect(getPlayerVehicleGraphic(false, false)).not.toBe(cachedPlayer);

    const scene = new Scene();
    const pools = new HighwayEntityPools(scene);
    pools.attachAndWarm();

    const enemy = pools.spawnEnemy("switcher", getLaneCenter(1), 300, 1);
    const proj = pools.spawnProjectile({
      x: 560,
      y: 400,
      vx: 0,
      vy: -900,
      kind: "mg",
      faction: "player",
      damage: 15,
      radius: 6,
      lifetimeSec: 0.5,
    });
    const hazard = pools.spawnHazard({ kind: "world_oil", x: 560, y: 360 });
    const ring = pools.spawnShockwaveRing(560, 360, 48, "#fde047");
    const flash = pools.spawnFlash(560, 360, 10, "#ffffff");
    const scorch = pools.spawnScorch(560, 360, 34);
    const label = pools.spawnFloatingText(560, 340, "+500");
    const ringGraphicBefore = ring.graphics.current;
    const flashGraphicBefore = flash.graphics.current;
    const scorchGraphicBefore = scorch.graphics.current;
    const labelGraphicBefore = label.graphics.current;
    expect(ringGraphicBefore).toBeDefined();
    expect(flashGraphicBefore).toBeDefined();
    expect(scorchGraphicBefore).toBeDefined();
    expect(labelGraphicBefore).toBeDefined();

    // detachAllGraphics releases all actors, detaches non-Label graphics, and preserves Label Text graphic
    pools.detachAllGraphics();
    clearVehicleGraphicsCache();
    clearVfxGraphicsCache();
    expect(isLiveActor(enemy)).toBe(false);
    expect(enemy.graphics.current).toBeUndefined();
    expect(proj.graphics.current).toBeUndefined();
    expect(hazard.graphics.current).toBeUndefined();
    expect(ring.graphics.current).toBeUndefined();
    expect(flash.graphics.current).toBeUndefined();
    expect(scorch.graphics.current).toBeUndefined();
    expect(label.graphics.current).toBe(labelGraphicBefore);

    // Re-spawning re-attaches fresh graphics cleanly
    const respEnemy = pools.spawnEnemy("switcher", getLaneCenter(1), 300, 1);
    const respRing = pools.spawnShockwaveRing(560, 360, 48, "#fde047");
    const respFlash = pools.spawnFlash(560, 360, 10, "#ffffff");
    const respScorch = pools.spawnScorch(560, 360, 34);
    expect(respEnemy.graphics.current).toBeDefined();
    expect(respRing.graphics.current).toBeDefined();
    expect(respRing.graphics.current !== ringGraphicBefore).toBe(true);
    expect(respFlash.graphics.current !== flashGraphicBefore).toBe(true);
    expect(respScorch.graphics.current !== scorchGraphicBefore).toBe(true);

    // 2. HighwayAudioEngine.setSpeedMph guards non-running context, throttles < 0.25 MPH deltas,
    // cancels scheduled AudioParam values before setTargetAtTime, and resets on loop restart
    const freqCancel = vi.fn();
    const freqSetTarget = vi.fn();
    const gainCancel = vi.fn();
    const gainSetTarget = vi.fn();
    const engineCtx = {
      state: "running" as AudioContextState,
      currentTime: 2.5,
      destination: {},
      resume: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
      createGain: () => ({
        gain: {
          value: 1,
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
          cancelScheduledValues: gainCancel,
          setTargetAtTime: gainSetTarget,
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      }),
      createOscillator: () => ({
        type: "sawtooth",
        frequency: {
          value: 68,
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
          cancelScheduledValues: freqCancel,
          setTargetAtTime: freqSetTarget,
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null as (() => void) | null,
      }),
    };

    const audio = new HighwayAudioEngine(() => engineCtx as unknown as AudioContext);
    audio.start();
    // Initial startEngineLoop applies CRUISE_SPEED_MPH once
    expect(freqCancel).toHaveBeenCalledTimes(1);
    expect(freqSetTarget).toHaveBeenCalledTimes(1);
    expect(gainCancel).toHaveBeenCalledTimes(1);
    expect(gainSetTarget).toHaveBeenCalledTimes(1);

    // Sub-threshold delta (< 0.25 MPH) skips AudioParam scheduling
    audio.setSpeedMph(CRUISE_SPEED_MPH + 0.1);
    audio.setSpeedMph(CRUISE_SPEED_MPH - 0.2);
    expect(freqCancel).toHaveBeenCalledTimes(1);
    expect(freqSetTarget).toHaveBeenCalledTimes(1);

    // Delta >= 0.25 MPH cancels scheduled values before setTargetAtTime
    audio.setSpeedMph(CRUISE_SPEED_MPH + 5);
    expect(freqCancel).toHaveBeenCalledTimes(2);
    expect(freqCancel).toHaveBeenLastCalledWith(2.5);
    expect(freqSetTarget).toHaveBeenCalledTimes(2);
    expect(gainCancel).toHaveBeenCalledTimes(2);
    expect(gainSetTarget).toHaveBeenCalledTimes(2);

    // Suspended context skips AudioParam scheduling
    engineCtx.state = "suspended";
    audio.setSpeedMph(MAX_SPEED_MPH);
    expect(freqSetTarget).toHaveBeenCalledTimes(2);
    expect(gainSetTarget).toHaveBeenCalledTimes(2);

    // Stopping and restarting resets lastAppliedSpeedMph so speed re-applies cleanly
    engineCtx.state = "running";
    audio.stop();
    audio.start();
    expect(freqSetTarget).toHaveBeenCalledTimes(3);
    expect(gainSetTarget).toHaveBeenCalledTimes(3);
    audio.dispose();

    // 3. readDriveControls skips getSnapshot() when getChannelSnapshot is available and reuses module-scope bindings
    const seenBindings: InputBinding[] = [];
    const getSnapshotSpy = vi.fn((): InputSnapshot => ({
      held: createEmptyActionMap(),
      justPressed: createEmptyActionMap(),
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected: false,
    }));
    const channelReader: InputReader = {
      getSnapshot: getSnapshotSpy,
      getConnectedGamepadIndices: () => [0, 2],
      getChannelSnapshot: (binding: InputBinding): InputSnapshot => {
        seenBindings.push(binding);
        return {
          held: createEmptyActionMap(),
          justPressed: createEmptyActionMap(),
          moveX: binding.kind === "gamepad" && binding.index === 2 ? -0.6 : 0,
          moveY: 0,
          aimX: 0,
          aimY: 0,
          gamepadConnected: binding.kind === "gamepad",
        };
      },
      isHeld: () => false,
      justPressed: () => false,
    };

    const firstRead = readDriveControls(channelReader);
    const secondRead = readDriveControls(channelReader);
    expect(firstRead.steerX).toBe(-0.6);
    expect(secondRead.steerX).toBe(-0.6);
    expect(getSnapshotSpy).not.toHaveBeenCalled();
    expect(seenBindings).toHaveLength(6);
    expect(seenBindings[0]).toBe(seenBindings[3]); // keyboard-mouse binding reused
    expect(seenBindings[1]).toBe(seenBindings[4]); // gamepad 0 binding reused
    expect(seenBindings[2]).toBe(seenBindings[5]); // gamepad 2 binding reused

    // Fallback path calls getSnapshot() when getChannelSnapshot is unavailable
    const fallbackReader: InputReader = {
      getSnapshot: getSnapshotSpy,
      isHeld: () => false,
      justPressed: () => false,
    };
    readDriveControls(fallbackReader);
    expect(getSnapshotSpy).toHaveBeenCalledTimes(1);
  });

  it("clamps takedown callout Y, bounds all entity pools under spam, and starts engine audio on async resume", async () => {
    const scene = new Scene();
    const state = new HighwayMatchState();
    state.reset();
    const audio = new HighwayAudioEngine(() => null);
    const pools = new HighwayEntityPools(scene);
    pools.attachAndWarm();

    // 1. Takedown floating text Y clamps cleanly inside visible highway HUD bounds
    const topEnemy = pools.spawnEnemy("switcher", getLaneCenter(1), -20, 1);
    triggerEnemyTakedown({
      enemyActor: topEnemy,
      basePoints: 100,
      tag: "TOP",
      state,
      audio,
      pools,
    });
    const bottomEnemy = pools.spawnEnemy("switcher", getLaneCenter(2), HIGHWAY_HEIGHT + 50, 2);
    triggerEnemyTakedown({
      enemyActor: bottomEnemy,
      basePoints: 100,
      tag: "BOT",
      state,
      audio,
      pools,
    });
    const textLabels = scene.actors.filter(
      (a) => isLiveActor(a) && a.name === "highway-floating-text",
    );
    expect(textLabels.some((l) => l.pos.y === 56)).toBe(true);
    expect(textLabels.some((l) => l.pos.y === HIGHWAY_HEIGHT - 40)).toBe(true);

    // 2. All vehicle/projectile/hazard pools stay strictly capped under spawn bursts
    const actorsBeforeSpam = scene.actors.length;
    for (let i = 0; i < 36; i += 1) {
      pools.spawnEnemy("switcher", getLaneCenter(i % 4), 200 + i, i % 4);
      pools.spawnCivilian("sedan_blue", getLaneCenter(i % 4), 260 + i, i % 4);
      pools.spawnHazard({ kind: "world_oil", x: getLaneCenter(i % 4), y: 320 + i });
    }
    for (let i = 0; i < 80; i += 1) {
      pools.spawnProjectile({
        x: 560,
        y: 400,
        vx: 0,
        vy: -1200,
        kind: "mg",
        faction: "player",
        damage: 15,
        radius: 6,
        lifetimeSec: 0.9,
      });
    }
    for (let i = 0; i < 6; i += 1) {
      pools.spawnWeaponsVan(getLaneCenter(2), 250, 2, "smoke_screen");
    }
    expect(scene.actors.length - actorsBeforeSpam).toBeLessThanOrEqual(
      24 - 8 + (24 - 8) + (28 - 12) + (64 - 32) + (3 - 1),
    );
    pools.clear();
    expect(pools.particles.activeParticles).toBe(0);

    // 3. Suspended AudioContext starts engine loop when resume() resolves and resets sequence cleanly
    const { ctx } = createFakeAudioContext();
    let resolveResume!: () => void;
    Object.defineProperty(ctx, "state", { value: "suspended", writable: true, configurable: true });
    Object.defineProperty(ctx, "resume", {
      value: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            Object.defineProperty(ctx, "state", {
              value: "running",
              writable: true,
              configurable: true,
            });
            resolveResume = resolve;
          }),
      ),
      configurable: true,
    });
    vi.useFakeTimers();
    try {
      const asyncAudio = new HighwayAudioEngine(() => ctx);
      asyncAudio.start();
      resolveResume();
      await Promise.resolve();
      await Promise.resolve();
      vi.advanceTimersByTime(200);
      expect(asyncAudio.musicStepIndex).toBeGreaterThan(0);
      asyncAudio.resetSequence();
      expect(asyncAudio.musicStepIndex).toBe(0);
      vi.advanceTimersByTime(180);
      expect(asyncAudio.musicStepIndex).toBeGreaterThan(0);
      asyncAudio.dispose();
      expect(asyncAudio.musicStepIndex).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("fixes visibilitychange audio race, docking lateralVel carry-over, Weapons Van y=140 braking jitter, same-frame van spawn overlap & pool sleep tags", async () => {
    // 1. Async visibilitychange race: hiding page while ctx.resume() is in flight must NOT start engine loop
    const visibilityListeners = new Set<() => void>();
    const origDoc = globalThis.document;
    const mockDoc = {
      createElement: (tag: string) => origDoc.createElement(tag),
      body: origDoc.body,
      hidden: false,
      visibilityState: "visible",
      addEventListener: vi.fn((event: string, listener: () => void) => {
        if (event === "visibilitychange") {
          visibilityListeners.add(listener);
        }
      }),
      removeEventListener: vi.fn((event: string, listener: () => void) => {
        if (event === "visibilitychange") {
          visibilityListeners.delete(listener);
        }
      }),
    };
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: mockDoc,
    });

    vi.useFakeTimers();
    try {
      const { ctx, oscStart } = createFakeAudioContext();
      let resolveResume!: () => void;
      Object.defineProperty(ctx, "state", {
        value: "suspended",
        writable: true,
        configurable: true,
      });
      Object.defineProperty(ctx, "resume", {
        value: vi.fn(
          () =>
            new Promise<void>((resolve) => {
              resolveResume = () => {
                Object.defineProperty(ctx, "state", {
                  value: "running",
                  writable: true,
                  configurable: true,
                });
                resolve();
              };
            }),
        ),
        configurable: true,
      });

      const audio = new HighwayAudioEngine(() => ctx);
      audio.start();

      // Hide page before ctx.resume() resolves
      mockDoc.hidden = true;
      mockDoc.visibilityState = "hidden";
      for (const listener of visibilityListeners) {
        listener();
      }
      resolveResume();
      await Promise.resolve();
      await Promise.resolve();
      vi.advanceTimersByTime(200);
      expect(oscStart).not.toHaveBeenCalled();

      // Returning visible resumes engine loop cleanly
      mockDoc.hidden = false;
      mockDoc.visibilityState = "visible";
      for (const listener of visibilityListeners) {
        listener();
      }
      expect(oscStart).toHaveBeenCalledTimes(1);
      audio.dispose();

      // Starting while document.hidden === true (even if visibilityState isn't "hidden") skips loops
      oscStart.mockClear();
      mockDoc.hidden = true;
      mockDoc.visibilityState = "visible";
      const hiddenAudio = new HighwayAudioEngine(() => ctx);
      hiddenAudio.start();
      vi.advanceTimersByTime(120);
      expect(oscStart).not.toHaveBeenCalled();
      hiddenAudio.dispose();
    } finally {
      vi.useRealTimers();
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: origDoc,
      });
    }

    // 2. Docking zeroes player.lateralVel and state.playerBraking so undocking never lurches sideways
    const scene = new Scene();
    const state = new HighwayMatchState();
    state.reset();
    const silentAudio = new HighwayAudioEngine(() => null);
    const pools = new HighwayEntityPools(scene);
    pools.attachAndWarm();
    const input = createControllableInput();
    const player = createPlayerVehicleEntity();
    scene.add(player);

    const drive = new PlayerDriveSystem(scene.world, input.reader, state, silentAudio, pools);
    const ai = new VehicleAiSystem(scene.world, state, silentAudio, pools, input.reader);
    const collision = new HighwayCollisionSystem(
      scene.world,
      state,
      silentAudio,
      input.reader,
      pools,
      vi.fn(),
    );
    const spawner = new TrafficSpawnSystem(scene.world, state, silentAudio, pools);

    const pVeh = player.get(VehicleComponent);
    const dockLaneX = getLaneCenter(1);
    const dockVan = pools.spawnWeaponsVan(dockLaneX, 430, 1, "smoke_screen");
    player.pos.setTo(dockLaneX, 535);
    pVeh.lateralVel = 460;
    state.playerBraking = true;

    collision.onUpdate();
    expect(state.isDocking).toBe(true);
    expect(pVeh.lateralVel).toBe(0);
    expect(state.playerBraking).toBe(false);

    // Even if lateralVel is perturbed mid-dock, driveSystem zeroes it during docking and on undock
    pVeh.lateralVel = -380;
    state.playerBraking = true;
    for (let i = 0; i < 20; i += 1) {
      drive.onUpdate((VAN_DOCK_DURATION_SEC * 1000) / 10);
      ai.onUpdate(30);
    }
    expect(state.isDocking).toBe(false);
    expect(pVeh.lateralVel).toBe(0);
    expect(state.playerBraking).toBe(false);
    const xAfterUndock = player.pos.x;
    drive.onUpdate(16);
    expect(Math.abs(player.pos.x - xAfterUndock)).toBeLessThan(0.01);
    releaseEntity(dockVan);

    // 3. Weapons Van does not oscillate at y = 140 when braking below 94 MPH
    state.reset();
    state.speedMph = 60;
    const brakingVan = pools.spawnWeaponsVan(getLaneCenter(2), 160, 2, "oil_slick");
    let prevY = brakingVan.pos.y;
    for (let i = 0; i < 40; i += 1) {
      ai.onUpdate(16);
      expect(brakingVan.pos.y).toBeLessThanOrEqual(prevY + 1e-6);
      expect(brakingVan.pos.y).toBeGreaterThanOrEqual(140);
      prevY = brakingVan.pos.y;
    }
    expect(brakingVan.pos.y).toBe(140);
    // Additional frames stay pinned at exactly y = 140 with zero oscillation
    for (let i = 0; i < 10; i += 1) {
      ai.onUpdate(16);
      expect(brakingVan.pos.y).toBe(140);
    }
    releaseEntity(brakingVan);

    // Also verify van rolling in from y = -150 while braking stops smoothly at y = 140 without bouncing
    const enteringVan = pools.spawnWeaponsVan(getLaneCenter(2), 120, 2, "oil_slick");
    let prevEnterY = enteringVan.pos.y;
    for (let i = 0; i < 30; i += 1) {
      ai.onUpdate(16);
      expect(enteringVan.pos.y).toBeGreaterThanOrEqual(prevEnterY - 1e-6);
      expect(enteringVan.pos.y).toBeLessThanOrEqual(140);
      prevEnterY = enteringVan.pos.y;
    }
    expect(enteringVan.pos.y).toBe(140);
    releaseEntity(enteringVan);

    // 4. Weapons Van spawn marks occupiedTopMask so same-frame traffic never spawns in the van's lane
    pools.releaseTrafficAndHazards();
    state.reset();
    spawner.reset();
    // Occupy lanes 0 and 3 at top, leave lanes 1 and 2 open; arm van in lane 1
    pools.spawnCivilian("sedan_blue", getLaneCenter(0), 60, 0);
    pools.spawnCivilian("hatch_yellow", getLaneCenter(3), 60, 3);
    state.distanceMeters = VAN_FIRST_SPAWN_METERS + 10;
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.1); // picks vanLaneIndex = 1 and first open candidate
    try {
      spawner.onUpdate(50); // arms vanPendingSpawn with vanLaneIndex = 1
      expect(state.vanLaneIndex).toBe(1);
      // Expire approach timer and force civilian/enemy cooldowns to fire on the exact spawn frame
      state.vanApproachTimerSec = 0.01;
      const spawnerInternal = spawner as unknown as {
        civilianCooldownSec: number;
        enemyCooldownSec: number;
      };
      spawnerInternal.civilianCooldownSec = 0.01;
      spawnerInternal.enemyCooldownSec = 0.01;
      spawner.onUpdate(50);

      // Lane 1 has the Weapons Van; no civilian or enemy may have spawned in lane 1 at top
      const sameLaneOverlaps = scene.actors.filter(
        (a) =>
          isLiveActor(a) &&
          a.has(VehicleComponent) &&
          a.get(VehicleComponent).kind !== "weapons_van" &&
          a.get(VehicleComponent).kind !== "player" &&
          Math.abs(a.pos.x - getLaneCenter(1)) < 10 &&
          a.pos.y < 0,
      );
      expect(sameLaneOverlaps).toHaveLength(0);
    } finally {
      randomSpy.mockRestore();
    }

    // 5. VehicleAiSystem & HighwayCollisionSystem clearScratch() empty internal actor references,
    //    and pooled vehicles/projectiles/floating texts maintain sleep & forceOnScreen flags cleanly
    ai.clearScratch();
    collision.clearScratch();
    const parkedEnemy = pools.spawnEnemy("switcher", getLaneCenter(0), 220, 0);
    expect(parkedEnemy.hasTag("ex.is_sleeping")).toBe(true);
    expect(parkedEnemy.graphics.forceOnScreen).toBe(true);
    const liveText = pools.spawnFloatingText(560, 300, "+500");
    expect(liveText.hasTag("ex.is_sleeping")).toBe(false);
    expect(liveText.graphics.forceOnScreen).toBe(true);
    releaseEntity(liveText);
    expect(liveText.hasTag("ex.is_sleeping")).toBe(true);
  });
});
