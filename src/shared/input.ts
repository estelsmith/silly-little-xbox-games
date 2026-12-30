import {
  createMutableGamepadPool,
  getWebView2Host,
  normalizeRumbleOptions,
  parseNativeGamepadMessageInto,
  postHostRumble,
  resetMutableGamepadSlot,
  type MutableGamepadSlot,
  type WebView2Host,
  type WebView2MessageEvent,
} from "./hostBridge.ts";

export type InputAction =
  | "up"
  | "down"
  | "left"
  | "right"
  | "dpadUp"
  | "dpadDown"
  | "dpadLeft"
  | "dpadRight"
  | "confirm"
  | "cancel"
  | "pause"
  | "actionPrimary"
  | "actionSecondary"
  | "actionTertiary"
  | "bumperLeft"
  | "bumperRight"
  | "triggerRight"
  | "triggerLeft"
  | "stickLeft";

const ALL_INPUT_ACTIONS: readonly InputAction[] = [
  "up",
  "down",
  "left",
  "right",
  "dpadUp",
  "dpadDown",
  "dpadLeft",
  "dpadRight",
  "confirm",
  "cancel",
  "pause",
  "actionPrimary",
  "actionSecondary",
  "actionTertiary",
  "bumperLeft",
  "bumperRight",
  "triggerRight",
  "triggerLeft",
  "stickLeft",
];

export type ActionMap = Record<InputAction, boolean>;

export interface InputSnapshot {
  readonly held: Readonly<ActionMap>;
  readonly justPressed: Readonly<ActionMap>;
  readonly moveX: number;
  readonly moveY: number;
  readonly aimX: number;
  readonly aimY: number;
  readonly gamepadConnected: boolean;
}

export interface GamepadLike {
  readonly connected: boolean;
  readonly mapping: string;
  readonly buttons: readonly { readonly pressed: boolean; readonly value?: number }[];
  readonly axes: readonly number[];
}

export const DEFAULT_DEADZONE = 0.2;
const STICK_DIGITAL_THRESHOLD = 0.5;
const TRIGGER_THRESHOLD = 0.35;

export function createEmptyActionMap(): ActionMap {
  return {
    up: false,
    down: false,
    left: false,
    right: false,
    dpadUp: false,
    dpadDown: false,
    dpadLeft: false,
    dpadRight: false,
    confirm: false,
    cancel: false,
    pause: false,
    actionPrimary: false,
    actionSecondary: false,
    actionTertiary: false,
    bumperLeft: false,
    bumperRight: false,
    triggerRight: false,
    triggerLeft: false,
    stickLeft: false,
  };
}

export function applyDeadzone(value: number, deadzone = DEFAULT_DEADZONE): number {
  if (Math.abs(value) < deadzone) {
    return 0;
  }
  const sign = Math.sign(value);
  const scaled = (Math.abs(value) - deadzone) / (1 - deadzone);
  return Math.max(-1, Math.min(1, sign * scaled));
}

export function applyRadialDeadzone(
  x: number,
  y: number,
  deadzone = DEFAULT_DEADZONE,
): { readonly x: number; readonly y: number } {
  const mag = Math.hypot(x, y);
  if (mag < deadzone || mag === 0) {
    return { x: 0, y: 0 };
  }
  const scaledMag = Math.min(1, (mag - deadzone) / (1 - deadzone));
  const scale = scaledMag / mag;
  return {
    x: x * scale,
    y: y * scale,
  };
}

function writeJustPressed(
  previous: Readonly<ActionMap>,
  current: Readonly<ActionMap>,
  out: ActionMap,
): ActionMap {
  for (const action of ALL_INPUT_ACTIONS) {
    out[action] = current[action] && !previous[action];
  }
  return out;
}

export function computeJustPressed(
  previous: Readonly<ActionMap>,
  current: Readonly<ActionMap>,
): ActionMap {
  return writeJustPressed(previous, current, createEmptyActionMap());
}

interface KeyAxes {
  moveX: number;
  moveY: number;
}

