import type { InputSnapshot } from "../../shared/input.ts";
import {
  ACORN_PICKUP_RADIUS,
  ACORN_RELOAD_BONUS,
  ACORNS_PER_HEAL,
  ADS_WALK_SPEED,
  AIR_CONTROL_ACCEL,
  AGENT_ALERT_DURATION_SEC,
  AGENT_HEAD_MIN_Y,
  AGENT_HEARING_RADIUS,
  AGENT_HEIGHT,
  AGENT_RADIUS,
  AGENT_SHOT_SPEED,
  AGENT_SPAWNS,
  AGENT_STAGGER_DURATION_SEC,
  AGENT_TELEGRAPH_DURATION_SEC,
  AGENT_VISION_RADIUS,
  ARENA_PLAY_LIMIT,
  BITE_COOLDOWN_SEC,
  BITE_DAMAGE,
  BITE_DISARM_SEC,
  BITE_DURATION_SEC,
  BITE_RANGE,
  BROWN_ACORN_SPAWNS,
  COYOTE_TIME_SEC,
  DASH_COOLDOWN_SEC,
  DASH_DURATION_SEC,
  DASH_SPEED,
  EMPTY_AUTO_RELOAD_DELAY_SEC,
  GAMEPAD_AIM_PITCH_SPEED,
  GAMEPAD_AIM_YAW_SPEED,
  GOLDEN_ACORN_SPAWNS,
  GRAVITY,
  JUMP_BUFFER_SEC,
  JUMP_VY,
  MAX_PITCH,
  MAX_RELOAD_CIRCLES,
  MAX_VEL_XZ,
  MAX_VEL_Y,
  MIN_PITCH,
  MIN_VEL_Y,
  MOUSE_LOOK_SENSITIVITY,
  PLAYER_HEIGHT,
  PLAYER_INVULN_SEC,
  PLAYER_MAX_HP,
  PLAYER_RADIUS,
  PLAYER_SPAWN,
  PROPANE_BLAST_DAMAGE,
  PROPANE_BLAST_RADIUS,
  PROPANE_TANK_SPAWNS,
  RELOAD_DURATION_SEC,
  RELOAD_RECHARGE_PER_SEC,
  ROCKET_BLAST_RADIUS,
  ROCKET_SPEED,
  TAKEDOWN_ACORN_SHOWER,
  TAKEDOWN_BONUS_SCORE,
  TAKEDOWN_DURATION_SEC,
  TAKEDOWN_IMPACT_TIME_SEC,
  TAKEDOWN_RELOAD_BONUS,
  TAKEDOWN_SLOWMO_END_SEC,
  TAKEDOWN_SLOWMO_START_SEC,
  TAKEDOWN_STAGGERED_RANGE,
  TAKEDOWN_STEALTH_RANGE,
  TAKEDOWN_TIME_SCALE,
  TRASH_BIN_SPAWNS,
  UMBRELLA_BOUNCE_VY,
  UMBRELLA_SPAWNS,
  VAULT_AUTO_UNLOCK_ACORNS,
  WALK_SPEED,
  WEAPON_ORDER,
  WEAPON_PICKUP_RADIUS,
  WEAPON_PICKUP_SPAWNS,
  WEAPON_SPECS,
  WORLD_SOLIDS,
  type AgentArchetype,
  type WeaponId,
  type WorldSolid,
} from "./config.ts";

export type GameMode = "menu" | "playing" | "paused" | "victory" | "defeat";
export type MenuOptionId = "start" | "launcher";
export type PauseOptionId = "resume" | "restart" | "launcher";
export type EndOptionId = "restart" | "launcher";

type AgentStateKind =
  | "patrol"
  | "alert"
  | "chase"
  | "aim_telegraph"
  | "shoot"
  | "staggered"
  | "ragdoll_launched"
  | "defeated";

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  facingYaw: number;
  grounded: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  hp: number;
  readonly maxHp: number;
  invulnTimer: number;
  dashTimer: number;
  dashCooldown: number;
  dashDirX: number;
  dashDirZ: number;
  adsActive: boolean;
  adsBlend: number;
  equippedWeapon: WeaponId;
  unlockedWeapons: WeaponId[];
  ammoByWeapon: Record<WeaponId, number>;
  fireCooldown: number;
  recoilVisualTimer: number;
  jetpackInvertBlend: number;
  reloadCircles: number;
  readonly maxReloadCircles: number;
  reloadingTimer: number;
  emptyAutoReloadTimer: number;
  biteTimer: number;
  biteCooldown: number;
  hitMarkerTimer: number;
  hitMarkerCrit: boolean;
  scurryPhase: number;
  muzzleFlashTimer: number;
}

export interface AgentEntity {
  readonly id: number;
  readonly archetype: AgentArchetype;
  readonly name: string;
  readonly isBoss: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  hp: number;
  readonly maxHp: number;
  readonly weaponId: WeaponId;
  state: AgentStateKind;
  stateTimer: number;
  telegraphProgress: number;
  fireCooldown: number;
  staggerTimer: number;
  disarmedTimer: number;
  ragdollSpinX: number;
  ragdollSpinZ: number;
  hitFlashTimer: number;
  readonly patrolPoints: readonly { readonly x: number; readonly z: number }[];
  patrolIndex: number;
  alertOriginX: number;
  alertOriginZ: number;
  readonly baseY: number;
}

export interface GoldenAcornEntity {
  readonly id: number;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vaultProtected: boolean;
  collected: boolean;
}

export interface BrownAcornEntity {
  readonly id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  dynamic: boolean;
  collected: boolean;
  readonly bobPhase: number;
}

export interface WeaponPickupEntity {
  readonly id: string;
  readonly weaponId: WeaponId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  collected: boolean;
}

export interface TrashBinEntity {
  readonly id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  rotZ: number;
  vRotX: number;
  vRotZ: number;
  blasted: boolean;
  acornsSpilled: boolean;
}

export interface PropaneTankEntity {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  exploded: boolean;
}

export interface UmbrellaEntity {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly canopyY: number;
  readonly radius: number;
  squashTimer: number;
}

export interface ProjectileEntity {
  readonly id: number;
  readonly kind: "rocket" | "agent-bullet";
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ttl: number;
  readonly damage: number;
}

export interface ActiveTakedown {
  readonly agentId: number;
  elapsed: number;
  readonly duration: number;
  impactTriggered: boolean;
  readonly startX: number;
  readonly startY: number;
  readonly startZ: number;
  readonly targetX: number;
  readonly targetY: number;
  readonly targetZ: number;
  readonly cameraYaw: number;
  readonly weaponId: WeaponId;
}

export interface ContextualPrompt {
  readonly kind: "takedown" | "bite" | "reload";
  readonly label: string;
  readonly targetAgentId?: number;
}

export interface HudToast {
  readonly text: string;
  readonly tone: "gold" | "action" | "danger" | "info";
  remainingSec: number;
}

type HeistRank = "S" | "A" | "B" | "C";

export interface HeistRankSummary {
  readonly rank: HeistRank;
  readonly rankTitle: string;
  readonly score: number;
}

export type SimEvent =
  | {
      readonly type: "weapon-fired";
      readonly weaponId: WeaponId;
      readonly originX: number;
      readonly originY: number;
      readonly originZ: number;
      readonly dirX: number;
      readonly dirY: number;
      readonly dirZ: number;
      readonly hitX: number;
      readonly hitY: number;
      readonly hitZ: number;
      readonly hitKind: "none" | "world" | "agent" | "prop";
    }
  | { readonly type: "reload-start"; readonly weaponId: WeaponId }
  | { readonly type: "reload-complete"; readonly weaponId: WeaponId }
  | {
      readonly type: "acorn-pickup";
      readonly golden: boolean;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly name?: string;
    }
  | { readonly type: "weapon-unlock"; readonly weaponId: WeaponId; readonly name: string }
  | { readonly type: "agent-alert"; readonly agentId: number; readonly isBoss: boolean }
  | {
      readonly type: "agent-hit";
      readonly agentId: number;
      readonly crit: boolean;
      readonly staggered: boolean;
      readonly x: number;
      readonly y: number;
      readonly z: number;
    }
  | {
      readonly type: "agent-shot";
      readonly agentId: number;
      readonly originX: number;
      readonly originY: number;
      readonly originZ: number;
      readonly dirX: number;
      readonly dirY: number;
      readonly dirZ: number;
    }
  | { readonly type: "squirrel-bite"; readonly agentId: number; readonly disarmed: boolean }
  | { readonly type: "takedown-start"; readonly agentId: number }
  | {
      readonly type: "takedown-impact";
      readonly agentId: number;
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly weaponId: WeaponId;
    }
  | {
      readonly type: "explosion";
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly radius: number;
    }
  | {
      readonly type: "umbrella-bounce";
      readonly umbrellaId: number;
      readonly x: number;
      readonly y: number;
      readonly z: number;
    }
  | {
      readonly type: "trash-bin-hit";
      readonly binId: number;
      readonly x: number;
      readonly y: number;
      readonly z: number;
    }
  | { readonly type: "player-damaged"; readonly hp: number; readonly maxHp: number }
  | { readonly type: "player-dash" }
  | { readonly type: "player-jump" }
  | { readonly type: "vault-unlocked" }
  | { readonly type: "victory"; readonly rank: HeistRank; readonly score: number }
  | { readonly type: "defeat" }
  | { readonly type: "ui-move" }
  | { readonly type: "ui-confirm" }
  | { readonly type: "ui-back" };

const MENU_OPTIONS: readonly MenuOptionId[] = ["start", "launcher"];
const PAUSE_OPTIONS: readonly PauseOptionId[] = ["resume", "restart", "launcher"];
const END_OPTIONS: readonly EndOptionId[] = ["restart", "launcher"];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function wrapAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

function lerpAngle(current: number, target: number, alpha: number): number {
  const diff = wrapAngle(target - current);
  return wrapAngle(current + diff * alpha);
}

function rayIntersectAabb(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  maxDist: number,
): number | null {
  let tMin = 0;
  let tMax = maxDist;

  if (Math.abs(dx) < 1e-6) {
    if (ox < minX || ox > maxX) return null;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - ox) * inv;
    let t2 = (maxX - ox) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dy) < 1e-6) {
    if (oy < minY || oy > maxY) return null;
  } else {
    const inv = 1 / dy;
    let t1 = (minY - oy) * inv;
    let t2 = (maxY - oy) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dz) < 1e-6) {
    if (oz < minZ || oz > maxZ) return null;
  } else {
    const inv = 1 / dz;
    let t1 = (minZ - oz) * inv;
    let t2 = (maxZ - oz) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return tMin >= 0 && tMin <= maxDist ? tMin : null;
}

export interface ThirdPersonCameraView {
  readonly camX: number;
  readonly camY: number;
  readonly camZ: number;
  readonly targetX: number;
  readonly targetY: number;
  readonly targetZ: number;
  readonly pivotX: number;
  readonly pivotY: number;
  readonly pivotZ: number;
  readonly fov: number;
}

/**
 * Clamps a third-person camera ray `(origin -> desired)` against `WORLD_SOLIDS`
 * so the camera pulls forward smoothly instead of clipping inside houses or walls.
 */
export function clampCameraAgainstSolids(
  originX: number,
  originY: number,
  originZ: number,
  desiredX: number,
  desiredY: number,
  desiredZ: number,
  solids: readonly WorldSolid[] = WORLD_SOLIDS,
  padding = 0.28,
): { readonly x: number; readonly y: number; readonly z: number } {
  const dx = desiredX - originX;
  const dy = desiredY - originY;
  const dz = desiredZ - originZ;
  const segLen = Math.hypot(dx, dy, dz);
  if (segLen < 1e-4) {
    return { x: desiredX, y: Math.max(0.35, desiredY), z: desiredZ };
  }

  let bestT = 1.0;
  for (const s of solids) {
    // Only collide camera with tall structural walls/roofs/sheds/chimneys (not low fences or hedges)
    if (s.kind === "fence" || s.kind === "hedge" || s.kind === "gazebo-step") {
      continue;
    }
    const minX = s.minX - padding;
    const maxX = s.maxX + padding;
    const minY = s.minY - padding;
    const maxY = s.maxY + padding;
    const minZ = s.minZ - padding;
    const maxZ = s.maxZ + padding;

    let tMin = 0;
    let tMax = bestT;

    if (Math.abs(dx) < 1e-6) {
      if (originX < minX || originX > maxX) continue;
    } else {
      let t1 = (minX - originX) / dx;
      let t2 = (maxX - originX) / dx;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) continue;
    }

    if (Math.abs(dy) < 1e-6) {
      if (originY < minY || originY > maxY) continue;
    } else {
      let t1 = (minY - originY) / dy;
      let t2 = (maxY - originY) / dy;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) continue;
    }

    if (Math.abs(dz) < 1e-6) {
      if (originZ < minZ || originZ > maxZ) continue;
    } else {
      let t1 = (minZ - originZ) / dz;
      let t2 = (maxZ - originZ) / dz;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) continue;
    }

    if (tMin > 0.05 && tMin < bestT) {
      bestT = Math.max(0.24, tMin - 0.04);
    }
  }

  return {
    x: originX + dx * bestT,
    y: Math.max(0.35, originY + dy * bestT),
    z: originZ + dz * bestT,
  };
}

