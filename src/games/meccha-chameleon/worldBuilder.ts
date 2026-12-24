import "@babylonjs/core/Meshes/instancedMesh";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import type { MecchaModelCatalog } from "./modelCatalog.ts";
import {
  createProceduralRoomTexture,
  roughnessToSpecularParams,
  type RoomTextureStyle,
} from "./paintTexture.ts";
import { getStageDefinition } from "./stages.ts";
import type {
  AabbBox,
  MecchaModelId,
  PatternStampId,
  StageDefinition,
  StageId,
  StagePropPlacement,
} from "./types.ts";

export interface SurfacePickMeta {
  readonly colorHex: string;
  readonly secondaryHex?: string;
  readonly roughness: number;
  readonly pattern: PatternStampId;
  readonly label: string;
}

interface MeshSurfaceMetadata {
  readonly surfaceMeta?: SurfacePickMeta;
}

/** Extracts `SurfacePickMeta` from any picked world mesh or returns `null`. */
export function readSurfacePickMeta(mesh: AbstractMesh | null | undefined): SurfacePickMeta | null {
  if (!mesh || !mesh.metadata || typeof mesh.metadata !== "object") {
    return null;
  }
  const meta = (mesh.metadata as MeshSurfaceMetadata).surfaceMeta;
  return meta ?? null;
}

/** Colliders whose visible geometry is replaced by a compiled `.glb` prop when models finish loading. */
const PROP_BACKED_COLLIDER_MODELS: Readonly<Record<string, MecchaModelId>> = {
  "mansion-piano-block": "grand-piano",
  "mansion-column-nw": "fluted-column",
  "mansion-column-ne": "fluted-column",
  "mansion-column-sw": "fluted-column",
  "mansion-column-se": "fluted-column",
  "barn-hay-stack-west": "hay-bale",
  "barn-hay-stack-east": "hay-bale",
  "barn-hay-south-west": "hay-bale",
  "barn-cow-pad-west": "studio-cow",
  "barn-cow-pad-east": "studio-cow",
  "backrooms-column-nw": "fluted-column",
  "backrooms-column-ne": "fluted-column",
  "backrooms-column-sw": "fluted-column",
  "backrooms-column-se": "fluted-column",
};

interface MaterialOptions {
  readonly textureStyle?: RoomTextureStyle;
  readonly secondaryHex?: string;
  readonly tileScale?: number;
  readonly maxSimultaneousLights?: number;
  readonly emissiveHex?: string;
  readonly disableLighting?: boolean;
  readonly backFaceCulling?: boolean;
}

function tagPickableSurface(mesh: AbstractMesh, meta: SurfacePickMeta): void {
  mesh.isPickable = true;
  mesh.metadata = { surfaceMeta: meta };
}

function freezeMesh(mesh: AbstractMesh): void {
  mesh.computeWorldMatrix(true);
  mesh.freezeWorldMatrix();
}

export class MecchaWorldBuilder {
  private readonly scene: Scene;
  private readonly catalog: MecchaModelCatalog;

  private readonly ambientLight: HemisphericLight;
  private readonly keyLight: DirectionalLight;
  private readonly accentLight: PointLight;

  private stageRoot: TransformNode | null = null;
  private readonly meshes: AbstractMesh[] = [];
  private readonly materials: StandardMaterial[] = [];
  private readonly materialCache = new Map<string, StandardMaterial>();
  private readonly boxPrototypeCache = new Map<string, Mesh>();
  private readonly textures: DynamicTexture[] = [];
  private readonly propInstances: ModelInstance[] = [];
  private readonly fallbackPropMeshes: Mesh[] = [];
  private readonly fallbackPropMaterials: StandardMaterial[] = [];

  private activeStageId: StageId | null = null;
  private builtWorldRevision = -1;
  private attachedModelsReady = false;
  private disposed = false;

  constructor(scene: Scene, catalog: MecchaModelCatalog) {
    this.scene = scene;
    this.catalog = catalog;

    // Strictly 3 active lights max per stage (ambient + directional key + warm/cool accent)
    this.ambientLight = new HemisphericLight("meccha-hemi", new Vector3(0, 1, 0), scene);
    this.ambientLight.intensity = 0.85;

    this.keyLight = new DirectionalLight("meccha-key", new Vector3(-0.35, -0.88, 0.32), scene);
    this.keyLight.position.set(6, 10, -5);
    this.keyLight.intensity = 0.78;

    this.accentLight = new PointLight("meccha-accent", new Vector3(0, 4.3, 0), scene);
    this.accentLight.intensity = 0.55;
    this.accentLight.range = 24;
  }

  getActiveStageId(): StageId | null {
    return this.activeStageId;
  }

  getActiveLightCount(): number {
    let count = 0;
    if (this.ambientLight.isEnabled() && this.ambientLight.intensity > 0) count += 1;
    if (this.keyLight.isEnabled() && this.keyLight.intensity > 0) count += 1;
    if (this.accentLight.isEnabled() && this.accentLight.intensity > 0) count += 1;
    return count;
  }

  getPropInstanceCount(): number {
    return this.propInstances.length;
  }

  /**
   * Synchronizes the 3D room environment with the simulation's active stage and `worldRevision`.
   * Rebuilds cleanly on stage/reset changes and attaches compiled `.glb` props once ready.
   */
  syncStage(stageId: StageId, worldRevision: number): void {
    if (this.disposed) {
      return;
    }

    const needsRebuild =
      this.activeStageId !== stageId || this.builtWorldRevision !== worldRevision;
    if (needsRebuild) {
      this.rebuildStage(stageId, worldRevision);
      return;
    }

    if (!this.attachedModelsReady && this.catalog.areModelsReady()) {
      this.attachCompiledProps(getStageDefinition(stageId));
    }
  }

