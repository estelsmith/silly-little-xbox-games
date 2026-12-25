import type { Actor, Engine, Scene, SceneActivationContext } from "excalibur";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installCanvasMock } from "../../../../tests/helpers/canvasMock.ts";
import { DebugRegistry, type GameDebugHandle } from "../../../shared/debug.ts";
import {
  createEmptyActionMap,
  type InputAction,
  type InputBinding,
  type InputReader,
  type RumbleOptions,
} from "../../../shared/input.ts";
import { createTextureEngine } from "../art/testTextures.ts";
import type { CaptainIntent, GameState, PhaseId } from "../contracts.ts";
import { createTidewrackRascalsScene } from "../index.ts";
import { POSE_IDS } from "../simulation/poses.ts";
import { countHoles } from "../simulation/water.ts";
import { Bot, COMPETENT, GOOD } from "../simulation/testBots.ts";
import { loadRecords, loadRun, saveRun } from "../storage.ts";

const FRAME_MS = 1000 / 60;
const RUN_KEY = "silly-little-xbox-games:tidewrack-rascals:run:v1";

interface Hands {
  readonly held?: readonly InputAction[];
  readonly moveX?: number;
  readonly moveY?: number;
  readonly aimX?: number;
  readonly aimY?: number;
}

/** The scene on a fake engine, with a pad, a mouse and a debug registry within reach. */
class Stage {
  readonly debug = new DebugRegistry();
  readonly launcher = vi.fn();
  readonly rumble = vi.fn<(options: RumbleOptions) => void>();
  readonly sounds = { playMove: vi.fn(), playConfirm: vi.fn(), playBack: vi.fn() };
  readonly canvas = { style: { cursor: "default" } };
  readonly mouse = { lastScreenPos: { x: 0, y: 0 } };
  readonly engine = {
    drawWidth: 1280,
    drawHeight: 720,
    canvas: this.canvas,
    input: { pointers: { primary: this.mouse } },
    stats: { currFrame: { actors: { killed: 0 } } },
  } as unknown as Engine;
  binding: InputBinding = { kind: "gamepad", index: 0 };
  pads: number[] = [0];
  private held = createEmptyActionMap();
  private justPressed = createEmptyActionMap();
  private hands: Hands = {};
  readonly input: InputReader = {
    getSnapshot: () => ({
      held: this.held,
      justPressed: this.justPressed,
      moveX: this.hands.moveX ?? 0,
      moveY: this.hands.moveY ?? 0,
      aimX: this.hands.aimX ?? 0,
      aimY: this.hands.aimY ?? 0,
      gamepadConnected: this.pads.length > 0,
    }),
    getConnectedGamepadIndices: () => this.pads,
    getLastActiveBinding: () => this.binding,
    isHeld: (action) => this.held[action],
    justPressed: (action) => this.justPressed[action],
    rumble: this.rumble,
  };
  readonly scene: Scene;

  constructor() {
    this.scene = createTidewrackRascalsScene({
      input: this.input,
      returnToLauncher: this.launcher,
      debug: this.debug,
      getAudioContext: () => null,
      uiSounds: this.sounds,
    });
    Object.defineProperty(this.scene, "engine", { configurable: true, value: this.engine });
    this.scene.onInitialize(this.engine);
    this.activate();
  }

  activate(): void {
    this.scene.onActivate({ engine: this.engine } as SceneActivationContext<unknown>);
  }

  leave(): void {
    this.scene.onDeactivate({ engine: this.engine } as SceneActivationContext);
  }

  frame(hands: Hands = {}, elapsedMs = FRAME_MS): void {
    const held = createEmptyActionMap();
    const justPressed = createEmptyActionMap();
    for (const action of hands.held ?? []) {
      justPressed[action] = !this.held[action];
      held[action] = true;
    }
    this.held = held;
    this.justPressed = justPressed;
    this.hands = hands;
    this.scene.onPreUpdate(this.engine, elapsedMs);
    this.scene.onPostUpdate(this.engine, elapsedMs);
  }

  frames(count: number, hands: Hands = {}): void {
    for (let i = 0; i < count; i += 1) {
      this.frame(hands);
    }
  }

  /** Presses, lets go, and waits out any resume guard. */
  tap(...held: readonly InputAction[]): void {
    this.frame({ held });
    this.frames(3);
  }

  /** The live game, to read. Tests change it only through input or the debug handle. */
  get game(): GameState {
    return (this.scene as unknown as { readonly game: GameState }).game;
  }

  get handle(): GameDebugHandle {
    const active = this.debug.getActive();
    if (!active) {
      throw new Error("no debug handle");
    }
    return active;
  }

  state(): Record<string, unknown> {
    return this.handle.getState();
  }

  act(name: string, ...args: unknown[]): unknown {
    return this.handle.actions?.[name]?.(...args);
  }
}

const CHOOSE: readonly InputAction[] = ["confirm", "actionPrimary"];
const ESCAPE: readonly InputAction[] = ["pause", "cancel"];

