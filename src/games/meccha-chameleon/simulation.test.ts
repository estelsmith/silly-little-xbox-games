import { describe, expect, it } from "vitest";
import { createEmptyActionMap, type InputAction, type InputSnapshot } from "../../shared/input.ts";
import {
  DEFAULT_CAMERA_FOV,
  FIXED_STEP_SECONDS,
  HIDER_HUNT_SECONDS,
  HIDER_PREP_SECONDS,
  SEEKER_MAX_HEARTS,
  SEEKER_MODE_AI_HIDER_COUNT,
  SEEKER_PREP_SECONDS,
  TAUNT_BONUS_POINTS,
  TAUNT_SURVIVE_SECONDS,
  ZOOM_CAMERA_FOV,
} from "./constants.ts";
import { MecchaChameleonSimulation } from "./simulation.ts";
import { getStageDefinition } from "./stages.ts";

function makeInput(overrides?: {
  readonly held?: readonly InputAction[];
  readonly justPressed?: readonly InputAction[];
  readonly moveX?: number;
  readonly moveY?: number;
  readonly aimX?: number;
  readonly aimY?: number;
}): InputSnapshot {
  const held = createEmptyActionMap();
  const justPressed = createEmptyActionMap();
  for (const act of overrides?.held ?? []) {
    held[act] = true;
  }
  for (const act of overrides?.justPressed ?? []) {
    justPressed[act] = true;
  }
  return {
    held,
    justPressed,
    moveX: overrides?.moveX ?? 0,
    moveY: overrides?.moveY ?? 0,
    aimX: overrides?.aimX ?? 0,
    aimY: overrides?.aimY ?? 0,
    gamepadConnected: false,
  };
}

function advanceSim(
  sim: MecchaChameleonSimulation,
  seconds: number,
  input: InputSnapshot = makeInput(),
  mouseDx = 0,
  mouseDy = 0,
): void {
  const steps = Math.ceil(seconds / FIXED_STEP_SECONDS);
  for (let i = 0; i < steps; i += 1) {
    sim.step(FIXED_STEP_SECONDS, input, mouseDx, mouseDy);
  }
}

