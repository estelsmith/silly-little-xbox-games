import type { InputSnapshot } from "../../shared/input.ts";
import {
  BODY_DISCOVERY_CLOSE_RANGE,
  BODY_DISCOVERY_RANGE,
  CAUTIOUS_GLANCE_DURATION_SEC,
  CAUTIOUS_GLANCE_INTERVAL_SEC,
  DETECT_FOV_COS,
  DETECT_HEAR_STALK_RANGE,
  DETECT_HEAR_WALK_RANGE,
  DETECT_VISION_STALK_RANGE,
  DETECT_VISION_WALK_RANGE,
  DETECT_WITNESS_RANGE,
  EVIL_TIER_1_TO_2_CHARGE,
  EVIL_TIER_2_TO_3_CHARGE,
  EVIL_TIER_3_DURATION_SEC,
  FLEE_CALM_DURATION_SEC,
  FUSE_BOX_INTERACT_RANGE,
  getNightPreset,
  getPlayableCharacterIndex,
  getPlayableCharacterSpec,
  HEARTBEAT_MAX_RANGE,
  NIGHT_PRESETS,
  PLAYABLE_CHARACTERS,
  PLAYER_LUNGE_SPEED,
  PLAYER_MAX_PITCH,
  PLAYER_MIN_PITCH,
  PLAYER_PITCH_SPEED,
  PLAYER_RADIUS,
  PLAYER_SPAWN,
  PLAYER_STALK_SPEED,
  PLAYER_TURN_SPEED,
  PLAYER_WALK_SPEED,
  SLASH_COOLDOWN_SEC,
  SLASH_DURATION_SEC,
  SLASH_HALF_ANGLE_RAD,
  SLASH_HIT_WINDOW_END,
  SLASH_HIT_WINDOW_START,
  SLASH_LUNGE_DURATION_SEC,
  SLASH_RANGE,
  STALK_FILL_RATE_PER_SEC,
  STALK_MAX_RANGE,
  STALK_VIEW_COS,
  SUSPICION_DECAY_RATE,
  SUSPICION_FILL_RATE,
  TOWN_FUSE_BOXES,
  TOWN_HALF_SIZE,
  TOWN_HOUSES,
  TOWN_PROPS,
  TOWNSPEOPLE_SPECS,
  TOWNSPERSON_FLEE_SPEED,
  TOWNSPERSON_INJURED_FLEE_SPEED,
  TOWNSPERSON_MAX_HP,
  TOWNSPERSON_RADIUS,
  TOWNSPERSON_WALK_SPEED,
  WATCH_FOV_COS,
  WATCH_VISION_MULT,
  type NightId,
  type NightPreset,
  type PlayableCharacterId,
  type PlayableCharacterSpec,
  type TownspersonArchetype,
  type TownspersonModelVariant,
} from "./config.ts";
import {
  KILL_CAM_TIMINGS,
  STANDARD_KILL_CAM_VARIANTS,
  computeKillCamPose,
  getKillCamProgress,
  type KillCamState,
  type KillCamVariant,
} from "./killCams.ts";
import {
  computeNightScore,
  loadNightRecords,
  saveNightRecord,
  type NightRecordsMap,
  type NightScoreBreakdown,
} from "./scoring.ts";
import {
  buildTownColliders,
  findEnvironmentalKillAnchor,
  getWaypointById,
  hasLineOfSight,
  hasPhysicalLineOfClearance,
  isPointInsideEnterableHouse,
  resolveCircleMovement,
  steerAroundObstacles,
  type EnvironmentalKillAnchor,
  type MapCollider,
  type MutableResolveMovementResult,
} from "./townMap.ts";

export type GameMode = "menu" | "character-select" | "playing" | "paused" | "victory";
export type CameraPerspective = "third-person" | "first-person";
export type EvilWithinTier = 1 | 2 | 3;
type TownspersonState =
  "routine_walk" | "routine_idle" | "investigate_fuse" | "suspicious" | "fleeing" | "eliminated";

type ContextualPromptKind =
  "sedan-slam" | "wall-pin" | "silent-kill" | "exposed-kill" | "slash" | "fuse-box";

export interface ContextualPrompt {
  readonly kind: ContextualPromptKind;
  readonly label: string;
}

export interface FuseBoxEntity {
  readonly id: string;
  readonly houseId: string;
  readonly label: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly inspectX: number;
  readonly inspectZ: number;
  sabotaged: boolean;
}

export interface TownspersonEntity {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly variant: TownspersonModelVariant;
  readonly archetype: TownspersonArchetype;
  readonly homeHouseId?: string;
  readonly route: readonly number[];
  routeIndex: number;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  walkPhase: number;
  hp: number;
  readonly maxHp: number;
  state: TownspersonState;
  idleTimer: number;
  suspicion: number; // 0..1
  alertTimer: number;
  lastHeardX: number;
  lastHeardZ: number;
  eliminatedProgress: number; // 0..1 fall animation
  corpsePitchX: number;
  corpseY: number;
  corpseOnHood: boolean;
  bodyDiscovered: boolean;
  glanceCooldown: number;
  glanceTimer: number;
  investigateX: number;
  investigateZ: number;
  investigateExitX: number;
  investigateExitZ: number;
  investigateCornerX: number;
  investigateCornerZ: number;
  investigateStage: 0 | 1 | 2;
  investigateHouseId: string | null;
}

export interface HudToast {
  readonly text: string;
  readonly tone: "blood" | "stealth" | "alert" | "info";
  remainingSec: number;
}

export type SimEvent =
  | { readonly type: "slash"; readonly x: number; readonly z: number; readonly yaw: number }
  | {
      readonly type: "hit";
      readonly targetId: string;
      readonly targetName: string;
      readonly x: number;
      readonly z: number;
      readonly remainingHp: number;
    }
  | {
      readonly type: "kill";
      readonly targetId: string;
      readonly targetName: string;
      readonly x: number;
      readonly z: number;
      readonly stealth: boolean;
    }
  | {
      readonly type: "killCamImpact";
      readonly x: number;
      readonly z: number;
      readonly heavy: boolean;
    }
  | {
      readonly type: "fuseSabotaged";
      readonly fuseId: string;
      readonly houseId: string;
      readonly x: number;
      readonly z: number;
    }
  | {
      readonly type: "bodyDiscovered";
      readonly finderId: string;
      readonly victimId: string;
      readonly x: number;
      readonly z: number;
    }
  | { readonly type: "spotted"; readonly targetId: string; readonly x: number; readonly z: number }
  | { readonly type: "footstep"; readonly stalking: boolean }
  | { readonly type: "cameraToggle"; readonly mode: CameraPerspective }
  | { readonly type: "evilTierUp"; readonly tier: 2 | 3 }
  | { readonly type: "evilTierDown"; readonly tier: 2 }
  | { readonly type: "victory" }
  | { readonly type: "uiMove" }
  | { readonly type: "uiConfirm" }
  | { readonly type: "uiBack" };

const MENU_OPTIONS = ["start", "character", "launcher"] as const;
const PAUSE_OPTIONS = ["resume", "restart", "menu"] as const;
const EMPTY_EVENTS: readonly SimEvent[] = [];
const PROMPT_SEDAN_SLAM: ContextualPrompt = { kind: "sedan-slam", label: "HOOD SLAM" };
const PROMPT_WALL_PIN: ContextualPrompt = { kind: "wall-pin", label: "WALL PIN" };
const PROMPT_SILENT_KILL: ContextualPrompt = { kind: "silent-kill", label: "SILENT KILL" };
const PROMPT_EXPOSED_KILL: ContextualPrompt = { kind: "exposed-kill", label: "EXPOSED KILL" };
const PROMPT_SLASH: ContextualPrompt = { kind: "slash", label: "SLASH" };
const PROMPT_FUSE_BOX: ContextualPrompt = { kind: "fuse-box", label: "CUT POWER" };

export type MenuOptionId = (typeof MENU_OPTIONS)[number];
export type PauseOptionId = (typeof PAUSE_OPTIONS)[number];
export type VictoryOptionId = "next" | "restart" | "menu";

const TWO_PI = Math.PI * 2;
const MOUSE_LOOK_DELTA_CLAMP = 300;
const DEFAULT_CORPSE_PITCH_X = Math.PI / 2 - 0.06;
const DEFAULT_CORPSE_Y = 0.16;

function getInteriorEntryPorchWaypoint(wpId: number): number | null {
  if (wpId === 26 || wpId === 27) {
    return 19;
  }
  if (wpId === 29 || wpId === 30) {
    return 23;
  }
  return null;
}

function findPorchRouteIndex(route: readonly number[], porchWpId: number): number {
  for (let i = 0; i < route.length; i += 1) {
    if (route[i] === porchWpId) {
      const nextWpId = route[(i + 1) % route.length];
      if (nextWpId !== undefined && getInteriorEntryPorchWaypoint(nextWpId) === porchWpId) {
        return i;
      }
    }
  }
  return route.indexOf(porchWpId);
}

export function wrapAngle(angle: number): number {
  if (!Number.isFinite(angle)) {
    return 0;
  }
  const shifted = (angle + Math.PI) % TWO_PI;
  return (shifted < 0 ? shifted + TWO_PI : shifted) - Math.PI;
}

export function lerpAngle(current: number, target: number, alpha: number): number {
  const diff = wrapAngle(target - current);
  return wrapAngle(current + diff * Math.min(1, Math.max(0, alpha)));
}

export class StalkerSimulation {
  readonly colliders: readonly MapCollider[] = buildTownColliders();
  readonly townspeople: TownspersonEntity[] = [];
  readonly fuseBoxes: FuseBoxEntity[] = [];

