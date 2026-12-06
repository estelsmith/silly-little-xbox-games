import { Component } from "excalibur";

export class FloatingTextComponent extends Component {
  remainingSec: number;
  totalSec: number;
  riseSpeedPxPerSec: number;

  constructor(lifetimeSec = 0.75, riseSpeedPxPerSec = 52) {
    super();
    this.remainingSec = lifetimeSec;
    this.totalSec = Math.max(0.01, lifetimeSec);
    this.riseSpeedPxPerSec = riseSpeedPxPerSec;
  }

  reset(lifetimeSec = 0.75, riseSpeedPxPerSec = 52): void {
    this.remainingSec = lifetimeSec;
    this.totalSec = Math.max(0.01, lifetimeSec);
    this.riseSpeedPxPerSec = riseSpeedPxPerSec;
  }
}
