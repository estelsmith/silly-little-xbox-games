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
import type { SimInputFrame, ToxicModelId } from "./types.ts";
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

    const isZombieModel = srcStr.includes("zombie-");

    const container = {
      materials: [mat],
      meshes: [mesh],
      instantiateModelsToScene: (nameFn: (n: string) => string) => {
        const rootNode = new TransformNode(nameFn("Root"), targetScene);
        const childMesh = new Mesh(nameFn("ChildMesh"), targetScene);
        childMesh.parent = rootNode;
        childMesh.isPickable = true;
        const extraNodes: TransformNode[] = [];
        if (isZombieModel) {
          for (const part of [
            "BodyPivot",
            "Head",
            "EyeL",
            "EyeR",
            "ArmL",
            "ArmR",
            "LegL",
            "LegR",
            "NukerSac",
            "SpitterSac",
          ]) {
            const partNode = new TransformNode(nameFn(part), targetScene);
            partNode.parent = rootNode;
            extraNodes.push(partNode);
          }
        }
        return {
          rootNodes: [rootNode],
          animationGroups: [],
          dispose: () => {
            for (const extra of extraNodes) {
              extra.dispose();
            }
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

const EXPECTED_LIGHT_BUDGETS: Readonly<Record<ToxicModelId, number>> = {
  "maverick-truck": 4,
  "assault-rifle": 4,
  "holo-shotgun": 4,
  flamethrower: 4,
  "wonderboy-bat": 4,
  "tactical-hands": 4,
  "operator-drone": 4,
  "slob-boss": 4,
  "sludge-nest": 4,
  "zombie-roamer": 2,
  "zombie-sprinter": 2,
  "zombie-nuker": 2,
  "zombie-spitter": 2,
  "winch-pylon": 2,
  "dead-pine": 2,
  "explosive-barrel": 2,
  "supply-crate": 3,
  "tendril-arch": 2,
};

describe("ToxicModelCatalog", () => {
  it("stays ready synchronously on NullEngine without a loader", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new ToxicModelCatalog(scene);

    expect(TOXIC_MODEL_IDS).toHaveLength(18);
    expect(catalog.getTotalModelCount()).toBe(18);
    expect(catalog.areModelsReady()).toBe(true);
    expect(catalog.getLoadedModelCount()).toBe(0);

    for (const id of [
      "tactical-hands",
      "zombie-roamer",
      "zombie-sprinter",
      "zombie-nuker",
      "zombie-spitter",
      "explosive-barrel",
      "supply-crate",
      "tendril-arch",
    ] as const) {
      expect(TOXIC_MODEL_IDS).toContain(id);
    }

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

  it("loads all 18 models with a mock loader, applies 4/3/2 light budgets, and instantiates cleanly", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();
    const materialBySource = new Map<string, PBRMaterial>();
    const mockLoader = createMockAssetLoader(materialBySource);

    const catalog = new ToxicModelCatalog(scene, { loader: mockLoader, onAllLoaded });
    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    expect(catalog.getLoadedModelCount()).toBe(18);
    expect(onAllLoaded).toHaveBeenCalledOnce();

    for (const id of TOXIC_MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(true);
      const spec = catalog.getAssetSpec(id);
      const mat = spec ? materialBySource.get(spec.url) : undefined;
      expect(mat?.usePhysicalLightFalloff).toBe(false);
      expect(mat?.isFrozen).toBe(true);
      expect(mat?.maxSimultaneousLights).toBe(EXPECTED_LIGHT_BUDGETS[id]);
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

    // Sync title state (procedural fallbacks before models finish loading)
    expect(scene.getMeshByName("vm-glove")).not.toBeNull();
    expect(scene.getMeshByName("vm-forearm")).not.toBeNull();
    expect(scene.getMaterialByName("vm-fb-sleeve")?.isFrozen).toBe(true);
    world.sync(sim);
    entities.sync(sim, 1 / 60);
    viewmodels.sync(sim, 1 / 60);

    // Wait for mock models to finish loading & hot-swap all 18 .glb slots
    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });
    world.rebuildFromModels();
    entities.rebuildFromModels();
    viewmodels.rebuildFromModels();

    // Verify M5 static material freezing (viewmodels) & dynamic materials remaining unfrozen
    expect(scene.getMaterialByName("vm-fb-glove")?.isFrozen).toBe(true);
    expect(scene.getMaterialByName("vm-fb-sleeve")).toBeNull();
    expect(scene.getMaterialByName("vm-muzzle-mat")?.isFrozen).toBe(true);
    expect(scene.getMaterialByName("vm-muzzle-hot-mat")?.isFrozen).toBe(true);
    expect(scene.getMaterialByName("vm-flame-mat")?.isFrozen).toBe(true);
    expect(scene.getMaterialByName("vm-flame-inner-mat")?.isFrozen).toBe(true);
    expect(scene.getMaterialByName("maverick-emp-mat")?.isFrozen).toBe(false);
    expect(scene.getMaterialByName("slob-pustule-aura-mat")?.isFrozen).toBe(false);
    expect(scene.getMaterialByName("barricade-field-mat")?.isFrozen).toBe(false);
    expect(scene.getMaterialByName("blast-gate-status-mat")?.isFrozen).toBe(false);
    expect(scene.getMaterialByName("extraction-ring-mat")?.isFrozen).toBe(false);

    // Verify tactical-hands .glb swapped cleanly onto gunRigPivot and disposed fallback boxes
    expect(scene.getMeshByName("vm-glove")).toBeNull();
    expect(scene.getMeshByName("vm-forearm")).toBeNull();
    const handsModelRoot = scene.getTransformNodeByName("vm-tactical-hands_root");
    expect(handsModelRoot).not.toBeNull();
    expect(handsModelRoot?.parent?.name).toBe("vm-slot-tactical-hands");
    expect(handsModelRoot?.position.x).toBe(0);
    expect(handsModelRoot?.position.y).toBe(0);
    expect(handsModelRoot?.position.z).toBe(0);
    const handsChildMeshes = handsModelRoot?.getChildMeshes(false) ?? [];
    expect(handsChildMeshes.length).toBeGreaterThan(0);
    for (const mesh of handsChildMeshes) {
      expect(mesh.renderingGroupId).toBe(1);
      expect(mesh.isPickable).toBe(false);
    }

    // Verify upgraded gunfire flash & layered flame plume meshes live in viewmodel rendering group
    for (const flashMeshName of [
      "vm-muzzle-spark",
      "vm-muzzle-star-h",
      "vm-muzzle-star-v",
      "vm-muzzle-star-d1",
      "vm-muzzle-star-d2",
      "vm-flame-inner-cone",
    ]) {
      const m = scene.getMeshByName(flashMeshName);
      expect(m).not.toBeNull();
      expect(m?.renderingGroupId).toBe(1);
      expect(m?.isPickable).toBe(false);
    }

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
      expect(scene.getMeshByName(`fb-barrel-body-${firstBarrel.id}`)).toBeNull();
      expect(scene.getMeshByName("fb-barrel-body-proto")).toBeNull();
      expect(scene.getTransformNodeByName(`glb-${firstBarrel.id}_root`)?.isWorldMatrixFrozen).toBe(
        true,
      );
      expect(scene.getMeshByName(`glb-${firstBarrel.id}_ChildMesh`)?.isWorldMatrixFrozen).toBe(
        true,
      );
    }
    const firstCrate = sim.world.crateSpawns[0];
    if (firstCrate) {
      expect(scene.getTransformNodeByName(`crate-root-${firstCrate.id}`)?.isWorldMatrixFrozen).toBe(
        true,
      );
      expect(scene.getMeshByName(`fb-crate-body-${firstCrate.id}`)).toBeNull();
      expect(scene.getMeshByName("fb-crate-body-proto")).toBeNull();
      expect(scene.getTransformNodeByName(`glb-${firstCrate.id}_root`)?.isWorldMatrixFrozen).toBe(
        true,
      );
      expect(scene.getMeshByName(`glb-${firstCrate.id}_ChildMesh`)?.isWorldMatrixFrozen).toBe(true);
      const crateBeacon = scene.getMeshByName(`crate-beacon-${firstCrate.id}`);
      expect(crateBeacon?.getClassName()).toBe("InstancedMesh");
      expect(crateBeacon?.isWorldMatrixFrozen).toBe(false);
    }
    const firstArch = sim.world.props.find((p) => p.kind === "tendril-arch");
    if (firstArch) {
      expect(scene.getTransformNodeByName(`glb-${firstArch.id}_root`)?.isWorldMatrixFrozen).toBe(
        true,
      );
      expect(scene.getMeshByName(`glb-${firstArch.id}_ChildMesh`)?.isWorldMatrixFrozen).toBe(true);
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

    // Active mission: on-foot AR firing shows gunfire spark + cross-star fins (hiding flame cones)
    sim.startMission("operator");
    sim.step(1 / 60, { ...NEUTRAL_INPUT, fireHeld: true, adsHeld: true, skillPressed: true });
    viewmodels.sync(sim, 1 / 60);
    expect(scene.getMeshByName("vm-muzzle-spark")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("vm-muzzle-star-h")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("vm-muzzle-star-v")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("vm-flame-cone")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("vm-flame-inner-cone")?.isEnabled()).toBe(false);

    // Switch to flamethrower & fire: both outer orange & bright yellow inner flame cones must enable
    sim.step(1 / 60, { ...NEUTRAL_INPUT, grenadePressed: true, selectWeapon: "flamethrower" });
    sim.player.fireCooldownSec = 0;
    sim.step(1 / 60, { ...NEUTRAL_INPUT, fireHeld: true });
    world.sync(sim);
    entities.sync(sim, 1 / 60);
    viewmodels.sync(sim, 1 / 60);
    expect(world.getActiveLightCount()).toBeLessThanOrEqual(4);
    const flameCone = scene.getMeshByName("vm-flame-cone");
    const flameInnerCone = scene.getMeshByName("vm-flame-inner-cone");
    expect(flameCone?.isEnabled()).toBe(true);
    expect(flameInnerCone?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("vm-muzzle-spark")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("vm-muzzle-star-h")?.isEnabled()).toBe(false);

    // Slain zombie (.glb articulated pool) animates smoothly from standing -> lying flat -> sinking
    expect(scene.getTransformNodeByName("zombie-slot-0")).toBeNull();
    expect(scene.getMeshByName("zombie-eyel-0")).toBeNull();
    expect(scene.getMaterialByName("zombie-skin-mat")).toBeNull();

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
    const ragKind = ragZombie?.kind ?? "roamer";
    const ragSlot = scene.getTransformNodeByName(`glb-zombie-${ragKind}-0_root`);
    const ragEyeLeft = scene.getTransformNodeByName(`glb-zombie-${ragKind}-0_EyeL`);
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

    // Idempotent disposal across all renderers & zero tactical-hands / flash leaks
    viewmodels.dispose();
    viewmodels.dispose();
    expect(scene.getTransformNodeByName("vm-tactical-hands_root")).toBeNull();
    expect(scene.getTransformNodeByName("vm-slot-tactical-hands")).toBeNull();
    expect(scene.getMeshByName("vm-muzzle-spark")).toBeNull();
    expect(scene.getMeshByName("vm-muzzle-star-h")).toBeNull();
    expect(scene.getMeshByName("vm-muzzle-star-v")).toBeNull();
    expect(scene.getMeshByName("vm-muzzle-star-d1")).toBeNull();
    expect(scene.getMeshByName("vm-muzzle-star-d2")).toBeNull();
    expect(scene.getMeshByName("vm-flame-inner-cone")).toBeNull();
    expect(scene.getMaterialByName("vm-muzzle-hot-mat")).toBeNull();
    expect(scene.getMaterialByName("vm-flame-inner-mat")).toBeNull();
    expect(scene.getMaterialByName("vm-fb-glove")).toBeNull();

    entities.dispose();
    entities.dispose();
    world.dispose();
    world.dispose();
    catalog.dispose();
    camera.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("swaps tactical-hands cleanly on ToxicViewmodelRenderer and disposes fallbacks when unloaded", async () => {
    // 1. Dispose before models load: fallback glove, forearm & sleeve material clean up with zero leaks
    const engineA = new NullEngine();
    const sceneA = new Scene(engineA);
    const camA = new UniversalCamera("vm-cam-a", new Vector3(0, 1.68, 0), sceneA);
    const catalogA = new ToxicModelCatalog(sceneA);
    const vmA = new ToxicViewmodelRenderer(sceneA, camA, catalogA);

    expect(sceneA.getMeshByName("vm-glove")).not.toBeNull();
    expect(sceneA.getMeshByName("vm-forearm")).not.toBeNull();
    expect(sceneA.getMaterialByName("vm-fb-sleeve")).not.toBeNull();
    expect(sceneA.getTransformNodeByName("vm-tactical-hands_root")).toBeNull();

    vmA.dispose();
    expect(sceneA.getMeshByName("vm-glove")).toBeNull();
    expect(sceneA.getMeshByName("vm-forearm")).toBeNull();
    expect(sceneA.getMaterialByName("vm-fb-sleeve")).toBeNull();
    expect(sceneA.getMaterialByName("vm-fb-glove")).toBeNull();

    catalogA.dispose();
    camA.dispose();
    sceneA.dispose();
    engineA.dispose();

    // 2. Repeated rebuildFromModels() after load is idempotent (no duplicate tactical-hands instances)
    const engineB = new NullEngine();
    const sceneB = new Scene(engineB);
    const camB = new UniversalCamera("vm-cam-b", new Vector3(0, 1.68, 0), sceneB);
    const catalogB = new ToxicModelCatalog(sceneB, { loader: createMockAssetLoader() });
    const vmB = new ToxicViewmodelRenderer(sceneB, camB, catalogB);

    await vi.waitFor(() => {
      expect(catalogB.areModelsReady()).toBe(true);
    });
    vmB.rebuildFromModels();
    const firstHandsRoot = sceneB.getTransformNodeByName("vm-tactical-hands_root");
    expect(firstHandsRoot).not.toBeNull();
    const meshCountAfterFirstSwap = sceneB.meshes.length;

    vmB.rebuildFromModels();
    expect(sceneB.getTransformNodeByName("vm-tactical-hands_root")).toBe(firstHandsRoot);
    expect(sceneB.meshes.length).toBe(meshCountAfterFirstSwap);

    vmB.dispose();
    expect(sceneB.getTransformNodeByName("vm-tactical-hands_root")).toBeNull();
    catalogB.dispose();
    camB.dispose();
    sceneB.dispose();
    engineB.dispose();
  });
});
