import { describe, expect, it } from "vitest";
import { BURIED_WARNING_THRESHOLD, STAGE_ORDER } from "./constants.ts";
import { computeBuriedRatio } from "./paintMath.ts";
import { getStageDefinition, isStageId, sampleStageSurfaceAtPoint, STAGES } from "./stages.ts";
import type { MecchaModelId } from "./types.ts";

const VALID_MODEL_IDS = new Set<MecchaModelId>([
  "painted-shotgun",
  "balloon-cluster",
  "chandelier",
  "ornate-painting",
  "grand-piano",
  "velvet-armchair",
  "fluted-column",
  "hay-bale",
  "studio-cow",
  "coat-rack",
]);

describe("stages", () => {
  it("validates stage IDs via isStageId and exposes all 3 iconic stages", () => {
    expect(STAGE_ORDER).toEqual(["party-mansion", "barn-studio", "backrooms-lounge"]);
    for (const id of STAGE_ORDER) {
      expect(isStageId(id)).toBe(true);
      expect(getStageDefinition(id)).toBe(STAGES[id]);
    }
    expect(isStageId("invalid-stage")).toBe(false);
    expect(isStageId(123)).toBe(false);
  });

  it("guarantees valid spawns, reachable waypoints, non-buried anchors, and valid models on every stage", () => {
    for (const id of STAGE_ORDER) {
      const stage = getStageDefinition(id);
      expect(stage.hidingAnchors.length).toBeGreaterThanOrEqual(10);
      expect(stage.patrolWaypoints.length).toBeGreaterThanOrEqual(8);
      expect(stage.props.length).toBeGreaterThanOrEqual(8);

      // Spawns must be inside bounds and completely collision-free
      expect(Math.abs(stage.hiderSpawn.x)).toBeLessThan(stage.arenaHalfW - 0.5);
      expect(Math.abs(stage.hiderSpawn.z)).toBeLessThan(stage.arenaHalfD - 0.5);
      expect(
        computeBuriedRatio(
          stage.hiderSpawn.x,
          stage.hiderSpawn.y,
          stage.hiderSpawn.z,
          "stand",
          stage,
        ),
      ).toBe(0);

      expect(Math.abs(stage.seekerSpawn.x)).toBeLessThan(stage.arenaHalfW - 0.5);
      expect(Math.abs(stage.seekerSpawn.z)).toBeLessThan(stage.arenaHalfD - 0.5);
      expect(
        computeBuriedRatio(
          stage.seekerSpawn.x,
          stage.seekerSpawn.y,
          stage.seekerSpawn.z,
          "stand",
          stage,
        ),
      ).toBe(0);

      // Every patrol waypoint must be inside bounds with zero solid collider overlap
      for (const wp of stage.patrolWaypoints) {
        expect(Math.abs(wp.x)).toBeLessThan(stage.arenaHalfW - 0.5);
        expect(Math.abs(wp.z)).toBeLessThan(stage.arenaHalfD - 0.5);
        expect(computeBuriedRatio(wp.x, wp.y, wp.z, "stand", stage)).toBe(0);
      }

      // Every hiding anchor must be inside bounds and NOT trigger buried warning
      for (const anchor of stage.hidingAnchors) {
        expect(Math.abs(anchor.x)).toBeLessThan(stage.arenaHalfW);
        expect(Math.abs(anchor.z)).toBeLessThan(stage.arenaHalfD);
        const buried = computeBuriedRatio(anchor.x, anchor.y, anchor.z, anchor.idealPose, stage);
        expect(buried, `${id}:${anchor.id} buried=${String(buried)}`).toBeLessThanOrEqual(
          BURIED_WARNING_THRESHOLD,
        );
      }

      // Every prop must reference a valid Package 1 MecchaModelId
      for (const prop of stage.props) {
        expect(VALID_MODEL_IDS.has(prop.modelId)).toBe(true);
      }
    }
  });

  it("samples accurate surface colors/roughness/labels for props, colliders, walls, and floors", () => {
    const mansion = getStageDefinition("party-mansion");

    // Near mint balloon cluster
    const balloonSample = sampleStageSurfaceAtPoint(mansion, 6.4, 0.7, 3.6);
    expect(balloonSample.colorHex).toBe("#3EFFD3");
    expect(balloonSample.roughness).toBeLessThan(0.1);

    // Near Red Brick Alcove wall
    const brickSample = sampleStageSurfaceAtPoint(mansion, -10.4, 1.2, 2.0);
    expect(brickSample.colorHex).toBe("#5C281E");
    expect(brickSample.pattern).toBe("brick");

    // Open floor in center
    const floorSample = sampleStageSurfaceAtPoint(mansion, 0, 0.05, -2.0);
    expect(floorSample.colorHex).toBe(mansion.floorHex);
    expect(floorSample.pattern).toBe("checker");

    // Perimeter turquoise sky wall in Barn Studio
    const barn = getStageDefinition("barn-studio");
    const skyWall = sampleStageSurfaceAtPoint(barn, -11.9, 2.0, -1.0);
    expect(skyWall.colorHex).toBe("#1FC2A8");
  });
});
