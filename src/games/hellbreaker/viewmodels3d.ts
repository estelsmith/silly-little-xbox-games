import type { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Constants } from "@babylonjs/core/Engines/constants";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import { PALETTE } from "./constants.ts";
import type { HellbreakerModelCatalog } from "./modelCatalog.ts";
import type { HellbreakerModelId, MeleeWeaponId, SimSnapshot, WeaponId } from "./types.ts";

const MAX_SIMULTANEOUS_LIGHTS = 4;

const ALL_WEAPON_IDS: readonly WeaponId[] = [
  "combat-shotgun",
  "super-shotgun",
  "shredder",
  "impaler",
  "accelerator",
  "cycler",
  "chainshot",
  "bfc",
];

const ALL_MELEE_IDS: readonly MeleeWeaponId[] = ["gauntlet", "flail", "dreadmace"];

const FIREARM_MODEL_IDS: readonly HellbreakerModelId[] = [
  "vm-combat-shotgun",
  "vm-super-shotgun",
  "vm-shredder",
  "vm-impaler",
  "vm-accelerator",
  "vm-chainshot",
  "vm-bfc",
];

interface WeaponSlotSpec {
  readonly id: WeaponId;
  readonly modelId: HellbreakerModelId;
  readonly glbScale: number;
  readonly baseOffset: { readonly x: number; readonly y: number; readonly z: number };
  readonly fallbackMuzzle: { readonly x: number; readonly y: number; readonly z: number };
  readonly flashKind: "amber" | "cyan" | "emerald";
}

const WEAPON_SLOT_SPECS: Readonly<Record<WeaponId, WeaponSlotSpec>> = {
  "combat-shotgun": {
    id: "combat-shotgun",
    modelId: "vm-combat-shotgun",
    glbScale: 0.92,
    baseOffset: { x: 0.34, y: -0.29, z: 0.62 },
    fallbackMuzzle: { x: 0, y: 0.06, z: 0.66 },
    flashKind: "amber",
  },
  "super-shotgun": {
    id: "super-shotgun",
    modelId: "vm-super-shotgun",
    glbScale: 0.92,
    baseOffset: { x: 0.34, y: -0.28, z: 0.62 },
    fallbackMuzzle: { x: 0, y: 0.06, z: 0.64 },
    flashKind: "amber",
  },
  shredder: {
    id: "shredder",
    modelId: "vm-shredder",
    glbScale: 0.88,
    baseOffset: { x: 0.35, y: -0.3, z: 0.64 },
    fallbackMuzzle: { x: 0, y: 0.08, z: 0.66 },
    flashKind: "amber",
  },
  impaler: {
    id: "impaler",
    modelId: "vm-impaler",
    glbScale: 0.9,
    baseOffset: { x: 0.34, y: -0.29, z: 0.64 },
    fallbackMuzzle: { x: 0, y: 0.07, z: 0.72 },
    flashKind: "amber",
  },
  accelerator: {
    id: "accelerator",
    modelId: "vm-accelerator",
    glbScale: 0.88,
    baseOffset: { x: 0.34, y: -0.29, z: 0.64 },
    fallbackMuzzle: { x: 0, y: 0.07, z: 0.66 },
    flashKind: "cyan",
  },
  cycler: {
    id: "cycler",
    modelId: "vm-accelerator",
    glbScale: 0.88,
    baseOffset: { x: 0.34, y: -0.29, z: 0.64 },
    fallbackMuzzle: { x: 0, y: 0.07, z: 0.66 },
    flashKind: "cyan",
  },
  chainshot: {
    id: "chainshot",
    modelId: "vm-chainshot",
    glbScale: 0.88,
    baseOffset: { x: 0.35, y: -0.31, z: 0.64 },
    fallbackMuzzle: { x: 0, y: 0.1, z: 0.58 },
    flashKind: "amber",
  },
  bfc: {
    id: "bfc",
    modelId: "vm-bfc",
    glbScale: 0.76,
    baseOffset: { x: 0.34, y: -0.3, z: 0.66 },
    fallbackMuzzle: { x: 0, y: 0.08, z: 0.76 },
    flashKind: "emerald",
  },
};

interface WeaponSlotRig {
  readonly id: WeaponId;
  readonly spec: WeaponSlotSpec;
  readonly root: TransformNode;
  readonly fallbackRoot: TransformNode;
  readonly muzzleLocalPos: Vector3;
  readonly cyclerArcOverlay: TransformNode | null;
  pumpForend: AbstractMesh | null;
  pumpRestZ: number;
  grinderDrum: AbstractMesh | null;
  heatVentNode: AbstractMesh | null;
  chainSphere: AbstractMesh | null;
  brassDrum: AbstractMesh | null;
  bowLimbs: AbstractMesh | null;
}

interface MeleeSlotRig {
  readonly id: MeleeWeaponId;
  readonly root: TransformNode;
  readonly fallbackRoot: TransformNode;
  readonly dreadmaceOverlay: TransformNode | null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function createLitMaterial(
  name: string,
  scene: Scene,
  diffuseHex: string,
  specularHex = "#4A4E54",
  specularPower = 36,
  emissiveHex?: string,
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.diffuseColor = Color3.FromHexString(diffuseHex);
  mat.specularColor = Color3.FromHexString(specularHex);
  mat.specularPower = specularPower;
  mat.maxSimultaneousLights = MAX_SIMULTANEOUS_LIGHTS;
  if (emissiveHex !== undefined) {
    mat.emissiveColor = Color3.FromHexString(emissiveHex);
  }
  return mat;
}

function createUnlitMaterial(
  name: string,
  scene: Scene,
  emissiveHex: string,
  alpha = 1,
  backFaceCulling = true,
): StandardMaterial {
  const mat = new StandardMaterial(name, scene);
  mat.disableLighting = true;
  mat.diffuseColor = Color3.Black();
  mat.specularColor = Color3.Black();
  mat.emissiveColor = Color3.FromHexString(emissiveHex);
  mat.alpha = alpha;
  mat.backFaceCulling = backFaceCulling;
  return mat;
}

/**
 * Manages camera-parented dual-hand `.glb` viewmodels (with procedural fallbacks):
 * - Left Hand: Heroic 3/4-angled Shield Saw (`vm-shield-saw`) displaying curved riveted olive-iron
 *   dome, embossed crimson Slayer's Mark, and spinning razor-hooked `SawTeethRing` clear of HUD.
 * - Right Hand: All 8 firearms (`0.32–0.38s` swap dip/raise, recoil, animated sub-parts, and
 *   zero-alloc `getActiveMuzzleWorldPosition(out)`) + 3 heavy melee weapons.
 * - Wave 5 Atlan Mech: Dual mirrored sculpted hydraulic `.glb` gauntlets (`vm-atlan-gauntlet`)
 *   driving heavy alternating punches, Perfect Dodge brace, Earth Stomp slam, and Finisher overdrive.
 */
export class HellbreakerViewmodels3d {
  private readonly scene: Scene;
  private readonly catalog: HellbreakerModelCatalog;

  private readonly disposables: { dispose(): void }[] = [];
  private readonly materials: StandardMaterial[] = [];
  private readonly modelInstances: ModelInstance[] = [];

  private readonly viewmodelRoot: TransformNode;
  private readonly infantryRoot: TransformNode;

  // Left Hand: Shield Saw
  private readonly shieldVmRoot: TransformNode;
  private readonly shieldFallbackRoot: TransformNode;
  private readonly shieldFallbackPlate: Mesh;
  private readonly shieldFallbackSawRing: TransformNode;
  private readonly shieldParryGlow: Mesh;
  private readonly matParryGlow: StandardMaterial;
  private readonly matShieldPlate: StandardMaterial;
  private readonly matShieldBroken: StandardMaterial;
  private glbSawTeethNode: AbstractMesh | null = null;
  private shieldSpinAngle = 0;
  private shieldShowingBroken = false;