  private rebuildStage(stageId: StageId, worldRevision: number): void {
    this.clearStageGeometry();

    const stage = getStageDefinition(stageId);
    this.activeStageId = stageId;
    this.builtWorldRevision = worldRevision;
    this.attachedModelsReady = false;

    const clearCol = Color3.FromHexString(stage.clearColorHex);
    this.scene.clearColor = new Color4(clearCol.r, clearCol.g, clearCol.b, 1);

    // Tune the 3 stage lights
    const amb = Color3.FromHexString(stage.ambientHex);
    this.ambientLight.diffuse.copyFrom(amb);
    this.ambientLight.groundColor.set(amb.r * 0.52, amb.g * 0.52, amb.b * 0.52);
    this.ambientLight.intensity =
      stageId === "backrooms-lounge" ? 0.94 : stageId === "barn-studio" ? 0.9 : 0.88;

    const key = Color3.FromHexString(stage.keyLightHex);
    this.keyLight.diffuse.copyFrom(key);
    this.keyLight.specular.set(key.r * 0.85, key.g * 0.85, key.b * 0.85);
    this.keyLight.intensity = stageId === "barn-studio" ? 0.84 : 0.82;

    const acc = Color3.FromHexString(stage.accentLightHex);
    this.accentLight.diffuse.copyFrom(acc);
    this.accentLight.position.set(
      stage.accentLightPos.x,
      stage.accentLightPos.y,
      stage.accentLightPos.z,
    );
    this.accentLight.intensity = stageId === "party-mansion" ? 0.52 : 0.42;

    this.stageRoot = new TransformNode(`stage-${stageId}-root`, this.scene);

    // 1. Floor, Perimeter Walls, Ceiling
    this.buildRoomShell(stage);

    // 2. Stage-specific architectural decor & collider geometry
    this.buildCollidersAndArchitecture(stage);
    if (stageId === "party-mansion") {
      this.buildPartyMansionDetails(stage);
    } else if (stageId === "barn-studio") {
      this.buildBarnStudioDetails(stage);
    } else {
      this.buildBackroomsDetails(stage);
    }

    // 3. Attach compiled .glb props (or placeholders until ready)
    this.attachCompiledProps(stage);
  }

  private createMaterialInstance(
    name: string,
    colorHex: string,
    roughness: number,
    options?: MaterialOptions,
  ): { readonly mat: StandardMaterial; readonly tex: DynamicTexture | null } {
    const mat = new StandardMaterial(name, this.scene);
    mat.maxSimultaneousLights = options?.maxSimultaneousLights ?? 3;
    if (options?.backFaceCulling === false) {
      mat.backFaceCulling = false;
    }

    if (options?.disableLighting) {
      mat.disableLighting = true;
      mat.diffuseColor = Color3.Black();
      mat.specularColor = Color3.Black();
      mat.emissiveColor = Color3.FromHexString(options.emissiveHex ?? colorHex);
      mat.freeze();
      return { mat, tex: null };
    }

    const spec = roughnessToSpecularParams(roughness);
    mat.specularPower = spec.specularPower;
    mat.specularColor = new Color3(
      spec.specularIntensity * 0.65,
      spec.specularIntensity * 0.65,
      spec.specularIntensity * 0.65,
    );

    if (options?.emissiveHex) {
      mat.emissiveColor = Color3.FromHexString(options.emissiveHex);
    }

    const tex =
      options?.textureStyle !== undefined
        ? createProceduralRoomTexture(
            this.scene,
            `${name}-tex`,
            options.textureStyle,
            colorHex,
            options.secondaryHex,
            options.tileScale ?? 1,
          )
        : null;

    if (tex) {
      mat.diffuseTexture = tex;
      mat.diffuseColor = Color3.White();
    } else {
      mat.diffuseColor = Color3.FromHexString(colorHex);
    }

    return { mat, tex };
  }

  private makeMaterial(
    name: string,
    colorHex: string,
    roughness: number,
    options?: MaterialOptions,
  ): StandardMaterial {
    const normalizedColor = colorHex.toUpperCase();
    const normalizedSecondary = (options?.secondaryHex ?? "").toUpperCase();
    const normalizedEmissive = (options?.emissiveHex ?? "").toUpperCase();
    const disableLighting = options?.disableLighting === true;
    const backFaceCulling = options?.backFaceCulling !== false;
    const maxLights = options?.maxSimultaneousLights ?? 3;
    const textureStyle = options?.textureStyle ?? "";
    const tileScale = options?.tileScale ?? 1;
    const cacheKey = disableLighting
      ? `unlit|${normalizedEmissive || normalizedColor}|bfc:${backFaceCulling ? "1" : "0"}`
      : `lit|${normalizedColor}|r:${roughness.toFixed(4)}|tx:${textureStyle}|s:${normalizedSecondary}|ts:${String(tileScale)}|l:${String(maxLights)}|e:${normalizedEmissive}|bfc:${backFaceCulling ? "1" : "0"}`;

    const cached = this.materialCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const { mat, tex } = this.createMaterialInstance(name, colorHex, roughness, options);
    if (tex) {
      this.textures.push(tex);
    }
    this.materials.push(mat);
    this.materialCache.set(cacheKey, mat);
    return mat;
  }

  private createInstancedBox(
    name: string,
    width: number,
    height: number,
    depth: number,
    material: StandardMaterial,
  ): AbstractMesh {
    const key = `${width.toFixed(4)}|${height.toFixed(4)}|${depth.toFixed(4)}|${material.name}`;
    const proto = this.boxPrototypeCache.get(key);
    if (proto) {
      return proto.createInstance(name);
    }
    const mesh = CreateBox(name, { width, height, depth }, this.scene);
    mesh.material = material;
    this.boxPrototypeCache.set(key, mesh);
    return mesh;
  }