/** What a player's hands do to carry out a bot's wishes. */
function handsFor(intent: Readonly<CaptainIntent>): Hands {
  const wishes: readonly (readonly [boolean, InputAction])[] = [
    [intent.usePressed, "actionPrimary"],
    [intent.workHeld || intent.workPressed, "actionSecondary"],
    [intent.specialPressed, "actionTertiary"],
    [intent.hopPressed, "cancel"],
    [intent.firePressed, "triggerRight"],
  ];
  const rad = ((intent.aimDeg ?? 0) * Math.PI) / 180;
  return {
    held: wishes.filter(([wanted]) => wanted).map(([, action]) => action),
    moveX: intent.moveX,
    moveY: intent.moveY,
    ...(intent.aimDeg !== null && { aimX: Math.cos(rad), aimY: -Math.sin(rad) }),
  };
}

let restoreCanvas: () => void;
let store: Map<string, string>;

beforeEach(() => {
  restoreCanvas = installCanvasMock();
  store = new Map();
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  restoreCanvas();
});

describe("a voyage played with the controls alone", () => {
  /** Presses its way through menus and hands play to a bot, until something ends the watch. */
  function play(stage: Stage, bot: Bot, done: (stage: Stage) => boolean, maxFrames = 60_000): void {
    for (let i = 0; i < maxFrames && !done(stage); i += 1) {
      const { game } = stage;
      const released = i % 2 === 1;
      let hands: Hands;
      switch (game.phase) {
        case "title":
        case "oddity":
        case "chart":
          hands = released ? {} : { held: CHOOSE };
          break;
        case "harbour": {
          // Pay (short, if need be), then walk along to Cast Off.
          const { focus } = stage.state();
          const due = game.harbour?.shareOut === "due";
          const poor = due && game.run.pips < game.run.crew.length * 5;
          hands = released
            ? {}
            : due
              ? { held: poor && i % 4 === 0 ? ["down"] : CHOOSE }
              : { held: focus === 4 ? CHOOSE : ["right"] };
          break;
        }
        default: {
          hands = handsFor(bot.play(structuredClone(game), []));
        }
      }
      stage.frame(hands, 50);
    }
  }

  it.each([3, 4])(
    "sails from title to result through real input, with bot %i",
    (seed) => {
      vi.spyOn(Math, "random").mockReturnValue(seed / 100);
      const stage = new Stage();
      const seen = new Set<PhaseId>();
      let column = 0;
      play(stage, new Bot(GOOD, seed), ({ game }) => {
        seen.add(game.phase);
        // I1: the voyage only ever goes forward.
        if (game.phase !== "title") {
          expect(game.run.columnIndex).toBeGreaterThanOrEqual(column);
          column = game.run.columnIndex;
        }
        return game.phase === "result";
      });
      expect(stage.game.phase).toBe("result");
      expect([...seen]).toEqual(
        expect.arrayContaining(["title", "harbour", "chart", "sailing", "fight", "result"]),
      );
      expect(loadRecords().bestScore).toBe(stage.game.result?.score);
      expect(loadRun()).toBeNull();
      // One press starts the next voyage, once there has been time to see the page.
      stage.tap(...CHOOSE);
      expect(stage.game.phase).toBe("result");
      stage.frames(65);
      stage.tap(...CHOOSE);
      expect(stage.game.phase).toBe("harbour");
    },
    60_000,
  );

  it("reaches every kind of place from a pose and keeps going", () => {
    const stage = new Stage();
    for (const pose of POSE_IDS) {
      expect(stage.act("showPose", pose)).toBe(true);
      stage.debug.invoke("freezeSim", false);
      const bot = new Bot(COMPETENT, 1);
      for (let i = 0; i < 120; i += 1) {
        stage.frame(handsFor(bot.play(structuredClone(stage.game), [])));
      }
      expect(stage.state()["raftProblem"]).toBeNull();
    }
    expect(store.has(RUN_KEY)).toBe(false);
  });
});

describe("steps", () => {
  function sailing(): Stage {
    const stage = new Stage();
    stage.act("startGame", 5);
    stage.act("command", { type: "castOff" });
    stage.act("command", { type: "chooseNode", index: 0 });
    stage.frames(1);
    return stage;
  }

  it("takes exactly one on every 60 Hz frame, however it wobbles", () => {
    const stage = sailing();
    const before = stage.game.run.elapsedSec;
    for (let i = 0; i < 60; i += 1) {
      stage.frame({}, i % 2 === 0 ? 15.5 : 17.9);
    }
    expect(stage.game.run.elapsedSec - before).toBeCloseTo(1);
  });

  it("keeps time on a 144 Hz screen, and loses no press between steps", () => {
    const stage = sailing();
    const before = stage.game.run.elapsedSec;
    for (let i = 0; i < 144; i += 1) {
      stage.frame({}, 1000 / 144);
    }
    expect(stage.game.run.elapsedSec - before).toBeCloseTo(1, 1);
    const fired = stage.game.captain.hook;
    stage.frame({ held: ["triggerRight"] }, 1);
    stage.frame({}, 1);
    expect(fired.active).toBe(false);
    stage.frame({}, 16);
    expect(stage.game.captain.hook.active).toBe(true);
  });

  it("slows down rather than leaping when a frame is very long", () => {
    const stage = sailing();
    const before = stage.game.run.elapsedSec;
    stage.frame({}, 900);
    expect(stage.game.run.elapsedSec - before).toBeCloseTo(3 / 60);
    stage.frame({}, FRAME_MS);
    expect(stage.game.run.elapsedSec - before).toBeCloseTo(4 / 60);
  });
});

