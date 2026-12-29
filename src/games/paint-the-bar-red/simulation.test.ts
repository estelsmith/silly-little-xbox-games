import { describe, expect, it } from "vitest";
import { createEmptyActionMap, type InputAction, type InputSnapshot } from "../../shared/input.ts";
import type { StorageLike } from "../../shared/storage.ts";
import {
  BAR_MEZZANINE_Y,
  BERSERK_DAMAGE_MULT,
  BERSERK_DURATION_SEC,
  BERSERK_RAGE_COST,
  BLOCK_DAMAGE_REDUCTION,
  BOSS_PROFILES,
  FALL_DAMAGE_AMOUNT,
  GROUND_POUND_DAMAGE_MULT,
  GUARD_BREAK_STAGGER_SEC,
  HEAVY_CHARGE_THRESHOLD_SEC,
  HEAVY_MAX_CHARGE_SEC,
  HITSTOP_HEAVY_SEC,
  HITSTOP_LIGHT_SEC,
  KICK_BOWL_DAMAGE,
  KICK_DAMAGE,
  KNOCKDOWN_DURATION_SEC,
  KO_KICK_COOLDOWN_SEC,
  LAST_HIT_BY_PLAYER_DECAY_SEC,
  MAX_SIMULTANEOUS_CLOSE_ATTACKERS,
  MOOSE_MACHETE_POS,
  PARRY_RAGE_GAIN,
  PARRY_STAGGER_SEC,
  PATRON_SPAWNS,
  PLAYER_CROUCH_EYE_HEIGHT,
  PLAYER_CROUCH_SPEED,
  PLAYER_EYE_HEIGHT,
  PLAYER_FALL_DAMAGE_AMOUNT,
  PLAYER_MAX_HP,
  PLAYER_MAX_RAGE,
  PLAYER_RADIUS,
  PLAYER_SPAWN,
  PLAYER_SPRINT_SPEED,
  RECORDS_STORAGE_KEY,
  RECORDS_STORAGE_KEY_V2,
  SHOCKWAVE_DAMAGE,
  SHOCKWAVE_RAGE_COST,
  SMITE_AIM_DURATION_SEC,
  SMITE_BOSS_DAMAGE,
  SMITE_RAGE_COST,
  WEAPONS,
  WEAPON_IDS,
  getWeaponSpec,
  type PickupWeaponId,
} from "./config.ts";
import {
  BrawlSimulation,
  computeBarRank,
  lerpAngle,
  loadAllLevelRecords,
  loadBarRecords,
  saveBarRecord,
  wrapAngle,
} from "./simulation.ts";

function makeInput(overrides?: {
  held?: Partial<Record<InputAction, boolean>>;
  justPressed?: Partial<Record<InputAction, boolean>>;
  moveX?: number;
  moveY?: number;
  aimX?: number;
  aimY?: number;
  gamepadConnected?: boolean;
}): InputSnapshot {
  const held = createEmptyActionMap();
  const justPressed = createEmptyActionMap();
  if (overrides?.held) {
    Object.assign(held, overrides.held);
  }
  if (overrides?.justPressed) {
    Object.assign(justPressed, overrides.justPressed);
  }
  return {
    held,
    justPressed,
    moveX: overrides?.moveX ?? 0,
    moveY: overrides?.moveY ?? 0,
    aimX: overrides?.aimX ?? 0,
    aimY: overrides?.aimY ?? 0,
    gamepadConnected: overrides?.gamepadConnected ?? false,
  };
}

function createMemoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem(key: string): string | null {
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      data.set(key, value);
    },
    removeItem(key: string): void {
      data.delete(key);
    },
  };
}

function stepFrames(sim: BrawlSimulation, count: number, dt = 1 / 60, input = makeInput()): void {
  for (let i = 0; i < count; i += 1) {
    sim.update(dt, input);
  }
}

