import { Component } from "excalibur";
import { FLOATING_TEXT_SPEED_Y } from "../config.ts";

export class VfxComponent extends Component {
  active: boolean;
  pooled: boolean;
  remainingSec: number;
  totalSec: number;
  vy: number;
  spawnOrder: number;

  constructor(
    lifetimeSec: number,
    options?: {
      readonly pooled?: boolean;
      readonly active?: boolean;
      readonly vy?: number;
      readonly spawnOrder?: number;
    },
  ) {
    super();
    this.remainingSec = lifetimeSec;
    this.totalSec = Math.max(0.05, lifetimeSec);
    this.pooled = options?.pooled ?? false;
    this.active = options?.active ?? true;
    this.vy = options?.vy ?? FLOATING_TEXT_SPEED_Y;
    this.spawnOrder = options?.spawnOrder ?? 0;
  }

  reconfigure(lifetimeSec: number, vy: number, spawnOrder: number): void {
    this.active = true;
    this.remainingSec = lifetimeSec;
    this.totalSec = Math.max(0.05, lifetimeSec);
    this.vy = vy;
    this.spawnOrder = spawnOrder;
  }

  deactivate(): void {
    this.active = false;
    this.remainingSec = 0;
  }
}