describe("raft controls", () => {
  it("whistles, builds and reads crew cards without tripping over itself", () => {
    const stage = new Stage();
    stage.act("showPose", "sailing");
    stage.debug.invoke("freezeSim", false);
    stage.frame();
    const { cell } = stage.game.captain.walker;
    stage.tap("dpadUp", "up");
    expect(stage.state()).toMatchObject({ whistle: "allHands", overlay: "none" });
    expect(stage.game.captain.walker.cell).toBe(cell);

    stage.tap("bumperRight");
    expect(stage.state()["overlay"]).toBe("build");
    stage.tap(...ESCAPE);
    expect(stage.state()).toMatchObject({ overlay: "none", isPaused: false });
    stage.tap("bumperLeft");
    expect(stage.state()["overlay"]).toBe("crew");
    stage.tap("cancel");
    expect(stage.state()).toMatchObject({ overlay: "none", isPaused: false });
  });

  it("does not turn the button that opened the builder into a part change", () => {
    const stage = new Stage();
    stage.act("showPose", "sailing");
    stage.debug.invoke("freezeSim", false);
    stage.frames(2);
    stage.frames(40, { held: ["bumperRight"] });
    expect(stage.state()["overlay"]).toBe("build");
    const parts = stage.state()["partCount"];
    stage.frames(3);
    expect(stage.state()["partCount"]).toBe(parts);
  });

  it("builds only while sailing", () => {
    const stage = new Stage();
    stage.act("showPose", "fight");
    stage.debug.invoke("freezeSim", false);
    stage.frame();
    stage.tap("bumperRight");
    expect(stage.state()["overlay"]).toBe("none");
  });

  it("aims at the mouse and shows the pointer only at a gun", () => {
    const stage = new Stage();
    stage.pads = [];
    stage.binding = { kind: "keyboard-mouse" };
    stage.act("showPose", "fight");
    stage.debug.invoke("freezeSim", false);
    stage.frame({ held: ["down"] });
    expect(stage.game.captain.stationPartId).toBeGreaterThanOrEqual(0);
    expect(stage.canvas.style.cursor).toBe("default");
    stage.mouse.lastScreenPos = { x: 500, y: 40 };
    stage.frames(30);
    const high = stage.game.captain.aimDeg;
    stage.mouse.lastScreenPos = { x: 1200, y: 380 };
    stage.frames(30);
    expect(stage.game.captain.aimDeg).toBeLessThan(high - 20);
    stage.tap("cancel");
    expect(stage.game.captain.stationPartId).toBe(-1);
    expect(stage.canvas.style.cursor).toBe("none");
  });

  it("rumbles for the captain's shots and for holes, but only on a pad", () => {
    const stage = new Stage();
    stage.act("showPose", "fight");
    stage.debug.invoke("freezeSim", false);
    for (let i = 0; i < 200 && stage.rumble.mock.calls.length === 0; i += 1) {
      stage.frame({ held: ["triggerRight"] });
    }
    expect(stage.rumble).toHaveBeenCalledWith(expect.objectContaining({ durationMs: 60 }));
    stage.rumble.mockClear();
    stage.act("damagePart", 0, 500);
    expect(stage.rumble).toHaveBeenCalledWith(expect.objectContaining({ durationMs: 140 }));
    stage.rumble.mockClear();
    stage.act("setInputMode", "keyboardMouse");
    stage.act("damagePart", 1, 500);
    expect(countHoles(stage.game.run.raft)).toBeGreaterThan(1);
    expect(stage.rumble).not.toHaveBeenCalled();
  });
});

function fighting(): Stage {
  const stage = new Stage();
  stage.act("showPose", "fight");
  stage.debug.invoke("freezeSim", false);
  stage.frame();
  return stage;
}

describe("menus after play", () => {
  it("do not take the last blow of a fight for a choice", () => {
    const stage = fighting();
    stage.debug.invoke("winEncounter");
    expect(stage.game.phase).toBe("chart");
    for (let i = 0; i < 5; i += 1) {
      stage.tap(...CHOOSE);
    }
    expect(stage.game.phase).toBe("chart");
    stage.frames(30);
    stage.tap(...CHOOSE);
    expect(stage.game.phase).toBe("sailing");
  });

  it("keep their quiet time through one slow frame", () => {
    const stage = fighting();
    stage.debug.invoke("winEncounter");
    stage.frame({}, 199);
    // 0.4 s of the 0.5 must be left.
    stage.frames(24);
    stage.tap(...CHOOSE);
    expect(stage.game.phase).toBe("chart");
    stage.frames(10);
    stage.tap(...CHOOSE);
    expect(stage.game.phase).toBe("sailing");
  });

  it("answer at once when they follow another menu", () => {
    const stage = new Stage();
    stage.tap(...CHOOSE);
    expect(stage.game.phase).toBe("harbour");
    stage.act("command", { type: "castOff" });
    stage.frames(2);
    stage.tap(...CHOOSE);
    expect(stage.game.phase).toBe("sailing");
  });
});

