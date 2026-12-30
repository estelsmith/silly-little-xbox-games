import { describe, expect, it } from "vitest";
import { CHOPPER_BODY } from "./chopperApproach.ts";
import {
  ACID_PUDDLE_DURATION_SEC,
  BOSS_BODY_RADIUS_M,
  BOSS_DEATH_ANIM_SEC,
  BOT_MAX_HP,
  BOT_REVIVE_TIME_SEC,
  BOT_TELEPORT_DIST,
  CORPSE_LIFETIME_SEC,
  CRATE_RESPAWN_SEC,
  EXTRACTION_DURATION_SEC,
  FIXED_DT,
  FLOODLIGHT_CRIT_AMP_MULT,
  FLOODLIGHT_DAMAGE_MULT,
  FLOODLIGHT_RADIUS,
  FORTIFICATION_MAX_HP,
  GOON_BODY_ARMOR_MULT,
  GOON_CROWN_CRIT_MULT,
  GOON_MAX_HP,
  HUB_BARREL_RESPAWN_SEC,
  MAX_ACID_PUDDLES,
  MAX_ACTIVE_GOONS,
  MAX_ACTIVE_ZOMBIES,
  MAX_ZOMBIE_CORPSES,
  MEDKIT_HEAL_AMOUNT,
  MEDKIT_MAX_CARRY,
  MEDKIT_STARTING_COUNT,
  MELEE_COOLDOWN_EXHAUSTED_SEC,
  MELEE_COOLDOWN_FRESH_SEC,
  MELEE_MAX_STAMINA,
  MELEE_STAMINA_REGEN_DELAY_SEC,
  OPERATION_SPECS,
  PING_TTL_SEC,
  PLAYER_DOWNED_BLEEDOUT_SEC,
  PLAYER_EYE_HEIGHT,
  PLAYER_MAX_HEARTS,
  PLAYER_OVERHEAL_CAP,
  PLAYER_OVERHEAL_DECAY_PER_SEC,
  PLAYER_REVIVE_HOLD_SEC,
  RANGE_TARGET_POPUP_SEC,
  SHOTGUN_RELOAD_ENTER_SEC,
  SHOTGUN_RELOAD_PUMP_SEC,
  SHOTGUN_RELOAD_SHELL_SEC,
  SLUDGE_SEED_BONUS_SCORE,
  VEHICLE_AMMO_BOX_COOLDOWN_SEC,
  VEHICLE_HORN_COOLDOWN_SEC,
  WEAPON_SPECS,
  WINCH_GATE_PULL_SEC,
  GRENADE_RELEASE_SEC,
  THUNDER_FLAME_RANGE_M,
} from "./constants.ts";
import { SludgeSquadSimulation } from "./simulation.ts";
import { DEFAULT_PROGRESS } from "./storage.ts";
import type {
  CommandoClassId,
  EnemyKind,
  EnemySimState,
  OperationId,
  SimEvent,
  SimInputFrame,
} from "./types.ts";
import { churchHighwayCenterX, getWorldPines, getWorldRocks } from "./scenery.ts";
import {
  createNavField,
  raycastRocks,
  sampleNavDistance,
  updateNavField,
  computeVehicleCabCameraPose,
  computeVehicleChaseCameraPose,
  resolveCircleWorldCollisions,
  sampleMudFactor,
  sampleTerrainHeight,
  VEHICLE_MUD_SINK_M,
  computeVehicleGunPivot,
} from "./worldData.ts";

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
    interactOrReloadHeld: false,
    cycleWeaponPressed: false,
    selectWeapon: null,
    grenadePressed: false,
    skillPressed: false,
    empPressed: false,
    ...overrides,
  };
}

