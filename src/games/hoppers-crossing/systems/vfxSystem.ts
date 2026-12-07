import { Actor, System, SystemType, type Query, type World } from "excalibur";
import { VfxComponent } from "../components/vfxComponent.ts";
import { MAX_FRAME_DT_SEC } from "../config.ts";
import { VFX_PARK_X, VFX_PARK_Y } from "../entities/floatingTextEntity.ts";
import type { CrossingParticleBatch } from "../entities/particleBatchEntity.ts";
import type { HoppersMatchState } from "../state/matchState.ts";

export class VfxSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly query: Query<typeof VfxComponent>;

  constructor(
    world: World,
    private readonly state: HoppersMatchState,
    private readonly particles: CrossingParticleBatch,
  ) {
    super();
    this.query = world.query([VfxComponent]);
  }

  override onUpdate(elapsedMs: number): void {
    if (!this.state.shouldUpdateSim()) {
      return;
    }
    const dtSec = Math.min(elapsedMs / 1000, MAX_FRAME_DT_SEC);
    this.particles.step(dtSec);

    for (const entity of this.query.entities) {
      if (!(entity instanceof Actor) || entity.isKilled) continue;
      const vfx = entity.get(VfxComponent);
      if (!vfx.active) continue;

      vfx.remainingSec -= dtSec;
      if (vfx.remainingSec <= 0) {
        if (vfx.pooled) {
          vfx.deactivate();
          entity.graphics.isVisible = false;
          entity.pos.setTo(VFX_PARK_X, VFX_PARK_Y);
        } else {
          entity.kill();
        }
        continue;
      }

      // Integrate floating motion here (instead of Actor.vel) so labels freeze cleanly on pause
      entity.pos.y += vfx.vy * dtSec;
      entity.graphics.opacity = Math.max(0, Math.min(1, vfx.remainingSec / vfx.totalSec));
    }
  }
}
