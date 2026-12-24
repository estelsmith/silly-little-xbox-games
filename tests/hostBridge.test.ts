import { describe, expect, it, vi } from "vitest";
import {
  createMutableGamepadPool,
  getWebView2Host,
  isXboxHostApp,
  normalizeRumbleOptions,
  parseHostInfoMessage,
  parseNativeGamepadMessage,
  parseNativeGamepadMessageInto,
  postHostReady,
  postHostRumble,
  type WebView2Host,
} from "../src/shared/hostBridge.ts";

function makeHost(): { host: WebView2Host; postMessage: ReturnType<typeof vi.fn> } {
  const postMessage = vi.fn();
  return {
    postMessage,
    host: {
      postMessage,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    },
  };
}

describe("getWebView2Host & isXboxHostApp", () => {
  it("returns null when chrome.webview is unavailable or incomplete", () => {
    expect(getWebView2Host(undefined)).toBeNull();
    expect(getWebView2Host({})).toBeNull();
    expect(getWebView2Host({ chrome: {} })).toBeNull();
    expect(getWebView2Host({ chrome: { webview: { postMessage: vi.fn() } } })).toBeNull();
    expect(isXboxHostApp({})).toBe(false);
  });

  it("detects a valid WebView2 host bridge", () => {
    const { host } = makeHost();
    const mockWin = { chrome: { webview: host } };
    expect(getWebView2Host(mockWin)).toBe(host);
    expect(isXboxHostApp(mockWin)).toBe(true);
  });
});

