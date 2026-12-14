import { Actor, System, SystemType, type Label, type Query, type World } from "excalibur";
import { FloatingTextComponent } from "../components/floatingTextComponent.ts";
import { isLiveActor, isLiveLabel, releaseEntity } from "../../../shared/poolable.ts";
import { ProjectileComponent } from "../components/projectileComponent.ts";
import { VfxComponent } from "../components/vfxComponent.ts";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  MAX_FLOATING_TEXTS,
  MAX_SCORCH_MARKS,
  MAX_VFX_ENTITIES,
} from "../config.ts";
import type { RiffEntityPools } from "../scene/entityPools.ts";
import type { MatchState } from "../state/matchState.ts";

export class LifetimeSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly projectileQuery: Query<typeof ProjectileComponent>;
  private readonly vfxQuery: Query<typeof VfxComponent>;
  private readonly textQuery: Query<typeof FloatingTextComponent>;
  private readonly liveVfxScratch: Actor[] = [];
  private readonly liveTextScratch: Label[] = [];

  constructor(
    world: World,
    private readonly state: MatchState,
    private readonly pools?: RiffEntityPools,
  ) {
    super();
    this.projectileQuery = world.query([ProjectileComponent]);
    this.vfxQuery = world.query([VfxComponent]);
    this.textQuery = world.query([FloatingTextComponent]);
  }

  clearScratch(): void {
    this.liveVfxScratch.length = 0;
    this.liveTextScratch.length = 0;
  }

  override onUpdate(elapsedMs: number): void {
    if (this.state.isSimulationHalted) {
      return;
    }

    const dtSec = elapsedMs / 1000;

    // 1. Fixed-capacity batch particles & shell casings (zero Actor/ECS churn)
    this.pools?.particles.step(dtSec);

    // 2. Projectiles: TTL + out-of-bounds cleanup
    for (const entity of this.projectileQuery.entities) {
      if (!isLiveActor(entity)) {
        continue;
      }
      const proj = entity.get(ProjectileComponent);
      proj.remainingLifetimeSec -= dtSec;
      if (
        proj.remainingLifetimeSec <= 0 ||
        entity.pos.x < -30 ||
        entity.pos.x > ARENA_WIDTH + 30 ||
        entity.pos.y < -30 ||
        entity.pos.y > ARENA_HEIGHT + 30
      ) {
        releaseEntity(entity);
      }
    }

    // 3. VFX entities (shockwave rings, muzzle flashes, dash ghosts, scorch marks, beams)
    const liveVfx = this.liveVfxScratch;
    liveVfx.length = 0;
    let scorchCount = 0;
    for (const entity of this.vfxQuery.entities) {
      if (isLiveActor(entity)) {
        liveVfx.push(entity);
        if (entity.get(VfxComponent).kind === "scorch") {
          scorchCount += 1;
        }
      }
    }
    let evictedVfxCount = 0;
    let excessScorch = scorchCount - MAX_SCORCH_MARKS;
    while (excessScorch > 0) {
      let oldestScorch: Actor | null = null;
      let minRemaining = Number.POSITIVE_INFINITY;
      for (const entity of liveVfx) {
        if (!isLiveActor(entity)) continue;
        const comp = entity.get(VfxComponent);
        if (comp.kind === "scorch" && comp.remainingSec < minRemaining) {
          minRemaining = comp.remainingSec;
          oldestScorch = entity;
        }
      }
      if (!oldestScorch) {
        break;
      }
      releaseEntity(oldestScorch);
      evictedVfxCount += 1;
      excessScorch -= 1;
    }

    let excessVfx = liveVfx.length - evictedVfxCount - MAX_VFX_ENTITIES;
    while (excessVfx > 0) {
      let oldestVfx: Actor | null = null;
      let minRemaining = Number.POSITIVE_INFINITY;
      for (const entity of liveVfx) {
        if (!isLiveActor(entity)) continue;
        const remaining = entity.get(VfxComponent).remainingSec;
        if (remaining < minRemaining) {
          minRemaining = remaining;
          oldestVfx = entity;
        }
      }
      if (!oldestVfx) {
        break;
      }
      releaseEntity(oldestVfx);
      excessVfx -= 1;
    }

    for (const entity of liveVfx) {
      if (!isLiveActor(entity)) {
        continue;
      }
      const comp = entity.get(VfxComponent);
      comp.remainingSec -= dtSec;
      const progress = 1 - Math.max(0, comp.remainingSec) / comp.totalSec;
      if (comp.kind !== "beam") {
        const scale = comp.startScale + (comp.endScale - comp.startScale) * progress;
        entity.scale.setTo(scale, scale);
      }

      if (comp.kind === "scorch") {
        // Scorch stays visible, then gently fades during final 3s
        const fade = comp.remainingSec < 3 ? Math.max(0, comp.remainingSec / 3) : 1;
        entity.graphics.opacity = comp.startOpacity * fade;
      } else if (comp.kind !== "beam") {
        entity.graphics.opacity = Math.max(0, comp.startOpacity * (1 - progress));
      }

      if (comp.remainingSec <= 0) {
        releaseEntity(entity);
      }
    }

    // 4. Floating text popups
    const liveTexts = this.liveTextScratch;
    liveTexts.length = 0;
    for (const entity of this.textQuery.entities) {
      if (isLiveLabel(entity)) {
        liveTexts.push(entity);
      }
    }
    let excessTexts = liveTexts.length - MAX_FLOATING_TEXTS;
    while (excessTexts > 0) {
      let oldestText: Label | null = null;
      let minRemaining = Number.POSITIVE_INFINITY;
      for (const entity of liveTexts) {
        if (!isLiveLabel(entity)) continue;
        const remaining = entity.get(FloatingTextComponent).remainingSec;
        if (remaining < minRemaining) {
          minRemaining = remaining;
          oldestText = entity;
        }
      }
      if (!oldestText) {
        break;
      }
      releaseEntity(oldestText);
      excessTexts -= 1;
    }

    for (const entity of liveTexts) {
      if (!isLiveLabel(entity)) {
        continue;
      }
      const comp = entity.get(FloatingTextComponent);
      comp.remainingSec -= dtSec;
      entity.pos.y -= comp.riseSpeedPxPerSec * dtSec;
      const opacity = Math.max(0, comp.remainingSec / comp.totalSec);
      entity.graphics.opacity = opacity;
      for (const child of entity.children) {
        if (child instanceof Actor) {
          child.graphics.opacity = opacity;
        }
      }
      if (comp.remainingSec <= 0) {
        releaseEntity(entity);
      }
    }
  }
}
