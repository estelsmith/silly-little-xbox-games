import { describe, expect, it } from "vitest";
import {
  createEmptyActionMap,
  type InputAction,
  type InputBinding,
  type InputReader,
  type InputSnapshot,
  mapGamepadToInput,
  mapKeysToInput,
} from "../../../shared/input.ts";
import type { CaptainIntent, Point, UiInput } from "../contracts.ts";
import { InputMapper } from "./inputMapper.ts";

const FRAME = 1 / 60;
const GUN: Point = { x: 400, y: 400 };

interface Hands {
  readonly held?: readonly InputAction[];
  readonly moveX?: number;
  readonly moveY?: number;
  readonly aimX?: number;
  readonly aimY?: number;
  readonly pointer?: Point | null;
}

/** Hands on a pad or keyboard, with presses worked out from one frame to the next. */
class Rig {
  readonly mapper = new InputMapper();
  binding: InputBinding = { kind: "gamepad", index: 0 };
  connected = true;
  private before = createEmptyActionMap();
  private snapshot: InputSnapshot = {
    held: createEmptyActionMap(),
    justPressed: createEmptyActionMap(),
    moveX: 0,
    moveY: 0,
    aimX: 0,
    aimY: 0,
    gamepadConnected: true,
  };
  readonly input: InputReader = {
    getSnapshot: () => this.snapshot,
    getLastActiveBinding: () => this.binding,
    isHeld: (action) => this.snapshot.held[action],
    justPressed: (action) => this.snapshot.justPressed[action],
  };

  frame(hands: Hands = {}, dtSec = FRAME): this {
    const held = createEmptyActionMap();
    for (const action of hands.held ?? []) {
      held[action] = true;
    }
    const justPressed = createEmptyActionMap();
    for (const action of Object.keys(held) as InputAction[]) {
      justPressed[action] = held[action] && !this.before[action];
    }
    this.before = held;
    this.snapshot = {
      held,
      justPressed,
      moveX: hands.moveX ?? 0,
      moveY: hands.moveY ?? 0,
      aimX: hands.aimX ?? 0,
      aimY: hands.aimY ?? 0,
      gamepadConnected: this.connected,
    };
    this.mapper.read(this.input, dtSec, hands.pointer ?? null);
    return this;
  }

  intent(gun: Point | null = null, aimDeg = 30): Readonly<CaptainIntent> {
    return this.mapper.takeIntent(gun, aimDeg);
  }
}

function keys(...codes: string[]): readonly InputAction[] {
  const { actions } = mapKeysToInput(new Set(codes));
  return (Object.keys(actions) as InputAction[]).filter((action) => actions[action]);
}

function padButtons(...pressed: number[]): readonly InputAction[] {
  const { actions } = mapGamepadToInput({
    connected: true,
    mapping: "standard",
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, (_, index) => ({
      pressed: pressed.includes(index),
      value: pressed.includes(index) ? 1 : 0,
    })),
  });
  return (Object.keys(actions) as InputAction[]).filter((action) => actions[action]);
}

describe("InputMapper: Escape and Menu", () => {
  it("knows Escape from the Menu button", () => {
    const rig = new Rig().frame({ held: keys("Escape") });
    expect(rig.mapper.pausePressed).toBe(true);
    expect(rig.mapper.escapePressed).toBe(true);
    const pad = new Rig().frame({ held: padButtons(9) });
    expect(pad.mapper.pausePressed).toBe(true);
    expect(pad.mapper.escapePressed).toBe(false);
  });

  it("never lets Escape hop, leave a gun or feed a retreat", () => {
    const rig = new Rig().frame({ held: keys("Escape") });
    expect(rig.intent()).toMatchObject({ hopPressed: false, backHeld: false });
    rig.frame({ held: keys("Escape") });
    expect(rig.intent()).toMatchObject({ hopPressed: false, backHeld: false });
  });

  it("lets B do all of that", () => {
    const rig = new Rig().frame({ held: ["cancel"] });
    expect(rig.intent()).toMatchObject({ hopPressed: true, backHeld: true });
    rig.frame({ held: ["cancel"] });
    expect(rig.intent()).toMatchObject({ hopPressed: false, backHeld: true });
  });
});