describe("pausing", () => {
  it("stops the game on Escape and starts it again", () => {
    const stage = fighting();
    expect(stage.canvas.style.cursor).toBe("none");
    stage.tap(...ESCAPE);
    expect(stage.state()["isPaused"]).toBe(true);
    expect(stage.canvas.style.cursor).toBe("default");
    const { elapsedSec } = stage.game.run;
    stage.frames(10);
    expect(stage.game.run.elapsedSec).toBe(elapsedSec);
    stage.tap(...ESCAPE);
    expect(stage.state()["isPaused"]).toBe(false);
    expect(stage.game.run.elapsedSec).toBeGreaterThan(elapsedSec);
    expect(stage.canvas.style.cursor).toBe("none");
  });

  it("does not leave the gun with the B that resumed", () => {
    const stage = fighting();
    const { stationPartId } = stage.game.captain;
    expect(stationPartId).toBeGreaterThanOrEqual(0);
    stage.tap("pause");
    stage.frames(30, { held: ["cancel"] });
    expect(stage.state()["isPaused"]).toBe(false);
    expect(stage.game.captain.stationPartId).toBe(stationPartId);
    expect(stage.game.duel?.retreatHoldSec).toBe(0);
  });

  it("does not fire with the A or the click that resumed", () => {
    const stage = fighting();
    const shots = stage.game.run.tally.shotsFired;
    stage.tap("pause");
    stage.frame({ held: [...CHOOSE, "triggerRight"] });
    stage.frame({ held: [...CHOOSE, "triggerRight"] });
    expect(stage.state()["isPaused"]).toBe(false);
    stage.frame({ held: [...CHOOSE, "triggerRight"] });
    expect(stage.game.captain.stationPartId).toBeGreaterThanOrEqual(0);
    expect(stage.game.run.tally.shotsFired).toBe(shots);
  });

  it("sounds each selection, by button or by mouse, and only when it changes", () => {
    const stage = fighting();
    const { playMove, playConfirm, playBack } = stage.sounds;
    const buttonAt = (x: number): Actor => {
      const found = stage.scene.actors.find((actor) => actor.pos.x === x && actor.pos.y === 582);
      if (!found) {
        throw new Error(`no pause button at ${String(x)}`);
      }
      return found;
    };
    const hover = (x: number): void => {
      buttonAt(x).emit("pointerenter", {} as never);
    };
    const [resumeX, launcherX] = [500, 780];

    hover(launcherX);
    stage.tap(...ESCAPE);
    playMove.mockClear();
    playConfirm.mockClear();
    playBack.mockClear();

    hover(resumeX);
    expect(playMove).not.toHaveBeenCalled();
    hover(launcherX);
    expect(playMove).toHaveBeenCalledTimes(1);
    hover(launcherX);
    expect(playMove).toHaveBeenCalledTimes(1);
    stage.tap("left");
    expect(playMove).toHaveBeenCalledTimes(2);
    expect(playConfirm).not.toHaveBeenCalled();

    // Left moved back to Resume, so A resumes.
    stage.tap(...CHOOSE);
    expect(playConfirm).toHaveBeenCalledTimes(1);
    expect(stage.state()["isPaused"]).toBe(false);

    stage.tap(...ESCAPE);
    stage.tap(...ESCAPE);
    expect(playBack).toHaveBeenCalledTimes(1);
  });

  it("returns to the launcher from its second button", () => {
    const stage = fighting();
    stage.tap(...ESCAPE);
    stage.tap("right");
    expect(stage.launcher).not.toHaveBeenCalled();
    stage.tap(...CHOOSE);
    expect(stage.launcher).toHaveBeenCalledTimes(1);
  });

  it("closes a stall with Escape, then pauses with the next one", () => {
    const stage = new Stage();
    stage.act("showPose", "harbour");
    stage.act("openStall", "larder");
    stage.frame();
    stage.tap(...ESCAPE);
    expect(stage.state()["isPaused"]).toBe(false);
    stage.tap(...ESCAPE);
    expect(stage.state()["isPaused"]).toBe(true);
  });

  it("pauses the chart on Escape, and an open builder on Menu alone", () => {
    const stage = new Stage();
    stage.act("showPose", "chart");
    stage.frame();
    stage.tap(...ESCAPE);
    expect(stage.state()["isPaused"]).toBe(true);
    stage.act("showPose", "build");
    stage.frame();
    expect(stage.state()["isPaused"]).toBe(false);
    stage.tap("pause");
    expect(stage.state()).toMatchObject({ isPaused: true, overlay: "build" });
  });

  it("pauses when the pad in use is pulled out during play", () => {
    const stage = fighting();
    stage.pads = [];
    stage.frame();
    expect(stage.state()["isPaused"]).toBe(true);
  });

  it("carries on when a pad nobody is using is pulled out, or none is in play", () => {
    const stage = fighting();
    stage.binding = { kind: "keyboard-mouse" };
    stage.frame({ held: ["down"] });
    stage.pads = [];
    stage.frame();
    expect(stage.state()["isPaused"]).toBe(false);
    const ashore = new Stage();
    ashore.pads = [];
    ashore.frame();
    expect(ashore.state()["isPaused"]).toBe(false);
  });
});

