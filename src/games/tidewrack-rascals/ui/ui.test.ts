import { type Actor, Canvas, PointerButton, Scene } from "excalibur";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installCanvasMock } from "../../../../tests/helpers/canvasMock.ts";
import { clearTidewrackArt } from "../art/artRegistry.ts";
import { watchTextures } from "../art/testTextures.ts";
import { PART_ORDER, PARTS } from "../config.ts";
import {
  CELL,
  type DeviceKind,
  type GameCommand,
  type GameSettings,
  type GameState,
  GRID_COLS,
  GRID_ROWS,
  type HintId,
  type PlacedPart,
  RAFT_BASE_Y,
  type RunState,
  type SimEvent,
  type UiInput,
} from "../contracts.ts";
import { createDuel } from "../simulation/duel.ts";
import { chestWorth } from "../simulation/dig.ts";
import { repairCost } from "../simulation/economy.ts";
import { ODDITIES } from "../simulation/oddities.ts";
import { createPose, POSE_IDS, type PoseId, visitNode } from "../simulation/poses.ts";
import { checkPlacement } from "../simulation/raft.ts";
import { applyCommand } from "../simulation/voyage.ts";
import { moveBuildCursor, PROBLEM_TEXT, snapToValid } from "./buildCursor.ts";
import { crewSentence } from "./crewCards.ts";
import { firstName, forecastNode, plural, signed, unmetText } from "./forecast.ts";
import { drawPromptRows, PROMPT_W } from "./hud.ts";
import { hintTokens } from "./notices.ts";
import { createControlsCard, createTipsCard, PauseMenu } from "./pauseCards.ts";
import { pickPrompts, playPromptTokens, type PromptPair } from "./playPrompts.ts";
import { drawHint, measureHint, menuTokens, promptTokens } from "./prompts.ts";
import { UiRoot } from "./uiRoot.ts";