  // Right Hand: 8 Firearms
  private readonly weaponRoot: TransformNode;
  private readonly weaponSlots = new Map<WeaponId, WeaponSlotRig>();
  private readonly muzzleFlashRoot: TransformNode;
  private readonly muzzleFlashFins: Mesh[] = [];
  private readonly matFlashAmberCore: StandardMaterial;
  private readonly matFlashAmberOuter: StandardMaterial;
  private readonly matFlashCyanCore: StandardMaterial;
  private readonly matFlashCyanOuter: StandardMaterial;
  private readonly matFlashEmeraldCore: StandardMaterial;
  private readonly matFlashEmeraldOuter: StandardMaterial;
  private activeDisplayedWeapon: WeaponId = "combat-shotgun";
  private lastFlashKind: "amber" | "cyan" | "emerald" = "amber";
  private shredderDrumAngle = 0;
  private impalerDrumAngle = 0;
  private chainSphereAngle = 0;

  // Right Hand: 3 Melees
  private readonly meleeRoot: TransformNode;
  private readonly meleeSlots = new Map<MeleeWeaponId, MeleeSlotRig>();
  private activeDisplayedMelee: MeleeWeaponId = "gauntlet";

  // Wave 5 Atlan Mech Dual Sculpted Hydraulic Gauntlets (vm-atlan-gauntlet)
  private readonly atlanRoot: TransformNode;
  private readonly atlanLeftFist: TransformNode;
  private readonly atlanRightFist: TransformNode;
  private readonly atlanLeftFallback: TransformNode;
  private readonly atlanRightFallback: TransformNode;
  private readonly matAtlanCyan: StandardMaterial;
  private atlanLeftReactorNode: AbstractMesh | null = null;
  private atlanRightReactorNode: AbstractMesh | null = null;
  private lastAtlanStompCooldown = 0;
  private atlanStompAnimTimer = 0;

  private readonly swappedModels = new Set<HellbreakerModelId>();
  private shaderWarmupVisible = false;
  private disposed = false;

  constructor(scene: Scene, camera: UniversalCamera, catalog: HellbreakerModelCatalog) {
    this.scene = scene;
    this.catalog = catalog;

    this.viewmodelRoot = this.trackNode(new TransformNode("hb-vm-root", scene));
    this.viewmodelRoot.parent = camera;

    this.infantryRoot = this.trackNode(new TransformNode("hb-vm-infantry-root", scene));
    this.infantryRoot.parent = this.viewmodelRoot;

    // Shared viewmodel materials (lit strictly <= 4 lights; emissives disableLighting = true)
    const darkIronMat = this.registerMaterial(
      createLitMaterial("hb-vm-mat-iron", scene, PALETTE.gunmetal, "#7A828A", 44),
    );
    const bronzeMat = this.registerMaterial(
      createLitMaterial("hb-vm-mat-bronze", scene, PALETTE.bronze, "#BA8A58", 38),
    );
    const steelMat = this.registerMaterial(
      createLitMaterial("hb-vm-mat-steel", scene, "#A6B0B6", "#E8EFF4", 64),
    );
    const boneMat = this.registerMaterial(
      createLitMaterial("hb-vm-mat-bone", scene, "#8E735B", "#5A4B3C", 18),
    );
    const atlanOliveMat = this.registerMaterial(
      createLitMaterial("hb-vm-mat-atlan-olive", scene, "#4A5644", "#7E8A78", 38),
    );
    this.matShieldPlate = this.registerMaterial(
      createLitMaterial("hb-mat-shield-plate", scene, PALETTE.slayerOlive, "#6F7858", 32),
    );
    this.matShieldBroken = this.registerMaterial(
      createLitMaterial("hb-mat-shield-broken", scene, "#4A201E", "#301818", 20, "#4D1210"),
    );

    const slayerMarkMat = this.registerMaterial(
      createUnlitMaterial("hb-vm-mat-slayer-mark", scene, PALETTE.slayerMark, 1),
    );
    const parryGlowMat = this.registerMaterial(
      createUnlitMaterial("hb-vm-mat-parry-glow", scene, "#24B864", 0.3, false),
    );
    parryGlowMat.alphaMode = Constants.ALPHA_ADD;
    parryGlowMat.disableDepthWrite = true;
    this.matParryGlow = parryGlowMat;
    const bfcEmeraldMat = this.registerMaterial(
      createUnlitMaterial("hb-vm-mat-bfc-emerald", scene, PALETTE.parryGreenCore, 0.94),
    );
    const cyclerCyanMat = this.registerMaterial(
      createUnlitMaterial("hb-vm-mat-cycler-cyan", scene, PALETTE.plasmaCore, 0.92),
    );
    const dreadEmberMat = this.registerMaterial(
      createUnlitMaterial("hb-vm-mat-dread-ember", scene, PALETTE.hellRiftGlow, 0.95),
    );
    const crimsonBeaconMat = this.registerMaterial(
      createUnlitMaterial("hb-vm-mat-atlan-beacon", scene, "#FF4E24", 1),
    );
    this.matAtlanCyan = this.registerMaterial(
      createUnlitMaterial("hb-vm-mat-atlan-cyan", scene, PALETTE.plasmaBlue, 1),
    );

    this.matFlashAmberCore = this.registerMaterial(
      createUnlitMaterial("hb-vm-mat-mf-amber-core", scene, PALETTE.hellRiftCore, 1, false),
    );
    this.matFlashAmberOuter = this.registerMaterial(
      createUnlitMaterial("hb-vm-mat-mf-amber-outer", scene, PALETTE.hellRiftGlow, 0.92, false),
    );
    this.matFlashCyanCore = this.registerMaterial(
      createUnlitMaterial("hb-vm-mat-mf-cyan-core", scene, PALETTE.plasmaCore, 1, false),
    );
    this.matFlashCyanOuter = this.registerMaterial(
      createUnlitMaterial("hb-vm-mat-mf-cyan-outer", scene, PALETTE.plasmaBlue, 0.92, false),
    );
    this.matFlashEmeraldCore = this.registerMaterial(
      createUnlitMaterial("hb-vm-mat-mf-emerald-core", scene, PALETTE.parryGreenCore, 1, false),
    );
    this.matFlashEmeraldOuter = this.registerMaterial(
      createUnlitMaterial("hb-vm-mat-mf-emerald-outer", scene, PALETTE.parryGreenHalo, 0.92, false),
    );

    // 1. Left Hand: Shield Saw
    const shield = this.buildShieldViewmodel(bronzeMat, steelMat, slayerMarkMat, parryGlowMat);
    this.shieldVmRoot = shield.root;
    this.shieldFallbackRoot = shield.fallbackRoot;
    this.shieldFallbackPlate = shield.plate;
    this.shieldFallbackSawRing = shield.sawRing;
    this.shieldParryGlow = shield.parryGlow;

    // 2. Right Hand: 8 Firearms + shared Muzzle Flash star
    this.weaponRoot = this.trackNode(new TransformNode("hb-vm-weapon-root", scene));
    this.weaponRoot.parent = this.infantryRoot;
    this.weaponRoot.position.set(0.34, -0.29, 0.62);

    this.buildAllFirearmSlots(
      darkIronMat,
      bronzeMat,
      steelMat,
      boneMat,
      cyclerCyanMat,
      dreadEmberMat,
      bfcEmeraldMat,
    );

    this.muzzleFlashRoot = this.buildMuzzleFlashRoot();
    this.setDisplayedWeapon("combat-shotgun");

    // 3. Right Hand: 3 Heavy Melees
    this.meleeRoot = this.trackNode(new TransformNode("hb-vm-melee-root", scene));
    this.meleeRoot.parent = this.infantryRoot;
    this.meleeRoot.setEnabled(false);
    this.buildAllMeleeSlots(darkIronMat, bronzeMat, steelMat, dreadEmberMat);
    this.setDisplayedMelee("gauntlet");

    // 4. Wave 5 Atlan Mech Colossal Dual Hydraulic Gauntlets
    const atlan = this.buildAtlanFists(atlanOliveMat, darkIronMat, crimsonBeaconMat);
    this.atlanRoot = atlan.root;
    this.atlanLeftFist = atlan.leftFist;
    this.atlanRightFist = atlan.rightFist;
    this.atlanLeftFallback = atlan.leftFallback;
    this.atlanRightFallback = atlan.rightFallback;
    this.atlanRoot.setEnabled(false);

    if (catalog.getLoadedCount() > 0) {
      this.onModelsLoaded();
    }
  }