  private registerMesh<T extends AbstractMesh>(mesh: T, meta?: SurfacePickMeta): T {
    if (this.stageRoot) {
      mesh.parent = this.stageRoot;
    }
    if (meta) {
      tagPickableSurface(mesh, meta);
    } else {
      mesh.isPickable = false;
    }
    freezeMesh(mesh);
    this.meshes.push(mesh);
    return mesh;
  }

  private buildRoomShell(stage: StageDefinition): void {
    const w = stage.arenaHalfW * 2;
    const d = stage.arenaHalfD * 2;
    const h = stage.ceilingY;

    const floorStyle: RoomTextureStyle =
      stage.id === "party-mansion"
        ? "marble-diamond"
        : stage.id === "barn-studio"
          ? "barn-turf"
          : "backrooms-carpet";
    const floorMat = this.makeMaterial(
      `${stage.id}-floor-mat`,
      stage.floorHex,
      stage.floorRoughness,
      {
        textureStyle: floorStyle,
        secondaryHex: stage.floorSecondaryHex,
        tileScale: stage.id === "barn-studio" ? 4 : 6,
        maxSimultaneousLights: 3,
      },
    );
    const floor = CreateGround(
      `${stage.id}-floor`,
      { width: w, height: d, subdivisions: 1 },
      this.scene,
    );
    floor.material = floorMat;
    this.registerMesh(floor, {
      colorHex: stage.floorHex,
      secondaryHex: stage.floorSecondaryHex,
      roughness: stage.floorRoughness,
      pattern: stage.floorPattern,
      label: `${stage.name} Floor`,
    });

    const wallStyle: RoomTextureStyle =
      stage.id === "party-mansion"
        ? "walnut-panel"
        : stage.id === "barn-studio"
          ? "barn-sky"
          : "backrooms-damask";
    const wallMat = this.makeMaterial(`${stage.id}-wall-mat`, stage.wallHex, stage.wallRoughness, {
      textureStyle: wallStyle,
      secondaryHex: stage.wallSecondaryHex,
      tileScale: stage.id === "barn-studio" ? 2 : 5,
      maxSimultaneousLights: 2,
    });
    const wallMeta: SurfacePickMeta = {
      colorHex: stage.wallHex,
      secondaryHex: stage.wallSecondaryHex,
      roughness: stage.wallRoughness,
      pattern: stage.wallPattern,
      label: `${stage.name} Wall`,
    };

    // North (+Z), South (-Z), East (+X), West (-X) perimeter walls
    const wallThick = 0.25;
    const north = CreateBox(
      `${stage.id}-wall-n`,
      { width: w + 0.5, height: h, depth: wallThick },
      this.scene,
    );
    north.position.set(0, h * 0.5, stage.arenaHalfD + wallThick * 0.5);
    north.material = wallMat;
    this.registerMesh(north, wallMeta);

    const south = CreateBox(
      `${stage.id}-wall-s`,
      { width: w + 0.5, height: h, depth: wallThick },
      this.scene,
    );
    south.position.set(0, h * 0.5, -stage.arenaHalfD - wallThick * 0.5);
    south.material = wallMat;
    this.registerMesh(south, wallMeta);

    const east = CreateBox(
      `${stage.id}-wall-e`,
      { width: wallThick, height: h, depth: d + 0.5 },
      this.scene,
    );
    east.position.set(stage.arenaHalfW + wallThick * 0.5, h * 0.5, 0);
    east.material = wallMat;
    this.registerMesh(east, wallMeta);

    const west = CreateBox(
      `${stage.id}-wall-w`,
      { width: wallThick, height: h, depth: d + 0.5 },
      this.scene,
    );
    west.position.set(-stage.arenaHalfW - wallThick * 0.5, h * 0.5, 0);
    west.material = wallMat;
    this.registerMesh(west, wallMeta);

    // Ceiling
    const ceilingHex =
      stage.id === "party-mansion" ? "#F2ECE0" : stage.id === "barn-studio" ? "#2B302C" : "#DED9B8";
    const ceilingMat = this.makeMaterial(`${stage.id}-ceiling-mat`, ceilingHex, 0.88, {
      maxSimultaneousLights: 2,
    });
    const ceiling = CreateBox(
      `${stage.id}-ceiling`,
      { width: w + 0.6, height: 0.2, depth: d + 0.6 },
      this.scene,
    );
    ceiling.position.set(0, h + 0.1, 0);
    ceiling.material = ceilingMat;
    this.registerMesh(ceiling);
  }

  private buildCollidersAndArchitecture(stage: StageDefinition): void {
    for (const box of stage.colliders) {
      if (PROP_BACKED_COLLIDER_MODELS[box.id] !== undefined) {
        continue;
      }

      const meta: SurfacePickMeta = {
        colorHex: box.colorHex,
        ...(box.secondaryHex !== undefined ? { secondaryHex: box.secondaryHex } : {}),
        roughness: box.roughness,
        pattern: box.pattern,
        label: box.surfaceLabel,
      };

      if (box.id === "mansion-staircase") {
        this.buildGrandStaircase(box, meta);
      } else if (box.id === "mansion-damask-gallery-wall") {
        this.buildDamaskGalleryWall(box, meta);
      } else if (box.id === "mansion-laundry-shelf") {
        this.buildLaundryStack(box, meta);
      } else if (box.id === "mansion-banquet-west" || box.id === "mansion-banquet-east") {
        this.buildBanquetTable(box, meta);
      } else if (box.id === "barn-red-facade") {
        this.buildRedBarnFacade(box, meta);
      } else if (box.id === "barn-fence-west" || box.id === "barn-fence-east") {
        this.buildWhitePaddockFence(box, meta);
      } else if (box.id === "barn-hotair-prop") {
        this.buildHotAirBalloonProp(box, meta);
      } else if (box.id.startsWith("backrooms-partition")) {
        this.buildBackroomsPartition(box, meta);
      } else if (box.id.startsWith("backrooms-dresser")) {
        this.buildOakDresser(box, meta);
      } else {
        this.buildGenericColliderBox(box, meta);
      }
    }
  }

