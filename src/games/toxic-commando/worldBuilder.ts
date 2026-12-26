import "@babylonjs/core/Meshes/instancedMesh";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import type { ToxicModelCatalog } from "./modelCatalog.ts";
import type { ToxicCommandoSimulation } from "./simulation.ts";
import type { BoxColliderDef, PropPlacementDef, WinchAnchorDef, WorldLayout } from "./types.ts";
import { createToxicWorldTextures, type ToxicWorldTexturePack } from "./worldTextures.ts";

interface PineRig {
  readonly prop: PropPlacementDef;
  readonly root: TransformNode;
  readonly fallbacks: AbstractMesh[];
  instance: ModelInstance | null;
  usingModel: boolean;
}

interface PylonRig {
  readonly anchor: WinchAnchorDef;
  readonly root: TransformNode;
  readonly beaconRing: InstancedMesh;
  readonly fallbacks: AbstractMesh[];
  instance: ModelInstance | null;
  usingModel: boolean;
}

interface NestRig {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly root: TransformNode;
  readonly aliveGroup: TransformNode;
  readonly craterMesh: Mesh;
  readonly coreGlow: Mesh;
  readonly fallbacks: AbstractMesh[];
  instance: ModelInstance | null;
  usingModel: boolean;
  lastDestroyed: boolean | null;
}

interface BarrelRig {
  readonly id: string;
  readonly root: TransformNode;
  readonly fallbacks: AbstractMesh[];
  instance: ModelInstance | null;
  usingModel: boolean;
  lastExploded: boolean | null;
}

interface CrateRig {
  readonly id: string;
  readonly root: TransformNode;
  readonly beaconRing: InstancedMesh;
  readonly fallbacks: AbstractMesh[];
  instance: ModelInstance | null;
  usingModel: boolean;
  lastAvailable: boolean | null;
}

interface TendrilArchRig {
  readonly prop: PropPlacementDef;
  readonly root: TransformNode;
  readonly fallbacks: AbstractMesh[];
  instance: ModelInstance | null;
  usingModel: boolean;
}

interface BlastGateRig {
  readonly root: TransformNode;
  readonly leftLeaf: TransformNode;
  readonly rightLeaf: TransformNode;
  readonly statusLamp: Mesh;
  readonly statusMat: StandardMaterial;
  readonly sparksNode: TransformNode;
  readonly baseX: number;
  readonly baseZ: number;
  readonly halfSpan: number;
  lastOpen: boolean | null;
}

interface ExtractionRig {
  readonly root: TransformNode;
  readonly ringMesh: Mesh;
  readonly ringMat: StandardMaterial;
  readonly beamMesh: Mesh;
  readonly flareMeshes: InstancedMesh[];
  lastVisible: boolean | null;
  lastInside: boolean | null;
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function freezeMesh(mesh: AbstractMesh): void {
  mesh.isPickable = false;
  mesh.computeWorldMatrix(true);
  mesh.freezeWorldMatrix();
}

function freezeNode(node: TransformNode): void {
  node.computeWorldMatrix(true);
  node.freezeWorldMatrix();
}

/**
 * Deterministically perturbs a mesh's vertices using pure position-based trig hashing
 * (so UV seam vertices move identically with zero cracks) and converts to flat-shaded unindexed facets.
 */
function sculptCraggyRockMesh(
  mesh: Mesh,
  ampXZ: number,
  ampY: number,
  seed: number,
  taperTop = 0,
): void {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
  if (positions) {
    const out = new Float32Array(positions.length);
    for (let i = 0; i < positions.length; i += 3) {
      const px = positions[i] ?? 0;
      const py = positions[i + 1] ?? 0;
      const pz = positions[i + 2] ?? 0;

      const h1 = Math.sin(px * 4.3 + py * 3.1 + pz * 5.2 + seed * 1.7);
      const h2 = Math.cos(px * 7.1 - py * 5.7 + pz * 3.9 + seed * 2.9);
      const h3 = Math.sin(px * 2.6 + py * 6.4 - pz * 4.1 + seed * 4.3);

      const radialScale = taperTop > 0 ? Math.max(0.28, 1 - Math.max(0, py + 0.5) * taperTop) : 1;
      const dx = (h1 * 0.6 + h2 * 0.4) * ampXZ;
      const dz = (h2 * 0.55 - h3 * 0.45) * ampXZ;
      const dy = (h3 * 0.65 + h1 * 0.35) * ampY;

      out[i] = px * radialScale + dx;
      out[i + 1] = py + dy;
      out[i + 2] = pz * radialScale + dz;
    }
    mesh.setVerticesData(VertexBuffer.PositionKind, out);
  }
  mesh.convertToFlatShadedMesh();
}

export interface ToxicWorldRendererOptions {
  readonly deferBuild?: boolean;
  readonly textures?: ToxicWorldTexturePack;
  readonly skipHeavyBumps?: boolean;
}

export class ToxicWorldRenderer {
  private readonly scene: Scene;
  private readonly layout: WorldLayout;
  private readonly catalog: ToxicModelCatalog;
  private textures: ToxicWorldTexturePack | null = null;

  // Strictly <= 4 lights total (fxPointLight stays disabled when idle)
  private readonly ambientLight: HemisphericLight;
  private readonly moonLight: DirectionalLight;
  private readonly headlightGlowLight: PointLight;
  private readonly fxPointLight: PointLight;

  private readonly worldRoot: TransformNode;
  private readonly ownedMeshes: AbstractMesh[] = [];
  private readonly ownedNodes: TransformNode[] = [];
  private readonly ownedMaterials: StandardMaterial[] = [];

  private readonly pineFallbackProtos: Mesh[] = [];
  private readonly pineFallbackMaterials: StandardMaterial[] = [];
  private readonly pylonFallbackProtos: Mesh[] = [];
  private readonly pylonFallbackMaterials: StandardMaterial[] = [];
  private readonly nestFallbackMaterials: StandardMaterial[] = [];
  private readonly barrelFallbackProtos: Mesh[] = [];
  private readonly barrelFallbackMaterials: StandardMaterial[] = [];
  private readonly crateFallbackProtos: Mesh[] = [];
  private readonly crateFallbackMaterials: StandardMaterial[] = [];
  private readonly tendrilArchFallbackMaterials: StandardMaterial[] = [];

  private readonly pineRigs: PineRig[] = [];
  private readonly pylonRigs: PylonRig[] = [];
  private readonly nestRigs: NestRig[] = [];
  private readonly barrelRigs: BarrelRig[] = [];
  private readonly crateRigs: CrateRig[] = [];
  private readonly tendrilArchRigs: TendrilArchRig[] = [];
  private blastGate: BlastGateRig | null = null;
  private extraction: ExtractionRig | null = null;

  private readonly fxColorExplosion = Color3.FromHexString("#FF7A14");
  private readonly fxColorEmp = Color3.FromHexString("#3DE8FF");
  private readonly fxColorMuzzle = Color3.FromHexString("#FFBC42");
  private readonly gateLockedColor = Color3.FromHexString("#FF2E2E");
  private readonly gateOpenColor = Color3.FromHexString("#32D94E");
  private readonly extractInsideColor = Color3.FromHexString("#3DE8FF");
  private readonly extractOutsideColor = Color3.FromHexString("#F59E20");

  private lastWorldRevision = -1;
  private built = false;
  private disposed = false;

  constructor(
    scene: Scene,
    layout: WorldLayout,
    catalog: ToxicModelCatalog,
    options?: ToxicWorldRendererOptions,
  ) {
    this.scene = scene;
    this.layout = layout;
    this.catalog = catalog;

    // Cold overcast Pacific Northwest twilight mist & clearColor (Refs 03/05/08 silhouettes)
    scene.clearColor = new Color4(0.09, 0.14, 0.2, 1);
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = 0.0102;
    scene.fogColor = new Color3(0.18, 0.26, 0.34);

    // 4-light maximum budget
    this.ambientLight = new HemisphericLight("toxic-hemi", new Vector3(0, 1, 0), scene);
    this.ambientLight.diffuse = Color3.FromHexString("#7DA6C8");
    this.ambientLight.groundColor = Color3.FromHexString("#20242A");
    this.ambientLight.specular = Color3.FromHexString("#54728C");
    this.ambientLight.intensity = 0.74;

    this.moonLight = new DirectionalLight("toxic-moon", new Vector3(-0.42, -0.78, 0.46), scene);
    this.moonLight.diffuse = Color3.FromHexString("#B8DCFA");
    this.moonLight.specular = Color3.FromHexString("#D8EEFF");
    this.moonLight.intensity = 1.04;

    this.headlightGlowLight = new PointLight(
      "toxic-maverick-headlights",
      new Vector3(layout.maverickSpawn.x, 1.4, layout.maverickSpawn.z + 3.6),
      scene,
    );
    this.headlightGlowLight.diffuse = Color3.FromHexString("#EAF5FF");
    this.headlightGlowLight.specular = Color3.FromHexString("#E0F2FF");
    this.headlightGlowLight.intensity = 1.5;
    this.headlightGlowLight.range = 34;

    this.fxPointLight = new PointLight("toxic-fx-flash", new Vector3(0, 2, 0), scene);
    this.fxPointLight.diffuse = this.fxColorMuzzle.clone();
    this.fxPointLight.intensity = 0;
    this.fxPointLight.range = 18;
    this.fxPointLight.setEnabled(false);

    this.worldRoot = new TransformNode("toxic-world-root", scene);
    this.ownedNodes.push(this.worldRoot);

    if (options?.deferBuild !== true) {
      const textures =
        options?.textures ??
        createToxicWorldTextures(
          scene,
          options?.skipHeavyBumps !== undefined
            ? { skipHeavyBumps: options.skipHeavyBumps }
            : undefined,
        );
      this.buildWithTextures(textures);
    }
  }

  buildWithTextures(textures: ToxicWorldTexturePack): void {
    if (this.disposed) {
      textures.dispose();
      return;
    }
    if (this.built) {
      return;
    }

    this.textures = textures;
    this.buildSkyAndTerrain();
    this.buildMudZonesAndPads();
    this.buildPerimeterCliffs();
    this.buildStaticColliders();
    this.buildPropsAndPylons();
    this.buildMarshFoliageAndScatter();
    this.blastGate = this.buildBlastGate();
    this.buildNests();
    this.buildBarrels();
    this.buildCrates();
    this.extraction = this.buildExtractionBeacon();
    this.built = true;

    this.rebuildFromModels();
  }

  getActiveLightCount(): number {
    let count = 0;
    if (this.ambientLight.isEnabled() && this.ambientLight.intensity > 0) count += 1;
    if (this.moonLight.isEnabled() && this.moonLight.intensity > 0) count += 1;
    if (this.headlightGlowLight.isEnabled() && this.headlightGlowLight.intensity > 0) count += 1;
    if (this.fxPointLight.isEnabled() && this.fxPointLight.intensity > 0) count += 1;
    return count;
  }

  private makeLitMat(
    name: string,
    diffuseHex: string,
    options: {
      readonly specular?: number;
      readonly specularHex?: string;
      readonly specularPower?: number;
      readonly emissiveHex?: string;
      readonly diffuseTexture?: BaseTexture | null;
      readonly bumpTexture?: BaseTexture | null;
      readonly bumpLevel?: number;
      readonly textureTintHex?: string;
      readonly backFaceCulling?: boolean;
      readonly alphaCutOff?: number;
      readonly maxLights?: number;
      readonly alpha?: number;
      readonly freeze?: boolean;
      readonly bucket?: StandardMaterial[];
    } = {},
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    if (options.diffuseTexture) {
      mat.diffuseTexture = options.diffuseTexture;
      mat.diffuseColor = options.textureTintHex
        ? Color3.FromHexString(options.textureTintHex)
        : Color3.White();
      if (options.alphaCutOff !== undefined) {
        mat.useAlphaFromDiffuseTexture = true;
        mat.alphaCutOff = options.alphaCutOff;
      }
    } else {
      mat.diffuseColor = Color3.FromHexString(diffuseHex);
    }

    if (options.bumpTexture) {
      mat.bumpTexture = options.bumpTexture;
      if (options.bumpLevel !== undefined) {
        mat.bumpTexture.level = options.bumpLevel;
      }
    }

    if (options.specularHex) {
      mat.specularColor = Color3.FromHexString(options.specularHex);
    } else {
      const spec = options.specular ?? 0.14;
      mat.specularColor = new Color3(spec, spec, spec);
    }
    mat.specularPower = options.specularPower ?? 24;
    if (options.emissiveHex) {
      mat.emissiveColor = Color3.FromHexString(options.emissiveHex);
    }
    if (options.alpha !== undefined) {
      mat.alpha = options.alpha;
    }
    if (options.backFaceCulling !== undefined) {
      mat.backFaceCulling = options.backFaceCulling;
    }
    mat.maxSimultaneousLights = options.maxLights ?? 3;
    if (options.freeze !== false) {
      mat.freeze();
    }
    (options.bucket ?? this.ownedMaterials).push(mat);
    return mat;
  }

  private makeEmissiveMat(
    name: string,
    emissiveHex: string,
    options: {
      readonly emissiveTexture?: BaseTexture | null;
      readonly alpha?: number;
      readonly backFaceCulling?: boolean;
      readonly freeze?: boolean;
      readonly bucket?: StandardMaterial[];
    } = {},
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.disableLighting = true;
    if (options.emissiveTexture) {
      mat.emissiveTexture = options.emissiveTexture;
      mat.emissiveColor = Color3.White();
    } else {
      mat.emissiveColor = Color3.FromHexString(emissiveHex);
    }
    if (options.alpha !== undefined) {
      mat.alpha = options.alpha;
    }
    if (options.backFaceCulling !== undefined) {
      mat.backFaceCulling = options.backFaceCulling;
    }
    if (options.freeze !== false) {
      mat.freeze();
    }
    (options.bucket ?? this.ownedMaterials).push(mat);
    return mat;
  }

  /**
   * Builds a structural steel strut connecting `p1` to `p2` in `parent` local space.
   */
  private addStrut(
    name: string,
    p1: Vector3,
    p2: Vector3,
    thickness: number,
    mat: StandardMaterial,
    parent: TransformNode,
    freeze = true,
    bucket?: AbstractMesh[],
  ): Mesh {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const dz = p2.z - p1.z;
    const len = Math.max(0.05, Math.hypot(dx, dy, dz));
    const mesh = CreateBox(name, { width: thickness, height: thickness, depth: len }, this.scene);
    mesh.parent = parent;
    mesh.position.set((p1.x + p2.x) * 0.5, (p1.y + p2.y) * 0.5, (p1.z + p2.z) * 0.5);
    mesh.rotation.y = Math.atan2(dx, dz);
    mesh.rotation.x = -Math.atan2(dy, Math.hypot(dx, dz));
    mesh.material = mat;
    if (freeze) {
      freezeMesh(mesh);
    } else {
      mesh.isPickable = false;
    }
    (bucket ?? this.ownedMeshes).push(mesh);
    return mesh;
  }

  private mergeStaticGroup(name: string, meshes: Mesh[], material: StandardMaterial): void {
    if (meshes.length === 0) {
      return;
    }
    if (meshes.length === 1) {
      const single = meshes[0];
      if (single) {
        single.material = material;
        freezeMesh(single);
        this.ownedMeshes.push(single);
      }
      return;
    }
    for (const mesh of meshes) {
      mesh.computeWorldMatrix(true);
    }
    const merged = Mesh.MergeMeshes(meshes, true, true, undefined, false, false);
    if (merged) {
      merged.name = name;
      merged.parent = this.worldRoot;
      merged.material = material;
      freezeMesh(merged);
      this.ownedMeshes.push(merged);
    } else {
      for (const mesh of meshes) {
        mesh.material = material;
        freezeMesh(mesh);
        this.ownedMeshes.push(mesh);
      }
    }
  }

