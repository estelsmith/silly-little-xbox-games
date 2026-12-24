import { Actor, CollisionType, Label, vec, type Entity, type Scene } from "excalibur";
import {
  PoolableComponent,
  findOldestLivePoolActor,
  optimizeStaticActor,
} from "../../../shared/poolable.ts";
import { HazardComponent } from "../components/hazardComponent.ts";
import { ProjectileComponent } from "../components/projectileComponent.ts";
import { VehicleComponent } from "../components/vehicleComponent.ts";
import { VfxComponent } from "../components/vfxComponent.ts";
import {
  MAX_FLOATING_TEXT_POOL_SIZE,
  MAX_VFX_POOL_SIZE,
  type ActiveGadgetKind,
  type CivilianArchetype,
  type EnemyArchetype,
} from "../config.ts";
import {
  configureFloatingTextEntity,
  createFloatingTextEntity,
} from "../entities/floatingTextEntity.ts";
import {
  configureHazardEntity,
  createHazardEntity,
  type RoadHazardSpawnOptions,
} from "../entities/hazardEntity.ts";
import { HighwayParticleBatch } from "../entities/particleBatchEntity.ts";
import {
  configureProjectileEntity,
  createProjectileEntity,
  type HighwayProjectileSpawnOptions,
} from "../entities/projectileEntity.ts";
import {
  configureCivilianVehicleEntity,
  configureEnemyVehicleEntity,
  configureWeaponsVanEntity,
  createCivilianVehicleEntity,
  createEnemyVehicleEntity,
  createWeaponsVanEntity,
} from "../entities/vehicleEntity.ts";
import {
  configureFlashEntity,
  configureScorchEntity,
  configureShockwaveRingEntity,
} from "../entities/vfxEntity.ts";

const PARK_X = -10000;
const PARK_Y = -10000;
const MAX_ENEMY_POOL_SIZE = 24;
const MAX_CIVILIAN_POOL_SIZE = 24;
const MAX_VAN_POOL_SIZE = 3;
const MAX_PROJECTILE_POOL_SIZE = 64;
const MAX_HAZARD_POOL_SIZE = 28;

export class HighwayEntityPools {
  readonly particles = new HighwayParticleBatch();

  private readonly enemyFree: Actor[] = [];
  private readonly enemyAll: Actor[] = [];
  private readonly civilianFree: Actor[] = [];
  private readonly civilianAll: Actor[] = [];
  private readonly vanFree: Actor[] = [];
  private readonly vanAll: Actor[] = [];
  private readonly projectileFree: Actor[] = [];
  private readonly projectileAll: Actor[] = [];
  private readonly hazardFree: Actor[] = [];
  private readonly hazardAll: Actor[] = [];
  private readonly vfxFree: Actor[] = [];
  private readonly vfxAll: Actor[] = [];
  private readonly floatingTextFree: Label[] = [];
  private readonly floatingTextAll: Label[] = [];

  private enemyRecycleCursor = 0;
  private civilianRecycleCursor = 0;
  private vanRecycleCursor = 0;
  private projectileRecycleCursor = 0;
  private hazardRecycleCursor = 0;
  private vfxRecycleCursor = 0;
  private floatingTextRecycleCursor = 0;

  private readonly trafficEntities = new Set<Actor>();
  private readonly allEntities = new Set<Entity>();

  private warmed = false;

  constructor(private readonly scene: Scene) {}

  attachAndWarm(): void {
    if (this.warmed) {
      return;
    }
    this.warmed = true;
    this.particles.attachToScene(this.scene);

    for (let i = 0; i < 8; i += 1) {
      this.releaseParked(this.allocateEnemy());
      this.releaseParked(this.allocateCivilian());
    }
    this.releaseParked(this.allocateWeaponsVan());
    for (let i = 0; i < 32; i += 1) {
      this.releaseParked(this.allocateProjectile());
    }
    for (let i = 0; i < 12; i += 1) {
      this.releaseParked(this.allocateHazard());
      this.releaseParked(this.allocateFloatingText());
    }
    for (let i = 0; i < 24; i += 1) {
      this.releaseParked(this.allocateVfx());
    }
  }