describe("saving", () => {
  function toChart(stage: Stage): void {
    stage.act("startGame", 9);
    stage.act("command", { type: "castOff" });
  }

  it("saves when the chart opens and offers to carry on after a visit to the launcher", () => {
    const stage = new Stage();
    toChart(stage);
    stage.debug.invoke("pips", 77);
    stage.act("command", { type: "chooseNode", index: 0 });
    stage.debug.invoke("skipLeg");
    stage.debug.invoke("winEncounter");
    const { columnIndex, pips } = stage.game.run;
    expect(stage.game.phase).toBe("chart");
    expect(columnIndex).toBe(1);
    // Leaving half way through the next leg goes back to that chart.
    stage.act("command", { type: "chooseNode", index: 0 });
    stage.debug.invoke("pips", 500);
    stage.leave();
    stage.activate();
    expect(stage.game.phase).toBe("title");
    stage.frames(2);
    stage.tap(...CHOOSE);
    expect(stage.game.phase).toBe("chart");
    expect(stage.game.run).toMatchObject({ columnIndex, pips });
  });

  it("asks twice before a new voyage replaces a saved one", () => {
    const stage = new Stage();
    toChart(stage);
    stage.act("command", { type: "toTitle" });
    stage.frames(2);
    stage.act("setFocus", 1);
    stage.tap(...CHOOSE);
    expect(stage.game.phase).toBe("title");
    expect(loadRun()).not.toBeNull();
    stage.tap(...CHOOSE);
    expect(stage.game.phase).toBe("harbour");
    expect(loadRun()).toBeNull();
  });

  it("keeps a Cork spent when the player leaves from the quay it washed them up at", () => {
    const stage = new Stage();
    toChart(stage);
    stage.act("command", { type: "chooseNode", index: 0 });
    stage.game.run.water = 130;
    stage.frame();
    expect(stage.state()).toMatchObject({ phase: "harbour", corks: 2 });
    stage.leave();
    stage.activate();
    stage.frames(2);
    stage.tap(...CHOOSE);
    expect(stage.state()).toMatchObject({ phase: "harbour", corks: 2 });
    stage.act("command", { type: "castOff" });
    expect(loadRun()).toMatchObject({ isAshore: false, corks: 2 });
  });

  it("keeps a Cork spent on the way to a harbour too, and the harbour still ahead", () => {
    const stage = new Stage();
    toChart(stage);
    for (let column = 0; column < 2; column += 1) {
      stage.act("command", { type: "chooseNode", index: 0 });
      stage.debug.invoke("skipLeg");
      stage.debug.invoke("winEncounter");
    }
    expect(loadRun()).toMatchObject({ corks: 3, columnIndex: 2 });
    stage.act("command", { type: "chooseNode", index: 0 });
    stage.game.run.water = 130;
    stage.frame();
    expect(stage.state()).toMatchObject({ phase: "harbour", corks: 2 });
    expect(loadRun()).toMatchObject({ corks: 2, isAshore: true });
    stage.leave();
    stage.activate();
    stage.frames(2);
    stage.tap(...CHOOSE);
    expect(stage.state()).toMatchObject({ phase: "harbour", corks: 2, columnIndex: 2 });
    stage.act("command", { type: "castOff" });
    expect(stage.state()).toMatchObject({ phase: "chart", corks: 2, columnIndex: 2 });
    expect(loadRun()).toMatchObject({ corks: 2, columnIndex: 2, isAshore: false });
  });

  it("sails on from a harbour it was washed into without asking for it twice", () => {
    const stage = new Stage();
    toChart(stage);
    stage.game.run.columnIndex = 2;
    stage.act("command", { type: "chooseNode", index: 0 });
    stage.game.run.water = 130;
    stage.frame();
    expect(stage.game.harbour).toMatchObject({ washedUp: false, shareOut: "due" });
    stage.act("command", { type: "payCrew", full: false });
    stage.act("command", { type: "castOff" });
    expect(stage.state()).toMatchObject({ phase: "chart", corks: 2, columnIndex: 3 });
    expect(loadRun()).toMatchObject({ corks: 2, columnIndex: 3, isAshore: false });
  });

  /** Leaves from the quay, comes back and continues: the Cork must still be gone. */
  function expectCorkSpent(stage: Stage, columnIndex: number): void {
    const washedUp = { phase: "harbour", corks: 2, columnIndex };
    expect(stage.state()).toMatchObject(washedUp);
    stage.leave();
    stage.activate();
    stage.frames(2);
    stage.tap(...CHOOSE);
    expect(stage.state()).toMatchObject(washedUp);
  }

  it("keeps a Cork spent in a fight, or to a brawl that filled the raft", () => {
    for (const boarding of [false, true]) {
      const stage = new Stage();
      toChart(stage);
      const node = stage.game.run.chart[0]?.nodes[0];
      Object.assign(node ?? {}, { kind: "fight", danger: 1, rival: "gulls", oddity: null });
      stage.act("command", { type: "chooseNode", index: 0 });
      stage.debug.invoke("skipLeg");
      expect(stage.game.phase).toBe("fight");
      if (boarding) {
        stage.act("setNerve", 1);
        stage.frame({ held: ["actionTertiary"] });
        const captain = stage.game.brawl?.fighters.find((fighter) => fighter.isCaptain);
        expect(captain).toBeDefined();
        Object.assign(captain ?? {}, { out: true });
      }
      stage.game.run.water = boarding ? 95 : 130;
      stage.frames(2);
      expectCorkSpent(stage, 1);
    }
  });

  it("keeps a Cork spent in the finale", () => {
    const stage = new Stage();
    toChart(stage);
    stage.game.run.columnIndex = 9;
    stage.act("command", { type: "chooseNode", index: 0 });
    stage.debug.invoke("skipLeg");
    expect(stage.game.phase).toBe("finale");
    stage.game.run.water = 130;
    stage.frame();
    expectCorkSpent(stage, 9);
  });

  it("clears the save and keeps the records when a voyage ends", () => {
    const stage = new Stage();
    toChart(stage);
    expect(loadRun()).not.toBeNull();
    stage.debug.invoke("triggerVictory");
    expect(loadRun()).toBeNull();
    expect(loadRecords()).toEqual({ bestScore: stage.state()["score"], voyagesWon: 1 });
  });

  it("never lets a showcase pose near the save", () => {
    const stage = new Stage();
    toChart(stage);
    const saved = store.get(RUN_KEY);
    for (const pose of ["chart", "won", "lost"]) {
      stage.act("showPose", pose);
      stage.frame();
    }
    stage.debug.invoke("triggerGameOver");
    expect(store.get(RUN_KEY)).toBe(saved);
    expect(loadRecords().bestScore).toBe(0);
  });

  it("plays on when nothing can be stored", () => {
    vi.stubGlobal("window", {
      get localStorage(): never {
        throw new Error("blocked");
      },
    });
    const stage = new Stage();
    toChart(stage);
    expect(stage.game.phase).toBe("chart");
    stage.leave();
    stage.activate();
    stage.frames(2);
    stage.tap(...CHOOSE);
    expect(stage.game.phase).toBe("chart");
  });

  it("shrugs off a damaged save", () => {
    store.set(RUN_KEY, '{"columnIndex":3,"raft":');
    const stage = new Stage();
    stage.frames(2);
    stage.tap(...CHOOSE);
    expect(stage.game.phase).toBe("harbour");
  });

  it("remembers settings changed on the title", () => {
    const stage = new Stage();
    stage.frames(2);
    for (let i = 0; i < 9 && stage.state()["focus"] !== 3; i += 1) {
      stage.tap("down");
    }
    stage.tap("left");
    const kept = store.get("silly-little-xbox-games:tidewrack-rascals:settings:v1");
    stage.leave();
    expect(kept).toBeDefined();
    expect(new Stage().state()["phase"]).toBe("title");
    expect(store.get("silly-little-xbox-games:tidewrack-rascals:settings:v1")).toBe(kept);
  });
});