function writeKeysToInput(
  pressedKeys: ReadonlySet<string>,
  actions: ActionMap,
  outAxes: KeyAxes,
  mouseRightAsTriggerLeft = true,
): void {
  const up = pressedKeys.has("ArrowUp") || pressedKeys.has("KeyW");
  const down = pressedKeys.has("ArrowDown") || pressedKeys.has("KeyS");
  const left = pressedKeys.has("ArrowLeft") || pressedKeys.has("KeyA");
  const right = pressedKeys.has("ArrowRight") || pressedKeys.has("KeyD");

  actions.up = up;
  actions.down = down;
  actions.left = left;
  actions.right = right;
  actions.dpadUp = pressedKeys.has("Digit1");
  actions.dpadRight = pressedKeys.has("Digit2");
  actions.dpadDown = pressedKeys.has("Digit3");
  actions.dpadLeft = pressedKeys.has("Digit4") || pressedKeys.has("KeyG");

  const confirm = pressedKeys.has("Enter") || pressedKeys.has("Space");
  actions.confirm = confirm;
  actions.actionPrimary = confirm;

  const cancel =
    pressedKeys.has("Backspace") || pressedKeys.has("Escape") || pressedKeys.has("KeyB");
  actions.cancel = cancel;
  actions.actionSecondary = pressedKeys.has("KeyR") || pressedKeys.has("KeyX");
  actions.actionTertiary = pressedKeys.has("KeyQ");
  const shift = pressedKeys.has("ShiftLeft") || pressedKeys.has("ShiftRight");
  actions.bumperLeft = shift;
  actions.stickLeft = shift;
  actions.bumperRight = pressedKeys.has("KeyF");
  actions.pause = pressedKeys.has("Escape");
  actions.triggerRight = pressedKeys.has("MouseLeft");
  actions.triggerLeft =
    (mouseRightAsTriggerLeft && pressedKeys.has("MouseRight")) || pressedKeys.has("KeyE");

  outAxes.moveX = (right ? 1 : 0) - (left ? 1 : 0);
  outAxes.moveY = (down ? 1 : 0) - (up ? 1 : 0);
}

export function mapKeysToInput(pressedKeys: ReadonlySet<string>): {
  actions: ActionMap;
  moveX: number;
  moveY: number;
} {
  const actions = createEmptyActionMap();
  const axes: KeyAxes = { moveX: 0, moveY: 0 };
  writeKeysToInput(pressedKeys, actions, axes);
  return { actions, moveX: axes.moveX, moveY: axes.moveY };
}

function isButtonPressed(gamepad: GamepadLike, index: number): boolean {
  return gamepad.buttons[index]?.pressed ?? false;
}

function isTriggerPressed(gamepad: GamepadLike, index: number): boolean {
  const button = gamepad.buttons[index];
  if (!button) {
    return false;
  }
  if (button.value !== undefined) {
    return button.value >= TRIGGER_THRESHOLD;
  }
  return button.pressed;
}

function computeGamepadButtonMask(gamepad: GamepadLike): number {
  if (!gamepad.connected || gamepad.mapping !== "standard") {
    return 0;
  }
  let mask = 0;
  for (let i = 0; i < 16; i += 1) {
    const pressed = i === 6 || i === 7 ? isTriggerPressed(gamepad, i) : isButtonPressed(gamepad, i);
    if (pressed) {
      mask |= 1 << i;
    }
  }
  return mask;
}

function applyButtonMaskToActions(mask: number, actions: ActionMap): void {
  if ((mask & (1 << 0)) !== 0) {
    actions.confirm = true;
    actions.actionPrimary = true;
  }
  if ((mask & (1 << 1)) !== 0) {
    actions.cancel = true;
  }
  if ((mask & (1 << 2)) !== 0) {
    actions.actionSecondary = true;
  }
  if ((mask & (1 << 3)) !== 0) {
    actions.actionTertiary = true;
  }
  if ((mask & (1 << 4)) !== 0) {
    actions.bumperLeft = true;
  }
  if ((mask & (1 << 5)) !== 0) {
    actions.bumperRight = true;
  }
  if ((mask & (1 << 6)) !== 0) {
    actions.triggerLeft = true;
  }
  if ((mask & (1 << 7)) !== 0) {
    actions.triggerRight = true;
  }
  if ((mask & ((1 << 8) | (1 << 9))) !== 0) {
    actions.pause = true;
  }
  if ((mask & (1 << 10)) !== 0) {
    actions.stickLeft = true;
  }
  if ((mask & (1 << 12)) !== 0) {
    actions.dpadUp = true;
    actions.up = true;
  }
  if ((mask & (1 << 13)) !== 0) {
    actions.dpadDown = true;
    actions.down = true;
  }
  if ((mask & (1 << 14)) !== 0) {
    actions.dpadLeft = true;
    actions.left = true;
  }
  if ((mask & (1 << 15)) !== 0) {
    actions.dpadRight = true;
    actions.right = true;
  }
}

interface AnalogAxesResult {
  moveX: number;
  moveY: number;
  aimX: number;
  aimY: number;
  hasActivity: boolean;
}

function clearActionMap(actions: ActionMap): void {
  for (const action of ALL_INPUT_ACTIONS) {
    actions[action] = false;
  }
}