function stepFrames(
  sim: SludgeSquadSimulation,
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

/** Presses the throw button and steps until the wind-up ends and the throwable is in the air. */
function throwAndRelease(sim: SludgeSquadSimulation) {
  return [
    ...sim.step(FIXED_DT, emptyInput({ grenadePressed: true })),
    ...stepFrames(sim, Math.ceil(GRENADE_RELEASE_SEC / FIXED_DT)),
  ];
}

function holdInteract(sim: SludgeSquadSimulation, durationSec: number, releaseAfter = true) {
  const frames = Math.ceil(durationSec / FIXED_DT) + 1;
  const allEvents = [];
  for (let i = 0; i < frames; i += 1) {
    allEvents.push(
      ...sim.step(
        FIXED_DT,
        emptyInput({
          interactOrReloadPressed: i === 0,
          interactOrReloadHeld: true,
        }),
      ),
    );
  }
  if (releaseAfter) {
    allEvents.push(...sim.step(FIXED_DT, emptyInput({ interactOrReloadHeld: false })));
  }
  return allEvents;
}

describe("SludgeSquadSimulation", () => {
  it("initializes in playable hub mode, switches classes, and increments worldRevision on start", () => {
    const sim = new SludgeSquadSimulation("strike", 42);
    expect(sim.mode).toBe("hub");
    expect(sim.hubModal).toBe("none");
    expect(sim.operationId).toBe("sludge-valley");
    expect(sim.rangeTargets).toHaveLength(6);
    expect(sim.enemies).toHaveLength(0);
    expect(sim.player.x).toBeCloseTo(sim.world.hubSpawn.x, 4);
    expect(sim.player.z).toBeCloseTo(sim.world.hubSpawn.z, 4);
    expect(sim.player.y).toBeCloseTo(
      sampleTerrainHeight(sim.world.hubSpawn.x, sim.world.hubSpawn.z),
      4,
    );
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
    const sim = new SludgeSquadSimulation("strike", 7);
    sim.startMission();
    sim.enemies = [];

    const startZ = sim.player.z;
    stepFrames(sim, 30, emptyInput({ moveY: -1, sprintHeld: true, aimDeltaYaw: 0.002 }));
    expect(sim.player.z).toBeGreaterThan(startZ + 3);
    expect(sim.player.sprinting).toBe(true);

    // Jump rises above terrain and lands back cleanly onto sampleTerrainHeight(x, z)
    const groundBeforeJump = sampleTerrainHeight(sim.player.x, sim.player.z);
    sim.step(FIXED_DT, emptyInput({ jumpPressed: true }));
    expect(sim.player.y).toBeGreaterThan(groundBeforeJump);
    stepFrames(sim, 60, emptyInput());
    expect(sim.player.y).toBeCloseTo(sampleTerrainHeight(sim.player.x, sim.player.z), 4);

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
    const sim = new SludgeSquadSimulation("defender", 11);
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

    // Shotgun burst (blocked during initial holster window, fires cleanly once drawn)
    sim.step(FIXED_DT, emptyInput({ selectWeapon: "holo-shotgun" }));
    expect(sim.player.weaponSwapFrom).toBe("assault-rifle");
    expect(sim.player.weaponSwapDurationSec).toBeCloseTo(0.46, 3);
    expect(sim.player.weaponSwapTimerSec).toBeGreaterThan(0);
    const earlySgEvents = sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect(earlySgEvents.some((e) => e.type === "weapon-fire")).toBe(false);
    stepFrames(sim, 16, emptyInput());
    const sgEvents = sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect(sgEvents.some((e) => e.type === "weapon-fire" && e.weapon === "holo-shotgun")).toBe(
      true,
    );

    // Flamethrower ignites close zombie (heavier 0.52s swap completes cleanly)
    sim.step(FIXED_DT, emptyInput({ selectWeapon: "flamethrower" }));
    expect(sim.player.weaponSwapDurationSec).toBeCloseTo(0.52, 3);
    stepFrames(sim, 20, emptyInput());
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
    throwAndRelease(sim);
    expect(sim.player.grenades).toBe(grenadesBefore - 1);
    const boomEvents = stepFrames(sim, 160, emptyInput());
    expect(boomEvents.some((e) => e.type === "explosion" && e.kind === "grenade")).toBe(true);
  });

  it("executes all 4 Class Tactical Skills (Fireball, Operator Drone, Medic Heal, Shock Barricade)", () => {
    // 1. Strike (Walter) — Kinetic Fireball
    const strike = new SludgeSquadSimulation("strike", 1);
    strike.startMission();
    strike.enemies = [];
    const strikeEvents = strike.step(FIXED_DT, emptyInput({ skillPressed: true }));
    expect(strikeEvents.some((e) => e.type === "skill-used" && e.classId === "strike")).toBe(true);
    expect(strike.projectiles.some((p) => p.kind === "fireball")).toBe(true);
    const fbEvents = stepFrames(strike, 180, emptyInput());
    expect(fbEvents.some((e) => e.type === "explosion" && e.kind === "fireball")).toBe(true);

    // 2. Operator (Ruby) — Combat/Repair Drone zaps enemies & repairs Maverick
    const op = new SludgeSquadSimulation("operator", 2);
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
    const med = new SludgeSquadSimulation("medic", 3);
    med.startMission();
    med.enemies = [];
    med.player.hp = 40;
    med.player.sludgeContamination = 70;
    med.spawnHordeAround(med.player.x, med.player.z + 3, 1, false);
    med.step(FIXED_DT, emptyInput({ skillPressed: true }));
    expect(med.player.hp).toBe(95);
    expect(med.player.sludgeContamination).toBe(0);

    // 4. Defender (Cato) — Shock Barricade slows and zaps nearby enemies
    const def = new SludgeSquadSimulation("defender", 4);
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
    const sim = new SludgeSquadSimulation("strike", 5);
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

    // Anti-softlock: the Blast Gate can also be breached without the winch, by its barrels plus fire
    sim.setPlayerPose(-4.5, 4, 0, 0.12);
    stepFrames(sim, 30, emptyInput({ fireHeld: true, adsHeld: true }));
    expect(sim.blastGateOpen).toBe(false);
    for (let i = 0; i < 60 * 25 && !sim.blastGateOpen; i += 1) {
      sim.enemies = [];
      sim.setPlayerPose(-2.5, 4, 0, 0);
      sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
    }
    expect(sim.blastGateOpen).toBe(true);
  });

  it("simulates Maverick enter/exit, mud bogging, winch mud pull, winch Blast Gate breach, bullbar roadkills, turret, EMP, and auto-recovery", () => {
    const sim = new SludgeSquadSimulation("operator", 19);
    sim.startMission();
    sim.enemies = [];

    // Walk up to Maverick's left side door facing the door and hold X/R to enter
    const vCos = Math.cos(sim.vehicle.yaw);
    const vSin = Math.sin(sim.vehicle.yaw);
    sim.setPlayerPose(
      sim.vehicle.x - vCos * 2.2,
      sim.vehicle.z + vSin * 2.2,
      sim.vehicle.yaw + Math.PI * 0.5,
    );
    const enterEvents = holdInteract(sim, 0.55);
    expect(sim.player.inVehicle).toBe(true);
    expect(enterEvents.some((e) => e.type === "vehicle-toggle" && e.entered)).toBe(true);

    // Deep mud slows Maverick to ~half speed (<= 4.0 m/s), then methodical Winch pulls it steadily even at 0 fuel!
    sim.setVehiclePose(-12, -20, 0, 0);
    sim.vehicle.fuel = 100;
    stepFrames(sim, 90, emptyInput({ moveY: -1 }));
    expect(sim.vehicle.inMud).toBe(true);
    expect(sim.vehicle.speed).toBeLessThanOrEqual(4.0);

    sim.setVehiclePose(-12, -20, 0, 0);
    sim.vehicle.fuel = 0;
    stepFrames(sim, 20, emptyInput({ moveY: -1 }));
    expect(sim.vehicle.inMud).toBe(true);
    const boggedZ = sim.vehicle.z;

    const winchEvents = stepFrames(sim, 60, emptyInput({ winchHeld: true }));
    expect(winchEvents.some((e) => e.type === "winch-tick")).toBe(true);
    expect(sim.vehicle.z).toBeGreaterThan(boggedZ + 4);
    expect(sim.vehicle.z).toBeLessThan(boggedZ + 8);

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

    // Exit Maverick via hold-to-interact
    const exitEvents = holdInteract(sim, 0.4);
    expect(sim.player.inVehicle).toBe(false);
    expect(exitEvents.some((e) => e.type === "vehicle-toggle" && !e.entered)).toBe(true);

    // Vehicle auto-recovery after being disabled (0 armor)
    sim.setInVehicle(true);
    sim.setVehiclePose(0, -48, 0, 10);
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
    const sim = new SludgeSquadSimulation("strike", 29);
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
    // The landed chopper stays in view for a moment before boarding ends the mission
    stepFrames(sim, 90, emptyInput());
    expect(sim.extractionReadyToBoard).toBe(true);
    expect(sim.mode).toBe("playing");
    const endEvents = stepFrames(sim, 90, emptyInput());
    expect(sim.mode).toBe("victory");
    expect(endEvents.some((e) => e.type === "mission-end" && e.victory)).toBe(true);

    const hud = sim.getHudSnapshot(false, "xbox", DEFAULT_PROGRESS, 0);
    expect(hud.mode).toBe("victory");
    expect(hud.nestsDestroyed).toBe(3);
    expect(hud.score).toBeGreaterThan(0);
  });

  it("handles Defeat, Solid Supply Crate hold-to-collect & respawn, enemy caps, and debug helpers", () => {
    const sim = new SludgeSquadSimulation("strike", 33);
    sim.startMission();
    sim.enemies = [];

    // Supply crate has solid collider, zero proximity auto-collect, hold-to-collect, & 35s respawn
    const crate1 = sim.crates[0];
    expect(crate1?.available).toBe(true);
    sim.player.hp = 30;
    sim.player.grenades = 0;
    sim.player.ammo["assault-rifle"].reserve = 0;
    if (crate1) {
      // Walking straight into crate1 from south is blocked by solid crate collider (halfD = 0.54 + playerR = 0.55 = 1.09m)
      sim.setPlayerPose(crate1.x, crate1.z - 1.6, 0);
      stepFrames(sim, 25, emptyInput({ moveY: -1 }));
      expect(sim.player.z).toBeLessThanOrEqual(crate1.z - 1.05);
      // Standing adjacent does NOT auto-collect
      expect(crate1.available).toBe(true);
      expect(sim.player.hp).toBe(30);

      // Releasing hold early cancels cleanly without looting
      stepFrames(sim, 20, emptyInput({ interactOrReloadHeld: true }));
      const midHud = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
      expect(midHud.prompt?.kind).toBe("supply-crate");
      expect(midHud.interactHoldDurationSec).toBeCloseTo(0.8, 2);
      expect(midHud.interactHoldProgress ?? 0).toBeGreaterThan(0.3);
      expect(midHud.interactHoldProgress ?? 0).toBeLessThan(0.9);
      sim.step(FIXED_DT, emptyInput({ interactOrReloadHeld: false }));
      expect(
        sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).interactHoldProgress,
      ).toBe(0);
      expect(crate1.available).toBe(true);

      // Completing full 0.80s hold collects crate!
      const crateEvents = holdInteract(sim, 0.8);
      expect(crateEvents.some((e) => e.type === "pickup-crate")).toBe(true);
      expect(crate1.available).toBe(false);
      expect(sim.player.hp).toBe(70);
      expect(sim.player.grenades).toBe(2);
      expect(sim.player.ammo["assault-rifle"].reserve).toBe(180);
    }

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

    // Reset to hub and triggerVictory path
    sim.startMission();
    sim.triggerExtractionPhase();
    expect(sim.stage).toBe("extraction");
    sim.triggerVictory();
    expect(sim.mode).toBe("victory");
    sim.returnToTitle();
    expect(sim.mode).toBe("hub");
    sim.resetToTitle();
    expect(sim.mode).toBe("hub");
  });

  it("handles Spitter acid projectiles, Nuker explosions, manual Maverick hood repair, and combat defeat", () => {
    const sim = new SludgeSquadSimulation("strike", 77);
    sim.startMission();
    sim.enemies = [];

    // Disabled Maverick manual hood repair (facing the truck flank/hood, hold R/X 1.80s)
    sim.vehicle.disabledSec = 5;
    sim.vehicle.armor = 0;
    sim.setPlayerPose(sim.vehicle.x - 2, sim.vehicle.z, Math.PI * 0.5);
    const repairHud = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(repairHud.prompt?.kind).toBe("repair-vehicle");
    holdInteract(sim, 1.8);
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

    // Low HP combat defeat with 0 hearts remaining (after all 4 revivable downs are spent)
    sim.player.hearts = 0;
    sim.player.hp = 1;
    stepFrames(sim, 120, emptyInput());
    expect(sim.mode).toBe("defeat");
  });

  it("aligns Maverick roof HMG turret to hit ground zombies at default pitch, tracks steering, and safely exits near walls", () => {
    const sim = new SludgeSquadSimulation("operator", 101);
    sim.startMission();
    sim.enemies = [];

    // Boarding aligns turret forward with Maverick chassis yaw even if player approached facing sideways
    sim.setVehiclePose(0, -40, 0.45, 0);
    sim.setPlayerPose(-2.5, -40, -1.2, 0.25);
    sim.setInVehicle(true);
    expect(sim.vehicle.turretYaw).toBeCloseTo(0.45, 4);
    expect(sim.vehicle.turretPitch).toBe(0);

    // At default turretPitch = 0 on level valley road, roof HMG must hit a regular Roamer zombie 12m straight ahead
    sim.setVehiclePose(0, -24, 0, 0);
    sim.spawnHordeAround(0, -12, 1, false);
    const roamer = sim.enemies[0];
    expect(roamer).toBeDefined();
    if (roamer) {
      roamer.x = 0;
      roamer.z = -12;
      roamer.y = sampleTerrainHeight(0, -12);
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
    const sim = new SludgeSquadSimulation("strike", 102);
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
    const sim = new SludgeSquadSimulation("strike", 103);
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

    // 4. Frag grenade arcs cleanly OVER 1.3m waist-high cover barrier (extract-barrier-w at z in [72, 73.5])
    sim.openBlastGate();
    sim.setPlayerPose(-15, 69.5, 0, -0.35);
    throwAndRelease(sim);
    // Step 15 frames (~0.25s, grenade passes over z = 72..73.5 well above y = 1.3m) — must NOT explode mid-air on barrier
    const earlyEvents = stepFrames(sim, 15, emptyInput());
    expect(earlyEvents.some((e) => e.type === "explosion" && e.kind === "grenade")).toBe(false);
    expect(sim.projectiles.some((p) => p.kind === "grenade" && p.z > 73.5)).toBe(true);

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
    const sim = new SludgeSquadSimulation("defender", 104);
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
    sim.squadmates = [];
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
    const sim = new SludgeSquadSimulation("strike", 105);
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
    const sim = new SludgeSquadSimulation("strike", 106);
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
    const sim = new SludgeSquadSimulation("strike", 107);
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
    const sim = new SludgeSquadSimulation("strike", 108);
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
    const sim = new SludgeSquadSimulation("strike", 110);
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
    const sim = new SludgeSquadSimulation("strike", 109);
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

    // Hold-interact grabs exactly one clip (8 rounds) for Shotgun ONLY and starts 30s cooldown
    const grabEvents = holdInteract(sim, 0.65);
    expect(sim.player.inVehicle).toBe(false);
    expect(sim.player.ammo["holo-shotgun"].reserve).toBe(10 + WEAPON_SPECS["holo-shotgun"].magSize);
    expect(sim.player.ammo["holo-shotgun"].mag).toBe(4);
    // Unequipped AR is untouched!
    expect(sim.player.ammo["assault-rifle"].mag).toBe(10);
    expect(sim.player.ammo["assault-rifle"].reserve).toBe(20);
    expect(sim.vehicle.ammoBoxCooldownSec).toBeCloseTo(VEHICLE_AMMO_BOX_COOLDOWN_SEC, 1);
    expect(grabEvents.some((e) => e.type === "pickup-crate")).toBe(true);

    // While on cooldown behind the rear tailgate, prompt is null and pressing interact reloads instead of boarding
    const promptCooldown = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt;
    expect(promptCooldown).toBeNull();
    sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    expect(sim.player.inVehicle).toBe(false);
    expect(sim.player.shotgunReloadPhase).toBe("enter");

    // After 30s, ammo box is ready again; switching to AR grants +30 for AR ONLY (even topping mag when reserve is full)
    for (let i = 0; i < 305; i += 1) {
      sim.step(0.1, emptyInput());
    }
    expect(sim.vehicle.ammoBoxCooldownSec).toBe(0);

    sim.setActiveWeapon("assault-rifle");
    sim.player.ammo["assault-rifle"].mag = 12;
    sim.player.ammo["assault-rifle"].reserve = WEAPON_SPECS["assault-rifle"].maxReserve;
    holdInteract(sim, 0.65);
    expect(sim.player.ammo["assault-rifle"].mag).toBe(WEAPON_SPECS["assault-rifle"].magSize);
    expect(sim.player.ammo["assault-rifle"].reserve).toBe(WEAPON_SPECS["assault-rifle"].maxReserve);
    expect(sim.vehicle.ammoBoxCooldownSec).toBeCloseTo(VEHICLE_AMMO_BOX_COOLDOWN_SEC, 1);

    // When equipped weapon is already 100% full behind rear tailgate, prompt is null and interacting NEVER boards or wastes cooldown
    sim.vehicle.ammoBoxCooldownSec = 0;
    const promptFull = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt;
    expect(promptFull).toBeNull();
    sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    expect(sim.player.inVehicle).toBe(false);
    expect(sim.vehicle.ammoBoxCooldownSec).toBe(0);
  });

  it("prevents walking through the parked Maverick 4x4, unexploded red barrels, and active Sludge Nests", () => {
    const sim = new SludgeSquadSimulation("strike", 110);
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
    const sim = new SludgeSquadSimulation("strike", 111);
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
    expect(groundTracer?.y1 ?? 99).toBeCloseTo(
      sampleTerrainHeight(groundTracer?.x1 ?? 0, groundTracer?.z1 ?? 0) + 0.04,
      1,
    );

    // On-foot hipfire bullets visually originate from the lower-right gun barrel, then center on ADS
    sim.setInVehicle(false);
    sim.setPlayerPose(0, -56, 0, 0);
    sim.tracers = [];
    sim.player.adsBlend = 0;
    sim.player.fireCooldownSec = 0;
    sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    const hipTracer = sim.tracers[sim.tracers.length - 1];
    const hipEyeY = sim.player.y + PLAYER_EYE_HEIGHT;
    expect(hipTracer?.x0 ?? 0).toBeGreaterThan(0.18);
    expect(hipTracer?.y0 ?? 99).toBeLessThan(hipEyeY - 0.06);

    sim.tracers = [];
    sim.player.adsBlend = 1;
    sim.player.fireCooldownSec = 0;
    sim.step(FIXED_DT, emptyInput({ adsHeld: true, fireHeld: true }));
    const adsTracer = sim.tracers[sim.tracers.length - 1];
    expect(Math.abs(adsTracer?.x0 ?? 99)).toBeLessThan(0.05);
  });

  it("spawns directional blood bursts by enemy kind, ground blood decals, roadkill hood gore, and screen spatter with caps and decay", () => {
    const sim = new SludgeSquadSimulation("strike", 112);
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

  it("smoothly levels unmanned Maverick pitchTilt, rollTilt, steerAngle, and speed to exact 0 after exiting mid-turn/accel", () => {
    const sim = new SludgeSquadSimulation("strike", 113);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];
    sim.setVehiclePose(0, -56, 0, 0);
    sim.setInVehicle(true);

    // Accelerate and steer hard so chassis tilts and wheels turn
    stepFrames(sim, 30, emptyInput({ moveY: -1, moveX: 1 }));
    expect(Math.abs(sim.vehicle.pitchTilt)).toBeGreaterThan(0.05);
    expect(Math.abs(sim.vehicle.rollTilt)).toBeGreaterThan(0.05);
    expect(Math.abs(sim.vehicle.steerAngle)).toBeGreaterThan(0.2);
    expect(sim.vehicle.speed).toBeGreaterThan(5);

    // Exit Maverick mid-maneuver via hold-to-interact
    holdInteract(sim, 0.4);
    expect(sim.player.inVehicle).toBe(false);

    // Step ~1.5s on foot -> pitchTilt, rollTilt, steerAngle, and speed settle cleanly to exact 0
    stepFrames(sim, 95, emptyInput());
    expect(sim.vehicle.pitchTilt).toBe(0);
    expect(sim.vehicle.rollTilt).toBe(0);
    expect(sim.vehicle.steerAngle).toBe(0);
    expect(sim.vehicle.speed).toBe(0);

    // Safety stop: unmanned coasting truck stops before running over a player standing directly ahead
    sim.setVehiclePose(0, -56, 0, 10);
    sim.setPlayerPose(0, -52.8, Math.PI, 0);
    const vehZBefore = sim.vehicle.z;
    sim.step(FIXED_DT, emptyInput());
    expect(sim.vehicle.speed).toBe(0);
    expect(sim.vehicle.z).toBe(vehZBefore);
  });

  it("loads Trench Holo Shotgun one shell at a time with proportional duration and supports fire-to-interrupt", () => {
    const sim = new SludgeSquadSimulation("strike", 114);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];
    sim.setPlayerPose(0, -60, 0, 0);
    sim.setActiveWeapon("holo-shotgun");

    // 1. Missing 1 shell (mag = 7): loads 1 shell, emits 1 reload-shell, finishes in ~1.02s
    sim.player.ammo["holo-shotgun"].mag = 7;
    sim.player.ammo["holo-shotgun"].reserve = 20;
    const expectedOneShellSec =
      SHOTGUN_RELOAD_ENTER_SEC + SHOTGUN_RELOAD_SHELL_SEC + SHOTGUN_RELOAD_PUMP_SEC;

    const start1 = sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    expect(start1.some((e) => e.type === "reload-start")).toBe(true);
    expect(sim.player.shotgunReloadPhase).toBe("enter");
    expect(sim.player.shotgunShellsTarget).toBe(1);
    expect(sim.player.reloadDurationSec).toBeCloseTo(expectedOneShellSec, 3);

    let shellEvents1 = 0;
    let elapsed1 = 0;
    while (sim.player.shotgunReloadPhase !== "none" && elapsed1 < 3) {
      const evs = sim.step(FIXED_DT, emptyInput());
      shellEvents1 += evs.filter((e) => e.type === "reload-shell").length;
      elapsed1 += FIXED_DT;
    }
    expect(shellEvents1).toBe(1);
    expect(sim.player.ammo["holo-shotgun"].mag).toBe(8);
    expect(sim.player.ammo["holo-shotgun"].reserve).toBe(19);
    expect(sim.player.reloadingSec).toBe(0);
    expect(elapsed1).toBeCloseTo(expectedOneShellSec, 1);

    // 2. Missing 4 shells (mag = 4): increments 4 -> 5 -> 6 -> 7 -> 8 with 4 reload-shell events & ~2.28s duration
    sim.player.ammo["holo-shotgun"].mag = 4;
    sim.player.ammo["holo-shotgun"].reserve = 20;
    const expectedFourShellSec =
      SHOTGUN_RELOAD_ENTER_SEC + 4 * SHOTGUN_RELOAD_SHELL_SEC + SHOTGUN_RELOAD_PUMP_SEC;

    sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    expect(sim.player.shotgunShellsTarget).toBe(4);
    expect(sim.player.reloadDurationSec).toBeCloseTo(expectedFourShellSec, 3);

    const observedMags: number[] = [sim.player.ammo["holo-shotgun"].mag];
    let shellEvents4 = 0;
    let elapsed4 = 0;
    let prevRatio = 0;
    while (sim.player.shotgunReloadPhase !== "none" && elapsed4 < 4) {
      const evs = sim.step(FIXED_DT, emptyInput());
      shellEvents4 += evs.filter((e) => e.type === "reload-shell").length;
      const magNow = sim.player.ammo["holo-shotgun"].mag;
      if (magNow !== observedMags[observedMags.length - 1]) {
        observedMags.push(magNow);
      }
      const snap = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
      if (sim.player.reloadingSec > 0) {
        expect(snap.reloadingRatio).toBeGreaterThanOrEqual(prevRatio - 1e-6);
        prevRatio = snap.reloadingRatio;
      }
      elapsed4 += FIXED_DT;
    }
    expect(observedMags).toEqual([4, 5, 6, 7, 8]);
    expect(shellEvents4).toBe(4);
    expect(sim.player.ammo["holo-shotgun"].reserve).toBe(16);
    expect(elapsed4).toBeCloseTo(expectedFourShellSec, 1);

    // 3. Fire-to-interrupt at partial mag (mag = 2 -> loads 1 shell to 3 -> fireHeld interrupts & fires immediately)
    sim.player.ammo["holo-shotgun"].mag = 2;
    sim.player.ammo["holo-shotgun"].reserve = 20;
    sim.player.fireCooldownSec = 0;
    sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    while (sim.player.ammo["holo-shotgun"].mag < 3) {
      sim.step(FIXED_DT, emptyInput());
    }
    expect(sim.player.ammo["holo-shotgun"].mag).toBe(3);
    expect(sim.player.shotgunReloadPhase).toBe("shell");

    const interruptEvents = sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect(sim.player.shotgunReloadPhase).toBe("none");
    expect(sim.player.reloadingSec).toBe(0);
    expect(sim.player.ammo["holo-shotgun"].mag).toBe(2);
    expect(
      interruptEvents.some((e) => e.type === "weapon-fire" && e.weapon === "holo-shotgun"),
    ).toBe(true);

    // Stepping further must NOT load remaining shells
    stepFrames(sim, 90, emptyInput());
    expect(sim.player.ammo["holo-shotgun"].mag).toBe(2);
    expect(sim.player.shotgunReloadPhase).toBe("none");

    // 4. Empty shotgun (mag = 0): holding fire during enter/shell #1 waits until shell #1 clicks in, then fires
    sim.player.ammo["holo-shotgun"].mag = 0;
    sim.player.ammo["holo-shotgun"].reserve = 10;
    sim.player.fireCooldownSec = 0;
    sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    expect(sim.player.shotgunReloadPhase).toBe("enter");

    let firedFrame = -1;
    let shellLoadedFrame = -1;
    for (let f = 0; f < 60; f += 1) {
      const evs = sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
      if (evs.some((e) => e.type === "reload-shell") && shellLoadedFrame < 0) {
        shellLoadedFrame = f;
      }
      if (evs.some((e) => e.type === "weapon-fire" && e.weapon === "holo-shotgun")) {
        firedFrame = f;
        break;
      }
    }
    expect(shellLoadedFrame).toBeGreaterThan(0);
    expect(firedFrame).toBe(shellLoadedFrame);

    // 5. Public triggerDebugReload() resets ADS/melee and begins a 5-shell shotgun reload
    sim.player.adsBlend = 1;
    sim.player.meleeSwingSec = 0.2;
    sim.player.ammo["holo-shotgun"].mag = 8;
    sim.player.ammo["holo-shotgun"].reserve = 2;
    sim.triggerDebugReload();
    expect(sim.player.adsBlend).toBe(0);
    expect(sim.player.meleeSwingSec).toBe(0);
    expect(sim.player.ammo["holo-shotgun"].mag).toBe(3);
    expect(sim.player.shotgunReloadPhase).toBe("enter");
    expect(sim.player.shotgunShellsTarget).toBe(5);
  });

  it("restricts Maverick boarding to left/right side doors facing the door, isolates rear tailgate ammo, and scopes hood repair", () => {
    const sim = new SludgeSquadSimulation("strike", 115);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];

    // Park Maverick facing North (+Z) at (0, -50, yaw = 0)
    sim.setVehiclePose(0, -50, 0, 0);
    sim.player.ammo["assault-rifle"].mag = 20;

    // 1. Left side door facing door (East, yaw = +pi/2) -> enter-vehicle & boards on hold
    sim.setPlayerPose(-2.2, -50, Math.PI * 0.5, 0);
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt?.kind).toBe(
      "enter-vehicle",
    );
    holdInteract(sim, 0.55);
    expect(sim.player.inVehicle).toBe(true);
    sim.setInVehicle(false);

    // 2. Right side door facing door (West, yaw = -pi/2) -> enter-vehicle & boards on hold
    sim.setPlayerPose(2.2, -50, -Math.PI * 0.5, 0);
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt?.kind).toBe(
      "enter-vehicle",
    );
    holdInteract(sim, 0.55);
    expect(sim.player.inVehicle).toBe(true);
    sim.setInVehicle(false);

    // 3. Beside left door facing AWAY (West, yaw = -pi/2) -> prompt null, interact reloads instead of boarding
    sim.player.ammo["assault-rifle"].mag = 20;
    sim.setPlayerPose(-2.2, -50, -Math.PI * 0.5, 0);
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt).toBeNull();
    sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    expect(sim.player.inVehicle).toBe(false);
    expect(sim.player.reloadingSec).toBeGreaterThan(0);

    // 4. Beside left door facing PARALLEL (North, yaw = 0) -> prompt null, interact reloads instead of boarding
    sim.setActiveWeapon("assault-rifle");
    sim.player.ammo["assault-rifle"].mag = 20;
    sim.setPlayerPose(-2.2, -50, 0, 0);
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt).toBeNull();
    sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    expect(sim.player.inVehicle).toBe(false);
    expect(sim.player.reloadingSec).toBeGreaterThan(0);

    // 5. Behind rear tailgate ammo box: ready -> vehicle-ammo-box; cooldown -> null & reloads (NEVER boards)
    sim.setActiveWeapon("assault-rifle");
    sim.player.ammo["assault-rifle"].mag = 20;
    sim.player.ammo["assault-rifle"].reserve = 60;
    sim.vehicle.ammoBoxCooldownSec = 0;
    sim.setPlayerPose(0, -53.2, 0, 0);
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt?.kind).toBe(
      "vehicle-ammo-box",
    );
    holdInteract(sim, 0.65);
    expect(sim.player.inVehicle).toBe(false);
    expect(sim.player.ammo["assault-rifle"].reserve).toBe(90);
    expect(sim.vehicle.ammoBoxCooldownSec).toBeGreaterThan(0);

    // Now on cooldown behind tailgate -> prompt is null & interact reloads (never boards)
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt).toBeNull();
    sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    expect(sim.player.inVehicle).toBe(false);
    expect(sim.player.reloadingSec).toBeGreaterThan(0);

    // 6. Standing in front of hood facing South (yaw = pi): active -> cannot board; disabled -> repairs on hold!
    sim.setActiveWeapon("assault-rifle");
    sim.player.ammo["assault-rifle"].mag = 30;
    sim.setPlayerPose(0, -46.8, Math.PI, 0);
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt).toBeNull();
    sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    expect(sim.player.inVehicle).toBe(false);

    sim.vehicle.disabledSec = 5;
    sim.vehicle.armor = 0;
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt?.kind).toBe(
      "repair-vehicle",
    );
    // Behind rear tailgate while disabled -> cannot repair
    sim.setPlayerPose(0, -53.2, 0, 0);
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt).toBeNull();
    // Back at hood facing truck -> repairs cleanly on hold
    sim.setPlayerPose(0, -46.8, Math.PI, 0);
    holdInteract(sim, 1.8);
    expect(sim.vehicle.disabledSec).toBe(0);
    expect(sim.vehicle.armor).toBeGreaterThan(0);
  });

  it("maintains sprint while walking forward-diagonally and clears sprint on pure strafe, backward walk, or ADS", () => {
    const sim = new SludgeSquadSimulation("strike", 116);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];
    sim.setPlayerPose(0, -60, 0, 0);

    // Diagonal forward sprint persists (moveY = -0.18 -> forwardInput = 0.18 > 0.1)
    sim.step(FIXED_DT, emptyInput({ moveY: -0.18, moveX: 0.9, sprintHeld: true }));
    expect(sim.player.sprinting).toBe(true);

    // Pure strafe or backward cancels sprint
    sim.step(FIXED_DT, emptyInput({ moveY: 0, moveX: 1, sprintHeld: true }));
    expect(sim.player.sprinting).toBe(false);
    sim.step(FIXED_DT, emptyInput({ moveY: 0.6, moveX: 0, sprintHeld: true }));
    expect(sim.player.sprinting).toBe(false);

    // ADS cancels sprint even while moving forward
    sim.step(FIXED_DT, emptyInput({ moveY: -1, moveX: 0, sprintHeld: true, adsHeld: true }));
    expect(sim.player.sprinting).toBe(false);
  });

  it("supports live Outpost Hub play: containment barrier, 4 interactive stations, range target headshots/body hits/popup, and 5s barrel respawn", () => {
    const sim = new SludgeSquadSimulation("strike", 201);
    expect(sim.mode).toBe("hub");
    expect(sim.rangeTargets).toHaveLength(6);
    expect(sim.enemies).toHaveLength(0);

    // 1. Hub barrier contains player at z <= hubBarrierZ while bullets fly freely downrange
    sim.setPlayerPose(0, -50, 0, 0);
    stepFrames(sim, 30, emptyInput({ moveY: -1, sprintHeld: true }));
    expect(sim.player.z).toBeLessThanOrEqual(sim.world.hubBarrierZ);

    // Firing past hubBarrierZ sends tracer well beyond hubBarrierZ
    sim.tracers = [];
    sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect((sim.tracers[0]?.z1 ?? -999) > sim.world.hubBarrierZ + 5).toBe(true);

    // 2. Firing Range Target headshot vs body hit, tilt animation, and 3s automatic pop-up
    const target1 = sim.rangeTargets[0]; // (-9.5, -64)
    expect(target1).toBeDefined();
    if (!target1) return;

    // Stand 6m south of target1 on flat +2.4m terrace; eye localY = 1.68m -> pitch=0 hits Headshot zone [1.38, 1.85]!
    sim.setPlayerPose(target1.x, target1.z - 6, 0, 0);
    sim.player.adsBlend = 1;
    sim.player.fireCooldownSec = 0;
    const headEvents = sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
    expect(target1.knockedDown).toBe(true);
    expect(target1.lastHitHeadshot).toBe(true);
    expect(sim.rangeHits).toBe(1);
    expect(sim.rangeHeadshots).toBe(1);
    expect(sim.rangeStreak).toBe(1);
    expect(sim.player.hitMarkerCrit).toBe(true);
    expect(
      headEvents.some((e) => e.type === "range-target-hit" && e.headshot && e.streak === 1),
    ).toBe(true);

    // Target2 (-7.0, -64): aim slightly downward into Body zone [0.35, 1.38]
    const target2 = sim.rangeTargets[1];
    expect(target2).toBeDefined();
    if (target2) {
      sim.setPlayerPose(target2.x, target2.z - 6, 0, 0.14);
      sim.player.adsBlend = 1;
      sim.player.fireCooldownSec = 0;
      const bodyEvents = sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
      expect(target2.knockedDown).toBe(true);
      expect(target2.lastHitHeadshot).toBe(false);
      expect(sim.rangeHits).toBe(2);
      expect(sim.rangeHeadshots).toBe(1);
      expect(sim.rangeStreak).toBe(2);
      expect(sim.player.hitMarkerCrit).toBe(false);
      expect(
        bodyEvents.some((e) => e.type === "range-target-hit" && !e.headshot && e.streak === 2),
      ).toBe(true);
    }

    // Target3 via melee swing, and target4 via debug helper
    const target3 = sim.rangeTargets[2];
    if (target3) {
      sim.setPlayerPose(target3.x, target3.z - 2.0, 0, 0);
      sim.step(FIXED_DT, emptyInput({ meleePressed: true }));
      expect(target3.knockedDown).toBe(true);
    }
    expect(sim.debugHitRangeTarget(3, true)).toBe(true);
    expect(sim.debugHitRangeTarget(3, true)).toBe(false); // already knocked down

    // Advance 0.5s -> tiltRad animates toward Math.PI * 0.48
    stepFrames(sim, 30, emptyInput());
    expect(target1.tiltRad).toBeGreaterThan(1.0);

    // Advance past RANGE_TARGET_POPUP_SEC (3.0s) -> targets pop back upright and tilt returns to 0
    stepFrames(sim, Math.ceil((RANGE_TARGET_POPUP_SEC + 1.0) / FIXED_DT), emptyInput());
    expect(target1.knockedDown).toBe(false);
    expect(target1.tiltRad).toBeLessThan(0.05);

    // 3. Hub Range Explosive Test Barrel detonates and automatically respawns after 5.0s
    const hubBarrel = sim.barrels.find((b) => b.id === "barrel-hub-range");
    expect(hubBarrel).toBeDefined();
    if (hubBarrel) {
      sim.setPlayerPose(hubBarrel.x, hubBarrel.z - 5, 0, 0.18);
      sim.player.adsBlend = 1;
      sim.player.fireCooldownSec = 0;
      sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
      expect(hubBarrel.exploded).toBe(true);
      expect(hubBarrel.respawnTimerSec).toBeCloseTo(HUB_BARREL_RESPAWN_SEC, 1);

      stepFrames(sim, Math.ceil((HUB_BARREL_RESPAWN_SEC + 0.2) / FIXED_DT), emptyInput());
      expect(hubBarrel.exploded).toBe(false);
      expect(hubBarrel.respawnTimerSec).toBe(0);
    }

    // 4. All 4 Interactive Hub Stations + reload fallback + modal movement lock
    // Barracks Mission Terminal
    const { barracks, locker, ammo } = sim.world.hubStations;
    sim.setPlayerPose(barracks.x - 1.5, barracks.z, Math.PI * 0.5, 0);
    const barracksHud = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(barracksHud.prompt?.kind).toBe("hub-barracks");
    const barracksEvents = sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    expect(sim.hubModal).toBe("barracks");
    expect(barracksEvents.some((e) => e.type === "hub-interact" && e.station === "barracks")).toBe(
      true,
    );
    // While modal is open, movement input does not walk the player away
    const lockedX = sim.player.x;
    stepFrames(sim, 10, emptyInput({ moveY: -1 }));
    expect(sim.player.x).toBe(lockedX);
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt).toBeNull();
    sim.setHubModal("none");

    // Class Locker + switchClassInHub resets skill cooldown immediately
    sim.player.skillCooldownSec = 9;
    sim.setPlayerPose(locker.x + 1.5, locker.z, -Math.PI * 0.5, 0);
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt?.kind).toBe(
      "hub-locker",
    );
    const lockerEvents = sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    expect(sim.hubModal).toBe("locker");
    expect(lockerEvents.some((e) => e.type === "hub-interact" && e.station === "locker")).toBe(
      true,
    );
    sim.switchClassInHub("medic");
    expect(sim.classId).toBe("medic");
    expect(sim.player.maxHp).toBe(125);
    expect(sim.player.skillCooldownSec).toBe(0);
    sim.setHubModal("none");

    // Unlimited Range Ammo Box refills all 3 weapons, grenades, and skill cooldown
    sim.player.ammo["assault-rifle"].mag = 2;
    sim.player.ammo["assault-rifle"].reserve = 0;
    sim.player.ammo["holo-shotgun"].mag = 0;
    sim.player.ammo.flamethrower.reserve = 10;
    sim.player.grenades = 0;
    sim.player.skillCooldownSec = 8;
    sim.setPlayerPose(ammo.x, ammo.z - 1.5, 0, 0);
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt?.kind).toBe(
      "hub-ammo",
    );
    const ammoEvents = holdInteract(sim, 0.55);
    expect(ammoEvents.some((e) => e.type === "hub-interact" && e.station === "ammo")).toBe(true);
    expect(sim.player.ammo["assault-rifle"].mag).toBe(WEAPON_SPECS["assault-rifle"].magSize);
    expect(sim.player.ammo["assault-rifle"].reserve).toBe(WEAPON_SPECS["assault-rifle"].maxReserve);
    expect(sim.player.ammo["holo-shotgun"].mag).toBe(WEAPON_SPECS["holo-shotgun"].magSize);
    expect(sim.player.ammo.flamethrower.reserve).toBe(WEAPON_SPECS.flamethrower.maxReserve);
    expect(sim.player.grenades).toBe(sim.player.maxGrenades);
    expect(sim.player.skillCooldownSec).toBe(0);

    // Parked Maverick is completely non-interactable in Hub mode (no prompt, no revving, solid collider)
    sim.setPlayerPose(sim.vehicle.x - 2.5, sim.vehicle.z, Math.PI * 0.5, 0);
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt).toBeNull();
    const mavEvents = sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    expect(mavEvents.some((e) => e.type === "hub-interact")).toBe(false);
    expect(sim.vehicle.hornCooldownSec).toBe(0);
    expect(sim.player.inVehicle).toBe(false);

    // Away from stations in Hub, interact reloads cleanly
    sim.setPlayerPose(0, -76, 0, 0);
    sim.player.ammo["assault-rifle"].mag = 12;
    const reloadEvents = sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    expect(reloadEvents.some((e) => e.type === "reload-start")).toBe(true);
  });

  it("launches all 3 Operations with distinct modifiers, Slob Blitz 15s wave -> Boss -> 25s extraction, and score scaling", () => {
    const sim = new SludgeSquadSimulation("strike", 202);

    // OP 02: Red Tide Nightmare (+20% enemy HP, 1.5x score multiplier)
    sim.selectOperation("red-tide");
    sim.startMission("strike");
    expect(sim.operationId).toBe("red-tide");
    expect(sim.spareParts).toBe(OPERATION_SPECS["red-tide"].startingSpareParts);
    const redTideEnemy = sim.enemies.find((e) => e.kind === "roamer");
    expect(redTideEnemy?.maxHp).toBe(Math.round(75 * 1.2));
    sim.stats.kills = 10;
    const redScore = sim.computeScoreAndRank().score;
    sim.selectOperation("sludge-valley");
    const stdScore = sim.computeScoreAndRank().score;
    expect(redScore).toBeGreaterThan(stdScore);

    // OP 03: Slob Blitz (deploys at z=36, gate open, nests destroyed, 4 Spare Parts, 15s blitz -> Boss -> 25s extraction)
    sim.startMission("defender", "slob-blitz");
    sim.godMode = true;
    expect(sim.mode).toBe("playing");
    expect(sim.operationId).toBe("slob-blitz");
    expect(sim.blastGateOpen).toBe(true);
    expect(sim.nests.every((n) => n.destroyed)).toBe(true);
    expect(sim.spareParts).toBe(4);
    expect(sim.player.z).toBeCloseTo(36, 0);
    expect(sim.player.y).toBeCloseTo(sampleTerrainHeight(sim.player.x, sim.player.z), 2);
    expect(sim.enemies.some((e) => e.kind === "slob-boss")).toBe(false);

    const blitzHud = sim.getHudSnapshot(false, "xbox", DEFAULT_PROGRESS, 0);
    expect(blitzHud.objectiveTitle).toContain("BLITZ");
    expect(blitzHud.extractionTotalSec).toBe(25);
    expect(blitzHud.spareParts).toBe(4);

    // Advance 15.2s -> Mutated Slob Boss spawns automatically!
    let bossSpawned = false;
    for (let i = 0; i < 155; i += 1) {
      const evs = sim.step(0.1, emptyInput());
      if (evs.some((e) => e.type === "boss-spawned")) {
        bossSpawned = true;
      }
    }
    expect(bossSpawned).toBe(true);
    const boss = sim.enemies.find((e) => e.kind === "slob-boss" && e.alive);
    expect(boss).toBeDefined();

    // Kill boss -> triggers 25s Extraction phase
    if (boss) {
      boss.hp = 10;
      sim.setPlayerPose(boss.x, boss.z - 8, 0, 0);
      sim.player.fireCooldownSec = 0;
      sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
    }
    expect(sim.stage).toBe("extraction");
    expect(sim.extractionRemainingSec).toBeCloseTo(25, 1);
  });

  it("grounds entities on 3D heightfield and simulates 4-wheel Maverick terrain suspension, wheelSlip, and unmanned slope settling", () => {
    const sim = new SludgeSquadSimulation("operator", 203);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];

    // Maverick on the Outpost Access Ramp (z = -40, descending North from +2.4m to ~0m)
    sim.setInVehicle(true);
    sim.setVehiclePose(0, -40, 0, 0);
    expect(sim.vehicle.y).toBeGreaterThan(0.5);
    expect(sim.vehicle.y).toBeLessThan(2.2);
    // Front wheels are lower than rear wheels -> positive terrainPitch (nose tilted downslope)
    expect(sim.vehicle.pitchTilt).toBeGreaterThan(0.05);

    // Accelerate in deep sunken mud (-12, -20) -> terrain y < -0.5m and wheelSlip rises sharply
    sim.setVehiclePose(-12, -20, 0, 0);
    expect(sim.vehicle.y).toBeLessThan(-0.5);
    stepFrames(sim, 25, emptyInput({ moveY: -1 }));
    expect(sim.vehicle.inMud).toBe(true);
    expect(sim.vehicle.wheelSlip).toBeGreaterThan(0.45);

    // Unmanned Maverick on the ramp settles cleanly to the terrain slope pitch with zero wheelSlip
    sim.setVehiclePose(0, -40, 0, 4);
    sim.setInVehicle(false);
    stepFrames(sim, 90, emptyInput());
    expect(sim.vehicle.speed).toBe(0);
    expect(sim.vehicle.wheelSlip).toBe(0);
    expect(sim.vehicle.pitchTilt).toBeGreaterThan(0.05);
  });

  it("simulates lingering Spitter acid puddles, directional zombie staggers, head-pop crits, and rate-limited zombie vocals", () => {
    const sim = new SludgeSquadSimulation("strike", 204);
    sim.startMission();
    sim.enemies = [];
    sim.setPlayerPose(0, -60, 0, 0);

    // 1. Spitter acid-spit impact and Spitter death both spawn lingering acid puddles
    sim.spawnHordeAround(0, -48, 12, true);
    const spitter = sim.enemies.find((e) => e.kind === "spitter");
    expect(spitter).toBeDefined();
    if (!spitter) return;
    sim.enemies = [spitter];
    sim.squadmates = [];
    spitter.x = 0;
    spitter.z = -50;
    spitter.y = sampleTerrainHeight(0, -50);
    spitter.attackCooldownSec = 0;

    stepFrames(sim, 70, emptyInput());
    expect(sim.acidPuddles.length).toBeGreaterThanOrEqual(1);

    // Standing inside an acid puddle on foot deals corrosive DPS + sludge contamination
    const puddle = sim.acidPuddles[0];
    if (puddle) {
      sim.setPlayerPose(puddle.x, puddle.z, 0, 0);
      sim.player.sludgeContamination = 0;
      const hpBefore = sim.player.hp;
      stepFrames(sim, 30, emptyInput());
      expect(sim.player.hp).toBeLessThan(hpBefore);
      expect(sim.player.sludgeContamination).toBeGreaterThan(3);
    }

    // Killing Spitter spawns another puddle and caps at MAX_ACID_PUDDLES
    spitter.x = 0;
    spitter.z = -54;
    spitter.hp = 10;
    sim.setPlayerPose(0, -60, 0, 0);
    sim.player.fireCooldownSec = 0;
    const puddlesBeforeKill = sim.acidPuddles.length;
    sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
    expect(sim.acidPuddles.length).toBe(Math.min(MAX_ACID_PUDDLES, puddlesBeforeKill + 1));

    // Puddles expire cleanly after ACID_PUDDLE_DURATION_SEC (7.0s)
    sim.godMode = true;
    stepFrames(sim, Math.ceil((ACID_PUDDLE_DURATION_SEC + 0.5) / FIXED_DT), emptyInput());
    expect(sim.acidPuddles).toHaveLength(0);

    // 2. Non-lethal gunshot applies directional stagger; lethal headshot sets headPopped + crimson burst
    sim.enemies = [];
    sim.bloodBursts = [];
    sim.setPlayerPose(0, -60, 0, 0.09); // chest shot
    sim.spawnHordeAround(0, -52, 1, false);
    const zombie = sim.enemies[0];
    expect(zombie).toBeDefined();
    if (!zombie) return;
    zombie.x = 0;
    zombie.z = -52;
    zombie.hp = 120;
    sim.player.adsBlend = 1;
    sim.player.fireCooldownSec = 0;
    sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
    expect(zombie.alive).toBe(true);
    expect(zombie.staggerSec).toBeGreaterThan(0.15);
    expect(Math.abs(zombie.staggerPitch)).toBeGreaterThan(0.1);

    // Lethal headshot sets headPopped = true and spawns extra crimson head-pop burst (intensity = 1.6)
    zombie.hp = 10;
    sim.setPlayerPose(0, -60, 0, 0.01);
    sim.player.adsBlend = 1;
    sim.player.fireCooldownSec = 0;
    sim.bloodBursts = [];
    sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
    expect(zombie.alive).toBe(false);
    expect(zombie.headPopped).toBe(true);
    expect(sim.bloodBursts.some((b) => b.kind === "crimson" && b.intensity >= 1.55)).toBe(true);

    // 3. Periodic rate-limited zombie vocals emitted within 30m
    sim.enemies = [];
    sim.spawnHordeAround(0, -52, 2, false);
    const vocalEvents = stepFrames(sim, 240, emptyInput());
    expect(vocalEvents.some((e) => e.type === "zombie-vocal")).toBe(true);
  });

  it("executes Slob Boss telegraphed Ground Slam and Bull Rush Charge with wall crash stun", () => {
    const sim = new SludgeSquadSimulation("defender", 205);
    sim.startMission();
    sim.enemies = [];

    // 1. Ground Slam at close range (< 9m): slam-windup -> slam-impact -> slam-recover
    sim.spawnSlobBossAt(0, 68);
    const boss = sim.enemies.find((e) => e.kind === "slob-boss");
    expect(boss).toBeDefined();
    if (!boss) return;

    sim.setPlayerPose(0, 62, 0, 0);
    sim.player.maxHp = 250;
    sim.player.hp = 250;
    const hpBeforeSlam = sim.player.hp;
    let sawWindup = false;
    let sawTelegraphSlam = false;
    let sawImpact = false;
    for (let i = 0; i < 450; i += 1) {
      const evs = sim.step(FIXED_DT, emptyInput());
      if (evs.some((e) => e.type === "boss-attack" && e.kind === "slam-windup")) {
        sawWindup = true;
      }
      const hud = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
      if (hud.bossTelegraph === "slam") {
        sawTelegraphSlam = true;
      }
      if (evs.some((e) => e.type === "boss-attack" && e.kind === "slam-impact")) {
        sawImpact = true;
        break;
      }
    }
    expect(sawWindup).toBe(true);
    expect(sawTelegraphSlam).toBe(true);
    expect(sawImpact).toBe(true);
    expect(sim.player.hp).toBeLessThan(hpBeforeSlam);

    // 2. Bull Rush Charge at mid range (> 9m when cooldown triggers) into Defender Shock Barricade -> charge-roar -> charge-crash -> charge-stun
    sim.startMission("defender");
    sim.godMode = true;
    sim.enemies = [];
    sim.spawnSlobBossAt(0, 78);
    sim.setPlayerPose(0, 40, 0, 0);
    // Deploy Shock Barricade at (0, 43.5) right in the boss's charge lane!
    sim.step(FIXED_DT, emptyInput({ skillPressed: true }));
    expect(sim.barricade.active).toBe(true);

    const boss2 = sim.enemies.find((e) => e.kind === "slob-boss");
    expect(boss2).toBeDefined();
    let sawChargeRoar = false;
    let sawTelegraphCharge = false;
    let sawChargeCrash = false;
    for (let i = 0; i < 520; i += 1) {
      const evs = sim.step(FIXED_DT, emptyInput());
      if (evs.some((e) => e.type === "boss-attack" && e.kind === "charge-roar")) {
        sawChargeRoar = true;
      }
      const hud = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
      if (hud.bossTelegraph === "charge") {
        sawTelegraphCharge = true;
      }
      if (evs.some((e) => e.type === "boss-attack" && e.kind === "charge-crash")) {
        sawChargeCrash = true;
        break;
      }
    }
    expect(sawChargeRoar).toBe(true);
    expect(sawTelegraphCharge).toBe(true);
    expect(sawChargeCrash).toBe(true);
    expect(boss2?.bossAttackKind).toBe("charge-stun");
  });

  it("earns Spare Parts from nests & first crate loot, builds Helipad fortifications, and runs barbed-wire, shock-coil, and auto-turret combat effects", () => {
    const sim = new SludgeSquadSimulation("strike", 206);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];

    expect(sim.spareParts).toBe(1);

    // First crate loot grants +1 Spare Part; second loot after respawn does NOT grant duplicate parts
    const crate1 = sim.crates[0];
    expect(crate1).toBeDefined();
    if (crate1) {
      sim.setPlayerPose(crate1.x, crate1.z - 1.6, 0, 0);
      holdInteract(sim, 0.8);
      expect(sim.spareParts).toBe(2);
      crate1.available = true;
      holdInteract(sim, 0.8);
      expect(sim.spareParts).toBe(2);
    }

    // Destroying a Sludge Nest grants +1 Spare Part
    const nest1 = sim.nests[0];
    if (nest1) {
      nest1.hp = 10;
      sim.setPlayerPose(nest1.x, nest1.z - 6, 0, 0);
      sim.player.fireCooldownSec = 0;
      sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
      expect(nest1.destroyed).toBe(true);
      expect(sim.spareParts).toBe(3);
    }

    // Walk up to Center Barbed Wire slot (cost 1) -> prompt build-fortification -> build!
    sim.openBlastGate();
    const wireSlot = sim.fortifications.find((f) => f.kind === "barbed-wire");
    const coilSlot = sim.fortifications.find((f) => f.kind === "shock-coil");
    const turretSlot = sim.fortifications.find((f) => f.kind === "auto-turret");
    expect(wireSlot).toBeDefined();
    expect(coilSlot).toBeDefined();
    expect(turretSlot).toBeDefined();
    if (!wireSlot || !coilSlot || !turretSlot) return;

    sim.setPlayerPose(wireSlot.x, wireSlot.z - 1.5, 0, 0);
    const fortPrompt = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt;
    expect(fortPrompt?.kind).toBe("build-fortification");
    const buildEvents = holdInteract(sim, 0.7);
    expect(wireSlot.built).toBe(true);
    expect(sim.spareParts).toBe(2);
    expect(
      buildEvents.some((e) => e.type === "fortification-built" && e.kind === "barbed-wire"),
    ).toBe(true);

    // Build Shock Coil via hold-interact (cost 2 -> 0 parts remaining) & Auto-Turret via debug helper
    sim.setPlayerPose(coilSlot.x, coilSlot.z - 1.5, 0, 0);
    holdInteract(sim, 0.7);
    expect(coilSlot.built).toBe(true);
    expect(sim.spareParts).toBe(0);
    expect(sim.buildFortification(turretSlot.id)).toBe(true);
    expect(turretSlot.built).toBe(true);

    // Test Barbed Wire DoT, Shock Coil DoT + stagger, and Auto-Turret amber tracers
    sim.enemies = [];
    sim.tracers = [];
    sim.spawnHordeAround(wireSlot.x, wireSlot.z, 1, false);
    const wireVictim = sim.enemies[0];
    if (wireVictim) {
      wireVictim.x = wireSlot.x;
      wireVictim.z = wireSlot.z + 0.5;
      wireVictim.hp = 100;
    }
    sim.spawnHordeAround(coilSlot.x, coilSlot.z, 1, false);
    const coilVictim = sim.enemies[1];
    if (coilVictim) {
      coilVictim.x = coilSlot.x;
      coilVictim.z = coilSlot.z + 0.5;
      coilVictim.hp = 100;
    }
    sim.spawnHordeAround(turretSlot.x, turretSlot.z + 8, 1, false);
    const turretVictim = sim.enemies[2];
    if (turretVictim) {
      turretVictim.x = turretSlot.x;
      turretVictim.z = turretSlot.z + 8;
      turretVictim.hp = 120;
    }

    stepFrames(sim, 2, emptyInput());
    expect(coilVictim ? coilVictim.staggerSec > 0 : false).toBe(true);
    stepFrames(sim, 23, emptyInput());
    expect(wireVictim ? wireVictim.hp < 100 : false).toBe(true);
    expect(coilVictim ? coilVictim.hp < 100 : false).toBe(true);
    expect(turretVictim ? turretVictim.hp < 120 : false).toBe(true);
    expect(sim.tracers.some((t) => t.colorHex === "#FFBF47")).toBe(true);
  });

  it("emits multi-stage reload-stage foley events cleanly for AR, Shotgun, and Flamethrower", () => {
    const sim = new SludgeSquadSimulation("strike", 207);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];

    // 1. Assault Rifle: mag-out -> mag-in -> bolt-rack
    sim.setActiveWeapon("assault-rifle");
    sim.player.ammo["assault-rifle"].mag = 10;
    sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    const arEvents = stepFrames(sim, 120, emptyInput());
    const arStages = arEvents
      .filter((e) => e.type === "reload-stage" && e.weapon === "assault-rifle")
      .map((e) => (e.type === "reload-stage" ? e.stage : ""));
    expect(arStages).toEqual(["mag-out", "mag-in", "bolt-rack"]);

    // 2. Holo Shotgun: pump-rack on pump transition
    sim.setActiveWeapon("holo-shotgun");
    sim.player.ammo["holo-shotgun"].mag = 6;
    sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    const sgEvents = stepFrames(sim, 140, emptyInput());
    const sgStages = sgEvents
      .filter((e) => e.type === "reload-stage" && e.weapon === "holo-shotgun")
      .map((e) => (e.type === "reload-stage" ? e.stage : ""));
    expect(sgStages).toEqual(["pump-rack"]);

    // 3. Flamethrower: two tank-hiss events
    sim.setActiveWeapon("flamethrower");
    sim.player.ammo.flamethrower.mag = 20;
    sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    const flEvents = stepFrames(sim, 160, emptyInput());
    const flStages = flEvents
      .filter((e) => e.type === "reload-stage" && e.weapon === "flamethrower")
      .map((e) => (e.type === "reload-stage" ? e.stage : ""));
    expect(flStages).toEqual(["tank-hiss", "tank-hiss"]);
  });

  it("separates stacked alive hordes cleanly without displacing settled corpses or clipping walls", () => {
    const sim = new SludgeSquadSimulation("strike", 208);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];
    sim.setPlayerPose(0, -68, 0, 0);

    // Spawn 24 zombies clustered tightly near the Blast Gate sill (z = 8.5, closed gate at z = 10.9)
    sim.spawnHordeAround(0, 8.5, 24, true);
    for (const enemy of sim.enemies) {
      enemy.x = 0;
      enemy.z = 8.5;
      enemy.y = sampleTerrainHeight(0, 8.5);
    }

    // Mark 4 of them as settled corpses; they must NOT be pushed by living separation
    const settledCorpses = sim.enemies.slice(0, 4);
    for (const corpse of settledCorpses) {
      corpse.alive = false;
      corpse.hp = 0;
      corpse.vx = 0;
      corpse.vz = 0;
      corpse.ragdollSec = CORPSE_LIFETIME_SEC;
      corpse.deathElapsedSec = 2.0;
    }

    stepFrames(sim, 25, emptyInput());

    const alive = sim.enemies.filter((e) => e.alive);
    expect(alive.length).toBeGreaterThanOrEqual(18);
    // Alive zombies must fan out from exact (0, 8.5) and stay grounded on terrain without crossing closed gate
    let spreadCount = 0;
    for (const enemy of alive) {
      if (Math.hypot(enemy.x, enemy.z - 8.5) > 0.2) {
        spreadCount += 1;
      }
      expect(enemy.z).toBeLessThan(10.9);
      expect(enemy.y).toBeCloseTo(sampleTerrainHeight(enemy.x, enemy.z), 3);
    }
    expect(spreadCount).toBeGreaterThanOrEqual(alive.length - 1);

    // Settled corpses stayed stationary at exact (0, 8.5)
    for (const corpse of settledCorpses) {
      expect(corpse.x).toBe(0);
      expect(corpse.z).toBe(8.5);
      expect(corpse.vx).toBe(0);
      expect(corpse.vz).toBe(0);
    }
  });

  it("blocks walking through Hub Class Locker, ammo bench, Barracks terminal, and Barracks walls while keeping doorways & interactions accessible", () => {
    const sim = new SludgeSquadSimulation("strike", 301);
    expect(sim.mode).toBe("hub");

    // 1. Walking west into Class Locker stops at locker front face (x >= -13.05 + 0.55 = -12.50)
    sim.setPlayerPose(-11.5, -74.0, -Math.PI * 0.5, 0);
    stepFrames(sim, 40, emptyInput({ moveY: -1 }));
    expect(sim.player.x).toBeGreaterThanOrEqual(-12.52);
    // And Class Locker interaction is cleanly reachable right at the front face
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt?.kind).toBe(
      "hub-locker",
    );

    // 2. Walking north into Range Ammo Bench (table next to locker) stops cleanly before z = -71.96 - 0.55
    sim.setPlayerPose(-9.5, -73.2, 0, 0);
    stepFrames(sim, 30, emptyInput({ moveY: -1 }));
    expect(sim.player.z).toBeLessThanOrEqual(-72.49);
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt?.kind).toBe(
      "hub-ammo",
    );

    // 3. Walking east through open Barracks West doorway reaches Barracks terminal and stops at terminal desk
    sim.setPlayerPose(9.5, -71.5, Math.PI * 0.5, 0);
    stepFrames(sim, 45, emptyInput({ moveY: -1 }));
    expect(sim.player.x).toBeGreaterThan(11.5);
    expect(sim.player.x).toBeLessThanOrEqual(12.78);
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt?.kind).toBe(
      "hub-barracks",
    );

    // 4. Walking east into Barracks back wall (x = 19.14) stops cleanly inside the room
    sim.setPlayerPose(16.0, -71.5, Math.PI * 0.5, 0);
    stepFrames(sim, 45, emptyInput({ moveY: -1 }));
    expect(sim.player.x).toBeLessThanOrEqual(18.61);

    // 5. Walking north into Barracks North wall (z = -67.36) stops cleanly inside the room
    sim.setPlayerPose(15.5, -69.5, 0, 0);
    stepFrames(sim, 40, emptyInput({ moveY: -1 }));
    expect(sim.player.z).toBeLessThanOrEqual(-67.89);

    // 6. Walking south into Barracks South-East wing wall (x = 18.0, z = -75.56) is blocked
    sim.setPlayerPose(18.0, -74.0, Math.PI, 0);
    stepFrames(sim, 40, emptyInput({ moveY: -1 }));
    expect(sim.player.z).toBeGreaterThanOrEqual(-75.03);
  });

  it("allows jumping onto boulders and standing on topY, plus blocking pier sides while walking onto marsh-pier-1 deck", () => {
    const sim = new SludgeSquadSimulation("strike", 302);
    sim.startMission();
    sim.enemies = [];
    sim.godMode = true;

    // 1. Pick a solid tall boulder (height > 0.75m above terrain)
    const boulder = sim.world.boulders.find(
      (b) => b.scaleY * (b.variant === 0 ? 0.9 : 0.85) > 0.75,
    );
    expect(boulder).toBeDefined();
    if (boulder) {
      const baseY = sampleTerrainHeight(boulder.x, boulder.z);
      const topY = baseY + boulder.scaleY * (boulder.variant === 0 ? 0.9 : 0.85);
      const startDist = boulder.colliderRadius + 0.95;

      // Walking straight into boulder at ground level is blocked horizontally
      sim.setPlayerPose(boulder.x, boulder.z - startDist, 0, 0);
      stepFrames(sim, 25, emptyInput({ moveY: -1 }));
      expect(Math.hypot(sim.player.x - boulder.x, sim.player.z - boulder.z)).toBeGreaterThanOrEqual(
        boulder.colliderRadius + 0.53,
      );

      // Jumping while moving toward boulder lands cleanly on top of the rock at topY
      sim.setPlayerPose(boulder.x, boulder.z - startDist, 0, 0);
      sim.step(FIXED_DT, emptyInput({ moveY: -1, jumpPressed: true }));
      // Move forward during jump arc until centered over boulder, then stop to settle on top
      for (let i = 0; i < 45; i += 1) {
        const distToCenter = Math.hypot(sim.player.x - boulder.x, sim.player.z - boulder.z);
        sim.step(FIXED_DT, emptyInput({ moveY: distToCenter > 0.2 ? -1 : 0 }));
      }
      expect(Math.hypot(sim.player.x - boulder.x, sim.player.z - boulder.z)).toBeLessThan(
        boulder.colliderRadius,
      );
      expect(sim.player.vy).toBe(0);
      expect(sim.player.y).toBeCloseTo(topY, 2);

      // Remaining idle on top of boulder keeps the player perched cleanly (not pushed off)
      stepFrames(sim, 15, emptyInput());
      expect(sim.player.y).toBeCloseTo(topY, 2);
    }

    // 2. Marsh Pier: blocked from deep east water side, walkable straight from west shore with dry boots
    const pier = sim.world.props.find((p) => p.id === "marsh-pier-1");
    expect(pier).toBeDefined();
    if (pier) {
      const pierY = Math.max(sampleTerrainHeight(pier.x, pier.z), -0.46 + 0.04);
      const deckTopY = pierY + 0.62;

      // Approaching east end from sunken marsh bed (-22.5, -18) walking west (-X) is blocked by pier edge
      sim.setPlayerPose(-22.5, -18, -Math.PI * 0.5, 0);
      stepFrames(sim, 40, emptyInput({ moveY: -1 }));
      expect(sim.player.x).toBeGreaterThanOrEqual(-23.75);

      // Walking east (+X) from west shoreline (-36.8, -18) steps smoothly onto the wooden pier deck
      sim.setPlayerPose(-36.8, -18, Math.PI * 0.5, 0);
      stepFrames(sim, 55, emptyInput({ moveY: -1 }));
      expect(sim.player.x).toBeGreaterThan(-33.5);
      expect(sim.player.x).toBeLessThan(-26.5);
      expect(sim.player.y).toBeCloseTo(deckTopY, 2);
      expect(sim.player.inMud).toBe(false);
    }
  });

  it("tracks weapon swap & grenade throw timers, enforces firing gate, and produces 1.55s explosions with distance-scaled cameraShake & gore launches", () => {
    const sim = new SludgeSquadSimulation("strike", 303);
    sim.startMission();
    sim.enemies = [];
    sim.setPlayerPose(0, -60, 0, 0);

    // 1. Weapon swap state & firing gate (AR -> Shotgun = 0.46s, Shotgun -> Flamethrower = 0.52s)
    expect(sim.player.weaponSwapTimerSec).toBe(0);
    expect(sim.player.weaponSwapDurationSec).toBe(0);

    sim.step(FIXED_DT, emptyInput({ selectWeapon: "holo-shotgun" }));
    expect(sim.player.activeWeapon).toBe("holo-shotgun");
    expect(sim.player.weaponSwapFrom).toBe("assault-rifle");
    expect(sim.player.weaponSwapDurationSec).toBeCloseTo(0.46, 3);
    expect(sim.player.weaponSwapTimerSec).toBeCloseTo(0.46, 2);

    // Firing is blocked during holster + cutover window (timer > 0.46 * 0.45 = 0.207s)
    const blockedShot = sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect(blockedShot.some((e) => e.type === "weapon-fire")).toBe(false);

    // After ticking past holster/cutover (~0.27s), weapon fires cleanly
    stepFrames(sim, 16, emptyInput());
    const allowedShot = sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect(allowedShot.some((e) => e.type === "weapon-fire" && e.weapon === "holo-shotgun")).toBe(
      true,
    );

    // Ticking out remainder returns swap state to idle (0)
    stepFrames(sim, 20, emptyInput());
    expect(sim.player.weaponSwapTimerSec).toBe(0);
    expect(sim.player.weaponSwapDurationSec).toBe(0);

    // Switching to flamethrower uses heavier 0.52s swap duration
    sim.step(FIXED_DT, emptyInput({ selectWeapon: "flamethrower" }));
    expect(sim.player.weaponSwapFrom).toBe("holo-shotgun");
    expect(sim.player.weaponSwapDurationSec).toBeCloseTo(0.52, 3);

    // 2. Grenade throw timer (0.50s ticking down to 0)
    expect(sim.player.grenadeThrowTimerSec).toBe(0);
    sim.step(FIXED_DT, emptyInput({ grenadePressed: true }));
    expect(sim.player.grenadeThrowTimerSec).toBeCloseTo(0.5, 2);
    stepFrames(sim, 35, emptyInput());
    expect(sim.player.grenadeThrowTimerSec).toBe(0);

    // 3. Barrel explosion: 1.55s VFX TTL, distance-attenuated cameraShake within 24m, zombie launch + gore burst
    sim.setActiveWeapon("assault-rifle");
    const barrel = sim.barrels.find((b) => b.id === "barrel-2");
    expect(barrel).toBeDefined();
    if (barrel) {
      // Spawn a Roamer right next to barrel-2 (clear sightline through open Outpost Gate) and aim from 10m away
      sim.spawnHordeAround(barrel.x, barrel.z, 1, false);
      const victim = sim.enemies[sim.enemies.length - 1];
      if (victim) {
        victim.x = barrel.x + 1.5;
        victim.z = barrel.z;
        victim.hp = 120;
      }

      sim.setPlayerPose(barrel.x, barrel.z - 10, 0, 0.06);
      sim.cameraShake = 0;
      sim.explosions = [];
      sim.bloodBursts = [];
      sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));

      expect(barrel.exploded).toBe(true);
      const vfx = sim.explosions[sim.explosions.length - 1];
      expect(vfx).toBeDefined();
      expect(vfx?.maxTtlSec).toBeCloseTo(1.55, 3);
      expect(vfx?.radius).toBeCloseTo(9.5, 2);
      // 10m distance from 24m shake range -> ~0.28 * (14/24) ≈ 0.163
      expect(sim.cameraShake).toBeGreaterThan(0.14);
      expect(sim.cameraShake).toBeLessThanOrEqual(0.28);
      expect(victim?.alive).toBe(false);
      expect(victim?.deathStyle).toBe("launch");
      expect(sim.bloodBursts.length).toBeGreaterThanOrEqual(2);

      // Far explosion beyond 24m adds zero cameraShake
      sim.cameraShake = 0;
      const farBarrel = sim.barrels.find((b) => b.id === "barrel-5");
      if (farBarrel) {
        const distZ = 28;
        const px = farBarrel.x;
        const pz = farBarrel.z - distZ;
        const eyeY = sampleTerrainHeight(px, pz) + 1.68;
        const targetY = sampleTerrainHeight(farBarrel.x, farBarrel.z) + 0.65;
        const pitch = Math.atan2(eyeY - targetY, distZ);
        sim.setPlayerPose(px, pz, 0, pitch);
        sim.player.adsBlend = 1;
        sim.player.fireCooldownSec = 0;
        sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
        expect(farBarrel.exploded).toBe(true);
        expect(sim.cameraShake).toBe(0);
      }
    }
  });

  it("enforces unified Hold-to-Interact latch, Tap-to-Reload near hold targets, combat cancellation, and debug hooks", () => {
    const sim = new SludgeSquadSimulation("strike", 401);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];

    // 1. Quick tap (< 0.22s) right next to Maverick tailgate triggers Tap-to-Reload instead of grabbing ammo
    sim.setVehiclePose(0, -50, 0, 0);
    sim.setPlayerPose(0, -53.2, 0, 0);
    sim.player.ammo["assault-rifle"].mag = 12;
    sim.player.ammo["assault-rifle"].reserve = 60;
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt?.kind).toBe(
      "vehicle-ammo-box",
    );
    // Hold for 5 frames (~0.083s < 0.22s), then release -> reloads AR without grabbing tailgate ammo!
    stepFrames(sim, 5, emptyInput({ interactOrReloadHeld: true }));
    expect(sim.vehicle.ammoBoxCooldownSec).toBe(0);
    expect(sim.player.reloadingSec).toBe(0);
    const tapReleaseEvents = sim.step(FIXED_DT, emptyInput({ interactOrReloadHeld: false }));
    expect(tapReleaseEvents.some((e) => e.type === "reload-start")).toBe(true);
    expect(sim.player.reloadingSec).toBeGreaterThan(0);
    expect(sim.vehicle.ammoBoxCooldownSec).toBe(0);

    // 2. Latch after completing Enter Maverick: keeping button held must NOT immediately trigger Exit!
    sim.setPlayerPose(-2.2, -50, Math.PI * 0.5, 0);
    const enterHoldEvents = holdInteract(sim, 0.55, false); // keep held!
    expect(sim.player.inVehicle).toBe(true);
    expect(enterHoldEvents.some((e) => e.type === "vehicle-toggle" && e.entered)).toBe(true);
    // Keep holding for a full second (> 0.40s exit hold) -> latch keeps player inside Maverick!
    const latchedEvents = stepFrames(sim, 60, emptyInput({ interactOrReloadHeld: true }));
    expect(sim.player.inVehicle).toBe(true);
    expect(latchedEvents.some((e) => e.type === "vehicle-toggle")).toBe(false);
    expect(
      sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).interactHoldProgress,
    ).toBe(0);
    // Release once, then hold 0.40s -> exits cleanly!
    sim.step(FIXED_DT, emptyInput({ interactOrReloadHeld: false }));
    const exitEvents = holdInteract(sim, 0.4);
    expect(sim.player.inVehicle).toBe(false);
    expect(exitEvents.some((e) => e.type === "vehicle-toggle" && !e.entered)).toBe(true);

    // 3. Firing while holding on a supply crate immediately cancels hold progress
    const crate1 = sim.crates[0];
    expect(crate1).toBeDefined();
    if (crate1) {
      sim.setPlayerPose(crate1.x, crate1.z - 1.6, 0, 0);
      stepFrames(sim, 20, emptyInput({ interactOrReloadHeld: true }));
      expect(
        sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).interactHoldProgress ?? 0,
      ).toBeGreaterThan(0.3);
      sim.step(FIXED_DT, emptyInput({ interactOrReloadHeld: true, fireHeld: true }));
      expect(
        sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).interactHoldProgress,
      ).toBe(0);

      // 4. Frozen Contract C debug hooks: debugSetInteractHoldProgress & debugFireVehicleTurret
      sim.debugSetInteractHoldProgress(0.62);
      const dbgHud = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
      expect(dbgHud.interactHoldProgress).toBeCloseTo(0.62, 3);
      expect(dbgHud.interactHoldKind).toBe("supply-crate");
      sim.debugSetInteractHoldProgress(0);
      expect(
        sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).interactHoldProgress,
      ).toBe(0);
    }

    sim.setInVehicle(true);
    sim.vehicle.turretCooldownSec = 0;
    sim.tracers = [];
    sim.debugFireVehicleTurret();
    expect(sim.vehicle.turretCooldownSec).toBeGreaterThan(0.05);
    expect(sim.tracers.length).toBeGreaterThanOrEqual(1);
  });

  it("bounces thrown grenades once on terrain before detonation, blocks zombies via solid crates, and populates grenadeHazard HUD indicator", () => {
    const sim = new SludgeSquadSimulation("strike", 402);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];

    // 1. Solid supply crate blocks zombies too (they cannot walk straight through crate-1)
    const crate1 = sim.crates[0];
    expect(crate1).toBeDefined();
    if (crate1) {
      sim.setPlayerPose(crate1.x, crate1.z + 4.0, Math.PI, 0);
      sim.spawnHordeAround(crate1.x, crate1.z - 1.5, 1, false);
      const zombie = sim.enemies[0];
      if (zombie) {
        zombie.x = crate1.x;
        zombie.z = crate1.z - 1.5;
        stepFrames(sim, 35, emptyInput());
        // Zombie cannot pass directly through the crate core (|dx| < 0.84 && |dz| < 0.54)
        const insideCrate =
          Math.abs(zombie.x - crate1.x) < 0.7 && Math.abs(zombie.z - crate1.z) < 0.45;
        expect(insideCrate).toBe(false);
      }
    }

    // 2. Frag grenade bounces once off terrain, populates grenadeHazard within 14m, and detonates at fuse end
    sim.enemies = [];
    sim.setPlayerPose(0, -60, 0, 0.35); // pitch down slightly so it hits flat ground ~10m ahead within 14m hazard range
    throwAndRelease(sim);
    expect(sim.projectiles.some((p) => p.kind === "grenade")).toBe(true);

    // Right after throw, grenadeHazard is populated with distance, bearing ~0 deg, and rising fuseRatio
    const hudStart = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(hudStart.grenadeHazard).not.toBeNull();
    expect(hudStart.grenadeHazard?.distanceM ?? 99).toBeLessThan(14);
    expect(Math.abs(hudStart.grenadeHazard?.bearingDeg ?? 99)).toBeLessThan(20);

    let sawDownward = false;
    let sawUpwardBounce = false;
    let exploded = false;
    for (let i = 0; i < 140; i += 1) {
      const evs = sim.step(FIXED_DT, emptyInput());
      if (evs.some((e) => e.type === "explosion" && e.kind === "grenade")) {
        exploded = true;
        break;
      }
      const g = sim.projectiles.find((p) => p.kind === "grenade");
      if (g) {
        if (g.vy < -1.0) sawDownward = true;
        if (sawDownward && g.vy > 0.5) sawUpwardBounce = true;
      }
    }
    expect(sawDownward).toBe(true);
    expect(sawUpwardBounce).toBe(true);
    expect(exploded).toBe(true);
    // After detonation, grenadeHazard clears back to null
    expect(
      sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).grenadeHazard,
    ).toBeNull();
  });

  it("spawns organic waves & debug emerging hordes from bubbling sludge while keeping instant shootability and nest surge/collapse", () => {
    const sim = new SludgeSquadSimulation("strike", 501);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];
    sim.sludgeEruptions = [];

    // 1. Default spawnHordeAround keeps emergeSec === 0 for instant combat
    sim.spawnHordeAround(0, -50, 2, false);
    expect(sim.enemies.every((e) => e.emergeSec === 0 && e.emergeDurationSec === 0)).toBe(true);
    expect(sim.sludgeEruptions).toHaveLength(0);

    // 2. spawnEmergingHordeAround spawns mid-emergence zombies with sludgeEruptions that stay stationary yet 100% shootable
    sim.enemies = [];
    sim.sludgeEruptions = [];
    sim.setPlayerPose(-10, -24, 0, 0);
    sim.spawnEmergingHordeAround(-10, -17, 6, 0.45);
    expect(sim.enemies.length).toBe(6);
    expect(sim.sludgeEruptions.length).toBe(6);
    const emerging = sim.enemies[0];
    expect(emerging).toBeDefined();
    if (emerging) {
      expect(emerging.emergeDurationSec).toBeCloseTo(1.25, 3);
      expect(emerging.emergeSec).toBeCloseTo(1.25 * 0.55, 2);
      emerging.x = -10;
      emerging.z = -18;
      emerging.hp = 120;
      const startX = emerging.x;
      const startZ = emerging.z;
      // Stationary while clawing out of sludge, yet hitscan-shootable immediately
      sim.player.adsBlend = 1;
      sim.player.fireCooldownSec = 0;
      sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
      expect(emerging.x).toBeCloseTo(startX, 4);
      expect(emerging.z).toBeCloseTo(startZ, 4);
      expect(emerging.hp).toBeLessThan(120);
      // After remaining emerge duration passes, zombie finishes rising and moves toward player
      stepFrames(sim, 65, emptyInput());
      expect(emerging.emergeSec).toBe(0);
      expect(Math.hypot(emerging.x - startX, emerging.z - startZ)).toBeGreaterThan(0.2);
    }

    // 3. Sludge eruptions cap at 20 and expire after 3.5s
    sim.enemies = [];
    sim.sludgeEruptions = [];
    for (const n of sim.nests) {
      n.spawnTimerSec = 99;
    }
    for (let i = 0; i < 25; i += 1) {
      sim.enemies = [];
      sim.spawnEmergingHordeAround(0, -20, 1, 0.2);
    }
    expect(sim.sludgeEruptions.length).toBeLessThanOrEqual(20);
    for (let i = 0; i < 40; i += 1) {
      sim.step(0.1, emptyInput());
    }
    expect(sim.sludgeEruptions.length).toBe(0);

    // 4. Nest surgeSec ramps in final 1.2s before wave spawn and collapseSec decays 1.0 -> 0 on destruction
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];
    sim.sludgeEruptions = [];
    const nest1 = sim.nests[0];
    expect(nest1).toBeDefined();
    if (nest1) {
      sim.setPlayerPose(nest1.x, nest1.z - 12, 0, 0);
      nest1.spawnTimerSec = 1.0;
      sim.step(0.2, emptyInput());
      expect(nest1.surgeSec).toBeGreaterThan(0.2);
      // Advance through wave trigger -> nest spawns emerging wave & resets surgeSec
      stepFrames(sim, 10, emptyInput(), 0.1);
      expect(nest1.surgeSec).toBe(0);
      expect(sim.enemies.some((e) => e.emergeDurationSec > 0)).toBe(true);
      expect(sim.sludgeEruptions.length).toBeGreaterThan(0);

      // Destroy all 3 nests -> collapseSec starts at 1.0, decays to 0, killFeed logs NEST PURGED, boss emerges over 1.35s
      sim.openBlastGate();
      sim.enemies = [];
      for (const n of sim.nests) {
        n.hp = 10;
      }
      sim.setPlayerPose(nest1.x, nest1.z - 8, 0, 0);
      sim.player.adsBlend = 1;
      sim.player.fireCooldownSec = 0;
      sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
      expect(nest1.destroyed).toBe(true);
      expect(nest1.collapseSec).toBeGreaterThan(0.9);
      expect(sim.killFeed.some((k) => k.label === "NEST PURGED" && k.points === 300)).toBe(true);
      stepFrames(sim, 12, emptyInput(), 0.1);
      expect(nest1.collapseSec).toBe(0);

      // Destroy remaining 2 nests -> organic Slob Boss spawns with 1.35s sludge emergence
      sim.enemies = [];
      for (const n of sim.nests) {
        if (n.destroyed) continue;
        sim.setPlayerPose(n.x, n.z - 8, 0, 0);
        sim.player.adsBlend = 1;
        sim.player.fireCooldownSec = 0;
        sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
      }
      const boss = sim.enemies.find((e) => e.kind === "slob-boss");
      expect(boss?.emergeDurationSec).toBeCloseTo(1.35, 3);
      expect(boss?.emergeSec ?? 0).toBeGreaterThan(1.0);
    }
  });

  it("simulates lingering ground fire patches with silent DoT, caps, and wall-respecting flamethrower/explosive triggers", () => {
    const sim = new SludgeSquadSimulation("strike", 502);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];

    // 1. Direct spawnGroundFirePatch deals silent DoT without clobbering active CRIT hitmarker
    sim.spawnHordeAround(0, -50, 1, false);
    const victim = sim.enemies[0];
    expect(victim).toBeDefined();
    if (victim) {
      victim.x = 0;
      victim.z = -50;
      victim.hp = 80;
      victim.hitFlashSec = 0;
      sim.spawnGroundFirePatch(0, -50, 2.5, 4.0);
      expect(sim.groundFirePatches.length).toBe(1);
      sim.player.hitMarkerSec = 0.16;
      sim.player.hitMarkerCrit = true;
      sim.player.hitMarkerKind = "crit";

      const events = sim.step(FIXED_DT, emptyInput());
      expect(events.some((e) => e.type === "enemy-hit")).toBe(false);
      expect(victim.hp).toBeLessThan(80);
      expect(victim.burnSec).toBeGreaterThanOrEqual(2.4);
      expect(victim.hitFlashSec).toBe(0);
      expect(sim.player.hitMarkerCrit).toBe(true);
      expect(sim.player.hitMarkerKind).toBe("crit");
    }

    // 2. Cap at 10 patches and expire after TTL
    for (let i = 0; i < 14; i += 1) {
      sim.spawnGroundFirePatch(-4 + i * 0.6, -50, 2.0, 2.0);
    }
    expect(sim.groundFirePatches.length).toBe(10);
    stepFrames(sim, 25, emptyInput(), 0.1);
    expect(sim.groundFirePatches.length).toBe(0);

    // 3. Flamethrower ground skim, Strike Fireball, Explosive Barrel, and Frag Grenade all spawn fire patches
    sim.setActiveWeapon("flamethrower");
    sim.setPlayerPose(0, -58, 0, 0.2);
    sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect(sim.groundFirePatches.length).toBeGreaterThanOrEqual(1);

    sim.groundFirePatches = [];
    sim.setPlayerPose(0, -60, 0, 0.35);
    sim.step(FIXED_DT, emptyInput({ skillPressed: true }));
    stepFrames(sim, 60, emptyInput());
    expect(sim.groundFirePatches.length).toBeGreaterThanOrEqual(1);

    sim.groundFirePatches = [];
    sim.setPlayerPose(-16, -28, 0, 0.08);
    sim.setActiveWeapon("assault-rifle");
    stepFrames(sim, 8, emptyInput({ fireHeld: true, adsHeld: true }));
    expect(sim.groundFirePatches.length).toBeGreaterThanOrEqual(1);

    sim.groundFirePatches = [];
    sim.setPlayerPose(0, -60, 0, 0.35);
    throwAndRelease(sim);
    stepFrames(sim, 140, emptyInput());
    expect(sim.groundFirePatches.length).toBeGreaterThanOrEqual(1);
  });

  it("classifies bullet surface impacts (flesh, sludge, metal, mud) with normals and respects ring-buffer cap", () => {
    const sim = new SludgeSquadSimulation("strike", 503);
    sim.startMission();
    sim.enemies = [];
    sim.bulletImpacts = [];
    sim.player.adsBlend = 1;

    // 1. Flesh impact on zombie
    sim.setPlayerPose(0, -60, 0, 0.05);
    sim.spawnHordeAround(0, -52, 1, false);
    const z = sim.enemies[0];
    if (z) {
      z.x = 0;
      z.z = -52;
      z.hp = 200;
    }
    sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
    expect(sim.bulletImpacts.at(-1)?.surface).toBe("flesh");

    // 2. Metal impact on closed Blast Gate
    sim.enemies = [];
    sim.bulletImpacts = [];
    sim.setPlayerPose(0, 4, 0, 0);
    sim.player.fireCooldownSec = 0;
    sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
    expect(sim.bulletImpacts.at(-1)?.surface).toBe("metal");

    // 3. Sludge impact on marsh mud terrain & on Sludge Nest
    sim.bulletImpacts = [];
    sim.setPlayerPose(-12, -26, 0, 0.45);
    sim.player.fireCooldownSec = 0;
    sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
    const mudSludgeImpact = sim.bulletImpacts.at(-1);
    expect(mudSludgeImpact?.surface).toBe("sludge");
    expect(
      Math.hypot(mudSludgeImpact?.nx ?? 0, mudSludgeImpact?.ny ?? 0, mudSludgeImpact?.nz ?? 0),
    ).toBeCloseTo(1, 3);

    sim.bulletImpacts = [];
    const nest1 = sim.nests[0];
    if (nest1) {
      sim.setPlayerPose(nest1.x, nest1.z - 8, 0, 0);
      sim.player.fireCooldownSec = 0;
      sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
      expect(sim.bulletImpacts.at(-1)?.surface).toBe("sludge");
    }

    // 4. Mud impact on firm terrain outside mud zones
    sim.bulletImpacts = [];
    sim.setPlayerPose(0, -64, 0, 0.48);
    sim.player.fireCooldownSec = 0;
    sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
    expect(sim.bulletImpacts.at(-1)?.surface).toBe("mud");

    // 5. Cap at 24 and expire cleanly
    sim.setActiveWeapon("holo-shotgun");
    for (let i = 0; i < 6; i += 1) {
      sim.player.fireCooldownSec = 0;
      sim.player.ammo["holo-shotgun"].mag = 8;
      sim.triggerDebugShot();
    }
    expect(sim.bulletImpacts.length).toBeLessThanOrEqual(24);
    stepFrames(sim, 6, emptyInput(), 0.1);
    expect(sim.bulletImpacts.length).toBe(0);
  });

  it("drives class skill cast timers, Medic heal dome + healing vignette, Defender barricade pushback + arcs, Operator repair beam, and Boss charge lane", () => {
    // 1. Medic: cast timer 0.42s, 1-tick exact hp===95 invariant, persistent 4.5s heal dome, HoT + sludge purge + healing vignette
    const med = new SludgeSquadSimulation("medic", 504);
    med.startMission();
    med.enemies = [];
    med.setPlayerPose(-5, 56, 0, 0); // inside Zone 4 Sludge Crater, clear of Nest 3!
    med.player.hp = 40;
    med.player.sludgeContamination = 70;
    med.step(FIXED_DT, emptyInput({ skillPressed: true }));
    expect(med.player.hp).toBe(95);
    expect(med.player.sludgeContamination).toBe(0);
    expect(med.player.skillCastDurationSec).toBeCloseTo(0.42, 3);
    expect(med.player.skillCastTimerSec ?? 0).toBeGreaterThan(0.35);
    expect(med.medicHealDome.active).toBe(true);
    expect(med.medicHealDome.radius).toBeCloseTo(7.5, 2);
    const medHudInside = med.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(medHudInside.isHealingVignette).toBe(true);

    // Subsequent ticks inside dome apply gentle HoT and keep sludge purged even in Zone 4 Sludge Crater
    stepFrames(med, 60, emptyInput());
    expect(med.player.hp).toBeGreaterThan(95);
    expect(med.player.sludgeContamination).toBe(0);

    // Moving outside dome disables isHealingVignette and Zone 4 crater coats boots in obsidian sludge
    med.setPlayerPose(6, 56, 0, 0);
    const medHudOutside = med.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(medHudOutside.isHealingVignette).toBe(false);
    stepFrames(med, 60, emptyInput());
    expect(
      med.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).sludgeCoating ?? 0,
    ).toBeGreaterThan(0.05);

    // 2. Defender: Shock Barricade physically blocks regular zombies & fires #7CF6FF arcs
    const def = new SludgeSquadSimulation("defender", 505);
    def.startMission();
    def.godMode = true;
    def.enemies = [];
    def.setPlayerPose(0, -60, 0, 0);
    def.step(FIXED_DT, emptyInput({ skillPressed: true }));
    expect(def.barricade.active).toBe(true);
    expect(def.player.skillCastTimerSec ?? 0).toBeGreaterThan(0.35);
    def.spawnHordeAround(0, def.barricade.z + 1.2, 1, false);
    const blocked = def.enemies[0];
    expect(blocked).toBeDefined();
    if (blocked) {
      blocked.x = def.barricade.x;
      blocked.z = def.barricade.z + 1.1;
      blocked.hp = 400;
      def.tracers = [];
      let sawBarricadeArc = false;
      for (let i = 0; i < 45; i += 1) {
        def.step(FIXED_DT, emptyInput());
        if (def.tracers.some((t) => t.colorHex === "#7CF6FF")) {
          sawBarricadeArc = true;
        }
      }
      // Zombie cannot walk through the barricade plane toward player at z=-60
      expect(blocked.z).toBeGreaterThanOrEqual(def.barricade.z + 0.425 + blocked.radius - 0.08);
      expect(sawBarricadeArc).toBe(true);
    }

    // 3. Operator: Drone repair beam active within 34m when Maverick damaged, off when >34m or full armor
    const op = new SludgeSquadSimulation("operator", 506);
    op.startMission();
    op.enemies = [];
    op.setVehiclePose(0, -56, 0, 0);
    op.setPlayerPose(0, -60, 0, 0);
    op.vehicle.armor = 40;
    op.step(FIXED_DT, emptyInput({ skillPressed: true }));
    expect(op.player.skillCastTimerSec ?? 0).toBeGreaterThan(0.35);
    expect(op.droneRepairBeam.active).toBe(true);
    expect(op.droneRepairBeam.toX).toBeCloseTo(op.vehicle.x, 3);
    expect(op.droneRepairBeam.toZ).toBeCloseTo(op.vehicle.z, 3);

    // Move Maverick far away (>34m): visual beam turns off while passive repair stays functional
    op.setVehiclePose(0, -10, 0, 0);
    const armorBeforeFar = op.vehicle.armor;
    op.step(FIXED_DT, emptyInput());
    expect(op.droneRepairBeam.active).toBe(false);
    expect(op.vehicle.armor).toBeGreaterThan(armorBeforeFar);

    // 4. Slob Boss: triggerBossCharge populates bossChargeLane through windup & rush, clears after
    const bossSim = new SludgeSquadSimulation("strike", 507);
    bossSim.startMission();
    bossSim.godMode = true;
    bossSim.enemies = [];
    bossSim.setPlayerPose(0, 44, 0, 0);
    bossSim.spawnSlobBossAt(0, 62);
    bossSim.triggerBossCharge();
    expect(bossSim.bossChargeLane.active).toBe(true);
    expect(bossSim.bossChargeLane.length).toBe(18);
    expect(bossSim.bossChargeLane.width).toBeCloseTo(3.8, 3);
    expect(bossSim.bossChargeLane.dirZ).toBeLessThan(-0.9);
    // Advance into rush phase -> progress increases above 0.55
    stepFrames(bossSim, 60, emptyInput());
    expect(bossSim.bossChargeLane.active).toBe(true);
    expect(bossSim.bossChargeLane.progress).toBeGreaterThan(0.55);
    // Advance past rush into recover -> charge lane turns off
    stepFrames(bossSim, 110, emptyInput());
    expect(bossSim.bossChargeLane.active).toBe(false);
  });

  it("tracks alternating melee cleave, hitstop, dismemberment, HMG barrel recoil, braking, EMP return, kill-confirm hitmarkers, and killfeed", () => {
    const sim = new SludgeSquadSimulation("strike", 508);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];
    sim.setPlayerPose(0, -60, 0, 0);

    // 1. Alternating Wonderboy bat cleave & hitstop + dismemberment on lethal melee
    expect(sim.player.meleeSwingIndex).toBe(0);
    sim.spawnHordeAround(0, -58, 1, false);
    const m1 = sim.enemies[0];
    if (m1) {
      m1.x = 0;
      m1.z = -58;
      m1.hp = 40;
    }
    sim.step(FIXED_DT, emptyInput({ meleePressed: true }));
    expect(sim.player.meleeSwingIndex).toBe(1);
    expect(sim.player.meleeHitstopSec ?? 0).toBeGreaterThan(0);
    expect(m1?.alive).toBe(false);
    expect((m1?.dismemberMask ?? 0) & 6).toBeGreaterThan(0);
    expect(sim.player.hitMarkerKind).toBe("kill");
    expect(sim.killFeed.at(-1)?.label).toBe("WONDERBOY");

    // Wait for melee cooldown and swing again -> alternates back to 0
    stepFrames(sim, 45, emptyInput());
    expect(sim.player.meleeHitstopSec).toBe(0);
    sim.step(FIXED_DT, emptyInput({ meleePressed: true }));
    expect(sim.player.meleeSwingIndex).toBe(0);

    // 2. Hitmarker kind distinguishes "hit" (body), "crit" (non-lethal headshot), and "kill" (lethal headshot + head dismember bit)
    sim.enemies = [];
    sim.killFeed = [];
    sim.player.meleeSwingSec = 0;
    sim.spawnHordeAround(0, -48, 1, false);
    const target = sim.enemies[0];
    expect(target).toBeDefined();
    if (target) {
      target.x = 0;
      target.z = -48;
      target.hp = 200;

      // Body shot -> "hit"
      sim.setPlayerPose(0, -60, 0, 0.09);
      sim.player.adsBlend = 1;
      sim.player.fireCooldownSec = 0;
      sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
      expect(sim.player.hitMarkerKind).toBe("hit");

      // Non-lethal headshot -> "crit"
      sim.setPlayerPose(0, -60, 0, 0.01);
      sim.player.fireCooldownSec = 0;
      sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
      expect(sim.player.hitMarkerKind).toBe("crit");

      // Lethal headshot -> "kill", headPopped + dismemberMask bit 1, HEADSHOT killfeed
      target.hp = 10;
      sim.player.fireCooldownSec = 0;
      sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
      expect(sim.player.hitMarkerKind).toBe("kill");
      expect(target.headPopped).toBe(true);
      expect(target.dismemberMask & 1).toBe(1);
      const hudKill = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
      expect(hudKill.hitMarkerKind).toBe("kill");
      expect(hudKill.killFeed?.some((k) => k.label === "HEADSHOT" && k.isHeadshot)).toBe(true);
    }

    // 3. Killfeed caps at 3 entries and expires after 3.2s
    for (let i = 0; i < 5; i += 1) {
      sim.enemies = [];
      sim.spawnHordeAround(0, -52, 1, false);
      const kTarget = sim.enemies[0];
      if (kTarget) {
        kTarget.x = 0;
        kTarget.z = -52;
        kTarget.hp = 5;
        sim.setPlayerPose(0, -60, 0, 0.06);
        sim.player.adsBlend = 1;
        sim.player.fireCooldownSec = 0;
        sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
      }
    }
    expect(sim.killFeed.length).toBe(3);
    stepFrames(sim, 35, emptyInput(), 0.1);
    expect(sim.killFeed.length).toBe(0);

    // 4. Maverick roof HMG alternating turretRecoilLeft / turretRecoilRight, braking flag, and public triggerVehicleEmp()
    sim.setInVehicle(true);
    sim.setVehiclePose(0, -50, 0, 0);
    sim.vehicle.turretRecoilLeft = 0;
    sim.vehicle.turretRecoilRight = 0;
    sim.debugFireVehicleTurret();
    const firstRight = sim.vehicle.turretRecoilRight;
    const firstLeft = sim.vehicle.turretRecoilLeft;
    expect(firstRight === 1 || firstLeft === 1).toBe(true);
    sim.debugFireVehicleTurret();
    expect(sim.vehicle.turretRecoilLeft).toBe(1);
    expect(sim.vehicle.turretRecoilRight).toBe(1);
    stepFrames(sim, 12, emptyInput());
    expect(sim.vehicle.turretRecoilLeft).toBe(0);
    expect(sim.vehicle.turretRecoilRight).toBe(0);

    // Braking flag on reverse/brake input, false when cruising forward
    sim.step(FIXED_DT, emptyInput({ moveY: 1 }));
    expect(sim.vehicle.braking).toBe(true);
    stepFrames(sim, 20, emptyInput({ moveY: -1 }));
    expect(sim.vehicle.braking).toBe(false);

    // Public triggerVehicleEmp returns true when ready and false while on cooldown
    sim.vehicle.empCooldownSec = 0;
    expect(sim.triggerVehicleEmp()).toBe(true);
    expect(sim.triggerVehicleEmp()).toBe(false);
  });

  it("re-clamps zombies against arena bounds and solid colliders after Defender barricade pushback, blocks 0-HP Medic heal ticks, and clears boss emergence on reposition", () => {
    // 1. Defender barricade deployed right beside the arena perimeter wall with two zombies wedged between them
    const sim = new SludgeSquadSimulation("defender", 509);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];

    const edge = sim.world.arenaHalfExtent;
    // Place Defender facing east (+X, yaw = Math.PI / 2) so barricade deploys at x ≈ edge - 1.2
    sim.setPlayerPose(edge - 4.7, -20, Math.PI / 2, 0);
    sim.step(FIXED_DT, emptyInput({ skillPressed: true }));
    expect(sim.barricade.active).toBe(true);

    // Wedge two zombies directly between the barricade and the east perimeter boundary so both
    // movement pushback and pairwise separation pushback collide with the barricade OBB
    sim.spawnHordeAround(edge - 0.6, -20, 2, false);
    expect(sim.enemies.length).toBe(2);
    const zA = sim.enemies[0];
    const zB = sim.enemies[1];
    expect(zA).toBeDefined();
    expect(zB).toBeDefined();
    if (zA && zB) {
      zA.hp = 500;
      zB.hp = 500;
      zA.x = sim.barricade.x + 0.2;
      zA.z = sim.barricade.z;
      zB.x = sim.barricade.x + 0.35;
      zB.z = sim.barricade.z + 0.2;

      for (let i = 0; i < 30; i += 1) {
        sim.step(FIXED_DT, emptyInput());
        for (const z of [zA, zB]) {
          expect(Math.abs(z.x)).toBeLessThanOrEqual(edge - z.radius + 1e-6);
          expect(Math.abs(z.z)).toBeLessThanOrEqual(edge - z.radius + 1e-6);
          const worldCheck = resolveCircleWorldCollisions(
            sim.world,
            sim.blastGateOpen,
            z.x,
            z.z,
            z.radius,
          );
          expect(worldCheck.collided).toBe(false);
        }
      }
    }

    // 2. Barricade wedged next to the sealed Blast Gate collider cannot push a zombie inside or past the gate
    const gateCollider = sim.world.colliders.find((c) => c.id === "blast-gate");
    expect(gateCollider).toBeDefined();
    if (gateCollider) {
      const gateSim = new SludgeSquadSimulation("defender", 510);
      gateSim.startMission();
      gateSim.godMode = true;
      gateSim.blastGateOpen = false;
      gateSim.enemies = [];
      const gateCenterX = (gateCollider.minX + gateCollider.maxX) * 0.5;
      const gateFrontZ = gateCollider.minZ;
      gateSim.setPlayerPose(gateCenterX, gateFrontZ - 4.7, 0, 0);
      gateSim.step(FIXED_DT, emptyInput({ skillPressed: true }));
      expect(gateSim.barricade.active).toBe(true);

      gateSim.spawnHordeAround(gateCenterX, gateFrontZ - 0.5, 1, false);
      const wedged = gateSim.enemies[0];
      expect(wedged).toBeDefined();
      if (wedged) {
        wedged.hp = 500;
        wedged.x = gateSim.barricade.x;
        wedged.z = gateSim.barricade.z + 0.25;
        for (let i = 0; i < 20; i += 1) {
          gateSim.step(FIXED_DT, emptyInput());
          expect(wedged.z).toBeLessThanOrEqual(gateFrontZ - wedged.radius + 1e-4);
          const check = resolveCircleWorldCollisions(
            gateSim.world,
            gateSim.blastGateOpen,
            wedged.x,
            wedged.z,
            wedged.radius,
          );
          expect(check.collided).toBe(false);
        }
      }
    }

    // 3. Medic heal dome never heals a 0-HP (dead) player
    const med = new SludgeSquadSimulation("medic", 511);
    med.startMission();
    med.enemies = [];
    med.setPlayerPose(0, -60, 0, 0);
    med.player.hp = 50;
    med.step(FIXED_DT, emptyInput({ skillPressed: true }));
    expect(med.medicHealDome.active).toBe(true);
    med.player.hp = 0;
    med.step(FIXED_DT, emptyInput());
    expect(med.player.hp).toBe(0);

    // 4. Repositioning an existing Slob Boss via spawnSlobBossAt clears lingering emergence timers
    const bossSim = new SludgeSquadSimulation("strike", 512);
    bossSim.startMission();
    bossSim.enemies = [];
    bossSim.spawnSlobBossAt(0, 62, 1.5);
    const boss = bossSim.enemies.find((e) => e.kind === "slob-boss" && e.alive);
    expect(boss).toBeDefined();
    expect(boss?.emergeSec).toBeGreaterThan(0);
    expect(boss?.emergeDurationSec).toBeCloseTo(1.5, 3);
    bossSim.spawnSlobBossAt(4, 66);
    expect(boss?.emergeSec).toBe(0);
    expect(boss?.emergeDurationSec).toBe(0);
  });

  it("simulates Goon Crystal Brute armor, crown crits, telegraphed ground-pound slam, rewards, and gated spawning", () => {
    const sim = new SludgeSquadSimulation("operator", 601);
    sim.startMission("operator", "sludge-valley");
    sim.enemies = [];
    sim.setPlayerPose(0, -60, 0, 0);

    // 1. Default spawnGoon() spawns 10m ahead of player with GOON_MAX_HP & brute dimensions
    const defaultGoon = sim.spawnGoon();
    expect(defaultGoon.kind).toBe("goon");
    expect(defaultGoon.hp).toBe(GOON_MAX_HP);
    expect(defaultGoon.height).toBeCloseTo(2.35, 3);
    expect(defaultGoon.radius).toBeCloseTo(0.92, 3);
    expect(defaultGoon.z).toBeCloseTo(-50, 1);

    // 2. Armored body shot (0.78x) vs glowing Crystal Crown weak-spot headshot crit (2.4x)
    sim.enemies = [];
    sim.squadmates = [];
    const goon = sim.spawnGoonAt(0, -52);
    goon.x = 0;
    goon.z = -52;
    goon.y = sampleTerrainHeight(goon.x, goon.z);
    const baseArDmg = WEAPON_SPECS["assault-rifle"].damage;

    // Body shot (localY ~ 1.1m < 2.35 * 0.72)
    sim.setPlayerPose(0, -60, 0, 0.08);
    sim.player.adsBlend = 1;
    sim.player.fireCooldownSec = 0;
    const hpBeforeBody = goon.hp;
    sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
    const bodyDmg = hpBeforeBody - goon.hp;
    expect(bodyDmg).toBeCloseTo(baseArDmg * GOON_BODY_ARMOR_MULT, 2);
    expect(sim.player.hitMarkerCrit).toBe(false);
    expect(sim.bloodBursts.some((b) => b.kind === "molten")).toBe(true);

    // Crystal Crown weak-spot headshot (localY ~ 2.0m >= 2.35 * 0.72 = 1.692m)
    goon.x = 0;
    goon.z = -52;
    sim.setPlayerPose(0, -60, 0, -0.04);
    sim.player.adsBlend = 1;
    sim.player.fireCooldownSec = 0;
    const hpBeforeCrown = goon.hp;
    sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
    const crownDmg = hpBeforeCrown - goon.hp;
    expect(crownDmg).toBeCloseTo(baseArDmg * GOON_CROWN_CRIT_MULT, 2);
    expect(sim.player.hitMarkerCrit).toBe(true);

    // 3. Telegraphed Goon ground-pound slam (windup vocal -> slam impact VFX/event/damage -> recover -> none)
    sim.enemies = [];
    const slamGoon = sim.spawnGoonAt(0, -56);
    slamGoon.x = 0;
    slamGoon.z = -56.5;
    slamGoon.attackCooldownSec = 0;
    sim.setPlayerPose(0, -60, 0, 0);
    sim.player.hp = 100;
    const hpBeforeSlam = sim.player.hp;
    let sawWindupVocal = false;
    let sawWindupState = false;
    let sawSlamEvent = false;
    let sawRecoverState = false;
    for (let i = 0; i < 120; i += 1) {
      const evs = sim.step(FIXED_DT, emptyInput());
      if (
        evs.some(
          (e) =>
            e.type === "zombie-vocal" &&
            e.kind === "goon" &&
            typeof e.x === "number" &&
            typeof e.z === "number",
        )
      ) {
        sawWindupVocal = true;
      }
      if (slamGoon.bossAttackKind === "goon-slam-windup") {
        sawWindupState = true;
      }
      if (
        evs.some(
          (e) =>
            e.type === "boss-attack" &&
            e.kind === "goon-slam" &&
            typeof e.x === "number" &&
            typeof e.z === "number",
        )
      ) {
        sawSlamEvent = true;
      }
      if (slamGoon.bossAttackKind === "goon-slam-recover") {
        sawRecoverState = true;
      }
      if (sawRecoverState && slamGoon.bossAttackKind === "none") {
        break;
      }
    }
    expect(sawWindupVocal).toBe(true);
    expect(sawWindupState).toBe(true);
    expect(sawSlamEvent).toBe(true);
    expect(sawRecoverState).toBe(true);
    expect(slamGoon.bossAttackKind).toBe("none");
    expect(sim.player.hp).toBeLessThanOrEqual(hpBeforeSlam - 28);
    expect(sim.explosions.some((ex) => ex.colorHex === "#FF5418")).toBe(true);

    // 4. Lethal crown kill grants GOON CRUSHED killfeed (220 pts), headPopped, and +180 bonus score
    sim.stats.kills = 5;
    const scoreBeforeKill = sim.computeScoreAndRank().score;
    slamGoon.x = 0;
    slamGoon.z = -52;
    slamGoon.hp = 15;
    sim.setPlayerPose(0, -60, 0, -0.04);
    sim.player.adsBlend = 1;
    sim.player.fireCooldownSec = 0;
    sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
    expect(slamGoon.alive).toBe(false);
    expect(slamGoon.headPopped).toBe(true);
    expect(
      sim.killFeed.some((k) => k.label === "GOON CRUSHED" && k.points === 220 && k.isHeadshot),
    ).toBe(true);
    expect(sim.computeScoreAndRank().score - scoreBeforeKill).toBeGreaterThanOrEqual(240);

    // 5. Natural spawning gated to late Nests (1+ destroyed), OP 02 Red Tide, or Extraction, capped at MAX_ACTIVE_GOONS
    const earlySim = new SludgeSquadSimulation("strike", 602);
    earlySim.startMission("strike", "sludge-valley");
    earlySim.enemies = [];
    earlySim.spawnHordeAround(0, -30, 30, true);
    expect(earlySim.enemies.some((e) => e.kind === "goon")).toBe(false);

    const lateSim = new SludgeSquadSimulation("strike", 603);
    lateSim.startMission("strike", "red-tide");
    lateSim.enemies = [];
    lateSim.spawnHordeAround(0, -30, 30, true);
    const redTideGoons = lateSim.enemies.filter((e) => e.kind === "goon" && e.alive);
    expect(redTideGoons.length).toBeGreaterThanOrEqual(1);
    expect(redTideGoons.length).toBeLessThanOrEqual(MAX_ACTIVE_GOONS);

    const extractSim = new SludgeSquadSimulation("strike", 604);
    extractSim.startMission("strike", "sludge-valley");
    extractSim.triggerExtractionPhase();
    extractSim.enemies = [];
    extractSim.spawnHordeAround(0, 66, 30, true);
    const extractGoons = extractSim.enemies.filter((e) => e.kind === "goon" && e.alive);
    expect(extractGoons.length).toBeGreaterThanOrEqual(1);
    expect(extractGoons.length).toBeLessThanOrEqual(MAX_ACTIVE_GOONS);
  });

  it("executes Slob Boss Sludge Artillery mortar volley, HUD telegraph, splash puddles, and Maverick/kiting triggers", () => {
    const sim = new SludgeSquadSimulation("strike", 610);
    sim.startMission();
    sim.enemies = [];
    sim.spawnSlobBossAt(0, 74);
    sim.setPlayerPose(0, 54, 0, 0);

    // 1. triggerBossArtillery() stages windup & exposes bossTelegraph === "artillery"
    sim.triggerBossArtillery();
    const boss = sim.enemies.find((e) => e.kind === "slob-boss");
    expect(boss?.bossAttackKind).toBe("artillery-windup");
    const hudWindup = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(hudWindup.bossTelegraph).toBe("artillery");

    // Stepping past windup launches 3 parabolic sludge-artillery globs & enters artillery-recover
    stepFrames(sim, 65, emptyInput());
    const launched = sim.projectiles.filter((p) => p.kind === "sludge-artillery");
    expect(launched.length).toBe(3);
    expect(launched.every((p) => p.vy > 0)).toBe(true);
    expect(boss?.bossAttackKind).toBe("artillery-recover");

    // Step until all 3 globs impact -> spawns crimson #C81428 explosion VFX & 3.1m puddles + damages/contaminates player
    sim.player.hp = 100;
    sim.player.sludgeContamination = 0;
    const hpBefore = sim.player.hp;
    stepFrames(sim, 160, emptyInput());
    expect(sim.projectiles.filter((p) => p.kind === "sludge-artillery")).toHaveLength(0);
    expect(sim.acidPuddles.some((p) => p.radius >= 3.0)).toBe(true);
    expect(sim.explosions.some((ex) => ex.colorHex === "#C81428")).toBe(true);
    expect(sim.player.hp).toBeLessThan(hpBefore);
    expect(sim.player.sludgeContamination).toBeGreaterThanOrEqual(26);

    // 2. triggerBossArtillery(true) immediately launches 3 globs mid-flight
    sim.projectiles = [];
    sim.triggerBossArtillery(true);
    expect(sim.projectiles.filter((p) => p.kind === "sludge-artillery")).toHaveLength(3);
    expect(boss?.bossAttackKind).toBe("artillery-recover");

    // 3. Natural trigger when player stays in Maverick at > 8.5m -> emits spatial artillery-launch & damages vehicle on splash
    const vehSim = new SludgeSquadSimulation("strike", 611);
    vehSim.startMission();
    vehSim.enemies = [];
    vehSim.spawnSlobBossAt(0, 74);
    vehSim.setVehiclePose(0, 38, 0, 0);
    vehSim.setInVehicle(true);
    const armorBefore = vehSim.vehicle.armor;
    let sawArtilleryLaunch = false;
    for (let i = 0; i < 620; i += 1) {
      const evs = vehSim.step(FIXED_DT, emptyInput());
      if (
        evs.some(
          (e) =>
            e.type === "boss-attack" &&
            e.kind === "artillery-launch" &&
            typeof e.x === "number" &&
            typeof e.z === "number",
        )
      ) {
        sawArtilleryLaunch = true;
      }
      if (sawArtilleryLaunch && vehSim.vehicle.armor < armorBefore) {
        break;
      }
    }
    expect(sawArtilleryLaunch).toBe(true);
    expect(vehSim.vehicle.armor).toBeLessThan(armorBefore);

    // 4. Max-range perimeter volley computes horizSpeed from clamped (aimX, aimZ) minus muzzle offset so globs land accurately inside bounds
    const edgeSim = new SludgeSquadSimulation("strike", 612);
    edgeSim.startMission();
    edgeSim.enemies = [];
    const edgeBound = edgeSim.world.arenaHalfExtent - 1.5;
    edgeSim.spawnSlobBossAt(edgeBound - 6, 40);
    edgeSim.setPlayerPose(edgeBound - 1, 40, 0, 0);
    edgeSim.triggerBossArtillery(true);
    const edgeGlobs = edgeSim.projectiles.filter((p) => p.kind === "sludge-artillery");
    expect(edgeGlobs).toHaveLength(3);
    // Clamped aimX is edgeBound while boss sits at edgeBound - 6 -> horizontal travel <= ~6.5m (not unclamped 7.5m min targetDist!)
    for (const glob of edgeGlobs) {
      const horizSpeed = Math.hypot(glob.vx, glob.vz);
      expect(horizSpeed).toBeLessThan(4.5);
    }
    edgeSim.acidPuddles = [];
    stepFrames(edgeSim, 180, emptyInput());
    expect(edgeSim.projectiles.filter((p) => p.kind === "sludge-artillery")).toHaveLength(0);
    expect(edgeSim.acidPuddles.length).toBe(3);
    for (const puddle of edgeSim.acidPuddles) {
      expect(Math.abs(puddle.x)).toBeLessThanOrEqual(edgeBound + 0.35);
      expect(Math.abs(puddle.z)).toBeLessThanOrEqual(edgeBound + 0.35);
    }
  });

  it("amplifies weapon, crit, flamethrower, melee, drone, and turret damage inside Floodlight Generator radius", () => {
    const sim = new SludgeSquadSimulation("operator", 620);
    sim.startMission();
    sim.godMode = true;
    sim.openBlastGate();
    sim.enemies = [];

    const floodSlot = sim.fortifications.find((f) => f.kind === "floodlight-generator");
    expect(floodSlot).toBeDefined();
    if (!floodSlot) return;
    expect(floodSlot.cost).toBe(1);
    expect(sim.isIlluminatedByFloodlight(floodSlot.x, floodSlot.z)).toBe(false);

    // Build floodlight via hold-interact using starting 1 Spare Part
    sim.setPlayerPose(floodSlot.x, floodSlot.z - 1.5, 0, 0);
    const buildEvents = holdInteract(sim, 0.7);
    expect(floodSlot.built).toBe(true);
    expect(
      buildEvents.some(
        (e) => e.type === "fortification-built" && e.kind === "floodlight-generator",
      ),
    ).toBe(true);
    expect(sim.isIlluminatedByFloodlight(floodSlot.x + 2, floodSlot.z)).toBe(true);
    expect(sim.isIlluminatedByFloodlight(floodSlot.x + FLOODLIGHT_RADIUS + 1.5, floodSlot.z)).toBe(
      false,
    );

    // Floodlight ticks activeSec with flashSec === 0 and emits no tracers of its own
    sim.tracers = [];
    stepFrames(sim, 10, emptyInput());
    expect(floodSlot.activeSec).toBeGreaterThan(0);
    expect(floodSlot.flashSec).toBe(0);
    expect(sim.tracers).toHaveLength(0);

    // Compare AR non-crit & crit damage inside vs outside the 12m floodlight radius
    const baseArDmg = WEAPON_SPECS["assault-rifle"].damage;

    // Outside radius (unlit)
    sim.enemies = [];
    sim.squadmates = [];
    sim.spawnHordeAround(floodSlot.x + 20, floodSlot.z, 1, false);
    const unlit = sim.enemies[0];
    expect(unlit).toBeDefined();
    if (unlit) {
      unlit.x = floodSlot.x;
      unlit.z = floodSlot.z + 20;
      unlit.y = sampleTerrainHeight(unlit.x, unlit.z);
      unlit.hp = 500;
      const drop = sampleTerrainHeight(unlit.x, unlit.z - 8) - unlit.y;
      sim.setPlayerPose(unlit.x, unlit.z - 8, 0, 0.08 + Math.atan2(drop, 8));
      sim.player.adsBlend = 1;
      sim.player.fireCooldownSec = 0;
      sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
      expect(500 - unlit.hp).toBeCloseTo(baseArDmg, 2);
    }

    // Inside radius (lit): +15% non-crit and +15% * +15% crit amplification
    sim.enemies = [];
    sim.spawnHordeAround(floodSlot.x + 2, floodSlot.z, 1, false);
    const lit = sim.enemies[0];
    expect(lit).toBeDefined();
    if (lit) {
      lit.x = floodSlot.x + 2;
      lit.z = floodSlot.z;
      lit.y = sampleTerrainHeight(lit.x, lit.z);
      lit.hp = 500;
      sim.setPlayerPose(lit.x, lit.z - 8, 0, 0);
      const eyeY = sim.player.y + PLAYER_EYE_HEIGHT;
      const bodyPitch = Math.atan2(eyeY - (lit.y + lit.height * 0.45), 8);
      const headPitch = Math.atan2(eyeY - (lit.y + lit.height * 0.86), 8);

      sim.setPlayerPose(lit.x, lit.z - 8, 0, bodyPitch);
      sim.player.adsBlend = 1;
      sim.player.fireCooldownSec = 0;
      sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
      const litBodyDmg = 500 - lit.hp;
      expect(litBodyDmg).toBeCloseTo(baseArDmg * FLOODLIGHT_DAMAGE_MULT, 2);

      // Headshot crit inside floodlight zone
      lit.x = floodSlot.x + 2;
      lit.z = floodSlot.z;
      lit.y = sampleTerrainHeight(lit.x, lit.z);
      lit.hp = 500;
      sim.setPlayerPose(lit.x, lit.z - 8, 0, headPitch);
      sim.player.adsBlend = 1;
      sim.player.fireCooldownSec = 0;
      sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
      const litCritDmg = 500 - lit.hp;
      expect(litCritDmg).toBeCloseTo(
        baseArDmg * 2.5 * FLOODLIGHT_DAMAGE_MULT * FLOODLIGHT_CRIT_AMP_MULT,
        2,
      );

      // Melee swing inside floodlight zone gets +15% damage
      lit.x = floodSlot.x + 2;
      lit.z = floodSlot.z;
      lit.hp = 500;
      sim.setPlayerPose(lit.x, lit.z - 1.8, 0, 0);
      sim.player.meleeCooldownSec = 0;
      sim.step(FIXED_DT, emptyInput({ meleePressed: true }));
      expect(500 - lit.hp).toBeCloseTo(65 * FLOODLIGHT_DAMAGE_MULT, 2);
    }
  });

  it("tracks 3-pip regenerating melee stamina, rapid vs exhausted cleave cadence, and HUD snapshot exposure", () => {
    const sim = new SludgeSquadSimulation("strike", 630);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];

    expect(sim.player.meleeStamina).toBe(MELEE_MAX_STAMINA);
    expect(sim.player.maxMeleeStamina).toBe(MELEE_MAX_STAMINA);
    const hud0 = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(hud0.meleeStamina).toBe(MELEE_MAX_STAMINA);
    expect(hud0.maxMeleeStamina).toBe(MELEE_MAX_STAMINA);

    // 3 rapid cleaves consume 3 -> 2 -> 1 -> 0 pips with 0.48s fresh cooldown each
    for (let swing = 1; swing <= 3; swing += 1) {
      sim.step(FIXED_DT, emptyInput({ meleePressed: true }));
      expect(sim.player.meleeStamina).toBe(MELEE_MAX_STAMINA - swing);
      expect(sim.player.meleeCooldownSec).toBeCloseTo(MELEE_COOLDOWN_FRESH_SEC, 4);
      expect(sim.player.meleeStaminaRegenDelaySec).toBeCloseTo(MELEE_STAMINA_REGEN_DELAY_SEC, 4);
      // Wait just long enough for 0.48s fresh cooldown (< 0.65s regen delay)
      stepFrames(sim, Math.ceil(MELEE_COOLDOWN_FRESH_SEC / FIXED_DT), emptyInput());
    }
    expect(sim.player.meleeStamina).toBe(0);

    // 4th cleave at 0 pips triggers exhausted 0.82s cooldown
    sim.step(FIXED_DT, emptyInput({ meleePressed: true }));
    expect(sim.player.meleeStamina).toBe(0);
    expect(sim.player.meleeCooldownSec).toBeCloseTo(MELEE_COOLDOWN_EXHAUSTED_SEC, 4);

    // Stamina stays at 0 during the 0.65s regen delay, then regenerates smoothly to 3 pips
    stepFrames(sim, Math.floor((MELEE_STAMINA_REGEN_DELAY_SEC - 0.05) / FIXED_DT), emptyInput());
    expect(sim.player.meleeStamina).toBe(0);
    stepFrames(sim, 60, emptyInput());
    expect(sim.player.meleeStamina).toBeGreaterThan(0.5);
    expect(sim.player.meleeStamina).toBeLessThan(MELEE_MAX_STAMINA);
    const hudMid = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(hudMid.meleeStamina).toBeCloseTo(sim.player.meleeStamina, 4);

    stepFrames(sim, 180, emptyInput());
    expect(sim.player.meleeStamina).toBe(MELEE_MAX_STAMINA);
  });

  it("emits weapon-swap, surface-aware footstep cadence, sludge-emerge, and spatial turret/vocal events without spam", () => {
    const sim = new SludgeSquadSimulation("strike", 640);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];

    // 1. weapon-swap emitted on cycle / select, ignored on same weapon
    const swapEvs = sim.step(FIXED_DT, emptyInput({ selectWeapon: "holo-shotgun" }));
    expect(swapEvs.some((e) => e.type === "weapon-swap" && e.weapon === "holo-shotgun")).toBe(true);
    const noopSwapEvs = sim.step(FIXED_DT, emptyInput({ selectWeapon: "holo-shotgun" }));
    expect(noopSwapEvs.some((e) => e.type === "weapon-swap")).toBe(false);

    // 2. Concrete footstep cadence when grounded & moving on Outpost concrete; zero footsteps while idle or airborne
    sim.setPlayerPose(0, -68, 0, 0);
    sim.resetVisualPhase();
    const idleEvs = stepFrames(sim, 40, emptyInput());
    expect(idleEvs.some((e) => e.type === "footstep")).toBe(false);

    const concreteWalkEvs = stepFrames(sim, 45, emptyInput({ moveY: -1 }));
    const concreteSteps = concreteWalkEvs.filter((e) => e.type === "footstep");
    expect(concreteSteps.length).toBeGreaterThanOrEqual(1);
    expect(concreteSteps.length).toBeLessThanOrEqual(3);
    expect(concreteSteps.every((e) => e.surface === "concrete")).toBe(true);

    // Airborne jump emits no footsteps while off-ground
    sim.step(FIXED_DT, emptyInput({ jumpPressed: true, moveY: -1 }));
    const airEvs = stepFrames(sim, 10, emptyInput({ moveY: -1 }));
    expect(airEvs.some((e) => e.type === "footstep")).toBe(false);

    // Mud footstep surface when wading inside marsh-west mud zone
    const mudZone = sim.world.mudZones[0];
    expect(mudZone).toBeDefined();
    if (mudZone) {
      sim.setPlayerPose(mudZone.x, mudZone.z, 0, 0);
      sim.resetVisualPhase();
      const mudWalkEvs = stepFrames(sim, 60, emptyInput({ moveY: -1 }));
      const mudSteps = mudWalkEvs.filter((e) => e.type === "footstep");
      expect(mudSteps.length).toBeGreaterThanOrEqual(1);
      expect(mudSteps.every((e) => e.surface === "mud")).toBe(true);
    }

    // 3. sludge-emerge emitted with spatial x/z only when emergeDurationSec > 0
    sim.step(FIXED_DT, emptyInput());
    sim.spawnGoonAt(4, -40, 0);
    const instantEvs = sim.step(FIXED_DT, emptyInput());
    expect(instantEvs.some((e) => e.type === "sludge-emerge")).toBe(false);

    sim.spawnGoonAt(6, -38, 1.2);
    // spawnGoonAt pushes onto pendingEvents immediately before next step clears it; check via spawnHordeAround inside step or trigger
    const emergeSim = new SludgeSquadSimulation("strike", 641);
    emergeSim.startMission();
    emergeSim.godMode = true;
    emergeSim.enemies = [];
    // Trigger nest wave spawn during step() so sludge-emerge is returned from step()
    const nest1 = emergeSim.nests[0];
    if (nest1) {
      emergeSim.setPlayerPose(nest1.x, nest1.z - 12, 0, 0);
      nest1.spawnTimerSec = 0.01;
      const waveEvs = emergeSim.step(FIXED_DT, emptyInput());
      expect(
        waveEvs.some(
          (e) => e.type === "sludge-emerge" && typeof e.x === "number" && typeof e.z === "number",
        ),
      ).toBe(true);
    }

    // 4. Spatial x/z attached on turret-fire (Maverick HMG + Auto-Turret) and zombie-vocal
    sim.openBlastGate();
    const turretSlot = sim.fortifications.find((f) => f.kind === "auto-turret");
    if (turretSlot) {
      sim.buildFortification(turretSlot.id);
      sim.enemies = [];
      sim.spawnHordeAround(turretSlot.x, turretSlot.z + 6, 1, false);
      const tEvs = stepFrames(sim, 5, emptyInput());
      const turretEv = tEvs.find((e) => e.type === "turret-fire");
      expect(turretEv).toBeDefined();
      if (turretEv) {
        expect(turretEv.x).toBeCloseTo(turretSlot.x, 3);
        expect(turretEv.z).toBeCloseTo(turretSlot.z, 3);
      }
    }

    // Vehicle HMG turret spatial coords
    sim.setVehiclePose(0, -50, 0, 0);
    sim.setInVehicle(true);
    sim.vehicle.turretCooldownSec = 0;
    const hmgEvs = sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    const hmgEv = hmgEvs.find((e) => e.type === "turret-fire");
    expect(hmgEv).toBeDefined();
    if (hmgEv) {
      expect(hmgEv.x).toBeCloseTo(sim.vehicle.x, 2);
      expect(hmgEv.z).toBeCloseTo(sim.vehicle.z, 2);
    }
  });

  it("bounces the Maverick off a Goon mini-boss with ram cooldown instead of multi-frame shredding (P2-1)", () => {
    const sim = new SludgeSquadSimulation("strike", 701);
    sim.startMission();
    sim.enemies = [];
    sim.setVehiclePose(0, -42, 0, 14);
    sim.setInVehicle(true);

    const goon = sim.spawnGoonAt(0, -39.5, 0);
    goon.x = 0;
    goon.z = -39.5;
    const hpBefore = goon.hp;
    const armorBefore = sim.vehicle.armor;

    // Frame 1: high-speed impact damages Goon once (130 dmg), bounces Maverick backward, and dents armor
    sim.step(FIXED_DT, emptyInput({ moveY: -1 }));
    expect(goon.alive).toBe(true);
    expect(hpBefore - goon.hp).toBe(130);
    expect(sim.stats.roadkills).toBe(0);
    expect(sim.vehicle.speed).toBeLessThan(0);
    expect(sim.vehicle.armor).toBeLessThan(armorBefore);

    // Even if vehicle speed is immediately restored while overlapping, per-enemy ram cooldown blocks repeat ticks
    sim.vehicle.speed = 16;
    goon.x = sim.vehicle.x;
    goon.z = sim.vehicle.z + 2.0;
    sim.step(FIXED_DT, emptyInput({ moveY: -1 }));
    sim.vehicle.speed = 16;
    goon.x = sim.vehicle.x;
    goon.z = sim.vehicle.z + 2.0;
    sim.step(FIXED_DT, emptyInput({ moveY: -1 }));
    expect(goon.alive).toBe(true);
    expect(hpBefore - goon.hp).toBe(130);

    // After the 0.5s ram invulnerability window expires, a fresh ram deals another single impact
    sim.squadmates = [];
    stepFrames(sim, 32, emptyInput());
    sim.setVehiclePose(0, -42, 0, 16);
    goon.x = 0;
    goon.z = -39.5;
    sim.step(FIXED_DT, emptyInput({ moveY: -1 }));
    expect(goon.alive).toBe(true);
    expect(hpBefore - goon.hp).toBe(260);
  });

  it("does not overwrite dead Goon or Slob Boss attack state after barrel self-kill during slam (P2-2)", () => {
    const sim = new SludgeSquadSimulation("strike", 702);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];

    const barrel1 = sim.barrels[0];
    const barrel2 = sim.barrels[1];
    expect(barrel1).toBeDefined();
    expect(barrel2).toBeDefined();
    if (!barrel1 || !barrel2) return;

    // Goon slam triggers adjacent barrel and dies -> corpse keeps bossAttackKind === "none" & timer === 0
    const goon = sim.spawnGoonAt(barrel1.x, barrel1.z, 0);
    goon.x = barrel1.x;
    goon.z = barrel1.z;
    goon.hp = 20;
    goon.bossAttackKind = "goon-slam-windup";
    goon.bossAttackTimerSec = 0.005;
    sim.step(FIXED_DT, emptyInput());
    expect(goon.alive).toBe(false);
    expect(goon.bossAttackKind).toBe("none");
    expect(goon.bossAttackTimerSec).toBe(0);

    // Slob Boss slam triggers adjacent barrel and dies -> corpse keeps bossAttackKind === "none" & timer === 0
    sim.spawnSlobBossAt(barrel2.x, barrel2.z, 0);
    const boss = sim.enemies.find((e) => e.kind === "slob-boss");
    expect(boss).toBeDefined();
    if (!boss) return;
    boss.x = barrel2.x;
    boss.z = barrel2.z;
    boss.hp = 20;
    boss.bossAttackKind = "slam-windup";
    boss.bossAttackTimerSec = 0.005;
    sim.step(FIXED_DT, emptyInput());
    expect(boss.alive).toBe(false);
    expect(boss.bossAttackKind).toBe("none");
    expect(boss.bossAttackTimerSec).toBe(0);
  });

  it("resolves player defeat before extraction victory when lethal damage lands on the final extraction tick (P2-3)", () => {
    const sim = new SludgeSquadSimulation("strike", 703);
    sim.startMission();
    sim.triggerExtractionPhase();
    sim.enemies = [];

    const ex = sim.world.extractionCenter.x;
    const ez = sim.world.extractionCenter.z;
    sim.setPlayerPose(ex, ez, 0, 0);
    sim.player.hearts = 0;
    sim.player.hp = 1;
    sim.extractionRemainingSec = FIXED_DT * 0.5;

    // Place a zombie right on the player ready to strike on this exact tick
    sim.spawnHordeAround(ex, ez + 1.0, 1, false);
    const killer = sim.enemies[0];
    expect(killer).toBeDefined();
    if (!killer) return;
    killer.x = ex;
    killer.z = ez + 0.8;
    killer.emergeSec = 0;
    killer.attackCooldownSec = 0;

    const events = sim.step(FIXED_DT, emptyInput());
    expect(sim.player.hp).toBe(0);
    expect(sim.mode).toBe("defeat");
    expect(events.some((e) => e.type === "mission-end" && !e.victory)).toBe(true);
    expect(events.some((e) => e.type === "mission-end" && e.victory)).toBe(false);
  });

  it("blocks Wonderboy melee swings through solid concrete walls while preserving open hits and Blast Gate strikes (P2-7)", () => {
    const sim = new SludgeSquadSimulation("strike", 704);
    sim.startMission();
    sim.godMode = true;
    sim.enemies = [];

    // outpost-wall-nw spans x in [-25.4, -5.0], z in [-49.0, -47.6], height 3.6m
    sim.setPlayerPose(-10, -49.6, 0, 0);
    sim.spawnHordeAround(-10, -46.8, 1, false);
    const blockedEnemy = sim.enemies[0];
    const barrel = sim.barrels[0];
    expect(blockedEnemy).toBeDefined();
    expect(barrel).toBeDefined();
    if (!blockedEnemy || !barrel) return;

    blockedEnemy.x = -10;
    blockedEnemy.z = -46.8;
    blockedEnemy.emergeSec = 0;
    const enemyHpBefore = blockedEnemy.hp;
    const placedBarrel = { ...barrel, x: -10, z: -46.8, exploded: false };
    sim.barrels[0] = placedBarrel;

    // Swing into the solid concrete wall -> zero hits, enemy and barrel untouched
    const blockedEvs = sim.step(FIXED_DT, emptyInput({ meleePressed: true }));
    expect(blockedEvs.some((e) => e.type === "melee-swing" && e.hitCount === 0)).toBe(true);
    expect(blockedEnemy.hp).toBe(enemyHpBefore);
    expect(placedBarrel.exploded).toBe(false);

    // Move to the north side of the wall with clear line of sight -> melee hits both enemy & barrel
    sim.setPlayerPose(-10, -44.6, Math.PI, 0);
    sim.player.meleeCooldownSec = 0;
    const clearEvs = sim.step(FIXED_DT, emptyInput({ meleePressed: true }));
    expect(clearEvs.some((e) => e.type === "melee-swing" && e.hitCount >= 2)).toBe(true);
    expect(placedBarrel.exploded).toBe(true);

    // Closed Blast Gate itself remains hittable by melee from the approach side
    const gateHpBefore = sim.blastGateHp;
    sim.setPlayerPose(0, 9.8, 0, 0);
    sim.player.meleeCooldownSec = 0;
    const gateEvs = sim.step(FIXED_DT, emptyInput({ meleePressed: true }));
    expect(gateEvs.some((e) => e.type === "melee-swing" && e.hitCount >= 1)).toBe(true);
    expect(sim.blastGateHp).toBeLessThan(gateHpBefore);
  });

  it("keeps cached HUD objective/prompt strings and zero-alloc score/rank in sync across state changes (P2-5)", () => {
    const sim = new SludgeSquadSimulation("strike", 705);
    sim.startMission("strike", "slob-blitz");
    sim.godMode = true;
    sim.enemies = [];

    const blitzHud1 = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    const blitzDetail1 = blitzHud1.objectiveDetail;
    expect(blitzDetail1).toContain("15s");
    const score1 = sim.computeScoreAndRank();
    expect(blitzHud1.score).toBe(score1.score);
    expect(blitzHud1.rank).toBe(score1.rank);

    // Advance blitz timer past a whole-second boundary so cached blitz detail updates
    for (let i = 0; i < 65; i += 1) {
      sim.step(0.05, emptyInput());
    }
    const blitzHud2 = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(blitzHud2.objectiveDetail).toContain("12s");
    expect(blitzHud2.objectiveDetail).not.toBe(blitzDetail1);

    // Extraction countdown cache updates cleanly across seconds
    sim.triggerExtractionPhase();
    sim.setPlayerPose(sim.world.extractionCenter.x, sim.world.extractionCenter.z, 0, 0);
    sim.extractionInside = true;
    sim.extractionRemainingSec = 19.4;
    const extHud1 = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(extHud1.objectiveDetail).toContain("20s");
    sim.extractionRemainingSec = 14.1;
    const extHud2 = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(extHud2.objectiveDetail).toContain("15s");

    // Fortification build prompt cache reflects nearby buildable slot
    const fort = sim.fortifications.find((f) => !f.built);
    expect(fort).toBeDefined();
    if (fort) {
      sim.setPlayerPose(fort.x, fort.z - 1.5, 0, 0);
      const fortHud = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
      expect(fortHud.prompt?.kind).toBe("build-fortification");
      expect(fortHud.prompt?.label).toContain(fort.label.toUpperCase());
    }
  });

  it("spawns 3 AI bot squadmates covering unpicked classes, handles follow/teleport catch-up, combat tracers, class skills, Maverick riding, and bot revives (G5)", () => {
    const sim = new SludgeSquadSimulation("strike", 801);
    expect(sim.squadmates).toHaveLength(0);

    sim.startMission("strike");
    expect(sim.squadmates).toHaveLength(3);
    const botClasses = sim.squadmates.map((m) => m.classId).sort();
    expect(botClasses).toEqual(["defender", "medic", "operator"]);
    for (const mate of sim.squadmates) {
      expect(mate.hp).toBe(BOT_MAX_HP);
      expect(mate.maxHp).toBe(BOT_MAX_HP);
      expect(mate.spareParts).toBe(1);
      expect(mate.medkits).toBe(1);
      expect(mate.skillReady).toBe(true);
      expect(mate.downed).toBe(false);
    }

    // Teleport catch-up when player jumps > BOT_TELEPORT_DIST (36m) away
    sim.enemies = [];
    sim.openBlastGate();
    sim.setPlayerPose(0, 40, 0, 0);
    sim.step(FIXED_DT, emptyInput());
    for (const mate of sim.squadmates) {
      expect(Math.hypot(mate.x - sim.player.x, mate.z - sim.player.z)).toBeLessThan(
        BOT_TELEPORT_DIST,
      );
    }

    // Bots engage nearby zombies with tracers & cast class utilities without hijacking player hitmarkers
    sim.spawnHordeAround(0, 46, 3, false);
    const target = sim.enemies[0];
    expect(target).toBeDefined();
    if (target) {
      target.x = 0;
      target.z = 46;
      target.hp = 200;
      target.maxHp = 200;
    }
    sim.player.hp = 40; // injured in combat -> Medic bot Astrid heals +15
    sim.tracers = [];
    let sawBotTracer = false;
    let peakHpDuringCombat = sim.player.hp;
    const combatEvents = [];
    for (let i = 0; i < 45; i += 1) {
      combatEvents.push(...sim.step(FIXED_DT, emptyInput()));
      if (sim.tracers.length > 0) {
        sawBotTracer = true;
      }
      if (sim.player.hp > peakHpDuringCombat) {
        peakHpDuringCombat = sim.player.hp;
      }
    }
    expect(sawBotTracer).toBe(true);
    expect(peakHpDuringCombat).toBeGreaterThanOrEqual(55);
    expect(target ? target.hp < 200 : false).toBe(true);
    expect(combatEvents.some((e) => e.type === "enemy-hit")).toBe(false);

    // Bots automatically board Maverick seats when player drives and fire covering tracers
    sim.setInVehicle(true);
    sim.setVehiclePose(0, 40, 0, 0);
    sim.enemies = [];
    sim.spawnHordeAround(0, 50, 1, false);
    const roadEnemy = sim.enemies[0];
    if (roadEnemy) {
      roadEnemy.x = 0;
      roadEnemy.z = 50;
      roadEnemy.hp = 200;
    }
    stepFrames(sim, 40, emptyInput());
    for (const mate of sim.squadmates) {
      expect(mate.inVehicle).toBe(true);
      expect(mate.order).toBe("vehicle");
    }
    expect(roadEnemy ? roadEnemy.hp < 200 : false).toBe(true);

    // Exit Maverick, down a bot, and verify player hold-interact revives the downed bot!
    sim.setInVehicle(false);
    sim.enemies = [];
    expect(sim.setSquadmateDowned(0, true)).toBe(true);
    expect(sim.setSquadmateDowned(9, true)).toBe(false);
    const downedBot = sim.squadmates[0];
    expect(downedBot?.downed).toBe(true);
    if (downedBot) {
      // Keep peer bots downed & spaced apart so player revives bot 0 specifically
      sim.setSquadmateDowned(1, true);
      sim.setSquadmateDowned(2, true);
      const b1 = sim.squadmates[1];
      const b2 = sim.squadmates[2];
      if (b1) {
        b1.x = downedBot.x + 8;
        b1.z = downedBot.z;
      }
      if (b2) {
        b2.x = downedBot.x + 12;
        b2.z = downedBot.z;
      }
      sim.setPlayerPose(downedBot.x, downedBot.z - 1.5, 0, 0);
      const revHud = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
      expect(revHud.prompt?.kind).toBe("revive-squadmate");
      expect(revHud.interactHoldDurationSec).toBeCloseTo(PLAYER_REVIVE_HOLD_SEC, 2);
      const revEvents = holdInteract(sim, PLAYER_REVIVE_HOLD_SEC);
      expect(downedBot.downed).toBe(false);
      expect(downedBot.hp).toBe(Math.round(BOT_MAX_HP * 0.8));
      expect(revEvents.some((e) => e.type === "player-revived" && !e.selfRevive)).toBe(true);
    }

    // Alive peer bot automatically revives another downed bot!
    const peerDown = sim.squadmates[1];
    if (peerDown && downedBot) {
      downedBot.x = peerDown.x + 1.5;
      downedBot.z = peerDown.z;
      sim.setPlayerPose(peerDown.x + 15, peerDown.z, 0, 0);
      stepFrames(sim, Math.ceil((BOT_REVIVE_TIME_SEC + 1.0) / FIXED_DT), emptyInput());
      expect(peerDown.downed).toBe(false);
    }
  });

  it("supports Tactical Ping on enemies (focus fire), fortifications (bot spends own Spare Parts to build), supplies, and terrain with 12s TTL (G5)", () => {
    const sim = new SludgeSquadSimulation("operator", 802);
    sim.startMission("operator");
    sim.enemies = [];
    sim.openBlastGate();

    // 1. Ping an unbuilt Helipad fortification -> closest bot walks over & spends its own Spare Parts to build!
    const fort = sim.fortifications.find((f) => f.kind === "barbed-wire");
    expect(fort).toBeDefined();
    if (fort) {
      sim.setPlayerPose(fort.x, fort.z - 8, 0, 0.08);
      // Place bots close to the fortification so one reaches it quickly
      for (const mate of sim.squadmates) {
        mate.x = fort.x - 2.5;
        mate.z = fort.z - 2.5;
      }
      const pingEvents = sim.step(FIXED_DT, emptyInput({ pingPressed: true }));
      expect(sim.activePing?.kind).toBe("fortification");
      expect(sim.activePing?.targetFortId).toBe(fort.id);
      expect(pingEvents.some((e) => e.type === "squad-ping" && e.kind === "fortification")).toBe(
        true,
      );

      const hudWithPing = sim.getHudSnapshot(false, "xbox", DEFAULT_PROGRESS, 0);
      expect(hudWithPing.activePing?.kind).toBe("fortification");
      expect(hudWithPing.squadmates).toHaveLength(3);

      const buildEvents = stepFrames(sim, 90, emptyInput());
      expect(fort.built).toBe(true);
      expect(
        buildEvents.some((e) => e.type === "fortification-built" && e.kind === fort.kind),
      ).toBe(true);
      expect(sim.squadmates.some((m) => m.spareParts === 0)).toBe(true);
      expect(sim.activePing).toBeNull();
    }

    // 2. Ping an enemy -> bots focus-fire it!
    sim.setPlayerPose(0, -60, 0, 0);
    sim.spawnHordeAround(0, -48, 1, false);
    const enemy = sim.enemies[0];
    expect(enemy).toBeDefined();
    if (enemy) {
      enemy.x = 0;
      enemy.z = -48;
      enemy.hp = 400;
      enemy.maxHp = 400;
      expect(sim.triggerPing()).toBe(true);
      expect(sim.activePing?.kind).toBe("enemy");
      expect(sim.activePing?.targetEnemyId).toBe(enemy.id);
      stepFrames(sim, 40, emptyInput());
      expect(enemy.hp).toBeLessThan(400);
      expect(sim.squadmates.some((m) => m.order === "focus-ping")).toBe(true);
    }

    // 3. Terrain ping expires cleanly after PING_TTL_SEC (12s)
    sim.enemies = [];
    sim.setPlayerPose(0, -60, Math.PI, 0.25);
    expect(sim.triggerPingAtAim()).toBe(true);
    expect(sim.activePing?.kind).toBe("move");
    stepFrames(sim, Math.ceil((PING_TTL_SEC + 0.5) / FIXED_DT), emptyInput());
    expect(sim.activePing).toBeNull();
  });

  it("enforces zero passive HP regen, 4-heart downed bleedout & bot rescue, Medkit overheal + 2.5/s decay, and Sludge Seed pickup/self-revive/+500 bonus (G6)", () => {
    const sim = new SludgeSquadSimulation("strike", 803);
    sim.startMission("strike");
    sim.enemies = [];

    // Zero passive HP regen below maxHp
    sim.setPlayerHp(50);
    stepFrames(sim, 120, emptyInput());
    expect(sim.player.hp).toBe(50);

    // Carryable Medkit starts at 1, heals +85 up to 150 overheal, purges sludge, and decays at 2.5/s above maxHp
    expect(sim.player.medkits).toBe(MEDKIT_STARTING_COUNT);
    expect(sim.player.maxMedkits).toBe(MEDKIT_MAX_CARRY);
    sim.setPlayerHp(90);
    sim.player.sludgeContamination = 60;
    const medEvents = sim.step(FIXED_DT, emptyInput({ medkitPressed: true }));
    expect(medEvents.some((e) => e.type === "medkit-used")).toBe(true);
    expect(sim.player.medkits).toBe(0);
    expect(sim.player.sludgeContamination).toBe(0);
    expect(sim.player.hp).toBe(Math.min(PLAYER_OVERHEAL_CAP, 90 + MEDKIT_HEAL_AMOUNT));

    // Overheal decays smoothly at 2.5/s above maxHp and stops cleanly at maxHp
    const overhealStart = sim.player.hp;
    stepFrames(sim, 60, emptyInput()); // 1 second
    expect(overhealStart - sim.player.hp).toBeCloseTo(PLAYER_OVERHEAL_DECAY_PER_SEC, 1);
    stepFrames(sim, Math.ceil(25 / FIXED_DT), emptyInput());
    expect(sim.player.hp).toBe(sim.player.maxHp);

    // Supply crate restocks +1 medkit up to maxMedkits (2)
    sim.giveMedkit(1);
    expect(sim.player.medkits).toBe(1);
    const crate = sim.crates[0];
    if (crate) {
      sim.setPlayerPose(crate.x, crate.z - 1.6, 0, 0);
      holdInteract(sim, 0.8);
      expect(sim.player.medkits).toBe(MEDKIT_MAX_CARRY);
    }

    // Reaching 0 HP enters 20s downed bleedout, costs 1 of 4 hearts, allows slow crawl, and nearest bot rushes to revive in 2.2s
    expect(sim.player.hearts).toBe(PLAYER_MAX_HEARTS);
    sim.enemies = [];
    sim.setPlayerPose(0, -60, 0, 0);
    for (const mate of sim.squadmates) {
      mate.x = 1.5;
      mate.z = -60;
    }
    sim.player.hp = 1;
    sim.triggerPlayerHurtFrom(0, -56, 20);
    const downEvents = sim.step(FIXED_DT, emptyInput());
    expect(downEvents.some((e) => e.type === "player-downed")).toBe(true);
    expect(sim.player.downed).toBe(true);
    expect(sim.player.hearts).toBe(PLAYER_MAX_HEARTS - 1);
    expect(sim.player.bleedoutSec).toBeCloseTo(PLAYER_DOWNED_BLEEDOUT_SEC, 0);

    // While downed, cannot fire or jump, but can crawl slowly
    const crawlStartZ = sim.player.z;
    const downedInputEvents = stepFrames(
      sim,
      10,
      emptyInput({ moveY: -1, fireHeld: true, jumpPressed: true }),
    );
    expect(downedInputEvents.some((e) => e.type === "weapon-fire")).toBe(false);
    expect(sim.player.z).toBeGreaterThan(crawlStartZ + 0.1);

    // Bot finishes reviving player in ~2.2s -> 55% maxHp + player-revived event
    const reviveEvents = stepFrames(
      sim,
      Math.ceil((BOT_REVIVE_TIME_SEC + 1.0) / FIXED_DT),
      emptyInput(),
    );
    expect(sim.player.downed).toBe(false);
    expect(sim.player.hp).toBe(Math.round(sim.player.maxHp * 0.55));
    expect(reviveEvents.some((e) => e.type === "player-revived" && !e.selfRevive)).toBe(true);

    // Collectible blue Sludge Seed: hold-interact picks up; grants emergency self-revive when downed!
    sim.setPlayerPose(sim.sludgeSeed.x, sim.sludgeSeed.z - 1.5, 0, 0);
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt?.kind).toBe(
      "pickup-sludge-seed",
    );
    holdInteract(sim, 0.55);
    expect(sim.sludgeSeed.collected).toBe(true);
    expect(sim.player.hasSludgeSeed).toBe(true);

    // Down all bots & player -> Sludge Seed manual self-revive on jumpPressed rescues from wipe!
    sim.setSquadmateDowned(0, true);
    sim.setSquadmateDowned(1, true);
    sim.setSquadmateDowned(2, true);
    sim.setPlayerDowned(true);
    expect(sim.player.downed).toBe(true);
    const selfRevEvents = sim.step(FIXED_DT, emptyInput({ jumpPressed: true }));
    expect(selfRevEvents.some((e) => e.type === "player-revived" && e.selfRevive)).toBe(true);
    expect(sim.player.downed).toBe(false);
    expect(sim.player.hasSludgeSeed).toBe(false);
    expect(sim.sludgeSeed.consumedForRevive).toBe(true);
    expect(sim.player.hp).toBe(Math.round(sim.player.maxHp * 0.75));

    // Holding Sludge Seed at Victory adds +500 SLUDGE_SEED_BONUS_SCORE!
    const scoreSim = new SludgeSquadSimulation("strike", 804);
    scoreSim.startMission("strike");
    scoreSim.triggerVictory();
    const baseWinScore = scoreSim.computeScoreAndRank().score;

    const seedWinSim = new SludgeSquadSimulation("strike", 804);
    seedWinSim.startMission("strike");
    expect(seedWinSim.pickupSludgeSeed()).toBe(true);
    expect(seedWinSim.pickupSludgeSeed()).toBe(false);
    seedWinSim.triggerVictory();
    const seedWinScore = seedWinSim.computeScoreAndRank().score;
    expect(seedWinScore - baseWinScore).toBe(SLUDGE_SEED_BONUS_SCORE);
  });

  it("simulates destructible & repairable Helipad fortifications, directional hit indicators, vehicle horn, dry-fire, grenade-bounce, nuker-tell, horde-roar, horror-stinger, shock-zap, radio-transmission, and gold phase banners (G1/G4/G9/U5/A2-A7)", () => {
    const sim = new SludgeSquadSimulation("defender", 805);
    sim.startMission("defender");
    sim.enemies = [];
    sim.squadmates = [];
    sim.openBlastGate();

    // 1. Fortifications initialize with FORTIFICATION_MAX_HP, take enemy melee wear, breach at 0 HP, and support repair-fortification!
    const coil = sim.fortifications.find((f) => f.kind === "shock-coil");
    expect(coil).toBeDefined();
    if (coil) {
      expect(coil.hp).toBe(FORTIFICATION_MAX_HP["shock-coil"]);
      expect(coil.maxHp).toBe(FORTIFICATION_MAX_HP["shock-coil"]);
      expect(sim.buildFortification(coil.id)).toBe(true);
      expect(coil.built).toBe(true);

      // Shock coil zap emits shock-zap event & enemy chips fortification HP
      sim.spawnHordeAround(coil.x, coil.z, 1, false);
      const chipEnemy = sim.enemies[0];
      if (chipEnemy) {
        chipEnemy.x = coil.x + 1.0;
        chipEnemy.z = coil.z;
        chipEnemy.hp = 500;
      }
      const fortEvents = stepFrames(sim, 30, emptyInput());
      expect(fortEvents.some((e) => e.type === "shock-zap")).toBe(true);
      expect(coil.hp).toBeLessThan(coil.maxHp);

      // Damaged built fortification shows repair-fortification prompt & hold-repair restores 100% HP
      sim.enemies = [];
      sim.setPlayerPose(coil.x, coil.z - 1.5, 0, 0);
      expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).prompt?.kind).toBe(
        "repair-fortification",
      );
      holdInteract(sim, 0.7);
      expect(coil.hp).toBe(coil.maxHp);

      // Debug damageFortification breaches it at 0 HP -> rebuildable!
      expect(sim.damageFortification(coil.id, coil.maxHp)).toBe(true);
      expect(coil.built).toBe(false);
      expect(coil.hp).toBe(0);
      expect(sim.damageFortification(coil.id, 10)).toBe(false);
    }

    // 2. Directional hit indicator + player-hurt attacker coords
    sim.setPlayerPose(0, -60, 0, 0); // facing +Z
    sim.triggerPlayerHurtFrom(5, -60, 15); // attacker directly to East (+90 deg)
    const hitHud = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(hitHud.hitIndicator).not.toBeNull();
    expect(hitHud.hitIndicator?.bearingDeg).toBe(90);
    expect(hitHud.hitIndicator?.intensity).toBeGreaterThan(0.5);

    // 3. Dry-fire when mag=0 and reserve=0 (rate-limited)
    sim.player.ammo["assault-rifle"].mag = 0;
    sim.player.ammo["assault-rifle"].reserve = 0;
    const dry1 = sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect(dry1.some((e) => e.type === "dry-fire")).toBe(true);
    const dry2 = sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect(dry2.some((e) => e.type === "dry-fire")).toBe(false);

    // 4. Grenade throw emits grenade-throw, and grenade-bounce only once it lands
    const throwEv = throwAndRelease(sim);
    expect(throwEv.some((e) => e.type === "grenade-throw")).toBe(true);
    expect(throwEv.some((e) => e.type === "grenade-bounce")).toBe(false);
    const bounceEv = stepFrames(sim, 60, emptyInput());
    expect(bounceEv.some((e) => e.type === "grenade-bounce")).toBe(true);

    // 5. Vehicle Horn (1s cooldown, emits vehicle-horn & alerts zombies within 30m) + vehicle-hull-hit
    sim.setInVehicle(true);
    sim.setVehiclePose(0, -50, 0, 0);
    sim.spawnHordeAround(0, -40, 1, false);
    const hornEv = sim.step(FIXED_DT, emptyInput({ hornPressed: true }));
    expect(hornEv.some((e) => e.type === "vehicle-horn")).toBe(true);
    expect(hornEv.some((e) => e.type === "zombie-vocal")).toBe(true);
    expect(sim.vehicle.hornCooldownSec).toBeGreaterThan(VEHICLE_HORN_COOLDOWN_SEC * 0.9);
    const hornSpamEv = sim.step(FIXED_DT, emptyInput({ hornPressed: true }));
    expect(hornSpamEv.some((e) => e.type === "vehicle-horn")).toBe(false);

    // Vehicle hull hit when enemy strikes Maverick
    const hullAttacker = sim.enemies[0];
    if (hullAttacker) {
      hullAttacker.x = sim.vehicle.x;
      hullAttacker.z = sim.vehicle.z + 2.2;
      hullAttacker.attackCooldownSec = 0;
      const hullEv = sim.step(FIXED_DT, emptyInput());
      expect(hullEv.some((e) => e.type === "vehicle-hull-hit")).toBe(true);
    }
    sim.setInVehicle(false);

    // 6. Nuker tell when closing within 18m + horror-stinger on Goon/Boss/Extraction + horde-roar + radio-transmission + phaseBanner
    sim.enemies = [];
    sim.setPlayerPose(0, -60, 0, 0);
    sim.spawnHordeAround(0, -48, 12, true);
    const nuker = sim.enemies.find((e) => e.kind === "nuker");
    if (nuker) {
      nuker.x = 0;
      nuker.z = -50;
      const nukerEv = sim.step(FIXED_DT, emptyInput());
      expect(nukerEv.some((e) => e.type === "nuker-tell")).toBe(true);
      const nukerEv2 = sim.step(FIXED_DT, emptyInput());
      expect(nukerEv2.some((e) => e.type === "nuker-tell")).toBe(false);
    }

    // Nest wave emits horde-roar
    sim.enemies = [];
    const nest1 = sim.nests[0];
    if (nest1) {
      sim.setPlayerPose(nest1.x, nest1.z - 10, 0, 0);
      nest1.spawnTimerSec = 0.01;
      const waveEv = sim.step(FIXED_DT, emptyInput());
      expect(waveEv.some((e) => e.type === "horde-roar")).toBe(true);
    }

    // Extraction start emits horror-stinger + radio-transmission + gold phaseBanner (expires in 3.5s)
    sim.triggerExtractionPhase();
    expect(sim.phaseBanner?.title).toBe("EXTRACTION INBOUND");
    const bannerHud = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(bannerHud.phaseBanner?.title).toBe("EXTRACTION INBOUND");
    stepFrames(sim, Math.ceil(3.7 / FIXED_DT), emptyInput());
    expect(sim.phaseBanner).toBeNull();
  });

  it("guards damagePlayer() while downed, decrements hearts on setPlayerDowned(true), supports Sludge Seed self-revive mid-bot-revive, and steps squadmates cleanly", () => {
    const sim = new SludgeSquadSimulation("strike", 806);
    sim.startMission("strike");
    sim.enemies = [];

    // 1. setPlayerDowned(true) decrements hearts once on standing -> downed transition (clamped >= 1)
    expect(sim.player.hearts).toBe(4);
    sim.setPlayerDowned(true);
    expect(sim.player.downed).toBe(true);
    expect(sim.player.hearts).toBe(3);
    // Repeated setPlayerDowned(true) while already downed does not double-decrement hearts
    sim.setPlayerDowned(true);
    expect(sim.player.hearts).toBe(3);

    // 2. Downed player is immune to damagePlayer() spam (no damageTaken inflation, no hit-indicator reset, no player-hurt event)
    sim.stats.damageTaken = 0;
    sim.player.hitIndicator.ttlSec = 0;
    sim.triggerPlayerHurtFrom(5, sim.player.z, 25);
    expect(sim.stats.damageTaken).toBe(0);
    expect(sim.player.hitIndicator.ttlSec).toBe(0);
    sim.spawnHordeAround(sim.player.x, sim.player.z, 1, false);
    const meleeZombie = sim.enemies[0];
    if (meleeZombie) {
      meleeZombie.x = sim.player.x + 0.5;
      meleeZombie.z = sim.player.z;
      meleeZombie.attackCooldownSec = 0;
    }
    const downedEvents = sim.step(FIXED_DT, emptyInput());
    expect(downedEvents.some((e) => e.type === "player-hurt")).toBe(false);
    expect(sim.stats.damageTaken).toBe(0);
    expect(sim.player.hitIndicator.ttlSec).toBe(0);

    // 3. Sludge Seed self-revive remains accessible even while a squadmate is actively reviving the player
    sim.enemies = [];
    expect(sim.pickupSludgeSeed()).toBe(true);
    const rescuer = sim.squadmates[0];
    if (rescuer) {
      rescuer.x = sim.player.x + 1.0;
      rescuer.z = sim.player.z;
    }
    stepFrames(sim, 15, emptyInput());
    expect(sim.player.reviveProgress).toBeGreaterThan(0);
    expect(rescuer?.revivingTarget).toBe("player");

    const selfRevEvents = sim.step(FIXED_DT, emptyInput({ jumpPressed: true }));
    expect(selfRevEvents.some((e) => e.type === "player-revived" && e.selfRevive)).toBe(true);
    expect(sim.player.downed).toBe(false);
    expect(sim.player.hasSludgeSeed).toBe(false);
    expect(rescuer?.revivingTarget).toBe("none");

    // 4. Squadmate stepping in follow formation and vehicle seats uses module-scope offsets cleanly
    sim.setPlayerPose(0, -60, 0, 0);
    stepFrames(sim, 10, emptyInput());
    expect(
      sim.squadmates.every((m) => !m.inVehicle && Number.isFinite(m.x) && Number.isFinite(m.z)),
    ).toBe(true);

    sim.setInVehicle(true);
    sim.setVehiclePose(0, -56, 0.25, 0);
    stepFrames(sim, 5, emptyInput());
    expect(sim.squadmates.every((m) => m.inVehicle && m.order === "vehicle")).toBe(true);
    const seatXs = sim.squadmates.map((m) => m.x);
    expect(new Set(seatXs.map((v) => Math.round(v * 100))).size).toBeGreaterThanOrEqual(2);
  });

  it("supports all 3 multi-biome operations, St. Godard's 3-wave Church Siege + Gallagher Shockwave, and Neon Motel Sludge God Eye Cataclysm (G8/G9)", () => {
    // OP 01: Sludge Valley
    const sim = new SludgeSquadSimulation("strike", 901);
    sim.startMission("strike", "sludge-valley");
    expect(sim.world.biomeId).toBe("sludge-valley");

    // OP 02: Red Tide -> Bright Daylight PNW Highway & St. Godard's Church 3-Wave Siege
    sim.startMission("strike", "red-tide");
    expect(sim.world.biomeId).toBe("church-damned");
    expect(sim.nests.length).toBeGreaterThan(0);

    // Purging final nest triggers Church Siege Wave 1 with church-bell toll
    for (let i = 0; i < sim.nests.length; i += 1) {
      const n = sim.nests[i];
      if (!n) continue;
      n.hp = 5;
      sim.player.fireCooldownSec = 0;
      sim.setPlayerPose(n.x, n.z - 5, 0, 0);
      sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    }
    expect(sim.stage).toBe("boss");
    expect(sim.churchWave).toBe(1);

    const hudW1 = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(hudW1.biomeId).toBe("church-damned");
    expect(hudW1.churchWave).toBe(1);
    expect(hudW1.objectiveTitle).toContain("ST. GODARD'S SIEGE");

    // Wave 1 -> Wave 2 -> Wave 3 progression emits church-bell and spawns boss on Wave 3
    sim.churchWaveRemainingSec = 0.01;
    const w2Ev = sim.step(FIXED_DT, emptyInput());
    expect(sim.churchWave).toBe(2);
    expect(w2Ev.some((e) => e.type === "church-bell")).toBe(true);

    sim.churchWaveRemainingSec = 0.01;
    const w3Ev = sim.step(FIXED_DT, emptyInput());
    expect(sim.churchWave).toBe(3);
    expect(w3Ev.some((e) => e.type === "church-bell")).toBe(true);
    const churchBoss = sim.enemies.find((e) => e.kind === "slob-boss" && e.alive);
    expect(churchBoss).toBeDefined();

    // Slaying Church Boss fires Gallagher Clearing Shockwave wiping surrounding horde & starts extraction
    sim.spawnHordeAround(sim.player.x + 4, sim.player.z + 4, 5, false);
    if (churchBoss) {
      churchBoss.hp = 1;
      sim.player.fireCooldownSec = 0;
      sim.setPlayerPose(churchBoss.x, churchBoss.z - 6, 0, 0);
      const bossKillEv = sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
      expect(bossKillEv.some((e) => e.type === "gallagher-shockwave")).toBe(true);
    }
    expect(sim.stage).toBe("extraction");

    // OP 03: Slob Blitz -> Neon Motel Retrieval & Sludge God Eye Cataclysm Storm
    sim.startMission("strike", "slob-blitz");
    expect(sim.world.biomeId).toBe("neon-motel");
    expect(sim.sludgeEyePhase).toBe("watching");
    expect(sim.cataclysmStormActive).toBe(false);

    sim.setSludgeEyePhase("dormant");
    expect(sim.sludgeEyePhase).toBe("dormant");

    sim.setSludgeEyePhase("surge");
    expect(sim.sludgeEyePhase).toBe("surge");

    sim.triggerExtractionPhase();
    expect(sim.sludgeEyePhase).toBe("cataclysm");
    expect(sim.cataclysmStormActive).toBe(true);
    const motelHud = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(motelHud.biomeId).toBe("neon-motel");
    expect(motelHud.sludgeEyePhase).toBe("cataclysm");
    expect(motelHud.cataclysmStormActive).toBe(true);
  });

  it("supports cycling all 6 player-chosen fortifications, Saw Trap shredder, Auto-Turret ammo/overheat/reload, Mortar shells, and bot respect (G9)", () => {
    const sim = new SludgeSquadSimulation("operator", 902);
    sim.startMission("operator", "sludge-valley");
    sim.enemies = [];
    sim.spareParts = 12;

    const slot = sim.fortifications[0];
    expect(slot).toBeDefined();
    if (!slot) return;

    // Cycle through all 6 fortification kinds using cycleFortificationPressed input
    sim.setPlayerPose(slot.x, slot.z - 1.2, 0, 0);
    const seenKinds = new Set<string>([slot.kind]);
    for (let i = 0; i < 6; i += 1) {
      sim.step(FIXED_DT, emptyInput({ cycleFortificationPressed: true }));
      seenKinds.add(slot.kind);
    }
    expect(seenKinds.has("barbed-wire")).toBe(true);
    expect(seenKinds.has("shock-coil")).toBe(true);
    expect(seenKinds.has("auto-turret")).toBe(true);
    expect(seenKinds.has("floodlight-generator")).toBe(true);
    expect(seenKinds.has("saw-trap")).toBe(true);
    expect(seenKinds.has("mortar")).toBe(true);

    // 1. Saw Trap shreds adjacent horde
    expect(sim.cycleNearbyFortificationKind(slot.id, "saw-trap")).toBe(true);
    expect(sim.buildFortification(slot.id)).toBe(true);
    sim.spawnHordeAround(slot.x + 1.0, slot.z, 1, false, 0);
    const sawVictim = sim.enemies[sim.enemies.length - 1];
    expect(sawVictim).toBeDefined();
    if (!sawVictim) {
      throw new Error("Expected sawVictim enemy");
    }
    sawVictim.x = slot.x + 1.0;
    sawVictim.z = slot.z;
    const hpBeforeSaw = sawVictim.hp;
    stepFrames(sim, 30, emptyInput());
    expect(sawVictim.hp).toBeLessThan(hpBeforeSaw);

    // 2. Auto-Turret consumes ammo, overheats, and reloads via repair/reload hold
    const turretSlot = sim.fortifications[1];
    expect(turretSlot).toBeDefined();
    if (turretSlot) {
      expect(sim.cycleNearbyFortificationKind(turretSlot.id, "auto-turret")).toBe(true);
      expect(sim.buildFortification(turretSlot.id)).toBe(true);
      expect(turretSlot.maxAmmo).toBeGreaterThan(0);
      expect(sim.setFortificationAmmo(turretSlot.id, 3)).toBe(true);
      const target = sim.spawnSpecialEnemy("goon", turretSlot.x, turretSlot.z + 8);
      expect(target).not.toBeNull();
      if (!target) {
        throw new Error("Expected goon target");
      }
      stepFrames(sim, 40, emptyInput());
      expect(turretSlot.ammo).toBeLessThan(3);
      expect(target.hp).toBeLessThan(target.maxHp);

      // Depleted turret shows RELOAD prompt & refills on hold
      sim.enemies = [];
      sim.setFortificationAmmo(turretSlot.id, 0);
      turretSlot.hp = turretSlot.maxHp;
      sim.setPlayerPose(turretSlot.x, turretSlot.z - 1.5, 0, 0);
      const reloadHud = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
      expect(reloadHud.prompt?.kind).toBe("repair-fortification");
      expect(reloadHud.prompt?.label).toContain("RELOAD");
      holdInteract(sim, 0.8);
      expect(turretSlot.ammo).toBe(turretSlot.maxAmmo);
    }

    // 3. Mortar launches arcing explosive shells at range & bot respects player-chosen kind
    const mortarSlot = sim.fortifications[2];
    expect(mortarSlot).toBeDefined();
    if (mortarSlot) {
      expect(sim.cycleNearbyFortificationKind(mortarSlot.id, "mortar")).toBe(true);
      // Ping unbuilt mortar pad -> bot builds it preserving "mortar" kind!
      sim.setPlayerPose(mortarSlot.x, mortarSlot.z - 5, 0, 0);
      const builderBot = sim.squadmates[0];
      if (builderBot) {
        builderBot.x = mortarSlot.x;
        builderBot.z = mortarSlot.z - 2.0;
        builderBot.spareParts = 4;
      }
      sim.activePing = {
        id: 1,
        kind: "fortification",
        x: mortarSlot.x,
        y: 1,
        z: mortarSlot.z,
        label: mortarSlot.label,
        ttlSec: 10,
        maxTtlSec: 12,
        targetEnemyId: null,
        targetFortId: mortarSlot.id,
      };
      stepFrames(sim, 45, emptyInput());
      expect(mortarSlot.built).toBe(true);
      expect(mortarSlot.kind).toBe("mortar");

      // Mortar fires shell at distant enemy
      sim.enemies = [];
      sim.spawnSpecialEnemy("goon", mortarSlot.x, mortarSlot.z + 16);
      mortarSlot.fireCooldownSec = 0;
      sim.step(FIXED_DT, emptyInput());
      expect(sim.projectiles.some((p) => p.kind === "mortar")).toBe(true);
      expect(mortarSlot.ammo).toBeLessThan(mortarSlot.maxAmmo);
    }
  });

  it("simulates 3-vehicle fleet (Maverick, Thunder, Ambulance), 1P/3P camera toggle, Mechanic Skill-Check repair, Fuel Jerrycans, and Vehicle Clingers (G4)", () => {
    const sim = new SludgeSquadSimulation("operator", 903);
    sim.startMission("operator", "sludge-valley");
    sim.enemies = [];

    // 1. Vehicle selection & Thunder rear-bed Flamethrower + Afterburner Flame Ring
    sim.selectVehicle("thunder");
    expect(sim.vehicle.kind).toBe("thunder");
    sim.setInVehicle(true);
    sim.setVehiclePose(0, -50, 0, 0);

    // Toggle 1P/3P vehicle camera via dpadDown (crouchTogglePressed while seated)
    expect(sim.vehicleCameraMode).toBe("chase");
    sim.step(FIXED_DT, emptyInput({ crouchTogglePressed: true }));
    expect(sim.vehicleCameraMode).toBe("cab");
    sim.step(FIXED_DT, emptyInput({ crouchTogglePressed: true }));
    expect(sim.vehicleCameraMode).toBe("chase");

    // Thunder bed flamethrower ignites nearby horde
    sim.spawnHordeAround(0, -40, 1, false, 0);
    const burnTarget = sim.enemies[sim.enemies.length - 1];
    expect(burnTarget).toBeDefined();
    if (!burnTarget) {
      throw new Error("Expected burnTarget");
    }
    burnTarget.x = 0;
    burnTarget.z = -40;
    sim.vehicle.turretYaw = 0;
    sim.vehicle.turretPitch = 0;
    sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect(burnTarget.burnSec).toBeGreaterThan(0);

    // Thunder special activates Afterburner boost + Flame Ring
    expect(sim.triggerVehicleEmp()).toBe(true);
    expect(sim.vehicle.boostSec).toBeGreaterThan(2.0);
    expect(sim.groundFirePatches.length).toBeGreaterThan(0);

    // 2. Ambulance #274 Healing Aura + rear Med-Station
    sim.selectVehicle("ambulance");
    expect(sim.vehicle.kind).toBe("ambulance");
    sim.vehicle.empCooldownSec = 0;
    sim.player.hp = 60;
    const ambEv = sim.step(FIXED_DT, emptyInput({ empPressed: true }));
    expect(ambEv.some((e) => e.type === "ambulance-heal-pulse")).toBe(true);
    expect(sim.player.hp).toBeGreaterThan(90);
    expect(sim.vehicle.healAuraSec).toBeGreaterThan(0);

    // Ambulance rear tailgate Med-Station heals & restores medkit
    sim.setInVehicle(false);
    sim.setVehiclePose(0, -50, 0, 0);
    sim.player.hp = 70;
    sim.player.medkits = 0;
    sim.vehicle.ammoBoxCooldownSec = 0;
    sim.setPlayerPose(0, -53.6, 0, 0);
    const medHud = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(medHud.prompt?.kind).toBe("vehicle-ammo-box");
    expect(medHud.prompt?.label).toContain("MED-STATION");
    holdInteract(sim, 0.75);
    expect(sim.player.medkits).toBe(1);
    expect(sim.player.hp).toBeGreaterThan(70);

    // 3. Vehicle Clingers (attach up to 4, drag speed, chip armor, peeled by EMP)
    sim.selectVehicle("maverick");
    sim.setInVehicle(true);
    sim.setVehiclePose(0, -48, 0, 0);
    sim.vehicle.empCooldownSec = 0;
    sim.enemies = [];
    const attached = sim.attachVehicleClinger(4);
    expect(attached).toBe(4);
    expect(sim.vehicle.clingerCount).toBe(4);
    const armorBeforeClingers = sim.vehicle.armor;
    stepFrames(sim, 30, emptyInput());
    expect(sim.vehicle.armor).toBeLessThan(armorBeforeClingers);
    expect(sim.triggerVehicleEmp()).toBe(true);
    expect(sim.vehicle.clingerCount).toBe(0);

    // 4. Carryable Fuel Jerrycans (3 spawned, pick up, carry, pour +65 fuel)
    expect(sim.fuelCans.length).toBeGreaterThanOrEqual(3);
    sim.setInVehicle(false);
    sim.vehicle.fuel = 20;
    const can = sim.spawnFuelCan(4, -48);
    sim.setPlayerPose(can.x, can.z - 1.0, 0, 0);
    const pickupHud = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(pickupHud.prompt?.kind).toBe("pickup-fuel-can");
    holdInteract(sim, 0.55);
    expect(sim.player.carryingFuelCanId).toBe(can.id);
    expect(can.carried).toBe(true);

    // Walk to vehicle and pour fuel
    sim.setPlayerPose(sim.vehicle.x - 2.4, sim.vehicle.z, Math.PI / 2, 0);
    const pourHud = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(pourHud.prompt?.kind).toBe("refuel-vehicle");
    holdInteract(sim, 0.75);
    expect(sim.player.carryingFuelCanId).toBeNull();
    expect(can.consumed).toBe(true);
    expect(sim.vehicle.fuel).toBeGreaterThanOrEqual(85);

    // 5. Mechanic Timing Skill-Check Repair (sweet-spot hit awards instant bonus hull)
    sim.vehicle.armor = 40;
    sim.spareParts = 3;
    sim.setPlayerPose(sim.vehicle.x, sim.vehicle.z + 2.8, Math.PI, 0);
    // Start holding repair to activate skill-check bar
    sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true, interactOrReloadHeld: true }));
    expect(sim.repairSkillCheck.active).toBe(true);
    const hitRes = sim.triggerRepairSkillCheck(true);
    expect(hitRes).toBe(true);
    expect(sim.vehicle.armor).toBeGreaterThan(60);
  });

  it("supports all 7 firearms, 3 melees, 3 throwables, crouch/dodge i-frames, and mission-only explosive self-damage (G3)", () => {
    const sim = new SludgeSquadSimulation("strike", 904);
    sim.startMission("strike", "sludge-valley");
    sim.enemies = [];

    // 1. Custom Loadout: Keris SMG, Casull Revolver, Thumper GL, Katana, Molotov
    sim.setLoadout({
      primary: "keris-smg",
      secondary: "casull-revolver",
      heavy: "thumper-gl",
      melee: "katana",
      throwable: "molotov",
    });
    expect(sim.getEquippedWeaponSlots()).toEqual(["keris-smg", "casull-revolver", "thumper-gl"]);

    // Keris SMG rapid fire
    sim.setActiveWeapon("keris-smg");
    const smgMagBefore = sim.player.ammo["keris-smg"].mag;
    sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect(sim.player.ammo["keris-smg"].mag).toBe(smgMagBefore - 1);

    // MK110 Sniper 3-enemy line penetration + ADS rangefinder telemetry
    sim.setLoadout({ primary: "mk110-sniper" });
    expect(sim.getEquippedWeaponSlots()).toEqual(["mk110-sniper", "casull-revolver", "thumper-gl"]);
    sim.setActiveWeapon("mk110-sniper");
    sim.setPlayerPose(0, -60, 0, 0);
    const spawnRoamer = (x: number, z: number) => {
      sim.spawnHordeAround(x, z, 1, false, 0);
      const spawned = sim.enemies[sim.enemies.length - 1];
      if (!spawned) {
        throw new Error("Expected roamer");
      }
      spawned.x = x;
      spawned.z = z;
      return spawned;
    };
    const e1 = spawnRoamer(0, -52);
    const e2 = spawnRoamer(0, -48);
    const e3 = spawnRoamer(0, -44);
    sim.player.fireCooldownSec = 0;
    stepFrames(sim, 3, emptyInput({ adsHeld: true }));
    sim.step(FIXED_DT, emptyInput({ adsHeld: true, fireHeld: true }));
    expect(e1.hp).toBeLessThan(e1.maxHp);
    expect(e2.hp).toBeLessThan(e2.maxHp);
    expect(e3.hp).toBeLessThan(e3.maxHp);
    expect(sim.player.aimTargetDistanceM).toBeGreaterThan(0);

    // Casull Revolver high-impact shot
    sim.setActiveWeapon("casull-revolver");
    sim.enemies = [];
    const revTarget = sim.spawnSpecialEnemy("goon", 0, -52);
    expect(revTarget).not.toBeNull();
    if (!revTarget) {
      throw new Error("Expected revTarget");
    }
    sim.setPlayerPose(0, -60, 0, 0);
    sim.player.fireCooldownSec = 0;
    sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect(revTarget.hp).toBeLessThan(revTarget.maxHp);

    // Thumper GL launches arcing 40mm grenade projectile
    sim.setActiveWeapon("thumper-gl");
    sim.player.fireCooldownSec = 0;
    sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect(sim.projectiles.some((p) => p.kind === "thumper")).toBe(true);

    // 2. Katana & Fire Axe melees
    sim.enemies = [];
    const katanaTarget = spawnRoamer(0, -57.8);
    sim.setPlayerPose(0, -60, 0, 0);
    const katanaEv = sim.step(FIXED_DT, emptyInput({ meleePressed: true }));
    expect(
      katanaEv.some(
        (e) => e.type === "melee-swing" && e.meleeWeapon === "katana" && e.hitCount > 0,
      ),
    ).toBe(true);
    expect(katanaTarget.hp).toBeLessThan(katanaTarget.maxHp);

    sim.setLoadout({ melee: "fire-axe" });
    sim.player.meleeCooldownSec = 0;
    sim.player.meleeSwingSec = 0;
    const axeTarget = sim.spawnSpecialEnemy("goon", 0, -57.6);
    expect(axeTarget).not.toBeNull();
    if (!axeTarget) {
      throw new Error("Expected axeTarget");
    }
    sim.step(FIXED_DT, emptyInput({ meleePressed: true }));
    expect(axeTarget.hp).toBeLessThan(axeTarget.maxHp);
    expect(axeTarget.staggerSec).toBeGreaterThan(0);

    // 3. Molotov shatters into fire pool & Bait Grenade lures horde within 24m
    sim.enemies = [];
    sim.projectiles = [];
    sim.groundFirePatches = [];
    sim.setLoadout({ throwable: "molotov" });
    sim.player.meleeSwingSec = 0;
    sim.player.meleeHitstopSec = 0;
    sim.player.grenades = 3;
    sim.player.grenadeCooldownSec = 0;
    throwAndRelease(sim);
    expect(sim.projectiles.some((p) => p.kind === "molotov")).toBe(true);
    const molotovEv = stepFrames(sim, 90, emptyInput());
    expect(molotovEv.some((e) => e.type === "molotov-shatter")).toBe(true);
    expect(sim.groundFirePatches.length).toBeGreaterThan(0);

    sim.setLoadout({ throwable: "bait-grenade" });
    sim.enemies = [];
    sim.setPlayerPose(0, -60, 0, 0);
    sim.player.grenadeCooldownSec = 0;
    throwAndRelease(sim);
    expect(sim.projectiles.some((p) => p.kind === "bait-grenade")).toBe(true);
    stepFrames(sim, 60, emptyInput());
    expect(sim.baitLure.active).toBe(true);
    const luredZombie = spawnRoamer(sim.baitLure.x + 8, sim.baitLure.z);
    const initBaitDist = Math.hypot(luredZombie.x - sim.baitLure.x, luredZombie.z - sim.baitLure.z);
    stepFrames(sim, 25, emptyInput());
    const afterBaitDist = Math.hypot(
      luredZombie.x - sim.baitLure.x,
      luredZombie.z - sim.baitLure.z,
    );
    expect(afterBaitDist).toBeLessThan(initBaitDist);

    // 4. Crouch & Dodge i-frames
    sim.setCrouching(true);
    expect(sim.player.crouching).toBe(true);
    sim.setCrouching(false);
    expect(sim.triggerDodge(1, 0)).toBe(true);
    expect(sim.player.dodgeSec).toBeGreaterThan(0.15);
    const hpBeforeDodgeHit = sim.player.hp;
    sim.triggerPlayerHurtFrom(5, sim.player.z, 30);
    expect(sim.player.hp).toBe(hpBeforeDodgeHit);

    // 5. Attenuated explosive self-damage in mission vs skipped in Hub
    sim.player.dodgeSec = 0;
    sim.player.hp = 100;
    const barrel = sim.barrels.find((b) => !b.exploded);
    if (barrel) {
      sim.setPlayerPose(barrel.x, barrel.z - 3.0, 0, 0.25);
      sim.setActiveWeapon("assault-rifle");
      sim.player.fireCooldownSec = 0;
      sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
      expect(barrel.exploded).toBe(true);
      expect(sim.player.hp).toBeLessThan(100);
      expect(sim.player.hp).toBeGreaterThanOrEqual(72);
    }

    sim.enterHub("strike");
    sim.player.hp = 100;
    const hubBarrel = sim.barrels.find((b) => !b.exploded);
    if (hubBarrel) {
      sim.setPlayerPose(hubBarrel.x, hubBarrel.z - 3.0, 0, 0.25);
      sim.player.fireCooldownSec = 0;
      sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
      expect(hubBarrel.exploded).toBe(true);
      expect(sim.player.hp).toBe(100);
    }
  });

  it("applies Class XP, all 8 Lv 5/10/15 Skill Morphs, kill-accelerated skill recharge, and Sludgite weapon rarity upgrades (G1/G2)", () => {
    const sim = new SludgeSquadSimulation("strike", 905);
    sim.grantSludgite(500);
    expect(sim.sludgite).toBe(500);
    expect(sim.upgradeWeaponRarity("assault-rifle")).toBe(true);
    expect(sim.weaponTiers["assault-rifle"]).toBe(1);
    expect(sim.sludgite).toBeLessThan(500);

    // Level 15 Mastery reduces cooldown by 15%
    sim.grantClassXp("strike", 4000);
    sim.setSkillMorph("strike", "strike-shatterblast");
    sim.startMission("strike", "sludge-valley");
    sim.enemies = [];
    sim.setPlayerPose(0, -60, 0, 0);
    sim.spawnSpecialEnemy("goon", 0, -50);
    sim.triggerClassSkill();
    expect(sim.player.skillCooldownSec).toBeLessThan(14);
    const shatterEv = stepFrames(sim, 45, emptyInput());
    expect(shatterEv.filter((e) => e.type === "explosion" && e.kind === "fireball").length).toBe(4);

    // Kill accelerates active skill cooldown (-0.75s regular)
    const spawnRoamer = (x: number, z: number) => {
      sim.spawnHordeAround(x, z, 1, false, 0);
      const spawned = sim.enemies[sim.enemies.length - 1];
      if (!spawned) {
        throw new Error("Expected roamer");
      }
      spawned.x = x;
      spawned.z = z;
      return spawned;
    };
    sim.player.skillCooldownSec = 8.0;
    const killTarget = spawnRoamer(0, -54);
    killTarget.hp = 1;
    sim.setPlayerPose(0, -60, 0, 0);
    sim.player.fireCooldownSec = 0;
    sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect(sim.player.skillCooldownSec).toBeLessThanOrEqual(7.3);

    // Strike Lv 10 Plasma Sentinel Orb
    sim.setSkillMorph("strike", "strike-sentinel");
    sim.player.skillCooldownSec = 0;
    sim.triggerClassSkill();
    expect(sim.drone.active).toBe(true);

    // Operator EMP Arc Drone & Overclock
    sim.startMission("operator", "sludge-valley");
    sim.setSkillMorph("operator", "operator-emp-drone");
    sim.enemies = [];
    const empTarget = spawnRoamer(sim.player.x + 3, sim.player.z + 3);
    sim.triggerClassSkill();
    stepFrames(sim, 80, emptyInput());
    expect(sim.drone.active).toBe(true);
    expect(empTarget.hp).toBeLessThan(empTarget.maxHp);

    // Medic Emergency Aid revives downed bot & Overcharge Dome heals above 100 up to 140
    sim.startMission("medic", "sludge-valley");
    sim.setSkillMorph("medic", "medic-emergency-aid");
    expect(sim.setSquadmateDowned(0, true)).toBe(true);
    sim.triggerClassSkill();
    expect(sim.squadmates[0]?.downed).toBe(false);

    sim.setSkillMorph("medic", "medic-overcharge-dome");
    sim.player.skillCooldownSec = 0;
    sim.player.hp = 100;
    sim.triggerClassSkill();
    stepFrames(sim, 40, emptyInput());
    expect(sim.player.hp).toBeGreaterThan(100);

    // Defender Aegis mobile dome follows player & reduces incoming damage by 35%
    sim.startMission("defender", "sludge-valley");
    sim.setSkillMorph("defender", "defender-aegis");
    sim.triggerClassSkill();
    sim.setPlayerPose(4, -55, 0, 0);
    sim.step(FIXED_DT, emptyInput());
    expect(sim.barricade.x).toBeCloseTo(sim.player.x, 1);
    sim.player.hp = 100;
    sim.triggerPlayerHurtFrom(4, -50, 20);
    expect(sim.player.hp).toBe(87); // 20 * 0.65 = 13 dmg

    // Defender Triad wide 8.5m shock perimeter
    sim.setSkillMorph("defender", "defender-triad");
    sim.player.skillCooldownSec = 0;
    sim.enemies = [];
    sim.setPlayerPose(0, -60, 0, 0);
    sim.triggerClassSkill();
    const triadTarget = spawnRoamer(sim.barricade.x + 7.5, sim.barricade.z);
    stepFrames(sim, 20, emptyInput());
    expect(triadTarget.hp).toBeLessThan(triadTarget.maxHp);

    // Mission completion commits Sludgite & Class XP rewards
    const prevSludgite = sim.sludgite;
    const prevXp = sim.classXp.defender;
    sim.triggerVictory();
    expect(sim.lastEarnedSludgite).toBeGreaterThan(0);
    expect(sim.lastEarnedXp).toBeGreaterThan(0);
    expect(sim.sludgite).toBeGreaterThan(prevSludgite);
    expect(sim.classXp.defender).toBeGreaterThan(prevXp);
  });

  it("simulates Skunk aura + tank pop, Snare vine root + rescue, Stalker laser sniper, 2-whisker avoidance, and zero-alloc HUD snapshot (G7)", () => {
    const sim = new SludgeSquadSimulation("strike", 906);
    sim.startMission("strike", "sludge-valley");
    sim.enemies = [];

    // 1. Skunk buffs nearby ally; dorsal tank hit pops tank & strips aura
    const spawnRoamer = (x: number, z: number) => {
      sim.spawnHordeAround(x, z, 1, false, 0);
      const spawned = sim.enemies[sim.enemies.length - 1];
      if (!spawned) {
        throw new Error("Expected roamer");
      }
      spawned.x = x;
      spawned.z = z;
      return spawned;
    };
    const skunk = sim.spawnSpecialEnemy("skunk", 0, -52);
    expect(skunk).not.toBeNull();
    if (!skunk) {
      throw new Error("Expected skunk");
    }
    const ally = spawnRoamer(3, -52);
    expect(skunk.tankIntact).toBe(true);
    sim.step(FIXED_DT, emptyInput());
    expect(ally.skunkBuffedSec).toBeGreaterThan(0);

    // Shoot Skunk dorsal tank height to pop it
    sim.setPlayerPose(0, -58, 0, 0.04);
    sim.setActiveWeapon("mk110-sniper");
    sim.player.fireCooldownSec = 0;
    const popEv = sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
    expect(skunk.tankIntact).toBe(false);
    expect(popEv.some((e) => e.type === "skunk-hiss")).toBe(true);
    expect(ally.staggerSec).toBeGreaterThan(0);

    // 2. Snare roots player & melee frees player (or bot prioritizes Snare)
    sim.enemies = [];
    sim.setPlayerPose(0, -60, 0, 0);
    const snare = sim.spawnSpecialEnemy("snare", 0, -55);
    expect(snare).not.toBeNull();
    if (!snare) {
      throw new Error("Expected snare");
    }
    snare.attackCooldownSec = 0;
    const snareEv = sim.step(FIXED_DT, emptyInput());
    expect(snareEv.some((e) => e.type === "snare-vine-snap")).toBe(true);
    expect(sim.player.snaredByEnemyId).toBe(snare.id);

    // Two melee swings cut the vine free (35 + 35 >= 65 break HP)
    sim.player.meleeCooldownSec = 0;
    sim.step(FIXED_DT, emptyInput({ meleePressed: true }));
    sim.player.meleeCooldownSec = 0;
    sim.player.meleeSwingSec = 0;
    sim.step(FIXED_DT, emptyInput({ meleePressed: true }));
    expect(sim.player.snaredByEnemyId).toBeNull();

    // 3. Stalker locks 1.45s red laser telegraph and fires lethal spike
    sim.enemies = [];
    sim.setPlayerPose(0, -60, 0, 0);
    const stalker = sim.spawnSpecialEnemy("stalker", 0, -34);
    expect(stalker).not.toBeNull();
    if (!stalker) {
      throw new Error("Expected stalker");
    }
    stalker.attackCooldownSec = 0;
    const stalkerEv = sim.step(FIXED_DT, emptyInput());
    expect(stalkerEv.some((e) => e.type === "stalker-screech")).toBe(true);
    expect(stalker.stalkerTelegraphSec).toBeGreaterThan(1.3);

    sim.player.hp = 100;
    stepFrames(sim, Math.ceil(1.6 / FIXED_DT), emptyInput());
    expect(sim.player.hp).toBeLessThan(100);

    // 4. 2-Whisker obstacle avoidance steers enemy around a collider
    sim.enemies = [];
    const box = sim.world.colliders.find((c) => c.kind !== "blast-gate" && c.minZ < -20);
    if (box) {
      const cx = (box.minX + box.maxX) * 0.5;
      sim.setPlayerPose(cx, box.minZ - 4, 0, 0);
      const walker = spawnRoamer(cx, box.maxZ + 0.9);
      stepFrames(sim, 30, emptyInput());
      expect(walker.stuckSec > 0 || Math.abs(walker.x - cx) > 0.15).toBe(true);
    }

    // 5. Zero-alloc getHudSnapshot() returns exact same snapshot object & populates new telemetry
    sim.setBarracksTab("loadout");
    sim.setJukeboxTrack("boss");
    const snapA = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    const snapB = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(snapA).toBe(snapB);
    expect(snapA.compassPois?.length ?? 0).toBeGreaterThan(0);
    expect(snapA.squadDebrief?.length).toBe(4);
    expect(snapA.barracksTab).toBe("loadout");
    expect(snapA.jukeboxTrack).toBe("boss");
  });

  it("unifies context prompt vs hold priority, relaxes repair cone, uses 1.8s/1.35s repair windows, and guards damageEnemy & progression caps", () => {
    const sim = new SludgeSquadSimulation("strike", 951);
    sim.startMission("strike", "sludge-valley");
    sim.godMode = true;
    sim.enemies = [];
    sim.setVehiclePose(0, -50, 0, 0);

    // 1. Revive outranks refuel-vehicle in BOTH prompt and active hold target
    const fuelCan = sim.spawnFuelCan(0, -50);
    fuelCan.carried = true;
    sim.player.carryingFuelCanId = fuelCan.id;
    const mate = sim.squadmates[0];
    expect(mate).toBeDefined();
    if (mate) {
      mate.downed = true;
      mate.hp = 0;
      mate.bleedoutSec = 20;
      mate.x = -2.2;
      mate.z = -50;
    }
    sim.setPlayerPose(-2.2, -50, Math.PI * 0.5, 0);
    const revPriorityHud = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(revPriorityHud.prompt?.kind).toBe("revive-squadmate");
    sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true, interactOrReloadHeld: true }));
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).interactHoldKind).toBe(
      "revive-squadmate",
    );
    sim.step(FIXED_DT, emptyInput());
    if (mate) {
      mate.downed = false;
      mate.hp = mate.maxHp;
      mate.x = 12;
      mate.z = -50;
    }

    // 2. Fuel can pickup next to vehicle side door outranks enter-vehicle in BOTH prompt and hold
    sim.player.carryingFuelCanId = null;
    fuelCan.carried = false;
    fuelCan.consumed = false;
    fuelCan.x = -2.2;
    fuelCan.z = -50;
    sim.setPlayerPose(-2.2, -50, Math.PI * 0.5, 0);
    const fuelPriorityHud = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(fuelPriorityHud.prompt?.kind).toBe("pickup-fuel-can");
    sim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true, interactOrReloadHeld: true }));
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).interactHoldKind).toBe(
      "pickup-fuel-can",
    );
    sim.step(FIXED_DT, emptyInput());
    fuelCan.consumed = true;

    // 3. Relaxed damaged vehicle repair facing cone (dotToCenter >= -0.25) outranks nearby 360° fort pad
    //    and uses 1.8s hold window (Strike) vs 1.35s hold window (Operator)
    sim.vehicle.armor = Math.round(sim.vehicle.maxArmor * 0.4);
    sim.spareParts = 4;
    const fortPad = sim.fortifications[0];
    expect(fortPad).toBeDefined();
    if (fortPad) {
      fortPad.built = false;
      Object.assign(fortPad, { x: 0, z: -47.2 });
    }
    // Stand at front hood (local z = +2.6) facing perpendicular-ish (yaw = +1.72 -> dotToCenter ≈ -0.15)
    sim.setPlayerPose(0, -47.4, 1.72, 0);
    const repairHud = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(repairHud.prompt?.kind).toBe("repair-vehicle");
    expect(repairHud.interactHoldDurationSec).toBeCloseTo(1.8, 2);

    // Holding for 0.9s keeps repair skill-check active (does NOT prematurely finish!)
    holdInteract(sim, 0.9, false);
    expect(sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0).interactHoldKind).toBe(
      "repair-vehicle",
    );
    expect(sim.repairSkillCheck.active).toBe(true);
    expect(sim.vehicle.armor).toBe(Math.round(sim.vehicle.maxArmor * 0.4));
    // Complete remaining hold
    holdInteract(sim, 1.0, true);
    expect(sim.vehicle.armor).toBeGreaterThan(Math.round(sim.vehicle.maxArmor * 0.7));

    // Operator class gets 1.35s repair hold window
    const opSim = new SludgeSquadSimulation("operator", 952);
    opSim.startMission("operator", "sludge-valley");
    opSim.enemies = [];
    opSim.setVehiclePose(0, -50, 0, 0);
    opSim.vehicle.armor = Math.round(opSim.vehicle.maxArmor * 0.4);
    opSim.setPlayerPose(0, -47.4, 1.72, 0);
    const opRepairHud = opSim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    expect(opRepairHud.prompt?.kind).toBe("repair-vehicle");
    expect(opRepairHud.interactHoldDurationSec).toBeCloseTo(1.35, 2);

    // 4. damageEnemy ignores NaN, Infinity, 0, and negative amounts
    sim.spawnHordeAround(0, -35, 1, false, 0);
    const enemy = sim.enemies[0];
    expect(enemy).toBeDefined();
    if (enemy) {
      const hpBefore = enemy.hp;
      const internal = sim as unknown as {
        damageEnemy: (
          target: typeof enemy,
          amount: number,
          crit: boolean,
          roadkill: boolean,
          melee: boolean,
          knockX: number,
          knockZ: number,
          knockback: number,
        ) => boolean;
      };
      expect(internal.damageEnemy(enemy, Number.NaN, false, false, false, 0, 1, 0)).toBe(true);
      expect(
        internal.damageEnemy(enemy, Number.POSITIVE_INFINITY, false, false, false, 0, 1, 0),
      ).toBe(true);
      expect(internal.damageEnemy(enemy, -50, false, false, false, 0, 1, 0)).toBe(true);
      expect(internal.damageEnemy(enemy, 0, false, false, false, 0, 1, 0)).toBe(true);
      expect(enemy.alive).toBe(true);
      expect(enemy.hp).toBe(hpBefore);
    }

    // 5. Progression sludgite & classXp safely cap at 9,999,999 and reject non-finite values
    sim.grantSludgite(Number.NaN);
    sim.grantSludgite(-100);
    sim.grantSludgite(50_000_000);
    expect(sim.sludgite).toBe(9_999_999);
    sim.grantClassXp("strike", Number.POSITIVE_INFINITY);
    sim.grantClassXp("strike", 50_000_000);
    expect(sim.classXp.strike).toBe(9_999_999);
  });

  it("accumulates exact fractional DoT damage at 60 Hz for Mud, Acid, and Snare without 60-120 DPS rounding or double ticks (P0 G7)", () => {
    // 1. Snare single tick deals ~6 DPS (NEVER 60 or 120 DPS!) over 60 frames = 1.0s
    const snareSim = new SludgeSquadSimulation("strike", 960);
    snareSim.startMission("strike", "sludge-valley");
    snareSim.enemies = [];
    for (const mate of snareSim.squadmates) {
      mate.x = 60;
      mate.z = 60;
    }
    snareSim.setPlayerPose(0, -60, 0, 0);
    const snare = snareSim.spawnSpecialEnemy("snare", 0, -55);
    expect(snare).not.toBeNull();
    if (!snare) return;
    snare.hp = 600;
    snare.maxHp = 600;
    snare.attackCooldownSec = 0;
    snareSim.step(FIXED_DT, emptyInput());
    expect(snareSim.player.snaredByEnemyId).toBe(snare.id);
    const hpStartSnare = snareSim.player.hp;
    stepFrames(snareSim, 60, emptyInput()); // 1.0s at 60 Hz
    const snareLoss = hpStartSnare - snareSim.player.hp;
    expect(snareLoss).toBeGreaterThanOrEqual(5);
    expect(snareLoss).toBeLessThanOrEqual(7);
    expect(snareSim.player.downed).toBe(false);

    // 2. Acid puddle deals ~11 DPS at 60 Hz (NEVER 60 DPS!)
    const acidSim = new SludgeSquadSimulation("strike", 961);
    acidSim.startMission("strike", "sludge-valley");
    acidSim.enemies = [];
    acidSim.setPlayerPose(0, -60, 0, 0);
    acidSim.acidPuddles.push({
      id: 9001,
      x: 0,
      z: -60,
      radius: 3.5,
      ttlSec: 5,
      maxTtlSec: 5,
    });
    const hpStartAcid = acidSim.player.hp;
    stepFrames(acidSim, 60, emptyInput()); // 1.0s at 60 Hz
    const acidLoss = hpStartAcid - acidSim.player.hp;
    expect(acidLoss).toBeGreaterThanOrEqual(10);
    expect(acidLoss).toBeLessThanOrEqual(12);

    // 3. Mud contamination >= 75 deals ~3 DPS at 60 Hz (NEVER 60 DPS!)
    const mudSim = new SludgeSquadSimulation("strike", 962);
    mudSim.startMission("strike", "sludge-valley");
    mudSim.enemies = [];
    const mudZone = mudSim.world.mudZones[0];
    expect(mudZone).toBeDefined();
    if (mudZone) {
      mudSim.setPlayerPose(mudZone.x, mudZone.z, 0, 0);
      mudSim.player.sludgeContamination = 85;
      const hpStartMud = mudSim.player.hp;
      stepFrames(mudSim, 60, emptyInput()); // 1.0s at 60 Hz
      const mudLoss = hpStartMud - mudSim.player.hp;
      expect(mudLoss).toBeGreaterThanOrEqual(2);
      expect(mudLoss).toBeLessThanOrEqual(4);
    }
  });

  it("enforces wall occlusion and objective damage (Nests, Barrels, Blast Gate) on Thunder bed flamethrower (P1 G4)", () => {
    const sim = new SludgeSquadSimulation("strike", 963);
    sim.startMission("strike", "sludge-valley");
    sim.enemies = [];
    sim.selectVehicle("thunder");
    sim.setInVehicle(true);

    // 1. Enemy behind solid outpost-wall-nw (x in [-25.4, -5.0], z in [-49.0, -47.6]) is occluded
    sim.setVehiclePose(-12, -53, 0, 0);
    sim.spawnHordeAround(-12, -44, 1, false, 0);
    const hiddenEnemy = sim.enemies[0];
    expect(hiddenEnemy).toBeDefined();
    if (hiddenEnemy) {
      hiddenEnemy.x = -12;
      hiddenEnemy.z = -44;
      const hpBefore = hiddenEnemy.hp;
      stepFrames(sim, 10, emptyInput({ fireHeld: true }));
      expect(hiddenEnemy.hp).toBe(hpBefore);
      expect(hiddenEnemy.burnSec).toBe(0);
    }

    // 2. Open Sludge Nest in front of Thunder takes damage
    const nest = sim.nests[0];
    expect(nest).toBeDefined();
    if (nest) {
      sim.setVehiclePose(nest.x, nest.z - 10, 0, 0);
      const nestHpBefore = nest.hp;
      stepFrames(sim, 10, emptyInput({ fireHeld: true }));
      expect(nest.hp).toBeLessThan(nestHpBefore);
    }

    // 3. Open Red Barrel detonates from Thunder bed flamethrower
    const barrel = sim.barrels.find((b) => !b.exploded);
    expect(barrel).toBeDefined();
    if (barrel) {
      sim.setVehiclePose(barrel.x, barrel.z - 8, 0, 0);
      stepFrames(sim, 10, emptyInput({ fireHeld: true }));
      expect(barrel.exploded).toBe(true);
    }

    // 4. Closed Blast Gate takes damage from Thunder bed flamethrower
    sim.blastGateOpen = false;
    sim.blastGateHp = 220;
    sim.setVehiclePose(0, sim.world.blastGateCenter.z - 10, 0, 0);
    const gateHpBefore = sim.blastGateHp;
    stepFrames(sim, 10, emptyInput({ fireHeld: true }));
    expect(sim.blastGateHp).toBeLessThan(gateHpBefore);
  });

  it("replenishes bot spare parts, enforces fort costs, uses bot medkits, and resolves bot bleedout into Sludge Cocoon respawn (P1 G5)", () => {
    const sim = new SludgeSquadSimulation("strike", 964);
    sim.startMission("strike", "sludge-valley");
    sim.enemies = [];
    sim.openBlastGate();

    // 1. 1-part bots CANNOT build a 2-part Auto-Turret for free
    const twoPartFort = sim.fortifications.find((f) => f.cost === 2);
    expect(twoPartFort).toBeDefined();
    if (twoPartFort) {
      for (const mate of sim.squadmates) {
        mate.spareParts = 1;
        mate.x = twoPartFort.x;
        mate.z = twoPartFort.z - 2;
      }
      sim.setPlayerPose(twoPartFort.x, twoPartFort.z - 6, 0, 0);
      sim.activePing = {
        id: 501,
        kind: "fortification",
        label: twoPartFort.label,
        x: twoPartFort.x,
        y: 1,
        z: twoPartFort.z,
        ttlSec: 10,
        maxTtlSec: 12,
        targetEnemyId: null,
        targetFortId: twoPartFort.id,
      };
      stepFrames(sim, 40, emptyInput());
      expect(twoPartFort.built).toBe(false);

      // 2. Opening a Supply Crate replenishes bot spareParts (+1 -> 2), now bot CAN build & spends exact 2 parts!
      const crate = sim.crates[0];
      expect(crate).toBeDefined();
      if (crate) {
        sim.setPlayerPose(crate.x, crate.z - 1.6, 0, 0);
        holdInteract(sim, 0.8);
        expect(sim.squadmates.every((m) => m.spareParts === 2)).toBe(true);
      }

      for (const mate of sim.squadmates) {
        mate.x = twoPartFort.x;
        mate.z = twoPartFort.z - 2;
      }
      sim.setPlayerPose(twoPartFort.x, twoPartFort.z - 6, 0, 0);
      sim.activePing = {
        id: 502,
        kind: "fortification",
        label: twoPartFort.label,
        x: twoPartFort.x,
        y: 1,
        z: twoPartFort.z,
        ttlSec: 10,
        maxTtlSec: 12,
        targetEnemyId: null,
        targetFortId: twoPartFort.id,
      };
      stepFrames(sim, 40, emptyInput());
      expect(twoPartFort.built).toBe(true);
      expect(sim.squadmates.some((m) => m.spareParts === 0)).toBe(true);
    }

    // 3. Injured bot consumes its own medkit to self-heal
    const injuredBot = sim.squadmates[0];
    expect(injuredBot).toBeDefined();
    if (injuredBot) {
      injuredBot.medkits = 1;
      injuredBot.hp = Math.round(injuredBot.maxHp * 0.25);
      const medEv = sim.step(FIXED_DT, emptyInput());
      expect(medEv.some((e) => e.type === "medkit-used")).toBe(true);
      expect(injuredBot.medkits).toBe(0);
      expect(injuredBot.hp).toBeGreaterThan(Math.round(injuredBot.maxHp * 0.6));
    }

    // 4. Downed bot hitting 0s bleedout transitions to Sludge Cocoon and respawns after countdown
    const cocoonBot = sim.squadmates[1];
    expect(cocoonBot).toBeDefined();
    if (cocoonBot) {
      // Keep other bots far away so they don't manually revive cocoonBot before bleedout hits 0
      for (const other of sim.squadmates) {
        if (other.index !== cocoonBot.index) {
          other.x = -60;
          other.z = -60;
        }
      }
      sim.setPlayerPose(-60, -60, 0, 0);
      cocoonBot.x = 20;
      cocoonBot.z = 20;
      cocoonBot.downed = true;
      cocoonBot.bleedoutSec = FIXED_DT * 0.5;
      sim.step(FIXED_DT, emptyInput());
      expect(cocoonBot.cocooned).toBe(true);
      expect(cocoonBot.cocoonRespawnSec).toBeGreaterThan(0);

      cocoonBot.cocoonRespawnSec = FIXED_DT * 0.5;
      const freeEv = sim.step(FIXED_DT, emptyInput());
      expect(freeEv.some((e) => e.type === "player-revived")).toBe(true);
      expect(cocoonBot.downed).toBe(false);
      expect(cocoonBot.cocooned).toBe(false);
      expect(cocoonBot.hp).toBeGreaterThan(0);
    }
  });

  it("grants 4 full revivable hearts, player Sludge Cocoon respawn, physical extraction boarding, Sludge Seed XP, EMP bull-rush stun, and 1-part fort reload (P1 G1/G6/G8/G9/G10)", () => {
    const sim = new SludgeSquadSimulation("strike", 965);
    sim.startMission("strike", "sludge-valley");
    sim.enemies = [];

    // 1. All 4 hearts grant 4 revivable downs; only the 5th knock (when hearts === 0) causes defeat
    for (let downNum = 1; downNum <= 4; downNum += 1) {
      sim.player.hp = 1;
      sim.triggerPlayerHurtFrom(0, -56, 25);
      sim.step(FIXED_DT, emptyInput());
      expect(sim.mode).toBe("playing");
      expect(sim.player.downed).toBe(true);
      expect(sim.player.hearts).toBe(4 - downNum);
      sim.setPlayerDowned(false);
    }
    expect(sim.player.hearts).toBe(0);
    sim.player.hp = 1;
    sim.triggerPlayerHurtFrom(0, -56, 25);
    sim.step(FIXED_DT, emptyInput());
    expect(sim.mode).toBe("defeat");

    // 2. Player bleeding out while bots survive & hearts > 0 enters Sludge Cocoon and respawns instead of defeat
    const cocoonSim = new SludgeSquadSimulation("strike", 966);
    cocoonSim.startMission("strike", "sludge-valley");
    cocoonSim.enemies = [];
    cocoonSim.setPlayerPose(0, -60, 0, 0);
    for (const mate of cocoonSim.squadmates) {
      mate.x = 12;
      mate.z = -60;
    }
    cocoonSim.setPlayerDowned(true);
    expect(cocoonSim.player.hearts).toBe(3);
    cocoonSim.player.bleedoutSec = FIXED_DT * 0.5;
    cocoonSim.step(FIXED_DT, emptyInput());
    expect(cocoonSim.mode).toBe("playing");
    expect(cocoonSim.player.cocooned).toBe(true);
    expect(cocoonSim.player.cocoonSec).toBeGreaterThan(0);
    cocoonSim.player.cocoonSec = FIXED_DT * 0.5;
    const respawnEv = cocoonSim.step(FIXED_DT, emptyInput());
    expect(respawnEv.some((e) => e.type === "player-revived")).toBe(true);
    expect(cocoonSim.player.downed).toBe(false);
    expect(cocoonSim.player.cocooned).toBe(false);

    // 3. Maverick EMP stuns a charging Slob Boss Bull Rush
    const empSim = new SludgeSquadSimulation("operator", 967);
    empSim.startMission("operator", "sludge-valley");
    empSim.enemies = [];
    empSim.setVehiclePose(0, 62, 0, 0);
    empSim.setInVehicle(true);
    empSim.spawnSlobBossAt(0, 68, 0);
    const boss = empSim.enemies.find((e) => e.kind === "slob-boss");
    expect(boss).toBeDefined();
    if (!boss) return;
    boss.bossAttackKind = "charge-rush";
    boss.bossAttackTimerSec = 1.5;
    empSim.vehicle.empCooldownSec = 0;
    empSim.step(FIXED_DT, emptyInput({ empPressed: true }));
    expect(boss.bossAttackKind).toBe("charge-stun");

    // 4. Empty ammo fort reload charges 1 Spare Part and blocks free 0-part reload
    const fortSim = new SludgeSquadSimulation("operator", 968);
    fortSim.startMission("operator", "sludge-valley");
    fortSim.enemies = [];
    fortSim.spareParts = 3;
    const turretSlot = fortSim.fortifications[1];
    expect(turretSlot).toBeDefined();
    if (turretSlot) {
      fortSim.cycleNearbyFortificationKind(turretSlot.id, "auto-turret");
      expect(fortSim.buildFortification(turretSlot.id)).toBe(true); // costs 2 -> 1 left
      fortSim.setFortificationAmmo(turretSlot.id, 0);
      turretSlot.hp = turretSlot.maxHp;
      fortSim.spareParts = 0;
      fortSim.setPlayerPose(turretSlot.x, turretSlot.z - 1.5, 0, 0);
      holdInteract(fortSim, 0.8);
      expect(turretSlot.ammo).toBe(0); // refused free reload at 0 parts!
      fortSim.spareParts = 1;
      holdInteract(fortSim, 0.8);
      expect(turretSlot.ammo).toBe(turretSlot.maxAmmo);
      expect(fortSim.spareParts).toBe(0);
    }

    // 5. Extraction requires physical arrival inside inner boarding pad + awards Sludge Seed Class XP
    const extSim = new SludgeSquadSimulation("strike", 969);
    extSim.startMission("strike", "sludge-valley");
    extSim.enemies = [];
    extSim.pickupSludgeSeed();
    extSim.triggerExtractionPhase();
    // Stand on outer perimeter (8m away: inside radius=10m, outside boarding pad=4.2m)
    extSim.setPlayerPose(
      extSim.world.extractionCenter.x + 8,
      extSim.world.extractionCenter.z,
      0,
      0,
    );
    extSim.extractionRemainingSec = FIXED_DT * 0.5;
    stepFrames(extSim, 20, emptyInput());
    expect(extSim.extractionRemainingSec).toBe(0);
    expect(extSim.extractionReadyToBoard).toBe(true);
    expect(extSim.mode).toBe("playing"); // NO passive outer-ring auto-win!

    // Move physically onto the landed chopper boarding pad -> wins & grants +150 Sludge Seed XP!
    extSim.setPlayerPose(extSim.world.extractionCenter.x, extSim.world.extractionCenter.z, 0, 0);
    stepFrames(extSim, 180, emptyInput());
    expect(extSim.mode).toBe("victory");
    const baseWin = new SludgeSquadSimulation("strike", 969);
    baseWin.startMission("strike", "sludge-valley");
    baseWin.triggerVictory();
    expect(extSim.lastEarnedXp - baseWin.lastEarnedXp).toBe(150);
  });

  it("emits flamethrower audio on Thunder turret, mud-slip wheelspin under throttle only, and AR mag-out at 0.34 reload progress", () => {
    // 1. Thunder emits weapon-fire flamethrower (not turret-fire); Maverick & Ambulance emit turret-fire
    const vehSim = new SludgeSquadSimulation("operator", 971);
    vehSim.startMission("operator", "sludge-valley");
    vehSim.enemies = [];
    vehSim.selectVehicle("thunder");
    vehSim.setInVehicle(true);
    vehSim.setVehiclePose(0, -50, 0, 0);
    const thunderEvents = stepFrames(vehSim, 6, emptyInput({ fireHeld: true }));
    expect(thunderEvents.some((e) => e.type === "weapon-fire" && e.weapon === "flamethrower")).toBe(
      true,
    );
    expect(thunderEvents.some((e) => e.type === "turret-fire")).toBe(false);

    vehSim.selectVehicle("ambulance");
    vehSim.vehicle.turretCooldownSec = 0;
    const ambEvents = stepFrames(vehSim, 6, emptyInput({ fireHeld: true }));
    expect(ambEvents.some((e) => e.type === "turret-fire")).toBe(true);

    // 2. Mud-bogged vehicle spins wheels realistically under forward/reverse throttle, and does NOT phantom-spin when parked
    const mudSim = new SludgeSquadSimulation("operator", 972);
    mudSim.startMission("operator", "sludge-valley");
    mudSim.godMode = true;
    mudSim.enemies = [];
    mudSim.setInVehicle(true);
    mudSim.setVehiclePose(-12, -20, 0, 0);
    // Warm up wheelSlip in mud under forward throttle (moveY = -1 => throttle = +1)
    let speedOnlyAccum = 0;
    const spinStart = mudSim.vehicle.wheelSpin;
    for (let f = 0; f < 25; f += 1) {
      mudSim.step(FIXED_DT, emptyInput({ moveY: -1 }));
      speedOnlyAccum += mudSim.vehicle.speed * FIXED_DT * 1.4;
    }
    const actualForwardDelta = mudSim.vehicle.wheelSpin - spinStart;
    expect(mudSim.vehicle.inMud).toBe(true);
    expect(mudSim.vehicle.wheelSlip).toBeGreaterThan(0.45);
    expect(actualForwardDelta).toBeGreaterThan(speedOnlyAccum + 1.5);

    // Reverse throttle in mud spins wheels backward
    const revStart = mudSim.vehicle.wheelSpin;
    for (let f = 0; f < 25; f += 1) {
      mudSim.step(FIXED_DT, emptyInput({ moveY: 1 }));
    }
    expect(mudSim.vehicle.wheelSpin).toBeLessThan(revStart - 1.0);

    // Zero throttle parked in mud does NOT phantom-spin wheels
    mudSim.setVehiclePose(-12, -20, 0, 0);
    stepFrames(mudSim, 30, emptyInput());
    const parkedSpin = mudSim.vehicle.wheelSpin;
    stepFrames(mudSim, 20, emptyInput());
    expect(Math.abs(mudSim.vehicle.wheelSpin - parkedSpin)).toBeLessThan(0.05);

    // 3. M4 assault-rifle fires mag-out at progress >= 0.34 (not 0.20), while keris-smg keeps 0.20
    const reloadSim = new SludgeSquadSimulation("strike", 973);
    reloadSim.startMission("strike", "sludge-valley");
    reloadSim.godMode = true;
    reloadSim.enemies = [];
    reloadSim.setActiveWeapon("assault-rifle");
    reloadSim.player.ammo["assault-rifle"].mag = 10;
    reloadSim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    const arDur = reloadSim.player.reloadDurationSec;
    expect(arDur).toBeGreaterThan(0);

    let arMagOutProgress = -1;
    for (let f = 0; f < 160; f += 1) {
      const evs = reloadSim.step(FIXED_DT, emptyInput());
      const prog =
        reloadSim.player.reloadDurationSec > 0
          ? 1 - reloadSim.player.reloadingSec / reloadSim.player.reloadDurationSec
          : 1;
      if (
        evs.some(
          (e) => e.type === "reload-stage" && e.weapon === "assault-rifle" && e.stage === "mag-out",
        )
      ) {
        arMagOutProgress = prog;
        break;
      }
    }
    expect(arMagOutProgress).toBeGreaterThanOrEqual(0.34);
    expect(arMagOutProgress).toBeLessThan(0.42);

    // keris-smg still emits mag-out around 0.20
    reloadSim.setActiveWeapon("keris-smg");
    reloadSim.player.ammo["keris-smg"].mag = 5;
    reloadSim.step(FIXED_DT, emptyInput({ interactOrReloadPressed: true }));
    let smgMagOutProgress = -1;
    for (let f = 0; f < 160; f += 1) {
      const evs = reloadSim.step(FIXED_DT, emptyInput());
      const prog =
        reloadSim.player.reloadDurationSec > 0
          ? 1 - reloadSim.player.reloadingSec / reloadSim.player.reloadDurationSec
          : 1;
      if (
        evs.some(
          (e) => e.type === "reload-stage" && e.weapon === "keris-smg" && e.stage === "mag-out",
        )
      ) {
        smgMagOutProgress = prog;
        break;
      }
    }
    expect(smgMagOutProgress).toBeGreaterThanOrEqual(0.2);
    expect(smgMagOutProgress).toBeLessThan(0.28);
  });
});

