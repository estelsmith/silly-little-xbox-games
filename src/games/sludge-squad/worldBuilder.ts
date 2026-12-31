import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import "@babylonjs/core/Meshes/instancedMesh";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import "@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Constants } from "@babylonjs/core/Engines/constants";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { CascadedShadowGenerator } from "@babylonjs/core/Lights/Shadows/cascadedShadowGenerator";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import { Material } from "@babylonjs/core/Materials/material";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { FresnelParameters } from "@babylonjs/core/Materials/fresnelParameters";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateDisc } from "@babylonjs/core/Meshes/Builders/discBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateTorus } from "@babylonjs/core/Meshes/Builders/torusBuilder";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { SubMesh } from "@babylonjs/core/Meshes/subMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { DefaultRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline";
import { Scene } from "@babylonjs/core/scene";
import { createSeededRandom } from "../../shared/gameMath.ts";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import { installActiveMeshCandidates } from "./activeMeshCandidates.ts";
import { createChopperPose, writeChopperPose } from "./chopperApproach.ts";
import { EXTRACTION_BOARDING_RADIUS, OPERATION_SPECS } from "./constants.ts";
import {
  getGlowSourceIds,
  applyOperationColorGrading,
  getBiomeEnvironmentIntensity,
  includeMeshInGlow,
  setupPs3Environment,
  type OperationGradingOptions,
  type Ps3EnvironmentBundle,
  type ShadowCasterRegistrar,
} from "./environmentIbl.ts";
import type { ToxicModelCatalog } from "./modelCatalog.ts";
import { liftVertexColors, roundFoliageNormals } from "./foliageShading.ts";
import { LightShaftBatch } from "./lightShafts.ts";
import { mudZoneWaterLevel, planMarshReeds, standingWaterDepth } from "./marshReeds.ts";
import { createFarMesh } from "./meshSimplify.ts";
import { churchHighwayCenterX, getWorldPines, getWorldRocks } from "./scenery.ts";
import { compileSceneShaders } from "./shaderWarmup.ts";
import type { SludgeSquadSimulation } from "./simulation.ts";
import type {
  BiomeId,
  BoxColliderDef,
  MudZoneDef,
  OperationId,
  PropPlacementDef,
  SandbagPlacementDef,
  SkyDomeBiomeId,
  WinchAnchorDef,
  WorldLayout,
  WreckPlacementDef,
} from "./types.ts";
import {
  createWorldLayoutForOperation,
  getActiveBiome,
  getTendrilArchFootings,
  MARSH_WATER_LEVEL_Y,
  sampleMudFactor,
  sampleTerrainHeight,
  sampleTerrainHeightAnalytical,
  sampleTerrainNormal,
  setActiveBiome,
} from "./worldData.ts";
import {
  canCreateProceduralTexture,
  createBiomeSkyTexture,
  createDouglasFirFoliageTexture,
  createHighwayAsphaltPbrPair,
  createToxicWorldTextures,
  generateDamStencilTexture,
  generateMossySlateCliffPair,
  generateNeonMotelSignTexture,
  generatePuddleRippleNormalTexture,
  generateRoadsideBillboardTexture,
  type ToxicWorldTexturePack,
} from "./worldTextures.ts";

interface PylonRig {
  anchor: WinchAnchorDef;
  readonly root: TransformNode;
  readonly beaconRing: InstancedMesh;
  readonly fallbacks: AbstractMesh[];
  instance: ModelInstance | null;
  usingModel: boolean;
  culled: boolean;
  biomeActive: boolean;
  microSubmeshes: AbstractMesh[];
  microCulled: boolean;
}

interface NestRig {
  id: string;
  x: number;
  z: number;
  readonly root: TransformNode;
  readonly aliveGroup: TransformNode;
  readonly craterRoot: TransformNode;
  readonly craterFallbacks: AbstractMesh[];
  craterInstance: ModelInstance | null;
  craterUsingModel: boolean;
  readonly coreGlow: Mesh;
  readonly corruptionApron: InstancedMesh | null;
  readonly apronBaseScale: number;
  readonly fallbacks: AbstractMesh[];
  instance: ModelInstance | null;
  usingModel: boolean;
  lastDestroyed: boolean | null;
  collapseUnfrozen: boolean;
  biomeActive: boolean;
}

interface SludgeBlisterSlot {
  readonly mesh: InstancedMesh;
  readonly x: number;
  readonly z: number;
  readonly baseRadius: number;
  readonly period: number;
  readonly phase: number;
  culled: boolean;
}

interface GroundMistSlot {
  readonly mesh: InstancedMesh;
  /** Instance tint; its alpha fades the card out near the camera. */
  readonly tint: Color4;
  readonly baseX: number;
  /** Follows the ground of the current operation. */
  baseY: number;
  readonly baseZ: number;
  /** Height of the card's centre above the ground. */
  readonly elevation: number;
  readonly phase: number;
  readonly driftX: number;
  readonly driftZ: number;
  readonly speed: number;
  readonly baseScaleX: number;
  readonly baseScaleY: number;
}

interface WreckFireSlot {
  readonly mesh: InstancedMesh;
  readonly phase: number;
  readonly baseScaleX: number;
  readonly baseScaleY: number;
}

interface Op3AshMoteSlot {
  readonly baseX: number;
  readonly baseY: number;
  readonly baseZ: number;
  readonly speed: number;
  readonly driftFreq: number;
  readonly phase: number;
  readonly scale: number;
  readonly heightSpan: number;
}

interface BarrelRig {
  id: string;
  x: number;
  z: number;
  readonly root: TransformNode;
  readonly fallbacks: AbstractMesh[];
  instance: ModelInstance | null;
  usingModel: boolean;
  lastExploded: boolean | null;
  culled: boolean;
  biomeActive: boolean;
  microSubmeshes: AbstractMesh[];
  microCulled: boolean;
}

interface CrateRig {
  id: string;
  x: number;
  z: number;
  readonly root: TransformNode;
  readonly beaconRing: InstancedMesh;
  readonly fallbacks: AbstractMesh[];
  instance: ModelInstance | null;
  usingModel: boolean;
  lastAvailable: boolean | null;
  culled: boolean;
  biomeActive: boolean;
  microSubmeshes: AbstractMesh[];
  microCulled: boolean;
}

interface TendrilArchRig {
  prop: PropPlacementDef;
  readonly root: TransformNode;
  readonly aprons: InstancedMesh[];
  readonly fallbacks: AbstractMesh[];
  instance: ModelInstance | null;
  usingModel: boolean;
  culled: boolean;
  biomeActive: boolean;
}

interface WreckRig {
  def: WreckPlacementDef;
  readonly root: TransformNode;
  readonly fallbacks: AbstractMesh[];
  instance: ModelInstance | null;
  usingModel: boolean;
  culled: boolean;
  biomeActive: boolean;
  microSubmeshes: AbstractMesh[];
  microCulled: boolean;
}

interface SandbagRig {
  def: SandbagPlacementDef;
  readonly root: TransformNode;
  readonly fallbacks: AbstractMesh[];
  instance: ModelInstance | null;
  usingModel: boolean;
  culled: boolean;
  biomeActive: boolean;
  microSubmeshes: AbstractMesh[];
  microCulled: boolean;
}

interface BarracksTerminalRig {
  readonly root: TransformNode;
  readonly fallbacks: AbstractMesh[];
  instance: ModelInstance | null;
  usingModel: boolean;
}

interface ClassLockerRig {
  readonly root: TransformNode;
  readonly x: number;
  readonly z: number;
  readonly fallbacks: AbstractMesh[];
  instance: ModelInstance | null;
  usingModel: boolean;
}

interface HubAmmoCrateRig {
  readonly root: TransformNode;
  readonly fallbacks: AbstractMesh[];
  instance: ModelInstance | null;
  usingModel: boolean;
}

interface LeonNpcRig {
  readonly root: TransformNode;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly baseYaw: number;
  readonly fallbacks: AbstractMesh[];
  instance: ModelInstance | null;
  usingModel: boolean;
  hasSkeletalRig: boolean;
  animIdle: AnimationGroup | null;
  idlePlaying: boolean;
  bodyPivot: TransformNode | null;
  head: TransformNode | null;
  armLeft: TransformNode | null;
  armRight: TransformNode | null;
  visibleCached: boolean | null;
}

interface BarrierRig {
  id: string;
  x: number;
  z: number;
  readonly root: TransformNode;
  readonly fallbacks: AbstractMesh[];
  instance: ModelInstance | null;
  usingModel: boolean;
  culled: boolean;
  biomeActive: boolean;
  microSubmeshes: AbstractMesh[];
  microCulled: boolean;
}

interface ExtractionFlareRig {
  readonly index: number;
  worldX: number;
  worldZ: number;
  readonly root: TransformNode;
  readonly flameMesh: InstancedMesh;
  readonly fallbacks: AbstractMesh[];
  instance: ModelInstance | null;
  usingModel: boolean;
  culled: boolean;
}

interface FlareSmokeSlot {
  readonly mesh: InstancedMesh;
  readonly phase: number;
  readonly baseYaw: number;
  readonly speed: number;
}

interface HubPerimeterGateRig {
  readonly root: TransformNode;
  readonly leftArm: TransformNode;
  readonly rightArm: TransformNode;
  readonly leftLeaf: TransformNode;
  readonly rightLeaf: TransformNode;
  readonly lampMat: StandardMaterial;
  readonly closedLeafOffsetX: number;
  readonly openSlideDistance: number;
  lastClosed: boolean | null;
  lastSlideFactor: number;
}

interface RainStreakSlot {
  readonly mesh: InstancedMesh;
  readonly angle: number;
  readonly radius: number;
  readonly phaseY: number;
  readonly speed: number;
}

interface EmberMoteSlot {
  readonly mesh: InstancedMesh;
  readonly baseX: number;
  readonly baseY: number;
  readonly baseZ: number;
  readonly phase: number;
  readonly speed: number;
  readonly driftFreq: number;
  readonly heightSpan: number;
}

interface BlastGateRig {
  readonly root: TransformNode;
  readonly leftLeaf: TransformNode;
  readonly rightLeaf: TransformNode;
  readonly statusLamp: Mesh;
  readonly statusMat: StandardMaterial;
  readonly sparksNode: TransformNode;
  baseX: number;
  baseY: number;
  baseZ: number;
  readonly halfSpan: number;
  lastOpen: boolean | null;
  lastTransformState: "open" | "closed-idle" | "closed-pulling" | null;
}

interface LandmarkChurchRig {
  readonly root: TransformNode;
  readonly x: number;
  readonly z: number;
  readonly fallbacks: AbstractMesh[];
  instance: ModelInstance | null;
  usingModel: boolean;
}

interface ExtractionRig {
  readonly root: TransformNode;
  readonly ringMesh: Mesh;
  readonly ringMat: StandardMaterial;
  readonly boardingRing: Mesh;
  readonly beamMat: StandardMaterial;
  readonly beamMesh: Mesh;
  readonly flareRigs: ExtractionFlareRig[];
  readonly flareMeshes: InstancedMesh[];
  readonly flareSmokeSlots: FlareSmokeSlot[];
  readonly chopperRoot: TransformNode;
  readonly chopperFallbacks: AbstractMesh[];
  chopperFallbackRotor: AbstractMesh | null;
  chopperInstance: ModelInstance | null;
  chopperUsingModel: boolean;
  mainRotor: TransformNode | null;
  tailRotor: TransformNode | null;
  lastVisible: boolean | null;
  lastInside: boolean | null;
}

interface StaticShadowCasterEntry {
  readonly mesh: AbstractMesh;
  x: number;
  z: number;
  active: boolean;
  biomeHidden: boolean;
}

interface FloodlightPrototypes {
  readonly plinth: Mesh;
  readonly steel: Mesh;
  readonly dark: Mesh;
  readonly lamps: Mesh;
  readonly coneOuter: Mesh;
  readonly coneInner: Mesh;
}

interface CullableThinBatchTarget {
  readonly mesh: Mesh;
  readonly fullConjugated: Float32Array;
  readonly visibleScratch: Float32Array;
  /** Lighter mesh that takes over the instances beyond the batch's far distance. */
  readonly far: { readonly mesh: Mesh; readonly scratch: Float32Array } | null;
}

interface CullableThinBatch {
  readonly id: string;
  readonly positionsX: Float32Array;
  readonly positionsZ: Float32Array;
  readonly radii: Float32Array;
  readonly count: number;
  readonly targets: CullableThinBatchTarget[];
  readonly maxDistDefault: number;
  readonly maxDistCataclysm: number;
  readonly keepWithinDist: number;
  /** Distance to an instance's edge from which its far mesh is drawn. */
  readonly farMeshDist: number;
  readonly biomeGate?: BiomeId;
  supersededByModel?: boolean;
  lastVisibleCount: number;
}

interface ThinBatchOptions {
  readonly singleMeshName?: string;
  readonly cullBatchId?: string;
  readonly maxDistDefault?: number;
  readonly maxDistCataclysm?: number;
  readonly keepWithinDist?: number;
  /** Draws instances beyond `dist` with a mesh cut down to `ratio` of the triangles. */
  readonly farMesh?: { readonly dist: number; readonly ratio: number };
}

interface BuiltThinBatchData {
  readonly matrices: Float32Array | null;
  readonly positionsX: Float32Array;
  readonly positionsZ: Float32Array;
  readonly radii: Float32Array;
}

function applyMeshVertexColorGradient(
  mesh: Mesh,
  botR: number,
  botG: number,
  botB: number,
  topR: number,
  topG: number,
  topB: number,
): void {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
  if (!positions || positions.length < 3) {
    return;
  }
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 1; i < positions.length; i += 3) {
    const y = positions[i] ?? 0;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const span = Math.max(0.001, maxY - minY);
  const vertCount = positions.length / 3;
  const colors = new Float32Array(vertCount * 4);
  for (let v = 0; v < vertCount; v += 1) {
    const y = positions[v * 3 + 1] ?? minY;
    const t = Math.max(0, Math.min(1, (y - minY) / span));
    const ci = v * 4;
    colors[ci] = botR + (topR - botR) * t;
    colors[ci + 1] = botG + (topG - botG) * t;
    colors[ci + 2] = botB + (topB - botB) * t;
    colors[ci + 3] = 1;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, colors, false);
}

function collectMicroSubmeshes(inst: ModelInstance): AbstractMesh[] {
  const children = inst.root.getChildMeshes(false);
  if (children.length <= 1) {
    return [];
  }
  let largestChild: AbstractMesh | null = null;
  let largestIndices = -1;
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    if (!child) continue;
    const idxCount = child.getTotalIndices();
    if (idxCount > largestIndices) {
      largestIndices = idxCount;
      largestChild = child;
    }
  }
  const micros: AbstractMesh[] = [];
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    if (!child || child === largestChild) continue;
    const idxCount = child.getTotalIndices();
    // < 200 triangles (< 600 indices) decorative micro-submesh
    if (idxCount > 0 && idxCount < 600) {
      micros.push(child);
    }
  }
  return micros;
}

/** Uploads a refilled instance buffer, or takes the mesh out of the frame when nothing is left. */
function setThinCount(mesh: Mesh | undefined, count: number): void {
  if (!mesh) return;
  mesh.isVisible = count > 0;
  mesh.thinInstanceCount = count;
  if (count > 0) {
    mesh.thinInstanceBufferUpdated("matrix");
  }
}

function freezeMesh(mesh: AbstractMesh): void {
  mesh.isPickable = false;
  mesh.computeWorldMatrix(true);
  mesh.freezeWorldMatrix();
  mesh.doNotSyncBoundingInfo = true;
}

function pushThinInstanceMatrix(
  target: number[],
  px: number,
  py: number,
  pz: number,
  rx: number,
  ry: number,
  rz: number,
  sx: number,
  sy: number,
  sz: number,
  scaleScratch: Vector3,
  posScratch: Vector3,
  quatScratch: Quaternion,
  matScratch: Matrix,
): void {
  scaleScratch.set(sx, sy, sz);
  posScratch.set(px, py, pz);
  Quaternion.RotationYawPitchRollToRef(ry, rx, rz, quatScratch);
  Matrix.ComposeToRef(scaleScratch, quatScratch, posScratch, matScratch);
  const m = matScratch.m;
  for (let i = 0; i < 16; i += 1) {
    target.push(m[i] ?? 0);
  }
}

interface PlacedInstance {
  y: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  radius: number;
}

/** Instance matrices and culling data for scenery whose place and tilt are already decided. */
function buildPlacedMatrices<
  T extends {
    readonly x: number;
    readonly z: number;
    readonly yaw: number;
    readonly tiltX: number;
    readonly tiltZ: number;
  },
>(placements: readonly T[], place: (item: T, out: PlacedInstance) => void): BuiltThinBatchData {
  const matrices: number[] = [];
  const radii: number[] = [];
  const out: PlacedInstance = { y: 0, scaleX: 1, scaleY: 1, scaleZ: 1, radius: 0 };
  const scale = new Vector3();
  const pos = new Vector3();
  const quat = new Quaternion();
  const mat = new Matrix();
  for (const item of placements) {
    place(item, out);
    const { y, scaleX, scaleY, scaleZ, radius } = out;
    pushThinInstanceMatrix(
      matrices,
      item.x,
      y,
      item.z,
      item.tiltX,
      item.yaw,
      item.tiltZ,
      scaleX,
      scaleY,
      scaleZ,
      scale,
      pos,
      quat,
      mat,
    );
    radii.push(radius);
  }
  return {
    matrices: matrices.length > 0 ? new Float32Array(matrices) : null,
    positionsX: new Float32Array(placements.map((item) => item.x)),
    positionsZ: new Float32Array(placements.map((item) => item.z)),
    radii: new Float32Array(radii),
  };
}

function freezeNode(node: TransformNode): void {
  node.computeWorldMatrix(true);
  node.freezeWorldMatrix();
}

function refreezeSubtree(node: TransformNode, freezeRoot = true): void {
  node.unfreezeWorldMatrix();
  node.computeWorldMatrix(true);
  for (const childNode of node.getChildTransformNodes(false)) {
    const wasFrozen = childNode.isWorldMatrixFrozen;
    if (wasFrozen) {
      childNode.unfreezeWorldMatrix();
    }
    childNode.computeWorldMatrix(true);
    if (wasFrozen) {
      childNode.freezeWorldMatrix();
    }
  }
  for (const childMesh of node.getChildMeshes(false)) {
    const wasFrozen = childMesh.isWorldMatrixFrozen;
    if (wasFrozen) {
      childMesh.unfreezeWorldMatrix();
      childMesh.doNotSyncBoundingInfo = false;
    }
    childMesh.computeWorldMatrix(true);
    if (wasFrozen) {
      childMesh.freezeWorldMatrix();
      childMesh.doNotSyncBoundingInfo = true;
    }
  }
  if (freezeRoot) {
    node.freezeWorldMatrix();
  }
}

/**
 * Conjugates world-space ThinInstance matrices (`T_desired`) by a glTF child mesh's
 * local-to-root transform (`M_local`) so that `finalWorld = M_local * T_thin` in GLSL
 * (Babylon row-major `T_thin * M_local`) equals `(v * M_local) * T_desired` with
 * exact left-handed world positions and preserved determinant/winding.
 */
function conjugateThinInstanceMatrices(source: Float32Array, meshWorld: Matrix): Float32Array {
  const out = new Float32Array(source.length);
  if (meshWorld.isIdentity()) {
    out.set(source);
    return out;
  }
  const meshWorldInv = meshWorld.clone().invert();
  const desired = new Matrix();
  const temp = new Matrix();
  const result = new Matrix();
  for (let offset = 0; offset + 16 <= source.length; offset += 16) {
    Matrix.FromArrayToRef(source, offset, desired);
    meshWorld.multiplyToRef(desired, temp);
    temp.multiplyToRef(meshWorldInv, result);
    const m = result.m;
    for (let i = 0; i < 16; i += 1) {
      out[offset + i] = m[i] ?? 0;
    }
  }
  return out;
}

/**
 * Deterministically perturbs a mesh's vertices using pure position-based trig hashing
 * (so UV seam vertices move identically with zero cracks). Supports flat-shaded facets
 * or smooth-shaded basalt contours.
 */
function sculptCraggyRockMesh(
  mesh: Mesh,
  ampXZ: number,
  ampY: number,
  seed: number,
  taperTop = 0,
  smoothShaded = false,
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
    if (smoothShaded) {
      const indices = mesh.getIndices();
      if (indices) {
        const normals = new Float32Array(out.length);
        VertexData.ComputeNormals(out, indices, normals);
        mesh.setVerticesData(VertexBuffer.NormalKind, normals);
      }
      return;
    }
  }
  mesh.convertToFlatShadedMesh();
}

const SHADOW_MAP_SIZE = 768;
const SHADOW_FRUSTUM_SIZE = 76;
const SHADOW_REFRESH_RATE = 3;
const EXTRACTION_BEAM_ALPHA = 0.28;
/** Clears the tallest vehicle and the chase camera that trails it out of the Outpost. */
const HUB_GATE_GANTRY_Y = 6.2;
/**
 * Terrain grid cells per side (2.3 m each). Gameplay stands on the exact height function, and with
 * cells twice as large the drawn ground was up to 70 cm above it, burying feet, roads and bogs.
 */
const TERRAIN_SUBDIVISIONS = 96;

/** Stone plaza in front of St. Godard's church (OP 02). */
const CHURCH_FORECOURT = { width: 27, depth: 33, centerZ: 58 } as const;

const ALL_OPERATIONS: readonly OperationId[] = ["sludge-valley", "red-tide", "slob-blitz"];
const ALL_BIOMES: readonly BiomeId[] = ["sludge-valley", "church-damned", "neon-motel"];
const SHADOW_TEXEL_WORLD = SHADOW_FRUSTUM_SIZE / SHADOW_MAP_SIZE;
const SHADOW_CULL_RADIUS = 28;
const SHADOW_CULL_RADIUS_SQ = SHADOW_CULL_RADIUS * SHADOW_CULL_RADIUS;
const SHADOW_CULL_RADIUS_CATACLYSM = 22;
const SHADOW_CULL_RADIUS_CATACLYSM_SQ = SHADOW_CULL_RADIUS_CATACLYSM * SHADOW_CULL_RADIUS_CATACLYSM;
const SHADOW_CULL_RECHECK_SQ = 9;
const PROP_CULL_DIST_HUB = 58;
const PROP_CULL_DIST_HUB_SQ = PROP_CULL_DIST_HUB * PROP_CULL_DIST_HUB;
// The cataclysm haze still shows about half of a prop at this distance: nearer limits emptied the view
const PROP_CULL_DIST_CATACLYSM = 88;
const PROP_CULL_DIST_CATACLYSM_SQ = PROP_CULL_DIST_CATACLYSM * PROP_CULL_DIST_CATACLYSM;
const PROP_CULL_DIST_CATACLYSM_SMALL = 40;
const PROP_CULL_DIST_CATACLYSM_SMALL_SQ =
  PROP_CULL_DIST_CATACLYSM_SMALL * PROP_CULL_DIST_CATACLYSM_SMALL;
const PROP_CULL_DIST_DEFAULT = 88;
const PROP_CULL_DIST_DEFAULT_SQ = PROP_CULL_DIST_DEFAULT * PROP_CULL_DIST_DEFAULT;
const MICRO_SUBMESH_CULL_DIST_DEFAULT_SQ = 40 * 40;
const MICRO_SUBMESH_CULL_DIST_CATACLYSM_SQ = 26 * 26;
const BLISTER_CULL_DIST_SQ = 38 * 38;
const THIN_CULL_INTERVAL_FRAMES = 6;
const THIN_CULL_MOVE_SQ = 4; // 2m movement trigger
const THIN_CULL_TURN_COS = 0.9903; // ~8 degrees yaw trigger
/** Instances entirely outside this half-angle are skipped. The widest view is 47 degrees to a side. */
const THIN_CULL_SIDE_HALF_ANGLE = 1.12;
const THIN_CULL_SIDE_COS = Math.cos(THIN_CULL_SIDE_HALF_ANGLE);
const THIN_CULL_SIDE_SIN = Math.sin(THIN_CULL_SIDE_HALF_ANGLE);
/** Horizontal share of the view direction above which the view counts as level (about 32 degrees). */
const THIN_CULL_LEVEL_VIEW = 0.85;
const FAR_MESH_SUFFIX = "-far";
const CLIFF_FAR_MESH = { dist: 18, ratio: 0.28 } as const;
/** The horizon arches are never closer than this to the play area's edge. */
const ARCH_FAR_MESH = { dist: 22, ratio: 0.3 } as const;
const STATIC_MODEL_SHADOW_EXCLUDE_RE = /(lamp|beacon|light|glow|screen|display|bolt|trim|glass)/i;
const PINE_BOUGH_SHADOW_EXCLUDE_RE = /(bough|twig|branch|leaf|needle|canopy|foliage)/i;
const RAIN_STREAK_COUNT = 90;
const EMBER_MOTE_COUNT = 52;
const SLUDGE_BLISTER_COUNT = 18;
const GROUND_MIST_COUNT = 36;
/** A mist card this close would cut the ground in front of the player with a straight line. */
const MIST_NEAR_FADE_START = 7;
const MIST_NEAR_FADE_END = 19;
const LIGHTNING_PERIOD_SEC = 16.0;

function findAnimationGroup(
  groups: readonly AnimationGroup[],
  clipName: "Idle" | "Walk" | "Attack",
): AnimationGroup | null {
  const suffix = `_${clipName}`;
  return (
    groups.find(
      (g) => g.name === clipName || g.name.endsWith(suffix) || g.name.endsWith(` ${clipName}`),
    ) ?? null
  );
}

/** Hub yard `mil-crate-cluster.glb` placements: [x, z, yaw, scale] */
const HUB_MIL_CRATE_PLACEMENTS: readonly (readonly [number, number, number, number])[] = [
  [5.8, -76.6, -0.55, 0.72],
  [3.6, -73.8, 0.42, 0.68],
  [-6.2, -76.4, 0.88, 0.74],
  [-11.4, -65.0, 1.35, 0.76],
  [13.6, -51.8, -1.15, 0.75],
  [-13.6, -77.6, 0.08, 0.72],
];

/** Hub yard & repair-bay `explosive-barrel.glb` placements: [x, z, yaw, scale] */
const HUB_YARD_DRUM_PLACEMENTS: readonly (readonly [number, number, number, number])[] = [
  [-10.4, -64.2, 0.3, 0.86],
  [-10.9, -63.4, 1.1, 0.83],
  [-5.2, -52.2, 0.7, 0.88],
  [-4.5, -51.8, 2.1, 0.84],
  [12.4, -56.9, 0.4, 0.89],
  [13.2, -56.4, 1.6, 0.83],
  [12.4, -63.8, 0.9, 0.86],
  [12.1, -64.6, 2.4, 0.84],
  [-3.2, -62.8, 0.5, 0.83],
  [3.6, -69.2, 1.4, 0.88],
  [8.6, -76.4, 0.2, 0.86],
  [-8.2, -76.6, 1.8, 0.82],
  [12.3, -59.8, 0.65, 0.86],
];

/** Hub yard `supply-crate.glb` placements replacing plain stacked boxes & generator: [x, z, yOff, yaw, scale] */
const HUB_SUPPLY_CRATE_PLACEMENTS: readonly (readonly [number, number, number, number, number])[] =
  [
    [-4.4, -63.4, 0, 0.18, 0.78],
    [-4.32, -63.44, 0.74, 0.53, 0.52],
    [-4.1, -56.2, 0, -0.22, 0.76],
    [13.8, -65.4, 0, 0.42, 0.8],
    [13.86, -65.44, 0.76, 0.78, 0.54],
    [13.6, -58.2, 0, 0.32, 0.76],
  ];

/** Hub yard foreground `fort-floodlight.glb` work-light placements: [x, z, yaw, scale] */
const HUB_WORKLIGHT_PLACEMENTS: readonly (readonly [number, number, number, number])[] = [
  [-5.8, -74.4, 0.55, 0.85],
  [5.6, -73.2, -0.48, 0.85],
];

/** Biome-gated exterior `mil-crate-cluster.glb` tactical clutter: [biomeId, x, z, yaw, scale] */
const EXTERIOR_MIL_CRATE_PLACEMENTS: readonly (readonly [
  BiomeId,
  number,
  number,
  number,
  number,
])[] = [
  // OP 01 Swamp perimeter wall & marsh approach
  ["sludge-valley", -11.2, -31.5, 0.45, 0.85],
  ["sludge-valley", 11.8, -26.0, -0.75, 0.88],
  ["sludge-valley", -10.5, -14.0, 1.2, 0.82],
  // OP 02 Church highway flank & churchyard outpost pad
  ["church-damned", -9.2, 27.5, 0.6, 0.85],
  ["church-damned", 10.2, 37.5, -0.9, 0.88],
  ["church-damned", -8.5, 58.5, 1.1, 0.86],
  // OP 03 Motel lot (staged in front/mid lot for Shots 02 & 04, frustum-culled behind Cataclysm peak horde camera)
  ["neon-motel", -11.5, -17.5, 0.55, 0.85],
  ["neon-motel", 11.8, 22.0, -0.85, 0.85],
];

/**
 * Deterministic Pacific Northwest double-bolt storm lightning envelope in [0..1].
 * Fires inside phase ∈ [11.2, 11.65] of a 16s cycle so t = 0 golden captures stay untouched.
 */
function computeStormLightningFlash(visualTimeSec: number): number {
  const phase =
    ((visualTimeSec % LIGHTNING_PERIOD_SEC) + LIGHTNING_PERIOD_SEC) % LIGHTNING_PERIOD_SEC;
  if (phase < 11.2 || phase > 11.65) {
    return 0;
  }
  let flash = 0;
  // Primary sharp bolt peak at 11.25s
  if (phase >= 11.2 && phase <= 11.35) {
    const dt = phase < 11.25 ? (11.25 - phase) / 0.05 : (phase - 11.25) / 0.1;
    flash = Math.max(flash, Math.max(0, 1 - dt * dt));
  }
  // Secondary reverberation bolt peak at 11.50s
  if (phase >= 11.42 && phase <= 11.65) {
    const dt = phase < 11.5 ? (11.5 - phase) / 0.08 : (phase - 11.5) / 0.15;
    flash = Math.max(flash, 0.78 * Math.max(0, 1 - dt * dt));
  }
  return flash;
}

function sortSubMeshesByShaderAndMaterial(a: SubMesh, b: SubMesh): number {
  const effA = a.effect?.uniqueId ?? 0;
  const effB = b.effect?.uniqueId ?? 0;
  if (effA !== effB) {
    return effA - effB;
  }
  const matA = a.getMaterial()?.uniqueId ?? 0;
  const matB = b.getMaterial()?.uniqueId ?? 0;
  return matA - matB;
}

function scaleMeshUvs(mesh: Mesh, scaleU: number, scaleV: number): void {
  const uvs = mesh.getVerticesData(VertexBuffer.UVKind);
  if (!uvs) return;
  const scaled = new Float32Array(uvs.length);
  for (let i = 0; i < uvs.length; i += 2) {
    scaled[i] = (uvs[i] ?? 0) * scaleU;
    scaled[i + 1] = (uvs[i + 1] ?? 0) * scaleV;
  }
  mesh.setVerticesData(VertexBuffer.UVKind, scaled, false);
}

interface ScatterFoliage {
  readonly reeds: Float32Array;
  readonly scrub: Float32Array;
}

interface AtmospherePreset {
  readonly clearR: number;
  readonly clearG: number;
  readonly clearB: number;
  readonly fogR: number;
  readonly fogG: number;
  readonly fogB: number;
  readonly fogDensity: number;
  readonly moonHex: string;
  readonly moonIntensity: number;
  readonly sunDirX: number;
  readonly sunDirY: number;
  readonly sunDirZ: number;
  readonly ambientSkyHex: string;
  readonly ambientGroundHex: string;
  readonly ambientIntensity: number;
  readonly horizonHex: string;
  readonly horizonAlpha: number;
  readonly distantRidgeHex: string;
  readonly distantRidgeAlpha: number;
  readonly groundRoughness: number;
  readonly groundTintHex: string;
  readonly skyUOffset: number;
  readonly skyTintR: number;
  readonly skyTintG: number;
  readonly skyTintB: number;
  readonly pipelineExposure: number;
  readonly pipelineContrast: number;
  readonly shadowDarkness: number;
  readonly stormLightning: boolean;
  readonly rainVisible: boolean;
}

const ATMOSPHERE_PRESETS: Readonly<Record<SkyDomeBiomeId, AtmospherePreset>> = {
  "hub-sunset": {
    clearR: 0.38,
    clearG: 0.25,
    clearB: 0.2,
    fogR: 0.54,
    fogG: 0.39,
    fogB: 0.31,
    fogDensity: 0.0046,
    moonHex: "#FFBC64",
    moonIntensity: 2.55,
    sunDirX: 0.56,
    sunDirY: -0.52,
    sunDirZ: 0.64,
    ambientSkyHex: "#9A8EB0",
    ambientGroundHex: "#6E5C50",
    ambientIntensity: 0.8,
    horizonHex: "#D89A6C",
    horizonAlpha: 0.17,
    distantRidgeHex: "#44324A",
    distantRidgeAlpha: 0.12,
    groundRoughness: 0.72,
    groundTintHex: "#B6A696",
    skyUOffset: -0.25,
    skyTintR: 1,
    skyTintG: 1,
    skyTintB: 1,
    pipelineExposure: 1.08,
    pipelineContrast: 1.13,
    shadowDarkness: 0.07,
    stormLightning: false,
    rainVisible: false,
  },
  "sludge-valley": {
    clearR: 0.12,
    clearG: 0.21,
    clearB: 0.24,
    fogR: 0.18,
    fogG: 0.31,
    fogB: 0.34,
    fogDensity: 0.0076,
    moonHex: "#CBEBFC",
    moonIntensity: 2.15,
    sunDirX: -0.48,
    sunDirY: -0.68,
    sunDirZ: 0.55,
    ambientSkyHex: "#6A98A8",
    ambientGroundHex: "#5C7380",
    ambientIntensity: 0.85,
    horizonHex: "#3C626C",
    horizonAlpha: 0.16,
    distantRidgeHex: "#1A333C",
    distantRidgeAlpha: 0.12,
    groundRoughness: 0.44,
    groundTintHex: "#929A9A",
    skyUOffset: -0.25,
    skyTintR: 1,
    skyTintG: 1,
    skyTintB: 1,
    pipelineExposure: 1.07,
    pipelineContrast: 1.12,
    shadowDarkness: 0.07,
    stormLightning: true,
    rainVisible: true,
  },
  "church-daylight": {
    clearR: 0.28,
    clearG: 0.44,
    clearB: 0.42,
    fogR: 0.36,
    fogG: 0.51,
    fogB: 0.48,
    fogDensity: 0.0062,
    moonHex: "#FFF1CE",
    moonIntensity: 2.48,
    sunDirX: -0.58,
    sunDirY: -0.66,
    sunDirZ: 0.48,
    ambientSkyHex: "#7CA8B0",
    ambientGroundHex: "#6B7A6B",
    ambientIntensity: 0.85,
    horizonHex: "#6A948A",
    horizonAlpha: 0.18,
    distantRidgeHex: "#2C4C46",
    distantRidgeAlpha: 0.14,
    groundRoughness: 0.66,
    groundTintHex: "#8EA484",
    skyUOffset: -0.25,
    skyTintR: 0.9,
    skyTintG: 1.0,
    skyTintB: 0.96,
    pipelineExposure: 1.06,
    pipelineContrast: 1.12,
    shadowDarkness: 0.07,
    stormLightning: false,
    rainVisible: false,
  },
  "motel-sunrise": {
    clearR: 0.08,
    clearG: 0.2,
    clearB: 0.26,
    fogR: 0.11,
    fogG: 0.24,
    fogB: 0.34,
    fogDensity: 0.0066,
    moonHex: "#FFD280",
    moonIntensity: 2.42,
    sunDirX: -0.22,
    sunDirY: -0.44,
    sunDirZ: -0.87,
    ambientSkyHex: "#5C8FA8",
    ambientGroundHex: "#736B61",
    ambientIntensity: 0.85,
    horizonHex: "#588290",
    horizonAlpha: 0.16,
    distantRidgeHex: "#164860",
    distantRidgeAlpha: 0.11,
    groundRoughness: 0.54,
    groundTintHex: "#968E86",
    skyUOffset: -0.46,
    skyTintR: 1,
    skyTintG: 1,
    skyTintB: 1,
    pipelineExposure: 1.08,
    pipelineContrast: 1.13,
    shadowDarkness: 0.07,
    stormLightning: false,
    rainVisible: true,
  },
  "cataclysm-crimson": {
    clearR: 0.34,
    clearG: 0.19,
    clearB: 0.13,
    fogR: 0.48,
    fogG: 0.25,
    fogB: 0.15,
    fogDensity: 0.0096,
    moonHex: "#FFAA66",
    moonIntensity: 2.1,
    sunDirX: -0.46,
    sunDirY: -0.54,
    sunDirZ: -0.7,
    ambientSkyHex: "#B87450",
    ambientGroundHex: "#70503F",
    ambientIntensity: 0.8,
    horizonHex: "#B8663A",
    horizonAlpha: 0.2,
    distantRidgeHex: "#562E22",
    distantRidgeAlpha: 0.16,
    groundRoughness: 0.72,
    groundTintHex: "#A48E7E",
    skyUOffset: 0.03,
    skyTintR: 1.08,
    skyTintG: 0.64,
    skyTintB: 0.46,
    pipelineExposure: 1.05,
    pipelineContrast: 1.13,
    shadowDarkness: 0.1,
    stormLightning: true,
    rainVisible: true,
  },
};

function resolveAtmosphereBiome(
  operationId: OperationId,
  options?: OperationGradingOptions,
): SkyDomeBiomeId {
  if (options?.hubMode === true) {
    return "hub-sunset";
  }
  if (options?.cataclysmActive === true) {
    return "cataclysm-crimson";
  }
  if (operationId === "red-tide") {
    return "church-daylight";
  }
  if (operationId === "slob-blitz") {
    return "motel-sunrise";
  }
  return "sludge-valley";
}

/** How far a road surface sinks under the sludge at a point: only zones that flood the road. */
function floodedRoadSink(zones: readonly MudZoneDef[], x: number, z: number): number {
  let sink = 0;
  for (const zone of zones) {
    if (!zone.floodsRoad) continue;
    const reach = Math.hypot((x - zone.x) / zone.radiusX, (z - zone.z) / zone.radiusZ);
    sink = Math.max(sink, 0.3 * (1 - smoothstepRange(0.62, 0.86, reach)));
  }
  return sink;
}

function smoothstepRange(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Fades a hollow light cone where its side turns away from the camera, so its outline is not a hard edge. */
function fadeConeOutline(mat: StandardMaterial): void {
  const fade = new FresnelParameters();
  fade.bias = 0;
  fade.power = 2.2;
  fade.leftColor = Color3.Black();
  fade.rightColor = new Color3(1.5, 1.5, 1.5);
  const wasFrozen = mat.isFrozen;
  mat.unfreeze();
  mat.emissiveFresnelParameters = fade;
  if (wasFrozen) mat.freeze();
}

interface TerrainSurface {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly colors: Float32Array;
  readonly extractionX: number;
  readonly extractionZ: number;
}

export interface ToxicWorldRendererOptions {
  readonly deferBuild?: boolean;
  readonly textures?: ToxicWorldTexturePack;
  readonly skipHeavyBumps?: boolean;
}

export class ToxicWorldRenderer implements ShadowCasterRegistrar {
  private readonly scene: Scene;
  private layout: WorldLayout;
  private readonly catalog: ToxicModelCatalog;
  private textures: ToxicWorldTexturePack | null = null;
  private readonly ps3Env: Ps3EnvironmentBundle;
  private shadowGenerator: ShadowGenerator | null = null;
  private renderPipeline: DefaultRenderingPipeline | null = null;
  private gradingConfig: ImageProcessingConfiguration | null = null;
  private readonly restoreMeshCandidates: () => void;

  // Strictly <= 4 lights total (fxPointLight stays permanently enabled with intensity = 0 when idle,
  // restricted via includedOnlyMeshes to 4 ground/road/pad meshes to avoid frozen-material shader recompiles)
  private readonly ambientLight: HemisphericLight;
  private readonly moonLight: DirectionalLight;
  private readonly headlightGlowLight: PointLight;
  private readonly fxPointLight: PointLight;

  // Orthonormal shadow-light basis for zero-alloc texel-snapped shadow frustum
  private readonly lightDir: Vector3;
  private readonly lightRight: Vector3;
  private readonly lightUp: Vector3;

  private readonly worldRoot: TransformNode;
  private readonly ownedMeshes: AbstractMesh[] = [];
  private readonly ownedNodes: TransformNode[] = [];
  private readonly ownedMaterials: Material[] = [];
  private readonly ownedTextures: DynamicTexture[] = [];
  private readonly ownedBaseTextures: Texture[] = [];
  private readonly staticShadowCasters: StaticShadowCasterEntry[] = [];
  private lastShadowCullX = Number.NaN;
  private lastShadowCullZ = Number.NaN;
  private shadowsPaused = false;
  private shaderWarmupActive = false;
  private hubInteriorRoot: TransformNode | null = null;
  private hubInteriorVisible: boolean | null = null;
  private op2DaylightRoot: TransformNode | null = null;
  private op2CliffProtoMesh: Mesh | null = null;
  private op3MotelRoot: TransformNode | null = null;
  private op3MotelBuildingsMesh: Mesh | null = null;
  private op3MotelAwningsMesh: Mesh | null = null;
  private op3MotelWindowsMesh: Mesh | null = null;
  private readonly op3MotelWingInstances: ModelInstance[] = [];
  private landmarkChurchRig: LandmarkChurchRig | null = null;
  private readonly churchFallbackMaterials: StandardMaterial[] = [];
  private motelNeonMat: StandardMaterial | null = null;
  private skyMat: StandardMaterial | null = null;
  private skyDomeUsingAiPanorama = false;
  private groundMat: PBRMaterial | null = null;
  private horizonMat: StandardMaterial | null = null;
  private distantRidgeMat: StandardMaterial | null = null;
  private mountainRidgeRingMesh: Mesh | null = null;
  private mountainRidgeRingMat: StandardMaterial | null = null;
  private volumetricShaftTex: DynamicTexture | null = null;
  private readonly chopperPose = createChopperPose();
  private readonly lightShaftBatches: LightShaftBatch[] = [];
  private hubOnlyShaftMesh: Mesh | null = null;
  private readonly terrainSurfaces = new Map<BiomeId, TerrainSurface>();
  private marshReedProto: Mesh | null = null;
  private scrubGrassProto: Mesh | null = null;
  private readonly scatterFoliage = new Map<WorldLayout, ScatterFoliage>();
  private readonly biomeSkyTextures = new Map<SkyDomeBiomeId, Texture>();
  private readonly op1OnlyNodes: (TransformNode | AbstractMesh)[] = [];
  private blastGateFrameNode: TransformNode | null = null;
  private op3AshProto: Mesh | null = null;
  private op3AshMatrices: Float32Array | null = null;
  private readonly op3AshSlots: Op3AshMoteSlot[] = [];
  private op3EmberProto: Mesh | null = null;
  private op3EmberMatrices: Float32Array | null = null;
  private readonly op3EmberSlots: Op3AshMoteSlot[] = [];
  private readonly ashPosScratch = new Vector3();
  private readonly ashScaleScratch = new Vector3();
  private readonly ashQuatScratch = new Quaternion();
  private readonly ashMatScratch = new Matrix();
  private worldContactShadowMesh: Mesh | null = null;
  private worldContactShadowTex: DynamicTexture | null = null;
  private roadsideRubbleProto: Mesh | null = null;
  private roadsideFernTussockProto: Mesh | null = null;
  private hubFgSandbagStacksMesh: Mesh | null = null;
  private readonly hubFgSandbagRoots: TransformNode[] = [];
  private readonly hubFgSandbagInstances: ModelInstance[] = [];
  private hubBarracksGlbRoot: TransformNode | null = null;
  private hubBarracksInstance: ModelInstance | null = null;
  private readonly hubBarracksFallbackMeshes: AbstractMesh[] = [];
  private hubBarracksWestSignRoot: TransformNode | null = null;
  private hubBarracksSouthSignRoot: TransformNode | null = null;
  private hubClutterRoot: TransformNode | null = null;
  private hubYardDrumsThinMesh: Mesh | null = null;
  private hubYardDrumBatchInstance: ModelInstance | null = null;
  private hubSupplyBoxesFallbackMesh: Mesh | null = null;
  private hubSupplyCrateBatchInstance: ModelInstance | null = null;
  private hubWorklightsFallbackMesh: Mesh | null = null;
  private readonly hubWorklightRoots: TransformNode[] = [];
  private readonly hubWorklightInstances: ModelInstance[] = [];
  private hubFgSupplyCratesMesh: Mesh | null = null;
  private hubFgSupplyCrateLidsMesh: Mesh | null = null;
  private hubYardPalletTarpsMesh: Mesh | null = null;
  private hubYardPalletSkidsMesh: Mesh | null = null;
  private readonly hubMilCrateRoots: TransformNode[] = [];
  private readonly hubMilCrateInstances: ModelInstance[] = [];
  private readonly exteriorMilCrateEntries: {
    readonly root: TransformNode;
    readonly biomeId: BiomeId;
    readonly x: number;
    readonly z: number;
  }[] = [];
  private readonly exteriorMilCrateInstances: ModelInstance[] = [];
  private groundMistMat: StandardMaterial | null = null;
  private wetRutPuddleMat: PBRMaterial | null = null;
  private hubPuddleMat: PBRMaterial | null = null;
  private groundMesh: Mesh | null = null;
  private op1ValleyRoadMesh: Mesh | null = null;
  private helipadSkirtMesh: Mesh | null = null;
  private helipadPadMesh: Mesh | null = null;
  private op1FissureRimsMesh: Mesh | null = null;
  private op1FissuresMesh: Mesh | null = null;
  private rainRoot: TransformNode | null = null;
  private rainVisibleCached: boolean | null = null;
  private activeBiomeId: BiomeId;
  private floodlightProtos: FloodlightPrototypes | null = null;
  private readonly floodlightRoots: TransformNode[] = [];

  private readonly pineFallbackProtos: Mesh[] = [];
  private readonly pineFallbackMaterials: StandardMaterial[] = [];
  private readonly pylonFallbackProtos: Mesh[] = [];
  private readonly pylonFallbackMaterials: StandardMaterial[] = [];
  private readonly nestFallbackMaterials: StandardMaterial[] = [];
  private readonly nestCraterFallbackMaterials: StandardMaterial[] = [];
  private readonly barrelFallbackProtos: Mesh[] = [];
  private readonly barrelFallbackMaterials: StandardMaterial[] = [];
  private readonly crateFallbackProtos: Mesh[] = [];
  private readonly crateFallbackMaterials: StandardMaterial[] = [];
  private readonly tendrilArchFallbackMaterials: StandardMaterial[] = [];
  private readonly wreckFallbackProtos: Mesh[] = [];
  private readonly wreckFallbackMaterials: StandardMaterial[] = [];
  private readonly sandbagFallbackProtos: Mesh[] = [];
  private readonly sandbagFallbackMaterials: StandardMaterial[] = [];
  private readonly barracksTerminalFallbackMaterials: StandardMaterial[] = [];
  private readonly leonFallbackMaterials: StandardMaterial[] = [];
  private readonly classLockerFallbackMaterials: StandardMaterial[] = [];
  private readonly hubAmmoFallbackMaterials: StandardMaterial[] = [];
  private readonly barrierFallbackMaterials: StandardMaterial[] = [];
  private readonly flareFallbackProtos: Mesh[] = [];
  private readonly flareFallbackMaterials: StandardMaterial[] = [];
  private readonly chopperFallbackMaterials: StandardMaterial[] = [];
  private readonly boulderFallbackMeshes: AbstractMesh[] = [];
  private readonly boulderFallbackProtos: Mesh[] = [];
  private readonly boulderFallbackMaterials: StandardMaterial[] = [];
  private readonly fallenLogFallbackProtos: Mesh[] = [];
  private readonly fallenLogFallbackMaterials: StandardMaterial[] = [];

  private readonly pylonRigs: PylonRig[] = [];
  private readonly nestRigs: NestRig[] = [];
  private readonly barrelRigs: BarrelRig[] = [];
  private readonly crateRigs: CrateRig[] = [];
  private readonly tendrilArchRigs: TendrilArchRig[] = [];
  private readonly wreckRigs: WreckRig[] = [];
  private readonly sandbagRigs: SandbagRig[] = [];
  private readonly barrierRigs: BarrierRig[] = [];
  private barracksTerminalRig: BarracksTerminalRig | null = null;
  private leonNpcRig: LeonNpcRig | null = null;
  private classLockerRig: ClassLockerRig | null = null;
  private hubAmmoCrateRig: HubAmmoCrateRig | null = null;
  private pineBatchInstance: ModelInstance | null = null;
  private boulderBatchInstance: ModelInstance | null = null;
  private fallenLogBatchInstance: ModelInstance | null = null;
  private cliffBoulderBatchInstance: ModelInstance | null = null;
  private sludgeArchBatchInstance: ModelInstance | null = null;
  private pineMatrices: Float32Array | null = null;
  private pineBatchData: BuiltThinBatchData | null = null;
  private boulderMatrices: Float32Array | null = null;
  private boulderBatchData: BuiltThinBatchData | null = null;
  private fallenLogMatrices: Float32Array | null = null;
  private fallenLogBatchData: BuiltThinBatchData | null = null;
  private cliffBoulderBatchData: BuiltThinBatchData | null = null;
  private sludgeArchBatchData: BuiltThinBatchData | null = null;
  private readonly cullableThinBatches = new Map<string, CullableThinBatch>();
  private lastThinCullX = Number.NaN;
  private lastThinCullZ = Number.NaN;
  private lastThinCullFwdX = 0;
  private lastThinCullFwdZ = 1;
  private lastThinCullCataclysm: boolean | null = null;
  private lastThinCullLevel = true;
  private thinCullFrameCounter = 0;
  private readonly camFwdScratch = new Vector3();
  private beaconHaloAmberProto: Mesh | null = null;
  private beaconHaloRedProto: Mesh | null = null;
  private hubGate: HubPerimeterGateRig | null = null;
  private readonly rainStreaks: RainStreakSlot[] = [];
  private readonly emberMotes: EmberMoteSlot[] = [];
  private readonly sludgeBlisters: SludgeBlisterSlot[] = [];
  private readonly groundMistSlots: GroundMistSlot[] = [];
  private readonly wreckFireSlots: WreckFireSlot[] = [];
  private mudSludgeMat: StandardMaterial | null = null;
  private puddleMat: PBRMaterial | null = null;
  private nestCoreMat: StandardMaterial | null = null;
  private corruptionApronProto: Mesh | null = null;
  private horizonMistBandTex: DynamicTexture | null = null;
  private blastGate: BlastGateRig | null = null;
  private extraction: ExtractionRig | null = null;
  private lightningActive = false;

  private readonly fxColorExplosion = Color3.FromHexString("#FF7A14");
  private readonly fxColorEmp = Color3.FromHexString("#3DE8FF");
  private readonly fxColorMuzzle = Color3.FromHexString("#FFBC42");
  private readonly gateLockedColor = Color3.FromHexString("#FF2E2E");
  private readonly gateOpenColor = Color3.FromHexString("#32D94E");
  private readonly hubGateClosedColor = Color3.FromHexString("#FF6A1A");
  private readonly extractInsideColor = Color3.FromHexString("#3DE8FF");
  private readonly extractOutsideColor = Color3.FromHexString("#F59E20");

  private currentAtmosphere: OperationId | null = null;
  private currentSkyBiome: SkyDomeBiomeId | null = null;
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
    this.restoreMeshCandidates = installActiveMeshCandidates(scene);
    this.layout = layout;
    this.activeBiomeId = layout.biomeId;
    this.catalog = catalog;

    // Luminous Pacific Northwest overcast teal-slate mist & clearColor
    scene.clearColor = new Color4(0.14, 0.24, 0.275, 1);
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = 0.0082;
    scene.fogColor = new Color3(0.21, 0.345, 0.384);

    // 4-light maximum budget (zero extra lights for Barracks/Hub/Lightning)
    this.ambientLight = new HemisphericLight("toxic-hemi", new Vector3(0, 1, 0), scene);
    this.ambientLight.diffuse = Color3.FromHexString("#8AC0CC");
    this.ambientLight.groundColor = Color3.FromHexString("#2D3944");
    this.ambientLight.specular = Color3.FromHexString("#668A98");
    this.ambientLight.intensity = 0.84;

    this.lightDir = new Vector3(-0.42, -0.78, 0.46).normalize();
    this.lightRight = Vector3.Cross(Vector3.Up(), this.lightDir).normalize();
    this.lightUp = Vector3.Cross(this.lightDir, this.lightRight).normalize();

    this.moonLight = new DirectionalLight("toxic-moon", this.lightDir.clone(), scene);
    this.moonLight.diffuse = Color3.FromHexString("#CBE8F5");
    this.moonLight.specular = Color3.FromHexString("#E0F4FC");
    this.moonLight.intensity = 1.1;

    const mavSpawnY = sampleTerrainHeight(layout.maverickSpawn.x, layout.maverickSpawn.z);
    this.headlightGlowLight = new PointLight(
      "toxic-maverick-headlights",
      new Vector3(layout.maverickSpawn.x, mavSpawnY + 1.4, layout.maverickSpawn.z + 3.6),
      scene,
    );
    this.headlightGlowLight.diffuse = Color3.FromHexString("#EAF5FF");
    this.headlightGlowLight.specular = Color3.FromHexString("#E0F2FF");
    this.headlightGlowLight.intensity = 1.5;
    this.headlightGlowLight.range = 34;

    this.fxPointLight = new PointLight("toxic-fx-flash", new Vector3(0, 2, 0), scene);
    this.fxPointLight.diffuse = this.fxColorMuzzle.clone();
    this.fxPointLight.intensity = 0;
    this.fxPointLight.range = 14;

    // CRITICAL FREEZE & HEADLESS ORDER: initialize PBR IBL + ACES + GlowLayer + PCF ShadowGenerator
    // BEFORE buildWithTextures() or catalog.load() freezes any materials!
    this.ps3Env = setupPs3Environment(scene);
    this.setAtmospherePreset("sludge-valley");

    // Sort opaque & alpha-test submeshes by compiled GL shader effect + material to cut gl.useProgram() switches
    scene.setRenderingOrder(0, sortSubMeshesByShaderAndMaterial, sortSubMeshesByShaderAndMaterial);

    const hasGpuCanvas =
      scene.getEngine().getClassName() !== "NullEngine" &&
      scene.getEngine().constructor.name !== "NullEngine" &&
      Boolean(scene.getEngine().getRenderingCanvas()) &&
      Boolean(Reflect.get(scene.getEngine(), "_gl"));
    if (hasGpuCanvas) {
      this.moonLight.autoUpdateExtends = false;
      this.moonLight.autoCalcShadowZBounds = false;
      this.moonLight.shadowFrustumSize = SHADOW_FRUSTUM_SIZE;
      this.moonLight.shadowMinZ = -40;
      this.moonLight.shadowMaxZ = 92;
      this.moonLight.shadowOrthoScale = 0.05;

      // Crisp 2-cascade Cascaded Shadow Maps (CSM) for tight near-field ground/vehicle/structure shadows
      // within 30 Hz refreshRate budget (ZERO SSAO2RenderingPipeline — avoids GlowLayer+HDR blank-canvas conflict!)
      const csm = new CascadedShadowGenerator(SHADOW_MAP_SIZE, this.moonLight);
      csm.numCascades = 2;
      csm.stabilizeCascades = true;
      csm.lambda = 0.78;
      csm.cascadeBlendPercentage = 0.08;
      csm.autoCalcDepthBounds = false;
      csm.shadowMaxZ = 68;
      csm.usePercentageCloserFiltering = true;
      csm.filteringQuality = ShadowGenerator.QUALITY_LOW;
      csm.forceBackFacesOnly = true;
      csm.bias = 0.0007;
      csm.normalBias = 0.016;
      csm.darkness = 0.08;
      csm.penumbraDarkness = 0.74;
      const shadowMap = csm.getShadowMap();
      if (shadowMap) {
        shadowMap.refreshRate = SHADOW_REFRESH_RATE; // 20 Hz CSM cascade updates at 60 FPS: keeps Metal/Xbox GPU spikes at 0 frames > 33ms
      }
      this.shadowGenerator = csm;

      const hubY = sampleTerrainHeight(layout.hubSpawn.x, layout.hubSpawn.z);
      this.updateShadowFrustum(layout.hubSpawn.x, hubY, layout.hubSpawn.z, layout.hubSpawn.yaw);

      // ACES Filmic + Controlled Bloom + Subtle Sharpen + FXAA (skipped cleanly in NullEngine)
      const pipelineCameras = scene.activeCamera ? [scene.activeCamera] : scene.cameras.slice();
      if (pipelineCameras.length > 0) {
        const initialPreset = ATMOSPHERE_PRESETS[this.currentSkyBiome ?? "sludge-valley"];
        const pipeline = new DefaultRenderingPipeline(
          "toxic-hdr-pipeline",
          true,
          scene,
          pipelineCameras,
        );
        pipeline.imageProcessingEnabled = true;
        pipeline.imageProcessing.toneMappingEnabled = true;
        pipeline.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
        pipeline.imageProcessing.contrast = initialPreset.pipelineContrast;
        pipeline.imageProcessing.exposure = initialPreset.pipelineExposure;
        pipeline.imageProcessing.vignetteEnabled = true;
        pipeline.imageProcessing.vignetteWeight = 1.2;
        pipeline.bloomEnabled = true;
        pipeline.bloomThreshold = 0.9;
        pipeline.bloomWeight = 0.16;
        pipeline.bloomKernel = 32;
        pipeline.bloomScale = 0.5;
        pipeline.sharpenEnabled = true;
        pipeline.sharpen.edgeAmount = 0.16;
        pipeline.sharpen.colorAmount = 1.0;
        pipeline.fxaaEnabled = true;
        this.renderPipeline = pipeline;
        // Every material watches the scene's own image processing settings and re-checks all scene meshes
        // when exposure or contrast changes there (a 180 ms freeze per deploy). Tone mapping only runs in
        // this post-process, so give it private settings. Do this last: any pipeline toggle rebuilds the
        // post-process with the scene's settings.
        const grading = new ImageProcessingConfiguration();
        grading.applyByPostProcess = true;
        applyOperationColorGrading(scene, "sludge-valley", undefined, grading);
        grading.exposure = initialPreset.pipelineExposure;
        grading.contrast = initialPreset.pipelineContrast;
        pipeline.imageProcessing.imageProcessingConfiguration = grading;
        this.gradingConfig = grading;
      }
    }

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

  public setAtmospherePreset(operationId: OperationId, options?: OperationGradingOptions): void {
    if (this.disposed) {
      return;
    }
    const skyBiome = resolveAtmosphereBiome(operationId, options);
    const preset = ATMOSPHERE_PRESETS[skyBiome];
    if (this.currentAtmosphere !== operationId || this.currentSkyBiome !== skyBiome) {
      this.currentAtmosphere = operationId;
      this.currentSkyBiome = skyBiome;
      this.lightningActive = false;
      this.scene.clearColor.set(preset.clearR, preset.clearG, preset.clearB, 1);
      this.scene.fogColor.set(preset.fogR, preset.fogG, preset.fogB);
      this.scene.fogDensity = preset.fogDensity;
      this.moonLight.diffuse.copyFrom(Color3.FromHexString(preset.moonHex));
      this.moonLight.intensity = preset.moonIntensity;
      this.lightDir.set(preset.sunDirX, preset.sunDirY, preset.sunDirZ).normalize();
      this.moonLight.direction.copyFrom(this.lightDir);
      Vector3.CrossToRef(Vector3.Up(), this.lightDir, this.lightRight);
      this.lightRight.normalize();
      Vector3.CrossToRef(this.lightDir, this.lightRight, this.lightUp);
      this.lightUp.normalize();
      this.ambientLight.diffuse.copyFrom(Color3.FromHexString(preset.ambientSkyHex));
      this.ambientLight.groundColor.copyFrom(Color3.FromHexString(preset.ambientGroundHex));
      this.ambientLight.intensity = preset.ambientIntensity;
      applyOperationColorGrading(this.scene, operationId, options, this.gradingConfig ?? undefined);
      if (this.gradingConfig) {
        this.gradingConfig.exposure = preset.pipelineExposure;
        this.gradingConfig.contrast = preset.pipelineContrast;
      }
      if (this.shadowGenerator) {
        this.shadowGenerator.darkness = preset.shadowDarkness;
      }
      this.applySkyBiomeVisuals(skyBiome, preset);
    }
  }

  private getOrCreateBiomeSkyTexture(skyBiome: SkyDomeBiomeId): Texture | null {
    if (this.disposed || !canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const cached = this.biomeSkyTextures.get(skyBiome);
    if (cached) {
      return cached;
    }
    const preset = ATMOSPHERE_PRESETS[skyBiome];
    const aiSky = createBiomeSkyTexture(this.scene, skyBiome);
    if (aiSky) {
      aiSky.uOffset = preset.skyUOffset;
      this.biomeSkyTextures.set(skyBiome, aiSky);
      return aiSky;
    }
    if (skyBiome === "sludge-valley" && this.textures?.skyDiffuse) {
      this.biomeSkyTextures.set("sludge-valley", this.textures.skyDiffuse);
      return this.textures.skyDiffuse;
    }
    return null;
  }

  private applySkyBiomeVisuals(skyBiome: SkyDomeBiomeId, preset: AtmospherePreset): void {
    this.ps3Env.setBiome?.(skyBiome);
    this.scene.environmentIntensity = getBiomeEnvironmentIntensity(skyBiome);

    if (this.skyMat) {
      const skyTex = this.getOrCreateBiomeSkyTexture(skyBiome);
      this.skyDomeUsingAiPanorama = skyTex !== null && skyTex !== this.textures?.skyDiffuse;
      const wasFrozen = this.skyMat.isFrozen;
      if (wasFrozen) this.skyMat.unfreeze();
      if (skyTex) {
        this.skyMat.diffuseTexture = skyTex;
        this.skyMat.emissiveTexture = null;
        this.skyMat.emissiveColor.set(preset.skyTintR, preset.skyTintG, preset.skyTintB);
      } else {
        this.skyMat.diffuseTexture = null;
        this.skyMat.emissiveTexture = null;
        this.skyMat.emissiveColor.copyFrom(Color3.FromHexString(preset.horizonHex));
      }
      if (wasFrozen) this.skyMat.freeze();
    }

    if (this.horizonMat) {
      const wasFrozen = this.horizonMat.isFrozen;
      if (wasFrozen) this.horizonMat.unfreeze();
      this.horizonMat.emissiveColor.copyFrom(Color3.FromHexString(preset.horizonHex));
      this.horizonMat.alpha = preset.horizonAlpha;
      if (wasFrozen) this.horizonMat.freeze();
    }

    if (this.distantRidgeMat) {
      const wasFrozen = this.distantRidgeMat.isFrozen;
      if (wasFrozen) this.distantRidgeMat.unfreeze();
      this.distantRidgeMat.emissiveColor.copyFrom(Color3.FromHexString(preset.distantRidgeHex));
      this.distantRidgeMat.alpha = preset.distantRidgeAlpha;
      if (wasFrozen) this.distantRidgeMat.freeze();
    }

    if (this.mountainRidgeRingMesh) {
      this.mountainRidgeRingMesh.setEnabled(!this.skyDomeUsingAiPanorama);
    }
    if (this.mountainRidgeRingMat) {
      const wasFrozen = this.mountainRidgeRingMat.isFrozen;
      if (wasFrozen) this.mountainRidgeRingMat.unfreeze();
      this.mountainRidgeRingMat.emissiveColor.copyFrom(
        Color3.FromHexString(preset.distantRidgeHex),
      );
      this.mountainRidgeRingMat.alpha = this.skyDomeUsingAiPanorama
        ? 0.0
        : skyBiome === "motel-sunrise"
          ? 0.36
          : 0.72;
      if (wasFrozen) this.mountainRidgeRingMat.freeze();
    }

    // Physical PBR ground roughness & natural earth albedo tint (scene.environmentTexture drives IBL — ZERO raw reflectionTexture glare!)
    if (this.groundMat) {
      const wasFrozen = this.groundMat.isFrozen;
      if (wasFrozen) this.groundMat.unfreeze();
      this.groundMat.roughness = preset.groundRoughness;
      this.groundMat.albedoColor.copyFrom(Color3.FromHexString(preset.groundTintHex));
      if (wasFrozen) this.groundMat.freeze();
    }

    if (this.rainRoot && this.rainVisibleCached !== preset.rainVisible) {
      this.rainVisibleCached = preset.rainVisible;
      this.rainRoot.setEnabled(preset.rainVisible);
    }

    // Biome-tuned volumetric atmospheric valley mist curtains (softens tree/building silhouettes & adds aerial depth!)
    if (this.groundMistMat) {
      const wasFrozen = this.groundMistMat.isFrozen;
      if (wasFrozen) this.groundMistMat.unfreeze();
      if (skyBiome === "church-daylight") {
        this.groundMistMat.emissiveColor.set(0.46, 0.66, 0.62);
        this.groundMistMat.alpha = 0.24;
      } else if (skyBiome === "motel-sunrise") {
        this.groundMistMat.emissiveColor.set(0.88, 0.68, 0.46);
        this.groundMistMat.alpha = 0.25;
      } else if (skyBiome === "hub-sunset") {
        this.groundMistMat.emissiveColor.set(0.84, 0.62, 0.44);
        this.groundMistMat.alpha = 0.22;
      } else if (skyBiome === "cataclysm-crimson") {
        this.groundMistMat.emissiveColor.set(0.68, 0.34, 0.26);
        this.groundMistMat.alpha = 0.24;
      } else {
        this.groundMistMat.emissiveColor.set(0.38, 0.6, 0.65);
        this.groundMistMat.alpha = 0.24;
      }
      if (wasFrozen) this.groundMistMat.freeze();
    }
  }

  public rebuildForBiome(layout: WorldLayout): void {
    if (this.disposed || !this.built) {
      this.layout = layout;
      this.activeBiomeId = layout.biomeId;
      return;
    }
    this.layout = layout;
    this.activeBiomeId = layout.biomeId;
    this.applyBiomeVisibility(layout.biomeId);
    this.refreshTerrainVerticesForBiome(layout.biomeId, layout.extractionCenter);
    this.repositionBiomeSetpieces(layout);
  }

  private applyBiomeVisibility(biomeId: BiomeId): void {
    const isOp1 = biomeId === "sludge-valley";
    const isOp3 = biomeId === "neon-motel";
    this.op2DaylightRoot?.setEnabled(biomeId === "church-damned");
    this.op3MotelRoot?.setEnabled(isOp3);
    this.op1ValleyRoadMesh?.setEnabled(isOp1);
    this.helipadSkirtMesh?.setEnabled(biomeId !== "church-damned");
    this.helipadPadMesh?.setEnabled(biomeId !== "church-damned");
    this.op1FissureRimsMesh?.setEnabled(isOp1);
    this.op1FissuresMesh?.setEnabled(isOp1);
    // Strict OP 01 industrial isolation: hide cooling towers, concrete perimeter walls, drill rigs & marsh pier in OP 02 / OP 03
    for (let i = 0; i < this.op1OnlyNodes.length; i += 1) {
      const node = this.op1OnlyNodes[i];
      if (!node) continue;
      node.setEnabled(isOp1);
      if (node instanceof AbstractMesh) {
        for (let s = 0; s < this.staticShadowCasters.length; s += 1) {
          const entry = this.staticShadowCasters[s];
          if (entry && entry.mesh === node) {
            entry.biomeHidden = !isOp1;
            if (!isOp1 && entry.active) {
              entry.active = false;
              this.shadowGenerator?.removeShadowCaster(entry.mesh, false);
            }
          }
        }
      }
    }
    // Hide industrial yellow-black Blast Gate gantry & steel doors completely in OP 03 Neon Motel
    this.blastGateFrameNode?.setEnabled(!isOp3);
    this.blastGate?.root.setEnabled(!isOp3);
    if (this.blastGateFrameNode) {
      this.updateSubtreeShadowCasterCoords(
        this.blastGateFrameNode,
        this.layout.blastGateCenter.x,
        this.layout.blastGateCenter.z,
        isOp3,
      );
    }
    if (this.blastGate) {
      this.updateSubtreeShadowCasterCoords(
        this.blastGate.root,
        this.layout.blastGateCenter.x,
        this.layout.blastGateCenter.z,
        isOp3,
      );
    }
    // Strict OP 02 / OP 03 landmark shadow caster biome gating
    if (this.landmarkChurchRig) {
      this.updateSubtreeShadowCasterCoords(
        this.landmarkChurchRig.root,
        this.landmarkChurchRig.x,
        this.landmarkChurchRig.z,
        biomeId !== "church-damned",
      );
    }
    if (this.op3MotelRoot) {
      // Preserve each child's authored shadow-cull coordinates (sign pylon & W/E/NW/NE motel wings)
      this.setSubtreeShadowCasterHidden(this.op3MotelRoot, !isOp3);
    }
    // Reset thin-instance compaction and shadow-cull caches so biome-gated batches update immediately
    this.lastThinCullX = Number.NaN;
    this.lastThinCullZ = Number.NaN;
    this.lastShadowCullX = Number.NaN;
    this.lastShadowCullZ = Number.NaN;
  }

  private sampleBiomeHeight(x: number, z: number, biomeId: BiomeId): number {
    return sampleTerrainHeightAnalytical(x, z, biomeId);
  }

  private sampleBiomeNormal(
    x: number,
    z: number,
    biomeId: BiomeId,
    out: { x: number; y: number; z: number },
  ): void {
    const eps = 0.35;
    const hL = sampleTerrainHeightAnalytical(x - eps, z, biomeId);
    const hR = sampleTerrainHeightAnalytical(x + eps, z, biomeId);
    const hD = sampleTerrainHeightAnalytical(x, z - eps, biomeId);
    const hU = sampleTerrainHeightAnalytical(x, z + eps, biomeId);
    const nx = hL - hR;
    const ny = 2 * eps;
    const nz = hD - hU;
    const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
    out.x = nx * invLen;
    out.y = ny * invLen;
    out.z = nz * invLen;
  }

  private buildPineMatrices(layout: WorldLayout): BuiltThinBatchData {
    return buildPlacedMatrices(
      getWorldPines(layout).filter((pine) => pine.model === "douglas-fir"),
      (pine, out) => {
        out.y = this.sampleBiomeHeight(pine.x, pine.z, layout.biomeId) - pine.sink;
        out.scaleX = pine.width;
        out.scaleY = pine.height;
        out.scaleZ = pine.width;
        out.radius = 4.8 * pine.width;
      },
    );
  }

  private buildBoulderMatrices(layout: WorldLayout): BuiltThinBatchData {
    const biomeId = layout.biomeId;
    const matrices: number[] = [];
    const posXs: number[] = [];
    const posZs: number[] = [];
    const radii: number[] = [];
    const scaleScratch = new Vector3();
    const posScratch = new Vector3();
    const quatScratch = new Quaternion();
    const matScratch = new Matrix();
    for (const boulder of layout.boulders) {
      const by = this.sampleBiomeHeight(boulder.x, boulder.z, biomeId);
      const posY = by + boulder.scaleY * 0.2;
      pushThinInstanceMatrix(
        matrices,
        boulder.x,
        posY,
        boulder.z,
        0,
        boulder.yaw,
        0,
        boulder.scaleX,
        boulder.scaleY,
        boulder.scaleZ,
        scaleScratch,
        posScratch,
        quatScratch,
        matScratch,
      );
      posXs.push(boulder.x);
      posZs.push(boulder.z);
      radii.push(Math.max(boulder.scaleX, boulder.scaleZ) * 1.4);
    }
    return {
      matrices: matrices.length > 0 ? new Float32Array(matrices) : null,
      positionsX: new Float32Array(posXs),
      positionsZ: new Float32Array(posZs),
      radii: new Float32Array(radii),
    };
  }

  private buildFallenLogMatrices(layout: WorldLayout): BuiltThinBatchData {
    // OP 03 Neon Motel is an asphalt/mud courtyard arena without marsh fallen logs
    if (layout.biomeId === "neon-motel" || layout.mudZones.length === 0) {
      return {
        matrices: null,
        positionsX: new Float32Array(0),
        positionsZ: new Float32Array(0),
        radii: new Float32Array(0),
      };
    }
    const biomeId = layout.biomeId;
    const rng = createSeededRandom(40993);
    const matrices: number[] = [];
    const posXs: number[] = [];
    const posZs: number[] = [];
    const radii: number[] = [];
    const scaleScratch = new Vector3();
    const posScratch = new Vector3();
    const quatScratch = new Quaternion();
    const matScratch = new Matrix();

    const isBlocked = (x: number, z: number): boolean => {
      if (Math.abs(x) > layout.arenaHalfExtent - 4 || Math.abs(z) > layout.arenaHalfExtent - 4) {
        return true;
      }
      if (Math.abs(x) < 6.4 && z > -55 && z < 63) return true;
      if (x > -26 && x < 22 && z > -86 && z < -46) return true;
      const edx = x - layout.extractionCenter.x;
      const edz = z - layout.extractionCenter.z;
      if (edx * edx + edz * edz < 15.2 * 15.2) return true;
      if (z > 7.5 && z < 16.5) return true;
      for (const box of layout.colliders) {
        if (x > box.minX - 2.4 && x < box.maxX + 2.4 && z > box.minZ - 2.4 && z < box.maxZ + 2.4) {
          return true;
        }
      }
      for (const n of layout.nestSpawns) {
        if (Math.hypot(x - n.x, z - n.z) < 6.9) return true;
      }
      for (const b of layout.boulders) {
        if (Math.hypot(x - b.x, z - b.z) < b.colliderRadius + 2.4) return true;
      }
      return false;
    };

    for (const zone of layout.mudZones) {
      for (let i = 0; i < 4; i += 1) {
        const ang = (i / 4) * Math.PI * 2 + 0.6 + rng() * 0.5;
        const lx = zone.x + Math.cos(ang) * zone.radiusX * 1.05;
        const lz = zone.z + Math.sin(ang) * zone.radiusZ * 1.05;
        if (isBlocked(lx, lz)) continue;
        const sc = 0.75 + rng() * 0.55;
        pushThinInstanceMatrix(
          matrices,
          lx,
          this.sampleBiomeHeight(lx, lz, biomeId) + 0.12,
          lz,
          Math.PI * 0.5 + (rng() - 0.5) * 0.08,
          rng() * Math.PI * 2,
          0,
          sc,
          sc,
          sc,
          scaleScratch,
          posScratch,
          quatScratch,
          matScratch,
        );
        posXs.push(lx);
        posZs.push(lz);
        radii.push(3.0 * sc);
      }
    }
    return {
      matrices: matrices.length > 0 ? new Float32Array(matrices) : null,
      positionsX: new Float32Array(posXs),
      positionsZ: new Float32Array(posZs),
      radii: new Float32Array(radii),
    };
  }

  private buildCliffBoulderMatrices(layout: WorldLayout): BuiltThinBatchData {
    return buildPlacedMatrices(
      getWorldRocks(layout).filter((rock) => rock.shape === "cliff"),
      (rock, out) => {
        out.y = this.sampleBiomeHeight(rock.x, rock.z, layout.biomeId) - 0.35 * rock.scaleY;
        out.scaleX = rock.scaleX;
        out.scaleY = rock.scaleY;
        out.scaleZ = rock.scaleZ;
        out.radius = Math.max(rock.scaleX, rock.scaleZ) * 3.4;
      },
    );
  }

  private buildSludgeArchHorizonMatrices(layout: WorldLayout): BuiltThinBatchData {
    const biomeId = layout.biomeId;
    const matrices: number[] = [];
    const posXs: number[] = [];
    const posZs: number[] = [];
    const radii: number[] = [];
    const scaleScratch = new Vector3();
    const posScratch = new Vector3();
    const quatScratch = new Quaternion();
    const matScratch = new Matrix();

    const placements: readonly (readonly [number, number, number, number])[] =
      biomeId === "neon-motel"
        ? [
            // OP 03 Neon Motel: towering obsidian-crimson vine arches framing the sunrise portico & flanks
            [0, 74, 0.04, 1.55],
            [-27, 68, 0.38, 1.45],
            [27, 70, -0.36, 1.45],
            [-32, 22, 0.72, 1.25],
            [32, 24, -0.72, 1.25],
          ]
        : biomeId === "church-damned"
          ? [
              // OP 02 Daylight Church: giant eldritch vine arches framing the distant canyon behind St. Godard's Church
              [-28, 76, 0.42, 1.48],
              [28, 78, -0.4, 1.48],
              [-25, 22, 0.68, 1.22],
              [25, 26, -0.66, 1.22],
            ]
          : [
              // OP 01 Sludge Valley Swamp: monumental obsidian arches framing the marsh skyline & concrete wall
              [-24, 54, 0.28, 1.38],
              [26, 56, -0.26, 1.38],
              [-36, 12, 0.84, 1.26],
              [36, 16, -0.82, 1.26],
            ];

    for (const [ax, az, yaw, sc] of placements) {
      const ay = this.sampleBiomeHeight(
        Math.max(-90, Math.min(90, ax)),
        Math.max(-90, Math.min(90, az)),
        biomeId,
      );
      pushThinInstanceMatrix(
        matrices,
        ax,
        ay - 0.55,
        az,
        0,
        yaw,
        0,
        sc,
        sc,
        sc,
        scaleScratch,
        posScratch,
        quatScratch,
        matScratch,
      );
      posXs.push(ax);
      posZs.push(az);
      radii.push(9.5 * sc);
    }

    return {
      matrices: matrices.length > 0 ? new Float32Array(matrices) : null,
      positionsX: new Float32Array(posXs),
      positionsZ: new Float32Array(posZs),
      radii: new Float32Array(radii),
    };
  }

  private registerCullableThinBatch(
    id: string,
    targets: CullableThinBatchTarget[],
    positionsX: Float32Array,
    positionsZ: Float32Array,
    radii: Float32Array,
    maxDistDefault: number,
    maxDistCataclysm: number,
    keepWithinDist: number,
    biomeGate?: BiomeId,
    farMeshDist = Infinity,
  ): void {
    const count = positionsX.length;
    if (count === 0 || targets.length === 0) {
      this.cullableThinBatches.delete(id);
      return;
    }
    for (let t = 0; t < targets.length; t += 1) {
      const target = targets[t];
      if (!target) continue;
      target.visibleScratch.set(target.fullConjugated);
      target.mesh.isVisible = true;
      target.mesh.thinInstanceSetBuffer("matrix", target.visibleScratch, 16, false);
      target.mesh.thinInstanceCount = count;
      target.mesh.thinInstanceRefreshBoundingInfo(false);
      if (target.far) {
        const { mesh: farMesh, scratch } = target.far;
        scratch.set(target.fullConjugated);
        farMesh.thinInstanceSetBuffer("matrix", scratch, 16, false);
        farMesh.thinInstanceCount = count;
        farMesh.thinInstanceRefreshBoundingInfo(false);
      }
    }
    this.cullableThinBatches.set(id, {
      id,
      positionsX,
      positionsZ,
      radii,
      count,
      targets,
      maxDistDefault,
      maxDistCataclysm,
      keepWithinDist,
      farMeshDist: targets.every((target) => target.far !== null) ? farMeshDist : Infinity,
      ...(biomeGate !== undefined ? { biomeGate } : {}),
      lastVisibleCount: count,
    });
    this.lastThinCullX = Number.NaN;
    this.lastThinCullZ = Number.NaN;
  }

  private updateThinInstanceBatchCulling(
    cullX: number,
    cullZ: number,
    fwdX: number,
    fwdZ: number,
    viewLevelness: number,
    cataclysmActive: boolean,
    force = false,
  ): void {
    if (this.cullableThinBatches.size === 0) {
      return;
    }
    const warmup = this.shaderWarmupActive;
    if (warmup) {
      for (const batch of this.cullableThinBatches.values()) {
        if (batch.supersededByModel) {
          for (const target of batch.targets) {
            target.mesh.isVisible = false;
            setThinCount(target.far?.mesh, 0);
          }
          continue;
        }
        const biomeOk = !batch.biomeGate || batch.biomeGate === this.activeBiomeId;
        const targetCount = biomeOk ? batch.count : 0;
        if (batch.lastVisibleCount === targetCount) continue;
        batch.lastVisibleCount = targetCount;
        for (let t = 0; t < batch.targets.length; t += 1) {
          const target = batch.targets[t];
          if (!target) continue;
          if (targetCount > 0) {
            target.visibleScratch.set(target.fullConjugated);
          }
          setThinCount(target.mesh, targetCount);
          setThinCount(target.far?.mesh, targetCount);
        }
      }
      this.lastThinCullX = Number.NaN;
      this.lastThinCullZ = Number.NaN;
      return;
    }

    const cataclysmChanged = this.lastThinCullCataclysm !== cataclysmActive;
    const firstRun = !Number.isFinite(this.lastThinCullX) || !Number.isFinite(this.lastThinCullZ);
    if (!force && !firstRun && !cataclysmChanged) {
      this.thinCullFrameCounter += 1;
      // A turn is acted on at once: the side cull only leaves a few degrees beyond the screen edge
      const fwdDot = fwdX * this.lastThinCullFwdX + fwdZ * this.lastThinCullFwdZ;
      const tilted = this.lastThinCullLevel !== viewLevelness > THIN_CULL_LEVEL_VIEW;
      if (fwdDot >= THIN_CULL_TURN_COS && !tilted) {
        if (this.thinCullFrameCounter < THIN_CULL_INTERVAL_FRAMES) {
          return;
        }
        const dx = cullX - this.lastThinCullX;
        const dz = cullZ - this.lastThinCullZ;
        if (dx * dx + dz * dz <= THIN_CULL_MOVE_SQ) {
          return;
        }
      }
    }

    // Looking steeply up or down shows ground on every side, so only near-level views cull sideways
    const sideCull = viewLevelness > THIN_CULL_LEVEL_VIEW;
    this.lastThinCullLevel = sideCull;
    this.thinCullFrameCounter = 0;
    this.lastThinCullX = cullX;
    this.lastThinCullZ = cullZ;
    this.lastThinCullFwdX = fwdX;
    this.lastThinCullFwdZ = fwdZ;
    this.lastThinCullCataclysm = cataclysmActive;

    for (const batch of this.cullableThinBatches.values()) {
      if (batch.supersededByModel) {
        for (const target of batch.targets) {
          target.mesh.isVisible = false;
          setThinCount(target.far?.mesh, 0);
        }
        continue;
      }
      if (batch.biomeGate && batch.biomeGate !== this.activeBiomeId) {
        if (batch.lastVisibleCount !== 0) {
          batch.lastVisibleCount = 0;
          for (const target of batch.targets) {
            setThinCount(target.mesh, 0);
            setThinCount(target.far?.mesh, 0);
          }
        }
        continue;
      }

      const maxDist = cataclysmActive ? batch.maxDistCataclysm : batch.maxDistDefault;
      const keepSq = batch.keepWithinDist * batch.keepWithinDist;
      const count = batch.count;
      const xs = batch.positionsX;
      const zs = batch.positionsZ;
      const rads = batch.radii;
      const targets = batch.targets;
      const targetCount = targets.length;
      let visCount = 0;
      let farCount = 0;

      for (let i = 0; i < count; i += 1) {
        const dx = (xs[i] ?? 0) - cullX;
        const dz = (zs[i] ?? 0) - cullZ;
        const rad = rads[i] ?? 2;
        const distSq = dx * dx + dz * dz;
        const maxR = maxDist + rad;
        if (distSq > maxR * maxR) {
          continue;
        }
        if (distSq > keepSq) {
          const along = dx * fwdX + dz * fwdZ;
          if (sideCull) {
            const across = Math.abs(dx * fwdZ - dz * fwdX);
            if (across * THIN_CULL_SIDE_COS - along * THIN_CULL_SIDE_SIN > rad) {
              continue;
            }
          }
          const behindCos = cataclysmActive ? 0.02 : -0.14;
          if (along < -rad - 2.0) {
            const invDist = 1 / Math.sqrt(distSq);
            if (along * invDist < behindCos) {
              continue;
            }
          }
        }
        const farR = batch.farMeshDist + rad;
        const isFar = distSq > farR * farR;
        const srcOff = i * 16;
        const dstOff = (isFar ? farCount : visCount) * 16;
        for (let t = 0; t < targetCount; t += 1) {
          const target = targets[t];
          if (!target) continue;
          const src = target.fullConjugated;
          const dst = (isFar ? target.far?.scratch : null) ?? target.visibleScratch;
          for (let k = 0; k < 16; k += 1) {
            dst[dstOff + k] = src[srcOff + k] ?? 0;
          }
        }
        if (isFar) farCount += 1;
        else visCount += 1;
      }

      batch.lastVisibleCount = visCount + farCount;
      for (let t = 0; t < targetCount; t += 1) {
        const target = targets[t];
        if (!target) continue;
        setThinCount(target.mesh, visCount);
        setThinCount(target.far?.mesh, farCount);
      }
    }
  }

  private applyPineFallbackMatrices(layout: WorldLayout): void {
    const trunkProto = this.pineFallbackProtos[0];
    const coneProto = this.pineFallbackProtos[1];
    if (!trunkProto || !coneProto) {
      return;
    }
    const biomeId = layout.biomeId;
    const trunkMats: number[] = [];
    const coneMats: number[] = [];
    const scaleScratch = new Vector3();
    const posScratch = new Vector3();
    const quatScratch = new Quaternion();
    const matScratch = new Matrix();
    for (const prop of layout.props) {
      if (prop.kind !== "dead-pine") continue;
      const baseY = this.sampleBiomeHeight(prop.x, prop.z, biomeId) - 0.14;
      const s = prop.scale;
      pushThinInstanceMatrix(
        trunkMats,
        prop.x,
        baseY + 2.5 * s,
        prop.z,
        0,
        prop.yaw,
        0,
        s,
        s,
        s,
        scaleScratch,
        posScratch,
        quatScratch,
        matScratch,
      );
      pushThinInstanceMatrix(
        coneMats,
        prop.x,
        baseY + 3.6 * s,
        prop.z,
        0,
        prop.yaw,
        0,
        s,
        s,
        s,
        scaleScratch,
        posScratch,
        quatScratch,
        matScratch,
      );
      pushThinInstanceMatrix(
        coneMats,
        prop.x,
        baseY + 5.4 * s,
        prop.z,
        0,
        prop.yaw,
        0,
        0.68 * s,
        0.72 * s,
        0.68 * s,
        scaleScratch,
        posScratch,
        quatScratch,
        matScratch,
      );
    }
    for (const [proto, mats] of [
      [trunkProto, trunkMats],
      [coneProto, coneMats],
    ] as const) {
      proto.unfreezeWorldMatrix();
      proto.doNotSyncBoundingInfo = false;
      if (mats.length > 0) {
        proto.parent = this.worldRoot;
        proto.isVisible = true;
        proto.thinInstanceSetBuffer("matrix", new Float32Array(mats), 16, true);
        proto.thinInstanceRefreshBoundingInfo(false);
        freezeMesh(proto);
      } else {
        proto.isVisible = false;
        proto.thinInstanceCount = 0;
      }
    }
  }

  private applyThinInstanceBatchMatrices(
    inst: ModelInstance | null,
    batchData: BuiltThinBatchData | null,
    options?: ThinBatchOptions,
  ): void {
    if (!inst) {
      return;
    }
    const matrices = batchData?.matrices ?? null;
    inst.root.unfreezeWorldMatrix();
    inst.root.position.set(0, 0, 0);
    inst.root.computeWorldMatrix(true);
    const childMeshes = inst.root.getChildMeshes(false);
    const targetMeshes = childMeshes.filter(
      (m): m is Mesh =>
        m instanceof Mesh && m.getTotalVertices() > 0 && !m.name.endsWith(FAR_MESH_SUFFIX),
    );
    if (targetMeshes.length === 0) {
      const fallback = [...childMeshes].reverse().find((m): m is Mesh => m instanceof Mesh);
      if (fallback) {
        targetMeshes.push(fallback);
      }
    }
    const cullTargets: CullableThinBatchTarget[] = [];
    for (let i = 0; i < targetMeshes.length; i += 1) {
      const targetMesh = targetMeshes[i];
      if (!targetMesh) continue;
      if (options?.singleMeshName && i === 0) {
        targetMesh.name = options.singleMeshName;
      }
      targetMesh.unfreezeWorldMatrix();
      targetMesh.doNotSyncBoundingInfo = false;
      targetMesh.isPickable = false;
      const meshWorld = targetMesh.computeWorldMatrix(true);
      if (matrices && matrices.length > 0) {
        const conjugated = conjugateThinInstanceMatrices(matrices, meshWorld);
        if (options?.cullBatchId && batchData) {
          const farMesh = options.farMesh
            ? this.farMeshFor(targetMesh, options.farMesh.ratio)
            : null;
          cullTargets.push({
            mesh: targetMesh,
            fullConjugated: conjugated,
            visibleScratch: new Float32Array(conjugated.length),
            far: farMesh ? { mesh: farMesh, scratch: new Float32Array(conjugated.length) } : null,
          });
        } else {
          targetMesh.isVisible = true;
          targetMesh.thinInstanceSetBuffer("matrix", conjugated, 16, true);
          targetMesh.thinInstanceRefreshBoundingInfo(false);
        }
      } else {
        targetMesh.isVisible = false;
        targetMesh.thinInstanceCount = 0;
      }
    }
    if (options?.cullBatchId) {
      if (cullTargets.length > 0 && batchData && batchData.positionsX.length > 0) {
        this.registerCullableThinBatch(
          options.cullBatchId,
          cullTargets,
          batchData.positionsX,
          batchData.positionsZ,
          batchData.radii,
          options.maxDistDefault ?? 88,
          options.maxDistCataclysm ?? 54,
          options.keepWithinDist ?? 12,
          undefined,
          cullTargets.every((target) => target.far) ? options.farMesh?.dist : undefined,
        );
      } else {
        this.cullableThinBatches.delete(options.cullBatchId);
      }
    }
    inst.freeze();
  }

  /** Built once per batch mesh; it hangs beside it, so disposing the model removes it too. */
  private farMeshFor(source: Mesh, ratio: number): Mesh | null {
    const name = `${source.name}${FAR_MESH_SUFFIX}`;
    const siblings = source.parent?.getChildren((node) => node.name === name) ?? [];
    const known = siblings.find((node): node is Mesh => node instanceof Mesh);
    const far = known ?? createFarMesh(source, name, ratio);
    if (far) {
      far.unfreezeWorldMatrix();
      far.doNotSyncBoundingInfo = false;
      far.computeWorldMatrix(true);
    }
    return far;
  }

  private setSubtreeShadowCasterHidden(root: TransformNode, hidden: boolean): void {
    if (this.staticShadowCasters.length === 0) {
      return;
    }
    const children = new Set<AbstractMesh>(root.getChildMeshes(false));
    if (children.size === 0) {
      return;
    }
    const sg = this.shadowGenerator;
    for (let i = 0; i < this.staticShadowCasters.length; i += 1) {
      const entry = this.staticShadowCasters[i];
      if (!entry || !children.has(entry.mesh)) continue;
      entry.biomeHidden = hidden;
      if (hidden && entry.active) {
        entry.active = false;
        sg?.removeShadowCaster(entry.mesh, false);
      }
    }
  }

  private updateSubtreeShadowCasterCoords(
    root: TransformNode,
    x: number,
    z: number,
    hidden: boolean,
  ): void {
    if (this.staticShadowCasters.length === 0) {
      return;
    }
    const children = new Set<AbstractMesh>(root.getChildMeshes(false));
    if (children.size === 0) {
      return;
    }
    const sg = this.shadowGenerator;
    for (let i = 0; i < this.staticShadowCasters.length; i += 1) {
      const entry = this.staticShadowCasters[i];
      if (!entry || !children.has(entry.mesh)) continue;
      entry.x = x;
      entry.z = z;
      entry.biomeHidden = hidden;
      if (hidden && entry.active) {
        entry.active = false;
        sg?.removeShadowCaster(entry.mesh, false);
      }
    }
  }

  private repositionBiomeSetpieces(layout: WorldLayout): void {
    const biomeId = layout.biomeId;
    this.applyScatterFoliage(layout);

    // 1. Blast Gate (and industrial gantry frame when visible)
    if (this.blastGate) {
      const gx = layout.blastGateCenter.x;
      const gz = layout.blastGateCenter.z;
      const gy = this.sampleBiomeHeight(gx, gz, biomeId);
      this.blastGate.baseX = gx;
      this.blastGate.baseY = gy;
      this.blastGate.baseZ = gz;
      this.blastGate.root.position.set(gx, gy, gz);
      this.blastGate.lastTransformState = null;
      if (this.blastGateFrameNode) {
        this.blastGateFrameNode.unfreezeWorldMatrix();
        this.blastGateFrameNode.position.set(gx, gy, gz);
        refreezeSubtree(this.blastGateFrameNode);
      }
    }

    // 2. Extraction Beacon + Corner Flare Rigs
    if (this.extraction) {
      const ex = layout.extractionCenter.x;
      const ez = layout.extractionCenter.z;
      const ey = this.sampleBiomeHeight(ex, ez, biomeId);
      this.extraction.root.unfreezeWorldMatrix();
      this.extraction.root.position.set(ex, ey + 0.04, ez);
      this.extraction.root.computeWorldMatrix(true);
      for (const flareRig of this.extraction.flareRigs) {
        flareRig.worldX = ex + flareRig.root.position.x;
        flareRig.worldZ = ez + flareRig.root.position.z;
        flareRig.culled = false;
        flareRig.root.setEnabled(true);
        refreezeSubtree(flareRig.root);
      }
    }

    for (let i = 0; i < this.groundMistSlots.length; i += 1) {
      const mist = this.groundMistSlots[i];
      if (!mist) continue;
      mist.baseY = this.sampleBiomeHeight(mist.baseX, mist.baseZ, biomeId) + mist.elevation;
    }

    // 3. Sludge Tendril Nests (disable surplus rigs when biome has fewer nests, e.g. OP 02 has 2)
    for (let i = 0; i < this.nestRigs.length; i += 1) {
      const rig = this.nestRigs[i];
      if (!rig) continue;
      const spawn = layout.nestSpawns[i];
      if (!spawn) {
        rig.biomeActive = false;
        rig.root.setEnabled(false);
        this.updateSubtreeShadowCasterCoords(rig.root, rig.x, rig.z, true);
        continue;
      }
      rig.biomeActive = true;
      rig.id = spawn.id;
      rig.x = spawn.x;
      rig.z = spawn.z;
      rig.lastDestroyed = null;
      const ny = this.sampleBiomeHeight(spawn.x, spawn.z, biomeId);
      rig.root.unfreezeWorldMatrix();
      rig.root.position.set(spawn.x, ny - 0.08, spawn.z);
      rig.craterRoot.position.y = standingWaterDepth(layout.mudZones, spawn.x, spawn.z, ny);
      if (rig.corruptionApron) {
        rig.corruptionApron.rotation.y = (spawn.x * 0.37 + spawn.z * 0.23) % (Math.PI * 2);
      }
      rig.root.setEnabled(true);
      refreezeSubtree(rig.root);
      this.updateSubtreeShadowCasterCoords(rig.root, spawn.x, spawn.z, false);
    }

    // 4. Explosive Barrels
    for (let i = 0; i < this.barrelRigs.length; i += 1) {
      const rig = this.barrelRigs[i];
      if (!rig) continue;
      const spawn = layout.barrelSpawns[i];
      if (!spawn) {
        rig.biomeActive = false;
        rig.culled = false;
        rig.root.setEnabled(false);
        continue;
      }
      rig.biomeActive = true;
      rig.id = spawn.id;
      rig.x = spawn.x;
      rig.z = spawn.z;
      rig.lastExploded = null;
      rig.culled = false;
      const by = this.sampleBiomeHeight(spawn.x, spawn.z, biomeId);
      rig.root.unfreezeWorldMatrix();
      rig.root.position.set(spawn.x, by, spawn.z);
      rig.root.setEnabled(true);
      refreezeSubtree(rig.root);
    }

    // 5. Supply Crates
    for (let i = 0; i < this.crateRigs.length; i += 1) {
      const rig = this.crateRigs[i];
      if (!rig) continue;
      const spawn = layout.crateSpawns[i];
      if (!spawn) {
        rig.biomeActive = false;
        rig.culled = false;
        rig.root.setEnabled(false);
        continue;
      }
      rig.biomeActive = true;
      rig.id = spawn.id;
      rig.x = spawn.x;
      rig.z = spawn.z;
      rig.lastAvailable = null;
      rig.culled = false;
      const cy = this.sampleBiomeHeight(spawn.x, spawn.z, biomeId);
      rig.root.unfreezeWorldMatrix();
      rig.root.position.set(spawn.x, cy, spawn.z);
      rig.root.setEnabled(true);
      refreezeSubtree(rig.root);
    }

    // 6. Winch Pylons (excluding virtual Blast Gate anchor)
    const anchors = layout.winchAnchors.filter((a) => !a.isBlastGate);
    for (let i = 0; i < this.pylonRigs.length; i += 1) {
      const rig = this.pylonRigs[i];
      if (!rig) continue;
      const anchor = anchors[i];
      if (!anchor) {
        rig.biomeActive = false;
        rig.culled = false;
        rig.root.setEnabled(false);
        this.updateSubtreeShadowCasterCoords(rig.root, rig.anchor.x, rig.anchor.z, true);
        continue;
      }
      rig.biomeActive = true;
      rig.anchor = anchor;
      rig.culled = false;
      const ay = this.sampleBiomeHeight(anchor.x, anchor.z, biomeId);
      rig.root.unfreezeWorldMatrix();
      rig.root.position.set(anchor.x, ay - 0.08, anchor.z);
      rig.root.setEnabled(true);
      refreezeSubtree(rig.root);
      this.updateSubtreeShadowCasterCoords(rig.root, anchor.x, anchor.z, false);
    }

    // 7. Wrecked Cars (+ burning wreck fire quads)
    const nrm = { x: 0, y: 1, z: 0 };
    for (let i = 0; i < this.wreckRigs.length; i += 1) {
      const rig = this.wreckRigs[i];
      if (!rig) continue;
      const wreck = layout.wreckedCars[i];
      if (!wreck) {
        rig.biomeActive = false;
        rig.culled = false;
        rig.root.setEnabled(false);
        this.updateSubtreeShadowCasterCoords(rig.root, rig.def.x, rig.def.z, true);
        continue;
      }
      rig.biomeActive = true;
      rig.def = wreck;
      rig.culled = false;
      const wy = this.sampleBiomeHeight(wreck.x, wreck.z, biomeId);
      this.sampleBiomeNormal(wreck.x, wreck.z, biomeId, nrm);
      const cosY = Math.cos(wreck.yaw);
      const sinY = Math.sin(wreck.yaw);
      const localForwardSlope = nrm.x * sinY + nrm.z * cosY;
      const localRightSlope = nrm.x * cosY - nrm.z * sinY;
      rig.root.unfreezeWorldMatrix();
      rig.root.position.set(wreck.x, wy - 0.06, wreck.z);
      rig.root.rotation.set(
        Math.atan2(localForwardSlope, nrm.y) * 0.75,
        wreck.yaw,
        -Math.atan2(localRightSlope, nrm.y) * 0.75,
      );
      rig.root.scaling.set(wreck.scale, wreck.scale, wreck.scale);
      rig.root.setEnabled(true);
      refreezeSubtree(rig.root);
      this.updateSubtreeShadowCasterCoords(rig.root, wreck.x, wreck.z, false);
    }
    const burningWreckIndices = [0, 1, 4];
    for (let b = 0; b < burningWreckIndices.length; b += 1) {
      const idx = burningWreckIndices[b] ?? 0;
      const wreck = layout.wreckedCars[idx];
      for (let q = 0; q < 2; q += 1) {
        const slot = this.wreckFireSlots[b * 2 + q];
        if (!slot) continue;
        if (!wreck) {
          slot.mesh.setEnabled(false);
          continue;
        }
        const wy = this.sampleBiomeHeight(wreck.x, wreck.z, biomeId);
        const hoodX = wreck.x + Math.sin(wreck.yaw) * 1.05;
        const hoodZ = wreck.z + Math.cos(wreck.yaw) * 1.05;
        slot.mesh.setEnabled(true);
        slot.mesh.position.set(hoodX, wy + 1.28, hoodZ);
        slot.mesh.rotation.y = wreck.yaw + q * Math.PI * 0.5 + 0.3;
      }
    }

    // 8. Sandbag Bunkers (dynamically add a rig if the new biome defines more bunkers than OP 01)
    for (let i = 0; i < layout.sandbagBunkers.length; i += 1) {
      const bunker = layout.sandbagBunkers[i];
      if (!bunker) continue;
      let rig = this.sandbagRigs[i];
      if (!rig) {
        const by = this.sampleBiomeHeight(bunker.x, bunker.z, biomeId);
        const root = new TransformNode(`sandbag-root-${bunker.id}`, this.scene);
        root.parent =
          bunker.z < layout.hubBarrierZ && this.hubInteriorRoot
            ? this.hubInteriorRoot
            : this.worldRoot;
        root.position.set(bunker.x, by - 0.05, bunker.z);
        root.rotation.y = bunker.yaw;
        root.scaling.set(bunker.scale, bunker.scale, bunker.scale);
        freezeNode(root);
        this.ownedNodes.push(root);
        rig = {
          def: bunker,
          root,
          fallbacks: [],
          instance: null,
          usingModel: false,
          culled: false,
          biomeActive: true,
          microSubmeshes: [],
          microCulled: false,
        };
        if (this.catalog.isLoaded("sandbag-bunker")) {
          const inst = this.catalog.instantiate("sandbag-bunker", {
            namePrefix: `glb-${bunker.id}`,
            freezeWorldMatrix: false,
          });
          if (inst) {
            inst.root.parent = root;
            inst.root.position.set(0, 0, 0);
            inst.freeze();
            // Skip waist-high sandbag shadow casting to prevent shadow-map bloat
            rig.instance = inst;
            rig.usingModel = true;
            rig.microSubmeshes = collectMicroSubmeshes(inst);
          }
        }
        this.sandbagRigs.push(rig);
        continue;
      }
      rig.biomeActive = true;
      rig.def = bunker;
      rig.culled = false;
      const by = this.sampleBiomeHeight(bunker.x, bunker.z, biomeId);
      rig.root.unfreezeWorldMatrix();
      rig.root.parent =
        bunker.z < layout.hubBarrierZ && this.hubInteriorRoot
          ? this.hubInteriorRoot
          : this.worldRoot;
      rig.root.position.set(bunker.x, by - 0.05, bunker.z);
      rig.root.rotation.y = bunker.yaw;
      rig.root.scaling.set(bunker.scale, bunker.scale, bunker.scale);
      rig.root.setEnabled(true);
      refreezeSubtree(rig.root);
      this.updateSubtreeShadowCasterCoords(rig.root, bunker.x, bunker.z, false);
    }
    for (let i = layout.sandbagBunkers.length; i < this.sandbagRigs.length; i += 1) {
      const rig = this.sandbagRigs[i];
      if (!rig) continue;
      rig.biomeActive = false;
      rig.culled = false;
      rig.root.setEnabled(false);
      this.updateSubtreeShadowCasterCoords(rig.root, rig.def.x, rig.def.z, true);
    }

    // 9. Concrete New Jersey Barriers
    const barriers = layout.colliders.filter((c) => c.kind === "barrier");
    for (let i = 0; i < this.barrierRigs.length; i += 1) {
      const rig = this.barrierRigs[i];
      if (!rig) continue;
      const box = barriers[i];
      if (!box) {
        rig.biomeActive = false;
        rig.culled = false;
        rig.root.setEnabled(false);
        this.updateSubtreeShadowCasterCoords(rig.root, rig.x, rig.z, true);
        continue;
      }
      const cx = (box.minX + box.maxX) * 0.5;
      const cz = (box.minZ + box.maxZ) * 0.5;
      const w = box.maxX - box.minX;
      const d = box.maxZ - box.minZ;
      const rotated = d > w;
      const spanW = rotated ? d : w;
      const spanD = rotated ? w : d;
      const baseY = this.sampleBiomeHeight(cx, cz, biomeId);
      rig.biomeActive = true;
      rig.id = box.id;
      rig.x = cx;
      rig.z = cz;
      rig.culled = false;
      rig.root.unfreezeWorldMatrix();
      rig.root.position.set(cx, baseY - 0.04, cz);
      rig.root.rotation.y = rotated ? Math.PI * 0.5 : 0;
      rig.root.scaling.set(spanW / 6.0, Math.min(1.05, box.height / 1.32), spanD / 1.489);
      rig.root.setEnabled(true);
      refreezeSubtree(rig.root);
      this.updateSubtreeShadowCasterCoords(rig.root, cx, cz, false);
    }

    // 10. Colossal Sludge Tendril Arches (+ footing corruption aprons)
    const arches = layout.props.filter((p) => p.kind === "tendril-arch");
    for (let i = 0; i < this.tendrilArchRigs.length; i += 1) {
      const rig = this.tendrilArchRigs[i];
      if (!rig) continue;
      const prop = arches[i];
      if (!prop) {
        rig.biomeActive = false;
        rig.culled = false;
        rig.root.setEnabled(false);
        for (const apron of rig.aprons) {
          apron.setEnabled(false);
        }
        this.updateSubtreeShadowCasterCoords(rig.root, rig.prop.x, rig.prop.z, true);
        continue;
      }
      rig.biomeActive = true;
      rig.prop = prop;
      rig.culled = false;
      const [footL, footR] = getTendrilArchFootings(prop);
      const archBaseY =
        Math.min(
          this.sampleBiomeHeight(footL.x, footL.z, biomeId),
          this.sampleBiomeHeight(footR.x, footR.z, biomeId),
        ) - 0.35;
      rig.root.unfreezeWorldMatrix();
      rig.root.position.set(prop.x, archBaseY, prop.z);
      rig.root.rotation.y = prop.yaw;
      rig.root.scaling.set(prop.scale, prop.scale, prop.scale);
      rig.root.setEnabled(true);
      refreezeSubtree(rig.root);
      const feet = [footL, footR] as const;
      for (let a = 0; a < rig.aprons.length; a += 1) {
        const apron = rig.aprons[a];
        const foot = feet[a];
        if (!apron || !foot) continue;
        const fy = this.sampleBiomeHeight(foot.x, foot.z, biomeId);
        apron.unfreezeWorldMatrix();
        apron.doNotSyncBoundingInfo = false;
        apron.position.set(foot.x, fy + 0.055, foot.z);
        apron.rotation.y = prop.yaw + (a === 0 ? 0.6 : -0.8);
        apron.scaling.set(3.6 * prop.scale, 1, 3.6 * prop.scale);
        apron.setEnabled(true);
        freezeMesh(apron);
      }
      this.updateSubtreeShadowCasterCoords(rig.root, prop.x, prop.z, false);
    }

    // 11. ThinInstance-Batched Mossy Basalt Boulders (or fallback instances before .glb load)
    this.boulderBatchData = this.buildBoulderMatrices(layout);
    this.boulderMatrices = this.boulderBatchData.matrices;
    if (this.boulderBatchInstance) {
      this.applyThinInstanceBatchMatrices(this.boulderBatchInstance, this.boulderBatchData, {
        singleMeshName: "glb-mossy-boulder-batch",
        cullBatchId: "mossy-boulder",
        maxDistDefault: 88,
        maxDistCataclysm: 88,
        keepWithinDist: 10,
      });
    } else {
      for (let i = 0; i < this.boulderFallbackMeshes.length; i += 1) {
        const mesh = this.boulderFallbackMeshes[i];
        if (!mesh) continue;
        const boulder = layout.boulders[i];
        if (!boulder) {
          mesh.setEnabled(false);
          continue;
        }
        const by = this.sampleBiomeHeight(boulder.x, boulder.z, biomeId);
        mesh.unfreezeWorldMatrix();
        mesh.doNotSyncBoundingInfo = false;
        mesh.position.set(boulder.x, by + boulder.scaleY * 0.2, boulder.z);
        mesh.rotation.set(0, boulder.yaw, 0);
        mesh.scaling.set(boulder.scaleX, boulder.scaleY, boulder.scaleZ);
        mesh.setEnabled(true);
        freezeMesh(mesh);
      }
    }

    // 12. ThinInstance-Batched Dead Pines (or fallback protos before .glb load)
    this.pineBatchData = this.buildPineMatrices(layout);
    this.pineMatrices = this.pineBatchData.matrices;
    if (this.pineBatchInstance) {
      this.applyThinInstanceBatchMatrices(this.pineBatchInstance, this.pineBatchData, {
        cullBatchId: "dead-pine",
        maxDistDefault: 96,
        maxDistCataclysm: 96,
        keepWithinDist: 12,
      });
    } else {
      this.applyPineFallbackMatrices(layout);
    }

    // 12b. ThinInstance-Batched Fallen Logs — rebuild per biome & hide cleanly in OP 03 Neon Motel!
    this.fallenLogBatchData = this.buildFallenLogMatrices(layout);
    this.fallenLogMatrices = this.fallenLogBatchData.matrices;
    if (this.fallenLogBatchInstance) {
      this.applyThinInstanceBatchMatrices(this.fallenLogBatchInstance, this.fallenLogBatchData, {
        singleMeshName: "glb-fallen-log-batch",
        cullBatchId: "fallen-log",
        maxDistDefault: 82,
        maxDistCataclysm: 48,
        keepWithinDist: 10,
      });
    } else {
      const logProto = this.fallenLogFallbackProtos[0];
      if (logProto) {
        logProto.unfreezeWorldMatrix();
        logProto.doNotSyncBoundingInfo = false;
        if (this.fallenLogMatrices && this.fallenLogMatrices.length > 0) {
          logProto.isVisible = true;
          logProto.thinInstanceSetBuffer(
            "matrix",
            new Float32Array(this.fallenLogMatrices),
            16,
            true,
          );
          logProto.thinInstanceRefreshBoundingInfo(false);
          freezeMesh(logProto);
        } else {
          logProto.isVisible = false;
          logProto.thinInstanceCount = 0;
        }
      }
    }

    // 12c. Biome-aware Hunyuan3D Cliff Boulder Embankments & Horizon Sludge Tendril Arches (1 draw call each!)
    this.cliffBoulderBatchData = this.buildCliffBoulderMatrices(layout);
    if (this.cliffBoulderBatchInstance) {
      this.applyThinInstanceBatchMatrices(
        this.cliffBoulderBatchInstance,
        this.cliffBoulderBatchData,
        {
          singleMeshName: "glb-cliff-boulder-batch",
          cullBatchId: "cliff-boulder",
          maxDistDefault: 145,
          maxDistCataclysm: 145,
          keepWithinDist: 16,
          farMesh: CLIFF_FAR_MESH,
        },
      );
    }
    this.sludgeArchBatchData = this.buildSludgeArchHorizonMatrices(layout);
    if (this.sludgeArchBatchInstance) {
      this.applyThinInstanceBatchMatrices(this.sludgeArchBatchInstance, this.sludgeArchBatchData, {
        singleMeshName: "glb-sludge-arch-horizon-batch",
        cullBatchId: "sludge-tendril-arch-horizon",
        maxDistDefault: 165,
        maxDistCataclysm: 165,
        keepWithinDist: 20,
        farMesh: ARCH_FAR_MESH,
      });
    }

    // 12d. Rebuild biome-conformed static prop contact shadows & roadside wet rubble/fern tussock ThinInstance batches
    this.refreshWorldStaticContactShadows(layout);
    this.refreshRoadsideMicroClutter(layout);

    // 13. Roadside Floodlight Towers (follow each biome's WorldLayout coordinates, e.g. OP 03 moves gate floodlight to +12 east)
    const floodlights = layout.props.filter((p) => p.kind === "floodlight");
    for (let i = 0; i < this.floodlightRoots.length; i += 1) {
      const root = this.floodlightRoots[i];
      if (!root) continue;
      const prop = floodlights[i];
      if (!prop) {
        root.setEnabled(false);
        this.updateSubtreeShadowCasterCoords(root, root.position.x, root.position.z, true);
        continue;
      }
      const fy = this.sampleBiomeHeight(prop.x, prop.z, biomeId);
      root.unfreezeWorldMatrix();
      root.position.set(prop.x, fy, prop.z);
      root.rotation.y = prop.yaw;
      root.setEnabled(true);
      refreezeSubtree(root);
      this.updateSubtreeShadowCasterCoords(root, prop.x, prop.z, false);
    }

    // Force fresh static shadow caster culling pass on next sync()
    this.lastShadowCullX = Number.NaN;
    this.lastShadowCullZ = Number.NaN;
  }

  public includeInGlow(mesh: AbstractMesh): void {
    includeMeshInGlow(this.scene, mesh);
  }

  public excludeFromGlow(mesh: Mesh): void {
    this.ps3Env.glowLayer?.addExcludedMesh(mesh);
  }

  public setShadowsPaused(paused: boolean): void {
    if (this.disposed || this.shadowsPaused === paused) {
      return;
    }
    this.shadowsPaused = paused;
    const shadowMap = this.shadowGenerator?.getShadowMap();
    if (shadowMap) {
      shadowMap.refreshRate = paused ? 0 : SHADOW_REFRESH_RATE;
    }
  }

  public setStaticPaused(paused: boolean): void {
    this.setShadowsPaused(paused);
  }

  public setShaderWarmupActive(active: boolean): void {
    if (this.disposed || this.shaderWarmupActive === active) {
      return;
    }
    this.shaderWarmupActive = active;
    if (!this.built) {
      return;
    }
    if (!active) {
      // The staged frames only draw the Outpost. Compile the other operations and parked effects too.
      compileSceneShaders(this.scene, this.ps3Env.glowLayer, getGlowSourceIds(this.scene));
      return;
    }
    const restoreMicros = (rig: { microSubmeshes: AbstractMesh[]; microCulled: boolean }): void => {
      if (!rig.microCulled) return;
      rig.microCulled = false;
      for (let m = 0; m < rig.microSubmeshes.length; m += 1) {
        rig.microSubmeshes[m]?.setEnabled(true);
      }
    };
    for (let i = 0; i < this.wreckRigs.length; i += 1) {
      const rig = this.wreckRigs[i];
      if (!rig?.biomeActive) continue;
      if (rig.culled) {
        rig.culled = false;
        rig.root.setEnabled(true);
      }
      restoreMicros(rig);
    }
    for (let i = 0; i < this.sandbagRigs.length; i += 1) {
      const rig = this.sandbagRigs[i];
      if (!rig?.biomeActive) continue;
      if (rig.culled) {
        rig.culled = false;
        rig.root.setEnabled(true);
      }
      restoreMicros(rig);
    }
    for (let i = 0; i < this.barrierRigs.length; i += 1) {
      const rig = this.barrierRigs[i];
      if (!rig?.biomeActive) continue;
      if (rig.culled) {
        rig.culled = false;
        rig.root.setEnabled(true);
      }
      restoreMicros(rig);
    }
    for (let i = 0; i < this.tendrilArchRigs.length; i += 1) {
      const rig = this.tendrilArchRigs[i];
      if (rig?.biomeActive && rig.culled) {
        rig.culled = false;
        rig.root.setEnabled(true);
        for (let a = 0; a < rig.aprons.length; a += 1) {
          rig.aprons[a]?.setEnabled(true);
        }
      }
    }
    for (let i = 0; i < this.pylonRigs.length; i += 1) {
      const rig = this.pylonRigs[i];
      if (!rig?.biomeActive) continue;
      if (rig.culled) {
        rig.culled = false;
        rig.root.setEnabled(true);
      }
      restoreMicros(rig);
    }
    for (let i = 0; i < this.barrelRigs.length; i += 1) {
      const rig = this.barrelRigs[i];
      if (!rig?.biomeActive) continue;
      if (rig.culled) {
        rig.culled = false;
        if (rig.lastExploded !== true && !rig.root.isEnabled()) {
          rig.root.setEnabled(true);
        }
      }
      restoreMicros(rig);
    }
    for (let i = 0; i < this.crateRigs.length; i += 1) {
      const rig = this.crateRigs[i];
      if (!rig?.biomeActive) continue;
      if (rig.culled) {
        rig.culled = false;
        if (rig.lastAvailable === true && !rig.root.isEnabled()) {
          rig.root.setEnabled(true);
        }
      }
      restoreMicros(rig);
    }
    this.lastThinCullX = Number.NaN;
    this.lastThinCullZ = Number.NaN;
    if (this.extraction) {
      const flareRigs = this.extraction.flareRigs;
      for (let i = 0; i < flareRigs.length; i += 1) {
        const rig = flareRigs[i];
        if (rig?.culled) {
          rig.culled = false;
          rig.root.setEnabled(true);
        }
      }
    }
  }

  private addStaticShadowCaster(
    mesh: AbstractMesh,
    x: number,
    z: number,
    biomeHidden = false,
  ): void {
    const sg = this.shadowGenerator;
    if (!sg || this.disposed) {
      return;
    }
    let active = false;
    if (
      !biomeHidden &&
      Number.isFinite(this.lastShadowCullX) &&
      Number.isFinite(this.lastShadowCullZ)
    ) {
      const dx = x - this.lastShadowCullX;
      const dz = z - this.lastShadowCullZ;
      if (dx * dx + dz * dz <= SHADOW_CULL_RADIUS_SQ) {
        active = true;
        sg.addShadowCaster(mesh, false);
      }
    }
    this.staticShadowCasters.push({ mesh, x, z, active, biomeHidden });
  }

  private removeStaticShadowCaster(mesh: AbstractMesh): void {
    const sg = this.shadowGenerator;
    for (let i = this.staticShadowCasters.length - 1; i >= 0; i -= 1) {
      const entry = this.staticShadowCasters[i];
      if (entry && entry.mesh === mesh) {
        if (entry.active) {
          sg?.removeShadowCaster(mesh, false);
        }
        this.staticShadowCasters.splice(i, 1);
        return;
      }
    }
    sg?.removeShadowCaster(mesh, false);
  }

  private updateStaticShadowCulling(
    focusX: number,
    focusZ: number,
    force = false,
    cataclysmActive = false,
    fwdX = 0,
    fwdZ = 0,
  ): void {
    const sg = this.shadowGenerator;
    if (!sg) {
      return;
    }
    if (!force && Number.isFinite(this.lastShadowCullX) && Number.isFinite(this.lastShadowCullZ)) {
      const cdx = focusX - this.lastShadowCullX;
      const cdz = focusZ - this.lastShadowCullZ;
      if (cdx * cdx + cdz * cdz <= SHADOW_CULL_RECHECK_SQ) {
        return;
      }
    }
    this.lastShadowCullX = focusX;
    this.lastShadowCullZ = focusZ;

    const radiusSq = cataclysmActive ? SHADOW_CULL_RADIUS_CATACLYSM_SQ : SHADOW_CULL_RADIUS_SQ;
    const hasFwd = fwdX * fwdX + fwdZ * fwdZ > 0.25;

    for (let i = this.staticShadowCasters.length - 1; i >= 0; i -= 1) {
      const entry = this.staticShadowCasters[i];
      if (!entry || entry.mesh.isDisposed()) {
        this.staticShadowCasters.splice(i, 1);
        continue;
      }
      const dx = entry.x - focusX;
      const dz = entry.z - focusZ;
      const behindCam = hasFwd && dx * fwdX + dz * fwdZ < -10;
      const shouldCast = !entry.biomeHidden && !behindCam && dx * dx + dz * dz <= radiusSq;
      if (entry.active !== shouldCast) {
        entry.active = shouldCast;
        if (shouldCast) {
          sg.addShadowCaster(entry.mesh, false);
        } else {
          sg.removeShadowCaster(entry.mesh, false);
        }
      }
    }
  }

  public registerShadowCaster(node: TransformNode | AbstractMesh, includeDescendants = true): void {
    const sg = this.shadowGenerator;
    if (!sg || this.disposed) {
      return;
    }
    if (node instanceof AbstractMesh) {
      sg.addShadowCaster(node, includeDescendants);
      return;
    }
    if (includeDescendants) {
      for (const child of node.getChildMeshes(false)) {
        sg.addShadowCaster(child, false);
      }
    }
  }

  public unregisterShadowCaster(
    node: TransformNode | AbstractMesh,
    includeDescendants = true,
  ): void {
    const sg = this.shadowGenerator;
    if (!sg) {
      return;
    }
    if (node instanceof AbstractMesh) {
      sg.removeShadowCaster(node, includeDescendants);
      return;
    }
    if (includeDescendants) {
      for (const child of node.getChildMeshes(false)) {
        sg.removeShadowCaster(child, false);
      }
    }
  }

  private updateShadowFrustum(
    focusX: number,
    focusY: number,
    focusZ: number,
    yaw: number,
    cataclysmActive = false,
  ): void {
    if (!this.shadowGenerator) {
      return;
    }
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);
    const fx = focusX + fwdX * 8;
    const fy = focusY + 1.0;
    const fz = focusZ + fwdZ * 8;

    const projR = fx * this.lightRight.x + fy * this.lightRight.y + fz * this.lightRight.z;
    const projU = fx * this.lightUp.x + fy * this.lightUp.y + fz * this.lightUp.z;
    const projD = fx * this.lightDir.x + fy * this.lightDir.y + fz * this.lightDir.z;

    const snapR = Math.round(projR / SHADOW_TEXEL_WORLD) * SHADOW_TEXEL_WORLD;
    const snapU = Math.round(projU / SHADOW_TEXEL_WORLD) * SHADOW_TEXEL_WORLD;

    const sx = snapR * this.lightRight.x + snapU * this.lightUp.x + projD * this.lightDir.x;
    const sy = snapR * this.lightRight.y + snapU * this.lightUp.y + projD * this.lightDir.y;
    const sz = snapR * this.lightRight.z + snapU * this.lightUp.z + projD * this.lightDir.z;

    this.moonLight.position.set(
      sx - this.lightDir.x * 32,
      sy - this.lightDir.y * 32,
      sz - this.lightDir.z * 32,
    );
    this.updateStaticShadowCulling(focusX, focusZ, false, cataclysmActive, fwdX, fwdZ);
  }

  private registerModelInstanceShadows(
    inst: ModelInstance,
    x: number,
    z: number,
    options?: { readonly excludeBoughs?: boolean; readonly biomeHidden?: boolean },
  ): void {
    const excludeBoughs = options?.excludeBoughs === true;
    const biomeHidden = options?.biomeHidden === true;
    const children = inst.root.getChildMeshes(false);
    // Register ONLY the largest primary silhouette hull per prop (eliminates Wreck hardware/tires/engines & Pylon cables!)
    let largestEligible: AbstractMesh | null = null;
    let largestEligibleIndices = -1;
    let fallbackLargest: AbstractMesh | null = null;
    let fallbackIndices = -1;

    for (const child of children) {
      const idxCount = child.getTotalIndices();
      if (idxCount > fallbackIndices) {
        fallbackIndices = idxCount;
        fallbackLargest = child;
      }
      if (STATIC_MODEL_SHADOW_EXCLUDE_RE.test(child.name)) {
        continue;
      }
      if (excludeBoughs && PINE_BOUGH_SHADOW_EXCLUDE_RE.test(child.name)) {
        continue;
      }
      if (idxCount > largestEligibleIndices) {
        largestEligibleIndices = idxCount;
        largestEligible = child;
      }
    }
    const caster = largestEligible ?? fallbackLargest;
    if (caster) {
      this.addStaticShadowCaster(caster, x, z, biomeHidden);
    }
  }

  private unregisterAndDisposeFallbacks(fallbacks: AbstractMesh[]): void {
    for (const fb of fallbacks) {
      this.removeStaticShadowCaster(fb);
      fb.dispose();
    }
    fallbacks.length = 0;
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
    this.buildOutpostHubStructures();
    this.buildBiomeLandmarks();
    this.buildSculptedTerrainReliefAndAoSkirts();
    this.buildExteriorMilCrateAnchors();
    this.buildSetDressing();
    this.buildPropsAndPylons();
    this.buildMarshFoliageAndScatter();
    this.blastGate = this.buildBlastGate();
    this.buildNests();
    this.buildBarrels();
    this.buildCrates();
    this.extraction = this.buildExtractionBeacon();
    this.buildWeatherEffects();
    this.built = true;

    this.applyBiomeVisibility(this.layout.biomeId);
    const activeSkyBiome = this.currentSkyBiome ?? "sludge-valley";
    // Each biome's terrain height table is built on first use (25 ms for the church, 20 for the motel).
    // Build them behind the loading screen instead of on the first deploy.
    const biomeBeforeWarmup = getActiveBiome();
    for (const biomeId of ALL_BIOMES) {
      setActiveBiome(biomeId);
      sampleTerrainHeight(0, 0);
    }
    setActiveBiome(biomeBeforeWarmup);
    if (this.groundMesh) {
      for (const operationId of ALL_OPERATIONS) {
        const { biomeId, extractionCenter } = createWorldLayoutForOperation(operationId);
        this.getTerrainSurface(this.groundMesh, biomeId, extractionCenter);
      }
    }
    // Decode every sky now: a first visit used to spend 10 ms uploading its panorama mid-deploy.
    for (const skyBiome of Object.keys(ATMOSPHERE_PRESETS) as SkyDomeBiomeId[]) {
      this.getOrCreateBiomeSkyTexture(skyBiome);
    }
    this.applySkyBiomeVisuals(activeSkyBiome, ATMOSPHERE_PRESETS[activeSkyBiome]);

    this.rebuildFromModels();
    if (Number.isFinite(this.lastShadowCullX) && Number.isFinite(this.lastShadowCullZ)) {
      this.updateStaticShadowCulling(this.lastShadowCullX, this.lastShadowCullZ, true);
    }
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
      readonly opacityTexture?: BaseTexture | null;
      readonly bumpTexture?: BaseTexture | null;
      readonly bumpLevel?: number;
      readonly textureTintHex?: string;
      readonly roundedFoliage?: boolean;
      readonly backFaceCulling?: boolean;
      readonly disableDepthWrite?: boolean;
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
        mat.transparencyMode = Material.MATERIAL_ALPHATEST;
        mat.alphaCutOff = options.alphaCutOff;
      }
    } else {
      mat.diffuseColor = Color3.FromHexString(diffuseHex);
    }

    if (options.opacityTexture) {
      mat.opacityTexture = options.opacityTexture;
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
      if (!options.backFaceCulling) {
        // Rounded foliage normals already face the light; flipping them per side brings black cards back
        mat.twoSidedLighting = options.roundedFoliage !== true;
      }
    }
    if (options.disableDepthWrite === true) {
      mat.disableDepthWrite = true;
    }
    mat.maxSimultaneousLights = options.maxLights ?? 3;
    if (options.freeze !== false) {
      mat.freeze();
    }
    (options.bucket ?? this.ownedMaterials).push(mat);
    return mat;
  }

  private makePbrSurfaceMat(
    name: string,
    albedoHex: string,
    options: {
      readonly albedoTexture?: BaseTexture | null;
      readonly bumpTexture?: BaseTexture | null;
      readonly opacityTexture?: BaseTexture | null;
      readonly bumpLevel?: number;
      readonly roughness: number;
      readonly metallic?: number;
      readonly environmentIntensity?: number;
      readonly alpha?: number;
      readonly transparencyMode?: number;
      readonly disableDepthWrite?: boolean;
      readonly backFaceCulling?: boolean;
      readonly maxLights?: number;
      readonly freeze?: boolean;
    },
  ): PBRMaterial {
    const mat = new PBRMaterial(name, this.scene);
    mat.albedoColor = Color3.FromHexString(albedoHex);
    if (options.albedoTexture) {
      mat.albedoTexture = options.albedoTexture;
    }
    if (options.bumpTexture) {
      mat.bumpTexture = options.bumpTexture;
      if (options.bumpLevel !== undefined) {
        mat.bumpTexture.level = options.bumpLevel;
      }
    }
    if (options.opacityTexture) {
      mat.opacityTexture = options.opacityTexture;
    }
    mat.metallic = options.metallic ?? 0.0;
    mat.roughness = options.roughness;
    mat.usePhysicalLightFalloff = false;
    mat.enableSpecularAntiAliasing = true;
    mat.environmentIntensity = options.environmentIntensity ?? 0.5;
    if (options.alpha !== undefined) {
      mat.alpha = options.alpha;
    }
    if (options.transparencyMode !== undefined) {
      mat.transparencyMode = options.transparencyMode;
    }
    if (options.disableDepthWrite === true) {
      mat.disableDepthWrite = true;
    }
    if (options.backFaceCulling !== undefined) {
      mat.backFaceCulling = options.backFaceCulling;
      if (!options.backFaceCulling) {
        mat.twoSidedLighting = true;
      }
    }
    mat.maxSimultaneousLights = options.maxLights ?? 4;
    if (options.freeze !== false) {
      mat.freeze();
    }
    this.ownedMaterials.push(mat);
    return mat;
  }

  private makeEmissiveMat(
    name: string,
    emissiveHex: string,
    options: {
      readonly emissiveTexture?: BaseTexture | null;
      readonly opacityTexture?: BaseTexture | null;
      readonly alpha?: number;
      readonly alphaMode?: number;
      readonly backFaceCulling?: boolean;
      readonly disableDepthWrite?: boolean;
      readonly freeze?: boolean;
      readonly bucket?: StandardMaterial[];
    } = {},
  ): StandardMaterial {
    const mat = new StandardMaterial(name, this.scene);
    mat.disableLighting = true;
    if (options.emissiveTexture) {
      // CRITICAL: Babylon adds emissiveColor + emissiveTexture, so emissiveColor MUST be Black
      // when emissiveTexture is attached to prevent whiteout blow-out!
      mat.emissiveTexture = options.emissiveTexture;
      mat.emissiveColor = Color3.Black();
      mat.diffuseColor = Color3.Black();
      mat.specularColor = Color3.Black();
    } else {
      mat.emissiveColor = Color3.FromHexString(emissiveHex);
    }
    if (options.opacityTexture) {
      mat.opacityTexture = options.opacityTexture;
    }
    if (options.alpha !== undefined) {
      mat.alpha = options.alpha;
    }
    if (options.alphaMode !== undefined) {
      mat.alphaMode = options.alphaMode;
    }
    if (options.backFaceCulling !== undefined) {
      mat.backFaceCulling = options.backFaceCulling;
      if (!options.backFaceCulling) {
        mat.twoSidedLighting = true;
      }
    }
    if (options.disableDepthWrite === true) {
      mat.disableDepthWrite = true;
    }
    if (options.freeze !== false) {
      mat.freeze();
    }
    (options.bucket ?? this.ownedMaterials).push(mat);
    return mat;
  }

  private createBacklitSignTexture(
    name: string,
    width: number,
    height: number,
    title: string,
    subtitle: string,
    accentHex: string,
    bgHex: string,
  ): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const tex = new DynamicTexture(name, { width, height }, this.scene, true);
    const ctx = tex.getContext();

    // Weathered military backlit panel housing
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, width, height);

    // Subtle warm/cyan interior glow vignette
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, "rgba(255, 255, 255, 0.14)");
    grad.addColorStop(0.5, "rgba(255, 255, 255, 0.03)");
    grad.addColorStop(1, "rgba(0, 0, 0, 0.32)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Tactical border & corner hazard brackets
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = Math.max(3, Math.round(height * 0.05));
    ctx.beginPath();
    ctx.rect(6, 6, width - 12, height - 12);
    ctx.stroke();

    ctx.fillStyle = accentHex;
    ctx.fillRect(10, 10, width - 20, Math.max(4, Math.round(height * 0.06)));
    ctx.fillRect(
      10,
      height - 10 - Math.max(4, Math.round(height * 0.06)),
      width - 20,
      Math.max(4, Math.round(height * 0.06)),
    );

    // Crisp stencil typography with auto-fit horizontal margin (guarded for mock Canvas2D harnesses)
    const rawCtx = ctx as unknown as {
      font?: string;
      textAlign?: string;
      textBaseline?: string;
      measureText?: (text: string) => { width: number };
      fillText?: (text: string, x: number, y: number, maxWidth?: number) => void;
    };
    if (typeof rawCtx.fillText === "function") {
      rawCtx.textAlign = "center";
      rawCtx.textBaseline = "middle";
      const maxTextW = Math.max(40, width - Math.max(36, Math.round(width * 0.14)));
      let titlePx = Math.round(height * (subtitle.length > 0 ? 0.34 : 0.42));
      rawCtx.font = `900 ${String(titlePx)}px Impact, "Arial Black", sans-serif`;
      if (typeof rawCtx.measureText === "function") {
        const measured = rawCtx.measureText(title).width;
        if (measured > maxTextW && measured > 0) {
          titlePx = Math.max(12, Math.floor(titlePx * (maxTextW / measured)));
          rawCtx.font = `900 ${String(titlePx)}px Impact, "Arial Black", sans-serif`;
        }
      }
      ctx.fillStyle = accentHex;
      rawCtx.fillText(
        title,
        width * 0.5,
        subtitle.length > 0 ? height * 0.43 : height * 0.52,
        maxTextW,
      );

      if (subtitle.length > 0) {
        let subPx = Math.round(height * 0.17);
        rawCtx.font = `700 ${String(subPx)}px "Courier New", monospace`;
        if (typeof rawCtx.measureText === "function") {
          const measuredSub = rawCtx.measureText(subtitle).width;
          if (measuredSub > maxTextW && measuredSub > 0) {
            subPx = Math.max(10, Math.floor(subPx * (maxTextW / measuredSub)));
            rawCtx.font = `700 ${String(subPx)}px "Courier New", monospace`;
          }
        }
        ctx.fillStyle = "#E8EEF4";
        rawCtx.fillText(subtitle, width * 0.5, height * 0.74, maxTextW);
      }
    }

    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = 1;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private createWaterShorelineMaskTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 128;
    const tex = new DynamicTexture(
      "toxic-tex-water-shoreline-mask",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;

    for (let y = 0; y < size; y += 1) {
      const ny = (y / (size - 1)) * 2 - 1;
      for (let x = 0; x < size; x += 1) {
        const nx = (x / (size - 1)) * 2 - 1;
        const r = Math.hypot(nx, ny);
        const ang = Math.atan2(ny, nx);
        // Organic irregular shoreline radius modulation so marsh water blends seamlessly into mud
        const wobble =
          Math.sin(ang * 3 + 0.4) * 0.08 +
          Math.cos(ang * 5 - 1.1) * 0.055 +
          Math.sin(ang * 7 + 2.3) * 0.03;
        const inner = 0.36 + wobble * 0.45;
        const outer = 0.9 + wobble;
        let alpha = 1;
        if (r >= outer) {
          alpha = 0;
        } else if (r > inner) {
          const t = (r - inner) / Math.max(0.01, outer - inner);
          const smooth = t * t * (3 - 2 * t);
          alpha = 1 - smooth;
        }
        // Extra safety fade right against UV borders so zero rectangular seams can ever appear
        const edgeDist = Math.min(1 - Math.abs(nx), 1 - Math.abs(ny));
        if (edgeDist < 0.14) {
          const et = Math.max(0, edgeDist / 0.14);
          alpha *= et * et * (3 - 2 * et);
        }
        const byte = Math.max(0, Math.min(255, Math.round(alpha * 255)));
        const idx = (y * size + x) * 4;
        data[idx] = byte;
        data[idx + 1] = byte;
        data[idx + 2] = byte;
        data[idx + 3] = byte;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = 1;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private createWetPuddleMaskTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 128;
    const tex = new DynamicTexture(
      "toxic-tex-wet-puddle-mask",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;

    for (let y = 0; y < size; y += 1) {
      const ny = (y / (size - 1)) * 2 - 1;
      for (let x = 0; x < size; x += 1) {
        const nx = (x / (size - 1)) * 2 - 1;
        const r = Math.hypot(nx, ny);
        const ang = Math.atan2(ny, nx);
        // Multi-lobed organic puddle silhouette with wide soft radial feathering (zero hard geometric edges!)
        const wobble =
          Math.sin(ang * 2 + 0.7) * 0.1 +
          Math.cos(ang * 3 - 0.5) * 0.08 +
          Math.sin(ang * 5 + 1.8) * 0.045;
        const inner = 0.12 + wobble * 0.25;
        const outer = 0.82 + wobble * 0.75;
        let alpha = 1;
        if (r >= outer) {
          alpha = 0;
        } else if (r > inner) {
          const t = (r - inner) / Math.max(0.01, outer - inner);
          const smooth = t * t * (3 - 2 * t);
          alpha = (1 - smooth) * (1 - smooth * 0.35);
        }
        const edgeDist = Math.min(1 - Math.abs(nx), 1 - Math.abs(ny));
        if (edgeDist < 0.2) {
          const et = Math.max(0, edgeDist / 0.2);
          alpha *= et * et * (3 - 2 * et);
        }
        const byte = Math.max(0, Math.min(255, Math.round(alpha * 255)));
        const idx = (y * size + x) * 4;
        data[idx] = byte;
        data[idx + 1] = byte;
        data[idx + 2] = byte;
        data[idx + 3] = byte;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = 1;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private createWarmFloorSpillTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 128;
    const tex = new DynamicTexture(
      "toxic-tex-barracks-floor-spill",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;

    for (let y = 0; y < size; y += 1) {
      const ny = (y / (size - 1)) * 2 - 1;
      for (let x = 0; x < size; x += 1) {
        const nx = (x / (size - 1)) * 2 - 1;
        const r = Math.hypot(nx, ny);
        const falloff = r >= 1 ? 0 : Math.pow(1 - r, 1.85);
        const idx = (y * size + x) * 4;
        data[idx] = 255;
        data[idx + 1] = 160;
        data[idx + 2] = 64;
        data[idx + 3] = Math.max(0, Math.min(255, Math.round(falloff * 255)));
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private createSoftEmberTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 32;
    const tex = new DynamicTexture(
      "toxic-tex-ember-spark",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;

    for (let y = 0; y < size; y += 1) {
      const ny = (y / (size - 1)) * 2 - 1;
      for (let x = 0; x < size; x += 1) {
        const nx = (x / (size - 1)) * 2 - 1;
        const r = Math.hypot(nx, ny);
        const alpha = r >= 1 ? 0 : Math.pow(1 - r, 2.2);
        const idx = (y * size + x) * 4;
        data[idx] = 255;
        data[idx + 1] = Math.round(145 + alpha * 85);
        data[idx + 2] = Math.round(35 + alpha * 65);
        data[idx + 3] = Math.max(0, Math.min(255, Math.round(alpha * 255)));
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private createFloodlightBeamTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const width = 64;
    const height = 128;
    const tex = new DynamicTexture(
      "toxic-tex-floodlight-beam",
      { width, height },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, width, height);
    const data = img.data;

    for (let y = 0; y < height; y += 1) {
      const v = y / (height - 1); // 0 = lamp emitter top, 1 = misty ground fadeout
      const topFade = v < 0.08 ? v / 0.08 : 1;
      const botFade = Math.pow(Math.max(0, 1 - v), 2.15);
      for (let x = 0; x < width; x += 1) {
        const u = x / width;
        // Soft atmospheric light-shaft wisps around cylinder circumference
        const shaft =
          0.78 +
          0.14 * Math.sin(u * Math.PI * 6 + v * 1.6) +
          0.08 * Math.cos(u * Math.PI * 10 - v * 2.2);
        const alpha = Math.max(0, Math.min(1, topFade * botFade * shaft));
        const byte = Math.round(alpha * 255);
        const idx = (y * width + x) * 4;
        data[idx] = byte;
        data[idx + 1] = byte;
        data[idx + 2] = byte;
        data[idx + 3] = byte;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private createHorizonMistBandTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const width = 16;
    const height = 128;
    const tex = new DynamicTexture(
      "toxic-tex-horizon-mist-band",
      { width, height },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, width, height);
    const data = img.data;

    for (let y = 0; y < height; y += 1) {
      // y = 0 maps to cylinder top rim (v = 1); y = height - 1 maps to bottom rim (v = 0)
      const t = y / (height - 1);
      let alpha = 0;
      if (t > 0.06 && t < 0.96) {
        if (t < 0.72) {
          const u = (t - 0.06) / (0.72 - 0.06);
          const smooth = u * u * (3 - 2 * u);
          // Extra top-rim cubic feathering dissolves the horizon veil seamlessly into twilight sky
          alpha = smooth * u;
        } else {
          const d = (t - 0.72) / (0.96 - 0.72);
          alpha = 1 - d * d * (3 - 2 * d);
        }
      }
      const byte = Math.max(0, Math.min(255, Math.round(alpha * 255)));
      for (let x = 0; x < width; x += 1) {
        const idx = (y * width + x) * 4;
        data[idx] = byte;
        data[idx + 1] = byte;
        data[idx + 2] = byte;
        data[idx + 3] = byte;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = 1;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private createWarmWallWashTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 128;
    const tex = new DynamicTexture(
      "toxic-tex-barracks-wall-wash",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;

    for (let y = 0; y < size; y += 1) {
      const v = y / (size - 1);
      // Warm ceiling-strip tungsten wash brightest upper-center, feathering gently to all edges
      const ny = (v - 0.34) / 0.66;
      const vEdge = Math.min(v, 1 - v);
      const vMask = vEdge < 0.16 ? (vEdge / 0.16) * (vEdge / 0.16) : 1;
      for (let x = 0; x < size; x += 1) {
        const u = x / (size - 1);
        const nx = (u - 0.5) * 2;
        const uEdge = Math.min(u, 1 - u);
        const uMask = uEdge < 0.14 ? (uEdge / 0.14) * (uEdge / 0.14) : 1;
        const r = Math.hypot(nx * 0.92, ny * 0.95);
        const falloff = r >= 1 ? 0 : Math.pow(1 - r, 1.95) * uMask * vMask;
        const idx = (y * size + x) * 4;
        data[idx] = 255;
        data[idx + 1] = Math.round(156 + falloff * 52);
        data[idx + 2] = Math.round(52 + falloff * 46);
        data[idx + 3] = Math.max(0, Math.min(255, Math.round(falloff * 255)));
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private createCorruptionApronTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 128;
    const tex = new DynamicTexture(
      "toxic-tex-corruption-apron",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;

    for (let y = 0; y < size; y += 1) {
      const ny = (y / (size - 1)) * 2 - 1;
      for (let x = 0; x < size; x += 1) {
        const nx = (x / (size - 1)) * 2 - 1;
        const dist = Math.hypot(nx, ny);
        const ang = Math.atan2(ny, nx);

        // Creeping radial obsidian tendrils + branching arterial crimson roots
        const lobes =
          0.12 * Math.sin(ang * 5 + 0.6) +
          0.08 * Math.cos(ang * 9 - 1.4) +
          0.045 * Math.sin(ang * 14 + 2.1);
        const maxR = 0.84 + lobes;
        let alpha = 0;
        if (dist < maxR) {
          const t = Math.max(0, 1 - dist / Math.max(0.1, maxR));
          alpha = Math.min(1, Math.pow(t, 0.72) * 1.15);
        }
        const edgeDist = Math.min(1 - Math.abs(nx), 1 - Math.abs(ny));
        if (edgeDist < 0.1) {
          alpha *= Math.max(0, edgeDist / 0.1);
        }

        // Radial crimson arterial veins radiating out of the obsidian core
        const veinWave = Math.abs(Math.sin(ang * 7 + dist * 6.5 + Math.cos(ang * 3) * 0.9));
        const veinStrength =
          veinWave < 0.16 && dist > 0.14 && dist < maxR * 0.88
            ? (1 - veinWave / 0.16) * (1 - dist / maxR)
            : 0;
        const coreGlow = dist < 0.36 ? Math.pow(1 - dist / 0.36, 1.8) * 0.65 : 0;
        const redAmt = Math.min(1, veinStrength * 0.92 + coreGlow);

        const r = Math.round(16 + redAmt * 214);
        const g = Math.round(18 + redAmt * 24 + coreGlow * 36);
        const b = Math.round(23 + redAmt * 14);
        const idx = (y * size + x) * 4;
        data[idx] = Math.min(255, r);
        data[idx + 1] = Math.min(255, g);
        data[idx + 2] = Math.min(255, b);
        data[idx + 3] = Math.max(0, Math.min(255, Math.round(alpha * 255)));
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private createRainStreakTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const width = 8;
    const height = 32;
    const tex = new DynamicTexture("toxic-tex-rain-streak", { width, height }, this.scene, true);
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, width, height);
    const data = img.data;

    for (let y = 0; y < height; y += 1) {
      const v = y / (height - 1);
      // Tapered top tail brightening toward lower raindrop head
      const vFade = v < 0.82 ? Math.pow(v / 0.82, 1.35) : Math.max(0, (1 - v) / 0.18);
      for (let x = 0; x < width; x += 1) {
        const nx = (x / (width - 1)) * 2 - 1;
        const hFade = Math.max(0, 1 - nx * nx);
        const alpha = vFade * hFade;
        const idx = (y * width + x) * 4;
        data[idx] = 195;
        data[idx + 1] = 232;
        data[idx + 2] = 246;
        data[idx + 3] = Math.max(0, Math.min(255, Math.round(alpha * 255)));
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private createGroundMistTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 64;
    const tex = new DynamicTexture(
      "toxic-tex-ground-mist",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;

    for (let y = 0; y < size; y += 1) {
      const ny = (y / (size - 1)) * 2 - 1;
      for (let x = 0; x < size; x += 1) {
        const nx = (x / (size - 1)) * 2 - 1;
        // The lower half (ny > 0) thins out before the ground, which would cut it with a hard line
        const r = Math.hypot(nx * 0.96, ny * (ny > 0 ? 2.3 : 1.15));
        const wisp = 0.82 + 0.18 * Math.sin(nx * 4.2 + ny * 3.1) * Math.cos(nx * 2.5 - ny * 4.0);
        const alpha = r >= 1 ? 0 : Math.pow(1 - r, 2.2) * wisp;
        const idx = (y * size + x) * 4;
        data[idx] = 122;
        data[idx + 1] = 176;
        data[idx + 2] = 186;
        data[idx + 3] = Math.max(0, Math.min(255, Math.round(alpha * 255)));
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private createWreckFireTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 64;
    const tex = new DynamicTexture(
      "toxic-tex-wreck-fire",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;

    for (let y = 0; y < size; y += 1) {
      const v = y / (size - 1); // 0 = top tongue, 1 = glowing base
      const ny = (v - 0.68) / 0.68;
      for (let x = 0; x < size; x += 1) {
        const u = x / (size - 1);
        const nx = (u - 0.5) * 2;
        const wobble = Math.sin(v * 9.5 + u * 5.0) * 0.16 * (1 - v);
        const widthFactor = 0.55 + v * 0.6;
        const r = Math.hypot((nx + wobble) / widthFactor, ny * 0.88);
        const alpha = r >= 1 ? 0 : Math.pow(1 - r, 1.9);
        const core = Math.pow(alpha, 1.6);
        const idx = (y * size + x) * 4;
        data[idx] = 255;
        data[idx + 1] = Math.round(96 + core * 145);
        data[idx + 2] = Math.round(16 + core * 96);
        data[idx + 3] = Math.max(0, Math.min(255, Math.round(alpha * 255)));
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  /**
   * Soft feathered alpha mask for OP 02's mountain highway ribbon & gravel plaza apron
   * so asphalt shoulders blend organically into mossy forest dirt with zero sharp rectangular cutoffs.
   */
  private createHighwayEdgeMaskTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const width = 128;
    const height = 128;
    const tex = new DynamicTexture(
      "op2-tex-highway-edge-mask",
      { width, height },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, width, height);
    const data = img.data;

    for (let y = 0; y < height; y += 1) {
      const v = y / (height - 1);
      // Softly feather south & north ends so the road never terminates in a crisp straight bar
      const endSouth = v < 0.08 ? v / 0.08 : 1;
      const endNorth = v > 0.88 ? (1 - v) / 0.12 : 1;
      const endAlpha = Math.max(0, Math.min(1, Math.min(endSouth, endNorth)));
      for (let x = 0; x < width; x += 1) {
        const u = x / (width - 1);
        const sideDist = Math.min(u, 1 - u);
        // Subtle organic shoulder wobble along road length
        const wobble =
          0.025 * Math.sin(v * Math.PI * 14 + u * 5) + 0.015 * Math.cos(v * Math.PI * 29);
        const sideT = Math.max(0, Math.min(1, (sideDist - 0.03 + wobble) / 0.14));
        const smoothSide = sideT * sideT * (3 - 2 * sideT);
        const smoothEnd = endAlpha * endAlpha * (3 - 2 * endAlpha);
        const alpha = smoothSide * smoothEnd;
        const byte = Math.max(0, Math.min(255, Math.round(alpha * 255)));
        const idx = (y * width + x) * 4;
        data[idx] = byte;
        data[idx + 1] = byte;
        data[idx + 2] = byte;
        data[idx + 3] = byte;
      }
    }

    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = 2;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private createFlareFlameTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 64;
    const tex = new DynamicTexture(
      "toxic-tex-flare-flame",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;

    for (let y = 0; y < size; y += 1) {
      const v = y / (size - 1);
      const ny = (v - 0.72) / 0.72;
      for (let x = 0; x < size; x += 1) {
        const u = x / (size - 1);
        const nx = (u - 0.5) * 2;
        const tongue =
          Math.sin(v * 11.5 + u * 6.0) * 0.14 * (1 - v) +
          Math.cos(v * 17.0 - u * 4.5) * 0.08 * (1 - v);
        const widthProfile = 0.24 + Math.pow(v, 0.75) * 0.66;
        const r = Math.hypot((nx + tongue) / widthProfile, ny * 0.92);
        const alpha = r >= 1 ? 0 : Math.pow(1 - r, 1.85);
        const hotCore = Math.pow(alpha, 1.5);
        const idx = (y * size + x) * 4;
        data[idx] = 255;
        data[idx + 1] = Math.min(255, Math.round(92 + hotCore * 160));
        data[idx + 2] = Math.min(255, Math.round(18 + hotCore * 180));
        data[idx + 3] = Math.max(0, Math.min(255, Math.round(alpha * 255)));
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private createFlareSmokeTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 64;
    const tex = new DynamicTexture(
      "toxic-tex-flare-smoke",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;

    for (let y = 0; y < size; y += 1) {
      const ny = (y / (size - 1)) * 2 - 1;
      for (let x = 0; x < size; x += 1) {
        const nx = (x / (size - 1)) * 2 - 1;
        const swirl = 0.16 * Math.sin(nx * 4.8 + ny * 3.6) + 0.11 * Math.cos(nx * 3.1 - ny * 5.2);
        const r = Math.hypot(nx * 1.05 + swirl * 0.45, ny * 0.95 - swirl * 0.35);
        const alpha = r >= 1 ? 0 : Math.pow(1 - r, 2.0) * (0.78 + 0.22 * (1 - ny * 0.5));
        const shade = Math.round(28 + (1 - r) * 26);
        const idx = (y * size + x) * 4;
        data[idx] = shade;
        data[idx + 1] = shade + 3;
        data[idx + 2] = shade + 6;
        data[idx + 3] = Math.max(0, Math.min(255, Math.round(alpha * 255)));
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private createRadialHaloTexture(
    name: string,
    rCol: number,
    gCol: number,
    bCol: number,
    withStarGlint = false,
  ): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 64;
    const tex = new DynamicTexture(name, { width: size, height: size }, this.scene, true);
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;

    for (let y = 0; y < size; y += 1) {
      const ny = (y / (size - 1)) * 2 - 1;
      for (let x = 0; x < size; x += 1) {
        const nx = (x / (size - 1)) * 2 - 1;
        const r = Math.hypot(nx, ny);
        let alpha = r >= 1 ? 0 : Math.pow(1 - r, 2.35);
        if (withStarGlint && r < 0.95) {
          const crossH = Math.exp(-Math.abs(ny) * 14) * Math.max(0, 1 - Math.abs(nx));
          const crossV = Math.exp(-Math.abs(nx) * 14) * Math.max(0, 1 - Math.abs(ny));
          alpha = Math.min(1, alpha + (crossH * 0.42 + crossV * 0.28) * (1 - r));
        }
        const core = Math.pow(alpha, 1.8);
        const idx = (y * size + x) * 4;
        data[idx] = Math.min(255, Math.round(rCol + (255 - rCol) * core * 0.65));
        data[idx + 1] = Math.min(255, Math.round(gCol + (255 - gCol) * core * 0.65));
        data[idx + 2] = Math.min(255, Math.round(bCol + (255 - bCol) * core * 0.55));
        data[idx + 3] = Math.max(0, Math.min(255, Math.round(alpha * 255)));
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private createCrateStencilTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 128;
    const tex = new DynamicTexture(
      "toxic-tex-crate-stencil",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;

    for (let y = 0; y < size; y += 1) {
      const ny = (y / (size - 1)) * 2 - 1;
      for (let x = 0; x < size; x += 1) {
        const nx = (x / (size - 1)) * 2 - 1;
        const r = Math.hypot(nx, ny);
        const ang = Math.atan2(ny, nx);
        let alpha = 0;
        const dashWave = Math.cos(ang * 4);
        if (r > 0.74 && r < 0.88 && dashWave > -0.45) {
          const ringEdge = Math.min((r - 0.74) / 0.03, (0.88 - r) / 0.03, 1);
          const gapEdge = Math.min(1, (dashWave + 0.45) / 0.16);
          alpha = ringEdge * gapEdge * 0.82;
        }
        if (r > 0.62 && r < 0.74 && Math.abs(Math.sin(ang * 2)) > 0.94) {
          alpha = Math.max(alpha, 0.55);
        }
        const idx = (y * size + x) * 4;
        data[idx] = 66;
        data[idx + 1] = 218;
        data[idx + 2] = 104;
        data[idx + 3] = Math.max(0, Math.min(255, Math.round(alpha * 255)));
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private createExtractionBeamTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const width = 64;
    const height = 128;
    const tex = new DynamicTexture(
      "toxic-tex-extraction-beam",
      { width, height },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, width, height);
    const data = img.data;

    for (let y = 0; y < height; y += 1) {
      const v = y / (height - 1);
      const topFade = Math.pow(v, 1.9);
      const baseFade = v > 0.88 ? Math.max(0, (1 - v) / 0.12) : 1;
      for (let x = 0; x < width; x += 1) {
        const u = x / width;
        const shafts =
          0.66 +
          0.2 * Math.sin(u * Math.PI * 6 + v * 2.2) +
          0.14 * Math.cos(u * Math.PI * 10 - v * 3.0);
        const alpha = Math.max(0, Math.min(1, topFade * baseFade * shafts));
        const byte = Math.round(alpha * 255);
        const idx = (y * width + x) * 4;
        data[idx] = byte;
        data[idx + 1] = byte;
        data[idx + 2] = byte;
        data[idx + 3] = byte;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private createExtractionRingStencilTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 256;
    const tex = new DynamicTexture(
      "toxic-tex-extraction-ring",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;

    for (let y = 0; y < size; y += 1) {
      const ny = (y / (size - 1)) * 2 - 1;
      for (let x = 0; x < size; x += 1) {
        const nx = (x / (size - 1)) * 2 - 1;
        const r = Math.hypot(nx, ny);
        const ang = Math.atan2(ny, nx);
        let alpha = 0;

        const dash = Math.cos(ang * 16);
        if (r > 0.84 && r < 0.95 && dash > -0.35) {
          const rFade = Math.min((r - 0.84) / 0.02, (0.95 - r) / 0.02, 1);
          const dFade = Math.min(1, (dash + 0.35) / 0.14);
          alpha = rFade * dFade * 0.92;
        }
        if (r > 0.785 && r < 0.818) {
          const innerFade = Math.min((r - 0.785) / 0.008, (0.818 - r) / 0.008, 1);
          alpha = Math.max(alpha, innerFade * 0.55);
        }
        if (r > 0.68 && r <= 0.85) {
          const glow = Math.pow((r - 0.68) / 0.17, 2.2) * 0.24;
          alpha = Math.max(alpha, glow);
        }
        const cardinal = Math.max(Math.abs(Math.cos(ang * 2)), 0);
        if (r > 0.7 && r < 0.84 && cardinal > 0.992) {
          alpha = Math.max(alpha, 0.88);
        }

        const byte = Math.max(0, Math.min(255, Math.round(alpha * 255)));
        const idx = (y * size + x) * 4;
        data[idx] = byte;
        data[idx + 1] = byte;
        data[idx + 2] = byte;
        data[idx + 3] = byte;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private createSparkBurstTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 64;
    const tex = new DynamicTexture(
      "toxic-tex-spark-burst",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;

    for (let y = 0; y < size; y += 1) {
      const ny = (y / (size - 1)) * 2 - 1;
      for (let x = 0; x < size; x += 1) {
        const nx = (x / (size - 1)) * 2 - 1;
        const r = Math.hypot(nx, ny);
        const ang = Math.atan2(ny, nx);
        let alpha = 0;
        if (r < 1) {
          const core = Math.pow(Math.max(0, 1 - r * 2.1), 2.2);
          const rays =
            Math.pow(Math.abs(Math.cos(ang * 5 + 0.3)), 10) * 0.72 +
            Math.pow(Math.abs(Math.sin(ang * 8 - 0.7)), 14) * 0.58;
          const streak = rays * Math.pow(1 - r, 1.35);
          alpha = Math.min(1, core + streak);
        }
        const hot = Math.pow(alpha, 1.4);
        const idx = (y * size + x) * 4;
        data[idx] = 255;
        data[idx + 1] = Math.min(255, Math.round(150 + hot * 105));
        data[idx + 2] = Math.min(255, Math.round(35 + hot * 195));
        data[idx + 3] = Math.max(0, Math.min(255, Math.round(alpha * 255)));
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private getOrCreateBeaconHaloProto(tone: "amber" | "red"): Mesh {
    if (tone === "amber" && this.beaconHaloAmberProto) {
      return this.beaconHaloAmberProto;
    }
    if (tone === "red" && this.beaconHaloRedProto) {
      return this.beaconHaloRedProto;
    }
    const isAmber = tone === "amber";
    const tex = this.createRadialHaloTexture(
      isAmber ? "toxic-tex-beacon-halo-amber" : "toxic-tex-beacon-halo-red",
      255,
      isAmber ? 182 : 64,
      isAmber ? 58 : 48,
      true,
    );
    const mat = this.makeEmissiveMat(
      isAmber ? "toxic-beacon-halo-amber-mat" : "toxic-beacon-halo-red-mat",
      isAmber ? "#FFBA3A" : "#FF3830",
      {
        emissiveTexture: tex,
        opacityTexture: tex,
        alpha: 0.42,
        alphaMode: Constants.ALPHA_ADD,
        backFaceCulling: false,
        disableDepthWrite: true,
      },
    );
    const parts: Mesh[] = [];
    for (let i = 0; i < 2; i += 1) {
      const plane = CreatePlane(
        `beacon-halo-part-${tone}-${String(i)}`,
        { width: 1, height: 1 },
        this.scene,
      );
      plane.rotation.y = i * Math.PI * 0.5;
      plane.computeWorldMatrix(true);
      parts.push(plane);
    }
    const proto = Mesh.MergeMeshes(parts, true, true, undefined, false, false) ?? parts[0];
    if (!proto) {
      throw new Error(`Failed to create beacon halo proto ${tone}`);
    }
    proto.name = `toxic-beacon-halo-${tone}-proto`;
    proto.material = mat;
    proto.isVisible = false;
    proto.isPickable = false;
    this.excludeFromGlow(proto);
    this.ownedMeshes.push(proto);
    if (isAmber) {
      this.beaconHaloAmberProto = proto;
    } else {
      this.beaconHaloRedProto = proto;
    }
    return proto;
  }

  /**
   * Appends a compact industrial dark-steel lamp cage (mounting collar, top weather cap, and
   * two crossed wire guard hoops) into `cageMeshes` (merged for 0 extra draw calls!) and
   * optionally attaches a subtle soft additive halo sprite around the bulb.
   */
  private addBeaconCageGeometry(
    id: string,
    parent: TransformNode | null,
    x: number,
    y: number,
    z: number,
    radius: number,
    cageMeshes: Mesh[],
    haloTone?: "amber" | "red",
  ): void {
    const collar = CreateCylinder(
      `${id}-cage-base`,
      {
        height: radius * 0.55,
        diameterTop: radius * 1.65,
        diameterBottom: radius * 2.0,
        tessellation: 8,
      },
      this.scene,
    );
    collar.parent = parent;
    collar.position.set(x, y - radius * 0.95, z);
    cageMeshes.push(collar);

    const cap = CreateCylinder(
      `${id}-cage-cap`,
      {
        height: radius * 0.34,
        diameterTop: radius * 1.45,
        diameterBottom: radius * 1.9,
        tessellation: 8,
      },
      this.scene,
    );
    cap.parent = parent;
    cap.position.set(x, y + radius * 1.02, z);
    cageMeshes.push(cap);

    for (let i = 0; i < 2; i += 1) {
      const hoop = CreateTorus(
        `${id}-cage-hoop-${String(i)}`,
        { diameter: radius * 2.35, thickness: Math.max(0.032, radius * 0.16), tessellation: 10 },
        this.scene,
      );
      hoop.parent = parent;
      hoop.position.set(x, y, z);
      hoop.rotation.x = Math.PI * 0.5;
      hoop.rotation.y = i * Math.PI * 0.5;
      cageMeshes.push(hoop);
    }

    if (haloTone) {
      const haloProto = this.getOrCreateBeaconHaloProto(haloTone);
      const halo = haloProto.createInstance(`${id}-halo`);
      halo.parent = parent ?? this.worldRoot;
      halo.position.set(x, y, z);
      const haloSize = radius * 6.2;
      halo.scaling.set(haloSize, haloSize, haloSize);
      freezeMesh(halo);
      this.ownedMeshes.push(halo);
    }
  }

  private createTerrainConformedPatch(
    name: string,
    cx: number,
    cz: number,
    width: number,
    depth: number,
    subdivisionsX: number,
    subdivisionsZ: number,
    yOffset: number,
    tuckEdgeY = 0,
    sinkAt?: (x: number, z: number) => number,
  ): Mesh {
    const mesh = CreateGround(
      name,
      {
        width,
        height: depth,
        subdivisionsX,
        subdivisionsY: subdivisionsZ,
        updatable: false,
      },
      this.scene,
    );
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
    if (positions) {
      const displaced = new Float32Array(positions.length);
      const normals = new Float32Array(positions.length);
      const nrm = { x: 0, y: 1, z: 0 };
      const invHalfW = width > 0 ? 2 / width : 0;
      const invHalfD = depth > 0 ? 2 / depth : 0;
      for (let i = 0; i < positions.length; i += 3) {
        const lx = positions[i] ?? 0;
        const lz = positions[i + 2] ?? 0;
        const wx = cx + lx;
        const wz = cz + lz;
        let edgeDip = 0;
        if (tuckEdgeY > 0) {
          const radial = Math.hypot(lx * invHalfW, lz * invHalfD);
          if (radial > 0.72) {
            const t = Math.min(1, (radial - 0.72) / 0.28);
            edgeDip = t * t * tuckEdgeY;
          }
        }
        displaced[i] = lx;
        displaced[i + 1] =
          sampleTerrainHeight(wx, wz) + yOffset - edgeDip - (sinkAt?.(wx, wz) ?? 0);
        displaced[i + 2] = lz;
        sampleTerrainNormal(wx, wz, nrm);
        normals[i] = nrm.x;
        normals[i + 1] = nrm.y;
        normals[i + 2] = nrm.z;
      }
      mesh.setVerticesData(VertexBuffer.PositionKind, displaced, false);
      mesh.setVerticesData(VertexBuffer.NormalKind, normals, false);
      mesh.refreshBoundingInfo();
    }
    mesh.parent = this.worldRoot;
    mesh.position.set(cx, 0, cz);
    return mesh;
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

  /** Flat jagged strip on the terrain, three vertices wide, coloured from its middle to its edge. */
  private makeCrackRibbon(
    name: string,
    crack: readonly { readonly x: number; readonly z: number; readonly half: number }[],
    perp: { readonly x: number; readonly z: number },
    widthScale: number,
    lift: number,
    tint: {
      readonly middle: readonly [number, number, number];
      readonly edge: readonly [number, number, number];
    },
  ): Mesh {
    const positions: number[] = [];
    const normals: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    crack.forEach(({ x, z, half }, s) => {
      for (const across of [-1, 0, 1]) {
        const px = x + perp.x * across * half * widthScale;
        const pz = z + perp.z * across * half * widthScale;
        positions.push(px, sampleTerrainHeight(px, pz) + lift, pz);
        normals.push(0, 1, 0);
        colors.push(...(across === 0 ? tint.middle : tint.edge), 1);
      }
      if (s === 0) return;
      for (const lane of [0, 1]) {
        const a = (s - 1) * 3 + lane;
        indices.push(a, a + 1, a + 3, a + 1, a + 4, a + 3);
      }
    });
    const data = new VertexData();
    data.positions = positions;
    data.normals = normals;
    data.colors = colors;
    data.indices = indices;
    const mesh = new Mesh(name, this.scene);
    data.applyToMesh(mesh, false);
    mesh.parent = this.worldRoot;
    return mesh;
  }

  private mergeStaticGroup(
    name: string,
    meshes: Mesh[],
    material: Material,
    options?: {
      readonly receiveShadows?: boolean;
      readonly castShadows?: boolean;
      readonly shadowCenter?: { readonly x: number; readonly z: number };
      readonly parent?: TransformNode;
    },
  ): Mesh | null {
    const receiveShadows = options?.receiveShadows === true;
    const castShadows = options?.castShadows === true;
    const shadowCenter = options?.shadowCenter;
    const targetParent = options?.parent ?? this.worldRoot;
    const registerCaster = (target: Mesh): void => {
      if (!castShadows) {
        return;
      }
      if (shadowCenter) {
        this.addStaticShadowCaster(target, shadowCenter.x, shadowCenter.z);
      } else {
        this.registerShadowCaster(target, false);
      }
    };
    if (meshes.length === 0) {
      return null;
    }
    if (meshes.length === 1) {
      const single = meshes[0];
      if (single) {
        single.parent = targetParent;
        single.material = material;
        single.receiveShadows = receiveShadows;
        freezeMesh(single);
        registerCaster(single);
        this.ownedMeshes.push(single);
        return single;
      }
      return null;
    }
    for (const mesh of meshes) {
      mesh.computeWorldMatrix(true);
    }
    const merged = Mesh.MergeMeshes(meshes, true, true, undefined, false, false);
    if (merged) {
      merged.name = name;
      merged.parent = targetParent;
      merged.material = material;
      merged.receiveShadows = receiveShadows;
      freezeMesh(merged);
      registerCaster(merged);
      this.ownedMeshes.push(merged);
      return merged;
    }
    for (const mesh of meshes) {
      mesh.parent = targetParent;
      mesh.material = material;
      mesh.receiveShadows = receiveShadows;
      freezeMesh(mesh);
      registerCaster(mesh);
      this.ownedMeshes.push(mesh);
    }
    return meshes[0] ?? null;
  }

  private buildSkyAndTerrain(): void {
    // Inverted 360-degree equirectangular AI panoramic sky dome (`disableLighting = true`,
    // `diffuseTexture * emissiveColor` so biome tints & panoramic clouds stay crisp with zero washout).
    // infiniteDistance = true (unparented, unfrozen) centers the 180m-radius dome on the camera.
    const initialBiome = this.currentSkyBiome ?? "sludge-valley";
    const initialPreset = ATMOSPHERE_PRESETS[initialBiome];
    const initialSkyTex = this.getOrCreateBiomeSkyTexture(initialBiome);
    this.skyDomeUsingAiPanorama =
      initialSkyTex !== null && initialSkyTex !== this.textures?.skyDiffuse;
    const skyMat = this.makeEmissiveMat("toxic-sky-dome-mat", initialPreset.horizonHex, {
      backFaceCulling: true,
      disableDepthWrite: true,
      freeze: false,
    });
    if (initialSkyTex) {
      skyMat.diffuseTexture = initialSkyTex;
      skyMat.emissiveColor.set(
        initialPreset.skyTintR,
        initialPreset.skyTintG,
        initialPreset.skyTintB,
      );
    }
    skyMat.freeze();
    this.skyMat = skyMat;
    const skyDome = CreateSphere(
      "toxic-sky-dome",
      { diameter: 360, segments: 24, sideOrientation: Mesh.BACKSIDE },
      this.scene,
    );
    skyDome.material = skyMat;
    skyDome.applyFog = false;
    skyDome.isPickable = false;
    skyDome.infiniteDistance = true;
    this.ownedMeshes.push(skyDome);

    // Sky dome covers 100% of viewport pixels; skip redundant color clear while preserving depth/stencil clear
    this.scene.autoClear = false;
    this.scene.autoClearDepthAndStencil = true;

    // Luminous horizon mist veil with vertical feathering (zero top ceiling seam!)
    this.horizonMistBandTex = this.createHorizonMistBandTexture();
    const horizonMat = this.makeEmissiveMat("toxic-horizon-band-mat", "#487680", {
      opacityTexture: this.horizonMistBandTex,
      alpha: initialPreset.horizonAlpha,
      backFaceCulling: false,
      disableDepthWrite: true,
    });
    this.horizonMat = horizonMat;
    const horizonBand = CreateCylinder(
      "toxic-horizon-band",
      { height: 24, diameter: 256, tessellation: 24, hasRings: false, cap: Mesh.NO_CAP },
      this.scene,
    );
    horizonBand.parent = this.worldRoot;
    horizonBand.position.y = 10;
    horizonBand.material = horizonMat;
    horizonBand.applyFog = false;
    horizonBand.alphaIndex = 3;
    freezeMesh(horizonBand);
    this.excludeFromGlow(horizonBand);
    this.ownedMeshes.push(horizonBand);

    // Indexed smooth-shaded 3D heightmap terrain with physical PBR dielectric roughness (zero blown-out raw cubemap reflection glare!)
    const groundMat = this.makePbrSurfaceMat("toxic-ground-mat", initialPreset.groundTintHex, {
      albedoTexture: this.textures?.terrainDiffuse ?? null,
      bumpTexture: this.textures?.terrainBump ?? null,
      bumpLevel: 0.72,
      roughness: initialPreset.groundRoughness,
      metallic: 0.0,
      environmentIntensity: 0.45,
      maxLights: 4,
      freeze: true,
    });
    this.groundMat = groundMat;
    const ground = CreateGround(
      "toxic-valley-ground",
      { width: 224, height: 224, subdivisions: TERRAIN_SUBDIVISIONS, updatable: true },
      this.scene,
    );
    this.groundMesh = ground;

    ground.parent = this.worldRoot;
    ground.material = groundMat;
    ground.receiveShadows = true;
    this.refreshTerrainVerticesForBiome(this.layout.biomeId, this.layout.extractionCenter);
    this.fxPointLight.includedOnlyMeshes.push(ground);
    this.ownedMeshes.push(ground);
  }

  private refreshTerrainVerticesForBiome(
    biomeId: BiomeId,
    extractionCenter: { readonly x: number; readonly z: number },
  ): void {
    const ground = this.groundMesh;
    if (!ground) {
      return;
    }
    const surface = this.getTerrainSurface(ground, biomeId, extractionCenter);
    ground.unfreezeWorldMatrix();
    ground.setVerticesData(VertexBuffer.PositionKind, surface.positions, true);
    ground.setVerticesData(VertexBuffer.NormalKind, surface.normals, true);
    ground.setVerticesData(VertexBuffer.ColorKind, surface.colors, true);
    ground.refreshBoundingInfo();
    freezeMesh(ground);
  }

  /** Terrain vertices of one biome. Built behind the loading screen, so that a deploy only uploads them. */
  private getTerrainSurface(
    ground: Mesh,
    biomeId: BiomeId,
    extractionCenter: { readonly x: number; readonly z: number },
  ): TerrainSurface {
    const cached = this.terrainSurfaces.get(biomeId);
    if (cached?.extractionX === extractionCenter.x && cached.extractionZ === extractionCenter.z) {
      return cached;
    }
    const positions = ground.getVerticesData(VertexBuffer.PositionKind) ?? [];
    const displaced = new Float32Array(positions.length);
    const normals = new Float32Array(positions.length);
    const vertexCount = positions.length / 3;
    const colors = new Float32Array(vertexCount * 4);
    const nrm = { x: 0, y: 1, z: 0 };
    const ex = extractionCenter.x;
    const ez = extractionCenter.z;
    const isDaylightChurch = biomeId === "church-damned";
    const isMotel = biomeId === "neon-motel";

    for (let v = 0; v < vertexCount; v += 1) {
      const pi = v * 3;
      const ci = v * 4;
      const vx = positions[pi] ?? 0;
      const vz = positions[pi + 2] ?? 0;
      const vy = this.sampleBiomeHeight(vx, vz, biomeId);

      displaced[pi] = vx;
      displaced[pi + 1] = vy;
      displaced[pi + 2] = vz;

      this.sampleBiomeNormal(vx, vz, biomeId, nrm);
      normals[pi] = nrm.x;
      normals[pi + 1] = nrm.y;
      normals[pi + 2] = nrm.z;

      // Biome vertex-color tinting (multiplied against terrainDiffuse):
      let r = isDaylightChurch ? 0.92 : isMotel ? 0.8 : 0.86;
      let g = isDaylightChurch ? 0.98 : isMotel ? 0.86 : 0.88;
      let b = isDaylightChurch ? 0.86 : isMotel ? 0.9 : 0.84;

      if (vy > 0.35) {
        const hillT = Math.min(1, (vy - 0.35) / 2.2);
        const targetR = isDaylightChurch ? 0.72 : 0.76;
        const targetG = isDaylightChurch ? 0.98 : 0.93;
        const targetB = isDaylightChurch ? 0.7 : 0.78;
        r += (targetR - r) * hillT * 0.65;
        g += (targetG - g) * hillT * 0.65;
        b += (targetB - b) * hillT * 0.65;
      }
      const slopeT = Math.min(1, Math.max(0, (0.95 - nrm.y) / 0.22));
      if (slopeT > 0) {
        r += (0.68 - r) * slopeT * 0.72;
        g += (0.76 - g) * slopeT * 0.72;
        b += (0.86 - b) * slopeT * 0.72;
      }

      const roadCenterX = isDaylightChurch ? churchHighwayCenterX(vz) : 0;
      if (Math.abs(vx - roadCenterX) < 6.5 && vz > -49 && vz < 64) {
        const roadT = Math.max(0, 1 - Math.abs(vx - roadCenterX) / 6.5);
        r += (isDaylightChurch ? 0.68 - r : 0.82 - r) * roadT * 0.6;
        g += (isDaylightChurch ? 0.7 - g : 0.72 - g) * roadT * 0.6;
        b += (isDaylightChurch ? 0.72 - b : 0.62 - b) * roadT * 0.6;
      }

      if (vy < -0.18) {
        const bogT = Math.min(1, (-0.18 - vy) / 0.72);
        r += (0.42 - r) * bogT * 0.82;
        g += (0.52 - g) * bogT * 0.82;
        b += (0.5 - b) * bogT * 0.82;
      }

      const nearOutpost =
        vx > -28 && vx < 24 && vz > -87 && vz < -45
          ? Math.max(0, 1 - Math.max(0, Math.abs(vx + 2) - 22, Math.abs(vz + 66) - 18) / 4)
          : 0;
      const nearHelipad = Math.max(0, 1 - Math.max(0, Math.hypot(vx - ex, vz - ez) - 11.5) / 4);
      const concreteEdge = Math.max(nearOutpost, nearHelipad);
      if (concreteEdge > 0) {
        r += (0.76 - r) * concreteEdge * 0.45;
        g += (0.8 - g) * concreteEdge * 0.45;
        b += (0.84 - b) * concreteEdge * 0.45;
      }

      colors[ci] = r;
      colors[ci + 1] = g;
      colors[ci + 2] = b;
      colors[ci + 3] = 1;
    }

    const surface: TerrainSurface = {
      positions: displaced,
      normals,
      colors,
      extractionX: ex,
      extractionZ: ez,
    };
    this.terrainSurfaces.set(biomeId, surface);
    return surface;
  }

  private buildMudZonesAndPads(): void {
    // True physical PBR concrete (roughness 0.85, matte weathered military tarmac — zero blinding sunset glare!)
    const concreteMat = this.makePbrSurfaceMat("toxic-concrete-mat", "#A6A29C", {
      albedoTexture: this.textures?.concreteDiffuse ?? null,
      bumpTexture: this.textures?.concreteBump ?? null,
      bumpLevel: 0.78,
      roughness: 0.85,
      metallic: 0.0,
      environmentIntensity: 0.4,
      maxLights: 4,
      freeze: true,
    });
    // Physical PBR weathered dirt/gravel/asphalt valley road (roughness 0.76, zero glossy foil)
    const roadMat = this.makePbrSurfaceMat("toxic-road-mat", "#8A8278", {
      albedoTexture: this.textures?.roadDiffuse ?? null,
      bumpTexture: this.textures?.roadBump ?? null,
      bumpLevel: 0.82,
      roughness: 0.76,
      metallic: 0.0,
      environmentIntensity: 0.42,
      maxLights: 4,
      freeze: true,
    });
    const stripeMat = this.makeLitMat("toxic-stripe-mat", "#D9A438", {
      diffuseTexture: this.textures?.gateHazardDiffuse ?? null,
      emissiveHex: "#362506",
      specular: 0.18,
      maxLights: 2,
    });

    // Zone 1 Elevated Outpost Terrace concrete pad (y = +2.40m with buried curb skirt)
    const outpostPadY = sampleTerrainHeight(-2, -66);
    const outpostPad = CreateBox(
      "outpost-concrete-pad",
      { width: 46, height: 0.48, depth: 38 },
      this.scene,
    );
    outpostPad.parent = this.worldRoot;
    outpostPad.position.set(-2, outpostPadY - 0.21, -66);
    outpostPad.material = concreteMat;
    outpostPad.receiveShadows = true;
    freezeMesh(outpostPad);
    this.fxPointLight.includedOnlyMeshes.push(outpostPad);
    this.ownedMeshes.push(outpostPad);

    // Outpost hazard bay stripes framing Hub Maverick 4x4 Inspection Bay
    const stripeMeshes: Mesh[] = [];
    const mavBay = this.layout.hubStations.maverick;
    const mavBayY = sampleTerrainHeight(mavBay.x, mavBay.z);
    for (const sx of [-1, 1]) {
      const stripe = CreateBox(
        `outpost-bay-stripe-${String(sx)}`,
        { width: 0.36, height: 0.028, depth: 8.5 },
        this.scene,
      );
      stripe.parent = this.worldRoot;
      stripe.position.set(
        mavBay.x + sx * 2.4 * Math.cos(mavBay.yaw),
        mavBayY + 0.044,
        mavBay.z - sx * 2.4 * Math.sin(mavBay.yaw),
      );
      stripe.rotation.y = mavBay.yaw;
      stripeMeshes.push(stripe);
    }

    // Northbound terrain-conforming churned mud & gravel road spine (Outpost Ramp -> Marsh -> Gate -> Crater)
    const roadSegments: readonly {
      readonly x: number;
      readonly z: number;
      readonly w: number;
      readonly d: number;
      readonly subZ: number;
    }[] = [
      { x: 0, z: -26, w: 9.5, d: 42, subZ: 28 },
      { x: 0, z: 12, w: 16, d: 34, subZ: 20 },
      { x: 0, z: 46, w: 12, d: 36, subZ: 22 },
    ];
    const roadMeshes: Mesh[] = [];
    for (let i = 0; i < roadSegments.length; i += 1) {
      const seg = roadSegments[i];
      if (!seg) continue;
      const road = this.createTerrainConformedPatch(
        `valley-road-${String(i)}`,
        seg.x,
        seg.z,
        seg.w,
        seg.d,
        8,
        seg.subZ,
        0.048,
        0,
        // The road and the sludge skin are 12 mm apart on different grids, so without this
        // slabs of dry road show through the flooded stretches.
        (x, z) => floodedRoadSink(this.layout.mudZones, x, z),
      );
      roadMeshes.push(road);
    }
    const mergedRoad = this.mergeStaticGroup("static-valley-roads", roadMeshes, roadMat, {
      receiveShadows: true,
    });
    this.op1ValleyRoadMesh = mergedRoad;
    if (mergedRoad) {
      this.fxPointLight.includedOnlyMeshes.push(mergedRoad);
    }

    // Living glossy obsidian-crimson sludge basins & sunken swamp water sheen planes
    const mudBankMat = this.makeLitMat("toxic-mud-bank-mat", "#221B18", {
      diffuseTexture: this.textures?.mudBankDiffuse ?? null,
      specularHex: "#556E7C",
      specularPower: 34,
      maxLights: 2,
    });
    const mudSludgeMat = this.makeLitMat("toxic-mud-sludge-mat", "#14181E", {
      diffuseTexture: this.textures?.mudSludgeDiffuse ?? null,
      bumpTexture: this.textures?.mudSludgeBump ?? null,
      bumpLevel: 1.0,
      specularHex: "#48606E",
      specularPower: 64,
      emissiveHex: "#180506",
      maxLights: 3,
      freeze: false,
    });
    this.mudSludgeMat = mudSludgeMat;
    const waterShoreMask = this.createWaterShorelineMaskTexture();
    const wetPuddleMask = this.createWetPuddleMaskTexture() ?? waterShoreMask;
    const puddleRippleBump = canCreateProceduralTexture(this.scene)
      ? generatePuddleRippleNormalTexture(this.scene)
      : null;
    if (puddleRippleBump) {
      this.ownedTextures.push(puddleRippleBump);
    }
    // Deep moody reflective water sheen (dark obsidian-teal albedo, soft feathered shoreline, zero bright white mirror glare)
    const puddleMat = this.makePbrSurfaceMat("toxic-mud-puddle-mat", "#0B1318", {
      opacityTexture: waterShoreMask,
      bumpTexture: puddleRippleBump,
      bumpLevel: 0.34,
      roughness: 0.14,
      metallic: 0.0,
      environmentIntensity: 0.55,
      alpha: 0.72,
      transparencyMode: Material.MATERIAL_ALPHABLEND,
      disableDepthWrite: true,
      maxLights: 2,
      freeze: true,
    });
    this.puddleMat = puddleMat;

    // Subtle dark-mirror churned wet-mud puddle PBR material (feathered radial mask, deep #0A1014 albedo, zero white polygon glare!)
    const wetRutPuddleMat = this.makePbrSurfaceMat("toxic-wet-rut-puddle-mat", "#0A1014", {
      opacityTexture: wetPuddleMask,
      bumpTexture: puddleRippleBump,
      bumpLevel: 0.48,
      roughness: 0.16,
      metallic: 0.04,
      environmentIntensity: 0.52,
      alpha: 0.62,
      transparencyMode: Material.MATERIAL_ALPHABLEND,
      disableDepthWrite: true,
      maxLights: 3,
      freeze: true,
    });
    // The full sun highlight on near-mirror water burned a white blob into the Outpost yard
    wetRutPuddleMat.unfreeze();
    wetRutPuddleMat.directIntensity = 0.3;
    wetRutPuddleMat.freeze();
    this.wetRutPuddleMat = wetRutPuddleMat;
    // Rougher, dimmer water for the yard: the low sun sits right in the player's reflection path there
    this.hubPuddleMat = this.makePbrSurfaceMat("hub-puddle-mat", "#0E1216", {
      opacityTexture: wetPuddleMask,
      bumpTexture: puddleRippleBump,
      bumpLevel: 0.3,
      roughness: 0.4,
      metallic: 0.0,
      environmentIntensity: 0.34,
      alpha: 0.6,
      transparencyMode: Material.MATERIAL_ALPHABLEND,
      disableDepthWrite: true,
      maxLights: 2,
      freeze: false,
    });
    this.hubPuddleMat.directIntensity = 0.12;
    this.hubPuddleMat.freeze();

    const mudBankMeshes: Mesh[] = [];
    const mudSludgeMeshes: Mesh[] = [];
    const mudPuddleMeshes: Mesh[] = [];
    let hasSludgeCraterZone = false;

    for (const zone of this.layout.mudZones) {
      if (zone.id === "sludge-crater") {
        hasSludgeCraterZone = true;
      }
      // Terrain-conforming churned wet mud-bank shoreline apron (tucks smoothly into slopes)
      const bank = this.createTerrainConformedPatch(
        `mud-bank-${zone.id}`,
        zone.x,
        zone.z,
        zone.radiusX * 2.04,
        zone.radiusZ * 2.04,
        10,
        8,
        0.028,
        0.18,
      );
      mudBankMeshes.push(bank);

      // Terrain-conforming glossy swirled obsidian-crimson sludge basin
      const sludge = this.createTerrainConformedPatch(
        `mud-sludge-${zone.id}`,
        zone.x,
        zone.z,
        zone.radiusX * 1.72,
        zone.radiusZ * 1.72,
        10,
        8,
        0.036,
        0.16,
      );
      mudSludgeMeshes.push(sludge);

      // Horizontal glossy swamp water sheen plane intersecting the sunken 3D basin for true shorelines!
      const waterLevelY = mudZoneWaterLevel(zone.id);
      const waterPlane = CreateGround(
        `mud-water-sheen-${zone.id}`,
        {
          width: zone.radiusX * 1.88,
          height: zone.radiusZ * 1.88,
          subdivisions: 2,
          updatable: false,
        },
        this.scene,
      );
      waterPlane.parent = this.worldRoot;
      waterPlane.position.set(zone.x, waterLevelY, zone.z);
      mudPuddleMeshes.push(waterPlane);
    }

    // Fallback Zone 4 Sludge Pit Crater basin if not already declared in layout.mudZones
    if (!hasSludgeCraterZone) {
      const craterBase = this.createTerrainConformedPatch(
        "sludge-pit-basin",
        0,
        56,
        30,
        17,
        10,
        8,
        0.036,
        0.16,
      );
      mudSludgeMeshes.push(craterBase);

      const craterWater = CreateGround(
        "sludge-pit-water-sheen",
        { width: 28, height: 15.5, subdivisions: 2, updatable: false },
        this.scene,
      );
      craterWater.parent = this.worldRoot;
      craterWater.position.set(0, -0.78, 56);
      mudPuddleMeshes.push(craterWater);
    }

    const mergedMudBanks = this.mergeStaticGroup("static-mud-banks", mudBankMeshes, mudBankMat);
    const mergedMudSludge = this.mergeStaticGroup(
      "static-mud-sludge",
      mudSludgeMeshes,
      mudSludgeMat,
      {
        receiveShadows: true,
      },
    );
    const mergedMudPuddles = this.mergeStaticGroup(
      "static-mud-puddles",
      mudPuddleMeshes,
      puddleMat,
    );
    if (mergedMudBanks) this.op1OnlyNodes.push(mergedMudBanks);
    if (mergedMudSludge) this.op1OnlyNodes.push(mergedMudSludge);
    if (mergedMudPuddles) this.op1OnlyNodes.push(mergedMudPuddles);

    // Sculpted wet-mud tire-rut track ribbons & organic roadside puddle patches along OP 01 Swamp road & shoulders (1 draw call!)
    const op1WetRutParts: Mesh[] = [];
    const rutRng = createSeededRandom(61423);
    for (let z = -44; z <= 50; z += 7.5) {
      if (z > 6 && z < 16) continue;
      for (const side of [-1, 1]) {
        const meander = Math.sin(z * 0.09 + side) * 0.36;
        const rx = side * 1.72 + meander;
        const patch = this.createTerrainConformedPatch(
          `op1-wet-rut-${String(z)}-${String(side)}`,
          rx,
          z + (rutRng() - 0.5) * 1.4,
          1.45 + rutRng() * 0.65,
          4.8 + rutRng() * 2.2,
          2,
          5,
          0.044,
          0.02,
        );
        op1WetRutParts.push(patch);
      }
      // Organic wet shoulder mud puddle pools catching storm floodlights & Thunder firelight
      const pSide = Math.floor(z) % 2 === 0 ? -1 : 1;
      const px = pSide * (4.6 + rutRng() * 4.4);
      const pz = z + (rutRng() - 0.5) * 2.6;
      const puddle = this.createTerrainConformedPatch(
        `op1-shoulder-puddle-${String(z)}`,
        px,
        pz,
        3.2 + rutRng() * 2.6,
        2.4 + rutRng() * 2.0,
        3,
        3,
        0.046,
        0.04,
      );
      op1WetRutParts.push(puddle);
    }
    const op1WetRutsMesh = this.mergeStaticGroup(
      "op1-wet-mud-ruts-puddles",
      op1WetRutParts,
      wetRutPuddleMat,
    );
    if (op1WetRutsMesh) {
      this.op1OnlyNodes.push(op1WetRutsMesh);
    }

    // 1-draw-call Instanced Bubbling Glossy Obsidian-Tar Sludge Blisters strictly inside wet mud/sludge pools
    const blisterMat = this.makeLitMat("toxic-sludge-blister-mat", "#14181E", {
      specularHex: "#607888",
      specularPower: 72,
      emissiveHex: "#280408",
      maxLights: 2,
    });
    const blisterProto = CreateSphere(
      "toxic-sludge-blister-proto",
      { diameter: 0.92, segments: 4, slice: 0.55 },
      this.scene,
    );
    blisterProto.material = blisterMat;
    blisterProto.isVisible = false;
    blisterProto.isPickable = false;
    this.ownedMeshes.push(blisterProto);

    const blisterRng = createSeededRandom(52417);
    const zones = this.layout.mudZones;
    const isWetBlisterSpot = (bx: number, bz: number, waterLevelY: number): boolean => {
      // Strictly exclude the dry central dirt road (|x| < 7.2) and Blast Gate wall sill
      if (Math.abs(bx) < 7.2 || (bz > 8.5 && bz < 15.5)) {
        return false;
      }
      if (sampleMudFactor(this.layout, bx, bz) < 0.42) {
        return false;
      }
      return sampleTerrainHeight(bx, bz) <= waterLevelY + 0.1;
    };

    for (let i = 0; i < SLUDGE_BLISTER_COUNT; i += 1) {
      const zone = zones[i % Math.max(1, zones.length)];
      if (!zone) continue;
      const waterLevelY = mudZoneWaterLevel(zone.id);
      let bx = 0;
      let bz = 0;
      let placed = false;
      for (let attempt = 0; attempt < 48; attempt += 1) {
        const ang = blisterRng() * Math.PI * 2;
        const radFrac = 0.16 + Math.sqrt(blisterRng()) * 0.68;
        const cx = zone.x + Math.cos(ang) * zone.radiusX * radFrac;
        const cz = zone.z + Math.sin(ang) * zone.radiusZ * radFrac;
        if (isWetBlisterSpot(cx, cz, waterLevelY)) {
          bx = cx;
          bz = cz;
          placed = true;
          break;
        }
      }
      if (!placed) {
        const sideSign = zone.x < 0 ? -1 : zone.x > 0 ? 1 : i % 2 === 0 ? -1 : 1;
        bx =
          Math.abs(zone.x) >= 7.2
            ? zone.x
            : sideSign * Math.max(7.6, Math.min(zone.radiusX * 0.62, 9.2));
        bz = zone.z;
      }
      const by = Math.max(sampleTerrainHeight(bx, bz) + 0.01, waterLevelY - 0.015);
      const blister = blisterProto.createInstance(`toxic-sludge-blister-${String(i)}`);
      blister.parent = this.worldRoot;
      blister.position.set(bx, by, bz);
      blister.isPickable = false;
      this.ownedMeshes.push(blister);
      this.sludgeBlisters.push({
        mesh: blister,
        x: bx,
        z: bz,
        baseRadius: 0.62 + blisterRng() * 0.66,
        period: 2.5 + blisterRng() * 1.9,
        phase: blisterRng(),
        culled: false,
      });
    }

    // Shared 1-draw-call Instanced Obsidian-Crimson Corruption Apron prototype (for Nests & Tendril Arches)
    const apronTex = this.createCorruptionApronTexture();
    const apronMat = this.makeLitMat("toxic-corruption-apron-mat", "#181016", {
      diffuseTexture: apronTex,
      opacityTexture: apronTex,
      specularHex: "#96C4DE",
      specularPower: 74,
      emissiveHex: "#2C0509",
      alpha: apronTex ? 0.94 : 0.72,
      disableDepthWrite: true,
      maxLights: 2,
    });
    const apronProto = CreateGround(
      "toxic-corruption-apron-proto",
      { width: 2, height: 2, subdivisions: 1, updatable: false },
      this.scene,
    );
    apronProto.material = apronMat;
    apronProto.isVisible = false;
    apronProto.isPickable = false;
    this.ownedMeshes.push(apronProto);
    this.corruptionApronProto = apronProto;

    // Jagged crimson-orange cracks lying in the ground, hot in the middle and dark at the lips
    const fissureMat = this.makeEmissiveMat("toxic-fissure-mat", "#FF5A26", {
      backFaceCulling: false,
    });
    const fissureRimMat = this.makeLitMat("toxic-fissure-rim-mat", "#131418", {
      specular: 0.34,
      specularPower: 48,
      maxLights: 2,
      backFaceCulling: false,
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
    for (const [i, f] of fissureSpecs.entries()) {
      const rng = createSeededRandom(6101 + i * 37);
      const stations = 13;
      const crack: { x: number; z: number; half: number }[] = [];
      for (let s = 0; s < stations; s += 1) {
        const t = s / (stations - 1);
        const along = (t - 0.5) * f.len;
        const jag = (s % 2 === 0 ? 1 : -1) * (0.08 + rng() * 0.2);
        crack.push({
          x: f.x + Math.sin(f.yaw) * along + Math.cos(f.yaw) * jag,
          z: f.z + Math.cos(f.yaw) * along - Math.sin(f.yaw) * jag,
          half: Math.pow(Math.sin(Math.PI * t), 0.6) * (0.1 + rng() * 0.09),
        });
      }
      const perp = { x: Math.cos(f.yaw), z: -Math.sin(f.yaw) };
      fissureRimMeshes.push(
        this.makeCrackRibbon(`sludge-fissure-rim-${String(i)}`, crack, perp, 2.6, 0.02, {
          middle: [1, 1, 1],
          edge: [2.4, 2.1, 2],
        }),
      );
      fissureMeshes.push(
        this.makeCrackRibbon(`sludge-fissure-${String(i)}`, crack, perp, 1, 0.045, {
          middle: [1, 0.92, 0.7],
          edge: [0.3, 0.04, 0.03],
        }),
      );
    }
    this.op1FissureRimsMesh = this.mergeStaticGroup(
      "static-fissure-rims",
      fissureRimMeshes,
      fissureRimMat,
    );
    // Not in the glow layer, which shines through whatever stands in front of the crack
    this.op1FissuresMesh = this.mergeStaticGroup("static-fissures", fissureMeshes, fissureMat);

    // Zone 4 Elevated Extraction Helipad (y = +0.85m plateau with concrete foundation skirt)
    const helipadY = sampleTerrainHeight(ex, ez);
    const helipadSkirt = CreateCylinder(
      "extraction-helipad-skirt",
      { height: 0.52, diameterTop: 23.2, diameterBottom: 24.4, tessellation: 32 },
      this.scene,
    );
    helipadSkirt.parent = this.worldRoot;
    helipadSkirt.position.set(ex, helipadY - 0.22, ez);
    helipadSkirt.material = concreteMat;
    freezeMesh(helipadSkirt);
    this.helipadSkirtMesh = helipadSkirt;
    this.ownedMeshes.push(helipadSkirt);

    const helipadMat = this.makeLitMat("extraction-helipad-mat", "#46505C", {
      diffuseTexture: this.textures?.helipadDiffuse ?? null,
      specular: 0.16,
      specularPower: 26,
      maxLights: 4,
    });
    const helipad = CreateDisc(
      "extraction-helipad-pad",
      { radius: 11.5, tessellation: 32 },
      this.scene,
    );
    helipad.parent = this.worldRoot;
    helipad.rotation.x = Math.PI * 0.5;
    helipad.position.set(ex, helipadY + 0.048, ez);
    helipad.material = helipadMat;
    helipad.receiveShadows = true;
    freezeMesh(helipad);
    this.helipadPadMesh = helipad;
    this.fxPointLight.includedOnlyMeshes.push(helipad);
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
        bar.position.set(ex + b.ox, helipadY + 0.064, ez + b.oz);
        stripeMeshes.push(bar);
      }
    }
    this.mergeStaticGroup("static-pad-stripes", stripeMeshes, stripeMat);
  }

  private buildPerimeterCliffs(): void {
    // Matte rough dark basalt perimeter crags (low specular eliminates glossy grey cones)
    const cliffMat = this.makeLitMat("toxic-cliff-mat", "#17212B", {
      diffuseTexture: this.textures?.cliffDiffuse ?? null,
      textureTintHex: "#8A897E",
      specularHex: "#141B22",
      specularPower: 8,
      maxLights: 2,
    });

    // 3 lean smooth-shaded rough basalt crag prototypes (7-sided, 1 subdivision = ~28 tris/instance!)
    const cragTallProto = CreateCylinder(
      "toxic-crag-tall-proto",
      { height: 1, diameterTop: 0.48, diameterBottom: 1.26, tessellation: 7, subdivisions: 1 },
      this.scene,
    );
    sculptCraggyRockMesh(cragTallProto, 0.17, 0.08, 1.3, 0, true);
    scaleMeshUvs(cragTallProto, 4, 1.5);
    cragTallProto.material = cliffMat;
    cragTallProto.isVisible = false;
    cragTallProto.isPickable = false;
    this.ownedMeshes.push(cragTallProto);

    const cragRidgeProto = CreateCylinder(
      "toxic-crag-ridge-proto",
      { height: 1, diameterTop: 0.74, diameterBottom: 1.38, tessellation: 7, subdivisions: 1 },
      this.scene,
    );
    sculptCraggyRockMesh(cragRidgeProto, 0.19, 0.09, 3.7, 0, true);
    scaleMeshUvs(cragRidgeProto, 4, 1.5);
    cragRidgeProto.material = cliffMat;
    cragRidgeProto.isVisible = false;
    cragRidgeProto.isPickable = false;
    this.ownedMeshes.push(cragRidgeProto);

    const cragSpireProto = CreateCylinder(
      "toxic-crag-spire-proto",
      { height: 1, diameterTop: 0.34, diameterBottom: 1.18, tessellation: 7, subdivisions: 1 },
      this.scene,
    );
    sculptCraggyRockMesh(cragSpireProto, 0.21, 0.095, 6.1, 0, true);
    scaleMeshUvs(cragSpireProto, 4, 1.5);
    cragSpireProto.material = cliffMat;
    cragSpireProto.isVisible = false;
    cragSpireProto.isPickable = false;
    this.ownedMeshes.push(cragSpireProto);

    const cragProtos = [cragTallProto, cragRidgeProto, cragSpireProto];

    // Layered misty distant conifer silhouette skyline (vertical-feathered horizon mist band)
    const distantRidgeBandMat = this.makeEmissiveMat("toxic-distant-ridge-band-mat", "#1E3740", {
      opacityTexture: this.horizonMistBandTex,
      alpha: 0.32,
      backFaceCulling: false,
      disableDepthWrite: true,
    });
    this.distantRidgeMat = distantRidgeBandMat;
    const distantRidgeBand = CreateCylinder(
      "toxic-distant-ridge-band",
      { height: 18, diameter: 232, tessellation: 28, hasRings: false, cap: Mesh.NO_CAP },
      this.scene,
    );
    distantRidgeBand.parent = this.worldRoot;
    distantRidgeBand.position.y = 7.2;
    distantRidgeBand.material = distantRidgeBandMat;
    distantRidgeBand.alphaIndex = 2;
    freezeMesh(distantRidgeBand);
    this.excludeFromGlow(distantRidgeBand);
    this.ownedMeshes.push(distantRidgeBand);

    // Layered scalloped distant PNW mountain-peak silhouette ring behind the conifer treeline (+1 draw call, zero floating edge-of-world!)
    const mountainRingMat = this.makeEmissiveMat("toxic-mountain-ridge-ring-mat", "#1E3740", {
      alpha: 0.78,
      backFaceCulling: false,
      disableDepthWrite: true,
    });
    this.mountainRidgeRingMat = mountainRingMat;
    const mountainRing = CreateCylinder(
      "toxic-mountain-ridge-ring",
      {
        height: 1,
        diameter: 268,
        tessellation: 72,
        subdivisions: 1,
        hasRings: false,
        cap: Mesh.NO_CAP,
      },
      this.scene,
    );
    const ringPos = mountainRing.getVerticesData(VertexBuffer.PositionKind);
    if (ringPos) {
      const sculpted = new Float32Array(ringPos.length);
      for (let i = 0; i < ringPos.length; i += 3) {
        const vx = ringPos[i] ?? 0;
        const vy = ringPos[i + 1] ?? 0;
        const vz = ringPos[i + 2] ?? 0;
        sculpted[i] = vx;
        sculpted[i + 2] = vz;
        if (vy > 0) {
          const ang = Math.atan2(vz, vx);
          let peak =
            21 +
            8.5 * Math.sin(ang * 5 + 0.4) +
            5.2 * Math.cos(ang * 11 - 0.8) +
            3.1 * Math.sin(ang * 19 + 1.5) +
            1.6 * Math.cos(ang * 31);
          // Natural valley saddle directly along +Z (North) so OP 03 sunrise disc sits unobstructed above horizon!
          const northDelta = Math.atan2(
            Math.sin(ang - Math.PI * 0.5),
            Math.cos(ang - Math.PI * 0.5),
          );
          const northSaddle = Math.exp(-Math.pow(northDelta / 0.24, 2));
          peak = peak * (1 - northSaddle * 0.52);
          sculpted[i + 1] = peak;
        } else {
          sculpted[i + 1] = -8;
        }
      }
      mountainRing.setVerticesData(VertexBuffer.PositionKind, sculpted, false);
      mountainRing.refreshBoundingInfo();
    }
    mountainRing.parent = this.worldRoot;
    mountainRing.material = mountainRingMat;
    mountainRing.applyFog = false;
    mountainRing.alphaIndex = 1;
    mountainRing.setEnabled(!this.skyDomeUsingAiPanorama);
    freezeMesh(mountainRing);
    this.excludeFromGlow(mountainRing);
    this.mountainRidgeRingMesh = mountainRing;
    this.ownedMeshes.push(mountainRing);

    const rng = createSeededRandom(31019);
    const half = this.layout.arenaHalfExtent + 4.5;
    const step = 12;
    let idx = 0;

    // Collect ThinInstance transform matrices per prototype (low mossy perimeter embankments in OP 01 only;
    // pitch-black jagged conifer cutout cards removed so AI 360 panoramic sky domes display clean mountain horizons!)
    const cragMatrices: number[][] = cragProtos.map(() => []);
    const cragPosXs: number[][] = cragProtos.map(() => []);
    const cragPosZs: number[][] = cragProtos.map(() => []);
    const cragRadii: number[][] = cragProtos.map(() => []);
    const scaleScratch = new Vector3();
    const posScratch = new Vector3();
    const quatScratch = new Quaternion();
    const matScratch = new Matrix();

    const spawnCliffWall = (x: number, z: number, alongX: boolean, outSign: number): void => {
      // Low natural rock-shelf embankment grounded onto terrain elevation (no giant black perimeter pyramids!)
      const protoAIdx = idx % cragProtos.length;
      const hA = 3.2 + rng() * 2.4;
      const wA = 14 + rng() * 6;
      const dA = 7.5 + rng() * 4.0;
      const ixA = x + (alongX ? 0 : outSign * (rng() * 1.8));
      const izA = z + (alongX ? outSign * (rng() * 1.8) : 0);
      const baseYA = sampleTerrainHeight(
        Math.max(-92, Math.min(92, ixA)),
        Math.max(-92, Math.min(92, izA)),
      );
      const targetA = cragMatrices[protoAIdx];
      if (targetA) {
        pushThinInstanceMatrix(
          targetA,
          ixA,
          baseYA + hA * 0.28,
          izA,
          (rng() - 0.5) * 0.1,
          rng() * Math.PI * 2,
          (rng() - 0.5) * 0.1,
          alongX ? wA : dA,
          hA,
          alongX ? dA : wA,
          scaleScratch,
          posScratch,
          quatScratch,
          matScratch,
        );
        cragPosXs[protoAIdx]?.push(ixA);
        cragPosZs[protoAIdx]?.push(izA);
        cragRadii[protoAIdx]?.push(Math.max(wA, dA) * 0.7);
      }
      idx += 1;
    };

    for (let pos = -half; pos <= half; pos += step) {
      spawnCliffWall(pos, -half, true, -1);
      spawnCliffWall(pos, half, true, 1);
      spawnCliffWall(-half, pos, false, -1);
      spawnCliffWall(half, pos, false, 1);
    }

    for (let i = 0; i < cragProtos.length; i += 1) {
      const proto = cragProtos[i];
      const mats = cragMatrices[i];
      const xs = cragPosXs[i];
      const zs = cragPosZs[i];
      const rads = cragRadii[i];
      if (proto && mats && mats.length > 0 && xs && zs && rads) {
        proto.parent = this.worldRoot;
        const fullBuf = new Float32Array(mats);
        this.registerCullableThinBatch(
          `toxic-crag-${String(i)}`,
          [
            {
              mesh: proto,
              fullConjugated: fullBuf,
              visibleScratch: new Float32Array(fullBuf.length),
              far: null,
            },
          ],
          new Float32Array(xs),
          new Float32Array(zs),
          new Float32Array(rads),
          115,
          64,
          18,
          "sludge-valley",
        );
        freezeMesh(proto);
      }
    }

    // Distant atmospheric horizon skyline landmarks (1 merged silhouette draw call):
    // NW Industrial Power Plant (twin hyperbolic cooling towers w/ V-column cutouts + reactor dome + open lattice crane) + NE Rural Gothic Chapel
    const skylineMat = this.makeEmissiveMat("toxic-skyline-landmarks-mat", "#1A333C");
    const skylineParts: Mesh[] = [];
    const skylineTempRoot = new TransformNode("skyline-truss-tmp", this.scene);

    // 1. NW Power Plant Twin Hyperbolic Cooling Towers at (-48, 126) & (-26, 131) with open V-column base cutouts
    const aviationSpecs: { readonly x: number; readonly y: number; readonly z: number }[] = [];
    for (const [tx, tz, scale] of [
      [-48, 126, 1.05],
      [-26, 131, 0.92],
    ] as const) {
      const skirtY = 4.2 * scale;
      const lowerH = 13.4 * scale;
      const lower = CreateCylinder(
        `skyline-tower-lo-${String(tx)}`,
        {
          height: lowerH,
          diameterTop: 12.2 * scale,
          diameterBottom: 18.8 * scale,
          tessellation: 14,
        },
        this.scene,
      );
      lower.position.set(tx, skirtY + lowerH * 0.5, tz);
      skylineParts.push(lower);

      // Open V-column lattice legs elevating the hyperbolic shell above air-intake base cutouts
      const colPairs = 10;
      const topR = 9.1 * scale;
      const botR = 9.9 * scale;
      for (let c = 0; c < colPairs; c += 1) {
        const a0 = (c / colPairs) * Math.PI * 2;
        const aMid = ((c + 0.5) / colPairs) * Math.PI * 2;
        const a1 = ((c + 1) / colPairs) * Math.PI * 2;
        this.addStrut(
          `skyline-tower-vleg-a-${String(tx)}-${String(c)}`,
          new Vector3(tx + Math.cos(a0) * botR, 0, tz + Math.sin(a0) * botR),
          new Vector3(tx + Math.cos(aMid) * topR, skirtY + 0.4, tz + Math.sin(aMid) * topR),
          0.62 * scale,
          skylineMat,
          skylineTempRoot,
          false,
          skylineParts,
        );
        this.addStrut(
          `skyline-tower-vleg-b-${String(tx)}-${String(c)}`,
          new Vector3(tx + Math.cos(a1) * botR, 0, tz + Math.sin(a1) * botR),
          new Vector3(tx + Math.cos(aMid) * topR, skirtY + 0.4, tz + Math.sin(aMid) * topR),
          0.62 * scale,
          skylineMat,
          skylineTempRoot,
          false,
          skylineParts,
        );
      }

      const upper = CreateCylinder(
        `skyline-tower-hi-${String(tx)}`,
        {
          height: 15 * scale,
          diameterTop: 14.4 * scale,
          diameterBottom: 12.2 * scale,
          tessellation: 14,
        },
        this.scene,
      );
      upper.position.set(tx, skirtY + lowerH + 7.5 * scale, tz);
      skylineParts.push(upper);

      // Crimson aviation warning dot perched on each cooling tower rim
      aviationSpecs.push({ x: tx, y: skirtY + lowerH + 15.2 * scale, z: tz });
    }

    // Reactor containment dome beside the cooling towers
    const domeBase = CreateCylinder(
      "skyline-reactor-base",
      { height: 14, diameter: 16, tessellation: 14 },
      this.scene,
    );
    domeBase.position.set(-64, 8, 124);
    skylineParts.push(domeBase);

    const domeCap = CreateSphere(
      "skyline-reactor-dome",
      { diameter: 16, segments: 10, slice: 0.55 },
      this.scene,
    );
    domeCap.position.set(-64, 15, 124);
    skylineParts.push(domeCap);

    // Open lattice industrial tower crane (4 corner chords + diagonal X-truss mast & jib boom)
    const craneX = -12;
    const craneZ = 126;
    const mastTopY = 30.2;
    const mastHalf = 0.85;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const chord = CreateBox(
          `skyline-crane-chord-${String(sx)}-${String(sz)}`,
          { width: 0.24, height: mastTopY, depth: 0.24 },
          this.scene,
        );
        chord.position.set(craneX + sx * mastHalf, mastTopY * 0.5, craneZ + sz * mastHalf);
        skylineParts.push(chord);
      }
    }
    const mastBays = 7;
    const mastBayH = mastTopY / mastBays;
    for (let b = 0; b < mastBays; b += 1) {
      const y0 = b * mastBayH;
      const y1 = (b + 1) * mastBayH;
      this.addStrut(
        `skyline-crane-md-${String(b)}`,
        new Vector3(craneX - mastHalf, y0, craneZ - mastHalf),
        new Vector3(craneX + mastHalf, y1, craneZ - mastHalf),
        0.18,
        skylineMat,
        skylineTempRoot,
        false,
        skylineParts,
      );
      this.addStrut(
        `skyline-crane-mh-${String(b)}`,
        new Vector3(craneX - mastHalf, y1, craneZ - mastHalf),
        new Vector3(craneX + mastHalf, y1, craneZ - mastHalf),
        0.2,
        skylineMat,
        skylineTempRoot,
        false,
        skylineParts,
      );
    }

    // Open triangular lattice jib boom sloping gently upward from counter-jib to tip
    const boomStartX = craneX - 6.5;
    const boomEndX = craneX + 15.5;
    const boomSlope = 0.18;
    const boomY = (x: number): number => 28.4 + (x - craneX) * boomSlope;
    const boomH = 1.45;
    this.addStrut(
      "skyline-crane-boom-lo",
      new Vector3(boomStartX, boomY(boomStartX), craneZ),
      new Vector3(boomEndX, boomY(boomEndX), craneZ),
      0.26,
      skylineMat,
      skylineTempRoot,
      false,
      skylineParts,
    );
    this.addStrut(
      "skyline-crane-boom-hi",
      new Vector3(boomStartX + 0.8, boomY(boomStartX + 0.8) + boomH, craneZ),
      new Vector3(boomEndX - 0.8, boomY(boomEndX - 0.8) + boomH * 0.65, craneZ),
      0.24,
      skylineMat,
      skylineTempRoot,
      false,
      skylineParts,
    );
    const boomBays = 6;
    for (let b = 0; b < boomBays; b += 1) {
      const x0 = boomStartX + (b / boomBays) * (boomEndX - boomStartX);
      const x1 = boomStartX + ((b + 1) / boomBays) * (boomEndX - boomStartX);
      this.addStrut(
        `skyline-crane-bd-${String(b)}`,
        new Vector3(x0, boomY(x0), craneZ),
        new Vector3(x1, boomY(x1) + boomH * 0.82, craneZ),
        0.16,
        skylineMat,
        skylineTempRoot,
        false,
        skylineParts,
      );
    }
    // Crane apex A-frame & suspension guy cables
    const apexPt = new Vector3(craneX, mastTopY + 3.6, craneZ);
    this.addStrut(
      "skyline-crane-apex-l",
      new Vector3(craneX - mastHalf, mastTopY, craneZ),
      apexPt,
      0.22,
      skylineMat,
      skylineTempRoot,
      false,
      skylineParts,
    );
    this.addStrut(
      "skyline-crane-apex-r",
      new Vector3(craneX + mastHalf, mastTopY, craneZ),
      apexPt,
      0.22,
      skylineMat,
      skylineTempRoot,
      false,
      skylineParts,
    );
    this.addStrut(
      "skyline-crane-guy-front",
      apexPt,
      new Vector3(boomEndX - 2.4, boomY(boomEndX - 2.4) + boomH * 0.65, craneZ),
      0.14,
      skylineMat,
      skylineTempRoot,
      false,
      skylineParts,
    );
    this.addStrut(
      "skyline-crane-guy-back",
      apexPt,
      new Vector3(boomStartX + 0.6, boomY(boomStartX + 0.6) + boomH, craneZ),
      0.14,
      skylineMat,
      skylineTempRoot,
      false,
      skylineParts,
    );

    // Crimson aviation warning dots atop crane apex & boom tip
    aviationSpecs.push({ x: craneX, y: mastTopY + 4.1, z: craneZ });
    aviationSpecs.push({ x: boomEndX, y: boomY(boomEndX) + 0.6, z: craneZ });

    // 2. NE Rural Gothic Chapel & Tall Steeple Spire at (50, 122)
    const chapelNave = CreateBox(
      "skyline-chapel-nave",
      { width: 16, height: 12, depth: 10 },
      this.scene,
    );
    chapelNave.position.set(50, 8, 122);
    skylineParts.push(chapelNave);

    const chapelRoof = CreateCylinder(
      "skyline-chapel-roof",
      { height: 16.4, diameter: 11.4, tessellation: 3 },
      this.scene,
    );
    chapelRoof.position.set(50, 16.5, 122);
    chapelRoof.rotation.z = Math.PI * 0.5;
    skylineParts.push(chapelRoof);

    const steepleTower = CreateBox(
      "skyline-chapel-tower",
      { width: 5.4, height: 22, depth: 5.4 },
      this.scene,
    );
    steepleTower.position.set(43, 13, 122);
    skylineParts.push(steepleTower);

    const steepleSpire = CreateCylinder(
      "skyline-chapel-spire",
      { height: 17, diameterTop: 0.2, diameterBottom: 5.8, tessellation: 4 },
      this.scene,
    );
    steepleSpire.position.set(43, 32.5, 122);
    steepleSpire.rotation.y = Math.PI * 0.25;
    skylineParts.push(steepleSpire);

    const mergedSkyline = this.mergeStaticGroup(
      "toxic-skyline-landmarks",
      skylineParts,
      skylineMat,
    );
    skylineTempRoot.dispose();
    if (mergedSkyline) {
      this.excludeFromGlow(mergedSkyline);
      this.op1OnlyNodes.push(mergedSkyline);
    }

    // 4 crisp crimson aviation warning light dots atop twin cooling towers & crane (1 merged draw call, 0 lights!)
    const skylineAviationMat = this.makeEmissiveMat("toxic-skyline-aviation-mat", "#FF2A2A");
    const aviationDots: Mesh[] = [];
    for (let i = 0; i < aviationSpecs.length; i += 1) {
      const sp = aviationSpecs[i];
      if (!sp) continue;
      const dot = CreateSphere(
        `skyline-aviation-dot-${String(i)}`,
        { diameter: 0.92, segments: 6 },
        this.scene,
      );
      dot.position.set(sp.x, sp.y, sp.z);
      aviationDots.push(dot);
    }
    const mergedAviation = this.mergeStaticGroup(
      "toxic-skyline-aviation-lights",
      aviationDots,
      skylineAviationMat,
    );
    if (mergedAviation) {
      mergedAviation.applyFog = false;
      this.op1OnlyNodes.push(mergedAviation);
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
      maxLights: 2,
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
    const barrierMat = this.makeLitMat("fb-barrier-concrete-mat", "#5B6673", {
      diffuseTexture: this.textures?.barrierDiffuse ?? null,
      specular: 0.15,
      maxLights: 2,
      bucket: this.barrierFallbackMaterials,
    });
    const hazardOrangeMat = this.makeEmissiveMat("fb-barrier-orange-mat", "#FF6B1A", {
      bucket: this.barrierFallbackMaterials,
    });
    const beaconAmberMat = this.makeEmissiveMat("toxic-building-amber", "#F59E20");

    const wallMeshes: Mesh[] = [];
    const buildingMeshes: Mesh[] = [];
    const op1SteelTrimMeshes: Mesh[] = [];
    const hubSteelTrimMeshes: Mesh[] = [];
    const op1DrillPlinthMeshes: Mesh[] = [];
    const concretePlinthMeshes: Mesh[] = [];
    const windowGrateMeshes: Mesh[] = [];
    const beaconAmberMeshes: Mesh[] = [];

    for (const box of this.layout.colliders) {
      if (box.kind === "blast-gate" || box.kind === "structure") {
        continue;
      }
      const w = box.maxX - box.minX;
      const d = box.maxZ - box.minZ;
      const cx = (box.minX + box.maxX) * 0.5;
      const cz = (box.minZ + box.maxZ) * 0.5;
      const baseY = sampleTerrainHeight(cx, cz);

      if (box.kind === "wall") {
        // Segment long perimeter walls along X with weathered height variation, breach notches & vertical damp-grime vertex AO
        const segCount = Math.max(1, Math.ceil(w / 10));
        const segW = w / segCount;
        const skirtH = 2.2;
        const wallRng = createSeededRandom(
          Math.abs(Math.round(box.minX * 31 + box.maxX * 17)) + 4129,
        );
        for (let s = 0; s < segCount; s += 1) {
          const sx = box.minX + (s + 0.5) * segW;
          const segY = sampleTerrainHeight(sx, cz);
          const isDamagedSeg =
            (s === 2 || s === 5 || s === 7) && Math.abs(sx) > 13 && Math.abs(sx) < 48;
          const heightJitter = isDamagedSeg ? -0.78 - wallRng() * 0.42 : (wallRng() - 0.5) * 0.32;
          const segHeight = Math.max(2.6, box.height + heightJitter);
          const wallMesh = CreateBox(
            `collider-${box.id}-seg-${String(s)}`,
            { width: segW + 0.08, height: segHeight + skirtH, depth: d },
            this.scene,
          );
          // Bake dark damp mud/moss vertex-color AO gradient from bottom up to weathered concrete top
          applyMeshVertexColorGradient(wallMesh, 0.36, 0.39, 0.37, 0.96, 0.98, 0.95);
          wallMesh.parent = this.worldRoot;
          wallMesh.position.set(sx, segY + (segHeight - skirtH) * 0.5, cz);
          wallMeshes.push(wallMesh);

          // Stepped concrete coping slab (broken/tilted on damaged breach segments)
          const cap = CreateBox(
            `wall-cap-${box.id}-${String(s)}`,
            {
              width: isDamagedSeg ? segW * 0.62 : segW + 0.22,
              height: 0.36,
              depth: d + 0.44,
            },
            this.scene,
          );
          cap.parent = this.worldRoot;
          cap.position.set(
            sx + (isDamagedSeg ? (s % 2 === 0 ? -0.9 : 0.9) : 0),
            segY + segHeight + 0.14,
            cz,
          );
          if (isDamagedSeg) {
            cap.rotation.z = s % 2 === 0 ? -0.09 : 0.09;
          }
          op1SteelTrimMeshes.push(cap);

          if (!isDamagedSeg) {
            const rail = CreateBox(
              `wall-rail-${box.id}-${String(s)}`,
              { width: segW + 0.08, height: 0.1, depth: 0.12 },
              this.scene,
            );
            rail.parent = this.worldRoot;
            rail.position.set(sx, segY + segHeight + 0.72, cz - d * 0.45);
            op1SteelTrimMeshes.push(rail);
          } else {
            // Exposed bent steel rebar stubs protruding from weathered concrete breach notch
            for (let rb = -1; rb <= 1; rb += 1) {
              const rebar = CreateCylinder(
                `wall-rebar-${box.id}-${String(s)}-${String(rb)}`,
                { height: 0.95, diameter: 0.06, tessellation: 5 },
                this.scene,
              );
              rebar.parent = this.worldRoot;
              rebar.position.set(sx + rb * 1.15, segY + segHeight + 0.35, cz - d * 0.15);
              rebar.rotation.set(0.22 * rb, 0, -0.28 + rb * 0.18);
              op1SteelTrimMeshes.push(rebar);
            }
          }
        }

        // Reinforced vertical structural buttresses, angled foot gussets & shadow ribs every 6.5m along OP 01 perimeter walls
        for (let px = box.minX + 3.5; px <= box.maxX - 3.5; px += 6.5) {
          const py = sampleTerrainHeight(px, cz);
          const isMajor = Math.round((px - box.minX) / 6.5) % 2 === 0;
          const pilaster = CreateBox(
            `wall-pil-${box.id}-${String(Math.round(px))}`,
            {
              width: isMajor ? 0.96 : 0.42,
              height: box.height + (isMajor ? 1.85 : 1.4),
              depth: isMajor ? 3.55 : d + 0.44,
            },
            this.scene,
          );
          pilaster.parent = this.worldRoot;
          pilaster.position.set(px, py + (box.height - 1.4) * 0.5, cz);
          op1SteelTrimMeshes.push(pilaster);

          if (isMajor && Math.abs(px) < 52) {
            // Sloped concrete buttress knee bracing the wall foot into the swamp soil
            const gusset = CreateBox(
              `wall-gusset-${box.id}-${String(Math.round(px))}`,
              { width: 0.84, height: 2.1, depth: 1.55 },
              this.scene,
            );
            gusset.parent = this.worldRoot;
            gusset.position.set(px, py + 0.62, cz - d * 0.62);
            gusset.rotation.x = 0.42;
            applyMeshVertexColorGradient(gusset, 0.32, 0.35, 0.34, 0.86, 0.88, 0.86);
            wallMeshes.push(gusset);
          }
        }
      } else if (box.kind === "building") {
        if (box.height <= 1.35) {
          // Grounded concrete pump foundation platform (e.g. drill-pad-w/e) — OP 01-only!
          const skirtH = 1.4;
          const padSlab = CreateBox(
            `collider-${box.id}`,
            { width: w, height: box.height + skirtH, depth: d },
            this.scene,
          );
          padSlab.parent = this.worldRoot;
          padSlab.position.set(cx, baseY + (box.height - skirtH) * 0.5, cz);
          op1DrillPlinthMeshes.push(padSlab);

          const padCap = CreateBox(
            `pad-cap-${box.id}`,
            { width: w + 0.34, height: 0.18, depth: d + 0.34 },
            this.scene,
          );
          padCap.parent = this.worldRoot;
          padCap.position.set(cx, baseY + box.height - 0.06, cz);
          op1SteelTrimMeshes.push(padCap);

          // Corner steel anchor bollards & side pump manifold conduits
          for (const sx of [-1, 1]) {
            for (const sz of [-1, 1]) {
              const bollard = CreateCylinder(
                `pad-bollard-${box.id}-${String(sx)}-${String(sz)}`,
                { height: box.height + 0.45, diameter: 0.34, tessellation: 8 },
                this.scene,
              );
              bollard.parent = this.worldRoot;
              bollard.position.set(
                cx + sx * (w * 0.5 - 0.22),
                baseY + (box.height + 0.2) * 0.5,
                cz + sz * (d * 0.5 - 0.22),
              );
              op1SteelTrimMeshes.push(bollard);
            }
          }
          for (const sz of [-1.4, 1.4]) {
            const conduit = CreateCylinder(
              `pad-conduit-${box.id}-${String(sz)}`,
              { height: w + 0.65, diameter: 0.24, tessellation: 8 },
              this.scene,
            );
            conduit.parent = this.worldRoot;
            conduit.position.set(cx, baseY + box.height * 0.55, cz + sz);
            conduit.rotation.z = Math.PI * 0.5;
            op1SteelTrimMeshes.push(conduit);
          }
          continue;
        }

        const mesh = CreateBox(
          `collider-${box.id}`,
          { width: w, height: box.height, depth: d },
          this.scene,
        );
        mesh.parent = this.worldRoot;
        mesh.position.set(cx, baseY + box.height * 0.5, cz);
        buildingMeshes.push(mesh);

        // Deep concrete foundation plinth extending -1.4m into slopes (zero floating edges!)
        const plinth = CreateBox(
          `bldg-plinth-${box.id}`,
          { width: w + 0.6, height: 1.9, depth: d + 0.6 },
          this.scene,
        );
        plinth.parent = this.worldRoot;
        plinth.position.set(cx, baseY - 0.45, cz);
        concretePlinthMeshes.push(plinth);

        // 4 corner steel I-beam buttresses
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const col = CreateBox(
              `bldg-col-${box.id}-${String(sx)}-${String(sz)}`,
              { width: 0.46, height: box.height + 0.6, depth: 0.46 },
              this.scene,
            );
            col.parent = this.worldRoot;
            col.position.set(
              cx + sx * (w * 0.5 + 0.08),
              baseY + box.height * 0.5 - 0.2,
              cz + sz * (d * 0.5 + 0.08),
            );
            hubSteelTrimMeshes.push(col);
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
            frame.position.set(cx + wx, baseY + box.height * 0.64, cz + sz * (d * 0.5 + 0.04));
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
        awning.position.set(cx + roadDir * (w * 0.5 + 0.68), baseY + 2.75, cz);
        awning.rotation.z = -roadDir * 0.24;
        hubSteelTrimMeshes.push(awning);

        // Roof cornice
        const roof = CreateBox(
          `bldg-roof-${box.id}`,
          { width: w + 0.48, height: 0.38, depth: d + 0.48 },
          this.scene,
        );
        roof.parent = this.worldRoot;
        roof.position.set(cx, baseY + box.height + 0.18, cz);
        hubSteelTrimMeshes.push(roof);

        // Rooftop industrial HVAC chiller box + twin exhaust stacks
        const hvac = CreateBox(
          `bldg-hvac-${box.id}`,
          { width: Math.min(2.6, w * 0.34), height: 1.05, depth: Math.min(2.0, d * 0.28) },
          this.scene,
        );
        hvac.parent = this.worldRoot;
        hvac.position.set(cx - w * 0.18, baseY + box.height + 0.88, cz + d * 0.15);
        buildingMeshes.push(hvac);

        for (const vx of [0.22, 0.32]) {
          const vent = CreateCylinder(
            `bldg-vent-${box.id}-${String(vx)}`,
            { height: 1.2, diameter: 0.34, tessellation: 8 },
            this.scene,
          );
          vent.parent = this.worldRoot;
          vent.position.set(cx + w * vx, baseY + box.height + 0.9, cz - d * 0.22);
          hubSteelTrimMeshes.push(vent);
        }

        // Caged amber warning beacon on short rooftop mast + soft additive halo
        const mast = CreateCylinder(
          `bldg-lamp-mast-${box.id}`,
          { height: 0.72, diameter: 0.1, tessellation: 6 },
          this.scene,
        );
        mast.parent = this.worldRoot;
        mast.position.set(cx, baseY + box.height + 0.68, cz);
        hubSteelTrimMeshes.push(mast);

        const lampY = baseY + box.height + 1.14;
        this.addBeaconCageGeometry(
          `bldg-lamp-${box.id}`,
          this.worldRoot,
          cx,
          lampY,
          cz,
          0.19,
          hubSteelTrimMeshes,
          "amber",
        );
        const lamp = CreateSphere(
          `bldg-lamp-${box.id}`,
          { diameter: 0.28, segments: 6 },
          this.scene,
        );
        lamp.parent = this.worldRoot;
        lamp.position.set(cx, lampY, cz);
        beaconAmberMeshes.push(lamp);
      } else {
        // Tapered concrete New Jersey barrier (swaps cleanly to jersey-barrier.glb in rebuildFromModels)
        const rotated = d > w;
        const spanW = rotated ? d : w;
        const spanD = rotated ? w : d;
        const root = new TransformNode(`barrier-root-${box.id}`, this.scene);
        root.parent = this.worldRoot;
        root.position.set(cx, baseY - 0.04, cz);
        root.rotation.y = rotated ? Math.PI * 0.5 : 0;
        root.scaling.set(spanW / 6.0, Math.min(1.05, box.height / 1.32), spanD / 1.489);
        freezeNode(root);
        this.ownedNodes.push(root);

        const fbBody = CreateBox(
          `fb-barrier-body-${box.id}`,
          { width: 6.0, height: 1.32, depth: 1.48 },
          this.scene,
        );
        fbBody.parent = root;
        fbBody.position.y = 0.66;
        fbBody.material = barrierMat;
        freezeMesh(fbBody);
        this.addStaticShadowCaster(fbBody, cx, cz);

        const fbStrip = CreateBox(
          `fb-barrier-strip-${box.id}`,
          { width: 5.0, height: 0.15, depth: 1.54 },
          this.scene,
        );
        fbStrip.parent = root;
        fbStrip.position.y = 1.02;
        fbStrip.material = hazardOrangeMat;
        freezeMesh(fbStrip);

        this.barrierRigs.push({
          id: box.id,
          x: cx,
          z: cz,
          root,
          fallbacks: [fbBody, fbStrip],
          instance: null,
          usingModel: false,
          culled: false,
          biomeActive: true,
          microSubmeshes: [],
          microCulled: false,
        });
      }
    }

    const mergedOp1Walls = this.mergeStaticGroup("static-colliders-walls", wallMeshes, wallMat, {
      castShadows: true,
      receiveShadows: true,
    });
    if (mergedOp1Walls) {
      this.op1OnlyNodes.push(mergedOp1Walls);
    }
    this.mergeStaticGroup("static-colliders-buildings", buildingMeshes, buildingMat, {
      castShadows: true,
      shadowCenter: { x: 0, z: -76 },
    });
    const mergedOp1Trim = this.mergeStaticGroup(
      "static-colliders-steel-trim",
      op1SteelTrimMeshes,
      steelTrimMat,
      {
        castShadows: true,
      },
    );
    if (mergedOp1Trim) {
      this.op1OnlyNodes.push(mergedOp1Trim);
    }
    this.mergeStaticGroup("static-colliders-hub-trim", hubSteelTrimMeshes, steelTrimMat, {
      castShadows: true,
      shadowCenter: { x: 0, z: -76 },
    });
    const mergedDrillPlinths = this.mergeStaticGroup(
      "static-colliders-drill-plinths",
      op1DrillPlinthMeshes,
      concretePlinthMat,
    );
    if (mergedDrillPlinths) {
      this.op1OnlyNodes.push(mergedDrillPlinths);
    }
    this.mergeStaticGroup("static-colliders-plinths", concretePlinthMeshes, concretePlinthMat);
    this.mergeStaticGroup("static-colliders-windows", windowGrateMeshes, windowGrateMat);
    this.mergeStaticGroup("static-colliders-beacons-amber", beaconAmberMeshes, beaconAmberMat);
  }

  /**
   * Builds Playable Outpost Hub architectural landmarks on the elevated +2.40m terrace:
   * 1. Warm-Amber Open-Bay Barracks // OPS War Room w/ backlit sign & barracks-terminal.glb
   * 2. Class Locker & Armory Alcove w/ illuminated status strip & backlit sign
   * 3. Firing Range Ammo Bench w/ glowing green supply box
   * 4. Retractable Hub Perimeter Gate at z = -48.5 (closed in hub, raised open when deployed)
   * Strict 0 extra lights: warm glow is pure emissive fixtures + GlowLayer!
   */
  private buildOutpostHubStructures(): void {
    // Weathered PBR-textured Barracks steel, concrete, and wood with warm bounce fill so ZERO Hub structures crush to black!
    const steelWallMat = this.makeLitMat("hub-barracks-wall-mat", "#68747E", {
      diffuseTexture: this.textures?.buildingDiffuse ?? null,
      bumpTexture: this.textures?.concreteBump ?? null,
      bumpLevel: 0.45,
      textureTintHex: "#B8C2CA",
      emissiveHex: "#181512",
      specular: 0.16,
      specularPower: 18,
      maxLights: 2,
    });
    const darkSteelMat = this.makeLitMat("hub-dark-steel-mat", "#444E58", {
      diffuseTexture: this.textures?.buildingDiffuse ?? null,
      textureTintHex: "#7A848E",
      emissiveHex: "#121110",
      specular: 0.24,
      specularPower: 22,
      maxLights: 2,
    });
    const concreteMat = this.makeLitMat("hub-concrete-mat", "#7A828A", {
      diffuseTexture: this.textures?.concreteDiffuse ?? null,
      bumpTexture: this.textures?.concreteBump ?? null,
      bumpLevel: 0.55,
      textureTintHex: "#BCC0C4",
      emissiveHex: "#141312",
      specular: 0.1,
      specularPower: 14,
      maxLights: 2,
    });
    const woodBenchMat = this.makeLitMat("hub-bench-wood-mat", "#7C624A", {
      diffuseTexture: this.textures?.woodDiffuse ?? null,
      textureTintHex: "#C4A88C",
      emissiveHex: "#14100C",
      specular: 0.1,
      maxLights: 2,
    });
    const fbLockerOliveMat = this.makeLitMat("fb-locker-olive-mat", "#364434", {
      specular: 0.26,
      maxLights: 2,
      bucket: this.classLockerFallbackMaterials,
    });
    const hazardMat = this.makeLitMat("hub-gate-hazard-mat", "#E0A82E", {
      diffuseTexture: this.textures?.gateHazardDiffuse ?? null,
      emissiveHex: "#2F1F04",
      specular: 0.24,
      maxLights: 2,
    });

    const warmStripMat = this.makeEmissiveMat("hub-warm-amber-strip-mat", "#FFB64A");
    const warmWallWashTex = this.createWarmWallWashTexture();
    const warmBounceMat = this.makeEmissiveMat("hub-warm-bounce-mat", "#FF9A3C", {
      emissiveTexture: warmWallWashTex,
      opacityTexture: warmWallWashTex,
      alpha: 0.34,
      alphaMode: Constants.ALPHA_ADD,
      backFaceCulling: false,
      disableDepthWrite: true,
    });
    const warmFloorSpillTex = this.createWarmFloorSpillTexture();
    const warmFloorSpillMat = this.makeEmissiveMat("hub-warm-floor-spill-mat", "#FF9838", {
      emissiveTexture: warmFloorSpillTex,
      opacityTexture: warmFloorSpillTex,
      alpha: 0.24,
      alphaMode: Constants.ALPHA_ADD,
      disableDepthWrite: true,
    });
    const fbAmmoBodyMat = this.makeLitMat("fb-hub-ammo-olive-mat", "#364434", {
      specular: 0.26,
      maxLights: 2,
      bucket: this.hubAmmoFallbackMaterials,
    });
    const fbAmmoLidMat = this.makeLitMat("fb-hub-ammo-lid-mat", "#2A3426", {
      specular: 0.28,
      specularPower: 34,
      maxLights: 2,
      bucket: this.hubAmmoFallbackMaterials,
    });
    const fbAmmoClaspMat = this.makeLitMat("fb-hub-ammo-clasp-mat", "#1D232A", {
      specular: 0.36,
      maxLights: 2,
      bucket: this.hubAmmoFallbackMaterials,
    });
    const cyanStripMat = this.makeEmissiveMat("hub-cyan-strip-mat", "#3DE8FF");
    const fbAmmoGlowMat = this.makeEmissiveMat("fb-hub-ammo-glow-mat", "#46D962", {
      bucket: this.hubAmmoFallbackMaterials,
    });

    // Cullable Zone 1 Hub interior group (enabled only in Hub mode & during Hub shader warmup)
    const hubInteriorRoot = new TransformNode("hub-interior-root", this.scene);
    hubInteriorRoot.parent = this.worldRoot;
    this.hubInteriorRoot = hubInteriorRoot;
    this.hubInteriorVisible = true;
    this.ownedNodes.push(hubInteriorRoot);

    const wallMeshes: Mesh[] = [];
    const darkMeshes: Mesh[] = [];
    const concreteMeshes: Mesh[] = [];
    // Furniture parts: they follow the hub interior, so no mission shows a canopy or kerb without its rest
    const hubPropSteelMeshes: Mesh[] = [];
    const hubPropConcreteMeshes: Mesh[] = [];
    const barracksShellWallMeshes: Mesh[] = [];
    const barracksShellDarkMeshes: Mesh[] = [];
    const barracksShellConcreteMeshes: Mesh[] = [];
    const warmMeshes: Mesh[] = [];

    // --- 1. Warm-Amber Open-Bay Barracks // OPS War Room centered at (15.0, +2.40, -71.5) ---
    const bx = 15.0;
    const bz = -71.5;
    const by = sampleTerrainHeight(bx, bz);
    const bW = 9.0; // x in [10.5, 19.5] (open West & SW front bay facing Hub spawn)
    const bD = 9.0; // z in [-76.0, -67.0]
    const bH = 4.0;
    const wallT = 0.36;

    // Floor slab with buried skirt (hidden once hub-barracks.glb loads with its own weathered concrete plinth)
    const floor = CreateBox(
      "hub-barracks-floor",
      { width: bW + 0.6, height: 0.42, depth: bD + 0.6 },
      this.scene,
    );
    floor.parent = this.worldRoot;
    floor.position.set(bx, by - 0.15, bz);
    barracksShellConcreteMeshes.push(floor);

    // Back East wall & North wall (full height)
    const eastWall = CreateBox(
      "hub-barracks-wall-e",
      { width: wallT, height: bH, depth: bD },
      this.scene,
    );
    eastWall.parent = this.worldRoot;
    eastWall.position.set(bx + bW * 0.5 - wallT * 0.5, by + bH * 0.5, bz);
    barracksShellWallMeshes.push(eastWall);

    const northWall = CreateBox(
      "hub-barracks-wall-n",
      { width: bW, height: bH, depth: wallT },
      this.scene,
    );
    northWall.parent = this.worldRoot;
    northWall.position.set(bx, by + bH * 0.5, bz + (bD * 0.5 - wallT * 0.5));
    barracksShellWallMeshes.push(northWall);

    // South wall: open West/front bay (x in [10.5, 16.5]) for direct sightline from Hub spawn into
    // the warm-amber War Room & barracks-terminal.glb; keep East structural wing (x in [16.5, 19.5]).
    const southWingW = 3.0;
    const southWingWall = CreateBox(
      "hub-barracks-wall-s",
      { width: southWingW, height: bH, depth: wallT },
      this.scene,
    );
    southWingWall.parent = this.worldRoot;
    southWingWall.position.set(
      bx + bW * 0.5 - southWingW * 0.5,
      by + bH * 0.5,
      bz - (bD * 0.5 - wallT * 0.5),
    );
    barracksShellWallMeshes.push(southWingWall);

    // West & South-bay framed steel corner stanchions + overhead header beams + wrap-around awning
    for (const sz of [-1, 1]) {
      const col = CreateBox(
        `hub-barracks-col-${String(sz)}`,
        { width: 0.44, height: bH + 0.2, depth: 0.44 },
        this.scene,
      );
      col.parent = this.worldRoot;
      col.position.set(bx - bW * 0.5 + 0.22, by + bH * 0.5, bz + sz * (bD * 0.5 - 0.22));
      barracksShellDarkMeshes.push(col);
    }
    const southJambCol = CreateBox(
      "hub-barracks-col-s-jamb",
      { width: 0.42, height: bH + 0.2, depth: 0.44 },
      this.scene,
    );
    southJambCol.parent = this.worldRoot;
    southJambCol.position.set(bx + bW * 0.5 - southWingW, by + bH * 0.5, bz - (bD * 0.5 - 0.22));
    barracksShellDarkMeshes.push(southJambCol);

    const lintel = CreateBox(
      "hub-barracks-lintel",
      { width: 0.48, height: 0.78, depth: bD },
      this.scene,
    );
    lintel.parent = this.worldRoot;
    lintel.position.set(bx - bW * 0.5 + 0.24, by + bH - 0.39, bz);
    barracksShellDarkMeshes.push(lintel);

    const southOpenW = bW - southWingW;
    const southLintel = CreateBox(
      "hub-barracks-lintel-s",
      { width: southOpenW + 0.36, height: 0.78, depth: 0.48 },
      this.scene,
    );
    southLintel.parent = this.worldRoot;
    southLintel.position.set(
      bx - bW * 0.5 + southOpenW * 0.5,
      by + bH - 0.39,
      bz - (bD * 0.5 - 0.24),
    );
    barracksShellDarkMeshes.push(southLintel);

    const roof = CreateBox(
      "hub-barracks-roof",
      { width: bW + 1.2, height: 0.34, depth: bD + 0.9 },
      this.scene,
    );
    roof.parent = this.worldRoot;
    roof.position.set(bx - 0.25, by + bH + 0.16, bz);
    barracksShellWallMeshes.push(roof);

    const awning = CreateBox(
      "hub-barracks-awning",
      { width: 1.65, height: 0.14, depth: bD + 0.5 },
      this.scene,
    );
    awning.parent = this.worldRoot;
    awning.position.set(bx - bW * 0.5 - 0.72, by + bH - 0.5, bz);
    awning.rotation.z = 0.18;
    barracksShellDarkMeshes.push(awning);

    const southAwning = CreateBox(
      "hub-barracks-awning-s",
      { width: southOpenW + 1.2, height: 0.14, depth: 1.45 },
      this.scene,
    );
    southAwning.parent = this.worldRoot;
    southAwning.position.set(
      bx - bW * 0.5 + southOpenW * 0.5 - 0.1,
      by + bH - 0.5,
      bz - bD * 0.5 - 0.65,
    );
    southAwning.rotation.x = -0.18;
    barracksShellDarkMeshes.push(southAwning);

    // Warm-amber interior emissive ceiling & entrance soffit bulb strips (0 extra lights!)
    for (const offsetZ of [-2.1, 0.2, 2.3]) {
      const fixtureHousing = CreateBox(
        `hub-barracks-fixture-${String(offsetZ)}`,
        { width: 5.2, height: 0.12, depth: 0.42 },
        this.scene,
      );
      fixtureHousing.parent = this.worldRoot;
      fixtureHousing.position.set(bx - 0.25, by + bH - 0.18, bz + offsetZ);
      barracksShellDarkMeshes.push(fixtureHousing);

      const lightBar = CreateBox(
        `hub-barracks-strip-${String(offsetZ)}`,
        { width: 4.9, height: 0.08, depth: 0.26 },
        this.scene,
      );
      lightBar.parent = this.worldRoot;
      lightBar.position.set(bx - 0.25, by + bH - 0.24, bz + offsetZ);
      warmMeshes.push(lightBar);
    }

    // Soft feathered additive warm-tungsten wall-wash decals on East & North interior walls
    // (hidden once weathered corrugated hub-barracks.glb loads!)
    const warmWallAccent = CreatePlane(
      "hub-barracks-wall-glow",
      { width: 7.8, height: 3.1 },
      this.scene,
    );
    warmWallAccent.parent = hubInteriorRoot;
    warmWallAccent.position.set(bx + bW * 0.5 - wallT - 0.04, by + 1.95, bz);
    warmWallAccent.rotation.y = Math.PI * 0.5;
    warmWallAccent.material = warmBounceMat;
    freezeMesh(warmWallAccent);
    this.excludeFromGlow(warmWallAccent);
    this.ownedMeshes.push(warmWallAccent);
    this.hubBarracksFallbackMeshes.push(warmWallAccent);

    const warmNorthAccent = CreatePlane(
      "hub-barracks-wall-glow-n",
      { width: 7.8, height: 3.0 },
      this.scene,
    );
    warmNorthAccent.parent = hubInteriorRoot;
    warmNorthAccent.position.set(bx + 0.15, by + 1.95, bz + bD * 0.5 - wallT - 0.04);
    warmNorthAccent.material = warmBounceMat;
    freezeMesh(warmNorthAccent);
    this.excludeFromGlow(warmNorthAccent);
    this.ownedMeshes.push(warmNorthAccent);
    this.hubBarracksFallbackMeshes.push(warmNorthAccent);

    // Subtle warm-amber interior floor light-spill quad spilling softly across Leon & Mission Terminal apron
    const warmFloorSpill = CreateGround(
      "hub-barracks-floor-spill",
      { width: bW + 2.2, height: bD + 2.2, subdivisions: 1, updatable: false },
      this.scene,
    );
    warmFloorSpill.parent = hubInteriorRoot;
    warmFloorSpill.position.set(bx - 0.65, by + 0.072, bz - 0.65);
    warmFloorSpill.material = warmFloorSpillMat;
    freezeMesh(warmFloorSpill);
    this.excludeFromGlow(warmFloorSpill);
    this.ownedMeshes.push(warmFloorSpill);

    // Anchor node for Hunyuan3D weathered corrugated Hub Barracks (`hub-barracks.glb`)
    // Placed right behind Mission Terminal (13.8, -71.5) & Leon (11.4, -72.0) with front canopy facing West (-X)
    // and roll-up garage bay facing South (-Z) toward Hub spawn!
    const hubBarracksGlbRoot = new TransformNode("hub-barracks-glb-root", this.scene);
    hubBarracksGlbRoot.parent = hubInteriorRoot;
    hubBarracksGlbRoot.position.set(19.0, by - 0.06, -70.0);
    hubBarracksGlbRoot.rotation.y = -Math.PI * 0.5;
    hubBarracksGlbRoot.scaling.set(0.64, 0.64, 0.64);
    freezeNode(hubBarracksGlbRoot);
    this.ownedNodes.push(hubBarracksGlbRoot);
    this.hubBarracksGlbRoot = hubBarracksGlbRoot;

    // Overhead backlit BARRACKS // OPS signs mounted on West & South fascia (repositioned cleanly onto hub-barracks.glb eaves on load)
    const barracksSignTex = this.createBacklitSignTexture(
      "toxic-tex-sign-barracks",
      512,
      128,
      "BARRACKS // OPS",
      "MISSION TERMINAL",
      "#FFB548",
      "#1A1510",
    );
    const barracksSignMat = this.makeEmissiveMat("hub-barracks-sign-mat", "#FFB548", {
      emissiveTexture: barracksSignTex,
    });
    const westSignRoot = new TransformNode("hub-barracks-sign-west-root", this.scene);
    westSignRoot.parent = hubInteriorRoot;
    westSignRoot.position.set(bx - bW * 0.5 - 0.08, by + bH + 0.58, bz);
    this.ownedNodes.push(westSignRoot);
    this.hubBarracksWestSignRoot = westSignRoot;

    const signBack = CreateBox(
      "hub-barracks-sign-housing",
      { width: 0.24, height: 1.24, depth: 4.84 },
      this.scene,
    );
    signBack.parent = westSignRoot;
    signBack.position.set(0, 0, 0);
    signBack.material = darkSteelMat;
    freezeMesh(signBack);
    this.ownedMeshes.push(signBack);

    const barracksSignFace = CreatePlane(
      "hub-barracks-sign-face",
      { width: 4.6, height: 1.08 },
      this.scene,
    );
    barracksSignFace.parent = westSignRoot;
    barracksSignFace.position.set(-0.14, 0, 0);
    barracksSignFace.rotation.y = Math.PI * 0.5;
    barracksSignFace.material = barracksSignMat;
    freezeMesh(barracksSignFace);
    this.includeInGlow(barracksSignFace);
    this.ownedMeshes.push(barracksSignFace);
    freezeNode(westSignRoot);

    const southSignRoot = new TransformNode("hub-barracks-sign-south-root", this.scene);
    southSignRoot.parent = hubInteriorRoot;
    southSignRoot.position.set(
      bx - bW * 0.5 + southOpenW * 0.5,
      by + bH + 0.58,
      bz - bD * 0.5 - 0.08,
    );
    this.ownedNodes.push(southSignRoot);
    this.hubBarracksSouthSignRoot = southSignRoot;

    const southSignBack = CreateBox(
      "hub-barracks-sign-housing-s",
      { width: 4.84, height: 1.24, depth: 0.24 },
      this.scene,
    );
    southSignBack.parent = southSignRoot;
    southSignBack.position.set(0, 0, 0);
    southSignBack.material = darkSteelMat;
    freezeMesh(southSignBack);
    this.ownedMeshes.push(southSignBack);

    const southSignFace = CreatePlane(
      "hub-barracks-sign-face-s",
      { width: 4.6, height: 1.08 },
      this.scene,
    );
    southSignFace.parent = southSignRoot;
    southSignFace.position.set(0, 0, -0.14);
    southSignFace.material = barracksSignMat;
    freezeMesh(southSignFace);
    this.includeInGlow(southSignFace);
    this.ownedMeshes.push(southSignFace);
    freezeNode(southSignRoot);

    // Instantiated barracks-terminal.glb Mission Table at layout.hubStations.barracks
    const termDef = this.layout.hubStations.barracks;
    const termY = sampleTerrainHeight(termDef.x, termDef.z);
    const termRoot = new TransformNode("hub-barracks-terminal-root", this.scene);
    termRoot.parent = hubInteriorRoot;
    termRoot.position.set(termDef.x, termY + 0.05, termDef.z);
    termRoot.rotation.y = -Math.PI * 0.5;
    freezeNode(termRoot);
    this.ownedNodes.push(termRoot);

    const fbTermDeskMat = this.makeLitMat("fb-terminal-desk-mat", "#3A4435", {
      specular: 0.26,
      maxLights: 3,
      bucket: this.barracksTerminalFallbackMaterials,
    });
    const fbTermScreenMat = this.makeEmissiveMat("fb-terminal-screen-mat", "#44E668", {
      bucket: this.barracksTerminalFallbackMaterials,
    });
    const fbDesk = CreateBox(
      "fb-barracks-terminal-desk",
      { width: 2.1, height: 0.92, depth: 0.95 },
      this.scene,
    );
    fbDesk.parent = termRoot;
    fbDesk.position.y = 0.46;
    fbDesk.material = fbTermDeskMat;
    freezeMesh(fbDesk);
    this.addStaticShadowCaster(fbDesk, termDef.x, termDef.z);

    const fbScreen = CreateBox(
      "fb-barracks-terminal-screen",
      { width: 1.5, height: 0.56, depth: 0.22 },
      this.scene,
    );
    fbScreen.parent = termRoot;
    fbScreen.position.set(0, 1.22, -0.18);
    fbScreen.rotation.x = -0.35;
    fbScreen.material = fbTermScreenMat;
    freezeMesh(fbScreen);
    this.includeInGlow(fbScreen);

    this.barracksTerminalRig = {
      root: termRoot,
      fallbacks: [fbDesk, fbScreen],
      instance: null,
      usingModel: false,
    };

    // --- 1b. Scientist NPC Leon Dorsey at layout.hubStations.leonPos (swaps cleanly to npc-leon.glb) ---
    const leonDef = this.layout.hubStations.leonPos;
    const leonY = sampleTerrainHeight(leonDef.x, leonDef.z) + 0.05;
    const leonRoot = new TransformNode("hub-leon-npc-root", this.scene);
    leonRoot.parent = hubInteriorRoot;
    leonRoot.position.set(leonDef.x, leonY, leonDef.z);
    leonRoot.rotation.y = leonDef.yaw;
    this.ownedNodes.push(leonRoot);

    const fbLeonCoatMat = this.makeLitMat("fb-leon-coat-mat", "#CBD1CE", {
      specular: 0.16,
      maxLights: 2,
      bucket: this.leonFallbackMaterials,
    });
    const fbLeonSkinMat = this.makeLitMat("fb-leon-skin-mat", "#D2A386", {
      specular: 0.14,
      maxLights: 2,
      bucket: this.leonFallbackMaterials,
    });
    const fbLeonPadMat = this.makeEmissiveMat("fb-leon-datapad-mat", "#F59E0B", {
      bucket: this.leonFallbackMaterials,
    });

    const fbLeonBody = CreateCylinder(
      "fb-leon-body",
      { height: 1.42, diameterTop: 0.42, diameterBottom: 0.48, tessellation: 10 },
      this.scene,
    );
    fbLeonBody.parent = leonRoot;
    fbLeonBody.position.set(0, 0.71, 0);
    fbLeonBody.material = fbLeonCoatMat;
    fbLeonBody.isPickable = false;
    this.addStaticShadowCaster(fbLeonBody, leonDef.x, leonDef.z);

    const fbLeonHead = CreateSphere("fb-leon-head", { diameter: 0.28, segments: 10 }, this.scene);
    fbLeonHead.parent = leonRoot;
    fbLeonHead.position.set(0, 1.6, 0);
    fbLeonHead.material = fbLeonSkinMat;
    fbLeonHead.isPickable = false;

    const fbLeonPad = CreateBox(
      "fb-leon-datapad",
      { width: 0.24, height: 0.04, depth: 0.3 },
      this.scene,
    );
    fbLeonPad.parent = leonRoot;
    fbLeonPad.position.set(-0.24, 1.12, 0.28);
    fbLeonPad.rotation.x = -0.38;
    fbLeonPad.material = fbLeonPadMat;
    fbLeonPad.isPickable = false;
    this.includeInGlow(fbLeonPad);

    this.leonNpcRig = {
      root: leonRoot,
      x: leonDef.x,
      y: leonY,
      z: leonDef.z,
      baseYaw: leonDef.yaw,
      fallbacks: [fbLeonBody, fbLeonHead, fbLeonPad],
      instance: null,
      usingModel: false,
      hasSkeletalRig: false,
      animIdle: null,
      idlePlaying: false,
      bodyPivot: null,
      head: null,
      armLeft: null,
      armRight: null,
      visibleCached: null,
    };

    // --- 2. Class Locker & Armory Alcove at (-13.2, +2.40, -74.0) facing East (+X) ---
    const lx = this.layout.hubStations.locker.x;
    const lz = this.layout.hubStations.locker.z;
    const ly = sampleTerrainHeight(lx, lz);

    const lockerPad = CreateBox(
      "hub-locker-pad",
      { width: 2.6, height: 0.24, depth: 4.8 },
      this.scene,
    );
    lockerPad.parent = this.worldRoot;
    lockerPad.position.set(lx, ly - 0.04, lz);
    hubPropConcreteMeshes.push(lockerPad);

    // Root rotated +PI/2 so class-locker.glb (+Z front) faces East (+X) cleanly under the backlit banner
    const lockerRoot = new TransformNode("hub-class-locker-root", this.scene);
    lockerRoot.parent = hubInteriorRoot;
    lockerRoot.position.set(lx - 0.35, ly + 0.08, lz);
    lockerRoot.rotation.y = Math.PI * 0.5;
    freezeNode(lockerRoot);
    this.ownedNodes.push(lockerRoot);

    const lockerFallbacks: AbstractMesh[] = [];
    for (const dx of [-1.25, 0, 1.25]) {
      const cabinet = CreateBox(
        `fb-hub-locker-cab-${String(dx)}`,
        { width: 1.12, height: 2.25, depth: 0.95 },
        this.scene,
      );
      cabinet.parent = lockerRoot;
      cabinet.position.set(dx, 1.125, 0);
      cabinet.material = fbLockerOliveMat;
      freezeMesh(cabinet);
      this.addStaticShadowCaster(cabinet, lx, lz);
      lockerFallbacks.push(cabinet);
    }
    this.classLockerRig = {
      root: lockerRoot,
      x: lx,
      z: lz,
      fallbacks: lockerFallbacks,
      instance: null,
      usingModel: false,
    };

    const lockerCanopy = CreateBox(
      "hub-locker-canopy",
      { width: 2.2, height: 0.18, depth: 4.4 },
      this.scene,
    );
    lockerCanopy.parent = this.worldRoot;
    lockerCanopy.position.set(lx + 0.1, ly + 2.68, lz);
    hubPropSteelMeshes.push(lockerCanopy);

    // Illuminated cyan + safety-amber status strips
    const lockerCyanBar = CreateBox(
      "hub-locker-cyan-strip",
      { width: 0.1, height: 0.1, depth: 3.8 },
      this.scene,
    );
    lockerCyanBar.parent = hubInteriorRoot;
    lockerCyanBar.position.set(lx + 0.85, ly + 2.54, lz);
    lockerCyanBar.material = cyanStripMat;
    freezeMesh(lockerCyanBar);
    this.includeInGlow(lockerCyanBar);
    this.ownedMeshes.push(lockerCyanBar);

    const lockerAmberBar = CreateBox(
      "hub-locker-amber-strip",
      { width: 0.1, height: 0.12, depth: 3.6 },
      this.scene,
    );
    lockerAmberBar.parent = this.worldRoot;
    lockerAmberBar.position.set(lx + 0.16, ly + 0.18, lz);
    warmMeshes.push(lockerAmberBar);

    const lockerSignTex = this.createBacklitSignTexture(
      "toxic-tex-sign-locker",
      512,
      128,
      "CLASS LOCKER",
      "ARMORY // LOADOUT",
      "#3DE8FF",
      "#0F1A22",
    );
    const lockerSignMat = this.makeEmissiveMat("hub-locker-sign-mat", "#3DE8FF", {
      emissiveTexture: lockerSignTex,
    });
    const lockerSignBack = CreateBox(
      "hub-locker-sign-housing",
      { width: 0.22, height: 1.02, depth: 3.8 },
      this.scene,
    );
    lockerSignBack.parent = this.worldRoot;
    lockerSignBack.position.set(lx + 1.1, ly + 2.95, lz);
    hubPropSteelMeshes.push(lockerSignBack);

    const lockerSignFace = CreatePlane(
      "hub-locker-sign-face",
      { width: 3.6, height: 0.9 },
      this.scene,
    );
    lockerSignFace.parent = hubInteriorRoot;
    lockerSignFace.position.set(lx + 1.22, ly + 2.95, lz);
    lockerSignFace.rotation.y = -Math.PI * 0.5;
    lockerSignFace.material = lockerSignMat;
    freezeMesh(lockerSignFace);
    this.includeInGlow(lockerSignFace);
    this.ownedMeshes.push(lockerSignFace);

    // --- 3. Range Ammo Bench at (-9.5, +2.40, -71.5) ---
    const ax = this.layout.hubStations.ammo.x;
    const az = this.layout.hubStations.ammo.z;
    const ay = sampleTerrainHeight(ax, az);

    const benchMeshes: Mesh[] = [];
    const benchTop = CreateBox(
      "hub-ammo-bench-top",
      { width: 2.5, height: 0.14, depth: 0.92 },
      this.scene,
    );
    benchTop.parent = this.worldRoot;
    benchTop.position.set(ax, ay + 0.92, az);
    benchMeshes.push(benchTop);

    const benchShelf = CreateBox(
      "hub-ammo-bench-shelf",
      { width: 2.25, height: 0.1, depth: 0.72 },
      this.scene,
    );
    benchShelf.parent = this.worldRoot;
    benchShelf.position.set(ax, ay + 0.36, az);
    benchMeshes.push(benchShelf);
    this.mergeStaticGroup("hub-ammo-bench-wood", benchMeshes, woodBenchMat, {
      castShadows: true,
      shadowCenter: { x: ax, z: az },
      parent: hubInteriorRoot,
    });

    for (const sx of [-1.05, 1.05]) {
      for (const sz of [-0.34, 0.34]) {
        const leg = CreateBox(
          `hub-ammo-leg-${String(sx)}-${String(sz)}`,
          { width: 0.1, height: 0.92, depth: 0.1 },
          this.scene,
        );
        leg.parent = this.worldRoot;
        leg.position.set(ax + sx, ay + 0.46, az + sz);
        hubPropSteelMeshes.push(leg);
      }
    }

    // Range Ammo Bench crate (swaps cleanly to scaled supply-crate.glb in rebuildFromModels)
    const hubAmmoRoot = new TransformNode("hub-ammo-crate-root", this.scene);
    hubAmmoRoot.parent = hubInteriorRoot;
    hubAmmoRoot.position.set(ax, ay + 0.99, az);
    freezeNode(hubAmmoRoot);
    this.ownedNodes.push(hubAmmoRoot);

    const ammoBoxBody = CreateBox(
      "hub-ammo-supply-box",
      { width: 0.92, height: 0.44, depth: 0.54 },
      this.scene,
    );
    ammoBoxBody.parent = hubAmmoRoot;
    ammoBoxBody.position.set(0, 0.21, 0);
    ammoBoxBody.material = fbAmmoBodyMat;
    freezeMesh(ammoBoxBody);

    const ammoBoxLid = CreateBox(
      "hub-ammo-supply-lid",
      { width: 0.96, height: 0.1, depth: 0.58 },
      this.scene,
    );
    ammoBoxLid.parent = hubAmmoRoot;
    ammoBoxLid.position.set(0, 0.45, 0);
    ammoBoxLid.material = fbAmmoLidMat;
    freezeMesh(ammoBoxLid);

    const ammoFallbacks: AbstractMesh[] = [ammoBoxBody, ammoBoxLid];
    for (const claspX of [-0.28, 0.28]) {
      const clasp = CreateBox(
        `hub-ammo-clasp-${String(claspX)}`,
        { width: 0.06, height: 0.12, depth: 0.04 },
        this.scene,
      );
      clasp.parent = hubAmmoRoot;
      clasp.position.set(claspX, 0.42, -0.29);
      clasp.material = fbAmmoClaspMat;
      freezeMesh(clasp);
      ammoFallbacks.push(clasp);
    }

    const ammoBoxGlow = CreateBox(
      "hub-ammo-supply-glow",
      { width: 0.36, height: 0.042, depth: 0.032 },
      this.scene,
    );
    ammoBoxGlow.parent = hubAmmoRoot;
    ammoBoxGlow.position.set(0, 0.44, -0.295);
    ammoBoxGlow.material = fbAmmoGlowMat;
    freezeMesh(ammoBoxGlow);
    this.excludeFromGlow(ammoBoxGlow);
    ammoFallbacks.push(ammoBoxGlow);

    this.hubAmmoCrateRig = {
      root: hubAmmoRoot,
      fallbacks: ammoFallbacks,
      instance: null,
      usingModel: false,
    };

    // --- 3b. 360° Fortified Outpost Perimeter Walls (merged into concrete/wall/dark groups: 0 extra draw calls & 0 lights!) ---
    const addOutpostPerimeterWall = (
      id: string,
      minX: number,
      maxX: number,
      minZ: number,
      maxZ: number,
    ): void => {
      const spanX = maxX - minX;
      const spanZ = maxZ - minZ;
      const isHorizontal = spanX >= spanZ;
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      const wy = sampleTerrainHeight(cx, cz);
      const length = isHorizontal ? spanX : spanZ;
      const thickness = isHorizontal ? spanZ : spanX;

      // Reinforced concrete bastion lower wall (1.45m above terrace + 0.65m buried skirt -> zero floating edges)
      const concreteH = 1.45;
      const skirtH = 0.65;
      const baseWall = CreateBox(
        `${id}-base`,
        {
          width: isHorizontal ? length : thickness,
          height: concreteH + skirtH,
          depth: isHorizontal ? thickness : length,
        },
        this.scene,
      );
      baseWall.parent = this.worldRoot;
      baseWall.position.set(cx, wy + (concreteH - skirtH) * 0.5, cz);
      applyMeshVertexColorGradient(baseWall, 0.46, 0.48, 0.47, 0.96, 0.96, 0.95);
      concreteMeshes.push(baseWall);

      // Steel parapet coping ledge along concrete wall top
      const coping = CreateBox(
        `${id}-coping`,
        {
          width: isHorizontal ? length + 0.08 : thickness + 0.16,
          height: 0.18,
          depth: isHorizontal ? thickness + 0.16 : length + 0.08,
        },
        this.scene,
      );
      coping.parent = this.worldRoot;
      coping.position.set(cx, wy + concreteH + 0.08, cz);
      wallMeshes.push(coping);

      // Heavy steel stanchion posts every 4m up to 3.6m
      const postCount = Math.max(2, Math.round(length / 4.0) + 1);
      for (let i = 0; i < postCount; i += 1) {
        const frac = postCount > 1 ? i / (postCount - 1) : 0.5;
        const along = -length * 0.5 + frac * length;
        const px = isHorizontal ? cx + along : cx;
        const pz = isHorizontal ? cz : cz + along;
        const post = CreateBox(
          `${id}-post-${String(i)}`,
          { width: 0.28, height: 3.7, depth: 0.28 },
          this.scene,
        );
        post.parent = this.worldRoot;
        post.position.set(px, wy + 1.85, pz);
        darkMeshes.push(post);
      }

      // Upper horizontal steel security rails (preserving pine-ridge sightlines between bars)
      for (const ry of [2.15, 2.88, 3.58]) {
        const rail = CreateBox(
          `${id}-rail-${String(ry)}`,
          {
            width: isHorizontal ? length : 0.12,
            height: 0.12,
            depth: isHorizontal ? 0.12 : length,
          },
          this.scene,
        );
        rail.parent = this.worldRoot;
        rail.position.set(cx, wy + ry, cz);
        darkMeshes.push(rail);
      }

      // Spaced vertical steel security grate bars from 1.55m to 3.60m
      const barSpacing = 1.0;
      const barCount = Math.max(1, Math.floor(length / barSpacing) - 1);
      for (let i = 1; i <= barCount; i += 1) {
        const along = -length * 0.5 + (i / (barCount + 1)) * length;
        const px = isHorizontal ? cx + along : cx;
        const pz = isHorizontal ? cz : cz + along;
        const bar = CreateBox(
          `${id}-bar-${String(i)}`,
          { width: 0.07, height: 2.08, depth: 0.07 },
          this.scene,
        );
        bar.parent = this.worldRoot;
        bar.position.set(px, wy + 2.58, pz);
        darkMeshes.push(bar);
      }

      // Angled top security bracket rail at 3.72m
      const topGuard = CreateBox(
        `${id}-top-guard`,
        {
          width: isHorizontal ? length : 0.24,
          height: 0.08,
          depth: isHorizontal ? 0.24 : length,
        },
        this.scene,
      );
      topGuard.parent = this.worldRoot;
      topGuard.position.set(cx, wy + 3.72, cz);
      if (isHorizontal) {
        topGuard.rotation.x = cz < -65 ? 0.42 : -0.42;
      } else {
        topGuard.rotation.z = cx < 0 ? -0.42 : 0.42;
      }
      darkMeshes.push(topGuard);
    };

    for (const box of this.layout.colliders) {
      if (box.id.startsWith("outpost-wall-")) {
        addOutpostPerimeterWall(box.id, box.minX, box.maxX, box.minZ, box.maxZ);
      }
    }

    // 4 reinforced steel/concrete corner guard bastions anchoring the 360° perimeter
    for (const [cx, cz, idx] of [
      [-24.8, -85.4, 0],
      [21.0, -85.4, 1],
      [-24.8, -48.3, 2],
      [21.0, -48.3, 3],
    ] as const) {
      const cy = sampleTerrainHeight(cx, cz);
      const cornerPost = CreateBox(
        `outpost-wall-corner-${String(idx)}`,
        { width: 1.05, height: 4.1, depth: 1.05 },
        this.scene,
      );
      cornerPost.parent = this.worldRoot;
      cornerPost.position.set(cx, cy + 1.85, cz);
      wallMeshes.push(cornerPost);
    }

    // --- 3c. Lived-In Outpost Hub Clutter (Barracks shelves, coiled power cables, tarped crates, bench ammo boxes) ---
    // Placed strictly clear of colliders, walking lanes & hub-outpost.png sightlines; merged into static batches!
    const tarpMat = this.makeLitMat("hub-clutter-tarp-mat", "#46523C", {
      diffuseTexture: this.textures?.buildingDiffuse ?? null,
      bumpTexture: this.textures?.concreteBump ?? null,
      bumpLevel: 0.45,
      textureTintHex: "#5A664E",
      emissiveHex: "#10130E",
      specular: 0.12,
      specularPower: 16,
      maxLights: 2,
    });
    const tarpMeshes: Mesh[] = [];
    const hubYardPalletSkidParts: Mesh[] = [];
    const hubYardPalletTarpParts: Mesh[] = [];

    // Barracks East-Wall Tactical Shelving & Storage Crates (fallback interior clutter, hidden once hub-barracks.glb loads)
    const shelfX = 18.42;
    const shelfBaseY = by + 0.05;
    for (const sz of [-73.8, -71.5, -69.2]) {
      for (const sxOff of [-0.42, 0.42]) {
        const post = CreateBox(
          `hub-shelf-post-${String(sz)}-${String(sxOff)}`,
          { width: 0.07, height: 2.25, depth: 0.07 },
          this.scene,
        );
        post.parent = this.worldRoot;
        post.position.set(shelfX + sxOff, shelfBaseY + 1.125, sz);
        barracksShellDarkMeshes.push(post);
      }
    }
    for (const tierY of [0.22, 1.05, 1.88]) {
      const plank = CreateBox(
        `hub-shelf-tier-${String(tierY)}`,
        { width: 0.92, height: 0.07, depth: 4.75 },
        this.scene,
      );
      plank.parent = this.worldRoot;
      plank.position.set(shelfX, shelfBaseY + tierY, -71.5);
      barracksShellWallMeshes.push(plank);
    }
    const shelfCrateSpecs: readonly [number, number, number, number, number, number, number][] = [
      [18.38, 0.52, -73.0, 0.68, 0.52, 0.92, 0.04],
      [18.42, 0.48, -71.4, 0.62, 0.44, 0.84, -0.06],
      [18.36, 0.54, -69.9, 0.72, 0.56, 0.88, 0.03],
      [18.4, 1.32, -72.5, 0.64, 0.46, 0.76, 0.08],
      [18.38, 1.28, -70.4, 0.58, 0.38, 0.96, -0.04],
      [18.42, 2.12, -71.6, 0.66, 0.42, 0.88, 0.05],
    ];
    for (let c = 0; c < shelfCrateSpecs.length; c += 1) {
      const spec = shelfCrateSpecs[c];
      if (!spec) continue;
      const crate = CreateBox(
        `hub-shelf-crate-${String(c)}`,
        { width: spec[3], height: spec[4], depth: spec[5] },
        this.scene,
      );
      crate.parent = this.worldRoot;
      crate.position.set(spec[0], shelfBaseY + spec[1], spec[2]);
      crate.rotation.y = spec[6];
      barracksShellDarkMeshes.push(crate);
    }

    // Barracks NE Corner Coiled Power Cables & Conduit Trunk (fallback interior clutter, hidden once hub-barracks.glb loads)
    for (let ring = 0; ring < 3; ring += 1) {
      const cableCoil = CreateTorus(
        `hub-barracks-cable-coil-${String(ring)}`,
        { diameter: 0.84 - ring * 0.14, thickness: 0.065, tessellation: 14 },
        this.scene,
      );
      cableCoil.parent = this.worldRoot;
      cableCoil.position.set(17.35, shelfBaseY + 0.035 + ring * 0.052, -68.15);
      barracksShellDarkMeshes.push(cableCoil);
    }
    const conduitRun = CreateCylinder(
      "hub-barracks-power-conduit",
      { height: 4.8, diameter: 0.08, tessellation: 8 },
      this.scene,
    );
    conduitRun.parent = this.worldRoot;
    conduitRun.position.set(18.85, shelfBaseY + 0.05, -70.6);
    conduitRun.rotation.x = Math.PI * 0.5;
    barracksShellDarkMeshes.push(conduitRun);

    // Class Locker South Flank Tarped Equipment Pallet (fallback hidden once mil-crate-cluster.glb loads!)
    const palX = -13.6;
    const palZ = -77.6;
    const palY = sampleTerrainHeight(palX, palZ);
    const palletBase = CreateBox(
      "hub-clutter-pallet-base",
      { width: 1.85, height: 0.16, depth: 1.45 },
      this.scene,
    );
    palletBase.position.set(palX, palY + 0.08, palZ);
    palletBase.rotation.y = 0.08;
    hubYardPalletSkidParts.push(palletBase);

    const palletTarpStack = CreateBox(
      "hub-clutter-pallet-tarp",
      { width: 1.62, height: 0.92, depth: 1.22 },
      this.scene,
    );
    palletTarpStack.position.set(palX, palY + 0.62, palZ);
    palletTarpStack.rotation.y = 0.08;
    hubYardPalletTarpParts.push(palletTarpStack);

    const lockerCableCoil = CreateTorus(
      "hub-locker-cable-coil",
      { diameter: 0.72, thickness: 0.06, tessellation: 14 },
      this.scene,
    );
    lockerCableCoil.parent = this.worldRoot;
    lockerCableCoil.position.set(-12.35, palY + 0.04, -77.15);
    hubPropSteelMeshes.push(lockerCableCoil);

    // Range Ammo Bench Undershelf Tactical Ammo Cans (tucked cleanly inside existing hub-ammo-bench footprint!)
    const benchUnderSpecs: readonly [number, number, number, number][] = [
      [-0.68, 0.56, 0.02, 0.12],
      [-0.12, 0.56, -0.04, -0.08],
      [0.48, 0.56, 0.05, 0.16],
    ];
    for (let u = 0; u < benchUnderSpecs.length; u += 1) {
      const us = benchUnderSpecs[u];
      if (!us) continue;
      const can = CreateBox(
        `hub-ammo-under-can-${String(u)}`,
        { width: 0.42, height: 0.28, depth: 0.28 },
        this.scene,
      );
      can.parent = this.worldRoot;
      can.position.set(ax + us[0], ay + us[1], az + us[2]);
      can.rotation.y = us[3];
      (u === 1 ? darkMeshes : tarpMeshes).push(can);
    }

    // Exterior North Barracks Tarped Gear Crate (fallback, hidden once hub-barracks.glb loads)
    const extCrateY = sampleTerrainHeight(16.6, -66.15);
    const extCrate = CreateBox(
      "hub-barracks-north-tarp-crate",
      { width: 1.55, height: 0.86, depth: 1.05 },
      this.scene,
    );
    extCrate.parent = this.worldRoot;
    extCrate.position.set(16.6, extCrateY + 0.43, -66.15);
    extCrate.rotation.y = -0.05;
    barracksShellDarkMeshes.push(extCrate);

    // --- 3d. Extended Lived-In Hub Sunset Clutter (strictly parented to hubClutterRoot under hubInteriorRoot!) ---
    // Overhead canvas awning, ammo/weapon rack silhouettes, hanging cable festoon & repair bay tool bench (3 merged draw calls)
    const hubClutterRoot = new TransformNode("hub-clutter-root", this.scene);
    hubClutterRoot.parent = hubInteriorRoot;
    this.hubClutterRoot = hubClutterRoot;
    this.ownedNodes.push(hubClutterRoot);

    const canvasAwningMat = this.makeLitMat("hub-canvas-awning-mat", "#7A6C56", {
      diffuseTexture: this.textures?.buildingDiffuse ?? null,
      bumpTexture: this.textures?.concreteBump ?? null,
      bumpLevel: 0.48,
      textureTintHex: "#8B7D65",
      emissiveHex: "#16130E",
      specular: 0.08,
      specularPower: 14,
      maxLights: 2,
    });
    const repairRedMat = this.makeLitMat("hub-repair-bench-red-mat", "#6A221C", {
      diffuseTexture: this.textures?.buildingDiffuse ?? null,
      bumpTexture: this.textures?.concreteBump ?? null,
      bumpLevel: 0.5,
      textureTintHex: "#7A2A22",
      emissiveHex: "#140A08",
      specular: 0.24,
      specularPower: 28,
      maxLights: 2,
    });

    const awningParts: Mesh[] = [];
    const rackAndCableParts: Mesh[] = [];
    const repairBenchParts: Mesh[] = [];
    const supplyBoxFallbackParts: Mesh[] = [];
    const worklightFallbackParts: Mesh[] = [];

    // 1. Overhead weathered canopy spanning the Maverick/Thunder/Ambulance repair bay (x in [3.7, 11.1], z in [-65.5, -56.9])
    const bayY = sampleTerrainHeight(7.4, -61.2);
    const canopyRoof = CreateBox(
      "hub-bay-canopy-tarp",
      { width: 7.4, height: 0.12, depth: 8.6 },
      this.scene,
    );
    canopyRoof.position.set(7.4, bayY + 4.15, -61.2);
    canopyRoof.rotation.z = -0.08;
    awningParts.push(canopyRoof);

    const canopyValance = CreateBox(
      "hub-bay-canopy-valance",
      { width: 7.4, height: 0.38, depth: 0.08 },
      this.scene,
    );
    canopyValance.position.set(7.4, bayY + 3.96, -65.48);
    canopyValance.rotation.z = -0.08;
    awningParts.push(canopyValance);

    // Widened roof-matched steel canopy stanchions (West 4.40m, East 3.82m flush under -0.08 rad roof), footings, fascia & braces
    for (const [px, postH] of [
      [3.7, 4.4],
      [11.1, 3.82],
    ] as const) {
      const fascia = CreateBox(
        `hub-canopy-fascia-${String(px)}`,
        { width: 0.14, height: 0.16, depth: 8.56 },
        this.scene,
      );
      fascia.position.set(px, bayY + postH - 0.06, -61.2);
      rackAndCableParts.push(fascia);

      for (const pz of [-65.4, -57.0]) {
        const post = CreateCylinder(
          `hub-canopy-post-${String(px)}-${String(pz)}`,
          { height: postH, diameter: 0.16, tessellation: 8 },
          this.scene,
        );
        post.position.set(px, bayY + postH * 0.5, pz);
        rackAndCableParts.push(post);

        const footing = CreateBox(
          `hub-canopy-footing-${String(px)}-${String(pz)}`,
          { width: 0.44, height: 0.22, depth: 0.44 },
          this.scene,
        );
        footing.parent = this.worldRoot;
        footing.position.set(px, bayY + 0.11, pz);
        hubPropConcreteMeshes.push(footing);

        const braceDir = pz < -61 ? 1 : -1;
        const brace = CreateBox(
          `hub-canopy-brace-${String(px)}-${String(pz)}`,
          { width: 0.08, height: 0.78, depth: 0.08 },
          this.scene,
        );
        brace.position.set(px, bayY + postH - 0.36, pz + braceDir * 0.34);
        brace.rotation.x = braceDir * 0.78;
        rackAndCableParts.push(brace);
      }
    }
    const hoistBeam = CreateBox(
      "hub-bay-hoist-beam",
      { width: 7.4, height: 0.22, depth: 0.18 },
      this.scene,
    );
    hoistBeam.position.set(7.4, bayY + 3.94, -61.2);
    hoistBeam.rotation.z = -0.08;
    rackAndCableParts.push(hoistBeam);

    // 2. Ammo & Weapon Rack silhouettes tucked flush beside Class Locker (-13.3, -69.5)
    const rackX = -13.15;
    const rackZ = -69.2;
    const rackY = sampleTerrainHeight(rackX, rackZ);
    const rackBack = CreateBox(
      "hub-weapon-rack-back",
      { width: 0.12, height: 1.9, depth: 2.4 },
      this.scene,
    );
    rackBack.position.set(rackX - 0.22, rackY + 0.95, rackZ);
    rackAndCableParts.push(rackBack);

    const rackBase = CreateBox(
      "hub-weapon-rack-base",
      { width: 0.52, height: 0.14, depth: 2.45 },
      this.scene,
    );
    rackBase.position.set(rackX, rackY + 0.07, rackZ);
    rackAndCableParts.push(rackBase);

    for (let r = 0; r < 5; r += 1) {
      const rz = rackZ - 0.88 + r * 0.44;
      const barrel = CreateCylinder(
        `hub-weapon-rack-gun-${String(r)}`,
        { height: 1.05, diameter: 0.06, tessellation: 6 },
        this.scene,
      );
      barrel.position.set(rackX - 0.04, rackY + 0.92, rz);
      barrel.rotation.z = -0.14;
      rackAndCableParts.push(barrel);

      const stock = CreateBox(
        `hub-weapon-rack-stock-${String(r)}`,
        { width: 0.16, height: 0.32, depth: 0.08 },
        this.scene,
      );
      stock.position.set(rackX + 0.04, rackY + 0.34, rz);
      rackAndCableParts.push(stock);
    }

    // 3. Overhead catenary hanging cable festoon spanning Class Locker -> Barracks Roof
    const cableSegments = 8;
    const cableStartX = -12.4;
    const cableEndX = 10.6;
    const cableZ = -73.0;
    for (let s = 0; s < cableSegments; s += 1) {
      const t0 = s / cableSegments;
      const t1 = (s + 1) / cableSegments;
      const x0 = cableStartX + (cableEndX - cableStartX) * t0;
      const x1 = cableStartX + (cableEndX - cableStartX) * t1;
      const sag0 = Math.sin(t0 * Math.PI) * 0.95;
      const sag1 = Math.sin(t1 * Math.PI) * 0.95;
      const y0 = by + 4.05 - sag0;
      const y1 = by + 4.05 - sag1;
      const mx = (x0 + x1) * 0.5;
      const my = (y0 + y1) * 0.5;
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      const seg = CreateCylinder(
        `hub-festoon-cable-${String(s)}`,
        { height: len + 0.08, diameter: 0.05, tessellation: 6 },
        this.scene,
      );
      seg.position.set(mx, my, cableZ);
      seg.rotation.z = Math.atan2(dy, dx) - Math.PI * 0.5;
      rackAndCableParts.push(seg);
    }

    // 4. Repair Bay Mechanic's Tool Bench & Weathered Rolling Chest at (12.2, -61.5)
    const tbX = 12.2;
    const tbZ = -61.5;
    const tbY = sampleTerrainHeight(tbX, tbZ);
    const chestBody = CreateBox(
      "hub-repair-chest-body",
      { width: 0.78, height: 1.05, depth: 1.35 },
      this.scene,
    );
    chestBody.position.set(tbX, tbY + 0.62, tbZ);
    repairBenchParts.push(chestBody);

    const chestTop = CreateBox(
      "hub-repair-chest-top",
      { width: 0.84, height: 0.1, depth: 2.2 },
      this.scene,
    );
    chestTop.position.set(tbX, tbY + 1.18, tbZ + 0.35);
    rackAndCableParts.push(chestTop);

    // Drawer-pull steel handles & corner caster blocks on mechanic chest
    for (let d = 0; d < 4; d += 1) {
      const pull = CreateBox(
        `hub-repair-chest-pull-${String(d)}`,
        { width: 0.05, height: 0.04, depth: 1.12 },
        this.scene,
      );
      pull.position.set(tbX - 0.41, tbY + 0.32 + d * 0.23, tbZ);
      rackAndCableParts.push(pull);
    }
    for (const cxOff of [-0.3, 0.3]) {
      for (const czOff of [-0.55, 0.55]) {
        const caster = CreateCylinder(
          `hub-repair-chest-caster-${String(cxOff)}-${String(czOff)}`,
          { height: 0.1, diameter: 0.1, tessellation: 8 },
          this.scene,
        );
        caster.position.set(tbX + cxOff, tbY + 0.05, tbZ + czOff);
        rackAndCableParts.push(caster);
      }
    }

    // 5. Additional lived-in tactical base clutter (fallback supply boxes & generator hidden once supply-crate.glb loads!)
    const genX = 13.6;
    const genZ = -58.2;
    const genY = sampleTerrainHeight(genX, genZ);
    const genBody = CreateBox(
      "hub-field-generator-body",
      { width: 1.32, height: 0.84, depth: 0.84 },
      this.scene,
    );
    genBody.position.set(genX, genY + 0.42, genZ);
    genBody.rotation.y = 0.32;
    supplyBoxFallbackParts.push(genBody);

    const reelX = 12.6;
    const reelZ = -58.4;
    const reelY = sampleTerrainHeight(reelX, reelZ);
    const cableReel = CreateCylinder(
      "hub-cable-reel",
      { height: 0.36, diameter: 0.52, tessellation: 12 },
      this.scene,
    );
    cableReel.position.set(reelX, reelY + 0.38, reelZ);
    cableReel.rotation.z = Math.PI * 0.5;
    cableReel.rotation.y = 0.4;
    rackAndCableParts.push(cableReel);
    for (const side of [-0.19, 0.19]) {
      const flange = CreateCylinder(
        `hub-cable-reel-flange-${String(side)}`,
        { height: 0.04, diameter: 0.76, tessellation: 12 },
        this.scene,
      );
      flange.position.set(reelX + Math.cos(0.4) * side, reelY + 0.38, reelZ - Math.sin(0.4) * side);
      flange.rotation.z = Math.PI * 0.5;
      flange.rotation.y = 0.4;
      rackAndCableParts.push(flange);
    }

    // Fallback stacked steel supply cases framing Firing Range & Barracks (replaced by PBR supply-crate.glb on load!)
    for (const [cx, cz, cyaw] of [
      [-4.4, -63.4, 0.18],
      [-4.1, -56.2, -0.22],
      [13.8, -65.4, 0.42],
    ] as const) {
      const cy = sampleTerrainHeight(cx, cz);
      const caseLow = CreateBox(
        `hub-supply-case-${String(cx)}-${String(cz)}`,
        { width: 1.18, height: 0.58, depth: 0.74 },
        this.scene,
      );
      caseLow.position.set(cx, cy + 0.29, cz);
      caseLow.rotation.y = cyaw;
      supplyBoxFallbackParts.push(caseLow);

      const caseTop = CreateBox(
        `hub-supply-case-top-${String(cx)}-${String(cz)}`,
        { width: 0.82, height: 0.42, depth: 0.56 },
        this.scene,
      );
      caseTop.position.set(cx + 0.08, cy + 0.78, cz - 0.04);
      caseTop.rotation.y = cyaw + 0.35;
      supplyBoxFallbackParts.push(caseTop);
    }

    // Mechanic jack stands tucked beside rolling tool bench (clear of carport bay curb!)
    const chockY = sampleTerrainHeight(11.75, -61.5);
    for (const cz of [-62.95, -60.15]) {
      const stand = CreateCylinder(
        `hub-jack-stand-${String(cz)}`,
        { height: 0.56, diameterTop: 0.16, diameterBottom: 0.36, tessellation: 8 },
        this.scene,
      );
      stand.position.set(11.75, chockY + 0.28, cz);
      repairBenchParts.push(stand);
    }

    // 5b. Dense Tactical Perimeter Clutter breaking up the open Outpost Hub concrete yard (0 extra draw calls + 2 ThinInstance batches, Hub-only!)
    // Fallback boxy tarp pallets (superseded by instanced mil-crate-cluster.glb clusters once loaded!)
    for (const [px, pz, pyaw, pw, pd] of [
      [-11.8, -64.5, 0.14, 2.2, 1.35],
      [-11.2, -57.4, -0.18, 2.0, 1.25],
      [-7.4, -51.4, 0.08, 2.6, 1.2],
      [13.4, -52.2, -0.24, 2.3, 1.3],
      [-6.8, -77.6, 0.12, 2.4, 1.3],
      [6.4, -77.2, -0.16, 2.2, 1.25],
      [1.8, -69.6, 0.28, 1.65, 1.15],
    ] as const) {
      const py = sampleTerrainHeight(px, pz);
      const palSkid = CreateBox(
        `hub-yard-pallet-skid-${String(px)}-${String(pz)}`,
        { width: pw, height: 0.16, depth: pd },
        this.scene,
      );
      palSkid.position.set(px, py + 0.08, pz);
      palSkid.rotation.y = pyaw;
      hubYardPalletSkidParts.push(palSkid);

      const palTarp = CreateBox(
        `hub-yard-pallet-tarp-${String(px)}-${String(pz)}`,
        { width: pw * 0.88, height: 0.86, depth: pd * 0.86 },
        this.scene,
      );
      palTarp.position.set(px, py + 0.56, pz);
      palTarp.rotation.y = pyaw;
      hubYardPalletTarpParts.push(palTarp);
    }

    // Sculpted staggered burlap sandbag stacks + foreground tactical crates, power cables & work-light stands
    const hubSandbagMat = this.makeLitMat("hub-yard-sandbag-burlap-mat", "#B8A688", {
      diffuseTexture: this.textures?.concreteDiffuse ?? null,
      bumpTexture: this.textures?.concreteBump ?? null,
      bumpLevel: 0.8,
      textureTintHex: "#D8C6A4",
      emissiveHex: "#1E1914",
      specular: 0.04,
      specularPower: 8,
      maxLights: 2,
    });
    const hubCrateMat = this.makeLitMat("hub-yard-milcrate-mat", "#6A785E", {
      diffuseTexture: this.textures?.wallDiffuse ?? null,
      bumpTexture: this.textures?.concreteBump ?? null,
      bumpLevel: 0.55,
      textureTintHex: "#9AA88A",
      emissiveHex: "#141812",
      specular: 0.12,
      specularPower: 16,
      maxLights: 2,
    });
    const hubSandbagParts: Mesh[] = [];
    const hubCrateParts: Mesh[] = [];
    const hubCrateLidParts: Mesh[] = [];
    const hubCableParts: Mesh[] = [];
    for (const [sx, sz, syaw, sw] of [
      [-8.6, -53.2, 0.06, 3.2],
      [-1.8, -51.6, -0.12, 2.8],
      [15.8, -53.4, -0.35, 3.0],
      [-12.2, -61.0, 1.48, 3.2],
      [-3.4, -77.2, 0.05, 3.4],
    ] as const) {
      const sy = sampleTerrainHeight(sx, sz);
      const cosY = Math.cos(syaw);
      const sinY = Math.sin(syaw);
      const bagsPerRow = Math.max(3, Math.round(sw / 0.68));
      for (let row = 0; row < 3; row += 1) {
        const rowCount = row === 2 ? Math.max(2, bagsPerRow - 1) : bagsPerRow;
        const rowZOff = row === 0 ? -0.16 : row === 1 ? 0.14 : 0.0;
        const rowY = sy + 0.12 + row * 0.22;
        for (let b = 0; b < rowCount; b += 1) {
          const frac = rowCount > 1 ? b / (rowCount - 1) - 0.5 : 0;
          const localX = frac * (sw * (row === 2 ? 0.72 : 0.86));
          const bag = CreateCylinder(
            `hub-yard-bag-${String(sx)}-${String(sz)}-${String(row)}-${String(b)}`,
            { height: 0.64, diameter: 0.36, tessellation: 6 },
            this.scene,
          );
          bag.scaling.set(0.68, 1.0, 1.12);
          bag.rotation.set(0, syaw + ((b + row) % 2 === 0 ? 0.06 : -0.05), Math.PI * 0.5);
          bag.position.set(
            sx + localX * cosY + rowZOff * sinY,
            rowY,
            sz - localX * sinY + rowZOff * cosY,
          );
          bag.computeWorldMatrix(true);
          hubSandbagParts.push(bag);
        }
      }
    }
    // Lived-in foreground supply crates, rubber power cables & portable work-light tripods framing the Hub yard
    for (const [cx, cz, cyaw, cw, ch, cd] of [
      [-5.3, -76.2, 0.24, 0.92, 0.52, 0.62],
      [-1.1, -76.5, -0.32, 0.84, 0.46, 0.58],
      [-5.1, -75.5, 0.14, 0.64, 0.36, 0.46],
      [3.8, -74.6, -0.18, 1.05, 0.56, 0.68],
      [-7.4, -71.8, 0.38, 0.96, 0.54, 0.64],
    ] as const) {
      const cy = sampleTerrainHeight(cx, cz);
      const crateBody = CreateBox(
        `hub-fg-crate-${String(cx)}-${String(cz)}`,
        { width: cw, height: ch, depth: cd },
        this.scene,
      );
      crateBody.position.set(cx, cy + ch * 0.5, cz);
      crateBody.rotation.y = cyaw;
      crateBody.computeWorldMatrix(true);
      hubCrateParts.push(crateBody);

      const crateLid = CreateBox(
        `hub-fg-crate-lid-${String(cx)}-${String(cz)}`,
        { width: cw + 0.06, height: 0.07, depth: cd + 0.06 },
        this.scene,
      );
      crateLid.position.set(cx, cy + ch + 0.035, cz);
      crateLid.rotation.y = cyaw;
      crateLid.computeWorldMatrix(true);
      hubCrateLidParts.push(crateLid);
    }
    // Heavy black rubber power cable runs snaking across concrete tarmac from Barracks generator to floodlights
    for (const [x0, z0, x1, z1] of [
      [-5.2, -75.6, 5.4, -72.8],
      [5.4, -72.8, 9.6, -66.4],
      [-3.4, -76.4, -7.8, -68.2],
      [2.2, -68.4, 8.2, -61.5],
    ] as const) {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      const midX = (x0 + x1) * 0.5;
      const midZ = (z0 + z1) * 0.5;
      const midY = sampleTerrainHeight(midX, midZ) + 0.028;
      const cable = CreateCylinder(
        `hub-fg-cable-${String(x0)}-${String(z0)}`,
        { height: len, diameter: 0.07, tessellation: 5 },
        this.scene,
      );
      cable.position.set(midX, midY, midZ);
      cable.rotation.set(Math.PI * 0.5, Math.atan2(dx, dz), 0);
      cable.computeWorldMatrix(true);
      hubCableParts.push(cable);
    }
    // Portable work-light stands (fallback stick tripods replaced by instanced fort-floodlight.glb on load!)
    for (let i = 0; i < HUB_WORKLIGHT_PLACEMENTS.length; i += 1) {
      const spec = HUB_WORKLIGHT_PLACEMENTS[i];
      if (!spec) continue;
      const [lx, lz, lyaw, lsc] = spec;
      const ly = sampleTerrainHeight(lx, lz);
      const wlRoot = new TransformNode(`hub-worklight-glb-root-${String(i)}`, this.scene);
      wlRoot.parent = hubClutterRoot;
      wlRoot.position.set(lx, ly - 0.02, lz);
      wlRoot.rotation.y = lyaw;
      wlRoot.scaling.set(lsc, lsc, lsc);
      freezeNode(wlRoot);
      this.ownedNodes.push(wlRoot);
      this.hubWorklightRoots.push(wlRoot);

      const mast = CreateCylinder(
        `hub-worklight-mast-${String(lx)}`,
        { height: 2.15, diameterTop: 0.045, diameterBottom: 0.07, tessellation: 6 },
        this.scene,
      );
      mast.position.set(lx, ly + 1.075, lz);
      mast.computeWorldMatrix(true);
      worklightFallbackParts.push(mast);

      for (let leg = 0; leg < 3; leg += 1) {
        const ang = lyaw + (leg * Math.PI * 2) / 3;
        const strut = CreateCylinder(
          `hub-worklight-leg-${String(lx)}-${String(leg)}`,
          { height: 0.92, diameter: 0.04, tessellation: 5 },
          this.scene,
        );
        strut.position.set(lx + Math.cos(ang) * 0.28, ly + 0.36, lz + Math.sin(ang) * 0.28);
        strut.rotation.set(Math.sin(ang) * 0.58, 0, -Math.cos(ang) * 0.58);
        strut.computeWorldMatrix(true);
        worklightFallbackParts.push(strut);
      }

      const lampBar = CreateBox(
        `hub-worklight-head-${String(lx)}`,
        { width: 0.52, height: 0.22, depth: 0.16 },
        this.scene,
      );
      lampBar.position.set(lx, ly + 2.18, lz);
      lampBar.rotation.y = lyaw;
      lampBar.computeWorldMatrix(true);
      worklightFallbackParts.push(lampBar);
    }
    this.hubWorklightsFallbackMesh = this.mergeStaticGroup(
      "hub-worklights-fallback",
      worklightFallbackParts,
      darkSteelMat,
      { parent: hubClutterRoot },
    );
    this.hubSupplyBoxesFallbackMesh = this.mergeStaticGroup(
      "hub-clutter-supply-boxes-fallback",
      supplyBoxFallbackParts,
      darkSteelMat,
      { parent: hubClutterRoot, receiveShadows: true },
    );
    const hubFgSandbagMesh = this.mergeStaticGroup(
      "hub-fg-sandbag-stacks",
      hubSandbagParts,
      hubSandbagMat,
      {
        parent: hubClutterRoot,
        receiveShadows: true,
      },
    );
    this.hubFgSandbagStacksMesh = hubFgSandbagMesh;
    // Register instanced sandbag-bunker.glb roots at the exact 5 Hub wall positions so upgraded sculpted burlap
    // sandbag-bunker.glb automatically replaces uniform cylinders in rebuildFromModels()!
    for (const [sx, sz, syaw, sw] of [
      [-8.6, -53.2, 0.06, 3.2],
      [-1.8, -51.6, -0.12, 2.8],
      [15.8, -53.4, -0.35, 3.0],
      [-12.2, -61.0, 1.48, 3.2],
      [-3.4, -77.2, 0.05, 3.4],
    ] as const) {
      const sy = sampleTerrainHeight(sx, sz);
      const sbRoot = new TransformNode(
        `hub-fg-sandbag-glb-root-${String(sx)}-${String(sz)}`,
        this.scene,
      );
      sbRoot.parent = hubClutterRoot;
      sbRoot.position.set(sx, sy - 0.04, sz);
      sbRoot.rotation.y = syaw;
      const scX = sw / 3.4;
      sbRoot.scaling.set(scX, 0.88, 0.92);
      freezeNode(sbRoot);
      this.ownedNodes.push(sbRoot);
      this.hubFgSandbagRoots.push(sbRoot);
    }

    // Concrete vehicle wheel-chocks & bay bumper curbs framing Maverick / Thunder / Ambulance Hub inspection bay
    const mavBayChock = this.layout.hubStations.maverick;
    const bayChockY = sampleTerrainHeight(mavBayChock.x, mavBayChock.z);
    const bayCosY = Math.cos(mavBayChock.yaw);
    const baySinY = Math.sin(mavBayChock.yaw);
    for (const [cxOff, czOff] of [
      [-1.05, 3.15],
      [1.05, 3.15],
      [-1.05, -3.15],
      [1.05, -3.15],
    ] as const) {
      const chock = CreateBox(
        `hub-wheel-chock-${String(cxOff)}-${String(czOff)}`,
        { width: 0.72, height: 0.18, depth: 0.28 },
        this.scene,
      );
      chock.parent = this.worldRoot;
      chock.position.set(
        mavBayChock.x + cxOff * bayCosY + czOff * baySinY,
        bayChockY + 0.09,
        mavBayChock.z - cxOff * baySinY + czOff * bayCosY,
      );
      chock.rotation.y = mavBayChock.yaw;
      hubPropConcreteMeshes.push(chock);
    }
    for (const curbX of [-2.95, 2.95]) {
      const curb = CreateBox(
        `hub-bay-curb-${String(curbX)}`,
        { width: 0.24, height: 0.14, depth: 5.6 },
        this.scene,
      );
      curb.parent = this.worldRoot;
      curb.position.set(mavBayChock.x + curbX, bayChockY + 0.07, mavBayChock.z);
      hubPropConcreteMeshes.push(curb);
    }

    // Dark oil-stain & weathered tire-scuff grime decals across Hub concrete apron (1 draw call, Hub-only!)
    const hubOilTex = this.createHubOilGrimeTexture();
    const hubOilMat = this.makeLitMat("hub-oil-grime-mat", "#16181C", {
      diffuseTexture: hubOilTex,
      opacityTexture: hubOilTex,
      specularHex: "#546672",
      specularPower: 48,
      alpha: hubOilTex ? 0.72 : 0.42,
      disableDepthWrite: true,
      maxLights: 2,
    });
    const hubOilParts: Mesh[] = [];
    for (const [ox, oz, ow, od, oyaw] of [
      [mavBayChock.x, mavBayChock.z, 3.6, 5.4, 0.06],
      [11.4, -57.0, 2.4, 2.1, 0.4],
      [12.4, -61.8, 2.6, 3.0, -0.2],
      [-5.2, -75.8, 2.8, 2.2, 0.3],
      [3.6, -74.4, 2.4, 2.1, -0.5],
      [-10.6, -63.8, 2.3, 2.0, 0.8],
      [10.8, -56.2, 2.2, 1.8, 0.25],
      [0.4, -68.2, 4.2, 2.4, 0.12],
      // Grounded dirt/gravel apron patches tucked along Hub perimeter fence curbs & sandbag bases
      [-13.8, -55.0, 3.8, 6.2, 0.05],
      [-13.8, -68.5, 4.0, 7.0, -0.04],
      [-10.5, -79.2, 6.8, 3.4, 0.06],
      [4.5, -79.2, 7.2, 3.2, -0.04],
      [15.8, -57.0, 3.6, 5.8, 0.08],
      [-8.4, -52.8, 4.4, 2.2, 0.1],
    ] as const) {
      const oy = sampleTerrainHeight(ox, oz) + 0.042;
      const stain = CreateGround(
        `hub-oil-stain-${String(ox)}-${String(oz)}`,
        { width: ow, height: od, subdivisions: 1, updatable: false },
        this.scene,
      );
      stain.position.set(ox, oy, oz);
      stain.rotation.y = oyaw;
      hubOilParts.push(stain);
    }
    this.mergeStaticGroup("hub-oil-grime-decals", hubOilParts, hubOilMat, {
      parent: hubClutterRoot,
    });

    // 1-draw ThinInstance soft radial contact shadows grounding Hub sandbags, crates, drums, pallets & structures!
    this.buildHubContactShadowBatch(hubClutterRoot);

    this.hubFgSupplyCratesMesh = this.mergeStaticGroup(
      "hub-fg-supply-crates",
      hubCrateParts,
      hubCrateMat,
      {
        parent: hubClutterRoot,
        receiveShadows: true,
      },
    );
    this.hubFgSupplyCrateLidsMesh = this.mergeStaticGroup(
      "hub-fg-supply-crate-lids",
      hubCrateLidParts,
      darkSteelMat,
      {
        parent: hubClutterRoot,
        receiveShadows: true,
      },
    );
    this.hubYardPalletTarpsMesh = this.mergeStaticGroup(
      "hub-yard-pallet-tarps",
      hubYardPalletTarpParts,
      tarpMat,
      {
        parent: hubClutterRoot,
        receiveShadows: true,
      },
    );
    this.hubYardPalletSkidsMesh = this.mergeStaticGroup(
      "hub-yard-pallet-skids",
      hubYardPalletSkidParts,
      darkSteelMat,
      {
        parent: hubClutterRoot,
        receiveShadows: true,
      },
    );
    // Register instanced mil-crate-cluster.glb roots across the Hub yard (replaces boxy green crates & pallets on load!)
    for (let i = 0; i < HUB_MIL_CRATE_PLACEMENTS.length; i += 1) {
      const spec = HUB_MIL_CRATE_PLACEMENTS[i];
      if (!spec) continue;
      const [mx, mz, myaw, msc] = spec;
      const my = sampleTerrainHeight(mx, mz);
      const crateRoot = new TransformNode(`hub-mil-crate-glb-root-${String(i)}`, this.scene);
      crateRoot.parent = hubClutterRoot;
      crateRoot.position.set(mx, my - 0.02, mz);
      crateRoot.rotation.y = myaw;
      crateRoot.scaling.set(msc, msc, msc);
      freezeNode(crateRoot);
      this.ownedNodes.push(crateRoot);
      this.hubMilCrateRoots.push(crateRoot);
    }
    this.mergeStaticGroup("hub-fg-power-cables", hubCableParts, darkSteelMat, {
      parent: hubClutterRoot,
      receiveShadows: true,
    });

    // ThinInstance Fuel Drums fallback (superseded by instanced PBR explosive-barrel.glb on load!) & Weathered Safety Cones
    const hubThinMat = this.makeLitMat("hub-yard-thin-mat", "#FFFFFF", {
      diffuseTexture: this.textures?.concreteDiffuse ?? null,
      bumpTexture: this.textures?.concreteBump ?? null,
      bumpLevel: 0.35,
      specular: 0.14,
      specularPower: 18,
      maxLights: 2,
    });
    const drumParts: Mesh[] = [];
    const drumBody = CreateCylinder(
      "hub-drum-body-part",
      { height: 0.94, diameter: 0.6, tessellation: 8 },
      this.scene,
    );
    drumBody.position.y = 0.47;
    applyMeshVertexColorGradient(drumBody, 0.42, 0.14, 0.1, 0.62, 0.22, 0.14);
    drumBody.computeWorldMatrix(true);
    drumParts.push(drumBody);
    const drumBand = CreateCylinder(
      "hub-drum-band-part",
      { height: 0.18, diameter: 0.63, tessellation: 8 },
      this.scene,
    );
    drumBand.position.y = 0.52;
    applyMeshVertexColorGradient(drumBand, 0.72, 0.56, 0.14, 0.84, 0.68, 0.2);
    drumBand.computeWorldMatrix(true);
    drumParts.push(drumBand);
    const drumProto =
      Mesh.MergeMeshes(drumParts, true, true, undefined, false, false) ?? drumParts[0];
    if (drumProto) {
      drumProto.name = "hub-yard-drums-thin";
      drumProto.parent = hubClutterRoot;
      drumProto.material = hubThinMat;
      drumProto.isPickable = false;
      this.ownedMeshes.push(drumProto);
      this.hubYardDrumsThinMesh = drumProto;
      const drumMats: number[] = [];
      const hScaleS = new Vector3();
      const hPosS = new Vector3();
      const hQuatS = new Quaternion();
      const hMatS = new Matrix();
      for (const [dx, dz, dyaw, dsc] of HUB_YARD_DRUM_PLACEMENTS) {
        const dy = sampleTerrainHeight(dx, dz);
        pushThinInstanceMatrix(
          drumMats,
          dx,
          dy,
          dz,
          0,
          dyaw,
          0,
          dsc,
          dsc,
          dsc,
          hScaleS,
          hPosS,
          hQuatS,
          hMatS,
        );
      }
      drumProto.isVisible = true;
      drumProto.thinInstanceSetBuffer("matrix", new Float32Array(drumMats), 16, true);
      drumProto.thinInstanceRefreshBoundingInfo(false);
      freezeMesh(drumProto);
    }

    // ThinInstance Weathered Safety Warning Cones lining Maverick Bay & Outpost Gate apron (1 draw call, Hub-only!)
    const coneParts: Mesh[] = [];
    const coneBase = CreateBox(
      "hub-cone-base-part",
      { width: 0.44, height: 0.055, depth: 0.44 },
      this.scene,
    );
    coneBase.position.y = 0.0275;
    applyMeshVertexColorGradient(coneBase, 0.14, 0.15, 0.16, 0.22, 0.23, 0.25);
    coneBase.computeWorldMatrix(true);
    coneParts.push(coneBase);
    const coneBaseLip = CreateCylinder(
      "hub-cone-lip-part",
      { height: 0.035, diameterTop: 0.34, diameterBottom: 0.39, tessellation: 12 },
      this.scene,
    );
    coneBaseLip.position.y = 0.07;
    applyMeshVertexColorGradient(coneBaseLip, 0.18, 0.19, 0.2, 0.26, 0.27, 0.29);
    coneBaseLip.computeWorldMatrix(true);
    coneParts.push(coneBaseLip);
    const coneBody = CreateCylinder(
      "hub-cone-body-part",
      { height: 0.62, diameterTop: 0.075, diameterBottom: 0.33, tessellation: 12 },
      this.scene,
    );
    coneBody.position.y = 0.38;
    applyMeshVertexColorGradient(coneBody, 0.68, 0.27, 0.09, 0.82, 0.34, 0.12);
    coneBody.computeWorldMatrix(true);
    coneParts.push(coneBody);
    const coneCollar = CreateCylinder(
      "hub-cone-collar-part",
      { height: 0.14, diameterTop: 0.165, diameterBottom: 0.225, tessellation: 12 },
      this.scene,
    );
    coneCollar.position.y = 0.47;
    applyMeshVertexColorGradient(coneCollar, 0.72, 0.7, 0.67, 0.82, 0.8, 0.77);
    coneCollar.computeWorldMatrix(true);
    coneParts.push(coneCollar);
    const coneProto =
      Mesh.MergeMeshes(coneParts, true, true, undefined, false, false) ?? coneParts[0];
    if (coneProto) {
      coneProto.name = "hub-yard-cones-thin";
      coneProto.parent = hubClutterRoot;
      coneProto.material = hubThinMat;
      coneProto.isPickable = false;
      this.ownedMeshes.push(coneProto);
      const coneMats: number[] = [];
      const cScaleS = new Vector3();
      const cPosS = new Vector3();
      const cQuatS = new Quaternion();
      const cMatS = new Matrix();
      for (const [cx, cz, cyaw] of [
        [2.6, -65.2, 0.2],
        [2.8, -57.4, -0.35],
        [4.2, -52.2, 0.6],
        [-2.8, -53.2, -0.15],
        [9.8, -51.8, 0.4],
        [-2.2, -66.8, -0.5],
      ] as const) {
        const cy = sampleTerrainHeight(cx, cz);
        pushThinInstanceMatrix(
          coneMats,
          cx,
          cy,
          cz,
          0,
          cyaw,
          0,
          1,
          1,
          1,
          cScaleS,
          cPosS,
          cQuatS,
          cMatS,
        );
      }
      coneProto.isVisible = true;
      coneProto.thinInstanceSetBuffer("matrix", new Float32Array(coneMats), 16, true);
      coneProto.thinInstanceRefreshBoundingInfo(false);
      freezeMesh(coneProto);
    }

    // Weathered coiled black rubber power cables & fuel hoses near Ambulance bay, sandbags & supply stacks (0 extra draws!)
    for (const [hx, hz, hr, hTurns] of [
      [-6.8, -54.4, 0.42, 3],
      [2.8, -61.8, 0.48, 3],
      [10.3, -58.0, 0.38, 2],
      [-3.4, -66.2, 0.44, 3],
    ] as const) {
      const hy = sampleTerrainHeight(hx, hz);
      for (let ring = 0; ring < hTurns; ring += 1) {
        const rad = hr - ring * 0.075;
        const segCount = 6;
        for (let s = 0; s < segCount; s += 1) {
          const a0 = (s / segCount) * Math.PI * 2;
          const a1 = ((s + 1) / segCount) * Math.PI * 2;
          const mx = hx + (Math.cos(a0) + Math.cos(a1)) * 0.5 * rad;
          const mz = hz + (Math.sin(a0) + Math.sin(a1)) * 0.5 * rad;
          const segLen = 2 * rad * Math.sin(Math.PI / segCount) * 1.06;
          const hoseSeg = CreateCylinder(
            `hub-hose-coil-${String(hx)}-${String(ring)}-${String(s)}`,
            { height: segLen, diameter: 0.065, tessellation: 5 },
            this.scene,
          );
          hoseSeg.position.set(mx, hy + 0.036 + ring * 0.016, mz);
          hoseSeg.rotation.set(Math.PI * 0.5, -(a0 + a1) * 0.5, 0);
          hoseSeg.computeWorldMatrix(true);
          rackAndCableParts.push(hoseSeg);
        }
      }
    }

    this.mergeStaticGroup("hub-clutter-awning-canopy", awningParts, canvasAwningMat, {
      parent: hubClutterRoot,
    });
    this.mergeStaticGroup("hub-clutter-steel-racks", rackAndCableParts, darkSteelMat, {
      parent: hubClutterRoot,
    });
    this.mergeStaticGroup("hub-clutter-repair-bench", repairBenchParts, repairRedMat, {
      parent: hubClutterRoot,
    });

    // 6. Glistening Reflective Sunset Oil/Rain Puddles across the Outpost Hub yard (+1 draw call in Hub only)
    const hubPuddleMaterial = this.hubPuddleMat ?? this.puddleMat;
    if (hubPuddleMaterial) {
      const hubPuddleParts: Mesh[] = [];
      for (const [px, pz, pw, pd, pyaw] of [
        [-1.8, -62.5, 4.8, 3.3, 0.35],
        [4.8, -66.8, 4.1, 2.9, -0.45],
        [-5.6, -71.2, 3.8, 2.7, 0.82],
        [1.4, -53.2, 5.4, 3.5, -0.2],
        [8.4, -70.6, 3.6, 2.8, 0.55],
        [-0.6, -74.0, 3.9, 2.6, -0.28],
        [5.2, -57.4, 3.8, 2.5, 0.42],
      ] as const) {
        const py = sampleTerrainHeight(px, pz) + 0.056;
        const puddle = CreateGround(
          `hub-sunset-puddle-${String(px)}-${String(pz)}`,
          { width: pw, height: pd, subdivisions: 1, updatable: false },
          this.scene,
        );
        puddle.position.set(px, py, pz);
        puddle.rotation.y = pyaw;
        hubPuddleParts.push(puddle);
      }
      this.mergeStaticGroup("hub-sunset-puddles", hubPuddleParts, hubPuddleMaterial, {
        parent: hubInteriorRoot,
      });
    }

    // 7. Sunset beams over the yard, only drawn in the hub
    const hubShafts = this.buildLightShafts(
      "hub-sunset-light-cones",
      "hub-sunset",
      "#FFD084",
      0.13,
      hubClutterRoot,
      [
        { x: -10.5, z: -60, width: 5.2, length: 22 },
        { x: -2.5, z: -50, width: 6.4, length: 24 },
        { x: 6.5, z: -56, width: 5.6, length: 23 },
        { x: 14.5, z: -48, width: 6.0, length: 24 },
      ],
    );
    this.hubOnlyShaftMesh = hubShafts;

    // Merge Outpost Perimeter & Hub structural groups cleanly (distance-culled shadow casters around Hub)
    this.mergeStaticGroup("hub-barracks-walls", wallMeshes, steelWallMat, {
      castShadows: true,
      shadowCenter: { x: bx, z: bz },
    });
    this.mergeStaticGroup("hub-barracks-steel", darkMeshes, darkSteelMat, {
      castShadows: true,
      shadowCenter: { x: bx, z: bz },
    });
    this.mergeStaticGroup("hub-props-steel", hubPropSteelMeshes, darkSteelMat, {
      castShadows: true,
      shadowCenter: { x: bx, z: bz },
      parent: hubInteriorRoot,
    });
    for (const cMesh of [...concreteMeshes, ...hubPropConcreteMeshes]) {
      if (!cMesh.isVerticesDataPresent(VertexBuffer.ColorKind)) {
        applyMeshVertexColorGradient(cMesh, 0.78, 0.79, 0.8, 1.0, 1.0, 1.0);
      }
    }
    this.mergeStaticGroup("hub-barracks-concrete", concreteMeshes, concreteMat);
    this.mergeStaticGroup("hub-props-concrete", hubPropConcreteMeshes, concreteMat, {
      parent: hubInteriorRoot,
    });
    // Procedural Hub Barracks shell fallback batches (disabled cleanly once weathered hub-barracks.glb loads!)
    const shellWalls = this.mergeStaticGroup(
      "hub-barracks-shell-walls",
      barracksShellWallMeshes,
      steelWallMat,
      {
        castShadows: true,
        shadowCenter: { x: bx, z: bz },
        parent: hubInteriorRoot,
      },
    );
    if (shellWalls) {
      this.hubBarracksFallbackMeshes.push(shellWalls);
    }
    const shellSteel = this.mergeStaticGroup(
      "hub-barracks-shell-steel",
      barracksShellDarkMeshes,
      darkSteelMat,
      {
        castShadows: true,
        shadowCenter: { x: bx, z: bz },
        parent: hubInteriorRoot,
      },
    );
    if (shellSteel) {
      this.hubBarracksFallbackMeshes.push(shellSteel);
    }
    const shellFloor = this.mergeStaticGroup(
      "hub-barracks-shell-floor",
      barracksShellConcreteMeshes,
      concreteMat,
      { parent: hubInteriorRoot },
    );
    if (shellFloor) {
      this.hubBarracksFallbackMeshes.push(shellFloor);
    }
    this.mergeStaticGroup("hub-clutter-tarp", tarpMeshes, tarpMat, {
      castShadows: true,
      shadowCenter: { x: bx, z: bz },
      parent: hubInteriorRoot,
    });
    const mergedWarmStrips = this.mergeStaticGroup(
      "hub-barracks-warm-strips",
      warmMeshes,
      warmStripMat,
      { parent: hubInteriorRoot },
    );
    if (mergedWarmStrips) {
      this.includeInGlow(mergedWarmStrips);
      this.hubBarracksFallbackMeshes.push(mergedWarmStrips);
    }

    // --- 4. Heavy Dual Sliding Barred Steel Hub Front Gate across x in [-5.0, +11.0], z = -48.5 ---
    const gateZ = this.layout.hubBarrierZ;
    const gateCenterX = 3.0; // Spans between outpost-wall-nw (maxX = -5.0) and outpost-wall-ne (minX = +11.0)
    const gateSpan = 16.0;
    const gateHalf = gateSpan * 0.5;
    const leafWidth = 7.9;
    const leafHeight = 2.9;
    const closedLeafOffsetX = leafWidth * 0.5;
    const openSlideDistance = 7.8;
    const gateY = sampleTerrainHeight(gateCenterX, gateZ);

    const hubGateRoot = new TransformNode("hub-perimeter-gate-root", this.scene);
    hubGateRoot.parent = this.worldRoot;
    hubGateRoot.position.set(gateCenterX, gateY, gateZ);
    freezeNode(hubGateRoot);
    this.ownedNodes.push(hubGateRoot);

    const hubGateLampMat = this.makeEmissiveMat("hub-gate-lamp-mat", "#FF6A1A", { freeze: false });

    // Overhead gantry beam + sign housing spanning x in [-5.0, +11.0]
    const gantryBeam = CreateBox(
      "hub-gate-gantry-beam",
      { width: gateSpan + 1.4, height: 0.44, depth: 0.72 },
      this.scene,
    );
    gantryBeam.parent = hubGateRoot;
    gantryBeam.position.set(0, HUB_GATE_GANTRY_Y, 0);
    gantryBeam.material = darkSteelMat;
    freezeMesh(gantryBeam);
    this.ownedMeshes.push(gantryBeam);

    const gateSignTex = this.createBacklitSignTexture(
      "toxic-tex-sign-hub-gate",
      512,
      96,
      "OUTPOST GATE",
      "DEPLOYMENT EXIT",
      "#FF8830",
      "#181410",
    );
    const gateSignMat = this.makeEmissiveMat("hub-gate-sign-mat", "#FF8830", {
      emissiveTexture: gateSignTex,
    });
    const gateSignFace = CreatePlane(
      "hub-gate-sign-face",
      { width: 5.2, height: 0.88 },
      this.scene,
    );
    gateSignFace.parent = hubGateRoot;
    gateSignFace.position.set(0, HUB_GATE_GANTRY_Y + 0.2, -0.38);
    gateSignFace.material = gateSignMat;
    freezeMesh(gateSignFace);
    this.ownedMeshes.push(gateSignFace);

    const buildGateSide = (
      side: -1 | 1,
    ): { readonly arm: TransformNode; readonly leaf: TransformNode } => {
      const sideTag = side < 0 ? "l" : "r";

      // Reinforced gatehouse pylon flanking the opening at x = -5.0 / +11.0
      const pylon = CreateBox(
        `hub-gate-post-${sideTag}`,
        { width: 1.0, height: HUB_GATE_GANTRY_Y + 0.6, depth: 1.56 },
        this.scene,
      );
      pylon.parent = hubGateRoot;
      pylon.position.set(side * gateHalf, (HUB_GATE_GANTRY_Y - 0.2) * 0.5, 0);
      pylon.material = darkSteelMat;
      freezeMesh(pylon);
      this.ownedMeshes.push(pylon);

      // Build cage in hubGateRoot-local space (unparented before MergeMeshes) so parent: hubGateRoot never doubles the transform
      const lampCageParts: Mesh[] = [];
      this.addBeaconCageGeometry(
        `hub-gate-lamp-${sideTag}`,
        null,
        side * gateHalf,
        HUB_GATE_GANTRY_Y + 0.55,
        0,
        0.19,
        lampCageParts,
      );
      this.mergeStaticGroup(`hub-gate-lamp-cage-${sideTag}`, lampCageParts, darkSteelMat, {
        parent: hubGateRoot,
      });

      const lamp = CreateSphere(
        `hub-gate-lamp-${sideTag}`,
        { diameter: 0.28, segments: 6 },
        this.scene,
      );
      lamp.parent = hubGateRoot;
      lamp.position.set(side * gateHalf, HUB_GATE_GANTRY_Y + 0.55, 0);
      lamp.material = hubGateLampMat;
      freezeMesh(lamp);
      this.ownedMeshes.push(lamp);

      // Compact upper gantry lock-arm pivot on pylon (preserves hub-gate-arm-l/r telemetry & opens cleanly)
      const armPivot = new TransformNode(`hub-gate-arm-${sideTag}`, this.scene);
      armPivot.parent = hubGateRoot;
      armPivot.position.set(side * (gateHalf - 0.32), 3.35, -0.58);
      this.ownedNodes.push(armPivot);

      const lockBar = CreateBox(
        `hub-gate-beam-${sideTag}`,
        { width: 0.95, height: 0.14, depth: 0.12 },
        this.scene,
      );
      lockBar.parent = armPivot;
      lockBar.position.set(-side * 0.45, 0, 0);
      lockBar.material = hazardMat;
      lockBar.isPickable = false;
      this.ownedMeshes.push(lockBar);

      // Heavy sliding armored steel barred security gate leaf (7.9m x 2.9m)
      // Sits flush at z = -0.55 (inside track behind outpost-wall-nw/ne so retracted leaves never Z-fight!)
      const leaf = new TransformNode(`hub-gate-leaf-${sideTag}`, this.scene);
      leaf.parent = hubGateRoot;
      leaf.position.set(side * closedLeafOffsetX, 0, -0.55);
      this.ownedNodes.push(leaf);

      // 1.15m armored steel lower kickplate
      const kickplate = CreateBox(
        `hub-gate-kickplate-${sideTag}`,
        { width: leafWidth, height: 1.15, depth: 0.22 },
        this.scene,
      );
      kickplate.parent = leaf;
      kickplate.position.set(0, 0.575, 0);
      kickplate.material = steelWallMat;
      kickplate.isPickable = false;
      this.ownedMeshes.push(kickplate);

      // Yellow/black industrial hazard stripe band
      const hazardBand = CreateBox(
        `hub-gate-hazard-${sideTag}`,
        { width: leafWidth - 0.14, height: 0.24, depth: 0.26 },
        this.scene,
      );
      hazardBand.parent = leaf;
      hazardBand.position.set(0, 1.16, 0);
      hazardBand.material = hazardMat;
      hazardBand.isPickable = false;
      this.ownedMeshes.push(hazardBand);

      // Heavy steel perimeter frame + vertical security grate bars up to 2.9m (merged into 1 draw per leaf!)
      const frameParts: Mesh[] = [];
      const topHeader = CreateBox(
        `hub-gate-top-${sideTag}`,
        { width: leafWidth, height: 0.18, depth: 0.24 },
        this.scene,
      );
      topHeader.position.set(0, leafHeight - 0.09, 0);
      frameParts.push(topHeader);

      const midRail = CreateBox(
        `hub-gate-mid-${sideTag}`,
        { width: leafWidth, height: 0.14, depth: 0.24 },
        this.scene,
      );
      midRail.position.set(0, 2.04, 0);
      frameParts.push(midRail);

      for (const sx of [-1, 1]) {
        const stile = CreateBox(
          `hub-gate-stile-${sideTag}-${String(sx)}`,
          { width: 0.22, height: leafHeight, depth: 0.26 },
          this.scene,
        );
        stile.position.set(sx * (leafWidth * 0.5 - 0.11), leafHeight * 0.5, 0);
        frameParts.push(stile);
      }

      const barCount = 11;
      for (let b = 0; b < barCount; b += 1) {
        const bx = -leafWidth * 0.5 + 0.55 + (b / (barCount - 1)) * (leafWidth - 1.1);
        const grateBar = CreateBox(
          `hub-gate-bar-${sideTag}-${String(b)}`,
          { width: 0.08, height: leafHeight - 1.24, depth: 0.08 },
          this.scene,
        );
        grateBar.position.set(bx, 1.24 + (leafHeight - 1.24) * 0.5, 0);
        frameParts.push(grateBar);
      }

      const mergedFrame = Mesh.MergeMeshes(frameParts, true, true, undefined, false, false);
      if (mergedFrame) {
        mergedFrame.name = `hub-gate-frame-${sideTag}`;
        mergedFrame.parent = leaf;
        mergedFrame.material = darkSteelMat;
        mergedFrame.isPickable = false;
        this.ownedMeshes.push(mergedFrame);
      }

      return { arm: armPivot, leaf };
    };

    const leftSide = buildGateSide(-1);
    const rightSide = buildGateSide(1);

    this.hubGate = {
      root: hubGateRoot,
      leftArm: leftSide.arm,
      rightArm: rightSide.arm,
      leftLeaf: leftSide.leaf,
      rightLeaf: rightSide.leaf,
      lampMat: hubGateLampMat,
      closedLeafOffsetX,
      openSlideDistance,
      lastClosed: null,
      lastSlideFactor: -1,
    };
  }

  /**
   * Builds toggleable biome-specific landmark roots (0 draw calls when inactive!):
   * - OP 02 (`op2DaylightRoot`): Double-yellow PNW mountain asphalt highway, Containment Dam A-11 monolith + stencil,
   *   St. Godard's Gothic Church (`landmark-church.glb` w/ procedural fallback + sunlit nave shafts), cloister walls & PNW ferns.
   * - OP 03 (`op3MotelRoot`): Merged procedural Neon MOTEL sign pylon (2 draw calls, flickering cyan/red-orange neon),
   *   U-shaped roadside motel cabins/awnings/windows & sunrise billboard silhouette.
   */
  private buildBiomeLandmarks(): void {
    const canTex = canCreateProceduralTexture(this.scene);

    // =========================================================================
    // OP 02: CHURCH OF THE DAMNED — Bright Daylight PNW Highway, Dam A-11 & Gothic Church
    // =========================================================================
    const op2Root = new TransformNode("op2-daylight-root", this.scene);
    op2Root.parent = this.worldRoot;
    this.op2DaylightRoot = op2Root;
    this.ownedNodes.push(op2Root);

    // 1. Curved Cracked PNW Mountain Asphalt Highway Ribbon flaring smoothly into St. Godard's Stone/Gravel Church Plaza
    // Physical PBR weathered asphalt (roughness 0.76) + soft dirt-shoulder edge mask (zero sharp black rectangular cutoff!)
    const highwayPbr = canTex ? createHighwayAsphaltPbrPair(this.scene) : null;
    if (highwayPbr) {
      this.ownedBaseTextures.push(highwayPbr.diffuse, highwayPbr.bump);
    }
    const highwayEdgeMask = this.createHighwayEdgeMaskTexture();
    const highwayMat = this.makePbrSurfaceMat("op2-highway-asphalt-mat", "#8E9694", {
      albedoTexture: highwayPbr?.diffuse ?? null,
      bumpTexture: highwayPbr?.bump ?? this.textures?.roadBump ?? null,
      opacityTexture: highwayEdgeMask,
      bumpLevel: 0.85,
      roughness: 0.76,
      metallic: 0.0,
      environmentIntensity: 0.45,
      transparencyMode: highwayEdgeMask ? Material.MATERIAL_ALPHABLEND : Material.MATERIAL_OPAQUE,
      disableDepthWrite: false,
      maxLights: 2,
      freeze: true,
    });
    const hwySubX = 6;
    const hwySubZ = 48;
    const hwyWidth = 10.6;
    const hwyStartZ = -48;
    const hwyEndZ = 56;
    const highwayMesh = CreateGround(
      "op2-highway-asphalt",
      {
        width: hwyWidth,
        height: hwyEndZ - hwyStartZ,
        subdivisionsX: hwySubX,
        subdivisionsY: hwySubZ,
        updatable: false,
      },
      this.scene,
    );
    const hwyPos = highwayMesh.getVerticesData(VertexBuffer.PositionKind);
    if (hwyPos) {
      const displaced = new Float32Array(hwyPos.length);
      const normals = new Float32Array(hwyPos.length);
      const halfLen = (hwyEndZ - hwyStartZ) * 0.5;
      const midZ = (hwyStartZ + hwyEndZ) * 0.5;
      const eps = 0.35;
      for (let i = 0; i < hwyPos.length; i += 3) {
        const lx = hwyPos[i] ?? 0;
        const lz = hwyPos[i + 2] ?? 0;
        const wz = midZ + lz;
        const centerX = churchHighwayCenterX(wz);
        // Smoothly flare highway into a wide weathered gravel/stone church forecourt approach over z = 34..56
        const plazaFlare = smoothstepRange(34, 54, wz);
        const flaredX = lx * (1 + plazaFlare * 1.05);
        const wx = centerX + flaredX;
        const edgeFade = Math.min(1, Math.max(0, 1 - Math.abs(lz) / (halfLen + 0.01)));
        const wy =
          sampleTerrainHeightAnalytical(wx, wz, "church-damned") + 0.055 * (0.4 + 0.6 * edgeFade);
        displaced[i] = wx;
        displaced[i + 1] = wy;
        displaced[i + 2] = wz;

        const hL = sampleTerrainHeightAnalytical(wx - eps, wz, "church-damned");
        const hR = sampleTerrainHeightAnalytical(wx + eps, wz, "church-damned");
        const hD = sampleTerrainHeightAnalytical(wx, wz - eps, "church-damned");
        const hU = sampleTerrainHeightAnalytical(wx, wz + eps, "church-damned");
        const nx = hL - hR;
        const ny = 2 * eps;
        const nz = hD - hU;
        const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
        normals[i] = nx * inv;
        normals[i + 1] = ny * inv;
        normals[i + 2] = nz * inv;
      }
      highwayMesh.setVerticesData(VertexBuffer.PositionKind, displaced, false);
      highwayMesh.setVerticesData(VertexBuffer.NormalKind, normals, false);
      highwayMesh.refreshBoundingInfo();
    }
    highwayMesh.parent = op2Root;
    highwayMesh.material = highwayMat;
    // Alpha-blended for its worn edges, so it must draw before the blood, contact shadows and scorch on it
    highwayMesh.alphaIndex = 0;
    highwayMesh.receiveShadows = true;
    freezeMesh(highwayMesh);
    this.ownedMeshes.push(highwayMesh);

    // Muted sun-bleached ochre double-yellow centerline stripes stopping naturally before the church gravel plaza (PBR roughness 0.86 — zero neon yellow!)
    const hwyLineMat = this.makePbrSurfaceMat("op2-highway-line-mat", "#8E7F4A", {
      roughness: 0.86,
      metallic: 0.0,
      environmentIntensity: 0.35,
      maxLights: 2,
      freeze: true,
    });
    const hwyLineStartZ = -44;
    const hwyLineEndZ = 34;
    const hwyLineParts: Mesh[] = [];
    for (const laneOff of [-0.14, 0.14] as const) {
      const strip = CreateGround(
        `op2-highway-yellow-${String(laneOff)}`,
        {
          width: 0.09,
          height: hwyLineEndZ - hwyLineStartZ,
          subdivisionsX: 1,
          subdivisionsY: 78,
          updatable: false,
        },
        this.scene,
      );
      const pos = strip.getVerticesData(VertexBuffer.PositionKind);
      if (pos) {
        const out = new Float32Array(pos.length);
        const midZ = (hwyLineStartZ + hwyLineEndZ) * 0.5;
        for (let i = 0; i < pos.length; i += 3) {
          const lx = pos[i] ?? 0;
          const lz = pos[i + 2] ?? 0;
          const wz = midZ + lz;
          const wx = churchHighwayCenterX(wz) + laneOff + lx;
          const wy = sampleTerrainHeightAnalytical(wx, wz, "church-damned") + 0.072;
          out[i] = wx;
          out[i + 1] = wy;
          out[i + 2] = wz;
        }
        strip.setVerticesData(VertexBuffer.PositionKind, out, false);
        strip.refreshBoundingInfo();
      }
      hwyLineParts.push(strip);
    }
    this.mergeStaticGroup("op2-highway-centerlines", hwyLineParts, hwyLineMat, {
      parent: op2Root,
      receiveShadows: true,
    });

    // 2. Far Distant Misty Containment Dam A-11 + Weathered Stone Church Approach Plaza & Cloister Walls
    // Pushed way back to damZ = 192 & lowered to 20m offset east so St. Godard's Church spire silhouettes cleanly against snow-capped Cascade mountains!
    const damConcreteMat = this.makeLitMat("op2-dam-concrete-mat", "#94A49C", {
      diffuseTexture: this.textures?.concreteDiffuse ?? null,
      textureTintHex: "#B8C8BE",
      emissiveHex: "#3E4C46",
      specular: 0.04,
      specularPower: 8,
      maxLights: 2,
    });
    const damParts: Mesh[] = [];
    const damZ = 192;
    const damCenterX = 36;
    const damBaseY = sampleTerrainHeightAnalytical(0, 88, "church-damned") - 3.5;
    const damHeight = 20;

    const damCore = CreateBox(
      "op2-dam-core",
      { width: 124, height: damHeight, depth: 9.0 },
      this.scene,
    );
    damCore.position.set(damCenterX, damBaseY + damHeight * 0.5 - 2.0, damZ);
    damParts.push(damCore);

    const damCrest = CreateBox(
      "op2-dam-crest",
      { width: 128, height: 1.6, depth: 10.6 },
      this.scene,
    );
    damCrest.position.set(damCenterX, damBaseY + damHeight - 1.6, damZ);
    damParts.push(damCrest);

    const damPierXs = [-18, 6, 30, 54, 78, 94] as const;
    for (let p = 0; p < damPierXs.length; p += 1) {
      const px = damPierXs[p] ?? 0;
      const pier = CreateBox(
        `op2-dam-pier-${String(p)}`,
        { width: 3.4, height: damHeight + 1.0, depth: 5.0 },
        this.scene,
      );
      pier.position.set(px, damBaseY + damHeight * 0.5 - 2.0, damZ - 4.4);
      pier.rotation.x = 0.08;
      damParts.push(pier);
    }

    const intakeTower = CreateCylinder(
      "op2-dam-intake-tower",
      { height: 11, diameterTop: 2.6, diameterBottom: 3.6, tessellation: 10 },
      this.scene,
    );
    intakeTower.position.set(42, damBaseY + damHeight + 3.4, damZ);
    damParts.push(intakeTower);

    const intakeCab = CreateCylinder(
      "op2-dam-intake-cab",
      { height: 2.6, diameterTop: 4.8, diameterBottom: 4.0, tessellation: 10 },
      this.scene,
    );
    intakeCab.position.set(42, damBaseY + damHeight + 9.2, damZ);
    damParts.push(intakeCab);

    // Low weathered stone Gothic courtyard cloister flanking walls + wide stone/gravel approach plaza connecting highway to church steps
    for (const side of [-1, 1] as const) {
      const cx = side * 23.1;
      const cy = sampleTerrainHeightAnalytical(cx, 50, "church-damned");
      const cloisterWall = CreateBox(
        `op2-cloister-wall-${String(side)}`,
        { width: 1.8, height: 3.0, depth: 24 },
        this.scene,
      );
      cloisterWall.position.set(cx, cy + 1.35, 50);
      damParts.push(cloisterWall);
    }
    const churchApronY = sampleTerrainHeightAnalytical(0, 58, "church-damned");
    this.buildChurchForecourt(op2Root, churchApronY + 0.04);
    this.buildDryLandBogs(op2Root, "red-tide");

    this.mergeStaticGroup("op2-dam-a11-body", damParts, damConcreteMat, {
      parent: op2Root,
      receiveShadows: true,
    });

    const damStencilTex = canTex ? generateDamStencilTexture(this.scene) : null;
    if (damStencilTex) {
      this.ownedTextures.push(damStencilTex);
    }
    const damStencilMat = this.makeLitMat("op2-dam-stencil-mat", "#94A69E", {
      diffuseTexture: damStencilTex,
      textureTintHex: "#BED0C4",
      emissiveHex: "#3C4B44",
      specular: 0.04,
      specularPower: 8,
      maxLights: 2,
    });
    const damStencilPlane = CreatePlane(
      "op2-dam-a11-stencil",
      { width: 24, height: 11 },
      this.scene,
    );
    damStencilPlane.parent = op2Root;
    damStencilPlane.position.set(42, damBaseY + 10.5, damZ - 4.7);
    damStencilPlane.material = damStencilMat;
    freezeMesh(damStencilPlane);
    this.ownedMeshes.push(damStencilPlane);

    // 3. St. Godard's Gothic Church (`landmark-church.glb` at (0, y, 69.5) + 6 sunlit volumetric god-ray shafts!)
    const churchX = 0;
    const churchZ = 69.5;
    const churchY = sampleTerrainHeightAnalytical(churchX, churchZ, "church-damned");
    const churchRoot = new TransformNode("op2-landmark-church-root", this.scene);
    churchRoot.parent = op2Root;
    churchRoot.position.set(churchX, churchY, churchZ);
    churchRoot.rotation.y = Math.PI;
    freezeNode(churchRoot);
    this.ownedNodes.push(churchRoot);

    const fbChurchStoneMat = this.makeLitMat("fb-church-stone-mat", "#6F746E", {
      diffuseTexture: this.textures?.wallDiffuse ?? null,
      specular: 0.08,
      maxLights: 2,
      bucket: this.churchFallbackMaterials,
    });
    const fbChurchRoofMat = this.makeLitMat("fb-church-roof-mat", "#363D42", {
      specular: 0.14,
      maxLights: 2,
      bucket: this.churchFallbackMaterials,
    });
    const fbChurchGlassMat = this.makeEmissiveMat("fb-church-glass-mat", "#E8B85C", {
      bucket: this.churchFallbackMaterials,
    });

    const fbNave = CreateBox(
      "fb-landmark-church-nave",
      { width: 16.5, height: 9.4, depth: 11.2 },
      this.scene,
    );
    fbNave.parent = churchRoot;
    fbNave.position.set(0, 4.7, 0);
    fbNave.material = fbChurchStoneMat;
    freezeMesh(fbNave);

    const fbRoof = CreateCylinder(
      "fb-landmark-church-roof",
      { height: 17.2, diameter: 12.2, tessellation: 3 },
      this.scene,
    );
    fbRoof.parent = churchRoot;
    fbRoof.position.set(0, 11.4, 0);
    fbRoof.rotation.z = Math.PI * 0.5;
    fbRoof.material = fbChurchRoofMat;
    freezeMesh(fbRoof);

    const fbSteeple = CreateCylinder(
      "fb-landmark-church-steeple",
      { height: 11.5, diameterTop: 0.2, diameterBottom: 4.8, tessellation: 4 },
      this.scene,
    );
    fbSteeple.parent = churchRoot;
    fbSteeple.position.set(0, 17.4, -3.2);
    fbSteeple.rotation.y = Math.PI * 0.25;
    fbSteeple.material = fbChurchRoofMat;
    freezeMesh(fbSteeple);

    const fbWindow = CreatePlane(
      "fb-landmark-church-rose-window",
      { width: 3.0, height: 4.4 },
      this.scene,
    );
    fbWindow.parent = churchRoot;
    fbWindow.position.set(0, 5.6, -5.66);
    fbWindow.material = fbChurchGlassMat;
    freezeMesh(fbWindow);

    this.landmarkChurchRig = {
      root: churchRoot,
      x: churchX,
      z: churchZ,
      fallbacks: [fbNave, fbRoof, fbSteeple, fbWindow],
      instance: null,
      usingModel: false,
    };

    // Sunlit shafts over the churchyard
    this.buildLightShafts("op2-church-nave-shafts", "church-daylight", "#FFF2CC", 0.17, op2Root, [
      { x: -9.5, z: churchZ - 12, width: 7.6, length: 20 },
      { x: -3.2, z: churchZ - 9, width: 5.5, length: 18 },
      { x: 4.4, z: churchZ - 10, width: 6.7, length: 19 },
      { x: 11, z: churchZ - 14, width: 8.8, length: 21 },
    ]);

    // 4. Low Broad Organic Mossy-Slate Roadside Rock Embankments (zero sharp triangular pyramids behind St. Godard's Church!)
    const op2CliffPair = canTex ? generateMossySlateCliffPair(this.scene) : null;
    if (op2CliffPair) {
      this.ownedTextures.push(op2CliffPair.diffuse, op2CliffPair.bump);
    }
    const op2CliffMat = this.makeLitMat("op2-cliff-mat", "#687266", {
      diffuseTexture: op2CliffPair?.diffuse ?? this.textures?.cliffDiffuse ?? null,
      bumpTexture: op2CliffPair?.bump ?? null,
      bumpLevel: 0.95,
      textureTintHex: "#C2CCC0",
      specular: 0.03,
      specularPower: 6,
      maxLights: 2,
    });
    const op2CliffProto = CreateCylinder(
      "op2-cliff-escarpments",
      { height: 1, diameterTop: 0.84, diameterBottom: 1.28, tessellation: 8, subdivisions: 2 },
      this.scene,
    );
    sculptCraggyRockMesh(op2CliffProto, 0.22, 0.1, 4.3, 0.08, false);
    op2CliffProto.material = op2CliffMat;
    op2CliffProto.parent = op2Root;
    op2CliffProto.isPickable = false;
    this.op2CliffProtoMesh = op2CliffProto;
    this.ownedMeshes.push(op2CliffProto);

    const op2Layout = createWorldLayoutForOperation("red-tide");
    const op2Cliffs = buildPlacedMatrices(
      getWorldRocks(op2Layout).filter((rock) => rock.shape === "escarpment"),
      (rock, out) => {
        out.y = sampleTerrainHeightAnalytical(rock.x, rock.z, "church-damned") + rock.scaleY * 0.22;
        out.scaleX = rock.scaleX;
        out.scaleY = rock.scaleY;
        out.scaleZ = rock.scaleZ;
        out.radius = Math.max(rock.scaleX, rock.scaleZ) * 0.75;
      },
    );
    if (op2Cliffs.matrices) {
      this.registerCullableThinBatch(
        "op2-cliff-escarpments",
        [
          {
            mesh: op2CliffProto,
            fullConjugated: op2Cliffs.matrices,
            visibleScratch: new Float32Array(op2Cliffs.matrices.length),
            far: null,
          },
        ],
        op2Cliffs.positionsX,
        op2Cliffs.positionsZ,
        op2Cliffs.radii,
        215,
        100,
        18,
        "church-damned",
      );
      freezeMesh(op2CliffProto);
    }

    // 5. Lush Organic PNW Douglas Fir Conifers (Cedar-Bark Trunks + Alpha-Cutout Douglas Fir Bough Tiers, 2 ThinInstance draw calls!)
    const douglasFirTex = canTex ? createDouglasFirFoliageTexture(this.scene) : null;
    if (douglasFirTex) {
      this.ownedBaseTextures.push(douglasFirTex);
    }
    const op2TrunkMat = this.makeLitMat("op2-conifer-3d-mat", "#4A3626", {
      diffuseTexture: this.textures?.woodDiffuse ?? null,
      textureTintHex: "#B0957A",
      emissiveHex: "#2E2C26",
      specular: 0.04,
      specularPower: 8,
      maxLights: 2,
    });
    const coniferTrunk = CreateCylinder(
      "op2-conifer-3d-proto",
      { height: 13.8, diameterTop: 0.22, diameterBottom: 0.86, tessellation: 6, cap: Mesh.NO_CAP },
      this.scene,
    );
    const trunkPos = coniferTrunk.getVerticesData(VertexBuffer.PositionKind);
    if (trunkPos) {
      const shifted = new Float32Array(trunkPos.length);
      for (let i = 0; i < trunkPos.length; i += 3) {
        shifted[i] = trunkPos[i] ?? 0;
        shifted[i + 1] = (trunkPos[i + 1] ?? 0) + 6.9;
        shifted[i + 2] = trunkPos[i + 2] ?? 0;
      }
      coniferTrunk.setVerticesData(VertexBuffer.PositionKind, shifted, false);
      coniferTrunk.refreshBoundingInfo();
    }
    applyMeshVertexColorGradient(coniferTrunk, 0.72, 0.66, 0.6, 0.95, 0.9, 0.84);
    coniferTrunk.material = op2TrunkMat;
    coniferTrunk.parent = op2Root;
    coniferTrunk.isPickable = false;
    coniferTrunk.receiveShadows = true;
    this.ownedMeshes.push(coniferTrunk);

    // Organic alpha-cutout Douglas Fir bough cluster (5 ascending crossed bough whorls + spire crown)
    const op2FoliageMat = this.makeLitMat("op2-conifer-foliage-mat", "#364B2C", {
      diffuseTexture: douglasFirTex ?? this.textures?.scrubDiffuse ?? null,
      textureTintHex: "#A6BA92",
      alphaCutOff: 0.4,
      roundedFoliage: true,
      backFaceCulling: false,
      specular: 0.05,
      specularPower: 10,
      maxLights: 2,
    });
    const boughParts: Mesh[] = [];
    const whorlSpecs: readonly {
      readonly y: number;
      readonly width: number;
      readonly height: number;
      readonly tilt: number;
      readonly yawOffset: number;
      readonly shade: number;
    }[] = [
      { y: 4.9, width: 5.8, height: 4.1, tilt: 0.24, yawOffset: 0.15, shade: 0.72 },
      { y: 7.2, width: 5.1, height: 3.8, tilt: 0.2, yawOffset: 0.68, shade: 0.8 },
      { y: 9.4, width: 4.2, height: 3.4, tilt: 0.18, yawOffset: 1.22, shade: 0.88 },
      { y: 11.4, width: 3.2, height: 2.9, tilt: 0.14, yawOffset: 0.42, shade: 0.94 },
      { y: 13.1, width: 2.2, height: 2.6, tilt: 0.08, yawOffset: 0.95, shade: 1.0 },
    ];
    for (let w = 0; w < whorlSpecs.length; w += 1) {
      const wh = whorlSpecs[w];
      if (!wh) continue;
      for (let p = 0; p < 3; p += 1) {
        const ang = wh.yawOffset + (p * Math.PI) / 3;
        const card = CreatePlane(
          `op2-fir-bough-${String(w)}-${String(p)}`,
          { width: wh.width, height: wh.height },
          this.scene,
        );
        card.position.set(Math.sin(ang) * 0.16, wh.y, Math.cos(ang) * 0.16);
        card.rotation.set((p % 2 === 0 ? 1 : -1) * wh.tilt, ang, 0);
        applyMeshVertexColorGradient(
          card,
          wh.shade * 0.74,
          wh.shade * 0.78,
          wh.shade * 0.72,
          wh.shade,
          wh.shade * 1.04,
          wh.shade * 0.96,
        );
        card.computeWorldMatrix(true);
        boughParts.push(card);
      }
    }
    const op2FoliageProto =
      Mesh.MergeMeshes(boughParts, true, true, undefined, false, false) ?? boughParts[0];
    if (op2FoliageProto) {
      op2FoliageProto.name = "op2-conifer-foliage-proto";
      roundFoliageNormals(op2FoliageProto, 3.5, 0.55);
      op2FoliageProto.material = op2FoliageMat;
      op2FoliageProto.parent = op2Root;
      op2FoliageProto.isPickable = false;
      this.ownedMeshes.push(op2FoliageProto);
    }

    const op2ConiferProto = coniferTrunk;
    // Beyond the arena the terrain function has no meaning, so far trees take its edge height
    const op2Pines = buildPlacedMatrices(
      getWorldPines(op2Layout).filter((pine) => pine.model === "roadside-conifer"),
      (pine, out) => {
        out.y =
          sampleTerrainHeightAnalytical(
            Math.max(-85, Math.min(85, pine.x)),
            Math.min(84, pine.z),
            "church-damned",
          ) - pine.sink;
        out.scaleX = pine.width;
        out.scaleY = pine.height;
        out.scaleZ = pine.width;
        out.radius = 3.5 * pine.width;
      },
    );
    if (op2Pines.matrices) {
      const fullPineBuf = op2Pines.matrices;
      const coniferTargets: CullableThinBatchTarget[] = [
        {
          mesh: op2ConiferProto,
          fullConjugated: fullPineBuf,
          visibleScratch: new Float32Array(fullPineBuf.length),
          far: null,
        },
      ];
      if (op2FoliageProto) {
        coniferTargets.push({
          mesh: op2FoliageProto,
          fullConjugated: fullPineBuf,
          visibleScratch: new Float32Array(fullPineBuf.length),
          far: null,
        });
      }
      this.registerCullableThinBatch(
        "op2-conifer-3d",
        coniferTargets,
        op2Pines.positionsX,
        op2Pines.positionsZ,
        op2Pines.radii,
        215,
        100,
        16,
        "church-damned",
      );
      freezeMesh(op2ConiferProto);
      if (op2FoliageProto) {
        freezeMesh(op2FoliageProto);
      }
    }

    // 6. Lush PNW Daylight Roadside & Churchyard Alpha-Cutout Fern / Pine Undergrowth (`ThinInstance` = 1 draw call!)
    const fernMat = this.makeLitMat("op2-pnw-fern-mat", "#3E5630", {
      diffuseTexture: douglasFirTex ?? this.textures?.scrubDiffuse ?? null,
      textureTintHex: "#617554",
      alphaCutOff: 0.4,
      roundedFoliage: true,
      backFaceCulling: false,
      specular: 0.05,
      maxLights: 2,
    });
    const fernPlanes: Mesh[] = [];
    for (let i = 0; i < 3; i += 1) {
      const ang = (i * Math.PI) / 3;
      const p = CreatePlane(
        `op2-fern-blade-${String(i)}`,
        { width: 2.15, height: 1.45 },
        this.scene,
      );
      p.position.y = 0.62;
      p.rotation.set(0.32, ang, 0);
      p.computeWorldMatrix(true);
      fernPlanes.push(p);
    }
    const fernProto =
      Mesh.MergeMeshes(fernPlanes, true, true, undefined, false, false) ?? fernPlanes[0];
    if (fernProto) {
      fernProto.name = "op2-pnw-fern-proto";
      roundFoliageNormals(fernProto, 0, 0.9);
      fernProto.material = fernMat;
      fernProto.parent = op2Root;
      fernProto.isPickable = false;
      this.ownedMeshes.push(fernProto);

      // Knee-high beside the road: the enemies and nests behind it must stay in sight
      const roadsideFernScale = 0.42;
      const op2ScaleS = new Vector3();
      const op2PosS = new Vector3();
      const op2QuatS = new Quaternion();
      const op2MatS = new Matrix();
      const fernRng = createSeededRandom(41903);
      const fernMatrices: number[] = [];
      for (let z = -40; z <= 34; z += 1.75) {
        const roadX = churchHighwayCenterX(z);
        for (const side of [-1, 1] as const) {
          const fx = roadX + side * (5.8 + fernRng() * 6.5);
          const fz = z + (fernRng() - 0.5) * 1.4;
          if (Math.abs(fz - 16) < 3.4) continue;
          const fy = sampleTerrainHeightAnalytical(fx, fz, "church-damned") - 0.05;
          const sc = (0.85 + fernRng() * 0.7) * roadsideFernScale;
          pushThinInstanceMatrix(
            fernMatrices,
            fx,
            fy,
            fz,
            0,
            fernRng() * Math.PI * 2,
            0,
            sc,
            sc * (0.85 + fernRng() * 0.35),
            sc,
            op2ScaleS,
            op2PosS,
            op2QuatS,
            op2MatS,
          );
        }
      }
      // Extra foreground mossy roadside ferns masking the flat left concrete wall base in OP 02!
      for (let z = -34; z <= 12; z += 2.2) {
        const roadX = churchHighwayCenterX(z);
        for (const offset of [6.4, 9.2]) {
          const fx = roadX - offset - fernRng() * 1.4;
          const fz = z + (fernRng() - 0.5) * 1.2;
          const fy = sampleTerrainHeightAnalytical(fx, fz, "church-damned") - 0.06;
          const sc = (1.05 + fernRng() * 0.72) * roadsideFernScale;
          pushThinInstanceMatrix(
            fernMatrices,
            fx,
            fy,
            fz,
            0,
            fernRng() * Math.PI * 2,
            0,
            sc,
            sc * (0.95 + fernRng() * 0.4),
            sc,
            op2ScaleS,
            op2PosS,
            op2QuatS,
            op2MatS,
          );
        }
      }
      // Churchyard cloister wall fern beds
      for (let z = 38; z <= 68; z += 3.2) {
        for (const side of [-1, 1] as const) {
          const fx = side * (19.5 + fernRng() * 4.0);
          const fy = sampleTerrainHeightAnalytical(fx, z, "church-damned") - 0.05;
          const sc = 0.6 + fernRng() * 0.35;
          pushThinInstanceMatrix(
            fernMatrices,
            fx,
            fy,
            z,
            0,
            fernRng() * Math.PI * 2,
            0,
            sc,
            sc,
            sc,
            op2ScaleS,
            op2PosS,
            op2QuatS,
            op2MatS,
          );
        }
      }
      if (fernMatrices.length > 0) {
        fernProto.isVisible = true;
        fernProto.thinInstanceSetBuffer("matrix", new Float32Array(fernMatrices), 16, true);
        fernProto.thinInstanceRefreshBoundingInfo(false);
        freezeMesh(fernProto);
      } else {
        fernProto.isVisible = false;
      }
    }

    // OP 02 Highway Glistening Rain Puddles & Verge Tire-Rut Pools (+1 draw call, OP 02 only!)
    const op2PuddleMat = this.wetRutPuddleMat ?? this.puddleMat;
    if (op2PuddleMat) {
      const op2PuddleParts: Mesh[] = [];
      for (const [px, pz, pw, pd, pyaw] of [
        [-2.8, -28.0, 3.8, 6.4, 0.08],
        [3.2, -16.5, 3.4, 5.8, -0.06],
        [-3.4, -4.0, 4.2, 6.8, 0.12],
        [2.6, 8.5, 3.6, 6.2, -0.1],
        [-2.4, 21.0, 4.0, 7.0, 0.05],
        [3.8, 33.5, 3.6, 5.6, -0.08],
        [-7.2, -18.0, 4.4, 3.4, 0.42],
        [7.6, 2.0, 4.6, 3.2, -0.35],
        [-7.8, 18.0, 4.2, 3.5, 0.28],
      ] as const) {
        const py = sampleTerrainHeightAnalytical(px, pz, "church-damned") + 0.062;
        const p = CreateGround(
          `op2-highway-puddle-${String(px)}-${String(pz)}`,
          { width: pw, height: pd, subdivisions: 2, updatable: false },
          this.scene,
        );
        p.position.set(px, py, pz);
        p.rotation.y = pyaw;
        op2PuddleParts.push(p);
      }
      this.mergeStaticGroup("op2-highway-wet-puddles", op2PuddleParts, op2PuddleMat, {
        parent: op2Root,
      });
    }

    // Sun breaks through the fir canopy along the highway
    this.buildLightShafts("op2-valley-light-shafts", "church-daylight", "#E6F0D2", 0.13, op2Root, [
      { x: -15, z: -14, width: 9.7, length: 26 },
      { x: 15, z: 4, width: 10.9, length: 28 },
      { x: -17, z: 26, width: 9.2, length: 26 },
      { x: 19, z: 40, width: 11.3, length: 28 },
    ]);

    // =========================================================================
    // OP 03: NEON MOTEL CATACLYSM — Glowing Neon MOTEL Pylon & U-Shaped Roadside Cabins
    // =========================================================================
    const op3Root = new TransformNode("op3-motel-root", this.scene);
    op3Root.parent = this.worldRoot;
    this.op3MotelRoot = op3Root;
    this.buildDryLandBogs(op3Root, "slob-blitz");
    this.ownedNodes.push(op3Root);

    const pylonSteelMat = this.makeLitMat("op3-motel-pylon-steel-mat", "#4C5864", {
      diffuseTexture: this.textures?.buildingDiffuse ?? null,
      textureTintHex: "#8C98A4",
      emissiveHex: "#101418",
      specular: 0.24,
      specularPower: 26,
      maxLights: 2,
    });
    const motelStuccoMat = this.makeLitMat("op3-motel-stucco-mat", "#7E8A90", {
      diffuseTexture: this.textures?.concreteDiffuse ?? this.textures?.buildingDiffuse ?? null,
      bumpTexture: this.textures?.concreteBump ?? null,
      bumpLevel: 0.55,
      textureTintHex: "#C4CCC8",
      emissiveHex: "#1A1B1A",
      specular: 0.12,
      specularPower: 14,
      maxLights: 2,
    });
    const motelAwningMat = this.makeLitMat("op3-motel-awning-mat", "#4A5A68", {
      diffuseTexture: this.textures?.buildingDiffuse ?? null,
      textureTintHex: "#92A2B0",
      emissiveHex: "#12161C",
      specular: 0.2,
      maxLights: 2,
    });
    const motelWindowMat = this.makeEmissiveMat("op3-motel-window-mat", "#FFB454");

    // 1. Merged Procedural Neon MOTEL Roadside Sign Pylon (2 draw calls total! 0 extra lights!)
    // Twin support columns terminate cleanly inside the bottom of the cabinet and align with signYaw so zero poles cross MOTEL/VACANCY!
    const signX = -10.4;
    const signZ = 6.8;
    const signYaw = 0.22;
    const signCos = Math.cos(signYaw);
    const signSin = Math.sin(signYaw);
    const signCabinetY = 5.9;
    const signBaseY = sampleTerrainHeightAnalytical(signX, signZ, "neon-motel");
    const pylonParts: Mesh[] = [];

    // Twin heavy vertical steel pylon columns + concrete plinth + cross-braces + signboard housing
    const signPlinth = CreateBox(
      "op3-motel-sign-plinth",
      { width: 2.5, height: 0.9, depth: 2.0 },
      this.scene,
    );
    signPlinth.position.set(signX, signBaseY + 0.35, signZ);
    signPlinth.rotation.y = signYaw;
    pylonParts.push(signPlinth);

    for (const pxOff of [-0.82, 0.82]) {
      const pole = CreateCylinder(
        `op3-motel-sign-pole-${String(pxOff)}`,
        { height: 4.7, diameter: 0.32, tessellation: 8 },
        this.scene,
      );
      pole.position.set(signX + pxOff * signCos, signBaseY + 2.35, signZ - pxOff * signSin);
      pylonParts.push(pole);
    }
    for (const braceY of [1.8, 3.4]) {
      const brace = CreateBox(
        `op3-motel-sign-brace-${String(braceY)}`,
        { width: 1.9, height: 0.2, depth: 0.22 },
        this.scene,
      );
      brace.position.set(signX, signBaseY + braceY, signZ);
      brace.rotation.y = signYaw;
      pylonParts.push(brace);
    }

    const signCabinet = CreateBox(
      "op3-motel-sign-cabinet",
      { width: 5.2, height: 2.65, depth: 0.54 },
      this.scene,
    );
    signCabinet.position.set(signX, signBaseY + signCabinetY, signZ);
    signCabinet.rotation.y = signYaw;
    pylonParts.push(signCabinet);

    // Tall weathered roadside steel-truss billboard flanking the sunrise valley approach (ref-hud-motel-ping.jpg)
    const billX = -15.5;
    const billZ = -12.0;
    const billYaw = 0.42;
    const billY = sampleTerrainHeightAnalytical(billX, billZ, "neon-motel");
    const billPole = CreateCylinder(
      "op3-billboard-pole",
      { height: 10.2, diameter: 0.48, tessellation: 8 },
      this.scene,
    );
    billPole.position.set(billX, billY + 5.1, billZ);
    pylonParts.push(billPole);

    const billBoard = CreateBox(
      "op3-billboard-panel",
      { width: 9.4, height: 4.3, depth: 0.38 },
      this.scene,
    );
    billBoard.position.set(billX, billY + 8.8, billZ);
    billBoard.rotation.y = billYaw;
    pylonParts.push(billBoard);

    const billCatwalk = CreateBox(
      "op3-billboard-catwalk",
      { width: 9.6, height: 0.14, depth: 1.1 },
      this.scene,
    );
    billCatwalk.position.set(
      billX - Math.sin(billYaw) * 0.6,
      billY + 6.55,
      billZ - Math.cos(billYaw) * 0.6,
    );
    billCatwalk.rotation.y = billYaw;
    pylonParts.push(billCatwalk);

    this.mergeStaticGroup("op3-motel-sign-pylon", pylonParts, pylonSteelMat, {
      parent: op3Root,
      castShadows: true,
      shadowCenter: { x: 11.5, z: 24.5 },
    });

    // Dedicated weathered 1970s roadside billboard poster face (+1 draw call)
    const billboardTex = canTex ? generateRoadsideBillboardTexture(this.scene) : null;
    if (billboardTex) {
      this.ownedTextures.push(billboardTex);
    }
    const billboardFaceMat = this.makeLitMat("op3-billboard-face-mat", "#7A827E", {
      diffuseTexture: billboardTex,
      specular: 0.08,
      maxLights: 2,
    });
    const billboardFace = CreatePlane(
      "op3-billboard-face",
      { width: 9.0, height: 3.95 },
      this.scene,
    );
    billboardFace.parent = op3Root;
    billboardFace.position.set(
      billX - Math.sin(billYaw) * 0.22,
      billY + 8.8,
      billZ - Math.cos(billYaw) * 0.22,
    );
    billboardFace.rotation.y = billYaw;
    billboardFace.material = billboardFaceMat;
    freezeMesh(billboardFace);
    this.ownedMeshes.push(billboardFace);

    // Draw call 2 of Neon MOTEL sign: flickering cyan (#19C8FF) + red-orange (#FF4E2A) opaque neon face
    const motelNeonTex = canTex ? generateNeonMotelSignTexture(this.scene) : null;
    if (motelNeonTex) {
      this.ownedTextures.push(motelNeonTex);
    }
    const motelNeonMat = this.makeEmissiveMat("op3-motel-neon-mat", "#19C8FF", {
      emissiveTexture: motelNeonTex,
      backFaceCulling: false,
      freeze: false,
    });
    this.motelNeonMat = motelNeonMat;

    const neonFaces: Mesh[] = [];
    for (const faceSign of [-1, 1] as const) {
      const face = CreatePlane(
        `op3-motel-neon-face-${String(faceSign)}`,
        { width: 4.95, height: 2.45 },
        this.scene,
      );
      const offsetDist = 0.3 * faceSign;
      face.position.set(
        signX + Math.sin(signYaw) * offsetDist,
        signBaseY + signCabinetY,
        signZ + Math.cos(signYaw) * offsetDist,
      );
      face.rotation.y = faceSign < 0 ? signYaw : signYaw + Math.PI;
      neonFaces.push(face);
    }
    const mergedNeonFace = this.mergeStaticGroup("op3-motel-neon-face", neonFaces, motelNeonMat, {
      parent: op3Root,
    });
    if (mergedNeonFace) {
      this.includeInGlow(mergedNeonFace);
    }

    // 2. U-Shaped 1970s Roadside Motel Cabins, Second-Floor Balconies, Awnings & Portico (3 lean merged draw calls)
    const motelBldgParts: Mesh[] = [];
    const motelAwningParts: Mesh[] = [];
    const motelWinParts: Mesh[] = [];
    const motelBaseY = sampleTerrainHeightAnalytical(0, 36, "neon-motel");

    // West & East two-story motel room wings matching motel-wing-w/e colliders
    for (const side of [-1, 1] as const) {
      const wx = side * 20.5;
      const wing = CreateBox(
        `op3-motel-wing-${String(side)}`,
        { width: 7.0, height: 6.2, depth: 32.0 },
        this.scene,
      );
      wing.position.set(wx, motelBaseY + 3.1, 36.0);
      motelBldgParts.push(wing);

      // Second-floor recessed balcony walkway deck & wooden handrail bar
      const balconyDeck = CreateBox(
        `op3-motel-balcony-${String(side)}`,
        { width: 2.2, height: 0.2, depth: 32.2 },
        this.scene,
      );
      balconyDeck.position.set(wx - side * 4.5, motelBaseY + 3.15, 36.0);
      motelAwningParts.push(balconyDeck);

      const balconyRail = CreateBox(
        `op3-motel-rail-${String(side)}`,
        { width: 0.14, height: 0.96, depth: 32.2 },
        this.scene,
      );
      balconyRail.position.set(wx - side * 5.55, motelBaseY + 3.72, 36.0);
      motelAwningParts.push(balconyRail);

      // Slanted shingled upper roof eave overhang facing central courtyard
      const awning = CreateBox(
        `op3-motel-awning-${String(side)}`,
        { width: 3.1, height: 0.22, depth: 32.6 },
        this.scene,
      );
      awning.position.set(wx - side * 4.7, motelBaseY + 6.25, 36.0);
      awning.rotation.z = side * 0.22;
      motelAwningParts.push(awning);

      // Roof coping fascia
      const fascia = CreateBox(
        `op3-motel-fascia-${String(side)}`,
        { width: 7.8, height: 0.54, depth: 32.8 },
        this.scene,
      );
      fascia.position.set(wx, motelBaseY + 6.42, 36.0);
      motelAwningParts.push(fascia);

      // Courtyard walkway support posts, AC wall boxes & cabin room glowing transom windows
      for (let r = 0; r < 6; r += 1) {
        const rz = 23.0 + r * 5.2;
        const post = CreateCylinder(
          `op3-motel-post-${String(side)}-${String(r)}`,
          { height: 6.1, diameter: 0.18, tessellation: 6 },
          this.scene,
        );
        post.position.set(wx - side * 5.55, motelBaseY + 3.05, rz);
        motelAwningParts.push(post);

        const acUnit = CreateBox(
          `op3-motel-ac-${String(side)}-${String(r)}`,
          { width: 0.44, height: 0.38, depth: 0.62 },
          this.scene,
        );
        acUnit.position.set(wx - side * 3.62, motelBaseY + 1.15, rz + 1.1);
        motelAwningParts.push(acUnit);

        const win = CreateBox(
          `op3-motel-win-${String(side)}-${String(r)}`,
          { width: 0.14, height: 1.05, depth: 1.8 },
          this.scene,
        );
        win.position.set(wx - side * 3.54, motelBaseY + (r % 2 === 0 ? 1.9 : 4.6), rz);
        motelWinParts.push(win);
      }
    }

    // North Lobby wings matching motel-lobby-nw / motel-lobby-ne + central drive-through portico bridge
    for (const side of [-1, 1] as const) {
      const lx = side * 16.0;
      const lobby = CreateBox(
        `op3-motel-lobby-${String(side)}`,
        { width: 16.0, height: 6.8, depth: 6.0 },
        this.scene,
      );
      lobby.position.set(lx, motelBaseY + 3.4, 55.0);
      motelBldgParts.push(lobby);
    }
    const porticoBridge = CreateBox(
      "op3-motel-portico-roof",
      { width: 16.4, height: 1.4, depth: 6.2 },
      this.scene,
    );
    porticoBridge.position.set(0, motelBaseY + 6.1, 55.0);
    motelAwningParts.push(porticoBridge);

    // Glowing amber office strip + rooftop marquee trim over drive-through portico
    const porticoStrip = CreateBox(
      "op3-motel-portico-strip",
      { width: 14.0, height: 0.18, depth: 0.24 },
      this.scene,
    );
    porticoStrip.position.set(0, motelBaseY + 5.36, 52.0);
    motelWinParts.push(porticoStrip);

    const roofMarquee = CreateBox(
      "op3-motel-roof-marquee",
      { width: 10.5, height: 0.42, depth: 0.28 },
      this.scene,
    );
    roofMarquee.position.set(0, motelBaseY + 7.25, 52.2);
    motelWinParts.push(roofMarquee);

    this.op3MotelBuildingsMesh = this.mergeStaticGroup(
      "op3-motel-buildings",
      motelBldgParts,
      motelStuccoMat,
      {
        parent: op3Root,
        receiveShadows: true,
        castShadows: true,
        shadowCenter: { x: 0, z: 56 },
      },
    );
    this.op3MotelAwningsMesh = this.mergeStaticGroup(
      "op3-motel-awnings",
      motelAwningParts,
      motelAwningMat,
      {
        parent: op3Root,
      },
    );
    const mergedMotelWindows = this.mergeStaticGroup(
      "op3-motel-windows",
      motelWinParts,
      motelWindowMat,
      { parent: op3Root },
    );
    this.op3MotelWindowsMesh = mergedMotelWindows;
    if (mergedMotelWindows) {
      this.includeInGlow(mergedMotelWindows);
    }

    // 3. Controlled Golden Sunrise Disc & Atmospheric Corona (`op3-sunrise-sun-disc`, DEAD-CENTER ABOVE +Z HORIZON!)
    const sunriseDiscTex = this.createSunriseDiscTexture();
    const sunriseDiscMat = this.makeEmissiveMat("op3-sunrise-sun-mat", "#FFE8B8", {
      emissiveTexture: sunriseDiscTex,
      opacityTexture: sunriseDiscTex,
      alpha: 0.72,
      alphaMode: Constants.ALPHA_ADD,
      backFaceCulling: false,
      disableDepthWrite: true,
    });
    const sunriseDisc = CreatePlane("op3-sunrise-sun-disc", { width: 74, height: 74 }, this.scene);
    sunriseDisc.parent = op3Root;
    sunriseDisc.position.set(0, 26, 148);
    sunriseDisc.material = sunriseDiscMat;
    sunriseDisc.applyFog = false;
    sunriseDisc.alphaIndex = 10;
    freezeMesh(sunriseDisc);
    this.includeInGlow(sunriseDisc);
    this.ownedMeshes.push(sunriseDisc);

    // 3b. Subtle Golden Wet-Mud Specular Rut Glints along OP 03 Approach Road catching low sunrise (+1 draw call, OP 03 only!)
    const roadGlareTex = this.createSunriseRoadGlareTexture();
    const roadGlareMat = this.makeEmissiveMat("op3-sunrise-road-glare-mat", "#E8C078", {
      emissiveTexture: roadGlareTex,
      opacityTexture: roadGlareTex,
      alpha: 0.11,
      alphaMode: Constants.ALPHA_ADD,
      backFaceCulling: false,
      disableDepthWrite: true,
    });
    const roadGlareParts: Mesh[] = [];
    for (const [rx, rw, rz0, rz1, subZ] of [
      [-2.15, 2.2, -32, 48, 12],
      [2.15, 2.2, -32, 48, 12],
      [0.0, 2.8, -14, 42, 8],
    ] as const) {
      const strip = CreateGround(
        `op3-road-glare-strip-${String(rx)}`,
        { width: rw, height: rz1 - rz0, subdivisionsX: 1, subdivisionsY: subZ, updatable: false },
        this.scene,
      );
      const pos = strip.getVerticesData(VertexBuffer.PositionKind);
      if (pos) {
        const out = new Float32Array(pos.length);
        const midZ = (rz0 + rz1) * 0.5;
        for (let i = 0; i < pos.length; i += 3) {
          const lx = pos[i] ?? 0;
          const lz = pos[i + 2] ?? 0;
          const wz = midZ + lz;
          const meander = Math.sin(wz * 0.085 + rx) * 0.35;
          const wx = rx + lx + meander;
          const wy = sampleTerrainHeightAnalytical(wx, wz, "neon-motel") + 0.072;
          out[i] = wx;
          out[i + 1] = wy;
          out[i + 2] = wz;
        }
        strip.setVerticesData(VertexBuffer.PositionKind, out, false);
        strip.refreshBoundingInfo();
      }
      roadGlareParts.push(strip);
    }
    const mergedRoadGlare = this.mergeStaticGroup(
      "op3-sunrise-road-glare",
      roadGlareParts,
      roadGlareMat,
      { parent: op3Root },
    );
    if (mergedRoadGlare) {
      this.excludeFromGlow(mergedRoadGlare);
    }

    // 3c. Sculpted Glistening Wet-Mud Tire Ruts & Motel Parking Lot Puddles catching Golden Sunrise (+1 draw call, OP 03 only!)
    const op3PuddleMat = this.wetRutPuddleMat ?? this.puddleMat;
    if (op3PuddleMat) {
      const op3PuddleParts: Mesh[] = [];
      for (const [px, pz, pw, pd, pyaw] of [
        [-2.1, -26.0, 2.3, 8.2, 0.04],
        [2.1, -24.5, 2.3, 8.2, -0.04],
        [-2.2, -11.0, 2.5, 9.0, -0.05],
        [2.0, -9.5, 2.4, 8.6, 0.05],
        [-2.0, 4.5, 2.6, 9.2, 0.03],
        [2.2, 6.0, 2.4, 8.8, -0.04],
        [-1.9, 20.5, 2.8, 9.4, -0.03],
        [2.1, 22.0, 2.6, 9.0, 0.04],
        [-7.8, -4.5, 5.2, 3.8, 0.32],
        [7.4, 2.5, 5.4, 4.0, -0.28],
        [-8.6, 15.5, 5.8, 4.2, 0.22],
        [8.2, 24.0, 5.2, 3.8, -0.36],
        [0.4, 34.0, 6.4, 4.6, 0.14],
      ] as const) {
        const py = sampleTerrainHeightAnalytical(px, pz, "neon-motel") + 0.058;
        const puddle = CreateGround(
          `op3-wet-puddle-${String(px)}-${String(pz)}`,
          { width: pw, height: pd, subdivisions: 2, updatable: false },
          this.scene,
        );
        puddle.position.set(px, py, pz);
        puddle.rotation.y = pyaw;
        op3PuddleParts.push(puddle);
      }
      this.mergeStaticGroup("op3-motel-wet-puddles", op3PuddleParts, op3PuddleMat, {
        parent: op3Root,
      });
    }

    // 3d. Golden sunrise shafts behind the arch and motel
    this.buildLightShafts("op3-sunrise-god-rays", "motel-sunrise", "#FFC67A", 0.15, op3Root, [
      { x: -16, z: 50, width: 10.5, length: 30 },
      { x: -6, z: 64, width: 12.6, length: 34 },
      { x: 6, z: 70, width: 10.9, length: 34 },
      { x: 17, z: 58, width: 13.0, length: 30 },
    ]);

    // 4. OP 03 Pacific Northwest forest framing is now rendered via instanced SpeedTree `dead-pine` (.glb) conifers
    // in `buildPineMatrices()` (zero giant black procedural spider-stick geometry!).

    // 5. Dense Floating Backlit Ash Specks Silhouetted Against the Golden Sunrise (`ThinInstance` = 1 draw call, zero-alloc sync!)
    const ashMat = this.makeEmissiveMat("op3-ash-mote-mat", "#2A2422", {
      alpha: 0.68,
      backFaceCulling: false,
    });
    const ashProto = CreatePlane("op3-ash-motes", { width: 0.14, height: 0.08 }, this.scene);
    ashProto.parent = op3Root;
    ashProto.material = ashMat;
    ashProto.applyFog = false;
    ashProto.isPickable = false;
    this.ownedMeshes.push(ashProto);
    this.op3AshProto = ashProto;

    const ashCount = 260;
    const ashRng = createSeededRandom(43913);
    const ashBuf = new Float32Array(ashCount * 16);
    this.op3AshMatrices = ashBuf;
    for (let i = 0; i < ashCount; i += 1) {
      const bx = (ashRng() - 0.5) * 48;
      const bz = -28 + ashRng() * 102;
      const by = sampleTerrainHeightAnalytical(bx, bz, "neon-motel") + 0.9 + ashRng() * 12.5;
      const slot: Op3AshMoteSlot = {
        baseX: bx,
        baseY: by,
        baseZ: bz,
        speed: 0.45 + ashRng() * 0.72,
        driftFreq: 0.75 + ashRng() * 1.15,
        phase: ashRng() * Math.PI * 2,
        scale: 0.68 + ashRng() * 1.25,
        heightSpan: 8.5 + ashRng() * 6.0,
      };
      this.op3AshSlots.push(slot);
      this.ashScaleScratch.set(slot.scale, slot.scale, slot.scale);
      this.ashPosScratch.set(slot.baseX, slot.baseY, slot.baseZ);
      Quaternion.FromEulerAnglesToRef(0, slot.phase, 0.35, this.ashQuatScratch);
      Matrix.ComposeToRef(
        this.ashScaleScratch,
        this.ashQuatScratch,
        this.ashPosScratch,
        this.ashMatScratch,
      );
      this.ashMatScratch.copyToArray(ashBuf, i * 16);
    }
    ashProto.isVisible = true;
    ashProto.thinInstanceSetBuffer("matrix", ashBuf, 16, false);
    ashProto.thinInstanceRefreshBoundingInfo(false);

    // 5b. Glowing Drifting Sunrise Ember Motes catching foreground golden-amber light around Motel & Goon (`ThinInstance` = 1 draw call!)
    const op3EmberTex = this.createSoftEmberTexture();
    const op3EmberMat = this.makeEmissiveMat("op3-ember-mote-mat", "#FFAA38", {
      emissiveTexture: op3EmberTex,
      opacityTexture: op3EmberTex,
      alpha: 0.92,
      alphaMode: Constants.ALPHA_ADD,
      backFaceCulling: false,
      disableDepthWrite: true,
    });
    const op3EmberProto = CreatePlane("op3-ember-motes", { width: 0.13, height: 0.13 }, this.scene);
    op3EmberProto.parent = op3Root;
    op3EmberProto.material = op3EmberMat;
    op3EmberProto.applyFog = false;
    op3EmberProto.isPickable = false;
    this.excludeFromGlow(op3EmberProto);
    this.ownedMeshes.push(op3EmberProto);
    this.op3EmberProto = op3EmberProto;

    const op3EmberCount = 128;
    const op3EmberRng = createSeededRandom(58217);
    const op3EmberBuf = new Float32Array(op3EmberCount * 16);
    this.op3EmberMatrices = op3EmberBuf;
    for (let i = 0; i < op3EmberCount; i += 1) {
      const bx = (op3EmberRng() - 0.5) * 34;
      const bz = -24 + op3EmberRng() * 88;
      const by = sampleTerrainHeightAnalytical(bx, bz, "neon-motel") + 0.6 + op3EmberRng() * 6.5;
      const slot: Op3AshMoteSlot = {
        baseX: bx,
        baseY: by,
        baseZ: bz,
        speed: 0.62 + op3EmberRng() * 0.85,
        driftFreq: 0.9 + op3EmberRng() * 1.25,
        phase: op3EmberRng() * Math.PI * 2,
        scale: 0.72 + op3EmberRng() * 1.1,
        heightSpan: 6.5 + op3EmberRng() * 5.0,
      };
      this.op3EmberSlots.push(slot);
      this.ashScaleScratch.set(slot.scale, slot.scale, slot.scale);
      this.ashPosScratch.set(slot.baseX, slot.baseY, slot.baseZ);
      Quaternion.FromEulerAnglesToRef(0, slot.phase, 0, this.ashQuatScratch);
      Matrix.ComposeToRef(
        this.ashScaleScratch,
        this.ashQuatScratch,
        this.ashPosScratch,
        this.ashMatScratch,
      );
      this.ashMatScratch.copyToArray(op3EmberBuf, i * 16);
    }
    op3EmberProto.isVisible = true;
    op3EmberProto.thinInstanceSetBuffer("matrix", op3EmberBuf, 16, false);
    op3EmberProto.thinInstanceRefreshBoundingInfo(false);
  }

  /** Worn stone plaza in front of the church. Its ragged rim fades out over the mud, so it has no edge. */
  private buildChurchForecourt(parent: TransformNode, topY: number): void {
    const { width, depth, centerZ } = CHURCH_FORECOURT;
    const plaza = CreateGround(
      "op2-church-forecourt-apron",
      { width, height: depth, subdivisionsX: 50, subdivisionsY: 54, updatable: false },
      this.scene,
    );
    const positions = plaza.getVerticesData(VertexBuffer.PositionKind);
    if (positions) {
      const moved = new Float32Array(positions);
      const colors = new Float32Array((moved.length / 3) * 4);
      const normals = new Float32Array(moved.length);
      const nrm = { x: 0, y: 1, z: 0 };
      for (let i = 0, c = 0; i < moved.length; i += 3, c += 4) {
        const x = moved[i] ?? 0;
        const z = moved[i + 2] ?? 0;
        const rim = Math.min(width * 0.5 - Math.abs(x), depth * 0.5 - Math.abs(z));
        const ragged =
          Math.sin(x * 0.9 + z * 0.35) * 0.55 +
          Math.sin(z * 1.3 - x * 0.6) * 0.45 +
          Math.sin(x * 2.7 + z * 2.1) * 0.3;
        const sound = Math.min(1, Math.max(0, (rim - 1.7 + ragged) / 2.4));
        const ground = sampleTerrainHeightAnalytical(x, z + centerZ, "church-damned");
        const settle = sound * sound * (3 - 2 * sound);
        moved[i + 1] = Math.max(ground + 0.06, ground + (topY - ground) * settle);
        this.sampleBiomeNormal(x, z + centerZ, "church-damned", nrm);
        normals[i] = nrm.x * (1 - sound);
        normals[i + 1] = nrm.y;
        normals[i + 2] = nrm.z * (1 - sound);
        // Mud-stained rim, cleaner stone in the middle
        const stain = 0.42 + settle * 0.58;
        colors[c] = stain;
        colors[c + 1] = stain * (0.93 + sound * 0.07);
        colors[c + 2] = stain * (0.84 + sound * 0.16);
        colors[c + 3] = Math.min(1, sound * 1.7);
      }
      plaza.setVerticesData(VertexBuffer.PositionKind, moved, false);
      plaza.setVerticesData(VertexBuffer.NormalKind, normals, false);
      plaza.setVerticesData(VertexBuffer.ColorKind, colors, false);
      plaza.refreshBoundingInfo();
    }
    // Neutral stone and no emissive: the dam's green glow used to fill this plaza's shadows
    const plazaMat = this.makeLitMat("op2-church-forecourt-mat", "#8E8A80", {
      diffuseTexture: this.textures?.concreteDiffuse ?? null,
      textureTintHex: "#A8A294",
      specular: 0.05,
      specularPower: 12,
      maxLights: 3,
      freeze: false,
    });
    // Blended only for its rim: it still writes depth, and it draws before every decal that lies on it
    plazaMat.forceDepthWrite = true;
    plazaMat.freeze();
    plaza.material = plazaMat;
    plaza.hasVertexAlpha = true;
    plaza.alphaIndex = 0;
    plaza.parent = parent;
    plaza.position.set(0, 0, centerZ);
    plaza.isPickable = false;
    plaza.receiveShadows = true;
    this.ownedMeshes.push(plaza);
    freezeMesh(plaza);
  }

  /** Standing water for the bogs of OP 02 and OP 03, which used to slow the player on bare ground. */
  private buildDryLandBogs(parent: TransformNode, operationId: OperationId): void {
    if (!this.puddleMat) return;
    const pools: Mesh[] = [];
    for (const zone of createWorldLayoutForOperation(operationId).mudZones) {
      const pool = CreateDisc(`bog-pool-${zone.id}`, { radius: 1, tessellation: 28 }, this.scene);
      pool.rotation.x = Math.PI * 0.5;
      pool.scaling.set(zone.radiusX * 0.9, zone.radiusZ * 0.9, 1);
      pool.position.set(zone.x, mudZoneWaterLevel(zone.id), zone.z);
      pools.push(pool);
    }
    this.mergeStaticGroup(`bog-pools-${operationId}`, pools, this.puddleMat, { parent });
  }

  private getOrCreateVolumetricShaftTexture(): DynamicTexture | null {
    if (this.volumetricShaftTex) {
      return this.volumetricShaftTex;
    }
    this.volumetricShaftTex = this.createNaveShaftTexture();
    return this.volumetricShaftTex;
  }

  private createSunriseDiscTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 128;
    const tex = new DynamicTexture(
      "op3-tex-sunrise-disc",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    ctx.clearRect(0, 0, size, size);
    const half = size * 0.5;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    // Smooth circular solar bloom: incandescent #FFF8D8 core fading cleanly to rgba(248, 222, 126, 0) at radius 1.0
    grad.addColorStop(0.0, "rgba(255, 250, 226, 1.0)");
    grad.addColorStop(0.16, "rgba(255, 248, 216, 0.94)");
    grad.addColorStop(0.32, "rgba(252, 236, 166, 0.58)");
    grad.addColorStop(0.58, "rgba(248, 222, 126, 0.22)");
    grad.addColorStop(0.84, "rgba(248, 222, 126, 0.05)");
    grad.addColorStop(1.0, "rgba(248, 222, 126, 0.0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(half, half, half, 0, Math.PI * 2);
    ctx.fill();
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.hasAlpha = true;
    tex.anisotropicFilteringLevel = 1;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private createSunriseRoadGlareTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const width = 64;
    const height = 128;
    const tex = new DynamicTexture("op3-tex-road-glare", { width, height }, this.scene, true);
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, width, height);
    const data = img.data;
    for (let y = 0; y < height; y += 1) {
      const v = y / (height - 1);
      // Soft longitudinal puddle reflection breakup + tapered ends
      const endFade = Math.sin(v * Math.PI);
      const puddleWave =
        0.55 + 0.28 * Math.sin(v * Math.PI * 12) + 0.17 * Math.cos(v * Math.PI * 27 + 0.9);
      for (let x = 0; x < width; x += 1) {
        const nx = (x / (width - 1)) * 2 - 1;
        const across = Math.pow(Math.max(0, 1 - nx * nx), 2.0);
        const alpha = Math.max(0, Math.min(1, across * puddleWave * Math.pow(endFade, 0.55)));
        const glint = Math.pow(across, 3.0) * puddleWave;
        const idx = (y * width + x) * 4;
        data[idx] = 255;
        data[idx + 1] = Math.round(194 + glint * 52);
        data[idx + 2] = Math.round(112 + glint * 84);
        data[idx + 3] = Math.min(255, Math.max(0, Math.round(alpha * 255)));
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.hasAlpha = true;
    tex.anisotropicFilteringLevel = 1;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private createNaveShaftTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const width = 64;
    const height = 128;
    const tex = new DynamicTexture("op2-tex-nave-shaft", { width, height }, this.scene, true);
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, width, height);
    const data = img.data;
    for (let y = 0; y < height; y += 1) {
      const v = y / (height - 1);
      // Soft top fade-in and gentle bottom fade-out so light shafts dissolve naturally on courtyard stone
      const vertFade = Math.pow(Math.sin(v * Math.PI), 1.5) * (1 - v * 0.45);
      for (let x = 0; x < width; x += 1) {
        const nx = (x / (width - 1)) * 2 - 1;
        // Gaussian across the beam: it has no visible side edge
        const alpha = Math.exp(-5 * nx * nx) * (1 - nx * nx) * vertFade;
        const idx = (y * width + x) * 4;
        data[idx] = 250;
        data[idx + 1] = 240;
        data[idx + 2] = 205;
        data[idx + 3] = Math.min(255, Math.max(0, Math.round(alpha * 255)));
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.hasAlpha = true;
    tex.anisotropicFilteringLevel = 1;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private createGroundSeamAoTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const width = 32;
    const height = 64;
    const tex = new DynamicTexture(
      "toxic-tex-ground-seam-ao",
      { width, height },
      this.scene,
      false,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, width, height);
    const data = img.data;
    // DynamicTexture has invertY = true: canvas bottom (y = height - 1) maps to UV v = 0 (wall seam),
    // and canvas top (y = 0) maps to UV v = 1 (outer edge fading smoothly to 0.0).
    for (let y = 0; y < height; y += 1) {
      const uvV = 1 - y / (height - 1);
      const falloff = Math.pow(Math.max(0, 1 - uvV), 1.85);
      const a = Math.round(falloff * 0.68 * 255);
      for (let x = 0; x < width; x += 1) {
        const idx = (y * width + x) * 4;
        // Subtle organic grit modulation along the seam length
        const grit = 0.88 + 0.12 * Math.sin(x * 1.15 + y * 0.35);
        data[idx] = 10;
        data[idx + 1] = 12;
        data[idx + 2] = 15;
        data[idx + 3] = Math.min(255, Math.max(0, Math.round(a * grit)));
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.hasAlpha = true;
    tex.anisotropicFilteringLevel = 1;
    tex.update(false);
    this.ownedTextures.push(tex);
    return tex;
  }

  /**
   * Builds sunken 3D muddy wheel-rut channels, weathered OP 01 perimeter wall rubble mounds, Hub
   * exterior berms/curbs, and baked dark ground-seam / wall-base ambient occlusion skirts across
   * OP 01, OP 02, OP 03, and Outpost Hub.
   * Gameplay knows nothing about these meshes, so anything where people can walk stays ankle-high
   * (+0.01..+0.15m). The tall berms stand outside the Outpost walls only.
   */
  private buildSculptedTerrainReliefAndAoSkirts(): void {
    const aoTex = this.createGroundSeamAoTexture();
    const aoSkirtMat = this.makeEmissiveMat("toxic-ground-seam-ao-mat", "#090B0E", {
      alpha: 0.92,
      backFaceCulling: false,
      disableDepthWrite: true,
      freeze: false,
    });
    aoSkirtMat.alphaMode = Constants.ALPHA_COMBINE;
    aoSkirtMat.zOffset = -1.6;
    aoSkirtMat.maxSimultaneousLights = 0;
    if (aoTex) {
      aoSkirtMat.opacityTexture = aoTex;
    }
    aoSkirtMat.freeze();

    // Helper: creates a ground-hugging AO strip running along a wall segment (fades outward along normal)
    const makeAoFloorStrip = (
      name: string,
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      widthOut: number,
      normalSign: 1 | -1,
      biomeId: BiomeId,
      yBias = 0.042,
    ): Mesh => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.max(0.5, Math.hypot(dx, dz));
      const nx = (-dz / len) * normalSign;
      const nz = (dx / len) * normalSign;
      const segs = Math.max(2, Math.min(18, Math.ceil(len / 5.5)));
      const positions: number[] = [];
      const normals: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      for (let i = 0; i <= segs; i += 1) {
        const t = i / segs;
        const px = x0 + dx * t;
        const pz = z0 + dz * t;
        const ox = px + nx * widthOut;
        const oz = pz + nz * widthOut;
        const py = sampleTerrainHeightAnalytical(px, pz, biomeId) + yBias;
        const oy = sampleTerrainHeightAnalytical(ox, oz, biomeId) + yBias;
        positions.push(px, py, pz, ox, oy, oz);
        normals.push(0, 1, 0, 0, 1, 0);
        uvs.push(t * len * 0.25, 0, t * len * 0.25, 1);
        if (i < segs) {
          const base = i * 2;
          indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
        }
      }
      const mesh = new Mesh(name, this.scene);
      const vd = new VertexData();
      vd.positions = positions;
      vd.normals = normals;
      vd.uvs = uvs;
      vd.indices = indices;
      vd.applyToMesh(mesh, false);
      return mesh;
    };

    // Helper: creates a vertical wall-base AO skirt rising up from the floor seam
    const makeAoWallStrip = (
      name: string,
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      heightUp: number,
      normalOffset: number,
      normalSign: 1 | -1,
      biomeId: BiomeId,
    ): Mesh => {
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.max(0.5, Math.hypot(dx, dz));
      const nx = (-dz / len) * normalSign;
      const nz = (dx / len) * normalSign;
      const segs = Math.max(2, Math.min(18, Math.ceil(len / 5.5)));
      const positions: number[] = [];
      const normals: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      for (let i = 0; i <= segs; i += 1) {
        const t = i / segs;
        const px = x0 + dx * t + nx * normalOffset;
        const pz = z0 + dz * t + nz * normalOffset;
        const py = sampleTerrainHeightAnalytical(px, pz, biomeId) - 0.04;
        positions.push(px, py, pz, px, py + heightUp, pz);
        normals.push(nx, 0, nz, nx, 0, nz);
        uvs.push(t * len * 0.25, 0, t * len * 0.25, 1);
        if (i < segs) {
          const base = i * 2;
          indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
        }
      }
      const mesh = new Mesh(name, this.scene);
      const vd = new VertexData();
      vd.positions = positions;
      vd.normals = normals;
      vd.uvs = uvs;
      vd.indices = indices;
      vd.applyToMesh(mesh, false);
      return mesh;
    };

    // Helper: sculpted vertex-displaced embankment berm ribbon (only where nobody can walk)
    const makeSculptedBermRibbon = (
      name: string,
      biomeId: BiomeId,
      zStart: number,
      zEnd: number,
      side: -1 | 1,
      innerDist: number,
      outerDist: number,
      peakHeight: number,
      subX: number,
      subZ: number,
      seed: number,
      tintBase: readonly [number, number, number],
      tintCrest: readonly [number, number, number],
    ): Mesh => {
      const width = outerDist - innerDist;
      const length = zEnd - zStart;
      const midZ = (zStart + zEnd) * 0.5;
      const mesh = CreateGround(
        name,
        { width, height: length, subdivisionsX: subX, subdivisionsY: subZ, updatable: false },
        this.scene,
      );
      const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
      const uvs = mesh.getVerticesData(VertexBuffer.UVKind);
      const indices = mesh.getIndices();
      if (pos && indices) {
        const out = new Float32Array(pos.length);
        const colors = new Float32Array((pos.length / 3) * 4);
        const tiledUvs = uvs ? new Float32Array(uvs.length) : null;
        for (let i = 0; i < pos.length; i += 3) {
          const lx = pos[i] ?? 0;
          const lz = pos[i + 2] ?? 0;
          const wz = midZ + lz;
          // u across berm width: 0 at inner road shoulder, 1 at outer ridge edge
          const uRaw = lx / width + 0.5;
          const u = side > 0 ? uRaw : 1 - uRaw;
          const distFromCenter = innerDist + u * width;
          const wx = side * distFromCenter;
          const baseY = sampleTerrainHeightAnalytical(wx, wz, biomeId);

          // Smooth bell-shaped embankment profile: buried -0.14m at road edge, crests around u=0.58, tucks back at u=1
          const riseProfile = Math.sin(Math.pow(Math.max(0, Math.min(1, u)), 0.78) * Math.PI);
          const zFade =
            smoothstepRange(zStart, zStart + 4.5, wz) * (1 - smoothstepRange(zEnd - 4.5, zEnd, wz));
          const n1 = Math.sin(wz * 0.24 + seed * 1.3 + u * 4.2);
          const n2 = Math.cos(wz * 0.53 - seed * 2.1 + u * 7.8);
          const n3 = Math.sin(wz * 0.11 + side * 1.7);
          const crag = Math.sin(wx * 1.35 + wz * 1.15 + seed) * 0.14 * riseProfile;
          const undulation = 0.62 + 0.26 * n1 + 0.14 * n2 + 0.14 * n3;
          const shoulderTuck =
            u < 0.08 ? -0.16 * (1 - u / 0.08) : u > 0.92 ? -0.22 * ((u - 0.92) / 0.08) : 0;
          const h = Math.max(
            -0.18,
            riseProfile * peakHeight * undulation * zFade + crag + shoulderTuck,
          );

          out[i] = wx;
          out[i + 1] = baseY + h;
          out[i + 2] = wz;

          // World-space planar UVs matching toxic-valley-ground (224x224 with uScale=28 -> crisp 8m/tile PBR detail!)
          if (tiledUvs) {
            const ui = (i / 3) * 2;
            tiledUvs[ui] = wx / 224 + 0.5;
            tiledUvs[ui + 1] = wz / 224 + 0.5;
          }

          const ci = (i / 3) * 4;
          const crestT = Math.max(0, Math.min(1, h / Math.max(0.25, peakHeight)));
          // Darken road-to-berm ditch seam (u < 0.22) for baked crevice AO
          const seamAo = u < 0.22 ? 0.56 + 0.44 * (u / 0.22) : 1.0;
          colors[ci] = (tintBase[0] + (tintCrest[0] - tintBase[0]) * crestT) * seamAo;
          colors[ci + 1] = (tintBase[1] + (tintCrest[1] - tintBase[1]) * crestT) * seamAo;
          colors[ci + 2] = (tintBase[2] + (tintCrest[2] - tintBase[2]) * crestT) * seamAo;
          colors[ci + 3] = 1;
        }
        const normals = new Float32Array(out.length);
        VertexData.ComputeNormals(out, indices, normals);
        mesh.setVerticesData(VertexBuffer.PositionKind, out, false);
        mesh.setVerticesData(VertexBuffer.NormalKind, normals, false);
        mesh.setVerticesData(VertexBuffer.ColorKind, colors, false);
        if (tiledUvs) {
          mesh.setVerticesData(VertexBuffer.UVKind, tiledUvs, false);
        }
        mesh.refreshBoundingInfo();
      }
      return mesh;
    };

    // Helper: sculpted 3D muddy wheel-rut channel corridor (subtle +0.01..+0.15m ridges + displaced normals!)
    const makeSculptedMudRutsMesh = (
      name: string,
      biomeId: BiomeId,
      zStart: number,
      zEnd: number,
      width: number,
      subX: number,
      subZ: number,
      seed: number,
    ): Mesh => {
      const length = zEnd - zStart;
      const midZ = (zStart + zEnd) * 0.5;
      const mesh = CreateGround(
        name,
        { width, height: length, subdivisionsX: subX, subdivisionsY: subZ, updatable: false },
        this.scene,
      );
      const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
      const uvs = mesh.getVerticesData(VertexBuffer.UVKind);
      const indices = mesh.getIndices();
      if (pos && indices) {
        const out = new Float32Array(pos.length);
        const colors = new Float32Array((pos.length / 3) * 4);
        const halfW = width * 0.5;
        const tiledUvs = uvs ? new Float32Array(uvs.length) : null;
        for (let i = 0; i < pos.length; i += 3) {
          const lx = pos[i] ?? 0;
          const lz = pos[i + 2] ?? 0;
          const wz = midZ + lz;
          const wx = lx;
          const baseY = sampleTerrainHeightAnalytical(wx, wz, biomeId);

          const edgeXFade = Math.max(0, 1 - Math.pow(Math.abs(lx) / Math.max(0.1, halfW), 2.2));
          const edgeZFade =
            smoothstepRange(zStart, zStart + 4.0, wz) * (1 - smoothstepRange(zEnd - 4.0, zEnd, wz));
          const envelope = edgeXFade * edgeZFade;

          // Twin left/right vehicle wheel tracks meandering organically along Z
          const trackShiftL = Math.sin(wz * 0.085 + seed) * 0.42;
          const trackShiftR = Math.cos(wz * 0.072 - seed * 0.7) * 0.36;
          const tracks = [
            -3.35 + trackShiftL,
            -1.45 + trackShiftL,
            1.45 + trackShiftR,
            3.35 + trackShiftR,
          ];
          let minTrackDist = 99;
          for (let tIdx = 0; tIdx < tracks.length; tIdx += 1) {
            const d = Math.abs(wx - (tracks[tIdx] ?? 0));
            if (d < minTrackDist) minTrackDist = d;
          }
          // Sunken glossy wheel trough (d < 0.44m) flanked by churned wet-mud ridge rims (d ~ 0.65..1.15m)
          const trough = Math.exp(-Math.pow(minTrackDist / 0.46, 2));
          const rim = Math.exp(-Math.pow((minTrackDist - 0.86) / 0.48, 2));
          const mudNoise =
            Math.sin(wx * 1.9 + wz * 0.95 + seed) * 0.025 + Math.cos(wx * 3.4 - wz * 1.65) * 0.016;
          const baseLift = biomeId === "sludge-valley" ? 0.078 : 0.045;
          const rutHeight = (baseLift + rim * 0.115 - trough * 0.036 + mudNoise) * envelope;
          const edgeTuck = envelope < 0.08 ? -0.055 * (1 - envelope / 0.08) : 0;

          out[i] = wx;
          out[i + 1] = baseY + rutHeight + edgeTuck;
          out[i + 2] = wz;

          // World-space planar UVs matching toxic-valley-ground (224x224 with uScale=28 -> crisp muddy soil grain!)
          if (tiledUvs) {
            const ui = (i / 3) * 2;
            tiledUvs[ui] = wx / 224 + 0.5;
            tiledUvs[ui + 1] = wz / 224 + 0.5;
          }

          // Deep wet dark-chocolate mud inside sunken troughs, warmer damp earth on raised ridges
          const ci = (i / 3) * 4;
          const shade = 0.74 + rim * 0.24 - trough * 0.36;
          colors[ci] = Math.max(0.24, Math.min(1, shade * 0.98));
          colors[ci + 1] = Math.max(0.24, Math.min(1, shade * 0.94));
          colors[ci + 2] = Math.max(0.24, Math.min(1, shade * 0.9));
          colors[ci + 3] = 1;
        }
        const normals = new Float32Array(out.length);
        VertexData.ComputeNormals(out, indices, normals);
        mesh.setVerticesData(VertexBuffer.PositionKind, out, false);
        mesh.setVerticesData(VertexBuffer.NormalKind, normals, false);
        mesh.setVerticesData(VertexBuffer.ColorKind, colors, false);
        if (tiledUvs) {
          mesh.setVerticesData(VertexBuffer.UVKind, tiledUvs, false);
        }
        mesh.refreshBoundingInfo();
      }
      return mesh;
    };

    // Shared PBR earth/mud berm materials (frozen, 0 extra textures — reuses existing compiled terrain/mud PBR maps!)
    const mossyBermMat = this.makePbrSurfaceMat("toxic-sculpted-berm-moss-mat", "#7E8E72", {
      albedoTexture: this.textures?.terrainDiffuse ?? null,
      bumpTexture: this.textures?.terrainBump ?? null,
      bumpLevel: 0.95,
      roughness: 0.78,
      metallic: 0.0,
      environmentIntensity: 0.42,
      maxLights: 3,
      freeze: true,
    });
    const wetMudRutMat = this.makePbrSurfaceMat("toxic-sculpted-mud-rut-mat", "#5A5046", {
      albedoTexture: this.textures?.terrainDiffuse ?? null,
      bumpTexture: this.textures?.terrainBump ?? null,
      bumpLevel: 1.35,
      roughness: 0.54,
      metallic: 0.0,
      environmentIntensity: 0.36,
      maxLights: 4,
      freeze: true,
    });
    const rubbleConcreteMat = this.makePbrSurfaceMat("toxic-sculpted-rubble-mat", "#7E8284", {
      albedoTexture: this.textures?.concreteDiffuse ?? null,
      bumpTexture: this.textures?.concreteBump ?? null,
      bumpLevel: 0.88,
      roughness: 0.84,
      metallic: 0.0,
      environmentIntensity: 0.38,
      maxLights: 3,
      freeze: true,
    });

    // =========================================================================
    // 1. OP 02 (Church of the Damned): Ground-Seam AO Skirts
    // =========================================================================
    if (this.op2DaylightRoot) {
      // OP 02 Baked Ground-Seam AO Skirts around Church base, cloister walls & forecourt curb
      const op2AoParts: Mesh[] = [
        makeAoFloorStrip("op2-ao-cloister-w", -22.2, 38, -22.2, 62, 2.2, -1, "church-damned"),
        makeAoFloorStrip("op2-ao-cloister-e", 22.2, 38, 22.2, 62, 2.2, 1, "church-damned"),
        makeAoWallStrip(
          "op2-ao-cloister-w-up",
          -22.2,
          38,
          -22.2,
          62,
          1.15,
          0.06,
          -1,
          "church-damned",
        ),
        makeAoWallStrip("op2-ao-cloister-e-up", 22.2, 38, 22.2, 62, 1.15, 0.06, 1, "church-damned"),
      ];
      this.mergeStaticGroup("op2-ground-seam-ao", op2AoParts, aoSkirtMat, {
        parent: this.op2DaylightRoot,
      });
    }

    // =========================================================================
    // 2. OP 03 (Neon Motel Cataclysm): Sculpted 3D Muddy Wheel-Rut Channels + Motel Curbs + AO
    // =========================================================================
    if (this.op3MotelRoot) {
      const op3Ruts = makeSculptedMudRutsMesh(
        "op3-sculpted-mud-ruts",
        "neon-motel",
        -38,
        48,
        16.4,
        24,
        44,
        5.3,
      );
      this.mergeStaticGroup("op3-sculpted-mud-ruts", [op3Ruts], wetMudRutMat, {
        parent: this.op3MotelRoot,
        receiveShadows: true,
      });

      // Broken weathered concrete parking curb stops framing Motel courtyard flanks (grounds motel wings & Ambulance!)
      const op3CurbParts: Mesh[] = [];
      const curbRng = createSeededRandom(82411);
      for (const side of [-1, 1] as const) {
        for (let z = 21; z <= 49; z += 4.2) {
          const cx = side * 14.35 + (curbRng() - 0.5) * 0.14;
          const cy = sampleTerrainHeightAnalytical(cx, z, "neon-motel");
          const curb = CreateBox(
            `op3-parking-curb-${String(side)}-${String(z)}`,
            { width: 0.42, height: 0.26, depth: 3.1 + curbRng() * 0.6 },
            this.scene,
          );
          curb.position.set(cx, cy + 0.08, z);
          curb.rotation.set(
            (curbRng() - 0.5) * 0.05,
            (curbRng() - 0.5) * 0.07,
            (curbRng() - 0.5) * 0.06,
          );
          applyMeshVertexColorGradient(curb, 0.42, 0.42, 0.44, 0.88, 0.86, 0.84);
          op3CurbParts.push(curb);
        }
      }
      this.mergeStaticGroup("op3-motel-parking-curbs", op3CurbParts, rubbleConcreteMat, {
        parent: this.op3MotelRoot,
        receiveShadows: true,
      });

      // OP 03 Baked Ground-Seam AO Skirts along Motel West/East wings & North Lobby base
      const op3AoParts: Mesh[] = [
        makeAoFloorStrip("op3-ao-motel-w", -16.8, 20, -16.8, 52, 2.5, -1, "neon-motel"),
        makeAoFloorStrip("op3-ao-motel-e", 16.8, 20, 16.8, 52, 2.5, 1, "neon-motel"),
        makeAoFloorStrip("op3-ao-motel-nw", -24.0, 52.0, -8.0, 52.0, 2.4, -1, "neon-motel"),
        makeAoFloorStrip("op3-ao-motel-ne", 8.0, 52.0, 24.0, 52.0, 2.4, -1, "neon-motel"),
        makeAoWallStrip("op3-ao-motel-w-up", -16.8, 20, -16.8, 52, 1.05, 0.08, -1, "neon-motel"),
        makeAoWallStrip("op3-ao-motel-e-up", 16.8, 20, 16.8, 52, 1.05, 0.08, 1, "neon-motel"),
      ];
      this.mergeStaticGroup("op3-ground-seam-ao", op3AoParts, aoSkirtMat, {
        parent: this.op3MotelRoot,
      });
    }

    // =========================================================================
    // 3. OP 01 (Sludge Valley Swamp): Wall-Base Earthen Mounds, Concrete Rubble Slabs, Mud Ruts & Wall AO
    // =========================================================================
    const op1Ruts = makeSculptedMudRutsMesh(
      "op1-sculpted-mud-ruts",
      "sludge-valley",
      -42,
      8.5,
      11.6,
      18,
      28,
      2.1,
    );
    const mergedOp1Ruts = this.mergeStaticGroup("op1-sculpted-mud-ruts", [op1Ruts], wetMudRutMat, {
      receiveShadows: true,
    });
    if (mergedOp1Ruts) {
      this.op1OnlyNodes.push(mergedOp1Ruts);
    }

    // Sculpted earthen mounds piled irregularly against OP 01 concrete perimeter wall faces (breaks flat floor-wall seam!)
    const op1WallMoundParts: Mesh[] = [];
    const op1RubbleParts: Mesh[] = [];
    const op1Rng = createSeededRandom(91237);
    const wallSideSpans: readonly (readonly [number, number])[] = [
      [-48, -10.4],
      [10.4, 48],
    ];
    for (const [xStart, xEnd] of wallSideSpans) {
      const spanW = xEnd - xStart;
      const midX = (xStart + xEnd) * 0.5;
      const mound = CreateGround(
        `op1-wall-mound-${String(Math.round(midX))}`,
        { width: spanW, height: 5.2, subdivisionsX: 20, subdivisionsY: 5, updatable: false },
        this.scene,
      );
      const pos = mound.getVerticesData(VertexBuffer.PositionKind);
      const uvs = mound.getVerticesData(VertexBuffer.UVKind);
      const indices = mound.getIndices();
      if (pos && indices) {
        const out = new Float32Array(pos.length);
        const colors = new Float32Array((pos.length / 3) * 4);
        const tiledUvs = uvs ? new Float32Array(uvs.length) : null;
        for (let i = 0; i < pos.length; i += 3) {
          const lx = pos[i] ?? 0;
          const lz = pos[i + 2] ?? 0;
          const wx = midX + lx;
          // lz runs from -2.6 (south ground) to +2.6 (piled high right against wall face at z=10.8)
          const wz = 8.4 + lz;
          const baseY = sampleTerrainHeightAnalytical(wx, wz, "sludge-valley");
          const vWall = Math.max(0, Math.min(1, (lz + 2.6) / 5.2));
          const xFade =
            smoothstepRange(xStart, xStart + 2.8, wx) * (1 - smoothstepRange(xEnd - 2.8, xEnd, wx));
          const moundWave =
            0.55 + 0.35 * Math.sin(wx * 0.32 + 1.2) + 0.22 * Math.cos(wx * 0.71 - 0.8);
          // Steep, so the pile only rises in the last metre, where the wall keeps people out
          const peakH = Math.pow(vWall, 7) * 1.55 * moundWave * xFade;
          const edgeTuck = vWall < 0.14 ? -0.14 * (1 - vWall / 0.14) : 0;
          out[i] = wx;
          out[i + 1] = baseY + peakH + edgeTuck;
          out[i + 2] = wz;

          if (tiledUvs) {
            const ui = (i / 3) * 2;
            tiledUvs[ui] = wx / 224 + 0.5;
            tiledUvs[ui + 1] = wz / 224 + 0.5;
          }

          const ci = (i / 3) * 4;
          // Deep damp mud-earth darkening right at the wall seam & base
          const aoShade = 0.42 + 0.34 * (1 - vWall * 0.55);
          colors[ci] = aoShade * 0.88;
          colors[ci + 1] = aoShade * 0.94;
          colors[ci + 2] = aoShade * 0.84;
          colors[ci + 3] = 1;
        }
        const normals = new Float32Array(out.length);
        VertexData.ComputeNormals(out, indices, normals);
        mound.setVerticesData(VertexBuffer.PositionKind, out, false);
        mound.setVerticesData(VertexBuffer.NormalKind, normals, false);
        mound.setVerticesData(VertexBuffer.ColorKind, colors, false);
        if (tiledUvs) {
          mound.setVerticesData(VertexBuffer.UVKind, tiledUvs, false);
        }
        mound.refreshBoundingInfo();
      }
      op1WallMoundParts.push(mound);

      // Tumbled broken concrete rubble slabs leaning against the wall foot
      for (let rx = xStart + 2.5; rx <= xEnd - 2.5; rx += 5.4) {
        const rz = 9.4 + (op1Rng() - 0.5) * 1.25;
        const ry = sampleTerrainHeightAnalytical(rx, rz, "sludge-valley");
        const slab = CreateBox(
          `op1-wall-rubble-${String(Math.round(rx))}`,
          {
            width: 1.05 + op1Rng() * 1.15,
            height: 0.34 + op1Rng() * 0.38,
            depth: 0.85 + op1Rng() * 0.72,
          },
          this.scene,
        );
        slab.position.set(rx, ry + 0.18 + op1Rng() * 0.25, rz);
        slab.rotation.set(
          0.18 + (op1Rng() - 0.5) * 0.42,
          op1Rng() * Math.PI,
          (op1Rng() - 0.5) * 0.35,
        );
        applyMeshVertexColorGradient(slab, 0.34, 0.38, 0.38, 0.82, 0.85, 0.84);
        op1RubbleParts.push(slab);
      }
    }
    const mergedOp1Mounds = this.mergeStaticGroup(
      "op1-wall-base-berms",
      op1WallMoundParts,
      mossyBermMat,
      { receiveShadows: true },
    );
    if (mergedOp1Mounds) {
      this.op1OnlyNodes.push(mergedOp1Mounds);
    }
    const mergedOp1Rubble = this.mergeStaticGroup(
      "op1-wall-rubble-slabs",
      op1RubbleParts,
      rubbleConcreteMat,
      { receiveShadows: true },
    );
    if (mergedOp1Rubble) {
      this.op1OnlyNodes.push(mergedOp1Rubble);
    }

    // OP 01 Baked Ground-Seam AO Skirts hugging perimeter walls & Blast Gate footings
    const op1AoParts: Mesh[] = [
      makeAoFloorStrip("op1-ao-wall-w-s", -52, 10.5, -9.2, 10.5, 2.8, -1, "sludge-valley"),
      makeAoFloorStrip("op1-ao-wall-e-s", 9.2, 10.5, 52, 10.5, 2.8, -1, "sludge-valley"),
      makeAoWallStrip("op1-ao-wall-w-up", -52, 10.55, -9.2, 10.55, 1.35, 0.08, -1, "sludge-valley"),
      makeAoWallStrip("op1-ao-wall-e-up", 9.2, 10.55, 52, 10.55, 1.35, 0.08, -1, "sludge-valley"),
    ];
    const mergedOp1Ao = this.mergeStaticGroup("op1-ground-seam-ao", op1AoParts, aoSkirtMat);
    if (mergedOp1Ao) {
      this.op1OnlyNodes.push(mergedOp1Ao);
    }

    // =========================================================================
    // 4. Outpost Hub: Exterior Rocky/Earthen Berms + Tarmac Curbs + Wall-Base AO Skirts
    // =========================================================================
    const hubBermParts: Mesh[] = [
      makeSculptedBermRibbon(
        "hub-ext-berm-w",
        "sludge-valley",
        -88,
        -46,
        -1,
        24.2,
        36.0,
        2.35,
        6,
        16,
        103.4,
        [0.44, 0.4, 0.36],
        [0.72, 0.68, 0.58],
      ),
      makeSculptedBermRibbon(
        "hub-ext-berm-e",
        "sludge-valley",
        -88,
        -46,
        1,
        21.6,
        34.0,
        2.25,
        6,
        16,
        117.9,
        [0.44, 0.4, 0.36],
        [0.72, 0.68, 0.58],
      ),
    ];
    this.mergeStaticGroup("hub-exterior-berms", hubBermParts, mossyBermMat, {
      receiveShadows: true,
    });

    // Hub Perimeter Concrete Curbs & Ground-Seam AO Skirts grounding Barracks & 360° perimeter walls
    const hubCurbParts: Mesh[] = [];
    const hubY = sampleTerrainHeight(-2, -66);
    for (const [cx, cz, cw, cd] of [
      [-14.2, -48.95, 19.6, 0.52],
      [12.2, -48.95, 16.4, 0.52],
      [-23.9, -66.8, 0.52, 35.6],
      [20.2, -55.0, 0.52, 12.0],
      [-2.0, -84.6, 44.2, 0.52],
      [11.8, -71.5, 0.36, 15.8],
    ] as const) {
      const curb = CreateBox(
        `hub-tarmac-curb-${String(cx)}-${String(cz)}`,
        { width: cw, height: 0.24, depth: cd },
        this.scene,
      );
      curb.position.set(cx, hubY + 0.08, cz);
      applyMeshVertexColorGradient(curb, 0.46, 0.44, 0.42, 0.9, 0.88, 0.84);
      hubCurbParts.push(curb);
    }
    this.mergeStaticGroup("hub-perimeter-curbs", hubCurbParts, rubbleConcreteMat, {
      receiveShadows: true,
    });

    const hubAoParts: Mesh[] = [
      makeAoFloorStrip(
        "hub-ao-north-w",
        -24.0,
        -49.1,
        -6.2,
        -49.1,
        2.1,
        -1,
        "sludge-valley",
        0.052,
      ),
      makeAoFloorStrip("hub-ao-north-e", 4.2, -49.1, 20.5, -49.1, 2.1, -1, "sludge-valley", 0.052),
      makeAoFloorStrip("hub-ao-west", -23.8, -84.5, -23.8, -49.1, 2.1, -1, "sludge-valley", 0.052),
      makeAoFloorStrip("hub-ao-east", 20.2, -62.0, 20.2, -49.1, 2.1, 1, "sludge-valley", 0.052),
      makeAoFloorStrip(
        "hub-ao-barracks-front",
        11.9,
        -79.0,
        11.9,
        -64.0,
        2.2,
        1,
        "sludge-valley",
        0.052,
      ),
      makeAoFloorStrip("hub-ao-south", -24.0, -84.5, 20.5, -84.5, 2.0, 1, "sludge-valley", 0.052),
    ];
    this.mergeStaticGroup("hub-ground-seam-ao", hubAoParts, aoSkirtMat);
  }

  /**
   * Creates biome-gated TransformNode anchors for exterior `mil-crate-cluster.glb` tactical clutter
   * across OP 01 Swamp perimeter, OP 02 Church highway/pad, and OP 03 Motel lot.
   */
  private buildExteriorMilCrateAnchors(): void {
    const op1CratesRoot = new TransformNode("op1-mil-crates-root", this.scene);
    op1CratesRoot.parent = this.worldRoot;
    freezeNode(op1CratesRoot);
    this.ownedNodes.push(op1CratesRoot);
    this.op1OnlyNodes.push(op1CratesRoot);

    for (let i = 0; i < EXTERIOR_MIL_CRATE_PLACEMENTS.length; i += 1) {
      const spec = EXTERIOR_MIL_CRATE_PLACEMENTS[i];
      if (!spec) continue;
      const [biomeId, x, z, yaw, sc] = spec;
      const parent =
        biomeId === "church-damned"
          ? (this.op2DaylightRoot ?? this.worldRoot)
          : biomeId === "neon-motel"
            ? (this.op3MotelRoot ?? this.worldRoot)
            : op1CratesRoot;
      const y = this.sampleBiomeHeight(x, z, biomeId);
      const root = new TransformNode(`ext-mil-crate-root-${biomeId}-${String(i)}`, this.scene);
      root.parent = parent;
      root.position.set(x, y - 0.03, z);
      root.rotation.y = yaw;
      root.scaling.set(sc, sc, sc);
      freezeNode(root);
      this.ownedNodes.push(root);
      this.exteriorMilCrateEntries.push({ root, biomeId, x, z });
    }
  }

  /**
   * Wires set-dressing .glb props (`wrecked-car` and `sandbag-bunker`) with crisp procedural
   * fallbacks, terrain grounding, and hot-swap in `rebuildFromModels()`.
   */
  private buildSetDressing(): void {
    // 1. Burned-out 80s Wrecked Cars
    const wreckBodyMat = this.makeLitMat("fb-wreck-body-mat", "#45332A", {
      specular: 0.22,
      maxLights: 2,
      bucket: this.wreckFallbackMaterials,
    });
    const wreckCabMat = this.makeLitMat("fb-wreck-cab-mat", "#282220", {
      specular: 0.18,
      maxLights: 2,
      bucket: this.wreckFallbackMaterials,
    });
    const wreckChassisProto = CreateBox(
      "fb-wreck-chassis-proto",
      { width: 2.05, height: 0.72, depth: 4.35 },
      this.scene,
    );
    wreckChassisProto.material = wreckBodyMat;
    wreckChassisProto.isVisible = false;
    wreckChassisProto.isPickable = false;
    this.wreckFallbackProtos.push(wreckChassisProto);

    const wreckCabProto = CreateBox(
      "fb-wreck-cab-proto",
      { width: 1.78, height: 0.68, depth: 2.15 },
      this.scene,
    );
    wreckCabProto.material = wreckCabMat;
    wreckCabProto.isVisible = false;
    wreckCabProto.isPickable = false;
    this.wreckFallbackProtos.push(wreckCabProto);

    const nrm = { x: 0, y: 1, z: 0 };
    const biomeId = this.layout.biomeId;
    for (const wreck of this.layout.wreckedCars) {
      const wy = this.sampleBiomeHeight(wreck.x, wreck.z, biomeId);
      this.sampleBiomeNormal(wreck.x, wreck.z, biomeId, nrm);
      const root = new TransformNode(`wreck-root-${wreck.id}`, this.scene);
      root.parent = this.worldRoot;
      root.position.set(wreck.x, wy - 0.06, wreck.z);
      const cosY = Math.cos(wreck.yaw);
      const sinY = Math.sin(wreck.yaw);
      // Gentle terrain slope alignment in vehicle local frame
      const localForwardSlope = nrm.x * sinY + nrm.z * cosY;
      const localRightSlope = nrm.x * cosY - nrm.z * sinY;
      root.rotation.set(
        Math.atan2(localForwardSlope, nrm.y) * 0.75,
        wreck.yaw,
        -Math.atan2(localRightSlope, nrm.y) * 0.75,
      );
      root.scaling.set(wreck.scale, wreck.scale, wreck.scale);
      freezeNode(root);
      this.ownedNodes.push(root);

      const chassis = wreckChassisProto.createInstance(`fb-wreck-chassis-${wreck.id}`);
      chassis.parent = root;
      chassis.position.y = 0.52;
      freezeMesh(chassis);
      this.addStaticShadowCaster(chassis, wreck.x, wreck.z);

      const cab = wreckCabProto.createInstance(`fb-wreck-cab-${wreck.id}`);
      cab.parent = root;
      cab.position.set(0, 1.12, -0.2);
      freezeMesh(cab);
      this.addStaticShadowCaster(cab, wreck.x, wreck.z);

      this.wreckRigs.push({
        def: wreck,
        root,
        fallbacks: [chassis, cab],
        instance: null,
        usingModel: false,
        culled: false,
        biomeActive: true,
        microSubmeshes: [],
        microCulled: false,
      });
    }

    // Grounded subtle ember/smoke hood fire on 3 key wrecked convoy vehicles (+1 draw call, 0 lights, excluded from Bloom washout!)
    const wreckFireTex = this.createWreckFireTexture();
    const wreckFireMat = this.makeEmissiveMat("toxic-wreck-fire-mat", "#D85814", {
      emissiveTexture: wreckFireTex,
      opacityTexture: wreckFireTex,
      alpha: 0.48,
      alphaMode: Constants.ALPHA_COMBINE,
      backFaceCulling: false,
      disableDepthWrite: true,
    });
    const wreckFireProto = CreatePlane(
      "toxic-wreck-fire-proto",
      { width: 1.25, height: 1.15 },
      this.scene,
    );
    wreckFireProto.material = wreckFireMat;
    wreckFireProto.isVisible = false;
    wreckFireProto.isPickable = false;
    this.excludeFromGlow(wreckFireProto);
    this.ownedMeshes.push(wreckFireProto);

    const burningWreckIndices = [0, 1, 4];
    for (let b = 0; b < burningWreckIndices.length; b += 1) {
      const idx = burningWreckIndices[b] ?? 0;
      const wreck = this.layout.wreckedCars[idx];
      if (!wreck) continue;
      const wy = sampleTerrainHeight(wreck.x, wreck.z);
      const hoodX = wreck.x + Math.sin(wreck.yaw) * 1.05;
      const hoodZ = wreck.z + Math.cos(wreck.yaw) * 1.05;
      for (let q = 0; q < 2; q += 1) {
        const flame = wreckFireProto.createInstance(`toxic-wreck-fire-${wreck.id}-${String(q)}`);
        flame.parent = this.worldRoot;
        flame.position.set(hoodX, wy + 1.28, hoodZ);
        flame.rotation.y = wreck.yaw + q * Math.PI * 0.5 + 0.3;
        flame.isPickable = false;
        const sx = 0.88 + (b % 2) * 0.22;
        const sy = 0.92 + ((b + q) % 2) * 0.2;
        flame.scaling.set(sx, sy, 1);
        this.ownedMeshes.push(flame);
        this.wreckFireSlots.push({
          mesh: flame,
          phase: b * 2.15 + q * 1.1,
          baseScaleX: sx,
          baseScaleY: sy,
        });
      }
    }

    // 2. Curved Weathered Burlap Sandbag Bunkers (Firing Range backstops + Helipad cover)
    const sandbagMat = this.makeLitMat("fb-sandbag-burlap-mat", "#6B614C", {
      specular: 0.08,
      maxLights: 2,
      bucket: this.sandbagFallbackMaterials,
    });
    const sandbagLowerProto = CreateBox(
      "fb-sandbag-lower-proto",
      { width: 3.9, height: 0.62, depth: 1.08 },
      this.scene,
    );
    sandbagLowerProto.material = sandbagMat;
    sandbagLowerProto.isVisible = false;
    sandbagLowerProto.isPickable = false;
    this.sandbagFallbackProtos.push(sandbagLowerProto);

    const sandbagUpperProto = CreateBox(
      "fb-sandbag-upper-proto",
      { width: 3.55, height: 0.48, depth: 0.84 },
      this.scene,
    );
    sandbagUpperProto.material = sandbagMat;
    sandbagUpperProto.isVisible = false;
    sandbagUpperProto.isPickable = false;
    this.sandbagFallbackProtos.push(sandbagUpperProto);

    for (const bunker of this.layout.sandbagBunkers) {
      const by = sampleTerrainHeight(bunker.x, bunker.z);
      const root = new TransformNode(`sandbag-root-${bunker.id}`, this.scene);
      root.parent =
        bunker.z < this.layout.hubBarrierZ && this.hubInteriorRoot
          ? this.hubInteriorRoot
          : this.worldRoot;
      root.position.set(bunker.x, by - 0.05, bunker.z);
      root.rotation.y = bunker.yaw;
      root.scaling.set(bunker.scale, bunker.scale, bunker.scale);
      freezeNode(root);
      this.ownedNodes.push(root);

      const low = sandbagLowerProto.createInstance(`fb-sandbag-lo-${bunker.id}`);
      low.parent = root;
      low.position.y = 0.31;
      freezeMesh(low);

      const hi = sandbagUpperProto.createInstance(`fb-sandbag-hi-${bunker.id}`);
      hi.parent = root;
      hi.position.y = 0.84;
      freezeMesh(hi);

      this.sandbagRigs.push({
        def: bunker,
        root,
        fallbacks: [low, hi],
        instance: null,
        usingModel: false,
        culled: false,
        biomeActive: true,
        microSubmeshes: [],
        microCulled: false,
      });
    }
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
    const tendrilVeinMat = this.makeEmissiveMat("fb-arch-vein", "#D91E24", {
      bucket: this.tendrilArchFallbackMaterials,
    });
    const floodLampMat = this.makeEmissiveMat("toxic-flood-lamp", "#E8F8FF");
    const floodBeamTex = this.createFloodlightBeamTexture();
    const floodConeOuterMat = this.makeEmissiveMat("toxic-flood-cone-outer", "#9ED8FA", {
      opacityTexture: floodBeamTex,
      alpha: 0.105,
      alphaMode: Constants.ALPHA_ADD,
      backFaceCulling: false,
      disableDepthWrite: true,
    });
    const floodConeInnerMat = this.makeEmissiveMat("toxic-flood-cone-inner", "#D8F4FF", {
      opacityTexture: floodBeamTex,
      alpha: 0.14,
      alphaMode: Constants.ALPHA_ADD,
      backFaceCulling: false,
      disableDepthWrite: true,
    });
    fadeConeOutline(floodConeOuterMat);
    fadeConeOutline(floodConeInnerMat);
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

    // ThinInstance-batched dead pines (2 fallback draw calls -> 5 .glb ThinInstance draw calls across all 18 pines!)
    this.pineBatchData = this.buildPineMatrices(this.layout);
    this.pineMatrices = this.pineBatchData.matrices;
    this.applyPineFallbackMatrices(this.layout);

    for (const prop of this.layout.props) {
      if (prop.kind === "dead-pine") {
        continue;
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

    // Soft additive warm-amber strobe flare tucked inside winch-pylon.glb's top lamp cage (y = 2.26m)
    const pylonStrobeTex = this.createRadialHaloTexture(
      "toxic-tex-pylon-strobe",
      255,
      196,
      78,
      true,
    );
    const pylonHaloMat = this.makeEmissiveMat("pylon-beacon-halo-mat", "#FFCC55", {
      emissiveTexture: pylonStrobeTex,
      opacityTexture: pylonStrobeTex,
      alpha: 0.84,
      alphaMode: Constants.ALPHA_ADD,
      backFaceCulling: false,
      disableDepthWrite: true,
    });
    const pylonStrobeParts: Mesh[] = [];
    for (let i = 0; i < 2; i += 1) {
      const plane = CreatePlane(
        `pylon-halo-part-${String(i)}`,
        { width: 0.62, height: 0.62 },
        this.scene,
      );
      plane.rotation.y = i * Math.PI * 0.5;
      plane.computeWorldMatrix(true);
      pylonStrobeParts.push(plane);
    }
    const pylonHaloProto =
      Mesh.MergeMeshes(pylonStrobeParts, true, true, undefined, false, false) ??
      pylonStrobeParts[0];
    if (!pylonHaloProto) {
      throw new Error("Failed to build pylon strobe flare prototype");
    }
    pylonHaloProto.name = "pylon-halo-proto";
    pylonHaloProto.material = pylonHaloMat;
    pylonHaloProto.isVisible = false;
    pylonHaloProto.isPickable = false;
    this.ownedMeshes.push(pylonHaloProto);

    for (const anchor of this.layout.winchAnchors) {
      if (anchor.isBlastGate) {
        continue;
      }
      const ay = sampleTerrainHeight(anchor.x, anchor.z);
      const root = new TransformNode(`pylon-root-${anchor.id}`, this.scene);
      root.parent = this.worldRoot;
      root.position.set(anchor.x, ay - 0.08, anchor.z);
      freezeNode(root);
      this.ownedNodes.push(root);

      const body = pylonBodyProto.createInstance(`fb-pylon-body-${anchor.id}`);
      body.parent = root;
      body.position.y = 1.05;
      freezeMesh(body);
      this.addStaticShadowCaster(body, anchor.x, anchor.z);

      const band = pylonBandProto.createInstance(`fb-pylon-band-${anchor.id}`);
      band.parent = root;
      band.position.y = 1.65;
      freezeMesh(band);

      const beaconRing = pylonHaloProto.createInstance(`pylon-halo-${anchor.id}`);
      beaconRing.parent = root;
      beaconRing.position.y = 2.26;
      beaconRing.isPickable = false;
      this.ownedMeshes.push(beaconRing);

      this.pylonRigs.push({
        anchor,
        root,
        beaconRing,
        fallbacks: [body, band],
        instance: null,
        usingModel: false,
        culled: false,
        biomeActive: true,
        microSubmeshes: [],
        microCulled: false,
      });
    }
  }

  private getOrCreateFloodlightPrototypes(
    steelMat: StandardMaterial,
    darkMat: StandardMaterial,
    concreteMat: StandardMaterial,
    lampMat: StandardMaterial,
    coneOuterMat: StandardMaterial,
    coneInnerMat: StandardMaterial,
  ): FloodlightPrototypes {
    if (this.floodlightProtos) {
      return this.floodlightProtos;
    }

    const tempRoot = new TransformNode("fl-proto-build-root", this.scene);
    const steelMeshes: Mesh[] = [];
    const darkMeshes: Mesh[] = [];
    const lampMeshes: Mesh[] = [];

    const plinth = CreateBox(
      "fl-plinth-proto",
      { width: 1.05, height: 1.25, depth: 1.05 },
      this.scene,
    );
    plinth.position.y = 0.02;
    plinth.material = concreteMat;
    plinth.isVisible = false;
    plinth.isPickable = false;
    this.ownedMeshes.push(plinth);

    const jbox = CreateBox("fl-proto-jbox", { width: 0.42, height: 0.56, depth: 0.28 }, this.scene);
    jbox.parent = tempRoot;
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
        `fl-proto-leg-${String(i)}`,
        new Vector3(c[0] * baseHalf, baseY, c[1] * baseHalf),
        new Vector3(c[0] * topHalf, topY, c[1] * topHalf),
        0.075,
        steelMat,
        tempRoot,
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
        `fl-proto-collar-${String(tier)}`,
        { width: hw * 2 + 0.08, height: 0.07, depth: hw * 2 + 0.08 },
        this.scene,
      );
      collar.parent = tempRoot;
      collar.position.y = y;
      darkMeshes.push(collar);
    }

    // Cross-arm lamp gantry bar
    const crossArm = CreateBox(
      "fl-proto-crossbar",
      { width: 2.35, height: 0.16, depth: 0.24 },
      this.scene,
    );
    crossArm.parent = tempRoot;
    crossArm.position.set(0, 8.48, 0.12);
    darkMeshes.push(crossArm);

    // Dual angled stadium floodlight lamp banks
    for (const sx of [-0.68, 0.68]) {
      const housing = CreateBox(
        `fl-proto-head-${String(sx)}`,
        { width: 0.92, height: 0.5, depth: 0.44 },
        this.scene,
      );
      housing.parent = tempRoot;
      housing.position.set(sx, 8.38, 0.34);
      housing.rotation.x = 0.46;
      housing.rotation.y = sx * 0.12;
      darkMeshes.push(housing);

      const lens = CreateBox(
        `fl-proto-lens-${String(sx)}`,
        { width: 0.78, height: 0.34, depth: 0.08 },
        this.scene,
      );
      lens.parent = tempRoot;
      lens.position.set(sx, 8.29, 0.55);
      lens.rotation.x = 0.46;
      lens.rotation.y = sx * 0.12;
      lampMeshes.push(lens);
    }

    const mergeProto = (protoName: string, parts: Mesh[], mat: StandardMaterial): Mesh => {
      for (const m of parts) {
        m.computeWorldMatrix(true);
      }
      const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false) ?? parts[0];
      if (!merged) {
        throw new Error(`Failed to merge floodlight prototype ${protoName}`);
      }
      merged.name = protoName;
      merged.material = mat;
      merged.isVisible = false;
      merged.isPickable = false;
      this.ownedMeshes.push(merged);
      return merged;
    };

    const steel = mergeProto("fl-steel-proto", steelMeshes, steelMat);
    const dark = mergeProto("fl-dark-proto", darkMeshes, darkMat);
    const lamps = mergeProto("fl-lamps-proto", lampMeshes, lampMat);
    tempRoot.dispose();

    const coneOuter = CreateCylinder(
      "fl-cone-outer-proto",
      { height: 10.4, diameterTop: 1.45, diameterBottom: 9.8, tessellation: 16, cap: Mesh.NO_CAP },
      this.scene,
    );
    coneOuter.material = coneOuterMat;
    coneOuter.isVisible = false;
    coneOuter.isPickable = false;
    coneOuter.applyFog = false;
    this.excludeFromGlow(coneOuter);
    this.ownedMeshes.push(coneOuter);

    const coneInner = CreateCylinder(
      "fl-cone-inner-proto",
      { height: 9.8, diameterTop: 0.85, diameterBottom: 5.8, tessellation: 14, cap: Mesh.NO_CAP },
      this.scene,
    );
    coneInner.material = coneInnerMat;
    coneInner.isVisible = false;
    coneInner.isPickable = false;
    coneInner.applyFog = false;
    this.excludeFromGlow(coneInner);
    this.ownedMeshes.push(coneInner);

    this.floodlightProtos = { plinth, steel, dark, lamps, coneOuter, coneInner };
    return this.floodlightProtos;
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
    const protos = this.getOrCreateFloodlightPrototypes(
      steelMat,
      darkMat,
      concreteMat,
      lampMat,
      coneOuterMat,
      coneInnerMat,
    );

    const fy = sampleTerrainHeight(prop.x, prop.z);
    const root = new TransformNode(`floodlight-${prop.id}`, this.scene);
    root.parent = this.worldRoot;
    root.position.set(prop.x, fy, prop.z);
    root.rotation.y = prop.yaw;
    freezeNode(root);
    this.ownedNodes.push(root);
    this.floodlightRoots.push(root);

    const plinth = protos.plinth.createInstance(`fl-plinth-${prop.id}`);
    plinth.parent = root;
    plinth.position.y = 0.02;
    freezeMesh(plinth);
    this.ownedMeshes.push(plinth);

    const steel = protos.steel.createInstance(`fl-steel-${prop.id}`);
    steel.parent = root;
    freezeMesh(steel);
    this.ownedMeshes.push(steel);

    const dark = protos.dark.createInstance(`fl-dark-${prop.id}`);
    dark.parent = root;
    freezeMesh(dark);
    this.ownedMeshes.push(dark);

    const lamps = protos.lamps.createInstance(`fl-lamps-${prop.id}`);
    lamps.parent = root;
    freezeMesh(lamps);
    this.ownedMeshes.push(lamps);

    const coneOuter = protos.coneOuter.createInstance(`fl-cone-outer-${prop.id}`);
    coneOuter.parent = root;
    coneOuter.position.set(0, 4.1, 2.55);
    coneOuter.rotation.x = -0.46;
    freezeMesh(coneOuter);
    this.ownedMeshes.push(coneOuter);

    const coneInner = protos.coneInner.createInstance(`fl-cone-inner-${prop.id}`);
    coneInner.parent = root;
    coneInner.position.set(0, 4.15, 2.45);
    coneInner.rotation.x = -0.46;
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
    const ty = sampleTerrainHeight(prop.x, prop.z);
    const root = new TransformNode(`outpost-tower-${prop.id}`, this.scene);
    root.parent = this.worldRoot;
    root.position.set(prop.x, ty, prop.z);
    root.rotation.y = prop.yaw;
    freezeNode(root);
    this.ownedNodes.push(root);

    const steelMeshes: Mesh[] = [];
    const darkMeshes: Mesh[] = [];

    // Concrete anchor footings (buried -0.6m into terrace)
    const basePad = CreateBox(
      `tower-base-${prop.id}`,
      { width: 3.2, height: 1.05, depth: 3.2 },
      this.scene,
    );
    basePad.parent = root;
    basePad.position.y = -0.08;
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

    this.addBeaconCageGeometry(
      `tower-beacon-${prop.id}`,
      root,
      0,
      towerH + 2.65,
      0,
      0.28,
      darkMeshes,
      "red",
    );

    this.mergeStaticGroup(`tower-steel-${prop.id}`, steelMeshes, steelMat, {
      castShadows: true,
      shadowCenter: { x: prop.x, z: prop.z },
    });
    this.mergeStaticGroup(`tower-dark-${prop.id}`, darkMeshes, darkMat, {
      castShadows: true,
      shadowCenter: { x: prop.x, z: prop.z },
    });

    const beacon = CreateSphere(
      `tower-beacon-${prop.id}`,
      { diameter: 0.42, segments: 8 },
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
    // Seat marsh pier right above the swamp waterline with long pilings reaching down into mud bed
    const pierY = Math.max(sampleTerrainHeight(prop.x, prop.z), MARSH_WATER_LEVEL_Y + 0.04);
    const root = new TransformNode(`pier-${prop.id}`, this.scene);
    root.parent = this.worldRoot;
    root.position.set(prop.x, pierY, prop.z);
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

    const rng = createSeededRandom(34123);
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

    // Grounded timber shore-entry ramp plank connecting the west bank cleanly onto the dock deck
    const shoreRamp = CreateBox(
      `pier-shore-ramp-${prop.id}`,
      { width: 3.35, height: 0.14, depth: 1.15 },
      this.scene,
    );
    shoreRamp.parent = root;
    shoreRamp.position.set(0, 0.44, -6.12);
    shoreRamp.rotation.x = -0.18;
    woodDarkMeshes.push(shoreRamp);

    // Sturdy vertical pilings reaching deep into the sunken marsh bed + diagonal sway-braces
    const postProto = CreateCylinder(
      `pier-post-proto-${prop.id}`,
      { height: 2.65, diameterTop: 0.24, diameterBottom: 0.28, tessellation: 7 },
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
        post.position.set(sx, 0.16 + (rng() - 0.5) * 0.08, sz);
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

    const pierTimber = this.mergeStaticGroup(`pier-timber-${prop.id}`, woodDarkMeshes, woodDarkMat);
    const pierIron = this.mergeStaticGroup(`pier-iron-${prop.id}`, ironMeshes, ironMat);
    this.op1OnlyNodes.push(root);
    if (pierTimber) this.op1OnlyNodes.push(pierTimber);
    if (pierIron) this.op1OnlyNodes.push(pierIron);
  }

  private buildDrillRig(
    prop: PropPlacementDef,
    steelMat: StandardMaterial,
    darkMat: StandardMaterial,
    concreteMat: StandardMaterial,
    amberMat: StandardMaterial,
  ): void {
    const dy = sampleTerrainHeight(prop.x, prop.z);
    // Seat drill rig cleanly atop any underlying low concrete pump foundation pad (drill-pad-w/e)
    const pumpPad = this.layout.colliders.find(
      (c) =>
        c.kind === "building" &&
        c.height <= 1.35 &&
        prop.x >= c.minX &&
        prop.x <= c.maxX &&
        prop.z >= c.minZ &&
        prop.z <= c.maxZ,
    );
    const padTopOffset = pumpPad ? pumpPad.height - 0.12 : 0;
    const root = new TransformNode(`drill-rig-${prop.id}`, this.scene);
    root.parent = this.worldRoot;
    root.position.set(prop.x, dy + padTopOffset, prop.z);
    root.rotation.y = prop.yaw;
    root.scaling.set(prop.scale, prop.scale, prop.scale);
    freezeNode(root);
    this.ownedNodes.push(root);

    const steelMeshes: Mesh[] = [];
    const darkMeshes: Mesh[] = [];

    // Industrial steel deck foundation plinth (buried -0.8m into ridge)
    const deck = CreateBox(
      `drill-deck-${prop.id}`,
      { width: 5.4, height: 1.35, depth: 5.4 },
      this.scene,
    );
    deck.parent = root;
    deck.position.y = -0.12;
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

    this.addBeaconCageGeometry(
      `drill-beacon-${prop.id}`,
      root,
      0,
      derrickH + 0.85,
      0,
      0.26,
      darkMeshes,
      "amber",
    );

    const drillSteel = this.mergeStaticGroup(`drill-steel-${prop.id}`, steelMeshes, steelMat, {
      castShadows: true,
      shadowCenter: { x: prop.x, z: prop.z },
    });
    const drillDark = this.mergeStaticGroup(`drill-dark-${prop.id}`, darkMeshes, darkMat, {
      castShadows: true,
      shadowCenter: { x: prop.x, z: prop.z },
    });
    this.op1OnlyNodes.push(root);
    if (drillSteel) this.op1OnlyNodes.push(drillSteel);
    if (drillDark) this.op1OnlyNodes.push(drillDark);

    const beacon = CreateSphere(
      `drill-beacon-${prop.id}`,
      { diameter: 0.4, segments: 6 },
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
    // Bury arch root to min(leftFooting, rightFooting) - 0.35m so BOTH crater-rim legs stay grounded!
    const [footL, footR] = getTendrilArchFootings(prop);
    const archBaseY =
      Math.min(sampleTerrainHeight(footL.x, footL.z), sampleTerrainHeight(footR.x, footR.z)) - 0.35;
    const root = new TransformNode(`tendril-arch-${prop.id}`, this.scene);
    root.parent = this.worldRoot;
    root.position.set(prop.x, archBaseY, prop.z);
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

    // Instanced obsidian-crimson ground corruption apron anchoring both Tendril Arch footings
    const aprons: InstancedMesh[] = [];
    if (this.corruptionApronProto) {
      for (const [foot, tag] of [
        [footL, "l"],
        [footR, "r"],
      ] as const) {
        const fy = sampleTerrainHeight(foot.x, foot.z);
        const apron = this.corruptionApronProto.createInstance(
          `corruption-apron-arch-${prop.id}-${tag}`,
        );
        apron.parent = this.worldRoot;
        apron.position.set(foot.x, fy + 0.055, foot.z);
        apron.rotation.y = prop.yaw + (tag === "l" ? 0.6 : -0.8);
        apron.scaling.set(3.6 * prop.scale, 1, 3.6 * prop.scale);
        freezeMesh(apron);
        this.ownedMeshes.push(apron);
        aprons.push(apron);
      }
    }

    this.tendrilArchRigs.push({
      prop,
      root,
      aprons,
      fallbacks,
      instance: null,
      usingModel: false,
      culled: false,
      biomeActive: true,
    });
  }

  /** True where loose plants would stand on a road, concrete, a building or a gameplay object. */
  private isScatterBlocked(layout: WorldLayout, x: number, z: number, margin: number): boolean {
    const reach = layout.arenaHalfExtent - 4;
    if (Math.abs(x) > reach || Math.abs(z) > reach) return true;
    const isChurch = layout.biomeId === "church-damned";
    const roadX = isChurch ? churchHighwayCenterX(z) : 0;
    if (Math.abs(x - roadX) < 6.4 && z > -55 && z < 63) return true;
    if (isChurch && Math.abs(x) < 14.5 && z > 42 && z < 74) return true;
    // Outpost concrete pad
    if (x > -26 && x < 22 && z > -86 && z < -46) return true;
    if (Math.hypot(x - layout.extractionCenter.x, z - layout.extractionCenter.z) < 12.8 + margin) {
      return true;
    }
    // Blast Gate and perimeter wall strip
    if (z > 7.5 && z < 16.5) return true;
    for (const box of layout.colliders) {
      if (
        x > box.minX - margin &&
        x < box.maxX + margin &&
        z > box.minZ - margin &&
        z < box.maxZ + margin
      ) {
        return true;
      }
    }
    const near = (spots: readonly { x: number; z: number }[], radius: number): boolean =>
      spots.some((spot) => Math.hypot(x - spot.x, z - spot.z) < radius + margin);
    return (
      near(layout.nestSpawns, 4.5) ||
      near(layout.winchAnchors, 2.8) ||
      near(layout.barrelSpawns, 2.2) ||
      near(layout.crateSpawns, 2.5) ||
      layout.boulders.some((b) => Math.hypot(x - b.x, z - b.z) < b.colliderRadius + margin)
    );
  }

  /** Reed and dry-grass instance matrices for one operation, computed once. */
  private getScatterFoliage(layout: WorldLayout): ScatterFoliage {
    const cached = this.scatterFoliage.get(layout);
    if (cached) return cached;
    const rng = createSeededRandom(40771);
    const scale = new Vector3();
    const pos = new Vector3();
    const quat = new Quaternion();
    const mat = new Matrix();
    const heightAt = (x: number, z: number): number => this.sampleBiomeHeight(x, z, layout.biomeId);

    const reedMatrices: number[] = [];
    const reeds = planMarshReeds(
      layout,
      heightAt,
      (x, z) => this.isScatterBlocked(layout, x, z, 0.8),
      rng,
    );
    for (const reed of reeds) {
      pushThinInstanceMatrix(
        reedMatrices,
        reed.x,
        reed.y - 0.06,
        reed.z,
        reed.tiltX,
        reed.yaw,
        reed.tiltZ,
        reed.width,
        reed.height,
        reed.width,
        scale,
        pos,
        quat,
        mat,
      );
    }

    const scrubMatrices: number[] = [];
    const placeScrub = (x: number, z: number, width: number, height: number): void => {
      pushThinInstanceMatrix(
        scrubMatrices,
        x,
        heightAt(x, z) - 0.04,
        z,
        0,
        rng() * Math.PI * 2,
        0,
        width,
        height,
        width,
        scale,
        pos,
        quat,
        mat,
      );
    };
    // Roadside verge tufts framing the road
    for (let z = -44; z <= 58; z += 4.5) {
      const roadX = layout.biomeId === "church-damned" ? churchHighwayCenterX(z) : 0;
      for (const side of [-1, 1]) {
        const sx = roadX + side * (6.8 + rng() * 3.2);
        const sz = z + (rng() - 0.5) * 2.6;
        const sc = 0.75 + rng() * 0.65;
        if (this.isScatterBlocked(layout, sx, sz, 0.5)) continue;
        placeScrub(sx, sz, sc, sc * (0.8 + rng() * 0.4));
      }
    }
    // Valley outskirts tufts
    for (let i = 0; i < 36; i += 1) {
      const sx = (rng() - 0.5) * 140;
      const sz = -64 + rng() * 144;
      const sc = 0.8 + rng() * 0.7;
      if (this.isScatterBlocked(layout, sx, sz, 1.0)) continue;
      placeScrub(sx, sz, sc, sc);
    }

    const foliage: ScatterFoliage = {
      reeds: new Float32Array(reedMatrices),
      scrub: new Float32Array(scrubMatrices),
    };
    this.scatterFoliage.set(layout, foliage);
    return foliage;
  }

  private applyScatterFoliage(layout: WorldLayout): void {
    const foliage = this.getScatterFoliage(layout);
    for (const [proto, matrices] of [
      [this.marshReedProto, foliage.reeds],
      [this.scrubGrassProto, foliage.scrub],
    ] as const) {
      if (!proto) continue;
      proto.isVisible = matrices.length > 0;
      if (matrices.length === 0) continue;
      proto.unfreezeWorldMatrix();
      proto.doNotSyncBoundingInfo = false;
      proto.thinInstanceSetBuffer("matrix", matrices, 16, true);
      proto.thinInstanceRefreshBoundingInfo(false);
      freezeMesh(proto);
    }
  }

  /**
   * Builds instanced Ref-08 Pacific Northwest marsh reeds, cattails, dead scrub grass,
   * mossy boulders, and half-buried fallen logs outside gameplay traffic corridors.
   */
  private buildMarshFoliageAndScatter(): void {
    // 1. Crossed-blade Marsh Reed & Cattail Prototype (Ref 08! 2 crossed quads to trim alpha overdraw)
    const reedMat = this.makeLitMat("toxic-marsh-reed-mat", "#36462B", {
      diffuseTexture: this.textures?.reedDiffuse ?? null,
      alphaCutOff: 0.4,
      roundedFoliage: true,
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
      roundFoliageNormals(reedProto, 0, 0.8);
      reedProto.material = reedMat;
      reedProto.parent = this.worldRoot;
      reedProto.isPickable = false;
      this.ownedMeshes.push(reedProto);
      this.marshReedProto = reedProto;
    }

    // 2. Crossed-blade Dead Pacific Northwest Scrub Grass Tufts along roadsides & cliffs
    const scrubMat = this.makeLitMat("toxic-scrub-grass-mat", "#49412A", {
      diffuseTexture: this.textures?.scrubDiffuse ?? null,
      alphaCutOff: 0.4,
      roundedFoliage: true,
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
      roundFoliageNormals(scrubProto, 0, 0.8);
      scrubProto.material = scrubMat;
      scrubProto.parent = this.worldRoot;
      scrubProto.isPickable = false;
      this.ownedMeshes.push(scrubProto);
      this.scrubGrassProto = scrubProto;
    }
    // Plan every operation's plants now so a deploy only swaps the instance buffers
    for (const operationId of Object.keys(OPERATION_SPECS) as OperationId[]) {
      this.getScatterFoliage(createWorldLayoutForOperation(operationId));
    }
    this.applyScatterFoliage(this.layout);

    // 3. Fallback Moss-Crusted Wet Boulders & Fallen Logs (swapped to 1-draw ThinInstance .glb batches in rebuildFromModels)
    const boulderMat = this.makeLitMat("toxic-boulder-mat", "#2B343E", {
      diffuseTexture: this.textures?.cliffDiffuse ?? null,
      specularHex: "#556A7A",
      specularPower: 34,
      maxLights: 2,
      bucket: this.boulderFallbackMaterials,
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
    this.boulderFallbackProtos.push(boulderA);

    const boulderB = CreateSphere(
      "toxic-boulder-b-proto",
      { diameter: 1.4, segments: 4 },
      this.scene,
    );
    sculptCraggyRockMesh(boulderB, 0.25, 0.12, 17.9);
    boulderB.material = boulderMat;
    boulderB.isVisible = false;
    boulderB.isPickable = false;
    this.boulderFallbackProtos.push(boulderB);

    const logMat = this.makeLitMat("toxic-fallen-log-mat", "#3D3125", {
      diffuseTexture: this.textures?.woodDiffuse ?? null,
      specular: 0.12,
      maxLights: 2,
      bucket: this.fallenLogFallbackMaterials,
    });
    const logProto = CreateCylinder(
      "toxic-fallen-log-proto",
      { height: 4.2, diameterTop: 0.36, diameterBottom: 0.56, tessellation: 7 },
      this.scene,
    );
    logProto.material = logMat;
    logProto.isVisible = false;
    logProto.isPickable = false;
    this.fallenLogFallbackProtos.push(logProto);

    // Deterministic solid boulders from WorldLayout (1:1 match with worldData colliders)
    for (const boulder of this.layout.boulders) {
      const proto = boulder.variant === 0 ? boulderA : boulderB;
      const by = this.sampleBiomeHeight(boulder.x, boulder.z, this.layout.biomeId);
      const posY = by + boulder.scaleY * 0.2;
      const inst = proto.createInstance(`scatter-${boulder.id}`);
      inst.parent = this.worldRoot;
      inst.position.set(boulder.x, posY, boulder.z);
      inst.rotation.set(0, boulder.yaw, 0);
      inst.scaling.set(boulder.scaleX, boulder.scaleY, boulder.scaleZ);
      freezeMesh(inst);
      this.boulderFallbackMeshes.push(inst);
    }
    this.boulderBatchData = this.buildBoulderMatrices(this.layout);
    this.boulderMatrices = this.boulderBatchData.matrices;

    // Half-buried fallen marsh logs along mud edges & crater outskirts (ThinInstance batch = 1 draw, rebuilt per biome!)
    this.fallenLogBatchData = this.buildFallenLogMatrices(this.layout);
    this.fallenLogMatrices = this.fallenLogBatchData.matrices;
    if (this.fallenLogMatrices) {
      logProto.parent = this.worldRoot;
      logProto.isVisible = true;
      logProto.thinInstanceSetBuffer("matrix", new Float32Array(this.fallenLogMatrices), 16, true);
      logProto.thinInstanceRefreshBoundingInfo(false);
      freezeMesh(logProto);
    }

    // 4. Scattered Roadside Wet Rubble/Pebble Clusters & Mossy Fern Tussocks (2 frozen 1-draw ThinInstance batches!)
    this.buildRoadsideMicroClutterBatches();
    this.refreshRoadsideMicroClutter(this.layout);

    // 5. 1-Draw ThinInstance World Static Prop Contact-Shadow Decals (sandbags, crates, barrels, wrecks, pylons, boulders!)
    this.buildWorldStaticContactShadowBatch();
    this.refreshWorldStaticContactShadows(this.layout);
  }

  private getOrCreateWorldContactShadowTexture(): DynamicTexture | null {
    if (this.worldContactShadowTex) {
      return this.worldContactShadowTex;
    }
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 64;
    const tex = new DynamicTexture(
      "world-tex-contact-shadow",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const half = size * 0.5;
    ctx.clearRect(0, 0, size, size);
    const grad = ctx.createRadialGradient(half, half, 2, half, half, half);
    grad.addColorStop(0, "rgba(0, 0, 0, 0.84)");
    grad.addColorStop(0.45, "rgba(0, 0, 0, 0.56)");
    grad.addColorStop(0.78, "rgba(0, 0, 0, 0.2)");
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    tex.update(true);
    tex.hasAlpha = true;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    this.ownedTextures.push(tex);
    this.worldContactShadowTex = tex;
    return tex;
  }

  private createHubOilGrimeTexture(): DynamicTexture | null {
    if (!canCreateProceduralTexture(this.scene)) {
      return null;
    }
    const size = 64;
    const tex = new DynamicTexture(
      "hub-tex-oil-grime",
      { width: size, height: size },
      this.scene,
      true,
    );
    const ctx = tex.getContext();
    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;
    for (let y = 0; y < size; y += 1) {
      const ny = (y / (size - 1)) * 2 - 1;
      for (let x = 0; x < size; x += 1) {
        const nx = (x / (size - 1)) * 2 - 1;
        const r = Math.hypot(nx * 0.92, ny * 1.08);
        const mottle =
          0.74 +
          0.26 * Math.sin(nx * 6.4 + ny * 4.2) * Math.cos(nx * 3.8 - ny * 7.1) +
          0.12 * Math.sin(nx * 11.2 - ny * 9.5);
        const edge = r >= 1 ? 0 : Math.pow(1 - r, 1.55) * Math.max(0, mottle);
        const idx = (y * size + x) * 4;
        // Dark weathered motor-oil charcoal with subtle slate-teal iridescent sheen
        data[idx] = 22;
        data[idx + 1] = 26;
        data[idx + 2] = 30;
        data[idx + 3] = Math.max(0, Math.min(255, Math.round(edge * 220)));
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.getAlphaFromRGB = false;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.update(true);
    this.ownedTextures.push(tex);
    return tex;
  }

  private buildHubContactShadowBatch(hubClutterRoot: TransformNode): void {
    const tex = this.getOrCreateWorldContactShadowTexture();
    const mat = new StandardMaterial("hub-contact-shadow-mat", this.scene);
    mat.disableLighting = true;
    mat.maxSimultaneousLights = 0;
    mat.diffuseColor = Color3.Black();
    mat.emissiveColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.disableDepthWrite = true;
    mat.zOffset = -0.75;
    if (tex) {
      mat.opacityTexture = tex;
      mat.alpha = 0.88;
    } else {
      mat.alpha = 0.48;
    }
    mat.freeze();
    this.ownedMaterials.push(mat);

    const mesh = CreateGround(
      "hub-contact-shadows",
      { width: 1, height: 1, subdivisions: 1 },
      this.scene,
    );
    mesh.parent = hubClutterRoot;
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.thinInstanceEnablePicking = false;
    this.excludeFromGlow(mesh);
    this.ownedMeshes.push(mesh);

    const mats: number[] = [];
    const sc = new Vector3();
    const pos = new Vector3();
    const q = new Quaternion();
    const m = new Matrix();
    const addDecal = (x: number, z: number, w: number, d: number, yaw = 0): void => {
      const y = sampleTerrainHeight(x, z) + 0.032;
      pushThinInstanceMatrix(mats, x, y, z, 0, yaw, 0, w, 1, d, sc, pos, q, m);
    };

    // Hub foreground sandbag walls
    for (const [sx, sz, syaw, sw] of [
      [-8.6, -53.2, 0.06, 3.2],
      [-1.8, -51.6, -0.12, 2.8],
      [15.8, -53.4, -0.35, 3.0],
      [-12.2, -61.0, 1.48, 3.2],
      [-3.4, -77.2, 0.05, 3.4],
    ] as const) {
      addDecal(sx, sz, sw * 1.35, 1.95, syaw);
    }
    // Hub mil-crate-cluster.glb yard clusters & Class Locker flank pallet
    for (const [mx, mz, myaw, msc] of HUB_MIL_CRATE_PLACEMENTS) {
      addDecal(mx, mz, 3.1 * msc, 3.1 * msc, myaw);
    }
    // Grounding shadow under weathered Hub Barracks plinth
    addDecal(19.0, -70.0, 10.6, 12.2, 0);
    // Hub repair bench, east supply crate, ammo bench, worklights & Leon NPC
    for (const [cx, cz, cyaw, cw, cd] of [
      [12.2, -61.5, 0, 1.6, 2.9],
      [13.6, -58.2, 0.32, 2.0, 1.5],
      [this.layout.hubStations.ammo.x, this.layout.hubStations.ammo.z, 0, 3.2, 1.7],
      [this.layout.hubStations.leonPos.x, this.layout.hubStations.leonPos.z, 0, 1.35, 1.35],
    ] as const) {
      addDecal(cx, cz, cw, cd, cyaw);
    }
    for (const [lx, lz, lyaw, lsc] of HUB_WORKLIGHT_PLACEMENTS) {
      addDecal(lx, lz, 1.65 * lsc, 1.85 * lsc, lyaw);
    }
    // Hub fuel drums (12 yard drums + repair-bay oil drum)
    for (const [dx, dz] of HUB_YARD_DRUM_PLACEMENTS) {
      addDecal(dx, dz, 1.18, 1.18, 0);
    }

    mesh.isVisible = true;
    mesh.thinInstanceSetBuffer("matrix", new Float32Array(mats), 16, true);
    mesh.thinInstanceRefreshBoundingInfo(false);
    freezeMesh(mesh);
  }

  private buildWorldStaticContactShadowBatch(): void {
    const tex = this.getOrCreateWorldContactShadowTexture();
    const mat = new StandardMaterial("world-contact-shadow-mat", this.scene);
    mat.disableLighting = true;
    mat.maxSimultaneousLights = 0;
    mat.diffuseColor = Color3.Black();
    mat.emissiveColor = Color3.Black();
    mat.specularColor = Color3.Black();
    mat.disableDepthWrite = true;
    mat.zOffset = -0.72;
    if (tex) {
      mat.opacityTexture = tex;
      mat.alpha = 0.86;
    } else {
      mat.alpha = 0.45;
    }
    mat.freeze();
    this.ownedMaterials.push(mat);

    const mesh = CreateGround(
      "world-contact-shadows",
      { width: 1, height: 1, subdivisions: 1 },
      this.scene,
    );
    mesh.parent = this.worldRoot;
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.thinInstanceEnablePicking = false;
    this.excludeFromGlow(mesh);
    this.ownedMeshes.push(mesh);
    this.worldContactShadowMesh = mesh;
  }

  private refreshWorldStaticContactShadows(layout: WorldLayout): void {
    const mesh = this.worldContactShadowMesh;
    if (!mesh) return;
    const mats: number[] = [];
    const sc = new Vector3();
    const pos = new Vector3();
    const q = new Quaternion();
    const m = new Matrix();
    const biomeId = layout.biomeId;

    const addWorldDecal = (x: number, z: number, w: number, d: number, yaw = 0): void => {
      const y = this.sampleBiomeHeight(x, z, biomeId) + 0.032;
      pushThinInstanceMatrix(mats, x, y, z, 0, yaw, 0, w, 1, d, sc, pos, q, m);
    };

    for (const b of layout.sandbagBunkers) {
      addWorldDecal(b.x, b.z, 4.6 * b.scale, 1.9 * b.scale, b.yaw);
    }
    for (const b of layout.barrelSpawns) {
      addWorldDecal(b.x, b.z, 1.35, 1.35, 0);
    }
    for (const c of layout.crateSpawns) {
      addWorldDecal(c.x, c.z, 2.1, 1.7, 0);
    }
    for (const w of layout.wreckedCars) {
      addWorldDecal(w.x, w.z, 3.1 * w.scale, 5.4 * w.scale, w.yaw);
    }
    for (const a of layout.winchAnchors) {
      if (!a.isBlastGate) {
        addWorldDecal(a.x, a.z, 1.85, 1.85, 0);
      }
    }
    for (const r of layout.boulders) {
      addWorldDecal(r.x, r.z, r.scaleX * 2.15, r.scaleZ * 2.15, r.yaw);
    }
    for (const [crateBiome, mx, mz, myaw, msc] of EXTERIOR_MIL_CRATE_PLACEMENTS) {
      if (crateBiome === biomeId) {
        addWorldDecal(mx, mz, 3.1 * msc, 3.1 * msc, myaw);
      }
    }

    // Ground heavy structural landmarks & Hub fixtures firmly into terrain with dark contact AO pads
    addWorldDecal(17.2, -71.5, 11.2, 17.5, 0); // Hub Barracks footprint
    addWorldDecal(-10.5, -59.5, 7.6, 5.2, 0); // Hub Firing Range sandbag pit
    addWorldDecal(7.4, -61.2, 6.4, 9.6, 0); // Hub Vehicle Canopy bay
    if (biomeId === "sludge-valley") {
      addWorldDecal(-10.2, 12.0, 4.4, 5.2, 0); // Blast Gate West pylon
      addWorldDecal(10.2, 12.0, 4.4, 5.2, 0); // Blast Gate East pylon
    } else if (biomeId === "church-damned") {
      addWorldDecal(0, 62.5, 21.0, 26.0, 0); // St. Godard's Church base
    } else {
      addWorldDecal(-10.4, 6.8, 4.6, 3.8, 0.22); // Neon MOTEL sign plinth
      addWorldDecal(-15.5, -12.0, 4.2, 4.2, 0.42); // Roadside billboard footing
    }

    mesh.unfreezeWorldMatrix();
    mesh.doNotSyncBoundingInfo = false;
    if (mats.length > 0) {
      mesh.isVisible = true;
      mesh.thinInstanceSetBuffer("matrix", new Float32Array(mats), 16, true);
      mesh.thinInstanceRefreshBoundingInfo(false);
      freezeMesh(mesh);
    } else {
      mesh.isVisible = false;
      mesh.thinInstanceCount = 0;
    }
  }

  private buildRoadsideMicroClutterBatches(): void {
    // 1. Wet dark-basalt roadside rubble/pebble 3-stone cluster (1-draw ThinInstance!)
    const rubbleMat = this.makeLitMat("roadside-rubble-mat", "#FFFFFF", {
      diffuseTexture: this.textures?.concreteDiffuse ?? null,
      textureTintHex: "#625F58",
      specular: 0.05,
      specularPower: 12,
      maxLights: 2,
    });
    // Seven broken stones of mixed size. Two or three equal round ones read as a pair of sunglasses.
    const stoneParts: Mesh[] = [];
    const stoneSize = 0.78;
    for (const [sx, sz, width, height, depth, yaw, seed] of [
      [-0.16, 0.05, 0.36, 0.15, 0.26, 0.4, 3.1],
      [0.24, 0.16, 0.17, 0.09, 0.2, 1.3, 7.7],
      [0.06, -0.24, 0.24, 0.07, 0.15, 2.2, 12.4],
      [-0.42, -0.18, 0.1, 0.06, 0.12, 0.9, 5.2],
      [0.42, -0.12, 0.09, 0.05, 0.07, 2.8, 9.6],
      [-0.05, 0.36, 0.12, 0.05, 0.09, 0.2, 15.3],
      [0.12, 0.02, 0.08, 0.06, 0.08, 1.8, 2.6],
    ] as const) {
      const stone = CreateBox(`rubble-stone-${String(seed)}`, { size: 1 }, this.scene);
      stone.position.set(sx * stoneSize, height * 0.32 * stoneSize, sz * stoneSize);
      stone.rotation.set(Math.sin(seed) * 0.35, yaw, Math.cos(seed * 1.7) * 0.3);
      stone.scaling.set(width * stoneSize, height * stoneSize, depth * stoneSize);
      applyMeshVertexColorGradient(stone, 0.5, 0.48, 0.44, 0.92, 0.9, 0.86);
      stone.computeWorldMatrix(true);
      stoneParts.push(stone);
    }
    const rubbleProto =
      Mesh.MergeMeshes(stoneParts, true, true, undefined, false, false) ?? stoneParts[0];
    if (rubbleProto) {
      rubbleProto.name = "roadside-rubble-pebbles-thin";
      rubbleProto.parent = this.worldRoot;
      rubbleProto.material = rubbleMat;
      rubbleProto.isPickable = false;
      rubbleProto.thinInstanceEnablePicking = false;
      this.ownedMeshes.push(rubbleProto);
      this.roadsideRubbleProto = rubbleProto;
    }

    // 2. Lit mossy olive-forest roadside fern/grass tussock cluster (1-draw ThinInstance, zero pitch-black cutouts!)
    const tussockFoliageTex =
      createDouglasFirFoliageTexture(this.scene) ?? this.textures?.scrubDiffuse ?? null;
    if (tussockFoliageTex && tussockFoliageTex !== this.textures?.scrubDiffuse) {
      this.ownedBaseTextures.push(tussockFoliageTex);
    }
    const tussockMat = this.makeLitMat("roadside-fern-tussock-mat", "#7A9860", {
      diffuseTexture: tussockFoliageTex,
      textureTintHex: "#5F6F4E",
      alphaCutOff: 0.36,
      roundedFoliage: true,
      backFaceCulling: false,
      specular: 0.06,
      maxLights: 2,
    });
    tussockMat.disableLighting = false;
    const frondParts: Mesh[] = [];
    for (let f = 0; f < 3; f += 1) {
      const ang = (f * Math.PI) / 3;
      const frond = CreatePlane(
        `roadside-tussock-frond-${String(f)}`,
        { width: 1.15, height: 0.56 },
        this.scene,
      );
      frond.position.y = 0.24;
      frond.rotation.set(0.38, ang, 0);
      applyMeshVertexColorGradient(frond, 0.62, 0.68, 0.56, 1.0, 1.0, 0.96);
      frond.computeWorldMatrix(true);
      frondParts.push(frond);
    }
    const tussockProto =
      Mesh.MergeMeshes(frondParts, true, true, undefined, false, false) ?? frondParts[0];
    if (tussockProto) {
      tussockProto.name = "roadside-fern-tussocks-thin";
      roundFoliageNormals(tussockProto, 0, 0.9);
      tussockProto.parent = this.worldRoot;
      tussockProto.material = tussockMat;
      tussockProto.isPickable = false;
      tussockProto.thinInstanceEnablePicking = false;
      this.ownedMeshes.push(tussockProto);
      this.roadsideFernTussockProto = tussockProto;
    }
  }

  private refreshRoadsideMicroClutter(layout: WorldLayout): void {
    const biomeId = layout.biomeId;
    const rng = createSeededRandom(73199);
    const sc = new Vector3();
    const pos = new Vector3();
    const q = new Quaternion();
    const m = new Matrix();

    const rubbleMats: number[] = [];
    const tussockMats: number[] = [];

    // Road shoulders & sculpted embankments across OP 01, OP 02, and OP 03 (dense low-ground basalt rubble + PNW undergrowth!)
    for (let z = -44; z <= 56; z += 2.8) {
      if (z > 8.5 && z < 15.0) continue;
      // The church forecourt is swept stone
      if (
        biomeId === "church-damned" &&
        z > CHURCH_FORECOURT.centerZ - CHURCH_FORECOURT.depth * 0.5
      )
        break;
      const roadCenterX = biomeId === "church-damned" ? churchHighwayCenterX(z) : 0;
      for (const side of [-1, 1]) {
        const innerOff = biomeId === "neon-motel" ? 5.6 : 5.4;
        const rx = roadCenterX + side * (innerOff + rng() * 6.2);
        const rz = z + (rng() - 0.5) * 2.1;
        const ry = this.sampleBiomeHeight(rx, rz, biomeId);
        const rScale = 0.68 + rng() * 1.25;
        pushThinInstanceMatrix(
          rubbleMats,
          rx,
          ry - 0.03,
          rz,
          0,
          rng() * Math.PI * 2,
          0,
          rScale,
          rScale * (0.72 + rng() * 0.5),
          rScale,
          sc,
          pos,
          q,
          m,
        );

        const tx = roadCenterX + side * (innerOff + 0.4 + rng() * 6.8);
        const tz = z + (rng() - 0.5) * 2.2;
        const ty = this.sampleBiomeHeight(tx, tz, biomeId);
        const tScale = 0.72 + rng() * 0.92;
        pushThinInstanceMatrix(
          tussockMats,
          tx,
          ty - 0.04,
          tz,
          0,
          rng() * Math.PI * 2,
          0,
          tScale,
          tScale * (0.72 + rng() * 0.52),
          tScale,
          sc,
          pos,
          q,
          m,
        );
      }
    }

    // Biome-specific seam-breaking rubble & undergrowth (perimeter wall bases, church cloister, motel curbs)
    if (biomeId === "sludge-valley") {
      for (let wx = -44; wx <= 44; wx += 4.2) {
        if (Math.abs(wx) < 10.5) continue;
        const wz = 9.4 + (rng() - 0.5) * 1.8;
        const wy = this.sampleBiomeHeight(wx, wz, biomeId);
        const rs = 0.95 + rng() * 1.35;
        pushThinInstanceMatrix(
          rubbleMats,
          wx,
          wy - 0.02,
          wz,
          0,
          rng() * Math.PI * 2,
          0,
          rs * 1.2,
          rs * 0.95,
          rs,
          sc,
          pos,
          q,
          m,
        );
        if (rng() > 0.35) {
          const ts = 0.85 + rng() * 0.75;
          pushThinInstanceMatrix(
            tussockMats,
            wx + (rng() - 0.5) * 1.6,
            wy - 0.03,
            wz - 0.9,
            0,
            rng() * Math.PI * 2,
            0,
            ts,
            ts * 0.9,
            ts,
            sc,
            pos,
            q,
            m,
          );
        }
      }
    } else if (biomeId === "church-damned") {
      for (let z = 36; z <= 68; z += 4.4) {
        for (const side of [-1, 1]) {
          const cx = side * (16.2 + rng() * 4.4);
          const cy = this.sampleBiomeHeight(cx, z, biomeId);
          const rs = 0.88 + rng() * 1.1;
          pushThinInstanceMatrix(
            rubbleMats,
            cx,
            cy - 0.03,
            z,
            0,
            rng() * Math.PI * 2,
            0,
            rs,
            rs * 0.85,
            rs,
            sc,
            pos,
            q,
            m,
          );
          const ts = 0.92 + rng() * 0.85;
          pushThinInstanceMatrix(
            tussockMats,
            cx + side * 0.9,
            cy - 0.04,
            z + 1.1,
            0,
            rng() * Math.PI * 2,
            0,
            ts,
            ts * 1.05,
            ts,
            sc,
            pos,
            q,
            m,
          );
        }
      }
    } else {
      // Sparse wet mud gravel chunks along rut shoulders & motel curb seams (keeps central rut lanes clean!)
      for (let z = -30; z <= 48; z += 4.6) {
        for (const side of [-1, 1]) {
          const mx = side * (13.6 + rng() * 2.8);
          const my = this.sampleBiomeHeight(mx, z, biomeId);
          const rs = 0.85 + rng() * 1.05;
          pushThinInstanceMatrix(
            rubbleMats,
            mx,
            my - 0.03,
            z,
            0,
            rng() * Math.PI * 2,
            0,
            rs,
            rs * 0.78,
            rs,
            sc,
            pos,
            q,
            m,
          );
          if (z < 20 && rng() > 0.35) {
            const shoulderX = side * (4.4 + rng() * 2.2);
            const sy = this.sampleBiomeHeight(shoulderX, z, biomeId);
            const sScale = 0.52 + rng() * 0.55;
            pushThinInstanceMatrix(
              rubbleMats,
              shoulderX,
              sy - 0.02,
              z + (rng() - 0.5) * 1.4,
              0,
              rng() * Math.PI * 2,
              0,
              sScale,
              sScale * 0.55,
              sScale,
              sc,
              pos,
              q,
              m,
            );
          }
        }
      }
    }

    // Hub yard rubble near curbs & organic grass tussocks strictly along outer dirt/concrete perimeter fences (ZERO grass in middle of concrete yard!)
    for (const [hx, hz, isTussock] of [
      [-13.8, -50.2, false],
      [-9.2, -52.4, false],
      [-4.2, -50.4, false],
      [4.4, -50.2, false],
      [11.6, -50.6, false],
      [14.8, -51.4, false],
      [-13.6, -68.0, false],
      [-21.2, -62.4, false],
      [-21.5, -73.2, false],
      [-12.4, -81.8, false],
      [-6.4, -79.6, false],
      [6.8, -81.6, false],
      [12.4, -79.4, false],
      [14.2, -64.8, false],
      [14.0, -76.4, false],
      [-15.2, -56.4, true],
      [-22.2, -54.8, true],
      [-22.4, -66.5, true],
      [-22.0, -78.4, true],
      [-15.4, -64.8, true],
      [-15.0, -79.8, true],
      [-4.6, -80.4, true],
      [5.2, -80.2, true],
      [18.2, -64.2, true],
      [18.0, -56.8, true],
      [14.2, -49.6, true],
      [-12.4, -49.6, true],
    ] as const) {
      const hy = sampleTerrainHeight(hx, hz);
      const s = 0.65 + rng() * 0.48;
      pushThinInstanceMatrix(
        isTussock ? tussockMats : rubbleMats,
        hx,
        hy - 0.02,
        hz,
        0,
        rng() * Math.PI * 2,
        0,
        s,
        s * 0.85,
        s,
        sc,
        pos,
        q,
        m,
      );
    }

    if (this.roadsideRubbleProto) {
      this.roadsideRubbleProto.unfreezeWorldMatrix();
      this.roadsideRubbleProto.doNotSyncBoundingInfo = false;
      this.roadsideRubbleProto.isVisible = true;
      this.roadsideRubbleProto.thinInstanceSetBuffer(
        "matrix",
        new Float32Array(rubbleMats),
        16,
        true,
      );
      this.roadsideRubbleProto.thinInstanceRefreshBoundingInfo(false);
      freezeMesh(this.roadsideRubbleProto);
    }
    if (this.roadsideFernTussockProto) {
      this.roadsideFernTussockProto.unfreezeWorldMatrix();
      this.roadsideFernTussockProto.doNotSyncBoundingInfo = false;
      this.roadsideFernTussockProto.isVisible = true;
      this.roadsideFernTussockProto.thinInstanceSetBuffer(
        "matrix",
        new Float32Array(tussockMats),
        16,
        true,
      );
      this.roadsideFernTussockProto.thinInstanceRefreshBoundingInfo(false);
      freezeMesh(this.roadsideFernTussockProto);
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
      emissiveHex: "#262C33",
      specular: 0.38,
      maxLights: 3,
    });
    const gateRibMat = this.makeLitMat("blast-gate-rib", "#2A3138", {
      emissiveHex: "#10141A",
      specular: 0.3,
      maxLights: 3,
    });
    const gatePistonChromeMat = this.makeLitMat("blast-gate-chrome", "#5C6670", {
      specular: 0.3,
      specularPower: 48,
      maxLights: 2,
    });
    const gatePylonMat = this.makeLitMat("blast-gate-pylon", "#434E5B", {
      diffuseTexture: this.textures?.wallDiffuse ?? null,
      emissiveHex: "#262C33",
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
    const sparkTex = this.createSparkBurstTexture();
    const sparkMat = this.makeEmissiveMat("blast-gate-spark-mat", "#FFAE2B", {
      emissiveTexture: sparkTex,
      opacityTexture: sparkTex,
      alpha: 0.95,
      alphaMode: Constants.ALPHA_ADD,
      backFaceCulling: false,
      disableDepthWrite: true,
    });

    // Static reinforced concrete gatehouse pylons + overhead industrial gantry frame (parented to frameNode for clean biome toggle & reposition!)
    const baseY = sampleTerrainHeight(cx, cz);
    const frameNode = new TransformNode("blast-gate-frame", this.scene);
    frameNode.parent = this.worldRoot;
    frameNode.position.set(cx, baseY, cz);
    freezeNode(frameNode);
    this.blastGateFrameNode = frameNode;
    this.ownedNodes.push(frameNode);

    const framePylonMeshes: Mesh[] = [];
    const frameRibMeshes: Mesh[] = [];
    for (const side of [-1, 1]) {
      const pylon = CreateBox(
        `blast-gate-pylon-${String(side)}`,
        { width: 1.9, height: height + 2.2, depth: 3.6 },
        this.scene,
      );
      pylon.position.set(side * (halfSpan + 0.85), (height + 1.0) * 0.5, 0);
      framePylonMeshes.push(pylon);

      const pylonCap = CreateBox(
        `blast-gate-pylon-cap-${String(side)}`,
        { width: 2.15, height: 0.35, depth: 3.85 },
        this.scene,
      );
      pylonCap.position.set(side * (halfSpan + 0.85), height + 1.72, 0);
      frameRibMeshes.push(pylonCap);
    }

    // Overhead steel gantry truss beam spanning above the Blast Gate
    const gantryBeam = CreateBox(
      "blast-gate-gantry",
      { width: width + 2.4, height: 0.72, depth: 1.8 },
      this.scene,
    );
    gantryBeam.position.set(0, height + 1.15, 0);
    frameRibMeshes.push(gantryBeam);

    this.mergeStaticGroup("blast-gate-frame-pylons", framePylonMeshes, gatePylonMat, {
      castShadows: true,
      shadowCenter: { x: cx, z: cz },
      parent: frameNode,
    });
    this.mergeStaticGroup("blast-gate-frame-gantry", frameRibMeshes, gateRibMat, {
      castShadows: true,
      shadowCenter: { x: cx, z: cz },
      parent: frameNode,
    });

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
    root.position.set(cx, baseY, cz);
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
      this.addStaticShadowCaster(panel, cx, cz);
      this.ownedMeshes.push(panel);

      // Merge horizontal/vertical ribs, hydraulic body & tow-hook clevis into 1 draw per leaf
      const leafRibParts: Mesh[] = [];
      for (const ry of [0.82, 2.25, 3.55]) {
        const rib = CreateBox(
          `blast-gate-rib-${String(side)}-${String(ry)}`,
          { width: halfSpan - 0.08, height: 0.28, depth: 1.74 },
          this.scene,
        );
        rib.position.y = ry;
        rib.computeWorldMatrix(true);
        leafRibParts.push(rib);
      }

      for (const rx of [-halfSpan * 0.32, 0, halfSpan * 0.32]) {
        const vrib = CreateBox(
          `blast-gate-vrib-${String(side)}-${String(Math.round(rx * 10))}`,
          { width: 0.26, height: height - 0.16, depth: 1.66 },
          this.scene,
        );
        vrib.position.set(rx, height * 0.5, 0);
        vrib.computeWorldMatrix(true);
        leafRibParts.push(vrib);
      }

      const outerX = side * (halfSpan * 0.38);
      const innerX = -side * (halfSpan * 0.16);
      const tempLeafOrigin = new TransformNode(`blast-gate-leaf-tmp-${String(side)}`, this.scene);
      this.addStrut(
        `blast-gate-hyd-body-${String(side)}`,
        new Vector3(outerX, 3.15, -0.88),
        new Vector3((outerX + innerX) * 0.5, 2.65, -0.88),
        0.22,
        gateRibMat,
        tempLeafOrigin,
        false,
        leafRibParts,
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
      clevis.position.set(-side * (halfSpan * 0.42), 1.55, -0.92);
      clevis.rotation.x = Math.PI * 0.5;
      clevis.computeWorldMatrix(true);
      leafRibParts.push(clevis);

      for (const part of leafRibParts) {
        part.computeWorldMatrix(true);
      }
      const mergedRibs = Mesh.MergeMeshes(leafRibParts, true, true, undefined, false, false);
      tempLeafOrigin.dispose();
      if (mergedRibs) {
        mergedRibs.name = `blast-gate-ribs-${side < 0 ? "l" : "r"}`;
        mergedRibs.parent = leaf;
        mergedRibs.material = gateRibMat;
        mergedRibs.isPickable = false;
        this.ownedMeshes.push(mergedRibs);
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

      return leaf;
    };

    const leftLeaf = buildLeaf(-1);
    const rightLeaf = buildLeaf(1);

    // Central caged status beacon mounted on gantry above gate (merged in root-local space so parent = root never doubles transform!)
    const statusCageParts: Mesh[] = [];
    this.addBeaconCageGeometry(
      "blast-gate-status",
      null,
      0,
      height + 0.55,
      -0.55,
      0.28,
      statusCageParts,
    );
    for (const part of statusCageParts) {
      part.computeWorldMatrix(true);
    }
    const mergedStatusCage = Mesh.MergeMeshes(statusCageParts, true, true, undefined, false, false);
    if (mergedStatusCage) {
      mergedStatusCage.name = "blast-gate-status-cage";
      mergedStatusCage.parent = root;
      mergedStatusCage.material = gateRibMat;
      mergedStatusCage.isPickable = false;
      this.ownedMeshes.push(mergedStatusCage);
    }

    const statusLamp = CreateSphere(
      "blast-gate-status-lamp",
      { diameter: 0.44, segments: 8 },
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

    // Crossed-quad radial welding spark-burst sprite (replaces chunky CreateBox bars!)
    const sparkParts: Mesh[] = [];
    for (let i = 0; i < 3; i += 1) {
      const quad = CreatePlane(
        `blast-gate-spark-${String(i)}`,
        { width: 1.65, height: 1.65 },
        this.scene,
      );
      quad.rotation.set(i === 2 ? 0.42 : 0.14, (i / 3) * Math.PI, i * 0.52);
      quad.computeWorldMatrix(true);
      sparkParts.push(quad);
    }
    const mergedSparks = Mesh.MergeMeshes(sparkParts, true, true, undefined, false, false);
    if (mergedSparks) {
      mergedSparks.name = "blast-gate-sparks-mesh";
      mergedSparks.parent = sparksNode;
      mergedSparks.material = sparkMat;
      mergedSparks.isPickable = false;
      this.includeInGlow(mergedSparks);
      this.ownedMeshes.push(mergedSparks);
    }

    return {
      root,
      leftLeaf,
      rightLeaf,
      statusLamp,
      statusMat,
      sparksNode,
      baseX: cx,
      baseY,
      baseZ: cz,
      halfSpan,
      lastOpen: null,
      lastTransformState: null,
    };
  }

  private buildNests(): void {
    const moundMat = this.makeLitMat("fb-nest-mound-mat", "#22262B", {
      specular: 0.16,
      maxLights: 3,
      bucket: this.nestFallbackMaterials,
    });
    const craterMat = this.makeLitMat("nest-crater-mat", "#161418", {
      diffuseTexture: this.textures?.mudSludgeDiffuse ?? null,
      specularHex: "#82A8BE",
      specularPower: 52,
      emissiveHex: "#1E0406",
      maxLights: 2,
      bucket: this.nestCraterFallbackMaterials,
    });
    const craterCoreMat = this.makeEmissiveMat("nest-crater-core-mat", "#CC2414", {
      alpha: 0.72,
      disableDepthWrite: true,
      bucket: this.nestCraterFallbackMaterials,
    });
    // Translucent additive magma-crimson core glow (replaces opaque lime-green sphere!)
    const coreMat = this.makeEmissiveMat("nest-core-glow-mat", "#FF3A18", {
      alpha: 0.3,
      alphaMode: Constants.ALPHA_ADD,
      disableDepthWrite: true,
      freeze: false,
    });
    this.nestCoreMat = coreMat;

    // The crater model is an open ring, so mud and bog water showed through its middle
    const craterFloorProto = CreateDisc(
      "nest-crater-floor-proto",
      { radius: 2.0, tessellation: 18 },
      this.scene,
    );
    craterFloorProto.parent = this.worldRoot;
    craterFloorProto.isVisible = false;
    craterFloorProto.isPickable = false;
    craterFloorProto.material = this.makeLitMat("nest-crater-floor-mat", "#1C1614", {
      diffuseTexture: this.textures?.concreteDiffuse ?? null,
      textureTintHex: "#2A2220",
      specular: 0.03,
      maxLights: 2,
    });
    this.ownedMeshes.push(craterFloorProto);

    for (const spawn of this.layout.nestSpawns) {
      const ny = sampleTerrainHeight(spawn.x, spawn.z);
      const root = new TransformNode(`nest-root-${spawn.id}`, this.scene);
      root.parent = this.worldRoot;
      root.position.set(spawn.x, ny - 0.08, spawn.z);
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
      this.addStaticShadowCaster(mound, spawn.x, spawn.z);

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

      // Soft additive magma-crimson bio-core halo visible through fog
      const coreGlow = CreateSphere(
        `nest-core-halo-${spawn.id}`,
        { diameter: 1.55, segments: 10 },
        this.scene,
      );
      coreGlow.parent = aliveGroup;
      coreGlow.position.y = 2.05;
      coreGlow.material = coreMat;
      coreGlow.isPickable = false;
      this.includeInGlow(coreGlow);
      this.ownedMeshes.push(coreGlow);

      // Instanced obsidian-crimson ground corruption apron radiating around the nest
      const apronBaseScale = 5.4;
      let corruptionApron: InstancedMesh | null = null;
      if (this.corruptionApronProto) {
        corruptionApron = this.corruptionApronProto.createInstance(
          `corruption-apron-nest-${spawn.id}`,
        );
        corruptionApron.parent = root;
        corruptionApron.position.set(0, 0.135, 0);
        corruptionApron.rotation.y = (spawn.x * 0.37 + spawn.z * 0.23) % (Math.PI * 2);
        corruptionApron.scaling.set(apronBaseScale, 1, apronBaseScale);
        corruptionApron.isPickable = false;
        this.ownedMeshes.push(corruptionApron);
      }

      // Destroyed smoking crimson-cracked obsidian crater remnant (swaps cleanly to sludge-nest-crater.glb)
      const craterRoot = new TransformNode(`nest-crater-root-${spawn.id}`, this.scene);
      craterRoot.parent = root;
      // The wreck of a nest that stood in a bog rises out of the water instead of drowning in it
      craterRoot.position.y = standingWaterDepth(this.layout.mudZones, spawn.x, spawn.z, ny);
      freezeNode(craterRoot);
      craterRoot.setEnabled(false);
      this.ownedNodes.push(craterRoot);

      const craterFloor = craterFloorProto.createInstance(`nest-crater-floor-${spawn.id}`);
      craterFloor.parent = craterRoot;
      craterFloor.position.y = 0.17;
      craterFloor.rotation.x = Math.PI * 0.5;
      freezeMesh(craterFloor);
      this.ownedMeshes.push(craterFloor);

      const craterMesh = CreateTorus(
        `nest-crater-${spawn.id}`,
        { diameter: 4.4, thickness: 0.82, tessellation: 14 },
        this.scene,
      );
      craterMesh.parent = craterRoot;
      craterMesh.position.y = 0.22;
      craterMesh.material = craterMat;
      freezeMesh(craterMesh);

      const craterCore = CreateDisc(
        `nest-crater-core-${spawn.id}`,
        { radius: 1.75, tessellation: 12 },
        this.scene,
      );
      craterCore.parent = craterRoot;
      craterCore.rotation.x = Math.PI * 0.5;
      craterCore.position.y = 0.24;
      craterCore.material = craterCoreMat;
      freezeMesh(craterCore);
      this.includeInGlow(craterCore);

      this.nestRigs.push({
        id: spawn.id,
        x: spawn.x,
        z: spawn.z,
        root,
        aliveGroup,
        craterRoot,
        craterFallbacks: [craterMesh, craterCore],
        craterInstance: null,
        craterUsingModel: false,
        coreGlow,
        corruptionApron,
        apronBaseScale,
        fallbacks,
        instance: null,
        usingModel: false,
        lastDestroyed: null,
        collapseUnfrozen: false,
        biomeActive: true,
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
      const by = sampleTerrainHeight(spawn.x, spawn.z);
      const root = new TransformNode(`barrel-root-${spawn.id}`, this.scene);
      root.parent = this.worldRoot;
      root.position.set(spawn.x, by, spawn.z);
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
        x: spawn.x,
        z: spawn.z,
        root,
        fallbacks: [body, band],
        instance: null,
        usingModel: false,
        lastExploded: null,
        culled: false,
        biomeActive: true,
        microSubmeshes: [],
        microCulled: false,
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
      alpha: 0.92,
    });
    const crateStencilTex = this.createCrateStencilTexture();
    const crateStencilMat = this.makeEmissiveMat("crate-stencil-mat", "#32D94E", {
      emissiveTexture: crateStencilTex,
      opacityTexture: crateStencilTex,
      alpha: crateStencilTex ? 0.52 : 0.22,
      disableDepthWrite: true,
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

    // Subtle recessed emerald latch-LED strip on front face of supply-crate.glb (replaces floating torus!)
    const crateBeaconProto = CreateBox(
      "crate-beacon-proto",
      { width: 0.26, height: 0.048, depth: 0.045 },
      this.scene,
    );
    crateBeaconProto.material = beaconMat;
    crateBeaconProto.isVisible = false;
    crateBeaconProto.isPickable = false;
    this.ownedMeshes.push(crateBeaconProto);

    // Grounded stenciled tactical supply-pad ring decal (1 draw call across all crates)
    const crateStencilProto = CreateGround(
      "crate-stencil-proto",
      { width: 2.45, height: 2.45, subdivisions: 1, updatable: false },
      this.scene,
    );
    crateStencilProto.material = crateStencilMat;
    crateStencilProto.isVisible = false;
    crateStencilProto.isPickable = false;
    this.excludeFromGlow(crateStencilProto);
    this.ownedMeshes.push(crateStencilProto);

    for (const spawn of this.layout.crateSpawns) {
      const cy = sampleTerrainHeight(spawn.x, spawn.z);
      const root = new TransformNode(`crate-root-${spawn.id}`, this.scene);
      root.parent = this.worldRoot;
      root.position.set(spawn.x, cy, spawn.z);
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

      const stencilRing = crateStencilProto.createInstance(`crate-stencil-${spawn.id}`);
      stencilRing.parent = root;
      stencilRing.position.y = 0.05;
      freezeMesh(stencilRing);
      this.ownedMeshes.push(stencilRing);

      const beaconRing = crateBeaconProto.createInstance(`crate-beacon-${spawn.id}`);
      beaconRing.parent = root;
      beaconRing.position.set(0, 0.68, -0.54);
      beaconRing.isPickable = false;
      this.ownedMeshes.push(beaconRing);

      this.crateRigs.push({
        id: spawn.id,
        x: spawn.x,
        z: spawn.z,
        root,
        beaconRing,
        fallbacks: [body, lid],
        instance: null,
        usingModel: false,
        lastAvailable: null,
        culled: false,
        biomeActive: true,
        microSubmeshes: [],
        microCulled: false,
      });
    }
  }

  private buildExtractionBeacon(): ExtractionRig {
    const ex = this.layout.extractionCenter.x;
    const ez = this.layout.extractionCenter.z;
    const ey = sampleTerrainHeight(ex, ez);
    const radius = this.layout.extractionCenter.radius;

    const root = new TransformNode("extraction-beacon-root", this.scene);
    root.parent = this.worldRoot;
    root.position.set(ex, ey + 0.04, ez);
    root.setEnabled(false);
    this.ownedNodes.push(root);

    // Ground-flush stenciled extraction perimeter ring (unfrozen mat for amber/cyan dynamic tinting)
    const ringStencilTex = this.createExtractionRingStencilTexture();
    const ringMat = this.makeEmissiveMat("extraction-ring-mat", "#F59E20", {
      opacityTexture: ringStencilTex,
      alpha: 0.88,
      alphaMode: Constants.ALPHA_ADD,
      disableDepthWrite: true,
      freeze: false,
    });
    const beamTex = this.createExtractionBeamTexture();
    const beamMat = this.makeEmissiveMat("extraction-beam-mat", "#3DE8FF", {
      opacityTexture: beamTex,
      alpha: EXTRACTION_BEAM_ALPHA,
      alphaMode: Constants.ALPHA_ADD,
      backFaceCulling: false,
      disableDepthWrite: true,
      freeze: false,
    });
    fadeConeOutline(beamMat);
    const flareFlameTex = this.createFlareFlameTexture();
    const flareMat = this.makeEmissiveMat("extraction-flare-mat", "#FF8A1F", {
      emissiveTexture: flareFlameTex,
      opacityTexture: flareFlameTex,
      alpha: 0.94,
      alphaMode: Constants.ALPHA_ADD,
      backFaceCulling: false,
      disableDepthWrite: true,
    });
    const flareSmokeTex = this.createFlareSmokeTexture();
    const flareSmokeMat = this.makeEmissiveMat("extraction-flare-smoke-mat", "#262B30", {
      emissiveTexture: flareSmokeTex,
      opacityTexture: flareSmokeTex,
      alpha: 0.44,
      backFaceCulling: false,
      disableDepthWrite: true,
    });

    const ringMesh = CreateGround(
      "extraction-zone-ring",
      { width: radius * 2.08, height: radius * 2.08, subdivisions: 1, updatable: false },
      this.scene,
    );
    ringMesh.parent = root;
    ringMesh.position.y = 0.036;
    ringMesh.material = ringMat;
    ringMesh.isPickable = false;
    this.includeInGlow(ringMesh);
    this.ownedMeshes.push(ringMesh);

    // Green pad marker at the open side door, shown once the chopper is down
    const boardingRing = CreateGround(
      "extraction-boarding-ring",
      { width: EXTRACTION_BOARDING_RADIUS * 2, height: EXTRACTION_BOARDING_RADIUS * 2 },
      this.scene,
    );
    boardingRing.parent = root;
    boardingRing.position.y = 0.05;
    boardingRing.material = this.makeEmissiveMat("extraction-boarding-ring-mat", "#4DFF9A", {
      opacityTexture: ringStencilTex,
      alpha: 0.95,
      alphaMode: Constants.ALPHA_ADD,
      disableDepthWrite: true,
    });
    boardingRing.isPickable = false;
    boardingRing.isVisible = false;
    this.includeInGlow(boardingRing);
    this.ownedMeshes.push(boardingRing);

    const beamMesh = CreateCylinder(
      "extraction-sky-beam",
      { height: 44, diameterTop: 3.4, diameterBottom: 5.4, tessellation: 20, cap: Mesh.NO_CAP },
      this.scene,
    );
    beamMesh.parent = root;
    beamMesh.position.y = 22;
    // It pulses in width later; starting uneven compiles the matching shader behind the loading screen
    beamMesh.scaling.set(0.99, 1, 0.99);
    beamMesh.material = beamMat;
    beamMesh.isPickable = false;
    this.excludeFromGlow(beamMesh);
    this.ownedMeshes.push(beamMesh);

    // 4 corner helipad-flare.glb tripod canisters + non-billboarded crossed-quad flames & rising dark smoke wisps
    const fbFlareBodyMat = this.makeLitMat("fb-flare-canister-mat", "#8C2218", {
      specular: 0.24,
      maxLights: 2,
      bucket: this.flareFallbackMaterials,
    });
    const fbFlareCanisterProto = CreateCylinder(
      "fb-flare-canister-proto",
      { height: 0.38, diameterTop: 0.12, diameterBottom: 0.2, tessellation: 8 },
      this.scene,
    );
    fbFlareCanisterProto.material = fbFlareBodyMat;
    fbFlareCanisterProto.isVisible = false;
    fbFlareCanisterProto.isPickable = false;
    this.flareFallbackProtos.push(fbFlareCanisterProto);

    const flameParts: Mesh[] = [];
    for (let q = 0; q < 2; q += 1) {
      const quad = CreatePlane(
        `extraction-flare-quad-${String(q)}`,
        { width: 0.56, height: 0.78 },
        this.scene,
      );
      quad.position.y = 0.34;
      quad.rotation.y = q * Math.PI * 0.5;
      quad.computeWorldMatrix(true);
      flameParts.push(quad);
    }
    const flareProto =
      Mesh.MergeMeshes(flameParts, true, true, undefined, false, false) ?? flameParts[0];
    if (!flareProto) {
      throw new Error("Failed to build extraction flare flame prototype");
    }
    flareProto.name = "extraction-flare-proto";
    flareProto.material = flareMat;
    flareProto.isVisible = false;
    flareProto.isPickable = false;
    this.includeInGlow(flareProto);
    this.ownedMeshes.push(flareProto);

    const smokeParts: Mesh[] = [];
    for (let q = 0; q < 2; q += 1) {
      const quad = CreatePlane(
        `extraction-flare-smoke-quad-${String(q)}`,
        { width: 0.72, height: 0.92 },
        this.scene,
      );
      quad.rotation.y = q * Math.PI * 0.5;
      quad.computeWorldMatrix(true);
      smokeParts.push(quad);
    }
    const smokeProto =
      Mesh.MergeMeshes(smokeParts, true, true, undefined, false, false) ?? smokeParts[0];
    if (!smokeProto) {
      throw new Error("Failed to build extraction flare smoke prototype");
    }
    smokeProto.name = "extraction-flare-smoke-proto";
    smokeProto.material = flareSmokeMat;
    smokeProto.isVisible = false;
    smokeProto.isPickable = false;
    this.excludeFromGlow(smokeProto);
    this.ownedMeshes.push(smokeProto);

    const flareRigs: ExtractionFlareRig[] = [];
    const flareMeshes: InstancedMesh[] = [];
    const flareSmokeSlots: FlareSmokeSlot[] = [];
    const flareAngles = [0.78, 2.35, 3.92, 5.5];
    for (let i = 0; i < flareAngles.length; i += 1) {
      const ang = flareAngles[i] ?? 0;
      const fx = Math.cos(ang) * 11.2;
      const fz = Math.sin(ang) * 11.2;
      const flareRoot = new TransformNode(`extraction-flare-root-${String(i)}`, this.scene);
      flareRoot.parent = root;
      flareRoot.position.set(fx, 0, fz);
      flareRoot.rotation.y = ang + Math.PI * 0.5;
      freezeNode(flareRoot);
      this.ownedNodes.push(flareRoot);

      const fbCanister = fbFlareCanisterProto.createInstance(`fb-flare-canister-${String(i)}`);
      fbCanister.parent = flareRoot;
      fbCanister.position.y = 0.19;
      freezeMesh(fbCanister);

      const flare = flareProto.createInstance(`extraction-flare-${String(i)}`);
      flare.parent = flareRoot;
      flare.position.set(0, 0.38, 0);
      flare.isPickable = false;
      this.ownedMeshes.push(flare);
      flareMeshes.push(flare);

      // 2 staggered rising dark smoke wisps per corner flare (8 instances = 1 draw call!)
      for (let s = 0; s < 2; s += 1) {
        const wisp = smokeProto.createInstance(`extraction-flare-smoke-${String(i)}-${String(s)}`);
        wisp.parent = flareRoot;
        wisp.position.set(0, 0.9 + s * 1.1, 0);
        wisp.isPickable = false;
        this.ownedMeshes.push(wisp);
        flareSmokeSlots.push({
          mesh: wisp,
          phase: i * 0.23 + s * 0.5,
          baseYaw: ang + s * 1.1,
          speed: 0.42 + (i % 2) * 0.06,
        });
      }

      flareRigs.push({
        index: i,
        worldX: ex + fx,
        worldZ: ez + fz,
        root: flareRoot,
        flameMesh: flare,
        fallbacks: [fbCanister],
        instance: null,
        usingModel: false,
        culled: false,
      });
    }

    // Descending military rescue gunship (extraction-chopper.glb with animated MainRotor & TailRotor)
    const chopperRoot = new TransformNode("extraction-chopper-root", this.scene);
    chopperRoot.parent = root;
    chopperRoot.position.set(this.chopperPose.x, this.chopperPose.y, this.chopperPose.z);
    chopperRoot.rotation.y = this.chopperPose.yaw;
    this.ownedNodes.push(chopperRoot);

    const fbChopperBodyMat = this.makeLitMat("fb-chopper-body-mat", "#2F3C30", {
      specular: 0.28,
      maxLights: 2,
      bucket: this.chopperFallbackMaterials,
    });
    const fbChopperRotorMat = this.makeLitMat("fb-chopper-rotor-mat", "#1B2126", {
      specular: 0.34,
      maxLights: 2,
      bucket: this.chopperFallbackMaterials,
    });
    const fbChopperBody = CreateBox(
      "fb-chopper-body",
      { width: 2.6, height: 2.1, depth: 6.4 },
      this.scene,
    );
    fbChopperBody.parent = chopperRoot;
    fbChopperBody.position.set(0, 1.45, 0);
    fbChopperBody.material = fbChopperBodyMat;
    fbChopperBody.isPickable = false;

    const fbChopperTail = CreateBox(
      "fb-chopper-tail",
      { width: 0.72, height: 0.72, depth: 5.2 },
      this.scene,
    );
    fbChopperTail.parent = chopperRoot;
    fbChopperTail.position.set(0, 1.7, -5.2);
    fbChopperTail.material = fbChopperBodyMat;
    fbChopperTail.isPickable = false;

    const fbChopperRotor = CreateBox(
      "fb-chopper-rotor",
      { width: 10.4, height: 0.08, depth: 0.38 },
      this.scene,
    );
    fbChopperRotor.parent = chopperRoot;
    fbChopperRotor.position.set(0, 3.25, 0.2);
    fbChopperRotor.material = fbChopperRotorMat;
    fbChopperRotor.isPickable = false;

    return {
      root,
      ringMesh,
      ringMat,
      boardingRing,
      beamMesh,
      beamMat,
      flareRigs,
      flareMeshes,
      flareSmokeSlots,
      chopperRoot,
      chopperFallbacks: [fbChopperBody, fbChopperTail, fbChopperRotor],
      chopperFallbackRotor: fbChopperRotor,
      chopperInstance: null,
      chopperUsingModel: false,
      mainRotor: null,
      tailRotor: null,
      lastVisible: null,
      lastInside: null,
    };
  }

  /**
   * Deterministic instanced Storm Rain Curtain (90 streaks = 1 draw call) +
   * Floating Ash/Ember Motes (28 glowing embers = 1 draw call).
   * Zero Math.random(), zero per-frame allocations — stepped purely from sim.visualTimeSec!
   */
  private buildWeatherEffects(): void {
    // 1. Angled Pacific Northwest Storm Rain Curtain (90 streaks = 1 draw call; toggled off in Hub Sunset & Daylight OP 02)
    const rainRoot = new TransformNode("toxic-rain-root", this.scene);
    rainRoot.parent = this.worldRoot;
    this.rainRoot = rainRoot;
    this.rainVisibleCached = true;
    this.ownedNodes.push(rainRoot);

    const rainTex = this.createRainStreakTexture();
    const rainMat = this.makeEmissiveMat("toxic-rain-streak-mat", "#B2DEF0", {
      emissiveTexture: rainTex,
      opacityTexture: rainTex,
      alpha: 0.34,
      alphaMode: Constants.ALPHA_ADD,
      backFaceCulling: false,
      disableDepthWrite: true,
    });
    const rainProto = CreatePlane("toxic-rain-proto", { width: 0.046, height: 1.72 }, this.scene);
    rainProto.material = rainMat;
    rainProto.isVisible = false;
    rainProto.isPickable = false;
    rainProto.applyFog = false;
    this.excludeFromGlow(rainProto);
    this.ownedMeshes.push(rainProto);

    const rainRng = createSeededRandom(77321);
    for (let i = 0; i < RAIN_STREAK_COUNT; i += 1) {
      const angle = (i / RAIN_STREAK_COUNT) * Math.PI * 2 + (rainRng() - 0.5) * 0.25;
      const radius = 3.5 + Math.sqrt(rainRng()) * 22.5;
      const phaseY = rainRng() * 20;
      const speed = 18 + rainRng() * 7;
      const streak = rainProto.createInstance(`toxic-rain-${String(i)}`);
      streak.parent = rainRoot;
      streak.isPickable = false;
      streak.rotation.set(0.16, angle, -0.11);
      const scaleH = 0.78 + rainRng() * 0.52;
      streak.scaling.set(1, scaleH, 1);
      this.ownedMeshes.push(streak);
      this.rainStreaks.push({ mesh: streak, angle, radius, phaseY, speed });
    }

    // 2. Delicate Floating Ash / Ember Sparks around Sludge Nests, Crater, Wrecks & Outpost Barracks
    // Uses ALPHA_ADD (Layer 2 material-sorted) so all 28 ember instances batch into 1 single draw call!
    const emberTex = this.createSoftEmberTexture();
    const emberMat = this.makeEmissiveMat("toxic-ember-mote-mat", "#FF8C2A", {
      emissiveTexture: emberTex,
      opacityTexture: emberTex,
      alpha: 0.72,
      alphaMode: Constants.ALPHA_ADD,
      backFaceCulling: false,
      disableDepthWrite: true,
    });
    const emberProto = CreatePlane(
      "toxic-ember-proto",
      { width: 0.055, height: 0.055 },
      this.scene,
    );
    emberProto.material = emberMat;
    emberProto.isVisible = false;
    emberProto.isPickable = false;
    this.ownedMeshes.push(emberProto);

    const emberAnchors: readonly {
      readonly x: number;
      readonly z: number;
      readonly spread: number;
    }[] = [
      ...this.layout.nestSpawns.map((n) => ({ x: n.x, z: n.z, spread: 8.5 })),
      { x: 0, z: 56, spread: 14 },
      { x: 14.5, z: -71.5, spread: 6.5 },
      ...this.layout.wreckedCars
        .filter((_, idx) => idx === 0 || idx === 1 || idx === 4)
        .map((w) => ({ x: w.x, z: w.z, spread: 3.2 })),
    ];
    const emberRng = createSeededRandom(88411);
    for (let i = 0; i < EMBER_MOTE_COUNT; i += 1) {
      const anchor = emberAnchors[i % emberAnchors.length] ?? { x: 0, z: 0, spread: 10 };
      const ang = emberRng() * Math.PI * 2;
      const dist = emberRng() * anchor.spread;
      const baseX = anchor.x + Math.cos(ang) * dist;
      const baseZ = anchor.z + Math.sin(ang) * dist;
      const baseY = sampleTerrainHeight(baseX, baseZ) + 0.35;
      const mote = emberProto.createInstance(`toxic-ember-${String(i)}`);
      mote.parent = this.worldRoot;
      mote.isPickable = false;
      const sc = 0.7 + emberRng() * 0.55;
      mote.scaling.set(sc, sc, sc);
      this.ownedMeshes.push(mote);
      this.emberMotes.push({
        mesh: mote,
        baseX,
        baseY,
        baseZ,
        phase: emberRng() * Math.PI * 2,
        speed: 0.45 + emberRng() * 0.5,
        driftFreq: 0.6 + emberRng() * 0.9,
        heightSpan: 2.6 + emberRng() * 2.2,
      });
    }

    // 3. Layered Volumetric Atmospheric Valley Mist Billboards & Ridge Curtains (36 soft feathered planes = 1 draw call!)
    const mistTex = this.createGroundMistTexture();
    const mistMat = this.makeEmissiveMat("toxic-ground-mist-mat", "#6A9EA6", {
      emissiveTexture: mistTex,
      opacityTexture: mistTex,
      alpha: 0.22,
      backFaceCulling: false,
      disableDepthWrite: true,
      freeze: false,
    });
    mistMat.alphaMode = Constants.ALPHA_COMBINE;
    mistMat.freeze();
    this.groundMistMat = mistMat;
    const mistProto = CreatePlane("toxic-ground-mist-proto", { width: 1, height: 1 }, this.scene);
    mistProto.material = mistMat;
    // The material only reads instance alpha when the plane itself has vertex colours
    mistProto.setVerticesData(VertexBuffer.ColorKind, new Float32Array(16).fill(1), false);
    mistProto.hasVertexAlpha = true;
    mistProto.registerInstancedBuffer("color", 4);
    mistProto.isVisible = false;
    mistProto.isPickable = false;
    this.excludeFromGlow(mistProto);
    this.ownedMeshes.push(mistProto);

    const mistRng = createSeededRandom(91237);
    const mudZones = this.layout.mudZones;
    for (let i = 0; i < GROUND_MIST_COUNT; i += 1) {
      let mx: number;
      let mz: number;
      let sx: number;
      let sy: number;
      let elev: number;
      if (i < 12 && mudZones.length > 0) {
        const zone = mudZones[i % mudZones.length];
        if (!zone) continue;
        const ang = mistRng() * Math.PI * 2;
        const rad = 0.25 + mistRng() * 0.55;
        mx = zone.x + Math.cos(ang) * zone.radiusX * rad;
        mz = zone.z + Math.sin(ang) * zone.radiusZ * rad;
        sx = 10.5 + mistRng() * 7.0;
        sy = 2.8 + mistRng() * 1.6;
        elev = 0.95 + mistRng() * 0.95;
      } else if (i < 24) {
        // Valley corridor & canyon-shoulder atmospheric ground mist across OP 01, OP 02, OP 03
        const side = i % 2 === 0 ? -1 : 1;
        mx = side * (8.5 + mistRng() * 18.0);
        mz = -26 + (i - 12) * 8.5 + (mistRng() - 0.5) * 4.5;
        sx = 12.0 + mistRng() * 8.0;
        sy = 3.4 + mistRng() * 2.0;
        elev = 1.4 + mistRng() * 1.4;
      } else if (i < 32) {
        // Tall mid-distance atmospheric ridge curtains softening silhouettes behind Church, Motel & pine ridges!
        const frac = (i - 24) / 7 - 0.5;
        mx = frac * 54 + (mistRng() - 0.5) * 6;
        mz = 24 + (i % 3) * 20 + (mistRng() - 0.5) * 8;
        sx = 22.0 + mistRng() * 14.0;
        sy = 7.5 + mistRng() * 4.2;
        elev = 3.8 + mistRng() * 2.4;
      } else {
        // Subtle sunset haze curtains framing Outpost Hub outer pine ridge (z in [-56..-38])
        const hubIdx = i - 32;
        mx = -20 + hubIdx * 13 + (mistRng() - 0.5) * 4;
        mz = -46 + (hubIdx % 2) * 6;
        sx = 16.0 + mistRng() * 8.0;
        sy = 5.2 + mistRng() * 2.2;
        elev = 2.8 + mistRng() * 1.4;
      }
      const my = sampleTerrainHeight(mx, mz) + elev;
      const mist = mistProto.createInstance(`toxic-ground-mist-${String(i)}`);
      mist.parent = this.worldRoot;
      mist.position.set(mx, my, mz);
      mist.rotation.set(0, mistRng() * Math.PI, 0);
      const tint = new Color4(1, 1, 1, 1);
      mist.instancedBuffers["color"] = tint;
      mist.isPickable = false;
      mist.scaling.set(sx, sy, 1);
      this.ownedMeshes.push(mist);
      this.groundMistSlots.push({
        mesh: mist,
        tint,
        baseX: mx,
        baseY: my,
        baseZ: mz,
        elevation: elev,
        phase: mistRng() * Math.PI * 2,
        driftX: 2.2 + mistRng() * 2.6,
        driftZ: 1.4 + mistRng() * 1.9,
        speed: 0.14 + mistRng() * 0.14,
        baseScaleX: sx,
        baseScaleY: sy,
      });
    }

    // 4. Pale storm-light breaks in the OP 01 overcast
    const op1Shafts = this.buildLightShafts(
      "op1-storm-light-shafts",
      "sludge-valley",
      "#9CCBD6",
      0.1,
      this.worldRoot,
      [
        { x: -19, z: -18, width: 9.2, length: 26 },
        { x: 21, z: 2, width: 11.3, length: 28 },
        { x: -23, z: 34, width: 10.5, length: 28 },
        { x: 25, z: 52, width: 12.6, length: 30 },
      ],
    );
    this.op1OnlyNodes.push(op1Shafts);
  }

  /**
   * One draw call of soft additive beams that face the camera and fade out as it approaches.
   * `peak` is the brightest a beam gets before tone mapping.
   */
  private buildLightShafts(
    name: string,
    skyBiome: SkyDomeBiomeId,
    tintHex: string,
    peak: number,
    parent: TransformNode,
    beams: readonly {
      readonly x: number;
      readonly z: number;
      readonly width: number;
      readonly length: number;
    }[],
  ): Mesh {
    const mat = this.makeEmissiveMat(`${name}-mat`, tintHex, {
      opacityTexture: this.getOrCreateVolumetricShaftTexture(),
      alpha: peak,
      alphaMode: Constants.ALPHA_ADD,
      backFaceCulling: false,
      disableDepthWrite: true,
    });
    const biomeId: BiomeId =
      skyBiome === "church-daylight"
        ? "church-damned"
        : skyBiome === "motel-sunrise"
          ? "neon-motel"
          : "sludge-valley";
    const sun = ATMOSPHERE_PRESETS[skyBiome];
    const mesh = CreatePlane(name, { size: 1 }, this.scene);
    mesh.parent = parent;
    mesh.material = mat;
    this.ownedMeshes.push(mesh);
    this.excludeFromGlow(mesh);
    this.lightShaftBatches.push(
      new LightShaftBatch(
        mesh,
        beams.map((beam) => ({
          ...beam,
          y: this.sampleBiomeHeight(beam.x, beam.z, biomeId) + beam.length * 0.36,
        })),
        { x: sun.sunDirX, y: sun.sunDirY, z: sun.sunDirZ },
      ),
    );
    return mesh;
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

    // 1. ThinInstance-Batched Dead Pines (dead-pine.glb: collapses all 18 clones into 1 batched prototype!)
    if (
      !this.pineBatchInstance &&
      this.pineMatrices &&
      this.pineMatrices.length > 0 &&
      this.catalog.isLoaded("dead-pine")
    ) {
      const inst = this.catalog.instantiate("dead-pine", {
        namePrefix: "glb-dead-pine-batch",
        doNotInstantiate: true,
        freezeWorldMatrix: false,
      });
      if (inst) {
        const childMeshes = inst.root.getChildMeshes(false);
        const hasMesh = childMeshes.some((m) => m instanceof Mesh);
        if (hasMesh) {
          inst.root.parent = this.worldRoot;
          for (const child of childMeshes) {
            if (!(child instanceof Mesh) || !/foliage/i.test(child.name)) continue;
            // The model catalog keeps the original geometry for later mounts
            child.makeGeometryUnique();
            roundFoliageNormals(child, 1.5, 0.55);
            liftVertexColors(child, 0.85, 0.3);
            const foliageMat = child.material;
            if (foliageMat instanceof StandardMaterial && foliageMat.twoSidedLighting) {
              foliageMat.unfreeze();
              foliageMat.twoSidedLighting = false;
              foliageMat.specularColor.set(0.02, 0.02, 0.02);
              foliageMat.freeze();
            }
          }
          this.applyThinInstanceBatchMatrices(inst, this.pineBatchData, {
            cullBatchId: "dead-pine",
            maxDistDefault: 96,
            maxDistCataclysm: 96,
            keepWithinDist: 12,
          });
          this.pineBatchInstance = inst;
          this.disposeFallbackResources(this.pineFallbackProtos, this.pineFallbackMaterials);
        } else {
          inst.dispose();
        }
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
        inst.root.scaling.set(0.84, 0.92, 0.84);
        inst.freeze();
        this.registerModelInstanceShadows(inst, rig.anchor.x, rig.anchor.z, {
          biomeHidden: !rig.biomeActive,
        });
        rig.instance = inst;
        rig.usingModel = true;
        rig.microSubmeshes = collectMicroSubmeshes(inst);
        this.unregisterAndDisposeFallbacks(rig.fallbacks);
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
        if (!rig.collapseUnfrozen) {
          inst.freeze();
        }
        this.registerModelInstanceShadows(inst, rig.x, rig.z, {
          biomeHidden: !rig.biomeActive,
        });
        rig.instance = inst;
        rig.usingModel = true;
        this.unregisterAndDisposeFallbacks(rig.fallbacks);
      }
      if (this.nestFallbackMaterials.length > 0 && this.nestRigs.every((rig) => rig.usingModel)) {
        this.disposeFallbackResources([], this.nestFallbackMaterials);
      }
    }

    // 4. Explosive Red Barrels (skip shadow casting on small barrels)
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
        rig.microSubmeshes = collectMicroSubmeshes(inst);
        this.unregisterAndDisposeFallbacks(rig.fallbacks);
      }
      if (
        (this.barrelFallbackProtos.length > 0 || this.barrelFallbackMaterials.length > 0) &&
        this.barrelRigs.every((rig) => rig.usingModel)
      ) {
        this.disposeFallbackResources(this.barrelFallbackProtos, this.barrelFallbackMaterials);
      }

      // 4b. Outpost Hub yard & repair-bay fuel drums (`explosive-barrel.glb` ThinInstance batch under hubClutterRoot!)
      if (!this.hubYardDrumBatchInstance && this.hubClutterRoot) {
        const inst = this.catalog.instantiate("explosive-barrel", {
          namePrefix: "glb-hub-yard-drums",
          doNotInstantiate: true,
          freezeWorldMatrix: false,
        });
        if (inst) {
          const hasMesh = inst.root.getChildMeshes(false).some((m) => m instanceof Mesh);
          if (hasMesh) {
            inst.root.parent = this.hubClutterRoot;
            const mats: number[] = [];
            const sc = new Vector3();
            const pos = new Vector3();
            const q = new Quaternion();
            const m = new Matrix();
            for (const [dx, dz, dyaw, dsc] of HUB_YARD_DRUM_PLACEMENTS) {
              const dy = sampleTerrainHeight(dx, dz);
              pushThinInstanceMatrix(mats, dx, dy, dz, 0, dyaw, 0, dsc, dsc, dsc, sc, pos, q, m);
            }
            this.applyThinInstanceBatchMatrices(
              inst,
              {
                matrices: new Float32Array(mats),
                positionsX: new Float32Array(0),
                positionsZ: new Float32Array(0),
                radii: new Float32Array(0),
              },
              { singleMeshName: "glb-hub-yard-drums-batch" },
            );
            this.hubYardDrumBatchInstance = inst;
            this.hubYardDrumsThinMesh?.setEnabled(false);
          } else {
            inst.dispose();
          }
        }
      }
    }

    // 5. Military Supply Crates (skip shadow casting on small crates; beaconRing stays on rig.root)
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
        rig.microSubmeshes = collectMicroSubmeshes(inst);
        this.unregisterAndDisposeFallbacks(rig.fallbacks);
      }
      if (
        (this.crateFallbackProtos.length > 0 || this.crateFallbackMaterials.length > 0) &&
        this.crateRigs.every((rig) => rig.usingModel)
      ) {
        this.disposeFallbackResources(this.crateFallbackProtos, this.crateFallbackMaterials);
      }

      // 5b. Range Ammo Bench scaled supply-crate.glb
      if (this.hubAmmoCrateRig && !this.hubAmmoCrateRig.usingModel) {
        const rig = this.hubAmmoCrateRig;
        const inst = this.catalog.instantiate("supply-crate", {
          namePrefix: "glb-hub-ammo-crate",
          freezeWorldMatrix: false,
        });
        if (inst) {
          inst.root.parent = rig.root;
          inst.root.position.set(0, 0, 0);
          inst.root.scaling.set(0.62, 0.58, 0.58);
          inst.freeze();
          rig.instance = inst;
          rig.usingModel = true;
          this.unregisterAndDisposeFallbacks(rig.fallbacks);
          if (this.hubAmmoFallbackMaterials.length > 0) {
            this.disposeFallbackResources([], this.hubAmmoFallbackMaterials);
          }
        }
      }

      // 5c. Outpost Hub yard stacked supply cases & generator swap (`supply-crate.glb` ThinInstance batch under hubClutterRoot!)
      if (!this.hubSupplyCrateBatchInstance && this.hubClutterRoot) {
        const inst = this.catalog.instantiate("supply-crate", {
          namePrefix: "glb-hub-supply-crates",
          doNotInstantiate: true,
          freezeWorldMatrix: false,
        });
        if (inst) {
          const hasMesh = inst.root.getChildMeshes(false).some((m) => m instanceof Mesh);
          if (hasMesh) {
            inst.root.parent = this.hubClutterRoot;
            const mats: number[] = [];
            const sc = new Vector3();
            const pos = new Vector3();
            const q = new Quaternion();
            const m = new Matrix();
            for (const [cx, cz, cyOff, cyaw, csc] of HUB_SUPPLY_CRATE_PLACEMENTS) {
              const cy = sampleTerrainHeight(cx, cz) + cyOff;
              pushThinInstanceMatrix(mats, cx, cy, cz, 0, cyaw, 0, csc, csc, csc, sc, pos, q, m);
            }
            this.applyThinInstanceBatchMatrices(
              inst,
              {
                matrices: new Float32Array(mats),
                positionsX: new Float32Array(0),
                positionsZ: new Float32Array(0),
                radii: new Float32Array(0),
              },
              { singleMeshName: "glb-hub-supply-crates-batch" },
            );
            this.hubSupplyCrateBatchInstance = inst;
            this.hubSupplyBoxesFallbackMesh?.setEnabled(false);
          } else {
            inst.dispose();
          }
        }
      }
    }

    // 5d. Outpost Hub foreground work-light stands (`fort-floodlight.glb` replacing stick-figure tripods!)
    if (
      this.hubWorklightInstances.length === 0 &&
      this.hubWorklightRoots.length > 0 &&
      this.catalog.isLoaded("fort-floodlight")
    ) {
      let placedWorklights = 0;
      for (let i = 0; i < this.hubWorklightRoots.length; i += 1) {
        const wlRoot = this.hubWorklightRoots[i];
        if (!wlRoot) continue;
        const inst = this.catalog.instantiate("fort-floodlight", {
          namePrefix: `glb-hub-worklight-${String(i)}`,
          freezeWorldMatrix: false,
        });
        if (!inst) continue;
        inst.root.parent = wlRoot;
        inst.root.position.set(0, 0, 0);
        inst.freeze();
        this.hubWorklightInstances.push(inst);
        placedWorklights += 1;
      }
      if (placedWorklights > 0) {
        this.hubWorklightsFallbackMesh?.setEnabled(false);
      }
    }

    // 6. Colossal Sludge Tendril Arches (prefer organic Hunyuan3D sludge-tendril-arch.glb over legacy tendril-arch.glb!)
    const tendrilArchModelId = this.catalog.isLoaded("sludge-tendril-arch")
      ? "sludge-tendril-arch"
      : this.catalog.isLoaded("tendril-arch")
        ? "tendril-arch"
        : null;
    if (tendrilArchModelId) {
      for (const rig of this.tendrilArchRigs) {
        if (rig.usingModel) continue;
        const inst = this.catalog.instantiate(tendrilArchModelId, {
          namePrefix: `glb-${rig.prop.id}`,
          freezeWorldMatrix: false,
        });
        if (!inst) continue;
        inst.root.parent = rig.root;
        inst.root.position.set(0, 0, 0);
        inst.freeze();
        this.registerModelInstanceShadows(inst, rig.prop.x, rig.prop.z, {
          excludeBoughs: true,
          biomeHidden: !rig.biomeActive,
        });
        rig.instance = inst;
        rig.usingModel = true;
        this.unregisterAndDisposeFallbacks(rig.fallbacks);
      }
      if (
        this.tendrilArchFallbackMaterials.length > 0 &&
        this.tendrilArchRigs.every((rig) => rig.usingModel)
      ) {
        this.disposeFallbackResources([], this.tendrilArchFallbackMaterials);
      }
    }

    // 7. Burned-out 80s Wrecked Cars
    if (this.catalog.isLoaded("wrecked-car")) {
      for (const rig of this.wreckRigs) {
        if (rig.usingModel) continue;
        const inst = this.catalog.instantiate("wrecked-car", {
          namePrefix: `glb-${rig.def.id}`,
          freezeWorldMatrix: false,
        });
        if (!inst) continue;
        inst.root.parent = rig.root;
        inst.root.position.set(0, 0, 0);
        inst.freeze();
        this.registerModelInstanceShadows(inst, rig.def.x, rig.def.z, {
          biomeHidden: !rig.biomeActive,
        });
        rig.instance = inst;
        rig.usingModel = true;
        rig.microSubmeshes = collectMicroSubmeshes(inst);
        this.unregisterAndDisposeFallbacks(rig.fallbacks);
      }
      if (
        (this.wreckFallbackProtos.length > 0 || this.wreckFallbackMaterials.length > 0) &&
        this.wreckRigs.every((rig) => rig.usingModel)
      ) {
        this.disposeFallbackResources(this.wreckFallbackProtos, this.wreckFallbackMaterials);
      }
    }

    // 8. Curved Weathered Burlap Sandbag Bunkers
    if (this.catalog.isLoaded("sandbag-bunker")) {
      for (const rig of this.sandbagRigs) {
        if (rig.usingModel) continue;
        const inst = this.catalog.instantiate("sandbag-bunker", {
          namePrefix: `glb-${rig.def.id}`,
          freezeWorldMatrix: false,
        });
        if (!inst) continue;
        inst.root.parent = rig.root;
        inst.root.position.set(0, 0, 0);
        inst.freeze();
        // Skip waist-high sandbag shadow casting to avoid 5k-tri / 4-draw shadow map bloat
        rig.instance = inst;
        rig.usingModel = true;
        rig.microSubmeshes = collectMicroSubmeshes(inst);
        this.unregisterAndDisposeFallbacks(rig.fallbacks);
      }
      if (
        (this.sandbagFallbackProtos.length > 0 || this.sandbagFallbackMaterials.length > 0) &&
        this.sandbagRigs.every((rig) => rig.usingModel)
      ) {
        this.disposeFallbackResources(this.sandbagFallbackProtos, this.sandbagFallbackMaterials);
      }

      // Swap Outpost Hub foreground uniform-cylinder sandbag stacks to real instanced sandbag-bunker.glb walls!
      if (this.hubFgSandbagInstances.length === 0 && this.hubFgSandbagRoots.length > 0) {
        let placedHubSandbags = 0;
        for (let i = 0; i < this.hubFgSandbagRoots.length; i += 1) {
          const sbRoot = this.hubFgSandbagRoots[i];
          if (!sbRoot) continue;
          const inst = this.catalog.instantiate("sandbag-bunker", {
            namePrefix: `glb-hub-fg-sandbag-${String(i)}`,
            freezeWorldMatrix: false,
          });
          if (!inst) continue;
          inst.root.parent = sbRoot;
          inst.root.position.set(0, 0, 0);
          inst.freeze();
          this.hubFgSandbagInstances.push(inst);
          placedHubSandbags += 1;
        }
        if (placedHubSandbags > 0 && this.hubFgSandbagStacksMesh) {
          // Hide smooth cylinder fallback while keeping the mesh node in scene for contract tests
          this.hubFgSandbagStacksMesh.setEnabled(false);
        }
      }
    }

    // 9. Outpost Barracks Mission Terminal
    if (
      this.barracksTerminalRig &&
      !this.barracksTerminalRig.usingModel &&
      this.catalog.isLoaded("barracks-terminal")
    ) {
      const rig = this.barracksTerminalRig;
      const termDef = this.layout.hubStations.barracks;
      const inst = this.catalog.instantiate("barracks-terminal", {
        namePrefix: "glb-barracks-terminal",
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = rig.root;
        inst.root.position.set(0, 0, 0);
        inst.freeze();
        this.registerModelInstanceShadows(inst, termDef.x, termDef.z);
        for (const child of inst.root.getChildMeshes(false)) {
          if (/screen|monitor|glow|lamp|holo|display/i.test(child.name)) {
            this.includeInGlow(child);
          }
        }
        rig.instance = inst;
        rig.usingModel = true;
        this.unregisterAndDisposeFallbacks(rig.fallbacks);
        if (this.barracksTerminalFallbackMaterials.length > 0) {
          this.disposeFallbackResources([], this.barracksTerminalFallbackMaterials);
        }
      }
    }

    // 10. Outpost Armory Class Locker (class-locker.glb)
    if (
      this.classLockerRig &&
      !this.classLockerRig.usingModel &&
      this.catalog.isLoaded("class-locker")
    ) {
      const rig = this.classLockerRig;
      const inst = this.catalog.instantiate("class-locker", {
        namePrefix: "glb-class-locker",
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = rig.root;
        inst.root.position.set(0, 0, 0);
        inst.freeze();
        this.registerModelInstanceShadows(inst, rig.x, rig.z);
        for (const child of inst.root.getChildMeshes(false)) {
          if (/badge|lamp|glow|strip|screen|led/i.test(child.name)) {
            this.includeInGlow(child);
          }
        }
        rig.instance = inst;
        rig.usingModel = true;
        this.unregisterAndDisposeFallbacks(rig.fallbacks);
        if (this.classLockerFallbackMaterials.length > 0) {
          this.disposeFallbackResources([], this.classLockerFallbackMaterials);
        }
      }
    }

    // 11. Tapered Concrete New Jersey Barriers (jersey-barrier.glb)
    if (this.catalog.isLoaded("jersey-barrier")) {
      for (const rig of this.barrierRigs) {
        if (rig.usingModel) continue;
        const inst = this.catalog.instantiate("jersey-barrier", {
          namePrefix: `glb-barrier-${rig.id}`,
          freezeWorldMatrix: false,
        });
        if (!inst) continue;
        inst.root.parent = rig.root;
        inst.root.position.set(0, 0, 0);
        inst.freeze();
        this.registerModelInstanceShadows(inst, rig.x, rig.z, {
          biomeHidden: !rig.biomeActive,
        });
        rig.instance = inst;
        rig.usingModel = true;
        rig.microSubmeshes = collectMicroSubmeshes(inst);
        this.unregisterAndDisposeFallbacks(rig.fallbacks);
      }
      if (
        this.barrierFallbackMaterials.length > 0 &&
        this.barrierRigs.every((rig) => rig.usingModel)
      ) {
        this.disposeFallbackResources([], this.barrierFallbackMaterials);
      }
    }

    // 12. Helipad Corner Road-Flare Tripod Canisters (helipad-flare.glb)
    if (this.extraction && this.catalog.isLoaded("helipad-flare")) {
      const flareRigs = this.extraction.flareRigs;
      for (const rig of flareRigs) {
        if (rig.usingModel) continue;
        const inst = this.catalog.instantiate("helipad-flare", {
          namePrefix: `glb-extraction-flare-${String(rig.index)}`,
          freezeWorldMatrix: false,
        });
        if (!inst) continue;
        inst.root.parent = rig.root;
        inst.root.position.set(0, 0, 0);
        inst.freeze();
        rig.instance = inst;
        rig.usingModel = true;
        this.unregisterAndDisposeFallbacks(rig.fallbacks);
      }
      if (
        (this.flareFallbackProtos.length > 0 || this.flareFallbackMaterials.length > 0) &&
        flareRigs.every((rig) => rig.usingModel)
      ) {
        this.disposeFallbackResources(this.flareFallbackProtos, this.flareFallbackMaterials);
      }
    }

    // 13. Descending Rescue Helicopter (extraction-chopper.glb w/ articulated MainRotor & TailRotor)
    if (
      this.extraction &&
      !this.extraction.chopperUsingModel &&
      this.catalog.isLoaded("extraction-chopper")
    ) {
      const ext = this.extraction;
      const inst = this.catalog.instantiate("extraction-chopper", {
        namePrefix: "glb-extraction-chopper",
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = ext.chopperRoot;
        inst.root.position.set(0, 0, 0);
        const childNodes = inst.root.getChildTransformNodes(false);
        const childMeshes = inst.root.getChildMeshes(false);
        const findRotor = (partName: string): TransformNode | null => {
          const suffix = `_${partName}`;
          const tn = childNodes.find((n) => n.name === partName || n.name.endsWith(suffix));
          if (tn) return tn;
          const meshNode = childMeshes.find((m) => m.name === partName || m.name.endsWith(suffix));
          return meshNode ?? null;
        };
        const mainRotor = findRotor("MainRotor");
        if (mainRotor) {
          mainRotor.rotationQuaternion = null;
        }
        const tailRotor = findRotor("TailRotor");
        if (tailRotor) {
          tailRotor.rotationQuaternion = null;
        }
        for (const child of childMeshes) {
          if (/beacon|light|lamp|searchlight|glow|nav/i.test(child.name)) {
            this.includeInGlow(child);
          }
        }
        ext.chopperInstance = inst;
        ext.chopperUsingModel = true;
        ext.mainRotor = mainRotor;
        ext.tailRotor = tailRotor;
        ext.chopperFallbackRotor = null;
        this.unregisterAndDisposeFallbacks(ext.chopperFallbacks);
        if (this.chopperFallbackMaterials.length > 0) {
          this.disposeFallbackResources([], this.chopperFallbackMaterials);
        }
      }
    }

    // 14. Destroyed Sludge Nest Blast Craters (sludge-nest-crater.glb)
    if (this.catalog.isLoaded("sludge-nest-crater")) {
      for (const rig of this.nestRigs) {
        if (rig.craterUsingModel) continue;
        const inst = this.catalog.instantiate("sludge-nest-crater", {
          namePrefix: `glb-nest-crater-${rig.id}`,
          freezeWorldMatrix: false,
        });
        if (!inst) continue;
        inst.root.parent = rig.craterRoot;
        inst.root.position.set(0, 0, 0);
        for (const child of inst.root.getChildMeshes(false)) {
          if (/magma|ember|fissure|core|glow|lava/i.test(child.name)) {
            this.includeInGlow(child);
          }
        }
        inst.freeze();
        rig.craterInstance = inst;
        rig.craterUsingModel = true;
        this.unregisterAndDisposeFallbacks(rig.craterFallbacks);
      }
      if (
        this.nestCraterFallbackMaterials.length > 0 &&
        this.nestRigs.every((rig) => rig.craterUsingModel)
      ) {
        this.disposeFallbackResources([], this.nestCraterFallbackMaterials);
      }
    }

    // 15. ThinInstance-Batched Mossy Basalt Boulders (mossy-boulder.glb: 1 mesh, 1 mat -> 1 draw call!)
    if (
      !this.boulderBatchInstance &&
      this.boulderMatrices &&
      this.boulderMatrices.length > 0 &&
      this.catalog.isLoaded("mossy-boulder")
    ) {
      const inst = this.catalog.instantiate("mossy-boulder", {
        namePrefix: "glb-mossy-boulder-batch",
        doNotInstantiate: true,
        freezeWorldMatrix: false,
      });
      if (inst) {
        const childMeshes = inst.root.getChildMeshes(false);
        const hasMesh = childMeshes.some((m) => m instanceof Mesh);
        if (hasMesh) {
          inst.root.parent = this.worldRoot;
          this.applyThinInstanceBatchMatrices(inst, this.boulderBatchData, {
            singleMeshName: "glb-mossy-boulder-batch",
            cullBatchId: "mossy-boulder",
            maxDistDefault: 88,
            maxDistCataclysm: 88,
            keepWithinDist: 10,
          });
          this.boulderBatchInstance = inst;
          this.unregisterAndDisposeFallbacks(this.boulderFallbackMeshes);
          this.disposeFallbackResources(this.boulderFallbackProtos, this.boulderFallbackMaterials);
        } else {
          inst.dispose();
        }
      }
    }

    // 16. ThinInstance-Batched Fallen Mossy Spruce Logs (fallen-log.glb: 1 mesh, 1 mat -> 1 draw call!)
    if (
      !this.fallenLogBatchInstance &&
      this.fallenLogMatrices &&
      this.fallenLogMatrices.length > 0 &&
      this.catalog.isLoaded("fallen-log")
    ) {
      const inst = this.catalog.instantiate("fallen-log", {
        namePrefix: "glb-fallen-log-batch",
        doNotInstantiate: true,
        freezeWorldMatrix: false,
      });
      if (inst) {
        const childMeshes = inst.root.getChildMeshes(false);
        const hasMesh = childMeshes.some((m) => m instanceof Mesh);
        if (hasMesh) {
          inst.root.parent = this.worldRoot;
          this.applyThinInstanceBatchMatrices(inst, this.fallenLogBatchData, {
            singleMeshName: "glb-fallen-log-batch",
            cullBatchId: "fallen-log",
            maxDistDefault: 82,
            maxDistCataclysm: 48,
            keepWithinDist: 10,
          });
          this.fallenLogBatchInstance = inst;
          this.disposeFallbackResources(
            this.fallenLogFallbackProtos,
            this.fallenLogFallbackMaterials,
          );
        } else {
          inst.dispose();
        }
      }
    }

    // 17. Outpost Hub Scientist NPC Leon Dorsey (npc-leon.glb — skeletal Idle clip or legacy articulated parts)
    if (this.leonNpcRig && !this.leonNpcRig.usingModel && this.catalog.isLoaded("npc-leon")) {
      const rig = this.leonNpcRig;
      const inst = this.catalog.instantiate("npc-leon", {
        namePrefix: "glb-npc-leon",
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = rig.root;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);

        const childNodes = inst.root.getChildTransformNodes(false);
        const childMeshes = inst.root.getChildMeshes(false);
        const hasSkeletalRig = inst.skeletons.length > 0 && inst.animationGroups.length > 0;
        if (hasSkeletalRig) {
          for (const group of inst.animationGroups) {
            group.stop();
          }
          for (const skeleton of inst.skeletons) {
            skeleton.needInitialSkinMatrix = false;
          }
          for (const child of childMeshes) {
            child.computeBonesUsingShaders = true;
            child.doNotSyncBoundingInfo = true;
          }
          rig.hasSkeletalRig = true;
          rig.animIdle = findAnimationGroup(inst.animationGroups, "Idle");
          rig.idlePlaying = false;
          rig.bodyPivot = null;
          rig.head = null;
          rig.armLeft = null;
          rig.armRight = null;
          if (rig.visibleCached === true && rig.animIdle) {
            rig.animIdle.play(true);
            rig.idlePlaying = true;
          }
        } else {
          const findAndDetach = (partName: string): TransformNode | null => {
            const suffix = `_${partName}`;
            const found =
              childNodes.find((n) => n.name === partName || n.name.endsWith(suffix)) ??
              childMeshes.find((m) => m.name === partName || m.name.endsWith(suffix)) ??
              null;
            if (found?.rotationQuaternion) {
              found.rotationQuaternion.toEulerAnglesToRef(found.rotation);
              found.rotationQuaternion = null;
            }
            return found;
          };

          rig.hasSkeletalRig = false;
          rig.animIdle = null;
          rig.idlePlaying = false;
          rig.bodyPivot = findAndDetach("BodyPivot");
          rig.head = findAndDetach("Head");
          rig.armLeft = findAndDetach("ArmL");
          rig.armRight = findAndDetach("ArmR");
        }

        for (const child of childMeshes) {
          const matName = child.material?.name ?? "";
          if (/LeonDatapadGlow|datapad|glow/i.test(matName) || /datapad|glow/i.test(child.name)) {
            this.includeInGlow(child);
          }
        }
        this.registerModelInstanceShadows(inst, rig.x, rig.z);

        rig.instance = inst;
        rig.usingModel = true;
        this.unregisterAndDisposeFallbacks(rig.fallbacks);
        if (this.leonFallbackMaterials.length > 0) {
          this.disposeFallbackResources([], this.leonFallbackMaterials);
        }
      }
    }

    // 18. OP 02 St. Godard's Gothic Church Hero Landmark (`landmark-church.glb`, 2 draw calls!)
    if (
      this.landmarkChurchRig &&
      !this.landmarkChurchRig.usingModel &&
      this.catalog.isLoaded("landmark-church")
    ) {
      const rig = this.landmarkChurchRig;
      const inst = this.catalog.instantiate("landmark-church", {
        namePrefix: "glb-landmark-church",
        freezeWorldMatrix: true,
      });
      if (inst) {
        inst.root.parent = rig.root;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        inst.freeze();
        rig.instance = inst;
        rig.usingModel = true;
        this.unregisterAndDisposeFallbacks(rig.fallbacks);
        this.registerModelInstanceShadows(inst, rig.x, rig.z, {
          biomeHidden: this.activeBiomeId !== "church-damned",
        });
        if (this.churchFallbackMaterials.length > 0) {
          this.disposeFallbackResources([], this.churchFallbackMaterials);
        }
      }
    }

    // 19. OP 03 Neon Motel Hunyuan3D Two-Story Weathered Motel Wings (`motel-wing.glb`, 4 instanced buildings!)
    if (
      this.op3MotelRoot &&
      this.op3MotelWingInstances.length === 0 &&
      this.catalog.isLoaded("motel-wing")
    ) {
      const motelBaseY = sampleTerrainHeightAnalytical(0, 36, "neon-motel");
      const wingSpecs: readonly {
        readonly name: string;
        readonly x: number;
        readonly z: number;
        readonly yaw: number;
        readonly sx: number;
        readonly sy: number;
        readonly sz: number;
      }[] = [
        // West & East courtyard wings with timber balconies facing inward toward central plaza
        {
          name: "glb-motel-wing-w",
          x: -21.8,
          z: 36.0,
          yaw: Math.PI * 0.5,
          sx: 1.72,
          sy: 1.0,
          sz: 0.84,
        },
        {
          name: "glb-motel-wing-e",
          x: 21.8,
          z: 36.0,
          yaw: -Math.PI * 0.5,
          sx: 1.72,
          sy: 1.0,
          sz: 0.84,
        },
        // North-West & North-East lobby wings framing the golden sunrise & obsidian tendril arch vista
        {
          name: "glb-motel-wing-nw",
          x: -16.8,
          z: 57.0,
          yaw: Math.PI,
          sx: 0.94,
          sy: 1.05,
          sz: 0.72,
        },
        { name: "glb-motel-wing-ne", x: 16.8, z: 57.0, yaw: Math.PI, sx: 0.94, sy: 1.05, sz: 0.72 },
      ];
      let placedWings = 0;
      for (const spec of wingSpecs) {
        const inst = this.catalog.instantiate("motel-wing", {
          namePrefix: spec.name,
          freezeWorldMatrix: false,
        });
        if (!inst) continue;
        inst.root.parent = this.op3MotelRoot;
        inst.root.position.set(spec.x, motelBaseY - 0.16, spec.z);
        inst.root.rotation.set(0, spec.yaw, 0);
        inst.root.scaling.set(spec.sx, spec.sy, spec.sz);
        inst.freeze();
        this.registerModelInstanceShadows(inst, spec.x, spec.z, {
          biomeHidden: this.activeBiomeId !== "neon-motel",
        });
        this.op3MotelWingInstances.push(inst);
        placedWings += 1;
      }
      if (placedWings > 0) {
        // Hide boxy procedural stucco slabs & flat orange rectangle windows while preserving mesh nodes for test contracts
        if (this.op3MotelBuildingsMesh) {
          this.op3MotelBuildingsMesh.setEnabled(false);
          this.removeStaticShadowCaster(this.op3MotelBuildingsMesh);
        }
        this.op3MotelAwningsMesh?.setEnabled(false);
        this.op3MotelWindowsMesh?.setEnabled(false);
      }
    }

    // 20. Biome-Aware Hunyuan3D Rugged Mossy Basalt Cliff Embankments (`cliff-boulder.glb`, 1 ThinInstance draw call!)
    if (!this.cliffBoulderBatchInstance && this.catalog.isLoaded("cliff-boulder")) {
      this.cliffBoulderBatchData = this.buildCliffBoulderMatrices(this.layout);
      if (this.cliffBoulderBatchData.matrices && this.cliffBoulderBatchData.matrices.length > 0) {
        const inst = this.catalog.instantiate("cliff-boulder", {
          namePrefix: "glb-cliff-boulder-batch",
          doNotInstantiate: true,
          freezeWorldMatrix: false,
        });
        if (inst) {
          const hasMesh = inst.root.getChildMeshes(false).some((m) => m instanceof Mesh);
          if (hasMesh) {
            inst.root.parent = this.worldRoot;
            this.applyThinInstanceBatchMatrices(inst, this.cliffBoulderBatchData, {
              singleMeshName: "glb-cliff-boulder-batch",
              cullBatchId: "cliff-boulder",
              maxDistDefault: 145,
              maxDistCataclysm: 145,
              keepWithinDist: 16,
              farMesh: CLIFF_FAR_MESH,
            });
            this.cliffBoulderBatchInstance = inst;
            // Visually supersede procedural flat-shaded OP 02 cliff cylinders while preserving thinInstanceCount for test contracts
            const op2CliffBatch = this.cullableThinBatches.get("op2-cliff-escarpments");
            if (op2CliffBatch) {
              op2CliffBatch.supersededByModel = true;
            }
            if (this.op2CliffProtoMesh) {
              this.op2CliffProtoMesh.isVisible = false;
            }
          } else {
            inst.dispose();
          }
        }
      }
    }

    // 21. Monumental Framing Hunyuan3D Obsidian-Crimson Sludge Tendril Arches (`sludge-tendril-arch.glb`, 1 ThinInstance draw call!)
    if (!this.sludgeArchBatchInstance && this.catalog.isLoaded("sludge-tendril-arch")) {
      this.sludgeArchBatchData = this.buildSludgeArchHorizonMatrices(this.layout);
      if (this.sludgeArchBatchData.matrices && this.sludgeArchBatchData.matrices.length > 0) {
        const inst = this.catalog.instantiate("sludge-tendril-arch", {
          namePrefix: "glb-sludge-arch-horizon-batch",
          doNotInstantiate: true,
          freezeWorldMatrix: false,
        });
        if (inst) {
          const hasMesh = inst.root.getChildMeshes(false).some((m) => m instanceof Mesh);
          if (hasMesh) {
            inst.root.parent = this.worldRoot;
            this.applyThinInstanceBatchMatrices(inst, this.sludgeArchBatchData, {
              singleMeshName: "glb-sludge-arch-horizon-batch",
              cullBatchId: "sludge-tendril-arch-horizon",
              maxDistDefault: 165,
              maxDistCataclysm: 165,
              keepWithinDist: 20,
              farMesh: ARCH_FAR_MESH,
            });
            this.sludgeArchBatchInstance = inst;
          } else {
            inst.dispose();
          }
        }
      }
    }

    // 22. Outpost Hub Weathered Corrugated Barracks (`hub-barracks.glb`, full KTX2 PBR!)
    if (
      !this.hubBarracksInstance &&
      this.hubBarracksGlbRoot &&
      this.catalog.isLoaded("hub-barracks")
    ) {
      const inst = this.catalog.instantiate("hub-barracks", {
        namePrefix: "glb-hub-barracks",
        freezeWorldMatrix: false,
      });
      if (inst) {
        inst.root.parent = this.hubBarracksGlbRoot;
        inst.root.position.set(0, 0, 0);
        inst.root.rotation.set(0, 0, 0);
        inst.freeze();
        this.registerModelInstanceShadows(inst, 19.0, -70.0);
        this.hubBarracksInstance = inst;
        for (const fbMesh of this.hubBarracksFallbackMeshes) {
          fbMesh.setEnabled(false);
          this.removeStaticShadowCaster(fbMesh);
        }
        const by = sampleTerrainHeight(15.0, -71.5);
        if (this.hubBarracksWestSignRoot) {
          this.hubBarracksWestSignRoot.unfreezeWorldMatrix();
          this.hubBarracksWestSignRoot.position.set(14.32, by + 4.35, -70.5);
          refreezeSubtree(this.hubBarracksWestSignRoot);
        }
        if (this.hubBarracksSouthSignRoot) {
          this.hubBarracksSouthSignRoot.unfreezeWorldMatrix();
          this.hubBarracksSouthSignRoot.position.set(16.4, by + 4.35, -75.78);
          refreezeSubtree(this.hubBarracksSouthSignRoot);
        }
      }
    }

    // 23. Instanced Military Ordnance Crate & Drum Clusters (`mil-crate-cluster.glb`, Hub yard + OP 01/02/03 exteriors!)
    if (this.catalog.isLoaded("mil-crate-cluster")) {
      if (this.hubMilCrateInstances.length === 0 && this.hubMilCrateRoots.length > 0) {
        let placedHubCrates = 0;
        for (let i = 0; i < this.hubMilCrateRoots.length; i += 1) {
          const crateRoot = this.hubMilCrateRoots[i];
          if (!crateRoot) continue;
          const inst = this.catalog.instantiate("mil-crate-cluster", {
            namePrefix: `glb-hub-mil-crate-${String(i)}`,
            freezeWorldMatrix: false,
          });
          if (!inst) continue;
          inst.root.parent = crateRoot;
          inst.root.position.set(0, 0, 0);
          inst.freeze();
          this.hubMilCrateInstances.push(inst);
          placedHubCrates += 1;
        }
        if (placedHubCrates > 0) {
          // Hide flat boxy green Hub crate & yard pallet fallbacks while preserving mesh nodes for contract tests
          this.hubFgSupplyCratesMesh?.setEnabled(false);
          this.hubFgSupplyCrateLidsMesh?.setEnabled(false);
          this.hubYardPalletTarpsMesh?.setEnabled(false);
          this.hubYardPalletSkidsMesh?.setEnabled(false);
        }
      }

      if (this.exteriorMilCrateInstances.length === 0 && this.exteriorMilCrateEntries.length > 0) {
        for (let i = 0; i < this.exteriorMilCrateEntries.length; i += 1) {
          const entry = this.exteriorMilCrateEntries[i];
          if (!entry) continue;
          const inst = this.catalog.instantiate("mil-crate-cluster", {
            namePrefix: `glb-ext-mil-crate-${String(i)}`,
            freezeWorldMatrix: false,
          });
          if (!inst) continue;
          inst.root.parent = entry.root;
          inst.root.position.set(0, 0, 0);
          inst.freeze();
          this.exteriorMilCrateInstances.push(inst);
        }
      }
    }
  }

  sync(sim: SludgeSquadSimulation): void {
    if (this.disposed || !this.built || !this.blastGate || !this.extraction) {
      return;
    }

    // Auto-switch biome terrain & landmark roots when Operation biome changes
    if (sim.world.biomeId !== this.activeBiomeId) {
      this.rebuildForBiome(sim.world);
    }

    // Auto-sync 5-biome sky dome, IBL cubemap, fog, puddle reflections & lighting
    const isHub = sim.mode === "hub";
    const cataclysmActive =
      !isHub && (sim.cataclysmStormActive || sim.sludgeEyePhase === "cataclysm");
    this.setAtmospherePreset(sim.operationId, { hubMode: isHub, cataclysmActive });

    const gate = this.blastGate;
    const extraction = this.extraction;

    if (sim.worldRevision !== this.lastWorldRevision) {
      this.lastWorldRevision = sim.worldRevision;
      gate.lastOpen = null;
      gate.lastTransformState = null;
      extraction.lastVisible = null;
      extraction.lastInside = null;
      if (this.hubGate) {
        this.hubGate.lastClosed = null;
        this.hubGate.lastSlideFactor = -1;
      }
      this.hubInteriorVisible = null;
      if (this.leonNpcRig) {
        this.leonNpcRig.visibleCached = null;
      }
      for (const nest of this.nestRigs) nest.lastDestroyed = null;
      for (const barrel of this.barrelRigs) barrel.lastExploded = null;
      for (const crate of this.crateRigs) crate.lastAvailable = null;
    }

    const t = sim.visualTimeSec;
    const veh = sim.vehicle;

    // 0a. Deterministic storm lightning flashes — strictly gated to sludge-valley & cataclysm-crimson (0 extra lights!)
    const activeSkyBiome = this.currentSkyBiome ?? "sludge-valley";
    const preset = ATMOSPHERE_PRESETS[activeSkyBiome];
    const lightningFlash = preset.stormLightning ? computeStormLightningFlash(t) : 0;
    if (lightningFlash > 0.001) {
      this.lightningActive = true;
      this.moonLight.intensity = preset.moonIntensity + lightningFlash * 1.29;
      this.ambientLight.intensity = preset.ambientIntensity + lightningFlash * 0.28;
      const fogBlend = lightningFlash * 0.42;
      const flashR = activeSkyBiome === "cataclysm-crimson" ? 0.88 : 0.498;
      const flashG = activeSkyBiome === "cataclysm-crimson" ? 0.34 : 0.706;
      const flashB = activeSkyBiome === "cataclysm-crimson" ? 0.28 : 0.784;
      this.scene.fogColor.set(
        preset.fogR + (flashR - preset.fogR) * fogBlend,
        preset.fogG + (flashG - preset.fogG) * fogBlend,
        preset.fogB + (flashB - preset.fogB) * fogBlend,
      );
    } else if (this.lightningActive) {
      this.lightningActive = false;
      this.moonLight.intensity = preset.moonIntensity;
      this.ambientLight.intensity = preset.ambientIntensity;
      this.scene.fogColor.set(preset.fogR, preset.fogG, preset.fogB);
    }

    const eye = this.scene.activeCamera?.globalPosition;
    if (eye) {
      for (let i = 0; i < this.lightShaftBatches.length; i += 1) {
        const batch = this.lightShaftBatches[i];
        if (!batch?.mesh.isEnabled()) continue;
        // OP 01 content stays enabled behind the hub, but its storm beams must not show there
        if (isHub === (batch.mesh === this.hubOnlyShaftMesh)) batch.update(eye.x, eye.y, eye.z);
        else batch.mesh.isVisible = false;
      }
    }

    // 0a1. Deterministic Neon MOTEL tube flicker & drifting sunrise ash motes when OP 03 is active (zero allocations!)
    if (this.op3MotelRoot?.isEnabled()) {
      if (this.motelNeonMat) {
        const flickerWave = Math.sin(t * 23.0) * Math.sin(t * 7.3);
        const buzzDip = flickerWave > 0.86 ? 0.72 : 0.94 + Math.sin(t * 5.2) * 0.06;
        if (this.motelNeonMat.emissiveTexture) {
          this.motelNeonMat.emissiveTexture.level = buzzDip;
          const tubeLift = (buzzDip - 0.72) * 0.06;
          this.motelNeonMat.emissiveColor.set(0, tubeLift * 0.8, tubeLift);
        } else {
          this.motelNeonMat.emissiveColor.set(0.1 * buzzDip, 0.78 * buzzDip, buzzDip);
        }
      }
      if (this.op3AshProto && this.op3AshMatrices && this.op3AshSlots.length > 0) {
        const buf = this.op3AshMatrices;
        for (let i = 0; i < this.op3AshSlots.length; i += 1) {
          const slot = this.op3AshSlots[i];
          if (!slot) continue;
          const rise =
            (((t * slot.speed + slot.phase * 1.4) % slot.heightSpan) + slot.heightSpan) %
            slot.heightSpan;
          this.ashPosScratch.set(
            slot.baseX + Math.sin(t * slot.driftFreq + slot.phase) * 2.2,
            slot.baseY + rise * 0.75,
            slot.baseZ + Math.cos(t * slot.driftFreq * 0.78 + slot.phase) * 2.2,
          );
          this.ashScaleScratch.set(slot.scale, slot.scale, slot.scale);
          Quaternion.FromEulerAnglesToRef(
            t * 0.8 + slot.phase,
            t * 1.3 + slot.phase,
            0.4,
            this.ashQuatScratch,
          );
          Matrix.ComposeToRef(
            this.ashScaleScratch,
            this.ashQuatScratch,
            this.ashPosScratch,
            this.ashMatScratch,
          );
          this.ashMatScratch.copyToArray(buf, i * 16);
        }
        this.op3AshProto.thinInstanceBufferUpdated("matrix");
      }
      if (this.op3EmberProto && this.op3EmberMatrices && this.op3EmberSlots.length > 0) {
        const eBuf = this.op3EmberMatrices;
        for (let i = 0; i < this.op3EmberSlots.length; i += 1) {
          const slot = this.op3EmberSlots[i];
          if (!slot) continue;
          const rise =
            (((t * slot.speed + slot.phase * 1.6) % slot.heightSpan) + slot.heightSpan) %
            slot.heightSpan;
          this.ashPosScratch.set(
            slot.baseX + Math.sin(t * slot.driftFreq + slot.phase) * 1.85,
            slot.baseY + rise * 0.72,
            slot.baseZ + Math.cos(t * slot.driftFreq * 0.85 + slot.phase) * 1.85,
          );
          const pulseScale = slot.scale * (0.82 + 0.28 * Math.sin(t * 7.5 + slot.phase));
          this.ashScaleScratch.set(pulseScale, pulseScale, pulseScale);
          Quaternion.FromEulerAnglesToRef(0, t * 1.2 + slot.phase, 0, this.ashQuatScratch);
          Matrix.ComposeToRef(
            this.ashScaleScratch,
            this.ashQuatScratch,
            this.ashPosScratch,
            this.ashMatScratch,
          );
          this.ashMatScratch.copyToArray(eBuf, i * 16);
        }
        this.op3EmberProto.thinInstanceBufferUpdated("matrix");
      }
    }

    // 0b. Living obsidian-crimson sludge UV counter-scroll & arterial ember pulse (puddleMat stays frozen!)
    if (this.textures?.mudSludgeDiffuse) {
      this.textures.mudSludgeDiffuse.uOffset = (t * 0.018) % 1;
      this.textures.mudSludgeDiffuse.vOffset = (t * 0.011) % 1;
    }
    if (this.textures?.mudSludgeBump) {
      this.textures.mudSludgeBump.uOffset = (-t * 0.014) % 1;
      this.textures.mudSludgeBump.vOffset = (t * 0.016) % 1;
    }
    if (this.mudSludgeMat) {
      const emberPulse = 0.5 + 0.5 * Math.sin(t * 1.9);
      this.mudSludgeMat.emissiveColor.set(
        0.08 + emberPulse * 0.09,
        0.01 + emberPulse * 0.015,
        0.014 + emberPulse * 0.012,
      );
    }

    // 0. Texel-snapped PCF shadow frustum centering & distance-culled static shadow casters
    const focusX = sim.player.inVehicle ? veh.x : sim.player.x;
    const focusY = sim.player.inVehicle ? veh.y : sim.player.y;
    const focusZ = sim.player.inVehicle ? veh.z : sim.player.z;
    const focusYaw = sim.player.inVehicle ? veh.yaw : sim.player.yaw;
    this.updateShadowFrustum(focusX, focusY, focusZ, focusYaw, cataclysmActive);

    const activeCam = this.scene.activeCamera;
    const activeCamPos = activeCam?.position;
    const cullX = activeCamPos ? activeCamPos.x : focusX;
    const cullZ = activeCamPos ? activeCamPos.z : focusZ;
    let camFwdX = Math.sin(focusYaw);
    let camFwdZ = Math.cos(focusYaw);
    let camLevelness = 1;
    if (activeCam) {
      activeCam.getDirectionToRef(Vector3.Forward(), this.camFwdScratch);
      const fl = Math.hypot(this.camFwdScratch.x, this.camFwdScratch.z);
      if (fl > 0.001) {
        camFwdX = this.camFwdScratch.x / fl;
        camFwdZ = this.camFwdScratch.z / fl;
      }
      camLevelness = fl;
    }
    this.updateThinInstanceBatchCulling(
      cullX,
      cullZ,
      camFwdX,
      camFwdZ,
      camLevelness,
      cataclysmActive,
    );

    const warmup = this.shaderWarmupActive;
    const propCullDistSq = isHub
      ? PROP_CULL_DIST_HUB_SQ
      : cataclysmActive
        ? PROP_CULL_DIST_CATACLYSM_SQ
        : PROP_CULL_DIST_DEFAULT_SQ;
    const smallPropCullDistSq = isHub
      ? PROP_CULL_DIST_HUB_SQ
      : cataclysmActive
        ? PROP_CULL_DIST_CATACLYSM_SMALL_SQ
        : PROP_CULL_DIST_DEFAULT_SQ;
    const microCullDistSq = cataclysmActive
      ? MICRO_SUBMESH_CULL_DIST_CATACLYSM_SQ
      : MICRO_SUBMESH_CULL_DIST_DEFAULT_SQ;

    const syncMicroLod = (
      rig: { microSubmeshes: AbstractMesh[]; microCulled: boolean },
      distSq: number,
    ): void => {
      if (rig.microSubmeshes.length === 0) return;
      const microTooFar = !warmup && distSq > microCullDistSq;
      if (rig.microCulled !== microTooFar) {
        rig.microCulled = microTooFar;
        for (let m = 0; m < rig.microSubmeshes.length; m += 1) {
          rig.microSubmeshes[m]?.setEnabled(!microTooFar);
        }
      }
    };

    // 0a2. Distance-cull far fog-occluded valley .glb prop rigs (88m/40m Cataclysm, 58m Hub, 88m default) + micro-submesh LOD
    for (let i = 0; i < this.wreckRigs.length; i += 1) {
      const rig = this.wreckRigs[i];
      if (!rig || !rig.biomeActive) continue;
      const dx = rig.def.x - cullX;
      const dz = rig.def.z - cullZ;
      const distSq = dx * dx + dz * dz;
      const tooFar = !warmup && distSq > propCullDistSq;
      if (rig.culled !== tooFar) {
        rig.culled = tooFar;
        rig.root.setEnabled(!tooFar);
      }
      if (!tooFar) syncMicroLod(rig, distSq);
    }
    for (let i = 0; i < this.sandbagRigs.length; i += 1) {
      const rig = this.sandbagRigs[i];
      if (!rig || !rig.biomeActive) continue;
      const dx = rig.def.x - cullX;
      const dz = rig.def.z - cullZ;
      const distSq = dx * dx + dz * dz;
      const tooFar = !warmup && distSq > smallPropCullDistSq;
      if (rig.culled !== tooFar) {
        rig.culled = tooFar;
        rig.root.setEnabled(!tooFar);
      }
      if (!tooFar) syncMicroLod(rig, distSq);
    }
    for (let i = 0; i < this.barrierRigs.length; i += 1) {
      const rig = this.barrierRigs[i];
      if (!rig || !rig.biomeActive) continue;
      const dx = rig.x - cullX;
      const dz = rig.z - cullZ;
      const distSq = dx * dx + dz * dz;
      const tooFar = !warmup && distSq > smallPropCullDistSq;
      if (rig.culled !== tooFar) {
        rig.culled = tooFar;
        rig.root.setEnabled(!tooFar);
      }
      if (!tooFar) syncMicroLod(rig, distSq);
    }
    for (let i = 0; i < this.tendrilArchRigs.length; i += 1) {
      const rig = this.tendrilArchRigs[i];
      if (!rig || !rig.biomeActive) continue;
      const dx = rig.prop.x - cullX;
      const dz = rig.prop.z - cullZ;
      const tooFar = !warmup && dx * dx + dz * dz > propCullDistSq;
      if (rig.culled !== tooFar) {
        rig.culled = tooFar;
        rig.root.setEnabled(!tooFar);
        for (let a = 0; a < rig.aprons.length; a += 1) {
          rig.aprons[a]?.setEnabled(!tooFar);
        }
      }
    }

    // 0b. Cull Zone 1 Hub interior props (Barracks terminal, CRT screen, lockers, ammo bench, signs, clutter, Leon NPC, Hub sandbags)
    // whenever outside Hub mode (stays enabled in Hub mode and during Hub shader warmup; exterior walls, gates, and floodlights stay visible)
    if (this.hubInteriorRoot) {
      const showHubInterior = sim.mode === "hub";
      if (this.hubInteriorVisible !== showHubInterior) {
        this.hubInteriorVisible = showHubInterior;
        this.hubInteriorRoot.setEnabled(showHubInterior);
      }
    }

    // 0c. Scientist NPC Leon Dorsey (visible in Outpost Hub only, skeletal Idle clip or legacy subtle breathing)
    if (this.leonNpcRig) {
      const showLeon = sim.mode === "hub";
      if (this.leonNpcRig.visibleCached !== showLeon) {
        this.leonNpcRig.visibleCached = showLeon;
        this.leonNpcRig.root.setEnabled(showLeon);
        if (!showLeon && this.leonNpcRig.idlePlaying) {
          this.leonNpcRig.animIdle?.stop();
          this.leonNpcRig.idlePlaying = false;
        }
      }
      if (showLeon) {
        if (this.leonNpcRig.hasSkeletalRig) {
          if (this.leonNpcRig.animIdle && !this.leonNpcRig.idlePlaying) {
            this.leonNpcRig.animIdle.play(true);
            this.leonNpcRig.idlePlaying = true;
          }
        } else {
          const breath = Math.sin(t * 1.65);
          const glance = Math.sin(t * 0.65);
          if (this.leonNpcRig.bodyPivot) {
            this.leonNpcRig.bodyPivot.rotation.set(breath * 0.024, 0, Math.sin(t * 0.85) * 0.016);
          }
          if (this.leonNpcRig.head) {
            this.leonNpcRig.head.rotation.set(
              0.04 + Math.sin(t * 1.15) * 0.055,
              glance * 0.14,
              Math.sin(t * 0.72) * 0.025,
            );
          }
          if (this.leonNpcRig.armLeft) {
            this.leonNpcRig.armLeft.rotation.set(-0.14 + Math.sin(t * 1.3) * 0.04, 0, 0);
          }
          if (this.leonNpcRig.armRight) {
            this.leonNpcRig.armRight.rotation.set(Math.sin(t * 1.1 + 1.2) * 0.035, 0, 0);
          }
        }
      }
    }

    // 1. Maverick Headlight PointLight follows front bullbar on 3D terrain (never toggle setEnabled -> 0 light-dirty thrash)
    const hFx = Math.sin(veh.yaw);
    const hFz = Math.cos(veh.yaw);
    this.headlightGlowLight.position.set(veh.x + hFx * 3.8, veh.y + 1.4, veh.z + hFz * 3.8);
    this.headlightGlowLight.intensity = veh.disabledSec <= 0 ? 1.5 : 0;

    // 2. Dynamic FX PointLight (permanently enabled, restricted to ground/road/pads; animate intensity only!)
    const latestExplosion =
      sim.explosions.length > 0 ? sim.explosions[sim.explosions.length - 1] : undefined;
    const thunderFlameFiring =
      veh.kind === "thunder" &&
      (veh.turretCooldownSec > 0 ||
        veh.empFlashSec > 0 ||
        sim.tracers.some((tr) => tr.colorHex.toUpperCase() === "#FF6A1A"));
    // Scan nearby burning zombies (zero allocations!) so flaming hordes cast warm flickering firelight onto wet mud!
    let burningCount = 0;
    let burnSumX = 0;
    let burnSumY = 0;
    let burnSumZ = 0;
    for (let i = 0; i < sim.enemies.length; i += 1) {
      const e = sim.enemies[i];
      if (!e || !e.alive || e.burnSec <= 0) continue;
      const bdx = e.x - focusX;
      const bdz = e.z - focusZ;
      if (bdx * bdx + bdz * bdz <= 28 * 28) {
        burningCount += 1;
        burnSumX += e.x;
        burnSumY += e.y;
        burnSumZ += e.z;
      }
    }

    if (latestExplosion) {
      const ratio =
        latestExplosion.maxTtlSec > 0
          ? Math.max(0, latestExplosion.ttlSec / latestExplosion.maxTtlSec)
          : 0;
      this.fxPointLight.position.set(latestExplosion.x, latestExplosion.y + 1.2, latestExplosion.z);
      this.fxPointLight.diffuse.copyFrom(this.fxColorExplosion);
      this.fxPointLight.intensity = 2.8 * ratio;
      this.fxPointLight.range = Math.max(16, latestExplosion.radius * 3.2);
    } else if (thunderFlameFiring) {
      // Dynamic orange-gold firelight bounce illuminating wet mud, Thunder hull & burning horde!
      const tfx = Math.sin(veh.turretAimYaw);
      const tfz = Math.cos(veh.turretAimYaw);
      const flicker = 0.86 + Math.sin(t * 26.0) * 0.1 + Math.cos(t * 17.5) * 0.08;
      this.fxPointLight.position.set(veh.x + tfx * 5.2, veh.y + 1.85, veh.z + tfz * 5.2);
      this.fxPointLight.diffuse.copyFrom(this.fxColorExplosion);
      this.fxPointLight.intensity = 3.1 * flicker;
      this.fxPointLight.range = 24;
    } else if (veh.empFlashSec > 0) {
      this.fxPointLight.position.set(veh.x, veh.y + 1.8, veh.z);
      this.fxPointLight.diffuse.copyFrom(this.fxColorEmp);
      this.fxPointLight.intensity = 2.4 * Math.min(1, veh.empFlashSec * 2.5);
      this.fxPointLight.range = 24;
    } else if (sim.mode === "playing" && sim.player.inVehicle && veh.turretCooldownSec > 0.045) {
      const tfx = Math.sin(veh.turretYaw);
      const tfz = Math.cos(veh.turretYaw);
      this.fxPointLight.position.set(veh.x + tfx * 1.8, veh.y + 2.6, veh.z + tfz * 1.8);
      this.fxPointLight.diffuse.copyFrom(this.fxColorMuzzle);
      this.fxPointLight.intensity = 1.45;
      this.fxPointLight.range = 16;
    } else if (
      (sim.mode === "playing" || sim.mode === "hub") &&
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
        sim.player.activeWeapon === "flamethrower" ? 1.85 : 1.4 * sim.player.recoilKick;
      this.fxPointLight.range = 16;
    } else if (burningCount > 0) {
      const invB = 1 / burningCount;
      const flicker = 0.88 + Math.sin(t * 21.0) * 0.09 + Math.cos(t * 14.3) * 0.06;
      this.fxPointLight.position.set(burnSumX * invB, burnSumY * invB + 1.45, burnSumZ * invB);
      this.fxPointLight.diffuse.copyFrom(this.fxColorExplosion);
      this.fxPointLight.intensity = Math.min(3.0, 1.35 + burningCount * 0.36) * flicker;
      this.fxPointLight.range = 20;
    } else if (this.fxPointLight.intensity !== 0) {
      this.fxPointLight.intensity = 0;
    }

    // 3. Blast Gate (grounded on baseY; shakes & sparks while winched, parts open when breached)
    if (gate.lastOpen !== sim.blastGateOpen) {
      gate.lastOpen = sim.blastGateOpen;
      gate.statusMat.emissiveColor.copyFrom(
        sim.blastGateOpen ? this.gateOpenColor : this.gateLockedColor,
      );
    }
    if (sim.blastGateOpen) {
      if (gate.lastTransformState !== "open") {
        gate.lastTransformState = "open";
        gate.root.position.set(gate.baseX, gate.baseY, gate.baseZ);
        gate.leftLeaf.position.set(-gate.halfSpan * 1.38, 0, 1.2);
        gate.leftLeaf.rotation.y = -0.35;
        gate.rightLeaf.position.set(gate.halfSpan * 1.38, 0, 1.2);
        gate.rightLeaf.rotation.y = 0.35;
        if (gate.sparksNode.isEnabled()) {
          gate.sparksNode.setEnabled(false);
        }
      }
    } else {
      const pulling = veh.winchActive && veh.winchPullingGate;
      if (pulling) {
        if (gate.lastTransformState !== "closed-pulling") {
          if (gate.lastTransformState !== "closed-idle") {
            gate.leftLeaf.position.set(-gate.halfSpan * 0.5, 0, 0);
            gate.leftLeaf.rotation.y = 0;
            gate.rightLeaf.position.set(gate.halfSpan * 0.5, 0, 0);
            gate.rightLeaf.rotation.y = 0;
          }
          gate.lastTransformState = "closed-pulling";
          if (!gate.sparksNode.isEnabled()) {
            gate.sparksNode.setEnabled(true);
          }
        }
        const shakeX = Math.sin(t * 58) * 0.14;
        const shakeZ = Math.cos(t * 64) * 0.12;
        gate.root.position.set(gate.baseX + shakeX, gate.baseY, gate.baseZ + shakeZ);
        gate.sparksNode.rotation.z = t * 24;
        const sc = 0.8 + Math.sin(t * 42) * 0.35;
        gate.sparksNode.scaling.set(sc, sc, sc);
      } else if (gate.lastTransformState !== "closed-idle") {
        gate.lastTransformState = "closed-idle";
        gate.root.position.set(gate.baseX, gate.baseY, gate.baseZ);
        gate.leftLeaf.position.set(-gate.halfSpan * 0.5, 0, 0);
        gate.leftLeaf.rotation.y = 0;
        gate.rightLeaf.position.set(gate.halfSpan * 0.5, 0, 0);
        gate.rightLeaf.rotation.y = 0;
        if (gate.sparksNode.isEnabled()) {
          gate.sparksNode.setEnabled(false);
        }
      }
    }

    // 4. Winch Pylon internal strobe-cage flare pulse (distance-culled dynamically; highlights active winch anchor!)
    for (let i = 0; i < this.pylonRigs.length; i += 1) {
      const pylon = this.pylonRigs[i];
      if (!pylon || !pylon.biomeActive) continue;
      const dx = pylon.anchor.x - cullX;
      const dz = pylon.anchor.z - cullZ;
      const distSq = dx * dx + dz * dz;
      const tooFar = !warmup && distSq > smallPropCullDistSq;
      if (pylon.culled !== tooFar) {
        pylon.culled = tooFar;
        pylon.root.setEnabled(!tooFar);
      }
      if (tooFar) continue;
      syncMicroLod(pylon, distSq);
      const locked = veh.winchActive && veh.winchAnchorId === pylon.anchor.id;
      const pulse = locked
        ? 1.35 + Math.sin(t * 16) * 0.25
        : 0.72 + 0.32 * (0.5 + 0.5 * Math.sin(t * 3.4 + i * 1.3));
      pylon.beaconRing.scaling.set(pulse, pulse, pulse);
    }

    // 5. Sludge Tendril Nests (pre-spawn surge pulse + smooth 1s collapse animation into crimson-cracked crater)
    let maxNestSurge = 0;
    for (let i = 0; i < this.nestRigs.length; i += 1) {
      const rig = this.nestRigs[i];
      const state = sim.nests[i];
      if (!rig) continue;
      if (!rig.biomeActive || !state) {
        if (rig.root.isEnabled()) {
          rig.root.setEnabled(false);
        }
        continue;
      }

      if (!state.destroyed) {
        if (rig.lastDestroyed !== false || rig.collapseUnfrozen) {
          rig.lastDestroyed = false;
          rig.aliveGroup.setEnabled(true);
          rig.craterRoot.setEnabled(false);
          if (rig.collapseUnfrozen) {
            rig.collapseUnfrozen = false;
            rig.aliveGroup.position.set(0, 0, 0);
            rig.aliveGroup.scaling.set(1, 1, 1);
            rig.aliveGroup.rotation.set(0, 0, 0);
            freezeNode(rig.aliveGroup);
            rig.instance?.freeze();
            for (const fb of rig.fallbacks) {
              freezeMesh(fb);
            }
          }
        }
        const surgeRatio = Math.max(0, Math.min(1, state.surgeSec / 1.2));
        if (surgeRatio > maxNestSurge) {
          maxNestSurge = surgeRatio;
        }
        const hitBoost = state.hitFlashSec > 0 ? 1.35 : 1.0;
        const pulseFreq = 4.5 + surgeRatio * 12;
        const baseScale = 0.92 + surgeRatio * 0.62;
        const pulse =
          (baseScale + Math.sin(t * pulseFreq + i * 1.4) * (0.12 + surgeRatio * 0.1)) * hitBoost;
        rig.coreGlow.scaling.set(pulse, pulse, pulse);
        if (rig.corruptionApron) {
          const apScale =
            rig.apronBaseScale * (1 + Math.sin(t * 2.2 + i) * 0.04 + surgeRatio * 0.14);
          rig.corruptionApron.scaling.set(apScale, 1, apScale);
        }
      } else if (state.collapseSec > 0) {
        // Active 1.0s collapse & sink animation before hiding aliveGroup
        rig.lastDestroyed = true;
        if (!rig.craterRoot.isEnabled()) {
          rig.craterRoot.setEnabled(true);
        }
        if (!rig.aliveGroup.isEnabled()) {
          rig.aliveGroup.setEnabled(true);
        }
        if (!rig.collapseUnfrozen) {
          rig.collapseUnfrozen = true;
          rig.aliveGroup.unfreezeWorldMatrix();
          if (rig.instance) {
            rig.instance.root.unfreezeWorldMatrix();
            for (const child of rig.instance.root.getChildMeshes(false)) {
              child.unfreezeWorldMatrix();
            }
          }
          for (const fb of rig.fallbacks) {
            fb.unfreezeWorldMatrix();
            fb.doNotSyncBoundingInfo = false;
          }
        }
        const c = Math.max(0, Math.min(1, state.collapseSec));
        rig.aliveGroup.position.set(0, -(1 - c) * 2.6, 0);
        const sx = 0.25 + c * 0.75 + Math.sin((1 - c) * 28) * 0.06 * c;
        const sy = Math.max(0.08, c * c);
        rig.aliveGroup.scaling.set(sx, sy, sx);
        rig.aliveGroup.rotation.set(0, 0, (1 - c) * 0.28);
        const glowSc = Math.max(0.05, c * 1.35);
        rig.coreGlow.scaling.set(glowSc, glowSc, glowSc);
        if (rig.corruptionApron) {
          const apScale = rig.apronBaseScale * (0.48 + 0.52 * c);
          rig.corruptionApron.scaling.set(apScale, 1, apScale);
        }
      } else {
        if (rig.lastDestroyed !== true || rig.aliveGroup.isEnabled()) {
          rig.lastDestroyed = true;
          rig.aliveGroup.setEnabled(false);
          rig.craterRoot.setEnabled(true);
          if (rig.corruptionApron) {
            const settled = rig.apronBaseScale * 0.48;
            rig.corruptionApron.scaling.set(settled, 1, settled);
          }
        }
      }
    }
    if (this.nestCoreMat) {
      this.nestCoreMat.emissiveColor.set(
        1.0,
        0.22 + maxNestSurge * 0.26,
        0.09 + maxNestSurge * 0.08,
      );
    }

    // 6. Explosive Red Barrels (distance-culled dynamically when alive + micro-submesh LOD)
    for (let i = 0; i < this.barrelRigs.length; i += 1) {
      const rig = this.barrelRigs[i];
      const state = sim.barrels[i];
      if (!rig || !rig.biomeActive || !state) continue;
      const dx = rig.x - cullX;
      const dz = rig.z - cullZ;
      const distSq = dx * dx + dz * dz;
      const tooFar = !warmup && distSq > smallPropCullDistSq;
      const shouldShow = !state.exploded && !tooFar;
      if (rig.lastExploded !== state.exploded || rig.culled !== tooFar) {
        rig.lastExploded = state.exploded;
        rig.culled = tooFar;
        if (rig.root.isEnabled() !== shouldShow) {
          rig.root.setEnabled(shouldShow);
        }
      }
      if (shouldShow) syncMicroLod(rig, distSq);
    }

    // 7. Supply Crates (hidden in Hub so crate-1 never blocks or clutters the Firing Range; distance-culled dynamically)
    const inHub = sim.mode === "hub";
    for (let i = 0; i < this.crateRigs.length; i += 1) {
      const rig = this.crateRigs[i];
      const state = sim.crates[i];
      if (!rig || !rig.biomeActive || !state) continue;
      const dx = rig.x - cullX;
      const dz = rig.z - cullZ;
      const distSq = dx * dx + dz * dz;
      const tooFar = !warmup && distSq > smallPropCullDistSq;
      const baseShow = !inHub && state.available;
      const showCrate = baseShow && !tooFar;
      if (rig.lastAvailable !== baseShow || rig.culled !== tooFar) {
        rig.lastAvailable = baseShow;
        rig.culled = tooFar;
        if (rig.root.isEnabled() !== showCrate) {
          rig.root.setEnabled(showCrate);
        }
      }
      if (showCrate) {
        syncMicroLod(rig, distSq);
        const ledPulse = 0.84 + 0.26 * (0.5 + 0.5 * Math.sin(t * 4.2 + i * 1.5));
        rig.beaconRing.scaling.set(1, ledPulse, 1);
      }
    }

    // 8. Extraction Helipad Stencil Ring, Corner Road Flares + Smoke, Feathered Sky-Beam & Descending Chopper
    for (let i = 0; i < extraction.flareRigs.length; i += 1) {
      const flareRig = extraction.flareRigs[i];
      if (!flareRig) continue;
      const dx = flareRig.worldX - cullX;
      const dz = flareRig.worldZ - cullZ;
      const tooFar = !warmup && dx * dx + dz * dz > smallPropCullDistSq;
      if (flareRig.culled !== tooFar) {
        flareRig.culled = tooFar;
        flareRig.root.setEnabled(!tooFar);
      }
    }

    const showExtraction = sim.stage === "extraction" || sim.mode === "victory";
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
      // Never exactly 1: an evenly scaled mesh uses another shader, which would compile mid-mission
      const beamPulse = 0.89 + Math.sin(t * 4.8) * 0.1;
      extraction.beamMesh.scaling.set(beamPulse, 1, beamPulse);

      for (let i = 0; i < extraction.flareRigs.length; i += 1) {
        const flareRig = extraction.flareRigs[i];
        if (!flareRig || flareRig.culled) continue;
        const fx = 0.88 + Math.sin(t * 14.5 + i * 2.1) * 0.12;
        const fy = 0.84 + Math.sin(t * 19.2 + i * 1.9) * 0.22 + Math.cos(t * 31.4 + i) * 0.08;
        flareRig.flameMesh.scaling.set(fx, fy, fx);
      }

      for (let i = 0; i < extraction.flareSmokeSlots.length; i += 1) {
        const slot = extraction.flareSmokeSlots[i];
        if (!slot) continue;
        const cycle = (((t * slot.speed + slot.phase) % 1) + 1) % 1;
        const riseY = 0.68 + cycle * 2.65;
        const drift = cycle * 0.72;
        const wispScale = 0.52 + cycle * 1.25;
        slot.mesh.position.set(
          Math.sin(t * 1.6 + slot.baseYaw) * 0.14 - drift * 0.55,
          riseY,
          Math.cos(t * 1.4 + slot.baseYaw) * 0.14 + drift * 0.45,
        );
        slot.mesh.rotation.y = slot.baseYaw + cycle * 1.1;
        slot.mesh.scaling.set(wispScale, wispScale * (0.9 + cycle * 0.25), wispScale);
      }

      // The chopper is on its skids exactly when the simulation says it is ready to board
      const totalExtractSec = Math.max(1, OPERATION_SPECS[sim.operationId].extractionDurationSec);
      const landed = sim.mode === "victory" || sim.extractionReadyToBoard;
      const pose = writeChopperPose(
        landed ? 1 : 1 - sim.extractionRemainingSec / totalExtractSec,
        t,
        this.chopperPose,
      );
      extraction.chopperRoot.position.set(pose.x, pose.y, pose.z);
      extraction.chopperRoot.rotation.set(pose.pitch, pose.yaw, pose.roll);
      extraction.beamMat.alpha = EXTRACTION_BEAM_ALPHA * pose.beam;
      extraction.beamMesh.isVisible = pose.beam > 0.01;
      extraction.boardingRing.isVisible = landed || warmup;
      if (landed) {
        const pulse = 0.96 + Math.sin(t * 5) * 0.04;
        extraction.boardingRing.scaling.set(pulse, 1, pulse);
      }
      if (extraction.mainRotor) {
        extraction.mainRotor.rotation.y = t * 26;
      } else if (extraction.chopperFallbackRotor) {
        extraction.chopperFallbackRotor.rotation.y = t * 26;
      }
      if (extraction.tailRotor) {
        extraction.tailRotor.rotation.x = t * 42;
      }
    }

    // 9. Hub Perimeter Gate (heavy dual sliding barred steel leaves: closed in Hub, retracted open on deploy!)
    if (this.hubGate) {
      const hubClosed = sim.mode === "hub";
      if (this.hubGate.lastClosed !== hubClosed) {
        this.hubGate.lastClosed = hubClosed;
        this.hubGate.leftArm.rotation.z = hubClosed ? 0 : 1.38;
        this.hubGate.rightArm.rotation.z = hubClosed ? 0 : -1.38;
        this.hubGate.lampMat.emissiveColor.copyFrom(
          hubClosed ? this.hubGateClosedColor : this.gateOpenColor,
        );
      }
      let slideFactor = 0;
      if (!hubClosed) {
        if (sim.stats.elapsedSec > 0 && sim.stats.elapsedSec < 0.65) {
          const u = sim.stats.elapsedSec / 0.65;
          slideFactor = u * u * (3 - 2 * u);
        } else {
          slideFactor = 1;
        }
      }
      if (this.hubGate.lastSlideFactor !== slideFactor) {
        this.hubGate.lastSlideFactor = slideFactor;
        const offset =
          this.hubGate.closedLeafOffsetX + this.hubGate.openSlideDistance * slideFactor;
        this.hubGate.leftLeaf.position.x = -offset;
        this.hubGate.rightLeaf.position.x = offset;
      }
    }

    // 10. Deterministic Instanced Storm Rain Curtain (cycles around active focus when storm rain is active)
    if (this.rainVisibleCached !== false) {
      for (let i = 0; i < this.rainStreaks.length; i += 1) {
        const slot = this.rainStreaks[i];
        if (!slot) continue;
        const dropY = (((t * slot.speed + slot.phaseY) % 20) + 20) % 20;
        const windDrift = dropY * 0.08;
        slot.mesh.position.set(
          focusX + Math.cos(slot.angle) * slot.radius - windDrift,
          focusY + 15.5 - dropY,
          focusZ + Math.sin(slot.angle) * slot.radius + windDrift * 0.6,
        );
      }
    }

    // 11. Deterministic Floating Ash / Ember Motes around Nests, Crater, Wrecks & Barracks
    for (let i = 0; i < this.emberMotes.length; i += 1) {
      const ember = this.emberMotes[i];
      if (!ember) continue;
      const rise =
        (((t * ember.speed + ember.phase * 2.1) % ember.heightSpan) + ember.heightSpan) %
        ember.heightSpan;
      ember.mesh.position.set(
        ember.baseX + Math.sin(t * ember.driftFreq + ember.phase) * 1.55,
        ember.baseY + rise,
        ember.baseZ + Math.cos(t * ember.driftFreq * 0.82 + ember.phase) * 1.55,
      );
      ember.mesh.rotation.y = t * 1.4 + ember.phase;
    }

    // 12. Deterministic Bubbling Obsidian-Crimson Sludge Blisters (inflate -> shudder -> pop, culled > 38m!)
    for (let i = 0; i < this.sludgeBlisters.length; i += 1) {
      const b = this.sludgeBlisters[i];
      if (!b) continue;
      const dx = b.x - cullX;
      const dz = b.z - cullZ;
      const tooFar = !warmup && dx * dx + dz * dz > BLISTER_CULL_DIST_SQ;
      if (b.culled !== tooFar) {
        b.culled = tooFar;
        b.mesh.setEnabled(!tooFar);
      }
      if (tooFar) continue;
      const u = (((t / b.period + b.phase) % 1) + 1) % 1;
      let scaleXZ: number;
      let scaleY: number;
      if (u < 0.72) {
        const grow = u / 0.72;
        const eased = 1 - (1 - grow) * (1 - grow);
        scaleXZ = b.baseRadius * (0.24 + eased * 0.88);
        scaleY = b.baseRadius * (0.09 + eased * 0.44);
      } else if (u < 0.84) {
        const shudder = Math.sin(t * 46 + i * 2.3) * 0.08;
        scaleXZ = b.baseRadius * (1.12 + shudder);
        scaleY = b.baseRadius * (0.53 - shudder * 0.45);
      } else if (u < 0.91) {
        const popT = (u - 0.84) / 0.07;
        scaleXZ = b.baseRadius * (1.18 + popT * 0.25) * (1 - popT);
        scaleY = b.baseRadius * 0.52 * Math.max(0.02, 1 - popT * 1.25);
      } else {
        scaleXZ = 0.02;
        scaleY = 0.02;
      }
      b.mesh.scaling.set(scaleXZ, scaleY, scaleXZ);
    }

    // 13. Low-Lying Drifting Ground Mist across Marsh Bogs & Sludge Crater
    for (let i = 0; i < this.groundMistSlots.length; i += 1) {
      const mist = this.groundMistSlots[i];
      if (!mist) continue;
      const wave = t * mist.speed + mist.phase;
      const mx = mist.baseX + Math.sin(wave) * mist.driftX;
      const mz = mist.baseZ + Math.cos(wave * 0.85) * mist.driftZ;
      mist.mesh.position.set(mx, mist.baseY + Math.sin(wave * 1.4) * 0.16, mz);
      if (eye) {
        // Turned to the camera: a card seen edge-on is a thin bright line up into the sky
        const dx = mx - eye.x;
        const dz = mz - eye.z;
        mist.mesh.rotation.y = Math.atan2(dx, dz);
        mist.tint.a = smoothstepRange(
          MIST_NEAR_FADE_START,
          MIST_NEAR_FADE_END,
          Math.sqrt(dx * dx + dz * dz),
        );
      }
      const breathe = 0.94 + Math.sin(wave * 0.7) * 0.08;
      mist.mesh.scaling.set(mist.baseScaleX * breathe, mist.baseScaleY, 1);
    }

    // 14. Flickering Warm Firelight Glow on Key Wrecked Convoy Vehicles
    for (let i = 0; i < this.wreckFireSlots.length; i += 1) {
      const fire = this.wreckFireSlots[i];
      if (!fire) continue;
      const flick =
        0.86 +
        Math.sin(t * 15.5 + fire.phase) * 0.14 +
        Math.cos(t * 27.2 + fire.phase * 1.7) * 0.08;
      fire.mesh.scaling.set(
        fire.baseScaleX * (0.94 + Math.sin(t * 11 + fire.phase) * 0.08),
        fire.baseScaleY * flick,
        1,
      );
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    this.pineBatchInstance?.dispose();
    this.pineBatchInstance = null;
    this.pineMatrices = null;

    for (const rig of this.pylonRigs) {
      rig.instance?.dispose();
      rig.instance = null;
      this.unregisterAndDisposeFallbacks(rig.fallbacks);
    }
    this.pylonRigs.length = 0;

    for (const rig of this.nestRigs) {
      rig.instance?.dispose();
      rig.instance = null;
      rig.craterInstance?.dispose();
      rig.craterInstance = null;
      this.unregisterAndDisposeFallbacks(rig.fallbacks);
      this.unregisterAndDisposeFallbacks(rig.craterFallbacks);
    }
    this.nestRigs.length = 0;

    for (const rig of this.barrelRigs) {
      rig.instance?.dispose();
      rig.instance = null;
      this.unregisterAndDisposeFallbacks(rig.fallbacks);
    }
    this.barrelRigs.length = 0;

    for (const rig of this.crateRigs) {
      rig.instance?.dispose();
      rig.instance = null;
      this.unregisterAndDisposeFallbacks(rig.fallbacks);
    }
    this.crateRigs.length = 0;

    for (const rig of this.tendrilArchRigs) {
      rig.instance?.dispose();
      rig.instance = null;
      this.unregisterAndDisposeFallbacks(rig.fallbacks);
    }
    this.tendrilArchRigs.length = 0;

    for (const rig of this.wreckRigs) {
      rig.instance?.dispose();
      rig.instance = null;
      this.unregisterAndDisposeFallbacks(rig.fallbacks);
    }
    this.wreckRigs.length = 0;

    for (const rig of this.sandbagRigs) {
      rig.instance?.dispose();
      rig.instance = null;
      this.unregisterAndDisposeFallbacks(rig.fallbacks);
    }
    this.sandbagRigs.length = 0;

    if (this.barracksTerminalRig) {
      this.barracksTerminalRig.instance?.dispose();
      this.barracksTerminalRig.instance = null;
      this.unregisterAndDisposeFallbacks(this.barracksTerminalRig.fallbacks);
      this.barracksTerminalRig = null;
    }

    if (this.leonNpcRig) {
      if (this.leonNpcRig.instance) {
        for (const group of this.leonNpcRig.instance.animationGroups) {
          group.stop();
        }
      }
      this.leonNpcRig.instance?.dispose();
      this.leonNpcRig.instance = null;
      this.leonNpcRig.hasSkeletalRig = false;
      this.leonNpcRig.animIdle = null;
      this.leonNpcRig.idlePlaying = false;
      this.leonNpcRig.bodyPivot = null;
      this.leonNpcRig.head = null;
      this.leonNpcRig.armLeft = null;
      this.leonNpcRig.armRight = null;
      this.unregisterAndDisposeFallbacks(this.leonNpcRig.fallbacks);
      this.leonNpcRig = null;
    }

    if (this.classLockerRig) {
      this.classLockerRig.instance?.dispose();
      this.classLockerRig.instance = null;
      this.unregisterAndDisposeFallbacks(this.classLockerRig.fallbacks);
      this.classLockerRig = null;
    }

    if (this.hubAmmoCrateRig) {
      this.hubAmmoCrateRig.instance?.dispose();
      this.hubAmmoCrateRig.instance = null;
      this.unregisterAndDisposeFallbacks(this.hubAmmoCrateRig.fallbacks);
      this.hubAmmoCrateRig = null;
    }

    if (this.landmarkChurchRig) {
      this.landmarkChurchRig.instance?.dispose();
      this.landmarkChurchRig.instance = null;
      this.unregisterAndDisposeFallbacks(this.landmarkChurchRig.fallbacks);
      this.landmarkChurchRig = null;
    }

    for (const rig of this.barrierRigs) {
      rig.instance?.dispose();
      rig.instance = null;
      this.unregisterAndDisposeFallbacks(rig.fallbacks);
    }
    this.barrierRigs.length = 0;

    if (this.extraction) {
      for (const flareRig of this.extraction.flareRigs) {
        flareRig.instance?.dispose();
        flareRig.instance = null;
        this.unregisterAndDisposeFallbacks(flareRig.fallbacks);
      }
      this.extraction.flareRigs.length = 0;
      this.extraction.flareSmokeSlots.length = 0;
      this.extraction.chopperInstance?.dispose();
      this.extraction.chopperInstance = null;
      this.extraction.mainRotor = null;
      this.extraction.tailRotor = null;
      this.extraction.chopperFallbackRotor = null;
      this.unregisterAndDisposeFallbacks(this.extraction.chopperFallbacks);
    }

    for (const inst of this.hubFgSandbagInstances) {
      inst.dispose();
    }
    this.hubFgSandbagInstances.length = 0;
    this.hubFgSandbagRoots.length = 0;
    this.hubFgSandbagStacksMesh = null;

    this.hubBarracksInstance?.dispose();
    this.hubBarracksInstance = null;
    this.hubBarracksGlbRoot = null;
    this.hubBarracksWestSignRoot = null;
    this.hubBarracksSouthSignRoot = null;
    this.hubBarracksFallbackMeshes.length = 0;

    for (const inst of this.hubMilCrateInstances) {
      inst.dispose();
    }
    this.hubMilCrateInstances.length = 0;
    this.hubMilCrateRoots.length = 0;
    this.hubYardDrumBatchInstance?.dispose();
    this.hubYardDrumBatchInstance = null;
    this.hubYardDrumsThinMesh = null;
    this.hubSupplyCrateBatchInstance?.dispose();
    this.hubSupplyCrateBatchInstance = null;
    this.hubSupplyBoxesFallbackMesh = null;
    for (const inst of this.hubWorklightInstances) {
      inst.dispose();
    }
    this.hubWorklightInstances.length = 0;
    this.hubWorklightRoots.length = 0;
    this.hubWorklightsFallbackMesh = null;
    this.hubClutterRoot = null;
    this.hubFgSupplyCratesMesh = null;
    this.hubFgSupplyCrateLidsMesh = null;
    this.hubYardPalletTarpsMesh = null;
    this.hubYardPalletSkidsMesh = null;

    for (const inst of this.exteriorMilCrateInstances) {
      inst.dispose();
    }
    this.exteriorMilCrateInstances.length = 0;
    this.exteriorMilCrateEntries.length = 0;

    for (const inst of this.op3MotelWingInstances) {
      inst.dispose();
    }
    this.op3MotelWingInstances.length = 0;
    this.cliffBoulderBatchInstance?.dispose();
    this.cliffBoulderBatchInstance = null;
    this.cliffBoulderBatchData = null;
    this.sludgeArchBatchInstance?.dispose();
    this.sludgeArchBatchInstance = null;
    this.sludgeArchBatchData = null;
    this.boulderBatchInstance?.dispose();
    this.boulderBatchInstance = null;
    this.fallenLogBatchInstance?.dispose();
    this.fallenLogBatchInstance = null;
    this.pineBatchData = null;
    this.boulderMatrices = null;
    this.boulderBatchData = null;
    this.fallenLogMatrices = null;
    this.fallenLogBatchData = null;
    this.cullableThinBatches.clear();
    this.lastThinCullX = Number.NaN;
    this.lastThinCullZ = Number.NaN;
    this.lastThinCullCataclysm = null;
    this.thinCullFrameCounter = 0;
    this.beaconHaloAmberProto = null;
    this.beaconHaloRedProto = null;

    this.rainStreaks.length = 0;
    this.emberMotes.length = 0;
    this.sludgeBlisters.length = 0;
    this.groundMistSlots.length = 0;
    this.wreckFireSlots.length = 0;
    if (this.mudSludgeMat) {
      this.mudSludgeMat = null;
    }
    if (this.puddleMat) {
      this.puddleMat = null;
    }
    this.wetRutPuddleMat = null;
    this.hubPuddleMat = null;
    this.groundMistMat = null;
    this.worldContactShadowMesh = null;
    this.worldContactShadowTex = null;
    this.roadsideRubbleProto = null;
    this.roadsideFernTussockProto = null;
    this.nestCoreMat = null;
    this.corruptionApronProto = null;
    this.horizonMistBandTex = null;
    this.lightningActive = false;
    this.hubGate = null;

    this.disposeFallbackResources(this.pineFallbackProtos, this.pineFallbackMaterials);
    this.disposeFallbackResources(this.pylonFallbackProtos, this.pylonFallbackMaterials);
    this.disposeFallbackResources([], this.nestFallbackMaterials);
    this.disposeFallbackResources([], this.nestCraterFallbackMaterials);
    this.disposeFallbackResources(this.barrelFallbackProtos, this.barrelFallbackMaterials);
    this.disposeFallbackResources(this.crateFallbackProtos, this.crateFallbackMaterials);
    this.disposeFallbackResources([], this.tendrilArchFallbackMaterials);
    this.disposeFallbackResources(this.wreckFallbackProtos, this.wreckFallbackMaterials);
    this.disposeFallbackResources(this.sandbagFallbackProtos, this.sandbagFallbackMaterials);
    this.disposeFallbackResources([], this.barracksTerminalFallbackMaterials);
    this.disposeFallbackResources([], this.leonFallbackMaterials);
    this.disposeFallbackResources([], this.classLockerFallbackMaterials);
    this.disposeFallbackResources([], this.hubAmmoFallbackMaterials);
    this.disposeFallbackResources([], this.churchFallbackMaterials);
    this.disposeFallbackResources([], this.barrierFallbackMaterials);
    this.disposeFallbackResources(this.flareFallbackProtos, this.flareFallbackMaterials);
    this.disposeFallbackResources([], this.chopperFallbackMaterials);
    this.unregisterAndDisposeFallbacks(this.boulderFallbackMeshes);
    this.disposeFallbackResources(this.boulderFallbackProtos, this.boulderFallbackMaterials);
    this.disposeFallbackResources(this.fallenLogFallbackProtos, this.fallenLogFallbackMaterials);

    for (const mesh of this.ownedMeshes) {
      mesh.dispose();
    }
    this.ownedMeshes.length = 0;

    for (const node of this.ownedNodes) {
      node.dispose();
    }
    this.ownedNodes.length = 0;

    if (this.skyMat) {
      this.skyMat.diffuseTexture = null;
      this.skyMat.emissiveTexture = null;
      this.skyMat = null;
    }
    this.skyDomeUsingAiPanorama = false;
    this.groundMat = null;
    this.horizonMat = null;
    this.distantRidgeMat = null;
    this.mountainRidgeRingMesh = null;
    this.mountainRidgeRingMat = null;
    this.motelNeonMat = null;
    this.volumetricShaftTex = null;
    this.lightShaftBatches.length = 0;
    this.hubOnlyShaftMesh = null;
    this.terrainSurfaces.clear();
    this.marshReedProto = null;
    this.scrubGrassProto = null;
    this.scatterFoliage.clear();
    this.op1OnlyNodes.length = 0;
    this.blastGateFrameNode = null;
    this.op3AshProto = null;
    this.op3AshMatrices = null;
    this.op3AshSlots.length = 0;
    this.op3EmberProto = null;
    this.op3EmberMatrices = null;
    this.op3EmberSlots.length = 0;

    for (const mat of this.ownedMaterials) {
      mat.dispose(false, false);
    }
    this.ownedMaterials.length = 0;

    const packSkyDiffuse = this.textures?.skyDiffuse ?? null;
    for (const skyTex of this.biomeSkyTextures.values()) {
      if (skyTex !== packSkyDiffuse) {
        skyTex.dispose();
      }
    }
    this.biomeSkyTextures.clear();

    for (const tex of this.ownedTextures) {
      tex.dispose();
    }
    this.ownedTextures.length = 0;
    for (const tex of this.ownedBaseTextures) {
      tex.dispose();
    }
    this.ownedBaseTextures.length = 0;
    this.staticShadowCasters.length = 0;
    this.hubInteriorRoot = null;
    this.hubInteriorVisible = null;
    this.op2DaylightRoot = null;
    this.op2CliffProtoMesh = null;
    this.op3MotelRoot = null;
    this.op3MotelBuildingsMesh = null;
    this.op3MotelAwningsMesh = null;
    this.op3MotelWindowsMesh = null;
    this.groundMesh = null;
    this.op1ValleyRoadMesh = null;
    this.helipadSkirtMesh = null;
    this.helipadPadMesh = null;
    this.op1FissureRimsMesh = null;
    this.op1FissuresMesh = null;
    this.rainRoot = null;
    this.rainVisibleCached = null;
    this.shadowsPaused = false;
    this.shaderWarmupActive = false;
    this.floodlightProtos = null;
    this.floodlightRoots.length = 0;
    this.fxPointLight.includedOnlyMeshes.length = 0;
    this.scene.autoClear = true;
    this.scene.setRenderingOrder(0, null, null);

    this.textures?.dispose();
    this.textures = null;
    this.blastGate = null;
    this.extraction = null;

    if (this.renderPipeline) {
      this.renderPipeline.dispose();
      this.renderPipeline = null;
    }
    this.gradingConfig = null;
    this.shadowGenerator?.dispose();
    this.shadowGenerator = null;
    this.restoreMeshCandidates();
    this.ps3Env.dispose();
    const brdfTex = Reflect.get(this.scene, "environmentBRDFTexture") as
      BaseTexture | null | undefined;
    if (brdfTex) {
      brdfTex.dispose();
      Reflect.set(this.scene, "environmentBRDFTexture", null);
    }

    this.ambientLight.dispose();
    this.moonLight.dispose();
    this.headlightGlowLight.dispose();
    this.fxPointLight.dispose();
  }
}