describe("BrawlSimulation", () => {
  it("initializes cleanly with 22 patrons, weapon roster, calm phase, and menu navigation", () => {
    expect(WEAPON_IDS).toHaveLength(19);
    for (const id of WEAPON_IDS) {
      expect(getWeaponSpec(id).id).toBe(id);
    }

    const storage = createMemoryStorage();
    const sim = new BrawlSimulation(true, storage);
    expect(sim.mode).toBe("menu");
    expect(sim.brawlActive).toBe(false);
    expect(sim.patrons).toHaveLength(PATRON_SPAWNS.length);
    expect(sim.patrons).toHaveLength(22);
    expect(sim.pickups.length).toBeGreaterThanOrEqual(20);
    expect(sim.worldRevision).toBe(1);

    // Navigate menu -> How to Play -> back -> Start Brawl
    sim.update(1 / 60, makeInput({ justPressed: { down: true } }));
    expect(sim.menuSelectedIndex).toBe(1);
    sim.update(1 / 60, makeInput({ justPressed: { confirm: true } }));
    expect(sim.howToPlayOpen).toBe(true);
    sim.update(1 / 60, makeInput({ justPressed: { cancel: true } }));
    expect(sim.howToPlayOpen).toBe(false);

    sim.update(1 / 60, makeInput({ justPressed: { up: true } }));
    expect(sim.menuSelectedIndex).toBe(0);
    sim.update(1 / 60, makeInput({ justPressed: { confirm: true } }));
    expect(sim.mode).toBe("playing");
    expect(sim.worldRevision).toBe(2);
    expect(sim.brawlActive).toBe(false);

    // Pause and resume round-trip
    sim.update(1 / 60, makeInput({ justPressed: { pause: true } }));
    expect(sim.mode).toBe("paused");
    sim.update(1 / 60, makeInput({ justPressed: { down: true } }));
    expect(sim.pauseSelectedIndex).toBe(1);
    sim.update(1 / 60, makeInput({ justPressed: { cancel: true } }));
    expect(sim.mode).toBe("playing");
  });

  it("keeps calm phase when grabbing a loose bottle, but ignites BAR BRAWL when pulling the Moose-Head Machete", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage());
    stepFrames(sim, 3);
    sim.consumeEvents();

    // Move next to beer bottle on table 1 (-4.2, 0.82, -5.0) and look at it
    sim.setPlayerPose(-4.2, 0, -6.2, 0, -0.35);
    expect(sim.targetedPickup?.weaponId).toBe("beer-bottle");
    sim.update(1 / 60, makeInput({ justPressed: { bumperRight: true } }));

    expect(sim.equippedWeapon).toBe("beer-bottle");
    expect(sim.brawlActive).toBe(false);

    // Now move in front of East wall Moose Head and pull the Machete
    sim.setPlayerPose(MOOSE_MACHETE_POS.x - 1.4, 0, MOOSE_MACHETE_POS.z, Math.PI / 2, -0.05);
    expect(sim.targetedPickup?.isMooseMachete).toBe(true);
    sim.consumeEvents();
    sim.update(1 / 60, makeInput({ justPressed: { bumperRight: true } }));

    expect(sim.equippedWeapon).toBe("machete");
    expect(sim.brawlActive).toBe(true);

    // Old beer bottle was dropped at player's feet
    const droppedBottle = sim.pickups.find(
      (p) => !p.collected && p.weaponId === "beer-bottle" && p.id.startsWith("drop-"),
    );
    expect(droppedBottle).toBeDefined();

    const events = sim.consumeEvents();
    expect(events.some((e) => e.type === "weaponPickup" && e.fromMooseHead)).toBe(true);
    expect(events.some((e) => e.type === "brawlStarted")).toBe(true);
  });

  it("resolves light vs charged heavy swings, progressive voxel damage, and bottle -> broken-bottle shatter", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage());
    stepFrames(sim, 3);

    const target = sim.patrons.find((p) => p.id === "table2-bruiser-3");
    expect(target).toBeDefined();
    if (!target) return;

    // Position player facing target at close range with a beer bottle
    sim.setPlayerPose(target.x, target.y, target.z - 1.35, 0, 0);
    sim.equipWeapon("beer-bottle");
    sim.consumeEvents();

    // Tap attack (< 0.25s) -> Light swing
    sim.update(
      1 / 60,
      makeInput({ held: { triggerRight: true }, justPressed: { triggerRight: true } }),
    );
    sim.update(1 / 60, makeInput({ held: { triggerRight: false } }));

    // Advance until hit resolves (including micro-hitstop frames)
    stepFrames(sim, 22);

    expect(sim.brawlActive).toBe(true);
    expect(target.hp).toBe(target.maxHp - WEAPONS["beer-bottle"].lightDamage);
    expect(target.bloodLevel).toBeGreaterThan(0);
    expect(sim.bloodSplatterCount).toBeGreaterThan(0);

    // Beer bottle shattered on first hit and transformed into broken-bottle!
    expect(sim.equippedWeapon).toBe("broken-bottle");
    expect(sim.weaponDurability).toBe(WEAPONS["broken-bottle"].durability);

    const events = sim.consumeEvents();
    expect(events.some((e) => e.type === "weaponBreak" && e.material === "glass")).toBe(true);
    expect(events.some((e) => e.type === "bloodBurst")).toBe(true);
    expect(events.some((e) => e.type === "bloodSplatter")).toBe(true);

    // Now charge a Heavy swing (>= 0.25s) with broken-bottle
    const hpBeforeHeavy = target.hp;
    const staminaBefore = sim.playerStamina;
    sim.setPlayerPose(target.x, target.y, target.z - 1.3, 0, 0);
    const chargeFrames = Math.ceil((HEAVY_CHARGE_THRESHOLD_SEC + 0.08) * 60);
    stepFrames(sim, chargeFrames, 1 / 60, makeInput({ held: { triggerRight: true } }));
    expect(sim.getHeavyChargeRatio()).toBeGreaterThan(0.35);

    // Release -> heavy swing
    sim.update(1 / 60, makeInput({ held: { triggerRight: false } }));
    expect(sim.swingIsHeavy).toBe(true);
    expect(sim.playerStamina).toBeLessThan(staminaBefore);

    stepFrames(sim, 22);
    expect(target.hp).toBeLessThanOrEqual(hpBeforeHeavy - WEAPONS["broken-bottle"].heavyDamage);
    expect(sim.weaponDurability).toBe(WEAPONS["broken-bottle"].durability - 1);
  });

  it("reduces damage on Block and rewards Timed Parry with zero damage, stagger, stamina, and rage", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage());
    stepFrames(sim, 3);
    sim.triggerBrawl();

    const attacker = sim.patrons.find((p) => p.id === "bar-biker-1");
    expect(attacker).toBeDefined();
    if (!attacker) return;

    // Place attacker directly in front of player, facing player, and about to finish windup
    sim.setPlayerPose(attacker.x, attacker.y, attacker.z - 1.2, 0, 0);
    attacker.yaw = Math.PI;
    attacker.targetKind = "player";
    attacker.state = "windup";
    attacker.stateTimer = 0.02;

    // 1. Timed Parry: press triggerLeft right before strike lands
    sim.playerStamina = 50;
    sim.playerRage = 10;
    sim.consumeEvents();
    sim.update(
      0.03,
      makeInput({ held: { triggerLeft: true }, justPressed: { triggerLeft: true } }),
    );

    expect(sim.playerHp).toBe(PLAYER_MAX_HP);
    expect(attacker.state).toBe("staggered");
    expect(attacker.stateTimer).toBeCloseTo(PARRY_STAGGER_SEC, 2);
    expect(sim.parryCount).toBe(1);
    expect(sim.playerRage).toBe(10 + PARRY_RAGE_GAIN);
    expect(sim.playerStamina).toBeGreaterThan(50);
    expect(sim.consumeEvents().some((e) => e.type === "parry")).toBe(true);

    // 2. Sustained Block (after parry window expires): 75% damage reduction
    stepFrames(sim, 20, 1 / 60, makeInput({ held: { triggerLeft: true } }));
    expect(sim.parryWindowTimer).toBe(0);
    attacker.state = "windup";
    attacker.stateTimer = 0.02;
    attacker.targetKind = "player";
    attacker.x = sim.playerX;
    attacker.z = sim.playerZ + 1.1;

    const hpBeforeBlock = sim.playerHp;
    sim.consumeEvents();
    sim.update(0.03, makeInput({ held: { triggerLeft: true } }));
    const blockedDmg = hpBeforeBlock - sim.playerHp;
    expect(blockedDmg).toBeGreaterThan(0);
    expect(blockedDmg).toBeLessThanOrEqual(Math.ceil(12 * (1 - BLOCK_DAMAGE_REDUCTION)) + 1);
    expect(sim.consumeEvents().some((e) => e.type === "playerHurt" && e.blocked)).toBe(true);
  });

  it("launches enemies with Front Kick into bowling knockback and inflicts Mezzanine fall damage", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage());
    stepFrames(sim, 3);

    const frontPatron = sim.patrons[1];
    const behindPatron = sim.patrons[2];
    expect(frontPatron).toBeDefined();
    expect(behindPatron).toBeDefined();
    if (!frontPatron || !behindPatron) return;

    // Line up two patrons along +Z in open hall
    sim.setPlayerPose(0, 0, -2.5, 0, 0);
    frontPatron.x = 0;
    frontPatron.y = 0;
    frontPatron.z = -1.1;
    frontPatron.vx = 0;
    frontPatron.vz = 0;
    behindPatron.x = 0;
    behindPatron.y = 0;
    behindPatron.z = 0.25;
    behindPatron.vx = 0;
    behindPatron.vz = 0;

    const behindHpBefore = behindPatron.hp;
    sim.update(1 / 60, makeInput({ justPressed: { bumperLeft: true } }));
    stepFrames(sim, 30);

    expect(frontPatron.hp).toBeLessThanOrEqual(frontPatron.maxHp - KICK_DAMAGE);
    expect(behindPatron.hp).toBeLessThanOrEqual(behindHpBefore - KICK_BOWL_DAMAGE);
    expect(behindPatron.state).toBe("staggered");

    // Mezzanine balcony fall damage test: kick a mezzanine biker over the North railing
    const mezzBiker = sim.patrons.find((p) => p.id === "mezz-biker-1");
    expect(mezzBiker).toBeDefined();
    if (!mezzBiker) return;

    // Place right behind railing facing South (yaw = Math.PI)
    sim.setPlayerPose(-2.5, BAR_MEZZANINE_Y, 6.8, Math.PI, 0);
    mezzBiker.x = -2.5;
    mezzBiker.y = BAR_MEZZANINE_Y;
    mezzBiker.z = 5.65;
    mezzBiker.hp = 100;
    mezzBiker.state = "chase";
    mezzBiker.vx = 0;
    mezzBiker.vz = 0;

    sim.kickCooldown = 0;
    sim.kickTimer = 0;
    sim.playerStamina = 100;
    sim.update(1 / 60, makeInput({ justPressed: { bumperLeft: true } }));
    stepFrames(sim, 70);

    // Launched over railing onto main floor (y = 0) and took kick + fall damage
    expect(mezzBiker.y).toBeCloseTo(0, 1);
    expect(mezzBiker.hp).toBeLessThanOrEqual(100 - KICK_DAMAGE - FALL_DAMAGE_AMOUNT);
  });

  it("throws weapons as projectiles that damage enemies, shatter fragile bottles, and drop durable weapons", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage());
    stepFrames(sim, 3);

    const target = sim.patrons.find((p) => p.id === "table2-patron-4");
    expect(target).toBeDefined();
    if (!target) return;

    // 1. Throw beer-bottle at target across clear lane -> hits for throwDamage and shatters into glass
    target.x = 0.0;
    target.y = 0.0;
    target.z = 0.2;
    sim.setPlayerPose(0.0, 0, -2.8, 0, -0.05);
    sim.equipWeapon("beer-bottle");
    sim.consumeEvents();

    sim.update(1 / 60, makeInput({ justPressed: { actionTertiary: true } }));
    expect(sim.equippedWeapon).toBe("fists");
    expect(sim.projectiles).toHaveLength(1);

    stepFrames(sim, 25);
    expect(sim.projectiles).toHaveLength(0);
    expect(target.hp).toBe(target.maxHp - WEAPONS["beer-bottle"].throwDamage);
    expect(
      sim.consumeEvents().some((e) => e.type === "weaponBreak" && e.material === "glass"),
    ).toBe(true);

    // 2. Throw baseball-bat -> hits target and drops intact as pickup with durability - 1
    sim.setPlayerPose(target.x, 0, target.z - 2.6, 0, -0.05);
    sim.equipWeapon("baseball-bat");
    const pickupsBefore = sim.pickups.length;
    sim.update(1 / 60, makeInput({ justPressed: { actionTertiary: true } }));
    stepFrames(sim, 25);

    expect(sim.pickups.length).toBeGreaterThan(pickupsBefore);
    const droppedBat = sim.pickups.find(
      (p) => !p.collected && p.weaponId === "baseball-bat" && p.id.startsWith("drop-"),
    );
    expect(droppedBat).toBeDefined();
    expect(droppedBat?.durability).toBe(WEAPONS["baseball-bat"].durability - 1);
  });

  it("activates Shockwave at 50 Rage and Berserk at 100 Rage with damage boost and duration expiry", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage());
    stepFrames(sim, 3);

    const p1 = sim.patrons[1];
    const p2 = sim.patrons[2];
    expect(p1 && p2).toBeTruthy();
    if (!p1 || !p2) return;

    sim.setPlayerPose(0, 0, -1.0, 0, 0);
    p1.x = 1.6;
    p1.y = 0;
    p1.z = -1.0;
    p2.x = -1.8;
    p2.y = 0;
    p2.z = -1.0;

    // 1 bar (50 Rage) -> Shockwave
    sim.setRage(SHOCKWAVE_RAGE_COST);
    sim.consumeEvents();
    sim.update(1 / 60, makeInput({ justPressed: { actionSecondary: true } }));

    expect(sim.playerRage).toBe(0);
    expect(p1.hp).toBe(p1.maxHp - SHOCKWAVE_DAMAGE);
    expect(p2.hp).toBe(p2.maxHp - SHOCKWAVE_DAMAGE);
    expect(p1.state).toBe("staggered");
    expect(sim.consumeEvents().some((e) => e.type === "shockwave")).toBe(true);

    // 2 bars (100 Rage) -> Berserk
    sim.setRage(BERSERK_RAGE_COST);
    sim.consumeEvents();
    sim.update(1 / 60, makeInput({ justPressed: { actionSecondary: true } }));

    expect(sim.playerRage).toBe(0);
    expect(sim.berserkTimer).toBeCloseTo(BERSERK_DURATION_SEC, 2);
    expect(sim.consumeEvents().some((e) => e.type === "berserkStart")).toBe(true);

    // Advance past Berserk duration -> emits berserkEnd
    stepFrames(sim, Math.ceil((BERSERK_DURATION_SEC + 0.2) * 60));
    expect(sim.berserkTimer).toBe(0);
    expect(sim.consumeEvents().some((e) => e.type === "berserkEnd")).toBe(true);
  });

  it("runs free-for-all brawl AI with patron-vs-patron fighting, weapon scavenging, attacker cap, and Boss Katana drop", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage());
    stepFrames(sim, 3);
    sim.triggerBrawl();

    // Keep player out of harm's way on stage while patrons brawl across the room
    sim.setPlayerPose(9.0, 0.55, -5.0, -Math.PI / 2, 0);

    let sawPatronVsPatronHit = false;
    let maxWindupsObserved = 0;
    for (let step = 0; step < 260; step += 1) {
      sim.playerHp = PLAYER_MAX_HP;
      sim.update(1 / 30, makeInput());
      const events = sim.consumeEvents();
      if (events.some((e) => e.type === "hit" && !e.byPlayer)) {
        sawPatronVsPatronHit = true;
      }
      const windups = sim.patrons.filter(
        (p) => p.state === "windup" && p.targetKind === "player" && p.archetype !== "boss",
      ).length;
      if (windups > maxWindupsObserved) {
        maxWindupsObserved = windups;
      }
    }

    expect(sawPatronVsPatronHit).toBe(true);
    expect(maxWindupsObserved).toBeLessThanOrEqual(MAX_SIMULTANEOUS_CLOSE_ATTACKERS);

    // Entering Backroom activates Boss Big Red
    const boss = sim.patrons.find((p) => p.archetype === "boss");
    expect(boss).toBeDefined();
    if (!boss) return;

    sim.setPlayerPose(0, 0, 9.6, 0, 0);
    sim.update(1 / 60, makeInput());
    expect(sim.bossActive).toBe(true);
    expect(boss.state).not.toBe("calm");

    // Knocking out Boss Big Red drops his Katana as a pickup!
    sim.setPlayerPose(boss.x, boss.y, boss.z - 1.3, 0, 0);
    sim.equipWeapon("machete");
    boss.hp = 20;
    sim.triggerMeleeSwing(true);
    stepFrames(sim, 20);

    expect(boss.state).toBe("downed");
    const katanaPickup = sim.pickups.find((p) => !p.collected && p.weaponId === "katana");
    expect(katanaPickup).toBeDefined();
  });

  it("handles Victory, Defeat, persistent records, debug chaos helper, and angle/rank utilities", () => {
    const storage = createMemoryStorage();
    const sim = new BrawlSimulation(false, storage);
    stepFrames(sim, 3);

    // Test spawnTestChaos helper for E2E snapshots
    sim.spawnTestChaos(4);
    expect(sim.brawlActive).toBe(true);
    expect(sim.getKoCount()).toBeGreaterThanOrEqual(4);
    expect(sim.bloodSplatterCount).toBeGreaterThan(0);

    // Snapshots & freeze guard
    sim.frozen = true;
    const prevElapsed = sim.elapsedSec;
    sim.update(0.05, makeInput({ moveY: -1 }));
    expect(sim.elapsedSec).toBe(prevElapsed);
    sim.frozen = false;

    sim.applyMouseLook(100, -50);
    const snap = sim.getStateSnapshot();
    expect(snap.mode).toBe("playing");
    expect(snap.totalPatrons).toBe(22);
    expect(snap.zone).toBe("main-hall");

    // Trigger Victory & check storage persistence
    sim.score = 4500;
    sim.elapsedSec = 95;
    sim.maxCombo = 9;
    sim.parryCount = 3;
    sim.setVictory();
    expect(sim.mode).toBe("victory");
    expect(sim.lastRank).toBe("S");
    expect(sim.lastRunWasNewRecord).toBe(true);

    const loaded = loadBarRecords(storage);
    expect(loaded.wins).toBe(1);
    expect(loaded.bestScore).toBeGreaterThanOrEqual(4500);
    expect(loaded.bestTimeSec).toBe(95);
    expect(loaded.bestCombo).toBe(9);

    // Faster win updates bestTimeSec downward while preserving higher bestScore
    const saved2 = saveBarRecord({ score: 3000, timeSec: 72, maxCombo: 5, won: true }, storage);
    expect(saved2.records.bestTimeSec).toBe(72);
    expect(saved2.records.bestScore).toBe(loaded.bestScore);
    expect(saved2.records.wins).toBe(2);

    // End menu restart -> Defeat transition
    sim.update(1 / 60, makeInput({ justPressed: { confirm: true } }));
    expect(sim.mode).toBe("playing");
    expect(sim.playerX).toBe(PLAYER_SPAWN.x);
    sim.setDefeat();
    expect(sim.mode).toBe("defeat");
    expect(sim.playerHp).toBe(0);

    // Pure math & rank helpers
    expect(wrapAngle(Math.PI * 3)).toBeCloseTo(Math.PI, 4);
    expect(wrapAngle(-Math.PI * 3)).toBeCloseTo(-Math.PI, 4);
    expect(lerpAngle(0, Math.PI / 2, 0.5)).toBeCloseTo(Math.PI / 4, 4);
    expect(computeBarRank(5000, 90, 4, 10)).toBe("S");
    expect(computeBarRank(3900, 150, 0, 2)).toBe("A");
    expect(computeBarRank(2900, 150, 0, 2)).toBe("B");
    expect(computeBarRank(1200, 200, 0, 0)).toBe("C");
  });

  it("supports player jumping onto tables and attackLockUntilRelease pointer-lock latch", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage());
    stepFrames(sim, 3);

    // Jump onto Table 2 (center X: 1.6, Z: -4.4, H = 0.82)
    sim.setPlayerPose(1.6, 0, -5.5, 0, 0);
    sim.update(1 / 60, makeInput({ justPressed: { actionPrimary: true }, moveY: -1 }));
    expect(sim.playerGrounded).toBe(false);
    stepFrames(sim, 12, 1 / 60, makeInput({ moveY: -1 }));
    stepFrames(sim, 18, 1 / 60, makeInput());
    expect(sim.playerY).toBeCloseTo(0.82, 2);
    expect(sim.playerGrounded).toBe(true);

    // Pointer-lock click latch prevents accidental attack until button is released
    sim.attackLockUntilRelease = true;
    sim.update(
      1 / 60,
      makeInput({ held: { triggerRight: true }, justPressed: { triggerRight: true } }),
    );
    expect(sim.isChargingAttack).toBe(false);
    expect(sim.attackLockUntilRelease).toBe(true);
    sim.update(1 / 60, makeInput({ held: { triggerRight: false } }));
    expect(sim.attackLockUntilRelease).toBe(false);
  });

  it("navigates patrons cleanly UP from main floor to mezzanine and DOWN from mezzanine east & west wings without getting stuck", () => {
    // 1. Climb UP: patron directly west of stairs-under-base -> chases player on North Mezzanine
    const simUp = new BrawlSimulation(false, createMemoryStorage());
    simUp.triggerBrawl();
    // Knock out everyone except one test biker so separation doesn't interfere
    const climber = simUp.patrons.find((p) => p.id === "bar-biker-1");
    expect(climber).toBeDefined();
    if (!climber) return;
    for (const p of simUp.patrons) {
      if (p !== climber) {
        p.state = "downed";
        p.hp = 0;
      }
    }
    climber.x = 2.2;
    climber.y = 0;
    climber.z = 4.4;
    climber.vx = 0;
    climber.vz = 0;
    climber.lastHitByPlayer = true;
    simUp.setPlayerPose(1.5, BAR_MEZZANINE_Y, 6.4, Math.PI, 0);

    for (let i = 0; i < 420; i += 1) {
      simUp.playerHp = PLAYER_MAX_HP;
      simUp.update(1 / 30, makeInput());
    }
    expect(climber.y).toBeCloseTo(BAR_MEZZANINE_Y, 1);
    expect(climber.z).toBeGreaterThan(5.2);

    // 2. Descend DOWN from Mezzanine East side (x > 6.3, z > 5.2, behind railing-north-east)
    const simDownEast = new BrawlSimulation(false, createMemoryStorage());
    simDownEast.triggerBrawl();
    const eastPatron = simDownEast.patrons.find((p) => p.id === "mezz-bruiser-3");
    expect(eastPatron).toBeDefined();
    if (!eastPatron) return;
    for (const p of simDownEast.patrons) {
      if (p !== eastPatron) {
        p.state = "downed";
        p.hp = 0;
      }
    }
    eastPatron.x = 8.6;
    eastPatron.y = BAR_MEZZANINE_Y;
    eastPatron.z = 6.8;
    eastPatron.vx = 0;
    eastPatron.vz = 0;
    eastPatron.lastHitByPlayer = true;
    simDownEast.setPlayerPose(0.5, 0, -1.5, 0, 0);

    for (let i = 0; i < 420; i += 1) {
      simDownEast.playerHp = PLAYER_MAX_HP;
      simDownEast.update(1 / 30, makeInput());
    }
    expect(eastPatron.y).toBeLessThan(0.2);
    expect(
      Math.hypot(eastPatron.x - simDownEast.playerX, eastPatron.z - simDownEast.playerZ),
    ).toBeLessThan(4.0);

    // 3. Descend DOWN from West Mezzanine wing (x < -8.8, z < 5.2)
    const simDownWest = new BrawlSimulation(false, createMemoryStorage());
    simDownWest.triggerBrawl();
    const westPatron = simDownWest.patrons.find((p) => p.id === "mezz-biker-4");
    expect(westPatron).toBeDefined();
    if (!westPatron) return;
    for (const p of simDownWest.patrons) {
      if (p !== westPatron) {
        p.state = "downed";
        p.hp = 0;
      }
    }
    westPatron.x = -10.4;
    westPatron.y = BAR_MEZZANINE_Y;
    westPatron.z = -1.5;
    westPatron.vx = 0;
    westPatron.vz = 0;
    westPatron.lastHitByPlayer = true;
    simDownWest.setPlayerPose(2.0, 0, -1.0, 0, 0);

    for (let i = 0; i < 620; i += 1) {
      simDownWest.playerHp = PLAYER_MAX_HP;
      simDownWest.update(1 / 30, makeInput());
    }
    expect(westPatron.y).toBeLessThan(0.2);
  });

  it("marks all 22 patrons KO'd and assigns realistic elapsed time when setVictory is triggered at 0s", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage());
    expect(sim.elapsedSec).toBe(0);
    expect(sim.getKoCount()).toBe(0);

    sim.setVictory();
    const snap = sim.getStateSnapshot();
    expect(snap.mode).toBe("victory");
    expect(snap.koCount).toBe(22);
    expect(snap.remainingPatrons).toBe(0);
    expect(snap.elapsedSec).toBeGreaterThanOrEqual(30);
  });

  it("switches levels via selectLevel, cycleLevel, and menu Left/Right/LB/RB while bumping worldRevision", () => {
    const storage = createMemoryStorage();
    const sim = new BrawlSimulation(true, storage);
    expect(sim.levelId).toBe("biker-bar");
    expect(sim.worldRevision).toBe(1);
    expect(sim.patrons).toHaveLength(22);

    // Menu Right cycles biker-bar -> disco
    sim.update(1 / 60, makeInput({ justPressed: { right: true } }));
    expect(sim.levelId).toBe("disco");
    expect(sim.mode).toBe("menu");
    expect(sim.worldRevision).toBe(2);
    expect(sim.patrons).toHaveLength(22);
    let snap = sim.getStateSnapshot();
    expect(snap.levelId).toBe("disco");
    expect(snap.levelTitle).toBe("The Disco");
    expect(snap.levelMusicTheme).toBe("disco");
    expect(snap.bossName).toBe("The Black Dragon");

    // Menu RB cycles disco -> prison
    sim.update(1 / 60, makeInput({ justPressed: { bumperRight: true } }));
    expect(sim.levelId).toBe("prison");
    expect(sim.worldRevision).toBe(3);
    expect(sim.patrons).toHaveLength(24);
    snap = sim.getStateSnapshot();
    expect(snap.levelId).toBe("prison");
    expect(snap.levelTitle).toBe("The Prison");
    expect(snap.levelMusicTheme).toBe("prison");
    expect(snap.bossName).toBe("Iron Jaw");

    // Menu Left wraps back prison -> disco; LB cycles disco -> biker-bar; Left wraps biker-bar -> prison
    sim.update(1 / 60, makeInput({ justPressed: { left: true } }));
    expect(sim.levelId).toBe("disco");
    sim.update(1 / 60, makeInput({ justPressed: { bumperLeft: true } }));
    expect(sim.levelId).toBe("biker-bar");
    sim.cycleLevel(-1);
    expect(sim.levelId).toBe("prison");

    // Opening How to Play ignores Left/Right level switching
    sim.howToPlayOpen = true;
    sim.update(1 / 60, makeInput({ justPressed: { right: true } }));
    expect(sim.levelId).toBe("prison");
  });

  it("supports all 5 new signature weapons (pimp-cane, nunchucks, police-baton, cafeteria-tray, dumbbell) in combat & throwing", () => {
    const newWeapons: readonly PickupWeaponId[] = [
      "pimp-cane",
      "nunchucks",
      "police-baton",
      "cafeteria-tray",
      "dumbbell",
    ];
    for (const weaponId of newWeapons) {
      const sim = new BrawlSimulation(false, createMemoryStorage(), "disco");
      stepFrames(sim, 3);
      const target = sim.patrons.find((p) => p.id === "disco-pimp");
      expect(target).toBeDefined();
      if (!target) continue;

      sim.setPlayerPose(target.x, target.y, target.z - 1.35, 0, 0);
      sim.equipWeapon(weaponId);
      const spec = getWeaponSpec(weaponId);
      const hpBefore = target.hp;

      sim.triggerMeleeSwing(false);
      stepFrames(sim, 22);
      expect(target.hp, `${weaponId} light damage`).toBe(hpBefore - spec.lightDamage);
      expect(sim.weaponDurability).toBe(spec.durability - 1);

      // Throwing durable new weapon damages target and drops pickup
      target.hp = 200;
      sim.setPlayerPose(target.x, target.y, target.z - 2.4, 0, -0.05);
      sim.throwEquippedWeapon();
      stepFrames(sim, 25);
      expect(target.hp, `${weaponId} throw damage`).toBe(200 - spec.throwDamage);
    }
  });

  it("runs The Disco scenario: The Pimp cane drop, Black Dragon Katana Boss, VIP Balcony stair AI, and spawnTestChaos", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage(), "disco");
    stepFrames(sim, 3);

    // 1. The Pimp spawns with pimp-cane and drops it on KO
    const pimp = sim.patrons.find((p) => p.id === "disco-pimp");
    expect(pimp?.weaponId).toBe("pimp-cane");
    if (!pimp) return;

    sim.setPlayerPose(pimp.x, pimp.y, pimp.z - 1.3, 0, 0);
    sim.equipWeapon("katana");
    pimp.hp = 10;
    sim.triggerMeleeSwing(true);
    stepFrames(sim, 20);
    expect(pimp.state).toBe("downed");
    expect(
      sim.pickups.some(
        (p) => !p.collected && p.weaponId === "pimp-cane" && p.id.startsWith("drop-"),
      ),
    ).toBe(true);

    // 2. Entering North VIP Office activates Boss The Black Dragon who drops Katana on KO
    const boss = sim.patrons.find((p) => p.id === "boss-black-dragon");
    expect(boss?.archetype).toBe("boss");
    expect(boss?.weaponId).toBe("katana");
    if (!boss) return;

    sim.setPlayerPose(0, 0, 9.8, 0, 0);
    sim.update(1 / 60, makeInput());
    expect(sim.bossActive).toBe(true);
    expect(sim.toast?.text).toContain("THE BLACK DRAGON");

    sim.setPlayerPose(boss.x, boss.y, boss.z - 1.3, 0, 0);
    boss.hp = 10;
    sim.triggerMeleeSwing(true);
    stepFrames(sim, 20);
    expect(boss.state).toBe("downed");
    expect(sim.pickups.some((p) => !p.collected && p.weaponId === "katana")).toBe(true);

    // 3. Disco stair AI: climb UP from dance floor to East VIP Balcony & descend DOWN from North of VIP table
    const simUp = new BrawlSimulation(false, createMemoryStorage(), "disco");
    simUp.triggerBrawl();
    const climber = simUp.patrons.find((p) => p.id === "disco-dancer-4");
    expect(climber).toBeDefined();
    if (!climber) return;
    for (const p of simUp.patrons) {
      if (p !== climber) {
        p.state = "downed";
        p.hp = 0;
      }
    }
    climber.x = 7.5;
    climber.y = 0;
    climber.z = -3.0;
    climber.lastHitByPlayer = true;
    simUp.setPlayerPose(9.5, 3.2, 1.0, Math.PI, 0);
    for (let i = 0; i < 420; i += 1) {
      simUp.playerHp = PLAYER_MAX_HP;
      simUp.update(1 / 30, makeInput());
    }
    expect(climber.y).toBeCloseTo(3.2, 1);

    const simDown = new BrawlSimulation(false, createMemoryStorage(), "disco");
    simDown.triggerBrawl();
    const vip = simDown.patrons.find((p) => p.id === "disco-vip-3");
    expect(vip).toBeDefined();
    if (!vip) return;
    for (const p of simDown.patrons) {
      if (p !== vip) {
        p.state = "downed";
        p.hp = 0;
      }
    }
    vip.lastHitByPlayer = true;
    simDown.setPlayerPose(2.0, 0, -4.0, 0, 0);
    for (let i = 0; i < 460; i += 1) {
      simDown.playerHp = PLAYER_MAX_HP;
      simDown.update(1 / 30, makeInput());
    }
    expect(vip.y).toBeLessThan(0.2);

    // 4. spawnTestChaos on Disco works cleanly
    const simChaos = new BrawlSimulation(true, createMemoryStorage(), "disco");
    simChaos.spawnTestChaos(4);
    expect(simChaos.brawlActive).toBe(true);
    expect(simChaos.equippedWeapon).toBe("pimp-cane");
    expect(simChaos.getKoCount()).toBeGreaterThanOrEqual(4);
  });

  it("runs The Prison scenario: yellow-line riot trigger, Guard non-friendly-fire AI, Iron Jaw Machete, and Catwalk stair AI", () => {
    // 1. Crossing East yellow restricted line while calm triggers PRISON RIOT!
    const simLine = new BrawlSimulation(false, createMemoryStorage(), "prison");
    stepFrames(simLine, 3);
    expect(simLine.brawlActive).toBe(false);

    simLine.setPlayerPose(9.5, 0, 0.0, Math.PI / 2, 0);
    stepFrames(simLine, 12, 1 / 60, makeInput({ moveY: -1 }));
    expect(simLine.playerX).toBeGreaterThan(9.65);
    expect(simLine.brawlActive).toBe(true);
    expect(simLine.toast?.text).toContain("YELLOW LINE");

    // 2. Guard faction AI: Guards NEVER target or damage each other during riot
    const simGuards = new BrawlSimulation(false, createMemoryStorage(), "prison");
    simGuards.triggerBrawl();
    const guards = simGuards.patrons.filter((p) => p.faction === "guard");
    expect(guards).toHaveLength(5);
    for (const g of guards) {
      if (g.id === "guard-catwalk-east" || g.id === "guard-catwalk-north") {
        expect(g.weaponId).toBe("pistol");
      } else {
        expect(g.weaponId).toBe("police-baton");
      }
    }

    // Isolate only the 5 guards on the cafeteria floor so if guards ever targeted guards, they would fight!
    for (const p of simGuards.patrons) {
      if (p.faction !== "guard") {
        p.state = "downed";
        p.hp = 0;
      } else {
        p.x = 0.0 + (p.index % 3) * 0.8;
        p.y = 0;
        p.z = -2.0;
      }
    }
    // Park player far away on the stage/weight room
    simGuards.setPlayerPose(6.0, 0, -8.2, 0, 0);
    for (let i = 0; i < 120; i += 1) {
      simGuards.playerHp = PLAYER_MAX_HP;
      simGuards.update(1 / 30, makeInput());
    }
    for (const g of guards) {
      expect(g.hp, `Guard ${g.id} took zero friendly fire from fellow guards`).toBe(g.maxHp);
      expect(g.targetKind).toBe("player");
    }

    // 3. Boss Iron Jaw carries machete and drops it on KO
    const simBoss = new BrawlSimulation(false, createMemoryStorage(), "prison");
    stepFrames(simBoss, 3);
    const boss = simBoss.patrons.find((p) => p.id === "boss-iron-jaw");
    expect(boss?.weaponId).toBe("machete");
    if (!boss) return;
    simBoss.setPlayerPose(2.1, 0, 10.6, 0, 0);
    simBoss.update(1 / 60, makeInput());
    expect(simBoss.bossActive).toBe(true);
    simBoss.setPlayerPose(boss.x, boss.y, boss.z - 1.3, 0, 0);
    simBoss.equipWeapon("dumbbell");
    boss.hp = 10;
    simBoss.triggerMeleeSwing(true);
    stepFrames(simBoss, 20);
    expect(boss.state).toBe("downed");
    expect(simBoss.pickups.some((p) => !p.collected && p.weaponId === "machete")).toBe(true);

    // 4. Prison Catwalk stair AI: climb UP from cafeteria & descend DOWN from East Catwalk
    const simUp = new BrawlSimulation(false, createMemoryStorage(), "prison");
    simUp.triggerBrawl();
    const inmate = simUp.patrons.find((p) => p.id === "inmate-6");
    expect(inmate).toBeDefined();
    if (!inmate) return;
    for (const p of simUp.patrons) {
      if (p !== inmate) {
        p.state = "downed";
        p.hp = 0;
      }
    }
    inmate.x = -7.8;
    inmate.y = 0;
    inmate.z = 4.2;
    inmate.lastHitByPlayer = true;
    simUp.setPlayerPose(-2.5, 3.2, 8.7, Math.PI, 0);
    for (let i = 0; i < 480; i += 1) {
      simUp.playerHp = PLAYER_MAX_HP;
      simUp.update(1 / 30, makeInput());
    }
    expect(inmate.y).toBeCloseTo(3.2, 1);

    const simDown = new BrawlSimulation(false, createMemoryStorage(), "prison");
    simDown.triggerBrawl();
    const eastGuard = simDown.patrons.find((p) => p.id === "guard-catwalk-east");
    expect(eastGuard).toBeDefined();
    if (!eastGuard) return;
    for (const p of simDown.patrons) {
      if (p !== eastGuard) {
        p.state = "downed";
        p.hp = 0;
      }
    }
    eastGuard.lastHitByPlayer = true;
    simDown.setPlayerPose(-4.0, 0, -2.5, 0, 0);
    for (let i = 0; i < 720; i += 1) {
      simDown.playerHp = PLAYER_MAX_HP;
      simDown.update(1 / 30, makeInput());
    }
    expect(eastGuard.y).toBeLessThan(0.2);

    // 5. spawnTestChaos on Prison works cleanly
    const simChaos = new BrawlSimulation(true, createMemoryStorage(), "prison");
    simChaos.spawnTestChaos(4);
    expect(simChaos.brawlActive).toBe(true);
    expect(simChaos.equippedWeapon).toBe("police-baton");
    expect(simChaos.getKoCount()).toBeGreaterThanOrEqual(4);
  });

  it("migrates legacy v1 records into biker-bar and persists per-level records independently in v2", () => {
    const storage = createMemoryStorage();
    // Seed legacy v1 record
    storage.setItem(
      RECORDS_STORAGE_KEY,
      JSON.stringify({ bestScore: 4120, bestTimeSec: 88, bestCombo: 11, wins: 3 }),
    );

    const migrated = loadAllLevelRecords(storage);
    expect(migrated["biker-bar"]).toEqual({
      bestScore: 4120,
      bestTimeSec: 88,
      bestCombo: 11,
      wins: 3,
    });
    expect(migrated.disco).toEqual({ bestScore: 0, bestTimeSec: 0, bestCombo: 0, wins: 0 });
    expect(migrated.prison).toEqual({ bestScore: 0, bestTimeSec: 0, bestCombo: 0, wins: 0 });

    // Winning on Disco writes v2 while preserving migrated biker-bar record
    const sim = new BrawlSimulation(false, storage, "disco");
    sim.score = 3900;
    sim.elapsedSec = 94;
    sim.maxCombo = 8;
    sim.setVictory();

    expect(storage.getItem(RECORDS_STORAGE_KEY_V2)).not.toBeNull();
    expect(loadBarRecords(storage, "biker-bar").bestScore).toBe(4120);
    expect(loadBarRecords(storage, "biker-bar").wins).toBe(3);
    expect(loadBarRecords(storage, "disco").wins).toBe(1);
    expect(loadBarRecords(storage, "disco").bestTimeSec).toBe(94);
    expect(loadBarRecords(storage, "prison").wins).toBe(0);

    // Selecting levels updates sim.records to match the active level
    sim.selectLevel("biker-bar", true);
    expect(sim.records.bestScore).toBe(4120);
    sim.selectLevel("prison", true);
    expect(sim.records.bestScore).toBe(0);
    sim.selectLevel("disco", true);
    expect(sim.records.wins).toBe(1);
  });

  it("navigates all tricky backroom, bar, DJ booth, solitary, and U-catwalk patrons to the player with zero soft-locks", () => {
    const verifyPatronReachesTarget = (
      levelId: "biker-bar" | "disco" | "prison",
      patronId: string,
      targetX: number,
      targetY: number,
      targetZ: number,
      maxSteps = 420,
    ): void => {
      const sim = new BrawlSimulation(false, createMemoryStorage(), levelId);
      sim.triggerBrawl();
      sim.activateBoss();
      const patron = sim.patrons.find((p) => p.id === patronId);
      expect(patron, `missing patron ${patronId} in ${levelId}`).toBeDefined();
      if (!patron) return;

      for (const p of sim.patrons) {
        if (p !== patron) {
          p.state = "downed";
          p.hp = 0;
        }
      }
      patron.lastHitByPlayer = true;
      sim.setPlayerPose(targetX, targetY, targetZ, 0, 0);

      let reached = false;
      for (let step = 0; step < maxSteps; step += 1) {
        sim.playerHp = PLAYER_MAX_HP;
        sim.update(1 / 30, makeInput());
        const dXZ = Math.hypot(patron.x - targetX, patron.z - targetZ);
        const dY = Math.abs(patron.y - targetY);
        if (dXZ <= 2.4 && dY <= 0.8) {
          reached = true;
          break;
        }
      }
      expect(
        reached,
        `${levelId}:${patronId} failed to reach (${String(targetX)},${String(targetY)},${String(targetZ)}); ended at (${patron.x.toFixed(2)},${patron.y.toFixed(2)},${patron.z.toFixed(2)})`,
      ).toBe(true);
    };

    // Biker Bar: Sal exits hollow Island Bar, Big Red & Butch exit Backroom to West hall, Mezzanine corner turn
    verifyPatronReachesTarget("biker-bar", "bartender-sal", 0.0, 0, -4.5);
    verifyPatronReachesTarget("biker-bar", "boss-big-red", -6.0, 0, -2.0);
    verifyPatronReachesTarget("biker-bar", "kitchen-bruiser", -6.0, 0, -2.0);
    verifyPatronReachesTarget("biker-bar", "mezz-biker-4", 2.0, 3.2, 6.8);

    // The Disco: DJ Disco Stu exits concave console pocket, Rico exits West Bar, Black Dragon & bodyguards exit VIP Office
    verifyPatronReachesTarget("disco", "disco-dj", 0.0, 0, -2.0);
    verifyPatronReachesTarget("disco", "disco-bartender", 0.0, 0, 0.0);
    verifyPatronReachesTarget("disco", "boss-black-dragon", -6.0, 0, -2.0);
    verifyPatronReachesTarget("disco", "disco-guard-1", 6.0, 0, -2.0);
    verifyPatronReachesTarget("disco", "disco-vip-3", 0.0, 0, -2.0, 560);

    // The Prison: Boss Iron Jaw exits Solitary around divider + off-center doorway, Cookie exits Kitchen, East Guard traverses U-catwalk to West arm
    verifyPatronReachesTarget("prison", "boss-iron-jaw", -4.0, 0, -2.0, 520);
    verifyPatronReachesTarget("prison", "prison-cook", -4.0, 0, -2.0, 520);
    verifyPatronReachesTarget("prison", "guard-catwalk-east", -11.5, 3.2, -2.0, 820);
  });

  it("clamps dropped weapons inside arena walls, prevents mid-swing pickup swaps, and resets venue on openMainMenu", () => {
    // 1. KO The Pimp right against the West Disco wall -> Gold Pimp Cane stays inside bounds & is pickupable
    const sim = new BrawlSimulation(false, createMemoryStorage(), "disco");
    stepFrames(sim, 3);
    const pimp = sim.patrons.find((p) => p.id === "disco-pimp");
    expect(pimp?.weaponId).toBe("pimp-cane");
    if (!pimp) return;

    pimp.x = -11.45;
    pimp.y = 0;
    pimp.z = 4.4;
    pimp.hp = 10;
    sim.setPlayerPose(-10.1, 0, 4.4, -Math.PI / 2, 0);
    sim.equipWeapon("baseball-bat");
    sim.triggerMeleeSwing(true);
    stepFrames(sim, 20);

    expect(pimp.state).toBe("downed");
    const droppedCane = sim.pickups.find(
      (p) => !p.collected && p.weaponId === "pimp-cane" && p.id.startsWith("drop-"),
    );
    expect(droppedCane).toBeDefined();
    expect(droppedCane?.x).toBeGreaterThanOrEqual(-12.0 + 0.23);

    // Aim at the dropped Gold Pimp Cane and pick it up cleanly
    if (droppedCane) {
      sim.setPlayerPose(droppedCane.x + 1.0, 0, droppedCane.z, -Math.PI / 2, -0.45);
      expect(sim.tryPickupTargetedWeapon()).toBe(true);
      expect(sim.equippedWeapon).toBe("pimp-cane");
    }

    // 2. Pressing pickup mid-swing does NOT swap weapon or corrupt durability
    const nearPickup = sim.pickups.find((p) => !p.collected && p.id === "wp-disco-bottle-2");
    if (nearPickup) {
      sim.setPlayerPose(nearPickup.x + 1.0, 0, nearPickup.z, -Math.PI / 2, -0.2);
      sim.equipWeapon("pimp-cane");
      sim.triggerMeleeSwing(false);
      expect(sim.swingTimer).toBeGreaterThan(0);
      sim.update(1 / 60, makeInput({ justPressed: { bumperRight: true } }));
      expect(sim.equippedWeapon).toBe("pimp-cane");
    }

    // 3. Returning to Main Menu after Victory resets corpses & brawl state cleanly
    sim.setVictory();
    expect(sim.mode).toBe("victory");
    expect(sim.getRemainingPatrons()).toBe(0);
    sim.activateEndOption("menu");
    expect(sim.mode).toBe("menu");
    expect(sim.brawlActive).toBe(false);
    expect(sim.getRemainingPatrons()).toBe(sim.patrons.length);
  });

  it("ensures every world weapon pickup across all 3 levels is targetable and collectible", () => {
    for (const levelId of ["biker-bar", "disco", "prison"] as const) {
      const sim = new BrawlSimulation(false, createMemoryStorage(), levelId);
      const totalPickups = sim.pickups.length;
      expect(totalPickups).toBeGreaterThanOrEqual(20);

      for (const wp of sim.level.weapons) {
        const fresh = new BrawlSimulation(false, createMemoryStorage(), levelId);
        // Find an unobstructed standing spot within 1.4m of the pickup on its floor elevation
        const baseY =
          wp.y >= 3.0 ? 3.2 : wp.y >= 0.5 && wp.y <= 0.75 && levelId === "disco" ? 0.72 : 0;
        const offsets: readonly (readonly [number, number])[] = [
          [0, -1.2],
          [0, 1.2],
          [-1.2, 0],
          [1.2, 0],
          [-0.9, -0.9],
          [0.9, -0.9],
          [-0.9, 0.9],
          [0.9, 0.9],
        ];
        let picked = false;
        for (const [ox, oz] of offsets) {
          const px = wp.x + ox;
          const pz = wp.z + oz;
          const dx = wp.x - px;
          const dz = wp.z - pz;
          const dy = wp.y + 0.25 - (baseY + 1.62);
          const yaw = Math.atan2(dx, dz);
          const pitch = Math.atan2(dy, Math.hypot(dx, dz));
          fresh.setPlayerPose(px, baseY, pz, yaw, pitch);
          if (fresh.targetedPickup?.id === wp.id && fresh.tryPickupTargetedWeapon()) {
            picked = true;
            break;
          }
        }
        expect(picked, `${levelId} pickup ${wp.id} must be targetable & collectible`).toBe(true);
      }
    }
  });

  it("blocks melee, kick, shockwave, patron attacks, and weapon pickups across solid walls & Prison solitary bars", () => {
    // Test across Biker Bar backroom partition wall (Z = 9.0..9.35, X = -5.0..-1.35)
    const sim = new BrawlSimulation(false, createMemoryStorage(), "biker-bar");
    sim.triggerBrawl();
    const target = sim.patrons[0];
    expect(target).toBeDefined();
    if (!target) return;

    // Place player on South side (Z = 8.4) and patron on North side (Z = 9.9) separated by the wall
    for (const p of sim.patrons) {
      if (p !== target) {
        p.state = "downed";
        p.hp = 0;
      }
    }
    target.x = -3.0;
    target.y = 0;
    target.z = 9.9;
    target.hp = 100;
    target.state = "chase";
    target.attackCooldown = 0;
    sim.setPlayerPose(-3.0, 0, 8.4, 0, 0);

    // 1. Targeting metric must report NOT in strike range through wall
    expect(sim.enemyInStrikeRange).toBe(false);

    // 2. Melee swing must NOT hit patron through wall
    sim.equipWeapon("katana");
    sim.triggerMeleeSwing(true);
    for (let i = 0; i < 20; i += 1) {
      sim.update(1 / 60, makeInput());
    }
    expect(target.hp).toBe(100);

    // 3. Front Kick must NOT hit patron through wall
    sim.setPlayerPose(-3.0, 0, 8.4, 0, 0);
    target.x = -3.0;
    target.z = 9.9;
    sim.startFrontKick();
    for (let i = 0; i < 20; i += 1) {
      sim.update(1 / 60, makeInput());
    }
    expect(target.hp).toBe(100);

    // 4. Shockwave must NOT hit patron through wall
    sim.setPlayerPose(-3.0, 0, 8.4, 0, 0);
    target.x = -3.0;
    target.z = 9.9;
    sim.triggerPower("shockwave", true);
    expect(target.hp).toBe(100);

    // 5. Patron windup/attack must NOT hurt player through wall
    const hpBefore = sim.playerHp;
    target.x = -3.0;
    target.z = 9.9;
    target.state = "windup";
    target.stateTimer = 0.01;
    target.targetKind = "player";
    sim.update(0.05, makeInput());
    expect(sim.playerHp).toBe(hpBefore);

    // 6. Weapon pickup must NOT be targetable through Prison solitary bars (X = 1.85..2.05)
    const prisonSim = new BrawlSimulation(false, createMemoryStorage(), "prison");
    prisonSim.pickups.push({
      id: "solitary-test-wp",
      weaponId: "machete",
      durability: 10,
      x: 2.6,
      y: 0,
      z: 13.5,
      yaw: 0,
      isMooseMachete: false,
      collected: false,
    });
    prisonSim.setPlayerPose(1.3, 0, 13.5, Math.PI / 2, -0.4);
    expect(prisonSim.targetedPickup?.id).not.toBe("solitary-test-wp");
  });

  it("raycasts walls before swept patron collision on thrown projectiles (no wall-bangs, no tunneling)", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage(), "biker-bar");
    const target = sim.patrons[0];
    expect(target).toBeDefined();
    if (!target) return;
    for (const p of sim.patrons) {
      if (p !== target) {
        p.state = "downed";
        p.hp = 0;
      }
    }

    // Patron directly behind thin backroom wall (Z = 9.0..9.35); projectile starts at Z = 8.8 heading +Z
    target.x = -3.0;
    target.y = 0;
    target.z = 9.65;
    target.hp = 100;
    target.state = "calm";
    sim.projectiles.push({
      id: "wall-test-proj",
      weaponId: "baseball-bat",
      durability: 5,
      x: -3.0,
      y: 1.2,
      z: 8.85,
      vx: 0,
      vy: 0,
      vz: 18,
      yaw: 0,
      spin: 0,
      ageSec: 0,
      fromPlayer: true,
    });
    sim.update(0.05, makeInput());
    // Projectile must stop at wall, NOT hit patron behind wall
    expect(target.hp).toBe(100);
    expect(sim.projectiles).toHaveLength(0);

    // Swept collision in open room: fast throw skipping past patron center in a single 0.05s step still hits!
    target.x = 0.0;
    target.y = 0;
    target.z = 0.0;
    target.hp = 100;
    target.state = "calm";
    sim.projectiles.push({
      id: "sweep-test-proj",
      weaponId: "baseball-bat",
      durability: 5,
      x: 0.0,
      y: 1.2,
      z: -0.9,
      vx: 0,
      vy: 0,
      vz: 36, // 1.8m in 0.05s — endpoint at +0.9m would miss a point-only check!
      yaw: 0,
      spin: 0,
      ageSec: 0,
      fromPlayer: true,
    });
    sim.update(0.05, makeInput());
    expect(target.hp).toBeLessThan(100);
  });

  it("navigates horizontal Victory/Defeat row with Left/Right & D-Pad, removes collected pickups, and suppresses input when debugPanelPaused", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage(), "biker-bar");

    // 1. Removing collected pickups immediately prevents unbounded array growth
    const initialCount = sim.pickups.length;
    const p0 = sim.pickups[0];
    expect(p0).toBeDefined();
    if (p0) {
      sim.setPlayerPose(p0.x, p0.y >= 3 ? 3.2 : 0, p0.z - 0.9, 0, -0.4);
      expect(sim.tryPickupTargetedWeapon()).toBe(true);
      expect(sim.pickups.length).toBe(initialCount - 1);
      expect(sim.pickups.some((p) => p.id === p0.id)).toBe(false);
    }

    // 2. Victory/Defeat end screen accepts left/right and dpadLeft/dpadRight
    sim.setVictory();
    expect(sim.endSelectedIndex).toBe(0);
    sim.update(1 / 60, makeInput({ justPressed: { right: true } }));
    expect(sim.endSelectedIndex).toBe(1);
    sim.update(1 / 60, makeInput({ justPressed: { dpadRight: true } }));
    expect(sim.endSelectedIndex).toBe(2);
    sim.update(1 / 60, makeInput({ justPressed: { left: true } }));
    expect(sim.endSelectedIndex).toBe(1);
    sim.update(1 / 60, makeInput({ justPressed: { dpadLeft: true } }));
    expect(sim.endSelectedIndex).toBe(0);

    // 3. debugPanelPaused suppresses all input (pause, confirm, arrows) in every mode
    sim.debugPanelPaused = true;
    sim.update(1 / 60, makeInput({ justPressed: { right: true, confirm: true, cancel: true } }));
    expect(sim.mode).toBe("victory");
    expect(sim.endSelectedIndex).toBe(0);

    sim.debugPanelPaused = false;
    sim.resetRun(false);
    sim.debugPanelPaused = true;
    sim.update(1 / 60, makeInput({ justPressed: { pause: true } }));
    expect(sim.mode).toBe("playing");
  });

  it("enforces combat state guards, single defeat per tick, ceiling clamp, stair sticking, patron durability & mezzanine drop clamp", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage(), "biker-bar");

    // 1. Front Kick is blocked mid-swing and clears isBlocking when triggered cleanly
    sim.triggerMeleeSwing(false);
    expect(sim.swingTimer).toBeGreaterThan(0);
    sim.update(1 / 60, makeInput({ justPressed: { bumperLeft: true } }));
    expect(sim.kickTimer).toBe(0);

    sim.swingTimer = 0;
    sim.isBlocking = true;
    sim.startFrontKick();
    expect(sim.isBlocking).toBe(false);
    sim.kickTimer = 0;
    sim.kickCooldown = 0;

    // 2. Equipped weapon cannot be thrown during Berserk
    sim.equipWeapon("katana");
    sim.triggerPower("berserk", true);
    expect(sim.throwEquippedWeapon()).toBe(false);
    expect(sim.equippedWeapon).toBe("katana");
    sim.berserkTimer = 0;

    // 3. Ceiling clamp prevents jumping through the Biker Bar hanging canopy (bottomY = 3.07)
    sim.setPlayerPose(-5.6, 1.0, -0.5, 0, 0);
    sim.playerVy = 6.2;
    sim.playerGrounded = false;
    for (let i = 0; i < 20; i += 1) {
      sim.update(1 / 60, makeInput());
      expect(sim.playerY).toBeLessThanOrEqual(3.07 - (1.62 + 0.12) + 0.01);
    }

    // 4. Dropped weapon beneath mezzanine (y = 1.9 < mezzanineSupportY 2.1) stays on ground floor, not 3.2m deck
    sim.resetRun(false);
    sim.projectiles.push({
      id: "under-mezz-proj",
      weaponId: "baseball-bat",
      durability: 6,
      x: 0.0,
      y: 1.95,
      z: 7.5,
      vx: 0,
      vy: 0,
      vz: 15, // hits north wall at Z = 9.0 under north mezzanine (Z: 6.6..9.0)
      yaw: 0,
      spin: 0,
      ageSec: 0,
      fromPlayer: true,
    });
    for (let i = 0; i < 10; i += 1) {
      sim.update(0.05, makeInput());
    }
    const droppedUnderMezz = sim.pickups.find(
      (p) => p.weaponId === "baseball-bat" && p.id.startsWith("drop-"),
    );
    expect(droppedUnderMezz).toBeDefined();
    expect(droppedUnderMezz?.y).toBeLessThan(2.0);

    // 5. After setDefeat() in a tick, remaining patrons do NOT emit duplicate playerHurt events
    sim.resetRun(false);
    sim.triggerBrawl();
    sim.setPlayerPose(0, 0, 0, 0, 0);
    sim.playerHp = 5;
    const pA = sim.patrons[0];
    const pB = sim.patrons[1];
    expect(pA && pB).toBeTruthy();
    if (pA && pB) {
      for (const p of sim.patrons) {
        if (p !== pA && p !== pB) {
          p.state = "downed";
          p.hp = 0;
        }
      }
      for (const attacker of [pA, pB]) {
        attacker.x = 0.6;
        attacker.y = 0;
        attacker.z = 0;
        attacker.state = "windup";
        attacker.stateTimer = 0.01;
        attacker.targetKind = "player";
      }
      sim.consumeEvents();
      sim.update(0.05, makeInput());
      expect(sim.mode).toBe("defeat");
      const hurtEvents = sim.consumeEvents().filter((e) => e.type === "playerHurt");
      expect(hurtEvents).toHaveLength(1);
    }

    // 6. Patron weapon durability decrements on landed strikes & breaks cleanly; NPC-vs-NPC ignores playerPitch
    sim.resetRun(false);
    sim.triggerBrawl();
    const npcAttacker = sim.patrons[0];
    const npcVictim = sim.patrons[1];
    if (npcAttacker && npcVictim) {
      for (const p of sim.patrons) {
        if (p !== npcAttacker && p !== npcVictim) {
          p.state = "downed";
          p.hp = 0;
        }
      }
      sim.setPlayerPose(0, 0, -7, 0, 0.5); // Player looking steep UP (+0.5 pitch)
      npcAttacker.x = 0;
      npcAttacker.y = 0;
      npcAttacker.z = 0;
      npcAttacker.weaponId = "baseball-bat";
      npcAttacker.weaponDurability = 1;
      npcAttacker.state = "windup";
      npcAttacker.stateTimer = 0.01;
      npcAttacker.targetKind = "patron";
      npcAttacker.targetId = npcVictim.id;

      npcVictim.x = 0.6;
      npcVictim.y = 0;
      npcVictim.z = 0;
      npcVictim.hp = 100;
      npcVictim.state = "recover";
      npcVictim.stateTimer = 2;

      // Force totalHitsResolved = 1 so non-headshot NPC strike picks NPC_DAMAGE_ZONES[1] ("torso")
      sim.consumeEvents();
      // Give 1 initial hit elsewhere or check durability decrement
      sim.update(0.05, makeInput());
      expect(npcAttacker.weaponId).toBe("fists");
      expect(npcAttacker.weaponDurability).toBe(0);
    }
  });

  // ============================================================================
  // Shard 1 Parity Tests (G1–G10)
  // ============================================================================

  it("G2: commits immediate tap attacks, buffers swings across hitstop, auto-releases scaled heavy, and emits world impacts", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage());
    stepFrames(sim, 3);

    const target = sim.patrons.find((p) => p.id === "table2-bruiser-3");
    expect(target).toBeDefined();
    if (!target) return;
    for (const p of sim.patrons) {
      if (p !== target && p.archetype !== "boss") {
        p.state = "downed";
        p.hp = 0;
      }
    }
    target.x = 0;
    target.y = 0;
    target.z = 0;
    target.hp = 400;
    sim.setPlayerPose(0, 0, -1.35, 0, 0);
    sim.equipWeapon("baseball-bat");

    // 1. Single-frame tap (justPressed without held) commits immediately with zero release latency
    sim.update(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: false } }),
    );
    expect(sim.swingTimer).toBeGreaterThan(0);
    expect(sim.swingIsHeavy).toBe(false);

    // Advance until hit lands -> triggers micro-hitstop & hit-confirm telemetry
    let sawHitstop = false;
    for (let i = 0; i < 16; i += 1) {
      sim.update(1 / 60, makeInput());
      if (sim.hitstopTimer > 0) {
        sawHitstop = true;
        expect(sim.hitstopTimer).toBeLessThanOrEqual(HITSTOP_LIGHT_SEC);
        // Input buffer during hitstop preserves next tap attack and still allows look
        const prevYaw = sim.playerYaw;
        sim.update(
          1 / 60,
          makeInput({
            justPressed: { triggerRight: true },
            held: { triggerRight: false },
            aimX: 0.5,
          }),
        );
        expect(sim.playerYaw).not.toBe(prevYaw);
        break;
      }
    }
    expect(sawHitstop).toBe(true);
    expect(sim.hitConfirmTimer).toBeGreaterThan(0);
    expect(sim.weaponBloodLevel).toBeGreaterThan(0);

    // Buffered tap triggers automatically once current swing ends
    const comboBefore = sim.swingComboStep;
    stepFrames(sim, 30);
    expect(sim.swingComboStep).not.toBe(comboBefore);

    // 2. Smooth heavy scaling (min threshold vs full 0.65s auto-release)
    stepFrames(sim, 30);
    sim.setPlayerPose(0, 0, -1.35, 0, 0);
    target.x = 0;
    target.z = 0;
    target.hp = 400;
    sim.playerStamina = 100;
    sim.equipWeapon("baseball-bat");
    // Min heavy threshold (~0.26s)
    stepFrames(sim, 16, 1 / 60, makeInput({ held: { triggerRight: true } }));
    sim.update(1 / 60, makeInput({ held: { triggerRight: false } }));
    expect(sim.swingIsHeavy).toBe(true);
    stepFrames(sim, 32);
    const minHeavyDmg = 400 - target.hp;

    // Full charge (0.65s) auto-releases without needing release!
    target.hp = 400;
    target.state = "recover";
    target.stateTimer = 4;
    sim.setPlayerPose(0, 0, -1.35, 0, 0);
    target.x = 0;
    target.z = 0;
    sim.playerStamina = 100;
    const autoReleaseFrames = Math.ceil((HEAVY_MAX_CHARGE_SEC + 0.05) * 60);
    stepFrames(sim, autoReleaseFrames, 1 / 60, makeInput({ held: { triggerRight: true } }));
    expect(sim.swingIsHeavy).toBe(true);
    expect(sim.attackLockUntilRelease).toBe(true);
    expect(sim.hitstopTimer <= HITSTOP_HEAVY_SEC || sim.swingTimer >= 0).toBe(true);
    stepFrames(sim, 32);
    const fullHeavyDmg = 400 - target.hp;
    expect(fullHeavyDmg).toBeGreaterThan(minHeavyDmg);
    expect(minHeavyDmg).toBeGreaterThan(WEAPONS["baseball-bat"].lightDamage);

    // 3. Pitch-aware 3D attack cone: looking steep up at the ceiling misses a standing enemy
    target.hp = 200;
    sim.setPlayerPose(0, 0, -1.35, 0, 1.1);
    sim.triggerMeleeSwing(false);
    stepFrames(sim, 26);
    expect(target.hp).toBe(200);

    // 4. World wall impact with beer-bottle emits worldImpact & shatters into broken-bottle
    sim.setPlayerPose(0, 0, -8.3, Math.PI, 0);
    sim.equipWeapon("beer-bottle");
    sim.consumeEvents();
    sim.triggerMeleeSwing(false);
    stepFrames(sim, 24);
    const wallEvents = sim.consumeEvents();
    expect(wallEvents.some((e) => e.type === "worldImpact")).toBe(true);
    expect(sim.equippedWeapon).toBe("broken-bottle");
  });

  it("G3: resolves positional head/arm/leg hit zones, voxel carving, dismemberment, knockdown & ground finishers", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage());
    stepFrames(sim, 3);

    const victim = sim.patrons.find((p) => p.id === "table2-bruiser-3");
    expect(victim).toBeDefined();
    if (!victim) return;
    for (const p of sim.patrons) {
      if (p !== victim) {
        p.state = "downed";
        p.hp = 0;
      }
    }

    // 1. Pitch-up headshot deals headshotMult, carves jaw, and emits headshot hit
    victim.x = 0;
    victim.y = 0;
    victim.z = 0;
    victim.yaw = Math.PI;
    victim.hp = 300;
    victim.state = "calm";
    sim.setPlayerPose(0, 0, -1.4, 0, 0.25);
    sim.equipWeapon("fists");
    sim.consumeEvents();
    sim.triggerMeleeSwing(true);
    stepFrames(sim, 26);

    const headEvents = sim.consumeEvents();
    const headHit = headEvents.find((e) => e.type === "hit");
    expect(headHit?.zone === "head" && headHit.headshot).toBe(true);
    expect(victim.jawCarved).toBe(true);
    expect(victim.hp).toBe(
      300 - Math.round(WEAPONS.fists.heavyDamage * (WEAPONS.fists.headshotMult ?? 1.85)),
    );

    // 2. Lateral right-arm hit with katana disarms enemy weapon and severs arm
    victim.x = 0;
    victim.y = 0;
    victim.z = 0;
    victim.yaw = Math.PI; // Patron faces South (-Z), so patron's right arm is at -X
    victim.hp = 300;
    victim.weaponId = "baseball-bat";
    victim.weaponDurability = 6;
    victim.state = "recover";
    victim.stateTimer = 4;
    // Aim slightly West (-X) at chest height to hit patron's rightArm
    sim.setPlayerPose(-0.32, 0, -1.35, 0, 0);
    sim.equipWeapon("katana");
    sim.consumeEvents();
    sim.triggerMeleeSwing(true);
    stepFrames(sim, 28);
    expect(victim.weaponId).toBe("fists");
    expect(victim.severedRightArm).toBe(true);
    expect(sim.consumeEvents().some((e) => e.type === "dismember" && e.limb === "rightArm")).toBe(
      true,
    );

    // 3. Pitch-down leg strike knocks patron into knocked_down state, then Ground-Pound Finisher deals 1.75x!
    victim.x = 0;
    victim.y = 0;
    victim.z = 0;
    victim.hp = 200;
    victim.state = "chase";
    sim.setPlayerPose(0, 0, -1.35, 0, -0.55);
    sim.equipWeapon("baseball-bat");
    sim.triggerMeleeSwing(true);
    stepFrames(sim, 28);
    expect(victim.state).toBe("knocked_down");
    expect(victim.knockdownTimer).toBeGreaterThan(0);
    expect(victim.knockdownTimer).toBeLessThanOrEqual(KNOCKDOWN_DURATION_SEC);

    const hpDowned = victim.hp;
    sim.isCrouching = true;
    sim.setPlayerPose(victim.x, victim.y, victim.z - 1.2, 0, -0.45);
    sim.equipWeapon("fists");
    sim.triggerMeleeSwing(false);
    stepFrames(sim, 24);
    expect(victim.hp).toBe(
      hpDowned - Math.round(WEAPONS.fists.lightDamage * GROUND_POUND_DAMAGE_MULT),
    );

    // 4. Sharp heavy headshot decapitates non-boss patron immediately
    victim.x = 0;
    victim.y = 0;
    victim.z = 0;
    victim.hp = 120;
    victim.state = "chase";
    sim.isCrouching = false;
    sim.setPlayerPose(0, 0, -1.4, 0, 0.28);
    sim.equipWeapon("katana");
    sim.consumeEvents();
    sim.triggerMeleeSwing(true);
    stepFrames(sim, 28);
    const decapEvents = sim.consumeEvents();
    expect(victim.severedHead).toBe(true);
    expect(victim.state).toBe("downed");
    expect(decapEvents.some((e) => e.type === "dismember" && e.limb === "head")).toBe(true);
    expect(decapEvents.some((e) => e.type === "enemyKo" && e.decapitated === true)).toBe(true);
  });

  it("G4: executes weapon transform chains, metal breaks, shotgun/pistol shooting, empty clubbing, and guard ranged firing", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage());
    stepFrames(sim, 3);
    const target = sim.patrons[1];
    expect(target).toBeDefined();
    if (!target) return;
    for (const p of sim.patrons) {
      if (p !== target && p.archetype !== "boss") {
        p.state = "downed";
        p.hp = 0;
      }
    }

    // 1. pool-cue -> broken-cue and bar-stool -> wood-leg and katana metal break
    target.x = 0;
    target.y = 0;
    target.z = 0;
    target.hp = 500;
    sim.setPlayerPose(0, 0, -1.5, 0, 0);
    sim.equipWeapon("pool-cue");
    sim.weaponDurability = 1;
    sim.triggerMeleeSwing(false);
    stepFrames(sim, 26);
    expect(sim.equippedWeapon).toBe("broken-cue");

    target.x = 0;
    target.z = 0;
    sim.setPlayerPose(0, 0, -1.5, 0, 0);
    sim.equipWeapon("bar-stool");
    sim.weaponDurability = 1;
    sim.triggerMeleeSwing(false);
    stepFrames(sim, 34);
    expect(sim.equippedWeapon).toBe("wood-leg");

    target.x = 0;
    target.z = 0;
    sim.setPlayerPose(0, 0, -1.5, 0, 0);
    sim.equipWeapon("katana");
    sim.weaponDurability = 1;
    sim.consumeEvents();
    sim.triggerMeleeSwing(false);
    stepFrames(sim, 24);
    expect(
      sim.consumeEvents().some((e) => e.type === "weaponBreak" && e.material === "metal"),
    ).toBe(true);

    // 2. Shotgun multi-pellet blast fires immediately on justPressed.triggerRight & decrements ammo
    target.x = 0;
    target.y = 0;
    target.z = 0;
    target.hp = 300;
    sim.setPlayerPose(0, 0, -3.0, 0, -0.05);
    sim.equipWeapon("shotgun");
    expect(sim.weaponAmmo).toBe(4);
    sim.consumeEvents();
    sim.update(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    expect(sim.weaponAmmo).toBe(3);
    expect(target.hp).toBeLessThan(300);
    expect(
      sim
        .consumeEvents()
        .some((e) => e.type === "gunshot" && e.weaponId === "shotgun" && e.byPlayer),
    ).toBe(true);

    // 3. Empty firearm emits gunEmptyClick and clubs seamlessly as indestructible blunt weapon
    sim.weaponAmmo = 0;
    sim.firearmCooldownTimer = 0;
    sim.swingTimer = 0;
    sim.hitstopTimer = 0;
    target.state = "recover";
    target.stateTimer = 4;
    target.severedLeftArm = false;
    target.severedRightArm = false;
    target.x = 0;
    target.z = 0;
    target.hp = 200;
    sim.setPlayerPose(0, 0, -1.35, 0, 0);
    sim.consumeEvents();
    sim.update(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: false } }),
    );
    stepFrames(sim, 28);
    const clubEvents = sim.consumeEvents();
    expect(clubEvents.some((e) => e.type === "gunEmptyClick" && e.weaponId === "shotgun")).toBe(
      true,
    );
    expect(target.hp).toBe(200 - WEAPONS.shotgun.lightDamage);
    expect(sim.equippedWeapon).toBe("shotgun");

    // 4. Prison catwalk guard fires ranged pistol shot with telegraphed windup
    const prisonSim = new BrawlSimulation(false, createMemoryStorage(), "prison");
    prisonSim.triggerBrawl();
    const catwalkGuard = prisonSim.patrons.find((p) => p.id === "guard-catwalk-east");
    expect(catwalkGuard).toBeDefined();
    if (!catwalkGuard) return;
    for (const p of prisonSim.patrons) {
      if (p !== catwalkGuard) {
        p.state = "downed";
        p.hp = 0;
      }
    }
    const ammoBefore = catwalkGuard.weaponAmmo;
    expect(ammoBefore).toBe(6);
    prisonSim.setPlayerPose(4.5, 0, -1.5, Math.PI / 2, 0);
    prisonSim.consumeEvents();
    let sawGuardShot = false;
    for (let i = 0; i < 90; i += 1) {
      prisonSim.update(1 / 30, makeInput());
      if (prisonSim.consumeEvents().some((e) => e.type === "gunshot" && !e.byPlayer)) {
        sawGuardShot = true;
        break;
      }
    }
    expect(sawGuardShot).toBe(true);
    expect(catwalkGuard.weaponAmmo).toBeLessThan(ammoBefore);
  });

  it("G5: enforces frontal block/parry arc, guard-break stagger, swing-cancel into block, uppercut counter, and enemy facing check", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage());
    stepFrames(sim, 3);
    sim.triggerBrawl();

    const attacker = sim.patrons.find((p) => p.id === "bar-biker-1");
    expect(attacker).toBeDefined();
    if (!attacker) return;
    for (const p of sim.patrons) {
      if (p !== attacker) {
        p.state = "downed";
        p.hp = 0;
      }
    }

    // 1. Rear attack bypasses player block & parry (facingDot < 0.25)
    sim.setPlayerPose(0, 0, 0, 0, 0); // Player facing +Z
    attacker.x = 0;
    attacker.y = 0;
    attacker.z = -1.1; // Attacker behind player (-Z)
    attacker.yaw = 0; // Facing +Z toward player
    attacker.targetKind = "player";
    attacker.state = "windup";
    attacker.stateTimer = 0.02;
    const hpBeforeRear = sim.playerHp;
    sim.consumeEvents();
    sim.update(
      0.03,
      makeInput({ held: { triggerLeft: true }, justPressed: { triggerLeft: true } }),
    );
    expect(sim.parryCount).toBe(0);
    expect(sim.playerHp).toBeLessThan(hpBeforeRear - 8);
    expect(sim.consumeEvents().some((e) => e.type === "playerHurt" && !e.blocked)).toBe(true);

    // 2. Guard-break stagger when blocking drains stamina to 0
    sim.setPlayerPose(0, 0, 0, 0, 0);
    sim.playerHp = 100;
    sim.playerStamina = 10;
    sim.parryWindowTimer = 0;
    sim.isBlocking = true;
    attacker.x = 0;
    attacker.z = 1.1;
    attacker.yaw = Math.PI;
    attacker.state = "windup";
    attacker.stateTimer = 0.02;
    sim.consumeEvents();
    sim.update(0.03, makeInput({ held: { triggerLeft: true } }));
    expect(sim.playerStamina).toBe(0);
    expect(sim.isBlocking).toBe(false);
    expect(sim.guardBreakTimer).toBeCloseTo(GUARD_BREAK_STAGGER_SEC, 2);
    expect(sim.consumeEvents().some((e) => e.type === "guardBreak")).toBe(true);

    // 3. Swing-cancel into block during late recovery
    sim.guardBreakTimer = 0;
    sim.playerStamina = 100;
    sim.triggerMeleeSwing(false);
    stepFrames(sim, 12);
    expect(sim.swingTimer).toBeGreaterThan(0);
    expect(sim.swingHitResolved).toBe(true);
    sim.update(
      1 / 60,
      makeInput({ held: { triggerLeft: true }, justPressed: { triggerLeft: true } }),
    );
    expect(sim.swingTimer).toBe(0);
    expect(sim.isBlocking).toBe(true);

    // 4. Block + Attack Uppercut launches target into knocked_down
    attacker.x = 0;
    attacker.y = 0;
    attacker.z = 1.3;
    attacker.hp = 200;
    attacker.state = "chase";
    sim.setPlayerPose(0, 0, 0, 0, 0);
    sim.isBlocking = true;
    sim.update(
      1 / 60,
      makeInput({
        held: { triggerLeft: true, triggerRight: true },
        justPressed: { triggerRight: true },
      }),
    );
    expect(sim.swingIsUppercut).toBe(true);
    stepFrames(sim, 26);
    expect(attacker.state).toBe("knocked_down");

    // 5. Enemy facing check: winding-up attacker facing away whiffs
    sim.setPlayerPose(0, 0, 0, 0, 0);
    sim.playerHp = 100;
    attacker.x = 0;
    attacker.y = 0;
    attacker.z = 1.25;
    attacker.yaw = 0; // Facing +Z (away from player at Z=0!)
    attacker.state = "windup";
    attacker.stateTimer = 0.01;
    attacker.targetKind = "player";
    sim.update(0.02, makeInput());
    expect(sim.playerHp).toBe(100);
  });

  it("G6: enforces player-vs-patron solid collision, KO Kick vs Push Kick cooldown, chain bowling, and destructible furniture", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage());
    stepFrames(sim, 3);

    // 1. Solid player-vs-patron body separation
    const p1 = sim.patrons[1];
    const p2 = sim.patrons[2];
    const p3 = sim.patrons[3];
    expect(p1 && p2 && p3).toBeTruthy();
    if (!p1 || !p2 || !p3) return;
    p1.x = 0;
    p1.y = 0;
    p1.z = 0;
    sim.setPlayerPose(0, 0, -1.0, 0, 0);
    stepFrames(sim, 18, 1 / 60, makeInput({ moveY: -1 }));
    const bodyDist = Math.hypot(sim.playerX - p1.x, sim.playerZ - p1.z);
    expect(bodyDist).toBeGreaterThanOrEqual(PLAYER_RADIUS + p1.radius - 0.06);

    // 2. KO Kick (4.0s cooldown) guarantees knockdown & chain bowls p1 -> p2 -> p3; next kick is Push Kick
    sim.setPlayerPose(0, 0, -2.5, 0, 0);
    p1.x = 0;
    p1.y = 0;
    p1.z = -1.2;
    p1.vx = 0;
    p1.vz = 0;
    p1.hp = 120;
    p2.x = 0;
    p2.y = 0;
    p2.z = -0.1;
    p2.vx = 0;
    p2.vz = 0;
    p2.hp = 120;
    p3.x = 0;
    p3.y = 0;
    p3.z = 0.9;
    p3.vx = 0;
    p3.vz = 0;
    p3.hp = 120;

    sim.consumeEvents();
    sim.update(1 / 60, makeInput({ justPressed: { bumperLeft: true } }));
    expect(sim.koKickCooldown).toBeCloseTo(KO_KICK_COOLDOWN_SEC, 1);
    expect(sim.getStateSnapshot().koKickReadyRatio).toBeLessThan(0.05);
    expect(sim.consumeEvents().some((e) => e.type === "kick" && e.isKoKick)).toBe(true);

    stepFrames(sim, 42);
    expect(p1.state).toBe("knocked_down");
    expect(p2.hp).toBeLessThan(120);
    expect(p3.hp).toBeLessThan(120);

    // Push kick available again after 0.62s while KO kick is still cooling down
    stepFrames(sim, 42);
    sim.consumeEvents();
    sim.update(1 / 60, makeInput({ justPressed: { bumperLeft: true } }));
    expect(sim.consumeEvents().some((e) => e.type === "kick" && !e.isKoKick)).toBe(true);

    // 3. Destructible wooden stool shatters on strike, emits propBreak, spawns wood-leg pickup
    const stool = sim.destructibleProps.find((prop) => prop.kind === "bar-stool");
    expect(stool).toBeDefined();
    if (!stool) return;
    sim.setPlayerPose(stool.x, stool.y, stool.z - 1.1, 0, -0.2);
    sim.equipWeapon("baseball-bat");
    sim.consumeEvents();
    sim.triggerMeleeSwing(true);
    stepFrames(sim, 28);
    expect(stool.broken).toBe(true);
    expect(sim.consumeEvents().some((e) => e.type === "propBreak" && e.propId === stool.id)).toBe(
      true,
    );
    expect(sim.pickups.some((p) => !p.collected && p.weaponId === "wood-leg")).toBe(true);
  });

  it("G7: supports Sprint, Crouch eye-height/speed, Weapon Drop, Footsteps, and Mezzanine Fall Damage", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage());
    stepFrames(sim, 3);

    // 1. Sprint boosts speed & drains stamina + emits footsteps
    sim.setPlayerPose(0, 0, -7.0, 0, 0);
    sim.consumeEvents();
    stepFrames(sim, 20, 1 / 60, makeInput({ moveY: -1, held: { stickLeft: true } }));
    expect(sim.isSprinting).toBe(true);
    expect(sim.playerSpeed).toBeCloseTo(PLAYER_SPRINT_SPEED, 1);
    expect(sim.playerStamina).toBeLessThan(100);
    expect(sim.consumeEvents().some((e) => e.type === "footstep" && !e.landing)).toBe(true);

    // 2. Crouch toggles eye height & slows movement speed
    sim.update(1 / 60, makeInput({ justPressed: { cancel: true } }));
    expect(sim.isCrouching).toBe(true);
    expect(sim.getPlayerEyeHeight()).toBe(PLAYER_CROUCH_EYE_HEIGHT);
    stepFrames(sim, 5, 1 / 60, makeInput({ moveY: -1 }));
    expect(sim.playerSpeed).toBeCloseTo(PLAYER_CROUCH_SPEED, 1);
    sim.update(1 / 60, makeInput({ justPressed: { cancel: true } }));
    expect(sim.isCrouching).toBe(false);
    expect(sim.getPlayerEyeHeight()).toBe(PLAYER_EYE_HEIGHT);

    // 3. Weapon Drop via dpadLeft preserves firearm ammo
    sim.equipWeapon("shotgun");
    sim.weaponAmmo = 2;
    sim.update(1 / 60, makeInput({ justPressed: { dpadLeft: true } }));
    expect(sim.equippedWeapon).toBe("fists");
    const droppedShotgun = sim.pickups.find(
      (p) => !p.collected && p.weaponId === "shotgun" && p.id.startsWith("drop-"),
    );
    expect(droppedShotgun?.ammo).toBe(2);

    // 4. Player dropping off the 3.2m mezzanine takes PLAYER_FALL_DAMAGE_AMOUNT & emits landing footstep
    sim.setPlayerPose(0, BAR_MEZZANINE_Y, 4.4, 0, 0);
    sim.playerGrounded = false;
    sim.playerFallStartY = BAR_MEZZANINE_Y;
    const hpBeforeFall = sim.playerHp;
    sim.consumeEvents();
    stepFrames(sim, 45);
    expect(sim.playerY).toBeCloseTo(0, 1);
    expect(sim.playerHp).toBe(hpBeforeFall - PLAYER_FALL_DAMAGE_AMOUNT);
    const fallEvents = sim.consumeEvents();
    expect(fallEvents.some((e) => e.type === "footstep" && e.landing)).toBe(true);
    expect(
      fallEvents.some((e) => e.type === "playerHurt" && e.damage === PLAYER_FALL_DAMAGE_AMOUNT),
    ).toBe(true);
  });

  it("G8: supports 150 max rage, buffed Berserk out-DPSing Katana, and Tier-3 Smite slow-mo obliteration", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage());
    stepFrames(sim, 3);
    expect(PLAYER_MAX_RAGE).toBe(150);

    // 1. Buffed Berserk light/heavy fists out-DPS Katana
    expect(Math.round(WEAPONS.fists.lightDamage * BERSERK_DAMAGE_MULT)).toBeGreaterThan(
      WEAPONS.katana.lightDamage,
    );
    expect(Math.round(WEAPONS.fists.heavyDamage * BERSERK_DAMAGE_MULT)).toBeGreaterThan(
      WEAPONS.katana.heavyDamage,
    );

    // 2. Smite at 150 Rage: enters slow-mo aim mode and vaporizes patron / chunks boss on fire
    const patron = sim.patrons[1];
    const boss = sim.patrons.find((p) => p.archetype === "boss");
    expect(patron && boss).toBeTruthy();
    if (!patron || !boss) return;

    sim.setPlayerPose(0, 0, -5.0, 0, 0);
    patron.x = 0;
    patron.y = 0;
    patron.z = 0;
    patron.hp = 150;
    boss.x = 1.0;
    boss.y = 0;
    boss.z = 0;
    boss.hp = boss.maxHp;

    sim.setRage(SMITE_RAGE_COST);
    sim.consumeEvents();
    sim.update(1 / 60, makeInput({ justPressed: { actionSecondary: true } }));
    expect(sim.playerRage).toBe(0);
    expect(sim.smiteAimTimer).toBeCloseTo(SMITE_AIM_DURATION_SEC, 2);
    expect(sim.getStateSnapshot().smiteAiming).toBe(true);
    expect(sim.consumeEvents().some((e) => e.type === "smiteAimStart")).toBe(true);

    // Fire Smite on triggerRight
    sim.consumeEvents();
    sim.update(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    expect(sim.smiteAimTimer).toBe(0);
    expect(patron.state).toBe("downed");
    expect(boss.hp).toBe(boss.maxHp - SMITE_BOSS_DAMAGE);
    expect(sim.consumeEvents().some((e) => e.type === "smiteStrike")).toBe(true);
  });

  it("G1/G9/G10: activates seek_weapon AI, aggro decay, backroom guard hold, Disco calm triggers, multi-phase bosses, and locator telemetry", () => {
    // 1. Backroom guard hold in Biker Bar: kitchen-bruiser stays calm until breached or <= 40% remaining
    const sim = new BrawlSimulation(false, createMemoryStorage(), "biker-bar");
    stepFrames(sim, 3);
    sim.triggerBrawl();
    const kitchenGuard = sim.patrons.find((p) => p.id === "kitchen-bruiser");
    expect(kitchenGuard?.state).toBe("calm");

    // 2. Aggro decay: lastHitByPlayer resets after LAST_HIT_BY_PLAYER_DECAY_SEC
    const brawler = sim.patrons.find((p) => p.id === "bar-biker-1");
    expect(brawler).toBeDefined();
    if (!brawler) return;
    brawler.lastHitByPlayer = true;
    brawler.lastHitByPlayerTimer = LAST_HIT_BY_PLAYER_DECAY_SEC;
    stepFrames(sim, Math.ceil((LAST_HIT_BY_PLAYER_DECAY_SEC + 0.5) * 30), 1 / 30);
    expect(brawler.lastHitByPlayer).toBe(false);

    // 3. Active seek_weapon AI: unarmed patron seeks nearby pickup and equips it
    const simSeek = new BrawlSimulation(false, createMemoryStorage(), "biker-bar");
    simSeek.triggerBrawl();
    const seeker = simSeek.patrons.find((p) => p.id === "table2-bruiser-3");
    expect(seeker).toBeDefined();
    if (!seeker) return;
    for (const p of simSeek.patrons) {
      if (p !== seeker) {
        p.state = "downed";
        p.hp = 0;
      }
    }
    simSeek.pickups.length = 0;
    simSeek.pickups.push({
      id: "seek-bat",
      weaponId: "baseball-bat",
      durability: 9,
      x: 0,
      y: 0,
      z: 2.0,
      yaw: 0,
      isMooseMachete: false,
      collected: false,
    });
    seeker.weaponId = "fists";
    seeker.x = 0;
    seeker.y = 0;
    seeker.z = -1.5;
    simSeek.setPlayerPose(8, 0, -7, 0, 0);
    let sawSeekState = false;
    for (let i = 0; i < 90; i += 1) {
      simSeek.update(1 / 30, makeInput());
      const curSeeker = simSeek.patrons[seeker.index];
      if (curSeeker?.state === "seek_weapon") sawSeekState = true;
      if (curSeeker?.weaponId === "baseball-bat") break;
    }
    expect(sawSeekState).toBe(true);
    expect(seeker.weaponId).toBe("baseball-bat");

    // 4. Disco calm triggers: stepping into VIP / DJ booth or pulling trophy machete ignites brawl
    const discoSim = new BrawlSimulation(false, createMemoryStorage(), "disco");
    stepFrames(discoSim, 3);
    expect(discoSim.brawlActive).toBe(false);
    discoSim.setPlayerPose(5.0, 0.72, 6.0, 0, 0);
    discoSim.update(1 / 60, makeInput());
    expect(discoSim.brawlActive).toBe(true);
    expect(discoSim.toast?.text).toContain("VIP");

    const discoTrophySim = new BrawlSimulation(false, createMemoryStorage(), "disco");
    stepFrames(discoTrophySim, 3);
    const trophy = discoTrophySim.pickups.find((p) => p.id === "wp-disco-machete");
    expect(trophy).toBeDefined();
    if (trophy) {
      discoTrophySim.setPlayerPose(trophy.x - 1.0, 0, trophy.z, Math.PI / 2, -0.2);
      expect(discoTrophySim.tryPickupTargetedWeapon()).toBe(true);
      expect(discoTrophySim.brawlActive).toBe(true);
    }

    // 5. Multi-phase Boss poise & Phase 2 transition + late-stage locator + look sensitivity
    const bossSim = new BrawlSimulation(false, createMemoryStorage(), "prison");
    bossSim.activateBoss();
    const boss = bossSim.patrons.find((p) => p.archetype === "boss");
    expect(boss).toBeDefined();
    if (!boss) return;
    expect(boss.maxHp).toBe(BOSS_PROFILES.prison.maxHp);
    expect(boss.bossPhase).toBe(1);

    // Light hit does not immediately stagger high-poise Iron Jaw (poiseHitsToStagger = 5)
    boss.x = 0;
    boss.y = 0;
    boss.z = 0;
    boss.state = "chase";
    bossSim.setPlayerPose(0, 0, -1.4, 0, 0);
    bossSim.equipWeapon("fists");
    bossSim.triggerMeleeSwing(false);
    stepFrames(bossSim, 22);
    expect(boss.state).not.toBe("staggered");
    expect(boss.poiseHits).toBe(1);

    // Dropping below phase2HpRatio emits bossPhaseChange
    boss.hp = Math.round(boss.maxHp * BOSS_PROFILES.prison.phase2HpRatio) + 5;
    bossSim.consumeEvents();
    bossSim.triggerMeleeSwing(false);
    stepFrames(bossSim, 22);
    expect(boss.bossPhase).toBe(2);
    expect(bossSim.consumeEvents().some((e) => e.type === "bossPhaseChange" && e.phase === 2)).toBe(
      true,
    );

    // Late-stage enemy locator activates when <= 5 patrons remain
    expect(bossSim.getStateSnapshot().nearestEnemyAngle).toBeNull();
    for (let i = 0; i < bossSim.patrons.length; i += 1) {
      const p = bossSim.patrons[i];
      if (p && p !== boss) {
        p.state = "downed";
        p.hp = 0;
      }
    }
    bossSim.update(1 / 60, makeInput());
    expect(bossSim.getStateSnapshot().nearestEnemyAngle).not.toBeNull();

    // Look sensitivity clamps to [0.5, 2.0] and persists across resetRun
    bossSim.setLookSensitivity(3.5);
    expect(bossSim.lookSensitivity).toBe(2.0);
    bossSim.setLookSensitivity(0.2);
    expect(bossSim.lookSensitivity).toBe(0.5);
    bossSim.setLookSensitivity(1.5);
    bossSim.resetRun(false);
    expect(bossSim.lookSensitivity).toBe(1.5);
    expect(bossSim.getStateSnapshot().lookSensitivity).toBe(1.5);
  });

  it("P1-1: disambiguates KBM Shift (simultaneous stickLeft+bumperLeft) Sprint vs Kick while keeping Xbox LB and L3 independent", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage());
    stepFrames(sim, 3);
    sim.setPlayerPose(0, 0, -7.0, 0, 0);
    sim.consumeEvents();

    // 1. KBM Shift press while moving (stickLeft + bumperLeft together): Sprints cleanly, does NOT fire Kick on frame 1 or after sustained hold release
    sim.update(
      1 / 60,
      makeInput({
        moveY: -1,
        held: { stickLeft: true, bumperLeft: true },
        justPressed: { stickLeft: true, bumperLeft: true },
      }),
    );
    expect(sim.isSprinting).toBe(true);
    expect(sim.kickTimer).toBe(0);
    expect(sim.koKickCooldown).toBe(0);
    expect(sim.consumeEvents().some((e) => e.type === "kick")).toBe(false);

    // Hold Shift past tap threshold (> 0.18s) while moving, then release -> still NO kick
    stepFrames(
      sim,
      15,
      1 / 60,
      makeInput({ moveY: -1, held: { stickLeft: true, bumperLeft: true } }),
    );
    expect(sim.isSprinting).toBe(true);
    expect(sim.kickTimer).toBe(0);
    sim.update(1 / 60, makeInput({ moveY: -1 }));
    expect(sim.kickTimer).toBe(0);
    expect(sim.koKickCooldown).toBe(0);
    expect(sim.consumeEvents().some((e) => e.type === "kick")).toBe(false);

    // 2. KBM Shift quick tap (<= 0.18s) while moving -> kicks on release
    sim.playerStamina = 100;
    sim.update(
      1 / 60,
      makeInput({
        moveY: -1,
        held: { stickLeft: true, bumperLeft: true },
        justPressed: { stickLeft: true, bumperLeft: true },
      }),
    );
    expect(sim.kickTimer).toBe(0);
    sim.update(1 / 60, makeInput({ moveY: -1, held: { stickLeft: true, bumperLeft: true } }));
    sim.update(1 / 60, makeInput({ moveY: -1 }));
    expect(sim.kickTimer).toBeGreaterThan(0);
    expect(sim.consumeEvents().some((e) => e.type === "kick")).toBe(true);

    // 3. KBM Shift while stationary (moveMag <= 0.15) -> kicks immediately on frame 1
    stepFrames(sim, 45);
    sim.playerStamina = 100;
    sim.consumeEvents();
    sim.update(
      1 / 60,
      makeInput({
        held: { stickLeft: true, bumperLeft: true },
        justPressed: { stickLeft: true, bumperLeft: true },
      }),
    );
    expect(sim.kickTimer).toBeGreaterThan(0);
    expect(sim.consumeEvents().some((e) => e.type === "kick")).toBe(true);

    // 4. Xbox LB (bumperLeft without stickLeft) while moving -> kicks immediately on frame 1
    stepFrames(sim, 45);
    sim.playerStamina = 100;
    sim.consumeEvents();
    sim.update(
      1 / 60,
      makeInput({
        moveY: -1,
        held: { bumperLeft: true },
        justPressed: { bumperLeft: true },
      }),
    );
    expect(sim.kickTimer).toBeGreaterThan(0);
    expect(sim.consumeEvents().some((e) => e.type === "kick")).toBe(true);

    // 5. Xbox L3 held to sprint from prior frame + independent LB press -> kicks immediately on frame 1
    stepFrames(sim, 45);
    sim.playerStamina = 100;
    sim.update(1 / 60, makeInput({ moveY: -1, held: { stickLeft: true } }));
    expect(sim.isSprinting).toBe(true);
    sim.consumeEvents();
    sim.update(
      1 / 60,
      makeInput({
        moveY: -1,
        held: { stickLeft: true, bumperLeft: true },
        justPressed: { bumperLeft: true },
      }),
    );
    expect(sim.kickTimer).toBeGreaterThan(0);
    expect(sim.consumeEvents().some((e) => e.type === "kick")).toBe(true);
  });

  it("P1-2 & P2-2: commits light attack immediately on realistic justPressed+held press, promotes sustained holds to scaled heavy, and scales heavy stagger", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage());
    stepFrames(sim, 3);

    const target = sim.patrons.find((p) => p.id === "table2-bruiser-3");
    expect(target).toBeDefined();
    if (!target) return;
    for (const p of sim.patrons) {
      if (p !== target && p.archetype !== "boss") {
        p.state = "downed";
        p.hp = 0;
      }
    }
    target.x = 0;
    target.y = 0;
    target.z = 0;
    target.hp = 500;
    sim.setPlayerPose(0, 0, -1.35, 0, 0);
    sim.equipWeapon("baseball-bat");

    // 1. Realistic SharedInput press (justPressed: true AND held: true): light swing commits IMMEDIATELY on frame 1!
    sim.update(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    expect(sim.swingTimer).toBeGreaterThan(0);
    expect(sim.swingIsHeavy).toBe(false);
    expect(sim.isChargingAttack).toBe(false);

    // Quick release completes the light swing cleanly
    sim.update(1 / 60, makeInput({ held: { triggerRight: false } }));
    stepFrames(sim, 26);
    expect(target.hp).toBe(500 - WEAPONS["baseball-bat"].lightDamage);

    // 2. Realistic sustained hold (justPressed+held on frame 1, then held past charge threshold):
    // promotes cleanly into heavy charge before light hit resolution (zero premature light damage) and fires heavy on release!
    stepFrames(sim, 20);
    target.x = 0;
    target.z = 0;
    target.hp = 500;
    target.state = "recover";
    target.stateTimer = 4;
    sim.setPlayerPose(0, 0, -1.35, 0, 0);
    sim.playerStamina = 100;
    sim.equipWeapon("baseball-bat");

    sim.update(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    const holdFrames = Math.ceil((HEAVY_CHARGE_THRESHOLD_SEC + 0.12) * 60);
    stepFrames(sim, holdFrames, 1 / 60, makeInput({ held: { triggerRight: true } }));
    // Promoted cleanly to heavy charge with zero premature light hit!
    expect(sim.isChargingAttack).toBe(true);
    expect(sim.getHeavyChargeRatio()).toBeGreaterThan(0.4);
    expect(target.hp).toBe(500);

    // Release fires scaled heavy strike
    sim.update(1 / 60, makeInput({ held: { triggerRight: false } }));
    expect(sim.swingIsHeavy).toBe(true);
    stepFrames(sim, 28);
    expect(target.hp).toBeLessThanOrEqual(500 - WEAPONS["baseball-bat"].heavyDamage);

    // 3. P2-2: Heavy stagger scales smoothly with swingHeavyChargeAlpha (full charge > min charge > light)
    stepFrames(sim, 25);
    target.x = 0;
    target.z = 0;
    target.hp = 500;
    target.state = "chase";
    target.stateTimer = 0;
    sim.setPlayerPose(0, 0, -1.35, 0, 0);
    sim.equipWeapon("baseball-bat");
    sim.triggerMeleeSwing(true, 0);
    // Advance only until hit resolves so we measure freshly applied stagger duration
    for (let i = 0; i < 20 && !sim.swingHitResolved; i += 1) {
      sim.update(1 / 60, makeInput());
    }
    const minChargeStagger = target.stateTimer;

    stepFrames(sim, 30);
    target.x = 0;
    target.z = 0;
    target.hp = 500;
    target.state = "chase";
    target.stateTimer = 0;
    sim.setPlayerPose(0, 0, -1.35, 0, 0);
    sim.playerStamina = 100;
    sim.triggerMeleeSwing(true, 1.0);
    for (let i = 0; i < 20 && !sim.swingHitResolved; i += 1) {
      sim.update(1 / 60, makeInput());
    }
    const fullChargeStagger = target.stateTimer;

    expect(minChargeStagger).toBeGreaterThan(0.5);
    expect(fullChargeStagger).toBeGreaterThan(minChargeStagger + 0.35);
    expect(fullChargeStagger).toBeCloseTo(1.1, 1);
  });

  it("P2-1, P2-3 & P2-4: applies wall/table slam damage on KO Kick, excludes holdingBackroom guards from patron targeting, and binds dpadRight to Berserk at 150 Rage", () => {
    // 1. P2-1 (G6): KO Kick slamming a patron into a solid wall deals 18-26 bonus slam damage + worldImpact + bloodSplatter
    const sim = new BrawlSimulation(false, createMemoryStorage(), "biker-bar");
    stepFrames(sim, 3);
    const victim = sim.patrons[1];
    expect(victim).toBeDefined();
    if (!victim) return;
    for (const p of sim.patrons) {
      if (p !== victim && p.archetype !== "boss") {
        p.state = "downed";
        p.hp = 0;
      }
    }
    // Position victim right in front of the South wall (Z = -9.0) and kick them South (yaw = Math.PI)
    victim.x = 0;
    victim.y = 0;
    victim.z = -7.6;
    victim.vx = 0;
    victim.vz = 0;
    victim.hp = 140;
    sim.setPlayerPose(0, 0, -6.3, Math.PI, 0);
    sim.consumeEvents();

    sim.update(1 / 60, makeInput({ justPressed: { bumperLeft: true } }));
    stepFrames(sim, 32);

    const slamEvents = sim.consumeEvents();
    const totalDamage = 140 - victim.hp;
    expect(totalDamage).toBeGreaterThanOrEqual(KICK_DAMAGE + 18);
    expect(totalDamage).toBeLessThanOrEqual(KICK_DAMAGE + 26);
    expect(victim.bowlingActive).toBe(false);
    expect(slamEvents.some((e) => e.type === "worldImpact")).toBe(true);
    expect(slamEvents.some((e) => e.type === "bloodSplatter" && e.normalY === 0)).toBe(true);

    // 2. P2-3 (G1): Free-for-all patrons never target holdingBackroom guards before backroom breach
    const simBackroom = new BrawlSimulation(false, createMemoryStorage(), "biker-bar");
    stepFrames(simBackroom, 3);
    simBackroom.triggerBrawl();
    const kitchenGuard = simBackroom.patrons.find((p) => p.id === "kitchen-bruiser");
    const brawler = simBackroom.patrons.find((p) => p.id === "bar-biker-1");
    expect(kitchenGuard && brawler).toBeTruthy();
    if (kitchenGuard && brawler) {
      // Place brawler right next to the sealed kitchen guard while player is far away
      brawler.x = kitchenGuard.x;
      brawler.y = kitchenGuard.y;
      brawler.z = kitchenGuard.z - 0.9;
      brawler.lastHitByPlayer = false;
      simBackroom.setPlayerPose(0, 0, -8.0, 0, 0);
      stepFrames(simBackroom, 15, 1 / 60);
      expect(brawler.targetId).not.toBe("kitchen-bruiser");
      expect(kitchenGuard.state).toBe("calm");
    }

    // 3. P2-4 (G8): dpadRight directly activates Berserk even when sitting at full 150 Rage (Smite threshold)
    const simRage = new BrawlSimulation(false, createMemoryStorage(), "biker-bar");
    stepFrames(simRage, 3);
    simRage.setRage(SMITE_RAGE_COST);
    simRage.consumeEvents();
    simRage.update(1 / 60, makeInput({ justPressed: { dpadRight: true } }));

    expect(simRage.berserkTimer).toBeCloseTo(BERSERK_DURATION_SEC, 2);
    expect(simRage.smiteAimTimer).toBe(0);
    expect(simRage.playerRage).toBe(SMITE_RAGE_COST - BERSERK_RAGE_COST);
    expect(simRage.consumeEvents().some((e) => e.type === "berserkStart")).toBe(true);
  });

  it("P1-5: hits targets cleanly with pitched firearm shots from elevated catwalks/mezzanines and upward shots", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage(), "prison");
    stepFrames(sim, 3);
    sim.triggerBrawl();

    // Isolate a single ground-floor target 8m in front of the elevated catwalk shooter
    const target = sim.patrons.find((p) => p.id === "inmate-1");
    expect(target).toBeDefined();
    if (!target) return;
    for (const p of sim.patrons) {
      if (p !== target) {
        p.state = "downed";
        p.hp = 0;
      }
    }
    for (const prop of sim.destructibleProps) {
      prop.broken = true;
      prop.hp = 0;
    }

    // 1. Shoot DOWN from elevated catwalk (y = 3.2, muzzleY = 4.6) at ground inmate 8m away (pitch ~ -0.41 rad)
    target.x = 0;
    target.y = 0;
    target.z = 0;
    target.vx = 0;
    target.vz = 0;
    target.hp = 300;
    target.state = "calm";

    const shooterX = 0;
    const shooterY = 3.2;
    const shooterZ = 8.0;
    const muzzleY = shooterY + sim.getPlayerEyeHeight() - 0.14;
    const aimHeadY = target.y + 1.68 * target.heightScale;
    const dx = target.x - shooterX;
    const dz = target.z - shooterZ;
    const horizDist = Math.hypot(dx, dz);
    const yawToTarget = Math.atan2(dx, dz);
    const pitchToHead = Math.atan2(aimHeadY - muzzleY, horizDist);

    sim.equipWeapon("pistol");
    sim.setPlayerPose(shooterX, shooterY, shooterZ, yawToTarget, pitchToHead);
    sim.consumeEvents();

    const hpBeforeHead = target.hp;
    sim.update(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    const headEvents = sim.consumeEvents();
    const headHit = headEvents.find((e) => e.type === "hit" && e.targetId === target.id);
    expect(headHit).toBeDefined();
    if (headHit && headHit.type === "hit") {
      expect(headHit.zone).toBe("head");
      expect(headHit.headshot).toBe(true);
    }
    expect(target.hp).toBeLessThan(hpBeforeHead);

    // 1b. Steeper downward pitch (~ -0.52 rad) from catwalk to torso 6m horizontally away
    sim.firearmCooldownTimer = 0;
    sim.swingTimer = 0;
    sim.hitstopTimer = 0;
    sim.attackLockUntilRelease = false;
    target.x = 0;
    target.y = 0;
    target.z = 2.0;
    target.vx = 0;
    target.vz = 0;
    target.hp = 300;
    target.state = "calm";
    const steepChestY = target.y + 1.15 * target.heightScale;
    const steepPitch = Math.atan2(
      steepChestY - muzzleY,
      Math.hypot(target.x - shooterX, target.z - shooterZ),
    );
    expect(steepPitch).toBeLessThan(-0.5);
    sim.setPlayerPose(shooterX, shooterY, shooterZ, Math.PI, steepPitch);
    sim.consumeEvents();
    const hpBeforeSteep = target.hp;
    sim.update(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    const steepEvents = sim.consumeEvents();
    const steepHit = steepEvents.find((e) => e.type === "hit" && e.targetId === target.id);
    expect(steepHit).toBeDefined();
    if (steepHit && steepHit.type === "hit") {
      expect(steepHit.zone).toBe("torso");
    }
    expect(target.hp).toBeLessThan(hpBeforeSteep);

    // 2. Shoot UP from ground floor (y = 0) at elevated catwalk target (y = 3.2) 8m away
    sim.firearmCooldownTimer = 0;
    sim.swingTimer = 0;
    sim.hitstopTimer = 0;
    sim.attackLockUntilRelease = false;
    target.x = 0;
    target.y = 3.2;
    target.z = 8.2;
    target.vx = 0;
    target.vz = 0;
    target.hp = 300;
    target.state = "calm";

    const groundMuzzleY = sim.getPlayerEyeHeight() - 0.14;
    const aimChestY = target.y + 1.1 * target.heightScale;
    const pitchUp = Math.atan2(aimChestY - groundMuzzleY, 8.2);
    sim.setPlayerPose(0, 0, 0, 0, pitchUp);
    sim.consumeEvents();

    const hpBeforeUp = target.hp;
    sim.update(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    expect(target.hp).toBeLessThan(hpBeforeUp);

    // 3. Shoot DOWN at a destructible prop from the catwalk
    sim.firearmCooldownTimer = 0;
    sim.swingTimer = 0;
    sim.hitstopTimer = 0;
    sim.attackLockUntilRelease = false;
    const origProp = sim.destructibleProps[0];
    expect(origProp).toBeDefined();
    if (origProp) {
      const prop = {
        ...origProp,
        broken: false,
        hp: origProp.maxHp,
        x: 0,
        y: 0,
        z: 1.0,
      };
      sim.destructibleProps[0] = prop;
      target.state = "downed";
      target.hp = 0;
      const propPitch = Math.atan2(0.4 - muzzleY, Math.hypot(prop.x - shooterX, prop.z - shooterZ));
      const propYaw = Math.atan2(prop.x - shooterX, prop.z - shooterZ);
      sim.setPlayerPose(shooterX, shooterY, shooterZ, propYaw, propPitch);
      sim.update(
        1 / 60,
        makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
      );
      expect(prop.hp).toBeLessThan(prop.maxHp);
    }
  });

  it("P2-2: clears berserkTimer and all transient combat timers on Victory and Defeat", () => {
    const victorySim = new BrawlSimulation(false, createMemoryStorage(), "biker-bar");
    stepFrames(victorySim, 3);
    victorySim.setRage(BERSERK_RAGE_COST);
    victorySim.triggerPower("berserk");
    victorySim.swingTimer = 0.25;
    victorySim.swingDuration = 0.35;
    victorySim.kickTimer = 0.18;
    victorySim.hitstopTimer = 0.06;
    victorySim.smiteAimTimer = 1.2;
    victorySim.isBlocking = true;
    victorySim.isChargingAttack = true;
    victorySim.heavyChargeSec = 0.4;
    victorySim.isSprinting = true;
    victorySim.attackLockUntilRelease = true;

    victorySim.setVictory();
    const vSnap = victorySim.getStateSnapshot();
    expect(victorySim.mode).toBe("victory");
    expect(victorySim.berserkTimer).toBe(0);
    expect(vSnap.berserkActive).toBe(false);
    expect(victorySim.hitstopTimer).toBe(0);
    expect(victorySim.swingTimer).toBe(0);
    expect(victorySim.kickTimer).toBe(0);
    expect(victorySim.smiteAimTimer).toBe(0);
    expect(victorySim.isBlocking).toBe(false);
    expect(victorySim.isChargingAttack).toBe(false);
    expect(victorySim.heavyChargeSec).toBe(0);
    expect(victorySim.isSprinting).toBe(false);
    expect(victorySim.attackLockUntilRelease).toBe(false);

    const defeatSim = new BrawlSimulation(false, createMemoryStorage(), "biker-bar");
    stepFrames(defeatSim, 3);
    defeatSim.setRage(BERSERK_RAGE_COST);
    defeatSim.triggerPower("berserk");
    defeatSim.swingTimer = 0.2;
    defeatSim.kickTimer = 0.15;
    defeatSim.hitstopTimer = 0.05;
    defeatSim.attackLockUntilRelease = true;

    defeatSim.setDefeat();
    const dSnap = defeatSim.getStateSnapshot();
    expect(defeatSim.mode).toBe("defeat");
    expect(defeatSim.berserkTimer).toBe(0);
    expect(dSnap.berserkActive).toBe(false);
    expect(defeatSim.hitstopTimer).toBe(0);
    expect(defeatSim.swingTimer).toBe(0);
    expect(defeatSim.kickTimer).toBe(0);
    expect(defeatSim.attackLockUntilRelease).toBe(false);
  });

  it("P2-3: prevents melee parry from deflecting or staggering distant enemy gunshots", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage(), "prison");
    stepFrames(sim, 3);
    sim.triggerBrawl();

    const guard = sim.patrons.find((p) => p.id === "guard-catwalk-north");
    expect(guard).toBeDefined();
    if (!guard) return;
    for (const p of sim.patrons) {
      if (p !== guard) {
        p.state = "downed";
        p.hp = 0;
      }
    }

    // Place armed guard 10m away in clear sightline facing player
    guard.x = 0;
    guard.y = 0;
    guard.z = 5.0;
    guard.vx = 0;
    guard.vz = 0;
    guard.weaponId = "pistol";
    guard.weaponAmmo = 6;
    guard.state = "chase";
    guard.attackCooldown = 0;
    guard.targetKind = "player";
    guard.targetId = null;

    sim.setPlayerPose(0, 0, -5.0, 0, 0);
    sim.playerHp = 100;
    sim.consumeEvents();

    // Advance until guard enters ranged windup and fires while player holds fresh parry window
    let fired = false;
    for (let i = 0; i < 60; i += 1) {
      sim.parryWindowTimer = 0.22;
      sim.isBlocking = false;
      sim.update(1 / 60, makeInput());
      const events = sim.consumeEvents();
      if (events.some((e) => e.type === "gunshot" && !e.byPlayer)) {
        fired = true;
        expect(events.some((e) => e.type === "parry")).toBe(false);
        break;
      }
    }

    expect(fired).toBe(true);
    expect(sim.parryCount).toBe(0);
    expect(sim.playerHp).toBeLessThan(100);
    expect(guard.state).not.toBe("staggered");
    expect(Math.hypot(guard.vx, guard.vz)).toBeLessThan(1.5);
  });

  it("P2-4 & P3-1: caches bossPatronIndex, reuses snapshot scratch, and guards non-finite dtSec against NaN poisoning", () => {
    const storage = createMemoryStorage();
    for (const levelId of ["biker-bar", "disco", "prison"] as const) {
      const sim = new BrawlSimulation(false, storage, levelId);
      const boss = sim.getBossPatron();
      expect(boss).not.toBeNull();
      expect(sim.bossPatronIndex).toBeGreaterThanOrEqual(0);
      expect(sim.patrons[sim.bossPatronIndex]).toBe(boss);
    }

    // Snapshot scratch reuse reflects live state updates
    const sim = new BrawlSimulation(true, storage, "biker-bar");
    const snapA = sim.getStateSnapshot();
    expect(snapA.mode).toBe("menu");

    // Non-finite dtSec in menu mode must not produce NaN in patron walkPhase
    sim.update(Number.NaN, makeInput());
    sim.update(Number.POSITIVE_INFINITY, makeInput());
    expect(Number.isFinite(sim.patrons[0]?.walkPhase ?? 0)).toBe(true);

    sim.startGame();
    stepFrames(sim, 3);
    const elapsedBefore = sim.elapsedSec;
    const xBefore = sim.playerX;
    const yBefore = sim.playerY;
    const zBefore = sim.playerZ;

    // Non-finite dtSec in playing mode must not poison elapsedSec or player position
    sim.update(Number.NaN, makeInput({ moveY: -1 }));
    sim.update(Number.POSITIVE_INFINITY, makeInput({ moveY: -1 }));
    sim.update(Number.NEGATIVE_INFINITY, makeInput({ moveY: -1 }));
    expect(sim.elapsedSec).toBe(elapsedBefore);
    expect(sim.playerX).toBe(xBefore);
    expect(sim.playerY).toBe(yBefore);
    expect(sim.playerZ).toBe(zBefore);

    const snapB = sim.getStateSnapshot();
    expect(snapB).toBe(snapA);
    expect(snapB.mode).toBe("playing");
  });
});
