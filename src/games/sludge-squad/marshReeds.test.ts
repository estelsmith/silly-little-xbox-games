import { describe, expect, it } from "vitest";
import { mudZoneWaterLevel, planMarshReeds, standingWaterDepth } from "./marshReeds.ts";
import { createWorldLayoutForOperation, sampleTerrainHeightAnalytical } from "./worldData.ts";

function seeded(): () => number {
  let state = 7;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

describe("planMarshReeds", () => {
  it.each(["sludge-valley", "red-tide", "slob-blitz"] as const)(
    "roots every cattail of %s at the waterline of one of its own bogs",
    (operation) => {
      const layout = createWorldLayoutForOperation(operation);
      const heightAt = (x: number, z: number): number =>
        sampleTerrainHeightAnalytical(x, z, layout.biomeId);
      const reeds = planMarshReeds(layout, heightAt, (x) => Math.abs(x) < 6, seeded());

      expect(reeds.length).toBeGreaterThan(20);
      for (const reed of reeds) {
        const bog = layout.mudZones.find(
          (zone) =>
            Math.hypot((reed.x - zone.x) / zone.radiusX, (reed.z - zone.z) / zone.radiusZ) < 1.13 &&
            heightAt(reed.x, reed.z) <= mudZoneWaterLevel(zone.id) + 0.17,
        );
        expect(bog).toBeDefined();
        expect(Math.abs(reed.x)).toBeGreaterThanOrEqual(6);
        // The clump mesh is 1.92 m tall at scale 1: keep it below a 1.7 m eye line
        expect(reed.height * 1.92).toBeLessThan(1.7);
      }
    },
  );

  it("places nothing where the whole bog is dry", () => {
    const layout = createWorldLayoutForOperation("red-tide");
    expect(
      planMarshReeds(
        layout,
        () => 0.5,
        () => false,
        seeded(),
      ),
    ).toEqual([]);
  });
});

describe("standingWaterDepth", () => {
  const { mudZones } = createWorldLayoutForOperation("sludge-valley");

  it("measures from the ground up to the level of the bog around the point", () => {
    expect(standingWaterDepth(mudZones, -12, -20, -0.78)).toBeCloseTo(0.32);
    expect(standingWaterDepth(mudZones, 0, 56, -1)).toBeCloseTo(0.22);
  });

  it("is zero on ground above the water and outside every bog", () => {
    expect(standingWaterDepth(mudZones, -12, -20, 0.1)).toBe(0);
    expect(standingWaterDepth(mudZones, 0, -70, -3)).toBe(0);
  });
});
