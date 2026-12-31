import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { Skeleton } from "@babylonjs/core/Bones/skeleton";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Constants } from "@babylonjs/core/Engines/constants";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { MeshoptDecoder } from "meshoptimizer/decoder";
import { describe, expect, it, vi, type MockInstance } from "vitest";
import { ToxicEntitiesRenderer } from "./entities3d.ts";
import {
  HORDE_AND_PROP_IDS,
  MODEL_WALK_STRIDE_MPS,
  NATIVE_PBR_ORGANIC_IDS,
  TIER1_HUB_MODEL_IDS,
  TOXIC_MODEL_IDS,
  ToxicModelCatalog,
  type CatalogModelId,
} from "./modelCatalog.ts";
import { SludgeSquadSimulation } from "./simulation.ts";
import type { SimInputFrame } from "./types.ts";
import { ToxicViewmodelRenderer } from "./viewmodels.ts";
import { ToxicWorldRenderer } from "./worldBuilder.ts";
import {
  createToxicWorldLayout,
  createWorldLayoutForOperation,
  MARSH_WATER_LEVEL_Y,
  sampleTerrainHeight,
  sampleTerrainNormal,
} from "./worldData.ts";
import { createToxicWorldTextures } from "./worldTextures.ts";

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
    const isCharacterModel = srcStr.includes("commando-") || srcStr.includes("npc-leon");
    const isMaverickModel = srcStr.includes("maverick-truck");
    const isThunderModel = srcStr.includes("vehicle-thunder");
    const isAmbulanceModel = srcStr.includes("vehicle-ambulance");
    const isMaverickHmgModel = srcStr.includes("maverick-hmg-turret");
    const isFortAutoTurretModel = srcStr.includes("fort-auto-turret");
    const isChopperModel = srcStr.includes("extraction-chopper");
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
          let headNode: TransformNode = rootNode;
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
            const created = addNode(part);
            if (part === "Head") {
              headNode = created;
            }
          }
          if (srcStr.includes("zombie-goon")) {
            addNode("CrystalCrown", headNode);
          }
          if (srcStr.includes("zombie-skunk")) {
            addNode("SkunkTank");
          }
          if (srcStr.includes("zombie-snare")) {
            addNode("SnareVines");
          }
          if (srcStr.includes("zombie-stalker")) {
            addNode("StalkerEye", headNode);
          }
        }
        if (isCharacterModel) {
          const bodyPivot = addNode("BodyPivot");
          bodyPivot.position.set(0, 0.88, 0);
          addNode("Torso", bodyPivot);
          addNode("Head", bodyPivot);
          addNode("ArmL", bodyPivot);
          addNode("ArmR", bodyPivot);
          addNode("LegL");
          addNode("LegR");
        }
        if (isMaverickModel || isThunderModel || isAmbulanceModel) {
          const flPivot = addNode("WheelFLPivot");
          addNode("WheelFL", flPivot);
          const frPivot = addNode("WheelFRPivot");
          addNode("WheelFR", frPivot);
          addNode("WheelRL");
          addNode("WheelRR");
        }
        if (isThunderModel) {
          const yawNode = addNode("TurretYaw");
          const pitchNode = addNode("TurretPitch", yawNode);
          const nozzle = addNode("FlamerNozzle", pitchNode);
          nozzle.position.set(0, 0, 1.25);
        }
        if (isAmbulanceModel) {
          addNode("StrobeBar");
        }
        if (isMaverickHmgModel) {
          const yawNode = addNode("TurretYaw");
          const pitchNode = addNode("TurretPitch", yawNode);
          pitchNode.position.set(0, 0.18, 0);
          const barrelL = addNode("BarrelL", pitchNode);
          barrelL.position.set(0.085, 0.04, 0.78);
          const barrelR = addNode("BarrelR", pitchNode);
          barrelR.position.set(-0.085, 0.04, 0.78);
        }
        if (isFortAutoTurretModel) {
          const headNode = addNode("TurretHead");
          headNode.position.set(0, 1.38, 0);
        }
        if (isChopperModel) {
          addNode("MainRotor");
          addNode("TailRotor");
        }
        if (isAssaultRifleModel) {
          addNode("ARMagazine");
          addNode("ARChargingHandle");
          addNode("ARBoltCarrier");
          addNode("AROpticHood");
        }
        if (isShotgunModel) {
          addNode("ShotgunPumpForend");
          addNode("ShotgunReloadShell");
          addNode("ShotgunOpticHood");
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
  "zombie-roamer": 3,
  "zombie-sprinter": 3,
  "zombie-nuker": 4,
  "zombie-spitter": 3,
  "zombie-goon": 4,
  "commando-walter": 4,
  "commando-ruby": 4,
  "commando-cato": 4,
  "commando-astrid": 4,
  "npc-leon": 4,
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
  "maverick-hmg-turret": 4,
  "extraction-chopper": 4,
  "class-locker": 4,
  "helipad-flare": 2,
  "fort-shock-coil": 2,
  "fort-auto-turret": 2,
  "fort-barbed-wire": 2,
  "fort-floodlight": 2,
  "jersey-barrier": 2,
  "sludge-nest-crater": 2,
  "mossy-boulder": 2,
  "fallen-log": 2,
  "vehicle-thunder": 4,
  "vehicle-ambulance": 4,
  "vm-smg": 4,
  "vm-sniper": 4,
  "vm-sidearm": 4,
  "vm-katana": 4,
  "vm-fire-axe": 4,
  "zombie-skunk": 4,
  "zombie-snare": 3,
  "zombie-stalker": 3,
  "landmark-church": 4,
  "motel-wing": 4,
  "cliff-boulder": 4,
  "sludge-tendril-arch": 4,
  "hub-barracks": 4,
  "mil-crate-cluster": 4,
  // hardware
  "vm-thumper": 4,
  "squad-rifle": 3,
  "squad-shotgun": 3,
  "squad-smg": 3,
  "vehicle-cab-interior": 4,
  "throwable-molotov": 4,
  "throwable-bait": 4,
  "jerry-can": 2,
};

/** The matrices drawn this frame (Babylon keeps the list from its first read, so drop that). */
function liveMatrices(mesh: Mesh | null): Matrix[] {
  if (!mesh) {
    return [];
  }
  mesh._thinInstanceDataStorage.worldMatrices = null;
  return mesh.thinInstanceGetWorldMatrices().slice(0, mesh.thinInstanceCount);
}

/** Sprites of a shared `SpriteBatch` near a point; it keeps each centre in the first column. */
function spritesNear(scene: Scene, batch: string, at: Vector3, within: number): number {
  return liveMatrices(scene.getMeshByName(batch) as Mesh | null).filter(
    ({ m }) => Vector3.Distance(new Vector3(m[0], m[1], m[2]), at) < within,
  ).length;
}

