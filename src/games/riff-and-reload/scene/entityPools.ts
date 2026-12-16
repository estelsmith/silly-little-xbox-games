import {
  Actor,
  CollisionType,
  Label,
  PointerComponent,
  vec,
  type Entity,
  type Scene,
} from "excalibur";
import { FloatingTextComponent } from "../components/floatingTextComponent.ts";
import { GrenadeComponent } from "../components/grenadeComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { PickupComponent } from "../components/pickupComponent.ts";
import type { PlayerSlot } from "../components/playerComponent.ts";
import { ProjectileComponent } from "../components/projectileComponent.ts";
import { SpawnTelegraphComponent } from "../components/spawnTelegraphComponent.ts";
import { StageHazardComponent, type StageHazardKind } from "../components/stageHazardComponent.ts";
import { VfxComponent } from "../components/vfxComponent.ts";
import {
  PoolableComponent,
  findOldestLivePoolActor,
  optimizeStaticActor,
  releaseEntity,
} from "../../../shared/poolable.ts";
import type { EnemyArchetype, WeaponId } from "../config.ts";
import {
  configureBulletEntity,
  createBulletEntity,
  type BulletSpawnOptions,
} from "../entities/bulletEntity.ts";
import { configureEnemyEntity, createEnemyEntity } from "../entities/enemyEntity.ts";
import {
  configureFloatingTextEntity,
  configureWeaponCalloutEntity,
  createFloatingTextEntity,
  createPooledWeaponCalloutEntry,
  type PooledWeaponCalloutEntry,
} from "../entities/floatingTextEntity.ts";
import {
  configureGrenadeEntity,
  createGrenadeEntity,
  type GrenadeSpawnOptions,
} from "../entities/grenadeEntity.ts";
import { ParticleBatch, type HitParticleSpawnOptions } from "../entities/particleBatchEntity.ts";
import { configurePickupEntity, createPickupEntity } from "../entities/pickupEntity.ts";
import {
  configureSpawnTelegraphEntity,
  createSpawnTelegraphEntity,
} from "../entities/spawnTelegraphEntity.ts";
import {
  configureStageHazardEntity,
  createStageHazardEntity,
  type StageHazardOptions,
} from "../entities/stageHazardEntity.ts";
import {
  configureBeamTrailEntity,
  configureDashGhostEntity,
  configureMuzzleFlashEntity,
  configureScorchMarkEntity,
  configureShockwaveRingEntity,
  createPooledBeamTrailEntity,
  type BeamTrailRenderState,
} from "../entities/vfxEntity.ts";
import type { PickupKind } from "../state/matchState.ts";

const PARK_X = -10000;
const PARK_Y = -10000;

const MAX_POOL_BULLETS = 96;
const MAX_POOL_ENEMIES_PER_TYPE = 32;
const MAX_POOL_VFX = 40;
const MAX_POOL_BEAMS = 12;
const MAX_POOL_FLOATING_TEXTS = 24;
const MAX_POOL_WEAPON_CALLOUTS = 8;
const MAX_POOL_PICKUPS = 16;
const MAX_POOL_TELEGRAPHS = 24;
const MAX_POOL_HAZARDS = 16;
const MAX_POOL_GRENADES = 16;

interface PooledBeamEntry {
  readonly actor: Actor;
  readonly state: BeamTrailRenderState;
}

export interface PoolTelemetry {
  readonly allocations: number;
  readonly reuses: number;
  readonly totalPooledEntities: number;
}

function getBulletRemainingSec(actor: Actor): number {
  return actor.get(ProjectileComponent).remainingLifetimeSec;
}

function getVfxRemainingSec(actor: Actor): number {
  return actor.get(VfxComponent).remainingSec;
}

function getFloatingTextRemainingSec(label: Actor): number {
  return label.get(FloatingTextComponent).remainingSec;
}

function getPickupRemainingSec(actor: Actor): number {
  return actor.get(PickupComponent).remainingLifetimeSec;
}