const FRAME = 1 / 60;
const IDLE: UiInput = {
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
const DIRECTIONS = [{ up: true }, { down: true }, { left: true }, { right: true }] as const;

let restoreCanvas: () => void;

beforeEach(() => {
  restoreCanvas = installCanvasMock();
});

afterEach(() => {
  vi.restoreAllMocks();
  clearTidewrackArt();
  restoreCanvas();
});

/** A UiRoot over a real simulation, driven the way the scene drives it. */
class Rig {
  readonly scene = new Scene();
  readonly commands: GameCommand[] = [];
  readonly launcher = vi.fn();
  readonly sounds = { playMove: vi.fn(), playConfirm: vi.fn(), playBack: vi.fn() };
  device: DeviceKind = "gamepad";
  settings: GameSettings = {
    music: 6,
    sfx: 10,
    shake: true,
    wobble: false,
    difficulty: "blustery",
  };
  saved: RunState | null = null;
  ui: UiRoot;

  constructor(public state: GameState) {
    this.ui = this.makeUi();
    this.frame();
  }

  makeUi(): UiRoot {
    const ui = new UiRoot(this.scene, {
      dispatch: (command) => {
        this.commands.push(command);
        const out: SimEvent[] = [];
        const accepted = applyCommand(this.state, command, out);
        this.ui.handleEvents(out, this.state);
        return accepted;
      },
      getDevice: () => this.device,
      getSettings: () => this.settings,
      setSettings: (settings) => {
        this.settings = settings;
      },
      getSavedRun: () => this.saved,
      getRecords: () => ({ bestScore: 120, voyagesWon: 1 }),
      newSeed: () => 7,
      returnToLauncher: this.launcher,
      uiSounds: this.sounds,
    });
    ui.build();
    return ui;
  }

  frame(dtSec = 0): void {
    this.ui.sync(this.state, dtSec);
  }

  press(input: Partial<UiInput>): boolean {
    const used = this.ui.handleInput({ ...IDLE, ...input }, this.state);
    this.frame(FRAME);
    return used;
  }

  find(name: string): Actor {
    const actor = this.scene.actors.find((a) => a.name === `tidewrack-ui-${name}`);
    if (!actor) {
      throw new Error(`No actor called ${name}`);
    }
    return actor;
  }

  shows(name: string): boolean {
    return this.find(name).graphics.isVisible;
  }

  /** Presses and releases over a card, without telling the UI yet. */
  tap(name: string): void {
    const event = { button: PointerButton.Left };
    this.find(name).events.emit("pointerdown", event as never);
    this.find(name).events.emit("pointerup", event as never);
  }

  click(name: string): boolean {
    this.tap(name);
    const { x, y } = this.find(name).pos;
    return this.press({ pointerX: x, pointerY: y });
  }

  /** Runs the drawing code of everything on screen and returns every word it printed. */
  words(): string[] {
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) {
      throw new Error("No context");
    }
    const printed: string[] = [];
    const spy = new Proxy(ctx, {
      get: (target, key) =>
        key === "fillText"
          ? (text: string) => {
              printed.push(text);
            }
          : (Reflect.get(target, key) as unknown),
      set: () => true,
    });
    for (const { graphics } of this.scene.actors) {
      if (graphics.isVisible && graphics.current instanceof Canvas) {
        graphics.current.execute(spy);
      }
    }
    return printed;
  }

  text(): string {
    return this.words().join(" | ");
  }

  /** Every focus index a controller can reach from here with the four directions alone. */
  reachable(): number[] {
    const seen = new Set([this.ui.getFocus()]);
    const queue = [...seen];
    for (let from = queue.shift(); from !== undefined; from = queue.shift()) {
      for (const direction of DIRECTIONS) {
        this.ui.setFocus(from);
        this.press(direction);
        const next = this.ui.getFocus();
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    return [...seen].sort((a, b) => a - b);
  }
}

function range(count: number, start = 0): number[] {
  return Array.from({ length: count }, (_, index) => start + index);
}

function harbourDue(): GameState {
  const state = createPose("harbour");
  if (state.harbour) {
    state.harbour.shareOut = "due";
  }
  return state;
}

describe("build cursor", () => {
  const { raft } = createPose("build").run;

  it("lands only on valid cells when a direction has one", () => {
    let cursor = snapToValid(raft, "manglePump", 4, 2);
    expect(checkPlacement(raft, "manglePump", cursor.col, cursor.row)).toBeNull();
    for (const [dx, dy] of [
      [1, 0],
      [1, 0],
      [0, 1],
      [-1, 0],
      [-1, 0],
    ] as const) {
      cursor = moveBuildCursor(raft, cursor, dx, dy, false);
      expect(cursor.col).toBeGreaterThanOrEqual(0);
      expect(cursor.row).toBeLessThan(GRID_ROWS);
    }
  });

  it("reaches every valid cell for every part by directions alone", () => {
    for (const kind of PART_ORDER) {
      const { w, h } = PARTS[kind];
      const valid = new Set<string>();
      for (let col = 0; col <= GRID_COLS - w; col += 1) {
        for (let row = 0; row <= GRID_ROWS - h; row += 1) {
          if (checkPlacement(raft, kind, col, row) === null) {
            valid.add(`${String(col)},${String(row)}`);
          }
        }
      }
      if (valid.size === 0) {
        continue;
      }
      const start = snapToValid(raft, kind, 4, 2);
      const seen = new Set([`${String(start.col)},${String(start.row)}`]);
      const queue = [start];
      for (let at = queue.shift(); at; at = queue.shift()) {
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const next = moveBuildCursor(raft, at, dx, dy, false);
          const key = `${String(next.col)},${String(next.row)}`;
          if (!seen.has(key)) {
            seen.add(key);
            queue.push(next);
          }
        }
      }
      expect(
        [...valid].filter((cell) => !seen.has(cell)),
        kind,
      ).toEqual([]);
    }
  });

  it("moves one cell at a time when free, and never leaves the grid", () => {
    const start = { kind: "barrel", col: 0, row: 3 } as const;
    expect(moveBuildCursor(raft, start, 1, 0, true)).toEqual({ kind: "barrel", col: 1, row: 3 });
    expect(moveBuildCursor(raft, start, -1, 0, true)).toEqual({ kind: "barrel", col: 0, row: 3 });
  });

  it("has different words for every reason a command can be refused", () => {
    const words = Object.values(PROBLEM_TEXT);
    expect(new Set(words).size).toBe(words.length);
    for (const text of words) {
      expect(text.length).toBeGreaterThan(3);
      expect(text.length).toBeLessThanOrEqual(42);
    }
  });
});

describe("words", () => {
  it("formats counts and signs", () => {
    expect(plural(1, "pip")).toBe("1 pip");
    expect(plural(2, "pip")).toBe("2 pips");
    expect(signed(3)).toBe("+3");
    expect(signed(-3)).toBe("-3");
    expect(firstName("Barnaby Oddsock")).toBe("Barnaby");
    expect(firstName("Uncle Brisket")).toBe("Uncle Brisket");
    expect(firstName("Mossop")).toBe("Mossop");
  });

  it("forecasts what the simulation will really do", () => {
    const { run } = createPose("chart");
    run.chart.forEach((column, at) => {
      column.nodes.forEach((node, index) => {
        const forecast = forecastNode(run, at, index);
        expect(forecast?.risk).toHaveLength(2);
        expect(forecast?.reward).toHaveLength(2);
        const there = structuredClone(run);
        there.columnIndex = at;
        there.chosenNode = index;
        if (node.kind === "fight") {
          const duel = createDuel(there, node);
          expect(forecast?.risk[0]).toContain(`${String(Math.round(duel.nerveMax))} nerve`);
        } else if (node.kind === "dig") {
          expect(forecast?.reward[1]).toContain(`${String(chestWorth(there).pips)} pips`);
        } else if (node.kind === "oddity" && node.oddity) {
          expect(forecast?.title).toBe(ODDITIES[node.oddity].title);
        }
      });
    });
    expect(forecastNode(run, 99, 0)).toBeNull();
  });

  it("says why a crew member is not working", () => {
    const state = createPose("sailing");
    const [member] = state.run.crew;
    if (!member) {
      throw new Error("No crew");
    }
    expect(crewSentence(member, state).length).toBeGreaterThan(5);
    member.dizzySec = 1;
    expect(crewSentence(member, state)).toContain("stars");
    member.soggySec = 2.4;
    expect(crewSentence(member, state)).toContain("3 s");
    member.soggySec = 0;
    member.dizzySec = 0;
    state.phase = "harbour";
    expect(crewSentence(member, state)).toContain("Off duty");
  });

  it("names real buttons for both devices, in prompts and in hints", () => {
    expect(promptTokens("use", "gamepad")).toEqual([{ glyph: "A" }]);
    expect(promptTokens("use", "keyboardMouse")).toEqual(["[Space]"]);
    expect(menuTokens("undo", "gamepad")).toHaveLength(2);
    const hints: HintId[] = ["hook", "build", "patch", "station", "whistle", "grapnel", "dig"];
    for (const hint of hints) {
      expect(hintTokens(hint, "gamepad").some((token) => typeof token !== "string")).toBe(true);
      expect(JSON.stringify(hintTokens(hint, "keyboardMouse"))).toMatch(/"[^"]*\[\w+\]/);
    }
  });
});

