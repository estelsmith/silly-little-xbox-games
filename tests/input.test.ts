import { Buttons, type Engine, Keys } from "excalibur";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyDeadzone,
  computeJustPressed,
  createEmptyActionMap,
  DEFAULT_DEADZONE,
  ExcaliburInput,
  mapGamepadToInput,
  mapKeysToInput,
  type GamepadLike,
} from "../src/shared/input.ts";

function makeGamepad(overrides: {
  connected?: boolean;
  pressedButtons?: number[];
  axes?: number[];
}): GamepadLike {
  const buttons = Array.from({ length: 16 }, (_, index) => ({
    pressed: overrides.pressedButtons?.includes(index) ?? false,
  }));

  return {
    connected: overrides.connected ?? true,
    mapping: "standard",
    buttons,
    axes: overrides.axes ?? [0, 0, 0, 0],
  };
}

describe("applyDeadzone", () => {
  it("returns 0 inside the deadzone", () => {
    expect(applyDeadzone(0.1, 0.2)).toBe(0);
    expect(applyDeadzone(-0.19, 0.2)).toBe(0);
  });

  it("rescales values outside the deadzone", () => {
    expect(applyDeadzone(1, 0.2)).toBe(1);
    expect(applyDeadzone(-1, 0.2)).toBe(-1);
    expect(applyDeadzone(0.6, 0.2)).toBeCloseTo(0.5);
  });
});

describe("computeJustPressed", () => {
  it("detects rising edges only", () => {
    const prev = createEmptyActionMap();
    prev.confirm = true;

    const curr = createEmptyActionMap();
    curr.confirm = true;
    curr.right = true;

    const edges = computeJustPressed(prev, curr);
    expect(edges.confirm).toBe(false);
    expect(edges.right).toBe(true);
    expect(edges.left).toBe(false);
  });
});

describe("mapKeysToInput", () => {
  it("maps WASD, Arrow keys, Enter, and Escape", () => {
    const result = mapKeysToInput(new Set(["KeyD", "Enter", "Escape"]));
    expect(result.actions.right).toBe(true);
    expect(result.actions.confirm).toBe(true);
    expect(result.actions.pause).toBe(true);
    expect(result.moveX).toBe(1);
    expect(result.moveY).toBe(0);
  });

  it("maps KeyB to cancel without pause, and MouseLeft/MouseRight to right/left triggers", () => {
    const result = mapKeysToInput(new Set(["KeyB", "MouseLeft", "MouseRight"]));
    expect(result.actions.cancel).toBe(true);
    expect(result.actions.pause).toBe(false);
    expect(result.actions.triggerRight).toBe(true);
    expect(result.actions.triggerLeft).toBe(true);
  });

  it("maps reload, swap, dash, and bumper actions on keyboard", () => {
    const result = mapKeysToInput(new Set(["KeyR", "KeyQ", "ShiftLeft", "KeyF"]));
    expect(result.actions.actionSecondary).toBe(true);
    expect(result.actions.actionTertiary).toBe(true);
    expect(result.actions.bumperLeft).toBe(true);
    expect(result.actions.bumperRight).toBe(true);
  });
});