  private buildGenericColliderBox(box: AabbBox, meta: SurfacePickMeta): void {
    const w = box.maxX - box.minX;
    const h = box.maxY - box.minY;
    const d = box.maxZ - box.minZ;
    const style: RoomTextureStyle = box.id === "mansion-brick-alcove-wall" ? "brick" : box.pattern;
    const mat = this.makeMaterial(`${box.id}-mat`, box.colorHex, box.roughness, {
      textureStyle: style,
      ...(box.secondaryHex !== undefined ? { secondaryHex: box.secondaryHex } : {}),
      tileScale: Math.max(1, Math.round(Math.max(w, d) * 0.6)),
      maxSimultaneousLights: 3,
    });
    const mesh = CreateBox(`${box.id}-mesh`, { width: w, height: h, depth: d }, this.scene);
    mesh.position.set(
      (box.minX + box.maxX) * 0.5,
      (box.minY + box.maxY) * 0.5,
      (box.minZ + box.maxZ) * 0.5,
    );
    mesh.material = mat;
    this.registerMesh(mesh, meta);
  }

  private buildGrandStaircase(box: AabbBox, meta: SurfacePickMeta): void {
    const w = box.maxX - box.minX;
    const h = box.maxY - box.minY;
    const d = box.maxZ - box.minZ;
    const cx = (box.minX + box.maxX) * 0.5;
    const steps = 6;
    const stepH = h / steps;
    const stepD = d / steps;

    const woodMat = this.makeMaterial("mansion-stair-wood-mat", "#4A2616", 0.52, {
      textureStyle: "wood",
      secondaryHex: "#2F150A",
      tileScale: 2,
      maxSimultaneousLights: 3,
    });
    const carpetMat = this.makeMaterial("mansion-stair-carpet-mat", box.colorHex, box.roughness, {
      maxSimultaneousLights: 3,
    });

    for (let i = 0; i < steps; i += 1) {
      const sh = stepH * (i + 1);
      const sz = box.minZ + stepD * (i + 0.5);
      const riser = CreateBox(
        `mansion-stair-${String(i)}`,
        { width: w, height: sh, depth: stepD + 0.02 },
        this.scene,
      );
      riser.position.set(cx, sh * 0.5, sz);
      riser.material = woodMat;
      this.registerMesh(riser, meta);

      const runner = this.createInstancedBox(
        `mansion-stair-runner-${String(i)}`,
        w * 0.56,
        0.04,
        stepD + 0.02,
        carpetMat,
      );
      runner.position.set(cx, sh + 0.015, sz);
      this.registerMesh(runner, meta);
    }

    // Side banister posts
    const postOffsets: readonly number[] = [box.minX + 0.16, box.maxX - 0.16];
    for (let i = 0; i < postOffsets.length; i += 1) {
      const px = postOffsets[i] ?? 0;
      const post = this.createInstancedBox(
        `mansion-stair-post-${String(i)}`,
        0.2,
        1.05,
        0.2,
        woodMat,
      );
      post.position.set(px, 0.52, box.minZ + 0.18);
      this.registerMesh(post, meta);
    }
  }

  private buildDamaskGalleryWall(box: AabbBox, meta: SurfacePickMeta): void {
    const w = box.maxX - box.minX;
    const h = box.maxY - box.minY;
    const d = box.maxZ - box.minZ;
    const cx = (box.minX + box.maxX) * 0.5;
    const cz = (box.minZ + box.maxZ) * 0.5;

    // Lower walnut wainscoting (0..1.05m) matching Ref #08
    const wainscotH = 1.05;
    const wainscotMat = this.makeMaterial("mansion-damask-wainscot", "#3E1E10", 0.48, {
      textureStyle: "walnut-panel",
      secondaryHex: "#261108",
      tileScale: 3,
      maxSimultaneousLights: 3,
    });
    const wainscot = CreateBox(
      "mansion-damask-base",
      { width: w + 0.04, height: wainscotH, depth: d },
      this.scene,
    );
    wainscot.position.set(cx, wainscotH * 0.5, cz);
    wainscot.material = wainscotMat;
    this.registerMesh(wainscot, {
      colorHex: "#3E1E10",
      roughness: 0.48,
      pattern: "wood",
      label: "Walnut Wainscoting",
    });

    // Upper lush green baroque damask wallpaper (1.05..4.8m) matching Ref #01 & #08
    const upperH = h - wainscotH;
    const damaskMat = this.makeMaterial("mansion-damask-upper", box.colorHex, box.roughness, {
      textureStyle: "damask-green",
      secondaryHex: box.secondaryHex ?? "#2A3B10",
      tileScale: 3,
      maxSimultaneousLights: 3,
    });
    const upper = CreateBox(
      "mansion-damask-wall",
      { width: w, height: upperH, depth: d },
      this.scene,
    );
    upper.position.set(cx, wainscotH + upperH * 0.5, cz);
    upper.material = damaskMat;
    this.registerMesh(upper, meta);

    // Warm brass wall sconce glow accent on the damask gallery (Ref #08)
    const sconceMat = this.makeMaterial("mansion-sconce-glow", "#FFF1C4", 0.2, {
      disableLighting: true,
      emissiveHex: "#FFF1C4",
    });
    const sconceZList: readonly number[] = [-1.0, 1.8, 4.7];
    let sconceProto: Mesh | null = null;
    for (let i = 0; i < sconceZList.length; i += 1) {
      const sz = sconceZList[i] ?? 0;
      let shade: AbstractMesh;
      if (!sconceProto) {
        sconceProto = CreateCylinder(
          `mansion-sconce-${String(i)}`,
          { height: 0.28, diameterTop: 0.14, diameterBottom: 0.22, tessellation: 10 },
          this.scene,
        );
        sconceProto.material = sconceMat;
        shade = sconceProto;
      } else {
        shade = sconceProto.createInstance(`mansion-sconce-${String(i)}`);
      }
      shade.position.set(box.minX - 0.14, 2.85, sz);
      this.registerMesh(shade);
    }
  }

