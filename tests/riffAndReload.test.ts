import { Actor, Scene, vec } from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MetalAudioEngine } from "../src/games/riff-and-reload/audio/metalAudio.ts";
import { EnemyComponent } from "../src/games/riff-and-reload/components/enemyComponent.ts";
import { GrenadeComponent } from "../src/games/riff-and-reload/components/grenadeComponent.ts";
import { HealthComponent } from "../src/games/riff-and-reload/components/healthComponent.ts";
import { WeaponComponent } from "../src/games/riff-and-reload/components/weaponComponent.ts";
import {
  ARENA_HEIGHT,
  ARENA_MARGIN,
  ARENA_WIDTH,
  GRENADE_FUSE_SEC,
  MAX_GRENADES,
  MAX_HIT_PARTICLES,
} from "../src/games/riff-and-reload/config.ts";
import { createBulletEntity } from "../src/games/riff-and-reload/entities/bulletEntity.ts";
import { createEnemyEntity } from "../src/games/riff-and-reload/entities/enemyEntity.ts";
import { createGrenadeEntity } from "../src/games/riff-and-reload/entities/grenadeEntity.ts";
import { createHitParticleEntity } from "../src/games/riff-and-reload/entities/hitParticleEntity.ts";
import { createPickupEntity } from "../src/games/riff-and-reload/entities/pickupEntity.ts";
import { createPlayerEntity } from "../src/games/riff-and-reload/entities/playerEntity.ts";
import { freezeActors, unfreezeActors } from "../src/games/riff-and-reload/scene/pauseFreeze.ts";
import {
  buildWaveRoster,
  computeGrenadeBlinkRateHz,
  MatchState,
  pickEdgeSpawnPoint,
  rollPickupDrop,
} from "../src/games/riff-and-reload/state/matchState.ts";
import { CombatSystem } from "../src/games/riff-and-reload/systems/combatSystem.ts";
import { EnemyAiSystem } from "../src/games/riff-and-reload/systems/enemyAiSystem.ts";
import { GrenadeSystem } from "../src/games/riff-and-reload/systems/grenadeSystem.ts";
import { LifetimeSystem } from "../src/games/riff-and-reload/systems/lifetimeSystem.ts";
import { PickupSystem } from "../src/games/riff-and-reload/systems/pickupSystem.ts";
import { PlayerControlSystem } from "../src/games/riff-and-reload/systems/playerControlSystem.ts";
import { SpawnWaveSystem } from "../src/games/riff-and-reload/systems/spawnWaveSystem.ts";
import {
  createEmptyActionMap,
  type InputReader,
  type InputSnapshot,
} from "../src/shared/input.ts";

describe("HealthComponent", () => {
  it("applies damage, respects invulnerability frames, and caps healing", () => {
    const health = new HealthComponent(100);
    expect(health.applyDamage(30, 0.5)).toBe(true);
    expect(health.hp).toBe(70);

    // Blocked while invulnerable
    expect(health.applyDamage(20, 0.5)).toBe(false);
    expect(health.hp).toBe(70);

    health.tickTimers(0.6);
    expect(health.invulnerableTimerSec).toBe(0);
    expect(health.heal(50)).toBe(30);
    expect(health.hp).toBe(100);
  });
});

describe("WeaponComponent", () => {
  it("enforces semi-auto cooldown and grenade capacity", () => {
    const weapon = new WeaponComponent(MAX_GRENADES, MAX_GRENADES);
    expect(weapon.canFire()).toBe(true);
    weapon.consumeShot();
    expect(weapon.canFire()).toBe(false);

    weapon.tick(0.2);
    expect(weapon.canFire()).toBe(true);

    expect(weapon.consumeGrenade()).toBe(true);
    expect(weapon.grenades).toBe(MAX_GRENADES - 1);
    expect(weapon.addGrenade(1)).toBe(true);
    expect(weapon.grenades).toBe(MAX_GRENADES);
    expect(weapon.addGrenade(1)).toBe(false);
  });

  it("accumulates recoil on shots, spreads aim proportionally, and recovers over time", () => {
    const weapon = new WeaponComponent();
    weapon.aimAngle = 0.5;

    // First shot from rest is dead accurate
    expect(weapon.recoil).toBe(0);
    expect(weapon.computeShotAngle(() => 1)).toBeCloseTo(0.5);

    weapon.consumeShot();
    expect(weapon.recoil).toBeGreaterThan(0);

    // At rng=1 and rng=0, shot angle deviates symmetrically from aimAngle
    const highAngle = weapon.computeShotAngle(() => 1);
    const lowAngle = weapon.computeShotAngle(() => 0);
    expect(highAngle).toBeGreaterThan(0.5);
    expect(lowAngle).toBeLessThan(0.5);
    expect(highAngle - 0.5).toBeCloseTo(0.5 - lowAngle);

    // Recoil recovers smoothly back to 0
    weapon.tick(2.0);
    expect(weapon.recoil).toBe(0);
  });
});

