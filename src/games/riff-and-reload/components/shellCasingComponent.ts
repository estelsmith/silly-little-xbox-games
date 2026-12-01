import { Component } from "excalibur";
import { SHELL_CASING_LIFETIME_SEC } from "../config.ts";

export class ShellCasingComponent extends Component {
  remainingLifetimeSec: number;
  readonly totalLifetimeSec: number;
  readonly drag: number;

  constructor(lifetimeSec = SHELL_CASING_LIFETIME_SEC, drag = 5.5) {
    super();
    this.remainingLifetimeSec = lifetimeSec;
    this.totalLifetimeSec = lifetimeSec;
    this.drag = drag;
  }
}
