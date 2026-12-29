import { describe, expect, it } from "vitest";
import {
  ARENA_OBSTACLES,
  ATLAN_PLAYER_START_POS,
  BASE_FOV_RAD,
  BOSS_PIT_PLAYER_START_POS,
  HEAVY_LANDING_STAGGER_SEC,
  IMP_MAX_HP,
  IMP_PROJECTILE_DAMAGE,
  MELEE_MAX_CHARGES,
  MELEE_RECHARGE_SEC,
  PARRY_HITSTOP_SEC,
  PARRY_REFLECT_MULTIPLIER,
  PARRY_SLOWMO_SCALE,
  PICKUP_HOP_DURATION_SEC,
  PICKUP_HOP_PEAK_Y,
  PICKUP_VACUUM_MAX_SPEED,
  PICKUP_VACUUM_MIN_SPEED,
  PICKUP_VACUUM_RADIUS,
  PLAYER_MAX_ARMOR,
  PLAYER_MAX_HP,
  PLAYER_RADIUS,
  PLAYER_START_POS,
  SENTINEL_SHRINE_POS,
  SHIELD_GUARD_BREAK_SEC,
  SHIELD_MAX_HP,
  SHIELD_REGEN_DELAY_SEC,
  SHIELD_THROW_EMBED_SEC,
  SHOTGUN_START_SHELLS,
  SPRINT_FOV_RAD,
  SPRINT_SPEED,
  START_LIFE_SIGILS,
  TOTAL_WAVES,
  WALK_SPEED,
  WAVE_SPAWNS,
  WEAPON_SWAP_CROSS_SEC,
  WEAPON_SWAP_VARIANT_SEC,
  WEAPON_WHEEL_TIME_SCALE,
  ZONE_1_HALF_W,
  ZONE_1_MAX_Z,
  ZONE_3_BASIN_FLOOR_Y,
  ZONE_3_HALF_W,
  ZONE_3_MIN_Z,
  ZONE_GATE_1_AUTO_OPEN_SEC,
  ZONE_GATE_1_Z,
  ZONE_GATE_2_Z,
} from "./constants.ts";
import { ENEMY_ARCHETYPES } from "./enemies.ts";
import { getParryWindowSec } from "./progression.ts";
import { EMPTY_FRAME_INPUT, HellbreakerSimulation } from "./simulation.ts";
import type { FrameInput, SimEvent } from "./types.ts";

function makeInput(overrides: Partial<FrameInput> = {}): FrameInput {
  return {
    ...EMPTY_FRAME_INPUT,
    ...overrides,
  };
}

function stepFrames(
  sim: HellbreakerSimulation,
  frames: number,
  dt: number,
  input: FrameInput = EMPTY_FRAME_INPUT,
): SimEvent[] {
  const all: SimEvent[] = [];
  for (let i = 0; i < frames; i += 1) {
    sim.step(dt, input);
    all.push(...sim.consumeEvents());
  }
  return all;
}

