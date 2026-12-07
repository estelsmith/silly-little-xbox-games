import { System, SystemType, type Query, type World } from "excalibur";
import { HazardComponent } from "../components/hazardComponent.ts";
import { isLiveActor, isLiveLabel, releaseEntity } from "../components/poolableComponent.ts";
import { ProjectileComponent } from "../components/projectileComponent.ts";
import { VfxComponent } from "../components/vfxComponent.ts";
import { HIGHWAY_HEIGHT, HIGHWAY_WIDTH, SPEED_MPH_TO_PX_PER_SEC } from "../config.ts";
import type { HighwayEntityPools } from "../scene/entityPools.ts";
import type { HighwayMatchState } from "../state/matchState.ts";

export class LifetimeSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly projectileQuery: Query<typeof ProjectileComponent>;
  private readonly hazardQuery: Query<typeof HazardComponent>;
  private readonly vfxQuery: Query<typeof VfxComponent>;

  constructor(
    world: World,
    private readonly state: HighwayMatchState,
    private readonly pools: HighwayEntityPools,
  ) {
    super();
    this.projectileQuery = world.query([ProjectileComponent]);
    this.hazardQuery = world.query([HazardComponent]);
    this.vfxQuery = world.query([VfxComponent]);
  }

  override onUpdate(elapsedMs: number): void {
    if (!this.state.shouldUpdateSim()) {
      return;
    }
    const dtSec = Math.min(0.05, Math.max(0, elapsedMs / 1000));
    const roadScrollPx = this.state.speedMph * SPEED_MPH_TO_PX_PER_SEC * dtSec;

    this.state.stepTimers(dtSec);
    this.pools.particles.step(dtSec, this.state);

    // Projectiles
    for (const entity of this.projectileQuery.entities) {
      if (!isLiveActor(entity)) continue;
      const proj = entity.get(ProjectileComponent);
      proj.remainingSec -= dtSec;
      if (
        proj.remainingSec <= 0 ||
        entity.pos.y < -80 ||
        entity.pos.y > HIGHWAY_HEIGHT + 80 ||
        entity.pos.x < -80 ||
        entity.pos.x > HIGHWAY_WIDTH + 80
      ) {
        releaseEntity(entity);
      }
    }

    // Road Hazards (scroll with highway + fade out)
    for (const entity of this.hazardQuery.entities) {
      if (!isLiveActor(entity)) continue;
      const hazard = entity.get(HazardComponent);
      hazard.remainingSec -= dtSec;
      entity.pos.y += roadScrollPx * hazard.scrollFactor;
      if (hazard.kind === "smoke_cloud") {
        const progress =
          1 - Math.max(0, hazard.remainingSec / Math.max(0.01, hazard.maxLifetimeSec));
        const s = 0.85 + progress * 0.55;
        entity.scale.setTo(s, s);
        entity.graphics.opacity = Math.max(0, 1 - progress * 0.9);
      }
      if (hazard.remainingSec <= 0 || entity.pos.y > HIGHWAY_HEIGHT + 140) {
        releaseEntity(entity);
      }
    }

    // Pooled VFX & Floating Text
    for (const entity of this.vfxQuery.entities) {
      if (!isLiveActor(entity) && !isLiveLabel(entity)) continue;
      const vfx = entity.get(VfxComponent);
      vfx.remainingSec -= dtSec;
      if (vfx.remainingSec <= 0) {
        releaseEntity(entity);
        continue;
      }
      if (vfx.scrollWithRoad) {
        entity.pos.y += roadScrollPx;
      }
      const progress = 1 - vfx.remainingSec / vfx.totalSec;
      const s = vfx.startScale + (vfx.endScale - vfx.startScale) * progress;
      entity.scale.setTo(s, s);
      if (vfx.fadeOut) {
        entity.graphics.opacity = Math.max(0, 1 - progress);
      }
    }
  }
}