describe("SludgeSquadSimulation audit fixes (2026-12)", () => {
  /** A started mission with no enemies, spawns, squadmates or barrels, so one behaviour can be watched. */
  function arena(
    operation: OperationId = "sludge-valley",
    classId: CommandoClassId = "strike",
  ): SludgeSquadSimulation {
    const sim = new SludgeSquadSimulation(classId, 41, operation);
    sim.startMission(classId, operation);
    sim.squadmates.length = 0;
    sim.barrels = [];
    hush(sim);
    return sim;
  }

  function hush(sim: SludgeSquadSimulation): void {
    sim.enemies = [];
    for (const nest of sim.nests) {
      nest.spawnTimerSec = 1e9;
    }
  }

  function addEnemy(
    sim: SludgeSquadSimulation,
    x: number,
    z: number,
    kind: EnemyKind = "roamer",
    hp = 1e5,
  ): EnemySimState {
    sim.spawnHordeAround(x, z, 1);
    const spawned = sim.enemies.at(-1);
    if (!spawned) throw new Error("spawnHordeAround added nothing");
    const enemy: EnemySimState = { ...spawned, kind };
    sim.enemies[sim.enemies.length - 1] = enemy;
    enemy.emergeSec = 0;
    enemy.x = x;
    enemy.z = z;
    enemy.y = sampleTerrainHeight(x, z);
    enemy.hp = hp;
    enemy.maxHp = hp;
    return enemy;
  }

  function eventsOf<T extends SimEvent["type"]>(
    events: readonly SimEvent[],
    type: T,
  ): Extract<SimEvent, { type: T }>[] {
    return events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
  }

  const DRIVE = emptyInput({ moveY: -1 });

  describe("vehicle contact", () => {
    // The Blast Gate wall runs along x at z = 10.6; the truck drives along its south face
    function scrape(deg: number, hz: number): { speed: number; moved: number } {
      const sim = arena();
      sim.setVehiclePose(9, 8.3, Math.PI / 2 - (deg * Math.PI) / 180, 14);
      sim.setInVehicle(true);
      const startX = sim.vehicle.x;
      stepFrames(sim, Math.round(1.5 * hz), DRIVE, 1 / hz);
      return { speed: sim.vehicle.speed, moved: sim.vehicle.x - startX };
    }

    it.each([3, 15, 30])("slides along a wall hit at %i degrees and keeps driving", (deg) => {
      const fast = scrape(deg, 60);
      const slow = scrape(deg, 30);
      expect(fast.speed).toBeGreaterThan(9);
      expect(fast.moved).toBeGreaterThan(14);
      expect(slow.moved / fast.moved).toBeGreaterThan(0.93);
      expect(slow.moved / fast.moved).toBeLessThan(1.07);
    });

    it("stops dead when driven straight into the wall, and can reverse out", () => {
      const sim = arena();
      sim.setVehiclePose(-40, 2, 0, 14);
      sim.setInVehicle(true);
      stepFrames(sim, 60, DRIVE);
      expect(Math.abs(sim.vehicle.speed)).toBeLessThan(1);
      const wallZ = sim.vehicle.z;
      stepFrames(sim, 60, emptyInput({ moveY: 1 }));
      expect(sim.vehicle.z).toBeLessThan(wallZ - 2);
    });

    it("slides past a boulder clipped with the corner", () => {
      const sim = arena("slob-blitz");
      const boulder = sim.world.boulders.find((b) => {
        for (let dz = -12; dz <= 8; dz += 1) {
          const r = resolveCircleWorldCollisions(
            sim.world,
            false,
            b.x + b.colliderRadius + 3.4,
            b.z + dz,
            2.2,
          );
          if (r.collided || sampleMudFactor(sim.world, b.x, b.z + dz) > 0) return false;
        }
        return true;
      });
      if (!boulder) throw new Error("no boulder with an open lane");
      sim.setVehiclePose(boulder.x + boulder.colliderRadius + 1.6, boulder.z - 11, 0, 14);
      sim.setInVehicle(true);
      stepFrames(sim, 90, DRIVE);
      expect(sim.vehicle.z).toBeGreaterThan(boulder.z + 3);
    });
  });

  it("drives out of every operation's spawn on the opening heading without touching anything", () => {
    for (const operation of ["sludge-valley", "red-tide", "slob-blitz"] as const) {
      const sim = arena(operation);
      const startX = sim.vehicle.x;
      const startZ = sim.vehicle.z;
      const startYaw = sim.vehicle.yaw;
      sim.setInVehicle(true);
      for (let i = 0; i < 220; i += 1) {
        hush(sim);
        sim.step(FIXED_DT, DRIVE);
      }
      // Any contact turns the nose along the surface it touched
      expect(sim.vehicle.yaw, operation).toBeCloseTo(startYaw, 6);
      const travelled = Math.hypot(sim.vehicle.x - startX, sim.vehicle.z - startZ);
      expect(travelled, operation).toBeGreaterThan(24);
    }
  });

  describe("vehicle clingers", () => {
    it("are not killed as roadkill by the vehicle they hang on", () => {
      const sim = arena();
      sim.setVehiclePose(0, -44, 0, 0);
      sim.setInVehicle(true);
      sim.attachVehicleClinger(4);
      const events = stepFrames(sim, 150, DRIVE);
      expect(sim.vehicle.clingerCount).toBe(4);
      expect(eventsOf(events, "enemy-killed")).toHaveLength(0);
    });

    it("can be shaken off by swerving at the speed a loaded truck reaches", () => {
      const sim = arena();
      sim.setVehiclePose(0, -44, 0, 8);
      sim.setInVehicle(true);
      sim.attachVehicleClinger(4);
      stepFrames(sim, 30, DRIVE);
      expect(sim.vehicle.clingerCount).toBe(4);
      stepFrames(sim, 75, emptyInput({ moveY: -1, moveX: 1 }));
      expect(sim.vehicle.clingerCount).toBe(0);
    });
  });

  describe("siege and boss balance", () => {
    it("lets only one stalker line up a laser at a time", () => {
      const sim = arena("red-tide");
      sim.godMode = true;
      const { x, z } = sim.player;
      const pack = [-6, 0, 6].map((dx) => sim.spawnSpecialEnemy("stalker", x + dx, z + 14));
      let shots = 0;
      for (let i = 0; i < 60 * 12; i += 1) {
        for (const event of sim.step(FIXED_DT, emptyInput())) {
          if (event.type === "stalker-screech") shots += 1;
        }
        for (const stalker of pack) if (stalker) stalker.hp = stalker.maxHp;
        const aiming = sim.enemies.filter((e) => e.alive && e.stalkerTelegraphSec > 0);
        expect(aiming.length).toBeLessThanOrEqual(1);
      }
      expect(shots).toBeGreaterThan(4);
    });

    it("sends flank pushes through a church wave no faster than every five seconds", () => {
      const sim = arena("red-tide");
      sim.godMode = true;
      sim.setChurchWave(1);
      const pushes: number[] = [];
      for (let i = 0; i < 60 * 21; i += 1) {
        for (const event of sim.step(FIXED_DT, emptyInput())) {
          if (event.type === "horde-roar" && event.z === 56) pushes.push(i / 60);
        }
      }
      expect(pushes.length).toBeGreaterThanOrEqual(3);
      expect(pushes.length).toBeLessThanOrEqual(4);
      for (let i = 1; i < pushes.length; i += 1) {
        expect((pushes[i] ?? 0) - (pushes[i - 1] ?? 0)).toBeGreaterThan(4.9);
      }
    });

    it("leaves time to breathe between pushes at the extraction", () => {
      const sim = arena("sludge-valley");
      sim.godMode = true;
      sim.openBlastGate();
      sim.triggerExtractionPhase();
      const pushes: number[] = [];
      for (let i = 0; i < 60 * 24; i += 1) {
        for (const event of sim.step(FIXED_DT, emptyInput())) {
          if (event.type === "horde-roar") pushes.push(i / 60);
        }
      }
      expect(pushes.length).toBeGreaterThanOrEqual(3);
      for (let i = 1; i < pushes.length; i += 1) {
        expect((pushes[i] ?? 0) - (pushes[i - 1] ?? 0)).toBeGreaterThan(5.5);
      }
    });

    it("raises zombies where they can reach the player, not behind the churchyard walls", () => {
      const nav = createNavField();
      let spawned = 0;
      let sealedOff = 0;
      for (const side of [-16, 16]) {
        for (let round = 0; round < 40; round += 1) {
          const sim = arena("red-tide");
          sim.godMode = true;
          sim.openBlastGate();
          sim.setPlayerPose(0, 46, 0);
          for (let i = 0; i < round; i += 1) sim.spawnHordeAround(side, 56, 1);
          sim.step(FIXED_DT, emptyInput());
          sim.enemies = [];
          sim.spawnHordeAround(side, 56, 8);
          updateNavField(nav, sim.world, true, 0, 46);
          for (const enemy of sim.enemies) {
            spawned += 1;
            if (!Number.isFinite(sampleNavDistance(nav, enemy.x, enemy.z))) sealedOff += 1;
          }
        }
      }
      expect(spawned).toBeGreaterThan(500);
      expect(sealedOff / spawned).toBeLessThan(0.002);
    });

    it("keeps the boss alive for a real fight against every mounted gun", () => {
      const times: string[] = [];
      for (const kind of ["maverick", "thunder", "ambulance"] as const) {
        const sim = arena("sludge-valley");
        sim.godMode = true;
        sim.openBlastGate();
        sim.selectVehicle(kind);
        const { x, z } = sim.world.extractionCenter;
        sim.spawnSlobBossAt(x, z);
        const boss = sim.enemies.find((e) => e.kind === "slob-boss");
        if (!boss) throw new Error("no boss");
        sim.vehicle.x = x;
        sim.vehicle.z = z - 9;
        sim.vehicle.yaw = 0;
        sim.setInVehicle(true);
        sim.vehicle.turretYaw = 0;
        let sec = 0;
        while (boss.alive && sec < 60) {
          boss.x = x;
          boss.z = z;
          boss.bossAttackKind = "none";
          sim.vehicle.turretYaw = 0;
          sim.vehicle.turretPitch = 0;
          sim.vehicle.x = x;
          sim.vehicle.z = z - 9;
          sim.vehicle.fuel = sim.vehicle.maxFuel;
          sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
          sec += FIXED_DT;
        }
        expect(boss.alive, kind).toBe(false);
        times.push(`${kind} ${sec.toFixed(1)}`);
        expect(sec, times.join()).toBeGreaterThan(10);
        expect(sec, kind).toBeLessThan(45);
      }
    });
  });

  describe("solid boss", () => {
    function withBoss(operation: OperationId = "sludge-valley"): {
      sim: SludgeSquadSimulation;
      boss: EnemySimState;
    } {
      const sim = arena(operation);
      sim.godMode = true;
      sim.openBlastGate();
      const { x, z } = sim.world.extractionCenter;
      sim.spawnSlobBossAt(x, z);
      const boss = sim.enemies.find((e) => e.kind === "slob-boss");
      if (!boss) throw new Error("no boss");
      return { sim, boss };
    }

    /** Smallest distance between his middle and the player's eye over the steps. */
    function closest(
      sim: SludgeSquadSimulation,
      boss: EnemySimState,
      frames: number,
      input: (i: number) => SimInputFrame,
    ): number {
      let least = Infinity;
      for (let i = 0; i < frames; i += 1) {
        sim.step(FIXED_DT, input(i));
        least = Math.min(least, Math.hypot(sim.player.x - boss.x, sim.player.z - boss.z));
      }
      return least;
    }

    const towards = (sim: SludgeSquadSimulation, boss: EnemySimState): number =>
      Math.atan2(boss.x - sim.player.x, boss.z - sim.player.z);

    it("cannot be walked, sprinted or dodged through", () => {
      const { sim, boss } = withBoss();
      sim.setPlayerPose(boss.x, boss.z - 7, 0);
      const least = closest(sim, boss, 600, (i) => {
        sim.player.yaw = towards(sim, boss);
        return emptyInput({ moveY: -1, sprintHeld: true, dodgePressed: i % 60 === 0 });
      });
      expect(least).toBeGreaterThan(BOSS_BODY_RADIUS_M + 0.5);
      expect(least).toBeLessThan(4);
    });

    it("stops at the player instead of running over the camera when he charges", () => {
      for (const operation of ["sludge-valley", "red-tide", "slob-blitz"] as const) {
        for (const bearing of [0, 1, 2, 3, 4, 5]) {
          const { sim, boss } = withBoss(operation);
          const { x, z } = sim.world.extractionCenter;
          sim.setPlayerPose(x + Math.sin(bearing) * 9, z + Math.cos(bearing) * 9, 0);
          boss.bossAttackKind = "charge-windup";
          boss.bossAttackTimerSec = 0.02;
          expect(
            closest(sim, boss, 240, () => emptyInput()),
            operation,
          ).toBeGreaterThan(BOSS_BODY_RADIUS_M + 0.5);
        }
      }
    });

    it("lets a player he has backed into a corner get out", () => {
      const { sim, boss } = withBoss();
      const wall = sim.world.colliders.find((c) => c.kind === "wall" && c.maxX - c.minX > 20);
      if (!wall) throw new Error("no wall");
      // A made-up corner between the wall's south face and a slab
      const x = (wall.minX + wall.maxX) / 2;
      const z = wall.minZ;
      const slab = { id: "corner", kind: "wall", height: 6, minX: x, maxX: x + 1 } as const;
      sim.world = {
        ...sim.world,
        colliders: [...sim.world.colliders, { ...slab, minZ: z - 12, maxZ: z }],
      };
      sim.setPlayerPose(x - 0.6, z - 0.6, 0);
      boss.x = x - 2.3;
      boss.z = z - 2.3;
      boss.bossAttackKind = "slam-windup";
      boss.bossAttackTimerSec = 5;
      closest(sim, boss, 150, () => {
        sim.player.yaw = -Math.PI / 2;
        return emptyInput({ moveY: -1 });
      });
      expect(sim.player.x).toBeLessThan(x - 4);
    });

    it("bumps a ramming vehicle back and never lets it drive through him", () => {
      const { sim, boss } = withBoss();
      sim.setVehiclePose(boss.x, boss.z - 16, 0, 16);
      sim.setInVehicle(true);
      const before = boss.hp;
      let backwards = false;
      let least = Infinity;
      for (let i = 0; i < 240; i += 1) {
        boss.attackCooldownSec = 9;
        sim.step(FIXED_DT, emptyInput({ moveY: -1 }));
        backwards ||= sim.vehicle.speed < -1;
        least = Math.min(least, Math.hypot(sim.vehicle.x - boss.x, sim.vehicle.z - boss.z));
      }
      expect(backwards).toBe(true);
      expect(boss.hp).toBeLessThan(before);
      // Half the hull's width plus his body: nothing of the hull is ever inside him
      expect(least).toBeGreaterThan(1.28 + BOSS_BODY_RADIUS_M - 0.02);
    });
  });

  it("lands the chopper on nobody and shows it on the ground before the mission ends", () => {
    for (const [dx, dz] of [
      [0, 0],
      [-5, 3.4],
      [-5, 2.2],
      [3, 4],
    ] as const) {
      const sim = arena();
      sim.godMode = true;
      sim.triggerExtractionPhase();
      hush(sim);
      const pad = sim.world.extractionCenter;
      sim.setPlayerPose(pad.x + dx, pad.z + dz, 0);
      sim.extractionRemainingSec = 14;
      let landedSec = 0;
      let last = { x: sim.player.x, z: sim.player.z };
      for (let i = 0; i < 60 * 25 && sim.mode === "playing"; i += 1) {
        const home = Math.atan2(pad.x - sim.player.x, pad.z - 1 - sim.player.z);
        sim.player.yaw = home;
        const ready = sim.extractionReadyToBoard;
        hush(sim);
        sim.step(FIXED_DT, emptyInput({ moveY: ready ? -1 : 0 }));
        // Eased aside, not teleported
        expect(Math.hypot(sim.player.x - last.x, sim.player.z - last.z)).toBeLessThan(0.3);
        last = { x: sim.player.x, z: sim.player.z };
        if (sim.extractionReadyToBoard) {
          landedSec += FIXED_DT;
          const inX = Math.abs(sim.player.x - pad.x - CHOPPER_BODY.x) < CHOPPER_BODY.halfX;
          const inZ = Math.abs(sim.player.z - pad.z - CHOPPER_BODY.z) < CHOPPER_BODY.halfZ;
          expect(inX && inZ).toBe(false);
        }
      }
      expect(sim.mode).toBe("victory");
      expect(landedSec).toBeGreaterThan(1.8);
      expect(landedSec).toBeLessThan(5);
    }
  });

  it("stands a crouching player up when they go down", () => {
    const sim = arena();
    sim.setCrouching(true);
    sim.setPlayerDowned(true);
    expect(sim.player.crouching).toBe(false);
  });

  it("makes trees and roadside rocks solid for people, vehicles and squadmates alike", () => {
    for (const operation of ["sludge-valley", "red-tide", "slob-blitz"] as const) {
      const sim = arena(operation);
      const { world } = sim;
      const free = { x: 0, z: 0, collided: false };
      const inReach = (p: { x: number; z: number }): boolean =>
        Math.max(Math.abs(p.x), Math.abs(p.z)) < world.arenaHalfExtent - 1;
      const solids = [
        ...getWorldPines(world)
          .filter(inReach)
          .map((p) => ({ ...p, r: p.trunkRadius })),
        ...getWorldRocks(world)
          .filter(inReach)
          .map((p) => ({ ...p, r: Math.min(p.solidX, p.solidZ) })),
      ];
      expect(solids.length).toBeGreaterThan(20);
      for (const { x, z, r } of solids) {
        resolveCircleWorldCollisions(world, true, x + r * 0.5, z, 0.55, free);
        expect(free.collided, `${operation} ${String(x)},${String(z)}`).toBe(true);
      }
      const places = [
        ...world.nestSpawns,
        ...world.fortificationSlots,
        ...world.crateSpawns,
        ...world.barrelSpawns,
        ...world.fuelCanSpawns,
        world.playerSpawn,
        world.maverickSpawn,
        world.sludgeSeedSpawn,
      ];
      const nav = createNavField();
      updateNavField(nav, world, true, world.playerSpawn.x, world.playerSpawn.z);
      for (const p of places) {
        expect(
          sampleNavDistance(nav, p.x, p.z),
          `${operation} ${String(p.x)},${String(p.z)}`,
        ).toBeLessThan(400);
        for (const s of solids) {
          expect(Math.hypot(p.x - s.x, p.z - s.z)).toBeGreaterThan(s.r + 0.9);
        }
      }
      const pad = world.extractionCenter;
      for (const s of solids) {
        expect(Math.hypot(pad.x - s.x, pad.z - s.z)).toBeGreaterThan(pad.radius);
      }
    }
  });

  it("stops bullets at a roadside rock", () => {
    const sim = arena();
    const rock = getWorldRocks(sim.world).find((r) => r.x < -40 && r.z < 0);
    if (!rock) throw new Error("no rock");
    const y = sampleTerrainHeight(rock.x, rock.z) + 1;
    const hit = raycastRocks(sim.world, rock.x - 12, y, rock.z, 1, 0, 0, 30);
    expect(hit).toBeCloseTo(12 - rock.solidX, 5);
    expect(raycastRocks(sim.world, rock.x - 12, y + 12, rock.z, 1, 0, 0, 30)).toBeNull();
  });

  describe("vehicle aim", () => {
    /** Points the active camera's crosshair at the enemy and counts hits over two seconds of fire. */
    function hitsFrom(mode: "chase" | "cab", bearingRad: number, distance: number): number {
      const sim = arena();
      sim.setVehiclePose(60, -36, 0, 0);
      sim.setInVehicle(true);
      sim.setVehicleCameraMode(mode);
      const v = sim.vehicle;
      const homeX = v.x;
      const homeZ = v.z;
      const x = homeX + Math.sin(bearingRad) * distance;
      const z = homeZ + Math.cos(bearingRad) * distance;
      const enemy = addEnemy(sim, x, z);
      const pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
      const aim = (): void => {
        for (let i = 0; i < 12; i += 1) {
          if (mode === "chase") {
            const half = sim.world.arenaHalfExtent;
            computeVehicleChaseCameraPose(half, v.x, v.y, v.z, v.turretYaw, v.turretPitch, pose);
          } else {
            computeVehicleCabCameraPose(
              v.kind,
              v.x,
              v.y - v.mudDepth * VEHICLE_MUD_SINK_M,
              v.z,
              v.yaw,
              v.turretYaw,
              v.turretPitch,
              v.pitchTilt,
              v.rollTilt,
              pose,
            );
          }
          const dx = x - pose.x;
          const dz = z - pose.z;
          const dy = enemy.y + enemy.height * 0.55 - pose.y;
          v.turretYaw += Math.atan2(dx, dz) - pose.yaw;
          const pitch = v.turretPitch + Math.atan2(-dy, Math.hypot(dx, dz)) - pose.pitch;
          v.turretPitch = Math.max(-0.52, Math.min(0.24, pitch));
        }
      };
      aim();
      let hits = 0;
      for (let i = 0; i < 120; i += 1) {
        enemy.x = x;
        enemy.z = z;
        enemy.emergeSec = 0.5;
        v.x = homeX;
        v.z = homeZ;
        v.speed = 0;
        const before = enemy.hp;
        sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
        if (enemy.hp < before) hits += 1;
      }
      return hits;
    }

    it.each([5, 10, 25])("cab shots land on the cab crosshair at %i m", (distance) => {
      expect(hitsFrom("cab", 0, distance)).toBeGreaterThan(15);
      expect(hitsFrom("cab", 0.8, distance)).toBeGreaterThan(15);
    });

    it.each([3, 6, 20])("chase shots land on the chase crosshair at %i m", (distance) => {
      expect(hitsFrom("chase", 0, distance)).toBeGreaterThan(15);
      expect(hitsFrom("chase", Math.PI / 2, distance)).toBeGreaterThan(15);
    });

    it("pings what the cab crosshair points at", () => {
      const sim = arena();
      sim.setVehiclePose(-45, -30, 0, 0);
      sim.setInVehicle(true);
      sim.setVehicleCameraMode("cab");
      const v = sim.vehicle;
      const pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
      v.turretYaw = -1;
      v.turretPitch = 0.2;
      computeVehicleCabCameraPose(
        v.kind,
        v.x,
        v.y - v.mudDepth * VEHICLE_MUD_SINK_M,
        v.z,
        v.yaw,
        v.turretYaw,
        v.turretPitch,
        v.pitchTilt,
        v.rollTilt,
        pose,
      );
      expect(sim.triggerPingAtAim()).toBe(true);
      const ping = sim.activePing;
      if (ping?.kind !== "move") throw new Error("expected a ground ping");
      const range = Math.hypot(ping.x - pose.x, ping.z - pose.z);
      const sideways =
        (ping.x - pose.x) * Math.cos(pose.yaw) - (ping.z - pose.z) * Math.sin(pose.yaw);
      expect(range).toBeGreaterThan(3);
      expect(Math.abs(sideways)).toBeLessThan(0.15);
    });
  });

  describe("walking around walls", () => {
    it("squadmates reach a downed player on the far side of the gate wall", () => {
      const sim = new SludgeSquadSimulation("strike", 41);
      sim.startMission("strike", "sludge-valley");
      sim.openBlastGate();
      sim.barrels = [];
      sim.setPlayerPose(-28, 16, 0);
      for (const mate of sim.squadmates) {
        mate.x = -28 + mate.index * 2;
        mate.z = 9.5;
      }
      sim.setPlayerDowned(true);
      let elapsed = 0;
      while (sim.player.downed && elapsed < 15) {
        hush(sim);
        sim.step(FIXED_DT, emptyInput());
        elapsed += FIXED_DT;
      }
      expect(sim.player.downed).toBe(false);
      expect(sim.player.cocooned).toBe(false);
      expect(elapsed).toBeLessThan(9);
    });

    it("zombies walk through the open gate to a player behind the wall", () => {
      const sim = arena();
      sim.godMode = true;
      sim.openBlastGate();
      sim.setPlayerPose(-26, 20, 0);
      const enemy = addEnemy(sim, -26, 4);
      for (let i = 0; i < 60 * 25; i += 1) {
        sim.enemies = [enemy];
        sim.step(FIXED_DT, emptyInput());
        if (Math.hypot(enemy.x - sim.player.x, enemy.z - sim.player.z) < 3) break;
      }
      expect(Math.hypot(enemy.x - sim.player.x, enemy.z - sim.player.z)).toBeLessThan(3);
    });

    it("a zombie wedged between two obstacles backs out", () => {
      const sim = arena("slob-blitz");
      sim.godMode = true;
      sim.setPlayerPose(0, 68, 0);
      const enemy = addEnemy(sim, -22.02, 62.88, "sprinter");
      for (let i = 0; i < 60 * 15; i += 1) {
        sim.enemies = [enemy];
        sim.step(FIXED_DT, emptyInput());
      }
      expect(Math.hypot(enemy.x - sim.player.x, enemy.z - sim.player.z)).toBeLessThan(4);
    });
  });

  it("a squadmate shoots the zombie it can see when a nearer one is hidden behind a wall", () => {
    const sim = new SludgeSquadSimulation("strike", 41);
    sim.startMission("strike", "sludge-valley");
    sim.godMode = true;
    sim.squadmates.length = 1;
    const mate = sim.squadmates[0];
    if (!mate) throw new Error("no squadmate");
    sim.setPlayerPose(-40, 6, 0);
    hush(sim);
    const visible = addEnemy(sim, -34, -2);
    const hidden = addEnemy(sim, -40, 15.5);
    const events: SimEvent[] = [];
    for (let i = 0; i < 180; i += 1) {
      sim.enemies = [visible, hidden];
      mate.x = -40;
      mate.z = 8;
      Object.assign(visible, { x: -34, z: -2, emergeSec: 1 });
      Object.assign(hidden, { x: -40, z: 15.5, emergeSec: 1 });
      events.push(...sim.step(FIXED_DT, emptyInput()));
    }
    expect(visible.hp).toBeLessThan(visible.maxHp);
    expect(hidden.hp).toBe(hidden.maxHp);

    // Each of those shots is audible from where the squadmate stands
    const shots = eventsOf(events, "squad-fire");
    expect(shots.length).toBeGreaterThanOrEqual(4);
    expect(shots[0]?.classId).toBe(mate.classId);
    expect(shots[0]?.x).toBeCloseTo(-40, 0);
    expect(shots[0]?.z).toBeCloseTo(8, 0);
    // ...and none of them lights up the player's own hitmarker
    expect(eventsOf(events, "enemy-hit")).toHaveLength(0);
    expect(sim.player.hitMarkerSec).toBe(0);
  });

  it("credits squadmate kills to the squadmate in the debrief", () => {
    const sim = new SludgeSquadSimulation("strike", 41);
    sim.startMission("strike", "sludge-valley");
    sim.godMode = true;
    sim.setPlayerPose(-45, -30, 0);
    hush(sim);
    const targets = [0, 1, 2, 3, 4, 5].map((k) =>
      addEnemy(sim, -50 + k * 2, -16 - k, "roamer", 20),
    );
    for (let i = 0; i < 900 && targets.some((e) => e.alive); i += 1) {
      sim.enemies = targets.filter((e) => sim.enemies.includes(e));
      sim.step(FIXED_DT, emptyInput());
    }
    const debrief = sim.getHudSnapshot(false, "xbox", DEFAULT_PROGRESS, 0).squadDebrief ?? [];
    expect(sim.stats.kills).toBe(6);
    expect(debrief.find((d) => d.isPlayer)?.kills).toBe(0);
    expect(debrief.reduce((sum, d) => sum + d.kills, 0)).toBe(6);
  });

  describe("sound events", () => {
    it("spaces footsteps by the ground covered in each gait", () => {
      const strideOf = (input: SimInputFrame, crouch = false): number => {
        const sim = arena();
        sim.setPlayerPose(0, -58, 0);
        sim.setCrouching(crouch);
        const stepZ: number[] = [];
        for (let i = 0; i < 150; i += 1) {
          const events = sim.step(FIXED_DT, input);
          if (eventsOf(events, "footstep").length > 0) stepZ.push(sim.player.z);
        }
        return ((stepZ.at(-1) ?? 0) - (stepZ[0] ?? 0)) / (stepZ.length - 1);
      };
      const walk = strideOf(DRIVE);
      const sprint = strideOf(emptyInput({ moveY: -1, sprintHeld: true }));
      const crouch = strideOf(DRIVE, true);
      expect(walk).toBeGreaterThan(1.9);
      expect(walk).toBeLessThan(3);
      expect(sprint).toBeGreaterThan(walk);
      expect(crouch).toBeLessThan(walk);
    });

    it("takes no steps while pushing against a wall", () => {
      const sim = arena();
      sim.setPlayerPose(-40, 9.9, 0);
      stepFrames(sim, 30, DRIVE);
      const events = stepFrames(sim, 120, DRIVE);
      expect(eventsOf(events, "footstep").length).toBeLessThanOrEqual(1);
    });

    it("reports jump, landing strength and dodge", () => {
      const sim = arena();
      sim.setPlayerPose(0, -58, 0);
      const hop = sim.step(FIXED_DT, emptyInput({ jumpPressed: true }));
      expect(eventsOf(hop, "player-jump")).toHaveLength(1);
      const flatLanding = eventsOf(stepFrames(sim, 90), "player-land");
      expect(flatLanding).toHaveLength(1);

      sim.player.y += 6;
      const hardLanding = eventsOf(stepFrames(sim, 120), "player-land");
      expect(hardLanding).toHaveLength(1);
      expect(hardLanding[0]?.impact).toBeGreaterThan(flatLanding[0]?.impact ?? 1);

      const dodge = sim.step(FIXED_DT, emptyInput({ moveX: 1, dodgePressed: true }));
      expect(eventsOf(dodge, "player-dodge")).toHaveLength(1);
    });

    it("cycles the shotgun a moment after the shot, and not when a reload interrupts", () => {
      const sim = arena();
      sim.player.activeWeapon = "holo-shotgun";
      sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
      let cycleAt = -1;
      let peakRatio = 0;
      for (let i = 1; i <= 50; i += 1) {
        const events = sim.step(FIXED_DT, emptyInput());
        if (cycleAt < 0 && eventsOf(events, "weapon-cycle").length > 0) cycleAt = i * FIXED_DT;
        peakRatio = Math.max(peakRatio, sim.player.weaponCycleRatio ?? 0);
      }
      expect(cycleAt).toBeGreaterThan(0.2);
      expect(cycleAt).toBeLessThan(0.34);
      expect(peakRatio).toBeGreaterThan(0.9);
      expect(sim.player.weaponCycleRatio).toBe(0);

      sim.player.fireCooldownSec = 0;
      sim.step(FIXED_DT, emptyInput({ fireHeld: true }));
      sim.triggerDebugReload();
      expect(eventsOf(stepFrames(sim, 40), "weapon-cycle")).toHaveLength(0);
    });

    it("does not cycle after the last shell", () => {
      const sim = arena();
      sim.player.activeWeapon = "holo-shotgun";
      sim.player.ammo["holo-shotgun"].mag = 1;
      sim.player.ammo["holo-shotgun"].reserve = 0;
      const events = [
        ...sim.step(FIXED_DT, emptyInput({ fireHeld: true })),
        ...stepFrames(sim, 40),
      ];
      expect(eventsOf(events, "weapon-fire")).toHaveLength(1);
      expect(eventsOf(events, "weapon-cycle")).toHaveLength(0);
    });

    it("names the thrown item and places every kill", () => {
      const sim = arena();
      sim.setPlayerPose(-60, -34, 0);
      sim.setLoadout({ throwable: "molotov" });
      const thrown = sim.step(FIXED_DT, emptyInput({ grenadePressed: true }));
      expect(eventsOf(thrown, "grenade-throw")).toEqual([
        { type: "grenade-throw", kind: "molotov" },
      ]);

      sim.player.fireCooldownSec = 0;
      const enemy = addEnemy(sim, -60, -28, "roamer", 1);
      const kills = eventsOf(
        stepFrames(sim, 20, emptyInput({ fireHeld: true, adsHeld: true })),
        "enemy-killed",
      );
      expect(kills).toHaveLength(1);
      expect(kills[0]?.x).toBeCloseTo(enemy.x, 0);
      expect(kills[0]?.z).toBeCloseTo(enemy.z, 0);
    });
  });

  it("keeps the dead boss in place with a counting death timer until the mission ends", () => {
    const sim = arena();
    sim.godMode = true;
    sim.openBlastGate();
    sim.spawnSlobBossAt(0, 62);
    const boss = sim.enemies.find((e) => e.kind === "slob-boss");
    if (!boss) throw new Error("no boss");
    sim.setPlayerPose(0, 40, 0);
    boss.hp = 1;
    stepFrames(sim, 60, emptyInput({ fireHeld: true, adsHeld: true }));
    expect(boss.alive).toBe(false);
    expect(boss.deathDurationSec).toBe(BOSS_DEATH_ANIM_SEC);
    expect(sim.stage).toBe("extraction");
    stepFrames(sim, 60 * 6);
    expect(sim.enemies).toContain(boss);
    expect(boss.deathElapsedSec).toBeGreaterThan(BOSS_DEATH_ANIM_SEC);
  });

  it("draws a goon slam as a ground slam, not a fireball", () => {
    const sim = arena();
    sim.godMode = true;
    sim.setPlayerPose(-45, -30, 0);
    const goon = sim.spawnGoonAt(-45, -26);
    goon.attackCooldownSec = 0;
    let slam: string | undefined;
    for (let i = 0; i < 240 && slam === undefined; i += 1) {
      sim.enemies = [goon];
      sim.step(FIXED_DT, emptyInput());
      slam = sim.explosions.find((e) => e.ttlSec > 0 && e.colorHex === "#FF5418")?.style;
    }
    expect(slam).toBe("ground-slam");
  });

  describe("balance", () => {
    it("the Blast Gate shrugs off a magazine of rifle fire but opens to the winch", () => {
      const sim = arena();
      const full = sim.blastGateHp;
      sim.setPlayerPose(0, 0, 0, 0);
      stepFrames(sim, 84, emptyInput({ fireHeld: true, adsHeld: true }));
      expect(sim.blastGateHp).toBeLessThan(full);
      expect(sim.blastGateHp).toBeGreaterThan(full * 0.75);

      sim.setVehiclePose(0, 2, 0, 0);
      sim.setInVehicle(true);
      stepFrames(sim, 120, emptyInput({ winchHeld: true }));
      expect(sim.blastGateOpen).toBe(true);
    });

    it("the Slob Boss lives long enough under full squad fire to make its first attack", () => {
      const sim = new SludgeSquadSimulation("strike", 41);
      sim.startMission("strike", "sludge-valley");
      sim.godMode = true;
      sim.openBlastGate();
      hush(sim);
      sim.setPlayerPose(0, 46, 0);
      sim.spawnSlobBossAt(0, 62);
      const boss = sim.enemies.find((e) => e.kind === "slob-boss");
      if (!boss) throw new Error("no boss");
      let attacks = 0;
      for (let i = 0; i < 60 * 20 && boss.alive && attacks === 0; i += 1) {
        const p = sim.player;
        p.ammo["assault-rifle"].mag = 30;
        p.yaw = Math.atan2(boss.x - p.x, boss.z - p.z);
        const drop = p.y + PLAYER_EYE_HEIGHT - (boss.y + boss.height * 0.6);
        p.pitch = Math.atan2(drop, Math.hypot(boss.x - p.x, boss.z - p.z));
        const events = sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
        attacks += eventsOf(events, "boss-attack").length;
      }
      expect(attacks).toBeGreaterThan(0);
    });

    it.each(["assault-rifle", "keris-smg", "flamethrower"] as const)(
      "%s fires at its rated speed whatever the frame rate",
      (weapon) => {
        const shotsAt = (hz: number): number => {
          const sim = arena();
          sim.player.activeWeapon = weapon;
          sim.player.yaw = Math.PI / 2;
          const magBefore = sim.player.ammo[weapon].mag;
          const seconds = 1;
          stepFrames(sim, seconds * hz, emptyInput({ fireHeld: true }), 1 / hz);
          return magBefore - sim.player.ammo[weapon].mag;
        };
        const nominal = 1 / WEAPON_SPECS[weapon].fireIntervalSec;
        for (const hz of [30, 45, 50, 60, 144]) {
          expect(Math.abs(shotsAt(hz) - nominal), `${String(hz)} Hz`).toBeLessThanOrEqual(1.01);
        }
      },
    );
  });

  describe("vehicle repair", () => {
    function beginRepair(armorRatio: number, wrecked: boolean): SludgeSquadSimulation {
      const sim = arena();
      const v = sim.vehicle;
      v.armor = v.maxArmor * armorRatio;
      if (wrecked) {
        v.disabledSec = 6;
        v.wrecked = true;
      }
      sim.setPlayerPose(v.x + Math.sin(v.yaw) * 3.2, v.z + Math.cos(v.yaw) * 3.2, v.yaw + Math.PI);
      return sim;
    }

    /** Holds repair and taps once in the good zone when asked; returns the armor ratio it ends on. */
    function finishRepair(sim: SludgeSquadSimulation, tapInZone: boolean): number {
      let tapped = false;
      for (let i = 0; i < 240; i += 1) {
        const check = sim.repairSkillCheck;
        const inZone =
          check.active && check.cursor > check.zoneStart + 0.04 && check.cursor < check.zoneEnd;
        const tap: boolean = tapInZone && !tapped && inZone;
        tapped ||= tap;
        const events = sim.step(
          FIXED_DT,
          emptyInput({
            interactOrReloadHeld: true,
            interactOrReloadPressed: i === 0,
            skillCheckTapPressed: tap,
          }),
        );
        if (eventsOf(events, "pickup-crate").length > 0) break;
      }
      return sim.vehicle.armor / sim.vehicle.maxArmor;
    }

    it.each([
      [0, true],
      [0.65, false],
      [0.3, false],
    ])("a good skill check at armor %d never ends worse than no check", (armor, wrecked) => {
      const plain = finishRepair(beginRepair(armor, wrecked), false);
      const skilled = finishRepair(beginRepair(armor, wrecked), true);
      expect(plain).toBeGreaterThan(armor);
      expect(skilled).toBeGreaterThanOrEqual(plain);
    });

    it("a supply crate clears the wreck, so the next field repair costs no part", () => {
      const sim = beginRepair(0, true);
      const crate = sim.crates[1];
      if (!crate) throw new Error("no crate");
      sim.setPlayerPose(crate.x, crate.z - 1.6, 0);
      holdInteract(sim, 1.2);
      expect(crate.available).toBe(false);
      expect(sim.vehicle.wrecked).toBe(false);
      expect(sim.vehicle.disabledSec).toBe(0);
    });
  });

  describe("standing back up", () => {
    function crowdedRevive(): SludgeSquadSimulation {
      const sim = arena();
      sim.setPlayerPose(-45, -30, 0);
      sim.setPlayerDowned(true);
      for (let k = 0; k < 5; k += 1) {
        const enemy = addEnemy(sim, -45 + Math.sin(k * 1.25), -30 + Math.cos(k * 1.25));
        enemy.attackCooldownSec = 0;
      }
      sim.setPlayerDowned(false);
      return sim;
    }

    it("takes no damage for the first two seconds", () => {
      const sim = crowdedRevive();
      const hp = sim.player.hp;
      stepFrames(sim, 120);
      expect(sim.player.hp).toBeGreaterThanOrEqual(hp);
      stepFrames(sim, 240);
      expect(sim.player.hp).toBeLessThan(hp);
    });

    it("gives the protection up early when the player attacks", () => {
      const sim = crowdedRevive();
      stepFrames(sim, 66, emptyInput({ fireHeld: true }));
      expect(sim.player.reviveGraceSec).toBe(0);
    });
  });

  it("does not hand the player a hitmarker for the auto-turret's shots", () => {
    const sim = arena();
    sim.godMode = true;
    sim.setPlayerPose(0, 60, 0);
    sim.spareParts = 9;
    const slot = sim.fortifications.find((f) => f.kind === "auto-turret");
    if (!slot) throw new Error("no auto-turret slot");
    expect(sim.buildFortification(slot.id)).toBe(true);
    const target = addEnemy(sim, slot.x + 5, slot.z - 6);
    let markerFrames = 0;
    const events: SimEvent[] = [];
    for (let i = 0; i < 180; i += 1) {
      sim.enemies = [target];
      events.push(...sim.step(FIXED_DT, emptyInput()));
      if (sim.player.hitMarkerSec > 0) markerFrames += 1;
    }
    expect(target.hp).toBeLessThan(target.maxHp);
    expect(eventsOf(events, "enemy-hit")).toHaveLength(0);
    expect(markerFrames).toBe(0);
  });

  it("the ambulance heal pulse never lowers overhealed HP", () => {
    const sim = arena("slob-blitz", "medic");
    expect(sim.vehicle.kind).toBe("ambulance");
    sim.setInVehicle(true);
    sim.player.hp = 150;
    sim.step(FIXED_DT, emptyInput({ empPressed: true }));
    expect(sim.player.hp).toBeGreaterThan(149);
  });

  it("boards the vehicle while carrying a fuel can when the tank is already full", () => {
    const sim = arena();
    const v = sim.vehicle;
    v.fuel = v.maxFuel;
    sim.giveFuelCan();
    sim.setPlayerPose(
      v.x - Math.cos(v.yaw) * 2.6,
      v.z + Math.sin(v.yaw) * 2.6,
      v.yaw + Math.PI / 2,
    );
    holdInteract(sim, 0.7);
    expect(sim.player.inVehicle).toBe(true);
  });

  it("only promises to build a pinged fortification when someone has the parts", () => {
    const sim = new SludgeSquadSimulation("strike", 41);
    sim.startMission("strike", "sludge-valley");
    hush(sim);
    const slot = sim.fortifications.find((f) => f.cost === 2);
    if (!slot) throw new Error("no two-part slot");
    const pingWith = (parts: number): string => {
      sim.setPlayerPose(slot.x, slot.z - 9, 0, 0.1);
      for (const mate of sim.squadmates) mate.spareParts = parts;
      sim.clearRadio();
      stepFrames(sim, 60 * 3);
      sim.setPlayerPose(slot.x, slot.z - 9, 0, 0.1);
      sim.step(FIXED_DT, emptyInput({ pingPressed: true }));
      expect(sim.activePing?.kind).toBe("fortification");
      return sim.radio?.text ?? "";
    };
    expect(pingWith(1)).toContain("needs 2 Spare Parts");
    expect(pingWith(2)).toContain("spend parts to build it");
  });

  it("reloads when asked while fire is held down", () => {
    const sim = arena();
    sim.player.yaw = Math.PI / 2;
    stepFrames(sim, 40, emptyInput({ fireHeld: true }));
    const mag = sim.player.ammo["assault-rifle"].mag;
    for (let i = 0; i < 24; i += 1) {
      sim.step(
        FIXED_DT,
        emptyInput({
          fireHeld: true,
          interactOrReloadPressed: i === 0,
          interactOrReloadHeld: i < 8,
        }),
      );
    }
    expect(sim.player.reloadingSec).toBeGreaterThan(0);
    stepFrames(sim, 200, emptyInput({ fireHeld: true }));
    expect(sim.player.ammo["assault-rifle"].mag).not.toBe(mag);
  });

  it("the live score starts at zero and does not tick down while idle", () => {
    const sim = arena();
    const scoreNow = (): number => sim.getHudSnapshot(false, "xbox", DEFAULT_PROGRESS, 0).score;
    expect(scoreNow()).toBe(0);
    sim.stats.kills = 5;
    const before = scoreNow();
    for (let i = 0; i < 600; i += 1) {
      hush(sim);
      sim.step(FIXED_DT, emptyInput());
    }
    expect(scoreNow()).toBe(before);
  });

  it("a held winch lets go at the pylon once instead of grabbing it again every frame", () => {
    const sim = arena();
    const pylon = sim.world.winchAnchors[0];
    if (!pylon) throw new Error("no pylon");
    sim.setVehiclePose(pylon.x, pylon.z - 8, 0, 0);
    sim.setInVehicle(true);
    let attachments = 0;
    let wasActive = false;
    const events: SimEvent[] = [];
    for (let i = 0; i < 600; i += 1) {
      events.push(...sim.step(FIXED_DT, emptyInput({ winchHeld: true })));
      if (sim.vehicle.winchActive && !wasActive) attachments += 1;
      wasActive = sim.vehicle.winchActive;
    }
    expect(attachments).toBe(1);
    expect(eventsOf(events, "winch-tick").length).toBeLessThan(30);

    // Letting go and pressing again still works
    sim.step(FIXED_DT, emptyInput());
    sim.setVehiclePose(pylon.x, pylon.z - 8, 0, 0);
    sim.step(FIXED_DT, emptyInput({ winchHeld: true }));
    expect(sim.vehicle.winchActive).toBe(true);
  });

  it("boulders stop bullets", () => {
    const sim = arena();
    let tested = 0;
    for (const boulder of sim.world.boulders) {
      const gap = boulder.colliderRadius + 1.9;
      const px = boulder.x;
      const pz = boulder.z - gap;
      const ez = boulder.z + gap;
      const open = [pz, ez].every(
        (z) => !resolveCircleWorldCollisions(sim.world, false, px, z, 0.6).collided,
      );
      const eyeY = sampleTerrainHeight(px, pz) + PLAYER_EYE_HEIGHT;
      const aimY = sampleTerrainHeight(px, ez) + 0.6;
      const rockY = sampleTerrainHeight(boulder.x, boulder.z);
      // Only rocks tall enough to cover the middle of the line of fire
      if (!open || (eyeY + aimY) / 2 > rockY + boulder.scaleY * 0.7) continue;
      sim.setPlayerPose(px, pz, 0, Math.atan2(eyeY - aimY, gap * 2));
      const enemy = addEnemy(sim, px, ez);
      for (let i = 0; i < 20; i += 1) {
        Object.assign(enemy, { x: px, z: ez, emergeSec: 1 });
        sim.enemies = [enemy];
        sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
      }
      expect(enemy.hp, boulder.id).toBe(enemy.maxHp);
      tested += 1;
    }
    expect(tested).toBeGreaterThan(0);
  });

  it("lets go of a throwable a moment after the press, and keeps it if the throw is interrupted", () => {
    const sim = new SludgeSquadSimulation("strike", 41);
    sim.startMission();
    sim.enemies = [];
    sim.nests.forEach((n) => (n.destroyed = true));
    const press = emptyInput({ grenadePressed: true });
    const inAir = () => sim.projectiles.filter((p) => p.kind === "grenade").length;
    const start = sim.player.grenades;

    // Held for the wind-up, then released along the aim at that moment
    expect(sim.step(FIXED_DT, press).some((e) => e.type === "grenade-throw")).toBe(true);
    stepFrames(sim, 5);
    expect([inAir(), sim.player.grenades]).toEqual([0, start]);
    sim.setPlayerPose(sim.player.x, sim.player.z, Math.PI / 2, 0);
    stepFrames(sim, 3);
    expect([inAir(), sim.player.grenades]).toEqual([1, start - 1]);
    const thrown = sim.projectiles.find((p) => p.kind === "grenade");
    expect(thrown?.vx ?? 0).toBeGreaterThan(15);

    // Mashing the button inside the cooldown throws nothing more
    stepFrames(sim, 30, press);
    expect(sim.player.grenades).toBe(start - 1);
    stepFrames(sim, 60);

    // Swapping weapons does not stop the left hand
    sim.step(FIXED_DT, press);
    sim.step(FIXED_DT, emptyInput({ cycleWeaponPressed: true }));
    stepFrames(sim, 10);
    expect(sim.player.grenades).toBe(start - 2);
    stepFrames(sim, 60);

    // Going down or boarding does: nothing is thrown, nothing is spent, and it is ready at once
    for (const interrupt of ["downed", "vehicle"] as const) {
      sim.projectiles = [];
      sim.step(FIXED_DT, press);
      if (interrupt === "downed") sim.setPlayerDowned(true);
      else sim.setInVehicle(true);
      stepFrames(sim, 12);
      expect([inAir(), sim.player.grenades], interrupt).toEqual([0, start - 2]);
      if (interrupt === "downed") sim.setPlayerDowned(false);
      else sim.setInVehicle(false);
      stepFrames(sim, 12);
      expect([inAir(), sim.player.grenadeCooldownSec], interrupt).toEqual([0, 0]);
    }
    expect(start).toBeGreaterThan(2);
  });

  it("drops an interact hold on request without reading the release as a reload tap", () => {
    const sim = new SludgeSquadSimulation("strike", 41);
    sim.startMission();
    sim.enemies = [];
    sim.setPlayerPose(sim.vehicle.x + 2.6, sim.vehicle.z, -Math.PI / 2);
    sim.player.ammo["assault-rifle"].mag = 5;
    const hold = emptyInput({ interactOrReloadHeld: true });
    sim.step(FIXED_DT, emptyInput({ interactOrReloadHeld: true, interactOrReloadPressed: true }));
    stepFrames(sim, 4, hold);
    sim.cancelInteract();
    // Still down: must not start again until it is let go
    stepFrames(sim, 90, hold);
    expect(sim.player.inVehicle).toBe(false);
    stepFrames(sim, 2);
    expect(sim.player.reloadingSec).toBe(0);
    stepFrames(sim, 90, hold);
    expect(sim.player.inVehicle).toBe(true);
  });

  it("lowers the sights while the left hand throws", () => {
    const sim = new SludgeSquadSimulation("strike", 41);
    sim.startMission();
    sim.enemies = [];
    const aim = emptyInput({ adsHeld: true });
    stepFrames(sim, 60, aim);
    expect(sim.player.adsBlend).toBe(1);
    sim.step(FIXED_DT, emptyInput({ adsHeld: true, grenadePressed: true }));
    stepFrames(sim, 15, aim);
    expect(sim.player.adsBlend).toBeLessThan(0.2);
    stepFrames(sim, 80, aim);
    expect(sim.player.adsBlend).toBe(1);
  });

  it("stops bullets at burnt-out cars and sandbags but not over them", () => {
    const sim = new SludgeSquadSimulation("strike", 41);
    sim.startMission();
    sim.nests.forEach((n) => (n.destroyed = true));
    const cover = [
      ...sim.world.wreckedCars.map((c) => ({ ...c, reach: 3.4 })),
      ...sim.world.sandbagBunkers.map((c) => ({ ...c, reach: 2.4 })),
    ].filter((c) => c.z > -40);
    let blocked = 0;
    let over = 0;
    for (const c of cover) {
      // Across the short side: the shooter stands off one flank, the zombie hugs the other
      const isCar = c.reach > 3;
      const ax = isCar ? Math.cos(c.yaw) : Math.sin(c.yaw);
      const az = isCar ? -Math.sin(c.yaw) : Math.cos(c.yaw);
      for (const aimY of [0.45, 1.5]) {
        sim.enemies = [];
        sim.setPlayerPose(c.x - ax * 6, c.z - az * 6, 0);
        if (Math.hypot(sim.player.x - (c.x - ax * 6), sim.player.z - (c.z - az * 6)) > 0.1)
          continue;
        sim.spawnHordeAround(c.x + ax * 3, c.z + az * 3, 1, false);
        const enemy = sim.enemies[0];
        if (!enemy) throw new Error("no enemy");
        const ex = c.x + ax * 2.6;
        const ez = c.z + az * 2.6;
        Object.assign(enemy, { x: ex, z: ez, emergeSec: 0, hp: 1e6, maxHp: 1e6 });
        enemy.y = sampleTerrainHeight(ex, ez);
        const eye = sim.player.y + PLAYER_EYE_HEIGHT;
        const yaw = Math.atan2(ex - sim.player.x, ez - sim.player.z);
        const dist = Math.hypot(ex - sim.player.x, ez - sim.player.z);
        sim.player.yaw = yaw;
        sim.player.pitch = Math.atan2(eye - (enemy.y + aimY), dist);
        sim.player.adsBlend = 1;
        sim.setActiveWeapon("mk110-sniper");
        sim.player.fireCooldownSec = 0;
        sim.player.weaponSwapTimerSec = 0;
        // Skip spots where a slope or another prop is in the way
        const between = sampleTerrainHeight(c.x, c.z);
        if (Math.abs(between - enemy.y) > 0.25 || Math.abs(between - sim.player.y) > 0.25) continue;
        sim.step(FIXED_DT, emptyInput({ fireHeld: true, adsHeld: true }));
        if (aimY < 1) {
          expect(enemy.hp, `${c.id} low`).toBe(1e6);
          blocked += 1;
        } else if (enemy.hp < 1e6) {
          over += 1;
        }
      }
    }
    expect(blocked).toBeGreaterThan(1);
    expect(over).toBeGreaterThan(1);
  });

  it("names the vehicle you brought and the place behind the gate for each operation", () => {
    const sim = new SludgeSquadSimulation("strike", 41);
    sim.selectVehicle("thunder");
    sim.startMission();
    expect(sim.radio?.text).toContain("Hop in the Thunder");
    sim.openBlastGate();
    expect(sim.radio?.text).toContain("Drill Site");
    sim.selectOperation("red-tide");
    sim.startMission();
    sim.openBlastGate();
    expect(sim.radio?.text).toContain("Church");
    expect(sim.radio?.text).not.toContain("Drill Site");
  });

  it("stops thrown grenades at a boulder but lets them pass over it", () => {
    const sim = new SludgeSquadSimulation("strike", 41);
    sim.startMission();
    const boulder = sim.world.boulders.reduce((a, b) => (b.scaleY > a.scaleY ? b : a));
    const groundY = sampleTerrainHeight(boulder.x, boulder.z);
    const throwAt = (height: number): number => {
      sim.enemies = [];
      sim.projectiles = [
        {
          id: 9001,
          kind: "grenade",
          x: boulder.x,
          y: groundY + height,
          z: boulder.z - 4,
          vx: 0,
          vy: 0,
          vz: 40,
          ttlSec: 5,
          fromPlayer: true,
        },
      ];
      let z = boulder.z - 4;
      for (let i = 0; i < 12; i += 1) {
        sim.step(FIXED_DT, emptyInput({}));
        const live = sim.projectiles.find((p) => p.id === 9001);
        if (!live) break;
        z = live.z;
      }
      return z;
    };
    expect(throwAt(boulder.scaleY * 0.4)).toBeLessThan(boulder.z);
    expect(throwAt(boulder.scaleY + 1.5)).toBeGreaterThan(boulder.z + 1);
  });

  it("points the Thunder's flame at the crosshair where the flame ends, in chase and cab view", () => {
    for (const mode of ["chase", "cab"] as const) {
      for (const pitch of [-0.1, 0, 0.1]) {
        for (const lean of [0, 0.6]) {
          const sim = new SludgeSquadSimulation("strike", 41);
          sim.selectVehicle("thunder");
          sim.startMission();
          sim.enemies = [];
          sim.nests.forEach((n) => (n.destroyed = true));
          sim.setVehiclePose(0, -45, 0, 0);
          sim.setInVehicle(true);
          sim.setVehicleCameraMode(mode);
          sim.vehicle.turretYaw = lean;
          sim.vehicle.turretPitch = pitch;
          stepFrames(sim, 30);
          const v = sim.vehicle;
          const cam = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
          const bodyY = v.y - v.mudDepth * VEHICLE_MUD_SINK_M;
          if (mode === "cab") {
            computeVehicleCabCameraPose(
              v.kind,
              v.x,
              bodyY,
              v.z,
              v.yaw,
              v.turretYaw,
              v.turretPitch,
              v.pitchTilt,
              v.rollTilt,
              cam,
            );
          } else {
            computeVehicleChaseCameraPose(
              sim.world.arenaHalfExtent,
              v.x,
              v.y,
              v.z,
              v.turretYaw,
              v.turretPitch,
              cam,
            );
          }
          const nozzle = computeVehicleGunPivot(
            v.kind,
            v.x,
            bodyY,
            v.z,
            v.yaw,
            v.pitchTilt,
            v.rollTilt,
            { x: 0, y: 0, z: 0 },
          );
          // Follow the flame until it ends or meets the ground, then measure its angle from the crosshair
          let tip = nozzle;
          for (let r = 0.5; r <= THUNDER_FLAME_RANGE_M; r += 0.25) {
            const flat = Math.cos(v.turretAimPitch) * r;
            const next = {
              x: nozzle.x + Math.sin(v.turretAimYaw) * flat,
              y: nozzle.y - Math.sin(v.turretAimPitch) * r,
              z: nozzle.z + Math.cos(v.turretAimYaw) * flat,
            };
            tip = next;
            if (next.y < sampleTerrainHeight(next.x, next.z)) break;
          }
          const dx = tip.x - cam.x;
          const dy = tip.y - cam.y;
          const dz = tip.z - cam.z;
          const offPitch = Math.atan2(-dy, Math.hypot(dx, dz)) - cam.pitch;
          const offYaw = Math.atan2(dx, dz) - cam.yaw;
          // 1 degree is about 14 px on a 720p screen
          expect(
            Math.abs(offPitch),
            `${mode} pitch ${String(pitch)} lean ${String(lean)}`,
          ).toBeLessThan(0.02);
          expect(
            Math.abs(offYaw),
            `${mode} pitch ${String(pitch)} lean ${String(lean)}`,
          ).toBeLessThan(0.02);
        }
      }
    }
  });

  it("drives out of the hub and up the church highway without touching anything", () => {
    for (const kind of ["maverick", "thunder", "ambulance"] as const) {
      const sim = new SludgeSquadSimulation("strike", 41, "red-tide");
      sim.selectVehicle(kind);
      sim.startMission("strike", "red-tide");
      sim.setInVehicle(true);
      const v = sim.vehicle;
      let slowest = Infinity;
      let widest = 0;
      let frames = 0;
      for (; frames < 60 * 10 && v.z < 8; frames += 1) {
        sim.enemies = [];
        const err = Math.atan2(churchHighwayCenterX(v.z + 7) - v.x, 7) - v.yaw;
        sim.step(FIXED_DT, emptyInput({ moveY: -1, moveX: Math.max(-1, Math.min(1, err * 3)) }));
        if (frames > 60) slowest = Math.min(slowest, v.speed);
        if (v.z > -34) widest = Math.max(widest, Math.abs(v.x - churchHighwayCenterX(v.z)));
      }
      expect(v.z, kind).toBeGreaterThanOrEqual(8);
      expect(slowest, kind).toBeGreaterThan(10);
      expect(widest, kind).toBeLessThan(2);
    }
  });

  it("a bait grenade thrown in the hub burns out", () => {
    const sim = new SludgeSquadSimulation("strike", 41);
    sim.enterHub("strike");
    sim.setLoadout({ throwable: "bait-grenade" });
    sim.setPlayerPose(0, -60, Math.PI, -0.2);
    throwAndRelease(sim);
    stepFrames(sim, 180);
    expect(sim.baitLure.active).toBe(true);
    stepFrames(sim, 60 * 25);
    expect(sim.baitLure.active).toBe(false);
  });
});
