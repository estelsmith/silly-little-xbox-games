import { describe, expect, it } from "vitest";
import {
  ARENA_HALF_SIZE,
  ARENA_OBSTACLES,
  BASE_FOV_RAD,
  HEAVY_LANDING_STAGGER_SEC,
  IMP_MAX_HP,
  IMP_PROJECTILE_DAMAGE,
  KNIGHT_MAX_HP,
  MELEE_AMMO_DROP,
  MELEE_DAMAGES,
  MELEE_MAX_CHARGES,
  MELEE_RECHARGE_SEC,
  PARRY_HITSTOP_SEC,
  PARRY_REFLECT_MULTIPLIER,
  PARRY_SLOWMO_SCALE,
  PLAYER_MAX_ARMOR,
  PLAYER_MAX_HP,
  PLAYER_RADIUS,
  SHIELD_GUARD_BREAK_SEC,
  SHIELD_MAX_HP,
  SHIELD_REGEN_DELAY_SEC,
  SHIELD_THROW_EMBED_SEC,
  SHOTGUN_MAX_SHELLS,
  SHOTGUN_START_SHELLS,
  SPRINT_FOV_RAD,
  SPRINT_SPEED,
  TOTAL_WAVES,
  WALK_SPEED,
  WAVE_SPAWNS,
} from "./constants.ts";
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
  describe("lifecycle, modes, determinism & worldRevision", () => {
    it("starts in title mode with Wave 1 populated and increments worldRevision on resetRun", () => {
      const sim = new HellbreakerSimulation();
      const s1 = sim.getSnapshot();

      expect(sim.getMode()).toBe("title");
      expect(s1.worldRevision).toBe(1);
      expect(s1.wave).toBe(1);
      expect(s1.totalWaves).toBe(TOTAL_WAVES);
      expect(s1.enemiesRemaining).toBe(WAVE_SPAWNS[0]?.length);
      expect(s1.player.hp).toBe(PLAYER_MAX_HP);
      expect(s1.player.shells).toBe(SHOTGUN_START_SHELLS);

      // Title advances visualClockSec without advancing combat elapsedSec
      sim.step(0.05, makeInput({ moveY: -1 }));
      const sTitle = sim.getSnapshot();
      expect(sTitle.visualClockSec).toBeCloseTo(0.05, 5);
      expect(sTitle.elapsedSec).toBe(0);
      expect(sTitle.player.z).toBe(s1.player.z);

      // Switching title -> playing emits wave-started once
      sim.setMode("playing");
      expect(sim.consumeEvents()).toContainEqual({ kind: "wave-started", wave: 1 });
      sim.setMode("paused");
      sim.step(0.05, makeInput({ moveY: -1 }));
      expect(sim.getSnapshot().visualClockSec).toBeCloseTo(0.05, 5);

      // Invalid dt safely ignored
      sim.setMode("playing");
      sim.step(0, EMPTY_FRAME_INPUT);
      sim.step(-0.1, EMPTY_FRAME_INPUT);
      sim.step(Number.NaN, EMPTY_FRAME_INPUT);
      expect(sim.getSnapshot().elapsedSec).toBe(0);

      // resetRun increments worldRevision and emits wave-started when startPlaying=true
      sim.resetRun(true);
      const s2 = sim.getSnapshot();
      expect(s2.worldRevision).toBe(2);
      expect(s2.mode).toBe("playing");
      expect(sim.consumeEvents()).toContainEqual({ kind: "wave-started", wave: 1 });
    });

    it("caps buffered events safely if consumeEvents is not called", () => {
      const sim = new HellbreakerSimulation(true);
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

  describe("grounded iron-tank movement, auto-sprint, jump & obstacle collisions", () => {
    it("walks omnidirectionally, auto-sprints forward with FOV kick, and suppresses sprint while blocking", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0); // facing +Z

      // Strafe right (moveX = 1) -> walk speed (~8.5 m/s)
      stepFrames(sim, 25, 1 / 60, makeInput({ moveX: 1 }));
      let p = sim.getSnapshot().player;
      expect(p.sprinting).toBe(false);
      expect(Math.hypot(p.vx, p.vz)).toBeCloseTo(WALK_SPEED, 0);
      expect(p.cameraFovRad).toBeCloseTo(BASE_FOV_RAD, 3);

      // Forward auto-sprint (moveY = -1) -> accelerates to 12.5 m/s + FOV lerp to 76 deg
      const footstepEvents = stepFrames(sim, 40, 1 / 60, makeInput({ moveY: -1 }));
      p = sim.getSnapshot().player;
      expect(p.sprinting).toBe(true);
      expect(Math.hypot(p.vx, p.vz)).toBeCloseTo(SPRINT_SPEED, 0);
      expect(p.cameraFovRad).toBeGreaterThan(BASE_FOV_RAD + 0.04);
      expect(p.cameraFovRad).toBeLessThanOrEqual(SPRINT_FOV_RAD + 0.001);
      expect(footstepEvents.some((e) => e.kind === "player-footstep" && e.sprinting)).toBe(true);

      // Blocking suppresses auto-sprint and slows speed
      sim.step(1 / 60, makeInput({ moveY: -1, blockJustPressed: true, blockHeld: true }));
      stepFrames(sim, 30, 1 / 60, makeInput({ moveY: -1, blockHeld: true }));
      p = sim.getSnapshot().player;
      expect(p.sprinting).toBe(false);
      expect(Math.hypot(p.vx, p.vz)).toBeLessThan(WALK_SPEED);
    });

    it("executes single jump with gravity, forbids double-jump, and triggers heavy landing shockwave", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);

      // Single jump
      sim.step(1 / 60, makeInput({ jumpJustPressed: true }));
      expect(sim.consumeEvents()).toContainEqual({ kind: "player-jump" });
      expect(sim.getSnapshot().player.grounded).toBe(false);
      const vyAfterJump = sim.getSnapshot().player.vy;
      expect(vyAfterJump).toBeGreaterThan(7);

      // Attempting second jump midair must NOT boost vy (zero double-jump)
      stepFrames(sim, 10, 1 / 60);
      const vyMidairBefore = sim.getSnapshot().player.vy;
      sim.step(1 / 60, makeInput({ jumpJustPressed: true }));
      expect(sim.getSnapshot().player.vy).toBeLessThan(vyMidairBefore);

      // Normal flat jump landing is NOT heavy
      const landEvents = stepFrames(sim, 45, 1 / 60);
      const normalLand = landEvents.find((e) => e.kind === "player-land");
      expect(normalLand).toBeDefined();
      if (normalLand?.kind === "player-land") {
        expect(normalLand.heavy).toBe(false);
      }

      // Dropping from y = 4.0m exceeds 11 m/s -> heavy landing shockwave staggers nearby Imp & damages Knight
      const impId = sim.spawnEnemy("imp-stalker", 2.0, 0);
      const knightId = sim.spawnEnemy("hell-knight", -2.2, 0);
      sim.setPlayerPose(0, 4.0, 0, 0, 0);
      const heavyEvents = stepFrames(sim, 50, 1 / 60);
      const heavyLand = heavyEvents.find((e) => e.kind === "player-land");
      expect(heavyLand).toBeDefined();
      if (heavyLand?.kind === "player-land") {
        expect(heavyLand.heavy).toBe(true);
      }

      const snap = sim.getSnapshot();
      const imp = snap.enemies.find((e) => e.id === impId);
      const knight = snap.enemies.find((e) => e.id === knightId);
      expect(imp?.aiState).toBe("staggered");
      expect(imp?.staggerTimer).toBeGreaterThan(HEAVY_LANDING_STAGGER_SEC - 0.5);
      expect(imp?.hp).toBeLessThan(IMP_MAX_HP);
      expect(knight?.hp).toBeLessThan(KNIGHT_MAX_HP);
    });

    it("clamps player to arena perimeter and resolves gothic pillar AABB collisions", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();

      // Perimeter clamp
      sim.setPlayerPose(50, 0, -50, 0, 0);
      let p = sim.getSnapshot().player;
      expect(p.x).toBeCloseTo(ARENA_HALF_SIZE - PLAYER_RADIUS, 3);
      expect(p.z).toBeCloseTo(-(ARENA_HALF_SIZE - PLAYER_RADIUS), 3);

      // Pillar AABB collision (pillar-nw is at (-9.5, -9.5) with halfW=1.5, halfD=1.5)
      const pillar = ARENA_OBSTACLES[0];
      expect(pillar).toBeDefined();
      if (!pillar) return;
      // Placing directly inside pillar pushes cleanly outside
      sim.setPlayerPose(pillar.x + 0.2, 0, pillar.z, 0, 0);
      p = sim.getSnapshot().player;
      const outsideX = Math.abs(p.x - pillar.x) >= pillar.halfW + PLAYER_RADIUS - 0.02;
      const outsideZ = Math.abs(p.z - pillar.z) >= pillar.halfD + PLAYER_RADIUS - 0.02;
      expect(outsideX || outsideZ).toBe(true);

      // Diagonal input normalization
      sim.setPlayerPose(0, 0, 0, 0, 0);
      stepFrames(sim, 20, 1 / 60, makeInput({ moveX: 1, moveY: 1 }));
      p = sim.getSnapshot().player;
      expect(Math.hypot(p.vx, p.vz)).toBeLessThanOrEqual(WALK_SPEED + 0.1);
    });
  });

  describe("Shield Saw core triangle: Block, Guard Break, Regen & Green Hell Surge Parry", () => {
    it("blocks frontal red-fire, takes rear damage outside cone, regens after delay, and triggers Guard Break", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0); // facing +Z
      sim.setPlayerVitals(100, 25, 14, 40);

      // Raise shield (50ms -> blocking)
      const raiseEv = stepFrames(
        sim,
        4,
        1 / 60,
        makeInput({ blockJustPressed: true, blockHeld: true }),
      );
      expect(raiseEv.some((e) => e.kind === "shield-raise")).toBe(true);
      expect(sim.getSnapshot().player.shieldState).toBe("blocking");

      // Frontal red-fire projectile absorbed by shield (0 HP dmg)
      sim.spawnProjectile("red-fire", 0, 1.3, 1.4, 0, 0, -14);
      const blockEv = stepFrames(sim, 8, 1 / 60, makeInput({ blockHeld: true }));
      const blocked = blockEv.find((e) => e.kind === "shield-block");
      expect(blocked).toBeDefined();
      expect(sim.getSnapshot().player.hp).toBe(100);
      expect(sim.getSnapshot().player.shieldHp).toBe(40 - IMP_PROJECTILE_DAMAGE);

      // Rear attack from -Z bypasses frontal 110 deg cone and damages armor + HP
      sim.spawnProjectile("red-fire", 0, 1.3, -1.2, 0, 0, 14);
      const rearEv = stepFrames(sim, 6, 1 / 60, makeInput({ blockHeld: true }));
      expect(rearEv.some((e) => e.kind === "player-damage")).toBe(true);
      expect(sim.getSnapshot().player.hp).toBeLessThan(100);

      // Lower shield -> wait past regen delay -> shieldHp regenerates
      const hpBeforeRegen = sim.getSnapshot().player.shieldHp;
      stepFrames(sim, Math.ceil((SHIELD_REGEN_DELAY_SEC + 0.4) * 60), 1 / 60);
      expect(sim.getSnapshot().player.shieldHp).toBeGreaterThan(hpBeforeRegen);

      // Drain shield to 0 -> Guard Break lock (2.5s) then recovery
      sim.setPlayerVitals(100, 25, 14, 10);
      sim.step(1 / 60, makeInput({ blockJustPressed: true, blockHeld: true }));
      stepFrames(sim, 4, 1 / 60, makeInput({ blockHeld: true }));
      sim.spawnProjectile("red-fire", 0, 1.3, 1.2, 0, 0, -14);
      const breakEv = stepFrames(sim, 6, 1 / 60, makeInput({ blockHeld: true }));
      expect(breakEv).toContainEqual({
        kind: "shield-block",
        absorbed: 10,
        guardBroken: true,
      });
      expect(sim.getSnapshot().player.shieldState).toBe("guard-broken");
      expect(sim.getSnapshot().player.guardBreakTimer).toBeGreaterThan(2.0);

      // Cannot throw shield while guard-broken
      sim.step(1 / 60, makeInput({ shieldThrowJustPressed: true }));
      expect(sim.getSnapshot().thrownShield.active).toBe(false);

      // Recover after 2.5s
      stepFrames(sim, Math.ceil((SHIELD_GUARD_BREAK_SEC + 0.1) * 60), 1 / 60);
      expect(sim.getSnapshot().player.shieldState).toBe("ready");
      expect(sim.getSnapshot().player.shieldHp).toBeGreaterThan(0);
    });

    it("parries Green Hell Surge projectile (0 dmg, 2.5x reflect, +1 melee charge, hitstop + slow-mo) and hits attacker", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0); // facing +Z

      // Spend 1 melee charge first so we can verify Parry refills +1
      sim.step(1 / 60, makeInput({ meleeJustPressed: true }));
      expect(sim.getSnapshot().player.meleeCharges).toBe(MELEE_MAX_CHARGES - 1);

      const impId = sim.spawnEnemy("imp-stalker", 0, 6);
      // Spawn green-surge flying straight at player
      sim.spawnProjectile("green-surge", 0, 1.3, 1.3, 0, 0, -15);
      // Tap block right before impact -> opens 260ms parry window
      sim.step(1 / 60, makeInput({ blockJustPressed: true, blockHeld: true }));
      const events = stepFrames(sim, 2, 1 / 60, makeInput({ blockHeld: true }));

      const parryEv = events.find((e) => e.kind === "shield-parry");
      expect(parryEv).toBeDefined();
      if (parryEv?.kind === "shield-parry") {
        expect(parryEv.reflected).toBe(true);
      }

      const snap = sim.getSnapshot();
      expect(snap.player.hp).toBe(PLAYER_MAX_HP);
      expect(snap.player.shieldHp).toBe(SHIELD_MAX_HP);
      expect(snap.player.meleeCharges).toBe(MELEE_MAX_CHARGES);
      expect(snap.parriesCount).toBe(1);
      expect(snap.score).toBe(150);
      expect(snap.hitstopTimer).toBeGreaterThan(0);
      expect(snap.hitstopTimer).toBeLessThanOrEqual(PARRY_HITSTOP_SEC);
      expect(snap.slowMoTimer).toBeGreaterThan(0);
      expect(snap.player.portraitMood).toBe("parry");

      const reflected = snap.projectiles.find((pr) => pr.kind === "reflected-surge");
      expect(reflected).toBeDefined();
      expect(reflected?.damage).toBe(Math.round(IMP_PROJECTILE_DAMAGE * PARRY_REFLECT_MULTIPLIER));

      // Wait out hitstop -> enters slow-mo (0.35x) and reflected orb slams into Imp
      stepFrames(sim, 5, 1 / 60);
      expect(sim.getSnapshot().timeScale).toBeCloseTo(PARRY_SLOWMO_SCALE, 2);

      stepFrames(sim, 40, 1 / 60);
      const impAfter = sim.getSnapshot().enemies.find((e) => e.id === impId);
      expect(impAfter?.hp).toBeLessThan(IMP_MAX_HP);
      expect(impAfter?.aiState).toBe("staggered");
    });

    it("parries Armored Hell Knight green melee windup and staggers the Knight", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0); // facing +Z

      const knightId = sim.spawnEnemy("hell-knight", 0, 2.2, "windup-green");
      // Advance 0.48s into the 0.55s windup, then raise Shield Saw inside the 260ms parry window
      stepFrames(sim, 28, 1 / 60);
      sim.step(1 / 60, makeInput({ blockJustPressed: true, blockHeld: true }));
      const events = stepFrames(sim, 12, 1 / 60, makeInput({ blockHeld: true }));

      const parryEv = events.find((e) => e.kind === "shield-parry");
      expect(parryEv).toBeDefined();
      if (parryEv?.kind === "shield-parry") {
        expect(parryEv.reflected).toBe(false);
      }
      const snap = sim.getSnapshot();
      expect(snap.player.hp).toBe(PLAYER_MAX_HP);
      expect(snap.parriesCount).toBe(1);
      const knight = snap.enemies.find((e) => e.id === knightId);
      expect(knight?.aiState).toBe("staggered");
      expect(knight?.staggerTimer).toBeGreaterThan(1.5);
    });
  });

  describe("Shield Throw: fodder cleave, Heavy embed stun & recall", () => {
    it("cleaves through multiple Imp Stalkers in a line and recalls cleanly", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0); // facing +Z

      sim.spawnEnemy("imp-stalker", 0, 6);
      sim.spawnEnemy("imp-stalker", 0, 11);

      sim.step(1 / 60, makeInput({ shieldThrowJustPressed: true }));
      expect(sim.consumeEvents().some((e) => e.kind === "shield-throw")).toBe(true);
      expect(sim.getSnapshot().player.shieldState).toBe("thrown");
      expect(sim.getSnapshot().thrownShield.active).toBe(true);

      const events = stepFrames(sim, 110, 1 / 60);
      expect(events.some((e) => e.kind === "shield-catch")).toBe(true);
      expect(sim.getSnapshot().enemiesKilled).toBe(2);
      expect(sim.getSnapshot().player.shieldState).toBe("ready");
      expect(sim.getSnapshot().thrownShield.active).toBe(false);
    });

    it("embeds spinning into Armored Hell Knight for 2.5s stun and supports manual early recall", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);

      const knightId = sim.spawnEnemy("hell-knight", 0, 6);
      sim.step(1 / 60, makeInput({ shieldThrowJustPressed: true }));
      const embedEvents = stepFrames(sim, 20, 1 / 60);
      expect(embedEvents.some((e) => e.kind === "shield-embed")).toBe(true);

      const snapEmbed = sim.getSnapshot();
      expect(snapEmbed.player.shieldState).toBe("embedded");
      expect(snapEmbed.thrownShield.embeddedEnemyId).toBe(knightId);
      expect(snapEmbed.thrownShield.embedTimer).toBeGreaterThan(2.0);
      expect(snapEmbed.thrownShield.embedTimer).toBeLessThanOrEqual(SHIELD_THROW_EMBED_SEC);
      const knightEmbedded = snapEmbed.enemies.find((e) => e.id === knightId);
      expect(knightEmbedded?.aiState).toBe("embedded");

      // Let saw grind deal chip damage over 0.6s
      const hpAtEmbed = knightEmbedded?.hp ?? 0;
      stepFrames(sim, 36, 1 / 60);
      const knightAfterGrind = sim.getSnapshot().enemies.find((e) => e.id === knightId);
      expect(knightAfterGrind?.hp).toBeLessThan(hpAtEmbed);

      // Manual recall via second shieldThrowJustPressed
      sim.step(1 / 60, makeInput({ shieldThrowJustPressed: true }));
      expect(sim.getSnapshot().player.shieldState).toBe("recalling");
      expect(sim.getSnapshot().enemies.find((e) => e.id === knightId)?.aiState).toBe("advance");
      const catchEvents = stepFrames(sim, 30, 1 / 60);
      expect(catchEvents.some((e) => e.kind === "shield-catch")).toBe(true);
      expect(sim.getSnapshot().player.shieldState).toBe("ready");
      expect(sim.getSnapshot().enemies.find((e) => e.id === knightId)?.aiState).not.toBe(
        "embedded",
      );
    });

    it("recalls immediately when thrown shield hits a gothic stone pillar", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      // pillar-se is at (9.5, 9.5); stand at (9.5, 4) facing +Z
      sim.setPlayerPose(9.5, 0, 4, 0, 0);
      sim.step(1 / 60, makeInput({ shieldThrowJustPressed: true }));
      const events = stepFrames(sim, 40, 1 / 60);
      expect(events.some((e) => e.kind === "shield-catch")).toBe(true);
      expect(sim.getSnapshot().player.shieldState).toBe("ready");
    });
  });

  describe("Combat Shotgun, Power Gauntlet melee combo & anti-softlock economy", () => {
    it("fires Combat Shotgun, respects pillar occlusion, drops armor on burning kills, and emits dry-fire at 0 shells", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.setPlayerVitals(100, 10, 4, SHIELD_MAX_HP);

      // Close-range Imp kill -> burning kill -> spawns armor pickup
      sim.spawnEnemy("imp-stalker", 0, 4.5);
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      const ev1 = sim.consumeEvents();
      expect(ev1.some((e) => e.kind === "shotgun-fire" && e.hit)).toBe(true);
      const hitEv = ev1.find((e) => e.kind === "enemy-hit");
      expect(hitEv).toBeDefined();
      if (hitEv?.kind === "enemy-hit") {
        expect(hitEv.killed).toBe(true);
        expect(hitEv.burningKill).toBe(true);
      }
      expect(sim.getSnapshot().pickups.some((pk) => pk.kind === "armor")).toBe(true);
      expect(sim.getSnapshot().player.shells).toBe(3);

      // Pillar occlusion: enemy behind pillar-se (9.5, 9.5) from (9.5, 5.5) cannot be hit
      sim.setPlayerPose(9.5, 0, 5.5, 0, 0);
      const hiddenImp = sim.spawnEnemy("imp-stalker", 9.5, 13.5);
      stepFrames(sim, 45, 1 / 60); // wait shotgun cooldown
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      expect(sim.consumeEvents().some((e) => e.kind === "shotgun-fire" && !e.hit)).toBe(true);
      expect(sim.getSnapshot().enemies.find((e) => e.id === hiddenImp)?.hp).toBe(IMP_MAX_HP);

      // Dry fire at 0 shells
      sim.setPlayerVitals(100, 10, 0, SHIELD_MAX_HP);
      stepFrames(sim, 45, 1 / 60);
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      expect(sim.consumeEvents()).toContainEqual({ kind: "shotgun-dry" });
    });

    it("executes 3-hit Power Gauntlet combo, spawns guaranteed ammo drops on hit, staggers on finisher, and recharges passively", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.setPlayerVitals(100, 25, 0, SHIELD_MAX_HP);

      const knightId = sim.spawnEnemy("hell-knight", 0, 2.4);

      // Combo Hit 1 (34 dmg)
      sim.step(1 / 60, makeInput({ meleeJustPressed: true }));
      let ev = sim.consumeEvents();
      expect(ev.some((e) => e.kind === "melee-swing" && e.comboStep === 1 && e.hit)).toBe(true);
      expect(sim.getSnapshot().enemies.find((e) => e.id === knightId)?.hp).toBe(
        KNIGHT_MAX_HP - MELEE_DAMAGES[0],
      );
      expect(
        sim
          .getSnapshot()
          .pickups.some((pk) => pk.kind === "shells" && pk.amount === MELEE_AMMO_DROP),
      ).toBe(true);

      // Step to collect the ammo pickup & finish swing animation
      const collectEv = stepFrames(sim, 22, 1 / 60);
      expect(
        collectEv.some((e) => e.kind === "pickup-collected" && e.pickupKind === "shells"),
      ).toBe(true);
      expect(sim.getSnapshot().player.shells).toBe(MELEE_AMMO_DROP);

      // Combo Hit 2 (42 dmg)
      sim.step(1 / 60, makeInput({ meleeJustPressed: true }));
      ev = sim.consumeEvents();
      expect(ev.some((e) => e.kind === "melee-swing" && e.comboStep === 2 && e.hit)).toBe(true);
      stepFrames(sim, 22, 1 / 60);

      // Combo Hit 3 (68 dmg + finisher stagger + 50ms hitstop)
      sim.step(1 / 60, makeInput({ meleeJustPressed: true }));
      ev = sim.consumeEvents();
      expect(ev.some((e) => e.kind === "melee-swing" && e.comboStep === 3 && e.hit)).toBe(true);
      expect(sim.getSnapshot().hitstopTimer).toBeGreaterThan(0);
      expect(sim.getSnapshot().player.meleeCharges).toBe(0);
      expect(sim.getSnapshot().enemies.find((e) => e.id === knightId)?.aiState).toBe("staggered");

      // Passive 8s recharge restores 1 melee charge (anti-softlock!)
      sim.clearEnemiesAndProjectiles();
      stepFrames(sim, Math.ceil((MELEE_RECHARGE_SEC + 0.2) * 60), 1 / 60);
      expect(sim.getSnapshot().player.meleeCharges).toBe(1);
    });

    it("guarantees health pickup drop when player HP is below 40% and collects health/armor pickups", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.setPlayerVitals(20, 10, 10, SHIELD_MAX_HP);
      expect(sim.getSnapshot().player.portraitMood).toBe("critical");

      sim.spawnEnemy("imp-stalker", 0, 3.0);
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      expect(sim.getSnapshot().pickups.some((pk) => pk.kind === "health")).toBe(true);

      // Walk slightly forward to vacuum and collect health & armor
      stepFrames(sim, 35, 1 / 60, makeInput({ moveY: -0.4 }));
      expect(sim.getSnapshot().player.hp).toBeGreaterThan(20);
      expect(sim.getSnapshot().player.armor).toBeGreaterThan(10);
    });
  });

  describe("AI behaviors, 3-wave progression, Victory, Defeat & debug helpers", () => {
    it("runs Imp Stalker kiting + alternating Green/Red windups and Hell Knight rush + melee damage to Defeat", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);

      // Imp Stalker alternates green-surge (with stereo pan telegraph) and red-fire
      sim.spawnEnemy("imp-stalker", 4, 12);
      const impEvents = stepFrames(sim, 220, 1 / 60);
      expect(impEvents.some((e) => e.kind === "enemy-telegraph-green")).toBe(true);

      // Hell Knight rushes player and deals lethal melee damage when HP is low
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.setPlayerVitals(15, 0, 14, SHIELD_MAX_HP);
      sim.spawnEnemy("hell-knight", 0, 5.0);

      const knightEvents = stepFrames(sim, 120, 1 / 60);
      expect(knightEvents.some((e) => e.kind === "enemy-telegraph-green")).toBe(true);
      expect(knightEvents.some((e) => e.kind === "run-defeat")).toBe(true);
      expect(sim.getMode()).toBe("defeat");
      expect(sim.getSnapshot().player.hp).toBe(0);
    });

    it("progresses cleanly through Waves 1 -> 2 -> 3 -> Victory as enemies are eliminated", () => {
      const sim = new HellbreakerSimulation(true);
      sim.consumeEvents();

      // Clear Waves 1 -> 2 -> 3 cleanly
      for (let w = 1; w <= TOTAL_WAVES; w += 1) {
        expect(sim.getSnapshot().wave).toBe(w);
        while (sim.getSnapshot().wave === w && sim.getMode() === "playing") {
          const target = sim.getSnapshot().enemies[0];
          if (!target) break;
          // Position directly facing target at 2.2m and blast with full shells
          sim.setPlayerVitals(PLAYER_MAX_HP, PLAYER_MAX_ARMOR, SHOTGUN_MAX_SHELLS, SHIELD_MAX_HP);
          const yaw = Math.atan2(0, 2.2);
          sim.setPlayerPose(target.x, 0, target.z - 2.2, yaw, 0);
          sim.step(1 / 60, makeInput({ fireJustPressed: true }));
          stepFrames(sim, 40, 1 / 60);
        }
      }

      expect(sim.getMode()).toBe("victory");
      expect(sim.getSnapshot().player.portraitMood).toBe("victory");
      expect(sim.getSnapshot().enemiesKilled).toBeGreaterThanOrEqual(
        (WAVE_SPAWNS[0]?.length ?? 0) +
          (WAVE_SPAWNS[1]?.length ?? 0) +
          (WAVE_SPAWNS[2]?.length ?? 0),
      );
    });

    it("supports all deterministic debug & showcase helpers cleanly", () => {
      const sim = new HellbreakerSimulation(true);

      // forceWave
      sim.forceWave(2);
      expect(sim.getSnapshot().wave).toBe(2);
      expect(sim.getSnapshot().enemiesRemaining).toBe(WAVE_SPAWNS[1]?.length);
      expect(sim.consumeEvents()).toContainEqual({ kind: "wave-started", wave: 2 });

      // triggerParryShowcase
      sim.triggerParryShowcase();
      const parrySnap = sim.getSnapshot();
      expect(parrySnap.player.shieldState).toBe("blocking");
      expect(parrySnap.player.shieldRaiseProgress).toBe(1);
      expect(parrySnap.player.portraitMood).toBe("parry");
      expect(parrySnap.projectiles.some((p) => p.kind === "reflected-surge")).toBe(true);
      expect(sim.consumeEvents().some((e) => e.kind === "shield-parry")).toBe(true);

      // resetVisualPhase zeroes animated visual phases
      stepFrames(sim, 10, 1 / 60, makeInput({ moveY: -1 }));
      sim.resetVisualPhase();
      const phaseSnap = sim.getSnapshot();
      expect(phaseSnap.visualClockSec).toBe(0);
      expect(phaseSnap.player.stridePhase).toBe(0);
      expect(phaseSnap.player.shotgunRecoil).toBe(0);
      expect(phaseSnap.player.screenShake).toBe(0);

      // spawnEnemy cap & spawnProjectile cap
      sim.clearEnemiesAndProjectiles();
      for (let i = 0; i < 30; i += 1) {
        sim.spawnEnemy("imp-stalker", -10 + (i % 5) * 4, -10 + Math.floor(i / 5) * 3);
      }
      expect(sim.getSnapshot().enemies.length).toBeLessThanOrEqual(24);
      for (let i = 0; i < 60; i += 1) {
        sim.spawnProjectile("red-fire", 0, 1, 0, 1, 0, 0);
      }
      expect(sim.getSnapshot().projectiles.length).toBeLessThanOrEqual(48);

      // forceOutcome victory & defeat
      sim.forceOutcome("victory");
      expect(sim.getMode()).toBe("victory");
      expect(sim.consumeEvents()).toContainEqual({ kind: "run-victory" });

      sim.forceOutcome("defeat");
      expect(sim.getMode()).toBe("defeat");
      expect(sim.getSnapshot().player.hp).toBe(0);
      expect(sim.consumeEvents()).toContainEqual({ kind: "run-defeat" });
    });
  });

  describe("zero-alloc live view, post-death guard, embedded chest offset & combat hygiene", () => {
    it("reuses the same SimSnapshot reference in getLiveView() without mutating cloned getSnapshot() values", () => {
      const sim = new HellbreakerSimulation(true);
      sim.consumeEvents();
      const emptyA = sim.consumeEvents();
      const emptyB = sim.consumeEvents();
      expect(emptyA).toBe(emptyB);
      expect(emptyA).toHaveLength(0);

      const live1 = sim.getLiveView();
      const clonedBefore = sim.getSnapshot();
      expect(live1.worldRevision).toBe(clonedBefore.worldRevision);
      expect(live1.mode).toBe(clonedBefore.mode);
      expect(live1.enemiesRemaining).toBe(clonedBefore.enemiesRemaining);
      expect(live1.player.z).toBe(clonedBefore.player.z);

      // Step forward: getLiveView() reuses the exact same view object and reflects updated live state,
      // while clonedBefore preserves the earlier immutable snapshot values.
      stepFrames(sim, 10, 1 / 60, makeInput({ moveY: -1 }));
      const live2 = sim.getLiveView();
      expect(live2).toBe(live1);
      expect(live2.elapsedSec).toBeGreaterThan(0);
      expect(live2.player.z).not.toBe(clonedBefore.player.z);
      expect(clonedBefore.elapsedSec).toBe(0);

      // resetRun rebinds live view cleanly to fresh player/entity state
      sim.resetRun(true);
      const liveAfterReset = sim.getLiveView();
      expect(liveAfterReset).toBe(live1);
      expect(liveAfterReset.worldRevision).toBe(clonedBefore.worldRevision + 1);
      expect(liveAfterReset.elapsedSec).toBe(0);
      expect(liveAfterReset.enemiesRemaining).toBe(WAVE_SPAWNS[0]?.length);
    });

    it("prevents duplicate run-defeat events and health pickup collection on the fatal enemy-melee frame", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      // Drop a guaranteed health pickup at player's feet by killing a nearby Imp while low HP (<40%)
      sim.setPlayerVitals(20, 0, 14, SHIELD_MAX_HP);
      sim.spawnEnemy("imp-stalker", 0, 3.0);
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      const healthPickup = sim.getSnapshot().pickups.find((pk) => pk.kind === "health");
      expect(healthPickup).toBeDefined();
      if (!healthPickup) return;

      // Place player directly on top of the health pickup with lethal-low HP,
      // a Hell Knight about to land a lethal melee hit on this exact step,
      // and a red-fire projectile also colliding with the player on this exact step!
      sim.setPlayerPose(healthPickup.x, 0, healthPickup.z, 0, 0);
      sim.setPlayerVitals(10, 0, 14, SHIELD_MAX_HP);
      sim.spawnEnemy("hell-knight", healthPickup.x, healthPickup.z + 1.8, "windup-green");
      // Advance 0.54s so Knight windup (0.55s) has 0.01s left; keep HP full during windup so pickup isn't consumed early
      sim.setPlayerVitals(PLAYER_MAX_HP, 0, 14, SHIELD_MAX_HP);
      stepFrames(sim, 32, 1 / 60); // 32/60 = 0.5333s -> 0.0167s left in windup

      // Now drop HP to 10 (lethal for 26-dmg Knight hit) and spawn a projectile right on the player for the SAME frame
      sim.setPlayerVitals(10, 0, 14, SHIELD_MAX_HP);
      sim.spawnProjectile("red-fire", healthPickup.x, 1.2, healthPickup.z + 0.1, 0, 0, -5);
      sim.consumeEvents();

      // Single fatal frame: Knight melee kills player in updateEnemies().
      // Post-death guard must bail before updateProjectiles() and updatePickups()!
      sim.step(1 / 30, EMPTY_FRAME_INPUT);
      const fatalEvents = sim.consumeEvents();

      expect(sim.getMode()).toBe("defeat");
      expect(sim.getSnapshot().player.hp).toBe(0);
      expect(fatalEvents.filter((e) => e.kind === "run-defeat")).toHaveLength(1);
      expect(fatalEvents.filter((e) => e.kind === "player-damage")).toHaveLength(1);
      expect(fatalEvents.some((e) => e.kind === "pickup-collected")).toBe(false);
    });

    it("prevents dead player from collecting a health pickup on a fatal projectile frame", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);
      sim.setPlayerVitals(20, 0, 14, SHIELD_MAX_HP);
      sim.spawnEnemy("imp-stalker", 0, 2.0);
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      const healthPickup = sim.getSnapshot().pickups.find((pk) => pk.kind === "health");
      expect(healthPickup).toBeDefined();
      if (!healthPickup) return;

      sim.setPlayerPose(healthPickup.x, 0, healthPickup.z, 0, 0);
      sim.setPlayerVitals(10, 0, 14, SHIELD_MAX_HP);
      sim.spawnProjectile("red-fire", healthPickup.x, 1.2, healthPickup.z + 0.1, 0, 0, -5);
      sim.consumeEvents();

      sim.step(1 / 60, EMPTY_FRAME_INPUT);
      const events = sim.consumeEvents();

      expect(sim.getMode()).toBe("defeat");
      expect(sim.getSnapshot().player.hp).toBe(0);
      expect(events.filter((e) => e.kind === "run-defeat")).toHaveLength(1);
      expect(events.some((e) => e.kind === "pickup-collected")).toBe(false);
    });

    it("positions the embedded thrown Shield Saw outside the host enemy's chest radius along host.yaw", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      // Place Knight diagonally at (4, 6) and aim directly at it from (0, 0)
      const targetYaw = Math.atan2(4, 6);
      sim.setPlayerPose(0, 0, 0, targetYaw, 0);
      const knightId = sim.spawnEnemy("hell-knight", 4, 6);

      sim.step(1 / 60, makeInput({ shieldThrowJustPressed: true }));
      const events = stepFrames(sim, 25, 1 / 60);
      const embedEv = events.find((e) => e.kind === "shield-embed");
      expect(embedEv).toBeDefined();

      // Verify on the embedded state and after additional ticks
      stepFrames(sim, 5, 1 / 60);
      const snap = sim.getSnapshot();
      const host = snap.enemies.find((e) => e.id === knightId);
      expect(host).toBeDefined();
      if (!host) return;

      const ts = snap.thrownShield;
      expect(ts.embeddedEnemyId).toBe(knightId);
      const expectedDist = host.radius + 0.14;
      expect(ts.x).toBeCloseTo(host.x + Math.sin(host.yaw) * expectedDist, 3);
      expect(ts.z).toBeCloseTo(host.z + Math.cos(host.yaw) * expectedDist, 3);
      const distFromCenter = Math.hypot(ts.x - host.x, ts.z - host.z);
      expect(distFromCenter).toBeGreaterThan(host.radius);
    });

    it("clears parryWindowTimer when cancelling a raised shield into melee and preserves pitched shotgun aim", () => {
      const sim = new HellbreakerSimulation(true);
      sim.clearEnemiesAndProjectiles();
      sim.setPlayerPose(0, 0, 0, 0, 0);

      // Raise shield to open parryWindowTimer, then immediately swing Power Gauntlet
      sim.step(1 / 60, makeInput({ blockJustPressed: true, blockHeld: true }));
      expect(sim.getSnapshot().player.parryWindowTimer).toBeGreaterThan(0);

      sim.step(1 / 60, makeInput({ meleeJustPressed: true }));
      expect(sim.getSnapshot().player.shieldState).toBe("ready");
      expect(sim.getSnapshot().player.parryWindowTimer).toBe(0);

      // Steep downward pitch from elevated y=3.5m aimed at an Imp at (0, 0, 5) should score hits
      stepFrames(sim, 25, 1 / 60);
      const impId = sim.spawnEnemy("imp-stalker", 0, 5);
      sim.setPlayerPose(0, 3.5, 0, 0, Math.atan2(3.5 + 1.65 - 0.9, 5));
      sim.step(1 / 60, makeInput({ fireJustPressed: true }));
      const imp = sim.getSnapshot().enemies.find((e) => e.id === impId);
      expect(imp === undefined || imp.hp < IMP_MAX_HP).toBe(true);
    });
  });
});
