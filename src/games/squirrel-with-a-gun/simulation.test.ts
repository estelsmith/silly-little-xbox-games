import { describe, expect, it } from "vitest";
import { createEmptyActionMap, type InputAction, type InputSnapshot } from "../../shared/input.ts";
import type { StorageLike } from "../../shared/storage.ts";
import {
  AGENT_SPAWNS,
  BROWN_ACORN_SPAWNS,
  GOLDEN_ACORN_SPAWNS,
  MAX_RELOAD_CIRCLES,
  OAK_TREE_SPAWNS,
  PROPANE_TANK_SPAWNS,
  RELOAD_DURATION_SEC,
  TAKEDOWN_TIME_SCALE,
  TRASH_BIN_SPAWNS,
  UMBRELLA_BOUNCE_VY,
  UMBRELLA_SPAWNS,
  WATER_BOUNCE_VY,
  WEAPON_SPECS,
  WORLD_SOLIDS,
} from "./config.ts";
import {
  clampCameraAgainstSolids,
  computeHeistRank,
  computeThirdPersonCamera,
  getTankTreadWorldPos,
  SquirrelSimulation,
} from "./simulation.ts";

function makeInput(opts?: {
  held?: Partial<Record<InputAction, boolean>>;
  justPressed?: Partial<Record<InputAction, boolean>>;
  moveX?: number;
  moveY?: number;
  aimX?: number;
  aimY?: number;
}): InputSnapshot {
  return {
    held: { ...createEmptyActionMap(), ...opts?.held },
    justPressed: { ...createEmptyActionMap(), ...opts?.justPressed },
    moveX: opts?.moveX ?? 0,
    moveY: opts?.moveY ?? 0,
    aimX: opts?.aimX ?? 0,
    aimY: opts?.aimY ?? 0,
    gamepadConnected: false,
  };
}

describe("SquirrelSimulation config & world layout", () => {
  it("defines the expected neighborhood counts and valid AABB solids", () => {
    expect(GOLDEN_ACORN_SPAWNS).toHaveLength(6);
    expect(BROWN_ACORN_SPAWNS).toHaveLength(42);
    expect(AGENT_SPAWNS).toHaveLength(8);
    expect(AGENT_SPAWNS.filter((a) => a.isBoss)).toHaveLength(1);
    expect(TRASH_BIN_SPAWNS).toHaveLength(6);
    expect(PROPANE_TANK_SPAWNS).toHaveLength(6);
    expect(UMBRELLA_SPAWNS).toHaveLength(4);
    expect(OAK_TREE_SPAWNS).toHaveLength(10);

    for (const s of WORLD_SOLIDS) {
      expect(s.maxX).toBeGreaterThan(s.minX);
      expect(s.maxY).toBeGreaterThan(s.minY);
      expect(s.maxZ).toBeGreaterThan(s.minZ);
    }
  });
});