function writeGamepadToInput(
  gamepad: GamepadLike,
  deadzone: number,
  actions: ActionMap,
  outAxes: AnalogAxesResult,
): boolean {
  clearActionMap(actions);
  outAxes.moveX = 0;
  outAxes.moveY = 0;
  outAxes.aimX = 0;
  outAxes.aimY = 0;
  outAxes.hasActivity = false;

  if (!gamepad.connected || gamepad.mapping !== "standard") {
    return false;
  }

  const rawX = gamepad.axes[0] ?? 0;
  const rawY = gamepad.axes[1] ?? 0;
  const moveX = applyDeadzone(rawX, deadzone);
  const moveY = applyDeadzone(rawY, deadzone);

  const rawAimX = gamepad.axes[2] ?? 0;
  const rawAimY = gamepad.axes[3] ?? 0;
  const aimMag = Math.hypot(rawAimX, rawAimY);
  let aimX = 0;
  let aimY = 0;
  if (aimMag >= deadzone && aimMag > 0) {
    const scaledMag = Math.min(1, (aimMag - deadzone) / (1 - deadzone));
    const scale = scaledMag / aimMag;
    aimX = rawAimX * scale;
    aimY = rawAimY * scale;
  }

  const buttonA = isButtonPressed(gamepad, 0);
  const buttonB = isButtonPressed(gamepad, 1);
  const buttonX = isButtonPressed(gamepad, 2);
  const buttonY = isButtonPressed(gamepad, 3);
  const leftBumper = isButtonPressed(gamepad, 4);
  const rightBumper = isButtonPressed(gamepad, 5);
  const leftTrigger = isTriggerPressed(gamepad, 6);
  const rightTrigger = isTriggerPressed(gamepad, 7);
  const buttonView = isButtonPressed(gamepad, 8);
  const buttonMenu = isButtonPressed(gamepad, 9);
  const stickLeft = isButtonPressed(gamepad, 10);
  const dpadUp = isButtonPressed(gamepad, 12);
  const dpadDown = isButtonPressed(gamepad, 13);
  const dpadLeft = isButtonPressed(gamepad, 14);
  const dpadRight = isButtonPressed(gamepad, 15);

  actions.up = dpadUp || moveY < -STICK_DIGITAL_THRESHOLD;
  actions.down = dpadDown || moveY > STICK_DIGITAL_THRESHOLD;
  actions.left = dpadLeft || moveX < -STICK_DIGITAL_THRESHOLD;
  actions.right = dpadRight || moveX > STICK_DIGITAL_THRESHOLD;
  actions.dpadUp = dpadUp;
  actions.dpadDown = dpadDown;
  actions.dpadLeft = dpadLeft;
  actions.dpadRight = dpadRight;

  actions.confirm = buttonA;
  actions.actionPrimary = buttonA;
  actions.cancel = buttonB;
  actions.actionSecondary = buttonX;
  actions.actionTertiary = buttonY;
  actions.bumperLeft = leftBumper;
  actions.bumperRight = rightBumper;
  actions.pause = buttonMenu || buttonView;
  actions.triggerRight = rightTrigger;
  actions.triggerLeft = leftTrigger;
  actions.stickLeft = stickLeft;

  outAxes.moveX = moveX;
  outAxes.moveY = moveY;
  outAxes.aimX = aimX;
  outAxes.aimY = aimY;
  outAxes.hasActivity =
    moveX !== 0 ||
    moveY !== 0 ||
    aimX !== 0 ||
    aimY !== 0 ||
    buttonA ||
    buttonB ||
    buttonX ||
    buttonY ||
    leftBumper ||
    rightBumper ||
    leftTrigger ||
    rightTrigger ||
    buttonView ||
    buttonMenu ||
    stickLeft ||
    dpadUp ||
    dpadDown ||
    dpadLeft ||
    dpadRight;

  return true;
}

export function mapGamepadToInput(
  gamepad: GamepadLike,
  deadzone = DEFAULT_DEADZONE,
): {
  actions: ActionMap;
  moveX: number;
  moveY: number;
  aimX: number;
  aimY: number;
} {
  const actions = createEmptyActionMap();
  const axes: AnalogAxesResult = { moveX: 0, moveY: 0, aimX: 0, aimY: 0, hasActivity: false };
  writeGamepadToInput(gamepad, deadzone, actions, axes);
  return {
    actions,
    moveX: axes.moveX,
    moveY: axes.moveY,
    aimX: axes.aimX,
    aimY: axes.aimY,
  };
}

const TRACKED_KEY_CODES: ReadonlySet<string> = new Set([
  "ArrowUp",
  "KeyW",
  "ArrowDown",
  "KeyS",
  "ArrowLeft",
  "KeyA",
  "ArrowRight",
  "KeyD",
  "Enter",
  "Space",
  "Escape",
  "Backspace",
  "KeyB",
  "ShiftLeft",
  "ShiftRight",
  "KeyX",
  "KeyR",
  "KeyQ",
  "KeyF",
  "KeyE",
  "KeyG",
  "Digit1",
  "Digit2",
  "Digit3",
  "Digit4",
]);

