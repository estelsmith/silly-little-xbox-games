import { Component } from "excalibur";

export type HighwayVfxKind = "ring" | "flash" | "floating_text" | "scorch";

export interface HighwayVfxConfig {
  readonly kind: HighwayVfxKind;
  readonly lifetimeSec: number;
  readonly startScale?: number;
  readonly endScale?: number;
  readonly fadeOut?: boolean;
  readonly scrollWithRoad?: boolean;
}

export class VfxComponent extends Component {
  kind: HighwayVfxKind;
  remainingSec: number;
  totalSec: number;
  startScale: number;
  endScale: number;
  fadeOut: boolean;
  scrollWithRoad: boolean;

  constructor(config: HighwayVfxConfig) {
    super();
    this.kind = config.kind;
    this.remainingSec = config.lifetimeSec;
    this.totalSec = Math.max(0.01, config.lifetimeSec);
    this.startScale = config.startScale ?? 1;
    this.endScale = config.endScale ?? 1;
    this.fadeOut = config.fadeOut ?? true;
    this.scrollWithRoad = config.scrollWithRoad ?? false;
  }

  reconfigure(config: HighwayVfxConfig): void {
    this.kind = config.kind;
    this.remainingSec = config.lifetimeSec;
    this.totalSec = Math.max(0.01, config.lifetimeSec);
    this.startScale = config.startScale ?? 1;
    this.endScale = config.endScale ?? 1;
    this.fadeOut = config.fadeOut ?? true;
    this.scrollWithRoad = config.scrollWithRoad ?? false;
  }
}
