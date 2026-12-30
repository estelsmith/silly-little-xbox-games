import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { SceneInstrumentation } from "@babylonjs/core/Instrumentation/sceneInstrumentation";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Viewport } from "@babylonjs/core/Maths/math.viewport";
import type { Scene } from "@babylonjs/core/scene";
import type { GameDebugHandle } from "../../shared/debug.ts";
import type { InputSnapshot } from "../../shared/input.ts";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import type { StorageLike } from "../../shared/storage.ts";
import type { CustomGameContext } from "../../shared/types.ts";
import { PrimalAudioEngine } from "./audio.ts";
import {
  ALL_DINO_SPECIES,
  ALL_PLAYER_STATS,
  ALL_RESOURCE_IDS,
  BLUEPRINT_SPECS,
  CRAFT_RECIPES,
  DINO_SPECIES_SPECS,
  GAME_ID,
  GAME_TITLE,
  HOTBAR_SLOT_COUNT,
  OBELISK_POS,
  PLAYER_EYE_HEIGHT,
  PLAYER_SPAWN,
  REX_CLEARING_POS,
  WATER_Y,
} from "./constants.ts";
import { PrimalEntities3D } from "./entities3d.ts";
import { PrimalHud, type PrimalLoadingState } from "./hud.ts";
import {
  getCodexGridColumns,
  getContainerCenterActions,
  stepCodexGridSelection,
  type ContainerFocusColumn,
} from "./hudCodex.ts";
import { PrimalModelCatalog, TIER1_STARTUP_MODEL_IDS } from "./modelCatalog.ts";
import { ARTIFACT_CAVE_GEOM, PrimalSimulation } from "./simulation.ts";
import type {
  CameraViewMode,
  CodexTab,
  ContextPromptSnapshot,
  CraftRecipeId,
  DinoSpeciesId,
  DinoStance,
  DinoStatKey,
  HudActions,
  InputMode,
  PlayerStatKey,
  PrimalModelId,
  PrimalSnapshot,
  PromptAction,
  ResourceId,
  SimEvent,
  SimInputFrame,
  StructureKind,
  StructureTier,
  ToolTierId,
  WeatherKind,
  WhistleWheelOption,
} from "./types.ts";
import { PrimalWorldBuilder } from "./worldBuilder.ts";
import {
  ARTIFACT_CAVE_SPEC,
  FIELD_JOURNALS,
  SUPPLY_BEACON_PADS,
  getResourceColliderRadius,
  sampleTerrainHeight,
} from "./worldData.ts";

const FIXED_STEP_SECONDS = 1 / 60;
const BASE_CAMERA_FOV = 0.94;
const AIM_CAMERA_FOV = 0.72;
const MOUNTED_CAMERA_FOV = 1.02;
const FLIGHT_CAMERA_FOV = 1.06;
const SHADER_WARMUP_FOV = 1.45;
const CROUCH_EYE_HEIGHT = 1.1;
const THIRD_PERSON_CAMERA_DIST = 4.2;
const THIRD_PERSON_SHOULDER_OFFSET = 0.42;
const MOUSE_LOOK_SENSITIVITY = 0.0024;
const STICK_YAW_SPEED = 2.35;
const STICK_PITCH_SPEED = 1.65;
const WHISTLE_HOLD_THRESHOLD_SEC = 0.28;
const DEEP_WATER_MIN_DEPTH = 0.85;
const CODEX_TABS: readonly CodexTab[] = ["craft", "blueprints", "dinos", "island"];
const CODEX_TABS_WITH_CONTAINER: readonly CodexTab[] = [
  "craft",
  "blueprints",
  "dinos",
  "island",
  "container",
];
const CONTAINER_COLUMNS_3: readonly ContainerFocusColumn[] = ["player", "center", "container"];
const CONTAINER_COLUMNS_2: readonly ContainerFocusColumn[] = ["player", "container"];
const DINO_STANCE_CYCLE: readonly DinoStance[] = ["passive", "neutral", "aggressive"];
const WHISTLE_WHEEL_OPTIONS: readonly WhistleWheelOption[] = [
  "follow",
  "stay",
  "attack-target",
  "move-to",
  "stance-passive",
  "stance-neutral",
  "stance-aggressive",
];

const VALID_SPECIES: readonly DinoSpeciesId[] = ALL_DINO_SPECIES;

const STRUCTURE_TO_MODEL_ID: Readonly<Partial<Record<StructureKind, PrimalModelId>>> = {
  campfire: "campfire",
  "thatch-hut": "thatch-hut",
  "wood-shelter": "wood-shelter",
  "storage-box": "storage-box",
  "mortar-pestle": "mortar-pestle",
  "refining-forge": "refining-forge",
  smithy: "smithy",
};

const TOOL_TO_MODEL_IDS: Readonly<Partial<Record<ToolTierId, readonly PrimalModelId[]>>> = {
  "stone-pick": ["stone-pick"],
  "metal-pick": ["metal-pick"],
  "stone-hatchet": ["stone-hatchet"],
  "metal-hatchet": ["metal-hatchet"],
  "wooden-spear": ["wooden-spear"],
  "wooden-club": ["wooden-club"],
  slingshot: ["slingshot"],
  "tranq-bow": ["tranq-bow"],
  torch: ["torch-item"],
  bola: ["bola-item"],
  pike: ["metal-pike"],
  crossbow: ["crossbow"],
  food: ["cooked-meat", "berry-handful"],
};