  public getDisplayedWeapon(): WeaponId {
    return this.activeDisplayedWeapon;
  }

  public getDisplayedMelee(): MeleeWeaponId {
    return this.activeDisplayedMelee;
  }

  /**
   * Writes the exact world-space `MuzzlePivot` position of the currently displayed infantry
   * firearm into `out` with zero heap allocations. Returns `false` when hidden/disposed/Atlan.
   */
  public getActiveMuzzleWorldPosition(out: Vector3): boolean {
    if (this.disposed || !this.viewmodelRoot.isEnabled() || !this.infantryRoot.isEnabled()) {
      return false;
    }
    const slot = this.weaponSlots.get(this.activeDisplayedWeapon);
    if (!slot) {
      return false;
    }
    this.weaponRoot.computeWorldMatrix(true);
    Vector3.TransformCoordinatesToRef(slot.muzzleLocalPos, this.weaponRoot.getWorldMatrix(), out);
    return Number.isFinite(out.x) && Number.isFinite(out.y) && Number.isFinite(out.z);
  }

  /**
   * Forces the starting infantry viewmodels (Shield Saw + Combat Shotgun) visible behind the
   * opaque loading screen so their PBR shaders compile before the player enters Wave 1.
   */
  public setShaderWarmupVisible(active: boolean): void {
    if (this.disposed) {
      return;
    }
    this.shaderWarmupVisible = active;
    if (active) {
      this.viewmodelRoot.setEnabled(true);
      this.infantryRoot.setEnabled(true);
      this.atlanRoot.setEnabled(false);
      this.muzzleFlashRoot.setEnabled(true);
    } else {
      this.muzzleFlashRoot.setEnabled(false);
    }
  }

  /**
   * Incrementally upgrades a single newly-loaded viewmodel `.glb`.
   * Returns `true` if any viewmodel slot was upgraded.
   */
  public upgradeLoadedModel(id: HellbreakerModelId): boolean {
    if (this.disposed || this.swappedModels.has(id) || !this.catalog.isLoaded(id)) {
      return false;
    }

    if (id === "vm-shield-saw") {
      const inst = this.catalog.instantiate("vm-shield-saw", {
        namePrefix: "hb-vm-shield-glb",
        maxSimultaneousLights: MAX_SIMULTANEOUS_LIGHTS,
        parent: this.shieldVmRoot,
      });
      if (inst) {
        inst.root.scaling.set(0.78, 0.78, 0.78);
        this.modelInstances.push(inst);
        this.shieldFallbackRoot.setEnabled(false);
        this.swappedModels.add("vm-shield-saw");

        const sawNode = this.findNamedChild(inst.root, "SawTeethRing");
        if (sawNode) {
          sawNode.rotationQuaternion = null;
          this.glbSawTeethNode = sawNode;
        }
        return true;
      }
      return false;
    }

    if (FIREARM_MODEL_IDS.includes(id)) {
      let swappedAny = false;
      for (let i = 0; i < ALL_WEAPON_IDS.length; i += 1) {
        const weaponId = ALL_WEAPON_IDS[i];
        if (!weaponId) {
          continue;
        }
        const slot = this.weaponSlots.get(weaponId);
        if (!slot || slot.spec.modelId !== id) {
          continue;
        }
        const inst = this.catalog.instantiate(id, {
          namePrefix: `hb-vm-wpn-${weaponId}`,
          maxSimultaneousLights: MAX_SIMULTANEOUS_LIGHTS,
          parent: slot.root,
        });
        if (!inst) {
          continue;
        }
        const s = slot.spec.glbScale;
        inst.root.scaling.set(s, s, s);
        this.modelInstances.push(inst);
        slot.fallbackRoot.setEnabled(false);
        swappedAny = true;

        const muzzlePivot = this.findNamedChild(inst.root, "MuzzlePivot");
        if (muzzlePivot) {
          muzzlePivot.computeWorldMatrix(true);
          const bb = muzzlePivot.getBoundingInfo().boundingBox.center;
          if (Number.isFinite(bb.x) && Number.isFinite(bb.y) && Number.isFinite(bb.z)) {
            slot.muzzleLocalPos.set(bb.x * s, bb.y * s, Math.max(0.45, Math.abs(bb.z) * s));
          }
        }

        if (weaponId === "combat-shotgun") {
          const pump = this.findNamedChild(inst.root, "PumpForend");
          if (pump) {
            slot.pumpForend = pump;
            slot.pumpRestZ = pump.position.z;
          }
        }
        if (weaponId === "shredder") {
          const drum = this.findNamedChild(inst.root, "GrinderDrum");
          if (drum) {
            drum.rotationQuaternion = null;
            slot.grinderDrum = drum;
          }
        }
        if (weaponId === "accelerator" || weaponId === "cycler") {
          const heat = this.findNamedChild(inst.root, "HeatVentEmber");
          if (heat) {
            slot.heatVentNode = heat;
          }
        }
        if (weaponId === "chainshot") {
          const sphere = this.findNamedChild(inst.root, "ChainSphere");
          if (sphere) {
            sphere.rotationQuaternion = null;
            slot.chainSphere = sphere;
          }
        }
        if (weaponId === "impaler") {
          const drum = this.findNamedChild(inst.root, "BrassDrum");
          if (drum) {
            drum.rotationQuaternion = null;
            slot.brassDrum = drum;
          }
        }
        if (weaponId === "bfc") {
          const limbs = this.findNamedChild(inst.root, "BowLimbs");
          if (limbs) {
            slot.bowLimbs = limbs;
          }
        }
      }
      if (swappedAny) {
        this.swappedModels.add(id);
        return true;
      }
      return false;
    }

    if (id === "vm-melee-gauntlet") {
      const slot = this.meleeSlots.get("gauntlet");
      if (slot) {
        const inst = this.catalog.instantiate("vm-melee-gauntlet", {
          namePrefix: "hb-vm-melee-gauntlet",
          maxSimultaneousLights: MAX_SIMULTANEOUS_LIGHTS,
          parent: slot.root,
        });
        if (inst) {
          inst.root.scaling.set(0.95, 0.95, 0.95);
          this.modelInstances.push(inst);
          slot.fallbackRoot.setEnabled(false);
          this.swappedModels.add("vm-melee-gauntlet");
          return true;
        }
      }
      return false;
    }

    if (id === "vm-melee-flail") {
      let swappedFlail = false;
      const flailSlot = this.meleeSlots.get("flail");
      if (flailSlot) {
        const inst = this.catalog.instantiate("vm-melee-flail", {
          namePrefix: "hb-vm-melee-flail",
          maxSimultaneousLights: MAX_SIMULTANEOUS_LIGHTS,
          parent: flailSlot.root,
        });
        if (inst) {
          inst.root.scaling.set(0.92, 0.92, 0.92);
          this.modelInstances.push(inst);
          flailSlot.fallbackRoot.setEnabled(false);
          swappedFlail = true;
        }
      }

      const dreadSlot = this.meleeSlots.get("dreadmace");
      if (dreadSlot) {
        const inst = this.catalog.instantiate("vm-melee-flail", {
          namePrefix: "hb-vm-melee-dreadmace",
          maxSimultaneousLights: MAX_SIMULTANEOUS_LIGHTS,
          parent: dreadSlot.root,
        });
        if (inst) {
          inst.root.scaling.set(1.26, 1.26, 1.18);
          this.modelInstances.push(inst);
          dreadSlot.fallbackRoot.setEnabled(false);
          swappedFlail = true;
        }
      }

      if (swappedFlail) {
        this.swappedModels.add("vm-melee-flail");
        return true;
      }
      return false;
    }

    if (id === "vm-atlan-gauntlet") {
      let swappedAtlan = false;
      const leftInst = this.catalog.instantiate("vm-atlan-gauntlet", {
        namePrefix: "hb-vm-atlan-glb-l",
        maxSimultaneousLights: MAX_SIMULTANEOUS_LIGHTS,
        parent: this.atlanLeftFist,
      });
      if (leftInst) {
        leftInst.root.scaling.set(0.92, 0.92, 0.92);
        this.modelInstances.push(leftInst);
        this.atlanLeftFallback.setEnabled(false);
        this.atlanLeftReactorNode = this.findNamedChild(leftInst.root, "ReactorVents");
        swappedAtlan = true;
      }

      const rightInst = this.catalog.instantiate("vm-atlan-gauntlet", {
        namePrefix: "hb-vm-atlan-glb-r",
        maxSimultaneousLights: MAX_SIMULTANEOUS_LIGHTS,
        parent: this.atlanRightFist,
      });
      if (rightInst) {
        rightInst.root.scaling.set(-0.92, 0.92, 0.92);
        this.modelInstances.push(rightInst);
        this.atlanRightFallback.setEnabled(false);
        this.atlanRightReactorNode = this.findNamedChild(rightInst.root, "ReactorVents");
        swappedAtlan = true;
      }

      if (swappedAtlan) {
        this.swappedModels.add("vm-atlan-gauntlet");
        return true;
      }
      return false;
    }

    return false;
  }

