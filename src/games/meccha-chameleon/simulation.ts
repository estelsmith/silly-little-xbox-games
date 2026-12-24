import type { InputSnapshot } from "../../shared/input.ts";
import type { StorageLike } from "../../shared/storage.ts";
import {
  BODY_ZONE_ORDER,
  BRUSH_SIZE_RADIUS_UV,
  BURIED_WARNING_THRESHOLD,
  CLOSE_CALL_BONUS_POINTS,
  CLOSE_CALL_DISTANCE,
  DEFAULT_CAMERA_FOV,
  DEFAULT_CHAMELEON_HEX,
  DEFAULT_CHAMELEON_ROUGHNESS,
  FIXED_STEP_SECONDS,
  HIDER_HUNT_SECONDS,
  HIDER_MODE_AI_DECOY_COUNT,
  HIDER_PREP_SECONDS,
  MAX_ACTIVE_TRACERS,
  MAX_UNDO_SNAPSHOTS,
  MAX_WALL_SPLATS,
  PATTERN_ORDER,
  POSE_META,
  POSE_ORDER,
  RAINBOW_TRACER_PALETTE,
  SEEKER_HUNT_SECONDS,
  SEEKER_MAX_HEARTS,
  SEEKER_MODE_AI_HIDER_COUNT,
  SEEKER_PREP_SECONDS,
  SEEKER_RECOIL_SECONDS,
  SEEKER_SHOT_COOLDOWN,
  SEEKER_SONAR_ACTIVE_SECONDS,
  SEEKER_SONAR_COOLDOWN,
  STAGE_ORDER,
  SWATCH_PALETTE,
  TAUNT_BONUS_POINTS,
  TAUNT_SURVIVE_SECONDS,
  TAUNT_WAVE_SECONDS,
  TRACER_LIFETIME_SECONDS,
  ZOOM_CAMERA_FOV,
} from "./constants.ts";
import {
  applyPaintOp,
  createDefaultPaintState,
  evaluateCamouflage,
  generateAiChameleonPaint,
  hexToHsv,
  hsvToHex,
  normalizeHex,
} from "./paintMath.ts";
import { getStageDefinition, sampleStageSurfaceAtPoint } from "./stages.ts";
import { loadHighScores, recordRoundResult } from "./storage.ts";
import type {
  AabbBox,
  ActiveOverlay,
  BodyZoneId,
  BrushSizeId,
  ChameleonActorState,
  ChameleonPaintState,
  ChameleonPoseId,
  GameMode,
  GameRole,
  HighScoreRecord,
  HidingAnchor,
  MecchaSnapshot,
  PaintFocusSection,
  PaintSplatDecalState,
  PaintTargetZone,
  PaintToolState,
  PatternStampId,
  RainbowTracerState,
  RankGrade,
  RoundScoreBreakdown,
  SeekerAiBehavior,
  SimEvent,
  StageDefinition,
  StageId,
  Vec3Like,
} from "./types.ts";

const GRAVITY = -18.5;
const HIDER_MOVE_SPEED = 5.4;
const HIDER_WALL_CLIMB_SPEED = 2.8;
const HIDER_JUMP_VELOCITY = 7.4;
const SEEKER_MOVE_SPEED = 5.8;
const SEEKER_CROUCH_SPEED = 3.2;
const SEEKER_JUMP_VELOCITY = 6.8;
const AI_SEEKER_PATROL_SPEED = 3.55;
const AI_SEEKER_INVESTIGATE_SPEED = 4.35;
const AI_SEEKER_VISION_RANGE = 13.5;
const AI_SEEKER_VISION_COS = Math.cos(1.06); // ~60.7 deg half-angle
const SEEKER_RADIUS = 0.42;
const SEEKER_EYE_STAND = 1.48;
const SEEKER_EYE_CROUCH = 0.96;
const EMERGENCY_FLEE_HOLD_SEC = 0.4;
const BURIED_EVENT_COOLDOWN_SEC = 1.5;

const PAINT_FOCUS_SECTIONS: readonly PaintFocusSection[] = [
  "swatch",
  "pattern",
  "zone",
  "brush",
  "hue",
  "sat",
  "val",
  "roughness",
  "reset",
];
const TARGET_ZONE_ORDER: readonly PaintTargetZone[] = ["all", ...BODY_ZONE_ORDER];
const BRUSH_SIZE_ORDER: readonly BrushSizeId[] = ["small", "medium", "large"];

const AI_CHAMELEON_NAMES: readonly string[] = [
  "Chameleo-Chan",
  "Pastel Pete",
  "Glossy Greg",
  "Damask Dan",
  "Polka Dot Pat",
];

const EMPTY_TRACERS: readonly RainbowTracerState[] = [];
const EMPTY_SPLATS: readonly PaintSplatDecalState[] = [];

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) {
    return v === Number.POSITIVE_INFINITY ? max : min;
  }
  return Math.max(min, Math.min(max, v));
}

function normalizeAngle(rad: number): number {
  if (!Number.isFinite(rad)) {
    return 0;
  }
  const tau = Math.PI * 2;
  return ((((rad + Math.PI) % tau) + tau) % tau) - Math.PI;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface MutableChameleon {
  id: string;
  displayName: string;
  isPlayer: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pose: ChameleonPoseId;
  grounded: boolean;
  wallStuck: boolean;
  wallNormalX: number;
  wallNormalZ: number;
  paint: ChameleonPaintState;
  camo: ChameleonActorState["camo"];
  spotted: boolean;
  popOutTimer: number;
  tauntWaveTimer: number;
  tauntSurviveTimer: number;
  qualityTier?: "sloppy" | "clever" | "master";
}

interface MutableSeeker {
  isPlayer: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  grounded: boolean;
  crouching: boolean;
  zooming: boolean;
  missHearts: number;
  maxMissHearts: number;
  shotCooldown: number;
  recoilTimer: number;
  sonarCooldown: number;
  sonarActiveTimer: number;
  sonarTargetDir: Vec3Like | null;
  aiBehavior: SeekerAiBehavior;
  suspicion: number;
  aiWaypointIndex: number;
  aiTargetPos: Vec3Like | null;
  distanceToPlayerHider: number;
}

interface MutableTracer {
  readonly id: number;
  readonly start: Vec3Like;
  readonly end: Vec3Like;
  readonly hitChameleon: boolean;
  age: number;
  readonly maxAge: number;
}

interface RayHit {
  readonly t: number;
  readonly pos: Vec3Like;
  readonly normal: Vec3Like;
}

function intersectRayAabb(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  box: AabbBox,
  maxDist: number,
): RayHit | null {
  let tMin = 0;
  let tMax = maxDist;
  let hitNormalX = 0;
  let hitNormalY = 0;
  let hitNormalZ = 0;

  // X slab
  if (Math.abs(dx) < 1e-6) {
    if (ox < box.minX || ox > box.maxX) {
      return null;
    }
  } else {
    const invD = 1 / dx;
    let t1 = (box.minX - ox) * invD;
    let t2 = (box.maxX - ox) * invD;
    let nSign = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      nSign = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitNormalX = nSign;
      hitNormalY = 0;
      hitNormalZ = 0;
    }
    if (t2 < tMax) {
      tMax = t2;
    }
    if (tMin > tMax) {
      return null;
    }
  }

  // Y slab
  if (Math.abs(dy) < 1e-6) {
    if (oy < box.minY || oy > box.maxY) {
      return null;
    }
  } else {
    const invD = 1 / dy;
    let t1 = (box.minY - oy) * invD;
    let t2 = (box.maxY - oy) * invD;
    let nSign = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      nSign = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitNormalX = 0;
      hitNormalY = nSign;
      hitNormalZ = 0;
    }
    if (t2 < tMax) {
      tMax = t2;
    }
    if (tMin > tMax) {
      return null;
    }
  }

  // Z slab
  if (Math.abs(dz) < 1e-6) {
    if (oz < box.minZ || oz > box.maxZ) {
      return null;
    }
  } else {
    const invD = 1 / dz;
    let t1 = (box.minZ - oz) * invD;
    let t2 = (box.maxZ - oz) * invD;
    let nSign = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      nSign = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitNormalX = 0;
      hitNormalY = 0;
      hitNormalZ = nSign;
    }
    if (t2 < tMax) {
      tMax = t2;
    }
    if (tMin > tMax) {
      return null;
    }
  }

  if (tMin <= 0.001 || tMin > maxDist) {
    return null;
  }
  return {
    t: tMin,
    pos: { x: ox + dx * tMin, y: oy + dy * tMin, z: oz + dz * tMin },
    normal: { x: hitNormalX, y: hitNormalY, z: hitNormalZ },
  };
}

