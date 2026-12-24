import { Actor, System, SystemType, type Query, type World } from "excalibur";
import { LaneObjectComponent, type TurtleDiveState } from "../components/laneObjectComponent.ts";
import {
  BOARD_LEFT_X,
  BOARD_RIGHT_X,
  CROC_JAW_CYCLE_SEC,
  CROC_JAW_OPEN_END_SEC,
  CROC_JAW_OPEN_START_SEC,
  MAX_FRAME_DT_SEC,
  TURTLE_DIVE_SUBMERGED_RATIO,
  TURTLE_DIVE_SURFACE_RATIO,
  TURTLE_DIVE_WARNING_RATIO,
} from "../config.ts";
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
  if (normalized < TURTLE_DIVE_SURFACE_RATIO) {
    return "surface";
  }
  if (normalized < TURTLE_DIVE_WARNING_RATIO) {
    return "warning";
  }
  if (normalized < TURTLE_DIVE_SUBMERGED_RATIO) {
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
  private readonly passengers: Actor[] = [];

  constructor(
    world: World,
    private readonly state: HoppersMatchState,
  ) {
    super();
    this.query = world.query([LaneObjectComponent]);
  }

  clearScratch(): void {
    this.passengers.length = 0;
  }

  override onUpdate(elapsedMs: number): void {
    if (!this.state.shouldUpdateSim()) {
      return;
    }
    const dtSec = Math.min(elapsedMs / 1000, MAX_FRAME_DT_SEC);
    this.passengers.length = 0;

    // Single pass for vehicles/logs/turtles/crocs while collecting log-bound passengers
    for (const entity of this.query.entities) {
      if (!(entity instanceof Actor) || entity.isKilled) continue;
      const comp = entity.get(LaneObjectComponent);
      if (!comp.active) continue;

      if (comp.category === "snake" || comp.category === "lady_frog") {
        this.passengers.push(entity);
        continue;
      }

      entity.pos.x += comp.velocityX * dtSec;
      entity.pos.x = wrapLaneX(entity.pos.x, comp.direction, comp.width, comp.wrapSpan);

      if (comp.category === "turtle") {
        const prevDiveState = comp.diveState;
        if (comp.canDive) {
          comp.divePhaseSec = (comp.divePhaseSec + dtSec) % comp.diveCycleSec;
          comp.diveState = computeTurtleDiveState(true, comp.divePhaseSec, comp.diveCycleSec);
        } else {
          comp.diveState = "surface";
        }
        if (comp.diveState !== prevDiveState) {
          syncLaneObjectGraphic(entity, comp);
        }
      } else if (comp.category === "croc") {
        const prevJawsOpen = comp.jawsOpen;
        comp.jawPhaseSec = (comp.jawPhaseSec + dtSec) % CROC_JAW_CYCLE_SEC;
        comp.jawsOpen =
          comp.jawPhaseSec >= CROC_JAW_OPEN_START_SEC && comp.jawPhaseSec <= CROC_JAW_OPEN_END_SEC;
        if (comp.jawsOpen !== prevJawsOpen) {
          syncLaneObjectGraphic(entity, comp);
        }
      }
    }

    // Update log-bound passengers (at most 1-2 entities) after host logs have moved
    for (const entity of this.passengers) {
      const comp = entity.get(LaneObjectComponent);
      if (comp.category === "lady_frog") {
        if (comp.collected) {
          entity.graphics.isVisible = false;
          continue;
        }
        entity.graphics.isVisible = true;
        if (
          comp.hostLog &&
          !comp.hostLog.isKilled &&
          comp.hostLog.get(LaneObjectComponent).active
        ) {
          entity.pos.x = comp.hostLog.pos.x + comp.localOffsetX;
          entity.pos.y = comp.hostLog.pos.y;
        }
        continue;
      }

      // River snake patrols back and forth along its host log
      const prevPatrolDir = comp.patrolDir;
      comp.localOffsetX += comp.patrolDir * comp.patrolSpeedPx * dtSec;
      if (comp.localOffsetX > comp.patrolHalfRange) {
        comp.localOffsetX = comp.patrolHalfRange;
        comp.patrolDir = -1;
      } else if (comp.localOffsetX < -comp.patrolHalfRange) {
        comp.localOffsetX = -comp.patrolHalfRange;
        comp.patrolDir = 1;
      }
      if (comp.hostLog && !comp.hostLog.isKilled && comp.hostLog.get(LaneObjectComponent).active) {
        entity.pos.x = comp.hostLog.pos.x + comp.localOffsetX;
        entity.pos.y = comp.hostLog.pos.y;
      }
      if (comp.patrolDir !== prevPatrolDir) {
        syncLaneObjectGraphic(entity, comp);
      }
    }

    this.passengers.length = 0;
  }
}
