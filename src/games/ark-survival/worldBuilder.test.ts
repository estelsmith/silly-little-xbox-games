import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { Constants } from "@babylonjs/core/Engines/constants";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import {
  ALL_RESOURCE_IDS,
  PLAYER_EYE_HEIGHT,
  PLAYER_SPAWN,
  SNAP_GRID_SIZE,
  WATER_Y,
} from "./constants.ts";
import { ArkModelCatalog } from "./modelCatalog.ts";
import type {
  ArkSnapshot,
  ExplorerNoteSnapshot,
  ResourceId,
  ResourceNodeSnapshot,
  StructureKind,
  StructureSnapshot,
  StructureTier,
  WeatherKind,
} from "./types.ts";
import { ArkWorldBuilder } from "./worldBuilder.ts";
import {
  ARTIFACT_CAVE_SPEC,
  EXPLORER_NOTE_SPECS,
  generateInitialResourceNodes,
  sampleTerrainHeight,
} from "./worldData.ts";

function createMockLoader() {
  return vi.fn((_source: string | ArrayBufferView, targetScene: Scene) => {
    const container = {
      materials: [],
      meshes: [],
      instantiateModelsToScene: (nameFn: (n: string) => string) => {
        const rootNode = new TransformNode(nameFn("Root"), targetScene);
        const flameMesh = new Mesh(nameFn("CampfireFlameOuter"), targetScene);
        flameMesh.parent = rootNode;
        const forgeEmber = new Mesh(nameFn("ForgeEmberCore"), targetScene);
        forgeEmber.parent = rootNode;
        const noteGlyph = new Mesh(nameFn("NoteCyanGlyph"), targetScene);
        noteGlyph.parent = rootNode;
        return {
          rootNodes: [rootNode],
          animationGroups: [],
          dispose: () => {
            flameMesh.dispose();
            forgeEmber.dispose();
            noteGlyph.dispose();
            rootNode.dispose();
          },
        };
      },
      dispose: () => {},
    } as unknown as AssetContainer;
    return Promise.resolve(container);
  });
}

function makeEmptyResources(): Record<ResourceId, number> {
  const out = {} as Record<ResourceId, number>;
  for (const id of ALL_RESOURCE_IDS) {
    out[id] = 0;
  }
  return out;
}

function makeInitialNodes(): readonly ResourceNodeSnapshot[] {
  return generateInitialResourceNodes().map((spec) => ({
    id: spec.id,
    kind: spec.kind,
    x: spec.x,
    y: spec.y,
    z: spec.z,
    yaw: spec.yaw,
    scale: spec.scale,
    hp: spec.maxHp,
    maxHp: spec.maxHp,
    depleted: false,
    hitShake: 0,
  }));
}

function makeExplorerNotes(discoveredIds: ReadonlySet<string> = new Set()): ExplorerNoteSnapshot[] {
  return EXPLORER_NOTE_SPECS.map((spec) => ({
    id: spec.id,
    title: spec.title,
    author: spec.author,
    excerpt: spec.excerpt,
    x: spec.x,
    y: sampleTerrainHeight(spec.x, spec.z),
    z: spec.z,
    yaw: spec.yaw,
    discovered: discoveredIds.has(spec.id),
  }));
}

function makeStructure(
  id: string,
  kind: StructureKind,
  x: number,
  z: number,
  overrides: Partial<StructureSnapshot> = {},
): StructureSnapshot {
  return {
    id,
    kind,
    tier: "wood",
    x,
    y: sampleTerrainHeight(x, z),
    z,
    yaw: 0,
    lit: false,
    doorOpen: false,
    fuelSeconds: 0,
    maxFuelSeconds: 120,
    hasContainer:
      kind === "storage-box" ||
      kind === "campfire" ||
      kind === "mortar-pestle" ||
      kind === "refining-forge" ||
      kind === "smithy",
    inventory: {},
    processProgress: 0,
    ...overrides,
  };
}

function createTestSnapshot(overrides: Partial<ArkSnapshot> = {}): ArkSnapshot {
  const spawnY = sampleTerrainHeight(PLAYER_SPAWN.x, PLAYER_SPAWN.z);
  const cavePedestalY = sampleTerrainHeight(
    ARTIFACT_CAVE_SPEC.pedestalX,
    ARTIFACT_CAVE_SPEC.pedestalZ,
  );
  return {
    worldRevision: 1,
    mode: "playing",
    activeOverlay: "none",
    implantTab: "craft",
    implantSelection: 0,
    day: 1,
    timeMinutes: 510,
    dayPhase: "day",
    biome: "south-beach",
    player: {
      x: PLAYER_SPAWN.x,
      y: spawnY,
      z: PLAYER_SPAWN.z,
      yaw: 0,
      pitch: 0,
      onGround: true,
      inWater: false,
      sheltered: false,
      nearFire: false,
      sprinting: false,
      hp: 100,
      maxHp: 100,
      stamina: 100,
      maxStamina: 100,
      food: 100,
      maxFood: 100,
      water: 100,
      maxWater: 100,
      oxygen: 100,
      maxOxygen: 100,
      underwater: false,
      torpor: 0,
      maxTorpor: 100,
      isUnconscious: false,
      crouching: false,
      isOverweight: false,
      hasHomeShelter: false,
      temperatureC: 24,
      isCold: false,
      venomTimer: 0,
      level: 1,
      xp: 0,
      xpToNext: 60,
      engramPoints: 6,
      hasHideArmor: false,
      hasFlakArmor: false,
      hasParasaurSaddle: false,
      hasApexSaddle: false,
      hasPick: true,
      hasMetalPick: false,
      hasHatchet: true,
      hasMetalHatchet: false,
      hasPike: false,
      hasTorch: true,
      hasClub: false,
      hasSlingshot: false,
      hasTranqBow: false,
      hasCrossbow: false,
      selectedSlot: 0,
      mountedDinoId: null,
      swingProgress: 0,
      awakeningProgress: 0,
      hurtFlash: 0,
      placementKind: null,
      placementPos: null,
      placementValid: false,
      placementSnapped: false,
      placementTier: "wood",
      statPoints: 0,
      statLevels: { health: 0, stamina: 0, oxygen: 0, weight: 0, melee: 0 },
      weight: 10,
      maxWeight: 100,
      isEncumbered: false,
      isHot: false,
      isInjured: false,
      hasWaterskin: false,
      waterskinCharges: 0,
      hasBola: false,
      bolaCount: 0,
      placementYawOffset: 0,
      cameraView: "first-person",
      xpBoostTimer: 0,
      rawMeatSpoilTimer: 90,
      cookedMeatSpoilTimer: 0,
    },
    resources: makeEmptyResources(),
    hotbar: [
      {
        index: 0,
        role: "pick",
        itemId: "stone-pick",
        label: "Pick",
        unlocked: true,
        count: null,
        durability: 1,
      },
      {
        index: 1,
        role: "hatchet",
        itemId: "stone-hatchet",
        label: "Hatchet",
        unlocked: true,
        count: null,
        durability: 1,
      },
      {
        index: 2,
        role: "spear",
        itemId: "wooden-spear",
        label: "Spear",
        unlocked: true,
        count: 3,
        durability: 1,
      },
      {
        index: 3,
        role: "knockout",
        itemId: "wooden-club",
        label: "Club",
        unlocked: true,
        count: null,
        durability: 1,
      },
      {
        index: 4,
        role: "torch",
        itemId: "torch",
        label: "Torch",
        unlocked: true,
        count: null,
        durability: 1,
      },
      {
        index: 5,
        role: "food",
        itemId: "food",
        label: "Meat",
        unlocked: true,
        count: 4,
        durability: null,
      },
      {
        index: 6,
        role: "bola",
        itemId: "bola",
        label: "Bola",
        unlocked: true,
        count: 2,
        durability: null,
      },
    ],
    unlockedEngrams: ["stone-pick", "torch", "campfire"],
    dinos: [],
    focusedDinoId: null,
    nodes: makeInitialNodes(),
    structures: [],
    beacons: [],
    projectiles: [],
    droppedSpears: [],
    deathBeacon: { x: 0, y: 0, z: 0, active: false, remainingSeconds: 0 },
    prompt: { kind: "none", title: "", primaryLabel: "", secondaryLabel: null, targetId: null },
    milestones: {
      survivedBuilt: false,
      masteredBeasts: false,
      artifactsCollected: 0,
      artifactsRequired: 3,
    },
    whistleMode: "follow",
    whistleWheelSelection: "follow",
    whistleMoveTarget: null,
    activeContainer: null,
    explorerNotes: makeExplorerNotes(),
    activeNoteBanner: null,
    artifactCave: {
      entranceX: ARTIFACT_CAVE_SPEC.entranceX,
      entranceZ: ARTIFACT_CAVE_SPEC.entranceZ,
      pedestalX: ARTIFACT_CAVE_SPEC.pedestalX,
      pedestalY: cavePedestalY,
      pedestalZ: ARTIFACT_CAVE_SPEC.pedestalZ,
      artifactReady: true,
      respawnRemaining: 0,
    },
    toast: null,
    stats: {
      dinosTamed: 0,
      dinosDefeated: 0,
      structuresBuilt: 0,
      beaconsLooted: 0,
      deaths: 0,
      totalScore: 0,
      rank: "C",
    },
    sandboxContinued: false,
    inCombat: false,
    nearObelisk: false,
    hasSavedRun: false,
    weather: "clear",
    harvestFeed: [],
    boss: {
      active: false,
      guardianDinoId: null,
      name: "Obelisk Guardian",
      hp: 0,
      maxHp: 0,
      defeated: false,
    },
    ...overrides,
  };
}