  private buildSkyAndTerrain(): void {
    // Inverted stormy twilight sky dome with multi-stop clouds, moon glow & distant horizon ridge
    const skyMat = this.makeEmissiveMat("toxic-sky-dome-mat", "#223244", {
      emissiveTexture: this.textures?.skyDiffuse ?? null,
      backFaceCulling: false,
    });
    const skyDome = CreateSphere("toxic-sky-dome", { diameter: 360, segments: 18 }, this.scene);
    skyDome.parent = this.worldRoot;
    skyDome.material = skyMat;
    skyDome.applyFog = false;
    freezeMesh(skyDome);
    this.ownedMeshes.push(skyDome);

    // Subtle misty atmospheric valley horizon veil framing distant cliff & conifer silhouettes
    const horizonMat = this.makeEmissiveMat("toxic-horizon-band-mat", "#3A546A", {
      alpha: 0.28,
      backFaceCulling: false,
    });
    const horizonBand = CreateCylinder(
      "toxic-horizon-band",
      { height: 22, diameter: 248, tessellation: 24, hasRings: false },
      this.scene,
    );
    horizonBand.parent = this.worldRoot;
    horizonBand.position.y = 9;
    horizonBand.material = horizonMat;
    horizonBand.applyFog = false;
    freezeMesh(horizonBand);
    this.ownedMeshes.push(horizonBand);

    // Unindexed frozen valley ground with procedural wet soil/gravel/moss texture & optional normal map
    const groundMat = this.makeLitMat("toxic-ground-mat", "#322921", {
      diffuseTexture: this.textures?.terrainDiffuse ?? null,
      bumpTexture: this.textures?.terrainBump ?? null,
      bumpLevel: 0.85,
      specularHex: "#4E616E",
      specularPower: 26,
      maxLights: 3,
    });
    const ground = CreateGround(
      "toxic-valley-ground",
      { width: 224, height: 224, subdivisions: 24, updatable: false },
      this.scene,
    );
    ground.convertToUnIndexedMesh();
    ground.parent = this.worldRoot;
    ground.material = groundMat;
    freezeMesh(ground);
    this.ownedMeshes.push(ground);
  }

  private buildMudZonesAndPads(): void {
    const concreteMat = this.makeLitMat("toxic-concrete-mat", "#46505C", {
      diffuseTexture: this.textures?.concreteDiffuse ?? null,
      specular: 0.18,
      specularPower: 28,
      maxLights: 3,
    });
    const roadMat = this.makeLitMat("toxic-road-mat", "#3A3129", {
      diffuseTexture: this.textures?.roadDiffuse ?? null,
      bumpTexture: this.textures?.roadBump ?? null,
      bumpLevel: 0.9,
      specularHex: "#556A78",
      specularPower: 36,
      maxLights: 3,
    });
    const stripeMat = this.makeLitMat("toxic-stripe-mat", "#D9A438", {
      diffuseTexture: this.textures?.gateHazardDiffuse ?? null,
      emissiveHex: "#362506",
      specular: 0.18,
      maxLights: 2,
    });

    // Zone 1 Outpost concrete pad
    const outpostPad = CreateBox(
      "outpost-concrete-pad",
      { width: 46, height: 0.06, depth: 38 },
      this.scene,
    );
    outpostPad.parent = this.worldRoot;
    outpostPad.position.set(-2, 0.01, -66);
    outpostPad.material = concreteMat;
    freezeMesh(outpostPad);
    this.ownedMeshes.push(outpostPad);

    // Outpost hazard bay stripes framing Maverick parking spot
    const stripeMeshes: Mesh[] = [];
    for (const sx of [-1, 1]) {
      const stripe = CreateBox(
        `outpost-bay-stripe-${String(sx)}`,
        { width: 0.36, height: 0.025, depth: 8.5 },
        this.scene,
      );
      stripe.parent = this.worldRoot;
      stripe.position.set(
        this.layout.maverickSpawn.x + sx * 2.4,
        0.042,
        this.layout.maverickSpawn.z,
      );
      stripe.rotation.y = this.layout.maverickSpawn.yaw;
      stripeMeshes.push(stripe);
    }

    // Northbound churned mud & gravel road spine connecting Outpost -> Blast Gate -> Drill Site -> Crater
    const roadSegments: readonly {
      readonly x: number;
      readonly z: number;
      readonly w: number;
      readonly d: number;
    }[] = [
      { x: 0, z: -26, w: 9.5, d: 42 },
      { x: 0, z: 12, w: 16, d: 34 },
      { x: 0, z: 46, w: 12, d: 36 },
    ];
    const roadMeshes: Mesh[] = [];
    for (let i = 0; i < roadSegments.length; i += 1) {
      const seg = roadSegments[i];
      if (!seg) continue;
      const road = CreateBox(
        `valley-road-${String(i)}`,
        { width: seg.w, height: 0.04, depth: seg.d },
        this.scene,
      );
      road.parent = this.worldRoot;
      road.position.set(seg.x, 0.012, seg.z);
      roadMeshes.push(road);
    }
    this.mergeStaticGroup("static-valley-roads", roadMeshes, roadMat);

    // Organic wet Pacific Northwest Toxic Mud Bogs (glossy dark oil-slicked mud + natural bank transitions)
    const mudBankMat = this.makeLitMat("toxic-mud-bank-mat", "#261E18", {
      diffuseTexture: this.textures?.mudBankDiffuse ?? null,
      specularHex: "#495C69",
      specularPower: 30,
      maxLights: 3,
    });
    const mudSludgeMat = this.makeLitMat("toxic-mud-sludge-mat", "#161B20", {
      diffuseTexture: this.textures?.mudSludgeDiffuse ?? null,
      bumpTexture: this.textures?.mudSludgeBump ?? null,
      bumpLevel: 1.0,
      specularHex: "#82ACC4",
      specularPower: 86,
      emissiveHex: "#081210",
      maxLights: 3,
    });
    const puddleMat = this.makeLitMat("toxic-mud-puddle-mat", "#18242C", {
      specularHex: "#A8D0E8",
      specularPower: 120,
      emissiveHex: "#0B161C",
      alpha: 0.56,
      maxLights: 3,
    });

    const mudBankMeshes: Mesh[] = [];
    const mudSludgeMeshes: Mesh[] = [];
    const mudPuddleMeshes: Mesh[] = [];

    const mudRng = createRng(9901);
    for (const zone of this.layout.mudZones) {
      // Soft wet churned mud-bank apron (replaces flat neon ring with grounded shoreline transition)
      const bank = CreateDisc(`mud-bank-${zone.id}`, { radius: 1, tessellation: 28 }, this.scene);
      bank.parent = this.worldRoot;
      bank.rotation.x = Math.PI * 0.5;
      bank.position.set(zone.x, 0.022, zone.z);
      bank.scaling.set(zone.radiusX * 1.08, zone.radiusZ * 1.08, 1);
      mudBankMeshes.push(bank);

      // Irregular secondary organic mud-bank spillout lobes so bogs break away from perfect ovals
      for (let lobe = 0; lobe < 3; lobe += 1) {
        const ang = (lobe / 3) * Math.PI * 2 + mudRng() * 0.7;
        const lobeMesh = CreateDisc(
          `mud-lobe-${zone.id}-${String(lobe)}`,
          { radius: 1, tessellation: 18 },
          this.scene,
        );
        lobeMesh.parent = this.worldRoot;
        lobeMesh.rotation.x = Math.PI * 0.5;
        lobeMesh.position.set(
          zone.x + Math.cos(ang) * zone.radiusX * 0.42,
          0.024 + lobe * 0.001,
          zone.z + Math.sin(ang) * zone.radiusZ * 0.42,
        );
        lobeMesh.scaling.set(
          zone.radiusX * (0.48 + mudRng() * 0.16),
          zone.radiusZ * (0.48 + mudRng() * 0.16),
          1,
        );
        mudBankMeshes.push(lobeMesh);
      }

      // Main glossy swirled toxic sludge basin
      const sludge = CreateDisc(
        `mud-sludge-${zone.id}`,
        { radius: 1, tessellation: 28 },
        this.scene,
      );
      sludge.parent = this.worldRoot;
      sludge.rotation.x = Math.PI * 0.5;
      sludge.position.set(zone.x, 0.036, zone.z);
      sludge.scaling.set(zone.radiusX * 0.96, zone.radiusZ * 0.96, 1);
      mudSludgeMeshes.push(sludge);

      // Glistening standing swamp water puddles catching cool moonlight reflections (Ref 08!)
      for (let p = 0; p < 3; p += 1) {
        const ang = (p / 3) * Math.PI * 2 + 0.5 + mudRng() * 0.6;
        const radFrac = 0.22 + mudRng() * 0.34;
        const puddle = CreateDisc(
          `mud-puddle-${zone.id}-${String(p)}`,
          { radius: 1, tessellation: 16 },
          this.scene,
        );
        puddle.parent = this.worldRoot;
        puddle.rotation.x = Math.PI * 0.5;
        puddle.position.set(
          zone.x + Math.cos(ang) * zone.radiusX * radFrac,
          0.044 + p * 0.001,
          zone.z + Math.sin(ang) * zone.radiusZ * radFrac,
        );
        puddle.scaling.set(
          zone.radiusX * (0.24 + mudRng() * 0.16),
          zone.radiusZ * (0.2 + mudRng() * 0.14),
          1,
        );
        mudPuddleMeshes.push(puddle);
      }
    }

    // Zone 4 Sludge Pit Crater basin & outer toxic ooze fissures (kept cleanly outside the helipad!)
    const craterBase = CreateDisc("sludge-pit-basin", { radius: 22, tessellation: 28 }, this.scene);
    craterBase.parent = this.worldRoot;
    craterBase.rotation.x = Math.PI * 0.5;
    craterBase.position.set(0, 0.026, 60);
    mudSludgeMeshes.push(craterBase);

    this.mergeStaticGroup("static-mud-banks", mudBankMeshes, mudBankMat);
    this.mergeStaticGroup("static-mud-sludge", mudSludgeMeshes, mudSludgeMat);
    this.mergeStaticGroup("static-mud-puddles", mudPuddleMeshes, puddleMat);

    const fissureMat = this.makeEmissiveMat("toxic-fissure-mat", "#36C952", { alpha: 0.54 });
    const fissureRimMat = this.makeLitMat("toxic-fissure-rim-mat", "#13171B", {
      specular: 0.25,
      maxLights: 2,
    });
    const ex = this.layout.extractionCenter.x;
    const ez = this.layout.extractionCenter.z;

    const fissureSpecs: readonly {
      readonly x: number;
      readonly z: number;
      readonly len: number;
      readonly yaw: number;
    }[] = [
      { x: -11.5, z: 54, len: 7.5, yaw: 0.45 },
      { x: 11.5, z: 54, len: 7.5, yaw: -0.45 },
      { x: -15.5, z: 62, len: 6.4, yaw: 1.15 },
      { x: 15.5, z: 62, len: 6.4, yaw: -1.15 },
      { x: -6.5, z: 48.5, len: 5.8, yaw: 0.2 },
      { x: 6.5, z: 48.5, len: 5.8, yaw: -0.2 },
    ];
    const fissureRimMeshes: Mesh[] = [];
    const fissureMeshes: Mesh[] = [];
    for (let i = 0; i < fissureSpecs.length; i += 1) {
      const f = fissureSpecs[i];
      if (!f) continue;
      // Dark charred rim + glowing toxic crack core
      const rim = CreateBox(
        `sludge-fissure-rim-${String(i)}`,
        { width: 0.68, height: 0.022, depth: f.len + 0.5 },
        this.scene,
      );
      rim.parent = this.worldRoot;
      rim.position.set(f.x, 0.034, f.z);
      rim.rotation.y = f.yaw;
      fissureRimMeshes.push(rim);

      const fissure = CreateBox(
        `sludge-fissure-${String(i)}`,
        { width: 0.26, height: 0.026, depth: f.len },
        this.scene,
      );
      fissure.parent = this.worldRoot;
      fissure.position.set(f.x, 0.04, f.z);
      fissure.rotation.y = f.yaw;
      fissureMeshes.push(fissure);
    }
    this.mergeStaticGroup("static-fissure-rims", fissureRimMeshes, fissureRimMat);
    this.mergeStaticGroup("static-fissures", fissureMeshes, fissureMat);

    // Extraction Helipad concrete disc with weathered painted yellow "H" & perimeter rings
    const helipadMat = this.makeLitMat("extraction-helipad-mat", "#46505C", {
      diffuseTexture: this.textures?.helipadDiffuse ?? null,
      specular: 0.16,
      specularPower: 26,
      maxLights: 3,
    });
    const helipad = CreateDisc(
      "extraction-helipad-pad",
      { radius: 11.5, tessellation: 32 },
      this.scene,
    );
    helipad.parent = this.worldRoot;
    helipad.rotation.x = Math.PI * 0.5;
    helipad.position.set(ex, 0.045, ez);
    helipad.material = helipadMat;
    freezeMesh(helipad);
    this.ownedMeshes.push(helipad);

    // Fallback painted "H" bars only when procedural canvas texture is unavailable (NullEngine)
    if (!this.textures?.helipadDiffuse) {
      const hBars: readonly {
        readonly ox: number;
        readonly oz: number;
        readonly w: number;
        readonly d: number;
      }[] = [
        { ox: -2.4, oz: 0, w: 0.9, d: 6.4 },
        { ox: 2.4, oz: 0, w: 0.9, d: 6.4 },
        { ox: 0, oz: 0, w: 4.8, d: 0.9 },
      ];
      for (let i = 0; i < hBars.length; i += 1) {
        const b = hBars[i];
        if (!b) continue;
        const bar = CreateBox(
          `helipad-h-${String(i)}`,
          { width: b.w, height: 0.025, depth: b.d },
          this.scene,
        );
        bar.parent = this.worldRoot;
        bar.position.set(ex + b.ox, 0.06, ez + b.oz);
        stripeMeshes.push(bar);
      }
    }
    this.mergeStaticGroup("static-pad-stripes", stripeMeshes, stripeMat);
  }

