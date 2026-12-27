import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Constants } from "@babylonjs/core/Engines/constants";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it, vi } from "vitest";
import { ToxicEntitiesRenderer } from "./entities3d.ts";
import {
  HORDE_AND_PROP_IDS,
  TOXIC_MODEL_IDS,
  ToxicModelCatalog,
  type CatalogModelId,
} from "./modelCatalog.ts";
import { SludgeSquadSimulation } from "./simulation.ts";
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

function createMockAssetLoader(
  materialBySource?: Map<string, PBRMaterial>,
  containerBySource?: Map<string, AssetContainer>,
) {
  return vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
    const mat = new PBRMaterial("mock-pbr", targetScene);
    mat.usePhysicalLightFalloff = true;
    const srcStr = typeof source === "string" ? source : "buf";
    materialBySource?.set(srcStr, mat);

    const mesh = new Mesh("mock-mesh", targetScene);
    mesh.material = mat;
    mesh.isPickable = true;

    const isZombieModel = srcStr.includes("zombie-");
    const isMaverickModel = srcStr.includes("maverick-truck");
    const isAssaultRifleModel = srcStr.includes("assault-rifle");
    const isShotgunModel = srcStr.includes("holo-shotgun");
    const isFlamethrowerModel = srcStr.includes("flamethrower");
    const isHandsModel = srcStr.includes("tactical-hands");

    const container = {
      materials: [mat],
      meshes: [mesh],
      instantiateModelsToScene: (nameFn: (n: string) => string) => {
        const rootNode = new TransformNode(nameFn("Root"), targetScene);
        const childMesh = new Mesh(nameFn("ChildMesh"), targetScene);
        childMesh.parent = rootNode;
        childMesh.isPickable = true;
        const extraNodes: TransformNode[] = [];
        const addNode = (part: string, parent: TransformNode = rootNode): TransformNode => {
          const partNode = new TransformNode(nameFn(part), targetScene);
          partNode.parent = parent;
          partNode.rotationQuaternion = Quaternion.Identity();
          extraNodes.push(partNode);
          return partNode;
        };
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
            addNode(part);
          }
        }
        if (isMaverickModel) {
          const flPivot = addNode("WheelFLPivot");
          addNode("WheelFL", flPivot);
          const frPivot = addNode("WheelFRPivot");
          addNode("WheelFR", frPivot);
          addNode("WheelRL");
          addNode("WheelRR");
        }
        if (isAssaultRifleModel) {
          addNode("ARMagazine");
          addNode("ARChargingHandle");
          addNode("ARBoltCarrier");
        }
        if (isShotgunModel) {
          addNode("ShotgunPumpForend");
          addNode("ShotgunReloadShell");
        }
        if (isFlamethrowerModel) {
          addNode("FlamerFuelTankL");
          addNode("FlamerFuelTankR");
        }
        if (isHandsModel) {
          addNode("HandRight");
          addNode("HandLeft");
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
    containerBySource?.set(srcStr, container);
    return Promise.resolve(container);
  });
}

const EXPECTED_LIGHT_BUDGETS: Readonly<Record<CatalogModelId, number>> = {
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
  "supply-crate": 2,
  "tendril-arch": 2,
  "wrecked-car": 2,
  "sandbag-bunker": 2,
  "barracks-terminal": 4,
  "range-target": 2,
  "frag-grenade": 4,
};

