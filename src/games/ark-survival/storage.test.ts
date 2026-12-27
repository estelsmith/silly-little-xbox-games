import { describe, expect, it } from "vitest";
import type { StorageLike } from "../../shared/storage.ts";
import {
  HOTBAR_SLOT_COUNT,
  ISLAND_BOUNDARY_RADIUS,
  MAX_WATERSKIN_CHARGES,
  SAVE_STORAGE_KEY,
} from "./constants.ts";
import { clearSavedRun, hasSavedRun, loadSavedRun, saveRun, type ArkSaveData } from "./storage.ts";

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

function makeSampleSave(): ArkSaveData {
  return {
    version: 1,
    day: 3,
    timeMinutes: 740,
    player: {
      x: 12,
      y: 4.5,
      z: -24,
      yaw: 0.75,
      pitch: -0.15,
      hp: 88,
      stamina: 92,
      food: 75,
      water: 68,
      level: 4,
      xp: 35,
      engramPoints: 7,
      statPoints: 2,
      statLevels: { health: 2, stamina: 1, weight: 1, melee: 0 },
      hasHideArmor: true,
      hasParasaurSaddle: true,
      hasApexSaddle: false,
      selectedSlot: 6,
      hasPick: true,
      hasHatchet: true,
      hasTorch: true,
      hasClub: true,
      hasSlingshot: false,
      hasTranqBow: false,
      hasWaterskin: true,
      waterskinCharges: 2,
      spearCount: 3,
      tranqArrowCount: 4,
      bolaCount: 2,
    },
    resources: {
      thatch: 14,
      wood: 12,
      stone: 8,
      flint: 6,
      fiber: 20,
      mejoberry: 9,
      narcoberry: 5,
      rawMeat: 4,
      cookedMeat: 3,
      hide: 7,
      narcotic: 2,
      artifact: 1,
    },
    unlockedEngrams: [
      "stone-pick",
      "campfire",
      "waterskin",
      "bola",
      "storage-box",
      "parasaur-saddle",
      "wood-shelter",
    ],
    structures: [
      { id: "struct-1", kind: "campfire", x: 3, y: 1.85, z: -61, yaw: 0, lit: true },
      { id: "struct-2", kind: "thatch-hut", x: -6, y: 1.85, z: -60, yaw: 1.2, lit: false },
      { id: "struct-3", kind: "storage-box", x: 1, y: 1.85, z: -58, yaw: 0.5, lit: false },
      { id: "struct-4", kind: "wood-shelter", x: -10, y: 2.1, z: -55, yaw: -0.4, lit: false },
    ],
    tamedDinos: [
      {
        id: "dino-parasaur-1",
        species: "parasaur",
        name: "Parasaur",
        level: 10,
        colorVariant: 1,
        x: 5,
        z: -58,
        yaw: 0.3,
        hp: 150,
        stamina: 120,
        saddled: true,
        whistleOrder: "stay",
        stance: "passive",
      },
    ],
    lootedBeaconIds: ["beacon-pad-1"],
    whistleMode: "stay",
    sandboxContinued: false,
    bossDefeated: true,
    weather: "rain",
    stats: {
      dinosTamed: 1,
      dinosDefeated: 2,
      structuresBuilt: 2,
      beaconsLooted: 1,
      deaths: 0,
    },
  };
}

