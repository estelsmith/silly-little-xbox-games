import { Component } from "excalibur";
import { ROW_START, START_COL, type FacingDirection } from "../config.ts";

export class FrogComponent extends Component {
  row = ROW_START;
  col = START_COL;
  facing: FacingDirection = "up";

  isHopping = false;
  hopElapsedSec = 0;
  hopStartX = 0;
  hopStartY = 0;
  hopTargetX = 0;
  hopTargetY = 0;
  hopTargetRow = ROW_START;

  bufferedDirection: FacingDirection | null = null;
  lastCarrierVx = 0;
  lastGraphicMask = -1;

  resetToStart(startX: number, startY: number): void {
    this.row = ROW_START;
    this.col = START_COL;
    this.facing = "up";
    this.isHopping = false;
    this.hopElapsedSec = 0;
    this.hopStartX = startX;
    this.hopStartY = startY;
    this.hopTargetX = startX;
    this.hopTargetY = startY;
    this.hopTargetRow = ROW_START;
    this.bufferedDirection = null;
    this.lastCarrierVx = 0;
  }
}
