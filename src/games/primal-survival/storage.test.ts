import { describe, expect, it } from "vitest";
import type { StorageLike } from "../../shared/storage.ts";
import {
  DEATH_BEACON_DURATION_SECONDS,
  DINO_SPECIES_SPECS,
  HOTBAR_SLOT_COUNT,
  ISLAND_BOUNDARY_RADIUS,
  MAX_STRUCTURES,
  MAX_TAMED_DINOS,
  MAX_WATERSKIN_CHARGES,
  NODE_RESPAWN_SECONDS,
  SAVE_STORAGE_KEY,
} from "./constants.ts";
import { PrimalSimulation } from "./simulation.ts";
import {
  clearSavedRun,
  hasSavedRun,
  loadSavedRun,
  saveRun,
  type PrimalSaveData,
} from "./storage.ts";
import {
  PLAYER_BERRY_SPOIL_SECONDS,
  PLAYER_COOKED_MEAT_SPOIL_SECONDS,
  PLAYER_RAW_MEAT_SPOIL_SECONDS,
} from "./survivalSystems.ts";
import { generateInitialResourceNodes } from "./worldData.ts";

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

function makeSampleSave(): PrimalSaveData {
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
      oxygen: 85,
      torpor: 12,
      cameraView: "third-person",
      xpBoostTimer: 120,
      level: 5,
      xp: 35,
      blueprintPoints: 7,
      statPoints: 2,
      statLevels: { health: 2, stamina: 1, oxygen: 2, weight: 1, melee: 0 },
      hasHideArmor: true,
      hasFlakArmor: true,
      hasParasaurSaddle: true,
      hasApexSaddle: true,
      selectedSlot: 6,
      hasPick: true,
      hasMetalPick: true,
      hasHatchet: true,
      hasMetalHatchet: true,
      hasPike: true,
      hasTorch: true,
      hasClub: true,
      hasSlingshot: false,
      hasTranqBow: true,
      hasCrossbow: true,
      hasWaterskin: true,
      waterskinCharges: 2,
      spearCount: 3,
      tranqArrowCount: 12,
      bolaCount: 2,
      toolDurability: {
        "metal-pick": 84,
        "metal-hatchet": 91,
        pike: 76,
        crossbow: 88,
      },
    },
    resources: {
      thatch: 14,
      wood: 12,
      stone: 8,
      flint: 6,
      fiber: 20,
      sweetberry: 9,
      drowsyberry: 5,
      rawMeat: 4,
      cookedMeat: 3,
      spoiledMeat: 2,
      hide: 7,
      sedative: 4,
      charcoal: 5,
      flintpowder: 6,
      gunpowder: 3,
      metalOre: 10,
      metalIngot: 4,
      silicaPearl: 7,
      artifact: 1,
    },
    unlockedBlueprints: [
      "stone-pick",
      "campfire",
      "waterskin",
      "bola",
      "foundation",
      "wall",
      "doorframe",
      "roof",
      "storage-box",
      "mortar-pestle",
      "parasaur-saddle",
      "wood-shelter",
      "refining-forge",
      "smithy",
      "metal-pick",
      "crossbow",
      "flak-armor",
    ],
    discoveredJournalIds: ["note-clara-beach", "note-finch-sedative"],
    structures: [
      {
        id: "struct-1",
        kind: "campfire",
        tier: "thatch",
        x: 3,
        y: 1.85,
        z: -61,
        yaw: 0,
        lit: true,
        doorOpen: false,
        fuelSeconds: 64,
        inventory: { wood: 4, rawMeat: 3, charcoal: 2 },
      },
      {
        id: "struct-2",
        kind: "doorframe",
        tier: "wood",
        x: -6,
        y: 1.85,
        z: -60,
        yaw: 1.2,
        lit: false,
        doorOpen: true,
        fuelSeconds: 0,
        inventory: {},
      },
      {
        id: "struct-3",
        kind: "refining-forge",
        tier: "stone",
        x: 1,
        y: 1.85,
        z: -58,
        yaw: 0.5,
        lit: true,
        doorOpen: false,
        fuelSeconds: 120,
        inventory: { metalOre: 8, metalIngot: 2 },
      },
      {
        id: "struct-4",
        kind: "smithy",
        tier: "stone",
        x: -10,
        y: 2.1,
        z: -55,
        yaw: -0.4,
        lit: false,
        doorOpen: false,
        fuelSeconds: 0,
        inventory: { metalIngot: 6 },
      },
    ],
    tamedDinos: [
      {
        id: "dino-stego-1",
        species: "stego",
        name: "Plates",
        level: 24,
        colorVariant: 1,
        x: 5,
        z: -58,
        yaw: 0.3,
        hp: 450,
        stamina: 140,
        saddled: true,
        whistleOrder: "stay",
        stance: "passive",
        xp: 120,
        statPoints: 2,
        statLevels: { health: 3, stamina: 1, weight: 2, melee: 1 },
        saddleArmor: 25,
        plateMode: "sharpened",
        inventory: { wood: 15, sweetberry: 12 },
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
      structuresBuilt: 4,
      beaconsLooted: 1,
      deaths: 0,
    },
  };
}

