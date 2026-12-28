import {
  ActionsComponent,
  Actor,
  BodyComponent,
  BoundingBox,
  ColliderComponent,
  CollisionType,
  Color,
  MotionComponent,
  vec,
  type Canvas,
  type ExcaliburGraphicsContext,
  type Graphic,
  type Scene,
} from "excalibur";
import {
  PoolableComponent,
  detachNonLabelGraphics,
  optimizeStaticActor,
  releaseEntity,
} from "../../shared/poolable.ts";
import { createCrispCanvas, traceRoundedRect } from "../../shared/ui.ts";
import { VecPool } from "../../shared/vecPool.ts";
import { drawPixelFrame } from "./pixelFont.ts";
import {
  createBulletGraphic,
  createShellCasingGraphic,
  type BossSpritePose,
  type BulletArtKind,
  type EnemySpritePose,
  type GungeonSpriteAtlas,
  type OutlineSheetCategory,
  type PickupArtKey,
  type PropArtKey,
} from "./art.ts";
import {
  BREACH_CHAR_SPOTS,
  BREACH_KEEP_DOOR_POS,
  BREACH_ROOM_WIDTH,
  BREACH_UNLOCK_STAND_POS,
} from "./breach.ts";
import { GUNS } from "./catalog.ts";
import {
  EMPTY_THROW_CHARGE_SEC,
  MAX_ACTIVE_ENEMIES,
  MAX_ACTIVE_PROJECTILES,
  MAX_FLOOR_CASINGS,
  MAX_ROOM_CORPSES,
  MAX_ROOM_PICKUPS,
  PIT_FALL_DURATION_SEC,
  ROLL_DURATION_SEC,
  ROLL_IFRAME_SEC,
  TILE_SIZE,
  WALL_MARGIN_TOP,
  WALL_MARGIN_X,
} from "./constants.ts";
import type { GungeonSimulation } from "./simulation.ts";
import type {
  ActiveItemId,
  BossKind,
  ChestRarity,
  CorpseState,
  EnemyKind,
  EnemyState,
  Facing6,
  GunId,
  GungeoneerId,
  InteractPrompt,
  PassiveId,
  PickupState,
  ProjectileState,
  ShopItemState,
} from "./types.ts";

const PARK_X = -9999;
const PARK_Y = -9999;

const ENEMY_INITIAL_SIZE = 8;
const ENEMY_GROW_CHUNK = 6;
const ENEMY_MAX_SIZE = Math.min(MAX_ACTIVE_ENEMIES, 22);
const ENEMY_GUN_INITIAL_SIZE = 4;
const ENEMY_GUN_GROW_CHUNK = 4;
const ENEMY_GUN_MAX_SIZE = Math.min(MAX_ACTIVE_ENEMIES, 16);
const CORPSE_INITIAL_SIZE = 0;
const CORPSE_GROW_CHUNK = 4;
const CORPSE_MAX_SIZE = Math.min(MAX_ROOM_CORPSES, 16);
const PROP_INITIAL_SIZE = 8;
const PROP_GROW_CHUNK = 8;
const PROP_MAX_SIZE = 32;
const PICKUP_INITIAL_SIZE = 4;
const PICKUP_GROW_CHUNK = 6;
const PICKUP_MAX_SIZE = Math.min(MAX_ROOM_PICKUPS, 24);
const PROJECTILE_INITIAL_SIZE = 24;
const PROJECTILE_GROW_CHUNK = 24;
const PROJECTILE_MAX_SIZE = Math.min(MAX_ACTIVE_PROJECTILES, 168);
const CASING_INITIAL_SIZE = 8;
const CASING_GROW_CHUNK = 8;
const CASING_MAX_SIZE = Math.min(MAX_FLOOR_CASINGS, 28);
const BREACH_CAST_INITIAL_SIZE = 0;
const BREACH_CAST_GROW_CHUNK = 3;
const BREACH_CAST_MAX_SIZE = 3;

const HEART_DISPENSER_X = WALL_MARGIN_X + 88;
const HEART_DISPENSER_BOSS_Y = WALL_MARGIN_TOP + 76;
const HEART_DISPENSER_SHOP_Y = WALL_MARGIN_TOP + 84;

const BREACH_CENTER_TABLE_X = BREACH_ROOM_WIDTH * 0.5;
const BREACH_CENTER_TABLE_Y = 290;
const BREACH_LECTERN_X = BREACH_ROOM_WIDTH - BREACH_UNLOCK_STAND_POS.x;
const BREACH_LECTERN_Y = BREACH_UNLOCK_STAND_POS.y + 4;
const BREACH_DEFAULT_PLAYER_X = BREACH_ROOM_WIDTH * 0.5;
const BREACH_DEFAULT_PLAYER_Y = 392;

const CASING_LIFE_SEC = 12;
const CASING_FADE_WINDOW_SEC = 2;
const CASING_MIN_OPACITY = 0.25;
const PLAYER_BASE_SCALE = 1.12;
const PLAYER_GUN_BASE_SCALE = 1.08;
const ENEMY_BASE_SCALE = 1.14;
const SHOTGUN_KIN_SCALE = 1.18;
const MINI_BLOBULON_SCALE = 0.72;
const BEADIE_SCALE = 0.94;
const GUN_NUT_SCALE = 1.24;
const DEFAULT_BOSS_SPRITE_W = 80;
const DEFAULT_BOSS_SPRITE_H = 84;

interface BossVisualProfile {
  /** Target visual width in logical px when sizing by width or wide-aspect bosses (High Dragun). */
  readonly targetWidth?: number;
  /** Target visual height in logical px. */
  readonly targetHeight: number;
  /** When true, use uniform scale derived from targetWidth / spriteW to preserve square pixels. */
  readonly uniformByWidth?: boolean;
  /** Vertical draw offset relative to enemy.y so feet/base align with hitbox & ground shadow. */
  readonly yOffset: number;
  /** Ground ellipse shadow horizontal radius. */
  readonly shadowRadius: number;
  /** Ground shadow vertical offset below enemy.y. */
  readonly shadowOffsetY: number;
  /** Status/jammed aura radius scaled to boss silhouette. */
  readonly auraRadius: number;
}

const BOSS_VISUAL_PROFILES: Readonly<Record<BossKind, BossVisualProfile>> = {
  "high-dragun": {
    targetWidth: 240,
    targetHeight: 176,
    yOffset: -12,
    shadowRadius: 72,
    shadowOffsetY: 52,
    auraRadius: 76,
  },
  "bullet-king": {
    targetHeight: 122,
    yOffset: -16,
    shadowRadius: 48,
    shadowOffsetY: 38,
    auraRadius: 56,
  },
  beholster: {
    targetWidth: 122,
    targetHeight: 122,
    uniformByWidth: true,
    yOffset: -14,
    shadowRadius: 46,
    shadowOffsetY: 40,
    auraRadius: 56,
  },
  "gatling-gull": {
    targetHeight: 108,
    yOffset: -14,
    shadowRadius: 42,
    shadowOffsetY: 36,
    auraRadius: 50,
  },
  gorgun: {
    targetHeight: 104,
    yOffset: -14,
    shadowRadius: 38,
    shadowOffsetY: 35,
    auraRadius: 48,
  },
  cannonbalrog: {
    targetHeight: 98,
    yOffset: -12,
    shadowRadius: 42,
    shadowOffsetY: 34,
    auraRadius: 48,
  },
  "kill-pillar": {
    targetHeight: 88,
    yOffset: -12,
    shadowRadius: 34,
    shadowOffsetY: 31,
    auraRadius: 42,
  },
  "trigger-smiley": {
    targetHeight: 76,
    yOffset: -8,
    shadowRadius: 28,
    shadowOffsetY: 27,
    auraRadius: 36,
  },
  "trigger-shades": {
    targetHeight: 76,
    yOffset: -8,
    shadowRadius: 28,
    shadowOffsetY: 27,
    auraRadius: 36,
  },
};

function resolveBossScaleInto(
  kind: BossKind,
  spriteW: number,
  spriteH: number,
  out: { sx: number; sy: number },
): BossVisualProfile {
  const profile = BOSS_VISUAL_PROFILES[kind];
  const baseW = Number.isFinite(spriteW) && spriteW > 0 ? spriteW : DEFAULT_BOSS_SPRITE_W;
  const baseH = Number.isFinite(spriteH) && spriteH > 0 ? spriteH : DEFAULT_BOSS_SPRITE_H;
  if (profile.uniformByWidth && profile.targetWidth !== undefined) {
    const s = profile.targetWidth / baseW;
    out.sx = s;
    out.sy = s;
  } else if (profile.targetWidth !== undefined) {
    out.sx = profile.targetWidth / baseW;
    out.sy = profile.targetHeight / baseH;
  } else {
    const s = profile.targetHeight / baseH;
    out.sx = s;
    out.sy = s;
  }
  return profile;
}

const Z_CASING = 4;
const Z_CORPSE = 4.5;
const Z_SHADOWS = 7;
const Z_TABLE_FLAT = 10;
const Z_BELLO = 11;
const Z_PICKUP = 12;
const Z_BARREL = 13;
const Z_PROP_SOLID = 14;
const Z_ENEMY_GUN_NORTH = 15;
const Z_AURA = 15.3;
const Z_ENEMY = 16;
const Z_ENEMY_GUN_SOUTH = 16.5;
const Z_BOSS = 17;
const Z_BOSS_GUN_SOUTH = 17.5;
const Z_COMPANION = 18;
const Z_PLAYER_GUN_NORTH = 19;
const Z_PLAYER = 20;
const Z_PLAYER_GUN_SOUTH = 21;
const Z_GUN_GLOW = 21.3;
const Z_PROJECTILE = 26;

const SHADOW_SCALE_Y = 0.44;
const COLOR_SHADOW = Color.fromRGB(8, 6, 10, 0.46);
const COLOR_JAMMED_DARK = Color.fromRGB(16, 4, 8, 0.56);
const COLOR_JAMMED_CRIMSON = Color.fromRGB(220, 26, 42, 0.44);
const COLOR_JAMMED_EMBER = Color.fromRGB(255, 58, 66, 0.85);
const COLOR_CHILL_HALO = Color.fromRGB(92, 214, 255, 0.36);
const COLOR_PETRIFY_RING = Color.fromRGB(74, 222, 128, 0.46);
const COLOR_HEART_OUTER = Color.fromRGB(220, 38, 38, 0.3);
const COLOR_HEART_MID = Color.fromRGB(249, 115, 22, 0.44);
const COLOR_HEART_CORE = Color.fromRGB(254, 240, 138, 0.62);
const COLOR_HEART_EMBER = Color.fromRGB(255, 196, 72, 0.9);
const COLOR_FUSE_SPARK = Color.fromRGB(255, 136, 28, 0.78);
const COLOR_FUSE_CORE = Color.fromRGB(255, 245, 168, 0.92);
const COLOR_BREACH_ORB_OUTER = Color.fromRGB(56, 189, 248, 0.22);
const COLOR_BREACH_ORB_INNER = Color.fromRGB(147, 232, 255, 0.36);
const COLOR_BREACH_DOOR_GLOW = Color.fromRGB(255, 248, 220, 0.34);
const COLOR_CHARGE_CYAN_OUTER = Color.fromRGB(56, 189, 248, 0.42);
const COLOR_CHARGE_CYAN_CORE = Color.fromRGB(224, 248, 255, 0.88);
const COLOR_CHARGE_GOLD_OUTER = Color.fromRGB(250, 204, 21, 0.45);
const COLOR_CHARGE_GOLD_CORE = Color.fromRGB(255, 251, 214, 0.9);
const COLOR_CHARGE_FIRE_OUTER = Color.fromRGB(255, 106, 24, 0.45);
const COLOR_CHARGE_FIRE_CORE = Color.fromRGB(255, 236, 178, 0.9);

const MAX_SHADOWS = 160;
const MAX_AURAS = 64;

const INK = "#0E0C12";

type PlayerFacing6 =
  "front-right" | "front-left" | "side-right" | "side-left" | "back-right" | "back-left";

// 0..6 player animation pose modes (bit-packed into playerGraphicCache index)
const PLAYER_POSE_IDLE_FRONT = 0;
const PLAYER_POSE_WALK_FRONT = 1;
const PLAYER_POSE_WALK_SIDE = 2;
const PLAYER_POSE_IDLE_BACK = 3;
const PLAYER_POSE_WALK_BACK = 4;
const PLAYER_POSE_ROLL_FRONT = 5;
const PLAYER_POSE_ROLL_BACK = 6;

const WALK_4_SAMPLE_SECS: readonly number[] = [0.0, 0.11, 0.21, 0.31];

const GUNGEONEER_INDEX: Readonly<Record<GungeoneerId, number>> = {
  marine: 0,
  pilot: 1,
  convict: 2,
  hunter: 3,
};

const CHEST_ART_BY_RARITY: Readonly<Record<ChestRarity, PropArtKey>> = {
  brown: "chest-brown",
  blue: "chest-blue",
  green: "chest-green",
  red: "chest-red",
  black: "chest-black",
};

const CHEST_OPEN_ART_BY_RARITY: Readonly<Record<ChestRarity, PropArtKey>> = {
  brown: "chest-brown-open",
  blue: "chest-blue-open",
  green: "chest-green-open",
  red: "chest-red-open",
  black: "chest-black-open",
};

interface EnemyWeaponVisual {
  readonly gunId: GunId;
  readonly scale: number;
  readonly orbitDist: number;
}

const ENEMY_WEAPON_BY_KIND: Readonly<Partial<Record<EnemyState["kind"], EnemyWeaponVisual>>> = {
  "bullet-kin": { gunId: "rusty-sidearm", scale: 0.68, orbitDist: 13 },
  "veteran-kin": { gunId: "ak-47", scale: 0.72, orbitDist: 14 },
  "sniper-shell": { gunId: "sniper-rifle", scale: 0.8, orbitDist: 16 },
  "red-shotgun": { gunId: "sawed-off", scale: 0.78, orbitDist: 15 },
  "blue-shotgun": { gunId: "shotgun-full", scale: 0.78, orbitDist: 15 },
  "gun-cultist": { gunId: "hexagun", scale: 0.72, orbitDist: 14 },
  "trigger-smiley": { gunId: "budget-revolver", scale: 1.04, orbitDist: 26 },
  "trigger-shades": { gunId: "shotgun-full", scale: 1.04, orbitDist: 26 },
};

const CORPSE_FALLBACK_COLORS: Readonly<Record<EnemyKind | BossKind, string>> = {
  "bullet-kin": "#D98A1A",
  "red-shotgun": "#B91C1C",
  "blue-shotgun": "#2563EB",
  "bullet-bat": "#D4A024",
  bookllet: "#DDD0B0",
  blobulon: "#C81E32",
  "mini-blobulon": "#D94052",
  "gun-nut": "#525D70",
  "gun-cultist": "#6B2466",
  chancellor: "#9E2626",
  pinhead: "#C85A17",
  "rubber-kin": "#D9468F",
  spent: "#78716C",
  cubulon: "#DC2626",
  "lead-maiden": "#4B5563",
  "veteran-kin": "#9A6728",
  "sniper-shell": "#4D6B48",
  "phaser-spider": "#7C3AED",
  shelleton: "#CBD5E1",
  "chest-mimic": "#854D27",
  beadie: "#9333EA",
  "dragun-knife": "#94A3B8",
  "bullet-king": "#D98A1A",
  "trigger-smiley": "#EAB308",
  "trigger-shades": "#B45309",
  "gatling-gull": "#3B4A78",
  beholster: "#6D28D9",
  gorgun: "#15803D",
  cannonbalrog: "#374151",
  "kill-pillar": "#475569",
  "high-dragun": "#991B1B",
};

type SlotGraphicCategory =
  | ""
  | "prop"
  | "gun"
  | "passive"
  | "active"
  | "pickup"
  | "enemy"
  | "boss"
  | "corpse"
  | "bullet"
  | "casing"
  | "breach-char"
  | "lectern";

type OutlineTargetCategory = OutlineSheetCategory | "breach-char";