  spawnEnemy(
    archetype: EnemyArchetype,
    x: number,
    y: number,
    laneIndex: number,
    initialSpeedMph?: number,
  ): Actor {
    let actor = this.enemyFree.pop();
    if (!actor) {
      if (this.enemyAll.length < MAX_ENEMY_POOL_SIZE) {
        actor = this.allocateEnemy();
      } else {
        actor =
          findOldestLivePoolActor(this.enemyAll, (a) => -a.get(VehicleComponent).ageSec) ??
          this.enemyAll[this.enemyRecycleCursor % this.enemyAll.length] ??
          this.allocateEnemy();
        this.enemyRecycleCursor = (this.enemyRecycleCursor + 1) % this.enemyAll.length;
      }
    }
    actor.get(PoolableComponent).inPool = false;
    configureEnemyVehicleEntity(actor, archetype, x, y, laneIndex, initialSpeedMph);
    return actor;
  }

  spawnCivilian(archetype: CivilianArchetype, x: number, y: number, laneIndex: number): Actor {
    let actor = this.civilianFree.pop();
    if (!actor) {
      if (this.civilianAll.length < MAX_CIVILIAN_POOL_SIZE) {
        actor = this.allocateCivilian();
      } else {
        actor =
          findOldestLivePoolActor(this.civilianAll, (a) => -a.get(VehicleComponent).ageSec) ??
          this.civilianAll[this.civilianRecycleCursor % this.civilianAll.length] ??
          this.allocateCivilian();
        this.civilianRecycleCursor = (this.civilianRecycleCursor + 1) % this.civilianAll.length;
      }
    }
    actor.get(PoolableComponent).inPool = false;
    configureCivilianVehicleEntity(actor, archetype, x, y, laneIndex);
    return actor;
  }

  spawnWeaponsVan(x: number, y: number, laneIndex: number, gadget: ActiveGadgetKind): Actor {
    let actor = this.vanFree.pop();
    if (!actor) {
      if (this.vanAll.length < MAX_VAN_POOL_SIZE) {
        actor = this.allocateWeaponsVan();
      } else {
        actor =
          findOldestLivePoolActor(this.vanAll, (a) => -a.get(VehicleComponent).ageSec) ??
          this.vanAll[this.vanRecycleCursor % this.vanAll.length] ??
          this.allocateWeaponsVan();
        this.vanRecycleCursor = (this.vanRecycleCursor + 1) % this.vanAll.length;
      }
    }
    actor.get(PoolableComponent).inPool = false;
    configureWeaponsVanEntity(actor, x, y, laneIndex, gadget);
    return actor;
  }

  spawnProjectile(options: HighwayProjectileSpawnOptions): Actor {
    let actor = this.projectileFree.pop();
    if (!actor) {
      if (this.projectileAll.length < MAX_PROJECTILE_POOL_SIZE) {
        actor = this.allocateProjectile();
      } else {
        actor =
          findOldestLivePoolActor(
            this.projectileAll,
            (a) => a.get(ProjectileComponent).remainingSec,
          ) ??
          this.projectileAll[this.projectileRecycleCursor % this.projectileAll.length] ??
          this.allocateProjectile();
        this.projectileRecycleCursor =
          (this.projectileRecycleCursor + 1) % this.projectileAll.length;
      }
    }
    actor.get(PoolableComponent).inPool = false;
    actor.removeTag("ex.is_sleeping");
    configureProjectileEntity(actor, options);
    return actor;
  }