function getTelegraphRemainingSec(actor: Actor): number {
  return actor.get(SpawnTelegraphComponent).remainingSec;
}

function getHazardRemainingSec(actor: Actor): number {
  return actor.get(StageHazardComponent).remainingSec;
}

function getGrenadeRemainingSec(actor: Actor): number {
  return actor.get(GrenadeComponent).remainingFuseSec;
}

function getEnemyRemainingHp(actor: Actor): number {
  return actor.get(HealthComponent).hp;
}

/**
 * Reusable entity object pools + fixed-capacity particle/casing batch renderer
 * for Riff & Reload. Dead actors are parked offscreen with `graphics.isVisible = false`
 * and recycled on demand, eliminating steady-state `new Actor()` / `.kill()` GC churn.
 */
export class RiffEntityPools {
  readonly particles = new ParticleBatch();

  private readonly bulletFree: Actor[] = [];
  private readonly bulletAll: Actor[] = [];
  private readonly enemyFree = new Map<EnemyArchetype, Actor[]>();
  private readonly enemyAll = new Map<EnemyArchetype, Actor[]>();
  private readonly vfxFree: Actor[] = [];
  private readonly vfxAll: Actor[] = [];
  private readonly beamFree: PooledBeamEntry[] = [];
  private readonly beamAll: PooledBeamEntry[] = [];
  private readonly floatingTextFree: Label[] = [];
  private readonly floatingTextAll: Label[] = [];
  private readonly weaponCalloutFree: PooledWeaponCalloutEntry[] = [];
  private readonly weaponCalloutAll: PooledWeaponCalloutEntry[] = [];
  private readonly pickupFree: Actor[] = [];
  private readonly pickupAll: Actor[] = [];
  private readonly telegraphFree: Actor[] = [];
  private readonly telegraphAll: Actor[] = [];
  private readonly hazardFree: Actor[] = [];
  private readonly hazardAll: Actor[] = [];
  private readonly grenadeFree: Actor[] = [];
  private readonly grenadeAll: Actor[] = [];

  private readonly combatEntities = new Set<Entity>();
  private readonly allEntities = new Set<Entity>();

  private allocations = 0;
  private reuses = 0;
  private warmed = false;

  constructor(private readonly scene: Scene) {}

  attachAndWarm(): void {
    if (this.warmed) {
      return;
    }
    this.warmed = true;
    this.particles.attachToScene(this.scene);

    // Pre-warm high-churn pools so even early waves avoid runtime spikes
    for (let i = 0; i < 48; i += 1) {
      this.releaseParked(this.allocateBullet());
    }
    for (let i = 0; i < 16; i += 1) {
      this.releaseParked(this.allocateVfxActor());
    }
    for (let i = 0; i < 4; i += 1) {
      this.releaseParked(this.allocateBeamEntry().actor);
      this.releaseParked(this.allocateGrenade());
      this.releaseParked(this.allocateWeaponCalloutEntry().label);
    }
    for (let i = 0; i < 12; i += 1) {
      this.releaseParked(this.allocateFloatingText());
    }
    for (let i = 0; i < 6; i += 1) {
      this.releaseParked(this.allocatePickup());
      this.releaseParked(this.allocateTelegraph());
    }
    for (let i = 0; i < 4; i += 1) {
      this.releaseParked(this.allocateHazard());
    }
    for (let i = 0; i < 10; i += 1) {
      this.releaseParked(this.allocateEnemy("rusher"));
    }
    for (let i = 0; i < 5; i += 1) {
      this.releaseParked(this.allocateEnemy("shooter"));
    }
    for (let i = 0; i < 3; i += 1) {
      this.releaseParked(this.allocateEnemy("spreader"));
    }
  }

  getStats(): PoolTelemetry {
    return {
      allocations: this.allocations,
      reuses: this.reuses,
      totalPooledEntities: this.allEntities.size,
    };
  }

  isManagedEntity(entity: Entity): boolean {
    return (
      entity === this.particles.casingActor ||
      entity === this.particles.particleActor ||
      this.allEntities.has(entity)
    );
  }

