import type { InputSnapshot } from "../../shared/input.ts";
import {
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
  HEARTBEAT_MAX_RANGE,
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
  TOWN_HOUSES,
  TOWN_PROPS,
  TOWNSPEOPLE_SPECS,
  TOWNSPERSON_FLEE_SPEED,
  TOWNSPERSON_INJURED_FLEE_SPEED,
  TOWNSPERSON_MAX_HP,
  TOWNSPERSON_RADIUS,
  TOWNSPERSON_WALK_SPEED,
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
  buildTownColliders,
  findEnvironmentalKillAnchor,
  getWaypointById,
  hasLineOfSight,
  isPointInsideEnterableHouse,
  resolveCircleMovement,
  steerAroundObstacles,
  type EnvironmentalKillAnchor,
  type MapCollider,
} from "./townMap.ts";

export type GameMode = "menu" | "playing" | "paused" | "victory";
export type CameraPerspective = "third-person" | "first-person";
export type EvilWithinTier = 1 | 2 | 3;
type TownspersonState = "routine_walk" | "routine_idle" | "suspicious" | "fleeing" | "eliminated";

export interface TownspersonEntity {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly variant: TownspersonModelVariant;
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
  hitFlashTimer: number;
  eliminatedProgress: number; // 0..1 fall animation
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
  | { readonly type: "spotted"; readonly targetId: string; readonly x: number; readonly z: number }
  | { readonly type: "footstep"; readonly stalking: boolean }
  | { readonly type: "cameraToggle"; readonly mode: CameraPerspective }
  | { readonly type: "evilTierUp"; readonly tier: 2 | 3 }
  | { readonly type: "evilTierDown"; readonly tier: 2 }
  | { readonly type: "victory" }
  | { readonly type: "uiMove" }
  | { readonly type: "uiConfirm" }
  | { readonly type: "uiBack" };

const MENU_OPTIONS = ["start", "launcher"] as const;
const PAUSE_OPTIONS = ["resume", "restart", "menu"] as const;
const VICTORY_OPTIONS = ["restart", "menu"] as const;

export type MenuOptionId = (typeof MENU_OPTIONS)[number];
export type PauseOptionId = (typeof PAUSE_OPTIONS)[number];
export type VictoryOptionId = (typeof VICTORY_OPTIONS)[number];

export function wrapAngle(angle: number): number {
  let out = angle;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

export function lerpAngle(current: number, target: number, alpha: number): number {
  const diff = wrapAngle(target - current);
  return wrapAngle(current + diff * Math.min(1, Math.max(0, alpha)));
}

export class StalkerSimulation {
  readonly colliders: readonly MapCollider[] = buildTownColliders();
  readonly townspeople: TownspersonEntity[] = [];

  mode: GameMode = "menu";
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

  elapsedNightSec = 0;
  totalSlashes = 0;
  stealthKills = 0;
  chasesTriggered = 0;
  heartbeatIntensity = 0; // 0..1 proximity / chase tension
  nearestTargetDist = Number.POSITIVE_INFINITY;
  nearestTargetAngleDiff = 0; // relative to player forward (-PI..PI)
  activeChaseCount = 0;
  toast: HudToast | null = null;
  activeKillCam: KillCamState | null = null;
  nextKillCamIndex = 0;

  private footstepAccum = 0;
  private readonly events: SimEvent[] = [];

  constructor(startInMenu = true) {
    this.resetNight(startInMenu);
  }

  resetNight(openMenu = false): void {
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
    this.chasesTriggered = 0;
    this.heartbeatIntensity = 0;
    this.nearestTargetDist = Number.POSITIVE_INFINITY;
    this.nearestTargetAngleDiff = 0;
    this.activeChaseCount = 0;
    this.footstepAccum = 0;
    this.activeKillCam = null;
    this.debugKillCamPlayback = false;
    this.nextKillCamIndex = 0;
    this.toast = openMenu
      ? null
      : {
          text: "Hollowbrook sleeps... pick off all 8 townspeople.",
          tone: "info",
          remainingSec: 4.5,
        };
    this.events.length = 0;

    this.townspeople.length = 0;
    for (const spec of TOWNSPEOPLE_SPECS) {
      const startWp = getWaypointById(spec.startWaypoint);
      const startRouteIdx = Math.max(0, spec.route.indexOf(spec.startWaypoint));
      const nextRouteIdx = (startRouteIdx + 1) % spec.route.length;
      const nextWp = getWaypointById(spec.route[nextRouteIdx] ?? spec.startWaypoint);
      const initialYaw = Math.atan2(nextWp.x - startWp.x, nextWp.z - startWp.z);

      this.townspeople.push({
        id: spec.id,
        name: spec.name,
        role: spec.role,
        variant: spec.variant,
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
        hitFlashTimer: 0,
        eliminatedProgress: 0,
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
    this.pushEvent({ type: "uiBack" });
  }

  setPaused(paused: boolean): void {
    if (paused && this.mode === "playing") {
      this.mode = "paused";
      this.pauseSelectedIndex = 0;
      this.pushEvent({ type: "uiBack" });
    } else if (!paused && this.mode === "paused") {
      this.mode = "playing";
      this.actionGuardFrames = 2;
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
    const clamped = Math.max(0, Math.min(VICTORY_OPTIONS.length - 1, index));
    if (this.victorySelectedIndex !== clamped) {
      this.victorySelectedIndex = clamped;
      this.pushEvent({ type: "uiMove" });
    }
  }

  activateMenuOption(option: MenuOptionId): void {
    if (option === "start") {
      this.startHunt();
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
    if (option === "restart") {
      this.startHunt();
    } else {
      this.openMainMenu();
    }
  }

  applyMouseLook(movementX: number, movementY: number): void {
    if (this.mode !== "playing" || this.frozen || this.activeKillCam !== null) {
      return;
    }
    const sensitivity = 0.0026;
    this.playerYaw = wrapAngle(this.playerYaw + movementX * sensitivity);
    this.playerPitch = Math.max(
      PLAYER_MIN_PITCH,
      Math.min(PLAYER_MAX_PITCH, this.playerPitch - movementY * sensitivity),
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
      return [];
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
    if (this.mode === "paused") {
      this.updatePauseInput(input);
      return;
    }
    if (this.mode === "victory") {
      this.updateVictoryInput(input);
      return;
    }

    if (input.justPressed.pause) {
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
    if (this.slashTimer > 0) {
      const elapsedSwing = SLASH_DURATION_SEC - this.slashTimer;
      if (
        !this.slashHitResolved &&
        elapsedSwing >= SLASH_HIT_WINDOW_START &&
        elapsedSwing <= SLASH_HIT_WINDOW_END
      ) {
        this.resolveSlashHit();
      }
      this.slashTimer = Math.max(0, this.slashTimer - dtSec);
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

  private resolveSlashHit(): void {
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
      if (!hasLineOfSight(this.playerX, this.playerZ, person.x, person.z, this.colliders)) {
        continue;
      }
      bestDist = dist;
      bestTarget = person;
    }

    if (!bestTarget) {
      return;
    }

    this.slashHitResolved = true;
    const wasUnaware =
      bestTarget.state === "routine_walk" ||
      bestTarget.state === "routine_idle" ||
      (bestTarget.state === "suspicious" && bestTarget.suspicion < 0.75);

    if (wasUnaware) {
      // Stealth ambush: instant silent takedown + cinematic 3rd-person kill cam (environmental if near car/wall!)
      bestTarget.hp = 0;
      bestTarget.state = "eliminated";
      bestTarget.hitFlashTimer = 0.45;
      bestTarget.speed = 0;
      bestTarget.eliminatedProgress = 0;
      this.stealthKills += 1;
      const triggerVictoryOnEnd = this.getRemainingCount() === 0;
      const usedVariant = this.startKillCamForTarget(bestTarget, triggerVictoryOnEnd);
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
    } else if (this.evilTier === 3) {
      // Evil Within III (Exposed): 1-hit takedown even on alerted/fleeing townspeople!
      bestTarget.hp = 0;
      bestTarget.state = "eliminated";
      bestTarget.hitFlashTimer = 0.45;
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
        this.mode = "victory";
        this.victorySelectedIndex = 0;
        this.pushEvent({ type: "victory" });
      }
    } else {
      bestTarget.hp = Math.max(0, bestTarget.hp - 1);
      bestTarget.hitFlashTimer = 0.4;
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
          this.mode = "victory";
          this.victorySelectedIndex = 0;
          this.pushEvent({ type: "victory" });
        }
      } else {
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
      const safePos = resolveCircleMovement(
        finalPose.victim.x,
        finalPose.victim.z,
        TOWNSPERSON_RADIUS,
        this.colliders,
      );
      victim.x = safePos.x;
      victim.z = safePos.z;
      victim.yaw = finalPose.victim.yaw;
      victim.eliminatedProgress = 1;
    }
    const safeKiller = resolveCircleMovement(
      finalPose.killer.x,
      finalPose.killer.z,
      PLAYER_RADIUS,
      this.colliders,
    );
    this.playerX = safeKiller.x;
    this.playerZ = safeKiller.z;
    this.playerYaw = finalPose.killer.yaw;
    this.actionGuardFrames = 2;
    this.activeKillCam = null;
    this.debugKillCamPlayback = false;

    if (cam.triggerVictoryOnEnd) {
      this.mode = "victory";
      this.victorySelectedIndex = 0;
      this.pushEvent({ type: "victory" });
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
    const tierVisionMult = this.evilTier === 1 ? 0.62 : 1.0;
    const tierHearMult = this.evilTier === 1 ? 0.55 : 1.0;
    const visionRange =
      (this.isStalking ? DETECT_VISION_STALK_RANGE : DETECT_VISION_WALK_RANGE) * tierVisionMult;
    const hearRange =
      (this.isStalking ? DETECT_HEAR_STALK_RANGE : DETECT_HEAR_WALK_RANGE) * tierHearMult;
    const playerMovingAudibly = this.playerSpeed > 0.6;

    for (const person of this.townspeople) {
      if (person.hitFlashTimer > 0) {
        person.hitFlashTimer = Math.max(0, person.hitFlashTimer - dtSec);
      }

      if (person.state === "eliminated") {
        person.eliminatedProgress = Math.min(1, person.eliminatedProgress + dtSec * 3.6);
        person.speed = 0;
        continue;
      }

      const toPlayerX = this.playerX - person.x;
      const toPlayerZ = this.playerZ - person.z;
      const distToPlayer = Math.hypot(toPlayerX, toPlayerZ);

      // Line of sight & forward vision cone check (back-ambush stays unseen unless bumping while un-stalked)
      let seesPlayer = false;
      let inFrontCone = false;
      if (distToPlayer <= visionRange && distToPlayer > 0.001) {
        const personFwdX = Math.sin(person.yaw);
        const personFwdZ = Math.cos(person.yaw);
        const dot = (toPlayerX * personFwdX + toPlayerZ * personFwdZ) / distToPlayer;
        inFrontCone = dot >= DETECT_FOV_COS;
        const closeBump = !this.isStalking && distToPlayer < 1.05 && this.playerSpeed > 1.2;
        if (
          (inFrontCone || closeBump) &&
          hasLineOfSight(person.x, person.z, this.playerX, this.playerZ, this.colliders)
        ) {
          seesPlayer = true;
        }
      }

      const hearsPlayer = playerMovingAudibly && distToPlayer <= hearRange;

      // Detection / suspicion transitions
      if (seesPlayer) {
        const proximityBoost = 1 + Math.max(0, 1 - distToPlayer / visionRange) * 1.4;
        person.suspicion = Math.min(
          1,
          person.suspicion + SUSPICION_FILL_RATE * proximityBoost * dtSec,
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
        } else if (person.state !== "fleeing") {
          person.state = "suspicious";
          person.alertTimer = 3.5;
        }
      } else if (hearsPlayer && person.state !== "fleeing") {
        person.suspicion = Math.min(0.85, person.suspicion + SUSPICION_FILL_RATE * 0.75 * dtSec);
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

        // Run away from the Shape while steering around buildings
        const awayX = distToPlayer > 0.01 ? -toPlayerX / distToPlayer : Math.sin(person.yaw);
        const awayZ = distToPlayer > 0.01 ? -toPlayerZ / distToPlayer : Math.cos(person.yaw);
        // Add subtle pull toward town center if close to perimeter so they don't corner themselves
        const centerPullX = Math.abs(person.x) > 31 ? -Math.sign(person.x) * 0.65 : 0;
        const centerPullZ = Math.abs(person.z) > 31 ? -Math.sign(person.z) * 0.65 : 0;
        const steer = steerAroundObstacles(
          person.x,
          person.z,
          awayX + centerPullX,
          awayZ + centerPullZ,
          1.9,
          this.colliders,
        );

        const runSpeed =
          person.hp < person.maxHp ? TOWNSPERSON_INJURED_FLEE_SPEED : TOWNSPERSON_FLEE_SPEED;
        this.moveTownsperson(person, steer.x, steer.z, runSpeed, dtSec);

        if (person.alertTimer <= 0 && distToPlayer > 14.0) {
          person.state = "routine_walk";
          person.suspicion = 0.25;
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
        // Gentle idle head/body look around while pausing
        if (person.idleTimer <= 0) {
          person.routeIndex = (person.routeIndex + 1) % person.route.length;
          person.state = "routine_walk";
        }
      } else {
        // routine_walk
        const wpId = person.route[person.routeIndex] ?? 0;
        const wp = getWaypointById(wpId);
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
          );
          this.moveTownsperson(person, steer.x, steer.z, TOWNSPERSON_WALK_SPEED, dtSec);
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
  }

  private updateMenuInput(input: InputSnapshot): void {
    const count = MENU_OPTIONS.length;
    if (input.justPressed.up || input.justPressed.dpadUp) {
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
    if (input.justPressed.pause || input.justPressed.cancel) {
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
    const count = VICTORY_OPTIONS.length;
    if (input.justPressed.up || input.justPressed.dpadUp || input.justPressed.left) {
      this.victorySelectedIndex = (this.victorySelectedIndex - 1 + count) % count;
      this.pushEvent({ type: "uiMove" });
    } else if (input.justPressed.down || input.justPressed.dpadDown || input.justPressed.right) {
      this.victorySelectedIndex = (this.victorySelectedIndex + 1) % count;
      this.pushEvent({ type: "uiMove" });
    } else if (input.justPressed.confirm) {
      const opt = VICTORY_OPTIONS[this.victorySelectedIndex] ?? "restart";
      this.activateVictoryOption(opt);
    } else if (input.justPressed.cancel || input.justPressed.pause) {
      this.activateVictoryOption("menu");
    }
  }
}