describe("ToxicModelCatalog", () => {
  it("stays ready synchronously on NullEngine without a loader", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new ToxicModelCatalog(scene);

    expect(TOXIC_MODEL_IDS).toHaveLength(23);
    expect(catalog.getTotalModelCount()).toBe(23);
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
      "wrecked-car",
      "sandbag-bunker",
      "barracks-terminal",
      "range-target",
      "frag-grenade",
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

  it("loads all 23 models with a mock loader, converts horde/prop PBR to frozen 2-light StandardMaterial, keeps hero PBR at 4 lights, and instantiates cleanly", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();
    const materialBySource = new Map<string, PBRMaterial>();
    const containerBySource = new Map<string, AssetContainer>();
    const mockLoader = createMockAssetLoader(materialBySource, containerBySource);

    const catalog = new ToxicModelCatalog(scene, { loader: mockLoader, onAllLoaded });
    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });

    expect(catalog.getLoadedModelCount()).toBe(23);
    expect(onAllLoaded).toHaveBeenCalledOnce();
    expect(HORDE_AND_PROP_IDS.has("frag-grenade")).toBe(false);

    for (const id of TOXIC_MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(true);
      const spec = catalog.getAssetSpec(id);
      const container = spec ? containerBySource.get(spec.url) : undefined;
      const activeMat = container?.materials[0];
      expect(activeMat).toBeDefined();
      expect(activeMat?.isFrozen).toBe(true);

      if (HORDE_AND_PROP_IDS.has(id)) {
        expect(activeMat).toBeInstanceOf(StandardMaterial);
        const stdMat = activeMat as StandardMaterial;
        expect(stdMat.maxSimultaneousLights).toBe(2);
        expect(stdMat.bumpTexture).toBeNull();
        expect(stdMat.twoSidedLighting).toBe(!stdMat.backFaceCulling);
      } else {
        expect(activeMat).toBeInstanceOf(PBRMaterial);
        const pbrMat = activeMat as PBRMaterial;
        expect(pbrMat.usePhysicalLightFalloff).toBe(false);
        expect(pbrMat.maxSimultaneousLights).toBe(EXPECTED_LIGHT_BUDGETS[id]);
      }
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
    const sim = new SludgeSquadSimulation("operator");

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

    // Verify M5 static material freezing (viewmodels) & additive flash/flame material settings
    expect(scene.getMaterialByName("vm-fb-glove")?.isFrozen).toBe(true);
    expect(scene.getMaterialByName("vm-fb-sleeve")).toBeNull();
    for (const flashMatName of [
      "vm-muzzle-mat",
      "vm-muzzle-plume-mat",
      "vm-muzzle-hot-mat",
      "vm-flame-nozzle-mat",
      "vm-flame-puff-mat-0",
      "vm-flame-spark-mat",
    ]) {
      const mat = scene.getMaterialByName(flashMatName) as StandardMaterial | null;
      expect(mat).not.toBeNull();
      expect(mat?.isFrozen).toBe(true);
      expect(mat?.alphaMode).toBe(Constants.ALPHA_ADD);
      expect(mat?.disableDepthWrite).toBe(true);
      expect(mat?.backFaceCulling).toBe(false);
    }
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

    // Verify additive crossed-plane gunfire flash & volumetric nozzle flare meshes live in viewmodel rendering group
    for (const flashMeshName of [
      "vm-muzzle-star",
      "vm-muzzle-plume-h",
      "vm-muzzle-plume-v",
      "vm-muzzle-core-glow",
      "vm-flame-nozzle-flare",
      "vm-flame-nozzle-jet",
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
    const flameFlareForSpy = scene.getMeshByName("vm-flame-nozzle-flare");
    expect(muzzleNode).not.toBeNull();
    expect(flameFlareForSpy).not.toBeNull();
    if (muzzleNode && flameFlareForSpy) {
      sim.startMission("operator");
      viewmodels.sync(sim, 1 / 60);
      const muzzleSpy = vi.spyOn(muzzleNode, "setEnabled");
      const flameSpy = vi.spyOn(flameFlareForSpy, "setEnabled");
      viewmodels.sync(sim, 1 / 60);
      viewmodels.sync(sim, 1 / 60);
      expect(muzzleSpy).not.toHaveBeenCalled();
      expect(flameSpy).not.toHaveBeenCalled();
      muzzleSpy.mockRestore();
      flameSpy.mockRestore();
    }

    // Active mission: on-foot AR firing shows additive crossed-plane flash (hiding flame nozzle) & compact ADS scale
    sim.startMission("operator");
    sim.player.adsBlend = 0;
    sim.player.recoilKick = 0.65;
    viewmodels.sync(sim, 1);
    const muzzleStar = scene.getMeshByName("vm-muzzle-star");
    const hipStarScale = muzzleStar?.scaling.x ?? 0;
    expect(muzzleStar?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("vm-muzzle-plume-h")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("vm-muzzle-plume-v")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("vm-muzzle-core-glow")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("vm-flame-nozzle-flare")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("vm-flame-nozzle-jet")?.isEnabled()).toBe(false);

    sim.player.adsBlend = 1;
    sim.player.recoilKick = 0.65;
    viewmodels.sync(sim, 1);
    const adsStarScale = muzzleStar?.scaling.x ?? 0;
    expect(adsStarScale).toBeGreaterThan(0);
    expect(adsStarScale).toBeLessThan(hipStarScale * 0.6);

    sim.step(1 / 60, { ...NEUTRAL_INPUT, fireHeld: true, adsHeld: true, skillPressed: true });
    viewmodels.sync(sim, 1 / 60);
    expect(scene.getMeshByName("vm-muzzle-star")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("vm-muzzle-plume-h")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("vm-muzzle-plume-v")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("vm-muzzle-core-glow")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("vm-flame-nozzle-flare")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("vm-flame-nozzle-jet")?.isEnabled()).toBe(false);

    // Switch to flamethrower & fire: volumetric nozzle flare/jet + world-space fire puffs must enable
    sim.step(1 / 60, { ...NEUTRAL_INPUT, grenadePressed: true, selectWeapon: "flamethrower" });
    sim.player.weaponSwapTimerSec = 0;
    sim.player.fireCooldownSec = 0;
    sim.step(1 / 60, { ...NEUTRAL_INPUT, fireHeld: true });
    world.sync(sim);
    entities.sync(sim, 1 / 60);
    viewmodels.sync(sim, 1 / 60);
    expect(world.getActiveLightCount()).toBeLessThanOrEqual(4);
    const flameFlare = scene.getMeshByName("vm-flame-nozzle-flare");
    const flameJet = scene.getMeshByName("vm-flame-nozzle-jet");
    expect(flameFlare?.isEnabled()).toBe(true);
    expect(flameJet?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("vm-muzzle-star")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("vm-muzzle-plume-h")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("vm-muzzle-plume-v")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("vm-muzzle-core-glow")?.isEnabled()).toBe(false);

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

    // Settled corpse: lying flat on the terrain with extinguished eyes
    if (ragZombie) {
      ragZombie.deathElapsedSec = 1.2;
      ragZombie.ragdollSec = 28.8;
    }
    entities.sync(sim, 1 / 60);
    const ragGroundY = ragZombie?.y ?? 0;
    expect(Math.abs(ragSlot?.rotation.x ?? 0)).toBeCloseTo(Math.PI * 0.48, 2);
    expect(ragSlot?.position.y ?? -1).toBeCloseTo(ragGroundY + 0.18, 2);
    expect(ragEyeLeft?.isEnabled()).toBe(false);

    // Final 1.8s: corpse sinks smoothly into the mud below terrain ground before removal
    if (ragZombie) {
      ragZombie.ragdollSec = 0.45;
    }
    entities.sync(sim, 1 / 60);
    expect(ragSlot?.position.y ?? 99).toBeLessThan(ragGroundY);

    // Launch death style + pool reuse for a fresh alive zombie cleanly re-enables glowing eyes
    if (ragZombie) {
      ragZombie.deathStyle = "launch";
      ragZombie.deathElapsedSec = 0.36;
      ragZombie.deathDurationSec = 0.72;
      ragZombie.ragdollSec = 29.64;
    }
    entities.sync(sim, 1 / 60);
    expect(ragSlot?.position.y ?? 0).toBeGreaterThan(ragGroundY + 1.0);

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
    sim.player.weaponSwapTimerSec = 0;
    sim.player.grenadeThrowTimerSec = 0;
    sim.setActiveWeapon("assault-rifle");
    sim.player.adsBlend = 1;
    for (let settle = 0; settle < 6; settle += 1) {
      viewmodels.sync(sim, 0.1);
    }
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
    expect(scene.getMeshByName("vm-muzzle-star")).toBeNull();
    expect(scene.getMeshByName("vm-muzzle-plume-h")).toBeNull();
    expect(scene.getMeshByName("vm-muzzle-plume-v")).toBeNull();
    expect(scene.getMeshByName("vm-muzzle-core-glow")).toBeNull();
    expect(scene.getMeshByName("vm-flame-nozzle-flare")).toBeNull();
    expect(scene.getMeshByName("vm-flame-nozzle-jet")).toBeNull();
    expect(scene.getMeshByName("vm-flame-puff-0")).toBeNull();
    expect(scene.getMaterialByName("vm-muzzle-mat")).toBeNull();
    expect(scene.getMaterialByName("vm-muzzle-plume-mat")).toBeNull();
    expect(scene.getMaterialByName("vm-muzzle-hot-mat")).toBeNull();
    expect(scene.getMaterialByName("vm-flame-nozzle-mat")).toBeNull();
    expect(scene.getMaterialByName("vm-flame-puff-mat-0")).toBeNull();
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

  it("spins all 4 Maverick wheels and steers front axle on both fallback and .glb rigs", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const sim = new SludgeSquadSimulation("operator");
    const catalog = new ToxicModelCatalog(scene, {
      loader: createMockAssetLoader(),
      autoLoad: false,
    });
    const entities = new ToxicEntitiesRenderer(scene, catalog);

    // 1. Procedural fallback wheels steer (+steerAngle) and spin (wheelSpin * 1.32)
    sim.vehicle.wheelSpin = 2.5;
    sim.vehicle.steerAngle = 0.42;
    entities.sync(sim, 1 / 60);

    const fbPivotFL = scene.getTransformNodeByName("fb-mav-wheel-fl-pivot");
    const fbPivotFR = scene.getTransformNodeByName("fb-mav-wheel-fr-pivot");
    expect(fbPivotFL?.rotation.y).toBeCloseTo(0.42, 4);
    expect(fbPivotFR?.rotation.y).toBeCloseTo(0.42, 4);
    for (const key of ["fl", "fr", "rl", "rr"]) {
      const spinNode = scene.getTransformNodeByName(`fb-mav-wheel-spin-${key}`);
      expect(spinNode?.rotation.x).toBeCloseTo(2.5 * 1.32, 4);
    }

    // 2. Load .glb models and swap Maverick: fallbacks disposed, .glb front pivots negate steerAngle & wheels keep +spin
    await catalog.loadProgressive({ batchSize: 23 });
    entities.rebuildHeroModels();

    expect(scene.getTransformNodeByName("fb-mav-wheel-fl-pivot")).toBeNull();
    expect(scene.getTransformNodeByName("fb-mav-wheel-spin-fl")).toBeNull();
    expect(scene.getMeshByName("fb-mav-wheel-fl")).toBeNull();

    const glbPivotFL = scene.getTransformNodeByName("glb-maverick_WheelFLPivot");
    const glbPivotFR = scene.getTransformNodeByName("glb-maverick_WheelFRPivot");
    const glbWheelFL = scene.getTransformNodeByName("glb-maverick_WheelFL");
    const glbWheelFR = scene.getTransformNodeByName("glb-maverick_WheelFR");
    const glbWheelRL = scene.getTransformNodeByName("glb-maverick_WheelRL");
    const glbWheelRR = scene.getTransformNodeByName("glb-maverick_WheelRR");
    for (const node of [glbPivotFL, glbPivotFR, glbWheelFL, glbWheelFR, glbWheelRL, glbWheelRR]) {
      expect(node).not.toBeNull();
      expect(node?.rotationQuaternion).toBeNull();
    }

    sim.vehicle.wheelSpin = 3.25;
    sim.vehicle.steerAngle = 0.35;
    entities.sync(sim, 1 / 60);

    expect(glbPivotFL?.rotation.y).toBeCloseTo(-0.35, 4);
    expect(glbPivotFR?.rotation.y).toBeCloseTo(-0.35, 4);
    for (const wheel of [glbWheelFL, glbWheelFR, glbWheelRL, glbWheelRR]) {
      expect(wheel?.rotation.x).toBeCloseTo(3.25 * 1.32, 4);
    }

    entities.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("animates multi-stage AR, Shotgun, and Flamethrower reloads plus HandLeft and resets cleanly at rest", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("reload-cam", new Vector3(0, 1.68, 0), scene);
    const sim = new SludgeSquadSimulation("operator");
    const catalog = new ToxicModelCatalog(scene, { loader: createMockAssetLoader() });
    const viewmodels = new ToxicViewmodelRenderer(scene, camera, catalog);

    await vi.waitFor(() => {
      expect(catalog.areModelsReady()).toBe(true);
    });
    viewmodels.rebuildFromModels();

    const arMag = scene.getTransformNodeByName("vm-assault-rifle_ARMagazine");
    const arHandle = scene.getTransformNodeByName("vm-assault-rifle_ARChargingHandle");
    const arBolt = scene.getTransformNodeByName("vm-assault-rifle_ARBoltCarrier");
    const sgPump = scene.getTransformNodeByName("vm-holo-shotgun_ShotgunPumpForend");
    const sgShell = scene.getTransformNodeByName("vm-holo-shotgun_ShotgunReloadShell");
    const flTankL = scene.getTransformNodeByName("vm-flamethrower_FlamerFuelTankL");
    const flTankR = scene.getTransformNodeByName("vm-flamethrower_FlamerFuelTankR");
    const handLeft = scene.getTransformNodeByName("vm-tactical-hands_HandLeft");

    expect(arMag).not.toBeNull();
    expect(arHandle).not.toBeNull();
    expect(arBolt).not.toBeNull();
    expect(sgPump).not.toBeNull();
    expect(sgShell).not.toBeNull();
    expect(sgShell?.isEnabled()).toBe(false);
    expect(flTankL).not.toBeNull();
    expect(flTankR).not.toBeNull();
    expect(handLeft).not.toBeNull();

    sim.startMission("operator");
    sim.setInVehicle(false);

    // 1. Assault Rifle reload: mag drop -> mid-swap hidden -> charging handle & bolt rack -> clean reset
    sim.setActiveWeapon("assault-rifle");
    sim.player.reloadDurationSec = 2.0;

    // p = 0.32 (mag eject/drop)
    sim.player.reloadingSec = 2.0 * (1 - 0.32);
    viewmodels.sync(sim, 1 / 60);
    expect(arMag?.isEnabled()).toBe(true);
    expect(arMag?.position.y ?? 0).toBeLessThan(-0.1);
    expect(handLeft?.position.y ?? 0).toBeLessThan(-0.08);

    // p = 0.41 (mid-swap magazine hidden)
    sim.player.reloadingSec = 2.0 * (1 - 0.41);
    viewmodels.sync(sim, 1 / 60);
    expect(arMag?.isEnabled()).toBe(false);

    // p = 0.80 (charging handle & bolt carrier pulled fully back)
    sim.player.reloadingSec = 2.0 * (1 - 0.8);
    viewmodels.sync(sim, 1 / 60);
    expect(arMag?.isEnabled()).toBe(true);
    expect(arHandle?.position.z ?? 0).toBeLessThan(-0.05);
    expect(arBolt?.position.z ?? 0).toBeLessThan(-0.05);
    expect(handLeft?.position.z ?? 0).toBeLessThan(-0.15);

    // Rest reset
    sim.player.reloadingSec = 0;
    viewmodels.sync(sim, 1 / 60);
    expect(arMag?.position.y).toBeCloseTo(0, 5);
    expect(arHandle?.position.z).toBeCloseTo(0, 5);
    expect(arBolt?.position.z).toBeCloseTo(0, 5);
    expect(handLeft?.position.y).toBeCloseTo(0, 5);
    expect(handLeft?.position.z).toBeCloseTo(0, 5);

    // 2. Holo-Shotgun phase-driven 1:1 shell reload: "enter" -> "shell" -> "pump" -> fire-interrupt -> post-shot pump
    sim.setActiveWeapon("holo-shotgun");
    sim.player.reloadDurationSec = 1.44;
    const sgGunPivot = scene.getTransformNodeByName("toxic-vm-gun-pivot");

    // Phase "enter": shotgun cants clockwise & rolls loading port open, HandLeft sweeps toward breech, shell stays hidden
    sim.player.reloadingSec = 1.28;
    sim.player.shotgunReloadPhase = "enter";
    sim.player.shotgunPhaseElapsedSec = 0.18;
    sim.player.shotgunPhaseDurationSec = 0.22;
    viewmodels.sync(sim, 1 / 60);
    expect(sgGunPivot?.rotation.z ?? 0).toBeLessThan(-0.7);
    expect(sgGunPivot?.rotation.y ?? 0).toBeLessThan(-0.3);
    expect(sgShell?.isEnabled()).toBe(false);
    expect(sgShell?.scaling.x).toBeCloseTo(1, 4);
    expect(handLeft?.position.y ?? 0).toBeLessThan(-0.08);

    // Phase "shell" (mid-feed): shell enabled, scaled 1.45x, rising into port with HandLeft cradling behind/below-left
    sim.player.reloadingSec = 1.0;
    sim.player.shotgunReloadPhase = "shell";
    sim.player.shotgunPhaseElapsedSec = 0.14;
    sim.player.shotgunPhaseDurationSec = 0.42;
    viewmodels.sync(sim, 1 / 60);
    const earlyShellY = sgShell?.position.y ?? -99;
    expect(sgGunPivot?.rotation.z ?? 0).toBeLessThan(-0.8);
    expect(sgGunPivot?.rotation.y ?? 0).toBeLessThan(-0.3);
    expect(sgShell?.isEnabled()).toBe(true);
    expect(sgShell?.scaling.x).toBeCloseTo(1.45, 4);
    expect(sgShell?.scaling.y).toBeCloseTo(1.45, 4);
    expect(sgShell?.scaling.z).toBeCloseTo(1.45, 4);
    expect(handLeft?.position.y ?? 0).toBeLessThan(-0.05);

    // Phase "shell" (near seat): shell climbs higher toward loading port & HandLeft tracks upward
    sim.player.shotgunPhaseElapsedSec = 0.32;
    viewmodels.sync(sim, 1 / 60);
    expect(sgShell?.isEnabled()).toBe(true);
    expect(sgShell?.position.y ?? -99).toBeGreaterThan(earlyShellY + 0.04);

    // Phase "shell" (inter-shell gap > 0.88): shell briefly resets hidden before next shell stroke
    sim.player.shotgunPhaseElapsedSec = 0.39;
    viewmodels.sync(sim, 1 / 60);
    expect(sgShell?.isEnabled()).toBe(false);
    expect(sgShell?.scaling.x).toBeCloseTo(1, 4);

    // Phase "pump": shell hidden & scale 1.0, cant unwound, pump forend & HandLeft racked back -0.095m at peak
    sim.player.reloadingSec = 0.19;
    sim.player.shotgunReloadPhase = "pump";
    sim.player.shotgunPhaseElapsedSec = 0.19;
    sim.player.shotgunPhaseDurationSec = 0.38;
    viewmodels.sync(sim, 1 / 60);
    expect(sgShell?.isEnabled()).toBe(false);
    expect(sgShell?.scaling.x).toBeCloseTo(1, 4);
    expect(sgPump?.position.z ?? 0).toBeCloseTo(-0.095, 4);
    expect(handLeft?.position.z ?? 0).toBeCloseTo(-0.095, 4);

    // Fire-interrupt mid-shell: immediately hides shell, restores 1.0 scale, and clears reload pose
    sim.player.reloadingSec = 0.9;
    sim.player.shotgunReloadPhase = "shell";
    sim.player.shotgunPhaseElapsedSec = 0.2;
    sim.player.shotgunPhaseDurationSec = 0.42;
    viewmodels.sync(sim, 1 / 60);
    expect(sgShell?.isEnabled()).toBe(true);
    expect(sgShell?.scaling.x).toBeCloseTo(1.45, 4);

    sim.player.shotgunReloadPhase = "none";
    sim.player.reloadingSec = 0;
    sim.player.fireCooldownSec = 0.68;
    viewmodels.sync(sim, 1 / 60);
    expect(sgShell?.isEnabled()).toBe(false);
    expect(sgShell?.scaling.x).toBeCloseTo(1, 4);
    expect(sgPump?.position.z).toBeCloseTo(0, 5);
    expect(handLeft?.position.y).toBeCloseTo(0, 5);
    expect(handLeft?.position.z).toBeCloseTo(0, 5);

    // Fallback safety when a synthetic fixture sets reloadingSec > 0 with shotgunReloadPhase = "none"
    sim.player.fireCooldownSec = 0;
    sim.player.shotgunReloadPhase = "none";
    sim.player.reloadDurationSec = 2.0;
    sim.player.reloadingSec = 2.0 * (1 - 0.45);
    viewmodels.sync(sim, 1 / 60);
    expect(sgShell?.isEnabled()).toBe(true);
    expect(sgShell?.scaling.x).toBeCloseTo(1.45, 4);

    // Post-shot pump cycle directly after mid-shell interrupt also keeps reload shell hidden & unscaled
    sim.player.reloadingSec = 0;
    sim.player.fireCooldownSec = 0.36;
    viewmodels.sync(sim, 1 / 60);
    expect(sgShell?.isEnabled()).toBe(false);
    expect(sgShell?.scaling.x).toBeCloseTo(1, 4);
    expect(sgPump?.position.z ?? 0).toBeLessThan(-0.05);
    expect(handLeft?.position.z ?? 0).toBeLessThan(-0.05);

    sim.player.fireCooldownSec = 0;
    viewmodels.sync(sim, 1 / 60);
    expect(sgPump?.position.z).toBeCloseTo(0, 5);
    expect(sgShell?.isEnabled()).toBe(false);
    expect(sgShell?.scaling.x).toBeCloseTo(1, 4);
    expect(handLeft?.position.z).toBeCloseTo(0, 5);

    // 3. Flamethrower reload: twin canister drop/twist -> mid-swap hidden -> hoist/lock -> rest
    sim.setActiveWeapon("flamethrower");
    sim.player.reloadDurationSec = 2.6;

    // p = 0.38 (drop & twist twin canisters outward: FlamerFuelTankL is screen-RIGHT/+X -> negative local X/rotZ under glTF X-reflection)
    sim.player.reloadingSec = 2.6 * (1 - 0.38);
    viewmodels.sync(sim, 1 / 60);
    expect(flTankL?.isEnabled()).toBe(true);
    expect(flTankR?.isEnabled()).toBe(true);
    expect(flTankL?.position.y ?? 0).toBeLessThan(-0.1);
    expect(flTankR?.position.y ?? 0).toBeLessThan(-0.1);
    expect(flTankL?.position.x ?? 0).toBeLessThan(-0.01);
    expect(flTankR?.position.x ?? 0).toBeGreaterThan(0.01);
    expect(flTankL?.rotation.z ?? 0).toBeLessThan(-0.1);
    expect(flTankR?.rotation.z ?? 0).toBeGreaterThan(0.1);

    // p = 0.47 (mid-swap tanks hidden)
    sim.player.reloadingSec = 2.6 * (1 - 0.47);
    viewmodels.sync(sim, 1 / 60);
    expect(flTankL?.isEnabled()).toBe(false);
    expect(flTankR?.isEnabled()).toBe(false);

    // p = 0.65 (fresh tanks hoisting up into locks)
    sim.player.reloadingSec = 2.6 * (1 - 0.65);
    viewmodels.sync(sim, 1 / 60);
    expect(flTankL?.isEnabled()).toBe(true);
    expect(flTankR?.isEnabled()).toBe(true);

    // Clean reset when reload finishes
    sim.player.reloadingSec = 0;
    viewmodels.sync(sim, 1 / 60);
    expect(flTankL?.position.y).toBeCloseTo(0, 5);
    expect(flTankR?.position.y).toBeCloseTo(0, 5);
    expect(flTankL?.rotation.z).toBeCloseTo(0, 5);
    expect(flTankR?.rotation.z).toBeCloseTo(0, 5);
    expect(handLeft?.position.y).toBeCloseTo(0, 5);

    viewmodels.dispose();
    catalog.dispose();
    camera.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("loads models progressively in batches with callbacks and aborts cleanly on mid-load disposal", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();
    const mockLoader = createMockAssetLoader();

    const catalog = new ToxicModelCatalog(scene, {
      loader: mockLoader,
      autoLoad: false,
      onAllLoaded,
    });
    expect(catalog.areModelsReady()).toBe(false);
    expect(catalog.getLoadedModelCount()).toBe(0);
    expect(mockLoader).not.toHaveBeenCalled();

    const progressLog: Array<{ loaded: number; total: number; id: CatalogModelId }> = [];
    const yieldFrame = vi.fn(() => Promise.resolve());

    const completed = await catalog.loadProgressive({
      batchSize: 3,
      yieldFrame,
      onModelLoaded: (loaded, total, id) => {
        progressLog.push({ loaded, total, id });
      },
    });

    expect(completed).toBe(true);
    expect(catalog.areModelsReady()).toBe(true);
    expect(catalog.getLoadedModelCount()).toBe(23);
    expect(onAllLoaded).toHaveBeenCalledOnce();
    expect(HORDE_AND_PROP_IDS.has("frag-grenade")).toBe(false);
    expect(progressLog).toHaveLength(23);
    expect(progressLog[0]?.loaded).toBe(1);
    expect(progressLog[22]?.loaded).toBe(23);
    expect(progressLog.every((p) => p.total === 23)).toBe(true);
    // 23 models in batches of 3 -> 8 batches -> 7 inter-batch yields
    expect(yieldFrame).toHaveBeenCalledTimes(7);

    catalog.dispose();

    // Mid-load disposal aborts cleanly without firing onAllLoaded
    const onAllLoadedAborted = vi.fn();
    const catalogAborted = new ToxicModelCatalog(scene, {
      loader: createMockAssetLoader(),
      autoLoad: false,
      onAllLoaded: onAllLoadedAborted,
    });
    const abortingYield = vi.fn(() => {
      catalogAborted.dispose();
      return Promise.resolve();
    });

    const abortedResult = await catalogAborted.loadProgressive({
      batchSize: 3,
      yieldFrame: abortingYield,
    });
    expect(abortedResult).toBe(false);
    expect(catalogAborted.areModelsReady()).toBe(false);
    expect(onAllLoadedAborted).not.toHaveBeenCalled();
    expect(abortingYield).toHaveBeenCalledOnce();

    scene.dispose();
    engine.dispose();
  });

  it("supports deferred staggered entity building, settled corpse bone-skip, instanced decals/projectiles, and leak-free disposal", async () => {
    // 1. Dispose immediately when deferBuild: true (before initializeBaseRigs)
    const engineEarly = new NullEngine();
    const sceneEarly = new Scene(engineEarly);
    const catalogEarly = new ToxicModelCatalog(sceneEarly, { autoLoad: false });
    const simEarly = new SludgeSquadSimulation("operator");
    const deferredEarly = new ToxicEntitiesRenderer(sceneEarly, catalogEarly, { deferBuild: true });

    expect(sceneEarly.getTransformNodeByName("toxic-entities-root")).not.toBeNull();
    expect(sceneEarly.getTransformNodeByName("maverick-root")).toBeNull();
    expect(sceneEarly.getMeshByName("blood-decal-crimson-proto")).toBeNull();
    expect(sceneEarly.getMeshByName("proj-grenade-proto")).toBeNull();

    // All public methods are safe no-ops before initializeBaseRigs()
    deferredEarly.sync(simEarly, 1 / 60);
    deferredEarly.rebuildHeroModels();
    deferredEarly.buildZombieModelPoolForKind("roamer");
    deferredEarly.finalizeZombieModelPools();
    deferredEarly.rebuildFromModels();

    deferredEarly.dispose();
    deferredEarly.dispose();
    expect(sceneEarly.getTransformNodeByName("toxic-entities-root")).toBeNull();
    catalogEarly.dispose();
    sceneEarly.dispose();
    engineEarly.dispose();

    // 2. Full deferred progressive staging -> settled corpse bone-skip -> instanced VFX -> dispose
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const sim = new SludgeSquadSimulation("operator");
    const catalog = new ToxicModelCatalog(scene, {
      loader: createMockAssetLoader(),
      autoLoad: false,
    });
    const entities = new ToxicEntitiesRenderer(scene, catalog, { deferBuild: true });

    entities.initializeBaseRigs();
    // Idempotent second initializeBaseRigs() call
    entities.initializeBaseRigs();

    expect(scene.getTransformNodeByName("maverick-root")).not.toBeNull();
    expect(scene.getMeshByName("blood-decal-crimson-proto")).not.toBeNull();
    expect(scene.getMeshByName("blood-decal-crimson-0")?.getClassName()).toBe("InstancedMesh");
    expect(scene.getMeshByName("blood-decal-toxic-0")?.getClassName()).toBe("InstancedMesh");
    expect(scene.getMeshByName("blood-decal-molten-0")?.getClassName()).toBe("InstancedMesh");
    expect(scene.getMeshByName("proj-grenade-proto")).not.toBeNull();
    expect(scene.getMeshByName("proj-grenade-0")?.getClassName()).toBe("InstancedMesh");
    expect(scene.getMeshByName("proj-fireball-0")?.getClassName()).toBe("InstancedMesh");
    expect(scene.getMeshByName("proj-acid-spit-0")?.getClassName()).toBe("InstancedMesh");

    await catalog.loadProgressive({ batchSize: 6 });

    // Staggered hero + frag grenade + per-kind zombie pool staging
    entities.rebuildHeroModels();
    expect(scene.getTransformNodeByName("glb-maverick_root")).not.toBeNull();
    expect(scene.getTransformNodeByName("glb-slob-boss_root")).not.toBeNull();
    expect(scene.getTransformNodeByName("glb-operator-drone_root")).not.toBeNull();
    expect(scene.getTransformNodeByName("glb-frag-grenade-0_root")).not.toBeNull();
    expect(scene.getMeshByName("proj-grenade-proto")).toBeNull();

    entities.buildZombieModelPoolForKind("roamer");
    entities.buildZombieModelPoolForKind("sprinter");
    // Finalizing early before all 4 kinds are built keeps fallback zombies intact
    entities.finalizeZombieModelPools();
    expect(scene.getTransformNodeByName("zombie-slot-0")).not.toBeNull();

    entities.buildZombieModelPoolForKind("nuker");
    entities.buildZombieModelPoolForKind("spitter");
    entities.finalizeZombieModelPools();

    // Verify right-sized zombie pool capacities (22 + 16 + 10 + 12 = 60) and fallback disposal
    expect(scene.getTransformNodeByName("zombie-slot-0")).toBeNull();
    expect(scene.getTransformNodeByName("glb-zombie-roamer-21_root")).not.toBeNull();
    expect(scene.getTransformNodeByName("glb-zombie-roamer-22_root")).toBeNull();
    expect(scene.getTransformNodeByName("glb-zombie-sprinter-15_root")).not.toBeNull();
    expect(scene.getTransformNodeByName("glb-zombie-sprinter-16_root")).toBeNull();
    expect(scene.getTransformNodeByName("glb-zombie-nuker-9_root")).not.toBeNull();
    expect(scene.getTransformNodeByName("glb-zombie-nuker-10_root")).toBeNull();
    expect(scene.getTransformNodeByName("glb-zombie-spitter-11_root")).not.toBeNull();
    expect(scene.getTransformNodeByName("glb-zombie-spitter-12_root")).toBeNull();

    // Settled corpse bone-skip optimization: motionless settled corpse skips redundant transform writes
    sim.startMission("operator");
    sim.enemies = [];
    sim.spawnHordeAround(0, -50, 1, false);
    const corpse = sim.enemies[0];
    expect(corpse).toBeDefined();
    if (corpse) {
      corpse.alive = false;
      corpse.deathElapsedSec = 1.2;
      corpse.deathDurationSec = 0.52;
      corpse.deathStyle = "collapse";
      corpse.deathFallDir = -1;
      corpse.ragdollSec = 18;
      corpse.burnSec = 0;
    }

    entities.sync(sim, 1 / 60);
    const corpseKind = corpse?.kind ?? "roamer";
    const corpseRoot = scene.getTransformNodeByName(`glb-zombie-${corpseKind}-0_root`);
    const corpseBody = scene.getTransformNodeByName(`glb-zombie-${corpseKind}-0_BodyPivot`);
    const corpseArmL = scene.getTransformNodeByName(`glb-zombie-${corpseKind}-0_ArmL`);
    expect(corpseRoot).not.toBeNull();
    expect(corpseBody).not.toBeNull();
    expect(corpseArmL).not.toBeNull();

    if (corpseRoot && corpseBody && corpseArmL) {
      const rootPosSpy = vi.spyOn(corpseRoot.position, "set");
      const rootRotSpy = vi.spyOn(corpseRoot.rotation, "set");
      const bodyRotSpy = vi.spyOn(corpseBody.rotation, "set");
      const armRotSpy = vi.spyOn(corpseArmL.rotation, "set");

      // Subsequent frames while motionless & settled must skip all transform writes!
      entities.sync(sim, 1 / 60);
      entities.sync(sim, 1 / 60);
      expect(rootPosSpy).not.toHaveBeenCalled();
      expect(rootRotSpy).not.toHaveBeenCalled();
      expect(bodyRotSpy).not.toHaveBeenCalled();
      expect(armRotSpy).not.toHaveBeenCalled();

      // Once sinking starts (ragdollSec < 1.8s), corpse resumes transform updates smoothly
      const corpseGroundY = corpse?.y ?? 0;
      if (corpse) {
        corpse.ragdollSec = 0.6;
      }
      entities.sync(sim, 1 / 60);
      expect(rootPosSpy).toHaveBeenCalledOnce();
      expect(corpseRoot.position.y).toBeLessThan(corpseGroundY + 0.1);

      rootPosSpy.mockRestore();
      rootRotSpy.mockRestore();
      bodyRotSpy.mockRestore();
      armRotSpy.mockRestore();
    }

    // Instanced blood decals (splash-in, steady, fade-out) & instanced projectiles across all 3 kinds
    sim.bloodDecals.push(
      {
        id: 101,
        kind: "crimson",
        x: 1,
        z: -48,
        radius: 1.2,
        yaw: 0.4,
        ageSec: 0.06,
        maxAgeSec: 20,
      },
      { id: 102, kind: "toxic", x: -2, z: -47, radius: 1.0, yaw: 1.1, ageSec: 3.0, maxAgeSec: 20 },
      { id: 103, kind: "molten", x: 3, z: -46, radius: 1.4, yaw: 2.2, ageSec: 19.0, maxAgeSec: 20 },
    );
    sim.projectiles.push(
      {
        id: 201,
        kind: "grenade",
        x: 0,
        y: 1.5,
        z: -45,
        vx: 0,
        vy: 0,
        vz: 10,
        ttlSec: 1.5,
        fromPlayer: true,
      },
      {
        id: 202,
        kind: "fireball",
        x: 2,
        y: 2.0,
        z: -44,
        vx: 0,
        vy: 0,
        vz: -8,
        ttlSec: 2.0,
        fromPlayer: false,
      },
      {
        id: 203,
        kind: "acid-spit",
        x: -2,
        y: 1.8,
        z: -43,
        vx: 0,
        vy: 0,
        vz: -12,
        ttlSec: 1.8,
        fromPlayer: false,
      },
    );

    entities.sync(sim, 1 / 60);

    const crimsonDecal = scene.getMeshByName("blood-decal-crimson-0");
    const toxicDecal = scene.getMeshByName("blood-decal-toxic-0");
    const moltenDecal = scene.getMeshByName("blood-decal-molten-0");
    expect(crimsonDecal?.isEnabled()).toBe(true);
    expect(crimsonDecal?.position.x).toBeCloseTo(1, 3);
    expect(crimsonDecal?.position.y).toBeCloseTo(0.056, 4);
    expect(toxicDecal?.isEnabled()).toBe(true);
    expect(toxicDecal?.scaling.x).toBeCloseTo(2.0, 2);
    expect(moltenDecal?.isEnabled()).toBe(true);
    expect(moltenDecal?.scaling.x ?? 99).toBeLessThan(2.8);

    const grenadeSlot = scene.getTransformNodeByName("proj-grenade-slot-0");
    const grenadeSpin = scene.getTransformNodeByName("proj-grenade-spin-0");
    const grenadeGroundRing = scene.getMeshByName("proj-grenade-ground-ring-0");
    const fireballSlot = scene.getTransformNodeByName("proj-fireball-slot-0");
    const acidSlot = scene.getTransformNodeByName("proj-acid-spit-slot-0");
    expect(grenadeSlot?.isEnabled()).toBe(true);
    expect(grenadeSlot?.position.z).toBeCloseTo(-45, 3);
    expect(grenadeSpin?.scaling.x).toBeCloseTo(2.05, 2);
    expect(scene.getTransformNodeByName("glb-frag-grenade-0_root")).not.toBeNull();
    expect(grenadeGroundRing?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("proj-grenade-trail-0-0")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("proj-grenade-trail-0-11")).not.toBeNull();
    expect(fireballSlot?.isEnabled()).toBe(true);
    expect(fireballSlot?.position.x).toBeCloseTo(2, 3);
    expect(scene.getMeshByName("proj-fireball-shell-in-0")).not.toBeNull();
    expect(scene.getMeshByName("proj-fireball-ring-0")).not.toBeNull();
    expect(acidSlot?.isEnabled()).toBe(true);
    expect(acidSlot?.position.x).toBeCloseTo(-2, 3);
    expect(scene.getMeshByName("proj-acid-sat-0-0")).not.toBeNull();
    expect(scene.getMeshByName("proj-acid-halo-0")).not.toBeNull();
    expect(scene.getMeshByName("proj-acid-fleck-0-0")?.isEnabled()).toBe(true);

    // Multi-stage explosion VFX (core flash, 6 fire plumes, 5 smoke plumes, 12 spark streaks, shockwave ring, persistent ground scorch)
    sim.explosions.push({
      id: 301,
      x: 4,
      y: 1.0,
      z: -42,
      radius: 8.5,
      colorHex: "#FF7A14",
      ttlSec: 1.25,
      maxTtlSec: 1.55,
    });
    entities.sync(sim, 1 / 60);
    expect(scene.getTransformNodeByName("explosion-slot-0")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("explosion-fire-0-5")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("explosion-smoke-0-4")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("explosion-spark-0-11")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("blast-scorch-0")?.isEnabled()).toBe(true);

    // World revision reset parks all instanced decals, scorch marks & projectiles cleanly
    sim.worldRevision += 1;
    sim.bloodDecals.length = 0;
    sim.projectiles.length = 0;
    sim.explosions.length = 0;
    entities.sync(sim, 1 / 60);
    expect(crimsonDecal?.isEnabled()).toBe(false);
    expect(toxicDecal?.isEnabled()).toBe(false);
    expect(moltenDecal?.isEnabled()).toBe(false);
    expect(grenadeSlot?.isEnabled()).toBe(false);
    expect(grenadeGroundRing?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("glb-frag-grenade-0_root")).not.toBeNull();
    expect(fireballSlot?.isEnabled()).toBe(false);
    expect(acidSlot?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("blast-scorch-0")?.isEnabled()).toBe(false);

    // Leak-free dispose
    entities.dispose();
    entities.dispose();
    expect(scene.getMeshByName("blood-decal-crimson-proto")).toBeNull();
    expect(scene.getMeshByName("blood-decal-crimson-0")).toBeNull();
    expect(scene.getMeshByName("proj-grenade-proto")).toBeNull();
    expect(scene.getTransformNodeByName("proj-grenade-slot-0")).toBeNull();
    expect(scene.getMeshByName("proj-grenade-ground-ring-0")).toBeNull();
    expect(scene.getMaterialByName("proj-grenade-ground-ring-mat-0")).toBeNull();
    expect(scene.getTransformNodeByName("glb-frag-grenade-0_root")).toBeNull();
    expect(scene.getMeshByName("blast-scorch-0")).toBeNull();
    expect(scene.getTransformNodeByName("glb-maverick_root")).toBeNull();
    expect(scene.getTransformNodeByName("glb-zombie-roamer-0_root")).toBeNull();
    expect(scene.getTransformNodeByName("toxic-entities-root")).toBeNull();

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("stages representative combat entities during setShaderWarmupActive(true), preserves them across sync, and restores clean state on false", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("warmup-cam", new Vector3(0, 2, -60), scene);
    scene.activeCamera = camera;
    const sim = new SludgeSquadSimulation("operator");
    const catalog = new ToxicModelCatalog(scene, {
      loader: createMockAssetLoader(),
      autoLoad: false,
    });
    const entities = new ToxicEntitiesRenderer(scene, catalog);

    await catalog.loadProgressive({ batchSize: 23 });
    entities.rebuildFromModels();

    // Activate shader warmup: 1 representative slot of each zombie archetype, boss, drone, tracer, explosion, mist, puddle
    entities.setShaderWarmupActive(true);
    expect(scene.getTransformNodeByName("glb-zombie-roamer-0_root")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("glb-zombie-sprinter-0_root")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("glb-zombie-nuker-0_root")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("glb-zombie-spitter-0_root")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("slob-boss-root")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("operator-drone-root")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("tracer-slot-0")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("explosion-slot-0")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("blast-scorch-0")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("proj-grenade-slot-0")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("proj-grenade-ground-ring-0")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("maverick-turret-flash")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("proj-acid-spit-slot-0")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("proj-fireball-slot-0")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("blood-mist-crimson-0")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("acid-puddle-slot-0")?.isEnabled()).toBe(true);

    // Calling sync() while warmup is active must keep warmup slots staged & visible
    sim.enemies = [];
    entities.sync(sim, 1 / 60);
    expect(scene.getTransformNodeByName("glb-zombie-roamer-0_root")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("slob-boss-root")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("acid-puddle-slot-0")?.isEnabled()).toBe(true);

    // Deactivate shader warmup: cleanly disables all staged slots and restores clean Hub state on next sync
    entities.setShaderWarmupActive(false);
    expect(scene.getTransformNodeByName("glb-zombie-roamer-0_root")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("glb-zombie-sprinter-0_root")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("slob-boss-root")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("operator-drone-root")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("tracer-slot-0")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("explosion-slot-0")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("blast-scorch-0")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("proj-grenade-slot-0")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("proj-grenade-ground-ring-0")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("glb-frag-grenade-0_root")).not.toBeNull();
    expect(scene.getTransformNodeByName("maverick-turret-flash")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("proj-acid-spit-slot-0")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("proj-fireball-slot-0")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("blood-mist-crimson-0")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("acid-puddle-slot-0")?.isEnabled()).toBe(false);

    entities.sync(sim, 1 / 60);
    expect(scene.getTransformNodeByName("glb-zombie-roamer-0_root")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("slob-boss-root")?.isEnabled()).toBe(false);

    entities.dispose();
    catalog.dispose();
    camera.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("pins zombie model slots stably by enemy.id across death/removal and never registers zombie or drone shadow casters", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const sim = new SludgeSquadSimulation("operator");
    const registeredNames: string[] = [];
    const mockRegistrar = {
      registerShadowCaster: (node: { name: string }) => {
        registeredNames.push(node.name);
      },
      unregisterShadowCaster: vi.fn(),
    };
    const catalog = new ToxicModelCatalog(scene, {
      loader: createMockAssetLoader(),
      autoLoad: false,
    });
    const entities = new ToxicEntitiesRenderer(scene, catalog, {
      shadowCasterRegistrar: mockRegistrar,
    });

    await catalog.loadProgressive({ batchSize: 23 });
    entities.rebuildFromModels();

    // Zero zombies, drone, or range targets registered as shadow casters (only Maverick, Boss, Fortifications)
    expect(registeredNames.some((n) => n.includes("zombie"))).toBe(false);
    expect(registeredNames.some((n) => n.includes("drone"))).toBe(false);
    expect(registeredNames.some((n) => n.includes("range-target"))).toBe(false);
    expect(registeredNames.some((n) => n.includes("maverick"))).toBe(true);
    expect(registeredNames.some((n) => n.includes("slob-boss"))).toBe(true);

    // Spawn 2 roamers -> roamer A gets slot 0, roamer B gets slot 1; when roamer A despawns, roamer B stays pinned to slot 1!
    sim.startMission("operator");
    sim.enemies = [];
    sim.spawnHordeAround(0, -50, 1, false);
    const template = sim.enemies[0];
    expect(template).toBeDefined();
    if (template) {
      const e0 = { ...template, id: 9001, kind: "roamer" as const, x: 1 };
      const e1 = { ...template, id: 9002, kind: "roamer" as const, x: 9 };
      sim.enemies = [e0, e1];
      entities.sync(sim, 1 / 60);

      const slot0 = scene.getTransformNodeByName("glb-zombie-roamer-0_root");
      const slot1 = scene.getTransformNodeByName("glb-zombie-roamer-1_root");
      expect(slot0?.isEnabled()).toBe(true);
      expect(slot0?.position.x).toBeCloseTo(1, 3);
      expect(slot1?.isEnabled()).toBe(true);
      expect(slot1?.position.x).toBeCloseTo(9, 3);

      // Remove e0: slot 0 disables while e1 stays stably pinned to slot 1 (no slot reshuffle!)
      sim.enemies = [e1];
      entities.sync(sim, 1 / 60);
      expect(slot0?.isEnabled()).toBe(false);
      expect(slot1?.isEnabled()).toBe(true);
      expect(slot1?.position.x).toBeCloseTo(9, 3);
    }

    entities.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("renders multi-plane Maverick HMG & auto-turret muzzle flash rigs (zero yellow balls) and high-visibility 3D grenades with ground danger rings", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const sim = new SludgeSquadSimulation("operator");
    const registeredShadowNames: string[] = [];
    const catalog = new ToxicModelCatalog(scene, {
      loader: createMockAssetLoader(),
      autoLoad: false,
    });
    const entities = new ToxicEntitiesRenderer(scene, catalog, {
      shadowCasterRegistrar: {
        registerShadowCaster: (node) => {
          registeredShadowNames.push(node.name);
        },
        unregisterShadowCaster: vi.fn(),
      },
    });

    await catalog.loadProgressive({ batchSize: 23 });
    entities.rebuildFromModels();

    // 1. Maverick roof HMG flash is a multi-plane TransformNode rig (ZERO CreateSphere yellow balls, excluded from shadow casters)
    expect(scene.getMeshByName("maverick-turret-flash")).toBeNull();
    expect(scene.getMaterialByName("maverick-turret-muzzle-mat")).toBeNull();
    const mavFlashRoot = scene.getTransformNodeByName("maverick-turret-flash");
    expect(mavFlashRoot).not.toBeNull();
    expect(mavFlashRoot?.isEnabled()).toBe(false);
    for (const suffix of ["star", "plume-h", "plume-v", "vent", "core-glow", "spark"]) {
      const m = scene.getMeshByName(`maverick-turret-flash-${suffix}`);
      expect(m).not.toBeNull();
      expect(m?.isPickable).toBe(false);
      expect(registeredShadowNames).not.toContain(`maverick-turret-flash-${suffix}`);
    }

    // Consecutive Maverick roof HMG shots alternate between left/right twin barrels (±0.08) and randomize roll
    sim.startMission("operator");
    sim.vehicle.turretCooldownSec = 0.095;
    entities.sync(sim, 1 / 60);
    expect(mavFlashRoot?.isEnabled()).toBe(true);
    const firstBarrelX = mavFlashRoot?.position.x ?? 0;
    const firstRoll = scene.getMeshByName("maverick-turret-flash-star")?.rotation.z ?? 0;
    expect(Math.abs(firstBarrelX)).toBeCloseTo(0.08, 4);

    // Cool down slightly then fire a second shot -> barrel X flips sign & roll advances
    sim.vehicle.turretCooldownSec = 0.02;
    entities.sync(sim, 1 / 60);
    expect(mavFlashRoot?.isEnabled()).toBe(false);

    sim.vehicle.turretCooldownSec = 0.095;
    entities.sync(sim, 1 / 60);
    expect(mavFlashRoot?.isEnabled()).toBe(true);
    const secondBarrelX = mavFlashRoot?.position.x ?? 0;
    const secondRoll = scene.getMeshByName("maverick-turret-flash-star")?.rotation.z ?? 0;
    expect(secondBarrelX).toBeCloseTo(-firstBarrelX, 4);
    expect(secondRoll).not.toBeCloseTo(firstRoll, 3);

    // 2. Fortification auto-turret flash is also a multi-plane TransformNode rig (ZERO CreateSphere yellow balls)
    expect(scene.getMaterialByName("fort-turret-flash-mat")).toBeNull();
    const autoTurretSlot = sim.fortifications.find((f) => f.kind === "auto-turret");
    expect(autoTurretSlot).toBeDefined();
    if (autoTurretSlot) {
      expect(scene.getMeshByName(`fort-turret-flash-${autoTurretSlot.id}`)).toBeNull();
      const fortFlashRoot = scene.getTransformNodeByName(`fort-turret-flash-${autoTurretSlot.id}`);
      expect(fortFlashRoot).not.toBeNull();
      expect(scene.getMeshByName(`fort-turret-flash-${autoTurretSlot.id}-star`)).not.toBeNull();
      expect(scene.getMeshByName(`fort-turret-flash-${autoTurretSlot.id}-plume-h`)).not.toBeNull();

      autoTurretSlot.built = true;
      autoTurretSlot.flashSec = 0.12;
      sim.triggerExtractionPhase();
      entities.sync(sim, 1 / 60);
      expect(fortFlashRoot?.isEnabled()).toBe(true);
      const fortFirstX = fortFlashRoot?.position.x ?? 0;
      expect(Math.abs(fortFirstX)).toBeCloseTo(0.1, 4);

      autoTurretSlot.flashSec = 0;
      entities.sync(sim, 1 / 60);
      expect(fortFlashRoot?.isEnabled()).toBe(false);

      autoTurretSlot.flashSec = 0.12;
      entities.sync(sim, 1 / 60);
      expect(fortFlashRoot?.isEnabled()).toBe(true);
      expect(fortFlashRoot?.position.x ?? 0).toBeCloseTo(-fortFirstX, 4);
    }

    // 3. Thrown grenade: 2.05x 3D model survives warmup & sync, glowing beacon + 12 trail pips + terrain-aligned danger ring
    entities.setShaderWarmupActive(true);
    entities.setShaderWarmupActive(false);
    expect(scene.getTransformNodeByName("glb-frag-grenade-0_root")).not.toBeNull();

    sim.projectiles.push({
      id: 777,
      kind: "grenade",
      x: 1,
      y: 0.4,
      z: -40,
      vx: 0,
      vy: 0,
      vz: 12,
      ttlSec: 0.5,
      fromPlayer: true,
    });
    for (let step = 0; step < 14; step += 1) {
      sim.visualTimeSec += 0.025;
      entities.sync(sim, 0.025);
    }

    const gSlot = scene.getTransformNodeByName("proj-grenade-slot-0");
    const gSpin = scene.getTransformNodeByName("proj-grenade-spin-0");
    const gBeacon = scene.getMeshByName("proj-grenade-beacon-0");
    const gRing = scene.getMeshByName("proj-grenade-ground-ring-0");
    const gRingMat = scene.getMaterialByName(
      "proj-grenade-ground-ring-mat-0",
    ) as StandardMaterial | null;
    expect(gSlot?.isEnabled()).toBe(true);
    expect(gSpin?.scaling.x).toBeCloseTo(2.05, 2);
    expect(gBeacon?.parent?.name).toBe("proj-grenade-slot-0");
    expect(gRing?.isEnabled()).toBe(true);
    expect(gRing?.scaling.x ?? 0).toBeGreaterThanOrEqual(1.2);
    expect(gRing?.scaling.x ?? 99).toBeLessThanOrEqual(2.31);
    expect(gRingMat?.alpha ?? 0).toBeGreaterThanOrEqual(0.24);
    expect(gRingMat?.alpha ?? 99).toBeLessThanOrEqual(0.75);
    expect(scene.getMeshByName("proj-grenade-trail-0-11")?.isEnabled()).toBe(true);

    // 4. Clean leak-free disposal of turret flash rigs, grenade danger rings, and models
    entities.dispose();
    expect(scene.getTransformNodeByName("maverick-turret-flash")).toBeNull();
    expect(scene.getMeshByName("maverick-turret-flash-star")).toBeNull();
    expect(scene.getMaterialByName("maverick-turret-flash-mat")).toBeNull();
    if (autoTurretSlot) {
      expect(scene.getTransformNodeByName(`fort-turret-flash-${autoTurretSlot.id}`)).toBeNull();
      expect(scene.getMeshByName(`fort-turret-flash-${autoTurretSlot.id}-star`)).toBeNull();
    }
    expect(scene.getMeshByName("proj-grenade-ground-ring-0")).toBeNull();
    expect(scene.getMaterialByName("proj-grenade-ground-ring-mat-0")).toBeNull();

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });
});