  spawnHitParticle(options: HitParticleSpawnOptions): void {
    this.particles.spawnHitParticle(options);
  }

  spawnShellCasing(x: number, y: number, aimAngle: number): void {
    this.particles.spawnShellCasing(x, y, aimAngle);
  }

  private acquireActor(
    free: Actor[],
    all: Actor[],
    cap: number,
    allocate: () => Actor,
    getRemainingSec: (actor: Actor) => number,
  ): Actor {
    let actor = free.pop();
    if (actor) {
      this.reuses += 1;
    } else if (all.length >= cap) {
      const oldest = findOldestLivePoolActor(all, getRemainingSec);
      if (oldest) {
        releaseEntity(oldest);
        actor = free.pop();
      }
      if (actor) {
        this.reuses += 1;
      } else {
        actor = allocate();
      }
    } else {
      actor = allocate();
    }
    actor.get(PoolableComponent).inPool = false;
    return actor;
  }

  spawnBullet(options: BulletSpawnOptions): Actor {
    const bullet = this.acquireActor(
      this.bulletFree,
      this.bulletAll,
      MAX_POOL_BULLETS,
      () => this.allocateBullet(),
      getBulletRemainingSec,
    );
    configureBulletEntity(bullet, options);
    return bullet;
  }

  spawnEnemy(archetype: EnemyArchetype, x: number, y: number, hpOverride?: number): Actor {
    let freeBucket = this.enemyFree.get(archetype);
    if (!freeBucket) {
      freeBucket = [];
      this.enemyFree.set(archetype, freeBucket);
    }
    let allBucket = this.enemyAll.get(archetype);
    if (!allBucket) {
      allBucket = [];
      this.enemyAll.set(archetype, allBucket);
    }
    const enemy = this.acquireActor(
      freeBucket,
      allBucket,
      MAX_POOL_ENEMIES_PER_TYPE,
      () => this.allocateEnemy(archetype),
      getEnemyRemainingHp,
    );
    configureEnemyEntity(enemy, archetype, x, y, hpOverride);
    return enemy;
  }

  spawnPickup(kind: PickupKind, x: number, y: number): Actor {
    const pickup = this.acquireActor(
      this.pickupFree,
      this.pickupAll,
      MAX_POOL_PICKUPS,
      () => this.allocatePickup(),
      getPickupRemainingSec,
    );
    configurePickupEntity(pickup, kind, x, y);
    return pickup;
  }

  spawnTelegraph(archetype: EnemyArchetype, x: number, y: number): Actor {
    const telegraph = this.acquireActor(
      this.telegraphFree,
      this.telegraphAll,
      MAX_POOL_TELEGRAPHS,
      () => this.allocateTelegraph(),
      getTelegraphRemainingSec,
    );
    configureSpawnTelegraphEntity(telegraph, archetype, x, y);
    return telegraph;
  }

  spawnStageHazard(
    kind: StageHazardKind,
    x: number,
    y: number,
    options?: StageHazardOptions,
  ): Actor {
    const hazard = this.acquireActor(
      this.hazardFree,
      this.hazardAll,
      MAX_POOL_HAZARDS,
      () => this.allocateHazard(),
      getHazardRemainingSec,
    );
    configureStageHazardEntity(hazard, kind, x, y, options);
    return hazard;
  }

  spawnGrenade(x: number, y: number, angle: number, options?: GrenadeSpawnOptions): Actor {
    const grenade = this.acquireActor(
      this.grenadeFree,
      this.grenadeAll,
      MAX_POOL_GRENADES,
      () => this.allocateGrenade(),
      getGrenadeRemainingSec,
    );
    configureGrenadeEntity(grenade, x, y, angle, options);
    return grenade;
  }

  spawnShockwaveRing(
    x: number,
    y: number,
    maxRadius: number,
    colorHex: string,
    lifetimeSec = 0.28,
    lineWidth = 4,
  ): Actor {
    const actor = this.acquireVfxActor();
    configureShockwaveRingEntity(actor, x, y, maxRadius, colorHex, lifetimeSec, lineWidth);
    return actor;
  }