describe("MecchaChameleonSimulation", () => {
  it("supports title navigation (role toggle, stage switch, start round, launcher request)", () => {
    const sim = new MecchaChameleonSimulation({ storage: null, startInTitle: true });
    expect(sim.mode).toBe("title");
    expect(sim.role).toBe("hider");
    expect(sim.stageId).toBe("party-mansion");

    // Navigate down to role selector and toggle to seeker
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["down"] }), 0, 0);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["right"] }), 0, 0);
    expect(sim.role).toBe("seeker");

    // Navigate down to stage selector and switch to barn-studio
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["down"] }), 0, 0);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["right"] }), 0, 0);
    expect(sim.stageId).toBe("barn-studio");

    // Navigate down to Return to Launcher and confirm
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["down"] }), 0, 0);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["confirm"] }), 0, 0);
    expect(sim.returnToLauncherRequested).toBe(true);

    // Navigate up to Start Round and launch
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["up"] }), 0, 0);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["up"] }), 0, 0);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["up"] }), 0, 0);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["confirm"] }), 0, 0);
    expect(sim.mode).toBe("prep");
  });

  it("handles Hider Prep painting, eyedropper, undo, reset, poses, movement, and wall-stick", () => {
    const sim = new MecchaChameleonSimulation({ storage: null, startInTitle: false });
    expect(sim.mode).toBe("prep");
    expect(sim.role).toBe("hider");

    // Open Paint Studio via Y / actionTertiary
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["actionTertiary"] }), 0, 0);
    expect(sim.activeOverlay).toBe("paint");

    // Cycle swatch, adjust roughness, pick pattern/size/zone, fill, stroke, undo, reset
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["dpadRight"] }), 0, 0);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["dpadUp"] }), 0, 0);
    sim.setPaintColorHsv(165, 0.76, 1);
    sim.setPaintRoughness(0.05);
    sim.setPaintPattern("stripes");
    sim.setBrushSize("large");
    sim.setTargetZone("all");
    sim.applyFillOrPattern();

    const afterFill = sim.getSnapshot();
    expect(afterFill.playerHider?.paint.zonePattern.torso).toBe("stripes");
    expect(afterFill.playerHider?.paint.roughness).toBe(0.05);

    sim.applyBrushStroke("head", 0.15, 0.2);
    const revAfterStroke = sim.getSnapshot().playerHider?.paint.revision ?? 0;
    sim.undoPaint();
    expect(sim.getSnapshot().playerHider?.paint.revision ?? 0).toBeGreaterThan(revAfterStroke);

    sim.applyEyedropperSample("#4F6E1E", 0.74, "Green Damask Gallery", "#2A3B10");
    expect(sim.getSnapshot().paintTool.activeHex).toBe("#4F6E1E");
    expect(sim.getSnapshot().paintTool.lastEyedropperLabel).toBe("Green Damask Gallery");

    sim.resetPaintWhite();
    expect(sim.getSnapshot().playerHider?.paint.baseHex).toBe("#EDEFF2");

    // Close Paint Studio with B / cancel
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["cancel"] }), 0, 0);
    expect(sim.activeOverlay).toBe("none");

    // Open Pose Wheel, move selection, confirm
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["bumperRight"] }), 0, 0);
    expect(sim.activeOverlay).toBe("pose");
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["right"] }), 0, 0);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["confirm"] }), 0, 0);
    expect(sim.activeOverlay).toBe("none");
    expect(sim.getSnapshot().playerHider?.pose).toBe("balloon-ball");

    // Teleport near Green Damask wall and test wall-stick + vertical climb + detach
    sim.teleportPlayer(10.0, 0, 2.0, -Math.PI / 2);
    sim.setPlayerPose("stand");
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["actionSecondary"] }), 0, 0);
    const stuckSnap = sim.getSnapshot();
    expect(stuckSnap.playerHider?.wallStuck).toBe(true);
    expect(stuckSnap.playerHider?.pose).toBe("wall-hug");

    // Climb upward on the wall
    advanceSim(sim, 0.35, makeInput({ held: ["confirm"] }));
    expect(sim.getSnapshot().playerHider?.y ?? 0).toBeGreaterThan(0.5);

    // Detach
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["actionSecondary"] }), 0, 0);
    expect(sim.getSnapshot().playerHider?.wallStuck).toBe(false);

    // Move and jump in open room
    sim.teleportPlayer(0, 0, -1.5);
    const startX = sim.getSnapshot().playerHider?.x ?? 0;
    advanceSim(sim, 0.25, makeInput({ moveX: 1, justPressed: [] }));
    expect(sim.getSnapshot().playerHider?.x).not.toBe(startX);
  });

  it("rewards Quick-Hide bonus, Whistle Taunt survival bonus, and survives full Hider Hunt", () => {
    const sim = new MecchaChameleonSimulation({ storage: null, startInTitle: false });
    const mansion = getStageDefinition("party-mansion");
    const mintAnchor = mansion.hidingAnchors[0];
    expect(mintAnchor).toBeDefined();
    if (!mintAnchor) return;

    // Paint glossy mint & tuck into balloon cluster anchor for >90% camo
    sim.teleportPlayer(mintAnchor.x, mintAnchor.y, mintAnchor.z, mintAnchor.yaw);
    sim.applyEyedropperSample(mintAnchor.surfaceHex, mintAnchor.surfaceRoughness, mintAnchor.label);
    sim.setPaintPattern(mintAnchor.surfacePattern);
    sim.applyFillOrPattern("all");
    sim.setPlayerPose(mintAnchor.idealPose);

    expect(sim.getSnapshot().playerHider?.camo.totalPercent).toBeGreaterThanOrEqual(92);

    // Lock hide early
    sim.lockHideEarly();
    expect(sim.mode).toBe("hunt");

    // Trigger whistle taunt and survive 8s
    sim.consumeEvents();
    sim.triggerWhistleTaunt();
    const tauntEvents = sim.consumeEvents();
    expect(tauntEvents.some((e) => e.type === "whistle-taunt")).toBe(true);

    // Keep AI seeker occupied or advance past taunt survive window while high camo protects us
    advanceSim(sim, TAUNT_SURVIVE_SECONDS + 0.5);
    const survivedEvents = sim.consumeEvents();
    const tauntSurvived = survivedEvents.find((e) => e.type === "taunt-survived");
    if (sim.mode === "hunt") {
      expect(tauntSurvived).toEqual({ type: "taunt-survived", bonus: TAUNT_BONUS_POINTS });
    }

    // Advance remaining hunt timer to reach Reveal
    advanceSim(sim, HIDER_HUNT_SECONDS);
    expect(sim.mode).toBe("reveal");
    const snap = sim.getSnapshot();
    expect(snap.revealBreakdown).not.toBeNull();
    expect(snap.revealBreakdown?.totalScore ?? 0).toBeGreaterThan(0);
    expect(snap.highScores.roundsPlayed).toBe(1);
  });

  it("allows AI Seeker to detect an uncamouflaged moving hider and trigger reveal loss", () => {
    const sim = new MecchaChameleonSimulation({ storage: null, startInTitle: false });
    // Place porcelain-white standing player directly in front of AI Seeker spawn
    sim.teleportPlayer(0, 0, -4.5, 0);
    sim.setPhaseForDebug("hunt");
    expect(sim.mode).toBe("hunt");

    // Hold cancel to emergency-flee while standing white in front of seeker
    advanceSim(sim, 6.0, makeInput({ held: ["cancel"], moveX: 0.4 }));
    expect(sim.mode).toBe("reveal");
    expect(sim.getSnapshot().revealBreakdown?.won).toBe(false);
  });

  it("runs full Seeker Mode loop: 3s prep, zoom, sonar ping, spotting all 5 AI chameleons -> S/A/B/C reveal", () => {
    const sim = new MecchaChameleonSimulation({ storage: null, startInTitle: true });
    sim.startRound("seeker", "barn-studio");
    expect(sim.mode).toBe("prep");
    expect(sim.getSnapshot().totalHiders).toBe(SEEKER_MODE_AI_HIDER_COUNT);

    // Advance past 3s hide countdown
    advanceSim(sim, SEEKER_PREP_SECONDS + 0.1);
    expect(sim.mode).toBe("hunt");

    // Inspect zoom tightens FOV
    advanceSim(sim, 0.4, makeInput({ held: ["triggerLeft"] }));
    const zoomedSnap = sim.getSnapshot();
    expect(zoomedSnap.seeker.zooming).toBe(true);
    expect(zoomedSnap.cameraFov).toBeLessThan(DEFAULT_CAMERA_FOV - 0.25);
    expect(zoomedSnap.cameraFov).toBeGreaterThanOrEqual(ZOOM_CAMERA_FOV - 0.01);

    // Sonar ping points to nearest unspotted chameleon
    sim.consumeEvents();
    sim.triggerSonarPing();
    const sonarSnap = sim.getSnapshot();
    expect(sonarSnap.seeker.sonarTargetDir).not.toBeNull();
    expect(sonarSnap.seeker.sonarCooldown).toBeGreaterThan(0);
    expect(sim.consumeEvents().some((e) => e.type === "sonar-ping")).toBe(true);

    // Spot all 5 AI chameleons using aimed shots
    for (let i = 0; i < SEEKER_MODE_AI_HIDER_COUNT; i += 1) {
      const snap = sim.getSnapshot();
      const target = snap.hiders.find((h) => !h.spotted);
      expect(target).toBeDefined();
      if (!target) break;

      // Stand on the chameleon's unobstructed front side and shoot directly at it
      const standX = target.x + Math.sin(target.yaw) * 0.85;
      const standZ = target.z + Math.cos(target.yaw) * 0.85;
      sim.teleportPlayer(standX, target.y, standZ, 0, 0);
      const seekerSnap = sim.getSnapshot().seeker;
      const dx = target.x - seekerSnap.x;
      const dy = target.y + 0.45 - (seekerSnap.y + 1.48);
      const dz = target.z - seekerSnap.z;
      const fired = sim.fireSeekerShot({ x: dx, y: dy, z: dz });
      expect(fired).toBe(true);

      // Clear shot cooldown before next shot
      if (sim.mode === "hunt") {
        advanceSim(sim, 0.6);
      }
    }

    expect(sim.mode).toBe("reveal");
    const reveal = sim.getSnapshot().revealBreakdown;
    expect(reveal?.won).toBe(true);
    expect(reveal?.rank).toMatch(/^[SABC]$/);
    expect(reveal?.totalScore ?? 0).toBeGreaterThan(1300);
  });

  it("tracks Seeker miss hearts, spawns wall paint splats, and ends round at 0 hearts", () => {
    const sim = new MecchaChameleonSimulation({ storage: null, startInTitle: true });
    sim.startRound("seeker", "backrooms-lounge");
    sim.setPhaseForDebug("hunt");

    // Shoot straight up at the ceiling 6 times to guarantee misses
    for (let i = 0; i < SEEKER_MAX_HEARTS; i += 1) {
      expect(sim.fireSeekerShot({ x: 0, y: 1, z: 0 })).toBe(true);
      if (sim.mode === "hunt") {
        advanceSim(sim, 0.6);
      }
    }

    expect(sim.mode).toBe("reveal");
    const snap = sim.getSnapshot();
    expect(snap.seeker.missHearts).toBe(0);
    expect(snap.splats.length).toBe(SEEKER_MAX_HEARTS);
    expect(snap.revealBreakdown?.won).toBe(false);
  });

  it("handles pause menu, reveal actions, frozen/debugPanelPaused, and debug helpers cleanly", () => {
    const sim = new MecchaChameleonSimulation({ storage: null, startInTitle: false });

    // Freeze halts timer countdown
    sim.setFrozen(true);
    const tBefore = sim.getSnapshot().phaseTimeRemaining;
    advanceSim(sim, 0.5);
    expect(sim.getSnapshot().phaseTimeRemaining).toBe(tBefore);
    sim.setFrozen(false);

    // Pause toggle + Resume
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["pause"] }), 0, 0);
    expect(sim.mode).toBe("paused");
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["confirm"] }), 0, 0);
    expect(sim.mode).toBe("prep");

    // Pause -> Restart Round (option 1)
    sim.setPaused(true);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["down"] }), 0, 0);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["confirm"] }), 0, 0);
    expect(sim.mode).toBe("prep");
    expect(sim.getSnapshot().phaseTimeRemaining).toBe(HIDER_PREP_SECONDS);

    // Trigger reveal with celebratory rainbow tracers
    sim.triggerRevealWithTracers();
    expect(sim.mode).toBe("reveal");
    expect(sim.getSnapshot().tracers.length).toBeGreaterThan(0);

    // Reveal menu: option 1 = Swap Role
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["right"] }), 0, 0);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["confirm"] }), 0, 0);
    expect(sim.role).toBe("seeker");
    expect(sim.mode).toBe("prep");

    // Debug state & helpers
    sim.setOrbit(1.2, 0.4, 5.0);
    sim.clearToast();
    const debugState = sim.getDebugState();
    expect(debugState.role).toBe("seeker");
    expect(debugState.stageId).toBe("party-mansion");
    expect(sim.getSnapshot().toastText).toBeNull();

    // Next stage helper cycles cleanly
    sim.nextStageAndStart();
    expect(sim.stageId).toBe("barn-studio");

    // Reset back to title
    sim.resetRun(true);
    expect(sim.mode).toBe("title");
  });

  it("covers paint overlay gamepad controls, wall-stick perimeter/far-away, buried nudge, and seeker movement", () => {
    const sim = new MecchaChameleonSimulation({ storage: null, startInTitle: false });

    // Far from any wall: wall-stick shows helpful toast without sticking
    sim.teleportPlayer(0, 0, -2.5);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["actionSecondary"] }), 0, 0);
    expect(sim.getSnapshot().playerHider?.wallStuck).toBe(false);
    expect(sim.getSnapshot().toastText).toContain("Move closer");

    // Stick to perimeter +X wall and climb down
    sim.teleportPlayer(11.6, 1.0, -4.0);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["actionSecondary"] }), 0, 0);
    expect(sim.getSnapshot().playerHider?.wallStuck).toBe(true);
    advanceSim(sim, 0.25, makeInput({ held: ["cancel"] }));
    expect(sim.getSnapshot().playerHider?.y ?? 1).toBeLessThan(0.9);
    // Detach
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["actionSecondary"] }), 0, 0);

    // Jump & crouch in Prep
    sim.teleportPlayer(0, 0, -2.5);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["confirm"] }), 0, 0);
    expect(sim.getSnapshot().playerHider?.grounded).toBe(false);
    advanceSim(sim, 0.9);
    expect(sim.getSnapshot().playerHider?.grounded).toBe(true);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["cancel"] }), 0, 0);
    expect(sim.getSnapshot().playerHider?.pose).toBe("box-crouch");

    // Paint Studio gamepad controls (dpadLeft/Down, bumperLeft/Right, actionSecondary undo, reticle move, orbit)
    sim.setOverlay("paint");
    const uBefore = sim.getSnapshot().paintTool.cursorU;
    sim.step(
      FIXED_STEP_SECONDS,
      makeInput({
        justPressed: ["dpadLeft", "dpadDown", "bumperLeft", "bumperRight"],
        moveX: 0.8,
        moveY: 0.6,
        aimX: 0.5,
      }),
      10,
      -5,
    );
    expect(sim.getSnapshot().paintTool.cursorU).toBeGreaterThan(uBefore);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["actionSecondary"] }), 0, 0);
    // Pause while overlay is open closes overlay cleanly instead of opening pause
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["pause"] }), 0, 0);
    expect(sim.activeOverlay).toBe("none");
    expect(sim.mode).toBe("prep");

    // Buried warning emits event & nudges player outward
    sim.consumeEvents();
    sim.teleportPlayer(-5.5, 0, 3.5);
    advanceSim(sim, 0.1);
    expect(sim.consumeEvents().some((e) => e.type === "buried-warning")).toBe(true);

    // Debug panel pause freezes stepping
    sim.setDebugPanelPaused(true);
    const tFrozen = sim.getSnapshot().phaseTimeRemaining;
    advanceSim(sim, 0.25);
    expect(sim.getSnapshot().phaseTimeRemaining).toBe(tFrozen);
    sim.setDebugPanelPaused(false);

    // Seeker movement, crouch, jump, mouse look, and default yaw/pitch shot
    sim.selectStage("barn-studio", false);
    sim.startRound("seeker", "barn-studio");
    sim.setPhaseForDebug("hunt");
    const sx0 = sim.getSnapshot().seeker.x;
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["confirm"] }), 12, -6);
    advanceSim(sim, 0.3, makeInput({ moveX: 1, moveY: 1, held: ["cancel"] }));
    expect(sim.getSnapshot().seeker.x).not.toBe(sx0);
    expect(sim.getSnapshot().seeker.crouching).toBe(true);
    expect(sim.fireSeekerShot()).toBe(true);
    // Immediate second shot blocked by cooldown
    expect(sim.fireSeekerShot()).toBe(false);

    // Pause menu option 2 -> Title & Reveal menu cancel -> Title
    sim.setPaused(true);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["up"] }), 0, 0);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["up"] }), 0, 0);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["confirm"] }), 0, 0);
    expect(sim.mode).toBe("title");

    sim.startRound("hider", "backrooms-lounge");
    sim.setPhaseForDebug("reveal");
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["cancel"] }), 0, 0);
    expect(sim.mode).toBe("title");
  });

  it("moves forward/backward/left/right in camera-relative directions for both Hider and Seeker", () => {
    const sim = new MecchaChameleonSimulation({ storage: null, startInTitle: false });

    // Hider at orbitYaw = 0: camera is at +Z looking toward -Z (forward = -Z, right = -X)
    sim.teleportPlayer(0, 0, -2.0);
    sim.setOrbit(0, 0.25, 4.0);
    const hz0 = sim.getSnapshot().playerHider?.z ?? 0;
    const hx0 = sim.getSnapshot().playerHider?.x ?? 0;

    // Pressing W / LS-Up (moveY = -1) MUST move forward (-Z, away from camera)
    advanceSim(sim, 0.2, makeInput({ moveY: -1 }));
    expect(sim.getSnapshot().playerHider?.z ?? 0).toBeLessThan(hz0 - 0.5);

    // Pressing D / LS-Right (moveX = +1) MUST move right on screen (-X when facing -Z)
    sim.teleportPlayer(0, 0, -2.0);
    advanceSim(sim, 0.2, makeInput({ moveX: 1 }));
    expect(sim.getSnapshot().playerHider?.x ?? 0).toBeLessThan(hx0 - 0.5);

    // Seeker at yaw = 0: camera looks toward +Z (forward = +Z, right = +X)
    sim.startRound("seeker", "party-mansion");
    sim.setPhaseForDebug("hunt");
    sim.teleportPlayer(0, 0, -4.0, 0, 0);
    const sz0 = sim.getSnapshot().seeker.z;
    const sx0 = sim.getSnapshot().seeker.x;

    // Pressing W / LS-Up (moveY = -1) MUST move forward (+Z)
    advanceSim(sim, 0.2, makeInput({ moveY: -1 }));
    expect(sim.getSnapshot().seeker.z).toBeGreaterThan(sz0 + 0.5);

    // Pressing D / LS-Right (moveX = +1) MUST strafe right (+X)
    sim.teleportPlayer(0, 0, -4.0, 0, 0);
    advanceSim(sim, 0.2, makeInput({ moveX: 1 }));
    expect(sim.getSnapshot().seeker.x).toBeGreaterThan(sx0 + 0.5);
  });

  it("supports full Paint Studio gamepad control (Y-axis reticle, LT section cycling, patterns/zones/brush/HSV/reset, swatch sync, undo roughness)", () => {
    const sim = new MecchaChameleonSimulation({ storage: null, startInTitle: false });
    sim.setOverlay("paint");

    // Moving LS Up (moveY = -1) moves screen reticle UP (cursorV decreases toward top)
    const vBefore = sim.getSnapshot().paintTool.cursorV;
    advanceSim(sim, 0.2, makeInput({ moveY: -1 }));
    expect(sim.getSnapshot().paintTool.cursorV).toBeLessThan(vBefore - 0.05);

    // Cycle LT through Pattern -> Zone -> Brush -> Hue -> Sat -> Val -> Roughness -> Reset
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["triggerLeft"] }), 0, 0);
    expect(sim.getSnapshot().paintTool.focusSection).toBe("pattern");
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["dpadRight"] }), 0, 0);
    expect(sim.getSnapshot().paintTool.pattern).toBe("stripes");

    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["triggerLeft"] }), 0, 0);
    expect(sim.getSnapshot().paintTool.focusSection).toBe("zone");
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["dpadRight"] }), 0, 0);
    expect(sim.getSnapshot().paintTool.targetZone).toBe("head");

    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["triggerLeft"] }), 0, 0);
    expect(sim.getSnapshot().paintTool.focusSection).toBe("brush");
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["dpadRight"] }), 0, 0);
    expect(sim.getSnapshot().paintTool.brushSize).toBe("large");

    // Hue / Sat / Val via D-Pad L/R
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["triggerLeft"] }), 0, 0);
    expect(sim.getSnapshot().paintTool.focusSection).toBe("hue");
    const hueBefore = sim.getSnapshot().paintTool.hue;
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["dpadRight"] }), 0, 0);
    expect(sim.getSnapshot().paintTool.hue).not.toBe(hueBefore);

    // Eyedropper syncs swatchIndex to exact palette index (or -1 for custom colors)
    sim.applyEyedropperSample("#E821A5", 0.05, "Magenta Balloons");
    expect(sim.getSnapshot().paintTool.swatchIndex).toBe(3);
    sim.applyEyedropperSample("#123456", 0.5, "Custom");
    expect(sim.getSnapshot().paintTool.swatchIndex).toBe(-1);

    // Fill with glossy coat, sample matte surface & fill, then Undo restores both chameleon and tool roughness
    sim.setPaintRoughness(0.05);
    sim.applyFillOrPattern("all");
    sim.applyEyedropperSample("#4F6E1E", 0.85, "Matte Wall");
    sim.applyFillOrPattern("all");
    expect(sim.getSnapshot().playerHider?.paint.roughness).toBe(0.85);
    sim.undoPaint();
    expect(sim.getSnapshot().paintTool.roughness).toBe(0.05);
    expect(sim.getSnapshot().playerHider?.paint.roughness).toBe(0.05);

    // Navigate to Reset section and confirm with A
    while (sim.getSnapshot().paintTool.focusSection !== "reset") {
      sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["triggerLeft"] }), 0, 0);
    }
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["confirm"] }), 0, 0);
    expect(sim.getSnapshot().playerHider?.paint.baseHex).toBe("#EDEFF2");
  });

  it("recovers AI Seeker from blocked whistle targets, clamps short-prop wall climbs, hits prone chameleons on head/feet, and scales Seeker zero-find score", () => {
    const sim = new MecchaChameleonSimulation({ storage: null, startInTitle: false });

    // 1. Wall-sticking onto a short prop (Grand Piano maxY=1.35) clamps climb below ceiling
    sim.teleportPlayer(-3.9, 0, 3.5);
    sim.toggleWallStick();
    expect(sim.getSnapshot().playerHider?.wallStuck).toBe(true);
    advanceSim(sim, 2.0, makeInput({ held: ["confirm"] }));
    expect(sim.getSnapshot().playerHider?.y ?? 99).toBeLessThanOrEqual(0.85);
    sim.toggleWallStick();
    expect(sim.getSnapshot().playerHider?.wallStuck).toBe(false);

    // 2. AI Seeker recovers cleanly when investigating a whistle from behind a solid partition
    sim.startRound("hider", "backrooms-lounge");
    sim.teleportPlayer(-7.2, 0, 1.0); // west side of backrooms-partition-west
    sim.setPhaseForDebug("hunt");
    sim.triggerWhistleTaunt();
    expect(sim.getSnapshot().seeker.aiBehavior).toBe("investigate");
    advanceSim(sim, 6.0);
    // Seeker must not freeze at the partition wall; it recovers to patrol/suspicious
    expect(sim.getSnapshot().seeker.aiBehavior).not.toBe("aiming");

    // 3. Seeker Reveal with 0/5 found awards 0 Hearts Bonus (no unearned +540)
    sim.startRound("seeker", "party-mansion");
    sim.setPhaseForDebug("hunt");
    sim.setPhaseForDebug("reveal");
    expect(sim.getSnapshot().revealBreakdown?.camoScore).toBe(0);
    expect(sim.getSnapshot().revealBreakdown?.totalScore).toBe(0);

    // 4. Pause horizontal L/R, Pose 4x2 vertical U/D, and Title L/R navigation
    sim.startRound("hider", "party-mansion");
    sim.setOverlay("pose");
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["down"] }), 0, 0);
    expect(sim.getSnapshot().poseFocusIndex).toBe(4);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["up"] }), 0, 0);
    expect(sim.getSnapshot().poseFocusIndex).toBe(0);
    sim.setOverlay("none");

    sim.setPaused(true);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["right"] }), 0, 0);
    expect(sim.getSnapshot().pauseFocusIndex).toBe(1);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["left"] }), 0, 0);
    expect(sim.getSnapshot().pauseFocusIndex).toBe(0);

    sim.resetRun(true);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["right"] }), 0, 0);
    expect(sim.getSnapshot().titleFocusIndex).toBe(3);
    sim.step(FIXED_STEP_SECONDS, makeInput({ justPressed: ["left"] }), 0, 0);
    expect(sim.getSnapshot().titleFocusIndex).toBe(0);
  });

  it("can hit and reveal AI chameleons across every hiding anchor on all 3 stages, including prone head/feet", () => {
    const stages = ["party-mansion", "barn-studio", "backrooms-lounge"] as const;
    for (const stageId of stages) {
      const sim = new MecchaChameleonSimulation({ storage: null, startInTitle: true });
      sim.startRound("seeker", stageId);
      sim.setPhaseForDebug("hunt");

      const hiders = sim.getSnapshot().hiders;
      expect(hiders.length).toBe(SEEKER_MODE_AI_HIDER_COUNT);

      for (const target of hiders) {
        // Place Seeker 1.1m in front of the chameleon's facing direction (or wall normal)
        const dirX = target.wallStuck ? target.wallNormalX : Math.sin(target.yaw);
        const dirZ = target.wallStuck ? target.wallNormalZ : Math.cos(target.yaw);
        sim.teleportPlayer(target.x + dirX * 1.1, target.y, target.z + dirZ * 1.1, 0, 0);
        const seeker = sim.getSnapshot().seeker;
        // Aim slightly toward the head end for horizontal prone poses to verify full-body hitbox
        const aimOffset = target.pose === "flat-plank" || target.pose === "prone-sphinx" ? 0.35 : 0;
        const aimX = target.x + Math.sin(target.yaw) * aimOffset - seeker.x;
        const aimY = target.y + 0.35 - (seeker.y + 1.48);
        const aimZ = target.z + Math.cos(target.yaw) * aimOffset - seeker.z;

        const beforeLeft = sim.getSnapshot().remainingHiders;
        expect(sim.fireSeekerShot({ x: aimX, y: aimY, z: aimZ })).toBe(true);
        expect(
          sim.getSnapshot().remainingHiders,
          `Failed to hit ${stageId}:${target.id} (${target.pose})`,
        ).toBe(beforeLeft - 1);
        if (sim.mode === "hunt") {
          advanceSim(sim, 0.6);
        }
      }
      expect(sim.mode).toBe("reveal");
      expect(sim.getSnapshot().revealBreakdown?.won).toBe(true);
    }
  });

  it("sanitizes NaN, Infinity, -Infinity, and zero-length vectors without hanging or poisoning state", () => {
    const sim = new MecchaChameleonSimulation({ storage: null, startInTitle: false });

    const beforePlayer = sim.getSnapshot().playerHider;
    expect(beforePlayer).not.toBeNull();

    // Non-finite teleport & yaw/normals must not poison position or hang normalizeAngle
    sim.teleportPlayer(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY);
    sim.teleportPlayer(
      1,
      0,
      1,
      Number.POSITIVE_INFINITY,
      Number.NaN,
      true,
      Number.NaN,
      Number.NEGATIVE_INFINITY,
    );
    const afterTp = sim.getSnapshot().playerHider;
    expect(Number.isFinite(afterTp?.x)).toBe(true);
    expect(Number.isFinite(afterTp?.y)).toBe(true);
    expect(Number.isFinite(afterTp?.z)).toBe(true);
    expect(Number.isFinite(afterTp?.yaw)).toBe(true);
    expect(Number.isFinite(afterTp?.wallNormalX)).toBe(true);
    expect(Number.isFinite(afterTp?.wallNormalZ)).toBe(true);

    // Non-finite orbit & huge angle (must finish in O(1))
    sim.setOrbit(Number.POSITIVE_INFINITY, Number.NaN, Number.NEGATIVE_INFINITY);
    sim.setOrbit(1e12, 0.3, 4.0);
    const orbitSnap = sim.getSnapshot();
    expect(Number.isFinite(orbitSnap.orbitYaw)).toBe(true);
    expect(Number.isFinite(orbitSnap.orbitPitch)).toBe(true);
    expect(Number.isFinite(orbitSnap.orbitDistance)).toBe(true);

    // Non-finite swatch, eyedropper roughness, brush stroke UVs, and mouse/stick deltas
    sim.selectSwatch(Number.NaN);
    sim.selectSwatch(Number.POSITIVE_INFINITY);
    expect(Number.isFinite(sim.getSnapshot().paintTool.swatchIndex)).toBe(true);

    sim.applyEyedropperSample("#3EFFD3", Number.NaN, "NaN Roughness");
    expect(Number.isFinite(sim.getSnapshot().paintTool.roughness)).toBe(true);

    const opsBefore = sim.getSnapshot().playerHider?.paint.ops.length ?? 0;
    sim.applyBrushStroke("torso", Number.NaN, Number.POSITIVE_INFINITY);
    expect(sim.getSnapshot().playerHider?.paint.ops.length).toBe(opsBefore);

    sim.step(
      FIXED_STEP_SECONDS,
      makeInput({ moveX: Number.NaN, moveY: Number.POSITIVE_INFINITY, aimX: Number.NaN }),
      Number.POSITIVE_INFINITY,
      Number.NaN,
    );
    const afterStep = sim.getSnapshot();
    expect(Number.isFinite(afterStep.orbitYaw)).toBe(true);
    expect(Number.isFinite(afterStep.orbitPitch)).toBe(true);
    expect(Number.isFinite(afterStep.playerHider?.x)).toBe(true);

    // Seeker shot with zero-length and non-finite aimDir falls back cleanly to seeker yaw/pitch
    sim.startRound("seeker", "party-mansion");
    sim.setPhaseForDebug("hunt");
    sim.teleportPlayer(0, 0, -4, 0, 0);
    expect(sim.fireSeekerShot({ x: 0, y: 0, z: 0 })).toBe(true);
    const tracerZero = sim.getSnapshot().tracers[0];
    expect(tracerZero).toBeDefined();
    expect(Number.isFinite(tracerZero?.end.x)).toBe(true);
    expect(Number.isFinite(tracerZero?.end.z)).toBe(true);
    expect(Math.hypot(tracerZero?.end.x ?? 0, (tracerZero?.end.z ?? 0) - -4)).toBeGreaterThan(0.5);

    advanceSim(sim, 0.6);
    expect(
      sim.fireSeekerShot({
        x: Number.NaN,
        y: Number.POSITIVE_INFINITY,
        z: Number.NEGATIVE_INFINITY,
      }),
    ).toBe(true);
    const lastTracer = sim.getSnapshot().tracers[sim.getSnapshot().tracers.length - 1];
    expect(Number.isFinite(lastTracer?.end.x)).toBe(true);
    expect(Number.isFinite(lastTracer?.end.y)).toBe(true);
    expect(Number.isFinite(lastTracer?.end.z)).toBe(true);
  });

  it("skips redundant camo recomputation while stationary in Prep and skips paint.revision bump on roughness-only changes", () => {
    const sim = new MecchaChameleonSimulation({ storage: null, startInTitle: false });

    // Stationary Prep stepping reuses the exact player.camo reference
    const camoBefore = sim.getSnapshot().playerHider?.camo;
    expect(camoBefore).toBeDefined();
    advanceSim(sim, 0.25);
    expect(sim.getSnapshot().playerHider?.camo).toBe(camoBefore);

    // Roughness change updates roughness & refreshes camo WITHOUT bumping paint.revision
    const revBefore = sim.getSnapshot().playerHider?.paint.revision ?? 0;
    sim.setPaintRoughness(0.1);
    const afterRough = sim.getSnapshot().playerHider;
    expect(afterRough?.paint.roughness).toBe(0.1);
    expect(afterRough?.paint.revision).toBe(revBefore);
    expect(afterRough?.camo).not.toBe(camoBefore);

    // Identical roughness call is a no-op (keeps camo reference intact)
    const camoAfterRough = afterRough?.camo;
    sim.setPaintRoughness(0.1);
    expect(sim.getSnapshot().playerHider?.camo).toBe(camoAfterRough);

    // Pose change refreshes camo immediately
    sim.setPlayerPose("box-crouch");
    const camoAfterPose = sim.getSnapshot().playerHider?.camo;
    expect(camoAfterPose).not.toBe(camoAfterRough);

    // Movement refreshes camo immediately
    advanceSim(sim, 0.1, makeInput({ moveX: 1 }));
    expect(sim.getSnapshot().playerHider?.camo).not.toBe(camoAfterPose);
  });

  it("coalesces multi-dot brush strokes into one undo entry when recordUndo is false on continuation dots", () => {
    const sim = new MecchaChameleonSimulation({ storage: null, startInTitle: false });
    sim.setPaintColorHsv(320, 0.85, 0.9);
    sim.applyFillOrPattern("all");
    const afterFillHex = sim.getSnapshot().playerHider?.paint.zoneHex.torso;

    // Switch color and apply a 5-dot drag stroke (first dot records undo, next 4 do not)
    sim.setPaintColorHsv(165, 0.8, 0.95);
    sim.applyBrushStroke("torso", 0.45, 0.7, true);
    sim.applyBrushStroke("torso", 0.48, 0.7, false);
    sim.applyBrushStroke("torso", 0.51, 0.7, false);
    sim.applyBrushStroke("torso", 0.54, 0.7, false);
    sim.applyBrushStroke("torso", 0.57, 0.7, false);
    expect(sim.getSnapshot().playerHider?.paint.ops.length).toBe(6);

    // Single undoPaint reverts the entire 5-dot drag back to the fill state
    sim.undoPaint();
    expect(sim.getSnapshot().playerHider?.paint.ops.length).toBe(1);
    expect(sim.getSnapshot().playerHider?.paint.zoneHex.torso).toBe(afterFillHex);
  });

  it("resets AI Seeker suspicion when switching targets and prevents post-reveal stepFixed leak on winning shot", () => {
    // (a) Per-target AI Seeker suspicion: high suspicion built on an AI decoy must reset when switching to player
    const sim = new MecchaChameleonSimulation({ storage: null, startInTitle: true });
    sim.startRound("hider", "party-mansion");
    const sloppyDecoy = sim
      .getSnapshot()
      .hiders.find((h) => !h.isPlayer && h.qualityTier === "sloppy");
    expect(sloppyDecoy).toBeDefined();
    if (!sloppyDecoy) return;

    // Paint player high-contrast neon magenta so they clearly out-rank the decoy once placed in front of Seeker
    sim.applyEyedropperSample("#E821A5", 0.02, "Neon Magenta");
    sim.applyFillOrPattern("all");

    // Lure the AI Seeker straight toward the sloppy decoy via whistle, then move player out of sight
    sim.teleportPlayer(sloppyDecoy.x, 0, sloppyDecoy.z);
    sim.setPhaseForDebug("hunt");
    sim.triggerWhistleTaunt();
    sim.teleportPlayer(-11.2, 0, -9.2);

    let reachedHighDecoySuspicion = false;
    for (let i = 0; i < 1200; i += 1) {
      sim.step(FIXED_STEP_SECONDS, makeInput(), 0, 0);
      const s = sim.getSnapshot().seeker;
      if (s.suspicion >= 0.55 && s.aiBehavior !== "cooldown") {
        reachedHighDecoySuspicion = true;
        break;
      }
    }
    expect(reachedHighDecoySuspicion).toBe(true);
    expect(sim.getSnapshot().seeker.suspicion).toBeGreaterThanOrEqual(0.55);

    // Move bright neon-magenta standing player right in front of the Seeker so sightline switches decoy -> player
    const seekerNow = sim.getSnapshot().seeker;
    sim.teleportPlayer(
      seekerNow.x + Math.sin(seekerNow.yaw) * 0.9,
      0,
      seekerNow.z + Math.cos(seekerNow.yaw) * 0.9,
      0,
    );

    // Step 1 frame: switching target from decoy -> player resets suspicion instead of one-shotting
    sim.step(FIXED_STEP_SECONDS, makeInput(), 0, 0);
    expect(sim.mode).toBe("hunt");
    expect(sim.getSnapshot().seeker.suspicion).toBeLessThan(0.15);

    // Verify post-shot cooldown blocks suspicion accumulation even with bright player directly in front
    const cooldownSim = new MecchaChameleonSimulation({ storage: null, startInTitle: true });
    cooldownSim.startRound("hider", "party-mansion");
    cooldownSim.applyEyedropperSample("#E821A5", 0.02, "Neon Magenta");
    cooldownSim.applyFillOrPattern("all");
    const decoy2 = cooldownSim
      .getSnapshot()
      .hiders.find((h) => !h.isPlayer && h.qualityTier === "sloppy");
    expect(decoy2).toBeDefined();
    if (!decoy2) return;
    cooldownSim.teleportPlayer(decoy2.x, 0, decoy2.z);
    cooldownSim.setPhaseForDebug("hunt");
    cooldownSim.triggerWhistleTaunt();
    cooldownSim.teleportPlayer(-11.2, 0, -9.2);

    let enteredCooldown = false;
    for (let i = 0; i < 1200; i += 1) {
      cooldownSim.step(FIXED_STEP_SECONDS, makeInput(), 0, 0);
      const s = cooldownSim.getSnapshot().seeker;
      if (s.aiBehavior === "cooldown" && s.shotCooldown > 0.5) {
        enteredCooldown = true;
        break;
      }
    }
    expect(enteredCooldown).toBe(true);
    const cooldownSeeker = cooldownSim.getSnapshot().seeker;
    cooldownSim.teleportPlayer(
      cooldownSeeker.x + Math.sin(cooldownSeeker.yaw) * 0.9,
      0,
      cooldownSeeker.z + Math.cos(cooldownSeeker.yaw) * 0.9,
      0,
    );
    advanceSim(cooldownSim, 0.2);
    expect(cooldownSim.getSnapshot().seeker.suspicion).toBe(0);

    // (b) Winning Seeker shot fired via input in step() must NOT fall through to stepFixed()
    const seekerSim = new MecchaChameleonSimulation({ storage: null, startInTitle: true });
    seekerSim.startRound("seeker", "party-mansion");
    seekerSim.setPhaseForDebug("hunt");

    // Spot the first 4 chameleons directly, leaving exactly 1 remaining
    const allHiders = seekerSim.getSnapshot().hiders;
    for (let i = 0; i < allHiders.length - 1; i += 1) {
      const target = allHiders[i];
      if (!target) continue;
      const dirX = target.wallStuck ? target.wallNormalX : Math.sin(target.yaw);
      const dirZ = target.wallStuck ? target.wallNormalZ : Math.cos(target.yaw);
      seekerSim.teleportPlayer(target.x + dirX * 1.1, target.y, target.z + dirZ * 1.1, 0, 0);
      const s = seekerSim.getSnapshot().seeker;
      expect(
        seekerSim.fireSeekerShot({
          x: target.x - s.x,
          y: target.y + 0.45 - (s.y + 1.48),
          z: target.z - s.z,
        }),
      ).toBe(true);
      advanceSim(seekerSim, 0.6);
    }

    const lastTarget = seekerSim.getSnapshot().hiders.find((h) => !h.spotted);
    expect(lastTarget).toBeDefined();
    if (!lastTarget) return;

    const dirX = lastTarget.wallStuck ? lastTarget.wallNormalX : Math.sin(lastTarget.yaw);
    const dirZ = lastTarget.wallStuck ? lastTarget.wallNormalZ : Math.cos(lastTarget.yaw);
    const sx = lastTarget.x + dirX * 1.1;
    const sz = lastTarget.z + dirZ * 1.1;
    const aimDx = lastTarget.x - sx;
    const aimDy = lastTarget.y + 0.45 - (lastTarget.y + 1.48);
    const aimDz = lastTarget.z - sz;
    const yaw = Math.atan2(aimDx, aimDz);
    const pitch = Math.atan2(aimDy, Math.hypot(aimDx, aimDz));
    seekerSim.teleportPlayer(sx, lastTarget.y, sz, yaw, pitch);

    const timeBeforeWinShot = seekerSim.getSnapshot().phaseTimeRemaining;
    // Fire the final winning shot through step() with dt > FIXED_STEP_SECONDS
    seekerSim.step(0.05, makeInput({ justPressed: ["triggerRight"] }), 0, 0);
    const afterWin = seekerSim.getSnapshot();
    expect(afterWin.mode).toBe("reveal");
    expect(afterWin.phaseTimeRemaining).toBe(timeBeforeWinShot);
    const winTracer = afterWin.tracers[afterWin.tracers.length - 1];
    expect(winTracer).toBeDefined();
    expect(winTracer?.age).toBe(0);
  });
});