describe("rules that must hold through the scene", () => {
  it("I9: a crew with nothing at all can still pay and leave", () => {
    const stage = new Stage();
    stage.act("startGame", 2);
    stage.act("command", { type: "castOff" });
    for (let column = 0; column < 2; column += 1) {
      stage.act("command", { type: "chooseNode", index: 0 });
      stage.debug.invoke("skipLeg");
      stage.debug.invoke("winEncounter");
    }
    stage.act("command", { type: "chooseNode", index: 0 });
    stage.debug.invoke("skipLeg");
    expect(stage.game.phase).toBe("harbour");
    stage.debug.invoke("pips", 0);
    stage.debug.invoke("scrap", 0);
    expect(stage.act("command", { type: "castOff" })).toBe(false);
    expect(stage.act("command", { type: "payCrew", full: false })).toBe(true);
    expect(stage.act("command", { type: "castOff" })).toBe(true);
    expect(stage.state()).toMatchObject({ phase: "chart", region: 2, columnIndex: 3 });
  });

  it("I12: the finale remembers its stage after a wash-up", () => {
    const stage = new Stage();
    stage.act("startGame", 2);
    stage.game.run.columnIndex = 9;
    stage.act("command", { type: "castOff" });
    stage.act("command", { type: "chooseNode", index: 0 });
    stage.debug.invoke("skipLeg");
    expect(stage.game.phase).toBe("finale");
    expect(stage.act("setFinaleStage", 2)).toBe(true);
    stage.game.run.water = 130;
    stage.frame();
    expect(stage.state()).toMatchObject({ phase: "harbour", corks: 2, finaleStage: 2 });
    stage.act("command", { type: "castOff" });
    stage.act("command", { type: "chooseNode", index: 0 });
    stage.debug.invoke("skipLeg");
    expect(stage.state()).toMatchObject({ phase: "finale", finaleStage: 2 });
  });
});