export type InputBinding =
  { readonly kind: "keyboard-mouse" } | { readonly kind: "gamepad"; readonly index: number };

export interface RumbleOptions {
  readonly durationMs: number;
  readonly weakMagnitude?: number;
  readonly strongMagnitude?: number;
  readonly gamepadIndex?: number;
}

export interface InputReader {
  getSnapshot(): InputSnapshot;
  getChannelSnapshot?(binding: InputBinding): InputSnapshot;
  getConnectedGamepadIndices?(): readonly number[];
  getLastActiveBinding?(): InputBinding;
  isHeld(action: InputAction): boolean;
  justPressed(action: InputAction): boolean;
  rumble?(options: RumbleOptions): void;
  setMouseRightAsTriggerLeft?(enabled: boolean): void;
}

export interface InputController extends InputReader {
  poll(): InputSnapshot;
  dispose(): void;
}

const MAX_GAMEPAD_SLOTS = 4;

const KEYBOARD_BINDING: InputBinding = Object.freeze({ kind: "keyboard-mouse" });
const GAMEPAD_BINDINGS: readonly InputBinding[] = Object.freeze(
  Array.from({ length: MAX_GAMEPAD_SLOTS }, (_, index): InputBinding =>
    Object.freeze({ kind: "gamepad", index }),
  ),
);

const EMPTY_ACTION_MAP: Readonly<ActionMap> = Object.freeze(createEmptyActionMap());
const EMPTY_SNAPSHOT: InputSnapshot = Object.freeze({
  held: EMPTY_ACTION_MAP,
  justPressed: EMPTY_ACTION_MAP,
  moveX: 0,
  moveY: 0,
  aimX: 0,
  aimY: 0,
  gamepadConnected: false,
});

interface MutableInputChannel {
  previousHeld: ActionMap;
  currentHeld: ActionMap;
  readonly currentJustPressed: ActionMap;
  readonly snapshot: {
    held: Readonly<ActionMap>;
    justPressed: Readonly<ActionMap>;
    moveX: number;
    moveY: number;
    aimX: number;
    aimY: number;
    gamepadConnected: boolean;
  };
}

function createMutableInputChannel(): MutableInputChannel {
  const previousHeld = createEmptyActionMap();
  const currentHeld = createEmptyActionMap();
  const currentJustPressed = createEmptyActionMap();
  return {
    previousHeld,
    currentHeld,
    currentJustPressed,
    snapshot: {
      held: currentHeld,
      justPressed: currentJustPressed,
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected: false,
    },
  };
}

export class SharedInput implements InputController {
  private previousHeld: ActionMap = createEmptyActionMap();
  private currentHeld: ActionMap = createEmptyActionMap();
  private readonly currentJustPressed: ActionMap = createEmptyActionMap();
  private readonly keyboardChannel: MutableInputChannel = createMutableInputChannel();
  private readonly gamepadChannels: readonly MutableInputChannel[] = Array.from(
    { length: MAX_GAMEPAD_SLOTS },
    () => createMutableInputChannel(),
  );
  private readonly connectedGamepadIndices: number[] = [];
  private readonly padConnectedFlags: boolean[] = Array.from(
    { length: MAX_GAMEPAD_SLOTS },
    () => false,
  );
  private readonly scratchPadActions: ActionMap = createEmptyActionMap();
  private readonly scratchQueuedKeyActions: ActionMap = createEmptyActionMap();
  private readonly scratchKeyAxes: KeyAxes = { moveX: 0, moveY: 0 };
  private readonly scratchQueuedKeyAxes: KeyAxes = { moveX: 0, moveY: 0 };
  private readonly scratchCombinedAxes = { moveX: 0, moveY: 0, aimX: 0, aimY: 0 };
  private readonly scratchPadAxes: AnalogAxesResult = {
    moveX: 0,
    moveY: 0,
    aimX: 0,
    aimY: 0,
    hasActivity: false,
  };
  private readonly heldKeyCodes = new Set<string>();
  private readonly queuedKeyCodes = new Set<string>();
  private readonly pressedKeys = new Set<string>();
  private readonly snapshot: {
    held: Readonly<ActionMap>;
    justPressed: Readonly<ActionMap>;
    moveX: number;
    moveY: number;
    aimX: number;
    aimY: number;
    gamepadConnected: boolean;
  };
  private lastActiveGamepadIndex: number | null = null;
  private lastActiveBinding: InputBinding = KEYBOARD_BINDING;
  private mouseLeftHeld = false;
  private mouseRightHeld = false;
  private mouseLeftQueued = false;
  private mouseRightQueued = false;
  private mouseRightAsTriggerLeft = true;
  private hostBridge: WebView2Host | null = null;
  private readonly nativeGamepadPool: readonly MutableGamepadSlot[] =
    createMutableGamepadPool(MAX_GAMEPAD_SLOTS);
  private readonly previousNativeButtonMask = new Uint32Array(MAX_GAMEPAD_SLOTS);
  private readonly queuedNativeButtonMask = new Uint32Array(MAX_GAMEPAD_SLOTS);
  private readonly scratchConsumedNativeMask = new Uint32Array(MAX_GAMEPAD_SLOTS);
  private nativeGamepadCount = 0;
  private hasPolled = false;