describe("parseNativeGamepadMessage", () => {
  it("parses object and JSON-string gamepad-state messages", () => {
    const payload = {
      type: "gamepad-state",
      gamepads: [
        {
          connected: true,
          mapping: "standard",
          axes: [0.5, -0.75, 0, 1],
          buttons: [{ pressed: true }, { pressed: false, value: 0.6 }],
        },
      ],
    };

    const fromObj = parseNativeGamepadMessage(payload);
    expect(fromObj).toHaveLength(1);
    expect(fromObj?.[0]?.connected).toBe(true);
    expect(fromObj?.[0]?.axes).toEqual([0.5, -0.75, 0, 1]);
    expect(fromObj?.[0]?.buttons[1]).toEqual({ pressed: false, value: 0.6 });

    const fromJson = parseNativeGamepadMessage(JSON.stringify(payload));
    expect(fromJson).toEqual(fromObj);
  });

  it("rejects malformed or unrelated messages cleanly", () => {
    expect(parseNativeGamepadMessage(null)).toBeNull();
    expect(parseNativeGamepadMessage("{invalid json")).toBeNull();
    expect(parseNativeGamepadMessage({ type: "other", gamepads: [] })).toBeNull();
    expect(parseNativeGamepadMessage({ type: "gamepad-state", gamepads: "nope" })).toBeNull();

    // Filters out invalid pad entries while returning valid array
    const mixed = parseNativeGamepadMessage({
      type: "gamepad-state",
      gamepads: [
        { connected: true, axes: [Number.NaN], buttons: [] },
        { connected: true, axes: [0, 0, 0, 0], buttons: [{ pressed: true }] },
      ],
    });
    expect(mixed).toHaveLength(1);
    expect(mixed?.[0]?.buttons[0]?.pressed).toBe(true);
  });

  it("parses gamepad-state messages in place without reallocating slots, buttons, or axes", () => {
    const pool = createMutableGamepadPool(4);
    const slot0 = pool[0];
    const slot1 = pool[1];
    const buttons0Ref = slot0?.buttons;
    const button0Ref = slot0?.buttons[0];
    const axes0Ref = slot0?.axes;

    const count1 = parseNativeGamepadMessageInto(
      {
        type: "gamepad-state",
        gamepads: [
          {
            connected: true,
            mapping: "standard",
            axes: [0.5, -0.75, 0, 1],
            buttons: [{ pressed: true }, { pressed: false, value: 0.6 }],
          },
          {
            connected: true,
            mapping: "standard",
            axes: [-0.25, 0.25, 0, 0],
            buttons: [{ pressed: false }],
          },
        ],
      },
      pool,
    );

    expect(count1).toBe(2);
    expect(slot0?.buttons).toBe(buttons0Ref);
    expect(slot0?.buttons[0]).toBe(button0Ref);
    expect(slot0?.axes).toBe(axes0Ref);
    expect(slot0?.connected).toBe(true);
    expect(slot0?.axes).toEqual([0.5, -0.75, 0, 1]);
    expect(slot0?.buttons[0]).toEqual({ pressed: true, value: undefined });
    expect(slot0?.buttons[1]).toEqual({ pressed: false, value: 0.6 });
    expect(slot1?.connected).toBe(true);

    // Unrelated or malformed messages return -1 and leave existing slots untouched
    expect(parseNativeGamepadMessageInto("{bad", pool)).toBe(-1);
    expect(parseNativeGamepadMessageInto({ type: "host-info" }, pool)).toBe(-1);
    expect(slot0?.connected).toBe(true);
    expect(slot0?.buttons[0]?.pressed).toBe(true);

    // Second update with fewer pads/buttons/axes resets trailing state and disconnects slot1
    const count2 = parseNativeGamepadMessageInto(
      JSON.stringify({
        type: "gamepad-state",
        gamepads: [
          { connected: true, axes: [Number.NaN], buttons: [] },
          { connected: true, axes: [0.2], buttons: [{ pressed: false }] },
        ],
      }),
      pool,
    );
    expect(count2).toBe(1);
    expect(slot0?.buttons).toBe(buttons0Ref);
    expect(slot0?.axes).toBe(axes0Ref);
    expect(slot0?.buttons[0]?.pressed).toBe(false);
    expect(slot0?.buttons[1]).toEqual({ pressed: false, value: undefined });
    expect(slot0?.axes).toEqual([0.2, 0, 0, 0]);
    expect(slot1?.connected).toBe(false);

    // Empty gamepad list clears all slots
    expect(parseNativeGamepadMessageInto({ type: "gamepad-state", gamepads: [] }, pool)).toBe(0);
    expect(slot0?.connected).toBe(false);
  });

  it("parses compact tuple gamepad messages and preserves fixed-slot null holes", () => {
    const pool = createMutableGamepadPool(4);
    const slot0 = pool[0];
    const slot1 = pool[1];
    const buttons1Ref = slot1?.buttons;
    const axes1Ref = slot1?.axes;

    // Bit 0 (A) + Bit 7 (RT) + Bit 15 (DPadRight)
    const buttonMask = (1 << 0) | (1 << 7) | (1 << 15);
    const compactPayload = {
      type: "gamepad-state",
      gamepads: [null, [buttonMask, 0.45, -0.8, 0.25, -0.5, 0.1, 0.85]],
    };

    const count = parseNativeGamepadMessageInto(compactPayload, pool);
    expect(count).toBe(2);
    expect(slot0?.connected).toBe(false);
    expect(slot1?.connected).toBe(true);
    expect(slot1?.buttons).toBe(buttons1Ref);
    expect(slot1?.axes).toBe(axes1Ref);
    expect(slot1?.axes).toEqual([0.45, -0.8, 0.25, -0.5]);
    expect(slot1?.buttons[0]?.pressed).toBe(true);
    expect(slot1?.buttons[1]?.pressed).toBe(false);
    expect(slot1?.buttons[6]).toEqual({ pressed: false, value: 0.1 });
    expect(slot1?.buttons[7]).toEqual({ pressed: true, value: 0.85 });
    expect(slot1?.buttons[15]?.pressed).toBe(true);

    const parsed = parseNativeGamepadMessage(compactPayload);
    expect(parsed).toHaveLength(2);
    expect(parsed?.[0]?.connected).toBe(false);
    expect(parsed?.[1]?.connected).toBe(true);
    expect(parsed?.[1]?.axes).toEqual([0.45, -0.8, 0.25, -0.5]);
    expect(parsed?.[1]?.buttons[7]).toEqual({ pressed: true, value: 0.85 });
  });
});