describe("InputMapper: one button, two meanings", () => {
  it("whistles with the d-pad without walking, and moves menu focus with it", () => {
    const rig = new Rig().frame({ held: padButtons(15) });
    expect(rig.mapper.whistlePressed).toBe("shipshape");
    expect(rig.intent()).toMatchObject({ moveX: 0, moveY: 0 });
    expect(rig.mapper.ui.right).toBe(true);
  });

  it("maps each whistle, and reports it for one frame only", () => {
    for (const [action, whistle] of [
      ["dpadUp", "allHands"],
      ["dpadRight", "shipshape"],
      ["dpadDown", "takeFive"],
      ["dpadLeft", "repel"],
    ] as const) {
      const rig = new Rig().frame({ held: [action] });
      expect(rig.mapper.whistlePressed).toBe(whistle);
      expect(rig.frame({ held: [action] }).mapper.whistlePressed).toBeNull();
    }
  });

  it("does not whistle when the stick moves", () => {
    const rig = new Rig().frame({ held: ["up", "right"], moveX: 0.8, moveY: -0.6 });
    expect(rig.mapper.whistlePressed).toBeNull();
    expect(rig.intent()).toMatchObject({ moveX: 0.8, moveY: -0.6 });
  });

  it("keeps the left click out of menus and the choose button out of the guns", () => {
    const click = new Rig().frame({ held: ["triggerRight"] });
    expect(click.mapper.ui.confirm).toBe(false);
    expect(click.intent()).toMatchObject({ firePressed: true, fireHeld: true, usePressed: false });
    const choose = new Rig().frame({ held: keys("Enter") });
    expect(choose.mapper.ui.confirm).toBe(true);
    expect(choose.intent()).toMatchObject({ usePressed: true, firePressed: false });
  });

  it("passes the undo chord and the right mouse button on as a modifier", () => {
    const { ui } = new Rig().frame({ held: ["triggerLeft", "actionSecondary"] }).mapper;
    expect(ui).toMatchObject({ modifierHeld: true, secondaryPressed: true });
  });

  it("offers build and crew on the bumpers", () => {
    const { mapper } = new Rig().frame({ held: padButtons(4, 5) });
    expect(mapper.buildPressed && mapper.crewPressed).toBe(true);
    expect(mapper.ui).toMatchObject({ tabLeft: true, tabRight: true });
  });
});

describe("InputMapper: firing", () => {
  it("fires with the click, with E and with either trigger, so a keyboard alone will do", () => {
    for (const held of [["triggerRight"] as const, keys("KeyE"), padButtons(6), padButtons(7)]) {
      const rig = new Rig().frame({ held });
      expect(rig.intent(GUN)).toMatchObject({ fireHeld: true, firePressed: true });
      rig.frame({ held });
      expect(rig.intent(GUN)).toMatchObject({ fireHeld: true, firePressed: false });
    }
  });
});

describe("InputMapper: repeats", () => {
  it("repeats a held direction after 280 ms, then every 90 ms", () => {
    const rig = new Rig();
    const at: number[] = [];
    for (let ms = 0; ms <= 480; ms += 10) {
      rig.frame({ held: ["down"] }, 0.01);
      if (rig.mapper.ui.down) {
        at.push(ms);
      }
    }
    expect(at).toEqual([0, 280, 370, 460]);
  });

  it("starts again after letting go", () => {
    const rig = new Rig().frame({ held: ["left"] }).frame();
    expect(rig.mapper.ui.left).toBe(false);
    expect(rig.frame({ held: ["left"] }).mapper.ui.left).toBe(true);
  });

  it("times how long the take-apart button is held", () => {
    const rig = new Rig();
    for (let i = 0; i < 30; i += 1) {
      rig.frame({ held: ["actionSecondary"] });
    }
    expect(rig.mapper.ui.secondaryHeldSec).toBeCloseTo(0.5);
    expect(rig.frame().mapper.ui.secondaryHeldSec).toBe(0);
  });
});

