import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import { WATER_Y } from "./constants.ts";
import { ArkModelCatalog } from "./modelCatalog.ts";
import { ArkSimulation, createIdleSimInput } from "./simulation.ts";
import type { ArkSnapshot, StructureKind, WeatherKind } from "./types.ts";
import { ArkWorldBuilder } from "./worldBuilder.ts";

function createMockLoader() {
  return vi.fn((_source: string | ArrayBufferView, targetScene: Scene) => {
    const container = {
      materials: [],
      meshes: [],
      instantiateModelsToScene: (nameFn: (n: string) => string) => {
        const rootNode = new TransformNode(nameFn("Root"), targetScene);
        const childMesh = new Mesh(nameFn("CampfireFlameOuter"), targetScene);
        childMesh.parent = rootNode;
        return {
          rootNodes: [rootNode],
          animationGroups: [],
          dispose: () => {
            childMesh.dispose();
            rootNode.dispose();
          },
        };
      },
      dispose: () => {},
    } as unknown as AssetContainer;
    return Promise.resolve(container);
  });
}

function withWeather(snapshot: ArkSnapshot, weather: WeatherKind): ArkSnapshot {
  return { ...snapshot, weather };
}

describe("ArkWorldBuilder", () => {
  it("constructs procedural IBL, textured frozen terrain, ThinInstance foliage, distant Obelisks, and respects <= 4 active lights", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new ArkModelCatalog(scene);
    const world = new ArkWorldBuilder(scene, catalog);
    const sim = new ArkSimulation(null);

    // Procedural IBL is created and attached to scene
    expect(scene.environmentTexture).not.toBeNull();
    expect(scene.environmentIntensity).toBeGreaterThan(0.5);

    // Terrain mesh is unindexed, world-matrix frozen, textured, and its 4-light material stays UNFROZEN for night firelight
    const terrain = scene.getMeshByName("ark-island-terrain");
    expect(terrain).toBeInstanceOf(Mesh);
    expect(terrain instanceof Mesh ? terrain.isUnIndexed : false).toBe(true);
    expect(terrain?.isWorldMatrixFrozen).toBe(true);
    expect(terrain?.material).toBeInstanceOf(StandardMaterial);
    const terrainMat = terrain?.material as StandardMaterial;
    expect(terrainMat.diffuseTexture).not.toBeNull();
    expect(terrainMat.maxSimultaneousLights).toBe(4);
    expect(terrainMat.isFrozen).toBe(false);

    // ThinInstance ground cover (beach pebbles + jungle grass tufts) & clouds/stars exist
    const pebbles = scene.getMeshByName("ark-beach-pebbles");
    const grass = scene.getMeshByName("ark-grass-tufts");
    const clouds = scene.getMeshByName("ark-clouds");
    const starfield = scene.getMeshByName("ark-starfield");
    expect(pebbles instanceof Mesh ? pebbles.thinInstanceCount : 0).toBeGreaterThanOrEqual(150);
    expect(grass instanceof Mesh ? grass.thinInstanceCount : 0).toBeGreaterThanOrEqual(200);
    expect(clouds instanceof Mesh ? clouds.thinInstanceCount : 0).toBe(36);
    expect(starfield instanceof Mesh ? starfield.thinInstanceCount : 0).toBe(160);
    expect(pebbles?.isWorldMatrixFrozen).toBe(true);
    expect(grass?.isWorldMatrixFrozen).toBe(true);
    expect((pebbles?.material as StandardMaterial | null)?.isFrozen).toBe(false);
    // Grass tufts stay unfrozen with 4-light support so beach/jungle grass catches warm night firelight
    const grassMat = grass?.material as StandardMaterial | null;
    expect(grassMat?.isFrozen).toBe(false);
    expect(grassMat?.maxSimultaneousLights).toBe(4);

    // Distant Red & Blue horizon Obelisks have grounded cliff plinths, exposed plasma cores & crisp skybeams
    const redObelisk = scene.getMeshByName("ark-distant-obelisk-red");
    const blueObelisk = scene.getMeshByName("ark-distant-obelisk-blue");
    expect(redObelisk).not.toBeNull();
    expect(blueObelisk).not.toBeNull();
    expect(redObelisk?.isWorldMatrixFrozen).toBe(true);
    expect(blueObelisk?.isWorldMatrixFrozen).toBe(true);
    expect(scene.getMeshByName("ark-distant-obelisk-plinth-red")?.isWorldMatrixFrozen).toBe(true);
    expect(scene.getMeshByName("ark-distant-obelisk-plinth-blue")?.isWorldMatrixFrozen).toBe(true);
    expect(scene.getMeshByName("ark-distant-obelisk-core-mesh-red")).not.toBeNull();
    expect(scene.getMeshByName("ark-distant-obelisk-beam-inner-mesh-red")).not.toBeNull();
    expect(scene.getMeshByName("ark-distant-obelisk-beam-inner-mesh-blue")).not.toBeNull();

    // Organic shoreline foam sorts deterministically above ocean water with crisp alpha, zOffset = -3 & wide surf span
    const ocean = scene.getMeshByName("ark-ocean-water");
    const foam = scene.getMeshByName("ark-shore-foam");
    expect(ocean).not.toBeNull();
    expect(foam).not.toBeNull();
    expect(foam?.alphaIndex).toBe(2);
    expect(foam?.alphaIndex).toBeGreaterThan(ocean?.alphaIndex ?? 0);
    expect((foam?.material as StandardMaterial | null)?.zOffset).toBe(-3);
    const foamPositions = foam instanceof Mesh ? foam.getVerticesData("position") : null;
    expect(foamPositions).not.toBeNull();
    if (foamPositions) {
      // First inner/outer vertex pair spans >= 13m seaward and outer edge floats cleanly at WATER_Y + 0.085
      const rIn = Math.hypot(foamPositions[0] ?? 0, foamPositions[2] ?? 0);
      const rOut = Math.hypot(foamPositions[3] ?? 0, foamPositions[5] ?? 0);
      expect(rOut - rIn).toBeGreaterThanOrEqual(13.5);
      expect(foamPositions[4]).toBeCloseTo(WATER_Y + 0.085, 4);
    }

    // Batched campfire embers (ThinInstance) & instanced billboarded smoke puffs
    const embersMesh = scene.getMeshByName("ark-campfire-embers");
    expect(embersMesh instanceof Mesh ? embersMesh.thinInstanceCount : 0).toBe(10);
    const smokeProto = scene.getMeshByName("ark-campfire-smoke-proto");
    expect(smokeProto?.isEnabled()).toBe(false);
    const smokeWisp = scene.getMeshByName("ark-campfire-smoke-0");
    expect(smokeWisp).toBeInstanceOf(InstancedMesh);
    expect(smokeWisp?.billboardMode).toBe(Mesh.BILLBOARDMODE_ALL);
    const smokeMat = smokeWisp?.material as StandardMaterial | null;
    expect(smokeMat?.opacityTexture).not.toBeNull();
    expect(smokeMat?.alpha).toBeLessThanOrEqual(0.32);

    // Instanced soaring Pteranodons (2 disabled prototypes batching 4 bodies + 8 wings)
    const pteraBodyProto = scene.getMeshByName("ark-ptera-body-proto");
    const pteraWingProto = scene.getMeshByName("ark-ptera-wing-proto");
    expect(pteraBodyProto?.isEnabled()).toBe(false);
    expect(pteraWingProto?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("ark-ptera-body-0")).toBeInstanceOf(InstancedMesh);
    expect(scene.getMeshByName("ark-ptera-lwing-0")).toBeInstanceOf(InstancedMesh);
    expect(scene.getMeshByName("ark-ptera-rwing-0")).toBeInstanceOf(InstancedMesh);

    // Sun & Moon disc materials disable fog and are frozen
    const sunDisc = scene.getMeshByName("ark-sun-disc");
    const moonDisc = scene.getMeshByName("ark-moon-disc");
    expect(sunDisc?.material).toBeInstanceOf(StandardMaterial);
    expect(moonDisc?.material).toBeInstanceOf(StandardMaterial);
    expect((sunDisc?.material as StandardMaterial).fogEnabled).toBe(false);
    expect((sunDisc?.material as StandardMaterial).isFrozen).toBe(true);
    expect((moonDisc?.material as StandardMaterial).fogEnabled).toBe(false);
    expect((moonDisc?.material as StandardMaterial).isFrozen).toBe(true);

    // Unused campfire & torch lights start disabled (only hemi + sun = 2 active lights)
    expect(world.getActiveLightCount()).toBe(2);
    expect(world.isCampfireLightEnabled()).toBe(false);
    expect(world.isTorchLightEnabled()).toBe(false);

    sim.startNewRun();
    world.sync(sim.getSnapshot(), 0.5);
    expect(world.getResourceNodeCount()).toBeGreaterThan(50);

    // Contact shadow batch is populated for resource nodes
    const shadows = scene.getMeshByName("ark-prop-shadows");
    expect(shadows instanceof Mesh ? shadows.thinInstanceCount : 0).toBeGreaterThan(40);

    // Day-Night keyframes smoothly update clearColor, IBL environmentIntensity, and starfield visibility
    sim.setTimeMinutes(360); // Dawn
    world.sync(sim.getSnapshot(), 1.0);
    const dawnB = scene.clearColor.b;

    sim.setTimeMinutes(780); // Midday
    world.sync(sim.getSnapshot(), 1.5);
    const dayB = scene.clearColor.b;
    const dayEnv = scene.environmentIntensity;
    expect(starfield?.isEnabled()).toBe(false);

    sim.setTimeMinutes(1095); // Dusk
    world.sync(sim.getSnapshot(), 2.0);
    const duskR = scene.clearColor.r;

    sim.setTimeMinutes(1350); // Night
    world.sync(sim.getSnapshot(), 2.5);
    const nightB = scene.clearColor.b;
    const nightEnv = scene.environmentIntensity;
    expect(starfield?.isEnabled()).toBe(true);

    expect(dayB).toBeGreaterThan(nightB);
    expect(duskR).toBeGreaterThan(nightB);
    expect(dawnB).toBeGreaterThan(0);
    expect(dayEnv).toBeGreaterThan(nightEnv);
    expect(nightEnv).toBeGreaterThanOrEqual(0.38);

    // Placing a lit Campfire nearby enables campfireLight + fire-pool + ember/smoke particles (3 active lights)
    const snapBefore = sim.getSnapshot();
    sim.placeStructureDirect("campfire", snapBefore.player.x + 2, snapBefore.player.z + 2, 0);
    sim.placeStructureDirect("thatch-hut", snapBefore.player.x - 5, snapBefore.player.z + 4, 0.4);
    world.sync(sim.getSnapshot(), 3.0);
    expect(world.getStructureCount()).toBe(2);
    expect(world.isCampfireLightEnabled()).toBe(true);
    expect(world.getActiveLightCount()).toBe(3);
    const campLight = scene.getLightByName("ark-campfire-light");
    expect(campLight?.intensity).toBeGreaterThanOrEqual(4.2);
    const fireParticles = scene.getTransformNodeByName("ark-campfire-particles-root");
    expect(fireParticles?.isEnabled()).toBe(true);

    // Equipping Torch enables torchLight (4 active lights max — strict <= 4 budget)
    sim.grantStarterKit();
    sim.selectHotbarSlot(4); // slot 4 is Torch
    world.sync(sim.getSnapshot(), 3.5);
    expect(world.isTorchLightEnabled()).toBe(true);
    expect(world.getActiveLightCount()).toBe(4);
    const torchLight = scene.getLightByName("ark-torch-light");
    expect(torchLight?.intensity).toBeGreaterThanOrEqual(2.9);

    // Midday sunlight smoothly attenuates campfireLight & torchLight so sunlit boulders never blow out yellow
    sim.setTimeMinutes(780); // High Noon (sunVisible = 1.0)
    world.sync(sim.getSnapshot(), 3.75);
    expect(world.getActiveLightCount()).toBe(4);
    expect(campLight?.intensity).toBeGreaterThanOrEqual(0.5);
    expect(campLight?.intensity).toBeLessThanOrEqual(1.0);
    expect(torchLight?.intensity).toBeGreaterThanOrEqual(0.3);
    expect(torchLight?.intensity).toBeLessThanOrEqual(0.6);

    // Returning to night ramps campfireLight & torchLight back up to rich warm firelight wash
    sim.setTimeMinutes(1350); // Night (sunVisible = 0)
    world.sync(sim.getSnapshot(), 3.9);
    expect(campLight?.intensity).toBeGreaterThanOrEqual(4.2);
    expect(torchLight?.intensity).toBeGreaterThanOrEqual(2.9);

    // Move far from campfire (>30m) & switch off Torch -> drops back to 2 active lights
    sim.setPlayerPose(0, 14.5, 60, 0, 0);
    sim.selectHotbarSlot(0);
    world.sync(sim.getSnapshot(), 4.0);
    expect(world.isCampfireLightEnabled()).toBe(false);
    expect(world.isTorchLightEnabled()).toBe(false);
    expect(world.getActiveLightCount()).toBe(2);
    expect(fireParticles?.isEnabled()).toBe(false);

    // Exercise Death Beacon, Placement Ghost & Supply Beacons
    sim.triggerDeath();
    world.sync(sim.getSnapshot(), 4.5);
    sim.respawnPlayer();
    sim.grantStarterKit();
    sim.craftRecipe("campfire"); // enters placement mode
    world.sync(sim.getSnapshot(), 5.0);

    // Step enough time for a Supply Beacon to spawn
    sim.resetRun();
    for (let i = 0; i < 140; i += 1) {
      sim.step(0.05, createIdleSimInput());
    }
    world.sync(sim.getSnapshot(), 6.0);
    expect(world.getBeaconCount()).toBeGreaterThanOrEqual(1);

    // Clean worldRevision reset & idempotent dispose
    sim.resetRun();
    world.sync(sim.getSnapshot(), 6.5);
    expect(world.getStructureCount()).toBe(0);

    world.dispose();
    world.dispose();
    // Post-dispose sync/rebuild safely no-op
    world.rebuildFromModels();
    world.sync(sim.getSnapshot(), 7.0);
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("handles rain and fog weather transitions, new structures (storage-box, wood-shelter), demolition, and rotatable ghosts", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new ArkModelCatalog(scene);
    const world = new ArkWorldBuilder(scene, catalog);
    const sim = new ArkSimulation(null);

    sim.startNewRun();
    sim.setTimeMinutes(780); // Midday
    const baseSnap = sim.getSnapshot();
    world.sync(withWeather(baseSnap, "clear"), 1.0);

    const rainRoot = scene.getTransformNodeByName("ark-rain-root");
    const clearFogEnd = scene.fogEnd;
    const clearEnv = scene.environmentIntensity;
    expect(rainRoot?.isEnabled()).toBe(false);

    // Switch to rain -> rain volume enabled, fog tightens, IBL dims slightly
    world.sync(withWeather(baseSnap, "rain"), 2.0);
    expect(rainRoot?.isEnabled()).toBe(true);
    expect(scene.fogEnd).toBeLessThan(clearFogEnd);
    expect(scene.environmentIntensity).toBeLessThan(clearEnv);
    expect(world.getActiveLightCount()).toBeLessThanOrEqual(4);

    // Switch to fog -> rain volume disabled, dense coastal mist fog active
    world.sync(withWeather(baseSnap, "fog"), 3.0);
    expect(rainRoot?.isEnabled()).toBe(false);
    expect(scene.fogStart).toBe(12);
    expect(scene.fogEnd).toBe(74);

    // Night fog branch
    sim.setTimeMinutes(1350);
    world.sync(withWeather(sim.getSnapshot(), "fog"), 3.5);
    expect(scene.fogEnd).toBe(74);

    // Render all 4 structure types (campfire, thatch-hut, storage-box, wood-shelter) & verify demolition cleanup
    const withStructures: ArkSnapshot = {
      ...baseSnap,
      structures: [
        { id: "st-camp", kind: "campfire", x: 2, y: 1.85, z: -64, yaw: 0, lit: true },
        { id: "st-hut", kind: "thatch-hut", x: -6, y: 1.85, z: -64, yaw: 0.4, lit: false },
        { id: "st-box", kind: "storage-box", x: 5, y: 1.85, z: -63, yaw: 1.2, lit: false },
        { id: "st-wood", kind: "wood-shelter", x: -12, y: 1.85, z: -62, yaw: 0.8, lit: false },
      ],
    };
    world.sync(withStructures, 4.0);
    expect(world.getStructureCount()).toBe(4);
    expect(scene.getMeshByName("ark-fire-pool-st-camp")?.isEnabled()).toBe(true);
    const shelterDeck = scene.getMeshByName("ark-wood-shelter-deck-st-wood");
    const shelterWalls = scene.getMeshByName("ark-wood-shelter-walls-st-wood");
    const shelterTrim = scene.getMeshByName("ark-wood-shelter-trim-st-wood");
    const shelterRoof = scene.getMeshByName("ark-wood-shelter-roof-st-wood");
    const shelterWindows = scene.getMeshByName("ark-wood-shelter-windows-st-wood");
    expect(shelterDeck?.isWorldMatrixFrozen).toBe(true);
    expect(shelterWalls?.isWorldMatrixFrozen).toBe(true);
    expect(shelterTrim?.isWorldMatrixFrozen).toBe(true);
    expect(shelterRoof?.isWorldMatrixFrozen).toBe(true);
    expect(shelterWindows?.isWorldMatrixFrozen).toBe(true);
    // Lit wood-shelter materials stay unfrozen (4-light) and carry wood-grain detail texture
    expect((shelterWalls?.material as StandardMaterial | null)?.isFrozen).toBe(false);
    expect((shelterWalls?.material as StandardMaterial | null)?.diffuseTexture).not.toBeNull();
    expect((shelterDeck?.material as StandardMaterial | null)?.isFrozen).toBe(false);
    expect((shelterRoof?.material as StandardMaterial | null)?.isFrozen).toBe(false);

    // Extinguish campfire -> fire pool disables; demolish storage-box & wood-shelter -> cleanly disposed
    const afterDemolish: ArkSnapshot = {
      ...baseSnap,
      structures: [{ id: "st-camp", kind: "campfire", x: 2, y: 1.85, z: -64, yaw: 0, lit: false }],
    };
    world.sync(afterDemolish, 4.5);
    expect(world.getStructureCount()).toBe(1);
    expect(scene.getMeshByName("ark-fire-pool-st-camp")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("ark-wood-shelter-deck-st-wood")).toBeNull();
    expect(scene.getMeshByName("ark-wood-shelter-windows-st-wood")).toBeNull();
    expect(scene.getTransformNodeByName("ark-struct-st-box")).toBeNull();

    // Sandbox recycled supply beacon refreshes beam & ring materials when tier changes on same pad id
    const greenBeaconSnap: ArkSnapshot = {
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
    };
    world.sync(greenBeaconSnap, 4.7);
    const beaconBeam = scene.getMeshByName("ark-beacon-beam-beacon-pad-1");
    const beaconRing = scene.getMeshByName("ark-beacon-ring-beacon-pad-1");
    expect(beaconBeam?.material?.name).toBe("ark-beacon-green");
    expect(beaconRing?.material?.name).toBe("ark-beacon-green");

    const recycledGoldBeaconSnap: ArkSnapshot = {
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
    };
    world.sync(recycledGoldBeaconSnap, 4.9);
    expect(beaconBeam?.material?.name).toBe("ark-beacon-gold");
    expect(beaconRing?.material?.name).toBe("ark-beacon-gold");

    // Test rotatable placement ghost for all 4 structure kinds + valid/invalid tinting
    const ghostRoot = scene.getTransformNodeByName("ark-placement-ghost-root");
    const ghostKinds: readonly StructureKind[] = [
      "campfire",
      "thatch-hut",
      "storage-box",
      "wood-shelter",
    ];
    for (let i = 0; i < ghostKinds.length; i += 1) {
      const kind = ghostKinds[i];
      if (!kind) continue;
      const yawOffset = i * 0.5;
      const snapGhost: ArkSnapshot = {
        ...baseSnap,
        player: {
          ...baseSnap.player,
          placementKind: kind,
          placementPos: { x: 1, y: 1.85, z: -61 },
          placementValid: i % 2 === 0,
          placementYawOffset: yawOffset,
        },
      };
      world.sync(snapGhost, 5.0 + i * 0.2);
      expect(ghostRoot?.isEnabled()).toBe(true);
      expect(ghostRoot?.rotation.y).toBeCloseTo(baseSnap.player.yaw + Math.PI + yawOffset, 5);
    }

    // Clear placement mode -> ghost disables
    world.sync(baseSnap, 6.0);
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

  it("batches static resource nodes with ThinInstances, uses pooled shakers on hitShake, upgrades compiled models, and disposes dead fallback materials", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const loader = createMockLoader();
    const catalog = new ArkModelCatalog(scene, { loader });
    const world = new ArkWorldBuilder(scene, catalog);
    const sim = new ArkSimulation(null);

    sim.startNewRun();
    const p = sim.getSnapshot().player;
    sim.placeStructureDirect("campfire", p.x + 2, p.z + 2, 0);
    sim.placeStructureDirect("thatch-hut", p.x - 4, p.z + 3, 0);
    for (let i = 0; i < 140; i += 1) {
      sim.step(0.05, createIdleSimInput());
    }
    const snap = sim.getSnapshot();
    const withBox: ArkSnapshot = {
      ...snap,
      structures: [
        ...snap.structures,
        {
          id: "st-storage-1",
          kind: "storage-box",
          x: p.x + 4,
          y: 1.85,
          z: p.z + 1,
          yaw: 0,
          lit: false,
        },
      ],
    };
    world.sync(withBox, 1.0);
    const materialCountBeforeUpgrade = scene.materials.length;

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    world.rebuildFromModels();
    world.sync(withBox, 2.0);
    expect(world.getStructureCount()).toBe(3);
    expect(world.getResourceNodeCount()).toBeGreaterThan(50);

    // Dead procedural fallback materials are purged on .glb upgrade
    expect(scene.materials.length).toBeLessThan(materialCountBeforeUpgrade - 10);
    expect(scene.getMaterialByName("ark-palm-fb-trunk")).toBeNull();
    expect(scene.getMaterialByName("ark-boulder-mat")).toBeNull();
    expect(scene.getMaterialByName("ark-camp-fb-stone")).toBeNull();
    expect(scene.getMaterialByName("ark-hut-fb-thatch")).toBeNull();
    expect(scene.getMaterialByName("ark-storage-box-wood")).toBeNull();
    expect(scene.getMaterialByName("ark-beacon-fb-hull")).toBeNull();

    // All 135+ static resource nodes are ThinInstance-batched -> drastically fewer scene meshes & zero per-node TransformNodes
    expect(scene.meshes.length).toBeLessThan(120);
    expect(scene.transformNodes.filter((n) => n.name.startsWith("ark-node-"))).toHaveLength(0);
    const palmBatchMesh = scene.meshes.find(
      (m): m is Mesh => m instanceof Mesh && m.name.startsWith("ark-batch-palm-tree_"),
    );
    expect(palmBatchMesh).toBeDefined();
    expect(palmBatchMesh?.thinInstanceCount).toBeGreaterThan(5);
    expect(palmBatchMesh?.isWorldMatrixFrozen).toBe(true);

    // Static compiled Thatch Hut & Storage Box meshes are world-matrix frozen after upgrade
    const hutRoot = scene.transformNodes.find(
      (n) => n.name.includes("thatch-hut") && n.name.endsWith("_root"),
    );
    expect(hutRoot).toBeDefined();
    expect(hutRoot?.isWorldMatrixFrozen).toBe(true);
    for (const childMesh of hutRoot?.getChildMeshes(false) ?? []) {
      expect(childMesh.isWorldMatrixFrozen).toBe(true);
    }

    // Shaking a palm tree hides its ThinInstance slot and enables a single pooled dynamic shaker; settling restores it
    const palmNode = withBox.nodes.find((n) => n.kind === "palm-tree" && !n.depleted);
    expect(palmNode).toBeDefined();
    if (palmNode) {
      const shakingSnap: ArkSnapshot = {
        ...withBox,
        nodes: withBox.nodes.map((n) => (n.id === palmNode.id ? { ...n, hitShake: 0.9 } : n)),
      };
      world.sync(shakingSnap, 2.25);
      const activeShaker = scene.transformNodes.find(
        (n) => n.name.startsWith("ark-shaker-") && n.isEnabled(),
      );
      expect(activeShaker).toBeDefined();

      // Return to idle -> pooled shaker disables and resets rotation.z
      world.sync(withBox, 2.5);
      expect(activeShaker?.isEnabled()).toBe(false);
      expect(activeShaker?.rotation.z).toBe(0);

      // Depleting node hides its ThinInstance slot & reduces contact shadow count
      const shadowsBefore =
        scene.getMeshByName("ark-prop-shadows") instanceof Mesh
          ? (scene.getMeshByName("ark-prop-shadows") as Mesh).thinInstanceCount
          : 0;
      const depletedSnap: ArkSnapshot = {
        ...withBox,
        nodes: withBox.nodes.map((n) => (n.id === palmNode.id ? { ...n, depleted: true } : n)),
      };
      world.sync(depletedSnap, 2.75);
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

    // Capture fogEnabled at the exact moment freeze() is called on sun/moon materials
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

    const sim = new ArkSimulation(null);
    sim.startNewRun();
    sim.setTimeMinutes(780); // Midday: sun visible, moon hidden
    world.sync(sim.getSnapshot(), 0.1);

    const sunSetEnabledSpy = vi.spyOn(sunDisc, "setEnabled");
    const moonSetEnabledSpy = vi.spyOn(moonDisc, "setEnabled");

    // Advance midday minutes without changing day/night disc visibility
    sim.setTimeMinutes(782);
    world.sync(sim.getSnapshot(), 0.2);
    sim.setTimeMinutes(784);
    world.sync(sim.getSnapshot(), 0.3);
    expect(sunSetEnabledSpy).not.toHaveBeenCalled();
    expect(moonSetEnabledSpy).not.toHaveBeenCalled();

    // Transition to midnight -> both sun & moon toggle exactly once
    sim.setTimeMinutes(1350);
    world.sync(sim.getSnapshot(), 0.4);
    expect(sunSetEnabledSpy).toHaveBeenCalledOnce();
    expect(sunSetEnabledSpy).toHaveBeenCalledWith(false);
    expect(moonSetEnabledSpy).toHaveBeenCalledOnce();
    expect(moonSetEnabledSpy).toHaveBeenCalledWith(true);

    // Subsequent midnight frames do not re-invoke setEnabled
    sim.setTimeMinutes(1360);
    world.sync(sim.getSnapshot(), 0.5);
    expect(sunSetEnabledSpy).toHaveBeenCalledOnce();
    expect(moonSetEnabledSpy).toHaveBeenCalledOnce();

    // Dispose cleans up all world meshes, materials, textures, environmentTexture & lights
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