describe("play prompts", () => {
  function prompts(state: GameState): PromptPair {
    return pickPrompts(state, { first: "none", second: "none" });
  }

  it("offers something useful in every playable pose", () => {
    for (const pose of ["sailing", "fight", "boarders", "brawl", "dig", "finale1"] as const) {
      const pair = prompts(createPose(pose));
      expect(pair.first, pose).not.toBe("none");
      for (const device of ["gamepad", "keyboardMouse"] as const) {
        expect(playPromptTokens(pair.first, device, 4).length, pose).toBeGreaterThan(0);
      }
    }
  });

  it("offers to cast off from a dig only once there has been one", () => {
    const state = createPose("dig");
    const { dig } = state;
    if (!dig) {
      throw new Error("no dig");
    }
    dig.captainX = 100;
    dig.carried = 0;
    dig.hasLanded = false;
    expect(prompts(state).first).toBe("hop");
    dig.hasLanded = true;
    expect(prompts(state).first).toBe("endDig");
  });

  it("shows the button that hops", () => {
    expect(playPromptTokens("hop", "gamepad", 0)[0]).toEqual({ glyph: "A" });
    expect(playPromptTokens("hop", "keyboardMouse", 0)[0]).toBe("[Space]");
  });

  it("offers fleeing only on foot, only in a fight, and shows the price", () => {
    const state = createPose("fight");
    state.captain.stationPartId = -1;
    if (state.duel) {
      state.duel.elapsedSec = 60;
    }
    expect(prompts(state).second).toBe("flee");
    expect(JSON.stringify(playPromptTokens("flee", "gamepad", 6))).toContain("6 scrap");
    expect(prompts(createPose("finale1")).second).not.toBe("flee");
  });

  it("keeps the captain's own feet in view on the beach", () => {
    const BEACH_Y = 600;
    const rig = new Rig(createPose("dig"));
    const sack = rig.find("sack");
    expect(rig.shows("sack")).toBe(true);
    expect(sack.pos.y + sack.height / 2).toBeLessThan(BEACH_Y - 200);
    expect(rig.text()).toContain("Heavy: slow feet");

    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) {
      throw new Error("No context");
    }
    const spots: [x: number, y: number][] = [];
    const spy = new Proxy(ctx, {
      get: (target, key) =>
        key === "fillText"
          ? (_text: string, x: number, y: number) => {
              spots.push([x, y]);
            }
          : (Reflect.get(target, key) as unknown),
      set: () => true,
    });
    const pair: PromptPair = { first: "endDig", second: "carry" };
    const top = rig.find("shore-prompts").pos.y - rig.find("shore-prompts").height / 2;
    drawPromptRows(spy, pair, "gamepad", 0, PROMPT_W * 2, true);
    for (const [, y] of spots) {
      expect(top + y).toBeGreaterThan(BEACH_Y + 28);
    }
    expect(spots[0]?.[0]).toBeGreaterThan(spots.at(-1)?.[0] ?? Infinity);
  });

  it("tells a soggy captain what is going on", () => {
    const state = createPose("fight");
    state.captain.soggySec = 2;
    expect(prompts(state).first).toBe("soggy");
  });
});

