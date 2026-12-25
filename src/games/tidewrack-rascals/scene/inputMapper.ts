/** Turns one input snapshot a frame into menu input, whistles and the captain's intent. */
import {
  createEmptyActionMap,
  type ActionMap,
  type InputAction,
  type InputReader,
} from "../../../shared/input.ts";
import { AIM_MAX_DEG, AIM_MIN_DEG } from "../config.ts";
import type { CaptainIntent, DeviceKind, Point, UiInput, WhistleId } from "../contracts.ts";
import { neutralIntent } from "../simulation/captain.ts";

const ACTIONS = Object.keys(createEmptyActionMap()) as InputAction[];
const REPEAT_FIRST_SEC = 0.28;
const REPEAT_NEXT_SEC = 0.09;
/** Less pointer travel than this is a nudged desk, not a hand on the mouse. */
const POINTER_NUDGE_PX = 1;
const STEER_DEADZONE = 0.35;
const AIM_SETTLED_DEG = 0.5;
const DEG = 180 / Math.PI;

type Direction = "up" | "down" | "left" | "right";
const DIRECTIONS: readonly Direction[] = ["up", "down", "left", "right"];

const WHISTLES: readonly (readonly [InputAction, Exclude<WhistleId, "steady">])[] = [
  ["dpadUp", "allHands"],
  ["dpadRight", "shipshape"],
  ["dpadDown", "takeFive"],
  ["dpadLeft", "repel"],
];

/** Presses a fast screen must not lose: they wait here for the next simulation step. */
const EDGES = [
  "actionPrimary",
  "actionSecondary",
  "actionTertiary",
  "cancel",
  "triggerRight",
  "triggerLeft",
] as const satisfies readonly InputAction[];
type Edge = (typeof EDGES)[number];

function createUiInput(): UiInput {
  return {
    up: false,
    down: false,
    left: false,
    right: false,
    confirm: false,
    cancel: false,
    secondaryPressed: false,
    secondaryHeldSec: 0,
    tertiary: false,
    tabLeft: false,
    tabRight: false,
    modifierHeld: false,
    pointerX: 0,
    pointerY: 0,
    pointerMoved: false,
  };
}

/** Degrees above the horizontal for a direction with y pointing down. Behind the gun means high. */
function aimAngle(x: number, y: number): number {
  const deg = Math.atan2(-y, x) * DEG;
  return deg < -90 ? AIM_MAX_DEG : Math.min(AIM_MAX_DEG, Math.max(AIM_MIN_DEG, deg));
}

export class InputMapper {
  private readonly uiInput = createUiInput();
  private readonly intent = neutralIntent();
  private readonly held: ActionMap = createEmptyActionMap();
  private readonly pressed: ActionMap = createEmptyActionMap();
  /** Held when the last latch fell, and not let go of since. */
  private readonly blocked: ActionMap = createEmptyActionMap();
  private readonly waiting: Record<Edge, boolean> = {
    actionPrimary: false,
    actionSecondary: false,
    actionTertiary: false,
    cancel: false,
    triggerRight: false,
    triggerLeft: false,
  };
  private readonly repeatSec: Record<Direction, number> = { up: 0, down: 0, left: 0, right: 0 };
  private escapeDown = false;
  private moveX = 0;
  private moveY = 0;
  private aimX = 0;
  private aimY = 0;
  private hasPointer = false;
  private aimBy: "stick" | "mouse" | "steer" = "steer";
  private stickDeg = 0;
  private seenDevice: DeviceKind | null = null;
  private forcedDevice: DeviceKind | null = null;

