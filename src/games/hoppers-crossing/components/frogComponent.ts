import { Component, type Actor } from "excalibur";
import { ROW_START, START_COL, type FacingDirection } from "../config.ts";

export class FrogComponent extends Component {
  row = ROW_START;
  col = START_COL;
  facing: FacingDirection = "up";

  prevX = 0;
  prevY = 0;

  isHopping = false;
  hopElapsedSec = 0;
  hopStartX = 0;
  hopStartY = 0;
  hopTargetX = 0;
  hopTargetY = 0;
  hopTargetRow = ROW_START;
  hopTargetPlatform: Actor | null = null;
  hopTargetSlotOffsetX = 0;
  justLanded = false;
  justLandedOnPlatform = false;

  bufferedDirection: FacingDirection | null = null;
  lastCarrierVx = 0;
  lastGraphicMask = -1;

  resetToStart(startX: number, startY: number): void {
    this.row = ROW_START;
    this.col = START_COL;
    this.facing = "up";
    this.prevX = startX;
    this.prevY = startY;
    this.isHopping = false;
    this.hopElapsedSec = 0;
    this.hopStartX = startX;
    this.hopStartY = startY;
    this.hopTargetX = startX;
    this.hopTargetY = startY;
    this.hopTargetRow = ROW_START;
    this.hopTargetPlatform = null;
    this.hopTargetSlotOffsetX = 0;
    this.justLanded = false;
    this.justLandedOnPlatform = false;
    this.bufferedDirection = null;
    this.lastCarrierVx = 0;
  }
}