describe("ToxicModelCatalog", () => {
  it("stays ready synchronously on NullEngine without a loader", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new ToxicModelCatalog(scene);

    expect(TOXIC_MODEL_IDS).toHaveLength(65);
    expect(catalog.getTotalCount()).toBe(65);
    expect(catalog.isReady()).toBe(true);
    expect(catalog.getLoadedCount()).toBe(0);

    for (const id of [
      "tactical-hands",
      "zombie-roamer",
      "zombie-sprinter",
      "zombie-nuker",
      "zombie-spitter",
      "zombie-goon",
      "commando-walter",
      "commando-ruby",
      "commando-cato",
      "commando-astrid",
      "npc-leon",
      "explosive-barrel",
      "supply-crate",
      "tendril-arch",
      "wrecked-car",
      "sandbag-bunker",
      "barracks-terminal",
      "range-target",
      "frag-grenade",
      "helipad-flare",
      "fort-shock-coil",
      "fort-auto-turret",
      "fort-barbed-wire",
      "fort-floodlight",
      "maverick-hmg-turret",
      "class-locker",
      "jersey-barrier",
      "extraction-chopper",
      "sludge-nest-crater",
      "mossy-boulder",
      "fallen-log",
    ] as const) {
      expect(TOXIC_MODEL_IDS).toContain(id);
    }

    for (const id of TOXIC_MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(false);
      expect(catalog.instantiate(id)).toBeNull();
      const spec = catalog.getSpec(id)?.asset;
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

  it("loads all 65 models with a mock loader, converts horde/prop PBR to frozen 2-light StandardMaterial, keeps hero PBR at 4 lights, and instantiates cleanly", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();
    const materialBySource = new Map<string, PBRMaterial>();
    const containerBySource = new Map<string, AssetContainer>();
    const mockLoader = createMockAssetLoader(materialBySource, containerBySource);

    const catalog = new ToxicModelCatalog(scene, { loader: mockLoader, onAllLoaded });
    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });

    expect(catalog.getLoadedCount()).toBe(65);
    expect(mockLoader).toHaveBeenCalledTimes(65);
    expect(onAllLoaded).toHaveBeenCalledOnce();
    expect(NATIVE_PBR_ORGANIC_IDS.size).toBe(28);
    expect(NATIVE_PBR_ORGANIC_IDS.has("motel-wing")).toBe(true);
    expect(NATIVE_PBR_ORGANIC_IDS.has("cliff-boulder")).toBe(true);
    expect(NATIVE_PBR_ORGANIC_IDS.has("sludge-tendril-arch")).toBe(true);
    expect(NATIVE_PBR_ORGANIC_IDS.has("hub-barracks")).toBe(true);
    expect(NATIVE_PBR_ORGANIC_IDS.has("mil-crate-cluster")).toBe(true);
    expect(NATIVE_PBR_ORGANIC_IDS.has("holo-shotgun")).toBe(true);
    expect(NATIVE_PBR_ORGANIC_IDS.has("tactical-hands")).toBe(true);
    expect(NATIVE_PBR_ORGANIC_IDS.has("sandbag-bunker")).toBe(true);
    for (const id of NATIVE_PBR_ORGANIC_IDS) {
      expect(HORDE_AND_PROP_IDS.has(id)).toBe(false);
    }
    expect(HORDE_AND_PROP_IDS.has("frag-grenade")).toBe(false);
    expect(HORDE_AND_PROP_IDS.has("maverick-hmg-turret")).toBe(false);
    expect(HORDE_AND_PROP_IDS.has("extraction-chopper")).toBe(false);
    expect(HORDE_AND_PROP_IDS.has("class-locker")).toBe(false);
    expect(HORDE_AND_PROP_IDS.has("landmark-church")).toBe(false);
    for (const id of [
      "helipad-flare",
      "fort-shock-coil",
      "fort-auto-turret",
      "fort-barbed-wire",
      "fort-floodlight",
      "jersey-barrier",
      "sludge-nest-crater",
      "mossy-boulder",
      "fallen-log",
    ] as const) {
      expect(HORDE_AND_PROP_IDS.has(id)).toBe(true);
    }

    for (const id of TOXIC_MODEL_IDS) {
      expect(catalog.isLoaded(id)).toBe(true);
      const spec = catalog.getSpec(id)?.asset;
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
    expect(catalog.isReady()).toBe(false);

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
    expect(catalog.isReady()).toBe(false);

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
    expect(catalog.isReady()).toBe(false);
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
      expect(catalog.isReady()).toBe(true);
    });
    world.rebuildFromModels();
    entities.rebuildFromModels();
    viewmodels.rebuildFromModels();

    // Verify M5 static material freezing (viewmodels) & additive flash/flame material settings
    expect(scene.getMaterialByName("vm-fb-glove")).toBeNull();
    expect(scene.getMeshByName("vm-bat-glove")).toBeNull();
    const batHandsRoot = scene.getTransformNodeByName("vm-bat-hands_root");
    expect(batHandsRoot).not.toBeNull();
    for (const mesh of batHandsRoot?.getChildMeshes(false) ?? []) {
      expect(mesh.renderingGroupId).toBe(1);
      expect(mesh.isPickable).toBe(false);
    }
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
      const nestCraterRoot = scene.getTransformNodeByName(`nest-crater-root-${firstNest.id}`);
      expect(nestCraterRoot?.isWorldMatrixFrozen).toBe(true);
      expect(
        scene.getTransformNodeByName(`glb-nest-crater-${firstNest.id}_root`)?.isWorldMatrixFrozen,
      ).toBe(true);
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
    sim.player.skillCastTimerSec = 0;
    sim.setActiveWeapon("assault-rifle");
    sim.player.adsBlend = 1;
    for (let settle = 0; settle < 6; settle += 1) {
      viewmodels.sync(sim, 0.1);
    }
    const gunPivot = scene.getTransformNodeByName("toxic-vm-gun-pivot");
    expect(gunPivot?.position.x).toBeCloseTo(0, 2);
    expect(gunPivot?.position.y).toBeCloseTo(-0.12, 1);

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
      expect(catalogB.isReady()).toBe(true);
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
    await catalog.load().promise;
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
      expect(catalog.isReady()).toBe(true);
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
    sim.player.reloadingSec = 2.0 * (1 - 0.37);
    viewmodels.sync(sim, 1 / 60);
    expect(arMag?.isEnabled()).toBe(false);

    // p = 0.80 (charging handle & bolt carrier pulled fully back)
    sim.player.reloadingSec = 2.0 * (1 - 0.78);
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

    // Phase "shell" (mid-feed): shell enabled, scaled 1.4x, rising into port with HandLeft cradling behind/below-left
    sim.player.reloadingSec = 1.0;
    sim.player.shotgunReloadPhase = "shell";
    sim.player.shotgunPhaseElapsedSec = 0.14;
    sim.player.shotgunPhaseDurationSec = 0.42;
    viewmodels.sync(sim, 1 / 60);
    const earlyShellY = sgShell?.position.y ?? -99;
    expect(sgGunPivot?.rotation.z ?? 0).toBeLessThan(-0.8);
    expect(sgGunPivot?.rotation.y ?? 0).toBeLessThan(-0.3);
    expect(sgShell?.isEnabled()).toBe(true);
    expect(sgShell?.scaling.x).toBeCloseTo(1.15, 4);
    expect(sgShell?.scaling.y).toBeCloseTo(1.15, 4);
    expect(sgShell?.scaling.z).toBeCloseTo(1.15, 4);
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
    expect(sgShell?.scaling.x).toBeCloseTo(1.15, 4);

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
    expect(sgShell?.scaling.x).toBeCloseTo(1.15, 4);

    // Post-shot pump cycle directly after mid-shell interrupt also keeps reload shell hidden & unscaled
    sim.player.reloadingSec = 0;
    sim.player.fireCooldownSec = 0.36;
    sim.player.weaponCycleRatio = 0.45;
    viewmodels.sync(sim, 1 / 60);
    expect(sgShell?.isEnabled()).toBe(false);
    expect(sgShell?.scaling.x).toBeCloseTo(1, 4);
    expect(sgPump?.position.z ?? 0).toBeLessThan(-0.05);
    expect(handLeft?.position.z ?? 0).toBeLessThan(-0.05);

    sim.player.fireCooldownSec = 0;
    sim.player.weaponCycleRatio = 0;
    viewmodels.sync(sim, 1 / 60);
    expect(sgPump?.position.z).toBeCloseTo(0, 5);
    expect(sgShell?.isEnabled()).toBe(false);
    expect(sgShell?.scaling.x).toBeCloseTo(1, 4);
    expect(handLeft?.position.z).toBeCloseTo(0, 5);

    // 3. Flamethrower reload: twin canister drop/twist -> mid-swap hidden -> hoist/lock -> rest
    sim.setActiveWeapon("flamethrower");
    sim.player.reloadDurationSec = 2.6;

    // p = 0.38 (drop & twist twin canisters outward: FlamerFuelTankL is screen-RIGHT/+X -> negative local X/rotZ under glTF X-reflection)
    sim.player.reloadingSec = 2.6 * (1 - 0.42);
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
    sim.player.reloadingSec = 2.6 * (1 - 0.3);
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

  it("loads models progressively with callbacks and aborts cleanly on mid-load disposal", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const onAllLoaded = vi.fn();
    const mockLoader = createMockAssetLoader();

    const catalog = new ToxicModelCatalog(scene, {
      loader: mockLoader,
      autoLoad: false,
      onAllLoaded,
    });
    expect(catalog.isReady()).toBe(false);
    expect(catalog.getLoadedCount()).toBe(0);
    expect(mockLoader).not.toHaveBeenCalled();

    const progressLog: Array<{ loaded: number; total: number; id: CatalogModelId }> = [];

    const completed = await catalog.load({
      concurrency: 3,
      onModelLoaded: (loaded, total, id) => {
        progressLog.push({ loaded, total, id });
      },
    }).promise;

    expect(completed).toBe(true);
    expect(catalog.isReady()).toBe(true);
    expect(catalog.getLoadedCount()).toBe(65);
    expect(mockLoader).toHaveBeenCalledTimes(65);
    expect(onAllLoaded).toHaveBeenCalledOnce();
    expect(HORDE_AND_PROP_IDS.has("frag-grenade")).toBe(false);
    expect(progressLog).toHaveLength(65);
    expect(progressLog[0]?.loaded).toBe(1);
    expect(progressLog[64]?.loaded).toBe(65);
    expect(progressLog.every((p) => p.total === 65)).toBe(true);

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

    const abortedResult = await catalogAborted.load({
      concurrency: 3,
      yieldFrame: abortingYield,
    }).promise;
    expect(abortedResult).toBe(false);
    expect(catalogAborted.isReady()).toBe(false);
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
    expect(sceneEarly.getMeshByName("fx-ground-splat-batch")).toBeNull();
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
    expect(scene.getMeshByName("fx-ground-splat-batch")).not.toBeNull();
    expect(scene.getMeshByName("fx-goo-batch")).not.toBeNull();
    expect(scene.getMeshByName("fx-spark-batch")).not.toBeNull();
    expect(scene.getMeshByName("proj-grenade-proto")).not.toBeNull();
    expect(scene.getMeshByName("proj-grenade-0")?.getClassName()).toBe("InstancedMesh");
    expect(scene.getMeshByName("proj-fireball-0")?.getClassName()).toBe("InstancedMesh");
    expect(scene.getMeshByName("proj-acid-spit-0")?.getClassName()).toBe("InstancedMesh");

    await catalog.load().promise;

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
    entities.buildZombieModelPoolForKind("goon");
    entities.buildZombieModelPoolForKind("skunk");
    entities.buildZombieModelPoolForKind("snare");
    entities.buildZombieModelPoolForKind("stalker");
    entities.finalizeZombieModelPools();

    // Verify right-sized zombie pool capacities (22 + 16 + 10 + 12 + 4 = 64) and fallback disposal
    expect(scene.getTransformNodeByName("zombie-slot-0")).toBeNull();
    expect(scene.getTransformNodeByName("glb-zombie-roamer-21_root")).not.toBeNull();
    expect(scene.getTransformNodeByName("glb-zombie-roamer-22_root")).toBeNull();
    expect(scene.getTransformNodeByName("glb-zombie-sprinter-15_root")).not.toBeNull();
    expect(scene.getTransformNodeByName("glb-zombie-sprinter-16_root")).toBeNull();
    expect(scene.getTransformNodeByName("glb-zombie-nuker-9_root")).not.toBeNull();
    expect(scene.getTransformNodeByName("glb-zombie-nuker-10_root")).toBeNull();
    expect(scene.getTransformNodeByName("glb-zombie-spitter-11_root")).not.toBeNull();
    expect(scene.getTransformNodeByName("glb-zombie-spitter-12_root")).toBeNull();
    expect(scene.getTransformNodeByName("glb-zombie-goon-3_root")).not.toBeNull();
    expect(scene.getTransformNodeByName("glb-zombie-goon-4_root")).toBeNull();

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

    // One batch draws every ground splat, whatever its colour
    const splats = scene.getMeshByName("fx-ground-splat-batch") as Mesh | null;
    expect(splats?.isEnabled()).toBe(true);
    const splatAt = (x: number, z: number): { lift: number; width: number } => {
      const found = liveMatrices(splats).find(
        ({ m }) => Math.hypot((m[12] ?? 0) - x, (m[14] ?? 0) - z) < 0.01,
      );
      const m = found?.m ?? [];
      return {
        lift: (m[13] ?? 99) - sampleTerrainHeight(x, z),
        width: Math.hypot(m[0] ?? 0, m[1] ?? 0, m[2] ?? 0),
      };
    };
    for (const decal of sim.bloodDecals) {
      const { lift, width } = splatAt(decal.x, decal.z);
      expect(lift, decal.kind).toBeGreaterThan(0.02);
      expect(lift, decal.kind).toBeLessThan(0.09);
      expect(width / decal.radius, decal.kind).toBeCloseTo(decal.id === 101 ? 1.87 : 2.3, 1);
    }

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
    expect(fireballSlot?.isEnabled()).toBe(true);
    expect(fireballSlot?.position.x).toBeCloseTo(2, 3);
    expect(scene.getMeshByName("proj-fireball-shell-in-0")).not.toBeNull();
    expect(scene.getMeshByName("proj-fireball-ring-0")).not.toBeNull();
    expect(acidSlot?.isEnabled()).toBe(true);
    expect(acidSlot?.position.x).toBeCloseTo(-2, 3);
    expect(spritesNear(scene, "fx-goo-batch", new Vector3(-2, 1.8, -43), 1.5)).toBeGreaterThan(0);

    // Multi-stage explosion VFX (core flash, fire and smoke puffs, sparks, shockwave ring, persistent ground scorch)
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
    expect(scene.getMeshByName("explosion-fire-0-0")).toBeNull();
    expect(scene.getMeshByName("explosion-smoke-0-0")).toBeNull();
    const expFireBatch = scene.getMeshByName("explosion-fire-proto") as Mesh | null;
    const expSmokeBatch = scene.getMeshByName("explosion-smoke-proto") as Mesh | null;
    expect(expFireBatch?.isEnabled()).toBe(true);
    expect(expFireBatch?.thinInstanceCount).toBe(9);
    expect(expSmokeBatch?.isEnabled()).toBe(true);
    expect(expSmokeBatch?.thinInstanceCount).toBe(7);
    expect(entities.getExplosionBatchCounts()).toEqual({ fire: 9, smoke: 7 });
    expect(scene.getMeshByName("fx-spark-batch")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("blast-scorch-0")?.isEnabled()).toBe(true);

    // World revision reset parks all instanced decals, scorch marks, ThinInstance explosion batches & projectiles cleanly
    sim.worldRevision += 1;
    sim.bloodDecals.length = 0;
    sim.projectiles.length = 0;
    sim.explosions.length = 0;
    entities.sync(sim, 1 / 60);
    expect(splats?.thinInstanceCount).toBe(0);
    expect(grenadeSlot?.isEnabled()).toBe(false);
    expect(grenadeGroundRing?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("glb-frag-grenade-0_root")).not.toBeNull();
    expect(fireballSlot?.isEnabled()).toBe(false);
    expect(acidSlot?.isEnabled()).toBe(false);
    expect(expFireBatch?.isEnabled()).toBe(false);
    expect(expFireBatch?.thinInstanceCount).toBe(0);
    expect(expSmokeBatch?.isEnabled()).toBe(false);
    expect(expSmokeBatch?.thinInstanceCount).toBe(0);
    expect(entities.getExplosionBatchCounts()).toEqual({ fire: 0, smoke: 0 });
    expect(scene.getMeshByName("blast-scorch-0")?.isEnabled()).toBe(false);

    // Leak-free dispose
    entities.dispose();
    entities.dispose();
    expect(scene.getMeshByName("fx-ground-splat-batch")).toBeNull();
    expect(scene.getMeshByName("fx-goo-batch")).toBeNull();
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

    await catalog.load().promise;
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
    expect(scene.getMeshByName("fx-goo-batch")?.isEnabled()).toBe(true);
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
    expect(scene.getMeshByName("fx-goo-batch")?.isEnabled()).toBe(false);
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

    await catalog.load().promise;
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

    await catalog.load().promise;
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
    const firstBarrel = mavFlashRoot?.position.clone() ?? Vector3.Zero();
    const firstRoll = scene.getMeshByName("maverick-turret-flash-star")?.rotation.z ?? 0;

    // Cool down slightly then fire a second shot -> the flash moves to the other barrel & roll advances
    sim.vehicle.turretCooldownSec = 0.02;
    entities.sync(sim, 1 / 60);
    expect(mavFlashRoot?.isEnabled()).toBe(false);

    sim.vehicle.turretCooldownSec = 0.095;
    entities.sync(sim, 1 / 60);
    expect(mavFlashRoot?.isEnabled()).toBe(true);
    const secondBarrel = mavFlashRoot?.position.clone() ?? Vector3.Zero();
    const secondRoll = scene.getMeshByName("maverick-turret-flash-star")?.rotation.z ?? 0;
    expect(Vector3.Distance(firstBarrel, secondBarrel)).toBeCloseTo(0.16, 2);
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
      sim.player.x = 0;
      sim.player.z = 56;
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

    // 3. Thrown grenade: 2.05x 3D model survives warmup & sync, glowing beacon + terrain-aligned danger ring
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

  it("applies roughness-aware wet specular sheen and cold-teal moonlight fill to converted horde/prop StandardMaterials", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const containerBySource = new Map<string, AssetContainer>();

    const customLoader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
      const srcStr = typeof source === "string" ? source : "buf";
      const wetMat = new PBRMaterial("wet-tar", targetScene);
      wetMat.roughness = 0.14;
      wetMat.metallic = 0.08;
      const skinMat = new PBRMaterial("flesh-mid", targetScene);
      skinMat.roughness = 0.48;
      skinMat.metallic = 0.0;
      const clothMat = new PBRMaterial("cloth-matte", targetScene);
      clothMat.roughness = 0.85;
      clothMat.metallic = 0.0;

      const mesh = new Mesh("mock-horde-mesh", targetScene);
      mesh.material = wetMat;
      const container = {
        materials: [wetMat, skinMat, clothMat],
        meshes: [mesh],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("Root"), targetScene);
          return {
            rootNodes: [rootNode],
            animationGroups: [],
            dispose: () => {
              rootNode.dispose();
            },
          };
        },
        dispose: () => {
          mesh.dispose();
          wetMat.dispose();
          skinMat.dispose();
          clothMat.dispose();
        },
      } as unknown as AssetContainer;
      containerBySource.set(srcStr, container);
      return Promise.resolve(container);
    });

    const catalog = new ToxicModelCatalog(scene, { loader: customLoader });
    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });

    const propSpec = catalog.getSpec("jersey-barrier")?.asset;
    const propContainer = propSpec ? containerBySource.get(propSpec.url) : undefined;
    const wetStd = propContainer?.materials[0] as StandardMaterial | undefined;
    const skinStd = propContainer?.materials[1] as StandardMaterial | undefined;
    const clothStd = propContainer?.materials[2] as StandardMaterial | undefined;

    expect(wetStd).toBeInstanceOf(StandardMaterial);
    expect(wetStd?.specularPower).toBe(64);
    expect(wetStd?.specularColor.b ?? 0).toBeGreaterThanOrEqual(0.52);
    expect(wetStd?.ambientColor.b ?? 0).toBeGreaterThanOrEqual(0.22);
    expect(wetStd?.emissiveColor.b ?? 0).toBeGreaterThan(0.02);
    expect(wetStd?.disableLighting).toBe(false);
    expect(wetStd?.maxSimultaneousLights).toBe(2);
    expect(wetStd?.bumpTexture).toBeNull();
    expect(wetStd?.isFrozen).toBe(true);

    expect(skinStd).toBeInstanceOf(StandardMaterial);
    expect(skinStd?.specularPower).toBe(24);
    expect(skinStd?.specularColor.r ?? 0).toBeCloseTo(0.14, 2);

    expect(clothStd).toBeInstanceOf(StandardMaterial);
    expect(clothStd?.specularPower).toBe(10);
    expect(clothStd?.specularColor.r ?? 0).toBeCloseTo(0.04, 2);

    // Hunyuan3D organic matte PBR models retain native PBRMaterial and clamp untextured scalar roughness >= 0.45
    const roamerSpec = catalog.getSpec("zombie-roamer")?.asset;
    const roamerContainer = roamerSpec ? containerBySource.get(roamerSpec.url) : undefined;
    const roamerMat0 = roamerContainer?.materials[0] as PBRMaterial | undefined;
    const roamerMat1 = roamerContainer?.materials[1] as PBRMaterial | undefined;
    expect(roamerMat0).toBeInstanceOf(PBRMaterial);
    expect(roamerMat0?.roughness).toBeCloseTo(0.45, 2);
    expect(roamerMat0?.maxSimultaneousLights).toBe(3);
    expect(roamerMat1).toBeInstanceOf(PBRMaterial);
    expect(roamerMat1?.roughness).toBeCloseTo(0.48, 2);

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("renders 6-stage sludge emergence, dismemberment, class skill domes, Maverick VFX, ground fire, bullet impacts, Boss charge lane, warmup, and zero-leak disposal", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("e1-cam", new Vector3(0, 2, -60), scene);
    scene.activeCamera = camera;
    const sim = new SludgeSquadSimulation("medic");
    const catalog = new ToxicModelCatalog(scene, {
      loader: createMockAssetLoader(),
      autoLoad: false,
    });
    const entities = new ToxicEntitiesRenderer(scene, catalog);

    await catalog.load().promise;
    entities.rebuildFromModels();

    // 1. Warmup stages all new E1 VFX rigs & pools, then cleanly disables them
    entities.setShaderWarmupActive(true);
    expect(scene.getTransformNodeByName("medic-heal-dome-root")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("boss-charge-lane")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("operator-drone-repair-beam")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("maverick-emp-dome")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("maverick-emp-bolt-0")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("maverick-winch-lock-ring")?.isEnabled()).toBe(true);
    const tireTrackMesh = scene.getMeshByName("maverick-tire-track-proto") as Mesh | null;
    const mudClodMesh = scene.getMeshByName("fx-goo-batch") as Mesh | null;
    const groundFireBaseMesh = scene.getMeshByName("ground-fire-base-proto") as Mesh | null;
    const groundFireFlameMesh = scene.getMeshByName("ground-fire-flame-proto") as Mesh | null;
    const groundFireEmberMesh = scene.getMeshByName("ground-fire-ember-proto") as Mesh | null;

    expect(tireTrackMesh?.isEnabled()).toBe(true);
    expect(tireTrackMesh?.thinInstanceCount).toBe(1);
    expect(mudClodMesh?.isEnabled()).toBe(true);
    expect(mudClodMesh?.thinInstanceCount ?? 0).toBeGreaterThan(0);
    expect(scene.getMeshByName("sludge-boil-0")?.isEnabled()).toBe(true);
    expect(groundFireBaseMesh?.isEnabled()).toBe(true);
    expect(groundFireBaseMesh?.thinInstanceCount).toBe(1);
    expect(groundFireFlameMesh?.thinInstanceCount).toBe(1);
    expect(groundFireEmberMesh?.thinInstanceCount).toBe(1);

    entities.setShaderWarmupActive(false);
    expect(scene.getTransformNodeByName("medic-heal-dome-root")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("boss-charge-lane")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("operator-drone-repair-beam")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("maverick-emp-dome")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("maverick-emp-bolt-0")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("maverick-winch-lock-ring")?.isEnabled()).toBe(false);
    expect(tireTrackMesh?.isEnabled()).toBe(false);
    expect(tireTrackMesh?.thinInstanceCount).toBe(0);
    expect(mudClodMesh?.isEnabled()).toBe(false);
    expect(mudClodMesh?.thinInstanceCount).toBe(0);
    expect(scene.getMeshByName("sludge-boil-0")?.isEnabled()).toBe(false);
    expect(groundFireBaseMesh?.isEnabled()).toBe(false);
    expect(groundFireBaseMesh?.thinInstanceCount).toBe(0);
    expect(groundFireFlameMesh?.thinInstanceCount).toBe(0);
    expect(groundFireEmberMesh?.thinInstanceCount).toBe(0);

    // 2. 6-Stage Sludge Emergence, Boils, Melee Swipe, Nuker Proximity Swell, Directional Stagger & Dismemberment
    sim.startMission("medic");
    sim.enemies = [];
    sim.spawnEmergingHordeAround(0, -45, 2, 0.2);
    entities.sync(sim, 1 / 60);

    expect(scene.getMeshByName("sludge-boil-0")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("sludge-tar-splash-0-0")?.isEnabled()).toBe(true);

    const emerging = sim.enemies[0];
    expect(emerging).toBeDefined();
    if (emerging) {
      const emKind = emerging.kind;
      const emRoot = scene.getTransformNodeByName(`glb-zombie-${emKind}-0_root`);
      const emBody = scene.getTransformNodeByName(`glb-zombie-${emKind}-0_BodyPivot`);
      const emEyeL = scene.getTransformNodeByName(`glb-zombie-${emKind}-0_EyeL`);
      const emArmL = scene.getTransformNodeByName(`glb-zombie-${emKind}-0_ArmL`);
      const emArmR = scene.getTransformNodeByName(`glb-zombie-${emKind}-0_ArmR`);

      // At progress = 0.2: sunken below terrain, eyes not yet ignited
      expect(emRoot?.position.y ?? 99).toBeLessThan(emerging.y - 0.5);
      expect(emEyeL?.isEnabled()).toBe(false);

      // At progress = 0.52: eyes ignite with >1.0 peak flare
      emerging.emergeSec = emerging.emergeDurationSec * (1 - 0.52);
      entities.sync(sim, 1 / 60);
      expect(emEyeL?.isEnabled()).toBe(true);
      expect(emEyeL?.scaling.x ?? 0).toBeGreaterThan(1.1);

      // Fully emerged + hitFlash + attackAnim + arm dismemberment (bit 2 = armL, bit 4 = armR)
      emerging.emergeSec = 0;
      emerging.hitFlashSec = 0.15;
      emerging.attackAnimSec = 0.2;
      emerging.dismemberMask = 6;
      entities.sync(sim, 1 / 60);
      expect(emEyeL?.scaling.x).toBeCloseTo(1, 3);
      // Directional hit stagger replaces uniform 1.09 balloon scaling
      expect(emBody?.scaling.x).toBeCloseTo(1, 3);
      expect(emArmL?.scaling.x).toBeCloseTo(0.01, 3);
      expect(emArmR?.scaling.x).toBeCloseTo(0.01, 3);
    }

    // 3. All 4 Class Skills: Medic Dome (+ no green smoke cloud), Defender Hex Shield, Operator Repair Beam, Strike Fireball Lightning
    sim.medicHealDome.active = true;
    sim.medicHealDome.x = 0;
    sim.medicHealDome.z = -48;
    sim.medicHealDome.radius = 7.5;
    sim.medicHealDome.remainingSec = 4.0;
    sim.medicHealDome.maxDurationSec = 4.5;
    sim.explosions.push({
      id: 901,
      x: 0,
      y: 1.1,
      z: -48,
      radius: 9.0,
      colorHex: "#32D94E",
      ttlSec: 1.0,
      maxTtlSec: 1.55,
    });
    sim.explosions.push({
      id: 902,
      x: 5,
      y: 1.0,
      z: -42,
      radius: 7.5,
      colorHex: "#FF4A1C",
      ttlSec: 1.35,
      maxTtlSec: 1.55,
    });
    sim.barricade.active = true;
    sim.barricade.x = 2;
    sim.barricade.z = -46;
    sim.barricade.yaw = 0;
    sim.barricade.remainingSec = 9.8;
    sim.drone.active = true;
    sim.drone.x = -3;
    sim.drone.y = 3;
    sim.drone.z = -47;
    sim.drone.remainingSec = 11.5;
    sim.droneRepairBeam.active = true;
    sim.droneRepairBeam.fromX = -3;
    sim.droneRepairBeam.fromY = 2.85;
    sim.droneRepairBeam.fromZ = -47;
    sim.droneRepairBeam.toX = 0;
    sim.droneRepairBeam.toY = 1.4;
    sim.droneRepairBeam.toZ = -45;

    entities.sync(sim, 1 / 60);

    expect(scene.getTransformNodeByName("medic-heal-dome-root")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("explosion-smoke-0-0")).toBeNull();
    expect((scene.getMeshByName("explosion-smoke-proto") as Mesh | null)?.thinInstanceCount).toBe(
      0,
    );
    expect(scene.getMeshByName("explosion-lightning-1-0")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("defender-barricade-root")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("barricade-arc-0")).not.toBeNull();
    expect(scene.getMeshByName("operator-drone-repair-beam")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("operator-drone-repair-spark-0")?.isEnabled()).toBe(true);

    // 4. Maverick Upgrades: Tire Tracks, EMP Dome + 8 Bolts, Brake Bloom, Catenary Winch, Barrel Recoil, Hood Smoke/Flames
    sim.vehicle.mudDepth = 0.6;
    sim.vehicle.speed = 6.0;
    sim.vehicle.x = 0;
    sim.vehicle.z = -40;
    sim.vehicle.braking = true;
    sim.vehicle.turretRecoilLeft = 1.0;
    sim.vehicle.turretRecoilRight = 0.0;
    sim.vehicle.armor = 20;
    sim.vehicle.empFlashSec = 0.45;
    sim.vehicle.winchActive = true;
    sim.vehicle.winchTargetX = 0;
    sim.vehicle.winchTargetY = 1.2;
    sim.vehicle.winchTargetZ = -28;
    entities.sync(sim, 1 / 60);

    // Move forward 1.2m to stamp a persistent mud tire track
    sim.vehicle.z = -38.8;
    entities.sync(sim, 1 / 60);

    expect(tireTrackMesh?.isEnabled()).toBe(true);
    expect(tireTrackMesh?.thinInstanceCount ?? 0).toBeGreaterThan(0);
    expect(mudClodMesh?.isEnabled()).toBe(true);
    expect(mudClodMesh?.thinInstanceCount ?? 0).toBeGreaterThanOrEqual(10);
    expect(scene.getMeshByName("maverick-emp-dome")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("maverick-emp-bolt-7")?.isEnabled()).toBe(true);
    const brakeMat = scene.getMaterialByName("maverick-brake-bloom-mat") as StandardMaterial | null;
    expect(brakeMat?.alpha ?? 0).toBeGreaterThan(0.6);
    expect(scene.getMeshByName("maverick-winch-cable-5")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("maverick-winch-lock-ring")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("maverick-winch-hook-spark-0")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("maverick-hmg-barrel-l")).toBeNull();
    expect(scene.getMeshByName("maverick-hmg-barrel-r")).toBeNull();
    const barrelL = scene.getTransformNodeByName("glb-maverick-hmg_BarrelL");
    const barrelR = scene.getTransformNodeByName("glb-maverick-hmg_BarrelR");
    expect(barrelL).not.toBeNull();
    expect(barrelR).not.toBeNull();
    expect(barrelL?.position.z ?? 99).toBeLessThan((barrelR?.position.z ?? 0) - 0.1);
    expect(scene.getTransformNodeByName("maverick-smoke-node")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("maverick-hood-flame-0")?.isEnabled()).toBe(true);

    // 5. Ground Fire Patches, Surface Bullet Impacts & Slob Boss Charge Lane
    sim.spawnGroundFirePatch(4, -36, 2.5, 5.0);
    sim.bulletImpacts.push(
      {
        id: 1,
        x: 1,
        y: 1,
        z: -35,
        nx: 0,
        ny: 1,
        nz: 0,
        surface: "metal",
        ttlSec: 0.2,
        maxTtlSec: 0.26,
      },
      {
        id: 2,
        x: 2,
        y: 0.5,
        z: -35,
        nx: 0,
        ny: 1,
        nz: 0,
        surface: "sludge",
        ttlSec: 0.2,
        maxTtlSec: 0.26,
      },
      {
        id: 3,
        x: 3,
        y: 1.2,
        z: -35,
        nx: 0,
        ny: 0,
        nz: -1,
        surface: "flesh",
        ttlSec: 0.2,
        maxTtlSec: 0.26,
      },
    );
    sim.spawnSlobBossAt(0, -25);
    sim.triggerBossCharge();
    entities.sync(sim, 1 / 60);

    expect(groundFireBaseMesh?.isEnabled()).toBe(true);
    expect(groundFireBaseMesh?.thinInstanceCount).toBe(1);
    expect(groundFireFlameMesh?.isEnabled()).toBe(true);
    expect(groundFireFlameMesh?.thinInstanceCount).toBe(3);
    expect(groundFireEmberMesh?.isEnabled()).toBe(true);
    expect(groundFireEmberMesh?.thinInstanceCount).toBe(2);
    // Metal hits throw sparks; mud and flesh hits splash instead
    const metalHit = new Vector3(1, 1, -35);
    const mudHit = new Vector3(2, 0.5, -35);
    const fleshHit = new Vector3(3, 1.2, -35);
    expect(spritesNear(scene, "fx-spark-batch", metalHit, 0.45)).toBeGreaterThan(0);
    expect(spritesNear(scene, "fx-spark-batch", mudHit, 0.45)).toBe(0);
    expect(spritesNear(scene, "fx-goo-batch", mudHit, 0.45)).toBeGreaterThan(0);
    expect(spritesNear(scene, "fx-goo-batch", fleshHit, 0.45)).toBeGreaterThan(0);
    expect(scene.getMeshByName("boss-charge-lane")?.isEnabled()).toBe(true);

    // 6. Zero-leak disposal of all new meshes, materials, nodes & textures
    entities.dispose();
    expect(scene.getTransformNodeByName("medic-heal-dome-root")).toBeNull();
    expect(scene.getMeshByName("boss-charge-lane")).toBeNull();
    expect(scene.getMeshByName("maverick-tire-track-proto")).toBeNull();
    expect(scene.getMeshByName("fx-goo-batch")).toBeNull();
    expect(scene.getMeshByName("fx-spark-batch")).toBeNull();
    expect(scene.getMeshByName("maverick-emp-dome")).toBeNull();
    expect(scene.getMeshByName("maverick-winch-lock-ring")).toBeNull();
    expect(scene.getMeshByName("sludge-boil-0")).toBeNull();
    expect(scene.getMeshByName("ground-fire-base-proto")).toBeNull();
    expect(scene.getMeshByName("ground-fire-flame-proto")).toBeNull();
    expect(scene.getMeshByName("ground-fire-ember-proto")).toBeNull();
    expect(scene.getMeshByName("operator-drone-repair-beam")).toBeNull();

    catalog.dispose();
    camera.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("enforces Phase 4 P1 visual & lifecycle fixes (3-state brake recovery, non-billboarded instanced VFX, Medic frame-0 dome, Defender arc alignment, crater-conforming charge lane, marsh tire track height)", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("p1-fix-cam", new Vector3(0, 2, -60), scene);
    scene.activeCamera = camera;
    const sim = new SludgeSquadSimulation("medic");
    const catalog = new ToxicModelCatalog(scene);
    const entities = new ToxicEntitiesRenderer(scene, catalog);
    sim.startMission("medic");

    // 1. Defender curved hex shield sits flush between twin posts (±2.35, z=0) and bows forward (+Z ≈ +0.9m)
    const shieldMesh = scene.getMeshByName("barricade-shock-field") as Mesh | null;
    expect(shieldMesh).not.toBeNull();
    if (shieldMesh) {
      shieldMesh.computeWorldMatrix(true);
      const localPos = shieldMesh.getVerticesData(VertexBuffer.PositionKind);
      expect(localPos).not.toBeNull();
      if (localPos) {
        let minX = Infinity;
        let maxX = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        const rotY = shieldMesh.rotation.y;
        const cosR = Math.cos(rotY);
        const sinR = Math.sin(rotY);
        const offZ = shieldMesh.position.z;
        for (let i = 0; i < localPos.length; i += 3) {
          const lx = localPos[i] ?? 0;
          const lz = localPos[i + 2] ?? 0;
          const rx = lx * cosR + lz * sinR;
          const rz = -lx * sinR + lz * cosR + offZ;
          if (rx < minX) minX = rx;
          if (rx > maxX) maxX = rx;
          if (rz < minZ) minZ = rz;
          if (rz > maxZ) maxZ = rz;
        }
        expect(minX).toBeCloseTo(-2.35, 1);
        expect(maxX).toBeCloseTo(2.35, 1);
        expect(minZ).toBeGreaterThanOrEqual(-0.05);
        expect(maxZ).toBeCloseTo(0.9, 1);
      }
    }

    // 2. Pooled transparent VFX use ThinInstance (groundFire, tireTrack, goo, sparks) or non-billboarded InstancedMesh crossed-quads
    const thinVfxNames = [
      "ground-fire-base-proto",
      "ground-fire-flame-proto",
      "ground-fire-ember-proto",
      "maverick-tire-track-proto",
      "fx-goo-batch",
      "fx-spark-batch",
    ];
    for (const name of thinVfxNames) {
      const mesh = scene.getMeshByName(name) as Mesh | null;
      expect(mesh, `missing ${name}`).not.toBeNull();
      expect(mesh?.thinInstanceCount, `${name} starts idle at 0 thin instances`).toBe(0);
      expect(mesh?.billboardMode, `${name} must not use billboardMode`).toBe(
        AbstractMesh.BILLBOARDMODE_NONE,
      );
    }
    expect(scene.getMeshByName("ground-fire-base-0")).toBeNull();
    expect(scene.getMeshByName("maverick-tire-track-0")).toBeNull();
    const instancedVfxNames = ["maverick-smoke-0", "maverick-hood-flame-0", "medic-heal-mote-0"];
    for (const name of instancedVfxNames) {
      const mesh = scene.getMeshByName(name);
      expect(mesh, `missing ${name}`).not.toBeNull();
      expect(mesh?.getClassName(), `${name} should be InstancedMesh`).toBe("InstancedMesh");
      expect(mesh?.billboardMode, `${name} must not use billboardMode`).toBe(
        AbstractMesh.BILLBOARDMODE_NONE,
      );
    }
    const flameProto = scene.getMeshByName("ground-fire-flame-proto") as Mesh | null;
    expect(flameProto?.getTotalVertices() ?? 0).toBeGreaterThanOrEqual(8);

    // 3. Medic golden-amber bio-dome is immediately visible on cast frame (elapsed === 0)
    sim.medicHealDome.active = true;
    sim.medicHealDome.x = 0;
    sim.medicHealDome.z = -48;
    sim.medicHealDome.radius = 7.5;
    sim.medicHealDome.maxDurationSec = 4.5;
    sim.medicHealDome.remainingSec = 4.5;
    entities.sync(sim, 1 / 60);

    const domeMat = scene.getMaterialByName("medic-heal-dome-mat") as StandardMaterial | null;
    const ringMat = scene.getMaterialByName("medic-heal-ring-mat") as StandardMaterial | null;
    const mote0 = scene.getMeshByName("medic-heal-mote-0");
    expect(domeMat?.alpha ?? 0).toBeGreaterThanOrEqual(0.14);
    expect(ringMat?.alpha ?? 0).toBeGreaterThanOrEqual(0.4);
    expect(mote0?.scaling.x ?? 0).toBeGreaterThan(0.3);

    // 4. Maverick mud tire tracks stamp above MARSH_WATER_LEVEL_Y inside sunken marsh basins
    const marshX = -12;
    const marshZ = -20;
    expect(sampleTerrainHeight(marshX, marshZ)).toBeLessThan(MARSH_WATER_LEVEL_Y);
    sim.vehicle.disabledSec = 0;
    sim.vehicle.mudDepth = 0.8;
    sim.vehicle.speed = 5.5;
    sim.vehicle.yaw = 0;
    sim.vehicle.x = marshX;
    sim.vehicle.z = marshZ - 1.2;
    entities.sync(sim, 1 / 60);
    sim.vehicle.z = marshZ + 1.48; // places rear axle right at (marshX, marshZ)
    entities.sync(sim, 1 / 60);

    const marshTrackMesh = scene.getMeshByName("maverick-tire-track-proto") as Mesh | null;
    expect(marshTrackMesh?.isEnabled()).toBe(true);
    expect(marshTrackMesh?.thinInstanceCount).toBe(1);
    const trackWorldMats = marshTrackMesh?.thinInstanceGetWorldMatrices() ?? [];
    expect(trackWorldMats.length).toBeGreaterThanOrEqual(1);
    expect(trackWorldMats[0]?.m[13] ?? -99).toBeGreaterThanOrEqual(MARSH_WATER_LEVEL_Y + 0.05);

    const mudClodThin = scene.getMeshByName("fx-goo-batch") as Mesh | null;
    expect(mudClodThin?.isEnabled()).toBe(true);
    expect(mudClodThin?.thinInstanceCount ?? 0).toBeGreaterThanOrEqual(10);

    // Multiple ground fire patches batch into single ThinInstance meshes per layer (base/flame/ember)
    sim.spawnGroundFirePatch(-4, -30, 2.2, 5.0);
    sim.spawnGroundFirePatch(4, -30, 2.5, 5.0);
    entities.sync(sim, 1 / 60);
    const gfBase = scene.getMeshByName("ground-fire-base-proto") as Mesh | null;
    const gfFlame = scene.getMeshByName("ground-fire-flame-proto") as Mesh | null;
    const gfEmber = scene.getMeshByName("ground-fire-ember-proto") as Mesh | null;
    expect(marshTrackMesh?.hasThinInstances).toBe(true);
    expect(mudClodThin?.hasThinInstances).toBe(true);
    expect(gfBase?.hasThinInstances).toBe(true);
    expect(gfFlame?.hasThinInstances).toBe(true);
    expect(gfEmber?.hasThinInstances).toBe(true);
    expect(gfBase?.thinInstanceCount).toBe(2);
    expect(gfFlame?.thinInstanceCount).toBe(6);
    expect(gfEmber?.thinInstanceCount).toBe(4);

    // 5. Slob Boss Bull Rush charge lane conforms multi-segment ribbon vertices above Zone 4 crater terrain
    sim.bossChargeLane.active = true;
    sim.bossChargeLane.originX = 0;
    sim.bossChargeLane.originZ = 66;
    sim.bossChargeLane.dirX = 0;
    sim.bossChargeLane.dirZ = -1;
    sim.bossChargeLane.length = 22;
    sim.bossChargeLane.width = 4.2;
    sim.bossChargeLane.progress = 0.4;
    entities.sync(sim, 1 / 60);

    const laneMesh = scene.getMeshByName("boss-charge-lane") as Mesh | null;
    expect(laneMesh?.isEnabled()).toBe(true);
    const laneVerts = laneMesh?.getVerticesData(VertexBuffer.PositionKind);
    expect(laneVerts?.length).toBe(33 * 3);
    if (laneVerts) {
      for (let i = 0; i < laneVerts.length; i += 3) {
        const vx = laneVerts[i] ?? 0;
        const vy = laneVerts[i + 1] ?? -99;
        const vz = laneVerts[i + 2] ?? 0;
        expect(vy).toBeGreaterThanOrEqual(sampleTerrainHeight(vx, vz) + 0.14);
      }
    }

    // 6. Maverick brake-light 3-state cache recovers after Operator Drone repair AND after worldRevision reset
    const brakeMat = scene.getMaterialByName("maverick-brake-bloom-mat") as StandardMaterial | null;
    const brakeMesh0 = scene.getMeshByName("maverick-brake-bloom-l");
    expect(brakeMat).not.toBeNull();
    expect(brakeMesh0).not.toBeNull();

    // Braking -> flared bright
    sim.vehicle.disabledSec = 0;
    sim.vehicle.braking = true;
    entities.sync(sim, 1 / 60);
    expect(brakeMat?.alpha ?? 0).toBeGreaterThan(0.6);
    expect(brakeMesh0?.scaling.x ?? 0).toBeGreaterThan(1.2);

    // Disabled -> dim
    sim.vehicle.braking = false;
    sim.vehicle.disabledSec = 5.0;
    entities.sync(sim, 1 / 60);
    expect(brakeMat?.alpha ?? 1).toBeCloseTo(0.06, 2);
    expect(brakeMesh0?.scaling.x ?? 1).toBeCloseTo(0.3, 2);

    // Repaired while NOT braking -> recovers immediately to idle (0.22 / 0.55)
    sim.vehicle.disabledSec = 0;
    sim.vehicle.braking = false;
    entities.sync(sim, 1 / 60);
    expect(brakeMat?.alpha ?? 0).toBeCloseTo(0.22, 2);
    expect(brakeMesh0?.scaling.x ?? 0).toBeCloseTo(0.55, 2);

    // Braking -> worldRevision reset while returning to Hub idle -> immediately resets to idle (not stuck bright!)
    sim.vehicle.braking = true;
    entities.sync(sim, 1 / 60);
    expect(brakeMat?.alpha ?? 0).toBeGreaterThan(0.6);
    sim.worldRevision += 1;
    sim.vehicle.braking = false;
    entities.sync(sim, 1 / 60);
    expect(brakeMat?.alpha ?? 0).toBeCloseTo(0.22, 2);
    expect(brakeMesh0?.scaling.x ?? 0).toBeCloseTo(0.55, 2);

    // 7. Taillight billboard blooms follow chassis yaw/pitch/roll onto the recessed rear bumper lenses
    const maverickChassis = scene.getTransformNodeByName("maverick-chassis");
    const brakeBloomL = scene.getMeshByName("maverick-brake-bloom-l");
    const brakeBloomR = scene.getMeshByName("maverick-brake-bloom-r");
    expect(maverickChassis).not.toBeNull();
    expect(brakeBloomL).not.toBeNull();
    expect(brakeBloomR).not.toBeNull();
    expect(brakeBloomL?.position.length() ?? 1).toBeCloseTo(0, 5);
    expect(brakeBloomR?.position.length() ?? 1).toBeCloseTo(0, 5);

    sim.vehicle.x = 12;
    sim.vehicle.y = 1.5;
    sim.vehicle.z = -34;
    sim.vehicle.mudDepth = 0;
    sim.vehicle.braking = true;
    for (const [yaw, pitch, roll] of [
      [0, 0, 0],
      [Math.PI / 2, 0.08, -0.06],
      [Math.PI, -0.05, 0.07],
      [-2.15, 0.04, 0.05],
    ] as const) {
      sim.vehicle.yaw = yaw;
      sim.vehicle.pitchTilt = pitch;
      sim.vehicle.rollTilt = roll;
      entities.sync(sim, 1 / 60);
      maverickChassis?.computeWorldMatrix(true);
      brakeBloomL?.computeWorldMatrix(true);
      brakeBloomR?.computeWorldMatrix(true);

      const chassisWorld = maverickChassis?.getWorldMatrix();
      expect(chassisWorld).toBeDefined();
      if (chassisWorld && brakeBloomL && brakeBloomR) {
        const expectedL = Vector3.TransformCoordinates(new Vector3(-0.9, 0.8, -2.56), chassisWorld);
        const expectedR = Vector3.TransformCoordinates(new Vector3(0.9, 0.8, -2.56), chassisWorld);
        expect(Vector3.Distance(brakeBloomL.getAbsolutePosition(), expectedL)).toBeLessThan(0.005);
        expect(Vector3.Distance(brakeBloomR.getAbsolutePosition(), expectedR)).toBeLessThan(0.005);
      }
    }

    entities.dispose();
    catalog.dispose();
    camera.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("swaps Maverick HMG turret, tailgate supply crate & Helipad fortifications to .glb, binds articulated pivots, uses stenciled holo decals & P2-14 VFX upgrades, and disposes with zero leaks", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("fort-hmg-cam", new Vector3(0, 2, -60), scene);
    scene.activeCamera = camera;
    const sim = new SludgeSquadSimulation("defender");
    const catalog = new ToxicModelCatalog(scene, {
      loader: createMockAssetLoader(),
      autoLoad: false,
    });
    const entities = new ToxicEntitiesRenderer(scene, catalog);

    // 1. Before .glb models load: procedural fallbacks & stenciled ground-flush holo pads exist
    expect(scene.getMeshByName("maverick-turret-yaw-mesh")).not.toBeNull();
    expect(scene.getMeshByName("maverick-hmg-barrel-l")).not.toBeNull();
    expect(scene.getMaterialByName("maverick-turret-merged")).not.toBeNull();
    expect(scene.getMeshByName("maverick-ammo-box-mesh")).not.toBeNull();
    expect(scene.getMaterialByName("maverick-ammo-fb-mat")).not.toBeNull();

    // Unbuilt holo pad prototypes are single ground-flush quads (4 verts, zero torus/box posts!)
    const holoReadyProto = scene.getMeshByName("fort-holo-ready-proto") as Mesh | null;
    const holoLockedProto = scene.getMeshByName("fort-holo-locked-proto") as Mesh | null;
    expect(holoReadyProto).not.toBeNull();
    expect(holoLockedProto).not.toBeNull();
    expect(holoReadyProto?.getTotalVertices()).toBe(4);
    expect(holoLockedProto?.getTotalVertices()).toBe(4);

    // P2-14: Defender Barricade collared tripod end posts, Acid Puddle crossed-quad boil sprite, Range Target starburst
    const postLeft = scene.getMeshByName("barricade-post--2.35") as Mesh | null;
    const postRight = scene.getMeshByName("barricade-post-2.35") as Mesh | null;
    expect(postLeft).not.toBeNull();
    expect(postRight).not.toBeNull();
    expect(postLeft?.getTotalVertices() ?? 0).toBeGreaterThan(100);
    expect(postRight?.getTotalVertices() ?? 0).toBeGreaterThan(100);

    const acidBubbleProto = scene.getMeshByName("acid-puddle-bubble-proto") as Mesh | null;
    const acidBubble0 = scene.getMeshByName("acid-puddle-bubble-0");
    expect(acidBubbleProto).not.toBeNull();
    expect(acidBubbleProto?.getTotalVertices()).toBe(12); // 3 crossed quads (non-torus!)
    expect(acidBubble0?.getClassName()).toBe("InstancedMesh");
    expect(acidBubble0?.billboardMode).toBe(AbstractMesh.BILLBOARDMODE_NONE);

    const rangeSpark0 = scene.getMeshByName("range-target-spark-0") as Mesh | null;
    const rangeSparkMat0 = scene.getMaterialByName(
      "range-target-spark-mat-0",
    ) as StandardMaterial | null;
    expect(rangeSpark0).not.toBeNull();
    expect(rangeSpark0?.getTotalVertices()).toBe(12); // 3 crossed quads starburst (non-sphere!)
    expect(rangeSparkMat0?.alphaMode).toBe(Constants.ALPHA_ADD);

    // 2. Load all 41 models & swap hero/fortification rigs
    await catalog.load().promise;
    entities.rebuildHeroModels();

    // Maverick Roof HMG Turret (.glb): fallbacks disposed, TurretPitch & BarrelL/R bound
    expect(scene.getMeshByName("maverick-turret-yaw-mesh")).toBeNull();
    expect(scene.getMeshByName("maverick-turret-pitch-mesh")).toBeNull();
    expect(scene.getMeshByName("maverick-hmg-barrel-proto")).toBeNull();
    expect(scene.getMeshByName("maverick-hmg-barrel-l")).toBeNull();
    expect(scene.getMaterialByName("maverick-turret-merged")).toBeNull();

    const hmgRoot = scene.getTransformNodeByName("glb-maverick-hmg_root");
    const hmgPitch = scene.getTransformNodeByName("glb-maverick-hmg_TurretPitch");
    const hmgBarrelL = scene.getTransformNodeByName("glb-maverick-hmg_BarrelL");
    const hmgBarrelR = scene.getTransformNodeByName("glb-maverick-hmg_BarrelR");
    expect(hmgRoot?.parent?.name).toBe("maverick-turret-yaw");
    expect(hmgPitch).not.toBeNull();
    expect(hmgPitch?.rotationQuaternion).toBeNull();
    expect(hmgBarrelL).not.toBeNull();
    expect(hmgBarrelR).not.toBeNull();

    // Maverick Tailgate Supply Crate (.glb): fallback box disposed, scaled supply-crate + recessed LED live
    expect(scene.getMeshByName("maverick-ammo-box-mesh")).toBeNull();
    expect(scene.getMaterialByName("maverick-ammo-fb-mat")).toBeNull();
    const tailgateCrate = scene.getTransformNodeByName("glb-maverick-ammo_root");
    expect(tailgateCrate?.parent?.name).toBe("maverick-ammo-box-root");
    expect(tailgateCrate?.scaling.x).toBeCloseTo(0.42, 3);
    expect(tailgateCrate?.scaling.y).toBeCloseTo(0.48, 3);
    expect(tailgateCrate?.scaling.z).toBeCloseTo(0.38, 3);
    const ammoBeaconMat = scene.getMaterialByName(
      "maverick-ammo-beacon-mat",
    ) as StandardMaterial | null;

    // Drive Maverick HMG pitch, alternating barrel recoil, muzzle flash & tailgate LED states
    sim.startMission("defender");
    sim.vehicle.turretAimPitch = -0.28;
    sim.vehicle.turretRecoilLeft = 0.85;
    sim.vehicle.turretRecoilRight = 0.1;
    sim.vehicle.turretCooldownSec = 0.09;
    sim.vehicle.ammoBoxCooldownSec = 0;
    entities.sync(sim, 1 / 60);

    expect(hmgPitch?.rotation.x).toBeCloseTo(-0.28, 4);
    expect(hmgBarrelL?.position.z).toBeCloseTo(0.78 - 0.85 * 0.14, 4);
    expect(hmgBarrelR?.position.z).toBeCloseTo(0.78 - 0.1 * 0.14, 4);
    // The flash sits at the end of the barrels, out along the aim line
    const hmgFlash = scene.getTransformNodeByName("maverick-turret-flash");
    const hmgFrom = hmgPitch?.getAbsolutePosition() ?? Vector3.Zero();
    const hmgOut = hmgFlash?.getAbsolutePosition().subtract(hmgFrom) ?? Vector3.Zero();
    expect(hmgOut.length()).toBeGreaterThan(1);
    expect(hmgOut.length()).toBeLessThan(2);
    expect(ammoBeaconMat?.alpha).toBeCloseTo(0.85, 2);

    sim.vehicle.ammoBoxCooldownSec = 18;
    entities.sync(sim, 1 / 60);
    expect(ammoBeaconMat?.alpha).toBeCloseTo(0.38, 2);

    // 3. Helipad Fortifications (.glb swaps): shock-coil, auto-turret (TurretHead), barbed-wire
    const shockSlot = sim.fortifications.find((f) => f.kind === "shock-coil");
    const turretSlot = sim.fortifications.find((f) => f.kind === "auto-turret");
    const wireSlot = sim.fortifications.find((f) => f.kind === "barbed-wire");
    expect(shockSlot).toBeDefined();
    expect(turretSlot).toBeDefined();
    expect(wireSlot).toBeDefined();

    if (shockSlot && turretSlot && wireSlot) {
      // Shock coil: old dome/collars/rails/ring fallbacks & materials disposed, 3 lightningTendrilProto arcs live
      expect(scene.getTransformNodeByName(`glb-fort-${shockSlot.id}_root`)?.parent?.name).toBe(
        `fort-built-${shockSlot.id}`,
      );
      expect(scene.getMeshByName(`fort-coil-dome-${shockSlot.id}`)).toBeNull();
      expect(scene.getMeshByName(`fort-coil-collars-${shockSlot.id}`)).toBeNull();
      expect(scene.getMeshByName(`fort-coil-rails-${shockSlot.id}`)).toBeNull();
      expect(scene.getMeshByName(`fort-coil-ring-${shockSlot.id}`)).toBeNull();
      expect(scene.getMaterialByName("fort-fb-coil-steel-mat")).toBeNull();
      for (let a = 0; a < 3; a += 1) {
        const arc = scene.getMeshByName(`fort-coil-arc-${shockSlot.id}-${String(a)}`);
        expect(arc?.getClassName()).toBe("InstancedMesh");
      }

      // Auto turret: TurretHead bound, fallbacks & materials disposed, swivels with glTF X-reflection (-localYaw)
      expect(scene.getTransformNodeByName(`glb-fort-${turretSlot.id}_root`)?.parent?.name).toBe(
        `fort-built-${turretSlot.id}`,
      );
      expect(scene.getMeshByName(`fort-turret-base-${turretSlot.id}`)).toBeNull();
      expect(scene.getMeshByName(`fort-turret-gun-${turretSlot.id}`)).toBeNull();
      expect(scene.getMeshByName(`fort-turret-sensor-${turretSlot.id}`)).toBeNull();
      expect(scene.getMaterialByName("fort-fb-turret-merged-mat")).toBeNull();
      const glbTurretHead = scene.getTransformNodeByName(`glb-fort-${turretSlot.id}_TurretHead`);
      const flashMountHead = scene.getTransformNodeByName(`fort-turret-head-${turretSlot.id}`);
      expect(glbTurretHead).not.toBeNull();
      expect(glbTurretHead?.rotationQuaternion).toBeNull();

      // Barbed wire: old frame & torus coils + fallback materials disposed
      expect(scene.getTransformNodeByName(`glb-fort-${wireSlot.id}_root`)?.parent?.name).toBe(
        `fort-built-${wireSlot.id}`,
      );
      expect(scene.getMeshByName(`fort-wire-frame-${wireSlot.id}`)).toBeNull();
      expect(scene.getMeshByName(`fort-wire-coils-${wireSlot.id}`)).toBeNull();
      expect(scene.getMaterialByName("fort-fb-wire-razor-mat")).toBeNull();

      // Build all 3 & verify far-fog culling (> 92m) then live sync near Helipad (auto-turret -localYaw, flashZ = 1.08, shock-coil arcs enabled)
      sim.triggerExtractionPhase();
      shockSlot.built = true;
      shockSlot.flashSec = 0.18;
      turretSlot.built = true;
      turretSlot.turretYaw = turretSlot.yaw + 0.65;
      turretSlot.flashSec = 0.12;
      wireSlot.built = true;
      sim.player.x = 0;
      sim.player.z = -50;
      entities.sync(sim, 1 / 60);
      expect(scene.getTransformNodeByName(`fort-built-${shockSlot.id}`)?.isEnabled()).toBe(false);
      expect(scene.getTransformNodeByName(`fort-built-${turretSlot.id}`)?.isEnabled()).toBe(false);
      expect(scene.getTransformNodeByName(`fort-built-${wireSlot.id}`)?.isEnabled()).toBe(false);

      sim.player.x = 0;
      sim.player.z = 56;
      entities.sync(sim, 1 / 60);
      expect(scene.getTransformNodeByName(`fort-built-${shockSlot.id}`)?.isEnabled()).toBe(true);
      expect(scene.getTransformNodeByName(`fort-built-${turretSlot.id}`)?.isEnabled()).toBe(true);
      expect(scene.getTransformNodeByName(`fort-built-${wireSlot.id}`)?.isEnabled()).toBe(true);

      expect(flashMountHead?.rotation.y).toBeCloseTo(0.65, 4);
      expect(glbTurretHead?.rotation.y).toBeCloseTo(-0.65, 4);
      expect(
        scene.getTransformNodeByName(`fort-turret-flash-${turretSlot.id}`)?.position.z,
      ).toBeCloseTo(1.08, 3);
      expect(scene.getMeshByName(`fort-coil-arc-${shockSlot.id}-0`)?.isEnabled()).toBe(true);

      // Warmup stages & cleans up fortifications cleanly
      entities.setShaderWarmupActive(true);
      expect(scene.getTransformNodeByName(`fort-built-${shockSlot.id}`)?.isEnabled()).toBe(true);
      entities.setShaderWarmupActive(false);
      expect(scene.getTransformNodeByName(`fort-built-${shockSlot.id}`)?.isEnabled()).toBe(false);

      // Zero-leak disposal
      entities.dispose();
      expect(scene.getTransformNodeByName("glb-maverick-hmg_root")).toBeNull();
      expect(scene.getTransformNodeByName("glb-maverick-ammo_root")).toBeNull();
      expect(scene.getTransformNodeByName(`glb-fort-${shockSlot.id}_root`)).toBeNull();
      expect(scene.getTransformNodeByName(`glb-fort-${turretSlot.id}_root`)).toBeNull();
      expect(scene.getTransformNodeByName(`glb-fort-${wireSlot.id}_root`)).toBeNull();
      expect(scene.getMeshByName("fort-holo-ready-proto")).toBeNull();
      expect(scene.getMeshByName("acid-puddle-bubble-proto")).toBeNull();
    } else {
      entities.dispose();
    }

    catalog.dispose();
    camera.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("batches explosion fire & smoke puffs into 2 zero-alloc ThinInstance camera-facing quad meshes (scaling on triple blasts, resetting to 0 on idle/worldRevision, and disposing cleanly)", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("exp-batch-cam", new Vector3(0, 2, -60), scene);
    scene.activeCamera = camera;
    const sim = new SludgeSquadSimulation("strike");
    const catalog = new ToxicModelCatalog(scene, { autoLoad: false });
    const entities = new ToxicEntitiesRenderer(scene, catalog);

    // Zero individual legacy explosion-fire-* or explosion-smoke-* planes exist
    expect(scene.getMeshByName("explosion-fire-0-0")).toBeNull();
    expect(scene.getMeshByName("explosion-smoke-0-0")).toBeNull();

    const fireBatch = scene.getMeshByName("explosion-fire-proto") as Mesh | null;
    const smokeBatch = scene.getMeshByName("explosion-smoke-proto") as Mesh | null;
    const fireMat = scene.getMaterialByName("explosion-fire-batch-mat") as StandardMaterial | null;
    const smokeMat = scene.getMaterialByName(
      "explosion-smoke-batch-mat",
    ) as StandardMaterial | null;
    expect(fireBatch).not.toBeNull();
    expect(smokeBatch).not.toBeNull();
    expect(fireBatch?.billboardMode).toBe(AbstractMesh.BILLBOARDMODE_NONE);
    expect(smokeBatch?.billboardMode).toBe(AbstractMesh.BILLBOARDMODE_NONE);
    expect(fireBatch?.getTotalVertices()).toBe(4); // one camera-facing quad
    expect(smokeBatch?.getTotalVertices()).toBe(4); // one camera-facing quad
    expect(fireBatch?.useVertexColors).toBe(true);
    expect(smokeBatch?.useVertexColors).toBe(true);
    expect(fireBatch?.isEnabled()).toBe(false);
    expect(smokeBatch?.isEnabled()).toBe(false);
    expect(fireMat?.disableLighting).toBe(true);
    expect(fireMat?.maxSimultaneousLights).toBe(0);
    expect(fireMat?.alphaMode).toBe(Constants.ALPHA_COMBINE);
    expect(fireMat?.isFrozen).toBe(true);
    expect(smokeMat?.disableLighting).toBe(true);
    expect(smokeMat?.maxSimultaneousLights).toBe(0);
    expect(smokeMat?.alphaMode).toBe(Constants.ALPHA_COMBINE);
    expect(smokeMat?.isFrozen).toBe(true);
    expect(entities.getExplosionBatchCounts()).toEqual({ fire: 0, smoke: 0 });

    // Triple simultaneous chain blasts -> 27 fire instances + 21 smoke instances across only 2 batched draw calls!
    sim.startMission("strike");
    sim.explosions.push(
      {
        id: 501,
        x: -4,
        y: 1.0,
        z: -42,
        radius: 7.5,
        colorHex: "#FF7A14",
        ttlSec: 1.15,
        maxTtlSec: 1.55,
      },
      {
        id: 502,
        x: 0,
        y: 1.0,
        z: -40,
        radius: 8.5,
        colorHex: "#FF4A1C",
        ttlSec: 1.1,
        maxTtlSec: 1.55,
      },
      {
        id: 503,
        x: 4,
        y: 1.0,
        z: -38,
        radius: 7.0,
        colorHex: "#FF8824",
        ttlSec: 1.05,
        maxTtlSec: 1.55,
      },
    );
    entities.sync(sim, 1 / 60);
    expect(fireBatch?.isEnabled()).toBe(true);
    expect(fireBatch?.thinInstanceCount).toBe(27);
    expect(smokeBatch?.isEnabled()).toBe(true);
    expect(smokeBatch?.thinInstanceCount).toBe(21);
    expect(entities.getExplosionBatchCounts()).toEqual({ fire: 27, smoke: 21 });

    // Idle (0 explosions) cleanly drops both batch counts back to 0 and disables meshes
    sim.explosions.length = 0;
    entities.sync(sim, 1 / 60);
    expect(fireBatch?.isEnabled()).toBe(false);
    expect(fireBatch?.thinInstanceCount).toBe(0);
    expect(smokeBatch?.isEnabled()).toBe(false);
    expect(smokeBatch?.thinInstanceCount).toBe(0);
    expect(entities.getExplosionBatchCounts()).toEqual({ fire: 0, smoke: 0 });

    // Shader warmup stages 1 fire + 1 smoke ThinInstance and tears back down to 0
    entities.setShaderWarmupActive(true);
    expect(fireBatch?.isEnabled()).toBe(true);
    expect(fireBatch?.thinInstanceCount).toBe(1);
    expect(smokeBatch?.isEnabled()).toBe(true);
    expect(smokeBatch?.thinInstanceCount).toBe(1);
    entities.setShaderWarmupActive(false);
    expect(fireBatch?.isEnabled()).toBe(false);
    expect(fireBatch?.thinInstanceCount).toBe(0);
    expect(smokeBatch?.isEnabled()).toBe(false);
    expect(smokeBatch?.thinInstanceCount).toBe(0);

    // worldRevision reset clears active explosion batches cleanly
    sim.explosions.push({
      id: 504,
      x: 0,
      y: 1.0,
      z: -42,
      radius: 8.0,
      colorHex: "#FF7A14",
      ttlSec: 1.15,
      maxTtlSec: 1.55,
    });
    entities.sync(sim, 1 / 60);
    expect(entities.getExplosionBatchCounts()).toEqual({ fire: 9, smoke: 7 });
    sim.worldRevision += 1;
    sim.explosions.length = 0;
    entities.sync(sim, 1 / 60);
    expect(entities.getExplosionBatchCounts()).toEqual({ fire: 0, smoke: 0 });
    expect(fireBatch?.isEnabled()).toBe(false);
    expect(smokeBatch?.isEnabled()).toBe(false);

    // Zero-leak disposal
    entities.dispose();
    expect(scene.getMeshByName("explosion-fire-proto")).toBeNull();
    expect(scene.getMeshByName("explosion-smoke-proto")).toBeNull();
    expect(scene.getMaterialByName("explosion-fire-batch-mat")).toBeNull();
    expect(scene.getMaterialByName("explosion-smoke-batch-mat")).toBeNull();

    catalog.dispose();
    camera.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("renders Goon crystal-brute rig (fallback & .glb), Slob Boss sludge-artillery VFX & heave posture, and 0-light Floodlight Generator volumetric beams with zero leaks", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("gp-render-cam", new Vector3(0, 2, -60), scene);
    scene.activeCamera = camera;
    const sim = new SludgeSquadSimulation("operator");
    const catalog = new ToxicModelCatalog(scene, {
      loader: createMockAssetLoader(),
      autoLoad: false,
    });
    const entities = new ToxicEntitiesRenderer(scene, catalog);
    const initialLightCount = scene.lights.length;

    // 1. Goon fallback rig (before .glb load): scaled 1.34x with glowing crystal crown cap
    sim.startMission("operator");
    sim.enemies = [
      {
        id: 901,
        kind: "goon",
        x: 0,
        y: sampleTerrainHeight(0, -48),
        z: -48,
        vx: 0,
        vz: 0,
        yaw: 0,
        hp: 420,
        maxHp: 420,
        radius: 0.92,
        height: 2.35,
        attackCooldownSec: 0,
        burnSec: 0,
        hitFlashSec: 0,
        walkPhase: 0.8,
        ragdollSec: 0,
        deathElapsedSec: 0,
        deathDurationSec: 0.52,
        deathStyle: "collapse",
        deathFallDir: -1,
        staggerSec: 0,
        staggerPitch: 0,
        staggerYaw: 0,
        headPopped: false,
        emergeSec: 0,
        emergeDurationSec: 0,
        attackAnimSec: 0,
        dismemberMask: 0,
        bossAttackKind: "goon-slam-windup",
        bossAttackTimerSec: 0.2,
        bossChargeDirX: 0,
        bossChargeDirZ: 1,
        alive: true,
        tankIntact: true,
        skunkBuffedSec: 0,
        snareTargetPlayer: false,
        stalkerTelegraphSec: 0,
        stalkerTargetX: 0,
        stalkerTargetY: 0,
        stalkerTargetZ: 0,
        clingingSlot: -1,
        climbingProgress: 0,
        steerBiasDir: 0,
        stuckSec: 0,
        charred: false,
      },
    ];
    entities.sync(sim, 1 / 60);
    expect(scene.getTransformNodeByName("zombie-slot-0")?.scaling.y).toBeCloseTo(1.34, 2);
    expect(scene.getMeshByName("zombie-goon-crown-0")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("goon-slam-ring-0")?.isEnabled()).toBe(true);

    // 2. Load all 41 models and hot-swap Goon + Floodlight Generator rigs
    await catalog.load().promise;
    entities.rebuildFromModels();

    // Goon .glb rig: CrystalCrown bound, arms raised overhead on goon-slam-windup, slam lunge on goon-slam-recover
    entities.sync(sim, 1 / 60);
    const goonRoot = scene.getTransformNodeByName("glb-zombie-goon-0_root");
    const goonBody = scene.getTransformNodeByName("glb-zombie-goon-0_BodyPivot");
    const goonCrown = scene.getTransformNodeByName("glb-zombie-goon-0_CrystalCrown");
    const goonArmL = scene.getTransformNodeByName("glb-zombie-goon-0_ArmL");
    const goonArmR = scene.getTransformNodeByName("glb-zombie-goon-0_ArmR");
    expect(goonRoot?.isEnabled()).toBe(true);
    expect(goonCrown).not.toBeNull();
    expect(goonCrown?.scaling.x ?? 0).toBeGreaterThan(1.05);
    expect(goonArmL?.rotation.x ?? 0).toBeLessThan(-1.5);
    expect(goonArmR?.rotation.x ?? 0).toBeLessThan(-1.5);
    expect(scene.getMeshByName("goon-slam-ring-0")?.isEnabled()).toBe(true);

    const goonEnemy = sim.enemies[0];
    if (goonEnemy) {
      goonEnemy.bossAttackKind = "goon-slam-recover";
      goonEnemy.bossAttackTimerSec = 0.5;
    }
    entities.sync(sim, 1 / 60);
    expect(goonBody?.rotation.x ?? 0).toBeGreaterThan(0.5);
    expect(scene.getMeshByName("goon-slam-ring-0")?.isEnabled()).toBe(true);

    // 3. Slob Boss sludge-artillery projectile pool + artillery-windup/recover heave posture
    sim.spawnSlobBossAt(0, 42);
    const boss = sim.enemies.find((e) => e.kind === "slob-boss");
    expect(boss).toBeDefined();
    if (boss) {
      boss.emergeSec = 0;
      boss.bossAttackKind = "artillery-windup";
      boss.bossAttackTimerSec = 0.25;
    }
    sim.projectiles.push(
      {
        id: 701,
        kind: "sludge-artillery",
        x: -2,
        y: 6.5,
        z: 36,
        vx: -1.5,
        vy: 3.2,
        vz: -9.5,
        ttlSec: 2.5,
        fromPlayer: false,
      },
      {
        id: 702,
        kind: "sludge-artillery",
        x: 0,
        y: 7.2,
        z: 35,
        vx: 0,
        vy: 3.4,
        vz: -10.0,
        ttlSec: 2.5,
        fromPlayer: false,
      },
      {
        id: 703,
        kind: "sludge-artillery",
        x: 2,
        y: 6.5,
        z: 36,
        vx: 1.5,
        vy: 3.2,
        vz: -9.5,
        ttlSec: 2.5,
        fromPlayer: false,
      },
    );
    entities.sync(sim, 1 / 60);

    const bossPivot = scene.getTransformNodeByName("slob-boss-pivot");
    expect(bossPivot?.rotation.x ?? 0).toBeLessThan(-0.3);
    expect(bossPivot?.position.y ?? 0).toBeGreaterThan(0.15);

    const artSlot0 = scene.getTransformNodeByName("proj-artillery-slot-0");
    const artSlot2 = scene.getTransformNodeByName("proj-artillery-slot-2");
    expect(artSlot0?.isEnabled()).toBe(true);
    expect(artSlot0?.position.y).toBeCloseTo(6.5, 2);
    expect(artSlot2?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("proj-artillery-core-0")).not.toBeNull();
    // A lit lump of sludge, not an unlit glowing ball
    const artCoreMat = scene.getMaterialByName("proj-artillery-core-mat");
    expect((artCoreMat as StandardMaterial | null)?.disableLighting).toBe(false);
    expect(scene.getMeshByName("fx-goo-batch")?.isEnabled()).toBe(true);

    if (boss) {
      boss.bossAttackKind = "artillery-recover";
      boss.bossAttackTimerSec = 0.6;
    }
    entities.sync(sim, 1 / 60);
    expect(bossPivot?.rotation.x ?? 0).toBeGreaterThan(0.2);

    // 4. Floodlight Generator Helipad fortification: fort-floodlight.glb + twin unlit volumetric cones + 12m ground ring + 0 extra Babylon lights!
    const floodlightSlot = sim.fortifications.find((f) => f.kind === "floodlight-generator");
    expect(floodlightSlot).toBeDefined();
    if (floodlightSlot) {
      expect(scene.getTransformNodeByName(`glb-fort-${floodlightSlot.id}_root`)?.parent?.name).toBe(
        `fort-built-${floodlightSlot.id}`,
      );
      // Procedural fallbacks & fallback materials disposed after fort-floodlight.glb swap
      expect(scene.getMeshByName(`fort-floodlight-gen-${floodlightSlot.id}`)).toBeNull();
      expect(scene.getMeshByName(`fort-floodlight-mast-${floodlightSlot.id}`)).toBeNull();
      expect(scene.getMaterialByName("fort-fb-floodlight-olive-mat")).toBeNull();
      expect(scene.getMaterialByName("fort-fb-floodlight-steel-mat")).toBeNull();
      expect(scene.getMaterialByName("fort-fb-floodlight-lens-mat")).toBeNull();

      sim.triggerExtractionPhase();
      floodlightSlot.built = true;
      sim.player.x = 0;
      sim.player.z = -50;
      entities.sync(sim, 1 / 60);
      expect(scene.getTransformNodeByName(`fort-built-${floodlightSlot.id}`)?.isEnabled()).toBe(
        false,
      );
      expect(scene.getMeshByName(`fort-floodlight-ground-${floodlightSlot.id}`)?.isEnabled()).toBe(
        false,
      );

      sim.player.x = 0;
      sim.player.z = 56;
      entities.sync(sim, 1 / 60);

      const cone0 = scene.getMeshByName(`fort-floodlight-cone-${floodlightSlot.id}-0`);
      const cone1 = scene.getMeshByName(`fort-floodlight-cone-${floodlightSlot.id}-1`);
      const innerCone0 = scene.getMeshByName(`fort-floodlight-cone-inner-${floodlightSlot.id}-0`);
      const innerCone1 = scene.getMeshByName(`fort-floodlight-cone-inner-${floodlightSlot.id}-1`);
      const groundHalo = scene.getMeshByName(`fort-floodlight-ground-${floodlightSlot.id}`);
      const coneMat = scene.getMaterialByName(
        `fort-floodlight-cone-mat-${floodlightSlot.id}`,
      ) as StandardMaterial | null;
      const coneInnerMat = scene.getMaterialByName(
        `fort-floodlight-cone-inner-mat-${floodlightSlot.id}`,
      ) as StandardMaterial | null;
      const groundMat = scene.getMaterialByName(
        `fort-floodlight-ground-mat-${floodlightSlot.id}`,
      ) as StandardMaterial | null;

      expect(scene.getTransformNodeByName(`fort-built-${floodlightSlot.id}`)?.isEnabled()).toBe(
        true,
      );
      expect(cone0).not.toBeNull();
      expect(cone1).not.toBeNull();
      expect(innerCone0).not.toBeNull();
      expect(innerCone1).not.toBeNull();
      expect(groundHalo).not.toBeNull();
      expect(groundHalo?.isEnabled()).toBe(true);
      // Ground pool is parented to unrotated entitiesRoot so terrain-normal quaternion is never double-rotated by slot.yaw
      expect(groundHalo?.parent?.name).toBe("toxic-entities-root");
      if (groundHalo) {
        groundHalo.computeWorldMatrix(true);
        const worldUp = Vector3.TransformNormal(Vector3.Up(), groundHalo.getWorldMatrix());
        const expectedNormal = { x: 0, y: 1, z: 0 };
        sampleTerrainNormal(floodlightSlot.x, floodlightSlot.z, expectedNormal);
        expect(worldUp.x).toBeCloseTo(expectedNormal.x, 3);
        expect(worldUp.y).toBeCloseTo(expectedNormal.y, 3);
        expect(worldUp.z).toBeCloseTo(expectedNormal.z, 3);
      }
      expect(coneMat?.disableLighting).toBe(true);
      expect(coneMat?.maxSimultaneousLights).toBe(0);
      expect(coneMat?.alphaMode).toBe(Constants.ALPHA_ADD);
      expect(coneMat?.alpha ?? 0).toBeGreaterThanOrEqual(0.22);
      expect(coneInnerMat?.disableLighting).toBe(true);
      expect(coneInnerMat?.maxSimultaneousLights).toBe(0);
      expect(coneInnerMat?.alphaMode).toBe(Constants.ALPHA_ADD);
      expect(coneInnerMat?.alpha ?? 0).toBeGreaterThanOrEqual(0.24);
      expect(groundMat?.disableLighting).toBe(true);
      expect(groundMat?.maxSimultaneousLights).toBe(0);
      expect(groundMat?.alphaMode).toBe(Constants.ALPHA_ADD);
      expect(groundMat?.alpha ?? 0).toBeGreaterThanOrEqual(0.27);
      // Strictly ZERO Babylon lights added to the scene!
      expect(scene.lights.length).toBe(initialLightCount);

      // Returning to Hub hides the unparented ground pool cleanly
      sim.enterHub();
      entities.sync(sim, 1 / 60);
      expect(groundHalo?.isEnabled()).toBe(false);
    }

    // 5. Zero-leak disposal
    entities.dispose();
    expect(scene.getTransformNodeByName("glb-zombie-goon-0_root")).toBeNull();
    expect(scene.getMeshByName("goon-slam-ring-0")).toBeNull();
    expect(scene.getTransformNodeByName("proj-artillery-slot-0")).toBeNull();
    expect(scene.getMaterialByName("proj-artillery-core-mat")).toBeNull();
    if (floodlightSlot) {
      expect(scene.getTransformNodeByName(`glb-fort-${floodlightSlot.id}_root`)).toBeNull();
      expect(scene.getMeshByName(`fort-floodlight-cone-${floodlightSlot.id}-0`)).toBeNull();
      expect(scene.getMeshByName(`fort-floodlight-cone-inner-${floodlightSlot.id}-0`)).toBeNull();
      expect(scene.getMeshByName(`fort-floodlight-ground-${floodlightSlot.id}`)).toBeNull();
    }

    catalog.dispose();
    camera.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("keeps goon-slam-ring-0 live for warmup and Goon slams after zombie .glb models load and fallbacks are disposed", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("goon-ring-cam", new Vector3(0, 2, -60), scene);
    scene.activeCamera = camera;
    const sim = new SludgeSquadSimulation("operator");
    const catalog = new ToxicModelCatalog(scene, {
      loader: createMockAssetLoader(),
      autoLoad: false,
    });
    const entities = new ToxicEntitiesRenderer(scene, catalog);

    // Load all 41 models & swap to .glb pools BEFORE any Goon slam occurs (triggers disposeZombieFallbacks())
    await catalog.load().promise;
    entities.rebuildFromModels();
    expect(scene.getTransformNodeByName("zombie-slot-0")).toBeNull();

    const slamRing = scene.getMeshByName("goon-slam-ring-0");
    expect(slamRing).not.toBeNull();
    expect(slamRing?.isEnabled()).toBe(false);

    // Stage 5 shader warmup activates and then cleanly resets goon-slam-ring-0 even after fallback disposal
    entities.setShaderWarmupActive(true);
    expect(slamRing?.isEnabled()).toBe(true);
    entities.setShaderWarmupActive(false);
    expect(slamRing?.isEnabled()).toBe(false);

    // Spawn an idle Goon after .glb swap -> ring stays disabled until slam windup
    sim.startMission("operator");
    sim.enemies = [
      {
        id: 951,
        kind: "goon",
        x: 6,
        y: sampleTerrainHeight(6, -34),
        z: -34,
        vx: 0,
        vz: 0,
        yaw: 0,
        hp: 420,
        maxHp: 420,
        radius: 0.92,
        height: 2.35,
        attackCooldownSec: 0,
        burnSec: 0,
        hitFlashSec: 0,
        walkPhase: 0,
        ragdollSec: 0,
        deathElapsedSec: 0,
        deathDurationSec: 0.52,
        deathStyle: "collapse",
        deathFallDir: -1,
        staggerSec: 0,
        staggerPitch: 0,
        staggerYaw: 0,
        headPopped: false,
        emergeSec: 0,
        emergeDurationSec: 0,
        attackAnimSec: 0,
        dismemberMask: 0,
        bossAttackKind: "none",
        bossAttackTimerSec: 0,
        bossChargeDirX: 0,
        bossChargeDirZ: 1,
        alive: true,
        tankIntact: true,
        skunkBuffedSec: 0,
        snareTargetPlayer: false,
        stalkerTelegraphSec: 0,
        stalkerTargetX: 0,
        stalkerTargetY: 0,
        stalkerTargetZ: 0,
        clingingSlot: -1,
        climbingProgress: 0,
        steerBiasDir: 0,
        stuckSec: 0,
        charred: false,
      },
    ];
    entities.sync(sim, 1 / 60);
    expect(slamRing?.isEnabled()).toBe(false);

    // Transition to goon-slam-windup -> goon-slam-ring-0 transitions false -> true at Goon coordinates
    const goon = sim.enemies[0];
    expect(goon).toBeDefined();
    if (goon) {
      goon.bossAttackKind = "goon-slam-windup";
      goon.bossAttackTimerSec = 0.36;
    }
    entities.sync(sim, 1 / 60);
    expect(slamRing?.isEnabled()).toBe(true);
    expect(slamRing?.position.x).toBeCloseTo(6, 2);
    expect(slamRing?.position.z).toBeCloseTo(-34, 2);

    // Transition to goon-slam-recover -> shockwave stays enabled and expands
    if (goon) {
      goon.bossAttackKind = "goon-slam-recover";
      goon.bossAttackTimerSec = 0.25;
    }
    entities.sync(sim, 1 / 60);
    expect(slamRing?.isEnabled()).toBe(true);

    // Return to idle -> ring disables cleanly
    if (goon) {
      goon.bossAttackKind = "none";
      goon.bossAttackTimerSec = 0;
    }
    entities.sync(sim, 1 / 60);
    expect(slamRing?.isEnabled()).toBe(false);

    entities.dispose();
    expect(scene.getMeshByName("goon-slam-ring-0")).toBeNull();
    catalog.dispose();
    camera.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("preserves lit PBR normal maps with 4x anisotropy while disposing orphaned metallic/ambient/unlit-bump textures and keeping landmark-church hero PBR", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    interface ContainerTexRecord {
      readonly container: AssetContainer;
      readonly albedoTex: BaseTexture;
      readonly emissiveTex: BaseTexture;
      readonly bumpTex: BaseTexture;
      readonly unlitOrphanBumpTex: BaseTexture;
      readonly metallicTex: BaseTexture;
      readonly ambientTex: BaseTexture;
      readonly sharedTex: BaseTexture;
      readonly albedoDispose: ReturnType<typeof vi.spyOn>;
      readonly emissiveDispose: ReturnType<typeof vi.spyOn>;
      readonly bumpDispose: ReturnType<typeof vi.spyOn>;
      readonly unlitOrphanBumpDispose: ReturnType<typeof vi.spyOn>;
      readonly metallicDispose: ReturnType<typeof vi.spyOn>;
      readonly ambientDispose: ReturnType<typeof vi.spyOn>;
      readonly sharedDispose: ReturnType<typeof vi.spyOn>;
    }

    const recordsBySource = new Map<string, ContainerTexRecord>();
    const mockLoader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
      const srcStr = typeof source === "string" ? source : "buf";
      const albedoTex = new BaseTexture(targetScene);
      const emissiveTex = new BaseTexture(targetScene);
      const bumpTex = new BaseTexture(targetScene);
      const unlitOrphanBumpTex = new BaseTexture(targetScene);
      const metallicTex = new BaseTexture(targetScene);
      const ambientTex = new BaseTexture(targetScene);
      const sharedTex = new BaseTexture(targetScene);

      const albedoDispose = vi.spyOn(albedoTex, "dispose");
      const emissiveDispose = vi.spyOn(emissiveTex, "dispose");
      const bumpDispose = vi.spyOn(bumpTex, "dispose");
      const unlitOrphanBumpDispose = vi.spyOn(unlitOrphanBumpTex, "dispose");
      const metallicDispose = vi.spyOn(metallicTex, "dispose");
      const ambientDispose = vi.spyOn(ambientTex, "dispose");
      const sharedDispose = vi.spyOn(sharedTex, "dispose");

      const pbrMat = new PBRMaterial("textured-pbr", targetScene);
      pbrMat.albedoTexture = albedoTex;
      pbrMat.emissiveTexture = emissiveTex;
      pbrMat.bumpTexture = bumpTex;
      pbrMat.metallicTexture = metallicTex;
      pbrMat.ambientTexture = ambientTex;

      const unlitPbrMat = new PBRMaterial("unlit-pbr", targetScene);
      unlitPbrMat.unlit = true;
      unlitPbrMat.albedoColor = Color3.FromHexString("#32FF88");
      unlitPbrMat.bumpTexture = unlitOrphanBumpTex;

      const survivingStdMat = new StandardMaterial("surviving-std", targetScene);
      survivingStdMat.diffuseTexture = sharedTex;

      const mesh = new Mesh("textured-mesh", targetScene);
      mesh.material = pbrMat;
      const unlitMesh = new Mesh("unlit-mesh", targetScene);
      unlitMesh.material = unlitPbrMat;
      const stdMesh = new Mesh("std-mesh", targetScene);
      stdMesh.material = survivingStdMat;

      const container = {
        materials: [pbrMat, unlitPbrMat, survivingStdMat],
        meshes: [mesh, unlitMesh, stdMesh],
        textures: [
          albedoTex,
          emissiveTex,
          bumpTex,
          unlitOrphanBumpTex,
          metallicTex,
          ambientTex,
          sharedTex,
        ],
        instantiateModelsToScene: () => ({
          rootNodes: [],
          animationGroups: [],
          dispose: () => {},
        }),
        dispose: () => {
          mesh.dispose();
          unlitMesh.dispose();
          stdMesh.dispose();
          for (const mat of container.materials) {
            mat.dispose(false, false);
          }
          for (const tex of container.textures) {
            tex.dispose();
          }
        },
      } as unknown as AssetContainer;

      recordsBySource.set(srcStr, {
        container,
        albedoTex,
        emissiveTex,
        bumpTex,
        unlitOrphanBumpTex,
        metallicTex,
        ambientTex,
        sharedTex,
        albedoDispose,
        emissiveDispose,
        bumpDispose,
        unlitOrphanBumpDispose,
        metallicDispose,
        ambientDispose,
        sharedDispose,
      });
      return Promise.resolve(container);
    });

    const catalog = new ToxicModelCatalog(scene, { loader: mockLoader, autoLoad: false });
    await catalog.load().promise;

    const propSpec = catalog.getSpec("jersey-barrier")?.asset;
    const zombieRec = propSpec ? recordsBySource.get(propSpec.url) : undefined;
    expect(zombieRec).toBeDefined();
    if (zombieRec) {
      // Orphaned metallic/ambient/unlit-bump maps are disposed immediately and removed from container.textures
      expect(zombieRec.metallicDispose).toHaveBeenCalledOnce();
      expect(zombieRec.ambientDispose).toHaveBeenCalledOnce();
      expect(zombieRec.unlitOrphanBumpDispose).toHaveBeenCalledOnce();

      // Lit converted materials preserve diffuse, emissive, AND bump/normal maps!
      expect(zombieRec.albedoDispose).not.toHaveBeenCalled();
      expect(zombieRec.emissiveDispose).not.toHaveBeenCalled();
      expect(zombieRec.bumpDispose).not.toHaveBeenCalled();
      expect(zombieRec.sharedDispose).not.toHaveBeenCalled();

      expect(zombieRec.container.textures).toHaveLength(4);
      expect(zombieRec.container.textures).toContain(zombieRec.albedoTex);
      expect(zombieRec.container.textures).toContain(zombieRec.emissiveTex);
      expect(zombieRec.container.textures).toContain(zombieRec.bumpTex);
      expect(zombieRec.container.textures).toContain(zombieRec.sharedTex);
      expect(zombieRec.container.textures).not.toContain(zombieRec.unlitOrphanBumpTex);
      expect(zombieRec.container.textures).not.toContain(zombieRec.metallicTex);
      expect(zombieRec.container.textures).not.toContain(zombieRec.ambientTex);

      const convertedLit = zombieRec.container.materials[0] as StandardMaterial;
      expect(convertedLit).toBeInstanceOf(StandardMaterial);
      expect(convertedLit.diffuseTexture).toBe(zombieRec.albedoTex);
      expect(convertedLit.diffuseTexture?.anisotropicFilteringLevel).toBe(4);
      expect(convertedLit.emissiveTexture).toBe(zombieRec.emissiveTex);
      expect(convertedLit.bumpTexture).toBe(zombieRec.bumpTex);
      expect(convertedLit.bumpTexture?.anisotropicFilteringLevel).toBe(4);
      expect(convertedLit.bumpTexture?.level).toBeCloseTo(0.85, 2);
      expect(convertedLit.maxSimultaneousLights).toBe(2);

      const convertedUnlit = zombieRec.container.materials[1] as StandardMaterial;
      expect(convertedUnlit).toBeInstanceOf(StandardMaterial);
      expect(convertedUnlit.disableLighting).toBe(true);
      expect(convertedUnlit.bumpTexture).toBeNull();
      expect(convertedUnlit.maxSimultaneousLights).toBe(0);
      expect(convertedUnlit.isFrozen).toBe(true);
    }

    // All 16 Hunyuan3D organic PBR models keep native PBRMaterial & every texture (albedo/bump/metallic/ambient) with anisotropy=4
    for (const organicId of NATIVE_PBR_ORGANIC_IDS) {
      const heroSpec = catalog.getSpec(organicId)?.asset;
      const heroRec = heroSpec ? recordsBySource.get(heroSpec.url) : undefined;
      expect(heroRec).toBeDefined();
      if (heroRec) {
        expect(heroRec.bumpDispose).not.toHaveBeenCalled();
        expect(heroRec.metallicDispose).not.toHaveBeenCalled();
        expect(heroRec.ambientDispose).not.toHaveBeenCalled();
        expect(heroRec.container.textures).toHaveLength(7);
        const pbr = heroRec.container.materials[0] as PBRMaterial;
        expect(pbr).toBeInstanceOf(PBRMaterial);
        expect(pbr.albedoTexture?.anisotropicFilteringLevel).toBe(4);
        expect(pbr.bumpTexture?.anisotropicFilteringLevel).toBe(4);
        expect(pbr.metallicTexture?.anisotropicFilteringLevel).toBe(4);
        expect(pbr.ambientTexture?.anisotropicFilteringLevel).toBe(4);
        expect(pbr.maxSimultaneousLights).toBeLessThanOrEqual(4);
      }
    }

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("keeps blast-scorch-decal-mat emissiveColor black with scorchTex (zero beige washout) and caps unlit entity materials to 0 lights", () => {
    const originalDocument = Reflect.get(globalThis, "document") as Document | undefined;
    const noop = (): void => {};
    const fakeGradient = { addColorStop: noop };
    const createMock2dCanvas = (): HTMLCanvasElement => {
      const canvas = {
        width: 256,
        height: 256,
        style: {},
        addEventListener: noop,
        removeEventListener: noop,
        getContext: (kind: string) => {
          if (kind !== "2d") {
            return null;
          }
          return new Proxy<Record<string, unknown>>(
            {},
            {
              get: (_target, prop) => {
                if (prop === "getImageData") {
                  return (_x: number, _y: number, w: number, h: number) => ({
                    width: w,
                    height: h,
                    data: new Uint8ClampedArray(w * h * 4),
                  });
                }
                if (prop === "createLinearGradient" || prop === "createRadialGradient") {
                  return () => fakeGradient;
                }
                return noop;
              },
            },
          );
        },
      };
      return canvas as unknown as HTMLCanvasElement;
    };

    Object.defineProperty(globalThis, "document", {
      configurable: true,
      writable: true,
      value: {
        addEventListener: noop,
        removeEventListener: noop,
        createElement: (tag: string) =>
          tag.toLowerCase() === "canvas" ? createMock2dCanvas() : {},
      },
    });

    const engine = new NullEngine({
      renderWidth: 256,
      renderHeight: 256,
      textureSize: 256,
      deterministicLockstep: false,
      lockstepMaxSteps: 4,
      renderingCanvas: createMock2dCanvas(),
    });
    const scene = new Scene(engine);
    try {
      const catalog = new ToxicModelCatalog(scene, { autoLoad: false });
      const entities = new ToxicEntitiesRenderer(scene, catalog);

      const scorchMat = scene.getMaterialByName(
        "blast-scorch-decal-mat",
      ) as StandardMaterial | null;
      expect(scorchMat).not.toBeNull();
      expect(scorchMat?.isFrozen).toBe(true);
      expect(scorchMat?.diffuseTexture).not.toBeNull();
      expect(scorchMat?.emissiveTexture).not.toBeNull();
      expect(scorchMat?.emissiveColor.r).toBe(0);
      expect(scorchMat?.emissiveColor.g).toBe(0);
      expect(scorchMat?.emissiveColor.b).toBe(0);

      for (const unlitName of [
        "contact-shadow-mat",
        "acid-puddle-mat",
        "proj-fireball-core-mat",
        "proj-fireball-shell-inner-mat",
        "proj-fireball-shell-outer-mat",
        "proj-fireball-ring-mat",
        "tracer-mat-#FFD166",
      ]) {
        const mat = scene.getMaterialByName(unlitName) as StandardMaterial | null;
        expect(mat).not.toBeNull();
        expect(mat?.disableLighting).toBe(true);
        expect(mat?.maxSimultaneousLights).toBe(0);
        expect(mat?.isFrozen).toBe(true);
      }

      entities.dispose();
      catalog.dispose();
    } finally {
      scene.dispose();
      engine.dispose();
      if (originalDocument === undefined) {
        Reflect.deleteProperty(globalThis, "document");
      } else {
        Object.defineProperty(globalThis, "document", {
          configurable: true,
          writable: true,
          value: originalDocument,
        });
      }
    }
  });

  it("renders reflective wet mud puddles, Outpost Hub clutter & Leon NPC (npc-leon.glb), animated 3-bot Squadmates, Sludge Seed, 3D cyan Ping beam, #19B8FF Fort Holograms + damage wear, and 3 Roamer cloth variants with zero leaks on dispose", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("v2-v9-cam", new Vector3(0, 2, -74), scene);
    scene.activeCamera = camera;
    const sim = new SludgeSquadSimulation("strike");
    const catalog = new ToxicModelCatalog(scene, {
      loader: createMockAssetLoader(),
      autoLoad: false,
    });
    const world = new ToxicWorldRenderer(scene, sim.world, catalog);
    const entities = new ToxicEntitiesRenderer(scene, catalog);

    // V2: Physical PBR wet mud puddles (roughness 0.14, dark obsidian tint) & sludge wired cleanly with 0 extra lights + Outpost Hub clutter
    expect(world.getActiveLightCount()).toBeLessThanOrEqual(4);
    const puddleMat = scene.getMaterialByName("toxic-mud-puddle-mat") as PBRMaterial | null;
    const mudSludgeMat = scene.getMaterialByName("toxic-mud-sludge-mat") as StandardMaterial | null;
    expect(puddleMat).toBeInstanceOf(PBRMaterial);
    expect(puddleMat?.isFrozen).toBe(true);
    expect(puddleMat?.maxSimultaneousLights).toBe(2);
    expect(puddleMat?.roughness).toBeCloseTo(0.14, 2);
    expect(puddleMat?.metallic).toBe(0);
    expect(mudSludgeMat).not.toBeNull();
    expect(mudSludgeMat?.reflectionTexture).toBeNull();
    expect(scene.getMeshByName("hub-clutter-tarp")).not.toBeNull();
    expect(scene.getMeshByName("hub-clutter-tarp")?.isWorldMatrixFrozen).toBe(true);

    // Leon NPC starts with procedural fallbacks in Hub before npc-leon.glb loads
    expect(scene.getMeshByName("fb-leon-body")).not.toBeNull();
    expect(scene.getTransformNodeByName("hub-leon-npc-root")).not.toBeNull();
    world.sync(sim);
    expect(scene.getTransformNodeByName("hub-leon-npc-root")?.isEnabled()).toBe(true);

    // Load all 41 models & hot-swap Leon NPC, 4 Commando rigs, and 3-tint Roamer pool
    await catalog.load().promise;
    world.rebuildFromModels();
    entities.rebuildHeroModels();
    entities.buildZombieModelPoolForKind("roamer");
    entities.buildZombieModelPoolForKind("sprinter");
    entities.buildZombieModelPoolForKind("nuker");
    entities.buildZombieModelPoolForKind("spitter");
    entities.buildZombieModelPoolForKind("goon");
    entities.buildZombieModelPoolForKind("skunk");
    entities.buildZombieModelPoolForKind("snare");
    entities.buildZombieModelPoolForKind("stalker");
    entities.finalizeZombieModelPools();

    // Leon NPC swapped cleanly to npc-leon.glb and disposed procedural fallbacks
    expect(scene.getMeshByName("fb-leon-body")).toBeNull();
    expect(scene.getMaterialByName("fb-leon-coat-mat")).toBeNull();
    const leonRoot = scene.getTransformNodeByName("glb-npc-leon_root");
    const leonHead = scene.getTransformNodeByName("glb-npc-leon_Head");
    expect(leonRoot).not.toBeNull();
    expect(leonHead).not.toBeNull();
    expect(leonHead?.rotationQuaternion).toBeNull();

    sim.visualTimeSec = 1.2;
    world.sync(sim);
    expect(Math.abs(leonHead?.rotation.y ?? 0)).toBeGreaterThan(0.01);

    // Start mission as Strike (Walter): 3 AI bot squadmates should be Ruby, Astrid, Cato
    sim.startMission("strike");
    world.sync(sim);
    // Leon NPC hides cleanly outside Hub mode
    expect(scene.getTransformNodeByName("hub-leon-npc-root")?.isEnabled()).toBe(false);

    // V3: Squadmates locomotion, firing muzzle flash, downed pose + cyan ring, revive beam & vehicle riding
    expect(sim.squadmates).toHaveLength(3);
    const mate0 = sim.squadmates[0];
    const mate1 = sim.squadmates[1];
    const mate2 = sim.squadmates[2];
    if (mate0 && mate1 && mate2) {
      mate0.walkPhase = 1.1;
      mate0.fireFlashSec = 0.08;
      mate1.downed = true;
      mate2.revivingTarget = 1;
      entities.sync(sim, 1 / 60);

      expect(scene.getTransformNodeByName("squadmate-root-0")?.isEnabled()).toBe(true);
      expect(scene.getTransformNodeByName("squadmate-flash-0")?.isEnabled()).toBe(true);
      expect(scene.getMeshByName("squadmate-downed-ring-1")?.isEnabled()).toBe(true);
      expect(scene.getMeshByName("squadmate-revive-beam-2")?.isEnabled()).toBe(true);
      expect(scene.getTransformNodeByName(`glb-${mate0.modelId}_root`)?.isEnabled()).toBe(true);
      expect(scene.getTransformNodeByName("glb-commando-walter_root")?.isEnabled()).toBe(false);
      // Downed commando lowers cleanly onto terrainY & squadmate fallback materials are freed once all 4 .glbs load
      expect(scene.getTransformNodeByName(`glb-${mate1.modelId}_root`)?.position.y).toBeCloseTo(
        -0.64,
        2,
      );
      expect(scene.getMaterialByName("squad-fb-suit-mat")).toBeNull();

      // Reviving downed player aims slim cyan tether below & ahead of 0.55m downed camera eye (zero lens clip!)
      mate2.x = sim.player.x + 2.0;
      mate2.z = sim.player.z;
      mate2.y = sim.player.y;
      mate2.walkPhase = 0;
      mate2.revivingTarget = "player";
      entities.sync(sim, 1 / 60);
      const reviveBeam2 = scene.getMeshByName("squadmate-revive-beam-2");
      expect(reviveBeam2?.isEnabled()).toBe(true);
      expect(reviveBeam2?.scaling.x ?? 99).toBeLessThan(0.06);
      // Midpoint between (player.x + 2.0) and (player.x + 0.55) is player.x + 1.275
      expect(reviveBeam2?.position.x ?? 0).toBeCloseTo(sim.player.x + 1.275, 2);
      // Midpoint between (player.y + 0.88) and (player.y + 0.14) is player.y + 0.51
      expect(reviveBeam2?.position.y ?? 0).toBeCloseTo(sim.player.y + 0.51, 2);

      // Riding Maverick places bots at seated vehicle offsets
      mate0.inVehicle = true;
      mate1.downed = false;
      mate1.inVehicle = true;
      mate2.revivingTarget = "none";
      mate2.inVehicle = true;
      entities.sync(sim, 1 / 60);
      const seat0Root = scene.getTransformNodeByName("squadmate-root-0");
      expect(seat0Root?.position.y ?? 0).toBeGreaterThan(sim.vehicle.y + 0.5);
      expect(scene.getMeshByName("squadmate-downed-ring-1")?.isEnabled()).toBe(false);
      expect(scene.getTransformNodeByName(`glb-${mate1.modelId}_root`)?.position.y).toBeCloseTo(
        0,
        2,
      );
    }

    // V3: Valley collectible blue Sludge Seed (distance-culled > 65m, instanced motes, hidden when collected)
    const seedRoot = scene.getTransformNodeByName("sludge-seed-root");
    expect(seedRoot).not.toBeNull();
    expect(scene.getMeshByName("sludge-seed-mote-0")?.getClassName()).toBe("InstancedMesh");
    // At south ramp (~71m from valley seed) Sludge Seed is distance-culled
    expect(seedRoot?.isEnabled()).toBe(false);
    sim.player.inVehicle = false;
    sim.player.x = sim.sludgeSeed.x;
    sim.player.z = sim.sludgeSeed.z - 20;
    entities.sync(sim, 1 / 60);
    expect(seedRoot?.isEnabled()).toBe(true);
    sim.sludgeSeed.collected = true;
    entities.sync(sim, 1 / 60);
    expect(seedRoot?.isEnabled()).toBe(false);

    // V3: 3D Vertical Electric-Cyan #19B8FF Tactical Ping Beam (0 lights, unlit)
    const pingRoot = scene.getTransformNodeByName("tactical-ping-root");
    const pingSpireMat = scene.getMaterialByName("ping-beam-spire-mat") as StandardMaterial | null;
    expect(pingRoot).not.toBeNull();
    expect(pingRoot?.isEnabled()).toBe(false);
    expect(pingSpireMat?.disableLighting).toBe(true);
    expect(pingSpireMat?.maxSimultaneousLights).toBe(0);
    sim.triggerPingAtAim();
    entities.sync(sim, 1 / 60);
    expect(pingRoot?.isEnabled()).toBe(true);
    sim.activePing = null;
    entities.sync(sim, 1 / 60);
    expect(pingRoot?.isEnabled()).toBe(false);

    // V9: Crisp ALPHA_COMBINE Electric-cyan #19B8FF 3D Fortification Holograms, Distance Culling, Instancing & Damage Wear
    const fortHoloBodyMat = scene.getMaterialByName(
      "fort-holo-cyan-body-mat",
    ) as StandardMaterial | null;
    const fortHoloWireMat = scene.getMaterialByName(
      "fort-holo-cyan-wire-mat",
    ) as StandardMaterial | null;
    expect(fortHoloBodyMat?.disableLighting).toBe(true);
    expect(fortHoloBodyMat?.maxSimultaneousLights).toBe(0);
    expect(fortHoloBodyMat?.alphaMode).toBe(Constants.ALPHA_COMBINE);
    expect(fortHoloBodyMat?.alpha ?? 1).toBeLessThanOrEqual(0.24);
    expect(fortHoloWireMat?.wireframe).toBe(true);
    expect(fortHoloWireMat?.maxSimultaneousLights).toBe(0);
    expect(fortHoloWireMat?.alphaMode).toBe(Constants.ALPHA_COMBINE);
    expect(fortHoloWireMat?.alpha ?? 1).toBeLessThanOrEqual(0.6);

    const fort0 = sim.fortifications[0];
    expect(fort0).toBeDefined();
    if (fort0) {
      fort0.built = false;
      // Beyond 58m from Helipad, unbuilt fort holograms are distance-culled
      sim.player.x = fort0.x;
      sim.player.z = fort0.z - 80;
      entities.sync(sim, 1 / 60);
      expect(scene.getTransformNodeByName(`fort-holo-${fort0.id}`)?.isEnabled()).toBe(false);

      // Within 58m of Helipad, instanced electric-cyan holograms & cost badge enable cleanly
      sim.player.x = fort0.x;
      sim.player.z = fort0.z - 25;
      entities.sync(sim, 1 / 60);
      expect(scene.getTransformNodeByName(`fort-holo-${fort0.id}`)?.isEnabled()).toBe(true);
      expect(scene.getMeshByName(`fort-holo-3d-${fort0.id}`)?.getClassName()).toBe("InstancedMesh");
      expect(scene.getMeshByName(`fort-holo-wire-${fort0.id}`)?.getClassName()).toBe(
        "InstancedMesh",
      );
      expect(scene.getMeshByName(`fort-holo-cost-${fort0.id}`)?.getClassName()).toBe(
        "InstancedMesh",
      );

      // Healthy built fort hides damage smoke & is distance-culled beyond 92m
      fort0.built = true;
      fort0.hp = fort0.maxHp;
      sim.player.x = fort0.x;
      sim.player.z = fort0.z - 110;
      entities.sync(sim, 1 / 60);
      expect(scene.getTransformNodeByName(`fort-built-${fort0.id}`)?.isEnabled()).toBe(false);

      sim.player.x = fort0.x;
      sim.player.z = fort0.z - 25;
      entities.sync(sim, 1 / 60);
      expect(scene.getTransformNodeByName(`fort-built-${fort0.id}`)?.isEnabled()).toBe(true);
      expect(scene.getMeshByName(`fort-dmg-smoke-${fort0.id}`)?.isEnabled()).toBe(false);

      // Below 65% HP activates progressive damage wear smoke & sparks
      fort0.hp = Math.floor(fort0.maxHp * 0.3);
      entities.sync(sim, 1 / 60);
      expect(scene.getMeshByName(`fort-dmg-smoke-${fort0.id}`)?.isEnabled()).toBe(true);

      // At 0 HP fort goes offline/breached and shows cyan hologram for rebuild
      fort0.hp = 0;
      entities.sync(sim, 1 / 60);
      expect(scene.getTransformNodeByName(`fort-built-${fort0.id}`)?.isEnabled()).toBe(false);
      expect(scene.getTransformNodeByName(`fort-holo-${fort0.id}`)?.isEnabled()).toBe(true);
    }

    // P1-B: Far non-boss zombies (> 92m behind storm fog) are distance-culled while active Slob Boss stays enabled
    sim.player.inVehicle = false;
    sim.player.x = 0;
    sim.player.z = -60;
    sim.enemies = [];
    sim.spawnHordeAround(0, 62, 1, false);
    const farZombie = sim.enemies[0];
    if (farZombie) {
      farZombie.x = 0;
      farZombie.z = 62; // 122m away (> 92m)
      farZombie.alive = true;
    }
    sim.spawnSlobBossAt(0, 65); // 125m away — boss must NEVER be culled
    entities.sync(sim, 1 / 60);
    const farKind = farZombie?.kind ?? "roamer";
    expect(scene.getTransformNodeByName(`glb-zombie-${farKind}-0_root`)?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("slob-boss-root")?.isEnabled()).toBe(true);
    if (farZombie) {
      farZombie.z = -20; // 40m away (<= 92m) — re-enables cleanly
    }
    entities.sync(sim, 1 / 60);
    expect(scene.getTransformNodeByName(`glb-zombie-${farKind}-0_root`)?.isEnabled()).toBe(true);

    // V6: 2 pre-built frozen muted weathered Roamer torso cloth variants (rust-burgundy + charcoal-slate denim)
    expect(scene.getMaterialByName("roamer-cloth-olive")).toBeNull();
    const expectedRoamerHex: Readonly<
      Record<"roamer-cloth-crimson" | "roamer-cloth-denim", string>
    > = {
      "roamer-cloth-crimson": "#5E2826",
      "roamer-cloth-denim": "#3A434D",
    };
    for (const matName of ["roamer-cloth-crimson", "roamer-cloth-denim"] as const) {
      const m = scene.getMaterialByName(matName) as StandardMaterial | null;
      expect(m).not.toBeNull();
      expect(m?.isFrozen).toBe(true);
      expect(m?.maxSimultaneousLights).toBe(2);
      const expectedColor = Color3.FromHexString(expectedRoamerHex[matName]);
      expect(m?.diffuseColor.r).toBeCloseTo(expectedColor.r, 2);
      expect(m?.diffuseColor.g).toBeCloseTo(expectedColor.g, 2);
      expect(m?.diffuseColor.b).toBeCloseTo(expectedColor.b, 2);
    }

    // Maverick horn cooldown pulses headlights cleanly without obsolete revTimerSec
    sim.vehicle.hornCooldownSec = 0.9;
    entities.sync(sim, 1 / 60);
    expect(world.getActiveLightCount()).toBeLessThanOrEqual(4);

    // Shader warmup stages & tears down all new rigs cleanly
    entities.setShaderWarmupActive(true);
    expect(seedRoot?.isEnabled()).toBe(true);
    expect(pingRoot?.isEnabled()).toBe(true);
    entities.setShaderWarmupActive(false);
    expect(seedRoot?.isEnabled()).toBe(false);
    expect(pingRoot?.isEnabled()).toBe(false);

    // Zero-leak disposal across world, entities & catalog
    entities.dispose();
    world.dispose();
    catalog.dispose();
    expect(scene.getTransformNodeByName("glb-npc-leon_root")).toBeNull();
    expect(scene.getTransformNodeByName("glb-commando-walter_root")).toBeNull();
    expect(scene.getTransformNodeByName("sludge-seed-root")).toBeNull();
    expect(scene.getTransformNodeByName("tactical-ping-root")).toBeNull();
    expect(scene.getMaterialByName("roamer-cloth-crimson")).toBeNull();
    expect(scene.getMaterialByName("fort-holo-cyan-body-mat")).toBeNull();
    camera.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("restricts Roamer cloth variant swaps to Torso-only using 2 cloned templates (crimson + denim) while keeping ArmL/ArmR and olive variant 0 shared", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const loader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
      const srcStr = typeof source === "string" ? source : "buf";
      const isRoamer = srcStr.includes("zombie-roamer");
      const flannelMat = new PBRMaterial("TatteredFlannel", targetScene);
      flannelMat.usePhysicalLightFalloff = true;
      const torsoSrc = new Mesh("Torso_primitive0", targetScene);
      torsoSrc.material = flannelMat;
      const armLSrc = new Mesh("ArmL_primitive0", targetScene);
      armLSrc.material = flannelMat;
      const armRSrc = new Mesh("ArmR_primitive0", targetScene);
      armRSrc.material = flannelMat;

      const container = {
        materials: [flannelMat],
        meshes: isRoamer ? [torsoSrc, armLSrc, armRSrc] : [torsoSrc],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("Root"), targetScene);
          const bodyPivot = new TransformNode(nameFn("BodyPivot"), targetScene);
          bodyPivot.parent = rootNode;
          const torsoNode = new TransformNode(nameFn("Torso"), targetScene);
          torsoNode.parent = bodyPivot;
          const torsoInst = torsoSrc.createInstance(nameFn("Torso_primitive0"));
          torsoInst.parent = torsoNode;

          const extraNodes: Array<TransformNode | AbstractMesh> = [bodyPivot, torsoNode, torsoInst];
          if (isRoamer) {
            const armLNode = new TransformNode(nameFn("ArmL"), targetScene);
            armLNode.parent = bodyPivot;
            const armLInst = armLSrc.createInstance(nameFn("ArmL_primitive0"));
            armLInst.parent = armLNode;

            const armRNode = new TransformNode(nameFn("ArmR"), targetScene);
            armRNode.parent = bodyPivot;
            const armRInst = armRSrc.createInstance(nameFn("ArmR_primitive0"));
            armRInst.parent = armRNode;
            extraNodes.push(armLNode, armLInst, armRNode, armRInst);
          }

          return {
            rootNodes: [rootNode],
            animationGroups: [],
            dispose: () => {
              for (const n of extraNodes) {
                if (!n.isDisposed()) {
                  n.dispose();
                }
              }
              rootNode.dispose();
            },
          };
        },
        dispose: () => {
          torsoSrc.dispose();
          armLSrc.dispose();
          armRSrc.dispose();
          flannelMat.dispose();
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    });

    const catalog = new ToxicModelCatalog(scene, { loader, autoLoad: false });
    const entities = new ToxicEntitiesRenderer(scene, catalog);
    await catalog.load().promise;
    entities.buildZombieModelPoolForKind("roamer");

    // Exactly 2 cloned templates (crimson & denim) — never 9 templates across ArmL/ArmR/olive!
    const clonedTemplates = scene.meshes.filter((m) => m.name.startsWith("roamer-cloth-tpl-"));
    expect(clonedTemplates).toHaveLength(2);
    expect(clonedTemplates.map((m) => m.material?.name)).toEqual([
      "roamer-cloth-crimson",
      "roamer-cloth-denim",
    ]);

    // Variant 0 (slot 0) keeps original olive TatteredFlannel PBR on Torso, ArmL, and ArmR
    const slot0Torso = scene.getTransformNodeByName("glb-zombie-roamer-0_Torso");
    expect(slot0Torso?.getChildMeshes(false)[0]?.material?.name).toBe("TatteredFlannel");

    // Variant 1 (slot 1) swaps Torso to crimson while keeping ArmL & ArmR on shared TatteredFlannel PBR
    const slot1Torso = scene.getTransformNodeByName("glb-zombie-roamer-1_Torso");
    const slot1ArmL = scene.getTransformNodeByName("glb-zombie-roamer-1_ArmL");
    const slot1ArmR = scene.getTransformNodeByName("glb-zombie-roamer-1_ArmR");
    expect(slot1Torso?.getChildMeshes(false)[0]?.material?.name).toBe("roamer-cloth-crimson");
    expect(slot1ArmL?.getChildMeshes(false)[0]?.material?.name).toBe("TatteredFlannel");
    expect(slot1ArmR?.getChildMeshes(false)[0]?.material?.name).toBe("TatteredFlannel");

    // Variant 2 (slot 2) swaps Torso to denim while keeping ArmL & ArmR on shared TatteredFlannel PBR
    const slot2Torso = scene.getTransformNodeByName("glb-zombie-roamer-2_Torso");
    const slot2ArmL = scene.getTransformNodeByName("glb-zombie-roamer-2_ArmL");
    expect(slot2Torso?.getChildMeshes(false)[0]?.material?.name).toBe("roamer-cloth-denim");
    expect(slot2ArmL?.getChildMeshes(false)[0]?.material?.name).toBe("TatteredFlannel");

    entities.dispose();
    catalog.dispose();
    expect(scene.meshes.filter((m) => m.name.startsWith("roamer-cloth-tpl-"))).toHaveLength(0);
    scene.dispose();
    engine.dispose();
  });

  it("renders 3-vehicle fleet, 1P cab pose, specials/clingers/gibs/embers, Gallagher & class morph VFX, fuel cans/bait, and 6-kind fortifications within WebView2 budgets", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const sim = new SludgeSquadSimulation("strike");
    const catalog = new ToxicModelCatalog(scene, {
      loader: createMockAssetLoader(),
      autoLoad: false,
    });
    const entities = new ToxicEntitiesRenderer(scene, catalog);
    const initialLightCount = scene.lights.length;

    await catalog.load().promise;
    entities.rebuildFromModels();

    sim.startMission("strike");
    sim.visualTimeSec = 1.5;

    // 1. 3-Vehicle Fleet switching + Thunder flame jet & Afterburner ring + Ambulance strobes & Heal Pulse + 1P Cab pose
    const maverickAnchor = scene.getTransformNodeByName("maverick-model-anchor");
    const thunderAnchor = scene.getTransformNodeByName("vehicle-thunder-anchor");
    const ambulanceAnchor = scene.getTransformNodeByName("vehicle-ambulance-anchor");
    const cabFrame = scene.getTransformNodeByName("vehicle-cab-frame-root");

    sim.vehicle.kind = "maverick";
    entities.sync(sim, 1 / 60);
    expect(maverickAnchor?.isEnabled()).toBe(true);
    expect(thunderAnchor?.isEnabled()).toBe(false);
    expect(ambulanceAnchor?.isEnabled()).toBe(false);

    sim.vehicle.kind = "thunder";
    sim.vehicle.turretCooldownSec = 0.08;
    sim.vehicle.empFlashSec = 0.4;
    entities.sync(sim, 1 / 60);
    entities.sync(sim, 1 / 60);
    expect(maverickAnchor?.isEnabled()).toBe(false);
    expect(thunderAnchor?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("thunder-flame-jet-batch")?.isEnabled()).toBe(true);

    sim.vehicle.kind = "ambulance";
    sim.vehicle.healAuraSec = 1.2;
    sim.player.inVehicle = true;
    entities.setVehicleCameraMode("cab");
    expect(entities.getVehicleCameraMode()).toBe("cab");
    entities.sync(sim, 1 / 60);
    expect(ambulanceAnchor?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("ambulance-heal-pulse-ring")?.isEnabled()).toBe(true);
    expect(cabFrame?.isEnabled()).toBe(true);
    const cabPose = entities.getVehicleCabCameraPose(sim.vehicle);
    expect(Number.isFinite(cabPose.x)).toBe(true);
    expect(cabPose.y).toBeGreaterThan(sim.vehicle.y + 1.4);
    sim.player.inVehicle = false;
    entities.setVehicleCameraMode("chase");

    // 2. Fuel Jerrycans (ground & carried) + Bait Grenade beacon
    sim.fuelCans = [
      { id: "fc-1", x: 10, y: 0, z: -20, carried: false, consumed: false },
      { id: "fc-2", x: 12, y: 0, z: -22, carried: true, consumed: false },
    ];
    sim.player.carryingFuelCanId = "fc-2";
    sim.baitLure = { active: true, x: 5, y: 0, z: -15, ttlSec: 6, maxTtlSec: 8 };
    entities.sync(sim, 1 / 60);
    expect(scene.getTransformNodeByName("fuel-jerrycan-root-0")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("fuel-jerrycan-root-1")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("bait-grenade-lure-root")?.isEnabled()).toBe(true);

    // 3. Specials (Skunk tank pop + buff aura, Snare tether, Stalker laser), Clingers, Charred Embers, Flying Gibs, Gallagher wave
    const makeSpecial = (
      id: number,
      kind: "skunk" | "snare" | "stalker" | "roamer" | "goon" | "sprinter",
      overrides: Partial<(typeof sim.enemies)[number]>,
    ): (typeof sim.enemies)[number] => ({
      id,
      kind,
      x: sim.player.x + (id - 100) * 2.4,
      y: sampleTerrainHeight(sim.player.x + (id - 100) * 2.4, sim.player.z + 8),
      z: sim.player.z + 8,
      vx: 0,
      vz: 0,
      yaw: 0,
      hp: 150,
      maxHp: 150,
      radius: 0.65,
      height: 1.9,
      attackCooldownSec: 0,
      burnSec: 0,
      hitFlashSec: 0,
      walkPhase: 0.5,
      ragdollSec: 0,
      deathElapsedSec: 0,
      deathDurationSec: 0.5,
      deathStyle: "collapse",
      deathFallDir: -1,
      staggerSec: 0,
      staggerPitch: 0,
      staggerYaw: 0,
      headPopped: false,
      emergeSec: 0,
      emergeDurationSec: 0,
      attackAnimSec: 0,
      dismemberMask: 0,
      bossAttackKind: "none",
      bossAttackTimerSec: 0,
      bossChargeDirX: 0,
      bossChargeDirZ: 1,
      alive: true,
      tankIntact: true,
      skunkBuffedSec: 0,
      snareTargetPlayer: false,
      stalkerTelegraphSec: 0,
      stalkerTargetX: 0,
      stalkerTargetY: 1,
      stalkerTargetZ: 0,
      clingingSlot: -1,
      climbingProgress: 0,
      steerBiasDir: 0,
      stuckSec: 0,
      charred: false,
      ...overrides,
    });

    sim.enemies = [
      makeSpecial(101, "skunk", { tankIntact: true }),
      makeSpecial(102, "snare", { snareTargetPlayer: true }),
      makeSpecial(103, "stalker", {
        stalkerTelegraphSec: 0.55,
        stalkerTargetX: sim.player.x,
        stalkerTargetY: sim.player.y + 1.2,
        stalkerTargetZ: sim.player.z,
      }),
      makeSpecial(104, "roamer", { clingingSlot: 0 }),
      makeSpecial(105, "roamer", {
        alive: false,
        charred: true,
        ragdollSec: 12,
        deathElapsedSec: 0.25,
      }),
    ];
    sim.bloodBursts = [
      {
        id: 701,
        x: 2,
        y: 1.2,
        z: -16,
        dirX: 0,
        dirY: 0.5,
        dirZ: 1,
        intensity: 1.85,
        kind: "crimson",
        ttlSec: 0.4,
        maxTtlSec: 0.45,
      },
    ];
    entities.triggerGallagherShockwave(0, -10);
    entities.sync(sim, 1 / 60);

    expect(scene.getMeshByName("skunk-aura-ring-0")?.isEnabled()).toBe(true);
    expect(scene.getTransformNodeByName("glb-zombie-skunk-0_SkunkTank")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("snare-vine-tether-0")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("stalker-targeting-laser-0")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("fx-spark-batch")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("flying-limb-gib-batch")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("gallagher-shockwave-ring")?.isEnabled()).toBe(true);

    // Popping Skunk tank hides SkunkTank node and disables buff aura
    const skunkEnemy = sim.enemies[0];
    if (skunkEnemy) {
      skunkEnemy.tankIntact = false;
    }
    entities.sync(sim, 1 / 60);
    expect(scene.getTransformNodeByName("glb-zombie-skunk-0_SkunkTank")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("skunk-aura-ring-0")?.isEnabled()).toBe(false);

    // 4. Class Skill Morph VFX (Aegis Dome, EMP Drone Ring, Overcharge Dome)
    sim.selectedMorphs.defender = "defender-aegis";
    sim.barricade.active = true;
    sim.barricade.remainingSec = 6;
    sim.selectedMorphs.operator = "operator-emp-drone";
    sim.drone.active = true;
    sim.drone.remainingSec = 8;
    sim.selectedMorphs.medic = "medic-overcharge-dome";
    sim.medicHealDome.active = true;
    sim.medicHealDome.remainingSec = 3;
    entities.sync(sim, 1 / 60);
    expect(scene.getMeshByName("defender-aegis-dome")?.isEnabled()).toBe(true);
    expect(scene.getMeshByName("operator-emp-drone-ring")?.isEnabled()).toBe(true);

    // 5. Dynamic 6-kind Fortification hologram/built cycling, damage tilt, and breached wreckage
    const fort0 = sim.fortifications[0];
    expect(fort0).toBeDefined();
    if (fort0) {
      sim.player.x = fort0.x;
      sim.player.z = fort0.z + 2;
      fort0.built = false;
      fort0.kind = "saw-trap";
      entities.sync(sim, 1 / 60);
      expect(scene.getMeshByName(`fort-holo-3d-${fort0.id}-saw-trap`)?.isEnabled()).toBe(true);

      fort0.built = true;
      fort0.hp = fort0.maxHp * 0.4;
      entities.sync(sim, 1 / 60);
      const builtRoot = scene.getTransformNodeByName(`fort-built-${fort0.id}`);
      expect(builtRoot?.isEnabled()).toBe(true);
      expect(Math.abs(builtRoot?.rotation.z ?? 0)).toBeGreaterThan(0.05);

      fort0.kind = "mortar";
      fort0.flashSec = 0.2;
      entities.sync(sim, 1 / 60);
      expect(scene.getTransformNodeByName(`fort-built-alt-${fort0.id}-mortar`)?.isEnabled()).toBe(
        true,
      );

      // Breached wreckage silhouette shows while keeping builtRoot disabled & holoRoot enabled
      fort0.hp = 0;
      entities.sync(sim, 1 / 60);
      expect(builtRoot?.isEnabled()).toBe(false);
      expect(scene.getTransformNodeByName(`fort-holo-${fort0.id}`)?.isEnabled()).toBe(true);
      expect(scene.getTransformNodeByName(`fort-wreckage-${fort0.id}`)?.isEnabled()).toBe(true);
    }

    // 6. Sniper Scope ADS extends distant zombie LOD threshold (2.6x) so zoomed targets at 61m render full sculpted .glb models
    const prevCamera = scene.activeCamera;
    const scopeCam = new UniversalCamera("sniper-lod-test-cam", new Vector3(0, 1.7, 17), scene);
    scopeCam.setTarget(new Vector3(0, 1.7, 78));
    scene.activeCamera = scopeCam;
    sim.player.x = 0;
    sim.player.z = 17;
    sim.player.inVehicle = false;
    sim.enemies = [
      makeSpecial(201, "roamer", { x: -3.0, z: 78 }),
      makeSpecial(202, "skunk", { x: -1.8, z: 78 }),
      makeSpecial(203, "roamer", { x: -0.6, z: 78 }),
      makeSpecial(204, "goon", { x: 0.6, z: 78 }),
      makeSpecial(205, "sprinter", { x: 1.8, z: 78 }),
      makeSpecial(206, "stalker", { x: 3.0, z: 78 }),
    ];
    sim.player.activeWeapon = "assault-rifle";
    sim.player.adsBlend = 0;
    entities.sync(sim, 1 / 60);
    const lodBatch = scene.getMeshByName("zombie-lod-batch") as Mesh | null;
    expect(lodBatch?.thinInstanceCount ?? 0).toBe(6);

    // Mid-distance enemies at 30m ALWAYS stay full sculpted Hunyuan3D .glb (zero boxy mannequins in combat!)
    sim.enemies = [
      makeSpecial(211, "roamer", { x: -2.0, z: 47 }),
      makeSpecial(212, "sprinter", { x: 0.0, z: 47 }),
      makeSpecial(213, "skunk", { x: 2.0, z: 47 }),
      makeSpecial(214, "snare", { x: -1.0, z: 49 }),
      makeSpecial(215, "goon", { x: 1.0, z: 49 }),
    ];
    entities.sync(sim, 1 / 60);
    expect(lodBatch?.thinInstanceCount ?? 0).toBe(0);

    // Far-mid horde beyond 36m (at 40m) smoothly transitions into the 1-draw-call LOD batch for Xbox Series S perf
    sim.enemies = [
      makeSpecial(221, "roamer", { x: -2.0, z: 57 }),
      makeSpecial(222, "sprinter", { x: 0.0, z: 57 }),
      makeSpecial(223, "skunk", { x: 2.0, z: 57 }),
      makeSpecial(224, "snare", { x: -1.0, z: 58 }),
      makeSpecial(225, "goon", { x: 1.0, z: 58 }),
    ];
    entities.sync(sim, 1 / 60);
    expect(lodBatch?.thinInstanceCount ?? 0).toBe(5);

    sim.enemies = [
      makeSpecial(201, "roamer", { x: -3.0, z: 78 }),
      makeSpecial(202, "skunk", { x: -1.8, z: 78 }),
      makeSpecial(203, "roamer", { x: -0.6, z: 78 }),
      makeSpecial(204, "goon", { x: 0.6, z: 78 }),
      makeSpecial(205, "sprinter", { x: 1.8, z: 78 }),
      makeSpecial(206, "stalker", { x: 3.0, z: 78 }),
    ];
    sim.player.activeWeapon = "mk110-sniper";
    sim.player.adsBlend = 1;
    entities.sync(sim, 1 / 60);
    expect(lodBatch?.thinInstanceCount ?? 0).toBe(0);
    scene.activeCamera = prevCamera;
    scopeCam.dispose();

    // Xbox WebView2 budget: zero extra dynamic lights added
    expect(scene.lights.length).toBe(initialLightCount);

    entities.dispose();
    catalog.dispose();
    expect(scene.getTransformNodeByName("toxic-entities-root")).toBeNull();
    scene.dispose();
    engine.dispose();
  });

  it("animates single-mesh organic Hunyuan3D zombies & commandos without legacy subparts, suppresses Thunder #FF6A1A beam cylinders, and wires OP 02 Douglas Fir foliage & Hub foreground props cleanly", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new UniversalCamera("organic-test-cam", new Vector3(0, 2, -60), scene);
    scene.activeCamera = camera;
    const sim = new SludgeSquadSimulation("strike");

    // Mock single-mesh organic Hunyuan3D loader with NO legacy procedural sub-mesh names (BodyPivot, Head, ArmL, etc.)
    const organicLoader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
      const srcStr = typeof source === "string" ? source : "buf";
      const pbrMat = new PBRMaterial(`organic-pbr-${srcStr}`, targetScene);
      const albedoTex = new BaseTexture(targetScene);
      pbrMat.albedoTexture = albedoTex;
      const srcMesh = new Mesh(`organic-src-${srcStr}`, targetScene);
      srcMesh.material = pbrMat;
      const container = {
        materials: [pbrMat],
        meshes: [srcMesh],
        textures: [albedoTex],
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("Root"), targetScene);
          const bodyMesh = new Mesh(nameFn("OrganicMesh"), targetScene);
          bodyMesh.material = pbrMat;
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
          srcMesh.dispose();
          pbrMat.dispose(false, false);
          albedoTex.dispose();
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    });

    const catalog = new ToxicModelCatalog(scene, { loader: organicLoader, autoLoad: false });
    const world = new ToxicWorldRenderer(scene, sim.world, catalog);
    const entities = new ToxicEntitiesRenderer(scene, catalog);
    await catalog.load().promise;
    world.rebuildFromModels();
    entities.rebuildFromModels();

    // Verify OP 02 Douglas Fir foliage prototype, highway centerlines, and Hub sculpted foreground sandbags/crates/cables
    expect(scene.getMeshByName("op2-conifer-foliage-proto")).not.toBeNull();
    expect(scene.getMeshByName("op2-highway-centerlines")).not.toBeNull();
    expect(scene.getMeshByName("hub-fg-sandbag-stacks")).not.toBeNull();
    expect(scene.getMeshByName("hub-fg-sandbag-stacks")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("glb-hub-fg-sandbag-0_root")).not.toBeNull();
    expect(scene.getTransformNodeByName("glb-hub-barracks_root")).not.toBeNull();
    expect(scene.getMeshByName("hub-barracks-shell-walls")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("hub-fg-supply-crates")).not.toBeNull();
    expect(scene.getMeshByName("hub-fg-supply-crates")?.isEnabled()).toBe(false);
    expect(scene.getTransformNodeByName("glb-hub-mil-crate-0_root")).not.toBeNull();
    expect(scene.getTransformNodeByName("glb-ext-mil-crate-0_root")).not.toBeNull();
    expect(scene.getMeshByName("hub-fg-power-cables")).not.toBeNull();
    expect(scene.getMeshByName("hub-oil-grime-decals")).not.toBeNull();
    expect(scene.getMeshByName("hub-contact-shadows")).not.toBeNull();
    expect(scene.getMeshByName("world-contact-shadows")).not.toBeNull();
    expect(scene.getMeshByName("roadside-rubble-pebbles-thin")).not.toBeNull();
    expect(scene.getMeshByName("roadside-fern-tussocks-thin")).not.toBeNull();
    expect(scene.getMeshByName("op1-wet-mud-ruts-puddles")).not.toBeNull();
    expect(scene.getMeshByName("op2-highway-wet-puddles")).not.toBeNull();
    expect(scene.getMeshByName("op2-valley-light-shafts")).not.toBeNull();
    expect(scene.getMeshByName("op3-motel-wet-puddles")).not.toBeNull();
    expect(scene.getMeshByName("op3-sunrise-god-rays")).not.toBeNull();
    expect(scene.getMeshByName("op3-ember-motes")).not.toBeNull();
    const wetRutMat = scene.getMaterialByName("toxic-wet-rut-puddle-mat") as PBRMaterial | null;
    expect(wetRutMat).toBeInstanceOf(PBRMaterial);
    expect(wetRutMat?.roughness).toBeCloseTo(0.16, 2);
    expect(wetRutMat?.metallic).toBeCloseTo(0.04, 2);
    expect(wetRutMat?.environmentIntensity).toBeCloseTo(0.52, 2);
    const tussockMat = scene.getMaterialByName(
      "roadside-fern-tussock-mat",
    ) as StandardMaterial | null;
    expect(tussockMat).not.toBeNull();
    expect(tussockMat?.disableLighting).toBe(false);
    expect(tussockMat?.backFaceCulling).toBe(false);

    // Verify biome atmosphere switches sync scene.environmentIntensity cleanly
    world.setAtmospherePreset("red-tide");
    expect(scene.environmentIntensity).toBeCloseTo(0.92, 2);
    world.setAtmospherePreset("slob-blitz");
    expect(scene.environmentIntensity).toBeCloseTo(0.86, 2);
    world.setAtmospherePreset("sludge-valley", { hubMode: true });
    expect(scene.environmentIntensity).toBeCloseTo(0.85, 2);

    // Single-mesh organic Roamer retains its native PBRMaterial (never overwritten by procedural plaid!)
    sim.startMission("strike");
    sim.enemies = [];
    sim.spawnHordeAround(0, -48, 2, false);
    const z0 = sim.enemies[0];
    if (z0) {
      sim.enemies[0] = {
        ...z0,
        kind: "roamer",
        walkPhase: 1.1,
        hitFlashSec: 0.12,
        burnSec: 2.0,
      };
    }
    if (sim.squadmates[0]) {
      sim.squadmates[0].walkPhase = 1.2;
      sim.squadmates[0].fireFlashSec = 0.08;
    }
    entities.sync(sim, 1 / 60);

    const roamerRoot = scene.getTransformNodeByName("glb-zombie-roamer-0_root");
    expect(roamerRoot).not.toBeNull();
    expect(Math.abs(roamerRoot?.rotation.z ?? 0)).toBeGreaterThan(0.01);
    const roamerBody = roamerRoot
      ?.getChildMeshes(false)
      .find((m) => m.name.includes("OrganicMesh"));
    expect(roamerBody?.material).toBeInstanceOf(PBRMaterial);

    // Burning zombie uses high-contrast 4×4 alpha-combined fire flipbook cluster (zero blurry additive blobs!)
    const burnMat = scene.getMaterialByName("zombie-burn-mat") as StandardMaterial | null;
    expect(burnMat?.alphaMode).toBe(Constants.ALPHA_COMBINE);

    // Thunder suppresses rigid #FF6A1A tracer beam cylinders while still rendering billowing flame puffs
    sim.vehicle.kind = "thunder";
    sim.vehicle.turretCooldownSec = 0.25;
    sim.tracers = [
      {
        id: 9001,
        x0: 0,
        y0: 2,
        z0: -50,
        x1: 0,
        y1: 2,
        z1: -34,
        colorHex: "#FF6A1A",
        ttlSec: 0.08,
        maxTtlSec: 0.1,
      },
    ];
    entities.sync(sim, 1 / 60);
    const tracerMesh = scene.getMeshByName("tracer-slot-0") as Mesh | null;
    expect(tracerMesh?.thinInstanceCount ?? 0).toBe(0);
    const flameMesh = scene.getMeshByName("thunder-flame-jet-batch") as Mesh | null;
    expect(flameMesh?.thinInstanceCount ?? 0).toBeGreaterThan(0);

    // Dynamic firelight bounce via fxPointLight for Thunder flamethrower (strictly <= 4 lights!)
    world.sync(sim);
    const fxLight = scene.getLightByName("toxic-fx-flash");
    expect(fxLight?.intensity ?? 0).toBeGreaterThan(2.0);
    expect(world.getActiveLightCount()).toBeLessThanOrEqual(4);

    // 1-draw ThinInstance contact shadow batch grounds active vehicle, squadmates & zombies, and Goon gets rim haze!
    const goonEnemy = sim.enemies[1];
    if (goonEnemy) {
      sim.enemies[1] = { ...goonEnemy, kind: "goon", alive: true };
    }
    sim.tracers = [
      {
        id: 9002,
        x0: 0,
        y0: 1.5,
        z0: -48,
        x1: 0,
        y1: 1.5,
        z1: -30,
        colorHex: "#FFD166",
        ttlSec: 0.08,
        maxTtlSec: 0.1,
      },
    ];
    entities.sync(sim, 1 / 60);
    const contactShadowBatch = scene.getMeshByName("contact-shadow-proto") as Mesh | null;
    expect(contactShadowBatch?.thinInstanceCount ?? 0).toBeGreaterThanOrEqual(3);
    const sparkBatch = scene.getMeshByName("tracer-spark-batch") as Mesh | null;
    expect(sparkBatch?.thinInstanceCount ?? 0).toBe(2);
    const goonHazeBatch = scene.getMeshByName("goon-rim-haze-batch") as Mesh | null;
    expect(goonHazeBatch?.thinInstanceCount ?? 0).toBeGreaterThanOrEqual(2);

    // 3 new Hunyuan3D world props (motel-wing, cliff-boulder, sludge-tendril-arch) wire cleanly & hide boxy procedural fallbacks
    expect(scene.getTransformNodeByName("glb-motel-wing-w_root")).not.toBeNull();
    expect(scene.getTransformNodeByName("glb-motel-wing-e_root")).not.toBeNull();
    expect(scene.getTransformNodeByName("glb-motel-wing-nw_root")).not.toBeNull();
    expect(scene.getTransformNodeByName("glb-motel-wing-ne_root")).not.toBeNull();
    expect(scene.getMeshByName("op3-motel-buildings")?.isEnabled()).toBe(false);
    expect(scene.getMeshByName("op3-motel-windows")?.isEnabled()).toBe(false);
    const cliffBatch = scene.getMeshByName("glb-cliff-boulder-batch") as Mesh | null;
    expect(cliffBatch?.thinInstanceCount ?? 0).toBeGreaterThan(10);
    expect(scene.getMeshByName("op2-cliff-escarpments")?.isVisible).toBe(false);
    const archHorizonBatch = scene.getMeshByName("glb-sludge-arch-horizon-batch") as Mesh | null;
    expect(archHorizonBatch?.thinInstanceCount ?? 0).toBeGreaterThanOrEqual(4);

    world.dispose();
    entities.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("loads a separate GLB for every catalog id (no kind aliases another) and disposes each AssetContainer once", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const loadCountByUrl = new Map<string, number>();
    const disposeSpyByUrl = new Map<string, ReturnType<typeof vi.fn>>();
    const baseLoader = createMockAssetLoader();
    const wrappedLoader = vi.fn(async (source: string | ArrayBufferView, targetScene: Scene) => {
      const key = typeof source === "string" ? source : "buf";
      loadCountByUrl.set(key, (loadCountByUrl.get(key) ?? 0) + 1);
      const container = await baseLoader(source, targetScene);
      const origDispose = container.dispose.bind(container);
      const disposeSpy = vi.fn(() => {
        origDispose();
      });
      container.dispose = disposeSpy;
      disposeSpyByUrl.set(key, disposeSpy);
      return container;
    });

    const catalog = new ToxicModelCatalog(scene, { loader: wrappedLoader });
    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });

    expect(catalog.getTotalCount()).toBe(65);
    expect(catalog.getLoadedCount()).toBe(65);
    expect(wrappedLoader).toHaveBeenCalledTimes(65);
    expect(loadCountByUrl.size).toBe(65);
    for (const count of loadCountByUrl.values()) {
      expect(count).toBe(1);
    }

    for (const id of ["zombie-spitter", "zombie-snare", "commando-astrid", "npc-leon"] as const) {
      expect(catalog.getSpec(id)?.asset.url).toContain(id);
    }

    // Disposing catalog (even twice) must dispose every unique AssetContainer exactly once
    catalog.dispose();
    catalog.dispose();
    expect(disposeSpyByUrl.size).toBe(65);
    for (const spy of disposeSpyByUrl.values()) {
      expect(spy).toHaveBeenCalledTimes(1);
    }

    scene.dispose();
    engine.dispose();
  });

  it("preserves authored OP 03 motel wing & pylon shadow-cull coordinates across biome toggles and unregisters superseded op3MotelBuildingsMesh", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const catalog = new ToxicModelCatalog(scene, { loader: createMockAssetLoader() });
    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });

    const valleyLayout = createToxicWorldLayout();
    const motelLayout = createWorldLayoutForOperation("slob-blitz");
    const world = new ToxicWorldRenderer(scene, valleyLayout, catalog, { deferBuild: true });

    const mockShadowGenerator = {
      addShadowCaster: vi.fn(),
      removeShadowCaster: vi.fn(),
    };
    Reflect.set(world, "shadowGenerator", mockShadowGenerator);
    const textures = createToxicWorldTextures(scene, { skipHeavyBumps: true });
    world.buildWithTextures(textures);
    world.rebuildFromModels();

    const getCasters = (): Array<{
      readonly mesh: AbstractMesh;
      readonly x: number;
      readonly z: number;
      readonly biomeHidden: boolean;
    }> =>
      Reflect.get(world, "staticShadowCasters") as Array<{
        readonly mesh: AbstractMesh;
        readonly x: number;
        readonly z: number;
        readonly biomeHidden: boolean;
      }>;

    // Superseded boxy op3-motel-buildings must be unregistered once glb-motel-wing-* instances replace it
    expect(getCasters().some((c) => c.mesh.name === "op3-motel-buildings")).toBe(false);

    // Toggle biomes: sludge-valley -> neon-motel -> sludge-valley -> neon-motel
    world.rebuildForBiome(motelLayout);
    world.rebuildForBiome(valleyLayout);
    world.rebuildForBiome(motelLayout);

    const pylonEntry = getCasters().find((c) => c.mesh.name === "op3-motel-sign-pylon");
    const wingWEntry = getCasters().find((c) => c.mesh.name.startsWith("glb-motel-wing-w_"));
    const wingEEntry = getCasters().find((c) => c.mesh.name.startsWith("glb-motel-wing-e_"));
    expect(pylonEntry).toBeDefined();
    expect(wingWEntry).toBeDefined();
    expect(wingEEntry).toBeDefined();
    expect(pylonEntry?.x).toBeCloseTo(11.5, 2);
    expect(pylonEntry?.z).toBeCloseTo(24.5, 2);
    expect(pylonEntry?.biomeHidden).toBe(false);
    expect(wingWEntry?.x).toBeCloseTo(-21.8, 2);
    expect(wingWEntry?.z).toBeCloseTo(36.0, 2);
    expect(wingWEntry?.biomeHidden).toBe(false);
    expect(wingEEntry?.x).toBeCloseTo(21.8, 2);
    expect(wingEEntry?.z).toBeCloseTo(36.0, 2);
    expect(wingEEntry?.biomeHidden).toBe(false);

    // Switching back out of OP 03 hides the OP 03 casters WITHOUT overwriting their authored (x, z)
    world.rebuildForBiome(valleyLayout);
    expect(pylonEntry?.biomeHidden).toBe(true);
    expect(pylonEntry?.x).toBeCloseTo(11.5, 2);
    expect(pylonEntry?.z).toBeCloseTo(24.5, 2);
    expect(wingWEntry?.biomeHidden).toBe(true);
    expect(wingWEntry?.x).toBeCloseTo(-21.8, 2);
    expect(wingWEntry?.z).toBeCloseTo(36.0, 2);

    Reflect.set(world, "shadowGenerator", null);
    world.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("stops template container animationGroups on load and preserves skeletons, animationGroups, and GPU skinning flags on instantiate", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const templateAnimStopSpies: Array<
      MockInstance<(skipOnAnimationEnd?: boolean) => AnimationGroup>
    > = [];
    const mockLoader = vi.fn((source: string | ArrayBufferView, targetScene: Scene) => {
      const mat = new PBRMaterial("rig-pbr", targetScene);
      const mesh = new Mesh("rig-mesh", targetScene);
      mesh.material = mat;
      const srcStr = typeof source === "string" ? source : "";
      const isRigged =
        srcStr.includes("commando-walter") ||
        srcStr.includes("zombie-roamer") ||
        srcStr.includes("slob-boss");
      const containerAnimGroups: AnimationGroup[] = [];
      if (isRigged) {
        const templateGroup = new AnimationGroup("Idle", targetScene);
        const stopSpy = vi.spyOn(templateGroup, "stop");
        templateAnimStopSpies.push(stopSpy);
        containerAnimGroups.push(templateGroup);
      }

      const container = {
        materials: [mat],
        meshes: [mesh],
        animationGroups: containerAnimGroups,
        instantiateModelsToScene: (nameFn: (n: string) => string) => {
          const rootNode = new TransformNode(nameFn("Root"), targetScene);
          const childMesh = new Mesh(nameFn("BodyPivot"), targetScene);
          childMesh.parent = rootNode;
          childMesh.isPickable = true;
          const skeletons: Skeleton[] = [];
          const animationGroups: AnimationGroup[] = [];
          if (isRigged) {
            const skel = new Skeleton(nameFn("Armature"), nameFn("skel"), targetScene);
            childMesh.skeleton = skel;
            childMesh.computeBonesUsingShaders = false;
            childMesh.doNotSyncBoundingInfo = false;
            skeletons.push(skel);
            animationGroups.push(
              new AnimationGroup(nameFn("Idle"), targetScene),
              new AnimationGroup(nameFn("Walk"), targetScene),
              new AnimationGroup(nameFn("Attack"), targetScene),
            );
          }
          return {
            rootNodes: [rootNode],
            skeletons,
            animationGroups,
            dispose: () => {
              for (const ag of animationGroups) ag.dispose();
              for (const sk of skeletons) sk.dispose();
              childMesh.dispose();
              rootNode.dispose();
            },
          };
        },
        dispose: () => {
          for (const ag of containerAnimGroups) ag.dispose();
          mesh.dispose();
          mat.dispose();
        },
      } as unknown as AssetContainer;
      return Promise.resolve(container);
    });

    const catalog = new ToxicModelCatalog(scene, { loader: mockLoader });
    await vi.waitFor(() => {
      expect(catalog.isReady()).toBe(true);
    });

    // Template container animationGroups must be stopped on load
    expect(templateAnimStopSpies.length).toBe(3);
    for (const spy of templateAnimStopSpies) {
      expect(spy).toHaveBeenCalledOnce();
    }

    for (const id of ["commando-walter", "zombie-roamer", "slob-boss"] as const) {
      const inst = catalog.instantiate(id, { namePrefix: `rig-${id}` });
      expect(inst).not.toBeNull();
      expect(inst?.skeletons).toHaveLength(1);
      expect(inst?.animationGroups.map((g) => g.name)).toEqual([
        `rig-${id}_Idle`,
        `rig-${id}_Walk`,
        `rig-${id}_Attack`,
      ]);
      for (const childMesh of inst?.root.getChildMeshes(false) ?? []) {
        expect(childMesh.isPickable).toBe(false);
        expect(childMesh.computeBonesUsingShaders).toBe(true);
        expect(childMesh.doNotSyncBoundingInfo).toBe(true);
      }
      inst?.dispose();
    }

    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });
});

