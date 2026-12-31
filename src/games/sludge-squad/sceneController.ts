import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Constants } from "@babylonjs/core/Engines/constants";
import { SceneInstrumentation } from "@babylonjs/core/Instrumentation/sceneInstrumentation";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { Effect } from "@babylonjs/core/Materials/effect";
import type { Material } from "@babylonjs/core/Materials/material";
import type { InternalTexture } from "@babylonjs/core/Materials/Textures/internalTexture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Viewport } from "@babylonjs/core/Maths/math.viewport";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { SubMesh } from "@babylonjs/core/Meshes/subMesh";
import type { Observer } from "@babylonjs/core/Misc/observable";
import { PostProcess } from "@babylonjs/core/PostProcesses/postProcess";
import type { Scene } from "@babylonjs/core/scene";
import {
  createFrameYielder,
  muteSceneForLoading,
  nowPerfMs,
  shouldUseProgressiveLoading,
  type ConcurrentQueueHandle,
  type FrameYielder,
  type SceneRenderMuteHandle,
} from "../../shared/babylonLoading.ts";
import type { GameDebugHandle } from "../../shared/debug.ts";
import { isXboxHostApp } from "../../shared/hostBridge.ts";
import type { InputBinding, InputSnapshot } from "../../shared/input.ts";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import { getSafeStorage, type StorageLike } from "../../shared/storage.ts";
import type { CustomGameContext } from "../../shared/types.ts";
import { SludgeSquadAudio, type MusicIntensityState } from "./audio.ts";
import { BarracksArtStudio } from "./barracksArt.ts";
import {
  ChaseCameraOcclusion,
  type MovingOccluder,
  type OccluderBox,
} from "./chaseCameraOcclusion.ts";
import {
  ALL_WEAPON_IDS,
  BOSS_BODY_RADIUS_M,
  CLASS_ORDER,
  DEFAULT_LOADOUT,
  FIXED_DT,
  FORTIFICATION_CYCLE_ORDER,
  GAME_ID,
  GAME_TITLE,
  GRENADE_THROW_ANIM_SEC,
  HEAVY_WEAPON_ORDER,
  LOOK_SENSITIVITY_MULT,
  LOOK_SENSITIVITY_ORDER,
  MELEE_WEAPON_ORDER,
  OPERATION_ORDER,
  PLAYER_DOWNED_EYE_HEIGHT,
  PLAYER_EYE_HEIGHT,
  PRIMARY_WEAPON_ORDER,
  SECONDARY_WEAPON_ORDER,
  SKILL_MORPH_SPECS,
  SQUAD_PATCH_ORDER,
  THROWABLE_ORDER,
  VEHICLE_LIVERY_ORDER,
  VEHICLE_ORDER,
  VISOR_ACCENT_ORDER,
  WEAPON_ORDER,
} from "./constants.ts";
import { ToxicEntitiesRenderer, type VehicleCabCameraPose } from "./entities3d.ts";
import { createGoreTexturePack, type GoreTexturePack } from "./goreTextures.ts";
import { SludgeSquadHud } from "./hud.ts";
import {
  TIER1_HUB_MODEL_IDS,
  TOXIC_MODEL_IDS,
  ToxicModelCatalog,
  type CatalogModelId,
} from "./modelCatalog.ts";
import { SludgeSquadSimulation } from "./simulation.ts";
import {
  isMorphUnlocked,
  loadProgress,
  recordMissionResult,
  saveProgress,
  upgradeWeaponWithSludgite,
} from "./storage.ts";
import type {
  BarracksTabId,
  BiomeId,
  CommandoClassId,
  FortificationKind,
  InputDisplayMode,
  LoadoutSelection,
  LookSensitivityPreset,
  MeleeWeaponId,
  MissionStage,
  OperationId,
  PersistentProgress,
  PersonalizationSelection,
  ProjectedScreenMarker,
  SimEvent,
  SimInputFrame,
  SkillMorphId,
  SludgeEyePhase,
  ThrowableKind,
  ToxicHudActions,
  ToxicHudSnapshot,
  ToxicLoadingState,
  VehicleCameraMode,
  VehicleKind,
  WeaponId,
} from "./types.ts";
import { ToxicViewmodelRenderer, type ViewmodelMotionInput } from "./viewmodels.ts";
import { ToxicWorldRenderer } from "./worldBuilder.ts";
import {
  computeVehicleChaseCameraPose,
  sampleSupportHeight,
  sampleTerrainHeight,
  type VehicleChaseCameraPose,
} from "./worldData.ts";
import {
  createToxicWorldTexturesProgressive,
  type ToxicWorldTexturePack,
} from "./worldTextures.ts";

const BASE_FPS_FOV = 0.96;
const ADS_FPS_FOV = 0.62;
const SNIPER_ADS_FOV = 0.42;
const VEHICLE_CHASE_FOV = 1.0;
const VEHICLE_CAB_FOV = 0.98;
const SHADER_WARMUP_FOV = 2.35;
const PLAYER_CROUCH_EYE_HEIGHT = 1.18;

const MOUSE_LOOK_SENSITIVITY = 0.0024;
const STICK_YAW_RATE = 2.35;
const STICK_PITCH_RATE = 1.75;
const ADS_LOOK_MULT = 0.56;
const SNIPER_ADS_LOOK_MULT = 0.34;
const PLAYER_SUPPORT_RADIUS = 0.55;
/** Matches the radius within which the simulation offers to build or cycle a fortification. */
const FORTIFICATION_CYCLE_RADIUS = 3.6;
const HORDE_MUSIC_RADIUS_M = 45;
const HORDE_MUSIC_ENTER_COUNT = 8;
const HORDE_MUSIC_LEAVE_COUNT = 3;
const HORDE_MUSIC_LEAVE_DELAY_SEC = 12;
const OCCLUDER_RESCAN_SEC = 1;
/** Overhead structures without a simulation collider that sit at chase-camera height. */
const OVERHEAD_OCCLUDER_MESH_NAMES: ReadonlySet<string> = new Set([
  "hub-gate-gantry-beam",
  "hub-gate-sign-face",
  "op3-motel-neon-face",
]);
const MAX_DEBUG_EXPLOSIONS = 12;
const PERF_SAMPLE_RING_CAPACITY = 2400;

export interface SludgePerfSample {
  readonly rafDeltaMs: number;
  readonly mainThreadMs: number;
  readonly renderWorkMs: number;
  readonly updateWorkMs: number;
  readonly drawCalls: number;
  readonly activeTriangles: number;
  readonly activeLights: number;
}

interface SludgePerfPercentiles {
  readonly p50: number;
  readonly p95: number;
  readonly max: number;
}

export interface SludgePerfSampleReport {
  readonly sampling: boolean;
  readonly count: number;
  readonly capacity: number;
  readonly framesOver33Ms: number;
  readonly rafDeltaMs: SludgePerfPercentiles;
  readonly mainThreadMs: SludgePerfPercentiles;
  readonly renderWorkMs: SludgePerfPercentiles;
  readonly drawCalls: SludgePerfPercentiles;
  readonly activeTriangles: SludgePerfPercentiles;
  readonly activeLightsMax: number;
  readonly decodedTextureBytes: number;
  readonly decodedTextureMB: number;
  readonly webglRenderer: string | null;
  readonly coldLoadMs: number | null;
  readonly samples: readonly SludgePerfSample[];
}

const MODEL_LABEL_ACRONYMS: Readonly<Record<string, string>> = {
  hmg: "HMG",
  npc: "NPC",
  smg: "SMG",
};