export function computeThirdPersonCamera(
  p: Pick<PlayerState, "x" | "y" | "z" | "yaw" | "pitch" | "adsBlend" | "jetpackInvertBlend">,
  solids: readonly WorldSolid[] = WORLD_SOLIDS,
): ThirdPersonCameraView {
  const ads = p.adsBlend;
  const invert = p.jetpackInvertBlend;
  const baseDist = 2.45 + (1.68 - 2.45) * ads;
  const baseHeight = 0.76 + (0.54 - 0.76) * ads;
  const baseShoulder = 0.54 + (0.36 - 0.54) * ads;
  const dist = baseDist + (3.05 - baseDist) * invert;
  const height = baseHeight + (0.24 - baseHeight) * invert;
  const shoulder = baseShoulder + (0.32 - baseShoulder) * invert;
  const baseFov = 0.92 + (0.76 - 0.92) * ads;
  const fov = baseFov + (0.96 - baseFov) * invert;

  const clampedJetPitch = clamp(p.pitch, -0.24, 0.45);
  const camPitch = p.pitch + (clampedJetPitch - p.pitch) * (invert * 0.92);
  const cosPitch = Math.cos(camPitch);
  const fwdX = Math.sin(p.yaw) * cosPitch;
  const fwdY = Math.sin(camPitch);
  const fwdZ = Math.cos(p.yaw) * cosPitch;
  const rightX = Math.cos(p.yaw);
  const rightZ = -Math.sin(p.yaw);

  const pivotX = p.x + rightX * shoulder;
  const pivotY = p.y + height;
  const pivotZ = p.z + rightZ * shoulder;

  const desiredX = pivotX - fwdX * dist;
  const desiredY = pivotY - fwdY * dist * 0.72;
  const desiredZ = pivotZ - fwdZ * dist;

  const clamped = clampCameraAgainstSolids(
    pivotX,
    pivotY,
    pivotZ,
    desiredX,
    desiredY,
    desiredZ,
    solids,
  );

  return {
    camX: clamped.x,
    camY: clamped.y,
    camZ: clamped.z,
    targetX: pivotX + fwdX * 16,
    targetY: pivotY + fwdY * 16,
    targetZ: pivotZ + fwdZ * 16,
    pivotX,
    pivotY,
    pivotZ,
    fov,
  };
}

export function raycastWorldSolids(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  solids: readonly WorldSolid[] = WORLD_SOLIDS,
): number | null {
  let bestT: number | null = null;
  let limit = maxDist;
  for (const s of solids) {
    const t = rayIntersectAabb(
      ox,
      oy,
      oz,
      dx,
      dy,
      dz,
      s.minX,
      s.maxX,
      s.minY,
      s.maxY,
      s.minZ,
      s.maxZ,
      limit,
    );
    if (t !== null && t < limit) {
      limit = t;
      bestT = t;
    }
  }
  return bestT;
}

export function computeHeistRank(
  score: number,
  elapsedSec: number,
  takedowns: number,
): HeistRankSummary {
  const speedBonus = Math.max(0, Math.round((240 - elapsedSec) * 8));
  const total = score + speedBonus + takedowns * 100;
  if (total >= 3200) {
    return { rank: "S", rankTitle: "GOLDEN BANDIT", score: total };
  }
  if (total >= 2200) {
    return { rank: "A", rankTitle: "ROOFTOP MENACE", score: total };
  }
  if (total >= 1400) {
    return { rank: "B", rankTitle: "NUTTY OPERATIVE", score: total };
  }
  return { rank: "C", rankTitle: "SUBURBAN RASCAL", score: total };
}

export class SquirrelSimulation {
  mode: GameMode = "menu";
  frozen = false;
  debugPanelPaused = false;
  worldRevision = 0;

  menuSelectedIndex = 0;
  pauseSelectedIndex = 0;
  endSelectedIndex = 0;
  returnToLauncherRequested = false;

  player!: PlayerState;
  agents: AgentEntity[] = [];
  goldenAcorns: GoldenAcornEntity[] = [];
  brownAcorns: BrownAcornEntity[] = [];
  weaponPickups: WeaponPickupEntity[] = [];
  trashBins: TrashBinEntity[] = [];
  propaneTanks: PropaneTankEntity[] = [];
  umbrellas: UmbrellaEntity[] = [];
  projectiles: ProjectileEntity[] = [];
  activeTakedown: ActiveTakedown | null = null;

  vaultUnlocked = false;
  goldenAcornCount = 0;
  brownAcornCount = 0;
  acornsSinceHeal = 0;
  score = 0;
  takedownCount = 0;
  agentsDefeated = 0;
  elapsedSec = 0;
  wantedStars = 0;
  worldTimeScale = 1.0;

  contextualPrompt: ContextualPrompt | null = null;
  toast: HudToast | null = null;
  rankSummary: HeistRankSummary = { rank: "C", rankTitle: "SUBURBAN RASCAL", score: 0 };

  private events: SimEvent[] = [];
  private nextProjectileId = 1;
  private nextDynamicAcornId = 1000;
  private rngSeed = 0x51a7c0de;
  private postResumeGuardFrames = 0;
  private navRepeatCooldown = 0;

  constructor(startInMenu = true) {
    this.reset(startInMenu);
  }

  private nextRand(): number {
    this.rngSeed = (Math.imul(this.rngSeed, 1664525) + 1013904223) | 0;
    return (this.rngSeed >>> 0) / 4294967296;
  }

  reset(startInMenu = false): void {
    this.worldRevision += 1;
    this.rngSeed = 0x51a7c0de;
    this.mode = startInMenu ? "menu" : "playing";
    this.menuSelectedIndex = 0;
    this.pauseSelectedIndex = 0;
    this.endSelectedIndex = 0;
    this.returnToLauncherRequested = false;
    this.postResumeGuardFrames = startInMenu ? 0 : 1;
    this.navRepeatCooldown = 0;

    this.player = {
      x: PLAYER_SPAWN.x,
      y: PLAYER_SPAWN.y,
      z: PLAYER_SPAWN.z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: PLAYER_SPAWN.yaw,
      pitch: PLAYER_SPAWN.pitch,
      facingYaw: PLAYER_SPAWN.yaw,
      grounded: true,
      coyoteTimer: COYOTE_TIME_SEC,
      jumpBufferTimer: 0,
      hp: PLAYER_MAX_HP,
      maxHp: PLAYER_MAX_HP,
      invulnTimer: 0,
      dashTimer: 0,
      dashCooldown: 0,
      dashDirX: 0,
      dashDirZ: 1,
      adsActive: false,
      adsBlend: 0,
      equippedWeapon: "pistol",
      unlockedWeapons: ["pistol"],
      ammoByWeapon: {
        pistol: WEAPON_SPECS.pistol.magSize,
        smg: WEAPON_SPECS.smg.magSize,
        shotgun: WEAPON_SPECS.shotgun.magSize,
        rocket: WEAPON_SPECS.rocket.magSize,
      },
      fireCooldown: 0,
      recoilVisualTimer: 0,
      jetpackInvertBlend: 0,
      reloadCircles: MAX_RELOAD_CIRCLES,
      maxReloadCircles: MAX_RELOAD_CIRCLES,
      reloadingTimer: 0,
      emptyAutoReloadTimer: 0,
      biteTimer: 0,
      biteCooldown: 0,
      hitMarkerTimer: 0,
      hitMarkerCrit: false,
      scurryPhase: 0,
      muzzleFlashTimer: 0,
    };

    this.agents = AGENT_SPAWNS.map((s) => ({
      id: s.id,
      archetype: s.archetype,
      name: s.name,
      isBoss: s.isBoss,
      x: s.x,
      y: s.y,
      z: s.z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: s.yaw,
      hp: s.hp,
      maxHp: s.hp,
      weaponId: s.weaponId,
      state: "patrol",
      stateTimer: 0,
      telegraphProgress: 0,
      fireCooldown: 0.4,
      staggerTimer: 0,
      disarmedTimer: 0,
      ragdollSpinX: 0,
      ragdollSpinZ: 0,
      hitFlashTimer: 0,
      patrolPoints: s.patrolPoints,
      patrolIndex: 0,
      alertOriginX: s.x,
      alertOriginZ: s.z,
      baseY: s.y,
    }));

    this.goldenAcorns = GOLDEN_ACORN_SPAWNS.map((g) => ({
      ...g,
      collected: false,
    }));

    this.brownAcorns = BROWN_ACORN_SPAWNS.map((pos, idx) => ({
      id: idx,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      vx: 0,
      vy: 0,
      vz: 0,
      grounded: false,
      dynamic: false,
      collected: false,
      bobPhase: idx * 0.65,
    }));

    this.weaponPickups = WEAPON_PICKUP_SPAWNS.map((w) => ({
      ...w,
      collected: false,
    }));

    this.trashBins = TRASH_BIN_SPAWNS.map((b) => ({
      id: b.id,
      x: b.x,
      y: b.y,
      z: b.z,
      vx: 0,
      vy: 0,
      vz: 0,
      rotX: 0,
      rotZ: 0,
      vRotX: 0,
      vRotZ: 0,
      blasted: false,
      acornsSpilled: false,
    }));

    this.propaneTanks = PROPANE_TANK_SPAWNS.map((t) => ({
      id: t.id,
      x: t.x,
      y: t.y,
      z: t.z,
      exploded: false,
    }));

    this.umbrellas = UMBRELLA_SPAWNS.map((u) => ({
      ...u,
      squashTimer: 0,
    }));

    this.projectiles = [];
    this.activeTakedown = null;
    this.vaultUnlocked = false;
    this.goldenAcornCount = 0;
    this.brownAcornCount = 0;
    this.acornsSinceHeal = 0;
    this.score = 0;
    this.takedownCount = 0;
    this.agentsDefeated = 0;
    this.elapsedSec = 0;
    this.wantedStars = 0;
    this.worldTimeScale = 1.0;
    this.contextualPrompt = null;
    this.toast = null;
    this.events = [];
    this.nextProjectileId = 1;
    this.nextDynamicAcornId = 1000;
    this.rankSummary = computeHeistRank(0, 0, 0);
  }

  consumeEvents(): SimEvent[] {
    if (this.events.length === 0) {
      return [];
    }
    const out = this.events;
    this.events = [];
    return out;
  }

  private emit(event: SimEvent): void {
    this.events.push(event);
  }

  showToast(text: string, tone: HudToast["tone"] = "info", durationSec = 2.6): void {
    this.toast = { text, tone, remainingSec: durationSec };
  }

  clearToast(): void {
    this.toast = null;
  }

  startGame(): void {
    if (this.mode === "menu") {
      this.mode = "playing";
      this.postResumeGuardFrames = 1;
      this.showToast("STEAL ALL 6 GOLDEN ACORNS!", "gold", 3.2);
      this.emit({ type: "ui-confirm" });
      return;
    }
    this.reset(false);
    this.showToast("STEAL ALL 6 GOLDEN ACORNS!", "gold", 3.2);
  }

  setMode(mode: GameMode): void {
    this.mode = mode;
    if (mode === "playing") {
      this.postResumeGuardFrames = 1;
    }
  }

  setPaused(paused: boolean): void {
    if (paused && this.mode === "playing") {
      this.mode = "paused";
      this.pauseSelectedIndex = 0;
      this.emit({ type: "ui-back" });
    } else if (!paused && this.mode === "paused") {
      this.mode = "playing";
      this.postResumeGuardFrames = 1;
      this.emit({ type: "ui-confirm" });
    }
  }

  setMenuSelectedIndex(index: number): void {
    const clamped = clamp(index, 0, MENU_OPTIONS.length - 1);
    if (clamped !== this.menuSelectedIndex) {
      this.menuSelectedIndex = clamped;
      this.emit({ type: "ui-move" });
    }
  }

  activateMenuOption(option: MenuOptionId): void {
    if (option === "start") {
      this.startGame();
    } else {
      this.emit({ type: "ui-back" });
      this.returnToLauncherRequested = true;
    }
  }

  setPauseSelectedIndex(index: number): void {
    const clamped = clamp(index, 0, PAUSE_OPTIONS.length - 1);
    if (clamped !== this.pauseSelectedIndex) {
      this.pauseSelectedIndex = clamped;
      this.emit({ type: "ui-move" });
    }
  }

  activatePauseOption(option: PauseOptionId): void {
    if (option === "resume") {
      this.setPaused(false);
    } else if (option === "restart") {
      this.reset(false);
      this.emit({ type: "ui-confirm" });
    } else {
      this.emit({ type: "ui-back" });
      this.returnToLauncherRequested = true;
    }
  }

  setEndSelectedIndex(index: number): void {
    const clamped = clamp(index, 0, END_OPTIONS.length - 1);
    if (clamped !== this.endSelectedIndex) {
      this.endSelectedIndex = clamped;
      this.emit({ type: "ui-move" });
    }
  }

  activateEndOption(option: EndOptionId): void {
    if (option === "restart") {
      this.reset(false);
      this.emit({ type: "ui-confirm" });
    } else {
      this.emit({ type: "ui-back" });
      this.returnToLauncherRequested = true;
    }
  }

  getAimDirection(): { readonly x: number; readonly y: number; readonly z: number } {
    const cosPitch = Math.cos(this.player.pitch);
    return {
      x: Math.sin(this.player.yaw) * cosPitch,
      y: Math.sin(this.player.pitch),
      z: Math.cos(this.player.yaw) * cosPitch,
    };
  }