interface GlbNodeJson {
  readonly name?: string;
  readonly children?: readonly number[];
  readonly scale?: readonly [number, number, number];
}

interface GlbSkinJson {
  readonly joints?: readonly number[];
}

interface GlbAnimationJson {
  readonly name?: string;
}

interface GlbJsonChunk {
  readonly nodes?: readonly GlbNodeJson[];
  readonly skins?: readonly GlbSkinJson[];
  readonly animations?: readonly GlbAnimationJson[];
}

function readCompiledGlbJson(modelId: string): GlbJsonChunk {
  const dir = dirname(fileURLToPath(import.meta.url));
  const glbPath = resolve(dir, "assets", `${modelId}.glb`);
  const buf = readFileSync(glbPath);
  expect(buf.byteLength).toBeGreaterThanOrEqual(20);
  // glTF 2.0 binary header: magic 'glTF' (0x46546c67), version 2, chunk 0 type 'JSON' (0x4e4f534a)
  expect(buf.readUInt32LE(0)).toBe(0x46546c67);
  expect(buf.readUInt32LE(4)).toBe(2);
  const jsonLength = buf.readUInt32LE(12);
  expect(buf.readUInt32LE(16)).toBe(0x4e4f534a);
  const jsonText = buf
    .subarray(20, 20 + jsonLength)
    .toString("utf8")
    .replace(/\0+$/, "");
  return JSON.parse(jsonText) as GlbJsonChunk;
}

