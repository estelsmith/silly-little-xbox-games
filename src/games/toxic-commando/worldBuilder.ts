import "@babylonjs/core/Meshes/instancedMesh";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import type { ToxicModelCatalog } from "./modelCatalog.ts";
import type { ToxicCommandoSimulation } from "./simulation.ts";
import type { BoxColliderDef, PropPlacementDef, WinchAnchorDef, WorldLayout } from "./types.ts";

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
  lastExploded: boolean | null;
}

interface CrateRig {
  readonly id: string;
  readonly root: TransformNode;
  readonly beaconRing: InstancedMesh;
  lastAvailable: boolean | null;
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

function freezeMesh(mesh: AbstractMesh): void {
  mesh.isPickable = false;
  mesh.computeWorldMatrix(true);
  mesh.freezeWorldMatrix();
}

function freezeNode(node: TransformNode): void {
  node.computeWorldMatrix(true);
  node.freezeWorldMatrix();
}

export class ToxicWorldRenderer {
  private readonly scene: Scene;
  private readonly layout: WorldLayout;
  private readonly catalog: ToxicModelCatalog;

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

  private readonly pineRigs: PineRig[] = [];
  private readonly pylonRigs: PylonRig[] = [];
  private readonly nestRigs: NestRig[] = [];
  private readonly barrelRigs: BarrelRig[] = [];
  private readonly crateRigs: CrateRig[] = [];
  private readonly blastGate: BlastGateRig;
  private readonly extraction: ExtractionRig;

  private readonly fxColorExplosion = Color3.FromHexString("#FF7A14");
  private readonly fxColorEmp = Color3.FromHexString("#3DE8FF");
  private readonly fxColorMuzzle = Color3.FromHexString("#FFBC42");
  private readonly gateLockedColor = Color3.FromHexString("#FF2E2E");
  private readonly gateOpenColor = Color3.FromHexString("#32D94E");
  private readonly extractInsideColor = Color3.FromHexString("#3DE8FF");
  private readonly extractOutsideColor = Color3.FromHexString("#F59E20");

  private lastWorldRevision = -1;
  private disposed = false;

  constructor(scene: Scene, layout: WorldLayout, catalog: ToxicModelCatalog) {
    this.scene = scene;
    this.layout = layout;
    this.catalog = catalog;

    // Cold twilight slate-blue fog & clearColor (crisp 10-foot silhouette separation)
    scene.clearColor = new Color4(0.11, 0.16, 0.22, 1);
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = 0.0085;
    scene.fogColor = new Color3(0.16, 0.23, 0.31);

    // 4-light maximum budget
    this.ambientLight = new HemisphericLight("toxic-hemi", new Vector3(0, 1, 0), scene);
    this.ambientLight.diffuse = Color3.FromHexString("#7FA4C4");
    this.ambientLight.groundColor = Color3.FromHexString("#2A333E");
    this.ambientLight.specular = Color3.FromHexString("#47627A");
    this.ambientLight.intensity = 0.78;

    this.moonLight = new DirectionalLight("toxic-moon", new Vector3(-0.38, -0.82, 0.42), scene);
    this.moonLight.diffuse = Color3.FromHexString("#A8D0F0");
    this.moonLight.specular = Color3.FromHexString("#C4E0F8");
    this.moonLight.intensity = 0.95;

    this.headlightGlowLight = new PointLight(
      "toxic-maverick-headlights",
      new Vector3(layout.maverickSpawn.x, 1.4, layout.maverickSpawn.z + 3.6),
      scene,
    );
    this.headlightGlowLight.diffuse = Color3.FromHexString("#E8F4FF");
    this.headlightGlowLight.specular = Color3.FromHexString("#D8EEFF");
    this.headlightGlowLight.intensity = 1.35;
    this.headlightGlowLight.range = 32;

    this.fxPointLight = new PointLight("toxic-fx-flash", new Vector3(0, 2, 0), scene);
    this.fxPointLight.diffuse = this.fxColorMuzzle.clone();
    this.fxPointLight.intensity = 0;
    this.fxPointLight.range = 18;
    this.fxPointLight.setEnabled(false);

    this.worldRoot = new TransformNode("toxic-world-root", scene);
    this.ownedNodes.push(this.worldRoot);

    this.buildSkyAndTerrain();
    this.buildMudZonesAndPads();
    this.buildPerimeterCliffs();
    this.buildStaticColliders();
    this.buildPropsAndPylons();
    this.blastGate = this.buildBlastGate();
    this.buildNests();
    this.buildBarrels();
    this.buildCrates();
    this.extraction = this.buildExtractionBeacon();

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
      readonly specularPower?: number;
      readonly emissiveHex?: string;
      readonly maxLights?: number;
      readonly alpha?: number;
      readonly freeze?: boolean;
      readonly bucket?: StandardMaterial[];
    } = {},
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.diffuseColor = Color3.FromHexString(diffuseHex);
    const spec = options.specular ?? 0.14;
    mat.specularColor = new Color3(spec, spec, spec);
    mat.specularPower = options.specularPower ?? 24;
    if (options.emissiveHex) {
      mat.emissiveColor = Color3.FromHexString(options.emissiveHex);
    }
    if (options.alpha !== undefined) {
      mat.alpha = options.alpha;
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
      readonly alpha?: number;
      readonly backFaceCulling?: boolean;
      readonly freeze?: boolean;
    } = {},
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.disableLighting = true;
    mat.emissiveColor = Color3.FromHexString(emissiveHex);
    if (options.alpha !== undefined) {
      mat.alpha = options.alpha;
    }
    if (options.backFaceCulling !== undefined) {
      mat.backFaceCulling = options.backFaceCulling;
    }
    if (options.freeze !== false) {
      mat.freeze();
    }
    this.ownedMaterials.push(mat);
    return mat;
  }