  public onModelsLoaded(): void {
    if (this.disposed || this.catalog.getLoadedCount() === 0) {
      return;
    }
    this.upgradeLoadedModel("vm-shield-saw");
    for (let m = 0; m < FIREARM_MODEL_IDS.length; m += 1) {
      const modelId = FIREARM_MODEL_IDS[m];
      if (modelId) {
        this.upgradeLoadedModel(modelId);
      }
    }
    this.upgradeLoadedModel("vm-melee-gauntlet");
    this.upgradeLoadedModel("vm-melee-flail");
    this.upgradeLoadedModel("vm-atlan-gauntlet");
  }

  public update(snapshot: SimSnapshot, dtSec: number): void {
    if (this.disposed) {
      return;
    }

    const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.1) : 0;
    const showVm = this.shaderWarmupVisible || snapshot.mode !== "title";
    if (this.viewmodelRoot.isEnabled() !== showVm) {
      this.viewmodelRoot.setEnabled(showVm);
    }
    if (!showVm) {
      return;
    }

    const isAtlan = snapshot.simMode === "atlan";
    if (this.infantryRoot.isEnabled() === isAtlan) {
      this.infantryRoot.setEnabled(!isAtlan);
    }
    if (this.atlanRoot.isEnabled() !== isAtlan) {
      this.atlanRoot.setEnabled(isAtlan);
    }

    if (isAtlan) {
      this.updateAtlanFists(snapshot, safeDt);
      return;
    }

    this.updateShieldSaw(snapshot, safeDt);
    this.updateFirearm(snapshot, safeDt);
    this.updateMelee(snapshot);
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    for (let i = 0; i < this.modelInstances.length; i += 1) {
      this.modelInstances[i]?.dispose();
    }
    this.modelInstances.length = 0;

    for (let i = this.disposables.length - 1; i >= 0; i -= 1) {
      this.disposables[i]?.dispose();
    }
    this.disposables.length = 0;

    for (let i = 0; i < this.materials.length; i += 1) {
      this.materials[i]?.dispose();
    }
    this.materials.length = 0;

    this.weaponSlots.clear();
    this.meleeSlots.clear();
    this.swappedModels.clear();
    this.muzzleFlashFins.length = 0;
    this.glbSawTeethNode = null;
    this.atlanLeftReactorNode = null;
    this.atlanRightReactorNode = null;
  }

  private registerMaterial(mat: StandardMaterial): StandardMaterial {
    this.materials.push(mat);
    return mat;
  }

  private trackMesh(mesh: Mesh): Mesh {
    mesh.isPickable = false;
    this.disposables.push(mesh);
    return mesh;
  }

  private trackNode(node: TransformNode): TransformNode {
    this.disposables.push(node);
    return node;
  }

  private findNamedChild(root: TransformNode, token: string): AbstractMesh | null {
    const meshes = root.getChildMeshes(false);
    for (let i = 0; i < meshes.length; i += 1) {
      const m = meshes[i];
      if (m && m.name.includes(token)) {
        return m;
      }
    }
    return null;
  }

  private setDisplayedWeapon(id: WeaponId): void {
    this.activeDisplayedWeapon = id;
    for (const slot of this.weaponSlots.values()) {
      const enabled = slot.id === id;
      if (slot.root.isEnabled() !== enabled) {
        slot.root.setEnabled(enabled);
      }
    }
  }

  private setDisplayedMelee(id: MeleeWeaponId): void {
    this.activeDisplayedMelee = id;
    for (const slot of this.meleeSlots.values()) {
      const enabled = slot.id === id;
      if (slot.root.isEnabled() !== enabled) {
        slot.root.setEnabled(enabled);
      }
    }
  }

  private applyFlashMaterials(kind: "amber" | "cyan" | "emerald"): void {
    if (this.lastFlashKind === kind) {
      return;
    }
    this.lastFlashKind = kind;
    const core =
      kind === "cyan"
        ? this.matFlashCyanCore
        : kind === "emerald"
          ? this.matFlashEmeraldCore
          : this.matFlashAmberCore;
    const outer =
      kind === "cyan"
        ? this.matFlashCyanOuter
        : kind === "emerald"
          ? this.matFlashEmeraldOuter
          : this.matFlashAmberOuter;

    for (let i = 0; i < this.muzzleFlashFins.length; i += 1) {
      const fin = this.muzzleFlashFins[i];
      if (fin) {
        fin.material = i === 0 ? core : outer;
      }
    }
  }

