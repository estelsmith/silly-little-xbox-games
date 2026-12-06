import { Component } from "excalibur";
import type { PlayerSlot } from "./playerComponent.ts";

export type ProjectileFaction = "player" | "enemy";

export interface ProjectileOptions {
  readonly ownerSlot?: PlayerSlot;
  readonly isRailgun?: boolean;
  readonly pierce?: number;
  readonly ricochets?: number;
  readonly knockback?: number;
  readonly amped?: boolean;
  readonly onBeat?: boolean;
  readonly bypassShield?: boolean;
  readonly lifetimeSec?: number;
}

export class ProjectileComponent extends Component {
  faction: ProjectileFaction;
  ownerSlot: PlayerSlot;
  damage: number;
  radius: number;
  knockback: number;
  isRailgun: boolean;
  amped: boolean;
  onBeat: boolean;
  bypassShield: boolean;
  pierceRemaining: number;
  ricochetsRemaining: number;
  remainingLifetimeSec: number;
  readonly hitEntityIds = new Set<number>();

  constructor(
    faction: ProjectileFaction,
    damage: number,
    radius: number,
    lifetimeSec = 2.5,
    options: ProjectileOptions = {},
  ) {
    super();
    this.faction = faction;
    this.ownerSlot = options.ownerSlot ?? 0;
    this.damage = damage;
    this.radius = radius;
    this.remainingLifetimeSec = options.lifetimeSec ?? lifetimeSec;
    this.isRailgun = options.isRailgun ?? false;
    this.pierceRemaining = options.pierce ?? 0;
    this.ricochetsRemaining = options.ricochets ?? 0;
    this.knockback = options.knockback ?? 120;
    this.amped = options.amped ?? false;
    this.onBeat = options.onBeat ?? false;
    this.bypassShield = options.bypassShield ?? false;
  }

  reset(
    faction: ProjectileFaction,
    damage: number,
    radius: number,
    lifetimeSec = 2.5,
    options: ProjectileOptions = {},
  ): void {
    this.faction = faction;
    this.ownerSlot = options.ownerSlot ?? 0;
    this.damage = damage;
    this.radius = radius;
    this.remainingLifetimeSec = options.lifetimeSec ?? lifetimeSec;
    this.isRailgun = options.isRailgun ?? false;
    this.pierceRemaining = options.pierce ?? 0;
    this.ricochetsRemaining = options.ricochets ?? 0;
    this.knockback = options.knockback ?? 120;
    this.amped = options.amped ?? false;
    this.onBeat = options.onBeat ?? false;
    this.bypassShield = options.bypassShield ?? false;
    this.hitEntityIds.clear();
  }
}