describe("primal-survival storage", () => {
  it("saves, loads, checks, and clears expanded v1 run data cleanly", () => {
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
          oxygen: 9999,
          torpor: -20,
          cameraView: "invalid-cam",
          xpBoostTimer: 9999,
          level: 0,
          selectedSlot: 99,
          toolDurability: { "metal-pick": 150, "stone-pick": -10, bogus: 50 },
        },
        resources: { wood: -4, flint: 999999, metalOre: 42 },
        unlockedBlueprints: ["stone-pick", "bogus-blueprint", 42],
        discoveredJournalIds: ["note-clara-beach", "note-clara-beach", "fake-note", 7],
        structures: [
          null,
          { id: "", kind: "campfire" },
          { id: "bad", kind: "metal-fortress" },
          {
            id: "ok",
            kind: "campfire",
            x: 5,
            y: 2,
            z: -5,
            yaw: 0,
            lit: true,
            doorOpen: true,
            fuelSeconds: 99999,
            inventory: { wood: -5, rawMeat: 3, bogus: 9 },
          },
        ],
        tamedDinos: [
          "bad",
          { id: "x", species: "dragon", name: "Smaug" },
          {
            id: "d1",
            species: "pteranodon",
            name: "Sky",
            whistleOrder: "follow",
            plateMode: "invalid-mode",
            saddleArmor: 500,
            statLevels: { health: 99, stamina: -2, weight: 3, melee: "bad" },
          },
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
    expect(loaded?.player.oxygen).toBe(1200);
    expect(loaded?.player.torpor).toBe(0);
    expect(loaded?.player.cameraView).toBe("first-person");
    expect(loaded?.player.xpBoostTimer).toBe(1800);
    expect(loaded?.player.level).toBe(1);
    expect(loaded?.player.selectedSlot).toBe(HOTBAR_SLOT_COUNT - 1);
    expect(loaded?.player.toolDurability).toEqual({ "metal-pick": 100, "stone-pick": 0 });
    expect(loaded?.resources.wood).toBe(0);
    expect(loaded?.resources.flint).toBe(9999);
    expect(loaded?.resources.metalOre).toBe(42);
    expect(loaded?.unlockedBlueprints).toEqual(["stone-pick"]);
    expect(loaded?.discoveredJournalIds).toEqual(["note-clara-beach"]);
    expect(loaded?.structures.length).toBe(1);
    expect(loaded?.structures[0]?.doorOpen).toBe(false);
    expect(loaded?.structures[0]?.fuelSeconds).toBe(3600);
    expect(loaded?.structures[0]?.inventory).toEqual({ rawMeat: 3 });
    expect(loaded?.tamedDinos.length).toBe(1);
    expect(loaded?.tamedDinos[0]?.plateMode).toBe("hardened");
    expect(loaded?.tamedDinos[0]?.saddleArmor).toBe(100);
    expect(loaded?.tamedDinos[0]?.statLevels).toEqual({
      health: 50,
      stamina: 0,
      weight: 3,
      melee: 0,
    });
    expect(loaded?.lootedBeaconIds).toEqual(["beacon-pad-1"]);
    expect(loaded?.whistleMode).toBe("follow");

    // Persists & sanitizes optional deathBeacon record including remainingSeconds
    const withBeacon: PrimalSaveData = {
      ...makeSampleSave(),
      deathBeacon: {
        x: 12,
        y: 3.5,
        z: -18,
        remainingSeconds: 420,
        dropped: {
          thatch: 5,
          wood: 10,
          stone: 0,
          flint: 0,
          fiber: 0,
          sweetberry: 0,
          drowsyberry: 0,
          rawMeat: 0,
          cookedMeat: 0,
          spoiledMeat: 0,
          hide: 4,
          sedative: 0,
          charcoal: 0,
          flintpowder: 0,
          gunpowder: 0,
          metalOre: 3,
          metalIngot: 0,
          silicaPearl: 2,
          artifact: 0,
        },
      },
    };
    expect(saveRun(withBeacon, store)).toBe(true);
    const loadedWithBeacon = loadSavedRun(store);
    expect(loadedWithBeacon?.deathBeacon?.dropped.wood).toBe(10);
    expect(loadedWithBeacon?.deathBeacon?.dropped.hide).toBe(4);
    expect(loadedWithBeacon?.deathBeacon?.dropped.metalOre).toBe(3);
    expect(loadedWithBeacon?.deathBeacon?.dropped.silicaPearl).toBe(2);
    expect(loadedWithBeacon?.deathBeacon?.remainingSeconds).toBe(420);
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
        unlockedBlueprints: ["stone-pick", "stone-pick"],
        structures: [
          { id: "dup-fire", kind: "campfire", x: 110, y: 2, z: 110, yaw: 0, lit: true },
          { id: "dup-fire", kind: "thatch-hut", x: 5, y: 2, z: 5, yaw: 0, lit: false },
          { id: "unique-hut", kind: "thatch-hut", x: -110, y: 2, z: 110, yaw: 0, lit: false },
        ],
        tamedDinos: [
          { id: "dup-dino", species: "parasaur", name: "First", x: 110, z: 110 },
          { id: "dup-dino", species: "dodo", name: "Duplicate", x: 0, z: 0 },
          { id: "unique-dino", species: "megalodon", name: "Jaws", x: -110, z: -110 },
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

    expect(loaded.structures.map((s) => s.id)).toEqual(["dup-fire", "unique-hut"]);
    expect(loaded.structures[0]?.kind).toBe("campfire");
    expect(loaded.tamedDinos.map((d) => d.id)).toEqual(["dup-dino", "unique-dino"]);
    expect(loaded.tamedDinos[0]?.name).toBe("First");
    expect(loaded.tamedDinos[1]?.species).toBe("megalodon");
    expect(loaded.lootedBeaconIds).toEqual(["beacon-pad-1", "beacon-pad-2"]);
    expect(loaded.deathBeacon?.remainingSeconds).toBe(DEATH_BEACON_DURATION_SECONDS);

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
    // Legacy v1 JSON lacking all 95%-parity expansion fields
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
          blueprintPoints: 4,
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
        unlockedBlueprints: ["stone-pick", "torch"],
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
    expect(legacy?.player.oxygen).toBe(100);
    expect(legacy?.player.torpor).toBe(0);
    expect(legacy?.player.cameraView).toBe("first-person");
    expect(legacy?.player.xpBoostTimer).toBe(0);
    expect(legacy?.player.statPoints).toBe(0);
    expect(legacy?.player.statLevels).toEqual({
      health: 0,
      stamina: 0,
      oxygen: 0,
      weight: 0,
      melee: 0,
    });
    expect(legacy?.player.hasMetalPick).toBe(false);
    expect(legacy?.player.hasMetalHatchet).toBe(false);
    expect(legacy?.player.hasPike).toBe(false);
    expect(legacy?.player.hasCrossbow).toBe(false);
    expect(legacy?.player.hasFlakArmor).toBe(false);
    expect(legacy?.player.hasWaterskin).toBe(false);
    expect(legacy?.player.waterskinCharges).toBe(0);
    expect(legacy?.player.bolaCount).toBe(0);
    expect(legacy?.player.toolDurability).toEqual({});
    expect(legacy?.resources.spoiledMeat).toBe(0);
    expect(legacy?.resources.metalOre).toBe(0);
    expect(legacy?.resources.metalIngot).toBe(0);
    expect(legacy?.resources.silicaPearl).toBe(0);
    expect(legacy?.discoveredJournalIds).toEqual([]);
    expect(legacy?.structures[0]).toMatchObject({
      id: "legacy-fire",
      kind: "campfire",
      tier: "thatch",
      lit: true,
      doorOpen: false,
      fuelSeconds: 0,
      inventory: {},
    });
    expect(legacy?.tamedDinos[0]).toMatchObject({
      stance: "neutral",
      xp: 0,
      statPoints: 0,
      statLevels: { health: 0, stamina: 0, weight: 0, melee: 0 },
      saddleArmor: 0,
      plateMode: "hardened",
      inventory: {},
    });
    expect(legacy?.bossDefeated).toBe(false);
    expect(legacy?.weather).toBe("clear");

    // Edge clamping for new structures, stations, modular tiers, stances, weather, and stat-boosted vitals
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
          statLevels: { health: -3, stamina: 88, oxygen: 5, weight: "invalid", melee: 4 },
          hasWaterskin: false,
          waterskinCharges: 3,
          bolaCount: 500,
          selectedSlot: 6,
        },
        structures: [
          { id: "box-1", kind: "storage-box", x: 1, y: 2, z: -59, yaw: 0, lit: true },
          { id: "cabin-1", kind: "wood-shelter", x: -4, y: 2, z: -58, yaw: 1.5, lit: true },
          {
            id: "forge-1",
            kind: "refining-forge",
            x: 3,
            y: 2,
            z: -56,
            yaw: 0,
            lit: true,
            fuelSeconds: 45,
          },
          {
            id: "door-1",
            kind: "doorframe",
            tier: "stone",
            x: 6,
            y: 2,
            z: -56,
            yaw: 0,
            lit: true,
            doorOpen: true,
          },
        ],
        tamedDinos: [
          { id: "t1", species: "carno", name: "Fang", stance: "aggressive", saddled: true },
          { id: "t2", species: "anky", name: "Smash", stance: "bogus-stance", plateMode: "heavy" },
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
    expect(clamped?.player.statLevels).toEqual({
      health: 0,
      stamina: 50,
      oxygen: 5,
      weight: 0,
      melee: 4,
    });
    expect(clamped?.player.hasWaterskin).toBe(false);
    expect(clamped?.player.waterskinCharges).toBe(0);
    expect(clamped?.player.bolaCount).toBe(99);
    expect(clamped?.player.selectedSlot).toBe(6);
    expect(clamped?.structures).toEqual([
      {
        id: "box-1",
        kind: "storage-box",
        tier: "thatch",
        x: 1,
        y: 2,
        z: -59,
        yaw: 0,
        lit: false,
        doorOpen: false,
        fuelSeconds: 0,
        inventory: {},
      },
      {
        id: "cabin-1",
        kind: "wood-shelter",
        tier: "wood",
        x: -4,
        y: 2,
        z: -58,
        yaw: 1.5,
        lit: false,
        doorOpen: false,
        fuelSeconds: 0,
        inventory: {},
      },
      {
        id: "forge-1",
        kind: "refining-forge",
        tier: "stone",
        x: 3,
        y: 2,
        z: -56,
        yaw: 0,
        lit: true,
        doorOpen: false,
        fuelSeconds: 45,
        inventory: {},
      },
      {
        id: "door-1",
        kind: "doorframe",
        tier: "stone",
        x: 6,
        y: 2,
        z: -56,
        yaw: 0,
        lit: false,
        doorOpen: true,
        fuelSeconds: 0,
        inventory: {},
      },
    ]);
    expect(clamped?.tamedDinos[0]?.stance).toBe("aggressive");
    expect(clamped?.tamedDinos[0]?.saddleArmor).toBe(25);
    expect(clamped?.tamedDinos[1]?.stance).toBe("neutral");
    expect(clamped?.tamedDinos[1]?.plateMode).toBe("heavy");
    expect(clamped?.deathBeacon).toBeUndefined();
    expect(clamped?.bossDefeated).toBe(true);
    expect(clamped?.weather).toBe("fog");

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

  it("persists and sanitizes pendingCharcoalFromFuel and cookedMeatSpoilTimer with v1 compatibility", () => {
    const store = createMemoryStorage();
    const withRound3: PrimalSaveData = {
      ...makeSampleSave(),
      player: {
        ...makeSampleSave().player,
        cookedMeatSpoilTimer: 215.5,
      },
      structures: [
        {
          id: "fire-charcoal",
          kind: "campfire",
          tier: "thatch",
          x: 2,
          y: 2,
          z: -60,
          yaw: 0,
          lit: true,
          doorOpen: false,
          fuelSeconds: 22,
          pendingCharcoalFromFuel: true,
          inventory: { wood: 2 },
        },
        {
          id: "box-no-charcoal",
          kind: "storage-box",
          tier: "thatch",
          x: 6,
          y: 2,
          z: -60,
          yaw: 0,
          lit: false,
          doorOpen: false,
          fuelSeconds: 0,
          pendingCharcoalFromFuel: true,
          inventory: {},
        },
      ],
    };

    expect(saveRun(withRound3, store)).toBe(true);
    const loaded = loadSavedRun(store);
    expect(loaded?.player.cookedMeatSpoilTimer).toBe(215.5);
    expect(loaded?.structures[0]?.pendingCharcoalFromFuel).toBe(true);
    expect(loaded?.structures[1]?.pendingCharcoalFromFuel).toBeUndefined();

    // Clamps out-of-range cookedMeatSpoilTimer values cleanly
    store.setItem(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        player: { cookedMeatSpoilTimer: 9999 },
        structures: [
          {
            id: "f",
            kind: "refining-forge",
            x: 0,
            y: 2,
            z: -60,
            yaw: 0,
            lit: true,
            pendingCharcoalFromFuel: true,
          },
        ],
      }),
    );
    const clampedHigh = loadSavedRun(store);
    expect(clampedHigh?.player.cookedMeatSpoilTimer).toBe(PLAYER_COOKED_MEAT_SPOIL_SECONDS);
    expect(clampedHigh?.structures[0]?.pendingCharcoalFromFuel).toBe(true);

    store.setItem(
      SAVE_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        player: { cookedMeatSpoilTimer: -40 },
      }),
    );
    expect(loadSavedRun(store)?.player.cookedMeatSpoilTimer).toBe(0);
  });

  it("persists unclaimed dinos across reload and separates legacy stacked tames on loadFromStorage", () => {
    const store = createMemoryStorage();
    const sim = new PrimalSimulation(store);
    sim.startNewRun();
    sim.grantStarterKit();

    const keptId = sim.spawnOrFocusDino("parasaur", { x: -4, z: -60, tamed: true, saddled: true });
    const releasedId = sim.spawnOrFocusDino("raptor", { x: 4, z: -60, tamed: true, saddled: true });
    expect(sim.transferContainerItem(releasedId, "stone", 4)).toBe(true);
    const stoneBeforeUnclaim = sim.getSnapshot().resources.stone;

    expect(sim.unclaimDino(releasedId)).toBe(true);

    // Reload from persisted storage: released raptor must NOT resurrect as tamed, kept parasaur & returned stone persist
    const reloaded = new PrimalSimulation(store);
    expect(reloaded.continueSavedRun()).toBe(true);
    const rSnap = reloaded.getSnapshot();
    expect(rSnap.resources.stone).toBe(stoneBeforeUnclaim + 4);
    expect(rSnap.dinos.find((d) => d.id === keptId)?.tamed).toBe(true);
    expect(rSnap.dinos.find((d) => d.id === releasedId)?.tamed).toBe(false);

    // Legacy save with 4 overlapping tamed dinos at identical (x, z) separates cleanly on load
    const stackedStore = createMemoryStorage();
    const stackedSave: PrimalSaveData = {
      ...makeSampleSave(),
      tamedDinos: [
        {
          id: "stack-1",
          species: "parasaur",
          name: "P1",
          level: 10,
          colorVariant: 0,
          x: 0,
          z: -62,
          yaw: 0,
          hp: 200,
          stamina: 100,
          saddled: true,
          whistleOrder: "stay",
        },
        {
          id: "stack-2",
          species: "raptor",
          name: "R1",
          level: 10,
          colorVariant: 0,
          x: 0,
          z: -62,
          yaw: 0,
          hp: 200,
          stamina: 100,
          saddled: true,
          whistleOrder: "stay",
        },
        {
          id: "stack-3",
          species: "trike",
          name: "T1",
          level: 10,
          colorVariant: 0,
          x: 0,
          z: -62,
          yaw: 0,
          hp: 300,
          stamina: 100,
          saddled: true,
          whistleOrder: "stay",
        },
        {
          id: "stack-4",
          species: "dodo",
          name: "D1",
          level: 10,
          colorVariant: 0,
          x: 0,
          z: -62,
          yaw: 0,
          hp: 60,
          stamina: 60,
          saddled: false,
          whistleOrder: "stay",
        },
      ],
    };
    expect(saveRun(stackedSave, stackedStore)).toBe(true);

    const loadedSim = new PrimalSimulation(stackedStore);
    expect(loadedSim.continueSavedRun()).toBe(true);
    const loadedDinos = ["stack-1", "stack-2", "stack-3", "stack-4"]
      .map((id) => loadedSim.getSnapshot().dinos.find((d) => d.id === id))
      .filter((d): d is NonNullable<typeof d> => d !== undefined);
    expect(loadedDinos).toHaveLength(4);
    for (let i = 0; i < loadedDinos.length; i += 1) {
      const a = loadedDinos[i];
      if (!a) continue;
      for (let j = i + 1; j < loadedDinos.length; j += 1) {
        const b = loadedDinos[j];
        if (!b) continue;
        const minDist =
          (DINO_SPECIES_SPECS[a.species].radius + DINO_SPECIES_SPECS[b.species].radius) * 0.9;
        expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeGreaterThanOrEqual(minDist);
      }
    }
  });
});