  private updateShieldSaw(snapshot: SimSnapshot, dtSec: number): void {
    const p = snapshot.player;
    const shieldInHand = !snapshot.thrownShield.active;
    if (this.shieldVmRoot.isEnabled() !== shieldInHand) {
      this.shieldVmRoot.setEnabled(shieldInHand);
    }
    if (!shieldInHand) {
      return;
    }

    const strideWeight = p.grounded ? clamp(p.moveSpeedNorm, 0, 1) : 0.15;
    const swayX = Math.cos(p.stridePhase) * 0.018 * strideWeight;
    const swayY = Math.abs(Math.sin(p.stridePhase)) * -0.022 * strideWeight;

    const raise = clamp(p.shieldRaiseProgress, 0, 1);
    const broken = p.shieldState === "guard-broken";
    const charging = p.shieldState === "charging" || p.shieldCharge.active;

    if (broken !== this.shieldShowingBroken) {
      this.shieldShowingBroken = broken;
      this.shieldFallbackPlate.material = broken ? this.matShieldBroken : this.matShieldPlate;
    }

    // DOOM: The Dark Ages held-forearm stance: front dome (+Z local) faces FORWARD toward enemies
    // while the Slayer holds the strapped rear (-Z) low on his left forearm.
    // Idle anchors the lower half off-screen bottom-left tilted forward (+rotX) so the heavy riveted
    // upper rim and curved saw teeth sweep cleanly across the lower-left foreground; blocking/parrying
    // heaves the forearm up & inward into a braced guard facing incoming attacks.
    if (charging) {
      const chargeShake = Math.sin(snapshot.visualClockSec * 55) * 0.01;
      this.shieldVmRoot.position.set(-0.22 + chargeShake, -0.28, 0.62);
      this.shieldVmRoot.rotation.set(0.22, -0.12, -0.06);
    } else {
      const brokenDrop = broken ? -0.14 : 0;
      const brokenJitter = broken ? Math.sin(snapshot.visualClockSec * 42) * 0.015 : 0;

      // Held left-forearm framing: idle (-0.42, -0.54, 0.56) low bottom-left arc -> braced block (-0.30, -0.34, 0.56)
      this.shieldVmRoot.position.set(
        lerp(-0.42, -0.3, raise) + swayX * (1 - raise * 0.65) + brokenJitter,
        lerp(-0.54, -0.34, raise) + swayY * (1 - raise * 0.65) + brokenDrop,
        lerp(0.56, 0.56, raise),
      );
      this.shieldVmRoot.rotation.set(
        lerp(0.76, 0.3, raise) + (broken ? 0.22 : 0),
        lerp(-0.24, -0.16, raise) + (broken ? -0.34 : 0),
        lerp(-0.22, -0.08, raise) + (broken ? 0.26 : 0),
      );
    }

    const spinRate = charging
      ? 28
      : p.parryFlashTimer > 0
        ? 24
        : broken
          ? 0.5
          : raise > 0.4
            ? 24
            : 5.5;
    this.shieldSpinAngle += dtSec * spinRate;

    const teethScale = broken ? 0.84 : charging || raise > 0.35 ? 1.06 : 0.98;
    if (this.glbSawTeethNode) {
      this.glbSawTeethNode.rotation.z = this.shieldSpinAngle;
      this.glbSawTeethNode.scaling.set(teethScale, teethScale, 1);
    } else {
      this.shieldFallbackSawRing.rotation.z = this.shieldSpinAngle;
      this.shieldFallbackSawRing.scaling.set(teethScale, teethScale, 1);
    }

    const showParryGlow = p.parryFlashTimer > 0 || p.parryWindowTimer > 0 || charging;
    if (this.shieldParryGlow.isEnabled() !== showParryGlow) {
      this.shieldParryGlow.setEnabled(showParryGlow);
    }
    if (showParryGlow) {
      const shimmer = Math.sin(snapshot.visualClockSec * 24) * 0.02;
      const pulse = p.parryFlashTimer > 0 ? 1.02 : charging ? 1.015 : 1.0 + shimmer * 0.4;
      this.shieldParryGlow.scaling.set(pulse, pulse, pulse);
      this.matParryGlow.alpha =
        p.parryFlashTimer > 0 ? 0.34 : charging ? 0.32 : clamp(0.3 + shimmer, 0.28, 0.34);
    } else {
      this.shieldParryGlow.scaling.set(1, 1, 1);
      this.matParryGlow.alpha = 0.3;
    }
  }

  private updateFirearm(snapshot: SimSnapshot, dtSec: number): void {
    const p = snapshot.player;
    const strideWeight = p.grounded ? clamp(p.moveSpeedNorm, 0, 1) : 0.15;
    const swayX = Math.cos(p.stridePhase) * 0.022 * strideWeight;
    const swayY = Math.abs(Math.sin(p.stridePhase)) * -0.026 * strideWeight;

    // 0.32–0.38s weapon swap dip/raise curve
    let displayedWeapon: WeaponId = p.equippedWeapon;
    let swapDip = 0;
    if (p.weaponSwapTimer > 0 && p.weaponSwapDuration > 0.01) {
      const progress = clamp(1 - p.weaponSwapTimer / p.weaponSwapDuration, 0, 1);
      swapDip = Math.sin(progress * Math.PI);
      if (progress < 0.5) {
        displayedWeapon = p.previousWeapon;
      }
    }

    if (displayedWeapon !== this.activeDisplayedWeapon) {
      this.setDisplayedWeapon(displayedWeapon);
    }

    const slot = this.weaponSlots.get(displayedWeapon);
    const base = slot ? slot.spec.baseOffset : WEAPON_SLOT_SPECS["combat-shotgun"].baseOffset;

    const meleeActive = p.meleeAnimTimer > 0 || p.gloryStrikeTimer > 0;
    const meleeLower = meleeActive ? -0.24 : 0;
    const recoil = clamp(Math.max(p.weaponRecoil, p.shotgunRecoil), 0, 1);

    const chargeShake =
      displayedWeapon === "chainshot" && (p.chainshotCharge > 0.1 || p.chainshotParryCharged)
        ? Math.sin(snapshot.visualClockSec * 48) * 0.008 * Math.max(p.chainshotCharge, 0.5)
        : 0;

    this.weaponRoot.position.set(
      base.x - swayX * 0.9 + chargeShake,
      base.y + swayY - recoil * 0.045 - swapDip * 0.28 + meleeLower,
      base.z - recoil * 0.13 - swapDip * 0.08,
    );
    this.weaponRoot.rotation.set(
      -recoil * 0.28 + swapDip * 0.48 + (meleeActive ? 0.38 : 0),
      -0.06,
      swayX * 0.8,
    );

    // Weapon-specific sculpted sub-mesh animation
    if (slot) {
      if (displayedWeapon === "combat-shotgun" && slot.pumpForend) {
        const pumpPhase =
          p.weaponCooldown > 0.08 && p.weaponCooldown < 0.42
            ? Math.sin(((p.weaponCooldown - 0.08) / 0.34) * Math.PI)
            : 0;
        slot.pumpForend.position.z = slot.pumpRestZ - pumpPhase * 0.075;
      }
      if (displayedWeapon === "shredder" && slot.grinderDrum) {
        this.shredderDrumAngle += dtSec * (recoil > 0.05 ? 24 : 2.5);
        slot.grinderDrum.rotation.x = this.shredderDrumAngle;
      }
      if (
        slot.heatVentNode &&
        (displayedWeapon === "accelerator" || displayedWeapon === "cycler")
      ) {
        const heatScale = 1 + clamp(p.acceleratorHeat, 0, 1) * 0.18;
        slot.heatVentNode.scaling.set(heatScale, heatScale, heatScale);
      }
      if (displayedWeapon === "chainshot" && slot.chainSphere) {
        const charge = p.chainshotParryCharged ? 1 : clamp(p.chainshotCharge, 0, 1);
        this.chainSphereAngle += dtSec * (1.8 + charge * 14);
        slot.chainSphere.rotation.y = this.chainSphereAngle;
        const sphereScale = 1 + charge * 0.14;
        slot.chainSphere.scaling.set(sphereScale, sphereScale, sphereScale);
      }
      if (displayedWeapon === "impaler" && slot.brassDrum) {
        this.impalerDrumAngle += dtSec * (recoil > 0.05 ? 16 : 0.8);
        slot.brassDrum.rotation.z = this.impalerDrumAngle;
      }
      if (displayedWeapon === "bfc" && slot.bowLimbs) {
        const flex = 1 - recoil * 0.08;
        slot.bowLimbs.scaling.set(flex, 1, 1 + recoil * 0.06);
      }
      if (slot.cyclerArcOverlay) {
        const arcPulse = 0.92 + Math.sin(snapshot.visualClockSec * 22) * 0.12;
        slot.cyclerArcOverlay.scaling.set(arcPulse, arcPulse, 1);
      }
    }

    // Muzzle flash anchored cleanly to active weapon's MuzzlePivot
    const flashVisible = p.muzzleFlashTimer > 0 && !meleeActive && swapDip < 0.25;
    if (this.muzzleFlashRoot.isEnabled() !== flashVisible) {
      this.muzzleFlashRoot.setEnabled(flashVisible);
    }
    if (flashVisible && slot) {
      this.applyFlashMaterials(slot.spec.flashKind);
      this.muzzleFlashRoot.position.copyFrom(slot.muzzleLocalPos);
      const fScale = 0.85 + clamp(p.muzzleFlashTimer * 12, 0, 0.7);
      this.muzzleFlashRoot.scaling.set(fScale, fScale, fScale);
      this.muzzleFlashRoot.rotation.z = snapshot.visualClockSec * 27;
    }
  }