  spawnMuzzleFlash(
    x: number,
    y: number,
    angle: number,
    colorHex = "#fef08a",
    scale = 1,
    wideCone = false,
  ): Actor {
    const actor = this.acquireVfxActor();
    configureMuzzleFlashEntity(actor, x, y, angle, colorHex, scale, wideCone);
    return actor;
  }

  spawnDashGhost(x: number, y: number, rotation: number, playerSlot: PlayerSlot = 0): Actor {
    const actor = this.acquireVfxActor();
    configureDashGhostEntity(actor, x, y, rotation, playerSlot);
    return actor;
  }

  spawnScorchMark(x: number, y: number, radius = 36): Actor {
    const actor = this.acquireVfxActor();
    configureScorchMarkEntity(actor, x, y, radius);
    return actor;
  }

  spawnBeamTrail(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    colorHex: string,
    width = 8,
    lifetimeSec = 0.14,
  ): Actor {
    let entry = this.beamFree.pop();
    if (entry) {
      this.reuses += 1;
    } else if (this.beamAll.length >= MAX_POOL_BEAMS) {
      let oldest: PooledBeamEntry | null = null;
      let lowestRemaining = Number.POSITIVE_INFINITY;
      for (const candidate of this.beamAll) {
        if (!candidate.actor.isKilled) {
          const rem = candidate.actor.get(VfxComponent).remainingSec;
          if (rem < lowestRemaining) {
            lowestRemaining = rem;
            oldest = candidate;
          }
        }
      }
      if (oldest) {
        releaseEntity(oldest.actor);
        entry = this.beamFree.pop();
      }
      if (entry) {
        this.reuses += 1;
      } else {
        entry = this.allocateBeamEntry();
      }
    } else {
      entry = this.allocateBeamEntry();
    }
    entry.actor.get(PoolableComponent).inPool = false;
    configureBeamTrailEntity(
      entry.actor,
      entry.state,
      x1,
      y1,
      x2,
      y2,
      colorHex,
      width,
      lifetimeSec,
    );
    return entry.actor;
  }

  spawnFloatingText(
    x: number,
    y: number,
    text: string,
    colorHex = "#fde047",
    size = 18,
    lifetimeSec = 0.8,
  ): Label {
    let label = this.floatingTextFree.pop();
    if (label) {
      this.reuses += 1;
    } else if (this.floatingTextAll.length >= MAX_POOL_FLOATING_TEXTS) {
      const oldest = findOldestLivePoolActor(this.floatingTextAll, getFloatingTextRemainingSec);
      if (oldest) {
        releaseEntity(oldest);
        label = this.floatingTextFree.pop();
      }
      if (label) {
        this.reuses += 1;
      } else {
        label = this.allocateFloatingText();
      }
    } else {
      label = this.allocateFloatingText();
    }
    label.get(PoolableComponent).inPool = false;
    configureFloatingTextEntity(label, x, y, text, colorHex, size, lifetimeSec);
    return label;
  }

  spawnWeaponCallout(
    x: number,
    y: number,
    weaponId: WeaponId,
    text: string,
    colorHex = "#fde047",
    size = 20,
    lifetimeSec = 1.4,
  ): Label {
    let entry = this.weaponCalloutFree.pop();
    if (entry) {
      this.reuses += 1;
    } else if (this.weaponCalloutAll.length >= MAX_POOL_WEAPON_CALLOUTS) {
      let oldest: Label | null = null;
      let minRemaining = Number.POSITIVE_INFINITY;
      for (const candidate of this.weaponCalloutAll) {
        if (!candidate.label.isKilled) {
          const rem = candidate.label.get(FloatingTextComponent).remainingSec;
          if (rem < minRemaining) {
            minRemaining = rem;
            oldest = candidate.label;
          }
        }
      }
      if (oldest) {
        releaseEntity(oldest);
        entry = this.weaponCalloutFree.pop();
      }
      if (entry) {
        this.reuses += 1;
      } else {
        entry = this.allocateWeaponCalloutEntry();
      }
    } else {
      entry = this.allocateWeaponCalloutEntry();
    }
    entry.label.get(PoolableComponent).inPool = false;
    configureWeaponCalloutEntity(entry, x, y, weaponId, text, colorHex, size, lifetimeSec);
    return entry.label;
  }