  private readonly handleHostMessage = (event: WebView2MessageEvent): void => {
    const count = parseNativeGamepadMessageInto(event.data, this.nativeGamepadPool);
    if (count >= 0) {
      this.nativeGamepadCount = count;
      for (let i = 0; i < MAX_GAMEPAD_SLOTS; i += 1) {
        const slot = this.nativeGamepadPool[i];
        const currentMask = i < count && slot ? computeGamepadButtonMask(slot) : 0;
        const prevMask = this.previousNativeButtonMask[i] ?? 0;
        const risingEdges = currentMask & ~prevMask;
        if (risingEdges !== 0) {
          this.queuedNativeButtonMask[i] = (this.queuedNativeButtonMask[i] ?? 0) | risingEdges;
        }
        this.previousNativeButtonMask[i] = currentMask;
      }
    }
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    if (this.shouldIgnoreTarget?.(event.target)) {
      return;
    }
    if (!TRACKED_KEY_CODES.has(event.code)) {
      return;
    }
    this.heldKeyCodes.add(event.code);
    if (!event.repeat) {
      this.queuedKeyCodes.add(event.code);
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.heldKeyCodes.delete(event.code);
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (this.shouldIgnoreTarget?.(event.target)) {
      return;
    }
    if (event.button === 0) {
      this.mouseLeftHeld = true;
      this.mouseLeftQueued = true;
    }
    if (event.button === 2) {
      this.mouseRightHeld = true;
      this.mouseRightQueued = true;
    }
  };

  /**
   * While one mouse button is held, browsers report every other button's press and release as a
   * `pointermove` whose `button` names the button that changed, not as pointerdown/pointerup.
   */
  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (event.button !== 0 && event.button !== 2) {
      return;
    }
    if ((event.buttons & (event.button === 0 ? 1 : 2)) !== 0) {
      this.handlePointerDown(event);
    } else {
      this.handlePointerUp(event);
    }
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (event.button === 0) this.mouseLeftHeld = false;
    if (event.button === 2) this.mouseRightHeld = false;
  };

  private readonly handlePointerCancel = (): void => {
    this.mouseLeftHeld = false;
    this.mouseRightHeld = false;
  };

  private readonly handleBlur = (): void => {
    this.heldKeyCodes.clear();
    this.queuedKeyCodes.clear();
    this.mouseLeftHeld = false;
    this.mouseRightHeld = false;
    this.mouseLeftQueued = false;
    this.mouseRightQueued = false;
    this.previousNativeButtonMask.fill(0);
    this.queuedNativeButtonMask.fill(0);
    for (const slot of this.nativeGamepadPool) {
      resetMutableGamepadSlot(slot, false);
    }
  };

  private readonly handleContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  constructor(
    private readonly deadzone = DEFAULT_DEADZONE,
    private readonly shouldIgnoreTarget?: (target: EventTarget | null) => boolean,
  ) {
    this.snapshot = {
      held: this.currentHeld,
      justPressed: this.currentJustPressed,
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected: false,
    };

    if (typeof window !== "undefined") {
      window.addEventListener("keydown", this.handleKeyDown, { capture: true });
      window.addEventListener("keyup", this.handleKeyUp, { capture: true });
      window.addEventListener("pointerdown", this.handlePointerDown, { capture: true });
      window.addEventListener("pointermove", this.handlePointerMove, { capture: true });
      window.addEventListener("pointerup", this.handlePointerUp, { capture: true });
      window.addEventListener("pointercancel", this.handlePointerCancel, { capture: true });
      window.addEventListener("blur", this.handleBlur);
      window.addEventListener("contextmenu", this.handleContextMenu);
      this.hostBridge = getWebView2Host(window);
      this.hostBridge?.addEventListener("message", this.handleHostMessage);
    }
  }