  private updateMelee(snapshot: SimSnapshot): void {
    const p = snapshot.player;
    const gloryActive = p.gloryStrikeTimer > 0;
    const meleeActive = p.meleeAnimTimer > 0 || gloryActive;
    if (this.meleeRoot.isEnabled() !== meleeActive) {
      this.meleeRoot.setEnabled(meleeActive);
    }
    if (!meleeActive) {
      return;
    }

    if (p.equippedMelee !== this.activeDisplayedMelee) {
      this.setDisplayedMelee(p.equippedMelee);
    }

    if (gloryActive) {
      const progress = clamp(1 - p.gloryStrikeTimer / 0.35, 0, 1);
      const lunge = Math.sin(progress * Math.PI);
      this.meleeRoot.position.set(0.14 - lunge * 0.18, -0.14 + lunge * 0.08, 0.42 + lunge * 0.48);
      this.meleeRoot.rotation.set(-0.22 + lunge * 0.42, -0.25 + lunge * 0.5, 0.18);
      return;
    }

    const dur = p.meleeAnimDuration > 0.01 ? p.meleeAnimDuration : 0.28;
    const progress = clamp(1 - p.meleeAnimTimer / dur, 0, 1);
    const swingCurve = Math.sin(progress * Math.PI);
    const sweepDir = p.meleeComboStep === 2 ? -1 : 1;
    const isOverheadSlam =
      p.meleeComboStep === 3 || p.meleeComboStep === 4 || p.equippedMelee === "dreadmace";
    const slamY = isOverheadSlam ? lerp(0.22, -0.28, progress) : -0.18 + swingCurve * 0.12;

    this.meleeRoot.position.set(
      sweepDir * lerp(0.4, -0.26, progress),
      slamY,
      0.48 + swingCurve * 0.4,
    );
    this.meleeRoot.rotation.set(
      isOverheadSlam ? lerp(-0.55, 0.55, progress) : -0.18,
      sweepDir * lerp(-0.65, 0.7, progress),
      sweepDir * 0.32,
    );
  }

  private updateAtlanFists(snapshot: SimSnapshot, dtSec: number): void {
    const p = snapshot.player;
    const a = snapshot.atlan;
    const clock = snapshot.visualClockSec;

    // Detect fresh Earth Stomp activation via cooldown jump
    if (a.stompCooldown > this.lastAtlanStompCooldown + 0.35) {
      this.atlanStompAnimTimer = 0.42;
    }
    this.lastAtlanStompCooldown = a.stompCooldown;
    if (this.atlanStompAnimTimer > 0) {
      this.atlanStompAnimTimer = Math.max(0, this.atlanStompAnimTimer - dtSec);
    }

    const gaitWeight = clamp(p.moveSpeedNorm, 0, 1);
    const gaitY = Math.sin(p.stridePhase * 2) * 0.055 * gaitWeight;
    const gaitX = Math.cos(p.stridePhase) * 0.036 * gaitWeight;
    const idleBreath = Math.sin(clock * 2.2) * 0.014;

    // Perfect Dodge hydraulic cross-guard brace
    const dodgeActive = a.dodgeWindowTimer > 0;
    const dodgeInward = dodgeActive ? 0.16 : 0;
    const dodgeRaise = dodgeActive ? 0.12 : 0;
    const dodgeRoll = dodgeActive ? 0.22 : 0;

    // Earth Stomp twin-fist downward slam curve
    const stompCurve =
      this.atlanStompAnimTimer > 0 ? Math.sin((1 - this.atlanStompAnimTimer / 0.42) * Math.PI) : 0;
    const stompDrop = -stompCurve * 0.24;
    const stompPitch = stompCurve * 0.44;
    const stompShake = stompCurve > 0.2 ? Math.sin(clock * 65) * 0.014 : 0;

    let leftThrust = 0;
    let rightThrust = 0;
    let leftTwist = 0;
    let rightTwist = 0;

    if (a.punchAnimTimer > 0) {
      const progress = clamp(1 - a.punchAnimTimer / 0.34, 0, 1);
      const punch = Math.sin(progress * Math.PI);
      if (a.comboStep === 1) {
        leftThrust = punch * 0.62;
        leftTwist = punch * 0.42;
      } else if (a.comboStep === 2) {
        rightThrust = punch * 0.64;
        rightTwist = -punch * 0.42;
      } else {
        // Combo finisher / Rocket Punch / Palm Strike twin-piston colossal lunge
        leftThrust = punch * 0.54;
        rightThrust = punch * 0.72;
        leftTwist = punch * 0.24;
        rightTwist = -punch * 0.48;
      }
    }

    this.atlanLeftFist.position.set(
      -0.58 + dodgeInward + gaitX + leftThrust * 0.26 + stompShake,
      -0.37 + dodgeRaise + idleBreath + gaitY + leftThrust * 0.14 + stompDrop,
      0.86 + leftThrust - stompCurve * 0.08,
    );
    this.atlanLeftFist.rotation.set(
      -leftThrust * 0.24 + stompPitch,
      0.28 - leftTwist,
      -0.12 - dodgeRoll,
    );

    this.atlanRightFist.position.set(
      0.58 - dodgeInward + gaitX - rightThrust * 0.26 - stompShake,
      -0.37 + dodgeRaise + idleBreath - gaitY + rightThrust * 0.14 + stompDrop,
      0.86 + rightThrust - stompCurve * 0.08,
    );
    this.atlanRightFist.rotation.set(
      -rightThrust * 0.24 + stompPitch,
      -0.28 - rightTwist,
      0.12 + dodgeRoll,
    );

    // Finisher Ready overdrive pulse on cyan reactor vents (fallback + sculpted .glb!)
    const overdrivePulse = a.finisherReady ? 1.0 + Math.sin(clock * 12) * 0.16 : 1.0;
    const glowBoost = a.finisherReady ? 0.85 + Math.sin(clock * 12) * 0.15 : 0.72;
    this.matAtlanCyan.emissiveColor.set(0.36 * glowBoost, 0.88 * glowBoost, 1.0 * glowBoost);

    if (this.atlanLeftReactorNode) {
      this.atlanLeftReactorNode.scaling.set(overdrivePulse, overdrivePulse, overdrivePulse);
    }
    if (this.atlanRightReactorNode) {
      this.atlanRightReactorNode.scaling.set(overdrivePulse, overdrivePulse, overdrivePulse);
    }
  }

