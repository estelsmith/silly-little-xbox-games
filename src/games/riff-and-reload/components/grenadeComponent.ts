import { Component } from "excalibur";
import { GRENADE_DAMAGE, GRENADE_DRAG, GRENADE_FUSE_SEC, GRENADE_RADIUS } from "../config.ts";
import type { PlayerSlot } from "./playerComponent.ts";

export class GrenadeComponent extends Component {
  remainingFuseSec: number;
  totalFuseSec: number;
  explosionRadius: number;
  damage: number;
  drag: number;
  isClusterBomblet: boolean;
  ownerSlot: PlayerSlot;
  blinkPhase = 0;

  constructor(
    fuseSec = GRENADE_FUSE_SEC,
    explosionRadius = GRENADE_RADIUS,
    damage = GRENADE_DAMAGE,
    drag = GRENADE_DRAG,
    isClusterBomblet = false,
    ownerSlot: PlayerSlot = 0,
  ) {
    super();
    this.remainingFuseSec = fuseSec;
    this.totalFuseSec = fuseSec;
    this.explosionRadius = explosionRadius;
    this.damage = damage;
    this.drag = drag;
    this.isClusterBomblet = isClusterBomblet;
    this.ownerSlot = ownerSlot;
  }

  reset(
    fuseSec = GRENADE_FUSE_SEC,
    explosionRadius = GRENADE_RADIUS,
    damage = GRENADE_DAMAGE,
    drag = GRENADE_DRAG,
    isClusterBomblet = false,
    ownerSlot: PlayerSlot = 0,
  ): void {
    this.remainingFuseSec = fuseSec;
    this.totalFuseSec = fuseSec;
    this.explosionRadius = explosionRadius;
    this.damage = damage;
    this.drag = drag;
    this.isClusterBomblet = isClusterBomblet;
    this.ownerSlot = ownerSlot;
    this.blinkPhase = 0;
  }
}
