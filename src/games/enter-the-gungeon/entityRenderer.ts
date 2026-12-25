import {
  Actor,
  BoundingBox,
  CollisionType,
  Color,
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
import {
  createBulletGraphic,
  createShellCasingGraphic,
  type BossArtKey,
  type EnemyArtKey,
  type GungeoneerArtKey,
  type GungeonSpriteAtlas,
  type GunArtKey,
  type PickupArtKey,
  type PropArtKey,
} from "./art.ts";
import { PASSIVES } from "./catalog.ts";
import {
  MAX_ACTIVE_ENEMIES,
  MAX_ACTIVE_PROJECTILES,
  MAX_FLOOR_CASINGS,
  MAX_ROOM_PICKUPS,
  ROLL_DURATION_SEC,
  ROLL_IFRAME_SEC,
  TILE_SIZE,
} from "./constants.ts";
import type { GungeonSimulation } from "./simulation.ts";
import type {
  ChestRarity,
  EnemyState,
  PickupState,
  ProjectileState,
  ShopItemState,
} from "./types.ts";

const PARK_X = -4000;
const PARK_Y = -4000;

const ENEMY_POOL_SIZE = MAX_ACTIVE_ENEMIES;
const PROP_POOL_SIZE = 24;
const PICKUP_POOL_SIZE = MAX_ROOM_PICKUPS;
const PROJECTILE_POOL_SIZE = MAX_ACTIVE_PROJECTILES;
const CASING_POOL_SIZE = MAX_FLOOR_CASINGS;

const CASING_LIFE_SEC = 12;
const CASING_FADE_WINDOW_SEC = 2;
const CASING_MIN_OPACITY = 0.25;

const Z_CASING = 4;
const Z_SHADOWS = 7;
const Z_TABLE_FLAT = 10;
const Z_BELLO = 11;
const Z_PICKUP = 12;
const Z_BARREL = 13;
const Z_PROP_SOLID = 14;
const Z_ENEMY = 16;
const Z_BOSS = 17;
const Z_PLAYER = 20;
const Z_PLAYER_GUN = 21;
const Z_PROJECTILE = 26;

const SHADOW_SCALE_Y = 0.44;
const COLOR_SHADOW = Color.fromRGB(8, 6, 10, 0.44);
const COLOR_INK = "#141010";
const MAX_SHADOWS = 96;

const CHEST_ART_BY_RARITY: Readonly<Record<ChestRarity, PropArtKey>> = {
  brown: "chest-brown",
  blue: "chest-blue",
  green: "chest-green",
  red: "chest-red",
  black: "chest-black",
};

type SlotGraphicCategory =
  "" | "prop" | "gun" | "passive" | "pickup" | "enemy" | "boss" | "bullet" | "casing";

interface PooledSlot {
  readonly actor: Actor;
  readonly poolable: PoolableComponent;
  graphicCategory: SlotGraphicCategory;
  graphicId: string;
  graphicAnimStep: number;
  graphicFlash: boolean;
}

interface ShadowRecord {
  x: number;
  y: number;
  radius: number;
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
  if (enemy.isBoss) {
    return 0;
  }
  if (enemy.kind === "bullet-kin") {
    return Math.floor(Math.max(0, enemy.animTime) * 6) & 1;
  }
  if (enemy.kind === "bullet-bat") {
    return Math.floor(Math.max(0, enemy.animTime) * 10) & 1;
  }
  return 0;
}

function getEnemyAnimSampleSec(enemy: EnemyState, animStep: number): number {
  if (enemy.kind === "bullet-kin") {
    return animStep === 0 ? 0 : 0.2;
  }
  if (enemy.kind === "bullet-bat") {
    return animStep === 0 ? 0 : 0.12;
  }
  return 0;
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

function createPassiveOrbCanvas(colorHex: string): Canvas {
  return createCrispCanvas({
    width: 26,
    height: 26,
    draw(ctx) {
      const cx = 13;
      const cy = 13;
      // Outer metallic medallion frame
      traceRoundedRect(ctx, 2.5, 2.5, 21, 21, 7);
      ctx.fillStyle = "#1B202C";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#E6ECF5";
      ctx.stroke();

      // Inner colored relic core
      ctx.beginPath();
      ctx.moveTo(cx, 5.5);
      ctx.lineTo(20, cy);
      ctx.lineTo(cx, 20.5);
      ctx.lineTo(6, cy);
      ctx.closePath();
      ctx.fillStyle = colorHex;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = COLOR_INK;
      ctx.stroke();

      // Specular glint
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.arc(cx - 2.2, cy - 2.2, 2.1, 0, Math.PI * 2);
      ctx.fill();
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
  optimizeStaticActor(actor, { forceOnScreen: true });
  actor.graphics.isVisible = false;

  const poolable = new PoolableComponent(() => {
    poolable.inPool = true;
    actor.pos.setTo(PARK_X, PARK_Y);
    actor.rotation = 0;
    actor.scale.setTo(1, 1);
    actor.graphics.opacity = 1;
    actor.graphics.isVisible = false;
  });
  poolable.inPool = true;
  actor.addComponent(poolable);

  return {
    actor,
    poolable,
    graphicCategory: "",
    graphicId: "",
    graphicAnimStep: -1,
    graphicFlash: false,
  };
}

/**
 * Syncs all world entities (player, orbiting gun, enemies, bosses, tables, chests,
 * barrels, Bello, shop items, pickups, projectiles, shell casings, and batched ground
 * shadows) from `GungeonSimulation` using pre-warmed `PoolableComponent` pools with
 * cached graphic keys so `.graphics.use()` is never called unconditionally per frame.
 */
export class GungeonEntityRenderer {
  private readonly scene: Scene;
  private readonly atlas: GungeonSpriteAtlas;

  private readonly shadowActor: Actor;
  private readonly shadowVecPool = new VecPool(MAX_SHADOWS);
  private readonly shadows: readonly ShadowRecord[];
  private shadowCount = 0;

  private readonly playerActor: Actor;
  private playerGungeoneerId: GungeoneerArtKey | "" = "";
  private playerIsMoving = false;
  private playerAnimStep = -1;
  private playerFlash = false;

  private readonly gunActor: Actor;
  private gunArtId: GunArtKey | "" = "";

  private readonly enemyPool: readonly PooledSlot[];
  private readonly propPool: readonly PooledSlot[];
  private readonly pickupPool: readonly PooledSlot[];
  private readonly projectilePool: readonly PooledSlot[];
  private readonly casingPool: readonly PooledSlot[];

  private activeEnemies = 0;
  private activeProps = 0;
  private activePickups = 0;
  private activeProjectiles = 0;
  private activeCasings = 0;

  private readonly graphicCache = new Map<string, Graphic>();
  private readonly passiveOrbCache = new Map<string, Canvas>();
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
    optimizeStaticActor(this.shadowActor, { forceOnScreen: true });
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
    optimizeStaticActor(this.playerActor, { forceOnScreen: true });
    this.scene.add(this.playerActor);

    this.gunActor = new Actor({
      name: "gungeon-player-gun",
      pos: vec(PARK_X, PARK_Y),
      z: Z_PLAYER_GUN,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(this.gunActor, { forceOnScreen: true });
    this.scene.add(this.gunActor);

    this.enemyPool = this.warmPool("gungeon-enemy", ENEMY_POOL_SIZE, Z_ENEMY);
    this.propPool = this.warmPool("gungeon-prop", PROP_POOL_SIZE, Z_PROP_SOLID);
    this.pickupPool = this.warmPool("gungeon-pickup", PICKUP_POOL_SIZE, Z_PICKUP);
    this.projectilePool = this.warmPool("gungeon-projectile", PROJECTILE_POOL_SIZE, Z_PROJECTILE);
    this.casingPool = this.warmPool("gungeon-casing", CASING_POOL_SIZE, Z_CASING);
  }

  sync(sim: GungeonSimulation): void {
    if (this.disposed) {
      return;
    }
    this.shadowCount = 0;

    this.syncPlayer(sim);
    this.syncProps(sim);
    this.syncPickups(sim);
    this.syncEnemies(sim);
    this.syncProjectiles(sim);
    this.syncCasings(sim);
  }

  forceRefreshSprites(): void {
    if (this.disposed) {
      return;
    }
    this.graphicCache.clear();
    this.playerGungeoneerId = "";
    this.playerIsMoving = false;
    this.playerAnimStep = -1;
    this.playerFlash = false;
    this.gunArtId = "";
    this.resetPoolKeys(this.enemyPool);
    this.resetPoolKeys(this.propPool);
    this.resetPoolKeys(this.pickupPool);
  }

  clearScratch(): void {
    this.shadowCount = 0;
    this.releaseTail(this.enemyPool, 0, this.activeEnemies);
    this.activeEnemies = 0;
    this.releaseTail(this.propPool, 0, this.activeProps);
    this.activeProps = 0;
    this.releaseTail(this.pickupPool, 0, this.activePickups);
    this.activePickups = 0;
    this.releaseTail(this.projectilePool, 0, this.activeProjectiles);
    this.activeProjectiles = 0;
    this.releaseTail(this.casingPool, 0, this.activeCasings);
    this.activeCasings = 0;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clearScratch();
    this.shadowActor.graphics.onPostDraw = null;

    const allActors: Actor[] = [this.shadowActor, this.playerActor, this.gunActor];
    for (const pool of [
      this.enemyPool,
      this.propPool,
      this.pickupPool,
      this.projectilePool,
      this.casingPool,
    ]) {
      for (const slot of pool) {
        allActors.push(slot.actor);
      }
    }

    detachNonLabelGraphics(allActors);
    for (const actor of allActors) {
      if (!actor.isKilled) {
        this.scene.remove(actor);
      }
    }

    this.graphicCache.clear();
    this.passiveOrbCache.clear();
  }

  private warmPool(prefix: string, size: number, z: number): PooledSlot[] {
    const slots: PooledSlot[] = [];
    for (let i = 0; i < size; i += 1) {
      const slot = createPooledSlot(`${prefix}-${String(i)}`, z);
      this.scene.add(slot.actor);
      slots.push(slot);
    }
    return slots;
  }

  private resetPoolKeys(pool: readonly PooledSlot[]): void {
    for (const slot of pool) {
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

  private getOrCreateGraphic(key: string, factory: () => Graphic): Graphic {
    let cached = this.graphicCache.get(key);
    if (!cached) {
      cached = factory();
      this.graphicCache.set(key, cached);
    }
    return cached;
  }

  private getPassiveOrbGraphic(colorHex: string): Canvas {
    let cached = this.passiveOrbCache.get(colorHex);
    if (!cached) {
      cached = createPassiveOrbCanvas(colorHex);
      this.passiveOrbCache.set(colorHex, cached);
    }
    return cached;
  }

  private activateSlot(slot: PooledSlot): void {
    if (slot.poolable.inPool) {
      slot.poolable.inPool = false;
      slot.actor.graphics.isVisible = true;
    }
  }

  private releaseTail(pool: readonly PooledSlot[], fromIndex: number, prevActive: number): void {
    const end = Math.min(prevActive, pool.length);
    for (let i = fromIndex; i < end; i += 1) {
      const slot = pool[i];
      if (slot && !slot.poolable.inPool) {
        releaseEntity(slot.actor);
      }
    }
  }

  private applyPropGraphic(slot: PooledSlot, artKey: PropArtKey): void {
    if (slot.graphicCategory !== "prop" || slot.graphicId !== artKey) {
      slot.graphicCategory = "prop";
      slot.graphicId = artKey;
      slot.graphicAnimStep = 0;
      slot.graphicFlash = false;
      const graphic = this.getOrCreateGraphic(`PR|${artKey}`, () =>
        this.atlas.getPropGraphic(artKey),
      );
      slot.actor.graphics.use(graphic);
    }
  }

  private applyGunGraphic(slot: PooledSlot, gunId: GunArtKey): void {
    if (slot.graphicCategory !== "gun" || slot.graphicId !== gunId) {
      slot.graphicCategory = "gun";
      slot.graphicId = gunId;
      slot.graphicAnimStep = 0;
      slot.graphicFlash = false;
      const graphic = this.getOrCreateGraphic(`G|${gunId}`, () => this.atlas.getGunGraphic(gunId));
      slot.actor.graphics.use(graphic);
    }
  }

  private applyPassiveOrbGraphic(slot: PooledSlot, colorHex: string): void {
    if (slot.graphicCategory !== "passive" || slot.graphicId !== colorHex) {
      slot.graphicCategory = "passive";
      slot.graphicId = colorHex;
      slot.graphicAnimStep = 0;
      slot.graphicFlash = false;
      slot.actor.graphics.use(this.getPassiveOrbGraphic(colorHex));
    }
  }

  private applyPickupArtGraphic(slot: PooledSlot, pickupKey: PickupArtKey): void {
    if (slot.graphicCategory !== "pickup" || slot.graphicId !== pickupKey) {
      slot.graphicCategory = "pickup";
      slot.graphicId = pickupKey;
      slot.graphicAnimStep = 0;
      slot.graphicFlash = false;
      const graphic = this.getOrCreateGraphic(`PU|${pickupKey}`, () =>
        this.atlas.getPickupGraphic(pickupKey),
      );
      slot.actor.graphics.use(graphic);
    }
  }

  private syncPlayer(sim: GungeonSimulation): void {
    const p = sim.player;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      return;
    }
    const isMoving = Math.hypot(p.vx, p.vy) > 12 || p.isRolling;
    const animStep = isMoving ? Math.floor(Math.max(0, p.animTime) * 8) & 1 : 0;
    const flash = p.hitFlashSec > 0;

    if (
      p.gungeoneerId !== this.playerGungeoneerId ||
      isMoving !== this.playerIsMoving ||
      animStep !== this.playerAnimStep ||
      flash !== this.playerFlash
    ) {
      this.playerGungeoneerId = p.gungeoneerId;
      this.playerIsMoving = isMoving;
      this.playerAnimStep = animStep;
      this.playerFlash = flash;
      const sampleSec = animStep === 0 ? 0 : 0.16;
      const cacheKey = `P|${p.gungeoneerId}|${isMoving ? "1" : "0"}|${String(animStep)}|${flash ? "1" : "0"}`;
      const graphic = this.getOrCreateGraphic(cacheKey, () =>
        this.atlas.getGungeoneerGraphic(p.gungeoneerId, isMoving, sampleSec, flash),
      );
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
        const arc = Math.sin(airborneT * Math.PI);
        yOffset -= arc * 13;
        rotation = (p.rollDirX >= 0 ? 1 : -1) * airborneT * Math.PI * 2;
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
    } else if (isMoving) {
      yOffset -= Math.abs(Math.sin(p.animTime * 11)) * 2.5;
    }

    if (p.rageSec > 0) {
      const ragePulse = 1.05 + Math.sin(sim.runTimeSec * 16) * 0.03;
      scaleX *= ragePulse;
      scaleY *= ragePulse;
    }

    const flipX = p.facingX < 0 ? -1 : 1;
    this.playerActor.pos.setTo(p.x, p.y + yOffset);
    this.playerActor.rotation = rotation;
    this.playerActor.scale.setTo(flipX * scaleX, scaleY);
    this.playerActor.graphics.isVisible = true;

    const blinkDim = p.invulnSec > 0 && !p.isRolling && (Math.floor(sim.runTimeSec * 18) & 1) === 0;
    this.playerActor.graphics.opacity = blinkDim ? 0.52 : 1;

    this.pushShadow(p.x, p.y + 15, shadowRadius);

    // Orbiting active weapon sprite (hidden while mid-roll)
    if (p.isRolling) {
      this.gunActor.graphics.isVisible = false;
      return;
    }

    const activeSlot = sim.getActiveWeaponSlot();
    const gunId: GunArtKey = activeSlot.gunId;
    if (gunId !== this.gunArtId) {
      this.gunArtId = gunId;
      const gunGraphic = this.getOrCreateGraphic(`G|${gunId}`, () =>
        this.atlas.getGunGraphic(gunId),
      );
      this.gunActor.graphics.use(gunGraphic);
    }

    const aimAngle = Number.isFinite(p.aimAngle) ? p.aimAngle : 0;
    const cosAim = Math.cos(aimAngle);
    const sinAim = Math.sin(aimAngle);
    const kickback = Math.min(1, Math.max(0, p.fireCooldownSec * 6)) * 3.5;
    const orbitDist = 14 - kickback;
    this.gunActor.pos.setTo(p.x + cosAim * orbitDist, p.y + 3 + sinAim * orbitDist);
    this.gunActor.rotation = aimAngle;
    this.gunActor.scale.setTo(1, cosAim < 0 ? -1 : 1);
    this.gunActor.graphics.opacity = blinkDim ? 0.55 : 1;
    this.gunActor.graphics.isVisible = true;
  }

  private syncProps(sim: GungeonSimulation): void {
    const room = sim.getCurrentRoom();
    let idx = 0;

    // 1. Tables
    for (const table of room.tables) {
      if (table.broken || idx >= this.propPool.length) {
        continue;
      }
      const slot = this.propPool[idx];
      if (!slot) {
        break;
      }
      this.activateSlot(slot);
      this.applyPropGraphic(slot, table.flipped ? "table-flipped" : "table-flat");

      const targetZ = table.flipped ? Z_PROP_SOLID : Z_TABLE_FLAT;
      if (slot.actor.z !== targetZ) {
        slot.actor.z = targetZ;
      }
      slot.actor.pos.setTo(table.x, table.y);
      if (table.orientation === "vertical") {
        slot.actor.rotation =
          table.flipped && table.flipDir === "west" ? -Math.PI / 2 : Math.PI / 2;
        slot.actor.scale.setTo(1.42, 0.96);
        this.pushShadow(table.x, table.y + 24, 22);
      } else {
        slot.actor.rotation = 0;
        slot.actor.scale.setTo(1.5, 1.0);
        this.pushShadow(table.x, table.y + 14, 30);
      }
      slot.actor.graphics.opacity = 1;
      idx += 1;
    }

    // 2. Chests
    for (const chest of room.chests) {
      if (chest.broken || idx >= this.propPool.length) {
        continue;
      }
      const slot = this.propPool[idx];
      if (!slot) {
        break;
      }
      this.activateSlot(slot);
      this.applyPropGraphic(slot, chest.opened ? "chest-open" : CHEST_ART_BY_RARITY[chest.rarity]);
      if (slot.actor.z !== Z_PROP_SOLID) {
        slot.actor.z = Z_PROP_SOLID;
      }
      slot.actor.pos.setTo(chest.x, chest.y - 4);
      slot.actor.rotation = 0;
      slot.actor.scale.setTo(1.25, 1.25);
      slot.actor.graphics.opacity = 1;
      this.pushShadow(chest.x, chest.y + 16, 26);
      idx += 1;
    }

    // 3. Breakable barrels
    for (const barrel of room.breakables) {
      if (barrel.broken || idx >= this.propPool.length) {
        continue;
      }
      const slot = this.propPool[idx];
      if (!slot) {
        break;
      }
      this.activateSlot(slot);
      this.applyPropGraphic(slot, "barrel");
      if (slot.actor.z !== Z_BARREL) {
        slot.actor.z = Z_BARREL;
      }
      slot.actor.pos.setTo(barrel.x, barrel.y - 2);
      slot.actor.rotation = 0;
      slot.actor.scale.setTo(0.95, 0.95);
      slot.actor.graphics.opacity = 1;
      this.pushShadow(barrel.x, barrel.y + 14, 15);
      idx += 1;
    }

    // 4. Bello shopkeeper NPC & floor merchandise in Shop rooms
    if (room.kind === "shop" && idx < this.propPool.length) {
      const belloSlot = this.propPool[idx];
      if (belloSlot) {
        this.activateSlot(belloSlot);
        this.applyPropGraphic(belloSlot, "bello");
        if (belloSlot.actor.z !== Z_BELLO) {
          belloSlot.actor.z = Z_BELLO;
        }
        const bx = room.width * 0.5;
        const by = TILE_SIZE * 2.95 + Math.sin(sim.runTimeSec * 2.4) * 1.5;
        belloSlot.actor.pos.setTo(bx, by);
        belloSlot.actor.rotation = 0;
        belloSlot.actor.scale.setTo(1.22, 1.22);
        belloSlot.actor.graphics.opacity = 1;
        this.pushShadow(bx, TILE_SIZE * 3.3, 20);
        idx += 1;
      }

      for (const item of room.shopItems) {
        if (item.purchased || idx >= this.propPool.length) {
          continue;
        }
        const slot = this.propPool[idx];
        if (!slot) {
          break;
        }
        this.activateSlot(slot);
        this.applyShopItemGraphic(slot, item);
        if (slot.actor.z !== Z_PICKUP) {
          slot.actor.z = Z_PICKUP;
        }
        const bob = Math.sin(sim.runTimeSec * 4 + item.id) * 2.5;
        slot.actor.pos.setTo(item.x, item.y - 4 + bob);
        slot.actor.rotation = 0;
        const scale = item.kind === "gun" ? 1.1 : 1.15;
        slot.actor.scale.setTo(scale, scale);
        slot.actor.graphics.opacity = 1;
        this.pushShadow(item.x, item.y + 12, 14);
        idx += 1;
      }
    }

    this.releaseTail(this.propPool, idx, this.activeProps);
    this.activeProps = idx;
  }

  private applyShopItemGraphic(slot: PooledSlot, item: ShopItemState): void {
    if (item.kind === "gun") {
      this.applyGunGraphic(slot, item.gunId ?? "ak-47");
      return;
    }

    if (item.kind === "passive") {
      const passiveId = item.passiveId ?? "fat-bullets";
      this.applyPassiveOrbGraphic(slot, PASSIVES[passiveId].colorHex);
      return;
    }

    const pickupKey: PickupArtKey =
      item.kind === "heart"
        ? "heart-full"
        : item.kind === "blank"
          ? "blank"
          : item.kind === "ammo"
            ? "ammo-box"
            : "key";
    this.applyPickupArtGraphic(slot, pickupKey);
  }

  private syncPickups(sim: GungeonSimulation): void {
    const room = sim.getCurrentRoom();
    let idx = 0;

    for (const pickup of room.pickups) {
      if (pickup.collected || idx >= this.pickupPool.length) {
        continue;
      }
      const slot = this.pickupPool[idx];
      if (!slot) {
        break;
      }
      this.activateSlot(slot);
      this.applyPickupGraphic(slot, pickup);

      const isCasing = pickup.kind === "casing";
      const bob = isCasing ? 0 : Math.sin(pickup.ageSec * 5 + pickup.id) * 2.5;
      slot.actor.pos.setTo(pickup.x, pickup.y + bob);
      slot.actor.rotation = 0;

      const scale =
        pickup.kind === "casing"
          ? 0.78
          : pickup.kind === "master-round"
            ? 1.25
            : pickup.kind === "gun-drop"
              ? 1.1
              : 1.05;
      slot.actor.scale.setTo(scale, scale);
      slot.actor.graphics.opacity = 1;
      this.pushShadow(pickup.x, pickup.y + 11, isCasing ? 7 : 12);
      idx += 1;
    }

    this.releaseTail(this.pickupPool, idx, this.activePickups);
    this.activePickups = idx;
  }

  private applyPickupGraphic(slot: PooledSlot, pickup: PickupState): void {
    if (pickup.kind === "gun-drop") {
      this.applyGunGraphic(slot, pickup.gunId ?? "ak-47");
      return;
    }

    if (pickup.kind === "passive-drop") {
      const passiveId = pickup.passiveId ?? "fat-bullets";
      this.applyPassiveOrbGraphic(slot, PASSIVES[passiveId].colorHex);
      return;
    }

    this.applyPickupArtGraphic(slot, pickup.kind);
  }

  private syncEnemies(sim: GungeonSimulation): void {
    let idx = 0;

    for (const enemy of sim.enemies) {
      if (!enemy.alive || idx >= this.enemyPool.length) {
        continue;
      }
      const slot = this.enemyPool[idx];
      if (!slot) {
        break;
      }
      this.activateSlot(slot);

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
        const cacheKey = `${category}|${enemy.kind}|${String(animStep)}|${flash ? "1" : "0"}`;
        const graphic = this.getOrCreateGraphic(cacheKey, () => {
          if (enemy.isBoss) {
            return this.atlas.getBossGraphic(enemy.kind as BossArtKey, flash);
          }
          return this.atlas.getEnemyGraphic(
            enemy.kind as EnemyArtKey,
            getEnemyAnimSampleSec(enemy, animStep),
            flash,
          );
        });
        slot.actor.graphics.use(graphic);
      }

      const targetZ = enemy.isBoss ? Z_BOSS : Z_ENEMY;
      if (slot.actor.z !== targetZ) {
        slot.actor.z = targetZ;
      }

      let xOffset = 0;
      let yOffset = enemy.isBoss ? -10 : -4;
      let scaleMag = 1;

      if (enemy.kind === "bullet-bat" || enemy.kind === "bookllet") {
        yOffset -= 6 + Math.sin(enemy.animTime * 6 + enemy.id) * 4;
      } else if (Math.hypot(enemy.vx, enemy.vy) > 10) {
        yOffset -= Math.abs(Math.sin(enemy.animTime * 9 + enemy.id)) * 2.5;
      }

      if (enemy.stunSec > 0) {
        xOffset = Math.sin(sim.runTimeSec * 48 + enemy.id) * 2.5;
      }
      if (enemy.enraged) {
        scaleMag = 1.07 + Math.sin(sim.runTimeSec * 14) * 0.04;
      }

      const flipX = enemy.facingX < 0 ? -1 : 1;
      slot.actor.pos.setTo(enemy.x + xOffset, enemy.y + yOffset);
      slot.actor.rotation = 0;
      slot.actor.scale.setTo(flipX * scaleMag, scaleMag);
      slot.actor.graphics.opacity = 1;

      const shadowY = enemy.isBoss ? enemy.y + 30 : enemy.y + 15;
      const shadowR = enemy.isBoss ? 34 : enemy.kind === "mini-blobulon" ? 10 : 15;
      this.pushShadow(enemy.x, shadowY, shadowR);
      idx += 1;
    }

    this.releaseTail(this.enemyPool, idx, this.activeEnemies);
    this.activeEnemies = idx;
  }

  private syncProjectiles(sim: GungeonSimulation): void {
    let idx = 0;

    for (const proj of sim.projectiles) {
      if (!proj.alive || idx >= this.projectilePool.length) {
        continue;
      }
      const slot = this.projectilePool[idx];
      if (!slot) {
        break;
      }
      this.activateSlot(slot);

      if (slot.graphicCategory !== "bullet" || slot.graphicId !== proj.visual) {
        slot.graphicCategory = "bullet";
        slot.graphicId = proj.visual;
        slot.graphicAnimStep = 0;
        slot.graphicFlash = false;
        slot.actor.graphics.use(createBulletGraphic(proj.visual));
      }

      slot.actor.pos.setTo(proj.x, proj.y);
      if (isDirectionalPlayerBullet(proj.visual)) {
        slot.actor.rotation = Math.atan2(proj.vy, proj.vx);
        const scale =
          proj.visual === "player-rocket" ? 1.12 : Math.max(0.95, Math.min(1.65, proj.radius / 5));
        slot.actor.scale.setTo(scale, scale);
      } else {
        slot.actor.rotation = 0;
        const baseR = proj.visual === "enemy-large" ? 10 : 5.5;
        const baseScale = Math.max(0.9, Math.min(1.55, proj.radius / baseR));
        const pulse = 1 + Math.sin(proj.ageSec * 16 + proj.id) * 0.06;
        const finalScale = baseScale * pulse;
        slot.actor.scale.setTo(finalScale, finalScale);
      }
      slot.actor.graphics.opacity = 1;
      idx += 1;
    }

    this.releaseTail(this.projectilePool, idx, this.activeProjectiles);
    this.activeProjectiles = idx;
  }

  private syncCasings(sim: GungeonSimulation): void {
    let idx = 0;

    for (const casing of sim.casings) {
      if (idx >= this.casingPool.length) {
        break;
      }
      const slot = this.casingPool[idx];
      if (!slot) {
        break;
      }
      this.activateSlot(slot);

      if (slot.graphicCategory !== "casing" || slot.graphicId !== casing.kind) {
        slot.graphicCategory = "casing";
        slot.graphicId = casing.kind;
        slot.graphicAnimStep = 0;
        slot.graphicFlash = false;
        slot.actor.graphics.use(createShellCasingGraphic(casing.kind));
      }

      slot.actor.pos.setTo(casing.x, casing.y);
      slot.actor.rotation = casing.rotation;
      slot.actor.scale.setTo(1, 1);
      slot.actor.graphics.opacity = computeCasingOpacity(casing.lifeSec);
      idx += 1;
    }

    this.releaseTail(this.casingPool, idx, this.activeCasings);
    this.activeCasings = idx;
  }
}
