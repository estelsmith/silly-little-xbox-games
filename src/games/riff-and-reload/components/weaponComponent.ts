import { Component } from "excalibur";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  GAMEPAD_RETICLE_DISTANCE,
  MAX_GRENADES,
  PISTOL_COOLDOWN_SEC,
  PISTOL_MAX_SPREAD_RAD,
  PISTOL_RECOIL_PER_SHOT,
  PISTOL_RECOIL_RECOVERY_PER_SEC,
} from "../config.ts";

export class WeaponComponent extends Component {
  aimAngle = 0;
  aimTargetX = ARENA_WIDTH / 2 + GAMEPAD_RETICLE_DISTANCE;
  aimTargetY = ARENA_HEIGHT / 2;
  fireCooldownSec = 0;
  recoil = 0;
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

  computeShotAngle(rng: () => number = Math.random): number {
    if (this.recoil <= 0) {
      return this.aimAngle;
    }
    const maxSpread = this.recoil * PISTOL_MAX_SPREAD_RAD;
    return this.aimAngle + (rng() * 2 - 1) * maxSpread;
  }

  consumeShot(): void {
    this.fireCooldownSec = PISTOL_COOLDOWN_SEC;
    this.recoil = Math.min(1, this.recoil + PISTOL_RECOIL_PER_SHOT);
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
    if (this.recoil > 0) {
      this.recoil = Math.max(0, this.recoil - PISTOL_RECOIL_RECOVERY_PER_SEC * dtSec);
    }
  }
}
