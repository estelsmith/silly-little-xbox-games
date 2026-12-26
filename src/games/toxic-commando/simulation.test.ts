import { describe, expect, it } from "vitest";
import {
  CORPSE_LIFETIME_SEC,
  CRATE_RESPAWN_SEC,
  EXTRACTION_DURATION_SEC,
  FIXED_DT,
  MAX_ACTIVE_ZOMBIES,
  MAX_ZOMBIE_CORPSES,
  VEHICLE_AMMO_BOX_COOLDOWN_SEC,
  WEAPON_SPECS,
  WINCH_GATE_PULL_SEC,
} from "./constants.ts";
import { ToxicCommandoSimulation } from "./simulation.ts";
import { DEFAULT_PROGRESS } from "./storage.ts";
import type { SimInputFrame } from "./types.ts";

function emptyInput(overrides: Partial<SimInputFrame> = {}): SimInputFrame {
  return {
    moveX: 0,
    moveY: 0,
    aimDeltaYaw: 0,
    aimDeltaPitch: 0,
    fireHeld: false,
    adsHeld: false,
    sprintHeld: false,
    winchHeld: false,
    jumpPressed: false,
    meleePressed: false,
    interactOrReloadPressed: false,
    cycleWeaponPressed: false,
    selectWeapon: null,
    grenadePressed: false,
    skillPressed: false,
    empPressed: false,
    ...overrides,
  };
}

function stepFrames(
  sim: ToxicCommandoSimulation,
  count: number,
  input: SimInputFrame = emptyInput(),
  dt = FIXED_DT,
) {
  const allEvents = [];
  for (let i = 0; i < count; i += 1) {
    allEvents.push(...sim.step(dt, input));
  }
  return allEvents;
}

