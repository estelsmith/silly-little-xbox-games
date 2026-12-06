import type { GamepadLike, RumbleOptions } from "./input.ts";

export interface WebView2MessageEvent {
  readonly data: unknown;
}

export interface WebView2Host {
  postMessage(message: unknown): void;
  addEventListener(type: "message", listener: (event: WebView2MessageEvent) => void): void;
  removeEventListener(type: "message", listener: (event: WebView2MessageEvent) => void): void;
}

export interface HostBuildInfo {
  readonly version?: string;
  readonly gitHash?: string;
  readonly buildTimeUtc?: string;
}

interface HostReadyMessage {
  readonly type: "host-ready";
}

interface HostRumbleMessage {
  readonly type: "rumble";
  readonly durationMs: number;
  readonly weakMagnitude: number;
  readonly strongMagnitude: number;
  readonly gamepadIndex?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function getWebView2Host(
  win: unknown = typeof window !== "undefined" ? window : undefined,
): WebView2Host | null {
  if (!isRecord(win)) {
    return null;
  }
  const chrome = win["chrome"];
  if (!isRecord(chrome)) {
    return null;
  }
  const webview = chrome["webview"];
  if (!isRecord(webview)) {
    return null;
  }
  if (
    typeof webview["postMessage"] !== "function" ||
    typeof webview["addEventListener"] !== "function" ||
    typeof webview["removeEventListener"] !== "function"
  ) {
    return null;
  }
  return webview as unknown as WebView2Host;
}

export function isXboxHostApp(win?: unknown): boolean {
  return getWebView2Host(win) !== null;
}

function parseButton(
  value: unknown,
): { readonly pressed: boolean; readonly value?: number } | null {
  if (!isRecord(value) || typeof value["pressed"] !== "boolean") {
    return null;
  }
  const numericValue = value["value"];
  if (typeof numericValue === "number" && Number.isFinite(numericValue)) {
    return { pressed: value["pressed"], value: numericValue };
  }
  return { pressed: value["pressed"] };
}

function parseGamepadLike(value: unknown): GamepadLike | null {
  if (!isRecord(value)) {
    return null;
  }
  const connected = value["connected"];
  const rawButtons = value["buttons"];
  const rawAxes = value["axes"];
  if (typeof connected !== "boolean" || !Array.isArray(rawButtons) || !Array.isArray(rawAxes)) {
    return null;
  }

  const buttons: { readonly pressed: boolean; readonly value?: number }[] = [];
  for (const item of rawButtons) {
    const parsed = parseButton(item);
    if (!parsed) {
      return null;
    }
    buttons.push(parsed);
  }

  const axes: number[] = [];
  for (const axis of rawAxes) {
    if (typeof axis !== "number" || !Number.isFinite(axis)) {
      return null;
    }
    axes.push(axis);
  }

  const mapping = typeof value["mapping"] === "string" ? value["mapping"] : "standard";
  return {
    connected,
    mapping,
    buttons,
    axes,
  };
}

export function parseNativeGamepadMessage(data: unknown): readonly GamepadLike[] | null {
  let payload: unknown = data;
  if (typeof payload === "string") {
    try {
      payload = JSON.parse(payload) as unknown;
    } catch {
      return null;
    }
  }

  if (!isRecord(payload) || payload["type"] !== "gamepad-state") {
    return null;
  }

  const rawGamepads = payload["gamepads"];
  if (!Array.isArray(rawGamepads)) {
    return null;
  }

  const parsedPads: GamepadLike[] = [];
  for (const item of rawGamepads) {
    const parsed = parseGamepadLike(item);
    if (parsed) {
      parsedPads.push(parsed);
    }
  }
  return parsedPads;
}

export function parseHostInfoMessage(data: unknown): HostBuildInfo | null {
  let payload: unknown = data;
  if (typeof payload === "string") {
    try {
      payload = JSON.parse(payload) as unknown;
    } catch {
      return null;
    }
  }

  if (!isRecord(payload) || payload["type"] !== "host-info") {
    return null;
  }

  const version =
    typeof payload["version"] === "string" && payload["version"].trim().length > 0
      ? payload["version"].trim()
      : undefined;
  const gitHash =
    typeof payload["gitHash"] === "string" && payload["gitHash"].trim().length > 0
      ? payload["gitHash"].trim()
      : undefined;
  const buildTimeUtc =
    typeof payload["buildTimeUtc"] === "string" && payload["buildTimeUtc"].trim().length > 0
      ? payload["buildTimeUtc"].trim()
      : undefined;

  if (!version && !gitHash && !buildTimeUtc) {
    return null;
  }

  return { version, gitHash, buildTimeUtc };
}

export function postHostReady(host: WebView2Host): void {
  const message: HostReadyMessage = { type: "host-ready" };
  try {
    host.postMessage(message);
  } catch {
    // Ignore bridge errors if host is tearing down
  }
}

export function postHostRumble(host: WebView2Host, options: RumbleOptions): void {
  const durationMs = Math.max(0, Math.min(1000, options.durationMs));
  const weakMagnitude = Math.max(0, Math.min(1, options.weakMagnitude ?? 0.35));
  const strongMagnitude = Math.max(0, Math.min(1, options.strongMagnitude ?? 0.25));
  if (durationMs <= 0 || (weakMagnitude <= 0 && strongMagnitude <= 0)) {
    return;
  }

  const message: HostRumbleMessage =
    options.gamepadIndex !== undefined
      ? {
          type: "rumble",
          durationMs,
          weakMagnitude,
          strongMagnitude,
          gamepadIndex: options.gamepadIndex,
        }
      : {
          type: "rumble",
          durationMs,
          weakMagnitude,
          strongMagnitude,
        };
  try {
    host.postMessage(message);
  } catch {
    // Ignore bridge errors if host is tearing down
  }
}
