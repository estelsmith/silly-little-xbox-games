import "@babylonjs/core/Meshes/instancedMesh";
import type { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateIcoSphere } from "@babylonjs/core/Meshes/Builders/icoSphereBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import { DINO_COLOR_PALETTES, DINO_SPECIES_SPECS } from "./constants.ts";
import type { ArkModelCatalog } from "./modelCatalog.ts";
import type {
  ArkSnapshot,
  DinoSnapshot,
  DinoSpeciesId,
  ProjectileKind,
  ProjectileSnapshot,
  ToolTierId,
} from "./types.ts";

interface ArticulatedParts {
  body: TransformNode | null;
  head: TransformNode | null;
  tail: TransformNode | null;
  legL: TransformNode | null;
  legR: TransformNode | null;
  frontLegL: TransformNode | null;
  frontLegR: TransformNode | null;
  headBaseRotX: number;
  tailBaseRotY: number;
  legLBaseRotX: number;
  legRBaseRotX: number;
  frontLegLBaseRotX: number;
  frontLegRBaseRotX: number;
}

type BurstKind = "hit" | "torpor" | "wood" | "stone" | "leaf";

interface DinoRig {
  readonly id: string;
  readonly species: DinoSpeciesId;
  readonly colorVariant: number;
  readonly phase: number;
  readonly root: TransformNode;
  readonly bodyPivot: TransformNode;
  readonly modelAnchor: TransformNode;
  readonly tamedCollar: AbstractMesh;
  readonly saddleRoot: TransformNode;
  readonly riderRoot: TransformNode;
  readonly sleepStarsRoot: TransformNode;
  readonly sleepStars: readonly AbstractMesh[];
  readonly shockwaveRing: Mesh;
  instance: ModelInstance | null;
  fallbackMeshes: Mesh[];
  parts: ArticulatedParts;
  usingCompiled: boolean;
  knockoutRoll: number;
  lastVisible: boolean;
  lastTamed: boolean;
  lastSaddled: boolean;
  lastMounted: boolean;
  lastUnconscious: boolean;
  lastShockwaveActive: boolean;
  lastHp: number;
  lastTorpor: number;
}

interface ProjectileVisual {
  readonly id: string;
  readonly kind: ProjectileKind;
  readonly root: TransformNode;
  readonly meshes: readonly AbstractMesh[];
}

interface ImpactParticle {
  active: boolean;
  readonly mesh: Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  lifetime: number;
  scale: number;
}

interface SpeciesMountAnchor {
  readonly collarY: number;
  readonly collarZ: number;
  readonly collarDiameter: number;
  readonly saddleY: number;
  readonly saddleZ: number;
  readonly saddleScale: number;
  readonly sleepY: number;
  readonly sleepZ: number;
  readonly roarColorHex: string;
}

const SPECIES_ANCHORS: Readonly<Record<DinoSpeciesId, SpeciesMountAnchor>> = {
  dodo: {
    collarY: 0.56,
    collarZ: 0.16,
    collarDiameter: 0.34,
    saddleY: 0.52,
    saddleZ: 0,
    saddleScale: 0.4,
    sleepY: 0.95,
    sleepZ: 0.2,
    roarColorHex: "#ffcb47",
  },
  dilophosaur: {
    collarY: 0.88,
    collarZ: 0.34,
    collarDiameter: 0.38,
    saddleY: 0.82,
    saddleZ: 0,
    saddleScale: 0.55,
    sleepY: 1.15,
    sleepZ: 0.45,
    roarColorHex: "#8cff38",
  },
  parasaur: {
    collarY: 1.62,
    collarZ: 0.85,
    collarDiameter: 0.52,
    saddleY: 1.72,
    saddleZ: 0.05,
    saddleScale: 0.92,
    sleepY: 1.65,
    sleepZ: 0.85,
    roarColorHex: "#40d8ff",
  },
  trike: {
    collarY: 1.48,
    collarZ: 0.72,
    collarDiameter: 0.95,
    saddleY: 1.98,
    saddleZ: -0.08,
    saddleScale: 1.15,
    sleepY: 1.85,
    sleepZ: 0.9,
    roarColorHex: "#ff9b40",
  },
  raptor: {
    collarY: 1.24,
    collarZ: 0.56,
    collarDiameter: 0.44,
    saddleY: 1.38,
    saddleZ: 0.04,
    saddleScale: 0.78,
    sleepY: 1.35,
    sleepZ: 0.65,
    roarColorHex: "#ff8636",
  },
  trex: {
    collarY: 3.12,
    collarZ: 1.55,
    collarDiameter: 1.35,
    saddleY: 3.55,
    saddleZ: 0.15,
    saddleScale: 1.55,
    sleepY: 2.95,
    sleepZ: 1.75,
    roarColorHex: "#ff5a2b",
  },
};

const MAX_PARTICLES = 24;
const COLOR_BLACK = new Color3(0, 0, 0);
const COLOR_LOW_SPEC = new Color3(0.08, 0.08, 0.08);

function createEmptyParts(): ArticulatedParts {
  return {
    body: null,
    head: null,
    tail: null,
    legL: null,
    legR: null,
    frontLegL: null,
    frontLegR: null,
    headBaseRotX: 0,
    tailBaseRotY: 0,
    legLBaseRotX: 0,
    legRBaseRotX: 0,
    frontLegLBaseRotX: 0,
    frontLegRBaseRotX: 0,
  };
}

function normalizeNodeForEuler(node: TransformNode): void {
  if (node.rotationQuaternion) {
    node.rotation.copyFrom(node.rotationQuaternion.toEulerAngles());
    node.rotationQuaternion = null;
  }
}

function matchesPartSuffix(name: string, suffix: string): boolean {
  return name === suffix || name.endsWith(`_${suffix}`);
}

function findArticulatedParts(root: TransformNode): ArticulatedParts {
  const parts = createEmptyParts();
  const candidates: TransformNode[] = [
    ...root.getChildTransformNodes(false),
    ...root.getChildMeshes(false),
  ];

  for (const node of candidates) {
    if (node.name.includes("_primitive")) {
      continue;
    }
    if (!parts.body && matchesPartSuffix(node.name, "Dino_Body")) {
      normalizeNodeForEuler(node);
      parts.body = node;
    } else if (!parts.head && matchesPartSuffix(node.name, "Dino_Head")) {
      normalizeNodeForEuler(node);
      parts.head = node;
      parts.headBaseRotX = node.rotation.x;
    } else if (!parts.tail && matchesPartSuffix(node.name, "Dino_Tail")) {
      normalizeNodeForEuler(node);
      parts.tail = node;
      parts.tailBaseRotY = node.rotation.y;
    } else if (!parts.legL && matchesPartSuffix(node.name, "Dino_LegL")) {
      normalizeNodeForEuler(node);
      parts.legL = node;
      parts.legLBaseRotX = node.rotation.x;
    } else if (!parts.legR && matchesPartSuffix(node.name, "Dino_LegR")) {
      normalizeNodeForEuler(node);
      parts.legR = node;
      parts.legRBaseRotX = node.rotation.x;
    } else if (!parts.frontLegL && matchesPartSuffix(node.name, "Dino_FrontLegL")) {
      normalizeNodeForEuler(node);
      parts.frontLegL = node;
      parts.frontLegLBaseRotX = node.rotation.x;
    } else if (!parts.frontLegR && matchesPartSuffix(node.name, "Dino_FrontLegR")) {
      normalizeNodeForEuler(node);
      parts.frontLegR = node;
      parts.frontLegRBaseRotX = node.rotation.x;
    }
  }

  return parts;
}

function isPrimaryHideMaterial(name: string): boolean {
  return name.includes("Hide") || name.includes("Feathers");
}

/**
 * Renders articulated dinosaurs (with ARK color-region variants, walk/attack/knockout/tamed/saddled/mounted
 * states), the 1st-person Survivor forearm + Wrist Implant + active tool/weapon viewmodel, flying
 * projectiles, and pooled impact burst particles.
 */
export class ArkEntities3D {
  private readonly scene: Scene;
  private readonly catalog: ArkModelCatalog;
  private readonly entitiesRoot: TransformNode;
  private readonly materials: StandardMaterial[] = [];
  private readonly dinoVariantMats = new Map<string, StandardMaterial>();