  /** Call once per rendered frame, before stepping. */
  read(input: InputReader, dtSec: number, pointer: Readonly<Point> | null): void {
    const snapshot = input.getSnapshot();
    let active = false;
    for (const action of ACTIONS) {
      const down = snapshot.held[action];
      const tapped = snapshot.justPressed[action];
      if (!down) {
        this.blocked[action] = false;
      }
      const open = !this.blocked[action];
      this.held[action] = down && open;
      this.pressed[action] = tapped && open;
      active = active || down || tapped;
    }
    this.moveX = snapshot.moveX;
    this.moveY = snapshot.moveY;
    this.aimX = snapshot.aimX;
    this.aimY = snapshot.aimY;
    active = active || this.moveX !== 0 || this.moveY !== 0 || this.aimX !== 0 || this.aimY !== 0;

    // Escape is pause and cancel at once. It must never hop, leave a gun or feed a retreat.
    this.escapeDown = snapshot.held.pause;
    for (const edge of EDGES) {
      const spoiled = edge === "cancel" && (this.escapeDown || snapshot.justPressed.pause);
      this.waiting[edge] = this.waiting[edge] || (this.pressed[edge] && !spoiled);
    }

    this.readPointer(pointer);
    this.readDevice(input, snapshot.gamepadConnected, active);
    this.readAimMode();
    this.fillUi(dtSec);
  }

  get ui(): Readonly<UiInput> {
    return this.uiInput;
  }

  get device(): DeviceKind {
    return this.forcedDevice ?? this.seenDevice ?? "keyboardMouse";
  }

  get pausePressed(): boolean {
    return this.pressed.pause;
  }

  get escapePressed(): boolean {
    return this.pressed.pause && this.pressed.cancel;
  }

  get whistlePressed(): Exclude<WhistleId, "steady"> | null {
    return WHISTLES.find(([action]) => this.pressed[action])?.[1] ?? null;
  }

  get buildPressed(): boolean {
    return this.pressed.bumperRight;
  }

  get crewPressed(): boolean {
    return this.pressed.bumperLeft;
  }

  /**
   * What the captain should do in the next simulation step. Presses are handed over once, so the
   * second step of a slow frame sees only what is held.
   */
  takeIntent(gunWorld: Readonly<Point> | null, currentAimDeg: number): Readonly<CaptainIntent> {
    const { intent, waiting, held } = this;
    intent.moveX = this.moveX;
    intent.moveY = this.moveY;
    intent.aimDeg = gunWorld ? this.aimFrom(gunWorld, currentAimDeg) : null;
    intent.usePressed = waiting.actionPrimary;
    intent.workHeld = held.actionSecondary;
    intent.workPressed = waiting.actionSecondary;
    intent.specialPressed = waiting.actionTertiary;
    intent.hopPressed = waiting.cancel;
    intent.backHeld = held.cancel && !this.escapeDown;
    // Either trigger fires, which gives a keyboard without a mouse its E key.
    intent.fireHeld = held.triggerRight || held.triggerLeft;
    intent.firePressed = waiting.triggerRight || waiting.triggerLeft;
    this.dropPresses();
    return intent;
  }

  /** Forgets presses nobody stepped with, so they cannot go off later. */
  dropPresses(): void {
    for (const edge of EDGES) {
      this.waiting[edge] = false;
    }
  }

  /** Everything held right now is ignored until released, and so is the rest of this frame. */
  latch(input: InputReader): void {
    const { held, justPressed } = input.getSnapshot();
    for (const action of ACTIONS) {
      this.blocked[action] = held[action] || justPressed[action];
      this.held[action] = false;
      this.pressed[action] = false;
    }
    for (const direction of DIRECTIONS) {
      this.repeatSec[direction] = 0;
    }
    this.dropPresses();
    const { pointerX, pointerY } = this.uiInput;
    Object.assign(this.uiInput, createUiInput(), { pointerX, pointerY });
  }

  /** Shows one device's buttons whatever is in the player's hands. For screenshots. */
  setDeviceOverride(device: DeviceKind | null): void {
    this.forcedDevice = device;
  }