  releaseCombatEntities(): void {
    for (const entity of this.combatEntities) {
      this.releaseParked(entity);
    }
    this.particles.clear();
  }

  releaseAll(): void {
    for (const entity of this.allEntities) {
      this.releaseParked(entity);
    }
    this.particles.clear();
  }

  clear(): void {
    this.particles.clear();
    this.bulletFree.length = 0;
    this.bulletAll.length = 0;
    this.enemyFree.clear();
    this.enemyAll.clear();
    this.vfxFree.length = 0;
    this.vfxAll.length = 0;
    this.beamFree.length = 0;
    this.beamAll.length = 0;
    this.floatingTextFree.length = 0;
    this.floatingTextAll.length = 0;
    this.weaponCalloutFree.length = 0;
    this.weaponCalloutAll.length = 0;
    this.pickupFree.length = 0;
    this.pickupAll.length = 0;
    this.telegraphFree.length = 0;
    this.telegraphAll.length = 0;
    this.hazardFree.length = 0;
    this.hazardAll.length = 0;
    this.grenadeFree.length = 0;
    this.grenadeAll.length = 0;
    this.combatEntities.clear();
    this.allEntities.clear();
    this.allocations = 0;
    this.reuses = 0;
    this.warmed = false;
  }

  private parkActor(actor: Actor): void {
    actor.graphics.isVisible = false;
    for (const child of actor.children) {
      if (child instanceof Actor) {
        child.graphics.isVisible = false;
      }
    }
    actor.vel.setTo(0, 0);
    actor.angularVelocity = 0;
    actor.pos.setTo(PARK_X, PARK_Y);
  }

  private releaseParked(entity: Entity): void {
    if (entity.isKilled || !entity.has(PoolableComponent)) {
      return;
    }
    const poolable = entity.get(PoolableComponent);
    if (!poolable.inPool) {
      poolable.releaseToPool();
    }
  }

  private acquireVfxActor(): Actor {
    return this.acquireActor(
      this.vfxFree,
      this.vfxAll,
      MAX_POOL_VFX,
      () => this.allocateVfxActor(),
      getVfxRemainingSec,
    );
  }