describe("InputMapper: the latch", () => {
  const everything: Hands = {
    held: ["confirm", "actionPrimary", "actionSecondary", "triggerRight", "cancel", "bumperRight"],
  };

  it("ignores whatever is held until it has been let go", () => {
    const rig = new Rig().frame(everything);
    rig.mapper.latch(rig.input);
    for (let i = 0; i < 3; i += 1) {
      expect(rig.mapper.buildPressed).toBe(false);
      expect(rig.mapper.ui).toMatchObject<Partial<UiInput>>({
        confirm: false,
        cancel: false,
        secondaryPressed: false,
        tabRight: false,
      });
      expect(rig.intent()).toMatchObject({
        usePressed: false,
        workHeld: false,
        hopPressed: false,
        backHeld: false,
        fireHeld: false,
        firePressed: false,
      });
      rig.frame(everything);
    }
    rig.frame().frame(everything);
    expect(rig.mapper.buildPressed).toBe(true);
    expect(rig.intent()).toMatchObject({ usePressed: true, fireHeld: true, workHeld: true });
  });

  it("releases one button at a time", () => {
    const rig = new Rig().frame({ held: ["triggerRight", "actionSecondary"] });
    rig.mapper.latch(rig.input);
    rig.frame({ held: ["triggerRight"] }).frame({ held: ["triggerRight", "actionSecondary"] });
    expect(rig.intent()).toMatchObject({ fireHeld: false, workHeld: true });
  });

  it("forgets presses that were still waiting for a step", () => {
    const rig = new Rig().frame({ held: ["triggerRight"] }).frame();
    rig.mapper.latch(rig.input);
    expect(rig.intent().firePressed).toBe(false);
  });

  it("leaves walking alone", () => {
    const rig = new Rig().frame({ held: ["right"], moveX: 1 });
    rig.mapper.latch(rig.input);
    expect(rig.intent().moveX).toBe(1);
  });
});

describe("InputMapper: presses and steps", () => {
  it("keeps a press through frames that run no step", () => {
    const rig = new Rig()
      .frame({ held: ["actionPrimary"] })
      .frame()
      .frame();
    expect(rig.intent().usePressed).toBe(true);
  });

  it("hands each press to one step only", () => {
    const rig = new Rig().frame({ held: ["triggerRight", "actionTertiary"] });
    expect(rig.intent()).toMatchObject({ firePressed: true, specialPressed: true });
    expect(rig.intent()).toMatchObject({
      firePressed: false,
      specialPressed: false,
      fireHeld: true,
    });
  });

  it("can drop presses nobody wants", () => {
    const rig = new Rig().frame({ held: ["actionSecondary"] });
    rig.mapper.dropPresses();
    expect(rig.intent()).toMatchObject({ workPressed: false, workHeld: true });
  });
});

