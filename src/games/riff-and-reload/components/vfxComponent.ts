import { Component } from "excalibur";

export type VfxKind = "ring" | "flash" | "ghost" | "scorch" | "beam";

export class VfxComponent extends Component {
  readonly kind: VfxKind;
  remainingSec: number;
  readonly totalSec: number;
  readonly startScale: number;
  readonly endScale: number;
  readonly startOpacity: number;

  constructor(options: {
    readonly kind: VfxKind;
    readonly lifetimeSec: number;
    readonly startScale?: number;
    readonly endScale?: number;
    readonly startOpacity?: number;
  }) {
    super();
    this.kind = options.kind;
    this.remainingSec = options.lifetimeSec;
    this.totalSec = Math.max(0.01, options.lifetimeSec);
    this.startScale = options.startScale ?? 1;
    this.endScale = options.endScale ?? 1;
    this.startOpacity = options.startOpacity ?? 1;
  }
}
