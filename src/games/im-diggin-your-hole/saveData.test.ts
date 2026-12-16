import { describe, expect, it } from "vitest";
import { createEmptyActionMap, type InputSnapshot } from "../../shared/input.ts";
import {
  BEDROCK_DEPTH,
  MAX_FLIGHT_HEIGHT,
  MAX_PLACED_LAMPS,
  PLAYER_RADIUS,
  YARD_MAX_X,
  YARD_MAX_Z,
  YARD_MIN_X,
  YARD_MIN_Z,
} from "./config.ts";
import {
  clearDigSaveData,
  decodeRleBytes,
  encodeRleBytes,
  isValidRleStream,
  parseDigSaveData,
  readDigSaveData,
  SAVE_STORAGE_KEY,
  summarizeSaveData,
  writeDigSaveData,
  type SaveStorage,
} from "./saveData.ts";
import { DigSimulation } from "./simulation.ts";

function createMemoryStorage(): SaveStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

describe("SaveData RLE & Persistence", () => {
  it("encodes and decodes RLE voxel density bytes losslessly and compactly", () => {
    const sample = new Uint8Array(4000);
    sample.fill(255, 0, 3200);
    sample.fill(0, 3200, 3900);
    for (let i = 3900; i < 4000; i += 1) {
      sample[i] = (i * 17) % 256;
    }

    const encoded = encodeRleBytes(sample);
    // High compression ratio on uniform solid/air spans
    expect(encoded.length).toBeLessThan(800);

    const decoded = decodeRleBytes(encoded, sample.length);
    expect(decoded).not.toBeNull();
    expect(decoded).toEqual(sample);

    // Rejects wrong length or corrupt base64
    expect(decodeRleBytes(encoded, sample.length + 10)).toBeNull();
    expect(decodeRleBytes("!!!not-base64!!!", 10)).toBeNull();
  });

  it("saves and restores full carved terrain, player pose, economy, backpack, lamps & stats", () => {
    const storage = createMemoryStorage();
    const sim = new DigSimulation(8112026, storage, false);

    // Mutate world & player state richly
    sim.carveDebugShaft(0, 0, 11, 2.1);
    sim.playerX = 0.25;
    sim.playerY = -6.4;
    sim.playerZ = -0.3;
    sim.yaw = 0.85;
    sim.pitch = -0.42;
    sim.cash = 345;
    sim.shovelTierIdx = 2;
    sim.batteryTierIdx = 1;
    sim.backpackTierIdx = 1;
    sim.jetpackTierIdx = 2;
    sim.battery = 122.5;
    sim.lamps = 4;
    sim.dynamite = 3;
    sim.headlampOwned = true;
    sim.headlampEnabled = true;
    sim.placedLamps.push({
      id: "lamp-test-1",
      pos: { x: 1.1, y: -5.2, z: 0.4 },
      normal: { x: -1, y: 0, z: 0 },
    });
    const sampleLoot = sim.lootItems[0];
    if (sampleLoot) {
      sampleLoot.revealed = true;
      sampleLoot.collected = true;
      sim.backpack.push(sampleLoot.def);
    }
    sim.stats.maxDepth = 11.2;
    sim.stats.totalCashEarned = 510;
    sim.stats.treasuresCollected = 5;

    expect(sim.saveGame()).toBe(true);
    const savedRaw = readDigSaveData(storage);
    expect(savedRaw).not.toBeNull();
    if (savedRaw) {
      const summary = summarizeSaveData(savedRaw);
      expect(summary.cash).toBe(345);
      expect(summary.depth).toBeCloseTo(6.4, 1);
      expect(summary.shovelName).toBe("Pneumatic Drill");
    }

    // Boot a brand-new simulation pointing at the same storage -> starts in Main Menu with Load available!
    const restored = new DigSimulation(999999, storage, true);
    expect(restored.mode).toBe("menu");
    expect(restored.hasSavedGame()).toBe(true);
    expect(restored.getMainMenuOptions()[0]?.id).toBe("load");

    // Load the saved game
    expect(restored.loadSavedGame()).toBe(true);
    expect(restored.mode).toBe("playing");
    expect(restored.cash).toBe(345);
    expect(restored.shovelTierIdx).toBe(2);
    expect(restored.batteryTierIdx).toBe(1);
    expect(restored.backpackTierIdx).toBe(1);
    expect(restored.jetpackTierIdx).toBe(2);
    expect(restored.battery).toBeCloseTo(122.5, 1);
    expect(restored.lamps).toBe(4);
    expect(restored.dynamite).toBe(3);
    expect(restored.headlampOwned).toBe(true);
    expect(restored.headlampEnabled).toBe(true);
    expect(restored.playerY).toBeCloseTo(-6.4, 2);
    expect(restored.placedLamps.length).toBe(1);
    expect(restored.backpack.length).toBe(1);
    expect(restored.stats.maxDepth).toBeCloseTo(11.2, 1);

    // Carved 3D shaft must remain open air after loading!
    expect(restored.world.sampleDensity(0, -6.0, 0)).toBeLessThan(0);
    // Uncarved outer yard remains solid earth
    expect(restored.world.sampleDensity(8, -2.0, 8)).toBeGreaterThan(0);

    // Clear save removes Load option from Main Menu
    restored.clearSavedGame();
    expect(restored.hasSavedGame()).toBe(false);
    expect(restored.getMainMenuOptions()[0]?.id).toBe("new");
  });

  it("handles missing, corrupt, and throwing storage gracefully", () => {
    expect(parseDigSaveData("{invalid json")).toBeNull();
    expect(parseDigSaveData(JSON.stringify({ version: 99 }))).toBeNull();
    expect(parseDigSaveData(JSON.stringify({ version: 1, savedAtIso: "x" }))).toBeNull();

    const throwingStorage: SaveStorage = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    expect(readDigSaveData(null)).toBeNull();
    expect(readDigSaveData(throwingStorage)).toBeNull();
    expect(writeDigSaveData({} as never, null)).toBe(false);
    expect(writeDigSaveData({} as never, throwingStorage)).toBe(false);
    expect(() => {
      clearDigSaveData(null);
      clearDigSaveData(throwingStorage);
    }).not.toThrow();

    const badStorage = createMemoryStorage();
    badStorage.setItem(SAVE_STORAGE_KEY, "corrupt");
    expect(readDigSaveData(badStorage)).toBeNull();
  });

  it("strictly validates save array elements, stats fields, and placed lamp bounds", () => {
    const sim = new DigSimulation(8112026, null, false);
    const base = sim.exportSaveData();
    expect(parseDigSaveData(JSON.stringify(base))).not.toBeNull();

    // Malformed backpackIds element
    expect(parseDigSaveData(JSON.stringify({ ...base, backpackIds: [123] }))).toBeNull();

    // Malformed lootState element
    expect(
      parseDigSaveData(JSON.stringify({ ...base, lootState: [{ uid: "x", revealed: "yes" }] })),
    ).toBeNull();

    // Malformed pipeState element
    expect(
      parseDigSaveData(JSON.stringify({ ...base, pipeState: [{ id: 1, revealed: true }] })),
    ).toBeNull();

    // Malformed placedLamps element (non-finite coordinate)
    expect(
      parseDigSaveData(
        JSON.stringify({
          ...base,
          placedLamps: [{ id: "l1", pos: { x: null, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 } }],
        }),
      ),
    ).toBeNull();

    // Excessive placedLamps beyond MAX_PLACED_LAMPS are capped cleanly
    const tooManyLamps = Array.from({ length: MAX_PLACED_LAMPS + 5 }, (_, i) => ({
      id: `l-${String(i)}`,
      pos: { x: 0, y: -1, z: 0 },
      normal: { x: 0, y: 1, z: 0 },
    }));
    const clamped = parseDigSaveData(JSON.stringify({ ...base, placedLamps: tooManyLamps }));
    expect(clamped?.placedLamps.length).toBe(MAX_PLACED_LAMPS);

    // Malformed stats field
    expect(
      parseDigSaveData(JSON.stringify({ ...base, stats: { ...base.stats, maxDepth: "deep" } })),
    ).toBeNull();

    // Corrupted or wrong-length densityRleBase64 is rejected up front by parseDigSaveData
    expect(
      parseDigSaveData(JSON.stringify({ ...base, densityRleBase64: "!!!invalid!!!" })),
    ).toBeNull();
    expect(
      parseDigSaveData(
        JSON.stringify({ ...base, densityRleBase64: encodeRleBytes(new Uint8Array(16)) }),
      ),
    ).toBeNull();
  });

  it("clamps summarizeSaveData bounds and clears saveSummary when loadSavedGame fails", () => {
    const storage = createMemoryStorage();
    const sim = new DigSimulation(8112026, storage, false);
    const base = sim.exportSaveData();

    const summary = summarizeSaveData({
      ...base,
      player: { ...base.player, y: Number.NaN },
      economy: { ...base.economy, cash: -999, shovelTierIdx: Number.NaN },
      stats: { ...base.stats, maxDepth: -12, treasuresCollected: Number.POSITIVE_INFINITY },
    });
    expect(summary.depth).toBe(0);
    expect(summary.maxDepth).toBe(0);
    expect(summary.cash).toBe(0);
    expect(summary.treasuresCollected).toBe(0);
    expect(summary.shovelName).toBe("Rusty Shovel");

    // Populate a valid save, then corrupt storage before calling loadSavedGame -> clears saveSummary
    expect(sim.saveGame()).toBe(true);
    expect(sim.hasSavedGame()).toBe(true);
    storage.setItem(
      SAVE_STORAGE_KEY,
      JSON.stringify({ ...base, densityRleBase64: encodeRleBytes(new Uint8Array(8)) }),
    );
    expect(sim.loadSavedGame()).toBe(false);
    expect(sim.hasSavedGame()).toBe(false);
    expect(sim.saveSummary).toBeNull();
  });

  it("prevents duplicate placed lamp IDs after save/load and clamps out-of-range restored data", () => {
    const sim = new DigSimulation(8112026, null, false);
    const base = sim.exportSaveData();

    // Craft a save with high-numbered lamp IDs, out-of-bounds pose, negative stats, and overstuffed backpack
    const crafted = {
      ...base,
      player: {
        x: YARD_MIN_X - 50,
        y: MAX_FLIGHT_HEIGHT + 99,
        z: YARD_MAX_Z + 50,
        yaw: 0,
        pitch: -1.2,
      },
      economy: {
        ...base.economy,
        lamps: 3,
        backpackTierIdx: 0, // capacity = 6
      },
      backpackIds: Array.from({ length: 12 }, () => "bottlecap"),
      placedLamps: [
        { id: "lamp-2", pos: { x: 0, y: -1, z: 0 }, normal: { x: 0, y: 1, z: 0 } },
        { id: "lamp-15", pos: { x: 1, y: -1, z: 0 }, normal: { x: 0, y: 1, z: 0 } },
      ],
      stats: {
        maxDepth: -5,
        totalCashEarned: -100,
        totalDirtDug: -12,
        treasuresCollected: -3,
        pipesNicked: -2,
        elapsedSec: -10,
      },
    };

    const revBeforeApply = sim.worldRevision;
    expect(sim.applySaveData(crafted)).toBe(true);
    expect(sim.worldRevision).toBeGreaterThan(revBeforeApply);

    // Clamped pose, stats, and backpack capacity
    expect(sim.playerX).toBeGreaterThanOrEqual(YARD_MIN_X + PLAYER_RADIUS);
    expect(sim.playerX).toBeLessThanOrEqual(YARD_MAX_X - PLAYER_RADIUS);
    expect(sim.playerY).toBeLessThanOrEqual(MAX_FLIGHT_HEIGHT);
    expect(sim.playerY).toBeGreaterThanOrEqual(-BEDROCK_DEPTH + 0.15);
    expect(sim.playerZ).toBeGreaterThanOrEqual(YARD_MIN_Z + PLAYER_RADIUS);
    expect(sim.playerZ).toBeLessThanOrEqual(YARD_MAX_Z - PLAYER_RADIUS);
    expect(sim.backpack.length).toBe(sim.getBackpackTier().capacity);
    expect(sim.stats.maxDepth).toBe(0);
    expect(sim.stats.totalCashEarned).toBe(0);
    expect(sim.stats.totalDirtDug).toBe(0);
    expect(sim.stats.treasuresCollected).toBe(0);
    expect(sim.stats.pipesNicked).toBe(0);
    expect(sim.stats.elapsedSec).toBe(0);

    // Placing a new lamp after load must receive an ID strictly greater than restored lamp-15
    sim.playerX = 0;
    sim.playerY = 0;
    sim.playerZ = 0;
    sim.pitch = -1.2;
    const idleInput: InputSnapshot = {
      held: createEmptyActionMap(),
      justPressed: createEmptyActionMap(),
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected: false,
    };
    sim.update(1 / 60, idleInput);
    sim.update(1 / 60, idleInput);
    sim.update(1 / 60, {
      ...idleInput,
      justPressed: { ...createEmptyActionMap(), bumperLeft: true },
    });

    expect(sim.placedLamps.length).toBe(3);
    const ids = new Set(sim.placedLamps.map((l) => l.id));
    expect(ids.size).toBe(3);
    expect(sim.placedLamps[2]?.id).toBe("lamp-16");
  });

  it("validates RLE streams without decoding when lengths mismatch or odd byte tails exist", () => {
    const sample = new Uint8Array([10, 10, 10, 200, 200]);
    const encoded = encodeRleBytes(sample);
    expect(isValidRleStream(encoded, sample.length)).toBe(true);
    expect(isValidRleStream(encoded, sample.length + 1)).toBe(false);
    expect(isValidRleStream(encoded, sample.length - 1)).toBe(false);

    // Zero run length (0x00) and trailing odd byte must fail
    const badZeroRun = btoa(String.fromCharCode(0, 10));
    expect(isValidRleStream(badZeroRun, 0)).toBe(false);
    const badOddLen = btoa(String.fromCharCode(2, 10, 1));
    expect(isValidRleStream(badOddLen, 2)).toBe(false);
  });
});