  private buildSkyAndTerrain(): void {
    // Inverted sky dome (pure emissive steel-blue twilight backdrop)
    const skyMat = this.makeEmissiveMat("toxic-sky-dome-mat", "#223244", {
      backFaceCulling: false,
    });
    const skyDome = CreateSphere("toxic-sky-dome", { diameter: 360, segments: 12 }, this.scene);
    skyDome.parent = this.worldRoot;
    skyDome.material = skyMat;
    skyDome.applyFog = false;
    freezeMesh(skyDome);
    this.ownedMeshes.push(skyDome);

    // Subtle glowing twilight horizon mist band framing distant tree/tendril silhouettes
    const horizonMat = this.makeEmissiveMat("toxic-horizon-band-mat", "#364F67", {
      alpha: 0.45,
      backFaceCulling: false,
    });
    const horizonBand = CreateCylinder(
      "toxic-horizon-band",
      { height: 28, diameter: 250, tessellation: 24, hasRings: false },
      this.scene,
    );
    horizonBand.parent = this.worldRoot;
    horizonBand.position.y = 12;
    horizonBand.material = horizonMat;
    horizonBand.applyFog = false;
    freezeMesh(horizonBand);
    this.ownedMeshes.push(horizonBand);

    // Unindexed frozen flat-shaded valley ground (Babylon guardrail: isUnIndexed + updatable: false + freeze)
    const groundMat = this.makeLitMat("toxic-ground-mat", "#322921", {
      specular: 0.12,
      specularPower: 18,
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
      specular: 0.16,
      maxLights: 3,
    });
    const roadMat = this.makeLitMat("toxic-road-mat", "#3A3129", {
      specular: 0.1,
      maxLights: 3,
    });
    const stripeMat = this.makeLitMat("toxic-stripe-mat", "#D9A438", {
      emissiveHex: "#4D370A",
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
    for (const sx of [-1, 1]) {
      const stripe = CreateBox(
        `outpost-bay-stripe-${String(sx)}`,
        { width: 0.32, height: 0.03, depth: 8.5 },
        this.scene,
      );
      stripe.parent = this.worldRoot;
      stripe.position.set(
        this.layout.maverickSpawn.x + sx * 2.4,
        0.042,
        this.layout.maverickSpawn.z,
      );
      stripe.rotation.y = this.layout.maverickSpawn.yaw;
      stripe.material = stripeMat;
      freezeMesh(stripe);
      this.ownedMeshes.push(stripe);
    }

    // Northbound gravel/dirt track spine connecting Outpost -> Blast Gate -> Drill Site -> Crater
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
      road.material = roadMat;
      freezeMesh(road);
      this.ownedMeshes.push(road);
    }

    // Glossy black-brown Toxic Mud Bogs (layout.mudZones)
    const mudBankMat = this.makeLitMat("toxic-mud-bank-mat", "#2B211A", {
      specular: 0.22,
      specularPower: 28,
      maxLights: 3,
    });
    const mudSludgeMat = new StandardMaterial("toxic-mud-sludge-mat", this.scene);
    mudSludgeMat.diffuseColor = Color3.FromHexString("#14191F");
    mudSludgeMat.specularColor = Color3.FromHexString("#6D8FA3");
    mudSludgeMat.specularPower = 72;
    mudSludgeMat.emissiveColor = Color3.FromHexString("#0B1712");
    mudSludgeMat.maxSimultaneousLights = 3;
    mudSludgeMat.freeze();
    this.ownedMaterials.push(mudSludgeMat);

    const mudRimMat = this.makeEmissiveMat("toxic-mud-rim-mat", "#32D94E", {
      alpha: 0.42,
    });

    for (const zone of this.layout.mudZones) {
      const bank = CreateDisc(`mud-bank-${zone.id}`, { radius: 1, tessellation: 24 }, this.scene);
      bank.parent = this.worldRoot;
      bank.rotation.x = Math.PI * 0.5;
      bank.position.set(zone.x, 0.025, zone.z);
      bank.scaling.set(zone.radiusX * 1.06, zone.radiusZ * 1.06, 1);
      bank.material = mudBankMat;
      freezeMesh(bank);
      this.ownedMeshes.push(bank);

      const sludge = CreateDisc(
        `mud-sludge-${zone.id}`,
        { radius: 1, tessellation: 24 },
        this.scene,
      );
      sludge.parent = this.worldRoot;
      sludge.rotation.x = Math.PI * 0.5;
      sludge.position.set(zone.x, 0.04, zone.z);
      sludge.scaling.set(zone.radiusX * 0.94, zone.radiusZ * 0.94, 1);
      sludge.material = mudSludgeMat;
      freezeMesh(sludge);
      this.ownedMeshes.push(sludge);

      const rim = CreateTorus(
        `mud-rim-${zone.id}`,
        { diameter: 2, thickness: 0.045, tessellation: 28 },
        this.scene,
      );
      rim.parent = this.worldRoot;
      rim.position.set(zone.x, 0.055, zone.z);
      rim.scaling.set(zone.radiusX * 0.96, 1, zone.radiusZ * 0.96);
      rim.material = mudRimMat;
      freezeMesh(rim);
      this.ownedMeshes.push(rim);
    }

    // Zone 4 Sludge Pit Crater glowing fissures & Extraction Helipad ("H")
    const craterBase = CreateDisc("sludge-pit-basin", { radius: 20, tessellation: 24 }, this.scene);
    craterBase.parent = this.worldRoot;
    craterBase.rotation.x = Math.PI * 0.5;
    craterBase.position.set(0, 0.026, 60);
    craterBase.material = mudSludgeMat;
    freezeMesh(craterBase);
    this.ownedMeshes.push(craterBase);

    const fissureMat = this.makeEmissiveMat("toxic-fissure-mat", "#48F05A", { alpha: 0.72 });
    const fissureAngles = [-0.85, -0.22, 0.45, 1.18, 2.05, 2.75];
    for (let i = 0; i < fissureAngles.length; i += 1) {
      const ang = fissureAngles[i] ?? 0;
      const fissure = CreateBox(
        `sludge-fissure-${String(i)}`,
        { width: 0.45, height: 0.03, depth: 11.5 },
        this.scene,
      );
      fissure.parent = this.worldRoot;
      fissure.position.set(Math.cos(ang) * 7.5, 0.048, 60 + Math.sin(ang) * 6.5);
      fissure.rotation.y = ang + 0.5;
      fissure.material = fissureMat;
      freezeMesh(fissure);
      this.ownedMeshes.push(fissure);
    }

    // Extraction Helipad concrete disc & painted yellow H
    const ex = this.layout.extractionCenter.x;
    const ez = this.layout.extractionCenter.z;
    const helipad = CreateDisc(
      "extraction-helipad-pad",
      { radius: 11.5, tessellation: 24 },
      this.scene,
    );
    helipad.parent = this.worldRoot;
    helipad.rotation.x = Math.PI * 0.5;
    helipad.position.set(ex, 0.045, ez);
    helipad.material = concreteMat;
    freezeMesh(helipad);
    this.ownedMeshes.push(helipad);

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
      bar.material = stripeMat;
      freezeMesh(bar);
      this.ownedMeshes.push(bar);
    }
  }

