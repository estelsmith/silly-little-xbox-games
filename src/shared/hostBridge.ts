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

const DEFAULT_GAMEPAD_BUTTON_COUNT = 16;
const DEFAULT_GAMEPAD_AXIS_COUNT = 4;
const COMPACT_TUPLE_LENGTH = 7;

function parseCompactGamepadTuple(value: unknown): GamepadLike | null {
  if (!Array.isArray(value) || value.length < COMPACT_TUPLE_LENGTH) {
    return null;
  }
  const mask: unknown = value[0];
  const lx: unknown = value[1];
  const ly: unknown = value[2];
  const rx: unknown = value[3];
  const ry: unknown = value[4];
  const lt: unknown = value[5];
  const rt: unknown = value[6];
  if (
    typeof mask !== "number" ||
    !Number.isFinite(mask) ||
    typeof lx !== "number" ||
    !Number.isFinite(lx) ||
    typeof ly !== "number" ||
    !Number.isFinite(ly) ||
    typeof rx !== "number" ||
    !Number.isFinite(rx) ||
    typeof ry !== "number" ||
    !Number.isFinite(ry) ||
    typeof lt !== "number" ||
    !Number.isFinite(lt) ||
    typeof rt !== "number" ||
    !Number.isFinite(rt)
  ) {
    return null;
  }

  const bitmask = mask | 0;
  const buttons: { readonly pressed: boolean; readonly value?: number }[] = [];
  for (let i = 0; i < DEFAULT_GAMEPAD_BUTTON_COUNT; i += 1) {
    const pressed = (bitmask & (1 << i)) !== 0;
    if (i === 6) {
      buttons.push({ pressed, value: lt });
    } else if (i === 7) {
      buttons.push({ pressed, value: rt });
    } else {
      buttons.push({ pressed });
    }
  }

  return {
    connected: true,
    mapping: "standard",
    buttons,
    axes: [lx, ly, rx, ry],
  };
}

function createDisconnectedGamepadLike(): GamepadLike {
  return {
    connected: false,
    mapping: "standard",
    buttons: Array.from({ length: DEFAULT_GAMEPAD_BUTTON_COUNT }, () => ({ pressed: false })),
    axes: [0, 0, 0, 0],
  };
}