describe("ark-survival storage", () => {
  it("saves, loads, checks, and clears run data cleanly", () => {
    const store = createMemoryStorage();
    expect(hasSavedRun(store)).toBe(false);
    expect(loadSavedRun(store)).toBeNull();

    const sample = makeSampleSave();
    expect(saveRun(sample, store)).toBe(true);
    expect(hasSavedRun(store)).toBe(true);

    const loaded = loadSavedRun(store);
    expect(loaded).toEqual(sample);

    clearSavedRun(store);
    expect(hasSavedRun(store)).toBe(false);
    expect(loadSavedRun(store)).toBeNull();
  });

  it("rejects malformed JSON, wrong version, and invalid records while clamping out-of-range fields", () => {
    const store = createMemoryStorage();
    store.setItem(SAVE_STORAGE_KEY, "{not-valid-json");
    expect(loadSavedRun(store)).toBeNull();

    store.setItem(SAVE_STORAGE_KEY, JSON.stringify({ version: 2, player: {} }));
    expect(loadSavedRun(store)).toBeNull();

    store.setItem(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        day: -5,
        timeMinutes: 9999,
        player: {
          x: 999,
          y: Number.NaN,
          z: -999,
          yaw: 50,
          pitch: -50,
          hp: -10,
          level: 0,
          selectedSlot: 99,
        },
        resources: { wood: -4, flint: 999999 },
        unlockedEngrams: ["stone-pick", "bogus-engram", 42],
        structures: [
          null,
          { id: "", kind: "campfire" },
          { id: "bad", kind: "metal-fortress" },
          { id: "ok", kind: "campfire", x: 5, y: 2, z: -5, yaw: 0, lit: true },
        ],
        tamedDinos: [
          "bad",
          { id: "x", species: "dragon", name: "Smaug" },
          { id: "d1", species: "dodo", name: "Pip", whistleOrder: "follow" },
        ],
        lootedBeaconIds: ["beacon-pad-1", "", 123],
        whistleMode: "unknown",
        stats: { dinosTamed: -1 },
      }),
    );

    const loaded = loadSavedRun(store);
    expect(loaded).not.toBeNull();
    expect(loaded?.day).toBe(1);
    expect(loaded?.timeMinutes).toBeLessThan(1440);
    expect(Math.hypot(loaded?.player.x ?? 999, loaded?.player.z ?? 999)).toBeCloseTo(
      ISLAND_BOUNDARY_RADIUS,
      4,
    );
    expect(loaded?.player.x).toBeGreaterThan(0);
    expect(loaded?.player.z).toBeLessThan(0);
    expect(loaded?.player.hp).toBe(1);
    expect(loaded?.player.level).toBe(1);
    expect(loaded?.player.selectedSlot).toBe(HOTBAR_SLOT_COUNT - 1);
    expect(loaded?.resources.wood).toBe(0);
    expect(loaded?.resources.flint).toBe(9999);
    expect(loaded?.unlockedEngrams).toEqual(["stone-pick"]);
    expect(loaded?.structures.length).toBe(1);
    expect(loaded?.tamedDinos.length).toBe(1);
    expect(loaded?.lootedBeaconIds).toEqual(["beacon-pad-1"]);
    expect(loaded?.whistleMode).toBe("follow");

    // Persists & sanitizes optional deathBeacon record
    const withBeacon: ArkSaveData = {
      ...makeSampleSave(),
      deathBeacon: {
        x: 12,
        y: 3.5,
        z: -18,
        dropped: {
          thatch: 5,
          wood: 10,
          stone: 0,
          flint: 0,
          fiber: 0,
          mejoberry: 0,
          narcoberry: 0,
          rawMeat: 0,
          cookedMeat: 0,
          hide: 4,
          narcotic: 0,
          artifact: 0,
        },
      },
    };
    expect(saveRun(withBeacon, store)).toBe(true);
    const loadedWithBeacon = loadSavedRun(store);
    expect(loadedWithBeacon?.deathBeacon?.dropped.wood).toBe(10);
    expect(loadedWithBeacon?.deathBeacon?.dropped.hide).toBe(4);
  });

  it("deduplicates restored IDs and clamps corner coordinates inside ISLAND_BOUNDARY_RADIUS", () => {
    const store = createMemoryStorage();
    store.setItem(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        day: 2,
        timeMinutes: 600,
        player: { x: 110, y: 2, z: 110, yaw: 0, pitch: 0, hp: 90 },
        resources: {},
        unlockedEngrams: ["stone-pick", "stone-pick"],
        structures: [
          { id: "dup-fire", kind: "campfire", x: 110, y: 2, z: 110, yaw: 0, lit: true },
          { id: "dup-fire", kind: "thatch-hut", x: 5, y: 2, z: 5, yaw: 0, lit: false },
          { id: "unique-hut", kind: "thatch-hut", x: -110, y: 2, z: 110, yaw: 0, lit: false },
        ],
        tamedDinos: [
          { id: "dup-dino", species: "parasaur", name: "First", x: 110, z: 110 },
          { id: "dup-dino", species: "dodo", name: "Duplicate", x: 0, z: 0 },
          { id: "unique-dino", species: "trike", name: "Tank", x: -110, z: -110 },
        ],
        lootedBeaconIds: ["beacon-pad-1", "beacon-pad-1", "beacon-pad-2"],
        deathBeacon: { x: 110, y: 2, z: 110, dropped: { wood: 5 } },
        whistleMode: "follow",
        sandboxContinued: false,
        stats: {},
      }),
    );

    const loaded = loadSavedRun(store);
    expect(loaded).not.toBeNull();
    if (!loaded) return;

    // Duplicate IDs dropped (first wins)
    expect(loaded.structures.map((s) => s.id)).toEqual(["dup-fire", "unique-hut"]);
    expect(loaded.structures[0]?.kind).toBe("campfire");
    expect(loaded.tamedDinos.map((d) => d.id)).toEqual(["dup-dino", "unique-dino"]);
    expect(loaded.tamedDinos[0]?.name).toBe("First");
    expect(loaded.lootedBeaconIds).toEqual(["beacon-pad-1", "beacon-pad-2"]);

    // Corner (110, 110) coordinates clamped inside circular ISLAND_BOUNDARY_RADIUS
    expect(Math.hypot(loaded.player.x, loaded.player.z)).toBeLessThanOrEqual(
      ISLAND_BOUNDARY_RADIUS + 1e-4,
    );
    expect(
      Math.hypot(loaded.structures[0]?.x ?? 999, loaded.structures[0]?.z ?? 999),
    ).toBeLessThanOrEqual(ISLAND_BOUNDARY_RADIUS + 1e-4);
    expect(
      Math.hypot(loaded.tamedDinos[0]?.x ?? 999, loaded.tamedDinos[0]?.z ?? 999),
    ).toBeLessThanOrEqual(ISLAND_BOUNDARY_RADIUS + 1e-4);
    expect(
      Math.hypot(loaded.deathBeacon?.x ?? 999, loaded.deathBeacon?.z ?? 999),
    ).toBeLessThanOrEqual(ISLAND_BOUNDARY_RADIUS + 1e-4);
  });

  it("hydrates legacy v1 saves with safe defaults and clamps new fields cleanly", () => {
    const store = createMemoryStorage();
    // Legacy v1 JSON lacking all new parity fields
    store.setItem(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        day: 2,
        timeMinutes: 615,
        player: {
          x: 4,
          y: 1.9,
          z: -62,
          yaw: 0.2,
          pitch: 0,
          hp: 95,
          stamina: 90,
          food: 80,
          water: 70,
          level: 3,
          xp: 20,
          engramPoints: 4,
          hasHideArmor: false,
          hasParasaurSaddle: false,
          hasApexSaddle: false,
          selectedSlot: 1,
          hasPick: true,
          hasHatchet: false,
          hasTorch: true,
          hasClub: false,
          hasSlingshot: false,
          hasTranqBow: false,
          spearCount: 2,
          tranqArrowCount: 0,
        },
        resources: { wood: 5 },
        unlockedEngrams: ["stone-pick", "torch"],
        structures: [
          { id: "legacy-fire", kind: "campfire", x: 5, y: 1.85, z: -60, yaw: 0, lit: true },
        ],
        tamedDinos: [
          {
            id: "legacy-dodo",
            species: "dodo",
            name: "Dodo",
            level: 4,
            colorVariant: 0,
            x: 3,
            z: -59,
            yaw: 0,
            hp: 50,
            stamina: 50,
            saddled: false,
            whistleOrder: "follow",
          },
        ],
        lootedBeaconIds: [],
        whistleMode: "follow",
        sandboxContinued: false,
        stats: { dinosTamed: 1, dinosDefeated: 0, structuresBuilt: 1, beaconsLooted: 0, deaths: 0 },
      }),
    );

    const legacy = loadSavedRun(store);
    expect(legacy).not.toBeNull();
    expect(legacy?.player.statPoints).toBe(0);
    expect(legacy?.player.statLevels).toEqual({ health: 0, stamina: 0, weight: 0, melee: 0 });
    expect(legacy?.player.hasWaterskin).toBe(false);
    expect(legacy?.player.waterskinCharges).toBe(0);
    expect(legacy?.player.bolaCount).toBe(0);
    expect(legacy?.tamedDinos[0]?.stance).toBe("neutral");
    expect(legacy?.bossDefeated).toBe(false);
    expect(legacy?.weather).toBe("clear");

    // Edge clamping for new fields, structures, stances, weather, and stat-boosted vitals
    store.setItem(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        day: 4,
        timeMinutes: 800,
        player: {
          x: 0,
          y: 2,
          z: -60,
          yaw: 0,
          pitch: 0,
          hp: 340,
          stamina: 260,
          food: 100,
          water: 100,
          level: 12,
          statPoints: 999,
          statLevels: { health: -3, stamina: 88, weight: "invalid", melee: 4 },
          hasWaterskin: false,
          waterskinCharges: 3,
          bolaCount: 500,
          selectedSlot: 6,
        },
        structures: [
          { id: "box-1", kind: "storage-box", x: 1, y: 2, z: -59, yaw: 0, lit: true },
          { id: "cabin-1", kind: "wood-shelter", x: -4, y: 2, z: -58, yaw: 1.5, lit: true },
        ],
        tamedDinos: [
          { id: "t1", species: "raptor", name: "Claw", stance: "aggressive" },
          { id: "t2", species: "dodo", name: "Peck", stance: "bogus-stance" },
        ],
        deathBeacon: { x: 2, y: 2, z: -50, dropped: { wood: 0 } },
        bossDefeated: true,
        weather: "fog",
      }),
    );

    const clamped = loadSavedRun(store);
    expect(clamped?.player.hp).toBe(340);
    expect(clamped?.player.stamina).toBe(260);
    expect(clamped?.player.statPoints).toBe(50);
    expect(clamped?.player.statLevels).toEqual({ health: 0, stamina: 50, weight: 0, melee: 4 });
    expect(clamped?.player.hasWaterskin).toBe(false);
    expect(clamped?.player.waterskinCharges).toBe(0);
    expect(clamped?.player.bolaCount).toBe(99);
    expect(clamped?.player.selectedSlot).toBe(6);
    expect(clamped?.structures).toEqual([
      { id: "box-1", kind: "storage-box", x: 1, y: 2, z: -59, yaw: 0, lit: false },
      { id: "cabin-1", kind: "wood-shelter", x: -4, y: 2, z: -58, yaw: 1.5, lit: false },
    ]);
    expect(clamped?.tamedDinos[0]?.stance).toBe("aggressive");
    expect(clamped?.tamedDinos[1]?.stance).toBe("neutral");
    expect(clamped?.deathBeacon).toBeUndefined();
    expect(clamped?.bossDefeated).toBe(true);
    expect(clamped?.weather).toBe("fog");

    // Waterskin charges clamp to MAX_WATERSKIN_CHARGES when owned, and invalid weather defaults to clear
    store.setItem(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        player: { hasWaterskin: true, waterskinCharges: 99 },
        weather: "blizzard",
      }),
    );
    const waterskinClamped = loadSavedRun(store);
    expect(waterskinClamped?.player.hasWaterskin).toBe(true);
    expect(waterskinClamped?.player.waterskinCharges).toBe(MAX_WATERSKIN_CHARGES);
    expect(waterskinClamped?.weather).toBe("clear");
  });

  it("handles null and throwing storage implementations safely", () => {
    expect(loadSavedRun(null)).toBeNull();
    expect(hasSavedRun(null)).toBe(false);
    expect(saveRun(makeSampleSave(), null)).toBe(false);
    expect(() => {
      clearSavedRun(null);
    }).not.toThrow();

    const throwingStore: StorageLike = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("readonly");
      },
    };
    expect(saveRun(makeSampleSave(), throwingStore)).toBe(false);
    expect(loadSavedRun(throwingStore)).toBeNull();
    expect(() => {
      clearSavedRun(throwingStore);
    }).not.toThrow();
  });
});
