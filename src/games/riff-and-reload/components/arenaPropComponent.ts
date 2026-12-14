import { Component } from "excalibur";
import { AMP_PILLAR_HALF_SIZE, PYRO_BARREL_HP, PYRO_BARREL_RADIUS } from "../config.ts";

export type ArenaPropKind = "pillar" | "barrel";

export class ArenaPropComponent extends Component {
  readonly kind: ArenaPropKind;
  readonly radius: number;
  readonly halfSize: number;
  hp: number;
  readonly maxHp: number;
  hitFlashTimerSec = 0;
  overchargeCooldownSec = 0;
  overchargeGlowTimerSec = 0;
  currentGraphicName = "default";

  constructor(kind: ArenaPropKind) {
    super();
    this.kind = kind;
    this.radius = kind === "pillar" ? AMP_PILLAR_HALF_SIZE + 4 : PYRO_BARREL_RADIUS;
    this.halfSize = kind === "pillar" ? AMP_PILLAR_HALF_SIZE : PYRO_BARREL_RADIUS;
    this.maxHp = kind === "barrel" ? PYRO_BARREL_HP : Number.POSITIVE_INFINITY;
    this.hp = this.maxHp;
  }

  canOvercharge(): boolean {
    return this.kind === "pillar" && this.overchargeCooldownSec <= 0;
  }

  triggerOvercharge(cooldownSec: number, glowDurationSec = 0.55): boolean {
    if (!this.canOvercharge()) {
      return false;
    }
    this.overchargeCooldownSec = Math.max(0.1, cooldownSec);
    this.overchargeGlowTimerSec = Math.max(0.1, glowDurationSec);
    return true;
  }

  applyDamage(amount: number): boolean {
    if (this.kind !== "barrel" || this.hp <= 0 || amount <= 0) {
      return false;
    }
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlashTimerSec = 0.08;
    return true;
  }

  get isDestroyed(): boolean {
    return this.kind === "barrel" && this.hp <= 0;
  }
}