describe("mapGamepadToInput", () => {
  it("maps standard Xbox buttons and D-pad", () => {
    const pad = makeGamepad({ pressedButtons: [0, 2, 3, 4, 5, 9, 15] });
    const result = mapGamepadToInput(pad);

    expect(result.actions.confirm).toBe(true);
    expect(result.actions.actionPrimary).toBe(true);
    expect(result.actions.actionSecondary).toBe(true);
    expect(result.actions.actionTertiary).toBe(true);
    expect(result.actions.bumperLeft).toBe(true);
    expect(result.actions.bumperRight).toBe(true);
    expect(result.actions.pause).toBe(true);
    expect(result.actions.right).toBe(true);
    expect(result.actions.left).toBe(false);
  });

  it("maps left thumbstick beyond threshold to digital directions", () => {
    const pad = makeGamepad({ axes: [-0.9, 0.05, 0, 0] });
    const result = mapGamepadToInput(pad, 0.2);

    expect(result.moveX).toBeLessThan(-0.8);
    expect(result.moveY).toBe(0);
    expect(result.actions.left).toBe(true);
    expect(result.actions.right).toBe(false);
  });

  it("maps right stick aim and left/right triggers for twin-stick controls", () => {
    const pad = makeGamepad({ pressedButtons: [6, 7], axes: [0, 0, 0.8, -0.6] });
    const result = mapGamepadToInput(pad, 0.2);

    expect(result.actions.triggerLeft).toBe(true);
    expect(result.actions.triggerRight).toBe(true);
    expect(result.aimX).toBeGreaterThan(0.7);
    expect(result.aimY).toBeLessThan(-0.4);
  });

  it("respects analog trigger threshold when button value is provided", () => {
    const pad: GamepadLike = {
      connected: true,
      mapping: "standard",
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 16 }, (_, index) => {
        if (index === 6) return { pressed: false, value: 0.2 };
        if (index === 7) return { pressed: false, value: 0.5 };
        return { pressed: false };
      }),
    };

    const result = mapGamepadToInput(pad, 0.2);
    expect(result.actions.triggerLeft).toBe(false);
    expect(result.actions.triggerRight).toBe(true);
  });
});

describe("ExcaliburInput", () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: originalWindow,
    });
  });

  it("polls keyboard + gamepad state, queues mouse clicks, ignores filtered targets, and disposes listeners", () => {
    const listeners = new Map<string, Set<(event: unknown) => void>>();
    const mockWindow = {
      addEventListener: vi.fn((type: string, cb: (event: unknown) => void) => {
        const set = listeners.get(type) ?? new Set();
        set.add(cb);
        listeners.set(type, set);
      }),
      removeEventListener: vi.fn((type: string, cb: (event: unknown) => void) => {
        listeners.get(type)?.delete(cb);
      }),
    };
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: mockWindow,
    });

    const heldKeys = new Set<Keys>();
    let padConnected = false;
    let padConfirm = false;
    const mockEngine = {
      input: {
        keyboard: {
          isHeld: (key: Keys) => heldKeys.has(key),
        },
        gamepads: {
          at: (index: number) => ({
            isConnected: index === 0 && padConnected,
            isButtonHeld: (button: Buttons) => padConfirm && button === Buttons.Face1,
            getButton: () => 0,
            getAxes: () => 0,
          }),
        },
      },
    } as unknown as Engine;

    const ignoredTarget = new EventTarget();
    const input = new ExcaliburInput(
      mockEngine,
      DEFAULT_DEADZONE,
      (target) => target === ignoredTarget,
    );

    // Ignored target click does not fire triggerRight
    for (const cb of listeners.get("pointerdown") ?? []) {
      cb({ button: 0, target: ignoredTarget });
    }
    let snap = input.poll();
    expect(snap.justPressed.triggerRight).toBe(false);

    // Rapid click + release between frames is still captured via mouseLeftQueued
    for (const cb of listeners.get("pointerdown") ?? []) {
      cb({ button: 0, target: {} });
    }
    for (const cb of listeners.get("pointerup") ?? []) {
      cb({ button: 0 });
    }
    snap = input.poll();
    expect(snap.justPressed.triggerRight).toBe(true);

    // Next frame clears edge
    snap = input.poll();
    expect(snap.justPressed.triggerRight).toBe(false);

    // Gamepad + keyboard merge
    heldKeys.add(Keys.KeyD);
    padConnected = true;
    padConfirm = true;
    snap = input.poll();
    expect(snap.gamepadConnected).toBe(true);
    expect(snap.moveX).toBe(1);
    expect(input.justPressed("confirm")).toBe(true);
    expect(input.isHeld("right")).toBe(true);

    input.dispose();
    expect(mockWindow.removeEventListener).toHaveBeenCalledTimes(5);
  });
});