  private buildPerimeterCliffs(): void {
    // Distant perimeter crags omit bumpTexture to eliminate unnecessary fragment-shader tangent-space math
    const cliffMat = this.makeLitMat("toxic-cliff-mat", "#28323D", {
      diffuseTexture: this.textures?.cliffDiffuse ?? null,
      specularHex: "#4D6274",
      specularPower: 32,
      maxLights: 2,
    });

    // 3 distinct sculpted jagged Pacific Northwest basalt crag prototypes (zero boxy cubes!)
    const cragTallProto = CreateCylinder(
      "toxic-crag-tall-proto",
      { height: 1, diameterTop: 0.42, diameterBottom: 1.18, tessellation: 6, subdivisions: 2 },
      this.scene,
    );
    sculptCraggyRockMesh(cragTallProto, 0.14, 0.07, 1.3);
    cragTallProto.material = cliffMat;
    cragTallProto.isVisible = false;
    cragTallProto.isPickable = false;
    this.ownedMeshes.push(cragTallProto);

    const cragRidgeProto = CreateCylinder(
      "toxic-crag-ridge-proto",
      { height: 1, diameterTop: 0.68, diameterBottom: 1.32, tessellation: 7, subdivisions: 2 },
      this.scene,
    );
    sculptCraggyRockMesh(cragRidgeProto, 0.16, 0.08, 3.7);
    cragRidgeProto.material = cliffMat;
    cragRidgeProto.isVisible = false;
    cragRidgeProto.isPickable = false;
    this.ownedMeshes.push(cragRidgeProto);

    const cragSpireProto = CreateCylinder(
      "toxic-crag-spire-proto",
      { height: 1, diameterTop: 0.24, diameterBottom: 1.06, tessellation: 5, subdivisions: 2 },
      this.scene,
    );
    sculptCraggyRockMesh(cragSpireProto, 0.18, 0.09, 6.1);
    cragSpireProto.material = cliffMat;
    cragSpireProto.isVisible = false;
    cragSpireProto.isPickable = false;
    this.ownedMeshes.push(cragSpireProto);

    const cragProtos = [cragTallProto, cragRidgeProto, cragSpireProto];

    // Distant misty dark conifer silhouette prototype for valley skyline rim (Refs 04 & 05)
    const distantPineMat = this.makeLitMat("toxic-distant-pine-mat", "#182725", {
      specular: 0.04,
      maxLights: 1,
    });
    const dpLo = CreateCylinder(
      "dp-lo",
      { height: 5.8, diameterTop: 0.4, diameterBottom: 3.8, tessellation: 6 },
      this.scene,
    );
    dpLo.position.y = 3.2;
    dpLo.computeWorldMatrix(true);
    const dpHi = CreateCylinder(
      "dp-hi",
      { height: 4.8, diameterTop: 0.12, diameterBottom: 2.7, tessellation: 6 },
      this.scene,
    );
    dpHi.position.y = 6.6;
    dpHi.computeWorldMatrix(true);
    const distantPineProto =
      Mesh.MergeMeshes([dpLo, dpHi], true, true, undefined, false, false) ?? dpLo;
    distantPineProto.name = "toxic-distant-pine-proto";
    distantPineProto.material = distantPineMat;
    distantPineProto.isVisible = false;
    distantPineProto.isPickable = false;
    this.ownedMeshes.push(distantPineProto);

    const rng = createRng(31019);
    const half = this.layout.arenaHalfExtent + 4.5;
    const step = 12;
    let idx = 0;

    const spawnCliffWall = (
      sideTag: string,
      x: number,
      z: number,
      alongX: boolean,
      outSign: number,
    ): void => {
      // Inner jagged rock cliff shelf
      const protoA = cragProtos[idx % cragProtos.length] ?? cragRidgeProto;
      const hA = 8.5 + rng() * 6.5;
      const wA = 14 + rng() * 7;
      const dA = 7.5 + rng() * 4.5;
      const instA = protoA.createInstance(`cliff-in-${sideTag}-${String(idx)}`);
      instA.parent = this.worldRoot;
      instA.position.set(
        x + (alongX ? 0 : outSign * (rng() * 1.8)),
        hA * 0.42,
        z + (alongX ? outSign * (rng() * 1.8) : 0),
      );
      instA.scaling.set(alongX ? wA : dA, hA, alongX ? dA : wA);
      instA.rotation.set((rng() - 0.5) * 0.14, rng() * Math.PI * 2, (rng() - 0.5) * 0.14);
      freezeMesh(instA);
      this.ownedMeshes.push(instA);

      // Outer towering mountain ridge tier behind inner shelf
      if (idx % 2 === 0) {
        const protoB = cragProtos[(idx + 1) % cragProtos.length] ?? cragSpireProto;
        const hB = 15 + rng() * 11;
        const wB = 18 + rng() * 9;
        const dB = 11 + rng() * 5;
        const instB = protoB.createInstance(`cliff-out-${sideTag}-${String(idx)}`);
        instB.parent = this.worldRoot;
        instB.position.set(
          x + (alongX ? (rng() - 0.5) * 4 : outSign * 8.5),
          hB * 0.44,
          z + (alongX ? outSign * 8.5 : (rng() - 0.5) * 4),
        );
        instB.scaling.set(alongX ? wB : dB, hB, alongX ? dB : wB);
        instB.rotation.set((rng() - 0.5) * 0.12, rng() * Math.PI * 2, (rng() - 0.5) * 0.12);
        freezeMesh(instB);
        this.ownedMeshes.push(instB);
      }

      // Distant dark Pacific Northwest conifer silhouettes perched along the valley rim
      const treeCount = idx % 2 === 0 ? 2 : 1;
      for (let t = 0; t < treeCount; t += 1) {
        const tree = distantPineProto.createInstance(
          `rim-pine-${sideTag}-${String(idx)}-${String(t)}`,
        );
        const jitterAlong = (rng() - 0.5) * step * 0.9;
        const depthOut = 3.2 + rng() * 6.5;
        const scale = 1.05 + rng() * 0.95;
        tree.parent = this.worldRoot;
        tree.position.set(
          x + (alongX ? jitterAlong : outSign * depthOut),
          hA * 0.58 + rng() * 2.5,
          z + (alongX ? outSign * depthOut : jitterAlong),
        );
        tree.rotation.y = rng() * Math.PI * 2;
        tree.scaling.set(scale, scale * (0.95 + rng() * 0.35), scale);
        freezeMesh(tree);
        this.ownedMeshes.push(tree);
      }
      idx += 1;
    };

    for (let pos = -half; pos <= half; pos += step) {
      spawnCliffWall("s", pos, -half, true, -1);
      spawnCliffWall("n", pos, half, true, 1);
      spawnCliffWall("w", -half, pos, false, -1);
      spawnCliffWall("e", half, pos, false, 1);
    }
  }

  private buildStaticColliders(): void {
    const wallMat = this.makeLitMat("toxic-wall-mat", "#495461", {
      diffuseTexture: this.textures?.wallDiffuse ?? null,
      specular: 0.16,
      maxLights: 2,
    });
    const buildingMat = this.makeLitMat("toxic-building-mat", "#3B4652", {
      diffuseTexture: this.textures?.buildingDiffuse ?? null,
      specular: 0.22,
      maxLights: 3,
    });
    const steelTrimMat = this.makeLitMat("toxic-trim-steel-mat", "#242B33", {
      specular: 0.36,
      maxLights: 2,
    });
    const concretePlinthMat = this.makeLitMat("toxic-plinth-mat", "#3D4650", {
      diffuseTexture: this.textures?.concreteDiffuse ?? null,
      specular: 0.14,
      maxLights: 2,
    });
    const windowGrateMat = this.makeLitMat("toxic-window-grate-mat", "#141A21", {
      specular: 0.45,
      specularPower: 48,
      emissiveHex: "#0C1822",
      maxLights: 2,
    });
    const barrierMat = this.makeLitMat("toxic-barrier-mat", "#5B6673", {
      diffuseTexture: this.textures?.barrierDiffuse ?? null,
      specular: 0.15,
      maxLights: 2,
    });
    const hazardOrangeMat = this.makeEmissiveMat("toxic-reflector-orange", "#FF6B1A");
    const beaconAmberMat = this.makeEmissiveMat("toxic-building-amber", "#F59E20");

    const wallMeshes: Mesh[] = [];
    const buildingMeshes: Mesh[] = [];
    const steelTrimMeshes: Mesh[] = [];
    const concretePlinthMeshes: Mesh[] = [];
    const windowGrateMeshes: Mesh[] = [];
    const barrierMeshes: Mesh[] = [];
    const hazardOrangeMeshes: Mesh[] = [];
    const beaconAmberMeshes: Mesh[] = [];

    for (const box of this.layout.colliders) {
      if (box.kind === "blast-gate") {
        continue;
      }
      const w = box.maxX - box.minX;
      const d = box.maxZ - box.minZ;
      const cx = (box.minX + box.maxX) * 0.5;
      const cz = (box.minZ + box.maxZ) * 0.5;

      const mesh = CreateBox(
        `collider-${box.id}`,
        { width: w, height: box.height, depth: d },
        this.scene,
      );
      mesh.parent = this.worldRoot;
      mesh.position.set(cx, box.height * 0.5, cz);
      if (box.kind === "wall") {
        wallMeshes.push(mesh);
      } else if (box.kind === "building") {
        buildingMeshes.push(mesh);
      } else {
        barrierMeshes.push(mesh);
      }

      if (box.kind === "wall") {
        // Steel top coping cap
        const cap = CreateBox(
          `wall-cap-${box.id}`,
          { width: w + 0.25, height: 0.36, depth: d + 0.44 },
          this.scene,
        );
        cap.parent = this.worldRoot;
        cap.position.set(cx, box.height + 0.16, cz);
        steelTrimMeshes.push(cap);

        // Reinforced vertical structural buttresses every 14m along perimeter walls
        for (let px = box.minX + 4; px <= box.maxX - 4; px += 14) {
          const pilaster = CreateBox(
            `wall-pil-${box.id}-${String(Math.round(px))}`,
            { width: 0.9, height: box.height + 0.2, depth: 3.3 },
            this.scene,
          );
          pilaster.parent = this.worldRoot;
          pilaster.position.set(px, box.height * 0.5, cz);
          steelTrimMeshes.push(pilaster);
        }

        // Security angled parapet rail along top of wall
        const rail = CreateBox(
          `wall-rail-${box.id}`,
          { width: w, height: 0.1, depth: 0.12 },
          this.scene,
        );
        rail.parent = this.worldRoot;
        rail.position.set(cx, box.height + 0.72, cz - d * 0.45);
        steelTrimMeshes.push(rail);
      } else if (box.kind === "building") {
        // Concrete foundation plinth
        const plinth = CreateBox(
          `bldg-plinth-${box.id}`,
          { width: w + 0.55, height: 0.5, depth: d + 0.55 },
          this.scene,
        );
        plinth.parent = this.worldRoot;
        plinth.position.set(cx, 0.25, cz);
        concretePlinthMeshes.push(plinth);

        // 4 corner steel I-beam buttresses
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const col = CreateBox(
              `bldg-col-${box.id}-${String(sx)}-${String(sz)}`,
              { width: 0.46, height: box.height + 0.2, depth: 0.46 },
              this.scene,
            );
            col.parent = this.worldRoot;
            col.position.set(
              cx + sx * (w * 0.5 + 0.08),
              box.height * 0.5,
              cz + sz * (d * 0.5 + 0.08),
            );
            steelTrimMeshes.push(col);
          }
        }

        // Recessed dark grated security windows on front & back facades
        for (const sz of [-1, 1]) {
          for (const wx of [-w * 0.25, w * 0.25]) {
            const frame = CreateBox(
              `bldg-win-${box.id}-${String(sz)}-${String(Math.round(wx))}`,
              { width: Math.min(2.2, w * 0.28), height: 1.05, depth: 0.14 },
              this.scene,
            );
            frame.parent = this.worldRoot;
            frame.position.set(cx + wx, box.height * 0.64, cz + sz * (d * 0.5 + 0.04));
            windowGrateMeshes.push(frame);
          }
        }

        // Sloped steel doorway awning facing the central valley road
        const roadDir = cx < 0 ? 1 : -1;
        const awning = CreateBox(
          `bldg-awning-${box.id}`,
          { width: 1.45, height: 0.14, depth: Math.min(3.6, d * 0.45) },
          this.scene,
        );
        awning.parent = this.worldRoot;
        awning.position.set(cx + roadDir * (w * 0.5 + 0.68), 2.75, cz);
        awning.rotation.z = -roadDir * 0.24;
        steelTrimMeshes.push(awning);

        // Roof cornice
        const roof = CreateBox(
          `bldg-roof-${box.id}`,
          { width: w + 0.48, height: 0.38, depth: d + 0.48 },
          this.scene,
        );
        roof.parent = this.worldRoot;
        roof.position.set(cx, box.height + 0.18, cz);
        steelTrimMeshes.push(roof);

        // Rooftop industrial HVAC chiller box + twin exhaust stacks
        const hvac = CreateBox(
          `bldg-hvac-${box.id}`,
          { width: Math.min(2.6, w * 0.34), height: 1.05, depth: Math.min(2.0, d * 0.28) },
          this.scene,
        );
        hvac.parent = this.worldRoot;
        hvac.position.set(cx - w * 0.18, box.height + 0.88, cz + d * 0.15);
        buildingMeshes.push(hvac);

        for (const vx of [0.22, 0.32]) {
          const vent = CreateCylinder(
            `bldg-vent-${box.id}-${String(vx)}`,
            { height: 1.2, diameter: 0.34, tessellation: 8 },
            this.scene,
          );
          vent.parent = this.worldRoot;
          vent.position.set(cx + w * vx, box.height + 0.9, cz - d * 0.22);
          steelTrimMeshes.push(vent);
        }

        // Amber aviation warning beacon on short rooftop mast
        const mast = CreateCylinder(
          `bldg-lamp-mast-${box.id}`,
          { height: 0.8, diameter: 0.1, tessellation: 6 },
          this.scene,
        );
        mast.parent = this.worldRoot;
        mast.position.set(cx, box.height + 0.72, cz);
        steelTrimMeshes.push(mast);

        const lamp = CreateSphere(
          `bldg-lamp-${box.id}`,
          { diameter: 0.42, segments: 6 },
          this.scene,
        );
        lamp.parent = this.worldRoot;
        lamp.position.set(cx, box.height + 1.18, cz);
        beaconAmberMeshes.push(lamp);
      } else {
        // Tapered Jersey barrier cap + high-contrast orange safety reflector strip
        const cap = CreateBox(
          `barrier-cap-${box.id}`,
          { width: w - 0.12, height: 0.22, depth: d * 0.65 },
          this.scene,
        );
        cap.parent = this.worldRoot;
        cap.position.set(cx, box.height + 0.08, cz);
        barrierMeshes.push(cap);

        const strip = CreateBox(
          `barrier-strip-${box.id}`,
          { width: w * 0.84, height: 0.16, depth: d + 0.08 },
          this.scene,
        );
        strip.parent = this.worldRoot;
        strip.position.set(cx, box.height * 0.76, cz);
        hazardOrangeMeshes.push(strip);
      }
    }