  mode: GameMode = "menu";
  selectedNightId: NightId = 1;
  selectedCharacterId: PlayableCharacterId = "the-shape";
  characterPreviewIndex = 0;
  readonly characterStepProgress: Record<PlayableCharacterId, number> = {
    "the-shape": 1,
    jason: 0,
    ghost: 0,
  };
  readonly characterStepVelocity: Record<PlayableCharacterId, number> = {
    "the-shape": 0,
    jason: 0,
    ghost: 0,
  };
  cameraMode: CameraPerspective = "first-person";
  frozen = false;
  debugPanelPaused = false;
  debugKillCamPlayback = false;
  returnToLauncherRequested = false;

  menuSelectedIndex = 0;
  pauseSelectedIndex = 0;
  victorySelectedIndex = 0;

  playerX: number = PLAYER_SPAWN.x;
  playerZ: number = PLAYER_SPAWN.z;
  playerYaw: number = PLAYER_SPAWN.yaw;
  playerPitch: number = PLAYER_SPAWN.pitch;
  playerSpeed = 0;
  playerWalkPhase = 0;
  isStalking = false;
  headTiltRad = 0;
  isIndoors = false;

  // Evil Within / Stalk Meter (Classic DbD Myers)
  evilTier: EvilWithinTier = 1;
  evilProgress = 0; // 0..1 progress within current tier (or remaining ratio in Tier III)
  evilTier3RemainingSec = 0;
  stalkingTargetId: string | null = null;

  slashTimer = 0; // counts down from SLASH_DURATION_SEC to 0 during active swing
  slashCooldown = 0;
  slashLungeTimer = 0;
  slashHitResolved = false;
  slashLockUntilRelease = false;
  actionGuardFrames = 0;
  private pauseGuardFrames = 0;
  private readonly steerScratch = { x: 0, z: 0 };
  private readonly moveScratch: MutableResolveMovementResult = { x: 0, z: 0, collided: false };

  elapsedNightSec = 0;
  totalSlashes = 0;
  stealthKills = 0;
  environmentalKills = 0;
  fuseBoxesSabotaged = 0;
  bodiesDiscovered = 0;
  chasesTriggered = 0;
  heartbeatIntensity = 0; // 0..1 proximity / chase tension
  nearestTargetDist = Number.POSITIVE_INFINITY;
  nearestTargetAngleDiff = 0; // relative to player forward (-PI..PI)
  activeChaseCount = 0;
  contextualPrompt: ContextualPrompt | null = null;
  toast: HudToast | null = null;
  activeKillCam: KillCamState | null = null;
  nextKillCamIndex = 0;

  nightRecords: NightRecordsMap = loadNightRecords();
  lastScoreBreakdown: NightScoreBreakdown | null = null;
  lastRunWasNewRecord = false;

  private footstepAccum = 0;
  private readonly events: SimEvent[] = [];

  constructor(startInMenu = true, initialNightId: NightId = 1) {
    this.selectedNightId = initialNightId;
    this.resetNight(startInMenu);
  }

  getNightPreset(): NightPreset {
    return getNightPreset(this.selectedNightId);
  }

  getSelectedCharacterSpec(): PlayableCharacterSpec {
    return getPlayableCharacterSpec(this.selectedCharacterId);
  }

  getPreviewCharacterId(): PlayableCharacterId {
    return PLAYABLE_CHARACTERS[this.characterPreviewIndex]?.id ?? "the-shape";
  }

  private snapCharacterSteps(activeIndex: number): void {
    for (let i = 0; i < PLAYABLE_CHARACTERS.length; i += 1) {
      const spec = PLAYABLE_CHARACTERS[i];
      if (!spec) continue;
      this.characterStepProgress[spec.id] = i === activeIndex ? 1 : 0;
      this.characterStepVelocity[spec.id] = 0;
    }
  }

  openCharacterSelect(): void {
    this.mode = "character-select";
    this.characterPreviewIndex = getPlayableCharacterIndex(this.selectedCharacterId);
    this.snapCharacterSteps(this.characterPreviewIndex);
    this.pushEvent({ type: "uiConfirm" });
  }

  setCharacterPreviewIndex(index: number, snap = false): void {
    const clamped = Math.max(0, Math.min(PLAYABLE_CHARACTERS.length - 1, index));
    const changed = this.characterPreviewIndex !== clamped;
    this.characterPreviewIndex = clamped;
    if (snap) {
      this.snapCharacterSteps(clamped);
    }
    if (changed) {
      this.pushEvent({ type: "uiMove" });
    }
  }

  confirmCharacterSelection(): void {
    this.selectedCharacterId = this.getPreviewCharacterId();
    this.mode = "menu";
    this.menuSelectedIndex = 0;
    this.pushEvent({ type: "uiConfirm" });
  }

  cancelCharacterSelection(): void {
    this.mode = "menu";
    this.pushEvent({ type: "uiBack" });
  }

  selectCharacter(id: PlayableCharacterId): void {
    this.selectedCharacterId = id;
    this.characterPreviewIndex = getPlayableCharacterIndex(id);
    this.snapCharacterSteps(this.characterPreviewIndex);
  }

  getVictoryOptions(): readonly VictoryOptionId[] {
    return this.selectedNightId < 3 ? ["next", "restart", "menu"] : ["restart", "menu"];
  }

  selectNight(nightId: NightId): void {
    if (this.selectedNightId !== nightId) {
      this.selectedNightId = nightId;
      this.resetNight(this.mode === "menu");
      this.pushEvent({ type: "uiMove" });
    }
  }

  cycleNight(delta: -1 | 1): void {
    const idx = NIGHT_PRESETS.findIndex((p) => p.id === this.selectedNightId);
    const nextIdx = (idx + delta + NIGHT_PRESETS.length) % NIGHT_PRESETS.length;
    const next = NIGHT_PRESETS[nextIdx];
    if (next && next.id !== this.selectedNightId) {
      this.selectedNightId = next.id;
      this.resetNight(this.mode === "menu");
      this.pushEvent({ type: "uiMove" });
    }
  }

  isHousePowered(houseId: string): boolean {
    const box = this.fuseBoxes.find((f) => f.houseId === houseId);
    return box ? !box.sabotaged : true;
  }

  resetNight(openMenu = false): void {
    const preset = this.getNightPreset();
    this.mode = openMenu ? "menu" : "playing";
    this.menuSelectedIndex = 0;
    this.pauseSelectedIndex = 0;
    this.victorySelectedIndex = 0;
    this.returnToLauncherRequested = false;

    this.playerX = PLAYER_SPAWN.x;
    this.playerZ = PLAYER_SPAWN.z;
    this.playerYaw = PLAYER_SPAWN.yaw;
    this.playerPitch = PLAYER_SPAWN.pitch;
    this.playerSpeed = 0;
    this.playerWalkPhase = 0;
    this.isStalking = false;
    this.headTiltRad = 0;
    this.isIndoors = false;
    this.evilTier = 1;
    this.evilProgress = 0;
    this.evilTier3RemainingSec = 0;
    this.stalkingTargetId = null;

    this.slashTimer = 0;
    this.slashCooldown = 0;
    this.slashLungeTimer = 0;
    this.slashHitResolved = false;
    this.slashLockUntilRelease = false;
    this.actionGuardFrames = openMenu ? 0 : 2;

    this.elapsedNightSec = 0;
    this.totalSlashes = 0;
    this.stealthKills = 0;
    this.environmentalKills = 0;
    this.fuseBoxesSabotaged = 0;
    this.bodiesDiscovered = 0;
    this.chasesTriggered = 0;
    this.heartbeatIntensity = 0;
    this.nearestTargetDist = Number.POSITIVE_INFINITY;
    this.nearestTargetAngleDiff = 0;
    this.activeChaseCount = 0;
    this.contextualPrompt = null;
    this.footstepAccum = 0;
    this.activeKillCam = null;
    this.debugKillCamPlayback = false;
    this.nextKillCamIndex = 0;
    this.lastScoreBreakdown = null;
    this.lastRunWasNewRecord = false;
    this.toast = openMenu
      ? null
      : {
          text: `${preset.name}: ${preset.subtitle} — pick off all ${String(preset.targetCount)} townspeople.`,
          tone: "info",
          remainingSec: 4.5,
        };
    this.events.length = 0;

    this.fuseBoxes.length = 0;
    for (const spec of TOWN_FUSE_BOXES) {
      this.fuseBoxes.push({
        id: spec.id,
        houseId: spec.houseId,
        label: spec.label,
        x: spec.x,
        z: spec.z,
        yaw: spec.yaw,
        inspectX: spec.inspectX,
        inspectZ: spec.inspectZ,
        sabotaged: false,
      });
    }

    this.townspeople.length = 0;
    const count = Math.min(preset.targetCount, TOWNSPEOPLE_SPECS.length);
    for (let i = 0; i < count; i += 1) {
      const spec = TOWNSPEOPLE_SPECS[i];
      if (!spec) continue;
      const archetype = preset.archetypeOverrides[i] ?? spec.archetype;
      const startWp = getWaypointById(spec.startWaypoint);
      const startRouteIdx = Math.max(0, spec.route.indexOf(spec.startWaypoint));
      const nextRouteIdx = (startRouteIdx + 1) % spec.route.length;
      const nextWp = getWaypointById(spec.route[nextRouteIdx] ?? spec.startWaypoint);
      const initialYaw = Math.atan2(nextWp.x - startWp.x, nextWp.z - startWp.z);

      this.townspeople.push({
        id: spec.id,
        name: spec.name,
        role: archetype === "watch" ? "Flashlight Watch" : spec.role,
        variant: spec.variant,
        archetype,
        ...(spec.homeHouseId ? { homeHouseId: spec.homeHouseId } : {}),
        route: spec.route,
        routeIndex: nextRouteIdx,
        x: startWp.x,
        z: startWp.z,
        yaw: initialYaw,
        speed: 0,
        walkPhase: 0,
        hp: TOWNSPERSON_MAX_HP,
        maxHp: TOWNSPERSON_MAX_HP,
        state: "routine_walk",
        idleTimer: 0,
        suspicion: 0,
        alertTimer: 0,
        lastHeardX: startWp.x,
        lastHeardZ: startWp.z,
        eliminatedProgress: 0,
        corpsePitchX: DEFAULT_CORPSE_PITCH_X,
        corpseY: DEFAULT_CORPSE_Y,
        corpseOnHood: false,
        bodyDiscovered: false,
        glanceCooldown: CAUTIOUS_GLANCE_INTERVAL_SEC * (0.55 + ((i * 3) % 5) * 0.14),
        glanceTimer: 0,
        investigateX: startWp.x,
        investigateZ: startWp.z,
        investigateExitX: startWp.x,
        investigateExitZ: startWp.z,
        investigateCornerX: startWp.x,
        investigateCornerZ: startWp.z,
        investigateStage: 2,
        investigateHouseId: null,
      });
    }
    this.refreshProximityMetrics();
  }