  private buildPerimeterCliffs(): void {
    const cliffMat = this.makeLitMat("toxic-cliff-mat", "#28323D", {
      specular: 0.08,
      maxLights: 2,
    });
    const cliffProto = CreateBox(
      "toxic-cliff-proto",
      { width: 1, height: 1, depth: 1 },
      this.scene,
    );
    cliffProto.material = cliffMat;
    cliffProto.isVisible = false;
    cliffProto.isPickable = false;
    this.ownedMeshes.push(cliffProto);

    const half = this.layout.arenaHalfExtent + 3.5;
    const segSpan = 16;
    let idx = 0;
    for (let pos = -half; pos <= half; pos += segSpan) {
      const h1 = 8 + ((idx * 5) % 7);
      const h2 = 9 + ((idx * 3) % 6);
      // North & South ridges
      for (const sz of [-1, 1]) {
        const inst = cliffProto.createInstance(`cliff-ns-${String(idx)}-${String(sz)}`);
        inst.parent = this.worldRoot;
        inst.position.set(pos, h1 * 0.45, sz * half);
        inst.scaling.set(segSpan + 2.5, h1, 6.5);
        freezeMesh(inst);
        this.ownedMeshes.push(inst);
      }
      // West & East ridges
      for (const sx of [-1, 1]) {
        const inst = cliffProto.createInstance(`cliff-we-${String(idx)}-${String(sx)}`);
        inst.parent = this.worldRoot;
        inst.position.set(sx * half, h2 * 0.45, pos);
        inst.scaling.set(6.5, h2, segSpan + 2.5);
        freezeMesh(inst);
        this.ownedMeshes.push(inst);
      }
      idx += 1;
    }
  }

