import { Actor, System, SystemType, type Query, type World } from "excalibur";
import { LaneObjectComponent, type TurtleDiveState } from "../components/laneObjectComponent.ts";
import { BOARD_LEFT_X, BOARD_RIGHT_X } from "../config.ts";
import { syncLaneObjectGraphic } from "../entities/laneObjectEntity.ts";
import type { HoppersMatchState } from "../state/matchState.ts";

export function computeTurtleDiveState(
  canDive: boolean,
  phaseSec: number,
  cycleSec: number,
): TurtleDiveState {
  if (!canDive || cycleSec <= 0) {
    return "surface";
  }
  const normalized = (((phaseSec % cycleSec) + cycleSec) % cycleSec) / cycleSec;
  if (normalized < 0.56) {
    return "surface";
  }
  if (normalized < 0.74) {
    return "warning";
  }
  if (normalized < 0.92) {
    return "submerged";
  }
  return "warning";
}

export function wrapLaneX(x: number, direction: -1 | 1, width: number, wrapSpan: number): number {
  const halfW = width * 0.5;
  const span = Math.max(wrapSpan, BOARD_RIGHT_X - BOARD_LEFT_X + width + 40);
  if (direction > 0 && x - halfW > BOARD_RIGHT_X + 20) {
    return x - span;
  }
  if (direction < 0 && x + halfW < BOARD_LEFT_X - 20) {
    return x + span;
  }
  return x;
}

export class LaneMotionSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly query: Query<typeof LaneObjectComponent>;

  constructor(
    world: World,
    private readonly state: HoppersMatchState,
  ) {
    super();
    this.query = world.query([LaneObjectComponent]);
  }

  override onUpdate(elapsedMs: number): void {
    if (!this.state.shouldUpdateSim()) {
      return;
    }
    const dtSec = Math.min(elapsedMs / 1000, 0.05);

    // First pass: advance vehicles, logs, turtles, and crocodiles
    for (const entity of this.query.entities) {
      if (!(entity instanceof Actor) || entity.isKilled) continue;
      const comp = entity.get(LaneObjectComponent);
      if (comp.category === "snake" || comp.category === "lady_frog") {
        continue;
      }

      entity.pos.x += comp.velocityX * dtSec;
      entity.pos.x = wrapLaneX(entity.pos.x, comp.direction, comp.width, comp.wrapSpan);

      if (comp.category === "turtle") {
        if (comp.canDive) {
          comp.divePhaseSec = (comp.divePhaseSec + dtSec) % comp.diveCycleSec;
          comp.diveState = computeTurtleDiveState(true, comp.divePhaseSec, comp.diveCycleSec);
        } else {
          comp.diveState = "surface";
        }
      } else if (comp.category === "croc") {
        comp.jawPhaseSec = (comp.jawPhaseSec + dtSec) % 3.2;
        comp.jawsOpen = comp.jawPhaseSec >= 1.8 && comp.jawPhaseSec <= 2.75;
      }

      syncLaneObjectGraphic(entity, comp);
    }

    // Second pass: update log-bound passengers (snakes & escortable lady frogs)
    for (const entity of this.query.entities) {
      if (!(entity instanceof Actor) || entity.isKilled) continue;
      const comp = entity.get(LaneObjectComponent);
      if (comp.category !== "snake" && comp.category !== "lady_frog") {
        continue;
      }

      if (comp.category === "lady_frog") {
        if (comp.collected) {
          entity.graphics.isVisible = false;
          continue;
        }
        entity.graphics.isVisible = true;
        if (comp.hostLog && !comp.hostLog.isKilled) {
          entity.pos.x = comp.hostLog.pos.x + comp.localOffsetX;
          entity.pos.y = comp.hostLog.pos.y;
        }
        syncLaneObjectGraphic(entity, comp);
        continue;
      }

      // River snake patrols back and forth along its host log
      comp.localOffsetX += comp.patrolDir * comp.patrolSpeedPx * dtSec;
      if (comp.localOffsetX > comp.patrolHalfRange) {
        comp.localOffsetX = comp.patrolHalfRange;
        comp.patrolDir = -1;
      } else if (comp.localOffsetX < -comp.patrolHalfRange) {
        comp.localOffsetX = -comp.patrolHalfRange;
        comp.patrolDir = 1;
      }
      if (comp.hostLog && !comp.hostLog.isKilled) {
        entity.pos.x = comp.hostLog.pos.x + comp.localOffsetX;
        entity.pos.y = comp.hostLog.pos.y;
      }
      syncLaneObjectGraphic(entity, comp);
    }
  }
}