  private buildLaundryStack(box: AabbBox, meta: SurfacePickMeta): void {
    const w = box.maxX - box.minX;
    const h = box.maxY - box.minY;
    const d = box.maxZ - box.minZ;
    const cx = (box.minX + box.maxX) * 0.5;
    const cz = (box.minZ + box.maxZ) * 0.5;

    const shelfMat = this.makeMaterial("mansion-laundry-wood", "#6E4A2C", 0.68, {
      textureStyle: "wood",
      secondaryHex: "#4B301B",
      maxSimultaneousLights: 2,
    });
    const base = CreateBox(
      "mansion-laundry-base",
      { width: w, height: h * 0.55, depth: d },
      this.scene,
    );
    base.position.set(cx, h * 0.275, cz);
    base.material = shelfMat;
    this.registerMesh(base, meta);

    // Folded blue & gold striped laundry towels stacked neatly on top
    const towelMat = this.makeMaterial("mansion-laundry-towels", box.colorHex, box.roughness, {
      textureStyle: "stripes",
      secondaryHex: box.secondaryHex ?? "#C99A2E",
      tileScale: 2,
      maxSimultaneousLights: 3,
    });
    const stack1 = CreateBox(
      "mansion-laundry-stack-1",
      { width: w * 0.88, height: h * 0.26, depth: d * 0.88 },
      this.scene,
    );
    stack1.position.set(cx, h * 0.68, cz);
    stack1.material = towelMat;
    this.registerMesh(stack1, meta);

    const stack2 = CreateBox(
      "mansion-laundry-stack-2",
      { width: w * 0.72, height: h * 0.2, depth: d * 0.72 },
      this.scene,
    );
    stack2.position.set(cx + 0.04, h * 0.9, cz - 0.04);
    stack2.material = towelMat;
    this.registerMesh(stack2, meta);
  }

  private buildBanquetTable(box: AabbBox, meta: SurfacePickMeta): void {
    const w = box.maxX - box.minX;
    const h = box.maxY - box.minY;
    const d = box.maxZ - box.minZ;
    const cx = (box.minX + box.maxX) * 0.5;
    const cz = (box.minZ + box.maxZ) * 0.5;

    const clothMat = this.makeMaterial(`${box.id}-cloth`, box.colorHex, box.roughness, {
      maxSimultaneousLights: 3,
    });
    // Draped tablecloth skirt + tabletop
    const top = CreateBox(`${box.id}-top`, { width: w, height: 0.14, depth: d }, this.scene);
    top.position.set(cx, h - 0.07, cz);
    top.material = clothMat;
    this.registerMesh(top, meta);

    const skirt = CreateBox(
      `${box.id}-skirt`,
      { width: w - 0.08, height: h - 0.14, depth: d - 0.08 },
      this.scene,
    );
    skirt.position.set(cx, (h - 0.14) * 0.5, cz);
    skirt.material = clothMat;
    this.registerMesh(skirt, meta);
  }

  private buildRedBarnFacade(box: AabbBox, meta: SurfacePickMeta): void {
    const w = box.maxX - box.minX;
    const h = box.maxY - box.minY;
    const d = box.maxZ - box.minZ;
    const cx = (box.minX + box.maxX) * 0.5;
    const cy = (box.minY + box.maxY) * 0.5;
    const cz = (box.minZ + box.maxZ) * 0.5;

    const redMat = this.makeMaterial("barn-facade-red", box.colorHex, box.roughness, {
      textureStyle: "barn-wood",
      secondaryHex: box.secondaryHex ?? "#EDEFF2",
      tileScale: 3,
      maxSimultaneousLights: 3,
    });
    const facade = CreateBox("barn-facade-main", { width: w, height: h, depth: d }, this.scene);
    facade.position.set(cx, cy, cz);
    facade.material = redMat;
    this.registerMesh(facade, meta);

    // White barn door trim & iconic X-braces facing into the studio (-Z, Ref #02)
    const trimMat = this.makeMaterial("barn-facade-trim", "#EDEFF2", 0.72, {
      maxSimultaneousLights: 2,
    });
    const doorZ = box.minZ - 0.05;
    const doorCenters: readonly number[] = [-1.7, 1.7];
    for (let i = 0; i < doorCenters.length; i += 1) {
      const dx = doorCenters[i] ?? 0;
      const frameTop = this.createInstancedBox(
        `barn-trim-top-${String(i)}`,
        2.4,
        0.16,
        0.08,
        trimMat,
      );
      frameTop.position.set(dx, 2.7, doorZ);
      this.registerMesh(frameTop, meta);

      const braceA = this.createInstancedBox(
        `barn-trim-xa-${String(i)}`,
        2.75,
        0.14,
        0.08,
        trimMat,
      );
      braceA.position.set(dx, 1.4, doorZ);
      braceA.rotation.z = 0.72;
      this.registerMesh(braceA, meta);

      const braceB = this.createInstancedBox(
        `barn-trim-xb-${String(i)}`,
        2.75,
        0.14,
        0.08,
        trimMat,
      );
      braceB.position.set(dx, 1.4, doorZ);
      braceB.rotation.z = -0.72;
      this.registerMesh(braceB, meta);
    }
  }