  private buildShieldViewmodel(
    bronzeMat: StandardMaterial,
    steelMat: StandardMaterial,
    slayerMarkMat: StandardMaterial,
    parryGlowMat: StandardMaterial,
  ): {
    readonly root: TransformNode;
    readonly fallbackRoot: TransformNode;
    readonly plate: Mesh;
    readonly sawRing: TransformNode;
    readonly parryGlow: Mesh;
  } {
    const root = this.trackNode(new TransformNode("hb-vm-shield-root", this.scene));
    root.parent = this.infantryRoot;
    root.position.set(-0.42, -0.54, 0.56);
    root.rotation.set(0.76, -0.24, -0.22);

    const fallbackRoot = this.trackNode(new TransformNode("hb-vm-shield-fb", this.scene));
    fallbackRoot.parent = root;

    const plate = this.trackMesh(
      CreateCylinder(
        "hb-vm-shield-plate",
        { height: 0.06, diameter: 0.7, tessellation: 20 },
        this.scene,
      ),
    );
    plate.parent = fallbackRoot;
    plate.rotation.x = Math.PI * 0.5;
    plate.material = this.matShieldPlate;

    const rim = this.trackMesh(
      CreateTorus(
        "hb-vm-shield-rim",
        { diameter: 0.71, thickness: 0.06, tessellation: 24 },
        this.scene,
      ),
    );
    rim.parent = fallbackRoot;
    rim.rotation.x = Math.PI * 0.5;
    rim.material = bronzeMat;

    // Front dome boss & embossed crimson Slayer's Mark face +Z (matching vm-shield-saw.glb!)
    const boss = this.trackMesh(
      CreateSphere("hb-vm-shield-boss", { diameter: 0.2, segments: 10 }, this.scene),
    );
    boss.parent = fallbackRoot;
    boss.scaling.z = 0.45;
    boss.position.z = 0.025;
    boss.material = bronzeMat;

    const markV = this.trackMesh(
      CreateBox("hb-vm-shield-mark-v", { width: 0.045, height: 0.3, depth: 0.04 }, this.scene),
    );
    markV.parent = fallbackRoot;
    markV.position.z = 0.042;
    markV.material = slayerMarkMat;

    const markH = this.trackMesh(
      CreateBox("hb-vm-shield-mark-h", { width: 0.2, height: 0.045, depth: 0.04 }, this.scene),
    );
    markH.parent = fallbackRoot;
    markH.position.set(0, 0.06, 0.042);
    markH.material = slayerMarkMat;

    const sawRing = this.trackNode(new TransformNode("hb-vm-shield-saw-ring", this.scene));
    sawRing.parent = fallbackRoot;

    for (let i = 0; i < 10; i += 1) {
      const angle = (i / 10) * Math.PI * 2;
      const tooth = this.trackMesh(
        CreateBox(
          `hb-vm-saw-tooth-${String(i)}`,
          { width: 0.088, height: 0.115, depth: 0.026 },
          this.scene,
        ),
      );
      tooth.parent = sawRing;
      tooth.position.set(Math.cos(angle) * 0.39, Math.sin(angle) * 0.39, 0);
      tooth.rotation.z = angle - 0.38;
      tooth.material = steelMat;
    }

    // Sleek additive emerald parry energy rim seated flush on the rear inner bronze bezel (-Z facing player)
    const parryGlow = this.trackMesh(
      CreateTorus(
        "hb-vm-shield-parry-glow",
        { diameter: 0.54, thickness: 0.009, tessellation: 36 },
        this.scene,
      ),
    );
    parryGlow.parent = root;
    parryGlow.position.set(0, 0, -0.052);
    parryGlow.rotation.x = Math.PI * 0.5;
    parryGlow.material = parryGlowMat;
    parryGlow.setEnabled(false);

    return { root, fallbackRoot, plate, sawRing, parryGlow };
  }

  private buildAllFirearmSlots(
    darkIronMat: StandardMaterial,
    bronzeMat: StandardMaterial,
    steelMat: StandardMaterial,
    boneMat: StandardMaterial,
    cyclerCyanMat: StandardMaterial,
    emberMat: StandardMaterial,
    emeraldMat: StandardMaterial,
  ): void {
    for (let i = 0; i < ALL_WEAPON_IDS.length; i += 1) {
      const id = ALL_WEAPON_IDS[i];
      if (!id) {
        continue;
      }
      const spec = WEAPON_SLOT_SPECS[id];
      const slotRoot = this.trackNode(new TransformNode(`hb-vm-slot-${id}`, this.scene));
      slotRoot.parent = this.weaponRoot;

      const fallbackRoot = this.trackNode(new TransformNode(`hb-vm-fb-${id}`, this.scene));
      fallbackRoot.parent = slotRoot;

      const receiver = this.trackMesh(
        CreateBox(
          `hb-vm-fb-${id}-body`,
          {
            width: id === "super-shotgun" || id === "chainshot" || id === "shredder" ? 0.19 : 0.14,
            height: id === "bfc" ? 0.17 : 0.14,
            depth: id === "impaler" || id === "bfc" ? 0.56 : 0.44,
          },
          this.scene,
        ),
      );
      receiver.parent = fallbackRoot;
      receiver.material = darkIronMat;

      if (id === "super-shotgun") {
        for (let s = -1; s <= 1; s += 2) {
          const barrel = this.trackMesh(
            CreateCylinder(
              `hb-vm-fb-ssg-b-${s < 0 ? "l" : "r"}`,
              { height: 0.54, diameter: 0.072, tessellation: 10 },
              this.scene,
            ),
          );
          barrel.parent = fallbackRoot;
          barrel.rotation.x = Math.PI * 0.5;
          barrel.position.set(s * 0.046, 0.045, 0.34);
          barrel.material = steelMat;
        }
      } else if (id === "bfc") {
        const limbs = this.trackMesh(
          CreateBox("hb-vm-fb-bfc-limbs", { width: 0.82, height: 0.06, depth: 0.1 }, this.scene),
        );
        limbs.parent = fallbackRoot;
        limbs.position.set(0, 0.04, 0.46);
        limbs.material = bronzeMat;

        const bolt = this.trackMesh(
          CreateCylinder(
            "hb-vm-fb-bfc-bolt",
            { height: 0.64, diameter: 0.055, tessellation: 8 },
            this.scene,
          ),
        );
        bolt.parent = fallbackRoot;
        bolt.rotation.x = Math.PI * 0.5;
        bolt.position.set(0, 0.075, 0.42);
        bolt.material = emeraldMat;
      } else if (id === "chainshot") {
        const ball = this.trackMesh(
          CreateSphere("hb-vm-fb-chainshot-ball", { diameter: 0.18, segments: 8 }, this.scene),
        );
        ball.parent = fallbackRoot;
        ball.position.set(0, 0.09, 0.34);
        ball.material = emberMat;
      } else if (id === "shredder") {
        const skull = this.trackMesh(
          CreateSphere("hb-vm-fb-shredder-skull", { diameter: 0.16, segments: 8 }, this.scene),
        );
        skull.parent = fallbackRoot;
        skull.position.set(0, 0.12, 0.08);
        skull.material = boneMat;
      } else {
        const barrel = this.trackMesh(
          CreateCylinder(
            `hb-vm-fb-${id}-barrel`,
            { height: id === "impaler" ? 0.68 : 0.52, diameter: 0.068, tessellation: 10 },
            this.scene,
          ),
        );
        barrel.parent = fallbackRoot;
        barrel.rotation.x = Math.PI * 0.5;
        barrel.position.set(0, 0.045, 0.36);
        barrel.material = id === "accelerator" || id === "cycler" ? steelMat : darkIronMat;
      }

      const accent = this.trackMesh(
        CreateBox(`hb-vm-fb-${id}-trim`, { width: 0.06, height: 0.04, depth: 0.38 }, this.scene),
      );
      accent.parent = fallbackRoot;
      accent.position.set(0, 0.085, 0.16);
      accent.material =
        id === "accelerator" || id === "cycler"
          ? cyclerCyanMat
          : id === "bfc"
            ? emeraldMat
            : bronzeMat;

      let cyclerArcOverlay: TransformNode | null = null;
      if (id === "cycler") {
        cyclerArcOverlay = this.trackNode(new TransformNode("hb-vm-cycler-arcs", this.scene));
        cyclerArcOverlay.parent = slotRoot;
        for (let k = 0; k < 2; k += 1) {
          const arcRing = this.trackMesh(
            CreateTorus(
              `hb-vm-cycler-ring-${String(k)}`,
              { diameter: 0.21, thickness: 0.016, tessellation: 16 },
              this.scene,
            ),
          );
          arcRing.parent = cyclerArcOverlay;
          arcRing.rotation.x = Math.PI * 0.5;
          arcRing.position.set(0, 0.065, 0.28 + k * 0.2);
          arcRing.material = cyclerCyanMat;
        }
      }

      slotRoot.setEnabled(false);
      this.weaponSlots.set(id, {
        id,
        spec,
        root: slotRoot,
        fallbackRoot,
        muzzleLocalPos: new Vector3(
          spec.fallbackMuzzle.x,
          spec.fallbackMuzzle.y,
          spec.fallbackMuzzle.z,
        ),
        cyclerArcOverlay,
        pumpForend: null,
        pumpRestZ: 0,
        grinderDrum: null,
        heatVentNode: null,
        chainSphere: null,
        brassDrum: null,
        bowLimbs: null,
      });
    }
  }

