import { Component } from "excalibur";

export class HealthComponent extends Component {
  hp: number;
  maxHp: number;
  invulnerableTimerSec = 0;
  hitFlashTimerSec = 0;

  constructor(maxHp: number) {
    super();
    this.maxHp = maxHp;
    this.hp = maxHp;
  }

  reset(maxHp: number): void {
    this.maxHp = maxHp;
    this.hp = maxHp;
    this.invulnerableTimerSec = 0;
    this.hitFlashTimerSec = 0;
  }

  get isDead(): boolean {
    return this.hp <= 0;
  }

  increaseMaxHp(bonus: number, healAmount = 0): void {
    if (bonus > 0) {
      this.maxHp += bonus;
    }
    if (healAmount > 0 && !this.isDead) {
      this.hp = Math.min(this.maxHp, this.hp + healAmount);
    }
  }

  applyDamage(amount: number, invulnDurationSec = 0): boolean {
    if (this.isDead || this.invulnerableTimerSec > 0 || amount <= 0) {
      return false;
    }
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlashTimerSec = 0.09;
    if (invulnDurationSec > 0) {
      this.invulnerableTimerSec = invulnDurationSec;
    }
    return true;
  }

  heal(amount: number): number {
    if (this.isDead || amount <= 0) {
      return 0;
    }
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    return this.hp - before;
  }

  tickTimers(dtSec: number): void {
    if (this.invulnerableTimerSec > 0) {
      this.invulnerableTimerSec = Math.max(0, this.invulnerableTimerSec - dtSec);
    }
    if (this.hitFlashTimerSec > 0) {
      this.hitFlashTimerSec = Math.max(0, this.hitFlashTimerSec - dtSec);
    }
  }
}