  private allocateBullet(): Actor {
    this.allocations += 1;
    const bullet = createBulletEntity({
      x: PARK_X,
      y: PARK_Y,
      angle: 0,
      speed: 0,
      damage: 1,
      faction: "player",
    });
    bullet.removeComponent(PointerComponent, true);
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(bullet);
      this.bulletFree.push(bullet);
    });
    bullet.addComponent(poolable);
    this.bulletAll.push(bullet);
    this.allEntities.add(bullet);
    this.combatEntities.add(bullet);
    this.scene.add(bullet);
    return bullet;
  }

  private allocateEnemy(archetype: EnemyArchetype): Actor {
    this.allocations += 1;
    const enemy = createEnemyEntity(archetype, PARK_X, PARK_Y);
    enemy.removeComponent(PointerComponent, true);
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(enemy);
      let bucket = this.enemyFree.get(archetype);
      if (!bucket) {
        bucket = [];
        this.enemyFree.set(archetype, bucket);
      }
      bucket.push(enemy);
    });
    enemy.addComponent(poolable);
    let allBucket = this.enemyAll.get(archetype);
    if (!allBucket) {
      allBucket = [];
      this.enemyAll.set(archetype, allBucket);
    }
    allBucket.push(enemy);
    this.allEntities.add(enemy);
    this.combatEntities.add(enemy);
    this.scene.add(enemy);
    return enemy;
  }

  private allocateVfxActor(): Actor {
    this.allocations += 1;
    const actor = new Actor({
      pos: vec(PARK_X, PARK_Y),
      z: 22,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(actor, { forceOnScreen: true });
    actor.addComponent(new VfxComponent({ kind: "flash", lifetimeSec: 0.05 }));
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(actor);
      this.vfxFree.push(actor);
    });
    actor.addComponent(poolable);
    this.vfxAll.push(actor);
    this.allEntities.add(actor);
    this.scene.add(actor);
    return actor;
  }

  private allocateBeamEntry(): PooledBeamEntry {
    this.allocations += 1;
    const entry = createPooledBeamTrailEntity();
    optimizeStaticActor(entry.actor, { forceOnScreen: true });
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(entry.actor);
      this.beamFree.push(entry);
    });
    entry.actor.addComponent(poolable);
    this.beamAll.push(entry);
    this.allEntities.add(entry.actor);
    this.scene.add(entry.actor);
    return entry;
  }

  private allocateFloatingText(): Label {
    this.allocations += 1;
    const label = createFloatingTextEntity(PARK_X, PARK_Y, "");
    optimizeStaticActor(label, { forceOnScreen: true });
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(label);
      this.floatingTextFree.push(label);
    });
    label.addComponent(poolable);
    this.floatingTextAll.push(label);
    this.allEntities.add(label);
    this.scene.add(label);
    return label;
  }

  private allocateWeaponCalloutEntry(): PooledWeaponCalloutEntry {
    this.allocations += 1;
    const entry = createPooledWeaponCalloutEntry(PARK_X, PARK_Y);
    optimizeStaticActor(entry.label, { forceOnScreen: true });
    optimizeStaticActor(entry.iconActor, { forceOnScreen: true });
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(entry.label);
      this.weaponCalloutFree.push(entry);
    });
    entry.label.addComponent(poolable);
    this.weaponCalloutAll.push(entry);
    this.allEntities.add(entry.label);
    this.scene.add(entry.label);
    return entry;
  }

  private allocatePickup(): Actor {
    this.allocations += 1;
    const pickup = createPickupEntity("health", PARK_X, PARK_Y);
    optimizeStaticActor(pickup);
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(pickup);
      this.pickupFree.push(pickup);
    });
    pickup.addComponent(poolable);
    this.pickupAll.push(pickup);
    this.allEntities.add(pickup);
    this.combatEntities.add(pickup);
    this.scene.add(pickup);
    return pickup;
  }

  private allocateTelegraph(): Actor {
    this.allocations += 1;
    const telegraph = createSpawnTelegraphEntity("rusher", PARK_X, PARK_Y);
    optimizeStaticActor(telegraph);
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(telegraph);
      this.telegraphFree.push(telegraph);
    });
    telegraph.addComponent(poolable);
    this.telegraphAll.push(telegraph);
    this.allEntities.add(telegraph);
    this.combatEntities.add(telegraph);
    this.scene.add(telegraph);
    return telegraph;
  }

  private allocateHazard(): Actor {
    this.allocations += 1;
    const hazard = createStageHazardEntity("flame_vent", PARK_X, PARK_Y);
    optimizeStaticActor(hazard, { forceOnScreen: true });
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(hazard);
      this.hazardFree.push(hazard);
    });
    hazard.addComponent(poolable);
    this.hazardAll.push(hazard);
    this.allEntities.add(hazard);
    this.combatEntities.add(hazard);
    this.scene.add(hazard);
    return hazard;
  }

  private allocateGrenade(): Actor {
    this.allocations += 1;
    const grenade = createGrenadeEntity(PARK_X, PARK_Y, 0, { speed: 0 });
    grenade.removeComponent(PointerComponent, true);
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(grenade);
      this.grenadeFree.push(grenade);
    });
    grenade.addComponent(poolable);
    this.grenadeAll.push(grenade);
    this.allEntities.add(grenade);
    this.combatEntities.add(grenade);
    this.scene.add(grenade);
    return grenade;
  }
}