describe("InputMapper: aiming", () => {
  it("does not aim without a gun", () => {
    expect(new Rig().frame({ aimX: 1, aimY: -1 }).intent(null).aimDeg).toBeNull();
  });

  it("points where the stick points, within the gun's reach", () => {
    expect(new Rig().frame({ aimX: 0.7, aimY: -0.7 }).intent(GUN).aimDeg).toBeCloseTo(45);
    expect(new Rig().frame({ aimX: 1, aimY: 1 }).intent(GUN).aimDeg).toBe(5);
    expect(new Rig().frame({ aimX: 0, aimY: -1 }).intent(GUN).aimDeg).toBe(80);
    expect(new Rig().frame({ aimX: -1, aimY: 0.1 }).intent(GUN).aimDeg).toBe(80);
  });

  it("finishes a flick after the stick springs back, then holds still", () => {
    const rig = new Rig().frame({ aimX: 0.7, aimY: -0.7 }).frame();
    expect(rig.intent(GUN, 30).aimDeg).toBeCloseTo(45);
    expect(rig.intent(GUN, 45).aimDeg).toBeNull();
  });

  it("follows the mouse once it has really moved", () => {
    const rig = new Rig().frame({ pointer: { x: 700, y: 300 } });
    expect(rig.intent(GUN).aimDeg).toBeNull();
    rig.frame({ pointer: { x: 700.5, y: 300 } });
    expect(rig.intent(GUN).aimDeg).toBeNull();
    rig.frame({ pointer: { x: 700, y: 100 } });
    expect(rig.intent(GUN).aimDeg).toBeCloseTo(45);
    rig.frame({ pointer: { x: 700, y: 100 } });
    expect(rig.intent({ x: 400, y: 100 }).aimDeg).toBe(5);
  });

  it("ignores a resting mouse after the stick has aimed", () => {
    const rig = new Rig()
      .frame({ pointer: { x: 10, y: 10 } })
      .frame({ pointer: { x: 700, y: 100 } })
      .frame({ pointer: { x: 700, y: 100 }, aimX: 1, aimY: -0.2 })
      .frame({ pointer: { x: 700, y: 100 } });
    expect(rig.intent(GUN).aimDeg).toBeCloseTo(11.3, 1);
  });

  it("gives up and down the last word when they are used", () => {
    const rig = new Rig()
      .frame({ pointer: { x: 10, y: 10 } })
      .frame({ pointer: { x: 700, y: 100 } })
      .frame({ pointer: { x: 700, y: 100 }, moveY: -1 });
    expect(rig.intent(GUN)).toMatchObject({ aimDeg: null, moveY: -1 });
    rig.frame({ pointer: { x: 700, y: 100 } });
    expect(rig.intent(GUN).aimDeg).toBeNull();
  });
});

describe("InputMapper: which device", () => {
  it("starts with whatever is connected", () => {
    expect(new Rig().frame().mapper.device).toBe("gamepad");
    const rig = new Rig();
    rig.connected = false;
    rig.binding = { kind: "keyboard-mouse" };
    expect(rig.frame().mapper.device).toBe("keyboardMouse");
  });

  it("follows the hands: mouse movement, keys, then the pad", () => {
    const rig = new Rig().frame({ pointer: { x: 0, y: 0 } });
    expect(rig.frame({ pointer: { x: 30, y: 0 } }).mapper.device).toBe("keyboardMouse");
    expect(rig.frame({ pointer: { x: 30, y: 0 } }).mapper.device).toBe("keyboardMouse");
    expect(rig.frame({ moveX: 0.6 }).mapper.device).toBe("gamepad");
    rig.binding = { kind: "keyboard-mouse" };
    expect(rig.frame({ held: ["confirm"] }).mapper.device).toBe("keyboardMouse");
  });

  it("can be told what to show, and forgets it on reset", () => {
    const rig = new Rig().frame();
    rig.mapper.setDeviceOverride("keyboardMouse");
    expect(rig.frame({ moveX: 1 }).mapper.device).toBe("keyboardMouse");
    rig.mapper.reset();
    expect(rig.frame().mapper.device).toBe("gamepad");
  });

  it("works with a reader that cannot name its device", () => {
    const mapper = new InputMapper();
    const held = createEmptyActionMap();
    mapper.read(
      {
        getSnapshot: () => ({
          held,
          justPressed: held,
          moveX: 1,
          moveY: 0,
          aimX: 0,
          aimY: 0,
          gamepadConnected: false,
        }),
        isHeld: () => false,
        justPressed: () => false,
      },
      FRAME,
      null,
    );
    expect(mapper.device).toBe("keyboardMouse");
  });

  it("starts clean after a reset", () => {
    const rig = new Rig().frame({ held: ["triggerRight", "pause"], moveX: 1 });
    rig.mapper.reset();
    expect(rig.mapper.pausePressed).toBe(false);
    expect(rig.intent()).toMatchObject({ firePressed: false, fireHeld: false, moveX: 0 });
  });
});
