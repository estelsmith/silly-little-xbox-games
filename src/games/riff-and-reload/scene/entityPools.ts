import { Actor, CollisionType, Label, vec, type Entity, type Scene } from "excalibur";
import type { PlayerSlot } from "../components/playerComponent.ts";
import { PoolableComponent } from "../../../shared/poolable.ts";
import { VfxComponent } from "../components/vfxComponent.ts";
import type { EnemyArchetype } from "../config.ts";
import {
  configureBulletEntity,
  createBulletEntity,
  type BulletSpawnOptions,
} from "../entities/bulletEntity.ts";
import { configureEnemyEntity, createEnemyEntity } from "../entities/enemyEntity.ts";
import {
  configureFloatingTextEntity,
  createFloatingTextEntity,
} from "../entities/floatingTextEntity.ts";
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
import type { StageHazardKind } from "../components/stageHazardComponent.ts";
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

interface PooledBeamEntry {
  readonly actor: Actor;
  readonly state: BeamTrailRenderState;
}

export interface PoolTelemetry {
  readonly allocations: number;
  readonly reuses: number;
  readonly totalPooledEntities: number;
}

/**
 * Reusable entity object pools + fixed-capacity particle/casing batch renderer
 * for Riff & Reload. Dead actors are parked offscreen with `graphics.isVisible = false`
 * and recycled on demand, eliminating steady-state `new Actor()` / `.kill()` GC churn.
 */
export class RiffEntityPools {
  readonly particles = new ParticleBatch();

  private readonly bulletFree: Actor[] = [];
  private readonly enemyFree = new Map<EnemyArchetype, Actor[]>();
  private readonly vfxFree: Actor[] = [];
  private readonly beamFree: PooledBeamEntry[] = [];
  private readonly floatingTextFree: Label[] = [];
  private readonly pickupFree: Actor[] = [];
  private readonly telegraphFree: Actor[] = [];
  private readonly hazardFree: Actor[] = [];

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

  spawnBullet(options: BulletSpawnOptions): Actor {
    let bullet = this.bulletFree.pop();
    if (bullet) {
      this.reuses += 1;
    } else {
      bullet = this.allocateBullet();
    }
    bullet.get(PoolableComponent).inPool = false;
    configureBulletEntity(bullet, options);
    return bullet;
  }

  spawnEnemy(archetype: EnemyArchetype, x: number, y: number, hpOverride?: number): Actor {
    const bucket = this.enemyFree.get(archetype);
    let enemy = bucket?.pop();
    if (enemy) {
      this.reuses += 1;
    } else {
      enemy = this.allocateEnemy(archetype);
    }
    enemy.get(PoolableComponent).inPool = false;
    configureEnemyEntity(enemy, archetype, x, y, hpOverride);
    return enemy;
  }

  spawnPickup(kind: PickupKind, x: number, y: number): Actor {
    let pickup = this.pickupFree.pop();
    if (pickup) {
      this.reuses += 1;
    } else {
      pickup = this.allocatePickup();
    }
    pickup.get(PoolableComponent).inPool = false;
    configurePickupEntity(pickup, kind, x, y);
    return pickup;
  }

  spawnTelegraph(archetype: EnemyArchetype, x: number, y: number): Actor {
    let telegraph = this.telegraphFree.pop();
    if (telegraph) {
      this.reuses += 1;
    } else {
      telegraph = this.allocateTelegraph();
    }
    telegraph.get(PoolableComponent).inPool = false;
    configureSpawnTelegraphEntity(telegraph, archetype, x, y);
    return telegraph;
  }

  spawnStageHazard(
    kind: StageHazardKind,
    x: number,
    y: number,
    options?: StageHazardOptions,
  ): Actor {
    let hazard = this.hazardFree.pop();
    if (hazard) {
      this.reuses += 1;
    } else {
      hazard = this.allocateHazard();
    }
    hazard.get(PoolableComponent).inPool = false;
    configureStageHazardEntity(hazard, kind, x, y, options);
    return hazard;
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
    } else {
      label = this.allocateFloatingText();
    }
    label.get(PoolableComponent).inPool = false;
    configureFloatingTextEntity(label, x, y, text, colorHex, size, lifetimeSec);
    return label;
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
    this.enemyFree.clear();
    this.vfxFree.length = 0;
    this.beamFree.length = 0;
    this.floatingTextFree.length = 0;
    this.pickupFree.length = 0;
    this.telegraphFree.length = 0;
    this.hazardFree.length = 0;
    this.combatEntities.clear();
    this.allEntities.clear();
    this.allocations = 0;
    this.reuses = 0;
    this.warmed = false;
  }

  private parkActor(actor: Actor): void {
    actor.graphics.isVisible = false;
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
    let actor = this.vfxFree.pop();
    if (actor) {
      this.reuses += 1;
    } else {
      actor = this.allocateVfxActor();
    }
    actor.get(PoolableComponent).inPool = false;
    return actor;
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
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(bullet);
      this.bulletFree.push(bullet);
    });
    bullet.addComponent(poolable);
    this.allEntities.add(bullet);
    this.combatEntities.add(bullet);
    this.scene.add(bullet);
    return bullet;
  }

  private allocateEnemy(archetype: EnemyArchetype): Actor {
    this.allocations += 1;
    const enemy = createEnemyEntity(archetype, PARK_X, PARK_Y);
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
    actor.addComponent(new VfxComponent({ kind: "flash", lifetimeSec: 0.05 }));
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(actor);
      this.vfxFree.push(actor);
    });
    actor.addComponent(poolable);
    this.allEntities.add(actor);
    this.scene.add(actor);
    return actor;
  }

  private allocateBeamEntry(): PooledBeamEntry {
    this.allocations += 1;
    const entry = createPooledBeamTrailEntity();
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(entry.actor);
      this.beamFree.push(entry);
    });
    entry.actor.addComponent(poolable);
    this.allEntities.add(entry.actor);
    this.scene.add(entry.actor);
    return entry;
  }

  private allocateFloatingText(): Label {
    this.allocations += 1;
    const label = createFloatingTextEntity(PARK_X, PARK_Y, "");
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(label);
      this.floatingTextFree.push(label);
    });
    label.addComponent(poolable);
    this.allEntities.add(label);
    this.scene.add(label);
    return label;
  }

  private allocatePickup(): Actor {
    this.allocations += 1;
    const pickup = createPickupEntity("health", PARK_X, PARK_Y);
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(pickup);
      this.pickupFree.push(pickup);
    });
    pickup.addComponent(poolable);
    this.allEntities.add(pickup);
    this.combatEntities.add(pickup);
    this.scene.add(pickup);
    return pickup;
  }

  private allocateTelegraph(): Actor {
    this.allocations += 1;
    const telegraph = createSpawnTelegraphEntity("rusher", PARK_X, PARK_Y);
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(telegraph);
      this.telegraphFree.push(telegraph);
    });
    telegraph.addComponent(poolable);
    this.allEntities.add(telegraph);
    this.combatEntities.add(telegraph);
    this.scene.add(telegraph);
    return telegraph;
  }

  private allocateHazard(): Actor {
    this.allocations += 1;
    const hazard = createStageHazardEntity("flame_vent", PARK_X, PARK_Y);
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(hazard);
      this.hazardFree.push(hazard);
    });
    hazard.addComponent(poolable);
    this.allEntities.add(hazard);
    this.combatEntities.add(hazard);
    this.scene.add(hazard);
    return hazard;
  }
}