  getActiveBoss(): AgentEntity | null {
    const boss = this.agents.find((a) => a.isBoss);
    if (!boss || boss.state === "defeated" || boss.state === "ragdoll_launched") {
      return null;
    }
    const dist = Math.hypot(boss.x - this.player.x, boss.z - this.player.z);
    if (boss.state !== "patrol" || dist <= 12) {
      return boss;
    }
    return null;
  }

  getCurrentAmmo(): number {
    return this.player.ammoByWeapon[this.player.equippedWeapon];
  }

  setPose(x: number, y: number, z: number, yaw?: number, pitch?: number): void {
    this.player.x = clamp(x, -ARENA_PLAY_LIMIT, ARENA_PLAY_LIMIT);
    this.player.y = Math.max(0, y);
    this.player.z = clamp(z, -ARENA_PLAY_LIMIT, ARENA_PLAY_LIMIT);
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.vz = 0;
    if (yaw !== undefined) {
      this.player.yaw = wrapAngle(yaw);
      this.player.facingYaw = this.player.yaw;
    }
    if (pitch !== undefined) {
      this.player.pitch = clamp(pitch, MIN_PITCH, MAX_PITCH);
    }
    const groundY = this.findSupportY(this.player.x, this.player.z, this.player.y + 0.08);
    this.player.grounded = Math.abs(this.player.y - groundY) <= 0.06;
  }

  setWeapon(weaponId: WeaponId): boolean {
    if (!this.player.unlockedWeapons.includes(weaponId)) {
      this.player.unlockedWeapons.push(weaponId);
      this.player.unlockedWeapons.sort((a, b) => WEAPON_ORDER.indexOf(a) - WEAPON_ORDER.indexOf(b));
    }
    this.player.equippedWeapon = weaponId;
    this.player.reloadingTimer = 0;
    this.player.fireCooldown = 0;
    return true;
  }

  setAds(active: boolean): void {
    this.player.adsActive = active;
    this.player.adsBlend = active ? 1 : 0;
  }

  setAmmo(ammo: number, reloadCircles?: number): void {
    const spec = WEAPON_SPECS[this.player.equippedWeapon];
    const nextAmmo = clamp(Math.round(ammo), 0, spec.magSize);
    this.player.ammoByWeapon[this.player.equippedWeapon] = nextAmmo;
    if (nextAmmo > 0) {
      this.player.reloadingTimer = 0;
    }
    if (reloadCircles !== undefined) {
      this.player.reloadCircles = clamp(reloadCircles, 0, MAX_RELOAD_CIRCLES);
    }
  }

  giveAllWeapons(): void {
    this.player.unlockedWeapons = [...WEAPON_ORDER];
    for (const id of WEAPON_ORDER) {
      this.player.ammoByWeapon[id] = WEAPON_SPECS[id].magSize;
    }
    this.player.reloadCircles = MAX_RELOAD_CIRCLES;
    this.showToast("ALL 4 WEAPONS UNLOCKED!", "gold", 2.2);
  }

  refillReloadCircles(): void {
    this.player.reloadCircles = MAX_RELOAD_CIRCLES;
    const spec = WEAPON_SPECS[this.player.equippedWeapon];
    this.player.ammoByWeapon[this.player.equippedWeapon] = spec.magSize;
    this.player.reloadingTimer = 0;
  }

  collectGoldenAcorn(index: number): boolean {
    const acorn = this.goldenAcorns[index];
    if (!acorn || acorn.collected) {
      return false;
    }
    if (acorn.vaultProtected && !this.vaultUnlocked) {
      this.vaultUnlocked = true;
      this.emit({ type: "vault-unlocked" });
    }
    this.awardGoldenAcorn(acorn);
    return true;
  }

  setAirborneJetpackPreview(): void {
    this.mode = "playing";
    this.activeTakedown = null;
    this.worldTimeScale = 1.0;
    this.giveAllWeapons();
    this.player.equippedWeapon = "smg";
    this.player.ammoByWeapon.smg = 17;
    this.player.reloadCircles = 3.25;
    this.player.x = 14.8;
    this.player.y = 5.6;
    this.player.z = -8.4;
    this.player.vx = -2.4;
    this.player.vy = 2.8;
    this.player.vz = 1.1;
    this.player.yaw = -1.16;
    this.player.pitch = -1.24;
    this.player.facingYaw = this.player.yaw;
    this.player.grounded = false;
    this.player.adsActive = false;
    this.player.adsBlend = 0;
    this.player.recoilVisualTimer = 0.25;
    this.player.jetpackInvertBlend = 1.0;
    this.player.muzzleFlashTimer = 0.12;
    this.clearToast();
  }

  triggerTakedownState(): void {
    this.mode = "playing";
    const target = this.agents[0];
    if (!target) {
      return;
    }
    target.state = "staggered";
    target.hp = 60;
    target.x = -2.2;
    target.y = 0;
    target.z = -17.5;
    target.yaw = Math.PI;
    target.staggerTimer = AGENT_STAGGER_DURATION_SEC;
    target.disarmedTimer = BITE_DISARM_SEC;

    this.player.x = -2.2;
    this.player.y = 0;
    this.player.z = -19.2;
    this.player.yaw = 0;
    this.player.facingYaw = 0;
    this.player.pitch = 0.08;
    this.player.grounded = true;
    this.player.equippedWeapon = "pistol";

    this.startTakedown(target);
    if (this.activeTakedown) {
      // Freeze cleanly at the dramatic pre-blast apex pose facing the startled Agent
      this.activeTakedown.elapsed = 0.5;
      this.worldTimeScale = TAKEDOWN_TIME_SCALE;
      this.player.x = target.x - Math.sin(this.player.facingYaw) * 0.74;
      this.player.y = target.y + 1.04;
      this.player.z = target.z - Math.cos(this.player.facingYaw) * 0.74;
      this.player.muzzleFlashTimer = 0.09;
    }
    this.clearToast();
  }

  triggerVictory(): void {
    for (const g of this.goldenAcorns) {
      g.collected = true;
    }
    this.goldenAcornCount = this.goldenAcorns.length;
    this.vaultUnlocked = true;
    this.score = Math.max(this.score, 2650);
    this.takedownCount = Math.max(this.takedownCount, 3);
    this.brownAcornCount = Math.max(this.brownAcornCount, 28);
    this.elapsedSec = Math.max(this.elapsedSec, 84);
    this.rankSummary = computeHeistRank(this.score, this.elapsedSec, this.takedownCount);
    this.mode = "victory";
    this.endSelectedIndex = 0;
    this.emit({ type: "victory", rank: this.rankSummary.rank, score: this.rankSummary.score });
  }

  triggerDefeat(): void {
    this.player.hp = 0;
    this.mode = "defeat";
    this.endSelectedIndex = 0;
    this.emit({ type: "defeat" });
  }

  step(dt: number, input: InputSnapshot, mouseDeltaX = 0, mouseDeltaY = 0): void {
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.05);

    if (this.mode === "menu") {
      this.stepMenuInput(safeDt, input);
      return;
    }

    if (this.mode === "paused") {
      this.stepPauseInput(safeDt, input);
      return;
    }

    if (this.mode === "victory" || this.mode === "defeat") {
      this.stepEndInput(safeDt, input);
      return;
    }

    if (input.justPressed.pause) {
      this.setPaused(true);
      return;
    }

    if (this.frozen || this.debugPanelPaused) {
      return;
    }

    const inputGuarded = this.postResumeGuardFrames > 0;

    // Update toast timer in real time
    if (this.toast) {
      this.toast.remainingSec -= safeDt;
      if (this.toast.remainingSec <= 0) {
        this.toast = null;
      }
    }

    // Active cinematic slow-motion takedown sequence
    if (this.activeTakedown) {
      if (inputGuarded) {
        this.postResumeGuardFrames -= 1;
      }
      this.stepTakedown(safeDt);
      const scaledDt = safeDt * this.worldTimeScale;
      this.stepAgents(scaledDt);
      this.stepDynamicAcorns(scaledDt);
      this.stepTrashBins(scaledDt);
      this.stepProjectiles(scaledDt);
      this.updateContextualPrompt();
      return;
    }

    this.worldTimeScale = 1.0;
    this.elapsedSec += safeDt;

    this.stepCameraLook(safeDt, input, mouseDeltaX, mouseDeltaY);
    if (!inputGuarded) {
      this.stepWeaponSelection(input);
    }
    this.tryTriggerJump(safeDt, input, inputGuarded);
    this.stepPlayerActions(safeDt, input, inputGuarded);
    this.stepPlayerMovement(safeDt, input);
    this.stepReloadEconomy(safeDt, input);
    this.stepPickups();
    this.stepUmbrellas(safeDt);
    this.stepAgents(safeDt);
    this.stepProjectiles(safeDt);
    this.stepTrashBins(safeDt);
    this.stepDynamicAcorns(safeDt);
    this.updateVaultAndHeat();
    this.updateContextualPrompt();