describe("screens by controller alone", () => {
  it.each<readonly [string, () => GameState, number[]]>([
    ["title without a save", () => createPose("title"), range(7, 1)],
    ["chart", () => createPose("chart"), range(2)],
    ["oddity", () => createPose("oddity"), range(3)],
    ["harbour", () => createPose("harbour"), range(5)],
    ["share-out", harbourDue, range(2)],
    ["result", () => createPose("won"), range(3)],
  ])("reaches everything on: %s", (_name, make, expected) => {
    expect(new Rig(make()).reachable()).toEqual(expected);
  });

  it("reaches every counter and every crew card", () => {
    const harbour = new Rig(createPose("harbour"));
    harbour.ui.openStall("hire");
    harbour.frame();
    expect(harbour.reachable()).toEqual(range(harbour.state.harbour?.candidates.length ?? 0));
    harbour.ui.openStall("larder");
    harbour.frame();
    expect(harbour.reachable()).toEqual(range(5));

    const crew = new Rig(createPose("crewCards"));
    // One card each, and Close in its own fixed slot.
    expect(crew.reachable()).toEqual([...range(crew.state.run.crew.length), 5]);
  });

  it("plays from the title to the open sea", () => {
    const rig = new Rig(createPose("title"));
    rig.press({ confirm: true });
    expect(rig.state.phase).toBe("harbour");
    rig.press({ confirm: true });
    expect(rig.state.phase).toBe("chart");
    rig.press({ right: true });
    rig.press({ confirm: true });
    expect(rig.state.phase).toBe("sailing");
    expect(rig.shows("bottle")).toBe(true);
    expect(rig.shows("logo")).toBe(false);
  });

  it("settles the share-out, trades and casts off", () => {
    const rig = new Rig(harbourDue());
    expect(rig.ui.hasClosableLayer(rig.state)).toBe(true);
    // Stepping away is allowed; sailing without paying is not, and points back at the stall.
    expect(rig.press({ cancel: true })).toBe(true);
    expect(rig.ui.hasClosableLayer(rig.state)).toBe(false);
    rig.ui.setFocus(4);
    rig.press({ confirm: true });
    expect(rig.state.phase).toBe("harbour");
    expect(rig.ui.getFocus()).toBe(0);
    rig.press({ confirm: true });
    const before = rig.state.run.pips;
    rig.press({ confirm: true });
    expect(rig.state.run.pips).toBeLessThan(before);
    expect(rig.state.harbour?.shareOut).toBe("full");

    rig.ui.setFocus(3);
    rig.press({ confirm: true });
    const { grub } = rig.state.run;
    rig.press({ confirm: true });
    expect(rig.state.run.grub).toBe(grub + 1);
    rig.press({ cancel: true });
    rig.ui.setFocus(4);
    rig.press({ confirm: true });
    expect(rig.state.phase).toBe("chart");
  });

  it("asks twice before replacing a saved voyage, and before leaving", () => {
    const rig = new Rig(createPose("chart"));
    rig.saved = structuredClone(rig.state.run);
    rig.state = createPose("title");
    rig.frame();
    expect(rig.ui.getFocus()).toBe(0);
    rig.press({ down: true });
    rig.press({ confirm: true });
    expect(rig.state.phase).toBe("title");
    expect(rig.text()).toContain("Press again to start over");
    // Moving away disarms it.
    rig.press({ up: true });
    rig.press({ down: true });
    expect(rig.text()).not.toContain("Press again");

    expect(rig.press({ cancel: true })).toBe(true);
    expect(rig.launcher).not.toHaveBeenCalled();
    rig.press({ cancel: true });
    expect(rig.launcher).toHaveBeenCalledTimes(1);

    rig.ui.setFocus(0);
    rig.press({ confirm: true });
    expect(rig.commands.at(-1)?.type).toBe("continueRun");
  });

  it("leaves the sound of going home to the launcher", () => {
    const title = new Rig(createPose("title"));
    title.press({ cancel: true });
    title.sounds.playBack.mockClear();
    title.press({ confirm: true });
    const result = new Rig(createPose("lost"));
    result.press({ right: true });
    result.press({ right: true });
    result.press({ confirm: true });
    for (const rig of [title, result]) {
      expect(rig.launcher).toHaveBeenCalledTimes(1);
      expect(rig.sounds.playConfirm).not.toHaveBeenCalled();
      expect(rig.sounds.playBack).not.toHaveBeenCalled();
    }
  });

  it("answers out loud at a stall with nothing to do", () => {
    const rig = new Rig(createPose("harbour"));
    const { harbour } = rig.state;
    if (!harbour) {
      throw new Error("no harbour");
    }
    harbour.shareOut = "full";
    harbour.candidates.length = 0;
    rig.click("stall-pay");
    rig.frame();
    expect(rig.text()).toContain(PROBLEM_TEXT.alreadyPaid);
    rig.click("stall-hire");
    rig.frame();
    expect(rig.text()).toContain(PROBLEM_TEXT.nobodyWaiting);
    expect(rig.state.phase).toBe("harbour");
  });

  it("says where a saved voyage carries on from", () => {
    const rig = new Rig(createPose("title"));
    const { run } = createPose("harbour");
    rig.saved = run;
    rig.press({});
    rig.ui.setFocus(0);
    rig.press({});
    expect(rig.text()).toContain("your last chart");
    rig.saved = { ...run, isAshore: true, pips: run.pips + 1 };
    rig.frame();
    expect(rig.text()).toContain("the quay you washed up at");
  });

  it("changes settings with left and right", () => {
    const rig = new Rig(createPose("title"));
    const { difficulty } = rig.settings;
    rig.press({ down: true });
    rig.press({ right: true });
    expect(rig.settings.difficulty).not.toBe(difficulty);
    rig.press({ down: true });
    rig.press({ left: true });
    expect(rig.settings.music).toBe(5);
    rig.ui.setFocus(5);
    rig.press({ right: true });
    expect(rig.settings.shake).toBe(false);
  });

  it("walks away from an oddity through the free option, then shows the outcome", () => {
    const rig = new Rig(createPose("oddity"));
    expect(rig.text()).toContain("no luck needed");
    expect(rig.press({ cancel: true })).toBe(true);
    expect(rig.state.oddity?.chosen).toBe(0);
    expect(rig.state.phase).toBe("oddity");
    expect(rig.shows("oddity-outcome")).toBe(true);
    expect(rig.text()).toContain("Back to the chart");
    rig.press({ confirm: true });
    expect(rig.state.phase).toBe("chart");
  });

  it("opens and closes the crew cards from the chart and the harbour", () => {
    for (const pose of ["chart", "harbour"] as const) {
      const rig = new Rig(createPose(pose));
      rig.press({ tabLeft: true });
      expect(rig.state.overlay).toBe("crew");
      expect(rig.ui.hasClosableLayer(rig.state)).toBe(true);
      expect(rig.press({ cancel: true })).toBe(true);
      expect(rig.state.overlay).toBe("none");
    }
  });

  it("leaves the results three ways", () => {
    const again = new Rig(createPose("lost"));
    again.press({ confirm: true });
    expect(again.state.phase).toBe("harbour");
    const title = new Rig(createPose("lost"));
    title.press({ right: true });
    title.press({ confirm: true });
    expect(title.state.phase).toBe("title");
    const out = new Rig(createPose("lost"));
    expect(out.press({ cancel: true })).toBe(true);
    expect(out.launcher).toHaveBeenCalledTimes(1);
  });
});