    this.mergeStaticGroup("static-colliders-walls", wallMeshes, wallMat);
    this.mergeStaticGroup("static-colliders-buildings", buildingMeshes, buildingMat);
    this.mergeStaticGroup("static-colliders-steel-trim", steelTrimMeshes, steelTrimMat);
    this.mergeStaticGroup("static-colliders-plinths", concretePlinthMeshes, concretePlinthMat);
    this.mergeStaticGroup("static-colliders-windows", windowGrateMeshes, windowGrateMat);
    this.mergeStaticGroup("static-colliders-barriers", barrierMeshes, barrierMat);
    this.mergeStaticGroup("static-colliders-hazard-orange", hazardOrangeMeshes, hazardOrangeMat);
    this.mergeStaticGroup("static-colliders-beacons-amber", beaconAmberMeshes, beaconAmberMat);
  }

  private buildPropsAndPylons(): void {
    const steelMat = this.makeLitMat("toxic-prop-steel", "#3B4552", {
      specular: 0.36,
      maxLights: 2,
    });
    const darkMetalMat = this.makeLitMat("toxic-prop-dark-metal", "#21272E", {
      specular: 0.34,
      maxLights: 2,
    });
    const concreteBaseMat = this.makeLitMat("toxic-prop-concrete", "#48515C", {
      diffuseTexture: this.textures?.concreteDiffuse ?? null,
      specular: 0.14,
      maxLights: 2,
    });
    const woodMat = this.makeLitMat("toxic-prop-wood", "#4F3F30", {
      diffuseTexture: this.textures?.woodDiffuse ?? null,
      specular: 0.14,
      maxLights: 2,
    });
    const woodDarkMat = this.makeLitMat("toxic-prop-wood-dark", "#2E241B", {
      diffuseTexture: this.textures?.woodDiffuse ?? null,
      textureTintHex: "#A89B8E",
      specular: 0.12,
      maxLights: 2,
    });
    // Fallback tendril arch omits bumpTexture for lean fragment cost before .glb swap
    const tendrilMat = this.makeLitMat("fb-arch-obsidian", "#232B32", {
      diffuseTexture: this.textures?.cliffDiffuse ?? null,
      textureTintHex: "#7A8996",
      specularHex: "#557282",
      specularPower: 42,
      maxLights: 2,
      bucket: this.tendrilArchFallbackMaterials,
    });
    const tendrilVeinMat = this.makeEmissiveMat("fb-arch-vein", "#3CE058", {
      bucket: this.tendrilArchFallbackMaterials,
    });
    const floodLampMat = this.makeEmissiveMat("toxic-flood-lamp", "#E8F8FF");
    const floodConeOuterMat = this.makeEmissiveMat("toxic-flood-cone-outer", "#9BD5F5", {
      alpha: 0.055,
      backFaceCulling: false,
    });
    const floodConeInnerMat = this.makeEmissiveMat("toxic-flood-cone-inner", "#C4E9FF", {
      alpha: 0.085,
      backFaceCulling: false,
    });
    const redBeaconMat = this.makeEmissiveMat("toxic-red-beacon", "#FF2E2E");
    const amberBeaconMat = this.makeEmissiveMat("toxic-amber-beacon", "#FFCC55");

    // Shared instanced fallback prototypes for dead pines & winch pylons
    const trunkMat = this.makeLitMat("fb-pine-trunk-mat", "#2E251E", {
      maxLights: 2,
      bucket: this.pineFallbackMaterials,
    });
    const needleMat = this.makeLitMat("fb-pine-needle-mat", "#21362D", {
      maxLights: 2,
      bucket: this.pineFallbackMaterials,
    });
    const pineTrunkProto = CreateCylinder(
      "fb-pine-trunk-proto",
      { height: 5.0, diameterTop: 0.18, diameterBottom: 0.42, tessellation: 7 },
      this.scene,
    );
    pineTrunkProto.material = trunkMat;
    pineTrunkProto.isVisible = false;
    pineTrunkProto.isPickable = false;
    this.pineFallbackProtos.push(pineTrunkProto);

    const pineConeProto = CreateCylinder(
      "fb-pine-cone-proto",
      { height: 3.6, diameterTop: 0.12, diameterBottom: 2.8, tessellation: 7 },
      this.scene,
    );
    pineConeProto.material = needleMat;
    pineConeProto.isVisible = false;
    pineConeProto.isPickable = false;
    this.pineFallbackProtos.push(pineConeProto);

    for (const prop of this.layout.props) {
      if (prop.kind === "dead-pine") {
        const root = new TransformNode(`pine-root-${prop.id}`, this.scene);
        root.parent = this.worldRoot;
        root.position.set(prop.x, 0, prop.z);
        root.rotation.y = prop.yaw;
        root.scaling.set(prop.scale, prop.scale, prop.scale);
        freezeNode(root);
        this.ownedNodes.push(root);

        const trunk = pineTrunkProto.createInstance(`fb-trunk-${prop.id}`);
        trunk.parent = root;
        trunk.position.y = 2.5;
        freezeMesh(trunk);

        const coneLow = pineConeProto.createInstance(`fb-cone-lo-${prop.id}`);
        coneLow.parent = root;
        coneLow.position.y = 3.6;
        freezeMesh(coneLow);

        const coneHi = pineConeProto.createInstance(`fb-cone-hi-${prop.id}`);
        coneHi.parent = root;
        coneHi.position.y = 5.4;
        coneHi.scaling.set(0.68, 0.72, 0.68);
        freezeMesh(coneHi);

        this.pineRigs.push({
          prop,
          root,
          fallbacks: [trunk, coneLow, coneHi],
          instance: null,
          usingModel: false,
        });
      } else if (prop.kind === "floodlight") {
        this.buildFloodlightTower(
          prop,
          steelMat,
          darkMetalMat,
          concreteBaseMat,
          floodLampMat,
          floodConeOuterMat,
          floodConeInnerMat,
        );
      } else if (prop.kind === "outpost-tower") {
        this.buildOutpostTower(prop, steelMat, darkMetalMat, concreteBaseMat, redBeaconMat);
      } else if (prop.kind === "pier") {
        this.buildMarshPier(prop, woodMat, woodDarkMat, darkMetalMat);
      } else if (prop.kind === "drill-rig") {
        this.buildDrillRig(prop, steelMat, darkMetalMat, concreteBaseMat, amberBeaconMat);
      } else {
        this.buildTendrilArch(prop, tendrilMat, tendrilVeinMat);
      }
    }

    // Winch Pylons (strictly filter out virtual Blast Gate anchor!)
    const pylonSteelMat = this.makeLitMat("fb-pylon-steel", "#475569", {
      specular: 0.32,
      maxLights: 2,
      bucket: this.pylonFallbackMaterials,
    });
    const pylonAmberMat = this.makeLitMat("fb-pylon-amber", "#F59E20", {
      emissiveHex: "#5C3806",
      maxLights: 2,
      bucket: this.pylonFallbackMaterials,
    });
    const pylonBodyProto = CreateCylinder(
      "fb-pylon-body-proto",
      { height: 2.1, diameterTop: 0.42, diameterBottom: 0.72, tessellation: 8 },
      this.scene,
    );
    pylonBodyProto.material = pylonSteelMat;
    pylonBodyProto.isVisible = false;
    pylonBodyProto.isPickable = false;
    this.pylonFallbackProtos.push(pylonBodyProto);

    const pylonBandProto = CreateCylinder(
      "fb-pylon-band-proto",
      { height: 0.36, diameter: 0.56, tessellation: 8 },
      this.scene,
    );
    pylonBandProto.material = pylonAmberMat;
    pylonBandProto.isVisible = false;
    pylonBandProto.isPickable = false;
    this.pylonFallbackProtos.push(pylonBandProto);

    const pylonHaloMat = this.makeEmissiveMat("pylon-beacon-halo-mat", "#FFCC55", {
      alpha: 0.78,
    });
    const pylonHaloProto = CreateTorus(
      "pylon-halo-proto",
      { diameter: 1.15, thickness: 0.1, tessellation: 14 },
      this.scene,
    );
    pylonHaloProto.material = pylonHaloMat;
    pylonHaloProto.isVisible = false;
    pylonHaloProto.isPickable = false;
    this.ownedMeshes.push(pylonHaloProto);

    for (const anchor of this.layout.winchAnchors) {
      if (anchor.isBlastGate) {
        continue;
      }
      const root = new TransformNode(`pylon-root-${anchor.id}`, this.scene);
      root.parent = this.worldRoot;
      root.position.set(anchor.x, 0, anchor.z);
      freezeNode(root);
      this.ownedNodes.push(root);

      const body = pylonBodyProto.createInstance(`fb-pylon-body-${anchor.id}`);
      body.parent = root;
      body.position.y = 1.05;
      freezeMesh(body);

      const band = pylonBandProto.createInstance(`fb-pylon-band-${anchor.id}`);
      band.parent = root;
      band.position.y = 1.65;
      freezeMesh(band);

      const beaconRing = pylonHaloProto.createInstance(`pylon-halo-${anchor.id}`);
      beaconRing.parent = root;
      beaconRing.position.y = 2.48;
      beaconRing.isPickable = false;
      this.ownedMeshes.push(beaconRing);

      this.pylonRigs.push({
        anchor,
        root,
        beaconRing,
        fallbacks: [body, band],
        instance: null,
        usingModel: false,
      });
    }
  }

  private buildFloodlightTower(
    prop: PropPlacementDef,
    steelMat: StandardMaterial,
    darkMat: StandardMaterial,
    concreteMat: StandardMaterial,
    lampMat: StandardMaterial,
    coneOuterMat: StandardMaterial,
    coneInnerMat: StandardMaterial,
  ): void {
    const root = new TransformNode(`floodlight-${prop.id}`, this.scene);
    root.parent = this.worldRoot;
    root.position.set(prop.x, 0, prop.z);
    root.rotation.y = prop.yaw;
    freezeNode(root);
    this.ownedNodes.push(root);

    const steelMeshes: Mesh[] = [];
    const darkMeshes: Mesh[] = [];
    const lampMeshes: Mesh[] = [];

    // Concrete base plinth + electrical control junction box
    const plinth = CreateBox(
      `fl-plinth-${prop.id}`,
      { width: 1.05, height: 0.65, depth: 1.05 },
      this.scene,
    );
    plinth.parent = root;
    plinth.position.y = 0.32;
    plinth.material = concreteMat;
    freezeMesh(plinth);
    this.ownedMeshes.push(plinth);

    const jbox = CreateBox(
      `fl-jbox-${prop.id}`,
      { width: 0.42, height: 0.56, depth: 0.28 },
      this.scene,
    );
    jbox.parent = root;
    jbox.position.set(0, 1.55, 0.36);
    darkMeshes.push(jbox);

    // Tapered 4-leg truss lattice mast
    const baseHalf = 0.34;
    const topHalf = 0.14;
    const baseY = 0.62;
    const topY = 8.45;
    const corners: readonly [number, number][] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    for (let i = 0; i < corners.length; i += 1) {
      const c = corners[i];
      if (!c) continue;
      this.addStrut(
        `fl-leg-${prop.id}-${String(i)}`,
        new Vector3(c[0] * baseHalf, baseY, c[1] * baseHalf),
        new Vector3(c[0] * topHalf, topY, c[1] * topHalf),
        0.075,
        steelMat,
        root,
        false,
        steelMeshes,
      );
    }

    // Horizontal lattice collar rings at 4 elevations
    for (let tier = 0; tier < 4; tier += 1) {
      const frac = (tier + 1) / 4.5;
      const y = baseY + (topY - baseY) * frac;
      const hw = baseHalf + (topHalf - baseHalf) * frac;
      const collar = CreateBox(
        `fl-collar-${prop.id}-${String(tier)}`,
        { width: hw * 2 + 0.08, height: 0.07, depth: hw * 2 + 0.08 },
        this.scene,
      );
      collar.parent = root;
      collar.position.y = y;
      darkMeshes.push(collar);
    }

    // Cross-arm lamp gantry bar
    const crossArm = CreateBox(
      `fl-crossbar-${prop.id}`,
      { width: 2.35, height: 0.16, depth: 0.24 },
      this.scene,
    );
    crossArm.parent = root;
    crossArm.position.set(0, 8.48, 0.12);
    darkMeshes.push(crossArm);

    // Dual angled stadium floodlight lamp banks
    for (const sx of [-0.68, 0.68]) {
      const housing = CreateBox(
        `fl-head-${prop.id}-${String(sx)}`,
        { width: 0.92, height: 0.5, depth: 0.44 },
        this.scene,
      );
      housing.parent = root;
      housing.position.set(sx, 8.38, 0.34);
      housing.rotation.x = 0.46;
      housing.rotation.y = sx * 0.12;
      darkMeshes.push(housing);

      const lens = CreateBox(
        `fl-lens-${prop.id}-${String(sx)}`,
        { width: 0.78, height: 0.34, depth: 0.08 },
        this.scene,
      );
      lens.parent = root;
      lens.position.set(sx, 8.29, 0.55);
      lens.rotation.x = 0.46;
      lens.rotation.y = sx * 0.12;
      lampMeshes.push(lens);
    }

    this.mergeStaticGroup(`fl-steel-${prop.id}`, steelMeshes, steelMat);
    this.mergeStaticGroup(`fl-dark-${prop.id}`, darkMeshes, darkMat);
    this.mergeStaticGroup(`fl-lamps-${prop.id}`, lampMeshes, lampMat);

    // Soft dual-layer atmospheric volumetric light cones (no harsh solid wall edge)
    const coneOuter = CreateCylinder(
      `fl-cone-outer-${prop.id}`,
      { height: 9.6, diameterTop: 1.5, diameterBottom: 9.2, tessellation: 12 },
      this.scene,
    );
    coneOuter.parent = root;
    coneOuter.position.set(0, 4.1, 2.55);
    coneOuter.rotation.x = -0.46;
    coneOuter.material = coneOuterMat;
    freezeMesh(coneOuter);
    this.ownedMeshes.push(coneOuter);

    const coneInner = CreateCylinder(
      `fl-cone-inner-${prop.id}`,
      { height: 9.2, diameterTop: 0.9, diameterBottom: 5.4, tessellation: 10 },
      this.scene,
    );
    coneInner.parent = root;
    coneInner.position.set(0, 4.15, 2.45);
    coneInner.rotation.x = -0.46;
    coneInner.material = coneInnerMat;
    freezeMesh(coneInner);
    this.ownedMeshes.push(coneInner);
  }

  private buildOutpostTower(
    prop: PropPlacementDef,
    steelMat: StandardMaterial,
    darkMat: StandardMaterial,
    concreteMat: StandardMaterial,
    redBeaconMat: StandardMaterial,
  ): void {
    const root = new TransformNode(`outpost-tower-${prop.id}`, this.scene);
    root.parent = this.worldRoot;
    root.position.set(prop.x, 0, prop.z);
    root.rotation.y = prop.yaw;
    freezeNode(root);
    this.ownedNodes.push(root);

    const steelMeshes: Mesh[] = [];
    const darkMeshes: Mesh[] = [];

    // Concrete anchor footings
    const basePad = CreateBox(
      `tower-base-${prop.id}`,
      { width: 3.2, height: 0.45, depth: 3.2 },
      this.scene,
    );
    basePad.parent = root;
    basePad.position.y = 0.22;
    basePad.material = concreteMat;
    freezeMesh(basePad);
    this.ownedMeshes.push(basePad);

    // 4-leg open braced steel radio lattice tower (replaces solid 4-sided cone!)
    const baseHalf = 1.32;
    const topHalf = 0.34;
    const towerH = 15.2;
    const corners: readonly [number, number][] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    for (let i = 0; i < corners.length; i += 1) {
      const c = corners[i];
      if (!c) continue;
      this.addStrut(
        `tower-leg-${prop.id}-${String(i)}`,
        new Vector3(c[0] * baseHalf, 0.4, c[1] * baseHalf),
        new Vector3(c[0] * topHalf, towerH, c[1] * topHalf),
        0.13,
        steelMat,
        root,
        false,
        steelMeshes,
      );
    }

    // 5 horizontal lattice bays with cross-bracing
    const tiers = 5;
    for (let t = 0; t < tiers; t += 1) {
      const f0 = t / tiers;
      const f1 = (t + 1) / tiers;
      const y0 = 0.4 + (towerH - 0.4) * f0;
      const y1 = 0.4 + (towerH - 0.4) * f1;
      const hw0 = baseHalf + (topHalf - baseHalf) * f0;
      const hw1 = baseHalf + (topHalf - baseHalf) * f1;

      for (let side = 0; side < 4; side += 1) {
        const cA = corners[side];
        const cB = corners[(side + 1) % 4];
        if (!cA || !cB) continue;
        // Horizontal rung
        this.addStrut(
          `tower-h-${prop.id}-${String(t)}-${String(side)}`,
          new Vector3(cA[0] * hw1, y1, cA[1] * hw1),
          new Vector3(cB[0] * hw1, y1, cB[1] * hw1),
          0.08,
          darkMat,
          root,
          false,
          darkMeshes,
        );
        // Diagonal brace
        this.addStrut(
          `tower-d-${prop.id}-${String(t)}-${String(side)}`,
          new Vector3(cA[0] * hw0, y0, cA[1] * hw0),
          new Vector3(cB[0] * hw1, y1, cB[1] * hw1),
          0.065,
          darkMat,
          root,
          false,
          darkMeshes,
        );
      }
    }

    // Mid-height maintenance catwalk deck + handrail
    const catwalk = CreateBox(
      `tower-catwalk-${prop.id}`,
      { width: 2.4, height: 0.14, depth: 2.4 },
      this.scene,
    );
    catwalk.parent = root;
    catwalk.position.y = 9.4;
    darkMeshes.push(catwalk);

    // Microwave comms dish + antenna whip spire
    const dish = CreateCylinder(
      `tower-dish-${prop.id}`,
      { height: 0.52, diameterTop: 2.1, diameterBottom: 0.42, tessellation: 12 },
      this.scene,
    );
    dish.parent = root;
    dish.position.set(0.95, 12.3, 0.72);
    dish.rotation.x = 1.25;
    darkMeshes.push(dish);

    const spire = CreateCylinder(
      `tower-spire-${prop.id}`,
      { height: 2.6, diameterTop: 0.05, diameterBottom: 0.14, tessellation: 6 },
      this.scene,
    );
    spire.parent = root;
    spire.position.y = towerH + 1.25;
    steelMeshes.push(spire);

    this.mergeStaticGroup(`tower-steel-${prop.id}`, steelMeshes, steelMat);
    this.mergeStaticGroup(`tower-dark-${prop.id}`, darkMeshes, darkMat);

    const beacon = CreateSphere(
      `tower-beacon-${prop.id}`,
      { diameter: 0.62, segments: 8 },
      this.scene,
    );
    beacon.parent = root;
    beacon.position.y = towerH + 2.65;
    beacon.material = redBeaconMat;
    freezeMesh(beacon);
    this.ownedMeshes.push(beacon);
  }

  private buildMarshPier(
    prop: PropPlacementDef,
    woodMat: StandardMaterial,
    woodDarkMat: StandardMaterial,
    ironMat: StandardMaterial,
  ): void {
    const root = new TransformNode(`pier-${prop.id}`, this.scene);
    root.parent = this.worldRoot;
    root.position.set(prop.x, 0, prop.z);
    root.rotation.y = prop.yaw;
    freezeNode(root);
    this.ownedNodes.push(root);

    const woodDarkMeshes: Mesh[] = [];
    const ironMeshes: Mesh[] = [];

    // Twin heavy longitudinal timber stringer beams beneath deck
    for (const sx of [-1.25, 1.25]) {
      const stringer = CreateBox(
        `pier-stringer-${prop.id}-${String(sx)}`,
        { width: 0.24, height: 0.26, depth: 11.6 },
        this.scene,
      );
      stringer.parent = root;
      stringer.position.set(sx, 0.4, 0);
      woodDarkMeshes.push(stringer);
    }

    // 18 individual weathered wooden deck planks with subtle organic swamp warp/gaps (Ref 08!)
    const plankProto = CreateBox(
      `pier-plank-proto-${prop.id}`,
      { width: 3.45, height: 0.12, depth: 0.56 },
      this.scene,
    );
    plankProto.material = woodMat;
    plankProto.isVisible = false;
    plankProto.isPickable = false;
    this.ownedMeshes.push(plankProto);

    const rng = createRng(34123);
    const plankCount = 18;
    for (let i = 0; i < plankCount; i += 1) {
      const zOff = -5.44 + i * 0.64;
      const plank = plankProto.createInstance(`pier-plank-${prop.id}-${String(i)}`);
      plank.parent = root;
      plank.position.set((rng() - 0.5) * 0.08, 0.56 + (rng() - 0.5) * 0.025, zOff);
      plank.rotation.set((rng() - 0.5) * 0.02, (rng() - 0.5) * 0.035, (rng() - 0.5) * 0.02);
      freezeMesh(plank);
      this.ownedMeshes.push(plank);
    }

    // Sturdy vertical pilings + diagonal timber sway-braces + rusted iron mooring bollards
    const postProto = CreateCylinder(
      `pier-post-proto-${prop.id}`,
      { height: 1.55, diameterTop: 0.24, diameterBottom: 0.28, tessellation: 7 },
      this.scene,
    );
    postProto.material = woodDarkMat;
    postProto.isVisible = false;
    postProto.isPickable = false;
    this.ownedMeshes.push(postProto);

    const postZs = [-5.0, -2.5, 0, 2.5, 5.0];
    for (let i = 0; i < postZs.length; i += 1) {
      const sz = postZs[i] ?? 0;
      for (const sx of [-1.52, 1.52]) {
        const post = postProto.createInstance(`pier-post-${prop.id}-${String(sx)}-${String(i)}`);
        post.parent = root;
        post.position.set(sx, 0.72 + (rng() - 0.5) * 0.08, sz);
        post.rotation.z = (rng() - 0.5) * 0.05;
        freezeMesh(post);
        this.ownedMeshes.push(post);
      }

      // Cross-bracing strut between left and right pilings
      if (i % 2 === 0) {
        this.addStrut(
          `pier-brace-${prop.id}-${String(i)}`,
          new Vector3(-1.45, 0.1, sz),
          new Vector3(1.45, 0.45, sz),
          0.11,
          woodDarkMat,
          root,
          false,
          woodDarkMeshes,
        );
      }
    }

    // Rusted iron mooring bollards at the outer pier corners
    for (const sx of [-1.3, 1.3]) {
      for (const sz of [-5.1, 5.1]) {
        const bollard = CreateCylinder(
          `pier-bollard-${prop.id}-${String(sx)}-${String(sz)}`,
          { height: 0.36, diameterTop: 0.22, diameterBottom: 0.18, tessellation: 8 },
          this.scene,
        );
        bollard.parent = root;
        bollard.position.set(sx, 0.76, sz);
        ironMeshes.push(bollard);
      }
    }

    this.mergeStaticGroup(`pier-timber-${prop.id}`, woodDarkMeshes, woodDarkMat);
    this.mergeStaticGroup(`pier-iron-${prop.id}`, ironMeshes, ironMat);
  }

  private buildDrillRig(
    prop: PropPlacementDef,
    steelMat: StandardMaterial,
    darkMat: StandardMaterial,
    concreteMat: StandardMaterial,
    amberMat: StandardMaterial,
  ): void {
    const root = new TransformNode(`drill-rig-${prop.id}`, this.scene);
    root.parent = this.worldRoot;
    root.position.set(prop.x, 0, prop.z);
    root.rotation.y = prop.yaw;
    root.scaling.set(prop.scale, prop.scale, prop.scale);
    freezeNode(root);
    this.ownedNodes.push(root);

    const steelMeshes: Mesh[] = [];
    const darkMeshes: Mesh[] = [];

    // Industrial steel deck foundation plinth
    const deck = CreateBox(
      `drill-deck-${prop.id}`,
      { width: 5.4, height: 0.55, depth: 5.4 },
      this.scene,
    );
    deck.parent = root;
    deck.position.y = 0.28;
    deck.material = concreteMat;
    freezeMesh(deck);
    this.ownedMeshes.push(deck);

    // Open 4-leg braced steel derrick truss frame (replaces solid 4-sided cone!)
    const baseHalf = 2.15;
    const topHalf = 0.62;
    const derrickH = 14.0;
    const corners: readonly [number, number][] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    for (let i = 0; i < corners.length; i += 1) {
      const c = corners[i];
      if (!c) continue;
      this.addStrut(
        `drill-leg-${prop.id}-${String(i)}`,
        new Vector3(c[0] * baseHalf, 0.5, c[1] * baseHalf),
        new Vector3(c[0] * topHalf, derrickH, c[1] * topHalf),
        0.18,
        steelMat,
        root,
        false,
        steelMeshes,
      );
    }

    const tiers = 4;
    for (let t = 0; t < tiers; t += 1) {
      const f0 = t / tiers;
      const f1 = (t + 1) / tiers;
      const y0 = 0.5 + (derrickH - 0.5) * f0;
      const y1 = 0.5 + (derrickH - 0.5) * f1;
      const hw0 = baseHalf + (topHalf - baseHalf) * f0;
      const hw1 = baseHalf + (topHalf - baseHalf) * f1;

      for (let side = 0; side < 4; side += 1) {
        const cA = corners[side];
        const cB = corners[(side + 1) % 4];
        if (!cA || !cB) continue;
        this.addStrut(
          `drill-h-${prop.id}-${String(t)}-${String(side)}`,
          new Vector3(cA[0] * hw1, y1, cA[1] * hw1),
          new Vector3(cB[0] * hw1, y1, cB[1] * hw1),
          0.11,
          darkMat,
          root,
          false,
          darkMeshes,
        );
        this.addStrut(
          `drill-d-${prop.id}-${String(t)}-${String(side)}`,
          new Vector3(cA[0] * hw0, y0, cA[1] * hw0),
          new Vector3(cB[0] * hw1, y1, cB[1] * hw1),
          0.09,
          darkMat,
          root,
          false,
          darkMeshes,
        );
      }
    }

    // Elevated driller's catwalk platform + top crown block
    const catwalk = CreateBox(
      `drill-catwalk-${prop.id}`,
      { width: 3.4, height: 0.2, depth: 3.4 },
      this.scene,
    );
    catwalk.parent = root;
    catwalk.position.y = 7.2;
    darkMeshes.push(catwalk);

    const crown = CreateBox(
      `drill-crown-${prop.id}`,
      { width: 1.6, height: 0.65, depth: 1.6 },
      this.scene,
    );
    crown.parent = root;
    crown.position.y = derrickH + 0.15;
    steelMeshes.push(crown);

    // Central rotary drill pipe & Kelly drive motor block
    const pipe = CreateCylinder(
      `drill-pipe-${prop.id}`,
      { height: 13.6, diameter: 0.56, tessellation: 8 },
      this.scene,
    );
    pipe.parent = root;
    pipe.position.y = 6.8;
    darkMeshes.push(pipe);

    const motor = CreateBox(
      `drill-motor-${prop.id}`,
      { width: 1.5, height: 1.6, depth: 1.5 },
      this.scene,
    );
    motor.parent = root;
    motor.position.y = 1.4;
    darkMeshes.push(motor);

    this.mergeStaticGroup(`drill-steel-${prop.id}`, steelMeshes, steelMat);
    this.mergeStaticGroup(`drill-dark-${prop.id}`, darkMeshes, darkMat);

    const beacon = CreateSphere(
      `drill-beacon-${prop.id}`,
      { diameter: 0.62, segments: 6 },
      this.scene,
    );
    beacon.parent = root;
    beacon.position.y = derrickH + 0.85;
    beacon.material = amberMat;
    freezeMesh(beacon);
    this.ownedMeshes.push(beacon);
  }

  private buildTendrilArch(
    prop: PropPlacementDef,
    tendrilMat: StandardMaterial,
    veinMat: StandardMaterial,
  ): void {
    const root = new TransformNode(`tendril-arch-${prop.id}`, this.scene);
    root.parent = this.worldRoot;
    root.position.set(prop.x, 0, prop.z);
    root.rotation.y = prop.yaw;
    root.scaling.set(prop.scale, prop.scale, prop.scale);
    freezeNode(root);
    this.ownedNodes.push(root);

    // Continuous 9-segment gnarled organic tendril arch fallback (swapped cleanly when tendril-arch.glb loads)
    const fallbacks: AbstractMesh[] = [];
    const segCount = 9;
    const pts: Vector3[] = [];
    for (let i = 0; i <= segCount; i += 1) {
      const t = i / segCount;
      const xOff = (t - 0.5) * 11.4;
      const yOff = Math.sin(t * Math.PI) * 9.4 + Math.sin(t * Math.PI * 3) * 0.45;
      const zOff = Math.sin(t * Math.PI * 2) * 0.85;
      pts.push(new Vector3(xOff, Math.max(0.2, yOff), zOff));
    }

    for (let i = 0; i < segCount; i += 1) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      if (!p0 || !p1) continue;
      const midT = (i + 0.5) / segCount;
      const thick = 0.68 + (1 - Math.sin(midT * Math.PI) * 0.48) * 0.65;
      this.addStrut(
        `fb-arch-seg-${prop.id}-${String(i)}`,
        p0,
        p1,
        thick,
        tendrilMat,
        root,
        true,
        fallbacks,
      );

      // Branching jagged thorn spurs & glowing toxic bioluminescent nodes along arch
      if (i === 2 || i === 4 || i === 6) {
        const spurDir = i === 4 ? 1 : i === 2 ? -1 : 1;
        const spurTip = new Vector3(
          (p0.x + p1.x) * 0.5 + spurDir * 1.4,
          (p0.y + p1.y) * 0.5 + 1.5,
          (p0.z + p1.z) * 0.5 + (i === 4 ? -0.9 : 0.7),
        );
        this.addStrut(
          `fb-arch-spur-${prop.id}-${String(i)}`,
          p0,
          spurTip,
          0.34,
          tendrilMat,
          root,
          true,
          fallbacks,
        );

        const vein = CreateSphere(
          `fb-arch-vein-${prop.id}-${String(i)}`,
          { diameter: 0.48, segments: 6 },
          this.scene,
        );
        vein.parent = root;
        vein.position.set(p0.x, p0.y - 0.15, p0.z + 0.42);
        vein.material = veinMat;
        freezeMesh(vein);
        fallbacks.push(vein);
      }
    }

    this.tendrilArchRigs.push({
      prop,
      root,
      fallbacks,
      instance: null,
      usingModel: false,
    });
  }

  /**
   * Builds instanced Ref-08 Pacific Northwest marsh reeds, cattails, dead scrub grass,
   * mossy boulders, and half-buried fallen logs outside gameplay traffic corridors.
   */
  private buildMarshFoliageAndScatter(): void {
    const rng = createRng(40771);

    const isBlockedForScatter = (x: number, z: number, margin: number): boolean => {
      if (
        Math.abs(x) > this.layout.arenaHalfExtent - 4 ||
        Math.abs(z) > this.layout.arenaHalfExtent - 4
      ) {
        return true;
      }
      // Keep central driving road corridor clear
      if (Math.abs(x) < 6.4 && z > -55 && z < 63) {
        return true;
      }
      // Keep Outpost concrete pad clear
      if (x > -26 && x < 22 && z > -86 && z < -46) {
        return true;
      }
      // Keep Extraction Helipad clear
      const edx = x - this.layout.extractionCenter.x;
      const edz = z - this.layout.extractionCenter.z;
      if (edx * edx + edz * edz < (12.8 + margin) * (12.8 + margin)) {
        return true;
      }
      // Keep Blast Gate & perimeter wall strip clear
      if (z > 7.5 && z < 16.5) {
        return true;
      }
      // Keep colliders clear
      for (const box of this.layout.colliders) {
        if (
          x > box.minX - margin &&
          x < box.maxX + margin &&
          z > box.minZ - margin &&
          z < box.maxZ + margin
        ) {
          return true;
        }
      }
      // Keep Nests, Winch Pylons, Barrels, Crates clear
      for (const n of this.layout.nestSpawns) {
        if (Math.hypot(x - n.x, z - n.z) < 4.5 + margin) return true;
      }
      for (const a of this.layout.winchAnchors) {
        if (Math.hypot(x - a.x, z - a.z) < 2.8 + margin) return true;
      }
      for (const b of this.layout.barrelSpawns) {
        if (Math.hypot(x - b.x, z - b.z) < 2.2 + margin) return true;
      }
      for (const c of this.layout.crateSpawns) {
        if (Math.hypot(x - c.x, z - c.z) < 2.5 + margin) return true;
      }
      return false;
    };

    // 1. Crossed-blade Marsh Reed & Cattail Prototype (Ref 08! 2 crossed quads to trim alpha overdraw)
    const reedMat = this.makeLitMat("toxic-marsh-reed-mat", "#36462B", {
      diffuseTexture: this.textures?.reedDiffuse ?? null,
      alphaCutOff: 0.4,
      backFaceCulling: false,
      specular: 0.08,
      maxLights: 2,
    });
    const reedPlanes: Mesh[] = [];
    for (let i = 0; i < 2; i += 1) {
      const plane = CreatePlane(
        `reed-blade-part-${String(i)}`,
        { width: 1.55, height: 1.95 },
        this.scene,
      );
      plane.position.y = 0.94;
      plane.rotation.y = i * Math.PI * 0.5;
      plane.computeWorldMatrix(true);
      reedPlanes.push(plane);
    }
    const reedProto =
      Mesh.MergeMeshes(reedPlanes, true, true, undefined, false, false) ?? reedPlanes[0];
    if (reedProto) {
      reedProto.name = "toxic-marsh-reed-proto";
      reedProto.material = reedMat;
      reedProto.isVisible = false;
      reedProto.isPickable = false;
      this.ownedMeshes.push(reedProto);

      let reedIdx = 0;
      const placeReed = (x: number, z: number, scaleH: number, scaleW: number): void => {
        if (isBlockedForScatter(x, z, 0.8)) return;
        const inst = reedProto.createInstance(`marsh-reed-${String(reedIdx)}`);
        inst.parent = this.worldRoot;
        inst.position.set(x, -0.04, z);
        inst.rotation.set((rng() - 0.5) * 0.14, rng() * Math.PI * 2, (rng() - 0.5) * 0.14);
        inst.scaling.set(scaleW, scaleH, scaleW);
        freezeMesh(inst);
        this.ownedMeshes.push(inst);
        reedIdx += 1;
      };

      // Ring each mud bog's organic perimeter with marsh reed clusters (trimmed for low overdraw)
      for (const zone of this.layout.mudZones) {
        const count = 22;
        for (let i = 0; i < count; i += 1) {
          const ang = (i / count) * Math.PI * 2 + (rng() - 0.5) * 0.14;
          const rFrac = 0.86 + rng() * 0.3;
          const rx = zone.x + Math.cos(ang) * zone.radiusX * rFrac;
          const rz = zone.z + Math.sin(ang) * zone.radiusZ * rFrac;
          placeReed(rx, rz, 0.72 + rng() * 0.65, 0.8 + rng() * 0.55);
          // Occasional paired clump for organic Ref 08 swamp thickness
          if (rng() > 0.75) {
            placeReed(
              rx + (rng() - 0.5) * 2.4,
              rz + (rng() - 0.5) * 2.4,
              0.6 + rng() * 0.55,
              0.7 + rng() * 0.45,
            );
          }
        }
      }

      // Extra swamp reed clusters flanking the Marsh Pier (-30, -18)
      for (let i = 0; i < 16; i += 1) {
        const px = -35 + rng() * 14;
        const pz = -23 + rng() * 10;
        if (Math.abs(px + 30) < 2.3 && Math.abs(pz + 18) < 6.2) continue;
        placeReed(px, pz, 0.85 + rng() * 0.55, 0.85 + rng() * 0.5);
      }
    }

    // 2. Crossed-blade Dead Pacific Northwest Scrub Grass Tufts along roadsides & cliffs
    const scrubMat = this.makeLitMat("toxic-scrub-grass-mat", "#49412A", {
      diffuseTexture: this.textures?.scrubDiffuse ?? null,
      alphaCutOff: 0.4,
      backFaceCulling: false,
      specular: 0.06,
      maxLights: 2,
    });
    const scrubPlanes: Mesh[] = [];
    for (let i = 0; i < 2; i += 1) {
      const plane = CreatePlane(
        `scrub-part-${String(i)}`,
        { width: 1.35, height: 0.88 },
        this.scene,
      );
      plane.position.y = 0.4;
      plane.rotation.y = i * Math.PI * 0.5;
      plane.computeWorldMatrix(true);
      scrubPlanes.push(plane);
    }
    const scrubProto =
      Mesh.MergeMeshes(scrubPlanes, true, true, undefined, false, false) ?? scrubPlanes[0];
    if (scrubProto) {
      scrubProto.name = "toxic-scrub-grass-proto";
      scrubProto.material = scrubMat;
      scrubProto.isVisible = false;
      scrubProto.isPickable = false;
      this.ownedMeshes.push(scrubProto);

      let scrubIdx = 0;
      // Roadside verge tufts framing the churned dirt spine
      for (let z = -44; z <= 58; z += 4.5) {
        for (const side of [-1, 1]) {
          const sx = side * (6.8 + rng() * 3.2);
          const sz = z + (rng() - 0.5) * 2.6;
          if (isBlockedForScatter(sx, sz, 0.5)) continue;
          const tuft = scrubProto.createInstance(`scrub-road-${String(scrubIdx)}`);
          tuft.parent = this.worldRoot;
          tuft.position.set(sx, -0.02, sz);
          tuft.rotation.y = rng() * Math.PI * 2;
          const sc = 0.75 + rng() * 0.65;
          tuft.scaling.set(sc, sc * (0.8 + rng() * 0.4), sc);
          freezeMesh(tuft);
          this.ownedMeshes.push(tuft);
          scrubIdx += 1;
        }
      }

      // Crater & valley outskirts dead scrub tufts
      for (let i = 0; i < 36; i += 1) {
        const sx = (rng() - 0.5) * 140;
        const sz = -64 + rng() * 144;
        if (isBlockedForScatter(sx, sz, 1.0)) continue;
        const tuft = scrubProto.createInstance(`scrub-wild-${String(scrubIdx)}`);
        tuft.parent = this.worldRoot;
        tuft.position.set(sx, -0.02, sz);
        tuft.rotation.y = rng() * Math.PI * 2;
        const sc = 0.8 + rng() * 0.7;
        tuft.scaling.set(sc, sc, sc);
        freezeMesh(tuft);
        this.ownedMeshes.push(tuft);
        scrubIdx += 1;
      }
    }

    // 3. Instanced Moss-Crusted Wet Boulders & Fallen Logs (secondary scatter omits bumpTexture)
    const boulderMat = this.makeLitMat("toxic-boulder-mat", "#2B343E", {
      diffuseTexture: this.textures?.cliffDiffuse ?? null,
      specularHex: "#556A7A",
      specularPower: 34,
      maxLights: 2,
    });
    const boulderA = CreateSphere(
      "toxic-boulder-a-proto",
      { diameter: 1.5, segments: 4 },
      this.scene,
    );
    sculptCraggyRockMesh(boulderA, 0.22, 0.14, 11.3);
    boulderA.material = boulderMat;
    boulderA.isVisible = false;
    boulderA.isPickable = false;
    this.ownedMeshes.push(boulderA);

    const boulderB = CreateSphere(
      "toxic-boulder-b-proto",
      { diameter: 1.4, segments: 4 },
      this.scene,
    );
    sculptCraggyRockMesh(boulderB, 0.25, 0.12, 17.9);
    boulderB.material = boulderMat;
    boulderB.isVisible = false;
    boulderB.isPickable = false;
    this.ownedMeshes.push(boulderB);

    const logMat = this.makeLitMat("toxic-fallen-log-mat", "#3D3125", {
      diffuseTexture: this.textures?.woodDiffuse ?? null,
      specular: 0.12,
      maxLights: 2,
    });
    const logProto = CreateCylinder(
      "toxic-fallen-log-proto",
      { height: 4.2, diameterTop: 0.36, diameterBottom: 0.56, tessellation: 7 },
      this.scene,
    );
    logProto.material = logMat;
    logProto.isVisible = false;
    logProto.isPickable = false;
    this.ownedMeshes.push(logProto);

    let boulderIdx = 0;
    const placeBoulder = (x: number, z: number, minScale: number, maxScale: number): void => {
      if (isBlockedForScatter(x, z, 2.2)) return;
      const proto = boulderIdx % 2 === 0 ? boulderA : boulderB;
      const sx = minScale + rng() * (maxScale - minScale);
      const sy = sx * (0.48 + rng() * 0.34);
      const sz = sx * (0.78 + rng() * 0.42);
      const inst = proto.createInstance(`scatter-boulder-${String(boulderIdx)}`);
      inst.parent = this.worldRoot;
      inst.position.set(x, sy * 0.24, z);
      inst.rotation.set((rng() - 0.5) * 0.3, rng() * Math.PI * 2, (rng() - 0.5) * 0.3);
      inst.scaling.set(sx, sy, sz);
      freezeMesh(inst);
      this.ownedMeshes.push(inst);
      boulderIdx += 1;
    };

    // Boulders framing mud zone shores, crater basin rim & outer valley rockfalls
    for (const zone of this.layout.mudZones) {
      for (let i = 0; i < 8; i += 1) {
        const ang = (i / 8) * Math.PI * 2 + rng() * 0.4;
        const bx = zone.x + Math.cos(ang) * zone.radiusX * (1.06 + rng() * 0.18);
        const bz = zone.z + Math.sin(ang) * zone.radiusZ * (1.06 + rng() * 0.18);
        placeBoulder(bx, bz, 0.7, 1.45);
      }
    }
    for (let i = 0; i < 34; i += 1) {
      const side = i % 2 === 0 ? -1 : 1;
      const bx = side * (36 + rng() * 44);
      const bz = -76 + rng() * 156;
      placeBoulder(bx, bz, 0.9, 2.2);
    }

    // Half-buried fallen marsh logs along mud edges & crater outskirts
    let logIdx = 0;
    for (const zone of this.layout.mudZones) {
      for (let i = 0; i < 4; i += 1) {
        const ang = (i / 4) * Math.PI * 2 + 0.6 + rng() * 0.5;
        const lx = zone.x + Math.cos(ang) * zone.radiusX * 1.05;
        const lz = zone.z + Math.sin(ang) * zone.radiusZ * 1.05;
        if (isBlockedForScatter(lx, lz, 2.4)) continue;
        const log = logProto.createInstance(`fallen-log-${String(logIdx)}`);
        log.parent = this.worldRoot;
        log.position.set(lx, 0.14, lz);
        log.rotation.set(Math.PI * 0.5 + (rng() - 0.5) * 0.08, rng() * Math.PI * 2, 0);
        const sc = 0.75 + rng() * 0.55;
        log.scaling.set(sc, sc, sc);
        freezeMesh(log);
        this.ownedMeshes.push(log);
        logIdx += 1;
      }
    }
  }

  private buildBlastGate(): BlastGateRig {
    const gateCollider: BoxColliderDef | undefined = this.layout.colliders.find(
      (c) => c.kind === "blast-gate",
    );
    const cx = this.layout.blastGateCenter.x;
    const cz = this.layout.blastGateCenter.z;
    const width = this.layout.blastGateCenter.width;
    const height = gateCollider?.height ?? 4.0;
    const halfSpan = width * 0.5;

    const gateSteelMat = this.makeLitMat("blast-gate-steel", "#323A44", {
      diffuseTexture: this.textures?.gateDiffuse ?? null,
      specular: 0.38,
      maxLights: 3,
    });
    const gateRibMat = this.makeLitMat("blast-gate-rib", "#1F252C", {
      specular: 0.42,
      maxLights: 3,
    });
    const gatePistonChromeMat = this.makeLitMat("blast-gate-chrome", "#9AAAB8", {
      specular: 0.75,
      specularPower: 64,
      maxLights: 2,
    });
    const gatePylonMat = this.makeLitMat("blast-gate-pylon", "#434E5B", {
      diffuseTexture: this.textures?.wallDiffuse ?? null,
      specular: 0.18,
      maxLights: 3,
    });
    const gateHazardMat = this.makeLitMat("blast-gate-hazard", "#E0A82E", {
      diffuseTexture: this.textures?.gateHazardDiffuse ?? null,
      emissiveHex: "#302104",
      specular: 0.24,
      maxLights: 3,
    });
    const statusMat = this.makeEmissiveMat("blast-gate-status-mat", "#FF2E2E", { freeze: false });
    const sparkMat = this.makeEmissiveMat("blast-gate-spark-mat", "#FFAE2B");

    // Static reinforced concrete gatehouse pylons + overhead industrial gantry frame (never moves!)
    const frameNode = new TransformNode("blast-gate-frame", this.scene);
    frameNode.parent = this.worldRoot;
    frameNode.position.set(cx, 0, cz);
    freezeNode(frameNode);
    this.ownedNodes.push(frameNode);

    for (const side of [-1, 1]) {
      const pylon = CreateBox(
        `blast-gate-pylon-${String(side)}`,
        { width: 1.9, height: height + 1.6, depth: 3.6 },
        this.scene,
      );
      pylon.parent = frameNode;
      pylon.position.set(side * (halfSpan + 0.85), (height + 1.6) * 0.5, 0);
      pylon.material = gatePylonMat;
      freezeMesh(pylon);
      this.ownedMeshes.push(pylon);

      const pylonCap = CreateBox(
        `blast-gate-pylon-cap-${String(side)}`,
        { width: 2.15, height: 0.35, depth: 3.85 },
        this.scene,
      );
      pylonCap.parent = frameNode;
      pylonCap.position.set(side * (halfSpan + 0.85), height + 1.72, 0);
      pylonCap.material = gateRibMat;
      freezeMesh(pylonCap);
      this.ownedMeshes.push(pylonCap);
    }

    // Overhead steel gantry truss beam spanning above the Blast Gate
    const gantryBeam = CreateBox(
      "blast-gate-gantry",
      { width: width + 2.4, height: 0.72, depth: 1.8 },
      this.scene,
    );
    gantryBeam.parent = frameNode;
    gantryBeam.position.set(0, height + 1.15, 0);
    gantryBeam.material = gateRibMat;
    freezeMesh(gantryBeam);
    this.ownedMeshes.push(gantryBeam);

    const gantrySign = CreateBox(
      "blast-gate-gantry-hazard",
      { width: width * 0.72, height: 0.38, depth: 1.92 },
      this.scene,
    );
    gantrySign.parent = frameNode;
    gantrySign.position.set(0, height + 1.15, 0);
    gantrySign.material = gateHazardMat;
    freezeMesh(gantrySign);
    this.ownedMeshes.push(gantrySign);

    const root = new TransformNode("blast-gate-root", this.scene);
    root.parent = this.worldRoot;
    root.position.set(cx, 0, cz);
    this.ownedNodes.push(root);

    const buildLeaf = (side: -1 | 1): TransformNode => {
      const leaf = new TransformNode(`blast-gate-leaf-${side < 0 ? "l" : "r"}`, this.scene);
      leaf.parent = root;
      leaf.position.set(side * (halfSpan * 0.5), 0, 0);
      this.ownedNodes.push(leaf);

      const panel = CreateBox(
        `blast-gate-panel-${String(side)}`,
        { width: halfSpan - 0.14, height, depth: 1.42 },
        this.scene,
      );
      panel.parent = leaf;
      panel.position.y = height * 0.5;
      panel.material = gateSteelMat;
      panel.isPickable = false;
      this.ownedMeshes.push(panel);

      // Horizontal steel reinforcement I-beams
      for (const ry of [0.82, 2.25, 3.55]) {
        const rib = CreateBox(
          `blast-gate-rib-${String(side)}-${String(ry)}`,
          { width: halfSpan - 0.08, height: 0.28, depth: 1.74 },
          this.scene,
        );
        rib.parent = leaf;
        rib.position.y = ry;
        rib.material = gateRibMat;
        rib.isPickable = false;
        this.ownedMeshes.push(rib);
      }

      // Vertical armor stiffening ribs
      for (const rx of [-halfSpan * 0.32, 0, halfSpan * 0.32]) {
        const vrib = CreateBox(
          `blast-gate-vrib-${String(side)}-${String(Math.round(rx * 10))}`,
          { width: 0.26, height: height - 0.16, depth: 1.66 },
          this.scene,
        );
        vrib.parent = leaf;
        vrib.position.set(rx, height * 0.5, 0);
        vrib.material = gateRibMat;
        vrib.isPickable = false;
        this.ownedMeshes.push(vrib);
      }

      // Authentic diagonal black/yellow hazard chevron band
      const stripe = CreateBox(
        `blast-gate-stripe-${String(side)}`,
        { width: halfSpan * 0.9, height: 0.62, depth: 1.64 },
        this.scene,
      );
      stripe.parent = leaf;
      stripe.position.y = 1.54;
      stripe.material = gateHazardMat;
      stripe.isPickable = false;
      this.ownedMeshes.push(stripe);

      // Diagonal hydraulic actuator cylinder + chrome ram rod on south face
      const outerX = side * (halfSpan * 0.38);
      const innerX = -side * (halfSpan * 0.16);
      this.addStrut(
        `blast-gate-hyd-body-${String(side)}`,
        new Vector3(outerX, 3.15, -0.88),
        new Vector3((outerX + innerX) * 0.5, 2.65, -0.88),
        0.22,
        gateRibMat,
        leaf,
        false,
      );
      this.addStrut(
        `blast-gate-hyd-ram-${String(side)}`,
        new Vector3((outerX + innerX) * 0.5, 2.65, -0.88),
        new Vector3(innerX, 2.25, -0.88),
        0.11,
        gatePistonChromeMat,
        leaf,
        false,
      );

      // Heavy tow-hook clevis anchor near center seam
      const clevis = CreateTorus(
        `blast-gate-towring-${String(side)}`,
        { diameter: 0.56, thickness: 0.12, tessellation: 12 },
        this.scene,
      );
      clevis.parent = leaf;
      clevis.position.set(-side * (halfSpan * 0.42), 1.55, -0.92);
      clevis.rotation.x = Math.PI * 0.5;
      clevis.material = gateRibMat;
      clevis.isPickable = false;
      this.ownedMeshes.push(clevis);

      return leaf;
    };

    const leftLeaf = buildLeaf(-1);
    const rightLeaf = buildLeaf(1);

    // Central status beacon mounted on gantry above gate
    const statusLamp = CreateSphere(
      "blast-gate-status-lamp",
      { diameter: 0.72, segments: 8 },
      this.scene,
    );
    statusLamp.parent = root;
    statusLamp.position.set(0, height + 0.55, -0.55);
    statusLamp.material = statusMat;
    statusLamp.isPickable = false;
    this.ownedMeshes.push(statusLamp);

    const sparksNode = new TransformNode("blast-gate-sparks", this.scene);
    sparksNode.parent = root;
    sparksNode.position.set(0, 1.6, -0.95);
    sparksNode.setEnabled(false);
    this.ownedNodes.push(sparksNode);

    for (let i = 0; i < 4; i += 1) {
      const ang = (i / 4) * Math.PI * 2 + 0.4;
      const spark = CreateBox(
        `blast-gate-spark-${String(i)}`,
        { width: 0.16, height: 0.16, depth: 0.9 },
        this.scene,
      );
      spark.parent = sparksNode;
      spark.position.set(Math.cos(ang) * 0.45, Math.sin(ang) * 0.45, -0.35);
      spark.rotation.set(Math.sin(ang) * 0.5, Math.cos(ang) * 0.5, ang);
      spark.material = sparkMat;
      spark.isPickable = false;
      this.ownedMeshes.push(spark);
    }

    return {
      root,
      leftLeaf,
      rightLeaf,
      statusLamp,
      statusMat,
      sparksNode,
      baseX: cx,
      baseZ: cz,
      halfSpan,
      lastOpen: null,
    };
  }

  private buildNests(): void {
    const moundMat = this.makeLitMat("fb-nest-mound-mat", "#22262B", {
      specular: 0.16,
      maxLights: 3,
      bucket: this.nestFallbackMaterials,
    });
    const craterMat = this.makeLitMat("nest-crater-mat", "#181B1F", {
      diffuseTexture: this.textures?.mudSludgeDiffuse ?? null,
      specular: 0.18,
      maxLights: 2,
    });
    const coreMat = this.makeEmissiveMat("nest-core-glow-mat", "#5CFF3B", {
      alpha: 0.85,
    });

    for (const spawn of this.layout.nestSpawns) {
      const root = new TransformNode(`nest-root-${spawn.id}`, this.scene);
      root.parent = this.worldRoot;
      root.position.set(spawn.x, 0, spawn.z);
      freezeNode(root);
      this.ownedNodes.push(root);

      const aliveGroup = new TransformNode(`nest-alive-${spawn.id}`, this.scene);
      aliveGroup.parent = root;
      freezeNode(aliveGroup);
      this.ownedNodes.push(aliveGroup);

      // Procedural fallback tendrils + mound (swapped cleanly when sludge-nest.glb loads)
      const mound = CreateCylinder(
        `fb-nest-mound-${spawn.id}`,
        { height: 2.2, diameterTop: 2.0, diameterBottom: 4.4, tessellation: 8 },
        this.scene,
      );
      mound.parent = aliveGroup;
      mound.position.y = 1.1;
      mound.material = moundMat;
      freezeMesh(mound);

      const fallbacks: AbstractMesh[] = [mound];
      for (let i = 0; i < 4; i += 1) {
        const ang = (i / 4) * Math.PI * 2 + 0.35;
        const tendril = CreateCylinder(
          `fb-nest-tendril-${spawn.id}-${String(i)}`,
          { height: 4.4, diameterTop: 0.22, diameterBottom: 0.72, tessellation: 6 },
          this.scene,
        );
        tendril.parent = aliveGroup;
        tendril.position.set(Math.cos(ang) * 1.35, 2.2, Math.sin(ang) * 1.35);
        tendril.rotation.z = -Math.cos(ang) * 0.32;
        tendril.rotation.x = Math.sin(ang) * 0.32;
        tendril.material = moundMat;
        freezeMesh(tendril);
        fallbacks.push(tendril);
      }

      // Bioluminescent pulsing core halo visible through fog
      const coreGlow = CreateSphere(
        `nest-core-halo-${spawn.id}`,
        { diameter: 1.45, segments: 10 },
        this.scene,
      );
      coreGlow.parent = aliveGroup;
      coreGlow.position.y = 2.05;
      coreGlow.material = coreMat;
      coreGlow.isPickable = false;
      this.ownedMeshes.push(coreGlow);

      // Destroyed crater remnant
      const craterMesh = CreateTorus(
        `nest-crater-${spawn.id}`,
        { diameter: 4.2, thickness: 0.75, tessellation: 14 },
        this.scene,
      );
      craterMesh.parent = root;
      craterMesh.position.y = 0.2;
      craterMesh.material = craterMat;
      freezeMesh(craterMesh);
      craterMesh.setEnabled(false);
      this.ownedMeshes.push(craterMesh);

      this.nestRigs.push({
        id: spawn.id,
        x: spawn.x,
        z: spawn.z,
        root,
        aliveGroup,
        craterMesh,
        coreGlow,
        fallbacks,
        instance: null,
        usingModel: false,
        lastDestroyed: null,
      });
    }
  }

  private buildBarrels(): void {
    const redMat = this.makeLitMat("fb-barrel-red-mat", "#D92B2B", {
      emissiveHex: "#3D0A0A",
      specular: 0.32,
      maxLights: 2,
      bucket: this.barrelFallbackMaterials,
    });
    const bandMat = this.makeEmissiveMat("fb-barrel-band-mat", "#FFCC33", {
      bucket: this.barrelFallbackMaterials,
    });

    const bodyProto = CreateCylinder(
      "fb-barrel-body-proto",
      { height: 1.18, diameter: 0.76, tessellation: 10 },
      this.scene,
    );
    bodyProto.material = redMat;
    bodyProto.isVisible = false;
    bodyProto.isPickable = false;
    this.barrelFallbackProtos.push(bodyProto);

    const bandProto = CreateCylinder(
      "fb-barrel-band-proto",
      { height: 0.18, diameter: 0.8, tessellation: 10 },
      this.scene,
    );
    bandProto.material = bandMat;
    bandProto.isVisible = false;
    bandProto.isPickable = false;
    this.barrelFallbackProtos.push(bandProto);

    for (const spawn of this.layout.barrelSpawns) {
      const root = new TransformNode(`barrel-root-${spawn.id}`, this.scene);
      root.parent = this.worldRoot;
      root.position.set(spawn.x, 0, spawn.z);
      freezeNode(root);
      this.ownedNodes.push(root);

      const body: InstancedMesh = bodyProto.createInstance(`fb-barrel-body-${spawn.id}`);
      body.parent = root;
      body.position.y = 0.59;
      freezeMesh(body);

      const band: InstancedMesh = bandProto.createInstance(`fb-barrel-band-${spawn.id}`);
      band.parent = root;
      band.position.y = 0.68;
      freezeMesh(band);

      this.barrelRigs.push({
        id: spawn.id,
        root,
        fallbacks: [body, band],
        instance: null,
        usingModel: false,
        lastExploded: null,
      });
    }
  }

  private buildCrates(): void {
    const crateMat = this.makeLitMat("fb-crate-olive-mat", "#4C5C34", {
      emissiveHex: "#111A09",
      specular: 0.2,
      maxLights: 3,
      bucket: this.crateFallbackMaterials,
    });
    const trimMat = this.makeLitMat("fb-crate-amber-trim-mat", "#F59E20", {
      emissiveHex: "#4A2D05",
      specular: 0.25,
      maxLights: 3,
      bucket: this.crateFallbackMaterials,
    });
    const beaconMat = this.makeEmissiveMat("crate-beacon-mat", "#32D94E", {
      alpha: 0.85,
    });

    const bodyProto = CreateBox(
      "fb-crate-body-proto",
      { width: 1.55, height: 0.88, depth: 1.02 },
      this.scene,
    );
    bodyProto.material = crateMat;
    bodyProto.isVisible = false;
    bodyProto.isPickable = false;
    this.crateFallbackProtos.push(bodyProto);

    const lidProto = CreateBox(
      "fb-crate-lid-proto",
      { width: 1.62, height: 0.16, depth: 1.08 },
      this.scene,
    );
    lidProto.material = trimMat;
    lidProto.isVisible = false;
    lidProto.isPickable = false;
    this.crateFallbackProtos.push(lidProto);

    const crateBeaconProto = CreateTorus(
      "crate-beacon-proto",
      { diameter: 1.4, thickness: 0.08, tessellation: 14 },
      this.scene,
    );
    crateBeaconProto.material = beaconMat;
    crateBeaconProto.isVisible = false;
    crateBeaconProto.isPickable = false;
    this.ownedMeshes.push(crateBeaconProto);

    for (const spawn of this.layout.crateSpawns) {
      const root = new TransformNode(`crate-root-${spawn.id}`, this.scene);
      root.parent = this.worldRoot;
      root.position.set(spawn.x, 0, spawn.z);
      freezeNode(root);
      this.ownedNodes.push(root);

      const body = bodyProto.createInstance(`fb-crate-body-${spawn.id}`);
      body.parent = root;
      body.position.y = 0.44;
      freezeMesh(body);

      const lid = lidProto.createInstance(`fb-crate-lid-${spawn.id}`);
      lid.parent = root;
      lid.position.y = 0.92;
      freezeMesh(lid);

      const beaconRing = crateBeaconProto.createInstance(`crate-beacon-${spawn.id}`);
      beaconRing.parent = root;
      beaconRing.position.y = 1.65;
      beaconRing.isPickable = false;
      this.ownedMeshes.push(beaconRing);

      this.crateRigs.push({
        id: spawn.id,
        root,
        beaconRing,
        fallbacks: [body, lid],
        instance: null,
        usingModel: false,
        lastAvailable: null,
      });
    }
  }

  private buildExtractionBeacon(): ExtractionRig {
    const ex = this.layout.extractionCenter.x;
    const ez = this.layout.extractionCenter.z;
    const radius = this.layout.extractionCenter.radius;

    const root = new TransformNode("extraction-beacon-root", this.scene);
    root.parent = this.worldRoot;
    root.position.set(ex, 0, ez);
    root.setEnabled(false);
    this.ownedNodes.push(root);

    const ringMat = this.makeEmissiveMat("extraction-ring-mat", "#F59E20", {
      alpha: 0.85,
      freeze: false,
    });
    const beamMat = this.makeEmissiveMat("extraction-beam-mat", "#3DE8FF", {
      alpha: 0.24,
      backFaceCulling: false,
    });
    const flareMat = this.makeEmissiveMat("extraction-flare-mat", "#FF8A1F");

    const ringMesh = CreateTorus(
      "extraction-zone-ring",
      { diameter: radius * 2, thickness: 0.34, tessellation: 36 },
      this.scene,
    );
    ringMesh.parent = root;
    ringMesh.position.y = 0.22;
    ringMesh.material = ringMat;
    ringMesh.isPickable = false;
    this.ownedMeshes.push(ringMesh);

    const beamMesh = CreateCylinder(
      "extraction-sky-beam",
      { height: 48, diameterTop: 2.2, diameterBottom: 4.8, tessellation: 14 },
      this.scene,
    );
    beamMesh.parent = root;
    beamMesh.position.y = 24;
    beamMesh.material = beamMat;
    beamMesh.isPickable = false;
    this.ownedMeshes.push(beamMesh);

    // 4 burning amber dusk flares marking helipad corners
    const flareProto = CreateCylinder(
      "extraction-flare-proto",
      { height: 1.5, diameterTop: 0.08, diameterBottom: 0.65, tessellation: 8 },
      this.scene,
    );
    flareProto.material = flareMat;
    flareProto.isVisible = false;
    flareProto.isPickable = false;
    this.ownedMeshes.push(flareProto);

    const flareMeshes: InstancedMesh[] = [];
    const flareAngles = [0.78, 2.35, 3.92, 5.5];
    for (let i = 0; i < flareAngles.length; i += 1) {
      const ang = flareAngles[i] ?? 0;
      const flare = flareProto.createInstance(`extraction-flare-${String(i)}`);
      flare.parent = root;
      flare.position.set(Math.cos(ang) * 11.2, 0.78, Math.sin(ang) * 11.2);
      flare.isPickable = false;
      this.ownedMeshes.push(flare);
      flareMeshes.push(flare);
    }

    return {
      root,
      ringMesh,
      ringMat,
      beamMesh,
      flareMeshes,
      lastVisible: null,
      lastInside: null,
    };
  }

  private disposeFallbackResources(protos: Mesh[], materials: StandardMaterial[]): void {
    for (const proto of protos) {
      proto.dispose();
    }
    protos.length = 0;
    for (const mat of materials) {
      mat.dispose(false, false);
    }
    materials.length = 0;
  }

  rebuildFromModels(): void {
    if (this.disposed || !this.built) {
      return;
    }

    // 1. Dead Pines
    if (this.catalog.isLoaded("dead-pine")) {
      for (const rig of this.pineRigs) {
        if (rig.usingModel) continue;
        const inst = this.catalog.instantiate("dead-pine", {
          namePrefix: `glb-${rig.prop.id}`,
          freezeWorldMatrix: false,
        });
        if (!inst) continue;
        inst.root.parent = rig.root;
        inst.root.position.set(0, 0, 0);
        inst.freeze();
        rig.instance = inst;
        rig.usingModel = true;
        for (const fb of rig.fallbacks) {
          fb.dispose();
        }
        rig.fallbacks.length = 0;
      }
      if (
        (this.pineFallbackProtos.length > 0 || this.pineFallbackMaterials.length > 0) &&
        this.pineRigs.every((rig) => rig.usingModel)
      ) {
        this.disposeFallbackResources(this.pineFallbackProtos, this.pineFallbackMaterials);
      }
    }

    // 2. Winch Pylons
    if (this.catalog.isLoaded("winch-pylon")) {
      for (const rig of this.pylonRigs) {
        if (rig.usingModel) continue;
        const inst = this.catalog.instantiate("winch-pylon", {
          namePrefix: `glb-${rig.anchor.id}`,
          freezeWorldMatrix: false,
        });
        if (!inst) continue;
        inst.root.parent = rig.root;
        inst.root.position.set(0, 0, 0);
        inst.freeze();
        rig.instance = inst;
        rig.usingModel = true;
        for (const fb of rig.fallbacks) {
          fb.dispose();
        }
        rig.fallbacks.length = 0;
      }
      if (
        (this.pylonFallbackProtos.length > 0 || this.pylonFallbackMaterials.length > 0) &&
        this.pylonRigs.every((rig) => rig.usingModel)
      ) {
        this.disposeFallbackResources(this.pylonFallbackProtos, this.pylonFallbackMaterials);
      }
    }

    // 3. Sludge Tendril Nests
    if (this.catalog.isLoaded("sludge-nest")) {
      for (const rig of this.nestRigs) {
        if (rig.usingModel) continue;
        const inst = this.catalog.instantiate("sludge-nest", {
          namePrefix: `glb-${rig.id}`,
          freezeWorldMatrix: false,
        });
        if (!inst) continue;
        inst.root.parent = rig.aliveGroup;
        inst.root.position.set(0, 0, 0);
        inst.freeze();
        rig.instance = inst;
        rig.usingModel = true;
        for (const fb of rig.fallbacks) {
          fb.dispose();
        }
        rig.fallbacks.length = 0;
      }
      if (this.nestFallbackMaterials.length > 0 && this.nestRigs.every((rig) => rig.usingModel)) {
        this.disposeFallbackResources([], this.nestFallbackMaterials);
      }
    }

    // 4. Explosive Red Barrels
    if (this.catalog.isLoaded("explosive-barrel")) {
      for (const rig of this.barrelRigs) {
        if (rig.usingModel) continue;
        const inst = this.catalog.instantiate("explosive-barrel", {
          namePrefix: `glb-${rig.id}`,
          freezeWorldMatrix: false,
        });
        if (!inst) continue;
        inst.root.parent = rig.root;
        inst.root.position.set(0, 0, 0);
        inst.freeze();
        rig.instance = inst;
        rig.usingModel = true;
        for (const fb of rig.fallbacks) {
          fb.dispose();
        }
        rig.fallbacks.length = 0;
      }
      if (
        (this.barrelFallbackProtos.length > 0 || this.barrelFallbackMaterials.length > 0) &&
        this.barrelRigs.every((rig) => rig.usingModel)
      ) {
        this.disposeFallbackResources(this.barrelFallbackProtos, this.barrelFallbackMaterials);
      }
    }

    // 5. Military Supply Crates (floating beaconRing remains on rig.root)
    if (this.catalog.isLoaded("supply-crate")) {
      for (const rig of this.crateRigs) {
        if (rig.usingModel) continue;
        const inst = this.catalog.instantiate("supply-crate", {
          namePrefix: `glb-${rig.id}`,
          freezeWorldMatrix: false,
        });
        if (!inst) continue;
        inst.root.parent = rig.root;
        inst.root.position.set(0, 0, 0);
        inst.freeze();
        rig.instance = inst;
        rig.usingModel = true;
        for (const fb of rig.fallbacks) {
          fb.dispose();
        }
        rig.fallbacks.length = 0;
      }
      if (
        (this.crateFallbackProtos.length > 0 || this.crateFallbackMaterials.length > 0) &&
        this.crateRigs.every((rig) => rig.usingModel)
      ) {
        this.disposeFallbackResources(this.crateFallbackProtos, this.crateFallbackMaterials);
      }
    }

    // 6. Colossal Sludge Tendril Arches (authored 9.5m tall x 15.8m wide, bottom-center pivot)
    if (this.catalog.isLoaded("tendril-arch")) {
      for (const rig of this.tendrilArchRigs) {
        if (rig.usingModel) continue;
        const inst = this.catalog.instantiate("tendril-arch", {
          namePrefix: `glb-${rig.prop.id}`,
          freezeWorldMatrix: false,
        });
        if (!inst) continue;
        inst.root.parent = rig.root;
        inst.root.position.set(0, 0, 0);
        inst.freeze();
        rig.instance = inst;
        rig.usingModel = true;
        for (const fb of rig.fallbacks) {
          fb.dispose();
        }
        rig.fallbacks.length = 0;
      }
      if (
        this.tendrilArchFallbackMaterials.length > 0 &&
        this.tendrilArchRigs.every((rig) => rig.usingModel)
      ) {
        this.disposeFallbackResources([], this.tendrilArchFallbackMaterials);
      }
    }
  }

  sync(sim: ToxicCommandoSimulation): void {
    if (this.disposed || !this.built || !this.blastGate || !this.extraction) {
      return;
    }

    const gate = this.blastGate;
    const extraction = this.extraction;

    if (sim.worldRevision !== this.lastWorldRevision) {
      this.lastWorldRevision = sim.worldRevision;
      gate.lastOpen = null;
      extraction.lastVisible = null;
      extraction.lastInside = null;
      for (const nest of this.nestRigs) nest.lastDestroyed = null;
      for (const barrel of this.barrelRigs) barrel.lastExploded = null;
      for (const crate of this.crateRigs) crate.lastAvailable = null;
    }

    const t = sim.visualTimeSec;

    // 1. Maverick Headlight PointLight follows front bullbar
    const veh = sim.vehicle;
    const hFx = Math.sin(veh.yaw);
    const hFz = Math.cos(veh.yaw);
    this.headlightGlowLight.position.set(veh.x + hFx * 3.8, 1.4, veh.z + hFz * 3.8);
    const headlightsOn = veh.disabledSec <= 0;
    if (this.headlightGlowLight.isEnabled() !== headlightsOn) {
      this.headlightGlowLight.setEnabled(headlightsOn);
    }

    // 2. Dynamic FX PointLight (explosions > EMP > muzzle flash; strictly disabled when idle!)
    const latestExplosion =
      sim.explosions.length > 0 ? sim.explosions[sim.explosions.length - 1] : undefined;
    if (latestExplosion) {
      const ratio =
        latestExplosion.maxTtlSec > 0
          ? Math.max(0, latestExplosion.ttlSec / latestExplosion.maxTtlSec)
          : 0;
      this.fxPointLight.position.set(latestExplosion.x, latestExplosion.y + 1.2, latestExplosion.z);
      this.fxPointLight.diffuse.copyFrom(this.fxColorExplosion);
      this.fxPointLight.intensity = 2.8 * ratio;
      this.fxPointLight.range = Math.max(16, latestExplosion.radius * 3.2);
      if (!this.fxPointLight.isEnabled()) this.fxPointLight.setEnabled(true);
    } else if (veh.empFlashSec > 0) {
      this.fxPointLight.position.set(veh.x, 1.8, veh.z);
      this.fxPointLight.diffuse.copyFrom(this.fxColorEmp);
      this.fxPointLight.intensity = 2.4 * Math.min(1, veh.empFlashSec * 2.5);
      this.fxPointLight.range = 24;
      if (!this.fxPointLight.isEnabled()) this.fxPointLight.setEnabled(true);
    } else if (sim.mode === "playing" && sim.player.inVehicle && veh.turretCooldownSec > 0.045) {
      const tfx = Math.sin(veh.turretYaw);
      const tfz = Math.cos(veh.turretYaw);
      this.fxPointLight.position.set(veh.x + tfx * 1.8, 2.6, veh.z + tfz * 1.8);
      this.fxPointLight.diffuse.copyFrom(this.fxColorMuzzle);
      this.fxPointLight.intensity = 1.45;
      this.fxPointLight.range = 16;
      if (!this.fxPointLight.isEnabled()) this.fxPointLight.setEnabled(true);
    } else if (
      sim.mode === "playing" &&
      !sim.player.inVehicle &&
      sim.player.reloadingSec <= 0 &&
      (sim.player.recoilKick > 0.28 ||
        (sim.player.activeWeapon === "flamethrower" &&
          (sim.player.fireCooldownSec > 0 || sim.player.recoilKick > 0.04)))
    ) {
      const fx = Math.sin(sim.player.yaw);
      const fz = Math.cos(sim.player.yaw);
      this.fxPointLight.position.set(
        sim.player.x + fx * 1.4,
        sim.player.y + 1.5,
        sim.player.z + fz * 1.4,
      );
      this.fxPointLight.diffuse.copyFrom(
        sim.player.activeWeapon === "flamethrower" ? this.fxColorExplosion : this.fxColorMuzzle,
      );
      this.fxPointLight.intensity =
        sim.player.activeWeapon === "flamethrower" ? 1.5 : 1.4 * sim.player.recoilKick;
      this.fxPointLight.range = 14;
      if (!this.fxPointLight.isEnabled()) this.fxPointLight.setEnabled(true);
    } else if (this.fxPointLight.isEnabled()) {
      this.fxPointLight.intensity = 0;
      this.fxPointLight.setEnabled(false);
    }

    // 3. Blast Gate (shakes & sparks while winched, parts open when breached)
    if (gate.lastOpen !== sim.blastGateOpen) {
      gate.lastOpen = sim.blastGateOpen;
      gate.statusMat.emissiveColor.copyFrom(
        sim.blastGateOpen ? this.gateOpenColor : this.gateLockedColor,
      );
    }
    if (sim.blastGateOpen) {
      gate.root.position.set(gate.baseX, 0, gate.baseZ);
      gate.leftLeaf.position.set(-gate.halfSpan * 1.38, 0, 1.2);
      gate.leftLeaf.rotation.y = -0.35;
      gate.rightLeaf.position.set(gate.halfSpan * 1.38, 0, 1.2);
      gate.rightLeaf.rotation.y = 0.35;
      if (gate.sparksNode.isEnabled()) gate.sparksNode.setEnabled(false);
    } else {
      const pulling = veh.winchActive && veh.winchPullingGate;
      const shakeX = pulling ? Math.sin(t * 58) * 0.14 : 0;
      const shakeZ = pulling ? Math.cos(t * 64) * 0.12 : 0;
      gate.root.position.set(gate.baseX + shakeX, 0, gate.baseZ + shakeZ);
      gate.leftLeaf.position.set(-gate.halfSpan * 0.5, 0, 0);
      gate.leftLeaf.rotation.y = 0;
      gate.rightLeaf.position.set(gate.halfSpan * 0.5, 0, 0);
      gate.rightLeaf.rotation.y = 0;
      if (gate.sparksNode.isEnabled() !== pulling) {
        gate.sparksNode.setEnabled(pulling);
      }
      if (pulling) {
        gate.sparksNode.rotation.z = t * 24;
        const sc = 0.8 + Math.sin(t * 42) * 0.35;
        gate.sparksNode.scaling.set(sc, sc, sc);
      }
    }

    // 4. Winch Pylon beacon pulse (highlights active winch anchor!)
    for (let i = 0; i < this.pylonRigs.length; i += 1) {
      const pylon = this.pylonRigs[i];
      if (!pylon) continue;
      const locked = veh.winchActive && veh.winchAnchorId === pylon.anchor.id;
      const pulse = locked ? 1.45 + Math.sin(t * 16) * 0.25 : 0.95 + Math.sin(t * 3.2 + i) * 0.12;
      pylon.beaconRing.scaling.set(pulse, pulse, pulse);
      pylon.beaconRing.rotation.y = t * (locked ? 5.2 : 1.1) + i;
    }

    // 5. Sludge Tendril Nests
    for (let i = 0; i < this.nestRigs.length; i += 1) {
      const rig = this.nestRigs[i];
      const state = sim.nests[i];
      if (!rig || !state) continue;

      if (rig.lastDestroyed !== state.destroyed) {
        rig.lastDestroyed = state.destroyed;
        rig.aliveGroup.setEnabled(!state.destroyed);
        rig.craterMesh.setEnabled(state.destroyed);
      }
      if (!state.destroyed) {
        const hitBoost = state.hitFlashSec > 0 ? 1.35 : 1.0;
        const pulse = (0.92 + Math.sin(t * 4.5 + i * 1.4) * 0.12) * hitBoost;
        rig.coreGlow.scaling.set(pulse, pulse, pulse);
      }
    }

    // 6. Explosive Red Barrels
    for (let i = 0; i < this.barrelRigs.length; i += 1) {
      const rig = this.barrelRigs[i];
      const state = sim.barrels[i];
      if (!rig || !state) continue;
      if (rig.lastExploded !== state.exploded) {
        rig.lastExploded = state.exploded;
        rig.root.setEnabled(!state.exploded);
      }
    }

    // 7. Supply Crates
    for (let i = 0; i < this.crateRigs.length; i += 1) {
      const rig = this.crateRigs[i];
      const state = sim.crates[i];
      if (!rig || !state) continue;
      if (rig.lastAvailable !== state.available) {
        rig.lastAvailable = state.available;
        rig.root.setEnabled(state.available);
      }
      if (state.available) {
        rig.beaconRing.rotation.y = t * 2.2 + i;
        rig.beaconRing.position.y = 1.62 + Math.sin(t * 3.6 + i) * 0.14;
      }
    }

    // 8. Extraction Helipad Ring, Flares & Sky Beacon
    const showExtraction = sim.stage === "extraction";
    if (extraction.lastVisible !== showExtraction) {
      extraction.lastVisible = showExtraction;
      extraction.root.setEnabled(showExtraction);
    }
    if (showExtraction) {
      if (extraction.lastInside !== sim.extractionInside) {
        extraction.lastInside = sim.extractionInside;
        extraction.ringMat.emissiveColor.copyFrom(
          sim.extractionInside ? this.extractInsideColor : this.extractOutsideColor,
        );
      }
      const beamPulse = 0.88 + Math.sin(t * 5.5) * 0.14;
      extraction.beamMesh.scaling.set(beamPulse, 1, beamPulse);
      for (let i = 0; i < extraction.flareMeshes.length; i += 1) {
        const flare = extraction.flareMeshes[i];
        if (!flare) continue;
        const fy = 0.85 + Math.sin(t * 18 + i * 1.9) * 0.25;
        flare.scaling.set(1, fy, 1);
      }
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    for (const rig of this.pineRigs) {
      rig.instance?.dispose();
      rig.instance = null;
      for (const fb of rig.fallbacks) fb.dispose();
      rig.fallbacks.length = 0;
    }
    this.pineRigs.length = 0;

    for (const rig of this.pylonRigs) {
      rig.instance?.dispose();
      rig.instance = null;
      for (const fb of rig.fallbacks) fb.dispose();
      rig.fallbacks.length = 0;
    }
    this.pylonRigs.length = 0;

    for (const rig of this.nestRigs) {
      rig.instance?.dispose();
      rig.instance = null;
      for (const fb of rig.fallbacks) fb.dispose();
      rig.fallbacks.length = 0;
    }
    this.nestRigs.length = 0;

    for (const rig of this.barrelRigs) {
      rig.instance?.dispose();
      rig.instance = null;
      for (const fb of rig.fallbacks) fb.dispose();
      rig.fallbacks.length = 0;
    }
    this.barrelRigs.length = 0;

    for (const rig of this.crateRigs) {
      rig.instance?.dispose();
      rig.instance = null;
      for (const fb of rig.fallbacks) fb.dispose();
      rig.fallbacks.length = 0;
    }
    this.crateRigs.length = 0;

    for (const rig of this.tendrilArchRigs) {
      rig.instance?.dispose();
      rig.instance = null;
      for (const fb of rig.fallbacks) fb.dispose();
      rig.fallbacks.length = 0;
    }
    this.tendrilArchRigs.length = 0;

    this.disposeFallbackResources(this.pineFallbackProtos, this.pineFallbackMaterials);
    this.disposeFallbackResources(this.pylonFallbackProtos, this.pylonFallbackMaterials);
    this.disposeFallbackResources([], this.nestFallbackMaterials);
    this.disposeFallbackResources(this.barrelFallbackProtos, this.barrelFallbackMaterials);
    this.disposeFallbackResources(this.crateFallbackProtos, this.crateFallbackMaterials);
    this.disposeFallbackResources([], this.tendrilArchFallbackMaterials);

    for (const mesh of this.ownedMeshes) {
      mesh.dispose();
    }
    this.ownedMeshes.length = 0;

    for (const node of this.ownedNodes) {
      node.dispose();
    }
    this.ownedNodes.length = 0;

    for (const mat of this.ownedMaterials) {
      mat.dispose(false, false);
    }
    this.ownedMaterials.length = 0;

    this.textures?.dispose();
    this.textures = null;
    this.blastGate = null;
    this.extraction = null;

    this.ambientLight.dispose();
    this.moonLight.dispose();
    this.headlightGlowLight.dispose();
    this.fxPointLight.dispose();
  }
}
