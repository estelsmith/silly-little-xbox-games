import { Actor, CollisionType, Label, vec, type Entity, type Scene } from "excalibur";
import { PoolableComponent } from "../components/poolableComponent.ts";
import { VfxComponent } from "../components/vfxComponent.ts";
import type { ActiveGadgetKind, CivilianArchetype, EnemyArchetype } from "../config.ts";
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

export class HighwayEntityPools {
  readonly particles = new HighwayParticleBatch();

  private readonly enemyFree: Actor[] = [];
  private readonly civilianFree: Actor[] = [];
  private readonly vanFree: Actor[] = [];
  private readonly projectileFree: Actor[] = [];
  private readonly hazardFree: Actor[] = [];
  private readonly vfxFree: Actor[] = [];
  private readonly floatingTextFree: Label[] = [];

  private readonly trafficEntities = new Set<Entity>();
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
      this.releaseParked(this.allocateVfx());
      this.releaseParked(this.allocateFloatingText());
    }
  }

  isManagedEntity(entity: Entity): boolean {
    return (
      entity === this.particles.skidActor ||
      entity === this.particles.particleActor ||
      this.allEntities.has(entity)
    );
  }

  spawnEnemy(archetype: EnemyArchetype, x: number, y: number, laneIndex: number): Actor {
    const actor = this.enemyFree.pop() ?? this.allocateEnemy();
    actor.get(PoolableComponent).inPool = false;
    configureEnemyVehicleEntity(actor, archetype, x, y, laneIndex);
    return actor;
  }

  spawnCivilian(archetype: CivilianArchetype, x: number, y: number, laneIndex: number): Actor {
    const actor = this.civilianFree.pop() ?? this.allocateCivilian();
    actor.get(PoolableComponent).inPool = false;
    configureCivilianVehicleEntity(actor, archetype, x, y, laneIndex);
    return actor;
  }

  spawnWeaponsVan(x: number, y: number, laneIndex: number, gadget: ActiveGadgetKind): Actor {
    const actor = this.vanFree.pop() ?? this.allocateWeaponsVan();
    actor.get(PoolableComponent).inPool = false;
    configureWeaponsVanEntity(actor, x, y, laneIndex, gadget);
    return actor;
  }

  spawnProjectile(options: HighwayProjectileSpawnOptions): Actor {
    const actor = this.projectileFree.pop() ?? this.allocateProjectile();
    actor.get(PoolableComponent).inPool = false;
    configureProjectileEntity(actor, options);
    return actor;
  }

  spawnHazard(options: RoadHazardSpawnOptions): Actor {
    const actor = this.hazardFree.pop() ?? this.allocateHazard();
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
    const label = this.floatingTextFree.pop() ?? this.allocateFloatingText();
    label.get(PoolableComponent).inPool = false;
    configureFloatingTextEntity(label, x, y, text, colorHex, size, lifetimeSec);
    return label;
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
    this.particles.clear();
    this.enemyFree.length = 0;
    this.civilianFree.length = 0;
    this.vanFree.length = 0;
    this.projectileFree.length = 0;
    this.hazardFree.length = 0;
    this.vfxFree.length = 0;
    this.floatingTextFree.length = 0;
    this.trafficEntities.clear();
    this.allEntities.clear();
    this.warmed = false;
  }

  private parkActor(actor: Actor): void {
    actor.graphics.isVisible = false;
    actor.vel.setTo(0, 0);
    actor.angularVelocity = 0;
    actor.rotation = 0;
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

  private acquireVfx(): Actor {
    const actor = this.vfxFree.pop() ?? this.allocateVfx();
    actor.get(PoolableComponent).inPool = false;
    return actor;
  }

  private allocateEnemy(): Actor {
    const actor = createEnemyVehicleEntity("switcher", PARK_X, PARK_Y, 0);
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(actor);
      this.enemyFree.push(actor);
    });
    actor.addComponent(poolable);
    this.allEntities.add(actor);
    this.trafficEntities.add(actor);
    this.scene.add(actor);
    return actor;
  }

  private allocateCivilian(): Actor {
    const actor = createCivilianVehicleEntity("sedan_blue", PARK_X, PARK_Y, 0);
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(actor);
      this.civilianFree.push(actor);
    });
    actor.addComponent(poolable);
    this.allEntities.add(actor);
    this.trafficEntities.add(actor);
    this.scene.add(actor);
    return actor;
  }

  private allocateWeaponsVan(): Actor {
    const actor = createWeaponsVanEntity(PARK_X, PARK_Y, 2, "smoke_screen");
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(actor);
      this.vanFree.push(actor);
    });
    actor.addComponent(poolable);
    this.allEntities.add(actor);
    this.trafficEntities.add(actor);
    this.scene.add(actor);
    return actor;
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
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(actor);
      this.projectileFree.push(actor);
    });
    actor.addComponent(poolable);
    this.allEntities.add(actor);
    this.trafficEntities.add(actor);
    this.scene.add(actor);
    return actor;
  }

  private allocateHazard(): Actor {
    const actor = createHazardEntity({
      kind: "world_oil",
      x: PARK_X,
      y: PARK_Y,
    });
    const poolable = new PoolableComponent(() => {
      if (poolable.inPool) return;
      poolable.inPool = true;
      this.parkActor(actor);
      this.hazardFree.push(actor);
    });
    actor.addComponent(poolable);
    this.allEntities.add(actor);
    this.trafficEntities.add(actor);
    this.scene.add(actor);
    return actor;
  }

  private allocateVfx(): Actor {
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

  private allocateFloatingText(): Label {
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
}
