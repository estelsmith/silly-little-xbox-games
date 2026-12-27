import { describe, expect, it } from "vitest";
import {
  ALL_ENGRAM_IDS,
  ALL_PLAYER_STATS,
  ALL_RESOURCE_IDS,
  CRAFT_RECIPES,
  ENGRAM_SPECS,
  HOTBAR_SLOT_COUNT,
  ISLAND_BOUNDARY_RADIUS,
  MAX_WATERSKIN_CHARGES,
  OBELISK_PLATEAU_Y,
  OBELISK_POS,
  PLAYER_SPAWN,
  RESOURCE_WEIGHTS,
  REX_CLEARING_POS,
  formatClockTime,
  getDayPhase,
  getXpToNextLevel,
} from "./constants.ts";
import {
  DISTANT_OBELISKS,
  ISLAND_MAP_BOUNDS,
  SUPPLY_BEACON_PADS,
  computeIslandBoundaryPush,
  generateInitialDinos,
  generateInitialResourceNodes,
  isWaterAt,
  sampleBiome,
  sampleCoastRadius,
  sampleRiverCenterZ,
  sampleTerrainHeight,
  sampleTerrainSlope,
} from "./worldData.ts";

describe("ark-survival constants & worldData", () => {
  it("classifies 24h day-night phases and formats clock times cleanly", () => {
    expect(getDayPhase(340)).toBe("dawn");
    expect(getDayPhase(510)).toBe("day");
    expect(getDayPhase(1100)).toBe("dusk");
    expect(getDayPhase(1350)).toBe("night");
    expect(getDayPhase(90)).toBe("night");
    expect(getDayPhase(-60)).toBe("night");

    expect(formatClockTime(0)).toBe("12:00 AM");
    expect(formatClockTime(510)).toBe("8:30 AM");
    expect(formatClockTime(720)).toBe("12:00 PM");
    expect(formatClockTime(1350)).toBe("10:30 PM");
    expect(getXpToNextLevel(1)).toBe(60);
    expect(getXpToNextLevel(4)).toBe(195);
  });

  it("exposes valid 7-slot hotbar, 16 engrams, 19 recipes, player stats, and resource weights", () => {
    expect(HOTBAR_SLOT_COUNT).toBe(7);
    expect(MAX_WATERSKIN_CHARGES).toBe(3);
    expect(ALL_PLAYER_STATS).toEqual(["health", "stamina", "weight", "melee"]);

    expect(ALL_ENGRAM_IDS.length).toBe(16);
    expect(ENGRAM_SPECS.length).toBe(16);
    expect(ENGRAM_SPECS.map((spec) => spec.id)).toEqual(ALL_ENGRAM_IDS);

    const torchSpec = ENGRAM_SPECS.find((spec) => spec.id === "torch");
    expect(torchSpec?.label).toBe("Torch");
    expect(ENGRAM_SPECS.find((spec) => spec.id === "waterskin")).toMatchObject({
      minLevel: 1,
      epCost: 1,
    });
    expect(ENGRAM_SPECS.find((spec) => spec.id === "bola")).toMatchObject({
      minLevel: 2,
      epCost: 2,
    });
    expect(ENGRAM_SPECS.find((spec) => spec.id === "storage-box")).toMatchObject({
      minLevel: 2,
      epCost: 2,
    });
    expect(ENGRAM_SPECS.find((spec) => spec.id === "wood-shelter")).toMatchObject({
      minLevel: 3,
      epCost: 3,
    });

    expect(CRAFT_RECIPES.length).toBe(19);
    const recipeIds = new Set(CRAFT_RECIPES.map((recipe) => recipe.id));
    expect(recipeIds.size).toBe(19);
    for (const engramId of ALL_ENGRAM_IDS) {
      expect(recipeIds.has(engramId)).toBe(true);
    }
    expect(recipeIds.has("narcotic")).toBe(true);
    expect(recipeIds.has("tranq-arrows")).toBe(true);
    expect(recipeIds.has("cook-meat")).toBe(true);
    expect(CRAFT_RECIPES.find((recipe) => recipe.id === "bola")?.label).toContain("×2");

    for (const resourceId of ALL_RESOURCE_IDS) {
      const weight = RESOURCE_WEIGHTS[resourceId];
      expect(Number.isFinite(weight)).toBe(true);
      expect(weight).toBeGreaterThan(0);
    }
    expect(RESOURCE_WEIGHTS.stone).toBeGreaterThan(RESOURCE_WEIGHTS.wood);
    expect(RESOURCE_WEIGHTS.wood).toBeGreaterThan(RESOURCE_WEIGHTS.thatch);
  });

  it("exports organic coastline sampling, distant horizon obelisks, and island map bounds", () => {
    const radii: number[] = [];
    for (let i = 0; i < 16; i += 1) {
      const angle = (i / 16) * Math.PI * 2;
      const radius = sampleCoastRadius(Math.cos(angle) * 50, Math.sin(angle) * 50);
      expect(radius).toBeGreaterThanOrEqual(84);
      expect(radius).toBeLessThanOrEqual(100);
      radii.push(radius);
    }
    // Organic coastline is non-circular
    expect(Math.max(...radii) - Math.min(...radii)).toBeGreaterThan(4);

    expect(DISTANT_OBELISKS).toEqual([
      { id: "red", x: -148, y: 8, z: -112, colorHex: "#FF4A42" },
      { id: "blue", x: -136, y: 12, z: 126, colorHex: "#4FE8FF" },
    ]);
    expect(ISLAND_MAP_BOUNDS).toEqual({ min: -110, max: 110 });
  });

  it("produces continuous, climbable terrain with flat spawn cove, shallow river, and Obelisk plateau", () => {
    const spawnY = sampleTerrainHeight(PLAYER_SPAWN.x, PLAYER_SPAWN.z);
    expect(spawnY).toBeGreaterThan(1.0);
    expect(spawnY).toBeLessThan(3.0);
    expect(sampleTerrainSlope(PLAYER_SPAWN.x, PLAYER_SPAWN.z)).toBeLessThan(0.35);

    const obeliskY = sampleTerrainHeight(OBELISK_POS.x, OBELISK_POS.z);
    expect(obeliskY).toBeCloseTo(OBELISK_PLATEAU_Y, 1);
    expect(sampleTerrainSlope(OBELISK_POS.x, OBELISK_POS.z)).toBeLessThan(0.15);

    const rexY = sampleTerrainHeight(REX_CLEARING_POS.x, REX_CLEARING_POS.z);
    expect(rexY).toBeGreaterThan(7.5);
    expect(rexY).toBeLessThan(11.0);

    // River centerline is shallow wadeable water
    const riverZ = sampleRiverCenterZ(0);
    const riverY = sampleTerrainHeight(0, riverZ);
    expect(riverY).toBeLessThan(-0.05);
    expect(riverY).toBeGreaterThan(-1.0);
    expect(isWaterAt(0, riverZ)).toBe(true);
    expect(isWaterAt(PLAYER_SPAWN.x, PLAYER_SPAWN.z)).toBe(false);

    // Deep ocean outside coastline
    expect(sampleTerrainHeight(108, 108)).toBeLessThan(-1.5);
    expect(isWaterAt(108, 0)).toBe(true);

    // Continuity check along south-to-north spine
    let prevY = sampleTerrainHeight(0, -70);
    for (let z = -68; z <= 68; z += 2) {
      const y = sampleTerrainHeight(0, z);
      expect(Math.abs(y - prevY)).toBeLessThan(2.2);
      prevY = y;
    }
  });

  it("classifies all 4 biomes accurately", () => {
    expect(sampleBiome(0, -66)).toBe("south-beach");
    expect(sampleBiome(10, -10)).toBe("emerald-jungle");
    expect(sampleBiome(0, 30)).toBe("highland-ridge");
    expect(sampleBiome(0, 68)).toBe("obelisk-plateau");
    // Outside plateau X band stays highland-ridge
    expect(sampleBiome(40, 60)).toBe("highland-ridge");
  });

  it("clamps coordinates to the island boundary radius", () => {
    const inside = computeIslandBoundaryPush(12, -30);
    expect(inside.hitBoundary).toBe(false);
    expect(inside.x).toBe(12);
    expect(inside.z).toBe(-30);

    const origin = computeIslandBoundaryPush(0, 0);
    expect(origin.hitBoundary).toBe(false);

    const outside = computeIslandBoundaryPush(120, 90);
    expect(outside.hitBoundary).toBe(true);
    expect(Math.hypot(outside.x, outside.z)).toBeCloseTo(ISLAND_BOUNDARY_RADIUS, 4);

    // Non-finite coordinates and overflowing distances safely reset to origin with hitBoundary = true
    for (const [bx, bz] of [
      [Number.NaN, 0],
      [0, Number.NaN],
      [Number.POSITIVE_INFINITY, 10],
      [-5, Number.NEGATIVE_INFINITY],
      [1.5e308, 1.5e308],
    ] as const) {
      const safe = computeIslandBoundaryPush(bx, bz);
      expect(safe.hitBoundary).toBe(true);
      expect(Number.isFinite(safe.x)).toBe(true);
      expect(Number.isFinite(safe.z)).toBe(true);
      expect(safe.x).toBe(0);
      expect(safe.z).toBe(0);
    }
  });

  it("generates deterministic resource nodes with reserved clearings intact", () => {
    const first = generateInitialResourceNodes();
    const second = generateInitialResourceNodes();
    expect(first).toEqual(second);
    expect(first.length).toBeGreaterThanOrEqual(90);

    const counts = { "palm-tree": 0, boulder: 0, "berry-bush": 0, "beach-stone": 0 };
    for (const node of first) {
      counts[node.kind] += 1;
      expect(node.maxHp).toBeGreaterThan(0);
      // No node overlaps the Obelisk pedestal or Rex clearing
      expect(Math.hypot(node.x - OBELISK_POS.x, node.z - OBELISK_POS.z)).toBeGreaterThanOrEqual(16);
      expect(
        Math.hypot(node.x - REX_CLEARING_POS.x, node.z - REX_CLEARING_POS.z),
      ).toBeGreaterThanOrEqual(12);
      for (const pad of SUPPLY_BEACON_PADS) {
        expect(Math.hypot(node.x - pad.x, node.z - pad.z)).toBeGreaterThanOrEqual(7);
      }
      // No tree directly blocks spawn
      if (node.kind === "palm-tree") {
        expect(Math.hypot(node.x - PLAYER_SPAWN.x, node.z - PLAYER_SPAWN.z)).toBeGreaterThanOrEqual(
          10,
        );
      }
    }

    expect(counts["palm-tree"]).toBeGreaterThanOrEqual(40);
    expect(counts.boulder).toBeGreaterThanOrEqual(20);
    expect(counts["berry-bush"]).toBeGreaterThanOrEqual(24);
    expect(counts["beach-stone"]).toBeGreaterThanOrEqual(14);
  });

  it("generates all 6 dinosaur species across the island ecosystem", () => {
    const dinos = generateInitialDinos();
    expect(dinos.length).toBe(16);
    const speciesSet = new Set(dinos.map((d) => d.species));
    expect(speciesSet.size).toBe(6);
    const rex = dinos.find((d) => d.species === "trex");
    expect(rex).toBeDefined();
    expect(rex?.x).toBe(REX_CLEARING_POS.x);
    expect(rex?.z).toBe(REX_CLEARING_POS.z);
  });
});
