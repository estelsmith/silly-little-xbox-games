import { describe, expect, it } from "vitest";
import { createEmptyActionMap, type InputAction, type InputSnapshot } from "../../shared/input.ts";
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
  WEAPON_SPECS,
  WORLD_SOLIDS,
} from "./config.ts";
import { computeHeistRank, SquirrelSimulation } from "./simulation.ts";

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
    sim.step(1 / 60, makeInput({ justPressed: { down: true } }));
    expect(sim.endSelectedIndex).toBe(1);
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
