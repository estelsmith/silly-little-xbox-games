import { Actor, System, SystemType, type Query, type World } from "excalibur";
import type { InputReader } from "../../../shared/input.ts";
import type { CrossingAudioEngine } from "../audio/crossingAudio.ts";
import { FrogComponent } from "../components/frogComponent.ts";
import { LaneObjectComponent } from "../components/laneObjectComponent.ts";
import {
  BOARD_EDGE_MARGIN_PX,
  BOARD_LEFT_X,
  BOARD_RIGHT_X,
  GRID_COLS,
  HOP_DURATION_SEC,
  MAX_FRAME_DT_SEC,
  ROW_HOME_BAYS,
  ROW_MEDIAN,
  ROW_START,
  SCORE_FORWARD_STEP,
  TILE_WIDTH,
  getColCenterX,
  getNearestCol,
  getRowCenterY,
  isRiverRow,
  type FacingDirection,
} from "../config.ts";
import { facingToRadians, syncFrogGraphic } from "../entities/frogEntity.ts";
import type { HoppersMatchState } from "../state/matchState.ts";
import { findHorizontalPlatformHopSlot, findPlatformLandingSlot } from "./platformSlots.ts";

const MAX_LIVE_TRACK_DELTA_PX = 200;

export interface FrogControlCallbacks {
  readonly onExtraLife: () => void;
  readonly onSpawnFloatingText: (
    x: number,
    y: number,
    text: string,
    colorHex?: string,
    size?: number,
  ) => void;
}

function readDirectionalPress(input: InputReader): FacingDirection | null {
  if (input.justPressed("up")) return "up";
  if (input.justPressed("down")) return "down";
  if (input.justPressed("left")) return "left";
  if (input.justPressed("right")) return "right";
  return null;
}

