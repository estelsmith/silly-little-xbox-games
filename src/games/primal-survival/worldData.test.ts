import { describe, expect, it } from "vitest";
import {
  ALL_BLUEPRINT_IDS,
  ALL_DINO_SPECIES,
  ALL_DINO_STATS,
  ALL_PLAYER_STATS,
  ALL_RESOURCE_IDS,
  BLUEPRINT_SPECS,
  CRAFT_RECIPES,
  DEATH_BEACON_DURATION_SECONDS,
  DINO_COLOR_PALETTES,
  DINO_SPECIES_SPECS,
  HOTBAR_SLOT_COUNT,
  ISLAND_BOUNDARY_RADIUS,
  MAX_WATERSKIN_CHARGES,
  OBELISK_PLATEAU_Y,
  OBELISK_POS,
  PLAYER_SPAWN,
  RESOURCE_META,
  RESOURCE_WEIGHTS,
  REX_CLEARING_POS,
  SNAP_GRID_SIZE,
  formatClockTime,
  getDayPhase,
  getXpToNextLevel,
} from "./constants.ts";
import {
  ARTIFACT_CAVE_SPEC,
  DISTANT_OBELISKS,
  FIELD_JOURNALS,
  ISLAND_MAP_BOUNDS,
  SUPPLY_BEACON_PADS,
  computeIslandBoundaryPush,
  generateInitialDinos,
  generateInitialResourceNodes,
  getResourceColliderRadius,
  isBlockingTitleSightline,
  isWaterAt,
  sampleBiome,
  sampleCoastRadius,
  sampleRiverCenterZ,
  sampleTerrainHeight,
  sampleTerrainSlope,
} from "./worldData.ts";