  spawnHazard(options: RoadHazardSpawnOptions): Actor {
    let actor = this.hazardFree.pop();
    if (!actor) {
      if (this.hazardAll.length < MAX_HAZARD_POOL_SIZE) {
        actor = this.allocateHazard();
      } else {
        actor =
          findOldestLivePoolActor(this.hazardAll, (a) => a.get(HazardComponent).remainingSec) ??
          this.hazardAll[this.hazardRecycleCursor % this.hazardAll.length] ??
          this.allocateHazard();
        this.hazardRecycleCursor = (this.hazardRecycleCursor + 1) % this.hazardAll.length;
      }
    }
    actor.get(PoolableComponent).inPool = false;
    configureHazardEntity(actor, options);
    return actor;
  }

  spawnShockwaveRing(
    x: number,
    y: number,
    maxRadius: number,
    colorHex: string,
    lifetimeSec = 0.32,
    lineWidth = 5,
  ): Actor {
    const actor = this.acquireVfx();
    configureShockwaveRingEntity(actor, x, y, maxRadius, colorHex, lifetimeSec, lineWidth);
    return actor;
  }

  spawnFlash(x: number, y: number, radius: number, colorHex: string, lifetimeSec = 0.09): Actor {
    const actor = this.acquireVfx();
    configureFlashEntity(actor, x, y, radius, colorHex, lifetimeSec);
    return actor;
  }

  spawnScorch(x: number, y: number, radius = 34): Actor {
    const actor = this.acquireVfx();
    configureScorchEntity(actor, x, y, radius);
    return actor;
  }

  spawnFloatingText(
    x: number,
    y: number,
    text: string,
    colorHex = "#fde047",
    size = 20,
    lifetimeSec = 0.9,
  ): Label {
    let label = this.floatingTextFree.pop();
    if (!label) {
      if (this.floatingTextAll.length < MAX_FLOATING_TEXT_POOL_SIZE) {
        label = this.allocateFloatingText();
      } else {
        label =
          this.floatingTextAll[this.floatingTextRecycleCursor % this.floatingTextAll.length] ??
          this.allocateFloatingText();
        this.floatingTextRecycleCursor =
          (this.floatingTextRecycleCursor + 1) % this.floatingTextAll.length;
      }
    }
    label.get(PoolableComponent).inPool = false;
    label.removeTag("ex.is_sleeping");
    configureFloatingTextEntity(label, x, y, text, colorHex, size, lifetimeSec);
    return label;
  }

  releaseActiveWeaponsVans(): void {
    for (const van of this.vanAll) {
      this.releaseParked(van);
    }
  }

  releaseTrafficAndHazards(): void {
    for (const entity of this.trafficEntities) {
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
    this.enemyFree.length = 0;
    this.enemyAll.length = 0;
    this.civilianFree.length = 0;
    this.civilianAll.length = 0;
    this.vanFree.length = 0;
    this.vanAll.length = 0;
    this.projectileFree.length = 0;
    this.projectileAll.length = 0;
    this.hazardFree.length = 0;
    this.hazardAll.length = 0;
    this.vfxFree.length = 0;
    this.vfxAll.length = 0;
    this.floatingTextFree.length = 0;
    this.floatingTextAll.length = 0;
    this.trafficEntities.clear();
    this.allEntities.clear();
    this.enemyRecycleCursor = 0;
    this.civilianRecycleCursor = 0;
    this.vanRecycleCursor = 0;
    this.projectileRecycleCursor = 0;
    this.hazardRecycleCursor = 0;
    this.vfxRecycleCursor = 0;
    this.floatingTextRecycleCursor = 0;
    this.particles.clear();
    this.warmed = false;
  }

  detachAllGraphics(): void {
    this.releaseAll();
    for (const actor of this.trafficEntities) {
      actor.graphics.remove("default");
    }
    for (const actor of this.vfxAll) {
      actor.graphics.remove("default");
    }
  }

  private parkActor(actor: Actor): void {
    actor.graphics.isVisible = false;
    actor.vel.setTo(0, 0);
    actor.angularVelocity = 0;
    actor.rotation = 0;
    actor.pos.setTo(PARK_X, PARK_Y);
    if (!actor.hasTag("ex.is_sleeping")) {
      actor.addTag("ex.is_sleeping");
    }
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

  private acquireVfx(): Actor {
    let actor = this.vfxFree.pop();
    if (!actor) {
      if (this.vfxAll.length < MAX_VFX_POOL_SIZE) {
        actor = this.allocateVfx();
      } else {
        actor =
          findOldestLivePoolActor(this.vfxAll, (a) => a.get(VfxComponent).remainingSec) ??
          this.vfxAll[this.vfxRecycleCursor % this.vfxAll.length] ??
          this.allocateVfx();
        this.vfxRecycleCursor = (this.vfxRecycleCursor + 1) % this.vfxAll.length;
      }
    }
    actor.get(PoolableComponent).inPool = false;
    return actor;
  }

  private registerPooled<T extends Actor>(entity: T, freeList: T[], isTraffic: boolean): T {
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(entity);
      freeList.push(entity);
    });
    entity.addComponent(poolable);
    this.allEntities.add(entity);
    if (isTraffic) {
      this.trafficEntities.add(entity);
    }
    this.scene.add(entity);
    return entity;
  }

