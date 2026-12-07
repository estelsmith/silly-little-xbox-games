import { Actor, System, SystemType, type Query, type World } from "excalibur";
import { VfxComponent } from "../components/vfxComponent.ts";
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
    const dtSec = Math.min(elapsedMs / 1000, 0.05);
    this.particles.step(dtSec);

    for (const entity of this.query.entities) {
      if (!(entity instanceof Actor) || entity.isKilled) continue;
      const vfx = entity.get(VfxComponent);
      vfx.remainingSec -= dtSec;
      if (vfx.remainingSec <= 0) {
        entity.kill();
        continue;
      }
      entity.graphics.opacity = Math.max(0, Math.min(1, vfx.remainingSec / vfx.totalSec));
    }
  }
}
