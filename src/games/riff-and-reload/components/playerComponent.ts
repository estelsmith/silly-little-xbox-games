import { Component } from "excalibur";
import type { InputBinding } from "../../../shared/input.ts";
import type { WeaponId } from "../config.ts";

export type PlayerSlot = 0 | 1;
export type PlayerLifeState = "alive" | "downed";

export class PlayerComponent extends Component {
  readonly slot: PlayerSlot;
  binding: InputBinding;
  lifeState: PlayerLifeState = "alive";
  reviveProgressSec = 0;
  aimMode: "mouse" | "gamepad";
  lastPointerX: number | null = null;
  lastPointerY: number | null = null;
  hasPointerMoved = false;
  lastWeaponId: WeaponId | null = null;
  currentGraphicName = "pistol";
  kickVelX = 0;
  kickVelY = 0;

  constructor(slot: PlayerSlot = 0, binding: InputBinding = { kind: "keyboard-mouse" }) {
    super();
    this.slot = slot;
    this.binding = binding;
    this.aimMode = binding.kind === "gamepad" ? "gamepad" : "mouse";
  }

  get label(): string {
    return this.slot === 1 ? "P2" : "P1";
  }

  get isDowned(): boolean {
    return this.lifeState === "downed";
  }

  get gamepadIndex(): number | undefined {
    return this.binding.kind === "gamepad" ? this.binding.index : undefined;
  }
}
