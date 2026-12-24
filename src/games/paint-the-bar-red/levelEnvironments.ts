import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import {
  BAR_BACKROOM_CEILING_Y,
  BAR_BACKROOM_DOOR_HALF_WIDTH,
  BAR_BACKROOM_DOOR_HEIGHT,
  BAR_BACKROOM_MAX_X,
  BAR_BACKROOM_MAX_Z,
  BAR_BACKROOM_MIN_X,
  BAR_BACKROOM_MIN_Z,
  BAR_COUNTER_HEIGHT,
  BAR_MAIN_CEILING_Y,
  BAR_MAIN_MAX_X,
  BAR_MAIN_MAX_Z,
  BAR_MAIN_MIN_X,
  BAR_MAIN_MIN_Z,
  BAR_MAIN_RIDGE_Y,
  BAR_MEZZANINE_NORTH_MIN_Z,
  BAR_MEZZANINE_RAILING_H,
  BAR_MEZZANINE_WEST_MAX_X,
  BAR_MEZZANINE_WEST_MIN_Z,
  BAR_MEZZANINE_Y,
  BAR_PALETTE,
  BAR_POOL_TABLE_HEIGHT,
  BAR_STAGE_HEIGHT,
  BAR_STAGE_MAX_X,
  BAR_STAGE_MAX_Z,
  BAR_STAGE_MIN_X,
  BAR_STAGE_MIN_Z,
  BAR_STAIRS_END_X,
  BAR_STAIRS_LANDING_MIN_X,
  BAR_STAIRS_MAX_Z,
  BAR_STAIRS_MIN_Z,
  BAR_STAIRS_START_X,
  BAR_TABLE_HEIGHT,
  BAR_TRUSS_Z_POSITIONS,
  MOOSE_HEAD_POS,
  type LevelId,
} from "./config.ts";
import type { LevelDefinition } from "./levels.ts";
import type { BarModelCatalog, BarModelId } from "./modelCatalog.ts";

export interface LevelEnvironmentInstance {
  readonly levelId: LevelId;
  update(animTime: number, dtSec: number): void;
  upgradeCompiledModels(catalog: BarModelCatalog): void;
  dispose(): void;
}

interface StaticPropSlot {
  readonly id: string;
  readonly modelId: BarModelId;
  readonly root: TransformNode;
  fallbackRoot: TransformNode | null;
  readonly freezeInstance: boolean;
  instance: ModelInstance | null;
}

const SCRATCH_MATRIX = new Matrix();

const BIKER_MEZZANINE_PILLARS: readonly { readonly x: number; readonly z: number }[] = [
  { x: -8.8, z: 5.2 },
  { x: -4.0, z: 5.2 },
  { x: 0.5, z: 5.2 },
  { x: 4.7, z: 5.2 },
  { x: 10.7, z: 5.2 },
  { x: -8.8, z: 0.5 },
  { x: -8.8, z: -4.0 },
  { x: -8.8, z: -7.4 },
];

const PRISON_TABLE_CENTERS: readonly {
  readonly id: string;
  readonly x: number;
  readonly z: number;
}[] = [
  { id: "prison-table-1", x: -6.0, z: -5.4 },
  { id: "prison-table-2", x: -1.6, z: -5.4 },
  { id: "prison-table-3", x: -6.0, z: -0.8 },
  { id: "prison-table-4", x: -1.6, z: -0.8 },
  { id: "prison-table-5", x: -6.0, z: 3.8 },
  { id: "prison-table-6", x: -1.6, z: 3.8 },
];

const PRISON_CATWALK_PILLARS: readonly { readonly x: number; readonly z: number }[] = [
  { x: 10.3, z: -8.4 },
  { x: 10.3, z: -3.5 },
  { x: 10.3, z: 2.0 },
  { x: 10.3, z: 7.4 },
  { x: 5.0, z: 7.4 },
  { x: -1.0, z: 7.4 },
  { x: -6.5, z: 7.4 },
  { x: -10.3, z: -8.4 },
  { x: -10.3, z: -3.5 },
  { x: -10.3, z: -0.4 },
];

// Disco 120 BPM animated LED floor color constants (hoisted for zero per-frame allocations)
const DISCO_BORDER_BASE = Color3.FromHexString("#3A2622");
const DISCO_BORDER_PULSE = Color3.FromHexString("#4F3228");
const DISCO_CYAN = Color3.FromHexString("#00D8FF");
const DISCO_YELLOW = Color3.FromHexString("#FFE620");
const DISCO_EMERALD = Color3.FromHexString("#00FF88");
const DISCO_MAGENTA = Color3.FromHexString("#FF38B8");
const DISCO_CENTER_DARK = Color3.FromHexString("#221626");

function canCreateSignTexture(scene: Scene): boolean {
  if (!scene.getEngine().getRenderingCanvas() || typeof document === "undefined") {
    return false;
  }
  try {
    const probe = document.createElement("canvas");
    probe.width = 4;
    probe.height = 4;
    return probe.getContext("2d") !== null;
  } catch {
    return false;
  }
}

class LevelBuilderContext implements LevelEnvironmentInstance {
  readonly levelId: LevelId;
  readonly scene: Scene;
  private readonly catalog: BarModelCatalog;

  private readonly materials: StandardMaterial[] = [];
  private readonly animatedMaterials = new Set<StandardMaterial>();
  private readonly textures: DynamicTexture[] = [];
  private readonly meshes: Mesh[] = [];
  private readonly staticBoxBuckets = new Map<StandardMaterial, Mesh[]>();
  private readonly nodes: TransformNode[] = [];
  private readonly propSlots: StaticPropSlot[] = [];
  private readonly updaters: ((animTime: number, dtSec: number) => void)[] = [];
  private signBackingMat: StandardMaterial | null = null;
  private disposed = false;

  constructor(levelId: LevelId, scene: Scene, catalog: BarModelCatalog) {
    this.levelId = levelId;
    this.scene = scene;
    this.catalog = catalog;
  }

  markAnimatedMaterial(mat: StandardMaterial): void {
    this.animatedMaterials.add(mat);
  }

  makeMat(name: string, hex: string, maxLights = 4): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = Color3.FromHexString(hex);
    mat.specularColor = new Color3(0.12, 0.12, 0.12);
    mat.emissiveColor = new Color3(0, 0, 0);
    mat.maxSimultaneousLights = maxLights;
    this.materials.push(mat);
    return mat;
  }

  makeEmissiveMat(name: string, hex: string, alpha = 1.0): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = new Color3(0, 0, 0);
    mat.specularColor = new Color3(0, 0, 0);
    mat.emissiveColor = Color3.FromHexString(hex);
    mat.disableLighting = true;
    mat.alpha = alpha;
    this.materials.push(mat);
    return mat;
  }

  trackMesh(mesh: Mesh): Mesh {
    this.meshes.push(mesh);
    return mesh;
  }

  addUpdater(fn: (animTime: number, dtSec: number) => void): void {
    this.updaters.push(fn);
  }

  addStaticBox(
    name: string,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    mat: StandardMaterial,
    rotX = 0,
    rotY = 0,
    rotZ = 0,
  ): Mesh {
    const mesh = CreateBox(name, { width, height, depth }, this.scene);
    mesh.position.set(x, y, z);
    if (rotX !== 0 || rotY !== 0 || rotZ !== 0) {
      mesh.rotation.set(rotX, rotY, rotZ);
    }
    mesh.material = mat;
    mesh.isPickable = false;
    let bucket = this.staticBoxBuckets.get(mat);
    if (!bucket) {
      bucket = [];
      this.staticBoxBuckets.set(mat, bucket);
    }
    bucket.push(mesh);
    return mesh;
  }

  addDynamicBox(
    name: string,
    width: number,
    height: number,
    depth: number,
    x: number,
    y: number,
    z: number,
    mat: StandardMaterial,
    parent?: TransformNode,
  ): Mesh {
    const mesh = CreateBox(name, { width, height, depth }, this.scene);
    if (parent) {
      mesh.parent = parent;
    }
    mesh.position.set(x, y, z);
    mesh.material = mat;
    mesh.isPickable = false;
    this.meshes.push(mesh);
    return mesh;
  }

  addStaticPropSlot(
    id: string,
    modelId: BarModelId,
    x: number,
    y: number,
    z: number,
    rotY: number,
    buildFallback: (parent: TransformNode) => void,
    freezeInstance = true,
  ): TransformNode {
    const root = new TransformNode(`prop-slot-${id}`, this.scene);
    root.position.set(x, y, z);
    root.rotation.y = rotY;
    this.nodes.push(root);

    let fallbackRoot: TransformNode | null = null;
    if (!this.catalog.isLoaded(modelId)) {
      fallbackRoot = new TransformNode(`prop-fallback-${id}`, this.scene);
      fallbackRoot.parent = root;
      this.nodes.push(fallbackRoot);
      buildFallback(fallbackRoot);
    }

    this.propSlots.push({
      id,
      modelId,
      root,
      fallbackRoot,
      freezeInstance,
      instance: null,
    });
    return root;
  }

  buildSignPanel(
    id: string,
    label: string,
    glowHex: string,
    accentHex: string,
    x: number,
    y: number,
    z: number,
    rotY: number,
    width: number,
    height: number,
    fallbackGlowMat: StandardMaterial,
    bgHex = "#120B0D",
    showTubes = true,
  ): void {
    const backingMat =
      this.signBackingMat ?? (this.signBackingMat = this.makeMat("env-sign-backing", "#151214", 2));
    this.addStaticBox(
      `${id}-frame`,
      width + 0.14,
      height + 0.14,
      0.08,
      x,
      y,
      z,
      backingMat,
      0,
      rotY,
      0,
    );

    const offsetX = Math.sin(rotY) * -0.05;
    const offsetZ = Math.cos(rotY) * -0.05;
    if (showTubes) {
      this.addStaticBox(
        `${id}-tube-top`,
        width,
        0.06,
        0.05,
        x + offsetX,
        y + height * 0.44,
        z + offsetZ,
        fallbackGlowMat,
        0,
        rotY,
        0,
      );
      this.addStaticBox(
        `${id}-tube-bot`,
        width,
        0.06,
        0.05,
        x + offsetX,
        y - height * 0.44,
        z + offsetZ,
        fallbackGlowMat,
        0,
        rotY,
        0,
      );
    }

    if (canCreateSignTexture(this.scene)) {
      const tex = new DynamicTexture(`${id}-tex`, { width: 512, height: 160 }, this.scene, false);
      const ctx = tex.getContext();
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, 512, 160);
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 8;
      ctx.strokeRect(10, 10, 492, 140);
      tex.drawText(
        label,
        null,
        106,
        "900 66px Impact, Arial Black, sans-serif",
        glowHex,
        null,
        true,
      );
      this.textures.push(tex);

      const signMat = new StandardMaterial(`${id}-face-mat`, this.scene);
      signMat.emissiveTexture = tex;
      signMat.diffuseColor = new Color3(0, 0, 0);
      signMat.specularColor = new Color3(0, 0, 0);
      signMat.disableLighting = true;
      this.materials.push(signMat);

      const plane = CreatePlane(
        `${id}-plane`,
        { width: width - 0.06, height: height - 0.14 },
        this.scene,
      );
      plane.position.set(x + offsetX * 1.15, y, z + offsetZ * 1.15);
      plane.rotation.y = rotY;
      plane.material = signMat;
      plane.isPickable = false;
      plane.freezeWorldMatrix();
      this.meshes.push(plane);
    }
  }

  finalizeStaticGeometry(): void {
    if (this.disposed) {
      return;
    }

    // Merge static architectural boxes grouped by shared StandardMaterial to collapse
    // ~220-300 static draw calls down to ~15-25 frozen static batches.
    for (const [mat, boxes] of this.staticBoxBuckets) {
      if (boxes.length === 0) {
        continue;
      }
      if (boxes.length === 1) {
        const single = boxes[0];
        if (single) {
          single.computeWorldMatrix(true);
          single.freezeWorldMatrix();
          this.meshes.push(single);
        }
        continue;
      }

      for (const box of boxes) {
        box.computeWorldMatrix(true);
      }
      const merged = Mesh.MergeMeshes(boxes, true, true, undefined, false, false);
      if (merged) {
        merged.name = `static-batch-${mat.name}`;
        merged.material = mat;
        merged.isPickable = false;
        merged.computeWorldMatrix(true);
        merged.freezeWorldMatrix();
        this.meshes.push(merged);
      } else {
        for (const box of boxes) {
          box.freezeWorldMatrix();
          this.meshes.push(box);
        }
      }
    }
    this.staticBoxBuckets.clear();

    // Freeze all immutable environment materials to eliminate per-frame uniform/shader checks
    for (const mat of this.materials) {
      if (!this.animatedMaterials.has(mat)) {
        mat.freeze();
      }
    }
  }

  upgradeCompiledModels(catalog: BarModelCatalog): void {
    if (this.disposed) {
      return;
    }
    for (const slot of this.propSlots) {
      if (slot.instance || !catalog.isLoaded(slot.modelId)) {
        continue;
      }
      const inst = catalog.instantiate(slot.modelId, {
        namePrefix: `static-${slot.id}`,
        maxSimultaneousLights: 4,
      });
      if (inst) {
        inst.root.parent = slot.root;
        if (slot.freezeInstance) {
          inst.freeze();
        }
        slot.instance = inst;
        if (slot.fallbackRoot) {
          const fallbackChildren = slot.fallbackRoot.getChildMeshes(false);
          for (const childMesh of fallbackChildren) {
            const idx = this.meshes.indexOf(childMesh as Mesh);
            if (idx >= 0) {
              this.meshes.splice(idx, 1);
            }
            childMesh.dispose(false, false);
          }
          const nodeIdx = this.nodes.indexOf(slot.fallbackRoot);
          if (nodeIdx >= 0) {
            this.nodes.splice(nodeIdx, 1);
          }
          slot.fallbackRoot.dispose(false, false);
          slot.fallbackRoot = null;
        }
      }
    }
  }

  update(animTime: number, dtSec: number): void {
    if (this.disposed) {
      return;
    }
    for (const fn of this.updaters) {
      fn(animTime, dtSec);
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.updaters.length = 0;

    for (const slot of this.propSlots) {
      if (slot.instance) {
        slot.instance.dispose();
        slot.instance = null;
      }
    }
    this.propSlots.length = 0;

    for (const [, boxes] of this.staticBoxBuckets) {
      for (const box of boxes) {
        box.dispose(false, false);
      }
    }
    this.staticBoxBuckets.clear();

    for (const mesh of this.meshes) {
      mesh.dispose(false, false);
    }
    this.meshes.length = 0;

    for (const node of this.nodes) {
      node.dispose(false, false);
    }
    this.nodes.length = 0;

    for (const tex of this.textures) {
      tex.dispose();
    }
    this.textures.length = 0;

    for (const mat of this.materials) {
      mat.dispose(false, false);
    }
    this.materials.length = 0;
  }
}

// ============================================================================
// LEVEL 1 — BIKER BAR (1:1 Parity with Original Roadhouse Architecture)
// ============================================================================

