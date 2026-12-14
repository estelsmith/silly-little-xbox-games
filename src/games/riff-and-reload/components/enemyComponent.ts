import { Component } from "excalibur";
import { ENEMY_STATS, type EnemyArchetype } from "../config.ts";

export type EnemyChargeState = "none" | "windup" | "charging";

let nextEnemyInstanceId = 1;

export class EnemyComponent extends Component {
  /** Monotonic per-spawn ID so recycled pooled enemies never alias hit-tracking sets. */
  instanceId: number;
  readonly archetype: EnemyArchetype;
  readonly speed: number;
  readonly radius: number;
  readonly contactDamage: number;
  readonly preferredRange: number;
  readonly fireCooldownSec: number;
  readonly scoreValue: number;
  readonly baseColorHex: string;
  readonly knockbackResist: number;
  fireTimerSec: number;

  // Knockback velocity applied by bullets, dashes, and shockwaves
  knockbackVelX = 0;
  knockbackVelY = 0;

  // Brute & Boss telegraphed charge state
  chargeState: EnemyChargeState = "none";
  chargeTimerSec = 0;
  chargeCooldownSec: number;
  chargeAngle = 0;

  // Boss phase & pattern state
  bossPatternIndex = 0;
  bossEnraged = false;
  mortarCooldownSec: number;

  // Shielded Roadie deflection flash timer
  shieldFlashTimerSec = 0;

  // Cached graphic key to avoid redundant graphics.use() calls every frame
  currentGraphicName = "default";

  constructor(archetype: EnemyArchetype) {
    super();
    const stats = ENEMY_STATS[archetype];
    this.instanceId = nextEnemyInstanceId++;
    this.archetype = archetype;
    this.speed = stats.speed;
    this.radius = stats.radius;
    this.contactDamage = stats.contactDamage;
    this.preferredRange = stats.preferredRange;
    this.fireCooldownSec = stats.fireCooldownSec;
    this.scoreValue = stats.scoreValue;
    this.baseColorHex = stats.colorHex;
    this.knockbackResist = stats.knockbackResist;
    // Slight stagger before first shot
    this.fireTimerSec = stats.fireCooldownSec > 0 ? stats.fireCooldownSec * 0.65 : 0;
    this.chargeCooldownSec = archetype === "brute" ? 2.6 : archetype === "boss" ? 5.2 : 0;
    this.mortarCooldownSec = archetype === "pyro_rig" ? 2.2 : 0;
  }

  reset(): void {
    this.instanceId = nextEnemyInstanceId++;
    this.fireTimerSec = this.fireCooldownSec > 0 ? this.fireCooldownSec * 0.65 : 0;
    this.knockbackVelX = 0;
    this.knockbackVelY = 0;
    this.chargeState = "none";
    this.chargeTimerSec = 0;
    this.chargeCooldownSec = this.archetype === "brute" ? 2.6 : this.archetype === "boss" ? 5.2 : 0;
    this.chargeAngle = 0;
    this.bossPatternIndex = 0;
    this.bossEnraged = false;
    this.mortarCooldownSec = this.archetype === "pyro_rig" ? 2.2 : 0;
    this.shieldFlashTimerSec = 0;
    this.currentGraphicName = "default";
  }

  applyKnockback(angle: number, impulse: number): void {
    const effective = impulse * (1 - this.knockbackResist);
    if (effective <= 0) {
      return;
    }
    this.knockbackVelX += Math.cos(angle) * effective;
    this.knockbackVelY += Math.sin(angle) * effective;
  }

  decayKnockback(dtSec: number): void {
    const damping = Math.exp(-10 * dtSec);
    this.knockbackVelX *= damping;
    this.knockbackVelY *= damping;
    if (this.knockbackVelX * this.knockbackVelX + this.knockbackVelY * this.knockbackVelY < 16) {
      this.knockbackVelX = 0;
      this.knockbackVelY = 0;
    }
  }
}