  private buildMuzzleFlashRoot(): TransformNode {
    const root = this.trackNode(new TransformNode("hb-vm-muzzle-flash", this.scene));
    root.parent = this.weaponRoot;
    root.position.set(0, 0.06, 0.66);

    for (let i = 0; i < 3; i += 1) {
      const fin = this.trackMesh(
        CreatePlane(`hb-vm-mf-fin-${String(i)}`, { width: 0.34, height: 0.12 }, this.scene),
      );
      fin.parent = root;
      fin.rotation.z = (i / 3) * Math.PI;
      fin.material = i === 0 ? this.matFlashAmberCore : this.matFlashAmberOuter;
      this.muzzleFlashFins.push(fin);
    }

    root.setEnabled(false);
    return root;
  }

  private buildAllMeleeSlots(
    darkIronMat: StandardMaterial,
    bronzeMat: StandardMaterial,
    steelMat: StandardMaterial,
    emberMat: StandardMaterial,
  ): void {
    for (let i = 0; i < ALL_MELEE_IDS.length; i += 1) {
      const id = ALL_MELEE_IDS[i];
      if (!id) {
        continue;
      }
      const root = this.trackNode(new TransformNode(`hb-vm-melee-${id}`, this.scene));
      root.parent = this.meleeRoot;

      const fallbackRoot = this.trackNode(new TransformNode(`hb-vm-melee-fb-${id}`, this.scene));
      fallbackRoot.parent = root;

      let dreadmaceOverlay: TransformNode | null = null;

      if (id === "gauntlet") {
        const forearm = this.trackMesh(
          CreateBox("hb-vm-gauntlet-arm", { width: 0.16, height: 0.14, depth: 0.32 }, this.scene),
        );
        forearm.parent = fallbackRoot;
        forearm.material = darkIronMat;

        const fist = this.trackMesh(
          CreateBox("hb-vm-gauntlet-fist", { width: 0.19, height: 0.17, depth: 0.18 }, this.scene),
        );
        fist.parent = fallbackRoot;
        fist.position.set(0, 0.02, 0.2);
        fist.material = bronzeMat;

        const knuckleBar = this.trackMesh(
          CreateBox(
            "hb-vm-gauntlet-knuckles",
            { width: 0.21, height: 0.06, depth: 0.06 },
            this.scene,
          ),
        );
        knuckleBar.parent = fallbackRoot;
        knuckleBar.position.set(0, 0.04, 0.29);
        knuckleBar.material = emberMat;
      } else {
        const isDread = id === "dreadmace";
        const haft = this.trackMesh(
          CreateCylinder(
            `hb-vm-${id}-haft`,
            { height: isDread ? 0.68 : 0.52, diameter: isDread ? 0.065 : 0.048, tessellation: 8 },
            this.scene,
          ),
        );
        haft.parent = fallbackRoot;
        haft.rotation.x = Math.PI * 0.5;
        haft.position.set(0, 0, 0.18);
        haft.material = darkIronMat;

        const head = this.trackMesh(
          CreateSphere(
            `hb-vm-${id}-head`,
            { diameter: isDread ? 0.3 : 0.22, segments: 8 },
            this.scene,
          ),
        );
        head.parent = fallbackRoot;
        head.position.set(0, isDread ? 0.02 : -0.08, isDread ? 0.54 : 0.52);
        head.material = isDread ? darkIronMat : steelMat;

        if (isDread) {
          dreadmaceOverlay = this.trackNode(
            new TransformNode("hb-vm-dreadmace-overlay", this.scene),
          );
          dreadmaceOverlay.parent = root;
          const collar = this.trackMesh(
            CreateTorus(
              "hb-vm-dreadmace-collar",
              { diameter: 0.24, thickness: 0.036, tessellation: 14 },
              this.scene,
            ),
          );
          collar.parent = dreadmaceOverlay;
          collar.position.set(0, -0.1, 0.58);
          collar.material = emberMat;
        }
      }

      root.setEnabled(false);
      this.meleeSlots.set(id, { id, root, fallbackRoot, dreadmaceOverlay });
    }
  }

  private buildAtlanFists(
    atlanOliveMat: StandardMaterial,
    darkIronMat: StandardMaterial,
    crimsonBeaconMat: StandardMaterial,
  ): {
    readonly root: TransformNode;
    readonly leftFist: TransformNode;
    readonly rightFist: TransformNode;
    readonly leftFallback: TransformNode;
    readonly rightFallback: TransformNode;
  } {
    const root = this.trackNode(new TransformNode("hb-vm-atlan-root", this.scene));
    root.parent = this.viewmodelRoot;

    const makeFist = (
      side: "l" | "r",
    ): { readonly fistRoot: TransformNode; readonly fallbackRoot: TransformNode } => {
      const fistRoot = this.trackNode(new TransformNode(`hb-vm-atlan-fist-${side}`, this.scene));
      fistRoot.parent = root;

      const fallbackRoot = this.trackNode(new TransformNode(`hb-vm-atlan-fb-${side}`, this.scene));
      fallbackRoot.parent = fistRoot;

      const forearm = this.trackMesh(
        CreateBox(
          `hb-vm-atlan-arm-${side}`,
          { width: 0.34, height: 0.32, depth: 0.62 },
          this.scene,
        ),
      );
      forearm.parent = fallbackRoot;
      forearm.material = atlanOliveMat;

      const gauntlet = this.trackMesh(
        CreateBox(
          `hb-vm-atlan-knuckle-${side}`,
          { width: 0.4, height: 0.36, depth: 0.34 },
          this.scene,
        ),
      );
      gauntlet.parent = fallbackRoot;
      gauntlet.position.set(0, 0.04, 0.42);
      gauntlet.material = darkIronMat;

      const reactorStrip = this.trackMesh(
        CreateBox(
          `hb-vm-atlan-cyan-${side}`,
          { width: 0.26, height: 0.07, depth: 0.26 },
          this.scene,
        ),
      );
      reactorStrip.parent = fallbackRoot;
      reactorStrip.position.set(0, 0.18, 0.16);
      reactorStrip.material = this.matAtlanCyan;

      const beacon = this.trackMesh(
        CreateBox(
          `hb-vm-atlan-beacon-${side}`,
          { width: 0.08, height: 0.08, depth: 0.08 },
          this.scene,
        ),
      );
      beacon.parent = fallbackRoot;
      beacon.position.set(side === "l" ? -0.18 : 0.18, 0.14, -0.18);
      beacon.material = crimsonBeaconMat;

      return { fistRoot, fallbackRoot };
    };

    const left = makeFist("l");
    const right = makeFist("r");
    return {
      root,
      leftFist: left.fistRoot,
      rightFist: right.fistRoot,
      leftFallback: left.fallbackRoot,
      rightFallback: right.fallbackRoot,
    };
  }
}
