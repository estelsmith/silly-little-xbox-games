import { Component } from "excalibur";

export type StageHazardKind = "flame_vent" | "mortar";
export type StageHazardPhase = "telegraph" | "active";

export interface StageHazardComponentOptions {
  readonly kind: StageHazardKind;
  readonly radius: number;
  readonly telegraphSec: number;
  readonly activeSec: number;
  readonly enemyDamage: number;
  readonly playerDamage: number;
}

export class StageHazardComponent extends Component {
  kind: StageHazardKind;
  radius: number;
  telegraphSec: number;
  activeSec: number;
  enemyDamage: number;
  playerDamage: number;

  phase: StageHazardPhase = "telegraph";
  remainingSec: number;
  readonly damagedPlayerSlots = new Set<number>();
  readonly damagedEnemyIds = new Set<number>();

  get hasDamagedPlayer(): boolean {
    return this.damagedPlayerSlots.size > 0;
  }

  constructor(options: StageHazardComponentOptions) {
    super();
    this.kind = options.kind;
    this.radius = options.radius;
    this.telegraphSec = Math.max(0.05, options.telegraphSec);
    this.activeSec = Math.max(0.05, options.activeSec);
    this.enemyDamage = options.enemyDamage;
    this.playerDamage = options.playerDamage;
    this.remainingSec = this.telegraphSec;
  }

  reset(options: StageHazardComponentOptions): void {
    this.kind = options.kind;
    this.radius = options.radius;
    this.telegraphSec = Math.max(0.05, options.telegraphSec);
    this.activeSec = Math.max(0.05, options.activeSec);
    this.enemyDamage = options.enemyDamage;
    this.playerDamage = options.playerDamage;
    this.phase = "telegraph";
    this.remainingSec = this.telegraphSec;
    this.damagedPlayerSlots.clear();
    this.damagedEnemyIds.clear();
  }

  get progress(): number {
    if (this.phase === "telegraph") {
      return Math.max(0, Math.min(1, 1 - this.remainingSec / this.telegraphSec));
    }
    return Math.max(0, Math.min(1, 1 - this.remainingSec / this.activeSec));
  }
}
