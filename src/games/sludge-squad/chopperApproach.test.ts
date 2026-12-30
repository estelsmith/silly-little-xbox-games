import { describe, expect, it } from "vitest";
import { createChopperPose, writeChopperPose } from "./chopperApproach.ts";

describe("rescue chopper approach", () => {
  it("rests level and still on the pad, beam off, whenever it is ready to board", () => {
    for (const time of [0, 1.7, 12.3, 90]) {
      const pose = writeChopperPose(1, time, createChopperPose());
      expect(pose.y).toBeCloseTo(0, 6);
      expect(pose.pitch).toBeCloseTo(0, 6);
      expect(pose.roll).toBeCloseTo(0, 6);
      expect(pose.x).toBeCloseTo(0, 6);
      expect(pose.beam).toBe(0);
    }
  });

  it("leaves the pad centre free for the boarding player", () => {
    // The fuselage is 1.9 m to each side of its axis
    expect(writeChopperPose(1, 0, createChopperPose()).z - 1.9).toBeGreaterThan(1);
  });

  it("comes down steadily and never dips below the pad", () => {
    let previous = Infinity;
    for (let step = 0; step <= 40; step += 1) {
      const pose = writeChopperPose(step / 40, 3, createChopperPose());
      expect(pose.y).toBeGreaterThanOrEqual(0);
      expect(pose.y).toBeLessThan(previous);
      previous = pose.y;
    }
    for (let time = 0; time < 20; time += 0.25) {
      expect(writeChopperPose(0.95, time, createChopperPose()).y).toBeGreaterThan(0);
    }
  });
});