describe("Sludge Squad compiled on-disk GLB structural contracts", () => {
  it("exports articulated reload/pump sub-parts and hollow optic hoods on assault-rifle and holo-shotgun", () => {
    const arGlb = readCompiledGlbJson("assault-rifle");
    const arNodeNames = new Set((arGlb.nodes ?? []).map((n) => n.name));
    expect(arNodeNames.has("ARMagazine")).toBe(true);
    expect(arNodeNames.has("ARChargingHandle")).toBe(true);
    expect(arNodeNames.has("AROpticHood")).toBe(true);

    const sgGlb = readCompiledGlbJson("holo-shotgun");
    const sgNodeNames = new Set((sgGlb.nodes ?? []).map((n) => n.name));
    expect(sgNodeNames.has("ShotgunReloadShell")).toBe(true);
    expect(sgNodeNames.has("ShotgunPumpForend")).toBe(true);
    expect(sgNodeNames.has("ShotgunOpticHood")).toBe(true);
  });

  it("exports all 6 articulated wheel nodes with identity non-negative scale across all 3 vehicles", () => {
    const requiredWheelNodes = [
      "WheelFLPivot",
      "WheelFL",
      "WheelFRPivot",
      "WheelFR",
      "WheelRL",
      "WheelRR",
    ] as const;

    for (const vehicleId of ["maverick-truck", "vehicle-thunder", "vehicle-ambulance"] as const) {
      const glb = readCompiledGlbJson(vehicleId);
      const nodes = glb.nodes ?? [];
      const indexByName = new Map<string, number>();
      nodes.forEach((node, idx) => {
        if (node.name) {
          indexByName.set(node.name, idx);
        }
      });

      for (const nodeName of requiredWheelNodes) {
        const idx = indexByName.get(nodeName);
        expect(idx, `${vehicleId} missing node ${nodeName}`).toBeDefined();
        const node = idx !== undefined ? nodes[idx] : undefined;
        if (node?.scale) {
          for (const axisScale of node.scale) {
            expect(
              axisScale,
              `${vehicleId}.${nodeName} has non-identity/negative scale`,
            ).toBeCloseTo(1, 3);
          }
        }
      }

      const flPivotIdx = indexByName.get("WheelFLPivot");
      const flIdx = indexByName.get("WheelFL");
      expect(flPivotIdx).toBeDefined();
      expect(flIdx).toBeDefined();
      if (flPivotIdx !== undefined && flIdx !== undefined) {
        expect(nodes[flPivotIdx]?.children ?? []).toContain(flIdx);
      }

      const frPivotIdx = indexByName.get("WheelFRPivot");
      const frIdx = indexByName.get("WheelFR");
      expect(frPivotIdx).toBeDefined();
      expect(frIdx).toBeDefined();
      if (frPivotIdx !== undefined && frIdx !== undefined) {
        expect(nodes[frPivotIdx]?.children ?? []).toContain(frIdx);
      }
    }
  });

  it("exports 15-joint humanoid skins (plus the commandos' weapon socket) and Idle/Walk/Attack clips on all 13 rigged character, zombie, and boss GLBs", () => {
    const riggedCharacterIds = [
      "commando-walter",
      "commando-ruby",
      "commando-cato",
      "commando-astrid",
      "zombie-roamer",
      "zombie-sprinter",
      "zombie-nuker",
      "zombie-spitter",
      "zombie-snare",
      "zombie-goon",
      "zombie-skunk",
      "zombie-stalker",
      "slob-boss",
    ] as const;

    for (const charId of riggedCharacterIds) {
      const glb = readCompiledGlbJson(charId);
      const skins = glb.skins ?? [];
      expect(skins.length, `${charId} must export at least 1 skin`).toBeGreaterThanOrEqual(1);
      const joints = charId.startsWith("commando-") ? 16 : 15;
      expect(skins[0]?.joints?.length, `${charId} joint count`).toBe(joints);

      const animNames = new Set((glb.animations ?? []).map((a) => a.name));
      for (const clip of ["Idle", "Walk", "Attack"] as const) {
        expect(animNames.has(clip), `${charId} missing required animation ${clip}`).toBe(true);
      }
    }
  });
});

