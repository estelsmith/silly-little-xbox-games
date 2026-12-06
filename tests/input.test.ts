import { Buttons, type Engine, Keys } from "excalibur";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyDeadzone,
  applyRadialDeadzone,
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

  it("maps reload, swap, dash, and bumper actions on keyboard without colliding Space with triggerLeft", () => {
    const result = mapKeysToInput(new Set(["KeyR", "KeyQ", "ShiftLeft", "KeyF", "Space"]));
    expect(result.actions.actionSecondary).toBe(true);
    expect(result.actions.actionTertiary).toBe(true);
    expect(result.actions.bumperLeft).toBe(true);
    expect(result.actions.bumperRight).toBe(true);
    expect(result.actions.confirm).toBe(true);
    expect(result.actions.actionPrimary).toBe(true);
    expect(result.actions.triggerLeft).toBe(false);

    const grenadeKey = mapKeysToInput(new Set(["KeyE"]));
    expect(grenadeKey.actions.triggerLeft).toBe(true);
  });
});

describe("mapGamepadToInput", () => {
  it("ignores non-standard gamepad mappings", () => {
    const nonStandard: GamepadLike = {
      connected: true,
      mapping: "",
      axes: [1, -1, 1, -1],
      buttons: Array.from({ length: 16 }, () => ({ pressed: true, value: 1 })),
    };
    const result = mapGamepadToInput(nonStandard);
    expect(result.actions.confirm).toBe(false);
    expect(result.moveX).toBe(0);
    expect(result.aimX).toBe(0);
  });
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

  it("applies radial deadzone to right stick so subtle off-axis angles do not snap to cardinals", () => {
    expect(applyRadialDeadzone(0.1, 0.1, 0.2)).toEqual({ x: 0, y: 0 });
    const subtleOffAxis = applyRadialDeadzone(0.9, 0.1, 0.2);
    expect(subtleOffAxis.x).toBeGreaterThan(0.8);
    expect(subtleOffAxis.y).toBeGreaterThan(0.08);
    expect(Math.atan2(subtleOffAxis.y, subtleOffAxis.x)).toBeCloseTo(Math.atan2(0.1, 0.9), 5);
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

  it("consumes native WebView2 gamepad messages, forwards rumble, and unsubscribes on dispose", () => {
    const hostListeners: ((event: { data: unknown }) => void)[] = [];
    const postMessage = vi.fn();
    const removeHostListener = vi.fn();

    const mockWindow = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      chrome: {
        webview: {
          postMessage,
          addEventListener: vi.fn((_type: string, cb: (event: { data: unknown }) => void) => {
            hostListeners.push(cb);
          }),
          removeEventListener: removeHostListener,
        },
      },
    };
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: mockWindow,
    });

    const mockEngine = {
      input: {
        keyboard: {
          isHeld: () => false,
        },
        gamepads: {
          at: () => ({
            isConnected: false,
            isButtonHeld: () => false,
            getButton: () => 0,
            getAxes: () => 0,
          }),
        },
      },
    } as unknown as Engine;

    const input = new ExcaliburInput(mockEngine, DEFAULT_DEADZONE);
    expect(hostListeners).toHaveLength(1);

    const buttons = Array.from({ length: 16 }, (_, idx) => {
      if (idx === 0) return { pressed: true };
      if (idx === 7) return { pressed: true, value: 0.85 };
      return { pressed: false };
    });

    for (const listener of hostListeners) {
      listener({
        data: {
          type: "gamepad-state",
          gamepads: [
            {
              connected: true,
              mapping: "standard",
              axes: [0.8, -0.6, -0.7, 0.5],
              buttons,
            },
          ],
        },
      });
    }

    const snap = input.poll();
    expect(snap.gamepadConnected).toBe(true);
    expect(snap.justPressed.confirm).toBe(true);
    expect(snap.held.triggerRight).toBe(true);
    expect(snap.moveX).toBeGreaterThan(0.7);
    expect(snap.moveY).toBeLessThan(-0.4);
    expect(snap.aimX).toBeLessThan(-0.5);
    expect(snap.aimY).toBeGreaterThan(0.3);

    input.rumble({ durationMs: 140, weakMagnitude: 0.4, strongMagnitude: 0.7 });
    expect(postMessage).toHaveBeenCalledWith({
      type: "rumble",
      durationMs: 140,
      weakMagnitude: 0.4,
      strongMagnitude: 0.7,
    });

    input.dispose();
    expect(removeHostListener).toHaveBeenCalledOnce();
  });

  it("ignores browser engine.input.gamepads when Xbox UWP host bridge is active so swapped XInput/WinRT orders never cross-wire P1 and P2", () => {
    const hostListeners: ((event: { data: unknown }) => void)[] = [];
    const host = {
      postMessage: vi.fn(),
      addEventListener: (_type: "message", fn: (event: { data: unknown }) => void) => {
        hostListeners.push(fn);
      },
      removeEventListener: vi.fn(),
    };
    const originalWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        chrome: { webview: host },
      },
    });

    try {
      // Simulate Chromium reporting swapped controller axes on slot 0/1 while UWP native bridge reports clean pads
      const mockEngine = {
        input: {
          keyboard: { isHeld: () => false },
          gamepads: {
            at: (idx: number) => ({
              isConnected: idx === 0 || idx === 1,
              isButtonHeld: (button: Buttons) => idx === 0 && button === Buttons.Face1,
              getButton: () => 0,
              getAxes: (axis: number) => (axis === 0 ? (idx === 0 ? 1 : -1) : 0),
            }),
          },
        },
      } as unknown as Engine;

      const input = new ExcaliburInput(mockEngine, DEFAULT_DEADZONE);
      const pad0Buttons = Array.from({ length: 16 }, () => ({ pressed: false }));
      const pad1Buttons = Array.from({ length: 16 }, (_, idx) => ({ pressed: idx === 0 }));

      for (const listener of hostListeners) {
        listener({
          data: {
            type: "gamepad-state",
            gamepads: [
              { connected: true, mapping: "standard", axes: [-0.9, 0, 0, 0], buttons: pad0Buttons },
              { connected: true, mapping: "standard", axes: [0.9, 0, 0, 0], buttons: pad1Buttons },
            ],
          },
        });
      }

      input.poll();
      const ch0 = input.getChannelSnapshot({ kind: "gamepad", index: 0 });
      const ch1 = input.getChannelSnapshot({ kind: "gamepad", index: 1 });

      // Channel 0 gets ONLY native pad 0 (moveX < 0, A not pressed) — Chromium's swapped pad 0 is ignored!
      expect(ch0.moveX).toBeLessThan(-0.7);
      expect(ch0.justPressed.confirm).toBe(false);
      // Channel 1 gets ONLY native pad 1 (moveX > 0, A pressed)
      expect(ch1.moveX).toBeGreaterThan(0.7);
      expect(ch1.justPressed.confirm).toBe(true);

      input.dispose();
    } finally {
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: originalWindow,
      });
    }
  });

  it("reuses snapshot object across polls and targets only the active standard gamepad for rumble", () => {
    const originalNavigator = globalThis.navigator;
    const playEffect0 = vi.fn(() => Promise.resolve());
    const playEffect1 = vi.fn(() => Promise.resolve());
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        getGamepads: () => [
          {
            connected: true,
            mapping: "standard",
            vibrationActuator: { playEffect: playEffect0 },
          },
          {
            connected: true,
            mapping: "standard",
            vibrationActuator: { playEffect: playEffect1 },
          },
        ],
      },
    });

    try {
      const mockEngine = {
        input: {
          keyboard: { isHeld: () => false },
          gamepads: {
            at: (idx: number) => ({
              isConnected: idx === 0 || idx === 1,
              isButtonHeld: (button: Buttons) => idx === 1 && button === Buttons.Face1,
              getButton: () => 0,
              getAxes: () => 0,
            }),
          },
        },
      } as unknown as Engine;

      const input = new ExcaliburInput(mockEngine, DEFAULT_DEADZONE);
      const snap1 = input.poll();
      const snap2 = input.getSnapshot();
      expect(snap1).toBe(snap2);

      // Pad 1 had Face1 active, so rumble targets pad 1 rather than rattling idle pad 0
      input.rumble({ durationMs: 100, weakMagnitude: 0.5, strongMagnitude: 0.4 });
      expect(playEffect1).toHaveBeenCalledOnce();
      expect(playEffect0).not.toHaveBeenCalled();

      input.dispose();
    } finally {
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: originalNavigator,
      });
    }
  });

  it("maps D-Pad buttons (12-15) and number keys (Digit1-Digit4) to directional weapon-switch actions", () => {
    const heldKeys = new Set<Keys>([Keys.Digit1, Keys.Digit3]);
    let dpadRightHeld = false;
    let dpadLeftHeld = false;
    const mockEngine = {
      input: {
        keyboard: {
          isHeld: (key: Keys) => heldKeys.has(key),
        },
        gamepads: {
          at: (index: number) => ({
            isConnected: index === 0,
            isButtonHeld: (button: Buttons) =>
              (dpadRightHeld && button === Buttons.DpadRight) ||
              (dpadLeftHeld && button === Buttons.DpadLeft),
            getButton: () => 0,
            getAxes: () => 0,
          }),
        },
      },
    } as unknown as Engine;

    const input = new ExcaliburInput(mockEngine, DEFAULT_DEADZONE);
    let snap = input.poll();
    expect(snap.justPressed.dpadUp).toBe(true);
    expect(snap.justPressed.dpadDown).toBe(true);
    expect(snap.justPressed.dpadLeft).toBe(false);
    expect(snap.justPressed.dpadRight).toBe(false);

    heldKeys.clear();
    dpadRightHeld = true;
    dpadLeftHeld = true;
    snap = input.poll();
    expect(snap.justPressed.dpadRight).toBe(true);
    expect(snap.justPressed.dpadLeft).toBe(true);
    expect(snap.held.dpadUp).toBe(false);

    input.dispose();
  });

  it("exposes independent per-device channels for keyboard-mouse and multiple gamepads plus targeted rumble", () => {
    const originalNavigator = globalThis.navigator;
    const playEffect0 = vi.fn(() => Promise.resolve());
    const playEffect1 = vi.fn(() => Promise.resolve());
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        getGamepads: () => [
          {
            connected: true,
            mapping: "standard",
            vibrationActuator: { playEffect: playEffect0 },
          },
          {
            connected: true,
            mapping: "standard",
            vibrationActuator: { playEffect: playEffect1 },
          },
        ],
      },
    });

    try {
      const heldKeys = new Set<Keys>([Keys.D]);
      let pad1Confirm = false;
      let pad1MoveY = -0.9;

      const mockEngine = {
        input: {
          keyboard: {
            isHeld: (key: Keys) => heldKeys.has(key),
          },
          gamepads: {
            at: (idx: number) => ({
              isConnected: idx === 0 || idx === 1,
              isButtonHeld: (button: Buttons) => {
                if (idx === 0) return button === Buttons.Face1;
                if (idx === 1) return pad1Confirm && button === Buttons.Face1;
                return false;
              },
              getButton: () => 0,
              getAxes: (axis: number) => {
                if (idx === 1 && axis === 1) return pad1MoveY;
                return 0;
              },
            }),
          },
        },
      } as unknown as Engine;

      const input = new ExcaliburInput(mockEngine, DEFAULT_DEADZONE);
      input.poll();

      expect(input.getConnectedGamepadIndices()).toEqual([0, 1]);

      const kbSnap = input.getChannelSnapshot({ kind: "keyboard-mouse" });
      const pad0Snap = input.getChannelSnapshot({ kind: "gamepad", index: 0 });
      const pad1Snap = input.getChannelSnapshot({ kind: "gamepad", index: 1 });

      expect(kbSnap.moveX).toBe(1);
      expect(kbSnap.justPressed.confirm).toBe(false);
      expect(pad0Snap.justPressed.confirm).toBe(true);
      expect(pad0Snap.moveX).toBe(0);
      expect(pad1Snap.justPressed.confirm).toBe(false);
      expect(pad1Snap.moveY).toBeLessThan(-0.7);
      expect(input.getLastActiveBinding()).toEqual({ kind: "gamepad", index: 1 });

      // Frame 2: Pad 0 keeps holding confirm while Pad 1 presses confirm — independent rising edges
      heldKeys.clear();
      pad1Confirm = true;
      pad1MoveY = 0;
      input.poll();

      expect(pad0Snap.justPressed.confirm).toBe(false);
      expect(pad0Snap.held.confirm).toBe(true);
      expect(pad1Snap.justPressed.confirm).toBe(true);

      // Targeted per-controller rumble hits ONLY the specified pad index
      input.rumble({ durationMs: 120, weakMagnitude: 0.6, strongMagnitude: 0.5, gamepadIndex: 0 });
      expect(playEffect0).toHaveBeenCalledOnce();
      expect(playEffect1).not.toHaveBeenCalled();

      input.rumble({ durationMs: 120, weakMagnitude: 0.6, strongMagnitude: 0.5, gamepadIndex: 1 });
      expect(playEffect1).toHaveBeenCalledOnce();

      input.dispose();
    } finally {
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        value: originalNavigator,
      });
    }
  });
});