function computeTier1StartupModelIds(
  snap: PrimalSnapshot,
  activeTool: ToolTierId,
): PrimalModelId[] {
  const ids: PrimalModelId[] = [...TIER1_STARTUP_MODEL_IDS];
  const seen = new Set<PrimalModelId>(ids);
  const add = (id: PrimalModelId | undefined): void => {
    if (id && !seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  };
  for (const st of snap.structures) {
    add(STRUCTURE_TO_MODEL_ID[st.kind]);
  }
  const toolModels = TOOL_TO_MODEL_IDS[activeTool];
  if (toolModels) {
    for (const mid of toolModels) {
      add(mid);
    }
  }
  if (snap.player.cameraView === "third-person" || snap.player.mountedDinoId !== null) {
    add("survivor");
  }
  return ids;
}

interface TeleportPreset {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
}

const TELEPORT_PRESETS: Readonly<Record<string, TeleportPreset>> = {
  beach: { x: PLAYER_SPAWN.x, z: PLAYER_SPAWN.z, yaw: 0, pitch: 0.02 },
  "south-beach": { x: PLAYER_SPAWN.x, z: PLAYER_SPAWN.z, yaw: 0, pitch: 0.02 },
  ocean: { x: 0, z: -92, yaw: Math.PI, pitch: -0.2 },
  river: { x: 0, z: -18, yaw: 0, pitch: 0.02 },
  jungle: { x: -4, z: -4, yaw: 0.12, pitch: 0.04 },
  highlands: { x: 0, z: 16, yaw: 0, pitch: 0.06 },
  "highland-metal": { x: 18, z: 32, yaw: 0.35, pitch: 0.04 },
  cave: {
    x: ARTIFACT_CAVE_SPEC.entranceX + 3,
    z: ARTIFACT_CAVE_SPEC.entranceZ - 3,
    yaw: -0.78,
    pitch: 0.02,
  },
  rex: { x: REX_CLEARING_POS.x, z: REX_CLEARING_POS.z - 14, yaw: 0, pitch: 0.08 },
  obelisk: { x: OBELISK_POS.x, z: OBELISK_POS.z - 11, yaw: 0, pitch: 0.14 },
  "beacon-1": {
    x: (SUPPLY_BEACON_PADS[0]?.x ?? 34) - 6,
    z: (SUPPLY_BEACON_PADS[0]?.z ?? -16) - 4,
    yaw: 0.95,
    pitch: 0.05,
  },
};

const SCRATCH_TITLE_TARGET = new Vector3(0.2, 6.8, 12);
const SCRATCH_CHASE_TARGET = new Vector3();
const SCRATCH_CAMERA_POS = new Vector3();
const SCRATCH_HIT_WORLD = new Vector3();
const SCRATCH_HIT_SCREEN = new Vector3();
const SCRATCH_VIEWPORT = new Viewport(0, 0, 1280, 720);
const IDENTITY_MATRIX = Matrix.Identity();

// ============================================================================
// Camera clearance: keeps chase and eye cameras out of everything solid
// ============================================================================

/** Gap kept between the camera and a solid; covers the near plane at every FOV. */
const CAMERA_HARD_PAD_M = 0.28;
/** Wider feeler that starts easing the boom in before the hard gap is reached. */
const CAMERA_SOFT_PAD_M = 0.6;
/** Changes of the boom up to this ratio are applied at once; larger ones ease in over ~0.1 s. */
const CAMERA_INSTANT_RATIO_STEP = 0.1;
const CAMERA_PULL_IN_RATE = 24;
const CAMERA_SOFT_IN_RATE = 9;
const CAMERA_RELEASE_RATE = 3.5;
const CAMERA_TERRAIN_SAMPLES = 8;
const CAMERA_MAX_LIFT_M = 6;
const EYE_CLEARANCE_MAX_PUSH_M = 1.6;

const WALL_HALF_WIDTH = 1.6;
const WALL_HALF_THICKNESS = 0.11;
const WALL_HEIGHT = 2.91;
const DOOR_PIER_OFFSET = 1.1;
const DOOR_PIER_HALF_WIDTH = 0.5;
const DOOR_HEADER_Y = 2.14;
const OBELISK_CAMERA_RADIUS = 3.3;
const OBELISK_CAMERA_HEIGHT = 24;
const BEACON_CAMERA_RADIUS = 0.75;
const BOSS_BODY_SCALE = 1.18;

interface DinoBodyShape {
  readonly halfWidth: number;
  readonly halfLength: number;
  readonly height: number;
  /** Height of the belly as a share of the total: long-legged hunters leave room underneath. */
  readonly belly: number;
}

/** Visual bounds of the compiled dinosaur models (metres, before the boss scale). */
const DINO_BODY_SHAPES: Readonly<Record<DinoSpeciesId, DinoBodyShape>> = {
  dodo: { halfWidth: 0.25, halfLength: 0.49, height: 0.92, belly: 0.2 },
  dilophosaur: { halfWidth: 0.4, halfLength: 1.38, height: 1.38, belly: 0.35 },
  parasaur: { halfWidth: 0.57, halfLength: 2.58, height: 2.35, belly: 0.3 },
  trike: { halfWidth: 0.79, halfLength: 2.89, height: 2.65, belly: 0.2 },
  raptor: { halfWidth: 0.51, halfLength: 2.28, height: 1.85, belly: 0.35 },
  trex: { halfWidth: 1.7, halfLength: 6.36, height: 4.8, belly: 0.4 },
  pteranodon: { halfWidth: 0.9, halfLength: 1.44, height: 1.45, belly: 0.2 },
  stego: { halfWidth: 1.3, halfLength: 2.67, height: 2.85, belly: 0.2 },
  anky: { halfWidth: 0.85, halfLength: 2.37, height: 1.75, belly: 0.12 },
  carno: { halfWidth: 0.99, halfLength: 3.62, height: 3.15, belly: 0.4 },
  megalodon: { halfWidth: 1.23, halfLength: 2.73, height: 2.1, belly: 0.05 },
};

/** Basalt walls of the artifact cave as x, z, radius triples. */
const CAVE_WALL_CIRCLES = Float32Array.from(
  ARTIFACT_CAVE_GEOM.colliders.flatMap((wall) => [wall.x, wall.z, wall.radius]),
);
const CAVE_CULL_RANGE_M = 32;

/**
 * Allocation-free solver shared by every camera. In segment mode it reports how far a boom may
 * extend (`hardRatio`, `softRatio`, both 0..1). In point mode it reports how far a camera that ended
 * up inside a solid has to rise (`lift`) or step sideways (`pushX`, `pushZ`) to leave it.
 */
class CameraClearanceSolver {
  public hardRatio = 1;
  public softRatio = 1;
  public lift = 0;
  public pushX = 0;
  public pushZ = 0;

  private pointMode = false;
  private pushDepth = 0;
  private startX = 0;
  private startY = 0;
  private startZ = 0;
  private deltaX = 0;
  private deltaY = 0;
  private deltaZ = 0;
  private enterT = 0;
  private exitT = 1;

  public beginSegment(
    startX: number,
    startY: number,
    startZ: number,
    endX: number,
    endY: number,
    endZ: number,
  ): void {
    this.pointMode = false;
    this.hardRatio = 1;
    this.softRatio = 1;
    this.startX = startX;
    this.startY = startY;
    this.startZ = startZ;
    this.deltaX = endX - startX;
    this.deltaY = endY - startY;
    this.deltaZ = endZ - startZ;
  }

  public beginPoint(x: number, y: number, z: number): void {
    this.pointMode = true;
    this.lift = 0;
    this.pushX = 0;
    this.pushZ = 0;
    this.pushDepth = 0;
    this.startX = x;
    this.startY = y;
    this.startZ = z;
  }

  /** Marches the terrain under the boom so a cliff edge or ridge pulls the camera in. */
  public addTerrain(): void {
    let prevClearance = Number.NaN;
    for (let i = 1; i <= CAMERA_TERRAIN_SAMPLES; i += 1) {
      const t = i / CAMERA_TERRAIN_SAMPLES;
      const clearance =
        this.startY +
        this.deltaY * t -
        sampleTerrainHeight(this.startX + this.deltaX * t, this.startZ + this.deltaZ * t) -
        CAMERA_HARD_PAD_M;
      if (clearance < 0) {
        const span = prevClearance - clearance;
        const hitT = Number.isNaN(prevClearance)
          ? 0
          : (i - 1 + (span > 1e-4 ? prevClearance / span : 0)) / CAMERA_TERRAIN_SAMPLES;
        this.applyHit(hitT, hitT);
        return;
      }
      prevClearance = clearance;
    }
  }

  /**
   * Upright box rotated by `yaw`. `alongOffset` shifts it along its own forward axis. A `hollow` box
   * (hut, shelter) keeps a camera that starts inside it inside.
   */
  public addBox(
    x: number,
    z: number,
    yaw: number,
    halfX: number,
    halfZ: number,
    minY: number,
    maxY: number,
    alongOffset = 0,
    sideOffset = 0,
    hollow = false,
  ): void {
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const relX = this.startX - x;
    const relZ = this.startZ - z;
    const localX = relX * cos - relZ * sin - sideOffset;
    const localZ = relX * sin + relZ * cos - alongOffset;

    if (this.pointMode) {
      // Shells and thin panels are passed in a frame or two; rising over them would only bob.
      if (!hollow && halfZ > 0.2 && maxY - minY > 0.5) {
        this.addPointInBox(localX, localZ, sin, cos, halfX, halfZ, minY, maxY);
      }
      return;
    }

    const dirX = this.deltaX * cos - this.deltaZ * sin;
    const dirZ = this.deltaX * sin + this.deltaZ * cos;
    const gapX = Math.max(0, Math.abs(localX) - halfX);
    const gapZ = Math.max(0, Math.abs(localZ) - halfZ);
    const gapY = Math.max(0, minY - this.startY, this.startY - maxY);
    const startGap = Math.sqrt(gapX * gapX + gapY * gapY + gapZ * gapZ);

    if (startGap <= 0 && hollow) {
      const innerX = Math.max(0.2, halfX - CAMERA_HARD_PAD_M);
      const innerZ = Math.max(0.2, halfZ - CAMERA_HARD_PAD_M);
      if (this.clip(localX, localZ, dirX, dirZ, innerX, innerZ, minY - 2, maxY)) {
        const exit = clamp01(this.exitT);
        this.applyHit(exit, exit);
      }
      return;
    }

    if (startGap < CAMERA_HARD_PAD_M) {
      // The survivor leans against it: only block a boom that passes through to the other side.
      const crosses =
        this.clip(localX, localZ, dirX, dirZ, halfX, halfZ, minY, maxY) && this.enterT > 0;
      if (crosses) {
        const hit = Math.max(0, this.enterT - 0.05);
        this.applyHit(hit, hit);
      }
      return;
    }

    if (
      this.clip(
        localX,
        localZ,
        dirX,
        dirZ,
        halfX + CAMERA_HARD_PAD_M,
        halfZ + CAMERA_HARD_PAD_M,
        minY - CAMERA_HARD_PAD_M,
        maxY + CAMERA_HARD_PAD_M,
      )
    ) {
      this.applyHit(this.enterT, this.enterT);
    }
    const softPad = Math.min(CAMERA_SOFT_PAD_M, startGap * 0.9);
    if (
      softPad > CAMERA_HARD_PAD_M &&
      this.clip(
        localX,
        localZ,
        dirX,
        dirZ,
        halfX + softPad,
        halfZ + softPad,
        minY - softPad,
        maxY + softPad,
      )
    ) {
      this.applyHit(1, this.enterT);
    }
  }

  /** Round solids are boxed around the boom direction, which is exact for a single ray. */
  public addPillar(x: number, z: number, radius: number, minY: number, maxY: number): void {
    const relX = this.startX - x;
    const relZ = this.startZ - z;
    if (this.pointMode) {
      this.addBox(x, z, Math.atan2(relX, relZ), radius, radius, minY, maxY);
      return;
    }
    const lengthSq = this.deltaX * this.deltaX + this.deltaZ * this.deltaZ;
    if (lengthSq < 1e-6) {
      return;
    }
    // Closest approach of the boom line decides the chord length through the circle.
    const cross = (relX * this.deltaZ - relZ * this.deltaX) / Math.sqrt(lengthSq);
    const softRadius = radius + CAMERA_SOFT_PAD_M;
    if (Math.abs(cross) >= softRadius) {
      return;
    }
    const middleT = -(relX * this.deltaX + relZ * this.deltaZ) / lengthSq;
    const length = Math.sqrt(lengthSq);
    const softEnter = middleT - Math.sqrt(softRadius * softRadius - cross * cross) / length;
    const hardRadius = radius + CAMERA_HARD_PAD_M;
    const hardEnter =
      Math.abs(cross) < hardRadius
        ? middleT - Math.sqrt(hardRadius * hardRadius - cross * cross) / length
        : 2;
    this.applyPillarHit(hardEnter, minY, maxY, true);
    this.applyPillarHit(softEnter, minY, maxY, false);
  }

  private applyPillarHit(t: number, minY: number, maxY: number, hard: boolean): void {
    if (t <= 0 || t >= 1) {
      return;
    }
    const y = this.startY + this.deltaY * t;
    if (y < minY - CAMERA_HARD_PAD_M || y > maxY + CAMERA_HARD_PAD_M) {
      return;
    }
    this.applyHit(hard ? t : 1, t);
  }

  private applyHit(hard: number, soft: number): void {
    if (hard < this.hardRatio) this.hardRatio = Math.max(0, hard);
    if (soft < this.softRatio) this.softRatio = Math.max(0, soft);
  }

  private addPointInBox(
    localX: number,
    localZ: number,
    sin: number,
    cos: number,
    halfX: number,
    halfZ: number,
    minY: number,
    maxY: number,
  ): void {
    const depthX = halfX + CAMERA_HARD_PAD_M - Math.abs(localX);
    const depthZ = halfZ + CAMERA_HARD_PAD_M - Math.abs(localZ);
    if (
      depthX <= 0 ||
      depthZ <= 0 ||
      this.startY <= minY - CAMERA_HARD_PAD_M ||
      this.startY >= maxY + CAMERA_HARD_PAD_M
    ) {
      return;
    }
    // Weighted by how deep the camera sits, so leaving a body never ends in a step.
    const aboveBelly = this.startY - (minY - CAMERA_HARD_PAD_M);
    const inside = clamp01(Math.min(depthX, depthZ, aboveBelly) / CAMERA_HARD_PAD_M);
    this.lift = Math.max(this.lift, (maxY + CAMERA_HARD_PAD_M - this.startY) * inside);
    const depth = Math.min(depthX, depthZ);
    if (depth > this.pushDepth) {
      this.pushDepth = depth;
      const alongX = depthX <= depthZ;
      const outX = alongX ? (localX < 0 ? -depthX : depthX) : 0;
      const outZ = alongX ? 0 : localZ < 0 ? -depthZ : depthZ;
      this.pushX = outX * cos + outZ * sin;
      this.pushZ = -outX * sin + outZ * cos;
    }
  }

  /** Slab test in the box frame; leaves the entry and exit in `enterT` / `exitT`. */
  private clip(
    localX: number,
    localZ: number,
    dirX: number,
    dirZ: number,
    halfX: number,
    halfZ: number,
    minY: number,
    maxY: number,
  ): boolean {
    this.enterT = 0;
    this.exitT = 1;
    return (
      this.clipAxis(localX, dirX, -halfX, halfX) &&
      this.clipAxis(localZ, dirZ, -halfZ, halfZ) &&
      this.clipAxis(this.startY, this.deltaY, minY, maxY)
    );
  }

  private clipAxis(origin: number, dir: number, min: number, max: number): boolean {
    if (Math.abs(dir) < 1e-6) {
      return origin >= min && origin <= max;
    }
    const a = (min - origin) / dir;
    const b = (max - origin) / dir;
    this.enterT = Math.max(this.enterT, Math.min(a, b));
    this.exitT = Math.min(this.exitT, Math.max(a, b));
    return this.enterT <= this.exitT;
  }
}

/** Frame-rate independent easing factor for an exponential approach. */
function easeFactor(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

interface MutableAudioEnvScratch {
  beachWeight: number;
  jungleWeight: number;
  highlandWeight: number;
  isNight: boolean;
  campfireDistance: number;
  obeliskDistance: number;
  active: boolean;
  weather: WeatherKind;
  underwater: boolean;
  torchHeld: boolean;
  hpRatio: number;
  dt: number;
}

interface LocatedEvent {
  readonly dinoId?: string;
  readonly worldX?: number;
  readonly worldZ?: number;
}

interface MutableSpatialAudioScratch {
  pan: number;
  gainScale: number;
}

const SPATIAL_ATTENUATION_NEAR_M = 8;
const SPATIAL_ATTENUATION_SLOPE = 0.085;
/** Beyond the fade range a sound is silent; there is no audible floor for distant fights. */
const SPATIAL_FADE_START_M = 42;
const SPATIAL_FADE_END_M = 85;

/** Camera shake and rumble are full inside `NEAR` and gone at `FAR`. */
const IMPACT_FALLOFF_NEAR_M = 6;
const IMPACT_FALLOFF_FAR_M = 35;
/** Footfalls stop being reported at 30 m, so they must be all but silent there. */
const FOOTFALL_FADE_START_M = 6;
const FOOTFALL_FADE_END_M = 31;

/** Second press of a destructive menu option: long enough to ignore one press seen twice. */
const CONFIRM_MIN_GAP_SECONDS = 0.3;
/** The death screen ignores confirm this long, so mashing in a fight never skips it. */
const DEATH_CONFIRM_LOCK_SECONDS = 0.8;
/** A Y / Q press shorter than this near a structure is a tap (mount, sedative), not a demolish. */
const DEMOLISH_TAP_MAX_SECONDS = 0.35;
const CONTAINER_SHORTCUT_RANGE_M = 5.2;

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function nowPerfMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function computeDistanceGainScale(dist: number): number {
  if (!Number.isFinite(dist) || dist <= SPATIAL_ATTENUATION_NEAR_M) {
    return 1;
  }
  const raw = 1 / (1 + (dist - SPATIAL_ATTENUATION_NEAR_M) * SPATIAL_ATTENUATION_SLOPE);
  const fade = clamp01((SPATIAL_FADE_END_M - dist) / (SPATIAL_FADE_END_M - SPATIAL_FADE_START_M));
  return raw * fade * fade * (3 - 2 * fade);
}

function computeImpactFalloff(dist: number): number {
  const t = clamp01((IMPACT_FALLOFF_FAR_M - dist) / (IMPACT_FALLOFF_FAR_M - IMPACT_FALLOFF_NEAR_M));
  return t * t;
}

function hasPromptAction(prompt: ContextPromptSnapshot, action: PromptAction): boolean {
  const hints = prompt.hints;
  if (!hints) {
    return false;
  }
  for (let i = 0; i < hints.length; i += 1) {
    if (hints[i]?.action === action) {
      return true;
    }
  }
  return false;
}

function isDemolishPrompt(prompt: ContextPromptSnapshot): boolean {
  return prompt.kind === "demolish-structure" || hasPromptAction(prompt, "demolish-hold");
}

function hasContainerNearPlayer(snap: PrimalSnapshot): boolean {
  for (let i = 0; i < snap.structures.length; i += 1) {
    const st = snap.structures[i];
    if (
      st?.hasContainer &&
      Math.hypot(st.x - snap.player.x, st.z - snap.player.z) <= CONTAINER_SHORTCUT_RANGE_M
    ) {
      return true;
    }
  }
  return false;
}

function isCodexTab(value: unknown): value is CodexTab {
  return (
    value === "craft" ||
    value === "blueprints" ||
    value === "dinos" ||
    value === "island" ||
    value === "container"
  );
}

function isDinoSpecies(value: unknown): value is DinoSpeciesId {
  return typeof value === "string" && (VALID_SPECIES as readonly string[]).includes(value);
}

function isWeatherKind(value: unknown): value is WeatherKind {
  return value === "clear" || value === "rain" || value === "fog";
}

function isCameraViewMode(value: unknown): value is CameraViewMode {
  return value === "first-person" || value === "third-person";
}

function isPlayerStatKey(value: unknown): value is PlayerStatKey {
  return (
    value === "health" ||
    value === "stamina" ||
    value === "oxygen" ||
    value === "weight" ||
    value === "melee"
  );
}

function isDinoStatKey(value: unknown): value is DinoStatKey {
  return value === "health" || value === "stamina" || value === "weight" || value === "melee";
}

function isDinoStance(value: unknown): value is DinoStance {
  return value === "passive" || value === "neutral" || value === "aggressive";
}

function isStructureKind(value: unknown): value is StructureKind {
  return (
    value === "campfire" ||
    value === "thatch-hut" ||
    value === "storage-box" ||
    value === "wood-shelter" ||
    value === "mortar-pestle" ||
    value === "refining-forge" ||
    value === "smithy" ||
    value === "foundation" ||
    value === "wall" ||
    value === "doorframe" ||
    value === "roof"
  );
}

function isStructureTier(value: unknown): value is StructureTier {
  return value === "thatch" || value === "wood" || value === "stone";
}

function isStructurePlacementRecipe(recipe: CraftRecipeId): boolean {
  return (
    recipe === "campfire" ||
    recipe === "thatch-hut" ||
    recipe === "storage-box" ||
    recipe === "wood-shelter" ||
    recipe === "mortar-pestle" ||
    recipe === "refining-forge" ||
    recipe === "smithy" ||
    recipe === "foundation" ||
    recipe === "wall" ||
    recipe === "doorframe" ||
    recipe === "roof"
  );
}

function isModularPlacementKind(kind: string | null): boolean {
  return kind === "foundation" || kind === "wall" || kind === "doorframe" || kind === "roof";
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
    // Ignore pointer lock errors in headless environments
  }
}

export interface CameraDebugState {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly fov: number;
}

export interface PrimalSceneControllerOptions {
  readonly scene: Scene;
  readonly canvas: HTMLCanvasElement;
  readonly container: HTMLElement;
  readonly context: CustomGameContext;
  readonly fittedWidth: number;
  readonly fittedHeight: number;
  readonly modelLoader?: ModelContainerLoader;
  readonly storage?: StorageLike | null;
  readonly startInMenu?: boolean;
  readonly progressiveLoading?: boolean;
  readonly yieldFrame?: () => Promise<void>;
  readonly mountStartMs?: number;
}

export class PrimalSceneController {
  public readonly camera: UniversalCamera;
  public readonly sim: PrimalSimulation;
  public readonly catalog: PrimalModelCatalog;
  public readonly worldBuilder: PrimalWorldBuilder;
  public readonly entities3d: PrimalEntities3D;
  public readonly audio: PrimalAudioEngine;
  public readonly hud: PrimalHud;

  private readonly scene: Scene;
  private readonly sceneInstrumentation: SceneInstrumentation;
  private readonly canvas: HTMLCanvasElement;
  private readonly container: HTMLElement;
  private readonly context: CustomGameContext;

  private frozen = false;
  private debugPanelPaused = false;
  private debugInputModeOverride: InputMode | null = null;
  private menuFocusIndex = 0;
  private codexStatFocusIndex = 0;
  private containerColumn: ContainerFocusColumn = "player";
  private containerRowIndex = 0;
  private lastActiveContainerId: string | null = null;
  private lastActiveTool: ToolTierId = "fists";
  private readonly containerItemsScratch: ResourceId[] = [];
  private lastMode: PrimalSnapshot["mode"] = "title";
  private lastWorldRevision: number;
  private lastCameraView: CameraViewMode = "first-person";
  private lastPointLightGen = -1;
  private lastSnapshot: PrimalSnapshot;

  // Pointer-lock, mouse-look, ADS draw, Whistle Wheel & transition-guard state
  private wasPointerLocked = false;
  private intentionalPointerUnlock = false;
  private pointerLockBlocked = false;
  private pointerLockAttempted = false;
  private interactLockUntilRelease = false;
  private aimingDownSights = false;
  private aimDrawProgress = 0;
  private bowDrawSoundPlayed = false;
  private whistleHoldTimer = 0;
  private whistleWheelOpenedByHold = false;
  private whistleSelectionMade = false;
  private whistleMoveStickReady = true;
  private recentPlayerAttackTimer = 0;
  // Two-step safeguard for New Game over a save and Restart (shared by pad, keyboard and mouse)
  private confirmArmed: "new-run" | "restart" | null = null;
  private confirmArmedSeconds = 0;
  private deathConfirmLockSeconds = 0;
  private deathConfirmNeedsRelease = false;
  // Y / Q press that began on a demolishable structure
  private demolishPressActive = false;
  private demolishPressSeconds = 0;
  private postTransitionGuardFrames = 0;
  private pendingMouseYaw = 0;
  private pendingMousePitch = 0;
  private viewportWidth: number;
  private viewportHeight: number;
  private returnedToLauncher = false;
  private disposed = false;

  // Progressive startup, shader warmup & cancellable frame-yield state
  private readonly mountStartMs: number;
  private readonly customYieldFrame: (() => Promise<void>) | undefined;
  private isLoading = false;
  private sceneBuilt = true;
  private loadingState: PrimalLoadingState | null = null;
  private coldLoadMs: number | null = null;
  private shaderWarmupPass: 0 | 1 | 2 = 0;
  private pendingTier2UpgradeIds: PrimalModelId[] = [];
  private tier2StreamFinalized = false;
  private pendingYieldRafId: number | null = null;
  private pendingYieldTimeoutId: ReturnType<typeof setTimeout> | null = null;
  private pendingYieldResolve: (() => void) | null = null;

  // Camera & visual animation state
  private elapsedSeconds = 0;
  private titleOrbitPhase = 0;
  private walkBobPhase = 0;
  private currentFov = BASE_CAMERA_FOV;
  private currentEyeHeight = PLAYER_EYE_HEIGHT;
  private shakeTime = 0;
  private shakeIntensity = 0;
  private chaseCamInitialized = false;
  private chaseCamX = 0;
  private chaseCamY = 0;
  private chaseCamZ = 0;
  private readonly cameraSolver = new CameraClearanceSolver();
  private boomRatio = 1;
  private cameraLift = 0;
  private trunkPushX = 0;
  private trunkPushZ = 0;
  private eyePushX = 0;
  private eyePushZ = 0;
  private prevPlayerX: number = PLAYER_SPAWN.x;
  private prevPlayerZ: number = PLAYER_SPAWN.z;

  // Zero-alloc scratch buffer for spatial audio environment loops (all loops + weather/underwater)
  private readonly envAudioScratch: MutableAudioEnvScratch = {
    beachWeight: 1,
    jungleWeight: 0,
    highlandWeight: 0,
    isNight: false,
    campfireDistance: Infinity,
    obeliskDistance: 134,
    active: false,
    weather: "clear",
    underwater: false,
    torchHeld: false,
    hpRatio: 1,
    dt: 0,
  };

  // Zero-alloc scratch buffer & bound resolver for per-event spatial stereo pan + distance attenuation
  private readonly spatialMixScratch: MutableSpatialAudioScratch = { pan: 0, gainScale: 1 };
  private eventX = 0;
  private eventZ = 0;
  private activeDispatchSnapshot: PrimalSnapshot | null = null;
  private readonly spatialResolver: (ev: SimEvent) => MutableSpatialAudioScratch | undefined;

  // Bound DOM listeners (detached in dispose())
  private readonly handleCanvasMouseDown: (event: MouseEvent) => void;
  private readonly handleCanvasClick: () => void;
  private readonly handleCanvasWheel: (event: WheelEvent) => void;
  private readonly handlePointerLockChange: () => void;
  private readonly handlePointerLockError: () => void;
  private readonly handleDocumentMouseMove: (event: MouseEvent) => void;

  constructor(options: PrimalSceneControllerOptions) {
    this.scene = options.scene;
    this.canvas = options.canvas;
    this.container = options.container;
    this.context = options.context;
    this.viewportWidth = options.fittedWidth;
    this.viewportHeight = options.fittedHeight;
    this.mountStartMs = options.mountStartMs ?? nowPerfMs();
    this.customYieldFrame = options.yieldFrame;

    // Lightweight GPU draw-call instrumentation (all timing captures explicitly disabled)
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

    // Bind right mouse button to triggerLeft (Aim / Throw / Dino Special) and restore on dispose
    this.context.input.setMouseRightAsTriggerLeft?.(true);

    // 1. UniversalCamera with Babylon default inputs removed so 100% flows via SharedInput
    const spawnY = sampleTerrainHeight(PLAYER_SPAWN.x, PLAYER_SPAWN.z);
    this.camera = new UniversalCamera(
      "primal-survival-camera",
      new Vector3(PLAYER_SPAWN.x, spawnY + PLAYER_EYE_HEIGHT, PLAYER_SPAWN.z),
      options.scene,
    );
    this.camera.inputs.clear();
    // Recompute upVector from (pitch, yaw, roll) every frame so decaying camera shakeRoll
    // while pitched up/down never leaves Babylon's cached upVector stuck tilted sideways.
    this.camera.updateUpVectorFromRotation = true;
    this.camera.minZ = 0.08;
    this.camera.maxZ = 480;
    this.camera.fov = BASE_CAMERA_FOV;
    options.scene.activeCamera = this.camera;

    // 2. Simulation, Audio, 3D Model Catalog, World Builder & Entities
    this.sim = new PrimalSimulation(options.storage);
    if (options.startInMenu === false) {
      this.sim.startNewRun();
    }
    const initSnap = this.sim.getSnapshot();
    this.lastSnapshot = initSnap;
    this.lastMode = initSnap.mode;
    this.lastWorldRevision = initSnap.worldRevision;
    this.lastCameraView = initSnap.player.cameraView;
    this.lastActiveContainerId = initSnap.activeContainer?.id ?? null;
    this.lastActiveTool = this.sim.getActiveTool();
    this.prevPlayerX = initSnap.player.x;
    this.prevPlayerZ = initSnap.player.z;

    this.menuFocusIndex = this.getDefaultMenuFocus(initSnap);

    this.audio = new PrimalAudioEngine(this.context.getAudioContext);
    this.audio.preload();
    this.spatialResolver = (ev: SimEvent): MutableSpatialAudioScratch | undefined => {
      const snap = this.activeDispatchSnapshot;
      if (!snap) {
        return undefined;
      }
      return this.resolveSpatialAudioForEvent(ev, snap, this.spatialMixScratch);
    };

    const useProgressive =
      options.progressiveLoading ?? Boolean(options.scene.getEngine().getRenderingCanvas());

    if (useProgressive) {
      this.isLoading = true;
      this.sceneBuilt = false;
      this.camera.layerMask = 0;
      options.scene.shadowsEnabled = false;
      this.loadingState = {
        active: true,
        progress: 0.04,
        stageLabel: "INITIALIZING ISLAND",
        detailLabel: "Preparing Primal Survival...",
      };
      this.catalog = new PrimalModelCatalog(options.scene, {
        autoLoad: false,
        ...(options.modelLoader ? { loader: options.modelLoader } : {}),
      });
      this.worldBuilder = new PrimalWorldBuilder(options.scene, this.catalog, {
        deferBuild: true,
      });
      this.entities3d = new PrimalEntities3D(options.scene, this.camera, this.catalog, {
        deferBuild: true,
        onAddShadowCaster: (mesh) => {
          this.worldBuilder.addShadowCaster(mesh);
        },
        onRemoveShadowCaster: (mesh) => {
          this.worldBuilder.removeShadowCaster(mesh);
        },
      });
    } else {
      this.isLoading = false;
      this.sceneBuilt = true;
      this.loadingState = null;
      this.catalog = new PrimalModelCatalog(options.scene, {
        ...(options.modelLoader ? { loader: options.modelLoader } : {}),
        onAllLoaded: () => {
          if (this.disposed) {
            return;
          }
          this.worldBuilder.rebuildFromModels();
          this.entities3d.rebuildFromModels();
        },
      });
      this.worldBuilder = new PrimalWorldBuilder(options.scene, this.catalog);
      this.entities3d = new PrimalEntities3D(options.scene, this.camera, this.catalog, {
        sharedCampfireFlameTex: this.worldBuilder.getSharedCampfireFlameTexture(),
        sharedSkyBeamTex: this.worldBuilder.getSharedSkyBeamTexture(),
        onAddShadowCaster: (mesh) => {
          this.worldBuilder.addShadowCaster(mesh);
        },
        onRemoveShadowCaster: (mesh) => {
          this.worldBuilder.removeShadowCaster(mesh);
        },
      });
    }

    // 3. Wire all HudActions cleanly (including stat allocation, dino stances & pause audio mute)
    const hudActions: HudActions = {
      onStartNew: () => {
        this.audio.unlock();
        if (!this.confirmNewRun(this.sim.getMode() === "ascended" ? 1 : 0)) {
          this.flushAndSync(0);
          return;
        }
        this.audio.playUiConfirm();
        this.sim.startNewRun();
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.interactLockUntilRelease = true;
        this.pointerLockAttempted = false;
        this.pendingMouseYaw = 0;
        this.pendingMousePitch = 0;
        this.flushAndSync(0);
      },
      onContinueSave: () => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        if (!this.sim.continueSavedRun()) {
          this.sim.startNewRun();
        }
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.interactLockUntilRelease = true;
        this.pointerLockAttempted = false;
        this.pendingMouseYaw = 0;
        this.pendingMousePitch = 0;
        this.flushAndSync(0);
      },
      onResume: () => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        this.sim.setPaused(false);
        this.postTransitionGuardFrames = 2;
        this.interactLockUntilRelease = true;
        this.pointerLockAttempted = false;
        this.pendingMouseYaw = 0;
        this.pendingMousePitch = 0;
        this.flushAndSync(0);
      },
      onResetRun: () => {
        this.audio.unlock();
        if (!this.confirmDestructiveOption("restart", 1)) {
          this.flushAndSync(0);
          return;
        }
        this.audio.playUiConfirm();
        this.sim.resetRun();
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.interactLockUntilRelease = true;
        this.pointerLockAttempted = false;
        this.pendingMouseYaw = 0;
        this.pendingMousePitch = 0;
        this.flushAndSync(0);
      },
      onReturnToLauncher: () => {
        this.audio.unlock();
        this.sim.saveToStorage();
        this.triggerReturnToLauncher();
      },
      onSelectCodexTab: (tab) => {
        this.audio.unlock();
        this.audio.playUiMove();
        this.clearArmedUnclaim();
        this.sim.setCodexTab(tab);
        this.flushAndSync(0);
      },
      onSelectCodexItem: (index) => {
        this.audio.unlock();
        if (this.sim.getCodexTab() === "dinos") {
          const target = this.findSelectedTamedDino(index);
          if (!target || target.id !== this.hud.getArmedUnclaimDinoId()) {
            this.clearArmedUnclaim();
          }
        } else {
          this.clearArmedUnclaim();
        }
        this.sim.setCodexSelection(index);
        this.flushAndSync(0);
      },
      onUnlockBlueprint: (blueprint) => {
        this.audio.unlock();
        if (!this.sim.unlockBlueprint(blueprint)) {
          this.audio.playUiBack();
        }
        this.flushAndSync(0);
      },
      onCraftRecipe: (recipe) => {
        this.audio.unlock();
        const crafted = this.sim.craftRecipe(recipe);
        if (crafted) {
          if (isStructurePlacementRecipe(recipe)) {
            this.audio.playUiConfirm();
            this.postTransitionGuardFrames = 2;
            this.interactLockUntilRelease = true;
            this.pointerLockAttempted = false;
          }
        } else {
          this.audio.playUiBack();
        }
        this.flushAndSync(0);
      },
      onCommandDino: (dinoId, order) => {
        this.audio.unlock();
        this.clearArmedUnclaim();
        this.sim.commandDino(dinoId, order);
        this.flushAndSync(0);
      },
      onCloseCodex: () => {
        this.audio.unlock();
        this.audio.playUiBack();
        this.clearArmedUnclaim();
        this.sim.closeCodex();
        this.postTransitionGuardFrames = 2;
        this.interactLockUntilRelease = true;
        this.pointerLockAttempted = false;
        this.pendingMouseYaw = 0;
        this.pendingMousePitch = 0;
        this.flushAndSync(0);
      },
      onRespawn: () => {
        this.audio.unlock();
        if (this.deathConfirmLockSeconds > 0) {
          return;
        }
        this.audio.playUiConfirm();
        this.sim.respawnPlayer();
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.interactLockUntilRelease = true;
        this.pointerLockAttempted = false;
        this.pendingMouseYaw = 0;
        this.pendingMousePitch = 0;
        this.flushAndSync(0);
      },
      onContinueSandbox: () => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        this.sim.continueSandbox();
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.interactLockUntilRelease = true;
        this.pointerLockAttempted = false;
        this.pendingMouseYaw = 0;
        this.pendingMousePitch = 0;
        this.flushAndSync(0);
      },
      onSelectHotbarSlot: (index) => {
        this.audio.unlock();
        this.interactLockUntilRelease = true;
        this.sim.selectHotbarSlot(index);
        this.flushAndSync(0);
      },
      onAllocateStat: (stat) => {
        this.audio.unlock();
        const statIdx = ALL_PLAYER_STATS.indexOf(stat);
        if (statIdx >= 0) {
          this.codexStatFocusIndex = statIdx;
          this.hud.setCodexStatFocus(statIdx);
        }
        if (this.sim.allocateStat(stat)) {
          this.audio.playUiConfirm();
        } else {
          this.audio.playUiBack();
        }
        this.flushAndSync(0);
      },
      onSetDinoStance: (dinoId, stance) => {
        this.audio.unlock();
        this.clearArmedUnclaim();
        if (this.sim.setDinoStance(dinoId, stance)) {
          this.audio.playUiConfirm();
        } else {
          this.audio.playUiBack();
        }
        this.flushAndSync(0);
      },
      onToggleAudioMute: () => {
        this.audio.unlock();
        const nextMuted = !this.audio.isMuted();
        this.audio.setMuted(nextMuted);
        if (!nextMuted) {
          this.audio.playUiConfirm();
        }
        this.flushAndSync(0);
      },
      onTransferItem: (containerId, resource, delta) => {
        this.audio.unlock();
        this.clearArmedUnclaim();
        if (this.sim.transferContainerItem(containerId, resource, delta)) {
          this.audio.playUiConfirm();
        } else {
          this.audio.playUiBack();
        }
        this.flushAndSync(0);
      },
      onToggleContainerPower: (containerId) => {
        this.audio.unlock();
        if (this.sim.toggleContainerPower(containerId)) {
          this.audio.playUiConfirm();
        } else {
          this.audio.playUiBack();
        }
        this.flushAndSync(0);
      },
      onAllocateDinoStat: (dinoId, stat) => {
        this.audio.unlock();
        this.clearArmedUnclaim();
        if (this.sim.allocateDinoStat(dinoId, stat)) {
          this.audio.playUiConfirm();
        } else {
          this.audio.playUiBack();
        }
        this.flushAndSync(0);
      },
      onSelectWhistleOption: (option) => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        this.sim.executeWhistleOption(
          option,
          option === "move-to" ? this.computeCameraAimMoveToDistance() : undefined,
        );
        this.whistleWheelOpenedByHold = false;
        this.postTransitionGuardFrames = 2;
        this.interactLockUntilRelease = true;
        this.pointerLockAttempted = false;
        this.flushAndSync(0);
      },
      onCloseWhistleWheel: () => {
        this.audio.unlock();
        this.audio.playUiBack();
        this.sim.closeWhistleWheel();
        this.whistleWheelOpenedByHold = false;
        this.postTransitionGuardFrames = 2;
        this.interactLockUntilRelease = true;
        this.pointerLockAttempted = false;
        this.flushAndSync(0);
      },
      onRepairActiveTool: () => {
        this.audio.unlock();
        if (this.sim.repairActiveTool()) {
          this.audio.playUiConfirm();
        } else {
          this.audio.playUiBack();
        }
        this.flushAndSync(0);
      },
      onDropResource: (resource, qty) => {
        this.audio.unlock();
        if (this.sim.dropResource(resource, qty)) {
          this.audio.playUiConfirm();
        } else {
          this.audio.playUiBack();
        }
        this.flushAndSync(0);
      },
      onOpenDinoInventory: (dinoId) => {
        this.audio.unlock();
        this.clearArmedUnclaim();
        if (this.sim.openContainer(dinoId)) {
          this.containerColumn = "player";
          this.containerRowIndex = 0;
          this.hud.setContainerFocus(this.containerColumn, this.containerRowIndex);
          this.audio.playUiConfirm();
        } else {
          this.audio.playUiBack();
        }
        this.flushAndSync(0);
      },
      onUnclaimDino: (dinoId) => {
        this.audio.unlock();
        this.handleUnclaimDinoStep(dinoId);
        this.flushAndSync(0);
      },
    };

    this.hud = new PrimalHud(
      options.container,
      hudActions,
      options.fittedWidth,
      options.fittedHeight,
    );
    this.hud.setCodexStatFocus(this.codexStatFocusIndex);
    this.wasPointerLocked = this.isPointerLocked();

    // 4. DOM event handlers for pointer lock, mouse look & wheel hotbar scroll
    this.handleCanvasMouseDown = (event: MouseEvent): void => {
      if (event.button !== 0 || !this.canAcquirePointerLock()) {
        return;
      }
      this.audio.unlock();
      if (
        !this.pointerLockBlocked &&
        !this.pointerLockAttempted &&
        typeof document !== "undefined" &&
        document.pointerLockElement !== this.canvas &&
        typeof this.canvas.requestPointerLock === "function"
      ) {
        this.interactLockUntilRelease = true;
      }
    };

    this.handleCanvasClick = (): void => {
      if (!this.canAcquirePointerLock()) {
        return;
      }
      this.audio.unlock();
      this.requestCanvasPointerLock();
    };

    this.handleCanvasWheel = (event: WheelEvent): void => {
      if (
        this.isLoading ||
        this.sim.getMode() !== "playing" ||
        this.sim.getActiveOverlay() !== "none" ||
        this.debugPanelPaused ||
        this.frozen
      ) {
        return;
      }
      if (event.deltaY !== 0) {
        if (this.sim.getPlacementKind() !== null) {
          this.sim.rotatePlacement(event.deltaY > 0 ? 1 : -1);
        } else {
          const delta = event.deltaY > 0 ? 1 : -1;
          const nextSlot =
            (this.sim.getSelectedSlot() + delta + HOTBAR_SLOT_COUNT) % HOTBAR_SLOT_COUNT;
          this.sim.selectHotbarSlot(nextSlot);
        }
        this.flushAndSync(0);
      }
    };

    this.handlePointerLockError = (): void => {
      this.pointerLockBlocked = true;
      this.interactLockUntilRelease = false;
    };

    this.handlePointerLockChange = (): void => {
      const locked = this.isPointerLocked();
      if (this.wasPointerLocked && !locked) {
        const shouldIgnore =
          this.isLoading ||
          this.intentionalPointerUnlock ||
          this.debugPanelPaused ||
          this.frozen ||
          this.sim.getMode() !== "playing" ||
          this.sim.getActiveOverlay() !== "none";
        this.intentionalPointerUnlock = false;
        if (!shouldIgnore) {
          this.sim.setPaused(true);
          this.menuFocusIndex = 0;
          this.postTransitionGuardFrames = 2;
          this.flushAndSync(0);
        }
      } else if (locked) {
        this.intentionalPointerUnlock = false;
        this.pointerLockBlocked = false;
        this.pointerLockAttempted = false;
      }
      this.wasPointerLocked = locked;
    };

    this.handleDocumentMouseMove = (event: MouseEvent): void => {
      if (
        this.isLoading ||
        !this.isPointerLocked() ||
        this.debugPanelPaused ||
        this.frozen ||
        this.sim.getMode() !== "playing" ||
        this.sim.getActiveOverlay() !== "none"
      ) {
        return;
      }
      const dx = event.movementX;
      const dy = event.movementY;
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
        return;
      }
      this.pendingMouseYaw += dx * MOUSE_LOOK_SENSITIVITY;
      this.pendingMousePitch -= dy * MOUSE_LOOK_SENSITIVITY;
    };

    if (typeof this.canvas.addEventListener === "function") {
      this.canvas.addEventListener("mousedown", this.handleCanvasMouseDown);
      this.canvas.addEventListener("click", this.handleCanvasClick);
      this.canvas.addEventListener("wheel", this.handleCanvasWheel, { passive: true });
    }
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("pointerlockchange", this.handlePointerLockChange);
      document.addEventListener("pointerlockerror", this.handlePointerLockError);
      document.addEventListener("mousemove", this.handleDocumentMouseMove);
    }

    // 5. Register GameDebugHandle
    this.context.debug?.register(this.createDebugHandle());

    // 6. Paint Frame 0 immediately: opaque loading overlay in progressive mode, full scene in headless mode
    if (useProgressive) {
      this.syncHudOnly();
      void this.runProgressiveStartup(options.scene);
    } else {
      this.coldLoadMs = Math.max(0, Math.round(nowPerfMs() - this.mountStartMs));
      this.flushAndSync(0);
    }
  }

  private isStartupCancelled(scene: Scene): boolean {
    return this.disposed || scene.isDisposed || Boolean(this.context.isCancelled?.());
  }

  private cancelPendingYieldFrame(): void {
    if (this.pendingYieldRafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.pendingYieldRafId);
    }
    this.pendingYieldRafId = null;
    if (this.pendingYieldTimeoutId !== null) {
      clearTimeout(this.pendingYieldTimeoutId);
      this.pendingYieldTimeoutId = null;
    }
    if (this.pendingYieldResolve) {
      const resolve = this.pendingYieldResolve;
      this.pendingYieldResolve = null;
      resolve();
    }
  }

  private yieldNextFrame(): Promise<void> {
    if (this.customYieldFrame) {
      return this.customYieldFrame();
    }
    return new Promise<void>((resolve) => {
      if (this.disposed) {
        resolve();
        return;
      }
      this.pendingYieldResolve = resolve;
      if (typeof requestAnimationFrame === "function") {
        this.pendingYieldRafId = requestAnimationFrame(() => {
          this.pendingYieldRafId = null;
          this.pendingYieldResolve = null;
          resolve();
        });
      } else {
        this.pendingYieldTimeoutId = setTimeout(() => {
          this.pendingYieldTimeoutId = null;
          this.pendingYieldResolve = null;
          resolve();
        }, 0);
      }
    });
  }

  private syncHudOnly(): void {
    if (this.disposed) {
      return;
    }
    this.hud.update(
      this.lastSnapshot,
      this.getActiveInputMode(),
      this.menuFocusIndex,
      this.audio.isMuted(),
      this.aimDrawProgress,
      0,
      this.loadingState,
    );
  }

  private setLoadingProgress(progress: number, stageLabel: string, detailLabel: string): void {
    if (this.disposed || !this.isLoading) {
      return;
    }
    this.loadingState = {
      active: true,
      progress: clamp01(progress),
      stageLabel,
      detailLabel,
    };
    this.syncHudOnly();
  }

  private async runProgressiveStartup(scene: Scene): Promise<void> {
    const yieldFrame = (): Promise<void> => this.yieldNextFrame();
    const isCancelled = (): boolean => this.isStartupCancelled(scene);
    const clearShaderWarmup = (): void => {
      this.shaderWarmupPass = 0;
      this.worldBuilder.setShaderWarmupActive(false);
      this.entities3d.setShaderWarmupViewmodelVisible(false);
    };

    try {
      // Frame 0 (0.04): Opaque loading overlay already painted; yield so browser composites it in <16 ms
      await yieldFrame();
      if (isCancelled()) {
        return;
      }

      // Stage 1 (0.05 -> 0.22): Environment pipelines, procedural textures & critical WebP readiness
      this.setLoadingProgress(
        0.07,
        "SYNTHESIZING ISLAND SURFACES",
        "Initializing sky, lighting & pipelines...",
      );
      this.worldBuilder.buildEnvironmentAndPipelines();
      if (isCancelled()) {
        return;
      }

      // Kick off Tier-1 critical GLB/KTX2 fetches immediately in parallel with texture & terrain setup
      // so the network and KTX2 WASM workers stay saturated instead of sitting idle during Stages 1-2.
      const tier1Ids = computeTier1StartupModelIds(this.lastSnapshot, this.sim.getActiveTool());
      let inModelStreamStage = false;
      let tier1LoadedCount = 0;
      const tier1Total = tier1Ids.length;
      const tier1Promise = this.catalog.loadProgressive({
        ids: tier1Ids,
        concurrency: 6,
        onModelLoaded: (loaded, total) => {
          tier1LoadedCount = loaded;
          if (inModelStreamStage && !isCancelled()) {
            const ratio = total > 0 ? loaded / total : 1;
            this.setLoadingProgress(
              0.34 + 0.44 * ratio,
              "STREAMING 3D MODELS",
              `Loading core island models (${String(loaded)}/${String(total)})...`,
            );
          }
        },
      });

      await yieldFrame();
      if (isCancelled()) {
        return;
      }

      this.setLoadingProgress(
        0.13,
        "SYNTHESIZING ISLAND SURFACES",
        "Generating ocean, sand & foliage surfaces...",
      );
      this.worldBuilder.buildProceduralTextures();
      if (isCancelled()) {
        return;
      }

      await yieldFrame();
      if (isCancelled()) {
        return;
      }

      this.setLoadingProgress(
        0.18,
        "SYNTHESIZING ISLAND SURFACES",
        "Awaiting terrain & sky dome textures...",
      );
      await this.worldBuilder.waitForCriticalTexturesReady(3500, yieldFrame, isCancelled);
      if (isCancelled()) {
        return;
      }

      // Stage 2 (0.22 -> 0.34): Island terrain heightfield, ocean & base entity rigs
      this.setLoadingProgress(
        0.25,
        "SCULPTING ISLAND TERRAIN",
        "Sculpting beaches, jungle & Obelisk plateau...",
      );
      this.worldBuilder.buildTerrainAndOcean();
      if (isCancelled()) {
        return;
      }

      await yieldFrame();
      if (isCancelled()) {
        return;
      }

      this.setLoadingProgress(
        0.3,
        "SCULPTING ISLAND TERRAIN",
        "Staging survivor gear & creature rigs...",
      );
      this.entities3d.setSharedVfxTextures(
        this.worldBuilder.getSharedCampfireFlameTexture(),
        this.worldBuilder.getSharedSkyBeamTexture(),
      );
      this.entities3d.buildBaseResources();
      if (isCancelled()) {
        return;
      }

      await yieldFrame();
      if (isCancelled()) {
        return;
      }

      this.sceneBuilt = true;
      this.setLoadingProgress(
        0.33,
        "SCULPTING ISLAND TERRAIN",
        "Syncing island terrain & wildlife...",
      );
      this.flushAndSync(0);
      if (isCancelled()) {
        return;
      }

      await yieldFrame();
      if (isCancelled()) {
        return;
      }

      // Stage 3 (0.34 -> 0.78): Await critical Tier-1 GLB/KTX2 models (already prefetching since Stage 1)
      inModelStreamStage = true;
      const initialRatio = tier1Total > 0 ? tier1LoadedCount / tier1Total : 1;
      this.setLoadingProgress(
        0.34 + 0.44 * initialRatio,
        "STREAMING 3D MODELS",
        `Loading core island models (${String(tier1LoadedCount)}/${String(tier1Total)})...`,
      );
      const modelsOk = await tier1Promise;
      if (!modelsOk || isCancelled()) {
        return;
      }

      await yieldFrame();
      if (isCancelled()) {
        return;
      }

      // Stage 4 (0.78 -> 0.92): Staggered model swaps across separate frames
      this.setLoadingProgress(
        0.8,
        "STAGING GROVES & DINOSAURS",
        "Raising Obelisk, beacons & field journals...",
      );
      this.worldBuilder.rebuildLandmarksFromModels();
      if (isCancelled()) {
        return;
      }

      await yieldFrame();
      if (isCancelled()) {
        return;
      }

      this.setLoadingProgress(
        0.83,
        "STAGING GROVES & DINOSAURS",
        "Planting palm groves, jungle trees & boulders...",
      );
      this.worldBuilder.rebuildResourceBatchesFromModels();
      if (isCancelled()) {
        return;
      }

      await yieldFrame();
      if (isCancelled()) {
        return;
      }

      this.setLoadingProgress(
        0.86,
        "STAGING GROVES & DINOSAURS",
        "Finalizing island structures & lights...",
      );
      this.worldBuilder.rebuildStructuresAndFinalizeModels();
      if (isCancelled()) {
        return;
      }

      await yieldFrame();
      if (isCancelled()) {
        return;
      }

      this.setLoadingProgress(
        0.89,
        "STAGING GROVES & DINOSAURS",
        "Rigging dinosaurs & survivor...",
      );
      this.entities3d.rebuildDinoModelsFromCatalog();
      if (isCancelled()) {
        return;
      }

      await yieldFrame();
      if (isCancelled()) {
        return;
      }

      this.setLoadingProgress(
        0.91,
        "STAGING GROVES & DINOSAURS",
        "Equipping survivor hands, tools & resyncing lights...",
      );
      this.entities3d.rebuildToolModelsFromCatalog();
      this.entities3d.finalizeModelRebuild();
      this.catalog.resyncContainerLights();
      if (isCancelled()) {
        return;
      }

      await yieldFrame();
      if (isCancelled()) {
        return;
      }

      // Stage 5 (0.92 -> 1.00): 2-pass wide-FOV 360° shader warmup behind opaque loading overlay
      this.setLoadingProgress(0.94, "COMPILING SHADERS", "Warming forward island shaders...");
      this.camera.layerMask = 0x0fffffff;
      scene.shadowsEnabled = true;
      this.shaderWarmupPass = 1;
      this.worldBuilder.setShaderWarmupActive(true);
      this.entities3d.setShaderWarmupViewmodelVisible(true);
      this.flushAndSync(0);

      await yieldFrame();
      if (isCancelled()) {
        clearShaderWarmup();
        return;
      }

      this.shaderWarmupPass = 2;
      this.setLoadingProgress(0.97, "COMPILING SHADERS", "Warming horizon & canopy shaders...");
      this.syncCamera(this.lastSnapshot, 0);

      await yieldFrame();
      if (isCancelled()) {
        clearShaderWarmup();
        return;
      }

      clearShaderWarmup();
      this.setLoadingProgress(0.99, "COMPILING SHADERS", "Finalizing island vista...");
      this.flushAndSync(0);

      await yieldFrame();
      if (isCancelled()) {
        return;
      }

      this.isLoading = false;
      this.loadingState = null;
      if (this.coldLoadMs === null) {
        this.coldLoadMs = Math.max(0, Math.round(nowPerfMs() - this.mountStartMs));
      }
      this.postTransitionGuardFrames = 2;
      this.flushAndSync(0);

      // Stage 6 (Non-blocking): Stream remaining Tier-2 models silently in the background
      // while the player interacts with the Title Screen or explores South Beach.
      void this.runBackgroundTier2Streaming(scene);
    } catch {
      this.camera.layerMask = 0x0fffffff;
      scene.shadowsEnabled = true;
      clearShaderWarmup();
      if (!isCancelled()) {
        let readyForFallback = this.sceneBuilt;
        if (!readyForFallback) {
          try {
            this.worldBuilder.buildEnvironmentAndPipelines();
            this.worldBuilder.buildProceduralTextures();
            this.worldBuilder.buildTerrainAndOcean();
            this.entities3d.setSharedVfxTextures(
              this.worldBuilder.getSharedCampfireFlameTexture(),
              this.worldBuilder.getSharedSkyBeamTexture(),
            );
            this.entities3d.buildBaseResources();
            readyForFallback = true;
          } catch {
            readyForFallback = false;
          }
        }
        if (readyForFallback) {
          this.sceneBuilt = true;
          this.isLoading = false;
          this.loadingState = null;
          if (this.coldLoadMs === null) {
            this.coldLoadMs = Math.max(0, Math.round(nowPerfMs() - this.mountStartMs));
          }
          this.postTransitionGuardFrames = 2;
          this.flushAndSync(0);
        } else {
          this.sceneBuilt = false;
          this.isLoading = true;
          this.loadingState = {
            active: true,
            progress: 0,
            stageLabel: "STARTUP FAILED",
            detailLabel: "Unable to initialize island scene. Return to Launcher to retry.",
          };
          this.syncHudOnly();
        }
      }
    }
  }

  private async runBackgroundTier2Streaming(scene: Scene): Promise<void> {
    const isCancelled = (): boolean => this.isStartupCancelled(scene);
    if (isCancelled()) {
      return;
    }
    try {
      const ok = await this.catalog.loadProgressive({
        concurrency: 6,
        onModelLoaded: (_loaded, _total, id) => {
          if (!isCancelled()) {
            this.pendingTier2UpgradeIds.push(id);
          }
        },
      });
      if (!ok || isCancelled()) {
        return;
      }

      // Drain any remaining Tier-2 upgrades: flush immediately on Title/Paused screens, or time-budget
      // during live gameplay so 60 FPS stays smooth while software E2E renderers finish without extra RAF stalls.
      while (!isCancelled() && this.pendingTier2UpgradeIds.length > 0) {
        const budgetMs = this.lastSnapshot.mode === "playing" ? 4 : Number.POSITIVE_INFINITY;
        this.flushPendingTier2Upgrades(budgetMs);
        if (this.pendingTier2UpgradeIds.length > 0) {
          await this.yieldNextFrame();
        }
      }

      if (isCancelled()) {
        return;
      }
      this.finalizeTier2Streaming();
    } catch {
      // Background Tier-2 failures are non-fatal; procedural fallbacks remain active
    }
  }

  private flushPendingTier2Upgrades(budgetMs: number): void {
    if (this.disposed || !this.sceneBuilt || this.pendingTier2UpgradeIds.length === 0) {
      return;
    }
    const startMs = nowPerfMs();
    let anyUpgraded = false;
    let processed = 0;
    while (this.pendingTier2UpgradeIds.length > 0) {
      const id = this.pendingTier2UpgradeIds.shift();
      if (!id) {
        continue;
      }
      if (this.worldBuilder.upgradeLoadedModel(id)) {
        anyUpgraded = true;
      }
      if (this.entities3d.upgradeLoadedModel(id)) {
        anyUpgraded = true;
      }
      processed += 1;
      if (processed >= 1 && nowPerfMs() - startMs >= budgetMs) {
        break;
      }
    }
    if (anyUpgraded) {
      this.catalog.resyncContainerLights();
    }
    if (this.catalog.areModelsReady() && this.pendingTier2UpgradeIds.length === 0) {
      this.finalizeTier2Streaming();
    }
  }

  private finalizeTier2Streaming(): void {
    if (this.disposed || this.tier2StreamFinalized) {
      return;
    }
    this.tier2StreamFinalized = true;
    this.worldBuilder.rebuildStructuresAndFinalizeModels();
    this.entities3d.finalizeModelRebuild();
    this.catalog.resyncContainerLights();
  }

  private prioritizeNeededTier2Models(snap: PrimalSnapshot): void {
    if (this.catalog.areModelsReady()) {
      return;
    }
    const activeTool = this.sim.getActiveTool();
    const toolModels = TOOL_TO_MODEL_IDS[activeTool];
    if (toolModels) {
      for (const mid of toolModels) {
        this.catalog.prioritize(mid);
      }
    }
    if (snap.player.cameraView === "third-person" || snap.player.mountedDinoId !== null) {
      this.catalog.prioritize("survivor");
    }
    for (const st of snap.structures) {
      const mid = STRUCTURE_TO_MODEL_ID[st.kind];
      if (mid) {
        this.catalog.prioritize(mid);
      }
    }
  }

  private isPointerLocked(): boolean {
    return typeof document !== "undefined" && document.pointerLockElement === this.canvas;
  }

  private canAcquirePointerLock(): boolean {
    return (
      !this.isLoading &&
      this.sim.getMode() === "playing" &&
      this.sim.getActiveOverlay() === "none" &&
      !this.debugPanelPaused
    );
  }

  private getActiveInputMode(): InputMode {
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
      if (!this.pointerLockBlocked && !this.pointerLockAttempted) {
        this.interactLockUntilRelease = true;
      }
      this.pointerLockAttempted = true;
      try {
        const result: unknown = this.canvas.requestPointerLock();
        if (result && typeof (result as Promise<void>).then === "function") {
          void (result as Promise<void>).then(
            () => {
              if (!this.disposed) {
                this.pointerLockBlocked = false;
              }
            },
            () => {
              if (!this.disposed) {
                this.pointerLockBlocked = true;
                this.interactLockUntilRelease = false;
              }
            },
          );
        }
      } catch {
        this.pointerLockBlocked = true;
        this.interactLockUntilRelease = false;
      }
    }
  }

  private triggerReturnToLauncher(): void {
    if (this.returnedToLauncher) {
      return;
    }
    this.returnedToLauncher = true;
    this.releasePointerLock();
    this.context.returnToLauncher();
  }

  private addCameraShake(intensity: number, durationSec: number): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTime = Math.max(this.shakeTime, durationSec);
  }

  /** Distance-scaled shake + rumble for something that happened in the world. */
  private playWorldImpact(
    falloff: number,
    shakeIntensity: number,
    shakeSec: number,
    durationMs: number,
    weakMagnitude: number,
    strongMagnitude: number,
  ): void {
    if (falloff < 0.03) {
      return;
    }
    this.addCameraShake(shakeIntensity * falloff, shakeSec);
    this.context.input.rumble?.({
      durationMs,
      weakMagnitude: weakMagnitude * falloff,
      strongMagnitude: strongMagnitude * falloff,
    });
  }

  /**
   * Finds where an event happened: its own coordinates, else the exact dinosaur it names. Never
   * guesses "the nearest one of that species", which points at the wrong animal in a herd.
   */
  private locateEvent(ev: LocatedEvent, snap: PrimalSnapshot): boolean {
    if (ev.worldX !== undefined && ev.worldZ !== undefined) {
      this.eventX = ev.worldX;
      this.eventZ = ev.worldZ;
      return true;
    }
    if (ev.dinoId !== undefined) {
      for (let i = 0; i < snap.dinos.length; i += 1) {
        const d = snap.dinos[i];
        if (d?.id === ev.dinoId) {
          this.eventX = d.x;
          this.eventZ = d.z;
          return true;
        }
      }
    }
    return false;
  }

  /** Events that carry no position at all (a feeding animal, a venom spit) use the closest source. */
  private locateNearestDino(species: DinoSpeciesId, snap: PrimalSnapshot): boolean {
    let bestDist = Infinity;
    for (let i = 0; i < snap.dinos.length; i += 1) {
      const d = snap.dinos[i];
      if (!d || d.species !== species || d.aiState === "dead") continue;
      const dist = Math.hypot(d.x - snap.player.x, d.z - snap.player.z);
      if (dist < bestDist) {
        bestDist = dist;
        this.eventX = d.x;
        this.eventZ = d.z;
      }
    }
    return bestDist < Infinity;
  }

  private getBossSummonFalloff(snap: PrimalSnapshot): number {
    for (let i = 0; i < snap.dinos.length; i += 1) {
      const d = snap.dinos[i];
      if (d?.isBoss) {
        return computeImpactFalloff(Math.hypot(d.x - snap.player.x, d.z - snap.player.z));
      }
    }
    return 1;
  }

  private getEventFalloff(ev: LocatedEvent, snap: PrimalSnapshot): number {
    return this.locateEvent(ev, snap)
      ? computeImpactFalloff(Math.hypot(this.eventX - snap.player.x, this.eventZ - snap.player.z))
      : 1;
  }

  private writeSpatialMixToPoint(
    snap: PrimalSnapshot,
    wx: number,
    wz: number,
    outScratch: MutableSpatialAudioScratch,
  ): MutableSpatialAudioScratch {
    const dx = wx - snap.player.x;
    const dz = wz - snap.player.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.35) {
      outScratch.pan = 0;
      outScratch.gainScale = 1;
      return outScratch;
    }
    const rightX = Math.cos(snap.player.yaw);
    const rightZ = -Math.sin(snap.player.yaw);
    const dot = (dx * rightX + dz * rightZ) / dist;
    const distGain = Math.min(1, dist / 6);
    outScratch.pan = Math.max(-0.8, Math.min(0.8, dot * distGain * 0.8));
    outScratch.gainScale = computeDistanceGainScale(dist);
    return outScratch;
  }

  private resolveSpatialAudioForEvent(
    ev: SimEvent,
    snap: PrimalSnapshot,
    outScratch: MutableSpatialAudioScratch,
  ): MutableSpatialAudioScratch | undefined {
    switch (ev.type) {
      case "dino-hit":
      case "dino-ko":
      case "dino-roar":
      case "dino-vocal":
      case "dino-died":
      case "bola-trap":
      case "carcass-harvest":
      case "beacon-loot":
        return this.locateEvent(ev, snap)
          ? this.writeSpatialMixToPoint(snap, this.eventX, this.eventZ, outScratch)
          : undefined;
      case "dino-footstep": {
        if (!this.locateEvent(ev, snap)) return undefined;
        const mix = this.writeSpatialMixToPoint(snap, this.eventX, this.eventZ, outScratch);
        const dist = Math.hypot(this.eventX - snap.player.x, this.eventZ - snap.player.z);
        mix.gainScale *= clamp01(
          (FOOTFALL_FADE_END_M - dist) / (FOOTFALL_FADE_END_M - FOOTFALL_FADE_START_M),
        );
        return mix;
      }
      case "dino-passive-feed":
        return this.locateNearestDino(ev.species, snap)
          ? this.writeSpatialMixToPoint(snap, this.eventX, this.eventZ, outScratch)
          : undefined;
      case "boss-summon": {
        for (let i = 0; i < snap.dinos.length; i += 1) {
          const d = snap.dinos[i];
          if (d?.isBoss) {
            return this.writeSpatialMixToPoint(snap, d.x, d.z, outScratch);
          }
        }
        return this.writeSpatialMixToPoint(snap, OBELISK_POS.x, OBELISK_POS.z, outScratch);
      }
      case "beacon-descend": {
        let bestX = snap.player.x;
        let bestZ = snap.player.z;
        let bestDist = Infinity;
        for (let i = 0; i < snap.beacons.length; i += 1) {
          const b = snap.beacons[i];
          if (!b || b.looted) continue;
          const dist = Math.hypot(b.x - snap.player.x, b.z - snap.player.z);
          if (dist < bestDist) {
            bestDist = dist;
            bestX = b.x;
            bestZ = b.z;
          }
        }
        return bestDist < Infinity
          ? this.writeSpatialMixToPoint(snap, bestX, bestZ, outScratch)
          : undefined;
      }
      case "projectile-fire": {
        if (ev.kind === "venom" && this.locateNearestDino("dilophosaur", snap)) {
          return this.writeSpatialMixToPoint(snap, this.eventX, this.eventZ, outScratch);
        }
        return undefined;
      }
      default:
        return undefined;
    }
  }

  private dispatchEvents(events: readonly SimEvent[], snap: PrimalSnapshot): void {
    if (events.length === 0) {
      return;
    }

    this.entities3d.triggerEventVfx(events, snap);

    this.activeDispatchSnapshot = snap;
    try {
      this.audio.handleEvents(events, this.spatialResolver);
    } finally {
      this.activeDispatchSnapshot = null;
    }

    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      if (!ev) continue;

      switch (ev.type) {
        case "harvest-hit":
          this.addCameraShake(ev.depleted ? 0.015 : 0.008, ev.depleted ? 0.14 : 0.09);
          this.context.input.rumble?.({
            durationMs: ev.depleted ? 150 : 80,
            weakMagnitude: ev.depleted ? 0.52 : 0.38,
            strongMagnitude: ev.depleted ? 0.48 : 0.2,
          });
          break;
        case "carcass-harvest":
          this.playWorldImpact(
            this.getEventFalloff(ev, snap),
            ev.depleted ? 0.014 : 0.009,
            0.11,
            ev.depleted ? 140 : 85,
            0.45,
            ev.depleted ? 0.42 : 0.25,
          );
          break;
        case "punch-bruise":
          this.addCameraShake(0.016, 0.13);
          this.context.input.rumble?.({
            durationMs: 110,
            weakMagnitude: 0.55,
            strongMagnitude: 0.38,
          });
          break;
        case "weapon-swing":
          this.recentPlayerAttackTimer = 1.2;
          break;
        case "projectile-fire":
          if (ev.kind !== "venom") {
            this.recentPlayerAttackTimer = 3.5;
          }
          if (ev.kind === "tranq-arrow" || ev.kind === "stone") {
            this.aimDrawProgress = 0;
            this.bowDrawSoundPlayed = false;
          }
          break;
        case "dino-hit": {
          const hasCoords = ev.worldX !== undefined && ev.worldZ !== undefined;
          const hitDist = hasCoords
            ? Math.hypot(ev.worldX - snap.player.x, ev.worldZ - snap.player.z)
            : 0;
          const isPlayerHit =
            !hasCoords ||
            (ev.torporHit && hitDist <= 55) ||
            ((this.recentPlayerAttackTimer > 0 || snap.player.swingProgress > 0) &&
              hitDist <= 55) ||
            (snap.player.mountedDinoId !== null && hitDist <= 14) ||
            hitDist <= 7;
          if (!isPlayerHit) {
            break;
          }
          const hitAmount = ev.torporHit ? (ev.torporAmount ?? ev.amount ?? 16) : (ev.amount ?? 18);
          let screenX: number | undefined;
          let screenY: number | undefined;
          if (
            ev.worldX !== undefined &&
            ev.worldY !== undefined &&
            ev.worldZ !== undefined &&
            this.viewportWidth > 0 &&
            this.viewportHeight > 0
          ) {
            SCRATCH_HIT_WORLD.set(ev.worldX, ev.worldY, ev.worldZ);
            SCRATCH_VIEWPORT.x = 0;
            SCRATCH_VIEWPORT.y = 0;
            SCRATCH_VIEWPORT.width = 1280;
            SCRATCH_VIEWPORT.height = 720;
            Vector3.ProjectToRef(
              SCRATCH_HIT_WORLD,
              IDENTITY_MATRIX,
              this.scene.getTransformMatrix(),
              SCRATCH_VIEWPORT,
              SCRATCH_HIT_SCREEN,
            );
            if (
              Number.isFinite(SCRATCH_HIT_SCREEN.x) &&
              Number.isFinite(SCRATCH_HIT_SCREEN.y) &&
              SCRATCH_HIT_SCREEN.z >= 0 &&
              SCRATCH_HIT_SCREEN.z <= 1
            ) {
              screenX = SCRATCH_HIT_SCREEN.x;
              screenY = SCRATCH_HIT_SCREEN.y;
            }
          }
          this.hud.triggerHitFeedback(hitAmount, ev.torporHit, screenX, screenY);
          this.playWorldImpact(
            computeImpactFalloff(hitDist),
            0.014,
            0.13,
            120,
            0.5,
            ev.torporHit ? 0.35 : 0.52,
          );
          break;
        }
        case "bola-trap":
          this.playWorldImpact(this.getEventFalloff(ev, snap), 0.014, 0.14, 130, 0.52, 0.44);
          break;
        case "dino-ko":
          this.playWorldImpact(this.getEventFalloff(ev, snap), 0.026, 0.22, 240, 0.6, 0.8);
          break;
        case "dino-tamed":
          this.addCameraShake(0.018, 0.24);
          this.context.input.rumble?.({
            durationMs: 260,
            weakMagnitude: 0.65,
            strongMagnitude: 0.58,
          });
          break;
        case "dino-died":
          if (ev.tamed) {
            this.playWorldImpact(this.getEventFalloff(ev, snap), 0.022, 0.22, 220, 0.6, 0.72);
          }
          break;
        case "dino-roar": {
          const heavy = ev.intense;
          this.playWorldImpact(
            this.getEventFalloff(ev, snap),
            heavy ? 0.042 : 0.012,
            heavy ? 0.36 : 0.16,
            heavy ? 340 : 120,
            heavy ? 0.85 : 0.25,
            heavy ? 1.0 : 0.2,
          );
          break;
        }
        case "mount-attack":
          this.playWorldImpact(1, ev.hit ? 0.012 : 0.004, 0.12, ev.hit ? 110 : 60, 0.35, 0.3);
          break;
        case "structure-demolish":
          this.demolishPressActive = false;
          this.playWorldImpact(1, 0.014, 0.16, 150, 0.5, 0.45);
          break;
        case "player-land":
          this.playWorldImpact(
            1,
            ev.hard ? 0.016 : 0.004,
            0.12,
            ev.hard ? 120 : 45,
            ev.hard ? 0.45 : 0.18,
            ev.hard ? 0.5 : 0.1,
          );
          break;
        case "boss-summon":
          this.playWorldImpact(this.getBossSummonFalloff(snap), 0.048, 0.44, 420, 0.9, 1.0);
          break;
        case "boss-defeated":
          this.addCameraShake(0.032, 0.36);
          this.context.input.rumble?.({
            durationMs: 360,
            weakMagnitude: 0.75,
            strongMagnitude: 0.85,
          });
          break;
        case "dino-mount":
          this.addCameraShake(0.01, 0.1);
          this.context.input.rumble?.({
            durationMs: 90,
            weakMagnitude: 0.35,
            strongMagnitude: 0.3,
          });
          break;
        case "player-hurt":
          this.addCameraShake(0.032, 0.22);
          this.context.input.rumble?.({
            durationMs: 200,
            weakMagnitude: 0.72,
            strongMagnitude: 0.86,
          });
          break;
        case "fall-damage":
          this.addCameraShake(0.028, 0.2);
          this.context.input.rumble?.({
            durationMs: 180,
            weakMagnitude: 0.65,
            strongMagnitude: 0.78,
          });
          break;
        case "player-death":
          this.addCameraShake(0.045, 0.35);
          this.context.input.rumble?.({
            durationMs: 360,
            weakMagnitude: 0.9,
            strongMagnitude: 1.0,
          });
          break;
        case "beacon-loot":
          this.playWorldImpact(this.getEventFalloff(ev, snap), 0.012, 0.14, 140, 0.45, 0.38);
          break;
        case "place-structure":
        case "level-up":
          this.addCameraShake(0.012, 0.14);
          this.context.input.rumble?.({
            durationMs: 140,
            weakMagnitude: 0.45,
            strongMagnitude: 0.38,
          });
          break;
        case "spear-break":
          this.addCameraShake(0.018, 0.14);
          this.context.input.rumble?.({
            durationMs: 130,
            weakMagnitude: 0.52,
            strongMagnitude: 0.42,
          });
          break;
        case "field-journal":
          this.addCameraShake(0.01, 0.16);
          this.context.input.rumble?.({
            durationMs: 180,
            weakMagnitude: 0.45,
            strongMagnitude: 0.35,
          });
          break;
        case "water-submerge":
          this.context.input.rumble?.({
            durationMs: 95,
            weakMagnitude: 0.36,
            strongMagnitude: 0.24,
          });
          break;
        case "stego-plate-swap":
          this.context.input.rumble?.({
            durationMs: 80,
            weakMagnitude: 0.32,
            strongMagnitude: 0.28,
          });
          break;
        case "ascension":
          this.addCameraShake(0.028, 0.4);
          this.context.input.rumble?.({
            durationMs: 420,
            weakMagnitude: 0.8,
            strongMagnitude: 0.9,
          });
          break;
        default:
          break;
      }
    }
  }

  private syncEnvironmentAudio(snap: PrimalSnapshot, dtSeconds: number): void {
    const px = snap.player.x;
    const pz = snap.player.z;

    // Smooth beach-vs-jungle ambient crossfade weights
    const beachWeight = clamp01((-20 - pz) / 26);
    const jungleSouth = clamp01((pz + 34) / 18);
    const jungleNorth = clamp01((28 - pz) / 18);
    const jungleWeight = clamp01(jungleSouth * jungleNorth);
    // The highland wind takes over exactly where the jungle bed fades out, so no area is silent.
    const highlandWeight = 1 - jungleNorth;

    let campfireDistance = Infinity;
    for (let i = 0; i < snap.structures.length; i += 1) {
      const s = snap.structures[i];
      if (!s || !s.lit || (s.kind !== "campfire" && s.kind !== "refining-forge")) continue;
      const d = Math.hypot(s.x - px, s.z - pz);
      if (d < campfireDistance) {
        campfireDistance = d;
      }
    }

    const obeliskDistance = Math.hypot(OBELISK_POS.x - px, OBELISK_POS.z - pz);
    const activeSlot = snap.hotbar[snap.player.selectedSlot];
    const torchHeld =
      snap.player.mountedDinoId === null &&
      Boolean(activeSlot && activeSlot.unlocked && activeSlot.itemId === "torch");
    const hpRatio = snap.player.maxHp > 0 ? clamp01(snap.player.hp / snap.player.maxHp) : 1;

    this.envAudioScratch.beachWeight = beachWeight;
    this.envAudioScratch.jungleWeight = jungleWeight;
    this.envAudioScratch.highlandWeight = highlandWeight;
    this.envAudioScratch.isNight = snap.dayPhase === "night";
    this.envAudioScratch.campfireDistance = campfireDistance;
    this.envAudioScratch.obeliskDistance = obeliskDistance;
    this.envAudioScratch.active =
      !this.isLoading && snap.mode === "playing" && !this.frozen && !this.debugPanelPaused;
    this.envAudioScratch.weather = snap.weather;
    this.envAudioScratch.underwater = snap.player.underwater;
    this.envAudioScratch.torchHeld = torchHeld;
    this.envAudioScratch.hpRatio = hpRatio;
    this.envAudioScratch.dt = dtSeconds;

    this.audio.syncEnvironmentLoops(this.envAudioScratch);
  }

  private getActiveMeshCount(): number {
    const activeCount = this.scene.getActiveMeshes().length;
    if (activeCount > 0) {
      return activeCount;
    }
    let visibleCount = 0;
    const meshes = this.scene.meshes;
    for (let i = 0; i < meshes.length; i += 1) {
      const m = meshes[i];
      if (m && m.isEnabled() && m.isVisible) {
        visibleCount += 1;
      }
    }
    return visibleCount;
  }

  private getDrawCallCount(): number {
    const counter = this.sceneInstrumentation.drawCallsCounter;
    if (counter.current > 0) {
      return counter.current;
    }
    const engine = this.scene.getEngine() as {
      readonly _drawCalls?: { readonly current?: number };
    };
    const engineCalls = engine._drawCalls?.current ?? 0;
    if (engineCalls > 0) {
      return engineCalls;
    }
    if (counter.count > 0 && this.scene.getEngine().getRenderingCanvas()) {
      return 0;
    }
    return this.getActiveMeshCount();
  }

  private getDefaultMenuFocus(snap: PrimalSnapshot): number {
    return snap.mode === "title" && snap.hasSavedRun ? 1 : 0;
  }

  private disarmConfirm(): void {
    if (this.confirmArmed !== null) {
      this.confirmArmed = null;
      this.confirmArmedSeconds = 0;
      this.hud.setConfirmArmed(null);
    }
  }

  /**
   * Destructive menu options need two presses. The first arms the option (the HUD relabels it) and
   * returns false; the next one, from any device, returns true.
   */
  private confirmDestructiveOption(target: "new-run" | "restart", optionIndex: number): boolean {
    if (this.confirmArmed === target) {
      // Enter on a focused button arrives as a DOM click and as a confirm action: count it once.
      if (this.confirmArmedSeconds < CONFIRM_MIN_GAP_SECONDS) {
        return false;
      }
      this.disarmConfirm();
      return true;
    }
    this.confirmArmed = target;
    this.confirmArmedSeconds = 0;
    this.menuFocusIndex = optionIndex;
    this.hud.setConfirmArmed(target);
    this.audio.playUiMove();
    return false;
  }

  /** The very first run has nothing to lose, so it stays a single press. */
  private confirmNewRun(optionIndex: number): boolean {
    if (this.sim.getMode() === "title" && !this.sim.getHasSavedRun()) {
      return true;
    }
    return this.confirmDestructiveOption("new-run", optionIndex);
  }

  private moveMenuFocus(delta: number, optionCount: number): void {
    this.disarmConfirm();
    this.menuFocusIndex = (this.menuFocusIndex + delta + optionCount) % optionCount;
    this.audio.playUiMove();
  }

  private handleTitleInput(hasSavedRun: boolean, input: InputSnapshot): void {
    const optionCount = hasSavedRun ? 3 : 2;
    if (
      input.justPressed.left ||
      input.justPressed.up ||
      input.justPressed.dpadLeft ||
      input.justPressed.dpadUp
    ) {
      this.moveMenuFocus(-1, optionCount);
    } else if (
      input.justPressed.right ||
      input.justPressed.down ||
      input.justPressed.dpadRight ||
      input.justPressed.dpadDown
    ) {
      this.moveMenuFocus(1, optionCount);
    }

    if (input.justPressed.confirm || input.justPressed.actionPrimary) {
      const idx = ((this.menuFocusIndex % optionCount) + optionCount) % optionCount;
      if (idx === 0) {
        if (!this.confirmNewRun(0)) {
          return;
        }
        this.audio.playUiConfirm();
        this.sim.startNewRun();
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.pointerLockAttempted = false;
      } else if (hasSavedRun && idx === 1) {
        this.audio.playUiConfirm();
        if (!this.sim.continueSavedRun()) {
          this.sim.startNewRun();
        }
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.pointerLockAttempted = false;
      } else {
        this.triggerReturnToLauncher();
      }
    } else if (input.justPressed.cancel) {
      if (this.confirmArmed !== null) {
        this.disarmConfirm();
        this.audio.playUiBack();
      } else {
        this.triggerReturnToLauncher();
      }
    }
  }

  private handlePauseInput(input: InputSnapshot): void {
    const optionCount = 3;
    if (
      input.justPressed.left ||
      input.justPressed.up ||
      input.justPressed.dpadLeft ||
      input.justPressed.dpadUp
    ) {
      this.moveMenuFocus(-1, optionCount);
    } else if (
      input.justPressed.right ||
      input.justPressed.down ||
      input.justPressed.dpadRight ||
      input.justPressed.dpadDown
    ) {
      this.moveMenuFocus(1, optionCount);
    }

    if (input.justPressed.actionSecondary) {
      const nextMuted = !this.audio.isMuted();
      this.audio.setMuted(nextMuted);
      if (!nextMuted) {
        this.audio.playUiConfirm();
      }
      return;
    }

    if (input.justPressed.cancel && !input.justPressed.pause && this.confirmArmed !== null) {
      this.disarmConfirm();
      this.audio.playUiBack();
      return;
    }

    if (input.justPressed.pause || input.justPressed.cancel) {
      this.audio.playUiBack();
      this.sim.setPaused(false);
      this.postTransitionGuardFrames = 2;
      this.pointerLockAttempted = false;
      return;
    }

    if (input.justPressed.confirm || input.justPressed.actionPrimary) {
      const idx = ((this.menuFocusIndex % optionCount) + optionCount) % optionCount;
      if (idx === 0) {
        this.audio.playUiConfirm();
        this.sim.setPaused(false);
        this.postTransitionGuardFrames = 2;
        this.pointerLockAttempted = false;
      } else if (idx === 1) {
        if (!this.confirmDestructiveOption("restart", 1)) {
          return;
        }
        this.audio.playUiConfirm();
        this.sim.resetRun();
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.pointerLockAttempted = false;
      } else {
        this.sim.saveToStorage();
        this.triggerReturnToLauncher();
      }
    }
  }

  /** Locked until the delay has passed and the button that was down when dying is let go. */
  private isDeathConfirmLocked(input: InputSnapshot): boolean {
    if (this.deathConfirmLockSeconds > 0) {
      return true;
    }
    if (this.deathConfirmNeedsRelease && !input.held.confirm && !input.held.actionPrimary) {
      this.deathConfirmNeedsRelease = false;
    }
    return this.deathConfirmNeedsRelease;
  }

  private handleDeathInput(input: InputSnapshot): void {
    const optionCount = 2;
    if (
      input.justPressed.left ||
      input.justPressed.up ||
      input.justPressed.dpadLeft ||
      input.justPressed.dpadUp
    ) {
      this.moveMenuFocus(-1, optionCount);
    } else if (
      input.justPressed.right ||
      input.justPressed.down ||
      input.justPressed.dpadRight ||
      input.justPressed.dpadDown
    ) {
      this.moveMenuFocus(1, optionCount);
    }

    if (this.isDeathConfirmLocked(input)) {
      return;
    }

    if (input.justPressed.confirm || input.justPressed.actionPrimary) {
      const idx = ((this.menuFocusIndex % optionCount) + optionCount) % optionCount;
      if (idx === 0) {
        this.audio.playUiConfirm();
        this.sim.respawnPlayer();
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.pointerLockAttempted = false;
      } else {
        this.sim.saveToStorage();
        this.triggerReturnToLauncher();
      }
    }
  }

  private handleAscendedInput(input: InputSnapshot): void {
    const optionCount = 3;
    if (
      input.justPressed.left ||
      input.justPressed.up ||
      input.justPressed.dpadLeft ||
      input.justPressed.dpadUp
    ) {
      this.moveMenuFocus(-1, optionCount);
    } else if (
      input.justPressed.right ||
      input.justPressed.down ||
      input.justPressed.dpadRight ||
      input.justPressed.dpadDown
    ) {
      this.moveMenuFocus(1, optionCount);
    }

    if (input.justPressed.cancel && this.confirmArmed !== null) {
      this.disarmConfirm();
      this.audio.playUiBack();
      return;
    }

    if (input.justPressed.confirm || input.justPressed.actionPrimary) {
      const idx = ((this.menuFocusIndex % optionCount) + optionCount) % optionCount;
      if (idx === 0) {
        this.audio.playUiConfirm();
        this.sim.continueSandbox();
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.pointerLockAttempted = false;
      } else if (idx === 1) {
        if (!this.confirmNewRun(1)) {
          return;
        }
        this.audio.playUiConfirm();
        this.sim.startNewRun();
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.pointerLockAttempted = false;
      } else {
        this.sim.saveToStorage();
        this.triggerReturnToLauncher();
      }
    }
  }

  private findSelectedTamedDino(selectionIndex: number): PrimalSnapshot["dinos"][number] | null {
    let seen = 0;
    const dinos = this.lastSnapshot.dinos;
    for (let i = 0; i < dinos.length; i += 1) {
      const d = dinos[i];
      if (!d || !d.tamed || d.aiState === "dead") continue;
      if (seen === selectionIndex) {
        return d;
      }
      seen += 1;
    }
    return null;
  }

  private countLivingTamedDinos(): number {
    let count = 0;
    const dinos = this.lastSnapshot.dinos;
    for (let i = 0; i < dinos.length; i += 1) {
      const d = dinos[i];
      if (d && d.tamed && d.aiState !== "dead") {
        count += 1;
      }
    }
    return count;
  }

  private getCodexTabItemCount(tab: CodexTab): number {
    if (tab === "craft") {
      return CRAFT_RECIPES.length;
    }
    if (tab === "blueprints") {
      return BLUEPRINT_SPECS.length;
    }
    if (tab === "dinos") {
      return this.countLivingTamedDinos();
    }
    return 0;
  }

  private clearArmedUnclaim(): void {
    if (this.hud.getArmedUnclaimDinoId() !== null) {
      this.hud.setArmedUnclaimDinoId(null);
    }
  }

  private handleUnclaimDinoStep(dinoId: string): boolean {
    if (this.hud.getArmedUnclaimDinoId() !== dinoId) {
      this.hud.setArmedUnclaimDinoId(dinoId);
      this.audio.playUiMove();
      return false;
    }
    this.hud.setArmedUnclaimDinoId(null);
    const ok = this.sim.unclaimDino(dinoId);
    if (ok) {
      this.containerColumn = "player";
      this.containerRowIndex = 0;
      this.hud.setContainerFocus("player", 0);
      return true;
    }
    this.audio.playUiBack();
    return false;
  }

  private computeCameraAimMoveToDistance(): number {
    const p = this.lastSnapshot.player;
    const minDist = 6;
    const maxDist = 36;
    if (p.pitch < -0.04) {
      const cosPitch = Math.cos(p.pitch);
      const dirX = Math.sin(p.yaw) * cosPitch;
      const dirY = Math.sin(p.pitch);
      const dirZ = Math.cos(p.yaw) * cosPitch;
      const eyeY =
        p.mountedDinoId === null && p.cameraView === "first-person"
          ? this.camera.position.y
          : p.y + this.currentEyeHeight;
      let prevD = 0;
      let prevDiff = eyeY - Math.max(sampleTerrainHeight(p.x, p.z), WATER_Y);
      for (let d = 1.5; d <= maxDist; d += 0.75) {
        const rx = p.x + dirX * d;
        const ry = eyeY + dirY * d;
        const rz = p.z + dirZ * d;
        const groundY = Math.max(sampleTerrainHeight(rx, rz), WATER_Y);
        const diff = ry - groundY;
        if (diff <= 0) {
          const span = prevDiff - diff;
          const frac = span > 1e-4 ? clamp01(prevDiff / span) : 1;
          const hitD = prevD + (d - prevD) * frac;
          const horizDist = hitD * cosPitch;
          return Math.max(minDist, Math.min(maxDist, horizDist));
        }
        prevD = d;
        prevDiff = diff;
      }
      return maxDist;
    }
    const upwardBoost = clamp01(p.pitch / 0.5);
    return Math.max(minDist, Math.min(maxDist, 16 + upwardBoost * (maxDist - 16)));
  }

  private getContainerResourceList(
    column: "player" | "container",
    snap: PrimalSnapshot,
  ): readonly ResourceId[] {
    const out = this.containerItemsScratch;
    out.length = 0;
    if (column === "player") {
      for (let i = 0; i < ALL_RESOURCE_IDS.length; i += 1) {
        const res = ALL_RESOURCE_IDS[i];
        if (res && snap.resources[res] > 0) {
          out.push(res);
        }
      }
      return out;
    }
    const active = snap.activeContainer;
    if (!active) {
      return out;
    }
    for (let i = 0; i < ALL_RESOURCE_IDS.length; i += 1) {
      const res = ALL_RESOURCE_IDS[i];
      if (res && (active.inventory[res] ?? 0) > 0) {
        out.push(res);
      }
    }
    return out;
  }

  private handleContainerTabInput(input: InputSnapshot): void {
    const active = this.lastSnapshot.activeContainer;
    if (!active) {
      this.sim.setCodexTab("craft");
      return;
    }

    const centerActions = getContainerCenterActions(this.lastSnapshot);
    const columns = centerActions.length > 0 ? CONTAINER_COLUMNS_3 : CONTAINER_COLUMNS_2;
    if (this.containerColumn === "center" && centerActions.length === 0) {
      this.clearArmedUnclaim();
      this.containerColumn = "player";
      this.containerRowIndex = 0;
      this.hud.setContainerFocus(this.containerColumn, this.containerRowIndex);
    }

    if (input.justPressed.left || input.justPressed.dpadLeft) {
      const colIdx = columns.indexOf(this.containerColumn);
      const nextIdx = Math.max(0, (colIdx >= 0 ? colIdx : 0) - 1);
      const nextCol = columns[nextIdx] ?? "player";
      if (nextCol !== this.containerColumn) {
        this.clearArmedUnclaim();
        this.containerColumn = nextCol;
        this.containerRowIndex = 0;
        this.hud.setContainerFocus(this.containerColumn, this.containerRowIndex);
        this.audio.playUiMove();
      }
      return;
    }
    if (input.justPressed.right || input.justPressed.dpadRight) {
      const colIdx = columns.indexOf(this.containerColumn);
      const nextIdx = Math.min(columns.length - 1, (colIdx >= 0 ? colIdx : 0) + 1);
      const nextCol = columns[nextIdx] ?? "container";
      if (nextCol !== this.containerColumn) {
        this.clearArmedUnclaim();
        this.containerColumn = nextCol;
        this.containerRowIndex = 0;
        this.hud.setContainerFocus(this.containerColumn, this.containerRowIndex);
        this.audio.playUiMove();
      }
      return;
    }

    if (this.containerColumn === "center") {
      const count = centerActions.length;
      if (count > 0 && this.containerRowIndex >= count) {
        this.clearArmedUnclaim();
        this.containerRowIndex = count - 1;
        this.hud.setContainerFocus(this.containerColumn, this.containerRowIndex);
      }

      if (input.justPressed.up || input.justPressed.dpadUp) {
        if (count > 0) {
          this.clearArmedUnclaim();
          this.containerRowIndex = (this.containerRowIndex - 1 + count) % count;
          this.hud.setContainerFocus(this.containerColumn, this.containerRowIndex);
          this.audio.playUiMove();
        }
        return;
      }
      if (input.justPressed.down || input.justPressed.dpadDown) {
        if (count > 0) {
          this.clearArmedUnclaim();
          this.containerRowIndex = (this.containerRowIndex + 1) % count;
          this.hud.setContainerFocus(this.containerColumn, this.containerRowIndex);
          this.audio.playUiMove();
        }
        return;
      }

      if (input.justPressed.actionTertiary && active.canToggleLit) {
        if (this.sim.toggleContainerPower(active.id)) {
          this.audio.playUiConfirm();
        } else {
          this.audio.playUiBack();
        }
        return;
      }

      if (input.justPressed.confirm || input.justPressed.actionPrimary) {
        const action = centerActions[this.containerRowIndex];
        if (!action) {
          return;
        }
        if (action.kind === "toggle-power") {
          if (this.sim.toggleContainerPower(action.containerId)) {
            this.audio.playUiConfirm();
          } else {
            this.audio.playUiBack();
          }
        } else if (action.kind === "craft-recipe") {
          const crafted = this.sim.craftRecipe(action.recipeId);
          if (crafted) {
            if (isStructurePlacementRecipe(action.recipeId)) {
              this.audio.playUiConfirm();
              this.postTransitionGuardFrames = 2;
              this.pointerLockAttempted = false;
            }
          } else {
            this.audio.playUiBack();
          }
        } else if (action.kind === "unclaim-dino") {
          this.handleUnclaimDinoStep(action.dinoId);
        } else {
          if (this.sim.allocateDinoStat(action.dinoId, action.stat)) {
            this.audio.playUiConfirm();
          } else {
            this.audio.playUiBack();
          }
        }
      }
      return;
    }

    const items = this.getContainerResourceList(this.containerColumn, this.lastSnapshot);
    if (items.length > 0 && this.containerRowIndex >= items.length) {
      this.containerRowIndex = items.length - 1;
      this.hud.setContainerFocus(this.containerColumn, this.containerRowIndex);
    }

    if (input.justPressed.up || input.justPressed.dpadUp) {
      if (items.length > 0) {
        this.clearArmedUnclaim();
        this.containerRowIndex = (this.containerRowIndex - 1 + items.length) % items.length;
        this.hud.setContainerFocus(this.containerColumn, this.containerRowIndex);
        this.audio.playUiMove();
      }
      return;
    }
    if (input.justPressed.down || input.justPressed.dpadDown) {
      if (items.length > 0) {
        this.clearArmedUnclaim();
        this.containerRowIndex = (this.containerRowIndex + 1) % items.length;
        this.hud.setContainerFocus(this.containerColumn, this.containerRowIndex);
        this.audio.playUiMove();
      }
      return;
    }

    if (input.justPressed.actionTertiary) {
      if (this.containerColumn === "player" && items.length > 0) {
        const res = items[this.containerRowIndex];
        if (res && this.sim.dropResource(res, 5)) {
          this.audio.playUiConfirm();
        } else {
          this.audio.playUiBack();
        }
        return;
      }
      if (active.canToggleLit) {
        if (this.sim.toggleContainerPower(active.id)) {
          this.audio.playUiConfirm();
        } else {
          this.audio.playUiBack();
        }
        return;
      }
    }

    const transferSingle = input.justPressed.confirm || input.justPressed.actionPrimary;
    const transferBulk = input.justPressed.actionSecondary;
    if ((transferSingle || transferBulk) && items.length > 0) {
      const res = items[this.containerRowIndex];
      if (res) {
        const qty = transferBulk ? 5 : 1;
        const delta = this.containerColumn === "player" ? qty : -qty;
        if (this.sim.transferContainerItem(active.id, res, delta)) {
          this.audio.playUiConfirm();
        } else {
          this.audio.playUiBack();
        }
      }
    }
  }

  private cancelWhistleWheel(): void {
    this.audio.playUiBack();
    this.sim.closeWhistleWheel();
    this.whistleWheelOpenedByHold = false;
    this.whistleHoldTimer = 0;
    this.postTransitionGuardFrames = 2;
    this.pointerLockAttempted = false;
  }

  private handleWhistleWheelInput(input: InputSnapshot): void {
    if (input.justPressed.pause || input.justPressed.cancel) {
      this.cancelWhistleWheel();
      return;
    }

    const currentOpt = this.lastSnapshot.whistleWheelSelection;
    let selected = currentOpt;
    let curIdx = WHISTLE_WHEEL_OPTIONS.indexOf(currentOpt);
    if (curIdx < 0) {
      curIdx = 0;
    }

    // Analog stick radial angle selection (Left or Right stick). A move stick that was already
    // pushed when the wheel opened is still walking, so it must return to neutral first.
    const moveStickPushed = Math.abs(input.moveX) + Math.abs(input.moveY) > 0.35;
    if (!moveStickPushed) {
      this.whistleMoveStickReady = true;
    }
    const useMoveStick = moveStickPushed && this.whistleMoveStickReady;
    const stickX = useMoveStick ? input.moveX : input.aimX;
    const stickY = useMoveStick ? input.moveY : input.aimY;
    const stickMag = Math.hypot(stickX, stickY);
    if (stickMag >= 0.45) {
      const rawAngle = Math.atan2(stickX, -stickY); // 0 = Up, clockwise positive
      const normAngle = (rawAngle + Math.PI * 2) % (Math.PI * 2);
      const sectorIdx =
        Math.floor((normAngle / (Math.PI * 2)) * WHISTLE_WHEEL_OPTIONS.length + 0.5) %
        WHISTLE_WHEEL_OPTIONS.length;
      const nextOpt = WHISTLE_WHEEL_OPTIONS[sectorIdx];
      this.whistleSelectionMade = true;
      if (nextOpt && nextOpt !== currentOpt) {
        selected = nextOpt;
        this.sim.setWhistleWheelSelection(nextOpt);
        this.audio.playUiMove();
      }
    } else if (
      input.justPressed.right ||
      input.justPressed.down ||
      input.justPressed.dpadRight ||
      input.justPressed.dpadDown
    ) {
      const nextOpt = WHISTLE_WHEEL_OPTIONS[(curIdx + 1) % WHISTLE_WHEEL_OPTIONS.length];
      if (nextOpt) {
        selected = nextOpt;
        this.whistleSelectionMade = true;
        this.sim.setWhistleWheelSelection(nextOpt);
        this.audio.playUiMove();
      }
    } else if (
      input.justPressed.left ||
      input.justPressed.up ||
      input.justPressed.dpadLeft ||
      input.justPressed.dpadUp
    ) {
      const nextOpt =
        WHISTLE_WHEEL_OPTIONS[
          (curIdx - 1 + WHISTLE_WHEEL_OPTIONS.length) % WHISTLE_WHEEL_OPTIONS.length
        ];
      if (nextOpt) {
        selected = nextOpt;
        this.whistleSelectionMade = true;
        this.sim.setWhistleWheelSelection(nextOpt);
        this.audio.playUiMove();
      }
    }

    const confirmed =
      input.justPressed.confirm ||
      input.justPressed.actionPrimary ||
      input.justPressed.triggerRight;
    const releasedHold = this.whistleWheelOpenedByHold && !input.held.dpadDown;
    if (releasedHold && !confirmed && !this.whistleSelectionMade) {
      // Opened and let go without choosing: leave the tribe's orders alone.
      this.cancelWhistleWheel();
      return;
    }
    if (releasedHold || confirmed) {
      this.sim.executeWhistleOption(
        selected,
        selected === "move-to" ? this.computeCameraAimMoveToDistance() : undefined,
      );
      this.audio.playUiConfirm();
      this.whistleWheelOpenedByHold = false;
      this.whistleHoldTimer = 0;
      this.postTransitionGuardFrames = 2;
      this.interactLockUntilRelease = true;
      this.pointerLockAttempted = false;
    }
  }

  private handleCodexInput(input: InputSnapshot): void {
    if (input.justPressed.pause || input.justPressed.cancel) {
      this.audio.playUiBack();
      this.clearArmedUnclaim();
      if (this.lastSnapshot.activeContainer !== null) {
        this.sim.closeContainer();
      }
      this.sim.closeCodex();
      this.postTransitionGuardFrames = 2;
      this.pointerLockAttempted = false;
      return;
    }

    const codexTab = this.sim.getCodexTab();
    const tabs =
      this.lastSnapshot.activeContainer !== null ? CODEX_TABS_WITH_CONTAINER : CODEX_TABS;
    if (input.justPressed.bumperLeft || input.justPressed.bumperRight) {
      this.clearArmedUnclaim();
      const curIdx = tabs.indexOf(codexTab);
      const safeIdx = curIdx >= 0 ? curIdx : 0;
      const delta = input.justPressed.bumperRight ? 1 : -1;
      const nextTab = tabs[(safeIdx + delta + tabs.length) % tabs.length] ?? "craft";
      this.sim.setCodexTab(nextTab);
      if (nextTab === "container") {
        this.hud.setContainerFocus(this.containerColumn, this.containerRowIndex);
      }
      this.audio.playUiMove();
      return;
    }

    // Xbox Gamepad RT 2-step Arm -> Confirm Unclaim on TRIBE DINOS tab (strictly gated to Xbox mode
    // so KBM MouseLeft clicks never collide, and handled before RT tool repair)
    if (
      codexTab === "dinos" &&
      this.getActiveInputMode() === "xbox" &&
      input.justPressed.triggerRight
    ) {
      const target = this.findSelectedTamedDino(this.sim.getCodexSelection());
      if (target) {
        this.handleUnclaimDinoStep(target.id);
      }
      return;
    }

    // Xbox Gamepad RT Tool Repair (gated strictly to Xbox mode so KBM MouseLeft clicks on buttons never collide)
    if (
      this.getActiveInputMode() === "xbox" &&
      input.justPressed.triggerRight &&
      this.sim.canRepairActiveTool()
    ) {
      if (this.sim.repairActiveTool()) {
        this.audio.playUiConfirm();
      } else {
        this.audio.playUiBack();
      }
      return;
    }

    if (codexTab === "container") {
      this.handleContainerTabInput(input);
      return;
    }

    // Xbox Gamepad & Keyboard TRIBE DINOS inventory & dino stat-leveling access (LT / Y opens selected dino container)
    if (
      codexTab === "dinos" &&
      (input.justPressed.triggerLeft || input.justPressed.actionTertiary)
    ) {
      const target = this.findSelectedTamedDino(this.sim.getCodexSelection());
      if (target) {
        this.clearArmedUnclaim();
        if (this.sim.openContainer(target.id)) {
          this.containerColumn = "player";
          this.containerRowIndex = 0;
          this.hud.setContainerFocus(this.containerColumn, this.containerRowIndex);
          this.audio.playUiConfirm();
        } else {
          this.audio.playUiBack();
        }
        return;
      }
    }

    // Xbox Gamepad & Keyboard Survivor Stat Point allocation (uses cached lastSnapshot: 0 extra getSnapshot calls)
    if (this.lastSnapshot.player.statPoints > 0) {
      if (input.justPressed.actionTertiary) {
        this.codexStatFocusIndex = (this.codexStatFocusIndex + 1) % ALL_PLAYER_STATS.length;
        this.hud.setCodexStatFocus(this.codexStatFocusIndex);
        this.audio.playUiMove();
        return;
      }
      if (input.justPressed.triggerLeft) {
        const stat = ALL_PLAYER_STATS[this.codexStatFocusIndex];
        if (stat && this.sim.allocateStat(stat)) {
          this.audio.playUiConfirm();
        } else {
          this.audio.playUiBack();
        }
        return;
      }
    }

    // Xbox Gamepad & Keyboard Drop Heaviest Resource (X / R) — overweight escape on Craft / Blueprints / Island tabs
    if (codexTab !== "dinos" && input.justPressed.actionSecondary) {
      if (this.sim.dropHeaviestResource(5)) {
        this.audio.playUiConfirm();
      } else {
        this.audio.playUiBack();
      }
      return;
    }

    const prevSel = this.sim.getCodexSelection();
    const itemCount = this.getCodexTabItemCount(codexTab);
    const cols = getCodexGridColumns(codexTab);
    let dRow = 0;
    let dCol = 0;
    if (input.justPressed.left || input.justPressed.dpadLeft) {
      dCol = -1;
    } else if (input.justPressed.right || input.justPressed.dpadRight) {
      dCol = 1;
    } else if (input.justPressed.up || input.justPressed.dpadUp) {
      dRow = -1;
    } else if (input.justPressed.down || input.justPressed.dpadDown) {
      dRow = 1;
    }
    const moved = dRow !== 0 || dCol !== 0;
    if (moved && itemCount > 0) {
      const nextSel = stepCodexGridSelection(prevSel, itemCount, cols, dRow, dCol);
      this.sim.setCodexSelection(nextSel);
    }
    const currentSel = this.sim.getCodexSelection();
    if (moved && currentSel !== prevSel) {
      if (codexTab === "dinos") {
        this.clearArmedUnclaim();
      }
      this.audio.playUiMove();
    }

    if (codexTab === "dinos" && input.justPressed.actionSecondary) {
      const target = this.findSelectedTamedDino(currentSel);
      if (target) {
        this.clearArmedUnclaim();
        const curStanceIdx = DINO_STANCE_CYCLE.indexOf(target.stance);
        const nextStance =
          DINO_STANCE_CYCLE[(curStanceIdx + 1) % DINO_STANCE_CYCLE.length] ?? "neutral";
        if (this.sim.setDinoStance(target.id, nextStance)) {
          this.audio.playUiConfirm();
        }
      }
      return;
    }

    if (input.justPressed.confirm || input.justPressed.actionPrimary) {
      if (codexTab === "craft") {
        const recipe = CRAFT_RECIPES[currentSel];
        if (recipe) {
          const ok = this.sim.craftRecipe(recipe.id);
          if (ok) {
            if (isStructurePlacementRecipe(recipe.id)) {
              this.audio.playUiConfirm();
              this.postTransitionGuardFrames = 2;
              this.pointerLockAttempted = false;
            }
          } else {
            this.audio.playUiBack();
          }
        }
      } else if (codexTab === "blueprints") {
        const spec = BLUEPRINT_SPECS[currentSel];
        if (spec) {
          if (!this.sim.unlockBlueprint(spec.id)) {
            this.audio.playUiBack();
          }
        }
      } else if (codexTab === "dinos") {
        const target = this.findSelectedTamedDino(currentSel);
        if (target) {
          this.clearArmedUnclaim();
          const nextOrder = target.whistleOrder === "follow" ? "stay" : "follow";
          this.sim.commandDino(target.id, nextOrder);
          this.audio.playUiConfirm();
        }
      }
    }
  }

  private handleGameplayFrame(input: InputSnapshot, dtSeconds: number, guarded: boolean): void {
    // Pause / Cancel placement / Codex toggle / Modular placement tier cycle
    const placementKind = this.sim.getPlacementKind();
    const isUnderwater = this.lastSnapshot.player.underwater;
    const isInWater = this.lastSnapshot.player.inWater;
    const waterDepth =
      WATER_Y - sampleTerrainHeight(this.lastSnapshot.player.x, this.lastSnapshot.player.z);
    const inDeepWater = isUnderwater || (isInWater && waterDepth >= DEEP_WATER_MIN_DEPTH);
    const mountedId = this.sim.getMountedDinoId();
    const mounted = mountedId !== null;
    let mountedDino: PrimalSnapshot["dinos"][number] | undefined;
    if (mountedId !== null) {
      for (let i = 0; i < this.lastSnapshot.dinos.length; i += 1) {
        const d = this.lastSnapshot.dinos[i];
        if (d?.id === mountedId) {
          mountedDino = d;
          break;
        }
      }
    }
    const mountedFlying = Boolean(mountedDino?.flying);
    const mountedFlyer = mountedFlying || mountedDino?.species === "pteranodon";

    let cyclePlacementTierPressed = false;
    if (!guarded) {
      if (placementKind !== null && (input.justPressed.pause || input.justPressed.cancel)) {
        this.sim.cancelPlacement();
        this.postTransitionGuardFrames = 2;
        this.audio.playUiBack();
        return;
      }
      if (input.justPressed.pause) {
        this.sim.setPaused(true);
        this.menuFocusIndex = 0;
        this.postTransitionGuardFrames = 2;
        this.audio.playUiBack();
        return;
      }
      if (
        placementKind !== null &&
        isModularPlacementKind(placementKind) &&
        input.justPressed.dpadUp
      ) {
        cyclePlacementTierPressed = true;
      } else if (
        input.justPressed.dpadUp ||
        (!inDeepWater && !mountedFlying && input.justPressed.cancel)
      ) {
        this.sim.openCodex();
        this.hud.setCodexStatFocus(this.codexStatFocusIndex);
        this.postTransitionGuardFrames = 2;
        this.audio.playUiConfirm();
        return;
      }
    }

    const activeTool = this.sim.getActiveTool();
    if (activeTool !== this.lastActiveTool) {
      this.lastActiveTool = activeTool;
      this.aimDrawProgress = 0;
      this.bowDrawSoundPlayed = false;
    }

    const canAimZoom =
      !mounted &&
      placementKind === null &&
      (activeTool === "tranq-bow" || activeTool === "crossbow" || activeTool === "slingshot");
    this.aimingDownSights = !guarded && canAimZoom && input.held.triggerLeft;

    const effectiveDt = this.frozen ? 0 : dtSeconds;

    // Smooth ADS bow/crossbow/slingshot draw tension (0..1) + bow-draw sound onset
    if (this.aimingDownSights) {
      if (!this.bowDrawSoundPlayed && this.aimDrawProgress < 0.08) {
        this.bowDrawSoundPlayed = true;
        this.audio.playBowDraw();
      }
      this.aimDrawProgress = Math.min(1, this.aimDrawProgress + Math.max(dtSeconds, 0) * 2.4);
    } else {
      this.aimDrawProgress = Math.max(0, this.aimDrawProgress - Math.max(dtSeconds, 0) * 6.0);
      if (this.aimDrawProgress <= 0.01) {
        this.bowDrawSoundPlayed = false;
      }
    }

    const aimScale = this.aimingDownSights ? 0.6 : 1;
    const lookYawDelta =
      (this.pendingMouseYaw + input.aimX * STICK_YAW_SPEED * Math.max(effectiveDt, 0)) * aimScale;
    const lookPitchDelta =
      (this.pendingMousePitch - input.aimY * STICK_PITCH_SPEED * Math.max(effectiveDt, 0)) *
      aimScale;
    this.pendingMouseYaw = 0;
    this.pendingMousePitch = 0;

    let hotbarDelta = 0;
    let rotatePlacementDelta = 0;
    if (!guarded) {
      if (placementKind !== null) {
        if (
          input.justPressed.bumperRight ||
          input.justPressed.dpadRight ||
          input.justPressed.triggerLeft ||
          input.justPressed.actionSecondary
        ) {
          rotatePlacementDelta = 1;
        } else if (
          input.justPressed.bumperLeft ||
          input.justPressed.dpadLeft ||
          input.justPressed.actionTertiary
        ) {
          rotatePlacementDelta = -1;
        }
      } else {
        if (!mounted && (input.justPressed.bumperRight || input.justPressed.dpadRight)) {
          hotbarDelta = 1;
        } else if (input.justPressed.dpadLeft) {
          hotbarDelta = -1;
        }
      }
    }

    // Conflict-free camera view chord (LB/Shift + DpadDown/3) vs Whistle tap / Hold >= 0.28s Radial Wheel
    const toggleCameraPressed = !guarded && input.held.bumperLeft && input.justPressed.dpadDown;
    let whistlePressed = false;
    if (!guarded && !toggleCameraPressed) {
      if (input.held.dpadDown && !input.held.bumperLeft) {
        this.whistleHoldTimer += Math.max(dtSeconds, FIXED_STEP_SECONDS * 0.5);
        if (this.whistleHoldTimer >= WHISTLE_HOLD_THRESHOLD_SEC) {
          this.whistleHoldTimer = 0;
          this.whistleWheelOpenedByHold = true;
          this.whistleSelectionMade = false;
          this.whistleMoveStickReady = Math.abs(input.moveX) + Math.abs(input.moveY) <= 0.35;
          this.sim.openWhistleWheel();
          this.audio.playUiConfirm();
          this.postTransitionGuardFrames = 2;
          return;
        }
      } else if (input.justPressed.dpadDown && !input.held.bumperLeft) {
        // Single-frame quick tap without held state -> immediate quick whistle
        whistlePressed = true;
        this.whistleHoldTimer = 0;
      } else if (this.whistleHoldTimer > 0) {
        // Released before hold threshold -> quick whistle
        whistlePressed = true;
        this.whistleHoldTimer = 0;
      }
    } else {
      this.whistleHoldTimer = 0;
    }

    // Y / Q on a demolishable structure: a hold demolishes (the simulation times it), a short tap
    // still mounts or feeds. X / R never demolishes.
    const prompt = this.lastSnapshot.prompt;
    const promptKind = prompt.kind;
    const onFoot = !guarded && !mounted && placementKind === null;
    const canDemolish = onFoot && isDemolishPrompt(prompt);

    // Crouch toggle: strictly LB + Y / Shift + Q on dry land (decoupled from missed X / R Interact!)
    const crouchChord =
      onFoot &&
      !isInWater &&
      input.held.bumperLeft &&
      promptKind !== "mount-dino" &&
      promptKind !== "tame-dino" &&
      input.justPressed.actionTertiary;

    let mountOrSedativePressed = false;
    if (onFoot && input.justPressed.actionTertiary && !crouchChord) {
      if (canDemolish && input.held.actionTertiary) {
        this.demolishPressActive = true;
        this.demolishPressSeconds = 0;
      } else {
        mountOrSedativePressed = true;
      }
    } else if (!guarded && mounted && input.justPressed.actionTertiary) {
      mountOrSedativePressed = true;
    }
    if (this.demolishPressActive) {
      if (!onFoot) {
        this.demolishPressActive = false;
      } else if (input.held.actionTertiary) {
        this.demolishPressSeconds += Math.max(dtSeconds, 0);
      } else {
        mountOrSedativePressed = this.demolishPressSeconds <= DEMOLISH_TAP_MAX_SECONDS;
        this.demolishPressActive = false;
      }
    }
    const demolishHeld = this.demolishPressActive && canDemolish;

    // LB + X / Shift + R opens a container only when the prompt itself has no use for X. Sprinting
    // holds the same bumper, so every real prompt must still react to a plain interact.
    const promptUsesInteract =
      hasPromptAction(prompt, "interact") ||
      (promptKind !== "none" && promptKind !== "demolish-structure");
    const openContainerPressed =
      onFoot &&
      canDemolish &&
      !promptUsesInteract &&
      input.held.bumperLeft &&
      input.justPressed.actionSecondary &&
      hasContainerNearPlayer(this.lastSnapshot);

    const specialPressed =
      !guarded && mounted && (input.justPressed.triggerLeft || input.justPressed.bumperRight);

    const primaryBlocked = guarded || this.interactLockUntilRelease;
    const simInput: SimInputFrame = {
      moveX: input.moveX,
      moveY: input.moveY,
      lookYawDelta,
      lookPitchDelta,
      sprint: input.held.bumperLeft || input.held.stickLeft,
      jumpPressed: !guarded && (input.justPressed.actionPrimary || input.justPressed.confirm),
      jumpHeld: !guarded && (input.held.actionPrimary || input.held.confirm),
      diveHeld:
        !guarded &&
        ((!mounted && inDeepWater && input.held.cancel) || (mountedFlyer && input.held.cancel)),
      crouchPressed: crouchChord,
      primaryHeld: !primaryBlocked && input.held.triggerRight,
      primaryPressed: !primaryBlocked && input.justPressed.triggerRight,
      secondaryHeld: !guarded && placementKind === null && input.held.triggerLeft,
      secondaryPressed: !guarded && placementKind === null && input.justPressed.triggerLeft,
      specialPressed,
      interactPressed:
        !guarded &&
        placementKind === null &&
        (mounted || !canDemolish || promptUsesInteract) &&
        input.justPressed.actionSecondary,
      openContainerPressed,
      mountOrSedativePressed,
      hotbarDelta,
      whistlePressed,
      rotatePlacementDelta,
      cyclePlacementTierPressed,
      demolishHeld,
      toggleCameraPressed,
      aimDrawProgress: this.aimDrawProgress,
    };

    if (!this.frozen && effectiveDt > 0) {
      this.sim.step(effectiveDt, simInput);
    } else {
      if (hotbarDelta !== 0) {
        const nextSlot =
          (this.sim.getSelectedSlot() + hotbarDelta + HOTBAR_SLOT_COUNT) % HOTBAR_SLOT_COUNT;
        this.sim.selectHotbarSlot(nextSlot);
      }
      if (rotatePlacementDelta !== 0) {
        this.sim.rotatePlacement(rotatePlacementDelta);
      }
      if (cyclePlacementTierPressed) {
        this.sim.cyclePlacementTier();
      }
      if (toggleCameraPressed) {
        this.sim.toggleCameraView();
      }
    }
  }

  /** Feeds every solid near the solver's segment or point into it. */
  private addCameraSolids(
    snap: PrimalSnapshot,
    x: number,
    z: number,
    range: number,
    ignoredDinoId: string | null,
    dinosOnly: boolean,
  ): void {
    this.addCameraDinos(snap, x, z, range, ignoredDinoId);
    if (dinosOnly) {
      return;
    }
    const solver = this.cameraSolver;

    for (let i = 0; i < snap.structures.length; i += 1) {
      const st = snap.structures[i];
      if (!st || Math.abs(st.x - x) > range + 3 || Math.abs(st.z - z) > range + 3) continue;
      switch (st.kind) {
        case "wall":
          solver.addBox(
            st.x,
            st.z,
            st.yaw,
            WALL_HALF_WIDTH,
            WALL_HALF_THICKNESS,
            st.y,
            st.y + WALL_HEIGHT,
          );
          break;
        case "doorframe":
          if (st.doorOpen) {
            for (let side = -1; side <= 1; side += 2) {
              solver.addBox(
                st.x,
                st.z,
                st.yaw,
                DOOR_PIER_HALF_WIDTH,
                WALL_HALF_THICKNESS,
                st.y,
                st.y + WALL_HEIGHT,
                0,
                side * DOOR_PIER_OFFSET,
              );
            }
            solver.addBox(
              st.x,
              st.z,
              st.yaw,
              DOOR_PIER_OFFSET,
              WALL_HALF_THICKNESS,
              st.y + DOOR_HEADER_Y,
              st.y + WALL_HEIGHT,
            );
          } else {
            solver.addBox(
              st.x,
              st.z,
              st.yaw,
              WALL_HALF_WIDTH,
              WALL_HALF_THICKNESS,
              st.y,
              st.y + WALL_HEIGHT,
            );
          }
          break;
        case "roof":
          solver.addBox(
            st.x,
            st.z,
            st.yaw,
            WALL_HALF_WIDTH,
            WALL_HALF_WIDTH,
            st.y - 0.11,
            st.y + 0.22,
          );
          break;
        case "foundation":
          solver.addBox(
            st.x,
            st.z,
            st.yaw,
            WALL_HALF_WIDTH,
            WALL_HALF_WIDTH,
            st.y - 0.5,
            st.y + 0.36,
          );
          break;
        case "thatch-hut":
          solver.addBox(st.x, st.z, st.yaw, 1.6, 1.6, st.y, st.y + 3.3, 0, 0, true);
          break;
        case "wood-shelter":
          solver.addBox(st.x, st.z, st.yaw, 2.3, 2.15, st.y, st.y + 3.45, 0, 0, true);
          break;
        case "refining-forge":
          solver.addBox(st.x, st.z, st.yaw, 0.91, 0.96, st.y, st.y + 2.15);
          break;
        case "smithy":
          solver.addBox(st.x, st.z, st.yaw, 0.97, 0.63, st.y, st.y + 1.45);
          break;
        default:
          break;
      }
    }

    for (let i = 0; i < snap.nodes.length; i += 1) {
      const node = snap.nodes[i];
      if (!node || node.depleted || (node.kind !== "boulder" && node.kind !== "metal-node")) {
        continue;
      }
      if (Math.abs(node.x - x) > range + 3 || Math.abs(node.z - z) > range + 3) continue;
      // The model is wider than its collider at the base and tapers towards the top.
      solver.addPillar(node.x, node.z, 1.35 * node.scale, node.y - 1, node.y + 1.95 * node.scale);
    }

    if (Math.hypot(OBELISK_POS.x - x, OBELISK_POS.z - z) <= range + OBELISK_CAMERA_RADIUS) {
      const baseY = sampleTerrainHeight(OBELISK_POS.x, OBELISK_POS.z);
      solver.addPillar(
        OBELISK_POS.x,
        OBELISK_POS.z,
        OBELISK_CAMERA_RADIUS,
        baseY - 1,
        baseY + OBELISK_CAMERA_HEIGHT,
      );
    }

    if (
      Math.hypot(ARTIFACT_CAVE_SPEC.entranceX - x, ARTIFACT_CAVE_SPEC.entranceZ - z) <=
      CAVE_CULL_RANGE_M
    ) {
      for (let i = 0; i + 2 < CAVE_WALL_CIRCLES.length; i += 3) {
        const wallX = CAVE_WALL_CIRCLES[i] ?? 0;
        const wallZ = CAVE_WALL_CIRCLES[i + 1] ?? 0;
        const baseY = sampleTerrainHeight(wallX, wallZ);
        solver.addPillar(wallX, wallZ, CAVE_WALL_CIRCLES[i + 2] ?? 0, baseY - 1, baseY + 7);
      }
    }
  }

  private addCameraDinos(
    snap: PrimalSnapshot,
    x: number,
    z: number,
    range: number,
    ignoredDinoId: string | null,
  ): void {
    const solver = this.cameraSolver;
    for (let i = 0; i < snap.dinos.length; i += 1) {
      const d = snap.dinos[i];
      if (!d || d.id === ignoredDinoId) continue;
      if (Math.abs(d.x - x) > range + 8 || Math.abs(d.z - z) > range + 8) continue;
      const shape = DINO_BODY_SHAPES[d.species];
      const scale = d.isBoss ? BOSS_BODY_SCALE : 1;
      const width = shape.halfWidth * scale;
      const length = shape.halfLength * scale;
      const height = shape.height * scale;
      if (d.aiState === "dead" || d.aiState === "unconscious") {
        solver.addBox(d.x, d.z, d.yaw, width * 1.5, length * 0.85, d.y, d.y + height * 0.55);
        continue;
      }
      // Torso, head and tail: one box around the whole animal would block mostly thin air.
      const yaw = d.yaw;
      solver.addBox(
        d.x,
        d.z,
        yaw,
        width * 0.9,
        length * 0.42,
        d.y + height * shape.belly,
        d.y + height * 0.94,
        length * 0.08,
      );
      solver.addBox(
        d.x,
        d.z,
        yaw,
        width * 0.55,
        length * 0.25,
        d.y + height * 0.42,
        d.y + height,
        length * 0.75,
      );
      solver.addBox(
        d.x,
        d.z,
        yaw,
        width * 0.4,
        length * 0.3,
        d.y + height * 0.3,
        d.y + height * 0.66,
        -length * 0.64,
      );
    }
  }

  /**
   * Shortens the boom from the pivot to the desired chase position until nothing solid is in the
   * way, then steps around tree trunks and rises out of any body that still surrounds the camera.
   * The result lands in `SCRATCH_CAMERA_POS`.
   */
  private resolveChaseCamera(
    snap: PrimalSnapshot,
    pivotX: number,
    pivotY: number,
    pivotZ: number,
    dt: number,
    snapToTarget: boolean,
    ownMountId: string | null,
    ownMountTopY: number,
    ownMountRadius: number,
  ): void {
    const solver = this.cameraSolver;
    const boomX = this.chaseCamX - pivotX;
    const boomY = this.chaseCamY - pivotY;
    const boomZ = this.chaseCamZ - pivotZ;
    const range = Math.hypot(boomX, boomZ);

    solver.beginSegment(pivotX, pivotY, pivotZ, this.chaseCamX, this.chaseCamY, this.chaseCamZ);
    solver.addTerrain();
    this.addCameraSolids(snap, pivotX, pivotZ, range, ownMountId, false);
    const hard = solver.hardRatio;
    const target = Math.min(hard, solver.softRatio);
    if (snapToTarget) {
      this.boomRatio = target;
    } else if (hard < this.boomRatio) {
      this.boomRatio =
        this.boomRatio - hard <= CAMERA_INSTANT_RATIO_STEP
          ? hard
          : this.boomRatio + (hard - this.boomRatio) * easeFactor(CAMERA_PULL_IN_RATE, dt);
    } else {
      const rate = target < this.boomRatio ? CAMERA_SOFT_IN_RATE : CAMERA_RELEASE_RATE;
      this.boomRatio = Math.min(
        hard,
        this.boomRatio + (target - this.boomRatio) * easeFactor(rate, dt),
      );
    }

    const ratio = this.boomRatio;
    let camX = pivotX + boomX * ratio;
    let camY = pivotY + boomY * ratio;
    let camZ = pivotZ + boomZ * ratio;

    // A short boom must not end inside the survivor's head or the back of the own mount.
    const closeness = clamp01((ownMountRadius + 1.1 - range * ratio) / 1.1);
    camY += Math.max(0, ownMountTopY + 0.5 - camY) * closeness;

    this.updateTrunkPush(snap, camX, camZ, dt, snapToTarget);
    camX += this.trunkPushX;
    camZ += this.trunkPushZ;

    solver.beginPoint(camX, camY, camZ);
    this.addCameraSolids(snap, camX, camZ, 1, ownMountId, false);
    const liftTarget = Math.min(CAMERA_MAX_LIFT_M, solver.lift);
    this.cameraLift = snapToTarget
      ? liftTarget
      : this.cameraLift +
        (liftTarget - this.cameraLift) *
          easeFactor(liftTarget > this.cameraLift ? CAMERA_PULL_IN_RATE : CAMERA_RELEASE_RATE, dt);
    camY = Math.max(camY + this.cameraLift, sampleTerrainHeight(camX, camZ) + 0.5);

    SCRATCH_CAMERA_POS.set(camX, camY, camZ);
  }

  /**
   * Tree trunks are too thin to pull the whole boom in for: the camera slides around them. The
   * offset grows linearly from the outer ring, so passing a trunk never causes a step.
   */
  private updateTrunkPush(
    snap: PrimalSnapshot,
    camX: number,
    camZ: number,
    dt: number,
    snapToTarget: boolean,
  ): void {
    let pushX = 0;
    let pushZ = 0;
    for (let i = 0; i < snap.nodes.length; i += 1) {
      const node = snap.nodes[i];
      if (!node || node.depleted || node.kind !== "palm-tree") continue;
      const dx = camX - node.x;
      const dz = camZ - node.z;
      if (Math.abs(dx) > 3 || Math.abs(dz) > 3) continue;
      const inner =
        getResourceColliderRadius(node.kind, node.x, node.z, node.scale) + CAMERA_HARD_PAD_M;
      const outer = inner + CAMERA_SOFT_PAD_M;
      const dist = Math.hypot(dx, dz);
      if (dist >= outer) continue;
      const push = inner * (1 - dist / outer);
      pushX += dist > 1e-3 ? (dx / dist) * push : push;
      pushZ += dist > 1e-3 ? (dz / dist) * push : 0;
    }
    for (let i = 0; i < snap.beacons.length; i += 1) {
      const beacon = snap.beacons[i];
      if (!beacon?.landed) continue;
      const dx = camX - beacon.x;
      const dz = camZ - beacon.z;
      const inner = BEACON_CAMERA_RADIUS + CAMERA_HARD_PAD_M;
      const outer = inner + CAMERA_SOFT_PAD_M;
      const dist = Math.hypot(dx, dz);
      if (dist >= outer || dist <= 1e-3) continue;
      const push = inner * (1 - dist / outer);
      pushX += (dx / dist) * push;
      pushZ += (dz / dist) * push;
    }
    const alpha = snapToTarget ? 1 : easeFactor(CAMERA_PULL_IN_RATE, dt);
    this.trunkPushX += (pushX - this.trunkPushX) * alpha;
    this.trunkPushZ += (pushZ - this.trunkPushZ) * alpha;
  }

  /** Steps the first-person eye out of a dinosaur that still overlaps the survivor. */
  private updateEyePush(
    snap: PrimalSnapshot,
    eyeX: number,
    eyeY: number,
    eyeZ: number,
    dt: number,
  ): void {
    const solver = this.cameraSolver;
    solver.beginPoint(eyeX, eyeY, eyeZ);
    this.addCameraSolids(snap, eyeX, eyeZ, 1, null, true);
    let pushX = solver.pushX;
    let pushZ = solver.pushZ;
    const length = Math.hypot(pushX, pushZ);
    if (length > 1e-3) {
      const limit = Math.min(1, EYE_CLEARANCE_MAX_PUSH_M / length);
      pushX *= limit;
      pushZ *= limit;
      // Never trade a dinosaur for the inside of a wall, a rock or a hillside.
      solver.beginSegment(eyeX, eyeY, eyeZ, eyeX + pushX, eyeY, eyeZ + pushZ);
      solver.addTerrain();
      this.addCameraSolids(snap, eyeX, eyeZ, EYE_CLEARANCE_MAX_PUSH_M, null, false);
      pushX *= solver.hardRatio;
      pushZ *= solver.hardRatio;
    }
    const alpha = dt <= 0 ? 1 : easeFactor(length > 1e-3 ? CAMERA_PULL_IN_RATE : 8, dt);
    this.eyePushX += (pushX - this.eyePushX) * alpha;
    this.eyePushZ += (pushZ - this.eyePushZ) * alpha;
  }

  private syncCamera(snapshot: PrimalSnapshot, dtSeconds: number): void {
    const dt = Number.isFinite(dtSeconds) ? Math.max(0, Math.min(0.1, dtSeconds)) : 0;

    // 0. Stage 5 wide-FOV 360° shader warmup behind opaque loading overlay (Pass 1 +Z, Pass 2 -Z)
    if (this.shaderWarmupPass > 0) {
      const warmupX = 3.6;
      const warmupZ = -69.5;
      const warmupY = Math.max(sampleTerrainHeight(warmupX, warmupZ) + 2.35, 4.35);
      this.camera.upVector.set(0, 1, 0);
      this.camera.position.set(warmupX, warmupY, warmupZ);
      this.camera.rotation.set(0, this.shaderWarmupPass === 2 ? Math.PI : 0, 0);
      this.camera.fov = SHADER_WARMUP_FOV;
      return;
    }

    // 1. Title screen scenic framing: clean palm-free sightline up South Beach toward the Green Obelisk
    if (snapshot.mode === "title") {
      this.chaseCamInitialized = false;
      if (!this.frozen && !this.debugPanelPaused) {
        this.titleOrbitPhase = (this.titleOrbitPhase + dt * 0.12) % (Math.PI * 200);
      }
      const camX = 3.6 + Math.sin(this.titleOrbitPhase) * 1.1;
      const camZ = -69.5 + (Math.cos(this.titleOrbitPhase) - 1) * 0.7;
      const camY = Math.max(sampleTerrainHeight(camX, camZ) + 2.35, 4.35);
      this.camera.upVector.set(0, 1, 0);
      this.camera.position.set(camX, camY, camZ);
      this.camera.setTarget(SCRATCH_TITLE_TARGET);
      this.camera.fov = BASE_CAMERA_FOV;
      return;
    }

    // Update camera shake decay
    let shakePitch = 0;
    let shakeYaw = 0;
    let shakeRoll = 0;
    if (this.shakeTime > 0 && !this.frozen && snapshot.mode === "playing") {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const decay =
        this.shakeIntensity * (this.shakeTime > 0 ? Math.min(1, this.shakeTime * 5) : 0);
      const t = this.shakeTime * 46;
      shakePitch = Math.sin(t * 1.3) * decay;
      shakeYaw = Math.cos(t * 1.7) * decay * 0.7;
      shakeRoll = Math.sin(t * 2.1) * decay * 0.8;
      if (this.shakeTime === 0) {
        this.shakeIntensity = 0;
      }
    }

    // 2. Third-person mounted dinosaur chase camera
    const mountedId = snapshot.player.mountedDinoId;
    if (mountedId !== null) {
      let mount: PrimalSnapshot["dinos"][number] | null = null;
      for (let i = 0; i < snapshot.dinos.length; i += 1) {
        const d = snapshot.dinos[i];
        if (d?.id === mountedId) {
          mount = d;
          break;
        }
      }
      if (mount) {
        const spec = DINO_SPECIES_SPECS[mount.species];
        const yaw = snapshot.player.yaw;
        const clampedPitch = Math.max(-0.55, Math.min(0.45, snapshot.player.pitch));
        const pivotY = mount.y + spec.height * 0.68;
        const horizDist = spec.cameraDistance * Math.cos(clampedPitch);
        const desiredX = mount.x - Math.sin(yaw) * horizDist;
        const desiredZ = mount.z - Math.cos(yaw) * horizDist;
        const rawY =
          pivotY + spec.height * 0.36 - Math.sin(clampedPitch) * spec.cameraDistance * 0.6;
        const desiredY = Math.max(sampleTerrainHeight(desiredX, desiredZ) + 0.65, rawY);

        const snapCamera = !this.chaseCamInitialized || dt <= 0;
        if (snapCamera) {
          this.chaseCamX = desiredX;
          this.chaseCamY = desiredY;
          this.chaseCamZ = desiredZ;
          this.chaseCamInitialized = true;
        } else {
          const alpha = Math.min(1, dt * 10);
          this.chaseCamX += (desiredX - this.chaseCamX) * alpha;
          this.chaseCamY += (desiredY - this.chaseCamY) * alpha;
          this.chaseCamZ += (desiredZ - this.chaseCamZ) * alpha;
          this.chaseCamY = Math.max(
            sampleTerrainHeight(this.chaseCamX, this.chaseCamZ) + 0.65,
            this.chaseCamY,
          );
        }

        const fovTarget = mount.flying ? FLIGHT_CAMERA_FOV : MOUNTED_CAMERA_FOV;
        const fovAlpha = dt <= 0 ? 1 : Math.min(1, dt * 8);
        this.currentFov += (fovTarget - this.currentFov) * fovAlpha;
        this.camera.fov = this.currentFov;

        this.camera.upVector.set(0, 1, 0);
        const body = DINO_BODY_SHAPES[mount.species];
        const mountTopY = mount.y + body.height;
        this.resolveChaseCamera(
          snapshot,
          mount.x,
          mountTopY + 0.35,
          mount.z,
          dt,
          snapCamera,
          mountedId,
          mountTopY,
          body.halfLength * 0.8,
        );
        this.camera.position.set(
          SCRATCH_CAMERA_POS.x + shakeYaw * 2.2,
          SCRATCH_CAMERA_POS.y + shakePitch * 2.2,
          SCRATCH_CAMERA_POS.z,
        );
        SCRATCH_CHASE_TARGET.set(
          mount.x + Math.sin(yaw) * 4.5,
          pivotY + 0.4,
          mount.z + Math.cos(yaw) * 4.5,
        );
        this.camera.setTarget(SCRATCH_CHASE_TARGET);
        return;
      }
    }

    // 3. Third-person on-foot over-the-shoulder chase camera
    if (snapshot.player.cameraView === "third-person") {
      const yaw = snapshot.player.yaw;
      const clampedPitch = Math.max(-0.55, Math.min(0.45, snapshot.player.pitch));
      const rightX = Math.cos(yaw);
      const rightZ = -Math.sin(yaw);
      const pivotY = snapshot.player.y + 1.55;
      const horizDist = THIRD_PERSON_CAMERA_DIST * Math.cos(clampedPitch);
      const desiredX =
        snapshot.player.x - Math.sin(yaw) * horizDist + rightX * THIRD_PERSON_SHOULDER_OFFSET;
      const desiredZ =
        snapshot.player.z - Math.cos(yaw) * horizDist + rightZ * THIRD_PERSON_SHOULDER_OFFSET;
      const rawY = pivotY + 0.55 - Math.sin(clampedPitch) * THIRD_PERSON_CAMERA_DIST * 0.65;
      const desiredY = Math.max(sampleTerrainHeight(desiredX, desiredZ) + 0.65, rawY);

      const snapCamera = !this.chaseCamInitialized || dt <= 0;
      if (snapCamera) {
        this.chaseCamX = desiredX;
        this.chaseCamY = desiredY;
        this.chaseCamZ = desiredZ;
        this.chaseCamInitialized = true;
      } else {
        const alpha = Math.min(1, dt * 12);
        this.chaseCamX += (desiredX - this.chaseCamX) * alpha;
        this.chaseCamY += (desiredY - this.chaseCamY) * alpha;
        this.chaseCamZ += (desiredZ - this.chaseCamZ) * alpha;
        this.chaseCamY = Math.max(
          sampleTerrainHeight(this.chaseCamX, this.chaseCamZ) + 0.65,
          this.chaseCamY,
        );
      }

      const targetFov =
        this.aimingDownSights && snapshot.mode === "playing" && snapshot.activeOverlay === "none"
          ? AIM_CAMERA_FOV
          : BASE_CAMERA_FOV;
      const fovAlpha = dt <= 0 ? 1 : Math.min(1, dt * 10);
      this.currentFov += (targetFov - this.currentFov) * fovAlpha;
      this.camera.fov = this.currentFov;

      this.camera.upVector.set(0, 1, 0);
      this.resolveChaseCamera(
        snapshot,
        snapshot.player.x,
        pivotY,
        snapshot.player.z,
        dt,
        snapCamera,
        null,
        snapshot.player.y + 1.8,
        0,
      );
      this.camera.position.set(
        SCRATCH_CAMERA_POS.x + shakeYaw * 1.4,
        SCRATCH_CAMERA_POS.y + shakePitch * 1.4,
        SCRATCH_CAMERA_POS.z,
      );
      SCRATCH_CHASE_TARGET.set(
        snapshot.player.x + Math.sin(yaw) * 4.2 + rightX * 0.25,
        pivotY + Math.sin(clampedPitch) * 1.4,
        snapshot.player.z + Math.cos(yaw) * 4.2 + rightZ * 0.25,
      );
      this.camera.setTarget(SCRATCH_CHASE_TARGET);
      return;
    }

    // 4. First-person on-foot camera
    this.chaseCamInitialized = false;
    const movedDist = Math.hypot(
      snapshot.player.x - this.prevPlayerX,
      snapshot.player.z - this.prevPlayerZ,
    );
    this.prevPlayerX = snapshot.player.x;
    this.prevPlayerZ = snapshot.player.z;

    let bobX = 0;
    let bobY = 0;
    if (
      snapshot.mode === "playing" &&
      snapshot.activeOverlay === "none" &&
      snapshot.player.onGround &&
      !this.frozen &&
      dt > 0
    ) {
      const speedEst = movedDist / Math.max(0.001, dt);
      if (speedEst > 0.35) {
        const freq = snapshot.player.sprinting ? 11.5 : snapshot.player.crouching ? 5.65 : 8.2;
        this.walkBobPhase = (this.walkBobPhase + dt * freq) % (Math.PI * 200);
        const speedRatio = Math.min(1, speedEst / 6.5);
        bobY = Math.sin(this.walkBobPhase * 2) * 0.032 * speedRatio;
        bobX = Math.cos(this.walkBobPhase) * 0.018 * speedRatio;
      }
    }

    const rightX = Math.cos(snapshot.player.yaw);
    const rightZ = -Math.sin(snapshot.player.yaw);
    this.updateEyePush(
      snapshot,
      snapshot.player.x,
      snapshot.player.y + this.currentEyeHeight,
      snapshot.player.z,
      dt,
    );
    const camX = snapshot.player.x + rightX * bobX + this.eyePushX;
    const camZ = snapshot.player.z + rightZ * bobX + this.eyePushZ;
    const targetEyeHeight =
      snapshot.player.crouching && !snapshot.player.underwater
        ? CROUCH_EYE_HEIGHT
        : PLAYER_EYE_HEIGHT;
    const eyeAlpha = dt <= 0 ? 1 : Math.min(1, dt * 12);
    this.currentEyeHeight += (targetEyeHeight - this.currentEyeHeight) * eyeAlpha;
    const minY = sampleTerrainHeight(camX, camZ) + (snapshot.player.underwater ? 0.35 : 0.55);
    const camY = Math.max(minY, snapshot.player.y + this.currentEyeHeight + bobY);

    const targetFov =
      this.aimingDownSights && snapshot.mode === "playing" && snapshot.activeOverlay === "none"
        ? AIM_CAMERA_FOV
        : BASE_CAMERA_FOV;
    const fovAlpha = dt <= 0 ? 1 : Math.min(1, dt * 10);
    this.currentFov += (targetFov - this.currentFov) * fovAlpha;
    this.camera.fov = this.currentFov;

    this.camera.position.set(camX, camY, camZ);
    this.camera.rotation.set(
      -snapshot.player.pitch + shakePitch,
      snapshot.player.yaw + shakeYaw,
      shakeRoll,
    );
  }

  private flushAndSync(dtSeconds = 0): void {
    if (this.disposed) {
      return;
    }

    const snap = this.sim.getSnapshot();
    this.lastSnapshot = snap;

    if (snap.mode !== this.lastMode) {
      this.lastMode = snap.mode;
      this.menuFocusIndex = this.getDefaultMenuFocus(snap);
      this.disarmConfirm();
      if (snap.mode === "dead") {
        this.deathConfirmLockSeconds = DEATH_CONFIRM_LOCK_SECONDS;
        this.deathConfirmNeedsRelease = true;
      }
    }

    if (snap.player.cameraView !== this.lastCameraView) {
      this.lastCameraView = snap.player.cameraView;
      this.chaseCamInitialized = false;
    }

    if (snap.mode !== "playing" || snap.activeOverlay !== "none") {
      this.aimingDownSights = false;
      this.aimDrawProgress = 0;
      this.bowDrawSoundPlayed = false;
      this.releasePointerLock();
    }

    if (snap.worldRevision !== this.lastWorldRevision) {
      this.lastWorldRevision = snap.worldRevision;
      this.clearArmedUnclaim();
      this.codexStatFocusIndex = 0;
      this.containerColumn = "player";
      this.containerRowIndex = 0;
      this.lastActiveContainerId = null;
      this.lastActiveTool = this.sim.getActiveTool();
      this.hud.setCodexStatFocus(0);
      this.hud.setContainerFocus("player", 0);
      this.titleOrbitPhase = 0;
      this.walkBobPhase = 0;
      this.currentEyeHeight = PLAYER_EYE_HEIGHT;
      this.shakeTime = 0;
      this.shakeIntensity = 0;
      this.whistleHoldTimer = 0;
      this.whistleWheelOpenedByHold = false;
      this.recentPlayerAttackTimer = 0;
      this.chaseCamInitialized = false;
      this.prevPlayerX = snap.player.x;
      this.prevPlayerZ = snap.player.z;
    }

    const currentContainerId = snap.activeContainer?.id ?? null;
    if (currentContainerId !== this.lastActiveContainerId) {
      this.lastActiveContainerId = currentContainerId;
      this.clearArmedUnclaim();
      if (currentContainerId !== null) {
        this.containerColumn = "player";
        this.containerRowIndex = 0;
        this.hud.setContainerFocus(this.containerColumn, this.containerRowIndex);
      }
    }

    if (this.recentPlayerAttackTimer > 0 && dtSeconds > 0) {
      this.recentPlayerAttackTimer = Math.max(0, this.recentPlayerAttackTimer - dtSeconds);
    }

    const events = this.sim.drainEvents();
    if (events.length > 0) {
      this.dispatchEvents(events, snap);
    }

    const isTitle = snap.mode === "title";
    const musicActive =
      !this.isLoading &&
      (snap.mode === "playing" || isTitle) &&
      !this.frozen &&
      !this.debugPanelPaused;
    this.audio.setMusicState(
      musicActive,
      snap.dayPhase,
      snap.inCombat,
      snap.nearObelisk,
      isTitle,
      snap.boss.active,
    );
    const renderDt = snap.mode === "paused" || this.frozen || this.debugPanelPaused ? 0 : dtSeconds;
    this.syncEnvironmentAudio(snap, renderDt);

    if (renderDt > 0) {
      this.elapsedSeconds += renderDt;
    }

    if (this.sceneBuilt) {
      this.syncCamera(snap, renderDt);
      this.worldBuilder.sync(snap, this.elapsedSeconds);
      const pointLightGen = this.worldBuilder.getPointLightToggleGeneration();
      if (pointLightGen !== this.lastPointLightGen) {
        this.lastPointLightGen = pointLightGen;
        // Pass the permanently enabled steady-state point light so disposeOnDisable stays false
        // (zero mid-frame Effect disposal or GLSL shader recompilation).
        this.entities3d.resyncVariantLights(this.worldBuilder.getSteadyPointLight());
      }
      const hideViewmodel =
        snap.mode === "title" ||
        snap.player.mountedDinoId !== null ||
        snap.player.cameraView === "third-person";
      this.entities3d.sync(snap, this.elapsedSeconds, hideViewmodel, this.aimDrawProgress);
    }
    this.hud.update(
      snap,
      this.getActiveInputMode(),
      this.menuFocusIndex,
      this.audio.isMuted(),
      this.aimDrawProgress,
      renderDt,
      this.loadingState,
    );
  }

  public update(dtSeconds: number): void {
    if (this.disposed) {
      return;
    }
    const safeDt = Number.isFinite(dtSeconds) ? Math.max(0, Math.min(0.1, dtSeconds)) : 0;
    const inputSnap = this.context.input.getSnapshot();

    if (this.isLoading) {
      if (!this.debugPanelPaused && (inputSnap.justPressed.cancel || inputSnap.justPressed.pause)) {
        this.triggerReturnToLauncher();
        return;
      }
      if (!this.returnedToLauncher) {
        if (this.sceneBuilt) {
          this.flushAndSync(0);
        } else {
          this.syncHudOnly();
        }
      }
      return;
    }

    // Drain background-loaded Tier-2 models within a 4ms gameplay budget (or immediately on Title/Pause)
    if (this.pendingTier2UpgradeIds.length > 0) {
      const budgetMs = this.lastSnapshot.mode === "playing" ? 4 : Number.POSITIVE_INFINITY;
      this.flushPendingTier2Upgrades(budgetMs);
    }
    if (!this.catalog.areModelsReady()) {
      this.prioritizeNeededTier2Models(this.lastSnapshot);
    }

    if (
      inputSnap.justPressed.confirm ||
      inputSnap.justPressed.triggerRight ||
      inputSnap.justPressed.actionPrimary ||
      inputSnap.justPressed.actionSecondary
    ) {
      this.audio.unlock();
    }

    // Clear pointer-lock click latch ONLY after triggerRight is released
    if (this.interactLockUntilRelease && !inputSnap.held.triggerRight) {
      this.interactLockUntilRelease = false;
    }

    if (this.confirmArmed !== null) {
      this.confirmArmedSeconds += safeDt;
    }
    if (this.deathConfirmLockSeconds > 0) {
      this.deathConfirmLockSeconds = Math.max(0, this.deathConfirmLockSeconds - safeDt);
    }

    const guarded = this.postTransitionGuardFrames > 0;
    if (this.postTransitionGuardFrames > 0) {
      this.postTransitionGuardFrames -= 1;
    }

    if (!this.debugPanelPaused) {
      const mode = this.sim.getMode();
      if (mode === "title") {
        if (!guarded) {
          this.handleTitleInput(this.sim.getHasSavedRun(), inputSnap);
        }
      } else if (mode === "paused") {
        if (!guarded) {
          this.handlePauseInput(inputSnap);
        }
      } else if (mode === "dead") {
        if (!guarded) {
          this.handleDeathInput(inputSnap);
        }
      } else if (mode === "ascended") {
        if (!guarded) {
          this.handleAscendedInput(inputSnap);
        }
      } else if (this.sim.getActiveOverlay() === "codex") {
        if (!guarded) {
          this.handleCodexInput(inputSnap);
        }
      } else if (this.sim.getActiveOverlay() === "whistle-wheel") {
        if (!guarded) {
          this.handleWhistleWheelInput(inputSnap);
        }
      } else {
        this.handleGameplayFrame(inputSnap, safeDt, guarded);
      }
    }

    this.flushAndSync(safeDt);
  }

  public resize(width: number, height: number): void {
    if (this.disposed) {
      return;
    }
    this.viewportWidth = width;
    this.viewportHeight = height;
    this.hud.resize(width, height);
  }

  public getCamera(): CameraDebugState {
    return {
      x: Number(this.camera.position.x.toFixed(2)),
      y: Number(this.camera.position.y.toFixed(2)),
      z: Number(this.camera.position.z.toFixed(2)),
      yaw: Number(this.camera.rotation.y.toFixed(3)),
      pitch: Number((-this.camera.rotation.x).toFixed(3)),
      fov: Number(this.camera.fov.toFixed(3)),
    };
  }

  private ensurePlayingMode(): void {
    const mode = this.sim.getMode();
    if (mode === "title" || mode === "dead" || mode === "ascended") {
      this.sim.startNewRun();
    } else if (mode === "paused") {
      this.sim.setPaused(false);
    }
  }

  private findNearestDinoId(
    filter?: (d: PrimalSnapshot["dinos"][number]) => boolean,
  ): string | null {
    const snap = this.sim.getSnapshot();
    let bestId: string | null = null;
    let bestDist = Infinity;
    for (const d of snap.dinos) {
      if (d.aiState === "dead" || d.id === snap.player.mountedDinoId) {
        continue;
      }
      if (filter && !filter(d)) {
        continue;
      }
      const dist = Math.hypot(d.x - snap.player.x, d.z - snap.player.z);
      if (dist < bestDist) {
        bestDist = dist;
        bestId = d.id;
      }
    }
    return bestId;
  }

  private teleportPlayer(targetOrX: unknown, z?: unknown, yaw?: unknown, pitch?: unknown): boolean {
    if (typeof targetOrX === "string") {
      const preset = TELEPORT_PRESETS[targetOrX];
      if (!preset) {
        return false;
      }
      this.ensurePlayingMode();
      this.sim.closeCodex();
      this.sim.setPlayerPose(preset.x, null, preset.z, preset.yaw, preset.pitch);
      this.flushAndSync(0);
      return true;
    }
    if (typeof targetOrX === "number" && Number.isFinite(targetOrX)) {
      const p = this.sim.getSnapshot().player;
      const tz = typeof z === "number" && Number.isFinite(z) ? z : p.z;
      const tyaw = typeof yaw === "number" && Number.isFinite(yaw) ? yaw : p.yaw;
      const tpitch = typeof pitch === "number" && Number.isFinite(pitch) ? pitch : p.pitch;
      this.ensurePlayingMode();
      this.sim.closeCodex();
      this.sim.setPlayerPose(targetOrX, null, tz, tyaw, tpitch);
      this.flushAndSync(0);
      return true;
    }
    return false;
  }

  private createDebugHandle(): GameDebugHandle {
    const applyPose = (
      x: unknown,
      y: unknown,
      z: unknown,
      yaw?: unknown,
      pitch?: unknown,
    ): void => {
      const p = this.sim.getSnapshot().player;
      this.sim.setPlayerPose(
        typeof x === "number" && Number.isFinite(x) ? x : p.x,
        typeof y === "number" && Number.isFinite(y) ? y : null,
        typeof z === "number" && Number.isFinite(z) ? z : p.z,
        typeof yaw === "number" && Number.isFinite(yaw) ? yaw : p.yaw,
        typeof pitch === "number" && Number.isFinite(pitch) ? pitch : p.pitch,
      );
      this.flushAndSync(0);
    };

    const applyTime = (minutes: unknown): void => {
      if (typeof minutes === "number" && Number.isFinite(minutes)) {
        this.sim.setTimeMinutes(minutes);
        this.flushAndSync(0);
      }
    };

    const applyPaused = (paused: unknown): void => {
      if (typeof paused === "boolean") {
        if (paused) {
          this.ensurePlayingMode();
        }
        this.sim.setPaused(paused);
        this.flushAndSync(0);
      }
    };

    const clearToastsAction = (): void => {
      this.sim.clearToast();
      this.sim.clearHarvestFeed();
      this.flushAndSync(0);
    };

    const stepOneFrame = (dt?: unknown): void => {
      const stepDt =
        typeof dt === "number" && Number.isFinite(dt) && dt > 0 ? dt : FIXED_STEP_SECONDS;
      const prevFrozen = this.frozen;
      const prevDebugPaused = this.debugPanelPaused;
      this.frozen = false;
      this.debugPanelPaused = false;
      try {
        this.update(stepDt);
      } finally {
        this.frozen = prevFrozen;
        this.debugPanelPaused = prevDebugPaused;
      }
    };

    return {
      gameId: GAME_ID,
      title: GAME_TITLE,
      onPanelOpenChange: (open: boolean) => {
        this.debugPanelPaused = open;
        if (open) {
          this.releasePointerLock();
        }
        this.flushAndSync(0);
      },
      controls: [
        {
          kind: "toggle",
          id: "freezeSim",
          label: "Freeze Simulation",
          get: () => this.frozen,
          set: (value) => {
            this.frozen = value;
            this.flushAndSync(0);
          },
        },
        {
          kind: "action",
          id: "stepFrame",
          label: "Step Frame",
          run: () => {
            stepOneFrame(FIXED_STEP_SECONDS);
          },
        },
        {
          kind: "action",
          id: "togglePause",
          label: "Toggle Pause",
          run: () => {
            const mode = this.sim.getMode();
            if (mode === "playing") {
              this.sim.setPaused(true);
            } else if (mode === "paused") {
              this.sim.setPaused(false);
            }
            this.flushAndSync(0);
          },
        },
        {
          kind: "action",
          id: "grantStarterKit",
          label: "Grant Starter Kit",
          run: () => {
            this.ensurePlayingMode();
            this.sim.grantStarterKit();
            this.flushAndSync(0);
          },
        },
        {
          kind: "action",
          id: "toggleCameraView",
          label: "Toggle 1P / 3P Camera",
          run: () => {
            this.sim.toggleCameraView();
            this.chaseCamInitialized = false;
            this.flushAndSync(0);
          },
        },
        {
          kind: "action",
          id: "resetRun",
          label: "Reset Run",
          run: () => {
            this.sim.resetRun();
            this.flushAndSync(0);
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
        freezeSim: (enabled?: unknown) => {
          this.frozen = typeof enabled === "boolean" ? enabled : !this.frozen;
          this.flushAndSync(0);
        },
        stepFrame: (dt?: unknown) => {
          stepOneFrame(dt);
        },
        startGame: () => {
          this.sim.startNewRun();
          this.menuFocusIndex = 0;
          this.flushAndSync(0);
        },
        setPose: applyPose,
        setPlayerPose: applyPose,
        teleport: (targetOrX: unknown, z?: unknown, yaw?: unknown, pitch?: unknown) => {
          return this.teleportPlayer(targetOrX, z, yaw, pitch);
        },
        setTime: applyTime,
        setTimeOfDay: applyTime,
        setWeather: (weather: unknown) => {
          if (isWeatherKind(weather)) {
            this.sim.setWeather(weather);
            this.flushAndSync(0);
            return true;
          }
          return false;
        },
        setCameraView: (view: unknown) => {
          if (!isCameraViewMode(view)) {
            return false;
          }
          if (this.lastSnapshot.player.cameraView !== view) {
            this.sim.toggleCameraView();
            this.chaseCamInitialized = false;
          }
          this.flushAndSync(0);
          return true;
        },
        toggleCameraView: () => {
          const next = this.sim.toggleCameraView();
          this.chaseCamInitialized = false;
          this.flushAndSync(0);
          return next;
        },
        allocateStat: (stat: unknown) => {
          if (!isPlayerStatKey(stat)) {
            return false;
          }
          const ok = this.sim.allocateStat(stat);
          this.flushAndSync(0);
          return ok;
        },
        setDinoStance: (dinoId: unknown, stance: unknown) => {
          if (typeof dinoId !== "string" || !isDinoStance(stance)) {
            return false;
          }
          const ok = this.sim.setDinoStance(dinoId, stance);
          this.flushAndSync(0);
          return ok;
        },
        summonBoss: () => {
          this.ensurePlayingMode();
          const ok = this.sim.summonObeliskGuardian();
          this.flushAndSync(0);
          return ok;
        },
        toggleAudioMute: () => {
          const next = !this.audio.isMuted();
          this.audio.setMuted(next);
          this.flushAndSync(0);
          return next;
        },
        setAudioMuted: (muted: unknown) => {
          const next = Boolean(muted);
          this.audio.setMuted(next);
          this.flushAndSync(0);
          return next;
        },
        selectSlot: (index: unknown) => {
          if (typeof index !== "number" || !Number.isFinite(index)) {
            return false;
          }
          const wrapped =
            ((Math.trunc(index) % HOTBAR_SLOT_COUNT) + HOTBAR_SLOT_COUNT) % HOTBAR_SLOT_COUNT;
          this.sim.selectHotbarSlot(wrapped);
          this.flushAndSync(0);
          return true;
        },
        setPaused: applyPaused,
        setPause: applyPaused,
        togglePause: () => {
          const mode = this.sim.getMode();
          if (mode === "playing") {
            this.sim.setPaused(true);
          } else if (mode === "paused") {
            this.sim.setPaused(false);
          }
          this.flushAndSync(0);
        },
        setInputMode: (mode: unknown) => {
          if (mode === "xbox" || mode === "gamepad") {
            this.debugInputModeOverride = "xbox";
          } else if (mode === "keyboard-mouse" || mode === "keyboard") {
            this.debugInputModeOverride = "keyboard-mouse";
          } else {
            this.debugInputModeOverride = null;
          }
          this.flushAndSync(0);
        },
        openCodex: (tab?: unknown) => {
          this.ensurePlayingMode();
          this.sim.openCodex(isCodexTab(tab) ? tab : undefined);
          this.hud.setCodexStatFocus(this.codexStatFocusIndex);
          this.flushAndSync(0);
        },
        closeCodex: () => {
          this.clearArmedUnclaim();
          this.sim.closeCodex();
          this.flushAndSync(0);
        },
        unclaimDino: (dinoId: unknown) => {
          if (typeof dinoId !== "string") {
            return false;
          }
          this.clearArmedUnclaim();
          const ok = this.sim.unclaimDino(dinoId);
          if (ok) {
            this.containerColumn = "player";
            this.containerRowIndex = 0;
            this.hud.setContainerFocus("player", 0);
          }
          this.flushAndSync(0);
          return ok;
        },
        grantStarterKit: () => {
          this.ensurePlayingMode();
          this.sim.grantStarterKit();
          this.flushAndSync(0);
        },
        spawnDino: (
          species?: unknown,
          x?: unknown,
          z?: unknown,
          knockedOut?: unknown,
          tamed?: unknown,
        ) => {
          this.ensurePlayingMode();
          const sp: DinoSpeciesId = isDinoSpecies(species) ? species : "parasaur";
          const id = this.sim.spawnOrFocusDino(sp, {
            ...(typeof x === "number" && Number.isFinite(x) ? { x } : {}),
            ...(typeof z === "number" && Number.isFinite(z) ? { z } : {}),
            ...(knockedOut === true ? { knockedOut: true } : {}),
            ...(tamed === true ? { tamed: true, saddled: true } : {}),
          });
          this.flushAndSync(0);
          return id;
        },
        spawnSpecies: (
          species?: unknown,
          x?: unknown,
          z?: unknown,
          knockedOut?: unknown,
          tamed?: unknown,
        ) => {
          this.ensurePlayingMode();
          const sp: DinoSpeciesId = isDinoSpecies(species) ? species : "parasaur";
          const id = this.sim.spawnOrFocusDino(sp, {
            ...(typeof x === "number" && Number.isFinite(x) ? { x } : {}),
            ...(typeof z === "number" && Number.isFinite(z) ? { z } : {}),
            ...(knockedOut === true ? { knockedOut: true } : {}),
            ...(tamed === true ? { tamed: true, saddled: true } : {}),
          });
          this.flushAndSync(0);
          return id;
        },
        allocateDinoStat: (dinoId: unknown, stat: unknown) => {
          if (typeof dinoId !== "string" || !isDinoStatKey(stat)) {
            return false;
          }
          const ok = this.sim.allocateDinoStat(dinoId, stat);
          this.flushAndSync(0);
          return ok;
        },
        toggleWhistleWheel: () => {
          this.ensurePlayingMode();
          if (this.sim.getActiveOverlay() === "whistle-wheel") {
            this.sim.closeWhistleWheel();
          } else {
            this.sim.openWhistleWheel();
          }
          this.flushAndSync(0);
          return this.sim.getActiveOverlay() === "whistle-wheel";
        },
        openWhistleWheel: () => {
          this.ensurePlayingMode();
          this.sim.openWhistleWheel();
          this.flushAndSync(0);
        },
        closeWhistleWheel: () => {
          this.sim.closeWhistleWheel();
          this.flushAndSync(0);
        },
        openContainer: (containerId?: unknown) => {
          this.ensurePlayingMode();
          const id =
            typeof containerId === "string"
              ? containerId
              : (this.sim.getSnapshot().structures.find((s) => s.hasContainer)?.id ?? "");
          if (!id) {
            return false;
          }
          const ok = this.sim.openContainer(id);
          if (ok) {
            this.containerColumn = "player";
            this.containerRowIndex = 0;
            this.hud.setContainerFocus(this.containerColumn, this.containerRowIndex);
          }
          this.flushAndSync(0);
          return ok;
        },
        setUnderwater: (submerged?: unknown) => {
          this.ensurePlayingMode();
          this.sim.setPlayerUnderwaterDebug(submerged !== false);
          this.flushAndSync(0);
          return this.sim.getSnapshot().player.underwater;
        },
        collectFieldJournal: (journalId?: unknown) => {
          this.ensurePlayingMode();
          const targetId =
            typeof journalId === "string"
              ? journalId
              : (FIELD_JOURNALS[0]?.id ?? "note-clara-beach");
          const ok = this.sim.discoverFieldJournalDirect(targetId);
          this.flushAndSync(0);
          return ok;
        },
        discoverFieldJournal: (journalId?: unknown) => {
          this.ensurePlayingMode();
          const targetId =
            typeof journalId === "string"
              ? journalId
              : (FIELD_JOURNALS[0]?.id ?? "note-clara-beach");
          const ok = this.sim.discoverFieldJournalDirect(targetId);
          this.flushAndSync(0);
          return ok;
        },
        giveMetalKit: () => {
          this.ensurePlayingMode();
          this.sim.grantStarterKit();
          const p = this.sim.getSnapshot().player;
          this.sim.placeStructureDirect("refining-forge", p.x + 2.5, p.z + 2.5, 0);
          this.sim.placeStructureDirect("smithy", p.x - 2.5, p.z + 2.5, 0);
          this.flushAndSync(0);
        },
        placeStructure: (
          kind?: unknown,
          x?: unknown,
          z?: unknown,
          yaw?: unknown,
          tier?: unknown,
        ) => {
          this.ensurePlayingMode();
          if (!isStructureKind(kind)) {
            return false;
          }
          const p = this.sim.getSnapshot().player;
          const sx = typeof x === "number" && Number.isFinite(x) ? x : p.x;
          const sz = typeof z === "number" && Number.isFinite(z) ? z : p.z + 5;
          const syaw = typeof yaw === "number" && Number.isFinite(yaw) ? yaw : 0;
          this.sim.placeStructureDirect(
            kind,
            sx,
            sz,
            syaw,
            isStructureTier(tier) ? tier : undefined,
          );
          this.flushAndSync(0);
          return true;
        },
        setupUnderwaterScene: () => {
          this.ensurePlayingMode();
          this.sim.closeCodex();
          this.sim.dismountDino();
          this.sim.grantStarterKit();
          this.sim.setTimeMinutes(660);
          this.sim.setPlayerUnderwaterDebug(true);
          this.sim.clearToast();
          this.sim.clearHarvestFeed();
          this.sim.resetVisualPhase();
          this.flushAndSync(0);
        },
        setupContainerScene: () => {
          this.ensurePlayingMode();
          this.sim.dismountDino();
          this.sim.grantStarterKit();
          this.sim.setTimeMinutes(600);
          this.sim.placeStructureDirect("storage-box", 0, -62, 0);
          this.sim.placeStructureDirect("campfire", 3.2, -62, 0);
          this.sim.setPlayerPose(0, null, -65, 0, 0);
          const box = this.sim.getSnapshot().structures.find((s) => s.kind === "storage-box");
          if (box) {
            this.sim.openContainer(box.id);
            this.containerColumn = "player";
            this.containerRowIndex = 0;
            this.hud.setContainerFocus(this.containerColumn, this.containerRowIndex);
          }
          const firstJournal = FIELD_JOURNALS[0];
          if (firstJournal) {
            this.sim.discoverFieldJournalDirect(firstJournal.id);
          }
          this.flushAndSync(0);
        },
        setupWhistleWheelScene: () => {
          this.ensurePlayingMode();
          this.sim.closeCodex();
          this.sim.dismountDino();
          this.sim.grantStarterKit();
          this.sim.setTimeMinutes(580);
          this.sim.setPlayerPose(0, null, -62, 0, 0.04);
          this.sim.spawnOrFocusDino("parasaur", { x: -3.5, z: -55, tamed: true, saddled: true });
          this.sim.spawnOrFocusDino("raptor", { x: 3.5, z: -55, tamed: true, saddled: true });
          this.sim.openWhistleWheel();
          this.sim.clearToast();
          this.sim.clearHarvestFeed();
          this.flushAndSync(0);
        },
        setupFlightScene: () => {
          this.ensurePlayingMode();
          this.sim.closeCodex();
          this.sim.dismountDino();
          this.sim.grantStarterKit();
          this.sim.setTimeMinutes(600);
          const pteraId = this.sim.spawnOrFocusDino("pteranodon", {
            x: 0,
            z: -36,
            yaw: 0,
            tamed: true,
            saddled: true,
          });
          this.sim.mountDino(pteraId);
          this.sim.setPlayerPose(0, 18, -36, 0, -0.08);
          this.sim.clearToast();
          this.sim.clearHarvestFeed();
          this.sim.resetVisualPhase();
          this.chaseCamInitialized = false;
          this.flushAndSync(0);
          return pteraId;
        },
        knockoutNearest: () => {
          this.ensurePlayingMode();
          const id = this.findNearestDinoId((d) => !d.tamed);
          const ok = id !== null ? this.sim.knockOutDino(id) : false;
          this.flushAndSync(0);
          return ok;
        },
        tameNearest: () => {
          this.ensurePlayingMode();
          const id = this.findNearestDinoId((d) => !d.tamed);
          const ok = id !== null ? this.sim.tameDino(id) : false;
          this.flushAndSync(0);
          return ok;
        },
        mountNearest: () => {
          this.ensurePlayingMode();
          const id = this.findNearestDinoId((d) => DINO_SPECIES_SPECS[d.species].rideable);
          if (!id) {
            return false;
          }
          this.sim.grantStarterKit();
          this.sim.tameDino(id);
          const ok = this.sim.mountDino(id);
          this.chaseCamInitialized = false;
          this.flushAndSync(0);
          return ok;
        },
        setupTameScene: (species?: unknown) => {
          this.ensurePlayingMode();
          this.sim.closeCodex();
          this.sim.dismountDino();
          this.sim.grantStarterKit();
          this.sim.selectHotbarSlot(3);
          this.sim.setTimeMinutes(570);
          this.sim.setPlayerPose(-8.6, null, -59.8, 0.22, -0.14);
          const sp: DinoSpeciesId = isDinoSpecies(species) ? species : "parasaur";
          const id = this.sim.spawnOrFocusDino(sp, {
            x: -7.8,
            z: -56.4,
            yaw: -1.15,
            knockedOut: true,
          });
          this.sim.placeStructureDirect("campfire", -10.8, -56.2, 0);
          this.sim.clearToast();
          this.sim.clearHarvestFeed();
          this.sim.resetVisualPhase();
          this.flushAndSync(0);
          return id;
        },
        setupMountedScene: (species?: unknown) => {
          this.ensurePlayingMode();
          this.sim.closeCodex();
          this.sim.dismountDino();
          this.sim.grantStarterKit();
          this.sim.setTimeMinutes(600);
          const sp: DinoSpeciesId =
            isDinoSpecies(species) && DINO_SPECIES_SPECS[species].rideable ? species : "trike";
          const id = this.sim.spawnOrFocusDino(sp, {
            x: 0,
            z: 12,
            yaw: 0,
            tamed: true,
            saddled: true,
          });
          this.sim.mountDino(id);
          this.sim.setPlayerPose(0, null, 12, 0, 0.06);
          this.sim.clearToast();
          this.sim.clearHarvestFeed();
          this.sim.resetVisualPhase();
          this.chaseCamInitialized = false;
          this.flushAndSync(0);
          return id;
        },
        setupNightCampScene: () => {
          this.ensurePlayingMode();
          this.sim.closeCodex();
          this.sim.dismountDino();
          this.sim.grantStarterKit();
          this.sim.selectHotbarSlot(4);
          this.sim.setTimeMinutes(1350);
          this.sim.placeStructureDirect("thatch-hut", -4.4, -55.2, 0.52);
          this.sim.placeStructureDirect("campfire", 0.3, -55.8, 0);
          this.sim.setPlayerPose(-0.6, null, -62.0, 0.03, 0.05);
          this.sim.clearToast();
          this.sim.clearHarvestFeed();
          this.sim.resetVisualPhase();
          this.flushAndSync(0);
        },
        triggerAscension: () => {
          this.ensurePlayingMode();
          this.sim.triggerAscension();
          this.flushAndSync(0);
        },
        triggerDeath: () => {
          this.ensurePlayingMode();
          this.sim.triggerDeath();
          this.flushAndSync(0);
        },
        clearToast: clearToastsAction,
        clearToasts: clearToastsAction,
        resetVisualPhase: () => {
          this.titleOrbitPhase = 0;
          this.walkBobPhase = 0;
          this.shakeTime = 0;
          this.shakeIntensity = 0;
          this.elapsedSeconds = 0;
          this.sim.resetVisualPhase();
          this.flushAndSync(0);
        },
        resetRun: () => {
          this.sim.resetRun();
          this.flushAndSync(0);
        },
        returnToLauncher: () => {
          this.triggerReturnToLauncher();
        },
      },
      getState: () => {
        const snap = this.sim.getSnapshot();
        return {
          runtime: "babylon",
          mode: snap.mode,
          isPaused: snap.mode === "paused",
          frozen: this.frozen,
          debugPanelPaused: this.debugPanelPaused,
          activeOverlay: snap.activeOverlay,
          codexTab: snap.codexTab,
          codexSelection: snap.codexSelection,
          armedUnclaimDinoId: this.hud.getArmedUnclaimDinoId(),
          liveTamedDinos: snap.dinos.filter((d) => d.tamed && d.aiState !== "dead").length,
          day: snap.day,
          timeMinutes: Number(snap.timeMinutes.toFixed(1)),
          dayPhase: snap.dayPhase,
          biome: snap.biome,
          weather: snap.weather,
          cameraView: snap.player.cameraView,
          loading: this.isLoading,
          loadingProgress: Number((this.loadingState?.progress ?? 1).toFixed(2)),
          modelsReady:
            !this.isLoading &&
            this.catalog.areModelsReady() &&
            this.pendingTier2UpgradeIds.length === 0,
          coldLoadMs: this.coldLoadMs,
          loadedModels: this.catalog.getLoadedCount(),
          totalModels: this.catalog.getTotalCount(),
          dinosRigged: this.entities3d.getRiggedDinoCount(),
          activeLights: this.worldBuilder.getActiveLightCount(),
          hasShadowGenerator: this.worldBuilder.hasShadowGenerator(),
          hasRenderingPipeline: this.worldBuilder.hasRenderingPipeline(),
          hasTerrainSplat: this.worldBuilder.hasTerrainSplatPlugin(),
          underwaterVisual: this.worldBuilder.isUnderwaterVisualActive(),
          activeAnimations: this.entities3d.getActiveAnimationCount(),
          drawCalls: this.getDrawCallCount(),
          activeMeshCount: this.getActiveMeshCount(),
          meshCount: this.scene.meshes.length,
          materialCount: this.scene.materials.length,
          audioMuted: this.audio.isMuted(),
          audioLoadedClips: this.audio.getLoadedClipCount(),
          audioTotalClips: this.audio.getTotalClipCount(),
          bossActive: snap.boss.active,
          bossDefeated: snap.boss.defeated,
          pointerLocked: this.isPointerLocked(),
          inputMode: this.getActiveInputMode(),
          selectedSlot: snap.player.selectedSlot,
          worldRevision: snap.worldRevision,
          level: snap.player.level,
          xp: snap.player.xp,
          dinosTamed: snap.stats.dinosTamed,
          artifacts: snap.milestones.artifactsCollected,
          mountedDinoId: snap.player.mountedDinoId,
          focusedDinoId: snap.focusedDinoId,
          activeContainerId: snap.activeContainer?.id ?? null,
          whistleWheelSelection: snap.whistleWheelSelection,
          discoveredJournals: snap.fieldJournals.filter((n) => n.discovered).length,
          droppedSpears: snap.droppedSpears.length,
          camera: this.getCamera(),
          player: {
            x: Number(snap.player.x.toFixed(2)),
            y: Number(snap.player.y.toFixed(2)),
            z: Number(snap.player.z.toFixed(2)),
            yaw: Number(snap.player.yaw.toFixed(3)),
            pitch: Number(snap.player.pitch.toFixed(3)),
            hp: Math.round(snap.player.hp),
            stamina: Math.round(snap.player.stamina),
            oxygen: Math.round(snap.player.oxygen),
            torpor: Math.round(snap.player.torpor),
            underwater: snap.player.underwater,
            crouching: snap.player.crouching,
            hasHomeShelter: snap.player.hasHomeShelter,
            food: Math.round(snap.player.food),
            water: Math.round(snap.player.water),
            temperatureC: snap.player.temperatureC,
            nearFire: snap.player.nearFire,
            sheltered: snap.player.sheltered,
          },
        };
      },
    };
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.cancelPendingYieldFrame();
    this.isLoading = false;
    this.loadingState = null;
    this.pendingTier2UpgradeIds.length = 0;
    this.camera.layerMask = 0x0fffffff;
    this.scene.shadowsEnabled = true;
    this.shaderWarmupPass = 0;
    this.debugPanelPaused = false;
    this.frozen = false;
    this.activeDispatchSnapshot = null;

    if (typeof this.canvas.removeEventListener === "function") {
      this.canvas.removeEventListener("mousedown", this.handleCanvasMouseDown);
      this.canvas.removeEventListener("click", this.handleCanvasClick);
      this.canvas.removeEventListener("wheel", this.handleCanvasWheel);
    }
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("pointerlockchange", this.handlePointerLockChange);
      document.removeEventListener("pointerlockerror", this.handlePointerLockError);
      document.removeEventListener("mousemove", this.handleDocumentMouseMove);
    }

    this.releasePointerLock();
    this.context.input.setMouseRightAsTriggerLeft?.(true);
    this.canvas.style.cursor = "default";
    this.container.style.cursor = "default";
    this.context.debug?.unregister(GAME_ID);

    this.audio.dispose();
    this.hud.dispose();
    this.entities3d.dispose();
    this.worldBuilder.dispose();
    this.catalog.dispose();
    this.sceneInstrumentation.dispose();
    this.camera.dispose();
  }
}
