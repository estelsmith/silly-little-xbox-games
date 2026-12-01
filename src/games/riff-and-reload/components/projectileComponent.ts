import { Component } from "excalibur";

export type ProjectileFaction = "player" | "enemy";

export class ProjectileComponent extends Component {
  readonly faction: ProjectileFaction;
  readonly damage: number;
  readonly radius: number;
  remainingLifetimeSec: number;

  constructor(
    faction: ProjectileFaction,
    damage: number,
    radius: number,
    lifetimeSec = 2.5,
  ) {
    super();
    this.faction = faction;
    this.damage = damage;
    this.radius = radius;
    this.remainingLifetimeSec = lifetimeSec;
  }
}