function buildBikerBarEnvironment(ctx: LevelBuilderContext): void {
  const { scene } = ctx;

  // Palette materials (strictly capped at maxSimultaneousLights <= 4; ceiling/roof <= 2)
  const concreteMat = ctx.makeMat("mat-concrete-floor", BAR_PALETTE.concreteFloor, 4);
  const concreteJointMat = ctx.makeMat("mat-concrete-joint", "#484C50", 2);
  const creamWallMat = ctx.makeMat("mat-upper-wall-cream", BAR_PALETTE.upperWallCream, 4);
  const wainscotMat = ctx.makeMat("mat-wainscot-olive", BAR_PALETTE.wainscotOlive, 4);
  const timberDarkMat = ctx.makeMat("mat-timber-dark", BAR_PALETTE.timberDark, 4);
  const timberTrussMat = ctx.makeMat("mat-timber-truss", BAR_PALETTE.timberDark, 2);
  const timberRailMat = ctx.makeMat("mat-timber-rail", BAR_PALETTE.timberRail, 4);
  const oakTableMat = ctx.makeMat("mat-oak-table", "#6D4527", 4);
  const mahoganyBarMat = ctx.makeMat("mat-mahogany-bar", "#4D2918", 4);
  const barTopMat = ctx.makeMat("mat-bar-top", "#2C180E", 4);
  const brassMat = ctx.makeMat("mat-brass", "#D6A744", 4);
  const roofDeckMat = ctx.makeMat("mat-roof-deck", BAR_PALETTE.roofDeck, 2);
  const steelGussetMat = ctx.makeMat("mat-steel-gusset", BAR_PALETTE.steelGusset, 2);
  const billiardHousingMat = ctx.makeMat("mat-billiard-housing", "#165C2E", 3);
  const poolFeltMat = ctx.makeMat("mat-pool-felt", BAR_PALETTE.poolFeltEmerald, 4);
  const kitchenWallMat = ctx.makeMat("mat-kitchen-wall", "#7C8185", 4);
  const kitchenFloorMat = ctx.makeMat("mat-kitchen-floor", "#474B4F", 4);
  const steelMat = ctx.makeMat("mat-stainless-steel", "#B2B8BE", 4);
  const steelBeamMat = ctx.makeMat("mat-steel-ibeam", "#8C939A", 2);
  const couchTealMat = ctx.makeMat("mat-couch-teal", BAR_PALETTE.kitchenCouchTeal, 4);
  const darkMetalMat = ctx.makeMat("mat-dark-metal", "#202226", 3);

  // Unlit emissive fixture materials (zero light-slot cost!)
  const whiteLampMat = ctx.makeEmissiveMat("mat-lamp-white", "#FFF8E6");
  const amberLanternMat = ctx.makeEmissiveMat("mat-lamp-amber", BAR_PALETTE.barLanternAmber);
  const greenShadeGlowMat = ctx.makeEmissiveMat("mat-lamp-green", BAR_PALETTE.billiardShadeGreen);
  const cyanStageGlowMat = ctx.makeEmissiveMat("mat-lamp-cyan", BAR_PALETTE.stageSpotCyan);
  const cyanConeMat = ctx.makeEmissiveMat("mat-stage-cone", BAR_PALETTE.stageSpotCyan, 0.13);
  const neonRedMat = ctx.makeEmissiveMat("mat-neon-red", "#FF2424");
  const neonAmberMat = ctx.makeEmissiveMat("mat-neon-amber", "#FFA828");

  // ---- 1. Main Hall Floor ----
  const mainW = BAR_MAIN_MAX_X - BAR_MAIN_MIN_X;
  const mainD = BAR_MAIN_MAX_Z - BAR_MAIN_MIN_Z;
  ctx.addStaticBox("main-floor", mainW + 0.4, 0.14, mainD + 0.4, 0, -0.07, 0, concreteMat);

  for (let gx = -9; gx <= 9; gx += 3) {
    ctx.addStaticBox(
      `floor-seam-x-${String(gx)}`,
      0.04,
      0.002,
      mainD,
      gx,
      0.001,
      0,
      concreteJointMat,
    );
  }
  for (let gz = -6; gz <= 6; gz += 3) {
    ctx.addStaticBox(
      `floor-seam-z-${String(gz)}`,
      mainW,
      0.002,
      0.04,
      0,
      0.001,
      gz,
      concreteJointMat,
    );
  }

  // ---- 2. Main Hall Perimeter Walls (Olive Wainscoting + Rail + Cream Upper) ----
  const buildLayeredWall = (
    prefix: string,
    w: number,
    d: number,
    x: number,
    z: number,
    minY = 0,
    maxY = BAR_MAIN_CEILING_Y + 0.2,
  ): void => {
    if (minY < 1.35) {
      const baseH = 0.14;
      ctx.addStaticBox(`${prefix}-base`, w, baseH, d, x, baseH * 0.5, z, timberDarkMat);
      const wainH = 1.35 - baseH;
      ctx.addStaticBox(`${prefix}-wain`, w, wainH, d, x, baseH + wainH * 0.5, z, wainscotMat);
      ctx.addStaticBox(`${prefix}-rail`, w + 0.04, 0.09, d + 0.04, x, 1.39, z, timberRailMat);
    }
    const upperStart = Math.max(minY, 1.43);
    const upperH = maxY - upperStart;
    if (upperH > 0.05) {
      ctx.addStaticBox(
        `${prefix}-upper`,
        w,
        upperH,
        d,
        x,
        upperStart + upperH * 0.5,
        z,
        creamWallMat,
      );
    }
  };

  buildLayeredWall("wall-south", mainW + 0.8, 0.4, 0, BAR_MAIN_MIN_Z - 0.2);
  buildLayeredWall("wall-west", 0.4, mainD + 0.8, BAR_MAIN_MIN_X - 0.2, 0);
  buildLayeredWall("wall-east", 0.4, mainD + 0.8, BAR_MAIN_MAX_X + 0.2, 0);

  const northSegW = BAR_MAIN_MAX_X - BAR_BACKROOM_DOOR_HALF_WIDTH;
  buildLayeredWall(
    "wall-north-west",
    northSegW + 0.4,
    0.34,
    -BAR_BACKROOM_DOOR_HALF_WIDTH - northSegW * 0.5 - 0.2,
    BAR_MAIN_MAX_Z + 0.17,
  );
  buildLayeredWall(
    "wall-north-east",
    northSegW + 0.4,
    0.34,
    BAR_BACKROOM_DOOR_HALF_WIDTH + northSegW * 0.5 + 0.2,
    BAR_MAIN_MAX_Z + 0.17,
  );
  buildLayeredWall(
    "wall-north-lintel",
    BAR_BACKROOM_DOOR_HALF_WIDTH * 2 + 0.1,
    0.34,
    0,
    BAR_MAIN_MAX_Z + 0.17,
    BAR_BACKROOM_DOOR_HEIGHT,
    BAR_MAIN_CEILING_Y + 0.2,
  );

  for (const gz of [BAR_MAIN_MIN_Z - 0.15, BAR_MAIN_MAX_Z + 0.2]) {
    ctx.addStaticBox(`gable-lower-${String(gz)}`, mainW, 0.8, 0.24, 0, 6.9, gz, roofDeckMat);
    ctx.addStaticBox(
      `gable-upper-${String(gz)}`,
      mainW * 0.56,
      0.75,
      0.24,
      0,
      7.55,
      gz,
      roofDeckMat,
    );
  }

  // South Entrance Double Doors + Glowing EXIT Sign
  ctx.addStaticBox(
    "south-door-frame",
    2.9,
    2.55,
    0.16,
    0,
    1.275,
    BAR_MAIN_MIN_Z + 0.08,
    timberDarkMat,
  );
  ctx.addStaticBox(
    "south-door-l",
    1.25,
    2.38,
    0.1,
    -0.66,
    1.2,
    BAR_MAIN_MIN_Z + 0.13,
    timberRailMat,
  );
  ctx.addStaticBox(
    "south-door-r",
    1.25,
    2.38,
    0.1,
    0.66,
    1.2,
    BAR_MAIN_MIN_Z + 0.13,
    timberRailMat,
  );
  ctx.addStaticBox("south-exit-glow", 0.75, 0.24, 0.08, 0, 2.82, BAR_MAIN_MIN_Z + 0.1, neonRedMat);

  // ---- 3. Exposed Dark-Timber Ceiling Trusses & Steel Gusset Plates ----
  const gussetPositions: { readonly x: number; readonly y: number; readonly z: number }[] = [];
  const halfSpan = BAR_MAIN_MAX_X;
  const rise = BAR_MAIN_RIDGE_Y - BAR_MAIN_CEILING_Y;
  const rafterLen = Math.hypot(halfSpan, rise);
  const rafterAngle = Math.atan2(rise, halfSpan);

  for (let ti = 0; ti < BAR_TRUSS_Z_POSITIONS.length; ti += 1) {
    const tz = BAR_TRUSS_Z_POSITIONS[ti];
    if (tz === undefined) continue;

    ctx.addStaticBox(
      `truss-tie-${String(ti)}`,
      mainW,
      0.24,
      0.22,
      0,
      BAR_MAIN_CEILING_Y - 0.1,
      tz,
      timberTrussMat,
    );
    ctx.addStaticBox(
      `truss-rafter-l-${String(ti)}`,
      rafterLen,
      0.24,
      0.22,
      -halfSpan * 0.5,
      BAR_MAIN_CEILING_Y + rise * 0.5,
      tz,
      timberTrussMat,
      0,
      0,
      rafterAngle,
    );
    ctx.addStaticBox(
      `truss-rafter-r-${String(ti)}`,
      rafterLen,
      0.24,
      0.22,
      halfSpan * 0.5,
      BAR_MAIN_CEILING_Y + rise * 0.5,
      tz,
      timberTrussMat,
      0,
      0,
      -rafterAngle,
    );
    ctx.addStaticBox(
      `truss-king-${String(ti)}`,
      0.18,
      rise,
      0.18,
      0,
      BAR_MAIN_CEILING_Y + rise * 0.5,
      tz,
      timberTrussMat,
    );
    for (const sx of [-1, 1]) {
      for (const frac of [0.25, 0.5, 0.75]) {
        const bx = sx * halfSpan * frac;
        const topY = BAR_MAIN_CEILING_Y + rise * (1 - frac);
        const strutH = Math.max(0.25, topY - BAR_MAIN_CEILING_Y);
        ctx.addStaticBox(
          `truss-web-${String(ti)}-${String(sx)}-${String(frac)}`,
          0.14,
          strutH,
          0.16,
          bx,
          BAR_MAIN_CEILING_Y + strutH * 0.5,
          tz,
          timberTrussMat,
          0,
          0,
          sx * 0.36,
        );
        gussetPositions.push({ x: bx, y: BAR_MAIN_CEILING_Y - 0.1, z: tz });
        gussetPositions.push({ x: bx, y: topY - 0.04, z: tz });
      }
    }
    gussetPositions.push({ x: 0, y: BAR_MAIN_CEILING_Y - 0.1, z: tz });
    gussetPositions.push({ x: 0, y: BAR_MAIN_RIDGE_Y - 0.12, z: tz });
  }

  const gussetProto = CreateBox(
    "truss-gusset-proto",
    { width: 0.38, height: 0.38, depth: 0.27 },
    scene,
  );
  gussetProto.material = steelGussetMat;
  gussetProto.isPickable = false;
  const gussetBuf = new Float32Array(gussetPositions.length * 16);
  for (let i = 0; i < gussetPositions.length; i += 1) {
    const gp = gussetPositions[i];
    if (!gp) continue;
    Matrix.TranslationToRef(gp.x, gp.y, gp.z, SCRATCH_MATRIX);
    SCRATCH_MATRIX.copyToArray(gussetBuf, i * 16);
  }
  gussetProto.thinInstanceSetBuffer("matrix", gussetBuf, 16, true);
  gussetProto.freezeWorldMatrix();
  ctx.trackMesh(gussetProto);

  ctx.addStaticBox(
    "roof-deck-l",
    rafterLen + 0.5,
    0.16,
    mainD + 0.6,
    -halfSpan * 0.5,
    BAR_MAIN_CEILING_Y + rise * 0.5 + 0.22,
    0,
    roofDeckMat,
    0,
    0,
    rafterAngle,
  );
  ctx.addStaticBox(
    "roof-deck-r",
    rafterLen + 0.5,
    0.16,
    mainD + 0.6,
    halfSpan * 0.5,
    BAR_MAIN_CEILING_Y + rise * 0.5 + 0.22,
    0,
    roofDeckMat,
    0,
    0,
    -rafterAngle,
  );
  ctx.addStaticBox("roof-ridge-beam", 0.3, 0.32, mainD, 0, BAR_MAIN_RIDGE_Y, 0, timberTrussMat);

  const ceilingLamps: readonly (readonly [number, number])[] = [
    [-6.5, -5.0],
    [0.5, -5.0],
    [-6.5, 2.2],
    [2.2, 2.2],
    [0.0, 7.0],
    [-10.4, -1.0],
  ];
  for (let i = 0; i < ceilingLamps.length; i += 1) {
    const pos = ceilingLamps[i];
    if (!pos) continue;
    ctx.addStaticBox(
      `ceil-lamp-body-${String(i)}`,
      1.0,
      0.1,
      0.45,
      pos[0],
      6.08,
      pos[1],
      darkMetalMat,
    );
    ctx.addStaticBox(
      `ceil-lamp-glow-${String(i)}`,
      0.9,
      0.05,
      0.38,
      pos[0],
      6.01,
      pos[1],
      whiteLampMat,
    );
  }

  // ---- 4. Island Bar Counter (West) + Hanging Canopy + Warm Lanterns ----
  const buildBarSegment = (
    name: string,
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
  ): void => {
    const w = maxX - minX;
    const d = maxZ - minZ;
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    ctx.addStaticBox(
      `${name}-body`,
      w - 0.06,
      BAR_COUNTER_HEIGHT - 0.1,
      d - 0.06,
      cx,
      (BAR_COUNTER_HEIGHT - 0.1) * 0.5,
      cz,
      mahoganyBarMat,
    );
    ctx.addStaticBox(
      `${name}-top`,
      w + 0.06,
      0.1,
      d + 0.06,
      cx,
      BAR_COUNTER_HEIGHT - 0.05,
      cz,
      barTopMat,
    );
  };
  buildBarSegment("bar-east", -4.0, -3.2, -3.2, 2.2);
  buildBarSegment("bar-west", -8.0, -7.2, -3.2, 2.2);
  buildBarSegment("bar-south", -7.2, -4.0, -3.2, -2.4);
  buildBarSegment("bar-north", -6.0, -4.0, 1.4, 2.2);

  ctx.addStaticBox("bar-footrail-east", 0.06, 0.06, 5.5, -3.08, 0.2, -0.5, brassMat);
  ctx.addStaticBox("bar-footrail-south", 5.0, 0.06, 0.06, -5.6, 0.2, -3.32, brassMat);

  ctx.addStaticBox("bar-canopy-frame", 5.4, 0.52, 6.0, -5.6, 3.36, -0.5, timberDarkMat);
  ctx.addStaticBox("bar-canopy-trim", 5.56, 0.1, 6.16, -5.6, 3.12, -0.5, timberRailMat);
  for (const [rx, rz] of [
    [-8.0, -3.2],
    [-3.2, -3.2],
    [-8.0, 2.2],
    [-3.2, 2.2],
  ] as const) {
    ctx.addStaticBox(
      `bar-canopy-rod-${String(rx)}-${String(rz)}`,
      0.06,
      2.75,
      0.06,
      rx,
      4.95,
      rz,
      darkMetalMat,
    );
  }
  for (const [lx, lz] of [
    [-6.8, -1.8],
    [-4.4, -1.8],
    [-6.8, 0.8],
    [-4.4, 0.8],
  ] as const) {
    ctx.addStaticBox(
      `bar-lantern-${String(lx)}-${String(lz)}`,
      0.28,
      0.28,
      0.28,
      lx,
      2.94,
      lz,
      amberLanternMat,
    );
  }

  ctx.addStaticBox("bar-island-rack", 0.7, 0.72, 2.6, -5.6, 0.36, -0.5, mahoganyBarMat);
  ctx.addStaticBox(
    "bar-tap-tower",
    0.18,
    0.42,
    0.55,
    -3.65,
    BAR_COUNTER_HEIGHT + 0.21,
    -0.5,
    brassMat,
  );

  const stoolRedFallbackMat = ctx.makeMat("st-red-fallback", "#B81D24", 3);
  const staticStools: readonly (readonly [number, number])[] = [
    [-4.4, -3.8],
    [-6.6, -3.8],
    [-8.5, -1.8],
    [-8.5, 0.6],
  ];
  for (let i = 0; i < staticStools.length; i += 1) {
    const st = staticStools[i];
    if (!st) continue;
    ctx.addStaticPropSlot(
      `bar-stool-dec-${String(i)}`,
      "bar-stool",
      st[0],
      0,
      st[1],
      i * 0.7,
      (p) => {
        const seat = CreateCylinder(
          `st-seat-${String(i)}`,
          { diameter: 0.4, height: 0.12, tessellation: 8 },
          scene,
        );
        seat.parent = p;
        seat.position.y = 0.72;
        seat.material = stoolRedFallbackMat;
        seat.isPickable = false;
        ctx.trackMesh(seat);
        const leg = CreateBox(
          `st-leg-${String(i)}`,
          { width: 0.28, height: 0.66, depth: 0.28 },
          scene,
        );
        leg.parent = p;
        leg.position.y = 0.33;
        leg.material = timberRailMat;
        leg.isPickable = false;
        ctx.trackMesh(leg);
      },
    );
  }

  // ---- 5. Pool Tables A & B + 3 Glowing Green Billiard Lamps ----
  for (const [idx, px] of [
    [0, -1.6],
    [1, 2.2],
  ] as const) {
    ctx.addStaticPropSlot(`pool-table-${String(idx)}`, "pool-table", px, 0, 2.6, 0, (p) => {
      const frame = CreateBox(
        `pt-frame-${String(idx)}`,
        { width: 2.6, height: 0.26, depth: 1.45 },
        scene,
      );
      frame.parent = p;
      frame.position.y = BAR_POOL_TABLE_HEIGHT - 0.13;
      frame.material = mahoganyBarMat;
      frame.isPickable = false;
      ctx.trackMesh(frame);
      const felt = CreateBox(
        `pt-felt-${String(idx)}`,
        { width: 2.38, height: 0.04, depth: 1.24 },
        scene,
      );
      felt.parent = p;
      felt.position.y = BAR_POOL_TABLE_HEIGHT + 0.01;
      felt.material = poolFeltMat;
      felt.isPickable = false;
      ctx.trackMesh(felt);
      for (const lx of [-1.05, 1.05]) {
        for (const lz of [-0.52, 0.52]) {
          const leg = CreateBox(
            `pt-leg-${String(idx)}-${String(lx)}-${String(lz)}`,
            { width: 0.16, height: 0.66, depth: 0.16 },
            scene,
          );
          leg.parent = p;
          leg.position.set(lx, 0.33, lz);
          leg.material = timberDarkMat;
          leg.isPickable = false;
          ctx.trackMesh(leg);
        }
      }
    });
  }

  for (const [idx, lx] of [
    [0, -2.1],
    [1, 0.3],
    [2, 2.7],
  ] as const) {
    ctx.addStaticBox(`billiard-rod-${String(idx)}`, 0.04, 3.6, 0.04, lx, 4.45, 2.6, darkMetalMat);
    ctx.addStaticBox(
      `billiard-cap-${String(idx)}`,
      1.45,
      0.18,
      0.62,
      lx,
      2.62,
      2.6,
      billiardHousingMat,
    );
    ctx.addStaticBox(
      `billiard-shade-${String(idx)}`,
      1.65,
      0.14,
      0.76,
      lx,
      2.48,
      2.6,
      greenShadeGlowMat,
    );
  }

  // ---- 6. Long Wooden Tavern Tables ----
  const buildWoodenTable = (
    id: string,
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    baseY: number,
  ): void => {
    const w = maxX - minX;
    const d = maxZ - minZ;
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    ctx.addStaticBox(
      `${id}-top`,
      w,
      0.09,
      d,
      cx,
      baseY + BAR_TABLE_HEIGHT - 0.045,
      cz,
      oakTableMat,
    );
    ctx.addStaticBox(
      `${id}-apron`,
      w - 0.18,
      0.09,
      d - 0.18,
      cx,
      baseY + BAR_TABLE_HEIGHT - 0.13,
      cz,
      timberRailMat,
    );
    const legOffX = w * 0.5 - 0.16;
    const legOffZ = d * 0.5 - 0.14;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        ctx.addStaticBox(
          `${id}-leg-${String(sx)}-${String(sz)}`,
          0.1,
          BAR_TABLE_HEIGHT - 0.09,
          0.1,
          cx + sx * legOffX,
          baseY + (BAR_TABLE_HEIGHT - 0.09) * 0.5,
          cz + sz * legOffZ,
          timberDarkMat,
        );
      }
    }
  };

  buildWoodenTable("table-main-1", -5.1, -2.1, -5.525, -4.475, 0);
  buildWoodenTable("table-main-2", 0.1, 3.1, -4.925, -3.875, 0);
  buildWoodenTable("table-main-3", 4.3, 6.9, -1.125, -0.075, 0);
  buildWoodenTable("table-mezz-north", -2.0, 1.0, 6.7, 7.75, BAR_MEZZANINE_Y);
  buildWoodenTable("table-mezz-west", -11.2, -10.15, -4.2, -1.6, BAR_MEZZANINE_Y);

  const staticChairs: readonly {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly rotY: number;
  }[] = [
    { x: -2.8, y: 0, z: -6.05, rotY: 0 },
    { x: 0.7, y: 0, z: -3.35, rotY: Math.PI },
    { x: 4.8, y: 0, z: 0.45, rotY: Math.PI },
    { x: -1.1, y: BAR_MEZZANINE_Y, z: 6.15, rotY: 0 },
    { x: 0.4, y: BAR_MEZZANINE_Y, z: 8.2, rotY: Math.PI },
  ];
  for (let i = 0; i < staticChairs.length; i += 1) {
    const ch = staticChairs[i];
    if (!ch) continue;
    ctx.addStaticPropSlot(
      `chair-dec-${String(i)}`,
      "wooden-chair",
      ch.x,
      ch.y,
      ch.z,
      ch.rotY,
      (p) => {
        const seat = CreateBox(
          `ch-seat-${String(i)}`,
          { width: 0.44, height: 0.06, depth: 0.42 },
          scene,
        );
        seat.parent = p;
        seat.position.y = 0.46;
        seat.material = timberRailMat;
        seat.isPickable = false;
        ctx.trackMesh(seat);
        const back = CreateBox(
          `ch-back-${String(i)}`,
          { width: 0.44, height: 0.48, depth: 0.06 },
          scene,
        );
        back.parent = p;
        back.position.set(0, 0.7, -0.18);
        back.material = timberDarkMat;
        back.isPickable = false;
        ctx.trackMesh(back);
      },
    );
  }

  // ---- 7. Band Stage (Front-East) + Stage Amp + Mic Stand + Cyan Spotlight ----
  const stageW = BAR_STAGE_MAX_X - BAR_STAGE_MIN_X;
  const stageD = BAR_STAGE_MAX_Z - BAR_STAGE_MIN_Z;
  const stageCx = (BAR_STAGE_MIN_X + BAR_STAGE_MAX_X) * 0.5;
  const stageCz = (BAR_STAGE_MIN_Z + BAR_STAGE_MAX_Z) * 0.5;
  ctx.addStaticBox(
    "band-stage-deck",
    stageW,
    BAR_STAGE_HEIGHT,
    stageD,
    stageCx,
    BAR_STAGE_HEIGHT * 0.5,
    stageCz,
    timberDarkMat,
  );
  ctx.addStaticBox(
    "band-stage-trim",
    stageW + 0.08,
    0.08,
    stageD + 0.08,
    stageCx,
    BAR_STAGE_HEIGHT - 0.04,
    stageCz,
    timberRailMat,
  );
  ctx.addStaticBox(
    "band-stage-step",
    0.38,
    BAR_STAGE_HEIGHT * 0.5,
    1.8,
    BAR_STAGE_MIN_X - 0.19,
    BAR_STAGE_HEIGHT * 0.25,
    stageCz,
    timberRailMat,
  );

  ctx.addStaticPropSlot(
    "stage-amp-main",
    "stage-amp",
    10.95,
    BAR_STAGE_HEIGHT,
    -6.95,
    -Math.PI * 0.35,
    (p) => {
      const cab = CreateBox("amp-fallback-cab", { width: 0.9, height: 1.2, depth: 0.5 }, scene);
      cab.parent = p;
      cab.position.y = 0.6;
      cab.material = darkMetalMat;
      cab.isPickable = false;
      ctx.trackMesh(cab);
    },
  );

  ctx.addStaticBox(
    "stage-mic-base",
    0.32,
    0.04,
    0.32,
    8.15,
    BAR_STAGE_HEIGHT + 0.02,
    -5.2,
    darkMetalMat,
  );
  ctx.addStaticBox(
    "stage-mic-pole",
    0.035,
    1.48,
    0.035,
    8.15,
    BAR_STAGE_HEIGHT + 0.76,
    -5.2,
    steelMat,
  );
  ctx.addStaticBox(
    "stage-mic-head",
    0.07,
    0.09,
    0.14,
    8.2,
    BAR_STAGE_HEIGHT + 1.5,
    -5.2,
    darkMetalMat,
  );
  ctx.addStaticBox(
    "stage-monitor-1",
    0.45,
    0.28,
    0.55,
    7.85,
    BAR_STAGE_HEIGHT + 0.14,
    -3.7,
    darkMetalMat,
    0,
    0,
    -0.32,
  );
  ctx.addStaticBox(
    "stage-monitor-2",
    0.45,
    0.28,
    0.55,
    7.85,
    BAR_STAGE_HEIGHT + 0.14,
    -6.5,
    darkMetalMat,
    0,
    0,
    -0.32,
  );

  ctx.addStaticBox("stage-spot-housing", 0.44, 0.3, 0.44, 9.4, 5.95, -5.2, darkMetalMat);
  ctx.addStaticBox("stage-spot-bulb", 0.36, 0.22, 0.36, 9.4, 5.78, -5.2, cyanStageGlowMat);
  const cone = CreateCylinder(
    "stage-spot-cone",
    { diameterTop: 0.42, diameterBottom: 3.6, height: 5.1, tessellation: 12 },
    scene,
  );
  cone.position.set(9.4, 3.22, -5.2);
  cone.material = cyanConeMat;
  cone.isPickable = false;
  cone.freezeWorldMatrix();
  ctx.trackMesh(cone);

  // ---- 8. East Wall Moose Head Landmark ----
  ctx.addStaticPropSlot(
    "moose-head-wall",
    "moose-head",
    MOOSE_HEAD_POS.x,
    MOOSE_HEAD_POS.y,
    MOOSE_HEAD_POS.z,
    -Math.PI * 0.5,
    (p) => {
      const plaque = CreateBox("moose-fb-plaque", { width: 0.7, height: 0.78, depth: 0.08 }, scene);
      plaque.parent = p;
      plaque.position.set(0, 0, -0.2);
      plaque.material = timberDarkMat;
      plaque.isPickable = false;
      ctx.trackMesh(plaque);
      const head = CreateBox("moose-fb-head", { width: 0.34, height: 0.36, depth: 0.55 }, scene);
      head.parent = p;
      head.position.set(0, 0.04, 0.12);
      head.material = oakTableMat;
      head.isPickable = false;
      ctx.trackMesh(head);
    },
  );

  // ---- 9. Glowing Neon Roadhouse Wall Signs ----
  ctx.buildSignPanel(
    "neon-stage",
    "RED DEVIL",
    "#FF2424",
    "#1CA8FF",
    11.86,
    3.65,
    -5.2,
    Math.PI * 0.5,
    3.4,
    1.05,
    neonRedMat,
  );
  ctx.buildSignPanel(
    "neon-bar",
    "COLD BEER",
    "#FFA828",
    "#FF2424",
    -11.86,
    2.35,
    -0.5,
    -Math.PI * 0.5,
    2.8,
    0.88,
    neonAmberMat,
  );
  ctx.buildSignPanel(
    "neon-backroom",
    "BIKER BAR",
    "#FF2424",
    "#FFE066",
    0,
    3.42,
    BAR_MAIN_MAX_Z - 0.06,
    0,
    2.7,
    0.76,
    neonRedMat,
  );

  // ---- 10. Wooden Staircase & L-Shaped Mezzanine Balcony ----
  const stepCount = 14;
  const stairRun = BAR_STAIRS_START_X - BAR_STAIRS_END_X;
  const stairWidth = BAR_STAIRS_MAX_Z - BAR_STAIRS_MIN_Z;
  const stairMidZ = (BAR_STAIRS_MIN_Z + BAR_STAIRS_MAX_Z) * 0.5;
  const stepDepthX = stairRun / stepCount;
  const stepRiseY = BAR_MEZZANINE_Y / stepCount;

  for (let s = 0; s < stepCount; s += 1) {
    const sx = BAR_STAIRS_START_X - (s + 0.5) * stepDepthX;
    const sy = (s + 1) * stepRiseY;
    ctx.addStaticBox(
      `stair-tread-${String(s)}`,
      stepDepthX + 0.05,
      0.09,
      stairWidth,
      sx,
      sy - 0.045,
      stairMidZ,
      oakTableMat,
    );
    ctx.addStaticBox(
      `stair-riser-${String(s)}`,
      0.06,
      stepRiseY,
      stairWidth - 0.08,
      sx + stepDepthX * 0.45,
      sy - stepRiseY * 0.5,
      stairMidZ,
      timberDarkMat,
    );
  }

  const stringerLen = Math.hypot(stairRun, BAR_MEZZANINE_Y);
  const stringerPitch = Math.atan2(BAR_MEZZANINE_Y, stairRun);
  const stairMidX = (BAR_STAIRS_START_X + BAR_STAIRS_END_X) * 0.5;
  for (const sz of [BAR_STAIRS_MIN_Z + 0.05, BAR_STAIRS_MAX_Z - 0.05]) {
    ctx.addStaticBox(
      `stair-stringer-${String(sz)}`,
      stringerLen,
      0.24,
      0.1,
      stairMidX,
      BAR_MEZZANINE_Y * 0.5 - 0.08,
      sz,
      timberDarkMat,
      0,
      0,
      -stringerPitch,
    );
  }
  ctx.addStaticBox(
    "stair-handrail",
    stringerLen + 0.2,
    0.09,
    0.09,
    stairMidX,
    BAR_MEZZANINE_Y * 0.5 + 0.92,
    BAR_STAIRS_MIN_Z + 0.05,
    timberRailMat,
    0,
    0,
    -stringerPitch,
  );
  for (const frac of [0.05, 0.35, 0.65, 0.95]) {
    const px = BAR_STAIRS_START_X - stairRun * frac;
    const py = BAR_MEZZANINE_Y * frac;
    ctx.addStaticBox(
      `stair-post-${String(frac)}`,
      0.09,
      0.96,
      0.09,
      px,
      py + 0.48,
      BAR_STAIRS_MIN_Z + 0.05,
      timberDarkMat,
    );
  }
  ctx.addStaticBox(
    "stairs-under-enclosure",
    7.7 - BAR_STAIRS_LANDING_MIN_X,
    1.25,
    stairWidth,
    (BAR_STAIRS_LANDING_MIN_X + 7.7) * 0.5,
    0.625,
    stairMidZ,
    timberDarkMat,
  );

  const deckThick = 0.24;
  const deckY = BAR_MEZZANINE_Y - deckThick * 0.5;
  ctx.addStaticBox(
    "mezz-deck-north",
    mainW,
    deckThick,
    BAR_MAIN_MAX_Z - BAR_MEZZANINE_NORTH_MIN_Z,
    0,
    deckY,
    (BAR_MEZZANINE_NORTH_MIN_Z + BAR_MAIN_MAX_Z) * 0.5,
    timberDarkMat,
  );
  ctx.addStaticBox(
    "mezz-floor-north",
    mainW - 0.08,
    0.03,
    BAR_MAIN_MAX_Z - BAR_MEZZANINE_NORTH_MIN_Z - 0.06,
    0,
    BAR_MEZZANINE_Y - 0.015,
    (BAR_MEZZANINE_NORTH_MIN_Z + BAR_MAIN_MAX_Z) * 0.5,
    oakTableMat,
  );

  const westDeckW = BAR_MEZZANINE_WEST_MAX_X - BAR_MAIN_MIN_X;
  const westDeckD = BAR_MEZZANINE_NORTH_MIN_Z - BAR_MEZZANINE_WEST_MIN_Z;
  ctx.addStaticBox(
    "mezz-deck-west",
    westDeckW,
    deckThick,
    westDeckD,
    (BAR_MAIN_MIN_X + BAR_MEZZANINE_WEST_MAX_X) * 0.5,
    deckY,
    (BAR_MEZZANINE_WEST_MIN_Z + BAR_MEZZANINE_NORTH_MIN_Z) * 0.5,
    timberDarkMat,
  );
  ctx.addStaticBox(
    "mezz-floor-west",
    westDeckW - 0.06,
    0.03,
    westDeckD - 0.06,
    (BAR_MAIN_MIN_X + BAR_MEZZANINE_WEST_MAX_X) * 0.5,
    BAR_MEZZANINE_Y - 0.015,
    (BAR_MEZZANINE_WEST_MIN_Z + BAR_MEZZANINE_NORTH_MIN_Z) * 0.5,
    oakTableMat,
  );
  ctx.addStaticBox(
    "mezz-stair-landing",
    BAR_STAIRS_END_X - BAR_STAIRS_LANDING_MIN_X,
    deckThick,
    stairWidth,
    (BAR_STAIRS_LANDING_MIN_X + BAR_STAIRS_END_X) * 0.5,
    deckY,
    stairMidZ,
    timberDarkMat,
  );

  for (let i = 0; i < BIKER_MEZZANINE_PILLARS.length; i += 1) {
    const p = BIKER_MEZZANINE_PILLARS[i];
    if (!p) continue;
    ctx.addStaticBox(
      `mezz-pillar-${String(i)}`,
      0.28,
      BAR_MEZZANINE_Y,
      0.28,
      p.x,
      BAR_MEZZANINE_Y * 0.5,
      p.z,
      timberDarkMat,
    );
  }

  const spindlePositions: { readonly x: number; readonly z: number }[] = [];
  const railTopY = BAR_MEZZANINE_Y + BAR_MEZZANINE_RAILING_H - 0.04;
  const railBotY = BAR_MEZZANINE_Y + 0.08;
  const addRailingRun = (id: string, x0: number, z0: number, x1: number, z1: number): void => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const alongX = Math.abs(dx) >= Math.abs(dz);
    const w = alongX ? len : 0.1;
    const d = alongX ? 0.1 : len;
    ctx.addStaticBox(`${id}-top`, w, 0.09, d, cx, railTopY, cz, timberRailMat);
    ctx.addStaticBox(`${id}-bot`, w, 0.08, d, cx, railBotY, cz, timberDarkMat);
    ctx.addStaticBox(
      `${id}-post-a`,
      0.14,
      BAR_MEZZANINE_RAILING_H + 0.06,
      0.14,
      x0,
      BAR_MEZZANINE_Y + BAR_MEZZANINE_RAILING_H * 0.5,
      z0,
      timberDarkMat,
    );
    ctx.addStaticBox(
      `${id}-post-b`,
      0.14,
      BAR_MEZZANINE_RAILING_H + 0.06,
      0.14,
      x1,
      BAR_MEZZANINE_Y + BAR_MEZZANINE_RAILING_H * 0.5,
      z1,
      timberDarkMat,
    );

    const count = Math.max(2, Math.floor(len / 0.26));
    for (let i = 1; i < count; i += 1) {
      const t = i / count;
      spindlePositions.push({ x: x0 + dx * t, z: z0 + dz * t });
    }
  };

  addRailingRun(
    "rail-nw",
    BAR_MEZZANINE_WEST_MAX_X,
    BAR_MEZZANINE_NORTH_MIN_Z,
    BAR_STAIRS_LANDING_MIN_X,
    BAR_MEZZANINE_NORTH_MIN_Z,
  );
  addRailingRun(
    "rail-ne",
    6.2,
    BAR_MEZZANINE_NORTH_MIN_Z,
    BAR_MAIN_MAX_X - 0.15,
    BAR_MEZZANINE_NORTH_MIN_Z,
  );
  addRailingRun(
    "rail-land-w",
    BAR_STAIRS_LANDING_MIN_X,
    BAR_STAIRS_MIN_Z,
    BAR_STAIRS_LANDING_MIN_X,
    BAR_MEZZANINE_NORTH_MIN_Z,
  );
  addRailingRun(
    "rail-west",
    BAR_MEZZANINE_WEST_MAX_X,
    BAR_MEZZANINE_WEST_MIN_Z,
    BAR_MEZZANINE_WEST_MAX_X,
    BAR_MEZZANINE_NORTH_MIN_Z,
  );
  addRailingRun(
    "rail-ws",
    BAR_MAIN_MIN_X + 0.15,
    BAR_MEZZANINE_WEST_MIN_Z,
    BAR_MEZZANINE_WEST_MAX_X,
    BAR_MEZZANINE_WEST_MIN_Z,
  );

  const spindleProto = CreateBox(
    "mezz-spindle-proto",
    { width: 0.055, height: BAR_MEZZANINE_RAILING_H - 0.14, depth: 0.055 },
    scene,
  );
  spindleProto.material = timberRailMat;
  spindleProto.isPickable = false;
  const spindleBuf = new Float32Array(spindlePositions.length * 16);
  const spindleY = BAR_MEZZANINE_Y + BAR_MEZZANINE_RAILING_H * 0.5;
  for (let i = 0; i < spindlePositions.length; i += 1) {
    const sp = spindlePositions[i];
    if (!sp) continue;
    Matrix.TranslationToRef(sp.x, spindleY, sp.z, SCRATCH_MATRIX);
    SCRATCH_MATRIX.copyToArray(spindleBuf, i * 16);
  }
  spindleProto.thinInstanceSetBuffer("matrix", spindleBuf, 16, true);
  spindleProto.freezeWorldMatrix();
  ctx.trackMesh(spindleProto);

  const sconces: readonly (readonly [number, number, number])[] = [
    [-8.0, 4.9, BAR_MAIN_MAX_Z - 0.06],
    [-2.0, 4.9, BAR_MAIN_MAX_Z - 0.06],
    [4.0, 4.9, BAR_MAIN_MAX_Z - 0.06],
    [9.5, 4.9, BAR_MAIN_MAX_Z - 0.06],
    [BAR_MAIN_MIN_X + 0.08, 4.9, -4.5],
    [BAR_MAIN_MIN_X + 0.08, 4.9, 1.5],
    [BAR_MAIN_MIN_X + 0.08, 4.9, 7.0],
  ];
  for (let i = 0; i < sconces.length; i += 1) {
    const sc = sconces[i];
    if (!sc) continue;
    ctx.addStaticBox(
      `mezz-sconce-${String(i)}`,
      0.22,
      0.24,
      0.14,
      sc[0],
      sc[1],
      sc[2],
      amberLanternMat,
    );
  }

  // ---- 11. Backroom / Kitchen ----
  const backW = BAR_BACKROOM_MAX_X - BAR_BACKROOM_MIN_X;
  const backD = BAR_BACKROOM_MAX_Z - BAR_BACKROOM_MIN_Z;
  const backCz = (BAR_BACKROOM_MIN_Z + BAR_BACKROOM_MAX_Z) * 0.5;

  ctx.addStaticBox(
    "backroom-floor",
    backW + 0.4,
    0.14,
    backD + 0.4,
    0,
    -0.07,
    backCz,
    kitchenFloorMat,
  );
  ctx.addStaticBox(
    "backroom-ceil-deck",
    backW + 0.4,
    0.18,
    backD + 0.4,
    0,
    BAR_BACKROOM_CEILING_Y + 0.09,
    backCz,
    roofDeckMat,
  );
  ctx.addStaticBox(
    "backroom-wall-n",
    backW + 0.6,
    BAR_BACKROOM_CEILING_Y + 0.2,
    0.35,
    0,
    BAR_BACKROOM_CEILING_Y * 0.5,
    BAR_BACKROOM_MAX_Z + 0.175,
    kitchenWallMat,
  );
  ctx.addStaticBox(
    "backroom-wall-w",
    0.35,
    BAR_BACKROOM_CEILING_Y + 0.2,
    backD + 0.6,
    BAR_BACKROOM_MIN_X - 0.175,
    BAR_BACKROOM_CEILING_Y * 0.5,
    backCz,
    kitchenWallMat,
  );
  ctx.addStaticBox(
    "backroom-wall-e",
    0.35,
    BAR_BACKROOM_CEILING_Y + 0.2,
    backD + 0.6,
    BAR_BACKROOM_MAX_X + 0.175,
    BAR_BACKROOM_CEILING_Y * 0.5,
    backCz,
    kitchenWallMat,
  );

  ctx.addStaticBox(
    "back-door-jamb-l",
    0.16,
    BAR_BACKROOM_DOOR_HEIGHT,
    0.38,
    -BAR_BACKROOM_DOOR_HALF_WIDTH,
    BAR_BACKROOM_DOOR_HEIGHT * 0.5,
    BAR_MAIN_MAX_Z + 0.17,
    timberDarkMat,
  );
  ctx.addStaticBox(
    "back-door-jamb-r",
    0.16,
    BAR_BACKROOM_DOOR_HEIGHT,
    0.38,
    BAR_BACKROOM_DOOR_HALF_WIDTH,
    BAR_BACKROOM_DOOR_HEIGHT * 0.5,
    BAR_MAIN_MAX_Z + 0.17,
    timberDarkMat,
  );
  ctx.addStaticBox(
    "back-door-header",
    BAR_BACKROOM_DOOR_HALF_WIDTH * 2 + 0.2,
    0.18,
    0.4,
    0,
    BAR_BACKROOM_DOOR_HEIGHT,
    BAR_MAIN_MAX_Z + 0.17,
    timberDarkMat,
  );
  ctx.addStaticBox(
    "back-door-leaf-l",
    1.35,
    2.52,
    0.08,
    -1.95,
    1.26,
    BAR_MAIN_MAX_Z + 0.78,
    timberRailMat,
    0,
    1.05,
    0,
  );
  ctx.addStaticBox(
    "back-door-leaf-r",
    1.35,
    2.52,
    0.08,
    1.95,
    1.26,
    BAR_MAIN_MAX_Z + 0.78,
    timberRailMat,
    0,
    -1.05,
    0,
  );

  for (let jz = 9.6; jz <= 14.6; jz += 0.82) {
    ctx.addStaticBox(
      `back-joist-${String(jz)}`,
      backW,
      0.16,
      0.14,
      0,
      BAR_BACKROOM_CEILING_Y - 0.08,
      jz,
      timberTrussMat,
    );
  }
  ctx.addStaticBox(
    "back-steel-ibeam",
    backW,
    0.26,
    0.24,
    0,
    BAR_BACKROOM_CEILING_Y - 0.22,
    12.0,
    steelBeamMat,
  );
  ctx.addStaticBox(
    "back-lamp-1",
    0.7,
    0.08,
    0.35,
    -2.0,
    BAR_BACKROOM_CEILING_Y - 0.16,
    11.4,
    whiteLampMat,
  );
  ctx.addStaticBox(
    "back-lamp-2",
    0.7,
    0.08,
    0.35,
    2.0,
    BAR_BACKROOM_CEILING_Y - 0.16,
    12.6,
    whiteLampMat,
  );

  ctx.addStaticBox("kitchen-counter-base", 1.32, 0.88, 2.94, -4.8, 0.44, 11.7, darkMetalMat);
  ctx.addStaticBox("kitchen-counter-top", 1.4, 0.08, 3.0, -4.8, 0.92, 11.7, steelMat);
  ctx.addStaticBox("kitchen-fridge", 1.36, 2.2, 1.36, -4.8, 1.1, 13.9, steelMat);
  ctx.addStaticBox("kitchen-fridge-handle", 0.06, 0.6, 0.06, -4.08, 1.35, 13.5, darkMetalMat);

  for (const sy of [0.45, 1.05, 1.65, 2.08]) {
    ctx.addStaticBox(`kitchen-shelf-${String(sy)}`, 5.4, 0.07, 0.88, -0.5, sy, 14.55, oakTableMat);
  }
  for (const sx of [-3.15, -0.5, 2.15]) {
    ctx.addStaticBox(
      `kitchen-shelf-post-${String(sx)}`,
      0.1,
      2.1,
      0.88,
      sx,
      1.05,
      14.55,
      timberDarkMat,
    );
  }

  ctx.addStaticBox("couch-base", 1.4, 0.42, 2.95, 4.55, 0.21, 11.9, couchTealMat);
  ctx.addStaticBox("couch-back", 0.34, 0.78, 2.95, 5.1, 0.56, 11.9, couchTealMat);
  ctx.addStaticBox("couch-arm-n", 1.4, 0.58, 0.26, 4.55, 0.36, 13.25, couchTealMat);
  ctx.addStaticBox("couch-arm-s", 1.4, 0.58, 0.26, 4.55, 0.36, 10.55, couchTealMat);
}