interface SkinnedGlbJson {
  readonly nodes: ReadonlyArray<{
    readonly name?: string;
    readonly children?: readonly number[];
    readonly translation?: readonly number[];
    readonly rotation?: readonly number[];
    readonly scale?: readonly number[];
    readonly mesh?: number;
  }>;
  readonly skins: ReadonlyArray<{
    readonly joints: readonly number[];
    readonly inverseBindMatrices: number;
  }>;
  readonly meshes: ReadonlyArray<{
    readonly primitives: ReadonlyArray<{ readonly attributes: Readonly<Record<string, number>> }>;
  }>;
  readonly animations: ReadonlyArray<{
    readonly name: string;
    readonly channels: ReadonlyArray<{
      readonly sampler: number;
      readonly target: { readonly node: number; readonly path: string };
    }>;
    readonly samplers: ReadonlyArray<{ readonly input: number; readonly output: number }>;
  }>;
  readonly accessors: ReadonlyArray<{
    readonly bufferView: number;
    readonly byteOffset?: number;
    readonly componentType: number;
    readonly count: number;
    readonly type: string;
    readonly normalized?: boolean;
  }>;
  readonly bufferViews: ReadonlyArray<{
    readonly byteOffset?: number;
    readonly byteStride?: number;
    readonly extensions?: {
      readonly EXT_meshopt_compression?: {
        readonly byteOffset?: number;
        readonly byteLength: number;
        readonly byteStride: number;
        readonly count: number;
        readonly mode: string;
        readonly filter?: string;
      };
    };
  }>;
}

