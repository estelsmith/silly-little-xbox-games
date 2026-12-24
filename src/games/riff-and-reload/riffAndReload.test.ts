import {
  Actor,
  Canvas,
  Label,
  PointerComponent,
  Scene,
  vec,
  type Color,
  type ExcaliburGraphicsContext,
  type Vector,
} from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { installCanvasMock } from "../../../tests/helpers/canvasMock.ts";
import {
  createEmptyActionMap,
  type InputBinding,
  type InputReader,
  type InputSnapshot,
} from "../../shared/input.ts";
import { MetalAudioEngine } from "./audio/metalAudio.ts";
import { ArenaPropComponent } from "./components/arenaPropComponent.ts";
import { EnemyComponent } from "./components/enemyComponent.ts";
import { FloatingTextComponent } from "./components/floatingTextComponent.ts";
import { GrenadeComponent } from "./components/grenadeComponent.ts";
import { HealthComponent } from "./components/healthComponent.ts";
import { PickupComponent } from "./components/pickupComponent.ts";
import { PlayerComponent } from "./components/playerComponent.ts";
import { SpawnTelegraphComponent } from "./components/spawnTelegraphComponent.ts";
import {
  PoolableComponent,
  freezeActors,
  isLiveActor,
  releaseEntity,
  unfreezeActors,
} from "../../shared/poolable.ts";
import { StageHazardComponent } from "./components/stageHazardComponent.ts";
import { VfxComponent } from "./components/vfxComponent.ts";
import { WeaponComponent } from "./components/weaponComponent.ts";
import {
  AMP_PILLAR_ARC_COOLDOWN_SEC,
  AMP_PILLAR_ARC_DAMAGE,
  AMP_PILLAR_HALF_SIZE,
  ARENA_HEIGHT,
  ARENA_MARGIN,
  ARENA_WIDTH,
  BEAT_STREAK_MILESTONE,
  COOP_REVIVE_DURATION_SEC,
  COOP_REVIVE_HP_RATIO,
  COOP_WAVE_CLEAR_REVIVE_HP_RATIO,
  GRENADE_FUSE_SEC,
  MAX_FLOATING_TEXTS,
  MAX_GRENADES,
  MAX_HIT_PARTICLES,
  MAX_SCORCH_MARKS,
  MAX_SHELL_CASINGS,
  MAX_VFX_ENTITIES,
  PICKUP_BLINK_THRESHOLD_SEC,
  PICKUP_DROP_CHANCE,
  PICKUP_MAGNET_RADIUS,
  QUICK_HANDS_RELOAD_MULT,
  SCAVENGER_DROP_CHANCE_MULT,
  STEADY_HANDS_RECOIL_MULT,
  WEAPON_STATS,
} from "./config.ts";
import { createAimOverlayEntity } from "./entities/aimOverlayEntity.ts";
import { createAmpPillarEntity, createPyroBarrelEntity } from "./entities/arenaPropEntity.ts";
import { createBulletEntity } from "./entities/bulletEntity.ts";
import { createEnemyEntity } from "./entities/enemyEntity.ts";
import { createFloatingTextEntity } from "./entities/floatingTextEntity.ts";
import { createGrenadeEntity } from "./entities/grenadeEntity.ts";
import { ParticleBatch } from "./entities/particleBatchEntity.ts";
import { createPickupEntity } from "./entities/pickupEntity.ts";
import { createPlayerEntity } from "./entities/playerEntity.ts";
import { createSpawnTelegraphEntity } from "./entities/spawnTelegraphEntity.ts";
import { createStageHazardEntity } from "./entities/stageHazardEntity.ts";
import {
  createDamageVignetteEntity,
  createStageFloorEntity,
  createStageOverlayEntity,
} from "./entities/stageOverlayEntity.ts";
import { createTelegraphOverlayEntity } from "./entities/telegraphOverlayEntity.ts";
import {
  createBeamTrailEntity,
  createDashGhostEntity,
  createMuzzleFlashEntity,
  createScorchMarkEntity,
  createShockwaveRingEntity,
} from "./entities/vfxEntity.ts";
import { MAX_POOL_ENEMIES_PER_TYPE, RiffEntityPools } from "./scene/entityPools.ts";
import { ArenaHud } from "./scene/hud.ts";
import { getPerkIconGraphic } from "./scene/perkIcons.ts";
import {
  createMutableMagazineGraphic,
  getGrenadeHudIconGraphic,
  getWeaponIconGraphic,
} from "./scene/weaponHudIcons.ts";
import { loadHighScoreRecord, saveHighScoreRecord } from "./state/highScore.ts";
import {
  buildWaveRoster,
  computeComboMultiplier,
  computeGrenadeBlinkRateHz,
  getComboTierInfo,
  MatchState,
  pickEdgeSpawnPoint,
  pickWaveMutator,
  rollPickupDrop,
} from "./state/matchState.ts";
import { ENCORE_PERKS, rollEncorePerkChoices, type EncorePerkId } from "./state/perks.ts";
import { isBlockedByFrontalShield, testBulletAgainstPillar } from "./systems/arenaCollision.ts";
import { CombatSystem } from "./systems/combatSystem.ts";
import { EnemyAiSystem } from "./systems/enemyAiSystem.ts";
import { GrenadeSystem } from "./systems/grenadeSystem.ts";
import { LifetimeSystem } from "./systems/lifetimeSystem.ts";
import { PickupSystem } from "./systems/pickupSystem.ts";
import {
  normalizeAngleDelta,
  PlayerControlSystem,
  stepGamepadAimAngle,
} from "./systems/playerControlSystem.ts";
import { SpawnWaveSystem } from "./systems/spawnWaveSystem.ts";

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

  it("rolls pickup drops deterministically with 10% base chance and 20% with Scavenger", () => {
    expect(PICKUP_DROP_CHANCE).toBe(0.1);
    expect(rollPickupDrop(() => 0.15)).toBeNull();
    expect(rollPickupDrop(() => 0.9)).toBeNull();

    // Scavenger doubles drop chance from 10% -> 20%
    let calls = 0;
    const scavDrop = rollPickupDrop(() => {
      calls += 1;
      return calls === 1 ? 0.15 : 0.2;
    }, SCAVENGER_DROP_CHANCE_MULT);
    expect(scavDrop).toBe("health");
    expect(rollPickupDrop(() => 0.25, SCAVENGER_DROP_CHANCE_MULT)).toBeNull();

    calls = 0;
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

    state.isGodMode = true;
    state.reset();
    expect(state.intensity).toBe(0);
    expect(state.score).toBe(0);
    expect(state.isGodMode).toBe(false);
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
  let restoreCanvas: () => void;

  beforeAll(() => {
    restoreCanvas = installCanvasMock();
  });

  afterAll(() => {
    restoreCanvas();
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

    // Push right stick down (+Y => angle PI/2): smooths toward target instead of snapping in 1 frame
    control.onUpdate(16);
    const afterOneFrame = player.get(WeaponComponent).aimAngle;
    expect(afterOneFrame).toBeGreaterThan(0.05);
    expect(afterOneFrame).toBeLessThan(Math.PI / 2 - 0.5);

    // Holding the stick down smoothly converges onto PI/2
    for (let i = 0; i < 45; i += 1) {
      control.onUpdate(16);
    }
    expect(player.get(WeaponComponent).aimAngle).toBeCloseTo(Math.PI / 2, 2);

    // Release right stick while inputConsumedThisFrame is true and left trigger (grenade) is justPressed
    const justPressed = createEmptyActionMap();
    justPressed.triggerLeft = true;
    currentSnapshot = {
      ...currentSnapshot,
      justPressed,
      aimX: 0,
      aimY: 0,
    };
    state.inputConsumedThisFrame = true;

    control.onUpdate(16);

    // Aim angle must stay at PI/2 (not snap to top-left) and grenade must not be consumed
    expect(player.get(WeaponComponent).aimAngle).toBeCloseTo(Math.PI / 2, 2);
    expect(player.get(WeaponComponent).grenades).toBe(MAX_GRENADES);
    expect(state.inputConsumedThisFrame).toBe(false);
  });

  it("stepGamepadAimAngle smooths turns, weights speed by stick deflection, and wraps shortest path", () => {
    // Below threshold => inactive, keeps current angle
    expect(stepGamepadAimAngle(0.75, 0.05, 0.05, 0.016)).toEqual({ angle: 0.75, active: false });

    // Shortest-path wrap across the -PI / +PI seam
    expect(normalizeAngleDelta(Math.PI * 1.9)).toBeCloseTo(-Math.PI * 0.1, 5);
    const wrappedStep = stepGamepadAimAngle(Math.PI - 0.1, -1, -0.2, 0.016);
    expect(wrappedStep.active).toBe(true);
    // Moving from +3.04 rad toward -2.94 rad should step across +PI into negative angles
    expect(Math.abs(normalizeAngleDelta(wrappedStep.angle - Math.atan2(-0.2, -1)))).toBeLessThan(
      Math.abs(normalizeAngleDelta(Math.PI - 0.1 - Math.atan2(-0.2, -1))),
    );

    // Gentle tilt rotates slower than full stick deflection for finer precision
    const gentle = stepGamepadAimAngle(0, 0, 0.4, 0.016);
    const full = stepGamepadAimAngle(0, 0, 1.0, 0.016);
    expect(gentle.angle).toBeGreaterThan(0);
    expect(gentle.angle).toBeLessThan(full.angle);
    expect(full.angle).toBeLessThan(Math.PI / 2);
  });

  it("ParticleBatch caps hit particles and shell casings without allocating Actors and renders distinct Vectors", () => {
    const scene = new Scene();
    const state = new MatchState();
    const pools = new RiffEntityPools(scene);
    pools.attachAndWarm();
    const lifetime = new LifetimeSystem(scene.world, state, pools);

    for (let i = 0; i < MAX_HIT_PARTICLES + 25; i += 1) {
      pools.spawnHitParticle({
        x: 300 + i,
        y: 300,
        directionAngle: 0,
        colorHex: "#fde047",
      });
    }
    for (let i = 0; i < MAX_SHELL_CASINGS + 15; i += 1) {
      pools.spawnShellCasing(200 + i, 200, 0);
    }

    expect(pools.particles.activeParticleCount).toBe(MAX_HIT_PARTICLES);
    expect(pools.particles.activeCasingCount).toBe(MAX_SHELL_CASINGS);

    const circles: Vector[] = [];
    const lines: { readonly p0: Vector; readonly p1: Vector }[] = [];
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      opacity: 1,
      drawCircle: (pos: Vector) => {
        circles.push(pos);
      },
      drawLine: (p0: Vector, p1: Vector) => {
        lines.push({ p0, p1 });
      },
    } as unknown as ExcaliburGraphicsContext;

    pools.particles.particleActor.graphics.onPostDraw?.(ctx, 16);
    pools.particles.casingActor.graphics.onPostDraw?.(ctx, 16);
    expect(circles).toHaveLength(MAX_HIT_PARTICLES);
    expect(new Set(circles).size).toBe(MAX_HIT_PARTICLES);
    expect(lines).toHaveLength(MAX_SHELL_CASINGS * 2);

    // Stepping past lifetime expires all particles cleanly
    lifetime.onUpdate(500);
    expect(pools.particles.activeParticleCount).toBe(0);
    expect(pools.particles.activeCasingCount).toBe(MAX_SHELL_CASINGS);
    lifetime.onUpdate(8000);
    expect(pools.particles.activeCasingCount).toBe(0);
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

    // Jump to Wave 5 clears active enemies and populates wave 5 roster (including boss)
    spawn.jumpToWave(5);
    expect(state.wave).toBe(5);
    expect(enemy.isKilled).toBe(true);
    expect(state.enemiesRemainingInWave).toBe(buildWaveRoster(5).length);
    expect(buildWaveRoster(5)).toContain("boss");
  });

  it("supports Active Reload sweet-spot perfect reload, jam penalty, weapon cycling, and Dash", () => {
    const weapon = new WeaponComponent();
    expect(weapon.currentAmmo).toBe(weapon.maxAmmo);

    // Spend one shot and start reload
    weapon.consumeShot();
    expect(weapon.currentAmmo).toBe(weapon.maxAmmo - 1);
    expect(weapon.startReload()).toBe(true);
    expect(weapon.isReloading).toBe(true);

    // Advance into sweet spot (0.52..0.72) and trigger perfect active reload
    weapon.tick(weapon.reloadDurationSec * 0.6);
    expect(weapon.attemptActiveReload()).toBe("perfect");
    expect(weapon.isReloading).toBe(false);
    expect(weapon.currentAmmo).toBe(weapon.maxAmmo);
    expect(weapon.isAmped).toBe(true);

    // Jammed reload extends duration when attempted early
    weapon.consumeShot();
    weapon.startReload();
    const beforeDur = weapon.reloadDurationSec;
    weapon.tick(0.05);
    expect(weapon.attemptActiveReload()).toBe("jam");
    expect(weapon.reloadJammed).toBe(true);
    expect(weapon.reloadDurationSec).toBeGreaterThan(beforeDur);

    // Weapon unlocking and cycling
    expect(weapon.unlockWeapon("shotgun")).toBe(true);
    expect(weapon.cycleWeapon()).toBe("shotgun");
    expect(weapon.weaponId).toBe("shotgun");
    expect(weapon.cycleWeapon()).toBe("pistol");

    // Dash triggers invuln/velocity window and goes on cooldown
    expect(weapon.startDash(1, 0)).toBe(true);
    expect(weapon.isDashing).toBe(true);
    expect(weapon.canDash).toBe(false);
    weapon.tick(0.2);
    expect(weapon.isDashing).toBe(false);
    weapon.tick(1.5);
    expect(weapon.canDash).toBe(true);
  });

  it("tracks combo multipliers, vampiric heals, overdrive charge, perks, and high scores", () => {
    expect(computeComboMultiplier(0)).toBe(1);
    expect(computeComboMultiplier(3)).toBe(2);
    expect(computeComboMultiplier(10)).toBe(4);
    expect(computeComboMultiplier(24)).toBe(8);

    const state = new MatchState();
    state.ownedPerks.add("vampiric_riff");

    let healedCount = 0;
    for (let i = 0; i < 4; i += 1) {
      const res = state.registerKill(100);
      if (res.shouldVampHeal) healedCount += 1;
    }
    expect(healedCount).toBe(1);
    expect(state.combo).toBe(4);
    expect(state.comboMultiplier).toBe(2);
    expect(state.overdriveCharge).toBeGreaterThan(0);

    // Encore perk choices return 3 unique definitions and lockout resets cleanly
    const choices = rollEncorePerkChoices(state.ownedPerks, 3);
    expect(choices.length).toBe(3);
    expect(new Set(choices.map((c) => c.id)).size).toBe(3);
    state.perkSelectLockoutSec = 0.65;
    state.reset();
    expect(state.perkSelectLockoutSec).toBe(0);
    expect(state.selectedOverlayButtonIndex).toBe(0);

    // High score record handles safe load/save
    const saved = saveHighScoreRecord(2500, 6);
    expect(saved.bestScore).toBeGreaterThanOrEqual(2500);
    expect(loadHighScoreRecord().bestWave).toBeGreaterThanOrEqual(0);
  });

  it("blocks frontal bullets on Shielded Roadies, allows piercing/flank shots, and detonates Pyro Barrels & Pillars", () => {
    const scene = new Scene();
    const state = new MatchState();
    const audio = new MetalAudioEngine();
    const combat = new CombatSystem(scene.world, scene, state, audio);

    const player = createPlayerEntity();
    player.pos = vec(200, 300);
    scene.add(player);

    // Shielded Roadie facing left (PI) toward player at x=200
    const shielded = createEnemyEntity("shielded", 350, 300);
    shielded.rotation = Math.PI;
    scene.add(shielded);
    const initialHp = shielded.get(HealthComponent).hp;

    expect(isBlockedByFrontalShield(Math.PI, 330, 300, 350, 300)).toBe(true);
    expect(isBlockedByFrontalShield(Math.PI, 370, 300, 350, 300)).toBe(false);

    // Normal frontal bullet is blocked by shield
    const frontBullet = createBulletEntity({
      x: 332,
      y: 300,
      angle: 0,
      speed: 800,
      damage: 25,
      faction: "player",
    });
    scene.add(frontBullet);
    combat.onUpdate(16);
    expect(frontBullet.isKilled).toBe(true);
    expect(shielded.get(HealthComponent).hp).toBe(initialHp);

    // Shield-bypassing (Railgun/Amped) bullet penetrates shield
    const railBullet = createBulletEntity({
      x: 332,
      y: 300,
      angle: 0,
      speed: 1200,
      damage: 50,
      faction: "player",
      bypassShield: true,
      pierce: 2,
    });
    scene.add(railBullet);
    combat.onUpdate(16);
    expect(shielded.get(HealthComponent).hp).toBe(initialHp - 50);

    // Amp Pillar blocks normal bullets
    const pillar = createAmpPillarEntity(600, 300);
    scene.add(pillar);
    const pillarBullet = createBulletEntity({
      x: 590,
      y: 300,
      angle: 0,
      speed: 800,
      damage: 25,
      faction: "player",
    });
    scene.add(pillarBullet);
    combat.onUpdate(16);
    expect(pillarBullet.isKilled).toBe(true);

    // Pyro Barrel explodes when destroyed and kills nearby rusher
    const barrel = createPyroBarrelEntity(800, 300);
    const nearbyRusher = createEnemyEntity("rusher", 850, 300);
    scene.add(barrel);
    scene.add(nearbyRusher);
    const barrelShot = createBulletEntity({
      x: 800,
      y: 300,
      angle: 0,
      speed: 800,
      damage: 40,
      faction: "player",
    });
    scene.add(barrelShot);
    combat.onUpdate(16);
    expect(barrel.isKilled).toBe(true);
    expect(nearbyRusher.isKilled).toBe(true);
  });

  it("handles Amp Shockwave, Cluster Grenades, Weapon Crate pickups, and VFX/FloatingText lifetimes", () => {
    const scene = new Scene();
    const state = new MatchState();
    const audio = new MetalAudioEngine();

    let currentSnapshot: InputSnapshot = {
      held: createEmptyActionMap(),
      justPressed: createEmptyActionMap(),
      moveX: 0,
      moveY: 0,
      aimX: 1,
      aimY: 0,
      gamepadConnected: true,
    };
    const input: InputReader = {
      getSnapshot: () => currentSnapshot,
      isHeld: (action) => currentSnapshot.held[action],
      justPressed: (action) => currentSnapshot.justPressed[action],
    };

    const control = new PlayerControlSystem(scene.world, scene, input, state, audio);
    const grenades = new GrenadeSystem(scene.world, scene, state, audio);
    const pickups = new PickupSystem(scene.world, state, audio, scene);
    const lifetime = new LifetimeSystem(scene.world, state);

    const player = createPlayerEntity();
    player.pos = vec(400, 400);
    scene.add(player);

    // Amp Shockwave vaporizes enemy bullets and damages enemies
    const enemyBullet = createBulletEntity({
      x: 450,
      y: 400,
      angle: Math.PI,
      speed: 250,
      damage: 14,
      faction: "enemy",
    });
    const rusher = createEnemyEntity("rusher", 460, 400);
    scene.add(enemyBullet);
    scene.add(rusher);

    state.overdriveCharge = 1;
    const jp = createEmptyActionMap();
    jp.bumperRight = true;
    currentSnapshot = { ...currentSnapshot, justPressed: jp };
    control.onUpdate(16);

    expect(state.overdriveCharge).toBe(0);
    expect(enemyBullet.isKilled).toBe(true);
    expect(rusher.isKilled).toBe(true);

    // Cluster Grenade splits into 3 mini-bomblets
    state.ownedPerks.add("cluster_grenades");
    const clusterGrenade = createGrenadeEntity(600, 400, 0);
    clusterGrenade.get(GrenadeComponent).remainingFuseSec = 0.005;
    scene.add(clusterGrenade);
    grenades.onUpdate(16);
    const bomblets = scene.actors.filter(
      (a) => !a.isKilled && a.has(GrenadeComponent) && a.get(GrenadeComponent).isClusterBomblet,
    );
    expect(bomblets.length).toBe(3);

    // Weapon Crate unlocks next locked weapon
    const weaponCrate = createPickupEntity("weapon", 400, 400);
    scene.add(weaponCrate);
    pickups.onUpdate(16);
    expect(weaponCrate.isKilled).toBe(true);
    expect(player.get(WeaponComponent).unlockedWeapons.length).toBe(2);

    // LifetimeSystem cleans up expired VFX and floating text
    const ring = createShockwaveRingEntity(400, 400, 60, "#fde047", 0.05);
    const text = createFloatingTextEntity(400, 400, "TEST", "#fde047", 18, 0.05);
    scene.add(ring);
    scene.add(text);
    lifetime.onUpdate(100);
    expect(ring.isKilled).toBe(true);
    expect(text.isKilled).toBe(true);
  });

  it("reuses cached Graphic and Font instances across transient entities to avoid WebGL texture exhaustion", () => {
    const batch = new ParticleBatch();
    batch.spawnHitParticle({ x: 100, y: 100, directionAngle: 0, colorHex: "#ef4444", radius: 3 });
    batch.spawnShellCasing(100, 100, 0);
    expect(batch.activeParticleCount).toBe(1);
    expect(batch.activeCasingCount).toBe(1);
    batch.clear();
    expect(batch.activeParticleCount).toBe(0);
    expect(batch.activeCasingCount).toBe(0);

    const b1 = createBulletEntity({
      x: 0,
      y: 0,
      angle: 0,
      speed: 500,
      damage: 10,
      faction: "player",
    });
    const b2 = createBulletEntity({
      x: 10,
      y: 10,
      angle: 1,
      speed: 500,
      damage: 10,
      faction: "player",
    });
    expect(b1.graphics.current).toBe(b2.graphics.current);

    const r1 = createShockwaveRingEntity(100, 100, 260, "#fde047", 0.2);
    const r2 = createShockwaveRingEntity(200, 200, 260, "#fde047", 0.2);
    expect(r1.graphics.current).toBe(r2.graphics.current);

    const m1 = createMuzzleFlashEntity(100, 100, 0, "#fde047", 1);
    const m2 = createMuzzleFlashEntity(200, 200, 1, "#fde047", 1);
    expect(m1.graphics.current).toBe(m2.graphics.current);

    const g1 = createDashGhostEntity(100, 100, 0);
    const g2 = createDashGhostEntity(200, 200, 1);
    expect(g1.graphics.current).toBe(g2.graphics.current);

    const s1 = createScorchMarkEntity(100, 100, 32);
    const s2 = createScorchMarkEntity(200, 200, 54);
    expect(s1.graphics.current).toBe(s2.graphics.current);

    const t1 = createSpawnTelegraphEntity("rusher", 100, 100);
    const t2 = createSpawnTelegraphEntity("rusher", 200, 200);
    expect(t1.graphics.current).toBe(t2.graphics.current);

    const e1 = createEnemyEntity("shooter", 100, 100);
    const e2 = createEnemyEntity("shooter", 200, 200);
    expect(e1.graphics.getGraphic("default")).toBe(e2.graphics.getGraphic("default"));
    expect(e1.graphics.getGraphic("flash")).toBe(e2.graphics.getGraphic("flash"));

    const pk1 = createPickupEntity("health", 100, 100);
    const pk2 = createPickupEntity("health", 200, 200);
    expect(pk1.graphics.current).toBe(pk2.graphics.current);

    const gr1 = createGrenadeEntity(100, 100, 0);
    const gr2 = createGrenadeEntity(200, 200, 1);
    expect(gr1.graphics.current).toBe(gr2.graphics.current);

    const pil1 = createAmpPillarEntity(100, 100);
    const pil2 = createAmpPillarEntity(200, 200);
    expect(pil1.graphics.current).toBe(pil2.graphics.current);

    const bar1 = createPyroBarrelEntity(100, 100);
    const bar2 = createPyroBarrelEntity(200, 200);
    expect(bar1.graphics.getGraphic("default")).toBe(bar2.graphics.getGraphic("default"));

    const ft1 = createFloatingTextEntity(100, 100, "CRIT!", "#fde047", 18);
    const ft2 = createFloatingTextEntity(200, 200, "AMPED!", "#fde047", 18);
    expect(ft1.font).toBe(ft2.font);
  });

  it("only activates active reload attempts on the reload button (actionSecondary), never on triggerRight", () => {
    const scene = new Scene();
    const state = new MatchState();
    const audio = new MetalAudioEngine();

    let currentSnapshot: InputSnapshot = {
      held: createEmptyActionMap(),
      justPressed: createEmptyActionMap(),
      moveX: 0,
      moveY: 0,
      aimX: 1,
      aimY: 0,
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

    const weapon = player.get(WeaponComponent);
    weapon.consumeShot(false);
    expect(weapon.startReload()).toBe(true);
    expect(weapon.isReloading).toBe(true);
    expect(weapon.reloadJammed).toBe(false);

    // Pulling the fire trigger early during reload must NOT trigger or jam active reload
    const firePress = createEmptyActionMap();
    firePress.triggerRight = true;
    currentSnapshot = { ...currentSnapshot, held: firePress, justPressed: firePress };
    control.onUpdate(50);
    expect(weapon.isReloading).toBe(true);
    expect(weapon.reloadJammed).toBe(false);

    // Advance into sweet spot (52%..72% of reloadDurationSec) and press dedicated reload button
    const idle = createEmptyActionMap();
    currentSnapshot = { ...currentSnapshot, held: idle, justPressed: idle };
    while (weapon.reloadProgress < weapon.reloadSweetStart + 0.04) {
      control.onUpdate(50);
    }
    expect(weapon.isReloading).toBe(true);

    const reloadPress = createEmptyActionMap();
    reloadPress.actionSecondary = true;
    currentSnapshot = { ...currentSnapshot, held: reloadPress, justPressed: reloadPress };
    control.onUpdate(16);
    expect(weapon.isReloading).toBe(false);
    expect(weapon.ampedRoundsRemaining).toBe(weapon.maxAmmo);
  });

  it("only offers unowned Encore Perks, stops offering once all are owned, and displays owned power-ups in top-left HUD", () => {
    const allIds = ENCORE_PERKS.map((p) => p.id);

    // When all but 2 perks are owned, only the 2 remaining unowned perks are offered
    const twoRemainingStart = allIds.length - 2;
    const mostOwned = new Set<EncorePerkId>(allIds.slice(0, twoRemainingStart));
    const twoLeft = rollEncorePerkChoices(mostOwned, 3, () => 0);
    expect(twoLeft.map((p) => p.id)).toEqual(allIds.slice(twoRemainingStart));
    expect(twoLeft.every((p) => !mostOwned.has(p.id))).toBe(true);

    // When all but 1 perk are owned, only the final 1 unowned perk is offered
    const oneRemainingStart = allIds.length - 1;
    const almostAllOwned = new Set<EncorePerkId>(allIds.slice(0, oneRemainingStart));
    const oneLeft = rollEncorePerkChoices(almostAllOwned, 3, () => 0);
    expect(oneLeft.map((p) => p.id)).toEqual(allIds.slice(oneRemainingStart));

    // When all perks are owned, rollEncorePerkChoices returns empty []
    const allOwned = new Set<EncorePerkId>(allIds);
    expect(rollEncorePerkChoices(allOwned, 3, () => 0)).toEqual([]);

    // SpawnWaveSystem does not trigger onOfferEncorePerk on an even wave once all perks are owned
    const scene = new Scene();
    const state = new MatchState();
    for (const id of allIds) {
      state.ownedPerks.add(id);
    }
    state.wave = 2;
    const onOfferEncorePerk = vi.fn();
    const spawner = new SpawnWaveSystem(scene.world, scene, state, { onOfferEncorePerk });
    spawner.onUpdate(16);
    expect(onOfferEncorePerk).not.toHaveBeenCalled();

    // ArenaHud shows compact top-left perk icons strictly for owned perks (and caches icon graphics)
    const hudScene = new Scene();
    const hud = new ArenaHud(hudScene);
    const hudState = new MatchState();
    const weapon = new WeaponComponent();

    hud.sync(100, 100, weapon, hudState);
    const getVisibleOwnedPerkIcons = (): Actor[] =>
      hudScene.actors.filter((a) => a.name.startsWith("owned-perk-icon-") && a.graphics.isVisible);

    expect(getVisibleOwnedPerkIcons().length).toBe(0);

    hudState.ownedPerks.add("cluster_grenades");
    hudState.ownedPerks.add("ricochet_rounds");
    hud.sync(100, 100, weapon, hudState);

    const visibleAfterPerks = getVisibleOwnedPerkIcons();
    expect(visibleAfterPerks.length).toBe(2);
    expect(visibleAfterPerks[0]?.graphics.current).toBe(getPerkIconGraphic("cluster_grenades", 28));
    expect(visibleAfterPerks[1]?.graphics.current).toBe(getPerkIconGraphic("ricochet_rounds", 28));
    // All perks have cached distinct icon graphics
    const cachedIcons = new Set(allIds.map((id) => getPerkIconGraphic(id, 28)));
    expect(cachedIcons.size).toBe(allIds.length);
  });

  it("tracks combo tier-up pop announcements and updates the prominent multiplier HUD badge", () => {
    expect(getComboTierInfo(1).rank).toBe("STREAK");
    expect(getComboTierInfo(2).rank).toBe("AMPED");
    expect(getComboTierInfo(4).rank).toBe("SHREDDING");
    expect(getComboTierInfo(6).rank).toBe("FACE MELTER");
    expect(getComboTierInfo(8).rank).toBe("METAL GOD");

    const state = new MatchState();
    // Kills 1 & 2 stay at 1x
    expect(state.registerKill(100).tierUpMultiplier).toBeNull();
    expect(state.registerKill(100).tierUpMultiplier).toBeNull();
    expect(state.consumeTierUpMultiplier()).toBeNull();
    // Kill 3 crosses into 2x tier and sets pop timer + pending announcement
    expect(state.registerKill(100).tierUpMultiplier).toBe(2);
    expect(state.consumeTierUpMultiplier()).toBe(2);
    expect(state.consumeTierUpMultiplier()).toBeNull();
    expect(state.comboPopTimerSec).toBeGreaterThan(0.2);

    const hudScene = new Scene();
    const hud = new ArenaHud(hudScene);
    const weapon = new WeaponComponent();
    const badge = hudScene.actors.find((a) => a.name === "combo-multiplier-badge");
    expect(badge).toBeDefined();

    // Visible and scaled up during pop animation at 2x
    hud.sync(100, 100, weapon, state);
    expect(badge?.graphics.isVisible).toBe(true);
    expect(badge?.scale.x).toBeGreaterThan(1.05);

    // Decays smoothly back to 1.0 scale, then hides when combo resets
    state.tickCombo(0.5);
    expect(state.comboPopTimerSec).toBe(0);
    hud.sync(100, 100, weapon, state);
    expect(badge?.scale.x).toBe(1);

    state.resetCombo();
    hud.sync(100, 100, weapon, state);
    expect(badge?.graphics.isVisible).toBe(false);
  });

  it("triggers Game Over cleanly when a grenade-killed Pyro chain blast kills the player", () => {
    const scene = new Scene();
    const state = new MatchState();
    const audio = new MetalAudioEngine(() => null);
    const grenades = new GrenadeSystem(scene.world, scene, state, audio);

    const player = createPlayerEntity();
    player.pos = vec(430, 400);
    player.get(HealthComponent).hp = 10;
    scene.add(player);

    const pyro = createEnemyEntity("pyro", 400, 400);
    scene.add(pyro);

    const grenade = createGrenadeEntity(400, 400, 0);
    grenade.get(GrenadeComponent).remainingFuseSec = 0.005;
    scene.add(grenade);

    grenades.onUpdate(16);

    expect(pyro.isKilled).toBe(true);
    expect(player.get(HealthComponent).isDead).toBe(true);
    expect(state.isGameOver).toBe(true);
  });

  it("applies Boss guaranteed drops and Pyro chain blasts even when killed via Amp Shockwave", () => {
    const scene = new Scene();
    const state = new MatchState();
    const audio = new MetalAudioEngine(() => null);

    const jp = createEmptyActionMap();
    jp.bumperRight = true;
    const snap: InputSnapshot = {
      held: createEmptyActionMap(),
      justPressed: jp,
      moveX: 0,
      moveY: 0,
      aimX: 1,
      aimY: 0,
      gamepadConnected: true,
    };
    const input: InputReader = {
      getSnapshot: () => snap,
      isHeld: () => false,
      justPressed: (a) => jp[a],
    };

    const control = new PlayerControlSystem(scene.world, scene, input, state, audio);
    const player = createPlayerEntity();
    player.pos = vec(400, 400);
    scene.add(player);

    const boss = createEnemyEntity("boss", 460, 400, 30);
    scene.add(boss);

    state.overdriveCharge = 1;
    control.onUpdate(16);

    expect(boss.isKilled).toBe(true);
    const pickups = scene.actors.filter((a) => !a.isKilled && a.has(PickupComponent));
    expect(pickups.some((p) => p.get(PickupComponent).kind === "health")).toBe(true);
    expect(pickups.some((p) => p.get(PickupComponent).kind === "grenade")).toBe(true);
    expect(state.hitstopTimerSec).toBeGreaterThan(0);
  });

  it("uses cached Canvas graphics for health/weapon/grenade pickups and non-clobbering freezeActors", () => {
    for (const kind of ["health", "weapon", "grenade"] as const) {
      const pickupA = createPickupEntity(kind, 100, 100);
      const pickupB = createPickupEntity(kind, 200, 200);
      expect(pickupA.graphics.current).toBeInstanceOf(Canvas);
      expect(pickupA.graphics.current).toBe(pickupB.graphics.current);
      const canvas = pickupA.graphics.current as Canvas;
      expect(canvas.width).toBe(28);
      expect(canvas.height).toBe(28);
    }

    const grenadeCanvas = createPickupEntity("grenade", 100, 100).graphics.current as Canvas;
    grenadeCanvas.flagDirty();
    grenadeCanvas.rasterize();
    expect(grenadeCanvas.width).toBe(28);
    expect(grenadeCanvas.height).toBe(28);

    const bullet = new Actor({ vel: vec(500, 0), angularVelocity: 2 });
    const saved = freezeActors([bullet]);
    // Calling freezeActors a second time while already frozen must preserve saved velocity
    freezeActors([bullet], saved);
    expect(saved.get(bullet)?.vx).toBe(500);
    unfreezeActors(saved);
    expect(bullet.vel.x).toBe(500);
  });

  it("passes distinct Vector references to Excalibur deferred drawLine/drawCircle calls across all onPostDraw overlays", () => {
    interface QueuedLine {
      readonly start: Vector;
      readonly end: Vector;
      readonly color: Color;
      readonly width: number;
    }
    interface QueuedCircle {
      readonly pos: Vector;
      readonly radius: number;
    }

    const createDeferredCtx = (): {
      readonly ctx: ExcaliburGraphicsContext;
      readonly lines: QueuedLine[];
      readonly circles: QueuedCircle[];
    } => {
      const lines: QueuedLine[] = [];
      const circles: QueuedCircle[] = [];
      const ctx = {
        drawLine(start: Vector, end: Vector, color: Color, width = 1) {
          // Retain raw references exactly as Excalibur's WebGL draw queue does before flush()
          lines.push({ start, end, color, width });
        },
        drawCircle(pos: Vector, radius: number) {
          circles.push({ pos, radius });
        },
      } as unknown as ExcaliburGraphicsContext;
      return { ctx, lines, circles };
    };

    // 1. Stage overlay: all 32 center beat-ring segments must preserve distinct circular vertices after onPostDraw
    const state = new MatchState();
    const stageOverlay = createStageOverlayEntity(state);
    const stageDraw = createDeferredCtx();
    stageOverlay.graphics.onPostDraw?.(stageDraw.ctx, 16);
    // First 32 lines are the center ring, last 4 are the arena perimeter border
    const ringLines = stageDraw.lines.slice(0, 32);
    expect(ringLines).toHaveLength(32);
    const uniqueRingStarts = new Set(
      ringLines.map((l) => `${l.start.x.toFixed(2)},${l.start.y.toFixed(2)}`),
    );
    expect(uniqueRingStarts.size).toBe(32);
    // Ring spans both sides of arena center (640, 360)
    expect(Math.min(...ringLines.map((l) => l.start.x))).toBeLessThan(ARENA_WIDTH / 2 - 100);
    expect(Math.max(...ringLines.map((l) => l.start.x))).toBeGreaterThan(ARENA_WIDTH / 2 + 100);

    // 2. Aim overlay: sight line, reticle ring, 4 crosshair ticks, center pip, and reload bar must not alias
    const player = createPlayerEntity();
    player.pos = vec(400, 360);
    const weapon = player.get(WeaponComponent);
    weapon.aimTargetX = 760;
    weapon.aimTargetY = 300;
    weapon.consumeShot(false);
    weapon.startReload();
    weapon.reloadElapsedSec = weapon.reloadDurationSec * 0.25;

    const aimOverlay = createAimOverlayEntity(player, state);
    const aimDraw = createDeferredCtx();
    aimOverlay.graphics.onPostDraw?.(aimDraw.ctx, 16);

    // Last 3 drawLine calls when reloading: bg bar, sweet-spot bar, vertical needle
    const reloadBg = aimDraw.lines.at(-3);
    const reloadSweet = aimDraw.lines.at(-2);
    const reloadNeedle = aimDraw.lines.at(-1);
    expect(reloadBg).toBeDefined();
    expect(reloadSweet).toBeDefined();
    expect(reloadNeedle).toBeDefined();
    // Background and sweet spot must be horizontal bars (same y, spanning width), NOT collapsed onto vertical needle
    expect(reloadBg?.start.y).toBeCloseTo(reloadBg?.end.y ?? 0, 5);
    expect((reloadBg?.end.x ?? 0) - (reloadBg?.start.x ?? 0)).toBeCloseTo(58, 3);
    expect(reloadSweet?.start.y).toBeCloseTo(reloadSweet?.end.y ?? 0, 5);
    expect((reloadSweet?.end.x ?? 0) - (reloadSweet?.start.x ?? 0)).toBeGreaterThan(8);
    expect(reloadNeedle?.start.x).toBeCloseTo(reloadNeedle?.end.x ?? 0, 5);
    expect((reloadNeedle?.end.y ?? 0) - (reloadNeedle?.start.y ?? 0)).toBeCloseTo(12, 3);
    // Sweet spot stays fixed at ~52%..72% while needle is at 25%
    expect(reloadSweet?.start.x ?? 0).toBeGreaterThan((reloadNeedle?.start.x ?? 0) + 10);

    // Sight line + reticle ring + 4 ticks must span horizontally & vertically around (760, 300), not collapse onto the reload bar
    const sightAndReticle = aimDraw.lines.slice(0, -3);
    expect(sightAndReticle.length).toBeGreaterThan(30);
    expect(Math.min(...sightAndReticle.map((l) => l.start.x))).toBeLessThan(450);
    expect(Math.max(...sightAndReticle.map((l) => l.end.x))).toBeGreaterThan(765);
    expect(
      aimDraw.circles.some((c) => Math.abs(c.pos.x - 760) < 0.01 && Math.abs(c.pos.y - 300) < 0.01),
    ).toBe(true);

    // 3. Grenade warning rings: two simultaneous grenades must keep distinct dashed ring vertices
    const grenade1 = createGrenadeEntity(300, 300, 0, { explosionRadius: 120 });
    const grenade2 = createGrenadeEntity(600, 400, 0, { explosionRadius: 200 });
    grenade1.get(GrenadeComponent).remainingFuseSec = 0.2;
    grenade2.get(GrenadeComponent).remainingFuseSec = 0.2;

    const grenadeDraw = createDeferredCtx();
    grenade1.graphics.onPostDraw?.(grenadeDraw.ctx, 16);
    grenade2.graphics.onPostDraw?.(grenadeDraw.ctx, 16);
    expect(grenadeDraw.lines).toHaveLength(24);
    const g1Starts = new Set(
      grenadeDraw.lines.slice(0, 12).map((l) => `${l.start.x.toFixed(2)},${l.start.y.toFixed(2)}`),
    );
    const g2Starts = new Set(
      grenadeDraw.lines.slice(12, 24).map((l) => `${l.start.x.toFixed(2)},${l.start.y.toFixed(2)}`),
    );
    expect(g1Starts.size).toBe(12);
    expect(g2Starts.size).toBe(12);
    // Grenade 1's radius must not have been overwritten by Grenade 2's larger radius
    const g1Radius = Math.hypot(
      grenadeDraw.lines[0]?.start.x ?? 0,
      grenadeDraw.lines[0]?.start.y ?? 0,
    );
    const g2Radius = Math.hypot(
      grenadeDraw.lines[12]?.start.x ?? 0,
      grenadeDraw.lines[12]?.start.y ?? 0,
    );
    expect(g2Radius).toBeGreaterThan(g1Radius * 1.5);
  });

  it("builds sustained SMG recoil bloom under held full-auto fire and recovers when released", () => {
    const scene = new Scene();
    const state = new MatchState();
    const audio = new MetalAudioEngine();

    let holdingFire = true;
    const getSnapshot = (): InputSnapshot => {
      const held = createEmptyActionMap();
      held.triggerRight = holdingFire;
      return {
        held,
        justPressed: createEmptyActionMap(),
        moveX: 0,
        moveY: 0,
        aimX: 0,
        aimY: 0,
        gamepadConnected: false,
      };
    };
    const input: InputReader = {
      getSnapshot,
      isHeld: (action) => getSnapshot().held[action],
      justPressed: (action) => getSnapshot().justPressed[action],
    };

    const control = new PlayerControlSystem(scene.world, scene, input, state, audio);
    const player = createPlayerEntity();
    const weapon = player.get(WeaponComponent);
    weapon.unlockWeapon("smg");
    weapon.setWeapon("smg");
    weapon.aimAngle = 0;
    scene.add(player);

    // First frame fires shot 1
    control.onUpdate(16.67);
    const recoilAfterFirstShot = weapon.recoil;
    const spreadAfterFirstShot = weapon.computeShotAngle(() => 1);
    expect(recoilAfterFirstShot).toBeGreaterThan(0);

    // Hold full-auto fire for ~1 second at 60 FPS (60 frames)
    let peakRecoil = recoilAfterFirstShot;
    for (let frame = 0; frame < 60; frame += 1) {
      control.onUpdate(16.67);
      if (weapon.recoil > peakRecoil) {
        peakRecoil = weapon.recoil;
      }
    }

    // Recoil should climb all the way to full bloom and noticeably widen shot spread
    expect(peakRecoil).toBeGreaterThanOrEqual(0.95);
    expect(weapon.recoil).toBeGreaterThanOrEqual(0.8);
    expect(weapon.computeShotAngle(() => 1)).toBeGreaterThan(spreadAfterFirstShot * 2);

    // Releasing fire recovers recoil cleanly back to 0
    holdingFire = false;
    for (let frame = 0; frame < 90; frame += 1) {
      control.onUpdate(16.67);
    }
    expect(weapon.recoil).toBe(0);
  });

  it("announces wave-unlocked weapons without button hints", () => {
    const scene = new Scene();
    const state = new MatchState();
    const spawn = new SpawnWaveSystem(scene.world, scene, state);

    const player = createPlayerEntity();
    scene.add(player);

    // Advance from wave 1 (already cleared) into wave 2 to unlock SAWED-OFF
    state.wave = 1;
    spawn.onUpdate(1000);
    spawn.onUpdate(1000);

    expect(state.wave).toBe(2);
    expect(player.get(WeaponComponent).unlockedWeapons).toContain("shotgun");

    const announcementLabels = scene.actors.filter(
      (actor): actor is Label => actor instanceof Label,
    );
    const weaponBanner = announcementLabels.find((label) => label.text === "NEW WEAPON: SAWED-OFF");
    expect(weaponBanner).toBeDefined();
    expect(announcementLabels.some((label) => /\(Y \/ Q\)|\(Q \/ Y\)/i.test(label.text))).toBe(
      false,
    );

    // Weapon announcement includes the weapon icon positioned directly before the text
    const iconChild = weaponBanner?.children.find(
      (child): child is Actor => child instanceof Actor,
    );
    expect(iconChild).toBeDefined();
    expect(iconChild?.pos.x ?? 0).toBeLessThan(0);
    expect(iconChild?.graphics.current).toBe(getWeaponIconGraphic("shotgun", "normal"));

    // LifetimeSystem fades both the label and its attached weapon icon cleanly
    const lifetime = new LifetimeSystem(scene.world, state);
    lifetime.onUpdate(800);
    expect(weaponBanner?.graphics.opacity ?? 1).toBeLessThan(0.6);
    expect(iconChild?.graphics.opacity ?? 1).toBeCloseTo(weaponBanner?.graphics.opacity ?? 0, 5);
  });

  it("Steady Hands perk halves per-shot recoil and keeps sustained SMG bloom low", () => {
    const baseWeapon = new WeaponComponent();
    baseWeapon.unlockWeapon("smg");
    baseWeapon.setWeapon("smg");

    const steadyWeapon = new WeaponComponent();
    steadyWeapon.unlockWeapon("smg");
    steadyWeapon.setWeapon("smg");
    steadyWeapon.applySteadyHandsPerk();
    expect(steadyWeapon.recoilMultiplier).toBe(STEADY_HANDS_RECOIL_MULT);

    // Single shot recoil is halved
    baseWeapon.consumeShot(false);
    steadyWeapon.consumeShot(false);
    expect(steadyWeapon.recoil).toBeCloseTo(baseWeapon.recoil * STEADY_HANDS_RECOIL_MULT, 5);

    // Sustained full-auto fire builds much less bloom and spread with Steady Hands
    for (let frame = 0; frame < 60; frame += 1) {
      baseWeapon.tick(1 / 60);
      steadyWeapon.tick(1 / 60);
      if (baseWeapon.canFire()) baseWeapon.consumeShot(false);
      if (steadyWeapon.canFire()) steadyWeapon.consumeShot(false);
    }
    expect(baseWeapon.recoil).toBeGreaterThan(0.8);
    expect(steadyWeapon.recoil).toBeLessThan(baseWeapon.recoil * 0.35);
    expect(steadyWeapon.computeShotAngle(() => 1)).toBeLessThan(
      baseWeapon.computeShotAngle(() => 1) * 0.45,
    );
  });

  it("Assault Rifle fires full-auto at ~half the SMG fire rate with much lower recoil and unlocks at wave 4", () => {
    expect(WEAPON_STATS.assault_rifle.autoFire).toBe(true);
    expect(WEAPON_STATS.assault_rifle.fireCooldownSec).toBeCloseTo(
      WEAPON_STATS.smg.fireCooldownSec * 2,
      4,
    );

    const makeHeldFireInput = (): InputReader => {
      const getSnapshot = (): InputSnapshot => {
        const held = createEmptyActionMap();
        held.triggerRight = true;
        return {
          held,
          justPressed: createEmptyActionMap(),
          moveX: 0,
          moveY: 0,
          aimX: 0,
          aimY: 0,
          gamepadConnected: false,
        };
      };
      return {
        getSnapshot,
        isHeld: (action) => getSnapshot().held[action],
        justPressed: (action) => getSnapshot().justPressed[action],
      };
    };

    const audio = new MetalAudioEngine();
    const rifleSfxSpy = vi.spyOn(audio, "playAssaultRifleShot");

    // Simulate 1.2s of held full-auto fire on both SMG and Assault Rifle
    const smgScene = new Scene();
    const smgControl = new PlayerControlSystem(
      smgScene.world,
      smgScene,
      makeHeldFireInput(),
      new MatchState(),
      audio,
    );
    const smgPlayer = createPlayerEntity();
    const smgWeapon = smgPlayer.get(WeaponComponent);
    smgWeapon.unlockWeapon("smg");
    smgWeapon.setWeapon("smg");
    smgWeapon.aimAngle = 0;
    smgScene.add(smgPlayer);

    const rifleScene = new Scene();
    const rifleControl = new PlayerControlSystem(
      rifleScene.world,
      rifleScene,
      makeHeldFireInput(),
      new MatchState(),
      audio,
    );
    const riflePlayer = createPlayerEntity();
    const rifleWeapon = riflePlayer.get(WeaponComponent);
    rifleWeapon.unlockWeapon("assault_rifle");
    rifleWeapon.setWeapon("assault_rifle");
    rifleWeapon.aimAngle = 0;
    rifleScene.add(riflePlayer);

    let smgPeakRecoil = 0;
    let riflePeakRecoil = 0;
    for (let frame = 0; frame < 72; frame += 1) {
      smgControl.onUpdate(16.67);
      rifleControl.onUpdate(16.67);
      smgPeakRecoil = Math.max(smgPeakRecoil, smgWeapon.recoil);
      riflePeakRecoil = Math.max(riflePeakRecoil, rifleWeapon.recoil);
    }

    const smgShotsFired = smgWeapon.maxAmmo - smgWeapon.currentAmmo;
    const rifleShotsFired = rifleWeapon.maxAmmo - rifleWeapon.currentAmmo;
    expect(rifleSfxSpy).toHaveBeenCalledTimes(rifleShotsFired);
    expect(rifleShotsFired).toBeGreaterThanOrEqual(5);
    expect(rifleShotsFired).toBeLessThanOrEqual(Math.ceil(smgShotsFired * 0.65));
    expect(riflePeakRecoil).toBeLessThan(smgPeakRecoil * 0.35);
    expect(rifleWeapon.computeShotAngle(() => 1)).toBeLessThan(
      smgWeapon.computeShotAngle(() => 1) * 0.25,
    );

    // Wave 4 unlocks Assault Rifle via SpawnWaveSystem
    const waveScene = new Scene();
    const waveState = new MatchState();
    const spawn = new SpawnWaveSystem(waveScene.world, waveScene, waveState);
    const player = createPlayerEntity();
    waveScene.add(player);
    waveState.wave = 3;
    spawn.onUpdate(1000);
    spawn.onUpdate(1000);
    expect(waveState.wave).toBe(4);
    expect(player.get(WeaponComponent).unlockedWeapons).toContain("assault_rifle");
  });

  it("renders P1 weapon icon, stacked magazine, numeric ammo count, and grenade icons in the bottom-left while keeping power-ups top-left", () => {
    const hudScene = new Scene();
    const hud = new ArenaHud(hudScene);
    const state = new MatchState();
    const weapon = new WeaponComponent();

    state.ownedPerks.add("steady_hands");
    hud.sync(100, 100, weapon, state);

    const perkIcon = hudScene.actors.find((a) => a.name === "owned-perk-icon-0");
    const weaponIcon = hudScene.actors.find((a) => a.name === "hud-weapon-icon");
    const magazine = hudScene.actors.find((a) => a.name === "hud-ammo-magazine");
    const ammoCount = hudScene.actors.find((a) => a.name === "hud-ammo-count") as Label | undefined;
    const ammoStatus = hudScene.actors.find((a) => a.name === "hud-ammo-status") as
      Label | undefined;
    const grenade0 = hudScene.actors.find((a) => a.name === "hud-grenade-slot-0");
    const grenade2 = hudScene.actors.find((a) => a.name === "hud-grenade-slot-2");

    expect(perkIcon).toBeDefined();
    expect(weaponIcon).toBeDefined();
    expect(magazine).toBeDefined();
    expect(ammoCount).toBeDefined();
    expect(ammoStatus).toBeDefined();
    expect(grenade0).toBeDefined();
    expect(grenade2).toBeDefined();

    // Top-left HP display is bar-only (no numeric "HP ..." text label)
    const hpLabels = hudScene.actors.filter(
      (a): a is Label => a instanceof Label && a.text.startsWith("HP "),
    );
    expect(hpLabels).toHaveLength(0);

    // P1 power-ups stay top-left; P1 loadout icons & ammo stay bottom-left inside the arena border in both 1P and 2P
    expect(perkIcon?.pos.x ?? 9999).toBeLessThan(ARENA_WIDTH / 2);
    expect(perkIcon?.pos.y ?? 9999).toBeLessThan(ARENA_HEIGHT / 2);
    expect(weaponIcon?.pos.x ?? 9999).toBeLessThan(ARENA_WIDTH / 2);
    expect((weaponIcon?.pos.x ?? 0) - (weaponIcon?.width ?? 0) / 2).toBeGreaterThan(ARENA_MARGIN);
    expect(weaponIcon?.pos.y ?? 0).toBeGreaterThan(ARENA_HEIGHT / 2);
    expect(magazine?.pos.x ?? 0).toBeGreaterThan(weaponIcon?.pos.x ?? 9999);
    expect(ammoCount?.pos.x ?? 0).toBeGreaterThan(magazine?.pos.x ?? 9999);
    expect(grenade0?.pos.x ?? 9999).toBeLessThan(ARENA_WIDTH / 2);
    expect((grenade0?.pos.x ?? 0) - (grenade0?.width ?? 0) / 2).toBeGreaterThan(ARENA_MARGIN);
    expect(grenade0?.pos.y ?? 0).toBeGreaterThan(ARENA_HEIGHT / 2);

    // Sync reflects weapon switch, firing, amped rounds, reload/jam states, and grenade consumption
    expect(ammoCount?.text).toBe("12/12");
    expect(ammoStatus?.text).toBe("");
    expect(grenade2?.graphics.current).toBe(getGrenadeHudIconGraphic(true));

    weapon.unlockWeapon("assault_rifle");
    weapon.setWeapon("assault_rifle");
    weapon.consumeShot(false);
    weapon.consumeGrenade();
    hud.sync(100, 100, weapon, state);

    expect(weaponIcon?.graphics.current).toBe(getWeaponIconGraphic("assault_rifle", "normal"));
    expect(ammoCount?.text).toBe("19/20");
    expect(grenade0?.graphics.current).toBe(getGrenadeHudIconGraphic(true));
    expect(grenade2?.graphics.current).toBe(getGrenadeHudIconGraphic(false));

    weapon.ampedRoundsRemaining = 5;
    hud.sync(100, 100, weapon, state);
    expect(weaponIcon?.graphics.current).toBe(getWeaponIconGraphic("assault_rifle", "amped"));
    expect(ammoStatus?.text).toBe("AMPED!");

    weapon.ampedRoundsRemaining = 0;
    weapon.startReload();
    hud.sync(100, 100, weapon, state);
    expect(weaponIcon?.graphics.current).toBe(getWeaponIconGraphic("assault_rifle", "reloading"));
    expect(ammoStatus?.text).toBe("RELOAD");

    weapon.attemptActiveReload();
    hud.sync(100, 100, weapon, state);
    expect(weaponIcon?.graphics.current).toBe(getWeaponIconGraphic("assault_rifle", "jammed"));
    expect(ammoStatus?.text).toBe("JAMMED");

    // Amp Blast ready pulses the amp bar & outer glow halo with no ready text hint
    const ampGlow = hudScene.actors.find((actor) => actor.name === "hud-amp-glow");
    const ampBg = hudScene.actors.find((actor) => actor.name === "hud-amp-bg");
    expect(ampGlow?.graphics.isVisible).toBe(false);

    state.overdriveCharge = 1;
    hud.sync(100, 100, weapon, state, 0);
    expect(ampGlow?.graphics.isVisible).toBe(true);
    const peakOpacity = ampGlow?.graphics.opacity ?? 0;
    const peakScaleY = ampBg?.scale.y ?? 1;
    expect(peakOpacity).toBeGreaterThan(0.8);
    expect(peakScaleY).toBeGreaterThan(1.1);
    expect(
      hudScene.actors.some(
        (actor): actor is Label => actor instanceof Label && actor.text.includes("AMP BLAST READY"),
      ),
    ).toBe(false);

    // Advancing time pulses the glow opacity & bar scale down and back up
    hud.sync(100, 100, weapon, state, 0.21);
    expect(ampGlow?.graphics.opacity ?? 1).toBeLessThan(peakOpacity);
    expect(ampBg?.scale.y ?? 2).toBeLessThan(peakScaleY);

    // Spending the Amp Blast stops pulsing and hides the glow halo
    state.consumeAmpBlast();
    hud.sync(100, 100, weapon, state, 0.016);
    expect(ampGlow?.graphics.isVisible).toBe(false);
    expect(ampBg?.scale.y).toBe(1);

    // Pause screen displays Xbox-controller icon cards without bottom hint text
    state.isPaused = true;
    hud.sync(100, 100, weapon, state, 0.016);
    for (const name of ["pause-controls-card", "pause-tips-card"]) {
      const card = hudScene.actors.find((actor) => actor.name === name);
      expect(card?.graphics.isVisible).toBe(true);
      const gfx = card?.graphics.current;
      expect(gfx).toBeInstanceOf(Canvas);
      if (gfx instanceof Canvas) {
        gfx.flagDirty();
        gfx.rasterize();
      }
    }
    expect(hudScene.actors.find((actor) => actor.name === "pause-hint-bar")).toBeUndefined();
  });

  it("wraps top-left owned perk icons onto a new row every 8 perks", () => {
    const hudScene = new Scene();
    const hud = new ArenaHud(hudScene);
    const state = new MatchState();
    const weapon = new WeaponComponent();

    for (const perk of ENCORE_PERKS) {
      state.ownedPerks.add(perk.id);
    }
    hud.sync(100, 100, weapon, state);

    const icons = ENCORE_PERKS.map((_, i) =>
      hudScene.actors.find((actor) => actor.name === `owned-perk-icon-${String(i)}`),
    );
    expect(icons.length).toBeGreaterThanOrEqual(11);

    const row0Y = icons[0]?.pos.y ?? 0;
    const col0X = icons[0]?.pos.x ?? 0;

    // First 8 perks (0..7) stay on row 0 in ascending X
    for (let i = 0; i < 8; i += 1) {
      expect(icons[i]?.graphics.isVisible).toBe(true);
      expect(icons[i]?.pos.y).toBe(row0Y);
      if (i > 0) {
        expect(icons[i]?.pos.x ?? 0).toBeGreaterThan(icons[i - 1]?.pos.x ?? 0);
      }
    }

    // 9th perk (index 8) wraps cleanly onto row 1 directly underneath index 0
    expect(icons[8]?.pos.x).toBe(col0X);
    expect(icons[8]?.pos.y ?? 0).toBeGreaterThan(row0Y);
    expect(icons[9]?.pos.y).toBe(icons[8]?.pos.y);
    expect(icons[10]?.pos.y).toBe(icons[8]?.pos.y);
  });

  it("Quick Hands perk halves reload time, auto-perfects 50% of reloads, and cleanly reverts when removed", () => {
    const weapon = new WeaponComponent();
    weapon.consumeShot(false);
    weapon.setQuickHandsPerk(true);
    expect(weapon.startReload()).toBe(true);
    expect(weapon.reloadDurationSec).toBeCloseTo(
      WEAPON_STATS.pistol.reloadDurationSec * QUICK_HANDS_RELOAD_MULT,
      5,
    );

    // Completing reload with rng < 0.5 triggers automatic Perfect Reload (amped mag)
    const perfectTick = weapon.tick(weapon.reloadDurationSec + 0.01, () => 0.25);
    expect(perfectTick).toBe("perfect");
    expect(weapon.isAmped).toBe(true);
    expect(weapon.currentAmmo).toBe(weapon.maxAmmo);

    // Completing reload with rng >= 0.5 performs a standard reload
    weapon.ampedRoundsRemaining = 0;
    weapon.consumeShot(false);
    weapon.startReload();
    const normalTick = weapon.tick(weapon.reloadDurationSec + 0.01, () => 0.75);
    expect(normalTick).toBe("complete");
    expect(weapon.isAmped).toBe(false);

    // Mistimed active reload saves as Perfect when rng < 0.5, jams when rng >= 0.5 (without double-rolling)
    weapon.consumeShot(false);
    weapon.startReload();
    weapon.tick(0.02);
    expect(weapon.attemptActiveReload(() => 0.2)).toBe("perfect");
    expect(weapon.isAmped).toBe(true);

    weapon.ampedRoundsRemaining = 0;
    weapon.consumeShot(false);
    weapon.startReload();
    weapon.tick(0.02);
    expect(weapon.attemptActiveReload(() => 0.8)).toBe("jam");
    expect(weapon.reloadJammed).toBe(true);
    // Jammed reload finishing does NOT get a second auto-perfect roll even if rng < 0.5
    expect(weapon.tick(weapon.reloadDurationSec + 1, () => 0.1)).toBe("complete");
    expect(weapon.isAmped).toBe(false);

    // Reverting Quick Hands restores full base reload duration and disables auto-perfect
    weapon.setQuickHandsPerk(false);
    weapon.consumeShot(false);
    weapon.startReload();
    expect(weapon.reloadDurationSec).toBeCloseTo(WEAPON_STATS.pistol.reloadDurationSec, 5);
    expect(weapon.tick(weapon.reloadDurationSec + 0.01, () => 0.01)).toBe("complete");
    expect(weapon.isAmped).toBe(false);
  });

  it("attaches a weapon icon next to the floating call-out when cycling weapons", () => {
    const scene = new Scene();
    const state = new MatchState();
    const audio = new MetalAudioEngine(() => null);
    const getSnapshot = (): InputSnapshot => {
      const justPressed = createEmptyActionMap();
      justPressed.actionTertiary = true;
      return {
        held: createEmptyActionMap(),
        justPressed,
        moveX: 0,
        moveY: 0,
        aimX: 0,
        aimY: 0,
        gamepadConnected: false,
      };
    };
    const input: InputReader = {
      getSnapshot,
      isHeld: (action) => getSnapshot().held[action],
      justPressed: (action) => getSnapshot().justPressed[action],
    };

    const player = createPlayerEntity();
    const weapon = player.get(WeaponComponent);
    weapon.unlockWeapon("shotgun");
    scene.add(player);

    const playerSystem = new PlayerControlSystem(scene.world, scene, input, state, audio);
    scene.world.add(playerSystem);
    playerSystem.onUpdate(16);

    expect(weapon.weaponId).toBe("shotgun");
    const callout = scene.actors.find(
      (a): a is Label => a instanceof Label && a.text === WEAPON_STATS.shotgun.name,
    );
    expect(callout).toBeDefined();
    const iconChild = callout?.children.find(
      (child) => child.name === "weapon-announcement-icon-shotgun",
    );
    expect(iconChild).toBeDefined();
  });

  it("rewards on-beat shots with Beat Streaks, Amp charge, gold sparks, milestone callout, and Railgun/Shotgun combat feel", () => {
    const scene = new Scene();
    const state = new MatchState();
    const audio = new MetalAudioEngine(() => null);
    vi.spyOn(audio, "isOnBeat").mockReturnValue(true);
    const beatHitSpy = vi.spyOn(audio, "playBeatHit");

    let triggerFire = true;
    const getSnapshot = (): InputSnapshot => {
      const justPressed = createEmptyActionMap();
      justPressed.triggerRight = triggerFire;
      return {
        held: createEmptyActionMap(),
        justPressed,
        moveX: 0,
        moveY: 0,
        aimX: 0,
        aimY: 0,
        gamepadConnected: false,
      };
    };
    const input: InputReader = {
      getSnapshot,
      isHeld: (a) => getSnapshot().held[a],
      justPressed: (a) => getSnapshot().justPressed[a],
    };

    const player = createPlayerEntity();
    player.pos = vec(640, 360);
    const weapon = player.get(WeaponComponent);
    weapon.aimAngle = 0;
    weapon.unlockWeapon("shotgun");
    weapon.unlockWeapon("railgun");
    scene.add(player);
    // Pillar directly in front of player to verify Railgun beam clipping
    scene.add(createAmpPillarEntity(840, 360));

    const control = new PlayerControlSystem(scene.world, scene, input, state, audio);
    scene.world.add(control);

    // Fire 4 on-beat pistol shots to reach BEAT x4 milestone
    for (let i = 0; i < BEAT_STREAK_MILESTONE; i += 1) {
      weapon.fireCooldownSec = 0;
      control.onUpdate(16);
    }
    expect(state.beatStreak).toBe(BEAT_STREAK_MILESTONE);
    expect(state.overdriveCharge).toBeGreaterThan(0.14);
    expect(beatHitSpy).toHaveBeenCalledTimes(BEAT_STREAK_MILESTONE);
    expect(
      scene.actors.some(
        (a) => a instanceof Label && a.text === `BEAT x${String(BEAT_STREAK_MILESTONE)}!`,
      ),
    ).toBe(true);

    // Sawed-Off Shotgun applies noticeable backward recoil kickback & wide muzzle flash
    weapon.setWeapon("shotgun");
    weapon.fireCooldownSec = 0;
    control.onUpdate(16);
    // Next frame movement velocity reflects negative X kickback (aiming +X)
    triggerFire = false;
    control.onUpdate(16);
    expect(player.vel.x).toBeLessThan(-80);
    expect(player.graphics.current).toBe(player.graphics.getGraphic("shotgun"));

    // Railgun spawns a glowing laser beam trail VFX clipped against the Amp Pillar
    weapon.setWeapon("railgun");
    weapon.fireCooldownSec = 0;
    triggerFire = true;
    control.onUpdate(16);
    const beamActor = scene.actors.find(
      (a) => !a.isKilled && a.has(VfxComponent) && a.get(VfxComponent).kind === "beam",
    );
    expect(beamActor).toBeDefined();
    expect(player.graphics.current).toBe(player.graphics.getGraphic("railgun"));

    // Verify beam onPostDraw emits outer + core drawLine calls cleanly
    const drawLine = vi.fn();
    const beamCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      opacity: 1,
      drawLine,
    } as unknown as ExcaliburGraphicsContext;
    beamActor?.graphics.onPostDraw?.(beamCtx, 16);
    expect(drawLine).toHaveBeenCalledTimes(2);

    // Standalone beam factory + LifetimeSystem keep beam scale fixed while aging out
    const lifetime = new LifetimeSystem(scene.world, state);
    const shortBeam = createBeamTrailEntity(100, 100, 300, 100, "#22d3ee", 6, 0.05);
    scene.add(shortBeam);
    lifetime.onUpdate(30);
    expect(shortBeam.scale.x).toBe(1);
    lifetime.onUpdate(30);
    expect(shortBeam.isKilled).toBe(true);
  });

  it("supports directional D-Pad quick weapon switching and syncs player silhouette", () => {
    const scene = new Scene();
    const state = new MatchState();
    const audio = new MetalAudioEngine(() => null);
    let activePress: Partial<ReturnType<typeof createEmptyActionMap>> = {};
    const getSnapshot = (): InputSnapshot => ({
      held: createEmptyActionMap(),
      justPressed: { ...createEmptyActionMap(), ...activePress },
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected: true,
    });
    const input: InputReader = {
      getSnapshot,
      isHeld: () => false,
      justPressed: (a) => getSnapshot().justPressed[a],
    };

    const player = createPlayerEntity();
    const weapon = player.get(WeaponComponent);
    weapon.unlockWeapon("shotgun");
    weapon.unlockWeapon("smg");
    weapon.unlockWeapon("assault_rifle");
    weapon.unlockWeapon("railgun");
    scene.add(player);

    const control = new PlayerControlSystem(scene.world, scene, input, state, audio);

    // D-Pad Up jumps straight to Heavy (Railgun)
    activePress = { dpadUp: true };
    control.onUpdate(16);
    expect(weapon.weaponId).toBe("railgun");
    expect(player.graphics.current).toBe(player.graphics.getGraphic("railgun"));

    // D-Pad Down jumps straight to Close-Quarters (Shotgun)
    activePress = { dpadDown: true };
    control.onUpdate(16);
    expect(weapon.weaponId).toBe("shotgun");
    expect(player.graphics.current).toBe(player.graphics.getGraphic("shotgun"));

    // D-Pad Left cycles backward (Pistol), D-Pad Right cycles forward (Shotgun)
    activePress = { dpadLeft: true };
    control.onUpdate(16);
    expect(weapon.weaponId).toBe("pistol");

    activePress = { dpadRight: true };
    control.onUpdate(16);
    expect(weapon.weaponId).toBe("shotgun");
  });

  it("overcharges Amp Pillars into chain-lightning arcs and flashes Shielded Roadie on frontal blocks", () => {
    const scene = new Scene();
    const state = new MatchState();
    const audio = new MetalAudioEngine(() => null);
    const ampArcSpy = vi.spyOn(audio, "playAmpArc");
    const combat = new CombatSystem(scene.world, scene, state, audio);

    const pillar = createAmpPillarEntity(400, 360);
    const pillarComp = pillar.get(ArenaPropComponent);
    const enemy1 = createEnemyEntity("rusher", 520, 360, 100);
    const enemy2 = createEnemyEntity("shooter", 400, 230, 100);
    const farEnemy = createEnemyEntity("rusher", 950, 360, 100);
    const ampedBullet = createBulletEntity({
      x: 380,
      y: 360,
      angle: 0,
      speed: 800,
      damage: 30,
      faction: "player",
      amped: true,
    });
    scene.add(pillar);
    scene.add(enemy1);
    scene.add(enemy2);
    scene.add(farEnemy);
    scene.add(ampedBullet);

    combat.onUpdate(16);
    expect(ampArcSpy).toHaveBeenCalledOnce();
    expect(pillarComp.overchargeCooldownSec).toBeCloseTo(AMP_PILLAR_ARC_COOLDOWN_SEC, 2);
    expect(pillar.graphics.current).toBe(pillar.graphics.getGraphic("overcharged"));
    expect(enemy1.get(HealthComponent).hp).toBe(100 - AMP_PILLAR_ARC_DAMAGE);
    expect(enemy2.get(HealthComponent).hp).toBe(100 - AMP_PILLAR_ARC_DAMAGE);
    expect(farEnemy.get(HealthComponent).hp).toBe(100);
    expect(
      scene.actors.filter((a) => a.has(VfxComponent) && a.get(VfxComponent).kind === "beam").length,
    ).toBe(2);

    // Glow returns to default once timer expires
    combat.onUpdate(700);
    expect(pillar.graphics.current).toBe(pillar.graphics.getGraphic("default"));

    // Shielded Roadie flashes electric cyan when blocking frontal non-amped shot
    const shielded = createEnemyEntity("shielded", 640, 360);
    shielded.rotation = Math.PI; // facing left
    const blockedBullet = createBulletEntity({
      x: 625,
      y: 360,
      angle: 0,
      speed: 800,
      damage: 25,
      faction: "player",
    });
    scene.add(shielded);
    scene.add(blockedBullet);
    combat.onUpdate(16);
    expect(blockedBullet.isKilled).toBe(true);
    expect(shielded.get(EnemyComponent).shieldFlashTimerSec).toBeGreaterThan(0);
    expect(shielded.graphics.current).toBe(shielded.graphics.getGraphic("shield_flash"));
  });

  it("drives Boss Phase 2 Overload (Amp Golem) and Wave 10 Pyro Stage Rig Meltdown + Mortar Hazards", () => {
    const scene = new Scene();
    const state = new MatchState();
    const audio = new MetalAudioEngine(() => null);
    const flameVentSpy = vi.spyOn(audio, "playFlameVent");
    const ai = new EnemyAiSystem(scene.world, scene, state);
    const combat = new CombatSystem(scene.world, scene, state, audio);

    const player = createPlayerEntity();
    player.pos = vec(640, 480);
    scene.add(player);

    // 1. Amp Golem enters OVERLOAD PHASE at <= 50% HP
    const ampGolem = createEnemyEntity("boss", 640, 180, 750);
    ampGolem.get(HealthComponent).hp = 360;
    scene.add(ampGolem);

    ai.onUpdate(16);
    expect(ampGolem.get(EnemyComponent).bossEnraged).toBe(true);
    expect(ampGolem.graphics.current).toBe(ampGolem.graphics.getGraphic("default"));
    ai.onUpdate(16);
    expect(ampGolem.graphics.current).toBe(ampGolem.graphics.getGraphic("enraged"));
    expect(state.bossEnraged).toBe(true);
    expect(scene.actors.some((a) => a instanceof Label && a.text === "OVERLOAD PHASE!")).toBe(true);
    ampGolem.kill();

    // 2. Pyro Stage Rig (Wave 10 boss) enters MELTDOWN PHASE & launches telegraphed mortars
    const pyroRig = createEnemyEntity("pyro_rig", 640, 180, 820);
    pyroRig.get(HealthComponent).hp = 400;
    pyroRig.get(EnemyComponent).mortarCooldownSec = 0.01;
    scene.add(pyroRig);

    ai.onUpdate(50);
    combat.onUpdate(16);
    expect(pyroRig.get(EnemyComponent).bossEnraged).toBe(true);
    expect(state.bossName).toBe("THE PYRO STAGE RIG");
    expect(scene.actors.some((a) => a instanceof Label && a.text === "MELTDOWN PHASE!")).toBe(true);
    const mortars = scene.actors.filter(
      (a) =>
        !a.isKilled && a.has(StageHazardComponent) && a.get(StageHazardComponent).kind === "mortar",
    );
    expect(mortars.length).toBeGreaterThanOrEqual(2);

    // 3. Stage Hazard telegraph -> active eruption damages enemies & player then cleans up
    const vent = createStageHazardEntity("flame_vent", 300, 300, {
      telegraphSec: 0.1,
      activeSec: 0.1,
      enemyDamage: 40,
      playerDamage: 15,
    });
    const nearbyEnemy = createEnemyEntity("rusher", 310, 300, 80);
    player.pos = vec(310, 300);
    scene.add(vent);
    scene.add(nearbyEnemy);

    combat.onUpdate(120);
    expect(flameVentSpy).toHaveBeenCalled();
    expect(vent.get(StageHazardComponent).phase).toBe("active");
    expect(nearbyEnemy.get(HealthComponent).hp).toBe(40);
    expect(player.get(HealthComponent).hp).toBe(85);
    expect(state.damageFlashTimerSec).toBeGreaterThan(0);

    combat.onUpdate(120);
    expect(vent.isKilled).toBe(true);
  });

  it("magnetically pulls usable pickups toward the player and blinks pickups before despawn", () => {
    const scene = new Scene();
    const state = new MatchState();
    const audio = new MetalAudioEngine(() => null);
    const pickupSystem = new PickupSystem(scene.world, state, audio, scene);

    const player = createPlayerEntity();
    player.pos = vec(500, 360);
    player.get(HealthComponent).hp = 60;
    scene.add(player);

    const medkit = createPickupEntity("health", 500 + PICKUP_MAGNET_RADIUS - 20, 360);
    const startX = medkit.pos.x;
    scene.add(medkit);

    pickupSystem.onUpdate(100);
    expect(medkit.pos.x).toBeLessThan(startX - 15);
    expect(medkit.graphics.opacity).toBe(1);

    // Near expiration (< 2.5s) pickup blinks opacity
    medkit.get(PickupComponent).remainingLifetimeSec = PICKUP_BLINK_THRESHOLD_SEC - 0.3;
    const seenOpacities = new Set<number>();
    for (let i = 0; i < 6; i += 1) {
      pickupSystem.onUpdate(40);
      if (!medkit.isKilled) {
        seenOpacities.add(medkit.graphics.opacity);
      }
    }
    expect(seenOpacities.size).toBeGreaterThanOrEqual(2);
  });

  it("activates Encore Wave Mutators on Wave 6+, spawns Wave 4+ flame vents, and renders Game Over stats + NEW BEST!", () => {
    expect(pickWaveMutator(4)).toBeNull();
    expect(pickWaveMutator(5)).toBeNull();
    expect(pickWaveMutator(6)?.id).toBe("mosh_pit");
    expect(pickWaveMutator(8)?.id).toBe("pyro_show");
    expect(pickWaveMutator(10)).toBeNull(); // Boss wave
    expect(pickWaveMutator(12)?.id).toBe("double_time");

    // Wave 10 roster leads with Pyro Stage Rig boss
    expect(buildWaveRoster(10)[0]).toBe("pyro_rig");
    expect(buildWaveRoster(5)[0]).toBe("boss");
    expect(buildWaveRoster(6, "mosh_pit").every((a) => a === "rusher" || a === "brute")).toBe(true);

    // Mutator score multiplier boosts score & sets isNewBestScore on record break
    const state = new MatchState();
    state.activeMutator = pickWaveMutator(12); // double_time = 1.5x
    const gained = state.addScore(100, false);
    expect(gained).toBe(150);
    expect(state.isNewBestScore).toBe(true);

    // Wave 4+ SpawnWaveSystem spawns beat-synced flame vents & sets mutator on wave 6
    const scene = new Scene();
    const spawn = new SpawnWaveSystem(scene.world, scene, state);
    scene.add(createPlayerEntity());
    spawn.jumpToWave(6);
    expect(state.activeMutator?.id).toBe("mosh_pit");
    // Advance enough for flame vent timer to trigger
    spawn.onUpdate(4500);
    const vents = scene.actors.filter(
      (a) =>
        !a.isKilled &&
        a.has(StageHazardComponent) &&
        a.get(StageHazardComponent).kind === "flame_vent",
    );
    expect(vents.length).toBeGreaterThanOrEqual(2);

    // HUD displays mutator badge, Pyro Rig boss name, Game Over stats, and NEW BEST! badge
    const hud = new ArenaHud(scene);
    const weapon = new WeaponComponent();
    state.totalKills = 42;
    state.bestCombo = 12;
    state.perfectReloads = 7;
    state.bossHp = 500;
    state.bossMaxHp = 820;
    state.bossName = "THE PYRO STAGE RIG";
    state.bossEnraged = true;
    hud.sync(80, 100, weapon, state, 0.016);

    const mutatorLabel = scene.actors.find(
      (a): a is Label => a instanceof Label && a.name === "hud-mutator-badge",
    );
    expect(mutatorLabel?.graphics.isVisible).toBe(true);
    expect(mutatorLabel?.text).toBe("MOSH PIT");

    state.isGameOver = true;
    hud.sync(0, 100, weapon, state, 0.016);
    const titleLabel = scene.actors.find(
      (a): a is Label => a instanceof Label && a.name === "gameover-title",
    );
    const cardActor = scene.actors.find((a) => a.name === "gameover-card");
    const waveLabel = scene.actors.find(
      (a): a is Label => a instanceof Label && a.name === "gameover-wave",
    );
    const statsLabel = scene.actors.find(
      (a): a is Label => a instanceof Label && a.name === "gameover-stats",
    );
    const newBestLabel = scene.actors.find(
      (a): a is Label => a instanceof Label && a.name === "gameover-new-best",
    );
    expect(titleLabel?.graphics.isVisible).toBe(true);
    expect(titleLabel?.text).toBe("SHOW'S OVER");
    expect(cardActor?.graphics.isVisible).toBe(true);
    expect(waveLabel?.graphics.isVisible).toBe(true);
    expect(waveLabel?.text).toContain("BEST STREAK: 12");
    expect(statsLabel?.graphics.isVisible).toBe(true);
    expect(statsLabel?.text).toContain("KILLS: 42");
    expect(statsLabel?.text).toContain("PERFECT RELOADS: 7");
    expect(newBestLabel?.graphics.isVisible).toBe(true);
  });

  it("renders TelegraphOverlay (lasers, charge lanes, hazards), dynamic stage lighting, and low-HP/damage vignette", () => {
    const scene = new Scene();
    const state = new MatchState();
    state.intensity = 0.9;
    state.bossEnraged = true;
    state.damageFlashTimerSec = 0.25;

    const shooter = createEnemyEntity("shooter", 400, 300);
    shooter.get(EnemyComponent).fireTimerSec = 0.2;
    const spreader = createEnemyEntity("spreader", 500, 300);
    spreader.get(EnemyComponent).fireTimerSec = 0.15;
    const brute = createEnemyEntity("brute", 600, 400);
    brute.get(EnemyComponent).chargeState = "windup";
    brute.get(EnemyComponent).chargeAngle = 0;
    const mortar = createStageHazardEntity("mortar", 700, 350);
    const activeVent = createStageHazardEntity("flame_vent", 350, 500);
    activeVent.get(StageHazardComponent).phase = "active";

    scene.add(shooter);
    scene.add(spreader);
    scene.add(brute);
    scene.add(mortar);
    scene.add(activeVent);

    const drawLine = vi.fn();
    const drawCircle = vi.fn();
    const drawRectangle = vi.fn();
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      opacity: 1,
      drawLine,
      drawCircle,
      drawRectangle,
    } as unknown as ExcaliburGraphicsContext;

    const telegraphOverlay = createTelegraphOverlayEntity(scene.world);
    telegraphOverlay.graphics.onPostDraw?.(ctx, 16);
    expect(drawLine).toHaveBeenCalled();
    expect(drawCircle).toHaveBeenCalled();

    const stageOverlay = createStageOverlayEntity(state, () => ({
      playerPos: vec(640, 360),
      bossPos: vec(640, 140),
    }));
    stageOverlay.graphics.onPostDraw?.(ctx, 16);

    const vignette = createDamageVignetteEntity(state, () => 0.2);
    vignette.graphics.onPostDraw?.(ctx, 16);
    expect(drawRectangle).toHaveBeenCalledTimes(8);
  });

  it("recycles bullets, enemies, VFX, beams, pickups, telegraphs, hazards, and floating texts via RiffEntityPools without steady-state allocations", () => {
    const scene = new Scene();
    const pools = new RiffEntityPools(scene);
    pools.attachAndWarm();

    const afterWarm = pools.getStats();
    expect(afterWarm.allocations).toBeGreaterThan(0);
    expect(afterWarm.reuses).toBe(0);

    // Acquire & release across every pooled category — zero new allocations!
    const b1 = pools.spawnBullet({
      x: 100,
      y: 100,
      angle: 0,
      speed: 500,
      damage: 25,
      faction: "player",
    });
    expect(isLiveActor(b1)).toBe(true);
    releaseEntity(b1);
    expect(isLiveActor(b1)).toBe(false);
    expect(b1.graphics.isVisible).toBe(false);

    const b2 = pools.spawnBullet({
      x: 200,
      y: 200,
      angle: 1,
      speed: 600,
      damage: 30,
      faction: "enemy",
    });
    expect(b2).toBe(b1);

    // Recycled enemies increment their monotonic instanceId so piercing bullets never skip them
    const e1 = pools.spawnEnemy("rusher", 300, 300);
    const gen1 = e1.get(EnemyComponent).instanceId;
    releaseEntity(e1);
    const e2 = pools.spawnEnemy("rusher", 400, 400);
    expect(e2).toBe(e1);
    expect(e2.get(EnemyComponent).instanceId).toBeGreaterThan(gen1);

    const ring = pools.spawnShockwaveRing(300, 300, 80, "#fde047");
    const flash = pools.spawnMuzzleFlash(300, 300, 0);
    const ghost = pools.spawnDashGhost(300, 300, 0);
    const scorch = pools.spawnScorchMark(300, 300, 32);
    const beam = pools.spawnBeamTrail(100, 100, 400, 100, "#22d3ee");
    const text = pools.spawnFloatingText(300, 300, "+100");
    const pickup = pools.spawnPickup("grenade", 320, 320);
    const telegraph = pools.spawnTelegraph("shooter", 100, 100);
    const hazard = pools.spawnStageHazard("mortar", 500, 500);

    expect(pools.getStats().allocations).toBe(afterWarm.allocations);
    expect(pools.getStats().reuses).toBe(13);

    pools.releaseCombatEntities();
    expect(isLiveActor(b2)).toBe(false);
    expect(isLiveActor(e2)).toBe(false);
    expect(isLiveActor(pickup)).toBe(false);
    expect(isLiveActor(telegraph)).toBe(false);
    expect(isLiveActor(hazard)).toBe(false);
    // Non-combat VFX stay live until releaseAll()
    expect(isLiveActor(ring)).toBe(true);

    pools.releaseAll();
    expect(isLiveActor(ring)).toBe(false);
    expect(isLiveActor(flash)).toBe(false);
    expect(isLiveActor(ghost)).toBe(false);
    expect(isLiveActor(scorch)).toBe(false);
    expect(isLiveActor(beam)).toBe(false);
    expect(text.graphics.isVisible).toBe(false);

    pools.clear();
    expect(pools.getStats().totalPooledEntities).toBe(0);
  });

  it("scales 2P wave rosters, drives independent P1/P2 controls, nearest-alive-player targeting, downed proximity & wave-clear revives, and grouped 2P HUD", () => {
    // 1. Co-op wave roster scaling (+35%)
    const soloWave3 = buildWaveRoster(3, null, 1);
    const coopWave3 = buildWaveRoster(3, null, 2);
    expect(coopWave3.length).toBeGreaterThan(soloWave3.length);
    expect(coopWave3.length).toBe(Math.round(soloWave3.length * 1.35));

    // 2. Independent P1 + P2 control channels, enemy nearest-alive targeting, downed & proximity revive
    const scene = new Scene();
    const state = new MatchState();
    state.playerCount = 2;
    const p1Binding: InputBinding = { kind: "keyboard-mouse" };
    const p2Binding: InputBinding = { kind: "gamepad", index: 0 };
    state.playerBindings = [p1Binding, p2Binding];
    const audio = new MetalAudioEngine(() => null);

    let p1MoveX = 1;
    let p2MoveX = -1;
    const makeChannelSnap = (moveX: number, fire: boolean): InputSnapshot => ({
      held: { ...createEmptyActionMap(), triggerRight: fire },
      justPressed: { ...createEmptyActionMap(), triggerRight: fire },
      moveX,
      moveY: 0,
      aimX: moveX,
      aimY: 0,
      gamepadConnected: true,
    });
    const input: InputReader = {
      getSnapshot: () => makeChannelSnap(p1MoveX, false),
      isHeld: () => false,
      justPressed: () => false,
      getChannelSnapshot: (b) =>
        b.kind === "gamepad" ? makeChannelSnap(p2MoveX, true) : makeChannelSnap(p1MoveX, false),
    };

    const p1 = createPlayerEntity({ slot: 0, binding: p1Binding, x: 420, y: 360 });
    const p2 = createPlayerEntity({ slot: 1, binding: p2Binding, x: 860, y: 360 });
    scene.add(p1);
    scene.add(p2);

    const control = new PlayerControlSystem(scene.world, scene, input, state, audio);
    const ai = new EnemyAiSystem(scene.world, scene, state);
    const combat = new CombatSystem(scene.world, scene, state, audio, input);
    const spawn = new SpawnWaveSystem(scene.world, scene, state);

    control.onUpdate(16);
    expect(p1.vel.x).toBeGreaterThan(100);
    expect(p2.vel.x).toBeLessThan(-100);

    // Enemy near P2 targets P2; once P2 is downed, enemy switches target to P1 and Game Over does NOT fire
    const enemy = createEnemyEntity("rusher", 860, 360, 100);
    scene.add(enemy);
    p2.get(HealthComponent).hp = 10;
    combat.onUpdate(16);
    expect(p2.get(PlayerComponent).isDowned).toBe(true);
    expect(state.isGameOver).toBe(false);

    ai.onUpdate(16);
    expect(enemy.vel.x).toBeLessThan(0); // chasing P1 on the left!
    enemy.kill();

    // TelegraphOverlay draws downed revive ring cleanly
    const drawLine = vi.fn();
    const drawCircle = vi.fn();
    const fakeCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      opacity: 1,
      drawLine,
      drawCircle,
    } as unknown as ExcaliburGraphicsContext;
    const telegraphOverlay = createTelegraphOverlayEntity(scene.world);
    p2.get(PlayerComponent).reviveProgressSec = COOP_REVIVE_DURATION_SEC * 0.5;
    telegraphOverlay.graphics.onPostDraw?.(fakeCtx, 16);
    expect(drawCircle).toHaveBeenCalled();
    expect(drawLine).toHaveBeenCalled();

    // Standing P1 moves within revive radius of downed P2 for 2.0s -> revives P2 at 40% HP!
    p1MoveX = 0;
    p2MoveX = 0;
    p1.pos.setTo(840, 360);
    p2.get(PlayerComponent).reviveProgressSec = 0;
    control.onUpdate(1000);
    expect(p2.get(PlayerComponent).isDowned).toBe(true);
    expect(p2.get(PlayerComponent).reviveProgressSec).toBeCloseTo(1.0, 2);
    control.onUpdate(1100);
    expect(p2.get(PlayerComponent).isDowned).toBe(false);
    expect(p2.get(HealthComponent).hp).toBe(
      Math.round(p2.get(HealthComponent).maxHp * COOP_REVIVE_HP_RATIO),
    );

    // Down P2 again and clear Wave 1 -> wave-clear auto-revives P2 at 50% HP!
    p2.get(PlayerComponent).lifeState = "downed";
    p2.get(HealthComponent).hp = 0;
    state.wave = 1;
    spawn.onUpdate(16);
    expect(p2.get(PlayerComponent).isDowned).toBe(false);
    expect(p2.get(HealthComponent).hp).toBe(
      Math.round(p2.get(HealthComponent).maxHp * COOP_WAVE_CLEAR_REVIVE_HP_RATIO),
    );

    // 3. Grouped 2P HUD, Lobby cards, and Dual-Row Encore Perk Picker layout
    const hudScene = new Scene();
    const hud = new ArenaHud(hudScene);
    const p1Weapon = p1.get(WeaponComponent);
    const p2Weapon = p2.get(WeaponComponent);

    // Lobby cards render & become visible
    state.isLobby = true;
    hud.sync(100, 100, p1Weapon, state, 0.016, {
      p1Downed: false,
      p2: { hp: 100, maxHp: 100, weapon: p2Weapon, isDowned: false },
    });
    const lobbyP1 = hudScene.actors.find((a) => a.name === "lobby-p1-card");
    const lobbyP2 = hudScene.actors.find((a) => a.name === "lobby-p2-card");
    expect(lobbyP1?.graphics.isVisible).toBe(true);
    expect(lobbyP2?.graphics.isVisible).toBe(true);
    for (const card of [lobbyP1, lobbyP2]) {
      const gfx = card?.graphics.current;
      if (gfx instanceof Canvas) {
        gfx.flagDirty();
        gfx.rasterize();
      }
    }

    // Active 2P gameplay HUD groups P1 on the left and P2 on the right
    state.isLobby = false;
    state.ownedPerks.add("steady_hands");
    state.p2OwnedPerks.add("quick_hands");
    hud.sync(90, 100, p1Weapon, state, 0.016, {
      p1Downed: false,
      p2: { hp: 75, maxHp: 100, weapon: p2Weapon, isDowned: false },
    });
    const p1WeaponIcon = hudScene.actors.find((a) => a.name === "hud-weapon-icon");
    const p2WeaponIcon = hudScene.actors.find((a) => a.name === "hud-p2-weapon-icon");
    const p1Tag = hudScene.actors.find((a) => a.name === "hud-p1-tag");
    const p2Tag = hudScene.actors.find((a) => a.name === "hud-p2-tag");
    expect(p1Tag?.graphics.isVisible).toBe(true);
    expect(p2Tag?.graphics.isVisible).toBe(true);
    expect(p1WeaponIcon?.pos.x ?? 9999).toBeLessThan(ARENA_WIDTH / 2);
    expect((p1WeaponIcon?.pos.x ?? 0) - (p1WeaponIcon?.width ?? 0) / 2).toBeGreaterThan(
      ARENA_MARGIN,
    );
    const p1Grenade0 = hudScene.actors.find((a) => a.name === "hud-grenade-slot-0");
    expect((p1Grenade0?.pos.x ?? 0) - (p1Grenade0?.width ?? 0) / 2).toBeGreaterThan(ARENA_MARGIN);
    expect(p2WeaponIcon?.pos.x ?? 0).toBeGreaterThan(ARENA_WIDTH / 2);
    expect(p2WeaponIcon?.graphics.isVisible).toBe(true);

    // 2P Dual-Row Encore Perk Picker shows both PLAYER 1 and PLAYER 2 headers
    state.isChoosingPerk = true;
    state.perkChoices = rollEncorePerkChoices(state.ownedPerks, 3, () => 0);
    state.p2PerkChoices = rollEncorePerkChoices(state.p2OwnedPerks, 3, () => 0);
    state.perkLockedByPlayer = [true, false];
    hud.sync(90, 100, p1Weapon, state, 0.016, {
      p1Downed: false,
      p2: { hp: 75, maxHp: 100, weapon: p2Weapon, isDowned: false },
    });
    const p1Header = hudScene.actors.find(
      (a): a is Label => a instanceof Label && a.name === "perk-header-p1",
    );
    const p2Header = hudScene.actors.find(
      (a): a is Label => a instanceof Label && a.name === "perk-header-p2",
    );
    expect(p1Header?.graphics.isVisible).toBe(true);
    expect(p1Header?.text).toContain("LOCKED IN");
    expect(p2Header?.graphics.isVisible).toBe(true);
    expect(p2Header?.text).toBe("PLAYER 2");
    // No "ENCORE UPGRADE" header is displayed on the perk picker overlay
    expect(
      hudScene.actors.some(
        (a): a is Label =>
          a instanceof Label && a.graphics.isVisible && a.text.includes("ENCORE UPGRADE"),
      ),
    ).toBe(false);
  });

  it("tracks per-player Amp Blast meters independently and places HUD elements cleanly without BEST, PAUSED, or ENCORE UPGRADE verbiage", () => {
    const state = new MatchState();
    state.isLobby = false;
    state.playerBindings = [
      { kind: "gamepad", index: 0 },
      { kind: "gamepad", index: 1 },
    ];

    // Kills and beat shots credit only the acting player's Amp Blast meter
    state.registerKill(100, true, 0);
    expect(state.getOverdriveCharge(0)).toBeGreaterThan(0);
    expect(state.getOverdriveCharge(1)).toBe(0);

    state.registerBeatShot(true, 1);
    expect(state.getOverdriveCharge(1)).toBeGreaterThan(0);
    const p1AfterKill = state.getOverdriveCharge(0);

    // Filling both meters and firing P1's Amp Blast leaves P2's Amp Blast ready
    state.addOverdriveCharge(1, 0);
    state.addOverdriveCharge(1, 1);
    expect(state.isAmpBlastReadyFor(0)).toBe(true);
    expect(state.isAmpBlastReadyFor(1)).toBe(true);
    expect(p1AfterKill).toBeGreaterThan(0);

    expect(state.consumeAmpBlast(0)).toBe(true);
    expect(state.getOverdriveCharge(0)).toBe(0);
    expect(state.isAmpBlastReadyFor(0)).toBe(false);
    expect(state.getOverdriveCharge(1)).toBe(1);
    expect(state.isAmpBlastReadyFor(1)).toBe(true);

    // P2 can now fire their own Amp Blast independently
    expect(state.consumeAmpBlast(1)).toBe(true);
    expect(state.getOverdriveCharge(1)).toBe(0);

    // ArenaHud positions: P1 Amp left, P2 Amp right (2P only), Wave left-center, Score right-center, Combo centered, no BEST label
    const hudScene = new Scene();
    const hud = new ArenaHud(hudScene);
    const p1Weapon = new WeaponComponent();
    const p2Weapon = new WeaponComponent();

    state.wave = 3;
    state.score = 4200;
    state.bestScore = 9999;
    state.combo = 12;
    state.comboTimerSec = 3;
    state.addOverdriveCharge(0.5, 0);
    state.addOverdriveCharge(1, 1);

    // 1P layout hides P2's Amp bar
    state.playerCount = 1;
    state.playerBindings = [{ kind: "keyboard-mouse" }, null];
    hud.sync(100, 100, p1Weapon, state, 0.016);
    const p1AmpBg = hudScene.actors.find((a) => a.name === "hud-amp-bg");
    const p1AmpGlow = hudScene.actors.find((a) => a.name === "hud-amp-glow");
    const p2AmpBg = hudScene.actors.find((a) => a.name === "hud-p2-amp-bg");
    const p2AmpGlow = hudScene.actors.find((a) => a.name === "hud-p2-amp-glow");
    const waveLabel = hudScene.actors.find(
      (a): a is Label => a instanceof Label && a.name === "hud-wave-label",
    );
    const scoreLabel = hudScene.actors.find(
      (a): a is Label => a instanceof Label && a.name === "hud-score-label",
    );
    const comboBadge = hudScene.actors.find((a) => a.name === "combo-multiplier-badge");

    expect(p1AmpBg?.pos.x ?? 9999).toBeLessThan(ARENA_WIDTH / 2);
    expect(p2AmpBg?.graphics.isVisible).toBe(false);
    expect(p2AmpGlow?.graphics.isVisible).toBe(false);
    expect(waveLabel?.text).toBe("WAVE 3");
    expect(scoreLabel?.text).toBe("SCORE 4200 ");
    expect(waveLabel?.pos.x ?? 9999).toBeLessThan(ARENA_WIDTH / 2);
    expect(scoreLabel?.pos.x ?? 0).toBeGreaterThan(ARENA_WIDTH / 2);
    expect(comboBadge?.pos.x).toBe(ARENA_WIDTH / 2);

    // No live BEST label in gameplay HUD
    expect(
      hudScene.actors.some(
        (a): a is Label => a instanceof Label && a.graphics.isVisible && a.text.includes("BEST"),
      ),
    ).toBe(false);

    // 2P layout reveals P2's Amp bar on the right and pulses P2's glow independently of P1
    state.playerCount = 2;
    state.playerBindings = [
      { kind: "gamepad", index: 0 },
      { kind: "gamepad", index: 1 },
    ];
    hud.sync(100, 100, p1Weapon, state, 0.016, {
      p1Downed: false,
      p2: { hp: 85, maxHp: 100, weapon: p2Weapon, isDowned: false },
    });
    expect(p2AmpBg?.graphics.isVisible).toBe(true);
    expect(p2AmpBg?.pos.x ?? 0).toBeGreaterThan(ARENA_WIDTH / 2);
    expect(p1AmpGlow?.graphics.isVisible).toBe(false);
    expect(p2AmpGlow?.graphics.isVisible).toBe(true);

    // Pause screen omits "PAUSED" title verbiage
    state.isPaused = true;
    hud.sync(100, 100, p1Weapon, state, 0.016, {
      p1Downed: false,
      p2: { hp: 85, maxHp: 100, weapon: p2Weapon, isDowned: false },
    });
    expect(
      hudScene.actors.some(
        (a): a is Label => a instanceof Label && a.graphics.isVisible && a.text.includes("PAUSED"),
      ),
    ).toBe(false);

    // Game Over still displays Best score inside its framed stats card
    state.isPaused = false;
    state.isGameOver = true;
    hud.sync(0, 100, p1Weapon, state, 0.016, {
      p1Downed: true,
      p2: { hp: 0, maxHp: 100, weapon: p2Weapon, isDowned: true },
    });
    expect(
      hudScene.actors.some(
        (a): a is Label =>
          a instanceof Label && a.graphics.isVisible && a.text.includes("BEST SCORE:"),
      ),
    ).toBe(true);
  });

  it("pushes ricochet bullets outside Amp Pillars so they survive frame N+1 and prevents piercing bullets from double-hitting Pyro Barrels", () => {
    const scene = new Scene();
    const state = new MatchState();
    const audio = new MetalAudioEngine(() => null);
    const combat = new CombatSystem(scene.world, scene, state, audio);

    // 1. Ricochet bullet penetrating an Amp Pillar is pushed outside the struck face and bounces away
    const pillar = createAmpPillarEntity(600, 360);
    scene.add(pillar);
    const ricochetBullet = createBulletEntity({
      x: 584, // deep inside left face (600 - 24 = 576)
      y: 360,
      angle: 0,
      speed: 800,
      damage: 25,
      faction: "player",
      ricochets: 1,
    });
    scene.add(ricochetBullet);

    combat.onUpdate(16);
    expect(ricochetBullet.isKilled).toBe(false);
    expect(ricochetBullet.pos.x).toBeLessThanOrEqual(600 - AMP_PILLAR_HALF_SIZE - 5);
    expect(ricochetBullet.vel.x).toBeLessThan(0);

    // Next frame must NOT re-collide and kill the bounced bullet
    combat.onUpdate(16);
    expect(ricochetBullet.isKilled).toBe(false);

    // 2. Piercing bullet hitting a Pyro Barrel only damages that barrel once across consecutive frames
    const barrel = createPyroBarrelEntity(300, 360);
    scene.add(barrel);
    const piercingBullet = createBulletEntity({
      x: 300,
      y: 360,
      angle: 0,
      speed: 800,
      damage: 10,
      faction: "player",
      pierce: 3,
    });
    scene.add(piercingBullet);

    combat.onUpdate(16);
    const hpAfterFirstFrame = barrel.get(ArenaPropComponent).hp;
    expect(hpAfterFirstFrame).toBe(20);
    // Keep bullet overlapping on frame 2 -> must NOT double-hit the same barrel
    combat.onUpdate(16);
    expect(barrel.get(ArenaPropComponent).hp).toBe(20);
    expect(barrel.isKilled).toBe(false);
  });

  it("handles pauseFreeze pooled release safety, WeaponComponent reload clearing, LifetimeSystem oldest eviction, and hazard kill credit", () => {
    // 1. pauseFreeze ignores parked pooled entities and does not restore velocity to released entities
    const poolScene = new Scene();
    const pools = new RiffEntityPools(poolScene);
    pools.attachAndWarm();
    const bullet = pools.spawnBullet({
      x: 200,
      y: 200,
      angle: 0,
      speed: 500,
      damage: 20,
      faction: "player",
    });
    const saved = freezeActors(poolScene.actors);
    expect(saved.has(bullet)).toBe(true);
    releaseEntity(bullet);
    unfreezeActors(saved);
    expect(bullet.vel.x).toBe(0);
    expect(bullet.vel.y).toBe(0);

    // 2. Extended Mag perk and Weapon Crate refill clear active reload/jam state cleanly
    const weapon = new WeaponComponent();
    weapon.consumeShot(false);
    weapon.startReload();
    weapon.attemptActiveReload();
    expect(weapon.isReloading).toBe(true);
    expect(weapon.reloadJammed).toBe(true);

    weapon.setExtendedMagPerk(true);
    expect(weapon.isReloading).toBe(false);
    expect(weapon.reloadElapsedSec).toBe(0);
    expect(weapon.reloadJammed).toBe(false);
    expect(weapon.currentAmmo).toBe(weapon.maxAmmo);

    weapon.consumeShot(false);
    weapon.startReload();
    weapon.attemptActiveReload();
    weapon.refillAmpedMagazine();
    expect(weapon.isReloading).toBe(false);
    expect(weapon.reloadElapsedSec).toBe(0);
    expect(weapon.reloadJammed).toBe(false);
    expect(weapon.isAmped).toBe(true);

    // 3. LifetimeSystem evicts genuinely oldest VFX (smallest remainingSec) and accounts for evicted scorches
    const lifeScene = new Scene();
    const lifeState = new MatchState();
    const lifetime = new LifetimeSystem(lifeScene.world, lifeState);

    // Add MAX_SCORCH_MARKS + 2 scorches with known remainingSec (put newest first, oldest last)
    const scorches: Actor[] = [];
    for (let i = 0; i < MAX_SCORCH_MARKS + 2; i += 1) {
      const s = createScorchMarkEntity(100 + i * 5, 100);
      s.get(VfxComponent).remainingSec = 16 - i * 0.5;
      lifeScene.add(s);
      scorches.push(s);
    }
    // Add extra rings so total VFX BEFORE scorch eviction is MAX_VFX_ENTITIES + 2,
    // which equals MAX_VFX_ENTITIES AFTER the 2 excess scorches are evicted (0 rings should be evicted!)
    const rings: Actor[] = [];
    const ringCount = MAX_VFX_ENTITIES - MAX_SCORCH_MARKS;
    for (let i = 0; i < ringCount; i += 1) {
      const r = createShockwaveRingEntity(200 + i * 2, 200, 50, "#fde047", 2.0);
      lifeScene.add(r);
      rings.push(r);
    }
    lifetime.onUpdate(16);
    // The 2 oldest scorches (last 2 in array, smallest remainingSec) were evicted; the newest survived
    expect(scorches[0]?.isKilled).toBe(false);
    expect(scorches[scorches.length - 1]?.isKilled).toBe(true);
    expect(scorches[scorches.length - 2]?.isKilled).toBe(true);
    // Because evicted scorches were subtracted from excessVfx, NO rings were needlessly evicted
    expect(rings.every((r) => !r.isKilled)).toBe(true);

    // Floating text cap evicts smallest remainingSec instead of index 0
    const texts: Label[] = [];
    for (let i = 0; i < MAX_FLOATING_TEXTS + 1; i += 1) {
      const t = createFloatingTextEntity(300, 300, `T${String(i)}`, "#fde047", 16, 2.0);
      lifeScene.add(t);
      texts.push(t);
    }
    const firstText = texts[0];
    const oldestText = texts[texts.length - 1];
    expect(firstText).toBeDefined();
    expect(oldestText).toBeDefined();
    // Put smallest remainingSec on the LAST entry, larger on index 0
    for (let i = 0; i < texts.length; i += 1) {
      const ft = texts[i];
      if (!ft) continue;
      ft.get(FloatingTextComponent).remainingSec = 2.0 - i * 0.1;
    }
    lifetime.onUpdate(16);
    expect(firstText?.isKilled).toBe(false);
    expect(oldestText?.isKilled).toBe(true);

    // 4. Stage hazard kill credits standing P2 when P1 is downed
    const hazScene = new Scene();
    const hazState = new MatchState();
    hazState.playerCount = 2;
    const hazAudio = new MetalAudioEngine(() => null);
    const hazCombat = new CombatSystem(hazScene.world, hazScene, hazState, hazAudio);

    const p1 = createPlayerEntity({ slot: 0, x: 200, y: 360 });
    p1.get(PlayerComponent).lifeState = "downed";
    p1.get(HealthComponent).hp = 0;
    const p2 = createPlayerEntity({ slot: 1, x: 600, y: 360 });
    hazScene.add(p1);
    hazScene.add(p2);

    const foe = createEnemyEntity("rusher", 500, 360, 20);
    const vent = createStageHazardEntity("flame_vent", 500, 360, {
      telegraphSec: 0.01,
      activeSec: 0.4,
      enemyDamage: 65,
      playerDamage: 0,
    });
    hazScene.add(foe);
    hazScene.add(vent);

    hazCombat.onUpdate(50);
    expect(foe.isKilled).toBe(true);
    expect(hazState.getOverdriveCharge(0)).toBe(0);
    expect(hazState.getOverdriveCharge(1)).toBeGreaterThan(0);
  });

  it("supports cyan P2 dash ghosts, downed/revive combat-state reset, ALL PERKS OWNED header, perk vignette suppression, and cached pause cards", () => {
    // 1. P2 dash ghost uses distinct cyan graphic vs P1 emerald ghost
    const p1Ghost = createDashGhostEntity(100, 100, 0, 0);
    const p2Ghost = createDashGhostEntity(100, 100, 0, 1);
    expect(p1Ghost.graphics.current === p2Ghost.graphics.current).toBe(false);
    const p2Ghost2 = createDashGhostEntity(200, 200, 1, 1);
    expect(p2Ghost.graphics.current === p2Ghost2.graphics.current).toBe(true);

    // 2. Low-HP vignette pulsing is suppressed while isChoosingPerk is true
    const vigState = new MatchState();
    vigState.isChoosingPerk = true;
    const vignette = createDamageVignetteEntity(vigState, () => 0.15);
    const drawRectangle = vi.fn();
    const fakeCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      opacity: 1,
      drawRectangle,
    } as unknown as ExcaliburGraphicsContext;
    vignette.graphics.onPostDraw?.(fakeCtx, 16);
    expect(drawRectangle).not.toHaveBeenCalled();

    // 3. 2P Encore Perk Picker shows ALL PERKS OWNED when P1 has no remaining choices
    const hudScene1 = new Scene();
    const hud1 = new ArenaHud(hudScene1);
    const hudState = new MatchState();
    hudState.playerCount = 2;
    hudState.isChoosingPerk = true;
    hudState.perkChoices = [];
    hudState.p2PerkChoices = rollEncorePerkChoices(hudState.p2OwnedPerks, 3, () => 0);
    hudState.perkLockedByPlayer = [true, false];
    const w = new WeaponComponent();
    hud1.sync(100, 100, w, hudState, 0.016, {
      p1Downed: false,
      p2: { hp: 100, maxHp: 100, weapon: new WeaponComponent(), isDowned: false },
    });
    const p1Header = hudScene1.actors.find(
      (a): a is Label => a instanceof Label && a.name === "perk-header-p1",
    );
    expect(p1Header?.text).toBe("PLAYER 1 — ALL PERKS OWNED");

    // 4. Pause guide canvases are lazily built only on Pause and released on leaving Pause
    const hudScene2 = new Scene();
    const hud2 = new ArenaHud(hudScene2);
    const controlsCard1 = hudScene1.actors.find((a) => a.name === "pause-controls-card");
    const controlsCard2 = hudScene2.actors.find((a) => a.name === "pause-controls-card");
    const tipsCard1 = hudScene1.actors.find((a) => a.name === "pause-tips-card");
    const tipsCard2 = hudScene2.actors.find((a) => a.name === "pause-tips-card");
    expect(controlsCard1?.graphics.current).toBeUndefined();
    expect(controlsCard2?.graphics.current).toBeUndefined();
    const pausedState = new MatchState();
    pausedState.isPaused = true;
    hud1.sync(100, 100, w, pausedState, 0.016);
    hud2.sync(100, 100, w, pausedState, 0.016);
    expect(controlsCard1?.graphics.current).toBeInstanceOf(Canvas);
    expect(controlsCard1?.graphics.current).toBe(controlsCard2?.graphics.current);
    expect(tipsCard1?.graphics.current).toBe(tipsCard2?.graphics.current);
    // Leaving pause detaches both pause cards cleanly
    pausedState.isPaused = false;
    hud1.sync(100, 100, w, pausedState, 0.016);
    expect(controlsCard1?.graphics.current).toBeUndefined();
    expect(tipsCard1?.graphics.current).toBeUndefined();

    // 5. MatchState.perksVersion tracks perk additions, removals, and reset
    const v0 = hudState.perksVersion;
    hudState.ownedPerks.add("steady_hands");
    expect(hudState.perksVersion).toBe(v0 + 1);
    hudState.ownedPerks.add("steady_hands"); // duplicate add does not bump
    expect(hudState.perksVersion).toBe(v0 + 1);
    hudState.ownedPerks.delete("steady_hands");
    expect(hudState.perksVersion).toBe(v0 + 2);

    // 6. Downed player clears kickback velocity, active dash, active reload, and hit flash
    const coopScene = new Scene();
    const coopState = new MatchState();
    coopState.playerCount = 2;
    const coopAudio = new MetalAudioEngine(() => null);
    const coopCombat = new CombatSystem(coopScene.world, coopScene, coopState, coopAudio);
    const p1 = createPlayerEntity({ slot: 0, x: 300, y: 360 });
    const p2 = createPlayerEntity({ slot: 1, x: 700, y: 360 });
    const p1Comp = p1.get(PlayerComponent);
    const p1Weapon = p1.get(WeaponComponent);
    const p1Health = p1.get(HealthComponent);
    p1Comp.kickVelX = -150;
    p1Comp.kickVelY = 80;
    p1Weapon.dashTimerSec = 0.1;
    p1Weapon.consumeShot(false);
    p1Weapon.startReload();
    p1Weapon.attemptActiveReload();
    p1Health.hp = 5;
    coopScene.add(p1);
    coopScene.add(p2);
    const killer = createEnemyEntity("rusher", 300, 360);
    coopScene.add(killer);

    coopCombat.onUpdate(16);
    expect(p1Comp.isDowned).toBe(true);
    expect(p1Comp.kickVelX).toBe(0);
    expect(p1Comp.kickVelY).toBe(0);
    expect(p1Weapon.dashTimerSec).toBe(0);
    expect(p1Weapon.isReloading).toBe(false);
    expect(p1Weapon.reloadJammed).toBe(false);
    expect(p1Health.hitFlashTimerSec).toBe(0);
  });

  it("defers hazard and shockwave-dash hit-set tracking until applyDamage succeeds, snaps bounced grenades/bomblets outside pillars, and tracks per-player beat streaks", () => {
    // 1. Stage hazard does NOT mark invulnerable enemy or player permanently immune
    const hazScene = new Scene();
    const hazState = new MatchState();
    const hazAudio = new MetalAudioEngine(() => null);
    const combat = new CombatSystem(hazScene.world, hazScene, hazState, hazAudio);

    const player = createPlayerEntity({ slot: 0, x: 400, y: 360 });
    const playerHealth = player.get(HealthComponent);
    playerHealth.invulnerableTimerSec = 0.5;
    hazScene.add(player);

    const enemy = createEnemyEntity("rusher", 410, 360, 100);
    const enemyHealth = enemy.get(HealthComponent);
    enemyHealth.invulnerableTimerSec = 0.5;
    hazScene.add(enemy);

    const vent = createStageHazardEntity("flame_vent", 400, 360, {
      telegraphSec: 0.01,
      activeSec: 1.0,
      enemyDamage: 40,
      playerDamage: 20,
    });
    hazScene.add(vent);

    // Frame 1: hazard activates while both targets are invulnerable -> neither takes damage or is marked hit
    combat.onUpdate(50);
    expect(playerHealth.hp).toBe(100);
    expect(enemyHealth.hp).toBe(100);
    const hazComp = vent.get(StageHazardComponent);
    expect(hazComp.damagedPlayerSlots.size).toBe(0);
    expect(hazComp.damagedEnemyIds.size).toBe(0);

    // Clear invulnerability -> next frame damages both and marks them hit
    playerHealth.invulnerableTimerSec = 0;
    enemyHealth.invulnerableTimerSec = 0;
    combat.onUpdate(16);
    expect(playerHealth.hp).toBe(80);
    expect(enemyHealth.hp).toBe(60);
    expect(hazComp.damagedPlayerSlots.has(0)).toBe(true);
    expect(hazComp.damagedEnemyIds.has(enemy.get(EnemyComponent).instanceId)).toBe(true);

    // 2. Shockwave Dash does NOT mark invulnerable enemy as hit until applyDamage succeeds
    const dashScene = new Scene();
    const dashState = new MatchState();
    dashState.ownedPerks.add("shockwave_dash");
    const idleSnap: InputSnapshot = {
      held: createEmptyActionMap(),
      justPressed: createEmptyActionMap(),
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected: false,
    };
    const dashInput: InputReader = {
      getSnapshot: () => idleSnap,
      isHeld: () => false,
      justPressed: () => false,
    };
    const dashControl = new PlayerControlSystem(
      dashScene.world,
      dashScene,
      dashInput,
      dashState,
      hazAudio,
    );
    const dashPlayer = createPlayerEntity({ slot: 0, x: 400, y: 360 });
    const dashWeapon = dashPlayer.get(WeaponComponent);
    dashWeapon.startDash(1, 0);
    dashScene.add(dashPlayer);

    const dashTarget = createEnemyEntity("brute", 415, 360, 120);
    const dashTargetHealth = dashTarget.get(HealthComponent);
    dashTargetHealth.invulnerableTimerSec = 0.5;
    dashScene.add(dashTarget);

    dashControl.onUpdate(16);
    expect(dashTargetHealth.hp).toBe(120);
    expect(dashWeapon.dashDamageHitIds.size).toBe(0);

    dashTargetHealth.invulnerableTimerSec = 0;
    dashControl.onUpdate(16);
    expect(dashTargetHealth.hp).toBeLessThan(120);
    expect(dashWeapon.dashDamageHitIds.has(dashTarget.get(EnemyComponent).instanceId)).toBe(true);

    // 3. Grenade (radius 9) and cluster bomblet (radius 6) snap cleanly outside Amp Pillar face
    const grenScene = new Scene();
    const grenState = new MatchState();
    const grenSystem = new GrenadeSystem(grenScene.world, grenScene, grenState, hazAudio);
    const pillar = createAmpPillarEntity(600, 360);
    grenScene.add(pillar);

    const stdGrenade = createGrenadeEntity(584, 360, 0, { speed: 200, fuseSec: 2 });
    const bomblet = createGrenadeEntity(584, 360, 0, {
      speed: 200,
      fuseSec: 2,
      isClusterBomblet: true,
    });
    grenScene.add(stdGrenade);
    grenScene.add(bomblet);

    grenSystem.onUpdate(16);
    expect(stdGrenade.pos.x).toBe(600 - (AMP_PILLAR_HALF_SIZE + 9 + 1));
    expect(stdGrenade.vel.x).toBeLessThan(0);
    expect(bomblet.pos.x).toBe(600 - (AMP_PILLAR_HALF_SIZE + 6 + 1));
    expect(bomblet.vel.x).toBeLessThan(0);

    // 4. Per-player co-op beatStreak tracks P1 and P2 independently with beatStreak delegating to slot 0
    const beatState = new MatchState();
    beatState.registerBeatShot(true, 0);
    beatState.registerBeatShot(true, 0);
    beatState.registerBeatShot(true, 1);
    expect(beatState.beatStreak).toBe(2);
    expect(beatState.getBeatStreak(0)).toBe(2);
    expect(beatState.getBeatStreak(1)).toBe(1);

    // P2 missing a beat resets P2 only, preserving P1's streak
    beatState.registerBeatShot(false, 1);
    expect(beatState.beatStreak).toBe(2);
    expect(beatState.getBeatStreak(1)).toBe(0);

    beatState.beatStreak = 5;
    expect(beatState.beatStreakByPlayer[0]).toBe(5);
    beatState.reset();
    expect(beatState.beatStreakByPlayer).toEqual([0, 0]);
  });

  it("verifies fill-bar scaling without Rectangle.width mutation, guarded graphics.use, ParticleBatch single save/restore, hoisted ComboTierInfo, pool telemetry reset, and system clearScratch", () => {
    // 1. Hoisted ComboTierInfo returns identical object references
    expect(getComboTierInfo(1)).toBe(getComboTierInfo(1));
    expect(getComboTierInfo(2)).toBe(getComboTierInfo(2));
    expect(getComboTierInfo(3)).toBe(getComboTierInfo(3));
    expect(getComboTierInfo(4)).toBe(getComboTierInfo(4));
    expect(getComboTierInfo(6)).toBe(getComboTierInfo(6));
    expect(getComboTierInfo(8)).toBe(getComboTierInfo(8));

    // 2. ParticleBatch invokes ctx.save/restore once per batch draw instead of per particle/casing
    const batch = new ParticleBatch();
    for (let i = 0; i < 10; i += 1) {
      batch.spawnHitParticle({ x: 100 + i, y: 100, directionAngle: 0, colorHex: "#fde047" });
      batch.spawnShellCasing(100 + i, 100, 0);
    }
    const saveSpy = vi.fn();
    const restoreSpy = vi.fn();
    const batchCtx = {
      save: saveSpy,
      restore: restoreSpy,
      opacity: 1,
      drawCircle: vi.fn(),
      drawLine: vi.fn(),
    } as unknown as ExcaliburGraphicsContext;
    batch.particleActor.graphics.onPostDraw?.(batchCtx, 16);
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(restoreSpy).toHaveBeenCalledTimes(1);
    batch.casingActor.graphics.onPostDraw?.(batchCtx, 16);
    expect(saveSpy).toHaveBeenCalledTimes(2);
    expect(restoreSpy).toHaveBeenCalledTimes(2);

    // 3. ArenaHud scales left-anchored fill-bar actors and hides them at 0
    const hudScene = new Scene();
    const hud = new ArenaHud(hudScene);
    const hudState = new MatchState();
    const weapon = new WeaponComponent();
    hudState.intensity = 0.5;
    hudState.overdriveCharge = 0.5;
    hud.sync(50, 100, weapon, hudState, 0.016);

    const p1AmpFill = hudScene.actors.find((a) => a.name === "hud-amp-fill");
    expect(p1AmpFill?.graphics.isVisible).toBe(true);
    expect(p1AmpFill?.scale.x).toBeCloseTo(0.5, 2);

    hudState.overdriveCharge = 0;
    hud.sync(0, 100, weapon, hudState, 0.016);
    expect(p1AmpFill?.graphics.isVisible).toBe(false);

    // Ready pulse swaps to static ready graphic and animates scale/glow opacity
    hudState.overdriveCharge = 1;
    hud.sync(100, 100, weapon, hudState, 0.016);
    expect(p1AmpFill?.graphics.isVisible).toBe(true);
    expect(p1AmpFill?.graphics.current).toBe(p1AmpFill?.graphics.getGraphic("ready"));

    // 4. EnemyAiSystem guards graphics.use() so steady-state frames do not re-invoke use()
    const aiScene = new Scene();
    const aiState = new MatchState();
    const aiAudio = new MetalAudioEngine(() => null);
    const aiSystem = new EnemyAiSystem(aiScene.world, aiScene, aiState);
    const aiPlayer = createPlayerEntity({ slot: 0, x: 200, y: 360 });
    const aiEnemy = createEnemyEntity("rusher", 400, 360);
    aiScene.add(aiPlayer);
    aiScene.add(aiEnemy);

    const useSpy = vi.spyOn(aiEnemy.graphics, "use");
    aiSystem.onUpdate(16);
    aiSystem.onUpdate(16);
    expect(useSpy).not.toHaveBeenCalled();
    aiEnemy.get(HealthComponent).applyDamage(5);
    aiSystem.onUpdate(16);
    expect(useSpy).toHaveBeenCalledTimes(1);
    expect(useSpy).toHaveBeenCalledWith("flash");

    // 5. RiffEntityPools.clear() resets allocation/reuse counters and system clearScratch() runs cleanly
    const pools = new RiffEntityPools(aiScene);
    pools.attachAndWarm();
    expect(pools.getStats().allocations).toBeGreaterThan(0);
    pools.clear();
    expect(pools.getStats()).toEqual({ allocations: 0, reuses: 0, totalPooledEntities: 0 });

    const combatSys = new CombatSystem(aiScene.world, aiScene, aiState, aiAudio);
    const grenSys = new GrenadeSystem(aiScene.world, aiScene, aiState, aiAudio);
    const pickupSys = new PickupSystem(aiScene.world, aiState, aiAudio, aiScene);
    const lifeSys = new LifetimeSystem(aiScene.world, aiState);
    const idleSnap: InputSnapshot = {
      held: createEmptyActionMap(),
      justPressed: createEmptyActionMap(),
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected: false,
    };
    const ctrlSys = new PlayerControlSystem(
      aiScene.world,
      aiScene,
      { getSnapshot: () => idleSnap, isHeld: () => false, justPressed: () => false },
      aiState,
      aiAudio,
    );
    expect(() => {
      aiSystem.clearScratch();
      combatSys.clearScratch();
      grenSys.clearScratch();
      pickupSys.clearScratch();
      lifeSys.clearScratch();
      ctrlSys.clearScratch();
    }).not.toThrow();
  });

  it("isolates 2P co-op rumble per controller, uses swept bullet collision, clamps Boss minions, offers even-wave perks after jumpToWave, pools grenades/callouts, and caches magazines", () => {
    // 1. Co-op rumble isolation: keyboard-mouse P1 must NOT rumble any gamepad; gamepad P2 rumbles only index 1
    const rumbles: unknown[] = [];
    const coopScene = new Scene();
    const coopState = new MatchState();
    coopState.isLobby = false;
    coopState.playerCount = 2;
    coopState.playerBindings = [{ kind: "keyboard-mouse" }, { kind: "gamepad", index: 1 }];
    const p1ShotSnap: InputSnapshot = {
      held: { ...createEmptyActionMap(), triggerRight: true },
      justPressed: { ...createEmptyActionMap(), triggerRight: true },
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected: true,
    };
    const p2IdleSnap: InputSnapshot = {
      held: createEmptyActionMap(),
      justPressed: createEmptyActionMap(),
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected: true,
    };
    let p2Shot = false;
    const coopInput: InputReader = {
      getSnapshot: () => p1ShotSnap,
      isHeld: () => false,
      justPressed: () => false,
      getChannelSnapshot: (binding) =>
        binding.kind === "keyboard-mouse" ? p1ShotSnap : p2Shot ? p1ShotSnap : p2IdleSnap,
      rumble: (opts) => {
        rumbles.push(opts);
      },
    };
    const coopAudio = new MetalAudioEngine();
    const coopControl = new PlayerControlSystem(
      coopScene.world,
      coopScene,
      coopInput,
      coopState,
      coopAudio,
    );
    const p1 = createPlayerEntity({ slot: 0, binding: { kind: "keyboard-mouse" }, x: 400, y: 360 });
    const p2 = createPlayerEntity({
      slot: 1,
      binding: { kind: "gamepad", index: 1 },
      x: 800,
      y: 360,
    });
    coopScene.add(p1);
    coopScene.add(p2);
    coopControl.onUpdate(16);
    expect(rumbles.length).toBe(0);

    p2Shot = true;
    coopControl.onUpdate(16);
    expect(rumbles.length).toBe(1);
    expect((rumbles[0] as { gamepadIndex?: number }).gamepadIndex).toBe(1);

    // 2. Swept segment-to-circle bullet check catches fast Railgun bullets passing through small enemies
    const sweepScene = new Scene();
    const sweepState = new MatchState();
    sweepState.isLobby = false;
    const sweepCombat = new CombatSystem(sweepScene.world, sweepScene, sweepState, coopAudio);
    const smallEnemy = createEnemyEntity("rusher", 300, 300, 40);
    sweepScene.add(smallEnemy);
    // Simulate bullet already past enemy after a large 32ms frame (prevX = 260, currX = 340, velX = 2500)
    const fastBullet = createBulletEntity({
      x: 340,
      y: 300,
      angle: 0,
      speed: 2500,
      damage: 40,
      faction: "player",
      isRailgun: true,
    });
    sweepScene.add(fastBullet);
    sweepCombat.onUpdate(32);
    expect(smallEnemy.isKilled).toBe(true);

    // 3. Even-wave perk offer preserved after jumpToWave(6)
    const waveScene = new Scene();
    const waveState = new MatchState();
    waveState.isLobby = false;
    const perkOfferSpy = vi.fn();
    const waveSys = new SpawnWaveSystem(waveScene.world, waveScene, waveState, {
      onOfferEncorePerk: perkOfferSpy,
    });
    waveScene.add(createPlayerEntity());
    waveSys.jumpToWave(6);
    for (let step = 0; step < 80 && perkOfferSpy.mock.calls.length === 0; step += 1) {
      waveSys.onUpdate(500);
      for (const actor of waveScene.actors) {
        if (!actor.isKilled && (actor.has(EnemyComponent) || actor.has(SpawnTelegraphComponent))) {
          actor.kill();
        }
      }
      waveState.enemiesRemainingInWave = 0;
    }
    expect(perkOfferSpy).toHaveBeenCalledTimes(1);

    // 4. Pooled grenades & weapon callouts recycle cleanly without extra allocations
    const poolScene = new Scene();
    const pools = new RiffEntityPools(poolScene);
    pools.attachAndWarm();
    const beforeCalloutAllocs = pools.getStats().allocations;
    const callout = pools.spawnWeaponCallout(400, 300, "shotgun", "SHOTGUN", "#fb923c", 17, 0.75);
    releaseEntity(callout);
    pools.spawnWeaponCallout(420, 320, "smg", "SMG", "#38bdf8", 17, 0.75);
    expect(pools.getStats().allocations).toBe(beforeCalloutAllocs);
    expect(pools.getStats().reuses).toBeGreaterThanOrEqual(1);

    const beforeGrenadeAllocs = pools.getStats().allocations;
    const gPooled = pools.spawnGrenade(500, 360, 0);
    releaseEntity(gPooled);
    pools.spawnGrenade(520, 360, 0);
    expect(pools.getStats().allocations).toBe(beforeGrenadeAllocs);

    // 5. Mutable magazine canvas reuses a single persistent Canvas and only flags dirty on state change
    const mag = createMutableMagazineGraphic({
      weaponId: "smg",
      currentAmmo: 18,
      maxAmmo: 32,
      visualState: "normal",
    });
    const dirtySpy = vi.spyOn(mag.canvas, "flagDirty");
    mag.update("smg", 18, 32, "normal");
    expect(dirtySpy).not.toHaveBeenCalled();
    mag.update("smg", 17, 32, "normal");
    expect(dirtySpy).toHaveBeenCalledTimes(1);
    mag.update("smg", 17, 32, "amped");
    expect(dirtySpy).toHaveBeenCalledTimes(2);
  });

  it("GrenadeSystem skips parked pooled grenades and detonates active pooled grenades once", () => {
    const scene = new Scene();
    const state = new MatchState();
    const audio = new MetalAudioEngine();
    const explosionSpy = vi.spyOn(audio, "playGrenadeExplosion");
    const shakeSpy = vi.spyOn(scene.camera, "shake");
    const pools = new RiffEntityPools(scene);
    pools.attachAndWarm();

    const grenades = new GrenadeSystem(scene.world, scene, state, audio, undefined, pools);

    // Step well past GRENADE_FUSE_SEC (~1.1s); parked pool grenades must stay dormant offscreen
    for (let i = 0; i < 50; i += 1) {
      grenades.onUpdate(50);
    }

    expect(explosionSpy).toHaveBeenCalledTimes(0);
    expect(shakeSpy).toHaveBeenCalledTimes(0);
    expect(state.intensity).toBe(0);
    expect(state.isOverdrive).toBe(false);

    const parkedGrenades = scene.actors.filter((actor) => actor.has(GrenadeComponent));
    expect(parkedGrenades.length).toBeGreaterThanOrEqual(4);
    for (const grenade of parkedGrenades) {
      expect(grenade.get(PoolableComponent).inPool).toBe(true);
      expect(grenade.pos.x).toBe(-10000);
      expect(grenade.pos.y).toBe(-10000);
    }

    // Spawning an active pooled grenade should detonate once and return cleanly to the pool
    const thrown = pools.spawnGrenade(640, 360, 0, { speed: 0, fuseSec: 0.25 });
    expect(thrown.get(PoolableComponent).inPool).toBe(false);

    for (let i = 0; i < 10; i += 1) {
      grenades.onUpdate(50);
    }

    expect(explosionSpy).toHaveBeenCalledTimes(1);
    expect(shakeSpy).toHaveBeenCalledTimes(1);
    expect(thrown.get(PoolableComponent).inPool).toBe(true);
    expect(thrown.pos.x).toBe(-10000);
    expect(thrown.pos.y).toBe(-10000);

    audio.dispose();
  });

  it("pauses SpawnWaveSystem draining at MAX_POOL_ENEMIES_PER_TYPE and never evicts damaged live enemies on Boss enrage spawns", () => {
    const scene = new Scene();
    const state = new MatchState();
    const pools = new RiffEntityPools(scene);
    pools.attachAndWarm();
    const spawner = new SpawnWaveSystem(scene.world, scene, state, {}, pools);

    // Jump to Wave 12 Mosh Pit (which has > 32 rushers in its roster)
    spawner.jumpToWave(12, { mutatorOverride: "mosh_pit" });
    const initialRemaining = state.enemiesRemainingInWave;
    expect(initialRemaining).toBeGreaterThan(MAX_POOL_ENEMIES_PER_TYPE);

    // Pre-fill 32 live rushers and damage the first one down to 1 HP
    const rushers: Actor[] = [];
    for (let i = 0; i < MAX_POOL_ENEMIES_PER_TYPE; i += 1) {
      const r = pools.spawnEnemy("rusher", 200 + (i % 8) * 40, 200 + Math.floor(i / 8) * 40);
      rushers.push(r);
    }
    const damagedRusher = rushers[0];
    expect(damagedRusher).toBeDefined();
    if (!damagedRusher) return;
    damagedRusher.get(HealthComponent).hp = 1;

    // Stepping spawner must NOT spawn a 33rd rusher telegraph while 32 rushers are alive
    for (let i = 0; i < 20; i += 1) {
      spawner.onUpdate(100);
    }
    const liveRusherTelegraphs = scene.actors.filter(
      (a) =>
        isLiveActor(a) &&
        a.has(SpawnTelegraphComponent) &&
        a.get(SpawnTelegraphComponent).archetype === "rusher",
    );
    expect(liveRusherTelegraphs).toHaveLength(0);
    expect(damagedRusher.get(HealthComponent).hp).toBe(1);

    // Boss enrage spawning 2 extra rusher minions allocates cleanly without evicting/healing damagedRusher
    const minion1 = pools.spawnEnemy("rusher", 600, 360);
    const minion2 = pools.spawnEnemy("rusher", 660, 360);
    expect(minion1).not.toBe(damagedRusher);
    expect(minion2).not.toBe(damagedRusher);
    expect(damagedRusher.get(HealthComponent).hp).toBe(1);
    expect(isLiveActor(damagedRusher)).toBe(true);

    // Once space opens below MAX_POOL_ENEMIES_PER_TYPE, SpawnWaveSystem resumes draining pendingSpawns
    releaseEntity(minion1);
    releaseEntity(minion2);
    const secondRusher = rushers[1];
    if (secondRusher) {
      releaseEntity(secondRusher);
    }
    spawner.onUpdate(100);
    const resumedTelegraphs = scene.actors.filter(
      (a) =>
        isLiveActor(a) &&
        a.has(SpawnTelegraphComponent) &&
        a.get(SpawnTelegraphComponent).archetype === "rusher",
    );
    expect(resumedTelegraphs).toHaveLength(1);
  });

  it("sweeps bullets against Amp Pillars without tunneling, prevents Ricochet ghost hits behind cover, and blocks fast head-on bullets on Shielded Roadies", () => {
    const scene = new Scene();
    const state = new MatchState();
    const audio = new MetalAudioEngine(() => null);
    const combat = new CombatSystem(scene.world, scene, state, audio);

    const player = createPlayerEntity({ slot: 0, x: 200, y: 360 });
    scene.add(player);

    // 1. High-speed Railgun bullet sweeping completely across a 48x48 Amp Pillar on a 60ms hitch
    const pillar = createAmpPillarEntity(600, 360);
    scene.add(pillar);
    const enemyBehindPillar = createEnemyEntity("rusher", 650, 360);
    const enemyBehindHp = enemyBehindPillar.get(HealthComponent).hp;
    scene.add(enemyBehindPillar);

    // Direct swept slab test: bullet starts left of pillar (540) and ends right of pillar (640)
    const slabHit = testBulletAgainstPillar(540, 360, 640, 360, 5, pillar);
    expect(slabHit).not.toBeNull();
    expect(slabHit?.nx).toBe(-1);
    expect(slabHit?.ny).toBe(0);
    expect(slabHit?.hitX).toBeCloseTo(600 - AMP_PILLAR_HALF_SIZE - 5, 4);

    // Non-ricochet fast Railgun shot that stepped past pillar in 60ms must be stopped by pillar & overcharge it
    const fastRail = createBulletEntity({
      x: 635,
      y: 360,
      angle: 0,
      speed: 1320,
      damage: 80,
      faction: "player",
      isRailgun: true,
    });
    scene.add(fastRail);
    combat.onUpdate(60); // prevX = 635 - 79.2 = 555.8 (sweeps straight through pillar [576..624])
    expect(fastRail.isKilled).toBe(true);
    expect(pillar.get(ArenaPropComponent).overchargeGlowTimerSec).toBeGreaterThan(0);

    // 2. Ricochet Rounds bouncing off an Amp Pillar must NOT project prevX through cover to damage enemies behind it
    const coverRusher = createEnemyEntity("rusher", 636, 360);
    const coverRusherStartHp = coverRusher.get(HealthComponent).hp;
    scene.add(coverRusher);

    const ricochetBullet = createBulletEntity({
      x: 580,
      y: 360,
      angle: 0,
      speed: 980,
      damage: 40,
      faction: "player",
      ricochets: 1,
    });
    scene.add(ricochetBullet);
    combat.onUpdate(60); // hits left face of pillar at 600, bounces left with vel.x = -980
    expect(ricochetBullet.isKilled).toBe(false);
    expect(ricochetBullet.vel.x).toBeLessThan(0);
    expect(ricochetBullet.pos.x).toBeLessThan(600 - AMP_PILLAR_HALF_SIZE);
    // Cover rusher hiding behind pillar must take zero damage!
    expect(coverRusher.get(HealthComponent).hp).toBe(coverRusherStartHp);
    expect(enemyBehindPillar.get(HealthComponent).hp).toBeLessThanOrEqual(enemyBehindHp);
    ricochetBullet.kill();
    coverRusher.kill();
    enemyBehindPillar.kill();

    // 3. Shielded Roadie blocks fast head-on bullet even when post-step (bx, by) steps past enemy center
    const shielded = createEnemyEntity("shielded", 400, 200);
    shielded.rotation = Math.PI; // facing left
    scene.add(shielded);
    const shieldedHp = shielded.get(HealthComponent).hp;

    // Bullet heading right (+980 px/s) whose post-step x=410 already stepped 10px past Roadie center x=400!
    const fastFrontBullet = createBulletEntity({
      x: 410,
      y: 200,
      angle: 0,
      speed: 980,
      damage: 30,
      faction: "player",
    });
    scene.add(fastFrontBullet);
    combat.onUpdate(30); // prevX = 410 - 29.4 = 380.6 (in front of shield)
    expect(fastFrontBullet.isKilled).toBe(true);
    expect(shielded.get(HealthComponent).hp).toBe(shieldedHp);

    // Flank shot traveling upward (-Y) from below still damages Shielded Roadie
    const flankBullet = createBulletEntity({
      x: 400,
      y: 200,
      angle: -Math.PI / 2,
      speed: 980,
      damage: 30,
      faction: "player",
    });
    scene.add(flankBullet);
    combat.onUpdate(16);
    expect(shielded.get(HealthComponent).hp).toBe(shieldedHp - 30);
  });

  it("clears stale ampedRoundsRemaining on early reload/jam, gates enemy windup canvases, and optimizes pooled & static world actors", () => {
    // 1. WeaponComponent clears ampedRoundsRemaining when starting an early reload or jamming
    const weapon = new WeaponComponent();
    weapon.refillAmpedMagazine();
    expect(weapon.isAmped).toBe(true);
    weapon.consumeShot(false);
    expect(weapon.ampedRoundsRemaining).toBe(weapon.maxAmmo - 1);

    expect(weapon.startReload()).toBe(true);
    expect(weapon.ampedRoundsRemaining).toBe(0);
    expect(weapon.isAmped).toBe(false);

    // Jamming and letting reload finish must NOT restore amped rounds
    weapon.tick(0.05);
    expect(weapon.attemptActiveReload()).toBe("jam");
    weapon.tick(weapon.reloadDurationSec + 0.5);
    expect(weapon.isReloading).toBe(false);
    expect(weapon.ampedRoundsRemaining).toBe(0);
    expect(weapon.isAmped).toBe(false);

    // 2. Only brute and boss allocate a "windup" graphic; the other 6 archetypes omit it
    for (const nonCharger of [
      "rusher",
      "shooter",
      "spreader",
      "pyro",
      "shielded",
      "pyro_rig",
    ] as const) {
      const e = createEnemyEntity(nonCharger, 200, 200);
      expect(e.graphics.getGraphic("windup")).toBeUndefined();
    }
    for (const charger of ["brute", "boss"] as const) {
      const e = createEnemyEntity(charger, 200, 200);
      expect(e.graphics.getGraphic("windup")).toBeDefined();
    }

    // 3. Static world actors, players, and pooled combat actors strip PointerComponent and set forceOnScreen
    const scene = new Scene();
    const state = new MatchState();
    const player = createPlayerEntity({ slot: 0 });
    expect(player.has(PointerComponent)).toBe(false);
    expect(player.graphics.forceOnScreen).toBe(true);
    expect(player.hasTag("ex.is_sleeping")).toBe(false);

    const staticWorldActors = [
      createStageFloorEntity(),
      createStageOverlayEntity(state),
      createDamageVignetteEntity(state, () => 1),
      createTelegraphOverlayEntity(scene.world),
      createAimOverlayEntity(player, state),
      createAmpPillarEntity(300, 300),
      createPyroBarrelEntity(400, 300),
    ];
    for (const actor of staticWorldActors) {
      expect(actor.has(PointerComponent)).toBe(false);
      expect(actor.hasTag("ex.is_sleeping")).toBe(true);
      expect(actor.graphics.forceOnScreen).toBe(true);
    }

    const pools = new RiffEntityPools(scene);
    pools.attachAndWarm();
    const pooledBullet = pools.spawnBullet({
      x: 300,
      y: 300,
      angle: 0,
      speed: 500,
      damage: 10,
      faction: "player",
    });
    const pooledEnemy = pools.spawnEnemy("rusher", 400, 300);
    const pooledGrenade = pools.spawnGrenade(500, 300, 0);
    for (const pooled of [pooledBullet, pooledEnemy, pooledGrenade]) {
      expect(pooled.has(PointerComponent)).toBe(false);
      expect(pooled.graphics.forceOnScreen).toBe(true);
    }
  });
});