  private allocateEnemy(): Actor {
    const actor = createEnemyVehicleEntity("switcher", PARK_X, PARK_Y, 0);
    optimizeStaticActor(actor, { staticMotion: true, forceOnScreen: true });
    this.enemyAll.push(actor);
    return this.registerPooled(actor, this.enemyFree, true);
  }

  private allocateCivilian(): Actor {
    const actor = createCivilianVehicleEntity("sedan_blue", PARK_X, PARK_Y, 0);
    optimizeStaticActor(actor, { staticMotion: true, forceOnScreen: true });
    this.civilianAll.push(actor);
    return this.registerPooled(actor, this.civilianFree, true);
  }

  private allocateWeaponsVan(): Actor {
    const actor = createWeaponsVanEntity(PARK_X, PARK_Y, 2, "smoke_screen");
    optimizeStaticActor(actor, { staticMotion: true, forceOnScreen: true });
    this.vanAll.push(actor);
    return this.registerPooled(actor, this.vanFree, true);
  }

  private allocateProjectile(): Actor {
    const actor = createProjectileEntity({
      x: PARK_X,
      y: PARK_Y,
      vx: 0,
      vy: 0,
      kind: "mg",
      faction: "player",
      damage: 1,
      radius: 4,
      lifetimeSec: 0.1,
    });
    optimizeStaticActor(actor, { staticMotion: false, forceOnScreen: true });
    this.projectileAll.push(actor);
    return this.registerPooled(actor, this.projectileFree, true);
  }

  private allocateHazard(): Actor {
    const actor = createHazardEntity({
      kind: "world_oil",
      x: PARK_X,
      y: PARK_Y,
    });
    optimizeStaticActor(actor, { staticMotion: true, forceOnScreen: true });
    this.hazardAll.push(actor);
    return this.registerPooled(actor, this.hazardFree, true);
  }

  private allocateVfx(): Actor {
    const actor = new Actor({
      pos: vec(PARK_X, PARK_Y),
      z: 22,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(actor, { staticMotion: true, forceOnScreen: true });
    actor.addComponent(new VfxComponent({ kind: "flash", lifetimeSec: 0.05 }));
    this.vfxAll.push(actor);
    return this.registerPooled(actor, this.vfxFree, false);
  }

  private allocateFloatingText(): Label {
    const label = createFloatingTextEntity(PARK_X, PARK_Y, "");
    optimizeStaticActor(label, { staticMotion: false, forceOnScreen: true });
    this.floatingTextAll.push(label);
    return this.registerPooled(label, this.floatingTextFree, false);
  }
}