// ============================================================================
// LEVEL 2 — THE DISCO (June 1978, Studio '78 Club — pttr_ref_04 & pttr_ref_11)
// ============================================================================

function buildDiscoEnvironment(ctx: LevelBuilderContext): void {
  const { scene } = ctx;
  const mainW = 24.0;
  const mainD = 18.0;
  const ceilY = 6.2;
  const mezzY = 3.2;
  const railH = 0.98;

  // Lit club materials (strictly maxSimultaneousLights <= 4)
  const floorSurroundMat = ctx.makeMat("disco-floor-surround", "#23202A", 4);
  const floorCarpetPlumMat = ctx.makeMat("disco-floor-plum", "#2E1C26", 4);
  const wallDarkMat = ctx.makeMat("disco-wall-dark", "#14121B", 4);
  const wallPanelMat = ctx.makeMat("disco-wall-panel", "#1E1B28", 3);
  const ceilMat = ctx.makeMat("disco-ceil-dark", "#0F0D15", 2);
  const ceilCofferMat = ctx.makeMat("disco-ceil-coffer", "#181522", 2);
  const silverTrussMat = ctx.makeMat("disco-truss-silver", "#B8C2CC", 3);
  const chromeMat = ctx.makeMat("disco-chrome", "#CDD6E0", 4);
  const darkMetalMat = ctx.makeMat("disco-dark-metal", "#1C1E26", 3);
  const barLacquerMat = ctx.makeMat("disco-bar-lacquer", "#261822", 4);
  const barTopMat = ctx.makeMat("disco-bar-top", "#16121A", 4);
  const sofaOliveMat = ctx.makeMat("disco-sofa-olive", "#5A6C3A", 4);
  const sofaCrimsonMat = ctx.makeMat("disco-sofa-crimson", "#7A2036", 4);
  const tableGlassMat = ctx.makeMat("disco-table-glass", "#242834", 4);
  const vipCarpetMat = ctx.makeMat("disco-vip-carpet", "#3A1C42", 4);
  const vipWallMat = ctx.makeMat("disco-vip-wall", "#251B28", 4);
  const deskWoodMat = ctx.makeMat("disco-desk-wood", "#3D2218", 4);
  const goldTrimMat = ctx.makeMat("disco-gold-trim", "#E6B838", 4);
  const groutMat = ctx.makeMat("disco-grout", "#0B0A10", 2);

  // Unlit emissive neon & LED materials (zero light-slot cost!)
  const neonEmeraldMat = ctx.makeEmissiveMat("disco-neon-emerald", "#00FF88");
  const neonCyanMat = ctx.makeEmissiveMat("disco-neon-cyan", "#00E5FF");
  const neonMagentaMat = ctx.makeEmissiveMat("disco-neon-magenta", "#FF38B8");
  const neonYellowMat = ctx.makeEmissiveMat("disco-neon-yellow", "#FFE620");
  const neonRedMat = ctx.makeEmissiveMat("disco-neon-red", "#FF2A3C");
  const warmAmberMat = ctx.makeEmissiveMat("disco-lamp-amber", "#FFBC48");

  // 4 animated LED dance floor materials (deterministic at animTime === 0 -> exact pttr_ref_04.jpg!)
  const tileRing0Mat = ctx.makeEmissiveMat("disco-led-ring-0", "#3A2622");
  const tileRing1Mat = ctx.makeEmissiveMat("disco-led-ring-1", "#00D8FF");
  const tileRing2Mat = ctx.makeEmissiveMat("disco-led-ring-2", "#FFE620");
  const tileRing3Mat = ctx.makeEmissiveMat("disco-led-ring-3", "#221626");
  ctx.markAnimatedMaterial(tileRing0Mat);
  ctx.markAnimatedMaterial(tileRing1Mat);
  ctx.markAnimatedMaterial(tileRing2Mat);
  ctx.markAnimatedMaterial(tileRing3Mat);

  // ---- 1. Main Club Floor + Perimeter Plum Runner ----
  ctx.addStaticBox(
    "disco-main-floor",
    mainW + 0.4,
    0.14,
    mainD + 0.4,
    0,
    -0.07,
    0,
    floorSurroundMat,
  );
  // Subtle plum dancehall carpet strip flanking East side (pttr_ref_04.jpg right foreground!)
  ctx.addStaticBox("disco-east-runner", 6.2, 0.004, 16.4, 8.6, 0.001, 0, floorCarpetPlumMat);

  // ---- 2. Signature 8x8 Animated Glowing Cyan & Yellow LED Dance Floor (X: -4.8..4.8, Z: -4.8..4.8) ----
  // Keep top surface at Y = 0.0045 so floor blood splatters (Y >= 0.01) paint cleanly on top!
  ctx.addStaticBox("disco-dance-frame", 10.0, 0.006, 10.0, 0, 0.0005, 0, chromeMat);
  ctx.addStaticBox("disco-dance-grout", 9.72, 0.006, 9.72, 0, 0.0012, 0, groutMat);

  const ringCoords: [number, number][][] = [[], [], [], []];
  const tileSize = 1.2;
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const distFromEdge = Math.min(r, c, 7 - r, 7 - c);
      const bucket = ringCoords[Math.min(3, distFromEdge)];
      if (!bucket) continue;
      const tx = -4.8 + (c + 0.5) * tileSize;
      const tz = -4.8 + (r + 0.5) * tileSize;
      bucket.push([tx, tz]);
    }
  }

  const ringMats: readonly StandardMaterial[] = [
    tileRing0Mat,
    tileRing1Mat,
    tileRing2Mat,
    tileRing3Mat,
  ];
  for (let ri = 0; ri < ringCoords.length; ri += 1) {
    const coords = ringCoords[ri];
    const mat = ringMats[ri];
    if (!coords || !mat || coords.length === 0) continue;
    const proto = CreateBox(
      `disco-floor-ring-${String(ri)}`,
      { width: 1.1, height: 0.004, depth: 1.1 },
      scene,
    );
    proto.material = mat;
    proto.isPickable = false;
    const buf = new Float32Array(coords.length * 16);
    for (let i = 0; i < coords.length; i += 1) {
      const pair = coords[i];
      if (!pair) continue;
      Matrix.TranslationToRef(pair[0], 0.003, pair[1], SCRATCH_MATRIX);
      SCRATCH_MATRIX.copyToArray(buf, i * 16);
    }
    proto.thinInstanceSetBuffer("matrix", buf, 16, true);
    proto.freezeWorldMatrix();
    ctx.trackMesh(proto);
  }

  // Smooth 120 BPM animated LED floor cycling (strictly deterministic at animTime === 0)
  ctx.addUpdater((animTime) => {
    if (animTime <= 0.0001) {
      tileRing0Mat.emissiveColor.copyFrom(DISCO_BORDER_BASE);
      tileRing1Mat.emissiveColor.copyFrom(DISCO_CYAN);
      tileRing2Mat.emissiveColor.copyFrom(DISCO_YELLOW);
      tileRing3Mat.emissiveColor.copyFrom(DISCO_CENTER_DARK);
      return;
    }
    const beatPhase = animTime * Math.PI * 2; // 120 BPM = 2 beats/sec -> 1 cycle/sec
    const pulse = 0.5 + 0.5 * Math.sin(beatPhase);
    const slowCycle = 0.5 + 0.5 * Math.sin(animTime * 0.85);
    const altCycle = 0.5 + 0.5 * Math.cos(animTime * 0.85);

    Color3.LerpToRef(
      DISCO_BORDER_BASE,
      DISCO_BORDER_PULSE,
      pulse * 0.65,
      tileRing0Mat.emissiveColor,
    );
    Color3.LerpToRef(DISCO_CYAN, DISCO_EMERALD, slowCycle * 0.35, tileRing1Mat.emissiveColor);
    Color3.LerpToRef(DISCO_YELLOW, DISCO_CYAN, altCycle * 0.25, tileRing2Mat.emissiveColor);
    Color3.LerpToRef(DISCO_CENTER_DARK, DISCO_MAGENTA, pulse * 0.7, tileRing3Mat.emissiveColor);
  });

  // ---- 3. Dark Charcoal-Violet Club Perimeter Walls & Recessed Acoustic Ceiling ----
  ctx.addStaticBox(
    "disco-wall-s",
    mainW + 0.8,
    ceilY + 0.4,
    0.4,
    0,
    ceilY * 0.5,
    -9.2,
    wallDarkMat,
  );
  ctx.addStaticBox(
    "disco-wall-w",
    0.4,
    ceilY + 0.4,
    mainD + 0.8,
    -12.2,
    ceilY * 0.5,
    0,
    wallDarkMat,
  );
  ctx.addStaticBox(
    "disco-wall-e",
    0.4,
    ceilY + 0.4,
    mainD + 0.8,
    12.2,
    ceilY * 0.5,
    0,
    wallDarkMat,
  );

  // North partition split around VIP Office double doorway (X: -1.6..1.6, H: 2.7)
  ctx.addStaticBox("disco-wall-nw", 10.8, ceilY + 0.4, 0.35, -7.0, ceilY * 0.5, 9.175, wallDarkMat);
  ctx.addStaticBox("disco-wall-ne", 10.8, ceilY + 0.4, 0.35, 7.0, ceilY * 0.5, 9.175, wallDarkMat);
  ctx.addStaticBox(
    "disco-wall-lintel",
    3.3,
    ceilY - 2.5,
    0.35,
    0,
    2.7 + (ceilY - 2.5) * 0.5,
    9.175,
    wallDarkMat,
  );

  // Dark acoustic ceiling + recessed coffer panels (pttr_ref_04.jpg top!)
  ctx.addStaticBox("disco-ceiling", mainW + 0.6, 0.2, mainD + 0.6, 0, ceilY + 0.1, 0, ceilMat);
  for (const cx of [-6.0, 0.0, 6.0]) {
    for (const cz of [-4.5, 4.5]) {
      ctx.addStaticBox(
        `disco-coffer-${String(cx)}-${String(cz)}`,
        4.8,
        0.14,
        5.4,
        cx,
        ceilY - 0.06,
        cz,
        ceilCofferMat,
      );
    }
  }

  // Wall acoustic panel ribs + vertical emerald/cyan wall neon accents
  for (const wx of [-9.5, -4.5, 4.5, 9.5]) {
    ctx.addStaticBox(`disco-wpanel-s-${String(wx)}`, 2.2, 4.2, 0.08, wx, 2.4, -8.96, wallPanelMat);
    ctx.addStaticBox(
      `disco-wneon-s-${String(wx)}`,
      0.07,
      3.6,
      0.06,
      wx,
      2.5,
      -8.91,
      neonEmeraldMat,
    );
  }
  for (const wz of [-6.0, 0.0, 6.0]) {
    ctx.addStaticBox(`disco-wneon-e-${String(wz)}`, 0.06, 2.8, 0.07, 11.92, 4.6, wz, neonCyanMat);
  }

  // South club entrance doors + EXIT sign
  ctx.addStaticBox("disco-south-door-frame", 2.9, 2.55, 0.14, 0, 1.275, -8.92, darkMetalMat);
  ctx.addStaticBox("disco-south-exit", 0.78, 0.24, 0.08, 0, 2.82, -8.9, neonRedMat);

  // ---- 4. Vivid Emerald-Green Neon Ceiling Light Strips (Signature pttr_ref_04 & pttr_ref_11!) ----
  // Outer ceiling neon rectangle
  ctx.addStaticBox("disco-cneon-n", 20.6, 0.07, 0.09, 0, ceilY - 0.12, 7.6, neonEmeraldMat);
  ctx.addStaticBox("disco-cneon-s", 20.6, 0.07, 0.09, 0, ceilY - 0.12, -7.6, neonEmeraldMat);
  ctx.addStaticBox("disco-cneon-w", 0.09, 0.07, 15.2, -10.3, ceilY - 0.12, 0, neonEmeraldMat);
  ctx.addStaticBox("disco-cneon-e", 0.09, 0.07, 15.2, 10.3, ceilY - 0.12, 0, neonEmeraldMat);
  // Inner ceiling emerald neon frame over dance floor
  ctx.addStaticBox("disco-cneon-in-n", 11.0, 0.07, 0.09, 0, ceilY - 0.14, 4.8, neonEmeraldMat);
  ctx.addStaticBox("disco-cneon-in-s", 11.0, 0.07, 0.09, 0, ceilY - 0.14, -4.8, neonEmeraldMat);
  ctx.addStaticBox("disco-cneon-in-w", 0.09, 0.07, 9.6, -5.5, ceilY - 0.14, 0, neonEmeraldMat);
  ctx.addStaticBox("disco-cneon-in-e", 0.09, 0.07, 9.6, 5.5, ceilY - 0.14, 0, neonEmeraldMat);
  // Cross accent strips
  ctx.addStaticBox("disco-cneon-cross-w", 4.4, 0.07, 0.08, -7.9, ceilY - 0.14, -1.8, neonCyanMat);
  ctx.addStaticBox("disco-cneon-cross-e", 4.4, 0.07, 0.08, 7.9, ceilY - 0.14, -1.8, neonCyanMat);

  // ---- 5. Overhead Silver Metal Lighting Trusses (pttr_ref_04.jpg!) ----
  const trussY = 5.25;
  const buildSilverTruss = (id: string, x0: number, z0: number, x1: number, z1: number): void => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const alongX = Math.abs(dx) >= Math.abs(dz);
    const w = alongX ? len : 0.06;
    const d = alongX ? 0.06 : len;
    // 4 box-truss silver chords
    for (const dy of [-0.14, 0.14]) {
      for (const side of [-0.14, 0.14]) {
        ctx.addStaticBox(
          `${id}-ch-${String(dy)}-${String(side)}`,
          w,
          0.05,
          d,
          alongX ? cx : cx + side,
          trussY + dy,
          alongX ? cz + side : cz,
          silverTrussMat,
        );
      }
    }
    // Cross-webbing ribs along truss length
    const ribs = Math.max(4, Math.floor(len / 0.85));
    for (let i = 0; i <= ribs; i += 1) {
      const t = i / ribs;
      const rx = x0 + dx * t;
      const rz = z0 + dz * t;
      ctx.addStaticBox(
        `${id}-rib-${String(i)}`,
        alongX ? 0.04 : 0.28,
        0.28,
        alongX ? 0.28 : 0.04,
        rx,
        trussY,
        rz,
        silverTrussMat,
      );
    }
  };

  buildSilverTruss("disco-truss-n", -11.4, 4.6, 11.4, 4.6);
  buildSilverTruss("disco-truss-s", -11.4, -4.6, 11.4, -4.6);
  buildSilverTruss("disco-truss-c", -5.0, 0.0, 5.0, 0.0);
  buildSilverTruss("disco-truss-w", -5.0, -4.6, -5.0, 4.6);
  buildSilverTruss("disco-truss-e", 5.0, -4.6, 5.0, 4.6);

  // Truss-mounted spotlight cans with glowing colored lenses
  const spotSpecs: readonly {
    readonly x: number;
    readonly z: number;
    readonly mat: StandardMaterial;
  }[] = [
    { x: -4.6, z: -4.6, mat: neonCyanMat },
    { x: 4.6, z: -4.6, mat: neonMagentaMat },
    { x: -4.6, z: 4.6, mat: neonEmeraldMat },
    { x: 4.6, z: 4.6, mat: neonYellowMat },
    { x: 0.0, z: -4.6, mat: neonCyanMat },
    { x: 0.0, z: 4.6, mat: neonMagentaMat },
  ];
  for (let i = 0; i < spotSpecs.length; i += 1) {
    const sp = spotSpecs[i];
    if (!sp) continue;
    ctx.addStaticBox(
      `disco-spot-can-${String(i)}`,
      0.24,
      0.24,
      0.3,
      sp.x,
      trussY - 0.26,
      sp.z,
      darkMetalMat,
    );
    ctx.addStaticBox(
      `disco-spot-lens-${String(i)}`,
      0.18,
      0.16,
      0.08,
      sp.x,
      trussY - 0.34,
      sp.z,
      sp.mat,
    );
  }

  // ---- 6. Spinning Mirror Disco Ball (Center Truss) ----
  ctx.addStaticBox("disco-ball-rod", 0.05, 0.62, 0.05, 0, 5.15, 0, chromeMat);
  const discoBallRoot = ctx.addStaticPropSlot(
    "disco-ball-center",
    "disco-ball",
    0,
    4.65,
    0,
    0,
    (p) => {
      const core = CreateBox(
        "disco-ball-fb-core",
        { width: 0.76, height: 0.76, depth: 0.76 },
        scene,
      );
      core.parent = p;
      core.material = chromeMat;
      core.isPickable = false;
      ctx.trackMesh(core);
      const band1 = CreateBox(
        "disco-ball-fb-b1",
        { width: 0.82, height: 0.16, depth: 0.82 },
        scene,
      );
      band1.parent = p;
      band1.rotation.y = Math.PI * 0.25;
      band1.material = neonCyanMat;
      band1.isPickable = false;
      ctx.trackMesh(band1);
      const band2 = CreateBox(
        "disco-ball-fb-b2",
        { width: 0.56, height: 0.82, depth: 0.56 },
        scene,
      );
      band2.parent = p;
      band2.rotation.y = Math.PI * 0.25;
      band2.material = neonMagentaMat;
      band2.isPickable = false;
      ctx.trackMesh(band2);
    },
    false, // rotates dynamically!
  );

  // Flat specular mirror-ball light spots mounted flush against the dark upper club walls
  // (strictly on the perimeter walls well away from the menu camera foreground — zero mid-air cubes!)
  const wallFleckSpecs: readonly {
    readonly axis: "x" | "z";
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly mat: StandardMaterial;
  }[] = [
    { axis: "x", x: -6.8, y: 4.85, z: 8.95, mat: neonCyanMat },
    { axis: "x", x: 6.4, y: 5.15, z: 8.95, mat: neonYellowMat },
    { axis: "z", x: -11.95, y: 4.9, z: -3.8, mat: neonMagentaMat },
    { axis: "z", x: -11.95, y: 5.2, z: 3.6, mat: neonEmeraldMat },
    { axis: "z", x: 11.95, y: 5.05, z: -4.2, mat: neonCyanMat },
    { axis: "z", x: 11.95, y: 5.25, z: 4.4, mat: neonMagentaMat },
  ];
  const wallFleckMeshes: {
    readonly mesh: Mesh;
    readonly axis: "x" | "z";
    readonly base: number;
  }[] = [];
  for (let i = 0; i < wallFleckSpecs.length; i += 1) {
    const wf = wallFleckSpecs[i];
    if (!wf) continue;
    const isNorthWall = wf.axis === "x";
    const fleckMesh = ctx.addDynamicBox(
      `disco-fleck-${String(i)}`,
      isNorthWall ? 0.24 : 0.02,
      0.24,
      isNorthWall ? 0.02 : 0.24,
      wf.x,
      wf.y,
      wf.z,
      wf.mat,
    );
    wallFleckMeshes.push({ mesh: fleckMesh, axis: wf.axis, base: isNorthWall ? wf.x : wf.z });
  }

  ctx.addUpdater((animTime) => {
    discoBallRoot.rotation.y = animTime * 0.65;
    for (let i = 0; i < wallFleckMeshes.length; i += 1) {
      const entry = wallFleckMeshes[i];
      if (!entry) continue;
      const drift = Math.sin(animTime * 0.7 + i * 1.15) * 1.1;
      if (entry.axis === "x") {
        entry.mesh.position.x = entry.base + drift;
      } else {
        entry.mesh.position.z = entry.base + drift;
      }
    }
  });

  // ---- 7. Vertical Cyan Neon Columns / Balcony Support Pillars (Matching DISCO_LEVEL Colliders!) ----
  const discoPillars: readonly { readonly x: number; readonly z: number; readonly h: number }[] = [
    { x: -8.8, z: -4.5, h: ceilY },
    { x: -8.8, z: 4.5, h: ceilY },
    { x: 8.4, z: -2.0, h: mezzY },
    { x: 8.4, z: 5.0, h: mezzY },
  ];
  for (let i = 0; i < discoPillars.length; i += 1) {
    const p = discoPillars[i];
    if (!p) continue;
    ctx.addStaticBox(`disco-pillar-${String(i)}`, 0.3, p.h, 0.3, p.x, p.h * 0.5, p.z, darkMetalMat);
    // Vertical glowing cyan LED tubes facing dance floor (signature pttr_ref_11.jpg!)
    const faceSign = p.x < 0 ? 1 : -1;
    ctx.addStaticBox(
      `disco-pillar-neon-${String(i)}`,
      0.07,
      p.h - 0.3,
      0.08,
      p.x + faceSign * 0.16,
      p.h * 0.5,
      p.z,
      neonCyanMat,
    );
  }

  // ---- 8. Elevated NE DJ Booth (X: 3.0..7.8, Z: 5.6..8.8, Y = 0.72) ----
  ctx.addStaticBox("disco-dj-stage", 4.8, 0.72, 3.2, 5.4, 0.36, 7.2, darkMetalMat);
  ctx.addStaticBox("disco-dj-stage-trim-s", 4.86, 0.07, 0.06, 5.4, 0.7, 5.58, neonCyanMat);
  ctx.addStaticBox("disco-dj-stage-trim-w", 0.06, 0.07, 3.26, 2.98, 0.7, 7.2, neonEmeraldMat);
  // Walk-up step on South face
  ctx.addStaticBox("disco-dj-step", 1.8, 0.36, 0.34, 5.4, 0.18, 5.43, wallPanelMat);

  ctx.addStaticPropSlot("disco-dj-booth-main", "dj-booth", 5.4, 0.72, 6.6, Math.PI, (p) => {
    const desk = CreateBox("dj-fb-desk", { width: 2.4, height: 1.08, depth: 0.78 }, scene);
    desk.parent = p;
    desk.position.y = 0.54;
    desk.material = darkMetalMat;
    desk.isPickable = false;
    ctx.trackMesh(desk);
    const strip = CreateBox("dj-fb-neon", { width: 2.24, height: 0.09, depth: 0.05 }, scene);
    strip.parent = p;
    strip.position.set(0, 0.94, 0.41);
    strip.material = neonCyanMat;
    strip.isPickable = false;
    ctx.trackMesh(strip);
  });

  // Flanking Speaker Stacks with glowing red/green EQ LEDs (pttr_ref_04.jpg background!)
  for (const [idx, sx] of [
    [0, 3.5],
    [1, 7.3],
  ] as const) {
    ctx.addStaticBox(
      `disco-spk-cab-${String(idx)}`,
      0.78,
      1.85,
      0.92,
      sx,
      0.72 + 0.925,
      7.0,
      darkMetalMat,
    );
    ctx.addStaticBox(
      `disco-spk-woof1-${String(idx)}`,
      0.54,
      0.54,
      0.06,
      sx,
      1.25,
      6.52,
      wallPanelMat,
    );
    ctx.addStaticBox(
      `disco-spk-woof2-${String(idx)}`,
      0.48,
      0.48,
      0.06,
      sx,
      1.98,
      6.52,
      wallPanelMat,
    );
    ctx.addStaticBox(
      `disco-spk-led-r-${String(idx)}`,
      0.12,
      0.12,
      0.06,
      sx - 0.14,
      2.42,
      6.52,
      neonRedMat,
    );
    ctx.addStaticBox(
      `disco-spk-led-g-${String(idx)}`,
      0.12,
      0.12,
      0.06,
      sx + 0.14,
      2.42,
      6.52,
      neonEmeraldMat,
    );
  }

  // ---- 9. West Neon Cocktail Bar (X: -9.0..-8.2, Z: -3.1..3.1, Y = 1.12) ----
  ctx.addStaticBox("disco-bar-body", 0.74, 1.02, 6.12, -8.6, 0.51, 0.0, barLacquerMat);
  ctx.addStaticBox("disco-bar-top", 0.84, 0.1, 6.26, -8.6, 1.07, 0.0, barTopMat);
  ctx.addStaticBox("disco-bar-neon-top", 0.05, 0.06, 6.1, -8.19, 0.98, 0.0, neonCyanMat);
  ctx.addStaticBox("disco-bar-neon-bot", 0.05, 0.06, 6.1, -8.19, 0.12, 0.0, neonMagentaMat);
  ctx.addStaticBox("disco-bar-footrail", 0.06, 0.06, 6.0, -8.06, 0.2, 0.0, chromeMat);
  // Back-bar shelving + mirror strip (X: -12.0..-11.3, Z: -3.6..3.2)
  ctx.addStaticBox("disco-backbar-base", 0.68, 0.92, 6.8, -11.66, 0.46, -0.2, barLacquerMat);
  ctx.addStaticBox("disco-backbar-upper", 0.36, 1.24, 6.6, -11.82, 1.54, -0.2, darkMetalMat);
  ctx.addStaticBox("disco-backbar-neon-1", 0.05, 0.05, 6.4, -11.62, 1.32, -0.2, neonCyanMat);
  ctx.addStaticBox("disco-backbar-neon-2", 0.05, 0.05, 6.4, -11.62, 1.88, -0.2, neonMagentaMat);

  // ---- 10. Retro 70s VIP Lounge Sofas & Cocktail Tables ----
  const buildDiscoSofa = (
    id: string,
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    backSide: "south" | "north",
    mat: StandardMaterial,
  ): void => {
    const w = maxX - minX;
    const d = maxZ - minZ;
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    ctx.addStaticBox(`${id}-seat`, w, 0.42, d, cx, 0.21, cz, mat);
    const backZ = backSide === "south" ? minZ + 0.16 : maxZ - 0.16;
    ctx.addStaticBox(`${id}-back`, w, 0.74, 0.32, cx, 0.37, backZ, mat);
    ctx.addStaticBox(`${id}-arm-w`, 0.24, 0.58, d, minX + 0.12, 0.29, cz, mat);
    ctx.addStaticBox(`${id}-arm-e`, 0.24, 0.58, d, maxX - 0.12, 0.29, cz, mat);
  };

  buildDiscoSofa("disco-sofa-sw", -11.0, -8.6, -8.2, -6.8, "south", sofaOliveMat);
  buildDiscoSofa("disco-sofa-se", 5.8, 8.6, -8.3, -7.1, "south", sofaCrimsonMat);
  buildDiscoSofa("disco-sofa-nw", -11.0, -8.6, 6.6, 8.0, "north", sofaOliveMat);

  const buildDiscoTable = (
    id: string,
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    baseY: number,
    h: number,
  ): void => {
    const w = maxX - minX;
    const d = maxZ - minZ;
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    ctx.addStaticBox(`${id}-top`, w, 0.08, d, cx, baseY + h - 0.04, cz, tableGlassMat);
    ctx.addStaticBox(`${id}-rim`, w + 0.04, 0.04, d + 0.04, cx, baseY + h - 0.08, cz, chromeMat);
    ctx.addStaticBox(
      `${id}-ped`,
      0.22,
      h - 0.08,
      0.22,
      cx,
      baseY + (h - 0.08) * 0.5,
      cz,
      chromeMat,
    );
  };

  buildDiscoTable("disco-table-sw", -10.4, -8.8, -6.1, -5.2, 0, 0.68);
  buildDiscoTable("disco-table-se", 6.2, 7.8, -6.5, -5.6, 0, 0.68);
  buildDiscoTable("disco-table-nw", -10.4, -8.8, 5.2, 6.1, 0, 0.68);
  buildDiscoTable("disco-vip-table", 10.4, 11.4, 1.0, 3.4, mezzY, 0.8);

  // ---- 11. East Elevated VIP Balcony (X: 8.4..12.0, Z: -2.0..5.0, Y = 3.2) + SE Stairs ----
  const deckThick = 0.22;
  const deckY = mezzY - deckThick * 0.5;
  ctx.addStaticBox("disco-vip-deck", 3.6, deckThick, 7.0, 10.2, deckY, 1.5, darkMetalMat);
  ctx.addStaticBox("disco-vip-floor", 3.5, 0.03, 6.9, 10.2, mezzY - 0.015, 1.5, vipCarpetMat);
  // Top stair landing (X: 8.4..11.9, Z: -2.8..-1.8)
  ctx.addStaticBox("disco-stair-landing", 3.5, deckThick, 1.0, 10.15, deckY, -2.3, darkMetalMat);
  // Glowing emerald/magenta under-balcony neon edge strips (pttr_ref_04.jpg right!)
  ctx.addStaticBox("disco-balc-neon-w", 0.06, 0.06, 7.8, 8.38, mezzY - 0.14, 1.1, neonEmeraldMat);
  ctx.addStaticBox("disco-balc-neon-n", 3.6, 0.06, 0.06, 10.2, mezzY - 0.14, 5.02, neonMagentaMat);

  // SE VIP Balcony Stairs (X: 10.4..11.9, Z: -7.2..-2.8, climbing North)
  const stepCount = 14;
  const stairRun = 4.4;
  const stairW = 1.5;
  const stairMidX = 11.15;
  const stepDepthZ = stairRun / stepCount;
  const stepRiseY = mezzY / stepCount;
  for (let s = 0; s < stepCount; s += 1) {
    const sz = -7.2 + (s + 0.5) * stepDepthZ;
    const sy = (s + 1) * stepRiseY;
    ctx.addStaticBox(
      `disco-stair-tread-${String(s)}`,
      stairW,
      0.08,
      stepDepthZ + 0.04,
      stairMidX,
      sy - 0.04,
      sz,
      darkMetalMat,
    );
    ctx.addStaticBox(
      `disco-stair-nose-${String(s)}`,
      stairW - 0.06,
      0.03,
      0.03,
      stairMidX,
      sy - 0.01,
      sz - stepDepthZ * 0.48,
      neonEmeraldMat,
    );
  }
  const strLen = Math.hypot(stairRun, mezzY);
  const strPitch = Math.atan2(mezzY, stairRun);
  for (const sx of [10.44, 11.86]) {
    ctx.addStaticBox(
      `disco-stair-str-${String(sx)}`,
      0.09,
      0.22,
      strLen,
      sx,
      mezzY * 0.5 - 0.06,
      -5.0,
      darkMetalMat,
      -strPitch,
      0,
      0,
    );
  }
  // Sloped chrome stair handrail along West edge (X = 10.44)
  ctx.addStaticBox(
    "disco-stair-rail",
    0.07,
    0.07,
    strLen + 0.15,
    10.44,
    mezzY * 0.5 + 0.9,
    -5.0,
    chromeMat,
    -strPitch,
    0,
    0,
  );
  // Under-stair enclosure (matches disco-stairs-under-base collider X: 10.4..11.9, Z: -4.6..-2.0, H: 1.25)
  ctx.addStaticBox("disco-stairs-under", 1.5, 1.25, 2.6, 11.15, 0.625, -3.3, darkMetalMat);

  // Chrome & Neon VIP Balcony Railings
  const addDiscoRail = (id: string, x0: number, z0: number, x1: number, z1: number): void => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const alongX = Math.abs(dx) >= Math.abs(dz);
    const w = alongX ? len : 0.07;
    const d = alongX ? 0.07 : len;
    ctx.addStaticBox(`${id}-top`, w, 0.06, d, cx, mezzY + railH - 0.03, cz, chromeMat);
    ctx.addStaticBox(`${id}-mid`, w, 0.045, d, cx, mezzY + railH * 0.52, cz, chromeMat);
    ctx.addStaticBox(`${id}-neon`, w, 0.04, d, cx, mezzY + 0.14, cz, neonMagentaMat);
    const posts = Math.max(2, Math.round(len / 1.8) + 1);
    for (let i = 0; i < posts; i += 1) {
      const t = i / (posts - 1);
      ctx.addStaticBox(
        `${id}-p-${String(i)}`,
        0.07,
        railH,
        0.07,
        x0 + dx * t,
        mezzY + railH * 0.5,
        z0 + dz * t,
        chromeMat,
      );
    }
  };
  addDiscoRail("disco-rail-w", 8.4, -2.8, 8.4, 5.0);
  addDiscoRail("disco-rail-n", 8.4, 5.0, 11.9, 5.0);
  addDiscoRail("disco-rail-s", 8.4, -2.8, 10.35, -2.8);

  // ---- 12. Glowing 1978 Club Neon Wall Signs ----
  ctx.buildSignPanel(
    "disco-sign-studio",
    "STUDIO '78",
    "#00E5FF",
    "#FF38B8",
    0,
    4.15,
    8.92,
    0,
    3.6,
    1.0,
    neonCyanMat,
    "#0D0914",
  );
  ctx.buildSignPanel(
    "disco-sign-vip",
    "VIP LOUNGE",
    "#FF38B8",
    "#FFE620",
    11.88,
    4.75,
    1.6,
    Math.PI * 0.5,
    3.2,
    0.88,
    neonMagentaMat,
    "#0D0914",
  );
  ctx.buildSignPanel(
    "disco-sign-bar",
    "COCKTAILS",
    "#00FF88",
    "#00E5FF",
    -11.88,
    3.45,
    -0.3,
    -Math.PI * 0.5,
    3.0,
    0.84,
    neonEmeraldMat,
    "#0D0914",
  );

  // ---- 13. North VIP Office (Boss Room: X: -4.5..4.5, Z: 9.0..14.5, Y: 0..3.15) ----
  const offW = 9.0;
  const offD = 5.5;
  const offCz = 11.75;
  const offH = 3.15;
  ctx.addStaticBox(
    "disco-office-floor",
    offW + 0.4,
    0.14,
    offD + 0.4,
    0,
    -0.07,
    offCz,
    vipCarpetMat,
  );
  ctx.addStaticBox(
    "disco-office-ceil",
    offW + 0.4,
    0.18,
    offD + 0.4,
    0,
    offH + 0.09,
    offCz,
    ceilMat,
  );
  ctx.addStaticBox(
    "disco-office-wall-n",
    offW + 0.6,
    offH + 0.2,
    0.35,
    0,
    offH * 0.5,
    14.675,
    vipWallMat,
  );
  ctx.addStaticBox(
    "disco-office-wall-w",
    0.35,
    offH + 0.2,
    offD + 0.6,
    -4.675,
    offH * 0.5,
    offCz,
    vipWallMat,
  );
  ctx.addStaticBox(
    "disco-office-wall-e",
    0.35,
    offH + 0.2,
    offD + 0.6,
    4.675,
    offH * 0.5,
    offCz,
    vipWallMat,
  );

  // Double doorway trim & ajar glossy black doors
  ctx.addStaticBox("disco-off-jamb-l", 0.14, 2.7, 0.38, -1.6, 1.35, 9.17, darkMetalMat);
  ctx.addStaticBox("disco-off-jamb-r", 0.14, 2.7, 0.38, 1.6, 1.35, 9.17, darkMetalMat);
  ctx.addStaticBox("disco-off-head", 3.35, 0.16, 0.4, 0, 2.7, 9.17, neonMagentaMat);
  ctx.addStaticBox(
    "disco-off-door-l",
    1.32,
    2.52,
    0.08,
    -1.96,
    1.26,
    9.76,
    barLacquerMat,
    0,
    1.05,
    0,
  );
  ctx.addStaticBox(
    "disco-off-door-r",
    1.32,
    2.52,
    0.08,
    1.96,
    1.26,
    9.76,
    barLacquerMat,
    0,
    -1.05,
    0,
  );

  // Warm recessed ceiling lamps in VIP office
  ctx.addStaticBox("disco-off-lamp-1", 1.1, 0.06, 0.45, -1.6, offH - 0.04, 11.8, warmAmberMat);
  ctx.addStaticBox("disco-off-lamp-2", 1.1, 0.06, 0.45, 1.6, offH - 0.04, 11.8, warmAmberMat);

  // Executive Desk (X: -2.4..1.2, Z: 12.8..13.8, Y = 0.82)
  ctx.addStaticBox("disco-desk-body", 3.5, 0.74, 0.92, -0.6, 0.37, 13.3, deskWoodMat);
  ctx.addStaticBox("disco-desk-top", 3.64, 0.08, 1.04, -0.6, 0.78, 13.3, barTopMat);
  ctx.addStaticBox("disco-desk-trim", 3.4, 0.06, 0.05, -0.6, 0.7, 12.82, goldTrimMat);
  // Trophy wall plaque on East office wall behind Machete pickup (3.6, 0.95, 11.4)
  ctx.addStaticBox("disco-trophy-plaque", 0.08, 0.9, 1.3, 4.44, 1.15, 11.4, goldTrimMat);
}