  startHunt(): void {
    this.resetNight(false);
    this.pushEvent({ type: "uiConfirm" });
  }

  openMainMenu(): void {
    this.mode = "menu";
    this.menuSelectedIndex = 0;
    this.activeKillCam = null;
    this.debugKillCamPlayback = false;
    this.pauseGuardFrames = 0;
    this.pushEvent({ type: "uiBack" });
  }

  setPaused(paused: boolean, fromPointerLock = false): void {
    if (paused && this.mode === "playing") {
      this.mode = "paused";
      this.pauseSelectedIndex = 0;
      this.pauseGuardFrames = fromPointerLock ? 2 : 0;
      this.pushEvent({ type: "uiBack" });
    } else if (!paused && this.mode === "paused") {
      this.mode = "playing";
      this.actionGuardFrames = 2;
      this.pauseGuardFrames = 0;
      this.pushEvent({ type: "uiConfirm" });
    }
  }

  toggleCameraMode(): void {
    this.cameraMode = this.cameraMode === "third-person" ? "first-person" : "third-person";
    this.pushEvent({ type: "cameraToggle", mode: this.cameraMode });
  }

  setMenuSelectedIndex(index: number): void {
    const clamped = Math.max(0, Math.min(MENU_OPTIONS.length - 1, index));
    if (this.menuSelectedIndex !== clamped) {
      this.menuSelectedIndex = clamped;
      this.pushEvent({ type: "uiMove" });
    }
  }

  setPauseSelectedIndex(index: number): void {
    const clamped = Math.max(0, Math.min(PAUSE_OPTIONS.length - 1, index));
    if (this.pauseSelectedIndex !== clamped) {
      this.pauseSelectedIndex = clamped;
      this.pushEvent({ type: "uiMove" });
    }
  }

  setVictorySelectedIndex(index: number): void {
    const opts = this.getVictoryOptions();
    const clamped = Math.max(0, Math.min(opts.length - 1, index));
    if (this.victorySelectedIndex !== clamped) {
      this.victorySelectedIndex = clamped;
      this.pushEvent({ type: "uiMove" });
    }
  }

  activateMenuOption(option: MenuOptionId): void {
    if (option === "start") {
      this.startHunt();
    } else if (option === "character") {
      this.openCharacterSelect();
    } else {
      this.returnToLauncherRequested = true;
    }
  }

  activatePauseOption(option: PauseOptionId): void {
    if (option === "resume") {
      this.setPaused(false);
    } else if (option === "restart") {
      this.startHunt();
    } else {
      this.openMainMenu();
    }
  }

  activateVictoryOption(option: VictoryOptionId): void {
    if (option === "next") {
      const nextNight: NightId = this.selectedNightId === 1 ? 2 : 3;
      this.selectedNightId = nextNight;
      this.startHunt();
    } else if (option === "restart") {
      this.startHunt();
    } else {
      this.openMainMenu();
    }
  }

  completeNight(): void {
    const preset = this.getNightPreset();
    const breakdown = computeNightScore({
      nightId: this.selectedNightId,
      totalTargets: this.townspeople.length,
      stealthKills: this.stealthKills,
      environmentalKills: this.environmentalKills,
      fuseBoxesSabotaged: this.fuseBoxesSabotaged,
      chasesTriggered: this.chasesTriggered,
      bodiesDiscovered: this.bodiesDiscovered,
      elapsedNightSec: this.elapsedNightSec,
      parTimeSec: preset.parTimeSec,
    });
    const saved = saveNightRecord(
      this.selectedNightId,
      breakdown.totalScore,
      breakdown.rank,
      this.elapsedNightSec,
    );
    this.nightRecords = saved.records;
    this.lastScoreBreakdown = breakdown;
    this.lastRunWasNewRecord = saved.isNewRecord;
    this.mode = "victory";
    this.victorySelectedIndex = 0;
    this.pushEvent({ type: "victory" });
  }

  applyMouseLook(movementX: number, movementY: number): void {
    if (this.mode !== "playing" || this.frozen || this.activeKillCam !== null) {
      return;
    }
    if (!Number.isFinite(movementX) || !Number.isFinite(movementY)) {
      return;
    }
    const clampedX = Math.max(-MOUSE_LOOK_DELTA_CLAMP, Math.min(MOUSE_LOOK_DELTA_CLAMP, movementX));
    const clampedY = Math.max(-MOUSE_LOOK_DELTA_CLAMP, Math.min(MOUSE_LOOK_DELTA_CLAMP, movementY));
    const sensitivity = 0.0026;
    this.playerYaw = wrapAngle(this.playerYaw + clampedX * sensitivity);
    this.playerPitch = Math.max(
      PLAYER_MIN_PITCH,
      Math.min(PLAYER_MAX_PITCH, this.playerPitch - clampedY * sensitivity),
    );
  }

  isSimulationFrozen(): boolean {
    return this.frozen || (this.debugPanelPaused && !this.debugKillCamPlayback);
  }

  setEvilTier(tier: EvilWithinTier): void {
    this.evilTier = tier;
    if (tier === 3) {
      this.evilTier3RemainingSec = EVIL_TIER_3_DURATION_SEC;
      this.evilProgress = 1;
    } else {
      this.evilTier3RemainingSec = 0;
      this.evilProgress = 0;
    }
  }

  getSlashRange(): number {
    if (this.evilTier === 3) return SLASH_RANGE * 1.18;
    if (this.evilTier === 2) return SLASH_RANGE * 1.08;
    return SLASH_RANGE;
  }

  getEliminatedCount(): number {
    let count = 0;
    for (const person of this.townspeople) {
      if (person.state === "eliminated") {
        count += 1;
      }
    }
    return count;
  }

  getRemainingCount(): number {
    return this.townspeople.length - this.getEliminatedCount();
  }

  getSlashProgress(): number {
    if (this.slashTimer <= 0) {
      return 0;
    }
    return Math.max(0, Math.min(1, 1 - this.slashTimer / SLASH_DURATION_SEC));
  }

  consumeEvents(): readonly SimEvent[] {
    if (this.events.length === 0) {
      return EMPTY_EVENTS;
    }
    const out = this.events.slice();
    this.events.length = 0;
    return out;
  }

  private pushEvent(event: SimEvent): void {
    this.events.push(event);
  }

  private showToast(text: string, tone: HudToast["tone"], durationSec = 3.2): void {
    this.toast = { text, tone, remainingSec: durationSec };
  }

