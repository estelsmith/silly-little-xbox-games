import { Component } from "excalibur";

export type VfxKind = "ring" | "flash" | "ghost" | "scorch" | "beam";

export interface VfxComponentOptions {
  readonly kind: VfxKind;
  readonly lifetimeSec: number;
  readonly startScale?: number;
  readonly endScale?: number;
  readonly startOpacity?: number;
}

export class VfxComponent extends Component {
  kind: VfxKind;
  remainingSec: number;
  totalSec: number;
  startScale: number;
  endScale: number;
  startOpacity: number;

  constructor(options: VfxComponentOptions) {
    super();
    this.kind = options.kind;
    this.remainingSec = options.lifetimeSec;
    this.totalSec = Math.max(0.01, options.lifetimeSec);
    this.startScale = options.startScale ?? 1;
    this.endScale = options.endScale ?? 1;
    this.startOpacity = options.startOpacity ?? 1;
  }

  reset(options: VfxComponentOptions): void {
    this.kind = options.kind;
    this.remainingSec = options.lifetimeSec;
    this.totalSec = Math.max(0.01, options.lifetimeSec);
    this.startScale = options.startScale ?? 1;
    this.endScale = options.endScale ?? 1;
    this.startOpacity = options.startOpacity ?? 1;
  }
}