describe("Riff & Reload MatchState & Helpers", () => {
  it("escalates wave rosters with new enemy archetypes", () => {
    const wave1 = buildWaveRoster(1);
    const wave4 = buildWaveRoster(4);
    expect(wave1.length).toBeGreaterThan(0);
    expect(wave4.length).toBeGreaterThan(wave1.length);
    expect(wave4).toContain("shooter");
    expect(wave4).toContain("spreader");
    expect(wave4).toContain("brute");
  });

  it("accelerates grenade blink rate as fuse approaches zero", () => {
    const early = computeGrenadeBlinkRateHz(GRENADE_FUSE_SEC, GRENADE_FUSE_SEC);
    const mid = computeGrenadeBlinkRateHz(GRENADE_FUSE_SEC / 2, GRENADE_FUSE_SEC);
    const late = computeGrenadeBlinkRateHz(0.05, GRENADE_FUSE_SEC);

    expect(mid).toBeGreaterThan(early);
    expect(late).toBeGreaterThan(mid);
  });

  it("rolls pickup drops deterministically with injected rng", () => {
    expect(rollPickupDrop(() => 0.9)).toBeNull();
    let calls = 0;
    const healthDrop = rollPickupDrop(() => {
      calls += 1;
      return calls === 1 ? 0.05 : 0.2;
    });
    expect(healthDrop).toBe("health");

    calls = 0;
    const grenadeDrop = rollPickupDrop(() => {
      calls += 1;
      return calls === 1 ? 0.05 : 0.8;
    });
    expect(grenadeDrop).toBe("grenade");
  });

  it("picks edge spawn points along the arena perimeter", () => {
    const top = pickEdgeSpawnPoint(() => 0.05);
    expect(top.edge).toBe("top");
    expect(top.y).toBe(ARENA_MARGIN);
    expect(top.x).toBeGreaterThanOrEqual(ARENA_MARGIN);
    expect(top.x).toBeLessThanOrEqual(ARENA_WIDTH - ARENA_MARGIN);

    const right = pickEdgeSpawnPoint(() => 0.9);
    expect(right.edge).toBe("right");
    expect(right.x).toBe(ARENA_WIDTH - ARENA_MARGIN);
    expect(right.y).toBeGreaterThanOrEqual(ARENA_MARGIN);
    expect(right.y).toBeLessThanOrEqual(ARENA_HEIGHT - ARENA_MARGIN);
  });

  it("tracks combat intensity and decays smoothly toward activity floor", () => {
    const state = new MatchState();
    state.addIntensity(0.9);
    expect(state.intensity).toBeCloseTo(0.9);

    state.decayIntensity(1.0, 0, 0);
    expect(state.intensity).toBeLessThan(0.9);

    state.reset();
    expect(state.intensity).toBe(0);
    expect(state.score).toBe(0);
  });

  it("initializes EnemyComponent and GrenadeComponent with valid stats", () => {
    const spreader = new EnemyComponent("spreader");
    expect(spreader.fireCooldownSec).toBeGreaterThan(0);
    const grenade = new GrenadeComponent();
    expect(grenade.explosionRadius).toBeGreaterThan(0);
  });

  it("freezes and restores all actor velocities on pause and resume", () => {
    const enemy = new Actor({ vel: vec(120, -80), angularVelocity: 4 });
    const stationary = new Actor({ vel: vec(0, 0), angularVelocity: 0 });

    const saved = freezeActors([enemy, stationary]);
    expect(saved.size).toBe(1);
    expect(enemy.vel.x).toBe(0);
    expect(enemy.vel.y).toBe(0);
    expect(enemy.angularVelocity).toBe(0);

    unfreezeActors(saved);
    expect(saved.size).toBe(0);
    expect(enemy.vel.x).toBe(120);
    expect(enemy.vel.y).toBe(-80);
    expect(enemy.angularVelocity).toBe(4);
  });
});