describe("building", () => {
  it("places, undoes and leaves with a controller", () => {
    const rig = new Rig(createPose("build"));
    const count = rig.state.run.raft.parts.length;
    rig.press({ confirm: true });
    expect(rig.state.run.raft.parts).toHaveLength(count + 1);
    rig.press({ modifierHeld: true, secondaryPressed: true });
    expect(rig.state.run.raft.parts).toHaveLength(count);
    expect(rig.press({ cancel: true })).toBe(true);
    expect(rig.state.overlay).toBe("none");
  });

  it("steps through the parts both ways and jumps between kinds", () => {
    const rig = new Rig(createPose("build"));
    const first = rig.ui.getFocus();
    rig.press({ tabRight: true });
    expect(rig.ui.getFocus()).toBe((first + 1) % PART_ORDER.length);
    rig.press({ tabLeft: true });
    expect(rig.ui.getFocus()).toBe(first);
    const kind = PART_ORDER[first];
    rig.press({ tertiary: true });
    const next = PART_ORDER[rig.ui.getFocus()];
    expect(kind && next && PARTS[kind].partClass !== PARTS[next].partClass).toBe(true);
  });

  it("takes an old part apart only after a held press", () => {
    const rig = new Rig(createPose("build"));
    const { parts } = rig.state.run.raft;
    const lobber = parts.find((part): part is PlacedPart => part.kind === "lobber");
    if (!lobber) {
      throw new Error("No lobber");
    }
    const count = parts.length;
    rig.press({});
    rig.ui.setBuildCursor("lobber", lobber.col, lobber.row);
    rig.press({ secondaryPressed: true });
    rig.press({ secondaryHeldSec: 0.2 });
    expect(rig.state.run.raft.parts).toHaveLength(count);
    rig.press({ secondaryHeldSec: 0.45 });
    expect(rig.state.run.raft.parts).toHaveLength(count - 1);
    // Still holding must not eat the next part.
    rig.press({ secondaryHeldSec: 0.9 });
    expect(rig.state.run.raft.parts).toHaveLength(count - 1);
  });

  it("explains a refusal beside the ghost", () => {
    const rig = new Rig(createPose("build"));
    rig.press({});
    rig.ui.setBuildCursor("wardrobe", 9, 4);
    rig.frame();
    expect(Object.values(PROBLEM_TEXT).some((text) => rig.text().includes(text))).toBe(true);
    const count = rig.state.run.raft.parts.length;
    rig.press({ confirm: true });
    expect(rig.state.run.raft.parts).toHaveLength(count);
  });

  it("works with the mouse: pick a part, place it, switch to taking apart", () => {
    const rig = new Rig(createPose("build"));
    rig.device = "keyboardMouse";
    rig.click("part-barrel");
    expect(rig.ui.getFocus()).toBe(PART_ORDER.indexOf("barrel"));
    const { raft } = rig.state.run;
    const count = raft.parts.length;
    const { col, row } = snapToValid(raft, "barrel", 9, 0);
    rig.tap("build-grid");
    rig.press({ pointerX: 320 + col * CELL + 9, pointerY: RAFT_BASE_Y - row * CELL - 9 });
    expect(raft.parts).toHaveLength(count + 1);
    expect(raft.parts.at(-1)).toMatchObject({ kind: "barrel", col, row });
    rig.click("build-take");
    expect(rig.text()).toMatch(/take it apart|take apart for/);
    rig.click("build-done");
    expect(rig.state.overlay).toBe("none");
  });
});

