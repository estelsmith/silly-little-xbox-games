import { Component } from "excalibur";
import { PICKUP_LIFETIME_SEC } from "../config.ts";
import type { PickupKind } from "../state/matchState.ts";

export class PickupComponent extends Component {
  readonly kind: PickupKind;
  remainingLifetimeSec: number;
  bobPhase = 0;

  constructor(kind: PickupKind, lifetimeSec = PICKUP_LIFETIME_SEC) {
    super();
    this.kind = kind;
    this.remainingLifetimeSec = lifetimeSec;
  }
}
