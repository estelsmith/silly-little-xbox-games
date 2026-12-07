import { Component } from "excalibur";

export class VfxComponent extends Component {
  remainingSec: number;
  totalSec: number;

  constructor(lifetimeSec: number) {
    super();
    this.remainingSec = lifetimeSec;
    this.totalSec = Math.max(0.05, lifetimeSec);
  }
}