describe("mouse", () => {
  it("clicks buttons once, and focuses whatever it hovers", () => {
    const rig = new Rig(createPose("chart"));
    const { x, y } = rig.find("chart-choice-1").pos;
    rig.press({ pointerX: x, pointerY: y, pointerMoved: true });
    expect(rig.ui.getFocus()).toBe(1);
    // A resting pointer does not fight the controller.
    rig.press({ left: true, pointerX: x, pointerY: y });
    expect(rig.ui.getFocus()).toBe(0);
    rig.click("chart-choice-1");
    expect(rig.commands).toEqual([{ type: "chooseNode", index: 1 }]);
  });

  it("walks from an open counter straight to another stall", () => {
    const rig = new Rig(createPose("harbour"));
    rig.ui.openStall("larder");
    rig.frame();
    rig.click("stall-hire");
    expect(rig.shows("candidate-0")).toBe(true);
    expect(rig.shows("deal-0")).toBe(false);
  });

  it("ignores clicks on hidden screens and while suspended", () => {
    const rig = new Rig(createPose("sailing"));
    rig.tap("title-new");
    rig.tap("chart-choice-0");
    rig.press({});
    expect(rig.commands).toEqual([]);

    const chart = new Rig(createPose("chart"));
    chart.ui.setSuspended(true);
    chart.click("chart-choice-0");
    chart.press({ confirm: true });
    chart.ui.setSuspended(false);
    chart.press({});
    expect(chart.commands).toEqual([]);
    expect(chart.state.phase).toBe("chart");
  });
});

