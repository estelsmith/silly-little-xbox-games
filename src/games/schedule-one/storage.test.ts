import { describe, expect, it } from "vitest";
import type { StorageLike } from "../../shared/storage.ts";
import { DAY_START_MINUTE, HOTBAR_SIZE } from "./constants.ts";
import {
  STORAGE_KEY,
  clearEmpireState,
  hasSavedEmpire,
  loadEmpireState,
  saveEmpireState,
  type SaveEmpirePayload,
} from "./storage.ts";
import { createStarterStrains } from "./strains.ts";

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function createSamplePayload(): SaveEmpirePayload {
  return {
    version: 1,
    day: 3,
    timeMinutes: 840,
    cash: 425,
    bank: 900,
    xp: 310,
    ownsSkateboard: true,
    sweatshopUnlocked: true,
    selectedSlot: 2,
    hotbar: [
      {
        id: "tool:watering-can",
        category: "tool",
        name: "Watering Can",
        shortLabel: "Water",
        quantity: 1,
        colorHex: "#38bdf8",
      },
      {
        id: "pack:jar:og-kush",
        category: "packaged",
        name: "OG Kush (Jar ×5)",
        shortLabel: "OG Kush J",
        quantity: 2,
        colorHex: "#4ade80",
        strainId: "og-kush",
        baseStrainId: "og-kush",
        packageType: "jar",
        unitsPerPack: 5,
      },
      null,
      null,
      null,
      null,
      null,
      null,
    ],
    pots: [
      {
        id: "motel-pot-1",
        location: "motel",
        x: -38.6,
        y: 0.12,
        z: -8.2,
        unlocked: true,
        stage: "mature",
        baseStrainId: "og-kush",
        growthProgress: 1,
        waterLevel: 0.8,
        soilUsesLeft: 2,
      },
    ],
    deadDrops: [
      {
        id: "drop-motel",
        name: "Motel Alley Stash",
        x: -42.4,
        y: 0,
        z: -14.5,
        pendingSeeds: { "og-kush": 3 },
        readyInSec: 0,
        hasLoot: true,
      },
    ],
    strains: createStarterStrains(),
    customers: [{ id: "trent-sherman", relationship: 75, addiction: 40, unlocked: true }],
  };
}