describe("HellbreakerSimulation", () => {
  describe("lifecycle, modes, determinism, retryWave & worldRevision", () => {
    it("starts in title mode with Wave 1 populated, supports startRun/resetRun/retryWave & caps events", () => {
      const sim = new HellbreakerSimulation();
      const s1 = sim.getSnapshot();

      expect(sim.getMode()).toBe("title");
      expect(s1.worldRevision).toBe(1);
      expect(s1.wave).toBe(1);
      expect(s1.totalWaves).toBe(TOTAL_WAVES);
      expect(s1.biomeMood).toBe("siege-rain");
      expect(s1.simMode).toBe("infantry");
      expect(s1.enemiesRemaining).toBe(WAVE_SPAWNS[0]?.length);
      expect(s1.player.hp).toBe(PLAYER_MAX_HP);
      expect(s1.player.shells).toBe(SHOTGUN_START_SHELLS);
      expect(s1.currencies.lifeSigils).toBe(START_LIFE_SIGILS);

      // Title advances visualClockSec without advancing combat elapsedSec
      sim.step(0.05, makeInput({ moveY: -1 }));
      const sTitle = sim.getSnapshot();
      expect(sTitle.visualClockSec).toBeCloseTo(0.05, 5);
      expect(sTitle.elapsedSec).toBe(0);
      expect(sTitle.player.z).toBe(s1.player.z);

      // Switching title -> playing emits wave-started once
      sim.setMode("playing");
      expect(sim.consumeEvents()).toContainEqual({
        kind: "wave-started",
        wave: 1,
        isBossWave: false,
        isAtlanWave: false,
      });

      // Paused mode ignores steps
      sim.setMode("paused");
      sim.step(0.05, makeInput({ moveY: -1 }));
      expect(sim.getSnapshot().visualClockSec).toBeCloseTo(0.05, 5);

      // Invalid dt safely ignored
      sim.setMode("playing");
      sim.step(0, EMPTY_FRAME_INPUT);
      sim.step(-0.1, EMPTY_FRAME_INPUT);
      sim.step(Number.NaN, EMPTY_FRAME_INPUT);
      expect(sim.getSnapshot().elapsedSec).toBe(0);

      // startRun increments worldRevision & starts Wave 1
      sim.startRun();
      const s2 = sim.getSnapshot();
      expect(s2.worldRevision).toBe(2);
      expect(s2.mode).toBe("playing");
      expect(sim.consumeEvents()).toContainEqual({
        kind: "wave-started",
        wave: 1,
        isBossWave: false,
        isAtlanWave: false,
      });

      // retryWave restores HP, enforces >= 40% ammo floor, preserves currencies/upgrades
      sim.grantCurrencies(120, 1, 0, 1);
      sim.setPlayerVitals(15, 0, 0, 10);
      sim.retryWave();
      const sRetry = sim.getSnapshot();
      expect(sRetry.worldRevision).toBe(3);
      expect(sRetry.player.hp).toBe(sRetry.player.maxHp);
      expect(sRetry.player.ammo.shells).toBeGreaterThanOrEqual(
        Math.ceil(sRetry.player.ammo.maxShells * 0.4),
      );
      expect(sRetry.currencies.gold).toBe(120);

      // Caps buffered events safely if consumeEvents is not called
      sim.clearEnemiesAndProjectiles();
      for (let i = 0; i < 80; i += 1) {
        sim.step(0.05, makeInput({ blockJustPressed: true, blockHeld: true }));
        sim.step(0.05, EMPTY_FRAME_INPUT);
      }
      const events = sim.consumeEvents();
      expect(events.length).toBeLessThanOrEqual(64);
      expect(sim.consumeEvents()).toEqual([]);
    });
  });

  describe("G1: iron-tank movement, auto-mantle, walkable battlements & heavy landings", () => {
    it("walks, auto-sprints with FOV kick, suppresses sprint while blocking, and forbids double-jump", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);

      stepFrames(sim, 25, 1 / 60, makeInput({ moveX: 1 }));
      let p = sim.getSnapshot().player;
      expect(p.sprinting).toBe(false);
      expect(Math.hypot(p.vx, p.vz)).toBeCloseTo(WALK_SPEED, 0);
      expect(p.cameraFovRad).toBeCloseTo(BASE_FOV_RAD, 3);

      const footstepEvents = stepFrames(sim, 40, 1 / 60, makeInput({ moveY: -1 }));
      p = sim.getSnapshot().player;
      expect(p.sprinting).toBe(true);
      expect(Math.hypot(p.vx, p.vz)).toBeCloseTo(SPRINT_SPEED, 0);
      expect(p.cameraFovRad).toBeGreaterThan(BASE_FOV_RAD + 0.04);
      expect(p.cameraFovRad).toBeLessThanOrEqual(SPRINT_FOV_RAD + 0.001);
      expect(footstepEvents.some((e) => e.kind === "player-footstep" && e.sprinting)).toBe(true);

      sim.step(1 / 60, makeInput({ moveY: -1, blockJustPressed: true, blockHeld: true }));
      stepFrames(sim, 30, 1 / 60, makeInput({ moveY: -1, blockHeld: true }));
      p = sim.getSnapshot().player;
      expect(p.sprinting).toBe(false);
      expect(Math.hypot(p.vx, p.vz)).toBeLessThan(WALK_SPEED);

      // Single jump, zero double-jump
      sim.step(1 / 60, EMPTY_FRAME_INPUT);
      sim.step(1 / 60, makeInput({ jumpJustPressed: true }));
      expect(sim.consumeEvents()).toContainEqual({ kind: "player-jump" });
      expect(sim.getSnapshot().player.grounded).toBe(false);

      stepFrames(sim, 10, 1 / 60);
      const vyMidairBefore = sim.getSnapshot().player.vy;
      sim.step(1 / 60, makeInput({ jumpJustPressed: true }));
      expect(sim.getSnapshot().player.vy).toBeLessThan(vyMidairBefore);

      const landEvents = stepFrames(sim, 45, 1 / 60);
      const normalLand = landEvents.find((e) => e.kind === "player-land");
      expect(normalLand?.kind === "player-land" && normalLand.heavy).toBe(false);
    });

    it("auto-mantles <= 1.8m onto step-ledges & 2.75m battlements, and drops organically into heavy landing shockwave", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();

      // ledge-nw is at (-12.5, -17.4), halfD=1.1 (front edge z=-16.3), height=1.45
      // Stand just south of ledge-nw facing -Z (yaw=Math.PI) and move forward
      sim.setPlayerPose(-12.5, 0, -15.6, Math.PI, 0);
      const mantle1 = stepFrames(sim, 8, 1 / 60, makeInput({ moveY: -1 }));
      expect(mantle1.some((e) => e.kind === "player-mantle")).toBe(true);
      expect(sim.getSnapshot().player.y).toBeCloseTo(1.45, 2);
      expect(sim.getSnapshot().player.grounded).toBe(true);

      // From ledge-nw (y=1.45), jump once & move toward battlement-nw (z=-20.5, halfD=2.0 -> edge z=-18.5, height=2.75)
      sim.step(1 / 60, makeInput({ moveY: -1, jumpJustPressed: true }));
      const mantle2 = [
        ...sim.consumeEvents(),
        ...stepFrames(sim, 17, 1 / 60, makeInput({ moveY: -1 })),
      ];
      expect(mantle2.some((e) => e.kind === "player-mantle")).toBe(true);
      expect(sim.getSnapshot().player.y).toBeCloseTo(2.75, 2);
      expect(sim.getSnapshot().player.grounded).toBe(true);

      // Stand on battlement-nw east flank (x=-8.5, clear of step-ledge) and drop 2.75m -> 0m organically (>= 11 m/s)!
      const impId = sim.spawnEnemy("imp-stalker", -8.5, -16.0);
      const knightId = sim.spawnEnemy("hell-knight", -6.8, -16.0);
      sim.setPlayerPose(-8.5, 2.75, -18.5, 0, 0); // south edge of battlement-nw facing +Z
      const dropEvents = [
        ...stepFrames(sim, 14, 1 / 60, makeInput({ moveY: -0.4 })),
        ...stepFrames(sim, 40, 1 / 60),
      ];
      const heavyLand = dropEvents.find((e) => e.kind === "player-land");
      expect(heavyLand?.kind === "player-land" && heavyLand.heavy).toBe(true);

      const snap = sim.getSnapshot();
      const imp = snap.enemies.find((e) => e.id === impId);
      const knight = snap.enemies.find((e) => e.id === knightId);
      expect(imp?.aiState).toBe("staggered");
      expect(imp?.staggerTimer).toBeGreaterThan(HEAVY_LANDING_STAGGER_SEC - 0.5);
      expect(imp?.hp).toBeLessThan(IMP_MAX_HP);
      expect(knight?.hp).toBeLessThan(ENEMY_ARCHETYPES["hell-knight"].maxHp);
    });

    it("clamps player to 3-zone arena perimeters and resolves pillar AABB collisions", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();

      // Zone 1 Viaduct outer bounds (+X and +Z)
      sim.setPlayerPose(50, 0, 80, 0, 0);
      let p = sim.getSnapshot().player;
      expect(p.x).toBeCloseTo(ZONE_1_HALF_W - PLAYER_RADIUS, 3);
      expect(p.z).toBeCloseTo(ZONE_1_MAX_Z - PLAYER_RADIUS, 3);

      // Zone 3 Sunken Boss Pit outer bounds (+X and -Z)
      sim.setPlayerPose(50, ZONE_3_BASIN_FLOOR_Y, -90, 0, 0);
      p = sim.getSnapshot().player;
      expect(p.x).toBeCloseTo(ZONE_3_HALF_W - PLAYER_RADIUS, 3);
      expect(p.z).toBeCloseTo(ZONE_3_MIN_Z + PLAYER_RADIUS, 3);
      expect(p.y).toBeCloseTo(ZONE_3_BASIN_FLOOR_Y, 3);

      const pillar = ARENA_OBSTACLES[0];
      expect(pillar).toBeDefined();
      if (!pillar) return;
      sim.setPlayerPose(pillar.x + 0.2, 0, pillar.z, 0, 0);
      p = sim.getSnapshot().player;
      const outsideX = Math.abs(p.x - pillar.x) >= pillar.halfW + PLAYER_RADIUS - 0.02;
      const outsideZ = Math.abs(p.z - pillar.z) >= pillar.halfD + PLAYER_RADIUS - 0.02;
      expect(outsideX || outsideZ).toBe(true);
    });
  });

  describe("G2: Shield Saw block, Guard Break, Green Parry, synergies & all 4 Shield Runes", () => {
    it("blocks frontal fire, takes rear damage, regens, triggers Guard Break, and supports block-to-recall", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.setPlayerVitals(100, 25, 14, 40);

      const raiseEv = stepFrames(
        sim,
        4,
        1 / 60,
        makeInput({ blockJustPressed: true, blockHeld: true }),
      );
      expect(raiseEv.some((e) => e.kind === "shield-raise")).toBe(true);
      expect(sim.getSnapshot().player.shieldState).toBe("blocking");

      // Frontal block
      sim.spawnProjectile("red-fire", 0, 1.3, 1.4, 0, 0, -14);
      const blockEv = stepFrames(sim, 8, 1 / 60, makeInput({ blockHeld: true }));
      expect(blockEv.some((e) => e.kind === "shield-block")).toBe(true);
      expect(sim.getSnapshot().player.hp).toBe(100);
      expect(sim.getSnapshot().player.shieldHp).toBe(40 - IMP_PROJECTILE_DAMAGE);

      // Rear hit bypasses frontal cone
      sim.spawnProjectile("red-fire", 0, 1.3, -1.2, 0, 0, 14);
      const rearEv = stepFrames(sim, 6, 1 / 60, makeInput({ blockHeld: true }));
      expect(rearEv.some((e) => e.kind === "player-damage")).toBe(true);
      expect(sim.getSnapshot().player.hp).toBeLessThan(100);

      // Regen after delay
      const hpBeforeRegen = sim.getSnapshot().player.shieldHp;
      stepFrames(sim, Math.ceil((SHIELD_REGEN_DELAY_SEC + 0.4) * 60), 1 / 60);
      expect(sim.getSnapshot().player.shieldHp).toBeGreaterThan(hpBeforeRegen);

      // Block-to-recall thrown shield
      sim.step(1 / 60, makeInput({ shieldThrowJustPressed: true }));
      stepFrames(sim, 5, 1 / 60);
      expect(sim.getSnapshot().thrownShield.active).toBe(true);
      sim.step(1 / 60, makeInput({ blockJustPressed: true, blockHeld: true }));
      expect(sim.getSnapshot().player.shieldState).toBe("recalling");
      stepFrames(sim, 30, 1 / 60);
      expect(sim.getSnapshot().player.shieldState).toBe("ready");

      // Guard Break & recovery
      sim.setPlayerVitals(100, 25, 14, 10);
      sim.step(1 / 60, makeInput({ blockJustPressed: true, blockHeld: true }));
      stepFrames(sim, 4, 1 / 60, makeInput({ blockHeld: true }));
      sim.spawnProjectile("red-fire", 0, 1.3, 1.2, 0, 0, -14);
      const breakEv = stepFrames(sim, 6, 1 / 60, makeInput({ blockHeld: true }));
      expect(breakEv).toContainEqual({ kind: "shield-block", absorbed: 10, guardBroken: true });
      expect(sim.getSnapshot().player.shieldState).toBe("guard-broken");

      stepFrames(sim, Math.ceil((SHIELD_GUARD_BREAK_SEC + 0.1) * 60), 1 / 60);
      expect(sim.getSnapshot().player.shieldState).toBe("ready");
      expect(sim.getSnapshot().player.shieldHp).toBeGreaterThan(0);
    });

    it("parries Green Hell Surge with slider window, refills melee + Chainshot/Impaler synergies, and procs all 4 Shield Runes", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);

      // Verify slider parry window tier 5 (0.40s) vs tier 1 (0.14s)
      sim.setSliders({ parryWindowTier: 5 });
      sim.step(1 / 60, makeInput({ blockJustPressed: true, blockHeld: true }));
      expect(sim.getSnapshot().player.parryWindowTimer).toBeCloseTo(getParryWindowSec(5), 2);
      stepFrames(sim, 30, 1 / 60);
      sim.setSliders({ parryWindowTier: 3 });

      // Spend 1 melee charge, spawn imp, parry green orb -> Ground Fissure rune proc + synergies!
      sim.step(1 / 60, makeInput({ meleeJustPressed: true }));
      expect(sim.getSnapshot().player.meleeCharges).toBe(MELEE_MAX_CHARGES - 1);
      const spikesBefore = sim.getSnapshot().player.ammo.spikes;
      sim.equipRune("ground-fissure");
      sim.spawnEnemy("imp-stalker", 0, 6);
      sim.spawnProjectile("green-surge", 0, 1.3, 1.3, 0, 0, -15);
      sim.step(1 / 60, makeInput({ blockJustPressed: true, blockHeld: true }));
      const ev1 = stepFrames(sim, 2, 1 / 60, makeInput({ blockHeld: true }));

      expect(ev1.some((e) => e.kind === "shield-parry" && e.reflected)).toBe(true);
      expect(ev1.some((e) => e.kind === "shield-rune-proc" && e.runeId === "ground-fissure")).toBe(
        true,
      );
      const snap = sim.getSnapshot();
      expect(snap.player.meleeCharges).toBe(MELEE_MAX_CHARGES);
      expect(snap.player.chainshotParryCharged).toBe(true);
      expect(snap.player.impalerEmpowered).toBe(true);
      expect(snap.player.ammo.spikes).toBe(Math.min(snap.player.ammo.maxSpikes, spikesBefore + 2));
      expect(snap.hazards.some((h) => h.kind === "fissure-burn")).toBe(true);
      expect(snap.hitstopTimer).toBeLessThanOrEqual(PARRY_HITSTOP_SEC);
      const reflected = snap.projectiles.find((pr) => pr.kind === "reflected-surge");
      expect(reflected?.damage).toBe(Math.round(IMP_PROJECTILE_DAMAGE * PARRY_REFLECT_MULTIPLIER));

      // Hitstop ends -> slow-mo scale applies
      stepFrames(sim, 5, 1 / 60);
      expect(sim.getSnapshot().timeScale).toBeCloseTo(PARRY_SLOWMO_SCALE, 2);

      // Test Holy Swarm rune
      sim.resetRun(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.equipRune("holy-swarm");
      sim.spawnEnemy("hell-knight", 0, 8);
      sim.spawnProjectile("green-surge", 0, 1.3, 1.3, 0, 0, -15);
      sim.step(1 / 60, makeInput({ blockJustPressed: true, blockHeld: true }));
      const evSwarm = stepFrames(sim, 3, 1 / 60, makeInput({ blockHeld: true }));
      expect(evSwarm.some((e) => e.kind === "shield-rune-proc" && e.runeId === "holy-swarm")).toBe(
        true,
      );
      expect(sim.getSnapshot().projectiles.some((pr) => pr.kind === "holy-dagger")).toBe(true);
      stepFrames(sim, 30, 1 / 60);

      // Test Auto Turret rune
      sim.resetRun(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.equipRune("auto-turret");
      const turretTarget = sim.spawnEnemy("imp-stalker", 0, 9);
      sim.spawnProjectile("green-surge", 0, 1.3, 1.3, 0, 0, -15);
      sim.step(1 / 60, makeInput({ blockJustPressed: true, blockHeld: true }));
      stepFrames(sim, 40, 1 / 60);
      expect(sim.getSnapshot().player.autoTurretTimer).toBeGreaterThan(0);
      const afterTurret = sim.getSnapshot().enemies.find((e) => e.id === turretTarget);
      expect(afterTurret === undefined || afterTurret.hp < IMP_MAX_HP).toBe(true);

      // Test Heaven Splitter rune (Shocked + AoE stun + VFX target matches nearest struck enemy)
      sim.resetRun(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.equipRune("heaven-splitter");
      const shockTarget = sim.spawnEnemy("hell-knight", 2.5, 8);
      sim.spawnProjectile("green-surge", 0, 1.3, 1.3, 0, 0, -15);
      sim.step(1 / 60, makeInput({ blockJustPressed: true, blockHeld: true }));
      const evSplit = stepFrames(sim, 3, 1 / 60, makeInput({ blockHeld: true }));
      const splitProc = evSplit.find(
        (e) => e.kind === "shield-rune-proc" && e.runeId === "heaven-splitter",
      );
      expect(splitProc).toBeDefined();
      const shockedKnight = sim.getSnapshot().enemies.find((e) => e.id === shockTarget);
      expect(shockedKnight).toBeDefined();
      expect(shockedKnight?.shockedTimer).toBeGreaterThan(0);
      expect(shockedKnight?.aiState).toBe("staggered");
      if (splitProc?.kind === "shield-rune-proc" && shockedKnight) {
        expect(splitProc.target.x).toBeCloseTo(shockedKnight.x, 1);
        expect(splitProc.target.y).toBeCloseTo(0.1, 2);
        expect(splitProc.target.z).toBeCloseTo(shockedKnight.z, 1);
      }
    });

    it("parries Heavy Hell Knight green melee for +2 melee refill and triggers Retaliation Shock upgrade", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.grantCurrencies(200, 2, 0);
      expect(sim.buyShrineUpgrade("shield-retaliation")).toBe(true);
      sim.setPlayerPose(0, 0, 0, 0, 0);

      // Drain 2 melee charges
      sim.step(1 / 60, makeInput({ meleeJustPressed: true }));
      stepFrames(sim, 20, 1 / 60);
      sim.step(1 / 60, makeInput({ meleeJustPressed: true }));
      expect(sim.getSnapshot().player.meleeCharges).toBe(1);

      const knightId = sim.spawnEnemy("hell-knight", 0, 2.2, "windup-green");
      const bystanderId = sim.spawnEnemy("imp-stalker", 2.5, 2.0);
      stepFrames(sim, 28, 1 / 60);
      sim.step(1 / 60, makeInput({ blockJustPressed: true, blockHeld: true }));
      const ev = stepFrames(sim, 12, 1 / 60, makeInput({ blockHeld: true }));

      expect(ev.some((e) => e.kind === "shield-parry" && !e.reflected && e.heavy)).toBe(true);
      expect(sim.getSnapshot().player.meleeCharges).toBe(3); // +2 heavy parry refill!
      expect(sim.getSnapshot().enemies.find((e) => e.id === knightId)?.aiState).toBe("staggered");
      const bystander = sim.getSnapshot().enemies.find((e) => e.id === bystanderId);
      expect(bystander === undefined || bystander.hp < IMP_MAX_HP).toBe(true);
    });

    it("alternates Hell Knight attacks between parryable windup-green cleave and unparryable windup-red lunge/fire burst", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.setPlayerVitals(100, 50, 14, SHIELD_MAX_HP);

      // 1st engagement opens with windup-green
      const knightId = sim.spawnEnemy("hell-knight", 0, 2.5, "advance");
      sim.step(1 / 60, EMPTY_FRAME_INPUT);
      expect(sim.getSnapshot().enemies.find((e) => e.id === knightId)?.aiState).toBe(
        "windup-green",
      );

      // Let 1st green attack complete + recover to advance, then back away to mid-range for 2nd attack -> windup-red!
      stepFrames(sim, 68, 1 / 60);
      const knightAfterFirst = sim.getSnapshot().enemies.find((e) => e.id === knightId);
      expect(knightAfterFirst).toBeDefined();
      sim.setPlayerPose(0, 0, (knightAfterFirst?.z ?? 0) - 6.8, 0, 0);
      sim.step(1 / 60, EMPTY_FRAME_INPUT);
      expect(sim.getSnapshot().enemies.find((e) => e.id === knightId)?.aiState).toBe("windup-red");

      // Completing mid-range windup-red fires KNIGHT_RED_PATTERN (3 red-fire projectiles)
      let firedRedBurst = false;
      for (let i = 0; i < 35; i += 1) {
        sim.step(1 / 60, EMPTY_FRAME_INPUT);
        if (sim.consumeEvents().some((e) => e.kind === "enemy-fireball")) {
          firedRedBurst = true;
          break;
        }
      }
      expect(firedRedBurst).toBe(true);
      expect(sim.getSnapshot().projectiles.filter((pr) => pr.kind === "red-fire").length).toBe(3);

      // Melee-range windup-red slam is unparryable (blocked instead of green-parried)
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.setPlayerVitals(100, 0, 14, SHIELD_MAX_HP);
      sim.spawnEnemy("hell-knight", 0, 2.2, "windup-red");
      stepFrames(sim, 28, 1 / 60);
      sim.step(1 / 60, makeInput({ blockJustPressed: true, blockHeld: true }));
      const redMeleeEv = stepFrames(sim, 12, 1 / 60, makeInput({ blockHeld: true }));
      expect(redMeleeEv.some((e) => e.kind === "shield-parry")).toBe(false);
      expect(redMeleeEv.some((e) => e.kind === "shield-block")).toBe(true);
    });

    it("reflected Green Hell Surge builds Vagary Champion boss stagger HUD and stagger-breaks in 3 parries", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);

      const bossId = sim.spawnEnemy("vagary-champion", 0, 8);
      sim.step(1 / 60, makeInput());
      const initialSnap = sim.getSnapshot();
      expect(initialSnap.boss.active).toBe(true);
      expect(initialSnap.boss.stagger).toBe(0);
      expect(initialSnap.boss.maxStagger).toBeGreaterThan(0);

      // 1st reflected Green Hell Surge chunks boss stagger and populates boss HUD stagger ratio immediately
      sim.spawnProjectile("green-surge", 0, 1.5, 1.4, 0, 0, -18, 26);
      sim.step(1 / 60, makeInput({ blockJustPressed: true, blockHeld: true }));
      stepFrames(sim, 30, 1 / 60);

      const snap1 = sim.getSnapshot();
      const boss1 = snap1.enemies.find((e) => e.id === bossId);
      expect(boss1).toBeDefined();
      expect(boss1?.stagger).toBeGreaterThan(0);
      expect(snap1.boss.stagger).toBe(boss1?.stagger);
      const staggerPct1 = snap1.boss.stagger / Math.max(1, snap1.boss.maxStagger);
      expect(staggerPct1).toBeGreaterThanOrEqual(0.3);

      // 2nd & 3rd reflected surges stagger-break the boss into Purple-Dazed state
      sim.spawnProjectile("reflected-surge", 0, 1.6, 2.0, 0, 0, 32, 50);
      stepFrames(sim, 20, 1 / 60);
      const boss2 = sim.getSnapshot().enemies.find((e) => e.id === bossId);
      expect(boss2?.stagger).toBeGreaterThan(boss1?.stagger ?? 0);

      sim.spawnProjectile("reflected-surge", 0, 1.6, 2.0, 0, 0, 32, 50);
      stepFrames(sim, 20, 1 / 60);
      const boss3 = sim.getSnapshot().enemies.find((e) => e.id === bossId);
      expect(boss3?.aiState).toBe("dazed");
      expect(boss3?.stagger).toBe(0);

      // Non-boss Heavy also builds +50 stagger on reflected surge impact
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      const knightId = sim.spawnEnemy("hell-knight", 0, 6);
      sim.spawnProjectile("reflected-surge", 0, 1.4, 2.0, 0, 0, 32, 30);
      stepFrames(sim, 20, 1 / 60);
      const knight = sim.getSnapshot().enemies.find((e) => e.id === knightId);
      expect(knight?.stagger).toBe(50);
    });
  });

  describe("G3: Shield Throw & Shield Charge (barricade shatter caches, fodder obliteration & AoE)", () => {
    it("cleaves fodder, embeds 2.5s in Heavy / 1.5s in Boss, and recalls on pillar hit", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);

      sim.spawnEnemy("imp-stalker", 0, 6);
      sim.spawnEnemy("imp-stalker", 0, 11);
      sim.step(1 / 60, makeInput({ shieldThrowJustPressed: true }));
      const cleaveEv = stepFrames(sim, 110, 1 / 60);
      expect(cleaveEv.some((e) => e.kind === "shield-catch")).toBe(true);
      expect(sim.getSnapshot().enemiesKilled).toBe(2);

      // Embed 2.5s into Hell Knight + grind damage + manual recall
      const knightId = sim.spawnEnemy("hell-knight", 0, 6);
      sim.step(1 / 60, makeInput({ shieldThrowJustPressed: true }));
      const embedEv = stepFrames(sim, 20, 1 / 60);
      expect(embedEv.some((e) => e.kind === "shield-embed")).toBe(true);
      expect(sim.getSnapshot().thrownShield.embedTimer).toBeLessThanOrEqual(SHIELD_THROW_EMBED_SEC);
      expect(sim.getSnapshot().thrownShield.embedTimer).toBeGreaterThan(2.0);
      sim.step(1 / 60, makeInput({ shieldThrowJustPressed: true }));
      stepFrames(sim, 30, 1 / 60);
      expect(sim.getSnapshot().player.shieldState).toBe("ready");
      expect(sim.getSnapshot().enemies.find((e) => e.id === knightId)?.aiState).not.toBe(
        "embedded",
      );

      // Embed 1.5s into Vagary Boss
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.spawnEnemy("vagary-champion", 0, 7);
      sim.step(1 / 60, makeInput({ shieldThrowJustPressed: true }));
      stepFrames(sim, 20, 1 / 60);
      expect(sim.getSnapshot().thrownShield.embedTimer).toBeLessThanOrEqual(1.5);
      expect(sim.getSnapshot().thrownShield.embedTimer).toBeGreaterThan(1.0);

      // Pillar hit recalls immediately
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(9.5, 0, 4, 0, 0);
      sim.step(1 / 60, makeInput({ shieldThrowJustPressed: true }));
      const pillarEv = stepFrames(sim, 40, 1 / 60);
      expect(pillarEv.some((e) => e.kind === "shield-catch")).toBe(true);
    });

    it("executes Shield Charge: instant-kills fodder, slams heavy with 4.5m AoE stagger, and shatters destructible barricades for caches", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);

      // Place fodder in path + heavy behind + bystander within 4.5m
      sim.spawnEnemy("imp-stalker", 0, 4);
      const knightId = sim.spawnEnemy("hell-knight", 0, 9);
      const sideId = sim.spawnEnemy("imp-stalker", 3.0, 9);

      sim.step(1 / 60, makeInput({ shieldChargeJustPressed: true }));
      expect(sim.getSnapshot().player.shieldState).toBe("charging");
      const chargeEv = stepFrames(sim, 35, 1 / 60);

      expect(chargeEv.some((e) => e.kind === "shield-charge-start")).toBe(true);
      expect(chargeEv.some((e) => e.kind === "shield-charge-impact" && !e.brokeBarricade)).toBe(
        true,
      );
      expect(sim.getSnapshot().enemiesKilled).toBeGreaterThanOrEqual(1);
      expect(sim.getSnapshot().enemies.find((e) => e.id === knightId)?.aiState).toBe("staggered");
      const side = sim.getSnapshot().enemies.find((e) => e.id === sideId);
      expect(side === undefined || side.aiState === "staggered").toBe(true);

      // Shatter destructible barricade-n (0, -16.8 -> ruby cache) and barricade-e (17.5, 0 -> life-sigil cache)
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, -13, Math.PI, 0); // facing -Z toward barricade-n
      sim.triggerShieldCharge();
      const barEv1 = stepFrames(sim, 25, 1 / 60);
      expect(
        barEv1.some((e) => e.kind === "barricade-shatter" && e.obstacleId === "barricade-n"),
      ).toBe(true);
      expect(sim.getSnapshot().brokenObstacleIds).toContain("barricade-n");
      expect(
        sim.getSnapshot().currencies.rubies >= 1 ||
          sim.getSnapshot().pickups.some((pk) => pk.kind === "ruby"),
      ).toBe(true);

      // Shatter barricade-e for life-sigil cache
      const sigilsBefore = sim.getSnapshot().currencies.lifeSigils;
      sim.setPlayerPose(13.5, 0, 0, Math.PI / 2, 0); // facing +X toward barricade-e
      sim.triggerShieldCharge();
      const barEv2 = stepFrames(sim, 25, 1 / 60);
      expect(
        barEv2.some((e) => e.kind === "barricade-shatter" && e.obstacleId === "barricade-e"),
      ).toBe(true);
      expect(
        sim.getSnapshot().currencies.lifeSigils > sigilsBefore ||
          sim.getSnapshot().pickups.some((pk) => pk.kind === "life-sigil"),
      ).toBe(true);
    });
  });

  describe("G4: Superheated Metal shatter, Plasma Overload domino chain & Pincushion detonation", () => {
    it("heats metal armor to Superheated and shatters it via Shield Throw for molten AoE", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);

      const knightId = sim.spawnEnemy("hell-knight", 0, 6);
      const nearbyId = sim.spawnEnemy("imp-stalker", 3.2, 6);
      sim.superheatEnemy(knightId);
      expect(sim.getSnapshot().enemies.find((e) => e.id === knightId)?.superheated).toBe(true);

      // Throw shield to shatter superheated armor!
      sim.step(1 / 60, makeInput({ shieldThrowJustPressed: true }));
      const ev = stepFrames(sim, 20, 1 / 60);
      expect(ev.some((e) => e.kind === "armor-shatter")).toBe(true);
      const knightAfter = sim.getSnapshot().enemies.find((e) => e.id === knightId);
      expect(knightAfter?.metalArmor).toBe(0);
      expect(knightAfter?.superheated).toBe(false);
      // Nearby fodder obliterated by 180-dmg molten shrapnel AoE!
      expect(sim.getSnapshot().enemies.find((e) => e.id === nearbyId)).toBeUndefined();
    });

    it("overloads Blue Energy Shield with Accelerator/Cycler triggering electric domino chain & Shocked", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.equipWeapon("accelerator", true);

      const trooper1 = sim.spawnEnemy("shield-soldier-energy", 0, 6);
      const trooper2 = sim.spawnEnemy("shield-soldier-energy", 3.0, 6);

      const events: SimEvent[] = [];
      for (let i = 0; i < 45; i += 1) {
        sim.step(1 / 60, makeInput({ fireHeld: true, fireJustPressed: i === 0 }));
        events.push(...sim.consumeEvents());
      }

      const overloads = events.filter((e) => e.kind === "plasma-overload");
      // Domino chain detonates BOTH energy-shielded troopers!
      expect(overloads.length).toBeGreaterThanOrEqual(2);
      const t1 = sim.getSnapshot().enemies.find((e) => e.id === trooper1);
      const t2 = sim.getSnapshot().enemies.find((e) => e.id === trooper2);
      expect(t1 === undefined || t1.energyShield === 0).toBe(true);
      expect(t2 === undefined || t2.energyShield === 0).toBe(true);
    });

    it("stacks Shredder Pincushion spikes and detonates them via Shield Throw", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.equipWeapon("shredder", true);

      const knightId = sim.spawnEnemy("hell-knight", 0, 6);
      stepFrames(sim, 35, 1 / 60, makeInput({ fireHeld: true, fireJustPressed: true }));
      const knightSpiked = sim.getSnapshot().enemies.find((e) => e.id === knightId);
      expect(knightSpiked?.embeddedSpikes).toBeGreaterThanOrEqual(3);

      // Shield Throw detonates embedded spikes!
      sim.step(1 / 60, makeInput({ shieldThrowJustPressed: true }));
      const ev = stepFrames(sim, 20, 1 / 60);
      expect(ev.some((e) => e.kind === "pincushion-detonate")).toBe(true);
      expect(sim.getSnapshot().enemies.find((e) => e.id === knightId)?.embeddedSpikes).toBe(0);
    });
  });

  describe("G5: All 8 firearms, swap cadence, 0.15x Weapon Wheel & weapon traits", () => {
    it("switches via direct slots, variant toggle, quick swap, and 0.15x Weapon Wheel with swap cadence", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();

      // Variant switch: combat-shotgun -> super-shotgun (0.32s)
      sim.step(1 / 60, makeInput({ variantSwitchJustPressed: true }));
      expect(sim.getSnapshot().player.equippedWeapon).toBe("super-shotgun");
      expect(sim.getSnapshot().player.weaponSwapDuration).toBe(WEAPON_SWAP_VARIANT_SEC);

      // Direct slot 2 -> shredder (cross-class 0.38s)
      sim.step(1 / 60, makeInput({ directWeaponSlot: 2 }));
      expect(sim.getSnapshot().player.equippedWeapon).toBe("shredder");
      expect(sim.getSnapshot().player.weaponSwapDuration).toBe(WEAPON_SWAP_CROSS_SEC);

      // Quick swap back to previousWeapon (super-shotgun)
      sim.step(1 / 60, makeInput({ weaponSwapJustPressed: true }));
      expect(sim.getSnapshot().player.equippedWeapon).toBe("super-shotgun");

      // Hold Weapon Wheel -> 0.15x slow-mo
      sim.step(1 / 60, makeInput({ weaponWheelHeld: true }));
      expect(sim.getSnapshot().weaponWheelOpen).toBe(true);
      expect(sim.getSnapshot().timeScale).toBeCloseTo(WEAPON_WHEEL_TIME_SCALE, 3);

      // Select weapon from wheel -> equips & closes wheel
      sim.step(1 / 60, makeInput({ weaponWheelSelect: "bfc" }));
      expect(sim.getSnapshot().weaponWheelOpen).toBe(false);
      expect(sim.getSnapshot().player.equippedWeapon).toBe("bfc");
    });

    it("fires Combat Shotgun, Super Shotgun, Impaler (2x headshot + melee refill), Cycler (Shock), Chainshot (free parry charge), and BFC (tendril + blast)", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.grantCurrencies(200, 0, 0);
      sim.buyShrineUpgrade("shotgun-blast");
      sim.setPlayerPose(0, 0, 0, 0, 0);

      // Combat Shotgun + Blast Furnace AoE + burning kill armor drop
      sim.spawnEnemy("imp-stalker", 0, 4.5);
      sim.spawnEnemy("imp-stalker", 2.0, 4.5);
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      const evSg = sim.consumeEvents();
      expect(
        evSg.some((e) => e.kind === "weapon-fire" && e.weaponId === "combat-shotgun" && e.hit),
      ).toBe(true);
      expect(sim.getSnapshot().pickups.some((pk) => pk.kind === "armor")).toBe(true);

      // Dry-fire when shells = 0
      sim.setPlayerVitals(100, 25, 0, SHIELD_MAX_HP);
      stepFrames(sim, 45, 1 / 60);
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      expect(sim.consumeEvents()).toContainEqual({
        kind: "weapon-dry",
        weaponId: "combat-shotgun",
      });

      // Super Shotgun (consumes 2 shells)
      sim.setPlayerVitals(100, 25, 10, SHIELD_MAX_HP);
      sim.equipWeapon("super-shotgun", true);
      stepFrames(sim, 20, 1 / 60);
      sim.spawnEnemy("imp-stalker", 0, 4.0);
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      expect(sim.getSnapshot().player.ammo.shells).toBe(8);

      // Impaler headshot refills +1 melee charge!
      sim.clearEnemiesAndProjectiles();
      sim.equipWeapon("impaler", true);
      sim.step(1 / 60, makeInput({ meleeJustPressed: true }));
      expect(sim.getSnapshot().player.meleeCharges).toBe(2);
      stepFrames(sim, 50, 1 / 60);
      sim.setPlayerPose(0, 0, 0, 0, 0);
      // Imp height=1.85 -> eye height 1.65 hits >= 0.75 * 1.85 = 1.3875 -> headshot!
      sim.spawnEnemy("imp-stalker", 0, 6);
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      const evImp = sim.consumeEvents();
      expect(
        evImp.some((e) => e.kind === "weapon-fire" && e.weaponId === "impaler" && e.headshot),
      ).toBe(true);
      expect(sim.getSnapshot().player.meleeCharges).toBe(3);

      // Cycler applies Shocked
      sim.clearEnemiesAndProjectiles();
      sim.equipWeapon("cycler", true);
      stepFrames(sim, 50, 1 / 60);
      const cycTarget = sim.spawnEnemy("hell-knight", 0, 6);
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      expect(
        sim.getSnapshot().enemies.find((e) => e.id === cycTarget)?.shockedTimer,
      ).toBeGreaterThan(0);

      // Chainshot hold-charge shatters superheated armor
      sim.clearEnemiesAndProjectiles();
      sim.equipWeapon("chainshot", true);
      stepFrames(sim, 30, 1 / 60);
      const csTarget = sim.spawnEnemy("hell-knight", 0, 8);
      sim.superheatEnemy(csTarget);
      // Hold fire for ~1s to build full charge & auto-fire
      const csEv = stepFrames(sim, 75, 1 / 60, makeInput({ fireHeld: true }));
      expect(
        csEv.some((e) => e.kind === "weapon-fire" && e.weaponId === "chainshot" && e.charged),
      ).toBe(true);
      expect(csEv.some((e) => e.kind === "armor-shatter")).toBe(true);

      // BFC room-clearing arcane bolt + tendrils
      sim.clearEnemiesAndProjectiles();
      sim.equipWeapon("bfc", true);
      const killedBeforeBfc = sim.getSnapshot().enemiesKilled;
      sim.spawnEnemy("hell-knight", 0, 9);
      sim.spawnEnemy("imp-stalker", 3.5, 9);
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      stepFrames(sim, 40, 1 / 60);
      expect(sim.getSnapshot().enemiesKilled).toBeGreaterThanOrEqual(killedBeforeBfc + 2);
    });
  });

  describe("G6 & G7: 3 Charge Melees, Universal Ammo & First-Person Glory Strikes", () => {
    it("runs Gauntlet combo, Iron Flail armor shatter + armor drops, Dreadmace AoE + health/ammo, and passive recharge", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.setPlayerVitals(100, 10, 0, SHIELD_MAX_HP);

      const knightId = sim.spawnEnemy("hell-knight", 0, 2.4);

      // Gauntlet hit 1 -> universal-ammo pickup -> refills shells!
      sim.step(1 / 60, makeInput({ meleeJustPressed: true }));
      const ev1 = sim.consumeEvents();
      expect(
        ev1.some(
          (e) => e.kind === "melee-swing" && e.meleeId === "gauntlet" && e.comboStep === 1 && e.hit,
        ),
      ).toBe(true);
      expect(
        sim.getSnapshot().pickups.some((pk) => pk.kind === "universal-ammo") ||
          ev1.some((e) => e.kind === "pickup-collected" && e.pickupKind === "universal-ammo"),
      ).toBe(true);
      stepFrames(sim, 22, 1 / 60);
      expect(sim.getSnapshot().player.shells).toBeGreaterThan(0);

      // Flail shatters superheated armor & drops Armor shards
      const armorBeforeFlail = sim.getSnapshot().player.armor;
      sim.equipMelee("flail");
      sim.superheatEnemy(knightId);
      sim.step(1 / 60, makeInput({ meleeJustPressed: true }));
      const flailEv = sim.consumeEvents();
      expect(flailEv.some((e) => e.kind === "melee-swing" && e.meleeId === "flail" && e.hit)).toBe(
        true,
      );
      expect(flailEv.some((e) => e.kind === "armor-shatter")).toBe(true);
      expect(
        sim.getSnapshot().player.armor > armorBeforeFlail ||
          sim.getSnapshot().pickups.some((pk) => pk.kind === "armor"),
      ).toBe(true);

      // Dreadmace colossal hit + health drop + 90ms hitstop
      sim.clearEnemiesAndProjectiles();
      sim.equipMelee("dreadmace");
      stepFrames(sim, 30, 1 / 60);
      sim.spawnEnemy("mancubus", 0, 3.0);
      sim.step(1 / 60, makeInput({ meleeJustPressed: true }));
      const maceEv = sim.consumeEvents();
      expect(
        maceEv.some((e) => e.kind === "melee-swing" && e.meleeId === "dreadmace" && e.hit),
      ).toBe(true);
      expect(sim.getSnapshot().hitstopTimer).toBeGreaterThanOrEqual(0.08);
      expect(sim.getSnapshot().pickups.some((pk) => pk.kind === "health")).toBe(true);

      // Passive recharge restores Gauntlet charge
      sim.clearEnemiesAndProjectiles();
      sim.equipMelee("gauntlet");
      sim.step(1 / 60, makeInput({ meleeJustPressed: true }));
      const chargesAfter = sim.getSnapshot().player.meleeCharges;
      stepFrames(sim, Math.ceil((MELEE_RECHARGE_SEC + 0.2) * 60), 1 / 60);
      expect(sim.getSnapshot().player.meleeCharges).toBe(chargesAfter + 1);
    });

    it("locks and executes First-Person Glory Strikes on Dazed foes with invulnerability & burst drops", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);

      const knightId = sim.spawnEnemy("hell-knight", 0, 4.0);
      sim.dazeEnemy(knightId);
      expect(sim.getSnapshot().player.gloryLockTargetId).toBe(knightId);

      // Execute via melee input (even with 0 melee charges!)
      sim.step(1 / 60, makeInput({ meleeJustPressed: true }));
      const ev = sim.consumeEvents();
      expect(ev.some((e) => e.kind === "glory-strike" && e.enemyKind === "hell-knight")).toBe(true);

      const snap = sim.getSnapshot();
      expect(snap.gloryStrikesCount).toBe(1);
      expect(snap.player.invulnTimer).toBeGreaterThan(0.2);
      expect(snap.player.gloryStrikeTimer).toBeGreaterThan(0);
      expect(snap.pickups.some((pk) => pk.kind === "health")).toBe(true);
      expect(snap.pickups.some((pk) => pk.kind === "universal-ammo")).toBe(true);
      expect(snap.enemies.find((e) => e.id === knightId)).toBeUndefined();

      // Advance lunge to completion
      stepFrames(sim, 30, 1 / 60);
      expect(sim.getSnapshot().player.gloryStrikeTimer).toBe(0);
    });
  });

  describe("G8 & G9: Leader Morale, 3-Phase Vagary Boss, Acid Pools, Sentinel Shrine, Essence & Life Sigils", () => {
    it("protects Leader Demon with Golden Morale Shield until warband dies, then drops Demonic Essence & Ruby", () => {
      const sim = new HellbreakerSimulation(true);
      sim.startLeaderWave();
      const s = sim.getSnapshot();
      expect(s.wave).toBe(3);
      expect(s.biomeMood).toBe("hell-citadel");
      const leader = s.enemies.find((e) => e.kind === "leader-demon");
      expect(leader?.moraleShieldActive).toBe(true);

      // Shooting Leader while Morale Shield is active deals 0 damage
      if (leader) {
        sim.setPlayerPose(leader.x, 0, leader.z - 4, 0, 0);
        sim.step(1 / 60, makeInput({ fireJustPressed: true }));
        const leaderAfter = sim.getSnapshot().enemies.find((e) => e.id === leader.id);
        expect(leaderAfter?.hp).toBe(leader.maxHp);
      }

      // Clear linked warband members using BFC -> Morale Shield breaks!
      sim.clearEnemiesAndProjectiles();
      const leaderId = sim.spawnEnemy("leader-demon", 0, 10, "advance", 1);
      sim.spawnEnemy("imp-stalker", 0, 4, "advance", 1);
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.equipWeapon("super-shotgun", true);
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      const ev = sim.consumeEvents();
      expect(ev.some((e) => e.kind === "morale-shield-broken")).toBe(true);
      expect(sim.getSnapshot().enemies.find((e) => e.id === leaderId)?.moraleShieldActive).toBe(
        false,
      );

      // Kill Leader -> drops demonic-essence & ruby; collecting Essence raises maxHp/maxArmor/maxAmmo!
      sim.superheatEnemy(leaderId);
      sim.equipWeapon("bfc", true);
      sim.setPlayerPose(0, 0, 4, 0, 0);
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      stepFrames(sim, 30, 1 / 60);
      // Finish remaining HP with Super Shotgun if Leader survived the BFC blast
      sim.equipWeapon("super-shotgun", true);
      for (let shot = 0; shot < 4; shot += 1) {
        const ldr = sim.getSnapshot().enemies.find((e) => e.id === leaderId);
        if (!ldr) break;
        sim.setPlayerPose(ldr.x, 0, ldr.z - 2.5, 0, 0);
        sim.step(1 / 60, makeInput({ fireJustPressed: true }));
        stepFrames(sim, 65, 1 / 60);
      }
      const essencePk = sim.getSnapshot().pickups.find((pk) => pk.kind === "demonic-essence");
      if (essencePk) {
        sim.setPlayerPose(essencePk.x, 0, essencePk.z, 0, 0);
        stepFrames(sim, 5, 1 / 60);
      }
      expect(sim.getSnapshot().currencies.essenceCount).toBeGreaterThanOrEqual(1);
      expect(sim.getSnapshot().player.maxHp).toBeGreaterThan(PLAYER_MAX_HP);
      expect(sim.getSnapshot().player.maxArmor).toBeGreaterThan(PLAYER_MAX_ARMOR);
    });

    it("runs 3-Phase Vagary Boss with Boss HUD bar, Acid Pool damage & anti-softlock fodder reinforcements", () => {
      const sim = new HellbreakerSimulation(true);
      sim.startBossShowcase();
      const sBoss = sim.getSnapshot();
      expect(sBoss.wave).toBe(4);
      expect(sBoss.biomeMood).toBe("boss-acid");
      expect(sBoss.boss.active).toBe(true);
      expect(sBoss.boss.name).toBe("VAGARY CHAMPION");
      expect(sBoss.hazards.some((h) => h.kind === "acid-pool")).toBe(true);

      // Standing in acid pool ticks player damage!
      const pool = sBoss.hazards[0];
      expect(pool).toBeDefined();
      if (pool) {
        sim.setPlayerPose(pool.x, 0, pool.z, 0, 0);
        const hpBefore = sim.getSnapshot().player.hp + sim.getSnapshot().player.armor;
        const acidEv = stepFrames(sim, 40, 1 / 60);
        expect(acidEv.some((e) => e.kind === "player-damage")).toBe(true);
        const hpAfter = sim.getSnapshot().player.hp + sim.getSnapshot().player.armor;
        expect(hpAfter).toBeLessThan(hpBefore);
      }

      // Acid-glob projectile spawns a new acid pool on ground impact
      sim.spawnProjectile("acid-glob", 5, 0.3, 5, 0, -5, 0, 18);
      const globEv = stepFrames(sim, 10, 1 / 60);
      expect(globEv.some((e) => e.kind === "acid-pool-spawn")).toBe(true);

      // Phase transition when Vagary drops below 66% HP (superheat shatter + BFC + Super Shotgun burst)
      const bossId = sBoss.boss.enemyId;
      expect(bossId).not.toBeNull();
      sim.equipWeapon("bfc", true);
      if (bossId !== null) {
        const b = sim.getSnapshot().enemies.find((e) => e.id === bossId);
        if (b) {
          sim.superheatEnemy(bossId);
          sim.setPlayerPose(b.x, 0, b.z + 5, Math.PI, 0);
          sim.step(1 / 60, makeInput({ fireJustPressed: true }));
          const shiftEv = stepFrames(sim, 30, 1 / 60);
          // Follow up with Super Shotgun shots to push below 66% HP into Phase 2
          sim.equipWeapon("super-shotgun", true);
          for (let s = 0; s < 3; s += 1) {
            const cur = sim.getSnapshot().enemies.find((e) => e.id === bossId);
            if (!cur || cur.bossPhase >= 2) break;
            sim.setPlayerPose(cur.x, 0, cur.z + 3.2, Math.PI, 0);
            sim.step(1 / 60, makeInput({ fireJustPressed: true }));
            shiftEv.push(...stepFrames(sim, 65, 1 / 60));
          }
          expect(shiftEv.some((e) => e.kind === "boss-phase-shift")).toBe(true);
        }
      }

      // Anti-softlock fodder reinforcement spawns Imps when fighting Boss alone with low HP
      sim.clearEnemiesAndProjectiles();
      sim.spawnEnemy("vagary-champion", 0, -14);
      sim.setPlayerPose(0, 0, 14, Math.PI, 0);
      sim.setPlayerVitals(30, 0, 2, SHIELD_MAX_HP);
      stepFrames(sim, 660, 1 / 60); // > 10s elapsed
      expect(sim.getSnapshot().enemies.some((e) => e.kind === "imp-stalker")).toBe(true);
    });

    it("supports Sentinel Shrine proximity open, upgrade purchases & Life Sigil auto-revive", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.grantCurrencies(500, 5, 3, 1);

      // Proximity interact near Sentinel Shrine opens shrine mode
      sim.setPlayerPose(SENTINEL_SHRINE_POS.x, 0, SENTINEL_SHRINE_POS.z + 2.0, Math.PI, 0);
      expect(sim.getSnapshot().shrineNearPlayer).toBe(true);
      sim.step(1 / 60, makeInput({ interactJustPressed: true }));
      expect(sim.getMode()).toBe("shrine");

      // Purchase Shield Steadfast (+50 maxShieldHp) & Melee unlocks
      expect(sim.buyShrineUpgrade("shield-steadfast")).toBe(true);
      expect(sim.getSnapshot().player.maxShieldHp).toBe(SHIELD_MAX_HP + 50);
      expect(sim.buyShrineUpgrade("gauntlet-fourth-charge")).toBe(true);
      expect(sim.getSnapshot().player.maxMeleeCharges).toBe(4);
      expect(sim.buyShrineUpgrade("unlock-flail")).toBe(true);
      expect(sim.getSnapshot().player.equippedMelee).toBe("flail");
      expect(sim.buyShrineUpgrade("unlock-dreadmace")).toBe(true);
      expect(sim.getSnapshot().player.equippedMelee).toBe("dreadmace");
      expect(sim.buyShrineUpgrade("melee-capstone")).toBe(true);
      expect(sim.getSnapshot().player.maxMeleeCharges).toBe(2);
      // Duplicate purchase rejected
      expect(sim.buyShrineUpgrade("shield-steadfast")).toBe(false);

      sim.closeShrine();
      expect(sim.getMode()).toBe("playing");

      // Life Sigil auto-revive saves Slayer from lethal hit with knockback & invuln!
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.setPlayerVitals(5, 0, 14, SHIELD_MAX_HP);
      const knightId = sim.spawnEnemy("hell-knight", 0, 2.5);
      sim.spawnProjectile("red-fire", 0, 1.2, 0.2, 0, 0, -8, 30);
      const revEv = stepFrames(sim, 3, 1 / 60);

      expect(revEv.some((e) => e.kind === "life-sigil-revive" && e.remaining === 0)).toBe(true);
      expect(sim.getMode()).toBe("playing");
      expect(sim.getSnapshot().player.hp).toBe(Math.round(PLAYER_MAX_HP * 0.5));
      expect(sim.getSnapshot().player.invulnTimer).toBeGreaterThan(1.5);
      expect(sim.getSnapshot().enemies.find((e) => e.id === knightId)?.aiState).toBe("staggered");
    });
  });

  describe("G10: Live Difficulty Sliders & Wave 5 Playable Atlan Mech vs. Hell Titan Climax", () => {
    it("applies live Difficulty Sliders & presets immediately without reload", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();

      sim.applyDifficultyPreset("nightmare");
      expect(sim.getSnapshot().sliders.preset).toBe("nightmare");
      expect(sim.getSnapshot().sliders.gameSpeed).toBe(1.2);

      sim.changeSlider("gameSpeed", 2); // +0.2 -> 1.4
      expect(sim.getSnapshot().sliders.gameSpeed).toBe(1.4);
      expect(sim.getSnapshot().sliders.preset).toBe("custom");

      sim.step(1 / 60, EMPTY_FRAME_INPUT);
      expect(sim.getSnapshot().timeScale).toBeCloseTo(1.4, 2);
    });

    it("runs playable Atlan Mech vs. Hell Titan duel: 3-hit Punch (+15%), 280ms Perfect Dodge (+40%), Earth Stomp & 100% Finisher to Victory", () => {
      const sim = new HellbreakerSimulation(true);
      sim.startAtlanShowcase();

      const s0 = sim.getSnapshot();
      expect(s0.wave).toBe(5);
      expect(s0.simMode).toBe("atlan");
      expect(s0.biomeMood).toBe("atlan-warfront");
      expect(s0.atlan.active).toBe(true);
      expect(s0.boss.active).toBe(true);
      expect(s0.boss.isTitan).toBe(true);
      expect(sim.openShrine()).toBe(false); // Shrine unavailable in Atlan mode

      // Position near Hell Titan in Zone 3 Warfront and execute 3-hit Punch Combo (+15% per hit)
      sim.setPlayerPose(0, ZONE_3_BASIN_FLOOR_Y, -36, Math.PI, 0);
      const punchEv1 = stepFrames(sim, 1, 1 / 60, makeInput({ fireJustPressed: true }));
      expect(punchEv1.some((e) => e.kind === "atlan-punch" && e.comboStep === 1 && e.hit)).toBe(
        true,
      );
      expect(sim.getSnapshot().atlan.specialCharge).toBe(15);

      stepFrames(sim, 25, 1 / 60);
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      expect(sim.getSnapshot().atlan.specialCharge).toBe(30);

      // 280ms Perfect Dodge against Titan projectile fills +40% Finisher Meter!
      stepFrames(sim, 5, 1 / 60);
      sim.step(1 / 60, makeInput({ blockJustPressed: true }));
      const pAfterDodge1 = sim.getSnapshot().player;
      sim.spawnProjectile(
        "green-surge",
        pAfterDodge1.x,
        pAfterDodge1.y + 4.0,
        pAfterDodge1.z - 0.6,
        0,
        0,
        18,
        40,
      );
      const dodgeEv = stepFrames(sim, 3, 1 / 60);
      expect(dodgeEv.some((e) => e.kind === "atlan-perfect-dodge")).toBe(true);
      expect(sim.getSnapshot().atlan.specialCharge).toBe(70);

      // Second Perfect Dodge reaches 100% Finisher Ready!
      stepFrames(sim, 55, 1 / 60);
      sim.step(1 / 60, makeInput({ jumpJustPressed: true }));
      const pAfterDodge2 = sim.getSnapshot().player;
      sim.spawnProjectile(
        "red-fire",
        pAfterDodge2.x,
        pAfterDodge2.y + 4.0,
        pAfterDodge2.z - 0.6,
        0,
        0,
        18,
        40,
      );
      stepFrames(sim, 8, 1 / 60); // wait out 60ms parry hitstop
      expect(sim.getSnapshot().atlan.finisherReady).toBe(true);

      // Earth Stomp repairs Hull HP & staggers Titan
      sim.setPlayerVitals(700);
      sim.step(1 / 60, makeInput({ shieldThrowJustPressed: true }));
      const stompEv = sim.consumeEvents();
      expect(stompEv.some((e) => e.kind === "atlan-stomp")).toBe(true);
      expect(sim.getSnapshot().atlan.hullHp).toBeGreaterThan(700);

      // Execute 100% Palm Strike Finisher -> massive damage!
      stepFrames(sim, 10, 1 / 60);
      const hpBeforeFinisher = sim.getSnapshot().boss.hp;
      sim.step(1 / 60, makeInput({ variantSwitchJustPressed: true }));
      const finEv = sim.consumeEvents();
      expect(finEv.some((e) => e.kind === "atlan-finisher")).toBe(true);
      expect(sim.getSnapshot().boss.hp).toBeLessThan(hpBeforeFinisher - 400);

      // Finish off Titan -> Run Victory!
      while (sim.getMode() === "playing") {
        sim.setPlayerVitals(1000);
        sim.setPlayerPose(0, ZONE_3_BASIN_FLOOR_Y, -36, Math.PI, 0);
        sim.step(1 / 60, makeInput({ fireJustPressed: true }));
        stepFrames(sim, 25, 1 / 60);
      }
      expect(sim.getMode()).toBe("victory");
      expect(sim.getSnapshot().player.portraitMood).toBe("victory");
    });

    it("resets Atlan Finisher Meter and finisherReady when taking an unblocked hit", () => {
      const sim = new HellbreakerSimulation(true);
      sim.startAtlanShowcase();
      sim.setPlayerPose(
        ATLAN_PLAYER_START_POS.x,
        ATLAN_PLAYER_START_POS.y,
        ATLAN_PLAYER_START_POS.z,
        Math.PI,
        0,
      );

      // Build charge via two punches (+30%) + two perfect dodges (+80% -> capped at 100%)
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      stepFrames(sim, 25, 1 / 60);
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      stepFrames(sim, 5, 1 / 60);
      sim.step(1 / 60, makeInput({ blockJustPressed: true }));
      let p = sim.getSnapshot().player;
      sim.spawnProjectile("green-surge", p.x, p.y + 4.0, p.z - 0.6, 0, 0, 18, 40);
      stepFrames(sim, 8, 1 / 60);

      stepFrames(sim, 50, 1 / 60);
      sim.step(1 / 60, makeInput({ jumpJustPressed: true }));
      p = sim.getSnapshot().player;
      sim.spawnProjectile("red-fire", p.x, p.y + 4.0, p.z - 0.6, 0, 0, 18, 40);
      stepFrames(sim, 8, 1 / 60);
      expect(sim.getSnapshot().atlan.specialCharge).toBe(100);
      expect(sim.getSnapshot().atlan.finisherReady).toBe(true);

      // Let dodge window expire, then take an unblocked hit -> meter resets to 0
      stepFrames(sim, 30, 1 / 60);
      const hullBefore = sim.getSnapshot().atlan.hullHp;
      p = sim.getSnapshot().player;
      sim.spawnProjectile("red-fire", p.x, p.y + 4.0, p.z - 0.5, 0, 0, 18, 40);
      const hitEv = stepFrames(sim, 5, 1 / 60);
      expect(hitEv.some((e) => e.kind === "player-damage")).toBe(true);
      const afterHit = sim.getSnapshot().atlan;
      expect(afterHit.hullHp).toBeLessThan(hullBefore);
      expect(afterHit.specialCharge).toBe(0);
      expect(afterHit.finisherReady).toBe(false);
    });
  });

  describe("zero-alloc live view, post-death guards, portrait moods & debug showcases", () => {
    it("reuses the same SimSnapshot reference in getLiveView() and EMPTY_EVENTS when empty", () => {
      const sim = new HellbreakerSimulation(true);
      sim.consumeEvents();
      const emptyA = sim.consumeEvents();
      const emptyB = sim.consumeEvents();
      expect(emptyA).toBe(emptyB);
      expect(emptyA).toHaveLength(0);

      const live1 = sim.getLiveView();
      const clonedBefore = sim.getSnapshot();
      expect(live1.worldRevision).toBe(clonedBefore.worldRevision);

      stepFrames(sim, 10, 1 / 60, makeInput({ moveY: -1 }));
      const live2 = sim.getLiveView();
      expect(live2).toBe(live1);
      expect(live2.elapsedSec).toBeGreaterThan(0);
      expect(clonedBefore.elapsedSec).toBe(0);

      sim.resetRun(true);
      expect(sim.getLiveView()).toBe(live1);
    });

    it("prevents duplicate run-defeat events and health pickup collection on fatal enemy-melee and projectile frames", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.grantCurrencies(0, 0, 0, 0); // 0 Life Sigils so lethal hit causes Defeat
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.setPlayerVitals(20, 0, 14, SHIELD_MAX_HP);
      sim.spawnEnemy("imp-stalker", 0, 3.0);
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      const healthPickup = sim.getSnapshot().pickups.find((pk) => pk.kind === "health");
      expect(healthPickup).toBeDefined();
      if (!healthPickup) return;

      sim.setPlayerPose(healthPickup.x, 0, healthPickup.z, 0, 0);
      sim.spawnEnemy("hell-knight", healthPickup.x, healthPickup.z + 1.8, "windup-green");
      sim.setPlayerVitals(PLAYER_MAX_HP, 0, 14, SHIELD_MAX_HP);
      stepFrames(sim, 32, 1 / 60);

      sim.setPlayerVitals(10, 0, 14, SHIELD_MAX_HP);
      sim.spawnProjectile("red-fire", healthPickup.x, 1.2, healthPickup.z + 0.1, 0, 0, -5);
      sim.consumeEvents();

      sim.step(1 / 30, EMPTY_FRAME_INPUT);
      const fatalEvents = sim.consumeEvents();
      expect(sim.getMode()).toBe("defeat");
      expect(sim.getSnapshot().player.hp).toBe(0);
      expect(fatalEvents.filter((e) => e.kind === "run-defeat")).toHaveLength(1);
      expect(fatalEvents.filter((e) => e.kind === "player-damage")).toHaveLength(1);
      expect(fatalEvents.some((e) => e.kind === "pickup-collected")).toBe(false);

      // Fatal projectile frame guard
      sim.resetRun(true);
      sim.clearEnemiesAndProjectiles();
      sim.grantCurrencies(0, 0, 0, 0);
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.setPlayerVitals(20, 0, 14, SHIELD_MAX_HP);
      sim.spawnEnemy("imp-stalker", 0, 2.0);
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      const pk2 = sim.getSnapshot().pickups.find((pk) => pk.kind === "health");
      expect(pk2).toBeDefined();
      if (!pk2) return;

      sim.setPlayerPose(pk2.x, 0, pk2.z, 0, 0);
      sim.setPlayerVitals(10, 0, 14, SHIELD_MAX_HP);
      sim.spawnProjectile("red-fire", pk2.x, 1.2, pk2.z + 0.1, 0, 0, -5);
      sim.consumeEvents();
      sim.step(1 / 60, EMPTY_FRAME_INPUT);
      const projFatal = sim.consumeEvents();
      expect(sim.getMode()).toBe("defeat");
      expect(projFatal.filter((e) => e.kind === "run-defeat")).toHaveLength(1);
      expect(projFatal.some((e) => e.kind === "pickup-collected")).toBe(false);
    });

    it("supports all portrait moods, embedded chest offset, and remaining debug showcase helpers", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();

      // Bruised (<50%) & Critical (<=25%) moods
      sim.setPlayerVitals(40);
      expect(sim.getSnapshot().player.portraitMood).toBe("bruised");
      sim.setPlayerVitals(20);
      expect(sim.getSnapshot().player.portraitMood).toBe("critical");

      // Embedded chest offset along host.yaw
      const targetYaw = Math.atan2(4, 6);
      sim.setPlayerPose(0, 0, 0, targetYaw, 0);
      const knightId = sim.spawnEnemy("hell-knight", 4, 6);
      sim.step(1 / 60, makeInput({ shieldThrowJustPressed: true }));
      stepFrames(sim, 25, 1 / 60);
      const snap = sim.getSnapshot();
      const host = snap.enemies.find((e) => e.id === knightId);
      expect(host).toBeDefined();
      if (host) {
        const expectedDist = host.radius + 0.14;
        expect(snap.thrownShield.x).toBeCloseTo(host.x + Math.sin(host.yaw) * expectedDist, 3);
        expect(snap.thrownShield.z).toBeCloseTo(host.z + Math.cos(host.yaw) * expectedDist, 3);
      }

      // triggerParryShowcase, triggerGloryStrike, setWeaponWheelOpen, resetVisualPhase, forceWave, forceOutcome
      sim.triggerParryShowcase();
      expect(sim.getSnapshot().player.portraitMood).toBe("parry");
      expect(sim.consumeEvents().some((e) => e.kind === "shield-parry")).toBe(true);

      sim.setWeaponWheelOpen(true);
      expect(sim.getSnapshot().weaponWheelOpen).toBe(true);
      sim.setWeaponWheelOpen(false);

      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      const dazedId = sim.spawnEnemy("hell-knight", 0, 3.5);
      sim.dazeEnemy(dazedId);
      expect(sim.triggerGloryStrike()).toBe(true);
      expect(sim.triggerGloryStrike()).toBe(false); // no remaining dazed target

      sim.forceWave(2);
      expect(sim.getSnapshot().wave).toBe(2);
      stepFrames(sim, 8, 1 / 60, makeInput({ moveY: -1 }));
      sim.resetVisualPhase();
      expect(sim.getSnapshot().visualClockSec).toBe(0);
      expect(sim.getSnapshot().player.stridePhase).toBe(0);

      sim.forceOutcome("victory");
      expect(sim.getMode()).toBe("victory");
      sim.forceOutcome("defeat");
      expect(sim.getMode()).toBe("defeat");

      // Boss Glory Strike chunk (> 25% HP survives chunk & staggers) + Atlan defeat / Rocket Punch
      sim.resetRun(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      const bossId = sim.spawnEnemy("vagary-champion", 0, 3.8);
      sim.dazeEnemy(bossId);
      expect(sim.triggerGloryStrike()).toBe(true);
      const bossAfterChunk = sim.getSnapshot().enemies.find((e) => e.id === bossId);
      expect(bossAfterChunk).toBeDefined();
      expect(bossAfterChunk?.hp).toBeLessThan(bossAfterChunk?.maxHp ?? 0);

      // Atlan Rocket Punch at >= 50% charge + Atlan defeat path
      sim.startAtlanShowcase();
      sim.setPlayerPose(0, ZONE_3_BASIN_FLOOR_Y, -36, Math.PI, 0);
      sim.step(1 / 60, makeInput({ blockJustPressed: true }));
      const pa = sim.getSnapshot().player;
      sim.spawnProjectile("green-surge", pa.x, pa.y + 4, pa.z - 0.5, 0, 0, 18, 40);
      stepFrames(sim, 8, 1 / 60); // 40% charge
      sim.step(1 / 60, makeInput({ fireJustPressed: true })); // +15% -> 55%
      stepFrames(sim, 8, 1 / 60);
      sim.step(1 / 60, makeInput({ variantSwitchJustPressed: true })); // Rocket Punch!
      expect(sim.consumeEvents().some((e) => e.kind === "atlan-finisher")).toBe(true);
      sim.setPlayerVitals(10);
      const pa2 = sim.getSnapshot().player;
      sim.spawnProjectile("red-fire", pa2.x, pa2.y + 4, pa2.z - 0.5, 0, 0, 18, 50);
      stepFrames(sim, 5, 1 / 60);
      expect(sim.getMode()).toBe("defeat");
      sim.forceOutcome("defeat");
      expect(sim.getSnapshot().atlan.hullHp).toBe(0);
    });
  });

  describe("3-Zone Gothic Siege Progression, Breach Gates & Sunken Boss Pit Ramp", () => {
    it("starts on Outer Rainy Viaduct behind closed Iron Siege Gate, arms breach on Wave 1 clear, and smashes into Courtyard via Shield Charge", () => {
      const sim = new HellbreakerSimulation(true);
      const liveRef = sim.getLiveView();
      expect(liveRef.activeZone).toBe("viaduct");
      expect(liveRef.zoneGate1Open).toBe(false);
      expect(liveRef.zoneGate2Open).toBe(false);
      expect(liveRef.zoneGate1Breachable).toBe(false);
      expect(liveRef.player.z).toBeCloseTo(PLAYER_START_POS.z, 3);

      // Cannot sprint north past closed Iron Siege Gate (z = +18)
      sim.setPlayerPose(0, 0, 20.5, Math.PI, 0);
      stepFrames(sim, 40, 1 / 60, makeInput({ moveY: -1 }));
      expect(sim.getLiveView().player.z).toBeGreaterThanOrEqual(
        ZONE_GATE_1_Z + PLAYER_RADIUS - 0.01,
      );
      expect(sim.getLiveView().activeZone).toBe("viaduct");

      // Clear Wave 1 enemies -> arms zoneGate1Breachable without immediately skipping to Wave 2
      sim.clearEnemiesAndProjectiles();
      sim.spawnEnemy("imp-stalker", 0, 22, "advance");
      sim.setPlayerPose(0, 0, 25.5, Math.PI, 0);
      sim.equipWeapon("super-shotgun", true);
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      stepFrames(sim, 2, 1 / 60);

      const armed = sim.getLiveView();
      expect(armed).toBe(liveRef); // zero-alloc live view preserved!
      expect(armed.wave).toBe(1);
      expect(armed.zoneGate1Open).toBe(false);
      expect(armed.zoneGate1Breachable).toBe(true);
      expect(armed.activeWaypoint?.label).toBe("BREACH IRON SIEGE GATE");

      // Shield Charge smashes through Gate 1 -> emits gate-breached (gate: 1), opens Gate 1, enters Courtyard & starts Wave 2!
      sim.setPlayerPose(0, 0, 21.5, Math.PI, 0);
      sim.step(1 / 60, makeInput({ shieldChargeJustPressed: true }));
      const breachEvents = stepFrames(sim, 20, 1 / 60);
      expect(breachEvents).toContainEqual({
        kind: "gate-breached",
        gate: 1,
        position: { x: 0, y: 1.5, z: ZONE_GATE_1_Z },
      });
      expect(breachEvents).toContainEqual({
        kind: "wave-started",
        wave: 2,
        isBossWave: false,
        isAtlanWave: false,
      });

      const afterBreach = sim.getSnapshot();
      expect(afterBreach.zoneGate1Open).toBe(true);
      expect(afterBreach.zoneGate1Breachable).toBe(false);
      expect(afterBreach.wave).toBe(2);
      expect(afterBreach.activeZone).toBe("courtyard");
      expect(afterBreach.player.z).toBeLessThan(ZONE_GATE_1_Z);
    });

    it("supports Gate 1 breach via Heavy Melee, Shotgun blast, Shield Throw, and anti-stall auto-open fallback", () => {
      // 1. Heavy Melee breach
      const simMelee = new HellbreakerSimulation(true);
      simMelee.clearEnemiesAndProjectiles();
      simMelee.spawnEnemy("imp-stalker", 0, 22, "advance");
      simMelee.setPlayerPose(0, 0, 25, Math.PI, 0);
      simMelee.equipWeapon("super-shotgun", true);
      simMelee.step(1 / 60, makeInput({ fireJustPressed: true }));
      stepFrames(simMelee, 2, 1 / 60);
      expect(simMelee.getSnapshot().zoneGate1Breachable).toBe(true);

      simMelee.setPlayerPose(0, 0, 21.0, Math.PI, 0);
      simMelee.step(1 / 60, makeInput({ meleeJustPressed: true }));
      const meleeEv = simMelee.consumeEvents();
      expect(meleeEv.some((e) => e.kind === "gate-breached" && e.gate === 1)).toBe(true);
      expect(simMelee.getSnapshot().wave).toBe(2);

      // 2. Shotgun blast breach
      const simFire = new HellbreakerSimulation(true);
      simFire.clearEnemiesAndProjectiles();
      simFire.spawnEnemy("imp-stalker", 0, 26, "advance");
      simFire.setPlayerPose(0, 0, 29, Math.PI, 0);
      simFire.equipWeapon("super-shotgun", true);
      simFire.step(1 / 60, makeInput({ fireJustPressed: true }));
      stepFrames(simFire, 65, 1 / 60);
      expect(simFire.getSnapshot().zoneGate1Breachable).toBe(true);
      simFire.step(1 / 60, makeInput({ fireJustPressed: true }));
      expect(simFire.consumeEvents().some((e) => e.kind === "gate-breached" && e.gate === 1)).toBe(
        true,
      );
      expect(simFire.getSnapshot().zoneGate1Open).toBe(true);

      // 2b. Shield Throw breach
      const simThrow = new HellbreakerSimulation(true);
      simThrow.clearEnemiesAndProjectiles();
      simThrow.spawnEnemy("imp-stalker", 0, 22, "advance");
      simThrow.setPlayerPose(0, 0, 25, Math.PI, 0);
      simThrow.equipWeapon("super-shotgun", true);
      simThrow.step(1 / 60, makeInput({ fireJustPressed: true }));
      stepFrames(simThrow, 2, 1 / 60);
      expect(simThrow.getSnapshot().zoneGate1Breachable).toBe(true);
      simThrow.step(1 / 60, makeInput({ shieldThrowJustPressed: true }));
      const throwEv = stepFrames(simThrow, 20, 1 / 60);
      expect(throwEv.some((e) => e.kind === "gate-breached" && e.gate === 1)).toBe(true);
      expect(simThrow.getSnapshot().zoneGate1Open).toBe(true);

      // 3. Anti-stall auto-open after ZONE_GATE_1_AUTO_OPEN_SEC
      const simAuto = new HellbreakerSimulation(true);
      simAuto.clearEnemiesAndProjectiles();
      simAuto.spawnEnemy("imp-stalker", 0, 34, "advance");
      simAuto.setPlayerPose(0, 0, 38, Math.PI, 0);
      simAuto.equipWeapon("super-shotgun", true);
      simAuto.step(1 / 60, makeInput({ fireJustPressed: true }));
      stepFrames(simAuto, 2, 1 / 60);
      expect(simAuto.getSnapshot().zoneGate1Breachable).toBe(true);
      const autoEv = stepFrames(simAuto, Math.ceil((ZONE_GATE_1_AUTO_OPEN_SEC + 0.2) * 60), 1 / 60);
      expect(autoEv.some((e) => e.kind === "gate-breached" && e.gate === 1)).toBe(true);
      expect(simAuto.getSnapshot().zoneGate1Open).toBe(true);
      expect(simAuto.getSnapshot().wave).toBe(2);
    });

    it("opens Gate 2 after Wave 3 Leader Demon and supports continuous -1.2m Sunken Boss Pit ramp physics", () => {
      const sim = new HellbreakerSimulation(true);
      sim.forceWave(3);
      expect(sim.getSnapshot().zoneGate1Open).toBe(true);
      expect(sim.getSnapshot().zoneGate2Open).toBe(false);
      expect(sim.getSnapshot().activeZone).toBe("courtyard");

      // Closed Gate 2 blocks movement at z = -22 + PLAYER_RADIUS
      sim.setPlayerPose(0, 0, -20.5, Math.PI, 0);
      stepFrames(sim, 30, 1 / 60, makeInput({ moveY: -1 }));
      expect(sim.getSnapshot().player.z).toBeGreaterThanOrEqual(
        ZONE_GATE_2_Z + PLAYER_RADIUS - 0.01,
      );

      // Clear Wave 3 -> opens Gate 2, emits gate-breached (gate: 2), spawns Wave 4 Vagary Champion in Zone 3 Boss Pit!
      sim.clearEnemiesAndProjectiles();
      sim.spawnEnemy("imp-stalker", 0, -10, "advance");
      sim.setPlayerPose(0, 0, -6, Math.PI, 0);
      sim.equipWeapon("super-shotgun", true);
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      const w4Ev = [...sim.consumeEvents(), ...stepFrames(sim, 2, 1 / 60)];
      expect(w4Ev).toContainEqual({
        kind: "gate-breached",
        gate: 2,
        position: { x: 0, y: 1.5, z: ZONE_GATE_2_Z },
      });
      expect(w4Ev).toContainEqual({
        kind: "wave-started",
        wave: 4,
        isBossWave: true,
        isAtlanWave: false,
      });

      const snapW4 = sim.getSnapshot();
      expect(snapW4.zoneGate2Open).toBe(true);
      expect(snapW4.wave).toBe(4);
      const vagary = snapW4.enemies.find((e) => e.kind === "vagary-champion");
      expect(vagary).toBeDefined();
      expect(vagary?.y).toBeCloseTo(ZONE_3_BASIN_FLOOR_Y, 4);

      // Walk smoothly down the stepped stone ramp (z = -21 -> -30) keeping grounded & descending to -1.2m
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, -21, Math.PI, 0);
      stepFrames(sim, 70, 1 / 60, makeInput({ moveY: -1 }));
      const inPit = sim.getSnapshot();
      expect(inPit.activeZone).toBe("citadel");
      expect(inPit.player.z).toBeLessThan(-28);
      expect(inPit.player.y).toBeCloseTo(ZONE_3_BASIN_FLOOR_Y, 3);
      expect(inPit.player.grounded).toBe(true);

      // Walk back up ramp to Courtyard (y = 0)
      sim.setPlayerPose(0, ZONE_3_BASIN_FLOOR_Y, -29, 0, 0);
      stepFrames(sim, 70, 1 / 60, makeInput({ moveY: -1 }));
      const backUp = sim.getSnapshot();
      expect(backUp.activeZone).toBe("courtyard");
      expect(backUp.player.y).toBeCloseTo(0, 3);
      expect(backUp.player.grounded).toBe(true);

      // Verify goToZone across all 4 zones + Boss Pit acid pool flush at -1.15m
      sim.goToZone("viaduct");
      expect(sim.getSnapshot().activeZone).toBe("viaduct");
      sim.goToZone("courtyard");
      expect(sim.getSnapshot().activeZone).toBe("courtyard");
      sim.goToZone("citadel");
      expect(sim.getSnapshot().activeZone).toBe("citadel");
      expect(sim.getSnapshot().player.z).toBeCloseTo(BOSS_PIT_PLAYER_START_POS.z, 2);
      expect(sim.getSnapshot().player.y).toBeCloseTo(ZONE_3_BASIN_FLOOR_Y, 3);
      sim.goToZone("warfront");
      expect(sim.getSnapshot().activeZone).toBe("warfront");
      expect(sim.getSnapshot().atlan.active).toBe(true);
    });
  });

  describe("Pickup physics, ground-pinned floorY, hop arc, vacuum magnetism & debug helpers", () => {
    it("spawns pickups grounded on floorY, hops along a parabolic arc, and settles cleanly", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 10, Math.PI, 0);
      sim.setPlayerVitals(PLAYER_MAX_HP, PLAYER_MAX_ARMOR, 14, SHIELD_MAX_HP);

      // Kill an imp far enough away (> PICKUP_VACUUM_RADIUS) so the drop hops and settles on floorY
      sim.spawnEnemy("imp-stalker", 0, 2, "advance");
      sim.equipWeapon("impaler", true);
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      const initialDrop = sim.getSnapshot().pickups.find((pk) => pk.kind === "gold");
      expect(initialDrop).toBeDefined();
      if (!initialDrop) return;
      expect(initialDrop.floorY).toBeCloseTo(0, 4);
      expect(initialDrop.vacuuming).toBe(false);

      // Halfway through PICKUP_HOP_DURATION_SEC, pickup rises near PICKUP_HOP_PEAK_Y while floorY stays 0
      stepFrames(sim, Math.round((PICKUP_HOP_DURATION_SEC * 0.5) / (1 / 60)), 1 / 60);
      const midHop = sim.getSnapshot().pickups.find((pk) => pk.id === initialDrop.id);
      expect(midHop).toBeDefined();
      expect(midHop?.floorY).toBeCloseTo(0, 4);
      expect(midHop?.y ?? 0).toBeGreaterThan(PICKUP_HOP_PEAK_Y * 0.85);

      // After PICKUP_HOP_DURATION_SEC, pickup settles back cleanly onto floorY
      stepFrames(sim, Math.ceil((PICKUP_HOP_DURATION_SEC * 0.65) / (1 / 60)), 1 / 60);
      const settled = sim.getSnapshot().pickups.find((pk) => pk.id === initialDrop.id);
      expect(settled).toBeDefined();
      expect(settled?.floorY).toBeCloseTo(0, 4);
      expect(settled?.y).toBeCloseTo(0, 4);
    });

    it("vacuums usable pickups within 5.0m faster than SPRINT_SPEED, lifts toward chest height, and emits position on collection", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.setPlayerVitals(40, 10, 10, SHIELD_MAX_HP);

      // Spawn a usable health pickup at 4.6m (within PICKUP_VACUUM_RADIUS=5.0m, outside old 3.5m)
      const hpId = sim.spawnPickupDebug("health", 0, 4.6);
      const before = sim.getSnapshot().pickups.find((pk) => pk.id === hpId);
      expect(before).toBeDefined();
      expect(before?.amount).toBe(25);
      expect(before?.spawnAge).toBe(PICKUP_HOP_DURATION_SEC);
      expect(before?.y).toBeCloseTo(0, 4);
      expect(before?.floorY).toBeCloseTo(0, 4);

      const dt = 1 / 60;
      sim.step(dt, EMPTY_FRAME_INPUT);
      const afterStep1 = sim.getSnapshot().pickups.find((pk) => pk.id === hpId);
      expect(afterStep1).toBeDefined();
      expect(afterStep1?.vacuuming).toBe(true);
      const step1DistMoved = (before?.z ?? 0) - (afterStep1?.z ?? 0);
      const step1Speed = step1DistMoved / dt;
      expect(step1Speed).toBeGreaterThanOrEqual(PICKUP_VACUUM_MIN_SPEED - 0.01);
      expect(step1Speed).toBeGreaterThan(SPRINT_SPEED);
      expect(step1Speed).toBeLessThanOrEqual(PICKUP_VACUUM_MAX_SPEED + 0.01);
      // Lifts above floorY toward player chest height while floorY stays grounded
      expect(afterStep1?.y ?? 0).toBeGreaterThan(0.05);
      expect(afterStep1?.floorY).toBeCloseTo(0, 4);

      // Step until collected and verify pickup-collected carries position
      const collectEv = stepFrames(sim, 25, dt);
      const collected = collectEv.find(
        (e) => e.kind === "pickup-collected" && e.pickupKind === "health",
      );
      expect(collected).toBeDefined();
      if (collected?.kind === "pickup-collected") {
        expect(collected.amount).toBe(25);
        expect(collected.position).toBeDefined();
        expect(Number.isFinite(collected.position?.x)).toBe(true);
        expect(Number.isFinite(collected.position?.y)).toBe(true);
        expect(Number.isFinite(collected.position?.z)).toBe(true);
      }

      // Unusable health pickup (full HP) does NOT vacuum even within PICKUP_VACUUM_RADIUS
      sim.setPlayerVitals(PLAYER_MAX_HP, PLAYER_MAX_ARMOR, 14, SHIELD_MAX_HP);
      const unusedId = sim.spawnPickupDebug("health", 0, 3.0);
      stepFrames(sim, 10, dt);
      const unused = sim.getSnapshot().pickups.find((pk) => pk.id === unusedId);
      expect(unused).toBeDefined();
      expect(unused?.vacuuming).toBe(false);
      expect(unused?.z).toBeCloseTo(3.0, 4);
      expect(PICKUP_VACUUM_RADIUS).toBe(5.0);
    });

    it("supports spawnPickupDebug defaults/overrides, clearPickups, emitShowcaseEvent, and resetVisualPhase settling", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.goToZone("citadel");

      const armorId = sim.spawnPickupDebug("armor", 2, -40);
      const shellsId = sim.spawnPickupDebug("shells", -2, -40);
      const ammoId = sim.spawnPickupDebug("universal-ammo", 4, -40);
      const goldId = sim.spawnPickupDebug("gold", -4, -40);
      const rubyId = sim.spawnPickupDebug("ruby", 6, -40);
      const customId = sim.spawnPickupDebug("gold", -6, -40, 123);

      const pks = sim.getSnapshot().pickups;
      expect(pks.find((pk) => pk.id === armorId)?.amount).toBe(15);
      expect(pks.find((pk) => pk.id === armorId)?.floorY).toBeCloseTo(ZONE_3_BASIN_FLOOR_Y, 4);
      expect(pks.find((pk) => pk.id === shellsId)?.amount).toBe(4);
      expect(pks.find((pk) => pk.id === ammoId)?.amount).toBe(35);
      expect(pks.find((pk) => pk.id === goldId)?.amount).toBe(50);
      expect(pks.find((pk) => pk.id === rubyId)?.amount).toBe(1);
      expect(pks.find((pk) => pk.id === customId)?.amount).toBe(123);

      sim.resetVisualPhase();
      for (const pk of sim.getSnapshot().pickups) {
        expect(pk.bobPhase).toBe(0);
        expect(pk.spawnAge).toBe(PICKUP_HOP_DURATION_SEC);
        expect(pk.y).toBeCloseTo(ZONE_3_BASIN_FLOOR_Y, 4);
        expect(pk.vacuuming).toBe(false);
      }

      sim.clearPickups();
      expect(sim.getSnapshot().pickups).toHaveLength(0);

      sim.emitShowcaseEvent({
        kind: "enemy-telegraph-red",
        enemyKind: "mancubus",
        position: { x: 1, y: 2, z: 3 },
        pan: 0.2,
      });
      expect(sim.consumeEvents()).toContainEqual({
        kind: "enemy-telegraph-red",
        enemyKind: "mancubus",
        position: { x: 1, y: 2, z: 3 },
        pan: 0.2,
      });
    });
  });

  describe("Enemy attack events, melee swings, projectile scaling & projectile-impact", () => {
    it("emits enemy-telegraph-red on windup-red and enriched enemy-fireball with scaled projectile radii", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 10, Math.PI, 0);

      // Ranged enemy (index 1 -> starts on red attackCycle = 1)
      sim.spawnEnemy("shield-soldier-energy", -4, -4, "advance");
      sim.spawnEnemy("mancubus", 4, -4, "advance");
      const rangedEv = stepFrames(sim, 160, 1 / 60);

      expect(
        rangedEv.some((e) => e.kind === "enemy-telegraph-red" && e.enemyKind === "mancubus"),
      ).toBe(true);

      const energyFire = rangedEv.find(
        (e) => e.kind === "enemy-fireball" && e.enemyKind === "shield-soldier-energy",
      );
      expect(energyFire).toBeDefined();
      if (energyFire?.kind === "enemy-fireball") {
        expect(energyFire.projectileKind).toBe("plasma-enemy");
        expect(typeof energyFire.isGreen).toBe("boolean");
      }

      // Verify Mancubus spawns 0.44m scaled projectiles
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 10, Math.PI, 0);
      sim.spawnEnemy("mancubus", 0, -4, "windup-red");
      const mancEv = stepFrames(sim, 50, 1 / 60);
      expect(
        mancEv.some(
          (e) =>
            e.kind === "enemy-fireball" &&
            e.enemyKind === "mancubus" &&
            e.isGreen === false &&
            e.projectileKind === "red-fire",
        ),
      ).toBe(true);
      const mancProjs = sim.getSnapshot().projectiles;
      expect(mancProjs.length).toBeGreaterThan(0);
      expect(mancProjs.every((pr) => pr.radius === 0.44)).toBe(true);

      // Hell Titan far ranged volley emits enemy-telegraph-red, enemy-fireball, and 0.72m projectiles
      sim.startAtlanShowcase();
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, ZONE_3_BASIN_FLOOR_Y, -24, Math.PI, 0);
      sim.spawnEnemy("hell-titan", 0, -52, "windup-red");
      const titanFarEv = stepFrames(sim, 60, 1 / 60);
      expect(
        titanFarEv.some(
          (e) =>
            e.kind === "enemy-fireball" &&
            e.enemyKind === "hell-titan" &&
            e.isGreen === false &&
            e.projectileKind === "red-fire",
        ),
      ).toBe(true);
      const titanProjs = sim.getSnapshot().projectiles;
      expect(titanProjs.length).toBe(5);
      expect(titanProjs.every((pr) => pr.radius === 0.72)).toBe(true);
    });

    it("emits enemy-melee-attack for Hell Knight (hit, miss, red, suppressed on parry) and Hell Titan (hit & dodged)", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.setPlayerVitals(100, 0, 14, SHIELD_MAX_HP);

      // 1. Hell Knight green melee HIT
      sim.spawnEnemy("hell-knight", 0, 2.2, "windup-green");
      const hitEv = stepFrames(sim, 40, 1 / 60);
      expect(
        hitEv.some(
          (e) =>
            e.kind === "enemy-melee-attack" && e.enemyKind === "hell-knight" && e.isGreen && e.hit,
        ),
      ).toBe(true);

      // 2. Hell Knight green melee CLOSE LUNGE MISS (player just outside meleeReach but within +2.5m)
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.spawnEnemy("hell-knight", 0, 6.2, "windup-green");
      const missEv = stepFrames(sim, 40, 1 / 60);
      expect(
        missEv.some(
          (e) =>
            e.kind === "enemy-melee-attack" && e.enemyKind === "hell-knight" && e.isGreen && !e.hit,
        ),
      ).toBe(true);

      // 3. Hell Knight green melee PARRIED suppresses enemy-melee-attack (pure emerald parry frame)
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.spawnEnemy("hell-knight", 0, 2.2, "windup-green");
      stepFrames(sim, 28, 1 / 60);
      sim.step(1 / 60, makeInput({ blockJustPressed: true, blockHeld: true }));
      const parryEv = stepFrames(sim, 12, 1 / 60, makeInput({ blockHeld: true }));
      expect(parryEv.some((e) => e.kind === "shield-parry")).toBe(true);
      expect(parryEv.some((e) => e.kind === "enemy-melee-attack")).toBe(false);

      // 4. Hell Knight red telegraph + red melee hit
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.setPlayerVitals(100, 50, 14, SHIELD_MAX_HP);
      sim.spawnEnemy("hell-knight", 0, 2.5, "advance");
      // First cycle is green (0.55s windup + 0.45s attack = 60 frames); second cycle triggers windup-red + red melee hit!
      const redCycleEv = stepFrames(sim, 110, 1 / 60);
      expect(
        redCycleEv.some((e) => e.kind === "enemy-telegraph-red" && e.enemyKind === "hell-knight"),
      ).toBe(true);
      expect(
        redCycleEv.some(
          (e) =>
            e.kind === "enemy-melee-attack" && e.enemyKind === "hell-knight" && !e.isGreen && e.hit,
        ),
      ).toBe(true);

      // 5. Hell Titan close melee slam (hit + perfect-dodged miss) & windup-red telegraph
      sim.startAtlanShowcase();
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, ZONE_3_BASIN_FLOOR_Y, -38, Math.PI, 0);
      sim.spawnEnemy("hell-titan", 0, -48, "windup-red");
      const titanHitEv = stepFrames(sim, 60, 1 / 60);
      expect(
        titanHitEv.some(
          (e) =>
            e.kind === "enemy-melee-attack" && e.enemyKind === "hell-titan" && !e.isGreen && e.hit,
        ),
      ).toBe(true);

      // Titan close melee slam perfect-dodged -> hit: false
      sim.startAtlanShowcase();
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, ZONE_3_BASIN_FLOOR_Y, -38, Math.PI, 0);
      sim.spawnEnemy("hell-titan", 0, -48, "windup-green");
      stepFrames(sim, 45, 1 / 60);
      sim.step(1 / 60, makeInput({ blockJustPressed: true }));
      const titanDodgeEv = stepFrames(sim, 12, 1 / 60);
      expect(
        titanDodgeEv.some(
          (e) =>
            e.kind === "enemy-melee-attack" && e.enemyKind === "hell-titan" && e.isGreen && !e.hit,
        ),
      ).toBe(true);

      // Titan natural windup-red emits enemy-telegraph-red
      sim.startAtlanShowcase();
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, ZONE_3_BASIN_FLOOR_Y, -38, Math.PI, 0);
      sim.spawnEnemy("hell-titan", 0, -48, "advance");
      const titanCycleEv = stepFrames(sim, 220, 1 / 60);
      expect(
        titanCycleEv.some((e) => e.kind === "enemy-telegraph-red" && e.enemyKind === "hell-titan"),
      ).toBe(true);
    });

    it("emits projectile-impact on wall, floor, enemy, player, and shield hits (and not on parries)", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.setPlayerVitals(100, 50, 14, SHIELD_MAX_HP);

      // Wall impact (into courtyard east wall x = +22)
      sim.spawnProjectile("red-fire", 21.5, 1.5, 0, 20, 0, 0, 16);
      const wallEv = stepFrames(sim, 5, 1 / 60);
      expect(
        wallEv.some(
          (e) =>
            e.kind === "projectile-impact" &&
            e.projectileKind === "red-fire" &&
            e.hitType === "wall",
        ),
      ).toBe(true);

      // Floor impact
      sim.spawnProjectile("acid-glob", 0, 0.2, 5, 0, -10, 0, 16);
      const floorEv = stepFrames(sim, 5, 1 / 60);
      expect(
        floorEv.some(
          (e) =>
            e.kind === "projectile-impact" &&
            e.projectileKind === "acid-glob" &&
            e.hitType === "floor",
        ),
      ).toBe(true);

      // Enemy impact (reflected-surge)
      sim.spawnEnemy("hell-knight", 0, 6, "advance");
      sim.spawnProjectile("reflected-surge", 0, 1.4, 3.0, 0, 0, 32, 40);
      const enemyEv = stepFrames(sim, 10, 1 / 60);
      expect(
        enemyEv.some(
          (e) =>
            e.kind === "projectile-impact" &&
            e.projectileKind === "reflected-surge" &&
            e.hitType === "enemy",
        ),
      ).toBe(true);

      // Player direct hit
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.spawnProjectile("plasma-enemy", 0, 1.3, 0.8, 0, 0, -18, 14);
      const playerEv = stepFrames(sim, 5, 1 / 60);
      expect(
        playerEv.some(
          (e) =>
            e.kind === "projectile-impact" &&
            e.projectileKind === "plasma-enemy" &&
            e.hitType === "player",
        ),
      ).toBe(true);

      // Shield block impact
      sim.step(1 / 60, makeInput({ blockJustPressed: true, blockHeld: true }));
      stepFrames(sim, 4, 1 / 60, makeInput({ blockHeld: true }));
      sim.spawnProjectile("red-fire", 0, 1.3, 1.0, 0, 0, -18, 16);
      const shieldEv = stepFrames(sim, 6, 1 / 60, makeInput({ blockHeld: true }));
      expect(
        shieldEv.some(
          (e) =>
            e.kind === "projectile-impact" &&
            e.projectileKind === "red-fire" &&
            e.hitType === "shield",
        ),
      ).toBe(true);

      // Parried green-surge must NOT emit projectile-impact on parry frame
      stepFrames(sim, 10, 1 / 60);
      sim.spawnProjectile("green-surge", 0, 1.3, 1.2, 0, 0, -18, 16);
      sim.step(1 / 60, makeInput({ blockJustPressed: true, blockHeld: true }));
      const parryProjEv = stepFrames(sim, 2, 1 / 60, makeInput({ blockHeld: true }));
      expect(parryProjEv.some((e) => e.kind === "shield-parry")).toBe(true);
      expect(parryProjEv.some((e) => e.kind === "projectile-impact")).toBe(false);

      // Atlan mode direct projectile hit emits projectile-impact (hitType: "player")
      sim.startAtlanShowcase();
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, ZONE_3_BASIN_FLOOR_Y, -36, Math.PI, 0);
      const pa = sim.getSnapshot().player;
      sim.spawnProjectile("red-fire", pa.x, pa.y + 4, pa.z - 0.5, 0, 0, 18, 40);
      const atlanImpactEv = stepFrames(sim, 4, 1 / 60);
      expect(
        atlanImpactEv.some(
          (e) =>
            e.kind === "projectile-impact" &&
            e.projectileKind === "red-fire" &&
            e.hitType === "player",
        ),
      ).toBe(true);
    });
  });
});