const COMPONENTS: Readonly<Record<string, number>> = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
  MAT4: 16,
};

/** Poses a compiled character GLB on the CPU, in glTF space (+Y up, +Z forward, metres). */
class PosedGlb {
  readonly json: SkinnedGlbJson;
  private readonly bin: Buffer;
  private readonly decodedViews = new Map<number, Buffer>();
  private readonly parents: Int32Array;
  private readonly positions: Float64Array;
  private readonly joints: Float64Array;
  private readonly weights: Float64Array;
  private readonly inverseBind: Matrix[];
  readonly height: number;

  constructor(modelId: string) {
    const dir = dirname(fileURLToPath(import.meta.url));
    const buf = readFileSync(resolve(dir, "assets", `${modelId}.glb`));
    const jsonLength = buf.readUInt32LE(12);
    this.json = JSON.parse(buf.subarray(20, 20 + jsonLength).toString("utf8")) as SkinnedGlbJson;
    this.bin = buf.subarray(20 + jsonLength + 8);
    this.parents = new Int32Array(this.json.nodes.length).fill(-1);
    this.json.nodes.forEach((node, i) => {
      for (const child of node.children ?? []) this.parents[child] = i;
    });
    const attributes = this.json.meshes[0]?.primitives[0]?.attributes ?? {};
    this.positions = this.read(attributes["POSITION"] ?? -1);
    this.joints = this.read(attributes["JOINTS_0"] ?? -1);
    this.weights = this.read(attributes["WEIGHTS_0"] ?? -1);
    const bind = this.read(this.json.skins[0]?.inverseBindMatrices ?? -1);
    this.inverseBind = Array.from({ length: bind.length / 16 }, (_, i) =>
      Matrix.FromArray(bind, i * 16),
    );
    let top = 0;
    for (let i = 1; i < this.positions.length; i += 3) top = Math.max(top, this.positions[i] ?? 0);
    this.height = top;
  }

