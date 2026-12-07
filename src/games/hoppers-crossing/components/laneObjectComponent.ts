import { Component, type Actor } from "excalibur";
import type { PlatformKind, VehicleKind } from "../config.ts";

export type LaneObjectCategory = "vehicle" | "log" | "turtle" | "croc" | "snake" | "lady_frog";
export type TurtleDiveState = "surface" | "warning" | "submerged";

export interface LaneObjectConfig {
  readonly category: LaneObjectCategory;
  readonly row: number;
  readonly direction: -1 | 1;
  readonly speedPx: number;
  readonly width: number;
  readonly height: number;
  readonly wrapSpan: number;
  readonly vehicleKind?: VehicleKind;
  readonly platformKind?: PlatformKind;
  readonly canDive?: boolean;
  readonly divePhaseSec?: number;
  readonly diveCycleSec?: number;
  readonly hostLog?: Actor | null;
  readonly localOffsetX?: number;
  readonly patrolSpeedPx?: number;
  readonly patrolHalfRange?: number;
}

export class LaneObjectComponent extends Component {
  active = true;
  category: LaneObjectCategory;
  row: number;
  direction: -1 | 1;
  speedPx: number;
  width: number;
  height: number;
  wrapSpan: number;
  vehicleKind: VehicleKind | null;
  platformKind: PlatformKind | null;

  // Diving turtle cycle
  canDive: boolean;
  divePhaseSec: number;
  diveCycleSec: number;
  diveState: TurtleDiveState = "surface";

  // Crocodile jaw cycle
  jawPhaseSec = 0;
  jawsOpen = false;

  // Log-bound passengers (snake predator / escortable female frog)
  hostLog: Actor | null;
  localOffsetX: number;
  patrolDir: -1 | 1 = 1;
  patrolSpeedPx: number;
  patrolHalfRange: number;
  collected = false;

  // Cached graphic key to avoid redundant canvas swaps
  lastGraphicKey = "";

  constructor(config: LaneObjectConfig) {
    super();
    this.category = config.category;
    this.row = config.row;
    this.direction = config.direction;
    this.speedPx = config.speedPx;
    this.width = config.width;
    this.height = config.height;
    this.wrapSpan = config.wrapSpan;
    this.vehicleKind = config.vehicleKind ?? null;
    this.platformKind = config.platformKind ?? null;
    this.canDive = config.canDive ?? false;
    this.divePhaseSec = config.divePhaseSec ?? 0;
    this.diveCycleSec = config.diveCycleSec ?? 5.6;
    this.hostLog = config.hostLog ?? null;
    this.localOffsetX = config.localOffsetX ?? 0;
    this.patrolSpeedPx = config.patrolSpeedPx ?? 48;
    this.patrolHalfRange = config.patrolHalfRange ?? 68;
  }

  reconfigure(config: LaneObjectConfig): void {
    this.active = true;
    this.category = config.category;
    this.row = config.row;
    this.direction = config.direction;
    this.speedPx = config.speedPx;
    this.width = config.width;
    this.height = config.height;
    this.wrapSpan = config.wrapSpan;
    this.vehicleKind = config.vehicleKind ?? null;
    this.platformKind = config.platformKind ?? null;
    this.canDive = config.canDive ?? false;
    this.divePhaseSec = config.divePhaseSec ?? 0;
    this.diveCycleSec = config.diveCycleSec ?? 5.6;
    this.diveState = "surface";
    this.jawPhaseSec = 0;
    this.jawsOpen = false;
    this.hostLog = config.hostLog ?? null;
    this.localOffsetX = config.localOffsetX ?? 0;
    this.patrolDir = 1;
    this.patrolSpeedPx = config.patrolSpeedPx ?? 48;
    this.patrolHalfRange = config.patrolHalfRange ?? 68;
    this.collected = false;
    this.lastGraphicKey = "";
  }

  deactivate(): void {
    this.active = false;
    this.hostLog = null;
    this.collected = false;
    this.lastGraphicKey = "";
  }

  get velocityX(): number {
    return this.direction * this.speedPx;
  }

  isSafePlatform(): boolean {
    if (this.category === "log" || this.category === "croc") {
      return true;
    }
    if (this.category === "turtle") {
      return this.diveState !== "submerged";
    }
    return false;
  }
}
