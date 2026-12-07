import { Component } from "excalibur";

export type HighwayProjectileKind = "mg" | "rocket" | "enemy_shot";

export interface HighwayProjectileConfig {
  readonly kind: HighwayProjectileKind;
  readonly faction: "player" | "enemy";
  readonly damage: number;
  readonly radius: number;
  readonly lifetimeSec: number;
  readonly blastRadius?: number;
}

export class ProjectileComponent extends Component {
  kind: HighwayProjectileKind = "mg";
  faction: "player" | "enemy" = "player";
  damage = 0;
  radius = 4;
  remainingSec = 0;
  blastRadius = 0;

  constructor(config: HighwayProjectileConfig) {
    super();
    this.reconfigure(config);
  }

  reconfigure(config: HighwayProjectileConfig): void {
    this.kind = config.kind;
    this.faction = config.faction;
    this.damage = config.damage;
    this.radius = config.radius;
    this.remainingSec = config.lifetimeSec;
    this.blastRadius = config.blastRadius ?? 0;
  }
}
