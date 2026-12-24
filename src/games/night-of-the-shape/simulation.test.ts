import { describe, expect, it } from "vitest";
import { createEmptyActionMap, type InputAction, type InputSnapshot } from "../../shared/input.ts";
import {
  SLASH_COOLDOWN_SEC,
  SLASH_DURATION_SEC,
  TOWN_HOUSES,
  TOWNSPEOPLE_SPECS,
} from "./config.ts";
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
    expect(sim2.environmentalKills).toBe(1);
  });

  it("telegraphs contextual prompts (silent kill, hood slam, wall pin, exposed kill, and fuse box)", () => {
    const sim = new StalkerSimulation(false);
    sim.actionGuardFrames = 0;

    // 1. Standard silent ambush in open street -> SILENT KILL
    const target = sim.townspeople[0];
    expect(target).toBeDefined();
    if (!target) return;
    target.x = 0;
    target.z = 0;
    target.yaw = 0;
    target.state = "routine_idle";
    sim.playerX = 0;
    sim.playerZ = -1.4;
    sim.playerYaw = 0;
    sim.update(0, makeInput());
    expect(sim.contextualPrompt?.kind).toBe("silent-kill");

    // 2. Near parked sedan -> HOOD SLAM
    target.x = -1.9;
    target.z = 15.8;
    sim.playerX = -1.9;
    sim.playerZ = 14.5;
    sim.update(0, makeInput());
    expect(sim.contextualPrompt?.kind).toBe("sedan-slam");

    // 3. Fleeing target while in Evil Within Tier III -> EXPOSED KILL
    target.state = "fleeing";
    sim.setEvilTier(3);
    sim.update(0, makeInput());
    expect(sim.contextualPrompt?.kind).toBe("exposed-kill");

    // 4. Facing an active exterior house fuse box -> CUT POWER
    sim.setEvilTier(1);
    const fuse = sim.fuseBoxes[0];
    expect(fuse).toBeDefined();
    if (!fuse) return;
    sim.playerX = fuse.x + 1.1;
    sim.playerZ = fuse.z;
    sim.playerYaw = -Math.PI / 2;
    sim.update(0, makeInput());
    expect(sim.contextualPrompt?.kind).toBe("fuse-box");
    expect(sim.contextualPrompt?.label).toBe("CUT POWER");
  });

  it("sabotages house fuse boxes via knife slash, cuts interior power, and lures the resident outside", () => {
    const sim = new StalkerSimulation(false);
    sim.actionGuardFrames = 0;
    const fuse = sim.fuseBoxes[0];
    expect(fuse).toBeDefined();
    if (!fuse) return;

    expect(sim.isHousePowered(fuse.houseId)).toBe(true);
    sim.playerX = fuse.x + 1.1;
    sim.playerZ = fuse.z;
    sim.playerYaw = -Math.PI / 2;

    sim.update(1 / 60, makeInput({ justPressed: { triggerRight: true } }));
    for (let i = 0; i < 10; i += 1) {
      sim.update(1 / 60, makeInput());
    }

    expect(fuse.sabotaged).toBe(true);
    expect(sim.isHousePowered(fuse.houseId)).toBe(false);
    expect(sim.fuseBoxesSabotaged).toBe(1);
    expect(sim.consumeEvents().some((e) => e.type === "fuseSabotaged")).toBe(true);

    const lured = sim.townspeople.find((p) => p.state === "investigate_fuse");
    expect(lured).toBeDefined();
    expect(lured?.investigateHouseId).toBe(fuse.houseId);
  });

  it("triggers body discovery panic when a patrolling townsperson spots an eliminated victim", () => {
    const sim = new StalkerSimulation(false);
    sim.actionGuardFrames = 0;
    const victim = sim.townspeople[0];
    const finder = sim.townspeople[1];
    expect(victim && finder).toBeTruthy();
    if (!victim || !finder) return;

    // Place player far away so finder reacts ONLY to the discovered body
    sim.playerX = -35;
    sim.playerZ = -35;

    victim.x = 0;
    victim.z = 5;
    victim.hp = 0;
    victim.state = "eliminated";
    victim.bodyDiscovered = false;

    finder.x = 0;
    finder.z = 0;
    finder.yaw = 0; // Facing directly north toward the exposed body at z = 5
    finder.state = "routine_walk";

    sim.update(0.1, makeInput());

    expect(victim.bodyDiscovered).toBe(true);
    expect(sim.bodiesDiscovered).toBe(1);
    expect(finder.state).toBe("fleeing");
    expect(sim.consumeEvents().some((e) => e.type === "bodyDiscovered")).toBe(true);
  });

  it("supports 12 townspeople with archetypes, night cycling on menu, and victory progression", () => {
    const sim = new StalkerSimulation(true);
    expect(sim.townspeople).toHaveLength(12);
    expect(sim.townspeople.some((p) => p.archetype === "watch")).toBe(true);
    expect(sim.townspeople.some((p) => p.archetype === "cautious")).toBe(true);
    expect(sim.townspeople.some((p) => p.archetype === "indoor")).toBe(true);
    expect(sim.townspeople.some((p) => p.archetype === "stroller")).toBe(true);

    // Cycle Night 1 -> Night 2 -> Night 3 (Blood Moon) on menu via right input
    sim.update(1 / 60, makeInput({ justPressed: { right: true } }));
    expect(sim.selectedNightId).toBe(2);
    sim.update(1 / 60, makeInput({ justPressed: { right: true } }));
    expect(sim.selectedNightId).toBe(3);
    expect(sim.getNightPreset().bloodMoon).toBe(true);
    expect(sim.townspeople.filter((p) => p.archetype === "watch").length).toBeGreaterThanOrEqual(5);

    // Cycle back to Night 1, complete night, and advance via "next" victory option
    sim.selectNight(1);
    sim.startHunt();
    sim.stealthKills = 10;
    sim.completeNight();
    expect(sim.mode).toBe("victory");
    expect(sim.lastScoreBreakdown?.totalScore).toBeGreaterThan(2000);
    expect(sim.getVictoryOptions()).toEqual(["next", "restart", "menu"]);
    sim.activateVictoryOption("next");
    expect(sim.selectedNightId).toBe(2);
    expect(sim.mode).toBe("playing");
  });

  it("supports Choose Character screen navigation, smooth stepping, confirm and cancel", () => {
    const sim = new StalkerSimulation(true);
    expect(sim.selectedCharacterId).toBe("the-shape");
    expect(sim.getSelectedCharacterSpec().weaponName).toBe("Kitchen Knife");

    // Navigate Main Menu down to "Choose Character" (index 1) and confirm
    sim.update(1 / 60, makeInput({ justPressed: { down: true } }));
    expect(sim.menuSelectedIndex).toBe(1);
    sim.update(1 / 60, makeInput({ justPressed: { confirm: true } }));
    expect(sim.mode).toBe("character-select");
    expect(sim.getPreviewCharacterId()).toBe("the-shape");
    expect(sim.characterStepProgress["the-shape"]).toBe(1);
    expect(sim.characterStepProgress.jason).toBe(0);

    // Move right to highlight Jason and verify smooth step-forward / step-back over time
    sim.update(1 / 60, makeInput({ justPressed: { right: true } }));
    expect(sim.getPreviewCharacterId()).toBe("jason");
    // Mid-transition: Jason stepping forward, Shape stepping back
    for (let i = 0; i < 8; i += 1) {
      sim.update(1 / 60, makeInput());
    }
    expect(sim.characterStepProgress.jason).toBeGreaterThan(0.2);
    expect(sim.characterStepProgress.jason).toBeLessThan(0.9);
    expect(sim.characterStepProgress["the-shape"]).toBeLessThan(0.8);
    expect(sim.characterStepVelocity.jason).toBeGreaterThan(0);

    // Finish step animation
    for (let i = 0; i < 20; i += 1) {
      sim.update(1 / 60, makeInput());
    }
    expect(sim.characterStepProgress.jason).toBe(1);
    expect(sim.characterStepProgress["the-shape"]).toBe(0);

    // Confirm (A) locks in Jason and returns to Main Menu
    sim.update(1 / 60, makeInput({ justPressed: { confirm: true } }));
    expect(sim.mode).toBe("menu");
    expect(sim.selectedCharacterId).toBe("jason");
    expect(sim.getSelectedCharacterSpec().weaponName).toBe("Camp Machete");

    // Re-open character select, move right to Ghost, confirm, then test cancel preserves Ghost
    sim.openCharacterSelect();
    expect(sim.getPreviewCharacterId()).toBe("jason");
    sim.update(1 / 60, makeInput({ justPressed: { right: true } }));
    expect(sim.getPreviewCharacterId()).toBe("ghost");
    for (let i = 0; i < 25; i += 1) {
      sim.update(1 / 60, makeInput());
    }
    expect(sim.characterStepProgress.ghost).toBe(1);
    expect(sim.characterStepProgress.jason).toBe(0);
    sim.update(1 / 60, makeInput({ justPressed: { confirm: true } }));
    expect(sim.mode).toBe("menu");
    expect(sim.selectedCharacterId).toBe("ghost");
    expect(sim.getSelectedCharacterSpec().weaponName).toBe("Hunting Knife");

    // Re-open character select, highlight Jason, then cancel (B) -> keeps Ghost
    sim.openCharacterSelect();
    expect(sim.getPreviewCharacterId()).toBe("ghost");
    sim.update(1 / 60, makeInput({ justPressed: { left: true } }));
    expect(sim.getPreviewCharacterId()).toBe("jason");
    sim.update(1 / 60, makeInput({ justPressed: { cancel: true } }));
    expect(sim.mode).toBe("menu");
    expect(sim.selectedCharacterId).toBe("ghost");
  });

  it("blocks slashing exterior fuse boxes from indoors, routes indoor residents out the doorway, and avoids duplicate body-discovery events", () => {
    const sim = new StalkerSimulation(false);
    const nwHouse = TOWN_HOUSES.find((h) => h.id === "house-nw-1");
    expect(nwHouse).toBeDefined();
    if (!nwHouse) return;

    // Stand inside NW house right against the East wall next to fuse-nw-1 (-13.22, 20.1) facing East
    sim.playerX = -14.1;
    sim.playerZ = 20.1;
    sim.playerYaw = Math.PI / 2;
    sim.update(1 / 60, makeInput());
    expect(sim.isIndoors).toBe(true);
    expect(sim.contextualPrompt).toBeNull();
    sim.triggerSlash();
    for (let i = 0; i < 12; i += 1) {
      sim.update(1 / 60, makeInput());
    }
    expect(sim.isHousePowered("house-nw-1")).toBe(true);

    // Move player away so the lured indoor resident walks out undisturbed through the front doorway to the breaker
    sim.playerX = 0;
    sim.playerZ = -30;
    const resident = sim.townspeople.find((p) => p.homeHouseId === "house-nw-1");
    expect(resident).toBeDefined();
    if (resident) {
      resident.x = nwHouse.x;
      resident.z = nwHouse.z;
      resident.state = "routine_walk";
      sim.sabotageFuseBoxById("fuse-nw-1");
      expect(resident.state).toBe("investigate_fuse");
      expect(resident.investigateStage).toBe(0);
      // Step forward enough frames for the resident to walk cleanly out the front door & reach outside
      for (let i = 0; i < 240; i += 1) {
        sim.update(1 / 30, makeInput());
      }
      expect(resident.investigateStage).toBeGreaterThanOrEqual(1);
      expect(
        Math.hypot(resident.x - resident.investigateX, resident.z - resident.investigateZ),
      ).toBeLessThan(1.5);
    }

    // Body discovery emits only bodyDiscovered (no duplicate spotted event), and openMainMenu clears kill cams
    const sim2 = new StalkerSimulation(false);
    const v = sim2.townspeople[0];
    const f = sim2.townspeople[1];
    expect(v && f).toBeTruthy();
    if (v && f) {
      v.x = 0;
      v.z = 5;
      v.hp = 0;
      v.state = "eliminated";
      v.bodyDiscovered = false;
      f.x = 0;
      f.z = 0;
      f.yaw = 0;
      f.state = "routine_walk";
      sim2.consumeEvents();
      sim2.update(0.1, makeInput());
      const evs = sim2.consumeEvents();
      expect(evs.filter((e) => e.type === "bodyDiscovered")).toHaveLength(1);
      expect(evs.filter((e) => e.type === "spotted")).toHaveLength(0);
    }

    // Pointer-lock pause guards against same-tick Escape unpause, and openMainMenu clears activeKillCam
    sim2.startDebugKillCam("rib-lift", 0, 0.4, false);
    expect(sim2.activeKillCam).not.toBeNull();
    sim2.setPaused(true, true);
    expect(sim2.mode).toBe("paused");
    sim2.update(1 / 60, makeInput({ justPressed: { pause: true } }));
    expect(sim2.mode).toBe("paused"); // Guarded against same-tick Escape race
    sim2.openMainMenu();
    expect(sim2.mode).toBe("menu");
    expect(sim2.activeKillCam).toBeNull();
  });

  it("blocks slashing through solid enterable house walls while allowing window stalking and doorway slashes", () => {
    const sim = new StalkerSimulation(false);
    sim.actionGuardFrames = 0;
    const nwHouse = TOWN_HOUSES.find((h) => h.id === "house-nw-1");
    expect(nwHouse).toBeDefined();
    if (!nwHouse) return;

    const victim = sim.townspeople[1];
    expect(victim).toBeDefined();
    if (!victim) return;

    // Victim stands just inside the south front-window wall (wall at z = 18.8..19.14, x = -21.7..-18.45)
    victim.x = -19.6;
    victim.z = 19.65;
    victim.yaw = 0;
    victim.state = "routine_idle";
    victim.idleTimer = 30;

    // Player stands directly outside the solid front-window wall facing north into the house
    sim.playerX = -19.6;
    sim.playerZ = 18.25;
    sim.playerYaw = 0;
    sim.update(1 / 60, makeInput({ held: { triggerLeft: true } }));

    // Stalking through the window works (hasLineOfSight is true), but slash prompt & attack are blocked!
    expect(sim.stalkingTargetId).toBe(victim.id);
    expect(sim.contextualPrompt).toBeNull();

    sim.triggerSlash();
    for (let i = 0; i < 12; i += 1) {
      sim.update(1 / 60, makeInput());
    }
    expect(victim.state).not.toBe("eliminated");
    expect(sim.activeKillCam).toBeNull();
    expect(sim.playerZ).toBeLessThan(18.8);

    // Moving to the open doorway center (x = -17.5) allows slashing cleanly through the open doorway
    victim.x = nwHouse.x;
    victim.z = nwHouse.z - nwHouse.halfZ + 0.7;
    sim.playerX = nwHouse.x;
    sim.playerZ = nwHouse.z - nwHouse.halfZ - 0.7;
    sim.playerYaw = 0;
    sim.slashCooldown = 0;
    sim.update(0, makeInput());
    expect(sim.contextualPrompt).not.toBeNull();
  });

  it("routes outdoor residents back inside enterable houses via their front porch doorway", () => {
    const sim = new StalkerSimulation(false);
    // Keep player far away so resident walks undisturbed
    sim.playerX = 0;
    sim.playerZ = -35;
    const danny = sim.townspeople.find((p) => p.homeHouseId === "house-nw-1");
    expect(danny).toBeDefined();
    if (!danny) return;

    // Place Danny outside at the NW fuse box inspect spot after finishing investigation, targeting interior waypoint 26
    danny.x = -12.1;
    danny.z = 20.1;
    danny.state = "routine_walk";
    danny.routeIndex = danny.route.indexOf(26);
    expect(danny.routeIndex).toBeGreaterThanOrEqual(0);

    // Step simulation so Danny routes around the SE corner to porch waypoint 19, then walks through the open door back inside
    let reachedInside = false;
    for (let i = 0; i < 650; i += 1) {
      sim.update(1 / 30, makeInput());
      if (Math.hypot(danny.x - -17.5, danny.z - 22.0) < 1.2) {
        reachedInside = true;
        break;
      }
    }
    expect(reachedInside).toBe(true);
  });

  it("persists supine corpse pitch and sedan-hood resting elevation after kill cams finish", () => {
    // 1. Rib-lift ends supine (bodyPitchX < -1.3)
    const sim1 = new StalkerSimulation(false);
    const v1 = sim1.townspeople[0];
    expect(v1).toBeDefined();
    if (!v1) return;
    sim1.startDebugKillCam("rib-lift", 0, 0, true);
    for (let i = 0; i < 180; i += 1) {
      sim1.update(1 / 60, makeInput());
      if (!sim1.activeKillCam) break;
    }
    expect(sim1.activeKillCam).toBeNull();
    expect(v1.corpsePitchX).toBeLessThan(-1.3);
    expect(v1.corpseY).toBeCloseTo(0.16, 2);
    expect(v1.corpseOnHood).toBe(false);

    // 2. Sedan-slam ends supine on top of the hood (corpseY > 1.0, corpseOnHood = true, not ejected off hood)
    const sim2 = new StalkerSimulation(false);
    const v2 = sim2.townspeople[0];
    expect(v2).toBeDefined();
    if (!v2) return;
    sim2.startDebugKillCam("sedan-slam", 0, 0, true);
    const anchorX = sim2.activeKillCam?.anchorX ?? 0;
    const anchorZ = sim2.activeKillCam?.anchorZ ?? 0;
    for (let i = 0; i < 180; i += 1) {
      sim2.update(1 / 60, makeInput());
      if (!sim2.activeKillCam) break;
    }
    expect(sim2.activeKillCam).toBeNull();
    expect(v2.corpseOnHood).toBe(true);
    expect(v2.corpsePitchX).toBeLessThan(-1.3);
    expect(v2.corpseY).toBeGreaterThan(1.0);
    expect(Math.hypot(v2.x - anchorX, v2.z - anchorZ)).toBeLessThan(1.4);
  });

  it("handles chasesTriggered on suspicious wound, debug-pause Escape guard, clamped mouse look, and O(1) wrapAngle", () => {
    // O(1) wrapAngle with extreme and non-finite angles
    expect(wrapAngle(1e9)).toBeGreaterThanOrEqual(-Math.PI);
    expect(wrapAngle(1e9)).toBeLessThanOrEqual(Math.PI);
    expect(wrapAngle(-1e9)).toBeGreaterThanOrEqual(-Math.PI);
    expect(wrapAngle(-1e9)).toBeLessThanOrEqual(Math.PI);
    expect(wrapAngle(Number.NaN)).toBe(0);
    expect(wrapAngle(Number.POSITIVE_INFINITY)).toBe(0);

    const sim = new StalkerSimulation(false);
    sim.actionGuardFrames = 0;

    // Clamped & finite mouse look
    const startYaw = sim.playerYaw;
    const startPitch = sim.playerPitch;
    sim.applyMouseLook(Number.NaN, 10);
    expect(sim.playerYaw).toBe(startYaw);
    expect(sim.playerPitch).toBe(startPitch);
    sim.applyMouseLook(99999, 0);
    expect(Math.abs(wrapAngle(sim.playerYaw - startYaw))).toBeCloseTo(300 * 0.0026, 4);

    // Pause input is ignored while debugPanelPaused is true
    sim.debugPanelPaused = true;
    sim.update(1 / 60, makeInput({ justPressed: { pause: true } }));
    expect(sim.mode).toBe("playing");
    sim.debugPanelPaused = false;

    // Wounding a highly suspicious (>= 0.75) townsperson transitions to fleeing and increments chasesTriggered
    const target = sim.townspeople[0];
    expect(target).toBeDefined();
    if (!target) return;
    target.x = 0;
    target.z = 0;
    target.yaw = 0;
    target.state = "suspicious";
    target.suspicion = 0.85;
    target.alertTimer = 4;
    sim.playerX = 0;
    sim.playerZ = -1.2;
    sim.playerYaw = 0;
    const chasesBefore = sim.chasesTriggered;
    sim.update(1 / 60, makeInput({ justPressed: { triggerRight: true } }));
    for (let i = 0; i < 10; i += 1) {
      sim.update(1 / 60, makeInput());
    }
    expect(target.state).toBe("fleeing");
    expect(target.hp).toBe(1);
    expect(sim.chasesTriggered).toBe(chasesBefore + 1);
  });
});
