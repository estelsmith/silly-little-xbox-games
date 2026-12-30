/** Win rates and fight lengths in the real simulation, 40 seeds a cell. */
import { afterEach, describe, expect, it } from "vitest";
import { CARELESS, COMPETENT, GOOD, IDLE, playCell } from "./testBots.ts";
import type { BotSkill } from "./testBots.ts";

const SEEDS = 40;

interface Cell {
  readonly winRate: number;
  readonly averageSec: number;
}

function measure(skill: BotSkill, region: number, danger: number, seeds = SEEDS): Cell {
  let wins = 0;
  let seconds = 0;
  for (let seed = 0; seed < seeds; seed += 1) {
    const result = playCell(skill, seed, region, danger);
    expect(result.outcome).not.toBe("unfinished");
    wins += result.outcome === "won" ? 1 : 0;
    seconds += result.seconds;
  }
  return { winRate: wins / seeds, averageSec: seconds / seeds };
}

const CELLS = [
  [0, 1],
  [0, 2],
  [1, 1],
  [1, 3],
  [2, 1],
  [2, 3],
] as const;

// Long tests that never pause: let the test runner breathe between them.
afterEach(async () => {
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
});

describe("fight balance", () => {
  it.each(CELLS)(
    "region %i danger %i is won by an active captain, in good time",
    (region, danger) => {
      const good = measure(GOOD, region, danger);
      const competent = measure(COMPETENT, region, danger);
      expect(good.winRate).toBeGreaterThanOrEqual(0.95);
      expect(competent.winRate).toBeGreaterThanOrEqual(0.95);
      expect(good.averageSec).toBeGreaterThan(20);
      expect(good.averageSec).toBeLessThan(competent.averageSec);
      expect(competent.averageSec).toBeLessThan(105);
    },
    60_000,
  );

  it("forgives an idle captain at first, but not at the end", () => {
    expect(measure(IDLE, 0, 1).winRate).toBeGreaterThanOrEqual(0.85);
    const last = measure(IDLE, 2, 3).winRate;
    expect(last).toBeGreaterThanOrEqual(0.25);
    expect(last).toBeLessThanOrEqual(0.75);
  }, 60_000);

  it("punishes a careless one only in the hardest waters", () => {
    expect(measure(CARELESS, 0, 1).winRate).toBeGreaterThanOrEqual(0.95);
    // It loses about one in nine, so 40 seeds can miss every loss.
    expect(measure(CARELESS, 2, 3, 120).winRate).toBeLessThan(0.97);
  }, 60_000);
});