function withWeather(snapshot: ArkSnapshot, weather: WeatherKind): ArkSnapshot {
  return { ...snapshot, weather };
}

describe("ArkWorldBuilder", () => {
  it("constructs IBL, shadow-receiving terrain, smooth clouds, Artifact Cave, balanced firelight (<=1.68 / <=1.18), and pointLightToggleGeneration", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new ArkModelCatalog(scene);
    const world = new ArkWorldBuilder(scene, catalog);
    const baseSnap = createTestSnapshot();

    // Procedural IBL is created and attached to scene
    expect(scene.environmentTexture).not.toBeNull();
    expect(scene.environmentIntensity).toBeGreaterThan(0.5);

    // ShadowGenerator safely skipped in headless NullEngine, while add/removeShadowCaster remain safe no-ops
    expect(world.hasShadowGenerator()).toBe(false);
    const casterBox = CreateBox("test-caster", { size: 1 }, scene);
    world.addShadowCaster(casterBox);
    world.addShadowCaster(casterBox);
    world.removeShadowCaster(casterBox);
    world.removeShadowCaster(casterBox);
    casterBox.dispose();

    // Terrain mesh is unindexed, world-matrix frozen, textured, receives shadows, and stays unfrozen (4-light)
    const terrain = scene.getMeshByName("ark-island-terrain");
    expect(terrain).toBeInstanceOf(Mesh);
    expect(terrain instanceof Mesh ? terrain.isUnIndexed : false).toBe(true);
    expect(terrain?.isWorldMatrixFrozen).toBe(true);
    expect(terrain?.receiveShadows).toBe(true);
    const terrainMat = terrain?.material as StandardMaterial;
    expect(terrainMat.diffuseTexture).not.toBeNull();
    expect(terrainMat.maxSimultaneousLights).toBe(4);
    expect(terrainMat.isFrozen).toBe(false);

    // ThinInstance ground cover, smooth 4-puff clouds (48 instances), starfield (160), and Artifact Cave landmarks
    const pebbles = scene.getMeshByName("ark-beach-pebbles");
    const grass = scene.getMeshByName("ark-grass-tufts");
    const clouds = scene.getMeshByName("ark-clouds");
    const starfield = scene.getMeshByName("ark-starfield");
    expect(pebbles instanceof Mesh ? pebbles.thinInstanceCount : 0).toBeGreaterThanOrEqual(150);
    expect(grass instanceof Mesh ? grass.thinInstanceCount : 0).toBeGreaterThanOrEqual(200);
    expect(clouds instanceof Mesh ? clouds.thinInstanceCount : 0).toBe(48);
    expect(starfield instanceof Mesh ? starfield.thinInstanceCount : 0).toBe(160);
    expect(pebbles?.isWorldMatrixFrozen).toBe(true);
    expect(grass?.isWorldMatrixFrozen).toBe(true);
    expect(grass instanceof Mesh ? grass.getVerticesData("color") : null).not.toBeNull();

    // Artifact Cave shell, crystals, pedestal & floating crystal exist
    expect(scene.getMeshByName("ark-artifact-cave-shell")?.isWorldMatrixFrozen).toBe(true);
    expect(scene.getMeshByName("ark-artifact-cave-crystals")?.isWorldMatrixFrozen).toBe(true);
    expect(scene.getMeshByName("ark-artifact-cave-pedestal")?.isWorldMatrixFrozen).toBe(true);
    expect(scene.getMeshByName("ark-artifact-cave-crystal")).not.toBeNull();

    // Death Cache backpack exists beneath green Death Beacon
    expect(scene.getMeshByName("ark-death-backpack")).not.toBeNull();
    expect(scene.getMeshByName("ark-death-backpack-buckles")).not.toBeNull();

    // Distant Obelisks & shoreline foam
    expect(scene.getMeshByName("ark-distant-obelisk-red")?.isWorldMatrixFrozen).toBe(true);
    expect(scene.getMeshByName("ark-distant-obelisk-blue")?.isWorldMatrixFrozen).toBe(true);
    const ocean = scene.getMeshByName("ark-ocean-water");
    const foam = scene.getMeshByName("ark-shore-foam");
    expect(foam?.alphaIndex).toBe(2);
    expect(foam?.alphaIndex).toBeGreaterThan(ocean?.alphaIndex ?? 0);
    expect((foam?.material as StandardMaterial | null)?.zOffset).toBe(-3);
    const foamPositions = foam instanceof Mesh ? foam.getVerticesData("position") : null;
    expect(foamPositions).not.toBeNull();
    if (foamPositions) {
      const rIn = Math.hypot(foamPositions[0] ?? 0, foamPositions[2] ?? 0);
      const rOut = Math.hypot(foamPositions[3] ?? 0, foamPositions[5] ?? 0);
      expect(rOut - rIn).toBeGreaterThanOrEqual(13.5);
      expect(foamPositions[4]).toBeCloseTo(WATER_Y + 0.085, 4);
    }

    // Batched campfire embers, billboarded smoke & instanced soaring Pteranodons
    const embersMesh = scene.getMeshByName("ark-campfire-embers");
    expect(embersMesh instanceof Mesh ? embersMesh.thinInstanceCount : 0).toBe(10);
    expect(scene.getMeshByName("ark-campfire-smoke-0")).toBeInstanceOf(InstancedMesh);
    expect(scene.getMeshByName("ark-ptera-body-0")).toBeInstanceOf(InstancedMesh);

    // Unused campfire & torch lights start disabled (2 active lights, generation 0)
    expect(world.getActiveLightCount()).toBe(2);
    expect(world.isCampfireLightEnabled()).toBe(false);
    expect(world.isTorchLightEnabled()).toBe(false);
    expect(world.getPointLightToggleGeneration()).toBe(0);

    // Sync initial nodes (including Highland metal-node & seabed silica-pearl)
    world.sync(baseSnap, 0.5);
    expect(world.getResourceNodeCount()).toBeGreaterThan(100);
    const metalRock = scene.getMeshByName("ark-metal-node-rock-proto");
    const pearlCore = scene.getMeshByName("ark-silica-pearl-core-proto");
    expect(metalRock instanceof Mesh ? metalRock.thinInstanceCount : 0).toBeGreaterThanOrEqual(8);
    expect(pearlCore instanceof Mesh ? pearlCore.thinInstanceCount : 0).toBeGreaterThanOrEqual(8);

    // Day-Night cycle
    world.sync({ ...baseSnap, timeMinutes: 360 }, 1.0);
    const dawnB = scene.clearColor.b;
    world.sync({ ...baseSnap, timeMinutes: 780 }, 1.5);
    const dayB = scene.clearColor.b;
    const dayEnv = scene.environmentIntensity;
    expect(starfield?.isEnabled()).toBe(false);
    world.sync({ ...baseSnap, timeMinutes: 1095 }, 2.0);
    const duskR = scene.clearColor.r;
    world.sync({ ...baseSnap, timeMinutes: 1350 }, 2.5);
    const nightB = scene.clearColor.b;
    const nightEnv = scene.environmentIntensity;
    expect(starfield?.isEnabled()).toBe(true);
    expect(dayB).toBeGreaterThan(nightB);
    expect(duskR).toBeGreaterThan(nightB);
    expect(dawnB).toBeGreaterThan(0);
    expect(dayEnv).toBeGreaterThan(nightEnv);
    expect(nightEnv).toBeGreaterThanOrEqual(0.38);

    // Night Campfire enables campfireLight clamped <= 1.18 (range 17.5) and advances pointLightToggleGeneration
    const nightCampSnap: ArkSnapshot = {
      ...baseSnap,
      timeMinutes: 1350,
      structures: [
        makeStructure("st-camp", "campfire", PLAYER_SPAWN.x + 2, PLAYER_SPAWN.z + 2, { lit: true }),
        makeStructure("st-hut", "thatch-hut", PLAYER_SPAWN.x - 5, PLAYER_SPAWN.z + 4),
      ],
    };
    world.sync(nightCampSnap, 3.0);
    expect(world.getStructureCount()).toBe(2);
    expect(world.isCampfireLightEnabled()).toBe(true);
    expect(world.getActiveLightCount()).toBe(3);
    expect(world.getPointLightToggleGeneration()).toBe(1);
    const campLight = scene.getLightByName("ark-campfire-light") as PointLight | null;
    expect(campLight?.range).toBeCloseTo(17.5, 2);
    expect(campLight?.intensity).toBeGreaterThanOrEqual(0.92);
    expect(campLight?.intensity).toBeLessThanOrEqual(1.18);
    expect(scene.getTransformNodeByName("ark-campfire-particles-root")?.isEnabled()).toBe(true);

    // Equipping Torch at night enables torchLight clamped <= 1.18 (range 16) -> 4 active lights max, gen 2
    const nightTorchSnap: ArkSnapshot = {
      ...nightCampSnap,
      player: { ...nightCampSnap.player, selectedSlot: 4 },
    };
    world.sync(nightTorchSnap, 3.5);
    expect(world.isTorchLightEnabled()).toBe(true);
    expect(world.getActiveLightCount()).toBe(4);
    expect(world.getPointLightToggleGeneration()).toBe(2);
    const torchLight = scene.getLightByName("ark-torch-light");
    expect(torchLight?.intensity).toBeGreaterThanOrEqual(0.85);
    expect(torchLight?.intensity).toBeLessThanOrEqual(1.18);

    // Sweep multiple flicker phases at night to guarantee firelight NEVER exceeds caps (1.18 / 1.18)
    for (let step = 0; step < 25; step += 1) {
      world.sync(nightTorchSnap, 3.6 + step * 0.13);
      expect(campLight?.intensity ?? 0).toBeLessThanOrEqual(1.18);
      expect(torchLight?.intensity ?? 0).toBeLessThanOrEqual(1.18);
    }

    // Midday sunlight attenuates campfireLight & torchLight gently
    world.sync({ ...nightTorchSnap, timeMinutes: 780 }, 7.0);
    expect(campLight?.intensity).toBeLessThanOrEqual(0.7);
    expect(torchLight?.intensity).toBeLessThanOrEqual(0.45);

    // Move far away & unequip torch -> drops to 2 active lights, generation increments twice (to 4)
    world.sync(
      {
        ...nightCampSnap,
        player: { ...nightCampSnap.player, x: 0, y: 14.5, z: 60, selectedSlot: 0 },
      },
      7.5,
    );
    expect(world.isCampfireLightEnabled()).toBe(false);
    expect(world.isTorchLightEnabled()).toBe(false);
    expect(world.getActiveLightCount()).toBe(2);
    expect(world.getPointLightToggleGeneration()).toBe(4);

    // Death beacon + backpack & Artifact Cave respawn toggle
    world.sync(
      {
        ...baseSnap,
        deathBeacon: { x: 4, y: 2, z: -60, active: true, remainingSeconds: 590 },
        artifactCave: { ...baseSnap.artifactCave, artifactReady: false, respawnRemaining: 80 },
      },
      8.0,
    );
    expect(scene.getTransformNodeByName("ark-death-beacon-root")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("ark-artifact-cave-crystal")?.isEnabled()).toBe(false);

    // World revision reset & idempotent dispose
    world.sync({ ...baseSnap, worldRevision: 2, structures: [] }, 8.5);
    expect(world.getStructureCount()).toBe(0);

    world.dispose();
    world.dispose();
    world.rebuildFromModels();
    world.sync(baseSnap, 9.0);
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("handles underwater fog/caustics/bubbles, rain lightning & wet terrain, modular structures + door pivot, stations, Explorer Notes & all 11 ghosts", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new ArkModelCatalog(scene);
    const world = new ArkWorldBuilder(scene, catalog);
    const baseSnap = createTestSnapshot({ timeMinutes: 780 });

    world.sync(withWeather(baseSnap, "clear"), 1.0);
    const rainRoot = scene.getTransformNodeByName("ark-rain-root");
    const terrainMat = scene.getMeshByName("ark-island-terrain")?.material as StandardMaterial;
    const waterMat = scene.getMeshByName("ark-ocean-water")?.material as StandardMaterial;
    const clearFogEnd = scene.fogEnd;
    const clearEnv = scene.environmentIntensity;
    expect(rainRoot?.isEnabled()).toBe(false);
    expect(terrainMat.diffuseColor.r).toBeCloseTo(1, 3);

    // Rainstorm enables rain, darkens wet terrain, and triggers lightning flash on storm cycle peak
    world.sync(withWeather(baseSnap, "rain"), 0.06);
    expect(rainRoot?.isEnabled()).toBe(true);
    expect(scene.fogEnd).toBeLessThan(clearFogEnd);
    expect(scene.environmentIntensity).toBeLessThan(clearEnv);
    expect(terrainMat.diffuseColor.r).toBeLessThan(0.85);
    const flashSkyR = scene.clearColor.r;

    // Between lightning flashes sky returns darker storm slate
    world.sync(withWeather(baseSnap, "rain"), 2.0);
    expect(scene.clearColor.r).toBeLessThan(flashSkyR);

    // Dense fog (day & night) restores dry terrain
    world.sync(withWeather(baseSnap, "fog"), 3.0);
    expect(rainRoot?.isEnabled()).toBe(false);
    expect(scene.fogStart).toBe(12);
    expect(scene.fogEnd).toBe(74);
    expect(terrainMat.diffuseColor.r).toBeCloseTo(1, 3);
    world.sync(withWeather({ ...baseSnap, timeMinutes: 1350 }, "fog"), 3.5);
    expect(scene.fogEnd).toBe(74);

    // Underwater immersion: teal-cobalt fog, caustics, bubbles, Snell ocean underside, rain & torch disabled
    const underwaterSnap: ArkSnapshot = {
      ...baseSnap,
      weather: "rain",
      player: {
        ...baseSnap.player,
        x: 0,
        y: -2.4,
        z: -94,
        inWater: true,
        underwater: true,
        selectedSlot: 4,
      },
    };
    world.sync(underwaterSnap, 4.0);
    expect(world.isUnderwaterVisualActive()).toBe(true);
    expect(world.isTorchLightEnabled()).toBe(false);
    expect(rainRoot?.isEnabled()).toBe(false);
    expect(scene.fogStart).toBe(4);
    expect(scene.fogEnd).toBe(38);
    expect(waterMat.backFaceCulling).toBe(false);
    expect(scene.getMeshByName("ark-underwater-caustics")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("ark-underwater-bubbles-root")?.isEnabled()).toBe(true);

    // Surfacing cleanly restores surface atmosphere & water back-face culling
    world.sync(baseSnap, 4.5);
    expect(world.isUnderwaterVisualActive()).toBe(false);
    expect(waterMat.backFaceCulling).toBe(true);
    expect(scene.getMeshByName("ark-underwater-caustics")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("ark-underwater-bubbles-root")?.isEnabled()).toBe(false);
    expect(scene.fogEnd).toBeGreaterThan(150);

    // Render ALL 11 structure kinds (stations + modular tiers + doorframe pivot) & verify lit forge hearth
    const tiers: readonly StructureTier[] = ["thatch", "wood", "stone"];
    const allStructures: StructureSnapshot[] = [
      makeStructure("st-camp", "campfire", 2, -64, { lit: true }),
      makeStructure("st-hut", "thatch-hut", -6, -64),
      makeStructure("st-box", "storage-box", 5, -63),
      makeStructure("st-wood", "wood-shelter", -12, -62),
      makeStructure("st-mortar", "mortar-pestle", 7, -64),
      makeStructure("st-forge", "refining-forge", 10, -64, { lit: true }),
      makeStructure("st-smithy", "smithy", 13, -64),
      makeStructure("st-found", "foundation", 0, -56, { tier: tiers[0] }),
      makeStructure("st-wall", "wall", 3.2, -56, { tier: tiers[1] }),
      makeStructure("st-door", "doorframe", -3.2, -56, { tier: tiers[2], doorOpen: false }),
      makeStructure("st-roof", "roof", 0, -56, { tier: tiers[1], y: 4.8 }),
    ];
    world.sync({ ...baseSnap, structures: allStructures }, 5.0);
    expect(world.getStructureCount()).toBe(11);
    expect(scene.getMeshByName("ark-fire-pool-st-camp")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("ark-fb-forge-ember-st-forge")?.isEnabled()).toBe(true);
    const doorPivot = scene.getTransformNodeByName("ark-mod-door-pivot-st-door");
    expect(doorPivot).not.toBeNull();
    expect(doorPivot?.rotation.y).toBeCloseTo(0, 4);

    // Open modular door -> doorPivot smoothly swings open toward -1.48 rad
    const withDoorOpen = allStructures.map((s) =>
      s.id === "st-door" ? { ...s, doorOpen: true } : s,
    );
    world.sync({ ...baseSnap, structures: withDoorOpen }, 5.2);
    expect(doorPivot?.rotation.y).toBeLessThan(-0.2);

    // Explorer Notes: 5 ruin chests start with active cyan aura; discovering note disables aura
    const firstNote = baseSnap.explorerNotes[0];
    expect(firstNote).toBeDefined();
    if (firstNote) {
      expect(scene.getMeshByName(`ark-note-aura-${firstNote.id}`)?.isEnabled()).toBe(true);
      world.sync(
        {
          ...baseSnap,
          structures: allStructures,
          explorerNotes: makeExplorerNotes(new Set([firstNote.id])),
        },
        5.5,
      );
      expect(scene.getMeshByName(`ark-note-aura-${firstNote.id}`)?.isEnabled()).toBe(false);
    }

    // Demolish all except campfire & extinguished forge -> disposed cleanly
    world.sync(
      {
        ...baseSnap,
        structures: [
          makeStructure("st-camp", "campfire", 2, -64, { lit: false }),
          makeStructure("st-forge", "refining-forge", 10, -64, { lit: false }),
        ],
      },
      6.0,
    );
    expect(world.getStructureCount()).toBe(2);
    expect(scene.getMeshByName("ark-fire-pool-st-camp")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("ark-fb-forge-ember-st-forge")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("ark-mod-door-pivot-st-door")).toBeNull();

    // Sandbox recycled Supply Beacon updates tier materials
    world.sync(
      {
        ...baseSnap,
        beacons: [
          {
            id: "beacon-pad-1",
            tier: "green",
            x: 34,
            z: -16,
            groundY: 2.0,
            currentY: 2.0,
            landed: true,
            looted: false,
          },
        ],
      },
      6.2,
    );
    expect(scene.getMeshByName("ark-beacon-beam-beacon-pad-1")?.material?.name).toBe(
      "ark-beacon-green",
    );
    world.sync(
      {
        ...baseSnap,
        beacons: [
          {
            id: "beacon-pad-1",
            tier: "gold",
            x: 34,
            z: -16,
            groundY: 2.0,
            currentY: 18.0,
            landed: false,
            looted: false,
          },
        ],
      },
      6.4,
    );
    expect(scene.getMeshByName("ark-beacon-beam-beacon-pad-1")?.material?.name).toBe(
      "ark-beacon-gold",
    );

    // Placement Ghost across all 11 StructureKinds + snapped cyan vs valid green vs invalid red tinting
    const ghostRoot = scene.getTransformNodeByName("ark-placement-ghost-root");
    const ghostMat = scene.getMaterialByName("ark-placement-ghost-mat") as StandardMaterial;
    const allKinds: readonly StructureKind[] = [
      "campfire",
      "thatch-hut",
      "storage-box",
      "wood-shelter",
      "mortar-pestle",
      "refining-forge",
      "smithy",
      "foundation",
      "wall",
      "doorframe",
      "roof",
    ];
    for (let i = 0; i < allKinds.length; i += 1) {
      const kind = allKinds[i];
      if (!kind) continue;
      const valid = i % 3 !== 0;
      const snapped = i % 3 === 2;
      world.sync(
        {
          ...baseSnap,
          player: {
            ...baseSnap.player,
            placementKind: kind,
            placementPos: { x: 1, y: 1.85, z: -61 },
            placementValid: valid,
            placementSnapped: snapped,
            placementYawOffset: i * 0.25,
          },
        },
        7.0 + i * 0.1,
      );
      expect(ghostRoot?.isEnabled()).toBe(true);
      if (!valid) {
        expect(
          ghostMat.emissiveColor.equalsWithEpsilon(Color3.FromHexString("#ff4b4b"), 0.02),
        ).toBe(true);
      } else if (snapped) {
        expect(
          ghostMat.emissiveColor.equalsWithEpsilon(Color3.FromHexString("#22f2c8"), 0.02),
        ).toBe(true);
      } else {
        expect(
          ghostMat.emissiveColor.equalsWithEpsilon(Color3.FromHexString("#3be87a"), 0.02),
        ).toBe(true);
      }
    }

    // Clear placement mode -> ghost disables cleanly
    world.sync(baseSnap, 9.0);
    expect(ghostRoot?.isEnabled()).toBe(false);

    world.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
    expect(scene.textures).toHaveLength(0);
    expect(scene.environmentTexture).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it("upgrades compiled .glb models (wood-shelter, stations, explorer-note, foliage), shakes metal/pearl/palm nodes, and disposes cleanly", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const loader = createMockLoader();
    const catalog = new ArkModelCatalog(scene, { loader });
    const world = new ArkWorldBuilder(scene, catalog);
    const baseSnap = createTestSnapshot({
      structures: [
        makeStructure("st-camp", "campfire", 2, -64, { lit: true }),
        makeStructure("st-hut", "thatch-hut", -4, -63),
        makeStructure("st-wood", "wood-shelter", -10, -62),
        makeStructure("st-box", "storage-box", 4, -65),
        makeStructure("st-mortar", "mortar-pestle", 6, -64),
        makeStructure("st-forge", "refining-forge", 8, -64, { lit: true }),
        makeStructure("st-smithy", "smithy", 10, -64),
      ],
      beacons: [
        {
          id: "beacon-pad-1",
          tier: "blue",
          x: 34,
          z: -16,
          groundY: 2.0,
          currentY: 12.0,
          landed: false,
          looted: false,
        },
      ],
    });

    world.sync(baseSnap, 1.0);
    const materialCountBeforeUpgrade = scene.materials.length;

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    world.rebuildFromModels();
    world.sync(baseSnap, 2.0);
    expect(world.getStructureCount()).toBe(7);

    // Dead procedural fallback materials are purged once all 35 .glb models finish loading
    expect(scene.materials.length).toBeLessThan(materialCountBeforeUpgrade - 10);
    expect(scene.getMaterialByName("ark-palm-fb-trunk")).toBeNull();
    expect(scene.getMaterialByName("ark-boulder-mat")).toBeNull();
    expect(scene.getMaterialByName("ark-camp-fb-stone")).toBeNull();
    expect(scene.getMaterialByName("ark-hut-fb-thatch")).toBeNull();
    expect(scene.getMaterialByName("ark-storage-box-wood")).toBeNull();
    expect(scene.getMaterialByName("ark-station-fb-stone")).toBeNull();
    expect(scene.getMaterialByName("ark-note-fb-stone")).toBeNull();
    expect(scene.getMaterialByName("ark-beacon-fb-hull")).toBeNull();

    // Compiled wood-shelter, smithy & mortar-pestle roots exist and are frozen
    const woodRoot = scene.transformNodes.find(
      (n) => n.name.includes("st-wood") && n.name.endsWith("_root"),
    );
    expect(woodRoot).toBeDefined();
    expect(woodRoot?.isWorldMatrixFrozen).toBe(true);

    // Shaking palm, metal-node & silica-pearl nodes uses pooled shakers and restores ThinInstance slot on settle
    const palmNode = baseSnap.nodes.find((n) => n.kind === "palm-tree" && !n.depleted);
    const metalNode = baseSnap.nodes.find((n) => n.kind === "metal-node" && !n.depleted);
    const pearlNode = baseSnap.nodes.find((n) => n.kind === "silica-pearl" && !n.depleted);
    expect(palmNode).toBeDefined();
    expect(metalNode).toBeDefined();
    expect(pearlNode).toBeDefined();
    if (palmNode && metalNode && pearlNode) {
      const shakeIds = new Set([palmNode.id, metalNode.id, pearlNode.id]);
      world.sync(
        {
          ...baseSnap,
          nodes: baseSnap.nodes.map((n) => (shakeIds.has(n.id) ? { ...n, hitShake: 0.9 } : n)),
        },
        2.25,
      );
      const activeShakers = scene.transformNodes.filter(
        (n) => n.name.startsWith("ark-shaker-") && n.isEnabled(),
      );
      expect(activeShakers.length).toBeGreaterThanOrEqual(3);

      // Return to idle -> shakers disable and reset rotation.z
      world.sync(baseSnap, 2.5);
      for (const s of activeShakers) {
        expect(s.isEnabled()).toBe(false);
        expect(s.rotation.z).toBe(0);
      }

      // Depleting a palm reduces contact shadow count by 1
      const shadowsBefore =
        scene.getMeshByName("ark-prop-shadows") instanceof Mesh
          ? (scene.getMeshByName("ark-prop-shadows") as Mesh).thinInstanceCount
          : 0;
      world.sync(
        {
          ...baseSnap,
          nodes: baseSnap.nodes.map((n) => (n.id === palmNode.id ? { ...n, depleted: true } : n)),
        },
        2.75,
      );
      const shadowsAfter =
        scene.getMeshByName("ark-prop-shadows") instanceof Mesh
          ? (scene.getMeshByName("ark-prop-shadows") as Mesh).thinInstanceCount
          : 0;
      expect(shadowsAfter).toBe(shadowsBefore - 1);
    }

    world.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
    expect(scene.textures).toHaveLength(0);
    expect(scene.environmentTexture).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it("sets fogEnabled = false on sunMat and moonMat BEFORE freeze(), avoids redundant disc setEnabled() calls, and disposes cleanly", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new ArkModelCatalog(scene);

    const fogAtFreeze = new Map<string, boolean>();
    const origFreeze = Reflect.get(StandardMaterial.prototype, "freeze");
    const freezeSpy = vi.spyOn(StandardMaterial.prototype, "freeze").mockImplementation(function (
      this: StandardMaterial,
    ) {
      if (this.name === "ark-sun-disc-mat" || this.name === "ark-moon-disc-mat") {
        fogAtFreeze.set(this.name, this.fogEnabled);
      }
      origFreeze.call(this);
    });

    const world = new ArkWorldBuilder(scene, catalog);
    freezeSpy.mockRestore();

    expect(fogAtFreeze.get("ark-sun-disc-mat")).toBe(false);
    expect(fogAtFreeze.get("ark-moon-disc-mat")).toBe(false);

    const sunDisc = scene.getMeshByName("ark-sun-disc");
    const moonDisc = scene.getMeshByName("ark-moon-disc");
    expect(sunDisc).not.toBeNull();
    expect(moonDisc).not.toBeNull();
    if (!sunDisc || !moonDisc) {
      throw new Error("Expected sun and moon disc meshes");
    }

    const baseSnap = createTestSnapshot({ timeMinutes: 780 });
    world.sync(baseSnap, 0.1);

    const sunSetEnabledSpy = vi.spyOn(sunDisc, "setEnabled");
    const moonSetEnabledSpy = vi.spyOn(moonDisc, "setEnabled");

    world.sync({ ...baseSnap, timeMinutes: 782 }, 0.2);
    world.sync({ ...baseSnap, timeMinutes: 784 }, 0.3);
    expect(sunSetEnabledSpy).not.toHaveBeenCalled();
    expect(moonSetEnabledSpy).not.toHaveBeenCalled();

    world.sync({ ...baseSnap, timeMinutes: 1350 }, 0.4);
    expect(sunSetEnabledSpy).toHaveBeenCalledOnce();
    expect(sunSetEnabledSpy).toHaveBeenCalledWith(false);
    expect(moonSetEnabledSpy).toHaveBeenCalledOnce();
    expect(moonSetEnabledSpy).toHaveBeenCalledWith(true);

    world.sync({ ...baseSnap, timeMinutes: 1360 }, 0.5);
    expect(sunSetEnabledSpy).toHaveBeenCalledOnce();
    expect(moonSetEnabledSpy).toHaveBeenCalledOnce();

    world.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
    expect(scene.textures).toHaveLength(0);
    expect(scene.environmentTexture).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it("tunes daytime directional shadow contrast, registers ThinInstance resource & structure casters, and filters dynamic casters within 50m", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new ArkModelCatalog(scene);
    const world = new ArkWorldBuilder(scene, catalog);
    const baseSnap = createTestSnapshot({ timeMinutes: 510 });

    const hemi = scene.getLightByName("ark-hemi");
    const sun = scene.getLightByName("ark-sun");
    expect(hemi).toBeInstanceOf(HemisphericLight);
    expect(sun).toBeInstanceOf(DirectionalLight);

    // Morning & noon daytime contrast: lower hemi (~0.54–0.56), stronger sun (~1.44–1.48), tight +-42m frustum
    world.sync(baseSnap, 0.1);
    expect(hemi?.intensity).toBeCloseTo(0.54, 2);
    expect(sun?.intensity).toBeCloseTo(1.44, 2);
    if (sun instanceof DirectionalLight) {
      expect(sun.shadowOrthoScale).toBe(0);
      expect(sun.orthoLeft).toBe(-42);
      expect(sun.orthoRight).toBe(42);
    }

    world.sync({ ...baseSnap, timeMinutes: 780 }, 0.2);
    expect(hemi?.intensity).toBeCloseTo(0.56, 2);
    expect(sun?.intensity).toBeCloseTo(1.48, 2);

    // ThinInstance resource batches (palm-tree, jungle-tree, island-boulder) register lean static shadow casters
    expect(world.getStaticShadowCasterCount()).toBeGreaterThanOrEqual(6);
    expect(world.getStaticShadowCasterCount()).toBeLessThanOrEqual(7);

    // Placed structures (shelter, modular walls/roofs, stations) register dynamic casters within 50m
    const px = baseSnap.player.x;
    const pz = baseSnap.player.z;
    const baseStructures: StructureSnapshot[] = [
      makeStructure("st-hut", "thatch-hut", px + 4, pz + 4),
      makeStructure("st-wood", "wood-shelter", px - 6, pz + 6),
      makeStructure("st-wall", "wall", px + 8, pz + 2),
      makeStructure("st-roof", "roof", px + 8, pz + 2, { y: 4.8 }),
      makeStructure("st-forge", "refining-forge", px + 10, pz + 4),
    ];
    world.sync({ ...baseSnap, structures: baseStructures }, 0.5);
    const structCasterCount = world.getActiveDynamicShadowCasterCount();
    expect(structCasterCount).toBeGreaterThanOrEqual(6);

    // 50m dynamic shadow-caster proximity filter: near active, far & disabled excluded, disposed pruned
    const nearCaster = CreateBox("caster-near", { size: 1 }, scene);
    nearCaster.position.set(px + 15, 2, pz + 10);
    const farCaster = CreateBox("caster-far", { size: 1 }, scene);
    farCaster.position.set(px + 75, 2, pz);
    const disabledCaster = CreateBox("caster-disabled", { size: 1 }, scene);
    disabledCaster.position.set(px + 8, 2, pz + 5);
    disabledCaster.setEnabled(false);

    world.addShadowCaster(nearCaster);
    world.addShadowCaster(farCaster);
    world.addShadowCaster(disabledCaster);
    world.sync({ ...baseSnap, structures: baseStructures }, 0.8);

    expect(world.isShadowCasterActive(nearCaster)).toBe(true);
    expect(world.isShadowCasterActive(farCaster)).toBe(false);
    expect(world.isShadowCasterActive(disabledCaster)).toBe(false);
    expect(world.getActiveShadowCasterCount()).toBe(
      world.getStaticShadowCasterCount() + world.getActiveDynamicShadowCasterCount(),
    );

    // Move player within 50m of farCaster and > 50m from nearCaster -> active set swaps cleanly
    world.sync(
      {
        ...baseSnap,
        structures: baseStructures,
        player: { ...baseSnap.player, x: px + 70, z: pz },
      },
      1.2,
    );
    expect(world.isShadowCasterActive(nearCaster)).toBe(false);
    expect(world.isShadowCasterActive(farCaster)).toBe(true);
    expect(world.getActiveDynamicShadowCasterCount()).toBe(1);

    // Disposed caster is pruned automatically on next proximity cadence
    farCaster.dispose();
    world.sync(
      {
        ...baseSnap,
        structures: baseStructures,
        player: { ...baseSnap.player, x: px + 70, z: pz },
      },
      1.6,
    );
    expect(world.isShadowCasterActive(farCaster)).toBe(false);
    expect(world.getActiveDynamicShadowCasterCount()).toBe(0);

    // Cleanup test helper meshes and verify zero leaks & <= 4 lights
    nearCaster.dispose();
    disabledCaster.dispose();
    expect(world.getActiveLightCount()).toBeLessThanOrEqual(4);

    world.dispose();
    catalog.dispose();
    expect(world.getActiveShadowCasterCount()).toBe(0);
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
    expect(scene.textures).toHaveLength(0);
    expect(scene.environmentTexture).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it("drapes 12x12 underwater caustics onto sloped seabed on >2m swim and places pearlescent breath bubbles forward of camera eye", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new ArkModelCatalog(scene);
    const world = new ArkWorldBuilder(scene, catalog);
    const baseSnap = createTestSnapshot({ timeMinutes: 660 });

    const caustics = scene.getMeshByName("ark-underwater-caustics");
    const causticsMat = scene.getMaterialByName("ark-underwater-caustics-mat") as StandardMaterial;
    const bubblesRoot = scene.getTransformNodeByName("ark-underwater-bubbles-root");
    const bubblesMesh = scene.getMeshByName("ark-underwater-bubbles");
    const bubblesMat = scene.getMaterialByName("ark-underwater-bubble-mat") as StandardMaterial;

    expect(caustics).toBeInstanceOf(Mesh);
    expect(bubblesMesh).toBeInstanceOf(Mesh);
    expect(causticsMat.alpha).toBeCloseTo(0.48, 2);
    expect(causticsMat.alphaMode).toBe(Constants.ALPHA_ADD);
    expect(bubblesMat.alpha).toBeCloseTo(0.36, 2);
    expect(bubblesMat.alpha).toBeLessThanOrEqual(0.44);
    expect(bubblesMat.specularPower).toBeGreaterThanOrEqual(64);
    expect(bubblesMat.maxSimultaneousLights).toBeLessThanOrEqual(2);
    expect(bubblesMat.emissiveColor.equalsWithEpsilon(Color3.FromHexString("#c8faff"), 0.01)).toBe(
      true,
    );

    if (!(caustics instanceof Mesh) || !(bubblesMesh instanceof Mesh)) {
      throw new Error("Expected underwater caustics and bubbles meshes");
    }

    // 12x12 subdivisions -> 13x13 = 169 vertices (507 position floats)
    const initialPositions = caustics.getVerticesData("position");
    expect(initialPositions?.length).toBe(13 * 13 * 3);

    const updateSpy = vi.spyOn(caustics, "updateVerticesData");
    const underwaterPlayer = {
      ...baseSnap.player,
      x: 0,
      y: -2.4,
      z: -94,
      yaw: 0,
      pitch: -0.1,
      inWater: true,
      underwater: true,
    };

    // Entering underwater immediately drapes caustics onto terrain height + 0.18
    world.sync({ ...baseSnap, player: underwaterPlayer }, 1.0);
    expect(updateSpy).toHaveBeenCalledTimes(1);

    const drapedPositions = caustics.getVerticesData("position");
    expect(drapedPositions).not.toBeNull();
    if (drapedPositions) {
      let submergedCount = 0;
      const anchorX = caustics.position.x;
      const anchorZ = caustics.position.z;
      for (let i = 0; i < drapedPositions.length; i += 3) {
        const lx = drapedPositions[i] ?? 0;
        const ly = drapedPositions[i + 1] ?? 0;
        const lz = drapedPositions[i + 2] ?? 0;
        const groundY = sampleTerrainHeight(anchorX + lx, anchorZ + lz);
        if (groundY < WATER_Y - 0.12) {
          submergedCount += 1;
          expect(ly).toBeCloseTo(Math.min(WATER_Y - 0.12, groundY + 0.18), 3);
        } else {
          expect(ly).toBeCloseTo(groundY - 0.35, 3);
        }
      }
      expect(submergedCount).toBeGreaterThan(80);
    }

    // Small swim (< 2m) reuses draped vertices without re-uploading buffer
    world.sync({ ...baseSnap, player: { ...underwaterPlayer, x: 0.8, z: -93.4 } }, 1.2);
    expect(updateSpy).toHaveBeenCalledTimes(1);

    // Larger swim (> 2m) triggers in-place re-drape
    world.sync({ ...baseSnap, player: { ...underwaterPlayer, x: 3.5, z: -93.4 } }, 1.5);
    expect(updateSpy).toHaveBeenCalledTimes(2);

    // Rising breath bubbles anchor at camera eye height and lie 1.6–4.5m forward of camera facing
    const eyeY = Math.max(
      sampleTerrainHeight(3.5, -93.4) + 0.35,
      underwaterPlayer.y + PLAYER_EYE_HEIGHT,
    );
    expect(bubblesRoot?.position.y).toBeCloseTo(eyeY, 3);
    const bubbleMatrices = bubblesMesh.thinInstanceGetWorldMatrices();
    expect(bubbleMatrices).toHaveLength(18);
    const cosPitch = Math.cos(underwaterPlayer.pitch);
    const fwdX = Math.sin(underwaterPlayer.yaw) * cosPitch;
    const fwdZ = Math.cos(underwaterPlayer.yaw) * cosPitch;
    for (const mat of bubbleMatrices) {
      const m = mat.m;
      const bx = m[12] ?? 0;
      const by = m[13] ?? 0;
      const bz = m[14] ?? 0;
      const forwardDist = bx * fwdX + bz * fwdZ;
      expect(forwardDist).toBeGreaterThanOrEqual(1.5);
      expect(forwardDist).toBeLessThanOrEqual(4.6);
      expect(eyeY + by).toBeLessThanOrEqual(WATER_Y - 0.07);
    }

    updateSpy.mockRestore();
    world.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
    expect(scene.textures).toHaveLength(0);
    expect(scene.environmentTexture).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it("aligns modular placement ghost rotation to exact snapped foundation/edge yaw and tracks placementYawOffset", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new ArkModelCatalog(scene);
    const world = new ArkWorldBuilder(scene, catalog);
    const baseSnap = createTestSnapshot({ timeMinutes: 600 });

    const foundationYaw = 0.65;
    const fx = 0;
    const fz = -56;
    const foundation = makeStructure("st-found-1", "foundation", fx, fz, {
      tier: "wood",
      yaw: foundationYaw,
    });
    const ghostRoot = scene.getTransformNodeByName("ark-placement-ghost-root");
    expect(ghostRoot).not.toBeNull();

    const cos = Math.cos(foundationYaw);
    const sin = Math.sin(foundationYaw);
    const half = SNAP_GRID_SIZE * 0.5;

    // 1. Wall snapped to East edge of rotated foundation aligns to foundationYaw + PI/2 regardless of player yaw
    const eastX = fx + half * cos;
    const eastZ = fz - half * sin;
    world.sync(
      {
        ...baseSnap,
        structures: [foundation],
        player: {
          ...baseSnap.player,
          yaw: 2.1,
          placementKind: "wall",
          placementPos: { x: eastX, y: foundation.y, z: eastZ },
          placementValid: true,
          placementSnapped: true,
          placementYawOffset: 0.4,
        },
      },
      0.5,
    );
    const expectedEastYaw = Math.atan2(
      Math.sin(foundationYaw + Math.PI / 2),
      Math.cos(foundationYaw + Math.PI / 2),
    );
    expect(ghostRoot?.rotation.y).toBeCloseTo(expectedEastYaw, 4);

    // 2. Doorframe snapped to North edge of rotated foundation aligns flush to foundationYaw
    const northX = fx + half * sin;
    const northZ = fz + half * cos;
    world.sync(
      {
        ...baseSnap,
        structures: [foundation],
        player: {
          ...baseSnap.player,
          yaw: -1.4,
          placementKind: "doorframe",
          placementPos: { x: northX, y: foundation.y, z: northZ },
          placementValid: true,
          placementSnapped: true,
          placementYawOffset: 0,
        },
      },
      0.7,
    );
    expect(ghostRoot?.rotation.y).toBeCloseTo(foundationYaw, 4);

    // 3. Roof snapped atop foundation aligns to foundationYaw
    world.sync(
      {
        ...baseSnap,
        structures: [foundation],
        player: {
          ...baseSnap.player,
          yaw: 1.9,
          placementKind: "roof",
          placementPos: { x: fx, y: foundation.y + 2.8, z: fz },
          placementValid: true,
          placementSnapped: true,
          placementYawOffset: 0.3,
        },
      },
      0.9,
    );
    expect(ghostRoot?.rotation.y).toBeCloseTo(foundationYaw, 4);

    // 4. Non-modular structure tracks player.yaw + PI + placementYawOffset when rotated
    world.sync(
      {
        ...baseSnap,
        structures: [foundation],
        player: {
          ...baseSnap.player,
          yaw: 0.5,
          placementKind: "wood-shelter",
          placementPos: { x: 8, y: sampleTerrainHeight(8, -56), z: -56 },
          placementValid: true,
          placementSnapped: false,
          placementYawOffset: 0.75,
        },
      },
      1.1,
    );
    expect(ghostRoot?.rotation.y).toBeCloseTo(0.5 + Math.PI + 0.75, 4);

    world.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
    expect(scene.textures).toHaveLength(0);
    expect(scene.environmentTexture).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it("renders softly shaded cumulus clouds with night alpha dimming and excludes Artifact Cave corridor from grass tufts", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new ArkModelCatalog(scene);
    const world = new ArkWorldBuilder(scene, catalog);
    const baseSnap = createTestSnapshot({ timeMinutes: 780 });

    // 1. Cumulus clouds use soft vertex-shaded lighting (<=2 lights), alpha 0.85 daytime -> 0.44 night
    const cloudMesh = scene.getMeshByName("ark-clouds");
    const cloudMat = scene.getMaterialByName("ark-cloud-mat") as StandardMaterial | null;
    expect(cloudMesh).toBeInstanceOf(Mesh);
    expect(cloudMat).toBeInstanceOf(StandardMaterial);
    expect(cloudMat?.disableLighting).toBe(false);
    expect(cloudMat?.maxSimultaneousLights).toBeLessThanOrEqual(2);
    const cloudColors = cloudMesh instanceof Mesh ? cloudMesh.getVerticesData("color") : null;
    expect(cloudColors).not.toBeNull();

    world.sync({ ...baseSnap, timeMinutes: 780 }, 0.2);
    expect(cloudMat?.alpha).toBeCloseTo(0.85, 2);
    expect(cloudMat?.alpha ?? 1).toBeLessThan(0.95);

    world.sync({ ...baseSnap, timeMinutes: 1350 }, 0.4);
    expect(cloudMat?.alpha).toBeCloseTo(0.44, 2);

    // 2. Zero grass tufts spawn inside the 9.0m Artifact Cave entrance-to-pedestal corridor
    const grassMesh = scene.getMeshByName("ark-grass-tufts");
    expect(grassMesh).toBeInstanceOf(Mesh);
    if (grassMesh instanceof Mesh) {
      const matrices = grassMesh.thinInstanceGetWorldMatrices();
      expect(matrices.length).toBeGreaterThanOrEqual(200);
      const ex = ARTIFACT_CAVE_SPEC.entranceX;
      const ez = ARTIFACT_CAVE_SPEC.entranceZ;
      const dx = ARTIFACT_CAVE_SPEC.pedestalX - ex;
      const dz = ARTIFACT_CAVE_SPEC.pedestalZ - ez;
      const lenSq = dx * dx + dz * dz || 1;
      for (const mat of matrices) {
        const tx = mat.m[12] ?? 0;
        const tz = mat.m[14] ?? 0;
        const tSeg = Math.max(0, Math.min(1, ((tx - ex) * dx + (tz - ez) * dz) / lenSq));
        const dist = Math.hypot(tx - (ex + dx * tSeg), tz - (ez + dz * tSeg));
        expect(dist).toBeGreaterThanOrEqual(9.0);
      }
    }

    // 3. Strictly <= 4 active lights and clean zero-leak disposal
    expect(world.getActiveLightCount()).toBeLessThanOrEqual(4);
    world.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
    expect(scene.textures).toHaveLength(0);
    expect(scene.environmentTexture).toBeNull();
    scene.dispose();
    engine.dispose();
  });
});