describe("ToxicCommandoSimulation", () => {
  it("initializes in title mode, switches classes, and increments worldRevision on start", () => {
    const sim = new ToxicCommandoSimulation("strike", 42);
    expect(sim.mode).toBe("title");
    expect(sim.player.maxHp).toBe(100);
    const rev0 = sim.worldRevision;

    sim.setClass("medic");
    expect(sim.classId).toBe("medic");
    expect(sim.player.maxHp).toBe(125);

    sim.step(FIXED_DT, emptyInput());
    expect(sim.visualTimeSec).toBeGreaterThan(0);

    sim.startMission("operator");
    expect(sim.mode).toBe("playing");
    expect(sim.stage).toBe("nests");
    expect(sim.worldRevision).toBe(rev0 + 1);
    expect(sim.vehicle.maxArmor).toBe(Math.round(140 * 1.3));
    expect(sim.radio).not.toBeNull();

    // Zero or negative dt is a safe no-op
    expect(sim.step(0, emptyInput())).toEqual([]);
    expect(sim.step(Number.NaN, emptyInput())).toEqual([]);
  });

  it("handles on-foot movement, jumping, sprinting, ADS, mud contamination, and weapon switching", () => {
    const sim = new ToxicCommandoSimulation("strike", 7);
    sim.startMission();
    sim.enemies = [];

    const startZ = sim.player.z;
    stepFrames(sim, 30, emptyInput({ moveY: -1, sprintHeld: true, aimDeltaYaw: 0.002 }));
    expect(sim.player.z).toBeGreaterThan(startZ + 3);
    expect(sim.player.sprinting).toBe(true);

    // Jump rises and lands back at y = 0
    sim.step(FIXED_DT, emptyInput({ jumpPressed: true }));
    expect(sim.player.y).toBeGreaterThan(0);
    stepFrames(sim, 60, emptyInput());
    expect(sim.player.y).toBe(0);

    // ADS blends up smoothly
    stepFrames(sim, 25, emptyInput({ adsHeld: true }));
    expect(sim.player.adsBlend).toBeGreaterThan(0.8);

    // Direct weapon select & cycle
    sim.step(FIXED_DT, emptyInput({ selectWeapon: "holo-shotgun" }));
    expect(sim.player.activeWeapon).toBe("holo-shotgun");
    sim.step(FIXED_DT, emptyInput({ cycleWeaponPressed: true }));
    expect(sim.player.activeWeapon).toBe("flamethrower");

    // Mud increases contamination and triggers slow tick damage at >= 75
    sim.setPlayerPose(-12, -20, 0);
    sim.player.sludgeContamination = 80;
    const hpBefore = sim.player.hp;
    stepFrames(sim, 30, emptyInput());
    expect(sim.player.inMud).toBe(true);
    expect(sim.player.hp).toBeLessThan(hpBefore);
  });

  it("fires AR, Shotgun, Flamethrower, reloads, swings Wonderboy melee, and throws grenades", () => {
    const sim = new ToxicCommandoSimulation("defender", 11);
    sim.startMission();
    sim.enemies = [];
    sim.setPlayerPose(0, -60, 0, 0);

    // Place a zombie directly ahead for AR headshot/body hits
    sim.spawnHordeAround(0, -52, 1, false);
    const target = sim.enemies[0];
    expect(target).toBeDefined();
    if (target) {
      target.x = 0;
      target.z = -52;
    }

    // Fire AR until reload triggers or enemy dies
    const fireEvents = stepFrames(sim, 20, emptyInput({ fireHeld: true, adsHeld: true }));
    expect(fireEvents.some((e) => e.type === "weapon-fire" && e.weapon === "assault-rifle")).toBe(
      true,
    );
    expect(sim.player.ammo["assault-rifle"].mag).toBeLessThan(30);

    // Manual reload
    const reloadEvents = sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    expect(reloadEvents.some((e) => e.type === "reload-start")).toBe(true);
    expect(sim.player.reloadingSec).toBeGreaterThan(0);
    stepFrames(sim, 120, emptyInput());
    expect(sim.player.ammo["assault-rifle"].mag).toBe(30);

    // Shotgun burst
    sim.step(FIXED_DT, emptyInput({ selectWeapon: "holo-shotgun" }));
    const sgEvents = sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect(sgEvents.some((e) => e.type === "weapon-fire" && e.weapon === "holo-shotgun")).toBe(
      true,
    );

    // Flamethrower ignites close zombie
    sim.step(FIXED_DT, emptyInput({ selectWeapon: "flamethrower" }));
    stepFrames(sim, 10, emptyInput());
    sim.spawnHordeAround(0, -54, 1, false);
    const burnTarget = sim.enemies[sim.enemies.length - 1];
    if (burnTarget) {
      burnTarget.x = 0;
      burnTarget.z = -54;
    }
    sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect(burnTarget?.burnSec).toBeGreaterThan(0);

    // Wonderboy bat melee bash hits and knocks back close enemy
    if (burnTarget) {
      burnTarget.alive = true;
      burnTarget.hp = 80;
      burnTarget.x = 0;
      burnTarget.z = -58;
    }
    const meleeEvents = sim.step(FIXED_DT, emptyInput({ meleePressed: true }));
    expect(meleeEvents.some((e) => e.type === "melee-swing" && e.hitCount > 0)).toBe(true);
    expect(sim.player.meleeSwingSec).toBeGreaterThan(0);

    // Frag grenade arc & detonation
    const grenadesBefore = sim.player.grenades;
    sim.step(FIXED_DT, emptyInput({ grenadePressed: true }));
    expect(sim.player.grenades).toBe(grenadesBefore - 1);
    const boomEvents = stepFrames(sim, 160, emptyInput());
    expect(boomEvents.some((e) => e.type === "explosion" && e.kind === "grenade")).toBe(true);
  });

  it("executes all 4 Class Tactical Skills (Fireball, Operator Drone, Medic Heal, Shock Barricade)", () => {
    // 1. Strike (Walter) — Kinetic Fireball
    const strike = new ToxicCommandoSimulation("strike", 1);
    strike.startMission();
    strike.enemies = [];
    const strikeEvents = strike.step(FIXED_DT, emptyInput({ skillPressed: true }));
    expect(strikeEvents.some((e) => e.type === "skill-used" && e.classId === "strike")).toBe(true);
    expect(strike.projectiles.some((p) => p.kind === "fireball")).toBe(true);
    const fbEvents = stepFrames(strike, 180, emptyInput());
    expect(fbEvents.some((e) => e.type === "explosion" && e.kind === "fireball")).toBe(true);

    // 2. Operator (Ruby) — Combat/Repair Drone zaps enemies & repairs Maverick
    const op = new ToxicCommandoSimulation("operator", 2);
    op.startMission();
    op.enemies = [];
    op.vehicle.armor = 50;
    op.spawnHordeAround(op.player.x, op.player.z + 6, 1, false);
    const droneEnemy = op.enemies[0];
    op.step(FIXED_DT, emptyInput({ skillPressed: true }));
    expect(op.drone.active).toBe(true);
    stepFrames(op, 60, emptyInput());
    expect(op.vehicle.armor).toBeGreaterThan(50);
    expect(droneEnemy ? droneEnemy.hp < droneEnemy.maxHp : false).toBe(true);

    // 3. Medic (Astrid) — Field Heal Pulse restores HP, purges sludge, pushes enemies
    const med = new ToxicCommandoSimulation("medic", 3);
    med.startMission();
    med.enemies = [];
    med.player.hp = 40;
    med.player.sludgeContamination = 70;
    med.spawnHordeAround(med.player.x, med.player.z + 3, 1, false);
    med.step(FIXED_DT, emptyInput({ skillPressed: true }));
    expect(med.player.hp).toBe(95);
    expect(med.player.sludgeContamination).toBe(0);

    // 4. Defender (Cato) — Shock Barricade slows and zaps nearby enemies
    const def = new ToxicCommandoSimulation("defender", 4);
    def.startMission();
    def.enemies = [];
    def.step(FIXED_DT, emptyInput({ skillPressed: true }));
    expect(def.barricade.active).toBe(true);
    def.spawnHordeAround(def.barricade.x, def.barricade.z + 1, 1, false);
    const shocked = def.enemies[0];
    if (shocked) {
      shocked.x = def.barricade.x;
      shocked.z = def.barricade.z + 1;
    }
    stepFrames(def, 40, emptyInput());
    expect(shocked ? shocked.hp < shocked.maxHp : false).toBe(true);
  });

  it("chain-detonates explosive red barrels and breaches the Blast Gate via gunfire/barrels", () => {
    const sim = new ToxicCommandoSimulation("strike", 5);
    sim.startMission();
    sim.enemies = [];

    // Barrel-3 (-16, -22) and Barrel-4 (-13, -16) are within 8m of each other!
    sim.setPlayerPose(-16, -28, 0, 0.08);
    const events = stepFrames(sim, 10, emptyInput({ fireHeld: true, adsHeld: true }));
    const barrel3 = sim.barrels.find((b) => b.id === "barrel-3");
    const barrel4 = sim.barrels.find((b) => b.id === "barrel-4");
    expect(barrel3?.exploded).toBe(true);
    expect(barrel4?.exploded).toBe(true);
    expect(events.filter((e) => e.type === "explosion" && e.kind === "barrel").length).toBe(2);

    // Anti-softlock: Blast Gate can also be breached via barrels + gunfire without winch
    sim.setPlayerPose(-4.5, 4, 0, 0.12);
    stepFrames(sim, 30, emptyInput({ fireHeld: true, adsHeld: true }));
    expect(sim.blastGateOpen).toBe(true);
  });

  it("simulates Maverick enter/exit, mud bogging, winch mud pull, winch Blast Gate breach, bullbar roadkills, turret, EMP, and auto-recovery", () => {
    const sim = new ToxicCommandoSimulation("operator", 19);
    sim.startMission();
    sim.enemies = [];

    // Walk up to Maverick and enter
    sim.setPlayerPose(sim.vehicle.x - 2, sim.vehicle.z, 0);
    const enterEvents = sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    expect(sim.player.inVehicle).toBe(true);
    expect(enterEvents.some((e) => e.type === "vehicle-toggle" && e.entered)).toBe(true);

    // Mud bogging slows Maverick, then Winch pulls it forward even at 0 fuel!
    sim.setVehiclePose(-12, -20, 0, 0);
    sim.vehicle.fuel = 0;
    stepFrames(sim, 20, emptyInput({ moveY: -1 }));
    expect(sim.vehicle.inMud).toBe(true);
    const boggedZ = sim.vehicle.z;

    const winchEvents = stepFrames(sim, 35, emptyInput({ winchHeld: true }));
    expect(winchEvents.some((e) => e.type === "winch-tick")).toBe(true);
    expect(sim.vehicle.z).toBeGreaterThan(boggedZ + 4);

    // Release winch cleanly
    sim.step(FIXED_DT, emptyInput({ winchHeld: false }));
    expect(sim.vehicle.winchActive).toBe(false);

    // Winch rips open the Blast Gate in ~1.6s (faster for Operator!)
    sim.setVehiclePose(0, 2, 0, 0);
    expect(sim.blastGateOpen).toBe(false);
    const gateSteps = Math.ceil((WINCH_GATE_PULL_SEC + 0.5) / FIXED_DT);
    const gateEvents = stepFrames(sim, gateSteps, emptyInput({ winchHeld: true }));
    expect(sim.blastGateOpen).toBe(true);
    expect(gateEvents.some((e) => e.type === "explosion" && e.kind === "gate")).toBe(true);

    // High-speed bullbar roadkill + Roof HMG turret + EMP Shockwave
    sim.vehicle.fuel = 100;
    sim.setVehiclePose(0, -52, 0, 14);
    sim.spawnHordeAround(0, -49, 1, false);
    const roadTarget = sim.enemies[0];
    if (roadTarget) {
      roadTarget.x = 0;
      roadTarget.z = -49;
    }
    stepFrames(sim, 25, emptyInput({ moveY: -1 }));
    expect(sim.stats.roadkills).toBeGreaterThanOrEqual(1);
    const turretEvents = sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect(turretEvents.some((e) => e.type === "turret-fire")).toBe(true);

    // EMP blasts horde in 13m radius
    sim.spawnHordeAround(sim.vehicle.x, sim.vehicle.z + 5, 3, false);
    const empEvents = sim.step(FIXED_DT, emptyInput({ empPressed: true }));
    expect(empEvents.some((e) => e.type === "emp-blast")).toBe(true);
    expect(sim.vehicle.empFlashSec).toBeGreaterThan(0);

    // Exit Maverick
    const exitEvents = sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    expect(sim.player.inVehicle).toBe(false);
    expect(exitEvents.some((e) => e.type === "vehicle-toggle" && !e.entered)).toBe(true);

    // Vehicle auto-recovery after being disabled (0 armor)
    sim.setInVehicle(true);
    sim.vehicle.armor = 1;
    // Ram a Slob boss or let enemy break armor
    sim.spawnSlobBossAt(sim.vehicle.x, sim.vehicle.z + 2.5);
    sim.vehicle.speed = 10;
    stepFrames(sim, 10, emptyInput({ moveY: -1 }));
    expect(sim.vehicle.disabledSec).toBeGreaterThan(0);
    expect(sim.player.inVehicle).toBe(false);
    // Advance past 6s recovery timer
    sim.enemies = [];
    stepFrames(sim, 400, emptyInput());
    expect(sim.vehicle.disabledSec).toBe(0);
    expect(sim.vehicle.armor).toBeGreaterThan(0);
  });

  it("progresses through Nests -> Slob Boss (with 2.5x crimson pustule crits) -> Extraction -> Victory", () => {
    const sim = new ToxicCommandoSimulation("strike", 29);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];

    // Destroy all 3 nests via damage (last nest spawns Slob Boss!)
    for (const nest of sim.nests) {
      nest.hp = 10;
      sim.player.fireCooldownSec = 0;
      sim.setPlayerPose(nest.x, nest.z - 6, 0, 0);
      sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
    }
    expect(sim.stage).toBe("boss");
    const boss = sim.enemies.find((e) => e.kind === "slob-boss" && e.alive);
    expect(boss).toBeDefined();

    // Aim upward at the Slob's crimson shoulder pustules (y ~ 3.0m) for 2.5x CRIT!
    if (boss) {
      sim.setPlayerPose(boss.x, boss.z - 10, 0, -0.16);
      sim.player.fireCooldownSec = 0;
      const hpBefore = boss.hp;
      const critEvents = sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
      expect(critEvents.some((e) => e.type === "enemy-hit" && e.crit)).toBe(true);
      // 26 base * 1.15 strike * 2.5 crit = 74.75 dmg in a single AR shot!
      expect(hpBefore - boss.hp).toBeGreaterThan(65);

      // Finish off the Slob Boss -> triggers Extraction phase!
      boss.hp = 20;
      sim.player.fireCooldownSec = 0;
      const killBossEvents = sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
      expect(killBossEvents.some((e) => e.type === "extraction-started")).toBe(true);
    }

    expect(sim.stage).toBe("extraction");
    expect(sim.extractionRemainingSec).toBeCloseTo(EXTRACTION_DURATION_SEC, 1);

    // Move into Extraction Helipad and survive countdown to Victory
    sim.setPlayerPose(sim.world.extractionCenter.x, sim.world.extractionCenter.z, 0);
    sim.extractionRemainingSec = 0.25;
    const endEvents = stepFrames(sim, 30, emptyInput());
    expect(sim.mode).toBe("victory");
    expect(endEvents.some((e) => e.type === "mission-end" && e.victory)).toBe(true);

    const hud = sim.getHudSnapshot(false, "xbox", DEFAULT_PROGRESS, 0);
    expect(hud.mode).toBe("victory");
    expect(hud.nestsDestroyed).toBe(3);
    expect(hud.score).toBeGreaterThan(0);
  });

  it("handles Defeat, Supply Crate auto-collection & respawn, enemy caps, and debug helpers", () => {
    const sim = new ToxicCommandoSimulation("strike", 33);
    sim.startMission();
    sim.enemies = [];

    // Supply crate pickup & 35s respawn anti-softlock
    const crate1 = sim.crates[0];
    expect(crate1?.available).toBe(true);
    sim.player.hp = 30;
    sim.player.grenades = 0;
    sim.player.ammo["assault-rifle"].reserve = 0;
    if (crate1) {
      sim.setPlayerPose(crate1.x, crate1.z, 0);
    }
    const crateEvents = sim.step(FIXED_DT, emptyInput());
    expect(crateEvents.some((e) => e.type === "pickup-crate")).toBe(true);
    expect(crate1?.available).toBe(false);
    expect(sim.player.hp).toBe(70);
    expect(sim.player.grenades).toBe(2);
    expect(sim.player.ammo["assault-rifle"].reserve).toBe(180);

    // Move away and advance 35s -> crate respawns!
    sim.godMode = true;
    sim.setPlayerPose(0, -68, 0);
    stepFrames(sim, Math.ceil((CRATE_RESPAWN_SEC + 0.5) / FIXED_DT), emptyInput());
    expect(crate1?.available).toBe(true);
    sim.godMode = false;

    // Horde cap enforcement
    sim.spawnHordeAround(0, -30, 50, true);
    expect(sim.enemies.filter((e) => e.alive).length).toBeLessThanOrEqual(MAX_ACTIVE_ZOMBIES);

    // Debug helpers & HUD snapshot
    expect(sim.forceWinchAttach("pylon-marsh-cs")).toBe(true);
    expect(sim.forceWinchAttach("nonexistent")).toBe(false);
    sim.openBlastGate();
    expect(sim.blastGateOpen).toBe(true);
    sim.clearRadio();
    expect(sim.radio).toBeNull();
    sim.resetVisualPhase();
    expect(sim.visualTimeSec).toBe(0);

    const hud = sim.getHudSnapshot(true, "keyboard-mouse", DEFAULT_PROGRESS, 2);
    expect(hud.isPaused).toBe(true);
    expect(hud.focusIndex).toBe(2);

    // Trigger Defeat
    sim.triggerDefeat();
    expect(sim.mode).toBe("defeat");

    // Reset to title and triggerVictory path
    sim.startMission();
    sim.triggerExtractionPhase();
    expect(sim.stage).toBe("extraction");
    sim.triggerVictory();
    expect(sim.mode).toBe("victory");
    sim.resetToTitle();
    expect(sim.mode).toBe("title");
  });

  it("handles Spitter acid projectiles, Nuker explosions, manual Maverick hood repair, and combat defeat", () => {
    const sim = new ToxicCommandoSimulation("strike", 77);
    sim.startMission();
    sim.enemies = [];

    // Disabled Maverick manual hood repair
    sim.vehicle.disabledSec = 5;
    sim.vehicle.armor = 0;
    sim.setPlayerPose(sim.vehicle.x - 2, sim.vehicle.z, 0);
    const repairHud = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(repairHud.prompt?.kind).toBe("repair-vehicle");
    sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    expect(sim.vehicle.disabledSec).toBe(0);
    expect(sim.vehicle.armor).toBeGreaterThan(0);

    // Spawn a mixed horde with specials near player so Spitter & Nuker trigger
    sim.setPlayerPose(0, -60, 0);
    sim.spawnHordeAround(0, -48, 12, true);
    const spitter = sim.enemies.find((e) => e.kind === "spitter");
    if (spitter) {
      spitter.x = 0;
      spitter.z = -50;
      spitter.attackCooldownSec = 0;
    }
    const nuker = sim.enemies.find((e) => e.kind === "nuker");
    if (nuker) {
      nuker.x = 0;
      nuker.z = -58.2;
      nuker.attackCooldownSec = 0;
    }
    const events = stepFrames(sim, 90, emptyInput());
    expect(events.some((e) => e.type === "explosion" && e.kind === "nuker")).toBe(true);
    expect(events.some((e) => e.type === "player-hurt")).toBe(true);

    // Low HP combat defeat
    sim.player.hp = 1;
    stepFrames(sim, 120, emptyInput());
    expect(sim.mode).toBe("defeat");
  });

  it("aligns Maverick roof HMG turret to hit ground zombies at default pitch, tracks steering, and safely exits near walls", () => {
    const sim = new ToxicCommandoSimulation("operator", 101);
    sim.startMission();
    sim.enemies = [];

    // Boarding aligns turret forward with Maverick chassis yaw even if player approached facing sideways
    sim.setVehiclePose(0, -40, 0.45, 0);
    sim.setPlayerPose(-2.5, -40, -1.2, 0.25);
    sim.setInVehicle(true);
    expect(sim.vehicle.turretYaw).toBeCloseTo(0.45, 4);
    expect(sim.vehicle.turretPitch).toBe(0);

    // At default turretPitch = 0, roof HMG must hit a regular Roamer zombie 12m straight ahead
    sim.setVehiclePose(0, -40, 0, 0);
    sim.spawnHordeAround(0, -28, 1, false);
    const roamer = sim.enemies[0];
    expect(roamer).toBeDefined();
    if (roamer) {
      roamer.x = 0;
      roamer.z = -28;
      const hpBefore = roamer.hp;
      const events = stepFrames(sim, 12, emptyInput({ fireHeld: true }));
      expect(events.some((e) => e.type === "turret-fire")).toBe(true);
      expect(roamer.hp).toBeLessThan(hpBefore);
    }

    // Steering rotates turretYaw along with vehicle yaw
    const yawBefore = sim.vehicle.yaw;
    const turretBefore = sim.vehicle.turretYaw;
    stepFrames(sim, 20, emptyInput({ moveY: -1, moveX: 1 }));
    expect(sim.vehicle.yaw - yawBefore).toBeGreaterThan(0.15);
    expect(sim.vehicle.turretYaw - turretBefore).toBeCloseTo(sim.vehicle.yaw - yawBefore, 2);

    // Exiting parked right against the closed Blast Gate never teleports player across z = 12
    sim.blastGateOpen = false;
    sim.setVehiclePose(0, 8.9, Math.PI * 0.5, 0);
    sim.setInVehicle(false);
    expect(sim.player.z).toBeLessThan(10.9);
  });

  it("tracks non-lethal Slob Boss pustule crits, ballistic boss acid hits, and Blast Gate winch relaxation", () => {
    const sim = new ToxicCommandoSimulation("strike", 102);
    sim.startMission();
    sim.enemies = [];

    // Releasing Blast Gate winch early relaxes pull tension back to 0 so HUD bar clears
    sim.setInVehicle(true);
    sim.setVehiclePose(0, 2, 0, 0);
    stepFrames(sim, 30, emptyInput({ winchHeld: true }));
    expect(sim.blastGatePullSec).toBeGreaterThan(0.3);
    stepFrames(sim, 180, emptyInput({ winchHeld: false }));
    expect(sim.blastGatePullSec).toBe(0);
    sim.setInVehicle(false);

    // Non-lethal Slob Boss crimson pustule hit (including crown y ~ 4.2m) increments stats.crits immediately
    sim.spawnSlobBossAt(0, 70);
    const boss = sim.enemies.find((e) => e.kind === "slob-boss");
    expect(boss).toBeDefined();
    sim.setPlayerPose(0, 60, 0, -0.24);
    sim.player.fireCooldownSec = 0;
    const critsBefore = sim.stats.crits;
    const hitEvents = sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
    expect(hitEvents.some((e) => e.type === "enemy-hit" && e.crit)).toBe(true);
    expect(sim.stats.crits).toBeGreaterThan(critsBefore);
    expect(boss?.alive).toBe(true);

    // Slob Boss ranged acid lob at 16m arcs down to hit a stationary player (instead of sailing over head)
    sim.setPlayerPose(0, 54, 0, 0);
    const hpBefore = sim.player.hp;
    stepFrames(sim, 320, emptyInput());
    expect(sim.player.hp).toBeLessThan(hpBefore);
  });

  it("enforces flamethrower wall occlusion/gate width, melee facing arc, 3D grenade barrier clearance, and closed-gate nest guard", () => {
    const sim = new ToxicCommandoSimulation("strike", 103);
    sim.startMission();
    sim.enemies = [];

    // 1. Flamethrower cannot roast zombies through the closed Blast Gate wall
    sim.setActiveWeapon("flamethrower");
    sim.setPlayerPose(0, 8, 0, 0);
    sim.spawnHordeAround(0, 16, 1, false);
    const behindGate = sim.enemies[0];
    if (behindGate) {
      behindGate.x = 0;
      behindGate.z = 16;
      const hpBefore = behindGate.hp;
      sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
      expect(behindGate.hp).toBe(hpBefore);
      expect(behindGate.burnSec).toBe(0);
    }

    // 2. Flamethrower damages off-center Blast Gate leaf (x = 7, z = 8 facing North)
    sim.enemies = [];
    const gateHpBefore = sim.blastGateHp;
    sim.setPlayerPose(7, 8, 0, 0);
    sim.player.fireCooldownSec = 0;
    sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect(sim.blastGateHp).toBeLessThan(gateHpBefore);

    // 3. Wonderboy melee swing forward does NOT detonate a red barrel behind the player
    const barrel1 = sim.barrels.find((b) => b.id === "barrel-1");
    expect(barrel1).toBeDefined();
    if (barrel1) {
      sim.setPlayerPose(barrel1.x, barrel1.z + 2.5, 0, 0); // facing +Z, barrel is 2.5m behind at -Z
      sim.step(FIXED_DT, emptyInput({ meleePressed: true }));
      expect(barrel1.exploded).toBe(false);
    }

    // 4. Frag grenade arcs cleanly OVER 1.3m waist-high cover barrier (outpost-barrier-w at z = -48.2)
    sim.setPlayerPose(-8, -51, 0, -0.35);
    sim.step(FIXED_DT, emptyInput({ grenadePressed: true }));
    // Step 15 frames (~0.25s, grenade passes over z = -48.2 at y > 2.2m) — must NOT explode mid-air on barrier
    const earlyEvents = stepFrames(sim, 15, emptyInput());
    expect(earlyEvents.some((e) => e.type === "explosion" && e.kind === "grenade")).toBe(false);
    expect(sim.projectiles.some((p) => p.kind === "grenade" && p.z > -47.4)).toBe(true);

    // 5. While Blast Gate is closed and player is south, Nest #2 (north of gate) does not waste horde spawns
    sim.enemies = [];
    sim.blastGateOpen = false;
    sim.setPlayerPose(18, -10, 0, 0);
    const nest2 = sim.nests.find((n) => n.id === "nest-2");
    const nest1 = sim.nests.find((n) => n.id === "nest-1");
    if (nest1) nest1.destroyed = true;
    if (nest2) nest2.spawnTimerSec = 0.05;
    stepFrames(sim, 10, emptyInput());
    expect(sim.enemies.length).toBe(0);
  });

  it("applies burn and Shock Barricade DoT silently without emitting enemy-hit or clobbering active CRIT hitmarkers", () => {
    const sim = new ToxicCommandoSimulation("defender", 104);
    sim.startMission();
    sim.enemies = [];
    sim.setPlayerPose(0, -60, 0, 0);

    // 1. Burning zombie takes DoT without emitting enemy-hit, without puffing hitFlashSec, and without overwriting crit hitmarker
    sim.spawnHordeAround(0, -50, 1, false);
    const burner = sim.enemies[0];
    expect(burner).toBeDefined();
    if (burner) {
      burner.x = 0;
      burner.z = -50;
      burner.hp = 50;
      burner.burnSec = 3.0;
      burner.hitFlashSec = 0;
    }
    sim.player.hitMarkerSec = 0.16;
    sim.player.hitMarkerCrit = true;

    const burnTickEvents = sim.step(FIXED_DT, emptyInput());
    expect(burnTickEvents.some((e) => e.type === "enemy-hit")).toBe(false);
    expect(burner?.hp).toBeLessThan(50);
    expect(burner?.hitFlashSec).toBe(0);
    expect(sim.player.hitMarkerCrit).toBe(true);

    // Lethal burn tick still emits enemy-killed without enemy-hit
    if (burner) {
      burner.hp = 0.05;
      burner.burnSec = 2.0;
    }
    const burnKillEvents = sim.step(FIXED_DT, emptyInput());
    expect(burnKillEvents.some((e) => e.type === "enemy-hit")).toBe(false);
    expect(burnKillEvents.some((e) => e.type === "enemy-killed")).toBe(true);
    expect(burner?.alive).toBe(false);

    // 2. Shock Barricade DoT reduces HP and emits enemy-killed on lethal tick without emitting enemy-hit or clobbering crit hitmarker
    sim.enemies = [];
    sim.step(FIXED_DT, emptyInput({ skillPressed: true }));
    expect(sim.barricade.active).toBe(true);
    sim.spawnHordeAround(sim.barricade.x, sim.barricade.z + 1, 1, false);
    const shocked = sim.enemies[0];
    expect(shocked).toBeDefined();
    if (shocked) {
      shocked.x = sim.barricade.x;
      shocked.z = sim.barricade.z + 1;
      shocked.hp = 40;
      shocked.hitFlashSec = 0;
    }
    sim.player.hitMarkerSec = 0.16;
    sim.player.hitMarkerCrit = true;

    const shockTickEvents = sim.step(FIXED_DT, emptyInput());
    expect(shockTickEvents.some((e) => e.type === "enemy-hit")).toBe(false);
    expect(shocked?.hp).toBeLessThan(40);
    expect(shocked?.hitFlashSec).toBe(0);
    expect(sim.player.hitMarkerCrit).toBe(true);

    if (shocked) {
      shocked.hp = 0.1;
    }
    const shockKillEvents = sim.step(FIXED_DT, emptyInput());
    expect(shockKillEvents.some((e) => e.type === "enemy-hit")).toBe(false);
    expect(shockKillEvents.some((e) => e.type === "enemy-killed")).toBe(true);
    expect(shocked?.alive).toBe(false);
  });

  it("stops remaining roadkills, barrel ramming, turret fire, and EMP on the same tick Maverick is disabled mid-impact", () => {
    const sim = new ToxicCommandoSimulation("strike", 105);
    sim.startMission();
    sim.enemies = [];
    sim.setInVehicle(true);

    // Place Maverick with 1 armor moving fast toward a Slob Boss, a second zombie, and a nearby red barrel
    const barrel = sim.barrels[0];
    expect(barrel).toBeDefined();
    if (!barrel) return;

    sim.setVehiclePose(barrel.x, barrel.z - 0.5, 0, 12);
    sim.vehicle.armor = 1;
    sim.spawnSlobBossAt(barrel.x, barrel.z);
    sim.spawnHordeAround(barrel.x, barrel.z, 1, false);
    const bystander = sim.enemies.find((e) => e.kind !== "slob-boss");
    expect(bystander).toBeDefined();
    if (bystander) {
      bystander.x = barrel.x;
      bystander.z = barrel.z;
    }

    const events = sim.step(FIXED_DT, emptyInput({ fireHeld: true, empPressed: true }));
    expect(sim.player.inVehicle).toBe(false);
    expect(sim.vehicle.disabledSec).toBeGreaterThan(0);
    expect(events.some((e) => e.type === "turret-fire")).toBe(false);
    expect(events.some((e) => e.type === "emp-blast")).toBe(false);
    expect(barrel.exploded).toBe(false);
    expect(bystander?.alive).toBe(true);
    expect(sim.stats.roadkills).toBe(0);
  });

  it("keeps player and vehicle coordinates, angles, and speeds finite when given NaN or Infinity inputs", () => {
    const sim = new ToxicCommandoSimulation("strike", 106);
    sim.startMission();
    sim.enemies = [];

    sim.setPlayerPose(Number.NaN, Number.POSITIVE_INFINITY, Number.NaN, Number.NaN);
    expect(Number.isFinite(sim.player.x)).toBe(true);
    expect(Number.isFinite(sim.player.z)).toBe(true);
    expect(Number.isFinite(sim.player.yaw)).toBe(true);
    expect(Number.isFinite(sim.player.pitch)).toBe(true);

    sim.setPlayerPose(0, -60, 0.5, 0.2);
    sim.step(
      FIXED_DT,
      emptyInput({
        moveX: Number.NaN,
        moveY: Number.POSITIVE_INFINITY,
        aimDeltaYaw: Number.NaN,
        aimDeltaPitch: Number.NEGATIVE_INFINITY,
      }),
    );
    expect(Number.isFinite(sim.player.x)).toBe(true);
    expect(Number.isFinite(sim.player.z)).toBe(true);
    expect(sim.player.yaw).toBeCloseTo(0.5, 5);
    expect(sim.player.pitch).toBeCloseTo(0.2, 5);

    sim.setInVehicle(true);
    sim.setVehiclePose(Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY, Number.NaN);
    expect(Number.isFinite(sim.vehicle.x)).toBe(true);
    expect(Number.isFinite(sim.vehicle.z)).toBe(true);
    expect(Number.isFinite(sim.vehicle.yaw)).toBe(true);
    expect(Number.isFinite(sim.vehicle.speed)).toBe(true);

    sim.step(
      FIXED_DT,
      emptyInput({
        moveX: Number.NaN,
        moveY: Number.NaN,
        aimDeltaYaw: Number.POSITIVE_INFINITY,
        aimDeltaPitch: Number.NaN,
      }),
    );
    expect(Number.isFinite(sim.vehicle.x)).toBe(true);
    expect(Number.isFinite(sim.vehicle.z)).toBe(true);
    expect(Number.isFinite(sim.vehicle.speed)).toBe(true);
    expect(Number.isFinite(sim.vehicle.turretYaw)).toBe(true);
    expect(Number.isFinite(sim.vehicle.turretPitch)).toBe(true);
  });

  it("hits and ignites an enemy standing at dist === 0 with the flamethrower cone", () => {
    const sim = new ToxicCommandoSimulation("strike", 107);
    sim.startMission();
    sim.enemies = [];
    sim.setActiveWeapon("flamethrower");
    sim.setPlayerPose(0, -60, 0, 0);
    sim.spawnHordeAround(0, -60, 1, false);
    const overlapping = sim.enemies[0];
    expect(overlapping).toBeDefined();
    if (!overlapping) return;

    overlapping.x = sim.player.x;
    overlapping.z = sim.player.z;
    const hpBefore = overlapping.hp;

    sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect(overlapping.hp).toBeLessThan(hpBefore);
    expect(overlapping.burnSec).toBeGreaterThan(0);
    expect(Number.isFinite(overlapping.vx)).toBe(true);
    expect(Number.isFinite(overlapping.vz)).toBe(true);
  });

  it("animates slain zombies into corpses that persist for ~30s without blocking active horde spawns", () => {
    const sim = new ToxicCommandoSimulation("strike", 108);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];
    sim.setPlayerPose(0, -56, 0, 0);
    sim.spawnHordeAround(0, -50, 1, false);
    const target = sim.enemies[0];
    expect(target).toBeDefined();
    if (!target) return;

    target.x = 0;
    target.z = -50;
    target.hp = 10;

    // Shoot and kill zombie
    sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect(target.alive).toBe(false);
    expect(target.deathElapsedSec).toBeGreaterThanOrEqual(0);
    expect(target.deathElapsedSec).toBeLessThan(0.05);
    expect(target.ragdollSec).toBeCloseTo(CORPSE_LIFETIME_SEC, 0);
    expect(target.deathStyle).toBe("collapse");
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).activeHordeCount).toBe(
      0,
    );

    // Advance 15s: corpse stays on the ground and settled (zero velocity), and does not count as alive
    for (let i = 0; i < 150; i += 1) {
      sim.step(0.1, emptyInput());
    }
    expect(sim.enemies.includes(target)).toBe(true);
    expect(target.vx).toBe(0);
    expect(target.vz).toBe(0);
    const aliveAfter15s = sim.enemies.filter((e) => e.alive).length;
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).activeHordeCount).toBe(
      aliveAfter15s,
    );
    expect(aliveAfter15s).toBeLessThan(sim.enemies.length);

    // Advance another 16s (> 30s total): corpse expires and is cleaned up
    for (let i = 0; i < 160; i += 1) {
      sim.step(0.1, emptyInput());
    }
    expect(sim.enemies.includes(target)).toBe(false);

    // Corpse cap prunes oldest corpses when exceeding MAX_ZOMBIE_CORPSES
    sim.enemies = [];
    for (let i = 0; i < MAX_ZOMBIE_CORPSES + 5; i += 1) {
      sim.spawnHordeAround(0, -50, 1, false);
      const z = sim.enemies.find((e) => e.alive);
      if (z) {
        z.x = 0;
        z.z = -50;
        z.hp = 1;
        sim.player.ammo["assault-rifle"].mag = 30;
        sim.player.fireCooldownSec = 0;
        sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
      }
    }
    const deadCount = sim.enemies.filter((e) => !e.alive && e.kind !== "slob-boss").length;
    expect(deadCount).toBeLessThanOrEqual(MAX_ZOMBIE_CORPSES);
  });

  it("hits every zombie in an area attack while the corpse cap is full", () => {
    const sim = new ToxicCommandoSimulation("strike", 110);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];
    sim.barrels = [];
    sim.setVehiclePose(0, -56, 0, 0);
    sim.setInVehicle(true);

    const spawnAt = (x: number, z: number) => {
      sim.spawnHordeAround(x, z, 1, false);
      const zombie = sim.enemies.at(-1);
      if (!zombie) throw new Error("Expected a spawned zombie.");
      zombie.x = x;
      zombie.z = z;
      return zombie;
    };

    const corpses = Array.from({ length: MAX_ZOMBIE_CORPSES }, (_, index) => {
      const corpse = spawnAt(0, -20);
      corpse.alive = false;
      corpse.hp = 0;
      corpse.ragdollSec = CORPSE_LIFETIME_SEC - 5;
      corpse.deathElapsedSec = 5 + (MAX_ZOMBIE_CORPSES - index) * 0.01;
      return corpse;
    });
    const horde = Array.from({ length: 6 }, (_, index) => {
      const zombie = spawnAt(-3 + index * 1.2, -51);
      zombie.hp = 1;
      return zombie;
    });

    const events = sim.step(FIXED_DT, emptyInput({ empPressed: true }));

    expect(events.some((event) => event.type === "emp-blast")).toBe(true);
    expect(horde.map((zombie) => zombie.alive)).toEqual(horde.map(() => false));

    // The six oldest corpses make room for the six fresh ones.
    expect(sim.enemies).toHaveLength(MAX_ZOMBIE_CORPSES);
    expect(sim.enemies).toEqual([...corpses.slice(horde.length), ...horde]);
  });

  it("lets the player grab one clip for only the equipped gun from the Maverick tailgate ammo box every 30s", () => {
    const sim = new ToxicCommandoSimulation("strike", 109);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];

    // Park Maverick facing North (+Z) at (0, -50); rear tailgate ammo box sits at (0, -52.35)
    sim.setVehiclePose(0, -50, 0, 0);
    sim.setPlayerPose(0, -53.2, 0, 0);

    // Spend ammo on both AR and Shotgun; keep Shotgun equipped
    sim.player.ammo["assault-rifle"].mag = 10;
    sim.player.ammo["assault-rifle"].reserve = 20;
    sim.player.ammo["holo-shotgun"].mag = 4;
    sim.player.ammo["holo-shotgun"].reserve = 10;
    sim.setActiveWeapon("holo-shotgun");

    // Prompt offers grabbing a Shotgun clip (+8)
    const promptReady = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt;
    expect(promptReady?.kind).toBe("vehicle-ammo-box");
    expect(promptReady?.label).toContain("SHOTGUN");
    expect(promptReady?.label).toContain(`+${String(WEAPON_SPECS["holo-shotgun"].magSize)}`);

    // Interact grabs exactly one clip (8 rounds) for Shotgun ONLY and starts 30s cooldown
    const grabEvents = sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    expect(sim.player.inVehicle).toBe(false);
    expect(sim.player.ammo["holo-shotgun"].reserve).toBe(10 + WEAPON_SPECS["holo-shotgun"].magSize);
    expect(sim.player.ammo["holo-shotgun"].mag).toBe(4);
    // Unequipped AR is untouched!
    expect(sim.player.ammo["assault-rifle"].mag).toBe(10);
    expect(sim.player.ammo["assault-rifle"].reserve).toBe(20);
    expect(sim.vehicle.ammoBoxCooldownSec).toBeCloseTo(VEHICLE_AMMO_BOX_COOLDOWN_SEC, 1);
    expect(grabEvents.some((e) => e.type === "pickup-crate")).toBe(true);

    // While on cooldown, prompt shows remaining seconds and still allows boarding the Maverick
    const promptCooldown = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt;
    expect(promptCooldown?.kind).toBe("enter-vehicle");
    expect(promptCooldown?.label).toContain("AMMO BOX");
    expect(promptCooldown?.label).toContain("30s");

    // After 30s, ammo box is ready again; switching to AR grants +30 for AR ONLY (even topping mag when reserve is full)
    for (let i = 0; i < 305; i += 1) {
      sim.step(0.1, emptyInput());
    }
    expect(sim.vehicle.ammoBoxCooldownSec).toBe(0);

    sim.setActiveWeapon("assault-rifle");
    sim.player.ammo["assault-rifle"].mag = 12;
    sim.player.ammo["assault-rifle"].reserve = WEAPON_SPECS["assault-rifle"].maxReserve;
    sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    expect(sim.player.ammo["assault-rifle"].mag).toBe(WEAPON_SPECS["assault-rifle"].magSize);
    expect(sim.player.ammo["assault-rifle"].reserve).toBe(WEAPON_SPECS["assault-rifle"].maxReserve);
    expect(sim.vehicle.ammoBoxCooldownSec).toBeCloseTo(VEHICLE_AMMO_BOX_COOLDOWN_SEC, 1);

    // When equipped weapon is already 100% full, interacting boards the Maverick without wasting cooldown
    sim.vehicle.ammoBoxCooldownSec = 0;
    const promptFull = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt;
    expect(promptFull?.kind).toBe("enter-vehicle");
    sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    expect(sim.player.inVehicle).toBe(true);
    expect(sim.vehicle.ammoBoxCooldownSec).toBe(0);
  });

  it("prevents walking through the parked Maverick 4x4, unexploded red barrels, and active Sludge Nests", () => {
    const sim = new ToxicCommandoSimulation("strike", 110);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];

    // 1. Walk straight toward parked Maverick at (0, -50, yaw=0) from its left flank
    sim.setVehiclePose(0, -50, 0, 0);
    sim.setPlayerPose(-2.1, -50, Math.PI * 0.5, 0);
    for (let i = 0; i < 30; i += 1) {
      sim.step(FIXED_DT, emptyInput({ moveY: -1 }));
    }
    // Must stop outside Maverick half-width (1.28) + player radius (0.55) = 1.83m
    expect(sim.player.x).toBeLessThanOrEqual(-1.78);

    // 2. Walk straight toward an unexploded red barrel — must stop outside barrel radius (0.65 + 0.55 = 1.2m)
    const barrel = sim.barrels[0];
    expect(barrel).toBeDefined();
    if (barrel) {
      sim.setPlayerPose(barrel.x, barrel.z - 1.6, 0, 0);
      for (let i = 0; i < 25; i += 1) {
        sim.step(FIXED_DT, emptyInput({ moveY: -1 }));
      }
      expect(Math.hypot(sim.player.x - barrel.x, sim.player.z - barrel.z)).toBeGreaterThanOrEqual(
        1.15,
      );

      // Aim down at the barrel, shoot to explode it, then walk cleanly through its former location
      sim.player.pitch = 0.45;
      sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
      expect(barrel.exploded).toBe(true);
      sim.player.pitch = 0;
      for (let i = 0; i < 30; i += 1) {
        sim.step(FIXED_DT, emptyInput({ moveY: -1 }));
      }
      expect(sim.player.z).toBeGreaterThan(barrel.z);
    }

    // 3. Walk straight toward an active Sludge Nest — must stop outside nest radius (2.05 + 0.55 = 2.6m)
    const nest = sim.nests[0];
    expect(nest).toBeDefined();
    if (nest) {
      sim.setPlayerPose(nest.x, nest.z - 3.2, 0, 0);
      for (let i = 0; i < 30; i += 1) {
        sim.step(FIXED_DT, emptyInput({ moveY: -1 }));
      }
      expect(Math.hypot(sim.player.x - nest.x, sim.player.z - nest.z)).toBeGreaterThanOrEqual(2.5);
    }
  });

  it("swivels the roof HMG turret to aim off-axis and converges shots directly onto the 3rd-person crosshair target", () => {
    const sim = new ToxicCommandoSimulation("strike", 111);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];

    // Park Maverick facing North (yaw = 0) at (0, -30), board it, and aim 90 deg East (+X)
    sim.setVehiclePose(0, -30, 0, 0);
    sim.setInVehicle(true);
    sim.step(FIXED_DT, emptyInput({ aimDeltaYaw: Math.PI * 0.5 }));

    // Place a zombie directly along the East crosshair line at (18, -30)
    sim.spawnHordeAround(18, -30, 1, false);
    const target = sim.enemies[0];
    expect(target).toBeDefined();
    if (!target) return;
    target.x = 18;
    target.z = -30;
    const hpBefore = target.hp;

    // Fire roof HMG turret while chassis still faces North (yaw = 0)
    sim.step(FIXED_DT, emptyInput({ fireHeld: true }));

    // Turret aim yaw must have swiveled ~90 deg East to point at the zombie, NOT stuck forward!
    expect(Math.abs(sim.vehicle.turretAimYaw - Math.PI * 0.5)).toBeLessThan(0.15);
    expect(sim.vehicle.yaw).toBeCloseTo(0, 3);
    // Bullet converged onto the exact crosshair target and damaged it!
    expect(target.hp).toBeLessThan(hpBefore);
    // Tracer starts from the rotating roof turret muzzle (above y=2.1m), not the side door
    const tracer = sim.tracers[sim.tracers.length - 1];
    expect(tracer).toBeDefined();
    expect(tracer?.y0 ?? 0).toBeGreaterThan(2.0);

    // Firing downward at open ground stops cleanly on the ground at the aimed spot (not 95m flat!)
    sim.enemies = [];
    sim.tracers = [];
    sim.setVehiclePose(0, -30, 0, 0);
    sim.vehicle.turretPitch = 0.2;
    sim.vehicle.turretCooldownSec = 0;
    sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    const groundTracer = sim.tracers[sim.tracers.length - 1];
    expect(groundTracer).toBeDefined();
    const groundLen = Math.hypot(
      (groundTracer?.x1 ?? 0) - (groundTracer?.x0 ?? 0),
      (groundTracer?.z1 ?? 0) - (groundTracer?.z0 ?? 0),
    );
    expect(groundLen).toBeLessThan(20);
    expect(groundTracer?.y1 ?? 99).toBeCloseTo(0.04, 1);

    // On-foot hipfire bullets visually originate from the lower-right gun barrel, then center on ADS
    sim.setInVehicle(false);
    sim.setPlayerPose(0, -56, 0, 0);
    sim.tracers = [];
    sim.player.adsBlend = 0;
    sim.player.fireCooldownSec = 0;
    sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    const hipTracer = sim.tracers[sim.tracers.length - 1];
    expect(hipTracer?.x0 ?? 0).toBeGreaterThan(0.18);
    expect(hipTracer?.y0 ?? 99).toBeLessThan(1.62);

    sim.tracers = [];
    sim.player.adsBlend = 1;
    sim.player.fireCooldownSec = 0;
    sim.step(FIXED_DT, emptyInput({ adsHeld: true, fireHeld: true }));
    const adsTracer = sim.tracers[sim.tracers.length - 1];
    expect(Math.abs(adsTracer?.x0 ?? 99)).toBeLessThan(0.05);
  });

  it("spawns directional blood bursts by enemy kind, ground blood decals, roadkill hood gore, and screen spatter with caps and decay", () => {
    const sim = new ToxicCommandoSimulation("strike", 112);
    sim.startMission();
    sim.enemies = [];
    sim.setPlayerPose(0, -60, 0, 0);

    // 1. Bullet hit spawns crimson directional burst; headshot crit also drops a ground decal
    sim.spawnHordeAround(0, -48, 1, false);
    const roamer = sim.enemies[0];
    expect(roamer).toBeDefined();
    if (!roamer) return;
    roamer.x = 0;
    roamer.z = -48;
    roamer.hp = 200;

    // Body shot (aim downward into chest so hitY is well below headshot threshold)
    sim.setPlayerPose(0, -60, 0, 0.09);
    sim.player.adsBlend = 1;
    sim.player.fireCooldownSec = 0;
    sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
    expect(sim.bloodBursts.length).toBe(1);
    const bodyBurst = sim.bloodBursts[0];
    expect(bodyBurst?.kind).toBe("crimson");
    expect(bodyBurst?.intensity).toBeCloseTo(0.6, 2);
    expect(bodyBurst?.dirZ ?? 0).toBeGreaterThan(0.5);

    // Headshot crit on regular zombie -> intensity 1.0 + hit ground decal
    sim.bloodBursts = [];
    sim.bloodDecals = [];
    sim.setPlayerPose(0, -60, 0, 0.01);
    sim.player.adsBlend = 1;
    sim.player.fireCooldownSec = 0;
    sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
    expect(sim.bloodBursts[0]?.intensity).toBeCloseTo(1.0, 2);
    expect(sim.bloodDecals.length).toBeGreaterThanOrEqual(1);

    // Crit shot on Slob Boss crimson pustule -> heavy burst + ground decal
    sim.bloodBursts = [];
    sim.bloodDecals = [];
    sim.spawnSlobBossAt(0, 70);
    const boss = sim.enemies.find((e) => e.kind === "slob-boss");
    expect(boss).toBeDefined();
    if (boss) {
      sim.setPlayerPose(0, 60, 0, -0.16);
      sim.player.fireCooldownSec = 0;
      sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
      expect(sim.bloodBursts.some((b) => b.kind === "crimson" && b.intensity >= 1.4)).toBe(true);
      expect(sim.bloodDecals.some((d) => d.kind === "crimson" && d.radius >= 0.55)).toBe(true);
    }

    // 2. Spitter -> "toxic" blood, Nuker -> "molten" blood
    sim.startMission();
    sim.enemies = [];
    sim.setPlayerPose(0, -60, 0, 0);
    // Spawn enough specials to get both a spitter and a nuker
    sim.spawnHordeAround(0, -30, 24, true);
    const spitter = sim.enemies.find((e) => e.kind === "spitter");
    const nuker = sim.enemies.find((e) => e.kind === "nuker");
    expect(spitter).toBeDefined();
    expect(nuker).toBeDefined();

    if (spitter) {
      sim.enemies = [spitter];
      spitter.x = 0;
      spitter.z = -52;
      spitter.hp = 10;
      sim.bloodBursts = [];
      sim.bloodDecals = [];
      sim.setPlayerPose(0, -60, 0, 0);
      sim.player.fireCooldownSec = 0;
      sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
      expect(sim.bloodBursts.some((b) => b.kind === "toxic")).toBe(true);
      expect(sim.bloodDecals.some((d) => d.kind === "toxic")).toBe(true);
    }

    if (nuker) {
      sim.enemies = [nuker];
      nuker.x = 0;
      nuker.z = -52;
      nuker.hp = 10;
      sim.bloodBursts = [];
      sim.bloodDecals = [];
      sim.setPlayerPose(0, -60, 0, 0);
      sim.player.fireCooldownSec = 0;
      sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
      expect(sim.bloodBursts.some((b) => b.kind === "molten")).toBe(true);
      expect(sim.bloodDecals.some((d) => d.kind === "molten")).toBe(true);
    }

    // 3. Wonderboy bat melee splashes screen blood + increments seed, then decays cleanly to 0
    sim.enemies = [];
    sim.player.screenBloodIntensity = 0;
    sim.player.screenBloodSec = 0;
    const seedBeforeMelee = sim.player.screenBloodSeed;
    sim.setPlayerPose(0, -60, 0, 0);
    sim.spawnHordeAround(0, -58, 1, false);
    const meleeTarget = sim.enemies[0];
    if (meleeTarget) {
      meleeTarget.x = 0;
      meleeTarget.z = -58;
      meleeTarget.hp = 120;
    }
    sim.step(FIXED_DT, emptyInput({ meleePressed: true }));
    expect(sim.player.screenBloodIntensity).toBeGreaterThanOrEqual(0.5);
    expect(sim.player.screenBloodSec).toBeGreaterThan(2.0);
    expect(sim.player.screenBloodSeed).toBeGreaterThan(seedBeforeMelee);

    const hudSnap = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(hudSnap.screenBloodIntensity).toBeCloseTo(sim.player.screenBloodIntensity, 4);
    expect(hudSnap.screenBloodSeed).toBe(sim.player.screenBloodSeed);

    // Advance 2.6s -> screen blood fades completely to 0
    sim.enemies = [];
    for (let i = 0; i < 26; i += 1) {
      sim.step(0.1, emptyInput());
    }
    expect(sim.player.screenBloodSec).toBe(0);
    expect(sim.player.screenBloodIntensity).toBe(0);

    // 4. Close-range shotgun kill (< 6.5m) splashes screen blood; zombie claw hit also splashes
    sim.setPlayerPose(0, -60, 0, 0);
    sim.setActiveWeapon("holo-shotgun");
    sim.spawnHordeAround(0, -56, 1, false);
    const sgTarget = sim.enemies[0];
    if (sgTarget) {
      sgTarget.x = 0;
      sgTarget.z = -56;
      sgTarget.hp = 20;
    }
    sim.player.fireCooldownSec = 0;
    sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect(sim.player.screenBloodIntensity).toBeGreaterThan(0.25);

    sim.player.screenBloodIntensity = 0;
    sim.player.screenBloodSec = 0;
    sim.enemies = [];
    sim.spawnHordeAround(0, -59, 1, false);
    const clawEnemy = sim.enemies[0];
    if (clawEnemy) {
      clawEnemy.x = 0;
      clawEnemy.z = -59;
      clawEnemy.attackCooldownSec = 0;
    }
    sim.step(FIXED_DT, emptyInput());
    expect(sim.player.screenBloodIntensity).toBeGreaterThanOrEqual(0.35);

    // 5. Maverick roadkill boosts hoodGoreLevel, drops kill + 2 smear decals, and mud washes hoodGoreLevel
    sim.startMission();
    sim.enemies = [];
    sim.setInVehicle(true);
    sim.setVehiclePose(0, -52, 0, 14);
    sim.spawnHordeAround(0, -49.5, 1, false);
    const roadTarget = sim.enemies[0];
    if (roadTarget) {
      roadTarget.x = 0;
      roadTarget.z = -49.5;
    }
    sim.bloodDecals = [];
    stepFrames(sim, 12, emptyInput({ moveY: -1 }));
    expect(sim.stats.roadkills).toBeGreaterThanOrEqual(1);
    expect(sim.vehicle.hoodGoreLevel).toBeCloseTo(0.18, 2);
    expect(sim.bloodDecals.length).toBeGreaterThanOrEqual(3);
    expect(sim.player.screenBloodIntensity).toBeGreaterThan(0);

    // Deep mud washes hoodGoreLevel down slowly (-0.025/s)
    const goreBeforeMud = sim.vehicle.hoodGoreLevel;
    sim.setVehiclePose(-12, -20, 0, 0);
    sim.enemies = [];
    for (let i = 0; i < 20; i += 1) {
      sim.step(0.1, emptyInput());
    }
    expect(sim.vehicle.inMud).toBe(true);
    expect(sim.vehicle.hoodGoreLevel).toBeLessThan(goreBeforeMud);
    expect(sim.vehicle.hoodGoreLevel).toBeCloseTo(goreBeforeMud - 0.025 * 2, 2);

    // 6. Ring-buffer caps (48 bursts, 72 decals) & 45s decal expiration + startMission() reset
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];
    sim.setPlayerPose(0, -60, 0, 0);
    for (let i = 0; i < 85; i += 1) {
      sim.spawnHordeAround(0, -52, 1, false);
      const z = sim.enemies.find((e) => e.alive);
      if (z) {
        z.x = 0;
        z.z = -52;
        z.hp = 1;
        sim.player.ammo["assault-rifle"].mag = 30;
        sim.player.fireCooldownSec = 0;
        sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
      }
    }
    expect(sim.bloodBursts.length).toBeLessThanOrEqual(48);
    expect(sim.bloodDecals.length).toBeLessThanOrEqual(72);
    expect(sim.bloodDecals.length).toBeGreaterThan(50);

    // Advance 0.7s -> all bursts expire while ground decals remain
    sim.enemies = [];
    for (const nest of sim.nests) {
      nest.destroyed = true;
    }
    for (let i = 0; i < 7; i += 1) {
      sim.step(0.1, emptyInput());
    }
    expect(sim.bloodBursts).toHaveLength(0);
    expect(sim.bloodDecals.length).toBeGreaterThan(0);

    // Advance 46s -> ground blood decals age out after maxAgeSec (45s)
    for (let i = 0; i < 460; i += 1) {
      sim.step(0.1, emptyInput());
    }
    expect(sim.bloodDecals).toHaveLength(0);

    // startMission() clears lingering bursts, decals, screenBlood, and hoodGoreLevel
    sim.spawnHordeAround(0, -56, 1, false);
    const fresh = sim.enemies.find((e) => e.alive);
    if (fresh) {
      fresh.x = 0;
      fresh.z = -56;
      fresh.hp = 1;
    }
    sim.player.fireCooldownSec = 0;
    sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
    sim.vehicle.hoodGoreLevel = 0.72;
    expect(sim.bloodDecals.length).toBeGreaterThan(0);

    sim.startMission();
    expect(sim.bloodBursts).toHaveLength(0);
    expect(sim.bloodDecals).toHaveLength(0);
    expect(sim.player.screenBloodIntensity).toBe(0);
    expect(sim.player.screenBloodSec).toBe(0);
    expect(sim.player.screenBloodSeed).toBe(0);
    expect(sim.vehicle.hoodGoreLevel).toBe(0);
  });
});