// ============================================================================
// LEVEL 3 — THE PRISON (October 1994, Cellblock 94 — pttr_ref_07.jpg)
// ============================================================================

function buildPrisonEnvironment(ctx: LevelBuilderContext): void {
  const { scene } = ctx;
  const mainW = 26.0;
  const mainD = 20.0;
  const ceilY = 7.0;
  const mezzY = 3.2;
  const railH = 0.98;

  // Signature pttr_ref_07.jpg Institutional Palette (strictly maxSimultaneousLights <= 4)
  const mustardWallMat = ctx.makeMat("prison-wall-mustard", "#B88426", 4);
  const baseTrimMat = ctx.makeMat("prison-base-trim", "#524E44", 4);
  const creamFloorMat = ctx.makeMat("prison-floor-cream", "#B4AA94", 4);
  creamFloorMat.specularColor = new Color3(0.05, 0.05, 0.05);
  const sageSlabMat = ctx.makeMat("prison-floor-sage", "#5E8464", 4);
  sageSlabMat.specularColor = new Color3(0.05, 0.05, 0.05);
  const weightMatMat = ctx.makeMat("prison-floor-weight", "#24272B", 4);
  const yellowLineMat = ctx.makeMat("prison-yellow-line", "#F5C518", 4);
  yellowLineMat.emissiveColor = new Color3(0.24, 0.19, 0.0);
  const ceilMat = ctx.makeMat("prison-ceil", "#8A8E92", 2);
  const ceilBeamMat = ctx.makeMat("prison-ceil-beam", "#4C5358", 2);
  const steelTealMat = ctx.makeMat("prison-steel-teal", "#253438", 4);
  const steelTreadMat = ctx.makeMat("prison-steel-tread", "#505A60", 4);
  const cellBarMat = ctx.makeMat("prison-cell-bar", "#1E282C", 4);
  const cellConcreteMat = ctx.makeMat("prison-cell-concrete", "#6E7274", 3);
  const terracottaMat = ctx.makeMat("prison-terracotta", "#B4532A", 4);
  const stainlessMat = ctx.makeMat("prison-stainless", "#B8C0C6", 4);
  const chromeMat = ctx.makeMat("prison-chrome", "#CFD6DC", 4);
  const tableTopFallbackMat = ctx.makeMat("prison-tbl-top", "#8E9498", 4);
  const benchPadMat = ctx.makeMat("prison-bench-pad", "#1D2024", 4);
  const kitchenWallMat = ctx.makeMat("prison-kitchen-wall", "#C8C6BC", 4);
  const kitchenFloorMat = ctx.makeMat("prison-kitchen-floor", "#B2AEA2", 4);
  const ironPlateMat = ctx.makeMat("prison-iron-plate", "#2B2E33", 4);

  // Translucent sneeze guard glass
  const sneezeGlassMat = ctx.makeMat("prison-sneeze-glass", "#D2E8F0", 2);
  sneezeGlassMat.alpha = 0.36;

  // Unlit institutional fluorescent fixtures (zero light-slot cost!)
  const fluorMat = ctx.makeEmissiveMat("prison-fluor-light", "#F4FAFF");
  const alertAmberMat = ctx.makeEmissiveMat("prison-alert-amber", "#F5C518");

  // ---- 1. Signature 3-Zone Cafeteria Floor + Painted Yellow Restricted Line ----
  // Keep top surface <= Y = 0.0045 so blood decals (Y >= 0.01) paint cleanly on top!
  ctx.addStaticBox("prison-floor-base", mainW + 0.4, 0.14, mainD + 0.4, 0, -0.07, 0, creamFloorMat);
  // Sage-green cafeteria dining slab (X: -9.8..1.0, Z: -8.6..6.4)
  ctx.addStaticBox("prison-floor-sage-slab", 10.8, 0.004, 15.0, -4.4, 0.001, -1.1, sageSlabMat);
  // SE Charcoal rubber weight-room mat (X: 3.8..9.4, Z: -9.0..-1.6)
  ctx.addStaticBox("prison-floor-weight-mat", 5.6, 0.004, 7.4, 6.6, 0.001, -5.3, weightMatMat);

  // Crisp bright yellow painted restricted boundary line (matches PRISON_LEVEL.restrictedTrigger!)
  ctx.addStaticBox("prison-yellow-line-east", 0.14, 0.005, 17.5, 9.65, 0.002, -1.05, yellowLineMat);
  ctx.addStaticBox("prison-yellow-line-north", 5.75, 0.005, 0.14, 6.84, 0.002, 7.65, yellowLineMat);
  ctx.addStaticBox("prison-yellow-line-return", 0.14, 0.005, 2.35, 4.0, 0.002, 8.82, yellowLineMat);

  // ---- 2. Tall Bright Mustard/Ochre-Yellow Concrete Walls + Dark Baseboard Trim ----
  const buildPrisonWall = (
    prefix: string,
    w: number,
    d: number,
    x: number,
    z: number,
    minY = 0,
    maxY = ceilY + 0.2,
  ): void => {
    if (minY < 0.24) {
      ctx.addStaticBox(`${prefix}-base`, w + 0.02, 0.24, d + 0.02, x, 0.12, z, baseTrimMat);
    }
    const upperStart = Math.max(minY, 0.24);
    const upperH = maxY - upperStart;
    if (upperH > 0.05) {
      ctx.addStaticBox(
        `${prefix}-mustard`,
        w,
        upperH,
        d,
        x,
        upperStart + upperH * 0.5,
        z,
        mustardWallMat,
      );
    }
  };

  buildPrisonWall("prison-wall-s", mainW + 0.8, 0.4, 0, -10.2);
  buildPrisonWall("prison-wall-w", 0.4, mainD + 0.8, -13.2, 0);
  buildPrisonWall("prison-wall-e", 0.4, mainD + 0.8, 13.2, 0);

  // North wall with BOTH Kitchen Pass-Through Window (X: -4.4..0.2, Y: 1.15..2.35) AND Open Doorway (X: 0.8..3.4, Y: 0..2.7)!
  buildPrisonWall("prison-wall-n-farw", 8.8, 0.35, -8.8, 10.175); // X: -13.2 .. -4.4
  buildPrisonWall("prison-wall-n-win-bot", 4.6, 0.35, -2.1, 10.175, 0, 1.15); // below pass-through window
  buildPrisonWall("prison-wall-n-win-top", 4.6, 0.35, -2.1, 10.175, 2.35, ceilY + 0.2); // above pass-through window
  buildPrisonWall("prison-wall-n-pier", 0.6, 0.35, 0.5, 10.175); // pier between window & door (X: 0.2..0.8)
  buildPrisonWall("prison-wall-n-lintel", 2.6, 0.35, 2.1, 10.175, 2.7, ceilY + 0.2); // doorway lintel (X: 0.8..3.4)
  buildPrisonWall("prison-wall-n-fare", 9.8, 0.35, 8.3, 10.175); // X: 3.4 .. 13.2

  // Stainless steel sill & frame around the Kitchen Pass-Through Window
  ctx.addStaticBox("prison-win-sill", 4.7, 0.08, 0.44, -2.1, 1.15, 10.175, stainlessMat);
  ctx.addStaticBox("prison-win-head", 4.7, 0.08, 0.42, -2.1, 2.35, 10.175, steelTealMat);

  // Ceiling slab + steel roof rafters + institutional fluorescent light strips
  ctx.addStaticBox("prison-ceiling", mainW + 0.6, 0.2, mainD + 0.6, 0, ceilY + 0.1, 0, ceilMat);
  for (const bz of [-6.0, 0.0, 6.0]) {
    ctx.addStaticBox(
      `prison-beam-${String(bz)}`,
      mainW,
      0.24,
      0.22,
      0,
      ceilY - 0.12,
      bz,
      ceilBeamMat,
    );
  }
  const fluorPositions: readonly (readonly [number, number])[] = [
    [-6.0, -5.5],
    [2.0, -5.5],
    [8.0, -5.5],
    [-6.0, 1.0],
    [2.0, 1.0],
    [8.0, 1.0],
    [-4.0, 7.2],
    [6.0, 7.2],
  ];
  for (let i = 0; i < fluorPositions.length; i += 1) {
    const fp = fluorPositions[i];
    if (!fp) continue;
    ctx.addStaticBox(
      `prison-fluor-box-${String(i)}`,
      2.6,
      0.09,
      0.42,
      fp[0],
      ceilY - 0.06,
      fp[1],
      steelTealMat,
    );
    ctx.addStaticBox(
      `prison-fluor-glow-${String(i)}`,
      2.45,
      0.05,
      0.34,
      fp[0],
      ceilY - 0.12,
      fp[1],
      fluorMat,
    );
  }

  // ---- 3. 6 Bolted Steel Cafeteria Tables (cafeteria-table.glb) ----
  for (const t of PRISON_TABLE_CENTERS) {
    ctx.addStaticPropSlot(t.id, "cafeteria-table", t.x, 0, t.z, 0, (p) => {
      const top = CreateBox(`${t.id}-fb-top`, { width: 1.75, height: 0.07, depth: 1.25 }, scene);
      top.parent = p;
      top.position.y = 0.765;
      top.material = tableTopFallbackMat;
      top.isPickable = false;
      ctx.trackMesh(top);
      const ped = CreateBox(`${t.id}-fb-ped`, { width: 0.26, height: 0.73, depth: 0.26 }, scene);
      ped.parent = p;
      ped.position.y = 0.365;
      ped.material = steelTealMat;
      ped.isPickable = false;
      ctx.trackMesh(ped);
      for (const sx of [-0.55, 0.55]) {
        for (const sz of [-0.72, 0.72]) {
          const stool = CreateBox(
            `${t.id}-fb-st-${String(sx)}-${String(sz)}`,
            { width: 0.34, height: 0.06, depth: 0.34 },
            scene,
          );
          stool.parent = p;
          stool.position.set(sx, 0.46, sz);
          stool.material = tableTopFallbackMat;
          stool.isPickable = false;
          ctx.trackMesh(stool);
        }
      }
    });
  }

  // ---- 4. SE Weight Room Benches & Squat Rack (pttr_ref_07.jpg bottom-right!) ----
  const buildWeightBench = (id: string, cx: number, cz: number): void => {
    ctx.addStaticBox(`${id}-pad`, 1.76, 0.1, 0.86, cx, 0.47, cz, benchPadMat);
    ctx.addStaticBox(`${id}-frame`, 1.48, 0.08, 0.52, cx, 0.38, cz, stainlessMat);
    ctx.addStaticBox(`${id}-leg-l`, 0.1, 0.38, 0.68, cx - 0.66, 0.19, cz, stainlessMat);
    ctx.addStaticBox(`${id}-leg-r`, 0.1, 0.38, 0.68, cx + 0.66, 0.19, cz, stainlessMat);
  };
  buildWeightBench("prison-bench-1", 6.3, -6.95);
  buildWeightBench("prison-bench-2", 6.3, -3.75);

  // Industrial Squat Rack + Loaded Barbell (X: 8.1..9.1, Z: -6.4..-4.4, H: 2.2)
  for (const rz of [-6.32, -4.48]) {
    ctx.addStaticBox(
      `prison-rack-post-f-${String(rz)}`,
      0.1,
      2.2,
      0.1,
      8.18,
      1.1,
      rz,
      stainlessMat,
    );
    ctx.addStaticBox(
      `prison-rack-post-b-${String(rz)}`,
      0.1,
      2.2,
      0.1,
      9.02,
      1.1,
      rz,
      stainlessMat,
    );
    ctx.addStaticBox(`prison-rack-base-${String(rz)}`, 0.96, 0.1, 0.1, 8.6, 0.05, rz, steelTealMat);
    ctx.addStaticBox(`prison-rack-top-${String(rz)}`, 0.96, 0.1, 0.1, 8.6, 2.15, rz, steelTealMat);
  }
  ctx.addStaticBox("prison-rack-cross-top", 0.1, 0.1, 1.94, 9.02, 2.15, -5.4, steelTealMat);
  ctx.addStaticBox("prison-rack-barbell", 0.05, 0.05, 2.35, 8.18, 1.38, -5.4, chromeMat);
  for (const pz of [-6.45, -6.34, -4.46, -4.35]) {
    ctx.addStaticBox(
      `prison-rack-plate-${String(pz)}`,
      0.42,
      0.42,
      0.06,
      8.18,
      1.38,
      pz,
      ironPlateMat,
    );
  }

  // ---- 5. North Terracotta Serving Counter + Sneeze Guard + Chrome Tray Rail ----
  ctx.addStaticBox("prison-serving-body", 5.74, 0.97, 0.84, -2.3, 0.485, 8.25, terracottaMat);
  ctx.addStaticBox("prison-serving-top", 5.84, 0.08, 0.94, -2.3, 1.01, 8.25, stainlessMat);
  // Recessed steam tray pans
  for (const sx of [-4.2, -3.0, -1.8, -0.6]) {
    ctx.addStaticBox(
      `prison-steam-well-${String(sx)}`,
      0.88,
      0.04,
      0.52,
      sx,
      1.055,
      8.28,
      chromeMat,
    );
  }
  // Translucent sneeze guard glass + chrome posts
  ctx.addStaticBox("prison-sneeze-front", 5.6, 0.42, 0.03, -2.3, 1.26, 7.86, sneezeGlassMat);
  ctx.addStaticBox("prison-sneeze-top", 5.6, 0.03, 0.44, -2.3, 1.47, 8.08, sneezeGlassMat);
  for (const gx of [-5.05, -2.3, 0.45]) {
    ctx.addStaticBox(
      `prison-sneeze-post-${String(gx)}`,
      0.04,
      0.44,
      0.04,
      gx,
      1.26,
      7.86,
      chromeMat,
    );
  }
  // Chrome tray rail in front of counter (visible in pttr_ref_07.jpg!)
  ctx.addStaticBox("prison-tray-rail-bar", 5.4, 0.05, 0.05, -2.3, 0.78, 7.56, chromeMat);
  for (const rx of [-4.8, -2.3, 0.2]) {
    ctx.addStaticBox(
      `prison-tray-rail-leg-${String(rx)}`,
      0.05,
      0.78,
      0.05,
      rx,
      0.39,
      7.56,
      chromeMat,
    );
  }

  // ---- 6. West Cellblock Bars (X: -13.0..-11.2, Z: -8.6..6.4, Y: 0..3.15) ----
  const cellDivZs: readonly number[] = [-8.6, -4.85, -1.1, 2.65, 6.4];
  for (let i = 0; i < cellDivZs.length; i += 1) {
    const dz = cellDivZs[i];
    if (dz === undefined) continue;
    ctx.addStaticBox(
      `prison-cell-div-${String(i)}`,
      1.8,
      3.15,
      0.16,
      -12.1,
      1.575,
      dz,
      cellConcreteMat,
    );
  }
  // Simple steel prison bunks inside the 4 recessed West cells
  for (let i = 0; i < 4; i += 1) {
    const cz = -8.6 + (i + 0.5) * 3.75;
    ctx.addStaticBox(
      `prison-cell-bunk-${String(i)}`,
      0.85,
      0.12,
      1.9,
      -12.45,
      0.62,
      cz,
      cellConcreteMat,
    );
  }
  // Horizontal top & mid steel bar rails at X = -11.2
  ctx.addStaticBox("prison-cell-hbar-top", 0.08, 0.1, 15.0, -11.2, 3.08, -1.1, cellBarMat);
  ctx.addStaticBox("prison-cell-hbar-mid", 0.07, 0.08, 15.0, -11.2, 1.55, -1.1, cellBarMat);

  // Batch all vertical West cellblock steel bars + Solitary divider bars in 1 ThinInstance draw call!
  const barPositions: { readonly x: number; readonly z: number }[] = [];
  for (let bz = -8.45; bz <= 6.25; bz += 0.24) {
    barPositions.push({ x: -11.2, z: bz });
  }
  for (let bz = 11.72; bz <= 15.35; bz += 0.24) {
    barPositions.push({ x: 1.95, z: bz });
  }
  const cellBarProto = CreateBox(
    "prison-cell-bars-proto",
    { width: 0.055, height: 3.15, depth: 0.055 },
    scene,
  );
  cellBarProto.material = cellBarMat;
  cellBarProto.isPickable = false;
  const barBuf = new Float32Array(barPositions.length * 16);
  for (let i = 0; i < barPositions.length; i += 1) {
    const bp = barPositions[i];
    if (!bp) continue;
    Matrix.TranslationToRef(bp.x, 1.575, bp.z, SCRATCH_MATRIX);
    SCRATCH_MATRIX.copyToArray(barBuf, i * 16);
  }
  cellBarProto.thinInstanceSetBuffer("matrix", barBuf, 16, true);
  cellBarProto.freezeWorldMatrix();
  ctx.trackMesh(cellBarProto);

  // ---- 7. U-Shaped Elevated Guard Catwalk (Y = 3.2m) + Industrial Steel Stairs (pttr_ref_07.jpg!) ----
  const deckThick = 0.24;
  const deckY = mezzY - deckThick * 0.5;
  // West catwalk (X: -13.0..-10.2, Z: -8.6..10.0)
  ctx.addStaticBox("prison-catwalk-w", 2.8, deckThick, 18.6, -11.6, deckY, 0.7, steelTealMat);
  ctx.addStaticBox(
    "prison-catwalk-w-top",
    2.7,
    0.03,
    18.5,
    -11.6,
    mezzY - 0.015,
    0.7,
    steelTreadMat,
  );
  // North catwalk (X: -10.2..10.2, Z: 7.4..10.0)
  ctx.addStaticBox("prison-catwalk-n", 20.4, deckThick, 2.6, 0.0, deckY, 8.7, steelTealMat);
  ctx.addStaticBox("prison-catwalk-n-top", 20.3, 0.03, 2.5, 0.0, mezzY - 0.015, 8.7, steelTreadMat);
  // East catwalk (X: 10.2..13.0, Z: -8.6..10.0)
  ctx.addStaticBox("prison-catwalk-e", 2.8, deckThick, 18.6, 11.6, deckY, 0.7, steelTealMat);
  ctx.addStaticBox(
    "prison-catwalk-e-top",
    2.7,
    0.03,
    18.5,
    11.6,
    mezzY - 0.015,
    0.7,
    steelTreadMat,
  );
  // West stair top landing (X: -10.2..-8.6, Z: 6.2..7.4)
  ctx.addStaticBox("prison-stair-landing", 1.6, deckThick, 1.2, -9.4, deckY, 6.8, steelTealMat);

  // 10 Dark-Teal Steel Support Pillars (matching PRISON_LEVEL colliders!)
  for (let i = 0; i < PRISON_CATWALK_PILLARS.length; i += 1) {
    const p = PRISON_CATWALK_PILLARS[i];
    if (!p) continue;
    ctx.addStaticBox(
      `prison-pillar-${String(i)}`,
      0.26,
      mezzY,
      0.26,
      p.x,
      mezzY * 0.5,
      p.z,
      steelTealMat,
    );
  }

  // Industrial 3-Bar Horizontal Steel Catwalk Railings (pttr_ref_07.jpg top-right & top-left!)
  const addPrisonRail = (id: string, x0: number, z0: number, x1: number, z1: number): void => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const cx = (x0 + x1) * 0.5;
    const cz = (z0 + z1) * 0.5;
    const alongX = Math.abs(dx) >= Math.abs(dz);
    const w = alongX ? len : 0.06;
    const d = alongX ? 0.06 : len;
    ctx.addStaticBox(`${id}-top`, w, 0.065, d, cx, mezzY + railH - 0.03, cz, steelTealMat);
    ctx.addStaticBox(`${id}-mid1`, w, 0.045, d, cx, mezzY + railH * 0.65, cz, steelTealMat);
    ctx.addStaticBox(`${id}-mid2`, w, 0.045, d, cx, mezzY + railH * 0.32, cz, steelTealMat);
    const posts = Math.max(2, Math.round(len / 1.9) + 1);
    for (let i = 0; i < posts; i += 1) {
      const t = i / (posts - 1);
      ctx.addStaticBox(
        `${id}-p-${String(i)}`,
        0.075,
        railH,
        0.075,
        x0 + dx * t,
        mezzY + railH * 0.5,
        z0 + dz * t,
        steelTealMat,
      );
    }
  };

  addPrisonRail("prison-rail-wi", -10.2, -8.6, -10.2, 6.2);
  addPrisonRail("prison-rail-ws", -12.9, -8.6, -10.2, -8.6);
  addPrisonRail("prison-rail-le", -8.6, 6.2, -8.6, 7.4);
  addPrisonRail("prison-rail-ns", -8.6, 7.4, 10.2, 7.4);
  addPrisonRail("prison-rail-ei", 10.2, -8.6, 10.2, 7.4);
  addPrisonRail("prison-rail-es", 10.2, -8.6, 12.9, -8.6);

  // West Industrial Steel Stairs (X: -10.2..-8.6, Z: 1.4..6.2, climbing North to Y = 3.2)
  const stepCount = 14;
  const stairRun = 4.8;
  const stairW = 1.6;
  const stairMidX = -9.4;
  const stepDepthZ = stairRun / stepCount;
  const stepRiseY = mezzY / stepCount;
  for (let s = 0; s < stepCount; s += 1) {
    const sz = 1.4 + (s + 0.5) * stepDepthZ;
    const sy = (s + 1) * stepRiseY;
    ctx.addStaticBox(
      `prison-stair-tread-${String(s)}`,
      stairW,
      0.07,
      stepDepthZ + 0.03,
      stairMidX,
      sy - 0.035,
      sz,
      steelTreadMat,
    );
  }
  const strLen = Math.hypot(stairRun, mezzY);
  const strPitch = Math.atan2(mezzY, stairRun);
  for (const sx of [-10.16, -8.64]) {
    ctx.addStaticBox(
      `prison-stair-str-${String(sx)}`,
      0.09,
      0.24,
      strLen,
      sx,
      mezzY * 0.5 - 0.06,
      3.8,
      steelTealMat,
      -strPitch,
      0,
      0,
    );
  }
  // 3-bar sloped industrial handrail on East side of stairs (X = -8.64, matching pttr_ref_07.jpg top-left!)
  for (const ry of [0.94, 0.62, 0.32]) {
    ctx.addStaticBox(
      `prison-stair-rail-${String(ry)}`,
      0.06,
      0.055,
      strLen + 0.14,
      -8.64,
      mezzY * 0.5 + ry,
      3.8,
      steelTealMat,
      -strPitch,
      0,
      0,
    );
  }
  for (const frac of [0.05, 0.35, 0.65, 0.95]) {
    const pz = 1.4 + stairRun * frac;
    const py = mezzY * frac;
    ctx.addStaticBox(
      `prison-stair-post-${String(frac)}`,
      0.07,
      0.96,
      0.07,
      -8.64,
      py + 0.48,
      pz,
      steelTealMat,
    );
  }
  // Under-stair enclosure (matches prison-stairs-under-base collider X: -10.2..-8.6, Z: 4.2..7.4, H: 1.25)
  ctx.addStaticBox("prison-stairs-under", 1.6, 1.25, 3.2, -9.4, 0.625, 5.8, steelTealMat);

  // ---- 8. North Kitchen & Solitary Wing (X: -5.5..5.5, Z: 10.0..15.5, Y: 0..3.25) ----
  const backW = 11.0;
  const backD = 5.5;
  const backCz = 12.75;
  const backH = 3.25;
  ctx.addStaticBox(
    "prison-back-floor",
    backW + 0.4,
    0.14,
    backD + 0.4,
    0,
    -0.07,
    backCz,
    kitchenFloorMat,
  );
  ctx.addStaticBox(
    "prison-back-ceil",
    backW + 0.4,
    0.18,
    backD + 0.4,
    0,
    backH + 0.09,
    backCz,
    ceilMat,
  );
  ctx.addStaticBox(
    "prison-back-wall-n",
    backW + 0.6,
    backH + 0.2,
    0.35,
    0,
    backH * 0.5,
    15.675,
    kitchenWallMat,
  );
  ctx.addStaticBox(
    "prison-back-wall-w",
    0.35,
    backH + 0.2,
    backD + 0.6,
    -5.675,
    backH * 0.5,
    backCz,
    kitchenWallMat,
  );
  ctx.addStaticBox(
    "prison-back-wall-e",
    0.35,
    backH + 0.2,
    backD + 0.6,
    5.675,
    backH * 0.5,
    backCz,
    kitchenWallMat,
  );

  // Kitchen/Solitary doorway trim (X: 0.8..3.4, Z: 10.0)
  ctx.addStaticBox("prison-door-jamb-l", 0.12, 2.7, 0.38, 0.8, 1.35, 10.17, steelTealMat);
  ctx.addStaticBox("prison-door-jamb-r", 0.12, 2.7, 0.38, 3.4, 1.35, 10.17, steelTealMat);
  ctx.addStaticBox("prison-door-head", 2.72, 0.14, 0.4, 2.1, 2.7, 10.17, steelTealMat);

  // Kitchen fluorescent tubes
  ctx.addStaticBox("prison-back-fluor-1", 1.8, 0.06, 0.35, -2.4, backH - 0.04, 12.6, fluorMat);
  ctx.addStaticBox("prison-back-fluor-2", 1.8, 0.06, 0.35, 3.4, backH - 0.04, 13.4, fluorMat);

  // West Kitchen stainless prep counter (X: -5.5..-4.2, Z: 10.6..14.4, Y = 0.96)
  ctx.addStaticBox("prison-kitchen-base", 1.24, 0.88, 3.74, -4.85, 0.44, 12.5, steelTealMat);
  ctx.addStaticBox("prison-kitchen-top", 1.32, 0.08, 3.82, -4.85, 0.92, 12.5, stainlessMat);
  // North kitchen storage shelves (visible through the pass-through window!)
  for (const sy of [0.65, 1.35, 2.05]) {
    ctx.addStaticBox(
      `prison-kitchen-shelf-${String(sy)}`,
      4.6,
      0.07,
      0.6,
      -1.6,
      sy,
      15.18,
      stainlessMat,
    );
  }

  // Solitary Holding Cell top/mid rails & concrete bench for Boss Iron Jaw (East side X: 1.95..5.5, Z: 11.6..15.5)
  ctx.addStaticBox("prison-solitary-hbar-top", 0.08, 0.1, 3.9, 1.95, 3.08, 13.55, cellBarMat);
  ctx.addStaticBox("prison-solitary-hbar-mid", 0.07, 0.08, 3.9, 1.95, 1.55, 13.55, cellBarMat);
  ctx.addStaticBox("prison-solitary-header", 3.55, 0.42, 0.16, 3.72, 2.96, 11.6, steelTealMat);
  ctx.addStaticBox("prison-solitary-bench", 0.85, 0.48, 2.2, 5.02, 0.24, 13.6, cellConcreteMat);

  // Institutional Wall Signage
  ctx.buildSignPanel(
    "prison-sign-cellblock",
    "CELLBLOCK 94",
    "#F5C518",
    "#253438",
    0.0,
    5.45,
    9.9,
    0,
    3.8,
    0.86,
    alertAmberMat,
    "#1E262A",
    false,
  );
  ctx.buildSignPanel(
    "prison-sign-restricted",
    "KEEP BEHIND LINE",
    "#F5C518",
    "#D92329",
    12.88,
    4.95,
    -1.2,
    Math.PI * 0.5,
    3.8,
    0.8,
    alertAmberMat,
    "#1B1E22",
    false,
  );
}

// ============================================================================
// Factory Entry Point
// ============================================================================

export function buildLevelEnvironment(
  level: LevelDefinition,
  scene: Scene,
  catalog: BarModelCatalog,
): LevelEnvironmentInstance {
  const ctx = new LevelBuilderContext(level.id, scene, catalog);

  if (level.id === "disco") {
    buildDiscoEnvironment(ctx);
  } else if (level.id === "prison") {
    buildPrisonEnvironment(ctx);
  } else {
    buildBikerBarEnvironment(ctx);
  }

  ctx.finalizeStaticGeometry();
  ctx.upgradeCompiledModels(catalog);
  return ctx;
}