  dispose(): void {
    if (typeof window !== "undefined") {
      window.removeEventListener("keydown", this.handleKeyDown, { capture: true });
      window.removeEventListener("keyup", this.handleKeyUp, { capture: true });
      window.removeEventListener("pointerdown", this.handlePointerDown, { capture: true });
      window.removeEventListener("pointermove", this.handlePointerMove, { capture: true });
      window.removeEventListener("pointerup", this.handlePointerUp, { capture: true });
      window.removeEventListener("pointercancel", this.handlePointerCancel, { capture: true });
      window.removeEventListener("blur", this.handleBlur);
      window.removeEventListener("contextmenu", this.handleContextMenu);
    }
    this.hostBridge?.removeEventListener("message", this.handleHostMessage);
    this.hostBridge = null;
    this.nativeGamepadCount = 0;
    for (const slot of this.nativeGamepadPool) {
      slot.connected = false;
    }
    this.lastActiveGamepadIndex = null;
    this.lastActiveBinding = KEYBOARD_BINDING;
    this.mouseRightAsTriggerLeft = true;
    this.connectedGamepadIndices.length = 0;
    this.hasPolled = false;
    this.handleBlur();
  }

  setMouseRightAsTriggerLeft(enabled: boolean): void {
    this.mouseRightAsTriggerLeft = enabled;
    if (!enabled) {
      this.mouseRightQueued = false;
    }
  }

  private mergeScratchPad(padIndex: number): void {
    const ch = this.gamepadChannels[padIndex];
    if (ch) {
      this.padConnectedFlags[padIndex] = true;
      ch.snapshot.gamepadConnected = true;
    }
    for (const action of ALL_INPUT_ACTIONS) {
      if (this.scratchPadActions[action]) {
        this.currentHeld[action] = true;
        if (ch) {
          ch.currentHeld[action] = true;
        }
      }
    }
    if (ch) {
      if (Math.abs(this.scratchPadAxes.moveX) > Math.abs(ch.snapshot.moveX)) {
        ch.snapshot.moveX = this.scratchPadAxes.moveX;
      }
      if (Math.abs(this.scratchPadAxes.moveY) > Math.abs(ch.snapshot.moveY)) {
        ch.snapshot.moveY = this.scratchPadAxes.moveY;
      }
      if (Math.abs(this.scratchPadAxes.aimX) > Math.abs(ch.snapshot.aimX)) {
        ch.snapshot.aimX = this.scratchPadAxes.aimX;
      }
      if (Math.abs(this.scratchPadAxes.aimY) > Math.abs(ch.snapshot.aimY)) {
        ch.snapshot.aimY = this.scratchPadAxes.aimY;
      }
    }
    if (Math.abs(this.scratchPadAxes.moveX) > Math.abs(this.scratchCombinedAxes.moveX)) {
      this.scratchCombinedAxes.moveX = this.scratchPadAxes.moveX;
    }
    if (Math.abs(this.scratchPadAxes.moveY) > Math.abs(this.scratchCombinedAxes.moveY)) {
      this.scratchCombinedAxes.moveY = this.scratchPadAxes.moveY;
    }
    if (Math.abs(this.scratchPadAxes.aimX) > Math.abs(this.scratchCombinedAxes.aimX)) {
      this.scratchCombinedAxes.aimX = this.scratchPadAxes.aimX;
    }
    if (Math.abs(this.scratchPadAxes.aimY) > Math.abs(this.scratchCombinedAxes.aimY)) {
      this.scratchCombinedAxes.aimY = this.scratchPadAxes.aimY;
    }
    if (this.scratchPadAxes.hasActivity) {
      this.lastActiveGamepadIndex = padIndex;
      this.lastActiveBinding = GAMEPAD_BINDINGS[padIndex] ?? KEYBOARD_BINDING;
    }
  }

