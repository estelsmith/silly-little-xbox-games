import { Component } from "excalibur";
import { MAX_GRENADES, PISTOL_COOLDOWN_SEC } from "../config.ts";

export class WeaponComponent extends Component {
  aimAngle = 0;
  fireCooldownSec = 0;
  grenades: number;
  readonly maxGrenades: number;

  constructor(startingGrenades = MAX_GRENADES, maxGrenades = MAX_GRENADES) {
    super();
    this.maxGrenades = maxGrenades;
    this.grenades = Math.min(startingGrenades, maxGrenades);
  }

  canFire(): boolean {
    return this.fireCooldownSec <= 0;
  }

  consumeShot(): void {
    this.fireCooldownSec = PISTOL_COOLDOWN_SEC;
  }

  canThrowGrenade(): boolean {
    return this.grenades > 0;
  }

  consumeGrenade(): boolean {
    if (this.grenades <= 0) {
      return false;
    }
    this.grenades -= 1;
    return true;
  }

  addGrenade(amount = 1): boolean {
    if (this.grenades >= this.maxGrenades || amount <= 0) {
      return false;
    }
    this.grenades = Math.min(this.maxGrenades, this.grenades + amount);
    return true;
  }

  tick(dtSec: number): void {
    if (this.fireCooldownSec > 0) {
      this.fireCooldownSec = Math.max(0, this.fireCooldownSec - dtSec);
    }
  }
}
