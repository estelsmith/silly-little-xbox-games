import { Component } from "excalibur";
import type { ActiveGadgetKind, CivilianArchetype, EnemyArchetype } from "../config.ts";

export type VehicleKind = "player" | "enemy" | "civilian" | "weapons_van";

export interface VehicleConfig {
  readonly kind: VehicleKind;
  readonly enemyArchetype?: EnemyArchetype;
  readonly civilianArchetype?: CivilianArchetype;
  readonly laneIndex: number;
  readonly targetLaneX: number;
  readonly speedMph: number;
  readonly width: number;
  readonly height: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly mass: number;
  readonly mgDamageScale?: number;
  readonly scoreValue?: number;
  readonly vanGadget?: ActiveGadgetKind;
}

export class VehicleComponent extends Component {
  kind: VehicleKind;
  enemyArchetype: EnemyArchetype | null = null;
  civilianArchetype: CivilianArchetype | null = null;

  laneIndex: number;
  targetLaneX: number;
  speedMph: number;
  lateralVel = 0;
  leanAngle = 0;

  width: number;
  height: number;
  hp: number;
  maxHp: number;
  mass: number;
  mgDamageScale: number;
  scoreValue: number;

  invulnTimerSec = 0;
  ramCooldownSec = 0;
  fireCooldownSec = 0;
  aiTimerSec = 0;
  hitFlashSec = 0;
  ageSec = 0;

  isSpinningOut = false;
  spinTimerSec = 0;
  spinDir = 1;
  spinReason: "ram" | "oil" | "smoke" | "none" = "none";

  vanGadget: ActiveGadgetKind = "smoke_screen";
  vanDocked = false;
  vanLeaving = false;

  constructor(config: VehicleConfig) {
    super();
    this.kind = config.kind;
    this.enemyArchetype = config.enemyArchetype ?? null;
    this.civilianArchetype = config.civilianArchetype ?? null;
    this.laneIndex = config.laneIndex;
    this.targetLaneX = config.targetLaneX;
    this.speedMph = config.speedMph;
    this.width = config.width;
    this.height = config.height;
    this.hp = config.hp;
    this.maxHp = config.maxHp;
    this.mass = config.mass;
    this.mgDamageScale = config.mgDamageScale ?? 1;
    this.scoreValue = config.scoreValue ?? 0;
    this.vanGadget = config.vanGadget ?? "smoke_screen";
  }

  reconfigure(config: VehicleConfig): void {
    this.kind = config.kind;
    this.enemyArchetype = config.enemyArchetype ?? null;
    this.civilianArchetype = config.civilianArchetype ?? null;
    this.laneIndex = config.laneIndex;
    this.targetLaneX = config.targetLaneX;
    this.speedMph = config.speedMph;
    this.lateralVel = 0;
    this.leanAngle = 0;
    this.width = config.width;
    this.height = config.height;
    this.hp = config.hp;
    this.maxHp = config.maxHp;
    this.mass = config.mass;
    this.mgDamageScale = config.mgDamageScale ?? 1;
    this.scoreValue = config.scoreValue ?? 0;
    this.invulnTimerSec = 0;
    this.ramCooldownSec = 0;
    this.fireCooldownSec = 0;
    this.aiTimerSec = 0;
    this.hitFlashSec = 0;
    this.ageSec = 0;
    this.isSpinningOut = false;
    this.spinTimerSec = 0;
    this.spinDir = 1;
    this.spinReason = "none";
    this.vanGadget = config.vanGadget ?? "smoke_screen";
    this.vanDocked = false;
    this.vanLeaving = false;
  }

  applyDamage(amount: number): boolean {
    if (amount <= 0 || this.hp <= 0 || this.invulnTimerSec > 0) {
      return false;
    }
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlashSec = 0.1;
    return true;
  }

  heal(amount: number): number {
    if (amount <= 0 || this.hp >= this.maxHp) {
      return 0;
    }
    const prev = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    return this.hp - prev;
  }

  startSpinOut(direction: number, reason: "ram" | "oil" | "smoke", durationSec = 0.8): void {
    if (this.isSpinningOut) {
      return;
    }
    this.isSpinningOut = true;
    this.spinDir = direction >= 0 ? 1 : -1;
    this.spinReason = reason;
    this.spinTimerSec = durationSec;
  }
}
