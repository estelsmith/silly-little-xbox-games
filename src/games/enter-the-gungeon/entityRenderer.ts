import {
  ActionsComponent,
  Actor,
  BodyComponent,
  BoundingBox,
  ColliderComponent,
  CollisionType,
  Color,
  GraphicsComponent,
  MotionComponent,
  vec,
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
import { VecPool } from "../../shared/vecPool.ts";
import {
  createBulletGraphic,
  createShellCasingGraphic,
  type BossArtKey,
  type EnemyArtKey,
  type GungeoneerArtKey,
  type GungeonSpriteAtlas,
  type GunArtKey,
  type OutlineSheetCategory,
  type PickupArtKey,
  type PropArtKey,
} from "./art.ts";
import {
  MAX_ACTIVE_ENEMIES,
  MAX_ACTIVE_PROJECTILES,
  MAX_FLOOR_CASINGS,
  MAX_ROOM_PICKUPS,
  ROLL_DURATION_SEC,
  ROLL_IFRAME_SEC,
  TILE_SIZE,
  WALL_MARGIN_TOP,
  WALL_MARGIN_X,
} from "./constants.ts";
import type { GungeonSimulation } from "./simulation.ts";
import type {
  ActiveItemId,
  ChestRarity,
  EnemyState,
  InteractPrompt,
  PassiveId,
  PickupState,
  ProjectileState,
  ShopItemState,
} from "./types.ts";

const PARK_X = -4000;
const PARK_Y = -4000;

const ENEMY_POOL_SIZE = MAX_ACTIVE_ENEMIES;
const ENEMY_GUN_INITIAL_SIZE = 10;
const ENEMY_GUN_GROW_CHUNK = 6;
const ENEMY_GUN_MAX_SIZE = MAX_ACTIVE_ENEMIES;
const PROP_INITIAL_SIZE = 16;
const PROP_GROW_CHUNK = 8;
const PROP_MAX_SIZE = 32;
const PICKUP_POOL_SIZE = MAX_ROOM_PICKUPS;
const PROJECTILE_POOL_SIZE = MAX_ACTIVE_PROJECTILES;
const CASING_POOL_SIZE = MAX_FLOOR_CASINGS;

const HEART_DISPENSER_X = WALL_MARGIN_X + 88;
const HEART_DISPENSER_BOSS_Y = WALL_MARGIN_TOP + 76;
const HEART_DISPENSER_SHOP_Y = WALL_MARGIN_TOP + 84;

const CASING_LIFE_SEC = 12;
const CASING_FADE_WINDOW_SEC = 2;
const CASING_MIN_OPACITY = 0.25;
const MINI_BLOBULON_SCALE = 0.62;

const Z_CASING = 4;
const Z_SHADOWS = 7;
const Z_TABLE_FLAT = 10;
const Z_BELLO = 11;
const Z_PICKUP = 12;
const Z_BARREL = 13;
const Z_PROP_SOLID = 14;
const Z_ENEMY_GUN_NORTH = 15;
const Z_ENEMY = 16;
const Z_ENEMY_GUN_SOUTH = 16.5;
const Z_BOSS = 17;
const Z_BOSS_GUN_SOUTH = 17.5;
const Z_COMPANION = 18;
const Z_PLAYER_GUN_NORTH = 19;
const Z_PLAYER = 20;
const Z_PLAYER_GUN_SOUTH = 21;
const Z_PROJECTILE = 26;

const SHADOW_SCALE_Y = 0.44;
const COLOR_SHADOW = Color.fromRGB(8, 6, 10, 0.46);
const MAX_SHADOWS = 128;

const GUNGEONEER_INDEX: Readonly<Record<GungeoneerArtKey, number>> = {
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
  readonly gunId: GunArtKey;
  readonly scale: number;
  readonly orbitDist: number;
}

const ENEMY_WEAPON_BY_KIND: Readonly<Partial<Record<EnemyState["kind"], EnemyWeaponVisual>>> = {
  "bullet-kin": { gunId: "rusty-sidearm", scale: 0.68, orbitDist: 13 },
  "red-shotgun": { gunId: "sawed-off", scale: 0.78, orbitDist: 15 },
  "blue-shotgun": { gunId: "shotgun-full", scale: 0.78, orbitDist: 15 },
  "gun-cultist": { gunId: "hexagun", scale: 0.72, orbitDist: 14 },
  "trigger-smiley": { gunId: "budget-revolver", scale: 1.08, orbitDist: 28 },
  "trigger-shades": { gunId: "shotgun-full", scale: 1.08, orbitDist: 28 },
};

type SlotGraphicCategory =
  "" | "prop" | "gun" | "passive" | "active" | "pickup" | "enemy" | "boss" | "bullet" | "casing";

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
  graphicAnimStep: number;
  graphicFlash: boolean;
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

interface OutlineTarget {
  category: OutlineSheetCategory;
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

function stripUnusedActorComponents(actor: Actor, detachGraphics: boolean): void {
  optimizeStaticActor(actor, { forceOnScreen: true });
  actor.removeComponent(ActionsComponent, true);
  actor.removeComponent(ColliderComponent, true);
  actor.removeComponent(MotionComponent, true);
  actor.removeComponent(BodyComponent, true);
  if (detachGraphics && actor.has(GraphicsComponent)) {
    actor.removeComponent(GraphicsComponent, true);
  }
}

function setActorGraphicsAttached(actor: Actor, attached: boolean): void {
  if (attached) {
    actor.graphics.isVisible = true;
    if (!actor.has(GraphicsComponent)) {
      actor.addComponent(actor.graphics, true);
    }
  } else {
    actor.graphics.isVisible = false;
    if (actor.has(GraphicsComponent)) {
      actor.removeComponent(GraphicsComponent, true);
    }
  }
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
    setActorGraphicsAttached(actor, true);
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
    setActorGraphicsAttached(actor, false);
  }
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
  if (enemy.kind === "bullet-bat") {
    return Math.floor(t * 10) & 1;
  }
  if (enemy.kind === "blobulon" || enemy.kind === "mini-blobulon" || enemy.kind === "gun-nut") {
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
  if (enemy.kind === "bullet-bat") {
    return 0.12;
  }
  return 0.22;
}

function isDirectionalPlayerBullet(visual: ProjectileState["visual"]): boolean {
  return (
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

function createPooledSlot(name: string, z: number): PooledSlot {
  const actor = new Actor({
    name,
    pos: vec(PARK_X, PARK_Y),
    z,
    collisionType: CollisionType.PreventCollision,
  });
  actor.graphics.isVisible = false;
  stripUnusedActorComponents(actor, true);

  const slot: PooledSlot = {
    actor,
    poolable: null as unknown as PoolableComponent,
    graphicCategory: "",
    graphicId: "",
    graphicAnimStep: -1,
    graphicFlash: false,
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
    setActorGraphicsAttached(actor, false);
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
 * Syncs all world entities (directional player & depth-sorted gun, Junior II Corgi
 * companion, animated enemies & bosses with held weapons, vertical/horizontal tables,
 * tier-matched chests, typed breakables, Heart Dispenser, Bello, shop items, pickups,
 * crisp 2px white interactable selection outline, projectiles, casings, and batched
 * shadows) from `GungeonSimulation` using pooled actors with detached idle Excalibur
 * components, chunked lazy growth for prop/weapon pools, and zero-alloc state diffs.
 */
export class GungeonEntityRenderer {
  private readonly scene: Scene;
  private readonly atlas: GungeonSpriteAtlas;

  private readonly shadowActor: Actor;
  private shadowVisible = false;
  private readonly shadowVecPool = new VecPool(MAX_SHADOWS);
  private readonly shadows: readonly ShadowRecord[];
  private shadowCount = 0;

  private readonly playerActor: Actor;
  private readonly playerTransform: ActorTransformCache;
  private playerGraphicIndex = -1;

  private readonly gunActor: Actor;
  private readonly gunTransform: ActorTransformCache;
  private gunArtId: GunArtKey | "" = "";

  private readonly companionActor: Actor;
  private readonly companionTransform: ActorTransformCache;
  private companionGraphicIndex = -1;

  private readonly selectionOutlineActor: Actor;
  private readonly outlineTransform: ActorTransformCache;
  private outlineCategory: OutlineSheetCategory | "" = "";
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
  private readonly propPool: ActorPool;
  private readonly pickupPool: ActorPool;
  private readonly projectilePool: ActorPool;
  private readonly casingPool: ActorPool;

  private readonly playerGraphicCache: (Graphic | undefined)[] = new Array<Graphic | undefined>(
    128,
  );
  private readonly companionGraphicCache: (Graphic | undefined)[] = [
    undefined,
    undefined,
    undefined,
    undefined,
  ];
  private readonly propGraphicCache = new Map<PropArtKey, Graphic>();
  private readonly gunGraphicCache = new Map<GunArtKey, Graphic>();
  private readonly passiveGraphicCache = new Map<PassiveId | "junk", Graphic>();
  private readonly activeGraphicCache = new Map<ActiveItemId, Graphic>();
  private readonly pickupGraphicCache = new Map<PickupArtKey, Graphic>();
  private readonly outlineGraphicCache = new Map<string, Graphic>();
  private readonly enemyGraphicCache = new Map<string, Graphic>();

  private worldHiddenForSelect = true;
  private disposed = false;

  constructor(scene: Scene, atlas: GungeonSpriteAtlas) {
    this.scene = scene;
    this.atlas = atlas;

    this.shadows = Array.from({ length: MAX_SHADOWS }, () => ({ x: 0, y: 0, radius: 0 }));
    this.shadowActor = new Actor({
      name: "gungeon-entity-shadows",
      pos: vec(0, 0),
      z: Z_SHADOWS,
      collisionType: CollisionType.PreventCollision,
    });
    this.shadowActor.graphics.isVisible = false;
    stripUnusedActorComponents(this.shadowActor, true);
    this.shadowActor.graphics.localBounds = BoundingBox.fromDimension(2000, 2000, vec(0, 0));
    this.shadowActor.graphics.onPostDraw = (ctx: ExcaliburGraphicsContext): void => {
      this.drawShadows(ctx);
    };
    this.scene.add(this.shadowActor);

    this.playerActor = new Actor({
      name: "gungeon-player",
      pos: vec(PARK_X, PARK_Y),
      z: Z_PLAYER,
      collisionType: CollisionType.PreventCollision,
    });
    this.playerActor.graphics.isVisible = false;
    stripUnusedActorComponents(this.playerActor, true);
    this.playerTransform = createTransformCache(Z_PLAYER, false);
    this.scene.add(this.playerActor);

    this.gunActor = new Actor({
      name: "gungeon-player-gun",
      pos: vec(PARK_X, PARK_Y),
      z: Z_PLAYER_GUN_SOUTH,
      collisionType: CollisionType.PreventCollision,
    });
    this.gunActor.graphics.isVisible = false;
    stripUnusedActorComponents(this.gunActor, true);
    this.gunTransform = createTransformCache(Z_PLAYER_GUN_SOUTH, false);
    this.scene.add(this.gunActor);

    this.companionActor = new Actor({
      name: "gungeon-companion",
      pos: vec(PARK_X, PARK_Y),
      z: Z_COMPANION,
      collisionType: CollisionType.PreventCollision,
    });
    this.companionActor.graphics.isVisible = false;
    stripUnusedActorComponents(this.companionActor, true);
    this.companionTransform = createTransformCache(Z_COMPANION, false);
    this.scene.add(this.companionActor);

    this.selectionOutlineActor = new Actor({
      name: "gungeon-interact-outline",
      pos: vec(PARK_X, PARK_Y),
      z: Z_PICKUP - 0.5,
      collisionType: CollisionType.PreventCollision,
    });
    this.selectionOutlineActor.graphics.isVisible = false;
    stripUnusedActorComponents(this.selectionOutlineActor, true);
    this.outlineTransform = createTransformCache(Z_PICKUP - 0.5, false);
    this.scene.add(this.selectionOutlineActor);

    this.enemyPool = this.createPool("gungeon-enemy", ENEMY_POOL_SIZE, ENEMY_POOL_SIZE, 0, Z_ENEMY);
    this.enemyGunPool = this.createPool(
      "gungeon-eweapon",
      ENEMY_GUN_INITIAL_SIZE,
      ENEMY_GUN_MAX_SIZE,
      ENEMY_GUN_GROW_CHUNK,
      Z_ENEMY_GUN_SOUTH,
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
      PICKUP_POOL_SIZE,
      PICKUP_POOL_SIZE,
      0,
      Z_PICKUP,
    );
    this.projectilePool = this.createPool(
      "gungeon-projectile",
      PROJECTILE_POOL_SIZE,
      PROJECTILE_POOL_SIZE,
      0,
      Z_PROJECTILE,
    );
    this.casingPool = this.createPool(
      "gungeon-casing",
      CASING_POOL_SIZE,
      CASING_POOL_SIZE,
      0,
      Z_CASING,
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
      if (!this.worldHiddenForSelect) {
        this.hideWorldActors();
        this.worldHiddenForSelect = true;
      }
      return;
    }

    if (this.worldHiddenForSelect) {
      this.worldHiddenForSelect = false;
      if (!this.shadowVisible) {
        this.shadowVisible = true;
        setActorGraphicsAttached(this.shadowActor, true);
      }
    }

    this.shadowCount = 0;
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
    this.syncProjectiles(sim);
    this.syncCasings(sim);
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
    this.resetPoolKeys(this.propPool);
    this.resetPoolKeys(this.pickupPool);
  }

  clearScratch(): void {
    this.shadowCount = 0;
    this.hasOutlineTarget = false;
    hideCachedActor(this.companionActor, this.companionTransform);
    hideCachedActor(this.selectionOutlineActor, this.outlineTransform);
    this.releasePoolTail(this.enemyPool, 0);
    this.releasePoolTail(this.enemyGunPool, 0);
    this.releasePoolTail(this.propPool, 0);
    this.releasePoolTail(this.pickupPool, 0);
    this.releasePoolTail(this.projectilePool, 0);
    this.releasePoolTail(this.casingPool, 0);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.hideWorldActors();
    this.shadowActor.graphics.onPostDraw = null;

    const allActors: Actor[] = [
      this.shadowActor,
      this.playerActor,
      this.gunActor,
      this.companionActor,
      this.selectionOutlineActor,
    ];
    for (const pool of [
      this.enemyPool,
      this.enemyGunPool,
      this.propPool,
      this.pickupPool,
      this.projectilePool,
      this.casingPool,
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

  private hideWorldActors(): void {
    this.clearScratch();
    if (this.shadowVisible) {
      this.shadowVisible = false;
      setActorGraphicsAttached(this.shadowActor, false);
    }
    hideCachedActor(this.playerActor, this.playerTransform);
    hideCachedActor(this.gunActor, this.gunTransform);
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

  private activateSlot(slot: PooledSlot): void {
    if (slot.poolable.inPool) {
      slot.poolable.inPool = false;
      setActorGraphicsAttached(slot.actor, true);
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
    category: OutlineSheetCategory,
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
      const cacheKey = `${t.category}|${t.frameName}`;
      let graphic = this.outlineGraphicCache.get(cacheKey);
      if (!graphic) {
        graphic = this.atlas.getSelectionOutlineGraphic(t.category, t.frameName);
        this.outlineGraphicCache.set(cacheKey, graphic);
      }
      this.selectionOutlineActor.graphics.use(graphic);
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

  private applyPropGraphic(slot: PooledSlot, artKey: PropArtKey): void {
    if (slot.graphicCategory !== "prop" || slot.graphicId !== artKey) {
      slot.graphicCategory = "prop";
      slot.graphicId = artKey;
      slot.graphicAnimStep = 0;
      slot.graphicFlash = false;
      let graphic = this.propGraphicCache.get(artKey);
      if (!graphic) {
        graphic = this.atlas.getPropGraphic(artKey);
        this.propGraphicCache.set(artKey, graphic);
      }
      slot.actor.graphics.use(graphic);
    }
  }

  private applyGunGraphic(slot: PooledSlot, gunId: GunArtKey): void {
    if (slot.graphicCategory !== "gun" || slot.graphicId !== gunId) {
      slot.graphicCategory = "gun";
      slot.graphicId = gunId;
      slot.graphicAnimStep = 0;
      slot.graphicFlash = false;
      let graphic = this.gunGraphicCache.get(gunId);
      if (!graphic) {
        graphic = this.atlas.getGunGraphic(gunId);
        this.gunGraphicCache.set(gunId, graphic);
      }
      slot.actor.graphics.use(graphic);
    }
  }

  private applyPassiveItemGraphic(slot: PooledSlot, passiveId: PassiveId | "junk"): void {
    if (slot.graphicCategory !== "passive" || slot.graphicId !== passiveId) {
      slot.graphicCategory = "passive";
      slot.graphicId = passiveId;
      slot.graphicAnimStep = 0;
      slot.graphicFlash = false;
      let graphic = this.passiveGraphicCache.get(passiveId);
      if (!graphic) {
        graphic = this.atlas.getPassiveItemGraphic(passiveId);
        this.passiveGraphicCache.set(passiveId, graphic);
      }
      slot.actor.graphics.use(graphic);
    }
  }

  private applyActiveItemGraphic(slot: PooledSlot, activeId: ActiveItemId): void {
    if (slot.graphicCategory !== "active" || slot.graphicId !== activeId) {
      slot.graphicCategory = "active";
      slot.graphicId = activeId;
      slot.graphicAnimStep = 0;
      slot.graphicFlash = false;
      let graphic = this.activeGraphicCache.get(activeId);
      if (!graphic) {
        graphic = this.atlas.getActiveItemGraphic(activeId);
        this.activeGraphicCache.set(activeId, graphic);
      }
      slot.actor.graphics.use(graphic);
    }
  }

  private applyPickupArtGraphic(slot: PooledSlot, pickupKey: PickupArtKey): void {
    if (slot.graphicCategory !== "pickup" || slot.graphicId !== pickupKey) {
      slot.graphicCategory = "pickup";
      slot.graphicId = pickupKey;
      slot.graphicAnimStep = 0;
      slot.graphicFlash = false;
      let graphic = this.pickupGraphicCache.get(pickupKey);
      if (!graphic) {
        graphic = this.atlas.getPickupGraphic(pickupKey);
        this.pickupGraphicCache.set(pickupKey, graphic);
      }
      slot.actor.graphics.use(graphic);
    }
  }

  private syncPlayer(sim: GungeonSimulation): void {
    const p = sim.player;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      return;
    }

    const aimAngle = Number.isFinite(p.aimAngle) ? p.aimAngle : 0;
    const facingNorth = Math.sin(aimAngle) < -0.25;
    const isMoving = Math.hypot(p.vx, p.vy) > 12;
    const rollingAirborne = p.isRolling && p.rollElapsedSec <= ROLL_IFRAME_SEC;
    const animStep = isMoving ? Math.floor(Math.max(0, p.animTime) * 8) & 1 : 0;
    const flash = p.hitFlashSec > 0;

    const gungeoneerId: GungeoneerArtKey = p.gungeoneerId;
    const nextIndex =
      (GUNGEONEER_INDEX[gungeoneerId] << 5) |
      (isMoving ? 1 : 0) |
      (animStep << 1) |
      (flash ? 4 : 0) |
      (facingNorth ? 8 : 0) |
      (rollingAirborne ? 16 : 0);
    if (nextIndex !== this.playerGraphicIndex) {
      this.playerGraphicIndex = nextIndex;
      let graphic = this.playerGraphicCache[nextIndex];
      if (!graphic) {
        const sampleSec = animStep === 0 ? 0 : 0.16;
        graphic = this.atlas.getGungeoneerGraphic(
          gungeoneerId,
          isMoving,
          sampleSec,
          flash,
          facingNorth,
          rollingAirborne,
        );
        this.playerGraphicCache[nextIndex] = graphic;
      }
      this.playerActor.graphics.use(graphic);
    }

    let yOffset = -4;
    let rotation = 0;
    let scaleX = 1;
    let scaleY = 1;
    let shadowRadius = 15;

    if (p.isRolling) {
      const airborneT = Math.min(1, Math.max(0, p.rollElapsedSec / ROLL_IFRAME_SEC));
      if (p.rollElapsedSec <= ROLL_IFRAME_SEC) {
        // Authentic tucked airborne dive arc (no stiff 360-degree cutout spin!)
        const arc = Math.sin(airborneT * Math.PI);
        yOffset -= arc * 10;
        const dirSign = p.rollDirX < -0.1 ? -1 : 1;
        rotation = dirSign * (0.22 - airborneT * 0.34) + p.rollDirY * 0.14;
        scaleX = 1.07;
        scaleY = 0.93;
        shadowRadius = 15 - arc * 4.5;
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
    } else if (isMoving) {
      yOffset -= Math.abs(Math.sin(p.animTime * 11)) * 2.5;
    }

    if (p.rageSec > 0) {
      const ragePulse = 1.05 + Math.sin(sim.runTimeSec * 16) * 0.03;
      scaleX *= ragePulse;
      scaleY *= ragePulse;
    }

    const rollFlipX =
      p.isRolling && Math.abs(p.rollDirX) > 0.1
        ? p.rollDirX < 0
          ? -1
          : 1
        : p.facingX < 0
          ? -1
          : 1;
    const blinkDim = p.invulnSec > 0 && !p.isRolling && (Math.floor(sim.runTimeSec * 18) & 1) === 0;
    const leadShimmer = p.leadSkinSec > 0 ? 0.86 + Math.sin(sim.runTimeSec * 22) * 0.1 : 1;
    const playerOpacity = blinkDim ? 0.52 : leadShimmer;

    applyCachedActorState(
      this.playerActor,
      this.playerTransform,
      p.x,
      p.y + yOffset,
      rollFlipX * scaleX,
      scaleY,
      rotation,
      playerOpacity,
      Z_PLAYER,
    );

    this.pushShadow(p.x, p.y + 15, shadowRadius);

    // Orbiting active weapon sprite (hidden while mid-roll; depth-sorted behind torso when aiming north!)
    if (p.isRolling) {
      hideCachedActor(this.gunActor, this.gunTransform);
      return;
    }

    const activeSlot = sim.getActiveWeaponSlot();
    const gunId: GunArtKey = activeSlot.gunId;
    if (gunId !== this.gunArtId) {
      this.gunArtId = gunId;
      let gunGraphic = this.gunGraphicCache.get(gunId);
      if (!gunGraphic) {
        gunGraphic = this.atlas.getGunGraphic(gunId);
        this.gunGraphicCache.set(gunId, gunGraphic);
      }
      this.gunActor.graphics.use(gunGraphic);
    }

    const targetGunZ = facingNorth ? Z_PLAYER_GUN_NORTH : Z_PLAYER_GUN_SOUTH;
    const cosAim = Math.cos(aimAngle);
    const sinAim = Math.sin(aimAngle);
    const kickback = Math.min(1, Math.max(0, p.fireCooldownSec * 6)) * 3.5;
    const orbitDist = 14 - kickback;
    const gunAnchorY = facingNorth ? p.y - 2 : p.y + 3;
    applyCachedActorState(
      this.gunActor,
      this.gunTransform,
      p.x + cosAim * orbitDist,
      gunAnchorY + sinAim * orbitDist,
      1,
      cosAim < 0 ? -1 : 1,
      aimAngle,
      blinkDim ? 0.55 : 1,
      targetGunZ,
    );
  }

  private syncCompanion(sim: GungeonSimulation): void {
    const dog = sim.companion;
    if (!dog || !Number.isFinite(dog.x) || !Number.isFinite(dog.y)) {
      hideCachedActor(this.companionActor, this.companionTransform);
      return;
    }

    const dx = sim.player.x - dog.x;
    const dy = sim.player.y - dog.y;
    const moving = dx * dx + dy * dy > 54 * 54 || dog.digging || dog.barkTimerSec > 0;
    const animStep = moving ? Math.floor(Math.max(0, dog.animTime) * 8) & 1 : 0;
    const nextIndex = (moving ? 2 : 0) | animStep;
    if (nextIndex !== this.companionGraphicIndex) {
      this.companionGraphicIndex = nextIndex;
      let graphic = this.companionGraphicCache[nextIndex];
      if (!graphic) {
        const sampleSec = animStep === 0 ? 0 : 0.16;
        graphic = this.atlas.getCompanionGraphic(moving, sampleSec);
        this.companionGraphicCache[nextIndex] = graphic;
      }
      this.companionActor.graphics.use(graphic);
    }

    const hop = moving ? Math.abs(Math.sin(dog.animTime * 12)) * 3.5 : 0;
    const flipX = dog.facingX < 0 ? -1 : 1;
    applyCachedActorState(
      this.companionActor,
      this.companionTransform,
      dog.x,
      dog.y - 2 - hop,
      flipX * 1.15,
      1.15,
      0,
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
      const artKey: PropArtKey = isVertical
        ? table.flipped
          ? "table-flipped-vert"
          : "table-flat-vert"
        : table.flipped
          ? "table-flipped"
          : "table-flat";
      this.applyPropGraphic(slot, artKey);

      const targetZ = table.flipped ? Z_PROP_SOLID : Z_TABLE_FLAT;
      let sx = 1.52;
      let sy = 1.02;
      if (isVertical) {
        sx = table.flipped && table.flipDir === "west" ? -1.12 : 1.12;
        sy = 1.66;
        this.pushShadow(table.x, table.y + 24, 21);
      } else {
        this.pushShadow(table.x, table.y + 14, 30);
      }
      const opacity = table.flipped && table.hp < table.maxHp * 0.45 ? 0.88 : 1;
      this.applySlotTransform(slot, table.x, table.y, sx, sy, 0, opacity, targetZ);

      if (prompt?.kind === "table" && prompt.targetId === table.id) {
        this.recordOutlineTarget("prop", artKey, table.x, table.y, sx, sy, targetZ - 0.5);
      }
      idx += 1;
    }

    // 2. Chests (tier-matched closed AND open chests!)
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
      const artKey: PropArtKey = chest.opened
        ? CHEST_OPEN_ART_BY_RARITY[chest.rarity]
        : CHEST_ART_BY_RARITY[chest.rarity];
      this.applyPropGraphic(slot, artKey);
      const cy = chest.y - 4;
      const opacity = chest.jammed ? 0.72 : 1;
      this.applySlotTransform(slot, chest.x, cy, 1.25, 1.25, 0, opacity, Z_PROP_SOLID);
      this.pushShadow(chest.x, chest.y + 16, 26);

      if (prompt?.kind === "chest" && prompt.targetId === chest.id) {
        this.recordOutlineTarget("prop", artKey, chest.x, cy, 1.25, 1.25, Z_PROP_SOLID - 0.5);
      }
      idx += 1;
    }

    // 3. Typed Breakables (barrel, barrel-explosive, barrel-water, barrel-poison, crate, pot)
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
      const scale = breakable.kind === "pot" ? 0.9 : 0.96;
      this.applySlotTransform(slot, breakable.x, breakable.y - 2, scale, scale, 0, 1, Z_BARREL);
      this.pushShadow(breakable.x, breakable.y + 14, breakable.kind === "pot" ? 13 : 15);
      idx += 1;
    }

    // 4. Heart Dispenser (Shop & Boss rooms) — inlined numeric coordinates, zero object allocation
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

    // 5. Bello shopkeeper NPC (snugly behind counter; angry w/ shotgun when retaliating) & merchandise
    if (room.kind === "shop") {
      const belloSlot = this.acquirePoolSlot(this.propPool, idx);
      if (belloSlot) {
        const belloKey: PropArtKey =
          sim.belloStrikes >= 2 || sim.belloShopClosed ? "bello-angry" : "bello";
        this.applyPropGraphic(belloSlot, belloKey);
        const bx = room.width * 0.5;
        const by = TILE_SIZE * 3.08 + Math.sin(sim.runTimeSec * 2.4) * 1.2;
        this.applySlotTransform(belloSlot, bx, by, 1.24, 1.24, 0, 1, Z_BELLO);
        this.pushShadow(bx, TILE_SIZE * 3.35, 20);
        idx += 1;
      }

      if (!sim.belloShopClosed) {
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
          const scale = item.kind === "gun" ? 1.12 : 1.16;
          this.applySlotTransform(slot, item.x, iy, scale, scale, 0, 1, Z_PICKUP);
          this.pushShadow(item.x, item.y + 12, 14);

          if (prompt?.kind === "shop" && prompt.targetId === item.id) {
            this.recordSlotOutlineTarget(slot, item.x, iy, scale, scale, Z_PICKUP - 0.5);
          }
          idx += 1;
        }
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

    const pickupKey: PickupArtKey =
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

      const isCasing = pickup.kind === "casing";
      const bob = isCasing ? 0 : Math.sin(pickup.ageSec * 5 + pickup.id) * 2.5;
      const py = pickup.y + bob;
      const scale =
        pickup.kind === "casing"
          ? 0.78
          : pickup.kind === "master-round"
            ? 1.25
            : pickup.kind === "gun-drop"
              ? 1.12
              : pickup.kind === "junk"
                ? 0.92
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
      const animStep = getEnemyAnimStep(enemy);
      const flash = enemy.hitFlashSec > 0;
      if (
        slot.graphicCategory !== category ||
        slot.graphicId !== enemy.kind ||
        slot.graphicAnimStep !== animStep ||
        slot.graphicFlash !== flash
      ) {
        slot.graphicCategory = category;
        slot.graphicId = enemy.kind;
        slot.graphicAnimStep = animStep;
        slot.graphicFlash = flash;
        const sampleSec = getEnemyAnimSampleSec(enemy, animStep);
        const cacheKey = `${category}|${enemy.kind}|${String(animStep)}|${flash ? "1" : "0"}`;
        let graphic = this.enemyGraphicCache.get(cacheKey);
        if (!graphic) {
          graphic = enemy.isBoss
            ? this.atlas.getBossGraphic(enemy.kind as BossArtKey, flash, sampleSec)
            : this.atlas.getEnemyGraphic(enemy.kind as EnemyArtKey, sampleSec, flash);
          this.enemyGraphicCache.set(cacheKey, graphic);
        }
        slot.actor.graphics.use(graphic);
      }

      const targetZ = enemy.isBoss ? Z_BOSS : Z_ENEMY;
      let xOffset = 0;
      let yOffset = enemy.isBoss ? -10 : -4;
      let rotation = 0;
      let scaleMag = enemy.kind === "mini-blobulon" ? MINI_BLOBULON_SCALE : 1;

      if (enemy.dodgeRollSec > 0) {
        // Gun Cultist agile dodge-roll lift & lean
        const t = Math.min(1, enemy.dodgeRollSec / 0.36);
        yOffset -= Math.sin(t * Math.PI) * 9;
        rotation = (enemy.dodgeDirX >= 0 ? 1 : -1) * 0.28;
      } else if (enemy.kind === "bullet-bat" || enemy.kind === "bookllet") {
        yOffset -= 6 + Math.sin(enemy.animTime * 6 + enemy.id) * 4;
      } else if (Math.hypot(enemy.vx, enemy.vy) > 10) {
        yOffset -= Math.abs(Math.sin(enemy.animTime * 9 + enemy.id)) * 2.5;
      }

      if (enemy.stunSec > 0) {
        xOffset = Math.sin(sim.runTimeSec * 48 + enemy.id) * 2.5;
      }
      if (enemy.enraged) {
        scaleMag *= 1.07 + Math.sin(sim.runTimeSec * 14) * 0.04;
      }

      const flipX = enemy.facingX < 0 ? -1 : 1;
      this.applySlotTransform(
        slot,
        enemy.x + xOffset,
        enemy.y + yOffset,
        flipX * scaleMag,
        scaleMag,
        rotation,
        1,
        targetZ,
      );

      const shadowY = enemy.isBoss ? enemy.y + 30 : enemy.y + 15;
      const shadowR = enemy.isBoss ? 34 : enemy.kind === "mini-blobulon" ? 10 : 15;
      this.pushShadow(enemy.x, shadowY, shadowR);

      // Held weapon orbiting ranged Gundead & Trigger Twins toward enemy.aimAngle
      const weaponVisual = ENEMY_WEAPON_BY_KIND[enemy.kind];
      if (weaponVisual && enemy.dodgeRollSec <= 0) {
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
            1,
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

      if (slot.graphicCategory !== "bullet" || slot.graphicId !== proj.visual) {
        slot.graphicCategory = "bullet";
        slot.graphicId = proj.visual;
        slot.graphicAnimStep = 0;
        slot.graphicFlash = false;
        slot.actor.graphics.use(createBulletGraphic(proj.visual));
      }

      if (isDirectionalPlayerBullet(proj.visual)) {
        const rotation = Math.atan2(proj.vy, proj.vx);
        const scale =
          proj.visual === "player-rocket" ? 1.12 : Math.max(0.95, Math.min(1.65, proj.radius / 5));
        this.applySlotTransform(slot, proj.x, proj.y, scale, scale, rotation, 1, Z_PROJECTILE);
      } else {
        const baseR = proj.visual === "enemy-large" ? 10 : 5.5;
        const baseScale = Math.max(0.92, Math.min(1.55, proj.radius / baseR));
        const pulse = 1 + Math.sin(proj.ageSec * 16 + proj.id) * 0.06;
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