describe("storage", () => {
  it("saves, detects, loads, and clears empire state cleanly", () => {
    const store = createMemoryStorage();
    expect(hasSavedEmpire(store)).toBe(false);
    expect(loadEmpireState(store)).toBeNull();

    const payload = createSamplePayload();
    expect(saveEmpireState(store, payload)).toBe(true);
    expect(hasSavedEmpire(store)).toBe(true);

    const loaded = loadEmpireState(store);
    expect(loaded).not.toBeNull();
    expect(loaded?.day).toBe(3);
    expect(loaded?.cash).toBe(425);
    expect(loaded?.bank).toBe(900);
    expect(loaded?.ownsSkateboard).toBe(true);
    expect(loaded?.sweatshopUnlocked).toBe(true);
    expect(loaded?.hotbar).toHaveLength(HOTBAR_SIZE);
    expect(loaded?.hotbar[1]?.unitsPerPack).toBe(5);
    expect(loaded?.deadDrops[0]?.pendingSeeds["og-kush"]).toBe(3);
    expect(loaded?.customers[0]?.relationship).toBe(75);

    clearEmpireState(store);
    expect(hasSavedEmpire(store)).toBe(false);
    expect(loadEmpireState(store)).toBeNull();
  });

  it("defensively rejects malformed, wrong-version, or strainless save payloads", () => {
    const store = createMemoryStorage();

    store.setItem(STORAGE_KEY, "not-valid-json{{{");
    expect(loadEmpireState(store)).toBeNull();

    store.setItem(STORAGE_KEY, JSON.stringify({ version: 99, strains: createStarterStrains() }));
    expect(loadEmpireState(store)).toBeNull();

    store.setItem(STORAGE_KEY, JSON.stringify({ version: 1, strains: [] }));
    expect(loadEmpireState(store)).toBeNull();
  });

  it("sanitizes out-of-range numbers and drops corrupt entries while preserving valid data", () => {
    const store = createMemoryStorage();
    store.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        day: -5,
        timeMinutes: 999999,
        cash: -100,
        bank: "nan",
        xp: 50.9,
        selectedSlot: 99,
        hotbar: [
          { id: "bad-zero", category: "soil", name: "Soil", shortLabel: "S", quantity: 0 },
          {
            id: "soil:lennys",
            category: "soil",
            name: "Lenny's Soil",
            shortLabel: "Soil",
            quantity: 3,
          },
          { id: "invalid-cat", category: "lasers", name: "X", shortLabel: "X", quantity: 1 },
        ],
        pots: [
          { id: "bad-stage", location: "motel", stage: "exploding" },
          {
            id: "motel-pot-1",
            location: "motel",
            x: -38.6,
            y: 0.12,
            z: -8.2,
            unlocked: true,
            stage: "seedling",
            baseStrainId: "og-kush",
            growthProgress: 5,
            waterLevel: -2,
            soilUsesLeft: 99,
          },
        ],
        deadDrops: [{ id: "drop-motel", name: "Stash", pendingSeeds: { "og-kush": 2, bogus: 5 } }],
        strains: [
          {
            id: "og-kush",
            name: "OG Kush",
            baseStrainId: "og-kush",
            effects: ["bogus"],
            fairPrice: 2,
          },
        ],
        customers: [{ id: "trent-sherman", relationship: 999, addiction: -10, unlocked: true }],
      }),
    );

    const loaded = loadEmpireState(store);
    expect(loaded).not.toBeNull();
    expect(loaded?.day).toBe(1);
    expect(loaded?.timeMinutes).toBeGreaterThanOrEqual(DAY_START_MINUTE);
    expect(loaded?.cash).toBe(0);
    expect(loaded?.bank).toBe(0);
    expect(loaded?.xp).toBe(50);
    expect(loaded?.selectedSlot).toBe(HOTBAR_SIZE - 1);
    expect(loaded?.hotbar[0]).toBeNull();
    expect(loaded?.hotbar[1]?.quantity).toBe(3);
    expect(loaded?.hotbar[2]).toBeNull();
    expect(loaded?.pots).toHaveLength(1);
    expect(loaded?.pots[0]?.growthProgress).toBe(1);
    expect(loaded?.pots[0]?.waterLevel).toBe(0);
    expect(loaded?.pots[0]?.soilUsesLeft).toBe(3);
    expect(loaded?.strains[0]?.effects).toEqual(["calming"]);
    expect(loaded?.strains[0]?.fairPrice).toBe(10);
    expect(loaded?.customers[0]?.relationship).toBe(100);
    expect(loaded?.customers[0]?.addiction).toBe(0);
  });

  it("handles null or throwing storage gracefully", () => {
    const throwingStore: StorageLike = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(saveEmpireState(null, createSamplePayload())).toBe(false);
    expect(saveEmpireState(throwingStore, createSamplePayload())).toBe(false);
    expect(loadEmpireState(null)).toBeNull();
    expect(loadEmpireState(throwingStore)).toBeNull();
    expect(() => {
      clearEmpireState(null);
      clearEmpireState(throwingStore);
    }).not.toThrow();
  });

  it("round-trips overflowItems and active deals, and repairs planted pots missing baseStrainId", () => {
    const store = createMemoryStorage();
    const base = createSamplePayload();
    const payload: SaveEmpirePayload = {
      ...base,
      overflowItems: [
        {
          id: "ing:cuke",
          category: "ingredient",
          name: "Cuke Soda",
          shortLabel: "Cuke",
          quantity: 4,
          colorHex: "#f97316",
          ingredientId: "cuke",
        },
      ],
      pots: [
        {
          id: "motel-pot-1",
          location: "motel",
          x: -38.6,
          y: 0.12,
          z: -8.2,
          unlocked: true,
          stage: "mature",
          baseStrainId: null,
          growthProgress: 1,
          waterLevel: 0.5,
          soilUsesLeft: 1,
        },
      ],
      deals: [
        {
          id: "deal-1",
          customerId: "trent-sherman",
          strainId: "og-kush",
          strainName: "OG Kush",
          quantity: 2,
          offeredPrice: 80,
          counterPrice: 90,
          counterQuantity: 2,
          windowId: "afternoon",
          status: "accepted",
          meetupSpotId: "spot-motel-courtyard",
          meetupX: -23.5,
          meetupZ: -3.5,
          createdMinute: 720,
        },
      ],
    };

    expect(saveEmpireState(store, payload)).toBe(true);
    const loaded = loadEmpireState(store);
    expect(loaded?.overflowItems).toHaveLength(1);
    expect(loaded?.overflowItems?.[0]?.id).toBe("ing:cuke");
    expect(loaded?.pots[0]?.baseStrainId).toBe("og-kush");
    expect(loaded?.deals).toHaveLength(1);
    expect(loaded?.deals?.[0]?.status).toBe("accepted");
  });

  it("validates hex colors, caps array/quantity/currency sizes, and normalizes pot invariants (M4)", () => {
    const store = createMemoryStorage();
    const manyItems = Array.from({ length: 80 }, (_, idx) => ({
      id: `ing:cuke:${String(idx)}`,
      category: "ingredient",
      name: "Cuke",
      shortLabel: "Cuke",
      quantity: 5000,
      colorHex: idx === 0 ? "red; background:url(javascript:alert(1))" : "#123456",
    }));
    const manyStrains = Array.from({ length: 80 }, (_, idx) => ({
      id: `strain-${String(idx)}`,
      name: `Strain ${String(idx)}`,
      baseStrainId: "og-kush",
      effects: ["calming"],
      fairPrice: 999_999,
      askingPrice: 999_999,
      listed: true,
      colorHex: idx === 0 ? "rgb(255,0,0)" : "#4ade80",
      discoveredDay: 1,
    }));
    const manyDeals = Array.from({ length: 45 }, (_, idx) => ({
      id: `deal-${String(idx)}`,
      customerId: "trent-sherman",
      strainId: "strain-0",
      strainName: "Strain 0",
      quantity: 2,
      offeredPrice: 80,
      counterPrice: 90,
      counterQuantity: 2,
      windowId: "morning",
      status: "pending",
      meetupSpotId: "spot-motel-courtyard",
      meetupX: 0,
      meetupZ: 0,
      createdMinute: DAY_START_MINUTE,
    }));

    store.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        day: 5,
        timeMinutes: DAY_START_MINUTE,
        cash: 500_000_000,
        bank: 500_000_000,
        xp: 500_000_000,
        selectedSlot: 0,
        hotbar: [
          {
            id: "soil:lennys",
            category: "soil",
            name: "Soil",
            shortLabel: "Soil",
            quantity: 99999,
            colorHex: "not-a-hex",
          },
        ],
        overflowItems: manyItems,
        pots: [
          {
            id: "motel-pot-1",
            location: "motel",
            stage: "empty",
            baseStrainId: "og-kush",
            growthProgress: 0.9,
            waterLevel: 0.8,
            soilUsesLeft: 3,
          },
          {
            id: "motel-pot-2",
            location: "motel",
            stage: "soiled",
            growthProgress: 0.7,
            waterLevel: 0.2,
            soilUsesLeft: 0,
          },
          {
            id: "sweatshop-pot-1",
            location: "sweatshop",
            stage: "mature",
            baseStrainId: "og-kush",
            growthProgress: 0.1,
            waterLevel: 0.5,
            soilUsesLeft: 0,
          },
          {
            id: "sweatshop-pot-2",
            location: "sweatshop",
            stage: "seedling",
            baseStrainId: "og-kush",
            growthProgress: 0.2,
            waterLevel: 0.5,
            soilUsesLeft: 0,
          },
        ],
        deadDrops: [],
        strains: manyStrains,
        customers: [],
        deals: manyDeals,
      }),
    );

    const loaded = loadEmpireState(store);
    expect(loaded).not.toBeNull();
    expect(loaded?.cash).toBe(9_999_999);
    expect(loaded?.bank).toBe(9_999_999);
    expect(loaded?.xp).toBe(9_999_999);
    expect(loaded?.hotbar[0]?.quantity).toBe(999);
    expect(loaded?.hotbar[0]?.colorHex).toBe("#94a3b8");
    expect(loaded?.overflowItems).toHaveLength(64);
    expect(loaded?.overflowItems?.[0]?.colorHex).toBe("#94a3b8");
    expect(loaded?.overflowItems?.[0]?.quantity).toBe(999);
    expect(loaded?.strains).toHaveLength(64);
    expect(loaded?.strains[0]?.colorHex).toBe("#4ade80");
    expect(loaded?.deals).toHaveLength(32);

    // Pot invariants normalized cleanly
    expect(loaded?.pots[0]).toMatchObject({
      stage: "empty",
      baseStrainId: null,
      growthProgress: 0,
      waterLevel: 0,
      soilUsesLeft: 0,
    });
    expect(loaded?.pots[1]).toMatchObject({
      stage: "soiled",
      baseStrainId: null,
      growthProgress: 0,
      soilUsesLeft: 1,
    });
    expect(loaded?.pots[2]).toMatchObject({
      stage: "mature",
      growthProgress: 1,
      soilUsesLeft: 1,
    });
    expect(loaded?.pots[3]).toMatchObject({
      stage: "seedling",
      soilUsesLeft: 1,
    });
  });
});