describe("the debug handle", () => {
  it("shows every pose, frozen", () => {
    const stage = new Stage();
    for (const pose of POSE_IDS) {
      expect(stage.act("showPose", pose)).toBe(true);
      const before = JSON.stringify(stage.game);
      stage.frames(3, { moveX: 1 });
      expect(JSON.stringify(stage.game)).toBe(before);
      expect(stage.state()["isSimFrozen"]).toBe(true);
    }
    stage.act("showPose", "dig");
    expect(stage.state()).toMatchObject({ phase: "dig", digCarried: 2 });
    expect((stage.state()["captain"] as { x: number }).x).toBe(928);
    stage.act("showPose", "fight");
    expect(stage.state()).toMatchObject({ holedCount: 1, region: 2 });
    stage.act("showPose", "finale3");
    expect(stage.state()["finaleStage"]).toBe(2);
    expect(() => JSON.stringify(stage.state())).not.toThrow();
  });

  it("steps by hand while frozen", () => {
    const stage = new Stage();
    stage.act("showPose", "sailing");
    const { elapsedSec } = stage.game.run;
    stage.debug.invoke("stepFrame");
    stage.act("stepFrames", 59);
    expect(stage.game.run.elapsedSec - elapsedSec).toBeCloseTo(1);
    // Stepping stops where there is nothing left to step.
    stage.act("stepFrames", 3600);
    expect(stage.state()["phase"]).not.toBe("sailing");
  });

  it("starts again from seed 1 and keeps the panel's pause", () => {
    const stage = new Stage();
    stage.act("showPose", "fight");
    stage.debug.invoke("togglePause");
    expect(stage.state()["isPaused"]).toBe(true);
    stage.handle.onPanelOpenChange?.(true);
    stage.debug.invoke("godMode", true);
    stage.debug.invoke("resetRun");
    expect(stage.state()).toMatchObject({
      phase: "harbour",
      isPaused: false,
      isSimFrozen: false,
      isDebugPanelPaused: true,
      isGodMode: true,
    });
    expect(stage.game.run).toMatchObject({ seed: 1, difficulty: "blustery" });
    stage.tap(...CHOOSE);
    stage.tap(...ESCAPE);
    expect(stage.state()).toMatchObject({ phase: "harbour", isPaused: false });
    // The key still held when the panel shuts does nothing.
    stage.frame({ held: CHOOSE });
    stage.handle.onPanelOpenChange?.(false);
    stage.frames(5, { held: CHOOSE });
    expect(stage.state()).toMatchObject({ phase: "harbour", isDebugPanelPaused: false });
    stage.frame();
    stage.tap(...CHOOSE);
    expect(stage.state()["phase"]).toBe("chart");
  });

  it("sets numbers, regions and outcomes", () => {
    const stage = new Stage();
    stage.debug.invoke("resetRun");
    for (const [id, value] of [
      ["water", 40],
      ["pips", 12],
      ["scrap", 34],
      ["grub", 5],
      ["corks", 1],
    ] as const) {
      stage.debug.invoke(id, value);
      expect(stage.state()[id]).toBe(value);
    }
    for (const region of [3, 1, 2]) {
      stage.debug.invoke("region", region);
      expect(stage.state()).toMatchObject({
        phase: "chart",
        region,
        columnIndex: (region - 1) * 3,
      });
      expect(stage.state()["nodeCount"]).toBeGreaterThan(1);
    }
    stage.debug.invoke("triggerGameOver");
    expect(stage.state()).toMatchObject({ phase: "result", isGameOver: true, outcome: "lost" });
    stage.debug.invoke("triggerVictory");
    expect(stage.state()["outcome"]).toBe("won");
    for (const control of stage.handle.controls) {
      if (control.kind === "toggle" || control.kind === "number") {
        expect(control.get()).toBeDefined();
      }
    }
  });

  it("changes rafts, nerves, boarders and focus", () => {
    const stage = new Stage();
    stage.act("showPose", "fight");
    const { partCount } = stage.state();
    expect(stage.act("placePart", "barrel", 1, 0)).toBe(true);
    expect(stage.state()["partCount"]).toBe((partCount as number) + 1);
    expect(stage.act("placePart", "barrel", 1, 0)).toBe(false);
    expect(stage.act("setNerve", 9)).toBe(true);
    expect(stage.state()["nerve"]).toBe(9);
    expect(stage.act("spawnBoarders", 2)).toBe(true);
    expect(stage.state()["boarders"]).toBe(2);
    expect(stage.act("whistle", "repel")).toBe(true);
    expect(stage.act("setSeed", 123)).toBe(true);
    expect(stage.game.run.rng.value).toBe(123);
    expect(stage.act("clearVfx")).toBe(true);
    stage.act("showPose", "harbour");
    expect(stage.act("setFocus", 3)).toBe(true);
    expect(stage.state()["focus"]).toBe(3);
    stage.act("showPose", "build");
    expect(stage.act("setBuildCursor", "lamp", 4, 2)).toBe(true);
    expect(stage.act("setInputMode", "keyboardMouse")).toBe(true);
    expect(stage.state()["device"]).toBe("keyboardMouse");
    expect(stage.act("setInputMode", null)).toBe(true);
    expect(stage.act("setSettings", { shake: false, music: 0 })).toBe(true);
  });

  it("answers nonsense with false and changes nothing", () => {
    const stage = new Stage();
    stage.act("showPose", "sailing");
    const before = JSON.stringify(stage.game);
    const nonsense: readonly (readonly [string, ...unknown[]])[] = [
      ["startGame", -1],
      ["startGame", "7"],
      ["showPose", "nowhere"],
      ["stepFrames", 0],
      ["stepFrames", 3601],
      ["stepFrames", 1.5],
      ["setInputMode", "drums"],
      ["setSeed", Number.NaN],
      ["whistle", "loudly"],
      ["placePart", "castle", 1, 1],
      ["placePart", "barrel", 99, 0],
      ["damagePart", 99, 5],
      ["damagePart", 0, -5],
      ["setNerve", 5],
      ["setNerve", "5"],
      ["spawnBoarders", 1],
      ["setFinaleStage", 1],
      ["setFinaleStage", 7],
      ["setFocus", -1],
      ["setBuildCursor", "lamp", 40, 2],
      ["openStall", "bakery"],
      ["setSettings", { music: 99 }],
      ["setSettings", null],
      ["command", null],
      ["command", "castOff"],
      ["command", { type: "explode" }],
      ["command", { type: "newRun", seed: 1 }],
      ["command", { type: "continueRun", run: { columnIndex: 2 } }],
      ["command", { type: "chooseNode", index: "0" }],
      ["command", { type: "chooseOddity" }],
      ["command", { type: "whistle", whistle: 3 }],
      ["command", { type: "openOverlay", overlay: "map" }],
      ["command", { type: "place", kind: "lamp", col: 1 }],
      ["command", { type: "dismantle", partId: -4 }],
      ["command", { type: "payCrew", full: "yes" }],
      ["command", { type: "buyGrub", amount: 0 }],
      ["command", { type: "trade", direction: "up" }],
    ];
    for (const [name, ...args] of nonsense) {
      expect(stage.act(name, ...args), `${name} ${JSON.stringify(args)}`).toBe(false);
    }
    expect(JSON.stringify(stage.game)).toBe(before);
  });

  it("runs each kind of command", () => {
    const stage = new Stage();
    const command = (value: unknown): unknown => stage.act("command", value);
    expect(command({ type: "newRun", seed: 4, difficulty: "breezy" })).toBe(true);
    stage.debug.invoke("pips", 90);
    stage.debug.invoke("scrap", 90);
    expect(command({ type: "buyGrub", amount: 2 })).toBe(true);
    expect(command({ type: "trade", direction: "pipsToScrap" })).toBe(true);
    expect(command({ type: "repairAll" })).toBe(false);
    expect(command({ type: "hire", index: 0 })).toBe(false);
    expect(command({ type: "openOverlay", overlay: "build" })).toBe(true);
    expect(command({ type: "place", kind: "barrel", col: 2, row: 0 })).toBe(true);
    expect(command({ type: "undoBuild" })).toBe(true);
    expect(command({ type: "dismantle", partId: 999 })).toBe(false);
    expect(command({ type: "closeOverlay" })).toBe(true);
    const run = structuredClone(stage.game.run);
    expect(command({ type: "continueRun", run })).toBe(true);
    expect(stage.state()["phase"]).toBe("chart");
    stage.act("showPose", "oddity");
    expect(command({ type: "chooseOddity", option: 0 })).toBe(true);
    expect(command({ type: "leaveOddity" })).toBe(true);
    expect(command({ type: "toTitle" })).toBe(true);
    expect(stage.state()["phase"]).toBe("title");
  });
});

