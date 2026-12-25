import type { Pull } from "../contracts.ts";

const PULLS_PER_SEC = 6;

/** Time as the picture sees it. A fixed clock holds every cosmetic motion still for screenshots. */
export class ViewClock {
  sec = 0;
  /** 0 while the clock is fixed. */
  dt = 0;
  wobble = true;
  private fixedSec: number | null = null;

  get isFixed(): boolean {
    return this.fixedSec !== null;
  }

  fix(sec: number | null): void {
    this.fixedSec = sec;
    if (sec !== null) {
      this.sec = sec;
      this.dt = 0;
    }
  }

  advance(dtSec: number): void {
    if (this.fixedSec !== null) {
      return;
    }
    this.dt = Math.max(0, dtSec);
    this.sec += this.dt;
  }

  /** Which of the two printings to show. Neighbours change on alternate beats. */
  pull(index: number): Pull {
    return this.wobble && this.beat(PULLS_PER_SEC, index) ? 1 : 0;
  }

  /** On, off, on, off: `rate` changes a second. */
  beat(rate: number, index = 0): boolean {
    return (Math.floor(this.sec * rate) + index) % 2 === 1;
  }

  /** Eases `from` towards `to`, arriving at once while the clock is fixed. */
  ease(from: number, to: number, rate: number): number {
    return this.isFixed ? to : from + (to - from) * Math.min(1, this.dt * rate);
  }
}