function formatModelDisplayName(id: string): string {
  const parts = id.split("-").filter((part) => part.length > 0 && part !== "vm");
  if (parts.length === 0) {
    return id;
  }
  return parts
    .map((part) => {
      const acronym = MODEL_LABEL_ACRONYMS[part];
      if (acronym) {
        return acronym;
      }
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(" ");
}

function computePercentiles(values: readonly number[]): SludgePerfPercentiles {
  if (values.length === 0) {
    return { p50: 0, p95: 0, max: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const lastIdx = sorted.length - 1;
  const p50 = sorted[Math.min(lastIdx, Math.floor(lastIdx * 0.5))] ?? 0;
  const p95 = sorted[Math.min(lastIdx, Math.floor(lastIdx * 0.95))] ?? 0;
  const max = sorted[lastIdx] ?? 0;
  return {
    p50: Number(p50.toFixed(3)),
    p95: Number(p95.toFixed(3)),
    max: Number(max.toFixed(3)),
  };
}

/**
 * Returns true only when the Babylon scene is backed by a live WebGL canvas (real desktop/Xbox GPU),
 * gating HDR `DefaultRenderingPipeline` post-processes and real-time shadows off in headless `NullEngine`.
 */
const SCOPE_PERIPHERAL_BLUR_FRAGMENT_SHADER = `
precision highp float;
varying vec2 vUV;
uniform sampler2D textureSampler;
uniform vec2 uScreenSize;
uniform float uScopeActive;
uniform float uInnerRadius;
uniform float uOuterRadius;

void main(void) {
  vec2 aspect = vec2(uScreenSize.x / max(1.0, uScreenSize.y), 1.0);
  vec2 delta = (vUV - vec2(0.5)) * aspect;
  float dist = length(delta);

  if (uScopeActive < 0.01 || dist < uInnerRadius * 0.88) {
    gl_FragColor = texture2D(textureSampler, vUV);
    return;
  }

  // Subtle optical glass chromatic dispersion & eye-relief vignette right at the inner lens perimeter
  if (dist < uInnerRadius) {
    float edgeT = smoothstep(uInnerRadius * 0.88, uInnerRadius, dist);
    vec2 dir = delta / max(0.0001, dist);
    vec2 shift = (dir / aspect) * (0.0022 * edgeT);
    float r = texture2D(textureSampler, vUV + shift).r;
    float g = texture2D(textureSampler, vUV).g;
    float b = texture2D(textureSampler, vUV - shift).b;
    float vig = 1.0 - edgeT * edgeT * 0.36;
    gl_FragColor = vec4(vec3(r, g, b) * vig, 1.0);
    return;
  }

  // Real 12-tap Vogel-disk peripheral depth-of-field blur outside the 3D optical lens:
  // subtle close-eye softness across the 3D scope housing (uInnerRadius..uOuterRadius),
  // full circular bokeh defocus across the live peripheral world (> uOuterRadius)!
  float outerT = smoothstep(uOuterRadius - 0.015, uOuterRadius + 0.035, dist);
  vec2 texel = 1.0 / max(vec2(1.0), uScreenSize);
  float blurPx = mix(2.2, 13.5, outerT) * uScopeActive;
  vec3 acc = texture2D(textureSampler, vUV).rgb * 0.14;
  float wSum = 0.14;
  for (int i = 0; i < 12; i++) {
    float fi = float(i);
    float ang = fi * 2.3999632 + 0.35;
    float rad = sqrt((fi + 0.5) / 12.0) * blurPx;
    vec2 off = vec2(cos(ang), sin(ang)) * rad * texel;
    vec2 sampleUv = clamp(vUV + off, vec2(0.002), vec2(0.998));
    acc += texture2D(textureSampler, sampleUv).rgb;
    wSum += 1.0;
  }
  vec3 blurred = acc / wSum;
  // Gentle natural optical peripheral falloff while keeping the blurred sunset world richly visible
  float outerVig = mix(1.0, mix(0.76, 0.56, smoothstep(uOuterRadius, 0.96, dist)), outerT);
  gl_FragColor = vec4(blurred * outerVig, 1.0);
}
`;

/** Longest time the loading screen waits for compact Hub boot audio that is still downloading. */
const COMBAT_AUDIO_WAIT_MAX_MS = 2500;
const TIER1_MODEL_CONCURRENCY = 6;
const TIER2_MODEL_CONCURRENCY = 4;
const TIER2_UPGRADE_BUDGET_MS = 4;

const WEAPON_TO_MODEL_ID: Readonly<Record<WeaponId, CatalogModelId>> = {
  "assault-rifle": "assault-rifle",
  "holo-shotgun": "holo-shotgun",
  "keris-smg": "vm-smg",
  "mk110-sniper": "vm-sniper",
  "casull-revolver": "vm-sidearm",
  flamethrower: "flamethrower",
  "thumper-gl": "vm-thumper",
};

const MELEE_TO_MODEL_ID: Readonly<Record<MeleeWeaponId, CatalogModelId>> = {
  "wonderboy-bat": "wonderboy-bat",
  katana: "vm-katana",
  "fire-axe": "vm-fire-axe",
};

const THROWABLE_TO_MODEL_ID: Readonly<Record<ThrowableKind, CatalogModelId>> = {
  frag: "frag-grenade",
  molotov: "throwable-molotov",
  "bait-grenade": "throwable-bait",
};

const ZOMBIE_KIND_BY_MODEL_ID: Readonly<
  Partial<Record<CatalogModelId, (typeof PROGRESSIVE_ZOMBIE_KINDS)[number]>>
> = {
  "zombie-roamer": "roamer",
  "zombie-sprinter": "sprinter",
  "zombie-nuker": "nuker",
  "zombie-spitter": "spitter",
  "zombie-goon": "goon",
  "zombie-skunk": "skunk",
  "zombie-snare": "snare",
  "zombie-stalker": "stalker",
};

const WORLD_UPGRADE_MODEL_IDS: ReadonlySet<CatalogModelId> = new Set<CatalogModelId>([
  "dead-pine",
  "winch-pylon",
  "sludge-nest",
  "explosive-barrel",
  "supply-crate",
  "tendril-arch",
  "sludge-tendril-arch",
  "wrecked-car",
  "sandbag-bunker",
  "barracks-terminal",
  "class-locker",
  "extraction-chopper",
  "helipad-flare",
  "jersey-barrier",
  "sludge-nest-crater",
  "mossy-boulder",
  "fallen-log",
  "landmark-church",
  "motel-wing",
  "cliff-boulder",
  "hub-barracks",
  "mil-crate-cluster",
  "npc-leon",
]);

const VIEWMODEL_UPGRADE_MODEL_IDS: ReadonlySet<CatalogModelId> = new Set<CatalogModelId>([
  "assault-rifle",
  "holo-shotgun",
  "flamethrower",
  "wonderboy-bat",
  "vm-smg",
  "vm-sniper",
  "vm-sidearm",
  "vm-katana",
  "vm-fire-axe",
  "vm-thumper",
  "tactical-hands",
  "frag-grenade",
  "throwable-molotov",
  "throwable-bait",
]);

const HERO_UPGRADE_MODEL_IDS: ReadonlySet<CatalogModelId> = new Set<CatalogModelId>([
  "maverick-truck",
  "vehicle-thunder",
  "vehicle-ambulance",
  "vehicle-cab-interior",
  "slob-boss",
  "operator-drone",
  "range-target",
  "frag-grenade",
  "throwable-molotov",
  "throwable-bait",
  "jerry-can",
  "maverick-hmg-turret",
  "supply-crate",
  "fort-barbed-wire",
  "fort-shock-coil",
  "fort-auto-turret",
  "fort-floodlight",
  "commando-walter",
  "commando-ruby",
  "commando-cato",
  "commando-astrid",
  "squad-rifle",
  "squad-shotgun",
  "squad-smg",
]);

const MISSION_PRIORITY_MODEL_IDS: readonly CatalogModelId[] = [
  "zombie-roamer",
  "zombie-sprinter",
  "sludge-nest",
  "sludge-nest-crater",
  "tendril-arch",
  "sludge-tendril-arch",
  "squad-rifle",
  "squad-shotgun",
  "squad-smg",
  "zombie-nuker",
  "zombie-spitter",
  "zombie-goon",
  "zombie-skunk",
  "zombie-snare",
  "zombie-stalker",
  "operator-drone",
  "jerry-can",
  "fort-barbed-wire",
  "fort-shock-coil",
  "fort-auto-turret",
  "fort-floodlight",
  "helipad-flare",
  "slob-boss",
  "extraction-chopper",
];

const BARRACKS_PRIORITY_MODEL_IDS: readonly CatalogModelId[] = [
  "vm-smg",
  "vm-sniper",
  "vm-sidearm",
  "flamethrower",
  "vm-thumper",
  "vm-katana",
  "vm-fire-axe",
  "throwable-molotov",
  "throwable-bait",
  "vehicle-thunder",
  "vehicle-ambulance",
];

const BOSS_PRIORITY_MODEL_IDS: readonly CatalogModelId[] = [
  "slob-boss",
  "operator-drone",
  "fort-auto-turret",
  "fort-shock-coil",
  "fort-barbed-wire",
  "fort-floodlight",
  "helipad-flare",
  "zombie-roamer",
  "zombie-sprinter",
  "zombie-goon",
];

const EXTRACTION_PRIORITY_MODEL_IDS: readonly CatalogModelId[] = [
  "extraction-chopper",
  "helipad-flare",
];

const HORDE_PRIORITY_MODEL_IDS: readonly CatalogModelId[] = [
  "zombie-roamer",
  "zombie-sprinter",
  "zombie-nuker",
  "zombie-spitter",
  "zombie-goon",
  "zombie-skunk",
  "zombie-snare",
  "zombie-stalker",
];

let scopePeripheralBlurShaderRegistered = false;

function ensureScopePeripheralBlurShader(): void {
  if (scopePeripheralBlurShaderRegistered) {
    return;
  }
  Effect.ShadersStore["toxicScopePeripheralBlurFragmentShader"] =
    SCOPE_PERIPHERAL_BLUR_FRAGMENT_SHADER;
  scopePeripheralBlurShaderRegistered = true;
}

export function supportsGpuPostProcessing(scene: Scene): boolean {
  const engine = scene.getEngine();
  return (
    engine.getClassName() !== "NullEngine" &&
    engine.constructor.name !== "NullEngine" &&
    Boolean(engine.getRenderingCanvas()) &&
    Boolean(Reflect.get(engine, "_gl"))
  );
}

function readWebglRendererString(scene: Scene): string | null {
  try {
    const engine = scene.getEngine();
    const gl = Reflect.get(engine, "_gl") as WebGLRenderingContext | WebGL2RenderingContext | null;
    if (!gl || typeof gl.getParameter !== "function") {
      return null;
    }
    const debugExt =
      typeof gl.getExtension === "function" ? gl.getExtension("WEBGL_debug_renderer_info") : null;
    if (debugExt && typeof debugExt.UNMASKED_RENDERER_WEBGL === "number") {
      const unmasked: unknown = gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL);
      if (typeof unmasked === "string" && unmasked.length > 0) {
        return unmasked;
      }
    }
    const renderer: unknown = gl.getParameter(gl.RENDERER);
    return typeof renderer === "string" && renderer.length > 0 ? renderer : null;
  } catch {
    return null;
  }
}

const PROGRESSIVE_ZOMBIE_KINDS = [
  "roamer",
  "sprinter",
  "nuker",
  "spitter",
  "goon",
  "skunk",
  "snare",
  "stalker",
] as const;
const BARRACKS_TAB_ORDER: readonly BarracksTabId[] = [
  "play",
  "class",
  "loadout",
  "armory",
  "personalization",
];
const JUKEBOX_TRACK_ORDER: readonly ("hub" | "explore" | "horde" | "boss")[] = [
  "hub",
  "explore",
  "horde",
  "boss",
];
const VEHICLE_SELECTION_ORDER: readonly (VehicleKind | "auto")[] = [
  "auto",
  "maverick",
  "thunder",
  "ambulance",
];
const PAUSE_ROW_COUNT = 11;
const VOLUME_STEP = 0.1;
const KEYBOARD_CHANNEL_BINDING: InputBinding = { kind: "keyboard-mouse" };
const GAMEPAD_CHANNEL_BINDINGS: readonly InputBinding[] = [
  { kind: "gamepad", index: 0 },
  { kind: "gamepad", index: 1 },
  { kind: "gamepad", index: 2 },
  { kind: "gamepad", index: 3 },
];

type BarracksFocusSection = ToxicHudSnapshot["barracksFocusSection"];

interface MutableViewmodelMotionInput {
  lookDeltaYaw: number;
  lookDeltaPitch: number;
  strafeVel: number;
  forwardVel: number;
  verticalVel: number;
  landedImpulse: number;
}

interface DebugCameraOverride {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly fov: number;
}

export interface ToxicCameraDebugState {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly fov: number;
}

export interface SludgeSquadSceneControllerOptions {
  readonly scene: Scene;
  readonly canvas: HTMLCanvasElement;
  readonly container: HTMLElement;
  readonly context: CustomGameContext;
  readonly fittedWidth: number;
  readonly fittedHeight: number;
  readonly modelLoader?: ModelContainerLoader;
  readonly storage?: StorageLike | null;
  readonly startInTitle?: boolean;
  readonly progressiveLoading?: boolean;
  readonly yieldFrame?: () => Promise<void>;
  readonly mountStartMs?: number;
}

interface ShaderWarmupCapable {
  dispose(): void;
  setShaderWarmupActive?(active: boolean): void;
}

function setEntitiesShaderWarmup(renderer: ShaderWarmupCapable, active: boolean): void {
  renderer.setShaderWarmupActive?.(active);
}

interface VehicleCameraCapable {
  dispose(): void;
  setVehicleCameraMode?(mode: VehicleCameraMode): void;
}

function setEntitiesVehicleCameraMode(
  renderer: VehicleCameraCapable,
  mode: VehicleCameraMode,
): void {
  renderer.setVehicleCameraMode?.(mode);
}

interface StaticPauseCapable {
  dispose(): void;
  setStaticPaused?(paused: boolean): void;
}

function setWorldStaticPaused(renderer: StaticPauseCapable, paused: boolean): boolean {
  if (typeof renderer.setStaticPaused === "function") {
    renderer.setStaticPaused(paused);
    return true;
  }
  return false;
}

interface HoldAndTurretDebugCapable {
  debugSetInteractHoldProgress?(progress: number): void;
  debugFireVehicleTurret?(): void;
}

function invokeSimDebugSetInteractHoldProgress(
  sim: HoldAndTurretDebugCapable,
  progress: number,
): void {
  sim.debugSetInteractHoldProgress?.(progress);
}

function invokeSimDebugFireVehicleTurret(sim: HoldAndTurretDebugCapable): boolean {
  if (typeof sim.debugFireVehicleTurret === "function") {
    sim.debugFireVehicleTurret();
    return true;
  }
  return false;
}

/**
 * Sorts opaque & alpha-test submeshes by compiled GL shader effect then material ID to minimize
 * redundant `gl.useProgram()` switches without affecting transparent back-to-front blending.
 */
function sortOpaqueSubMeshesByEffect(a: SubMesh, b: SubMesh): number {
  const effA = a.effect?.uniqueId ?? -1;
  const effB = b.effect?.uniqueId ?? -1;
  if (effA !== effB) {
    return effA - effB;
  }
  const matA = a.getMaterial()?.uniqueId ?? -1;
  const matB = b.getMaterial()?.uniqueId ?? -1;
  return matA - matB;
}

const decalMaterialNameCache = new WeakMap<Material, boolean>();

function isDecalMaterialName(mat: Material): boolean {
  const cached = decalMaterialNameCache.get(mat);
  if (cached !== undefined) {
    return cached;
  }
  const name = mat.name;
  const isDecal =
    name.includes("tire-track") ||
    name.includes("blood") ||
    name.includes("scorch") ||
    name.includes("apron") ||
    name.includes("boil") ||
    name.includes("puddle");
  decalMaterialNameCache.set(mat, isDecal);
  return isDecal;
}

function getTransparentSortLayer(mat: Material | null | undefined): 0 | 1 | 2 {
  if (!mat) {
    return 1;
  }
  if (mat.alphaMode === Constants.ALPHA_ADD) {
    return 2;
  }
  if (mat.zOffset < 0) {
    return 0;
  }
  if (mat.disableDepthWrite && isDecalMaterialName(mat)) {
    return 0;
  }
  return 1;
}

/**
 * Zero-alloc 3-layer transparent submesh comparator for RenderingGroup 0:
 * - Layer 0 (Ground Decals: `zOffset < 0` or non-additive `disableDepthWrite` decal pools): sorted by
 *   `material.uniqueId` -> `renderingMesh.uniqueId` so decal pools batch contiguously.
 * - Layer 1 (`ALPHA_COMBINE` volumetric smoke/domes/glass): sorted strictly back-to-front by squared
 *   world distance to `camera.globalPosition` for accurate alpha overlap.
 * - Layer 2 (`ALPHA_ADD` commutative additive VFX): sorted strictly by `material.uniqueId` ->
 *   `renderingMesh.uniqueId` so additive pools never interleave or break GPU instanced batching.
 */
export function createTransparentSubMeshComparator(camera: {
  readonly globalPosition: Vector3;
}): (a: SubMesh, b: SubMesh) => number {
  return (a: SubMesh, b: SubMesh): number => {
    const meshA = a.getMesh();
    const meshB = b.getMesh();
    if (meshA.alphaIndex !== meshB.alphaIndex) {
      return meshA.alphaIndex < meshB.alphaIndex ? -1 : 1;
    }

    const matA = a.getMaterial();
    const matB = b.getMaterial();
    const layerA = getTransparentSortLayer(matA);
    const layerB = getTransparentSortLayer(matB);
    if (layerA !== layerB) {
      return layerA - layerB;
    }

    if (layerA === 1) {
      const camPos = camera.globalPosition;
      const centerA = a.getBoundingInfo().boundingSphere.centerWorld;
      const centerB = b.getBoundingInfo().boundingSphere.centerWorld;
      const dxA = centerA.x - camPos.x;
      const dyA = centerA.y - camPos.y;
      const dzA = centerA.z - camPos.z;
      const distSqA = dxA * dxA + dyA * dyA + dzA * dzA;
      const dxB = centerB.x - camPos.x;
      const dyB = centerB.y - camPos.y;
      const dzB = centerB.z - camPos.z;
      const distSqB = dxB * dxB + dyB * dyB + dzB * dzB;
      if (distSqA < distSqB) {
        return 1;
      }
      if (distSqA > distSqB) {
        return -1;
      }
    }

    const matIdA = matA?.uniqueId ?? -1;
    const matIdB = matB?.uniqueId ?? -1;
    if (matIdA !== matIdB) {
      return matIdA - matIdB;
    }
    const renderMeshDiff = a.getRenderingMesh().uniqueId - b.getRenderingMesh().uniqueId;
    if (renderMeshDiff !== 0) {
      return renderMeshDiff;
    }
    return meshA.uniqueId - meshB.uniqueId;
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function isCommandoClassId(value: unknown): value is CommandoClassId {
  return typeof value === "string" && (CLASS_ORDER as readonly string[]).includes(value);
}

function isOperationId(value: unknown): value is OperationId {
  return typeof value === "string" && (OPERATION_ORDER as readonly string[]).includes(value);
}

function isMissionStage(value: unknown): value is MissionStage {
  return value === "nests" || value === "boss" || value === "extraction";
}

function isWeaponId(value: unknown): value is WeaponId {
  return typeof value === "string" && (ALL_WEAPON_IDS as readonly string[]).includes(value);
}

function isMeleeWeaponId(value: unknown): value is MeleeWeaponId {
  return typeof value === "string" && (MELEE_WEAPON_ORDER as readonly string[]).includes(value);
}

function isThrowableKind(value: unknown): value is ThrowableKind {
  return typeof value === "string" && (THROWABLE_ORDER as readonly string[]).includes(value);
}

function isVehicleKind(value: unknown): value is VehicleKind {
  return typeof value === "string" && (VEHICLE_ORDER as readonly string[]).includes(value);
}

function isVehicleSelection(value: unknown): value is VehicleKind | "auto" {
  return value === "auto" || isVehicleKind(value);
}

function isVehicleCameraMode(value: unknown): value is VehicleCameraMode {
  return value === "chase" || value === "cab";
}

function isBarracksTabId(value: unknown): value is BarracksTabId {
  return typeof value === "string" && (BARRACKS_TAB_ORDER as readonly string[]).includes(value);
}

function isFortificationKind(value: unknown): value is FortificationKind {
  return (
    typeof value === "string" && (FORTIFICATION_CYCLE_ORDER as readonly string[]).includes(value)
  );
}

function isSludgeEyePhase(value: unknown): value is SludgeEyePhase {
  return value === "dormant" || value === "watching" || value === "surge" || value === "cataclysm";
}

function isJukeboxTrack(value: unknown): value is "hub" | "explore" | "horde" | "boss" {
  return value === "hub" || value === "explore" || value === "horde" || value === "boss";
}

function isSpecialEnemyKind(value: unknown): value is "skunk" | "snare" | "stalker" | "goon" {
  return value === "skunk" || value === "snare" || value === "stalker" || value === "goon";
}

function resolveOperationIdFromArg(value: unknown): OperationId | undefined {
  if (isOperationId(value)) {
    return value;
  }
  if (value === "church-damned") {
    return "red-tide";
  }
  if (value === "neon-motel") {
    return "slob-blitz";
  }
  return undefined;
}

function isLookSensitivityPreset(value: unknown): value is LookSensitivityPreset {
  return typeof value === "string" && (LOOK_SENSITIVITY_ORDER as readonly string[]).includes(value);
}

function exitPointerLockIfOwned(canvas: HTMLCanvasElement): void {
  if (typeof document === "undefined") {
    return;
  }
  try {
    if (document.pointerLockElement === canvas && typeof document.exitPointerLock === "function") {
      document.exitPointerLock();
    }
  } catch {
    // Ignore pointer lock exit errors in headless environments
  }
}

type MutableSimInputFrame = {
  -readonly [K in keyof SimInputFrame]: SimInputFrame[K];
};

type MutableProjectedScreenMarker = {
  -readonly [K in keyof ProjectedScreenMarker]: ProjectedScreenMarker[K];
};

const EMPTY_THROWABLE_EVENTS: readonly SimEvent[] = [{ type: "dry-fire" }];

function createEmptySimInput(): MutableSimInputFrame {
  return {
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
    interactOrReloadHeld: false,
    cycleWeaponPressed: false,
    selectWeapon: null,
    grenadePressed: false,
    skillPressed: false,
    empPressed: false,
    pingPressed: false,
    medkitPressed: false,
    hornPressed: false,
    dodgePressed: false,
    crouchTogglePressed: false,
    cycleFortificationPressed: false,
    skillCheckTapPressed: false,
  };
}

function bitsPerTexel(format: number, type: number): number {
  switch (format) {
    case Constants.TEXTUREFORMAT_COMPRESSED_RGB_S3TC_DXT1:
    case Constants.TEXTUREFORMAT_COMPRESSED_RGBA_S3TC_DXT1:
    case Constants.TEXTUREFORMAT_COMPRESSED_SRGB_S3TC_DXT1_EXT:
    case Constants.TEXTUREFORMAT_COMPRESSED_SRGB_ALPHA_S3TC_DXT1_EXT:
    case Constants.TEXTUREFORMAT_COMPRESSED_RGB_ETC1_WEBGL:
    case Constants.TEXTUREFORMAT_COMPRESSED_RGB8_ETC2:
    case Constants.TEXTUREFORMAT_COMPRESSED_SRGB8_ETC2:
      return 4;
    case Constants.TEXTUREFORMAT_COMPRESSED_RGBA_BPTC_UNORM:
    case Constants.TEXTUREFORMAT_COMPRESSED_SRGB_ALPHA_BPTC_UNORM:
    case Constants.TEXTUREFORMAT_COMPRESSED_RGBA_S3TC_DXT5:
    case Constants.TEXTUREFORMAT_COMPRESSED_SRGB_ALPHA_S3TC_DXT5_EXT:
    case Constants.TEXTUREFORMAT_COMPRESSED_RGBA_ASTC_4x4:
    case Constants.TEXTUREFORMAT_COMPRESSED_SRGB8_ALPHA8_ASTC_4x4_KHR:
    case Constants.TEXTUREFORMAT_COMPRESSED_RGBA8_ETC2_EAC:
    case Constants.TEXTUREFORMAT_COMPRESSED_SRGB8_ALPHA8_ETC2_EAC:
      return 8;
    default: {
      const channels =
        format === Constants.TEXTUREFORMAT_R ? 1 : format === Constants.TEXTUREFORMAT_RG ? 2 : 4;
      const channelBits =
        type === Constants.TEXTURETYPE_FLOAT
          ? 32
          : type === Constants.TEXTURETYPE_HALF_FLOAT
            ? 16
            : 8;
      return channels * channelBits;
    }
  }
}

export function estimateTextureBytes(
  tex: Pick<
    InternalTexture,
    | "width"
    | "height"
    | "baseWidth"
    | "baseHeight"
    | "format"
    | "type"
    | "isCube"
    | "generateMipMaps"
  >,
): number {
  const w = tex.width > 0 ? tex.width : tex.baseWidth;
  const h = tex.height > 0 ? tex.height : tex.baseHeight;
  if (w <= 0 || h <= 0) {
    return 0;
  }
  const mipFactor = tex.generateMipMaps ? 4 / 3 : 1;
  const faces = tex.isCube ? 6 : 1;
  return Math.round((w * h * bitsPerTexel(tex.format, tex.type) * faces * mipFactor) / 8);
}

function worldOccluderBox(mesh: AbstractMesh): OccluderBox {
  mesh.computeWorldMatrix(true);
  const box = mesh.getBoundingInfo().boundingBox;
  const lo = box.minimumWorld;
  const hi = box.maximumWorld;
  return { minX: lo.x, maxX: hi.x, minY: lo.y, maxY: hi.y, minZ: lo.z, maxZ: hi.z };
}

export class SludgeSquadSceneController {
  public readonly camera: UniversalCamera;
  public readonly sim: SludgeSquadSimulation;
  public readonly catalog: ToxicModelCatalog;
  public readonly worldRenderer: ToxicWorldRenderer;
  public readonly entitiesRenderer: ToxicEntitiesRenderer;
  public readonly viewmodelRenderer: ToxicViewmodelRenderer;
  public readonly audio: SludgeSquadAudio;
  public readonly hud: SludgeSquadHud;

  private readonly scene: Scene;
  private readonly sceneInstrumentation: SceneInstrumentation;
  private readonly canvas: HTMLCanvasElement;
  private readonly container: HTMLElement;
  private readonly context: CustomGameContext;
  private readonly storage: StorageLike | null;
  private readonly frameYielder: FrameYielder;
  private readonly mountStartMs: number;
  private readonly webglRenderer: string | null;
  private coldLoadMs: number | null = null;
  private beforeRenderObserver: Observer<Scene> | null = null;
  private afterRenderObserver: Observer<Scene> | null = null;
  private frameUpdateStartMs = 0;
  private frameBeforeRenderMs = 0;
  private lastFrameStartMs = 0;
  private pendingRafDeltaMs = 0;
  private lastFrameWorkMs = 0;
  private lastUpdateWorkMs = 0;
  private pendingUpdateWorkMs = 0;
  private lastMainThreadWorkMs = 0;
  private lastRafDeltaMs = 0;
  private perfRafProbeId: number | null = null;
  private lastRafTimestampMs = 0;
  private latestRafTimestampDeltaMs = 0;
  private hasRafTimestampDelta = false;
  private perfSamplingActive = true;
  private perfSampleCursor = 0;
  private perfSampleCount = 0;
  private readonly perfRafDeltaBuf = new Float64Array(PERF_SAMPLE_RING_CAPACITY);
  private readonly perfMainThreadBuf = new Float64Array(PERF_SAMPLE_RING_CAPACITY);
  private readonly perfRenderWorkBuf = new Float64Array(PERF_SAMPLE_RING_CAPACITY);
  private readonly perfUpdateWorkBuf = new Float64Array(PERF_SAMPLE_RING_CAPACITY);
  private readonly perfDrawCallsBuf = new Uint32Array(PERF_SAMPLE_RING_CAPACITY);
  private readonly perfTrianglesBuf = new Uint32Array(PERF_SAMPLE_RING_CAPACITY);
  private readonly perfLightsBuf = new Uint16Array(PERF_SAMPLE_RING_CAPACITY);

  private progress: PersistentProgress;
  private audioMuted = false;
  private lookSensitivity: LookSensitivityPreset = "medium";
  private invertY = false;
  private sfxVolume = 1;
  private musicVolume = 1;
  private voiceVolume = 1;
  private subtitlesEnabled = true;
  private lastAtmosphereOp: OperationId | null = null;
  private lastAtmosphereHubMode = false;
  private lastAtmosphereCataclysm = false;
  private isLoading = false;
  private sceneBuilt = true;
  private tier1Ready = false;
  private loadingState: ToxicLoadingState | null = null;
  private renderMuteHandle: SceneRenderMuteHandle | null = null;
  private tier1ModelIds: readonly CatalogModelId[] = [];
  private tier1StreamHandle: ConcurrentQueueHandle<CatalogModelId> | null = null;
  private tier2StreamHandle: ConcurrentQueueHandle<CatalogModelId> | null = null;
  private readonly pendingModelUpgrades: CatalogModelId[] = [];
  private readonly pendingModelUpgradeSet = new Set<CatalogModelId>();
  private isPaused = false;
  private frozen = false;
  private debugPanelPaused = false;
  private suppressContinuousAudio = false;
  private debugInputModeOverride: InputDisplayMode | null = null;
  private debugCameraOverride: DebugCameraOverride | null = null;
  private debugAdsOverride: boolean | null = null;
  private readonly gpuPostProcessSupported: boolean;
  private scopePeripheralBlurPostProcess: PostProcess | null = null;
  private scopePeripheralBlurAttached = false;

  private focusIndex = 0;
  private barracksFocusSection: BarracksFocusSection = "operation";
  private postTransitionGuardFrames = 0;
  private pauseInputGuardFrames = 0;
  private gameOverGuardSec = 0;
  private fireLatchActive = false;
  private interactLatchActive = false;
  private gamepadSprintLatched = false;
  private pendingMouseYaw = 0;
  private pendingMousePitch = 0;

  private wasPointerLocked = false;
  private intentionalPointerUnlock = false;
  private pointerLockBlocked = false;
  private returnedToLauncher = false;
  private disposed = false;

  private currentFov = BASE_FPS_FOV;
  private lastSyncedVehicleCameraMode: VehicleCameraMode = "chase";
  private currentEyeHeight = PLAYER_EYE_HEIGHT;
  private shakeTime = 0;
  private shakeIntensity = 0;
  private cachedFxPointLight: PointLight | null = null;
  private readonly blastLightColor = Color3.FromHexString("#FF9933");
  private readonly fireballWarmColor = Color3.FromHexString("#FF8A38");
  private readonly fireballCyanColor = Color3.FromHexString("#5CE6FF");
  private readonly fireballLightScratch = Color3.FromHexString("#FF8A38");
  private readonly groundFireLightColor = Color3.FromHexString("#FF6B1E");
  private blastLightTimerSec = 0;
  private blastLightDurationSec = 0.32;
  private blastLightPeakIntensity = 0;
  private blastLightRange = 24;
  private blastLightX = 0;
  private blastLightY = 0;
  private blastLightZ = 0;
  private lastSeenExplosionId = -1;
  private blastFovKickSec = 0;
  private blastFovKickPeak = 0;
  private meleePitchKickSec = 0;
  private meleePitchKickPeak = 0;
  private lastWorldRevision = -1;
  private wasPlayerAirborne = false;
  private staticVisualsSynced = false;
  private shaderWarmupPass: 0 | 1 | 2 = 0;
  private shadowMapsPaused = false;
  private readonly savedShadowRefreshRates = new Map<number, number>();
  private cachedPlayerGroundX = Number.NaN;
  private cachedPlayerGroundYInput = Number.NaN;
  private cachedPlayerGroundZ = Number.NaN;
  private cachedPlayerGroundBlastGateOpen = false;
  private cachedPlayerGroundWorldRev = -1;
  private cachedPlayerGroundY = 0;

  private lastAudioSynced = false;
  private lastAudioMusic: MusicIntensityState = "silent";
  private lastAudioEngineActive = false;
  private lastAudioSpeedBucket = -1;
  private lastAudioInMud = false;
  private lastAudioRevBucket = -1;
  private lastAudioRainActive = false;
  private lastAudioRainDampened = false;
  private lastAudioLowHpActive = false;
  private lastAudioLowHpIntensityBucket = -1;
  private lastAudioBiomeId: BiomeId = "sludge-valley";
  private lastAudioFirePoolActive = false;
  private lastAudioGeneratorActive = false;
  private lastAudioVehicleKind: VehicleKind = "maverick";
  private readonly audioSyncScratch = {
    music: "silent" as MusicIntensityState,
    engineActive: false,
    engineSpeedNorm: 0,
    engineInMud: false,
    engineRevBoost: 0,
    rainActive: false,
    rainDampened: false,
    lowHpActive: false,
    lowHpIntensity: 0,
    listenerX: 0,
    listenerZ: 0,
    listenerYaw: 0,
    biomeId: "sludge-valley" as BiomeId,
    firePoolActive: false,
    generatorActive: false,
    vehicleKind: "maverick" as VehicleKind,
  };
  private readonly projectWorldScratch = new Vector3();
  private readonly projectOutScratch = new Vector3();
  private readonly projectIdentityMatrix = Matrix.Identity();
  private readonly projectTransformScratch = Matrix.Identity();
  private readonly projectViewportScratch = new Viewport(0, 0, 1, 1);
  private readonly screenPingScratch: MutableProjectedScreenMarker = {
    visible: false,
    screenX: 0.5,
    screenY: 0.5,
    distanceM: 0,
    bearingDeg: 0,
    label: "",
    kind: "ping",
  };
  private readonly screenRevivePool: readonly MutableProjectedScreenMarker[] = [
    {
      visible: false,
      screenX: 0.5,
      screenY: 0.5,
      distanceM: 0,
      bearingDeg: 0,
      label: "",
      kind: "revive",
      squadIndex: 0,
    },
    {
      visible: false,
      screenX: 0.5,
      screenY: 0.5,
      distanceM: 0,
      bearingDeg: 0,
      label: "",
      kind: "revive",
      squadIndex: 1,
    },
    {
      visible: false,
      screenX: 0.5,
      screenY: 0.5,
      distanceM: 0,
      bearingDeg: 0,
      label: "",
      kind: "revive",
      squadIndex: 2,
    },
  ];
  private readonly screenReviveOutScratch: ProjectedScreenMarker[] = [];
  private readonly rumbleScratch = {
    durationMs: 0,
    weakMagnitude: 0,
    strongMagnitude: 0,
  };

  private readonly chaseCamScratch: VehicleChaseCameraPose = {
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
  };
  private readonly barracksArt: BarracksArtStudio;
  private barracksArtOpen = false;
  private readonly chaseOcclusion = new ChaseCameraOcclusion();
  private readonly bossOccluder: MovingOccluder = { x: 0, z: 0, radius: 0, topY: 0 };
  private occluderWorld: SludgeSquadSimulation["world"] | null = null;
  private occluderMeshCount = -1;
  private occluderRescanSec = 0;
  private wasInVehicleView = false;
  private hordeMusicActive = false;
  private hordeMusicCalmSec = 0;
  private readonly cabCamScratch: VehicleCabCameraPose = {
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
  };
  private readonly vmMotionScratch: MutableViewmodelMotionInput = {
    lookDeltaYaw: 0,
    lookDeltaPitch: 0,
    strafeVel: 0,
    forwardVel: 0,
    verticalVel: 0,
    landedImpulse: 0,
  };
  private readonly emptySimInput: SimInputFrame = createEmptySimInput();
  private readonly playingSimInputScratch: MutableSimInputFrame = createEmptySimInput();

  private readonly handleCanvasPointerDown: (event: MouseEvent) => void;
  private readonly handlePointerLockChange: () => void;
  private readonly handlePointerLockError: () => void;
  private readonly handleDocumentMouseMove: (event: MouseEvent) => void;

  constructor(options: SludgeSquadSceneControllerOptions) {
    this.scene = options.scene;
    this.canvas = options.canvas;
    this.container = options.container;
    this.context = options.context;
    this.storage = options.storage !== undefined ? options.storage : getSafeStorage();
    this.frameYielder = createFrameYielder(
      options.yieldFrame ? { customYieldFrame: options.yieldFrame } : undefined,
    );
    this.mountStartMs = options.mountStartMs ?? nowPerfMs();
    this.webglRenderer = readWebglRendererString(options.scene);
    this.progress = loadProgress(this.storage);
    this.audioMuted = this.progress.audioMuted ?? false;
    this.lookSensitivity = this.progress.lookSensitivity ?? "medium";
    this.invertY = this.progress.invertY ?? false;
    this.sfxVolume = this.progress.sfxVolume ?? 1;
    this.musicVolume = this.progress.musicVolume ?? 1;
    this.voiceVolume = this.progress.voiceVolume ?? 1;
    this.subtitlesEnabled = this.progress.subtitlesEnabled ?? true;

    // Lightweight per-frame GPU draw-call instrumentation (all timing captures explicitly disabled)
    this.sceneInstrumentation = new SceneInstrumentation(options.scene);
    this.sceneInstrumentation.captureActiveMeshesEvaluationTime = false;
    this.sceneInstrumentation.captureFrameTime = false;
    this.sceneInstrumentation.captureRenderTime = false;
    this.sceneInstrumentation.captureInterFrameTime = false;
    this.sceneInstrumentation.captureRenderTargetsRenderTime = false;
    this.sceneInstrumentation.captureParticlesRenderTime = false;
    this.sceneInstrumentation.captureSpritesRenderTime = false;
    this.sceneInstrumentation.capturePhysicsTime = false;
    this.sceneInstrumentation.captureAnimationsTime = false;
    this.sceneInstrumentation.captureCameraRenderTime = false;

    // Zero-alloc per-frame CPU render timing & performance-gate telemetry observers.
    // Measure rafDeltaMs from frame-start (update/rAF entry, falling back to onBeforeRender)
    // so alternating shadow-map pass durations never inject artificial sawtooth cadence jitter,
    // while mainThreadMs truthfully reports updateWorkMs + (onAfterRender - onBeforeRender).
    this.beforeRenderObserver = options.scene.onBeforeRenderObservable.add(() => {
      const beforeMs = nowPerfMs();
      this.frameBeforeRenderMs = beforeMs;
      const frameStartMs = this.frameUpdateStartMs > 0 ? this.frameUpdateStartMs : beforeMs;
      this.frameUpdateStartMs = 0;
      this.pendingRafDeltaMs =
        this.lastFrameStartMs > 0 ? Math.max(0, frameStartMs - this.lastFrameStartMs) : 0;
      this.lastFrameStartMs = frameStartMs;
    });
    this.afterRenderObserver = options.scene.onAfterRenderObservable.add(() => {
      const afterMs = nowPerfMs();
      const renderWorkMs =
        this.frameBeforeRenderMs > 0 ? Math.max(0, afterMs - this.frameBeforeRenderMs) : 0;
      const updateWorkMs = this.pendingUpdateWorkMs;
      this.pendingUpdateWorkMs = 0;
      const mainThreadMs = updateWorkMs + renderWorkMs;
      let rafDeltaMs = this.pendingRafDeltaMs;
      this.pendingRafDeltaMs = 0;
      if (this.hasRafTimestampDelta) {
        // Prefer W3C requestAnimationFrame DOMHighResTimeStamp cadence (browser compositor vsync clock)
        // so OS timer-coalescing wake jitter does not distort frame-interval telemetry while dropped vsyncs
        // still report full 33.3ms+ intervals truthfully.
        rafDeltaMs = this.latestRafTimestampDeltaMs;
        this.hasRafTimestampDelta = false;
      } else if (this.lastRafTimestampMs > 0) {
        // First rAF tick has established baseline timestamp; wait for the next vsync delta instead of mixing clocks.
        rafDeltaMs = 0;
      }
      this.lastFrameWorkMs = renderWorkMs;
      this.lastUpdateWorkMs = updateWorkMs;
      this.lastMainThreadWorkMs = mainThreadMs;
      this.lastRafDeltaMs = rafDeltaMs;

      if (this.perfSamplingActive && !this.disposed) {
        const idx = this.perfSampleCursor;
        this.perfRafDeltaBuf[idx] = rafDeltaMs;
        this.perfMainThreadBuf[idx] = mainThreadMs;
        this.perfRenderWorkBuf[idx] = renderWorkMs;
        this.perfUpdateWorkBuf[idx] = updateWorkMs;
        this.perfDrawCallsBuf[idx] = this.getDrawCallCount();
        this.perfTrianglesBuf[idx] = this.getActiveTriangleCount();
        this.perfLightsBuf[idx] = this.getActiveSceneLightCount();
        this.perfSampleCursor = (idx + 1) % PERF_SAMPLE_RING_CAPACITY;
        if (this.perfSampleCount < PERF_SAMPLE_RING_CAPACITY) {
          this.perfSampleCount += 1;
        }
      }
    });
    if (typeof window !== "undefined") {
      try {
        Object.defineProperty(window, "__SLUDGE_PERF_SAMPLES__", {
          configurable: true,
          enumerable: false,
          get: () => this.buildPerfSamplesArray(),
        });
      } catch {
        // Ignore read-only window environments in tests
      }
    }

    // Gate real-time shadows and HDR ACES DefaultRenderingPipeline on a live WebGL context
    // (enabled on GPU browsers & Xbox WebView2, false in headless NullEngine)
    const hasGpuCanvas = supportsGpuPostProcessing(options.scene);
    this.gpuPostProcessSupported = hasGpuCanvas;
    options.scene.shadowsEnabled = hasGpuCanvas;
    options.scene.probesEnabled = false;
    options.scene.lensFlaresEnabled = false;
    options.scene.proceduralTexturesEnabled = false;
    options.scene.postProcessesEnabled = hasGpuCanvas;
    options.scene.particlesEnabled = false;
    options.scene.spritesEnabled = false;
    options.scene.collisionsEnabled = false;
    options.scene.physicsEnabled = false;
    options.scene.animationsEnabled = true;
    options.scene.skipPointerMovePicking = true;

    // Keep RMB mapped to triggerLeft (ADS on foot / Steel Winch in Maverick), restored on dispose
    this.context.input.setMouseRightAsTriggerLeft?.(true);

    // 1. UniversalCamera with all default Babylon inputs disabled
    this.camera = new UniversalCamera(
      "sludge-squad-camera",
      new Vector3(0, 4.08, -78),
      options.scene,
    );
    this.camera.inputs.clear();
    this.camera.minZ = 0.08;
    // Keep full PNW skyline (twin cooling towers at z = 126..131, crane trusses, mountain pine ridges, and 180m-radius skyDome)
    // inside the far clip plane while worldBuilder distance-culls far fog-occluded individual valley prop rigs beyond 92m
    this.camera.maxZ = 225;
    this.camera.fov = BASE_FPS_FOV;
    options.scene.activeCamera = this.camera;

    // 2. Simulation, audio, 3D model catalog, world, entities & viewmodels
    const selectedOp: OperationId = this.progress.selectedOperation ?? "sludge-valley";
    this.sim = new SludgeSquadSimulation(this.progress.selectedClass, 0x544f5849, selectedOp);
    this.sim.selectOperation(selectedOp);
    this.hydrateSimFromProgress();
    if (options.startInTitle === false) {
      this.sim.startMission(this.progress.selectedClass, selectedOp);
    } else {
      this.sim.enterHub(this.progress.selectedClass);
    }
    this.lastWorldRevision = this.sim.worldRevision;

    this.audio = new SludgeSquadAudio(this.context.getAudioContext);
    this.audio.setMuted(this.audioMuted);
    this.audio.setChannelVolumes({
      sfx: this.sfxVolume,
      music: this.musicVolume,
      voice: this.voiceVolume,
    });
    // Start downloading & decoding compact Hub boot audio immediately on mount
    this.audio.beginPreload();

    const useProgressive = shouldUseProgressiveLoading(options.scene, options.progressiveLoading);

    if (useProgressive) {
      this.isLoading = true;
      this.sceneBuilt = false;
      this.tier1Ready = false;
      this.tier1ModelIds = this.computeTier1ModelIds();
      // Mute scene rendering (camera layerMask=0, shadowsEnabled=false, postProcessesEnabled=false)
      // behind the opaque loading overlay while keeping CSM/Glow/HDR constructed before material freeze
      this.renderMuteHandle = muteSceneForLoading(options.scene, this.camera);
      this.loadingState = {
        active: true,
        progress: 0.04,
        stageLabel: "INITIALIZING ENGINE",
        detailLabel: "Preparing Toxic Valley...",
      };
      this.catalog = new ToxicModelCatalog(options.scene, {
        autoLoad: false,
        ...(options.modelLoader ? { loader: options.modelLoader } : {}),
      });
      this.worldRenderer = new ToxicWorldRenderer(options.scene, this.sim.world, this.catalog, {
        deferBuild: true,
      });
      this.syncAtmosphereIfNeeded(true);
      this.entitiesRenderer = new ToxicEntitiesRenderer(options.scene, this.catalog, {
        deferBuild: true,
        shadowCasterRegistrar: this.worldRenderer,
      });
      this.viewmodelRenderer = new ToxicViewmodelRenderer(options.scene, this.camera, this.catalog);
    } else {
      this.isLoading = false;
      this.sceneBuilt = true;
      this.tier1Ready = true;
      this.loadingState = null;
      this.catalog = new ToxicModelCatalog(options.scene, {
        ...(options.modelLoader ? { loader: options.modelLoader } : {}),
        onAllLoaded: () => {
          if (this.disposed || this.scene.isDisposed) {
            return;
          }
          this.worldRenderer.rebuildFromModels();
          this.entitiesRenderer.rebuildFromModels();
          this.viewmodelRenderer.rebuildFromModels();
          this.staticVisualsSynced = false;
        },
      });
      this.worldRenderer = new ToxicWorldRenderer(options.scene, this.sim.world, this.catalog, {
        skipHeavyBumps: isXboxHostApp(),
      });
      this.syncAtmosphereIfNeeded(true);
      this.entitiesRenderer = new ToxicEntitiesRenderer(options.scene, this.catalog, {
        shadowCasterRegistrar: this.worldRenderer,
      });
      this.viewmodelRenderer = new ToxicViewmodelRenderer(options.scene, this.camera, this.catalog);
    }

    // Install after ToxicWorldRenderer so our 3-layer transparent comparator is never overwritten by worldBuilder
    const transparentSortCompareFn = createTransparentSubMeshComparator(this.camera);
    options.scene.setRenderingOrder(
      0,
      sortOpaqueSubMeshesByEffect,
      sortOpaqueSubMeshesByEffect,
      transparentSortCompareFn,
    );

    // 3. DOM HUD wiring
    const hudActions: ToxicHudActions = {
      onSelectClass: (classId) => {
        this.audio.unlock();
        this.progress = { ...this.progress, selectedClass: classId };
        saveProgress(this.storage, this.progress);
        if (this.sim.mode === "hub") {
          this.sim.switchClassInHub(classId);
        } else {
          this.sim.setClass(classId);
        }
        this.audio.playUiConfirm();
        if (this.sim.mode === "hub" && this.sim.hubModal === "locker") {
          this.closeHubModal(false);
          return;
        }
        if (this.sim.mode === "hub" && this.sim.hubModal === "barracks") {
          this.barracksFocusSection = "class";
          this.sim.barracksFocusSection = "class";
          this.focusIndex = Math.max(0, CLASS_ORDER.indexOf(classId));
        }
        this.syncVisualsAndHud(0);
      },
      onSelectOperation: (operationId) => {
        this.audio.unlock();
        this.selectOperation(operationId, true);
      },
      onDeployMission: () => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        this.sim.setHubModal("none");
        this.startMission();
      },
      onCloseHubModal: () => {
        this.audio.unlock();
        this.audio.playUiBack();
        this.closeHubModal(false);
      },
      onResume: () => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        this.setPaused(false);
      },
      onRestart: () => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        this.startMission();
      },
      onReturnToHub: () => {
        this.audio.unlock();
        this.audio.playUiBack();
        this.returnToHub();
      },
      onReturnToLauncher: () => {
        this.audio.unlock();
        // runtimeShell.returnToLauncher() plays the shared back sound cleanly
        this.triggerReturnToLauncher();
      },
      onToggleAudioMute: () => {
        this.audio.unlock();
        this.setAudioMuted(!this.audioMuted, true);
      },
      onCycleLookSensitivity: (dir = 1) => {
        this.audio.unlock();
        this.cycleLookSensitivity(dir, true);
      },
      onToggleInvertY: () => {
        this.audio.unlock();
        this.setInvertY(!this.invertY, true);
      },
      onSelectBarracksTab: (tab) => {
        this.audio.unlock();
        this.setBarracksTab(tab, true);
      },
      onSelectVehicle: (vehicle) => {
        this.audio.unlock();
        this.selectVehicle(vehicle, true);
      },
      onSelectJukeboxTrack: (track) => {
        this.audio.unlock();
        this.selectJukeboxTrack(track, true);
      },
      onSelectSkillMorph: (classId, morphId) => {
        this.audio.unlock();
        this.selectSkillMorph(classId, morphId, true);
      },
      onSelectLoadout: (partial) => {
        this.audio.unlock();
        this.selectLoadout(partial, true);
      },
      onUpgradeWeapon: (weaponId) => {
        this.audio.unlock();
        this.upgradeWeaponRarity(weaponId, true);
      },
      onAdjustVolume: (channel, delta) => {
        this.audio.unlock();
        this.adjustVolume(channel, delta, true);
      },
      onToggleSubtitles: () => {
        this.audio.unlock();
        this.setSubtitlesEnabled(!this.subtitlesEnabled, true);
      },
      onSelectPersonalization: (partial) => {
        this.audio.unlock();
        this.selectPersonalization(partial, true);
      },
    };
    this.hud = new SludgeSquadHud(options.container, hudActions);
    this.hud.resize(options.fittedWidth, options.fittedHeight);
    this.barracksArt = new BarracksArtStudio(
      this.scene,
      this.catalog,
      options.container.ownerDocument,
      () => {
        this.hud.refreshBarracksArt();
      },
    );
    this.hud.setBarracksArtSource((id) => this.barracksArt.request(id));

    this.wasPointerLocked = this.isPointerLocked();

    // 4. Pointer lock & mouse look handlers (removed strictly in dispose())
    this.handleCanvasPointerDown = (event: MouseEvent): void => {
      if (event.button !== 0 || !this.canAcquirePointerLock()) {
        return;
      }
      this.audio.unlock();
      if (!this.isPointerLocked()) {
        this.requestCanvasPointerLock();
      }
    };

    this.handlePointerLockError = (): void => {
      this.pointerLockBlocked = true;
      this.fireLatchActive = false;
    };

    this.handlePointerLockChange = (): void => {
      const locked = this.isPointerLocked();
      if (this.wasPointerLocked && !locked) {
        const shouldIgnore =
          this.intentionalPointerUnlock ||
          this.debugPanelPaused ||
          this.frozen ||
          this.isPaused ||
          !this.isLiveFirstPersonActive();
        this.intentionalPointerUnlock = false;
        if (!shouldIgnore) {
          // Guard 1 frame so an Escape keypress that released pointer lock cannot immediately unpause
          this.pauseInputGuardFrames = 1;
          this.setPaused(true);
        }
      } else if (locked) {
        this.intentionalPointerUnlock = false;
        this.pointerLockBlocked = false;
      }
      this.wasPointerLocked = locked;
    };

    this.handleDocumentMouseMove = (event: MouseEvent): void => {
      if (
        !this.isPointerLocked() ||
        !this.isLiveFirstPersonActive() ||
        this.isPaused ||
        this.debugPanelPaused ||
        this.frozen
      ) {
        return;
      }
      const dx = event.movementX;
      const dy = event.movementY;
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
        return;
      }
      const isSniperScoped =
        !this.sim.player.inVehicle &&
        this.sim.player.activeWeapon === "mk110-sniper" &&
        this.sim.player.adsBlend > 0.72;
      const adsScale = isSniperScoped
        ? SNIPER_ADS_LOOK_MULT
        : !this.sim.player.inVehicle && this.sim.player.adsBlend > 0.35
          ? ADS_LOOK_MULT
          : 1;
      const sensMult = LOOK_SENSITIVITY_MULT[this.lookSensitivity];
      const invertSign = this.invertY ? -1 : 1;
      this.pendingMouseYaw += dx * MOUSE_LOOK_SENSITIVITY * adsScale * sensMult;
      this.pendingMousePitch += dy * MOUSE_LOOK_SENSITIVITY * adsScale * sensMult * invertSign;
    };

    if (typeof this.canvas.addEventListener === "function") {
      this.canvas.addEventListener("pointerdown", this.handleCanvasPointerDown);
    }
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("pointerlockchange", this.handlePointerLockChange);
      document.addEventListener("pointerlockerror", this.handlePointerLockError);
      document.addEventListener("mousemove", this.handleDocumentMouseMove);
    }

    // 5. Register GameDebugHandle
    this.context.debug?.register(this.createDebugHandle());

    // 6. Paint Frame 0 immediately: loading overlay in progressive mode, full scene in headless mode
    if (useProgressive) {
      this.syncHudOnly();
      void this.runProgressiveStartup(options.scene);
    } else {
      this.coldLoadMs = Number(Math.max(0, nowPerfMs() - this.mountStartMs).toFixed(1));
      this.syncVisualsAndHud(0);
    }
  }

  private isStartupCancelled(scene: Scene): boolean {
    return (
      this.disposed ||
      this.returnedToLauncher ||
      scene.isDisposed ||
      this.frameYielder.isCancelled()
    );
  }

  private yieldNextFrame(): Promise<void> {
    return this.frameYielder.yieldFrame();
  }

  private restoreLoadingRenderMute(): void {
    const mute = this.renderMuteHandle;
    if (mute) {
      this.renderMuteHandle = null;
      mute.restore();
    }
  }

  private computeTier1ModelIds(): CatalogModelId[] {
    const ordered: CatalogModelId[] = [];
    const seen = new Set<CatalogModelId>();
    const push = (id: CatalogModelId | undefined): void => {
      if (id && !seen.has(id)) {
        seen.add(id);
        ordered.push(id);
      }
    };
    for (const id of TIER1_HUB_MODEL_IDS) {
      push(id);
    }
    const player = this.sim.player;
    push(WEAPON_TO_MODEL_ID[player.activeWeapon]);
    push(WEAPON_TO_MODEL_ID[player.loadout.primary]);
    push(WEAPON_TO_MODEL_ID[player.loadout.secondary]);
    push(WEAPON_TO_MODEL_ID[player.loadout.heavy]);
    push(MELEE_TO_MODEL_ID[player.loadout.melee]);
    push(MELEE_TO_MODEL_ID[player.equippedMelee]);
    push(THROWABLE_TO_MODEL_ID[player.loadout.throwable]);
    push(THROWABLE_TO_MODEL_ID[player.equippedThrowable]);
    if (this.sim.vehicle.kind === "thunder") {
      push("vehicle-thunder");
    } else if (this.sim.vehicle.kind === "ambulance") {
      push("vehicle-ambulance");
    }
    return ordered;
  }

  private enqueueModelUpgrade(id: CatalogModelId): void {
    if (
      this.disposed ||
      this.returnedToLauncher ||
      this.scene.isDisposed ||
      this.pendingModelUpgradeSet.has(id)
    ) {
      return;
    }
    this.pendingModelUpgradeSet.add(id);
    this.pendingModelUpgrades.push(id);
  }

  private prioritizeTier2Models(ids: readonly CatalogModelId[]): void {
    if (this.disposed || this.scene.isDisposed || ids.length === 0) {
      return;
    }
    for (let i = ids.length - 1; i >= 0; i -= 1) {
      const id = ids[i];
      if (!id) {
        continue;
      }
      this.tier2StreamHandle?.prioritize(id);
      this.tier1StreamHandle?.prioritize(id);
      const pendingIdx = this.pendingModelUpgrades.indexOf(id);
      if (pendingIdx > 0) {
        this.pendingModelUpgrades.splice(pendingIdx, 1);
        this.pendingModelUpgrades.unshift(id);
      }
    }
  }

  private startTier2BackgroundStream(): void {
    if (
      this.disposed ||
      this.returnedToLauncher ||
      this.scene.isDisposed ||
      this.tier2StreamHandle
    ) {
      return;
    }
    const remaining = this.catalog.getRemainingModelIds();
    if (remaining.length === 0) {
      // Ensure catalog flips ready when all models are already present
      const doneHandle = this.catalog.startBackgroundStream([]);
      doneHandle.cancel();
      return;
    }

    const remainingSet = new Set<CatalogModelId>(remaining);
    const ordered: CatalogModelId[] = [];
    const pushIfRemaining = (id: CatalogModelId): void => {
      if (remainingSet.delete(id)) {
        ordered.push(id);
      }
    };
    for (const id of MISSION_PRIORITY_MODEL_IDS) {
      pushIfRemaining(id);
    }
    for (const id of remainingSet) {
      ordered.push(id);
    }

    const handle = this.catalog.startBackgroundStream(ordered, {
      concurrency: TIER2_MODEL_CONCURRENCY,
      onModelLoaded: (_loaded, _total, id) => {
        if (!this.disposed && !this.scene.isDisposed) {
          this.enqueueModelUpgrade(id);
        }
      },
    });
    this.tier2StreamHandle = handle;
    void handle.promise.then(() => {
      if (this.tier2StreamHandle === handle) {
        this.tier2StreamHandle = null;
      }
    });
  }

  private drainPendingModelUpgrades(budgetMs: number): void {
    if (this.disposed || this.returnedToLauncher || this.scene.isDisposed || !this.sceneBuilt) {
      return;
    }
    if (this.pendingModelUpgrades.length === 0) {
      return;
    }
    const startMs = nowPerfMs();
    let upgradedAny = false;
    let builtZombiePool = false;
    let needWorldRebuild = false;
    let needViewmodelRebuild = false;
    let needHeroRebuild = false;

    while (this.pendingModelUpgrades.length > 0) {
      const id = this.pendingModelUpgrades.shift();
      if (!id) {
        break;
      }
      this.pendingModelUpgradeSet.delete(id);

      const zombieKind = ZOMBIE_KIND_BY_MODEL_ID[id];
      if (zombieKind) {
        this.entitiesRenderer.buildZombieModelPoolForKind(zombieKind);
        builtZombiePool = true;
        upgradedAny = true;
      } else {
        if (WORLD_UPGRADE_MODEL_IDS.has(id)) {
          needWorldRebuild = true;
        }
        if (VIEWMODEL_UPGRADE_MODEL_IDS.has(id)) {
          needViewmodelRebuild = true;
        }
        if (HERO_UPGRADE_MODEL_IDS.has(id)) {
          needHeroRebuild = true;
        }
      }

      if (budgetMs > 0 && nowPerfMs() - startMs >= budgetMs) {
        break;
      }
    }

    if (needWorldRebuild) {
      this.worldRenderer.rebuildFromModels();
      upgradedAny = true;
    }
    if (needViewmodelRebuild) {
      this.viewmodelRenderer.rebuildFromModels();
      upgradedAny = true;
    }
    if (needHeroRebuild) {
      this.entitiesRenderer.rebuildHeroModels();
      upgradedAny = true;
    }
    if (builtZombiePool) {
      this.entitiesRenderer.finalizeZombieModelPools();
    }
    if (upgradedAny) {
      this.staticVisualsSynced = false;
      if (this.sim.mode === "hub" && this.sim.hubModal === "barracks") {
        this.hud.refreshBarracksArt();
      }
    }
  }

  private async ensureAllModelsLoaded(): Promise<boolean> {
    if (this.isStartupCancelled(this.scene)) {
      return false;
    }
    if (this.tier1StreamHandle) {
      await this.tier1StreamHandle.promise;
    }
    if (this.isStartupCancelled(this.scene)) {
      return false;
    }
    if (!this.catalog.areModelsReady()) {
      if (!this.tier2StreamHandle) {
        this.startTier2BackgroundStream();
      }
      const remaining = this.catalog.getRemainingModelIds();
      this.prioritizeTier2Models(remaining);
      if (this.tier2StreamHandle) {
        await this.tier2StreamHandle.promise;
      } else if (remaining.length > 0) {
        await this.catalog.loadProgressive({
          ids: remaining,
          concurrency: TIER1_MODEL_CONCURRENCY,
          onModelLoaded: (_loaded, _total, id) => {
            this.enqueueModelUpgrade(id);
          },
        });
      }
    }
    if (this.isStartupCancelled(this.scene)) {
      return false;
    }
    // Ensure every loaded model is staged in renderers synchronously before resolving
    for (const id of TOXIC_MODEL_IDS) {
      if (this.catalog.isLoaded(id)) {
        this.enqueueModelUpgrade(id);
      }
    }
    this.drainPendingModelUpgrades(0);
    if (this.sceneBuilt && !this.isLoading) {
      this.syncVisualsAndHud(0, true);
    }
    return this.catalog.areModelsReady() && this.pendingModelUpgrades.length === 0;
  }

  private setLoadingProgress(progress: number, stageLabel: string, detailLabel: string): void {
    if (this.disposed || this.returnedToLauncher || !this.isLoading) {
      return;
    }
    this.loadingState = {
      active: true,
      progress: clamp(progress, 0, 1),
      stageLabel,
      detailLabel,
    };
    this.syncHudOnly();
  }

  private async runProgressiveStartup(scene: Scene): Promise<void> {
    let pendingWorldTextures: ToxicWorldTexturePack | null = null;
    let pendingGoreTextures: GoreTexturePack | null = null;
    let worldBuilt = false;
    let entitiesInitialized = false;

    const cleanupPendingTextures = (): void => {
      if (pendingWorldTextures) {
        pendingWorldTextures.dispose();
        pendingWorldTextures = null;
      }
      if (pendingGoreTextures) {
        pendingGoreTextures.dispose();
        pendingGoreTextures = null;
      }
    };

    const cancelTier1Stream = (): void => {
      if (this.tier1StreamHandle) {
        this.tier1StreamHandle.cancel();
        this.tier1StreamHandle = null;
      }
    };

    const yieldFrame = (): Promise<void> => this.yieldNextFrame();

    try {
      // Yield once so Frame 0 paints the opaque loading screen in < 16ms before texture work begins
      await yieldFrame();
      if (this.isStartupCancelled(scene)) {
        cleanupPendingTextures();
        return;
      }

      // Kick off Tier-1 Outpost Hub + active loadout GLB fetches in parallel with Stage 1 textures
      const tier1Ids =
        this.tier1ModelIds.length > 0 ? this.tier1ModelIds : this.computeTier1ModelIds();
      const tier1Total = tier1Ids.length;
      let tier1LoadedCount = 0;
      let tier1ProgressActive = false;
      const tier1Handle = this.catalog.startBackgroundStream(tier1Ids, {
        concurrency: TIER1_MODEL_CONCURRENCY,
        onModelLoaded: (_loaded, _total, id) => {
          tier1LoadedCount = Math.min(tier1Total, tier1LoadedCount + 1);
          if (tier1ProgressActive && !this.isStartupCancelled(scene)) {
            const ratio = tier1Total > 0 ? tier1LoadedCount / tier1Total : 1;
            this.setLoadingProgress(
              0.46 + ratio * 0.34,
              "LOADING OUTPOST & LOADOUT",
              `Streaming Outpost assets (${String(tier1LoadedCount)}/${String(tier1Total)}): ${formatModelDisplayName(id)}`,
            );
          }
        },
      });
      this.tier1StreamHandle = tier1Handle;

      // Stage 1 (0.05 -> 0.35): Procedural terrain/mud textures + gore decals (parallel with Tier-1 fetch)
      this.setLoadingProgress(0.05, "SYNTHESIZING TERRAIN & MUD", "Generating valley ground...");
      pendingWorldTextures = await createToxicWorldTexturesProgressive(scene, {
        skipHeavyBumps: isXboxHostApp(),
        yieldFrame,
        isCancelled: () => this.isStartupCancelled(scene),
        onProgress: (ratio, detail) => {
          this.setLoadingProgress(0.05 + ratio * 0.27, "SYNTHESIZING TERRAIN & MUD", detail);
        },
      });
      if (this.isStartupCancelled(scene)) {
        cancelTier1Stream();
        cleanupPendingTextures();
        return;
      }

      await yieldFrame();
      if (this.isStartupCancelled(scene)) {
        cancelTier1Stream();
        cleanupPendingTextures();
        return;
      }

      this.setLoadingProgress(
        0.33,
        "SYNTHESIZING TERRAIN & MUD",
        "Preparing gore & sludge decals...",
      );
      pendingGoreTextures = createGoreTexturePack(scene);
      if (this.isStartupCancelled(scene)) {
        cancelTier1Stream();
        cleanupPendingTextures();
        return;
      }
      this.setLoadingProgress(0.35, "SYNTHESIZING TERRAIN & MUD", "Surface textures ready");

      await yieldFrame();
      if (this.isStartupCancelled(scene)) {
        cancelTier1Stream();
        cleanupPendingTextures();
        return;
      }

      // Stage 2 (0.35 -> 0.45): Outpost valley geometry + base entity rigs
      this.setLoadingProgress(
        0.38,
        "CONSTRUCTING OUTPOST VALLEY",
        "Building terrain, roads & drill sites...",
      );
      const worldTextures = pendingWorldTextures;
      pendingWorldTextures = null; // Ownership transferred to worldRenderer
      this.worldRenderer.buildWithTextures(worldTextures);
      worldBuilt = true;
      this.syncAtmosphereIfNeeded(true);
      if (this.isStartupCancelled(scene)) {
        cancelTier1Stream();
        cleanupPendingTextures();
        return;
      }

      await yieldFrame();
      if (this.isStartupCancelled(scene)) {
        cancelTier1Stream();
        cleanupPendingTextures();
        return;
      }

      this.setLoadingProgress(
        0.43,
        "CONSTRUCTING OUTPOST VALLEY",
        "Staging Maverick 4x4 & combat VFX pools...",
      );
      const goreTextures = pendingGoreTextures;
      pendingGoreTextures = null; // Ownership transferred to entitiesRenderer
      this.entitiesRenderer.initializeBaseRigs(goreTextures);
      entitiesInitialized = true;
      if (this.isStartupCancelled(scene)) {
        cancelTier1Stream();
        return;
      }
      this.setLoadingProgress(0.45, "CONSTRUCTING OUTPOST VALLEY", "Outpost geometry staged");

      await yieldFrame();
      if (this.isStartupCancelled(scene)) {
        cancelTier1Stream();
        return;
      }

      // Stage 3 (0.46 -> 0.80): Await already-in-flight Tier-1 Outpost & loadout GLB fetch
      tier1ProgressActive = true;
      const initialTier1Ratio = tier1Total > 0 ? tier1LoadedCount / tier1Total : 1;
      this.setLoadingProgress(
        0.46 + initialTier1Ratio * 0.34,
        "LOADING OUTPOST & LOADOUT",
        tier1LoadedCount >= tier1Total
          ? "Outpost Hub assets ready"
          : `Streaming Outpost assets (${String(tier1LoadedCount)}/${String(tier1Total)})...`,
      );
      const tier1Ok = await tier1Handle.promise;
      if (this.tier1StreamHandle === tier1Handle) {
        this.tier1StreamHandle = null;
      }
      if (!tier1Ok || this.isStartupCancelled(scene)) {
        return;
      }
      this.tier1Ready = true;
      this.setLoadingProgress(0.8, "LOADING OUTPOST & LOADOUT", "Outpost Hub assets ready");

      await yieldFrame();
      if (this.isStartupCancelled(scene)) {
        return;
      }

      // Stage 4 (0.80 -> 0.94): Stage Tier-1 Outpost world, viewmodel, and hero models
      this.setLoadingProgress(0.81, "STAGING OUTPOST HUB", "Placing Outpost props & cover...");
      this.worldRenderer.rebuildFromModels();
      if (this.isStartupCancelled(scene)) {
        return;
      }

      await yieldFrame();
      if (this.isStartupCancelled(scene)) {
        return;
      }

      this.setLoadingProgress(
        0.86,
        "STAGING OUTPOST HUB",
        "Mounting weapons, Maverick 4x4 & squad...",
      );
      this.viewmodelRenderer.rebuildFromModels();
      this.entitiesRenderer.rebuildHeroModels();
      if (this.isStartupCancelled(scene)) {
        return;
      }

      await yieldFrame();
      if (this.isStartupCancelled(scene)) {
        return;
      }

      let builtAnyZombiePool = false;
      for (let i = 0; i < PROGRESSIVE_ZOMBIE_KINDS.length; i += 1) {
        const kind = PROGRESSIVE_ZOMBIE_KINDS[i];
        if (!kind) {
          continue;
        }
        const zombieModelId = `zombie-${kind}` as CatalogModelId;
        if (!this.catalog.isLoaded(zombieModelId)) {
          continue;
        }
        this.setLoadingProgress(
          0.88 + ((i + 1) / PROGRESSIVE_ZOMBIE_KINDS.length) * 0.05,
          "STAGING OUTPOST HUB",
          `Staging ${kind} horde pool...`,
        );
        this.entitiesRenderer.buildZombieModelPoolForKind(kind);
        builtAnyZombiePool = true;
        if (this.isStartupCancelled(scene)) {
          return;
        }
        await yieldFrame();
        if (this.isStartupCancelled(scene)) {
          return;
        }
      }
      if (builtAnyZombiePool) {
        this.entitiesRenderer.finalizeZombieModelPools();
      }

      // Restore camera layerMask, shadows & HDR post-processes right before Stage 5 shader warmup
      this.restoreLoadingRenderMute();
      this.setLoadingProgress(0.94, "WARMING SHADERS", "Compiling WebGL2 shaders...");

      // Stage 5 (0.94 -> 1.00): Sync Hub camera & world FIRST, then warm both hemispheres behind opaque loading screen
      this.sceneBuilt = true;
      this.shaderWarmupPass = 1;
      this.worldRenderer.setShaderWarmupActive(true);
      this.syncVisualsAndHud(0, true);
      setEntitiesShaderWarmup(this.entitiesRenderer, true);
      this.viewmodelRenderer.setShaderWarmupActive(true);

      await yieldFrame();
      if (this.isStartupCancelled(scene)) {
        this.shaderWarmupPass = 0;
        this.worldRenderer.setShaderWarmupActive(false);
        setEntitiesShaderWarmup(this.entitiesRenderer, false);
        this.viewmodelRenderer.setShaderWarmupActive(false);
        return;
      }

      // Warmup Pass 2: rotate 180 deg behind at wide FOV so all rear Hub/valley landmarks compile pre-reveal
      this.shaderWarmupPass = 2;
      this.setLoadingProgress(0.96, "WARMING SHADERS", "Compiling valley shaders...");
      this.syncCamera(0);

      await yieldFrame();
      if (this.isStartupCancelled(scene)) {
        this.shaderWarmupPass = 0;
        this.worldRenderer.setShaderWarmupActive(false);
        setEntitiesShaderWarmup(this.entitiesRenderer, false);
        this.viewmodelRenderer.setShaderWarmupActive(false);
        return;
      }

      this.shaderWarmupPass = 0;
      this.worldRenderer.setShaderWarmupActive(false);
      setEntitiesShaderWarmup(this.entitiesRenderer, false);
      this.viewmodelRenderer.setShaderWarmupActive(false);
      this.setLoadingProgress(0.98, "WARMING SHADERS", "Finalizing render pipeline...");
      this.syncVisualsAndHud(0, true);

      await yieldFrame();
      if (this.isStartupCancelled(scene)) {
        return;
      }

      // Wait briefly for compact Hub boot audio (UI, Hub music, rain, range weapons & footsteps).
      const audioWaitStartMs = nowPerfMs();
      while (
        this.audio.isCombatAudioPending() &&
        nowPerfMs() - audioWaitStartMs < COMBAT_AUDIO_WAIT_MAX_MS
      ) {
        this.setLoadingProgress(0.99, "LOADING SOUND", "Decoding Outpost & weapon audio...");
        await yieldFrame();
        if (this.isStartupCancelled(scene)) {
          return;
        }
      }

      this.isLoading = false;
      this.loadingState = null;
      if (this.coldLoadMs === null) {
        this.coldLoadMs = Number(Math.max(0, nowPerfMs() - this.mountStartMs).toFixed(1));
      }
      this.postTransitionGuardFrames = 1;
      this.syncVisualsAndHud(0, true);
      // Stream remaining Tier-2 operations/boss/vehicles/horde models in background post-reveal
      this.startTier2BackgroundStream();
    } catch {
      cancelTier1Stream();
      cleanupPendingTextures();
      this.restoreLoadingRenderMute();
      if (!this.isStartupCancelled(scene)) {
        this.shaderWarmupPass = 0;
        this.worldRenderer.setShaderWarmupActive(false);
        setEntitiesShaderWarmup(this.entitiesRenderer, false);
        this.viewmodelRenderer.setShaderWarmupActive(false);

        if (worldBuilt && !entitiesInitialized) {
          try {
            this.entitiesRenderer.initializeBaseRigs();
            entitiesInitialized = true;
          } catch {
            // Base rig fallback failed; keep error loading overlay active
          }
        }

        if (worldBuilt && entitiesInitialized) {
          this.sceneBuilt = true;
          this.isLoading = false;
          this.loadingState = null;
          if (this.coldLoadMs === null) {
            this.coldLoadMs = Number(Math.max(0, nowPerfMs() - this.mountStartMs).toFixed(1));
          }
          this.postTransitionGuardFrames = 1;
          this.syncVisualsAndHud(0, true);
          this.startTier2BackgroundStream();
        } else {
          this.sceneBuilt = false;
          this.isLoading = true;
          this.loadingState = {
            active: true,
            progress: 0,
            stageLabel: "STARTUP FAILED",
            detailLabel: "Unable to initialize 3D scene. Return to Launcher to retry.",
          };
          this.syncHudOnly();
        }
      }
    }
  }

  private isLiveFirstPersonActive(): boolean {
    return this.sim.mode === "playing" || (this.sim.mode === "hub" && this.sim.hubModal === "none");
  }

  private resetVmMotionScratch(): void {
    this.vmMotionScratch.lookDeltaYaw = 0;
    this.vmMotionScratch.lookDeltaPitch = 0;
    this.vmMotionScratch.strafeVel = 0;
    this.vmMotionScratch.forwardVel = 0;
    this.vmMotionScratch.verticalVel = 0;
    this.vmMotionScratch.landedImpulse = 0;
  }

  private isPointerLocked(): boolean {
    return typeof document !== "undefined" && document.pointerLockElement === this.canvas;
  }

  private canAcquirePointerLock(): boolean {
    return (
      !this.isLoading &&
      this.isLiveFirstPersonActive() &&
      !this.isPaused &&
      !this.debugPanelPaused &&
      !this.frozen
    );
  }

  private getActiveInputMode(): InputDisplayMode {
    if (this.debugInputModeOverride !== null) {
      return this.debugInputModeOverride;
    }
    const activeBinding = this.context.input.getLastActiveBinding?.();
    if (activeBinding) {
      return activeBinding.kind === "gamepad" ? "xbox" : "keyboard-mouse";
    }
    return this.context.input.getSnapshot().gamepadConnected ? "xbox" : "keyboard-mouse";
  }

  private releasePointerLock(): void {
    if (this.isPointerLocked()) {
      this.intentionalPointerUnlock = true;
      exitPointerLockIfOwned(this.canvas);
    }
  }

  private requestCanvasPointerLock(): void {
    if (!this.canAcquirePointerLock()) {
      return;
    }
    if (
      typeof document !== "undefined" &&
      document.pointerLockElement !== this.canvas &&
      typeof this.canvas.requestPointerLock === "function"
    ) {
      if (!this.pointerLockBlocked) {
        // Latch firing until triggerRight / LMB is released so acquiring pointer lock never shoots
        this.fireLatchActive = true;
      }
      try {
        const result: unknown = this.canvas.requestPointerLock();
        if (result && typeof (result as Promise<void>).then === "function") {
          void (result as Promise<void>).then(
            () => {
              if (this.disposed || !this.canAcquirePointerLock()) {
                if (!this.disposed) {
                  this.intentionalPointerUnlock = true;
                }
                exitPointerLockIfOwned(this.canvas);
                return;
              }
              this.pointerLockBlocked = false;
            },
            () => {
              if (!this.disposed) {
                this.pointerLockBlocked = true;
                this.fireLatchActive = false;
              }
            },
          );
        }
      } catch {
        this.pointerLockBlocked = true;
        this.fireLatchActive = false;
      }
    }
  }

  private hydrateSimFromProgress(): void {
    this.sim.applyPersistentProgress(this.progress);
  }

  private syncAtmosphereIfNeeded(force = false): void {
    const opId = this.sim.operationId;
    const hubMode = this.sim.mode === "hub";
    const cataclysmActive = !hubMode && this.sim.cataclysmStormActive;
    if (
      !force &&
      this.lastAtmosphereOp === opId &&
      this.lastAtmosphereHubMode === hubMode &&
      this.lastAtmosphereCataclysm === cataclysmActive
    ) {
      return;
    }
    this.lastAtmosphereOp = opId;
    this.lastAtmosphereHubMode = hubMode;
    this.lastAtmosphereCataclysm = cataclysmActive;
    this.worldRenderer.setAtmospherePreset(opId, { hubMode, cataclysmActive });
  }

  private setBarracksTab(tab: BarracksTabId, playSound = false): void {
    this.sim.setBarracksTab(tab);
    if (tab === "play") {
      this.barracksFocusSection = "operation";
      this.sim.barracksFocusSection = "operation";
      this.focusIndex = Math.max(0, OPERATION_ORDER.indexOf(this.sim.operationId));
    } else if (tab === "class") {
      this.focusIndex = Math.max(0, CLASS_ORDER.indexOf(this.sim.classId));
    } else {
      this.focusIndex = 0;
    }
    if (playSound) {
      this.audio.playUiMove();
    }
    this.syncHudOnly();
  }

  private selectVehicle(vehicle: VehicleKind | "auto", playSound = false): void {
    this.sim.setSelectedVehicle(vehicle);
    if (vehicle === "thunder") {
      this.prioritizeTier2Models(["vehicle-thunder", "vehicle-cab-interior"]);
    } else if (vehicle === "ambulance") {
      this.prioritizeTier2Models(["vehicle-ambulance", "vehicle-cab-interior"]);
    } else if (vehicle === "auto") {
      this.prioritizeTier2Models(["vehicle-thunder", "vehicle-ambulance", "vehicle-cab-interior"]);
    }
    if (this.progress.selectedVehicle !== vehicle) {
      this.progress = { ...this.progress, selectedVehicle: vehicle };
      saveProgress(this.storage, this.progress);
    }
    if (playSound) {
      this.audio.playUiMove();
    }
    this.syncVisualsAndHud(0);
  }

  private setVehicleCameraMode(mode: VehicleCameraMode, playSound = false): void {
    if (this.sim.vehicleCameraMode === mode) {
      return;
    }
    if (mode === "cab") {
      this.prioritizeTier2Models(["vehicle-cab-interior"]);
    }
    this.sim.setVehicleCameraMode(mode);
    setEntitiesVehicleCameraMode(this.entitiesRenderer, mode);
    if (playSound) {
      this.audio.playUiMove();
    }
    this.syncVisualsAndHud(0);
  }

  private selectPersonalization(
    partial: Partial<PersonalizationSelection>,
    playSound = false,
  ): void {
    this.sim.setPersonalization(partial);
    if (playSound) {
      this.audio.playUiConfirm();
    }
    this.syncHudOnly();
  }

  private selectJukeboxTrack(track: "hub" | "explore" | "horde" | "boss", playSound = false): void {
    this.sim.setJukeboxTrack(track);
    this.audio.setJukeboxOverride(track);
    if (playSound) {
      this.audio.playUiMove();
    }
    this.syncAudioState();
    this.syncHudOnly();
  }

  private selectLoadout(partial: Partial<LoadoutSelection>, playSound = false): void {
    const current = this.progress.selectedLoadout ?? DEFAULT_LOADOUT;
    const nextLoadout: LoadoutSelection = { ...current, ...partial };
    this.sim.setLoadout(partial);
    const prioritizedLoadout: CatalogModelId[] = [];
    if (partial.primary) prioritizedLoadout.push(WEAPON_TO_MODEL_ID[partial.primary]);
    if (partial.secondary) prioritizedLoadout.push(WEAPON_TO_MODEL_ID[partial.secondary]);
    if (partial.heavy) prioritizedLoadout.push(WEAPON_TO_MODEL_ID[partial.heavy]);
    if (partial.melee) prioritizedLoadout.push(MELEE_TO_MODEL_ID[partial.melee]);
    if (partial.throwable) prioritizedLoadout.push(THROWABLE_TO_MODEL_ID[partial.throwable]);
    if (prioritizedLoadout.length > 0) {
      this.prioritizeTier2Models(prioritizedLoadout);
    }
    this.progress = { ...this.progress, selectedLoadout: nextLoadout };
    saveProgress(this.storage, this.progress);
    if (playSound) {
      this.audio.playUiConfirm();
    }
    this.syncVisualsAndHud(0);
  }

  private selectSkillMorph(
    classId: CommandoClassId,
    morphId: SkillMorphId,
    playSound = false,
  ): boolean {
    const belongsToClass =
      morphId === "base" ||
      SKILL_MORPH_SPECS.some((spec) => spec.classId === classId && spec.id === morphId);
    if (!belongsToClass || !isMorphUnlocked(this.progress, morphId)) {
      return false;
    }
    this.sim.setSkillMorph(classId, morphId);
    const currentMorphs = this.progress.selectedMorphs ?? {
      strike: "base",
      operator: "base",
      medic: "base",
      defender: "base",
    };
    this.progress = {
      ...this.progress,
      selectedMorphs: { ...currentMorphs, [classId]: morphId },
    };
    saveProgress(this.storage, this.progress);
    if (playSound) {
      this.audio.playUiConfirm();
    }
    this.syncVisualsAndHud(0);
    return true;
  }

  private upgradeWeaponRarity(weaponId: WeaponId, playSound = false): boolean {
    const nextProgress = upgradeWeaponWithSludgite(this.progress, weaponId);
    if (!nextProgress) {
      return false;
    }
    this.sim.upgradeWeaponRarity(weaponId);
    this.progress = nextProgress;
    saveProgress(this.storage, this.progress);
    if (playSound) {
      this.audio.playUiConfirm();
    }
    this.syncVisualsAndHud(0);
    return true;
  }

  private grantSludgite(amount: number): number {
    const safe = Number.isFinite(amount) ? Math.max(0, Math.floor(amount)) : 0;
    if (safe > 0) {
      this.sim.grantSludgite(safe);
      this.progress = {
        ...this.progress,
        sludgite: (this.progress.sludgite ?? 0) + safe,
      };
      saveProgress(this.storage, this.progress);
    }
    this.syncHudOnly();
    return this.progress.sludgite ?? 0;
  }

  private grantClassXp(classId: CommandoClassId, xp: number): number {
    const safe = Number.isFinite(xp) ? Math.max(0, Math.floor(xp)) : 0;
    const currentXp = this.progress.classXp ?? { strike: 0, operator: 0, medic: 0, defender: 0 };
    if (safe > 0) {
      this.sim.grantClassXp(classId, safe);
      this.progress = {
        ...this.progress,
        classXp: { ...currentXp, [classId]: currentXp[classId] + safe },
      };
      saveProgress(this.storage, this.progress);
    }
    this.syncHudOnly();
    return this.progress.classXp?.[classId] ?? 0;
  }

  private setChannelVolume(
    channel: "sfx" | "music" | "voice",
    value: number,
    playSound = false,
  ): number {
    const clamped = Math.round(clamp(value, 0, 1) * 20) / 20;
    if (channel === "sfx") {
      this.sfxVolume = clamped;
      this.progress = { ...this.progress, sfxVolume: clamped };
    } else if (channel === "music") {
      this.musicVolume = clamped;
      this.progress = { ...this.progress, musicVolume: clamped };
    } else {
      this.voiceVolume = clamped;
      this.progress = { ...this.progress, voiceVolume: clamped };
    }
    this.audio.setChannelVolumes({
      sfx: this.sfxVolume,
      music: this.musicVolume,
      voice: this.voiceVolume,
    });
    saveProgress(this.storage, this.progress);
    if (playSound) {
      this.audio.playUiMove();
    }
    this.syncHudOnly();
    return clamped;
  }

  private adjustVolume(
    channel: "sfx" | "music" | "voice",
    delta: number,
    playSound = false,
  ): number {
    const current =
      channel === "sfx"
        ? this.sfxVolume
        : channel === "music"
          ? this.musicVolume
          : this.voiceVolume;
    return this.setChannelVolume(channel, current + delta, playSound);
  }

  private setSubtitlesEnabled(enabled: boolean, playSound = false): void {
    this.subtitlesEnabled = enabled;
    this.progress = { ...this.progress, subtitlesEnabled: enabled };
    saveProgress(this.storage, this.progress);
    if (playSound) {
      this.audio.playUiConfirm();
    }
    this.syncHudOnly();
  }

  private isNearUnbuiltFortificationPad(): boolean {
    if (this.sim.mode !== "playing" || this.sim.player.inVehicle) {
      return false;
    }
    const px = this.sim.player.x;
    const pz = this.sim.player.z;
    const forts = this.sim.fortifications;
    const maxDistSq = FORTIFICATION_CYCLE_RADIUS * FORTIFICATION_CYCLE_RADIUS;
    for (let i = 0; i < forts.length; i += 1) {
      const slot = forts[i];
      if (!slot || slot.built) {
        continue;
      }
      const dx = slot.x - px;
      const dz = slot.z - pz;
      if (dx * dx + dz * dz <= maxDistSq) {
        return true;
      }
    }
    return false;
  }

  private updateAimTargetDistance(): void {
    if (this.sim.player.inVehicle || !this.isLiveFirstPersonActive()) {
      return;
    }
    const p = this.sim.player;
    const ox = p.x;
    const oy = p.y + this.currentEyeHeight;
    const oz = p.z;
    const cosP = Math.cos(p.pitch);
    const dx = Math.sin(p.yaw) * cosP;
    const dy = -Math.sin(p.pitch);
    const dz = Math.cos(p.yaw) * cosP;
    let bestDist = 145;

    const enemies = this.sim.enemies;
    for (let i = 0; i < enemies.length; i += 1) {
      const e = enemies[i];
      if (!e || !e.alive) {
        continue;
      }
      const vx = e.x - ox;
      const vy = e.y + e.height * 0.55 - oy;
      const vz = e.z - oz;
      const t = vx * dx + vy * dy + vz * dz;
      if (t <= 0.5 || t >= bestDist) {
        continue;
      }
      const rx = vx - dx * t;
      const ry = vy - dy * t;
      const rz = vz - dz * t;
      const hitRad = Math.max(e.radius * 1.15, e.height * 0.45);
      if (rx * rx + ry * ry + rz * rz <= hitRad * hitRad) {
        bestDist = t;
      }
    }

    const nests = this.sim.nests;
    for (let i = 0; i < nests.length; i += 1) {
      const nest = nests[i];
      if (!nest || nest.destroyed) {
        continue;
      }
      const vx = nest.x - ox;
      const vy = sampleTerrainHeight(nest.x, nest.z) + 1.5 - oy;
      const vz = nest.z - oz;
      const t = vx * dx + vy * dy + vz * dz;
      if (t <= 0.5 || t >= bestDist) {
        continue;
      }
      const rx = vx - dx * t;
      const ry = vy - dy * t;
      const rz = vz - dz * t;
      if (rx * rx + ry * ry + rz * rz <= 2.4 * 2.4) {
        bestDist = t;
      }
    }

    const maxTerrainT = Math.min(bestDist, 145);
    for (let t = 3; t <= maxTerrainT; t += 3) {
      const sy = oy + dy * t;
      const groundY = sampleTerrainHeight(ox + dx * t, oz + dz * t);
      if (sy <= groundY) {
        bestDist = Math.max(1, t - 1.5);
        break;
      }
    }

    this.sim.setAimTargetDistance(Math.round(clamp(bestDist, 1, 145)));
  }

  private selectClass(classId: CommandoClassId, playSound = false): void {
    const changed = this.sim.classId !== classId;
    if (this.sim.mode === "hub") {
      this.sim.switchClassInHub(classId);
    } else {
      this.sim.setClass(classId);
    }
    if (this.progress.selectedClass !== classId) {
      this.progress = { ...this.progress, selectedClass: classId };
      saveProgress(this.storage, this.progress);
    }
    if (playSound && changed) {
      this.audio.playUiMove();
    }
    this.syncVisualsAndHud(0);
  }

  private selectOperation(operationId: OperationId, playSound = false): void {
    this.sim.selectOperation(operationId);
    this.syncAtmosphereIfNeeded(true);
    if (this.progress.selectedOperation !== operationId) {
      this.progress = { ...this.progress, selectedOperation: operationId };
      saveProgress(this.storage, this.progress);
    }
    if (this.sim.mode === "hub" && this.sim.hubModal === "barracks") {
      this.barracksFocusSection = "operation";
      this.sim.barracksFocusSection = "operation";
      this.focusIndex = Math.max(0, OPERATION_ORDER.indexOf(operationId));
    }
    if (playSound) {
      this.audio.playUiMove();
    }
    this.syncVisualsAndHud(0);
  }

  private closeHubModal(playSound = false): void {
    if (this.sim.hubModal === "none") {
      return;
    }
    this.sim.setHubModal("none");
    this.focusIndex = 0;
    this.postTransitionGuardFrames = 1;
    this.pendingMouseYaw = 0;
    this.pendingMousePitch = 0;
    if (this.context.input.isHeld("triggerRight")) {
      this.fireLatchActive = true;
    }
    if (playSound) {
      this.audio.playUiBack();
    }
    this.syncVisualsAndHud(0);
  }

  private startMission(classId?: CommandoClassId, operationId?: OperationId): void {
    let nextProgress = this.progress;
    let progressChanged = false;
    if (classId) {
      this.sim.setClass(classId);
      if (nextProgress.selectedClass !== classId) {
        nextProgress = { ...nextProgress, selectedClass: classId };
        progressChanged = true;
      }
    }
    if (operationId) {
      this.sim.selectOperation(operationId);
      if (nextProgress.selectedOperation !== operationId) {
        nextProgress = { ...nextProgress, selectedOperation: operationId };
        progressChanged = true;
      }
    }
    if (progressChanged) {
      this.progress = nextProgress;
      saveProgress(this.storage, this.progress);
    }
    this.isPaused = false;
    this.focusIndex = 0;
    this.barracksFocusSection = "operation";
    this.debugCameraOverride = null;
    this.debugAdsOverride = null;
    this.postTransitionGuardFrames = 1;
    this.pauseInputGuardFrames = 0;
    this.gameOverGuardSec = 0;
    this.fireLatchActive = this.context.input.isHeld("triggerRight");
    this.resetMovementLatchState();
    this.pendingMouseYaw = 0;
    this.pendingMousePitch = 0;
    this.shakeTime = 0;
    this.shakeIntensity = 0;
    this.currentEyeHeight = PLAYER_EYE_HEIGHT;
    this.resetBlastFlashState();
    this.wasPlayerAirborne = false;
    this.resetVmMotionScratch();
    this.sim.setVehicleCameraMode("chase");
    setEntitiesVehicleCameraMode(this.entitiesRenderer, "chase");
    this.audio.setJukeboxOverride(null);
    this.sim.startMission(this.sim.classId, this.sim.operationId);
    const missionPriorityIds: CatalogModelId[] = [];
    if (this.sim.operationId === "red-tide") {
      missionPriorityIds.push("landmark-church");
    } else if (this.sim.operationId === "slob-blitz") {
      missionPriorityIds.push("motel-wing");
    }
    if (this.sim.vehicle.kind === "thunder") {
      missionPriorityIds.push("vehicle-thunder", "vehicle-cab-interior");
    } else if (this.sim.vehicle.kind === "ambulance") {
      missionPriorityIds.push("vehicle-ambulance", "vehicle-cab-interior");
    }
    missionPriorityIds.push(
      WEAPON_TO_MODEL_ID[this.sim.player.loadout.primary],
      WEAPON_TO_MODEL_ID[this.sim.player.loadout.secondary],
      WEAPON_TO_MODEL_ID[this.sim.player.loadout.heavy],
      MELEE_TO_MODEL_ID[this.sim.player.loadout.melee],
      THROWABLE_TO_MODEL_ID[this.sim.player.loadout.throwable],
      ...MISSION_PRIORITY_MODEL_IDS,
    );
    this.prioritizeTier2Models(missionPriorityIds);
    this.syncAtmosphereIfNeeded(true);
    this.syncVisualsAndHud(0);
  }

  private returnToHub(classId?: CommandoClassId): void {
    if (classId && this.progress.selectedClass !== classId) {
      this.progress = { ...this.progress, selectedClass: classId };
      saveProgress(this.storage, this.progress);
    }
    this.isPaused = false;
    this.focusIndex = 0;
    this.barracksFocusSection = "operation";
    this.debugCameraOverride = null;
    this.debugAdsOverride = null;
    this.postTransitionGuardFrames = 1;
    this.pauseInputGuardFrames = 0;
    this.gameOverGuardSec = 0;
    this.fireLatchActive = this.context.input.isHeld("triggerRight");
    this.resetMovementLatchState();
    this.pendingMouseYaw = 0;
    this.pendingMousePitch = 0;
    this.shakeTime = 0;
    this.shakeIntensity = 0;
    this.currentEyeHeight = PLAYER_EYE_HEIGHT;
    this.resetBlastFlashState();
    this.wasPlayerAirborne = false;
    this.resetVmMotionScratch();
    this.sim.setVehicleCameraMode("chase");
    setEntitiesVehicleCameraMode(this.entitiesRenderer, "chase");
    this.releasePointerLock();
    this.sim.enterHub(classId ?? this.sim.classId);
    this.syncAtmosphereIfNeeded(true);
    this.syncVisualsAndHud(0);
  }

  private setPaused(paused: boolean): void {
    if (this.sim.mode !== "playing" && this.sim.mode !== "hub") {
      return;
    }
    if (this.isPaused === paused) {
      return;
    }
    this.isPaused = paused;
    this.staticVisualsSynced = false;
    this.focusIndex = 0;
    this.pendingMouseYaw = 0;
    this.pendingMousePitch = 0;
    if (paused) {
      // Opening a menu drops any half-finished interact hold, so letting go of X/R in the pause menu
      // is not read as a reload tap on resume.
      this.sim.cancelInteract();
      this.resetMovementLatchState();
      this.releasePointerLock();
    } else {
      this.postTransitionGuardFrames = 1;
      this.pauseInputGuardFrames = 0;
      if (this.context.input.isHeld("triggerRight")) {
        this.fireLatchActive = true;
      }
      this.interactLatchActive = this.context.input.isHeld("actionSecondary");
    }
    this.syncAudioState();
    this.syncHudOnly();
  }

  private triggerReturnToLauncher(): void {
    if (this.returnedToLauncher) {
      return;
    }
    this.returnedToLauncher = true;
    this.frameYielder.cancel();
    if (this.tier1StreamHandle) {
      this.tier1StreamHandle.cancel();
      this.tier1StreamHandle = null;
    }
    if (this.tier2StreamHandle) {
      this.tier2StreamHandle.cancel();
      this.tier2StreamHandle = null;
    }
    this.releasePointerLock();
    this.context.returnToLauncher();
  }

  private addCameraShake(intensity: number, durationSec: number): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTime = Math.max(this.shakeTime, durationSec);
  }

  private resetBlastFlashState(): void {
    this.blastLightTimerSec = 0;
    this.blastLightPeakIntensity = 0;
    this.blastFovKickSec = 0;
    this.blastFovKickPeak = 0;
    this.meleePitchKickSec = 0;
    this.meleePitchKickPeak = 0;
    this.lastSeenExplosionId = -1;
  }

  private getFxPointLight(): PointLight | null {
    if (this.cachedFxPointLight) {
      return this.cachedFxPointLight;
    }
    const found = this.scene.getLightByName("toxic-fx-flash");
    if (found instanceof PointLight) {
      this.cachedFxPointLight = found;
      return found;
    }
    return null;
  }

  private triggerBlastLightFlash(
    x: number,
    y: number,
    z: number,
    heavy: boolean,
    radius = 8,
  ): void {
    this.blastLightX = x;
    this.blastLightY = y + 1.4;
    this.blastLightZ = z;
    this.blastLightDurationSec = 0.32;
    this.blastLightTimerSec = 0.32;
    this.blastLightPeakIntensity = heavy ? 8.5 : 6.8;
    this.blastLightRange = Math.max(20, radius * 2.8);
  }

  private triggerMuzzleLightFlash(
    x: number,
    y: number,
    z: number,
    intensity: number,
    range: number,
  ): void {
    // Never override an active explosion flash
    if (this.blastLightTimerSec > 0.04) {
      return;
    }
    this.blastLightX = x;
    this.blastLightY = y;
    this.blastLightZ = z;
    this.blastLightDurationSec = 0.065;
    this.blastLightTimerSec = 0.065;
    this.blastLightPeakIntensity = intensity;
    this.blastLightRange = range;
  }

  private syncBlastLightFlash(dtSec: number): void {
    const refX = this.sim.player.inVehicle ? this.sim.vehicle.x : this.sim.player.x;
    const refZ = this.sim.player.inVehicle ? this.sim.vehicle.z : this.sim.player.z;
    const maxDistSq = 28 * 28;
    const explosions = this.sim.explosions;

    for (let i = explosions.length - 1; i >= 0; i -= 1) {
      const ex = explosions[i];
      if (!ex) {
        continue;
      }
      const dx = ex.x - refX;
      const dz = ex.z - refZ;
      if (dx * dx + dz * dz > maxDistSq) {
        continue;
      }
      const age = Math.max(0, ex.maxTtlSec - ex.ttlSec);
      if (ex.id > this.lastSeenExplosionId) {
        this.lastSeenExplosionId = ex.id;
        if (age < 0.32) {
          this.triggerBlastLightFlash(ex.x, ex.y, ex.z, ex.radius >= 8.2, ex.radius);
          this.blastLightTimerSec = Math.max(0.01, 0.32 - age);
        }
        break;
      }
      if (this.blastLightTimerSec <= 0 && age < 0.32) {
        this.triggerBlastLightFlash(ex.x, ex.y, ex.z, ex.radius >= 8.2, ex.radius);
        this.blastLightTimerSec = Math.max(0.01, 0.32 - age);
        break;
      }
    }

    if (this.blastLightTimerSec <= 0) {
      // Reuse existing pooled toxic-fx-flash PointLight (strictly <= 4 active lights) to track active
      // Strike Kinetic Fireballs or nearby lingering Ground Fire patches when no blast/EMP/muzzle flash owns it
      const fxLight = this.getFxPointLight();
      if (!fxLight || fxLight.intensity > 0.01) {
        return;
      }

      let nearestFireball: (typeof this.sim.projectiles)[number] | null = null;
      let nearestFireballDistSq = 36 * 36;
      const projectiles = this.sim.projectiles;
      for (let i = 0; i < projectiles.length; i += 1) {
        const proj = projectiles[i];
        if (!proj || proj.kind !== "fireball") {
          continue;
        }
        const dx = proj.x - refX;
        const dz = proj.z - refZ;
        const distSq = dx * dx + dz * dz;
        if (distSq < nearestFireballDistSq) {
          nearestFireballDistSq = distSq;
          nearestFireball = proj;
        }
      }

      if (nearestFireball) {
        const pulse = 0.5 + 0.5 * Math.sin(this.sim.visualTimeSec * 22);
        Color3.LerpToRef(
          this.fireballWarmColor,
          this.fireballCyanColor,
          pulse * 0.42,
          this.fireballLightScratch,
        );
        fxLight.position.set(nearestFireball.x, nearestFireball.y + 0.35, nearestFireball.z);
        fxLight.diffuse.copyFrom(this.fireballLightScratch);
        fxLight.intensity = 2.8 + Math.sin(this.sim.visualTimeSec * 28) * 0.35;
        fxLight.range = 14;
        return;
      }

      let nearestFirePatch: (typeof this.sim.groundFirePatches)[number] | null = null;
      let nearestPatchDistSq = 22 * 22;
      const patches = this.sim.groundFirePatches;
      for (let i = 0; i < patches.length; i += 1) {
        const patch = patches[i];
        if (!patch || patch.ttlSec <= 0) {
          continue;
        }
        const dx = patch.x - refX;
        const dz = patch.z - refZ;
        const distSq = dx * dx + dz * dz;
        if (distSq < nearestPatchDistSq) {
          nearestPatchDistSq = distSq;
          nearestFirePatch = patch;
        }
      }

      if (nearestFirePatch) {
        const fadeFactor = clamp(
          (nearestFirePatch.ttlSec / Math.max(0.5, nearestFirePatch.maxTtlSec)) * 2.2,
          0.25,
          1,
        );
        const flicker = 1.35 + Math.sin(this.sim.visualTimeSec * 19 + nearestFirePatch.id) * 0.22;
        fxLight.position.set(nearestFirePatch.x, nearestFirePatch.y + 0.85, nearestFirePatch.z);
        fxLight.diffuse.copyFrom(this.groundFireLightColor);
        fxLight.intensity = flicker * fadeFactor;
        fxLight.range = Math.max(8, nearestFirePatch.radius * 3.8);
      }
      return;
    }

    const u = clamp(this.blastLightTimerSec / Math.max(0.01, this.blastLightDurationSec), 0, 1);
    const falloff = u * u;
    const fxLight = this.getFxPointLight();
    if (fxLight) {
      fxLight.position.set(this.blastLightX, this.blastLightY, this.blastLightZ);
      fxLight.diffuse.copyFrom(this.blastLightColor);
      fxLight.intensity = this.blastLightPeakIntensity * falloff;
      fxLight.range = this.blastLightRange;
    }
    if (dtSec > 0) {
      this.blastLightTimerSec = Math.max(0, this.blastLightTimerSec - dtSec);
    }
  }

  private handleBarracksInput(input: InputSnapshot): boolean {
    const jp = input.justPressed;

    if (jp.cancel || jp.pause) {
      this.closeHubModal(true);
      return true;
    }

    if (jp.bumperLeft || jp.bumperRight) {
      const dir = jp.bumperLeft ? -1 : 1;
      const curIdx = Math.max(0, BARRACKS_TAB_ORDER.indexOf(this.sim.barracksTab));
      const nextIdx = (curIdx + dir + BARRACKS_TAB_ORDER.length) % BARRACKS_TAB_ORDER.length;
      const nextTab = BARRACKS_TAB_ORDER[nextIdx] ?? "play";
      this.setBarracksTab(nextTab, true);
      return false;
    }

    const activeTab = this.sim.barracksTab;
    if (activeTab === "class") {
      if (jp.up || jp.dpadUp || jp.down || jp.dpadDown) {
        const dir = jp.up || jp.dpadUp ? -1 : 1;
        const idx = Math.max(0, CLASS_ORDER.indexOf(this.sim.classId));
        const nextIdx = (idx + dir + CLASS_ORDER.length) % CLASS_ORDER.length;
        const nextClass = CLASS_ORDER[nextIdx] ?? "strike";
        this.focusIndex = nextIdx;
        this.selectClass(nextClass, true);
        return false;
      }
      if (jp.left || jp.dpadLeft || jp.right || jp.dpadRight || jp.confirm) {
        const dir = jp.left || jp.dpadLeft ? -1 : 1;
        const classMorphs = SKILL_MORPH_SPECS.filter(
          (spec) => spec.classId === this.sim.classId && isMorphUnlocked(this.progress, spec.id),
        );
        if (classMorphs.length > 0) {
          const currentMorph = this.progress.selectedMorphs?.[this.sim.classId] ?? "base";
          const curIdx = Math.max(
            0,
            classMorphs.findIndex((m) => m.id === currentMorph),
          );
          const nextIdx = (curIdx + dir + classMorphs.length) % classMorphs.length;
          const nextMorph = classMorphs[nextIdx]?.id ?? "base";
          this.selectSkillMorph(this.sim.classId, nextMorph, true);
        }
        return false;
      }
      return false;
    }

    if (activeTab === "loadout") {
      const rowCount = 5;
      if (jp.up || jp.dpadUp) {
        this.focusIndex = (this.focusIndex + rowCount - 1) % rowCount;
        this.audio.playUiMove();
        return false;
      }
      if (jp.down || jp.dpadDown) {
        this.focusIndex = (this.focusIndex + 1) % rowCount;
        this.audio.playUiMove();
        return false;
      }
      if (jp.left || jp.dpadLeft || jp.right || jp.dpadRight || jp.confirm) {
        const dir = jp.left || jp.dpadLeft ? -1 : 1;
        const currentLoadout = this.progress.selectedLoadout ?? DEFAULT_LOADOUT;
        const row = this.focusIndex % rowCount;
        if (row === 0) {
          const idx = Math.max(0, PRIMARY_WEAPON_ORDER.indexOf(currentLoadout.primary));
          const next =
            PRIMARY_WEAPON_ORDER[
              (idx + dir + PRIMARY_WEAPON_ORDER.length) % PRIMARY_WEAPON_ORDER.length
            ] ?? DEFAULT_LOADOUT.primary;
          this.selectLoadout({ primary: next }, true);
        } else if (row === 1) {
          const idx = Math.max(0, SECONDARY_WEAPON_ORDER.indexOf(currentLoadout.secondary));
          const next =
            SECONDARY_WEAPON_ORDER[
              (idx + dir + SECONDARY_WEAPON_ORDER.length) % SECONDARY_WEAPON_ORDER.length
            ] ?? DEFAULT_LOADOUT.secondary;
          this.selectLoadout({ secondary: next }, true);
        } else if (row === 2) {
          const idx = Math.max(0, HEAVY_WEAPON_ORDER.indexOf(currentLoadout.heavy));
          const next =
            HEAVY_WEAPON_ORDER[
              (idx + dir + HEAVY_WEAPON_ORDER.length) % HEAVY_WEAPON_ORDER.length
            ] ?? DEFAULT_LOADOUT.heavy;
          this.selectLoadout({ heavy: next }, true);
        } else if (row === 3) {
          const idx = Math.max(0, MELEE_WEAPON_ORDER.indexOf(currentLoadout.melee));
          const next =
            MELEE_WEAPON_ORDER[
              (idx + dir + MELEE_WEAPON_ORDER.length) % MELEE_WEAPON_ORDER.length
            ] ?? DEFAULT_LOADOUT.melee;
          this.selectLoadout({ melee: next }, true);
        } else {
          const idx = Math.max(0, THROWABLE_ORDER.indexOf(currentLoadout.throwable));
          const next =
            THROWABLE_ORDER[(idx + dir + THROWABLE_ORDER.length) % THROWABLE_ORDER.length] ??
            DEFAULT_LOADOUT.throwable;
          this.selectLoadout({ throwable: next }, true);
        }
        return false;
      }
      return false;
    }

    if (activeTab === "armory") {
      const len = ALL_WEAPON_IDS.length;
      if (jp.up || jp.dpadUp || jp.left || jp.dpadLeft) {
        this.focusIndex = (this.focusIndex + len - 1) % len;
        this.audio.playUiMove();
        return false;
      }
      if (jp.down || jp.dpadDown || jp.right || jp.dpadRight) {
        this.focusIndex = (this.focusIndex + 1) % len;
        this.audio.playUiMove();
        return false;
      }
      if (jp.confirm) {
        const weaponId = ALL_WEAPON_IDS[this.focusIndex % len];
        if (weaponId) {
          this.upgradeWeaponRarity(weaponId, true);
        }
        return false;
      }
      return false;
    }

    if (activeTab === "personalization") {
      const rowCount = 3;
      if (jp.up || jp.dpadUp) {
        this.focusIndex = (this.focusIndex + rowCount - 1) % rowCount;
        this.audio.playUiMove();
        return false;
      }
      if (jp.down || jp.dpadDown) {
        this.focusIndex = (this.focusIndex + 1) % rowCount;
        this.audio.playUiMove();
        return false;
      }
      if (jp.left || jp.dpadLeft || jp.right || jp.dpadRight || jp.confirm) {
        const dir = jp.left || jp.dpadLeft ? -1 : 1;
        const cur = this.sim.personalization;
        const row = this.focusIndex % rowCount;
        if (row === 0) {
          const idx = Math.max(0, VISOR_ACCENT_ORDER.indexOf(cur.visorAccent));
          const next =
            VISOR_ACCENT_ORDER[
              (idx + dir + VISOR_ACCENT_ORDER.length) % VISOR_ACCENT_ORDER.length
            ] ?? "sludge-cyan";
          this.selectPersonalization({ visorAccent: next }, true);
        } else if (row === 1) {
          const idx = Math.max(0, SQUAD_PATCH_ORDER.indexOf(cur.squadPatch));
          const next =
            SQUAD_PATCH_ORDER[(idx + dir + SQUAD_PATCH_ORDER.length) % SQUAD_PATCH_ORDER.length] ??
            "skull-ops";
          this.selectPersonalization({ squadPatch: next }, true);
        } else {
          const idx = Math.max(0, VEHICLE_LIVERY_ORDER.indexOf(cur.vehicleLivery));
          const next =
            VEHICLE_LIVERY_ORDER[
              (idx + dir + VEHICLE_LIVERY_ORDER.length) % VEHICLE_LIVERY_ORDER.length
            ] ?? "olive-drab";
          this.selectPersonalization({ vehicleLivery: next }, true);
        }
        return false;
      }
      return false;
    }

    // Default "play" tab: preserves exact Up/Down operation -> class -> deploy -> jukebox navigation
    if (jp.actionTertiary) {
      const idx = Math.max(0, JUKEBOX_TRACK_ORDER.indexOf(this.sim.jukeboxTrack));
      const nextTrack = JUKEBOX_TRACK_ORDER[(idx + 1) % JUKEBOX_TRACK_ORDER.length] ?? "hub";
      this.selectJukeboxTrack(nextTrack, true);
      return false;
    }

    if (jp.up || jp.dpadUp) {
      if (this.barracksFocusSection === "jukebox") {
        this.barracksFocusSection = "deploy";
        this.focusIndex = 0;
      } else if (this.barracksFocusSection === "deploy") {
        this.barracksFocusSection = "class";
        this.focusIndex = Math.max(0, CLASS_ORDER.indexOf(this.sim.classId));
      } else if (this.barracksFocusSection === "class") {
        this.barracksFocusSection = "operation";
        this.focusIndex = Math.max(0, OPERATION_ORDER.indexOf(this.sim.operationId));
      } else {
        this.barracksFocusSection = "jukebox";
        this.focusIndex = Math.max(0, JUKEBOX_TRACK_ORDER.indexOf(this.sim.jukeboxTrack));
      }
      this.sim.barracksFocusSection = this.barracksFocusSection;
      this.audio.playUiMove();
      return false;
    }

    if (jp.down || jp.dpadDown) {
      if (this.barracksFocusSection === "operation") {
        this.barracksFocusSection = "class";
        this.focusIndex = Math.max(0, CLASS_ORDER.indexOf(this.sim.classId));
      } else if (this.barracksFocusSection === "class") {
        this.barracksFocusSection = "deploy";
        this.focusIndex = 0;
      } else if (this.barracksFocusSection === "deploy") {
        this.barracksFocusSection = "jukebox";
        this.focusIndex = Math.max(0, JUKEBOX_TRACK_ORDER.indexOf(this.sim.jukeboxTrack));
      } else {
        this.barracksFocusSection = "operation";
        this.focusIndex = Math.max(0, OPERATION_ORDER.indexOf(this.sim.operationId));
      }
      this.sim.barracksFocusSection = this.barracksFocusSection;
      this.audio.playUiMove();
      return false;
    }

    if (jp.left || jp.dpadLeft) {
      if (this.barracksFocusSection === "operation") {
        const idx = Math.max(0, OPERATION_ORDER.indexOf(this.sim.operationId));
        const nextIdx = (idx + OPERATION_ORDER.length - 1) % OPERATION_ORDER.length;
        const nextOp = OPERATION_ORDER[nextIdx] ?? "sludge-valley";
        this.focusIndex = nextIdx;
        this.selectOperation(nextOp, true);
      } else if (this.barracksFocusSection === "class") {
        const idx = Math.max(0, CLASS_ORDER.indexOf(this.sim.classId));
        const nextIdx = (idx + CLASS_ORDER.length - 1) % CLASS_ORDER.length;
        const nextClass = CLASS_ORDER[nextIdx] ?? "strike";
        this.focusIndex = nextIdx;
        this.selectClass(nextClass, true);
      } else if (this.barracksFocusSection === "jukebox") {
        const idx = Math.max(0, JUKEBOX_TRACK_ORDER.indexOf(this.sim.jukeboxTrack));
        const nextIdx = (idx + JUKEBOX_TRACK_ORDER.length - 1) % JUKEBOX_TRACK_ORDER.length;
        const nextTrack = JUKEBOX_TRACK_ORDER[nextIdx] ?? "hub";
        this.focusIndex = nextIdx;
        this.selectJukeboxTrack(nextTrack, true);
      } else {
        const idx = Math.max(0, VEHICLE_SELECTION_ORDER.indexOf(this.sim.selectedVehicle));
        const nextIdx = (idx + VEHICLE_SELECTION_ORDER.length - 1) % VEHICLE_SELECTION_ORDER.length;
        const nextVeh = VEHICLE_SELECTION_ORDER[nextIdx] ?? "auto";
        this.selectVehicle(nextVeh, true);
      }
      return false;
    }

    if (jp.right || jp.dpadRight) {
      if (this.barracksFocusSection === "operation") {
        const idx = Math.max(0, OPERATION_ORDER.indexOf(this.sim.operationId));
        const nextIdx = (idx + 1) % OPERATION_ORDER.length;
        const nextOp = OPERATION_ORDER[nextIdx] ?? "sludge-valley";
        this.focusIndex = nextIdx;
        this.selectOperation(nextOp, true);
      } else if (this.barracksFocusSection === "class") {
        const idx = Math.max(0, CLASS_ORDER.indexOf(this.sim.classId));
        const nextIdx = (idx + 1) % CLASS_ORDER.length;
        const nextClass = CLASS_ORDER[nextIdx] ?? "strike";
        this.focusIndex = nextIdx;
        this.selectClass(nextClass, true);
      } else if (this.barracksFocusSection === "jukebox") {
        const idx = Math.max(0, JUKEBOX_TRACK_ORDER.indexOf(this.sim.jukeboxTrack));
        const nextIdx = (idx + 1) % JUKEBOX_TRACK_ORDER.length;
        const nextTrack = JUKEBOX_TRACK_ORDER[nextIdx] ?? "hub";
        this.focusIndex = nextIdx;
        this.selectJukeboxTrack(nextTrack, true);
      } else {
        const idx = Math.max(0, VEHICLE_SELECTION_ORDER.indexOf(this.sim.selectedVehicle));
        const nextIdx = (idx + 1) % VEHICLE_SELECTION_ORDER.length;
        const nextVeh = VEHICLE_SELECTION_ORDER[nextIdx] ?? "auto";
        this.selectVehicle(nextVeh, true);
      }
      return false;
    }

    if (jp.confirm) {
      if (this.barracksFocusSection === "jukebox") {
        const idx = Math.max(0, JUKEBOX_TRACK_ORDER.indexOf(this.sim.jukeboxTrack));
        const nextIdx = (idx + 1) % JUKEBOX_TRACK_ORDER.length;
        const nextTrack = JUKEBOX_TRACK_ORDER[nextIdx] ?? "hub";
        this.focusIndex = nextIdx;
        this.selectJukeboxTrack(nextTrack, true);
        return false;
      }
      this.audio.playUiConfirm();
      this.sim.setHubModal("none");
      this.startMission();
      return true;
    }
    return false;
  }

  private handleLockerInput(input: InputSnapshot): boolean {
    const jp = input.justPressed;

    if (jp.cancel || jp.pause) {
      this.closeHubModal(true);
      return true;
    }

    if (jp.left || jp.dpadLeft || jp.bumperLeft) {
      const idx = Math.max(0, CLASS_ORDER.indexOf(this.sim.classId));
      const nextIdx = (idx + CLASS_ORDER.length - 1) % CLASS_ORDER.length;
      const nextClass = CLASS_ORDER[nextIdx] ?? "strike";
      this.focusIndex = nextIdx;
      this.selectClass(nextClass, true);
      return false;
    }

    if (jp.right || jp.dpadRight || jp.bumperRight) {
      const idx = Math.max(0, CLASS_ORDER.indexOf(this.sim.classId));
      const nextIdx = (idx + 1) % CLASS_ORDER.length;
      const nextClass = CLASS_ORDER[nextIdx] ?? "strike";
      this.focusIndex = nextIdx;
      this.selectClass(nextClass, true);
      return false;
    }

    if (jp.confirm) {
      const idx = Math.max(0, Math.min(CLASS_ORDER.length - 1, this.focusIndex));
      const chosen = CLASS_ORDER[idx] ?? this.sim.classId;
      this.selectClass(chosen, false);
      this.audio.playUiConfirm();
      this.closeHubModal(false);
      return true;
    }

    return false;
  }

  private setAudioMuted(muted: boolean, playConfirmOnUnmute = false): void {
    this.audioMuted = muted;
    this.audio.setMuted(muted);
    this.progress = { ...this.progress, audioMuted: muted };
    saveProgress(this.storage, this.progress);
    if (playConfirmOnUnmute && !muted) {
      this.audio.playUiConfirm();
    }
    this.syncHudOnly();
  }

  private setLookSensitivity(preset: LookSensitivityPreset, playSound = false): void {
    this.lookSensitivity = preset;
    this.progress = { ...this.progress, lookSensitivity: preset };
    saveProgress(this.storage, this.progress);
    if (playSound) {
      this.audio.playUiMove();
    }
    this.syncHudOnly();
  }

  private cycleLookSensitivity(dir: -1 | 1 = 1, playSound = false): void {
    const idx = Math.max(0, LOOK_SENSITIVITY_ORDER.indexOf(this.lookSensitivity));
    const len = LOOK_SENSITIVITY_ORDER.length;
    const nextIdx = (idx + dir + len) % len;
    const nextPreset = LOOK_SENSITIVITY_ORDER[nextIdx] ?? "medium";
    this.setLookSensitivity(nextPreset, playSound);
  }

  private setInvertY(invert: boolean, playSound = false): void {
    this.invertY = invert;
    this.progress = { ...this.progress, invertY: invert };
    saveProgress(this.storage, this.progress);
    if (playSound) {
      this.audio.playUiConfirm();
    }
    this.syncHudOnly();
  }

  private handlePauseInput(input: InputSnapshot): void {
    const jp = input.justPressed;
    const guardActive = this.pauseInputGuardFrames > 0;
    if (guardActive) {
      this.pauseInputGuardFrames -= 1;
    }

    if (!guardActive && (jp.pause || jp.cancel)) {
      this.audio.playUiBack();
      this.setPaused(false);
      return;
    }

    if (jp.up || jp.dpadUp) {
      this.focusIndex = (this.focusIndex + PAUSE_ROW_COUNT - 1) % PAUSE_ROW_COUNT;
      this.audio.playUiMove();
      return;
    }
    if (jp.down || jp.dpadDown) {
      this.focusIndex = (this.focusIndex + 1) % PAUSE_ROW_COUNT;
      this.audio.playUiMove();
      return;
    }

    if (jp.left || jp.dpadLeft || jp.right || jp.dpadRight) {
      const dir: -1 | 1 = jp.left || jp.dpadLeft ? -1 : 1;
      if (this.focusIndex === 4) {
        this.setAudioMuted(!this.audioMuted, true);
      } else if (this.focusIndex === 5) {
        this.cycleLookSensitivity(dir, true);
      } else if (this.focusIndex === 6) {
        this.setInvertY(!this.invertY, true);
      } else if (this.focusIndex === 7) {
        this.adjustVolume("sfx", dir * VOLUME_STEP, true);
      } else if (this.focusIndex === 8) {
        this.adjustVolume("music", dir * VOLUME_STEP, true);
      } else if (this.focusIndex === 9) {
        this.adjustVolume("voice", dir * VOLUME_STEP, true);
      } else if (this.focusIndex === 10) {
        this.setSubtitlesEnabled(!this.subtitlesEnabled, true);
      }
      return;
    }

    if (jp.confirm) {
      if (this.focusIndex === 0) {
        this.audio.playUiConfirm();
        this.setPaused(false);
      } else if (this.focusIndex === 1) {
        this.audio.playUiConfirm();
        this.startMission();
      } else if (this.focusIndex === 2) {
        this.audio.playUiBack();
        this.returnToHub();
      } else if (this.focusIndex === 3) {
        this.triggerReturnToLauncher();
      } else if (this.focusIndex === 4) {
        this.setAudioMuted(!this.audioMuted, true);
      } else if (this.focusIndex === 5) {
        this.cycleLookSensitivity(1, true);
      } else if (this.focusIndex === 6) {
        this.setInvertY(!this.invertY, true);
      } else if (this.focusIndex === 7) {
        this.adjustVolume("sfx", VOLUME_STEP, true);
      } else if (this.focusIndex === 8) {
        this.adjustVolume("music", VOLUME_STEP, true);
      } else if (this.focusIndex === 9) {
        this.adjustVolume("voice", VOLUME_STEP, true);
      } else if (this.focusIndex === 10) {
        this.setSubtitlesEnabled(!this.subtitlesEnabled, true);
      }
    }
  }

  private handleGameOverInput(input: InputSnapshot, dtSec: number): boolean {
    const jp = input.justPressed;
    const guardActive = this.gameOverGuardSec > 0;
    if (guardActive) {
      this.gameOverGuardSec = Math.max(0, this.gameOverGuardSec - dtSec);
    }

    if (!guardActive && (jp.cancel || jp.pause)) {
      this.audio.playUiBack();
      this.returnToHub();
      return true;
    }

    if (jp.up || jp.dpadUp) {
      this.focusIndex = (this.focusIndex + 2) % 3;
      this.audio.playUiMove();
      return false;
    }
    if (jp.down || jp.dpadDown) {
      this.focusIndex = (this.focusIndex + 1) % 3;
      this.audio.playUiMove();
      return false;
    }

    if (!guardActive && jp.confirm) {
      if (this.focusIndex === 0) {
        this.audio.playUiConfirm();
        this.startMission();
      } else if (this.focusIndex === 1) {
        this.audio.playUiBack();
        this.returnToHub();
      } else {
        this.triggerReturnToLauncher();
      }
      return true;
    }
    return false;
  }

  private resetMovementLatchState(): void {
    this.gamepadSprintLatched = false;
  }

  private buildPlayingSimInput(input: InputSnapshot, dtSec: number): SimInputFrame {
    // Release pointer-lock click latch once triggerRight / LMB is released
    if (this.fireLatchActive && !input.held.triggerRight) {
      this.fireLatchActive = false;
    }
    if (this.interactLatchActive && !input.held.actionSecondary) {
      this.interactLatchActive = false;
    }

    const isSniperScoped =
      !this.sim.player.inVehicle &&
      this.sim.player.activeWeapon === "mk110-sniper" &&
      this.sim.player.adsBlend > 0.72;
    const adsScale = isSniperScoped
      ? SNIPER_ADS_LOOK_MULT
      : !this.sim.player.inVehicle && this.sim.player.adsBlend > 0.35
        ? ADS_LOOK_MULT
        : 1;
    const sensMult = LOOK_SENSITIVITY_MULT[this.lookSensitivity];
    const invertSign = this.invertY ? -1 : 1;
    const stickYaw = input.aimX * STICK_YAW_RATE * adsScale * sensMult * dtSec;
    const stickPitch = input.aimY * STICK_PITCH_RATE * adsScale * sensMult * invertSign * dtSec;

    const aimDeltaYaw = stickYaw + this.pendingMouseYaw;
    const aimDeltaPitch = stickPitch + this.pendingMousePitch;
    this.pendingMouseYaw = 0;
    this.pendingMousePitch = 0;

    const scratch = this.playingSimInputScratch;
    if (this.postTransitionGuardFrames > 0) {
      this.postTransitionGuardFrames -= 1;
      this.resetMovementLatchState();
      scratch.moveX = input.moveX;
      scratch.moveY = input.moveY;
      scratch.aimDeltaYaw = aimDeltaYaw;
      scratch.aimDeltaPitch = aimDeltaPitch;
      scratch.fireHeld = false;
      scratch.adsHeld = !this.sim.player.inVehicle && this.debugAdsOverride === true;
      scratch.sprintHeld = false;
      scratch.winchHeld = false;
      scratch.jumpPressed = false;
      scratch.meleePressed = false;
      scratch.interactOrReloadPressed = false;
      // A hold is a state, not a press: reporting it as released here would re-arm it mid-hold, and
      // the hold that boarded the vehicle would climb straight back out
      scratch.interactOrReloadHeld = input.held.actionSecondary && !this.interactLatchActive;
      scratch.cycleWeaponPressed = false;
      scratch.selectWeapon = null;
      scratch.grenadePressed = false;
      scratch.skillPressed = false;
      scratch.empPressed = false;
      scratch.pingPressed = false;
      scratch.medkitPressed = false;
      scratch.hornPressed = false;
      scratch.dodgePressed = false;
      scratch.crouchTogglePressed = false;
      scratch.cycleFortificationPressed = false;
      scratch.skillCheckTapPressed = false;
      return scratch;
    }

    const jp = input.justPressed;
    const held = input.held;
    const inVehicle = this.sim.player.inVehicle;

    let kbHeldStickLeft = false;
    // Holding aim (right mouse or E) turns Space/Q/G into dodge/ping/medkit. Keyboard and mouse only:
    // on a gamepad the same three live on the D-pad, so LT+Y must stay a plain weapon swap.
    let kbHeldAimChord = false;
    let kbJustPressedConfirm = false;
    let kbJustPressedTertiary = false;
    let kbJustPressedDpadUp = false;
    let kbJustPressedDpadRight = false;
    let kbJustPressedDpadDown = false;
    let kbJustPressedDpadLeft = false;
    let padJustPressedStickLeft = false;
    let padJustPressedBumperLeft = false;
    let padJustPressedDpadUp = false;
    let padJustPressedDpadRight = false;
    let padJustPressedDpadDown = false;

    const kbSnap = this.context.input.getChannelSnapshot?.(KEYBOARD_CHANNEL_BINDING);
    if (kbSnap) {
      kbHeldStickLeft = kbSnap.held.stickLeft;
      kbHeldAimChord = kbSnap.held.triggerLeft;
      kbJustPressedConfirm = kbSnap.justPressed.confirm;
      kbJustPressedTertiary = kbSnap.justPressed.actionTertiary;
      kbJustPressedDpadUp = kbSnap.justPressed.dpadUp;
      kbJustPressedDpadRight = kbSnap.justPressed.dpadRight;
      kbJustPressedDpadDown = kbSnap.justPressed.dpadDown;
      kbJustPressedDpadLeft = kbSnap.justPressed.dpadLeft;

      const padIndices = this.context.input.getConnectedGamepadIndices?.();
      if (padIndices && padIndices.length > 0) {
        for (let i = 0; i < padIndices.length; i += 1) {
          const padIndex = padIndices[i];
          if (padIndex === undefined) {
            continue;
          }
          const padBinding = GAMEPAD_CHANNEL_BINDINGS[padIndex] ?? {
            kind: "gamepad" as const,
            index: padIndex,
          };
          const padSnap = this.context.input.getChannelSnapshot?.(padBinding);
          if (padSnap?.justPressed.stickLeft) {
            padJustPressedStickLeft = true;
          }
          if (padSnap?.justPressed.bumperLeft) {
            padJustPressedBumperLeft = true;
          }
          if (padSnap?.justPressed.dpadUp) {
            padJustPressedDpadUp = true;
          }
          if (padSnap?.justPressed.dpadRight) {
            padJustPressedDpadRight = true;
          }
          if (padSnap?.justPressed.dpadDown) {
            padJustPressedDpadDown = true;
          }
        }
      } else if (input.gamepadConnected) {
        const padBinding = GAMEPAD_CHANNEL_BINDINGS[0] ?? { kind: "gamepad" as const, index: 0 };
        const padSnap = this.context.input.getChannelSnapshot?.(padBinding);
        if (padSnap) {
          padJustPressedStickLeft = padSnap.justPressed.stickLeft;
          padJustPressedBumperLeft = padSnap.justPressed.bumperLeft;
          padJustPressedDpadUp = padSnap.justPressed.dpadUp;
          padJustPressedDpadRight = padSnap.justPressed.dpadRight;
          padJustPressedDpadDown = padSnap.justPressed.dpadDown;
        }
      }
    } else {
      const lastActiveKind = this.context.input.getLastActiveBinding?.().kind;
      const treatFallbackAsGamepad =
        lastActiveKind === "gamepad" || (lastActiveKind === undefined && input.gamepadConnected);
      if (treatFallbackAsGamepad) {
        padJustPressedStickLeft = jp.stickLeft;
        padJustPressedBumperLeft = jp.bumperLeft;
        padJustPressedDpadUp = jp.dpadUp;
        padJustPressedDpadRight = jp.dpadRight;
        padJustPressedDpadDown = jp.dpadDown;
      } else {
        kbHeldStickLeft = held.stickLeft;
        kbHeldAimChord = held.triggerLeft;
        kbJustPressedConfirm = jp.confirm;
        kbJustPressedTertiary = jp.actionTertiary;
        kbJustPressedDpadUp = jp.dpadUp;
        kbJustPressedDpadRight = jp.dpadRight;
        kbJustPressedDpadDown = jp.dpadDown;
        kbJustPressedDpadLeft = jp.dpadLeft;
      }
    }

    // 1P Cab / 3P Chase Vehicle Camera Toggle (routed via simulation crouchTogglePressed in vehicle!)
    const vehicleCameraTogglePressed =
      inVehicle && (kbJustPressedDpadDown || padJustPressedDpadDown);
    if (vehicleCameraTogglePressed) {
      this.audio.playUiMove();
    }

    const adsHeld = !inVehicle && (held.triggerLeft || this.debugAdsOverride === true);
    const moveX = Number.isFinite(input.moveX) ? input.moveX : 0;
    const moveY = Number.isFinite(input.moveY) ? input.moveY : 0;
    const moveMag = Math.hypot(moveX, moveY);
    // Forward movement uses negative moveY (W / ArrowUp / Left Stick Up -> moveY < 0)
    const forwardInput = -moveY;
    const isWalkingForward = moveMag >= 0.15 && forwardInput > 0.1;
    const canSprint =
      !inVehicle && !adsHeld && this.sim.player.reloadingSec <= 0 && isWalkingForward;

    if (!canSprint) {
      this.gamepadSprintLatched = false;
    } else if (padJustPressedStickLeft) {
      this.gamepadSprintLatched = true;
    }

    const sprintHeld = !inVehicle && (kbHeldStickLeft || this.gamepadSprintLatched);

    let selectWeapon: WeaponId | null = null;
    if (!inVehicle) {
      const slots = this.sim.getEquippedWeaponSlots();
      if (kbJustPressedDpadUp) {
        selectWeapon = slots[0] ?? WEAPON_ORDER[0] ?? "assault-rifle";
      } else if (kbJustPressedDpadRight) {
        selectWeapon = slots[1] ?? WEAPON_ORDER[1] ?? "holo-shotgun";
      } else if (kbJustPressedDpadDown) {
        selectWeapon = slots[2] ?? WEAPON_ORDER[2] ?? "flamethrower";
      }
    }

    const kbChord = !inVehicle && kbHeldAimChord;
    const kbmOnFootPing = kbChord && kbJustPressedTertiary;
    const pingPressed = padJustPressedDpadUp || (inVehicle && jp.actionTertiary) || kbmOnFootPing;
    const kbmOnFootMedkit = kbChord && kbJustPressedDpadLeft;
    const medkitPressed =
      padJustPressedDpadRight || (inVehicle && kbJustPressedDpadLeft) || kbmOnFootMedkit;
    const hornPressed = inVehicle && ((jp.cancel && !jp.pause) || padJustPressedStickLeft);

    const repairSkillCheckActive = !inVehicle && this.sim.repairSkillCheck.active;
    const skillCheckTapPressed =
      repairSkillCheckActive && (jp.confirm || (jp.triggerRight && !this.fireLatchActive));

    if (skillCheckTapPressed && held.triggerRight) {
      // The trigger answered the skill check, so it must not start firing until it is pressed again.
      this.fireLatchActive = true;
    }

    const kbmDodgeOrCrouch = kbChord && kbJustPressedConfirm && !repairSkillCheckActive;
    const padDodgeOrCrouch = !inVehicle && padJustPressedDpadDown;
    const dodgePressed = (kbmDodgeOrCrouch || padDodgeOrCrouch) && moveMag >= 0.2;
    const crouchTogglePressed =
      vehicleCameraTogglePressed || ((kbmDodgeOrCrouch || padDodgeOrCrouch) && moveMag < 0.2);

    const grenadePressed =
      !inVehicle && (padJustPressedBumperLeft || (kbJustPressedDpadLeft && !kbmOnFootMedkit));
    if (grenadePressed && this.sim.player.grenades <= 0 && !this.sim.player.downed) {
      this.signalEmptyThrowable();
    }

    const cycleFortificationPressed =
      !inVehicle && !adsHeld && jp.actionTertiary && this.isNearUnbuiltFortificationPad();

    scratch.moveX = input.moveX;
    scratch.moveY = input.moveY;
    scratch.aimDeltaYaw = aimDeltaYaw;
    scratch.aimDeltaPitch = aimDeltaPitch;
    scratch.fireHeld = held.triggerRight && !this.fireLatchActive && !skillCheckTapPressed;
    scratch.adsHeld = adsHeld;
    scratch.sprintHeld = sprintHeld;
    scratch.winchHeld = inVehicle && (held.triggerLeft || held.bumperLeft);
    scratch.jumpPressed = !inVehicle && jp.confirm && !kbmDodgeOrCrouch && !skillCheckTapPressed;
    scratch.meleePressed = !inVehicle && jp.cancel && !jp.pause;
    scratch.interactOrReloadPressed = jp.actionSecondary && !this.interactLatchActive;
    scratch.interactOrReloadHeld = held.actionSecondary && !this.interactLatchActive;
    scratch.cycleWeaponPressed =
      !inVehicle && jp.actionTertiary && !kbmOnFootPing && !cycleFortificationPressed;
    scratch.selectWeapon = selectWeapon;
    scratch.grenadePressed = grenadePressed;
    scratch.skillPressed = !inVehicle && jp.bumperRight;
    scratch.empPressed = inVehicle && (jp.bumperRight || jp.confirm);
    scratch.pingPressed = pingPressed;
    scratch.medkitPressed = medkitPressed;
    scratch.hornPressed = hornPressed;
    scratch.dodgePressed = dodgePressed;
    scratch.crouchTogglePressed = crouchTogglePressed;
    scratch.cycleFortificationPressed = cycleFortificationPressed;
    scratch.skillCheckTapPressed = skillCheckTapPressed;
    return scratch;
  }

  private signalEmptyThrowable(): void {
    this.audio.handleEvents(EMPTY_THROWABLE_EVENTS);
    this.hud.flashEmptyThrowable();
  }

  private queueRumble(
    canRumble: boolean,
    durationMs: number,
    weakMagnitude: number,
    strongMagnitude: number,
  ): void {
    if (!canRumble) {
      return;
    }
    if (durationMs > this.rumbleScratch.durationMs) {
      this.rumbleScratch.durationMs = durationMs;
    }
    if (weakMagnitude > this.rumbleScratch.weakMagnitude) {
      this.rumbleScratch.weakMagnitude = weakMagnitude;
    }
    if (strongMagnitude > this.rumbleScratch.strongMagnitude) {
      this.rumbleScratch.strongMagnitude = strongMagnitude;
    }
  }

  private handleSimEvents(events: readonly SimEvent[], fromLiveStep = true): void {
    if (events.length === 0) {
      return;
    }

    const listenerX = this.sim.player.inVehicle ? this.sim.vehicle.x : this.sim.player.x;
    const listenerZ = this.sim.player.inVehicle ? this.sim.vehicle.z : this.sim.player.z;
    const listenerYaw = this.sim.player.inVehicle
      ? this.sim.vehicle.turretYaw
      : this.sim.player.yaw;
    this.audio.setListenerPosition(listenerX, listenerZ, listenerYaw);
    this.audio.handleEvents(events);
    const canRumble = this.context.input.getSnapshot().gamepadConnected;
    this.rumbleScratch.durationMs = 0;
    this.rumbleScratch.weakMagnitude = 0;
    this.rumbleScratch.strongMagnitude = 0;

    for (const ev of events) {
      switch (ev.type) {
        case "weapon-fire": {
          this.viewmodelRenderer.spawnShellCasing(ev.weapon);
          const p = this.sim.player;
          if (ev.weapon === "holo-shotgun") {
            this.triggerMuzzleLightFlash(
              p.x + Math.sin(p.yaw) * 0.9,
              p.y + this.currentEyeHeight - 0.12,
              p.z + Math.cos(p.yaw) * 0.9,
              2.6,
              9.0,
            );
            this.addCameraShake(0.032, 0.14);
            this.queueRumble(canRumble, 130, 0.72, 0.65);
          } else if (ev.weapon === "mk110-sniper") {
            this.triggerMuzzleLightFlash(
              p.x + Math.sin(p.yaw) * 1.1,
              p.y + this.currentEyeHeight - 0.1,
              p.z + Math.cos(p.yaw) * 1.1,
              2.9,
              10.0,
            );
            this.addCameraShake(0.028, 0.13);
            this.queueRumble(canRumble, 115, 0.68, 0.58);
          } else if (ev.weapon === "casull-revolver") {
            this.triggerMuzzleLightFlash(
              p.x + Math.sin(p.yaw) * 0.85,
              p.y + this.currentEyeHeight - 0.11,
              p.z + Math.cos(p.yaw) * 0.85,
              2.4,
              8.5,
            );
            this.addCameraShake(0.02, 0.1);
            this.queueRumble(canRumble, 90, 0.55, 0.42);
          } else if (ev.weapon === "keris-smg") {
            this.triggerMuzzleLightFlash(
              p.x + Math.sin(p.yaw) * 0.85,
              p.y + this.currentEyeHeight - 0.12,
              p.z + Math.cos(p.yaw) * 0.85,
              1.6,
              6.5,
            );
            this.addCameraShake(0.005, 0.04);
            this.queueRumble(canRumble, 35, 0.24, 0.12);
          } else if (ev.weapon === "thumper-gl") {
            this.triggerMuzzleLightFlash(
              p.x + Math.sin(p.yaw) * 0.95,
              p.y + this.currentEyeHeight - 0.12,
              p.z + Math.cos(p.yaw) * 0.95,
              2.2,
              8.0,
            );
            this.addCameraShake(0.026, 0.12);
            this.queueRumble(canRumble, 110, 0.6, 0.5);
          } else if (ev.weapon === "flamethrower") {
            this.queueRumble(canRumble, 55, 0.28, 0.12);
          } else {
            this.triggerMuzzleLightFlash(
              p.x + Math.sin(p.yaw) * 0.9,
              p.y + this.currentEyeHeight - 0.12,
              p.z + Math.cos(p.yaw) * 0.9,
              2.0,
              7.5,
            );
            this.addCameraShake(0.008, 0.06);
            this.queueRumble(canRumble, 48, 0.34, 0.18);
          }
          break;
        }
        case "turret-fire": {
          const v = this.sim.vehicle;
          this.triggerMuzzleLightFlash(
            v.x + Math.sin(v.turretYaw) * 1.6,
            v.y + 2.55,
            v.z + Math.cos(v.turretYaw) * 1.6,
            3.4,
            11.0,
          );
          this.addCameraShake(0.012, 0.07);
          this.queueRumble(canRumble, 55, 0.42, 0.24);
          break;
        }
        case "melee-swing": {
          const heavyMelee = ev.meleeWeapon === "fire-axe";
          if (ev.hitCount > 0) {
            this.meleePitchKickSec = heavyMelee ? 0.11 : 0.09;
            this.meleePitchKickPeak = heavyMelee ? 0.068 : 0.055;
            this.addCameraShake(heavyMelee ? 0.044 : 0.034, heavyMelee ? 0.19 : 0.16);
            this.queueRumble(
              canRumble,
              heavyMelee ? 185 : 150,
              heavyMelee ? 0.88 : 0.78,
              heavyMelee ? 0.85 : 0.72,
            );
          } else {
            this.queueRumble(canRumble, 65, 0.25, 0.12);
          }
          break;
        }
        case "enemy-hit": {
          this.queueRumble(
            canRumble,
            ev.crit ? 85 : 42,
            ev.crit ? 0.52 : 0.24,
            ev.crit ? 0.32 : 0.08,
          );
          break;
        }
        case "enemy-killed": {
          if (ev.roadkill) {
            this.addCameraShake(0.038, 0.18);
            this.queueRumble(canRumble, 185, 0.7, 0.85);
          }
          break;
        }
        case "explosion": {
          const heavy =
            ev.kind === "gate" ||
            ev.kind === "nest" ||
            ev.kind === "barrel" ||
            ev.kind === "gallagher" ||
            ev.kind === "mortar";
          const dist = Math.hypot(ev.x - listenerX, ev.z - listenerZ);
          const distFactor = clamp(1 - dist / 30, 0.2, 1);
          this.addCameraShake((heavy ? 0.16 : 0.11) * distFactor, heavy ? 0.45 : 0.34);
          if (dist <= 16) {
            this.blastFovKickSec = 0.08;
            this.blastFovKickPeak = (heavy ? 0.036 : 0.024) * clamp(1 - dist / 16, 0.35, 1);
          }
          if (dist <= 28) {
            this.triggerBlastLightFlash(ev.x, ev.y, ev.z, heavy, heavy ? 9.0 : 8.0);
          }
          this.queueRumble(canRumble, heavy ? 340 : 220, heavy ? 0.9 : 0.68, heavy ? 1.0 : 0.78);
          break;
        }
        case "emp-blast": {
          this.addCameraShake(0.062, 0.3);
          this.queueRumble(canRumble, 280, 0.92, 0.88);
          break;
        }
        case "winch-tick": {
          this.addCameraShake(ev.pullingGate ? 0.022 : 0.01, 0.1);
          this.queueRumble(
            canRumble,
            95,
            ev.pullingGate ? 0.62 : 0.35,
            ev.pullingGate ? 0.58 : 0.28,
          );
          break;
        }
        case "vehicle-toggle": {
          this.postTransitionGuardFrames = 1;
          this.resetMovementLatchState();
          this.queueRumble(canRumble, 90, 0.35, 0.3);
          break;
        }
        case "reload-shell": {
          this.queueRumble(canRumble, 35, 0.28, 0.14);
          break;
        }
        case "reload-stage": {
          if (
            ev.stage === "mag-out" ||
            (ev.weapon === "flamethrower" && ev.stage === "tank-hiss")
          ) {
            this.viewmodelRenderer.spawnDroppedMag(ev.weapon);
          }
          break;
        }
        case "range-target-hit": {
          this.queueRumble(
            canRumble,
            ev.headshot ? 80 : 45,
            ev.headshot ? 0.52 : 0.28,
            ev.headshot ? 0.26 : 0.1,
          );
          break;
        }
        case "hub-interact": {
          if (ev.station === "barracks") {
            this.barracksFocusSection = "operation";
            this.sim.barracksFocusSection = "operation";
            this.focusIndex = Math.max(0, OPERATION_ORDER.indexOf(this.sim.operationId));
            this.resetMovementLatchState();
            this.postTransitionGuardFrames = 1;
            this.releasePointerLock();
          } else if (ev.station === "locker") {
            this.focusIndex = Math.max(0, CLASS_ORDER.indexOf(this.sim.classId));
            this.resetMovementLatchState();
            this.postTransitionGuardFrames = 1;
            this.releasePointerLock();
          } else {
            this.queueRumble(canRumble, 75, 0.36, 0.16);
          }
          break;
        }
        case "fortification-built": {
          this.queueRumble(canRumble, 120, 0.56, 0.44);
          break;
        }
        case "boss-attack": {
          if (ev.kind === "slam-impact" || ev.kind === "charge-crash") {
            this.addCameraShake(0.082, 0.42);
            this.queueRumble(canRumble, 340, 0.9, 1.0);
          } else if (ev.kind === "goon-slam") {
            this.addCameraShake(0.055, 0.26);
            this.queueRumble(canRumble, 220, 0.72, 0.78);
          } else if (ev.kind === "artillery-launch") {
            this.addCameraShake(0.025, 0.18);
            this.queueRumble(canRumble, 130, 0.42, 0.36);
          } else {
            this.addCameraShake(0.02, 0.16);
            this.queueRumble(canRumble, 110, 0.38, 0.32);
          }
          break;
        }
        case "pickup-crate": {
          this.queueRumble(canRumble, 85, 0.4, 0.18);
          break;
        }
        case "skill-used": {
          this.addCameraShake(0.022, 0.14);
          this.queueRumble(canRumble, 140, 0.6, 0.45);
          break;
        }
        case "player-hurt": {
          this.addCameraShake(0.045, 0.22);
          this.queueRumble(canRumble, 190, 0.75, 0.85);
          break;
        }
        case "boss-spawned": {
          this.addCameraShake(0.07, 0.45);
          this.queueRumble(canRumble, 380, 0.85, 0.95);
          break;
        }
        case "extraction-started": {
          this.queueRumble(canRumble, 220, 0.65, 0.5);
          break;
        }
        case "mission-end": {
          this.releasePointerLock();
          this.focusIndex = 0;
          if (fromLiveStep) {
            this.gameOverGuardSec = 0.35;
          }
          this.progress = recordMissionResult(this.progress, {
            victory: ev.victory,
            score: ev.score,
            rank: ev.rank,
            kills: this.sim.stats.kills,
            classId: this.sim.classId,
            operationId: this.sim.operationId,
            earnedXp: this.sim.lastEarnedXp,
            earnedSludgite: this.sim.lastEarnedSludgite,
          });
          saveProgress(this.storage, this.progress);
          this.queueRumble(canRumble, 320, 0.75, ev.victory ? 0.65 : 0.95);
          break;
        }
        case "player-downed": {
          this.addCameraShake(0.06, 0.35);
          this.queueRumble(canRumble, 260, 0.8, 0.9);
          break;
        }
        case "player-revived": {
          this.queueRumble(canRumble, 120, 0.45, 0.3);
          break;
        }
        case "medkit-used": {
          this.queueRumble(canRumble, 75, 0.32, 0.14);
          break;
        }
        case "vehicle-horn": {
          this.queueRumble(canRumble, 110, 0.45, 0.3);
          break;
        }
        case "vehicle-hull-hit": {
          this.addCameraShake(0.028, 0.14);
          this.queueRumble(canRumble, 140, 0.65, 0.6);
          break;
        }
        case "squad-ping": {
          this.queueRumble(canRumble, 40, 0.25, 0.08);
          break;
        }
        case "horror-stinger": {
          this.queueRumble(canRumble, 180, 0.4, 0.45);
          break;
        }
        case "horde-roar": {
          this.addCameraShake(0.018, 0.22);
          break;
        }
        case "fortification-cycle": {
          this.queueRumble(canRumble, 32, 0.22, 0.08);
          break;
        }
        case "gallagher-shockwave": {
          this.addCameraShake(0.14, 0.52);
          this.blastFovKickSec = 0.08;
          this.blastFovKickPeak = 0.04;
          this.triggerBlastLightFlash(ev.x, sampleTerrainHeight(ev.x, ev.z) + 1.8, ev.z, true, 14);
          this.queueRumble(canRumble, 360, 0.95, 1.0);
          break;
        }
        case "skill-check-result": {
          this.queueRumble(
            canRumble,
            ev.success ? 70 : 140,
            ev.success ? 0.35 : 0.7,
            ev.success ? 0.2 : 0.65,
          );
          break;
        }
        case "vehicle-refuel": {
          this.queueRumble(canRumble, 85, 0.36, 0.2);
          break;
        }
        case "vehicle-clinger-latch": {
          this.addCameraShake(0.024, 0.12);
          this.queueRumble(canRumble, 120, 0.55, 0.48);
          break;
        }
        case "mud-splash": {
          this.queueRumble(canRumble, 55, 0.3, 0.18);
          break;
        }
        case "winch-cable-snap": {
          this.addCameraShake(0.04, 0.18);
          this.queueRumble(canRumble, 180, 0.72, 0.68);
          break;
        }
        case "ambulance-heal-pulse": {
          this.queueRumble(canRumble, 100, 0.4, 0.22);
          break;
        }
        case "molotov-shatter": {
          this.triggerBlastLightFlash(ev.x, sampleTerrainHeight(ev.x, ev.z) + 0.5, ev.z, false, 6);
          this.queueRumble(canRumble, 90, 0.42, 0.3);
          break;
        }
        case "skunk-hiss": {
          this.queueRumble(canRumble, 50, 0.25, 0.12);
          break;
        }
        case "skunk-tank-pop": {
          this.addCameraShake(0.032, 0.16);
          this.queueRumble(canRumble, 145, 0.65, 0.55);
          break;
        }
        case "snare-vine-snap": {
          this.addCameraShake(0.035, 0.18);
          this.queueRumble(canRumble, 160, 0.7, 0.58);
          break;
        }
        case "stalker-screech": {
          this.queueRumble(canRumble, 75, 0.35, 0.2);
          break;
        }
        case "perimeter-alarm": {
          this.queueRumble(canRumble, 110, 0.42, 0.28);
          break;
        }
        case "weapon-cycle": {
          this.addCameraShake(0.004, 0.06);
          this.queueRumble(canRumble, 45, 0.22, 0.1);
          break;
        }
        case "player-land": {
          const impact = clamp(ev.impact, 0, 1);
          if (impact > 0.15) {
            this.addCameraShake(0.018 * impact, 0.12);
            this.queueRumble(canRumble, 40 + 70 * impact, 0.18 * impact, 0.5 * impact);
          }
          break;
        }
        case "player-dodge": {
          this.addCameraShake(0.007, 0.1);
          this.queueRumble(canRumble, 60, 0.26, 0.16);
          break;
        }
        case "church-bell": {
          this.addCameraShake(0.02, 0.25);
          this.queueRumble(canRumble, 190, 0.45, 0.55);
          break;
        }
      }
    }

    if (this.rumbleScratch.durationMs > 0) {
      this.context.input.rumble?.(this.rumbleScratch);
    }
  }

  private computeMusicIntensityState(): MusicIntensityState {
    if (
      this.isLoading ||
      this.isPaused ||
      this.frozen ||
      this.debugPanelPaused ||
      this.suppressContinuousAudio ||
      this.sim.mode === "victory" ||
      this.sim.mode === "defeat"
    ) {
      return "silent";
    }
    if (this.sim.mode === "hub") {
      return "hub";
    }
    for (let i = 0; i < this.sim.enemies.length; i += 1) {
      const enemy = this.sim.enemies[i];
      if (enemy?.alive && enemy.kind === "slob-boss") {
        return "boss";
      }
    }
    return this.hordeMusicActive || this.sim.stage === "extraction" ? "horde" : "explore";
  }

  /** Enters horde music on a real crowd and only leaves once it has stayed quiet for a while. */
  private updateHordeMusicState(dt: number): void {
    if (this.sim.mode !== "playing") {
      this.hordeMusicActive = false;
      this.hordeMusicCalmSec = 0;
      return;
    }
    const px = this.sim.player.inVehicle ? this.sim.vehicle.x : this.sim.player.x;
    const pz = this.sim.player.inVehicle ? this.sim.vehicle.z : this.sim.player.z;
    let nearby = 0;
    for (let i = 0; i < this.sim.enemies.length; i += 1) {
      const enemy = this.sim.enemies[i];
      if (!enemy?.alive) {
        continue;
      }
      const dx = enemy.x - px;
      const dz = enemy.z - pz;
      if (dx * dx + dz * dz <= HORDE_MUSIC_RADIUS_M * HORDE_MUSIC_RADIUS_M) {
        nearby += 1;
      }
    }
    if (nearby >= HORDE_MUSIC_ENTER_COUNT) {
      this.hordeMusicActive = true;
    }
    if (nearby >= HORDE_MUSIC_LEAVE_COUNT) {
      this.hordeMusicCalmSec = 0;
    } else if (this.hordeMusicActive) {
      this.hordeMusicCalmSec += dt;
      if (this.hordeMusicCalmSec >= HORDE_MUSIC_LEAVE_DELAY_SEC) {
        this.hordeMusicActive = false;
        this.hordeMusicCalmSec = 0;
      }
    }
  }

  private syncAudioState(): void {
    const listenerX = this.sim.player.inVehicle ? this.sim.vehicle.x : this.sim.player.x;
    const listenerZ = this.sim.player.inVehicle ? this.sim.vehicle.z : this.sim.player.z;
    const listenerYaw = this.sim.player.inVehicle
      ? this.sim.vehicle.turretYaw
      : this.sim.player.yaw;
    this.audio.setListenerPosition(listenerX, listenerZ, listenerYaw);

    const musicState = this.computeMusicIntensityState();
    let engineActive = false;
    let speedNorm = 0;
    let inMud = false;
    let winchBoost = 0;
    let rainActive = false;
    let rainDampened = false;
    let lowHpActive = false;
    let lowHpIntensity = 0;
    const biomeId = this.sim.world.biomeId;
    const vehicleKind = this.sim.vehicle.kind;
    let firePoolActive = false;
    let generatorActive = false;

    if (musicState !== "silent") {
      const drivingEngine =
        this.sim.mode === "playing" &&
        this.sim.player.inVehicle &&
        this.sim.vehicle.disabledSec <= 0;
      winchBoost = drivingEngine && this.sim.vehicle.winchActive ? 0.55 : 0;
      engineActive = drivingEngine;
      speedNorm = drivingEngine ? clamp(Math.abs(this.sim.vehicle.speed) / 18.5, 0, 1) : 0;
      inMud = drivingEngine && this.sim.vehicle.inMud;
      rainActive = true;
      rainDampened = this.sim.mode === "hub" || drivingEngine;
      const p = this.sim.player;
      lowHpActive =
        this.sim.mode === "playing" &&
        (p.downed || (p.hp > 0 && p.hp / Math.max(1, p.maxHp) < 0.25));
      lowHpIntensity = lowHpActive
        ? p.downed
          ? 1
          : clamp(0.55 + (1 - p.hp / Math.max(1, p.maxHp * 0.25)) * 0.3, 0.55, 0.85)
        : 0;

      const patches = this.sim.groundFirePatches;
      for (let i = 0; i < patches.length; i += 1) {
        const patch = patches[i];
        if (!patch || patch.ttlSec <= 0) {
          continue;
        }
        const dx = patch.x - listenerX;
        const dz = patch.z - listenerZ;
        if (dx * dx + dz * dz <= 24 * 24) {
          firePoolActive = true;
          break;
        }
      }

      const forts = this.sim.fortifications;
      for (let i = 0; i < forts.length; i += 1) {
        const fort = forts[i];
        if (!fort || !fort.built || fort.hp <= 0 || fort.kind !== "floodlight-generator") {
          continue;
        }
        const dx = fort.x - listenerX;
        const dz = fort.z - listenerZ;
        if (dx * dx + dz * dz <= 24 * 24) {
          generatorActive = true;
          break;
        }
      }
    }

    const speedBucket = engineActive ? Math.round(speedNorm * 25) : 0;
    const revBucket = engineActive ? Math.round(winchBoost * 20) : 0;
    const lowHpIntensityBucket = lowHpActive ? Math.round(lowHpIntensity * 20) : 0;
    if (
      this.lastAudioSynced &&
      musicState === this.lastAudioMusic &&
      engineActive === this.lastAudioEngineActive &&
      speedBucket === this.lastAudioSpeedBucket &&
      inMud === this.lastAudioInMud &&
      revBucket === this.lastAudioRevBucket &&
      rainActive === this.lastAudioRainActive &&
      rainDampened === this.lastAudioRainDampened &&
      lowHpActive === this.lastAudioLowHpActive &&
      lowHpIntensityBucket === this.lastAudioLowHpIntensityBucket &&
      biomeId === this.lastAudioBiomeId &&
      firePoolActive === this.lastAudioFirePoolActive &&
      generatorActive === this.lastAudioGeneratorActive &&
      vehicleKind === this.lastAudioVehicleKind
    ) {
      return;
    }

    this.lastAudioSynced = true;
    this.lastAudioMusic = musicState;
    this.lastAudioEngineActive = engineActive;
    this.lastAudioSpeedBucket = speedBucket;
    this.lastAudioInMud = inMud;
    this.lastAudioRevBucket = revBucket;
    this.lastAudioRainActive = rainActive;
    this.lastAudioRainDampened = rainDampened;
    this.lastAudioLowHpActive = lowHpActive;
    this.lastAudioLowHpIntensityBucket = lowHpIntensityBucket;
    this.lastAudioBiomeId = biomeId;
    this.lastAudioFirePoolActive = firePoolActive;
    this.lastAudioGeneratorActive = generatorActive;
    this.lastAudioVehicleKind = vehicleKind;

    const payload = this.audioSyncScratch;
    payload.music = musicState;
    payload.engineActive = engineActive;
    payload.engineSpeedNorm = speedNorm;
    payload.engineInMud = inMud;
    payload.engineRevBoost = winchBoost;
    payload.rainActive = rainActive;
    payload.rainDampened = rainDampened;
    payload.lowHpActive = lowHpActive;
    payload.lowHpIntensity = lowHpIntensity;
    payload.listenerX = listenerX;
    payload.listenerZ = listenerZ;
    payload.listenerYaw = listenerYaw;
    payload.biomeId = biomeId;
    payload.firePoolActive = firePoolActive;
    payload.generatorActive = generatorActive;
    payload.vehicleKind = vehicleKind;
    this.audio.syncContinuous(payload);
  }

  private getPlayerGroundY(x: number, y: number, z: number): number {
    const blastGateOpen = this.sim.blastGateOpen;
    const worldRev = this.sim.worldRevision;
    if (
      x === this.cachedPlayerGroundX &&
      y === this.cachedPlayerGroundYInput &&
      z === this.cachedPlayerGroundZ &&
      blastGateOpen === this.cachedPlayerGroundBlastGateOpen &&
      worldRev === this.cachedPlayerGroundWorldRev
    ) {
      return this.cachedPlayerGroundY;
    }
    const groundY = sampleSupportHeight(
      this.sim.world,
      blastGateOpen,
      x,
      z,
      y,
      PLAYER_SUPPORT_RADIUS,
    );
    this.cachedPlayerGroundX = x;
    this.cachedPlayerGroundYInput = y;
    this.cachedPlayerGroundZ = z;
    this.cachedPlayerGroundBlastGateOpen = blastGateOpen;
    this.cachedPlayerGroundWorldRev = worldRev;
    this.cachedPlayerGroundY = groundY;
    return groundY;
  }

  /** Rebuilds the occluder list when the map changes or overhead structures finish loading. */
  private refreshChaseOccluders(dt: number): void {
    const world = this.sim.world;
    this.occluderRescanSec -= dt;
    const meshCount = this.scene.meshes.length;
    if (
      world !== this.occluderWorld ||
      (meshCount !== this.occluderMeshCount && this.occluderRescanSec <= 0)
    ) {
      if (world !== this.occluderWorld) {
        this.chaseOcclusion.snap();
      }
      this.occluderWorld = world;
      this.occluderMeshCount = meshCount;
      this.occluderRescanSec = OCCLUDER_RESCAN_SEC;
      const boxes: OccluderBox[] = [];
      for (const mesh of this.scene.meshes) {
        if (OVERHEAD_OCCLUDER_MESH_NAMES.has(mesh.name) && mesh.isEnabled()) {
          boxes.push(worldOccluderBox(mesh));
        }
      }
      this.chaseOcclusion.setWorld(world, boxes);
    }
  }

  /** The living boss, which the chase camera must not end up inside of. */
  private findBossOccluder(): MovingOccluder | null {
    const enemies = this.sim.enemies;
    for (let i = 0; i < enemies.length; i += 1) {
      const enemy = enemies[i];
      if (enemy?.kind === "slob-boss" && enemy.alive) {
        this.bossOccluder.x = enemy.x;
        this.bossOccluder.z = enemy.z;
        this.bossOccluder.radius = BOSS_BODY_RADIUS_M;
        this.bossOccluder.topY = enemy.y + enemy.height;
        return this.bossOccluder;
      }
    }
    return null;
  }

  private syncCamera(dtSec: number): void {
    const dt = Number.isFinite(dtSec) ? clamp(dtSec, 0, 0.1) : 0;

    // Keep camera upright every frame so Babylon's TargetCamera never bakes a sideways upVector tilt
    this.camera.upVector.set(0, 1, 0);

    if (this.debugCameraOverride) {
      const ov = this.debugCameraOverride;
      this.camera.position.set(ov.x, ov.y, ov.z);
      this.camera.rotation.set(ov.pitch, ov.yaw, 0);
      this.camera.fov = ov.fov;
      return;
    }

    // Camera shake decay (pitch & yaw only — zero roll prevents horizon lean or TargetCamera upVector drift)
    let shakePitch = 0;
    let shakeYaw = 0;
    const liveFirstPerson = !this.frozen && !this.isPaused && this.isLiveFirstPersonActive();
    const simShake = liveFirstPerson ? this.sim.cameraShake : 0;
    if (liveFirstPerson && (this.shakeTime > 0 || simShake > 0.001)) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const localDecay =
        this.shakeIntensity * (this.shakeTime > 0 ? Math.min(1, this.shakeTime * 5.5) : 0);
      const combinedShake = Math.max(localDecay, simShake);
      const t = (this.shakeTime > 0 ? this.shakeTime : this.sim.visualTimeSec) * 52;
      shakePitch = Math.sin(t * 1.3) * combinedShake;
      shakeYaw = Math.cos(t * 1.7) * combinedShake * 0.72;
      if (this.shakeTime === 0) {
        this.shakeIntensity = 0;
      }
    }

    let blastFovKick = 0;
    if (liveFirstPerson && this.blastFovKickSec > 0) {
      blastFovKick = this.blastFovKickPeak * clamp(this.blastFovKickSec / 0.08, 0, 1);
      this.blastFovKickSec = Math.max(0, this.blastFovKickSec - dt);
    }

    let meleePitchKick = 0;
    if (liveFirstPerson && this.meleePitchKickSec > 0) {
      const kickT = clamp(this.meleePitchKickSec / 0.09, 0, 1);
      meleePitchKick = -this.meleePitchKickPeak * Math.sin(kickT * Math.PI);
      this.meleePitchKickSec = Math.max(0, this.meleePitchKickSec - dt);
    }

    if (this.sim.player.inVehicle) {
      const veh = this.sim.vehicle;
      const camModeSwitched = this.sim.vehicleCameraMode !== this.lastSyncedVehicleCameraMode;
      this.lastSyncedVehicleCameraMode = this.sim.vehicleCameraMode;
      if (this.sim.vehicleCameraMode === "cab") {
        const cabPose = this.entitiesRenderer.getVehicleCabCameraPose(veh, this.cabCamScratch);
        const camY = cabPose.y + Math.sin(shakePitch * 8) * 0.05;
        const camYaw = cabPose.yaw + shakeYaw * 0.65;
        const camPitch = cabPose.pitch + shakePitch * 0.65;

        this.camera.position.set(cabPose.x, camY, cabPose.z);
        this.camera.rotation.set(camPitch, camYaw, 0);

        const targetFov = VEHICLE_CAB_FOV;
        this.currentFov =
          dt <= 0 || camModeSwitched
            ? targetFov
            : this.currentFov + (targetFov - this.currentFov) * Math.min(1, dt * 10);
        this.camera.fov = this.currentFov + blastFovKick;
        return;
      }

      const pose = computeVehicleChaseCameraPose(
        this.sim.world.arenaHalfExtent,
        veh.x,
        veh.y,
        veh.z,
        veh.turretYaw,
        veh.turretPitch,
        this.chaseCamScratch,
      );
      if (camModeSwitched || !this.wasInVehicleView) {
        this.chaseOcclusion.snap();
      }
      this.wasInVehicleView = true;
      this.refreshChaseOccluders(dt);
      this.chaseOcclusion.update(
        dt,
        pose,
        veh.x,
        veh.y,
        veh.z,
        this.sim.blastGateOpen,
        this.sim.vehicleAimPoint,
        this.findBossOccluder(),
      );
      const camY = pose.y + Math.sin(shakePitch * 8) * 0.14;

      this.camera.position.set(pose.x, camY, pose.z);
      this.camera.rotation.set(pose.pitch + shakePitch * 0.7, pose.yaw + shakeYaw * 0.7, 0);

      const targetFov = VEHICLE_CHASE_FOV;
      this.currentFov =
        dt <= 0 ? targetFov : this.currentFov + (targetFov - this.currentFov) * Math.min(1, dt * 8);
      this.camera.fov = this.currentFov + blastFovKick;
      return;
    }

    this.wasInVehicleView = false;

    // On-foot 1st-person eye camera (active in both Outpost Hub and Mission play; lowers cleanly when crouched or downed)
    const player = this.sim.player;
    const adsTargetFov = player.activeWeapon === "mk110-sniper" ? SNIPER_ADS_FOV : ADS_FPS_FOV;
    const targetFov = BASE_FPS_FOV + (adsTargetFov - BASE_FPS_FOV) * player.adsBlend;
    this.currentFov =
      dt <= 0 ? targetFov : this.currentFov + (targetFov - this.currentFov) * Math.min(1, dt * 12);

    const targetEyeHeight = player.downed
      ? PLAYER_DOWNED_EYE_HEIGHT
      : player.crouching
        ? PLAYER_CROUCH_EYE_HEIGHT
        : PLAYER_EYE_HEIGHT;
    this.currentEyeHeight =
      dt <= 0
        ? targetEyeHeight
        : this.currentEyeHeight + (targetEyeHeight - this.currentEyeHeight) * Math.min(1, dt * 10);

    const playerGroundY = this.getPlayerGroundY(player.x, player.y, player.z);
    const onGround = player.vy === 0 && player.y <= playerGroundY + 0.04;
    const bobActive = this.isLiveFirstPersonActive() && onGround;
    const bobAmp =
      (1 - player.adsBlend * 0.85) * (player.downed ? 0.012 : player.sprinting ? 0.048 : 0.028);
    const bobY = bobActive ? Math.sin(player.walkPhase * 2) * bobAmp : 0;
    const bobX = bobActive ? Math.cos(player.walkPhase) * bobAmp * 0.6 : 0;
    const rightX = Math.cos(player.yaw);
    const rightZ = -Math.sin(player.yaw);

    this.camera.position.set(
      player.x + rightX * bobX,
      player.y + this.currentEyeHeight + bobY,
      player.z + rightZ * bobX,
    );
    const warmupYawOffset = this.shaderWarmupPass === 2 ? Math.PI : 0;
    this.camera.rotation.set(
      player.pitch - player.recoilKick * 0.032 + meleePitchKick + shakePitch,
      player.yaw + shakeYaw + warmupYawOffset,
      0,
    );
    this.camera.fov =
      this.shaderWarmupPass > 0 ? SHADER_WARMUP_FOV : this.currentFov + blastFovKick;
  }

  private syncStaticShadowPause(paused: boolean): void {
    if (this.shadowMapsPaused === paused) {
      return;
    }
    this.shadowMapsPaused = paused;
    if (setWorldStaticPaused(this.worldRenderer, paused)) {
      return;
    }
    for (let i = 0; i < this.scene.lights.length; i += 1) {
      const light = this.scene.lights[i];
      const shadowMap = light?.getShadowGenerator()?.getShadowMap();
      if (!shadowMap) {
        continue;
      }
      if (paused) {
        if (!this.savedShadowRefreshRates.has(shadowMap.uniqueId)) {
          this.savedShadowRefreshRates.set(shadowMap.uniqueId, shadowMap.refreshRate);
        }
        // RenderTargetTexture.REFRESHRATE_RENDER_ONCE === 0: stops redundant shadow passes while static/paused
        shadowMap.refreshRate = 0;
      } else {
        const saved = this.savedShadowRefreshRates.get(shadowMap.uniqueId);
        if (saved !== undefined) {
          shadowMap.refreshRate = saved;
          this.savedShadowRefreshRates.delete(shadowMap.uniqueId);
        }
      }
    }
  }

  private projectWorldPointToScreen(
    wx: number,
    wy: number,
    wz: number,
    out: MutableProjectedScreenMarker,
  ): void {
    const camPos = this.camera.position;
    const dx = wx - camPos.x;
    const dy = wy - camPos.y;
    const dz = wz - camPos.z;
    const yaw = this.camera.rotation.y;
    const pitch = this.camera.rotation.x;
    const cosP = Math.cos(pitch);
    const fwdX = Math.sin(yaw) * cosP;
    const fwdY = -Math.sin(pitch);
    const fwdZ = Math.cos(yaw) * cosP;
    const forwardDot = dx * fwdX + dy * fwdY + dz * fwdZ;
    if (forwardDot <= 0.1) {
      out.visible = false;
      return;
    }

    this.projectWorldScratch.set(wx, wy, wz);
    Vector3.ProjectToRef(
      this.projectWorldScratch,
      this.projectIdentityMatrix,
      this.projectTransformScratch,
      this.projectViewportScratch,
      this.projectOutScratch,
    );
    const sx = this.projectOutScratch.x;
    const sy = this.projectOutScratch.y;
    const sz = this.projectOutScratch.z;
    const inView =
      Number.isFinite(sx) &&
      Number.isFinite(sy) &&
      Number.isFinite(sz) &&
      sz >= 0 &&
      sz <= 1 &&
      sx >= 0.02 &&
      sx <= 0.98 &&
      sy >= 0.04 &&
      sy <= 0.94;
    out.visible = inView;
    if (inView) {
      out.screenX = sx;
      out.screenY = sy;
    }
  }

  /** Pictures of the gear exist only while the Barracks is open. */
  private stepBarracksArt(): void {
    const open = this.sim.mode === "hub" && this.sim.hubModal === "barracks";
    if (open) {
      if (!this.barracksArtOpen) {
        this.prioritizeTier2Models(BARRACKS_PRIORITY_MODEL_IDS);
      }
      this.barracksArt.update();
    } else if (this.barracksArtOpen) {
      this.barracksArt.clear();
    }
    this.barracksArtOpen = open;
  }

  private syncHudOnly(): void {
    this.stepBarracksArt();
    const baseSnap = this.sim.getHudSnapshot(
      this.isPaused,
      this.getActiveInputMode(),
      this.progress,
      this.focusIndex,
      this.barracksFocusSection,
    );

    const hasActivePing = this.sim.activePing !== null;
    let hasDownedMate = false;
    for (let i = 0; i < this.sim.squadmates.length; i += 1) {
      if (this.sim.squadmates[i]?.downed) {
        hasDownedMate = true;
        break;
      }
    }

    let projectedPing: ProjectedScreenMarker | null = null;
    this.screenReviveOutScratch.length = 0;
    if ((hasActivePing || hasDownedMate) && !this.isLoading && this.sceneBuilt) {
      this.camera
        .getViewMatrix(true)
        .multiplyToRef(this.camera.getProjectionMatrix(true), this.projectTransformScratch);

      if (this.sim.activePing && baseSnap.activePing) {
        const p = this.sim.activePing;
        this.screenPingScratch.distanceM = baseSnap.activePing.distanceM;
        this.screenPingScratch.bearingDeg = baseSnap.activePing.bearingDeg;
        this.screenPingScratch.label = p.label;
        this.projectWorldPointToScreen(p.x, p.y + 1.4, p.z, this.screenPingScratch);
        if (this.screenPingScratch.visible) {
          projectedPing = this.screenPingScratch;
        }
      }

      if (hasDownedMate) {
        const hudMates = baseSnap.squadmates;
        for (
          let i = 0;
          i < this.sim.squadmates.length && i < this.screenRevivePool.length;
          i += 1
        ) {
          const mate = this.sim.squadmates[i];
          const slot = this.screenRevivePool[i];
          if (!mate || !mate.downed || !slot) {
            continue;
          }
          const hudMate = hudMates?.[i];
          slot.distanceM =
            hudMate?.distanceM ??
            Math.round(Math.hypot(mate.x - this.sim.player.x, mate.z - this.sim.player.z));
          slot.bearingDeg = hudMate?.bearingDeg ?? 0;
          slot.label = mate.mercName;
          this.projectWorldPointToScreen(mate.x, mate.y + 1.35, mate.z, slot);
          if (slot.visible) {
            this.screenReviveOutScratch.push(slot);
          }
        }
      }
    }

    const mutableSnap = baseSnap as {
      screenPingMarker?: ProjectedScreenMarker | null;
      screenReviveMarkers?: readonly ProjectedScreenMarker[];
      vehicleCameraMode?: VehicleCameraMode;
      sfxVolume?: number;
      musicVolume?: number;
      voiceVolume?: number;
      subtitlesEnabled?: boolean;
    };
    mutableSnap.screenPingMarker = projectedPing;
    mutableSnap.screenReviveMarkers = this.screenReviveOutScratch;
    mutableSnap.vehicleCameraMode = this.sim.vehicleCameraMode;
    mutableSnap.sfxVolume = this.sfxVolume;
    mutableSnap.musicVolume = this.musicVolume;
    mutableSnap.voiceVolume = this.voiceVolume;
    mutableSnap.subtitlesEnabled = this.subtitlesEnabled;

    this.hud.setHeading(
      this.sim.player.inVehicle ? this.sim.vehicle.turretYaw : this.sim.player.yaw,
    );
    const snap = this.loadingState ? { ...baseSnap, loading: this.loadingState } : baseSnap;
    this.hud.update(snap);
  }

  private syncVisualsAndHud(dtSec: number, forceVisualSync = true): void {
    if (this.disposed) {
      return;
    }

    if (!this.sceneBuilt) {
      this.syncAudioState();
      this.syncHudOnly();
      return;
    }

    let needsVisualSync = forceVisualSync;
    if (this.sim.worldRevision !== this.lastWorldRevision) {
      this.lastWorldRevision = this.sim.worldRevision;
      this.resetMovementLatchState();
      this.hordeMusicActive = false;
      this.hordeMusicCalmSec = 0;
      this.chaseOcclusion.snap();
      this.shakeTime = 0;
      this.shakeIntensity = 0;
      this.currentEyeHeight = PLAYER_EYE_HEIGHT;
      this.resetBlastFlashState();
      this.wasPlayerAirborne = false;
      this.resetVmMotionScratch();
      needsVisualSync = true;
    }

    if (!this.isLiveFirstPersonActive() || this.isPaused || this.debugPanelPaused) {
      this.releasePointerLock();
    }

    this.syncAudioState();

    const isStaticFrame = this.isPaused || this.frozen || this.debugPanelPaused;
    this.scene.animationsEnabled = !isStaticFrame;
    this.syncStaticShadowPause(isStaticFrame);
    if (!needsVisualSync && isStaticFrame && this.staticVisualsSynced) {
      this.syncHudOnly();
      return;
    }

    const visualDt = isStaticFrame && !forceVisualSync ? 0 : dtSec;
    if (visualDt <= 0 || !this.isLiveFirstPersonActive() || this.sim.player.inVehicle) {
      this.resetVmMotionScratch();
    }
    this.syncAtmosphereIfNeeded();
    this.updateAimTargetDistance();
    this.syncCamera(visualDt);
    this.worldRenderer.sync(this.sim);
    this.syncBlastLightFlash(visualDt);
    setEntitiesVehicleCameraMode(this.entitiesRenderer, this.sim.vehicleCameraMode);
    this.entitiesRenderer.sync(this.sim, visualDt);
    const vmMotion: ViewmodelMotionInput = this.vmMotionScratch;
    this.viewmodelRenderer.sync(this.sim, visualDt, vmMotion);
    this.syncSniperScopePeripheralBlur();
    this.staticVisualsSynced = isStaticFrame;
    this.syncHudOnly();
  }

  private syncSniperScopePeripheralBlur(): void {
    // Drawn during the warm-up too, so the first look through the scope does not wait for its shader
    const active =
      this.gpuPostProcessSupported &&
      (this.shaderWarmupPass !== 0 ||
        (!this.sim.player.inVehicle &&
          this.sim.player.activeWeapon === "mk110-sniper" &&
          this.sim.player.adsBlend > 0.72 &&
          this.sim.player.reloadingSec <= 0 &&
          this.sim.player.grenadeThrowTimerSec <= 0));

    if (active === this.scopePeripheralBlurAttached) {
      return;
    }

    if (active) {
      if (!this.scopePeripheralBlurPostProcess) {
        ensureScopePeripheralBlurShader();
        const pp = new PostProcess(
          "toxic-sniper-scope-dof",
          "toxicScopePeripheralBlur",
          ["uScreenSize", "uScopeActive", "uInnerRadius", "uOuterRadius"],
          null,
          1.0,
          null,
          Constants.TEXTURE_BILINEAR_SAMPLINGMODE,
          this.scene.getEngine(),
          false,
        );
        pp.onApply = (effect): void => {
          const eng = this.scene.getEngine();
          effect.setFloat2("uScreenSize", eng.getRenderWidth(), eng.getRenderHeight());
          effect.setFloat("uScopeActive", this.scopePeripheralBlurAttached ? 1.0 : 0.0);
          effect.setFloat("uInnerRadius", 0.4);
          effect.setFloat("uOuterRadius", 0.482);
        };
        this.scopePeripheralBlurPostProcess = pp;
      }
      this.camera.attachPostProcess(this.scopePeripheralBlurPostProcess);
      this.scopePeripheralBlurAttached = true;
    } else if (this.scopePeripheralBlurPostProcess) {
      this.camera.detachPostProcess(this.scopePeripheralBlurPostProcess);
      this.scopePeripheralBlurAttached = false;
    }
  }

  public update(dtSeconds: number): void {
    const startMs = nowPerfMs();
    this.frameUpdateStartMs = startMs;
    this.stepUpdate(dtSeconds, false);
    this.pendingUpdateWorkMs = Math.max(0, nowPerfMs() - startMs);
  }

  private stepUpdate(dtSeconds: number, forceVisualSync: boolean): void {
    if (this.disposed) {
      return;
    }

    const dt = Number.isFinite(dtSeconds) ? clamp(dtSeconds, 0, 0.1) : 0;
    const input = this.context.input.getSnapshot();

    if (this.isLoading) {
      if (!this.debugPanelPaused && (input.justPressed.cancel || input.justPressed.pause)) {
        this.triggerReturnToLauncher();
        return;
      }
      if (!this.returnedToLauncher) {
        if (this.sceneBuilt) {
          this.syncVisualsAndHud(0, false);
        } else {
          this.syncHudOnly();
        }
      }
      return;
    }

    if (
      input.justPressed.confirm ||
      input.justPressed.triggerRight ||
      input.justPressed.actionPrimary ||
      input.justPressed.actionSecondary
    ) {
      this.audio.unlock();
    }

    if (!this.debugPanelPaused) {
      if (this.sim.mode === "victory" || this.sim.mode === "defeat") {
        const transitioned = this.handleGameOverInput(input, dt);
        if (!transitioned && !this.frozen) {
          this.sim.step(dt, this.emptySimInput);
        }
      } else if (this.isPaused) {
        this.handlePauseInput(input);
      } else if (this.sim.mode === "hub" && this.sim.hubModal === "barracks") {
        const transitioned = this.handleBarracksInput(input);
        if (!transitioned && !this.frozen) {
          const events = this.sim.step(dt, this.emptySimInput);
          this.handleSimEvents(events);
        }
      } else if (this.sim.mode === "hub" && this.sim.hubModal === "locker") {
        const transitioned = this.handleLockerInput(input);
        if (!transitioned && !this.frozen) {
          const events = this.sim.step(dt, this.emptySimInput);
          this.handleSimEvents(events);
        }
      } else {
        if (input.justPressed.pause) {
          this.audio.playUiBack();
          this.setPaused(true);
        } else if (!this.frozen) {
          const preX = this.sim.player.x;
          const preY = this.sim.player.y;
          const preZ = this.sim.player.z;
          const preVy = this.sim.player.vy;
          const preAirborne = preVy !== 0 || preY > this.getPlayerGroundY(preX, preY, preZ) + 0.05;

          const simInput = this.buildPlayingSimInput(input, dt);
          const events = this.sim.step(dt, simInput);

          if (!this.sim.player.inVehicle && this.isLiveFirstPersonActive()) {
            const p = this.sim.player;
            const invDt = dt > 1e-5 ? 1 / dt : 0;
            const vx = (p.x - preX) * invDt;
            const vz = (p.z - preZ) * invDt;
            const sinY = Math.sin(p.yaw);
            const cosY = Math.cos(p.yaw);
            const postGroundY = this.getPlayerGroundY(p.x, p.y, p.z);
            const onGround = p.vy === 0 && p.y <= postGroundY + 0.04;
            const landedImpulse =
              (this.wasPlayerAirborne || preAirborne) && onGround
                ? clamp(Math.abs(preVy) / 7.5, 0.25, 1.0)
                : 0;
            this.wasPlayerAirborne = !onGround;

            this.vmMotionScratch.lookDeltaYaw = simInput.aimDeltaYaw;
            this.vmMotionScratch.lookDeltaPitch = simInput.aimDeltaPitch;
            this.vmMotionScratch.forwardVel = vx * sinY + vz * cosY;
            this.vmMotionScratch.strafeVel = vx * cosY - vz * sinY;
            this.vmMotionScratch.verticalVel = p.vy;
            this.vmMotionScratch.landedImpulse = landedImpulse;
          } else {
            this.wasPlayerAirborne = false;
            this.resetVmMotionScratch();
          }

          this.handleSimEvents(events);
          this.updateHordeMusicState(dt);
        }
      }
    }

    if (!this.isPaused && !this.debugPanelPaused) {
      this.drainPendingModelUpgrades(TIER2_UPGRADE_BUDGET_MS);
    }

    if (!this.returnedToLauncher) {
      this.syncVisualsAndHud(dt, forceVisualSync);
    }
  }

  public resize(width: number, height: number): void {
    if (this.disposed) {
      return;
    }
    this.staticVisualsSynced = false;
    this.hud.resize(width, height);
  }

  public getCamera(): ToxicCameraDebugState {
    return {
      x: Number(this.camera.position.x.toFixed(2)),
      y: Number(this.camera.position.y.toFixed(2)),
      z: Number(this.camera.position.z.toFixed(2)),
      yaw: Number(this.camera.rotation.y.toFixed(3)),
      pitch: Number(this.camera.rotation.x.toFixed(3)),
      fov: Number(this.camera.fov.toFixed(3)),
    };
  }

  private ensurePlaying(): void {
    if (this.sim.mode !== "playing") {
      this.startMission();
    }
    if (this.isPaused) {
      this.isPaused = false;
    }
  }

  private ensureLivePlayable(): void {
    if (this.sim.mode === "victory" || this.sim.mode === "defeat") {
      this.startMission();
    } else if (this.sim.mode === "hub" && this.sim.hubModal !== "none") {
      this.sim.setHubModal("none");
    }
    if (this.isPaused) {
      this.isPaused = false;
    }
  }

  private setPhase(phase: MissionStage): void {
    this.ensurePlaying();
    if (phase === "nests") {
      this.startMission();
      return;
    }
    if (phase === "boss") {
      this.prioritizeTier2Models(BOSS_PRIORITY_MODEL_IDS);
      this.sim.spawnSlobBossAt(0, 70);
      this.sim.setPlayerPose(0, 56, 0, -0.05);
      this.syncVisualsAndHud(0);
      return;
    }
    this.prioritizeTier2Models(EXTRACTION_PRIORITY_MODEL_IDS);
    this.sim.triggerExtractionPhase();
    this.sim.setPlayerPose(0, 68, 0, 0);
    this.syncVisualsAndHud(0);
  }

  private isDisposed(): boolean {
    return this.disposed;
  }

  private stepDebugFrame(dtSec: number): void {
    if (this.isDisposed()) {
      return;
    }
    const prevFrozen = this.frozen;
    const prevDebugPaused = this.debugPanelPaused;
    this.frozen = false;
    this.debugPanelPaused = false;
    this.suppressContinuousAudio = prevFrozen || prevDebugPaused;
    try {
      this.stepUpdate(dtSec, !this.isPaused);
    } finally {
      if (!this.isDisposed()) {
        this.suppressContinuousAudio = false;
        this.frozen = prevFrozen;
        this.debugPanelPaused = prevDebugPaused;
        this.syncAudioState();
      }
    }
  }

  private createDebugHandle(): GameDebugHandle {
    const selectClassAction = (classId: unknown) => {
      if (isCommandoClassId(classId)) {
        this.selectClass(classId, false);
      }
    };

    const startMissionAction = (first?: unknown, second?: unknown) => {
      const classId = isCommandoClassId(first) ? first : undefined;
      const opId = resolveOperationIdFromArg(second) ?? resolveOperationIdFromArg(first);
      this.startMission(classId, opId);
    };

    const startOperationAction = (
      opOrBiomeId?: unknown,
      classId?: unknown,
      vehicleKind?: unknown,
    ) => {
      const opId = resolveOperationIdFromArg(opOrBiomeId) ?? this.sim.operationId;
      const cls = isCommandoClassId(classId) ? classId : this.sim.classId;
      if (isVehicleSelection(vehicleKind)) {
        this.selectVehicle(vehicleKind, false);
      }
      this.startMission(cls, opId);
    };

    const setVehicleKindAction = (kind: unknown) => {
      if (isVehicleSelection(kind)) {
        this.selectVehicle(kind, false);
      }
      return this.sim.vehicle.kind;
    };

    const setVehicleCameraModeAction = (mode: unknown) => {
      if (isVehicleCameraMode(mode)) {
        this.setVehicleCameraMode(mode, false);
      } else {
        this.setVehicleCameraMode(this.sim.vehicleCameraMode === "chase" ? "cab" : "chase", false);
      }
      return this.sim.vehicleCameraMode;
    };

    const openBarracksTabAction = (tab?: unknown) => {
      if (this.sim.mode !== "hub") {
        this.returnToHub();
      }
      this.isPaused = false;
      this.sim.setHubModal("barracks");
      this.prioritizeTier2Models(BARRACKS_PRIORITY_MODEL_IDS);
      const targetTab: BarracksTabId = isBarracksTabId(tab) ? tab : "play";
      this.setBarracksTab(targetTab, false);
      this.releasePointerLock();
      this.syncVisualsAndHud(0);
      return this.sim.barracksTab;
    };

    const setLoadoutAction = (partial: unknown) => {
      if (!partial || typeof partial !== "object") {
        return this.sim.player.loadout;
      }
      const raw = partial as Partial<Record<string, unknown>>;
      const clean: Partial<LoadoutSelection> = {
        ...(typeof raw["primary"] === "string" &&
        (PRIMARY_WEAPON_ORDER as readonly string[]).includes(raw["primary"])
          ? { primary: raw["primary"] as LoadoutSelection["primary"] }
          : {}),
        ...(typeof raw["secondary"] === "string" &&
        (SECONDARY_WEAPON_ORDER as readonly string[]).includes(raw["secondary"])
          ? { secondary: raw["secondary"] as LoadoutSelection["secondary"] }
          : {}),
        ...(typeof raw["heavy"] === "string" &&
        (HEAVY_WEAPON_ORDER as readonly string[]).includes(raw["heavy"])
          ? { heavy: raw["heavy"] as LoadoutSelection["heavy"] }
          : {}),
        ...(isMeleeWeaponId(raw["melee"]) ? { melee: raw["melee"] } : {}),
        ...(isThrowableKind(raw["throwable"]) ? { throwable: raw["throwable"] } : {}),
      };
      this.selectLoadout(clean, false);
      return this.sim.player.loadout;
    };

    const setMeleeWeaponAction = (meleeId: unknown) => {
      if (isMeleeWeaponId(meleeId)) {
        this.selectLoadout({ melee: meleeId }, false);
      }
      return this.sim.player.equippedMelee;
    };

    const upgradeWeaponTierAction = (weaponId: unknown) => {
      if (!isWeaponId(weaponId)) {
        return false;
      }
      return this.upgradeWeaponRarity(weaponId, false);
    };

    const cycleFortificationKindAction = (slotOrId?: unknown, explicitKind?: unknown) => {
      this.ensurePlaying();
      let slotId: string | undefined;
      if (typeof slotOrId === "number" && Number.isFinite(slotOrId)) {
        slotId = this.sim.fortifications[Math.max(0, Math.floor(slotOrId))]?.id;
      } else if (typeof slotOrId === "string" && slotOrId.length > 0) {
        slotId = slotOrId;
      }
      const kind = isFortificationKind(explicitKind) ? explicitKind : undefined;
      const ok = this.sim.cycleNearbyFortificationKind(slotId, kind);
      this.syncVisualsAndHud(0, true);
      return ok;
    };

    const setCameraPoseAction = (
      x: unknown,
      y?: unknown,
      z?: unknown,
      yaw?: unknown,
      pitch?: unknown,
      fov?: unknown,
    ) => {
      if (x === null) {
        this.debugCameraOverride = null;
        this.syncVisualsAndHud(0);
        return;
      }
      if (
        typeof x === "number" &&
        Number.isFinite(x) &&
        typeof y === "number" &&
        Number.isFinite(y) &&
        typeof z === "number" &&
        Number.isFinite(z)
      ) {
        this.debugCameraOverride = {
          x,
          y,
          z,
          yaw: typeof yaw === "number" && Number.isFinite(yaw) ? yaw : this.camera.rotation.y,
          pitch:
            typeof pitch === "number" && Number.isFinite(pitch) ? pitch : this.camera.rotation.x,
          fov: typeof fov === "number" && Number.isFinite(fov) ? fov : this.camera.fov,
        };
        this.syncVisualsAndHud(0);
      }
    };

    const setStageAction = (phase: unknown) => {
      if (isMissionStage(phase)) {
        this.setPhase(phase);
      }
    };

    const triggerVictoryAction = () => {
      this.ensurePlaying();
      this.sim.triggerVictory();
      const { score, rank } = this.sim.computeScoreAndRank();
      this.handleSimEvents([{ type: "mission-end", victory: true, rank, score }], false);
      this.syncVisualsAndHud(0);
    };

    const stepFrameAction = (dt?: unknown) => {
      const stepDt = typeof dt === "number" && Number.isFinite(dt) && dt > 0 ? dt : FIXED_DT;
      this.stepDebugFrame(stepDt);
    };

    return {
      gameId: GAME_ID,
      title: GAME_TITLE,
      onPanelOpenChange: (open: boolean) => {
        this.debugPanelPaused = open;
        this.staticVisualsSynced = false;
        if (open) {
          this.releasePointerLock();
        }
        this.syncAudioState();
        this.syncHudOnly();
      },
      controls: [
        {
          kind: "toggle",
          id: "freezeSim",
          label: "Freeze Simulation",
          get: () => this.frozen,
          set: (value) => {
            this.frozen = value;
            this.syncVisualsAndHud(0);
          },
        },
        {
          kind: "action",
          id: "stepFrame",
          label: "Step Frame",
          run: () => {
            this.stepDebugFrame(FIXED_DT);
          },
        },
        {
          kind: "action",
          id: "resetRun",
          label: "Reset Run",
          run: () => {
            this.startMission();
          },
        },
        {
          kind: "toggle",
          id: "godMode",
          label: "God Mode",
          get: () => this.sim.godMode,
          set: (value) => {
            this.sim.godMode = value;
          },
        },
        {
          kind: "action",
          id: "enterMaverick",
          label: "Enter Maverick 4x4",
          run: () => {
            this.ensurePlaying();
            this.sim.setInVehicle(true);
            this.syncVisualsAndHud(0);
          },
        },
        {
          kind: "action",
          id: "openBlastGate",
          label: "Open Blast Gate",
          run: () => {
            this.ensurePlaying();
            this.sim.openBlastGate();
            this.syncVisualsAndHud(0);
          },
        },
        {
          kind: "action",
          id: "spawnBoss",
          label: "Spawn Slob Boss",
          run: () => {
            this.ensurePlaying();
            this.sim.spawnSlobBossAt(0, 70);
            this.syncVisualsAndHud(0);
          },
        },
        {
          kind: "action",
          id: "triggerExtraction",
          label: "Start Extraction Holdout",
          run: () => {
            this.ensurePlaying();
            this.sim.triggerExtractionPhase();
            this.syncVisualsAndHud(0);
          },
        },
        {
          kind: "action",
          id: "returnToLauncher",
          label: "Return to Launcher",
          run: () => {
            this.triggerReturnToLauncher();
          },
        },
      ],
      actions: {
        enterHub: (classId?: unknown) => {
          this.returnToHub(isCommandoClassId(classId) ? classId : undefined);
        },
        openBarracks: () => {
          openBarracksTabAction("play");
        },
        openBarracksTab: openBarracksTabAction,
        setBarracksTab: openBarracksTabAction,
        startOperation: startOperationAction,
        deployOperation: startOperationAction,
        setVehicleKind: setVehicleKindAction,
        selectVehicle: setVehicleKindAction,
        setVehicleCameraMode: setVehicleCameraModeAction,
        setVehicleCamera: setVehicleCameraModeAction,
        setLoadout: setLoadoutAction,
        equipLoadout: setLoadoutAction,
        setMeleeWeapon: setMeleeWeaponAction,
        setMelee: setMeleeWeaponAction,
        setThrowable: (throwableKind: unknown) => {
          if (isThrowableKind(throwableKind)) {
            this.selectLoadout({ throwable: throwableKind }, false);
          }
          return this.sim.player.equippedThrowable;
        },
        grantSludgite: (amount?: unknown) => {
          const val = typeof amount === "number" && Number.isFinite(amount) ? amount : 500;
          return this.grantSludgite(val);
        },
        grantClassXp: (classId?: unknown, xp?: unknown) => {
          const cid = isCommandoClassId(classId) ? classId : this.sim.classId;
          const val = typeof xp === "number" && Number.isFinite(xp) ? xp : 2500;
          return this.grantClassXp(cid, val);
        },
        grantSludgiteAndXp: (sludgite?: unknown, xp?: unknown, classId?: unknown) => {
          const s = typeof sludgite === "number" && Number.isFinite(sludgite) ? sludgite : 500;
          const x = typeof xp === "number" && Number.isFinite(xp) ? xp : 2500;
          const cid = isCommandoClassId(classId) ? classId : this.sim.classId;
          const totalSludgite = this.grantSludgite(s);
          const totalXp = this.grantClassXp(cid, x);
          return { sludgite: totalSludgite, classId: cid, xp: totalXp };
        },
        setSkillMorph: (classId?: unknown, morphId?: unknown) => {
          const cid = isCommandoClassId(classId) ? classId : this.sim.classId;
          if (typeof morphId !== "string") {
            return false;
          }
          return this.selectSkillMorph(cid, morphId as SkillMorphId, false);
        },
        upgradeWeaponTier: upgradeWeaponTierAction,
        upgradeWeaponRarity: upgradeWeaponTierAction,
        spawnSpecial: (kind?: unknown, x?: unknown, z?: unknown) => {
          this.ensurePlaying();
          this.prioritizeTier2Models(HORDE_PRIORITY_MODEL_IDS);
          const specialKind = isSpecialEnemyKind(kind) ? kind : "skunk";
          const sx = typeof x === "number" && Number.isFinite(x) ? x : undefined;
          const sz = typeof z === "number" && Number.isFinite(z) ? z : undefined;
          const enemy = this.sim.spawnSpecialEnemy(specialKind, sx, sz);
          this.syncVisualsAndHud(0, true);
          return enemy
            ? { id: enemy.id, kind: enemy.kind, x: enemy.x, z: enemy.z, hp: enemy.hp }
            : null;
        },
        spawnSpecials: (cx?: unknown, cz?: unknown) => {
          this.ensurePlaying();
          this.prioritizeTier2Models(HORDE_PRIORITY_MODEL_IDS);
          const yaw = this.sim.player.yaw;
          const baseX =
            typeof cx === "number" && Number.isFinite(cx)
              ? cx
              : this.sim.player.x + Math.sin(yaw) * 14;
          const baseZ =
            typeof cz === "number" && Number.isFinite(cz)
              ? cz
              : this.sim.player.z + Math.cos(yaw) * 14;
          const rightX = Math.cos(yaw);
          const rightZ = -Math.sin(yaw);
          const spawned = [
            this.sim.spawnSpecialEnemy("skunk", baseX - rightX * 3.5, baseZ - rightZ * 3.5),
            this.sim.spawnSpecialEnemy("snare", baseX, baseZ),
            this.sim.spawnSpecialEnemy("stalker", baseX + rightX * 3.5, baseZ + rightZ * 3.5),
          ];
          this.syncVisualsAndHud(0, true);
          return spawned.filter((e): e is NonNullable<typeof e> => e !== null).map((e) => e.kind);
        },
        attachVehicleClinger: (count?: unknown) => {
          this.ensurePlaying();
          const n = typeof count === "number" && Number.isFinite(count) ? count : 1;
          const attached = this.sim.attachVehicleClinger(n);
          this.syncVisualsAndHud(0, true);
          return attached;
        },
        cycleFortificationKind: cycleFortificationKindAction,
        setFortKind: cycleFortificationKindAction,
        setFortificationAmmo: (slotOrId?: unknown, ammo?: unknown) => {
          this.ensurePlaying();
          let slotId: string | undefined;
          if (typeof slotOrId === "number" && Number.isFinite(slotOrId)) {
            slotId = this.sim.fortifications[Math.max(0, Math.floor(slotOrId))]?.id;
          } else if (typeof slotOrId === "string" && slotOrId.length > 0) {
            slotId = slotOrId;
          } else {
            slotId = this.sim.fortifications[0]?.id;
          }
          if (!slotId) {
            return false;
          }
          const amount = typeof ammo === "number" && Number.isFinite(ammo) ? ammo : 0;
          const ok = this.sim.setFortificationAmmo(slotId, amount);
          this.syncVisualsAndHud(0, true);
          return ok;
        },
        setChurchWave: (wave?: unknown) => {
          this.ensurePlaying();
          const w = wave === 1 || wave === 2 || wave === 3 ? wave : 1;
          this.sim.setChurchWave(w);
          this.syncVisualsAndHud(0, true);
          return this.sim.churchWave;
        },
        triggerGallagherShockwave: () => {
          this.ensurePlaying();
          this.sim.triggerGallagherShockwave();
          this.syncVisualsAndHud(0, true);
        },
        setSludgeEyePhase: (phase?: unknown) => {
          this.ensurePlaying();
          const p = isSludgeEyePhase(phase) ? phase : "cataclysm";
          this.sim.setSludgeEyePhase(p);
          this.syncVisualsAndHud(0, true);
          return this.sim.sludgeEyePhase;
        },
        triggerCataclysm: () => {
          this.ensurePlaying();
          this.sim.setSludgeEyePhase("cataclysm");
          this.syncVisualsAndHud(0, true);
          return this.sim.cataclysmStormActive;
        },
        spawnFuelCan: (x?: unknown, z?: unknown) => {
          this.ensurePlaying();
          const fx = typeof x === "number" && Number.isFinite(x) ? x : undefined;
          const fz = typeof z === "number" && Number.isFinite(z) ? z : undefined;
          const can = this.sim.spawnFuelCan(fx, fz);
          this.syncVisualsAndHud(0, true);
          return { id: can.id, x: can.x, z: can.z };
        },
        giveFuelCan: () => {
          this.ensurePlaying();
          const ok = this.sim.giveFuelCan();
          this.syncVisualsAndHud(0, true);
          return ok;
        },
        triggerRepairSkillCheck: (hitZone?: unknown) => {
          this.ensurePlaying();
          const ok = this.sim.triggerRepairSkillCheck(
            typeof hitZone === "boolean" ? hitZone : undefined,
          );
          this.syncVisualsAndHud(0, true);
          return ok;
        },
        triggerDodge: () => {
          this.ensureLivePlayable();
          const ok = this.sim.triggerDodge();
          this.syncVisualsAndHud(0, true);
          return ok;
        },
        setCrouching: (enabled?: unknown) => {
          this.ensureLivePlayable();
          const next = typeof enabled === "boolean" ? enabled : !this.sim.player.crouching;
          this.sim.setCrouching(next);
          this.syncVisualsAndHud(0, true);
          return this.sim.player.crouching;
        },
        setWeaponAds: (weaponId?: unknown, enabled?: unknown) => {
          this.ensureLivePlayable();
          if (this.sim.player.inVehicle) {
            this.sim.setInVehicle(false);
          }
          const next = typeof enabled === "boolean" ? enabled : this.debugAdsOverride !== true;
          if (isWeaponId(weaponId)) {
            if ((PRIMARY_WEAPON_ORDER as readonly string[]).includes(weaponId)) {
              this.selectLoadout({ primary: weaponId as LoadoutSelection["primary"] }, false);
            } else if ((SECONDARY_WEAPON_ORDER as readonly string[]).includes(weaponId)) {
              this.selectLoadout({ secondary: weaponId as LoadoutSelection["secondary"] }, false);
            } else if ((HEAVY_WEAPON_ORDER as readonly string[]).includes(weaponId)) {
              this.selectLoadout({ heavy: weaponId as LoadoutSelection["heavy"] }, false);
            }
            this.sim.setActiveWeapon(weaponId);
          }
          this.debugAdsOverride = next ? true : null;
          this.sim.player.adsBlend = next ? 1 : 0;
          if (next) {
            this.sim.player.reloadingSec = 0;
            this.sim.player.reloadDurationSec = 0;
            this.sim.player.shotgunReloadPhase = "none";
            this.sim.player.shotgunPhaseElapsedSec = 0;
            this.sim.player.shotgunPhaseDurationSec = 0;
            this.sim.player.meleeSwingSec = 0;
            this.sim.player.weaponSwapTimerSec = 0;
            this.sim.player.weaponSwapDurationSec = 0;
            this.sim.player.grenadeThrowTimerSec = 0;
            this.sim.player.skillCastTimerSec = 0;
          }
          this.syncVisualsAndHud(0, true);
          return {
            weapon: this.sim.player.activeWeapon,
            ads: next,
            adsBlend: this.sim.player.adsBlend,
          };
        },
        setReloadPose: (weaponId?: unknown, progress?: unknown) => {
          this.ensureLivePlayable();
          if (this.sim.player.inVehicle) {
            this.sim.setInVehicle(false);
          }
          if (isWeaponId(weaponId)) {
            if ((PRIMARY_WEAPON_ORDER as readonly string[]).includes(weaponId)) {
              this.selectLoadout({ primary: weaponId as LoadoutSelection["primary"] }, false);
            } else if ((SECONDARY_WEAPON_ORDER as readonly string[]).includes(weaponId)) {
              this.selectLoadout({ secondary: weaponId as LoadoutSelection["secondary"] }, false);
            } else if ((HEAVY_WEAPON_ORDER as readonly string[]).includes(weaponId)) {
              this.selectLoadout({ heavy: weaponId as LoadoutSelection["heavy"] }, false);
            }
            this.sim.setActiveWeapon(weaponId);
          }
          const clampedProgress =
            typeof progress === "number" && Number.isFinite(progress) ? clamp(progress, 0, 1) : 0.5;
          this.debugAdsOverride = null;
          this.sim.player.adsBlend = 0;
          this.sim.player.meleeSwingSec = 0;
          this.sim.player.weaponSwapTimerSec = 0;
          this.sim.player.weaponSwapDurationSec = 0;
          this.sim.player.grenadeThrowTimerSec = 0;
          this.sim.player.skillCastTimerSec = 0;
          const activeWeapon = this.sim.player.activeWeapon;
          if (activeWeapon === "holo-shotgun") {
            this.sim.player.shotgunReloadPhase = "shell";
            this.sim.player.shotgunPhaseDurationSec = 0.44;
            this.sim.player.shotgunPhaseElapsedSec = 0.44 * clampedProgress;
            this.sim.player.reloadingSec = 1.2;
            this.sim.player.reloadDurationSec = 1.2;
          } else {
            this.sim.player.shotgunReloadPhase = "none";
            this.sim.player.shotgunPhaseElapsedSec = 0;
            this.sim.player.shotgunPhaseDurationSec = 0;
            this.sim.player.reloadDurationSec = 1.85;
            this.sim.player.reloadingSec = 1.85 * (1 - clampedProgress);
          }
          this.syncVisualsAndHud(0, true);
          return {
            weapon: activeWeapon,
            progress: clampedProgress,
            reloadingSec: this.sim.player.reloadingSec,
            shotgunReloadPhase: this.sim.player.shotgunReloadPhase,
          };
        },
        getRigDiagnostics: () => this.entitiesRenderer.getRigDiagnostics(),
        setSniperAds: (enabled?: unknown) => {
          this.ensureLivePlayable();
          if (this.sim.player.inVehicle) {
            this.sim.setInVehicle(false);
          }
          const next = typeof enabled === "boolean" ? enabled : this.debugAdsOverride !== true;
          if (next) {
            this.selectLoadout({ primary: "mk110-sniper" }, false);
            this.sim.setActiveWeapon("mk110-sniper");
            this.debugAdsOverride = true;
            this.sim.player.adsBlend = 1;
            this.sim.player.reloadingSec = 0;
            this.sim.player.reloadDurationSec = 0;
            this.sim.player.meleeSwingSec = 0;
            this.sim.player.weaponSwapTimerSec = 0;
            this.sim.player.weaponSwapDurationSec = 0;
          } else {
            this.debugAdsOverride = null;
            this.sim.player.adsBlend = 0;
          }
          this.syncVisualsAndHud(0, true);
          return next;
        },
        setJukeboxTrack: (track?: unknown) => {
          if (isJukeboxTrack(track)) {
            this.selectJukeboxTrack(track, false);
          }
          return this.sim.jukeboxTrack;
        },
        setSfxVolume: (vol?: unknown) => {
          if (typeof vol === "number" && Number.isFinite(vol)) {
            return this.setChannelVolume("sfx", vol, false);
          }
          return this.sfxVolume;
        },
        setMusicVolume: (vol?: unknown) => {
          if (typeof vol === "number" && Number.isFinite(vol)) {
            return this.setChannelVolume("music", vol, false);
          }
          return this.musicVolume;
        },
        setVoiceVolume: (vol?: unknown) => {
          if (typeof vol === "number" && Number.isFinite(vol)) {
            return this.setChannelVolume("voice", vol, false);
          }
          return this.voiceVolume;
        },
        setSubtitlesEnabled: (enabled?: unknown) => {
          const next = typeof enabled === "boolean" ? enabled : !this.subtitlesEnabled;
          this.setSubtitlesEnabled(next, false);
          return this.subtitlesEnabled;
        },
        openClassLocker: () => {
          if (this.sim.mode !== "hub") {
            this.returnToHub();
          }
          this.isPaused = false;
          this.sim.setHubModal("locker");
          this.focusIndex = Math.max(0, CLASS_ORDER.indexOf(this.sim.classId));
          this.releasePointerLock();
          this.syncVisualsAndHud(0);
        },
        closeHubModal: () => {
          this.closeHubModal(false);
        },
        selectOperation: (operationId: unknown) => {
          if (isOperationId(operationId)) {
            this.selectOperation(operationId, false);
          }
        },
        hitRangeTarget: (index?: unknown, headshot?: unknown) => {
          const idx =
            typeof index === "number" && Number.isFinite(index)
              ? Math.max(0, Math.floor(index))
              : 0;
          const hs = typeof headshot === "boolean" ? headshot : true;
          const hit = this.sim.debugHitRangeTarget(idx, hs);
          this.syncVisualsAndHud(0);
          return hit;
        },
        buildFortification: (slotOrId?: unknown) => {
          let slotId: string | undefined;
          if (typeof slotOrId === "number" && Number.isFinite(slotOrId)) {
            slotId = this.sim.fortifications[Math.max(0, Math.floor(slotOrId))]?.id;
          } else if (typeof slotOrId === "string" && slotOrId.length > 0) {
            slotId = slotOrId;
          }
          const built = this.sim.buildFortification(slotId);
          this.syncVisualsAndHud(0);
          return built;
        },
        startGame: startMissionAction,
        startMission: startMissionAction,
        selectClass: selectClassAction,
        setClass: selectClassAction,
        setWeapon: (weaponId: unknown) => {
          if (isWeaponId(weaponId)) {
            this.sim.setActiveWeapon(weaponId);
            this.syncVisualsAndHud(0);
          }
        },
        swapWeapon: (weaponId: unknown, progress?: unknown) => {
          if (!isWeaponId(weaponId)) {
            return;
          }
          this.ensureLivePlayable();
          if (this.sim.player.inVehicle) {
            this.sim.setInVehicle(false);
          }
          const fromWeapon = this.sim.player.activeWeapon;
          const duration = weaponId === "flamethrower" ? 0.52 : 0.46;
          const frac =
            typeof progress === "number" && Number.isFinite(progress) ? clamp(progress, 0, 1) : 0;
          this.sim.player.weaponSwapFrom = fromWeapon;
          this.sim.player.activeWeapon = weaponId;
          this.sim.player.weaponSwapDurationSec = duration;
          this.sim.player.weaponSwapTimerSec = duration * (1 - frac);
          this.sim.player.reloadingSec = 0;
          this.sim.player.reloadDurationSec = 0;
          this.sim.player.adsBlend = 0;
          this.syncVisualsAndHud(0);
        },
        throwGrenade: (progress?: unknown) => {
          this.ensureLivePlayable();
          if (this.sim.player.inVehicle) {
            this.sim.setInVehicle(false);
          }
          this.sim.player.grenades = Math.max(1, this.sim.player.grenades);
          this.sim.player.grenadeCooldownSec = 0;
          if (typeof progress === "number" && Number.isFinite(progress)) {
            this.sim.player.grenadeThrowTimerSec =
              GRENADE_THROW_ANIM_SEC * (1 - clamp(progress, 0, 1));
            this.syncVisualsAndHud(0);
            return;
          }
          const events = this.sim.step(FIXED_DT, { ...this.emptySimInput, grenadePressed: true });
          this.handleSimEvents(events, false);
          this.syncVisualsAndHud(FIXED_DT);
        },
        fireFlamethrower: (frames?: unknown) => {
          this.ensureLivePlayable();
          if (this.sim.player.inVehicle) {
            this.sim.setInVehicle(false);
          }
          this.sim.setActiveWeapon("flamethrower");
          const count =
            typeof frames === "number" && Number.isFinite(frames)
              ? Math.round(clamp(frames, 1, 45))
              : 14;
          for (let i = 0; i < count; i += 1) {
            const events = this.sim.step(FIXED_DT, { ...this.emptySimInput, fireHeld: true });
            this.handleSimEvents(events, false);
            this.syncVisualsAndHud(FIXED_DT, true);
          }
        },
        spawnExplosion: (x?: unknown, z?: unknown, radius?: unknown) => {
          this.ensureLivePlayable();
          const px = this.sim.player.inVehicle ? this.sim.vehicle.x : this.sim.player.x;
          const pz = this.sim.player.inVehicle ? this.sim.vehicle.z : this.sim.player.z;
          const yaw = this.sim.player.inVehicle ? this.sim.vehicle.yaw : this.sim.player.yaw;
          const ex = typeof x === "number" && Number.isFinite(x) ? x : px + Math.sin(yaw) * 8;
          const ez = typeof z === "number" && Number.isFinite(z) ? z : pz + Math.cos(yaw) * 8;
          const ey = sampleTerrainHeight(ex, ez) + 0.6;
          const rad =
            typeof radius === "number" && Number.isFinite(radius) ? clamp(radius, 3, 18) : 9;
          const nextId =
            (this.sim.explosions.reduce((maxId, item) => Math.max(maxId, item.id), 0) || 0) + 1;
          if (this.sim.explosions.length >= MAX_DEBUG_EXPLOSIONS) {
            this.sim.explosions.shift();
          }
          this.sim.explosions.push({
            id: nextId,
            x: ex,
            y: ey,
            z: ez,
            radius: rad,
            colorHex: "#FF8424",
            ttlSec: 1.55,
            maxTtlSec: 1.55,
          });
          this.triggerBlastLightFlash(ex, ey, ez, true, rad);
          this.syncVisualsAndHud(0, true);
        },
        triggerSkill: () => {
          this.ensureLivePlayable();
          this.sim.triggerClassSkill();
          this.syncVisualsAndHud(0);
        },
        triggerSkillCast: (classId?: unknown, castProgress?: unknown) => {
          this.ensureLivePlayable();
          if (this.sim.player.inVehicle) {
            this.sim.setInVehicle(false);
          }
          if (isCommandoClassId(classId)) {
            if (this.sim.mode === "hub") {
              this.sim.switchClassInHub(classId);
            } else {
              this.sim.setClass(classId);
            }
          }
          this.sim.player.skillCooldownSec = 0;
          this.sim.triggerClassSkill();
          if (typeof castProgress === "number" && Number.isFinite(castProgress)) {
            const dur = Math.max(0.05, this.sim.player.skillCastDurationSec ?? 0.42);
            const clampedProg = clamp(castProgress, 0, 1);
            this.sim.player.skillCastTimerSec =
              clampedProg >= 1 ? 0 : Math.max(0.001, dur * (1 - clampedProg));
          }
          this.syncVisualsAndHud(0, true);
        },
        spawnEmergingHorde: (
          cx?: unknown,
          cz?: unknown,
          count?: unknown,
          emergeProgress?: unknown,
        ) => {
          this.ensurePlaying();
          const x =
            typeof cx === "number" && Number.isFinite(cx)
              ? cx
              : this.sim.player.x + Math.sin(this.sim.player.yaw) * 8;
          const z =
            typeof cz === "number" && Number.isFinite(cz)
              ? cz
              : this.sim.player.z + Math.cos(this.sim.player.yaw) * 8;
          const n = typeof count === "number" && Number.isFinite(count) ? count : 6;
          const progress =
            typeof emergeProgress === "number" && Number.isFinite(emergeProgress)
              ? clamp(emergeProgress, 0, 0.99)
              : 0.45;
          this.sim.spawnEmergingHordeAround(x, z, n, progress);
          this.syncVisualsAndHud(0, true);
        },
        spawnGroundFire: (x?: unknown, z?: unknown, radius?: unknown) => {
          this.ensureLivePlayable();
          const px = this.sim.player.inVehicle ? this.sim.vehicle.x : this.sim.player.x;
          const pz = this.sim.player.inVehicle ? this.sim.vehicle.z : this.sim.player.z;
          const yaw = this.sim.player.inVehicle ? this.sim.vehicle.yaw : this.sim.player.yaw;
          const fx = typeof x === "number" && Number.isFinite(x) ? x : px + Math.sin(yaw) * 6;
          const fz = typeof z === "number" && Number.isFinite(z) ? z : pz + Math.cos(yaw) * 6;
          const rad = typeof radius === "number" && Number.isFinite(radius) ? radius : 2.4;
          this.sim.spawnGroundFirePatch(fx, fz, rad);
          this.syncVisualsAndHud(0, true);
        },
        triggerEmp: () => {
          this.ensurePlaying();
          if (!this.sim.player.inVehicle) {
            this.sim.setInVehicle(true);
          }
          this.sim.vehicle.disabledSec = 0;
          this.sim.vehicle.empCooldownSec = 0;
          const triggered = this.sim.triggerVehicleEmp();
          this.syncVisualsAndHud(0, true);
          return triggered;
        },
        toggleAds: (enabled?: unknown) => {
          this.ensureLivePlayable();
          if (this.sim.player.inVehicle) {
            this.sim.setInVehicle(false);
          }
          const next = typeof enabled === "boolean" ? enabled : this.debugAdsOverride !== true;
          this.debugAdsOverride = next ? true : null;
          this.sim.player.adsBlend = next ? 1 : 0;
          if (next) {
            this.sim.player.reloadingSec = 0;
            this.sim.player.reloadDurationSec = 0;
            this.sim.player.meleeSwingSec = 0;
            this.sim.player.weaponSwapTimerSec = 0;
            this.sim.player.weaponSwapDurationSec = 0;
            this.sim.player.grenadeThrowTimerSec = 0;
            this.sim.player.skillCastTimerSec = 0;
          }
          this.syncVisualsAndHud(0, true);
          return next;
        },
        triggerBossCharge: () => {
          this.ensurePlaying();
          this.sim.triggerBossCharge();
          this.syncVisualsAndHud(0, true);
        },
        triggerBossArtillery: (launchImmediately?: unknown) => {
          this.ensurePlaying();
          this.sim.triggerBossArtillery(launchImmediately === true);
          this.syncVisualsAndHud(0, true);
        },
        spawnGoon: (x?: unknown, z?: unknown) => {
          this.ensurePlaying();
          const gx = typeof x === "number" && Number.isFinite(x) ? x : undefined;
          const gz = typeof z === "number" && Number.isFinite(z) ? z : undefined;
          const goon = this.sim.spawnGoon(gx, gz, 0);
          this.syncVisualsAndHud(0, true);
          return { id: goon.id, x: goon.x, z: goon.z, hp: goon.hp };
        },
        setAudioMuted: (muted?: unknown) => {
          const next = typeof muted === "boolean" ? muted : !this.audioMuted;
          this.setAudioMuted(next, false);
          return this.audioMuted;
        },
        toggleAudioMute: () => {
          this.setAudioMuted(!this.audioMuted, false);
          return this.audioMuted;
        },
        setLookSensitivity: (preset: unknown) => {
          if (isLookSensitivityPreset(preset)) {
            this.setLookSensitivity(preset, false);
          }
          return this.lookSensitivity;
        },
        setInvertY: (invert?: unknown) => {
          const next = typeof invert === "boolean" ? invert : !this.invertY;
          this.setInvertY(next, false);
          return this.invertY;
        },
        getRenderStats: () => {
          const activeMeshes = this.scene.getActiveMeshes().length;
          const drawCalls = this.getDrawCallCount();
          const activeTriangles = this.getActiveTriangleCount();
          const decodedTextureBytes = this.getDecodedTextureBytes();
          const activeLights = this.getActiveSceneLightCount();
          const batchCounts = this.entitiesRenderer.getExplosionBatchCounts();
          return {
            totalModels: this.catalog.getTotalModelCount(),
            loadedModels: this.catalog.getLoadedModelCount(),
            activeLights,
            activeMeshes,
            activeTriangles,
            drawCalls,
            decodedTextureBytes,
            decodedTextureMB: Number((decodedTextureBytes / (1024 * 1024)).toFixed(2)),
            lastFrameWorkMs: Number(this.lastFrameWorkMs.toFixed(3)),
            lastUpdateWorkMs: Number(this.lastUpdateWorkMs.toFixed(3)),
            lastMainThreadWorkMs: Number(this.lastMainThreadWorkMs.toFixed(3)),
            lastRafDeltaMs: Number(this.lastRafDeltaMs.toFixed(3)),
            webglRenderer: this.webglRenderer,
            coldLoadMs: this.coldLoadMs,
            explosionFireInstances: batchCounts.fire,
            explosionSmokeInstances: batchCounts.smoke,
            ...this.entitiesRenderer.getDrawnProbe(),
          };
        },
        startPerfSampling: () => {
          this.perfSampleCursor = 0;
          this.perfSampleCount = 0;
          this.frameUpdateStartMs = 0;
          this.lastFrameStartMs = 0;
          this.pendingRafDeltaMs = 0;
          this.perfSamplingActive = true;
          this.startPerfRafProbe();
          return true;
        },
        stopPerfSampling: () => {
          this.perfSamplingActive = false;
          this.stopPerfRafProbe();
          return this.perfSampleCount;
        },
        readPerfSamples: () => this.buildPerfSampleReport(),
        fireShot: () => {
          this.ensureLivePlayable();
          const weapon = this.sim.player.activeWeapon;
          const magBefore = this.sim.player.ammo[weapon].mag;
          this.sim.triggerDebugShot();
          if (!this.sim.player.inVehicle && this.sim.player.ammo[weapon].mag < magBefore) {
            this.viewmodelRenderer.spawnShellCasing(weapon);
          }
          this.syncVisualsAndHud(0);
        },
        startReload: () => {
          this.ensureLivePlayable();
          if (this.sim.player.inVehicle) {
            this.sim.setInVehicle(false);
          }
          this.sim.triggerDebugReload();
          this.syncVisualsAndHud(0);
        },
        setVehicleSteerAndSpin: (steerAngle?: unknown, wheelSpin?: unknown) => {
          if (typeof steerAngle === "number" && Number.isFinite(steerAngle)) {
            this.sim.vehicle.steerAngle = clamp(steerAngle, -0.75, 0.75);
          }
          if (typeof wheelSpin === "number" && Number.isFinite(wheelSpin)) {
            this.sim.vehicle.wheelSpin = wheelSpin;
          }
          this.syncVisualsAndHud(0);
        },
        fireMuzzleFlash: () => {
          this.ensureLivePlayable();
          if (this.sim.player.inVehicle) {
            this.sim.setInVehicle(false);
          }
          this.sim.player.reloadingSec = 0;
          this.sim.player.reloadDurationSec = 0;
          this.sim.player.shotgunReloadPhase = "none";
          this.sim.player.shotgunPhaseElapsedSec = 0;
          this.sim.player.shotgunPhaseDurationSec = 0;
          this.sim.player.recoilKick = 0.85;
          this.sim.player.fireCooldownSec = 0.08;
          if (this.sim.player.activeWeapon !== "flamethrower") {
            const p = this.sim.player;
            const isShotgun = p.activeWeapon === "holo-shotgun";
            this.triggerMuzzleLightFlash(
              p.x + Math.sin(p.yaw) * 0.9,
              p.y + PLAYER_EYE_HEIGHT - 0.12,
              p.z + Math.cos(p.yaw) * 0.9,
              isShotgun ? 2.6 : 2.0,
              isShotgun ? 9.0 : 7.5,
            );
          }
          this.syncVisualsAndHud(0);
        },
        setInteractHoldProgress: (progress?: unknown) => {
          const clamped =
            typeof progress === "number" && Number.isFinite(progress) ? clamp(progress, 0, 1) : 0;
          invokeSimDebugSetInteractHoldProgress(this.sim, clamped);
          this.syncVisualsAndHud(0);
        },
        fireVehicleTurret: () => {
          this.ensurePlaying();
          if (!this.sim.player.inVehicle) {
            this.sim.setInVehicle(true);
          }
          if (!invokeSimDebugFireVehicleTurret(this.sim)) {
            this.sim.vehicle.turretCooldownSec = 0.1;
          }
          const v = this.sim.vehicle;
          this.triggerMuzzleLightFlash(
            v.x + Math.sin(v.turretYaw) * 1.6,
            v.y + 2.55,
            v.z + Math.cos(v.turretYaw) * 1.6,
            3.4,
            11.0,
          );
          this.syncVisualsAndHud(0, true);
        },
        freezeSim: (value?: unknown) => {
          this.frozen = typeof value === "boolean" ? value : !this.frozen;
          this.syncVisualsAndHud(0);
        },
        stepFrame: stepFrameAction,
        step: stepFrameAction,
        setInputMode: (mode: unknown) => {
          if (mode === "xbox" || mode === "gamepad") {
            this.debugInputModeOverride = "xbox";
          } else if (mode === "keyboard-mouse" || mode === "keyboard") {
            this.debugInputModeOverride = "keyboard-mouse";
          } else {
            this.debugInputModeOverride = null;
          }
          this.syncHudOnly();
        },
        setCameraPose: setCameraPoseAction,
        setCamera: setCameraPoseAction,
        clearCamera: () => {
          this.debugCameraOverride = null;
          this.syncVisualsAndHud(0);
        },
        setPlayerPose: (x: unknown, z: unknown, yaw?: unknown, pitch?: unknown) => {
          if (
            typeof x === "number" &&
            Number.isFinite(x) &&
            typeof z === "number" &&
            Number.isFinite(z)
          ) {
            this.debugCameraOverride = null;
            this.sim.setPlayerPose(
              x,
              z,
              typeof yaw === "number" && Number.isFinite(yaw) ? yaw : this.sim.player.yaw,
              typeof pitch === "number" && Number.isFinite(pitch) ? pitch : this.sim.player.pitch,
            );
            this.syncVisualsAndHud(0);
          }
        },
        setVehiclePose: (x: unknown, z: unknown, yaw?: unknown, speed?: unknown) => {
          if (
            typeof x === "number" &&
            Number.isFinite(x) &&
            typeof z === "number" &&
            Number.isFinite(z)
          ) {
            this.sim.setVehiclePose(
              x,
              z,
              typeof yaw === "number" && Number.isFinite(yaw) ? yaw : this.sim.vehicle.yaw,
              typeof speed === "number" && Number.isFinite(speed) ? speed : 0,
            );
            this.syncVisualsAndHud(0);
          }
        },
        clearToast: () => {
          this.sim.clearRadio();
          this.syncHudOnly();
        },
        setRadioBanner: (speaker?: unknown, text?: unknown, durationSec?: unknown) => {
          const spk = typeof speaker === "string" && speaker.length > 0 ? speaker : "LEON DORSEY";
          const txt = typeof text === "string" && text.length > 0 ? text : "Stay sharp out there.";
          const dur =
            typeof durationSec === "number" && Number.isFinite(durationSec) && durationSec > 0
              ? durationSec
              : 5.0;
          this.sim.radio = { speaker: spk, text: txt, remainingSec: dur };
          this.syncHudOnly();
        },
        setSquadmateDowned: (index?: unknown, downed?: unknown) => {
          this.ensurePlaying();
          const idx =
            typeof index === "number" && Number.isFinite(index)
              ? Math.max(0, Math.floor(index))
              : 0;
          const isDown = typeof downed === "boolean" ? downed : true;
          const ok = this.sim.setSquadmateDowned(idx, isDown);
          this.syncVisualsAndHud(0, true);
          return ok;
        },
        triggerPing: () => {
          this.ensureLivePlayable();
          const ok = this.sim.triggerPingAtAim();
          this.syncVisualsAndHud(0, true);
          return ok;
        },
        setPlayerDowned: (downed?: unknown) => {
          this.ensurePlaying();
          const isDown = typeof downed === "boolean" ? downed : true;
          this.sim.setPlayerDowned(isDown);
          this.syncVisualsAndHud(0, true);
        },
        setPlayerHp: (hp?: unknown) => {
          this.ensureLivePlayable();
          if (typeof hp === "number" && Number.isFinite(hp)) {
            this.sim.setPlayerHp(hp);
            this.syncVisualsAndHud(0, true);
          }
          return this.sim.player.hp;
        },
        giveMedkit: (count?: unknown) => {
          this.ensureLivePlayable();
          const n = typeof count === "number" && Number.isFinite(count) ? count : 1;
          this.sim.giveMedkit(n);
          this.syncVisualsAndHud(0);
          return this.sim.player.medkits;
        },
        useMedkit: () => {
          this.ensureLivePlayable();
          const used = this.sim.useMedkit();
          this.syncVisualsAndHud(0, true);
          return used;
        },
        pickupSludgeSeed: () => {
          this.ensurePlaying();
          const ok = this.sim.pickupSludgeSeed();
          this.syncVisualsAndHud(0, true);
          return ok;
        },
        damageFortification: (slotOrId?: unknown, amount?: unknown) => {
          this.ensurePlaying();
          const key = typeof slotOrId === "number" || typeof slotOrId === "string" ? slotOrId : 0;
          const dmg =
            typeof amount === "number" && Number.isFinite(amount) && amount > 0 ? amount : 120;
          const ok = this.sim.damageFortification(key, dmg);
          this.syncVisualsAndHud(0, true);
          return ok;
        },
        triggerPlayerHurtFrom: (attackerX?: unknown, attackerZ?: unknown, amount?: unknown) => {
          this.ensurePlaying();
          const ax =
            typeof attackerX === "number" && Number.isFinite(attackerX)
              ? attackerX
              : this.sim.player.x + 8;
          const az =
            typeof attackerZ === "number" && Number.isFinite(attackerZ)
              ? attackerZ
              : this.sim.player.z;
          const dmg =
            typeof amount === "number" && Number.isFinite(amount) && amount > 0 ? amount : 15;
          this.sim.triggerPlayerHurtFrom(ax, az, dmg);
          this.syncVisualsAndHud(0, true);
        },
        enterVehicle: () => {
          this.ensurePlaying();
          this.debugCameraOverride = null;
          this.debugAdsOverride = null;
          this.resetMovementLatchState();
          this.sim.setInVehicle(true);
          this.syncVisualsAndHud(0);
        },
        exitVehicle: () => {
          this.ensurePlaying();
          this.debugCameraOverride = null;
          this.sim.setInVehicle(false);
          this.syncVisualsAndHud(0);
        },
        triggerWinch: (anchorId?: unknown) => {
          this.ensurePlaying();
          if (!this.sim.player.inVehicle) {
            this.sim.setInVehicle(true);
          }
          const attached = this.sim.forceWinchAttach(
            typeof anchorId === "string" && anchorId.length > 0 ? anchorId : undefined,
          );
          this.syncVisualsAndHud(0);
          return attached;
        },
        openBlastGate: () => {
          this.ensurePlaying();
          this.sim.openBlastGate();
          this.syncVisualsAndHud(0);
        },
        spawnHorde: (cx?: unknown, cz?: unknown, count?: unknown) => {
          this.ensurePlaying();
          this.prioritizeTier2Models(HORDE_PRIORITY_MODEL_IDS);
          const x = typeof cx === "number" && Number.isFinite(cx) ? cx : this.sim.player.x;
          const z = typeof cz === "number" && Number.isFinite(cz) ? cz : this.sim.player.z + 12;
          const n = typeof count === "number" && Number.isFinite(count) ? count : 6;
          this.sim.spawnHordeAround(x, z, n, true);
          this.syncVisualsAndHud(0);
        },
        spawnBoss: (x?: unknown, z?: unknown) => {
          this.ensurePlaying();
          this.prioritizeTier2Models(BOSS_PRIORITY_MODEL_IDS);
          const bx = typeof x === "number" && Number.isFinite(x) ? x : 0;
          const bz = typeof z === "number" && Number.isFinite(z) ? z : 70;
          this.sim.spawnSlobBossAt(bx, bz);
          this.syncVisualsAndHud(0);
        },
        setPhase: setStageAction,
        setStage: setStageAction,
        triggerExtraction: () => {
          this.ensurePlaying();
          this.prioritizeTier2Models(EXTRACTION_PRIORITY_MODEL_IDS);
          this.sim.triggerExtractionPhase();
          this.syncVisualsAndHud(0);
        },
        ensureAllModelsLoaded: () => this.ensureAllModelsLoaded(),
        triggerVictory: triggerVictoryAction,
        forceWin: triggerVictoryAction,
        triggerDefeat: () => {
          this.ensurePlaying();
          this.sim.triggerDefeat();
          const { score, rank } = this.sim.computeScoreAndRank();
          this.handleSimEvents([{ type: "mission-end", victory: false, rank, score }], false);
          this.syncVisualsAndHud(0);
        },
        openPause: () => {
          this.ensureLivePlayable();
          this.setPaused(true);
        },
        closePause: () => {
          this.setPaused(false);
        },
        setPaused: (paused: unknown) => {
          if (typeof paused === "boolean") {
            if (paused) {
              this.ensureLivePlayable();
            }
            this.setPaused(paused);
          }
        },
        setGodMode: (value?: unknown) => {
          this.sim.godMode = typeof value === "boolean" ? value : !this.sim.godMode;
        },
        resetVisualPhase: () => {
          this.shakeTime = 0;
          this.shakeIntensity = 0;
          this.resetBlastFlashState();
          this.sim.resetVisualPhase();
          this.syncVisualsAndHud(0);
        },
        resetRun: () => {
          this.startMission();
        },
        returnToLauncher: () => {
          this.triggerReturnToLauncher();
        },
      },
      getState: () => {
        const snap = this.sim.getHudSnapshot(
          this.isPaused,
          this.getActiveInputMode(),
          this.progress,
          this.focusIndex,
          this.barracksFocusSection,
        );
        let bossEntity: (typeof this.sim.enemies)[number] | null = null;
        for (let i = 0; i < this.sim.enemies.length; i += 1) {
          const enemy = this.sim.enemies[i];
          if (enemy?.alive && enemy.kind === "slob-boss") {
            bossEntity = enemy;
            break;
          }
        }
        let fortificationsBuilt = 0;
        for (let i = 0; i < this.sim.fortifications.length; i += 1) {
          if (this.sim.fortifications[i]?.built) {
            fortificationsBuilt += 1;
          }
        }
        const sniperScopeActive =
          !this.sim.player.inVehicle &&
          this.sim.player.activeWeapon === "mk110-sniper" &&
          this.sim.player.adsBlend > 0.72;
        return {
          runtime: "babylon",
          mode: this.sim.mode,
          hubModal: this.sim.hubModal,
          operationId: this.sim.operationId,
          biomeId: this.sim.world.biomeId,
          barracksTab: this.sim.barracksTab,
          barracksFocusSection: this.barracksFocusSection,
          jukeboxTrack: this.sim.jukeboxTrack,
          personalization: this.sim.personalization,
          stage: this.sim.stage,
          classId: this.sim.classId,
          vehicleKind: this.sim.vehicle.kind,
          vehicleCameraMode: this.sim.vehicleCameraMode,
          selectedVehicle: this.sim.selectedVehicle,
          activeWeapon: this.sim.player.activeWeapon,
          equippedMelee: this.sim.player.equippedMelee,
          equippedThrowable: this.sim.player.equippedThrowable,
          sniperScopeActive,
          sniperRangeM: Math.round(this.sim.player.aimTargetDistanceM),
          churchWave: this.sim.churchWave,
          sludgeEyePhase: this.sim.sludgeEyePhase,
          cataclysmStormActive: this.sim.cataclysmStormActive,
          sludgite: this.progress.sludgite ?? 0,
          spareParts: this.sim.spareParts,
          rangeHits: this.sim.rangeHits,
          rangeHeadshots: this.sim.rangeHeadshots,
          fortificationsBuilt,
          isPaused: this.isPaused,
          focusIndex: this.focusIndex,
          audioMuted: this.audioMuted,
          sfxVolume: this.sfxVolume,
          musicVolume: this.musicVolume,
          voiceVolume: this.voiceVolume,
          subtitlesEnabled: this.subtitlesEnabled,
          lookSensitivity: this.lookSensitivity,
          invertY: this.invertY,
          interactHoldProgress: Number((snap.interactHoldProgress ?? 0).toFixed(3)),
          frozen: this.frozen,
          debugPanelPaused: this.debugPanelPaused,
          loading: this.isLoading,
          loadingProgress: Number((this.loadingState?.progress ?? 1).toFixed(2)),
          tier1Ready: !this.isLoading && this.tier1Ready,
          modelsReady:
            !this.isLoading &&
            this.catalog.areModelsReady() &&
            this.pendingModelUpgrades.length === 0,
          loadedModels: this.catalog.getLoadedModelCount(),
          totalModels: this.catalog.getTotalModelCount(),
          activeLights: this.getActiveSceneLightCount(),
          drawCalls: this.getDrawCallCount(),
          activeTriangles: this.getActiveTriangleCount(),
          decodedTextureBytes: this.getDecodedTextureBytes(),
          decodedTextureMB: Number((this.getDecodedTextureBytes() / (1024 * 1024)).toFixed(2)),
          lastFrameWorkMs: Number(this.lastFrameWorkMs.toFixed(3)),
          lastUpdateWorkMs: Number(this.lastUpdateWorkMs.toFixed(3)),
          lastMainThreadWorkMs: Number(this.lastMainThreadWorkMs.toFixed(3)),
          webglRenderer: this.webglRenderer,
          coldLoadMs: this.coldLoadMs,
          blastLightIntensity: Number((this.getFxPointLight()?.intensity ?? 0).toFixed(2)),
          pointerLocked: this.isPointerLocked(),
          inputMode: this.getActiveInputMode(),
          inVehicle: this.sim.player.inVehicle,
          blastGateOpen: this.sim.blastGateOpen,
          nestsDestroyed: snap.nestsDestroyed,
          activeHordeCount: snap.activeHordeCount,
          groundFireCount: this.sim.groundFirePatches.length,
          bossChargeLaneActive: this.sim.bossChargeLane.active,
          camera: this.getCamera(),
          player: {
            x: Number(this.sim.player.x.toFixed(2)),
            y: Number(this.sim.player.y.toFixed(2)),
            z: Number(this.sim.player.z.toFixed(2)),
            yaw: Number(this.sim.player.yaw.toFixed(3)),
            pitch: Number(this.sim.player.pitch.toFixed(3)),
            hp: snap.hp,
            activeWeapon: this.sim.player.activeWeapon,
            equippedMelee: this.sim.player.equippedMelee,
            equippedThrowable: this.sim.player.equippedThrowable,
            weaponSwapFrom: this.sim.player.weaponSwapFrom,
            weaponSwapTimerSec: Number(this.sim.player.weaponSwapTimerSec.toFixed(3)),
            grenadeThrowTimerSec: Number(this.sim.player.grenadeThrowTimerSec.toFixed(3)),
            skillCastTimerSec: Number((this.sim.player.skillCastTimerSec ?? 0).toFixed(3)),
            adsBlend: Number(this.sim.player.adsBlend.toFixed(3)),
            aimTargetDistanceM: Math.round(this.sim.player.aimTargetDistanceM),
            crouching: this.sim.player.crouching,
            dodgeSec: Number(this.sim.player.dodgeSec.toFixed(3)),
            carryingFuelCanId: this.sim.player.carryingFuelCanId,
            snaredByEnemyId: this.sim.player.snaredByEnemyId,
            meleeSwingIndex: this.sim.player.meleeSwingIndex ?? 0,
            meleeHitstopSec: Number((this.sim.player.meleeHitstopSec ?? 0).toFixed(3)),
            meleeStamina: Number(this.sim.player.meleeStamina.toFixed(2)),
            maxMeleeStamina: this.sim.player.maxMeleeStamina,
            mag: snap.mag,
            reserve: snap.reserve,
            grenades: this.sim.player.grenades,
            sprinting: this.sim.player.sprinting,
            reloading: this.sim.player.reloadingSec > 0,
            shotgunReloadPhase: this.sim.player.shotgunReloadPhase,
            recoilKick: Number(this.sim.player.recoilKick.toFixed(3)),
            hearts: this.sim.player.hearts,
            maxHearts: this.sim.player.maxHearts,
            downed: this.sim.player.downed,
            medkits: this.sim.player.medkits,
            hasSludgeSeed: this.sim.player.hasSludgeSeed,
          },
          hearts: this.sim.player.hearts,
          medkits: this.sim.player.medkits,
          downed: this.sim.player.downed,
          hasSludgeSeed: this.sim.player.hasSludgeSeed,
          activePing: this.sim.activePing
            ? {
                kind: this.sim.activePing.kind,
                label: this.sim.activePing.label,
                x: Number(this.sim.activePing.x.toFixed(2)),
                y: Number(this.sim.activePing.y.toFixed(2)),
                z: Number(this.sim.activePing.z.toFixed(2)),
              }
            : null,
          squadmates: this.sim.squadmates.map((mate) => ({
            index: mate.index,
            classId: mate.classId,
            mercName: mate.mercName,
            hp: Math.max(0, Math.ceil(mate.hp)),
            maxHp: mate.maxHp,
            downed: mate.downed,
            order: mate.order,
            spareParts: mate.spareParts,
            medkits: mate.medkits,
            skillReady: mate.skillReady,
            x: Number(mate.x.toFixed(2)),
            z: Number(mate.z.toFixed(2)),
          })),
          vehicle: {
            kind: this.sim.vehicle.kind,
            cameraMode: this.sim.vehicleCameraMode,
            x: Number(this.sim.vehicle.x.toFixed(2)),
            y: Number(this.sim.vehicle.y.toFixed(2)),
            z: Number(this.sim.vehicle.z.toFixed(2)),
            yaw: Number(this.sim.vehicle.yaw.toFixed(3)),
            armor: snap.vehicleArmor,
            fuel: snap.vehicleFuel,
            inMud: this.sim.vehicle.inMud,
            winchActive: this.sim.vehicle.winchActive,
            clingerCount: this.sim.vehicle.clingerCount,
            healAuraSec: Number(this.sim.vehicle.healAuraSec.toFixed(2)),
            wrecked: this.sim.vehicle.wrecked,
            steerAngle: Number(this.sim.vehicle.steerAngle.toFixed(3)),
            wheelSpin: Number(this.sim.vehicle.wheelSpin.toFixed(3)),
            wheelSlip: Number(this.sim.vehicle.wheelSlip.toFixed(3)),
            hornCooldownSec: Number(this.sim.vehicle.hornCooldownSec.toFixed(2)),
          },
          bossVisible: snap.bossVisible,
          boss: bossEntity
            ? {
                alive: bossEntity.alive,
                hp: Math.max(0, Math.ceil(bossEntity.hp)),
                maxHp: bossEntity.maxHp,
                x: Number(bossEntity.x.toFixed(2)),
                y: Number(bossEntity.y.toFixed(2)),
                z: Number(bossEntity.z.toFixed(2)),
                attackKind: bossEntity.bossAttackKind,
                telegraph: snap.bossTelegraph,
              }
            : null,
          score: snap.score,
          rank: snap.rank,
        };
      },
    };
  }

  private getDrawCallCount(): number {
    if (this.disposed) {
      return 0;
    }
    const current = this.sceneInstrumentation.drawCallsCounter.current;
    if (Number.isFinite(current) && current > 0) {
      return current;
    }
    const engineDrawCalls = Reflect.get(this.scene.getEngine(), "_drawCalls") as
      { readonly current?: number } | undefined;
    const fallback = engineDrawCalls?.current ?? 0;
    return Number.isFinite(fallback) && fallback >= 0 ? fallback : 0;
  }

  private getActiveTriangleCount(): number {
    if (this.disposed || this.scene.isDisposed) {
      return 0;
    }
    const indices = this.scene.getActiveIndices();
    return Number.isFinite(indices) && indices > 0 ? Math.round(indices / 3) : 0;
  }

  private getActiveSceneLightCount(): number {
    if (this.disposed || this.scene.isDisposed) {
      return 0;
    }
    let active = 0;
    const lights = this.scene.lights;
    for (let i = 0; i < lights.length; i += 1) {
      if (lights[i]?.isEnabled()) {
        active += 1;
      }
    }
    return active;
  }

  /** Estimated GPU texture memory: every texture the engine holds, at its real compressed size. */
  private getDecodedTextureBytes(): number {
    if (this.disposed || this.scene.isDisposed) {
      return 0;
    }
    let totalBytes = 0;
    const textures = this.scene.getEngine().getLoadedTexturesCache();
    for (let i = 0; i < textures.length; i += 1) {
      const tex = textures[i];
      if (tex) {
        totalBytes += estimateTextureBytes(tex);
      }
    }
    return totalBytes;
  }

  private buildPerfSamplesArray(): SludgePerfSample[] {
    const count = this.perfSampleCount;
    if (count <= 0) {
      return [];
    }
    const start =
      count < PERF_SAMPLE_RING_CAPACITY ? 0 : this.perfSampleCursor % PERF_SAMPLE_RING_CAPACITY;
    const out: SludgePerfSample[] = [];
    for (let i = 0; i < count; i += 1) {
      const idx = (start + i) % PERF_SAMPLE_RING_CAPACITY;
      out.push({
        rafDeltaMs: Number((this.perfRafDeltaBuf[idx] ?? 0).toFixed(3)),
        mainThreadMs: Number((this.perfMainThreadBuf[idx] ?? 0).toFixed(3)),
        renderWorkMs: Number((this.perfRenderWorkBuf[idx] ?? 0).toFixed(3)),
        updateWorkMs: Number((this.perfUpdateWorkBuf[idx] ?? 0).toFixed(3)),
        drawCalls: this.perfDrawCallsBuf[idx] ?? 0,
        activeTriangles: this.perfTrianglesBuf[idx] ?? 0,
        activeLights: this.perfLightsBuf[idx] ?? 0,
      });
    }
    return out;
  }

  private buildPerfSampleReport(): SludgePerfSampleReport {
    const samples = this.buildPerfSamplesArray();
    const rafValues: number[] = [];
    const mainValues: number[] = [];
    const renderValues: number[] = [];
    const drawCallValues: number[] = [];
    const triValues: number[] = [];
    let framesOver33Ms = 0;
    let activeLightsMax = 0;
    for (let i = 0; i < samples.length; i += 1) {
      const s = samples[i];
      if (!s) continue;
      if (s.rafDeltaMs > 0) {
        rafValues.push(s.rafDeltaMs);
        if (s.rafDeltaMs > 33) {
          framesOver33Ms += 1;
        }
      }
      mainValues.push(s.mainThreadMs);
      renderValues.push(s.renderWorkMs);
      drawCallValues.push(s.drawCalls);
      triValues.push(s.activeTriangles);
      if (s.activeLights > activeLightsMax) {
        activeLightsMax = s.activeLights;
      }
    }
    const decodedTextureBytes = this.getDecodedTextureBytes();
    return {
      sampling: this.perfSamplingActive,
      count: samples.length,
      capacity: PERF_SAMPLE_RING_CAPACITY,
      framesOver33Ms,
      rafDeltaMs: computePercentiles(rafValues),
      mainThreadMs: computePercentiles(mainValues),
      renderWorkMs: computePercentiles(renderValues),
      drawCalls: computePercentiles(drawCallValues),
      activeTriangles: computePercentiles(triValues),
      activeLightsMax,
      decodedTextureBytes,
      decodedTextureMB: Number((decodedTextureBytes / (1024 * 1024)).toFixed(2)),
      webglRenderer: this.webglRenderer,
      coldLoadMs: this.coldLoadMs,
      samples,
    };
  }

  private startPerfRafProbe(): void {
    this.stopPerfRafProbe();
    if (typeof requestAnimationFrame !== "function") {
      return;
    }
    const onRafTick = (rafTimestampMs: number): void => {
      if (!this.perfSamplingActive || this.disposed) {
        this.perfRafProbeId = null;
        return;
      }
      if (Number.isFinite(rafTimestampMs) && rafTimestampMs > 0) {
        if (this.lastRafTimestampMs > 0) {
          this.latestRafTimestampDeltaMs = Math.max(0, rafTimestampMs - this.lastRafTimestampMs);
          this.hasRafTimestampDelta = true;
        }
        this.lastRafTimestampMs = rafTimestampMs;
      }
      this.perfRafProbeId = requestAnimationFrame(onRafTick);
    };
    this.perfRafProbeId = requestAnimationFrame(onRafTick);
  }

  private stopPerfRafProbe(): void {
    if (this.perfRafProbeId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.perfRafProbeId);
    }
    this.perfRafProbeId = null;
    this.lastRafTimestampMs = 0;
    this.latestRafTimestampDeltaMs = 0;
    this.hasRafTimestampDelta = false;
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.perfSamplingActive = false;
    this.stopPerfRafProbe();
    if (this.beforeRenderObserver) {
      this.scene.onBeforeRenderObservable.remove(this.beforeRenderObserver);
      this.beforeRenderObserver = null;
    }
    if (this.afterRenderObserver) {
      this.scene.onAfterRenderObservable.remove(this.afterRenderObserver);
      this.afterRenderObserver = null;
    }
    if (typeof window !== "undefined") {
      try {
        Reflect.deleteProperty(window, "__SLUDGE_PERF_SAMPLES__");
      } catch {
        // Ignore non-configurable window environments in tests
      }
    }
    this.frameYielder.cancel();
    if (this.tier1StreamHandle) {
      this.tier1StreamHandle.cancel();
      this.tier1StreamHandle = null;
    }
    if (this.tier2StreamHandle) {
      this.tier2StreamHandle.cancel();
      this.tier2StreamHandle = null;
    }
    this.pendingModelUpgrades.length = 0;
    this.pendingModelUpgradeSet.clear();
    this.restoreLoadingRenderMute();
    this.isLoading = false;
    this.loadingState = null;
    this.debugPanelPaused = false;
    this.isPaused = false;
    this.frozen = false;
    this.shaderWarmupPass = 0;
    this.staticVisualsSynced = false;
    this.shadowMapsPaused = false;
    this.savedShadowRefreshRates.clear();
    this.lastAudioSynced = false;
    this.cachedFxPointLight = null;
    this.debugAdsOverride = null;
    this.resetBlastFlashState();

    if (typeof this.canvas.removeEventListener === "function") {
      this.canvas.removeEventListener("pointerdown", this.handleCanvasPointerDown);
    }
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("pointerlockchange", this.handlePointerLockChange);
      document.removeEventListener("pointerlockerror", this.handlePointerLockError);
      document.removeEventListener("mousemove", this.handleDocumentMouseMove);
    }

    this.releasePointerLock();
    this.context.input.setMouseRightAsTriggerLeft?.(true);
    this.container.style.cursor = "default";
    this.context.debug?.unregister(GAME_ID);

    if (this.scopePeripheralBlurPostProcess) {
      if (this.scopePeripheralBlurAttached) {
        this.camera.detachPostProcess(this.scopePeripheralBlurPostProcess);
        this.scopePeripheralBlurAttached = false;
      }
      this.scopePeripheralBlurPostProcess.dispose();
      this.scopePeripheralBlurPostProcess = null;
    }
    this.scene.setRenderingOrder(0, null, null, null);
    this.audio.dispose();
    this.barracksArt.dispose();
    this.hud.dispose();
    this.viewmodelRenderer.dispose();
    this.entitiesRenderer.dispose();
    this.worldRenderer.dispose();
    this.catalog.dispose();
    this.sceneInstrumentation.dispose();
    this.camera.dispose();
  }
}