  /** A compressed bufferView, decoded with the reference decoder; others are read in place. */
  private decodedView(index: number): Buffer | undefined {
    const packed = this.json.bufferViews[index]?.extensions?.EXT_meshopt_compression;
    if (!packed) return undefined;
    const cached = this.decodedViews.get(index);
    if (cached) return cached;
    const decoded = Buffer.alloc(packed.count * packed.byteStride);
    const start = packed.byteOffset ?? 0;
    MeshoptDecoder.decodeGltfBuffer(
      decoded,
      packed.count,
      packed.byteStride,
      this.bin.subarray(start, start + packed.byteLength),
      packed.mode,
      packed.filter,
    );
    this.decodedViews.set(index, decoded);
    return decoded;
  }

  private read(index: number): Float64Array {
    const accessor = this.json.accessors[index];
    if (!accessor) throw new Error(`missing accessor ${String(index)}`);
    const view = this.json.bufferViews[accessor.bufferView];
    const width = COMPONENTS[accessor.type] ?? 1;
    const size = { 5121: 1, 5123: 2, 5126: 4 }[accessor.componentType] ?? 4;
    const stride = view?.byteStride ?? width * size;
    const decoded = this.decodedView(accessor.bufferView);
    const bytes = decoded ?? this.bin;
    const base = (decoded ? 0 : (view?.byteOffset ?? 0)) + (accessor.byteOffset ?? 0);
    const out = new Float64Array(accessor.count * width);
    for (let i = 0; i < accessor.count; i += 1) {
      for (let c = 0; c < width; c += 1) {
        const at = base + i * stride + c * size;
        const raw =
          size === 4
            ? bytes.readFloatLE(at)
            : size === 2
              ? bytes.readUInt16LE(at)
              : bytes.readUInt8(at);
        out[i * width + c] = accessor.normalized ? raw / (size === 2 ? 65535 : 255) : raw;
      }
    }
    return out;
  }

