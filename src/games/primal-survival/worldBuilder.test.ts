import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { Constants } from "@babylonjs/core/Engines/constants";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { MaterialDefines } from "@babylonjs/core/Materials/materialDefines";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import { Material } from "@babylonjs/core/Materials/material";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import type { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer";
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
import { PrimalModelCatalog } from "./modelCatalog.ts";
import type {
  PrimalSnapshot,
  FieldJournalSnapshot,
  ResourceId,
  ResourceNodeSnapshot,
  StructureKind,
  StructureSnapshot,
  StructureTier,
  WeatherKind,
} from "./types.ts";
import {
  computeAmbientOcclusionRange,
  computeSkyDomeBlend,
  FarHazeState,
  PrimalFarHazePlugin,
  PrimalObeliskGlowPlugin,
  PrimalOceanPlugin,
  PrimalSkyHazePlugin,
  PrimalTerrainSplatPlugin,
  PrimalWorldBuilder,
} from "./worldBuilder.ts";
import {
  ARTIFACT_CAVE_SPEC,
  FIELD_JOURNALS,
  generateInitialResourceNodes,
  sampleTerrainHeight,
} from "./worldData.ts";

/** Every texture except Babylon's lookup table that all PBR materials share and the scene itself owns. */
function worldTextures(scene: Scene): BaseTexture[] {
  return scene.textures.filter((t) => t !== scene.environmentBRDFTexture);
}

function getPbrMaterial(scene: Scene, name: string): PBRMaterial {
  const mat = scene.getMaterialByName(name);
  if (!(mat instanceof PBRMaterial)) {
    throw new Error(`Expected ${name} to be a PBRMaterial`);
  }
  return mat;
}

function getOceanPlugin(scene: Scene): PrimalOceanPlugin {
  const plugin = scene
    .getMeshByName("primal-ocean-water")
    ?.material?.pluginManager?.getPlugin("PrimalOcean");
  if (!(plugin instanceof PrimalOceanPlugin)) {
    throw new Error("Expected the ocean material to carry PrimalOceanPlugin");
  }
  return plugin;
}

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

function makeFieldJournals(discoveredIds: ReadonlySet<string> = new Set()): FieldJournalSnapshot[] {
  return FIELD_JOURNALS.map((spec) => ({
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

function createTestSnapshot(overrides: Partial<PrimalSnapshot> = {}): PrimalSnapshot {
  const spawnY = sampleTerrainHeight(PLAYER_SPAWN.x, PLAYER_SPAWN.z);
  const cavePedestalY = sampleTerrainHeight(
    ARTIFACT_CAVE_SPEC.pedestalX,
    ARTIFACT_CAVE_SPEC.pedestalZ,
  );
  return {
    worldRevision: 1,
    mode: "playing",
    activeOverlay: "none",
    codexTab: "craft",
    codexSelection: 0,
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
      blueprintPoints: 6,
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
    unlockedBlueprints: ["stone-pick", "torch", "campfire"],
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
    fieldJournals: makeFieldJournals(),
    activeJournalBanner: null,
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

function withWeather(snapshot: PrimalSnapshot, weather: WeatherKind): PrimalSnapshot {
  return { ...snapshot, weather };
}

describe("PrimalWorldBuilder", () => {
  it("constructs IBL, ACES Filmic tone mapping, shadow-receiving terrain, billboard clouds, Artifact Cave, steady 4-light firelight, and pointLightToggleGeneration", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new PrimalModelCatalog(scene);
    const world = new PrimalWorldBuilder(scene, catalog);
    const baseSnap = createTestSnapshot();

    // Procedural IBL is created and attached to scene
    expect(scene.environmentTexture).not.toBeNull();
    expect(scene.environmentIntensity).toBeGreaterThan(0.5);

    // ACES Filmic tone mapping + vignette configured on scene.imageProcessingConfiguration (DefaultRenderingPipeline & SSAO2 skipped safely in NullEngine)
    const ip = scene.imageProcessingConfiguration;
    expect(ip.toneMappingEnabled).toBe(true);
    expect(ip.toneMappingType).toBe(ImageProcessingConfiguration.TONEMAPPING_ACES);
    expect(ip.contrast).toBeCloseTo(1.14, 2);
    expect(ip.exposure).toBeCloseTo(1.28, 2);
    expect(ip.vignetteEnabled).toBe(true);
    expect(ip.vignetteWeight).toBeCloseTo(1.15, 2);
    expect(ip.vignetteStretch).toBeCloseTo(0.3, 2);
    expect(world.hasSsaoPipeline()).toBe(false);
    expect(world.hasRenderingPipeline()).toBe(false);
    const pipeCfg = world.getRenderingPipelineConfig();
    expect(pipeCfg.bloomThreshold).toBeCloseTo(0.66, 2);
    expect(pipeCfg.bloomWeight).toBeCloseTo(0.44, 2);
    expect(pipeCfg.bloomKernel).toBe(64);
    expect(pipeCfg.bloomScale).toBeCloseTo(0.25, 2);
    expect(pipeCfg.fxaaEnabled).toBe(true);
    expect(pipeCfg.vignetteEnabled).toBe(true);
    expect(pipeCfg.vignetteWeight).toBeCloseTo(1.15, 2);
    expect(pipeCfg.vignetteStretch).toBeCloseTo(0.3, 2);

    // ShadowGenerator safely skipped in headless NullEngine, while add/removeShadowCaster remain safe no-ops
    expect(world.hasShadowGenerator()).toBe(false);
    const casterBox = CreateBox("test-caster", { size: 1 }, scene);
    world.addShadowCaster(casterBox);
    world.addShadowCaster(casterBox);
    world.removeShadowCaster(casterBox);
    world.removeShadowCaster(casterBox);
    casterBox.dispose();

    // Terrain mesh is indexed (97x97 = 9,409 verts), world-matrix frozen, textured + normal/specular mapped, receives shadows, and stays unfrozen (4-light)
    const terrain = scene.getMeshByName("primal-island-terrain");
    expect(terrain).toBeInstanceOf(Mesh);
    expect(terrain instanceof Mesh ? terrain.isUnIndexed : true).toBe(false);
    expect(terrain instanceof Mesh ? terrain.getTotalVertices() : 0).toBe(9409);
    expect(terrain instanceof Mesh ? terrain.getTotalIndices() : 0).toBe(55296);
    expect(terrain?.isWorldMatrixFrozen).toBe(true);
    expect(terrain?.receiveShadows).toBe(true);
    // Seabed shares terrainMat and keeps receiveShadows=true so it reuses the same splat shader
    const seabed = scene.getMeshByName("primal-seabed");
    expect(seabed?.receiveShadows).toBe(true);
    const terrainMat = getPbrMaterial(scene, "primal-terrain-mat");
    expect(terrain?.material).toBe(terrainMat);
    expect(terrainMat.albedoTexture).not.toBeNull();
    expect(terrainMat.bumpTexture).not.toBeNull();
    expect(terrainMat.bumpTexture?.level).toBeCloseTo(0.62, 2);
    expect(terrainMat.metallic).toBe(0);
    expect(terrainMat.roughness ?? 0).toBeGreaterThan(0.9);
    expect(terrainMat.maxSimultaneousLights).toBe(4);
    expect(terrainMat.isFrozen).toBe(false);

    // Single-mesh distance-filtered ThinInstance ground cover (smooth rounded 80-tri pebbles/shells, ~2,200-anchor meadow grass, driftwood), dual-layer sky dome (ZERO flat cloud cards!), sun corona, starfield (160)
    const pebbles = scene.getMeshByName("primal-beach-pebbles");
    const grassMesh = scene.getMeshByName("primal-grass-tufts");
    const driftwood = scene.getMeshByName("primal-beach-driftwood");
    const skyBase = scene.getMeshByName("primal-sky-dome-base");
    const skyBlend = scene.getMeshByName("primal-sky-dome-blend");
    const sunCorona = scene.getMeshByName("primal-sun-corona");
    const starfield = scene.getMeshByName("primal-starfield");
    expect(scene.getMeshByName("primal-clouds")).toBeNull();
    expect(skyBase).toBeInstanceOf(Mesh);
    expect(skyBlend).toBeInstanceOf(Mesh);
    expect(skyBase?.infiniteDistance).toBe(true);
    expect(skyBlend?.infiniteDistance).toBe(true);
    expect(pebbles instanceof Mesh ? pebbles.thinInstanceCount : 0).toBeGreaterThanOrEqual(150);
    expect(pebbles instanceof Mesh ? pebbles.getTotalIndices() / 3 : 0).toBe(80);
    expect(grassMesh).toBeInstanceOf(Mesh);
    for (const q of ["nw", "ne", "sw", "se"]) {
      expect(scene.getMeshByName(`primal-grass-tufts-${q}`)).toBeNull();
    }
    expect(world.getTotalGrassTuftAnchorCount()).toBeGreaterThanOrEqual(6000);
    expect(grassMesh instanceof Mesh ? grassMesh.thinInstanceCount : 0).toBeGreaterThanOrEqual(
      1200,
    );
    expect(grassMesh instanceof Mesh ? grassMesh.thinInstanceCount : 0).toBeLessThan(6401);
    expect(driftwood instanceof Mesh ? driftwood.thinInstanceCount : 0).toBeGreaterThanOrEqual(15);
    expect(sunCorona).toBeInstanceOf(Mesh);
    expect(starfield instanceof Mesh ? starfield.thinInstanceCount : 0).toBe(160);
    expect(starfield instanceof Mesh ? starfield.getTotalIndices() / 3 : 999).toBeLessThanOrEqual(
      12,
    );
    expect(pebbles?.isWorldMatrixFrozen).toBe(true);
    expect(pebbles?.alwaysSelectAsActiveMesh).toBe(false);
    expect(driftwood?.isWorldMatrixFrozen).toBe(true);
    expect(driftwood?.alwaysSelectAsActiveMesh).toBe(false);
    expect(grassMesh?.isWorldMatrixFrozen).toBe(true);
    expect(grassMesh?.alwaysSelectAsActiveMesh).toBe(false);
    expect(grassMesh?.getVerticesData("color")).not.toBeNull();
    // Each 4-quad crossed star meadow grass clump has 16 vertices (8 triangles)
    expect(grassMesh instanceof Mesh ? grassMesh.getTotalVertices() : 0).toBe(16);
    expect(grassMesh instanceof Mesh ? grassMesh.getTotalIndices() / 3 : 0).toBe(8);

    // Artifact Cave shell, crystals, pedestal & floating crystal exist
    expect(scene.getMeshByName("primal-artifact-cave-shell")?.isWorldMatrixFrozen).toBe(true);
    expect(scene.getMeshByName("primal-artifact-cave-crystals")?.isWorldMatrixFrozen).toBe(true);
    expect(scene.getMeshByName("primal-artifact-cave-pedestal")?.isWorldMatrixFrozen).toBe(true);
    expect(scene.getMeshByName("primal-artifact-cave-crystal")).not.toBeNull();

    // Death Cache backpack exists beneath green Death Beacon
    expect(scene.getMeshByName("primal-death-backpack")).not.toBeNull();
    expect(scene.getMeshByName("primal-death-backpack-buckles")).not.toBeNull();

    // Distant Obelisks & shoreline foam
    expect(scene.getMeshByName("primal-distant-obelisk-red")?.isWorldMatrixFrozen).toBe(true);
    expect(scene.getMeshByName("primal-distant-obelisk-blue")?.isWorldMatrixFrozen).toBe(true);
    const ocean = scene.getMeshByName("primal-ocean-water");
    const foam = scene.getMeshByName("primal-shore-foam");
    expect(foam?.alphaIndex).toBe(2);
    expect(foam?.alphaIndex).toBeGreaterThan(ocean?.alphaIndex ?? 0);
    expect((foam?.material as StandardMaterial | null)?.zOffset).toBe(-3);
    const foamPositions = foam instanceof Mesh ? foam.getVerticesData("position") : null;
    expect(foamPositions).not.toBeNull();
    if (foamPositions) {
      const rIn = Math.hypot(foamPositions[0] ?? 0, foamPositions[2] ?? 0);
      const rOut = Math.hypot(foamPositions[3] ?? 0, foamPositions[5] ?? 0);
      expect(rOut - rIn).toBeCloseTo(5.3, 1);
      expect(foamPositions[4]).toBeCloseTo(WATER_Y + 0.085, 4);
    }

    // Batched HDR campfire ember spark billboards (14), billboarded smoke & instanced soaring Pteranodons
    const embersMesh = scene.getMeshByName("primal-campfire-embers");
    expect(embersMesh instanceof Mesh ? embersMesh.thinInstanceCount : 0).toBe(14);
    expect(scene.getMeshByName("primal-campfire-smoke-0")).toBeInstanceOf(InstancedMesh);
    expect(scene.getMeshByName("primal-ptera-body-0")).toBeInstanceOf(InstancedMesh);

    // Steady 4-light rig: all 4 lights stay permanently enabled (intensity = 0 when inactive -> zero shader recompile!)
    const hemiLight = scene.getLightByName("primal-hemi");
    const sunLight = scene.getLightByName("primal-sun");
    const campLight = scene.getLightByName("primal-campfire-light") as PointLight | null;
    const torchLight = scene.getLightByName("primal-torch-light") as PointLight | null;
    expect(world.getActiveLightCount()).toBe(4);
    expect(campLight?.isEnabled()).toBe(true);
    expect(torchLight?.isEnabled()).toBe(true);
    expect(campLight?.intensity).toBe(0);
    expect(torchLight?.intensity).toBe(0);
    expect(world.isCampfireLightEnabled()).toBe(false);
    expect(world.isTorchLightEnabled()).toBe(false);
    expect(world.getPointLightToggleGeneration()).toBe(0);

    // Spy on setEnabled across all 4 lights to guarantee ZERO mid-frame light enable/disable toggles
    const hemiToggleSpy = hemiLight ? vi.spyOn(hemiLight, "setEnabled") : null;
    const sunToggleSpy = sunLight ? vi.spyOn(sunLight, "setEnabled") : null;
    const campToggleSpy = campLight ? vi.spyOn(campLight, "setEnabled") : null;
    const torchToggleSpy = torchLight ? vi.spyOn(torchLight, "setEnabled") : null;

    // Sync initial nodes (per-type cull radii: distant Highland metal nodes > 66m culled from South Beach; coastal pearls nearby active)
    world.sync(baseSnap, 0.5);
    expect(world.getResourceNodeCount()).toBeGreaterThan(100);
    const metalRock = scene.getMeshByName("primal-metal-node-rock-proto");
    const pearlCore = scene.getMeshByName("primal-silica-pearl-core-proto");
    expect(metalRock instanceof Mesh ? metalRock.thinInstanceCount : -1).toBe(0);
    expect(pearlCore instanceof Mesh ? pearlCore.thinInstanceCount : 0).toBeGreaterThanOrEqual(4);
    // Moving to Highland Ridge brings gold-veined metal nodes inside their 66m cull radius
    world.sync({ ...baseSnap, player: { ...baseSnap.player, x: 0, y: 10, z: 34 } }, 0.75);
    expect(metalRock instanceof Mesh ? metalRock.thinInstanceCount : 0).toBeGreaterThanOrEqual(5);
    world.sync(baseSnap, 0.9);

    // Day-Night cycle (deep moody night ambient so campfire/torch stand out dramatically)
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
    expect(hemiLight?.intensity ?? 1).toBeLessThanOrEqual(0.22);

    // Night Campfire drives warm golden-amber firelight (range 28, intensity <= 3.3) with ZERO setEnabled toggle
    const nightCampSnap: PrimalSnapshot = {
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
    expect(world.getActiveLightCount()).toBe(4);
    expect(world.getPointLightToggleGeneration()).toBe(1);
    expect(campLight?.range).toBeCloseTo(28, 2);
    expect(campLight?.intensity).toBeGreaterThanOrEqual(2.55);
    expect(campLight?.intensity).toBeLessThanOrEqual(3.3);
    expect(scene.getTransformNodeByName("primal-campfire-particles-root")?.isEnabled()).toBe(true);

    // Equipping Torch at night raises torchLight intensity (range 20, <= 1.90) with ZERO setEnabled toggle
    const nightTorchSnap: PrimalSnapshot = {
      ...nightCampSnap,
      player: { ...nightCampSnap.player, selectedSlot: 4 },
    };
    world.sync(nightTorchSnap, 3.5);
    expect(world.isTorchLightEnabled()).toBe(true);
    expect(world.getActiveLightCount()).toBe(4);
    expect(world.getPointLightToggleGeneration()).toBe(2);
    expect(torchLight?.range).toBeCloseTo(20, 2);
    expect(torchLight?.intensity).toBeGreaterThanOrEqual(1.4);
    expect(torchLight?.intensity).toBeLessThanOrEqual(1.9);

    // Sweep multiple flicker phases at night to guarantee firelight NEVER exceeds caps (3.3 / 1.90)
    for (let step = 0; step < 25; step += 1) {
      world.sync(nightTorchSnap, 3.6 + step * 0.13);
      expect(campLight?.intensity ?? 0).toBeLessThanOrEqual(3.3);
      expect(torchLight?.intensity ?? 0).toBeLessThanOrEqual(1.9);
    }

    // Midday sunlight attenuates campfireLight & torchLight gently
    world.sync({ ...nightTorchSnap, timeMinutes: 780 }, 7.0);
    expect(campLight?.intensity).toBeLessThanOrEqual(1.0);
    expect(torchLight?.intensity).toBeLessThanOrEqual(0.5);

    // Move far away & unequip torch -> intensities drop to 0 while all 4 lights remain permanently enabled
    world.sync(
      {
        ...nightCampSnap,
        player: { ...nightCampSnap.player, x: 0, y: 14.5, z: 60, selectedSlot: 0 },
      },
      7.5,
    );
    expect(world.isCampfireLightEnabled()).toBe(false);
    expect(world.isTorchLightEnabled()).toBe(false);
    expect(campLight?.intensity).toBe(0);
    expect(torchLight?.intensity).toBe(0);
    expect(world.getActiveLightCount()).toBe(4);
    expect(world.getPointLightToggleGeneration()).toBe(4);

    // Rainstorm lightning flash drives sunLight/hemiLight intensity without toggling setEnabled or adding a 5th light
    world.sync(withWeather(baseSnap, "rain"), 0.06);
    expect(world.getActiveLightCount()).toBe(4);
    expect(scene.lights).toHaveLength(4);
    expect(hemiToggleSpy).not.toHaveBeenCalled();
    expect(sunToggleSpy).not.toHaveBeenCalled();
    expect(campToggleSpy).not.toHaveBeenCalled();
    expect(torchToggleSpy).not.toHaveBeenCalled();

    // Death beacon + backpack & Artifact Cave respawn toggle
    world.sync(
      {
        ...baseSnap,
        deathBeacon: { x: 4, y: 2, z: -60, active: true, remainingSeconds: 590 },
        artifactCave: { ...baseSnap.artifactCave, artifactReady: false, respawnRemaining: 80 },
      },
      8.0,
    );
    expect(scene.getTransformNodeByName("primal-death-beacon-root")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("primal-artifact-cave-crystal")?.isEnabled()).toBe(false);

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

  it("handles underwater fog/caustics/bubbles, rain lightning & wet terrain, modular structures + door pivot, stations, Field Journals & all 11 ghosts", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new PrimalModelCatalog(scene);
    const world = new PrimalWorldBuilder(scene, catalog);
    const baseSnap = createTestSnapshot({ timeMinutes: 780 });

    world.sync(withWeather(baseSnap, "clear"), 1.0);
    const rainRoot = scene.getTransformNodeByName("primal-rain-root");
    const terrainMat = getPbrMaterial(scene, "primal-terrain-mat");
    const ocean = getOceanPlugin(scene);
    const foamMesh = scene.getMeshByName("primal-shore-foam");
    const waterMat = scene.getMeshByName("primal-ocean-water")?.material as StandardMaterial;
    const clearFogEnd = scene.fogEnd;
    const clearEnv = scene.environmentIntensity;
    expect(rainRoot?.isEnabled()).toBe(false);
    expect(terrainMat.albedoColor.r).toBeCloseTo(1, 3);

    // Rainstorm enables rain, darkens wet terrain, and triggers lightning flash on storm cycle peak
    world.sync(withWeather(baseSnap, "rain"), 0.06);
    expect(rainRoot?.isEnabled()).toBe(true);
    expect(scene.fogEnd).toBeLessThan(clearFogEnd);
    expect(scene.environmentIntensity).toBeLessThan(clearEnv);
    expect(terrainMat.albedoColor.r).toBeLessThan(0.85);
    const flashSkyR = scene.clearColor.r;

    // Between lightning flashes sky returns darker storm slate
    world.sync(withWeather(baseSnap, "rain"), 2.0);
    expect(scene.clearColor.r).toBeLessThan(flashSkyR);

    // Dense fog (day & night) restores dry terrain
    world.sync(withWeather(baseSnap, "fog"), 3.0);
    expect(rainRoot?.isEnabled()).toBe(false);
    expect(scene.fogStart).toBe(12);
    expect(scene.fogEnd).toBe(74);
    expect(terrainMat.albedoColor.r).toBeCloseTo(1, 3);
    world.sync(withWeather({ ...baseSnap, timeMinutes: 1350 }, "fog"), 3.5);
    expect(scene.fogEnd).toBe(74);

    // Underwater immersion: teal-cobalt fog, caustics, bubbles, Snell ocean underside, rain & torch disabled
    const underwaterSnap: PrimalSnapshot = {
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
    expect(scene.fogStart).toBe(3);
    expect(scene.fogEnd).toBe(44);
    expect(waterMat.backFaceCulling).toBe(false);
    expect(ocean.isUnderwater()).toBe(true);
    expect(ocean.getFogEnd()).toBe(44);
    expect(foamMesh?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("primal-underwater-bubbles-root")?.isEnabled()).toBe(true);

    // Surfacing cleanly restores surface atmosphere & water back-face culling
    world.sync(baseSnap, 4.5);
    expect(world.isUnderwaterVisualActive()).toBe(false);
    expect(waterMat.backFaceCulling).toBe(true);
    expect(ocean.isUnderwater()).toBe(false);
    expect(foamMesh?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("primal-underwater-bubbles-root")?.isEnabled()).toBe(false);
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
    expect(scene.getMeshByName("primal-fire-pool-st-camp")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("primal-fb-forge-ember-st-forge")?.isEnabled()).toBe(true);
    const doorPivot = scene.getTransformNodeByName("primal-mod-door-pivot-st-door");
    expect(doorPivot).not.toBeNull();
    expect(doorPivot?.rotation.y).toBeCloseTo(0, 4);

    // Open modular door -> doorPivot smoothly swings open toward -1.48 rad
    const withDoorOpen = allStructures.map((s) =>
      s.id === "st-door" ? { ...s, doorOpen: true } : s,
    );
    world.sync({ ...baseSnap, structures: withDoorOpen }, 5.2);
    expect(doorPivot?.rotation.y).toBeLessThan(-0.2);

    // Field Journals: 5 ruin chests start with active cyan aura; discovering note disables aura
    const firstNote = baseSnap.fieldJournals[0];
    expect(firstNote).toBeDefined();
    if (firstNote) {
      expect(scene.getMeshByName(`primal-note-aura-${firstNote.id}`)?.isEnabled()).toBe(true);
      world.sync(
        {
          ...baseSnap,
          structures: allStructures,
          fieldJournals: makeFieldJournals(new Set([firstNote.id])),
        },
        5.5,
      );
      expect(scene.getMeshByName(`primal-note-aura-${firstNote.id}`)?.isEnabled()).toBe(false);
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
    expect(scene.getMeshByName("primal-fire-pool-st-camp")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("primal-fb-forge-ember-st-forge")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("primal-mod-door-pivot-st-door")).toBeNull();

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
    expect(scene.getMeshByName("primal-beacon-beam-beacon-pad-1")?.material?.name).toBe(
      "primal-beacon-green",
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
    expect(scene.getMeshByName("primal-beacon-beam-beacon-pad-1")?.material?.name).toBe(
      "primal-beacon-gold",
    );

    // Placement Ghost across all 11 StructureKinds + snapped cyan vs valid green vs invalid red tinting
    const ghostRoot = scene.getTransformNodeByName("primal-placement-ghost-root");
    const ghostMat = scene.getMaterialByName("primal-placement-ghost-mat") as StandardMaterial;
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
    expect(worldTextures(scene)).toHaveLength(0);
    expect(scene.environmentTexture).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it("upgrades compiled .glb models (wood-shelter, stations, field-journal, foliage), shakes metal/pearl/palm nodes, and disposes cleanly", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const loader = createMockLoader();
    const catalog = new PrimalModelCatalog(scene, { loader });
    const world = new PrimalWorldBuilder(scene, catalog);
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
      expect(catalog.isReady()).toBe(true);
    });

    world.rebuildFromModels();
    world.sync(baseSnap, 2.0);
    expect(world.getStructureCount()).toBe(7);

    // Dead procedural fallback materials are purged once all 35 .glb models finish loading
    expect(scene.materials.length).toBeLessThan(materialCountBeforeUpgrade - 10);
    expect(scene.getMaterialByName("primal-palm-fb-trunk")).toBeNull();
    expect(scene.getMaterialByName("primal-boulder-mat")).toBeNull();
    expect(scene.getMaterialByName("primal-camp-fb-stone")).toBeNull();
    expect(scene.getMaterialByName("primal-hut-fb-thatch")).toBeNull();
    expect(scene.getMaterialByName("primal-storage-box-wood")).toBeNull();
    expect(scene.getMaterialByName("primal-station-fb-stone")).toBeNull();
    expect(scene.getMaterialByName("primal-note-fb-stone")).toBeNull();
    expect(scene.getMaterialByName("primal-beacon-fb-hull")).toBeNull();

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
        (n) => n.name.startsWith("primal-shaker-") && n.isEnabled(),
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
        scene.getMeshByName("primal-prop-shadows") instanceof Mesh
          ? (scene.getMeshByName("primal-prop-shadows") as Mesh).thinInstanceCount
          : 0;
      world.sync(
        {
          ...baseSnap,
          nodes: baseSnap.nodes.map((n) => (n.id === palmNode.id ? { ...n, depleted: true } : n)),
        },
        2.75,
      );
      const shadowsAfter =
        scene.getMeshByName("primal-prop-shadows") instanceof Mesh
          ? (scene.getMeshByName("primal-prop-shadows") as Mesh).thinInstanceCount
          : 0;
      expect(shadowsAfter).toBe(shadowsBefore - 1);
    }

    world.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
    expect(worldTextures(scene)).toHaveLength(0);
    expect(scene.environmentTexture).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it("sets fogEnabled = false on sunMat and moonMat BEFORE freeze(), avoids redundant disc setEnabled() calls, and disposes cleanly", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new PrimalModelCatalog(scene);

    const fogAtFreeze = new Map<string, boolean>();
    const origFreeze = Reflect.get(StandardMaterial.prototype, "freeze");
    const freezeSpy = vi.spyOn(StandardMaterial.prototype, "freeze").mockImplementation(function (
      this: StandardMaterial,
    ) {
      if (this.name === "primal-sun-disc-mat" || this.name === "primal-moon-disc-mat") {
        fogAtFreeze.set(this.name, this.fogEnabled);
      }
      origFreeze.call(this);
    });

    const world = new PrimalWorldBuilder(scene, catalog);
    freezeSpy.mockRestore();

    expect(fogAtFreeze.get("primal-sun-disc-mat")).toBe(false);
    expect(fogAtFreeze.get("primal-moon-disc-mat")).toBe(false);

    const sunDisc = scene.getMeshByName("primal-sun-disc");
    const moonDisc = scene.getMeshByName("primal-moon-disc");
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
    expect(worldTextures(scene)).toHaveLength(0);
    expect(scene.environmentTexture).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it("tunes high-contrast daytime directional lighting, excludes island-wide ThinInstance foliage/rock shadow casters, and filters dynamic casters within 50m", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new PrimalModelCatalog(scene);
    const world = new PrimalWorldBuilder(scene, catalog);
    const baseSnap = createTestSnapshot({ timeMinutes: 510 });

    const hemi = scene.getLightByName("primal-hemi");
    const sun = scene.getLightByName("primal-sun");
    expect(hemi).toBeInstanceOf(HemisphericLight);
    expect(sun).toBeInstanceOf(DirectionalLight);

    // Morning, noon, sunset & night sunlit lighting: warm sandy bounce (hemi 0.48–0.52), bright sunlit highlights (sun 3.35–3.45), aerial perspective fog & tight +-42m frustum
    world.sync(baseSnap, 0.1);
    expect(hemi?.intensity).toBeCloseTo(0.48, 2);
    expect(sun?.intensity).toBeCloseTo(3.35, 2);
    if (hemi instanceof HemisphericLight) {
      expect(hemi.groundColor.r).toBeCloseTo(0.47, 2);
      expect(hemi.groundColor.g).toBeCloseTo(0.42, 2);
      expect(hemi.groundColor.b).toBeCloseTo(0.3, 2);
    }
    expect(scene.fogStart).toBeCloseTo(74, 1);
    expect(scene.fogEnd).toBeCloseTo(330, 1);
    if (sun instanceof DirectionalLight) {
      expect(sun.shadowOrthoScale).toBeCloseTo(0.12, 3);
      expect(sun.orthoLeft).toBe(-42);
      expect(sun.orthoRight).toBe(42);
    }

    world.sync({ ...baseSnap, timeMinutes: 780 }, 0.2);
    expect(hemi?.intensity).toBeCloseTo(0.52, 2);
    expect(sun?.intensity).toBeCloseTo(3.45, 2);
    expect(scene.fogStart).toBeCloseTo(78, 1);
    expect(scene.fogEnd).toBeCloseTo(340, 1);

    world.sync({ ...baseSnap, timeMinutes: 1095 }, 0.25);
    expect(hemi?.intensity).toBeCloseTo(0.46, 2);
    expect(sun?.intensity).toBeCloseTo(3.1, 2);

    world.sync({ ...baseSnap, timeMinutes: 1230 }, 0.3);
    expect(hemi?.intensity).toBeCloseTo(0.2, 2);
    world.sync(baseSnap, 0.35);

    // Island-wide ThinInstance resource batches (palms, jungle trees, boulders, bushes) do NOT duplicate into directional shadow map
    expect(world.getStaticShadowCasterCount()).toBe(0);

    // Placed structures (shelter, modular walls/roofs, stations) register 1 primary hull caster each within 32m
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
    expect(structCasterCount).toBe(5);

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
    expect(worldTextures(scene)).toHaveLength(0);
    expect(scene.environmentTexture).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it("needs no caustics overlay mesh over the seabed and places pearlescent breath bubbles forward of camera eye", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new PrimalModelCatalog(scene);
    const world = new PrimalWorldBuilder(scene, catalog);
    const baseSnap = createTestSnapshot({ timeMinutes: 660 });

    const bubblesRoot = scene.getTransformNodeByName("primal-underwater-bubbles-root");
    const bubblesMesh = scene.getMeshByName("primal-underwater-bubbles");
    const bubblesMat = scene.getMaterialByName("primal-underwater-bubble-mat") as StandardMaterial;

    // Caustics are projected inside the terrain shader, so no overlay mesh or material is drawn
    expect(scene.getMeshByName("primal-underwater-caustics")).toBeNull();
    expect(scene.getMaterialByName("primal-underwater-caustics-mat")).toBeNull();
    const seabed = scene.getMeshByName("primal-seabed");
    expect(seabed?.material).toBe(getPbrMaterial(scene, "primal-terrain-mat"));
    expect(bubblesMesh).toBeInstanceOf(Mesh);
    expect(bubblesMat.alpha).toBeCloseTo(0.34, 2);
    expect(bubblesMat.alpha).toBeLessThanOrEqual(0.44);
    expect(bubblesMat.emissiveFresnelParameters.isEnabled).toBe(true);
    expect(bubblesMat.specularPower).toBeGreaterThanOrEqual(64);
    expect(bubblesMat.maxSimultaneousLights).toBeLessThanOrEqual(2);
    expect(bubblesMat.emissiveColor.equalsWithEpsilon(Color3.FromHexString("#c8faff"), 0.01)).toBe(
      true,
    );

    if (!(bubblesMesh instanceof Mesh)) {
      throw new Error("Expected underwater bubbles mesh");
    }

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
    world.sync({ ...baseSnap, player: underwaterPlayer }, 1.0);
    world.sync({ ...baseSnap, player: { ...underwaterPlayer, x: 3.5, z: -93.4 } }, 1.5);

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

    world.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
    expect(worldTextures(scene)).toHaveLength(0);
    expect(scene.environmentTexture).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it("aligns modular placement ghost rotation to exact snapped foundation/edge yaw and tracks placementYawOffset", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new PrimalModelCatalog(scene);
    const world = new PrimalWorldBuilder(scene, catalog);
    const baseSnap = createTestSnapshot({ timeMinutes: 600 });

    const foundationYaw = 0.65;
    const fx = 0;
    const fz = -56;
    const foundation = makeStructure("st-found-1", "foundation", fx, fz, {
      tier: "wood",
      yaw: foundationYaw,
    });
    const ghostRoot = scene.getTransformNodeByName("primal-placement-ghost-root");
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
    expect(worldTextures(scene)).toHaveLength(0);
    expect(scene.environmentTexture).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it("crossfades dual-layer 360° sky domes (day/dusk/night) with zero cutout cloud cards, validates PrimalTerrainSplatPlugin GLSL hooks & uv2 splat weights, and excludes Artifact Cave corridor from 2,200-clump grass carpet", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new PrimalModelCatalog(scene);
    const world = new PrimalWorldBuilder(scene, catalog);
    const baseSnap = createTestSnapshot({ timeMinutes: 780 });

    // 1. ZERO flat cutout cloud cards; dual-layer sky dome crossfades day <-> dusk <-> night smoothly
    expect(scene.getMeshByName("primal-clouds")).toBeNull();
    const skyBaseMesh = scene.getMeshByName("primal-sky-dome-base");
    const skyBlendMesh = scene.getMeshByName("primal-sky-dome-blend");
    const skyBaseMat = scene.getMaterialByName(
      "primal-sky-dome-base-mat",
    ) as StandardMaterial | null;
    const skyBlendMat = scene.getMaterialByName(
      "primal-sky-dome-blend-mat",
    ) as StandardMaterial | null;
    expect(skyBaseMesh).toBeInstanceOf(Mesh);
    expect(skyBlendMesh).toBeInstanceOf(Mesh);
    expect(skyBaseMat?.disableLighting).toBe(true);
    expect(skyBaseMat?.fogEnabled).toBe(false);
    expect(skyBaseMat?.disableDepthWrite).toBe(true);
    expect(skyBlendMat?.disableLighting).toBe(true);
    expect(skyBlendMat?.fogEnabled).toBe(false);
    expect(skyBlendMat?.disableDepthWrite).toBe(true);

    // Verify sky dome UV remapping: zenith (+Y) -> v≈0, horizon (Y≈0) -> v≈0.85
    if (skyBaseMesh instanceof Mesh) {
      const pos = skyBaseMesh.getVerticesData("position");
      const uvs = skyBaseMesh.getVerticesData("uv");
      expect(pos).not.toBeNull();
      expect(uvs).not.toBeNull();
      if (pos && uvs) {
        let checkedZenith = false;
        let checkedHorizon = false;
        for (let i = 0; i < pos.length / 3; i += 1) {
          const py = pos[i * 3 + 1] ?? 0;
          const v = uvs[i * 2 + 1] ?? 0;
          if (py > 379.5) {
            expect(v).toBeLessThan(0.01);
            checkedZenith = true;
          } else if (Math.abs(py) < 2) {
            expect(v).toBeCloseTo(0.85, 1);
            checkedHorizon = true;
          }
        }
        expect(checkedZenith).toBe(true);
        expect(checkedHorizon).toBe(true);
      }
    }

    // Verify smooth day <-> dusk <-> night crossfade schedule
    expect(computeSkyDomeBlend(780)).toEqual({ base: "day", blend: "day", blendAlpha: 0 });
    const sunsetTransition = computeSkyDomeBlend(1030);
    expect(sunsetTransition.base).toBe("day");
    expect(sunsetTransition.blend).toBe("dusk");
    expect(sunsetTransition.blendAlpha).toBeGreaterThan(0.1);
    expect(sunsetTransition.blendAlpha).toBeLessThan(0.9);
    expect(computeSkyDomeBlend(1095)).toEqual({ base: "dusk", blend: "dusk", blendAlpha: 0 });
    expect(computeSkyDomeBlend(1350)).toEqual({ base: "night", blend: "night", blendAlpha: 0 });

    world.sync({ ...baseSnap, timeMinutes: 780 }, 0.2);
    expect(world.getSkyDomeState().base).toBe("day");
    expect(skyBlendMesh?.isEnabled()).toBe(false);

    world.sync({ ...baseSnap, timeMinutes: 1030 }, 0.3);
    expect(world.getSkyDomeState().base).toBe("day");
    expect(world.getSkyDomeState().blend).toBe("dusk");
    expect(skyBlendMesh?.isEnabled()).toBe(true);
    expect(skyBlendMat?.alpha ?? 0).toBeGreaterThan(0.1);

    world.sync({ ...baseSnap, timeMinutes: 1350 }, 0.4);
    expect(world.getSkyDomeState().base).toBe("night");
    expect(skyBlendMesh?.isEnabled()).toBe(false);

    // Sun disc + corona HDR additive glare (> 2.0 emissive & texture level)
    const sunDiscMat = scene.getMaterialByName("primal-sun-disc-mat") as StandardMaterial | null;
    const sunCoronaMat = scene.getMaterialByName(
      "primal-sun-corona-mat",
    ) as StandardMaterial | null;
    expect(sunDiscMat?.diffuseTexture?.level ?? 0).toBeGreaterThan(2.0);
    expect(sunCoronaMat?.diffuseTexture?.name).toBe("primal-sun-corona-tex");
    expect(sunCoronaMat?.diffuseTexture?.getSize().width).toBe(128);
    expect(sunCoronaMat?.diffuseTexture?.level ?? 0).toBeGreaterThan(2.0);
    expect(sunCoronaMat?.alphaMode).toBe(Constants.ALPHA_ADD);

    // 2. Terrain uv2 carries normalized 3-biome splat weights, and PrimalTerrainSplatPlugin injects valid Babylon 9 hooks
    const terrain = scene.getMeshByName("primal-island-terrain") as Mesh | null;
    const terrainUv2 = terrain?.getVerticesData("uv2");
    expect(terrainUv2).not.toBeNull();
    expect(terrainUv2?.length).toBe(9409 * 2);
    if (terrainUv2) {
      let sawSand = false;
      let sawGrass = false;
      let sawCliff = false;
      for (let i = 0; i < terrainUv2.length; i += 2) {
        const wSand = terrainUv2[i] ?? 0;
        const wCliff = terrainUv2[i + 1] ?? 0;
        const wGrass = 1 - wSand - wCliff;
        expect(wSand).toBeGreaterThanOrEqual(-1e-4);
        expect(wCliff).toBeGreaterThanOrEqual(-1e-4);
        expect(wGrass).toBeGreaterThanOrEqual(-1e-4);
        if (wSand > 0.8) sawSand = true;
        if (wGrass > 0.8) sawGrass = true;
        if (wCliff > 0.8) sawCliff = true;
      }
      expect(sawSand).toBe(true);
      expect(sawGrass).toBe(true);
      expect(sawCliff).toBe(true);
    }

    // Direct unit check of PrimalTerrainSplatPlugin samplers, UBO uniforms, Babylon 9 shader hooks, binding & disposal
    const probeMat = new PBRMaterial("probe-splat-mat", scene);
    const mkTex = (name: string): RawTexture => {
      const t = RawTexture.CreateRGBATexture(new Uint8Array([128, 128, 255, 255]), 1, 1, scene);
      t.name = name;
      return t;
    };
    const splatTexSet = {
      sandAlbedo: mkTex("t-sand-a"),
      grassAlbedo: mkTex("t-grass-a"),
      cliffAlbedo: mkTex("t-cliff-a"),
      sandNormal: mkTex("t-sand-n"),
      grassNormal: mkTex("t-grass-n"),
      cliffNormal: mkTex("t-cliff-n"),
      caustic: mkTex("t-caustic"),
    };
    const plugin = new PrimalTerrainSplatPlugin(probeMat, splatTexSet, 28.0, true);
    expect(plugin.getClassName()).toBe("PrimalTerrainSplatPlugin");
    expect(plugin.getTileScale()).toBe(28.0);
    expect(plugin.getIsEnabled()).toBe(true);
    const samplers: string[] = [];
    plugin.getSamplers(samplers);
    expect(samplers).toEqual([
      "sandAlbedoSampler",
      "grassAlbedoSampler",
      "cliffAlbedoSampler",
      "sandNormalSampler",
      "grassNormalSampler",
      "cliffNormalSampler",
      "causticSampler",
    ]);
    const uniforms = plugin.getUniforms();
    expect(uniforms.ubo).toEqual([
      { name: "splatTileScale", size: 1, type: "float" },
      { name: "causticInfo", size: 2, type: "vec2" },
    ]);
    expect(uniforms.fragment).toContain("uniform float splatTileScale;");
    const vCode = plugin.getCustomCode("vertex");
    const fCode = plugin.getCustomCode("fragment");
    expect(vCode?.["CUSTOM_VERTEX_DEFINITIONS"]).toContain("vSplatWeights");
    expect(vCode?.["CUSTOM_VERTEX_MAIN_END"]).toContain("uv2Updated");
    expect(fCode?.["CUSTOM_FRAGMENT_DEFINITIONS"]).toContain("sandAlbedoSampler");
    const surfaceCode = fCode?.["CUSTOM_FRAGMENT_BEFORE_LIGHTS"] ?? "";
    expect(surfaceCode).toContain("surfaceAlbedo = toLinearSpace(");
    expect(surfaceCode).toContain("normalW = normalize(");
    expect(surfaceCode).toContain("wetShoreBand");
    expect(surfaceCode).toContain("causticMask");
    expect(fCode?.["CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS"]).toContain("primalWetness");
    expect(plugin.getCustomCode("compute")).toBeNull();
    const defs = new MaterialDefines();
    plugin.prepareDefinesBeforeAttributes(defs);
    expect(defs._needUVs).toBe(true); // Without this PBRMaterial drops the uv2 splat weights
    plugin.prepareDefines(defs, scene);
    expect(defs["PRIMAL_TERRAIN_SPLAT"]).toBe(true);
    // In NullEngine, RawTexture.isReady() starts false until marked ready -> guards incomplete textures safely
    expect(plugin.isReadyForSubMesh(defs, scene)).toBe(false);
    for (const t of Object.values(splatTexSet)) {
      vi.spyOn(t, "isReady").mockReturnValue(true);
    }
    expect(plugin.isReadyForSubMesh(defs, scene)).toBe(true);
    expect(plugin.hasTexture(splatTexSet.sandAlbedo)).toBe(true);
    const activeTexList: RawTexture[] = [];
    plugin.getActiveTextures(activeTexList);
    expect(activeTexList).toHaveLength(7);
    const updateFloatSpy = vi.fn();
    const updateFloat2Spy = vi.fn();
    const setTextureSpy = vi.fn();
    const mockUbo = {
      useUbo: true,
      isSync: false,
      updateFloat: updateFloatSpy,
      updateFloat2: updateFloat2Spy,
      setTexture: setTextureSpy,
    } as unknown as UniformBuffer;
    plugin.setCaustics(12.5, 0.55);
    expect(plugin.getCausticStrength()).toBe(0.55);
    plugin.bindForSubMesh(mockUbo, scene);
    expect(updateFloat2Spy).toHaveBeenCalledWith("causticInfo", 12.5, 0.55);
    expect(updateFloatSpy).toHaveBeenCalledWith("splatTileScale", 28.0);
    expect(setTextureSpy).toHaveBeenCalledTimes(7);
    probeMat.dispose(false, true);
    expect(plugin.getIsEnabled()).toBe(false);

    // 3. Zero grass tufts spawn inside the 9.0m Artifact Cave entrance-to-pedestal corridor on the single primal-grass-tufts mesh
    // Move player near Artifact Cave so all nearby Highland grass tufts are active within <= 95m
    world.sync(
      {
        ...baseSnap,
        player: {
          ...baseSnap.player,
          x: ARTIFACT_CAVE_SPEC.entranceX,
          z: ARTIFACT_CAVE_SPEC.entranceZ,
        },
      },
      0.6,
    );
    const grassMesh = scene.getMeshByName("primal-grass-tufts");
    expect(grassMesh).toBeInstanceOf(Mesh);
    for (const q of ["nw", "ne", "sw", "se"]) {
      expect(scene.getMeshByName(`primal-grass-tufts-${q}`)).toBeNull();
    }
    const ex = ARTIFACT_CAVE_SPEC.entranceX;
    const ez = ARTIFACT_CAVE_SPEC.entranceZ;
    const dx = ARTIFACT_CAVE_SPEC.pedestalX - ex;
    const dz = ARTIFACT_CAVE_SPEC.pedestalZ - ez;
    const lenSq = dx * dx + dz * dz || 1;
    if (grassMesh instanceof Mesh) {
      expect(grassMesh.thinInstanceCount).toBeGreaterThanOrEqual(600);
      const rawStorage: unknown = Reflect.get(grassMesh, "_thinInstanceDataStorage");
      const grassBuf: unknown =
        typeof rawStorage === "object" && rawStorage !== null
          ? Reflect.get(rawStorage, "matrixData")
          : null;
      expect(grassBuf).toBeInstanceOf(Float32Array);
      if (grassBuf instanceof Float32Array) {
        expect(grassBuf.length).toBeGreaterThanOrEqual(grassMesh.thinInstanceCount * 16);
        for (let i = 0; i < grassMesh.thinInstanceCount; i += 1) {
          const tx = grassBuf[i * 16 + 12] ?? 0;
          const tz = grassBuf[i * 16 + 14] ?? 0;
          const tSeg = Math.max(0, Math.min(1, ((tx - ex) * dx + (tz - ez) * dz) / lenSq));
          const dist = Math.hypot(tx - (ex + dx * tSeg), tz - (ez + dz * tSeg));
          expect(dist).toBeGreaterThanOrEqual(9.0);
        }
      }
    }

    // 4. Strictly <= 4 active lights and clean zero-leak disposal
    expect(world.getActiveLightCount()).toBeLessThanOrEqual(4);
    world.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
    expect(worldTextures(scene)).toHaveLength(0);
    expect(scene.environmentTexture).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it("renders normal-mapped PBR terrain with dark slate-basalt Artifact Cave floor, animated plugin ocean, coastal driftwood, and zero leaks on dispose", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new PrimalModelCatalog(scene);
    const world = new PrimalWorldBuilder(scene, catalog);
    const baseSnap = createTestSnapshot({ timeMinutes: 780 });

    // 1. Terrain 512x512 tiled albedo + tangent-space bumpTexture (level 0.62)
    const terrain = scene.getMeshByName("primal-island-terrain") as Mesh | null;
    const terrainMat = getPbrMaterial(scene, "primal-terrain-mat");
    expect(terrainMat.albedoTexture?.name).toBe("primal-terrain-albedo-tex");
    expect(terrainMat.bumpTexture?.name).toBe("primal-terrain-normal-tex");
    expect(terrainMat.bumpTexture?.level).toBeCloseTo(0.62, 2);
    expect(terrainMat.albedoTexture?.getSize().width).toBe(512);
    expect(terrainMat.bumpTexture?.getSize().width).toBe(512);

    // Artifact Cave floor vertices near pedestal are painted dark slate-basalt (#2D343B), not olive highland green
    const terrainPos = terrain?.getVerticesData("position");
    const terrainCol = terrain?.getVerticesData("color");
    expect(terrainPos).not.toBeNull();
    expect(terrainCol).not.toBeNull();
    if (terrainPos && terrainCol) {
      let caveVertsChecked = 0;
      for (let i = 0; i < terrainPos.length / 3; i += 1) {
        const vx = terrainPos[i * 3] ?? 0;
        const vz = terrainPos[i * 3 + 2] ?? 0;
        const distToPedestal = Math.hypot(
          vx - ARTIFACT_CAVE_SPEC.pedestalX,
          vz - ARTIFACT_CAVE_SPEC.pedestalZ,
        );
        if (distToPedestal < 3.5) {
          const r = terrainCol[i * 4] ?? 1;
          const g = terrainCol[i * 4 + 1] ?? 1;
          const b = terrainCol[i * 4 + 2] ?? 0;
          expect(r).toBeLessThan(0.24);
          expect(g).toBeLessThan(0.26);
          expect(b).toBeGreaterThan(r);
          caveVertsChecked += 1;
        }
      }
      expect(caveVertsChecked).toBeGreaterThan(0);
    }

    // 2. Unlit ocean material shaded by PrimalOceanPlugin from one seamless 256px wave-normal texture
    const waterMesh = scene.getMeshByName("primal-ocean-water");
    const waterMat = waterMesh?.material as StandardMaterial | null;
    const ocean = getOceanPlugin(scene);
    expect(waterMat?.disableLighting).toBe(true);
    expect(waterMat?.fogEnabled).toBe(false);
    const oceanTex: BaseTexture[] = [];
    ocean.getActiveTextures(oceanTex);
    expect(oceanTex).toHaveLength(1);
    expect(oceanTex[0]?.name).toBe("primal-water-normal-tex");
    expect(oceanTex[0]?.getSize().width).toBe(256);

    // The sea reaches far past the clear-weather haze end, so no edge shows at the horizon
    const oceanPos = waterMesh?.getVerticesData("position");
    let oceanReach = 0;
    if (oceanPos) {
      for (let i = 0; i < oceanPos.length; i += 3) {
        oceanReach = Math.max(oceanReach, Math.abs(oceanPos[i] ?? 0));
      }
    }
    world.sync(baseSnap, 1.0);
    expect(oceanReach).toBeGreaterThanOrEqual(ocean.getFogEnd());

    const waveTime = ocean.getTime();
    world.sync(baseSnap, 3.0);
    expect(ocean.getTime()).toBeGreaterThan(waveTime);

    // One haze colour at the horizon: sea, sky and scene fog agree in every weather
    for (const kind of ["clear", "fog", "rain"] as const) {
      world.sync(withWeather(baseSnap, kind), 3.2);
      expect(ocean.getHorizonColor().equalsWithEpsilon(scene.fogColor, 1e-4)).toBe(true);
    }

    // Diving switches to the underside view; surfacing restores the surface
    world.sync(
      {
        ...baseSnap,
        player: { ...baseSnap.player, y: -2.4, z: -94, inWater: true, underwater: true },
      },
      3.5,
    );
    expect(ocean.isUnderwater()).toBe(true);
    world.sync(baseSnap, 4.0);
    expect(ocean.isUnderwater()).toBe(false);

    // 3. Weathered coastal driftwood logs stay clear of Artifact Cave interior & player spawn
    const driftwood = scene.getMeshByName("primal-beach-driftwood");
    expect(driftwood).toBeInstanceOf(Mesh);
    if (driftwood instanceof Mesh) {
      const matrices = driftwood.thinInstanceGetWorldMatrices();
      expect(matrices.length).toBeGreaterThanOrEqual(15);
      for (const mat of matrices) {
        const dx = mat.m[12] ?? 0;
        const dz = mat.m[14] ?? 0;
        expect(Math.hypot(dx - PLAYER_SPAWN.x, dz - PLAYER_SPAWN.z)).toBeGreaterThanOrEqual(5.4);
        expect(
          Math.hypot(dx - ARTIFACT_CAVE_SPEC.pedestalX, dz - ARTIFACT_CAVE_SPEC.pedestalZ),
        ).toBeGreaterThanOrEqual(9.0);
      }
    }

    // 4. Strictly <= 4 active lights and 0 leaked meshes/materials/textures/lights/shadows on dispose()
    expect(world.getActiveLightCount()).toBeLessThanOrEqual(4);
    world.dispose();
    catalog.dispose();
    expect(world.getActiveShadowCasterCount()).toBe(0);
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
    expect(worldTextures(scene)).toHaveLength(0);
    expect(scene.environmentTexture).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it("enforces matte dry and glossy wet terrain, depth-tinted ocean, smooth textured rocks/cave/volcano/tiers, and 2.6m structure grass clearance with zero leaks", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new PrimalModelCatalog(scene);
    const world = new PrimalWorldBuilder(scene, catalog);
    const baseSnap = createTestSnapshot({ timeMinutes: 510 });

    // 1. Matte dry terrain turns darker and glossier in rain, then dries again
    const terrain = scene.getMeshByName("primal-island-terrain") as Mesh | null;
    const terrainMat = getPbrMaterial(scene, "primal-terrain-mat");
    expect(terrain?.isUnIndexed).toBe(false);
    expect(terrain?.getTotalVertices()).toBe(9409);
    expect(terrainMat.roughness).toBeCloseTo(0.96, 2);

    world.sync(withWeather(baseSnap, "rain"), 0.5);
    expect(terrainMat.roughness).toBeCloseTo(0.55, 2);

    world.sync(withWeather(baseSnap, "clear"), 1.0);
    expect(terrainMat.roughness).toBeCloseTo(0.96, 2);

    // 2. Ocean colour and opacity come from depth: open sea is dark blue and opaque, the shore clear
    const waterMesh = scene.getMeshByName("primal-ocean-water") as Mesh | null;
    const waterCols = waterMesh?.getVerticesData("color");
    expect(waterCols).not.toBeNull();
    if (waterCols) {
      expect(waterCols[2] ?? 0).toBeGreaterThan((waterCols[0] ?? 1) * 3);
      const offshoreAlpha = waterCols[3] ?? 0;
      let minAlpha = 1;
      for (let i = 3; i < waterCols.length; i += 4) {
        minAlpha = Math.min(minAlpha, waterCols[i] ?? 1);
      }
      expect(offshoreAlpha).toBeGreaterThan(0.9);
      expect(minAlpha).toBeLessThan(offshoreAlpha - 0.2);
    }

    const foamMat = scene.getMaterialByName("primal-shore-foam-mat") as StandardMaterial | null;
    expect(foamMat?.alpha).toBeGreaterThanOrEqual(0.5);
    expect(foamMat?.alpha).toBeLessThanOrEqual(0.66);

    // 3. Rounded textured pebbles, smooth pickup stones, metal ore rock & veins
    const pebbleMesh = scene.getMeshByName("primal-beach-pebbles") as Mesh | null;
    expect(pebbleMesh).toBeInstanceOf(Mesh);
    const pebbleTris = (pebbleMesh?.getTotalIndices() ?? 0) / 3;
    expect(pebbleTris).toBeGreaterThanOrEqual(20);
    expect(pebbleTris).toBeLessThanOrEqual(80);
    const pebbleMat = pebbleMesh?.material as PBRMaterial | null;
    expect(pebbleMat?.albedoTexture).not.toBeNull();
    expect(pebbleMat?.bumpTexture).not.toBeNull();

    const smoothRockMeshes = [
      "primal-beach-stone-proto",
      "primal-metal-node-rock-proto",
      "primal-metal-node-vein-proto",
    ];
    for (const name of smoothRockMeshes) {
      const m = scene.getMeshByName(name) as Mesh | null;
      expect(m).toBeInstanceOf(Mesh);
      expect(m?.isUnIndexed).toBe(false);
      expect(m?.getTotalVertices() ?? 0).toBeGreaterThan(30);
      const mat = m?.material as PBRMaterial | null;
      expect(mat?.albedoTexture).toBeTruthy();
      expect(mat?.bumpTexture).toBeTruthy();
    }
    expect(getPbrMaterial(scene, "primal-metal-node-vein-mat").albedoTexture?.name).toBe(
      "primal-metal-ore-albedo-tex",
    );

    // 4. Alpha-cutout 256x256 tropical meadow grass & fern card + 4-quad star (16 verts) on 1 single mesh + dynamic 2.6m clearance around placed structures
    const grassMesh = scene.getMeshByName("primal-grass-tufts") as Mesh | null;
    expect(grassMesh).toBeInstanceOf(Mesh);
    for (const q of ["nw", "ne", "sw", "se"]) {
      expect(scene.getMeshByName(`primal-grass-tufts-${q}`)).toBeNull();
    }
    const grassMat = grassMesh?.material as StandardMaterial | null;
    expect(grassMat?.diffuseTexture?.name).toBe("primal-grass-cutout-tex");
    expect(grassMat?.diffuseTexture?.getSize().width).toBe(256);
    expect(grassMat?.useAlphaFromDiffuseTexture).toBe(true);
    expect(grassMat?.transparencyMode).toBe(Material.MATERIAL_ALPHATEST);
    expect(grassMat?.alphaCutOff).toBeCloseTo(0.42, 2);
    expect(grassMat?.backFaceCulling).toBe(false);
    expect(grassMesh?.getVerticesData("uv")?.length).toBe(16 * 2);

    const initialTotalGrass = grassMesh?.thinInstanceCount ?? 0;
    expect(initialTotalGrass).toBeGreaterThanOrEqual(200);
    const rawStorage: unknown = grassMesh
      ? Reflect.get(grassMesh, "_thinInstanceDataStorage")
      : null;
    const grassMatrixBuf: unknown =
      typeof rawStorage === "object" && rawStorage !== null
        ? Reflect.get(rawStorage, "matrixData")
        : null;
    expect(grassMatrixBuf).toBeInstanceOf(Float32Array);
    if (grassMatrixBuf instanceof Float32Array && grassMesh) {
      expect(grassMatrixBuf.length).toBeGreaterThanOrEqual(initialTotalGrass * 16);
      const targetX = grassMatrixBuf[12] ?? 0;
      const targetZ = grassMatrixBuf[14] ?? 0;
      const forge = makeStructure("st-forge-clear", "refining-forge", targetX, targetZ, {
        lit: true,
      });
      world.sync({ ...baseSnap, structures: [forge] }, 1.5);
      const afterClearTotal = grassMesh.thinInstanceCount;
      expect(afterClearTotal).toBeLessThan(initialTotalGrass);
      for (let i = 0; i < grassMesh.thinInstanceCount; i += 1) {
        const gx = grassMatrixBuf[i * 16 + 12] ?? 0;
        const gz = grassMatrixBuf[i * 16 + 14] ?? 0;
        expect(Math.hypot(gx - targetX, gz - targetZ)).toBeGreaterThanOrEqual(2.6);
      }

      // Demolishing the structure restores all nearby grass tufts cleanly
      world.sync({ ...baseSnap, structures: [] }, 2.0);
      expect(grassMesh.thinInstanceCount).toBe(initialTotalGrass);
    }

    // 5. Textured sculpted basalt Artifact Cave, textured volcano & soft smoke, textured modular Thatch & Stone tiers
    const caveShell = scene.getMeshByName("primal-artifact-cave-shell") as Mesh | null;
    const caveRockMat = getPbrMaterial(scene, "primal-artifact-cave-rock-mat");
    expect(caveRockMat.albedoTexture?.getSize().width).toBe(256);
    expect(caveShell?.getTotalVertices() ?? 0).toBeGreaterThan(800);
    const texturedSurfaces = [
      ["primal-artifact-cave-rock-mat", "primal-basalt-albedo-tex", "primal-basalt-normal-tex"],
      ["primal-artifact-cave-pedestal-mat", "primal-basalt-albedo-tex", "primal-basalt-normal-tex"],
      ["primal-volcano-mat", "primal-basalt-albedo-tex", "primal-basalt-normal-tex"],
      ["primal-modular-thatch-mat", "primal-thatch-albedo-tex", "primal-thatch-bump-tex"],
      [
        "primal-modular-stone-mat",
        "primal-dressed-stone-albedo-tex",
        "primal-dressed-stone-bump-tex",
      ],
    ] as const;
    for (const [matName, albedoName, normalName] of texturedSurfaces) {
      const mat = getPbrMaterial(scene, matName);
      expect(mat.albedoTexture?.name).toBe(albedoName);
      expect(mat.bumpTexture?.name).toBe(normalName);
      expect(mat.metallic).toBe(0);
    }

    const volcanoSmokeMat = scene.getMaterialByName(
      "primal-volcano-smoke-mat",
    ) as StandardMaterial | null;
    expect(volcanoSmokeMat?.alpha).toBe(0);
    expect(volcanoSmokeMat?.disableDepthWrite).toBe(true);
    for (let si = 0; si < 3; si += 1) {
      expect(scene.getMeshByName(`primal-volcano-smoke-${String(si)}`)?.isEnabled()).toBe(false);
    }
    expect(scene.getMaterialByName("primal-cloud-mat")).toBeNull();

    // 6. Strictly <= 4 active lights and zero leaked meshes/materials/textures/lights on dispose()
    expect(world.getActiveLightCount()).toBeLessThanOrEqual(4);
    world.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
    expect(worldTextures(scene)).toHaveLength(0);
    expect(scene.environmentTexture).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it("uses single-mesh distance-filtered ThinInstance buffers (zero quadrant clones, full-capacity WebGL-safe sizing, isVisible=false when empty), distance-culls Artifact Cave & Field Journals, and enforces QUALITY_LOW PCF + 1-hull <=32m structure shadows", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    // Rich mock loader with primary opaque hulls + small metal fittings & emissive flames/embers
    const richLoader = vi.fn((_source: string | ArrayBufferView, targetScene: Scene) => {
      const container = {
        materials: [],
        meshes: [],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("Root"), targetScene);
          const wallMesh = CreateBox(
            nameFn("MainWallsHull"),
            { width: 3.6, height: 2.2, depth: 3.4 },
            targetScene,
          );
          wallMesh.parent = rootNode;
          const roofMesh = CreateBox(
            nameFn("MainRoofHull"),
            { width: 4.0, height: 1.0, depth: 4.0 },
            targetScene,
          );
          roofMesh.parent = rootNode;
          const floorMesh = CreateBox(
            nameFn("DeckBase"),
            { width: 3.5, height: 0.25, depth: 3.5 },
            targetScene,
          );
          floorMesh.parent = rootNode;
          const hingeMesh = CreateBox(
            nameFn("IronHingeStrap"),
            { width: 0.15, height: 0.15, depth: 0.15 },
            targetScene,
          );
          hingeMesh.parent = rootNode;
          const flameMesh = CreateBox(
            nameFn("CampfireFlameOuter"),
            { width: 0.3, height: 0.5, depth: 0.3 },
            targetScene,
          );
          flameMesh.parent = rootNode;
          const forgeEmber = CreateBox(
            nameFn("ForgeEmberCore"),
            { width: 0.3, height: 0.3, depth: 0.3 },
            targetScene,
          );
          forgeEmber.parent = rootNode;
          return {
            rootNodes: [rootNode],
            animationGroups: [],
            dispose: () => {
              wallMesh.dispose();
              roofMesh.dispose();
              floorMesh.dispose();
              hingeMesh.dispose();
              flameMesh.dispose();
              forgeEmber.dispose();
              rootNode.dispose();
            },
          };
        },
        dispose: () => {},
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    });

    const getThinInstanceMatrixData = (mesh: Mesh): Float32Array | null => {
      const storage: unknown = Reflect.get(mesh, "_thinInstanceDataStorage");
      if (typeof storage !== "object" || storage === null) {
        return null;
      }
      const data: unknown = Reflect.get(storage, "matrixData");
      return data instanceof Float32Array ? data : null;
    };

    const catalog = new PrimalModelCatalog(scene, { loader: richLoader });
    const world = new PrimalWorldBuilder(scene, catalog);
    const baseSnap = createTestSnapshot({ timeMinutes: 510 });

    // 1. 2048px fast hardware PCF ShadowGenerator config (QUALITY_LOW, frustumEdgeFalloff 0.08, orthoScale 0.12, 32m structure cap)
    const shadowCfg = world.getShadowConfig();
    expect(shadowCfg.mapSize).toBe(2048);
    expect(shadowCfg.filteringQuality).toBe(ShadowGenerator.QUALITY_LOW);
    expect(shadowCfg.frustumEdgeFalloff).toBeCloseTo(0.08, 3);
    expect(shadowCfg.orthoScale).toBeCloseTo(0.12, 3);
    expect(shadowCfg.structureMaxDist).toBe(32);
    expect(shadowCfg.dynamicMaxDist).toBe(50);

    // 2. Rounded beach pebbles whose normals all point away from their centre (never dark/inverted)
    const pebbleMesh = scene.getMeshByName("primal-beach-pebbles") as Mesh | null;
    const pebbleNorms = pebbleMesh?.getVerticesData("normal");
    const pebblePos = pebbleMesh?.getVerticesData("position");
    expect(pebbleMesh?.alwaysSelectAsActiveMesh).toBe(false);
    expect(pebbleMesh?.material).toBeInstanceOf(PBRMaterial);
    expect(pebbleMesh?.material?.isFrozen).toBe(true);
    expect(pebbleNorms).toBeTruthy();
    expect(pebblePos).toBeTruthy();
    if (pebbleNorms && pebblePos) {
      for (let i = 0; i < pebbleNorms.length; i += 3) {
        const outward =
          (pebbleNorms[i] ?? 0) * (pebblePos[i] ?? 0) +
          (pebbleNorms[i + 1] ?? 0) * (pebblePos[i + 1] ?? 0) +
          (pebbleNorms[i + 2] ?? 0) * (pebblePos[i + 2] ?? 0);
        expect(outward).toBeGreaterThan(0);
      }
    }
    const beachStoneProto = scene.getMeshByName("primal-beach-stone-proto") as Mesh | null;
    expect(beachStoneProto?.getTotalVertices() ?? 0).toBeGreaterThan(80);

    // 3. Single-mesh grass tufts (zero quadrant clones) with full-capacity buffer & <= 95m radius, ground clutter <= 85m
    const grassMesh = scene.getMeshByName("primal-grass-tufts") as Mesh | null;
    expect(grassMesh).toBeInstanceOf(Mesh);
    for (const q of ["nw", "ne", "sw", "se"]) {
      expect(scene.getMeshByName(`primal-grass-tufts-${q}`)).toBeNull();
    }
    expect(grassMesh?.alwaysSelectAsActiveMesh).toBe(false);
    if (grassMesh) {
      const grassBuf = getThinInstanceMatrixData(grassMesh);
      expect(grassBuf).not.toBeNull();
      expect(grassBuf?.length ?? 0).toBeGreaterThanOrEqual(grassMesh.thinInstanceCount * 16);
      if (grassBuf) {
        for (let i = 0; i < grassMesh.thinInstanceCount; i += 1) {
          const gx = grassBuf[i * 16 + 12] ?? 0;
          const gz = grassBuf[i * 16 + 14] ?? 0;
          expect(Math.hypot(gx - PLAYER_SPAWN.x, gz - PLAYER_SPAWN.z)).toBeLessThanOrEqual(95.01);
        }
      }
    }
    if (pebbleMesh) {
      const pebbleBuf = getThinInstanceMatrixData(pebbleMesh);
      expect(pebbleBuf).not.toBeNull();
      if (pebbleBuf) {
        for (let i = 0; i < pebbleMesh.thinInstanceCount; i += 1) {
          const px = pebbleBuf[i * 16 + 12] ?? 0;
          const pz = pebbleBuf[i * 16 + 14] ?? 0;
          expect(Math.hypot(px - PLAYER_SPAWN.x, pz - PLAYER_SPAWN.z)).toBeLessThanOrEqual(85.01);
        }
      }
    }

    // 4. Sync initial nodes + upgrade to compiled .glb -> verify SINGLE-mesh batches (ZERO -q- clones!) & full-capacity buffers
    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });
    world.rebuildFromModels();
    world.sync(baseSnap, 0.5);

    const anyQuadrantClone = scene.meshes.filter((m) => m.name.includes("-q-"));
    expect(anyQuadrantClone).toHaveLength(0);

    const palmBatchMeshes = scene.meshes.filter(
      (m): m is Mesh =>
        m instanceof Mesh &&
        m.name.startsWith("primal-batch-palm-tree") &&
        m.getTotalVertices() > 0,
    );
    expect(palmBatchMeshes.length).toBeGreaterThan(0);
    const initialPalmCount = palmBatchMeshes[0]?.thinInstanceCount ?? 0;
    expect(initialPalmCount).toBeGreaterThan(0);

    const propRadiusLimits: readonly (readonly [
      "palm-tree" | "jungle-tree" | "island-boulder" | "berry-bush",
      number,
    ])[] = [
      ["palm-tree", 145],
      ["jungle-tree", 140],
      ["island-boulder", 120],
      ["berry-bush", 85],
    ];
    for (const [prop, maxRadius] of propRadiusLimits) {
      const batchMeshes = scene.meshes.filter(
        (m): m is Mesh =>
          m instanceof Mesh &&
          m.name.startsWith(`primal-batch-${prop}`) &&
          m.getTotalVertices() > 0,
      );
      expect(batchMeshes.length).toBeGreaterThan(0);
      for (const bm of batchMeshes) {
        expect(bm.alwaysSelectAsActiveMesh).toBe(false);
        const buf = getThinInstanceMatrixData(bm);
        expect(buf).not.toBeNull();
        expect(buf?.length ?? 0).toBeGreaterThanOrEqual(bm.thinInstanceCount * 16);
        expect(bm.isVisible).toBe(bm.thinInstanceCount > 0);
        if (buf) {
          for (let i = 0; i < bm.thinInstanceCount; i += 1) {
            const bx = buf[i * 16 + 12] ?? 0;
            const bz = buf[i * 16 + 14] ?? 0;
            expect(Math.hypot(bx - PLAYER_SPAWN.x, bz - PLAYER_SPAWN.z)).toBeLessThanOrEqual(
              maxRadius + 0.05,
            );
          }
        }
        if (bm.thinInstanceCount > 0) {
          const bb = bm.getBoundingInfo().boundingBox;
          expect(Number.isFinite(bb.minimumWorld.x)).toBe(true);
          expect(Number.isFinite(bb.maximumWorld.z)).toBe(true);
        }
      }
    }
    const propShadowsCheck = scene.getMeshByName("primal-prop-shadows") as Mesh | null;
    if (propShadowsCheck) {
      const shadowBuf = getThinInstanceMatrixData(propShadowsCheck);
      expect(shadowBuf).not.toBeNull();
      if (shadowBuf) {
        for (let i = 0; i < propShadowsCheck.thinInstanceCount; i += 1) {
          const sx = shadowBuf[i * 16 + 12] ?? 0;
          const sz = shadowBuf[i * 16 + 14] ?? 0;
          expect(Math.hypot(sx - PLAYER_SPAWN.x, sz - PLAYER_SPAWN.z)).toBeLessThanOrEqual(85.01);
        }
      }
    }

    // Small movement (<= 12m) does NOT needlessly re-upload ThinInstance buffers
    const grassUpdateSpy = grassMesh ? vi.spyOn(grassMesh, "thinInstanceBufferUpdated") : null;
    world.sync(
      {
        ...baseSnap,
        player: { ...baseSnap.player, x: PLAYER_SPAWN.x + 5, z: PLAYER_SPAWN.z + 4 },
      },
      0.6,
    );
    expect(grassUpdateSpy).not.toHaveBeenCalled();

    // Moving > 12m updates distance-filtered ThinInstance counts cleanly
    world.sync(
      {
        ...baseSnap,
        player: { ...baseSnap.player, x: 0, z: 24 },
      },
      0.7,
    );
    expect(grassUpdateSpy).toHaveBeenCalledTimes(1);
    grassUpdateSpy?.mockRestore();

    // Moving far off-island (> 200m away) sets activeCount === 0, isVisible = false & keeps full-capacity buffers intact (zero WebGL GL_INVALID_OPERATION)
    world.sync(
      {
        ...baseSnap,
        player: { ...baseSnap.player, x: 400, z: 400 },
      },
      0.75,
    );
    const propShadows = scene.getMeshByName("primal-prop-shadows") as Mesh | null;
    const driftwoodMesh = scene.getMeshByName("primal-beach-driftwood") as Mesh | null;
    for (const m of [grassMesh, pebbleMesh, driftwoodMesh, propShadows, ...palmBatchMeshes]) {
      expect(m).toBeInstanceOf(Mesh);
      if (m instanceof Mesh) {
        expect(m.thinInstanceCount).toBe(0);
        expect(m.isVisible).toBe(false);
        expect(m.isEnabled()).toBe(false);
        const buf = getThinInstanceMatrixData(m);
        expect(buf).not.toBeNull();
        expect(buf?.length ?? 0).toBeGreaterThanOrEqual(16);
      }
    }

    // Returning to South Beach restores nearby palms, grass, pebbles, driftwood & prop shadows cleanly
    world.sync(baseSnap, 0.8);
    expect(palmBatchMeshes[0]?.thinInstanceCount).toBe(initialPalmCount);
    expect(palmBatchMeshes[0]?.isVisible).toBe(true);
    expect(grassMesh?.isVisible).toBe(true);
    expect(pebbleMesh?.isVisible).toBe(true);
    expect(driftwoodMesh?.isVisible).toBe(true);
    expect(propShadows?.isVisible).toBe(true);

    // Depleting a palm decrements combined active palm count (non-shadow + shadow-caster split batch) by 1 and keeps bounding boxes finite & confined to South Beach
    const palmShadowMeshes = scene.meshes.filter(
      (m): m is Mesh =>
        m instanceof Mesh &&
        m.name.startsWith("primal-batch-shadow-palm-tree") &&
        m.getTotalVertices() > 0,
    );
    const totalPalmsBefore =
      (palmBatchMeshes[0]?.thinInstanceCount ?? 0) + (palmShadowMeshes[0]?.thinInstanceCount ?? 0);
    const palmNode = baseSnap.nodes.find((n) => n.kind === "palm-tree" && n.z < -30);
    expect(palmNode).toBeDefined();
    if (palmNode) {
      world.sync(
        {
          ...baseSnap,
          nodes: baseSnap.nodes.map((n) => (n.id === palmNode.id ? { ...n, depleted: true } : n)),
        },
        0.85,
      );
      const totalPalmsAfter =
        (palmBatchMeshes[0]?.thinInstanceCount ?? 0) +
        (palmShadowMeshes[0]?.thinInstanceCount ?? 0);
      expect(totalPalmsAfter).toBe(totalPalmsBefore - 1);
      for (const pm of [...palmBatchMeshes, ...palmShadowMeshes]) {
        if (pm.thinInstanceCount > 0) {
          const bb = pm.getBoundingInfo().boundingBox;
          expect(Number.isFinite(bb.maximumWorld.z)).toBe(true);
          expect(bb.maximumWorld.z).toBeLessThan(-10);
        }
      }
    }

    // 5. Artifact Cave distance culling (> 55m disabled on South Beach; <= 55m enabled near cave)
    const caveRoot = scene.getTransformNodeByName("primal-artifact-cave-root");
    expect(caveRoot).not.toBeNull();
    expect(caveRoot?.isEnabled()).toBe(false);

    world.sync(
      {
        ...baseSnap,
        player: {
          ...baseSnap.player,
          x: ARTIFACT_CAVE_SPEC.entranceX + 10,
          z: ARTIFACT_CAVE_SPEC.entranceZ - 10,
        },
      },
      1.0,
    );
    expect(caveRoot?.isEnabled()).toBe(true);

    // Move back to South Beach -> cave culls cleanly again; far Field Journals (> 75m) cull while beach note stays enabled
    world.sync(baseSnap, 1.2);
    expect(caveRoot?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("primal-note-note-clara-beach")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("primal-note-note-finch-obelisk")?.isEnabled()).toBe(false);

    // 6. Primary-hull-only structure shadow casters (max 1 largest hull per shelter/station/crate, skip hinges/flames/embers) + <= 32m proximity gate
    const px = baseSnap.player.x;
    const pz = baseSnap.player.z;
    const structures: StructureSnapshot[] = [
      makeStructure("st-shelter-near", "wood-shelter", px + 10, pz + 5),
      makeStructure("st-box-near", "storage-box", px + 12, pz + 6),
      makeStructure("st-forge-far", "refining-forge", px + 36, pz),
    ];
    world.sync({ ...baseSnap, structures }, 1.6);

    // Wood shelter registers ONLY 1 largest opaque hull (MainWallsHull/MainRoofHull), skipping hinges/flames/embers
    // Storage box registers ONLY 1 largest opaque hull; refining-forge at 36m (> 32m) is excluded!
    expect(world.getActiveDynamicShadowCasterCount()).toBe(2);
    const activeCasterMeshes = scene.meshes.filter(
      (m) => world.isShadowCasterActive(m) && !m.name.startsWith("primal-batch-shadow-"),
    );
    expect(activeCasterMeshes).toHaveLength(2);
    for (const cm of activeCasterMeshes) {
      expect(cm.name).not.toMatch(/Hinge|Strap|Flame|Ember/i);
      expect(cm.name).not.toContain("st-forge-far");
    }

    // Move player to px + 16 -> now st-forge-far is 20m away (<= 32m) and activates its 1 primary hull caster
    world.sync(
      {
        ...baseSnap,
        structures,
        player: { ...baseSnap.player, x: px + 16, z: pz },
      },
      2.0,
    );
    expect(world.getActiveDynamicShadowCasterCount()).toBe(3);

    // 7. Strictly 4 active lights and zero leaks on dispose()
    expect(world.getActiveLightCount()).toBe(4);
    world.dispose();
    catalog.dispose();
    expect(world.getActiveShadowCasterCount()).toBe(0);
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
    expect(worldTextures(scene)).toHaveLength(0);
    expect(scene.environmentTexture).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it("renders unified harvestable groves with 1:1 visual-sim alignment and zero ghost trees, applies compiledTreeBoost to shakers, upgrades 3-layer AI campfire flames, smooths Obelisk rings, and disposes with zero leaks", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    // Single-mesh AI campfire loader (no CampfireFlame child) + compiled tree/boulder geometry with SpeedTree leaf materials
    const aiMeshLoader = vi.fn((_source: string | ArrayBufferView, targetScene: Scene) => {
      const leafMat = new StandardMaterial("PalmFrondMat", targetScene);
      leafMat.diffuseColor = new Color3(0.5, 0.6, 0.3);
      const container = {
        materials: [leafMat],
        meshes: [],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("Root"), targetScene);
          const bodyMesh = CreateBox(
            nameFn("CompiledHull"),
            { width: 1.4, height: 2.0, depth: 1.4 },
            targetScene,
          );
          bodyMesh.material = leafMat;
          bodyMesh.parent = rootNode;
          return {
            rootNodes: [rootNode],
            animationGroups: [],
            dispose: () => {
              bodyMesh.dispose();
              rootNode.dispose();
            },
          };
        },
        dispose: () => {
          leafMat.dispose();
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    });

    const catalog = new PrimalModelCatalog(scene, { loader: aiMeshLoader });
    const world = new PrimalWorldBuilder(scene, catalog);
    const baseSnap = createTestSnapshot({
      timeMinutes: 1350,
      structures: [
        makeStructure("st-camp-ai", "campfire", PLAYER_SPAWN.x + 2, PLAYER_SPAWN.z + 2, {
          lit: true,
        }),
      ],
    });

    // 1. SSAO2 is safely disabled on NullEngine; ZERO ghost decorative grove meshes exist
    expect(world.hasSsaoPipeline()).toBe(false);
    expect(scene.meshes.filter((m) => m.name.startsWith("primal-grove-"))).toHaveLength(0);

    // 2. Ultra-subtle dark-emerald translucent Obelisk plasma halos (alpha <= 0.22), scrolling additive sky beam ribbons + 16 plasma motes
    const obeliskHalo = scene.getMeshByName("primal-obelisk-halo-0") as Mesh | null;
    const obeliskTerminal = scene.getMeshByName("primal-obelisk-terminal-ring") as Mesh | null;
    const obeliskRingMat = scene.getMaterialByName(
      "primal-obelisk-ring-mat",
    ) as StandardMaterial | null;
    const obeliskMotes = scene.getMeshByName("primal-obelisk-plasma-motes") as Mesh | null;
    expect(obeliskHalo?.getTotalVertices() ?? 0).toBeGreaterThan(500);
    expect(obeliskTerminal?.getTotalVertices() ?? 0).toBeGreaterThan(500);
    expect(obeliskRingMat?.alpha ?? 1).toBeLessThanOrEqual(0.22);
    expect(obeliskRingMat?.alphaMode).toBe(Constants.ALPHA_ADD);
    expect(obeliskMotes?.thinInstanceCount).toBe(16);
    expect(obeliskMotes?.isWorldMatrixFrozen).toBe(true);
    expect(obeliskMotes?.doNotSyncBoundingInfo).toBe(true);
    const obeliskSkyBeam = scene.getMeshByName("primal-obelisk-sky-beam") as Mesh | null;
    const obeliskSkyBeamCore = scene.getMeshByName("primal-obelisk-sky-beam-core") as Mesh | null;
    expect(obeliskSkyBeam?.getTotalVertices()).toBe(8);
    expect(obeliskSkyBeam?.getTotalIndices()).toBe(12);
    expect(obeliskSkyBeam?.isWorldMatrixFrozen).toBe(true);
    expect(obeliskSkyBeam?.doNotSyncBoundingInfo).toBe(true);
    expect(obeliskSkyBeamCore?.getTotalVertices()).toBe(8);
    expect(obeliskSkyBeamCore?.getTotalIndices()).toBe(12);
    expect(obeliskSkyBeamCore?.isWorldMatrixFrozen).toBe(true);
    expect(obeliskSkyBeamCore?.doNotSyncBoundingInfo).toBe(true);
    expect(scene.getMeshByName("primal-obelisk-sky-beam-b")).toBeNull();
    expect(scene.getMeshByName("primal-obelisk-sky-beam-core-b")).toBeNull();
    const distantRedBeam = scene.getMeshByName(
      "primal-distant-obelisk-beam-mesh-red",
    ) as Mesh | null;
    expect(distantRedBeam?.getTotalVertices()).toBe(8);
    expect(distantRedBeam?.getTotalIndices()).toBe(12);
    expect(distantRedBeam?.isWorldMatrixFrozen).toBe(true);
    expect(distantRedBeam?.doNotSyncBoundingInfo).toBe(true);
    expect(scene.getMeshByName("primal-distant-obelisk-beam-cross-red")).toBeNull();
    const obeliskBeamMat = scene.getMaterialByName(
      "primal-obelisk-beam-mat",
    ) as StandardMaterial | null;
    const goldBeaconMat = scene.getMaterialByName("primal-beacon-gold") as StandardMaterial | null;
    expect(obeliskBeamMat?.alphaMode).toBe(Constants.ALPHA_ADD);
    expect(obeliskBeamMat?.disableDepthWrite).toBe(true);
    expect(obeliskBeamMat?.diffuseTexture).toBe(world.getSharedSkyBeamTexture());
    expect(goldBeaconMat?.diffuseTexture).toBe(world.getSharedSkyBeamTexture());
    expect(
      Math.max(
        obeliskBeamMat?.emissiveColor.r ?? 0,
        obeliskBeamMat?.emissiveColor.g ?? 0,
        obeliskBeamMat?.emissiveColor.b ?? 0,
      ),
    ).toBeGreaterThan(1.2);
    expect(goldBeaconMat?.alphaMode).toBe(Constants.ALPHA_ADD);
    expect(
      Math.max(
        goldBeaconMat?.emissiveColor.r ?? 0,
        goldBeaconMat?.emissiveColor.g ?? 0,
        goldBeaconMat?.emissiveColor.b ?? 0,
      ),
    ).toBeGreaterThan(1.2);

    // 3. Driftwood keeps South Beach foreground (-18..-8, -72..-58) completely clean; pebbles are dense & receive shadows
    const driftwood = scene.getMeshByName("primal-beach-driftwood") as Mesh | null;
    expect(driftwood).toBeInstanceOf(Mesh);
    expect(driftwood?.receiveShadows).toBe(false);
    if (driftwood) {
      for (const mat of driftwood.thinInstanceGetWorldMatrices()) {
        const dx = mat.m[12] ?? 0;
        const dz = mat.m[14] ?? 0;
        const inForegroundBox = dx >= -18 && dx <= -8 && dz >= -72 && dz <= -58;
        expect(inForegroundBox).toBe(false);
      }
    }
    const beachPebbles = scene.getMeshByName("primal-beach-pebbles") as Mesh | null;
    expect(beachPebbles?.thinInstanceCount ?? 0).toBeGreaterThanOrEqual(240);
    expect(beachPebbles?.receiveShadows).toBe(false);

    // 4. Wait for compiled models -> ZERO ghost primal-grove-* meshes; unified harvestable batches carry ALL grove trees & boulders
    world.sync(baseSnap, 0.5);
    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });
    world.rebuildFromModels();
    world.sync(baseSnap, 1.0);

    expect(scene.meshes.filter((m) => m.name.startsWith("primal-grove-"))).toHaveLength(0);
    expect(world.getStaticShadowCasterCount()).toBeGreaterThan(0);
    expect(world.getCanopyShadowTreeCount()).toBeGreaterThan(0);
    expect(world.getCanopyShadowTreeCount()).toBeLessThanOrEqual(16);

    // Verify expanded unified harvestable counts across real ResourceNode ThinInstance batches
    const palmMainMesh = scene.meshes.find(
      (m): m is Mesh =>
        m instanceof Mesh &&
        m.name.startsWith("primal-batch-palm-tree") &&
        m.getTotalVertices() > 0,
    );
    const palmShadowMesh = scene.meshes.find(
      (m): m is Mesh =>
        m instanceof Mesh &&
        m.name.startsWith("primal-batch-shadow-palm-tree") &&
        m.getTotalVertices() > 0,
    );
    const jungleMainMesh = scene.meshes.find(
      (m): m is Mesh =>
        m instanceof Mesh &&
        m.name.startsWith("primal-batch-jungle-tree") &&
        m.getTotalVertices() > 0,
    );
    const jungleShadowMesh = scene.meshes.find(
      (m): m is Mesh =>
        m instanceof Mesh &&
        m.name.startsWith("primal-batch-shadow-jungle-tree") &&
        m.getTotalVertices() > 0,
    );
    const boulderBatchMesh = scene.meshes.find(
      (m): m is Mesh =>
        m instanceof Mesh &&
        m.name.startsWith("primal-batch-island-boulder") &&
        m.getTotalVertices() > 0,
    );
    const activePalms =
      (palmMainMesh?.thinInstanceCount ?? 0) + (palmShadowMesh?.thinInstanceCount ?? 0);
    const activeJungles =
      (jungleMainMesh?.thinInstanceCount ?? 0) + (jungleShadowMesh?.thinInstanceCount ?? 0);
    expect(activePalms).toBeGreaterThanOrEqual(40);
    expect(activeJungles).toBeGreaterThanOrEqual(50);
    expect(boulderBatchMesh?.thinInstanceCount ?? 0).toBeGreaterThanOrEqual(25);

    // Verify 1:1 visual-vs-simulation alignment (<= 0.01m drift) on every rendered tree & starter palm!
    const allTreeNodes = baseSnap.nodes.filter((n) => n.kind === "palm-tree");
    const renderedTreeMatrices = [
      ...(palmMainMesh?.thinInstanceGetWorldMatrices() ?? []),
      ...(palmShadowMesh?.thinInstanceGetWorldMatrices() ?? []),
      ...(jungleMainMesh?.thinInstanceGetWorldMatrices() ?? []),
      ...(jungleShadowMesh?.thinInstanceGetWorldMatrices() ?? []),
    ];
    expect(renderedTreeMatrices.length).toBeGreaterThanOrEqual(90);
    for (const mat of renderedTreeMatrices) {
      const rx = mat.m[12] ?? 0;
      const rz = mat.m[14] ?? 0;
      let minDist = Number.POSITIVE_INFINITY;
      for (const n of allTreeNodes) {
        const d = Math.hypot(rx - n.x, rz - n.z);
        if (d < minDist) {
          minDist = d;
        }
      }
      expect(minDist).toBeLessThanOrEqual(0.01);
    }
    // Starter palms palm-tree-6, palm-tree-7, palm-tree-8 render at their exact simulation coordinates (0.00m drift)
    for (const starterId of ["palm-tree-6", "palm-tree-7", "palm-tree-8"]) {
      const node = allTreeNodes.find((n) => n.id === starterId);
      expect(node).toBeDefined();
      if (node) {
        const foundMatch = renderedTreeMatrices.some(
          (mat) => Math.hypot((mat.m[12] ?? 0) - node.x, (mat.m[14] ?? 0) - node.z) <= 0.01,
        );
        expect(foundMatch).toBe(true);
      }
    }

    // Verify acquireShaker() applies the exact compiledTreeBoost (1.16x palm-tree, 1.26x jungle-tree) and 0.00m position parity
    const starterPalm = allTreeNodes.find((n) => n.id === "palm-tree-6");
    const inlandJungle = allTreeNodes.find((n) => n.z >= -20);
    expect(starterPalm).toBeDefined();
    expect(inlandJungle).toBeDefined();
    if (starterPalm && inlandJungle) {
      world.sync(
        {
          ...baseSnap,
          nodes: baseSnap.nodes.map((n) =>
            n.id === starterPalm.id || n.id === inlandJungle.id ? { ...n, hitShake: 0.85 } : n,
          ),
        },
        1.1,
      );
      const palmShaker = scene.getTransformNodeByName("primal-shaker-palm-tree-0");
      const jungleShaker = scene.getTransformNodeByName("primal-shaker-jungle-tree-0");
      expect(palmShaker?.isEnabled()).toBe(true);
      expect(palmShaker?.position.x).toBeCloseTo(starterPalm.x, 3);
      expect(palmShaker?.position.z).toBeCloseTo(starterPalm.z, 3);
      expect(palmShaker?.scaling.x).toBeCloseTo(starterPalm.scale * 1.16, 4);
      expect(palmShaker?.scaling.y).toBeCloseTo(starterPalm.scale * 1.16, 4);
      expect(jungleShaker?.isEnabled()).toBe(true);
      expect(jungleShaker?.position.x).toBeCloseTo(inlandJungle.x, 3);
      expect(jungleShaker?.position.z).toBeCloseTo(inlandJungle.z, 3);
      expect(jungleShaker?.scaling.x).toBeCloseTo(inlandJungle.scale * 1.26, 4);
      expect(jungleShaker?.scaling.y).toBeCloseTo(inlandJungle.scale * 1.26, 4);
      world.sync(baseSnap, 1.15);
    }

    // Verify backlit sunlit foliage translucency scales from noon (> 0) to night (0) on both grassMat and SpeedTree leaf materials
    const grassMat = scene.getMaterialByName("primal-grass-tufts-mat") as StandardMaterial | null;
    const palmLeafMat = (palmMainMesh?.material ?? null) as StandardMaterial | null;
    expect(palmLeafMat?.name).toBe("PalmFrondMat");
    expect(grassMat?.emissiveColor.g ?? 1).toBeCloseTo(0, 4);
    expect(palmLeafMat?.emissiveColor.g ?? 1).toBeCloseTo(0, 4);
    world.sync({ ...baseSnap, timeMinutes: 780 }, 1.2);
    expect(grassMat?.emissiveColor.r ?? 0).toBeCloseTo(0.11, 2);
    expect(grassMat?.emissiveColor.g ?? 0).toBeCloseTo(0.17, 2);
    expect(grassMat?.emissiveColor.b ?? 0).toBeCloseTo(0.06, 2);
    // Physically based leaves get their light from the sun and sky, so they need far less extra glow
    expect(palmLeafMat?.emissiveColor.g ?? 0).toBeCloseTo(0.066, 3);
    expect(palmLeafMat?.diffuseColor.g ?? 0).toBeGreaterThan(0.65);
    world.sync(baseSnap, 1.35);

    // Verify scrolling sky beam vOffset advances over time
    const beamTex = obeliskBeamMat?.diffuseTexture as { vOffset?: number } | null;
    const beamV1 = beamTex?.vOffset ?? 0;
    world.sync(baseSnap, 1.85);
    const beamV2 = beamTex?.vOffset ?? 0;
    expect(beamV2).not.toBeCloseTo(beamV1, 3);

    // 5. Single-mesh AI campfire gets 1 merged 3-quad additive volumetric flame mesh (12 verts / 6 tris) that survives fallback purge and shares campfireFlameTex
    expect(scene.getMeshByName("primal-camp-ai-flame-outer-st-camp-ai")).toBeNull();
    const flameMerged = scene.getMeshByName("primal-camp-ai-flame-st-camp-ai") as Mesh | null;
    const flameMat = flameMerged?.material as StandardMaterial | null;
    expect(flameMerged).toBeInstanceOf(Mesh);
    expect(flameMerged?.isEnabled()).toBe(true);
    expect(flameMerged?.getTotalVertices()).toBe(12);
    expect(flameMerged?.getTotalIndices()).toBe(18);
    expect(flameMerged?.doNotSyncBoundingInfo).toBe(true);
    expect(flameMerged?.material?.name).toBe("primal-camp-flame-volumetric-mat");
    expect(flameMat?.alphaMode).toBe(Constants.ALPHA_ADD);
    expect(flameMat?.disableDepthWrite).toBe(true);
    expect(flameMat?.needDepthPrePass).toBe(false);
    expect(flameMat?.backFaceCulling).toBe(false);
    expect(flameMat?.diffuseTexture).toBe(world.getSharedCampfireFlameTexture());

    // 6. Zero leaks on dispose()
    world.dispose();
    catalog.dispose();
    expect(world.getSharedCampfireFlameTexture()).toBeNull();
    expect(world.getSharedSkyBeamTexture()).toBeNull();
    expect(world.hasSsaoPipeline()).toBe(false);
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
    expect(worldTextures(scene)).toHaveLength(0);
    expect(scene.environmentTexture).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it("supports deferBuild progressive staging, shader warmup culling toggle, WebGL texture deduplication, waitForCriticalTexturesReady, and zero-leak partial disposal", async () => {
    const baseSnap = createTestSnapshot({
      timeMinutes: 780,
      structures: [makeStructure("st-camp-staged", "campfire", 2, -64, { lit: true })],
      beacons: [
        {
          id: "beacon-staged",
          tier: "blue",
          x: 34,
          z: -16,
          groundY: 2,
          currentY: 2,
          landed: true,
          looted: false,
        },
      ],
    });

    // 1. Immediate dispose() with deferBuild: true (0 stages executed) is a zero-leak no-op
    {
      const engine = new NullEngine();
      const scene = new Scene(engine);
      const catalog = new PrimalModelCatalog(scene, { autoLoad: false });
      const world = new PrimalWorldBuilder(scene, catalog, { deferBuild: true });

      expect(scene.lights).toHaveLength(0);
      expect(scene.meshes).toHaveLength(0);
      expect(worldTextures(scene)).toHaveLength(0);
      expect(scene.materials).toHaveLength(0);
      expect(world.getActiveLightCount()).toBe(0);
      expect(world.getTotalGrassTuftAnchorCount()).toBe(0);
      expect(world.getSharedCampfireFlameTexture()).toBeNull();
      expect(world.getSharedSkyBeamTexture()).toBeNull();

      // Calling sync/rebuilds/warmup/wait before staging are safe no-ops
      world.sync(baseSnap, 0.5);
      world.rebuildLandmarksFromModels();
      world.rebuildResourceBatchesFromModels();
      world.rebuildStructuresAndFinalizeModels();
      world.rebuildFromModels();
      world.setShaderWarmupActive(true);
      await world.waitForCriticalTexturesReady(50);

      world.dispose();
      world.dispose();
      catalog.dispose();
      expect(scene.meshes).toHaveLength(0);
      expect(scene.materials).toHaveLength(0);
      expect(scene.lights).toHaveLength(0);
      expect(worldTextures(scene)).toHaveLength(0);
      expect(scene.environmentTexture).toBeNull();
      scene.dispose();
      engine.dispose();
    }

    // 2. Partial-stage dispose() after buildEnvironmentAndPipelines() and after buildProceduralTextures()
    {
      const engine = new NullEngine();
      const scene = new Scene(engine);
      const catalog = new PrimalModelCatalog(scene, { autoLoad: false });
      const world = new PrimalWorldBuilder(scene, catalog, { deferBuild: true });

      world.buildEnvironmentAndPipelines();
      expect(scene.lights).toHaveLength(4);
      expect(scene.getMeshByName("primal-island-terrain")).toBeNull();
      expect(world.getSharedCampfireFlameTexture()).toBeNull();

      world.buildProceduralTextures();
      expect(world.getSharedCampfireFlameTexture()).not.toBeNull();
      expect(world.getSharedSkyBeamTexture()).not.toBeNull();
      expect(scene.getMeshByName("primal-island-terrain")).toBeNull();

      world.dispose();
      catalog.dispose();
      expect(scene.meshes).toHaveLength(0);
      expect(scene.materials).toHaveLength(0);
      expect(scene.lights).toHaveLength(0);
      expect(worldTextures(scene)).toHaveLength(0);
      expect(scene.environmentTexture).toBeNull();
      scene.dispose();
      engine.dispose();
    }

    // 3. Full progressive staged startup + staged model rebuilds + Stage 5 shader warmup culling override
    {
      const engine = new NullEngine();
      const scene = new Scene(engine);
      const loader = createMockLoader();
      const catalog = new PrimalModelCatalog(scene, { loader, autoLoad: false });
      const world = new PrimalWorldBuilder(scene, catalog, { deferBuild: true });

      world.buildEnvironmentAndPipelines();
      world.buildEnvironmentAndPipelines(); // idempotent
      world.buildProceduralTextures();
      world.buildProceduralTextures(); // idempotent
      await world.waitForCriticalTexturesReady(100);
      world.buildTerrainAndOcean();
      world.buildTerrainAndOcean(); // idempotent

      world.sync(baseSnap, 0.5);
      const metalRock = scene.getMeshByName("primal-metal-node-rock-proto") as Mesh | null;
      // On South Beach, distant Highland metal nodes (> 66m) are culled under normal play
      expect(metalRock?.thinInstanceCount).toBe(0);

      // Enabling Stage 5 shader warmup disables resource distance culling across the island
      world.setShaderWarmupActive(true);
      expect(metalRock?.thinInstanceCount ?? 0).toBeGreaterThanOrEqual(8);

      // Disabling warmup restores normal 66m culling immediately
      world.setShaderWarmupActive(false);
      expect(metalRock?.thinInstanceCount).toBe(0);

      // Staged model upgrades after progressive model streaming (including targeted Tier-2 upgradeLoadedModel)
      expect(world.upgradeLoadedModel("campfire")).toBe(false);
      await catalog.load({ concurrency: 12, yieldFrame: () => Promise.resolve() }).promise;
      expect(world.upgradeLoadedModel("alien-obelisk")).toBe(true);
      expect(world.upgradeLoadedModel("palm-tree")).toBe(true);
      expect(world.upgradeLoadedModel("campfire")).toBe(true);
      expect(world.upgradeLoadedModel("dodo")).toBe(false);
      world.rebuildLandmarksFromModels();
      world.rebuildResourceBatchesFromModels();
      world.rebuildStructuresAndFinalizeModels();
      world.sync(baseSnap, 1.0);

      expect(scene.transformNodes.some((n) => n.name.startsWith("primal-obelisk-glb"))).toBe(true);
      expect(scene.transformNodes.some((n) => n.name.startsWith("primal-beacon-staged"))).toBe(
        true,
      );
      expect(scene.transformNodes.some((n) => n.name.startsWith("primal-st-camp-staged"))).toBe(
        true,
      );

      world.dispose();
      catalog.dispose();
      expect(scene.meshes).toHaveLength(0);
      expect(scene.materials).toHaveLength(0);
      expect(scene.lights).toHaveLength(0);
      expect(worldTextures(scene)).toHaveLength(0);
      expect(scene.environmentTexture).toBeNull();
      scene.dispose();
      engine.dispose();
    }

    // 4. WebGL texture waste elimination & URL deduplication + waitForCriticalTexturesReady polling/cancellation
    {
      const engine = new NullEngine();
      const scene = new Scene(engine);
      const catalog = new PrimalModelCatalog(scene, { autoLoad: false });
      const world = new PrimalWorldBuilder(scene, catalog, { deferBuild: true });

      // Stage 1a safely on NullEngine, then exercise the WebGL texture/splat branch in Stage 1b/1c/2
      world.buildEnvironmentAndPipelines();
      Reflect.set(world, "isWebGl", true);
      world.buildProceduralTextures();

      // Unused basalt textures and redundant 512x512 procedural terrain diffuse/bump are skipped on WebGL
      expect(scene.textures.find((t) => t.name === "primal-basalt-albedo-tex")).toBeUndefined();
      expect(scene.textures.find((t) => t.name === "primal-basalt-normal-tex")).toBeUndefined();
      expect(scene.textures.find((t) => t.name === "primal-terrain-albedo-tex")).toBeUndefined();
      expect(scene.textures.find((t) => t.name === "primal-terrain-normal-tex")).toBeUndefined();
      expect(scene.textures.find((t) => t.name === "primal-terrain-specular-tex")).toBeUndefined();
      const causticTex = scene.textures.find((t) => t.name === "primal-underwater-caustic-tex");
      expect(causticTex).toBeDefined();

      // Coastal cliff albedo & normal URLs are loaded ONCE and reused inside terrainSplatTextures
      const cliffAlbedos = scene.textures.filter(
        (t) => t.name.includes("cliff") && t.name.includes("albedo"),
      );
      const cliffNormals = scene.textures.filter(
        (t) => t.name.includes("cliff") && t.name.includes("normal"),
      );
      expect(cliffAlbedos).toHaveLength(1);
      expect(cliffNormals).toHaveLength(1);

      // Campfire flame & sky beam URLs are loaded ONCE and exposed via shared getters
      expect(world.getSharedCampfireFlameTexture()?.name).toBe("primal-vfx-campfire-flame-tex");
      expect(world.getSharedSkyBeamTexture()?.name).toBe("primal-vfx-sky-beam-tex");

      // waitForCriticalTexturesReady polls yieldFrame until textures report ready (or cancelled)
      const splatRef = Reflect.get(world, "terrainSplatTextures") as {
        sandAlbedo: RawTexture;
        grassAlbedo: RawTexture;
        cliffAlbedo: RawTexture;
        sandNormal: RawTexture;
        grassNormal: RawTexture;
        cliffNormal: RawTexture;
        caustic: RawTexture;
      } | null;
      expect(splatRef).not.toBeNull();
      expect(splatRef?.cliffAlbedo).toBe(cliffAlbedos[0]);
      expect(splatRef?.cliffNormal).toBe(cliffNormals[0]);

      let readyFlag = false;
      if (splatRef) {
        for (const tex of Object.values(splatRef)) {
          vi.spyOn(tex, "isReady").mockImplementation(() => readyFlag);
        }
      }
      let yields = 0;
      await world.waitForCriticalTexturesReady(
        2000,
        () => {
          yields += 1;
          if (yields >= 2) {
            readyFlag = true;
          }
          return Promise.resolve();
        },
        () => false,
      );
      expect(yields).toBe(2);

      // Cancellation exits waitForCriticalTexturesReady immediately without hanging
      readyFlag = false;
      let cancelYields = 0;
      await world.waitForCriticalTexturesReady(
        5000,
        () => {
          cancelYields += 1;
          return Promise.resolve();
        },
        () => cancelYields >= 1,
      );
      expect(cancelYields).toBe(1);

      // Build terrain & dispose cleanly without double-disposing shared cliff textures
      world.buildTerrainAndOcean();
      expect(world.hasTerrainSplatPlugin()).toBe(true);
      const terrainMat = getPbrMaterial(scene, "primal-terrain-mat");
      expect(terrainMat.albedoTexture).toBeNull();
      expect(terrainMat.bumpTexture).toBeNull();
      const splat = terrainMat.pluginManager?.getPlugin("PrimalTerrainSplat");
      expect(
        splat instanceof PrimalTerrainSplatPlugin &&
          causticTex !== undefined &&
          splat.hasTexture(causticTex),
      ).toBe(true);

      world.dispose();
      catalog.dispose();
      expect(scene.meshes).toHaveLength(0);
      expect(scene.materials).toHaveLength(0);
      expect(scene.lights).toHaveLength(0);
      expect(worldTextures(scene)).toHaveLength(0);
      expect(scene.environmentTexture).toBeNull();
      scene.dispose();
      engine.dispose();
    }
  });

  it("uses standalone non-thin-instanced shaker meshes for metal-node, beach-stone, silica-pearl, and procedural boulder/bush fallbacks without leaking geometry or materials", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new PrimalModelCatalog(scene, { autoLoad: false });
    const world = new PrimalWorldBuilder(scene, catalog);
    const baseSnap = createTestSnapshot({ timeMinutes: 780 });

    const assertStandaloneShakerMesh = (mesh: Mesh, proto: Mesh): void => {
      expect(mesh).toBeInstanceOf(Mesh);
      expect(mesh).not.toBeInstanceOf(InstancedMesh);
      expect(mesh.isEnabled()).toBe(true);
      expect(mesh.isVisible).toBe(true);
      expect(mesh.isPickable).toBe(false);
      expect(mesh.hasThinInstances).toBe(false);
      expect(mesh.thinInstanceCount).toBe(0);
      expect(mesh.isWorldMatrixFrozen).toBe(false);
      expect(mesh.doNotSyncBoundingInfo).toBe(false);
      for (const attr of ["world0", "world1", "world2", "world3"]) {
        expect(mesh.isVerticesDataPresent(attr)).toBe(false);
      }
      expect(mesh.geometry).not.toBeNull();
      expect(mesh.geometry).not.toBe(proto.geometry);
      expect(mesh.material).toBe(proto.material);
      expect(proto.isVerticesDataPresent("world0")).toBe(true);
    };

    // 1. Highland Ridge: metal-node shaker stays standalone while sibling metal nodes remain thin-instanced
    const highlandSnap: PrimalSnapshot = {
      ...baseSnap,
      player: { ...baseSnap.player, x: 0, y: 10, z: 34 },
    };
    world.sync(highlandSnap, 0.5);

    const metalRockProto = scene.getMeshByName("primal-metal-node-rock-proto") as Mesh | null;
    const metalVeinProto = scene.getMeshByName("primal-metal-node-vein-proto") as Mesh | null;
    expect(metalRockProto).toBeInstanceOf(Mesh);
    expect(metalVeinProto).toBeInstanceOf(Mesh);
    if (!metalRockProto || !metalVeinProto) {
      throw new Error("Expected metal-node prototype meshes");
    }
    expect(metalRockProto.hasThinInstances).toBe(true);
    expect(metalVeinProto.hasThinInstances).toBe(true);
    const metalCountBefore = metalRockProto.thinInstanceCount;
    expect(metalCountBefore).toBeGreaterThanOrEqual(5);

    const activeMetalNode = highlandSnap.nodes.find(
      (n) =>
        n.kind === "metal-node" &&
        !n.depleted &&
        Math.hypot(n.x - highlandSnap.player.x, n.z - highlandSnap.player.z) <= 60,
    );
    expect(activeMetalNode).toBeDefined();
    if (!activeMetalNode) {
      throw new Error("Expected nearby Highland metal-node");
    }

    world.sync(
      {
        ...highlandSnap,
        nodes: highlandSnap.nodes.map((n) =>
          n.id === activeMetalNode.id ? { ...n, hitShake: 0.9 } : n,
        ),
      },
      0.75,
    );

    expect(metalRockProto.hasThinInstances).toBe(true);
    expect(metalRockProto.thinInstanceCount).toBe(metalCountBefore - 1);
    expect(metalVeinProto.thinInstanceCount).toBe(metalCountBefore - 1);

    const metalShakerRoot = scene.getTransformNodeByName("primal-shaker-metal-node-0");
    expect(metalShakerRoot?.isEnabled()).toBe(true);
    const shakeRock = scene.getMeshByName("primal-shake-metal-0") as Mesh | null;
    const shakeVein = scene.getMeshByName("primal-shake-vein-0") as Mesh | null;
    expect(shakeRock).toBeInstanceOf(Mesh);
    expect(shakeVein).toBeInstanceOf(Mesh);
    if (!shakeRock || !shakeVein) {
      throw new Error("Expected metal-node standalone shaker meshes");
    }
    assertStandaloneShakerMesh(shakeRock, metalRockProto);
    assertStandaloneShakerMesh(shakeVein, metalVeinProto);
    expect(shakeRock.position.y).toBeCloseTo(0.62, 4);
    expect(shakeRock.scaling.x).toBeCloseTo(1.22, 4);
    expect(shakeRock.scaling.y).toBeCloseTo(0.92, 4);
    expect(shakeRock.scaling.z).toBeCloseTo(1.08, 4);
    expect(shakeVein.position.y).toBeCloseTo(0.62, 4);
    expect(shakeVein.scaling.x).toBeCloseTo(1, 4);

    // Return hitShake to 0 -> shaker disables and ThinInstance count restores cleanly
    world.sync(highlandSnap, 1.0);
    expect(metalShakerRoot?.isEnabled()).toBe(false);
    expect(metalShakerRoot?.rotation.z).toBe(0);
    expect(metalRockProto.thinInstanceCount).toBe(metalCountBefore);
    expect(metalVeinProto.thinInstanceCount).toBe(metalCountBefore);

    // 2. South Beach: beach-stone, silica-pearl, and procedural fallback island-boulder & berry-bush shakers
    world.sync(baseSnap, 1.25);

    const beachStoneProto = scene.getMeshByName("primal-beach-stone-proto") as Mesh | null;
    const pearlShellProto = scene.getMeshByName("primal-silica-pearl-shell-proto") as Mesh | null;
    const pearlCoreProto = scene.getMeshByName("primal-silica-pearl-core-proto") as Mesh | null;
    const boulderProto = scene.getMeshByName("primal-boulder-proto") as Mesh | null;
    const bushFoliageProto = scene.getMeshByName("primal-bush-foliage-proto") as Mesh | null;
    const bushBerryProto = scene.getMeshByName("primal-bush-berry-proto") as Mesh | null;
    expect(beachStoneProto?.hasThinInstances).toBe(true);
    expect(pearlShellProto?.hasThinInstances).toBe(true);
    expect(pearlCoreProto?.hasThinInstances).toBe(true);
    expect(boulderProto?.hasThinInstances).toBe(true);
    expect(bushFoliageProto?.hasThinInstances).toBe(true);
    expect(bushBerryProto?.hasThinInstances).toBe(true);
    if (
      !beachStoneProto ||
      !pearlShellProto ||
      !pearlCoreProto ||
      !boulderProto ||
      !bushFoliageProto ||
      !bushBerryProto
    ) {
      throw new Error("Expected procedural resource prototype meshes");
    }

    const stoneCountBefore = beachStoneProto.thinInstanceCount;
    const pearlCountBefore = pearlCoreProto.thinInstanceCount;
    const boulderCountBefore = boulderProto.thinInstanceCount;
    const bushCountBefore = bushFoliageProto.thinInstanceCount;

    const findNearNode = (kind: ResourceNodeSnapshot["kind"], maxDist: number) =>
      baseSnap.nodes.find(
        (n) =>
          n.kind === kind &&
          !n.depleted &&
          Math.hypot(n.x - baseSnap.player.x, n.z - baseSnap.player.z) <= maxDist,
      );
    const stoneNode = findNearNode("beach-stone", 36);
    const pearlNode = findNearNode("silica-pearl", 55);
    const boulderNode = findNearNode("boulder", 60);
    const bushNode = findNearNode("berry-bush", 44);
    expect(stoneNode).toBeDefined();
    expect(pearlNode).toBeDefined();
    expect(boulderNode).toBeDefined();
    expect(bushNode).toBeDefined();
    if (!stoneNode || !pearlNode || !boulderNode || !bushNode) {
      throw new Error("Expected nearby South Beach procedural nodes");
    }

    const beachShakeIds = new Set([stoneNode.id, pearlNode.id, boulderNode.id, bushNode.id]);
    world.sync(
      {
        ...baseSnap,
        nodes: baseSnap.nodes.map((n) => (beachShakeIds.has(n.id) ? { ...n, hitShake: 0.9 } : n)),
      },
      1.5,
    );

    expect(beachStoneProto.thinInstanceCount).toBe(stoneCountBefore - 1);
    expect(pearlShellProto.thinInstanceCount).toBe(pearlCountBefore - 1);
    expect(pearlCoreProto.thinInstanceCount).toBe(pearlCountBefore - 1);
    expect(boulderProto.thinInstanceCount).toBe(boulderCountBefore - 1);
    expect(bushFoliageProto.thinInstanceCount).toBe(bushCountBefore - 1);
    expect(bushBerryProto.thinInstanceCount).toBe(bushCountBefore - 1);

    const shakeStone = scene.getMeshByName("primal-shake-stone-0") as Mesh | null;
    const shakePearl = scene.getMeshByName("primal-shake-pearl-0") as Mesh | null;
    const shakePearlCore = scene.getMeshByName("primal-shake-pearl-core-0") as Mesh | null;
    const shakeBoulder = scene.getMeshByName("primal-shake-boulder-0") as Mesh | null;
    const shakeBush = scene.getMeshByName("primal-shake-bush-0") as Mesh | null;
    const shakeBushBerry = scene.getMeshByName("primal-shake-bush-berry-0") as Mesh | null;
    expect(shakeStone).toBeInstanceOf(Mesh);
    expect(shakePearl).toBeInstanceOf(Mesh);
    expect(shakePearlCore).toBeInstanceOf(Mesh);
    expect(shakeBoulder).toBeInstanceOf(Mesh);
    expect(shakeBush).toBeInstanceOf(Mesh);
    expect(shakeBushBerry).toBeInstanceOf(Mesh);
    if (
      !shakeStone ||
      !shakePearl ||
      !shakePearlCore ||
      !shakeBoulder ||
      !shakeBush ||
      !shakeBushBerry
    ) {
      throw new Error("Expected all procedural standalone shaker meshes");
    }

    assertStandaloneShakerMesh(shakeStone, beachStoneProto);
    assertStandaloneShakerMesh(shakePearl, pearlShellProto);
    assertStandaloneShakerMesh(shakePearlCore, pearlCoreProto);
    assertStandaloneShakerMesh(shakeBoulder, boulderProto);
    assertStandaloneShakerMesh(shakeBush, bushFoliageProto);
    assertStandaloneShakerMesh(shakeBushBerry, bushBerryProto);

    expect(shakeStone.position.y).toBeCloseTo(0.16, 4);
    expect(shakeStone.scaling.x).toBeCloseTo(1.3, 4);
    expect(shakePearlCore.position.y).toBeCloseTo(0.28, 4);
    expect(shakePearlCore.position.z).toBeCloseTo(0.04, 4);
    expect(shakeBoulder.position.y).toBeCloseTo(0.58, 4);
    expect(shakeBush.position.y).toBeCloseTo(0.44, 4);
    expect(shakeBushBerry.position.x).toBeCloseTo(0.32, 4);
    expect(shakeBushBerry.position.y).toBeCloseTo(0.72, 4);
    expect(shakeBushBerry.position.z).toBeCloseTo(0.24, 4);

    // Return hitShake to 0 -> ThinInstance counts restore cleanly across all batches
    world.sync(baseSnap, 1.75);
    expect(beachStoneProto.thinInstanceCount).toBe(stoneCountBefore);
    expect(pearlCoreProto.thinInstanceCount).toBe(pearlCountBefore);
    expect(boulderProto.thinInstanceCount).toBe(boulderCountBefore);
    expect(bushFoliageProto.thinInstanceCount).toBe(bushCountBefore);
    expect(bushBerryProto.thinInstanceCount).toBe(bushCountBefore);

    // Resetting worldRevision disposes cloned shaker geometries without disposing shared prototype materials
    world.sync({ ...baseSnap, worldRevision: 2 }, 2.0);
    expect(scene.getMeshByName("primal-shake-metal-0")).toBeNull();
    expect(scene.getMeshByName("primal-shake-bush-berry-0")).toBeNull();
    expect(metalRockProto.material?.name).toBe("primal-metal-node-rock-mat");
    expect(scene.getMaterialByName("primal-metal-node-rock-mat")).not.toBeNull();

    // Final dispose leaves zero mesh, material, light, texture, or geometry leaks
    world.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(scene.lights).toHaveLength(0);
    expect(worldTextures(scene)).toHaveLength(0);
    expect(scene.geometries).toHaveLength(0);
    expect(scene.environmentTexture).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it("builds every player-built tier from physically based materials that stay matte and readable", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new PrimalModelCatalog(scene, { autoLoad: false });
    const world = new PrimalWorldBuilder(scene, catalog);

    // StandardMaterial clips sun plus sky light at white and drops to black in shade; PBR keeps both
    for (const tier of ["thatch", "wood", "stone", "trim", "door"]) {
      const mat = getPbrMaterial(scene, `primal-modular-${tier}-mat`);
      expect(mat.metallic).toBe(0);
      expect(mat.roughness ?? 0).toBeGreaterThanOrEqual(0.8);
      expect(mat.maxSimultaneousLights).toBeLessThanOrEqual(4);
    }

    world.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("hides distant scenery with one haze: ambient occlusion fades out first and the sky goes overcast in fog and rain", () => {
    // Occlusion must be gone well before the fog closes, or trunks stay dark inside pale canopies
    for (const [start, end] of [
      [12, 74],
      [40, 185],
      [78, 340],
    ] as const) {
      const range = computeAmbientOcclusionRange(start, end);
      expect(range).toBeGreaterThan(start);
      expect(range).toBeLessThan(end);
    }
    expect(computeAmbientOcclusionRange(100, 2000)).toBe(180);

    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new PrimalModelCatalog(scene, { autoLoad: false });
    const world = new PrimalWorldBuilder(scene, catalog);
    const baseSnap = createTestSnapshot({ timeMinutes: 780 });
    const readSkyHaze = (matName: string): { overcast: number; haze: Color3 } => {
      const plugin = scene
        .getMaterialByName(matName)
        ?.pluginManager?.getPlugin<PrimalSkyHazePlugin>("PrimalSkyHaze");
      if (!(plugin instanceof PrimalSkyHazePlugin)) {
        throw new Error("Expected sky dome haze plugin");
      }
      const haze = new Color3();
      let overcast = -1;
      plugin.bindForSubMesh({
        updateColor3: (_name: string, color: Color3) => haze.copyFrom(color),
        updateFloat2: (_name: string, x: number) => {
          overcast = x;
        },
      } as unknown as UniformBuffer);
      return { overcast, haze };
    };

    for (const [weather, low, high] of [
      ["clear", 0, 0],
      ["rain", 0.85, 1],
      ["fog", 0.85, 1],
    ] as const) {
      world.sync(withWeather(baseSnap, weather), 2);
      for (const dome of ["primal-sky-dome-base-mat", "primal-sky-dome-blend-mat"]) {
        const { overcast, haze } = readSkyHaze(dome);
        expect(overcast).toBeGreaterThanOrEqual(low);
        expect(overcast).toBeLessThanOrEqual(high);
        expect(haze.equalsWithEpsilon(scene.fogColor, 1e-4)).toBe(true);
      }
    }

    world.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("keeps landmark haze in range and replaces scene fog on far landmarks", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const haze = new FarHazeState();
    haze.set(new Color3(0.2, 0.3, 0.4), 90, 60);
    expect(haze.end).toBeGreaterThan(haze.start); // Never a zero or negative divisor in the shader
    const mat = new PBRMaterial("probe-far-haze", scene);
    const plugin = new PrimalFarHazePlugin(mat, haze);
    expect(plugin.getHaze()).toBe(haze);
    expect(mat.fogEnabled).toBe(false);
    expect(plugin.getCustomCode("vertex")).toBeNull();
    expect(plugin.getCustomCode("fragment")?.["CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR"]).toContain(
      "farHazeColor",
    );
    scene.dispose();
    engine.dispose();
  });

  it("refreshes frozen physically based materials only when the ambient light visibly changes", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new PrimalModelCatalog(scene, { autoLoad: false });
    const world = new PrimalWorldBuilder(scene, catalog);
    const baseSnap = createTestSnapshot({ timeMinutes: 780 });
    world.sync(baseSnap, 1);

    const pebbleMat = scene.getMeshByName("primal-beach-pebbles")?.material;
    expect(pebbleMat?.isFrozen).toBe(true);
    if (!pebbleMat) {
      throw new Error("Expected pebble material");
    }
    const dirtySpy = vi.spyOn(pebbleMat, "markDirty");
    world.sync({ ...baseSnap, timeMinutes: 781 }, 1.1);
    expect(dirtySpy).not.toHaveBeenCalled();
    world.sync({ ...baseSnap, timeMinutes: 1350 }, 1.2);
    expect(dirtySpy).toHaveBeenCalledTimes(1);
    expect(pebbleMat.isFrozen).toBe(true);

    world.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("reuses the loaded obelisk and boulder models for the red and blue obelisks and metal nodes without leaks", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const loadCount = vi.fn();
    const loader = (_source: string | ArrayBufferView, targetScene: Scene) => {
      loadCount();
      const hullMat = new PBRMaterial("ModelHullMat", targetScene);
      const container = {
        materials: [hullMat],
        meshes: [],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("Root"), targetScene);
          const hull = CreateBox(nameFn("Hull"), { size: 2 }, targetScene);
          hull.material = hullMat;
          hull.parent = rootNode;
          return {
            rootNodes: [rootNode],
            animationGroups: [],
            dispose: () => {
              hull.dispose();
              rootNode.dispose();
            },
          };
        },
        dispose: () => {
          hullMat.dispose();
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    };
    const catalog = new PrimalModelCatalog(scene, { loader });
    const world = new PrimalWorldBuilder(scene, catalog);
    const metalRock = scene.getMeshByName("primal-metal-node-rock-proto");
    const rockVertsBefore = metalRock instanceof Mesh ? metalRock.getTotalVertices() : 0;

    // Until the model arrives each obelisk shows a simple stand-in on its rock islet
    for (const id of ["red", "blue"]) {
      expect(scene.getMeshByName(`primal-distant-obelisk-${id}`)).toBeInstanceOf(Mesh);
      expect(scene.getMeshByName(`primal-distant-obelisk-islet-${id}`)).toBeInstanceOf(Mesh);
    }

    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });
    const loadsBeforeUpgrade = loadCount.mock.calls.length;
    world.rebuildFromModels();
    expect(loadCount.mock.calls.length).toBe(loadsBeforeUpgrade);

    const glows: Color3[] = [];
    for (const id of ["red", "blue"]) {
      expect(scene.getMeshByName(`primal-distant-obelisk-${id}`)).toBeNull();
      expect(scene.getMeshByName(`primal-distant-obelisk-islet-${id}`)).toBeInstanceOf(Mesh);
      const mat = getPbrMaterial(scene, `primal-distant-obelisk-mat-${id}`);
      expect(mat.fogEnabled).toBe(false);
      const glow = mat.pluginManager?.getPlugin("PrimalObeliskGlow");
      if (!(glow instanceof PrimalObeliskGlowPlugin)) {
        throw new Error("Expected obelisk glow plugin");
      }
      glows.push(glow.getGlow());
      // The beam texture is painted cyan, so it may only shape the beam and never colour it
      const beam = scene.getMaterialByName(`primal-distant-obelisk-beam-${id}`);
      if (!(beam instanceof StandardMaterial)) {
        throw new Error("Expected distant beam material");
      }
      expect(beam.diffuseTexture).toBeNull();
      expect(beam.opacityTexture).toBe(world.getSharedSkyBeamTexture());
      expect(beam.opacityTexture?.getAlphaFromRGB).toBe(true);
      const [strong, weak] =
        id === "red"
          ? [beam.emissiveColor.r, beam.emissiveColor.b]
          : [beam.emissiveColor.b, beam.emissiveColor.r];
      expect(strong).toBeGreaterThan(weak * 3);
    }
    expect(glows[0]?.r ?? 0).toBeGreaterThan(glows[0]?.b ?? 1);
    expect(glows[1]?.b ?? 0).toBeGreaterThan(glows[1]?.r ?? 1);

    // The metal rock takes the boulder's shape in place, and its temporary source is gone
    expect(metalRock instanceof Mesh ? metalRock.getTotalVertices() : 0).toBe(24);
    expect(rockVertsBefore).not.toBe(24);
    expect(scene.meshes.some((m) => m.name.includes("primal-metal-node-source"))).toBe(false);

    world.dispose();
    catalog.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);
    expect(worldTextures(scene)).toHaveLength(0);
    expect(scene.geometries).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("drives moving caustics from the sun at the surface and stronger ones underwater", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new PrimalModelCatalog(scene, { autoLoad: false });
    const world = new PrimalWorldBuilder(scene, catalog, { deferBuild: true });
    world.buildEnvironmentAndPipelines();
    Reflect.set(world, "isWebGl", true);
    world.buildProceduralTextures();
    world.buildTerrainAndOcean();
    const splat = getPbrMaterial(scene, "primal-terrain-mat").pluginManager?.getPlugin(
      "PrimalTerrainSplat",
    );
    if (!(splat instanceof PrimalTerrainSplatPlugin)) {
      throw new Error("Expected terrain splat plugin");
    }
    const day = createTestSnapshot({ timeMinutes: 780 });

    world.sync(day, 1);
    const sunny = splat.getCausticStrength();
    expect(sunny).toBeGreaterThan(0);
    world.sync(withWeather(day, "rain"), 2);
    expect(splat.getCausticStrength()).toBeLessThan(sunny * 0.5);
    world.sync({ ...day, timeMinutes: 1350 }, 3);
    expect(splat.getCausticStrength()).toBeCloseTo(0, 3);
    world.sync(
      { ...day, player: { ...day.player, y: -1.2, z: -94, inWater: true, underwater: true } },
      4,
    );
    expect(splat.getCausticStrength()).toBeGreaterThan(sunny);

    world.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });
});