function parseGamepadLike(value: unknown): GamepadLike | null {
  if (value === null) {
    return createDisconnectedGamepadLike();
  }
  if (Array.isArray(value)) {
    return parseCompactGamepadTuple(value);
  }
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

interface MutableGamepadButton {
  pressed: boolean;
  value?: number;
}

export interface MutableGamepadSlot {
  connected: boolean;
  mapping: string;
  readonly buttons: MutableGamepadButton[];
  readonly axes: number[];
}

export function resetMutableGamepadSlot(slot: MutableGamepadSlot, disconnected = true): void {
  if (disconnected) {
    slot.connected = false;
  }
  slot.mapping = "standard";
  for (const button of slot.buttons) {
    button.pressed = false;
    button.value = undefined;
  }
  for (let i = 0; i < slot.axes.length; i += 1) {
    slot.axes[i] = 0;
  }
}

export function createMutableGamepadPool(slotCount: number): readonly MutableGamepadSlot[] {
  return Array.from({ length: slotCount }, () => ({
    connected: false,
    mapping: "standard",
    buttons: Array.from({ length: DEFAULT_GAMEPAD_BUTTON_COUNT }, () => ({
      pressed: false,
      value: undefined,
    })),
    axes: Array.from({ length: DEFAULT_GAMEPAD_AXIS_COUNT }, () => 0),
  }));
}

function writeCompactTupleIntoSlot(value: readonly unknown[], slot: MutableGamepadSlot): boolean {
  if (value.length < COMPACT_TUPLE_LENGTH) {
    return false;
  }
  const mask: unknown = value[0];
  const lx: unknown = value[1];
  const ly: unknown = value[2];
  const rx: unknown = value[3];
  const ry: unknown = value[4];
  const lt: unknown = value[5];
  const rt: unknown = value[6];
  if (
    typeof mask !== "number" ||
    !Number.isFinite(mask) ||
    typeof lx !== "number" ||
    !Number.isFinite(lx) ||
    typeof ly !== "number" ||
    !Number.isFinite(ly) ||
    typeof rx !== "number" ||
    !Number.isFinite(rx) ||
    typeof ry !== "number" ||
    !Number.isFinite(ry) ||
    typeof lt !== "number" ||
    !Number.isFinite(lt) ||
    typeof rt !== "number" ||
    !Number.isFinite(rt)
  ) {
    return false;
  }

  slot.connected = true;
  slot.mapping = "standard";
  const bitmask = mask | 0;
  const targetButtons = slot.buttons;
  for (let i = 0; i < DEFAULT_GAMEPAD_BUTTON_COUNT; i += 1) {
    const pressed = (bitmask & (1 << i)) !== 0;
    const numericVal = i === 6 ? lt : i === 7 ? rt : undefined;
    const existing = targetButtons[i];
    if (existing) {
      existing.pressed = pressed;
      existing.value = numericVal;
    } else {
      targetButtons.push({ pressed, value: numericVal });
    }
  }
  for (let i = DEFAULT_GAMEPAD_BUTTON_COUNT; i < targetButtons.length; i += 1) {
    const existing = targetButtons[i];
    if (existing) {
      existing.pressed = false;
      existing.value = undefined;
    }
  }

  const targetAxes = slot.axes;
  const tupleAxes = [lx, ly, rx, ry];
  for (let i = 0; i < DEFAULT_GAMEPAD_AXIS_COUNT; i += 1) {
    const axis = tupleAxes[i] ?? 0;
    if (i < targetAxes.length) {
      targetAxes[i] = axis;
    } else {
      targetAxes.push(axis);
    }
  }
  for (let i = DEFAULT_GAMEPAD_AXIS_COUNT; i < targetAxes.length; i += 1) {
    targetAxes[i] = 0;
  }

  return true;
}

function writeGamepadLikeIntoSlot(value: unknown, slot: MutableGamepadSlot): boolean {
  if (value === null) {
    resetMutableGamepadSlot(slot, true);
    return true;
  }
  if (Array.isArray(value)) {
    return writeCompactTupleIntoSlot(value, slot);
  }
  if (!isRecord(value)) {
    return false;
  }
  const connected = value["connected"];
  const rawButtons = value["buttons"];
  const rawAxes = value["axes"];
  if (typeof connected !== "boolean" || !Array.isArray(rawButtons) || !Array.isArray(rawAxes)) {
    return false;
  }

  // Validate buttons and axes before mutating the slot so malformed entries leave slots intact.
  for (let i = 0; i < rawButtons.length; i += 1) {
    const item: unknown = rawButtons[i];
    if (!isRecord(item) || typeof item["pressed"] !== "boolean") {
      return false;
    }
  }
  for (let i = 0; i < rawAxes.length; i += 1) {
    const axis: unknown = rawAxes[i];
    if (typeof axis !== "number" || !Number.isFinite(axis)) {
      return false;
    }
  }

  slot.connected = connected;
  slot.mapping = typeof value["mapping"] === "string" ? value["mapping"] : "standard";

  const targetButtons = slot.buttons;
  for (let i = 0; i < rawButtons.length; i += 1) {
    const item = rawButtons[i] as Record<string, unknown>;
    const pressed = item["pressed"] as boolean;
    const rawVal = item["value"];
    const numericVal = typeof rawVal === "number" && Number.isFinite(rawVal) ? rawVal : undefined;
    const existing = targetButtons[i];
    if (existing) {
      existing.pressed = pressed;
      existing.value = numericVal;
    } else {
      targetButtons.push({ pressed, value: numericVal });
    }
  }
  for (let i = rawButtons.length; i < targetButtons.length; i += 1) {
    const existing = targetButtons[i];
    if (existing) {
      existing.pressed = false;
      existing.value = undefined;
    }
  }

  const targetAxes = slot.axes;
  for (let i = 0; i < rawAxes.length; i += 1) {
    const axis = rawAxes[i] as number;
    if (i < targetAxes.length) {
      targetAxes[i] = axis;
    } else {
      targetAxes.push(axis);
    }
  }
  for (let i = rawAxes.length; i < targetAxes.length; i += 1) {
    targetAxes[i] = 0;
  }

  return true;
}

export function parseNativeGamepadMessageInto(
  data: unknown,
  targetSlots: readonly MutableGamepadSlot[],
): number {
  let payload: unknown = data;
  if (typeof payload === "string") {
    try {
      payload = JSON.parse(payload) as unknown;
    } catch {
      return -1;
    }
  }

  if (!isRecord(payload) || payload["type"] !== "gamepad-state") {
    return -1;
  }

  const rawGamepads = payload["gamepads"];
  if (!Array.isArray(rawGamepads)) {
    return -1;
  }

  let writtenCount = 0;
  for (let i = 0; i < rawGamepads.length && writtenCount < targetSlots.length; i += 1) {
    const slot = targetSlots[writtenCount];
    if (!slot) {
      break;
    }
    if (writeGamepadLikeIntoSlot(rawGamepads[i], slot)) {
      writtenCount += 1;
    }
  }

  for (let i = writtenCount; i < targetSlots.length; i += 1) {
    const slot = targetSlots[i];
    if (slot) {
      resetMutableGamepadSlot(slot, true);
    }
  }

  return writtenCount;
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

export interface NormalizedRumbleOptions {
  readonly durationMs: number;
  readonly weakMagnitude: number;
  readonly strongMagnitude: number;
  readonly gamepadIndex?: number;
}

export function normalizeRumbleOptions(options: RumbleOptions): NormalizedRumbleOptions | null {
  const rawDuration = options.durationMs;
  if (!Number.isFinite(rawDuration)) {
    return null;
  }
  const rawWeak = options.weakMagnitude ?? 0.35;
  const rawStrong = options.strongMagnitude ?? 0.25;
  if (!Number.isFinite(rawWeak) || !Number.isFinite(rawStrong)) {
    return null;
  }
  if (
    options.gamepadIndex !== undefined &&
    (!Number.isInteger(options.gamepadIndex) || options.gamepadIndex < 0)
  ) {
    return null;
  }

  const durationMs = Math.max(0, Math.min(1000, rawDuration));
  const weakMagnitude = Math.max(0, Math.min(1, rawWeak));
  const strongMagnitude = Math.max(0, Math.min(1, rawStrong));
  if (durationMs <= 0 || (weakMagnitude <= 0 && strongMagnitude <= 0)) {
    return null;
  }

  return options.gamepadIndex !== undefined
    ? {
        durationMs,
        weakMagnitude,
        strongMagnitude,
        gamepadIndex: options.gamepadIndex,
      }
    : {
        durationMs,
        weakMagnitude,
        strongMagnitude,
      };
}

export function postHostRumble(host: WebView2Host, options: RumbleOptions): void {
  const normalized = normalizeRumbleOptions(options);
  if (!normalized) {
    return;
  }

  const message: HostRumbleMessage =
    normalized.gamepadIndex !== undefined
      ? {
          type: "rumble",
          durationMs: normalized.durationMs,
          weakMagnitude: normalized.weakMagnitude,
          strongMagnitude: normalized.strongMagnitude,
          gamepadIndex: normalized.gamepadIndex,
        }
      : {
          type: "rumble",
          durationMs: normalized.durationMs,
          weakMagnitude: normalized.weakMagnitude,
          strongMagnitude: normalized.strongMagnitude,
        };
  try {
    host.postMessage(message);
  } catch {
    // Ignore bridge errors if host is tearing down
  }
}