type AuraKind =
  "jammed" | "chill" | "petrify" | "dragun-heart" | "fuse" | "breach-orb" | "breach-door";

interface ExtendedSpriteAtlas {
  getGungeoneerGraphic(
    id: GungeoneerId,
    running: boolean,
    elapsedSec: number,
    flashWhite?: boolean,
    facingNorth?: boolean,
    rolling?: boolean,
    facing6?: Facing6,
  ): Graphic;
  getGungeoneerFrameGraphic?: (frameName: string, flashWhite?: boolean) => Graphic;
  getEnemyGraphic(
    id: EnemyKind,
    elapsedSec: number,
    flashWhite?: boolean,
    pose?: EnemySpritePose,
  ): Graphic;
  getEnemyFrameGraphic?: (frameName: string, flashWhite?: boolean) => Graphic;
  getEnemyCorpseSprite?: (kind: EnemyKind | BossKind) => Graphic;
  getBossGraphic(
    id: BossKind,
    flashWhite?: boolean,
    elapsedSec?: number,
    pose?: BossSpritePose,
  ): Graphic;
  getBossFrameGraphic?: (frameName: string, flashWhite?: boolean) => Graphic;
  getPropGraphic(id: PropArtKey): Graphic;
  getGunGraphic(id: GunId): Graphic;
  getPickupGraphic(id: PickupArtKey): Graphic;
  getActiveItemGraphic(id: ActiveItemId): Graphic;
  getPassiveItemGraphic(id: PassiveId | "junk"): Graphic;
  getCompanionGraphic(moving: boolean, elapsedSec: number): Graphic;
  getSelectionOutlineGraphic(category: OutlineSheetCategory, frameName: string): Graphic;
}

interface ChargeRatioAwarePlayer {
  readonly chargeRatio?: number;
}

interface ActorTransformCache {
  posX: number;
  posY: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  opacity: number;
  z: number;
  visible: boolean;
}

interface PooledSlot {
  readonly actor: Actor;
  readonly poolable: PoolableComponent;
  graphicCategory: SlotGraphicCategory;
  graphicId: string;
  graphicPose: string;
  graphicAnimStep: number;
  graphicFlash: boolean;
  graphicWidth: number;
  graphicHeight: number;
  posX: number;
  posY: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  opacity: number;
  z: number;
}

interface ActorPool {
  readonly prefix: string;
  readonly defaultZ: number;
  readonly maxSize: number;
  readonly growChunk: number;
  readonly slots: PooledSlot[];
  activeCount: number;
}

interface ShadowRecord {
  x: number;
  y: number;
  radius: number;
}

interface AuraRecord {
  kind: AuraKind;
  x: number;
  y: number;
  radius: number;
  phase: number;
}

interface OutlineTarget {
  category: OutlineTargetCategory;
  frameName: string;
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  z: number;
}

function createTransformCache(z: number, visible: boolean): ActorTransformCache {
  return {
    posX: PARK_X,
    posY: PARK_Y,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    opacity: 1,
    z,
    visible,
  };
}

function stripUnusedActorComponents(actor: Actor): void {
  optimizeStaticActor(actor, { forceOnScreen: true });
  actor.removeComponent(ActionsComponent, true);
  actor.removeComponent(ColliderComponent, true);
  actor.removeComponent(MotionComponent, true);
  actor.removeComponent(BodyComponent, true);
}

function applyCachedActorState(
  actor: Actor,
  cache: ActorTransformCache,
  x: number,
  y: number,
  scaleX: number,
  scaleY: number,
  rotation: number,
  opacity: number,
  z: number,
): void {
  if (!cache.visible) {
    cache.visible = true;
    actor.graphics.isVisible = true;
  }
  if (cache.z !== z) {
    cache.z = z;
    actor.z = z;
  }
  if (cache.posX !== x || cache.posY !== y) {
    cache.posX = x;
    cache.posY = y;
    actor.pos.setTo(x, y);
  }
  if (cache.rotation !== rotation) {
    cache.rotation = rotation;
    actor.rotation = rotation;
  }
  if (cache.scaleX !== scaleX || cache.scaleY !== scaleY) {
    cache.scaleX = scaleX;
    cache.scaleY = scaleY;
    actor.scale.setTo(scaleX, scaleY);
  }
  if (cache.opacity !== opacity) {
    cache.opacity = opacity;
    actor.graphics.opacity = opacity;
  }
}

function hideCachedActor(actor: Actor, cache: ActorTransformCache): void {
  if (cache.visible) {
    cache.visible = false;
    actor.graphics.isVisible = false;
    if (cache.posX !== PARK_X || cache.posY !== PARK_Y) {
      cache.posX = PARK_X;
      cache.posY = PARK_Y;
      actor.pos.setTo(PARK_X, PARK_Y);
    }
  }
}

function computePlayerFacing6(aimAngle: number): PlayerFacing6 {
  const safeAngle = Number.isFinite(aimAngle) ? aimAngle : 0;
  const cosA = Math.cos(safeAngle);
  const sinA = Math.sin(safeAngle);
  if (sinA < -0.35) {
    return cosA >= 0 ? "back-right" : "back-left";
  }
  if (sinA > 0.35) {
    return cosA >= 0 ? "front-right" : "front-left";
  }
  return cosA >= 0 ? "side-right" : "side-left";
}

function computeCasingOpacity(lifeSec: number): number {
  const fadeStart = CASING_LIFE_SEC - CASING_FADE_WINDOW_SEC;
  if (!Number.isFinite(lifeSec) || lifeSec <= fadeStart) {
    return 1;
  }
  const fadeProgress = Math.min(1, (lifeSec - fadeStart) / CASING_FADE_WINDOW_SEC);
  return Math.max(CASING_MIN_OPACITY, 1 - fadeProgress * (1 - CASING_MIN_OPACITY));
}

function getEnemyAnimStep(enemy: EnemyState): number {
  const t = Math.max(0, Number.isFinite(enemy.animTime) ? enemy.animTime : 0);
  if (enemy.isBoss) {
    return Math.floor(t * 5) & 1;
  }
  if (enemy.kind === "bullet-bat" || enemy.kind === "beadie") {
    return Math.floor(t * 10) & 1;
  }
  if (
    enemy.kind === "blobulon" ||
    enemy.kind === "mini-blobulon" ||
    enemy.kind === "gun-nut" ||
    enemy.kind === "cubulon"
  ) {
    return Math.floor(t * 5) & 1;
  }
  return Math.floor(t * 6) & 1;
}

function getEnemyAnimSampleSec(enemy: EnemyState, animStep: number): number {
  if (animStep === 0) {
    return 0;
  }
  if (enemy.isBoss) {
    return 0.22;
  }
  if (enemy.kind === "bullet-bat" || enemy.kind === "beadie") {
    return 0.12;
  }
  return 0.22;
}

function resolveEnemyPose(enemy: EnemyState): string {
  if (enemy.kind === "lead-maiden" && enemy.shellClosed) {
    return "lead-maiden-closed";
  }
  if (enemy.kind === "shelleton" && enemy.skullReviveSec > 0) {
    return "shelleton-skull";
  }
  if (enemy.kind === "gatling-gull" && enemy.airborneSec > 0) {
    return "gatling-gull-leap";
  }
  if (enemy.kind === "cannonbalrog" && enemy.shellClosed) {
    return "cannonbalrog-ball";
  }
  if (enemy.kind === "high-dragun" && enemy.heartExposedSec > 0) {
    return "high-dragun-heart";
  }
  if (enemy.telegraphSec > 0) {
    return "attack";
  }
  return "walk";
}

function isBossKind(kind: EnemyKind | BossKind): kind is BossKind {
  return (
    kind === "bullet-king" ||
    kind === "trigger-smiley" ||
    kind === "trigger-shades" ||
    kind === "gatling-gull" ||
    kind === "beholster" ||
    kind === "gorgun" ||
    kind === "cannonbalrog" ||
    kind === "kill-pillar" ||
    kind === "high-dragun"
  );
}

function isDirectionalPlayerBullet(visual: ProjectileState["visual"]): boolean {
  return (
    visual === "player-brass" ||
    visual === "player-cyan" ||
    visual === "player-magenta" ||
    visual === "player-rocket" ||
    visual === "player-bolt" ||
    visual === "player-electric" ||
    visual === "player-sword-beam"
  );
}

function isBaseBulletArtKind(
  visual: ProjectileState["visual"],
): visual is Extract<ProjectileState["visual"], BulletArtKind> {
  return (
    visual === "enemy-red" ||
    visual === "enemy-orange" ||
    visual === "enemy-magenta" ||
    visual === "enemy-large" ||
    visual === "player-brass" ||
    visual === "player-cyan" ||
    visual === "player-magenta" ||
    visual === "player-rocket" ||
    visual === "player-bolt"
  );
}

function isOutlineSheetCategory(category: SlotGraphicCategory): category is OutlineSheetCategory {
  return (
    category === "prop" ||
    category === "gun" ||
    category === "pickup" ||
    category === "active" ||
    category === "passive"
  );
}