  private buildWhitePaddockFence(box: AabbBox, meta: SurfacePickMeta): void {
    const w = box.maxX - box.minX;
    const h = box.maxY - box.minY;
    const cx = (box.minX + box.maxX) * 0.5;
    const cz = (box.minZ + box.maxZ) * 0.5;

    const fenceMat = this.makeMaterial(`${box.id}-mat`, box.colorHex, box.roughness, {
      maxSimultaneousLights: 2,
    });

    const posts = 4;
    for (let i = 0; i < posts; i += 1) {
      const px = box.minX + (w * i) / (posts - 1);
      const post = this.createInstancedBox(`${box.id}-post-${String(i)}`, 0.12, h, 0.12, fenceMat);
      post.position.set(px, h * 0.5, cz);
      this.registerMesh(post, meta);
    }

    const railHeights: readonly number[] = [h * 0.36, h * 0.76];
    for (let i = 0; i < railHeights.length; i += 1) {
      const ry = railHeights[i] ?? 0.5;
      const rail = this.createInstancedBox(`${box.id}-rail-${String(i)}`, w, 0.1, 0.06, fenceMat);
      rail.position.set(cx, ry, cz);
      this.registerMesh(rail, meta);
    }
  }

  private buildHotAirBalloonProp(box: AabbBox, meta: SurfacePickMeta): void {
    const cx = (box.minX + box.maxX) * 0.5;
    const cz = (box.minZ + box.maxZ) * 0.5;

    const basketMat = this.makeMaterial("barn-hotair-basket-mat", "#9B6D3C", 0.85, {
      textureStyle: "wood",
      secondaryHex: "#6F4922",
      maxSimultaneousLights: 2,
    });
    const basket = CreateBox(
      "barn-hotair-basket",
      { width: 0.92, height: 0.68, depth: 0.92 },
      this.scene,
    );
    basket.position.set(cx, 0.34, cz);
    basket.material = basketMat;
    this.registerMesh(basket, meta);

    // Striped navy-and-white balloon envelope floating above basket (Ref #02)
    const envelopeMat = this.makeMaterial("barn-hotair-env-mat", box.colorHex, box.roughness, {
      textureStyle: "stripes",
      secondaryHex: box.secondaryHex ?? "#EDEFF2",
      tileScale: 2,
      maxSimultaneousLights: 3,
    });
    const envelope = CreateSphere(
      "barn-hotair-envelope",
      { diameter: 2.35, segments: 14 },
      this.scene,
    );
    envelope.position.set(cx, 2.35, cz);
    envelope.scaling.set(1, 1.12, 1);
    envelope.material = envelopeMat;
    this.registerMesh(envelope, meta);
  }

  private buildBackroomsPartition(box: AabbBox, meta: SurfacePickMeta): void {
    const w = box.maxX - box.minX;
    const h = box.maxY - box.minY;
    const d = box.maxZ - box.minZ;
    const cx = (box.minX + box.maxX) * 0.5;
    const cz = (box.minZ + box.maxZ) * 0.5;

    const wallMat = this.makeMaterial(`${box.id}-mat`, box.colorHex, box.roughness, {
      textureStyle: "backrooms-damask",
      secondaryHex: box.secondaryHex ?? "#8A863C",
      tileScale: Math.max(2, Math.round(Math.max(w, d) * 0.5)),
      maxSimultaneousLights: 2,
    });
    const wall = CreateBox(`${box.id}-body`, { width: w, height: h, depth: d }, this.scene);
    wall.position.set(cx, h * 0.5, cz);
    wall.material = wallMat;
    this.registerMesh(wall, meta);

    // Baseboard trim
    const trimMat = this.makeMaterial(`${box.id}-trim`, "#6E5232", 0.62, {
      maxSimultaneousLights: 2,
    });
    const base = CreateBox(
      `${box.id}-baseboard`,
      { width: w + 0.04, height: 0.18, depth: d + 0.04 },
      this.scene,
    );
    base.position.set(cx, 0.09, cz);
    base.material = trimMat;
    this.registerMesh(base, meta);
  }

  private buildOakDresser(box: AabbBox, meta: SurfacePickMeta): void {
    const w = box.maxX - box.minX;
    const h = box.maxY - box.minY;
    const d = box.maxZ - box.minZ;
    const cx = (box.minX + box.maxX) * 0.5;
    const cz = (box.minZ + box.maxZ) * 0.5;

    const oakMat = this.makeMaterial(`${box.id}-oak`, box.colorHex, box.roughness, {
      textureStyle: "wood",
      secondaryHex: box.secondaryHex ?? "#735430",
      tileScale: 2,
      maxSimultaneousLights: 3,
    });
    const body = CreateBox(`${box.id}-body`, { width: w, height: h - 0.06, depth: d }, this.scene);
    body.position.set(cx, (h - 0.06) * 0.5, cz);
    body.material = oakMat;
    this.registerMesh(body, meta);

    // Overhanging wood top cap
    const top = CreateBox(
      `${box.id}-top`,
      { width: w + 0.08, height: 0.08, depth: d + 0.08 },
      this.scene,
    );
    top.position.set(cx, h - 0.04, cz);
    top.material = oakMat;
    this.registerMesh(top, meta);
  }