    if (inputGuarded) {
      this.postResumeGuardFrames = Math.max(0, this.postResumeGuardFrames - 1);
    }
  }

  private stepMenuInput(dt: number, input: InputSnapshot): void {
    this.navRepeatCooldown = Math.max(0, this.navRepeatCooldown - dt);
    if (input.justPressed.up || input.justPressed.dpadUp) {
      this.setMenuSelectedIndex(
        (this.menuSelectedIndex + MENU_OPTIONS.length - 1) % MENU_OPTIONS.length,
      );
    } else if (input.justPressed.down || input.justPressed.dpadDown) {
      this.setMenuSelectedIndex((this.menuSelectedIndex + 1) % MENU_OPTIONS.length);
    }
    if (input.justPressed.confirm || input.justPressed.actionPrimary) {
      const opt = MENU_OPTIONS[this.menuSelectedIndex] ?? "start";
      this.activateMenuOption(opt);
    } else if (input.justPressed.cancel && !input.justPressed.pause) {
      this.activateMenuOption("launcher");
    }
  }

  private stepPauseInput(dt: number, input: InputSnapshot): void {
    this.navRepeatCooldown = Math.max(0, this.navRepeatCooldown - dt);
    if (input.justPressed.pause || (input.justPressed.cancel && !input.justPressed.confirm)) {
      this.setPaused(false);
      return;
    }
    if (input.justPressed.up || input.justPressed.dpadUp) {
      this.setPauseSelectedIndex(
        (this.pauseSelectedIndex + PAUSE_OPTIONS.length - 1) % PAUSE_OPTIONS.length,
      );
    } else if (input.justPressed.down || input.justPressed.dpadDown) {
      this.setPauseSelectedIndex((this.pauseSelectedIndex + 1) % PAUSE_OPTIONS.length);
    }
    if (input.justPressed.confirm || input.justPressed.actionPrimary) {
      const opt = PAUSE_OPTIONS[this.pauseSelectedIndex] ?? "resume";
      this.activatePauseOption(opt);
    }
  }

  private stepEndInput(dt: number, input: InputSnapshot): void {
    this.navRepeatCooldown = Math.max(0, this.navRepeatCooldown - dt);
    if (input.justPressed.up || input.justPressed.dpadUp) {
      this.setEndSelectedIndex(
        (this.endSelectedIndex + END_OPTIONS.length - 1) % END_OPTIONS.length,
      );
    } else if (input.justPressed.down || input.justPressed.dpadDown) {
      this.setEndSelectedIndex((this.endSelectedIndex + 1) % END_OPTIONS.length);
    }
    if (input.justPressed.confirm || input.justPressed.actionPrimary) {
      const opt = END_OPTIONS[this.endSelectedIndex] ?? "restart";
      this.activateEndOption(opt);
    } else if (input.justPressed.cancel && !input.justPressed.pause) {
      this.activateEndOption("launcher");
    }
  }

  private stepCameraLook(
    dt: number,
    input: InputSnapshot,
    mouseDeltaX: number,
    mouseDeltaY: number,
  ): void {
    const adsScale = this.player.adsActive ? 0.6 : 1.0;
    this.player.yaw = wrapAngle(
      this.player.yaw +
        input.aimX * GAMEPAD_AIM_YAW_SPEED * adsScale * dt +
        mouseDeltaX * MOUSE_LOOK_SENSITIVITY * adsScale,
    );
    this.player.pitch = clamp(
      this.player.pitch -
        input.aimY * GAMEPAD_AIM_PITCH_SPEED * adsScale * dt -
        mouseDeltaY * MOUSE_LOOK_SENSITIVITY * adsScale,
      MIN_PITCH,
      MAX_PITCH,
    );

    const wantsAds = input.held.triggerLeft;
    this.player.adsActive = wantsAds;
    const targetBlend = wantsAds ? 1 : 0;
    this.player.adsBlend += (targetBlend - this.player.adsBlend) * Math.min(1, dt * 14);
  }

  private cancelInProgressReload(): void {
    if (this.player.reloadingTimer > 0) {
      this.player.reloadingTimer = 0;
      this.player.reloadCircles = Math.min(MAX_RELOAD_CIRCLES, this.player.reloadCircles + 1.0);
    }
  }

  private stepWeaponSelection(input: InputSnapshot): void {
    const unlocked = this.player.unlockedWeapons;
    if (unlocked.length <= 1) {
      return;
    }

    let desired: WeaponId | null = null;
    if (input.justPressed.dpadUp) desired = "pistol";
    else if (input.justPressed.dpadRight) desired = "smg";
    else if (input.justPressed.dpadDown) desired = "shotgun";
    else if (input.justPressed.dpadLeft) desired = "rocket";

    if (desired && unlocked.includes(desired) && desired !== this.player.equippedWeapon) {
      this.cancelInProgressReload();
      this.player.equippedWeapon = desired;
      this.player.emptyAutoReloadTimer = 0;
      this.emit({ type: "ui-move" });
      return;
    }

    if (input.justPressed.bumperLeft || input.justPressed.bumperRight) {
      const idx = unlocked.indexOf(this.player.equippedWeapon);
      const stepDir = input.justPressed.bumperRight ? 1 : -1;
      const nextIdx = (idx + stepDir + unlocked.length) % unlocked.length;
      const nextWeapon = unlocked[nextIdx];
      if (nextWeapon && nextWeapon !== this.player.equippedWeapon) {
        this.cancelInProgressReload();
        this.player.equippedWeapon = nextWeapon;
        this.player.emptyAutoReloadTimer = 0;
        this.emit({ type: "ui-move" });
      }
    }
  }

  private stepPlayerActions(dt: number, input: InputSnapshot, inputGuarded: boolean): void {
    const p = this.player;
    p.fireCooldown = Math.max(0, p.fireCooldown - dt);
    p.recoilVisualTimer = Math.max(0, p.recoilVisualTimer - dt);
    p.muzzleFlashTimer = Math.max(0, p.muzzleFlashTimer - dt);
    p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    p.biteTimer = Math.max(0, p.biteTimer - dt);
    p.biteCooldown = Math.max(0, p.biteCooldown - dt);
    p.hitMarkerTimer = Math.max(0, p.hitMarkerTimer - dt);
    p.dashCooldown = Math.max(0, p.dashCooldown - dt);

    if (inputGuarded) {
      return;
    }

    // 1. Slow-Mo Takedown Finisher (Y / Q)
    if (input.justPressed.actionTertiary) {
      const takedownTarget = this.findTakedownTarget();
      if (takedownTarget) {
        this.startTakedown(takedownTarget);
        return;
      }
    }

    // 2. Bite / Disarm OR Manual Reload (X / R)
    if (input.justPressed.actionSecondary) {
      const biteTarget = this.findBiteTarget();
      if (biteTarget && p.biteCooldown <= 0) {
        this.performSquirrelBite(biteTarget);
      } else {
        this.tryStartReload();
      }
    }

    // 3. Dodge-Roll Dash (B / Backspace — never when Escape/Pause pressed)
    if (
      input.justPressed.cancel &&
      !input.justPressed.pause &&
      !input.held.pause &&
      p.dashCooldown <= 0
    ) {
      const forwardX = Math.sin(p.yaw);
      const forwardZ = Math.cos(p.yaw);
      const rightX = Math.cos(p.yaw);
      const rightZ = -Math.sin(p.yaw);
      let dx = rightX * input.moveX + forwardX * -input.moveY;
      let dz = rightZ * input.moveX + forwardZ * -input.moveY;
      const mag = Math.hypot(dx, dz);
      if (mag > 0.1) {
        dx /= mag;
        dz /= mag;
      } else {
        dx = forwardX;
        dz = forwardZ;
      }
      p.dashDirX = dx;
      p.dashDirZ = dz;
      p.dashTimer = DASH_DURATION_SEC;
      p.dashCooldown = DASH_COOLDOWN_SEC;
      p.invulnTimer = Math.max(p.invulnTimer, DASH_DURATION_SEC + 0.08);
      p.facingYaw = Math.atan2(dx, dz);
      this.emit({ type: "player-dash" });
    }

    // 4. Fire Gun (RT / LMB) — applies opposite-aim recoil propulsion!
    const spec = WEAPON_SPECS[p.equippedWeapon];
    const wantsFire = spec.automatic ? input.held.triggerRight : input.justPressed.triggerRight;
    if (wantsFire && p.fireCooldown <= 0 && p.reloadingTimer <= 0) {
      const currentAmmo = p.ammoByWeapon[p.equippedWeapon];
      if (currentAmmo > 0) {
        this.fireEquippedWeapon();
      } else {
        this.tryStartReload();
      }
    }
  }

  private fireEquippedWeapon(): void {
    const p = this.player;
    const spec = WEAPON_SPECS[p.equippedWeapon];
    p.ammoByWeapon[p.equippedWeapon] = Math.max(0, p.ammoByWeapon[p.equippedWeapon] - 1);
    p.fireCooldown = spec.fireIntervalSec;
    p.recoilVisualTimer = Math.max(0.18, spec.fireIntervalSec + 0.08);
    p.muzzleFlashTimer = spec.id === "smg" ? 0.06 : 0.11;
    p.facingYaw = p.yaw;

    const aim = this.getAimDirection();

    // --- Opposite-aim Recoil Propulsion (Section 2.1 exact equation) ---
    const isAirborne = !p.grounded;
    const recoilMag = spec.recoilImpulse;
    p.vx += -aim.x * recoilMag * (isAirborne ? 0.92 : 0.48);
    p.vz += -aim.z * recoilMag * (isAirborne ? 0.92 : 0.48);
    if (-aim.y > 0.15) {
      const liftScale = isAirborne ? spec.airLiftScale : 0.85;
      if (p.vy < 0) {
        p.vy *= 0.35;
      }
      p.vy += -aim.y * recoilMag * liftScale;
      if (p.vy > 0.4) {
        p.grounded = false;
      }
    } else {
      p.vy += -aim.y * recoilMag * 0.35;
    }

    p.vy = clamp(p.vy, MIN_VEL_Y, MAX_VEL_Y);
    const horizSpeed = Math.hypot(p.vx, p.vz);
    if (horizSpeed > MAX_VEL_XZ) {
      const scale = MAX_VEL_XZ / horizSpeed;
      p.vx *= scale;
      p.vz *= scale;
    }

    // Muzzle world origin
    const originX = p.x + aim.x * spec.muzzleForward;
    const originY = p.y + spec.muzzleUp + aim.y * 0.16;
    const originZ = p.z + aim.z * spec.muzzleForward;

    // Converge projectile / hitscan ray onto the exact 3D point under the center Acorn Crosshair
    // (keep pure downward aim during steep recoil-jetpack / rocket-jump shots!)
    const shotDir = this.resolveCrosshairShotDirection(originX, originY, originZ, spec.range, aim);

    // Alert nearby Men-in-Black Agents to gunfire
    this.alertAgentsNear(p.x, p.z, AGENT_HEARING_RADIUS);

    if (spec.projectile) {
      this.projectiles.push({
        id: this.nextProjectileId++,
        kind: "rocket",
        x: originX,
        y: originY,
        z: originZ,
        vx: shotDir.x * ROCKET_SPEED,
        vy: shotDir.y * ROCKET_SPEED,
        vz: shotDir.z * ROCKET_SPEED,
        ttl: 3.0,
        damage: spec.damage,
      });
      this.emit({
        type: "weapon-fired",
        weaponId: spec.id,
        originX,
        originY,
        originZ,
        dirX: shotDir.x,
        dirY: shotDir.y,
        dirZ: shotDir.z,
        hitX: originX + shotDir.x * 2,
        hitY: originY + shotDir.y * 2,
        hitZ: originZ + shotDir.z * 2,
        hitKind: "none",
      });
      return;
    }

    const spread = p.adsActive ? spec.adsSpread : spec.hipSpread;
    let repHitX = originX + shotDir.x * spec.range;
    let repHitY = originY + shotDir.y * spec.range;
    let repHitZ = originZ + shotDir.z * spec.range;
    let repHitKind: "none" | "world" | "agent" | "prop" = "none";

    for (let pellet = 0; pellet < spec.pellets; pellet += 1) {
      const sx = pellet === 0 && spec.pellets === 1 ? 0 : (this.nextRand() * 2 - 1) * spread;
      const sy = pellet === 0 && spec.pellets === 1 ? 0 : (this.nextRand() * 2 - 1) * spread;
      const sz = pellet === 0 && spec.pellets === 1 ? 0 : (this.nextRand() * 2 - 1) * spread;
      const rawDx = shotDir.x + sx;
      const rawDy = shotDir.y + sy;
      const rawDz = shotDir.z + sz;
      const len = Math.hypot(rawDx, rawDy, rawDz) || 1;
      const dx = rawDx / len;
      const dy = rawDy / len;
      const dz = rawDz / len;

      const res = this.traceHitscan(
        originX,
        originY,
        originZ,
        dx,
        dy,
        dz,
        spec.range,
        spec.damage,
        spec.headshotMultiplier,
      );
      if (pellet === 0) {
        repHitX = res.hitX;
        repHitY = res.hitY;
        repHitZ = res.hitZ;
        repHitKind = res.hitKind;
      }
    }

    this.emit({
      type: "weapon-fired",
      weaponId: spec.id,
      originX,
      originY,
      originZ,
      dirX: shotDir.x,
      dirY: shotDir.y,
      dirZ: shotDir.z,
      hitX: repHitX,
      hitY: repHitY,
      hitZ: repHitZ,
      hitKind: repHitKind,
    });
  }

  private resolveCrosshairShotDirection(
    originX: number,
    originY: number,
    originZ: number,
    range: number,
    rawAim: { readonly x: number; readonly y: number; readonly z: number },
  ): { readonly x: number; readonly y: number; readonly z: number } {
    const p = this.player;
    // During downward recoil-jetpack / rocket-jump shots, fire along raw downward aim directly
    if (p.jetpackInvertBlend >= 0.25 || -rawAim.y > 0.5) {
      return rawAim;
    }

    const view = computeThirdPersonCamera(p, WORLD_SOLIDS);
    const rawCdx = view.targetX - view.camX;
    const rawCdy = view.targetY - view.camY;
    const rawCdz = view.targetZ - view.camZ;
    const cLen = Math.hypot(rawCdx, rawCdy, rawCdz) || 1;
    const cdx = rawCdx / cLen;
    const cdy = rawCdy / cLen;
    const cdz = rawCdz / cLen;

    // Start the reticle pick ray just in front of the squirrel plane so geometry behind the player is ignored
    const playerProj =
      (p.x - view.camX) * cdx + (p.y + 0.24 - view.camY) * cdy + (p.z - view.camZ) * cdz;
    const startT = Math.max(0.25, playerProj + 0.15);
    const rx = view.camX + cdx * startT;
    const ry = view.camY + cdy * startT;
    const rz = view.camZ + cdz * startT;

    let bestT = range;

    // Ground plane y = 0
    if (cdy < -1e-5 && ry > 0) {
      const tGround = -ry / cdy;
      if (tGround > 0 && tGround < bestT) {
        bestT = tGround;
      }
    }

    // World solids
    const solidT = raycastWorldSolids(rx, ry, rz, cdx, cdy, cdz, bestT, WORLD_SOLIDS);
    if (solidT !== null && solidT < bestT) {
      bestT = solidT;
    }

    // Propane tanks
    for (const tank of this.propaneTanks) {
      if (tank.exploded) continue;
      const t = rayIntersectAabb(
        rx,
        ry,
        rz,
        cdx,
        cdy,
        cdz,
        tank.x - 0.42,
        tank.x + 0.42,
        tank.y,
        tank.y + 0.95,
        tank.z - 0.42,
        tank.z + 0.42,
        bestT,
      );
      if (t !== null && t < bestT) {
        bestT = t;
      }
    }

    // Trash bins
    for (const bin of this.trashBins) {
      const t = rayIntersectAabb(
        rx,
        ry,
        rz,
        cdx,
        cdy,
        cdz,
        bin.x - 0.48,
        bin.x + 0.48,
        bin.y,
        bin.y + 1.05,
        bin.z - 0.48,
        bin.z + 0.48,
        bestT,
      );
      if (t !== null && t < bestT) {
        bestT = t;
      }
    }

    // Men-in-Black Agents
    for (const agent of this.agents) {
      if (agent.state === "defeated" || agent.state === "ragdoll_launched") continue;
      const t = rayIntersectAabb(
        rx,
        ry,
        rz,
        cdx,
        cdy,
        cdz,
        agent.x - AGENT_RADIUS,
        agent.x + AGENT_RADIUS,
        agent.y,
        agent.y + AGENT_HEIGHT,
        agent.z - AGENT_RADIUS,
        agent.z + AGENT_RADIUS,
        bestT,
      );
      if (t !== null && t < bestT) {
        bestT = t;
      }
    }

    const aimX = rx + cdx * bestT;
    const aimY = ry + cdy * bestT;
    const aimZ = rz + cdz * bestT;
    const mx = aimX - originX;
    const my = aimY - originY;
    const mz = aimZ - originZ;
    const mLen = Math.hypot(mx, my, mz);
    if (mLen > 0.15) {
      const ndx = mx / mLen;
      const ndy = my / mLen;
      const ndz = mz / mLen;
      if (ndx * cdx + ndy * cdy + ndz * cdz > 0.2) {
        return { x: ndx, y: ndy, z: ndz };
      }
    }
    return { x: cdx, y: cdy, z: cdz };
  }

  hasLineOfSight(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1e-4) {
      return true;
    }
    const hitT = raycastWorldSolids(ax, ay, az, dx / dist, dy / dist, dz / dist, dist - 0.05);
    return hitT === null;
  }

  private traceHitscan(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    range: number,
    damage: number,
    headshotMultiplier: number,
  ): {
    readonly hitX: number;
    readonly hitY: number;
    readonly hitZ: number;
    readonly hitKind: "none" | "world" | "agent" | "prop";
  } {
    let bestT = range;
    let hitKind: "none" | "world" | "agent" | "prop" = "none";
    let hitAgent: AgentEntity | null = null;
    let hitPropane: PropaneTankEntity | null = null;
    let hitBin: TrashBinEntity | null = null;

    // Ground plane y = 0
    if (dy < -1e-5 && oy > 0) {
      const tGround = -oy / dy;
      if (tGround > 0 && tGround < bestT) {
        bestT = tGround;
        hitKind = "world";
      }
    }

    // World solids
    for (const s of WORLD_SOLIDS) {
      const t = rayIntersectAabb(
        ox,
        oy,
        oz,
        dx,
        dy,
        dz,
        s.minX,
        s.maxX,
        s.minY,
        s.maxY,
        s.minZ,
        s.maxZ,
        bestT,
      );
      if (t !== null && t < bestT) {
        bestT = t;
        hitKind = "world";
      }
    }

    // Propane tanks
    for (const tank of this.propaneTanks) {
      if (tank.exploded) continue;
      const t = rayIntersectAabb(
        ox,
        oy,
        oz,
        dx,
        dy,
        dz,
        tank.x - 0.42,
        tank.x + 0.42,
        tank.y,
        tank.y + 0.95,
        tank.z - 0.42,
        tank.z + 0.42,
        bestT,
      );
      if (t !== null && t < bestT) {
        bestT = t;
        hitKind = "prop";
        hitPropane = tank;
        hitAgent = null;
        hitBin = null;
      }
    }

    // Trash bins
    for (const bin of this.trashBins) {
      const t = rayIntersectAabb(
        ox,
        oy,
        oz,
        dx,
        dy,
        dz,
        bin.x - 0.48,
        bin.x + 0.48,
        bin.y,
        bin.y + 1.05,
        bin.z - 0.48,
        bin.z + 0.48,
        bestT,
      );
      if (t !== null && t < bestT) {
        bestT = t;
        hitKind = "prop";
        hitBin = bin;
        hitPropane = null;
        hitAgent = null;
      }
    }

    // Men-in-Black Agents
    for (const agent of this.agents) {
      if (agent.state === "defeated" || agent.state === "ragdoll_launched") continue;
      const t = rayIntersectAabb(
        ox,
        oy,
        oz,
        dx,
        dy,
        dz,
        agent.x - AGENT_RADIUS,
        agent.x + AGENT_RADIUS,
        agent.y,
        agent.y + AGENT_HEIGHT,
        agent.z - AGENT_RADIUS,
        agent.z + AGENT_RADIUS,
        bestT,
      );
      if (t !== null && t < bestT) {
        bestT = t;
        hitKind = "agent";
        hitAgent = agent;
        hitPropane = null;
        hitBin = null;
      }
    }

    const hitX = ox + dx * bestT;
    const hitY = oy + dy * bestT;
    const hitZ = oz + dz * bestT;

    if (hitAgent) {
      const isHeadshot = hitY >= hitAgent.y + AGENT_HEAD_MIN_Y;
      const dealt = Math.round(damage * (isHeadshot ? headshotMultiplier : 1));
      this.damageAgent(hitAgent, dealt, isHeadshot, dx, dz, isHeadshot || dealt >= 50);
    } else if (hitPropane) {
      this.detonatePropane(hitPropane);
    } else if (hitBin) {
      this.blastTrashBin(hitBin, dx, dz, 8.5);
    }

    return { hitX, hitY, hitZ, hitKind };
  }

  private damageAgent(
    agent: AgentEntity,
    amount: number,
    crit: boolean,
    dirX: number,
    dirZ: number,
    forceStagger: boolean,
  ): void {
    if (agent.state === "defeated" || agent.state === "ragdoll_launched") {
      return;
    }
    agent.hp = Math.max(0, agent.hp - amount);
    agent.hitFlashTimer = 0.16;
    this.player.hitMarkerTimer = 0.18;
    this.player.hitMarkerCrit = crit;

    if (agent.hp <= 0) {
      this.launchAgentRagdoll(agent, dirX * 9.5, 6.2, dirZ * 9.5, 4);
      this.emit({
        type: "agent-hit",
        agentId: agent.id,
        crit,
        staggered: false,
        x: agent.x,
        y: agent.y + 1.2,
        z: agent.z,
      });
      return;
    }

    const becameStaggered = forceStagger && agent.state !== "staggered";
    if (forceStagger) {
      agent.state = "staggered";
      agent.staggerTimer = AGENT_STAGGER_DURATION_SEC;
      agent.telegraphProgress = 0;
    } else if (agent.state === "patrol") {
      agent.state = "alert";
      agent.stateTimer = AGENT_ALERT_DURATION_SEC;
      agent.alertOriginX = this.player.x;
      agent.alertOriginZ = this.player.z;
      this.emit({ type: "agent-alert", agentId: agent.id, isBoss: agent.isBoss });
    }

    this.emit({
      type: "agent-hit",
      agentId: agent.id,
      crit,
      staggered: becameStaggered,
      x: agent.x,
      y: agent.y + 1.2,
      z: agent.z,
    });
  }

  private launchAgentRagdoll(
    agent: AgentEntity,
    vx: number,
    vy: number,
    vz: number,
    acornDropCount: number,
  ): void {
    if (agent.state === "defeated" || agent.state === "ragdoll_launched") {
      return;
    }
    agent.hp = 0;
    agent.state = "ragdoll_launched";
    agent.stateTimer = 1.45;
    agent.vx = vx;
    agent.vy = vy;
    agent.vz = vz;
    agent.ragdollSpinX = 7.5;
    agent.ragdollSpinZ = 5.2;
    this.agentsDefeated += 1;
    this.score += agent.isBoss ? 500 : 150;

    this.unlockWeaponIfNew(agent.weaponId);
    this.spawnAcornShower(agent.x, agent.y + 1.0, agent.z, acornDropCount);

    if (agent.isBoss && !this.vaultUnlocked) {
      this.vaultUnlocked = true;
      this.emit({ type: "vault-unlocked" });
      this.showToast("AGENT VANCE DEFEATED — VAULT UNLOCKED!", "gold", 3.5);
    }
  }

  private unlockWeaponIfNew(weaponId: WeaponId): boolean {
    if (this.player.unlockedWeapons.includes(weaponId)) {
      return false;
    }
    this.cancelInProgressReload();
    this.player.unlockedWeapons.push(weaponId);
    this.player.unlockedWeapons.sort((a, b) => WEAPON_ORDER.indexOf(a) - WEAPON_ORDER.indexOf(b));
    this.player.ammoByWeapon[weaponId] = WEAPON_SPECS[weaponId].magSize;
    this.player.equippedWeapon = weaponId;
    const spec = WEAPON_SPECS[weaponId];
    this.emit({ type: "weapon-unlock", weaponId, name: spec.name });
    this.showToast(`NEW WEAPON: ${spec.name.toUpperCase()}!`, "gold", 2.8);
    return true;
  }

  private findBiteTarget(): AgentEntity | null {
    let best: AgentEntity | null = null;
    let bestDist = BITE_RANGE;
    for (const agent of this.agents) {
      if (agent.state === "defeated" || agent.state === "ragdoll_launched") continue;
      const dist = Math.hypot(agent.x - this.player.x, agent.z - this.player.z);
      const dy = Math.abs(agent.y - this.player.y);
      if (
        dist <= bestDist &&
        dy <= 1.8 &&
        this.hasLineOfSight(
          this.player.x,
          this.player.y + 0.3,
          this.player.z,
          agent.x,
          agent.y + 0.9,
          agent.z,
        )
      ) {
        bestDist = dist;
        best = agent;
      }
    }
    return best;
  }

  private findTakedownTarget(): AgentEntity | null {
    let best: AgentEntity | null = null;
    let bestDist = Infinity;
    for (const agent of this.agents) {
      if (agent.state === "defeated" || agent.state === "ragdoll_launched") continue;
      const dist = Math.hypot(agent.x - this.player.x, agent.z - this.player.z);
      const dy = Math.abs(agent.y - this.player.y);
      if (dy > 2.2) continue;
      const eligible =
        (agent.state === "staggered" && dist <= TAKEDOWN_STAGGERED_RANGE) ||
        ((agent.state === "patrol" || agent.state === "alert") && dist <= TAKEDOWN_STEALTH_RANGE) ||
        (agent.hp <= agent.maxHp * 0.35 && dist <= TAKEDOWN_STAGGERED_RANGE);
      if (
        eligible &&
        dist < bestDist &&
        this.hasLineOfSight(
          this.player.x,
          this.player.y + 0.3,
          this.player.z,
          agent.x,
          agent.y + 1.0,
          agent.z,
        )
      ) {
        bestDist = dist;
        best = agent;
      }
    }
    return best;
  }

  private performSquirrelBite(agent: AgentEntity): void {
    const p = this.player;
    p.biteTimer = BITE_DURATION_SEC;
    p.biteCooldown = BITE_COOLDOWN_SEC;
    const dx = agent.x - p.x;
    const dz = agent.z - p.z;
    const len = Math.hypot(dx, dz) || 1;
    p.facingYaw = Math.atan2(dx, dz);
    p.vx = (dx / len) * 6.5;
    p.vz = (dz / len) * 6.5;

    const disarmed = agent.disarmedTimer <= 0;
    agent.disarmedTimer = BITE_DISARM_SEC;
    const unlockedNew = this.unlockWeaponIfNew(agent.weaponId);
    this.damageAgent(agent, BITE_DAMAGE, false, dx / len, dz / len, true);
    this.emit({ type: "squirrel-bite", agentId: agent.id, disarmed });
    if (agent.hp > 0 && !unlockedNew) {
      this.showToast("CHOMP! AGENT DISARMED — PRESS TAKEDOWN!", "action", 2.0);
    }
  }

  private startTakedown(agent: AgentEntity): void {
    const dx = agent.x - this.player.x;
    const dz = agent.z - this.player.z;
    const angleToAgent = Math.atan2(dx, dz);
    this.player.facingYaw = angleToAgent;
    this.player.yaw = angleToAgent;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.vz = 0;
    this.player.invulnTimer = TAKEDOWN_DURATION_SEC + 0.35;

    agent.yaw = wrapAngle(angleToAgent + Math.PI);
    agent.state = "staggered";
    agent.staggerTimer = TAKEDOWN_DURATION_SEC + 0.5;
    agent.telegraphProgress = 0;

    this.activeTakedown = {
      agentId: agent.id,
      elapsed: 0,
      duration: TAKEDOWN_DURATION_SEC,
      impactTriggered: false,
      startX: this.player.x,
      startY: this.player.y,
      startZ: this.player.z,
      targetX: agent.x,
      targetY: agent.y,
      targetZ: agent.z,
      cameraYaw: wrapAngle(angleToAgent + 1.12),
      weaponId: this.player.equippedWeapon,
    };
    this.emit({ type: "takedown-start", agentId: agent.id });
  }

  private stepTakedown(dt: number): void {
    const td = this.activeTakedown;
    if (!td) return;
    td.elapsed += dt;

    if (td.elapsed >= TAKEDOWN_SLOWMO_START_SEC && td.elapsed <= TAKEDOWN_SLOWMO_END_SEC) {
      this.worldTimeScale = TAKEDOWN_TIME_SCALE;
    } else {
      this.worldTimeScale = 1.0;
    }

    const agent = this.agents.find((a) => a.id === td.agentId);
    if (!td.impactTriggered) {
      const leapT = clamp(td.elapsed / 0.42, 0, 1);
      const ease = 1 - (1 - leapT) * (1 - leapT);
      const perchX = td.targetX - Math.sin(this.player.facingYaw) * 0.42;
      const perchY = td.targetY + 1.18;
      const perchZ = td.targetZ - Math.cos(this.player.facingYaw) * 0.42;
      this.player.x = clamp(
        td.startX + (perchX - td.startX) * ease,
        -ARENA_PLAY_LIMIT,
        ARENA_PLAY_LIMIT,
      );
      this.player.y = Math.max(
        0,
        td.startY + (perchY - td.startY) * ease + Math.sin(leapT * Math.PI) * 0.55,
      );
      this.player.z = clamp(
        td.startZ + (perchZ - td.startZ) * ease,
        -ARENA_PLAY_LIMIT,
        ARENA_PLAY_LIMIT,
      );
      this.resolvePlayerOutOfSolids();
      this.player.grounded = false;
    }

    if (!td.impactTriggered && td.elapsed >= TAKEDOWN_IMPACT_TIME_SEC) {
      td.impactTriggered = true;
      this.player.muzzleFlashTimer = 0.16;
      this.player.recoilVisualTimer = 0.28;
      this.takedownCount += 1;
      this.score += TAKEDOWN_BONUS_SCORE;

      // Instant takedown rewards: +1.5 Reload Circles, full mag, +1 HP
      this.player.reloadCircles = Math.min(
        MAX_RELOAD_CIRCLES,
        this.player.reloadCircles + TAKEDOWN_RELOAD_BONUS,
      );
      const spec = WEAPON_SPECS[this.player.equippedWeapon];
      this.player.ammoByWeapon[this.player.equippedWeapon] = spec.magSize;
      this.player.reloadingTimer = 0;
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 1);

      const dirX = Math.sin(this.player.facingYaw);
      const dirZ = Math.cos(this.player.facingYaw);
      const vaultWasLocked = !this.vaultUnlocked;
      const weaponsBefore = this.player.unlockedWeapons.length;
      if (agent) {
        this.launchAgentRagdoll(agent, dirX * 12.5, 7.6, dirZ * 12.5, TAKEDOWN_ACORN_SHOWER);
      }
      const unlockedVault = vaultWasLocked && this.vaultUnlocked;
      const unlockedWeapon = this.player.unlockedWeapons.length > weaponsBefore;

      // Backflip dismount off the Agent
      this.player.vx = -dirX * 5.2;
      this.player.vy = 5.4;
      this.player.vz = -dirZ * 5.2;
      this.emit({
        type: "takedown-impact",
        agentId: td.agentId,
        x: td.targetX,
        y: td.targetY + 1.2,
        z: td.targetZ,
        weaponId: td.weaponId,
      });
      if (unlockedVault) {
        this.showToast("BOSS TAKEDOWN! AGENT VANCE DEFEATED — VAULT UNLOCKED!", "gold", 3.5);
      } else if (!unlockedWeapon) {
        this.showToast("TAKEDOWN! +300 • FULL MAG & +1 HEART", "gold", 2.4);
      }
    }

    if (td.impactTriggered) {
      this.player.vy = clamp(
        this.player.vy - GRAVITY * dt * this.worldTimeScale,
        MIN_VEL_Y,
        MAX_VEL_Y,
      );
      this.integratePlayerPosition(dt * this.worldTimeScale);
    }

    if (td.elapsed >= td.duration) {
      this.resolvePlayerOutOfSolids();
      this.activeTakedown = null;
      this.worldTimeScale = 1.0;
    }
  }

  private resolvePlayerOutOfSolids(): void {
    const p = this.player;
    for (const s of WORLD_SOLIDS) {
      if (p.y + PLAYER_HEIGHT <= s.minY + 0.04 || p.y >= s.maxY - 0.04) {
        continue;
      }
      this.pushCircleOutOfSolid(p, PLAYER_RADIUS, s);
    }
  }

  private tryTriggerJump(dt: number, input: InputSnapshot, inputGuarded: boolean): void {
    const p = this.player;
    if (p.grounded) {
      p.coyoteTimer = COYOTE_TIME_SEC;
    } else {
      p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);
    }

    if (input.justPressed.actionPrimary && !inputGuarded) {
      p.jumpBufferTimer = JUMP_BUFFER_SEC;
    } else {
      p.jumpBufferTimer = Math.max(0, p.jumpBufferTimer - dt);
    }

    if (p.jumpBufferTimer > 0 && p.coyoteTimer > 0) {
      p.vy = Math.max(p.vy, JUMP_VY);
      p.grounded = false;
      p.coyoteTimer = 0;
      p.jumpBufferTimer = 0;
      this.emit({ type: "player-jump" });
    }
  }

  private stepPlayerMovement(dt: number, input: InputSnapshot): void {
    const p = this.player;

    // Horizontal movement (camera-relative)
    if (p.dashTimer > 0) {
      p.dashTimer = Math.max(0, p.dashTimer - dt);
      p.vx = p.dashDirX * DASH_SPEED;
      p.vz = p.dashDirZ * DASH_SPEED;
    } else {
      const forwardX = Math.sin(p.yaw);
      const forwardZ = Math.cos(p.yaw);
      const rightX = Math.cos(p.yaw);
      const rightZ = -Math.sin(p.yaw);
      const rawX = rightX * input.moveX + forwardX * -input.moveY;
      const rawZ = rightZ * input.moveX + forwardZ * -input.moveY;
      const inputMag = Math.min(1, Math.hypot(rawX, rawZ));
      const normX = inputMag > 0.01 ? rawX / Math.hypot(rawX, rawZ) : 0;
      const normZ = inputMag > 0.01 ? rawZ / Math.hypot(rawX, rawZ) : 0;
      const maxSpeed = p.adsActive ? ADS_WALK_SPEED : WALK_SPEED;
      const desiredVx = normX * maxSpeed * inputMag;
      const desiredVz = normZ * maxSpeed * inputMag;

      if (p.grounded) {
        const accel = inputMag > 0.01 ? 26.0 : 18.0;
        const alpha = Math.min(1, accel * dt);
        p.vx += (desiredVx - p.vx) * alpha;
        p.vz += (desiredVz - p.vz) * alpha;
      } else {
        // Air steering without cancelling recoil momentum
        p.vx += normX * inputMag * AIR_CONTROL_ACCEL * dt;
        p.vz += normZ * inputMag * AIR_CONTROL_ACCEL * dt;
        const airDrag = Math.max(0, 1 - 0.55 * dt);
        p.vx *= airDrag;
        p.vz *= airDrag;
      }

      if (p.adsActive || p.recoilVisualTimer > 0) {
        p.facingYaw = lerpAngle(p.facingYaw, p.yaw, Math.min(1, dt * 18));
      } else if (inputMag > 0.1) {
        const moveYaw = Math.atan2(normX, normZ);
        p.facingYaw = lerpAngle(p.facingYaw, moveYaw, Math.min(1, dt * 12));
      }

      if (p.grounded && inputMag > 0.08) {
        p.scurryPhase += dt * (p.adsActive ? 10 : 18) * inputMag;
      }
    }

    // Clamp horizontal speed
    const hSpeed = Math.hypot(p.vx, p.vz);
    if (hSpeed > MAX_VEL_XZ) {
      const s = MAX_VEL_XZ / hSpeed;
      p.vx *= s;
      p.vz *= s;
    }

    // Gravity
    p.vy = clamp(p.vy - GRAVITY * dt, MIN_VEL_Y, MAX_VEL_Y);

    // Integrate & resolve world collisions
    this.integratePlayerPosition(dt);

    // Inverted jetpack pose blend when airborne and firing downward
    const aimY = Math.sin(p.pitch);
    const invertedNow = !p.grounded && p.recoilVisualTimer > 0 && -aimY > 0.35;
    const targetInvert = invertedNow ? 1 : 0;
    p.jetpackInvertBlend +=
      (targetInvert - p.jetpackInvertBlend) * Math.min(1, dt * (invertedNow ? 16 : 8));
  }

  private integratePlayerPosition(dt: number): void {
    const p = this.player;
    const prevY = p.y;

    // Move horizontally & push out of blocking solids (with small step-up onto porches/steps)
    p.x = clamp(p.x + p.vx * dt, -ARENA_PLAY_LIMIT, ARENA_PLAY_LIMIT);
    p.z = clamp(p.z + p.vz * dt, -ARENA_PLAY_LIMIT, ARENA_PLAY_LIMIT);

    for (const s of WORLD_SOLIDS) {
      // Only block horizontally if player vertical span overlaps the solid
      if (p.y + PLAYER_HEIGHT <= s.minY + 0.04 || p.y >= s.maxY - 0.04) {
        continue;
      }
      // Allow smooth step-up onto low steps/porches <= 0.56 m above feet when grounded
      if (p.grounded && s.maxY - p.y <= 0.56) {
        if (
          p.x + PLAYER_RADIUS > s.minX &&
          p.x - PLAYER_RADIUS < s.maxX &&
          p.z + PLAYER_RADIUS > s.minZ &&
          p.z - PLAYER_RADIUS < s.maxZ
        ) {
          p.y = s.maxY;
          continue;
        }
      }
      this.pushCircleOutOfSolid(p, PLAYER_RADIUS, s);
    }

    // Move vertically
    p.y += p.vy * dt;

    // Ceiling bump check
    if (p.vy > 0) {
      for (const s of WORLD_SOLIDS) {
        if (
          p.x + PLAYER_RADIUS > s.minX &&
          p.x - PLAYER_RADIUS < s.maxX &&
          p.z + PLAYER_RADIUS > s.minZ &&
          p.z - PLAYER_RADIUS < s.maxZ
        ) {
          if (prevY + PLAYER_HEIGHT <= s.minY + 0.08 && p.y + PLAYER_HEIGHT >= s.minY) {
            p.y = s.minY - PLAYER_HEIGHT;
            p.vy = 0;
          }
        }
      }
    }

    // Floor / roof support landing check
    const supportY = this.findSupportY(p.x, p.z, Math.max(prevY, p.y) + 0.1);
    if (p.y <= supportY + 0.02 && p.vy <= 0) {
      p.y = supportY;
      p.vy = 0;
      p.grounded = true;
    } else {
      p.grounded = false;
    }
  }

  private pushCircleOutOfSolid(
    body: { x: number; z: number; vx: number; vz: number },
    radius: number,
    s: WorldSolid,
  ): void {
    const closestX = clamp(body.x, s.minX, s.maxX);
    const closestZ = clamp(body.z, s.minZ, s.maxZ);
    const dx = body.x - closestX;
    const dz = body.z - closestZ;
    const distSq = dx * dx + dz * dz;
    if (distSq >= radius * radius) {
      return;
    }
    if (distSq > 1e-8) {
      const dist = Math.sqrt(distSq);
      const overlap = radius - dist;
      const nx = dx / dist;
      const nz = dz / dist;
      body.x += nx * overlap;
      body.z += nz * overlap;
      const vn = body.vx * nx + body.vz * nz;
      if (vn < 0) {
        body.vx -= vn * nx;
        body.vz -= vn * nz;
      }
    } else {
      // Center inside box: push out along nearest face
      const dLeft = Math.abs(body.x - s.minX);
      const dRight = Math.abs(s.maxX - body.x);
      const dBack = Math.abs(body.z - s.minZ);
      const dFront = Math.abs(s.maxZ - body.z);
      const minD = Math.min(dLeft, dRight, dBack, dFront);
      if (minD === dLeft) {
        body.x = s.minX - radius;
        if (body.vx > 0) body.vx = 0;
      } else if (minD === dRight) {
        body.x = s.maxX + radius;
        if (body.vx < 0) body.vx = 0;
      } else if (minD === dBack) {
        body.z = s.minZ - radius;
        if (body.vz > 0) body.vz = 0;
      } else {
        body.z = s.maxZ + radius;
        if (body.vz < 0) body.vz = 0;
      }
    }
  }

  findSupportY(x: number, z: number, maxFootY: number): number {
    let support = 0;
    for (const s of WORLD_SOLIDS) {
      if (
        x + PLAYER_RADIUS > s.minX &&
        x - PLAYER_RADIUS < s.maxX &&
        z + PLAYER_RADIUS > s.minZ &&
        z - PLAYER_RADIUS < s.maxZ
      ) {
        if (s.maxY <= maxFootY + 0.08 && s.maxY > support) {
          support = s.maxY;
        }
      }
    }
    return support;
  }

  private tryStartReload(): boolean {
    const p = this.player;
    const spec = WEAPON_SPECS[p.equippedWeapon];
    if (p.reloadingTimer > 0) return false;
    if (p.ammoByWeapon[p.equippedWeapon] >= spec.magSize) return false;
    if (p.reloadCircles < 1.0) return false;

    p.reloadCircles = Math.max(0, p.reloadCircles - 1.0);
    p.reloadingTimer = RELOAD_DURATION_SEC;
    p.emptyAutoReloadTimer = 0;
    this.emit({ type: "reload-start", weaponId: p.equippedWeapon });
    return true;
  }

  private stepReloadEconomy(dt: number, input: InputSnapshot): void {
    const p = this.player;

    // Grounded recharge of Golden Reload Circles (paused mid-air!)
    if (p.grounded && p.reloadCircles < MAX_RELOAD_CIRCLES) {
      p.reloadCircles = Math.min(
        MAX_RELOAD_CIRCLES,
        p.reloadCircles + RELOAD_RECHARGE_PER_SEC * dt,
      );
    }

    // Active reload timer
    if (p.reloadingTimer > 0) {
      p.reloadingTimer = Math.max(0, p.reloadingTimer - dt);
      if (p.reloadingTimer === 0) {
        const spec = WEAPON_SPECS[p.equippedWeapon];
        p.ammoByWeapon[p.equippedWeapon] = spec.magSize;
        this.emit({ type: "reload-complete", weaponId: p.equippedWeapon });
      }
      return;
    }

    // Auto-reload after brief grace delay when mag is empty
    const currentAmmo = p.ammoByWeapon[p.equippedWeapon];
    if (currentAmmo <= 0) {
      if (input.held.triggerRight || p.emptyAutoReloadTimer >= EMPTY_AUTO_RELOAD_DELAY_SEC) {
        this.tryStartReload();
      } else {
        p.emptyAutoReloadTimer += dt;
      }
    } else {
      p.emptyAutoReloadTimer = 0;
    }
  }

  private stepPickups(): void {
    const p = this.player;
    const py = p.y + PLAYER_HEIGHT * 0.5;

    // Golden Acorns
    for (const g of this.goldenAcorns) {
      if (g.collected) continue;
      if (g.vaultProtected && !this.vaultUnlocked) continue;
      const dist = Math.hypot(g.x - p.x, g.y - py, g.z - p.z);
      if (dist <= ACORN_PICKUP_RADIUS + 0.2) {
        this.awardGoldenAcorn(g);
      }
    }

    // Floating & dropped Brown Acorns
    for (const b of this.brownAcorns) {
      if (b.collected) continue;
      const dist = Math.hypot(b.x - p.x, b.y - py, b.z - p.z);
      if (dist <= ACORN_PICKUP_RADIUS) {
        b.collected = true;
        this.brownAcornCount += 1;
        this.acornsSinceHeal += 1;
        this.score += 25;
        p.reloadCircles = Math.min(MAX_RELOAD_CIRCLES, p.reloadCircles + ACORN_RELOAD_BONUS);
        if (this.acornsSinceHeal >= ACORNS_PER_HEAL) {
          this.acornsSinceHeal = 0;
          if (p.hp < p.maxHp) {
            p.hp += 1;
            this.showToast("15 ACORNS! +1 HEART RESTORED", "gold", 2.0);
          }
        }
        this.emit({ type: "acorn-pickup", golden: false, x: b.x, y: b.y, z: b.z });
      }
    }

    // Weapon Pickups
    for (const w of this.weaponPickups) {
      if (w.collected) continue;
      const dist = Math.hypot(w.x - p.x, w.y + 0.4 - py, w.z - p.z);
      if (dist <= WEAPON_PICKUP_RADIUS) {
        w.collected = true;
        if (!this.unlockWeaponIfNew(w.weaponId)) {
          p.ammoByWeapon[w.weaponId] = WEAPON_SPECS[w.weaponId].magSize;
        }
      }
    }
  }

  private awardGoldenAcorn(acorn: GoldenAcornEntity): void {
    if (acorn.collected) return;
    acorn.collected = true;
    this.goldenAcornCount += 1;
    this.score += 350;
    this.player.reloadCircles = MAX_RELOAD_CIRCLES;
    this.emit({
      type: "acorn-pickup",
      golden: true,
      x: acorn.x,
      y: acorn.y,
      z: acorn.z,
      name: acorn.name,
    });

    if (this.goldenAcornCount >= this.goldenAcorns.length) {
      this.rankSummary = computeHeistRank(this.score, this.elapsedSec, this.takedownCount);
      this.mode = "victory";
      this.endSelectedIndex = 0;
      this.emit({ type: "victory", rank: this.rankSummary.rank, score: this.rankSummary.score });
      return;
    }

    this.showToast(
      `GOLDEN ACORN ${String(this.goldenAcornCount)}/${String(this.goldenAcorns.length)}: ${acorn.name.toUpperCase()}!`,
      "gold",
      3.0,
    );
  }

  private stepUmbrellas(dt: number): void {
    const p = this.player;
    for (const u of this.umbrellas) {
      u.squashTimer = Math.max(0, u.squashTimer - dt);
      const horiz = Math.hypot(p.x - u.x, p.z - u.z);
      if (horiz <= u.radius && p.y >= u.canopyY - 0.5 && p.y <= u.canopyY + 0.55 && p.vy <= 1.5) {
        p.y = u.canopyY + 0.1;
        p.vy = UMBRELLA_BOUNCE_VY;
        p.grounded = false;
        u.squashTimer = 0.28;
        this.emit({ type: "umbrella-bounce", umbrellaId: u.id, x: u.x, y: u.canopyY, z: u.z });
      }
    }
  }

  private alertAgentsNear(x: number, z: number, radius: number): void {
    for (const a of this.agents) {
      if (a.state !== "patrol") continue;
      if (Math.hypot(a.x - x, a.z - z) <= radius) {
        a.state = "alert";
        a.stateTimer = AGENT_ALERT_DURATION_SEC;
        a.alertOriginX = x;
        a.alertOriginZ = z;
        this.emit({ type: "agent-alert", agentId: a.id, isBoss: a.isBoss });
      }
    }
  }

  private stepAgents(dt: number): void {
    const p = this.player;
    for (const a of this.agents) {
      a.hitFlashTimer = Math.max(0, a.hitFlashTimer - dt);
      a.disarmedTimer = Math.max(0, a.disarmedTimer - dt);
      a.fireCooldown = Math.max(0, a.fireCooldown - dt);

      if (a.state === "defeated") {
        continue;
      }

      if (a.state === "ragdoll_launched") {
        const prevY = a.y;
        a.stateTimer -= dt;
        a.vy -= GRAVITY * dt;
        a.x = clamp(a.x + a.vx * dt, -ARENA_PLAY_LIMIT, ARENA_PLAY_LIMIT);
        a.z = clamp(a.z + a.vz * dt, -ARENA_PLAY_LIMIT, ARENA_PLAY_LIMIT);
        for (const s of WORLD_SOLIDS) {
          if (a.y + 0.9 <= s.minY + 0.05 || a.y >= s.maxY - 0.05) continue;
          this.pushCircleOutOfSolid(a, AGENT_RADIUS, s);
        }
        a.y += a.vy * dt;
        const floorY = this.findSupportY(a.x, a.z, Math.max(prevY, a.y) + 0.25);
        if (a.y <= floorY) {
          a.y = floorY;
          a.vy = -a.vy * 0.28;
          a.vx *= 0.65;
          a.vz *= 0.65;
          a.ragdollSpinX *= 0.5;
          a.ragdollSpinZ *= 0.5;
        }
        if (a.stateTimer <= 0) {
          a.state = "defeated";
          a.vx = 0;
          a.vy = 0;
          a.vz = 0;
          a.y = Math.max(floorY, a.y);
        }
        continue;
      }

      if (a.state === "staggered") {
        a.staggerTimer -= dt;
        if (a.staggerTimer <= 0) {
          a.state = "chase";
        }
        continue;
      }

      const dxToPlayer = p.x - a.x;
      const dzToPlayer = p.z - a.z;
      const distToPlayer = Math.hypot(dxToPlayer, dzToPlayer);
      const dyToPlayer = Math.abs(p.y - a.y);

      if (a.state === "patrol") {
        // Patrol waypoint walking (with solid collision so returning-to-patrol Agents never ghost through houses)
        const wp = a.patrolPoints[a.patrolIndex];
        if (wp) {
          const wx = wp.x - a.x;
          const wz = wp.z - a.z;
          const wDist = Math.hypot(wx, wz);
          if (wDist < 0.35) {
            a.patrolIndex = (a.patrolIndex + 1) % a.patrolPoints.length;
          } else {
            const speed = a.isBoss ? 2.2 : 1.9;
            const stepX = (wx / wDist) * speed * dt;
            const stepZ = (wz / wDist) * speed * dt;
            const nextX = clamp(a.x + stepX, -ARENA_PLAY_LIMIT, ARENA_PLAY_LIMIT);
            const nextZ = clamp(a.z + stepZ, -ARENA_PLAY_LIMIT, ARENA_PLAY_LIMIT);
            if (!this.isPointBlockedForAgent(nextX, nextZ, a.y)) {
              a.x = nextX;
              a.z = nextZ;
            } else if (!this.isPointBlockedForAgent(nextX, a.z, a.y)) {
              a.x = nextX;
            } else if (!this.isPointBlockedForAgent(a.x, nextZ, a.y)) {
              a.z = nextZ;
            }
            a.yaw = lerpAngle(a.yaw, Math.atan2(wx, wz), Math.min(1, dt * 6));
          }
        }

        // Vision check (forward cone or close proximity, gated on clear line of sight!)
        if (distToPlayer <= AGENT_VISION_RADIUS && dyToPlayer <= 4.5) {
          const angleToPlayer = Math.atan2(dxToPlayer, dzToPlayer);
          const diff = Math.abs(wrapAngle(angleToPlayer - a.yaw));
          if (
            (diff <= 0.95 || distToPlayer <= 4.5) &&
            this.hasLineOfSight(a.x, a.y + 1.55, a.z, p.x, p.y + 0.3, p.z)
          ) {
            a.state = "alert";
            a.stateTimer = AGENT_ALERT_DURATION_SEC;
            a.alertOriginX = p.x;
            a.alertOriginZ = p.z;
            this.emit({ type: "agent-alert", agentId: a.id, isBoss: a.isBoss });
          }
        }
        continue;
      }

      if (a.state === "alert") {
        a.yaw = lerpAngle(a.yaw, Math.atan2(dxToPlayer, dzToPlayer), Math.min(1, dt * 10));
        a.stateTimer -= dt;
        if (a.stateTimer <= 0) {
          a.state = "chase";
        }
        continue;
      }

      if (a.state === "chase") {
        a.yaw = lerpAngle(a.yaw, Math.atan2(dxToPlayer, dzToPlayer), Math.min(1, dt * 10));

        // Give up if squirrel escaped far away
        if (distToPlayer > 28) {
          a.state = "patrol";
          continue;
        }

        // Move toward squirrel while staying on own elevation (with axis wall-sliding)
        const preferredDist = a.isBoss ? 5.5 : 8.5;
        if (distToPlayer > preferredDist && a.baseY === 0) {
          const speed = a.isBoss ? 3.4 : 3.0;
          const nextX = clamp(
            a.x + (dxToPlayer / (distToPlayer || 1)) * speed * dt,
            -ARENA_PLAY_LIMIT,
            ARENA_PLAY_LIMIT,
          );
          const nextZ = clamp(
            a.z + (dzToPlayer / (distToPlayer || 1)) * speed * dt,
            -ARENA_PLAY_LIMIT,
            ARENA_PLAY_LIMIT,
          );
          if (!this.isPointBlockedForAgent(nextX, nextZ, a.y)) {
            a.x = nextX;
            a.z = nextZ;
          } else if (!this.isPointBlockedForAgent(nextX, a.z, a.y)) {
            a.x = nextX;
          } else if (!this.isPointBlockedForAgent(a.x, nextZ, a.y)) {
            a.z = nextZ;
          }
        }

        if (
          a.disarmedTimer <= 0 &&
          a.fireCooldown <= 0 &&
          distToPlayer <= 20 &&
          this.hasLineOfSight(a.x, a.y + 1.32, a.z, p.x, p.y + 0.24, p.z)
        ) {
          a.state = "aim_telegraph";
          a.stateTimer = AGENT_TELEGRAPH_DURATION_SEC;
          a.telegraphProgress = 0;
        }
        continue;
      }

      if (a.state === "aim_telegraph") {
        a.yaw = lerpAngle(a.yaw, Math.atan2(dxToPlayer, dzToPlayer), Math.min(1, dt * 8));
        a.stateTimer -= dt;
        a.telegraphProgress = clamp(1 - a.stateTimer / AGENT_TELEGRAPH_DURATION_SEC, 0, 1);
        if (
          a.disarmedTimer > 0 ||
          !this.hasLineOfSight(a.x, a.y + 1.32, a.z, p.x, p.y + 0.24, p.z)
        ) {
          a.state = "chase";
          a.telegraphProgress = 0;
          continue;
        }
        if (a.stateTimer <= 0) {
          a.state = "shoot";
          a.stateTimer = 0.18;
          a.telegraphProgress = 0;
          this.fireAgentShot(a);
        }
        continue;
      }

      // Remaining state: "shoot"
      a.stateTimer -= dt;
      if (a.stateTimer <= 0) {
        a.state = "chase";
        a.fireCooldown = a.isBoss ? 1.05 : a.archetype === "smg-operative" ? 1.25 : 1.65;
      }
    }
  }

  private isPointBlockedForAgent(x: number, z: number, y: number): boolean {
    for (const s of WORLD_SOLIDS) {
      if (y + AGENT_HEIGHT <= s.minY + 0.1 || y >= s.maxY - 0.1) continue;
      if (
        x + AGENT_RADIUS > s.minX &&
        x - AGENT_RADIUS < s.maxX &&
        z + AGENT_RADIUS > s.minZ &&
        z - AGENT_RADIUS < s.maxZ
      ) {
        return true;
      }
    }
    return false;
  }

  private fireAgentShot(agent: AgentEntity): void {
    const ox = agent.x + Math.sin(agent.yaw) * 0.55;
    const oy = agent.y + 1.32;
    const oz = agent.z + Math.cos(agent.yaw) * 0.55;
    const tx = this.player.x;
    const ty = this.player.y + 0.24;
    const tz = this.player.z;
    const dx = tx - ox;
    const dy = ty - oy;
    const dz = tz - oz;
    const len = Math.hypot(dx, dy, dz) || 1;
    const dirX = dx / len;
    const dirY = dy / len;
    const dirZ = dz / len;

    this.projectiles.push({
      id: this.nextProjectileId++,
      kind: "agent-bullet",
      x: ox,
      y: oy,
      z: oz,
      vx: dirX * AGENT_SHOT_SPEED,
      vy: dirY * AGENT_SHOT_SPEED,
      vz: dirZ * AGENT_SHOT_SPEED,
      ttl: 1.8,
      damage: 1,
    });
    this.emit({
      type: "agent-shot",
      agentId: agent.id,
      originX: ox,
      originY: oy,
      originZ: oz,
      dirX,
      dirY,
      dirZ,
    });
  }

  private stepProjectiles(dt: number): void {
    const p = this.player;
    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const proj = this.projectiles[i];
      if (!proj) continue;
      proj.ttl -= dt;

      const prevX = proj.x;
      const prevY = proj.y;
      const prevZ = proj.z;
      const stepX = proj.vx * dt;
      const stepY = proj.vy * dt;
      const stepZ = proj.vz * dt;
      const segLen = Math.hypot(stepX, stepY, stepZ);
      const dirX = segLen > 1e-6 ? stepX / segLen : 0;
      const dirY = segLen > 1e-6 ? stepY / segLen : 0;
      const dirZ = segLen > 1e-6 ? stepZ / segLen : 0;

      let bestT = segLen;
      let hit = proj.ttl <= 0;
      let hitPlayer = false;

      // Ground plane y = 0.05 (swept)
      if (prevY <= 0.05) {
        bestT = 0;
        hit = true;
      } else if (dirY < -1e-5 && segLen > 0) {
        const tGround = (0.05 - prevY) / dirY;
        if (tGround >= 0 && tGround <= bestT) {
          bestT = tGround;
          hit = true;
        }
      }

      // Swept world solids check (prevents tunneling through thin roofs, awnings & fences)
      if (segLen > 1e-6) {
        const solidT = raycastWorldSolids(prevX, prevY, prevZ, dirX, dirY, dirZ, bestT);
        if (solidT !== null && solidT <= bestT) {
          bestT = solidT;
          hit = true;
        }
      }

      if (proj.kind === "rocket") {
        const pad = 0.22;
        if (segLen > 1e-6) {
          for (const a of this.agents) {
            if (a.state === "defeated" || a.state === "ragdoll_launched") continue;
            const r = AGENT_RADIUS + 0.35;
            const t = rayIntersectAabb(
              prevX,
              prevY,
              prevZ,
              dirX,
              dirY,
              dirZ,
              a.x - r,
              a.x + r,
              a.y,
              a.y + AGENT_HEIGHT,
              a.z - r,
              a.z + r,
              bestT,
            );
            if (t !== null && t <= bestT) {
              bestT = t;
              hit = true;
            }
          }
          for (const tank of this.propaneTanks) {
            if (tank.exploded) continue;
            const t = rayIntersectAabb(
              prevX,
              prevY,
              prevZ,
              dirX,
              dirY,
              dirZ,
              tank.x - (0.42 + pad),
              tank.x + (0.42 + pad),
              tank.y,
              tank.y + 0.95 + pad,
              tank.z - (0.42 + pad),
              tank.z + (0.42 + pad),
              bestT,
            );
            if (t !== null && t <= bestT) {
              bestT = t;
              hit = true;
            }
          }
          for (const bin of this.trashBins) {
            const t = rayIntersectAabb(
              prevX,
              prevY,
              prevZ,
              dirX,
              dirY,
              dirZ,
              bin.x - (0.48 + pad),
              bin.x + (0.48 + pad),
              bin.y,
              bin.y + 1.05 + pad,
              bin.z - (0.48 + pad),
              bin.z + (0.48 + pad),
              bestT,
            );
            if (t !== null && t <= bestT) {
              bestT = t;
              hit = true;
            }
          }
        }

        proj.x = prevX + dirX * bestT;
        proj.y = prevY + dirY * bestT;
        proj.z = prevZ + dirZ * bestT;

        if (hit) {
          this.triggerExplosion(
            proj.x,
            Math.max(0.2, proj.y),
            proj.z,
            ROCKET_BLAST_RADIUS,
            proj.damage,
          );
          this.projectiles.splice(i, 1);
        }
      } else {
        // Swept Agent bullet vs squirrel hitbox
        if (segLen > 1e-6) {
          const r = PLAYER_RADIUS + 0.24;
          const t = rayIntersectAabb(
            prevX,
            prevY,
            prevZ,
            dirX,
            dirY,
            dirZ,
            p.x - r,
            p.x + r,
            p.y - 0.1,
            p.y + PLAYER_HEIGHT + 0.22,
            p.z - r,
            p.z + r,
            bestT,
          );
          if (t !== null && t <= bestT) {
            bestT = t;
            hit = true;
            hitPlayer = true;
          }
        }

        proj.x = prevX + dirX * bestT;
        proj.y = prevY + dirY * bestT;
        proj.z = prevZ + dirZ * bestT;

        if (hitPlayer) {
          this.damagePlayer(proj.damage);
        }
        if (hit) {
          this.projectiles.splice(i, 1);
        }
      }
    }
  }

  private damagePlayer(hearts: number): void {
    const p = this.player;
    if (p.invulnTimer > 0 || this.mode !== "playing" || this.activeTakedown !== null) {
      return;
    }
    p.hp = Math.max(0, p.hp - hearts);
    p.invulnTimer = PLAYER_INVULN_SEC;
    this.emit({ type: "player-damaged", hp: p.hp, maxHp: p.maxHp });
    if (p.hp <= 0) {
      this.mode = "defeat";
      this.endSelectedIndex = 0;
      this.emit({ type: "defeat" });
    }
  }

  private detonatePropane(tank: PropaneTankEntity): void {
    if (tank.exploded) return;
    tank.exploded = true;
    this.triggerExplosion(
      tank.x,
      tank.y + 0.45,
      tank.z,
      PROPANE_BLAST_RADIUS,
      PROPANE_BLAST_DAMAGE,
    );
  }

  private triggerExplosion(x: number, y: number, z: number, radius: number, damage: number): void {
    this.emit({ type: "explosion", x, y, z, radius });
    this.alertAgentsNear(x, z, AGENT_HEARING_RADIUS * 1.35);

    // Blast Agents
    for (const a of this.agents) {
      if (a.state === "defeated" || a.state === "ragdoll_launched") continue;
      const dx = a.x - x;
      const dy = a.y + 0.9 - y;
      const dz = a.z - z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist <= radius) {
        const falloff = 1 - (dist / radius) * 0.45;
        const lenXZ = Math.hypot(dx, dz) || 1;
        this.damageAgent(a, Math.round(damage * falloff), false, dx / lenXZ, dz / lenXZ, true);
      }
    }

    // Chain-detonate nearby Propane Tanks
    for (const tank of this.propaneTanks) {
      if (tank.exploded) continue;
      const dist = Math.hypot(tank.x - x, tank.y - y, tank.z - z);
      if (dist <= radius) {
        this.detonatePropane(tank);
      }
    }

    // Blast nearby Trash Bins
    for (const bin of this.trashBins) {
      const dx = bin.x - x;
      const dz = bin.z - z;
      const dist = Math.hypot(dx, bin.y - y, dz);
      if (dist <= radius + 1.0) {
        const len = Math.hypot(dx, dz) || 1;
        this.blastTrashBin(bin, dx / len, dz / len, 12.0);
      }
    }

    // Rocket-jump updraft for the squirrel if nearby (fun physics boost!)
    const p = this.player;
    const pdx = p.x - x;
    const pdy = p.y + 0.22 - y;
    const pdz = p.z - z;
    const pDist = Math.hypot(pdx, pdy, pdz);
    if (pDist <= radius) {
      const factor = 1 - pDist / radius;
      const len = Math.hypot(pdx, pdz) || 1;
      p.vx = clamp(p.vx + (pdx / len) * 9.5 * factor, -MAX_VEL_XZ, MAX_VEL_XZ);
      p.vz = clamp(p.vz + (pdz / len) * 9.5 * factor, -MAX_VEL_XZ, MAX_VEL_XZ);
      p.vy = clamp(Math.max(p.vy, 0) + 11.5 * Math.max(0.45, factor), MIN_VEL_Y, MAX_VEL_Y);
      p.grounded = false;
    }
  }

  private blastTrashBin(bin: TrashBinEntity, dirX: number, dirZ: number, force: number): void {
    bin.blasted = true;
    bin.vx = dirX * force;
    bin.vy = 5.8 + this.nextRand() * 2.0;
    bin.vz = dirZ * force;
    bin.vRotX = (this.nextRand() * 2 - 1) * 9.0;
    bin.vRotZ = (this.nextRand() * 2 - 1) * 9.0;
    this.emit({ type: "trash-bin-hit", binId: bin.id, x: bin.x, y: bin.y + 0.5, z: bin.z });
    if (!bin.acornsSpilled) {
      bin.acornsSpilled = true;
      this.spawnAcornShower(bin.x, bin.y + 0.9, bin.z, 2);
    }
  }

  private stepTrashBins(dt: number): void {
    for (const b of this.trashBins) {
      if (!b.blasted) continue;
      if (Math.hypot(b.vx, b.vz) < 0.05 && Math.abs(b.vy) < 0.05 && b.y <= 0.01) {
        b.vx = 0;
        b.vy = 0;
        b.vz = 0;
        b.vRotX = 0;
        b.vRotZ = 0;
        continue;
      }
      const prevY = b.y;
      b.vy -= GRAVITY * dt;
      b.x = clamp(b.x + b.vx * dt, -ARENA_PLAY_LIMIT, ARENA_PLAY_LIMIT);
      b.z = clamp(b.z + b.vz * dt, -ARENA_PLAY_LIMIT, ARENA_PLAY_LIMIT);
      for (const s of WORLD_SOLIDS) {
        if (b.y + 0.85 <= s.minY + 0.05 || b.y >= s.maxY - 0.05) continue;
        this.pushCircleOutOfSolid(b, 0.38, s);
      }
      b.y += b.vy * dt;
      b.rotX += b.vRotX * dt;
      b.rotZ += b.vRotZ * dt;
      const floorY = this.findSupportY(b.x, b.z, Math.max(prevY, b.y) + 0.25);
      if (b.y <= floorY) {
        b.y = floorY;
        b.vy = Math.abs(b.vy) > 1.2 ? -b.vy * 0.35 : 0;
        b.vx *= 0.72;
        b.vz *= 0.72;
        b.vRotX *= 0.68;
        b.vRotZ *= 0.68;
      }
    }
  }

  private spawnAcornShower(x: number, y: number, z: number, count: number): void {
    for (let i = 0; i < count; i += 1) {
      const angle = (i / Math.max(1, count)) * Math.PI * 2 + this.nextRand() * 0.6;
      const speed = 2.6 + this.nextRand() * 2.4;
      this.brownAcorns.push({
        id: this.nextDynamicAcornId++,
        x,
        y,
        z,
        vx: Math.cos(angle) * speed,
        vy: 5.0 + this.nextRand() * 2.8,
        vz: Math.sin(angle) * speed,
        grounded: false,
        dynamic: true,
        collected: false,
        bobPhase: i * 0.9,
      });
    }
  }

  private stepDynamicAcorns(dt: number): void {
    for (const a of this.brownAcorns) {
      if (a.collected || !a.dynamic || a.grounded) continue;
      a.vy -= GRAVITY * dt;
      a.x = clamp(a.x + a.vx * dt, -ARENA_PLAY_LIMIT, ARENA_PLAY_LIMIT);
      a.z = clamp(a.z + a.vz * dt, -ARENA_PLAY_LIMIT, ARENA_PLAY_LIMIT);
      a.y += a.vy * dt;
      const floorY = this.findSupportY(a.x, a.z, a.y + 0.2) + 0.35;
      if (a.y <= floorY) {
        a.y = floorY;
        a.vx = 0;
        a.vy = 0;
        a.vz = 0;
        a.grounded = true;
      }
    }
  }

  private updateVaultAndHeat(): void {
    if (!this.vaultUnlocked && this.goldenAcornCount >= VAULT_AUTO_UNLOCK_ACORNS) {
      this.vaultUnlocked = true;
      this.emit({ type: "vault-unlocked" });
      this.showToast("GAZEBO VAULT SHIELD DOWN — GRAB THE FINAL ACORN!", "gold", 3.4);
    }

    let alertCount = 0;
    let bossEngaged = false;
    for (const a of this.agents) {
      if (
        a.state === "alert" ||
        a.state === "chase" ||
        a.state === "aim_telegraph" ||
        a.state === "shoot"
      ) {
        alertCount += 1;
        if (a.isBoss) bossEngaged = true;
      }
    }
    this.wantedStars = bossEngaged ? 3 : alertCount >= 2 ? 2 : alertCount === 1 ? 1 : 0;
  }

  private updateContextualPrompt(): void {
    if (this.activeTakedown) {
      this.contextualPrompt = null;
      return;
    }
    const tdTarget = this.findTakedownTarget();
    if (tdTarget) {
      this.contextualPrompt = {
        kind: "takedown",
        label: "TAKEDOWN!",
        targetAgentId: tdTarget.id,
      };
      return;
    }
    const biteTarget = this.findBiteTarget();
    if (biteTarget) {
      this.contextualPrompt = {
        kind: "bite",
        label: "BITE / DISARM",
        targetAgentId: biteTarget.id,
      };
      return;
    }
    if (
      this.player.ammoByWeapon[this.player.equippedWeapon] === 0 &&
      this.player.reloadingTimer === 0 &&
      this.player.reloadCircles >= 1.0
    ) {
      this.contextualPrompt = {
        kind: "reload",
        label: "RELOAD",
      };
      return;
    }
    this.contextualPrompt = null;
  }

  getDebugState(): Record<string, unknown> {
    return {
      mode: this.mode,
      isPaused: this.mode === "paused",
      frozen: this.frozen,
      worldRevision: this.worldRevision,
      x: Number(this.player.x.toFixed(2)),
      y: Number(this.player.y.toFixed(2)),
      z: Number(this.player.z.toFixed(2)),
      vx: Number(this.player.vx.toFixed(2)),
      vy: Number(this.player.vy.toFixed(2)),
      vz: Number(this.player.vz.toFixed(2)),
      yaw: Number(this.player.yaw.toFixed(3)),
      pitch: Number(this.player.pitch.toFixed(3)),
      grounded: this.player.grounded,
      equippedWeapon: this.player.equippedWeapon,
      unlockedWeapons: [...this.player.unlockedWeapons],
      ammo: this.getCurrentAmmo(),
      reloadCircles: Number(this.player.reloadCircles.toFixed(2)),
      goldenAcorns: this.goldenAcornCount,
      brownAcorns: this.brownAcornCount,
      hp: this.player.hp,
      takedowns: this.takedownCount,
      agentsDefeated: this.agentsDefeated,
      takedownActive: this.activeTakedown !== null,
      adsActive: this.player.adsActive,
      vaultUnlocked: this.vaultUnlocked,
      wantedStars: this.wantedStars,
      score: this.score,
    };
  }
}