  reset(): void {
    for (const action of ACTIONS) {
      this.blocked[action] = false;
      this.held[action] = false;
      this.pressed[action] = false;
    }
    for (const direction of DIRECTIONS) {
      this.repeatSec[direction] = 0;
    }
    this.dropPresses();
    Object.assign(this.uiInput, createUiInput());
    this.escapeDown = false;
    this.moveX = 0;
    this.moveY = 0;
    this.aimX = 0;
    this.aimY = 0;
    this.hasPointer = false;
    this.aimBy = "steer";
    this.seenDevice = null;
    this.forcedDevice = null;
  }

  private readPointer(pointer: Readonly<Point> | null): void {
    const { uiInput } = this;
    uiInput.pointerMoved = false;
    if (!pointer) {
      return;
    }
    const moved = Math.hypot(pointer.x - uiInput.pointerX, pointer.y - uiInput.pointerY);
    if (this.hasPointer && moved <= POINTER_NUDGE_PX) {
      return;
    }
    // Where the pointer happened to be resting is not a movement.
    uiInput.pointerMoved = this.hasPointer;
    this.hasPointer = true;
    uiInput.pointerX = pointer.x;
    uiInput.pointerY = pointer.y;
  }

  private readDevice(input: InputReader, padConnected: boolean, active: boolean): void {
    const binding = input.getLastActiveBinding?.();
    const inUse: DeviceKind = (binding ? binding.kind === "gamepad" : padConnected)
      ? "gamepad"
      : "keyboardMouse";
    if (active) {
      this.seenDevice = inUse;
    } else if (this.uiInput.pointerMoved) {
      this.seenDevice = "keyboardMouse";
    } else {
      this.seenDevice ??= padConnected ? "gamepad" : inUse;
    }
  }

  /** The last thing that aimed keeps the aim: a stick, the mouse, or up and down. */
  private readAimMode(): void {
    if (this.aimX !== 0 || this.aimY !== 0) {
      this.aimBy = "stick";
      this.stickDeg = aimAngle(this.aimX, this.aimY);
    } else if (this.uiInput.pointerMoved) {
      this.aimBy = "mouse";
    } else if (Math.abs(this.moveY) > STEER_DEADZONE) {
      this.aimBy = "steer";
    }
  }

  private aimFrom(gun: Readonly<Point>, currentDeg: number): number | null {
    switch (this.aimBy) {
      case "stick":
        // A flick is followed to its end, even after the stick has sprung back.
        if (Math.abs(currentDeg - this.stickDeg) > AIM_SETTLED_DEG) {
          return this.stickDeg;
        }
        return null;
      case "mouse":
        return aimAngle(this.uiInput.pointerX - gun.x, this.uiInput.pointerY - gun.y);
      case "steer":
        return null;
    }
  }

  private fillUi(dtSec: number): void {
    const { uiInput, held, pressed } = this;
    for (const direction of DIRECTIONS) {
      uiInput[direction] = this.repeats(direction, dtSec);
    }
    uiInput.confirm = pressed.confirm;
    uiInput.cancel = pressed.cancel;
    uiInput.secondaryPressed = pressed.actionSecondary;
    uiInput.secondaryHeldSec = held.actionSecondary ? uiInput.secondaryHeldSec + dtSec : 0;
    uiInput.tertiary = pressed.actionTertiary;
    uiInput.tabLeft = pressed.bumperLeft;
    uiInput.tabRight = pressed.bumperRight;
    uiInput.modifierHeld = held.triggerLeft;
  }

  private repeats(direction: Direction, dtSec: number): boolean {
    if (this.pressed[direction]) {
      this.repeatSec[direction] = REPEAT_FIRST_SEC;
      return true;
    }
    if (!this.held[direction]) {
      return false;
    }
    this.repeatSec[direction] -= dtSec;
    if (this.repeatSec[direction] > 0) {
      return false;
    }
    this.repeatSec[direction] = REPEAT_NEXT_SEC;
    return true;
  }
}