  // Shared entity materials
  private readonly collarMat: StandardMaterial;
  private readonly sleepStarMat: StandardMaterial;
  private readonly saddleLeatherMat: StandardMaterial;
  private readonly saddleBuckleMat: StandardMaterial;
  private readonly skinMat: StandardMaterial;
  private readonly clothMat: StandardMaterial;
  private readonly tunicMat: StandardMaterial;
  private readonly implantCyanMat: StandardMaterial;
  private readonly implantBezelMat: StandardMaterial;
  private readonly woodMat: StandardMaterial;
  private readonly flintMat: StandardMaterial;
  private readonly rawhideMat: StandardMaterial;
  private readonly tranqTipMat: StandardMaterial;
  private readonly venomMat: StandardMaterial;
  private readonly torchFlameMat: StandardMaterial;
  private readonly foodMeatMat: StandardMaterial;
  private readonly burstMats: Readonly<Record<BurstKind, StandardMaterial>>;
  private readonly shockwaveMats: Readonly<Record<DinoSpeciesId, StandardMaterial>>;

  // Shared hidden prototype meshes for instanced dino accessories, projectiles & particles
  private readonly prototypeMeshes: Mesh[] = [];
  private readonly collarProto: Mesh;
  private readonly saddleSeatProto: Mesh;
  private readonly saddleBackProto: Mesh;
  private readonly saddlePommelProto: Mesh;
  private readonly riderTorsoProto: Mesh;
  private readonly riderHeadProto: Mesh;
  private readonly riderArmProto: Mesh;
  private readonly riderImplantProto: Mesh;
  private readonly sleepStarProto: Mesh;
  private readonly shockwaveProto: Mesh;
  private readonly projSpearShaftProto: Mesh;
  private readonly projSpearTipProto: Mesh;
  private readonly projArrowShaftProto: Mesh;
  private readonly projArrowTipProto: Mesh;
  private readonly projVenomProto: Mesh;
  private readonly projStoneProto: Mesh;
  private readonly particleProto: Mesh;

  // Dynamic maps
  private readonly dinoRigs = new Map<string, DinoRig>();
  private readonly projectileVisuals = new Map<string, ProjectileVisual>();
  private readonly activeProjectileIds = new Set<string>();
  private readonly nodeLastShake = new Map<string, number>();

  // First-person viewmodel rig (parented to camera)
  private readonly viewmodelRoot: TransformNode;
  private readonly leftArmPivot: TransformNode;
  private readonly rightArmPivot: TransformNode;
  private readonly toolAnchors: Readonly<Record<ToolTierId, TransformNode>>;
  private readonly viewmodelStaticMeshes: Mesh[] = [];
  private stonePickInstance: ModelInstance | null = null;
  private stonePickFallbacks: Mesh[] = [];
  private stonePickUsingCompiled = false;
  private readonly torchFlameMesh: Mesh;

  // Fixed-capacity pooled impact burst particles
  private readonly particles: ImpactParticle[] = [];
  private particleCursor = 0;

  private lastWorldRevision = -1;
  private lastElapsed = 0;
  private lastViewmodelVisible = true;
  private activeTool: ToolTierId = "fists";
  private modelsUpgraded = false;
  private disposed = false;