describe("coming and going", () => {
  it("cleans up fully and comes back as good as new, twice", () => {
    const stage = new Stage();
    const built = stage.scene.actors.length;
    for (let visit = 0; visit < 2; visit += 1) {
      stage.act("showPose", "fight");
      stage.debug.invoke("freezeSim", false);
      stage.debug.invoke("godMode", true);
      stage.frames(20, { held: ["triggerRight"] });
      stage.debug.invoke("togglePause");
      stage.handle.onPanelOpenChange?.(true);
      stage.leave();
      expect(stage.debug.getActive()).toBeNull();
      expect(stage.scene.actors).toHaveLength(0);
      expect(stage.canvas.style.cursor).toBe("default");
      expect(stage.scene.camera.pos).toMatchObject({ x: 640, y: 360 });
      // A last frame may still arrive while the launcher slides in.
      stage.frame({ held: CHOOSE });

      stage.activate();
      expect(stage.scene.actors).toHaveLength(built);
      expect(stage.state()).toMatchObject({
        phase: "title",
        isPaused: false,
        isSimFrozen: false,
        isDebugPanelPaused: false,
        isGodMode: false,
      });
    }
  });

  it("frees every picture it drew on the way out, not at some later sweep", () => {
    const stage = new Stage();
    const { engine, freed } = createTextureEngine();
    Object.assign(stage.engine, { graphicsContext: engine.graphicsContext });
    for (const pose of ["harbour", "fight"]) {
      stage.act("showPose", pose);
    }
    freed.mockClear();
    stage.leave();
    const first = freed.mock.calls.length;
    expect(first).toBeGreaterThan(50);
    // Nothing is left over to free the next time, and the next visit frees its own.
    stage.leave();
    expect(freed).toHaveBeenCalledTimes(first);
    stage.activate();
    stage.act("showPose", "fight");
    freed.mockClear();
    stage.leave();
    expect(freed.mock.calls.length).toBeGreaterThan(50);
  });

  it("ignores the button that launched it", () => {
    const stage = new Stage();
    stage.leave();
    stage.frame({ held: CHOOSE });
    stage.activate();
    stage.frames(10, { held: CHOOSE });
    expect(stage.game.phase).toBe("title");
    stage.frame();
    stage.tap(...CHOOSE);
    expect(stage.game.phase).toBe("harbour");
  });

  it("goes back to the launcher from the results", () => {
    const stage = new Stage();
    stage.act("showPose", "won");
    stage.frames(2);
    stage.tap("cancel");
    expect(stage.launcher).toHaveBeenCalledTimes(1);
  });

  it("offers a save made elsewhere", () => {
    const stage = new Stage();
    stage.act("startGame", 3);
    const { run } = structuredClone(stage.game);
    stage.leave();
    saveRun(run);
    stage.activate();
    stage.frames(2);
    stage.tap(...CHOOSE);
    expect(stage.game.phase).toBe("chart");
  });
});
