import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import { ToxicEntitiesRenderer } from "./entities3d.ts";
import { TOXIC_MODEL_IDS, ToxicModelCatalog } from "./modelCatalog.ts";
import { ToxicCommandoSimulation } from "./simulation.ts";
import type { SimInputFrame } from "./types.ts";
import { ToxicViewmodelRenderer } from "./viewmodels.ts";
import { ToxicWorldRenderer } from "./worldBuilder.ts";

const NEUTRAL_INPUT: SimInputFrame = {
  moveX: 0,
  moveY: 0,
  aimDeltaYaw: 0,
  aimDeltaPitch: 0,
  fireHeld: false,
  adsHeld: false,
  sprintHeld: false,
  winchHeld: false,
  jumpPressed: false,
  meleePressed: false,
  interactOrReloadPressed: false,
  cycleWeaponPressed: false,
  selectWeapon: null,
  grenadePressed: false,
  skillPressed: false,
  empPressed: false,
};

function createMockAssetLoader(materialBySource?: Map<string, PBRMaterial>) {
  return vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
    const mat = new PBRMaterial("mock-pbr", targetScene);
    mat.usePhysicalLightFalloff = true;
    const srcStr = typeof source === "string" ? source : "buf";
    materialBySource?.set(srcStr, mat);

    const mesh = new Mesh("mock-mesh", targetScene);
    mesh.material = mat;
    mesh.isPickable = true;

    const container = {
      materials: [mat],
      meshes: [mesh],
      instantiateModelsToScene: (nameFn: (n: string) => string) => {
        const rootNode = new TransformNode(nameFn("Root"), targetScene);
        const childMesh = new Mesh(nameFn("ChildMesh"), targetScene);
        childMesh.parent = rootNode;
        childMesh.isPickable = true;
        return {
          rootNodes: [rootNode],
          animationGroups: [],
          dispose: () => {
            childMesh.dispose();
            rootNode.dispose();
          },
        };
      },
      dispose: () => {
        mesh.dispose();
        mat.dispose();
      },
    } as unknown as AssetContainer;
    return Promise.resolve(container);
  });
}