  private buildPartyMansionDetails(stage: StageDefinition): void {
    // 1. Black-and-white checkerboard floor zone in the east damask gallery (Ref #08)
    const checkerMat = this.makeMaterial("mansion-checker-zone", "#EDEFF2", 0.35, {
      textureStyle: "checker",
      secondaryHex: "#18181D",
      tileScale: 5,
      maxSimultaneousLights: 3,
    });
    const checker = CreateGround(
      "mansion-checker-floor",
      { width: 5.8, height: 8.4, subdivisions: 1 },
      this.scene,
    );
    checker.position.set(7.5, 0.012, 1.8);
    checker.material = checkerMat;
    this.registerMesh(checker, {
      colorHex: "#EDEFF2",
      secondaryHex: "#18181D",
      roughness: 0.35,
      pattern: "checker",
      label: "Checkerboard Ballroom Floor",
    });

    // 2. Warm rust rug under the Grand Piano (Ref #07)
    const rugMat = this.makeMaterial("mansion-piano-rug-mat", "#8A4624", 0.88, {
      textureStyle: "damask-green",
      secondaryHex: "#5C2816",
      tileScale: 2,
      maxSimultaneousLights: 2,
    });
    const rug = CreateGround(
      "mansion-piano-rug",
      { width: 4.2, height: 4.0, subdivisions: 1 },
      this.scene,
    );
    rug.position.set(-5.5, 0.012, 3.5);
    rug.material = rugMat;
    this.registerMesh(rug, {
      colorHex: "#8A4624",
      secondaryHex: "#5C2816",
      roughness: 0.88,
      pattern: "stripes",
      label: "Grand Piano Rug",
    });

    // 3. Coffered dark walnut ceiling beams (Ref #07)
    const beamMat = this.makeMaterial("mansion-beam-mat", "#3A1C0F", 0.56, {
      maxSimultaneousLights: 2,
    });
    const beamXs: readonly number[] = [-6, 0, 6];
    for (let i = 0; i < beamXs.length; i += 1) {
      const bx = beamXs[i] ?? 0;
      const beam = this.createInstancedBox(
        `mansion-beam-x-${String(i)}`,
        0.32,
        0.28,
        stage.arenaHalfD * 2,
        beamMat,
      );
      beam.position.set(bx, stage.ceilingY - 0.14, 0);
      this.registerMesh(beam);
    }
    const beamZs: readonly number[] = [-4.5, 1.5, 6.5];
    for (let i = 0; i < beamZs.length; i += 1) {
      const bz = beamZs[i] ?? 0;
      const beam = this.createInstancedBox(
        `mansion-beam-z-${String(i)}`,
        stage.arenaHalfW * 2,
        0.28,
        0.32,
        beamMat,
      );
      beam.position.set(0, stage.ceilingY - 0.14, bz);
      this.registerMesh(beam);
    }

    // 4. Festive overhead party bunting flags across the ballroom (Ref #07)
    const flagColors: readonly string[] = ["#3EFFD3", "#E821A5", "#E6EC1C", "#2B4FD9", "#D92B2B"];
    const flagMats = flagColors.map((hex, i) =>
      this.makeMaterial(`mansion-flag-${String(i)}`, hex, 0.4, {
        disableLighting: true,
        emissiveHex: hex,
        backFaceCulling: false,
      }),
    );
    const flagProtos: (Mesh | null)[] = flagMats.map(() => null);
    for (let i = 0; i < 12; i += 1) {
      const t = i / 11;
      const fx = -8.8 + t * 17.6;
      const sag = Math.sin(t * Math.PI) * 0.55;
      const colorIdx = i % flagMats.length;
      let flagProto = flagProtos[colorIdx] ?? null;
      let flag: AbstractMesh;
      if (!flagProto) {
        flagProto = CreatePlane(
          `mansion-bunting-${String(i)}`,
          { width: 0.46, height: 0.42 },
          this.scene,
        );
        flagProto.material = flagMats[colorIdx] ?? null;
        flagProtos[colorIdx] = flagProto;
        flag = flagProto;
      } else {
        flag = flagProto.createInstance(`mansion-bunting-${String(i)}`);
      }
      flag.position.set(fx, 4.45 - sag, -1.2);
      flag.rotation.z = Math.PI * 0.25;
      this.registerMesh(flag);
    }
  }

  private buildBarnStudioDetails(stage: StageDefinition): void {
    // 1. Glowing overhead studio softbox ceiling lights (disableLighting = true, Ref #02)
    const softboxMat = this.makeMaterial("barn-softbox-mat", "#FFFFFF", 0.1, {
      disableLighting: true,
      emissiveHex: "#FFFDF2",
    });
    const softboxCoords: readonly (readonly [number, number])[] = [
      [-6.5, -4.5],
      [0, -4.5],
      [6.5, -4.5],
      [-6.5, 3.0],
      [0, 3.0],
      [6.5, 3.0],
    ];
    for (let i = 0; i < softboxCoords.length; i += 1) {
      const pair = softboxCoords[i];
      if (!pair) continue;
      const panel = this.createInstancedBox(
        `barn-softbox-${String(i)}`,
        1.9,
        0.08,
        0.95,
        softboxMat,
      );
      panel.position.set(pair[0], stage.ceilingY - 0.06, pair[1]);
      this.registerMesh(panel);
    }

    // 2. Hanging fluffy white theatrical studio cloud puffs (Ref #02)
    const cloudMat = this.makeMaterial("barn-cloud-mat", "#F5F8FA", 0.92, {
      maxSimultaneousLights: 2,
      emissiveHex: "#3C4448",
    });
    const cloudCenters: readonly (readonly [number, number, number, number])[] = [
      [-1.4, 4.15, 2.2, 1.35],
      [0.1, 4.35, 1.8, 1.55],
      [1.6, 4.05, 2.5, 1.25],
      [0.4, 4.05, 3.2, 1.15],
      [-5.6, 4.25, -1.6, 1.25],
      [-4.5, 4.15, -1.1, 1.05],
    ];
    for (let i = 0; i < cloudCenters.length; i += 1) {
      const c = cloudCenters[i];
      if (!c) continue;
      const puff = CreateSphere(
        `barn-cloud-${String(i)}`,
        { diameter: c[3], segments: 10 },
        this.scene,
      );
      puff.position.set(c[0], c[1], c[2]);
      puff.scaling.set(1.2, 0.78, 1.05);
      puff.material = cloudMat;
      this.registerMesh(puff);
    }
  }

