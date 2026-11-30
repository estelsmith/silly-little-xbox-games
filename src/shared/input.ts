export type InputAction =
  | "up"
  | "down"
  | "left"
  | "right"
  | "confirm"
  | "cancel"
  | "pause"
  | "actionPrimary"
  | "actionSecondary";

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
];

export type ActionMap = Record<InputAction, boolean>;

export interface InputSnapshot {
  readonly held: Readonly<ActionMap>;
  readonly justPressed: Readonly<ActionMap>;
  readonly moveX: number;
  readonly moveY: number;
  readonly gamepadConnected: boolean;
}

export interface GamepadLike {
  readonly connected: boolean;
  readonly mapping: string;
  readonly buttons: readonly { readonly pressed: boolean }[];
  readonly axes: readonly number[];
}

export const DEFAULT_DEADZONE = 0.2;
export const STICK_DIGITAL_THRESHOLD = 0.5;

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

export function computeJustPressed(previous: Readonly<ActionMap>, current: Readonly<ActionMap>): ActionMap {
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

  const cancel = pressedKeys.has("Backspace") || pressedKeys.has("Escape");
  actions.cancel = cancel;
  actions.actionSecondary = pressedKeys.has("ShiftLeft") || pressedKeys.has("ShiftRight") || pressedKeys.has("KeyX");
  actions.pause = pressedKeys.has("Escape");

  const moveX = (right ? 1 : 0) - (left ? 1 : 0);
  const moveY = (down ? 1 : 0) - (up ? 1 : 0);

  return { actions, moveX, moveY };
}

function isButtonPressed(gamepad: GamepadLike, index: number): boolean {
  return gamepad.buttons[index]?.pressed ?? false;
}

export function mapGamepadToInput(
  gamepad: GamepadLike,
  deadzone = DEFAULT_DEADZONE,
): {
  actions: ActionMap;
  moveX: number;
  moveY: number;
} {
  const actions = createEmptyActionMap();
  if (!gamepad.connected) {
    return { actions, moveX: 0, moveY: 0 };
  }

  const rawX = gamepad.axes[0] ?? 0;
  const rawY = gamepad.axes[1] ?? 0;
  const moveX = applyDeadzone(rawX, deadzone);
  const moveY = applyDeadzone(rawY, deadzone);

  // Standard Xbox / Web Gamepad API mapping
  const buttonA = isButtonPressed(gamepad, 0);
  const buttonB = isButtonPressed(gamepad, 1);
  const buttonX = isButtonPressed(gamepad, 2);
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
  actions.actionSecondary = buttonB || buttonX;
  actions.pause = buttonMenu || buttonView;

  return { actions, moveX, moveY };
}

export class InputManager {
  private readonly pressedKeys = new Set<string>();
  private previousHeld: ActionMap = createEmptyActionMap();
  private currentHeld: ActionMap = createEmptyActionMap();
  private currentJustPressed: ActionMap = createEmptyActionMap();
  private moveX = 0;
  private moveY = 0;
  private gamepadConnected = false;

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    this.pressedKeys.add(event.code);
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.pressedKeys.delete(event.code);
  };

  private readonly handleWindowBlur = (): void => {
    this.pressedKeys.clear();
  };

  constructor(private readonly deadzone = DEFAULT_DEADZONE) {
    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("keyup", this.handleKeyUp);
    window.addEventListener("blur", this.handleWindowBlur);
  }

  poll(): InputSnapshot {
    const keyInput = mapKeysToInput(this.pressedKeys);
    const mergedActions: ActionMap = { ...keyInput.actions };
    let moveX = keyInput.moveX;
    let moveY = keyInput.moveY;
    let hasConnectedGamepad = false;

    const gamepads = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : [];
    for (const pad of gamepads) {
      if (!pad?.connected) {
        continue;
      }
      hasConnectedGamepad = true;
      const padInput = mapGamepadToInput(pad, this.deadzone);
      for (const action of ALL_INPUT_ACTIONS) {
        mergedActions[action] = mergedActions[action] || padInput.actions[action];
      }
      if (Math.abs(padInput.moveX) > Math.abs(moveX)) {
        moveX = padInput.moveX;
      }
      if (Math.abs(padInput.moveY) > Math.abs(moveY)) {
        moveY = padInput.moveY;
      }
    }

    this.previousHeld = this.currentHeld;
    this.currentHeld = mergedActions;
    this.currentJustPressed = computeJustPressed(this.previousHeld, this.currentHeld);
    this.moveX = moveX;
    this.moveY = moveY;
    this.gamepadConnected = hasConnectedGamepad;

    return this.getSnapshot();
  }

  getSnapshot(): InputSnapshot {
    return {
      held: this.currentHeld,
      justPressed: this.currentJustPressed,
      moveX: this.moveX,
      moveY: this.moveY,
      gamepadConnected: this.gamepadConnected,
    };
  }

  isHeld(action: InputAction): boolean {
    return this.currentHeld[action];
  }

  justPressed(action: InputAction): boolean {
    return this.currentJustPressed[action];
  }

  destroy(): void {
    window.removeEventListener("keydown", this.handleKeyDown);
    window.removeEventListener("keyup", this.handleKeyUp);
    window.removeEventListener("blur", this.handleWindowBlur);
    this.pressedKeys.clear();
  }
}