describe("ToxicModelCatalog", () => {
  it("stays ready synchronously on NullEngine without a loader", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new ToxicModelCatalog(scene);

    expect(TOXIC_MODEL_IDS).toHaveLength(10);
    expect(catalog.getTotalModelCount()).toBe(10);
    expect(catalog.areModelsReady()).toBe(true);
    expect(catalog.getLoadedModelCount()).toBe(0);

    for (const id of TOXIC_MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(false);
      expect(catalog.instantiate(id)).toBeNull();
      const spec = catalog.getAssetSpec(id);
      expect(spec?.id).toBe(id);
      expect(spec?.triangles).toBeGreaterThan(0);
      expect(spec?.bounds.width).toBeGreaterThan(0);
      expect(spec?.bounds.height).toBeGreaterThan(0);
      expect(spec?.bounds.depth).toBeGreaterThan(0);
    }

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("loads all 10 models with a mock loader, applies 4/2 light budgets, and instantiates cleanly", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();
    const materialBySource = new Map<string, PBRMaterial>();
    const mockLoader = createMockAssetLoader(materialBySource);

    const catalog = new ToxicModelCatalog(scene, { loader: mockLoader, onAllLoaded });
    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    expect(catalog.getLoadedModelCount()).toBe(10);
    expect(onAllLoaded).toHaveBeenCalledOnce();

    for (const id of TOXIC_MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(true);
      const spec = catalog.getAssetSpec(id);
      const mat = spec ? materialBySource.get(spec.url) : undefined;
      expect(mat?.usePhysicalLightFalloff).toBe(false);
      expect(mat?.isFrozen).toBe(true);
      const expectedLights = id === "winch-pylon" || id === "dead-pine" ? 2 : 4;
      expect(mat?.maxSimultaneousLights).toBe(expectedLights);
    }

    const inst = catalog.instantiate("maverick-truck", { namePrefix: "test-maverick" });
    expect(inst).not.toBeNull();
    for (const mesh of inst?.root.getChildMeshes(false) ?? []) {
      expect(mesh.isPickable).toBe(false);
    }
    inst?.dispose();

    // Idempotent dispose
    catalog.dispose();
    catalog.dispose();
    expect(catalog.instantiate("maverick-truck")).toBeNull();

    scene.dispose();
    engine.dispose();
  });

  it("handles disposal before async load completes without firing onAllLoaded", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();

    const resolvers: Array<(c: AssetContainer) => void> = [];
    const mockLoader = vi.fn(
      (_source: string | ArrayBufferView, _targetScene: Scene) =>
        new Promise<AssetContainer>((resolve) => {
          resolvers.push(resolve);
        }),
    );

    const catalog = new ToxicModelCatalog(scene, { loader: mockLoader, onAllLoaded });
    expect(catalog.areModelsReady()).toBe(false);

    catalog.dispose();
    for (const resolve of resolvers) {
      resolve({
        materials: [],
        meshes: [],
        dispose: vi.fn(),
      } as unknown as AssetContainer);
    }

    await Promise.resolve();
    expect(onAllLoaded).not.toHaveBeenCalled();

    scene.dispose();
    engine.dispose();
  });

  it("aborts loadAll and skips onAllLoaded if scene is disposed before loads resolve", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();

    const resolvers: Array<(c: AssetContainer) => void> = [];
    const mockLoader = vi.fn(
      (_source: string | ArrayBufferView, _targetScene: Scene) =>
        new Promise<AssetContainer>((resolve) => {
          resolvers.push(resolve);
        }),
    );

    const catalog = new ToxicModelCatalog(scene, { loader: mockLoader, onAllLoaded });
    expect(catalog.areModelsReady()).toBe(false);

    // Dispose scene directly without calling catalog.dispose() first
    scene.dispose();
    const disposeSpies: Array<ReturnType<typeof vi.fn>> = [];
    for (const resolve of resolvers) {
      const disposeSpy = vi.fn();
      disposeSpies.push(disposeSpy);
      resolve({
        materials: [],
        meshes: [],
        dispose: disposeSpy,
      } as unknown as AssetContainer);
    }

    await new Promise((r) => setTimeout(r, 0));
    expect(onAllLoaded).not.toHaveBeenCalled();
    expect(catalog.areModelsReady()).toBe(false);
    expect(catalog.instantiate("maverick-truck")).toBeNull();
    for (const spy of disposeSpies) {
      expect(spy).toHaveBeenCalledOnce();
    }

    catalog.dispose();
    engine.dispose();
  });

  it("renders world, entities, and FPS viewmodels cleanly in headless NullEngine across mission states", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("test-cam", new Vector3(0, 1.68, -68), scene);
    const sim = new ToxicCommandoSimulation("operator");

    const mockLoader = createMockAssetLoader();
    const catalog = new ToxicModelCatalog(scene, { loader: mockLoader });
    const world = new ToxicWorldRenderer(scene, sim.world, catalog);
    const entities = new ToxicEntitiesRenderer(scene, catalog);
    const viewmodels = new ToxicViewmodelRenderer(scene, camera, catalog);

    expect(world.getActiveLightCount()).toBeLessThanOrEqual(4);

    // Sync title state (procedural fallbacks)
    world.sync(sim);
    entities.sync(sim, 1 / 60);
    viewmodels.sync(sim, 1 / 60);

    // Wait for mock models to finish loading & hot-swap all 10 .glb slots
    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });
    world.rebuildFromModels();
    entities.rebuildFromModels();
    viewmodels.rebuildFromModels();

    // Verify M5 static material freezing (viewmodels) & dynamic materials remaining unfrozen
    expect(scene.getMaterialByName("vm-fb-glove")?.isFrozen).toBe(true);
    expect(scene.getMaterialByName("vm-fb-sleeve")?.isFrozen).toBe(true);
    expect(scene.getMaterialByName("vm-muzzle-mat")?.isFrozen).toBe(true);
    expect(scene.getMaterialByName("vm-flame-mat")?.isFrozen).toBe(true);
    expect(scene.getMaterialByName("maverick-emp-mat")?.isFrozen).toBe(false);
    expect(scene.getMaterialByName("slob-pustule-aura-mat")?.isFrozen).toBe(false);
    expect(scene.getMaterialByName("barricade-field-mat")?.isFrozen).toBe(false);
    expect(scene.getMaterialByName("blast-gate-status-mat")?.isFrozen).toBe(false);
    expect(scene.getMaterialByName("extraction-ring-mat")?.isFrozen).toBe(false);

    // Verify L1 fallback-only prototypes & materials were disposed once .glb models swapped in
    expect(scene.getMeshByName("fb-pine-trunk-proto")).toBeNull();
    expect(scene.getMeshByName("fb-pine-cone-proto")).toBeNull();
    expect(scene.getMaterialByName("fb-pine-trunk-mat")).toBeNull();
    expect(scene.getMeshByName("fb-pylon-body-proto")).toBeNull();
    expect(scene.getMeshByName("fb-pylon-band-proto")).toBeNull();
    expect(scene.getMaterialByName("fb-pylon-steel")).toBeNull();
    expect(scene.getMaterialByName("fb-nest-mound-mat")).toBeNull();
    expect(scene.getMaterialByName("fb-mav-olive")).toBeNull();
    expect(scene.getMaterialByName("fb-boss-obsidian")).toBeNull();
    expect(scene.getMaterialByName("fb-drone-body")).toBeNull();
    expect(scene.getMaterialByName("vm-fb-dark")).toBeNull();

    // Verify M5 static sludge-nest / barrel / crate world-matrix freezing & instanced beacons/flares
    const firstNest = sim.world.nestSpawns[0];
    if (firstNest) {
      expect(scene.getTransformNodeByName(`nest-root-${firstNest.id}`)?.isWorldMatrixFrozen).toBe(
        true,
      );
      expect(scene.getTransformNodeByName(`nest-alive-${firstNest.id}`)?.isWorldMatrixFrozen).toBe(
        true,
      );
      expect(scene.getMeshByName(`nest-crater-${firstNest.id}`)?.isWorldMatrixFrozen).toBe(true);
      expect(scene.getTransformNodeByName(`glb-${firstNest.id}_root`)?.isWorldMatrixFrozen).toBe(
        true,
      );
      expect(scene.getMeshByName(`glb-${firstNest.id}_ChildMesh`)?.isWorldMatrixFrozen).toBe(true);
      expect(scene.getMeshByName(`nest-core-halo-${firstNest.id}`)?.isWorldMatrixFrozen).toBe(
        false,
      );
    }
    const firstBarrel = sim.world.barrelSpawns[0];
    if (firstBarrel) {
      expect(
        scene.getTransformNodeByName(`barrel-root-${firstBarrel.id}`)?.isWorldMatrixFrozen,
      ).toBe(true);
      expect(scene.getMeshByName(`barrel-body-${firstBarrel.id}`)?.isWorldMatrixFrozen).toBe(true);
      expect(scene.getMeshByName(`barrel-band-${firstBarrel.id}`)?.isWorldMatrixFrozen).toBe(true);
    }
    const firstCrate = sim.world.crateSpawns[0];
    if (firstCrate) {
      expect(scene.getTransformNodeByName(`crate-root-${firstCrate.id}`)?.isWorldMatrixFrozen).toBe(
        true,
      );
      expect(scene.getMeshByName(`crate-body-${firstCrate.id}`)?.isWorldMatrixFrozen).toBe(true);
      expect(scene.getMeshByName(`crate-lid-${firstCrate.id}`)?.isWorldMatrixFrozen).toBe(true);
      const crateBeacon = scene.getMeshByName(`crate-beacon-${firstCrate.id}`);
      expect(crateBeacon?.getClassName()).toBe("InstancedMesh");
      expect(crateBeacon?.isWorldMatrixFrozen).toBe(false);
    }
    const firstPylon = sim.world.winchAnchors.find((a) => !a.isBlastGate);
    if (firstPylon) {
      const pylonHalo = scene.getMeshByName(`pylon-halo-${firstPylon.id}`);
      expect(pylonHalo?.getClassName()).toBe("InstancedMesh");
    }
    expect(scene.getMeshByName("extraction-flare-0")?.getClassName()).toBe("InstancedMesh");

    // Verify M5 viewmodel setEnabled caching avoids redundant calls across steady-state frames
    const muzzleNode = scene.getTransformNodeByName("vm-muzzle-node");
    const flameConeForSpy = scene.getMeshByName("vm-flame-cone");
    expect(muzzleNode).not.toBeNull();
    expect(flameConeForSpy).not.toBeNull();
    if (muzzleNode && flameConeForSpy) {
      sim.startMission("operator");
      viewmodels.sync(sim, 1 / 60);
      const muzzleSpy = vi.spyOn(muzzleNode, "setEnabled");
      const flameSpy = vi.spyOn(flameConeForSpy, "setEnabled");
      viewmodels.sync(sim, 1 / 60);
      viewmodels.sync(sim, 1 / 60);
      expect(muzzleSpy).not.toHaveBeenCalled();
      expect(flameSpy).not.toHaveBeenCalled();
      muzzleSpy.mockRestore();
      flameSpy.mockRestore();
    }

    // Active mission: on-foot firing, ADS, grenade, drone skill, melee bat swing
    sim.startMission("operator");
    sim.step(1 / 60, { ...NEUTRAL_INPUT, fireHeld: true, adsHeld: true, skillPressed: true });
    sim.step(1 / 60, { ...NEUTRAL_INPUT, grenadePressed: true, selectWeapon: "flamethrower" });
    sim.player.fireCooldownSec = 0;
    sim.step(1 / 60, { ...NEUTRAL_INPUT, fireHeld: true });
    world.sync(sim);
    entities.sync(sim, 1 / 60);
    viewmodels.sync(sim, 1 / 60);
    expect(world.getActiveLightCount()).toBeLessThanOrEqual(4);
    // Flamethrower flame cone must be enabled while firing!
    const flameCone = scene.getMeshByName("vm-flame-cone");
    expect(flameCone?.isEnabled()).toBe(true);

    // Slain zombie animates smoothly from standing (no frame-0 snap) -> lying flat -> sinking near 30s
    sim.enemies = [];
    sim.spawnHordeAround(0, -50, 1, false);
    const ragZombie = sim.enemies[0];
    if (ragZombie) {
      ragZombie.alive = false;
      ragZombie.deathElapsedSec = 0;
      ragZombie.deathDurationSec = 0.52;
      ragZombie.deathStyle = "collapse";
      ragZombie.deathFallDir = -1;
      ragZombie.ragdollSec = 30;
    }
    entities.sync(sim, 1 / 60);
    const ragSlot = scene.getTransformNodeByName("zombie-slot-0");
    const ragEyeLeft = scene.getMeshByName("zombie-eyel-0");
    expect(ragSlot?.isEnabled()).toBe(true);
    // Frame 0 of death starts upright (zero glitch snap!)
    expect(Math.abs(ragSlot?.rotation.x ?? 99)).toBeLessThan(0.01);
    expect(ragEyeLeft?.isEnabled()).toBe(true);

    // Mid-collapse: smoothly rotating toward the ground
    if (ragZombie) {
      ragZombie.deathElapsedSec = 0.26;
      ragZombie.ragdollSec = 29.74;
    }
    entities.sync(sim, 1 / 60);
    expect(Math.abs(ragSlot?.rotation.x ?? 0)).toBeGreaterThan(0.2);
    expect(Math.abs(ragSlot?.rotation.x ?? 0)).toBeLessThan(Math.PI * 0.45);

    // Settled corpse: lying flat on the mud with extinguished eyes
    if (ragZombie) {
      ragZombie.deathElapsedSec = 1.2;
      ragZombie.ragdollSec = 28.8;
    }
    entities.sync(sim, 1 / 60);
    expect(Math.abs(ragSlot?.rotation.x ?? 0)).toBeCloseTo(Math.PI * 0.48, 2);
    expect(ragSlot?.position.y ?? -1).toBeCloseTo(0.18, 2);
    expect(ragEyeLeft?.isEnabled()).toBe(false);

    // Final 1.8s: corpse sinks smoothly into the mud before removal
    if (ragZombie) {
      ragZombie.ragdollSec = 0.45;
    }
    entities.sync(sim, 1 / 60);
    expect(ragSlot?.position.y ?? 99).toBeLessThan(0);

    // Launch death style + pool reuse for a fresh alive zombie cleanly re-enables glowing eyes
    if (ragZombie) {
      ragZombie.deathStyle = "launch";
      ragZombie.deathElapsedSec = 0.36;
      ragZombie.deathDurationSec = 0.72;
      ragZombie.ragdollSec = 29.64;
    }
    entities.sync(sim, 1 / 60);
    expect(ragSlot?.position.y ?? 0).toBeGreaterThan(1.0);

    if (ragZombie) {
      ragZombie.alive = true;
    }
    entities.sync(sim, 1 / 60);
    expect(ragEyeLeft?.isEnabled()).toBe(true);

    // Wonderboy melee swing + shotgun switch
    sim.step(1 / 60, { ...NEUTRAL_INPUT, meleePressed: true });
    viewmodels.sync(sim, 1 / 60);
    sim.step(0.4, {
      ...NEUTRAL_INPUT,
      selectWeapon: "holo-shotgun",
      interactOrReloadPressed: true,
    });
    viewmodels.sync(sim, 1 / 60);

    // Maverick tailgate ammo box beacon toggles between ready (acid-green) and cooldown (slate)
    const ammoBeacon = scene.getMeshByName("maverick-ammo-box-beacon");
    expect(ammoBeacon).not.toBeNull();
    sim.vehicle.ammoBoxCooldownSec = 0;
    entities.sync(sim, 1 / 60);
    expect(ammoBeacon?.scaling.y).toBeCloseTo(1, 2);
    sim.vehicle.ammoBoxCooldownSec = 25;
    entities.sync(sim, 1 / 60);
    expect(ammoBeacon?.scaling.y).toBeCloseTo(0.7, 2);

    // ADS aligns AR and Shotgun sights dead-center (x = 0) on the camera axis
    sim.setInVehicle(false);
    sim.player.meleeSwingSec = 0;
    sim.player.reloadingSec = 0;
    sim.setActiveWeapon("assault-rifle");
    sim.player.adsBlend = 1;
    viewmodels.sync(sim, 1);
    const gunPivot = scene.getTransformNodeByName("toxic-vm-gun-pivot");
    expect(gunPivot?.position.x).toBeCloseTo(0, 2);
    expect(gunPivot?.position.y).toBeCloseTo(-0.13, 1);

    // Maverick driving + off-axis roof HMG turret rotation + winch + EMP + Boss + Extraction
    sim.setInVehicle(true);
    sim.setVehiclePose(0, -4, 0, 10);
    sim.forceWinchAttach("blast-gate-anchor");
    sim.step(1 / 60, {
      ...NEUTRAL_INPUT,
      aimDeltaYaw: Math.PI * 0.5,
      winchHeld: true,
      fireHeld: true,
      empPressed: true,
    });
    world.sync(sim);
    entities.sync(sim, 1 / 60);
    viewmodels.sync(sim, 1 / 60);
    const turretYawNode = scene.getTransformNodeByName("maverick-turret-yaw");
    expect(Math.abs(turretYawNode?.rotation.y ?? 0)).toBeGreaterThan(1.0);
    expect(world.getActiveLightCount()).toBeLessThanOrEqual(4);

    // Defender barricade + Slob boss + Extraction beacon
    sim.openBlastGate();
    sim.setClass("defender");
    sim.setInVehicle(false);
    sim.player.skillCooldownSec = 0;
    sim.step(1 / 60, { ...NEUTRAL_INPUT, skillPressed: true });
    sim.spawnSlobBossAt(0, 62);
    sim.spawnHordeAround(0, 56, 8, true);
    world.sync(sim);
    entities.sync(sim, 1 / 60);

    sim.triggerExtractionPhase();
    sim.setPlayerPose(0, 74, 0);
    sim.step(1 / 60, NEUTRAL_INPUT);
    world.sync(sim);
    entities.sync(sim, 1 / 60);

    // Idempotent disposal across all renderers
    viewmodels.dispose();
    viewmodels.dispose();
    entities.dispose();
    entities.dispose();
    world.dispose();
    world.dispose();
    catalog.dispose();
    camera.dispose();
    scene.dispose();
    engine.dispose();
  });
});
