import { Component } from "excalibur";
import { ENEMY_STATS, type EnemyArchetype } from "../config.ts";

export class EnemyComponent extends Component {
  readonly archetype: EnemyArchetype;
  readonly speed: number;
  readonly radius: number;
  readonly contactDamage: number;
  readonly preferredRange: number;
  readonly fireCooldownSec: number;
  readonly scoreValue: number;
  readonly baseColorHex: string;
  fireTimerSec: number;

  constructor(archetype: EnemyArchetype) {
    super();
    const stats = ENEMY_STATS[archetype];
    this.archetype = archetype;
    this.speed = stats.speed;
    this.radius = stats.radius;
    this.contactDamage = stats.contactDamage;
    this.preferredRange = stats.preferredRange;
    this.fireCooldownSec = stats.fireCooldownSec;
    this.scoreValue = stats.scoreValue;
    this.baseColorHex = stats.colorHex;
    // Slight stagger before first shot
    this.fireTimerSec = stats.fireCooldownSec > 0 ? stats.fireCooldownSec * 0.65 : 0;
  }
}