  private buildBackroomsDetails(stage: StageDefinition): void {
    // Glowing fluorescent drop-ceiling panel grid (disableLighting = true, Ref #04)
    const fluorMat = this.makeMaterial("backrooms-fluor-mat", "#FFFCE0", 0.1, {
      disableLighting: true,
      emissiveHex: "#FFFBE2",
    });
    const xs: readonly number[] = [-7.5, -2.5, 2.5, 7.5];
    const zs: readonly number[] = [-6.0, 0.0, 6.0];
    let idx = 0;
    for (const x of xs) {
      for (const z of zs) {
        const panel = this.createInstancedBox(
          `backrooms-fluor-${String(idx)}`,
          1.65,
          0.06,
          0.75,
          fluorMat,
        );
        panel.position.set(x, stage.ceilingY - 0.04, z);
        this.registerMesh(panel);
        idx += 1;
      }
    }
  }

  private attachCompiledProps(stage: StageDefinition): void {
    this.clearPropsOnly();

    const ready = this.catalog.areModelsReady();
    for (const prop of stage.props) {
      const meta: SurfacePickMeta = {
        colorHex: prop.colorHex,
        roughness: prop.roughness,
        pattern: "solid",
        label: prop.surfaceLabel,
      };

      const inst = ready
        ? this.catalog.instantiate(prop.modelId, {
            namePrefix: prop.id,
            freezeWorldMatrix: false,
          })
        : null;

      if (inst) {
        if (this.stageRoot) {
          inst.root.parent = this.stageRoot;
        }
        inst.root.position.set(prop.x, prop.y, prop.z);
        inst.root.rotation.set(0, prop.rotY, 0);
        inst.root.scaling.set(prop.scale, prop.scale, prop.scale);
        for (const mesh of inst.root.getChildMeshes(false)) {
          tagPickableSurface(mesh, meta);
        }
        inst.freeze();
        this.propInstances.push(inst);
      } else {
        this.createFallbackPropMesh(prop, meta);
      }
    }

    this.attachedModelsReady = ready;
  }

  private createFallbackPropMesh(prop: StagePropPlacement, meta: SurfacePickMeta): void {
    const spec = this.catalog.getAssetSpec(prop.modelId);
    const w = (spec?.bounds.width ?? 0.9) * prop.scale;
    const h = (spec?.bounds.height ?? 1.1) * prop.scale;
    const d = (spec?.bounds.depth ?? 0.9) * prop.scale;

    const { mat } = this.createMaterialInstance(
      `${prop.id}-fb-mat`,
      prop.colorHex,
      prop.roughness,
      { maxSimultaneousLights: 2 },
    );
    this.fallbackPropMaterials.push(mat);
    const mesh =
      prop.modelId === "balloon-cluster" || prop.modelId === "chandelier"
        ? CreateSphere(
            `${prop.id}-fb`,
            { diameter: Math.max(w, h) * 0.85, segments: 8 },
            this.scene,
          )
        : CreateBox(`${prop.id}-fb`, { width: w, height: h, depth: d }, this.scene);
    const yOffset = spec?.pivot === "center" ? 0 : h * 0.5;
    mesh.position.set(prop.x, prop.y + yOffset, prop.z);
    mesh.rotation.y = prop.rotY;
    mesh.material = mat;
    if (this.stageRoot) {
      mesh.parent = this.stageRoot;
    }
    tagPickableSurface(mesh, meta);
    freezeMesh(mesh);
    this.fallbackPropMeshes.push(mesh);
  }

  private clearPropsOnly(): void {
    for (const inst of this.propInstances) {
      inst.dispose();
    }
    this.propInstances.length = 0;

    for (const fb of this.fallbackPropMeshes) {
      fb.dispose();
    }
    this.fallbackPropMeshes.length = 0;

    for (const mat of this.fallbackPropMaterials) {
      mat.dispose();
    }
    this.fallbackPropMaterials.length = 0;
  }

  private clearStageGeometry(): void {
    this.clearPropsOnly();
    this.boxPrototypeCache.clear();
    this.materialCache.clear();

    for (let i = this.meshes.length - 1; i >= 0; i -= 1) {
      const mesh = this.meshes[i];
      if (mesh && !mesh.isDisposed()) {
        mesh.dispose();
      }
    }
    this.meshes.length = 0;

    for (const tex of this.textures) {
      tex.dispose();
    }
    this.textures.length = 0;

    for (const mat of this.materials) {
      mat.dispose();
    }
    this.materials.length = 0;

    if (this.stageRoot) {
      this.stageRoot.dispose();
      this.stageRoot = null;
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clearStageGeometry();
    this.ambientLight.dispose();
    this.keyLight.dispose();
    this.accentLight.dispose();
  }
}
