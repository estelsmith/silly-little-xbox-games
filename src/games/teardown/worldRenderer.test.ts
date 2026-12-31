import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import { TeardownModelCatalog } from "./modelCatalog.ts";
import { EMPTY_FRAME_INPUT, TeardownSimulation } from "./simulation.ts";
import { VoxelMaterial } from "./types.ts";
import { TeardownWorldRenderer } from "./worldRenderer.ts";

describe("TeardownWorldRenderer", () => {
  it("renders all 3 missions headlessly on NullEngine with <= 4 active lights and clean disposal", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new TeardownModelCatalog(scene);
    const renderer = new TeardownWorldRenderer(scene, catalog);
    const sim = new TeardownSimulation("lee-chemicals", false);

    // Initial sync flushes all 36 chunks for Lee Chemicals
    renderer.sync(sim, 0.016, 0.5);
    expect(sim.world.hasDirtyChunks()).toBe(false);
    expect(renderer.getActiveLightCount()).toBe(2);

    // Switch to West Point Marina (water plane, dock posts, steel vault)
    sim.loadMission("west-point-marina", { startPlaying: true });
    renderer.sync(sim, 0.016, 1.0);
    expect(sim.world.hasDirtyChunks()).toBe(false);
    expect(renderer.getActiveLightCount()).toBeLessThanOrEqual(4);

    // Switch to Villa Gordon (water pool, olive trees, bollards, 2-story glass villa)
    sim.loadMission("villa-gordon", { startPlaying: true });
    renderer.sync(sim, 0.016, 1.5);
    expect(sim.world.hasDirtyChunks()).toBe(false);
    expect(renderer.getActiveLightCount()).toBeLessThanOrEqual(4);

    // Incremental dirty chunk rebuild after carving a hole
    sim.detonateAt({ x: 20, y: 2, z: 24 }, 2.2, 5);
    const events = sim.drainEvents();
    expect(sim.world.hasDirtyChunks()).toBe(true);
    renderer.sync(sim, 0.016, 2.0, events);
    // Explosion flash enables point light #3 (<= 4 active lights)
    expect(renderer.getActiveLightCount()).toBe(3);

    // Decay explosion light back to disabled
    for (let i = 0; i < 40; i += 1) {
      renderer.sync(sim, 0.05, 2.0 + i * 0.05);
    }
    expect(renderer.getActiveLightCount()).toBe(2);

    // Flush any remaining dirty chunks explicitly
    sim.world.setVoxel(18, 2, 22, VoxelMaterial.Air, 0);
    renderer.flushAllChunks(sim);
    expect(sim.world.hasDirtyChunks()).toBe(false);

    // Clean disposal is idempotent
    renderer.dispose();
    renderer.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("handles blowtorch accent light, alarm strobe, final-15s searchlight, escape beacon, and rebuildModels", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new TeardownModelCatalog(scene);
    const renderer = new TeardownWorldRenderer(scene, catalog);
    const sim = new TeardownSimulation("lee-chemicals", false);

    renderer.sync(sim, 0.016, 0);

    // Blowtorch activates shared accent light
    sim.selectTool("blowtorch");
    sim.step(0.05, { ...EMPTY_FRAME_INPUT, fireHeld: true });
    renderer.sync(sim, 0.05, 0.25);
    expect(renderer.getActiveLightCount()).toBe(3);

    // Stop blowtorch -> accent light disables cleanly
    sim.step(0.05, EMPTY_FRAME_INPUT);
    renderer.sync(sim, 0.05, 0.5);
    expect(renderer.getActiveLightCount()).toBe(2);

    // Alarm strobe + final 15s searchlight + explosion flash simultaneously still <= 4 lights!
    sim.triggerAlarm("TEST");
    sim.setAlarmTime(10);
    renderer.triggerExplosionFlash({ x: 25, y: 2, z: 25 }, 3.2);
    renderer.sync(sim, 0.016, 0.25);
    expect(renderer.getActiveLightCount()).toBeLessThanOrEqual(4);

    // Collect all required targets to enable escape beacon ring
    for (const t of sim.targets) {
      if (t.required) {
        sim.collectTarget(t.id);
      }
    }
    renderer.sync(sim, 0.016, 1.0);

    renderer.resetVisualPhase();
    expect(renderer.getActiveLightCount()).toBe(2);

    renderer.rebuildModels();
    renderer.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("disposes mission decor materials without leaking across mission cycles, freezes static unlit materials, and skips idle dirty-chunk reads", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new TeardownModelCatalog(scene);
    const renderer = new TeardownWorldRenderer(scene, catalog);
    const sim = new TeardownSimulation("lee-chemicals", false);

    // First pass across all 3 missions
    renderer.sync(sim, 0.016, 0.1);
    const leeCount1 = scene.materials.length;

    // Static unlit materials are frozen; animated unlit materials stay unfrozen
    expect(scene.getMaterialByName("teardownFallbackVanTrimMat")?.isFrozen).toBe(true);
    expect(scene.getMaterialByName("teardownEscapeRingMat")?.isFrozen).toBe(false);
    expect(scene.getMaterialByName("teardownSearchlightMat")?.isFrozen).toBe(false);

    // Idle sync with no dirty chunks should not call consumeDirtyChunks
    const consumeSpy = vi.spyOn(sim.world, "consumeDirtyChunks");
    renderer.sync(sim, 0.016, 0.2);
    renderer.sync(sim, 0.016, 0.3);
    expect(consumeSpy).not.toHaveBeenCalled();

    sim.loadMission("west-point-marina", { startPlaying: true });
    renderer.sync(sim, 0.016, 0.4);
    const marinaCount1 = scene.materials.length;

    sim.loadMission("villa-gordon", { startPlaying: true });
    renderer.sync(sim, 0.016, 0.5);
    const villaCount1 = scene.materials.length;

    // Repeat cycles must produce identical bounded material counts (zero leak)
    sim.loadMission("lee-chemicals", { startPlaying: true });
    renderer.sync(sim, 0.016, 0.6);
    expect(scene.materials.length).toBe(leeCount1);

    sim.loadMission("west-point-marina", { startPlaying: true });
    renderer.sync(sim, 0.016, 0.7);
    expect(scene.materials.length).toBe(marinaCount1);

    sim.loadMission("villa-gordon", { startPlaying: true });
    renderer.sync(sim, 0.016, 0.8);
    expect(scene.materials.length).toBe(villaCount1);

    renderer.dispose();
    expect(scene.materials.length).toBe(0);
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("meshes initial 36 chunks in batches via flushChunkBatch without triggering redundant sync flush, while keeping mission switches synchronous", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new TeardownModelCatalog(scene);
    const renderer = new TeardownWorldRenderer(scene, catalog);
    const sim = new TeardownSimulation("lee-chemicals", true);

    renderer.prepareMissionEnvironment(sim);
    expect(sim.world.hasDirtyChunks()).toBe(true);

    const batchCounts: number[] = [];
    while (sim.world.hasDirtyChunks()) {
      batchCounts.push(renderer.flushChunkBatch(sim, 6));
    }
    expect(batchCounts).toEqual([6, 6, 6, 6, 6, 6]);
    expect(sim.world.hasDirtyChunks()).toBe(false);
    expect(renderer.flushChunkBatch(sim, 6)).toBe(0);

    // Subsequent sync() must NOT re-trigger flushAllChunks or consumeDirtyChunks
    const flushAllSpy = vi.spyOn(renderer, "flushAllChunks");
    const consumeSpy = vi.spyOn(sim.world, "consumeDirtyChunks");
    renderer.sync(sim, 0.016, 0);
    expect(flushAllSpy).not.toHaveBeenCalled();
    expect(consumeSpy).not.toHaveBeenCalled();

    // Switching missions on Title screen still flushes synchronously
    sim.loadMission("west-point-marina", { startPlaying: false });
    expect(sim.world.hasDirtyChunks()).toBe(true);
    renderer.sync(sim, 0.016, 0);
    expect(flushAllSpy).toHaveBeenCalledTimes(1);
    expect(sim.world.hasDirtyChunks()).toBe(false);

    renderer.dispose();
    expect(renderer.flushChunkBatch(sim, 6)).toBe(0);
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });
});
