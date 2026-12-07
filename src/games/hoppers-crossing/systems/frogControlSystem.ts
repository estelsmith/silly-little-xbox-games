import { Actor, System, SystemType, type Query, type World } from "excalibur";
import type { InputReader } from "../../../shared/input.ts";
import type { CrossingAudioEngine } from "../audio/crossingAudio.ts";
import { FrogComponent } from "../components/frogComponent.ts";
import {
  BOARD_EDGE_MARGIN_PX,
  BOARD_LEFT_X,
  BOARD_RIGHT_X,
  GRID_COLS,
  HOP_DURATION_SEC,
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
import { getFrogGraphic } from "../entities/crossingGraphics.ts";
import { facingToRadians } from "../entities/frogEntity.ts";
import type { HoppersMatchState } from "../state/matchState.ts";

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
  private lastFrogGraphicKey = "";

  constructor(
    world: World,
    private readonly input: InputReader,
    private readonly state: HoppersMatchState,
    private readonly audio: CrossingAudioEngine,
    private readonly callbacks: FrogControlCallbacks,
  ) {
    super();
    this.query = world.query([FrogComponent]);
  }

  reset(): void {
    this.lastFrogGraphicKey = "";
  }

  override onUpdate(elapsedMs: number): void {
    if (!this.state.isFrogControllable()) {
      return;
    }

    if (this.state.pauseResumeGuardFrames > 0) {
      this.state.pauseResumeGuardFrames -= 1;
      return;
    }

    const frogActor = this.query.entities[0];
    if (!(frogActor instanceof Actor) || frogActor.isKilled) {
      return;
    }
    const frog = frogActor.get(FrogComponent);
    const dtSec = Math.min(elapsedMs / 1000, 0.05);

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

    if (frog.isHopping) {
      frog.hopElapsedSec += dtSec;
      const progress = Math.min(1, frog.hopElapsedSec / HOP_DURATION_SEC);
      frogActor.pos.x = frog.hopStartX + (frog.hopTargetX - frog.hopStartX) * progress;
      frogActor.pos.y = frog.hopStartY + (frog.hopTargetY - frog.hopStartY) * progress;

      // Tactile 3D hop arc scaling
      const arcBoost = 1 + 0.24 * Math.sin(progress * Math.PI);
      frogActor.scale.setTo(arcBoost, arcBoost);

      if (progress >= 1) {
        frog.isHopping = false;
        frog.hopElapsedSec = 0;
        frog.row = frog.hopTargetRow;
        frog.col = getNearestCol(frogActor.pos.x);
        frogActor.pos.setTo(frog.hopTargetX, frog.hopTargetY);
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
    frog.carryingLadyFrog = this.state.carryingLadyFrog;
    this.syncFrogGraphic(frogActor, frog);
  }

  private beginHop(actor: Actor, frog: FrogComponent, dir: FacingDirection): void {
    frog.facing = dir;
    actor.rotation = facingToRadians(dir);

    let targetRow = frog.row;
    let targetX = actor.pos.x;

    if (dir === "up") {
      if (frog.row <= ROW_HOME_BAYS) {
        return;
      }
      targetRow = frog.row - 1;
      if (targetRow === ROW_MEDIAN) {
        targetX = getColCenterX(getNearestCol(actor.pos.x));
      }
    } else if (dir === "down") {
      if (frog.row >= ROW_START) {
        return;
      }
      targetRow = frog.row + 1;
      if (!isRiverRow(targetRow)) {
        targetX = getColCenterX(getNearestCol(actor.pos.x));
      }
    } else if (dir === "left") {
      if (isRiverRow(frog.row)) {
        targetX = Math.max(BOARD_LEFT_X + BOARD_EDGE_MARGIN_PX + 8, actor.pos.x - TILE_WIDTH);
      } else {
        const nextCol = Math.max(0, getNearestCol(actor.pos.x) - 1);
        targetX = getColCenterX(nextCol);
      }
    } else {
      if (isRiverRow(frog.row)) {
        targetX = Math.min(BOARD_RIGHT_X - BOARD_EDGE_MARGIN_PX - 8, actor.pos.x + TILE_WIDTH);
      } else {
        const nextCol = Math.min(GRID_COLS - 1, getNearestCol(actor.pos.x) + 1);
        targetX = getColCenterX(nextCol);
      }
    }

    const targetY = getRowCenterY(targetRow);
    if (Math.abs(targetX - actor.pos.x) < 1 && Math.abs(targetY - actor.pos.y) < 1) {
      return;
    }

    frog.isHopping = true;
    frog.hopElapsedSec = 0;
    frog.hopStartX = actor.pos.x;
    frog.hopStartY = actor.pos.y;
    frog.hopTargetX = targetX;
    frog.hopTargetY = targetY;
    frog.hopTargetRow = targetRow;

    this.audio.playHop();
    this.syncFrogGraphic(actor, frog);
  }

  private syncFrogGraphic(actor: Actor, frog: FrogComponent): void {
    const key = `${frog.isHopping ? "hop" : "idle"}:${frog.carryingLadyFrog ? "lady" : "solo"}`;
    if (this.lastFrogGraphicKey !== key) {
      this.lastFrogGraphicKey = key;
      actor.graphics.use(getFrogGraphic(frog.isHopping, frog.carryingLadyFrog));
    }
  }
}
