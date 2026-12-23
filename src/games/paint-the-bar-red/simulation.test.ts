import { describe, expect, it } from "vitest";
import { createEmptyActionMap, type InputAction, type InputSnapshot } from "../../shared/input.ts";
import type { StorageLike } from "../../shared/storage.ts";
import {
  BAR_MEZZANINE_Y,
  BERSERK_DURATION_SEC,
  BERSERK_RAGE_COST,
  BLOCK_DAMAGE_REDUCTION,
  FALL_DAMAGE_AMOUNT,
  HEAVY_CHARGE_THRESHOLD_SEC,
  KICK_BOWL_DAMAGE,
  KICK_DAMAGE,
  MAX_SIMULTANEOUS_CLOSE_ATTACKERS,
  MOOSE_MACHETE_POS,
  PARRY_RAGE_GAIN,
  PARRY_STAGGER_SEC,
  PATRON_SPAWNS,
  PLAYER_MAX_HP,
  PLAYER_SPAWN,
  SHOCKWAVE_DAMAGE,
  SHOCKWAVE_RAGE_COST,
  WEAPONS,
  WEAPON_IDS,
  getWeaponSpec,
} from "./config.ts";
import {
  BrawlSimulation,
  computeBarRank,
  lerpAngle,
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
    expect(WEAPON_IDS).toHaveLength(10);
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

    // Advance until hit resolves
    stepFrames(sim, 16);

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

    stepFrames(sim, 18);
    expect(target.hp).toBe(hpBeforeHeavy - WEAPONS["broken-bottle"].heavyDamage);
    expect(sim.weaponDurability).toBe(WEAPONS["broken-bottle"].durability - 1);
  });

  it("reduces damage on Block and rewards Timed Parry with zero damage, stagger, stamina, and rage", () => {
    const sim = new BrawlSimulation(false, createMemoryStorage());
    stepFrames(sim, 3);
    sim.triggerBrawl();

    const attacker = sim.patrons.find((p) => p.id === "bar-biker-1");
    expect(attacker).toBeDefined();
    if (!attacker) return;

    // Place attacker directly in front of player and about to finish windup
    sim.setPlayerPose(attacker.x, attacker.y, attacker.z - 1.2, 0, 0);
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
});
