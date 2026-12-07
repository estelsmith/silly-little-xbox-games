import { Component } from "excalibur";

export type RoadHazardKind = "world_oil" | "player_oil" | "smoke_cloud";

export interface RoadHazardConfig {
  readonly kind: RoadHazardKind;
  readonly radius: number;
  readonly lifetimeSec: number;
  readonly scrollFactor?: number;
}

export class HazardComponent extends Component {
  kind: RoadHazardKind;
  radius: number;
  remainingSec: number;
  maxLifetimeSec: number;
  scrollFactor: number;

  constructor(config: RoadHazardConfig) {
    super();
    this.kind = config.kind;
    this.radius = config.radius;
    this.remainingSec = config.lifetimeSec;
    this.maxLifetimeSec = config.lifetimeSec;
    this.scrollFactor = config.scrollFactor ?? 1;
  }

  reconfigure(config: RoadHazardConfig): void {
    this.kind = config.kind;
    this.radius = config.radius;
    this.remainingSec = config.lifetimeSec;
    this.maxLifetimeSec = config.lifetimeSec;
    this.scrollFactor = config.scrollFactor ?? 1;
  }
}