export class FrogControlSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly query: Query<typeof FrogComponent>;
  private readonly laneQuery: Query<typeof LaneObjectComponent>;
  private readonly liveLaneActors: Actor[] = [];

  constructor(
    world: World,
    private readonly input: InputReader,
    private readonly state: HoppersMatchState,
    private readonly audio: CrossingAudioEngine,
    private readonly callbacks: FrogControlCallbacks,
  ) {
    super();
    this.query = world.query([FrogComponent]);
    this.laneQuery = world.query([LaneObjectComponent]);
  }

  override onUpdate(elapsedMs: number): void {
    if (!this.state.isFrogControllable()) {
      return;
    }

    const frogActor = this.query.entities[0];
    if (!(frogActor instanceof Actor) || frogActor.isKilled) {
      return;
    }
    const frog = frogActor.get(FrogComponent);
    const dtSec = Math.min(elapsedMs / 1000, MAX_FRAME_DT_SEC);

    // Record pre-step position so CrossingRulesSystem can detect mid-hop pickups (e.g. Lady Frog)
    frog.prevX = frogActor.pos.x;
    frog.prevY = frogActor.pos.y;

    // Guard only suppresses new directional input so in-flight hops finish smoothly after unpausing
    if (this.state.pauseResumeGuardFrames > 0) {
      this.state.pauseResumeGuardFrames -= 1;
    } else {
      const pressedDir = readDirectionalPress(this.input);
      if (pressedDir) {
        if (frog.isHopping) {
          // Buffer a single next hop so rapid tapping feels ultra-responsive
          frog.bufferedDirection = pressedDir;
        } else {
          frog.bufferedDirection = null;
          this.beginHop(frogActor, frog, pressedDir);
        }
      } else if (!frog.isHopping && frog.bufferedDirection && frog.row !== ROW_HOME_BAYS) {
        const nextDir = frog.bufferedDirection;
        frog.bufferedDirection = null;
        this.beginHop(frogActor, frog, nextDir);
      }
    }

    if (frog.isHopping) {
      // Continuously track moving turtle/log/croc slot so the frog arcs smoothly into center
      const tracked = frog.hopTargetPlatform;
      if (tracked && !tracked.isKilled && tracked.has(LaneObjectComponent)) {
        const comp = tracked.get(LaneObjectComponent);
        if (comp.active) {
          const liveX = tracked.pos.x + frog.hopTargetSlotOffsetX;
          if (Math.abs(liveX - frog.hopTargetX) < MAX_LIVE_TRACK_DELTA_PX) {
            frog.hopTargetX = liveX;
          } else {
            frog.hopTargetPlatform = null;
          }
        } else {
          frog.hopTargetPlatform = null;
        }
      }

      frog.hopElapsedSec += dtSec;
      const progress = Math.min(1, frog.hopElapsedSec / HOP_DURATION_SEC);
      frogActor.pos.x = frog.hopStartX + (frog.hopTargetX - frog.hopStartX) * progress;
      frogActor.pos.y = frog.hopStartY + (frog.hopTargetY - frog.hopStartY) * progress;

      // Tactile 3D hop arc scaling
      const arcBoost = 1 + 0.24 * Math.sin(progress * Math.PI);
      frogActor.scale.setTo(arcBoost, arcBoost);

      if (progress >= 1) {
        let finalX = frog.hopTargetX;
        let landedOnTracked = frog.hopTargetPlatform !== null;

        // If a platform slid directly underneath during the hop, snap cleanly to its nearest slot
        if (!landedOnTracked && isRiverRow(frog.hopTargetRow)) {
          const laneActors = this.collectLiveLaneActors();
          const lateSlot = findPlatformLandingSlot(finalX, frog.hopTargetRow, laneActors, 0);
          if (lateSlot) {
            finalX = lateSlot.predictedWorldX;
            landedOnTracked = true;
          }
        }

        frog.isHopping = false;
        frog.hopElapsedSec = 0;
        frog.hopTargetPlatform = null;
        frog.hopTargetSlotOffsetX = 0;
        frog.justLandedOnPlatform = landedOnTracked;
        frog.row = frog.hopTargetRow;
        frog.col = getNearestCol(finalX);
        frogActor.pos.setTo(finalX, frog.hopTargetY);
        frogActor.scale.setTo(1, 1);

        // Award forward step points once per new furthest row reached (excluding home bays)
        if (frog.row > ROW_HOME_BAYS && frog.row < this.state.furthestRowReached) {
          this.state.furthestRowReached = frog.row;
          const gotExtraLife = this.state.addScore(SCORE_FORWARD_STEP);
          if (gotExtraLife) {
            this.audio.playExtraLife();
            this.callbacks.onSpawnFloatingText(
              frogActor.pos.x,
              frogActor.pos.y - 20,
              "1UP!",
              "#4ade80",
              22,
            );
            this.callbacks.onExtraLife();
          }
        }
      }
    } else {
      frogActor.scale.setTo(1, 1);
    }

    frogActor.rotation = facingToRadians(frog.facing);
    syncFrogGraphic(frogActor, frog, this.state.carryingLadyFrog);
  }

  private collectLiveLaneActors(): readonly Actor[] {
    this.liveLaneActors.length = 0;
    for (const entity of this.laneQuery.entities) {
      if (entity instanceof Actor && !entity.isKilled && entity.get(LaneObjectComponent).active) {
        this.liveLaneActors.push(entity);
      }
    }
    return this.liveLaneActors;
  }

  private beginHop(actor: Actor, frog: FrogComponent, dir: FacingDirection): void {
    frog.facing = dir;
    actor.rotation = facingToRadians(dir);

    let targetRow = frog.row;
    let targetX = actor.pos.x;
    let targetPlatform: Actor | null = null;
    let targetSlotOffsetX = 0;

    if (dir === "up") {
      if (frog.row <= ROW_HOME_BAYS) {
        return;
      }
      targetRow = frog.row - 1;
      if (targetRow === ROW_MEDIAN) {
        targetX = getColCenterX(getNearestCol(actor.pos.x));
      } else if (isRiverRow(targetRow)) {
        const slot = findPlatformLandingSlot(
          actor.pos.x,
          targetRow,
          this.collectLiveLaneActors(),
          HOP_DURATION_SEC,
        );
        if (slot) {
          targetPlatform = slot.platform;
          targetSlotOffsetX = slot.localOffsetX;
          targetX = slot.predictedWorldX;
        }
      }
    } else if (dir === "down") {
      if (frog.row >= ROW_START) {
        return;
      }
      targetRow = frog.row + 1;
      if (!isRiverRow(targetRow)) {
        targetX = getColCenterX(getNearestCol(actor.pos.x));
      } else {
        const slot = findPlatformLandingSlot(
          actor.pos.x,
          targetRow,
          this.collectLiveLaneActors(),
          HOP_DURATION_SEC,
        );
        if (slot) {
          targetPlatform = slot.platform;
          targetSlotOffsetX = slot.localOffsetX;
          targetX = slot.predictedWorldX;
        }
      }
    } else if (dir === "left") {
      if (isRiverRow(frog.row)) {
        const slot = findHorizontalPlatformHopSlot(
          actor.pos.x,
          frog.row,
          -1,
          this.collectLiveLaneActors(),
          HOP_DURATION_SEC,
        );
        if (slot) {
          targetPlatform = slot.platform;
          targetSlotOffsetX = slot.localOffsetX;
          targetX = slot.predictedWorldX;
        } else {
          targetX = Math.max(BOARD_LEFT_X + BOARD_EDGE_MARGIN_PX + 8, actor.pos.x - TILE_WIDTH);
        }
      } else {
        const nextCol = Math.max(0, getNearestCol(actor.pos.x) - 1);
        targetX = getColCenterX(nextCol);
      }
    } else {
      if (isRiverRow(frog.row)) {
        const slot = findHorizontalPlatformHopSlot(
          actor.pos.x,
          frog.row,
          1,
          this.collectLiveLaneActors(),
          HOP_DURATION_SEC,
        );
        if (slot) {
          targetPlatform = slot.platform;
          targetSlotOffsetX = slot.localOffsetX;
          targetX = slot.predictedWorldX;
        } else {
          targetX = Math.min(BOARD_RIGHT_X - BOARD_EDGE_MARGIN_PX - 8, actor.pos.x + TILE_WIDTH);
        }
      } else {
        const nextCol = Math.min(GRID_COLS - 1, getNearestCol(actor.pos.x) + 1);
        targetX = getColCenterX(nextCol);
      }
    }

    const targetY = getRowCenterY(targetRow);
    if (
      targetPlatform === null &&
      Math.abs(targetX - actor.pos.x) < 1 &&
      Math.abs(targetY - actor.pos.y) < 1
    ) {
      return;
    }

    frog.isHopping = true;
    frog.hopElapsedSec = 0;
    frog.hopStartX = actor.pos.x;
    frog.hopStartY = actor.pos.y;
    frog.hopTargetX = targetX;
    frog.hopTargetY = targetY;
    frog.hopTargetRow = targetRow;
    frog.hopTargetPlatform = targetPlatform;
    frog.hopTargetSlotOffsetX = targetSlotOffsetX;
    frog.justLandedOnPlatform = false;
    frog.lastCarrierVx = 0;

    this.audio.playHop();
  }
}
