import { describe, expect, it } from "vitest";
import { BASE_STRAINS, INGREDIENTS } from "./constants.ts";
import {
  computeAcceptanceChance,
  createStarterStrains,
  formatEffectBadge,
  mixStrain,
} from "./strains.ts";
import type { CustomerState, EffectId } from "./types.ts";

function makeCustomer(overrides: Partial<CustomerState> = {}): CustomerState {
  return {
    id: "trent-sherman",
    name: "Trent Sherman",
    favoriteEffect: "spicy",
    unlockRank: "street-rat-1",
    unlocked: true,
    relationship: 20,
    addiction: 15,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    homeSpotId: "spot-motel-courtyard",
    activeDealId: null,
    waitingForDeal: false,
    activeEffects: [],
    effectTimerSec: 0,
    walkPhase: 0,
    appearance: {
      skinHex: "#f1c29b",
      shirtHex: "#2563eb",
      pantsHex: "#334155",
      hairHex: "#451a03",
      hairStyle: "short",
      heightScale: 1,
    },
    ...overrides,
  };
}

describe("strains", () => {
  it("creates all 4 starter strains with OG Kush listed by default", () => {
    const starters = createStarterStrains();
    expect(starters).toHaveLength(BASE_STRAINS.length);
    const og = starters.find((s) => s.id === "og-kush");
    expect(og?.listed).toBe(true);
    expect(og?.effects).toEqual(["calming"]);
    expect(starters.filter((s) => s.listed)).toHaveLength(1);
  });

  it("deterministically mixes strains with boosted value and two-word comedic names", () => {
    const starters = createStarterStrains();
    const og = starters[0];
    if (!og) throw new Error("Missing OG Kush");

    const mixA = mixStrain(og, "chili", 1);
    const mixB = mixStrain(og, "chili", 1);

    expect(mixA.id).toBe(mixB.id);
    expect(mixA.name).toBe(mixB.name);
    expect(mixA.name.split(" ")).toHaveLength(2);
    expect(mixA.effects).toContain("calming");
    expect(mixA.effects).toContain("spicy");
    expect(mixA.fairPrice).toBeGreaterThan(og.fairPrice);
    expect(mixA.askingPrice).toBe(mixA.fairPrice);
    expect(mixA.listed).toBe(true);
    expect(mixA.discoveredDay).toBe(1);
  });

  it("triggers chain mutations for cyclopean (energizing + bright-eyed) and explosive (spicy + energizing)", () => {
    const starters = createStarterStrains();
    const og = starters[0];
    if (!og) throw new Error("Missing OG Kush");

    const energized = mixStrain(og, "cuke", 1);
    expect(energized.effects).toContain("energizing");

    const cyclops = mixStrain(energized, "battery", 2);
    expect(cyclops.effects).toContain("cyclopean");
    expect(cyclops.fairPrice).toBeGreaterThan(energized.fairPrice + 15);

    const boom = mixStrain(energized, "chili", 2);
    expect(boom.effects).toContain("explosive");
    expect(boom.effects).toContain("spicy");
    expect(boom.fairPrice).toBeGreaterThan(energized.fairPrice + 20);
  });

  it("caps stacked effects cleanly to 4 even across many consecutive mixes", () => {
    const starters = createStarterStrains();
    let current = starters[0];
    if (!current) throw new Error("Missing OG Kush");

    for (const ing of INGREDIENTS) {
      current = mixStrain(current, ing.id, 3);
      expect(current.effects.length).toBeLessThanOrEqual(4);
      expect(current.ingredientsUsed.length).toBeLessThanOrEqual(4);
      expect(current.name.length).toBeGreaterThan(3);
      expect(current.name.length).toBeLessThan(28);
    }
  });

  it("computes acceptance chance favoring favoriteEffect and penalizing overpriced asks", () => {
    const starters = createStarterStrains();
    const og = starters[0];
    if (!og) throw new Error("Missing OG Kush");

    const spicyMix = mixStrain(og, "chili", 1);
    const fan = makeCustomer({ favoriteEffect: "spicy", relationship: 60, addiction: 40 });
    const neutral = makeCustomer({ favoriteEffect: "balding", relationship: 10, addiction: 10 });

    const fanChance = computeAcceptanceChance(spicyMix, fan, spicyMix.fairPrice, false);
    const neutralChance = computeAcceptanceChance(spicyMix, neutral, spicyMix.fairPrice, false);
    const greedyChance = computeAcceptanceChance(
      spicyMix,
      neutral,
      spicyMix.fairPrice * 2.5,
      false,
    );
    const bargainChance = computeAcceptanceChance(
      spicyMix,
      neutral,
      spicyMix.fairPrice * 0.7,
      false,
    );
    const sampleChance = computeAcceptanceChance(spicyMix, fan, 0, true);

    expect(fanChance).toBeGreaterThan(neutralChance);
    expect(bargainChance).toBeGreaterThan(neutralChance);
    expect(greedyChance).toBeLessThan(neutralChance);
    expect(greedyChance).toBeGreaterThanOrEqual(0.05);
    expect(sampleChance).toBeGreaterThan(0.8);
    expect(sampleChance).toBeLessThanOrEqual(0.98);
  });

  it("formats badges for every EffectId", () => {
    const allEffects: readonly EffectId[] = [
      "calming",
      "refreshing",
      "energizing",
      "sedating",
      "calorie-dense",
      "gingeritis",
      "anti-gravity",
      "balding",
      "spicy",
      "bright-eyed",
      "glowing",
      "cyclopean",
      "explosive",
    ];
    for (const effect of allEffects) {
      const badge = formatEffectBadge(effect);
      expect(badge.label.length).toBeGreaterThan(0);
      expect(badge.colorHex).toMatch(/^#[0-9a-f]{6}$/i);
      expect(badge.icon.length).toBeGreaterThan(0);
    }
  });
});