describe("SquirrelSimulation recoil-jetpack & weapon physics", () => {
  it("lifts the squirrel onto high roofs using SMG downward recoil-jetpack", () => {
    const sim = new SquirrelSimulation(false);
    sim.giveAllWeapons();
    sim.setWeapon("smg");
    // Place on Lime Ranch roof (y = 3.85) aiming straight down
    sim.setPose(22, 3.85, -8, -1.1, -1.38);
    sim.step(1 / 60, makeInput()); // consume post-resume guard frame

    // Jump once then hold fire downward for 1.1s
    sim.step(1 / 60, makeInput({ justPressed: { actionPrimary: true } }));
    let peakY = sim.player.y;
    for (let i = 0; i < 66; i += 1) {
      sim.step(1 / 60, makeInput({ held: { triggerRight: true } }));
      if (sim.player.y > peakY) peakY = sim.player.y;
    }

    // Golden Acorn #3 ("SMG Jetpack Sky-Arc") sits at y = 7.6m — SMG jetpack must soar above it!
    expect(peakY).toBeGreaterThan(8.0);
    expect(sim.player.jetpackInvertBlend).toBeGreaterThan(0.5);
  });

  it("launches the squirrel above the Coral Cottage chimney with a Shotgun downward blast", () => {
    const sim = new SquirrelSimulation(false);
    sim.giveAllWeapons();
    sim.setWeapon("shotgun");
    // Place on Coral Cottage roof (y = 4.25) aiming straight down
    sim.setPose(-22, 4.25, 21, 0, -1.4);
    sim.step(1 / 60, makeInput());

    // Jump + single Shotgun blast straight down
    sim.step(
      1 / 60,
      makeInput({
        justPressed: { actionPrimary: true, triggerRight: true },
        held: { triggerRight: true },
      }),
    );
    let peakY = sim.player.y;
    for (let i = 0; i < 50; i += 1) {
      sim.step(1 / 60, makeInput());
      if (sim.player.y > peakY) peakY = sim.player.y;
    }

    // Golden Acorn #4 sits at y = 8.2m above the 6.6m chimney
    expect(peakY).toBeGreaterThan(8.5);
  });

  it("applies crisp Pistol recoil hop and Rocket Launcher splash + recoil launch", () => {
    const sim = new SquirrelSimulation(false);
    sim.step(1 / 60, makeInput());
    sim.setPose(0, 0, -28, 0, -1.3);
    sim.step(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    expect(sim.player.vy).toBeGreaterThan(4.5);
    expect(sim.player.grounded).toBe(false);

    // Rocket Launcher fires in-flight projectile horizontally and explodes on impact
    sim.giveAllWeapons();
    sim.setWeapon("rocket");
    sim.setPose(0, 0.5, -28, 0, 0);
    sim.consumeEvents();
    sim.step(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    expect(sim.projectiles.some((p) => p.kind === "rocket")).toBe(true);

    // Downward rocket blast launches squirrel sky-high & explodes immediately
    sim.setAmmo(1, 4);
    sim.player.fireCooldown = 0;
    sim.setPose(0, 0, -28, 0, -1.35);
    sim.consumeEvents();
    sim.step(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    expect(sim.player.vy).toBeGreaterThan(10);
    expect(sim.consumeEvents().some((e) => e.type === "explosion")).toBe(true);
  });

  it("bounces high off backyard patio umbrellas", () => {
    const sim = new SquirrelSimulation(false);
    const umbrella = UMBRELLA_SPAWNS[0];
    expect(umbrella).toBeDefined();
    if (!umbrella) return;
    sim.step(1 / 60, makeInput()); // consume guard frame
    sim.setPose(umbrella.x, umbrella.canopyY + 0.25, umbrella.z, 0, 0);
    sim.player.vy = -2.0;
    sim.consumeEvents();
    sim.step(1 / 60, makeInput());
    expect(sim.player.vy).toBeCloseTo(UMBRELLA_BOUNCE_VY, 0);
    expect(sim.consumeEvents().some((e) => e.type === "umbrella-bounce")).toBe(true);
  });
});

describe("SquirrelSimulation Golden Reload Circles & pickups", () => {
  it("consumes Reload Circles, recharges on ground, pauses airborne, and boosts on brown acorns", () => {
    const sim = new SquirrelSimulation(false);
    sim.step(1 / 60, makeInput());

    // Spend 1 bullet then manually reload
    sim.setAmmo(5, 3.0);
    sim.step(1 / 60, makeInput({ justPressed: { actionSecondary: true } }));
    expect(sim.player.reloadingTimer).toBeGreaterThan(0);
    expect(sim.player.reloadCircles).toBeLessThan(2.1);

    // Complete reload while grounded
    for (let i = 0; i < Math.ceil(RELOAD_DURATION_SEC * 60) + 4; i += 1) {
      sim.step(1 / 60, makeInput());
    }
    expect(sim.getCurrentAmmo()).toBe(WEAPON_SPECS.pistol.magSize);
    expect(sim.player.reloadCircles).toBeGreaterThan(2.1);

    // Airborne: reload circles must pause recharging
    sim.setPose(0, 6.0, -28, 0, 0);
    sim.player.grounded = false;
    sim.setAmmo(9, 2.0);
    sim.step(1 / 60, makeInput());
    expect(sim.player.reloadCircles).toBeCloseTo(2.0, 5);

    // Picking up a floating brown acorn grants +0.25 circle immediately
    const acorn = sim.brownAcorns[0];
    expect(acorn).toBeDefined();
    if (!acorn) return;
    sim.setPose(acorn.x, acorn.y - 0.1, acorn.z, 0, 0);
    sim.setAmmo(9, 2.0);
    sim.step(1 / 60, makeInput());
    expect(acorn.collected).toBe(true);
    expect(sim.brownAcornCount).toBe(1);
    expect(sim.player.reloadCircles).toBeGreaterThanOrEqual(2.24);
  });

  it("auto-reloads on empty mag and collects weapon pickups + cycles slots", () => {
    const sim = new SquirrelSimulation(false);
    sim.step(1 / 60, makeInput());

    // Pick up SMG from Lime Ranch patio
    const smgPickup = sim.weaponPickups.find((w) => w.weaponId === "smg");
    expect(smgPickup).toBeDefined();
    if (!smgPickup) return;
    sim.setPose(smgPickup.x, smgPickup.y, smgPickup.z);
    sim.step(1 / 60, makeInput());
    expect(smgPickup.collected).toBe(true);
    expect(sim.player.unlockedWeapons).toContain("smg");
    expect(sim.player.equippedWeapon).toBe("smg");

    // Cycle back to pistol via LB and direct slot via D-Pad
    sim.step(1 / 60, makeInput({ justPressed: { bumperLeft: true } }));
    expect(sim.player.equippedWeapon).toBe("pistol");
    sim.step(1 / 60, makeInput({ justPressed: { dpadRight: true } }));
    expect(sim.player.equippedWeapon).toBe("smg");

    // Empty mag auto-reloads after grace delay
    sim.setAmmo(0, 3.0);
    for (let i = 0; i < 15; i += 1) {
      sim.step(1 / 60, makeInput());
    }
    expect(sim.player.reloadingTimer).toBeGreaterThan(0);
  });
});

describe("SquirrelSimulation Agent AI, Bite/Disarm, Slow-Mo Takedown & Props", () => {
  it("transitions Agent through alert, chase, aim_telegraph, shoot, and damages squirrel", () => {
    const sim = new SquirrelSimulation(false);
    sim.step(1 / 60, makeInput());

    const agent = sim.agents[0];
    expect(agent).toBeDefined();
    if (!agent) return;
    // Place squirrel right in front of Agent 0
    sim.setPose(agent.x + 5, 0, agent.z, -1.57, 0);
    agent.yaw = 1.57;
    agent.fireCooldown = 0;

    // Run until Agent spots, alerts, telegraphs, and fires
    let sawShot = false;
    for (let i = 0; i < 120; i += 1) {
      sim.step(1 / 60, makeInput());
      const events = sim.consumeEvents();
      if (events.some((e) => e.type === "agent-shot")) {
        sawShot = true;
      }
      if (sim.player.hp < sim.player.maxHp) break;
    }
    expect(sawShot).toBe(true);
    expect(sim.player.hp).toBeLessThan(sim.player.maxHp);
  });

  it("performs Squirrel Bite / Disarm (X) and Slow-Mo Takedown Finisher (Y)", () => {
    const sim = new SquirrelSimulation(false);
    sim.step(1 / 60, makeInput());

    const smgAgent = sim.agents.find((a) => a.archetype === "smg-operative");
    expect(smgAgent).toBeDefined();
    if (!smgAgent) return;

    // Position squirrel right next to SMG Operative
    sim.setPose(smgAgent.x, smgAgent.y, smgAgent.z - 1.4, 0, 0);
    sim.player.hp = 3;
    sim.setAmmo(2, 1.5);
    sim.consumeEvents();

    // Bite / Disarm with X
    sim.step(1 / 60, makeInput({ justPressed: { actionSecondary: true } }));
    expect(smgAgent.state).toBe("staggered");
    expect(smgAgent.disarmedTimer).toBeGreaterThan(0);
    expect(sim.player.unlockedWeapons).toContain("smg");
    expect(sim.contextualPrompt?.kind).toBe("takedown");

    // Execute Slow-Mo Takedown with Y
    sim.setAmmo(1, 1.5);
    sim.step(1 / 60, makeInput({ justPressed: { actionTertiary: true } }));
    expect(sim.activeTakedown).not.toBeNull();

    // Advance into slow-mo window
    for (let i = 0; i < 15; i += 1) {
      sim.step(1 / 60, makeInput());
    }
    expect(sim.worldTimeScale).toBeCloseTo(TAKEDOWN_TIME_SCALE, 2);

    // Finish takedown sequence
    for (let i = 0; i < 70; i += 1) {
      sim.step(1 / 60, makeInput());
    }
    expect(sim.activeTakedown).toBeNull();
    expect(sim.worldTimeScale).toBe(1.0);
    expect(sim.takedownCount).toBe(1);
    expect(sim.player.hp).toBe(4);
    expect(sim.player.reloadCircles).toBeGreaterThanOrEqual(3.0);
    expect(sim.getCurrentAmmo()).toBe(WEAPON_SPECS[sim.player.equippedWeapon].magSize);
    expect(smgAgent.state === "ragdoll_launched" || smgAgent.state === "defeated").toBe(true);
  });

  it("blasts green trash bins into tumbling spills and detonates propane tanks", () => {
    const sim = new SquirrelSimulation(false);
    sim.step(1 / 60, makeInput());

    const bin = sim.trashBins[0];
    const tank = sim.propaneTanks[0];
    expect(bin).toBeDefined();
    expect(tank).toBeDefined();
    if (!bin || !tank) return;

    const initialAcorns = sim.brownAcorns.length;
    // Aim straight at Trash Bin 0 from 2.5m east (clear of hedges)
    sim.setPose(bin.x + 2.5, 0, bin.z, -Math.PI / 2, 0.08);
    sim.step(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    expect(bin.blasted).toBe(true);
    expect(bin.acornsSpilled).toBe(true);
    expect(sim.brownAcorns.length).toBe(initialAcorns + 2);

    // Step tumbling bin physics
    for (let i = 0; i < 30; i += 1) {
      sim.step(1 / 60, makeInput());
    }
    expect(bin.x).toBeLessThan(TRASH_BIN_SPAWNS[0]?.x ?? 999);

    // Shoot Propane Tank 0 from 2.5m north (clear line of sight)
    sim.setPose(tank.x, 0, tank.z + 2.5, Math.PI, 0.06);
    sim.player.fireCooldown = 0;
    sim.consumeEvents();
    sim.step(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    expect(tank.exploded).toBe(true);
    expect(sim.consumeEvents().some((e) => e.type === "explosion")).toBe(true);
  });

  it("supports dodge-roll dash on B without firing on Escape pause, and unlocks vault & victory", () => {
    const sim = new SquirrelSimulation(false);
    sim.step(1 / 60, makeInput());

    // Escape sets both pause & cancel — must pause, NOT dash!
    sim.step(
      1 / 60,
      makeInput({
        justPressed: { pause: true, cancel: true },
        held: { pause: true, cancel: true },
      }),
    );
    expect(sim.mode).toBe("paused");
    expect(sim.player.dashTimer).toBe(0);

    // Resume via Pause menu
    sim.step(1 / 60, makeInput({ justPressed: { confirm: true } }));
    expect(sim.mode).toBe("playing");
    sim.step(1 / 60, makeInput()); // post-resume guard frame

    // Pure cancel (B) triggers dodge-roll dash with i-frames
    sim.step(1 / 60, makeInput({ justPressed: { cancel: true }, moveY: -1 }));
    expect(sim.player.dashTimer).toBeGreaterThan(0);
    expect(sim.player.invulnTimer).toBeGreaterThan(0);

    // Collecting 4 Golden Acorns unlocks the Vault automatically, and collecting all 6 triggers Victory
    expect(sim.vaultUnlocked).toBe(false);
    for (let i = 0; i < 4; i += 1) {
      expect(sim.collectGoldenAcorn(i)).toBe(true);
    }
    sim.step(1 / 60, makeInput());
    expect(sim.vaultUnlocked).toBe(true);

    expect(sim.collectGoldenAcorn(4)).toBe(true);
    expect(sim.collectGoldenAcorn(5)).toBe(true);
    expect(sim.mode).toBe("victory");
    expect(["S", "A", "B", "C"]).toContain(sim.rankSummary.rank);
  });

  it("supports menu/pause/end navigation, debug previews, defeat, and computeHeistRank tiers", () => {
    expect(computeHeistRank(3500, 60, 4).rank).toBe("S");
    expect(computeHeistRank(1500, 120, 1).rank).toBe("A");
    expect(computeHeistRank(1200, 200, 0).rank).toBe("B");
    expect(computeHeistRank(500, 300, 0).rank).toBe("C");

    const sim = new SquirrelSimulation(true);
    expect(sim.mode).toBe("menu");
    sim.step(1 / 60, makeInput({ justPressed: { down: true } }));
    expect(sim.menuSelectedIndex).toBe(1);
    sim.step(1 / 60, makeInput({ justPressed: { up: true } }));
    expect(sim.menuSelectedIndex).toBe(0);
    sim.step(1 / 60, makeInput({ justPressed: { confirm: true } }));
    expect(sim.mode).toBe("playing");

    // Debug previews & getters
    sim.setAirborneJetpackPreview();
    expect(sim.player.equippedWeapon).toBe("smg");
    expect(sim.player.grounded).toBe(false);
    expect(sim.getDebugState()["equippedWeapon"]).toBe("smg");

    sim.triggerTakedownState();
    expect(sim.activeTakedown).not.toBeNull();
    expect(sim.getDebugState()["takedownActive"]).toBe(true);

    sim.triggerDefeat();
    expect(sim.mode).toBe("defeat");
    // Defeat options: ["restart", "stage-select", "launcher"]
    sim.step(1 / 60, makeInput({ justPressed: { down: true } }));
    expect(sim.endSelectedIndex).toBe(1);
    sim.step(1 / 60, makeInput({ justPressed: { down: true } }));
    expect(sim.endSelectedIndex).toBe(2);
    sim.step(1 / 60, makeInput({ justPressed: { confirm: true } }));
    expect(sim.returnToLauncherRequested).toBe(true);

    // Freeze / debugPanelPaused stops stepping
    sim.reset(false);
    sim.frozen = true;
    const prevElapsed = sim.elapsedSec;
    sim.step(1 / 60, makeInput());
    expect(sim.elapsedSec).toBe(prevElapsed);
    sim.frozen = false;
    sim.refillReloadCircles();
    expect(sim.player.reloadCircles).toBe(MAX_RELOAD_CIRCLES);
  });

  it("handles wall collision push-out, porch step-up, headshots, Agent Vance boss defeat, and 15-acorn healing", () => {
    const sim = new SquirrelSimulation(false);
    sim.step(1 / 60, makeInput());

    // Step up onto Gazebo south step (y = 0.5) cleanly when walking north
    sim.setPose(0, 0, -6.0, 0, 0);
    for (let i = 0; i < 30; i += 1) {
      sim.step(1 / 60, makeInput({ moveY: -1 }));
    }
    expect(sim.player.y).toBeGreaterThanOrEqual(0.49);

    // Wall push-out against Sunny Yellow Ranch wall (minX: -31, maxX: -19, minZ: -15, maxZ: -5)
    sim.setPose(-18.85, 0, -10, -Math.PI / 2, 0);
    sim.step(1 / 60, makeInput({ moveY: -1 }));
    expect(sim.player.x).toBeGreaterThanOrEqual(-19.0);

    // Headshot crit on Agent 0 from ground level (Acorn Crosshair aimed directly at Agent's head!)
    const agent0 = sim.agents[0];
    expect(agent0).toBeDefined();
    if (agent0) {
      agent0.x = 0;
      agent0.y = 0;
      agent0.z = -14;
      // Camera shoulder offset is +0.54m on X and +0.76m on Y; standing at x=-0.54, y=0, z=-18 aims center reticle at (0, 1.65, -14)
      const headPitch = Math.atan2(1.65 - 0.76, 4.0);
      sim.setPose(-0.54, 0, -18, 0, headPitch);
      sim.player.fireCooldown = 0;
      sim.consumeEvents();
      sim.step(
        1 / 60,
        makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
      );
      expect(agent0.state).toBe("staggered");
      expect(sim.player.hitMarkerCrit).toBe(true);
    }

    // Defeating Boss Agent Vance unlocks the Vault immediately
    const boss = sim.agents.find((a) => a.isBoss);
    expect(boss).toBeDefined();
    if (boss) {
      boss.hp = 20;
      sim.setPose(boss.x - 0.54, boss.y, boss.z - 2.5, 0, 0.14);
      sim.player.fireCooldown = 0;
      sim.step(
        1 / 60,
        makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
      );
      expect(sim.vaultUnlocked).toBe(true);
    }

    // Collecting 15 brown acorns heals +1 heart
    sim.player.hp = 3;
    for (let i = 0; i < 15; i += 1) {
      const a = sim.brownAcorns[i];
      if (!a) break;
      sim.setPose(a.x, a.y - 0.1, a.z, 0, 0);
      sim.step(1 / 60, makeInput());
    }
    expect(sim.player.hp).toBe(4);
  });

  it("converges 3rd-person shots onto the center Acorn Crosshair and blocks shots through solid walls", () => {
    const sim = new SquirrelSimulation(false);
    sim.step(1 / 60, makeInput()); // consume post-resume guard frame

    // Exact over-the-shoulder pose where Acorn Crosshair rests dead-center on Agent Miller's chest
    const miller = sim.agents[0];
    expect(miller).toBeDefined();
    if (!miller) return;
    const hpBefore = miller.hp;
    sim.setPose(-1.8, 0, -21.5, -0.92, 0.04);
    sim.player.fireCooldown = 0;
    sim.step(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    expect(miller.hp).toBeLessThan(hpBefore);

    // Agent behind solid Yellow Ranch house wall cannot be hit through the wall
    miller.x = -25;
    miller.y = 0;
    miller.z = -17;
    miller.hp = 100;
    sim.setPose(-25.54, 0, -3, Math.PI, 0.05);
    sim.player.fireCooldown = 0;
    sim.step(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    expect(miller.hp).toBe(100);
  });

  it("enforces the 1-frame post-resume input guard on start, unpause, and reset", () => {
    const sim = new SquirrelSimulation(true);
    sim.startGame();
    const startAmmo = sim.getCurrentAmmo();

    // Very first gameplay frame after Start must ignore jump, fire, dash, and reload
    sim.step(
      1 / 60,
      makeInput({
        justPressed: {
          actionPrimary: true,
          triggerRight: true,
          cancel: true,
          actionSecondary: true,
        },
        held: { actionPrimary: true, triggerRight: true },
      }),
    );
    expect(sim.getCurrentAmmo()).toBe(startAmmo);
    expect(sim.player.grounded).toBe(true);
    expect(sim.player.dashTimer).toBe(0);

    // Next frame accepts input normally
    sim.step(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    expect(sim.getCurrentAmmo()).toBe(startAmmo - 1);

    // Pause then Resume -> 1st frame back must again guard stray jump/fire
    sim.setPaused(true);
    sim.setPaused(false);
    const ammoAfterResume = sim.getCurrentAmmo();
    sim.player.fireCooldown = 0;
    sim.step(
      1 / 60,
      makeInput({
        justPressed: { actionPrimary: true, triggerRight: true },
        held: { triggerRight: true },
      }),
    );
    expect(sim.getCurrentAmmo()).toBe(ammoAfterResume);
    expect(sim.player.grounded).toBe(true);
  });

  it("gates Agent vision, aim telegraph, Bite, and Takedown on line of sight through walls", () => {
    const sim = new SquirrelSimulation(false);
    sim.step(1 / 60, makeInput());

    // Place Agent 0 and squirrel on opposite sides of Yellow Ranch wall (minX:-31,maxX:-19,minZ:-15,maxZ:-5)
    const agent = sim.agents[0];
    expect(agent).toBeDefined();
    if (!agent) return;
    agent.x = -25;
    agent.y = 0;
    agent.z = -15.6;
    agent.yaw = 0;
    agent.state = "patrol";
    sim.setPose(-25, 0, -4.4, Math.PI, 0);
    for (let i = 0; i < 10; i += 1) {
      sim.step(1 / 60, makeInput());
    }
    expect(agent.state).toBe("patrol");

    // Place Agent & squirrel close across a thin picket fence / wall (yellow-house east wall at x=-19)
    // Put squirrel just outside east wall at x=-18.4 and agent inside? Better: across fence-yellow-front-s (x=-14.5)
    agent.x = -15.3;
    agent.y = 0;
    agent.z = -15.5;
    agent.state = "staggered";
    agent.staggerTimer = 3.0;
    sim.setPose(-13.7, 0, -15.5, -Math.PI / 2, 0);
    // Distance is 1.6m (< BITE_RANGE and TAKEDOWN_STAGGERED_RANGE), but fence-yellow-front-s blocks LOS
    sim.step(1 / 60, makeInput({ justPressed: { actionTertiary: true } }));
    expect(sim.activeTakedown).toBeNull();

    // Agent telegraphing loses LOS behind solid house -> cancels telegraph back to chase
    agent.x = -25;
    agent.y = 0;
    agent.z = -16;
    agent.state = "aim_telegraph";
    agent.stateTimer = 0.5;
    sim.setPose(-25, 0, -4, Math.PI, 0);
    sim.step(1 / 60, makeInput());
    expect(agent.state).toBe("chase");
  });

  it("uses swept collision for Rockets against Propane Tanks & thin roofs, and keeps rooftop ragdolls supported", () => {
    const sim = new SquirrelSimulation(false);
    sim.giveAllWeapons();
    sim.setWeapon("rocket");
    sim.step(1 / 60, makeInput());

    // Fire rocket directly at Propane Tank 0 -> must detonate tank on impact (even at 0.04s step)
    const tank = sim.propaneTanks[0];
    expect(tank).toBeDefined();
    if (!tank) return;
    sim.setPose(tank.x + 0.54, 0, tank.z + 3.2, Math.PI, -0.06);
    sim.player.fireCooldown = 0;
    sim.step(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    for (let i = 0; i < 12; i += 1) {
      sim.step(0.04, makeInput());
    }
    expect(tank.exploded).toBe(true);

    // Swept rocket aimed straight up at gazebo-roof (0.30m thin) must detonate on underside, never tunnel through!
    sim.projectiles = [];
    sim.projectiles.push({
      id: 999,
      kind: "rocket",
      x: 0,
      y: 3.6,
      z: 0,
      vx: 0,
      vy: 28,
      vz: 0,
      ttl: 2.0,
      damage: 145,
    });
    sim.consumeEvents();
    sim.step(0.04, makeInput()); // moves 1.12m > 0.30m roof thickness!
    expect(sim.projectiles).toHaveLength(0);
    expect(sim.consumeEvents().some((e) => e.type === "explosion")).toBe(true);

    // Defeating Rooftop Operative on Blue Colonial roof (y=5.9) must keep ragdoll on the roof, not inside the house!
    const roofAgent = sim.agents.find((a) => a.baseY >= 5.5);
    expect(roofAgent).toBeDefined();
    if (roofAgent) {
      roofAgent.x = 22;
      roofAgent.y = 5.9;
      roofAgent.z = 24;
      roofAgent.hp = 10;
      sim.setWeapon("pistol");
      sim.setPose(22 - 0.54, 5.9, 21.5, 0, 0.05);
      sim.player.fireCooldown = 0;
      sim.step(
        1 / 60,
        makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
      );
      for (let i = 0; i < 60; i += 1) {
        sim.step(1 / 60, makeInput());
      }
      expect(roofAgent.y).toBeGreaterThanOrEqual(5.85);
    }
  });

  it("refunds Golden Reload Circle on weapon switch mid-reload and preserves Boss Takedown toast & safety", () => {
    const sim = new SquirrelSimulation(false);
    sim.giveAllWeapons();
    sim.setWeapon("pistol");
    sim.step(1 / 60, makeInput());

    // Start reload (spends 1 circle: 3.0 -> 2.0) while airborne so ground recharge doesn't alter count
    sim.setPose(0, 5.0, -28, 0, 0);
    sim.player.grounded = false;
    sim.setAmmo(4, 3.0);
    sim.step(1 / 60, makeInput({ justPressed: { actionSecondary: true } }));
    expect(sim.player.reloadingTimer).toBeGreaterThan(0);
    expect(sim.player.reloadCircles).toBeCloseTo(2.0, 2);

    // Switch weapon mid-reload -> must refund the 1.0 Reload Circle!
    sim.step(1 / 60, makeInput({ justPressed: { dpadRight: true } }));
    expect(sim.player.equippedWeapon).toBe("smg");
    expect(sim.player.reloadingTimer).toBe(0);
    expect(sim.player.reloadCircles).toBeCloseTo(3.0, 2);

    // Lethal bite does not tell player to press Takedown on a dead agent
    const patrol = sim.agents[0];
    expect(patrol).toBeDefined();
    if (patrol) {
      patrol.x = 0;
      patrol.y = 0;
      patrol.z = -20;
      patrol.hp = 10;
      sim.setPose(0, 0, -21.2, 0, 0);
      sim.clearToast();
      sim.step(1 / 60, makeInput({ justPressed: { actionSecondary: true } }));
      expect(patrol.hp).toBe(0);
      expect(sim.toast?.text ?? "").not.toContain("PRESS TAKEDOWN");
    }

    // Takedown on Boss Agent Vance preserves Vault-unlocked toast & keeps player invulnerable
    const boss = sim.agents.find((a) => a.isBoss);
    expect(boss).toBeDefined();
    if (boss) {
      boss.x = 0;
      boss.y = 1.0;
      boss.z = -2.4;
      boss.state = "staggered";
      boss.staggerTimer = 3.0;
      sim.setPose(0, 1.0, -3.5, 0, 0);
      sim.player.hp = 4;
      sim.step(1 / 60, makeInput({ justPressed: { actionTertiary: true } }));
      expect(sim.activeTakedown).not.toBeNull();
      // Spawn an agent bullet directly on top of player during takedown -> must deal 0 damage!
      sim.projectiles.push({
        id: 777,
        kind: "agent-bullet",
        x: sim.player.x,
        y: sim.player.y + 0.2,
        z: sim.player.z,
        vx: 0,
        vy: 0,
        vz: 1,
        ttl: 1,
        damage: 1,
      });
      for (let i = 0; i < 75; i += 1) {
        sim.step(1 / 60, makeInput());
      }
      expect(sim.vaultUnlocked).toBe(true);
      expect(sim.player.hp).toBe(5);
      expect(sim.toast?.text).toContain("VAULT UNLOCKED");
    }
  });
});

describe("SquirrelSimulation multi-stage mechanics (Stages 2–5 & progression)", () => {
  it("supports Stage 2 Secret Bunker lava checkpoint respawn and shootable target panel wing unlocks", () => {
    const sim = new SquirrelSimulation(false, "secret-bunker", null);
    sim.step(1 / 60, makeInput()); // consume guard frame

    // Step onto bunker-center-deck to update lastSafeCheckpoint
    sim.setPose(0, 3.0, 0, 0, 0);
    sim.step(1 / 60, makeInput());
    expect(sim.lastSafeCheckpoint.y).toBeCloseTo(3.0, 2);

    // Touch molten lava (y <= 0.12) -> takes 1 HP and teleports back to lastSafeCheckpoint!
    const hpBefore = sim.player.hp;
    sim.setPose(0, 0.08, -10, 0, 0);
    sim.consumeEvents();
    sim.step(1 / 60, makeInput());
    expect(sim.player.hp).toBe(hpBefore - 1);
    expect(sim.player.y).toBeCloseTo(3.0, 1);
    expect(sim.consumeEvents().some((e) => e.type === "hazard-respawn" && e.kind === "lava")).toBe(
      true,
    );

    // West Target Vault Golden Acorn starts locked until all 3 west targets are shot
    const westAcorn = sim.goldenAcorns.find((g) => g.lockGroupId === "west-targets");
    expect(westAcorn).toBeDefined();
    if (!westAcorn) return;
    expect(sim.isGoldenAcornUnlocked(westAcorn)).toBe(false);

    // Shoot all 3 west target panels directly
    const westTargets = sim.shootTargets.filter((t) => t.groupId === "west-targets");
    expect(westTargets).toHaveLength(3);
    let sawWingCleared = false;
    for (const target of westTargets) {
      // Stand 4.5m east of west wall facing -X (-Math.PI / 2) aimed directly at target center
      const standX = target.x + 4.5;
      const standY = 3.0;
      // Camera shoulder right is along +Z when facing -X; offset -0.54 on Z so crosshair centers on target.z
      const standZ = target.z - 0.54;
      const pitch = Math.atan2(target.y - (standY + 0.76), 4.5);
      sim.setPose(standX, standY, standZ, -Math.PI / 2, pitch);
      sim.player.fireCooldown = 0;
      sim.setAmmo(9, 4);
      sim.consumeEvents();
      sim.step(
        1 / 60,
        makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
      );
      expect(target.lit).toBe(true);
      const evs = sim.consumeEvents();
      if (evs.some((e) => e.type === "target-hit" && e.wingCleared)) {
        sawWingCleared = true;
      }
    }
    expect(sawWingCleared).toBe(true);
    expect(sim.isGoldenAcornUnlocked(westAcorn)).toBe(true);
  });

  it("supports Stage 3 Splash Zone buoyant water splash bounce and 3-slide Fast-Pass Golden unlock", () => {
    const sim = new SquirrelSimulation(false, "splash-zone", null);
    sim.step(1 / 60, makeInput());

    // Touching turquoise water pops squirrel upward with ZERO damage!
    const hpBefore = sim.player.hp;
    sim.setPose(0, 0.1, -15, 0, 0);
    sim.consumeEvents();
    sim.step(1 / 60, makeInput());
    expect(sim.player.hp).toBe(hpBefore);
    expect(sim.player.vy).toBeCloseTo(WATER_BOUNCE_VY, 1);
    expect(sim.consumeEvents().some((e) => e.type === "water-splash")).toBe(true);

    // Diving Tower Trophy starts locked until all 3 slides are ridden
    const fastPassAcorn = sim.goldenAcorns.find((g) => g.lockKind === "slides-all");
    expect(fastPassAcorn).toBeDefined();
    if (!fastPassAcorn) return;
    expect(sim.isGoldenAcornUnlocked(fastPassAcorn)).toBe(false);

    let sawAllCompleted = false;
    for (const chute of sim.slideChutes) {
      // Drop onto upper third of each slide chute and ride downhill
      const startX = chute.startX + (chute.endX - chute.startX) * 0.25;
      const startY = chute.startY + (chute.endY - chute.startY) * 0.25;
      const startZ = chute.startZ + (chute.endZ - chute.startZ) * 0.25;
      sim.setPose(startX, startY, startZ, 0, 0);
      sim.consumeEvents();
      for (let f = 0; f < 30; f += 1) {
        sim.step(1 / 60, makeInput());
        const evs = sim.consumeEvents();
        if (evs.some((e) => e.type === "slide-complete" && e.allCompleted)) {
          sawAllCompleted = true;
        }
      }
      expect(chute.completed).toBe(true);
    }
    expect(sawAllCompleted).toBe(true);
    expect(sim.isGoldenAcornUnlocked(fastPassAcorn)).toBe(true);
  });

  it("supports Stage 4 Platforms in the Sky moving platform carry, Rocket Ragdolls island unlock, and void respawn", () => {
    const sim = new SquirrelSimulation(false, "platforms-in-the-sky", null);
    sim.step(1 / 60, makeInput());

    // Stand on horizontally + vertically moving platform mp-west-north -> player inherits platform delta!
    const mp = sim.movingPlatforms.find((m) => m.id === "mp-west-north");
    expect(mp).toBeDefined();
    if (!mp) return;
    sim.setPose(mp.x, mp.maxY, mp.z, 0, 0);
    sim.player.grounded = true;
    const prevPlayerX = sim.player.x;
    const prevPlayerY = sim.player.y;
    for (let i = 0; i < 20; i += 1) {
      sim.step(1 / 60, makeInput());
    }
    expect(sim.player.x).not.toBeCloseTo(prevPlayerX, 2);
    expect(sim.player.y).not.toBeCloseTo(prevPlayerY, 2);
    expect(Math.abs(sim.player.x - mp.x)).toBeLessThan(0.3);
    expect(Math.abs(sim.player.y - mp.maxY)).toBeLessThan(0.15);

    // Rocket Ragdolls: knock sky-west-squad Agents off West Island to unlock Golden Acorn #1
    const westSkyAcorn = sim.goldenAcorns.find((g) => g.lockGroupId === "sky-west-squad");
    expect(westSkyAcorn).toBeDefined();
    if (!westSkyAcorn) return;
    expect(sim.isGoldenAcornUnlocked(westSkyAcorn)).toBe(false);

    const westSquad = sim.agents.filter((a) => a.groupId === "sky-west-squad");
    expect(westSquad).toHaveLength(2);
    sim.giveAllWeapons();
    sim.setWeapon("rocket");
    // Place rocket right near both squad members to blast them off the floating island!
    const a0 = westSquad[0];
    const a1 = westSquad[1];
    if (a0 && a1) {
      a0.x = -24.2;
      a1.x = -24.0;
      sim.projectiles.push({
        id: 500,
        kind: "rocket",
        x: -22.5,
        y: 5.0,
        z: a0.z,
        vx: -10,
        vy: 0,
        vz: 0,
        ttl: 0.01,
        damage: 145,
      });
      for (let i = 0; i < 90; i += 1) {
        sim.step(1 / 60, makeInput());
      }
    }
    expect(sim.isGoldenAcornUnlocked(westSkyAcorn)).toBe(true);

    // Falling into sky void deals 1 HP, respawns at safe static island, and refills Reload Circles!
    sim.setPose(0, 2.0, -28, 0, 0);
    sim.player.invulnTimer = 0;
    sim.step(1 / 60, makeInput());
    sim.setAmmo(1, 0.5);
    const hpBefore = sim.player.hp;
    sim.setPose(0, -13.0, -15, 0, 0);
    sim.player.invulnTimer = 0;
    sim.consumeEvents();
    sim.step(1 / 60, makeInput());
    expect(sim.player.hp).toBe(hpBefore - 1);
    expect(sim.player.y).toBeCloseTo(2.0, 1);
    expect(sim.player.reloadCircles).toBe(MAX_RELOAD_CIRCLES);
    expect(sim.consumeEvents().some((e) => e.type === "hazard-respawn" && e.kind === "void")).toBe(
      true,
    );
  });

  it("runs Stage 5 Father's Armored Tank 3-phase boss battle (4 treads -> stunned open hatch -> hull standing -> Victory)", () => {
    const sim = new SquirrelSimulation(false, "fathers-tank-hangar", null);
    expect(sim.player.unlockedWeapons).toEqual(["pistol", "smg", "shotgun", "rocket"]);
    expect(sim.bossTank).not.toBeNull();
    sim.step(1 / 60, makeInput());

    const tank = sim.bossTank;
    if (!tank) return;

    // Collect the 3 mezzanine Golden Acorns first so Phase 3 defeat triggers instant Victory!
    expect(sim.collectGoldenAcorn(0)).toBe(true);
    expect(sim.collectGoldenAcorn(1)).toBe(true);
    expect(sim.collectGoldenAcorn(2)).toBe(true);

    // Phase 1: shoot all 4 green treads from each tread's outward side to stun Father's Tank!
    sim.setWeapon("pistol");
    let sawStunned = false;
    for (const tread of tank.treads) {
      const wp = getTankTreadWorldPos(tank, tread);
      // Outward side normal from tank center through this tread's side
      const rightX = Math.cos(tank.hullYaw);
      const rightZ = -Math.sin(tank.hullYaw);
      const sideSign = tread.localX >= 0 ? 1 : -1;
      const outX = rightX * sideSign;
      const outZ = rightZ * sideSign;
      const aimYaw = Math.atan2(-outX, -outZ);
      const camRightX = Math.cos(aimYaw);
      const camRightZ = -Math.sin(aimYaw);
      const dist = 3.2;
      // Offset player by -0.54 along camera right so third-person crosshair centers dead-on the tread
      const px = wp.x + outX * dist - camRightX * 0.54;
      const pz = wp.z + outZ * dist - camRightZ * 0.54;
      const pitch = Math.atan2(wp.y - 0.76, dist);
      sim.setPose(px, 0, pz, aimYaw, pitch);
      sim.player.fireCooldown = 0;
      sim.setAmmo(9, 4);
      sim.consumeEvents();
      sim.step(
        1 / 60,
        makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
      );
      expect(tread.destroyed).toBe(true);
      if (sim.consumeEvents().some((e) => e.type === "tank-stunned")) {
        sawStunned = true;
      }
    }
    expect(sawStunned).toBe(true);
    expect(tank.state).toBe("stunned_hatch_open");

    // Squirrel can stand directly on top of Father's Tank hull deck (y = 1.65)!
    const deckSupport = sim.findSupportY(tank.x, tank.z, 2.0);
    expect(deckSupport).toBeCloseTo(1.65, 2);

    // Blast open hatch from atop the tank to clear Phase 1 -> spawns 2 reinforcement Agents & unlocks Phase 1 Core!
    const agentsBeforeP2 = sim.agents.length;
    sim.setWeapon("shotgun");
    for (let s = 0; s < 3 && tank.phase === 1; s += 1) {
      sim.setPose(tank.x, 1.65, tank.z - 1.6, 0, 0.15);
      sim.player.fireCooldown = 0;
      sim.setAmmo(2, 4);
      sim.step(
        1 / 60,
        makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
      );
    }
    expect(tank.phase).toBe(2);
    expect(tank.state).toBe("patrol");
    expect(sim.agents.length).toBe(agentsBeforeP2 + 2);
    const p1Core = sim.goldenAcorns.find((g) => g.lockPhase === 1);
    expect(p1Core && sim.isGoldenAcornUnlocked(p1Core)).toBe(true);
    expect(sim.collectGoldenAcorn(3)).toBe(true);

    // Phase 2 -> use setBossTankStunned() + downward rocket blast on open hatch
    expect(sim.setBossTankStunned()).toBe(true);
    expect(tank.state).toBe("stunned_hatch_open");
    sim.setWeapon("rocket");
    sim.projectiles.push({
      id: 901,
      kind: "rocket",
      x: tank.x,
      y: 2.3,
      z: tank.z,
      vx: 0,
      vy: -5,
      vz: 0,
      ttl: 0.01,
      damage: 145,
    });
    sim.step(1 / 60, makeInput());
    expect(tank.phase).toBe(3);
    expect(sim.collectGoldenAcorn(4)).toBe(true);

    // Phase 3 -> stun + blast open hatch -> Tank defeated & auto-collects Father's Golden Crown for Victory!
    sim.setBossTankStunned();
    sim.projectiles.push({
      id: 902,
      kind: "rocket",
      x: tank.x,
      y: 2.3,
      z: tank.z,
      vx: 0,
      vy: -5,
      vz: 0,
      ttl: 0.01,
      damage: 160,
    });
    sim.step(1 / 60, makeInput());
    expect(tank.state).toBe("defeated");
    expect(sim.mode).toBe("victory");
    expect(sim.goldenAcornCount).toBe(6);

    // Perimeter brown acorn ring auto-refills when fewer than 8 remain
    sim.reset(false);
    sim.step(1 / 60, makeInput());
    for (let i = 0; i < 18; i += 1) {
      const b = sim.brownAcorns[i];
      if (b) b.collected = true;
    }
    sim.step(1 / 60, makeInput());
    expect(sim.brownAcorns.filter((b) => !b.collected).length).toBe(24);

    // Tank shell respects cover-block line of sight
    const hpBeforeShell = sim.player.hp;
    sim.setPose(-14.5, 0, -18.0, 0, 0); // Behind cover-sw ([-16.5,-12.5], [-16.5,-13.0])
    sim.projectiles.push({
      id: 903,
      kind: "tank-shell",
      x: -14.5,
      y: 0.5,
      z: -12.6, // Just north of cover-sw, within blast radius if LOS were ignored
      vx: 0,
      vy: -10,
      vz: 0,
      ttl: 0.01,
      damage: 1,
    });
    sim.step(1 / 60, makeInput());
    expect(sim.player.hp).toBe(hpBeforeShell);
  });

  it("supports Title Level Selector cycling, Pause Change Stage, Victory Next Stage, and localStorage persistence", () => {
    const mem = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (k) => mem.get(k) ?? null,
      setItem: (k, v) => {
        mem.set(k, v);
      },
      removeItem: (k) => {
        mem.delete(k);
      },
    };

    const sim = new SquirrelSimulation(true, "cookout-cul-de-sac", storage);
    expect(sim.levelId).toBe("cookout-cul-de-sac");

    // Cycle right on Title screen -> Stage 2
    sim.step(1 / 60, makeInput({ justPressed: { right: true } }));
    expect(sim.levelId).toBe("secret-bunker");
    expect(sim.mode).toBe("menu");

    // Cycle left twice -> wraps to Stage 5
    sim.step(1 / 60, makeInput({ justPressed: { left: true } }));
    expect(sim.levelId).toBe("cookout-cul-de-sac");
    sim.step(1 / 60, makeInput({ justPressed: { bumperLeft: true } }));
    expect(sim.levelId).toBe("fathers-tank-hangar");

    // Start Stage 5 -> Pause -> Change Stage returns to Title menu
    sim.startGame();
    expect(sim.mode).toBe("playing");
    sim.setPaused(true);
    sim.activatePauseOption("stage-select");
    expect(sim.mode).toBe("menu");

    // Clear Stage 1 -> persists to storage -> Next Stage advances to Stage 2
    sim.setLevel("cookout-cul-de-sac", false);
    sim.triggerVictory();
    expect(sim.levelProgress["cookout-cul-de-sac"].cleared).toBe(true);
    expect(sim.levelProgress["cookout-cul-de-sac"].bestGoldenAcorns).toBe(6);
    expect(sim.getAvailableEndOptions()[0]).toBe("next-stage");

    sim.activateEndOption("next-stage");
    expect(sim.levelId).toBe("secret-bunker");
    expect(sim.mode).toBe("playing");

    // Fresh simulation instance loads saved progress from storage
    const reloaded = new SquirrelSimulation(true, "cookout-cul-de-sac", storage);
    expect(reloaded.levelProgress["cookout-cul-de-sac"].cleared).toBe(true);
    expect(reloaded.levelProgress["cookout-cul-de-sac"].bestGoldenAcorns).toBe(6);
  });
});

describe("SquirrelSimulation review correctness regressions (#1–#16)", () => {
  it("#1 & #14: rockets detonate directly on Boss Tank turret/hatch and treads without wiping all 4 treads through hull", () => {
    const sim = new SquirrelSimulation(false, "fathers-tank-hangar", null);
    sim.step(1 / 60, makeInput());
    const tank = sim.bossTank;
    const spec = sim.level.bossTank;
    expect(tank).not.toBeNull();
    expect(spec).not.toBeNull();
    if (!tank || !spec) return;

    // 1. Direct horizontal rocket aimed at open hatch (above hullTopY, below turretTopY + 0.85) detonates on contact
    sim.setBossTankStunned();
    const hpBefore = tank.phaseHp;
    sim.projectiles.push({
      id: 9101,
      kind: "rocket",
      x: tank.x,
      y: tank.y + spec.hullTopY + 0.5,
      z: tank.z - 2.2,
      vx: 0,
      vy: 0,
      vz: 28,
      ttl: 2.0,
      damage: 145,
    });
    sim.step(0.05, makeInput());
    expect(sim.projectiles).toHaveLength(0);
    expect(tank.phase === 2 || tank.phaseHp < hpBefore).toBe(true);

    // 2. Direct rocket onto a single intact tread detonates on the tread and does NOT wipe all 4 treads through the hull!
    sim.reset(false);
    sim.step(1 / 60, makeInput());
    const tank2 = sim.bossTank;
    if (!tank2) return;
    const tread0 = tank2.treads[0];
    expect(tread0).toBeDefined();
    if (!tread0) return;
    const wp = getTankTreadWorldPos(tank2, tread0);
    const outX = wp.x - tank2.x;
    const outZ = wp.z - tank2.z;
    const outLen = Math.hypot(outX, outZ) || 1;
    sim.projectiles.push({
      id: 9102,
      kind: "rocket",
      x: wp.x + (outX / outLen) * 1.4,
      y: wp.y,
      z: wp.z + (outZ / outLen) * 1.4,
      vx: -(outX / outLen) * 28,
      vy: 0,
      vz: -(outZ / outLen) * 28,
      ttl: 2.0,
      damage: 145,
    });
    sim.step(0.05, makeInput());
    expect(sim.projectiles).toHaveLength(0);
    expect(tread0.destroyed).toBe(true);
    const intactAfter = tank2.treads.filter((t) => !t.destroyed).length;
    expect(intactAfter).toBeGreaterThanOrEqual(2);
  });

  it("#2: Stage 3 water slides accelerate to full ~15 m/s without ground friction fighting chute boost", () => {
    const sim = new SquirrelSimulation(false, "splash-zone", null);
    sim.step(1 / 60, makeInput());

    const chute = sim.slideChutes[0];
    expect(chute).toBeDefined();
    if (!chute) return;

    sim.setPose(chute.startX, chute.startY, chute.startZ, 0, 0);
    let maxSpeed = 0;
    for (let i = 0; i < 45; i += 1) {
      sim.step(1 / 60, makeInput());
      const speed = Math.hypot(sim.player.vx, sim.player.vz);
      if (speed > maxSpeed) maxSpeed = speed;
    }
    expect(maxSpeed).toBeGreaterThan(13.5);
  });

  it("#3: Shotgun 6-pellet blast preserves total damage while emitting only 1 hit event per target", () => {
    const sim = new SquirrelSimulation(false, "cookout-cul-de-sac", null);
    sim.giveAllWeapons();
    sim.setWeapon("shotgun");
    sim.step(1 / 60, makeInput());

    // Point-blank shotgun blast at an Agent with high HP
    const agent = sim.agents[0];
    expect(agent).toBeDefined();
    if (!agent) return;
    agent.x = 0;
    agent.y = 0;
    agent.z = -18;
    agent.hp = 200;
    sim.setPose(-0.54, 0, -20.2, 0, 0.05);
    sim.player.fireCooldown = 0;
    sim.consumeEvents();
    sim.step(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    const events = sim.consumeEvents();
    const hitEvents = events.filter((e) => e.type === "agent-hit");
    expect(hitEvents).toHaveLength(1);
    // Multiple pellets landed so total damage > single pellet (18)
    expect(agent.hp).toBeLessThan(200 - 36);

    // Point-blank shotgun blast at a Trash Bin emits only 1 trash-bin-hit event
    const bin = sim.trashBins[0];
    expect(bin).toBeDefined();
    if (!bin) return;
    sim.setPose(bin.x + 2.0, 0, bin.z, -Math.PI / 2, 0.05);
    sim.player.fireCooldown = 0;
    sim.setAmmo(2, 4);
    sim.consumeEvents();
    sim.step(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    const binEvents = sim.consumeEvents().filter((e) => e.type === "trash-bin-hit");
    expect(binEvents).toHaveLength(1);
  });

  it("#4 & #6: reuses collected dynamic acorn slots and prevents ragdolls/bins/acorns from falling to y=-100 in lava/water", () => {
    // 1. Dynamic acorn slot reuse
    const sim = new SquirrelSimulation(false, "cookout-cul-de-sac", null);
    sim.step(1 / 60, makeInput());
    const bin0 = sim.trashBins[0];
    const bin1 = sim.trashBins[1];
    expect(bin0).toBeDefined();
    expect(bin1).toBeDefined();
    if (!bin0 || !bin1) return;

    const initialCount = sim.brownAcorns.length;
    sim.setPose(bin0.x + 2.2, 0, bin0.z, -Math.PI / 2, 0.05);
    sim.step(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    expect(sim.brownAcorns.length).toBe(initialCount + 2);
    // Mark those 2 dynamic acorns collected, then blast bin1 -> reuses the 2 slots without growing the array!
    for (const a of sim.brownAcorns) {
      if (a.dynamic) a.collected = true;
    }
    sim.setPose(bin1.x + 2.2, 0, bin1.z, -Math.PI / 2, 0.05);
    sim.player.fireCooldown = 0;
    sim.step(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    expect(sim.brownAcorns.length).toBe(initialCount + 2);

    // 2. Stage 2 (lava): ragdolled agent, blasted bin, and dropped acorn settle cleanly (never y = -100)
    const bunker = new SquirrelSimulation(false, "secret-bunker", null);
    bunker.step(1 / 60, makeInput());
    const lavaAgent = bunker.agents[0];
    expect(lavaAgent).toBeDefined();
    if (lavaAgent) {
      lavaAgent.x = 0;
      lavaAgent.y = 0.5;
      lavaAgent.z = -10;
      lavaAgent.state = "ragdoll_launched";
      lavaAgent.stateTimer = 3.0;
      lavaAgent.vy = -8;
    }
    bunker.trashBins.push({
      id: 99,
      x: 0,
      y: 0.5,
      z: -10,
      vx: 0,
      vy: -8,
      vz: 0,
      rotX: 0,
      rotZ: 0,
      vRotX: 4,
      vRotZ: 4,
      blasted: true,
      acornsSpilled: true,
    });
    bunker.brownAcorns.push({
      id: 9999,
      x: 0,
      y: 0.5,
      z: -10,
      vx: 0,
      vy: -8,
      vz: 0,
      grounded: false,
      dynamic: true,
      collected: false,
      bobPhase: 0,
    });
    for (let i = 0; i < 60; i += 1) {
      bunker.step(1 / 60, makeInput());
    }
    expect(lavaAgent?.state).toBe("defeated");
    expect(lavaAgent?.y).toBeGreaterThanOrEqual(-1.5);
    const lavaBin = bunker.trashBins[bunker.trashBins.length - 1];
    expect(lavaBin?.y).toBeGreaterThanOrEqual(-1.5);
    expect(lavaBin?.vy).toBe(0);
    const lavaAcorn = bunker.brownAcorns[bunker.brownAcorns.length - 1];
    expect(lavaAcorn?.collected).toBe(true);
  });

  it("#7 & #8: final shot does not same-frame auto-reload, and defeat early-returns before pickups", () => {
    // 1. Final round shot while holding triggerRight must NOT spend a reload circle on the exact shot frame
    const sim = new SquirrelSimulation(false, "cookout-cul-de-sac", null);
    sim.step(1 / 60, makeInput());
    sim.setAmmo(1, 3.0);
    sim.player.fireCooldown = 0;
    sim.consumeEvents();
    sim.step(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    expect(sim.getCurrentAmmo()).toBe(0);
    expect(sim.player.reloadingTimer).toBe(0);
    expect(sim.player.reloadCircles).toBeGreaterThan(2.9);
    const shotEvents = sim.consumeEvents();
    expect(shotEvents.some((e) => e.type === "weapon-fired")).toBe(true);
    expect(shotEvents.some((e) => e.type === "reload-start")).toBe(false);

    // 2. Defeat from lava on the same frame as standing at a Golden Acorn must NOT overwrite defeat with victory
    const bunker = new SquirrelSimulation(false, "secret-bunker", null);
    bunker.step(1 / 60, makeInput());
    const unlockedIdx = bunker.goldenAcorns.findIndex((g) => g.lockKind === "none");
    expect(unlockedIdx).toBeGreaterThanOrEqual(0);
    // Collect every golden acorn except the unlocked one
    for (let i = 0; i < bunker.goldenAcorns.length; i += 1) {
      if (i !== unlockedIdx) {
        bunker.collectGoldenAcorn(i);
      }
    }
    const lastAcorn = bunker.goldenAcorns[unlockedIdx];
    expect(lastAcorn).toBeDefined();
    if (lastAcorn) {
      bunker.player.hp = 1;
      bunker.player.invulnTimer = 0;
      // Place player in lava right below the unlocked golden acorn (adjust acorn y so pickup overlaps lava death)
      (lastAcorn as { y: number }).y = 0.25;
      bunker.setPose(lastAcorn.x, 0.05, lastAcorn.z, 0, 0);
      bunker.consumeEvents();
      bunker.step(1 / 60, makeInput());
      expect(bunker.mode).toBe("defeat");
      const evs = bunker.consumeEvents();
      expect(evs.some((e) => e.type === "defeat")).toBe(true);
      expect(evs.some((e) => e.type === "victory")).toBe(false);
    }
  });

  it("#9 & #13: Boss Tank blocks LOS/agent-bullets, cover blocks tank weak-points, and muzzle clamps against thin fences", () => {
    // 1. Boss Tank hull blocks LOS and agent-bullets, and solid cover blocks Boss Tank weak-point hitscan
    const hangar = new SquirrelSimulation(false, "fathers-tank-hangar", null);
    hangar.step(1 / 60, makeInput());
    const tank = hangar.bossTank;
    expect(tank).not.toBeNull();
    if (tank) {
      // LOS across tank hull center (y=0.9 < hullTopY 1.65) is blocked
      expect(hangar.hasLineOfSight(tank.x - 5, 0.9, tank.z, tank.x + 5, 0.9, tank.z)).toBe(false);

      // Agent bullet traveling through tank hull toward player stops at hull and deals 0 damage
      hangar.setPose(tank.x + 4.5, 0.4, tank.z, 0, 0);
      const hpBefore = hangar.player.hp;
      hangar.projectiles.push({
        id: 9201,
        kind: "agent-bullet",
        x: tank.x - 4.0,
        y: 0.9,
        z: tank.z,
        vx: 24,
        vy: 0,
        vz: 0,
        ttl: 2.0,
        damage: 1,
      });
      for (let i = 0; i < 20; i += 1) {
        hangar.step(1 / 60, makeInput());
      }
      expect(hangar.player.hp).toBe(hpBefore);

      // Cover block directly in front of tank prevents shooting tank tread through cover
      hangar.setBossTankStunned();
      const hatchHpBefore = tank.phaseHp;
      // Place cover-sw ([-16.5,-12.5], y=0..2.2, z=[-16.5,-13.0]) between player and tank by moving tank right behind cover-sw
      tank.x = -14.5;
      tank.z = -11.4;
      hangar.setPose(-14.5 - 0.54, 0.2, -17.5, 0, 0.22);
      hangar.setWeapon("pistol");
      hangar.player.fireCooldown = 0;
      hangar.step(
        1 / 60,
        makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
      );
      expect(tank.phaseHp).toBe(hatchHpBefore);
    }

    // 2. #13: Standing flush against thin picket fence (x=-14.75..-14.25, z=-18.5..-13.2) with Shotgun (muzzleForward=0.78m) cannot hit Agent on opposite side
    const sim = new SquirrelSimulation(false, "cookout-cul-de-sac", null);
    sim.giveAllWeapons();
    sim.setWeapon("shotgun");
    sim.step(1 / 60, makeInput());
    const agent = sim.agents[0];
    expect(agent).toBeDefined();
    if (agent) {
      agent.x = -15.3;
      agent.y = 0;
      agent.z = -15.5;
      agent.hp = 100;
      // Player stands flush on east side of fence (x = -13.97, radius 0.28 touches -14.25) facing west (-PI/2)
      sim.setPose(-13.97, 0, -15.5, -Math.PI / 2, 0);
      sim.player.fireCooldown = 0;
      sim.step(
        1 / 60,
        makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
      );
      expect(agent.hp).toBe(100);
    }
  });

  it("#14, #15 & #16: single-pellet spread applies, takedown zeros dashTimer, menu exit skips ui-back, and camera scratch avoids allocations", () => {
    const sim = new SquirrelSimulation(false, "cookout-cul-de-sac", null);
    sim.step(1 / 60, makeInput());

    // #14: Pistol hipfire applies non-zero spread (hit point deviates slightly from exact straight line)
    sim.setPose(0, 0.5, -28, 0, 0);
    sim.consumeEvents();
    sim.step(
      1 / 60,
      makeInput({ justPressed: { triggerRight: true }, held: { triggerRight: true } }),
    );
    const fired = sim.consumeEvents().find((e) => e.type === "weapon-fired");
    expect(fired?.type).toBe("weapon-fired");
    if (fired?.type === "weapon-fired") {
      const lateralDev =
        Math.abs(fired.hitX - fired.originX) + Math.abs(fired.hitY - fired.originY);
      expect(lateralDev).toBeGreaterThan(0.01);
    }

    // #15: startTakedown zeros active dashTimer
    sim.player.dashTimer = 0.18;
    sim.triggerTakedownState();
    expect(sim.player.dashTimer).toBe(0);

    // #15: exit to launcher does not emit ui-back; selectMenuLevel emits ui-move
    sim.reset(true);
    sim.consumeEvents();
    expect(sim.selectMenuLevel("secret-bunker")).toBe(true);
    expect(sim.consumeEvents().some((e) => e.type === "ui-move")).toBe(true);

    sim.consumeEvents();
    sim.activateMenuOption("launcher");
    expect(sim.returnToLauncherRequested).toBe(true);
    expect(sim.consumeEvents().some((e) => e.type === "ui-back")).toBe(false);

    // #16: computeThirdPersonCamera & clampCameraAgainstSolids populate caller scratch object in place
    const camScratch = {
      camX: 0,
      camY: 0,
      camZ: 0,
      targetX: 0,
      targetY: 0,
      targetZ: 0,
      pivotX: 0,
      pivotY: 0,
      pivotZ: 0,
      fov: 0,
    };
    const res = computeThirdPersonCamera(sim.player, sim.level.solids, camScratch);
    expect(res).toBe(camScratch);
    expect(camScratch.fov).toBeGreaterThan(0);

    const vecScratch = { x: 0, y: 0, z: 0 };
    const clamped = clampCameraAgainstSolids(
      0,
      1,
      -28,
      0,
      1.5,
      -31,
      sim.level.solids,
      0.28,
      vecScratch,
    );
    expect(clamped).toBe(vecScratch);
    expect(vecScratch.z).toBeCloseTo(-31, 4);
  });
});