  update(dtSec: number, input: InputSnapshot): void {
    if (this.mode === "menu") {
      this.updateMenuInput(input);
      return;
    }
    if (this.mode === "character-select") {
      this.updateCharacterSelect(dtSec, input);
      return;
    }
    if (this.mode === "paused") {
      this.updatePauseInput(input);
      return;
    }
    if (this.mode === "victory") {
      this.updateVictoryInput(input);
      return;
    }

    if (input.justPressed.pause && !this.debugPanelPaused) {
      this.setPaused(true);
      return;
    }

    if (this.isSimulationFrozen()) {
      this.refreshProximityMetrics();
      return;
    }

    if (this.slashLockUntilRelease && !input.held.triggerRight) {
      this.slashLockUntilRelease = false;
    }
    if (this.actionGuardFrames > 0) {
      this.actionGuardFrames -= 1;
    }

    if (dtSec <= 0) {
      this.refreshProximityMetrics();
      return;
    }

    this.elapsedNightSec += dtSec;

    if (this.toast) {
      this.toast.remainingSec -= dtSec;
      if (this.toast.remainingSec <= 0) {
        this.toast = null;
      }
    }

    // Active 3rd-person silent kill cam sequence
    if (this.activeKillCam !== null) {
      this.updateActiveKillCam(dtSec, input);
      this.refreshProximityMetrics();
      return;
    }

    // Camera perspective toggle (Y / Q)
    if (input.justPressed.actionTertiary && this.actionGuardFrames === 0) {
      this.toggleCameraMode();
    }

    // Right-stick look
    if (Math.abs(input.aimX) > 0.001) {
      this.playerYaw = wrapAngle(this.playerYaw + input.aimX * PLAYER_TURN_SPEED * dtSec);
    }
    if (Math.abs(input.aimY) > 0.001) {
      this.playerPitch = Math.max(
        PLAYER_MIN_PITCH,
        Math.min(PLAYER_MAX_PITCH, this.playerPitch - input.aimY * PLAYER_PITCH_SPEED * dtSec),
      );
    }

    // Stalk / Silent Creep stance (LT or LB / E or Shift)
    this.isStalking = input.held.triggerLeft || input.held.bumperLeft;

    // Update slash cooldown & active swing
    if (this.slashCooldown > 0) {
      this.slashCooldown = Math.max(0, this.slashCooldown - dtSec);
    }
    if (this.slashLungeTimer > 0) {
      this.slashLungeTimer = Math.max(0, this.slashLungeTimer - dtSec);
    }

    const slashPressed =
      (input.justPressed.triggerRight && !this.slashLockUntilRelease) ||
      input.justPressed.actionSecondary;
    if (slashPressed && this.actionGuardFrames === 0 && this.slashCooldown <= 0) {
      this.triggerSlash();
    }

    // Player movement relative to facing yaw
    const forwardX = Math.sin(this.playerYaw);
    const forwardZ = Math.cos(this.playerYaw);
    const rightX = Math.cos(this.playerYaw);
    const rightZ = -Math.sin(this.playerYaw);

    // Note: SharedInput moveY is negative for up/W, positive for down/S
    const fwdInput = -input.moveY;
    const strafeInput = input.moveX;
    const rawMoveMag = Math.hypot(fwdInput, strafeInput);

    let velX = 0;
    let velZ = 0;
    const tierWalkMult = this.evilTier === 3 ? 1.18 : this.evilTier === 2 ? 1.08 : 0.94;
    const baseSpeed = this.isStalking ? PLAYER_STALK_SPEED : PLAYER_WALK_SPEED * tierWalkMult;

    if (rawMoveMag > 0.01) {
      const clampedMag = Math.min(1, rawMoveMag);
      const normFwd = fwdInput / rawMoveMag;
      const normStrafe = strafeInput / rawMoveMag;
      velX = (forwardX * normFwd + rightX * normStrafe) * baseSpeed * clampedMag;
      velZ = (forwardZ * normFwd + rightZ * normStrafe) * baseSpeed * clampedMag;
    }

    if (this.slashLungeTimer > 0) {
      const lungeMult = this.evilTier === 3 ? 1.32 : this.evilTier === 2 ? 1.15 : 1.0;
      velX += forwardX * PLAYER_LUNGE_SPEED * 0.55 * lungeMult;
      velZ += forwardZ * PLAYER_LUNGE_SPEED * 0.55 * lungeMult;
    }

    const prevX = this.playerX;
    const prevZ = this.playerZ;
    const resolved = resolveCircleMovement(
      this.playerX + velX * dtSec,
      this.playerZ + velZ * dtSec,
      PLAYER_RADIUS,
      this.colliders,
      TOWN_HALF_SIZE - 1.2,
      this.moveScratch,
    );
    this.playerX = resolved.x;
    this.playerZ = resolved.z;
    this.isIndoors = isPointInsideEnterableHouse(this.playerX, this.playerZ);

    const actualDist = Math.hypot(this.playerX - prevX, this.playerZ - prevZ);
    this.playerSpeed = actualDist / dtSec;
    if (actualDist > 0.001) {
      this.playerWalkPhase += actualDist * (this.isStalking ? 2.4 : 2.9);
      this.footstepAccum += actualDist;
      const strideLen = this.isStalking ? 1.55 : 1.75;
      if (this.footstepAccum >= strideLen) {
        this.footstepAccum -= strideLen;
        this.pushEvent({ type: "footstep", stalking: this.isStalking });
      }
    }

    // Update Evil Within / Stalk Meter (watching visible townspeople while holding Stalk)
    this.updateEvilWithin(dtSec);

    // Active slash hit window
    let stopTownUpdate = false;
    if (this.slashTimer > 0) {
      const elapsedSwing = SLASH_DURATION_SEC - this.slashTimer;
      if (
        !this.slashHitResolved &&
        elapsedSwing >= SLASH_HIT_WINDOW_START &&
        elapsedSwing <= SLASH_HIT_WINDOW_END
      ) {
        stopTownUpdate = this.resolveSlashHit();
      }
      this.slashTimer = Math.max(0, this.slashTimer - dtSec);
    }

    // If the slash just initiated a kill cam or ended the night, do not advance townspeople on the same tick
    if (stopTownUpdate) {
      this.refreshProximityMetrics();
      return;
    }

    // Update all townspeople AI
    this.updateTownspeople(dtSec);

    // Subtle iconic Michael Myers head tilt when stalking close to a victim
    const targetTilt = this.isStalking && this.nearestTargetDist < 12.0 ? 0.24 : 0;
    this.headTiltRad += (targetTilt - this.headTiltRad) * Math.min(1, dtSec * 5.5);

    this.refreshProximityMetrics();
  }

  triggerSlash(): boolean {
    if (this.slashCooldown > 0) {
      return false;
    }
    this.slashTimer = SLASH_DURATION_SEC;
    this.slashCooldown = SLASH_COOLDOWN_SEC;
    this.slashLungeTimer = SLASH_LUNGE_DURATION_SEC;
    this.slashHitResolved = false;
    this.totalSlashes += 1;
    this.pushEvent({
      type: "slash",
      x: this.playerX,
      z: this.playerZ,
      yaw: this.playerYaw,
    });
    return true;
  }

  private updateEvilWithin(dtSec: number): void {
    this.stalkingTargetId = null;

    if (this.evilTier === 3) {
      this.evilTier3RemainingSec = Math.max(0, this.evilTier3RemainingSec - dtSec);
      this.evilProgress = this.evilTier3RemainingSec / EVIL_TIER_3_DURATION_SEC;
      if (this.evilTier3RemainingSec <= 0) {
        this.evilTier = 2;
        this.evilProgress = 0;
        this.pushEvent({ type: "evilTierDown", tier: 2 });
        this.showToast("EVIL WITHIN II — Exposed wears off", "info", 2.6);
      }
      return;
    }

    if (!this.isStalking) {
      return;
    }

    const fwdX = Math.sin(this.playerYaw);
    const fwdZ = Math.cos(this.playerYaw);
    let bestTarget: TownspersonEntity | null = null;
    let bestDist = STALK_MAX_RANGE;

    for (const person of this.townspeople) {
      if (person.state === "eliminated") continue;
      const dx = person.x - this.playerX;
      const dz = person.z - this.playerZ;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.4 || dist > bestDist) continue;
      const dot = (dx * fwdX + dz * fwdZ) / dist;
      if (dot < STALK_VIEW_COS) continue;
      if (!hasLineOfSight(this.playerX, this.playerZ, person.x, person.z, this.colliders)) {
        continue;
      }
      bestDist = dist;
      bestTarget = person;
    }

    if (!bestTarget) {
      return;
    }

    this.stalkingTargetId = bestTarget.id;
    // Closer stalking drains Evil faster (up to 1.45x close-up, 0.7x at long range)
    const closeness = 1 - Math.min(1, bestDist / STALK_MAX_RANGE);
    const proximityMult = 0.7 + closeness * 0.75;
    const requiredCharge = this.evilTier === 1 ? EVIL_TIER_1_TO_2_CHARGE : EVIL_TIER_2_TO_3_CHARGE;
    this.evilProgress = Math.min(
      1,
      this.evilProgress + (STALK_FILL_RATE_PER_SEC * proximityMult * dtSec) / requiredCharge,
    );

