import { describe, expect, it, vi } from "vitest";
import { DebugRegistry, isDebugEnabled, type GameDebugHandle } from "../src/shared/debug.ts";

describe("DebugRegistry", () => {
  it("tracks active scene, registers/invokes controls with clamping, notifies listeners, and unregisters cleanly", () => {
    const registry = new DebugRegistry();
    const listener = vi.fn();
    const unsubscribe = registry.subscribe(listener);

    let frozen = false;
    let hp = 100;
    const stepSpy = vi.fn();

    const handle: GameDebugHandle = {
      gameId: "test-game",
      title: "Test Game",
      getState: () => ({ frozen, hp }),
      controls: [
        {
          kind: "toggle",
          id: "freeze",
          label: "Freeze",
          get: () => frozen,
          set: (v) => {
            frozen = v;
          },
        },
        {
          kind: "number",
          id: "hp",
          label: "HP",
          min: 0,
          max: 100,
          get: () => hp,
          set: (v) => {
            hp = v;
          },
        },
        {
          kind: "action",
          id: "step",
          label: "Step",
          run: stepSpy,
        },
      ],
    };

    expect(registry.getScene()).toBeNull();
    registry.setScene("splash");
    expect(registry.getScene()).toBe("splash");
    expect(listener).toHaveBeenCalledTimes(1);
    // Setting the same scene again is a no-op
    registry.setScene("splash");
    expect(listener).toHaveBeenCalledTimes(1);

    expect(registry.getActive()).toBeNull();
    expect(registry.invoke("freeze", true)).toBe(false);

    registry.register(handle);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(registry.getActive()?.gameId).toBe("test-game");

    // Toggle explicit & implicit flip
    expect(registry.invoke("freeze", true)).toBe(true);
    expect(frozen).toBe(true);
    expect(registry.invoke("freeze")).toBe(true);
    expect(frozen).toBe(false);

    // Number clamping & NaN rejection
    expect(registry.invoke("hp", 250)).toBe(true);
    expect(hp).toBe(100);
    expect(registry.invoke("hp", -10)).toBe(true);
    expect(hp).toBe(0);
    expect(registry.invoke("hp", Number.NaN)).toBe(false);

    // Action
    expect(registry.invoke("step")).toBe(true);
    expect(stepSpy).toHaveBeenCalledOnce();

    // Unknown control
    expect(registry.invoke("doesNotExist")).toBe(false);

    // Unregister mismatched id does nothing
    registry.unregister("other-game");
    expect(registry.getActive()).not.toBeNull();

    // Unregister active id clears handle
    registry.unregister("test-game");
    expect(registry.getActive()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(3);

    unsubscribe();
    registry.register(handle);
    expect(listener).toHaveBeenCalledTimes(3);
  });
});

describe("isDebugEnabled", () => {
  it("enables debug in DEV, when VITE_ENABLE_DEBUG=true, or via ?debug=1 query param", () => {
    expect(isDebugEnabled({ DEV: true }, "")).toBe(true);
    expect(isDebugEnabled({ DEV: false, VITE_ENABLE_DEBUG: "true" }, "")).toBe(true);
    expect(isDebugEnabled({ DEV: false }, "?debug=1")).toBe(true);
    expect(isDebugEnabled({ DEV: false }, "?debug=0")).toBe(false);
    expect(isDebugEnabled({ DEV: false }, "")).toBe(false);
  });
});
