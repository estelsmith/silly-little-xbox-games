import type { Camera } from "@babylonjs/core/Cameras/camera";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import type { ToxicModelCatalog } from "./modelCatalog.ts";
import type { ToxicCommandoSimulation } from "./simulation.ts";
import type { ToxicModelId, WeaponId } from "./types.ts";

type ViewmodelSlotId = WeaponId | "wonderboy-bat";

interface WeaponPoseConfig {
  readonly hipX: number;
  readonly hipY: number;
  readonly hipZ: number;
  readonly adsX: number;
  readonly adsY: number;
  readonly adsZ: number;
  readonly muzzleX: number;
  readonly muzzleY: number;
  readonly muzzleZ: number;
  readonly scale: number;
}

const WEAPON_POSE_CONFIGS: Readonly<Record<WeaponId, WeaponPoseConfig>> = {
  "assault-rifle": {
    hipX: 0.25,
    hipY: -0.22,
    hipZ: 0.44,
    adsX: 0.0,
    adsY: -0.13,
    adsZ: 0.24,
    muzzleX: 0.0,
    muzzleY: 0.064,
    muzzleZ: 0.52,
    scale: 1.0,
  },
  "holo-shotgun": {
    hipX: 0.26,
    hipY: -0.23,
    hipZ: 0.46,
    adsX: 0.0,
    adsY: -0.141,
    adsZ: 0.25,
    muzzleX: 0.0,
    muzzleY: 0.068,
    muzzleZ: 0.56,
    scale: 1.0,
  },
  flamethrower: {
    hipX: 0.27,
    hipY: -0.24,
    hipZ: 0.48,
    adsX: 0.0,
    adsY: -0.175,
    adsZ: 0.34,
    muzzleX: 0.0,
    muzzleY: 0.068,
    muzzleZ: 0.58,
    scale: 1.0,
  },
};

const VIEWMODEL_RENDERING_GROUP = 1;
const MELEE_TOTAL_DURATION_SEC = 0.32;

interface ViewmodelSlotRig {
  readonly id: ViewmodelSlotId;
  readonly root: TransformNode;
  readonly fallbacks: Mesh[];
  instance: ModelInstance | null;
  usingModel: boolean;
}

