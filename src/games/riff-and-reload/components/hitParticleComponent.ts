import { Component } from "excalibur";

export class HitParticleComponent extends Component {
  remainingSec: number;
  readonly totalSec: number;
  readonly drag: number;

  constructor(lifetimeSec = 0.28, drag = 5.0) {
    super();
    this.remainingSec = lifetimeSec;
    this.totalSec = lifetimeSec;
    this.drag = drag;
  }
}
