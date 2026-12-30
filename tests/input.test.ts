import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyDeadzone,
  applyRadialDeadzone,
  computeJustPressed,
  createEmptyActionMap,
  DEFAULT_DEADZONE,
  mapGamepadToInput,
  mapKeysToInput,
  SharedInput,
  type GamepadLike,
} from "../src/shared/input.ts";

function makeGamepad(overrides: {
  connected?: boolean;
  mapping?: string;
  pressedButtons?: number[];
  axes?: number[];
  vibrationActuator?: { playEffect: (...args: unknown[]) => Promise<unknown> };
}): GamepadLike & {
  vibrationActuator?: { playEffect: (...args: unknown[]) => Promise<unknown> };
} {
  const buttons = Array.from({ length: 16 }, (_, index) => ({
    pressed: overrides.pressedButtons?.includes(index) ?? false,
  }));

  return {
    connected: overrides.connected ?? true,
    mapping: overrides.mapping ?? "standard",
    buttons,
    axes: overrides.axes ?? [0, 0, 0, 0],
    ...(overrides.vibrationActuator ? { vibrationActuator: overrides.vibrationActuator } : {}),
  };
}

function installMockWindow(): {
  listeners: Map<string, Set<(event: unknown) => void>>;
  mockWindow: {
    addEventListener: ReturnType<typeof vi.fn>;
    removeEventListener: ReturnType<typeof vi.fn>;
    chrome?: unknown;
  };
  emit: (type: string, event: unknown) => void;
} {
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
  const emit = (type: string, event: unknown): void => {
    for (const cb of listeners.get(type) ?? []) {
      cb(event);
    }
  };
  return {
    listeners,
    mockWindow,
    emit,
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

  it("maps ShiftLeft/ShiftRight to both stickLeft and bumperLeft, and KeyG to dpadLeft", () => {
    const leftShift = mapKeysToInput(new Set(["ShiftLeft"]));
    expect(leftShift.actions.stickLeft).toBe(true);
    expect(leftShift.actions.bumperLeft).toBe(true);

    const rightShift = mapKeysToInput(new Set(["ShiftRight"]));
    expect(rightShift.actions.stickLeft).toBe(true);
    expect(rightShift.actions.bumperLeft).toBe(true);

    const keyG = mapKeysToInput(new Set(["KeyG"]));
    expect(keyG.actions.dpadLeft).toBe(true);
    expect(keyG.actions.left).toBe(false);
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

  it("maps standard gamepad button 10 (L3) to stickLeft", () => {
    const pad = makeGamepad({ pressedButtons: [10] });
    const result = mapGamepadToInput(pad);
    expect(result.actions.stickLeft).toBe(true);
    expect(result.actions.bumperLeft).toBe(false);
  });
});

describe("SharedInput", () => {
  const originalWindow = globalThis.window;
  const originalNavigator = globalThis.navigator;

  afterEach(() => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: originalWindow,
    });
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: originalNavigator,
    });
  });

  it("polls keyboard + browser gamepad state, queues quick key/mouse taps, ignores filtered targets, and disposes listeners", () => {
    const { mockWindow, emit } = installMockWindow();

    let padConnected = false;
    let padConfirm = false;
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        getGamepads: () => [
          padConnected ? makeGamepad({ pressedButtons: padConfirm ? [0] : [] }) : null,
        ],
      },
    });

    const ignoredTarget = new EventTarget();
    const input = new SharedInput(DEFAULT_DEADZONE, (target) => target === ignoredTarget);

    // Ignored target pointer and keyboard events do not fire actions
    emit("pointerdown", { button: 0, target: ignoredTarget });
    emit("keydown", { code: "KeyD", repeat: false, target: ignoredTarget });
    emit("keydown", { code: "Backquote", repeat: false, target: {} });
    let snap = input.poll();
    expect(snap.justPressed.triggerRight).toBe(false);
    expect(snap.held.right).toBe(false);

    // Rapid click + release between frames is captured via mouseLeftQueued
    emit("pointerdown", { button: 0, target: {} });
    emit("pointerup", { button: 0 });
    snap = input.poll();
    expect(snap.justPressed.triggerRight).toBe(true);

    // Rapid key tap + release between frames is captured via queuedKeyCodes
    emit("keydown", { code: "Space", repeat: false, target: {} });
    emit("keyup", { code: "Space" });
    snap = input.poll();
    expect(snap.justPressed.triggerRight).toBe(false);
    expect(snap.justPressed.confirm).toBe(true);

    // Next frame clears tap edge
    snap = input.poll();
    expect(snap.justPressed.confirm).toBe(false);
    expect(snap.held.confirm).toBe(false);

    // Gamepad + keyboard merge
    emit("keydown", { code: "KeyD", repeat: false, target: {} });
    padConnected = true;
    padConfirm = true;
    snap = input.poll();
    expect(snap.gamepadConnected).toBe(true);
    expect(snap.moveX).toBe(1);
    expect(input.justPressed("confirm")).toBe(true);
    expect(input.isHeld("right")).toBe(true);

    // Window blur clears stuck keyboard and mouse state
    emit("pointerdown", { button: 2, target: {} });
    emit("blur", {});
    snap = input.poll();
    expect(snap.held.right).toBe(false);
    expect(snap.held.triggerLeft).toBe(false);

    input.dispose();
    expect(mockWindow.removeEventListener).toHaveBeenCalledTimes(8);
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

    const input = new SharedInput(DEFAULT_DEADZONE);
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

    // Disconnect via empty gamepad-state clears native gamepad state cleanly
    for (const listener of hostListeners) {
      listener({ data: { type: "gamepad-state", gamepads: [] } });
    }
    const disconnectedSnap = input.poll();
    expect(disconnectedSnap.gamepadConnected).toBe(false);
    expect(disconnectedSnap.held.confirm).toBe(false);
    expect(disconnectedSnap.moveX).toBe(0);
    expect(input.getConnectedGamepadIndices()).toEqual([]);

    // Explicit connected: false pad is also ignored cleanly
    for (const listener of hostListeners) {
      listener({
        data: {
          type: "gamepad-state",
          gamepads: [{ connected: false, mapping: "standard", axes: [1, 0, 0, 0], buttons }],
        },
      });
    }
    expect(input.poll().gamepadConnected).toBe(false);

    input.dispose();
    expect(removeHostListener).toHaveBeenCalledOnce();
  });

  it("ignores browser navigator.getGamepads when Xbox UWP host bridge is active so swapped XInput/WinRT orders never cross-wire P1 and P2", () => {
    const hostListeners: ((event: { data: unknown }) => void)[] = [];
    const host = {
      postMessage: vi.fn(),
      addEventListener: (_type: "message", fn: (event: { data: unknown }) => void) => {
        hostListeners.push(fn);
      },
      removeEventListener: vi.fn(),
    };
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        chrome: { webview: host },
      },
    });
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        getGamepads: () => [
          makeGamepad({ pressedButtons: [0], axes: [1, 0, 0, 0] }),
          makeGamepad({ pressedButtons: [], axes: [-1, 0, 0, 0] }),
        ],
      },
    });

    const input = new SharedInput(DEFAULT_DEADZONE);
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
  });

  it("reuses snapshot object across polls and targets only the active standard gamepad for rumble", () => {
    installMockWindow();
    const playEffect0 = vi.fn(() => Promise.resolve());
    const playEffect1 = vi.fn(() => Promise.resolve());
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        getGamepads: () => [
          makeGamepad({ pressedButtons: [], vibrationActuator: { playEffect: playEffect0 } }),
          makeGamepad({ pressedButtons: [0], vibrationActuator: { playEffect: playEffect1 } }),
        ],
      },
    });

    const input = new SharedInput(DEFAULT_DEADZONE);
    const snap1 = input.poll();
    const snap2 = input.getSnapshot();
    expect(snap1).toBe(snap2);

    // Pad 1 had Face1 active, so rumble targets pad 1 rather than rattling idle pad 0
    input.rumble({ durationMs: 100, weakMagnitude: 0.5, strongMagnitude: 0.4 });
    expect(playEffect1).toHaveBeenCalledOnce();
    expect(playEffect0).not.toHaveBeenCalled();

    input.dispose();
  });

  it("maps D-Pad buttons (12-15) and number keys (Digit1-Digit4) to directional weapon-switch actions", () => {
    const { emit } = installMockWindow();
    let dpadButtons: number[] = [];
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        getGamepads: () => [makeGamepad({ pressedButtons: dpadButtons })],
      },
    });

    const input = new SharedInput(DEFAULT_DEADZONE);
    emit("keydown", { code: "Digit1", repeat: false, target: {} });
    emit("keydown", { code: "Digit3", repeat: false, target: {} });
    let snap = input.poll();
    expect(snap.justPressed.dpadUp).toBe(true);
    expect(snap.justPressed.dpadDown).toBe(true);
    expect(snap.justPressed.dpadLeft).toBe(false);
    expect(snap.justPressed.dpadRight).toBe(false);

    emit("keyup", { code: "Digit1" });
    emit("keyup", { code: "Digit3" });
    dpadButtons = [14, 15];
    snap = input.poll();
    expect(snap.justPressed.dpadRight).toBe(true);
    expect(snap.justPressed.dpadLeft).toBe(true);
    expect(snap.held.dpadUp).toBe(false);

    input.dispose();
  });

  it("exposes independent per-device channels for keyboard-mouse and multiple gamepads plus targeted rumble", () => {
    const { emit } = installMockWindow();
    const playEffect0 = vi.fn(() => Promise.resolve());
    const playEffect1 = vi.fn(() => Promise.resolve());

    let pad1Confirm = false;
    let pad1MoveY = -0.9;
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        getGamepads: () => [
          makeGamepad({ pressedButtons: [0], vibrationActuator: { playEffect: playEffect0 } }),
          makeGamepad({
            pressedButtons: pad1Confirm ? [0] : [],
            axes: [0, pad1MoveY, 0, 0],
            vibrationActuator: { playEffect: playEffect1 },
          }),
        ],
      },
    });

    const input = new SharedInput(DEFAULT_DEADZONE);
    emit("keydown", { code: "KeyD", repeat: false, target: {} });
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
    emit("keyup", { code: "KeyD" });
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
  });

  it("ignores modifier-chorded keydowns, preserves single-frame release+tap edges, and returns an empty snapshot for out-of-range gamepad slots", () => {
    const { emit } = installMockWindow();
    const playEffect = vi.fn(() => Promise.resolve());
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        getGamepads: () => [makeGamepad({ pressedButtons: [], vibrationActuator: { playEffect } })],
      },
    });

    const input = new SharedInput(DEFAULT_DEADZONE);

    // C11: Cmd/Ctrl/Alt chords do not trigger actions or leave stuck keys
    emit("keydown", { code: "KeyR", metaKey: true, repeat: false, target: {} });
    emit("keydown", { code: "KeyW", ctrlKey: true, repeat: false, target: {} });
    emit("keydown", { code: "Space", altKey: true, repeat: false, target: {} });
    let snap = input.poll();
    expect(snap.held.actionSecondary).toBe(false);
    expect(snap.held.up).toBe(false);
    expect(snap.held.confirm).toBe(false);

    // C12: Single-frame release + tap preserves justPressed edge while key was held on previous frame
    emit("keydown", { code: "Space", repeat: false, target: {} });
    snap = input.poll();
    expect(snap.held.confirm).toBe(true);
    expect(snap.justPressed.confirm).toBe(true);

    emit("keyup", { code: "Space" });
    emit("keydown", { code: "Space", repeat: false, target: {} });
    snap = input.poll();
    expect(snap.held.confirm).toBe(true);
    expect(snap.justPressed.confirm).toBe(true);
    expect(input.getChannelSnapshot({ kind: "keyboard-mouse" }).justPressed.confirm).toBe(true);

    // C25: Out-of-range gamepad indices return a shared immutable empty snapshot, not keyboard snapshot
    const outOfRangeNeg = input.getChannelSnapshot({ kind: "gamepad", index: -1 });
    const outOfRangeHigh = input.getChannelSnapshot({ kind: "gamepad", index: 99 });
    expect(outOfRangeNeg).toBe(outOfRangeHigh);
    expect(outOfRangeNeg.held.confirm).toBe(false);
    expect(outOfRangeNeg.gamepadConnected).toBe(false);

    // C25: Non-finite rumble options are rejected cleanly
    input.rumble({ durationMs: Number.NaN, weakMagnitude: 0.5 });
    input.rumble({ durationMs: 100, weakMagnitude: Number.POSITIVE_INFINITY });
    expect(playEffect).not.toHaveBeenCalled();

    // P4: Preallocated binding references remain stable across polls
    const kbBinding1 = input.getLastActiveBinding();
    emit("keydown", { code: "KeyD", repeat: false, target: {} });
    input.poll();
    const kbBinding2 = input.getLastActiveBinding();
    expect(kbBinding1).toBe(kbBinding2);

    input.dispose();
  });

  it("supports disabling right-mouse-as-triggerLeft while preserving KeyE and gamepad LT", () => {
    const { emit } = installMockWindow();
    let padLt = false;
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        getGamepads: () => [makeGamepad({ pressedButtons: padLt ? [6] : [] })],
      },
    });

    const input = new SharedInput(DEFAULT_DEADZONE);
    input.setMouseRightAsTriggerLeft(false);

    emit("pointerdown", { button: 2, target: {} });
    let snap = input.poll();
    expect(snap.held.triggerLeft).toBe(false);
    expect(snap.justPressed.triggerLeft).toBe(false);
    emit("pointerup", { button: 2 });

    // KeyE still fires triggerLeft
    emit("keydown", { code: "KeyE", repeat: false, target: {} });
    snap = input.poll();
    expect(snap.held.triggerLeft).toBe(true);
    expect(snap.justPressed.triggerLeft).toBe(true);
    emit("keyup", { code: "KeyE" });

    // Gamepad LT still fires triggerLeft
    padLt = true;
    snap = input.poll();
    expect(snap.held.triggerLeft).toBe(true);

    // Re-enabling restores MouseRight -> triggerLeft
    padLt = false;
    input.setMouseRightAsTriggerLeft(true);
    emit("pointerdown", { button: 2, target: {} });
    snap = input.poll();
    expect(snap.held.triggerLeft).toBe(true);
    expect(snap.justPressed.triggerLeft).toBe(true);

    input.dispose();
  });

  it("reads a second mouse button pressed or released while another is held (reported as pointermove)", () => {
    const { emit } = installMockWindow();
    const input = new SharedInput();

    emit("pointerdown", { button: 2, buttons: 2, target: {} });
    emit("pointermove", { button: 0, buttons: 3, target: {} });
    let snap = input.poll();
    expect(snap.held.triggerLeft).toBe(true);
    expect(snap.justPressed.triggerRight).toBe(true);

    // Plain movement (button -1) changes nothing
    emit("pointermove", { button: -1, buttons: 3, target: {} });
    expect(input.poll().held.triggerRight).toBe(true);

    emit("pointermove", { button: 0, buttons: 2, target: {} });
    snap = input.poll();
    expect(snap.held.triggerRight).toBe(false);
    expect(snap.held.triggerLeft).toBe(true);
    emit("pointerup", { button: 2, buttons: 0 });
    expect(input.poll().held.triggerLeft).toBe(false);

    input.dispose();
  });

  it("latches rapid native WebView2 button/trigger taps between polls, preserves fixed slot indices, and zeroes native state on blur", () => {
    const hostListeners: ((event: { data: unknown }) => void)[] = [];
    const windowListeners = new Map<string, Set<(event: unknown) => void>>();
    const mockWindow = {
      addEventListener: vi.fn((type: string, cb: (event: unknown) => void) => {
        const set = windowListeners.get(type) ?? new Set();
        set.add(cb);
        windowListeners.set(type, set);
      }),
      removeEventListener: vi.fn(),
      chrome: {
        webview: {
          postMessage: vi.fn(),
          addEventListener: vi.fn((_type: string, cb: (event: { data: unknown }) => void) => {
            hostListeners.push(cb);
          }),
          removeEventListener: vi.fn(),
        },
      },
    };
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: mockWindow,
    });

    const emitHost = (data: unknown): void => {
      for (const cb of hostListeners) {
        cb({ data });
      }
    };

    const input = new SharedInput(DEFAULT_DEADZONE);

    // Rapid press + release of A (bit 0) and RT (bit 7) on slot 1 while slot 0 is null (disconnected)
    emitHost({
      type: "gamepad-state",
      gamepads: [null, [(1 << 0) | (1 << 7), 0, 0, 0, 0, 0, 0.9]],
    });
    emitHost({
      type: "gamepad-state",
      gamepads: [null, [0, 0, 0, 0, 0, 0, 0]],
    });

    let snap = input.poll();
    expect(snap.gamepadConnected).toBe(true);
    expect(snap.justPressed.confirm).toBe(true);
    expect(snap.justPressed.triggerRight).toBe(true);
    expect(input.getConnectedGamepadIndices()).toEqual([1]);
    expect(input.getChannelSnapshot({ kind: "gamepad", index: 0 }).gamepadConnected).toBe(false);
    expect(input.getChannelSnapshot({ kind: "gamepad", index: 1 }).justPressed.confirm).toBe(true);
    expect(input.getChannelSnapshot({ kind: "gamepad", index: 1 }).justPressed.triggerRight).toBe(
      true,
    );

    // Next frame clears latched tap edges
    snap = input.poll();
    expect(snap.justPressed.confirm).toBe(false);
    expect(snap.held.confirm).toBe(false);

    // Held stick + button + trigger are zeroed cleanly when window blurs (e.g. Xbox Guide opens)
    emitHost({
      type: "gamepad-state",
      gamepads: [null, [(1 << 0) | (1 << 7), 0.9, -0.8, 0.7, 0, 0, 1]],
    });
    snap = input.poll();
    expect(snap.held.confirm).toBe(true);
    expect(snap.moveX).toBeGreaterThan(0.8);

    for (const cb of windowListeners.get("blur") ?? []) {
      cb({});
    }
    snap = input.poll();
    expect(snap.held.confirm).toBe(false);
    expect(snap.held.triggerRight).toBe(false);
    expect(snap.moveX).toBe(0);
    expect(snap.moveY).toBe(0);
    expect(snap.aimX).toBe(0);

    input.dispose();
  });

  it("maps L3 (button 10), ShiftLeft/ShiftRight, and KeyG with clean keyboard/gamepad channel separation and activity tracking", () => {
    const { emit } = installMockWindow();
    let padButtons: number[] = [];
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        getGamepads: () => [makeGamepad({ pressedButtons: padButtons })],
      },
    });

    const input = new SharedInput(DEFAULT_DEADZONE);

    // Keyboard ShiftLeft sets both stickLeft and bumperLeft on keyboard channel only
    emit("keydown", { code: "ShiftLeft", repeat: false, target: {} });
    emit("keydown", { code: "KeyG", repeat: false, target: {} });
    let snap = input.poll();
    expect(snap.held.stickLeft).toBe(true);
    expect(snap.held.bumperLeft).toBe(true);
    expect(snap.justPressed.stickLeft).toBe(true);
    expect(snap.justPressed.bumperLeft).toBe(true);
    expect(snap.justPressed.dpadLeft).toBe(true);

    const kbSnap = input.getChannelSnapshot({ kind: "keyboard-mouse" });
    const padSnap = input.getChannelSnapshot({ kind: "gamepad", index: 0 });
    expect(kbSnap.held.stickLeft).toBe(true);
    expect(kbSnap.held.bumperLeft).toBe(true);
    expect(kbSnap.justPressed.dpadLeft).toBe(true);
    expect(padSnap.held.stickLeft).toBe(false);
    expect(padSnap.held.bumperLeft).toBe(false);
    expect(padSnap.justPressed.dpadLeft).toBe(false);
    expect(input.getLastActiveBinding()).toEqual({ kind: "keyboard-mouse" });

    emit("keyup", { code: "ShiftLeft" });
    emit("keyup", { code: "KeyG" });

    // ShiftRight also maps to both stickLeft and bumperLeft
    emit("keydown", { code: "ShiftRight", repeat: false, target: {} });
    snap = input.poll();
    expect(snap.held.stickLeft).toBe(true);
    expect(snap.held.bumperLeft).toBe(true);
    expect(kbSnap.held.stickLeft).toBe(true);
    expect(kbSnap.held.bumperLeft).toBe(true);
    emit("keyup", { code: "ShiftRight" });
    input.poll();

    // Gamepad button 10 (L3) sets stickLeft on gamepad channel (NOT bumperLeft) and marks gamepad active
    padButtons = [10];
    snap = input.poll();
    expect(snap.held.stickLeft).toBe(true);
    expect(snap.justPressed.stickLeft).toBe(true);
    expect(snap.held.bumperLeft).toBe(false);
    expect(padSnap.held.stickLeft).toBe(true);
    expect(padSnap.justPressed.stickLeft).toBe(true);
    expect(padSnap.held.bumperLeft).toBe(false);
    expect(kbSnap.held.stickLeft).toBe(false);
    expect(kbSnap.held.bumperLeft).toBe(false);
    expect(input.getLastActiveBinding()).toEqual({ kind: "gamepad", index: 0 });

    // Gamepad LB (button 4) sets bumperLeft on gamepad channel only (NOT stickLeft)
    padButtons = [4];
    snap = input.poll();
    expect(snap.held.bumperLeft).toBe(true);
    expect(snap.held.stickLeft).toBe(false);
    expect(padSnap.held.bumperLeft).toBe(true);
    expect(padSnap.justPressed.bumperLeft).toBe(true);
    expect(padSnap.held.stickLeft).toBe(false);
    expect(kbSnap.held.bumperLeft).toBe(false);

    input.dispose();
  });

  it("latches rapid native WebView2 L3 (bit 1 << 10) taps and tracks gamepad activity", () => {
    const hostListeners: ((event: { data: unknown }) => void)[] = [];
    const mockWindow = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      chrome: {
        webview: {
          postMessage: vi.fn(),
          addEventListener: vi.fn((_type: string, cb: (event: { data: unknown }) => void) => {
            hostListeners.push(cb);
          }),
          removeEventListener: vi.fn(),
        },
      },
    };
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: mockWindow,
    });

    const emitHost = (data: unknown): void => {
      for (const cb of hostListeners) {
        cb({ data });
      }
    };

    const input = new SharedInput(DEFAULT_DEADZONE);

    // Sub-frame tap of L3 (bit 1 << 10) press + release before poll
    emitHost({
      type: "gamepad-state",
      gamepads: [[1 << 10, 0, 0, 0, 0, 0, 0]],
    });
    emitHost({
      type: "gamepad-state",
      gamepads: [[0, 0, 0, 0, 0, 0, 0]],
    });

    let snap = input.poll();
    expect(snap.gamepadConnected).toBe(true);
    expect(snap.justPressed.stickLeft).toBe(true);
    expect(snap.held.stickLeft).toBe(true);
    expect(snap.held.bumperLeft).toBe(false);
    expect(input.getChannelSnapshot({ kind: "gamepad", index: 0 }).justPressed.stickLeft).toBe(
      true,
    );
    expect(input.getLastActiveBinding()).toEqual({ kind: "gamepad", index: 0 });

    // Next poll clears latched tap edge
    snap = input.poll();
    expect(snap.justPressed.stickLeft).toBe(false);
    expect(snap.held.stickLeft).toBe(false);

    // Held L3 via native bitmask also sets hasActivity and held.stickLeft
    emitHost({
      type: "gamepad-state",
      gamepads: [[1 << 10, 0, 0, 0, 0, 0, 0]],
    });
    snap = input.poll();
    expect(snap.held.stickLeft).toBe(true);
    expect(snap.justPressed.stickLeft).toBe(true);
    expect(input.getLastActiveBinding()).toEqual({ kind: "gamepad", index: 0 });

    input.dispose();
  });

  it("skips synchronous navigator.getGamepads() IPC in rumble() when no gamepad is connected", () => {
    installMockWindow();
    const playEffect = vi.fn(() => Promise.resolve());
    let connectedPad: ReturnType<typeof makeGamepad> | null = null;
    const getGamepadsSpy = vi.fn(() => (connectedPad ? [connectedPad] : []));

    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        getGamepads: getGamepadsSpy,
      },
    });

    const input = new SharedInput(DEFAULT_DEADZONE);

    // Poll once with no gamepad connected -> 1 getGamepads() call
    const emptySnap = input.poll();
    expect(emptySnap.gamepadConnected).toBe(false);
    expect(getGamepadsSpy).toHaveBeenCalledTimes(1);

    // 10 rumble calls on KBM produce ZERO navigator.getGamepads() IPC calls
    for (let i = 0; i < 10; i += 1) {
      input.rumble({ durationMs: 80, weakMagnitude: 0.4, strongMagnitude: 0.6 });
    }
    expect(getGamepadsSpy).toHaveBeenCalledTimes(1);
    expect(playEffect).not.toHaveBeenCalled();

    // Once a gamepad connects on a subsequent poll, rumble() fires playEffect normally
    connectedPad = makeGamepad({
      pressedButtons: [0],
      vibrationActuator: { playEffect },
    });
    const connectedSnap = input.poll();
    expect(connectedSnap.gamepadConnected).toBe(true);
    expect(getGamepadsSpy).toHaveBeenCalledTimes(2);

    input.rumble({ durationMs: 90, weakMagnitude: 0.5, strongMagnitude: 0.7 });
    expect(getGamepadsSpy).toHaveBeenCalledTimes(3);
    expect(playEffect).toHaveBeenCalledOnce();

    // After gamepad disconnects again, rumble() skips getGamepads() again
    connectedPad = null;
    input.poll();
    expect(getGamepadsSpy).toHaveBeenCalledTimes(4);
    input.rumble({ durationMs: 90, weakMagnitude: 0.5, strongMagnitude: 0.7 });
    expect(getGamepadsSpy).toHaveBeenCalledTimes(4);

    input.dispose();
  });
});