    if (this.evilProgress >= 1) {
      if (this.evilTier === 1) {
        this.evilTier = 2;
        this.evilProgress = 0;
        this.pushEvent({ type: "evilTierUp", tier: 2 });
        this.showToast("EVIL WITHIN II — Speed & Lunge Increased", "stealth", 3.2);
      } else {
        this.evilTier = 3;
        this.evilTier3RemainingSec = EVIL_TIER_3_DURATION_SEC;
        this.evilProgress = 1;
        this.pushEvent({ type: "evilTierUp", tier: 3 });
        this.showToast("EVIL WITHIN III — EXPOSED! 1-Hit Takedowns", "blood", 3.6);
      }
    }
  }

  private findSlashTarget(): TownspersonEntity | null {
    const fwdX = Math.sin(this.playerYaw);
    const fwdZ = Math.cos(this.playerYaw);
    const minCos = Math.cos(SLASH_HALF_ANGLE_RAD);

    let bestTarget: TownspersonEntity | null = null;
    let bestDist = this.getSlashRange();

    for (const person of this.townspeople) {
      if (person.state === "eliminated") {
        continue;
      }
      const dx = person.x - this.playerX;
      const dz = person.z - this.playerZ;
      const dist = Math.hypot(dx, dz);
      if (dist > bestDist) {
        continue;
      }
      if (dist > 0.35) {
        const dot = (dx * fwdX + dz * fwdZ) / dist;
        if (dot < minCos) {
          continue;
        }
      }
      if (
        !hasPhysicalLineOfClearance(this.playerX, this.playerZ, person.x, person.z, this.colliders)
      ) {
        continue;
      }
      bestDist = dist;
      bestTarget = person;
    }

    return bestTarget;
  }

  private findSlashableFuseBox(): FuseBoxEntity | null {
    // Exterior fuse boxes cannot be reached from inside an enterable house
    if (this.isIndoors) {
      return null;
    }
    const fwdX = Math.sin(this.playerYaw);
    const fwdZ = Math.cos(this.playerYaw);
    const minCos = Math.cos(1.0);
    let best: FuseBoxEntity | null = null;
    let bestDist = FUSE_BOX_INTERACT_RANGE;
    for (const box of this.fuseBoxes) {
      if (box.sabotaged) continue;
      // Ensure the player is on the exterior side facing the mounted breaker box
      const outDot =
        (this.playerX - box.x) * Math.sin(box.yaw) + (this.playerZ - box.z) * Math.cos(box.yaw);
      if (outDot <= 0) continue;
      const dx = box.x - this.playerX;
      const dz = box.z - this.playerZ;
      const dist = Math.hypot(dx, dz);
      if (dist > bestDist) continue;
      if (dist > 0.35) {
        const dot = (dx * fwdX + dz * fwdZ) / dist;
        if (dot < minCos) continue;
      }
      bestDist = dist;
      best = box;
    }
    return best;
  }

  private isTargetUnaware(target: TownspersonEntity): boolean {
    return (
      target.state === "routine_walk" ||
      target.state === "routine_idle" ||
      target.state === "investigate_fuse" ||
      (target.state === "suspicious" && target.suspicion < 0.75)
    );
  }

  sabotageFuseBoxById(fuseId: string): boolean {
    const box = this.fuseBoxes.find((f) => f.id === fuseId);
    if (!box || box.sabotaged) {
      return false;
    }
    this.sabotageFuseBox(box);
    return true;
  }

  private sabotageFuseBox(box: FuseBoxEntity): void {
    if (box.sabotaged) {
      return;
    }
    box.sabotaged = true;
    this.fuseBoxesSabotaged += 1;
    this.pushEvent({
      type: "fuseSabotaged",
      fuseId: box.id,
      houseId: box.houseId,
      x: box.x,
      z: box.z,
    });

    // Lure the home's resident (or closest unaware neighbor within 16m) to investigate the dead breaker
    let lured: TownspersonEntity | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const person of this.townspeople) {
      if (person.state === "eliminated" || person.state === "fleeing") continue;
      const dist = Math.hypot(person.x - box.x, person.z - box.z);
      const isResident = person.homeHouseId === box.houseId;
      const effectiveScore = isResident ? dist * 0.25 : dist;
      if ((isResident || dist <= 16.0) && effectiveScore < bestDist) {
        bestDist = effectiveScore;
        lured = person;
      }
    }

    if (lured) {
      lured.state = "investigate_fuse";
      lured.investigateX = box.inspectX;
      lured.investigateZ = box.inspectZ;
      lured.investigateHouseId = box.houseId;
      lured.alertTimer = 16.0;
      lured.suspicion = Math.min(lured.suspicion, 0.35);

      // If the lured resident is currently indoors, route them out the open front doorway & around the corner first
      const house = TOWN_HOUSES.find((h) => h.id === box.houseId && h.enterable);
      if (house && isPointInsideEnterableHouse(lured.x, lured.z)) {
        const frontSign = Math.cos(house.yaw) >= 0 ? 1 : -1;
        const doorOutZ = house.z + frontSign * (house.halfZ + 2.0);
        lured.investigateExitX = house.x;
        lured.investigateExitZ = doorOutZ;
        lured.investigateCornerX = box.inspectX;
        lured.investigateCornerZ = doorOutZ;
        lured.investigateStage = 0;
      } else {
        lured.investigateStage = 2;
      }
      this.showToast(`POWER CUT — ${lured.name} is checking the breaker`, "stealth", 3.4);
    } else {
      this.showToast(`POWER CUT — ${box.label} disabled`, "stealth", 3.0);
    }
  }

  private resolveSlashHit(): boolean {
    const bestTarget = this.findSlashTarget();

    if (!bestTarget) {
      const fuseBox = this.findSlashableFuseBox();
      if (fuseBox) {
        this.slashHitResolved = true;
        this.sabotageFuseBox(fuseBox);
      }
      return false;
    }

    this.slashHitResolved = true;
    const wasUnaware = this.isTargetUnaware(bestTarget);

    if (wasUnaware) {
      // Stealth ambush: instant silent takedown + cinematic 3rd-person kill cam (environmental if near car/wall!)
      bestTarget.hp = 0;
      bestTarget.state = "eliminated";
      bestTarget.speed = 0;
      bestTarget.eliminatedProgress = 0;
      this.stealthKills += 1;
      const triggerVictoryOnEnd = this.getRemainingCount() === 0;
      const usedVariant = this.startKillCamForTarget(bestTarget, triggerVictoryOnEnd);
      if (usedVariant === "sedan-slam" || usedVariant === "wall-pin") {
        this.environmentalKills += 1;
      }
      this.pushEvent({
        type: "kill",
        targetId: bestTarget.id,
        targetName: bestTarget.name,
        x: bestTarget.x,
        z: bestTarget.z,
        stealth: true,
      });
      this.alertNearbyWitnesses(bestTarget.x, bestTarget.z, bestTarget.id, 7.5);
      const killLabel =
        usedVariant === "sedan-slam"
          ? `HOOD SLAM — ${bestTarget.name} eliminated`
          : usedVariant === "wall-pin"
            ? `WALL PIN — ${bestTarget.name} eliminated`
            : `SILENT AMBUSH — ${bestTarget.name} eliminated`;
      this.showToast(killLabel, "stealth", 3.2);
      return true;
    } else if (this.evilTier === 3) {
      // Evil Within III (Exposed): 1-hit takedown even on alerted/fleeing townspeople!
      bestTarget.hp = 0;
      bestTarget.state = "eliminated";
      bestTarget.speed = 0;
      this.pushEvent({
        type: "kill",
        targetId: bestTarget.id,
        targetName: bestTarget.name,
        x: bestTarget.x,
        z: bestTarget.z,
        stealth: false,
      });
      this.alertNearbyWitnesses(bestTarget.x, bestTarget.z, bestTarget.id, DETECT_WITNESS_RANGE);
      this.showToast(`EXPOSED TAKEDOWN — ${bestTarget.name} eliminated`, "blood", 3.0);
      if (this.getRemainingCount() === 0) {
        this.completeNight();
        return true;
      }
    } else {
      bestTarget.hp = Math.max(0, bestTarget.hp - 1);
      if (bestTarget.hp <= 0) {
        bestTarget.state = "eliminated";
        bestTarget.speed = 0;
        this.pushEvent({
          type: "kill",
          targetId: bestTarget.id,
          targetName: bestTarget.name,
          x: bestTarget.x,
          z: bestTarget.z,
          stealth: false,
        });
        this.alertNearbyWitnesses(bestTarget.x, bestTarget.z, bestTarget.id, DETECT_WITNESS_RANGE);
        this.showToast(`${bestTarget.name} eliminated`, "blood", 2.8);
        if (this.getRemainingCount() === 0) {
          this.completeNight();
          return true;
        }
      } else {
        if (bestTarget.state !== "fleeing") {
          this.chasesTriggered += 1;
        }
        bestTarget.state = "fleeing";
        bestTarget.suspicion = 1;
        bestTarget.alertTimer = FLEE_CALM_DURATION_SEC;
        this.pushEvent({
          type: "hit",
          targetId: bestTarget.id,
          targetName: bestTarget.name,
          x: bestTarget.x,
          z: bestTarget.z,
          remainingHp: bestTarget.hp,
        });
        this.alertNearbyWitnesses(bestTarget.x, bestTarget.z, bestTarget.id, DETECT_WITNESS_RANGE);
        this.showToast(`${bestTarget.name} wounded — finish them!`, "alert", 2.5);
      }
    }
    return false;
  }

  private startKillCamForTarget(
    target: TownspersonEntity,
    triggerVictoryOnEnd: boolean,
    forcedVariant?: KillCamVariant,
    forcedAnchor?: EnvironmentalKillAnchor | null,
  ): KillCamVariant {
    const envAnchor =
      forcedAnchor !== undefined
        ? forcedAnchor
        : !forcedVariant
          ? findEnvironmentalKillAnchor(target.x, target.z, this.colliders)
          : null;

    let variant: KillCamVariant;
    if (forcedVariant) {
      variant = forcedVariant;
    } else if (envAnchor) {
      variant = envAnchor.kind;
    } else {
      variant =
        STANDARD_KILL_CAM_VARIANTS[this.nextKillCamIndex % STANDARD_KILL_CAM_VARIANTS.length] ??
        "rib-lift";
      this.nextKillCamIndex = (this.nextKillCamIndex + 1) % STANDARD_KILL_CAM_VARIANTS.length;
    }

    const timing = KILL_CAM_TIMINGS[variant];
    let killerX: number;
    let killerZ: number;
    let killerYaw: number;
    let anchorX: number | undefined;
    let anchorZ: number | undefined;
    let anchorY: number | undefined;
    let anchorYaw: number | undefined;

    if (variant === "sedan-slam" && envAnchor?.kind === "sedan-slam") {
      killerX = envAnchor.killerX;
      killerZ = envAnchor.killerZ;
      killerYaw = envAnchor.killerYaw;
      anchorX = envAnchor.hoodX;
      anchorZ = envAnchor.hoodZ;
      anchorY = envAnchor.hoodY;
      anchorYaw = envAnchor.carYaw;
    } else if (variant === "wall-pin" && envAnchor?.kind === "wall-pin") {
      // Face straight into the wall; pin victim flush against wall surface
      killerYaw = Math.atan2(-envAnchor.normalX, -envAnchor.normalZ);
      anchorX = envAnchor.wallX + envAnchor.normalX * 0.24;
      anchorZ = envAnchor.wallZ + envAnchor.normalZ * 0.24;
      const safeKiller = resolveCircleMovement(
        envAnchor.wallX + envAnchor.normalX * 0.88,
        envAnchor.wallZ + envAnchor.normalZ * 0.88,
        PLAYER_RADIUS,
        this.colliders,
        TOWN_HALF_SIZE - 1.2,
        this.moveScratch,
      );
      killerX = safeKiller.x;
      killerZ = safeKiller.z;
    } else {
      const toTargetX = target.x - this.playerX;
      const toTargetZ = target.z - this.playerZ;
      const dist = Math.hypot(toTargetX, toTargetZ);
      killerYaw = dist > 0.01 ? Math.atan2(toTargetX, toTargetZ) : this.playerYaw;
      const desiredKillerX = target.x - Math.sin(killerYaw) * 0.75;
      const desiredKillerZ = target.z - Math.cos(killerYaw) * 0.75;
      const safeKiller = resolveCircleMovement(
        desiredKillerX,
        desiredKillerZ,
        PLAYER_RADIUS,
        this.colliders,
        TOWN_HALF_SIZE - 1.2,
        this.moveScratch,
      );
      killerX = safeKiller.x;
      killerZ = safeKiller.z;
    }

    this.playerX = killerX;
    this.playerZ = killerZ;
    this.playerYaw = killerYaw;
    this.isIndoors = isPointInsideEnterableHouse(this.playerX, this.playerZ);
    this.playerSpeed = 0;
    this.slashTimer = 0;
    this.slashLungeTimer = 0;

    this.activeKillCam = {
      variant,
      targetId: target.id,
      targetName: target.name,
      killerX,
      killerZ,
      killerYaw,
      victimStartX: target.x,
      victimStartZ: target.z,
      victimStartYaw: target.yaw,
      ...(anchorX !== undefined ? { anchorX } : {}),
      ...(anchorZ !== undefined ? { anchorZ } : {}),
      ...(anchorY !== undefined ? { anchorY } : {}),
      ...(anchorYaw !== undefined ? { anchorYaw } : {}),
      elapsedSec: 0,
      durationSec: timing.durationSec,
      primaryImpactFired: false,
      secondaryImpactFired: false,
      triggerVictoryOnEnd,
    };

    return variant;
  }

  startDebugKillCam(
    variant: KillCamVariant,
    targetIndex?: number,
    progress = 0.48,
    livePreview = false,
  ): void {
    let target: TownspersonEntity | undefined;
    if (typeof targetIndex === "number" && targetIndex >= 0) {
      target = this.townspeople[targetIndex];
    } else {
      target =
        this.townspeople.find((person) => person.state !== "eliminated") ?? this.townspeople[0];
    }
    if (!target) {
      return;
    }

    let forcedAnchor: EnvironmentalKillAnchor | null = null;
    if (variant === "sedan-slam") {
      // Stage right beside the first parked station wagon on Main St so the hood slam lines up on real car geometry
      const sedan = TOWN_PROPS.find((p) => p.modelId === "retro-sedan");
      if (sedan) {
        const fwdX = Math.sin(sedan.yaw);
        const fwdZ = Math.cos(sedan.yaw);
        const rightX = Math.cos(sedan.yaw);
        const rightZ = -Math.sin(sedan.yaw);
        const hoodX = sedan.x + fwdX * 1.42;
        const hoodZ = sedan.z + fwdZ * 1.42;
        const killerX = hoodX + rightX * 1.38;
        const killerZ = hoodZ + rightZ * 1.38;
        const killerYaw = Math.atan2(hoodX - killerX, hoodZ - killerZ);
        target.x = hoodX + rightX * 1.05;
        target.z = hoodZ + rightZ * 1.05;
        target.yaw = killerYaw;
        forcedAnchor = {
          kind: "sedan-slam",
          hoodX,
          hoodZ,
          killerX,
          killerZ,
          killerYaw,
          carYaw: sedan.yaw,
          hoodY: 0.98,
        };
      }
    } else if (variant === "wall-pin") {
      // Stage cleanly inside the lit living room of house-nw-1 against the clear north interior wall!
      const openHouse = TOWN_HOUSES.find((h) => h.enterable);
      if (openHouse) {
        const wallX = openHouse.x + 1.9;
        const wallZ = openHouse.z + openHouse.halfZ - 0.34;
        target.x = wallX;
        target.z = wallZ - 0.45;
        target.yaw = Math.PI;
        forcedAnchor = {
          kind: "wall-pin",
          wallX,
          wallZ,
          normalX: 0,
          normalZ: -1,
        };
      }
    } else if (target.state === "eliminated") {
      // Reset already-downed target onto their open route start so repeated debug previews stay cleanly framed
      const spec = TOWNSPEOPLE_SPECS.find((s) => s.id === target.id);
      if (spec) {
        const wp = getWaypointById(spec.startWaypoint);
        target.x = wp.x;
        target.z = wp.z;
      }
    }

    target.hp = 0;
    target.state = "eliminated";
    target.speed = 0;
    target.eliminatedProgress = 0;
    target.corpsePitchX = DEFAULT_CORPSE_PITCH_X;
    target.corpseY = DEFAULT_CORPSE_Y;
    target.corpseOnHood = false;
    this.mode = "playing";
    this.startKillCamForTarget(target, false, variant, forcedAnchor);
    if (this.activeKillCam) {
      if (livePreview) {
        this.activeKillCam.elapsedSec = 0;
        this.activeKillCam.primaryImpactFired = false;
        this.activeKillCam.secondaryImpactFired = false;
        this.debugKillCamPlayback = true;
      } else {
        this.activeKillCam.elapsedSec =
          Math.max(0, Math.min(1, progress)) * this.activeKillCam.durationSec;
        this.activeKillCam.primaryImpactFired = true;
        this.debugKillCamPlayback = false;
      }
    }
  }

  private updateActiveKillCam(dtSec: number, input: InputSnapshot): void {
    const cam = this.activeKillCam;
    if (!cam) {
      return;
    }
    cam.elapsedSec += dtSec;
    const progress = getKillCamProgress(cam);
    const timing = KILL_CAM_TIMINGS[cam.variant];

    if (!cam.primaryImpactFired && progress >= timing.primaryImpactProgress) {
      cam.primaryImpactFired = true;
      const pose = computeKillCamPose(cam);
      this.pushEvent({
        type: "killCamImpact",
        x: pose.victim.x,
        z: pose.victim.z,
        heavy: true,
      });
    }
    if (!cam.secondaryImpactFired && progress >= timing.secondaryImpactProgress) {
      cam.secondaryImpactFired = true;
      const pose = computeKillCamPose(cam);
      this.pushEvent({
        type: "killCamImpact",
        x: pose.victim.x,
        z: pose.victim.z,
        heavy: false,
      });
    }

    const skipRequested = cam.elapsedSec >= 0.45 && input.justPressed.cancel;
    if (cam.elapsedSec >= cam.durationSec || skipRequested) {
      this.finishActiveKillCam();
    }
  }

  private finishActiveKillCam(): void {
    const cam = this.activeKillCam;
    if (!cam) {
      return;
    }
    cam.elapsedSec = cam.durationSec;
    const finalPose = computeKillCamPose(cam);
    const victim = this.townspeople.find((p) => p.id === cam.targetId);
    if (victim) {
      if (cam.variant === "sedan-slam") {
        // Keep sedan-slam victim resting cleanly atop the hood instead of ejecting out of the car collider
        victim.x = finalPose.victim.x;
        victim.z = finalPose.victim.z;
        victim.corpseOnHood = true;
      } else {
        const safePos = resolveCircleMovement(
          finalPose.victim.x,
          finalPose.victim.z,
          TOWNSPERSON_RADIUS,
          this.colliders,
          TOWN_HALF_SIZE - 1.2,
          this.moveScratch,
        );
        victim.x = safePos.x;
        victim.z = safePos.z;
        victim.corpseOnHood = false;
      }
      victim.yaw = finalPose.victim.yaw;
      victim.corpsePitchX = finalPose.victim.bodyPitchX;
      victim.corpseY = finalPose.victim.y;
      victim.eliminatedProgress = 1;
    }
    const safeKiller = resolveCircleMovement(
      finalPose.killer.x,
      finalPose.killer.z,
      PLAYER_RADIUS,
      this.colliders,
      TOWN_HALF_SIZE - 1.2,
      this.moveScratch,
    );
    this.playerX = safeKiller.x;
    this.playerZ = safeKiller.z;
    this.playerYaw = finalPose.killer.yaw;
    this.actionGuardFrames = 2;
    this.activeKillCam = null;
    this.debugKillCamPlayback = false;

    if (cam.triggerVictoryOnEnd) {
      this.completeNight();
    }
  }

  private alertNearbyWitnesses(
    eventX: number,
    eventZ: number,
    ignoreId: string,
    range: number,
  ): void {
    for (const witness of this.townspeople) {
      if (witness.id === ignoreId || witness.state === "eliminated") {
        continue;
      }
      const dist = Math.hypot(witness.x - eventX, witness.z - eventZ);
      if (dist > range) {
        continue;
      }
      const canSee = hasLineOfSight(witness.x, witness.z, eventX, eventZ, this.colliders);
      if (canSee && dist <= DETECT_WITNESS_RANGE) {
        if (witness.state !== "fleeing") {
          this.chasesTriggered += 1;
          this.pushEvent({ type: "spotted", targetId: witness.id, x: witness.x, z: witness.z });
        }
        witness.state = "fleeing";
        witness.suspicion = 1;
        witness.alertTimer = FLEE_CALM_DURATION_SEC;
      } else if (witness.state !== "fleeing") {
        witness.state = "suspicious";
        witness.suspicion = Math.max(witness.suspicion, 0.55);
        witness.lastHeardX = eventX;
        witness.lastHeardZ = eventZ;
        witness.alertTimer = 4.0;
      }
    }
  }

  private updateTownspeople(dtSec: number): void {
    const preset = this.getNightPreset();
    const tierVisionMult = this.evilTier === 1 ? 0.62 : 1.0;
    const tierHearMult = this.evilTier === 1 ? 0.55 : 1.0;
    const baseVisionRange =
      (this.isStalking ? DETECT_VISION_STALK_RANGE : DETECT_VISION_WALK_RANGE) *
      tierVisionMult *
      preset.visionMult;
    const hearRange =
      (this.isStalking ? DETECT_HEAR_STALK_RANGE : DETECT_HEAR_WALK_RANGE) * tierHearMult;
    const playerMovingAudibly = this.playerSpeed > 0.6;

    for (const person of this.townspeople) {
      if (person.state === "eliminated") {
        person.eliminatedProgress = Math.min(1, person.eliminatedProgress + dtSec * 3.6);
        person.speed = 0;
        continue;
      }

      // Cautious walkers periodically glance over their shoulder while walking
      if (person.archetype === "cautious" && person.state === "routine_walk") {
        if (person.glanceTimer > 0) {
          person.glanceTimer = Math.max(0, person.glanceTimer - dtSec);
        } else {
          person.glanceCooldown -= dtSec;
          if (person.glanceCooldown <= 0) {
            person.glanceTimer = CAUTIOUS_GLANCE_DURATION_SEC;
            person.glanceCooldown = CAUTIOUS_GLANCE_INTERVAL_SEC;
          }
        }
      } else {
        person.glanceTimer = 0;
      }

      const toPlayerX = this.playerX - person.x;
      const toPlayerZ = this.playerZ - person.z;
      const distToPlayer = Math.hypot(toPlayerX, toPlayerZ);

      // Archetype-tuned vision cone: Watch patrollers carry sweeping flashlights (farther sight);
      // Cautious walkers gain 360-degree glance awareness while looking over their shoulder.
      const isWatch = person.archetype === "watch";
      const visionRange = isWatch ? baseVisionRange * WATCH_VISION_MULT : baseVisionRange;
      const personFwdX = Math.sin(person.yaw);
      const personFwdZ = Math.cos(person.yaw);

      let seesPlayer = false;
      let inFrontCone = false;
      if (distToPlayer <= visionRange && distToPlayer > 0.001) {
        const dot = (toPlayerX * personFwdX + toPlayerZ * personFwdZ) / distToPlayer;
        const standardCone = dot >= DETECT_FOV_COS && distToPlayer <= baseVisionRange;
        const flashlightCone = isWatch && dot >= WATCH_FOV_COS && distToPlayer <= visionRange;
        const shoulderGlance =
          person.glanceTimer > 0 && distToPlayer <= baseVisionRange * 0.78 && dot >= -0.95;
        inFrontCone = standardCone || flashlightCone;
        const closeBump = !this.isStalking && distToPlayer < 1.05 && this.playerSpeed > 1.2;
        if (
          (inFrontCone || shoulderGlance || closeBump) &&
          hasLineOfSight(person.x, person.z, this.playerX, this.playerZ, this.colliders)
        ) {
          seesPlayer = true;
        }
      }

      const hearsPlayer = playerMovingAudibly && distToPlayer <= hearRange;

      // Body discovery check: patrolling townspeople panic if they stumble across an exposed body
      if (person.state !== "fleeing") {
        for (const victim of this.townspeople) {
          if (victim.state !== "eliminated" || victim.bodyDiscovered) {
            continue;
          }
          const bdx = victim.x - person.x;
          const bdz = victim.z - person.z;
          const bDist = Math.hypot(bdx, bdz);
          if (bDist > BODY_DISCOVERY_RANGE || bDist < 0.001) {
            continue;
          }
          const bDot = (bdx * personFwdX + bdz * personFwdZ) / bDist;
          if (
            (bDot >= DETECT_FOV_COS || bDist <= BODY_DISCOVERY_CLOSE_RANGE) &&
            hasLineOfSight(person.x, person.z, victim.x, victim.z, this.colliders)
          ) {
            victim.bodyDiscovered = true;
            this.bodiesDiscovered += 1;
            this.chasesTriggered += 1;
            person.state = "fleeing";
            person.suspicion = 1;
            person.alertTimer = FLEE_CALM_DURATION_SEC;
            this.pushEvent({
              type: "bodyDiscovered",
              finderId: person.id,
              victimId: victim.id,
              x: victim.x,
              z: victim.z,
            });
            this.showToast(`${person.name} found ${victim.name}'s body!`, "alert", 3.0);
            this.alertNearbyWitnesses(victim.x, victim.z, person.id, 11.0);
            break;
          }
        }
      }

      // Detection / suspicion transitions
      if (seesPlayer) {
        const proximityBoost = 1 + Math.max(0, 1 - distToPlayer / visionRange) * 1.4;
        person.suspicion = Math.min(
          1,
          person.suspicion + SUSPICION_FILL_RATE * preset.suspicionMult * proximityBoost * dtSec,
        );
        person.lastHeardX = this.playerX;
        person.lastHeardZ = this.playerZ;
        if (person.suspicion >= 1 || (inFrontCone && distToPlayer < 4.0)) {
          if (person.state !== "fleeing") {
            this.chasesTriggered += 1;
            this.pushEvent({ type: "spotted", targetId: person.id, x: person.x, z: person.z });
            this.showToast(`${person.name} spotted you!`, "alert", 2.2);
          }
          person.state = "fleeing";
          person.suspicion = 1;
          person.alertTimer = FLEE_CALM_DURATION_SEC;
        } else if (person.state !== "fleeing" && person.state !== "investigate_fuse") {
          person.state = "suspicious";
          person.alertTimer = 3.5;
        }
      } else if (hearsPlayer && person.state !== "fleeing" && person.state !== "investigate_fuse") {
        person.suspicion = Math.min(
          0.85,
          person.suspicion + SUSPICION_FILL_RATE * preset.suspicionMult * 0.75 * dtSec,
        );
        person.lastHeardX = this.playerX;
        person.lastHeardZ = this.playerZ;
        person.state = "suspicious";
        person.alertTimer = 3.0;
      } else {
        person.suspicion = Math.max(0, person.suspicion - SUSPICION_DECAY_RATE * dtSec);
      }

      // State behavior
      if (person.state === "fleeing") {
        person.alertTimer -= dtSec;
        if (seesPlayer) {
          person.alertTimer = FLEE_CALM_DURATION_SEC;
        }

        // Run away from the Shape while steering around buildings (and spreading panic if brushing past neighbors)
        const awayX = distToPlayer > 0.01 ? -toPlayerX / distToPlayer : Math.sin(person.yaw);
        const awayZ = distToPlayer > 0.01 ? -toPlayerZ / distToPlayer : Math.cos(person.yaw);
        const centerPullX = Math.abs(person.x) > 31 ? -Math.sign(person.x) * 0.65 : 0;
        const centerPullZ = Math.abs(person.z) > 31 ? -Math.sign(person.z) * 0.65 : 0;
        const steer = steerAroundObstacles(
          person.x,
          person.z,
          awayX + centerPullX,
          awayZ + centerPullZ,
          1.9,
          this.colliders,
          this.steerScratch,
        );

        const baseRunSpeed =
          person.hp < person.maxHp ? TOWNSPERSON_INJURED_FLEE_SPEED : TOWNSPERSON_FLEE_SPEED;
        this.moveTownsperson(person, steer.x, steer.z, baseRunSpeed * preset.fleeSpeedMult, dtSec);

        // Passing a neighbor while screaming makes them turn suspicious
        for (const other of this.townspeople) {
          if (other.id === person.id || other.state === "eliminated" || other.state === "fleeing") {
            continue;
          }
          if (Math.hypot(other.x - person.x, other.z - person.z) < 4.2) {
            other.state = "suspicious";
            other.suspicion = Math.max(other.suspicion, 0.55);
            other.lastHeardX = this.playerX;
            other.lastHeardZ = this.playerZ;
            other.alertTimer = 3.6;
          }
        }

        if (person.alertTimer <= 0 && distToPlayer > 14.0) {
          person.state = "routine_walk";
          person.suspicion = 0.25;
        }
      } else if (person.state === "investigate_fuse") {
        // Distracted resident walking outside (via open doorway if indoors) to inspect a sabotaged breaker box
        person.alertTimer -= dtSec;
        const goalX =
          person.investigateStage === 0
            ? person.investigateExitX
            : person.investigateStage === 1
              ? person.investigateCornerX
              : person.investigateX;
        const goalZ =
          person.investigateStage === 0
            ? person.investigateExitZ
            : person.investigateStage === 1
              ? person.investigateCornerZ
              : person.investigateZ;
        const dx = goalX - person.x;
        const dz = goalZ - person.z;
        const dist = Math.hypot(dx, dz);
        if (person.investigateStage < 2 && dist <= 0.95) {
          person.investigateStage = person.investigateStage === 0 ? 1 : 2;
        } else if (person.investigateStage === 2 && dist <= 0.85) {
          person.speed = 0;
          const box = this.fuseBoxes.find((f) => f.houseId === person.investigateHouseId);
          if (box) {
            const faceYaw = Math.atan2(box.x - person.x, box.z - person.z);
            person.yaw = lerpAngle(person.yaw, faceYaw, dtSec * 4.0);
          }
        } else if (dist > 0.01) {
          const steer = steerAroundObstacles(
            person.x,
            person.z,
            dx / dist,
            dz / dist,
            1.65,
            this.colliders,
            this.steerScratch,
          );
          this.moveTownsperson(person, steer.x, steer.z, TOWNSPERSON_WALK_SPEED * 1.05, dtSec);
        }
        if (person.alertTimer <= 0) {
          person.state = "routine_walk";
          person.investigateStage = 2;
          person.investigateHouseId = null;
        }
      } else if (person.state === "suspicious") {
        // Stop and turn toward last seen/heard disturbance
        person.speed = 0;
        const lookYaw = Math.atan2(person.lastHeardX - person.x, person.lastHeardZ - person.z);
        person.yaw = lerpAngle(person.yaw, lookYaw, dtSec * 4.5);
        person.alertTimer -= dtSec;
        if (person.alertTimer <= 0 && !seesPlayer) {
          person.state = "routine_walk";
        }
      } else if (person.state === "routine_idle") {
        person.speed = 0;
        person.idleTimer -= dtSec;
        if (person.idleTimer <= 0) {
          person.routeIndex = (person.routeIndex + 1) % person.route.length;
          person.state = "routine_walk";
        }
      } else {
        // routine_walk (cautious walkers briefly slow/pause while glancing over shoulder)
        if (person.glanceTimer > 0) {
          person.speed = 0;
        } else {
          const wpId = person.route[person.routeIndex] ?? 0;
          let wp = getWaypointById(wpId);
          // Outdoor residents returning to an interior waypoint route via their open porch/doorway
          const porchWpId = getInteriorEntryPorchWaypoint(wpId);
          if (
            porchWpId !== null &&
            !isPointInsideEnterableHouse(person.x, person.z) &&
            !hasPhysicalLineOfClearance(person.x, person.z, wp.x, wp.z, this.colliders)
          ) {
            const porchIdx = findPorchRouteIndex(person.route, porchWpId);
            if (porchIdx >= 0) {
              person.routeIndex = porchIdx;
            }
            wp = getWaypointById(porchWpId);
          }
          const dx = wp.x - person.x;
          const dz = wp.z - person.z;
          const dist = Math.hypot(dx, dz);

          if (dist <= 0.85) {
            person.state = "routine_idle";
            person.idleTimer = wp.idleSec;
            person.speed = 0;
          } else {
            const steer = steerAroundObstacles(
              person.x,
              person.z,
              dx / dist,
              dz / dist,
              1.65,
              this.colliders,
              this.steerScratch,
            );
            this.moveTownsperson(person, steer.x, steer.z, TOWNSPERSON_WALK_SPEED, dtSec);
          }
        }
      }
    }
  }

  private moveTownsperson(
    person: TownspersonEntity,
    dirX: number,
    dirZ: number,
    speed: number,
    dtSec: number,
  ): void {
    const prevX = person.x;
    const prevZ = person.z;
    const resolved = resolveCircleMovement(
      person.x + dirX * speed * dtSec,
      person.z + dirZ * speed * dtSec,
      TOWNSPERSON_RADIUS,
      this.colliders,
      TOWN_HALF_SIZE - 1.2,
      this.moveScratch,
    );
    person.x = resolved.x;
    person.z = resolved.z;

    const moved = Math.hypot(person.x - prevX, person.z - prevZ);
    person.speed = moved / Math.max(dtSec, 1e-4);
    if (moved > 0.001) {
      const targetYaw = Math.atan2(person.x - prevX, person.z - prevZ);
      person.yaw = lerpAngle(person.yaw, targetYaw, dtSec * 8.0);
      person.walkPhase += moved * (person.state === "fleeing" ? 3.8 : 2.9);
    }
  }

  private refreshProximityMetrics(): void {
    let nearest = Number.POSITIVE_INFINITY;
    let nearestAngleDiff = 0;
    let chases = 0;

    for (const person of this.townspeople) {
      if (person.state === "eliminated") {
        continue;
      }
      if (person.state === "fleeing") {
        chases += 1;
      }
      const dx = person.x - this.playerX;
      const dz = person.z - this.playerZ;
      const d = Math.hypot(dx, dz);
      if (d < nearest) {
        nearest = d;
        const worldAngle = Math.atan2(dx, dz);
        nearestAngleDiff = wrapAngle(worldAngle - this.playerYaw);
      }
    }

    this.nearestTargetDist = nearest;
    this.nearestTargetAngleDiff = nearestAngleDiff;
    this.activeChaseCount = chases;

    if (!Number.isFinite(nearest)) {
      this.heartbeatIntensity = 0;
    } else {
      const distFactor = Math.max(0, Math.min(1, 1 - nearest / HEARTBEAT_MAX_RANGE));
      this.heartbeatIntensity = chases > 0 ? Math.max(0.72, distFactor) : distFactor * 0.78;
    }

    // Contextual reticle telegraph (mirrors exact slash & fuse box resolution!)
    this.contextualPrompt = this.computeContextualPrompt();
  }

  private computeContextualPrompt(): ContextualPrompt | null {
    if (this.mode !== "playing" || this.activeKillCam !== null) {
      return null;
    }
    const target = this.findSlashTarget();
    if (target) {
      if (this.isTargetUnaware(target)) {
        const anchor = findEnvironmentalKillAnchor(target.x, target.z, this.colliders);
        if (anchor?.kind === "sedan-slam") {
          return PROMPT_SEDAN_SLAM;
        }
        if (anchor?.kind === "wall-pin") {
          return PROMPT_WALL_PIN;
        }
        return PROMPT_SILENT_KILL;
      }
      if (this.evilTier === 3) {
        return PROMPT_EXPOSED_KILL;
      }
      return PROMPT_SLASH;
    }

    const fuseBox = this.findSlashableFuseBox();
    if (fuseBox) {
      return PROMPT_FUSE_BOX;
    }
    return null;
  }

  private updateCharacterSelect(dtSec: number, input: InputSnapshot): void {
    if (input.justPressed.left || input.justPressed.dpadLeft) {
      this.setCharacterPreviewIndex(this.characterPreviewIndex - 1);
    } else if (input.justPressed.right || input.justPressed.dpadRight) {
      this.setCharacterPreviewIndex(this.characterPreviewIndex + 1);
    } else if (input.justPressed.confirm) {
      this.confirmCharacterSelection();
      return;
    } else if (input.justPressed.cancel || input.justPressed.pause) {
      this.cancelCharacterSelection();
      return;
    }

    if (dtSec <= 0) {
      return;
    }

    const previewId = this.getPreviewCharacterId();
    const stepRate = 3.2; // Smooth ~0.31s deliberate step forward / step back
    for (const spec of PLAYABLE_CHARACTERS) {
      const id = spec.id;
      const target = id === previewId ? 1 : 0;
      const prev = this.characterStepProgress[id];
      const delta = target - prev;
      if (Math.abs(delta) <= 0.001) {
        this.characterStepProgress[id] = target;
        this.characterStepVelocity[id] = 0;
      } else {
        const step = Math.sign(delta) * Math.min(Math.abs(delta), stepRate * dtSec);
        this.characterStepProgress[id] = prev + step;
        this.characterStepVelocity[id] = step / dtSec;
      }
    }
  }

  private updateMenuInput(input: InputSnapshot): void {
    const count = MENU_OPTIONS.length;
    if (input.justPressed.left || input.justPressed.dpadLeft) {
      this.cycleNight(-1);
    } else if (input.justPressed.right || input.justPressed.dpadRight) {
      this.cycleNight(1);
    } else if (input.justPressed.up || input.justPressed.dpadUp) {
      this.menuSelectedIndex = (this.menuSelectedIndex - 1 + count) % count;
      this.pushEvent({ type: "uiMove" });
    } else if (input.justPressed.down || input.justPressed.dpadDown) {
      this.menuSelectedIndex = (this.menuSelectedIndex + 1) % count;
      this.pushEvent({ type: "uiMove" });
    } else if (input.justPressed.confirm) {
      const opt = MENU_OPTIONS[this.menuSelectedIndex] ?? "start";
      this.activateMenuOption(opt);
    } else if (input.justPressed.cancel || input.justPressed.pause) {
      this.activateMenuOption("launcher");
    }
  }

  private updatePauseInput(input: InputSnapshot): void {
    const count = PAUSE_OPTIONS.length;
    if (this.pauseGuardFrames > 0) {
      this.pauseGuardFrames -= 1;
    } else if (input.justPressed.pause || input.justPressed.cancel) {
      this.setPaused(false);
      return;
    }
    if (input.justPressed.up || input.justPressed.dpadUp) {
      this.pauseSelectedIndex = (this.pauseSelectedIndex - 1 + count) % count;
      this.pushEvent({ type: "uiMove" });
    } else if (input.justPressed.down || input.justPressed.dpadDown) {
      this.pauseSelectedIndex = (this.pauseSelectedIndex + 1) % count;
      this.pushEvent({ type: "uiMove" });
    } else if (input.justPressed.confirm) {
      const opt = PAUSE_OPTIONS[this.pauseSelectedIndex] ?? "resume";
      this.activatePauseOption(opt);
    }
  }

  private updateVictoryInput(input: InputSnapshot): void {
    const opts = this.getVictoryOptions();
    const count = opts.length;
    if (input.justPressed.up || input.justPressed.dpadUp || input.justPressed.left) {
      this.victorySelectedIndex = (this.victorySelectedIndex - 1 + count) % count;
      this.pushEvent({ type: "uiMove" });
    } else if (input.justPressed.down || input.justPressed.dpadDown || input.justPressed.right) {
      this.victorySelectedIndex = (this.victorySelectedIndex + 1) % count;
      this.pushEvent({ type: "uiMove" });
    } else if (input.justPressed.confirm) {
      const opt = opts[this.victorySelectedIndex] ?? "restart";
      this.activateVictoryOption(opt);
    } else if (input.justPressed.cancel || input.justPressed.pause) {
      this.activateVictoryOption("menu");
    }
  }
}