function assignViewmodelRenderingGroup(node: TransformNode): void {
  for (const mesh of node.getChildMeshes(false)) {
    mesh.isPickable = false;
    mesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export class ToxicViewmodelRenderer {
  private readonly scene: Scene;
  private readonly catalog: ToxicModelCatalog;

  private readonly viewmodelRoot: TransformNode;
  private readonly gunRigPivot: TransformNode;
  private readonly batRigPivot: TransformNode;
  private readonly handsRoot: TransformNode;
  private readonly muzzleFlashNode: TransformNode;
  private readonly muzzleFlashCore: Mesh;
  private readonly muzzleFlashSpike: Mesh;
  private readonly muzzleFlashSpark: Mesh;
  private readonly muzzleFlashStarH: Mesh;
  private readonly muzzleFlashStarV: Mesh;
  private readonly muzzleFlashStarD1: Mesh;
  private readonly muzzleFlashStarD2: Mesh;
  private readonly gunFlashMeshes: readonly Mesh[];
  private readonly flameConeMesh: Mesh;
  private readonly flameInnerConeMesh: Mesh;

  private readonly slots: Readonly<Record<ViewmodelSlotId, ViewmodelSlotRig>>;
  private readonly handsFallbacks: Mesh[] = [];
  private readonly handsFallbackMaterials: StandardMaterial[] = [];
  private handsInstance: ModelInstance | null = null;
  private handsUsingModel = false;

  private readonly ownedMaterials: StandardMaterial[] = [];
  private readonly fallbackMaterials: StandardMaterial[] = [];
  private readonly ownedMeshes: Mesh[] = [];

  private readonly muzzleFlashMat: StandardMaterial;
  private readonly muzzleHotMat: StandardMaterial;
  private readonly flameConeMat: StandardMaterial;
  private readonly flameInnerMat: StandardMaterial;

  private lastWorldRevision = -1;
  private smoothAds = 0;
  private smoothReloadDip = 0;
  private visibleCached: boolean | null = null;
  private activeGunCached: WeaponId | null = null;
  private meleeActiveCached: boolean | null = null;
  private muzzleFlashEnabledCached = false;
  private flameModeCached = false;
  private disposed = false;

  constructor(scene: Scene, camera: Camera, catalog: ToxicModelCatalog) {
    this.scene = scene;
    this.catalog = catalog;

    // Clear depth buffer before rendering viewmodels so FPS weapons never clip into walls/zombies
    scene.setRenderingAutoClearDepthStencil(VIEWMODEL_RENDERING_GROUP, true, true, false);

    this.viewmodelRoot = new TransformNode("toxic-vm-root", scene);
    this.viewmodelRoot.parent = camera;

    this.gunRigPivot = new TransformNode("toxic-vm-gun-pivot", scene);
    this.gunRigPivot.parent = this.viewmodelRoot;

    this.batRigPivot = new TransformNode("toxic-vm-bat-pivot", scene);
    this.batRigPivot.parent = this.viewmodelRoot;
    this.batRigPivot.setEnabled(false);

    // Shared procedural fallback materials (high-contrast 10-foot silhouettes)
    const matDark = this.makeMat("vm-fb-dark", "#212529", 0.35, 4, this.fallbackMaterials);
    const matOrange = this.makeMat("vm-fb-orange", "#D94A22", 0.3, 4, this.fallbackMaterials);
    const matYellow = this.makeMat("vm-fb-yellow", "#E0B84C", 0.3, 4, this.fallbackMaterials);
    const matAcid = this.makeMat("vm-fb-acid", "#4CC438", 0.35, 4, this.fallbackMaterials);
    const matCrimson = this.makeMat("vm-fb-crimson", "#C92424", 0.3, 4, this.fallbackMaterials);
    const matSteel = this.makeMat("vm-fb-steel", "#94A3B8", 0.5, 4, this.fallbackMaterials);
    const matSleeve = this.makeMat("vm-fb-sleeve", "#262E36", 0.15, 4, this.handsFallbackMaterials);
    const matGlove = this.makeMat("vm-fb-glove", "#1A1E24", 0.12, 4, this.ownedMaterials);

    // Dedicated tactical hands rig attached to gunRigPivot (swapped to tactical-hands.glb on load)
    this.handsRoot = new TransformNode("vm-slot-tactical-hands", scene);
    this.handsRoot.parent = this.gunRigPivot;

    // Fallback gloved right hand & rolled sleeve anchoring weapon grip until tactical-hands loads
    const glove = CreateBox("vm-glove", { width: 0.082, height: 0.09, depth: 0.12 }, scene);
    glove.parent = this.handsRoot;
    glove.position.set(0.01, -0.045, 0.01);
    glove.material = matGlove;
    glove.isPickable = false;
    glove.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.handsFallbacks.push(glove);

    const forearm = CreateBox("vm-forearm", { width: 0.095, height: 0.095, depth: 0.32 }, scene);
    forearm.parent = this.handsRoot;
    forearm.position.set(0.07, -0.12, -0.14);
    forearm.rotation.set(0.24, -0.26, 0.08);
    forearm.material = matSleeve;
    forearm.isPickable = false;
    forearm.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.handsFallbacks.push(forearm);

    // Gloved hand gripping the Wonderboy bat
    const batGlove = CreateBox("vm-bat-glove", { width: 0.09, height: 0.1, depth: 0.11 }, scene);
    batGlove.parent = this.batRigPivot;
    batGlove.position.set(0, -0.01, 0);
    batGlove.material = matGlove;
    batGlove.isPickable = false;
    batGlove.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.ownedMeshes.push(batGlove);

    // Build all 4 weapon slots with open-sight procedural fallbacks ready immediately
    const arSlot = this.createWeaponSlot("assault-rifle", this.gunRigPivot, [
      this.makeFallbackBox("vm-ar-body", 0.055, 0.09, 0.44, 0, 0.05, 0.16, matDark),
      this.makeFallbackBox("vm-ar-guard", 0.068, 0.055, 0.22, 0, 0.055, 0.26, matOrange),
      this.makeFallbackBox("vm-ar-barrel", 0.025, 0.025, 0.24, 0, 0.064, 0.44, matSteel),
      this.makeFallbackBox("vm-ar-optic-l", 0.008, 0.042, 0.07, -0.024, 0.13, 0.06, matDark),
      this.makeFallbackBox("vm-ar-optic-r", 0.008, 0.042, 0.07, 0.024, 0.13, 0.06, matDark),
      this.makeFallbackBox("vm-ar-optic-t", 0.056, 0.008, 0.07, 0, 0.155, 0.06, matDark),
    ]);

    const sgSlot = this.createWeaponSlot("holo-shotgun", this.gunRigPivot, [
      this.makeFallbackBox("vm-sg-body", 0.068, 0.095, 0.56, 0, 0.052, 0.2, matDark),
      this.makeFallbackBox("vm-sg-pump", 0.078, 0.055, 0.19, 0, 0.018, 0.28, matYellow),
      this.makeFallbackBox("vm-sg-holo-l", 0.008, 0.054, 0.08, -0.028, 0.141, 0.07, matYellow),
      this.makeFallbackBox("vm-sg-holo-r", 0.008, 0.054, 0.08, 0.028, 0.141, 0.07, matYellow),
      this.makeFallbackBox("vm-sg-holo-t", 0.064, 0.01, 0.08, 0, 0.172, 0.07, matYellow),
    ]);

    const flSlot = this.createWeaponSlot("flamethrower", this.gunRigPivot, [
      this.makeFallbackBox("vm-fl-body", 0.09, 0.11, 0.52, 0, 0.055, 0.2, matDark),
      this.makeFallbackBox("vm-fl-tank-l", 0.065, 0.085, 0.28, -0.075, 0.045, 0.16, matAcid),
      this.makeFallbackBox("vm-fl-tank-r", 0.065, 0.085, 0.28, 0.075, 0.045, 0.16, matAcid),
      this.makeFallbackBox("vm-fl-nozzle", 0.042, 0.042, 0.2, 0, 0.065, 0.5, matOrange),
    ]);

    const batSlot = this.createWeaponSlot("wonderboy-bat", this.batRigPivot, [
      this.makeFallbackCylinder("vm-bat-barrel", 0.68, 0.082, 0.036, 0, 0.34, 0.06, matDark),
      this.makeFallbackCylinder("vm-bat-crown", 0.12, 0.048, 0.084, 0, 0.68, 0.11, matCrimson),
      this.makeFallbackBox("vm-bat-bolt", 0.13, 0.025, 0.025, 0, 0.56, 0.09, matSteel),
    ]);

    this.slots = {
      "assault-rifle": arSlot,
      "holo-shotgun": sgSlot,
      flamethrower: flSlot,
      "wonderboy-bat": batSlot,
    };

    // Pure-emissive muzzle flash & multi-tone flamethrower plume attached to gunRigPivot
    this.muzzleFlashMat = new StandardMaterial("vm-muzzle-mat", scene);
    this.muzzleFlashMat.disableLighting = true;
    this.muzzleFlashMat.emissiveColor = Color3.FromHexString("#FFAE2B");
    this.muzzleFlashMat.alpha = 0.92;
    this.muzzleFlashMat.freeze();
    this.ownedMaterials.push(this.muzzleFlashMat);

    this.muzzleHotMat = new StandardMaterial("vm-muzzle-hot-mat", scene);
    this.muzzleHotMat.disableLighting = true;
    this.muzzleHotMat.emissiveColor = Color3.FromHexString("#FFF6CC");
    this.muzzleHotMat.alpha = 0.96;
    this.muzzleHotMat.freeze();
    this.ownedMaterials.push(this.muzzleHotMat);

    this.flameConeMat = new StandardMaterial("vm-flame-mat", scene);
    this.flameConeMat.disableLighting = true;
    this.flameConeMat.emissiveColor = Color3.FromHexString("#FF6A14");
    this.flameConeMat.alpha = 0.84;
    this.flameConeMat.freeze();
    this.ownedMaterials.push(this.flameConeMat);

    this.flameInnerMat = new StandardMaterial("vm-flame-inner-mat", scene);
    this.flameInnerMat.disableLighting = true;
    this.flameInnerMat.emissiveColor = Color3.FromHexString("#FFE44D");
    this.flameInnerMat.alpha = 0.92;
    this.flameInnerMat.freeze();
    this.ownedMaterials.push(this.flameInnerMat);

    this.muzzleFlashNode = new TransformNode("vm-muzzle-node", scene);
    this.muzzleFlashNode.parent = this.gunRigPivot;
    this.muzzleFlashNode.setEnabled(false);

    this.muzzleFlashCore = CreateSphere("vm-muzzle-core", { diameter: 0.15, segments: 6 }, scene);
    this.muzzleFlashCore.parent = this.muzzleFlashNode;
    this.muzzleFlashCore.material = this.muzzleFlashMat;
    this.muzzleFlashCore.isPickable = false;
    this.muzzleFlashCore.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.ownedMeshes.push(this.muzzleFlashCore);

    this.muzzleFlashSpike = CreateCylinder(
      "vm-muzzle-spike",
      { height: 0.32, diameterTop: 0.01, diameterBottom: 0.13, tessellation: 6 },
      scene,
    );
    this.muzzleFlashSpike.parent = this.muzzleFlashNode;
    this.muzzleFlashSpike.rotation.x = Math.PI * 0.5;
    this.muzzleFlashSpike.position.z = 0.14;
    this.muzzleFlashSpike.material = this.muzzleFlashMat;
    this.muzzleFlashSpike.isPickable = false;
    this.muzzleFlashSpike.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.ownedMeshes.push(this.muzzleFlashSpike);

    // Bright white-yellow inner spark + volumetric 4-point/diagonal cross-star fins
    this.muzzleFlashSpark = CreateSphere(
      "vm-muzzle-spark",
      { diameter: 0.095, segments: 6 },
      scene,
    );
    this.muzzleFlashSpark.parent = this.muzzleFlashNode;
    this.muzzleFlashSpark.position.z = 0.03;
    this.muzzleFlashSpark.material = this.muzzleHotMat;
    this.muzzleFlashSpark.isPickable = false;
    this.muzzleFlashSpark.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.ownedMeshes.push(this.muzzleFlashSpark);

    this.muzzleFlashStarH = CreateBox(
      "vm-muzzle-star-h",
      { width: 0.34, height: 0.032, depth: 0.045 },
      scene,
    );
    this.muzzleFlashStarH.parent = this.muzzleFlashNode;
    this.muzzleFlashStarH.position.z = 0.04;
    this.muzzleFlashStarH.material = this.muzzleHotMat;
    this.muzzleFlashStarH.isPickable = false;
    this.muzzleFlashStarH.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.ownedMeshes.push(this.muzzleFlashStarH);

    this.muzzleFlashStarV = CreateBox(
      "vm-muzzle-star-v",
      { width: 0.032, height: 0.34, depth: 0.045 },
      scene,
    );
    this.muzzleFlashStarV.parent = this.muzzleFlashNode;
    this.muzzleFlashStarV.position.z = 0.04;
    this.muzzleFlashStarV.material = this.muzzleHotMat;
    this.muzzleFlashStarV.isPickable = false;
    this.muzzleFlashStarV.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.ownedMeshes.push(this.muzzleFlashStarV);

    this.muzzleFlashStarD1 = CreateBox(
      "vm-muzzle-star-d1",
      { width: 0.26, height: 0.024, depth: 0.035 },
      scene,
    );
    this.muzzleFlashStarD1.parent = this.muzzleFlashNode;
    this.muzzleFlashStarD1.position.z = 0.045;
    this.muzzleFlashStarD1.rotation.z = Math.PI * 0.25;
    this.muzzleFlashStarD1.material = this.muzzleFlashMat;
    this.muzzleFlashStarD1.isPickable = false;
    this.muzzleFlashStarD1.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.ownedMeshes.push(this.muzzleFlashStarD1);

    this.muzzleFlashStarD2 = CreateBox(
      "vm-muzzle-star-d2",
      { width: 0.26, height: 0.024, depth: 0.035 },
      scene,
    );
    this.muzzleFlashStarD2.parent = this.muzzleFlashNode;
    this.muzzleFlashStarD2.position.z = 0.045;
    this.muzzleFlashStarD2.rotation.z = -Math.PI * 0.25;
    this.muzzleFlashStarD2.material = this.muzzleFlashMat;
    this.muzzleFlashStarD2.isPickable = false;
    this.muzzleFlashStarD2.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.ownedMeshes.push(this.muzzleFlashStarD2);

    this.gunFlashMeshes = [
      this.muzzleFlashCore,
      this.muzzleFlashSpike,
      this.muzzleFlashSpark,
      this.muzzleFlashStarH,
      this.muzzleFlashStarV,
      this.muzzleFlashStarD1,
      this.muzzleFlashStarD2,
    ];

    this.flameConeMesh = CreateCylinder(
      "vm-flame-cone",
      { height: 1.4, diameterTop: 0.52, diameterBottom: 0.07, tessellation: 8 },
      scene,
    );
    this.flameConeMesh.parent = this.muzzleFlashNode;
    this.flameConeMesh.rotation.x = Math.PI * 0.5;
    this.flameConeMesh.position.z = 0.72;
    this.flameConeMesh.material = this.flameConeMat;
    this.flameConeMesh.isPickable = false;
    this.flameConeMesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.flameConeMesh.setEnabled(false);
    this.ownedMeshes.push(this.flameConeMesh);

    // Fiery bright yellow inner jet core layered inside the outer orange flame cone
    this.flameInnerConeMesh = CreateCylinder(
      "vm-flame-inner-cone",
      { height: 0.96, diameterTop: 0.24, diameterBottom: 0.045, tessellation: 8 },
      scene,
    );
    this.flameInnerConeMesh.parent = this.muzzleFlashNode;
    this.flameInnerConeMesh.rotation.x = Math.PI * 0.5;
    this.flameInnerConeMesh.position.z = 0.52;
    this.flameInnerConeMesh.material = this.flameInnerMat;
    this.flameInnerConeMesh.isPickable = false;
    this.flameInnerConeMesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    this.flameInnerConeMesh.setEnabled(false);
    this.ownedMeshes.push(this.flameInnerConeMesh);

    this.rebuildFromModels();
  }

  private makeMat(
    name: string,
    hex: string,
    spec: number,
    maxLights: number,
    bucket: StandardMaterial[],
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    mat.specularColor = new Color3(spec, spec, spec);
    mat.specularPower = 32;
    mat.maxSimultaneousLights = maxLights;
    mat.freeze();
    bucket.push(mat);
    return mat;
  }

  private setMuzzleFlashEnabled(enabled: boolean): void {
    if (this.muzzleFlashEnabledCached !== enabled) {
      this.muzzleFlashEnabledCached = enabled;
      this.muzzleFlashNode.setEnabled(enabled);
    }
  }

  private setFlameMode(isFlamer: boolean): void {
    if (this.flameModeCached !== isFlamer) {
      this.flameModeCached = isFlamer;
      this.flameConeMesh.setEnabled(isFlamer);
      this.flameInnerConeMesh.setEnabled(isFlamer);
      for (const mesh of this.gunFlashMeshes) {
        mesh.setEnabled(!isFlamer);
      }
    }
  }

  private makeFallbackBox(
    name: string,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    mat: StandardMaterial,
  ): Mesh {
    const mesh = CreateBox(name, { width, height, depth }, this.scene);
    mesh.position.set(x, y, z);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    return mesh;
  }

  private makeFallbackCylinder(
    name: string,
    height: number,
    diameterTop: number,
    diameterBottom: number,
    x: number,
    y: number,
    z: number,
    mat: StandardMaterial,
  ): Mesh {
    const mesh = CreateCylinder(
      name,
      { height, diameterTop, diameterBottom, tessellation: 8 },
      this.scene,
    );
    mesh.position.set(x, y, z);
    mesh.rotation.x = 0.24;
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
    return mesh;
  }

  private createWeaponSlot(
    id: ViewmodelSlotId,
    parent: TransformNode,
    fallbacks: Mesh[],
  ): ViewmodelSlotRig {
    const root = new TransformNode(`vm-slot-${id}`, this.scene);
    root.parent = parent;
    for (const fb of fallbacks) {
      fb.parent = root;
    }
    return {
      id,
      root,
      fallbacks,
      instance: null,
      usingModel: false,
    };
  }

  rebuildFromModels(): void {
    if (this.disposed) {
      return;
    }

    const ids: readonly ViewmodelSlotId[] = [
      "assault-rifle",
      "holo-shotgun",
      "flamethrower",
      "wonderboy-bat",
    ];
    for (const id of ids) {
      const slot = this.slots[id];
      if (slot.usingModel) {
        continue;
      }
      const modelId: ToxicModelId = id;
      if (!this.catalog.isLoaded(modelId)) {
        continue;
      }
      const inst = this.catalog.instantiate(modelId, {
        namePrefix: `vm-${id}`,
        freezeWorldMatrix: false,
      });
      if (!inst) {
        continue;
      }
      inst.root.parent = slot.root;
      inst.root.position.set(0, 0, 0);
      inst.root.rotation.set(0, 0, 0);
      assignViewmodelRenderingGroup(inst.root);
      slot.instance = inst;
      slot.usingModel = true;

      for (const fb of slot.fallbacks) {
        fb.dispose();
      }
      slot.fallbacks.length = 0;
    }

    if (this.fallbackMaterials.length > 0 && ids.every((id) => this.slots[id].usingModel)) {
      for (const mat of this.fallbackMaterials) {
        mat.dispose();
      }
      this.fallbackMaterials.length = 0;
    }

    // Swap blocky fallback glove & forearm boxes for the sculpted tactical-hands .glb model
    if (!this.handsUsingModel && this.catalog.isLoaded("tactical-hands")) {
      const inst = this.catalog.instantiate("tactical-hands", {
        namePrefix: "vm-tactical-hands",
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = this.handsRoot;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        assignViewmodelRenderingGroup(inst.root);
        this.handsInstance = inst;
        this.handsUsingModel = true;

        for (const fb of this.handsFallbacks) {
          fb.dispose();
        }
        this.handsFallbacks.length = 0;

        for (const mat of this.handsFallbackMaterials) {
          mat.dispose();
        }
        this.handsFallbackMaterials.length = 0;
      }
    }
  }

  sync(sim: ToxicCommandoSimulation, dtSec: number): void {
    if (this.disposed) {
      return;
    }

    if (sim.worldRevision !== this.lastWorldRevision) {
      this.lastWorldRevision = sim.worldRevision;
      this.smoothAds = sim.player.adsBlend;
      this.smoothReloadDip = 0;
    }

    const shouldShow = sim.mode === "playing" && !sim.player.inVehicle;
    if (this.visibleCached !== shouldShow) {
      this.visibleCached = shouldShow;
      this.viewmodelRoot.setEnabled(shouldShow);
    }
    if (!shouldShow) {
      return;
    }

    const player = sim.player;
    const meleeActive = player.meleeSwingSec > 0;
    if (this.meleeActiveCached !== meleeActive) {
      this.meleeActiveCached = meleeActive;
      this.batRigPivot.setEnabled(meleeActive);
      this.gunRigPivot.setEnabled(!meleeActive);
    }

    if (meleeActive) {
      this.setMuzzleFlashEnabled(false);
      // Dramatic Ref 07 diagonal slash swing across center screen with the WONDERBOY studded bat
      const progress = Math.max(
        0,
        Math.min(1, 1 - player.meleeSwingSec / MELEE_TOTAL_DURATION_SEC),
      );
      const swingCurve = Math.sin(progress * Math.PI);
      const bx = lerp(0.36, -0.34, progress);
      const by = -0.3 + swingCurve * 0.18;
      const bz = 0.42 + swingCurve * 0.16;
      this.batRigPivot.position.set(bx, by, bz);
      this.batRigPivot.rotation.set(
        0.22 + swingCurve * 0.92,
        lerp(-0.45, 0.85, progress),
        lerp(-0.35, 1.48, progress),
      );
      return;
    }

    // Active firearm slot visibility
    const activeWeapon = player.activeWeapon;
    if (this.activeGunCached !== activeWeapon) {
      this.activeGunCached = activeWeapon;
      this.slots["assault-rifle"].root.setEnabled(activeWeapon === "assault-rifle");
      this.slots["holo-shotgun"].root.setEnabled(activeWeapon === "holo-shotgun");
      this.slots.flamethrower.root.setEnabled(activeWeapon === "flamethrower");
    }

    const pose = WEAPON_POSE_CONFIGS[activeWeapon];
    const blendRate = Math.min(1, Math.max(0, dtSec) * 18);
    this.smoothAds = lerp(this.smoothAds, player.adsBlend, blendRate || 1);

    const targetReloadDip = player.reloadingSec > 0 ? 1 : 0;
    this.smoothReloadDip = lerp(
      this.smoothReloadDip,
      targetReloadDip,
      Math.min(1, Math.max(0, dtSec) * 12) || 1,
    );

    // Subtle idle breathing + sprint/walk bob dampened while aiming down sights
    const bobScale = (1 - this.smoothAds * 0.82) * (player.sprinting ? 1.35 : 1);
    const walkSin = Math.sin(player.walkPhase);
    const walkCos = Math.cos(player.walkPhase * 2);
    const breathY = Math.sin(sim.visualTimeSec * 2.1) * 0.004 * (1 - this.smoothAds * 0.7);
    const bobX = walkSin * 0.012 * bobScale;
    const bobY = walkCos * 0.009 * bobScale + breathY;

    const recoil = player.recoilKick;
    const reloadDipY = this.smoothReloadDip * -0.18;
    const reloadTiltX = this.smoothReloadDip * 0.55;
    const reloadTiltZ = this.smoothReloadDip * 0.42;

    const gx = lerp(pose.hipX, pose.adsX, this.smoothAds) + bobX;
    const gy = lerp(pose.hipY, pose.adsY, this.smoothAds) + bobY + reloadDipY + recoil * 0.018;
    const gz = lerp(pose.hipZ, pose.adsZ, this.smoothAds) - recoil * 0.058;

    this.gunRigPivot.position.set(gx, gy, gz);
    this.gunRigPivot.rotation.set(
      -recoil * 0.14 + reloadTiltX,
      lerp(-0.04, 0, this.smoothAds) - walkSin * 0.018 * bobScale,
      lerp(0.02, 0, this.smoothAds) + reloadTiltZ,
    );
    this.gunRigPivot.scaling.set(pose.scale, pose.scale, pose.scale);

    // Muzzle flash / flamethrower jet synced to recoilKick (and continuous stream fire for flamethrower)
    const isFlamer = activeWeapon === "flamethrower";
    const firingFlash =
      player.reloadingSec <= 0 &&
      (isFlamer ? player.fireCooldownSec > 0 || recoil > 0.04 : recoil > 0.28);
    if (firingFlash) {
      this.setMuzzleFlashEnabled(true);
      this.muzzleFlashNode.position.set(pose.muzzleX, pose.muzzleY, pose.muzzleZ);
      this.muzzleFlashNode.rotation.z = sim.visualTimeSec * 42;
      this.setFlameMode(isFlamer);
      if (isFlamer) {
        const pulse = 0.85 + Math.sin(sim.visualTimeSec * 38) * 0.2;
        const innerPulse = 0.88 + Math.cos(sim.visualTimeSec * 47) * 0.22;
        this.flameConeMesh.scaling.set(pulse, 1.0 + recoil * 0.35, pulse);
        this.flameInnerConeMesh.scaling.set(innerPulse, 1.0 + recoil * 0.42, innerPulse);
      } else {
        const flashScale = activeWeapon === "holo-shotgun" ? 1.45 : 1.0;
        const s = flashScale * (0.7 + recoil * 0.55);
        const sparkScale = s * (0.9 + Math.sin(sim.visualTimeSec * 71) * 0.18);
        this.muzzleFlashCore.scaling.set(s, s, s);
        this.muzzleFlashSpike.scaling.set(s, s, s);
        this.muzzleFlashSpark.scaling.set(sparkScale, sparkScale, sparkScale);
        this.muzzleFlashStarH.scaling.set(sparkScale, sparkScale, sparkScale);
        this.muzzleFlashStarV.scaling.set(sparkScale, sparkScale, sparkScale);
        this.muzzleFlashStarD1.scaling.set(s, s, s);
        this.muzzleFlashStarD2.scaling.set(s, s, s);
      }
    } else {
      this.setMuzzleFlashEnabled(false);
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    for (const slot of Object.values(this.slots)) {
      slot.instance?.dispose();
      slot.instance = null;
      for (const fb of slot.fallbacks) {
        fb.dispose();
      }
      slot.fallbacks.length = 0;
      slot.root.dispose();
    }

    this.handsInstance?.dispose();
    this.handsInstance = null;
    for (const fb of this.handsFallbacks) {
      fb.dispose();
    }
    this.handsFallbacks.length = 0;
    for (const mat of this.handsFallbackMaterials) {
      mat.dispose();
    }
    this.handsFallbackMaterials.length = 0;

    for (const mesh of this.ownedMeshes) {
      mesh.dispose();
    }
    this.ownedMeshes.length = 0;

    for (const mat of this.fallbackMaterials) {
      mat.dispose();
    }
    this.fallbackMaterials.length = 0;

    for (const mat of this.ownedMaterials) {
      mat.dispose();
    }
    this.ownedMaterials.length = 0;

    this.handsRoot.dispose();
    this.muzzleFlashNode.dispose();
    this.batRigPivot.dispose();
    this.gunRigPivot.dispose();
    this.viewmodelRoot.dispose();
  }
}
