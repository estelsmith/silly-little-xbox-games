import { Actor, CollisionType, Label, vec, type Entity, type Scene } from "excalibur";
import { PoolableComponent } from "../../../shared/poolable.ts";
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

export class HighwayEntityPools {
  readonly particles = new HighwayParticleBatch();

  private readonly enemyFree: Actor[] = [];
  private readonly civilianFree: Actor[] = [];
  private readonly vanFree: Actor[] = [];
  private readonly projectileFree: Actor[] = [];
  private readonly hazardFree: Actor[] = [];
  private readonly vfxFree: Actor[] = [];
  private readonly vfxAll: Actor[] = [];
  private readonly floatingTextFree: Label[] = [];
  private readonly floatingTextAll: Label[] = [];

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
    const actor = this.enemyFree.pop() ?? this.allocateEnemy();
    actor.get(PoolableComponent).inPool = false;
    configureEnemyVehicleEntity(actor, archetype, x, y, laneIndex, initialSpeedMph);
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
        actor = this.vfxAll[this.vfxRecycleCursor % this.vfxAll.length] ?? this.allocateVfx();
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
    return this.registerPooled(
      createEnemyVehicleEntity("switcher", PARK_X, PARK_Y, 0),
      this.enemyFree,
      true,
    );
  }

  private allocateCivilian(): Actor {
    return this.registerPooled(
      createCivilianVehicleEntity("sedan_blue", PARK_X, PARK_Y, 0),
      this.civilianFree,
      true,
    );
  }

  private allocateWeaponsVan(): Actor {
    return this.registerPooled(
      createWeaponsVanEntity(PARK_X, PARK_Y, 2, "smoke_screen"),
      this.vanFree,
      true,
    );
  }

  private allocateProjectile(): Actor {
    return this.registerPooled(
      createProjectileEntity({
        x: PARK_X,
        y: PARK_Y,
        vx: 0,
        vy: 0,
        kind: "mg",
        faction: "player",
        damage: 1,
        radius: 4,
        lifetimeSec: 0.1,
      }),
      this.projectileFree,
      true,
    );
  }

  private allocateHazard(): Actor {
    return this.registerPooled(
      createHazardEntity({
        kind: "world_oil",
        x: PARK_X,
        y: PARK_Y,
      }),
      this.hazardFree,
      true,
    );
  }

  private allocateVfx(): Actor {
    const actor = new Actor({
      pos: vec(PARK_X, PARK_Y),
      z: 22,
      collisionType: CollisionType.PreventCollision,
    });
    actor.addComponent(new VfxComponent({ kind: "flash", lifetimeSec: 0.05 }));
    this.vfxAll.push(actor);
    return this.registerPooled(actor, this.vfxFree, false);
  }

  private allocateFloatingText(): Label {
    const label = createFloatingTextEntity(PARK_X, PARK_Y, "");
    this.floatingTextAll.push(label);
    return this.registerPooled(label, this.floatingTextFree, false);
  }
}