  clip(name: string): SkinnedGlbJson["animations"][number] {
    const clip = this.json.animations.find((a) => a.name === name);
    if (!clip) throw new Error(`missing clip ${name}`);
    return clip;
  }

  duration(name: string): number {
    return Math.max(...this.clip(name).samplers.map((s) => this.read(s.input).at(-1) ?? 0));
  }

  worlds(clipName: string, time: number): Matrix[] {
    const local = this.json.nodes.map((n) => ({
      t: Vector3.FromArray(n.translation ?? [0, 0, 0]),
      r: Quaternion.FromArray(n.rotation ?? [0, 0, 0, 1]),
      s: Vector3.FromArray(n.scale ?? [1, 1, 1]),
    }));
    const clip = this.clip(clipName);
    for (const channel of clip.channels) {
      const sampler = clip.samplers[channel.sampler];
      const target = local[channel.target.node];
      if (!sampler || !target) throw new Error("bad channel");
      const times = this.read(sampler.input);
      const values = this.read(sampler.output);
      let k = 0;
      while (k < times.length - 2 && (times[k + 1] ?? 0) <= time) k += 1;
      const t0 = times[k] ?? 0;
      const t1 = times[k + 1] ?? t0;
      const f = t1 > t0 ? Math.min(1, Math.max(0, (time - t0) / (t1 - t0))) : 0;
      const k1 = Math.min(k + 1, times.length - 1);
      if (channel.target.path === "rotation") {
        target.r = Quaternion.Slerp(
          Quaternion.FromArray(values, k * 4),
          Quaternion.FromArray(values, k1 * 4),
          f,
        );
      } else if (channel.target.path === "translation") {
        target.t = Vector3.Lerp(
          Vector3.FromArray(values, k * 3),
          Vector3.FromArray(values, k1 * 3),
          f,
        );
      } else {
        throw new Error(`unexpected ${channel.target.path} track`);
      }
    }
    const world: Matrix[] = [];
    const solve = (i: number): Matrix => {
      const done = world[i];
      if (done) return done;
      const l = local[i];
      if (!l) throw new Error("bad node");
      const m = Matrix.Compose(l.s, l.r, l.t);
      const parent = this.parents[i] ?? -1;
      return (world[i] = parent >= 0 ? m.multiply(solve(parent)) : m);
    };
    local.forEach((_, i) => solve(i));
    return world;
  }

  node(name: string): number {
    return this.json.nodes.findIndex((n) => n.name === name);
  }

  parentName(name: string): string | undefined {
    return this.json.nodes[this.parents[this.node(name)] ?? -1]?.name;
  }

  /** Skinned vertex positions, xyz interleaved. */
  skin(clipName: string, time: number): Float64Array {
    const world = this.worlds(clipName, time);
    const palette = (this.json.skins[0]?.joints ?? []).map((joint, i) =>
      (this.inverseBind[i] ?? Matrix.Identity()).multiply(world[joint] ?? Matrix.Identity()),
    );
    const out = new Float64Array(this.positions.length);
    const p = new Vector3();
    for (let v = 0; v < out.length / 3; v += 1) {
      const rest = Vector3.FromArray(this.positions, v * 3);
      for (let k = 0; k < 4; k += 1) {
        const weight = this.weights[v * 4 + k] ?? 0;
        const m = palette[this.joints[v * 4 + k] ?? 0];
        if (weight <= 0 || !m) continue;
        Vector3.TransformCoordinatesToRef(rest, m, p);
        out[v * 3] = (out[v * 3] ?? 0) + p.x * weight;
        out[v * 3 + 1] = (out[v * 3 + 1] ?? 0) + p.y * weight;
        out[v * 3 + 2] = (out[v * 3 + 2] ?? 0) + p.z * weight;
      }
    }
    return out;
  }

  /** Vertices of the sole: skinned mostly to one foot and touching the ground in the bind pose. */
  sole(footName: string): number[] {
    const joint = this.json.skins[0]?.joints.indexOf(this.node(footName)) ?? -1;
    const picked: number[] = [];
    for (let v = 0; v < this.positions.length / 3; v += 1) {
      if ((this.positions[v * 3 + 1] ?? 1) > 0.02 * this.height) continue;
      let weight = 0;
      for (let k = 0; k < 4; k += 1) {
        if (this.joints[v * 4 + k] === joint) weight += this.weights[v * 4 + k] ?? 0;
      }
      if (weight > 0.9) picked.push(v);
    }
    return picked;
  }
}

/** Median backward speed of sole vertices while they touch the ground in the Walk clip. */
function measurePlantedFootSpeed(glb: PosedGlb): { speed: number; contacts: number } {
  const duration = glb.duration("Walk");
  const steps = Math.round(duration * 24);
  const dt = duration / steps;
  const frames = Array.from({ length: steps + 1 }, (_, i) => glb.skin("Walk", i * dt));
  const speeds: number[] = [];
  const contacts = new Set<string>();
  for (const foot of ["Foot_L", "Foot_R"]) {
    const sole = glb.sole(foot);
    for (let i = 0; i < steps; i += 1) {
      const a = frames[i];
      const b = frames[i + 1];
      for (const v of sole) {
        const touching = 0.012 * glb.height;
        if (!a || !b || (a[v * 3 + 1] ?? 1) > touching || (b[v * 3 + 1] ?? 1) > touching) continue;
        speeds.push(((a[v * 3 + 2] ?? 0) - (b[v * 3 + 2] ?? 0)) / dt);
        contacts.add(`${foot}${String(i)}`);
      }
    }
  }
  speeds.sort((x, y) => x - y);
  return { speed: speeds[speeds.length >> 1] ?? 0, contacts: contacts.size };
}

function heightsOf(vertices: Float64Array): number[] {
  const ys: number[] = [];
  for (let i = 1; i < vertices.length; i += 3) ys.push(vertices[i] ?? 0);
  return ys.sort((a, b) => a - b);
}

const ZOMBIE_IDS = TOXIC_MODEL_IDS.filter((id) => id.startsWith("zombie-"));
const COMMANDO_IDS = TOXIC_MODEL_IDS.filter((id) => id.startsWith("commando-"));

describe("Sludge Squad compiled character animation", async () => {
  await MeshoptDecoder.ready;
  it.each([...ZOMBIE_IDS, ...COMMANDO_IDS, "slob-boss" as const])(
    "%s plants its feet at the published walk stride",
    (id) => {
      const { speed, contacts } = measurePlantedFootSpeed(new PosedGlb(id));
      const published = MODEL_WALK_STRIDE_MPS[id] ?? 0;
      expect(contacts).toBeGreaterThanOrEqual(6);
      expect(Math.abs(speed / published - 1)).toBeLessThan(0.02);
    },
  );

  it.each([
    ...ZOMBIE_IDS.flatMap((id) => [[id, "Death"] as const, [id, "Death_B"] as const]),
    ["slob-boss", "Death"] as const,
  ])("%s %s falls from standing and ends lying still on the ground", (id, clip) => {
    const glb = new PosedGlb(id);
    const h = glb.height;
    const end = glb.duration(clip);
    expect(heightsOf(glb.skin(clip, 0)).at(-1)).toBeGreaterThan(0.75 * h);

    const last = glb.skin(clip, end);
    const heights = heightsOf(last);
    // Rests on the ground (neither floating nor sunk) and nothing but a bent knee or a pack is up.
    expect(heights[0]).toBeGreaterThan(-0.025 * h);
    expect(heights[0]).toBeLessThan(0.01 * h);
    expect(heights[Math.floor(heights.length * 0.9)]).toBeLessThan(0.33 * h);
    const world = glb.worlds(clip, end);
    for (const joint of ["Pelvis", "Chest", "Head"]) {
      // 0.35: the Skunk comes to rest on top of its tanks.
      expect(world[glb.node(joint)]?.getTranslation().y).toBeLessThan(0.35 * h);
    }

    // Held on its last frame by the runtime: it must already have stopped moving.
    const before = glb.skin(clip, end - 1 / 24);
    let worst = 0;
    for (let i = 0; i < last.length; i += 1) {
      worst = Math.max(worst, Math.abs((last[i] ?? 0) - (before[i] ?? 0)));
    }
    expect(worst * 24).toBeLessThan(0.25 * h);
  });

  it("strips constant scale and bone-translation tracks from every character clip", () => {
    for (const id of [...ZOMBIE_IDS, ...COMMANDO_IDS, "slob-boss", "npc-leon"] as const) {
      const { json } = new PosedGlb(id);
      for (const clip of json.animations) {
        const extra = clip.channels.filter(
          (c) =>
            c.target.path !== "rotation" &&
            !(c.target.path === "translation" && json.nodes[c.target.node]?.name === "Pelvis"),
        );
        expect(extra, `${id} ${clip.name}`).toHaveLength(0);
      }
    }
  });

  it.each(COMMANDO_IDS)("%s points WeaponSocket_R forward and upright in every clip", (id) => {
    const glb = new PosedGlb(id);
    expect(glb.parentName("WeaponSocket_R")).toBe("Forearm_R");
    for (const [clip, minForward] of [
      ["Idle", 0.75], // low ready
      ["Walk", 0.95],
      ["Attack", 0.95],
    ] as const) {
      const duration = glb.duration(clip);
      for (let i = 0; i <= 6; i += 1) {
        const m = glb.worlds(clip, (duration * i) / 6)[glb.node("WeaponSocket_R")];
        if (!m) throw new Error("no socket");
        expect(Vector3.TransformNormal(new Vector3(0, 0, 1), m).z).toBeGreaterThan(minForward);
        expect(Vector3.TransformNormal(new Vector3(0, 1, 0), m).y).toBeGreaterThan(0.85);
        const grip = m.getTranslation();
        expect(grip.x).toBeLessThan(0); // character's right in glTF space
        expect(grip.y).toBeGreaterThan(0.5 * glb.height);
        expect(grip.z).toBeGreaterThan(0.05);
      }
    }
  });

  it("supports a Tier-1 subset load and a prioritized Tier-2 load with concurrency cap and clean disposal", async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    // Tier-1 IDs are unique and a proper subset of TOXIC_MODEL_IDS
    expect(new Set(TIER1_HUB_MODEL_IDS).size).toBe(TIER1_HUB_MODEL_IDS.length);
    expect(TIER1_HUB_MODEL_IDS.length).toBeGreaterThanOrEqual(25);
    expect(TIER1_HUB_MODEL_IDS.length).toBeLessThan(TOXIC_MODEL_IDS.length);
    for (const id of TIER1_HUB_MODEL_IDS) {
      expect(TOXIC_MODEL_IDS).toContain(id);
    }

    const baseLoader = createMockAssetLoader();
    const onAllLoaded = vi.fn();
    const catalog = new ToxicModelCatalog(scene, {
      loader: baseLoader,
      autoLoad: false,
      onAllLoaded,
    });

    // 1. Load only Tier-1 via concurrent queue -> isReady stays false until Tier-2 completes
    const tier1Ok = await catalog.load({
      ids: TIER1_HUB_MODEL_IDS,
      concurrency: 6,
    }).promise;
    expect(tier1Ok).toBe(true);
    expect(TIER1_HUB_MODEL_IDS.every((id) => catalog.isLoaded(id))).toBe(true);
    expect(catalog.getLoadedCount()).toBe(TIER1_HUB_MODEL_IDS.length);
    expect(catalog.isReady()).toBe(false);
    expect(onAllLoaded).not.toHaveBeenCalled();

    const remaining = catalog.getRemainingIds();
    expect(remaining.length).toBe(TOXIC_MODEL_IDS.length - TIER1_HUB_MODEL_IDS.length);

    // 2. Stream remaining Tier-2 models with explicit concurrency & prioritize() verification
    const deferredCatalog = new ToxicModelCatalog(scene, {
      loader: (source, targetScene) => baseLoader(source, targetScene),
      autoLoad: false,
    });
    const pendingGate = new Map<string, () => void>();
    let inFlight = 0;
    let maxInFlight = 0;
    const startOrder: string[] = [];

    const gatedCatalog = new ToxicModelCatalog(scene, {
      loader: (source, targetScene) => {
        const srcStr = typeof source === "string" ? source : "buf";
        const id = TOXIC_MODEL_IDS.find((m) => srcStr.includes(m)) ?? srcStr;
        startOrder.push(id);
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        return new Promise<AssetContainer>((resolve) => {
          pendingGate.set(id, () => {
            inFlight -= 1;
            void baseLoader(source, targetScene).then(resolve);
          });
        });
      },
      autoLoad: false,
    });

    const stream = gatedCatalog.load({
      ids: ["zombie-roamer", "zombie-sprinter", "zombie-nuker", "slob-boss", "extraction-chopper"],
      concurrency: 2,
    });
    expect(maxInFlight).toBe(2);
    expect(startOrder).toEqual(["zombie-roamer", "zombie-sprinter"]);
    // Prioritize extraction-chopper ahead of zombie-nuker and slob-boss
    expect(stream.prioritize("extraction-chopper")).toBe(true);
    expect(stream.prioritize("zombie-roamer")).toBe(false);

    pendingGate.get("zombie-roamer")?.();
    pendingGate.delete("zombie-roamer");
    for (let i = 0; i < 10; i += 1) {
      await Promise.resolve();
    }
    expect(startOrder[2]).toBe("extraction-chopper");

    // Disposing catalog cancels active background stream cleanly
    gatedCatalog.dispose();
    for (const release of pendingGate.values()) {
      release();
    }
    pendingGate.clear();
    expect(await stream.promise).toBe(false);

    // Finish Tier-2 on main catalog -> flips isReady() & fires onAllLoaded once
    const tier2Stream = catalog.load({ ids: remaining, concurrency: 4 });
    expect(await tier2Stream.promise).toBe(true);
    expect(catalog.isReady()).toBe(true);
    expect(catalog.getLoadedCount()).toBe(TOXIC_MODEL_IDS.length);
    expect(onAllLoaded).toHaveBeenCalledOnce();

    deferredCatalog.dispose();
    catalog.dispose();
    scene.dispose();
    engine.dispose();
  });
});
