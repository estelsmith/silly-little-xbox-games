import { vi } from "vitest";
import {
  createEmptyActionMap,
  type InputAction,
  type InputBinding,
  type InputReader,
  type InputSnapshot,
} from "../../src/shared/input.ts";

export interface ControllableInput {
  readonly reader: InputReader;
  readonly rumble: ReturnType<typeof vi.fn>;
  readonly setMouseRightAsTriggerLeft: ReturnType<typeof vi.fn>;
  /** Replaces the whole held set. Pass `{}` to release everything. */
  setHeld(actions: Partial<Record<InputAction, boolean>>): void;
  /** Replaces the whole just-pressed set. It stays set until replaced, so clear it each frame. */
  setJustPressed(actions: Partial<Record<InputAction, boolean>>): void;
  /** Replaces all four axes; omitted axes return to neutral. */
  setAxes(axes: { moveX?: number; moveY?: number; aimX?: number; aimY?: number }): void;
  setGamepadConnected(connected: boolean): void;
  setLastBinding(kind: "keyboard-mouse" | "gamepad"): void;
}

/** `InputReader` whose state a test sets directly. */
export function createControllableInput(): ControllableInput {
  let held = createEmptyActionMap();
  let justPressed = createEmptyActionMap();
  let axes = { moveX: 0, moveY: 0, aimX: 0, aimY: 0 };
  let gamepadConnected = false;
  let lastBinding: InputBinding = { kind: "keyboard-mouse" };
  const rumble = vi.fn();
  const setMouseRightAsTriggerLeft = vi.fn();

  const reader: InputReader = {
    getSnapshot: (): InputSnapshot => ({
      held: { ...held },
      justPressed: { ...justPressed },
      ...axes,
      gamepadConnected,
    }),
    isHeld: (action) => held[action],
    justPressed: (action) => justPressed[action],
    rumble,
    setMouseRightAsTriggerLeft,
    getLastActiveBinding: () => lastBinding,
  };

  return {
    reader,
    rumble,
    setMouseRightAsTriggerLeft,
    setHeld(actions) {
      held = { ...createEmptyActionMap(), ...actions };
    },
    setJustPressed(actions) {
      justPressed = { ...createEmptyActionMap(), ...actions };
    },
    setAxes(next) {
      axes = { moveX: 0, moveY: 0, aimX: 0, aimY: 0, ...next };
    },
    setGamepadConnected(connected) {
      gamepadConnected = connected;
    },
    setLastBinding(kind) {
      lastBinding = kind === "gamepad" ? { kind: "gamepad", index: 0 } : { kind: "keyboard-mouse" };
    },
  };
}