  poll(): InputSnapshot {
    const hasQueuedKeys = this.queuedKeyCodes.size > 0;
    if (hasQueuedKeys) {
      writeKeysToInput(
        this.queuedKeyCodes,
        this.scratchQueuedKeyActions,
        this.scratchQueuedKeyAxes,
        this.mouseRightAsTriggerLeft,
      );
    }

    const pressedKeys = this.pressedKeys;
    pressedKeys.clear();
    for (const code of this.heldKeyCodes) {
      pressedKeys.add(code);
    }
    for (const code of this.queuedKeyCodes) {
      pressedKeys.add(code);
    }
    this.queuedKeyCodes.clear();

    const leftClickQueued = this.mouseLeftQueued;
    const rightClickQueued = this.mouseRightAsTriggerLeft && this.mouseRightQueued;
    this.mouseRightQueued = false;
    if (this.mouseLeftHeld || leftClickQueued) {
      pressedKeys.add("MouseLeft");
      this.mouseLeftQueued = false;
    }
    if (this.mouseRightAsTriggerLeft && (this.mouseRightHeld || rightClickQueued)) {
      pressedKeys.add("MouseRight");
    }

    // Double-buffer combined + per-device held maps in place (zero per-frame ActionMap allocations)
    const nextHeld = this.previousHeld;
    this.previousHeld = this.currentHeld;
    this.currentHeld = nextHeld;

    const kbPrev = this.keyboardChannel.currentHeld;
    const kbNext = this.keyboardChannel.previousHeld;
    this.keyboardChannel.previousHeld = kbPrev;
    this.keyboardChannel.currentHeld = kbNext;

    writeKeysToInput(pressedKeys, kbNext, this.scratchKeyAxes, this.mouseRightAsTriggerLeft);
    for (const action of ALL_INPUT_ACTIONS) {
      nextHeld[action] = kbNext[action];
    }
    writeJustPressed(kbPrev, kbNext, this.keyboardChannel.currentJustPressed);
    if (hasQueuedKeys) {
      for (const action of ALL_INPUT_ACTIONS) {
        if (this.scratchQueuedKeyActions[action]) {
          this.keyboardChannel.currentJustPressed[action] = true;
        }
      }
    }
    if (leftClickQueued) {
      this.keyboardChannel.currentJustPressed.triggerRight = true;
    }
    if (rightClickQueued) {
      this.keyboardChannel.currentJustPressed.triggerLeft = true;
    }
    this.keyboardChannel.snapshot.held = kbNext;
    this.keyboardChannel.snapshot.justPressed = this.keyboardChannel.currentJustPressed;
    this.keyboardChannel.snapshot.moveX = this.scratchKeyAxes.moveX;
    this.keyboardChannel.snapshot.moveY = this.scratchKeyAxes.moveY;
    this.keyboardChannel.snapshot.aimX = 0;
    this.keyboardChannel.snapshot.aimY = 0;
    this.keyboardChannel.snapshot.gamepadConnected = false;
    if (pressedKeys.size > 0) {
      this.lastActiveBinding = KEYBOARD_BINDING;
    }

    for (let i = 0; i < MAX_GAMEPAD_SLOTS; i += 1) {
      const ch = this.gamepadChannels[i];
      if (!ch) continue;
      const chPrev = ch.currentHeld;
      const chNext = ch.previousHeld;
      ch.previousHeld = chPrev;
      ch.currentHeld = chNext;
      clearActionMap(chNext);
      ch.snapshot.moveX = 0;
      ch.snapshot.moveY = 0;
      ch.snapshot.aimX = 0;
      ch.snapshot.aimY = 0;
      ch.snapshot.gamepadConnected = false;
      this.padConnectedFlags[i] = false;
    }

    this.scratchCombinedAxes.moveX = this.scratchKeyAxes.moveX;
    this.scratchCombinedAxes.moveY = this.scratchKeyAxes.moveY;
    this.scratchCombinedAxes.aimX = 0;
    this.scratchCombinedAxes.aimY = 0;
    this.scratchConsumedNativeMask.fill(0);
    let hasConnectedGamepad = false;

    // When hosted inside the Xbox UWP WebView2 app, Windows.Gaming.Input (`nativeGamepads`)
    // is the sole authoritative controller source. Skipping `navigator.getGamepads()` prevents
    // Chromium's XInput ordering from merging/cross-wiring with WinRT's Gamepad.Gamepads order.
    if (this.hostBridge) {
      const nativeCount = Math.min(this.nativeGamepadCount, MAX_GAMEPAD_SLOTS);
      for (let i = 0; i < MAX_GAMEPAD_SLOTS; i += 1) {
        const queuedMask = this.queuedNativeButtonMask[i] ?? 0;
        this.queuedNativeButtonMask[i] = 0;
        const nativePad = this.nativeGamepadPool[i];
        if (i >= nativeCount || !nativePad?.connected) {
          continue;
        }
        if (
          writeGamepadToInput(nativePad, this.deadzone, this.scratchPadActions, this.scratchPadAxes)
        ) {
          if (queuedMask !== 0) {
            applyButtonMaskToActions(queuedMask, this.scratchPadActions);
            this.scratchPadAxes.hasActivity = true;
            this.scratchConsumedNativeMask[i] = queuedMask;
          }
          hasConnectedGamepad = true;
          this.mergeScratchPad(i);
        }
      }
    } else if (typeof navigator !== "undefined" && typeof navigator.getGamepads === "function") {
      let browserPads: (globalThis.Gamepad | null)[] | null;
      try {
        browserPads = navigator.getGamepads();
      } catch {
        browserPads = null;
      }

      if (browserPads) {
        const count = Math.min(browserPads.length, MAX_GAMEPAD_SLOTS);
        for (let i = 0; i < count; i += 1) {
          const pad = browserPads[i];
          if (!pad?.connected || pad.mapping !== "standard") {
            continue;
          }
          if (
            writeGamepadToInput(pad, this.deadzone, this.scratchPadActions, this.scratchPadAxes)
          ) {
            hasConnectedGamepad = true;
            this.mergeScratchPad(i);
          }
        }
      }
    }

    this.connectedGamepadIndices.length = 0;
    let combinedConsumedNativeMask = 0;
    for (let i = 0; i < MAX_GAMEPAD_SLOTS; i += 1) {
      const ch = this.gamepadChannels[i];
      if (!ch) continue;
      writeJustPressed(ch.previousHeld, ch.currentHeld, ch.currentJustPressed);
      const consumedMask = this.scratchConsumedNativeMask[i] ?? 0;
      if (consumedMask !== 0) {
        applyButtonMaskToActions(consumedMask, ch.currentJustPressed);
        combinedConsumedNativeMask |= consumedMask;
      }
      ch.snapshot.held = ch.currentHeld;
      ch.snapshot.justPressed = ch.currentJustPressed;
      if (this.padConnectedFlags[i]) {
        this.connectedGamepadIndices.push(i);
      }
    }

    writeJustPressed(this.previousHeld, this.currentHeld, this.currentJustPressed);
    if (combinedConsumedNativeMask !== 0) {
      applyButtonMaskToActions(combinedConsumedNativeMask, this.currentJustPressed);
    }
    if (hasQueuedKeys) {
      for (const action of ALL_INPUT_ACTIONS) {
        if (this.scratchQueuedKeyActions[action]) {
          this.currentJustPressed[action] = true;
        }
      }
    }
    if (leftClickQueued) {
      this.currentJustPressed.triggerRight = true;
    }
    if (rightClickQueued) {
      this.currentJustPressed.triggerLeft = true;
    }

    this.snapshot.held = this.currentHeld;
    this.snapshot.justPressed = this.currentJustPressed;
    this.snapshot.moveX = this.scratchCombinedAxes.moveX;
    this.snapshot.moveY = this.scratchCombinedAxes.moveY;
    this.snapshot.aimX = this.scratchCombinedAxes.aimX;
    this.snapshot.aimY = this.scratchCombinedAxes.aimY;
    this.snapshot.gamepadConnected = hasConnectedGamepad;
    this.hasPolled = true;

    return this.snapshot;
  }

