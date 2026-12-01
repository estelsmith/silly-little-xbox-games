import { describe, expect, it } from "vitest";
import {
  applyDeadzone,
  computeJustPressed,
  createEmptyActionMap,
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

  it("maps KeyB to cancel without pause, and MouseLeft/MouseRight to fire/grenade", () => {
    const result = mapKeysToInput(new Set(["KeyB", "MouseLeft", "MouseRight"]));
    expect(result.actions.cancel).toBe(true);
    expect(result.actions.pause).toBe(false);
    expect(result.actions.fire).toBe(true);
    expect(result.actions.grenade).toBe(true);
  });
});

describe("mapGamepadToInput", () => {
  it("maps standard Xbox buttons and D-pad", () => {
    const pad = makeGamepad({ pressedButtons: [0, 9, 15] });
    const result = mapGamepadToInput(pad);

    expect(result.actions.confirm).toBe(true);
    expect(result.actions.actionPrimary).toBe(true);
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

  it("maps right stick aim and left/right triggers for twin-stick shooting", () => {
    const pad = makeGamepad({ pressedButtons: [6, 7], axes: [0, 0, 0.8, -0.6] });
    const result = mapGamepadToInput(pad, 0.2);

    expect(result.actions.grenade).toBe(true);
    expect(result.actions.fire).toBe(true);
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
    expect(result.actions.grenade).toBe(false);
    expect(result.actions.fire).toBe(true);
  });
});