describe("postHostReady & postHostRumble", () => {
  it("posts host-ready and clamped rumble messages", () => {
    const { host, postMessage } = makeHost();
    postHostReady(host);
    expect(postMessage).toHaveBeenCalledWith({ type: "host-ready" });

    postHostRumble(host, { durationMs: 2500, weakMagnitude: 1.5, strongMagnitude: -0.2 });
    expect(postMessage).toHaveBeenCalledWith({
      type: "rumble",
      durationMs: 1000,
      weakMagnitude: 1,
      strongMagnitude: 0,
    });

    postHostRumble(host, {
      durationMs: 150,
      weakMagnitude: 0.5,
      strongMagnitude: 0.8,
      gamepadIndex: 1,
    });
    expect(postMessage).toHaveBeenLastCalledWith({
      type: "rumble",
      durationMs: 150,
      weakMagnitude: 0.5,
      strongMagnitude: 0.8,
      gamepadIndex: 1,
    });
  });

  it("ignores zero-duration, zero-magnitude, or non-finite rumble and swallows bridge exceptions", () => {
    const { host, postMessage } = makeHost();
    postHostRumble(host, { durationMs: 0, weakMagnitude: 0.5, strongMagnitude: 0.5 });
    postHostRumble(host, { durationMs: 120, weakMagnitude: 0, strongMagnitude: 0 });
    postHostRumble(host, { durationMs: Number.NaN, weakMagnitude: 0.5, strongMagnitude: 0.5 });
    postHostRumble(host, { durationMs: Number.POSITIVE_INFINITY, weakMagnitude: 0.5 });
    postHostRumble(host, { durationMs: 120, weakMagnitude: Number.NaN });
    postHostRumble(host, { durationMs: 120, strongMagnitude: Number.NEGATIVE_INFINITY });
    postHostRumble(host, { durationMs: 120, weakMagnitude: 0.5, gamepadIndex: -1 });
    postHostRumble(host, { durationMs: 120, weakMagnitude: 0.5, gamepadIndex: Number.NaN });
    expect(postMessage).not.toHaveBeenCalled();

    expect(normalizeRumbleOptions({ durationMs: Number.NaN })).toBeNull();
    expect(
      normalizeRumbleOptions({ durationMs: 150, weakMagnitude: 0.4, strongMagnitude: 0.6 }),
    ).toEqual({
      durationMs: 150,
      weakMagnitude: 0.4,
      strongMagnitude: 0.6,
    });

    const throwingHost: WebView2Host = {
      postMessage: vi.fn(() => {
        throw new Error("Host closed");
      }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    expect(() => {
      postHostReady(throwingHost);
      postHostRumble(throwingHost, { durationMs: 100, weakMagnitude: 0.5 });
    }).not.toThrow();
  });
});

describe("parseHostInfoMessage", () => {
  it("parses object and JSON-string host-info messages and rejects malformed ones", () => {
    const payload = {
      type: "host-info",
      version: "1.0.2",
      gitHash: "a1b2c3d",
      buildTimeUtc: "2026-12-06T16:33:00Z",
    };

    expect(parseHostInfoMessage(payload)).toEqual({
      version: "1.0.2",
      gitHash: "a1b2c3d",
      buildTimeUtc: "2026-12-06T16:33:00Z",
    });
    expect(parseHostInfoMessage(JSON.stringify(payload))).toEqual({
      version: "1.0.2",
      gitHash: "a1b2c3d",
      buildTimeUtc: "2026-12-06T16:33:00Z",
    });

    expect(parseHostInfoMessage(null)).toBeNull();
    expect(parseHostInfoMessage("{bad")).toBeNull();
    expect(parseHostInfoMessage({ type: "other", version: "1.0.0" })).toBeNull();
    expect(parseHostInfoMessage({ type: "host-info", version: "   " })).toBeNull();
  });
});