function createSpecialBulletCanvas(
  visual: "enemy-jammed" | "player-electric" | "player-sword-beam",
): Canvas {
  if (visual === "enemy-jammed") {
    return createCrispCanvas({
      width: 30,
      height: 30,
      cache: true,
      draw(ctx) {
        const c = 15;
        const halo = ctx.createRadialGradient(c, c, 4, c, c, 14);
        halo.addColorStop(0, "rgba(220, 20, 36, 0.72)");
        halo.addColorStop(0.55, "rgba(40, 4, 12, 0.45)");
        halo.addColorStop(1, "rgba(20, 0, 6, 0)");
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(c, c, 14, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#16060C";
        ctx.beginPath();
        ctx.arc(c, c, 8.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#EF1E34";
        ctx.stroke();

        ctx.fillStyle = "#FF6B78";
        ctx.beginPath();
        ctx.arc(c, c, 3.6, 0, Math.PI * 2);
        ctx.fill();
      },
    });
  }

  if (visual === "player-electric") {
    return createCrispCanvas({
      width: 24,
      height: 14,
      cache: true,
      draw(ctx) {
        ctx.fillStyle = "rgba(56, 189, 248, 0.36)";
        ctx.beginPath();
        ctx.ellipse(12, 7, 11, 6, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = "#38BDF8";
        ctx.lineWidth = 3.2;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(2, 7);
        ctx.lineTo(8, 3.5);
        ctx.lineTo(13, 10);
        ctx.lineTo(22, 7);
        ctx.stroke();

        ctx.strokeStyle = "#F0F9FF";
        ctx.lineWidth = 1.4;
        ctx.stroke();
      },
    });
  }

  // player-sword-beam (Blasphemy shining crescent slash)
  return createCrispCanvas({
    width: 26,
    height: 28,
    cache: true,
    draw(ctx) {
      ctx.fillStyle = "rgba(125, 211, 252, 0.34)";
      ctx.beginPath();
      ctx.arc(11, 14, 12, -Math.PI * 0.45, Math.PI * 0.45);
      ctx.fill();

      ctx.fillStyle = "#38BDF8";
      ctx.beginPath();
      ctx.moveTo(8, 2);
      ctx.quadraticCurveTo(25, 14, 8, 26);
      ctx.quadraticCurveTo(16, 14, 8, 2);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = INK;
      ctx.stroke();

      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.moveTo(11, 5);
      ctx.quadraticCurveTo(21, 14, 11, 23);
      ctx.quadraticCurveTo(16, 14, 11, 5);
      ctx.closePath();
      ctx.fill();
    },
  });
}

function createCorpseFallbackCanvas(kind: EnemyKind | BossKind): Canvas {
  const fill = CORPSE_FALLBACK_COLORS[kind];
  const boss = isBossKind(kind);
  const w = boss ? 56 : 36;
  const h = boss ? 34 : 24;
  return createCrispCanvas({
    width: w,
    height: h,
    cache: true,
    draw(ctx) {
      traceRoundedRect(ctx, 3, 4, w - 6, h - 8, boss ? 10 : 7);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();

      // Iconic knocked-out × _ × X-eyes face
      const cy = h * 0.52;
      const eyeOff = boss ? 9 : 5.5;
      const ex1 = w * 0.5 - eyeOff;
      const ex2 = w * 0.5 + eyeOff;
      const r = boss ? 3.5 : 2.3;
      ctx.strokeStyle = INK;
      ctx.lineWidth = boss ? 2.2 : 1.7;
      ctx.beginPath();
      ctx.moveTo(ex1 - r, cy - r);
      ctx.lineTo(ex1 + r, cy + r);
      ctx.moveTo(ex1 + r, cy - r);
      ctx.lineTo(ex1 - r, cy + r);
      ctx.moveTo(ex2 - r, cy - r);
      ctx.lineTo(ex2 + r, cy + r);
      ctx.moveTo(ex2 + r, cy - r);
      ctx.lineTo(ex2 - r, cy + r);
      ctx.moveTo(w * 0.5 - r, cy + r + 2);
      ctx.lineTo(w * 0.5 + r, cy + r + 2);
      ctx.stroke();
    },
  });
}

function createBreachLecternCanvas(): Canvas {
  return createCrispCanvas({
    width: 44,
    height: 44,
    cache: true,
    draw(ctx) {
      // Stone pedestal base
      traceRoundedRect(ctx, 10, 26, 24, 14, 3);
      ctx.fillStyle = "#5B5564";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();

      // Column shaft
      ctx.fillStyle = "#766F82";
      ctx.fillRect(16, 17, 12, 12);
      ctx.strokeRect(16, 17, 12, 12);

      // Slanted burgundy Ammonomicon cover
      traceRoundedRect(ctx, 6, 6, 32, 16, 3);
      ctx.fillStyle = "#6E2C36";
      ctx.fill();
      ctx.stroke();

      // Open weathered parchment pages
      ctx.fillStyle = "#E4DEC8";
      ctx.fillRect(9, 8, 12, 11);
      ctx.fillRect(23, 8, 12, 11);
      ctx.fillStyle = "#8C7D68";
      ctx.fillRect(11, 11, 8, 1.5);
      ctx.fillRect(11, 14, 7, 1.5);
      ctx.fillRect(25, 11, 8, 1.5);
      ctx.fillRect(25, 14, 6, 1.5);

      // Gold spine & bookmark ribbon
      ctx.fillStyle = "#EAB308";
      ctx.fillRect(21, 7, 2, 14);
    },
  });
}

function createBreachCharOutlineCanvas(): Canvas {
  return createCrispCanvas({
    width: 44,
    height: 50,
    cache: true,
    draw(ctx) {
      drawPixelFrame(ctx, 4, 4, 36, 42, {
        fill: "rgba(255, 255, 255, 0)",
        border: "#FFFFFF",
        notch: 4,
        borderWidth: 2,
      });
    },
  });
}

function createPooledSlot(name: string, z: number): PooledSlot {
  const actor = new Actor({
    name,
    pos: vec(PARK_X, PARK_Y),
    z,
    collisionType: CollisionType.PreventCollision,
  });
  actor.graphics.isVisible = false;
  stripUnusedActorComponents(actor);

  const slot: PooledSlot = {
    actor,
    poolable: null as unknown as PoolableComponent,
    graphicCategory: "",
    graphicId: "",
    graphicPose: "",
    graphicAnimStep: -1,
    graphicFlash: false,
    graphicWidth: DEFAULT_BOSS_SPRITE_W,
    graphicHeight: DEFAULT_BOSS_SPRITE_H,
    posX: PARK_X,
    posY: PARK_Y,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    opacity: 1,
    z,
  };

  const poolable = new PoolableComponent(() => {
    poolable.inPool = true;
    actor.graphics.isVisible = false;
    if (slot.posX !== PARK_X || slot.posY !== PARK_Y) {
      slot.posX = PARK_X;
      slot.posY = PARK_Y;
      actor.pos.setTo(PARK_X, PARK_Y);
    }
    if (slot.rotation !== 0) {
      slot.rotation = 0;
      actor.rotation = 0;
    }
    if (slot.scaleX !== 1 || slot.scaleY !== 1) {
      slot.scaleX = 1;
      slot.scaleY = 1;
      actor.scale.setTo(1, 1);
    }
    if (slot.opacity !== 1) {
      slot.opacity = 1;
      actor.graphics.opacity = 1;
    }
  });
  poolable.inPool = true;
  actor.addComponent(poolable);
  (slot as { poolable: PoolableComponent }).poolable = poolable;

  return slot;
}

/**
 * Syncs all world entities (6-way directional Gungeoneer with 4-frame walk, multi-frame
 * directional dodge roll, pitfall shrink, recoil & charge-glow depth-sorted gun; Junior II
 * Corgi with idle/run/bark/dig; all 22 Gundead & 9 Bosses with attack/special poses, Jammed
 * crimson aura, and tumbling × _ × corpses; tables, Mimic-blinking chests, shrines, NPCs,
 * hooded chest statues, oil/typed breakables, thrown spinning guns, Hegemony gems, casings,
 * batched shadows/auras, and Walkable Breach cast/props) using chunked lazy-growing actor pools
 * with persistent `GraphicsComponent`s parked offscreen and zero per-frame allocations.
 */
export class GungeonEntityRenderer {
  private readonly scene: Scene;
  private readonly atlas: GungeonSpriteAtlas;
  private readonly extAtlas: ExtendedSpriteAtlas;

  private readonly shadowActor: Actor;
  private shadowVisible = false;
  private readonly shadowVecPool = new VecPool(MAX_SHADOWS);
  private readonly shadows: readonly ShadowRecord[];
  private shadowCount = 0;

  private readonly auraActor: Actor;
  private auraVisible = false;
  private readonly auraVecPool = new VecPool(MAX_AURAS * 8);
  private readonly auras: readonly AuraRecord[];
  private auraCount = 0;
  private readonly bossScaleScratch = { sx: 1, sy: 1 };

  private readonly gunGlowActor: Actor;
  private gunGlowVisible = false;
  private readonly gunGlowVecPool = new VecPool(4);
  private gunGlowX = 0;
  private gunGlowY = 0;
  private gunGlowRatio = 0;
  private gunGlowStyle: "cyan" | "gold" | "fire" = "cyan";
  private gunGlowZ = Z_GUN_GLOW;

  private readonly playerActor: Actor;
  private readonly playerTransform: ActorTransformCache;
  private playerGraphicIndex = -1;

  private readonly gunActor: Actor;
  private readonly gunTransform: ActorTransformCache;
  private gunArtId: GunId | "" = "";

  private readonly companionActor: Actor;
  private readonly companionTransform: ActorTransformCache;
  private companionGraphicIndex = -1;

  private readonly selectionOutlineActor: Actor;
  private readonly outlineTransform: ActorTransformCache;
  private outlineCategory: OutlineTargetCategory | "" = "";
  private outlineFrameName = "";
  private readonly outlineTarget: OutlineTarget = {
    category: "prop",
    frameName: "",
    x: PARK_X,
    y: PARK_Y,
    scaleX: 1,
    scaleY: 1,
    z: Z_PICKUP - 0.5,
  };
  private hasOutlineTarget = false;

  private readonly enemyPool: ActorPool;
  private readonly enemyGunPool: ActorPool;
  private readonly corpsePool: ActorPool;
  private readonly propPool: ActorPool;
  private readonly pickupPool: ActorPool;
  private readonly projectilePool: ActorPool;
  private readonly casingPool: ActorPool;
  private readonly breachCastPool: ActorPool;

  private readonly playerGraphicCache: (Graphic | undefined)[] = new Array<Graphic | undefined>(
    256,
  );
  private readonly companionGraphicCache: (Graphic | undefined)[] = new Array<Graphic | undefined>(
    8,
  );
  private readonly propGraphicCache = new Map<string, Graphic>();
  private readonly gunGraphicCache = new Map<GunId, Graphic>();
  private readonly passiveGraphicCache = new Map<PassiveId | "junk", Graphic>();
  private readonly activeGraphicCache = new Map<ActiveItemId, Graphic>();
  private readonly pickupGraphicCache = new Map<string, Graphic>();
  private readonly outlineGraphicCache = new Map<string, Graphic>();
  private readonly enemyGraphicCache = new Map<string, Graphic>();
  private readonly corpseGraphicCache = new Map<EnemyKind | BossKind, Graphic>();
  private readonly specialBulletCache = new Map<string, Canvas>();
  private breachLecternGraphic: Canvas | null = null;
  private breachCharOutlineGraphic: Canvas | null = null;

  private inBreachMode: boolean | null = null;
  private lastBreachX = BREACH_DEFAULT_PLAYER_X;
  private lastBreachY = BREACH_DEFAULT_PLAYER_Y;
  private lastBreachInitialized = false;
  private disposed = false;

  constructor(scene: Scene, atlas: GungeonSpriteAtlas) {
    this.scene = scene;
    this.atlas = atlas;
    this.extAtlas = atlas;

    this.shadows = Array.from({ length: MAX_SHADOWS }, () => ({ x: 0, y: 0, radius: 0 }));
    this.shadowActor = new Actor({
      name: "gungeon-entity-shadows",
      pos: vec(0, 0),
      z: Z_SHADOWS,
      collisionType: CollisionType.PreventCollision,
    });
    this.shadowActor.graphics.isVisible = false;
    stripUnusedActorComponents(this.shadowActor);
    this.shadowActor.graphics.localBounds = BoundingBox.fromDimension(2000, 2000, vec(0, 0));
    this.shadowActor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
      this.drawShadows(ctx);
    };
    this.scene.add(this.shadowActor);

    this.auras = Array.from({ length: MAX_AURAS }, () => ({
      kind: "jammed",
      x: 0,
      y: 0,
      radius: 0,
      phase: 0,
    }));
    this.auraActor = new Actor({
      name: "gungeon-entity-auras",
      pos: vec(0, 0),
      z: Z_AURA,
      collisionType: CollisionType.PreventCollision,
    });
    this.auraActor.graphics.isVisible = false;
    stripUnusedActorComponents(this.auraActor);
    this.auraActor.graphics.localBounds = BoundingBox.fromDimension(2000, 2000, vec(0, 0));
    this.auraActor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
      this.drawAuras(ctx);
    };
    this.scene.add(this.auraActor);

    this.gunGlowActor = new Actor({
      name: "gungeon-gun-charge-glow",
      pos: vec(0, 0),
      z: Z_GUN_GLOW,
      collisionType: CollisionType.PreventCollision,
    });
    this.gunGlowActor.graphics.isVisible = false;
    stripUnusedActorComponents(this.gunGlowActor);
    this.gunGlowActor.graphics.localBounds = BoundingBox.fromDimension(2000, 2000, vec(0, 0));
    this.gunGlowActor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
      this.drawGunChargeGlow(ctx);
    };
    this.scene.add(this.gunGlowActor);

    this.playerActor = new Actor({
      name: "gungeon-player",
      pos: vec(PARK_X, PARK_Y),
      z: Z_PLAYER,
      collisionType: CollisionType.PreventCollision,
    });
    this.playerActor.graphics.isVisible = false;
    stripUnusedActorComponents(this.playerActor);
    this.playerTransform = createTransformCache(Z_PLAYER, false);
    this.scene.add(this.playerActor);

    this.gunActor = new Actor({
      name: "gungeon-player-gun",
      pos: vec(PARK_X, PARK_Y),
      z: Z_PLAYER_GUN_SOUTH,
      collisionType: CollisionType.PreventCollision,
    });
    this.gunActor.graphics.isVisible = false;
    stripUnusedActorComponents(this.gunActor);
    this.gunTransform = createTransformCache(Z_PLAYER_GUN_SOUTH, false);
    this.scene.add(this.gunActor);

    this.companionActor = new Actor({
      name: "gungeon-companion",
      pos: vec(PARK_X, PARK_Y),
      z: Z_COMPANION,
      collisionType: CollisionType.PreventCollision,
    });
    this.companionActor.graphics.isVisible = false;
    stripUnusedActorComponents(this.companionActor);
    this.companionTransform = createTransformCache(Z_COMPANION, false);
    this.scene.add(this.companionActor);

    this.selectionOutlineActor = new Actor({
      name: "gungeon-interact-outline",
      pos: vec(PARK_X, PARK_Y),
      z: Z_PICKUP - 0.5,
      collisionType: CollisionType.PreventCollision,
    });
    this.selectionOutlineActor.graphics.isVisible = false;
    stripUnusedActorComponents(this.selectionOutlineActor);
    this.outlineTransform = createTransformCache(Z_PICKUP - 0.5, false);
    this.scene.add(this.selectionOutlineActor);

    this.enemyPool = this.createPool(
      "gungeon-enemy",
      ENEMY_INITIAL_SIZE,
      ENEMY_MAX_SIZE,
      ENEMY_GROW_CHUNK,
      Z_ENEMY,
    );
    this.enemyGunPool = this.createPool(
      "gungeon-eweapon",
      ENEMY_GUN_INITIAL_SIZE,
      ENEMY_GUN_MAX_SIZE,
      ENEMY_GUN_GROW_CHUNK,
      Z_ENEMY_GUN_SOUTH,
    );
    this.corpsePool = this.createPool(
      "gungeon-corpse",
      CORPSE_INITIAL_SIZE,
      CORPSE_MAX_SIZE,
      CORPSE_GROW_CHUNK,
      Z_CORPSE,
    );
    this.propPool = this.createPool(
      "gungeon-prop",
      PROP_INITIAL_SIZE,
      PROP_MAX_SIZE,
      PROP_GROW_CHUNK,
      Z_PROP_SOLID,
    );
    this.pickupPool = this.createPool(
      "gungeon-pickup",
      PICKUP_INITIAL_SIZE,
      PICKUP_MAX_SIZE,
      PICKUP_GROW_CHUNK,
      Z_PICKUP,
    );
    this.projectilePool = this.createPool(
      "gungeon-projectile",
      PROJECTILE_INITIAL_SIZE,
      PROJECTILE_MAX_SIZE,
      PROJECTILE_GROW_CHUNK,
      Z_PROJECTILE,
    );
    this.casingPool = this.createPool(
      "gungeon-casing",
      CASING_INITIAL_SIZE,
      CASING_MAX_SIZE,
      CASING_GROW_CHUNK,
      Z_CASING,
    );
    this.breachCastPool = this.createPool(
      "gungeon-breach-cast",
      BREACH_CAST_INITIAL_SIZE,
      BREACH_CAST_MAX_SIZE,
      BREACH_CAST_GROW_CHUNK,
      Z_ENEMY,
    );
  }

  sync(sim: GungeonSimulation, nearestPrompt?: InteractPrompt | null): void;
  sync(sim: GungeonSimulation, timeSec: number, nearestPrompt?: InteractPrompt | null): void;
  sync(
    sim: GungeonSimulation,
    timeSecOrPrompt?: number | InteractPrompt | null,
    nearestPrompt?: InteractPrompt | null,
  ): void {
    if (this.disposed) {
      return;
    }

    if (sim.phase === "select") {
      if (this.inBreachMode !== true) {
        this.inBreachMode = true;
        this.lastBreachInitialized = false;
        this.releaseDungeonOnlyPools();
        hideCachedActor(this.gunActor, this.gunTransform);
        this.setGunGlowVisible(false);
        this.setShadowVisible(true);
      }
      this.shadowCount = 0;
      this.auraCount = 0;
      this.hasOutlineTarget = false;
      this.syncBreach(sim);
      this.syncSelectionOutline();
      this.setAuraVisible(this.auraCount > 0);
      return;
    }

    if (this.inBreachMode !== false) {
      this.inBreachMode = false;
      this.lastBreachInitialized = false;
      this.releasePoolTail(this.breachCastPool, 0);
      this.setShadowVisible(true);
    }

    this.shadowCount = 0;
    this.auraCount = 0;
    this.hasOutlineTarget = false;

    let prompt: InteractPrompt | null;
    if (sim.phase !== "playing") {
      prompt = null;
    } else if (typeof timeSecOrPrompt === "number") {
      prompt = nearestPrompt !== undefined ? nearestPrompt : sim.getNearestInteractPrompt();
    } else if (timeSecOrPrompt !== undefined) {
      prompt = timeSecOrPrompt;
    } else {
      prompt = sim.getNearestInteractPrompt();
    }

    this.syncPlayer(sim);
    this.syncCompanion(sim);
    this.syncProps(sim, prompt);
    this.syncPickups(sim, prompt);
    this.syncSelectionOutline();
    this.syncEnemies(sim);
    this.syncCorpses(sim);
    this.syncProjectiles(sim);
    this.syncCasings(sim);
    this.setAuraVisible(this.auraCount > 0);
  }

  forceRefreshSprites(): void {
    if (this.disposed) {
      return;
    }
    this.clearGraphicCaches();
    this.playerGraphicIndex = -1;
    this.gunArtId = "";
    this.companionGraphicIndex = -1;
    this.outlineCategory = "";
    this.outlineFrameName = "";
    this.resetPoolKeys(this.enemyPool);
    this.resetPoolKeys(this.enemyGunPool);
    this.resetPoolKeys(this.corpsePool);
    this.resetPoolKeys(this.propPool);
    this.resetPoolKeys(this.pickupPool);
    this.resetPoolKeys(this.breachCastPool);
  }

  clearScratch(): void {
    this.shadowCount = 0;
    this.auraCount = 0;
    this.hasOutlineTarget = false;
    this.setAuraVisible(false);
    this.setGunGlowVisible(false);
    hideCachedActor(this.companionActor, this.companionTransform);
    hideCachedActor(this.selectionOutlineActor, this.outlineTransform);
    this.releaseDungeonOnlyPools();
    this.releasePoolTail(this.propPool, 0);
    this.releasePoolTail(this.breachCastPool, 0);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.hideWorldActors();
    this.shadowActor.graphics.onPostDraw = null;
    this.auraActor.graphics.onPostDraw = null;
    this.gunGlowActor.graphics.onPostDraw = null;

    const allActors: Actor[] = [
      this.shadowActor,
      this.auraActor,
      this.gunGlowActor,
      this.playerActor,
      this.gunActor,
      this.companionActor,
      this.selectionOutlineActor,
    ];
    for (const pool of [
      this.enemyPool,
      this.enemyGunPool,
      this.corpsePool,
      this.propPool,
      this.pickupPool,
      this.projectilePool,
      this.casingPool,
      this.breachCastPool,
    ]) {
      for (const slot of pool.slots) {
        allActors.push(slot.actor);
      }
    }

    detachNonLabelGraphics(allActors);
    for (const actor of allActors) {
      if (!actor.isKilled) {
        this.scene.remove(actor);
      }
    }

    this.clearGraphicCaches();
  }

  private releaseDungeonOnlyPools(): void {
    this.releasePoolTail(this.enemyPool, 0);
    this.releasePoolTail(this.enemyGunPool, 0);
    this.releasePoolTail(this.corpsePool, 0);
    this.releasePoolTail(this.pickupPool, 0);
    this.releasePoolTail(this.projectilePool, 0);
    this.releasePoolTail(this.casingPool, 0);
  }

  private hideWorldActors(): void {
    this.clearScratch();
    this.setShadowVisible(false);
    hideCachedActor(this.playerActor, this.playerTransform);
    hideCachedActor(this.gunActor, this.gunTransform);
  }

  private setShadowVisible(visible: boolean): void {
    if (this.shadowVisible !== visible) {
      this.shadowVisible = visible;
      this.shadowActor.graphics.isVisible = visible;
    }
  }

  private setAuraVisible(visible: boolean): void {
    if (this.auraVisible !== visible) {
      this.auraVisible = visible;
      this.auraActor.graphics.isVisible = visible;
    }
  }

  private setGunGlowVisible(visible: boolean): void {
    if (this.gunGlowVisible !== visible) {
      this.gunGlowVisible = visible;
      this.gunGlowActor.graphics.isVisible = visible;
    }
  }

  private clearGraphicCaches(): void {
    this.playerGraphicCache.fill(undefined);
    this.companionGraphicCache.fill(undefined);
    this.propGraphicCache.clear();
    this.gunGraphicCache.clear();
    this.passiveGraphicCache.clear();
    this.activeGraphicCache.clear();
    this.pickupGraphicCache.clear();
    this.outlineGraphicCache.clear();
    this.enemyGraphicCache.clear();
    this.corpseGraphicCache.clear();
    this.specialBulletCache.clear();
    this.breachLecternGraphic = null;
    this.breachCharOutlineGraphic = null;
  }

  private createPool(
    prefix: string,
    initialSize: number,
    maxSize: number,
    growChunk: number,
    defaultZ: number,
  ): ActorPool {
    const slots: PooledSlot[] = [];
    for (let i = 0; i < initialSize; i += 1) {
      const slot = createPooledSlot(`${prefix}-${String(i)}`, defaultZ);
      this.scene.add(slot.actor);
      slots.push(slot);
    }
    return {
      prefix,
      defaultZ,
      maxSize,
      growChunk,
      slots,
      activeCount: 0,
    };
  }

  private acquirePoolSlot(pool: ActorPool, index: number): PooledSlot | null {
    if (index >= pool.maxSize) {
      return null;
    }
    if (index >= pool.slots.length) {
      const targetLen = Math.min(
        pool.maxSize,
        Math.max(index + 1, pool.slots.length + Math.max(1, pool.growChunk)),
      );
      for (let i = pool.slots.length; i < targetLen; i += 1) {
        const slot = createPooledSlot(`${pool.prefix}-${String(i)}`, pool.defaultZ);
        this.scene.add(slot.actor);
        pool.slots.push(slot);
      }
    }
    const slot = pool.slots[index];
    if (!slot) {
      return null;
    }
    this.activateSlot(slot);
    return slot;
  }

  private resetPoolKeys(pool: ActorPool): void {
    for (const slot of pool.slots) {
      slot.graphicCategory = "";
      slot.graphicId = "";
      slot.graphicPose = "";
      slot.graphicAnimStep = -1;
      slot.graphicFlash = false;
    }
  }

  private pushShadow(x: number, y: number, radius: number): void {
    if (
      this.shadowCount >= MAX_SHADOWS ||
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(radius) ||
      radius <= 0
    ) {
      return;
    }
    const entry = this.shadows[this.shadowCount];
    if (!entry) {
      return;
    }
    entry.x = x;
    entry.y = y;
    entry.radius = radius;
    this.shadowCount += 1;
  }

  private pushAura(kind: AuraKind, x: number, y: number, radius: number, phase: number): void {
    if (
      this.auraCount >= MAX_AURAS ||
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(radius) ||
      radius <= 0
    ) {
      return;
    }
    const entry = this.auras[this.auraCount];
    if (!entry) {
      return;
    }
    entry.kind = kind;
    entry.x = x;
    entry.y = y;
    entry.radius = radius;
    entry.phase = phase;
    this.auraCount += 1;
  }

  private drawShadows(ctx: ExcaliburGraphicsContext): void {
    if (this.shadowCount === 0) {
      return;
    }
    this.shadowVecPool.reset();
    const invScaleY = 1 / SHADOW_SCALE_Y;
    ctx.save();
    ctx.scale(1, SHADOW_SCALE_Y);
    for (let i = 0; i < this.shadowCount; i += 1) {
      const s = this.shadows[i];
      if (!s) {
        continue;
      }
      ctx.drawCircle(this.shadowVecPool.next(s.x, s.y * invScaleY), s.radius, COLOR_SHADOW);
    }
    ctx.restore();
  }

  private drawAuras(ctx: ExcaliburGraphicsContext): void {
    if (this.auraCount === 0) {
      return;
    }
    this.auraVecPool.reset();
    for (let i = 0; i < this.auraCount; i += 1) {
      const a = this.auras[i];
      if (!a) {
        continue;
      }
      const pulse = 1 + Math.sin(a.phase * 8) * 0.08;
      switch (a.kind) {
        case "jammed": {
          const r = a.radius * pulse;
          ctx.drawCircle(this.auraVecPool.next(a.x, a.y), r * 1.18, COLOR_JAMMED_DARK);
          ctx.drawCircle(this.auraVecPool.next(a.x, a.y), r * 0.88, COLOR_JAMMED_CRIMSON);
          // 3 orbiting cursed crimson embers
          for (let e = 0; e < 3; e += 1) {
            const ang = a.phase * 3.4 + (e * Math.PI * 2) / 3;
            const ex = a.x + Math.cos(ang) * r * 0.92;
            const ey = a.y + Math.sin(ang) * r * 0.72;
            ctx.drawCircle(this.auraVecPool.next(ex, ey), 2.8, COLOR_JAMMED_EMBER);
          }
          break;
        }
        case "chill": {
          ctx.drawCircle(this.auraVecPool.next(a.x, a.y), a.radius * pulse, COLOR_CHILL_HALO);
          break;
        }
        case "petrify": {
          ctx.drawCircle(this.auraVecPool.next(a.x, a.y), a.radius * pulse, COLOR_PETRIFY_RING);
          break;
        }
        case "dragun-heart": {
          const beatCycle = (a.phase * 2.4) % 1;
          const lub = Math.exp(-(((beatCycle - 0.15) / 0.08) ** 2));
          const dub = Math.exp(-(((beatCycle - 0.34) / 0.09) ** 2)) * 0.65;
          const beat = Math.max(lub, dub);
          const r = a.radius * (1 + beat * 0.24 + Math.sin(a.phase * 11) * 0.05);
          ctx.drawCircle(this.auraVecPool.next(a.x, a.y), r * 1.38, COLOR_HEART_OUTER);
          ctx.drawCircle(this.auraVecPool.next(a.x, a.y), r * 0.96, COLOR_HEART_MID);
          ctx.drawCircle(this.auraVecPool.next(a.x, a.y), r * 0.52, COLOR_HEART_CORE);
          for (let e = 0; e < 4; e += 1) {
            const ang = a.phase * 2.8 + (e * Math.PI) / 2;
            const rise = ((a.phase * 1.8 + e * 0.25) % 1) * r * 0.85;
            const ex = a.x + Math.cos(ang) * r * 0.88;
            const ey = a.y + Math.sin(ang) * r * 0.42 - rise * 0.55;
            ctx.drawCircle(this.auraVecPool.next(ex, ey), 2.6 + beat * 1.2, COLOR_HEART_EMBER);
          }
          break;
        }
        case "fuse": {
          const jitterX = Math.sin(a.phase * 38) * 2.2;
          const jitterY = Math.cos(a.phase * 44) * 2.2;
          ctx.drawCircle(
            this.auraVecPool.next(a.x + jitterX, a.y + jitterY),
            a.radius * (0.9 + Math.sin(a.phase * 28) * 0.22),
            COLOR_FUSE_SPARK,
          );
          ctx.drawCircle(
            this.auraVecPool.next(a.x + jitterX, a.y + jitterY),
            a.radius * 0.45,
            COLOR_FUSE_CORE,
          );
          break;
        }
        case "breach-orb": {
          const r = a.radius * (1 + Math.sin(a.phase * 3.2) * 0.06);
          ctx.drawCircle(this.auraVecPool.next(a.x, a.y), r, COLOR_BREACH_ORB_OUTER);
          ctx.drawCircle(this.auraVecPool.next(a.x, a.y), r * 0.56, COLOR_BREACH_ORB_INNER);
          break;
        }
        case "breach-door": {
          const r = a.radius * (1 + Math.sin(a.phase * 5.2) * 0.08);
          ctx.drawCircle(this.auraVecPool.next(a.x, a.y), r, COLOR_BREACH_DOOR_GLOW);
          break;
        }
      }
    }
  }

  private drawGunChargeGlow(ctx: ExcaliburGraphicsContext): void {
    if (this.gunGlowRatio <= 0) {
      return;
    }
    this.gunGlowVecPool.reset();
    const outerColor =
      this.gunGlowStyle === "gold"
        ? COLOR_CHARGE_GOLD_OUTER
        : this.gunGlowStyle === "fire"
          ? COLOR_CHARGE_FIRE_OUTER
          : COLOR_CHARGE_CYAN_OUTER;
    const coreColor =
      this.gunGlowStyle === "gold"
        ? COLOR_CHARGE_GOLD_CORE
        : this.gunGlowStyle === "fire"
          ? COLOR_CHARGE_FIRE_CORE
          : COLOR_CHARGE_CYAN_CORE;
    const outerR = 5 + this.gunGlowRatio * 10;
    const coreR = 2.5 + this.gunGlowRatio * 4.8;
    ctx.drawCircle(this.gunGlowVecPool.next(this.gunGlowX, this.gunGlowY), outerR, outerColor);
    ctx.drawCircle(this.gunGlowVecPool.next(this.gunGlowX, this.gunGlowY), coreR, coreColor);
  }

  private activateSlot(slot: PooledSlot): void {
    if (slot.poolable.inPool) {
      slot.poolable.inPool = false;
      slot.actor.graphics.isVisible = true;
    }
  }

  private applySlotTransform(
    slot: PooledSlot,
    x: number,
    y: number,
    scaleX: number,
    scaleY: number,
    rotation: number,
    opacity: number,
    z: number,
  ): void {
    if (slot.z !== z) {
      slot.z = z;
      slot.actor.z = z;
    }
    if (slot.posX !== x || slot.posY !== y) {
      slot.posX = x;
      slot.posY = y;
      slot.actor.pos.setTo(x, y);
    }
    if (slot.rotation !== rotation) {
      slot.rotation = rotation;
      slot.actor.rotation = rotation;
    }
    if (slot.scaleX !== scaleX || slot.scaleY !== scaleY) {
      slot.scaleX = scaleX;
      slot.scaleY = scaleY;
      slot.actor.scale.setTo(scaleX, scaleY);
    }
    if (slot.opacity !== opacity) {
      slot.opacity = opacity;
      slot.actor.graphics.opacity = opacity;
    }
  }

  private releasePoolTail(pool: ActorPool, fromIndex: number): void {
    const end = Math.min(pool.activeCount, pool.slots.length);
    for (let i = fromIndex; i < end; i += 1) {
      const slot = pool.slots[i];
      if (slot && !slot.poolable.inPool) {
        releaseEntity(slot.actor);
      }
    }
    pool.activeCount = fromIndex;
  }

  private recordOutlineTarget(
    category: OutlineTargetCategory,
    frameName: string,
    x: number,
    y: number,
    scaleX: number,
    scaleY: number,
    z: number,
  ): void {
    this.outlineTarget.category = category;
    this.outlineTarget.frameName = frameName;
    this.outlineTarget.x = x;
    this.outlineTarget.y = y;
    this.outlineTarget.scaleX = scaleX;
    this.outlineTarget.scaleY = scaleY;
    this.outlineTarget.z = z;
    this.hasOutlineTarget = true;
  }

  private recordSlotOutlineTarget(
    slot: PooledSlot,
    x: number,
    y: number,
    scaleX: number,
    scaleY: number,
    z: number,
  ): void {
    if (isOutlineSheetCategory(slot.graphicCategory)) {
      this.recordOutlineTarget(slot.graphicCategory, slot.graphicId, x, y, scaleX, scaleY, z);
    }
  }

  private syncSelectionOutline(): void {
    if (!this.hasOutlineTarget) {
      hideCachedActor(this.selectionOutlineActor, this.outlineTransform);
      return;
    }
    const t = this.outlineTarget;
    if (t.category !== this.outlineCategory || t.frameName !== this.outlineFrameName) {
      this.outlineCategory = t.category;
      this.outlineFrameName = t.frameName;
      if (t.category === "breach-char") {
        this.breachCharOutlineGraphic ??= createBreachCharOutlineCanvas();
        this.selectionOutlineActor.graphics.use(this.breachCharOutlineGraphic);
      } else {
        const cacheKey = `${t.category}|${t.frameName}`;
        let graphic = this.outlineGraphicCache.get(cacheKey);
        if (!graphic) {
          graphic = this.atlas.getSelectionOutlineGraphic(t.category, t.frameName);
          this.outlineGraphicCache.set(cacheKey, graphic);
        }
        this.selectionOutlineActor.graphics.use(graphic);
      }
    }
    applyCachedActorState(
      this.selectionOutlineActor,
      this.outlineTransform,
      t.x,
      t.y,
      t.scaleX,
      t.scaleY,
      0,
      0.96,
      t.z,
    );
  }

  private resolvePlayerGraphic(
    gungeoneerId: GungeoneerId,
    pose: number,
    animStep: number,
    flash: boolean,
  ): Graphic {
    const cacheIndex =
      (GUNGEONEER_INDEX[gungeoneerId] << 6) |
      ((pose & 7) << 3) |
      ((animStep & 3) << 1) |
      (flash ? 1 : 0);
    let graphic = this.playerGraphicCache[cacheIndex];
    if (graphic) {
      return graphic;
    }

    const frameGetter = this.extAtlas.getGungeoneerFrameGraphic;
    if (frameGetter) {
      let frameName: string;
      switch (pose) {
        case PLAYER_POSE_WALK_FRONT:
          frameName = `${gungeoneerId}-walk-f-${String(animStep & 3)}`;
          break;
        case PLAYER_POSE_WALK_SIDE:
          frameName = `${gungeoneerId}-walk-s-${String(animStep & 1)}`;
          break;
        case PLAYER_POSE_IDLE_BACK:
          frameName = `${gungeoneerId}-walk-b-${String(animStep & 1)}`;
          break;
        case PLAYER_POSE_WALK_BACK:
          frameName = `${gungeoneerId}-walk-b-${String(animStep & 3)}`;
          break;
        case PLAYER_POSE_ROLL_FRONT:
          frameName = `${gungeoneerId}-roll-f-${String(animStep & 1)}`;
          break;
        case PLAYER_POSE_ROLL_BACK:
          frameName = `${gungeoneerId}-roll-b-${String(animStep & 1)}`;
          break;
        default:
          frameName = `${gungeoneerId}-idle-${String(animStep & 1)}`;
          break;
      }
      graphic = frameGetter.call(this.extAtlas, frameName, flash);
    } else {
      const isRolling = pose === PLAYER_POSE_ROLL_FRONT || pose === PLAYER_POSE_ROLL_BACK;
      const facingNorth =
        pose === PLAYER_POSE_IDLE_BACK ||
        pose === PLAYER_POSE_WALK_BACK ||
        pose === PLAYER_POSE_ROLL_BACK;
      const facingSide = pose === PLAYER_POSE_WALK_SIDE;
      const facing6: Facing6 = facingNorth ? "n" : facingSide ? "se" : "s";
      const isMoving =
        pose === PLAYER_POSE_WALK_FRONT ||
        pose === PLAYER_POSE_WALK_SIDE ||
        pose === PLAYER_POSE_WALK_BACK;

      let sampleSec: number;
      if (pose === PLAYER_POSE_WALK_FRONT || pose === PLAYER_POSE_WALK_BACK) {
        sampleSec = WALK_4_SAMPLE_SECS[animStep & 3] ?? 0;
      } else if (pose === PLAYER_POSE_WALK_SIDE || isRolling) {
        sampleSec = (animStep & 1) === 0 ? 0 : 0.14;
      } else {
        sampleSec = (animStep & 1) === 0 ? 0 : 0.36;
      }

      graphic = this.extAtlas.getGungeoneerGraphic(
        gungeoneerId,
        isMoving,
        sampleSec,
        flash,
        facingNorth,
        isRolling,
        facing6,
      );
    }

    this.playerGraphicCache[cacheIndex] = graphic;
    return graphic;
  }

  private applyPropGraphic(slot: PooledSlot, artKey: PropArtKey): void {
    if (slot.graphicCategory !== "prop" || slot.graphicId !== artKey) {
      slot.graphicCategory = "prop";
      slot.graphicId = artKey;
      slot.graphicPose = "";
      slot.graphicAnimStep = 0;
      slot.graphicFlash = false;
      let graphic = this.propGraphicCache.get(artKey);
      if (!graphic) {
        graphic = this.extAtlas.getPropGraphic(artKey);
        this.propGraphicCache.set(artKey, graphic);
      }
      slot.actor.graphics.use(graphic);
    }
  }

  private applyLecternGraphic(slot: PooledSlot): void {
    if (slot.graphicCategory !== "lectern") {
      slot.graphicCategory = "lectern";
      slot.graphicId = "ammonomicon-lectern";
      slot.graphicPose = "";
      slot.graphicAnimStep = 0;
      slot.graphicFlash = false;
      this.breachLecternGraphic ??= createBreachLecternCanvas();
      slot.actor.graphics.use(this.breachLecternGraphic);
    }
  }

  private applyGunGraphic(slot: PooledSlot, gunId: GunId): void {
    if (slot.graphicCategory !== "gun" || slot.graphicId !== gunId) {
      slot.graphicCategory = "gun";
      slot.graphicId = gunId;
      slot.graphicPose = "";
      slot.graphicAnimStep = 0;
      slot.graphicFlash = false;
      let graphic = this.gunGraphicCache.get(gunId);
      if (!graphic) {
        graphic = this.extAtlas.getGunGraphic(gunId);
        this.gunGraphicCache.set(gunId, graphic);
      }
      slot.actor.graphics.use(graphic);
    }
  }

  private applyPassiveItemGraphic(slot: PooledSlot, passiveId: PassiveId | "junk"): void {
    if (slot.graphicCategory !== "passive" || slot.graphicId !== passiveId) {
      slot.graphicCategory = "passive";
      slot.graphicId = passiveId;
      slot.graphicPose = "";
      slot.graphicAnimStep = 0;
      slot.graphicFlash = false;
      let graphic = this.passiveGraphicCache.get(passiveId);
      if (!graphic) {
        graphic = this.extAtlas.getPassiveItemGraphic(passiveId);
        this.passiveGraphicCache.set(passiveId, graphic);
      }
      slot.actor.graphics.use(graphic);
    }
  }

  private applyActiveItemGraphic(slot: PooledSlot, activeId: ActiveItemId): void {
    if (slot.graphicCategory !== "active" || slot.graphicId !== activeId) {
      slot.graphicCategory = "active";
      slot.graphicId = activeId;
      slot.graphicPose = "";
      slot.graphicAnimStep = 0;
      slot.graphicFlash = false;
      let graphic = this.activeGraphicCache.get(activeId);
      if (!graphic) {
        graphic = this.extAtlas.getActiveItemGraphic(activeId);
        this.activeGraphicCache.set(activeId, graphic);
      }
      slot.actor.graphics.use(graphic);
    }
  }

  private applyPickupArtGraphic(slot: PooledSlot, pickupKey: PickupArtKey): void {
    if (slot.graphicCategory !== "pickup" || slot.graphicId !== pickupKey) {
      slot.graphicCategory = "pickup";
      slot.graphicId = pickupKey;
      slot.graphicPose = "";
      slot.graphicAnimStep = 0;
      slot.graphicFlash = false;
      let graphic = this.pickupGraphicCache.get(pickupKey);
      if (!graphic) {
        graphic = this.extAtlas.getPickupGraphic(pickupKey);
        this.pickupGraphicCache.set(pickupKey, graphic);
      }
      slot.actor.graphics.use(graphic);
    }
  }

  private applyCorpseGraphic(slot: PooledSlot, kind: EnemyKind | BossKind): void {
    if (slot.graphicCategory !== "corpse" || slot.graphicId !== kind) {
      slot.graphicCategory = "corpse";
      slot.graphicId = kind;
      slot.graphicPose = "";
      slot.graphicAnimStep = 0;
      slot.graphicFlash = false;
      let graphic = this.corpseGraphicCache.get(kind);
      if (!graphic) {
        const corpseGetter = this.extAtlas.getEnemyCorpseSprite;
        graphic = corpseGetter
          ? corpseGetter.call(this.extAtlas, kind)
          : createCorpseFallbackCanvas(kind);
        this.corpseGraphicCache.set(kind, graphic);
      }
      slot.actor.graphics.use(graphic);
    }
  }

  private syncBreach(sim: GungeonSimulation): void {
    const breach = sim.breach;

    const px = Number.isFinite(breach.x) ? breach.x : BREACH_DEFAULT_PLAYER_X;
    const py = Number.isFinite(breach.y) ? breach.y : BREACH_DEFAULT_PLAYER_Y;
    const animTime = Number.isFinite(breach.animTime) ? breach.animTime : sim.runTimeSec;

    let dx = 0;
    let dy = 0;
    if (this.lastBreachInitialized) {
      dx = px - this.lastBreachX;
      dy = py - this.lastBreachY;
    } else {
      this.lastBreachInitialized = true;
    }
    this.lastBreachX = px;
    this.lastBreachY = py;

    const isMoving = dx * dx + dy * dy > 0.04;
    const facingX = breach.facingX < 0 ? -1 : 1;

    let pose: number;
    let animStep: number;
    if (isMoving) {
      if (dy < -0.25 && Math.abs(dy) >= Math.abs(dx) * 0.55) {
        pose = PLAYER_POSE_WALK_BACK;
        animStep = Math.floor(Math.max(0, animTime) * 10) & 3;
      } else if (Math.abs(dy) < Math.abs(dx) * 0.35) {
        pose = PLAYER_POSE_WALK_SIDE;
        animStep = Math.floor(Math.max(0, animTime) * 8) & 1;
      } else {
        pose = PLAYER_POSE_WALK_FRONT;
        animStep = Math.floor(Math.max(0, animTime) * 10) & 3;
      }
    } else {
      pose = PLAYER_POSE_IDLE_FRONT;
      animStep = Math.floor(Math.max(0, animTime) * 3) & 1;
    }

    const playerKey =
      (GUNGEONEER_INDEX[sim.selectedGungeoneer] << 6) | ((pose & 7) << 3) | ((animStep & 3) << 1);
    if (playerKey !== this.playerGraphicIndex) {
      this.playerGraphicIndex = playerKey;
      const graphic = this.resolvePlayerGraphic(sim.selectedGungeoneer, pose, animStep, false);
      this.playerActor.graphics.use(graphic);
    }

    const hop = isMoving ? Math.abs(Math.sin(animTime * 11)) : 0;
    const bounceBias = isMoving ? hop * 2 - 1 : 0;
    const breachScaleX =
      PLAYER_BASE_SCALE * (isMoving ? 1 - bounceBias * 0.04 : 1 + Math.sin(animTime * 3.4) * 0.014);
    const breachScaleY =
      PLAYER_BASE_SCALE * (isMoving ? 1 + bounceBias * 0.04 : 1 - Math.sin(animTime * 3.4) * 0.014);
    applyCachedActorState(
      this.playerActor,
      this.playerTransform,
      px,
      py - 5 - hop * 2.6,
      facingX * breachScaleX,
      breachScaleY,
      0,
      1,
      Z_PLAYER,
    );
    this.pushShadow(px, py + 16, 16 - hop * 1.5);

    // Breach furniture & stations in propPool
    let propIdx = 0;

    // 1. Cozy Breach couches behind each of the 4 Gungeoneer lounge spots
    for (let i = 0; i < BREACH_CHAR_SPOTS.length; i += 1) {
      const spot = BREACH_CHAR_SPOTS[i];
      if (!spot) {
        continue;
      }
      const couchSlot = this.acquirePoolSlot(this.propPool, propIdx);
      if (!couchSlot) {
        break;
      }
      this.applyPropGraphic(couchSlot, "breach-couch");
      const couchX = spot.x;
      const couchY = spot.y - 16;
      const couchFlip = spot.x > BREACH_ROOM_WIDTH * 0.5 ? -1.16 : 1.16;
      this.applySlotTransform(couchSlot, couchX, couchY, couchFlip, 1.12, 0, 1, Z_TABLE_FLAT);
      this.pushShadow(couchX, couchY + 14, 24);
      propIdx += 1;
    }

    // 2. Central glowing Blue-Orb Table
    const orbSlot = this.acquirePoolSlot(this.propPool, propIdx);
    if (orbSlot) {
      this.applyPropGraphic(orbSlot, "breach-orb-table");
      this.applySlotTransform(
        orbSlot,
        BREACH_CENTER_TABLE_X,
        BREACH_CENTER_TABLE_Y - 4,
        1.48,
        1.48,
        0,
        1,
        Z_PROP_SOLID,
      );
      this.pushShadow(BREACH_CENTER_TABLE_X, BREACH_CENTER_TABLE_Y + 20, 38);
      this.pushAura("breach-orb", BREACH_CENTER_TABLE_X, BREACH_CENTER_TABLE_Y - 12, 34, animTime);
      propIdx += 1;
    }

    // 3. Ox & Cadence Hegemony Unlock Stand
    const oxSlot = this.acquirePoolSlot(this.propPool, propIdx);
    if (oxSlot) {
      this.applyPropGraphic(oxSlot, "breach-ox-stand");
      const oxX = BREACH_UNLOCK_STAND_POS.x;
      const oxY = BREACH_UNLOCK_STAND_POS.y - 4;
      this.applySlotTransform(oxSlot, oxX, oxY, 1.32, 1.32, 0, 1, Z_PROP_SOLID);
      this.pushShadow(oxX, BREACH_UNLOCK_STAND_POS.y + 18, 28);
      if (breach.nearbyUnlockStand) {
        this.recordOutlineTarget(
          "prop",
          "breach-ox-stand",
          oxX,
          oxY,
          1.32,
          1.32,
          Z_PROP_SOLID - 0.5,
        );
      }
      propIdx += 1;
    }

    // 4. Ammonomicon Lectern opposite Ox & Cadence
    const lecternSlot = this.acquirePoolSlot(this.propPool, propIdx);
    if (lecternSlot) {
      this.applyLecternGraphic(lecternSlot);
      this.applySlotTransform(
        lecternSlot,
        BREACH_LECTERN_X,
        BREACH_LECTERN_Y - 2,
        1.1,
        1.1,
        0,
        1,
        Z_PROP_SOLID,
      );
      this.pushShadow(BREACH_LECTERN_X, BREACH_LECTERN_Y + 18, 20);
      propIdx += 1;
    }

    this.releasePoolTail(this.propPool, propIdx);

    // 5. The 3 lounging unselected Gungeoneers around the Breach courtyard
    let castIdx = 0;
    for (let i = 0; i < BREACH_CHAR_SPOTS.length; i += 1) {
      const spot = BREACH_CHAR_SPOTS[i];
      if (!spot || spot.id === sim.selectedGungeoneer) {
        continue;
      }
      const slot = this.acquirePoolSlot(this.breachCastPool, castIdx);
      if (!slot) {
        break;
      }
      const idleStep = Math.floor(Math.max(0, animTime + i * 0.45) * 3) & 1;
      if (
        slot.graphicCategory !== "breach-char" ||
        slot.graphicId !== spot.id ||
        slot.graphicAnimStep !== idleStep
      ) {
        slot.graphicCategory = "breach-char";
        slot.graphicId = spot.id;
        slot.graphicPose = "idle";
        slot.graphicAnimStep = idleStep;
        slot.graphicFlash = false;
        const graphic = this.resolvePlayerGraphic(spot.id, PLAYER_POSE_IDLE_FRONT, idleStep, false);
        slot.actor.graphics.use(graphic);
      }

      const lookCenter = spot.x < BREACH_ROOM_WIDTH * 0.5 ? 1 : -1;
      const charY = spot.y - 5;
      this.applySlotTransform(
        slot,
        spot.x,
        charY,
        lookCenter * PLAYER_BASE_SCALE,
        PLAYER_BASE_SCALE,
        0,
        1,
        Z_ENEMY,
      );
      this.pushShadow(spot.x, spot.y + 16, 15);

      if (breach.nearbyGungeoneer === spot.id) {
        this.recordOutlineTarget(
          "breach-char",
          spot.id,
          spot.x,
          charY,
          lookCenter * PLAYER_BASE_SCALE,
          PLAYER_BASE_SCALE,
          Z_ENEMY - 0.5,
        );
      }
      castIdx += 1;
    }
    this.releasePoolTail(this.breachCastPool, castIdx);

    // 6. Junior II Corgi in Breach (trots with Hunter when selected, otherwise lounges by Hunter!)
    const hunterSpot = BREACH_CHAR_SPOTS[1];
    const dogX =
      sim.selectedGungeoneer === "hunter"
        ? px - facingX * 30
        : (hunterSpot ? hunterSpot.x : 310) + 34;
    const dogY =
      sim.selectedGungeoneer === "hunter" ? py + 8 : (hunterSpot ? hunterSpot.y : 395) + 6;
    const dogMode =
      sim.selectedGungeoneer === "hunter" && isMoving
        ? 1
        : breach.nearbyGungeoneer === "hunter"
          ? 2
          : 0;
    const dogStep = dogMode > 0 ? Math.floor(Math.max(0, animTime) * 7) & 1 : 0;
    this.applyCompanionGraphicState(dogMode, dogStep);
    const dogHop = dogMode === 1 ? Math.abs(Math.sin(animTime * 11)) * 3 : 0;
    applyCachedActorState(
      this.companionActor,
      this.companionTransform,
      dogX,
      dogY - 2 - dogHop,
      (sim.selectedGungeoneer === "hunter" ? facingX : 1) * 1.12,
      1.12,
      0,
      1,
      Z_COMPANION,
    );
    this.pushShadow(dogX, dogY + 10, 10);

    // 7. North Keep Archway glow when player approaches Keep entrance
    if (breach.nearKeepDoor) {
      this.pushAura("breach-door", BREACH_KEEP_DOOR_POS.x, BREACH_KEEP_DOOR_POS.y, 38, animTime);
    }
  }

  private syncPlayer(sim: GungeonSimulation): void {
    const p = sim.player;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      return;
    }

    const aimAngle = Number.isFinite(p.aimAngle) ? p.aimAngle : 0;
    const facing = computePlayerFacing6(aimAngle);
    const facingNorth = facing === "back-right" || facing === "back-left";
    const facingSide = facing === "side-right" || facing === "side-left";
    const facingFlipX =
      facing === "front-left" || facing === "side-left" || facing === "back-left" ? -1 : 1;

    const isMoving = Math.hypot(p.vx, p.vy) > 12;
    const rollingAirborne = p.isRolling && p.rollElapsedSec <= ROLL_IFRAME_SEC;
    const rollBack = p.rollDirY < -0.25;
    const flash = p.hitFlashSec > 0;

    let pose: number;
    let animStep: number;
    if (rollingAirborne) {
      const airborneT = Math.min(1, Math.max(0, p.rollElapsedSec / ROLL_IFRAME_SEC));
      pose = rollBack ? PLAYER_POSE_ROLL_BACK : PLAYER_POSE_ROLL_FRONT;
      animStep = airborneT < 0.5 ? 0 : 1;
    } else if (isMoving) {
      if (facingNorth) {
        pose = PLAYER_POSE_WALK_BACK;
        animStep = Math.floor(Math.max(0, p.animTime) * 10) & 3;
      } else if (facingSide) {
        pose = PLAYER_POSE_WALK_SIDE;
        animStep = Math.floor(Math.max(0, p.animTime) * 8) & 1;
      } else {
        pose = PLAYER_POSE_WALK_FRONT;
        animStep = Math.floor(Math.max(0, p.animTime) * 10) & 3;
      }
    } else {
      pose = facingNorth ? PLAYER_POSE_IDLE_BACK : PLAYER_POSE_IDLE_FRONT;
      animStep = Math.floor(Math.max(0, sim.runTimeSec) * 3) & 1;
    }

    const nextIndex =
      (GUNGEONEER_INDEX[p.gungeoneerId] << 6) |
      ((pose & 7) << 3) |
      ((animStep & 3) << 1) |
      (flash ? 1 : 0);
    if (nextIndex !== this.playerGraphicIndex) {
      this.playerGraphicIndex = nextIndex;
      const graphic = this.resolvePlayerGraphic(p.gungeoneerId, pose, animStep, flash);
      this.playerActor.graphics.use(graphic);
    }

    let yOffset = -4;
    let rotation = 0;
    let scaleX = 1;
    let scaleY = 1;
    let shadowRadius = 15;
    let playerOpacity = 1;

    // Animated pitfall shrink-and-spin into pit
    if (p.pitFallSec > 0) {
      const fallProgress = Math.max(0, Math.min(1, 1 - p.pitFallSec / PIT_FALL_DURATION_SEC));
      const pitScale = Math.max(0.12, 1 - fallProgress * 0.88);
      scaleX = pitScale;
      scaleY = pitScale;
      yOffset += fallProgress * 14;
      rotation = fallProgress * Math.PI * 2.2 * (p.facingX < 0 ? -1 : 1);
      playerOpacity = Math.max(0.08, 1 - fallProgress * 0.92);
      shadowRadius = Math.max(0, (1 - fallProgress * 1.5) * 14);
    } else if (p.isRolling) {
      const airborneT = Math.min(1, Math.max(0, p.rollElapsedSec / ROLL_IFRAME_SEC));
      if (p.rollElapsedSec <= ROLL_IFRAME_SEC) {
        // Directional airborne leap arc above grounded drop shadow (no 360° cutout spin!)
        const arc = Math.sin(airborneT * Math.PI);
        yOffset -= arc * 12;
        const dirSign = p.rollDirX < -0.1 ? -1 : 1;
        rotation = dirSign * (0.2 - airborneT * 0.32) + p.rollDirY * 0.12;
        scaleX = 1.07;
        scaleY = 0.93;
        shadowRadius = 15 - arc * 5;
      } else {
        const recoverT = Math.min(
          1,
          Math.max(
            0,
            (p.rollElapsedSec - ROLL_IFRAME_SEC) /
              Math.max(0.01, ROLL_DURATION_SEC - ROLL_IFRAME_SEC),
          ),
        );
        const squash = (1 - recoverT) * 0.14;
        scaleX = 1 + squash;
        scaleY = 1 - squash;
      }
    } else if (p.tableSliding) {
      yOffset -= 5;
      scaleX = 1.06;
      scaleY = 0.92;
      shadowRadius = 12;
    } else if (p.petrifiedSec > 0) {
      playerOpacity = 0.78;
    } else if (isMoving) {
      // Rhythmic 1.04x / 0.96x volume-preserving pixel-art hop squash-and-stretch
      const hop = Math.abs(Math.sin(p.animTime * 11));
      const bounceBias = hop * 2 - 1;
      yOffset -= hop * 2.6;
      scaleX = 1 - bounceBias * 0.04;
      scaleY = 1 + bounceBias * 0.04;
      shadowRadius = 15 - hop * 1.6;
    } else {
      const idleBreath = Math.sin(sim.runTimeSec * 3.4) * 0.015;
      scaleX = 1 + idleBreath;
      scaleY = 1 - idleBreath;
    }

    if (p.pitFallSec <= 0) {
      if (p.rageSec > 0 || p.tableRageSec > 0) {
        const ragePulse = 1.05 + Math.sin(sim.runTimeSec * 16) * 0.03;
        scaleX *= ragePulse;
        scaleY *= ragePulse;
      }
      const blinkDim =
        p.invulnSec > 0 && !p.isRolling && (Math.floor(sim.runTimeSec * 18) & 1) === 0;
      const leadShimmer = p.leadSkinSec > 0 ? 0.86 + Math.sin(sim.runTimeSec * 22) * 0.1 : 1;
      playerOpacity = blinkDim ? 0.52 : Math.min(playerOpacity, leadShimmer);
    }

    const spriteFlipX =
      p.isRolling && Math.abs(p.rollDirX) > 0.1 ? (p.rollDirX < 0 ? -1 : 1) : facingFlipX;

    applyCachedActorState(
      this.playerActor,
      this.playerTransform,
      p.x,
      p.y + yOffset - 1,
      spriteFlipX * scaleX * PLAYER_BASE_SCALE,
      scaleY * PLAYER_BASE_SCALE,
      rotation,
      playerOpacity,
      Z_PLAYER,
    );

    if (shadowRadius > 0.5) {
      this.pushShadow(p.x, p.y + 16, shadowRadius * 1.06);
    }

    // Hide held weapon while dodge-rolling or falling into a pit
    if (p.isRolling || p.pitFallSec > 0) {
      hideCachedActor(this.gunActor, this.gunTransform);
      this.setGunGlowVisible(false);
      return;
    }

    const activeSlot = sim.getActiveWeaponSlot();
    const gunId = activeSlot.gunId;
    if (gunId !== this.gunArtId) {
      this.gunArtId = gunId;
      let gunGraphic = this.gunGraphicCache.get(gunId);
      if (!gunGraphic) {
        gunGraphic = this.extAtlas.getGunGraphic(gunId);
        this.gunGraphicCache.set(gunId, gunGraphic);
      }
      this.gunActor.graphics.use(gunGraphic);
    }

    const gunDef = GUNS[gunId];
    const targetGunZ = facingNorth ? Z_PLAYER_GUN_NORTH : Z_PLAYER_GUN_SOUTH;
    const cosAim = Math.cos(aimAngle);
    const sinAim = Math.sin(aimAngle);

    // Punchy recoil kickback along -aimAngle + muzzle kick tilt + barrel squash/stretch pop
    const recoilKick = Number.isFinite(p.recoilKick) ? Math.max(0, Math.min(1, p.recoilKick)) : 0;
    const cooldownDur = Math.max(0.08, gunDef.fireCooldownSec);
    const cooldownElapsed = cooldownDur - Math.max(0, p.fireCooldownSec);
    const cooldownImpulse =
      p.fireCooldownSec > 0 && cooldownElapsed >= 0 && cooldownElapsed < 0.14
        ? 1 - cooldownElapsed / 0.14
        : 0;
    const recoilRatio = Math.min(1, Math.max(recoilKick, cooldownImpulse * 0.72));
    const recoilCurve = recoilRatio * (2 - recoilRatio);
    const heavyFactor = Math.max(0.75, Math.min(1.45, gunDef.shakeAmount / 4.2));
    const kickback = recoilCurve * 6.8 * heavyFactor;
    const facingSign = cosAim < 0 ? -1 : 1;
    const recoilTilt = -recoilCurve * 0.22 * heavyFactor * facingSign;
    const reloadTilt =
      p.isReloading && p.reloadDurationSec > 0.01
        ? Math.sin(Math.min(1, Math.max(0, p.reloadElapsedSec / p.reloadDurationSec)) * Math.PI) *
          0.22 *
          facingSign
        : 0;

    // Weapon charge / empty-gun throw charge ratio
    const directChargeRatio = (p as unknown as ChargeRatioAwarePlayer).chargeRatio;
    let chargeRatio = 0;
    if (typeof directChargeRatio === "number" && Number.isFinite(directChargeRatio)) {
      chargeRatio = Math.max(0, Math.min(1, directChargeRatio));
    } else if (p.chargeSec > 0) {
      const maxCharge = gunDef.chargeSec ?? 0.65;
      chargeRatio = Math.min(1, p.chargeSec / Math.max(0.1, maxCharge));
    } else if (p.emptyThrowChargeSec > 0) {
      chargeRatio = Math.min(1, p.emptyThrowChargeSec / EMPTY_THROW_CHARGE_SEC);
    }

    const chargePull = chargeRatio * 2.5;
    const chargeJitter = chargeRatio >= 0.9 ? Math.sin(sim.runTimeSec * 52) * 1.1 * chargeRatio : 0;
    const gunScale =
      PLAYER_GUN_BASE_SCALE *
      (chargeRatio > 0
        ? 1 + chargeRatio * 0.1 + Math.sin(sim.runTimeSec * 24) * 0.03 * chargeRatio
        : 1);
    const gunScaleX = gunScale * (1 - recoilCurve * 0.08);
    const gunScaleY = gunScale * (1 + recoilCurve * 0.07);
    const orbitDist = 15.5 - kickback - chargePull;
    const gunAnchorY = facingNorth ? p.y - 2 : p.y + 3;
    const gunX = p.x + cosAim * orbitDist + chargeJitter;
    const gunY = gunAnchorY + sinAim * orbitDist;

    applyCachedActorState(
      this.gunActor,
      this.gunTransform,
      gunX,
      gunY,
      gunScaleX,
      facingSign * gunScaleY,
      aimAngle + recoilTilt + reloadTilt,
      playerOpacity,
      targetGunZ,
    );

    if (chargeRatio > 0.02) {
      this.gunGlowX = gunX + cosAim * 12;
      this.gunGlowY = gunY + sinAim * 12;
      this.gunGlowRatio = chargeRatio;
      this.gunGlowStyle =
        p.emptyThrowChargeSec > 0 || gunId === "casey"
          ? "gold"
          : gunDef.beamElement === "fire"
            ? "fire"
            : "cyan";
      const glowZ = targetGunZ + 0.3;
      if (this.gunGlowZ !== glowZ) {
        this.gunGlowZ = glowZ;
        this.gunGlowActor.z = glowZ;
      }
      this.setGunGlowVisible(true);
    } else {
      this.gunGlowRatio = 0;
      this.setGunGlowVisible(false);
    }
  }

  private applyCompanionGraphicState(dogMode: number, animStep: number): void {
    const nextIndex = ((dogMode & 3) << 1) | (animStep & 1);
    if (nextIndex === this.companionGraphicIndex) {
      return;
    }
    this.companionGraphicIndex = nextIndex;
    let graphic = this.companionGraphicCache[nextIndex];
    if (!graphic) {
      if (dogMode === 3) {
        graphic = this.extAtlas.getPickupGraphic(animStep === 0 ? "dog-dig" : "dog-run");
      } else if (dogMode === 2) {
        graphic = this.extAtlas.getPickupGraphic(animStep === 0 ? "dog-bark" : "dog-idle");
      } else {
        const sampleSec = animStep === 0 ? 0 : 0.16;
        graphic = this.extAtlas.getCompanionGraphic(dogMode === 1, sampleSec);
      }
      this.companionGraphicCache[nextIndex] = graphic;
    }
    this.companionActor.graphics.use(graphic);
  }

  private syncCompanion(sim: GungeonSimulation): void {
    const dog = sim.companion;
    if (!dog || !Number.isFinite(dog.x) || !Number.isFinite(dog.y)) {
      hideCachedActor(this.companionActor, this.companionTransform);
      return;
    }

    const dx = sim.player.x - dog.x;
    const dy = sim.player.y - dog.y;
    const running = dx * dx + dy * dy > 54 * 54;
    // 0 = idle, 1 = run, 2 = bark, 3 = dig
    const dogMode = dog.digging ? 3 : dog.barkTimerSec > 0 ? 2 : running ? 1 : 0;
    const animStep = dogMode > 0 ? Math.floor(Math.max(0, dog.animTime) * 8) & 1 : 0;
    this.applyCompanionGraphicState(dogMode, animStep);

    const hop =
      dogMode === 1
        ? Math.abs(Math.sin(dog.animTime * 12)) * 3.5
        : dogMode === 2
          ? Math.abs(Math.sin(dog.animTime * 16)) * 2.6
          : 0;
    const digTilt = dogMode === 3 ? Math.sin(dog.animTime * 22) * 0.18 : 0;
    const flipX = dog.facingX < 0 ? -1 : 1;
    applyCachedActorState(
      this.companionActor,
      this.companionTransform,
      dog.x,
      dog.y - 2 - hop,
      flipX * 1.15,
      1.15,
      digTilt,
      1,
      Z_COMPANION,
    );
    this.pushShadow(dog.x, dog.y + 10, 11);
  }

  private syncProps(sim: GungeonSimulation, prompt: InteractPrompt | null): void {
    const room = sim.getCurrentRoom();
    let idx = 0;

    // 1. Tables (upright vertical & horizontal sprites — zero 90-degree rotation bug!)
    const tables = room.tables;
    for (let i = 0; i < tables.length; i += 1) {
      const table = tables[i];
      if (!table || table.broken) {
        continue;
      }
      const slot = this.acquirePoolSlot(this.propPool, idx);
      if (!slot) {
        break;
      }
      const isVertical = table.orientation === "vertical";
      const artKey = isVertical
        ? table.flipped
          ? "table-flipped-vert"
          : "table-flat-vert"
        : table.flipped
          ? "table-flipped"
          : "table-flat";
      this.applyPropGraphic(slot, artKey);

      const targetZ = table.flipped ? Z_PROP_SOLID : Z_TABLE_FLAT;
      let sx = 1.58;
      let sy = 1.12;
      if (isVertical) {
        sx = table.flipped && table.flipDir === "west" ? -1.22 : 1.22;
        sy = 1.72;
        this.pushShadow(table.x, table.y + 25, 22);
      } else {
        this.pushShadow(table.x, table.y + 15, 32);
      }
      const opacity = table.flipped && table.hp < table.maxHp * 0.45 ? 0.88 : 1;
      this.applySlotTransform(slot, table.x, table.y, sx, sy, 0, opacity, targetZ);

      if (prompt?.kind === "table" && prompt.targetId === table.id) {
        this.recordOutlineTarget("prop", artKey, table.x, table.y, sx, sy, targetZ - 0.5);
      }
      idx += 1;
    }

    // 2. Chests (tier-matched closed/open chests, Mimic breathing/blink tell, burning fuse spark!)
    const chests = room.chests;
    for (let i = 0; i < chests.length; i += 1) {
      const chest = chests[i];
      if (!chest || chest.broken) {
        continue;
      }
      const slot = this.acquirePoolSlot(this.propPool, idx);
      if (!slot) {
        break;
      }

      const isMimicTell = !chest.opened && chest.isMimic && !chest.mimicRevealed;
      const mimicBlink = isMimicTell && (sim.runTimeSec + chest.id * 0.7) % 3.4 < 0.24;
      const artKey = chest.opened
        ? CHEST_OPEN_ART_BY_RARITY[chest.rarity]
        : mimicBlink
          ? "chest-mimic-blink"
          : CHEST_ART_BY_RARITY[chest.rarity];
      this.applyPropGraphic(slot, artKey);

      let sx = 1.36;
      let sy = 1.36;
      let jitterX = 0;
      if (isMimicTell) {
        const breathe = 1 + Math.sin(sim.runTimeSec * 3.2 + chest.id) * 0.032;
        sx *= breathe;
        sy /= Math.sqrt(breathe);
      }
      if (!chest.opened && chest.fuseTimerSec > 0 && !chest.fuseDoused) {
        if (chest.fuseTimerSec < 2.2) {
          jitterX = Math.sin(sim.runTimeSec * 44 + chest.id) * 1.4;
        }
        this.pushAura("fuse", chest.x + 18, chest.y - 16, 7.5, sim.runTimeSec + chest.id);
      }

      const cy = chest.y - 4;
      const opacity = chest.jammed ? 0.72 : 1;
      this.applySlotTransform(slot, chest.x + jitterX, cy, sx, sy, 0, opacity, Z_PROP_SOLID);
      this.pushShadow(chest.x, chest.y + 16, 26);

      if (prompt?.kind === "chest" && prompt.targetId === chest.id) {
        this.recordOutlineTarget("prop", artKey, chest.x, cy, sx, sy, Z_PROP_SOLID - 0.5);
      }
      idx += 1;
    }

    // 3. Chest Room hooded acolyte statues flanking the chest dais (ref-08)
    if (room.kind === "chest") {
      const statueY = room.height * 0.5 - 52;
      const leftX = room.width * 0.5 - 116;
      const rightX = room.width * 0.5 + 116;
      const leftSlot = this.acquirePoolSlot(this.propPool, idx);
      if (leftSlot) {
        this.applyPropGraphic(leftSlot, "chest-statue");
        this.applySlotTransform(leftSlot, leftX, statueY, 1.18, 1.18, 0, 1, Z_PROP_SOLID);
        this.pushShadow(leftX, statueY + 20, 19);
        idx += 1;
      }
      const rightSlot = this.acquirePoolSlot(this.propPool, idx);
      if (rightSlot) {
        this.applyPropGraphic(rightSlot, "chest-statue");
        this.applySlotTransform(rightSlot, rightX, statueY, -1.18, 1.18, 0, 1, Z_PROP_SOLID);
        this.pushShadow(rightX, statueY + 20, 19);
        idx += 1;
      }
    }

    // 4. Shrines (Dice, Angel, Cleanse)
    const shrines = room.shrines;
    for (let i = 0; i < shrines.length; i += 1) {
      const shrine = shrines[i];
      if (!shrine) {
        continue;
      }
      const slot = this.acquirePoolSlot(this.propPool, idx);
      if (!slot) {
        break;
      }
      const artKey =
        shrine.kind === "dice"
          ? "shrine-dice"
          : shrine.kind === "angel"
            ? "shrine-angel"
            : "shrine-cleanse";
      this.applyPropGraphic(slot, artKey);
      const sy = shrine.y - 6;
      const opacity = shrine.used ? 0.62 : 1;
      this.applySlotTransform(slot, shrine.x, sy, 1.3, 1.3, 0, opacity, Z_PROP_SOLID);
      this.pushShadow(shrine.x, shrine.y + 18, 24);

      if (prompt?.kind === "shrine" && prompt.targetId === shrine.id) {
        this.recordOutlineTarget("prop", artKey, shrine.x, sy, 1.3, 1.3, Z_PROP_SOLID - 0.5);
      }
      idx += 1;
    }

    // 5. Special Room NPCs (Sell Creep & Cursula)
    const npcs = room.npcs;
    for (let i = 0; i < npcs.length; i += 1) {
      const npc = npcs[i];
      if (!npc) {
        continue;
      }
      const slot = this.acquirePoolSlot(this.propPool, idx);
      if (!slot) {
        break;
      }
      const artKey = npc.kind === "sell-creep" ? "npc-sell-creep" : "npc-cursula";
      this.applyPropGraphic(slot, artKey);
      const bob = Math.sin(sim.runTimeSec * 2.6 + npc.id) * 1.4;
      const ny = npc.y - 4 + bob;
      this.applySlotTransform(slot, npc.x, ny, 1.26, 1.26, 0, 1, Z_BELLO);
      this.pushShadow(npc.x, npc.y + 16, 20);

      if (
        (prompt?.kind === "npc-sell" || prompt?.kind === "npc-cursula") &&
        prompt.targetId === npc.id
      ) {
        this.recordOutlineTarget("prop", artKey, npc.x, ny, 1.26, 1.26, Z_BELLO - 0.5);
      }
      idx += 1;
    }

    // 6. Typed Breakables (barrel / oil barrel, barrel-explosive, barrel-water, barrel-poison, crate, pot)
    const breakables = room.breakables;
    for (let i = 0; i < breakables.length; i += 1) {
      const breakable = breakables[i];
      if (!breakable || breakable.broken) {
        continue;
      }
      const slot = this.acquirePoolSlot(this.propPool, idx);
      if (!slot) {
        break;
      }
      const artKey: PropArtKey = breakable.kind;
      this.applyPropGraphic(slot, artKey);
      const scale = breakable.kind === "pot" ? 1.04 : 1.12;
      this.applySlotTransform(slot, breakable.x, breakable.y - 3, scale, scale, 0, 1, Z_BARREL);
      this.pushShadow(breakable.x, breakable.y + 15, breakable.kind === "pot" ? 14 : 17);
      idx += 1;
    }

    // 7. Heart Dispenser (Shop & Boss rooms)
    if (room.hasHeartDispenser) {
      const dispSlot = this.acquirePoolSlot(this.propPool, idx);
      if (dispSlot) {
        const dispX = HEART_DISPENSER_X;
        const dispY = room.kind === "boss" ? HEART_DISPENSER_BOSS_Y : HEART_DISPENSER_SHOP_Y;
        this.applyPropGraphic(dispSlot, "heart-dispenser");
        const dy = dispY - 4;
        this.applySlotTransform(dispSlot, dispX, dy, 1.08, 1.08, 0, 1, Z_PROP_SOLID);
        this.pushShadow(dispX, dispY + 13, 18);

        if (prompt?.kind === "heart-dispenser") {
          this.recordOutlineTarget(
            "prop",
            "heart-dispenser",
            dispX,
            dy,
            1.08,
            1.08,
            Z_PROP_SOLID - 0.5,
          );
        }
        idx += 1;
      }
    }

    // 8. Bello shopkeeper NPC (chunky presence behind counter like ref-04; angry w/ shotgun when retaliating)
    if (room.kind === "shop") {
      const belloSlot = this.acquirePoolSlot(this.propPool, idx);
      if (belloSlot) {
        const belloKey = sim.belloStrikes >= 2 || sim.belloShopClosed ? "bello-angry" : "bello";
        this.applyPropGraphic(belloSlot, belloKey);
        const bx = Math.round(room.width * 0.5);
        const by = Math.round(TILE_SIZE * 2.98 + Math.sin(sim.runTimeSec * 2.4) * 1.2);
        this.applySlotTransform(belloSlot, bx, by, 1.58, 1.58, 0, 1, Z_BELLO);
        this.pushShadow(bx, Math.round(TILE_SIZE * 3.38), 27);
        idx += 1;
      }
    }

    // 9. Shop & Cursula NPC merchandise
    const showMerchandise =
      (room.kind === "shop" && !sim.belloShopClosed) ||
      (room.kind === "npc" && room.shopItems.length > 0);
    if (showMerchandise) {
      const shopItems = room.shopItems;
      for (let i = 0; i < shopItems.length; i += 1) {
        const item = shopItems[i];
        if (!item || item.purchased) {
          continue;
        }
        const slot = this.acquirePoolSlot(this.propPool, idx);
        if (!slot) {
          break;
        }
        this.applyShopItemGraphic(slot, item);
        const bob = Math.sin(sim.runTimeSec * 4 + item.id) * 2.5;
        const iy = item.y - 4 + bob;
        const scale = item.kind === "gun" ? 1.22 : 1.24;
        this.applySlotTransform(slot, item.x, iy, scale, scale, 0, 1, Z_PICKUP);
        this.pushShadow(item.x, item.y + 13, 15);

        if (prompt?.kind === "shop" && prompt.targetId === item.id) {
          this.recordSlotOutlineTarget(slot, item.x, iy, scale, scale, Z_PICKUP - 0.5);
        }
        idx += 1;
      }
    }

    this.releasePoolTail(this.propPool, idx);
  }

  private applyShopItemGraphic(slot: PooledSlot, item: ShopItemState): void {
    if (item.kind === "gun") {
      this.applyGunGraphic(slot, item.gunId ?? "ak-47");
      return;
    }

    if (item.kind === "passive") {
      this.applyPassiveItemGraphic(slot, item.passiveId ?? "fat-bullets");
      return;
    }

    if (item.kind === "active") {
      this.applyActiveItemGraphic(slot, item.activeItemId ?? "molotov");
      return;
    }

    const pickupKey =
      item.kind === "heart"
        ? "heart-full"
        : item.kind === "heart-half"
          ? "heart-half"
          : item.kind === "armor"
            ? "armor"
            : item.kind === "blank"
              ? "blank"
              : item.kind === "ammo"
                ? "ammo-box"
                : "key";
    this.applyPickupArtGraphic(slot, pickupKey);
  }

  private syncPickups(sim: GungeonSimulation, prompt: InteractPrompt | null): void {
    const pickups = sim.getCurrentRoom().pickups;
    let idx = 0;

    for (let i = 0; i < pickups.length; i += 1) {
      const pickup = pickups[i];
      if (!pickup || pickup.collected) {
        continue;
      }
      const slot = this.acquirePoolSlot(this.pickupPool, idx);
      if (!slot) {
        break;
      }
      this.applyPickupGraphic(slot, pickup);

      const rawKind: string = pickup.kind;
      const isCasing = rawKind === "casing";
      const isHegemony = rawKind === "hegemony-credit" || rawKind === "hegemony";
      const bob = isCasing ? 0 : Math.sin(pickup.ageSec * 5 + pickup.id) * 2.5;
      const py = pickup.y + bob;
      const scale = isCasing
        ? 0.78
        : rawKind === "master-round"
          ? 1.25
          : rawKind === "gun-drop"
            ? 1.12
            : rawKind === "junk"
              ? 0.92
              : isHegemony
                ? 1.12 + Math.sin(pickup.ageSec * 7 + pickup.id) * 0.05
                : 1.08;
      this.applySlotTransform(slot, pickup.x, py, scale, scale, 0, 1, Z_PICKUP);
      this.pushShadow(pickup.x, pickup.y + 11, isCasing ? 7 : 12);

      if (prompt?.kind === "pickup" && prompt.targetId === pickup.id) {
        this.recordSlotOutlineTarget(slot, pickup.x, py, scale, scale, Z_PICKUP - 0.5);
      }
      idx += 1;
    }

    this.releasePoolTail(this.pickupPool, idx);
  }

  private applyPickupGraphic(slot: PooledSlot, pickup: PickupState): void {
    if (pickup.kind === "gun-drop") {
      this.applyGunGraphic(slot, pickup.gunId ?? "ak-47");
      return;
    }

    if (pickup.kind === "passive-drop") {
      this.applyPassiveItemGraphic(slot, pickup.passiveId ?? "fat-bullets");
      return;
    }

    if (pickup.kind === "active-drop") {
      this.applyActiveItemGraphic(slot, pickup.activeItemId ?? "molotov");
      return;
    }

    if (pickup.kind === "junk") {
      this.applyPropGraphic(slot, "junk");
      return;
    }

    this.applyPickupArtGraphic(slot, pickup.kind);
  }

  private resolveEnemyOrBossGraphic(
    enemy: EnemyState,
    pose: string,
    animStep: number,
    flash: boolean,
  ): Graphic {
    const sampleSec = getEnemyAnimSampleSec(enemy, animStep);
    const attacking = pose === "attack";
    const isNamedSpecial = pose !== "walk" && pose !== "attack";

    if (enemy.isBoss) {
      const bossFrameGetter = this.extAtlas.getBossFrameGraphic;
      if (bossFrameGetter) {
        if (isNamedSpecial) {
          return bossFrameGetter.call(this.extAtlas, pose, flash);
        }
        if (attacking) {
          return bossFrameGetter.call(this.extAtlas, `${enemy.kind}-attack`, flash);
        }
      }
      const bossPose: BossSpritePose =
        pose === "gatling-gull-leap"
          ? "leap"
          : pose === "cannonbalrog-ball"
            ? "ball"
            : pose === "high-dragun-heart"
              ? "heart"
              : attacking
                ? "attack"
                : "walk";
      return this.extAtlas.getBossGraphic(enemy.kind as BossKind, flash, sampleSec, bossPose);
    }

    const enemyFrameGetter = this.extAtlas.getEnemyFrameGraphic;
    if (enemyFrameGetter) {
      if (isNamedSpecial) {
        return enemyFrameGetter.call(this.extAtlas, pose, flash);
      }
      if (attacking) {
        return enemyFrameGetter.call(this.extAtlas, `${enemy.kind}-attack`, flash);
      }
    }
    const enemyPose: EnemySpritePose =
      pose === "lead-maiden-closed"
        ? "closed"
        : pose === "shelleton-skull"
          ? "skull"
          : attacking
            ? "attack"
            : "walk";
    return this.extAtlas.getEnemyGraphic(enemy.kind as EnemyKind, sampleSec, flash, enemyPose);
  }

  private syncEnemies(sim: GungeonSimulation): void {
    const enemies = sim.enemies;
    let idx = 0;
    let gunIdx = 0;

    for (let i = 0; i < enemies.length; i += 1) {
      const enemy = enemies[i];
      if (!enemy || !enemy.alive) {
        continue;
      }
      const slot = this.acquirePoolSlot(this.enemyPool, idx);
      if (!slot) {
        break;
      }

      const category: SlotGraphicCategory = enemy.isBoss ? "boss" : "enemy";
      const pose = resolveEnemyPose(enemy);
      const animStep = pose === "walk" ? getEnemyAnimStep(enemy) : 0;
      const flash = enemy.hitFlashSec > 0;
      if (
        slot.graphicCategory !== category ||
        slot.graphicId !== enemy.kind ||
        slot.graphicPose !== pose ||
        slot.graphicAnimStep !== animStep ||
        slot.graphicFlash !== flash
      ) {
        slot.graphicCategory = category;
        slot.graphicId = enemy.kind;
        slot.graphicPose = pose;
        slot.graphicAnimStep = animStep;
        slot.graphicFlash = flash;
        const cacheKey = `${category}|${enemy.kind}|${pose}|${String(animStep)}|${flash ? "1" : "0"}`;
        let graphic = this.enemyGraphicCache.get(cacheKey);
        if (!graphic) {
          graphic = this.resolveEnemyOrBossGraphic(enemy, pose, animStep, flash);
          this.enemyGraphicCache.set(cacheKey, graphic);
        }
        slot.graphicWidth =
          Number.isFinite(graphic.width) && graphic.width > 0
            ? graphic.width
            : DEFAULT_BOSS_SPRITE_W;
        slot.graphicHeight =
          Number.isFinite(graphic.height) && graphic.height > 0
            ? graphic.height
            : DEFAULT_BOSS_SPRITE_H;
        slot.actor.graphics.use(graphic);
      }

      const bossProfile =
        enemy.isBoss && isBossKind(enemy.kind)
          ? resolveBossScaleInto(
              enemy.kind,
              slot.graphicWidth,
              slot.graphicHeight,
              this.bossScaleScratch,
            )
          : null;

      let targetZ = enemy.isBoss ? Z_BOSS : Z_ENEMY;
      let xOffset = 0;
      let yOffset = bossProfile ? bossProfile.yOffset : -4;
      let rotation = 0;
      let scaleXMag = bossProfile
        ? this.bossScaleScratch.sx
        : enemy.kind === "mini-blobulon"
          ? MINI_BLOBULON_SCALE
          : enemy.kind === "beadie"
            ? BEADIE_SCALE
            : enemy.kind === "gun-nut"
              ? GUN_NUT_SCALE
              : enemy.kind === "red-shotgun" || enemy.kind === "blue-shotgun"
                ? SHOTGUN_KIN_SCALE
                : ENEMY_BASE_SCALE;
      let scaleYMag = bossProfile ? this.bossScaleScratch.sy : scaleXMag;
      let opacity = 1;
      const baseShadowR = bossProfile
        ? bossProfile.shadowRadius
        : enemy.kind === "mini-blobulon"
          ? 10
          : enemy.kind === "beadie"
            ? 11
            : enemy.kind === "gun-nut"
              ? 18
              : 15;
      let shadowR = baseShadowR;
      const isMoving = enemy.vx * enemy.vx + enemy.vy * enemy.vy > 100;

      // Special boss & Gundead animation kinematics
      if (enemy.kind === "gatling-gull" && enemy.airborneSec > 0) {
        const dur = enemy.airborneDurationSec > 0.001 ? enemy.airborneDurationSec : 0.72;
        const leapT = Math.max(0, Math.min(1, 1 - enemy.airborneSec / dur));
        const arc = Math.sin(leapT * Math.PI);
        yOffset -= arc * 96;
        targetZ = Z_BOSS + 4;
        scaleXMag *= 1 + arc * 0.14;
        scaleYMag *= 1 + arc * 0.14;
        shadowR = Math.max(16, baseShadowR * (1 - arc * 0.46));
      } else if (enemy.kind === "kill-pillar" && enemy.airborneSec > 0) {
        const dur = enemy.airborneDurationSec > 0.001 ? enemy.airborneDurationSec : 0.58;
        const leapT = Math.max(0, Math.min(1, 1 - enemy.airborneSec / dur));
        const arc = Math.sin(leapT * Math.PI);
        yOffset -= arc * 68;
        targetZ = Z_BOSS + 3;
        scaleXMag *= 1 - arc * 0.06;
        scaleYMag *= 1 + arc * 0.08;
        shadowR = Math.max(16, baseShadowR * (1 - arc * 0.42));
      } else if (enemy.kind === "gorgun" && enemy.airborneSec > 0) {
        const dur = enemy.airborneDurationSec > 0.001 ? enemy.airborneDurationSec : 0.85;
        const diveT = Math.max(0, Math.min(1, 1 - enemy.airborneSec / dur));
        const diveArc = Math.sin(diveT * Math.PI);
        opacity = Math.max(0.14, 1 - diveArc * 0.86);
        yOffset += diveArc * 14;
        scaleXMag *= 1 - diveArc * 0.22;
        scaleYMag *= 1 - diveArc * 0.22;
        shadowR = baseShadowR * (0.76 + diveArc * 0.34);
      } else if (enemy.kind === "cannonbalrog" && enemy.shellClosed) {
        if (enemy.stunSec <= 0) {
          const spinDir = enemy.chargeDirX < 0 ? -1 : 1;
          rotation = sim.runTimeSec * 14 * spinDir;
        }
        if (enemy.darknessSec > 0) {
          opacity = 0.24 + Math.sin(sim.runTimeSec * 12) * 0.08;
        }
      } else if (enemy.kind === "high-dragun") {
        if (enemy.heartExposedSec > 0) {
          const beatCycle = (sim.runTimeSec * 2.4) % 1;
          const lub = Math.exp(-(((beatCycle - 0.15) / 0.08) ** 2));
          const dub = Math.exp(-(((beatCycle - 0.34) / 0.09) ** 2)) * 0.65;
          const pulse = Math.max(lub, dub);
          scaleXMag *= 1 + pulse * 0.075;
          scaleYMag *= 1 + pulse * 0.085;
          yOffset += 6;
          this.pushAura("dragun-heart", enemy.x, enemy.y + 12, 56, sim.runTimeSec);
        } else {
          const wingHover = Math.sin(enemy.animTime * 3.8);
          yOffset -= wingHover * 4.5;
          scaleXMag *= 1 + wingHover * 0.028;
          scaleYMag *= 1 - wingHover * 0.032;
          if (enemy.phase === 2) {
            this.pushAura("dragun-heart", enemy.x, enemy.y + 10, 36, sim.runTimeSec);
          }
        }
      } else if (enemy.kind === "lead-maiden" && enemy.shellClosed) {
        scaleXMag *= 0.96;
        scaleYMag *= 1.04;
      } else if (enemy.kind === "shelleton" && enemy.skullReviveSec > 0) {
        scaleXMag *= 0.84;
        scaleYMag *= 0.84;
        xOffset =
          Math.sin(sim.runTimeSec * 42 + enemy.id) * (enemy.skullReviveSec < 1.5 ? 2.8 : 1.3);
      } else if (enemy.kind === "rubber-kin" && enemy.dodgeRollSec > 0) {
        scaleXMag *= 1.18;
        scaleYMag *= 0.84;
        rotation = (enemy.chargeDirX >= 0 ? 1 : -1) * 0.22;
      } else if (enemy.kind === "pinhead" && enemy.telegraphSec > 0) {
        const swell = 1 + Math.sin(sim.runTimeSec * 36 + enemy.id) * 0.12;
        scaleXMag *= swell;
        scaleYMag *= swell;
        xOffset = Math.sin(sim.runTimeSec * 50 + enemy.id) * 1.8;
        this.pushAura("fuse", enemy.x, enemy.y - 18, 7, sim.runTimeSec + enemy.id);
      } else if (enemy.kind === "phaser-spider" && enemy.telegraphSec > 0) {
        opacity = 0.65 + Math.sin(sim.runTimeSec * 30 + enemy.id) * 0.25;
      } else if (enemy.kind === "dragun-knife") {
        rotation = enemy.x < sim.getCurrentRoom().width * 0.5 ? 0.16 : -0.16;
      } else if (enemy.dodgeRollSec > 0 && enemy.kind === "gun-cultist") {
        const t = Math.min(1, enemy.dodgeRollSec / 0.36);
        yOffset -= Math.sin(t * Math.PI) * 9;
        rotation = (enemy.dodgeDirX >= 0 ? 1 : -1) * 0.28;
      } else if (
        enemy.kind === "bullet-bat" ||
        enemy.kind === "bookllet" ||
        enemy.kind === "beadie" ||
        enemy.kind === "beholster"
      ) {
        const hover = Math.sin(enemy.animTime * 6 + enemy.id);
        yOffset -= 6 + hover * 4;
        if (enemy.kind === "beholster") {
          scaleXMag *= 1 + hover * 0.026;
          scaleYMag *= 1 - hover * 0.028;
        }
      } else if (bossProfile) {
        // Weighty idle breathing + stomping walk bounce for grounded bosses
        const breath = Math.sin(enemy.animTime * 3.8 + enemy.id);
        scaleXMag *= 1 + breath * 0.026;
        scaleYMag *= 1 - breath * 0.032;
        if (isMoving) {
          const stomp = Math.abs(Math.sin(enemy.animTime * 7.5 + enemy.id));
          const stompBias = stomp * 2 - 1;
          yOffset -= stomp * 2.4;
          scaleXMag *= 1 - stompBias * 0.025;
          scaleYMag *= 1 + stompBias * 0.025;
          shadowR = Math.max(18, baseShadowR - stomp * 2.2);
        }
      } else if (isMoving) {
        // Snappy 1.04x / 0.96x pixel-art walk squash-and-stretch hop for Gundead
        const hop = Math.abs(Math.sin(enemy.animTime * 9 + enemy.id));
        const bounceBias = hop * 2 - 1;
        yOffset -= hop * 2.5;
        scaleXMag *= 1 - bounceBias * 0.04;
        scaleYMag *= 1 + bounceBias * 0.04;
        shadowR = Math.max(8, baseShadowR - hop * 1.4);
      }

      // Expressive telegraph squash-windup -> stretch-attack anticipation
      if (enemy.telegraphSec > 0 && enemy.airborneSec <= 0) {
        if (bossProfile) {
          const teleDur = enemy.telegraphDurationSec > 0.01 ? enemy.telegraphDurationSec : 0.45;
          const teleProgress = Math.max(0, Math.min(1, 1 - enemy.telegraphSec / teleDur));
          if (teleProgress < 0.72) {
            const windup = Math.sin((teleProgress / 0.72) * (Math.PI * 0.5));
            scaleXMag *= 1 + 0.11 * windup;
            scaleYMag *= 1 - 0.1 * windup;
            yOffset += 4 * windup;
            xOffset += Math.sin(sim.runTimeSec * 52 + enemy.id) * 1.4 * windup;
          } else {
            const snap = (teleProgress - 0.72) / 0.28;
            scaleXMag *= 1 - 0.08 * snap;
            scaleYMag *= 1 + 0.13 * snap;
            yOffset -= 5 * snap;
          }
        } else if (enemy.kind !== "pinhead" && enemy.kind !== "phaser-spider") {
          scaleXMag *= 1.06;
          scaleYMag *= 0.94;
        }
      }

      // Crisp 1-frame impact punch layered with cached white silhouette hit-flash
      if (flash) {
        scaleXMag *= 1.05;
        scaleYMag *= 0.95;
      }

      if (enemy.stunSec > 0) {
        xOffset += Math.sin(sim.runTimeSec * 48 + enemy.id) * 2.5;
      }
      if (enemy.enraged) {
        const enragePulse = 1.07 + Math.sin(sim.runTimeSec * 14) * 0.04;
        scaleXMag *= enragePulse;
        scaleYMag *= enragePulse;
      }
      if (enemy.jammed) {
        const jamPulse = 1.04 + Math.sin(sim.runTimeSec * 10 + enemy.id) * 0.025;
        scaleXMag *= jamPulse;
        scaleYMag *= jamPulse;
        this.pushAura(
          "jammed",
          enemy.x,
          enemy.y + (enemy.isBoss ? 2 : 0),
          bossProfile ? bossProfile.auraRadius : 22,
          sim.runTimeSec + enemy.id * 0.37,
        );
      } else if (enemy.chillSec > 0) {
        this.pushAura(
          "chill",
          enemy.x,
          enemy.y,
          bossProfile ? bossProfile.auraRadius * 0.82 : 19,
          sim.runTimeSec + enemy.id,
        );
      }
      if (enemy.petrifyFlashSec > 0) {
        this.pushAura("petrify", enemy.x, enemy.y, 48, sim.runTimeSec * 2);
      }

      const flipX = enemy.facingX < 0 ? -1 : 1;
      this.applySlotTransform(
        slot,
        enemy.x + xOffset,
        enemy.y + yOffset,
        flipX * scaleXMag,
        scaleYMag,
        rotation,
        opacity,
        targetZ,
      );

      const shadowY = bossProfile ? enemy.y + bossProfile.shadowOffsetY : enemy.y + 15;
      this.pushShadow(enemy.x, shadowY, shadowR);

      // Held weapon orbiting ranged Gundead & Trigger Twins toward enemy.aimAngle
      const weaponVisual = ENEMY_WEAPON_BY_KIND[enemy.kind];
      if (weaponVisual && enemy.dodgeRollSec <= 0 && enemy.airborneSec <= 0) {
        const gunSlot = this.acquirePoolSlot(this.enemyGunPool, gunIdx);
        if (gunSlot) {
          this.applyGunGraphic(gunSlot, weaponVisual.gunId);
          const aim = Number.isFinite(enemy.aimAngle) ? enemy.aimAngle : 0;
          const cosA = Math.cos(aim);
          const sinA = Math.sin(aim);
          const aimingNorth = sinA < -0.25;
          const gunZ = enemy.isBoss
            ? aimingNorth
              ? Z_ENEMY_GUN_NORTH
              : Z_BOSS_GUN_SOUTH
            : aimingNorth
              ? Z_ENEMY_GUN_NORTH
              : Z_ENEMY_GUN_SOUTH;
          const telegraphPull = enemy.telegraphSec > 0 ? -2.5 : 0;
          const telegraphBoost = enemy.telegraphSec > 0 ? 1.12 : 1;
          const dist = weaponVisual.orbitDist + telegraphPull;
          const gs = weaponVisual.scale * telegraphBoost;
          this.applySlotTransform(
            gunSlot,
            enemy.x + xOffset + cosA * dist,
            enemy.y + (enemy.isBoss ? 2 : 3) + sinA * dist,
            gs,
            cosA < 0 ? -gs : gs,
            aim,
            opacity,
            gunZ,
          );
          gunIdx += 1;
        }
      }

      idx += 1;
    }

    this.releasePoolTail(this.enemyPool, idx);
    this.releasePoolTail(this.enemyGunPool, gunIdx);
  }

  private syncCorpses(sim: GungeonSimulation): void {
    const corpses: readonly CorpseState[] = sim.getCurrentRoom().corpses;
    let idx = 0;

    for (let i = 0; i < corpses.length; i += 1) {
      const corpse = corpses[i];
      if (!corpse || !Number.isFinite(corpse.x) || !Number.isFinite(corpse.y)) {
        continue;
      }
      const slot = this.acquirePoolSlot(this.corpsePool, idx);
      if (!slot) {
        break;
      }

      this.applyCorpseGraphic(slot, corpse.kind);
      const boss = isBossKind(corpse.kind);
      const scaleMag =
        corpse.kind === "mini-blobulon"
          ? MINI_BLOBULON_SCALE
          : corpse.kind === "beadie"
            ? BEADIE_SCALE
            : corpse.kind === "high-dragun"
              ? 1.42
              : boss
                ? 1.05
                : 1;
      const flipX = corpse.facingX < 0 ? -1 : 1;
      const opacity = corpse.ageSec > 24 ? Math.max(0.72, 1 - (corpse.ageSec - 24) * 0.04) : 1;
      this.applySlotTransform(
        slot,
        corpse.x,
        corpse.y,
        flipX * scaleMag,
        scaleMag,
        corpse.rotation,
        opacity,
        Z_CORPSE,
      );
      this.pushShadow(corpse.x, corpse.y + (boss ? 14 : 8), boss ? 22 : 12);
      idx += 1;
    }

    this.releasePoolTail(this.corpsePool, idx);
  }

  private getBulletGraphic(visual: ProjectileState["visual"]): Canvas {
    if (isBaseBulletArtKind(visual)) {
      return createBulletGraphic(visual);
    }
    let cached = this.specialBulletCache.get(visual);
    if (!cached) {
      const specialKind =
        visual === "enemy-jammed" || visual === "player-electric" || visual === "player-sword-beam"
          ? visual
          : "enemy-jammed";
      cached = createSpecialBulletCanvas(specialKind);
      this.specialBulletCache.set(visual, cached);
    }
    return cached;
  }

  private syncProjectiles(sim: GungeonSimulation): void {
    const projectiles = sim.projectiles;
    let idx = 0;

    for (let i = 0; i < projectiles.length; i += 1) {
      const proj = projectiles[i];
      if (!proj || !proj.alive) {
        continue;
      }
      const slot = this.acquirePoolSlot(this.projectilePool, idx);
      if (!slot) {
        break;
      }

      // Thrown spinning empty guns render the actual GunId sprite tumbling through the air!
      if (proj.visual === "player-thrown-gun") {
        this.applyGunGraphic(slot, proj.thrownGunId ?? "marine-sidearm");
        const spinDir = proj.vx < 0 ? -1 : 1;
        const spinRot = proj.ageSec * 18 * spinDir;
        this.applySlotTransform(slot, proj.x, proj.y, 1.05, 1.05, spinRot, 1, Z_PROJECTILE);
        this.pushShadow(proj.x, proj.y + 10, 10);
        idx += 1;
        continue;
      }

      if (slot.graphicCategory !== "bullet" || slot.graphicId !== proj.visual) {
        slot.graphicCategory = "bullet";
        slot.graphicId = proj.visual;
        slot.graphicPose = "";
        slot.graphicAnimStep = 0;
        slot.graphicFlash = false;
        slot.actor.graphics.use(this.getBulletGraphic(proj.visual));
      }

      if (isDirectionalPlayerBullet(proj.visual)) {
        const rotation = Math.atan2(proj.vy, proj.vx);
        const scale =
          proj.visual === "player-rocket"
            ? 1.12
            : proj.visual === "player-sword-beam"
              ? 1.18
              : Math.max(0.95, Math.min(1.65, proj.radius / 5));
        this.applySlotTransform(slot, proj.x, proj.y, scale, scale, rotation, 1, Z_PROJECTILE);
      } else {
        const baseR = proj.visual === "enemy-large" ? 10 : proj.visual === "enemy-jammed" ? 6 : 5.5;
        const baseScale = Math.max(0.92, Math.min(1.55, proj.radius / baseR));
        const pulse =
          1 + Math.sin(proj.ageSec * (proj.visual === "enemy-jammed" ? 20 : 16) + proj.id) * 0.07;
        const finalScale = baseScale * pulse;
        this.applySlotTransform(slot, proj.x, proj.y, finalScale, finalScale, 0, 1, Z_PROJECTILE);
      }
      idx += 1;
    }

    this.releasePoolTail(this.projectilePool, idx);
  }

  private syncCasings(sim: GungeonSimulation): void {
    const casings = sim.casings;
    let idx = 0;

    for (let i = 0; i < casings.length; i += 1) {
      const casing = casings[i];
      if (!casing) {
        continue;
      }
      const slot = this.acquirePoolSlot(this.casingPool, idx);
      if (!slot) {
        break;
      }

      if (slot.graphicCategory !== "casing" || slot.graphicId !== casing.kind) {
        slot.graphicCategory = "casing";
        slot.graphicId = casing.kind;
        slot.graphicPose = "";
        slot.graphicAnimStep = 0;
        slot.graphicFlash = false;
        slot.actor.graphics.use(createShellCasingGraphic(casing.kind));
      }

      this.applySlotTransform(
        slot,
        casing.x,
        casing.y,
        1,
        1,
        casing.rotation,
        computeCasingOpacity(casing.lifeSec),
        Z_CASING,
      );
      idx += 1;
    }

    this.releasePoolTail(this.casingPool, idx);
  }
}