function rayHitsAabb(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  box: AabbBox,
  maxDist: number,
): boolean {
  let tMin = 0;
  let tMax = maxDist;

  if (Math.abs(dx) < 1e-6) {
    if (ox < box.minX || ox > box.maxX) return false;
  } else {
    const invD = 1 / dx;
    let t1 = (box.minX - ox) * invD;
    let t2 = (box.maxX - ox) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  if (Math.abs(dy) < 1e-6) {
    if (oy < box.minY || oy > box.maxY) return false;
  } else {
    const invD = 1 / dy;
    let t1 = (box.minY - oy) * invD;
    let t2 = (box.maxY - oy) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  if (Math.abs(dz) < 1e-6) {
    if (oz < box.minZ || oz > box.maxZ) return false;
  } else {
    const invD = 1 / dz;
    let t1 = (box.minZ - oz) * invD;
    let t2 = (box.maxZ - oz) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  return tMin > 0.001 && tMin <= maxDist;
}

function intersectRaySphere(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  maxDist: number,
): number | null {
  const fx = ox - cx;
  const fy = oy - cy;
  const fz = oz - cz;
  const b = fx * dx + fy * dy + fz * dz;
  const c = fx * fx + fy * fy + fz * fz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) {
    return null;
  }
  const sqrtD = Math.sqrt(disc);
  const t = -b - sqrtD;
  if (t > 0.05 && t <= maxDist) {
    return t;
  }
  const t2 = -b + sqrtD;
  if (t2 > 0.05 && t2 <= maxDist) {
    return t2;
  }
  return null;
}

function hasLineOfSight(
  fromX: number,
  fromY: number,
  fromZ: number,
  toX: number,
  toY: number,
  toZ: number,
  stage: StageDefinition,
): boolean {
  const dx = toX - fromX;
  const dy = toY - fromY;
  const dz = toZ - fromZ;
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 0.05) {
    return true;
  }
  const ndx = dx / dist;
  const ndy = dy / dist;
  const ndz = dz / dist;
  const maxDist = dist - 0.12;

  for (const box of stage.colliders) {
    if (box.solid === false) continue;
    if (rayHitsAabb(fromX, fromY, fromZ, ndx, ndy, ndz, box, maxDist)) {
      return false;
    }
  }
  return true;
}

function computeRank(score: number): RankGrade {
  if (score >= 1800) return "S";
  if (score >= 1350) return "A";
  if (score >= 900) return "B";
  return "C";
}

export interface MecchaSimulationOptions {
  readonly storage?: StorageLike | null;
  readonly startInTitle?: boolean;
}

/**
 * Pure headless fixed-step simulation for Meccha Chameleon.
 * Zero DOM/WebGL/Babylon dependencies so Vitest exercises every rule deterministically.
 */
export class MecchaChameleonSimulation {
  private readonly storage: StorageLike | null | undefined;

  private _mode: GameMode = "title";
  private modeBeforePause: Exclude<GameMode, "paused"> = "prep";
  private _role: GameRole = "hider";
  private _stageId: StageId = "party-mansion";
  private _activeOverlay: ActiveOverlay = "none";
  private _worldRevision = 1;
  private _frozen = false;
  private _debugPanelPaused = false;
  private _returnToLauncherRequested = false;

  private phaseTimeRemaining = HIDER_PREP_SECONDS;
  private phaseDuration = HIDER_PREP_SECONDS;
  private accumulator = 0;
  private roundSeedCounter = 1;

  private titleFocusIndex = 0;
  private pauseFocusIndex = 0;
  private revealFocusIndex = 0;
  private poseFocusIndex = 0;

  private paintTool: PaintToolState;
  private undoStack: ChameleonPaintState[] = [];

  private hiders: MutableChameleon[] = [];
  private seeker: MutableSeeker;

  private orbitYaw = 0.55;
  private orbitPitch = 0.28;
  private orbitDistance = 4.2;
  private cameraFov = DEFAULT_CAMERA_FOV;
  private heartbeatIntensity = 0;

  private toastText: string | null = null;
  private toastTimer = 0;
  private buriedEventCooldown = 0;
  private fleeHoldTimer = 0;
  private emergencyFleeActive = false;
  private wallStickMaxY = 3.65;
  private aiStuckTimer = 0;
  private aiSuspicionTargetId: string | null = null;

  private quickHideBonus = 0;
  private tauntBonusEarned = 0;
  private closeCallBonusEarned = 0;
  private seekerWasWithinCloseCall = false;
  private shotsFiredCount = 0;
  private shotsHitCount = 0;

  private nextTracerId = 1;
  private nextSplatId = 1;
  private tracers: MutableTracer[] = [];
  private splats: PaintSplatDecalState[] = [];
  private revealBreakdown: RoundScoreBreakdown | null = null;
  private highScores: HighScoreRecord;
  private events: SimEvent[] = [];

  constructor(options?: MecchaSimulationOptions) {
    this.storage = options?.storage;
    this.highScores = loadHighScores(this.storage);
    this.paintTool = this.createInitialPaintTool();
    this.seeker = this.createInitialSeeker(getStageDefinition(this._stageId), false);
    this.populateStageActors(this._role, this._stageId);

    if (options?.startInTitle === false) {
      this._mode = "prep";
      this.phaseDuration = this._role === "hider" ? HIDER_PREP_SECONDS : SEEKER_PREP_SECONDS;
      this.phaseTimeRemaining = this.phaseDuration;
    } else {
      this._mode = "title";
    }
  }

  get mode(): GameMode {
    return this._mode;
  }

  get role(): GameRole {
    return this._role;
  }

  get stageId(): StageId {
    return this._stageId;
  }

  get activeOverlay(): ActiveOverlay {
    return this._activeOverlay;
  }

  get worldRevision(): number {
    return this._worldRevision;
  }

  get frozen(): boolean {
    return this._frozen;
  }

  get debugPanelPaused(): boolean {
    return this._debugPanelPaused;
  }

  get returnToLauncherRequested(): boolean {
    return this._returnToLauncherRequested;
  }

  getPaintTool(): PaintToolState {
    return this.paintTool;
  }

  setFrozen(frozen: boolean): void {
    this._frozen = frozen;
  }

  setDebugPanelPaused(paused: boolean): void {
    this._debugPanelPaused = paused;
  }

  requestReturnToLauncher(): void {
    this._returnToLauncherRequested = true;
  }

  private createInitialPaintTool(): PaintToolState {
    const startHex = SWATCH_PALETTE[2] ?? "#3EFFD3"; // vibrant mint default swatch
    const hsv = hexToHsv(startHex);
    return {
      activeHex: startHex,
      secondaryHex: DEFAULT_CHAMELEON_HEX,
      hue: hsv.h,
      saturation: hsv.s,
      value: hsv.v,
      roughness: 0.25,
      pattern: "solid",
      brushSize: "medium",
      targetZone: "all",
      swatchIndex: 2,
      lastEyedropperLabel: "Swatch: Balloon Mint",
      cursorU: 0.5,
      cursorV: 0.5,
      focusSection: "swatch",
    };
  }

  private createInitialSeeker(stage: StageDefinition, isPlayer: boolean): MutableSeeker {
    return {
      isPlayer,
      x: stage.seekerSpawn.x,
      y: stage.seekerSpawn.y,
      z: stage.seekerSpawn.z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: stage.seekerSpawn.yaw,
      pitch: 0,
      grounded: true,
      crouching: false,
      zooming: false,
      missHearts: SEEKER_MAX_HEARTS,
      maxMissHearts: SEEKER_MAX_HEARTS,
      shotCooldown: 0,
      recoilTimer: 0,
      sonarCooldown: 0,
      sonarActiveTimer: 0,
      sonarTargetDir: null,
      aiBehavior: "patrol",
      suspicion: 0,
      aiWaypointIndex: 0,
      aiTargetPos: stage.patrolWaypoints[0] ?? null,
      distanceToPlayerHider: 12,
    };
  }

  private populateStageActors(role: GameRole, stageId: StageId): void {
    const stage = getStageDefinition(stageId);
    const stageIdx = Math.max(0, STAGE_ORDER.indexOf(stageId));
    const rand = mulberry32((stageIdx + 1) * 7919 + this.roundSeedCounter * 104729 + 1337);

    // Shuffle hiding anchors deterministically
    const anchorIndices = stage.hidingAnchors.map((_, idx) => idx);
    for (let i = anchorIndices.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      const a = anchorIndices[i];
      const b = anchorIndices[j];
      if (a !== undefined && b !== undefined) {
        anchorIndices[i] = b;
        anchorIndices[j] = a;
      }
    }

    this.hiders = [];
    this.undoStack = [];
    this.tracers = [];
    this.splats = [];
    this.revealBreakdown = null;
    this.heartbeatIntensity = 0;
    this.quickHideBonus = 0;
    this.tauntBonusEarned = 0;
    this.closeCallBonusEarned = 0;
    this.seekerWasWithinCloseCall = false;
    this.shotsFiredCount = 0;
    this.shotsHitCount = 0;
    this.fleeHoldTimer = 0;
    this.emergencyFleeActive = false;
    this.buriedEventCooldown = 0;
    this.wallStickMaxY = Math.max(0.05, stage.ceilingY - 1.55);
    this.aiStuckTimer = 0;
    this.aiSuspicionTargetId = null;
    this.accumulator = 0;

    if (role === "hider") {
      const defaultPaint = createDefaultPaintState();
      const playerChameleon: MutableChameleon = {
        id: "player-hider",
        displayName: "You",
        isPlayer: true,
        x: stage.hiderSpawn.x,
        y: stage.hiderSpawn.y,
        z: stage.hiderSpawn.z,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: stage.hiderSpawn.yaw,
        pose: "stand",
        grounded: true,
        wallStuck: false,
        wallNormalX: 0,
        wallNormalZ: 1,
        paint: defaultPaint,
        camo: evaluateCamouflage(
          {
            x: stage.hiderSpawn.x,
            y: stage.hiderSpawn.y,
            z: stage.hiderSpawn.z,
            pose: "stand",
            wallStuck: false,
            paint: defaultPaint,
          },
          stage,
        ),
        spotted: false,
        popOutTimer: 0,
        tauntWaveTimer: 0,
        tauntSurviveTimer: 0,
      };
      this.hiders.push(playerChameleon);

      // Place AI fellow chameleons around the room
      const tiers: readonly ("sloppy" | "clever" | "master")[] = ["sloppy", "clever", "master"];
      for (let i = 0; i < HIDER_MODE_AI_DECOY_COUNT; i += 1) {
        const anchorIdx = anchorIndices[i % anchorIndices.length] ?? 0;
        const anchor = stage.hidingAnchors[anchorIdx];
        if (!anchor) continue;
        const tier = tiers[i % tiers.length] ?? "clever";
        this.hiders.push(this.createAiChameleon(anchor, i, tier, stage, Math.floor(rand() * 1e9)));
      }
      this.seeker = this.createInitialSeeker(stage, false);
    } else {
      // Seeker mode: 5 AI chameleons across sloppy/clever/master tiers
      const tiers: readonly ("sloppy" | "clever" | "master")[] = [
        "sloppy",
        "sloppy",
        "clever",
        "clever",
        "master",
      ];
      for (let i = 0; i < SEEKER_MODE_AI_HIDER_COUNT; i += 1) {
        const anchorIdx = anchorIndices[i % anchorIndices.length] ?? 0;
        const anchor = stage.hidingAnchors[anchorIdx];
        if (!anchor) continue;
        const tier = tiers[i % tiers.length] ?? "clever";
        this.hiders.push(this.createAiChameleon(anchor, i, tier, stage, Math.floor(rand() * 1e9)));
      }
      this.seeker = this.createInitialSeeker(stage, true);
    }

    this.orbitYaw = 0.55;
    this.orbitPitch = 0.28;
    this.orbitDistance = 4.2;
    this.cameraFov = DEFAULT_CAMERA_FOV;
  }

  private createAiChameleon(
    anchor: HidingAnchor,
    index: number,
    tier: "sloppy" | "clever" | "master",
    stage: StageDefinition,
    seed: number,
  ): MutableChameleon {
    const paint = generateAiChameleonPaint(anchor, tier, seed);
    const wallStuck = anchor.wallNormal !== undefined;
    const normalX = anchor.wallNormal?.x ?? 0;
    const normalZ = anchor.wallNormal?.z ?? 1;
    const actor: MutableChameleon = {
      id: `ai-hider-${String(index + 1)}`,
      displayName: AI_CHAMELEON_NAMES[index % AI_CHAMELEON_NAMES.length] ?? "Chameleon",
      isPlayer: false,
      x: anchor.x,
      y: anchor.y,
      z: anchor.z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: anchor.yaw,
      pose: anchor.idealPose,
      grounded: true,
      wallStuck,
      wallNormalX: normalX,
      wallNormalZ: normalZ,
      paint,
      camo: evaluateCamouflage(
        {
          x: anchor.x,
          y: anchor.y,
          z: anchor.z,
          pose: anchor.idealPose,
          wallStuck,
          paint,
        },
        stage,
      ),
      spotted: false,
      popOutTimer: 0,
      tauntWaveTimer: 0,
      tauntSurviveTimer: 0,
      qualityTier: tier,
    };
    return actor;
  }

  private emit(event: SimEvent): void {
    this.events.push(event);
  }

  private showToast(text: string, durationSec = 2.4): void {
    this.toastText = text;
    this.toastTimer = durationSec;
  }

  consumeEvents(): SimEvent[] {
    if (this.events.length === 0) {
      return [];
    }
    const out = this.events;
    this.events = [];
    return out;
  }

  clearToast(): void {
    this.toastText = null;
    this.toastTimer = 0;
  }

  selectRole(role: GameRole): void {
    if (this._role === role) {
      return;
    }
    this._role = role;
    this.emit({ type: "ui-move" });
    if (this._mode === "title") {
      this.populateStageActors(this._role, this._stageId);
    }
  }

  selectStage(stageId: StageId, stayOnTitle = true): void {
    const changed = this._stageId !== stageId;
    this._stageId = stageId;
    if (changed) {
      this._worldRevision += 1;
      this.emit({ type: "ui-move" });
    }
    if (stayOnTitle) {
      this._mode = "title";
      this._activeOverlay = "none";
      this.populateStageActors(this._role, this._stageId);
    } else {
      this.startRound(this._role, stageId);
    }
  }

  startRound(role?: GameRole, stageId?: StageId): void {
    if (role !== undefined) {
      this._role = role;
    }
    if (stageId !== undefined) {
      this._stageId = stageId;
    }
    this.roundSeedCounter += 1;
    this._worldRevision += 1;
    this._activeOverlay = "none";
    this._mode = "prep";
    this.modeBeforePause = "prep";
    this.phaseDuration = this._role === "hider" ? HIDER_PREP_SECONDS : SEEKER_PREP_SECONDS;
    this.phaseTimeRemaining = this.phaseDuration;
    this.populateStageActors(this._role, this._stageId);
    this.showToast(
      this._role === "hider"
        ? "PREP PHASE — Paint, Pose & Blend In!"
        : "HIDE COUNTDOWN — Chameleons are camouflaging!",
      2.6,
    );
    this.emit({ type: "ui-confirm" });
    this.emit({ type: "phase-changed", mode: "prep" });
  }

  swapRoleAndStart(): void {
    const nextRole: GameRole = this._role === "hider" ? "seeker" : "hider";
    this.startRound(nextRole, this._stageId);
  }

  nextStageAndStart(): void {
    const idx = STAGE_ORDER.indexOf(this._stageId);
    const nextStage = STAGE_ORDER[(idx + 1) % STAGE_ORDER.length] ?? "party-mansion";
    this.startRound(this._role, nextStage);
  }

  resetRun(startInTitle = false): void {
    this._activeOverlay = "none";
    this.clearToast();
    if (startInTitle) {
      this._mode = "title";
      this.titleFocusIndex = 0;
      this._worldRevision += 1;
      this.populateStageActors(this._role, this._stageId);
      this.emit({ type: "phase-changed", mode: "title" });
      return;
    }
    this.startRound(this._role, this._stageId);
  }

  setPaused(paused: boolean): void {
    if (paused) {
      if (this._mode === "paused" || this._mode === "title") {
        return;
      }
      this.modeBeforePause = this._mode;
      this._mode = "paused";
      this._activeOverlay = "none";
      this.pauseFocusIndex = 0;
      this.accumulator = 0;
      this.emit({ type: "ui-back" });
      this.emit({ type: "phase-changed", mode: "paused" });
      return;
    }

    if (this._mode === "paused") {
      this._mode = this.modeBeforePause;
      this.emit({ type: "ui-confirm" });
      this.emit({ type: "phase-changed", mode: this._mode });
    }
  }

  setOverlay(overlay: ActiveOverlay): void {
    if (overlay !== "none" && (this._mode !== "prep" || this._role !== "hider")) {
      return;
    }
    if (this._activeOverlay === overlay) {
      return;
    }
    this._activeOverlay = overlay;
    if (overlay === "paint") {
      this.paintTool = { ...this.paintTool, focusSection: "swatch" };
    } else if (overlay === "pose") {
      const player = this.getPlayerHiderMutable();
      const idx = player ? POSE_ORDER.indexOf(player.pose) : 0;
      this.poseFocusIndex = Math.max(0, idx);
    }
    this.emit({ type: overlay === "none" ? "ui-back" : "ui-confirm" });
  }

  setPhaseForDebug(phase: "prep" | "hunt" | "reveal"): void {
    this._activeOverlay = "none";
    if (phase === "prep") {
      this._mode = "prep";
      this.phaseDuration = this._role === "hider" ? HIDER_PREP_SECONDS : SEEKER_PREP_SECONDS;
      this.phaseTimeRemaining = this.phaseDuration;
      this.emit({ type: "phase-changed", mode: "prep" });
      return;
    }
    if (phase === "hunt") {
      this.enterHuntPhase();
      return;
    }
    const won =
      this._role === "hider"
        ? !(this.getPlayerHiderMutable()?.spotted ?? false)
        : this.countRemainingHiders() === 0;
    this.enterRevealPhase(won);
  }

  // ============================================================================
  // Paint Studio & Pose Actions
  // ============================================================================

  private getPlayerHiderMutable(): MutableChameleon | null {
    for (const h of this.hiders) {
      if (h.isPlayer) return h;
    }
    return null;
  }

  private pushUndoSnapshot(paint: ChameleonPaintState): void {
    this.undoStack.push(paint);
    if (this.undoStack.length > MAX_UNDO_SNAPSHOTS) {
      this.undoStack.shift();
    }
  }

  private refreshPlayerCamo(player: MutableChameleon): void {
    const stage = getStageDefinition(this._stageId);
    player.camo = evaluateCamouflage(player, stage);
  }

  setPaintColorHsv(h: number, s: number, v: number): void {
    const hue = (((Number.isFinite(h) ? h : 0) % 360) + 360) % 360;
    const sat = clamp(Number.isFinite(s) ? s : 0, 0, 1);
    const val = clamp(Number.isFinite(v) ? v : 0, 0, 1);
    const activeHex = hsvToHex(hue, sat, val);
    this.paintTool = {
      ...this.paintTool,
      hue: Math.round(hue * 10) / 10,
      saturation: Math.round(sat * 1000) / 1000,
      value: Math.round(val * 1000) / 1000,
      activeHex,
      swatchIndex: SWATCH_PALETTE.indexOf(activeHex),
    };
  }

  setPaintCursor(u: number, v: number): void {
    if (!Number.isFinite(u) || !Number.isFinite(v)) {
      return;
    }
    this.paintTool = {
      ...this.paintTool,
      cursorU: clamp(u, 0.02, 0.98),
      cursorV: clamp(v, 0.02, 0.98),
    };
  }

  selectSwatch(index: number): void {
    if (!Number.isFinite(index)) {
      return;
    }
    const wrapped =
      ((Math.floor(index) % SWATCH_PALETTE.length) + SWATCH_PALETTE.length) % SWATCH_PALETTE.length;
    const hex = SWATCH_PALETTE[wrapped] ?? DEFAULT_CHAMELEON_HEX;
    const hsv = hexToHsv(hex);
    this.paintTool = {
      ...this.paintTool,
      swatchIndex: wrapped,
      activeHex: hex,
      hue: hsv.h,
      saturation: hsv.s,
      value: hsv.v,
    };
    this.emit({ type: "ui-move" });
  }

  setPaintRoughness(roughness: number): void {
    const clamped =
      Math.round(clamp(Number.isFinite(roughness) ? roughness : 0.5, 0, 0.95) * 100) / 100;
    const player = this.getPlayerHiderMutable();
    const playerNeedsUpdate = Boolean(
      player && this._mode === "prep" && player.paint.roughness !== clamped,
    );
    if (clamped === this.paintTool.roughness && !playerNeedsUpdate) {
      return;
    }
    if (clamped !== this.paintTool.roughness) {
      this.paintTool = {
        ...this.paintTool,
        roughness: clamped,
      };
    }
    if (player && playerNeedsUpdate) {
      player.paint = {
        ...player.paint,
        roughness: clamped,
      };
      this.refreshPlayerCamo(player);
    }
  }

  setPaintPattern(pattern: PatternStampId): void {
    this.paintTool = {
      ...this.paintTool,
      pattern,
    };
    this.emit({ type: "ui-move" });
  }

  setBrushSize(size: BrushSizeId): void {
    this.paintTool = {
      ...this.paintTool,
      brushSize: size,
    };
    this.emit({ type: "ui-move" });
  }

  setTargetZone(zone: PaintTargetZone): void {
    this.paintTool = {
      ...this.paintTool,
      targetZone: zone,
    };
    this.emit({ type: "ui-move" });
  }

  applyEyedropperSample(
    colorHex: string,
    roughness: number,
    label: string,
    secondaryHex?: string,
  ): void {
    const norm = normalizeHex(colorHex);
    const hsv = hexToHsv(norm);
    const safeRough = Number.isFinite(roughness) ? roughness : this.paintTool.roughness;
    const cleanRough = Math.round(clamp(safeRough, 0, 0.95) * 100) / 100;
    this.paintTool = {
      ...this.paintTool,
      activeHex: norm,
      secondaryHex: secondaryHex ? normalizeHex(secondaryHex) : this.paintTool.secondaryHex,
      hue: hsv.h,
      saturation: hsv.s,
      value: hsv.v,
      roughness: cleanRough,
      swatchIndex: SWATCH_PALETTE.indexOf(norm),
      lastEyedropperLabel: label,
    };
    this.showToast(`Sampled ${label} (${norm})`, 1.8);
    this.emit({
      type: "eyedropper-sample",
      colorHex: norm,
      roughness: cleanRough,
      label,
    });
  }

  applyBrushStroke(zone: BodyZoneId, u: number, v: number, recordUndo = true): void {
    const player = this.getPlayerHiderMutable();
    if (!player || this._mode !== "prep") {
      return;
    }
    if (!Number.isFinite(u) || !Number.isFinite(v)) {
      return;
    }
    if (recordUndo) {
      this.pushUndoSnapshot(player.paint);
    }
    const radiusUv = BRUSH_SIZE_RADIUS_UV[this.paintTool.brushSize];
    player.paint = applyPaintOp(
      player.paint,
      {
        kind: "stroke",
        zone,
        colorHex: this.paintTool.activeHex,
        u: clamp(u, 0, 1),
        v: clamp(v, 0, 1),
        radiusUv,
      },
      this.paintTool.roughness,
    );
    this.refreshPlayerCamo(player);
    this.emit({ type: "paint-stroke", zone, colorHex: this.paintTool.activeHex });
  }

  applyFillOrPattern(zone?: PaintTargetZone): void {
    const player = this.getPlayerHiderMutable();
    if (!player || this._mode !== "prep") {
      return;
    }
    const targetZone = zone ?? this.paintTool.targetZone;
    this.pushUndoSnapshot(player.paint);
    const pattern = this.paintTool.pattern;
    player.paint = applyPaintOp(
      player.paint,
      {
        kind: pattern === "solid" ? "fill" : "pattern",
        zone: targetZone,
        colorHex: this.paintTool.activeHex,
        secondaryHex: this.paintTool.secondaryHex,
        pattern,
      },
      this.paintTool.roughness,
    );
    this.refreshPlayerCamo(player);
    this.emit({
      type: "paint-fill",
      zone: targetZone,
      pattern,
      colorHex: this.paintTool.activeHex,
    });
  }

  undoPaint(): void {
    const player = this.getPlayerHiderMutable();
    if (!player || this._mode !== "prep") {
      return;
    }
    const prev = this.undoStack.pop();
    if (!prev) {
      return;
    }
    player.paint = {
      ...prev,
      revision: player.paint.revision + 1,
    };
    this.paintTool = {
      ...this.paintTool,
      roughness: prev.roughness,
    };
    this.refreshPlayerCamo(player);
    this.emit({ type: "ui-back" });
  }

  resetPaintWhite(): void {
    const player = this.getPlayerHiderMutable();
    if (!player || this._mode !== "prep") {
      return;
    }
    this.pushUndoSnapshot(player.paint);
    const fresh = createDefaultPaintState();
    player.paint = {
      ...fresh,
      revision: player.paint.revision + 1,
    };
    this.paintTool = {
      ...this.paintTool,
      roughness: DEFAULT_CHAMELEON_ROUGHNESS,
    };
    this.refreshPlayerCamo(player);
    this.emit({
      type: "paint-fill",
      zone: "all",
      pattern: "solid",
      colorHex: DEFAULT_CHAMELEON_HEX,
    });
  }

  setPlayerPose(pose: ChameleonPoseId): void {
    const player = this.getPlayerHiderMutable();
    if (!player || this._mode !== "prep") {
      return;
    }
    if (player.pose === pose) {
      return;
    }
    player.pose = pose;
    this.poseFocusIndex = Math.max(0, POSE_ORDER.indexOf(pose));
    this.refreshPlayerCamo(player);
    this.emit({ type: "pose-changed", pose });
  }

  lockHideEarly(): void {
    if (this._role !== "hider" || this._mode !== "prep") {
      return;
    }
    this._activeOverlay = "none";
    this.quickHideBonus = Math.min(180, Math.round(this.phaseTimeRemaining * 4));
    this.showToast(`LOCKED IN! +${String(this.quickHideBonus)} Quick-Hide Bonus`, 2.2);
    this.enterHuntPhase();
  }

  triggerWhistleTaunt(): void {
    const player = this.getPlayerHiderMutable();
    if (!player || this._role !== "hider" || this._mode !== "hunt" || player.spotted) {
      return;
    }
    if (player.tauntWaveTimer > 0.2) {
      return;
    }
    player.tauntWaveTimer = TAUNT_WAVE_SECONDS;
    player.tauntSurviveTimer = TAUNT_SURVIVE_SECONDS;
    // Alert AI Seeker toward a slightly jittered spot near the player
    this.seeker.aiBehavior = "investigate";
    this.seeker.aiTargetPos = { x: player.x, y: 0, z: player.z };
    this.aiSuspicionTargetId = player.id;
    this.seeker.suspicion = Math.max(this.seeker.suspicion, 0.25);
    this.showToast("WHISTLE TAUNT! Survive 8s for +150 Daredevil Bonus!", 2.4);
    this.emit({
      type: "whistle-taunt",
      x: player.x,
      y: player.y + 0.9,
      z: player.z,
      fromPlayer: true,
    });
  }

  // ============================================================================
  // Seeker Actions
  // ============================================================================

  fireSeekerShot(aimDir?: Vec3Like): boolean {
    if (this._role !== "seeker" || this._mode !== "hunt") {
      return false;
    }
    if (this.seeker.shotCooldown > 0) {
      return false;
    }
    this.seeker.shotCooldown = SEEKER_SHOT_COOLDOWN;
    this.seeker.recoilTimer = SEEKER_RECOIL_SECONDS;
    this.shotsFiredCount += 1;

    const eyeY = this.seeker.y + (this.seeker.crouching ? SEEKER_EYE_CROUCH : SEEKER_EYE_STAND);
    const origin: Vec3Like = { x: this.seeker.x, y: eyeY, z: this.seeker.z };

    const aimLen =
      aimDir && Number.isFinite(aimDir.x) && Number.isFinite(aimDir.y) && Number.isFinite(aimDir.z)
        ? Math.hypot(aimDir.x, aimDir.y, aimDir.z)
        : 0;
    let dx: number;
    let dy: number;
    let dz: number;
    if (aimDir && Number.isFinite(aimLen) && aimLen >= 1e-4) {
      dx = aimDir.x / aimLen;
      dy = aimDir.y / aimLen;
      dz = aimDir.z / aimLen;
    } else {
      const cosP = Math.cos(this.seeker.pitch);
      dx = Math.sin(this.seeker.yaw) * cosP;
      dy = Math.sin(this.seeker.pitch);
      dz = Math.cos(this.seeker.yaw) * cosP;
    }

    const stage = getStageDefinition(this._stageId);
    const maxDist = 28;

    // 1. Find closest wall/floor/ceiling/collider impact
    let closestEnvT = maxDist;
    let hitPos: Vec3Like = {
      x: origin.x + dx * maxDist,
      y: origin.y + dy * maxDist,
      z: origin.z + dz * maxDist,
    };
    let hitNormal: Vec3Like = { x: -dx, y: -dy, z: -dz };

    // Arena boundary planes
    const checkPlane = (t: number, nx: number, ny: number, nz: number): void => {
      if (t > 0.05 && t < closestEnvT) {
        closestEnvT = t;
        hitPos = { x: origin.x + dx * t, y: origin.y + dy * t, z: origin.z + dz * t };
        hitNormal = { x: nx, y: ny, z: nz };
      }
    };
    if (Math.abs(dx) > 1e-5) {
      checkPlane((stage.arenaHalfW - origin.x) / dx, -1, 0, 0);
      checkPlane((-stage.arenaHalfW - origin.x) / dx, 1, 0, 0);
    }
    if (Math.abs(dz) > 1e-5) {
      checkPlane((stage.arenaHalfD - origin.z) / dz, 0, 0, -1);
      checkPlane((-stage.arenaHalfD - origin.z) / dz, 0, 0, 1);
    }
    if (Math.abs(dy) > 1e-5) {
      checkPlane((0 - origin.y) / dy, 0, 1, 0);
      checkPlane((stage.ceilingY - origin.y) / dy, 0, -1, 0);
    }

    for (const box of stage.colliders) {
      if (box.solid === false) continue;
      const hit = intersectRayAabb(origin.x, origin.y, origin.z, dx, dy, dz, box, closestEnvT);
      if (hit && hit.t < closestEnvT) {
        closestEnvT = hit.t;
        hitPos = hit.pos;
        hitNormal = hit.normal;
      }
    }

    // 2. Check all unspotted chameleons along the ray (before closestEnvT + small wall-hug grace)
    let hitChameleon: MutableChameleon | null = null;
    let bestChamT = closestEnvT + 0.18;

    for (const h of this.hiders) {
      if (h.spotted) continue;
      const meta = POSE_META[h.pose];
      const hitRadius = Math.max(0.46, meta.radius + 0.14);
      let t: number | null = null;

      if (h.pose === "flat-plank" || h.pose === "prone-sphinx") {
        // Horizontal prone poses span ~1.4m along facing yaw; test head, center & feet spheres
        const fwdX = Math.sin(h.yaw);
        const fwdZ = Math.cos(h.yaw);
        const proneY = h.y + Math.max(0.24, meta.height * 0.65);
        const offsets: readonly number[] = [-0.42, 0, 0.42];
        for (const off of offsets) {
          const hitT = intersectRaySphere(
            origin.x,
            origin.y,
            origin.z,
            dx,
            dy,
            dz,
            h.x + fwdX * off,
            proneY,
            h.z + fwdZ * off,
            hitRadius,
            bestChamT,
          );
          if (hitT !== null && (t === null || hitT < t)) {
            t = hitT;
          }
        }
      } else {
        // Test lower & upper body spheres so standing and crouched poses both feel responsive
        const lowY = h.y + Math.min(0.42, meta.height * 0.45);
        const highY = h.y + Math.max(0.48, meta.height * 0.78);

        const t1 = intersectRaySphere(
          origin.x,
          origin.y,
          origin.z,
          dx,
          dy,
          dz,
          h.x,
          lowY,
          h.z,
          hitRadius,
          bestChamT,
        );
        const t2 = intersectRaySphere(
          origin.x,
          origin.y,
          origin.z,
          dx,
          dy,
          dz,
          h.x,
          highY,
          h.z,
          hitRadius,
          bestChamT,
        );
        t = t1 !== null && t2 !== null ? Math.min(t1, t2) : (t1 ?? t2);
      }

      if (t !== null && t < bestChamT) {
        bestChamT = t;
        hitChameleon = h;
      }
    }

    if (hitChameleon) {
      this.shotsHitCount += 1;
      hitChameleon.spotted = true;
      hitChameleon.popOutTimer = 0.9;
      const endPos: Vec3Like = {
        x: origin.x + dx * bestChamT,
        y: origin.y + dy * bestChamT,
        z: origin.z + dz * bestChamT,
      };
      const tracer = this.pushTracer(origin, endPos, true);
      this.emit({ type: "shotgun-fired", tracer });
      this.emit({
        type: "chameleon-spotted",
        chameleonId: hitChameleon.id,
        x: hitChameleon.x,
        y: hitChameleon.y + 0.7,
        z: hitChameleon.z,
      });

      const left = this.countRemainingHiders();
      this.showToast(
        left === 0
          ? "ALL CHAMELEONS SPOTTED!"
          : `GOTCHA! ${hitChameleon.displayName} spotted (${String(left)} left)`,
        2.2,
      );
      if (left === 0) {
        this.enterRevealPhase(true);
      }
      return true;
    }

    // Missed shot: spawn rainbow tracer + wall splat decal, lose 1 heart
    const tracer = this.pushTracer(origin, hitPos, false);
    const splatColor =
      RAINBOW_TRACER_PALETTE[(this.nextSplatId - 1) % RAINBOW_TRACER_PALETTE.length] ?? "#3AF2FF";
    const splat: PaintSplatDecalState = {
      id: this.nextSplatId++,
      pos: hitPos,
      normal: hitNormal,
      colorHex: splatColor,
      radius: 0.42,
    };
    this.splats.push(splat);
    if (this.splats.length > MAX_WALL_SPLATS) {
      this.splats.shift();
    }

    this.seeker.missHearts = Math.max(0, this.seeker.missHearts - 1);
    this.emit({ type: "shotgun-fired", tracer });
    this.emit({
      type: "shot-miss",
      splat,
      remainingHearts: this.seeker.missHearts,
    });

    if (this.seeker.missHearts <= 0) {
      this.showToast("OUT OF MISS HEARTS!", 2.2);
      this.enterRevealPhase(false);
    } else {
      this.showToast(`MISS! ${String(this.seeker.missHearts)} Hearts Left`, 1.4);
    }
    return true;
  }

  triggerSonarPing(): void {
    if (this._role !== "seeker" || this._mode !== "hunt") {
      return;
    }
    if (this.seeker.sonarCooldown > 0) {
      return;
    }

    let nearest: MutableChameleon | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const h of this.hiders) {
      if (h.spotted) continue;
      const d = Math.hypot(h.x - this.seeker.x, h.z - this.seeker.z);
      if (d < bestDist) {
        bestDist = d;
        nearest = h;
      }
    }

    this.seeker.sonarCooldown = SEEKER_SONAR_COOLDOWN;
    if (!nearest) {
      this.emit({ type: "sonar-ping", hasTarget: false });
      return;
    }

    const dx = nearest.x - this.seeker.x;
    const dz = nearest.z - this.seeker.z;
    const len = Math.hypot(dx, dz) || 1;
    this.seeker.sonarTargetDir = { x: dx / len, y: 0, z: dz / len };
    this.seeker.sonarActiveTimer = SEEKER_SONAR_ACTIVE_SECONDS;
    nearest.tauntWaveTimer = TAUNT_WAVE_SECONDS;

    this.showToast("SONAR PING — Faint whistle detected!", 2.0);
    this.emit({ type: "sonar-ping", hasTarget: true });
    this.emit({
      type: "whistle-taunt",
      x: nearest.x,
      y: nearest.y + 0.8,
      z: nearest.z,
      fromPlayer: false,
    });
  }

  // ============================================================================
  // Debug / Camera Utilities
  // ============================================================================

  teleportPlayer(
    x: number,
    y: number,
    z: number,
    yaw?: number,
    pitch?: number,
    wallStuck?: boolean,
    normalX?: number,
    normalZ?: number,
  ): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      return;
    }
    const stage = getStageDefinition(this._stageId);
    const clampedX = clamp(x, -stage.arenaHalfW + 0.25, stage.arenaHalfW - 0.25);
    const clampedY = clamp(y, 0, stage.ceilingY - 0.8);
    const clampedZ = clamp(z, -stage.arenaHalfD + 0.25, stage.arenaHalfD - 0.25);

    if (this._role === "hider") {
      const player = this.getPlayerHiderMutable();
      if (!player) return;
      player.x = clampedX;
      player.y = clampedY;
      player.z = clampedZ;
      player.vx = 0;
      player.vy = 0;
      player.vz = 0;
      if (yaw !== undefined && Number.isFinite(yaw)) {
        player.yaw = normalizeAngle(yaw);
      }
      if (wallStuck !== undefined) {
        player.wallStuck = wallStuck;
        if (wallStuck) {
          player.wallNormalX = normalX !== undefined && Number.isFinite(normalX) ? normalX : 0;
          player.wallNormalZ = normalZ !== undefined && Number.isFinite(normalZ) ? normalZ : 1;
          this.wallStickMaxY = Math.max(0.05, stage.ceilingY - 1.55);
        }
      }
      player.grounded = clampedY <= 0.01 && !player.wallStuck;
      this.refreshPlayerCamo(player);
    } else {
      this.seeker.x = clampedX;
      this.seeker.y = clampedY;
      this.seeker.z = clampedZ;
      this.seeker.vx = 0;
      this.seeker.vy = 0;
      this.seeker.vz = 0;
      this.seeker.grounded = clampedY <= 0.01;
      if (yaw !== undefined && Number.isFinite(yaw)) {
        this.seeker.yaw = normalizeAngle(yaw);
      }
      if (pitch !== undefined && Number.isFinite(pitch)) {
        this.seeker.pitch = clamp(pitch, -1.25, 1.25);
      }
    }
  }

  setOrbit(yaw: number, pitch: number, distance?: number): void {
    if (Number.isFinite(yaw)) {
      this.orbitYaw = normalizeAngle(yaw);
    }
    if (Number.isFinite(pitch)) {
      this.orbitPitch = clamp(pitch, -0.35, 1.15);
    }
    if (distance !== undefined && Number.isFinite(distance)) {
      this.orbitDistance = clamp(distance, 1.8, 8.5);
    }
  }

  triggerRevealWithTracers(): void {
    const won = this._role === "hider" ? true : this.countRemainingHiders() === 0;
    this.enterRevealPhase(won);
    const startPos: Vec3Like = {
      x: this.seeker.x,
      y: this.seeker.y + SEEKER_EYE_STAND,
      z: this.seeker.z,
    };
    this.tracers = [];
    for (const h of this.hiders) {
      this.pushTracer(startPos, { x: h.x, y: h.y + 0.75, z: h.z }, true, 4.5);
    }
  }

  // ============================================================================
  // Fixed-Step Simulation Loop
  // ============================================================================

  step(dtSeconds: number, input: InputSnapshot, mouseDx: number, mouseDy: number): void {
    const dt = clamp(Number.isFinite(dtSeconds) ? dtSeconds : 0, 0, 0.1);

    // Handle pause toggle even if frozen is false and not in title
    if (input.justPressed.pause && this._mode !== "title") {
      if (this._activeOverlay !== "none") {
        this.setOverlay("none");
        return;
      }
      this.setPaused(this._mode !== "paused");
      return;
    }

    if (this._mode === "title") {
      this.stepTitleNavigation(input);
      return;
    }

    if (this._mode === "paused") {
      this.stepPauseNavigation(input);
      return;
    }

    if (this._mode === "reveal") {
      this.stepRevealNavigation(input, dt);
      return;
    }

    if (this._frozen || this._debugPanelPaused) {
      return;
    }

    // Immediate edge-triggered inputs handled once per frame before fixed-step accumulation
    this.handleActiveFrameInputs(input, mouseDx, mouseDy, dt);
    if (!this.isActivePhase()) {
      this.accumulator = 0;
      return;
    }

    this.accumulator += dt;
    while (this.accumulator >= FIXED_STEP_SECONDS) {
      this.accumulator -= FIXED_STEP_SECONDS;
      this.stepFixed(FIXED_STEP_SECONDS, input);
      if (!this.isActivePhase()) {
        this.accumulator = 0;
        break;
      }
    }
  }

  private isActivePhase(): boolean {
    return this._mode === "prep" || this._mode === "hunt";
  }

  private stepTitleNavigation(input: InputSnapshot): void {
    if (input.justPressed.down) {
      this.titleFocusIndex = (this.titleFocusIndex + 1) % 4;
      this.emit({ type: "ui-move" });
    } else if (input.justPressed.up) {
      this.titleFocusIndex = (this.titleFocusIndex + 3) % 4;
      this.emit({ type: "ui-move" });
    }

    if (this.titleFocusIndex === 1 && (input.justPressed.left || input.justPressed.right)) {
      this.selectRole(this._role === "hider" ? "seeker" : "hider");
    } else if (this.titleFocusIndex === 2 && (input.justPressed.left || input.justPressed.right)) {
      const idx = STAGE_ORDER.indexOf(this._stageId);
      const dir = input.justPressed.right ? 1 : -1;
      const next = STAGE_ORDER[(idx + dir + STAGE_ORDER.length) % STAGE_ORDER.length];
      if (next) this.selectStage(next, true);
    } else if (
      (this.titleFocusIndex === 0 || this.titleFocusIndex === 3) &&
      (input.justPressed.left || input.justPressed.right)
    ) {
      this.titleFocusIndex = this.titleFocusIndex === 0 ? 3 : 0;
      this.emit({ type: "ui-move" });
    }

    if (input.justPressed.confirm) {
      if (this.titleFocusIndex === 0) {
        this.startRound();
      } else if (this.titleFocusIndex === 1) {
        this.selectRole(this._role === "hider" ? "seeker" : "hider");
      } else if (this.titleFocusIndex === 2) {
        const idx = STAGE_ORDER.indexOf(this._stageId);
        const next = STAGE_ORDER[(idx + 1) % STAGE_ORDER.length];
        if (next) this.selectStage(next, true);
      } else {
        this.requestReturnToLauncher();
      }
    }
  }

  private stepPauseNavigation(input: InputSnapshot): void {
    if (input.justPressed.cancel) {
      this.setPaused(false);
      return;
    }
    if (input.justPressed.right || input.justPressed.down) {
      this.pauseFocusIndex = (this.pauseFocusIndex + 1) % 4;
      this.emit({ type: "ui-move" });
    } else if (input.justPressed.left || input.justPressed.up) {
      this.pauseFocusIndex = (this.pauseFocusIndex + 3) % 4;
      this.emit({ type: "ui-move" });
    }
    if (input.justPressed.confirm) {
      if (this.pauseFocusIndex === 0) {
        this.setPaused(false);
      } else if (this.pauseFocusIndex === 1) {
        this.startRound(this._role, this._stageId);
      } else if (this.pauseFocusIndex === 2) {
        this.resetRun(true);
      } else {
        this.requestReturnToLauncher();
      }
    }
  }

  private stepRevealNavigation(input: InputSnapshot, dt: number): void {
    // Keep tracer animations and pop-out wobbles ticking smoothly in reveal
    this.tickTimersOnly(dt);

    if (input.justPressed.right || input.justPressed.down) {
      this.revealFocusIndex = (this.revealFocusIndex + 1) % 4;
      this.emit({ type: "ui-move" });
    } else if (input.justPressed.left || input.justPressed.up) {
      this.revealFocusIndex = (this.revealFocusIndex + 3) % 4;
      this.emit({ type: "ui-move" });
    }
    if (input.justPressed.cancel) {
      this.resetRun(true);
      return;
    }
    if (input.justPressed.confirm) {
      if (this.revealFocusIndex === 0) {
        this.startRound(this._role, this._stageId);
      } else if (this.revealFocusIndex === 1) {
        this.swapRoleAndStart();
      } else if (this.revealFocusIndex === 2) {
        this.nextStageAndStart();
      } else {
        this.resetRun(true);
      }
    }
  }

  private handleActiveFrameInputs(
    input: InputSnapshot,
    mouseDx: number,
    mouseDy: number,
    dt: number,
  ): void {
    const mouseSensitivity = this.seeker.zooming ? 0.0014 : 0.0028;
    const stickSensitivity = this.seeker.zooming ? 1.35 : 2.55;
    const safeMouseDx = Number.isFinite(mouseDx) ? mouseDx : 0;
    const safeMouseDy = Number.isFinite(mouseDy) ? mouseDy : 0;
    const safeAimX = Number.isFinite(input.aimX) ? input.aimX : 0;
    const safeAimY = Number.isFinite(input.aimY) ? input.aimY : 0;

    // Camera rotation
    if (this._role === "hider") {
      const yawDelta = safeMouseDx * mouseSensitivity + safeAimX * stickSensitivity * dt;
      const pitchDelta = safeMouseDy * mouseSensitivity + safeAimY * stickSensitivity * 0.7 * dt;
      this.orbitYaw = normalizeAngle(this.orbitYaw + yawDelta);
      this.orbitPitch = clamp(this.orbitPitch + pitchDelta, -0.25, 1.12);
    } else if (this._mode === "hunt") {
      const yawDelta = safeMouseDx * mouseSensitivity + safeAimX * stickSensitivity * dt;
      const pitchDelta = -(safeMouseDy * mouseSensitivity + safeAimY * stickSensitivity * 0.7 * dt);
      this.seeker.yaw = normalizeAngle(this.seeker.yaw + yawDelta);
      this.seeker.pitch = clamp(this.seeker.pitch + pitchDelta, -1.22, 1.22);
    }

    // Hider Prep overlays & actions
    if (this._role === "hider" && this._mode === "prep") {
      if (this._activeOverlay === "paint") {
        this.handlePaintOverlayInputs(input, dt);
        return;
      }
      if (this._activeOverlay === "pose") {
        this.handlePoseOverlayInputs(input);
        return;
      }

      if (input.justPressed.actionTertiary) {
        this.setOverlay("paint");
        return;
      }
      if (input.justPressed.bumperRight) {
        this.setOverlay("pose");
        return;
      }
      if (input.justPressed.actionSecondary) {
        this.toggleWallStick();
      }
      if (input.justPressed.bumperLeft) {
        this.sampleNearbySurfaceFallback();
      }
      if (input.justPressed.triggerLeft) {
        this.lockHideEarly();
        return;
      }
      if (input.justPressed.confirm || input.justPressed.actionPrimary) {
        const player = this.getPlayerHiderMutable();
        if (player && player.grounded && !player.wallStuck) {
          player.vy = HIDER_JUMP_VELOCITY;
          player.grounded = false;
        }
      }
      if (input.justPressed.cancel) {
        const player = this.getPlayerHiderMutable();
        if (player && !player.wallStuck) {
          this.setPlayerPose(player.pose === "box-crouch" ? "stand" : "box-crouch");
        }
      }
      return;
    }

    // Hider Hunt actions
    if (this._role === "hider" && this._mode === "hunt") {
      if (input.justPressed.actionSecondary) {
        this.triggerWhistleTaunt();
      }
      return;
    }

    // Seeker Hunt actions
    if (this._role === "seeker" && this._mode === "hunt") {
      if (input.justPressed.triggerRight) {
        this.fireSeekerShot();
      }
      if (input.justPressed.bumperRight) {
        this.triggerSonarPing();
      }
      if (input.justPressed.confirm && this.seeker.grounded) {
        this.seeker.vy = SEEKER_JUMP_VELOCITY;
        this.seeker.grounded = false;
      }
    }
  }

  private handlePaintOverlayInputs(input: InputSnapshot, dt: number): void {
    if (input.justPressed.actionTertiary || input.justPressed.cancel) {
      this.setOverlay("none");
      return;
    }

    // LT (triggerLeft) cycles active Paint Studio control section so gamepad players can adjust
    // Swatches, Patterns, Body Zones, Brush Size, Hue/Sat/Val, Roughness, and Reset White.
    if (input.justPressed.triggerLeft) {
      const curIdx = PAINT_FOCUS_SECTIONS.indexOf(this.paintTool.focusSection);
      const next = PAINT_FOCUS_SECTIONS[(curIdx + 1) % PAINT_FOCUS_SECTIONS.length] ?? "swatch";
      this.paintTool = { ...this.paintTool, focusSection: next };
      this.emit({ type: "ui-move" });
    }

    const section = this.paintTool.focusSection;
    if (input.justPressed.dpadRight || input.justPressed.dpadLeft) {
      const dir = input.justPressed.dpadRight ? 1 : -1;
      this.adjustPaintSection(section, dir);
    }

    if (input.justPressed.dpadUp || input.justPressed.dpadDown) {
      if (section === "swatch") {
        // Quick mode default: D-Pad Up/Down adjusts gloss/roughness directly (matches Pause guide)
        const delta = input.justPressed.dpadUp ? -0.08 : 0.08;
        this.setPaintRoughness(this.paintTool.roughness + delta);
      } else {
        const curIdx = PAINT_FOCUS_SECTIONS.indexOf(section);
        const dir = input.justPressed.dpadDown ? 1 : -1;
        const next =
          PAINT_FOCUS_SECTIONS[
            (curIdx + dir + PAINT_FOCUS_SECTIONS.length) % PAINT_FOCUS_SECTIONS.length
          ] ?? "swatch";
        this.paintTool = { ...this.paintTool, focusSection: next };
        this.emit({ type: "ui-move" });
      }
    }

    if (section === "reset" && input.justPressed.confirm) {
      this.resetPaintWhite();
    }
    if (input.justPressed.bumperRight) {
      this.applyFillOrPattern();
    }
    if (input.justPressed.actionSecondary) {
      this.undoPaint();
    }
    if (input.justPressed.bumperLeft) {
      this.sampleNearbySurfaceFallback();
    }
    // Gamepad left stick moves paint reticle over screen (screen Y grows downward, matching moveY)
    const moveX = Number.isFinite(input.moveX) ? input.moveX : 0;
    const moveY = Number.isFinite(input.moveY) ? input.moveY : 0;
    if (Math.abs(moveX) > 0.01 || Math.abs(moveY) > 0.01) {
      this.paintTool = {
        ...this.paintTool,
        cursorU: clamp(this.paintTool.cursorU + moveX * 0.65 * dt, 0.05, 0.95),
        cursorV: clamp(this.paintTool.cursorV + moveY * 0.65 * dt, 0.05, 0.95),
      };
    }
  }

  private adjustPaintSection(section: PaintFocusSection, dir: 1 | -1): void {
    switch (section) {
      case "swatch": {
        const baseIdx = this.paintTool.swatchIndex >= 0 ? this.paintTool.swatchIndex : 0;
        this.selectSwatch(baseIdx + dir);
        break;
      }
      case "pattern": {
        const idx = PATTERN_ORDER.indexOf(this.paintTool.pattern);
        const next =
          PATTERN_ORDER[(idx + dir + PATTERN_ORDER.length) % PATTERN_ORDER.length] ?? "solid";
        this.setPaintPattern(next);
        break;
      }
      case "zone": {
        const idx = TARGET_ZONE_ORDER.indexOf(this.paintTool.targetZone);
        const next =
          TARGET_ZONE_ORDER[(idx + dir + TARGET_ZONE_ORDER.length) % TARGET_ZONE_ORDER.length] ??
          "all";
        this.setTargetZone(next);
        break;
      }
      case "brush": {
        const idx = BRUSH_SIZE_ORDER.indexOf(this.paintTool.brushSize);
        const next =
          BRUSH_SIZE_ORDER[(idx + dir + BRUSH_SIZE_ORDER.length) % BRUSH_SIZE_ORDER.length] ??
          "medium";
        this.setBrushSize(next);
        break;
      }
      case "hue":
        this.setPaintColorHsv(
          this.paintTool.hue + dir * 15,
          this.paintTool.saturation,
          this.paintTool.value,
        );
        this.emit({ type: "ui-move" });
        break;
      case "sat":
        this.setPaintColorHsv(
          this.paintTool.hue,
          this.paintTool.saturation + dir * 0.1,
          this.paintTool.value,
        );
        this.emit({ type: "ui-move" });
        break;
      case "val":
        this.setPaintColorHsv(
          this.paintTool.hue,
          this.paintTool.saturation,
          this.paintTool.value + dir * 0.1,
        );
        this.emit({ type: "ui-move" });
        break;
      case "roughness":
        this.setPaintRoughness(this.paintTool.roughness + dir * 0.08);
        this.emit({ type: "ui-move" });
        break;
      case "reset":
        this.resetPaintWhite();
        break;
    }
  }

  private handlePoseOverlayInputs(input: InputSnapshot): void {
    if (input.justPressed.bumperRight || input.justPressed.cancel) {
      this.setOverlay("none");
      return;
    }
    const cols = 4;
    if (input.justPressed.right) {
      this.poseFocusIndex = (this.poseFocusIndex + 1) % POSE_ORDER.length;
      this.emit({ type: "ui-move" });
    } else if (input.justPressed.left) {
      this.poseFocusIndex = (this.poseFocusIndex + POSE_ORDER.length - 1) % POSE_ORDER.length;
      this.emit({ type: "ui-move" });
    } else if (input.justPressed.down) {
      this.poseFocusIndex = (this.poseFocusIndex + cols) % POSE_ORDER.length;
      this.emit({ type: "ui-move" });
    } else if (input.justPressed.up) {
      this.poseFocusIndex = (this.poseFocusIndex + POSE_ORDER.length - cols) % POSE_ORDER.length;
      this.emit({ type: "ui-move" });
    }
    if (input.justPressed.confirm) {
      const chosen = POSE_ORDER[this.poseFocusIndex];
      if (chosen) {
        this.setPlayerPose(chosen);
      }
      this.setOverlay("none");
    }
  }

  private sampleNearbySurfaceFallback(): void {
    const player = this.getPlayerHiderMutable();
    if (!player) return;
    const stage = getStageDefinition(this._stageId);
    const sample = sampleStageSurfaceAtPoint(stage, player.x, player.y + 0.7, player.z);
    this.applyEyedropperSample(
      sample.colorHex,
      sample.roughness,
      sample.label,
      sample.secondaryHex,
    );
  }

  toggleWallStick(): void {
    const player = this.getPlayerHiderMutable();
    if (!player || this._role !== "hider" || this._mode !== "prep") return;

    const stage = getStageDefinition(this._stageId);
    if (player.wallStuck) {
      player.wallStuck = false;
      const radius = POSE_META[player.pose].radius;
      const resolved = this.moveWithStageCollisions(
        player.x,
        player.y,
        player.z,
        player.wallNormalX * 0.25,
        0,
        player.wallNormalZ * 0.25,
        radius,
        POSE_META[player.pose].height,
        stage,
      );
      player.x = resolved.x;
      player.y = resolved.y;
      player.z = resolved.z;
      player.vy = 0;
      player.grounded = resolved.grounded;
      this.refreshPlayerCamo(player);
      this.emit({ type: "wall-stick", stuck: false });
      return;
    }

    const stickRange = 1.15;
    let bestDist = stickRange;
    let snapX = player.x;
    let snapZ = player.z;
    let nx = 0;
    let nz = 0;
    let maxWallY = Math.max(0.05, stage.ceilingY - 1.55);
    let found = false;

    const nextPose: ChameleonPoseId = player.pose === "stand" ? "wall-hug" : player.pose;
    const snapOffset = Math.max(0.24, POSE_META[nextPose].radius + 0.02);

    // Check arena outer walls
    const distPosX = stage.arenaHalfW - player.x;
    if (distPosX < bestDist) {
      bestDist = distPosX;
      snapX = stage.arenaHalfW - snapOffset;
      snapZ = player.z;
      nx = -1;
      nz = 0;
      maxWallY = Math.max(0.05, stage.ceilingY - 1.55);
      found = true;
    }
    const distNegX = player.x + stage.arenaHalfW;
    if (distNegX < bestDist) {
      bestDist = distNegX;
      snapX = -stage.arenaHalfW + snapOffset;
      snapZ = player.z;
      nx = 1;
      nz = 0;
      maxWallY = Math.max(0.05, stage.ceilingY - 1.55);
      found = true;
    }
    const distPosZ = stage.arenaHalfD - player.z;
    if (distPosZ < bestDist) {
      bestDist = distPosZ;
      snapX = player.x;
      snapZ = stage.arenaHalfD - snapOffset;
      nx = 0;
      nz = -1;
      maxWallY = Math.max(0.05, stage.ceilingY - 1.55);
      found = true;
    }
    const distNegZ = player.z + stage.arenaHalfD;
    if (distNegZ < bestDist) {
      bestDist = distNegZ;
      snapX = player.x;
      snapZ = -stage.arenaHalfD + snapOffset;
      nx = 0;
      nz = 1;
      maxWallY = Math.max(0.05, stage.ceilingY - 1.55);
      found = true;
    }

    // Check wallStickable colliders
    for (const box of stage.colliders) {
      if (!box.wallStickable) continue;
      if (player.y + 0.6 < box.minY || player.y > box.maxY) continue;
      const boxMaxClimbY = Math.min(
        Math.max(0.05, stage.ceilingY - 1.55),
        Math.max(0.05, box.maxY - 0.6),
      );

      if (player.z >= box.minZ - 0.2 && player.z <= box.maxZ + 0.2) {
        const dRight = Math.abs(player.x - box.maxX);
        if (player.x >= box.maxX - 0.25 && dRight < bestDist) {
          bestDist = dRight;
          snapX = box.maxX + snapOffset;
          snapZ = clamp(player.z, box.minZ + 0.2, box.maxZ - 0.2);
          nx = 1;
          nz = 0;
          maxWallY = boxMaxClimbY;
          found = true;
        }
        const dLeft = Math.abs(player.x - box.minX);
        if (player.x <= box.minX + 0.25 && dLeft < bestDist) {
          bestDist = dLeft;
          snapX = box.minX - snapOffset;
          snapZ = clamp(player.z, box.minZ + 0.2, box.maxZ - 0.2);
          nx = -1;
          nz = 0;
          maxWallY = boxMaxClimbY;
          found = true;
        }
      }

      if (player.x >= box.minX - 0.2 && player.x <= box.maxX + 0.2) {
        const dFront = Math.abs(player.z - box.maxZ);
        if (player.z >= box.maxZ - 0.25 && dFront < bestDist) {
          bestDist = dFront;
          snapX = clamp(player.x, box.minX + 0.2, box.maxX - 0.2);
          snapZ = box.maxZ + snapOffset;
          nx = 0;
          nz = 1;
          maxWallY = boxMaxClimbY;
          found = true;
        }
        const dBack = Math.abs(player.z - box.minZ);
        if (player.z <= box.minZ + 0.25 && dBack < bestDist) {
          bestDist = dBack;
          snapX = clamp(player.x, box.minX + 0.2, box.maxX - 0.2);
          snapZ = box.minZ - snapOffset;
          nx = 0;
          nz = -1;
          maxWallY = boxMaxClimbY;
          found = true;
        }
      }
    }

    if (!found) {
      this.showToast("Move closer to a wall or frame to Wall-Stick!", 1.4);
      return;
    }

    this.wallStickMaxY = maxWallY;
    player.wallStuck = true;
    player.x = clamp(snapX, -stage.arenaHalfW + snapOffset, stage.arenaHalfW - snapOffset);
    player.z = clamp(snapZ, -stage.arenaHalfD + snapOffset, stage.arenaHalfD - snapOffset);
    player.y = clamp(player.y, 0.05, this.wallStickMaxY);
    player.vx = 0;
    player.vy = 0;
    player.vz = 0;
    player.grounded = false;
    player.wallNormalX = nx;
    player.wallNormalZ = nz;
    player.yaw = Math.atan2(nx, nz);
    if (player.pose === "stand") {
      player.pose = "wall-hug";
      this.poseFocusIndex = Math.max(0, POSE_ORDER.indexOf("wall-hug"));
    }
    this.refreshPlayerCamo(player);
    this.showToast("WALL-STUCK! Climb Up/Down or Press R/X to Detach", 1.8);
    this.emit({ type: "wall-stick", stuck: true });
  }

  private stepFixed(dt: number, input: InputSnapshot): void {
    this.tickTimersOnly(dt);

    // Phase timer countdown
    this.phaseTimeRemaining = Math.max(0, this.phaseTimeRemaining - dt);
    if (this.phaseTimeRemaining <= 0) {
      if (this._mode === "prep") {
        this.enterHuntPhase();
        return;
      }
      if (this._mode === "hunt") {
        // Time expired: Hider wins if still unspotted; Seeker loses if hiders remain
        const won = this._role === "hider";
        this.enterRevealPhase(won);
        return;
      }
    }

    if (this._role === "hider") {
      if (this._mode === "prep") {
        this.stepPlayerHiderMovement(dt, input, this._activeOverlay === "none");
      } else if (this._mode === "hunt") {
        this.stepHiderHunt(dt, input);
      }
    } else if (this._mode === "hunt") {
      this.stepPlayerSeekerMovement(dt, input);
    }
  }

  private tickTimersOnly(dt: number): void {
    if (this.toastTimer > 0) {
      this.toastTimer = Math.max(0, this.toastTimer - dt);
      if (this.toastTimer === 0) {
        this.toastText = null;
      }
    }
    if (this.buriedEventCooldown > 0) {
      this.buriedEventCooldown = Math.max(0, this.buriedEventCooldown - dt);
    }

    if (this.seeker.shotCooldown > 0) {
      this.seeker.shotCooldown = Math.max(0, this.seeker.shotCooldown - dt);
    }
    if (this.seeker.recoilTimer > 0) {
      this.seeker.recoilTimer = Math.max(0, this.seeker.recoilTimer - dt);
    }
    if (this.seeker.sonarCooldown > 0) {
      this.seeker.sonarCooldown = Math.max(0, this.seeker.sonarCooldown - dt);
    }
    if (this.seeker.sonarActiveTimer > 0) {
      this.seeker.sonarActiveTimer = Math.max(0, this.seeker.sonarActiveTimer - dt);
      if (this.seeker.sonarActiveTimer === 0) {
        this.seeker.sonarTargetDir = null;
      }
    }

    for (const h of this.hiders) {
      if (h.popOutTimer > 0) {
        h.popOutTimer = Math.max(0, h.popOutTimer - dt);
      }
      if (h.tauntWaveTimer > 0) {
        h.tauntWaveTimer = Math.max(0, h.tauntWaveTimer - dt);
      }
      if (h.tauntSurviveTimer > 0 && !h.spotted && this._mode === "hunt") {
        h.tauntSurviveTimer = Math.max(0, h.tauntSurviveTimer - dt);
        if (h.tauntSurviveTimer === 0 && h.isPlayer) {
          this.tauntBonusEarned += TAUNT_BONUS_POINTS;
          this.showToast(`DAREDEVIL TAUNT SURVIVED! +${String(TAUNT_BONUS_POINTS)}`, 2.2);
          this.emit({ type: "taunt-survived", bonus: TAUNT_BONUS_POINTS });
        }
      }
    }

    // Age rainbow tracers in-place with zero per-step allocations
    if (this.tracers.length > 0) {
      let writeIdx = 0;
      for (let i = 0; i < this.tracers.length; i += 1) {
        const tr = this.tracers[i];
        if (!tr) continue;
        tr.age += dt;
        if (tr.age < tr.maxAge) {
          this.tracers[writeIdx] = tr;
          writeIdx += 1;
        }
      }
      this.tracers.length = writeIdx;
    }
  }

  private stepPlayerHiderMovement(dt: number, input: InputSnapshot, allowMove: boolean): void {
    const player = this.getPlayerHiderMutable();
    if (!player) return;
    const stage = getStageDefinition(this._stageId);

    if (player.wallStuck) {
      if (allowMove) {
        let climb = 0;
        if (input.held.confirm || input.held.up) climb += 1;
        if (input.held.cancel || input.held.down) climb -= 1;
        const prevY = player.y;
        player.y = clamp(player.y + climb * HIDER_WALL_CLIMB_SPEED * dt, 0.05, this.wallStickMaxY);
        if (player.y !== prevY) {
          this.refreshPlayerCamo(player);
        }
      }
      return;
    }

    if (allowMove) {
      const rawMoveX = Number.isFinite(input.moveX) ? input.moveX : 0;
      const rawMoveY = Number.isFinite(input.moveY) ? input.moveY : 0;
      const moveLen = Math.hypot(rawMoveX, rawMoveY);
      if (moveLen > 0.05) {
        // Move relative to orbit camera forward (camera looks from orbitYaw toward player).
        // In Babylon left-handed coords: up × forward = (-cos(orbitYaw), 0, sin(orbitYaw)).
        // SharedInput uses screen-Y-down (moveY = -1 for W/LS-Up, +1 for S/LS-Down).
        const forwardX = -Math.sin(this.orbitYaw);
        const forwardZ = -Math.cos(this.orbitYaw);
        const rightX = -Math.cos(this.orbitYaw);
        const rightZ = Math.sin(this.orbitYaw);

        const normX = rawMoveX / Math.max(1, moveLen);
        const forwardInput = -rawMoveY / Math.max(1, moveLen);
        const dirX = rightX * normX + forwardX * forwardInput;
        const dirZ = rightZ * normX + forwardZ * forwardInput;

        player.vx = dirX * HIDER_MOVE_SPEED;
        player.vz = dirZ * HIDER_MOVE_SPEED;
        player.yaw = Math.atan2(dirX, dirZ);
      } else {
        player.vx = 0;
        player.vz = 0;
      }
    } else {
      player.vx = 0;
      player.vz = 0;
    }

    const wasBuriedBeforeResolve = player.camo.isBuriedWarning;
    const prevX = player.x;
    const prevY = player.y;
    const prevZ = player.z;
    player.vy += GRAVITY * dt;
    const radius = POSE_META[player.pose].radius;
    const resolved = this.moveWithStageCollisions(
      player.x,
      player.y,
      player.z,
      player.vx * dt,
      player.vy * dt,
      player.vz * dt,
      radius,
      POSE_META[player.pose].height,
      stage,
    );
    player.x = resolved.x;
    player.y = resolved.y;
    player.z = resolved.z;
    player.grounded = resolved.grounded;
    if (resolved.grounded && player.vy < 0) {
      player.vy = 0;
    }

    const moved = player.x !== prevX || player.y !== prevY || player.z !== prevZ;
    if (moved || wasBuriedBeforeResolve) {
      this.refreshPlayerCamo(player);
    }
    if (
      wasBuriedBeforeResolve ||
      (player.camo.isBuriedWarning && player.camo.buriedRatio > BURIED_WARNING_THRESHOLD)
    ) {
      // Gentle outward nudge from penetrating collider so player never softlocks
      if (player.camo.isBuriedWarning) {
        this.nudgeOutOfColliders(player, stage);
      }
      if (this.buriedEventCooldown <= 0) {
        this.buriedEventCooldown = BURIED_EVENT_COOLDOWN_SEC;
        this.showToast("BURIED TOO MUCH! Nudged clear of prop!", 1.4);
        this.emit({ type: "buried-warning" });
      }
    }
  }

  private stepHiderHunt(dt: number, input: InputSnapshot): void {
    const player = this.getPlayerHiderMutable();
    const stage = getStageDefinition(this._stageId);

    // Optional emergency flee: hold cancel (B) for 0.4s to break cover and sprint
    let playerMoving = false;
    if (player && !player.spotted) {
      if (input.held.cancel) {
        this.fleeHoldTimer += dt;
        if (this.fleeHoldTimer >= EMERGENCY_FLEE_HOLD_SEC) {
          this.emergencyFleeActive = true;
          if (player.wallStuck) {
            player.wallStuck = false;
            this.refreshPlayerCamo(player);
          }
        }
      } else {
        this.fleeHoldTimer = 0;
        this.emergencyFleeActive = false;
      }

      if (this.emergencyFleeActive) {
        this.stepPlayerHiderMovement(dt, input, true);
        playerMoving = Math.hypot(player.vx, player.vz) > 0.2;
      }
    }

    // Step AI Seeker patrol, vision cone, suspicion, close-call bonus & rainbow fire
    this.stepAiSeeker(dt, stage, player, playerMoving);
  }

  private stepAiSeeker(
    dt: number,
    stage: StageDefinition,
    player: MutableChameleon | null,
    playerMoving: boolean,
  ): void {
    const seeker = this.seeker;

    if (player) {
      const dist = Math.hypot(player.x - seeker.x, player.z - seeker.z);
      seeker.distanceToPlayerHider = Math.round(dist * 100) / 100;
      this.heartbeatIntensity = clamp((7.5 - dist) / 6.0, 0, 1);

      if (dist <= CLOSE_CALL_DISTANCE && !player.spotted) {
        this.seekerWasWithinCloseCall = true;
      } else if (
        this.seekerWasWithinCloseCall &&
        dist > CLOSE_CALL_DISTANCE + 1.4 &&
        !player.spotted
      ) {
        this.seekerWasWithinCloseCall = false;
        this.closeCallBonusEarned += CLOSE_CALL_BONUS_POINTS;
        this.showToast(`CLOSE CALL! +${String(CLOSE_CALL_BONUS_POINTS)} Nerve Bonus`, 2.0);
        this.emit({ type: "close-call", bonus: CLOSE_CALL_BONUS_POINTS });
      }
    }

    // Transition cleanly out of shot cooldown back into active patrol
    if (seeker.aiBehavior === "cooldown" && seeker.shotCooldown <= 0) {
      seeker.aiBehavior = "patrol";
      seeker.aiWaypointIndex =
        (seeker.aiWaypointIndex + 1) % Math.max(1, stage.patrolWaypoints.length);
      seeker.aiTargetPos = stage.patrolWaypoints[seeker.aiWaypointIndex] ?? { x: 0, y: 0, z: 0 };
      this.aiStuckTimer = 0;
    }

    // Choose target waypoint or investigation point
    let target = seeker.aiTargetPos;
    if (!target) {
      target = stage.patrolWaypoints[seeker.aiWaypointIndex % stage.patrolWaypoints.length] ?? {
        x: 0,
        y: 0,
        z: 0,
      };
      seeker.aiTargetPos = target;
    }

    const toTx = target.x - seeker.x;
    const toTz = target.z - seeker.z;
    const distToTarget = Math.hypot(toTx, toTz);

    if (distToTarget < 0.75) {
      this.aiStuckTimer = 0;
      if (seeker.aiBehavior === "investigate") {
        seeker.aiBehavior = "patrol";
      }
      seeker.aiWaypointIndex =
        (seeker.aiWaypointIndex + 1) % Math.max(1, stage.patrolWaypoints.length);
      const nextWp = stage.patrolWaypoints[seeker.aiWaypointIndex] ?? { x: 0, y: 0, z: 0 };
      seeker.aiTargetPos = nextWp;
    } else if (seeker.aiBehavior !== "aiming") {
      const speed =
        seeker.aiBehavior === "investigate" ? AI_SEEKER_INVESTIGATE_SPEED : AI_SEEKER_PATROL_SPEED;
      const desiredYaw = Math.atan2(toTx, toTz);
      const diff = normalizeAngle(desiredYaw - seeker.yaw);
      seeker.yaw = normalizeAngle(seeker.yaw + clamp(diff, -3.2 * dt, 3.2 * dt));

      const stepDist = Math.min(distToTarget, speed * dt);
      const vx = (toTx / distToTarget) * stepDist;
      const vz = (toTz / distToTarget) * stepDist;
      const prevX = seeker.x;
      const prevZ = seeker.z;
      const moved = this.moveWithStageCollisions(
        seeker.x,
        seeker.y,
        seeker.z,
        vx,
        0,
        vz,
        SEEKER_RADIUS,
        1.6,
        stage,
      );
      seeker.x = moved.x;
      seeker.z = moved.z;

      // Recover cleanly if target lies inside a table/dresser or across a partition wall
      const actualMove = Math.hypot(seeker.x - prevX, seeker.z - prevZ);
      if (actualMove < stepDist * 0.2) {
        this.aiStuckTimer += dt;
        if (this.aiStuckTimer >= 0.9) {
          this.aiStuckTimer = 0;
          seeker.aiBehavior = "patrol";
          seeker.aiWaypointIndex =
            (seeker.aiWaypointIndex + 1) % Math.max(1, stage.patrolWaypoints.length);
          seeker.aiTargetPos = stage.patrolWaypoints[seeker.aiWaypointIndex] ?? {
            x: 0,
            y: 0,
            z: 0,
          };
        }
      } else {
        this.aiStuckTimer = Math.max(0, this.aiStuckTimer - dt * 2);
      }
    }

    // Do not accumulate suspicion during post-shot cooldown recovery
    if (seeker.aiBehavior === "cooldown" || seeker.shotCooldown > 0) {
      return;
    }

    // Vision cone detection against all unspotted hiders
    const eyeY = seeker.y + SEEKER_EYE_STAND;
    const fwdX = Math.sin(seeker.yaw);
    const fwdZ = Math.cos(seeker.yaw);

    let bestTarget: MutableChameleon | null = null;
    let bestVisibility = 0;

    for (const h of this.hiders) {
      if (h.spotted) continue;
      const dx = h.x - seeker.x;
      const dz = h.z - seeker.z;
      const dist = Math.hypot(dx, dz);
      if (dist > AI_SEEKER_VISION_RANGE || dist < 0.01) continue;

      const dot = (dx * fwdX + dz * fwdZ) / dist;
      if (dot < AI_SEEKER_VISION_COS && dist > 1.8) continue;

      const targetY = h.y + POSE_META[h.pose].height * 0.55;
      if (!hasLineOfSight(seeker.x, eyeY, seeker.z, h.x, targetY, h.z, stage)) continue;

      const camoFactor = 1 - h.camo.totalPercent / 100;
      const distFactor = clamp(1 - dist / AI_SEEKER_VISION_RANGE, 0.15, 1.0);
      const movePenalty = h.isPlayer && playerMoving ? 0.85 : 0;
      const buriedPenalty = h.camo.isBuriedWarning ? 0.35 : 0;

      // High-camo stationary chameleons (>= 82%) stay nearly invisible unless seeker is point-blank
      const visibility =
        camoFactor * distFactor * 1.65 +
        movePenalty +
        buriedPenalty -
        (h.camo.totalPercent >= 82 && !playerMoving && dist > 2.0 ? 0.25 : 0);

      if (visibility > bestVisibility) {
        bestVisibility = visibility;
        bestTarget = h;
      }
    }

    if (bestTarget && bestVisibility > 0.14) {
      if (this.aiSuspicionTargetId !== bestTarget.id) {
        seeker.suspicion = 0;
        this.aiSuspicionTargetId = bestTarget.id;
      }
      seeker.suspicion = clamp(seeker.suspicion + bestVisibility * dt * 0.85, 0, 1);
      if (seeker.suspicion >= 0.92 && seeker.shotCooldown <= 0) {
        seeker.aiBehavior = "aiming";
        this.fireAiSeekerShotAt(bestTarget);
        return;
      }
      if (seeker.suspicion >= 0.35) {
        seeker.aiBehavior = "suspicious";
        seeker.aiTargetPos = { x: bestTarget.x, y: 0, z: bestTarget.z };
      }
    } else {
      seeker.suspicion = Math.max(0, seeker.suspicion - dt * 0.24);
      if (seeker.suspicion === 0) {
        this.aiSuspicionTargetId = null;
      }
      if (seeker.suspicion < 0.2 && seeker.aiBehavior === "suspicious") {
        seeker.aiBehavior = "patrol";
        seeker.aiTargetPos = stage.patrolWaypoints[
          seeker.aiWaypointIndex % Math.max(1, stage.patrolWaypoints.length)
        ] ?? { x: 0, y: 0, z: 0 };
      }
    }
  }

  private fireAiSeekerShotAt(target: MutableChameleon): void {
    const seeker = this.seeker;
    seeker.shotCooldown = 1.4;
    seeker.recoilTimer = SEEKER_RECOIL_SECONDS;
    seeker.suspicion = 0;
    this.aiSuspicionTargetId = null;
    seeker.aiBehavior = "cooldown";

    const origin: Vec3Like = { x: seeker.x, y: seeker.y + SEEKER_EYE_STAND, z: seeker.z };
    const end: Vec3Like = { x: target.x, y: target.y + 0.65, z: target.z };
    target.spotted = true;
    target.popOutTimer = 0.9;

    const tracer = this.pushTracer(origin, end, true);
    this.emit({ type: "shotgun-fired", tracer });
    this.emit({
      type: "chameleon-spotted",
      chameleonId: target.id,
      x: target.x,
      y: target.y + 0.7,
      z: target.z,
    });

    if (target.isPlayer) {
      this.showToast("SPOTTED BY THE SEEKER!", 2.4);
      this.enterRevealPhase(false);
    } else {
      this.showToast(`${target.displayName} was spotted!`, 1.8);
    }
  }

  private stepPlayerSeekerMovement(dt: number, input: InputSnapshot): void {
    const stage = getStageDefinition(this._stageId);
    const seeker = this.seeker;

    seeker.crouching = input.held.cancel;
    seeker.zooming = input.held.triggerLeft;

    const targetFov = seeker.zooming ? ZOOM_CAMERA_FOV : DEFAULT_CAMERA_FOV;
    this.cameraFov = lerp(this.cameraFov, targetFov, Math.min(1, dt * 12));

    const rawMoveX = Number.isFinite(input.moveX) ? input.moveX : 0;
    const rawMoveY = Number.isFinite(input.moveY) ? input.moveY : 0;
    const moveLen = Math.hypot(rawMoveX, rawMoveY);
    if (moveLen > 0.05) {
      const fwdX = Math.sin(seeker.yaw);
      const fwdZ = Math.cos(seeker.yaw);
      const rightX = Math.cos(seeker.yaw);
      const rightZ = -Math.sin(seeker.yaw);
      const speed = seeker.crouching ? SEEKER_CROUCH_SPEED : SEEKER_MOVE_SPEED;
      const nx = rawMoveX / Math.max(1, moveLen);
      const forwardInput = -rawMoveY / Math.max(1, moveLen);

      seeker.vx = (rightX * nx + fwdX * forwardInput) * speed;
      seeker.vz = (rightZ * nx + fwdZ * forwardInput) * speed;
    } else {
      seeker.vx = 0;
      seeker.vz = 0;
    }

    seeker.vy += GRAVITY * dt;
    const resolved = this.moveWithStageCollisions(
      seeker.x,
      seeker.y,
      seeker.z,
      seeker.vx * dt,
      seeker.vy * dt,
      seeker.vz * dt,
      SEEKER_RADIUS,
      seeker.crouching ? 1.1 : 1.65,
      stage,
    );
    seeker.x = resolved.x;
    seeker.y = resolved.y;
    seeker.z = resolved.z;
    seeker.grounded = resolved.grounded;
    if (resolved.grounded && seeker.vy < 0) {
      seeker.vy = 0;
    }
  }

  private moveWithStageCollisions(
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    radius: number,
    height: number,
    stage: StageDefinition,
  ): { readonly x: number; readonly y: number; readonly z: number; readonly grounded: boolean } {
    let nx = clamp(x + dx, -stage.arenaHalfW + radius, stage.arenaHalfW - radius);
    let nz = clamp(z + dz, -stage.arenaHalfD + radius, stage.arenaHalfD - radius);
    let ny = y + dy;
    let grounded = false;

    // Resolve horizontal overlap against solid colliders
    for (const box of stage.colliders) {
      if (box.solid === false) continue;
      // Allow standing cleanly on top of climbable surfaces
      if (y >= box.maxY - 0.14) continue;
      if (ny + height <= box.minY + 0.05) continue;

      const closestX = clamp(nx, box.minX, box.maxX);
      const closestZ = clamp(nz, box.minZ, box.maxZ);
      const distX = nx - closestX;
      const distZ = nz - closestZ;
      const distSq = distX * distX + distZ * distZ;

      if (distSq < radius * radius) {
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          nx += (distX / dist) * push;
          nz += (distZ / dist) * push;
        } else {
          // Center inside AABB: push along shallowest horizontal exit axis
          const penLeft = Math.abs(nx - box.minX);
          const penRight = Math.abs(box.maxX - nx);
          const penBack = Math.abs(nz - box.minZ);
          const penFront = Math.abs(box.maxZ - nz);
          const minPen = Math.min(penLeft, penRight, penBack, penFront);
          if (minPen === penLeft) nx = box.minX - radius;
          else if (minPen === penRight) nx = box.maxX + radius;
          else if (minPen === penBack) nz = box.minZ - radius;
          else nz = box.maxZ + radius;
        }
      }
    }

    // Re-clamp to outer bounds after pushout
    nx = clamp(nx, -stage.arenaHalfW + radius, stage.arenaHalfW - radius);
    nz = clamp(nz, -stage.arenaHalfD + radius, stage.arenaHalfD - radius);

    // Resolve vertical landing on climbable collider tops & floor
    let floorY = 0;
    for (const box of stage.colliders) {
      if (box.solid === false) continue;
      const overlapsXZ =
        nx + radius * 0.7 > box.minX &&
        nx - radius * 0.7 < box.maxX &&
        nz + radius * 0.7 > box.minZ &&
        nz - radius * 0.7 < box.maxZ;
      if (overlapsXZ && y >= box.maxY - 0.18 && box.maxY > floorY) {
        floorY = box.maxY;
      }
    }

    if (ny <= floorY) {
      ny = floorY;
      grounded = true;
    } else if (ny + height > stage.ceilingY) {
      ny = stage.ceilingY - height;
    }

    return { x: nx, y: ny, z: nz, grounded };
  }

  private nudgeOutOfColliders(player: MutableChameleon, stage: StageDefinition): void {
    const radius = POSE_META[player.pose].radius;
    const resolved = this.moveWithStageCollisions(
      player.x,
      player.y,
      player.z,
      0,
      0,
      0,
      radius + 0.04,
      POSE_META[player.pose].height,
      stage,
    );
    player.x = resolved.x;
    player.z = resolved.z;
    player.grounded = resolved.grounded;
    this.refreshPlayerCamo(player);
  }

  private enterHuntPhase(): void {
    this._activeOverlay = "none";
    this._mode = "hunt";
    this.phaseDuration = this._role === "hider" ? HIDER_HUNT_SECONDS : SEEKER_HUNT_SECONDS;
    this.phaseTimeRemaining = this.phaseDuration;
    this.showToast(
      this._role === "hider"
        ? "HUNT PHASE — Stay Still! Press X for Daredevil Whistle!"
        : "HUNT PHASE — Spot all 5 Chameleons!",
      2.6,
    );
    this.emit({ type: "phase-changed", mode: "hunt" });
  }

  private enterRevealPhase(won: boolean): void {
    this._activeOverlay = "none";
    this._mode = "reveal";
    this.revealFocusIndex = 0;
    this.heartbeatIntensity = 0;
    this.seeker.zooming = false;
    this.cameraFov = DEFAULT_CAMERA_FOV;

    let baseScore: number;
    let camoScore: number;
    let nerveOrAccuracyScore: number;
    let tauntOrSpeedScore: number;
    let headline: string;
    let detailLine: string;
    let bestCamoForRecord = 0;

    if (this._role === "hider") {
      const player = this.getPlayerHiderMutable();
      const camoPct = player?.camo.totalPercent ?? 0;
      bestCamoForRecord = camoPct;
      const survivedFraction = clamp(
        1 - this.phaseTimeRemaining / Math.max(1, HIDER_HUNT_SECONDS),
        0,
        1,
      );
      baseScore = won ? 900 : Math.round(survivedFraction * 520);
      camoScore = Math.round(camoPct * 7);
      nerveOrAccuracyScore = this.closeCallBonusEarned + this.quickHideBonus;
      tauntOrSpeedScore = this.tauntBonusEarned;
      headline = won ? "UNDETECTED MASTERPIECE!" : "BUSTED IN LIVING COLOR!";
      detailLine = `${String(camoPct)}% Camo Blend • ${won ? "Survived Full Hunt" : "Spotted by Seeker"}`;
    } else {
      const found = this.hiders.length - this.countRemainingHiders();
      baseScore = found * 260 + (won ? 400 : 0);
      camoScore =
        found > 0
          ? Math.round(this.seeker.missHearts * 90 * (found / Math.max(1, this.hiders.length)))
          : 0;
      const accuracy = this.shotsFiredCount > 0 ? this.shotsHitCount / this.shotsFiredCount : 0;
      nerveOrAccuracyScore = Math.round(accuracy * 320);
      tauntOrSpeedScore = won ? Math.round(this.phaseTimeRemaining * 6) : 0;
      headline = won ? "ALL CHAMELEONS CAUGHT!" : "CHAMELEONS ESCAPED!";
      detailLine = `${String(found)}/${String(this.hiders.length)} Found • ${String(this.seeker.missHearts)} Hearts Left`;
    }

    const totalScore = baseScore + camoScore + nerveOrAccuracyScore + tauntOrSpeedScore;
    const rank = computeRank(totalScore);
    const { updated, isNewBest } = recordRoundResult(
      this.highScores,
      this._stageId,
      this._role,
      totalScore,
      bestCamoForRecord,
      this.storage,
    );
    this.highScores = updated;

    const breakdown: RoundScoreBreakdown = {
      role: this._role,
      stageId: this._stageId,
      won,
      baseScore,
      camoScore,
      nerveOrAccuracyScore,
      tauntOrSpeedScore,
      totalScore,
      rank,
      isNewBest,
      headline,
      detailLine,
    };

    this.revealBreakdown = breakdown;
    this.emit({ type: "phase-changed", mode: "reveal" });
    this.emit({ type: "round-reveal", breakdown });
  }

  private pushTracer(
    start: Vec3Like,
    end: Vec3Like,
    hitChameleon: boolean,
    maxAge = TRACER_LIFETIME_SECONDS,
  ): RainbowTracerState {
    const tracer: MutableTracer = {
      id: this.nextTracerId++,
      start,
      end,
      hitChameleon,
      age: 0,
      maxAge,
    };
    this.tracers.push(tracer);
    if (this.tracers.length > MAX_ACTIVE_TRACERS) {
      this.tracers.shift();
    }
    return { ...tracer };
  }

  private countRemainingHiders(): number {
    let count = 0;
    for (const h of this.hiders) {
      if (!h.spotted) count += 1;
    }
    return count;
  }

  getSnapshot(): MecchaSnapshot {
    const hiderSnapshots: ChameleonActorState[] = [];
    let playerHider: ChameleonActorState | null = null;
    for (let i = 0; i < this.hiders.length; i += 1) {
      const h = this.hiders[i];
      if (!h) continue;
      const snapHider: ChameleonActorState = { ...h };
      hiderSnapshots.push(snapHider);
      if (h.isPlayer) {
        playerHider = snapHider;
      }
    }

    const tracerSnapshots: readonly RainbowTracerState[] =
      this.tracers.length === 0
        ? EMPTY_TRACERS
        : this.tracers.map((tr) => ({
            id: tr.id,
            start: tr.start,
            end: tr.end,
            hitChameleon: tr.hitChameleon,
            age: tr.age,
            maxAge: tr.maxAge,
          }));

    return {
      mode: this._mode,
      role: this._role,
      stageId: this._stageId,
      activeOverlay: this._activeOverlay,
      phaseTimeRemaining: this.phaseTimeRemaining,
      phaseDuration: this.phaseDuration,
      worldRevision: this._worldRevision,
      frozen: this._frozen,
      paused: this._mode === "paused",
      pausedFromMode: this.modeBeforePause,
      titleFocusIndex: this.titleFocusIndex,
      pauseFocusIndex: this.pauseFocusIndex,
      revealFocusIndex: this.revealFocusIndex,
      poseFocusIndex: this.poseFocusIndex,
      paintTool: this.paintTool,
      hiders: hiderSnapshots,
      playerHider,
      seeker: { ...this.seeker },
      remainingHiders: this.countRemainingHiders(),
      totalHiders: this.hiders.length,
      orbitYaw: this.orbitYaw,
      orbitPitch: this.orbitPitch,
      orbitDistance: this.orbitDistance,
      cameraFov: this.cameraFov,
      heartbeatIntensity: this.heartbeatIntensity,
      toastText: this.toastText,
      tracers: tracerSnapshots,
      splats: this.splats.length === 0 ? EMPTY_SPLATS : [...this.splats],
      revealBreakdown: this.revealBreakdown,
      highScores: this.highScores,
    };
  }

  getDebugState(): Record<string, unknown> {
    const playerHider = this.getPlayerHiderMutable();
    const activePlayerPos =
      this._role === "hider" && playerHider
        ? {
            x: Math.round(playerHider.x * 100) / 100,
            y: Math.round(playerHider.y * 100) / 100,
            z: Math.round(playerHider.z * 100) / 100,
            yaw: Math.round(playerHider.yaw * 1000) / 1000,
            pitch: 0,
          }
        : {
            x: Math.round(this.seeker.x * 100) / 100,
            y: Math.round(this.seeker.y * 100) / 100,
            z: Math.round(this.seeker.z * 100) / 100,
            yaw: Math.round(this.seeker.yaw * 1000) / 1000,
            pitch: Math.round(this.seeker.pitch * 1000) / 1000,
          };

    return {
      mode: this._mode,
      role: this._role,
      stageId: this._stageId,
      activeOverlay: this._activeOverlay,
      isPaused: this._mode === "paused",
      frozen: this._frozen,
      phaseTimeRemaining: Math.round(this.phaseTimeRemaining * 100) / 100,
      worldRevision: this._worldRevision,
      camoPercent: playerHider?.camo.totalPercent ?? 0,
      pose: playerHider?.pose ?? "stand",
      roughness: playerHider?.paint.roughness ?? this.paintTool.roughness,
      activeHex: this.paintTool.activeHex,
      pattern: this.paintTool.pattern,
      isBuriedWarning: playerHider?.camo.isBuriedWarning ?? false,
      wallStuck: playerHider?.wallStuck ?? false,
      remainingHiders: this.countRemainingHiders(),
      totalHiders: this.hiders.length,
      missHearts: this.seeker.missHearts,
      zooming: this.seeker.zooming,
      revealRank: this.revealBreakdown?.rank ?? null,
      revealScore: this.revealBreakdown?.totalScore ?? null,
      player: activePlayerPos,
    };
  }
}