  getSnapshot(): InputSnapshot {
    return this.snapshot;
  }

  getChannelSnapshot(binding: InputBinding): InputSnapshot {
    if (binding.kind === "keyboard-mouse") {
      return this.keyboardChannel.snapshot;
    }
    if (
      !Number.isInteger(binding.index) ||
      binding.index < 0 ||
      binding.index >= MAX_GAMEPAD_SLOTS
    ) {
      return EMPTY_SNAPSHOT;
    }
    return this.gamepadChannels[binding.index]?.snapshot ?? EMPTY_SNAPSHOT;
  }

  getConnectedGamepadIndices(): readonly number[] {
    return this.connectedGamepadIndices;
  }

  getLastActiveBinding(): InputBinding {
    return this.lastActiveBinding;
  }

  isHeld(action: InputAction): boolean {
    return this.currentHeld[action];
  }

  justPressed(action: InputAction): boolean {
    return this.currentJustPressed[action];
  }

  rumble(options: RumbleOptions): void {
    if (this.hostBridge) {
      postHostRumble(this.hostBridge, options);
      return;
    }
    if (this.hasPolled && this.connectedGamepadIndices.length === 0) {
      return;
    }
    if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") {
      return;
    }
    const normalized = normalizeRumbleOptions(options);
    if (!normalized) {
      return;
    }

    try {
      const pads = navigator.getGamepads();
      const targetPad = this.selectRumbleTargetPad(pads, normalized.gamepadIndex);
      if (!targetPad) {
        return;
      }
      const actuator = (
        targetPad as unknown as {
          vibrationActuator?: {
            playEffect?: (
              type: string,
              params: {
                startDelay: number;
                duration: number;
                weakMagnitude: number;
                strongMagnitude: number;
              },
            ) => Promise<unknown>;
          };
        }
      ).vibrationActuator;
      if (actuator && typeof actuator.playEffect === "function") {
        void actuator
          .playEffect("dual-rumble", {
            startDelay: 0,
            duration: normalized.durationMs,
            weakMagnitude: normalized.weakMagnitude,
            strongMagnitude: normalized.strongMagnitude,
          })
          .catch(() => {});
      }
    } catch {
      // Ignore unsupported gamepad haptics errors
    }
  }

  private selectRumbleTargetPad(
    pads: readonly (globalThis.Gamepad | null)[],
    requestedIndex?: number,
  ): globalThis.Gamepad | null {
    if (requestedIndex !== undefined) {
      const requested = pads[requestedIndex];
      return requested?.connected && requested.mapping === "standard" ? requested : null;
    }
    if (this.lastActiveGamepadIndex !== null) {
      const preferred = pads[this.lastActiveGamepadIndex];
      if (preferred?.connected && preferred.mapping === "standard") {
        return preferred;
      }
    }
    for (const pad of pads) {
      if (pad?.connected && pad.mapping === "standard") {
        return pad;
      }
    }
    return null;
  }
}
