import { describe, expect, it } from "vitest";
import { createEmptyActionMap, type InputAction, type InputSnapshot } from "../../shared/input.ts";
import { SLASH_COOLDOWN_SEC, SLASH_DURATION_SEC, TOWNSPEOPLE_SPECS } from "./config.ts";
import { lerpAngle, StalkerSimulation, wrapAngle } from "./simulation.ts";

function makeInput(
  overrides: Partial<{
    held: Partial<Record<InputAction, boolean>>;
    justPressed: Partial<Record<InputAction, boolean>>;
    moveX: number;
    moveY: number;
    aimX: number;
    aimY: number;
    gamepadConnected: boolean;
  }> = {},
): InputSnapshot {
  return {
    held: { ...createEmptyActionMap(), ...overrides.held },
    justPressed: { ...createEmptyActionMap(), ...overrides.justPressed },
    moveX: overrides.moveX ?? 0,
    moveY: overrides.moveY ?? 0,
    aimX: overrides.aimX ?? 0,
    aimY: overrides.aimY ?? 0,
    gamepadConnected: overrides.gamepadConnected ?? false,
  };
}

describe("StalkerSimulation", () => {
  it("wraps and interpolates angles across the +/-PI seam", () => {
    expect(wrapAngle(Math.PI * 1.5)).toBeCloseTo(-Math.PI / 2, 5);
    expect(wrapAngle(-Math.PI * 1.5)).toBeCloseTo(Math.PI / 2, 5);
    const mid = lerpAngle(Math.PI - 0.1, -Math.PI + 0.1, 0.5);
    expect(Math.abs(Math.abs(mid) - Math.PI)).toBeLessThan(0.01);
  });

  it("navigates the main menu, starts the hunt, pauses, and returns to launcher", () => {
    const sim = new StalkerSimulation(true);
    expect(sim.mode).toBe("menu");
    expect(sim.townspeople).toHaveLength(TOWNSPEOPLE_SPECS.length);

    sim.update(1 / 60, makeInput({ justPressed: { down: true } }));
    expect(sim.menuSelectedIndex).toBe(1);
    expect(sim.consumeEvents().some((e) => e.type === "uiMove")).toBe(true);
    // Hover setters emit uiMove only when index actually changes
    sim.setMenuSelectedIndex(1);
    expect(sim.consumeEvents()).toHaveLength(0);
    sim.setMenuSelectedIndex(0);
    expect(sim.menuSelectedIndex).toBe(0);
    expect(sim.consumeEvents().some((e) => e.type === "uiMove")).toBe(true);
    sim.setPauseSelectedIndex(2);
    expect(sim.consumeEvents().some((e) => e.type === "uiMove")).toBe(true);
    sim.setVictorySelectedIndex(1);
    expect(sim.consumeEvents().some((e) => e.type === "uiMove")).toBe(true);
    sim.setPauseSelectedIndex(0);
    sim.setVictorySelectedIndex(0);
    sim.consumeEvents();

    sim.update(1 / 60, makeInput({ justPressed: { confirm: true } }));
    expect(sim.mode).toBe("playing");
    expect(sim.getRemainingCount()).toBe(TOWNSPEOPLE_SPECS.length);

    // Pause -> Restart -> Pause -> Main Menu -> Return to Launcher
    sim.update(1 / 60, makeInput({ justPressed: { pause: true } }));
    expect(sim.mode).toBe("paused");
    sim.update(1 / 60, makeInput({ justPressed: { down: true } }));
    expect(sim.pauseSelectedIndex).toBe(1);
    sim.update(1 / 60, makeInput({ justPressed: { confirm: true } }));
    expect(sim.mode).toBe("playing");

    sim.setPaused(true);
    sim.activatePauseOption("menu");
    expect(sim.mode).toBe("menu");

    sim.update(1 / 60, makeInput({ justPressed: { cancel: true } }));
    expect(sim.returnToLauncherRequested).toBe(true);
  });

  it("moves faster while walking than stalking, turns with right stick & mouse, and toggles camera", () => {
    const sim = new StalkerSimulation(false);
    sim.actionGuardFrames = 0;

    const startZ = sim.playerZ;
    sim.playerYaw = 0;
    for (let i = 0; i < 30; i += 1) {
      sim.update(1 / 60, makeInput({ moveY: -1 }));
    }
    const walkDist = sim.playerZ - startZ;
    expect(walkDist).toBeGreaterThan(1.5);

    // Stalking slows movement speed
    const stalkStartZ = sim.playerZ;
    for (let i = 0; i < 30; i += 1) {
      sim.update(1 / 60, makeInput({ moveY: -1, held: { triggerLeft: true } }));
    }
    const stalkDist = sim.playerZ - stalkStartZ;
    expect(sim.isStalking).toBe(true);
    expect(stalkDist).toBeGreaterThan(0.5);
    expect(stalkDist).toBeLessThan(walkDist * 0.75);

    // Mouse look & camera perspective toggle (starts in first-person by default)
    const yawBefore = sim.playerYaw;
    sim.applyMouseLook(100, -40);
    expect(sim.playerYaw).not.toBe(yawBefore);
    expect(sim.cameraMode).toBe("first-person");
    sim.update(1 / 60, makeInput({ justPressed: { actionTertiary: true } }));
    expect(sim.cameraMode).toBe("third-person");
  });

  it("delivers an instant silent ambush takedown on an unaware townsperson", () => {
    const sim = new StalkerSimulation(false);
    sim.actionGuardFrames = 0;
    const victim = sim.townspeople[0];
    expect(victim).toBeDefined();
    if (!victim) return;

    // Position The Shape directly behind the unaware victim
    victim.state = "routine_walk";
    victim.yaw = 0;
    sim.playerX = victim.x;
    sim.playerZ = victim.z - 1.3;
    sim.playerYaw = 0;

    sim.update(1 / 60, makeInput({ justPressed: { triggerRight: true } }));
    expect(sim.totalSlashes).toBe(1);

    // Advance through slash hit window
    for (let i = 0; i < 10; i += 1) {
      sim.update(1 / 60, makeInput());
    }

    const events = sim.consumeEvents();
    expect(victim.state).toBe("eliminated");
    expect(victim.hp).toBe(0);
    expect(sim.stealthKills).toBe(1);
    expect(sim.getEliminatedCount()).toBe(1);
    expect(events.some((e) => e.type === "kill" && e.stealth)).toBe(true);

    // Silent ambush launches the 3rd-person kill cam (1st kill = rib-lift) and plays impact events
    expect(sim.activeKillCam).not.toBeNull();
    expect(sim.activeKillCam?.variant).toBe("rib-lift");
    let sawKillCamImpact = false;
    for (let i = 0; i < 160; i += 1) {
      sim.update(1 / 60, makeInput());
      if (sim.consumeEvents().some((e) => e.type === "killCamImpact")) {
        sawKillCamImpact = true;
      }
      if (!sim.activeKillCam) break;
    }
    expect(sawKillCamImpact).toBe(true);
    expect(sim.activeKillCam).toBeNull();
    expect(victim.eliminatedProgress).toBe(1);

    // Second & third silent kills cycle cleanly through head-tilt-slash and back-lunge
    const expectedVariants = ["head-tilt-slash", "back-lunge"] as const;
    for (let k = 0; k < expectedVariants.length; k += 1) {
      const nextVictim = sim.townspeople[k + 1];
      expect(nextVictim).toBeDefined();
      if (!nextVictim) continue;
      nextVictim.state = "routine_walk";
      nextVictim.suspicion = 0;
      nextVictim.yaw = 0;
      sim.actionGuardFrames = 0;
      sim.slashCooldown = 0;
      sim.playerX = nextVictim.x;
      sim.playerZ = nextVictim.z - 1.25;
      sim.playerYaw = 0;
      sim.update(1 / 60, makeInput({ justPressed: { triggerRight: true } }));
      for (let i = 0; i < 10; i += 1) {
        sim.update(1 / 60, makeInput());
      }
      expect(sim.activeKillCam?.variant).toBe(expectedVariants[k]);
      // Skip early after 0.5s with cancel
      for (let i = 0; i < 32; i += 1) {
        sim.update(1 / 60, makeInput());
      }
      sim.update(1 / 60, makeInput({ justPressed: { cancel: true } }));
      expect(sim.activeKillCam).toBeNull();
    }
  });

  it("takes two slashes to eliminate an alerted fleeing townsperson and triggers victory when all are down", () => {
    const sim = new StalkerSimulation(false);
    sim.actionGuardFrames = 0;
    const target = sim.townspeople[0];
    expect(target).toBeDefined();
    if (!target) return;

    // Eliminate everyone else first so finishing `target` completes the night
    for (let i = 1; i < sim.townspeople.length; i += 1) {
      const other = sim.townspeople[i];
      if (other) {
        other.state = "eliminated";
        other.hp = 0;
      }
    }

    target.state = "fleeing";
    target.suspicion = 1;
    target.alertTimer = 8;
    sim.playerX = target.x;
    sim.playerZ = target.z - 1.1;
    sim.playerYaw = 0;

    // First slash wounds target (HP 2 -> 1)
    sim.update(1 / 60, makeInput({ justPressed: { actionSecondary: true } }));
    for (let i = 0; i < 8; i += 1) {
      sim.update(1 / 60, makeInput());
    }
    expect(target.hp).toBe(1);
    expect(target.state).toBe("fleeing");
    expect(sim.mode).toBe("playing");

    // Wait out cooldown and reposition behind target for finishing slash
    for (let i = 0; i < Math.ceil((SLASH_COOLDOWN_SEC + SLASH_DURATION_SEC) * 60); i += 1) {
      sim.update(1 / 60, makeInput());
    }
    sim.playerX = target.x;
    sim.playerZ = target.z - 1.1;
    sim.playerYaw = 0;
    sim.update(1 / 60, makeInput({ justPressed: { triggerRight: true } }));
    for (let i = 0; i < 8; i += 1) {
      sim.update(1 / 60, makeInput());
    }

    expect(target.hp).toBe(0);
    expect(target.state).toBe("eliminated");
    expect(sim.mode).toBe("victory");
    expect(sim.consumeEvents().some((e) => e.type === "victory")).toBe(true);

    // Victory screen navigation -> Hunt Again
    sim.update(1 / 60, makeInput({ justPressed: { confirm: true } }));
    expect(sim.mode).toBe("playing");
    expect(sim.getRemainingCount()).toBe(TOWNSPEOPLE_SPECS.length);
  });

  it("makes townspeople spot the player directly in front of them and flee", () => {
    const sim = new StalkerSimulation(false);
    sim.actionGuardFrames = 0;
    const witness = sim.townspeople[0];
    expect(witness).toBeDefined();
    if (!witness) return;

    // Place witness on open Main Street facing south directly at the player
    witness.x = 0;
    witness.z = 0;
    witness.yaw = Math.PI;
    witness.state = "routine_walk";
    sim.playerX = 0;
    sim.playerZ = -3.0;
    sim.playerYaw = 0;

    for (let i = 0; i < 20; i += 1) {
      sim.update(1 / 60, makeInput());
    }

    expect(witness.state).toBe("fleeing");
    expect(sim.activeChaseCount).toBeGreaterThanOrEqual(1);
    expect(sim.heartbeatIntensity).toBeGreaterThan(0.6);
  });

  it("respects slashLockUntilRelease until mouse button is released", () => {
    const sim = new StalkerSimulation(false);
    sim.actionGuardFrames = 0;
    sim.slashLockUntilRelease = true;

    sim.update(
      1 / 60,
      makeInput({ held: { triggerRight: true }, justPressed: { triggerRight: true } }),
    );
    expect(sim.totalSlashes).toBe(0);

    // Release clears latch
    sim.update(1 / 60, makeInput({ held: { triggerRight: false } }));
    expect(sim.slashLockUntilRelease).toBe(false);

    sim.update(1 / 60, makeInput({ justPressed: { triggerRight: true } }));
    expect(sim.totalSlashes).toBe(1);
  });

  it("freezes simulation while debugPanelPaused is true, yet lets live debug kill cam previews play and re-freeze", () => {
    const sim = new StalkerSimulation(false);
    sim.actionGuardFrames = 0;
    sim.debugPanelPaused = true;

    const startClock = sim.elapsedNightSec;
    const startZ = sim.playerZ;
    sim.update(0.25, makeInput({ moveY: 1 }));
    expect(sim.elapsedNightSec).toBe(startClock);
    expect(sim.playerZ).toBe(startZ);

    // Triggering a live debug kill cam preview plays through to completion and restores the debug pause
    sim.startDebugKillCam("rib-lift", 0, 0, true);
    expect(sim.activeKillCam?.variant).toBe("rib-lift");
    expect(sim.isSimulationFrozen()).toBe(false);

    let sawImpact = false;
    for (let i = 0; i < 160; i += 1) {
      sim.update(1 / 60, makeInput());
      if (sim.consumeEvents().some((e) => e.type === "killCamImpact")) {
        sawImpact = true;
      }
      if (!sim.activeKillCam) break;
    }

    expect(sawImpact).toBe(true);
    expect(sim.activeKillCam).toBeNull();
    expect(sim.isSimulationFrozen()).toBe(true);
  });

  it("charges Evil Within from Tier I -> II -> III while stalking, grants 1-hit Exposed takedowns, then returns to Tier II", () => {
    const sim = new StalkerSimulation(false);
    sim.actionGuardFrames = 0;
    const victim = sim.townspeople[0];
    expect(victim).toBeDefined();
    if (!victim) return;

    // Position player behind victim on open Main Street facing them while holding Stalk
    victim.x = 0;
    victim.z = -10;
    victim.yaw = 0;
    victim.state = "routine_idle";
    victim.idleTimer = 30;
    sim.playerX = 0;
    sim.playerZ = -14.5;
    sim.playerYaw = 0;

    expect(sim.evilTier).toBe(1);
    let sawTier2 = false;
    let sawTier3 = false;
    for (let i = 0; i < 650; i += 1) {
      sim.update(1 / 60, makeInput({ held: { triggerLeft: true } }));
      for (const ev of sim.consumeEvents()) {
        if (ev.type === "evilTierUp" && ev.tier === 2) sawTier2 = true;
        if (ev.type === "evilTierUp" && ev.tier === 3) sawTier3 = true;
      }
      if (sim.evilTier === 3) break;
    }
    expect(sawTier2).toBe(true);
    expect(sawTier3).toBe(true);
    expect(sim.evilTier).toBe(3);

    // In Evil Within III (Exposed), even an alerted fleeing townsperson with full 2 HP goes down in 1 slash!
    victim.state = "fleeing";
    victim.hp = 2;
    sim.playerX = victim.x;
    sim.playerZ = victim.z - 1.5;
    sim.playerYaw = 0;
    sim.slashCooldown = 0;
    sim.update(1 / 60, makeInput({ justPressed: { triggerRight: true } }));
    for (let i = 0; i < 10; i += 1) {
      sim.update(1 / 60, makeInput());
    }
    expect(victim.state).toBe("eliminated");

    // Let Tier III timer expire -> returns cleanly to Tier II
    sim.evilTier3RemainingSec = 0.05;
    sim.update(0.1, makeInput());
    expect(sim.evilTier).toBe(2);
    expect(sim.consumeEvents().some((e) => e.type === "evilTierDown")).toBe(true);
  });

  it("triggers context-sensitive sedan-slam and wall-pin environmental kill cams on silent ambushes", () => {
    const sim = new StalkerSimulation(false);
    sim.actionGuardFrames = 0;

    // Ambush victim right next to the first parked retro-sedan -> sedan-slam!
    const v1 = sim.townspeople[0];
    expect(v1).toBeDefined();
    if (!v1) return;
    v1.x = -1.9;
    v1.z = 15.8;
    v1.yaw = 0;
    v1.state = "routine_idle";
    v1.idleTimer = 20;
    sim.playerX = -1.9;
    sim.playerZ = 14.6;
    sim.playerYaw = 0;
    sim.update(1 / 60, makeInput({ justPressed: { triggerRight: true } }));
    for (let i = 0; i < 10; i += 1) {
      sim.update(1 / 60, makeInput());
    }
    expect(sim.activeKillCam?.variant).toBe("sedan-slam");

    // Ambush victim right beside an enterable house interior wall -> wall-pin!
    const sim2 = new StalkerSimulation(false);
    sim2.actionGuardFrames = 0;
    const v2 = sim2.townspeople[1];
    expect(v2).toBeDefined();
    if (!v2) return;
    v2.x = -15.6;
    v2.z = 24.3;
    v2.yaw = 0;
    v2.state = "routine_idle";
    v2.idleTimer = 20;
    sim2.playerX = -15.6;
    sim2.playerZ = 23.1;
    sim2.playerYaw = 0;
    sim2.update(1 / 60, makeInput({ justPressed: { triggerRight: true } }));
    for (let i = 0; i < 10; i += 1) {
      sim2.update(1 / 60, makeInput());
    }
    expect(sim2.activeKillCam?.variant).toBe("wall-pin");
  });
});