  constructor(scene: Scene, camera: UniversalCamera, catalog: ArkModelCatalog) {
    this.scene = scene;
    this.catalog = catalog;
    this.entitiesRoot = new TransformNode("ark-entities-root", scene);

    // Shared materials (strict light caps & frozen emissives)
    this.collarMat = this.makeEmissiveMat("ark-tamed-collar-mat", "#40d8ff", true);
    this.sleepStarMat = this.makeEmissiveMat("ark-sleep-star-mat", "#c066ff", true);
    this.saddleLeatherMat = this.makeLitMat("ark-saddle-leather-mat", "#6e4326", 4);
    this.saddleBuckleMat = this.makeLitMat("ark-saddle-buckle-mat", "#d9a441", 4);
    this.skinMat = this.makeLitMat("ark-survivor-skin-mat", "#c9956f", 4);
    this.clothMat = this.makeLitMat("ark-survivor-cloth-mat", "#a79a85", 4);
    this.tunicMat = this.makeLitMat("ark-survivor-tunic-mat", "#5f6e52", 4);
    this.implantCyanMat = this.makeEmissiveMat("ark-implant-cyan-mat", "#40d8ff", true);
    this.implantBezelMat = this.makeLitMat("ark-implant-bezel-mat", "#1e2730", 4);
    this.woodMat = this.makeLitMat("ark-tool-wood-mat", "#6e4b2f", 4);
    this.flintMat = this.makeLitMat("ark-tool-flint-mat", "#737d85", 4);
    this.rawhideMat = this.makeLitMat("ark-tool-rawhide-mat", "#c4a672", 4);
    this.tranqTipMat = this.makeEmissiveMat("ark-tranq-tip-mat", "#c46bff", true);
    this.venomMat = this.makeEmissiveMat("ark-venom-mat", "#8cff38", true);
    this.torchFlameMat = this.makeEmissiveMat("ark-vm-torch-flame-mat", "#ff9b2e", true);
    this.foodMeatMat = this.makeLitMat("ark-food-meat-mat", "#b85c32", 4);

    // 5 frozen shared materials for pooled impact particles (zero unfrozen per-particle mats)
    this.burstMats = {
      hit: this.makeEmissiveMat("ark-burst-hit-mat", "#ff7a45", true),
      torpor: this.makeEmissiveMat("ark-burst-torpor-mat", "#c066ff", true),
      wood: this.makeEmissiveMat("ark-burst-wood-mat", "#d8b06a", true),
      stone: this.makeEmissiveMat("ark-burst-stone-mat", "#aeb8c2", true),
      leaf: this.makeEmissiveMat("ark-burst-leaf-mat", "#59c959", true),
    };

    // 6 frozen shared materials for species shockwave rings (per-mesh visibility fades alpha)
    this.shockwaveMats = {
      dodo: this.makeShockwaveMat("dodo", SPECIES_ANCHORS.dodo.roarColorHex),
      dilophosaur: this.makeShockwaveMat("dilophosaur", SPECIES_ANCHORS.dilophosaur.roarColorHex),
      parasaur: this.makeShockwaveMat("parasaur", SPECIES_ANCHORS.parasaur.roarColorHex),
      trike: this.makeShockwaveMat("trike", SPECIES_ANCHORS.trike.roarColorHex),
      raptor: this.makeShockwaveMat("raptor", SPECIES_ANCHORS.raptor.roarColorHex),
      trex: this.makeShockwaveMat("trex", SPECIES_ANCHORS.trex.roarColorHex),
    };

    // Hidden prototype meshes shared via createInstance() / geometry-sharing clone()
    this.collarProto = this.registerPrototype(
      CreateTorus("ark-proto-collar", { diameter: 1, thickness: 0.1, tessellation: 10 }, scene),
      this.collarMat,
    );
    this.saddleSeatProto = this.registerPrototype(
      CreateBox("ark-proto-saddle-seat", { width: 0.84, height: 0.16, depth: 0.92 }, scene),
      this.saddleLeatherMat,
    );
    this.saddleBackProto = this.registerPrototype(
      CreateBox("ark-proto-saddle-back", { width: 0.72, height: 0.34, depth: 0.16 }, scene),
      this.saddleLeatherMat,
    );
    this.saddlePommelProto = this.registerPrototype(
      CreateBox("ark-proto-saddle-pommel", { width: 0.48, height: 0.24, depth: 0.16 }, scene),
      this.saddleBuckleMat,
    );
    this.riderTorsoProto = this.registerPrototype(
      CreateBox("ark-proto-rider-torso", { width: 0.44, height: 0.58, depth: 0.26 }, scene),
      this.tunicMat,
    );
    this.riderHeadProto = this.registerPrototype(
      CreateSphere("ark-proto-rider-head", { diameter: 0.3, segments: 8 }, scene),
      this.skinMat,
    );
    this.riderArmProto = this.registerPrototype(
      CreateBox("ark-proto-rider-arm", { width: 0.13, height: 0.44, depth: 0.13 }, scene),
      this.clothMat,
    );
    this.riderImplantProto = this.registerPrototype(
      CreateBox("ark-proto-rider-implant", { width: 0.06, height: 0.06, depth: 0.06 }, scene),
      this.implantCyanMat,
    );
    this.sleepStarProto = this.registerPrototype(
      CreateIcoSphere("ark-proto-sleep-star", { radius: 0.16, subdivisions: 0, flat: true }, scene),
      this.sleepStarMat,
    );
    this.shockwaveProto = this.registerPrototype(
      CreateTorus(
        "ark-proto-shockwave",
        { diameter: 2.2, thickness: 0.24, tessellation: 20 },
        scene,
      ),
      this.shockwaveMats.trex,
    );
    this.projSpearShaftProto = this.registerPrototype(
      CreateCylinder(
        "ark-proto-proj-spear-shaft",
        { height: 1.5, diameter: 0.045, tessellation: 6 },
        scene,
      ),
      this.woodMat,
    );
    this.projSpearTipProto = this.registerPrototype(
      CreateCylinder(
        "ark-proto-proj-spear-tip",
        { height: 0.26, diameterTop: 0.005, diameterBottom: 0.065, tessellation: 4 },
        scene,
      ),
      this.flintMat,
    );
    this.projArrowShaftProto = this.registerPrototype(
      CreateCylinder(
        "ark-proto-proj-arrow-shaft",
        { height: 0.72, diameter: 0.025, tessellation: 5 },
        scene,
      ),
      this.rawhideMat,
    );
    this.projArrowTipProto = this.registerPrototype(
      CreateCylinder(
        "ark-proto-proj-arrow-tip",
        { height: 0.14, diameterTop: 0.005, diameterBottom: 0.05, tessellation: 5 },
        scene,
      ),
      this.tranqTipMat,
    );
    this.projVenomProto = this.registerPrototype(
      CreateIcoSphere("ark-proto-proj-venom", { radius: 0.22, subdivisions: 1, flat: true }, scene),
      this.venomMat,
    );
    this.projStoneProto = this.registerPrototype(
      CreateIcoSphere("ark-proto-proj-stone", { radius: 0.13, subdivisions: 0, flat: true }, scene),
      this.flintMat,
    );
    this.particleProto = this.registerPrototype(
      CreateIcoSphere("ark-proto-particle", { radius: 0.14, subdivisions: 0, flat: true }, scene),
      this.burstMats.hit,
    );

    // Build first-person viewmodel parented to camera
    const vm = this.buildViewmodel(camera);
    this.viewmodelRoot = vm.root;
    this.leftArmPivot = vm.leftArmPivot;
    this.rightArmPivot = vm.rightArmPivot;
    this.toolAnchors = vm.toolAnchors;
    this.torchFlameMesh = vm.torchFlame;

    // Pre-allocate 24 pooled impact particles sharing 1 geometry & 5 frozen materials
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      const mesh = this.particleProto.clone(`ark-particle-${String(i)}`, this.entitiesRoot);
      mesh.material = this.burstMats.hit;
      mesh.isPickable = false;
      mesh.setEnabled(false);

      this.particles.push({
        active: false,
        mesh,
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        lifetime: 0.4,
        scale: 1,
      });
    }
  }

  getDinoCount(): number {
    return this.dinoRigs.size;
  }

  getActiveProjectileCount(): number {
    return this.projectileVisuals.size;
  }

  getActiveViewmodelTool(): ToolTierId {
    return this.activeTool;
  }

  isViewmodelVisible(): boolean {
    return this.viewmodelRoot.isEnabled();
  }

  /**
   * Upgrades procedural dinosaur & Stone Pick fallbacks to compiled `.glb` instances
   * once `ArkModelCatalog` finishes loading.
   */
  rebuildFromModels(): void {
    if (this.disposed) {
      return;
    }

    // 1. Upgrade dinosaur rigs
    for (const rig of this.dinoRigs.values()) {
      if (rig.usingCompiled || !this.catalog.isLoaded(rig.species)) {
        continue;
      }
      this.attachCompiledDinoModel(rig);
    }

    // 2. Upgrade first-person Stone Pick viewmodel
    if (!this.stonePickUsingCompiled && this.catalog.isLoaded("stone-pick")) {
      const inst = this.catalog.instantiate("stone-pick", {
        namePrefix: "ark-vm-stone-pick",
      });
      if (inst) {
        for (const fb of this.stonePickFallbacks) {
          fb.dispose();
        }
        this.stonePickFallbacks = [];
        inst.root.parent = this.toolAnchors["stone-pick"];
        inst.root.position.set(0, -0.02, 0.04);
        inst.root.rotation.set(0.18, 0, 0);
        inst.root.scaling.set(1.12, 1.12, 1.12);
        this.stonePickInstance = inst;
        this.stonePickUsingCompiled = true;
      }
    }

    if (this.catalog.areModelsReady() && this.catalog.getLoadedCount() > 0) {
      this.modelsUpgraded = true;
    }
  }

  /**
   * Synchronizes all dinosaurs, first-person viewmodel, projectiles, and impact particles
   * with the current `ArkSnapshot`.
   */
  sync(snapshot: ArkSnapshot, elapsedSeconds: number, hideViewmodel: boolean): void {
    if (this.disposed) {
      return;
    }

    const dt = Math.max(0, Math.min(0.1, elapsedSeconds - this.lastElapsed));
    this.lastElapsed = elapsedSeconds;

    if (snapshot.worldRevision !== this.lastWorldRevision) {
      this.resetDynamicEntities(snapshot.worldRevision);
    }

    if (
      !this.modelsUpgraded &&
      this.catalog.areModelsReady() &&
      this.catalog.getLoadedCount() > 0
    ) {
      this.rebuildFromModels();
    }

    // 1. Sync articulated dinosaurs
    this.syncDinos(snapshot, elapsedSeconds, dt);

    // 2. Sync first-person viewmodel (hidden cleanly on title or when riding a mount)
    this.syncViewmodel(snapshot, elapsedSeconds, hideViewmodel);

    // 3. Sync flying projectiles
    this.syncProjectiles(snapshot.projectiles, elapsedSeconds);

    // 4. Detect resource node hits for wood/stone/leaf burst particles & step pool
    this.detectNodeImpactBursts(snapshot);
    this.stepParticles(dt);
  }

  private makeLitMat(name: string, hex: string, maxLights: number): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    mat.specularColor = COLOR_LOW_SPEC.clone();
    mat.specularPower = 20;
    mat.maxSimultaneousLights = maxLights;
    mat.freeze();
    this.materials.push(mat);
    return mat;
  }

  private makeEmissiveMat(name: string, hex: string, freeze = true): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.disableLighting = true;
    mat.diffuseColor = COLOR_BLACK.clone();
    mat.specularColor = COLOR_BLACK.clone();
    mat.emissiveColor = Color3.FromHexString(hex);
    if (freeze) {
      mat.freeze();
    }
    this.materials.push(mat);
    return mat;
  }

  private makeShockwaveMat(species: DinoSpeciesId, hex: string): StandardMaterial {
    const mat = new StandardMaterial(`ark-shockwave-mat-${species}`, this.scene);
    mat.disableLighting = true;
    mat.diffuseColor = COLOR_BLACK.clone();
    mat.specularColor = COLOR_BLACK.clone();
    mat.emissiveColor = Color3.FromHexString(hex);
    mat.alpha = 0.65;
    mat.backFaceCulling = false;
    mat.freeze();
    this.materials.push(mat);
    return mat;
  }

  private registerPrototype(mesh: Mesh, material: StandardMaterial): Mesh {
    mesh.material = material;
    mesh.isPickable = false;
    mesh.setEnabled(false);
    mesh.parent = this.entitiesRoot;
    this.prototypeMeshes.push(mesh);
    return mesh;
  }

  private getDinoHideMaterial(species: DinoSpeciesId, colorVariant: number): StandardMaterial {
    const idx = ((colorVariant % 4) + 4) % 4;
    const key = `${species}:${String(idx)}`;
    const existing = this.dinoVariantMats.get(key);
    if (existing) {
      return existing;
    }
    const palette = DINO_COLOR_PALETTES[species];
    const hex = palette[idx] ?? palette[0];
    const mat = new StandardMaterial(`ark-dino-hide-${key}`, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    mat.specularColor = COLOR_LOW_SPEC.clone();
    mat.specularPower = 18;
    mat.maxSimultaneousLights = 4;
    mat.freeze();
    this.dinoVariantMats.set(key, mat);
    return mat;
  }

  private resetDynamicEntities(worldRevision: number): void {
    this.lastWorldRevision = worldRevision;

    for (const rig of this.dinoRigs.values()) {
      this.disposeDinoRig(rig);
    }
    this.dinoRigs.clear();

    for (const proj of this.projectileVisuals.values()) {
      for (const m of proj.meshes) {
        m.dispose();
      }
      proj.root.dispose();
    }
    this.projectileVisuals.clear();
    this.nodeLastShake.clear();

    for (const p of this.particles) {
      p.active = false;
      p.mesh.setEnabled(false);
    }
  }

  private disposeDinoRig(rig: DinoRig): void {
    rig.instance?.dispose();
    for (const fb of rig.fallbackMeshes) {
      fb.dispose();
    }
    for (const star of rig.sleepStars) {
      star.dispose();
    }
    for (const m of rig.saddleRoot.getChildMeshes(false)) {
      m.dispose();
    }
    for (const m of rig.riderRoot.getChildMeshes(false)) {
      m.dispose();
    }
    rig.tamedCollar.dispose();
    rig.shockwaveRing.dispose();
    rig.sleepStarsRoot.dispose();
    rig.saddleRoot.dispose();
    rig.riderRoot.dispose();
    rig.modelAnchor.dispose();
    rig.bodyPivot.dispose();
    rig.root.dispose();
  }

  private attachCompiledDinoModel(rig: DinoRig): void {
    // Use doNotInstantiate when applying non-zero ARK color-region variant tinting
    const needsVariantTint = rig.colorVariant % 4 !== 0;
    const inst = this.catalog.instantiate(rig.species, {
      namePrefix: `ark-${rig.id}`,
      doNotInstantiate: needsVariantTint,
    });
    if (!inst) {
      return;
    }

    for (const fb of rig.fallbackMeshes) {
      fb.dispose();
    }
    rig.fallbackMeshes = [];

    inst.root.parent = rig.modelAnchor;
    inst.root.position.set(0, 0, 0);

    if (needsVariantTint) {
      const variantMat = this.getDinoHideMaterial(rig.species, rig.colorVariant);
      for (const mesh of inst.root.getChildMeshes(false)) {
        if (mesh.material && isPrimaryHideMaterial(mesh.material.name)) {
          mesh.material = variantMat;
        }
      }
    }

    rig.instance = inst;
    rig.parts = findArticulatedParts(inst.root);
    rig.usingCompiled = true;
  }

  private buildFallbackDinoSilhouette(rig: DinoRig): void {
    const spec = DINO_SPECIES_SPECS[rig.species];
    const hideMat = this.getDinoHideMaterial(rig.species, rig.colorVariant);
    const h = spec.height;
    const r = spec.radius;

    const body = CreateBox(
      `ark-fb-${rig.id}-body`,
      { width: r * 1.05, height: h * 0.42, depth: r * 1.9 },
      this.scene,
    );
    body.position.set(0, h * 0.56, 0);
    body.material = hideMat;
    body.isPickable = false;
    body.parent = rig.modelAnchor;

    const head = CreateBox(
      `ark-fb-${rig.id}-head`,
      { width: r * 0.62, height: h * 0.28, depth: r * 0.9 },
      this.scene,
    );
    head.position.set(0, h * 0.78, r * 1.15);
    head.material = hideMat;
    head.isPickable = false;
    head.parent = rig.modelAnchor;

    const tail = CreateCylinder(
      `ark-fb-${rig.id}-tail`,
      { height: r * 1.6, diameterTop: r * 0.08, diameterBottom: r * 0.42, tessellation: 6 },
      this.scene,
    );
    tail.position.set(0, h * 0.52, -r * 1.45);
    tail.rotation.x = Math.PI * 0.5;
    tail.material = hideMat;
    tail.isPickable = false;
    tail.parent = rig.modelAnchor;

    const legL = CreateBox(
      `ark-fb-${rig.id}-legL`,
      { width: r * 0.28, height: h * 0.46, depth: r * 0.34 },
      this.scene,
    );
    legL.position.set(-r * 0.34, h * 0.23, 0);
    legL.material = hideMat;
    legL.isPickable = false;
    legL.parent = rig.modelAnchor;

    const legR = CreateBox(
      `ark-fb-${rig.id}-legR`,
      { width: r * 0.28, height: h * 0.46, depth: r * 0.34 },
      this.scene,
    );
    legR.position.set(r * 0.34, h * 0.23, 0);
    legR.material = hideMat;
    legR.isPickable = false;
    legR.parent = rig.modelAnchor;

    rig.fallbackMeshes.push(body, head, tail, legL, legR);
    rig.parts = {
      body,
      head,
      tail,
      legL,
      legR,
      frontLegL: null,
      frontLegR: null,
      headBaseRotX: 0,
      tailBaseRotY: 0,
      legLBaseRotX: 0,
      legRBaseRotX: 0,
      frontLegLBaseRotX: 0,
      frontLegRBaseRotX: 0,
    };
  }

  private createDinoRig(dino: DinoSnapshot, index: number): DinoRig {
    const anchor = SPECIES_ANCHORS[dino.species];
    const root = new TransformNode(`ark-dino-${dino.id}`, this.scene);
    root.position.set(dino.x, dino.y, dino.z);
    root.rotation.y = dino.yaw;
    root.parent = this.entitiesRoot;

    const bodyPivot = new TransformNode(`ark-dino-pivot-${dino.id}`, this.scene);
    bodyPivot.parent = root;

    const modelAnchor = new TransformNode(`ark-dino-model-${dino.id}`, this.scene);
    modelAnchor.parent = bodyPivot;

    // Tamed cyan Implant collar ring (instanced from shared collarProto)
    const tamedCollar = this.collarProto.createInstance(`ark-dino-collar-${dino.id}`);
    tamedCollar.position.set(0, anchor.collarY, anchor.collarZ);
    tamedCollar.rotation.x = Math.PI * 0.45;
    tamedCollar.scaling.set(anchor.collarDiameter, anchor.collarDiameter, anchor.collarDiameter);
    tamedCollar.isPickable = false;
    tamedCollar.setEnabled(dino.tamed);
    tamedCollar.parent = bodyPivot;

    // Sculpted Leather Saddle (instanced from shared prototypes)
    const saddleRoot = new TransformNode(`ark-dino-saddle-${dino.id}`, this.scene);
    saddleRoot.position.set(0, anchor.saddleY, anchor.saddleZ);
    saddleRoot.scaling.set(anchor.saddleScale, anchor.saddleScale, anchor.saddleScale);
    saddleRoot.parent = bodyPivot;

    const saddleSeat = this.saddleSeatProto.createInstance(`ark-saddle-seat-${dino.id}`);
    saddleSeat.isPickable = false;
    saddleSeat.parent = saddleRoot;

    const saddleBack = this.saddleBackProto.createInstance(`ark-saddle-back-${dino.id}`);
    saddleBack.position.set(0, 0.2, -0.38);
    saddleBack.isPickable = false;
    saddleBack.parent = saddleRoot;

    const saddlePommel = this.saddlePommelProto.createInstance(`ark-saddle-pommel-${dino.id}`);
    saddlePommel.position.set(0, 0.16, 0.38);
    saddlePommel.isPickable = false;
    saddlePommel.parent = saddleRoot;

    saddleRoot.setEnabled(dino.saddled && dino.rideable);

    // Stylized Survivor Rider Silhouette (instanced from shared prototypes)
    const riderRoot = new TransformNode(`ark-dino-rider-${dino.id}`, this.scene);
    riderRoot.position.set(0, anchor.saddleY + 0.14 * anchor.saddleScale, anchor.saddleZ);
    riderRoot.parent = bodyPivot;

    const riderTorso = this.riderTorsoProto.createInstance(`ark-rider-torso-${dino.id}`);
    riderTorso.position.y = 0.42;
    riderTorso.isPickable = false;
    riderTorso.parent = riderRoot;

    const riderHead = this.riderHeadProto.createInstance(`ark-rider-head-${dino.id}`);
    riderHead.position.y = 0.86;
    riderHead.isPickable = false;
    riderHead.parent = riderRoot;

    for (const sx of [-1, 1] as const) {
      const arm = this.riderArmProto.createInstance(
        `ark-rider-arm-${dino.id}-${sx < 0 ? "l" : "r"}`,
      );
      arm.position.set(sx * 0.28, 0.48, 0.18);
      arm.rotation.x = 0.72;
      arm.isPickable = false;
      arm.parent = riderRoot;
    }

    const riderImplant = this.riderImplantProto.createInstance(`ark-rider-implant-${dino.id}`);
    riderImplant.position.set(-0.31, 0.42, 0.32);
    riderImplant.isPickable = false;
    riderImplant.parent = riderRoot;

    riderRoot.setEnabled(false);

    // 3 orbiting purple unconscious sleep stars (instanced from shared sleepStarProto)
    const sleepStarsRoot = new TransformNode(`ark-dino-sleep-${dino.id}`, this.scene);
    sleepStarsRoot.position.set(0, anchor.sleepY, anchor.sleepZ);
    sleepStarsRoot.parent = root;

    const sleepStars: AbstractMesh[] = [];
    for (let s = 0; s < 3; s += 1) {
      const star = this.sleepStarProto.createInstance(`ark-sleep-star-${dino.id}-${String(s)}`);
      star.isPickable = false;
      star.parent = sleepStarsRoot;
      sleepStars.push(star);
    }
    sleepStarsRoot.setEnabled(dino.aiState === "unconscious");

    // Expanding translucent shockwave ring (shares shockwaveProto geometry + frozen species material)
    const shockwaveRing = this.shockwaveProto.clone(`ark-shockwave-${dino.id}`, root);
    shockwaveRing.position.set(0, 0.6, 0);
    shockwaveRing.material = this.shockwaveMats[dino.species];
    shockwaveRing.isPickable = false;
    shockwaveRing.setEnabled(false);

    const rig: DinoRig = {
      id: dino.id,
      species: dino.species,
      colorVariant: dino.colorVariant,
      phase: index * 1.37,
      root,
      bodyPivot,
      modelAnchor,
      tamedCollar,
      saddleRoot,
      riderRoot,
      sleepStarsRoot,
      sleepStars,
      shockwaveRing,
      instance: null,
      fallbackMeshes: [],
      parts: createEmptyParts(),
      usingCompiled: false,
      knockoutRoll: dino.aiState === "unconscious" ? 1 : 0,
      lastVisible: dino.aiState !== "dead",
      lastTamed: dino.tamed,
      lastSaddled: dino.saddled && dino.rideable,
      lastMounted: false,
      lastUnconscious: dino.aiState === "unconscious",
      lastShockwaveActive: false,
      lastHp: dino.hp,
      lastTorpor: dino.torpor,
    };

    if (this.catalog.isLoaded(dino.species)) {
      this.attachCompiledDinoModel(rig);
    } else {
      this.buildFallbackDinoSilhouette(rig);
    }

    root.setEnabled(rig.lastVisible);
    return rig;
  }

  private syncDinos(snapshot: ArkSnapshot, elapsedSeconds: number, dt: number): void {
    const mountedId = snapshot.player.mountedDinoId;
    const dinos = snapshot.dinos;

    for (let i = 0; i < dinos.length; i += 1) {
      const dino = dinos[i];
      if (!dino) continue;

      let rig = this.dinoRigs.get(dino.id);
      if (!rig) {
        rig = this.createDinoRig(dino, i);
        this.dinoRigs.set(dino.id, rig);
      }

      // Trigger impact burst particles on HP or Torpor hit
      if (dino.hp < rig.lastHp - 0.5) {
        const spec = DINO_SPECIES_SPECS[dino.species];
        this.spawnBurst(dino.x, dino.y + spec.height * 0.55, dino.z, "hit", 5);
      } else if (dino.torpor > rig.lastTorpor + 0.5) {
        const spec = DINO_SPECIES_SPECS[dino.species];
        this.spawnBurst(dino.x, dino.y + spec.height * 0.65, dino.z, "torpor", 5);
      }
      rig.lastHp = dino.hp;
      rig.lastTorpor = dino.torpor;

      const visible = dino.aiState !== "dead";
      if (visible !== rig.lastVisible) {
        rig.root.setEnabled(visible);
        rig.lastVisible = visible;
      }
      if (!visible) {
        continue;
      }

      rig.root.position.set(dino.x, dino.y, dino.z);
      rig.root.rotation.y = dino.yaw;

      // Toggle tamed collar, leather saddle & seated rider silhouette on state changes
      if (dino.tamed !== rig.lastTamed) {
        rig.tamedCollar.setEnabled(dino.tamed);
        rig.lastTamed = dino.tamed;
      }
      const saddled = dino.saddled && dino.rideable;
      if (saddled !== rig.lastSaddled) {
        rig.saddleRoot.setEnabled(saddled);
        rig.lastSaddled = saddled;
      }
      const isMounted = mountedId === dino.id;
      if (isMounted !== rig.lastMounted) {
        rig.riderRoot.setEnabled(isMounted);
        rig.lastMounted = isMounted;
      }

      // Unconscious side-roll (~82 deg = 1.43 rad) + orbiting purple sleep stars
      const unconscious = dino.aiState === "unconscious";
      const targetRoll = unconscious ? 1 : 0;
      const rollStep = dt > 0 ? Math.min(1, dt * 5.5) : 1;
      rig.knockoutRoll += (targetRoll - rig.knockoutRoll) * rollStep;

      const spec = DINO_SPECIES_SPECS[dino.species];
      const rollSign = i % 2 === 0 ? 1 : -1;
      rig.bodyPivot.rotation.z = rig.knockoutRoll * 1.43 * rollSign;

      if (unconscious !== rig.lastUnconscious) {
        rig.sleepStarsRoot.setEnabled(unconscious);
        rig.lastUnconscious = unconscious;
      }

      if (unconscious) {
        rig.bodyPivot.position.y = spec.radius * 0.42 * rig.knockoutRoll;
        rig.bodyPivot.rotation.x = 0;
        const orbitRadius = Math.max(0.45, spec.radius * 0.55);
        for (let s = 0; s < rig.sleepStars.length; s += 1) {
          const star = rig.sleepStars[s];
          if (!star) continue;
          const angle = elapsedSeconds * 2.8 + (s * Math.PI * 2) / 3;
          star.position.set(
            Math.cos(angle) * orbitRadius,
            Math.sin(elapsedSeconds * 4.2 + s) * 0.12,
            Math.sin(angle) * orbitRadius,
          );
          star.rotation.y = elapsedSeconds * 3.5;
        }
      } else {
        // Articulated idle / walk / sprint / attack animation
        const moveRatio = Math.min(1.25, dino.speed / Math.max(1, spec.walkSpeed));
        const strideFreq = 4.5 + moveRatio * 4.2;
        const stridePhase = elapsedSeconds * strideFreq + rig.phase;
        const legSwing = Math.sin(stridePhase) * 0.44 * Math.min(1, moveRatio);
        const walkBob = Math.abs(Math.sin(stridePhase)) * 0.09 * Math.min(1, moveRatio);
        const breathe = Math.sin(elapsedSeconds * 2.1 + rig.phase) * 0.025;
        const attackLunge = dino.attackTimer > 0 ? Math.sin(dino.attackTimer * 12) * 0.26 : 0;

        rig.bodyPivot.position.y = walkBob + breathe + spec.radius * 0.42 * rig.knockoutRoll;
        rig.bodyPivot.rotation.x = attackLunge * 0.65;

        const parts = rig.parts;
        if (parts.legL) {
          parts.legL.rotation.x = parts.legLBaseRotX + legSwing;
        }
        if (parts.legR) {
          parts.legR.rotation.x = parts.legRBaseRotX - legSwing;
        }
        if (parts.frontLegL) {
          parts.frontLegL.rotation.x = parts.frontLegLBaseRotX - legSwing * 0.85;
        }
        if (parts.frontLegR) {
          parts.frontLegR.rotation.x = parts.frontLegRBaseRotX + legSwing * 0.85;
        }
        if (parts.head) {
          parts.head.rotation.x =
            parts.headBaseRotX + Math.sin(elapsedSeconds * 1.9 + rig.phase) * 0.06 + attackLunge;
          parts.head.rotation.y = Math.sin(elapsedSeconds * 1.3 + rig.phase) * 0.09;
        }
        if (parts.tail) {
          const tailAmp = 0.14 + Math.min(1, moveRatio) * 0.14;
          parts.tail.rotation.y = parts.tailBaseRotY + Math.sin(stridePhase * 0.7) * tailAmp;
        }
      }

      // Expanding roar / charge / sonar-ping shockwave torus
      const hasRoar = dino.roarPulse > 0.01;
      if (hasRoar !== rig.lastShockwaveActive) {
        rig.shockwaveRing.setEnabled(hasRoar);
        rig.lastShockwaveActive = hasRoar;
      }
      if (hasRoar) {
        const progress = 1 - Math.max(0, Math.min(1, dino.roarPulse));
        const ringScale = 0.8 + progress * (dino.species === "trex" ? 11.5 : 7.5);
        rig.shockwaveRing.scaling.set(ringScale, 1, ringScale);
        rig.shockwaveRing.visibility = Math.max(0.06, Math.min(1, dino.roarPulse));
      }
    }
  }

  private buildViewmodel(camera: UniversalCamera): {
    readonly root: TransformNode;
    readonly leftArmPivot: TransformNode;
    readonly rightArmPivot: TransformNode;
    readonly toolAnchors: Readonly<Record<ToolTierId, TransformNode>>;
    readonly torchFlame: Mesh;
  } {
    const root = new TransformNode("ark-viewmodel-root", this.scene);
    root.parent = camera;

    // --- Left Forearm with Cloth Wraps & Glowing Cyan Hexagonal Wrist Implant ---
    const leftArmPivot = new TransformNode("ark-vm-left-arm", this.scene);
    leftArmPivot.position.set(-0.34, -0.34, 0.56);
    leftArmPivot.parent = root;

    const leftForearm = CreateCylinder(
      "ark-vm-left-forearm",
      { height: 0.44, diameterTop: 0.085, diameterBottom: 0.11, tessellation: 8 },
      this.scene,
    );
    leftForearm.rotation.x = Math.PI * 0.46;
    leftForearm.rotation.z = -0.22;
    leftForearm.material = this.skinMat;
    leftForearm.isPickable = false;
    leftForearm.parent = leftArmPivot;
    this.viewmodelStaticMeshes.push(leftForearm);

    const leftClothWrap = CreateCylinder(
      "ark-vm-left-cloth",
      { height: 0.16, diameterTop: 0.098, diameterBottom: 0.105, tessellation: 8 },
      this.scene,
    );
    leftClothWrap.position.set(0.02, 0.01, 0.06);
    leftClothWrap.rotation.x = Math.PI * 0.46;
    leftClothWrap.rotation.z = -0.22;
    leftClothWrap.material = this.clothMat;
    leftClothWrap.isPickable = false;
    leftClothWrap.parent = leftArmPivot;
    this.viewmodelStaticMeshes.push(leftClothWrap);

    const leftHand = CreateBox(
      "ark-vm-left-hand",
      { width: 0.095, height: 0.08, depth: 0.11 },
      this.scene,
    );
    leftHand.position.set(0.05, 0.03, 0.24);
    leftHand.material = this.skinMat;
    leftHand.isPickable = false;
    leftHand.parent = leftArmPivot;
    this.viewmodelStaticMeshes.push(leftHand);

    // Iconic ARK Glowing Cyan Hexagonal Wrist Implant embedded in inner left wrist!
    const implantBezel = CreateCylinder(
      "ark-vm-implant-bezel",
      { height: 0.022, diameter: 0.064, tessellation: 6 },
      this.scene,
    );
    implantBezel.position.set(0.055, 0.048, 0.135);
    implantBezel.rotation.z = -Math.PI * 0.32;
    implantBezel.material = this.implantBezelMat;
    implantBezel.isPickable = false;
    implantBezel.parent = leftArmPivot;
    this.viewmodelStaticMeshes.push(implantBezel);

    const implantCrystal = CreateCylinder(
      "ark-vm-implant-crystal",
      { height: 0.028, diameter: 0.046, tessellation: 6 },
      this.scene,
    );
    implantCrystal.position.set(0.06, 0.052, 0.135);
    implantCrystal.rotation.z = -Math.PI * 0.32;
    implantCrystal.material = this.implantCyanMat;
    implantCrystal.isPickable = false;
    implantCrystal.parent = leftArmPivot;
    this.viewmodelStaticMeshes.push(implantCrystal);

    // --- Right Forearm & Active Tool/Weapon Anchor ---
    const rightArmPivot = new TransformNode("ark-vm-right-arm", this.scene);
    rightArmPivot.position.set(0.34, -0.32, 0.62);
    rightArmPivot.parent = root;

    const rightForearm = CreateCylinder(
      "ark-vm-right-forearm",
      { height: 0.42, diameterTop: 0.088, diameterBottom: 0.112, tessellation: 8 },
      this.scene,
    );
    rightForearm.position.set(0.06, -0.08, -0.14);
    rightForearm.rotation.x = Math.PI * 0.44;
    rightForearm.rotation.z = 0.22;
    rightForearm.material = this.skinMat;
    rightForearm.isPickable = false;
    rightForearm.parent = rightArmPivot;
    this.viewmodelStaticMeshes.push(rightForearm);

    const rightWrap = CreateCylinder(
      "ark-vm-right-cloth",
      { height: 0.14, diameterTop: 0.098, diameterBottom: 0.104, tessellation: 8 },
      this.scene,
    );
    rightWrap.position.set(0.03, -0.04, -0.02);
    rightWrap.rotation.x = Math.PI * 0.44;
    rightWrap.rotation.z = 0.22;
    rightWrap.material = this.clothMat;
    rightWrap.isPickable = false;
    rightWrap.parent = rightArmPivot;
    this.viewmodelStaticMeshes.push(rightWrap);

    const rightFist = CreateBox(
      "ark-vm-right-fist",
      { width: 0.1, height: 0.088, depth: 0.11 },
      this.scene,
    );
    rightFist.position.set(0, -0.01, 0.05);
    rightFist.material = this.skinMat;
    rightFist.isPickable = false;
    rightFist.parent = rightArmPivot;
    this.viewmodelStaticMeshes.push(rightFist);

    const makeAnchor = (id: ToolTierId): TransformNode => {
      const node = new TransformNode(`ark-vm-tool-${id}`, this.scene);
      node.parent = rightArmPivot;
      node.setEnabled(id === "fists");
      return node;
    };

    const toolAnchors: Record<ToolTierId, TransformNode> = {
      fists: makeAnchor("fists"),
      "stone-pick": makeAnchor("stone-pick"),
      "stone-hatchet": makeAnchor("stone-hatchet"),
      "wooden-spear": makeAnchor("wooden-spear"),
      "wooden-club": makeAnchor("wooden-club"),
      slingshot: makeAnchor("slingshot"),
      "tranq-bow": makeAnchor("tranq-bow"),
      torch: makeAnchor("torch"),
      food: makeAnchor("food"),
    };

    // 1. Stone Pick (compiled .glb when loaded, procedural driftwood+flint fallback)
    const pickCompiled = this.catalog.instantiate("stone-pick", {
      namePrefix: "ark-vm-stone-pick",
    });
    if (pickCompiled) {
      pickCompiled.root.parent = toolAnchors["stone-pick"];
      pickCompiled.root.position.set(0, -0.02, 0.04);
      pickCompiled.root.rotation.set(0.18, 0, 0);
      pickCompiled.root.scaling.set(1.12, 1.12, 1.12);
      this.stonePickInstance = pickCompiled;
      this.stonePickUsingCompiled = true;
    } else {
      const pHandle = CreateCylinder(
        "ark-vm-pick-fb-handle",
        { height: 0.54, diameter: 0.042, tessellation: 6 },
        this.scene,
      );
      pHandle.position.set(0, 0.18, 0.05);
      pHandle.material = this.woodMat;
      pHandle.isPickable = false;
      pHandle.parent = toolAnchors["stone-pick"];

      const pBlade = CreateBox(
        "ark-vm-pick-fb-blade",
        { width: 0.055, height: 0.08, depth: 0.34 },
        this.scene,
      );
      pBlade.position.set(0, 0.38, 0.14);
      pBlade.rotation.x = 0.16;
      pBlade.material = this.flintMat;
      pBlade.isPickable = false;
      pBlade.parent = toolAnchors["stone-pick"];
      this.stonePickFallbacks.push(pHandle, pBlade);
    }

    // 2. Stone Hatchet
    const hatchetHandle = CreateCylinder(
      "ark-vm-hatchet-handle",
      { height: 0.5, diameter: 0.044, tessellation: 6 },
      this.scene,
    );
    hatchetHandle.position.set(0, 0.16, 0.05);
    hatchetHandle.material = this.woodMat;
    hatchetHandle.isPickable = false;
    hatchetHandle.parent = toolAnchors["stone-hatchet"];
    this.viewmodelStaticMeshes.push(hatchetHandle);

    const hatchetHead = CreateBox(
      "ark-vm-hatchet-head",
      { width: 0.045, height: 0.17, depth: 0.22 },
      this.scene,
    );
    hatchetHead.position.set(0, 0.34, 0.12);
    hatchetHead.material = this.flintMat;
    hatchetHead.isPickable = false;
    hatchetHead.parent = toolAnchors["stone-hatchet"];
    this.viewmodelStaticMeshes.push(hatchetHead);

    const hatchetLash = CreateBox(
      "ark-vm-hatchet-lash",
      { width: 0.068, height: 0.12, depth: 0.08 },
      this.scene,
    );
    hatchetLash.position.set(0, 0.34, 0.05);
    hatchetLash.material = this.rawhideMat;
    hatchetLash.isPickable = false;
    hatchetLash.parent = toolAnchors["stone-hatchet"];
    this.viewmodelStaticMeshes.push(hatchetLash);

    // 3. Wooden Spear
    const spearShaft = CreateCylinder(
      "ark-vm-spear-shaft",
      { height: 1.45, diameterTop: 0.032, diameterBottom: 0.038, tessellation: 6 },
      this.scene,
    );
    spearShaft.position.set(0.02, 0.08, 0.32);
    spearShaft.rotation.x = Math.PI * 0.44;
    spearShaft.material = this.woodMat;
    spearShaft.isPickable = false;
    spearShaft.parent = toolAnchors["wooden-spear"];
    this.viewmodelStaticMeshes.push(spearShaft);

    const spearTip = CreateCylinder(
      "ark-vm-spear-tip",
      { height: 0.24, diameterTop: 0.005, diameterBottom: 0.052, tessellation: 4 },
      this.scene,
    );
    spearTip.position.set(0.02, 0.21, 1.08);
    spearTip.rotation.x = Math.PI * 0.44;
    spearTip.material = this.flintMat;
    spearTip.isPickable = false;
    spearTip.parent = toolAnchors["wooden-spear"];
    this.viewmodelStaticMeshes.push(spearTip);

    // 4. Wooden Club
    const clubBody = CreateCylinder(
      "ark-vm-club-body",
      { height: 0.56, diameterTop: 0.12, diameterBottom: 0.042, tessellation: 7 },
      this.scene,
    );
    clubBody.position.set(0, 0.2, 0.08);
    clubBody.rotation.x = 0.24;
    clubBody.material = this.woodMat;
    clubBody.isPickable = false;
    clubBody.parent = toolAnchors["wooden-club"];
    this.viewmodelStaticMeshes.push(clubBody);

    // 5. Slingshot
    const slingStem = CreateCylinder(
      "ark-vm-sling-stem",
      { height: 0.18, diameter: 0.036, tessellation: 6 },
      this.scene,
    );
    slingStem.position.set(-0.08, 0.08, 0.14);
    slingStem.material = this.woodMat;
    slingStem.isPickable = false;
    slingStem.parent = toolAnchors.slingshot;
    this.viewmodelStaticMeshes.push(slingStem);

    for (const sx of [-1, 1] as const) {
      const fork = CreateCylinder(
        `ark-vm-sling-fork-${sx < 0 ? "l" : "r"}`,
        { height: 0.16, diameter: 0.028, tessellation: 6 },
        this.scene,
      );
      fork.position.set(-0.08 + sx * 0.055, 0.21, 0.14);
      fork.rotation.z = -sx * 0.42;
      fork.material = this.woodMat;
      fork.isPickable = false;
      fork.parent = toolAnchors.slingshot;
      this.viewmodelStaticMeshes.push(fork);
    }

    const slingBand = CreateBox(
      "ark-vm-sling-band",
      { width: 0.16, height: 0.014, depth: 0.016 },
      this.scene,
    );
    slingBand.position.set(-0.08, 0.26, 0.14);
    slingBand.material = this.rawhideMat;
    slingBand.isPickable = false;
    slingBand.parent = toolAnchors.slingshot;
    this.viewmodelStaticMeshes.push(slingBand);

    // 6. Curved Wooden Tranq Bow + Nocked Glowing Purple Narcotic Arrow (inspired by Ref #1!)
    const bowLimbUpper = CreateCylinder(
      "ark-vm-bow-upper",
      { height: 0.36, diameterTop: 0.022, diameterBottom: 0.04, tessellation: 7 },
      this.scene,
    );
    bowLimbUpper.position.set(0.01, 0.3, 0.2);
    bowLimbUpper.rotation.x = -0.36;
    bowLimbUpper.rotation.z = -0.06;
    bowLimbUpper.material = this.woodMat;
    bowLimbUpper.isPickable = false;
    bowLimbUpper.parent = toolAnchors["tranq-bow"];
    this.viewmodelStaticMeshes.push(bowLimbUpper);

    const bowLimbLower = CreateCylinder(
      "ark-vm-bow-lower",
      { height: 0.36, diameterTop: 0.04, diameterBottom: 0.022, tessellation: 7 },
      this.scene,
    );
    bowLimbLower.position.set(0.01, -0.02, 0.2);
    bowLimbLower.rotation.x = 0.36;
    bowLimbLower.rotation.z = 0.06;
    bowLimbLower.material = this.woodMat;
    bowLimbLower.isPickable = false;
    bowLimbLower.parent = toolAnchors["tranq-bow"];
    this.viewmodelStaticMeshes.push(bowLimbLower);

    const bowString = CreateCylinder(
      "ark-vm-bow-string",
      { height: 0.62, diameter: 0.008, tessellation: 5 },
      this.scene,
    );
    bowString.position.set(0.01, 0.14, 0.13);
    bowString.material = this.rawhideMat;
    bowString.isPickable = false;
    bowString.parent = toolAnchors["tranq-bow"];
    this.viewmodelStaticMeshes.push(bowString);

    const arrowShaft = CreateCylinder(
      "ark-vm-bow-arrow",
      { height: 0.56, diameter: 0.016, tessellation: 6 },
      this.scene,
    );
    arrowShaft.position.set(-0.04, 0.15, 0.28);
    arrowShaft.rotation.x = Math.PI * 0.5;
    arrowShaft.material = this.rawhideMat;
    arrowShaft.isPickable = false;
    arrowShaft.parent = toolAnchors["tranq-bow"];
    this.viewmodelStaticMeshes.push(arrowShaft);

    const arrowTip = CreateCylinder(
      "ark-vm-bow-tranq-tip",
      { height: 0.1, diameterTop: 0.004, diameterBottom: 0.034, tessellation: 5 },
      this.scene,
    );
    arrowTip.position.set(-0.04, 0.15, 0.58);
    arrowTip.rotation.x = Math.PI * 0.5;
    arrowTip.material = this.tranqTipMat;
    arrowTip.isPickable = false;
    arrowTip.parent = toolAnchors["tranq-bow"];
    this.viewmodelStaticMeshes.push(arrowTip);

    // 7. Flickering Standing/Hand Torch
    const torchStick = CreateCylinder(
      "ark-vm-torch-stick",
      { height: 0.48, diameterTop: 0.052, diameterBottom: 0.036, tessellation: 6 },
      this.scene,
    );
    torchStick.position.set(0, 0.16, 0.08);
    torchStick.rotation.x = 0.12;
    torchStick.material = this.woodMat;
    torchStick.isPickable = false;
    torchStick.parent = toolAnchors.torch;
    this.viewmodelStaticMeshes.push(torchStick);

    const torchWrap = CreateCylinder(
      "ark-vm-torch-wrap",
      { height: 0.12, diameter: 0.072, tessellation: 6 },
      this.scene,
    );
    torchWrap.position.set(0, 0.36, 0.1);
    torchWrap.material = this.rawhideMat;
    torchWrap.isPickable = false;
    torchWrap.parent = toolAnchors.torch;
    this.viewmodelStaticMeshes.push(torchWrap);

    const torchFlame = CreateCylinder(
      "ark-vm-torch-flame",
      { height: 0.22, diameterTop: 0.015, diameterBottom: 0.1, tessellation: 6 },
      this.scene,
    );
    torchFlame.position.set(0, 0.51, 0.11);
    torchFlame.material = this.torchFlameMat;
    torchFlame.isPickable = false;
    torchFlame.parent = toolAnchors.torch;
    this.viewmodelStaticMeshes.push(torchFlame);

    // 8. Food Ration (Cooked Meat / Berry bundle)
    const foodMesh = CreateIcoSphere(
      "ark-vm-food-ration",
      { radius: 0.095, subdivisions: 1, flat: true },
      this.scene,
    );
    foodMesh.position.set(-0.02, 0.07, 0.08);
    foodMesh.scaling.set(1.2, 0.78, 0.92);
    foodMesh.material = this.foodMeatMat;
    foodMesh.isPickable = false;
    foodMesh.parent = toolAnchors.food;
    this.viewmodelStaticMeshes.push(foodMesh);

    return { root, leftArmPivot, rightArmPivot, toolAnchors, torchFlame };
  }

  private syncViewmodel(
    snapshot: ArkSnapshot,
    elapsedSeconds: number,
    hideViewmodel: boolean,
  ): void {
    const shouldShow =
      !hideViewmodel && snapshot.mode !== "title" && snapshot.player.mountedDinoId === null;

    if (shouldShow !== this.lastViewmodelVisible) {
      this.viewmodelRoot.setEnabled(shouldShow);
      this.lastViewmodelVisible = shouldShow;
    }
    if (!shouldShow) {
      return;
    }

    const slot = snapshot.hotbar[snapshot.player.selectedSlot];
    const nextTool: ToolTierId = slot && slot.unlocked ? slot.itemId : "fists";
    if (nextTool !== this.activeTool) {
      this.toolAnchors[this.activeTool].setEnabled(false);
      this.toolAnchors[nextTool].setEnabled(true);
      this.activeTool = nextTool;
    }

    // Smooth walk / sprint bob
    const bobSpeed = snapshot.player.sprinting ? 11.5 : 6.2;
    const bobAmp = snapshot.player.sprinting ? 0.022 : 0.011;
    const bobY = Math.sin(elapsedSeconds * bobSpeed) * bobAmp;
    const bobX = Math.cos(elapsedSeconds * bobSpeed * 0.5) * bobAmp * 0.7;

    // Swing / Bow recoil animation
    const swing = Math.sin(snapshot.player.swingProgress * Math.PI);
    const isRanged = nextTool === "tranq-bow" || nextTool === "slingshot";
    const isSpear = nextTool === "wooden-spear";

    this.rightArmPivot.position.set(
      0.34 + bobX - (isRanged ? 0.06 : 0) - swing * (isRanged ? 0.02 : 0.12),
      -0.31 + bobY + (isRanged ? 0.05 : 0) - swing * (isRanged ? 0.02 : 0.05),
      0.62 - (isRanged ? swing * 0.1 : -swing * 0.14),
    );
    this.rightArmPivot.rotation.set(
      isRanged ? -swing * 0.18 : isSpear ? -swing * 0.35 : swing * 0.92,
      -swing * (isRanged ? 0.08 : 0.45),
      swing * (isRanged ? 0.04 : 0.25),
    );

    // Left Forearm: rises prominently for Wrist Implant awakening/level-up or bow stance
    const awake = Math.sin(Math.max(0, Math.min(1, snapshot.player.awakeningProgress)) * Math.PI);
    const bowLift = isRanged ? 0.1 : 0;
    this.leftArmPivot.position.set(
      -0.34 - bobX + awake * 0.22 + (isRanged ? 0.14 : 0),
      -0.34 + bobY * 0.8 + awake * 0.22 + bowLift,
      0.56 - awake * 0.06 + (isRanged ? 0.06 : 0),
    );
    this.leftArmPivot.rotation.set(
      awake * -0.45 + (isRanged ? -0.18 : 0),
      awake * 0.65 + (isRanged ? 0.32 : 0),
      awake * -0.35,
    );

    // Flicker held torch flame
    if (nextTool === "torch") {
      const flick = 0.88 + Math.sin(elapsedSeconds * 18.5) * 0.22;
      this.torchFlameMesh.scaling.set(0.95, flick, 0.95);
    }
  }

  private createProjectileVisual(proj: ProjectileSnapshot): ProjectileVisual {
    const root = new TransformNode(`ark-proj-${proj.id}`, this.scene);
    root.parent = this.entitiesRoot;
    const meshes: AbstractMesh[] = [];

    if (proj.kind === "spear") {
      const shaft = this.projSpearShaftProto.createInstance(`ark-proj-spear-shaft-${proj.id}`);
      shaft.rotation.x = Math.PI * 0.5;
      shaft.isPickable = false;
      shaft.parent = root;

      const tip = this.projSpearTipProto.createInstance(`ark-proj-spear-tip-${proj.id}`);
      tip.position.z = 0.82;
      tip.rotation.x = Math.PI * 0.5;
      tip.isPickable = false;
      tip.parent = root;
      meshes.push(shaft, tip);
    } else if (proj.kind === "tranq-arrow") {
      const shaft = this.projArrowShaftProto.createInstance(`ark-proj-arrow-shaft-${proj.id}`);
      shaft.rotation.x = Math.PI * 0.5;
      shaft.isPickable = false;
      shaft.parent = root;

      const tip = this.projArrowTipProto.createInstance(`ark-proj-arrow-tip-${proj.id}`);
      tip.position.z = 0.4;
      tip.rotation.x = Math.PI * 0.5;
      tip.isPickable = false;
      tip.parent = root;
      meshes.push(shaft, tip);
    } else if (proj.kind === "venom") {
      const glob = this.projVenomProto.createInstance(`ark-proj-venom-${proj.id}`);
      glob.isPickable = false;
      glob.parent = root;
      meshes.push(glob);
    } else {
      const stone = this.projStoneProto.createInstance(`ark-proj-stone-${proj.id}`);
      stone.isPickable = false;
      stone.parent = root;
      meshes.push(stone);
    }

    return { id: proj.id, kind: proj.kind, root, meshes };
  }

  private syncProjectiles(
    projectiles: readonly ProjectileSnapshot[],
    elapsedSeconds: number,
  ): void {
    if (projectiles.length === 0 && this.projectileVisuals.size === 0) {
      return;
    }

    this.activeProjectileIds.clear();

    for (let i = 0; i < projectiles.length; i += 1) {
      const p = projectiles[i];
      if (!p) continue;
      this.activeProjectileIds.add(p.id);

      let visual = this.projectileVisuals.get(p.id);
      if (!visual) {
        visual = this.createProjectileVisual(p);
        this.projectileVisuals.set(p.id, visual);
      }

      visual.root.position.set(p.x, p.y, p.z);
      if (p.kind === "spear" || p.kind === "tranq-arrow") {
        const horiz = Math.hypot(p.vx, p.vz) || 0.001;
        visual.root.rotation.y = Math.atan2(p.vx, p.vz);
        visual.root.rotation.x = -Math.atan2(p.vy, horiz);
      } else {
        visual.root.rotation.x = elapsedSeconds * 8;
        visual.root.rotation.y = elapsedSeconds * 6;
      }
    }

    for (const [id, visual] of this.projectileVisuals) {
      if (!this.activeProjectileIds.has(id)) {
        for (const m of visual.meshes) {
          m.dispose();
        }
        visual.root.dispose();
        this.projectileVisuals.delete(id);
      }
    }
  }

  private detectNodeImpactBursts(snapshot: ArkSnapshot): void {
    const nodes = snapshot.nodes;
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (!node) continue;
      if (node.hitShake > 0) {
        const prev = this.nodeLastShake.get(node.id) ?? 0;
        if (node.hitShake > prev + 0.18) {
          const kind: BurstKind =
            node.kind === "palm-tree" ? "wood" : node.kind === "berry-bush" ? "leaf" : "stone";
          this.spawnBurst(
            node.x,
            node.y + (node.kind === "palm-tree" ? 1.5 : 0.7),
            node.z,
            kind,
            4,
          );
        }
        if (node.hitShake !== prev) {
          this.nodeLastShake.set(node.id, node.hitShake);
        }
      } else if (this.nodeLastShake.size > 0 && this.nodeLastShake.has(node.id)) {
        this.nodeLastShake.delete(node.id);
      }
    }
  }

  private spawnBurst(x: number, y: number, z: number, kind: BurstKind, count: number): void {
    const mat = this.burstMats[kind];
    for (let i = 0; i < count; i += 1) {
      const slot = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
      if (!slot) continue;

      const angle = (i / Math.max(1, count)) * Math.PI * 2 + this.particleCursor * 0.45;
      const speed = 1.6 + (this.particleCursor % 4) * 0.65;
      slot.active = true;
      slot.x = x;
      slot.y = y;
      slot.z = z;
      slot.vx = Math.cos(angle) * speed;
      slot.vy = 2.2 + (i % 3) * 0.85;
      slot.vz = Math.sin(angle) * speed;
      slot.age = 0;
      slot.lifetime = 0.38 + (i % 3) * 0.1;
      slot.scale = 0.85 + (i % 2) * 0.35;
      slot.mesh.material = mat;
      slot.mesh.position.set(x, y, z);
      slot.mesh.scaling.set(slot.scale, slot.scale, slot.scale);
      slot.mesh.setEnabled(true);
    }
  }

  private stepParticles(dt: number): void {
    if (dt <= 0) {
      return;
    }
    for (let i = 0; i < this.particles.length; i += 1) {
      const p = this.particles[i];
      if (!p || !p.active) continue;
      p.age += dt;
      if (p.age >= p.lifetime) {
        p.active = false;
        p.mesh.setEnabled(false);
        continue;
      }
      p.vy -= 11 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const remain = 1 - p.age / p.lifetime;
      const s = p.scale * remain;
      p.mesh.position.set(p.x, p.y, p.z);
      p.mesh.scaling.set(s, s, s);
      p.mesh.rotation.y += dt * 5;
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    this.resetDynamicEntities(-1);

    this.stonePickInstance?.dispose();
    this.stonePickInstance = null;
    for (const fb of this.stonePickFallbacks) {
      fb.dispose();
    }
    this.stonePickFallbacks = [];

    for (const m of this.viewmodelStaticMeshes) {
      m.dispose();
    }
    this.viewmodelStaticMeshes.length = 0;

    for (const p of this.particles) {
      p.mesh.dispose();
    }
    this.particles.length = 0;

    for (const proto of this.prototypeMeshes) {
      proto.dispose();
    }
    this.prototypeMeshes.length = 0;

    for (const mat of this.dinoVariantMats.values()) {
      mat.dispose();
    }
    this.dinoVariantMats.clear();

    for (const mat of this.materials) {
      mat.dispose();
    }
    this.materials.length = 0;

    for (const anchor of Object.values(this.toolAnchors)) {
      anchor.dispose();
    }
    this.leftArmPivot.dispose();
    this.rightArmPivot.dispose();
    this.viewmodelRoot.dispose();
    this.entitiesRoot.dispose();
  }
}
