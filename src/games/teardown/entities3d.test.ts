import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import { TeardownEntities3D } from "./entities3d.ts";
import { TeardownModelCatalog } from "./modelCatalog.ts";
import { EMPTY_FRAME_INPUT, TeardownSimulation } from "./simulation.ts";
import { VoxelMaterial, type SimEvent, type ToolId } from "./types.ts";

describe("TeardownEntities3D", () => {
  it("syncs all 7 tools, planks, spray marks, vehicles, targets, propane, bombs, and particle pools on NullEngine", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("testCam", new Vector3(27, 2.3, 41), scene);
    const catalog = new TeardownModelCatalog(scene);
    const entities = new TeardownEntities3D(scene, catalog);
    const sim = new TeardownSimulation("lee-chemicals", false);

    // Cycle through every tool including active states & viewmodel animations
    const tools: readonly ToolId[] = [
      "sledgehammer",
      "spray-can",
      "shotgun",
      "blowtorch",
      "plank-gun",
      "pipe-bomb",
      "extinguisher",
    ];
    let phase = 0;
    for (const tool of tools) {
      sim.selectTool(tool);
      sim.step(0.05, {
        ...EMPTY_FRAME_INPUT,
        fireJustPressed: true,
        fireHeld: true,
      });
      const events = sim.drainEvents();
      phase += 0.1;
      entities.sync(sim, camera, events, 0.05, phase);
    }

    // Place a plank + live plank anchor preview (valid and invalid)
    sim.selectTool("plank-gun");
    sim.placePlankDirect({ x: 20, y: 1, z: 30 }, { x: 23, y: 3, z: 30 });
    sim.plankAnchor = { x: 22, y: 1, z: 32 };
    sim.plankPreviewEnd = { x: 24, y: 2, z: 32 };
    sim.plankPreviewValid = true;
    entities.sync(sim, camera, sim.drainEvents(), 0.05, (phase += 0.1));

    sim.plankPreviewValid = false;
    entities.sync(sim, camera, [], 0.05, (phase += 0.1));

    // Add floor arrow & vertical wall dot spray marks
    sim.addSprayMarkDirect({ x: 27, y: 0.78, z: 40 }, { x: 0, y: 1, z: 0 }, 0.5, true);
    sim.addSprayMarkDirect({ x: 20, y: 2.0, z: 22.5 }, { x: 0, y: 0, z: 1 }, 0, false);
    entities.sync(sim, camera, sim.drainEvents(), 0.05, (phase += 0.1));

    // Ignited propane tank + active fire + explosion + vehicle ram + extinguisher events
    const firstTank = sim.propaneTanks[0];
    if (firstTank) {
      firstTank.fuseTimer = 1.2;
    }
    sim.fires.push({ gx: 18, gy: 1, gz: 24, life: 5 });

    const syntheticEvents: SimEvent[] = [
      {
        type: "voxel-break",
        pos: { x: 20, y: 2, z: 24 },
        material: VoxelMaterial.Brick,
        count: 10,
        rgb: [0.62, 0.26, 0.13],
      },
      { type: "explosion", pos: { x: 22, y: 2, z: 24 }, radius: 3.0, strength: 5 },
      { type: "vehicle-ram", pos: { x: 24, y: 1.5, z: 30 }, intensity: 0.8 },
      { type: "tool-use", tool: "blowtorch", pos: { x: 25, y: 2, z: 30 } },
      { type: "tool-use", tool: "extinguisher", pos: { x: 25, y: 2, z: 30 } },
      { type: "tool-use", tool: "shotgun", pos: { x: 25, y: 2, z: 30 } },
      { type: "fire-extinguished", pos: { x: 18, y: 1.2, z: 24 } },
    ];
    entities.sync(sim, camera, syntheticEvents, 0.1, (phase += 0.1));
    // Step particles multiple frames including ground bounce & fadeout
    for (let i = 0; i < 25; i += 1) {
      entities.sync(sim, camera, [], 0.08, (phase += 0.08));
    }

    // Collect a target (triggers alarm + hides target visual) & enter/drive vehicle (hides viewmodel)
    sim.collectTarget(0);
    sim.enterVehicle();
    sim.step(0.05, { ...EMPTY_FRAME_INPUT, moveY: -1, moveX: 0.5, fireHeld: true });
    entities.sync(sim, camera, sim.drainEvents(), 0.05, (phase += 0.1));
    sim.exitVehicle();

    // Mission switch increments worldRevision and flushes entities cleanly
    sim.loadMission("villa-gordon", { startPlaying: true });
    entities.sync(sim, camera, [], 0.016, phase + 0.1);

    entities.resetVisualPhase();
    entities.dispose();
    entities.dispose();
    catalog.dispose();
    camera.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("upgrades viewmodels, vehicles, targets, propane, and bombs when rebuildModels runs after catalog load", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("testCam2", new Vector3(27, 2.3, 41), scene);

    const mockLoader = vi.fn((_source: string | ArrayBufferView, targetScene: Scene) => {
      const mesh = new Mesh("mock-src", targetScene);
      const container = {
        materials: [],
        meshes: [mesh],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("Root"), targetScene);
          const child = new Mesh(nameFn("Child"), targetScene);
          child.parent = rootNode;
          return {
            rootNodes: [rootNode],
            animationGroups: [],
            dispose: () => {
              child.dispose();
              rootNode.dispose();
            },
          };
        },
        dispose: () => {
          mesh.dispose();
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    });

    const catalog = new TeardownModelCatalog(scene, { loader: mockLoader });
    const entities = new TeardownEntities3D(scene, catalog);
    const sim = new TeardownSimulation("lee-chemicals", false);

    // Sync before models finish loading (uses fallbacks)
    entities.sync(sim, camera, [], 0.016, 0);

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    // Upgrade to loaded models cleanly
    entities.rebuildModels();
    entities.sync(sim, camera, [], 0.016, 0.2);
    expect(catalog.getLoadedModelCount()).toBe(12);

    entities.dispose();
    catalog.dispose();
    camera.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("skips paused particle GPU buffer uploads, dirty-checks planks and spray marks, and freezes constant unlit materials", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("testCam3", new Vector3(27, 2.3, 41), scene);
    const catalog = new TeardownModelCatalog(scene);
    const entities = new TeardownEntities3D(scene, catalog);
    const sim = new TeardownSimulation("lee-chemicals", false);

    // Constant pure-emissive materials are frozen; animated alarm LED remains unfrozen
    expect(scene.getMaterialByName("teardownPlankGhostValidMat")?.isFrozen).toBe(true);
    expect(scene.getMaterialByName("teardownSprayMat")?.isFrozen).toBe(true);
    expect(scene.getMaterialByName("teardownFxMat")?.isFrozen).toBe(true);
    expect(scene.getMaterialByName("teardownAlarmLedMat")?.isFrozen).toBe(false);

    // 1. Paused particle upload skip (M4)
    const explosionEvents: SimEvent[] = [
      { type: "explosion", pos: { x: 22, y: 2, z: 24 }, radius: 3.0, strength: 5 },
    ];
    entities.sync(sim, camera, explosionEvents, 0.016, 0.1);

    const debrisMesh = scene.getMeshByName("teardownDebrisPool") as Mesh;
    const fxMesh = scene.getMeshByName("teardownFxPool") as Mesh;
    expect(debrisMesh.thinInstanceCount).toBeGreaterThan(0);
    expect(fxMesh.thinInstanceCount).toBeGreaterThan(0);

    const debrisUploadSpy = vi.spyOn(debrisMesh, "thinInstanceBufferUpdated");
    const fxUploadSpy = vi.spyOn(fxMesh, "thinInstanceBufferUpdated");

    // Two paused/frozen frames (dt === 0) must not upload GPU buffers
    entities.sync(sim, camera, [], 0, 0.1);
    entities.sync(sim, camera, [], 0, 0.1);
    expect(debrisUploadSpy).not.toHaveBeenCalled();
    expect(fxUploadSpy).not.toHaveBeenCalled();

    // Resuming (dt > 0) resumes buffer uploads
    entities.sync(sim, camera, [], 0.016, 0.12);
    expect(debrisUploadSpy).toHaveBeenCalled();
    expect(fxUploadSpy).toHaveBeenCalled();

    // 2. Static plank dirty tracking across placement, >24 overflow eviction, and retryFromPrep (M5)
    const plank0 = scene.getMeshByName("teardownPlank_0") as Mesh;
    const plank23 = scene.getMeshByName("teardownPlank_23") as Mesh;

    sim.placePlankDirect({ x: 10, y: 1, z: 10 }, { x: 12, y: 1, z: 10 });
    entities.sync(sim, camera, sim.drainEvents(), 0.016, 0.15);
    expect(plank0.isEnabled()).toBe(true);
    expect(plank0.position.x).toBeCloseTo(11, 3);

    // Unchanged plank frame skips re-orienting plank meshes
    const plank0CopySpy = vi.spyOn(plank0.position, "copyFrom");
    entities.sync(sim, camera, [], 0.016, 0.17);
    expect(plank0CopySpy).not.toHaveBeenCalled();

    // Trigger alarm to snapshot prep state (with 1 plank), then overflow >24 planks during alarm
    sim.triggerAlarm("TEST");
    for (let i = 1; i <= 25; i += 1) {
      sim.placePlankDirect({ x: 10 + i, y: 1, z: 12 }, { x: 10 + i, y: 1, z: 14 });
    }
    entities.sync(sim, camera, sim.drainEvents(), 0.016, 0.2);
    expect(sim.planks.length).toBe(24);
    // Oldest surviving plank after 26 total placements is i = 2 (x = 12), newest is i = 25 (x = 35)
    expect(plank0.isEnabled()).toBe(true);
    expect(plank0.position.x).toBeCloseTo(12, 3);
    expect(plank23.isEnabled()).toBe(true);
    expect(plank23.position.x).toBeCloseTo(35, 3);

    // retryFromPrep bumps worldRevision and restores the single pre-alarm plank
    expect(sim.retryFromPrep()).toBe(true);
    entities.sync(sim, camera, sim.drainEvents(), 0.016, 0.25);
    expect(sim.planks.length).toBe(1);
    expect(plank0.isEnabled()).toBe(true);
    expect(plank0.position.x).toBeCloseTo(11, 3);
    expect(plank23.isEnabled()).toBe(false);

    // 3. Spray mark numeric dirty tracking (M5)
    const sprayArrowMesh = scene.getMeshByName("teardownSprayArrows") as Mesh;
    const sprayUploadSpy = vi.spyOn(sprayArrowMesh, "thinInstanceBufferUpdated");

    sim.addSprayMarkDirect({ x: 25, y: 0.78, z: 38 }, { x: 0, y: 1, z: 0 }, 0, true);
    entities.sync(sim, camera, sim.drainEvents(), 0.016, 0.3);
    expect(sprayUploadSpy).toHaveBeenCalledTimes(1);

    entities.sync(sim, camera, [], 0.016, 0.32);
    expect(sprayUploadSpy).toHaveBeenCalledTimes(1);

    sim.addSprayMarkDirect({ x: 26, y: 0.78, z: 38 }, { x: 0, y: 1, z: 0 }, 0.5, true);
    entities.sync(sim, camera, sim.drainEvents(), 0.016, 0.34);
    expect(sprayUploadSpy).toHaveBeenCalledTimes(2);

    entities.dispose();
    catalog.dispose();
    camera.dispose();
    scene.dispose();
    engine.dispose();
  });
});
