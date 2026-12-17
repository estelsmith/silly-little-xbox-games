import { describe, expect, it } from "vitest";
import {
  computeKillCamPose,
  KILL_CAM_TIMINGS,
  KILL_CAM_VARIANTS,
  type KillCamState,
  type KillCamVariant,
} from "./killCams.ts";

function makeKillCam(variant: KillCamVariant, progress: number): KillCamState {
  const durationSec = KILL_CAM_TIMINGS[variant].durationSec;
  return {
    variant,
    targetId: "laurie",
    targetName: "Clara",
    killerX: -4.0,
    killerZ: -16.8,
    killerYaw: 0,
    victimStartX: -4.0,
    victimStartZ: -16.0,
    victimStartYaw: 0,
    elapsedSec: progress * durationSec,
    durationSec,
    primaryImpactFired: false,
    secondaryImpactFired: false,
    triggerVictoryOnEnd: false,
  };
}

describe("killCams", () => {
  it("lifts the victim cleanly off the ground during the rib-lift kill cam and drops them by the end", () => {
    const start = computeKillCamPose(makeKillCam("rib-lift", 0.05));
    const lifted = computeKillCamPose(makeKillCam("rib-lift", 0.52));
    const dropped = computeKillCamPose(makeKillCam("rib-lift", 1.0));

    expect(start.victim.y).toBeCloseTo(0, 2);
    expect(lifted.victim.y).toBeGreaterThan(0.45);
    expect(lifted.killer.armLeftX).toBeLessThan(-1.7);
    expect(lifted.killer.armRightX).toBeLessThan(-0.7);
    expect(lifted.killer.armRightX).toBeGreaterThan(-1.25);
    expect(lifted.killer.headZ).toBeGreaterThan(0.15);
    expect(dropped.victim.y).toBeLessThan(0.25);
    expect(Math.abs(dropped.victim.bodyPitchX)).toBeGreaterThan(1.3);
  });

  it("produces valid camera, killer, and victim poses across all 3 kill cam variants", () => {
    for (const variant of KILL_CAM_VARIANTS) {
      for (const p of [0, 0.2, 0.4, 0.65, 0.85, 1.0]) {
        const pose = computeKillCamPose(makeKillCam(variant, p));
        expect(Number.isFinite(pose.camera.desiredX)).toBe(true);
        expect(Number.isFinite(pose.camera.desiredY)).toBe(true);
        expect(Number.isFinite(pose.camera.desiredZ)).toBe(true);
        expect(Number.isFinite(pose.victim.y)).toBe(true);
        expect(pose.camera.desiredY).toBeGreaterThan(1.0);
      }
      const endPose = computeKillCamPose(makeKillCam(variant, 1.0));
      expect(Math.abs(endPose.victim.bodyPitchX)).toBeGreaterThan(1.3);
    }

    // Stabbing & environmental variants keep slash trail off; overhead cleave shows crescent trail
    expect(computeKillCamPose(makeKillCam("rib-lift", 0.16)).killer.slashTrailAlpha).toBe(0);
    expect(computeKillCamPose(makeKillCam("back-lunge", 0.4)).killer.slashTrailAlpha).toBe(0);
    expect(computeKillCamPose(makeKillCam("sedan-slam", 0.42)).victim.y).toBeGreaterThan(0.9);
    expect(computeKillCamPose(makeKillCam("wall-pin", 0.5)).victim.y).toBeGreaterThan(0.45);
    expect(
      computeKillCamPose(makeKillCam("head-tilt-slash", 0.36)).killer.slashTrailAlpha,
    ).toBeGreaterThan(0.3);
  });
});