describe("drawing", () => {
  it.each(POSE_IDS)("prints no broken words in pose %s", (pose: PoseId) => {
    const rig = new Rig(createPose(pose));
    for (const device of ["gamepad", "keyboardMouse"] as const) {
      rig.device = device;
      rig.frame();
      const words = rig.words();
      expect(words.length).toBeGreaterThan(3);
      for (const text of words) {
        expect(text).not.toMatch(/undefined|NaN|null|Infinity|\[object/);
      }
    }
  });

  it.each(POSE_IDS)("redraws nothing while nothing changes in pose %s", (pose: PoseId) => {
    const rig = new Rig(createPose(pose));
    rig.press({});
    rig.press({});
    const dirty = vi.spyOn(Canvas.prototype, "flagDirty");
    const { size } = new Set(rig.scene.actors);
    for (let i = 0; i < 60; i += 1) {
      rig.press({});
    }
    expect(dirty).not.toHaveBeenCalled();
    expect(rig.scene.actors).toHaveLength(size);
  });

  it.each(["pay", "hire", "larder"] as const)(
    "reads the raft over only once a frame behind the %s counter",
    (stall) => {
      const rig = new Rig(harbourDue());
      rig.ui.openStall(stall);
      rig.frame();
      const { raft } = rig.state.run;
      let reads = 0;
      raft.parts = new Proxy(raft.parts, {
        get: (parts, key) => {
          reads += Number(key === Symbol.iterator);
          return Reflect.get(parts, key) as unknown;
        },
      });
      rig.frame();
      // Once each for the berths, the damage and the holes, which the HUD counts.
      expect(reads).toBe(3);
    },
  );

  it("redraws the prompts when the player changes device", () => {
    const rig = new Rig(createPose("sailing"));
    expect(rig.text()).not.toContain("Shift");
    rig.device = "keyboardMouse";
    rig.frame();
    expect(rig.words()).toContain("F");
  });

  it("hands bitmaps back when a screen closes", () => {
    const rig = new Rig(createPose("chart"));
    expect(rig.find("chart-map").graphics.current).toBeInstanceOf(Canvas);
    rig.press({ confirm: true });
    expect(rig.find("chart-map").graphics.current).toBeUndefined();
  });

  it("frees a card's texture as its screen closes, once", () => {
    const rig = new Rig(createPose("chart"));
    const freed = watchTextures(rig.scene);
    const { size } = new Set(
      rig.scene.actors.filter(({ graphics }) => graphics.current instanceof Canvas),
    );
    expect(size).toBeGreaterThan(3);
    rig.ui.dispose();
    expect(freed).toHaveBeenCalledTimes(size);
    rig.ui.dispose();
    expect(freed).toHaveBeenCalledTimes(size);
  });

  it("frees both pause cards on resuming and on leaving, and prints them again", () => {
    const scene = new Scene();
    const freed = watchTextures(scene);
    const menu = new PauseMenu(scene, { onResume: vi.fn(), onReturnToLauncher: vi.fn() });
    menu.sync(false, "gamepad");
    menu.sync(true, "gamepad");
    expect(freed).not.toHaveBeenCalled();
    menu.sync(false, "gamepad");
    expect(freed).toHaveBeenCalledTimes(2);
    menu.sync(true, "gamepad");
    menu.dispose();
    expect(freed).toHaveBeenCalledTimes(4);
    menu.dispose();
    expect(freed).toHaveBeenCalledTimes(4);
  });

  it("is honest about partial repairs and about free patching", () => {
    const rig = new Rig(createPose("harbour"));
    const { run } = rig.state;
    for (const part of run.raft.parts) {
      part.hp = Math.min(part.hp, 4);
    }
    run.scrap = 5;
    rig.ui.openStall("larder");
    rig.frame();
    expect(rig.text()).toContain(`Full repairs need ${String(repairCost(run.raft))} scrap`);
    rig.ui.openStall(null);
    run.raft.parts = run.raft.parts.filter((part) => part.kind !== "lobber");
    rig.frame();
    expect(rig.text()).toContain("Gaps filled free");
  });
});

describe("the raft's cards", () => {
  it("leave the mill's roof in view during the finale", () => {
    const rig = new Rig(createPose("finale1"));
    const card = rig.find("rival");
    // The printed part is 344 wide. The roof tip is at 838.
    expect(card.pos.x - 172).toBeGreaterThan(470);
    const right = (name: string): number => {
      const { pos, width } = rig.find(name);
      return pos.x + width / 2;
    };
    expect(card.pos.x).toBeLessThan(700);
    expect(right("pull-fill")).toBeLessThan(838);
  });

  it("redraw a crew tag when somebody of another species takes the place", () => {
    const rig = new Rig(createPose("sailing"));
    rig.frame();
    const dirty = vi.spyOn(Canvas.prototype, "flagDirty");
    const [member] = rig.state.run.crew;
    if (!member) {
      throw new Error("no crew");
    }
    const species = member.species === "toad" ? "crab" : "toad";
    rig.state.run.crew[0] = { ...member, species };
    rig.frame();
    expect(dirty).toHaveBeenCalled();
  });

  it("tell too few paws from none at all", () => {
    expect(unmetText("patch", false)).toBe("Nobody to patch");
    expect(unmetText("patch", true)).toBe("Too few to patch");
    const rig = new Rig(createPose("fight"));
    rig.state.unmetJob = "patch";
    for (const member of rig.state.run.crew) {
      member.assignment.job = "guns";
    }
    rig.frame();
    expect(rig.text()).toContain("Nobody to patch");
    const [member] = rig.state.run.crew;
    if (member) {
      member.assignment.job = "patch";
    }
    rig.frame();
    expect(rig.text()).toContain("Too few to patch");
  });

  it("shrink a long line until it really fits", () => {
    // Like real fonts, this one is wide for its size when small.
    const measureText = (text: string): { width: number } => ({
      width: text.length * (1 + Number(/([\d.]+)px/.exec(pen["font"] as string)?.[1]) / 2),
    });
    const pen: Record<string, unknown> = { font: "", measureText };
    const ctx = new Proxy(pen, {
      get: (target, key: string) => target[key] ?? vi.fn(),
    }) as unknown as CanvasRenderingContext2D;
    const tokens = ["They are wavering. ", "[Q]", " boards them for extra loot"];
    const style = { size: 30, ink: "ink" } as const;
    const maxWidth = measureHint(ctx, tokens, style) * 0.8;
    const drawn = drawHint(ctx, tokens, 0, 0, { ...style, maxWidth });
    expect(drawn).toBeLessThanOrEqual(maxWidth + 1);
    expect(drawn).toBeGreaterThan(maxWidth * 0.9);
  });
});

describe("notices", () => {
  it("shows alerts, gains and hints, and lets them fade", () => {
    const rig = new Rig(createPose("sailing"));
    rig.ui.handleEvents(
      [
        { type: "gained", pips: 0, scrap: 3, grub: 0, cause: "a bobbing crate" },
        { type: "gustWarning", dir: 1 },
      ],
      rig.state,
    );
    rig.frame();
    expect(rig.text()).toContain("+3 scrap: a bobbing crate");
    expect(rig.text()).toContain("shots right");
    rig.frame(5);
    rig.frame();
    expect(rig.shows("banner")).toBe(false);
    expect(rig.shows("toast-0")).toBe(false);
    rig.state.hint = "whistle";
    rig.frame();
    expect(rig.shows("banner")).toBe(true);
    rig.state.hint = null;
    rig.frame();
    expect(rig.shows("banner")).toBe(false);
  });

  it("adds up a feeling shared by the whole crew", () => {
    const rig = new Rig(createPose("sailing"));
    const events = rig.state.run.crew.map(({ id }): SimEvent => {
      return { type: "cheerChanged", crewId: id, amount: 6, cause: "a famous victory" };
    });
    rig.ui.handleEvents(events, rig.state);
    rig.frame();
    expect(rig.text()).toContain("Everyone +6 Cheer: a famous victory");
    expect(rig.shows("toast-1")).toBe(false);
  });

  it("forgets the chance to board once everybody has", () => {
    const rig = new Rig(createPose("fight"));
    rig.state.run.hintsSeen.push("grapnel");
    rig.ui.handleEvents([{ type: "grapnelReady" }], rig.state);
    rig.frame();
    expect(rig.shows("banner")).toBe(true);
    rig.state = createPose("brawl");
    rig.ui.handleEvents([{ type: "phaseChanged", from: "fight", to: "brawl" }], rig.state);
    rig.frame();
    expect(rig.shows("banner")).toBe(false);
  });

  it("says only that the raft sank when a rival gives up in the same moment", () => {
    const rig = new Rig(createPose("fight"));
    const batch: readonly SimEvent[] = [
      { type: "surrendered", rival: "gulls" },
      { type: "swamped", corksLeft: 1 },
      { type: "phaseChanged", from: "fight", to: "harbour" },
    ];
    rig.state = createPose("harbour");
    for (const events of [batch, [...batch].reverse()]) {
      rig.ui.clearNotices();
      rig.ui.handleEvents(events, rig.state);
      rig.frame();
      expect(rig.text()).toContain("Swamped!");
      expect(rig.text()).not.toContain("given up");
    }
    // With no Cork left the last page speaks for itself.
    rig.state = createPose("lost");
    rig.ui.handleEvents(
      [
        { type: "surrendered", rival: "gulls" },
        { type: "swamped", corksLeft: 0 },
        { type: "phaseChanged", from: "fight", to: "result" },
      ],
      rig.state,
    );
    rig.frame();
    expect(rig.shows("banner")).toBe(false);
  });

  it("drops calls to action once play is over, but still tells of a win", () => {
    const rig = new Rig(createPose("fight"));
    rig.state = createPose("chart");
    const over: SimEvent = { type: "phaseChanged", from: "fight", to: "chart" };
    rig.ui.handleEvents(
      [{ type: "gunJammed", partId: 1 }, { type: "boardersIncoming", count: 2 }, over],
      rig.state,
    );
    rig.frame();
    expect(rig.shows("banner")).toBe(false);
    rig.ui.handleEvents([{ type: "surrendered", rival: "gulls" }, over], rig.state);
    rig.frame();
    expect(rig.text()).toContain("They have given up!");
  });

  it("sounds the alarm when a goose takes a chest", () => {
    const rig = new Rig(createPose("dig"));
    rig.ui.handleEvents([{ type: "chestStolen" }], rig.state);
    rig.frame();
    expect(rig.text()).toContain("A goose has your chest!");
  });

  it("puts refusals in the banner outside the Junk Pile", () => {
    const rig = new Rig(createPose("harbour"));
    rig.ui.handleEvents([{ type: "refused", problem: "notEnoughPips" }], rig.state);
    rig.frame();
    expect(rig.text()).toContain(PROBLEM_TEXT.notEnoughPips);
  });
});

describe("lifecycle", () => {
  it("can be thrown away and built again on the same scene", () => {
    const rig = new Rig(createPose("harbour"));
    const count = rig.scene.actors.length;
    for (let i = 0; i < 3; i += 1) {
      rig.ui.dispose();
      rig.scene.clear(false);
      expect(rig.scene.actors).toHaveLength(0);
      rig.ui = rig.makeUi();
      rig.frame();
    }
    expect(rig.scene.actors).toHaveLength(count);
    rig.ui.setFocus(2);
    rig.press({ confirm: true });
    expect(rig.state.overlay).toBe("build");
  });

  it("swaps states without carrying an open counter along", () => {
    const rig = new Rig(createPose("harbour"));
    rig.ui.openStall("larder");
    rig.frame();
    rig.state = harbourDue();
    rig.frame();
    expect(rig.shows("pay-full")).toBe(true);
    expect(rig.shows("deal-0")).toBe(false);
    visitNode(rig.state, 4, { kind: "oddity", danger: 1, rival: null, oddity: "gooseToll" }, []);
    rig.frame();
    expect(rig.shows("harbour-panel")).toBe(false);
  });

  it("redraws the pause card for the device in hand", () => {
    const scene = new Scene();
    const menu = new PauseMenu(scene, { onResume: vi.fn(), onReturnToLauncher: vi.fn() });
    menu.sync(true, "gamepad");
    const dirty = vi.spyOn(Canvas.prototype, "flagDirty");
    menu.sync(true, "gamepad");
    expect(dirty).not.toHaveBeenCalled();
    menu.sync(true, "keyboardMouse");
    expect(dirty).toHaveBeenCalledTimes(1);
    menu.resetPointers();
    menu.dispose();
  });

  it("draws both pause cards", () => {
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) {
      throw new Error("No context");
    }
    for (const card of [
      createControlsCard(),
      createControlsCard(() => "keyboardMouse"),
      createTipsCard(),
    ]) {
      expect(() => {
        card.execute(ctx);
      }).not.toThrow();
    }
  });
});