  private buildStaticColliders(): void {
    const wallMat = this.makeLitMat("toxic-wall-mat", "#495461", {
      specular: 0.16,
      maxLights: 2,
    });
    const buildingMat = this.makeLitMat("toxic-building-mat", "#3B4652", {
      specular: 0.2,
      maxLights: 3,
    });
    const steelTrimMat = this.makeLitMat("toxic-trim-steel-mat", "#262D35", {
      specular: 0.35,
      maxLights: 2,
    });
    const barrierMat = this.makeLitMat("toxic-barrier-mat", "#5B6673", {
      specular: 0.15,
      maxLights: 2,
    });
    const hazardOrangeMat = this.makeEmissiveMat("toxic-reflector-orange", "#FF6B1A");
    const beaconAmberMat = this.makeEmissiveMat("toxic-building-amber", "#F59E20");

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
      mesh.material =
        box.kind === "wall" ? wallMat : box.kind === "building" ? buildingMat : barrierMat;
      freezeMesh(mesh);
      this.ownedMeshes.push(mesh);

      if (box.kind === "wall") {
        // Steel top coping cap & gate-side reinforced pillar
        const cap = CreateBox(
          `wall-cap-${box.id}`,
          { width: w + 0.2, height: 0.35, depth: d + 0.4 },
          this.scene,
        );
        cap.parent = this.worldRoot;
        cap.position.set(cx, box.height + 0.15, cz);
        cap.material = steelTrimMat;
        freezeMesh(cap);
        this.ownedMeshes.push(cap);
      } else if (box.kind === "building") {
        // Roof cornice + amber warning lamp for skyline landmark pop
        const roof = CreateBox(
          `bldg-roof-${box.id}`,
          { width: w + 0.4, height: 0.38, depth: d + 0.4 },
          this.scene,
        );
        roof.parent = this.worldRoot;
        roof.position.set(cx, box.height + 0.18, cz);
        roof.material = steelTrimMat;
        freezeMesh(roof);
        this.ownedMeshes.push(roof);

        const lamp = CreateSphere(
          `bldg-lamp-${box.id}`,
          { diameter: 0.42, segments: 6 },
          this.scene,
        );
        lamp.parent = this.worldRoot;
        lamp.position.set(cx, box.height + 0.58, cz);
        lamp.material = beaconAmberMat;
        freezeMesh(lamp);
        this.ownedMeshes.push(lamp);
      } else {
        // High-contrast orange safety reflector strip
        const strip = CreateBox(
          `barrier-strip-${box.id}`,
          { width: w * 0.82, height: 0.2, depth: d + 0.08 },
          this.scene,
        );
        strip.parent = this.worldRoot;
        strip.position.set(cx, box.height * 0.72, cz);
        strip.material = hazardOrangeMat;
        freezeMesh(strip);
        this.ownedMeshes.push(strip);
      }
    }
  }

  private buildPropsAndPylons(): void {
    const steelMat = this.makeLitMat("toxic-prop-steel", "#3A4450", {
      specular: 0.35,
      maxLights: 2,
    });
    const darkMetalMat = this.makeLitMat("toxic-prop-dark-metal", "#232930", {
      specular: 0.32,
      maxLights: 2,
    });
    const woodMat = this.makeLitMat("toxic-prop-wood", "#4F3F30", {
      specular: 0.1,
      maxLights: 2,
    });
    const tendrilMat = this.makeLitMat("toxic-arch-obsidian", "#273038", {
      specular: 0.25,
      maxLights: 2,
    });
    const tendrilVeinMat = this.makeEmissiveMat("toxic-arch-vein", "#32D94E");
    const floodLampMat = this.makeEmissiveMat("toxic-flood-lamp", "#DDF4FF");
    const floodConeMat = this.makeEmissiveMat("toxic-flood-cone", "#9ED6F5", {
      alpha: 0.13,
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
        this.buildFloodlightTower(prop, steelMat, floodLampMat, floodConeMat);
      } else if (prop.kind === "outpost-tower") {
        this.buildOutpostTower(prop, steelMat, darkMetalMat, redBeaconMat);
      } else if (prop.kind === "pier") {
        this.buildMarshPier(prop, woodMat);
      } else if (prop.kind === "drill-rig") {
        this.buildDrillRig(prop, steelMat, darkMetalMat, amberBeaconMat);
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
    lampMat: StandardMaterial,
    coneMat: StandardMaterial,
  ): void {
    const root = new TransformNode(`floodlight-${prop.id}`, this.scene);
    root.parent = this.worldRoot;
    root.position.set(prop.x, 0, prop.z);
    root.rotation.y = prop.yaw;
    freezeNode(root);
    this.ownedNodes.push(root);

    const pole = CreateCylinder(
      `fl-pole-${prop.id}`,
      { height: 8.4, diameterTop: 0.18, diameterBottom: 0.34, tessellation: 6 },
      this.scene,
    );
    pole.parent = root;
    pole.position.y = 4.2;
    pole.material = steelMat;
    freezeMesh(pole);
    this.ownedMeshes.push(pole);

    const head = CreateBox(
      `fl-head-${prop.id}`,
      { width: 1.7, height: 0.5, depth: 0.45 },
      this.scene,
    );
    head.parent = root;
    head.position.set(0, 8.3, 0.25);
    head.rotation.x = 0.45;
    head.material = steelMat;
    freezeMesh(head);
    this.ownedMeshes.push(head);

    const lens = CreateBox(
      `fl-lens-${prop.id}`,
      { width: 1.5, height: 0.34, depth: 0.12 },
      this.scene,
    );
    lens.parent = root;
    lens.position.set(0, 8.22, 0.48);
    lens.rotation.x = 0.45;
    lens.material = lampMat;
    freezeMesh(lens);
    this.ownedMeshes.push(lens);

    const cone = CreateCylinder(
      `fl-cone-${prop.id}`,
      { height: 9.2, diameterTop: 1.1, diameterBottom: 7.4, tessellation: 10 },
      this.scene,
    );
    cone.parent = root;
    cone.position.set(0, 4.1, 2.5);
    cone.rotation.x = -0.45;
    cone.material = coneMat;
    freezeMesh(cone);
    this.ownedMeshes.push(cone);
  }

  private buildOutpostTower(
    prop: PropPlacementDef,
    steelMat: StandardMaterial,
    darkMat: StandardMaterial,
    redBeaconMat: StandardMaterial,
  ): void {
    const root = new TransformNode(`outpost-tower-${prop.id}`, this.scene);
    root.parent = this.worldRoot;
    root.position.set(prop.x, 0, prop.z);
    root.rotation.y = prop.yaw;
    freezeNode(root);
    this.ownedNodes.push(root);

    const mast = CreateCylinder(
      `tower-mast-${prop.id}`,
      { height: 15.5, diameterTop: 0.45, diameterBottom: 2.2, tessellation: 4 },
      this.scene,
    );
    mast.parent = root;
    mast.position.y = 7.75;
    mast.material = steelMat;
    freezeMesh(mast);
    this.ownedMeshes.push(mast);

    const dish = CreateCylinder(
      `tower-dish-${prop.id}`,
      { height: 0.5, diameterTop: 2.1, diameterBottom: 0.4, tessellation: 10 },
      this.scene,
    );
    dish.parent = root;
    dish.position.set(0.8, 12.2, 0.6);
    dish.rotation.x = 1.25;
    dish.material = darkMat;
    freezeMesh(dish);
    this.ownedMeshes.push(dish);

    const beacon = CreateSphere(
      `tower-beacon-${prop.id}`,
      { diameter: 0.65, segments: 8 },
      this.scene,
    );
    beacon.parent = root;
    beacon.position.y = 15.8;
    beacon.material = redBeaconMat;
    freezeMesh(beacon);
    this.ownedMeshes.push(beacon);
  }

  private buildMarshPier(prop: PropPlacementDef, woodMat: StandardMaterial): void {
    const root = new TransformNode(`pier-${prop.id}`, this.scene);
    root.parent = this.worldRoot;
    root.position.set(prop.x, 0, prop.z);
    root.rotation.y = prop.yaw;
    freezeNode(root);
    this.ownedNodes.push(root);

    const deck = CreateBox(
      `pier-deck-${prop.id}`,
      { width: 3.4, height: 0.24, depth: 11.5 },
      this.scene,
    );
    deck.parent = root;
    deck.position.y = 0.52;
    deck.material = woodMat;
    freezeMesh(deck);
    this.ownedMeshes.push(deck);

    for (const sx of [-1.45, 1.45]) {
      for (const sz of [-4.6, 0, 4.6]) {
        const post = CreateCylinder(
          `pier-post-${prop.id}-${String(sx)}-${String(sz)}`,
          { height: 1.4, diameter: 0.24, tessellation: 6 },
          this.scene,
        );
        post.parent = root;
        post.position.set(sx, 0.65, sz);
        post.material = woodMat;
        freezeMesh(post);
        this.ownedMeshes.push(post);
      }
    }
  }

  private buildDrillRig(
    prop: PropPlacementDef,
    steelMat: StandardMaterial,
    darkMat: StandardMaterial,
    amberMat: StandardMaterial,
  ): void {
    const root = new TransformNode(`drill-rig-${prop.id}`, this.scene);
    root.parent = this.worldRoot;
    root.position.set(prop.x, 0, prop.z);
    root.rotation.y = prop.yaw;
    root.scaling.set(prop.scale, prop.scale, prop.scale);
    freezeNode(root);
    this.ownedNodes.push(root);

    const derrick = CreateCylinder(
      `drill-derrick-${prop.id}`,
      { height: 14, diameterTop: 1.2, diameterBottom: 4.8, tessellation: 4 },
      this.scene,
    );
    derrick.parent = root;
    derrick.position.y = 7;
    derrick.material = steelMat;
    freezeMesh(derrick);
    this.ownedMeshes.push(derrick);

    const pipe = CreateCylinder(
      `drill-pipe-${prop.id}`,
      { height: 13.5, diameter: 0.65, tessellation: 8 },
      this.scene,
    );
    pipe.parent = root;
    pipe.position.y = 6.75;
    pipe.material = darkMat;
    freezeMesh(pipe);
    this.ownedMeshes.push(pipe);

    const beacon = CreateSphere(
      `drill-beacon-${prop.id}`,
      { diameter: 0.6, segments: 6 },
      this.scene,
    );
    beacon.parent = root;
    beacon.position.y = 14.3;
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

    const segments = 5;
    for (let i = 0; i < segments; i += 1) {
      const t = i / (segments - 1);
      const xOff = (t - 0.5) * 9.5;
      const yOff = 1.6 + Math.sin(t * Math.PI) * 7.8;
      const tilt = (0.5 - t) * 1.35;
      const seg = CreateCylinder(
        `arch-seg-${prop.id}-${String(i)}`,
        { height: 3.8, diameterTop: 0.72, diameterBottom: 1.15, tessellation: 6 },
        this.scene,
      );
      seg.parent = root;
      seg.position.set(xOff, yOff, 0);
      seg.rotation.z = tilt;
      seg.material = tendrilMat;
      freezeMesh(seg);
      this.ownedMeshes.push(seg);

      if (i === 1 || i === 3) {
        const vein = CreateSphere(
          `arch-vein-${prop.id}-${String(i)}`,
          { diameter: 0.55, segments: 6 },
          this.scene,
        );
        vein.parent = root;
        vein.position.set(xOff, yOff + 0.3, 0.48);
        vein.material = veinMat;
        freezeMesh(vein);
        this.ownedMeshes.push(vein);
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
      specular: 0.36,
      maxLights: 3,
    });
    const gateRibMat = this.makeLitMat("blast-gate-rib", "#20252C", {
      specular: 0.4,
      maxLights: 3,
    });
    const gateHazardMat = this.makeLitMat("blast-gate-hazard", "#E0A82E", {
      emissiveHex: "#4A3306",
      specular: 0.25,
      maxLights: 3,
    });
    const statusMat = this.makeEmissiveMat("blast-gate-status-mat", "#FF2E2E", { freeze: false });
    const sparkMat = this.makeEmissiveMat("blast-gate-spark-mat", "#FFAE2B");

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
        { width: halfSpan - 0.14, height, depth: 1.45 },
        this.scene,
      );
      panel.parent = leaf;
      panel.position.y = height * 0.5;
      panel.material = gateSteelMat;
      panel.isPickable = false;
      this.ownedMeshes.push(panel);

      // Horizontal steel reinforcement beams
      for (const ry of [0.95, 2.2, 3.45]) {
        const rib = CreateBox(
          `blast-gate-rib-${String(side)}-${String(ry)}`,
          { width: halfSpan - 0.1, height: 0.28, depth: 1.72 },
          this.scene,
        );
        rib.parent = leaf;
        rib.position.y = ry;
        rib.material = gateRibMat;
        rib.isPickable = false;
        this.ownedMeshes.push(rib);
      }

      // Bold hazard yellow chevron stripe
      const stripe = CreateBox(
        `blast-gate-stripe-${String(side)}`,
        { width: halfSpan * 0.85, height: 0.55, depth: 1.62 },
        this.scene,
      );
      stripe.parent = leaf;
      stripe.position.y = 1.58;
      stripe.material = gateHazardMat;
      stripe.isPickable = false;
      this.ownedMeshes.push(stripe);

      return leaf;
    };

    const leftLeaf = buildLeaf(-1);
    const rightLeaf = buildLeaf(1);

    // Central tow-hook ring & status beacon above gate
    const statusLamp = CreateSphere(
      "blast-gate-status-lamp",
      { diameter: 0.72, segments: 8 },
      this.scene,
    );
    statusLamp.parent = root;
    statusLamp.position.set(0, height + 0.55, -0.4);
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
      specular: 0.1,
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
    const redMat = this.makeLitMat("barrel-red-mat", "#D92B2B", {
      emissiveHex: "#3D0A0A",
      specular: 0.32,
      maxLights: 2,
    });
    const bandMat = this.makeEmissiveMat("barrel-band-mat", "#FFCC33");

    const bodyProto = CreateCylinder(
      "barrel-body-proto",
      { height: 1.18, diameter: 0.76, tessellation: 10 },
      this.scene,
    );
    bodyProto.material = redMat;
    bodyProto.isVisible = false;
    bodyProto.isPickable = false;
    this.ownedMeshes.push(bodyProto);

    const bandProto = CreateCylinder(
      "barrel-band-proto",
      { height: 0.18, diameter: 0.8, tessellation: 10 },
      this.scene,
    );
    bandProto.material = bandMat;
    bandProto.isVisible = false;
    bandProto.isPickable = false;
    this.ownedMeshes.push(bandProto);

    for (const spawn of this.layout.barrelSpawns) {
      const root = new TransformNode(`barrel-root-${spawn.id}`, this.scene);
      root.parent = this.worldRoot;
      root.position.set(spawn.x, 0, spawn.z);
      freezeNode(root);
      this.ownedNodes.push(root);

      const body: InstancedMesh = bodyProto.createInstance(`barrel-body-${spawn.id}`);
      body.parent = root;
      body.position.y = 0.59;
      freezeMesh(body);
      this.ownedMeshes.push(body);

      const band: InstancedMesh = bandProto.createInstance(`barrel-band-${spawn.id}`);
      band.parent = root;
      band.position.y = 0.68;
      freezeMesh(band);
      this.ownedMeshes.push(band);

      this.barrelRigs.push({
        id: spawn.id,
        root,
        lastExploded: null,
      });
    }
  }

  private buildCrates(): void {
    const crateMat = this.makeLitMat("crate-olive-mat", "#4C5C34", {
      emissiveHex: "#111A09",
      specular: 0.2,
      maxLights: 3,
    });
    const trimMat = this.makeLitMat("crate-amber-trim-mat", "#F59E20", {
      emissiveHex: "#4A2D05",
      specular: 0.25,
      maxLights: 3,
    });
    const beaconMat = this.makeEmissiveMat("crate-beacon-mat", "#32D94E", {
      alpha: 0.85,
    });

    const bodyProto = CreateBox(
      "crate-body-proto",
      { width: 1.55, height: 0.88, depth: 1.02 },
      this.scene,
    );
    bodyProto.material = crateMat;
    bodyProto.isVisible = false;
    bodyProto.isPickable = false;
    this.ownedMeshes.push(bodyProto);

    const lidProto = CreateBox(
      "crate-lid-proto",
      { width: 1.62, height: 0.16, depth: 1.08 },
      this.scene,
    );
    lidProto.material = trimMat;
    lidProto.isVisible = false;
    lidProto.isPickable = false;
    this.ownedMeshes.push(lidProto);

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

      const body = bodyProto.createInstance(`crate-body-${spawn.id}`);
      body.parent = root;
      body.position.y = 0.44;
      freezeMesh(body);
      this.ownedMeshes.push(body);

      const lid = lidProto.createInstance(`crate-lid-${spawn.id}`);
      lid.parent = root;
      lid.position.y = 0.92;
      freezeMesh(lid);
      this.ownedMeshes.push(lid);

      const beaconRing = crateBeaconProto.createInstance(`crate-beacon-${spawn.id}`);
      beaconRing.parent = root;
      beaconRing.position.y = 1.65;
      beaconRing.isPickable = false;
      this.ownedMeshes.push(beaconRing);

      this.crateRigs.push({
        id: spawn.id,
        root,
        beaconRing,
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
      mat.dispose();
    }
    materials.length = 0;
  }

  rebuildFromModels(): void {
    if (this.disposed) {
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
  }

  sync(sim: ToxicCommandoSimulation): void {
    if (this.disposed) {
      return;
    }

    if (sim.worldRevision !== this.lastWorldRevision) {
      this.lastWorldRevision = sim.worldRevision;
      this.blastGate.lastOpen = null;
      this.extraction.lastVisible = null;
      this.extraction.lastInside = null;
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
    const gate = this.blastGate;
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
    if (this.extraction.lastVisible !== showExtraction) {
      this.extraction.lastVisible = showExtraction;
      this.extraction.root.setEnabled(showExtraction);
    }
    if (showExtraction) {
      if (this.extraction.lastInside !== sim.extractionInside) {
        this.extraction.lastInside = sim.extractionInside;
        this.extraction.ringMat.emissiveColor.copyFrom(
          sim.extractionInside ? this.extractInsideColor : this.extractOutsideColor,
        );
      }
      const beamPulse = 0.88 + Math.sin(t * 5.5) * 0.14;
      this.extraction.beamMesh.scaling.set(beamPulse, 1, beamPulse);
      for (let i = 0; i < this.extraction.flareMeshes.length; i += 1) {
        const flare = this.extraction.flareMeshes[i];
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
    this.barrelRigs.length = 0;
    this.crateRigs.length = 0;

    this.disposeFallbackResources(this.pineFallbackProtos, this.pineFallbackMaterials);
    this.disposeFallbackResources(this.pylonFallbackProtos, this.pylonFallbackMaterials);
    this.disposeFallbackResources([], this.nestFallbackMaterials);

    for (const mesh of this.ownedMeshes) {
      mesh.dispose();
    }
    this.ownedMeshes.length = 0;

    for (const node of this.ownedNodes) {
      node.dispose();
    }
    this.ownedNodes.length = 0;

    for (const mat of this.ownedMaterials) {
      mat.dispose();
    }
    this.ownedMaterials.length = 0;

    this.ambientLight.dispose();
    this.moonLight.dispose();
    this.headlightGlowLight.dispose();
    this.fxPointLight.dispose();
  }
}
