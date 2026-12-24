import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import { POSE_ORDER, STAGE_ORDER } from "./constants.ts";
import { MecchaEntities3D } from "./entities3d.ts";
import { MecchaModelCatalog } from "./modelCatalog.ts";
import { MecchaChameleonSimulation } from "./simulation.ts";
import { MecchaWorldBuilder, readSurfacePickMeta } from "./worldBuilder.ts";

function createMockContainerLoader() {
  return vi.fn((_source: string | ArrayBufferView, targetScene: Scene) => {
    const container = {
      materials: [],
      meshes: [],
      instantiateModelsToScene: (nameFn: (n: string) => string) => {
        const rootNode = new TransformNode(nameFn("Root"), targetScene);
        const childMesh = new Mesh(nameFn("Mesh"), targetScene);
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

describe("MecchaWorldBuilder & MecchaEntities3D headless rendering", () => {
  it("builds all 3 stages cleanly under NullEngine with <= 3 active lights and attaches compiled props", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const loader = createMockContainerLoader();
    const catalog = new MecchaModelCatalog(scene, { loader });
    const world = new MecchaWorldBuilder(scene, catalog);

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    let rev = 1;
    for (const stageId of STAGE_ORDER) {
      world.syncStage(stageId, rev);
      expect(world.getActiveStageId()).toBe(stageId);
      expect(world.getActiveLightCount()).toBeLessThanOrEqual(3);
      expect(world.getActiveLightCount()).toBeGreaterThan(0);
      expect(world.getPropInstanceCount()).toBeGreaterThan(0);
      rev += 1;
    }

    // Verify pickable surface metadata is attached to room floor/walls/props
    const pickableWithMeta = scene.meshes.filter((m) => readSurfacePickMeta(m) !== null);
    expect(pickableWithMeta.length).toBeGreaterThan(10);

    world.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("syncs Title, Hider Prep (Paint Studio + all 8 poses + wall-stick), Hider Hunt (taunt + AI Seeker), Seeker Hunt (shotgun + tracers + splats), and Reveal cleanly", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("meccha-cam", new Vector3(0, 2, -6), scene);
    const catalog = new MecchaModelCatalog(scene);
    const world = new MecchaWorldBuilder(scene, catalog);
    const entities = new MecchaEntities3D(scene, camera, catalog);
    const sim = new MecchaChameleonSimulation({ startInTitle: true });

    // 1. Title establishing shot
    let snap = sim.getSnapshot();
    world.syncStage(snap.stageId, snap.worldRevision);
    entities.sync(snap, sim.consumeEvents(), 1 / 60);

    // 2. Hider Prep + Paint Studio + all 8 poses + wall-stick
    sim.startRound("hider", "party-mansion");
    sim.setOverlay("paint");
    sim.applyFillOrPattern("all");
    sim.setPaintRoughness(0.0);
    for (const pose of POSE_ORDER) {
      sim.setPlayerPose(pose);
      snap = sim.getSnapshot();
      world.syncStage(snap.stageId, snap.worldRevision);
      entities.sync(snap, sim.consumeEvents(), 0.05);
    }
    sim.teleportPlayer(10.1, 0, 3.4, -Math.PI / 2, undefined, true, -1, 0);
    entities.sync(sim.getSnapshot(), sim.consumeEvents(), 1 / 60);

    // 3. Hider Hunt + Whistle Taunt + AI Seeker
    sim.setPhaseForDebug("hunt");
    sim.triggerWhistleTaunt();
    entities.sync(sim.getSnapshot(), sim.consumeEvents(), 0.1);

    // 4. Seeker Hunt in Barn Studio (1st-person shotgun + miss splat + rainbow tracer)
    sim.startRound("seeker", "barn-studio");
    sim.setPhaseForDebug("hunt");
    sim.fireSeekerShot({ x: 0, y: 0, z: 1 });
    snap = sim.getSnapshot();
    world.syncStage(snap.stageId, snap.worldRevision);
    entities.sync(snap, sim.consumeEvents(), 0.05);
    expect(camera.fov).toBeGreaterThan(0.5);

    // 5. Reveal finale in Backrooms Lounge with celebratory tracers & confetti
    sim.startRound("hider", "backrooms-lounge");
    // Orbit camera stays pulled in front of Backrooms interior partition wall (no wall clipping)
    sim.teleportPlayer(-4.2, 0, 1.0, 0);
    sim.setOrbit(-Math.PI / 2, 0.2, 4.2); // arm points toward -X through partition at x=-5.6..-6.4
    snap = sim.getSnapshot();
    world.syncStage(snap.stageId, snap.worldRevision);
    entities.sync(snap, sim.consumeEvents(), 0.05);
    expect(camera.position.x).toBeGreaterThan(-5.6);

    sim.triggerRevealWithTracers();
    snap = sim.getSnapshot();
    world.syncStage(snap.stageId, snap.worldRevision);
    entities.sync(snap, sim.consumeEvents(), 0.05);
    entities.resetVisualPhase();

    // Picking APIs are headless-safe without throwing
    expect(() => entities.pickChameleonPaintTarget(640, 360)).not.toThrow();
    expect(() => entities.pickWorldEyedropperTarget(640, 360)).not.toThrow();

    // Clean disposal (including idempotent second dispose)
    entities.dispose();
    entities.dispose();
    world.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("disposes fallback prop and shotgun StandardMaterials once compiled .glb models finish loading (M1)", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("meccha-cam", new Vector3(0, 2, -6), scene);

    let resolveLoads = (): void => {};
    const gate = new Promise<void>((resolve) => {
      resolveLoads = resolve;
    });
    const baseLoader = createMockContainerLoader();
    const deferredLoader = vi.fn(async (source: string | ArrayBufferView, targetScene: Scene) => {
      await gate;
      return baseLoader(source, targetScene);
    });

    const catalog = new MecchaModelCatalog(scene, { loader: deferredLoader });
    const world = new MecchaWorldBuilder(scene, catalog);
    const entities = new MecchaEntities3D(scene, camera, catalog);
    const sim = new MecchaChameleonSimulation({ startInTitle: true });

    // Initial sync before models resolve creates fallback meshes & materials
    const snap = sim.getSnapshot();
    world.syncStage("party-mansion", snap.worldRevision);
    entities.sync(snap, sim.consumeEvents(), 1 / 60);

    expect(scene.materials.some((m) => m.name.endsWith("-fb-mat"))).toBe(true);
    expect(scene.materials.some((m) => m.name === "fp-shotgun-fb-mat")).toBe(true);

    // Resolve all model loads and re-sync
    resolveLoads();
    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    world.syncStage("party-mansion", snap.worldRevision);
    entities.sync(snap, [], 1 / 60);

    // Zero orphaned fallback materials should remain in scene.materials
    const leftoverFallbackMats = scene.materials.filter(
      (m) => m.name.endsWith("-fb-mat") || m.name === "fp-shotgun-fb-mat",
    );
    expect(leftoverFallbackMats).toHaveLength(0);
    expect(world.getPropInstanceCount()).toBeGreaterThan(0);

    entities.dispose();
    world.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("instances repeated static stage meshes, deduplicates identical room materials, and disposes cleanly across stage switches (M2)", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const loader = createMockContainerLoader();
    const catalog = new MecchaModelCatalog(scene, { loader });
    const world = new MecchaWorldBuilder(scene, catalog);

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    // 1. Party Mansion: sconces, ceiling beams, and bunting flags are instanced
    world.syncStage("party-mansion", 1);
    const sconces = scene.meshes.filter((m) => m.name.startsWith("mansion-sconce-"));
    expect(sconces).toHaveLength(3);
    expect(sconces.filter((m) => m.isAnInstance)).toHaveLength(2);

    const beamsX = scene.meshes.filter((m) => m.name.startsWith("mansion-beam-x-"));
    expect(beamsX).toHaveLength(3);
    expect(beamsX.filter((m) => m.isAnInstance)).toHaveLength(2);

    const beamsZ = scene.meshes.filter((m) => m.name.startsWith("mansion-beam-z-"));
    expect(beamsZ).toHaveLength(3);
    expect(beamsZ.filter((m) => m.isAnInstance)).toHaveLength(2);

    const bunting = scene.meshes.filter((m) => m.name.startsWith("mansion-bunting-"));
    expect(bunting).toHaveLength(12);
    expect(bunting.filter((m) => m.isAnInstance)).toHaveLength(7);

    // 2. Barn Studio: softboxes and paddock fence posts/rails are instanced and fences stay pickable
    world.syncStage("barn-studio", 2);
    const softboxes = scene.meshes.filter((m) => m.name.startsWith("barn-softbox-"));
    expect(softboxes).toHaveLength(6);
    expect(softboxes.filter((m) => m.isAnInstance)).toHaveLength(5);

    const fencePosts = scene.meshes.filter((m) => /^barn-fence-(west|east)-post-/.test(m.name));
    expect(fencePosts).toHaveLength(8);
    expect(fencePosts.filter((m) => m.isAnInstance)).toHaveLength(7);
    expect(fencePosts.every((m) => readSurfacePickMeta(m) !== null)).toBe(true);

    const fenceRails = scene.meshes.filter((m) => /^barn-fence-(west|east)-rail-/.test(m.name));
    expect(fenceRails).toHaveLength(4);
    expect(fenceRails.filter((m) => m.isAnInstance)).toHaveLength(3);
    expect(fenceRails.every((m) => readSurfacePickMeta(m) !== null)).toBe(true);

    // 3. Backrooms Lounge: fluorescent panels are instanced and duplicate partition/dresser materials are deduplicated
    world.syncStage("backrooms-lounge", 3);
    const fluors = scene.meshes.filter((m) => m.name.startsWith("backrooms-fluor-"));
    expect(fluors).toHaveLength(12);
    expect(fluors.filter((m) => m.isAnInstance)).toHaveLength(11);

    const dresserBodies = scene.meshes.filter((m) => /^backrooms-dresser-.*-body$/.test(m.name));
    expect(dresserBodies.length).toBeGreaterThanOrEqual(2);
    const uniqueDresserMats = new Set(dresserBodies.map((m) => m.material));
    expect(uniqueDresserMats.size).toBe(1);

    const baseboards = scene.meshes.filter((m) => m.name.endsWith("-baseboard"));
    expect(baseboards.length).toBeGreaterThanOrEqual(2);
    const uniqueBaseboardMats = new Set(baseboards.map((m) => m.material));
    expect(uniqueBaseboardMats.size).toBe(1);

    const partitionBodies = scene.meshes.filter((m) =>
      /^backrooms-partition-(west|east)-body$/.test(m.name),
    );
    expect(partitionBodies).toHaveLength(2);
    expect(partitionBodies[0]?.material).toBe(partitionBodies[1]?.material);

    // Clean disposal leaves zero meshes or materials behind
    world.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials).toHaveLength(0);

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("keeps confetti mesh disabled while idle, enables during bursts, and disables once settled or flushed (M4 & L1)", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("meccha-cam", new Vector3(0, 2, -6), scene);
    const catalog = new MecchaModelCatalog(scene);
    const entities = new MecchaEntities3D(scene, camera, catalog);
    const sim = new MecchaChameleonSimulation({ startInTitle: true });

    const confettiMesh = scene.meshes.find((m) => m.name === "meccha-confetti-base");
    const visionCone = scene.meshes.find((m) => m.name === "meccha-vision-cone");
    expect(confettiMesh).toBeDefined();
    expect(visionCone).toBeDefined();

    // Disabled initially while idle
    expect(confettiMesh?.isEnabled()).toBe(false);

    // Stays disabled during normal prep/hunt frames with no burst events
    sim.startRound("hider", "party-mansion");
    entities.sync(sim.getSnapshot(), sim.consumeEvents(), 1 / 60);
    expect(confettiMesh?.isEnabled()).toBe(false);

    sim.setPhaseForDebug("hunt");
    entities.sync(sim.getSnapshot(), sim.consumeEvents(), 1 / 60);
    expect(visionCone?.isEnabled()).toBe(true);
    expect(confettiMesh?.isEnabled()).toBe(false);

    // Reveal spawns confetti burst -> enabled while active
    sim.triggerRevealWithTracers();
    entities.sync(sim.getSnapshot(), sim.consumeEvents(), 0.05);
    expect(visionCone?.isEnabled()).toBe(false);
    expect(confettiMesh?.isEnabled()).toBe(true);

    // Stepping past maxAge (<= 1.85s) disables confetti mesh automatically
    for (let i = 0; i < 12; i += 1) {
      entities.sync(sim.getSnapshot(), [], 0.2);
    }
    expect(confettiMesh?.isEnabled()).toBe(false);

    // Spawning another burst then resetting worldRevision disables confetti immediately on flush
    sim.triggerRevealWithTracers();
    entities.sync(sim.getSnapshot(), sim.consumeEvents(), 0.05);
    expect(confettiMesh?.isEnabled()).toBe(true);

    sim.startRound("hider", "barn-studio");
    entities.sync(sim.getSnapshot(), [], 1 / 60);
    expect(confettiMesh?.isEnabled()).toBe(false);

    entities.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });
});