describe("primal-survival constants & worldData", () => {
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

  it("exposes valid 7-slot hotbar, 28 blueprints, 35 recipes, 19 resources, 11 species, and stats", () => {
    expect(HOTBAR_SLOT_COUNT).toBe(7);
    expect(MAX_WATERSKIN_CHARGES).toBe(3);
    expect(SNAP_GRID_SIZE).toBe(3.2);
    expect(DEATH_BEACON_DURATION_SECONDS).toBe(600);
    expect(ALL_PLAYER_STATS).toEqual(["health", "stamina", "oxygen", "weight", "melee"]);
    expect(ALL_DINO_STATS).toEqual(["health", "stamina", "weight", "melee"]);

    expect(ALL_BLUEPRINT_IDS.length).toBe(28);
    expect(BLUEPRINT_SPECS.length).toBe(28);
    expect(BLUEPRINT_SPECS.map((spec) => spec.id)).toEqual(ALL_BLUEPRINT_IDS);

    expect(BLUEPRINT_SPECS.find((spec) => spec.id === "torch")?.label).toBe("Torch");
    expect(BLUEPRINT_SPECS.find((spec) => spec.id === "foundation")).toMatchObject({
      minLevel: 2,
      bpCost: 2,
    });
    expect(BLUEPRINT_SPECS.find((spec) => spec.id === "mortar-pestle")).toMatchObject({
      minLevel: 2,
      bpCost: 2,
    });
    expect(BLUEPRINT_SPECS.find((spec) => spec.id === "refining-forge")).toMatchObject({
      minLevel: 3,
      bpCost: 3,
    });
    expect(BLUEPRINT_SPECS.find((spec) => spec.id === "smithy")).toMatchObject({
      minLevel: 4,
      bpCost: 3,
    });
    expect(BLUEPRINT_SPECS.find((spec) => spec.id === "crossbow")).toMatchObject({
      minLevel: 5,
      bpCost: 4,
    });

    expect(CRAFT_RECIPES.length).toBe(35);
    const recipeIds = new Set(CRAFT_RECIPES.map((recipe) => recipe.id));
    expect(recipeIds.size).toBe(35);
    for (const blueprintId of ALL_BLUEPRINT_IDS) {
      expect(recipeIds.has(blueprintId)).toBe(true);
    }
    for (const extraId of [
      "sedative",
      "flintpowder",
      "gunpowder",
      "tranq-arrows",
      "cook-meat",
      "smelt-ingot",
      "dino-saddle",
    ] as const) {
      expect(recipeIds.has(extraId)).toBe(true);
    }
    expect(CRAFT_RECIPES.find((recipe) => recipe.id === "sedative")).toMatchObject({
      requiresStation: "mortar-pestle",
      costs: { drowsyberry: 3, spoiledMeat: 1 },
    });
    expect(CRAFT_RECIPES.find((recipe) => recipe.id === "flintpowder")).toMatchObject({
      requiresStation: "mortar-pestle",
      costs: { flint: 2, stone: 1 },
    });
    expect(CRAFT_RECIPES.find((recipe) => recipe.id === "gunpowder")).toMatchObject({
      requiresStation: "mortar-pestle",
      costs: { charcoal: 1, flintpowder: 1 },
    });
    expect(CRAFT_RECIPES.find((recipe) => recipe.id === "smelt-ingot")).toMatchObject({
      requiresStation: "refining-forge",
      costs: { metalOre: 2 },
    });
    expect(CRAFT_RECIPES.find((recipe) => recipe.id === "metal-pick")?.requiresStation).toBe(
      "smithy",
    );
    expect(CRAFT_RECIPES.find((recipe) => recipe.id === "cook-meat")?.requiresCampfire).toBe(true);

    expect(ALL_RESOURCE_IDS.length).toBe(19);
    for (const resourceId of ALL_RESOURCE_IDS) {
      const weight = RESOURCE_WEIGHTS[resourceId];
      expect(Number.isFinite(weight)).toBe(true);
      expect(weight).toBeGreaterThan(0);
      expect(RESOURCE_META[resourceId].label.length).toBeGreaterThan(0);
      expect(RESOURCE_META[resourceId].color).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(RESOURCE_WEIGHTS.metalOre).toBeGreaterThan(RESOURCE_WEIGHTS.stone);
    expect(RESOURCE_WEIGHTS.stone).toBeGreaterThan(RESOURCE_WEIGHTS.wood);
    expect(RESOURCE_WEIGHTS.wood).toBeGreaterThan(RESOURCE_WEIGHTS.thatch);

    expect(ALL_DINO_SPECIES.length).toBe(11);
    for (const species of ALL_DINO_SPECIES) {
      const spec = DINO_SPECIES_SPECS[species];
      expect(spec.id).toBe(species);
      expect(spec.baseHp).toBeGreaterThan(0);
      expect(DINO_COLOR_PALETTES[species].length).toBe(4);
    }
    expect(DINO_SPECIES_SPECS.dodo.passiveTameable).toBe(true);
    expect(DINO_SPECIES_SPECS.pteranodon.flying).toBe(true);
    expect(DINO_SPECIES_SPECS.megalodon.aquatic).toBe(true);
    expect(DINO_SPECIES_SPECS.anky.metalWeightMult).toBe(0.25);
  });

  it("exports organic coastline sampling, distant horizon obelisks, field journals, and artifact cave", () => {
    const radii: number[] = [];
    for (let i = 0; i < 16; i += 1) {
      const angle = (i / 16) * Math.PI * 2;
      const radius = sampleCoastRadius(Math.cos(angle) * 50, Math.sin(angle) * 50);
      expect(radius).toBeGreaterThanOrEqual(84);
      expect(radius).toBeLessThanOrEqual(100);
      radii.push(radius);
    }
    expect(Math.max(...radii) - Math.min(...radii)).toBeGreaterThan(4);

    expect(DISTANT_OBELISKS).toEqual([
      { id: "red", x: -148, y: 8, z: -112, colorHex: "#FF4A42" },
      { id: "blue", x: -136, y: 12, z: 126, colorHex: "#4FE8FF" },
    ]);
    expect(ISLAND_MAP_BOUNDS).toEqual({ min: -110, max: 110 });

    expect(FIELD_JOURNALS.length).toBe(5);
    const journalIds = new Set<string>();
    for (const journal of FIELD_JOURNALS) {
      expect(journalIds.has(journal.id)).toBe(false);
      journalIds.add(journal.id);
      expect(journal.title.length).toBeGreaterThan(0);
      expect(journal.author.length).toBeGreaterThan(0);
      expect(journal.excerpt.length).toBeGreaterThan(20);
      expect(sampleTerrainHeight(journal.x, journal.z)).toBeGreaterThan(0.5);
      expect(isWaterAt(journal.x, journal.z)).toBe(false);
    }

    expect(ARTIFACT_CAVE_SPEC).toEqual({
      entranceX: -44,
      entranceZ: 42,
      pedestalX: -52,
      pedestalZ: 50,
      interiorRadius: 9.5,
      artifactRespawnSeconds: 90,
    });
    expect(sampleBiome(ARTIFACT_CAVE_SPEC.entranceX, ARTIFACT_CAVE_SPEC.entranceZ)).toBe(
      "highland-ridge",
    );
    expect(
      sampleTerrainHeight(ARTIFACT_CAVE_SPEC.entranceX, ARTIFACT_CAVE_SPEC.entranceZ),
    ).toBeGreaterThan(5);
    expect(
      sampleTerrainHeight(ARTIFACT_CAVE_SPEC.pedestalX, ARTIFACT_CAVE_SPEC.pedestalZ),
    ).toBeGreaterThan(5);
  });

  it("produces continuous, climbable terrain with flat spawn cove, shallow river, deep ocean shelf, and Obelisk plateau", () => {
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

    // Deep ocean outside coastline reaches -5.5m shelf
    expect(sampleTerrainHeight(108, 108)).toBeCloseTo(-5.5, 1);
    expect(isWaterAt(108, 0)).toBe(true);
    // Diveable deep water exists inside ISLAND_BOUNDARY_RADIUS
    expect(sampleTerrainHeight(0, -94)).toBeLessThan(-2.5);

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

  it("generates deterministic resource nodes including Highland metal nodes and seabed silica pearls", () => {
    const first = generateInitialResourceNodes();
    const second = generateInitialResourceNodes();
    expect(first).toEqual(second);
    expect(first.length).toBeGreaterThanOrEqual(110);

    const counts = {
      "palm-tree": 0,
      boulder: 0,
      "berry-bush": 0,
      "beach-stone": 0,
      "metal-node": 0,
      "silica-pearl": 0,
    };
    for (const node of first) {
      counts[node.kind] += 1;
      expect(node.maxHp).toBeGreaterThan(0);
      expect(Math.hypot(node.x - OBELISK_POS.x, node.z - OBELISK_POS.z)).toBeGreaterThanOrEqual(16);
      expect(
        Math.hypot(node.x - REX_CLEARING_POS.x, node.z - REX_CLEARING_POS.z),
      ).toBeGreaterThanOrEqual(12);
      for (const pad of SUPPLY_BEACON_PADS) {
        expect(Math.hypot(node.x - pad.x, node.z - pad.z)).toBeGreaterThanOrEqual(7);
      }
      if (node.kind === "palm-tree") {
        expect(Math.hypot(node.x - PLAYER_SPAWN.x, node.z - PLAYER_SPAWN.z)).toBeGreaterThanOrEqual(
          10,
        );
      }
      if (node.kind === "metal-node") {
        expect(node.y).toBeGreaterThanOrEqual(5.0);
      }
      if (node.kind === "silica-pearl") {
        expect(node.y).toBeLessThanOrEqual(-0.9);
        expect(Math.hypot(node.x, node.z)).toBeLessThanOrEqual(ISLAND_BOUNDARY_RADIUS);
      }
    }

    expect(counts["palm-tree"]).toBeGreaterThanOrEqual(40);
    expect(counts.boulder).toBeGreaterThanOrEqual(20);
    expect(counts["berry-bush"]).toBeGreaterThanOrEqual(24);
    expect(counts["beach-stone"]).toBeGreaterThanOrEqual(14);
    expect(counts["metal-node"]).toBeGreaterThanOrEqual(10);
    expect(counts["silica-pearl"]).toBeGreaterThanOrEqual(8);
  });

  it("computes per-kind resource collider radii differentiating beach palms from inland jungle hardwoods", () => {
    expect(getResourceColliderRadius("palm-tree", 0, -56, 1.0)).toBeCloseTo(0.46, 6);
    expect(getResourceColliderRadius("palm-tree", -16.6, -56, 1.2)).toBeCloseTo(0.46 * 1.2, 6);
    expect(getResourceColliderRadius("palm-tree", 0, -29.5, 1.0)).toBeCloseTo(0.76, 6);
    expect(getResourceColliderRadius("palm-tree", 24, 12, 1.35)).toBeCloseTo(0.76 * 1.35, 6);
    expect(getResourceColliderRadius("palm-tree", 0, 58, 0.9)).toBeCloseTo(0.76 * 0.9, 6);
    expect(getResourceColliderRadius("boulder", -14, -48, 1.1)).toBeCloseTo(0.95 * 1.1, 6);
    expect(getResourceColliderRadius("metal-node", 20, 34, 1.25)).toBeCloseTo(0.95 * 1.25, 6);
    expect(getResourceColliderRadius("berry-bush", -7.8, -61.5, 1.5)).toBe(0);
    expect(getResourceColliderRadius("beach-stone", 6.2, -60, 1.2)).toBe(0);
    expect(getResourceColliderRadius("silica-pearl", 0, -90, 1.1)).toBe(0);
  });

  it("detects Title camera Ray A and Ray B Obelisk sightline corridors accurately", () => {
    // Directly on Ray A from (3.8, -69.5) -> (0, 68)
    expect(isBlockingTitleSightline(3.4, -56)).toBe(true);
    expect(isBlockingTitleSightline(1.9, 0)).toBe(true);
    expect(isBlockingTitleSightline(1.3, 21)).toBe(true);
    // Directly on Ray B from (-14, -74) -> (0, 68) when z < -34
    expect(isBlockingTitleSightline(-12.2, -56)).toBe(true);
    expect(isBlockingTitleSightline(-13.1, -65)).toBe(true);
    // Ray B stops applying at z >= -34
    expect(isBlockingTitleSightline(-10.0, -34)).toBe(false);
    // Outside Z range [-70, 22]
    expect(isBlockingTitleSightline(3.8, -70.1)).toBe(false);
    expect(isBlockingTitleSightline(0, 22.1)).toBe(false);
    // Custom narrower half-widths
    expect(isBlockingTitleSightline(5.5, -56, 1.0, 1.0)).toBe(false);
    expect(isBlockingTitleSightline(5.5, -56, 3.0, 1.0)).toBe(true);
  });

  it("promotes lush coastal palms, inland jungle trees, and cliff boulders while honoring all sightlines and clearings", () => {
    const nodes = generateInitialResourceNodes();
    const beachPalms = nodes.filter(
      (node) => node.kind === "palm-tree" && sampleBiome(node.x, node.z) === "south-beach",
    );
    const inlandJungleTrees = nodes.filter(
      (node) => node.kind === "palm-tree" && sampleBiome(node.x, node.z) !== "south-beach",
    );
    const boulders = nodes.filter((node) => node.kind === "boulder");

    expect(beachPalms.length).toBeGreaterThanOrEqual(40);
    expect(inlandJungleTrees.length).toBeGreaterThanOrEqual(75);
    expect(boulders.length).toBeGreaterThanOrEqual(40);

    // Every South Beach palm stays strictly south of z = -30
    for (const palm of beachPalms) {
      expect(palm.z).toBeLessThan(-30);
    }

    // Curated starter palms remain accessible near spawn and natively sightline/camera safe
    const starterPalms = beachPalms.slice(0, 3);
    expect(starterPalms.length).toBe(3);
    for (const starter of starterPalms) {
      const distFromSpawn = Math.hypot(starter.x - PLAYER_SPAWN.x, starter.z - PLAYER_SPAWN.z);
      expect(distFromSpawn).toBeGreaterThanOrEqual(10);
      expect(distFromSpawn).toBeLessThanOrEqual(22);
    }

    // Zero trees may block Title sightlines Ray A/B or encroach on 02-beach-scan foreground cameras
    const scanCameras: readonly (readonly [number, number])[] = [
      [-15.5, -71],
      [0, -64],
    ];
    for (const tree of [...beachPalms, ...inlandJungleTrees]) {
      expect(isBlockingTitleSightline(tree.x, tree.z)).toBe(false);
      expect(isBlockingTitleSightline(tree.x, tree.z, 4.0, 3.0)).toBe(false);
      for (const [camX, camZ] of scanCameras) {
        expect(Math.hypot(tree.x - camX, tree.z - camZ)).toBeGreaterThanOrEqual(5.95);
      }
      for (const journal of FIELD_JOURNALS) {
        expect(Math.hypot(tree.x - journal.x, tree.z - journal.z)).toBeGreaterThanOrEqual(4.5);
      }
      expect(
        Math.hypot(tree.x - ARTIFACT_CAVE_SPEC.entranceX, tree.z - ARTIFACT_CAVE_SPEC.entranceZ),
      ).toBeGreaterThanOrEqual(7.5);
      expect(
        Math.hypot(tree.x - ARTIFACT_CAVE_SPEC.pedestalX, tree.z - ARTIFACT_CAVE_SPEC.pedestalZ),
      ).toBeGreaterThanOrEqual(ARTIFACT_CAVE_SPEC.interiorRadius);
    }

    // Zero boulders may encroach on foreground scan cameras or spawn clearing
    for (const boulder of boulders) {
      expect(
        Math.hypot(boulder.x - PLAYER_SPAWN.x, boulder.z - PLAYER_SPAWN.z),
      ).toBeGreaterThanOrEqual(14);
      for (const [camX, camZ] of scanCameras) {
        expect(Math.hypot(boulder.x - camX, boulder.z - camZ)).toBeGreaterThanOrEqual(7.95);
      }
    }
  });

  it("generates all 11 dinosaur species across the island ecosystem and deep ocean", () => {
    const dinos = generateInitialDinos();
    expect(dinos.length).toBe(25);
    const speciesSet = new Set(dinos.map((d) => d.species));
    expect(speciesSet.size).toBe(11);
    for (const species of ALL_DINO_SPECIES) {
      expect(speciesSet.has(species)).toBe(true);
    }

    const rex = dinos.find((d) => d.species === "trex");
    expect(rex).toBeDefined();
    expect(rex?.x).toBe(REX_CLEARING_POS.x);
    expect(rex?.z).toBe(REX_CLEARING_POS.z);

    // Every dino spawns inside island boundary; Megalodons spawn in deep water and land species on land/shallows
    for (const dino of dinos) {
      expect(Math.hypot(dino.x, dino.z)).toBeLessThanOrEqual(ISLAND_BOUNDARY_RADIUS);
      const y = sampleTerrainHeight(dino.x, dino.z);
      if (dino.species === "megalodon") {
        expect(y).toBeLessThan(-1.5);
      } else {
        expect(y).toBeGreaterThan(-0.5);
      }
      if (
        dino.species === "pteranodon" ||
        dino.species === "stego" ||
        dino.species === "anky" ||
        dino.species === "carno"
      ) {
        expect(y).toBeGreaterThan(0.5);
      }
    }
  });
});