/** Writes a hand-edited copy of the sample save, bypassing `saveRun`'s types. */
function storeRawSave(store: StorageLike, overrides: Readonly<Record<string, unknown>>): void {
  store.setItem(SAVE_STORAGE_KEY, JSON.stringify({ ...makeSampleSave(), ...overrides }));
}

describe("primal-survival storage limits, recovery, and new fields", () => {
  it("keeps every piece of a base at the structure limit and every tame at the tame limit", () => {
    const store = createMemoryStorage();
    const kinds = ["foundation", "wall", "doorframe", "roof"] as const;
    const structures = Array.from({ length: MAX_STRUCTURES }, (_, i) => ({
      id: `struct-${String(i + 1)}`,
      kind: kinds[i % kinds.length] ?? "wall",
      tier: "stone" as const,
      x: (i % 16) * 3.2 - 24,
      y: 2,
      z: Math.floor(i / 16) * 3.2 - 24,
      yaw: 0,
      lit: false,
      doorOpen: i % 8 === 2,
      fuelSeconds: 0,
      inventory: {},
    }));
    const tame = makeSampleSave().tamedDinos[0];
    if (!tame) {
      throw new Error("Sample save needs a tame");
    }
    const tamedDinos = Array.from({ length: MAX_TAMED_DINOS }, (_, i) => ({
      ...tame,
      id: `tame-${String(i + 1)}`,
    }));
    expect(MAX_STRUCTURES).toBe(240);
    expect(saveRun({ ...makeSampleSave(), structures, tamedDinos }, store)).toBe(true);

    const loaded = loadSavedRun(store);
    expect(loaded?.structures).toEqual(structures);
    expect(loaded?.tamedDinos).toEqual(tamedDinos);
  });

  it("loads an old-format save without inventing any new field", () => {
    const store = createMemoryStorage();
    const legacy = makeSampleSave();
    expect(saveRun(legacy, store)).toBe(true);
    const loaded = loadSavedRun(store);
    expect(loaded).toEqual(legacy);
    for (const key of ["artifactCaveRespawn", "rexArtifactGranted", "depletedNodes"]) {
      expect(loaded).not.toHaveProperty(key);
    }
    for (const key of ["rawMeatSpoilTimer", "cookedMeatSpoilTimer", "berrySpoilTimer"]) {
      expect(loaded?.player).not.toHaveProperty(key);
    }
    expect(loaded?.tamedDinos[0]).not.toHaveProperty("wildLevel");
  });

  it("recovers corrupted counts to safe integers and loses nothing else", () => {
    const store = createMemoryStorage();
    const sample = makeSampleSave();
    const [box, ...otherStructures] = sample.structures;
    storeRawSave(store, {
      // JSON.stringify writes NaN as null, which is what the spoilage bug left behind
      resources: {
        ...sample.resources,
        sweetberry: Number.NaN,
        rawMeat: null,
        cookedMeat: -3,
        drowsyberry: 2.9,
        fiber: "20",
      },
      structures: [
        { ...box, inventory: { wood: 4, rawMeat: null, cookedMeat: -1, charcoal: 2.5 } },
        ...otherStructures,
      ],
      deathBeacon: {
        x: 1,
        y: 2,
        z: -50,
        remainingSeconds: 60,
        dropped: { artifact: 2, sweetberry: null, hide: -7, wood: 1.5 },
      },
    });

    const loaded = loadSavedRun(store);
    expect(loaded?.resources).toEqual({
      ...sample.resources,
      sweetberry: 0,
      rawMeat: 0,
      cookedMeat: 0,
      drowsyberry: 2,
      fiber: 0,
    });
    expect(loaded?.structures).toEqual([
      { ...box, inventory: { wood: 4, charcoal: 2 } },
      ...otherStructures,
    ]);
    expect(loaded?.deathBeacon?.dropped).toMatchObject({
      artifact: 2,
      sweetberry: 0,
      hide: 0,
      wood: 1,
    });
    expect(loaded?.player).toEqual(sample.player);
    expect(loaded?.tamedDinos).toEqual(sample.tamedDinos);
    expect(loaded?.unlockedBlueprints).toEqual(sample.unlockedBlueprints);
  });

  it("round-trips the new fields unchanged", () => {
    const store = createMemoryStorage();
    const sample = makeSampleSave();
    const save: PrimalSaveData = {
      ...sample,
      player: {
        ...sample.player,
        rawMeatSpoilTimer: 41.5,
        cookedMeatSpoilTimer: 300,
        berrySpoilTimer: 120.2,
      },
      tamedDinos: sample.tamedDinos.map((dino) => ({ ...dino, wildLevel: 16 })),
      artifactCaveRespawn: 187.5,
      rexArtifactGranted: true,
      depletedNodes: generateInitialResourceNodes().map((node, i) => ({
        id: node.id,
        respawnRemaining: 1 + (i % 70),
      })),
    };
    expect(saveRun(save, store)).toBe(true);
    expect(loadSavedRun(store)).toEqual(save);

    const ready: PrimalSaveData = {
      ...sample,
      artifactCaveRespawn: 0,
      rexArtifactGranted: false,
      depletedNodes: [],
    };
    expect(saveRun(ready, store)).toBe(true);
    expect(loadSavedRun(store)).toEqual(ready);
  });

  it("clamps or drops malformed new fields", () => {
    const store = createMemoryStorage();
    const sample = makeSampleSave();
    const tame = sample.tamedDinos[0];
    storeRawSave(store, {
      player: { ...sample.player, rawMeatSpoilTimer: 9999, berrySpoilTimer: -5 },
      tamedDinos: [
        { ...tame, id: "over", level: 24, wildLevel: 90 },
        { ...tame, id: "under", wildLevel: -4 },
        { ...tame, id: "fraction", wildLevel: 12.7 },
        { ...tame, id: "text", wildLevel: "12" },
        { ...tame, id: "high", level: 170, wildLevel: 36 },
        { ...tame, id: "corrupt", level: 1e12 },
      ],
      artifactCaveRespawn: 1e9,
      rexArtifactGranted: "yes",
      depletedNodes: [
        { id: "palm-tree-3", respawnRemaining: 9999 },
        { id: "palm-tree-3", respawnRemaining: 5 },
        { id: "boulder-9", respawnRemaining: 12.5 },
        { id: "boulder-10", respawnRemaining: 0 },
        { id: "boulder-11", respawnRemaining: null },
        { id: "unicorn-1", respawnRemaining: 10 },
        { id: 7, respawnRemaining: 10 },
        null,
        "boulder-12",
      ],
    });
    const loaded = loadSavedRun(store);
    expect(loaded?.player.rawMeatSpoilTimer).toBe(PLAYER_RAW_MEAT_SPOIL_SECONDS);
    expect(loaded?.player.berrySpoilTimer).toBe(0);
    expect(loaded?.tamedDinos.map((d) => [d.id, d.level, d.wildLevel])).toEqual([
      ["over", 24, 24],
      ["under", 24, 1],
      ["fraction", 24, 12],
      ["text", 24, undefined],
      ["high", 170, 36],
      ["corrupt", 180, undefined],
    ]);
    expect(loaded?.artifactCaveRespawn).toBe(600);
    expect(loaded).not.toHaveProperty("rexArtifactGranted");
    expect(loaded?.depletedNodes).toEqual([
      { id: "palm-tree-3", respawnRemaining: NODE_RESPAWN_SECONDS },
      { id: "boulder-9", respawnRemaining: 12.5 },
    ]);

    storeRawSave(store, {
      player: { ...sample.player, berrySpoilTimer: 1e6 },
      artifactCaveRespawn: null,
      depletedNodes: Array.from({ length: 5000 }, (_, i) => ({
        id: `boulder-${String(i)}`,
        respawnRemaining: 10,
      })),
    });
    const capped = loadSavedRun(store);
    expect(capped?.player.berrySpoilTimer).toBe(PLAYER_BERRY_SPOIL_SECONDS);
    expect(capped).not.toHaveProperty("artifactCaveRespawn");
    expect(capped?.depletedNodes).toHaveLength(400);

    storeRawSave(store, { depletedNodes: { id: "boulder-1" } });
    expect(loadSavedRun(store)).not.toHaveProperty("depletedNodes");
  });
});