describe("Riff & Reload ECS Systems", () => {
  const originalDocument = globalThis.document;

  beforeAll(() => {
    const noop = (): void => {};
    const fakeCtx = new Proxy<Record<string, unknown>>(
      {},
      {
        get: () => noop,
      },
    );
    const fakeCanvas = (): HTMLCanvasElement =>
      ({
        width: 0,
        height: 0,
        style: {},
        setAttribute: vi.fn(),
        getAttribute: vi.fn(),
        getContext: () => fakeCtx,
      }) as unknown as HTMLCanvasElement;

    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: { createElement: () => fakeCanvas() },
    });
  });

  afterAll(() => {
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: originalDocument,
    });
  });
  it("CombatSystem does not double-score an enemy killed by two bullets in one frame or apply post-death contact damage", () => {
    const scene = new Scene();
    const state = new MatchState();
    const audio = new MetalAudioEngine();
    const combat = new CombatSystem(scene.world, scene, state, audio);

    const player = createPlayerEntity();
    player.pos = vec(300, 300);
    scene.add(player);

    const enemy = createEnemyEntity("rusher", 300, 300);
    const enemyScore = enemy.get(EnemyComponent).scoreValue;
    scene.add(enemy);

    const bullet1 = createBulletEntity({
      x: 300,
      y: 300,
      angle: 0,
      speed: 800,
      damage: 100,
      faction: "player",
    });
    const bullet2 = createBulletEntity({
      x: 300,
      y: 300,
      angle: 0,
      speed: 800,
      damage: 100,
      faction: "player",
    });
    scene.add(bullet1);
    scene.add(bullet2);

    combat.onUpdate(16);

    expect(state.score).toBe(enemyScore);
    expect(enemy.isKilled).toBe(true);
    expect(player.get(HealthComponent).hp).toBe(100);
  });

  it("GrenadeSystem does not double-score enemies hit by two grenades in one frame", () => {
    const scene = new Scene();
    const state = new MatchState();
    const audio = new MetalAudioEngine();
    const grenades = new GrenadeSystem(scene.world, scene, state, audio);

    const enemy = createEnemyEntity("rusher", 400, 400);
    const enemyScore = enemy.get(EnemyComponent).scoreValue;
    scene.add(enemy);

    const g1 = createGrenadeEntity(400, 400, 0);
    const g2 = createGrenadeEntity(405, 400, 0);
    g1.get(GrenadeComponent).remainingFuseSec = 0.005;
    g2.get(GrenadeComponent).remainingFuseSec = 0.005;
    scene.add(g1);
    scene.add(g2);

    grenades.onUpdate(16);

    expect(state.score).toBe(enemyScore);
    expect(enemy.isKilled).toBe(true);
  });

  it("EnemyAiSystem clamps enemies inside the arena bounds", () => {
    const scene = new Scene();
    const state = new MatchState();
    const ai = new EnemyAiSystem(scene.world, scene, state);

    const player = createPlayerEntity();
    player.pos = vec(100, 100);
    scene.add(player);

    const enemy = createEnemyEntity("shooter", -50, ARENA_HEIGHT + 50);
    const radius = enemy.get(EnemyComponent).radius;
    scene.add(enemy);

    ai.onUpdate(16);

    expect(enemy.pos.x).toBe(ARENA_MARGIN + radius);
    expect(enemy.pos.y).toBe(ARENA_HEIGHT - ARENA_MARGIN - radius);
    // Enemy rotates to face toward the player (Excalibur canonicalizes rotation to [0, 2*PI))
    const expectedAngle = Math.atan2(player.pos.y - (ARENA_HEIGHT + 50), player.pos.x - -50);
    expect(Math.cos(enemy.rotation)).toBeCloseTo(Math.cos(expectedAngle));
    expect(Math.sin(enemy.rotation)).toBeCloseTo(Math.sin(expectedAngle));
  });

  it("PickupSystem leaves pickups on the ground when player is already at max HP or max grenades", () => {
    const scene = new Scene();
    const state = new MatchState();
    const audio = new MetalAudioEngine();
    const pickups = new PickupSystem(scene.world, state, audio);

    const player = createPlayerEntity();
    player.pos = vec(400, 400);
    scene.add(player);

    const healthPickup = createPickupEntity("health", 400, 400);
    const grenadePickup = createPickupEntity("grenade", 400, 400);
    scene.add(healthPickup);
    scene.add(grenadePickup);

    pickups.onUpdate(16);
    expect(healthPickup.isKilled).toBe(false);
    expect(grenadePickup.isKilled).toBe(false);

    // Damage player and spend a grenade -> both pickups should now be collected
    player.get(HealthComponent).applyDamage(30);
    player.get(WeaponComponent).consumeGrenade();

    pickups.onUpdate(16);
    expect(healthPickup.isKilled).toBe(true);
    expect(grenadePickup.isKilled).toBe(true);
  });

  it("PlayerControlSystem preserves gamepad aim when right stick is released and respects inputConsumedThisFrame", () => {
    const scene = new Scene();
    const state = new MatchState();
    const audio = new MetalAudioEngine();

    let currentSnapshot: InputSnapshot = {
      held: createEmptyActionMap(),
      justPressed: createEmptyActionMap(),
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 1,
      gamepadConnected: true,
    };

    const input: InputReader = {
      getSnapshot: () => currentSnapshot,
      isHeld: (action) => currentSnapshot.held[action],
      justPressed: (action) => currentSnapshot.justPressed[action],
    };

    const control = new PlayerControlSystem(scene.world, scene, input, state, audio);
    const player = createPlayerEntity();
    scene.add(player);

    // Push right stick down (+Y => angle PI/2)
    control.onUpdate(16);
    expect(player.get(WeaponComponent).aimAngle).toBeCloseTo(Math.PI / 2);

    // Release right stick while inputConsumedThisFrame is true and grenade is justPressed
    const justPressed = createEmptyActionMap();
    justPressed.grenade = true;
    currentSnapshot = {
      ...currentSnapshot,
      justPressed,
      aimX: 0,
      aimY: 0,
    };
    state.inputConsumedThisFrame = true;

    control.onUpdate(16);

    // Aim angle must stay at PI/2 (not snap to top-left) and grenade must not be consumed
    expect(player.get(WeaponComponent).aimAngle).toBeCloseTo(Math.PI / 2);
    expect(player.get(WeaponComponent).grenades).toBe(MAX_GRENADES);
    expect(state.inputConsumedThisFrame).toBe(false);
  });

  it("LifetimeSystem caps excess hit particles at MAX_HIT_PARTICLES", () => {
    const scene = new Scene();
    const state = new MatchState();
    const lifetime = new LifetimeSystem(scene.world, state);

    const total = MAX_HIT_PARTICLES + 25;
    const spawned: Actor[] = [];
    for (let i = 0; i < total; i += 1) {
      const p = createHitParticleEntity({
        x: 300,
        y: 300,
        directionAngle: 0,
        colorHex: "#fde047",
      });
      spawned.push(p);
      scene.add(p);
    }

    lifetime.onUpdate(16);

    const alive = spawned.filter((p) => !p.isKilled).length;
    expect(alive).toBe(MAX_HIT_PARTICLES);
  });

  it("halts simulation when state.isSimFrozen is true without opening Pause, and blocks damage in God Mode", () => {
    const scene = new Scene();
    const state = new MatchState();
    const audio = new MetalAudioEngine();
    const combat = new CombatSystem(scene.world, scene, state, audio);
    const spawn = new SpawnWaveSystem(scene.world, scene, state);

    const player = createPlayerEntity();
    player.pos = vec(300, 300);
    scene.add(player);

    const enemy = createEnemyEntity("rusher", 300, 300);
    scene.add(enemy);

    // Frozen simulation halts combat without setting isPaused
    state.isSimFrozen = true;
    expect(state.isPaused).toBe(false);
    expect(state.isSimulationHalted).toBe(true);
    combat.onUpdate(16);
    expect(player.get(HealthComponent).hp).toBe(100);

    // Unfreeze with God Mode enabled -> player still takes no contact damage
    state.isSimFrozen = false;
    state.isGodMode = true;
    combat.onUpdate(16);
    expect(player.get(HealthComponent).hp).toBe(100);

    // Jump to Wave 5 clears active enemies and populates wave 5 roster
    spawn.jumpToWave(5);
    expect(state.wave).toBe(5);
    expect(enemy.isKilled).toBe(true);
    expect(state.enemiesRemainingInWave).toBe(buildWaveRoster(5).length);
  });
});
