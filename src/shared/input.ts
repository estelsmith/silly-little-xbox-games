import { Axes, Buttons, Keys, type Engine, type Gamepad } from "excalibur";
import {
  getWebView2Host,
  parseNativeGamepadMessage,
  postHostRumble,
  type WebView2Host,
  type WebView2MessageEvent,
} from "./hostBridge.ts";

export type InputAction =
  | "up"
  | "down"
  | "left"
  | "right"
  | "confirm"
  | "cancel"
  | "pause"
  | "actionPrimary"
  | "actionSecondary"
  | "actionTertiary"
  | "bumperLeft"
  | "bumperRight"
  | "triggerRight"
  | "triggerLeft";

export const ALL_INPUT_ACTIONS: readonly InputAction[] = [
  "up",
  "down",
  "left",
  "right",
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
export const STICK_DIGITAL_THRESHOLD = 0.5;
export const TRIGGER_THRESHOLD = 0.35;

export function createEmptyActionMap(): ActionMap {
  return {
    up: false,
    down: false,
    left: false,
    right: false,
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

export function computeJustPressed(
  previous: Readonly<ActionMap>,
  current: Readonly<ActionMap>,
): ActionMap {
  const result = createEmptyActionMap();
  for (const action of ALL_INPUT_ACTIONS) {
    result[action] = current[action] && !previous[action];
  }
  return result;
}

export function mapKeysToInput(pressedKeys: ReadonlySet<string>): {
  actions: ActionMap;
  moveX: number;
  moveY: number;
} {
  const actions = createEmptyActionMap();

  const up = pressedKeys.has("ArrowUp") || pressedKeys.has("KeyW");
  const down = pressedKeys.has("ArrowDown") || pressedKeys.has("KeyS");
  const left = pressedKeys.has("ArrowLeft") || pressedKeys.has("KeyA");
  const right = pressedKeys.has("ArrowRight") || pressedKeys.has("KeyD");

  actions.up = up;
  actions.down = down;
  actions.left = left;
  actions.right = right;

  const confirm = pressedKeys.has("Enter") || pressedKeys.has("Space");
  actions.confirm = confirm;
  actions.actionPrimary = confirm;

  const cancel =
    pressedKeys.has("Backspace") || pressedKeys.has("Escape") || pressedKeys.has("KeyB");
  actions.cancel = cancel;
  actions.actionSecondary = pressedKeys.has("KeyR") || pressedKeys.has("KeyX");
  actions.actionTertiary = pressedKeys.has("KeyQ");
  actions.bumperLeft = pressedKeys.has("ShiftLeft") || pressedKeys.has("ShiftRight");
  actions.bumperRight = pressedKeys.has("KeyF");
  actions.pause = pressedKeys.has("Escape");
  actions.triggerRight = pressedKeys.has("MouseLeft");
  actions.triggerLeft =
    pressedKeys.has("MouseRight") || pressedKeys.has("Space") || pressedKeys.has("KeyE");

  const moveX = (right ? 1 : 0) - (left ? 1 : 0);
  const moveY = (down ? 1 : 0) - (up ? 1 : 0);

  return { actions, moveX, moveY };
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
  if (!gamepad.connected) {
    return { actions, moveX: 0, moveY: 0, aimX: 0, aimY: 0 };
  }

  const rawX = gamepad.axes[0] ?? 0;
  const rawY = gamepad.axes[1] ?? 0;
  const moveX = applyDeadzone(rawX, deadzone);
  const moveY = applyDeadzone(rawY, deadzone);
  const aim = applyRadialDeadzone(gamepad.axes[2] ?? 0, gamepad.axes[3] ?? 0, deadzone);
  const aimX = aim.x;
  const aimY = aim.y;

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
  const dpadUp = isButtonPressed(gamepad, 12);
  const dpadDown = isButtonPressed(gamepad, 13);
  const dpadLeft = isButtonPressed(gamepad, 14);
  const dpadRight = isButtonPressed(gamepad, 15);

  actions.up = dpadUp || moveY < -STICK_DIGITAL_THRESHOLD;
  actions.down = dpadDown || moveY > STICK_DIGITAL_THRESHOLD;
  actions.left = dpadLeft || moveX < -STICK_DIGITAL_THRESHOLD;
  actions.right = dpadRight || moveX > STICK_DIGITAL_THRESHOLD;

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

  return { actions, moveX, moveY, aimX, aimY };
}

function excaliburGamepadToLike(pad: Gamepad): GamepadLike {
  const buttons: { pressed: boolean; value?: number }[] = Array.from({ length: 16 }, () => ({
    pressed: false,
  }));
  buttons[0] = { pressed: pad.isButtonHeld(Buttons.Face1) };
  buttons[1] = { pressed: pad.isButtonHeld(Buttons.Face2) };
  buttons[2] = { pressed: pad.isButtonHeld(Buttons.Face3) };
  buttons[3] = { pressed: pad.isButtonHeld(Buttons.Face4) };
  buttons[4] = { pressed: pad.isButtonHeld(Buttons.LeftBumper) };
  buttons[5] = { pressed: pad.isButtonHeld(Buttons.RightBumper) };
  buttons[6] = {
    pressed: pad.isButtonHeld(Buttons.LeftTrigger, TRIGGER_THRESHOLD),
    value: pad.getButton(Buttons.LeftTrigger),
  };
  buttons[7] = {
    pressed: pad.isButtonHeld(Buttons.RightTrigger, TRIGGER_THRESHOLD),
    value: pad.getButton(Buttons.RightTrigger),
  };
  buttons[8] = { pressed: pad.isButtonHeld(Buttons.Select) };
  buttons[9] = { pressed: pad.isButtonHeld(Buttons.Start) };
  buttons[12] = { pressed: pad.isButtonHeld(Buttons.DpadUp) };
  buttons[13] = { pressed: pad.isButtonHeld(Buttons.DpadDown) };
  buttons[14] = { pressed: pad.isButtonHeld(Buttons.DpadLeft) };
  buttons[15] = { pressed: pad.isButtonHeld(Buttons.DpadRight) };

  return {
    connected: pad.isConnected,
    mapping: "standard",
    buttons,
    axes: [
      pad.getAxes(Axes.LeftStickX),
      pad.getAxes(Axes.LeftStickY),
      pad.getAxes(Axes.RightStickX),
      pad.getAxes(Axes.RightStickY),
    ],
  };
}

function readExcaliburGamepad(
  pad: Gamepad,
  deadzone: number,
): {
  actions: ActionMap;
  moveX: number;
  moveY: number;
  aimX: number;
  aimY: number;
} {
  return mapGamepadToInput(excaliburGamepadToLike(pad), deadzone);
}

export interface RumbleOptions {
  readonly durationMs: number;
  readonly weakMagnitude?: number;
  readonly strongMagnitude?: number;
}

export interface InputReader {
  getSnapshot(): InputSnapshot;
  isHeld(action: InputAction): boolean;
  justPressed(action: InputAction): boolean;
  rumble?(options: RumbleOptions): void;
}

export class ExcaliburInput implements InputReader {
  private previousHeld: ActionMap = createEmptyActionMap();
  private currentHeld: ActionMap = createEmptyActionMap();
  private currentJustPressed: ActionMap = createEmptyActionMap();
  private moveX = 0;
  private moveY = 0;
  private aimX = 0;
  private aimY = 0;
  private gamepadConnected = false;
  private mouseLeftHeld = false;
  private mouseRightHeld = false;
  private mouseLeftQueued = false;
  private mouseRightQueued = false;
  private hostBridge: WebView2Host | null = null;
  private nativeGamepads: readonly GamepadLike[] = [];

  private readonly handleHostMessage = (event: WebView2MessageEvent): void => {
    const parsed = parseNativeGamepadMessage(event.data);
    if (parsed !== null) {
      this.nativeGamepads = parsed;
    }
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (this.shouldIgnorePointerTarget?.(event.target)) {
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

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (event.button === 0) this.mouseLeftHeld = false;
    if (event.button === 2) this.mouseRightHeld = false;
  };

  private readonly handlePointerCancel = (): void => {
    this.mouseLeftHeld = false;
    this.mouseRightHeld = false;
  };

  private readonly handleBlur = (): void => {
    this.mouseLeftHeld = false;
    this.mouseRightHeld = false;
    this.mouseLeftQueued = false;
    this.mouseRightQueued = false;
  };

  private readonly handleContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  constructor(
    private readonly engine: Engine,
    private readonly deadzone = DEFAULT_DEADZONE,
    private readonly shouldIgnorePointerTarget?: (target: EventTarget | null) => boolean,
  ) {
    if (typeof window !== "undefined") {
      window.addEventListener("pointerdown", this.handlePointerDown, { capture: true });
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
      window.removeEventListener("pointerdown", this.handlePointerDown, { capture: true });
      window.removeEventListener("pointerup", this.handlePointerUp, { capture: true });
      window.removeEventListener("pointercancel", this.handlePointerCancel, { capture: true });
      window.removeEventListener("blur", this.handleBlur);
      window.removeEventListener("contextmenu", this.handleContextMenu);
    }
    this.hostBridge?.removeEventListener("message", this.handleHostMessage);
    this.hostBridge = null;
    this.nativeGamepads = [];
    this.handleBlur();
  }

  poll(): InputSnapshot {
    const kb = this.engine.input.keyboard;
    const pressedKeys = new Set<string>();
    if (kb.isHeld(Keys.ArrowUp)) pressedKeys.add("ArrowUp");
    if (kb.isHeld(Keys.KeyW)) pressedKeys.add("KeyW");
    if (kb.isHeld(Keys.ArrowDown)) pressedKeys.add("ArrowDown");
    if (kb.isHeld(Keys.KeyS)) pressedKeys.add("KeyS");
    if (kb.isHeld(Keys.ArrowLeft)) pressedKeys.add("ArrowLeft");
    if (kb.isHeld(Keys.KeyA)) pressedKeys.add("KeyA");
    if (kb.isHeld(Keys.ArrowRight)) pressedKeys.add("ArrowRight");
    if (kb.isHeld(Keys.KeyD)) pressedKeys.add("KeyD");
    if (kb.isHeld(Keys.Enter)) pressedKeys.add("Enter");
    if (kb.isHeld(Keys.Space)) pressedKeys.add("Space");
    if (kb.isHeld(Keys.Escape)) pressedKeys.add("Escape");
    if (kb.isHeld(Keys.Backspace)) pressedKeys.add("Backspace");
    if (kb.isHeld(Keys.KeyB)) pressedKeys.add("KeyB");
    if (kb.isHeld(Keys.ShiftLeft)) pressedKeys.add("ShiftLeft");
    if (kb.isHeld(Keys.ShiftRight)) pressedKeys.add("ShiftRight");
    if (kb.isHeld(Keys.KeyX)) pressedKeys.add("KeyX");
    if (kb.isHeld(Keys.KeyR)) pressedKeys.add("KeyR");
    if (kb.isHeld(Keys.KeyQ)) pressedKeys.add("KeyQ");
    if (kb.isHeld(Keys.KeyF)) pressedKeys.add("KeyF");
    if (kb.isHeld(Keys.KeyE)) pressedKeys.add("KeyE");
    const leftClickQueued = this.mouseLeftQueued;
    const rightClickQueued = this.mouseRightQueued;
    if (this.mouseLeftHeld || leftClickQueued) {
      pressedKeys.add("MouseLeft");
      this.mouseLeftQueued = false;
    }
    if (this.mouseRightHeld || rightClickQueued) {
      pressedKeys.add("MouseRight");
      this.mouseRightQueued = false;
    }

    const keyInput = mapKeysToInput(pressedKeys);
    const mergedActions: ActionMap = { ...keyInput.actions };
    let moveX = keyInput.moveX;
    let moveY = keyInput.moveY;
    let aimX = 0;
    let aimY = 0;
    let hasConnectedGamepad = false;

    const mergeGamepadInput = (padInput: ReturnType<typeof mapGamepadToInput>): void => {
      for (const action of ALL_INPUT_ACTIONS) {
        mergedActions[action] = mergedActions[action] || padInput.actions[action];
      }
      if (Math.abs(padInput.moveX) > Math.abs(moveX)) {
        moveX = padInput.moveX;
      }
      if (Math.abs(padInput.moveY) > Math.abs(moveY)) {
        moveY = padInput.moveY;
      }
      if (Math.abs(padInput.aimX) > Math.abs(aimX)) {
        aimX = padInput.aimX;
      }
      if (Math.abs(padInput.aimY) > Math.abs(aimY)) {
        aimY = padInput.aimY;
      }
    };

    const gamepads = this.engine.input.gamepads;
    for (let i = 0; i < 4; i += 1) {
      const pad = gamepads.at(i);
      if (!pad.isConnected) {
        continue;
      }
      hasConnectedGamepad = true;
      mergeGamepadInput(readExcaliburGamepad(pad, this.deadzone));
    }

    for (const nativePad of this.nativeGamepads) {
      if (!nativePad.connected) {
        continue;
      }
      hasConnectedGamepad = true;
      mergeGamepadInput(mapGamepadToInput(nativePad, this.deadzone));
    }

    this.previousHeld = this.currentHeld;
    this.currentHeld = mergedActions;
    this.currentJustPressed = computeJustPressed(this.previousHeld, this.currentHeld);
    if (leftClickQueued) {
      this.currentJustPressed.triggerRight = true;
    }
    if (rightClickQueued) {
      this.currentJustPressed.triggerLeft = true;
    }
    this.moveX = moveX;
    this.moveY = moveY;
    this.aimX = aimX;
    this.aimY = aimY;
    this.gamepadConnected = hasConnectedGamepad;

    return this.getSnapshot();
  }

  getSnapshot(): InputSnapshot {
    return {
      held: this.currentHeld,
      justPressed: this.currentJustPressed,
      moveX: this.moveX,
      moveY: this.moveY,
      aimX: this.aimX,
      aimY: this.aimY,
      gamepadConnected: this.gamepadConnected,
    };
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
    if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") {
      return;
    }
    const duration = Math.max(0, Math.min(1000, options.durationMs));
    const weakMagnitude = Math.max(0, Math.min(1, options.weakMagnitude ?? 0.35));
    const strongMagnitude = Math.max(0, Math.min(1, options.strongMagnitude ?? 0.25));
    if (duration <= 0 || (weakMagnitude <= 0 && strongMagnitude <= 0)) {
      return;
    }

    try {
      const pads = navigator.getGamepads();
      for (const pad of pads) {
        if (!pad?.connected) {
          continue;
        }
        const actuator = (
          pad as unknown as {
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
              duration,
              weakMagnitude,
              strongMagnitude,
            })
            .catch(() => {});
        }
      }
    } catch {
      // Ignore unsupported gamepad haptics errors
    }
  }
}
