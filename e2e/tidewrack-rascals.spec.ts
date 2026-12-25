import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import {
  attachErrorCollectors,
  enterLauncherFromSplash,
  launchLauncherCard,
  pressKeyHeld,
  returnToLauncherFromPause,
  waitForAnimationFrames,
  waitForAppReady,
  waitForScene,
} from "./helpers.ts";

const GAME_ID = "tidewrack-rascals";
/** Its first chart offers an oddity, then a one-shark fight against the Gumboot Stoats. */
const FIGHT_SECOND_SEED = 9;
/** Middles of two harbour stalls along the bottom of the screen. */
const JUNK_PILE = { x: 640, y: 630 } as const;
const CAST_OFF = { x: 1107, y: 630 } as const;

/** Standard mapping button numbers. */
const PAD = { a: 0, b: 1, x: 2, lb: 4, rb: 5, lt: 6, rt: 7, menu: 9, up: 12, down: 13, right: 15 };

interface FakePad {
  readonly buttons: { pressed: boolean; touched: boolean; value: number }[];
  readonly axes: number[];
  readonly rumbles: number[];
  connected: boolean;
}

declare global {
  interface Window {
    __FAKE_PAD__?: FakePad;
    __CAPTAIN_WAS__?: { at: string; frames: number };
  }
}

/** Read from the source, so cards added before ours cannot break the test. */
function cardIndex(): number {
  const registry = readFileSync(new URL("../src/games/registry.ts", import.meta.url), "utf8");
  const ids = [...registry.matchAll(/^ {4}id: "([^"]+)"/gm)].map((match) => match[1]);
  const index = ids.indexOf(GAME_ID);
  expect(index).toBeGreaterThanOrEqual(0);
  return index;
}

async function readState(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(() => window.__GAME_DEBUG__?.getState() ?? {});
}

/** Waits until every named field of the game's state has the wanted value. */
async function waitForState(
  page: Page,
  wanted: Readonly<Record<string, string | number | boolean | null>>,
  timeout = 5_000,
): Promise<void> {
  await page.waitForFunction(
    (fields) => {
      const state = window.__GAME_DEBUG__?.getState();
      return !!state && Object.entries(fields).every(([key, value]) => state[key] === value);
    },
    wanted,
    { timeout },
  );
  await waitForAnimationFrames(page, 3);
}

async function readCursor(page: Page): Promise<string | null> {
  return page.evaluate(() => document.querySelector("canvas")?.style.cursor ?? null);
}

async function act(page: Page, action: string, ...args: unknown[]): Promise<void> {
  const accepted = await page.evaluate(
    ([name, values]) =>
      window.__GAME_DEBUG__?.getActive()?.actions?.[name as string]?.(...(values as unknown[])),
    [action, args],
  );
  expect(accepted, action).toBe(true);
}

async function readCaptain(page: Page): Promise<{ x: number; cell: number; station: number }> {
  return page.evaluate(
    () =>
      window.__GAME_DEBUG__?.getState()?.["captain"] as {
        x: number;
        cell: number;
        station: number;
      },
  );
}

/** Waits for the captain to get at least `pixels` to the right of `fromX`. */
async function waitForWalk(page: Page, fromX: number, pixels: number): Promise<void> {
  await page.waitForFunction(
    (target) => {
      const captain = window.__GAME_DEBUG__?.getState()?.["captain"] as { x: number } | undefined;
      return (captain?.x ?? 0) >= target;
    },
    fromX + pixels,
    { timeout: 10_000 },
  );
}

/** Waits until the captain has neither walked nor climbed for a moment. */
async function waitForStandstill(page: Page): Promise<void> {
  await page.evaluate(() => {
    delete window.__CAPTAIN_WAS__;
  });
  await page.waitForFunction(
    () => {
      const now = JSON.stringify(window.__GAME_DEBUG__?.getState()?.["captain"]);
      const was = window.__CAPTAIN_WAS__;
      const frames = was?.at === now ? was.frames + 1 : 0;
      window.__CAPTAIN_WAS__ = { at: now, frames };
      return frames > 12;
    },
    undefined,
    { timeout: 10_000, polling: "raf" },
  );
}

async function waitForStation(page: Page, manned: boolean): Promise<void> {
  await page.waitForFunction(
    (wanted) => {
      const captain = window.__GAME_DEBUG__?.getState()?.["captain"] as
        { station: number } | undefined;
      return (captain?.station ?? -1) >= 0 === wanted;
    },
    manned,
    { timeout: 5_000 },
  );
}

async function clickCanvas(page: Page, spot: Readonly<{ x: number; y: number }>): Promise<void> {
  await page.mouse.move(spot.x, spot.y);
  await waitForAnimationFrames(page, 2);
  await page.mouse.down();
  await waitForAnimationFrames(page, 2);
  await page.mouse.up();
  await waitForAnimationFrames(page, 2);
}

/** Puts one standard gamepad behind `navigator.getGamepads` before the app loads. */
async function plugInPad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const rumbles: number[] = [];
    const pad = {
      id: "Test pad (STANDARD GAMEPAD)",
      index: 0,
      mapping: "standard",
      connected: true,
      timestamp: 0,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
      rumbles,
      vibrationActuator: {
        playEffect: (_type: string, { duration }: { duration: number }): Promise<string> => {
          rumbles.push(duration);
          return Promise.resolve("complete");
        },
      },
    };
    window.__FAKE_PAD__ = pad;
    Object.defineProperty(navigator, "getGamepads", {
      configurable: true,
      value: () => [pad.connected ? pad : null, null, null, null],
    });
  });
}

async function setButton(page: Page, button: number, pressed: boolean): Promise<void> {
  await page.evaluate(
    ([index, down]) => {
      const pad = window.__FAKE_PAD__;
      if (pad) {
        pad.buttons[index as number] = {
          pressed: down as boolean,
          touched: down as boolean,
          value: Number(down),
        };
      }
    },
    [button, pressed],
  );
}

async function pressPad(page: Page, button: number, frames = 3): Promise<void> {
  await setButton(page, button, true);
  await waitForAnimationFrames(page, frames);
  await setButton(page, button, false);
  await waitForAnimationFrames(page, 3);
}

async function setSticks(page: Page, ...axes: [number, number, number, number]): Promise<void> {
  await page.evaluate((values) => {
    values.forEach((value, index) => {
      window.__FAKE_PAD__?.axes.splice(index, 1, value);
    });
  }, axes);
}

test.describe("Tidewrack Rascals Visual Regression", () => {
  test("renders chart, build, fight, brawl, dig, harbour, finale and both pause guides", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);
    await launchLauncherCard(page, cardIndex(), GAME_ID);

    /** Loads a frozen showcase state, dressed for one device. */
    const pose = async (id: string, device = "gamepad"): Promise<Record<string, unknown>> => {
      await act(page, "showPose", id);
      await act(page, "setInputMode", device);
      await page.evaluate(() => {
        window.__GAME_DEBUG__?.invoke("stepFrame");
      });
      await act(page, "clearVfx");
      await waitForAnimationFrames(page, 3);
      return readState(page);
    };

    const chart = await pose("chart");
    expect(chart["phase"]).toBe("chart");
    expect([2, 3]).toContain(chart["nodeCount"]);
    await expect(page).toHaveScreenshot("01-chart.png");

    expect((await pose("build"))["overlay"]).toBe("build");
    await expect(page).toHaveScreenshot("02-build.png");

    const fight = await pose("fight");
    expect(fight).toMatchObject({ phase: "fight", region: 2, holedCount: 1, raftProblem: null });
    expect(await readCursor(page)).toBe("none");
    await expect(page).toHaveScreenshot("03-fight.png");

    expect((await pose("brawl"))["phase"]).toBe("brawl");
    await expect(page).toHaveScreenshot("04-brawl.png");

    expect(await pose("dig")).toMatchObject({ phase: "dig", digCarried: 2 });
    await expect(page).toHaveScreenshot("05-dig.png");

    expect((await pose("harbour"))["phase"]).toBe("harbour");
    await act(page, "openStall", "hire");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("06-harbour.png");

    expect(await pose("finale3")).toMatchObject({ phase: "finale", finaleStage: 2 });
    await expect(page).toHaveScreenshot("07-finale.png");

    for (const [device, file] of [
      ["gamepad", "08-pause-gamepad.png"],
      ["keyboardMouse", "09-pause-keyboard.png"],
    ] as const) {
      await pose("fight", device);
      await page.evaluate(() => {
        window.__GAME_DEBUG__?.invoke("togglePause");
      });
      await waitForState(page, { isPaused: true, device });
      expect(await readCursor(page)).toBe("default");
      await expect(page).toHaveScreenshot(file);
    }

    errors.assertNoErrors();
  });
});

test.describe("Tidewrack Rascals live input", () => {
  test("sails, builds, fights, pauses, leaves and comes back with keyboard and mouse", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);
    await launchLauncherCard(page, cardIndex(), GAME_ID);

    // Title: New Voyage is focused when nothing is saved.
    await waitForState(page, { phase: "title", device: "keyboardMouse" });
    await pressKeyHeld(page, "Enter");
    await waitForState(page, { phase: "harbour", overlay: "none" });

    // From here on the same voyage every time, still at the quay.
    await act(page, "startGame", FIGHT_SECOND_SEED);
    await waitForState(page, { phase: "harbour" });

    // Mouse opens the junk pile, Enter bolts on the suggested part, Escape closes without pausing.
    await clickCanvas(page, JUNK_PILE);
    await waitForState(page, { overlay: "build" });
    const partCount = Number((await readState(page))["partCount"]);
    await pressKeyHeld(page, "Enter");
    await waitForState(page, { partCount: partCount + 1, raftProblem: null });
    await pressKeyHeld(page, "Escape");
    await waitForState(page, { overlay: "none", isPaused: false });

    await clickCanvas(page, CAST_OFF);
    await waitForState(page, { phase: "chart", columnIndex: 0, focus: 0 });
    await pressKeyHeld(page, "ArrowRight");
    await waitForState(page, { focus: 1 });
    await pressKeyHeld(page, "Enter");
    await waitForState(page, { phase: "sailing" });
    expect(await readCursor(page)).toBe("none");

    // Walking.
    const start = await readCaptain(page);
    await page.keyboard.down("d");
    await waitForWalk(page, start.x, 100);
    await page.keyboard.up("d");

    // F builds mid-leg; Escape closes that and nothing else.
    await pressKeyHeld(page, "f");
    await waitForState(page, { overlay: "build" });
    await pressKeyHeld(page, "Escape");
    await waitForState(page, { overlay: "none", isPaused: false, phase: "sailing" });

    // Escape pauses, and time stands still until it is pressed again.
    await pressKeyHeld(page, "Escape");
    await waitForState(page, { isPaused: true });
    expect(await readCursor(page)).toBe("default");
    const legLeft = (await readState(page))["legRemaining"];
    await waitForAnimationFrames(page, 20);
    expect((await readState(page))["legRemaining"]).toBe(legLeft);

    // A number whistles without moving the captain.
    await pressKeyHeld(page, "Escape");
    await waitForState(page, { isPaused: false });
    const { cell } = await readCaptain(page);
    await pressKeyHeld(page, "1");
    await waitForState(page, { whistle: "allHands" });
    expect((await readCaptain(page)).cell).toBe(cell);

    // The leg runs its course and turns into the chosen fight by itself.
    await waitForState(page, { phase: "fight" }, 45_000);
    await page.keyboard.down("d");
    await waitForStandstill(page);
    await page.keyboard.up("d");
    await pressKeyHeld(page, "Space");
    await waitForStation(page, true);
    expect(await readCursor(page)).toBe("default");
    const nerve = Number((await readState(page))["nerve"]);
    await page.mouse.move(700, 200);
    await page.mouse.down();
    await page.waitForFunction(
      (before) => Number(window.__GAME_DEBUG__?.getState()?.["nerve"]) < before,
      nerve,
      { timeout: 20_000 },
    );
    await page.mouse.up();
    await pressKeyHeld(page, "Space");
    await waitForStation(page, false);

    // Out through the pause menu and back in: the voyage continues from its last chart.
    await pressKeyHeld(page, "Escape");
    await waitForState(page, { isPaused: true });
    await returnToLauncherFromPause(page);
    expect(await page.evaluate(() => window.__GAME_DEBUG__?.getActive() ?? null)).toBeNull();
    expect(await readCursor(page)).toBe("default");
    await pressKeyHeld(page, "Enter");
    await waitForScene(page, GAME_ID);
    await waitForState(page, { phase: "title", isPaused: false });
    await pressKeyHeld(page, "Enter");
    await waitForState(page, { phase: "chart", columnIndex: 0 });

    // Sunk, then straight back to the quay.
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.invoke("triggerGameOver");
    });
    await waitForState(page, { phase: "result", isGameOver: true, outcome: "lost" });
    await pressKeyHeld(page, "Enter");
    await waitForState(page, { phase: "harbour", isGameOver: false, corks: 3 });
    await pressKeyHeld(page, "Escape");
    await waitForState(page, { isPaused: true });
    await returnToLauncherFromPause(page);
    expect(await readCursor(page)).toBe("default");

    errors.assertNoErrors();
  });

  test("plays from the splash screen to a fight and back with a gamepad alone", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors = attachErrorCollectors(page);
    await plugInPad(page);
    await waitForAppReady(page);
    await pressPad(page, PAD.a);
    await waitForScene(page, "launcher");

    const index = cardIndex();
    for (let row = 0; row < Math.floor(index / 3); row += 1) {
      await pressPad(page, PAD.down);
    }
    for (let column = 0; column < index % 3; column += 1) {
      await pressPad(page, PAD.right);
    }
    await pressPad(page, PAD.a);
    await waitForScene(page, GAME_ID);
    await waitForState(page, { phase: "title", device: "gamepad" });

    await pressPad(page, PAD.a);
    await waitForState(page, { phase: "harbour" });
    await act(page, "startGame", FIGHT_SECOND_SEED);
    // Cast Off is focused at the first quay.
    await waitForState(page, { phase: "harbour", focus: 4 });
    await pressPad(page, PAD.a);
    await waitForState(page, { phase: "chart", focus: 0 });
    await pressPad(page, PAD.right);
    await waitForState(page, { focus: 1 });
    await pressPad(page, PAD.a);
    await waitForState(page, { phase: "sailing", device: "gamepad" });

    // The stick walks. The d-pad only whistles, though it also counts as a direction.
    const start = await readCaptain(page);
    await setSticks(page, 1, 0, 0, 0);
    await waitForWalk(page, start.x, 60);
    await setSticks(page, 0, 0, 0, 0);
    await pressPad(page, PAD.right);
    await waitForState(page, { whistle: "shipshape" });
    await pressPad(page, PAD.up);
    await waitForState(page, { whistle: "allHands" });

    // RB opens the junk pile without also changing the part; A bolts on; LT+X undoes; B closes.
    await pressPad(page, PAD.rb);
    await waitForState(page, { overlay: "build" });
    const partCount = Number((await readState(page))["partCount"]);
    await pressPad(page, PAD.a);
    await waitForState(page, { partCount: partCount + 1 });
    await setButton(page, PAD.lt, true);
    await waitForAnimationFrames(page, 2);
    await pressPad(page, PAD.x);
    await setButton(page, PAD.lt, false);
    await waitForState(page, { partCount });
    await pressPad(page, PAD.b);
    await waitForState(page, { overlay: "none", isPaused: false });

    // LB meets the crew, B says goodbye.
    await pressPad(page, PAD.lb);
    await waitForState(page, { overlay: "crew" });
    await pressPad(page, PAD.b);
    await waitForState(page, { overlay: "none", phase: "sailing" });

    // Menu pauses, A resumes.
    await pressPad(page, PAD.menu);
    await waitForState(page, { isPaused: true });
    await pressPad(page, PAD.a);
    await waitForState(page, { isPaused: false, phase: "sailing" });

    // Fight: walk to the gun, man it, aim with the right stick and fire.
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.invoke("skipLeg");
    });
    await waitForState(page, { phase: "fight" });
    await setSticks(page, 1, 0, 0, 0);
    await waitForStandstill(page);
    await setSticks(page, 0, 0, 0, 0);
    await pressPad(page, PAD.a);
    await waitForStation(page, true);
    expect(await readCursor(page)).toBe("none");
    await setSticks(page, 0, 0, 0.7, -0.7);
    await setButton(page, PAD.rt, true);
    // Only the captain's own shots buzz for 60 ms.
    await page.waitForFunction(() => window.__FAKE_PAD__?.rumbles.includes(60), undefined, {
      timeout: 10_000,
    });
    await setButton(page, PAD.rt, false);
    await setSticks(page, 0, 0, 0, 0);

    // Pulling the pad out pauses; plugging it back in carries on where it was.
    await page.evaluate(() => {
      if (window.__FAKE_PAD__) window.__FAKE_PAD__.connected = false;
    });
    await waitForState(page, { isPaused: true });
    await page.evaluate(() => {
      if (window.__FAKE_PAD__) window.__FAKE_PAD__.connected = true;
    });
    await waitForAnimationFrames(page, 3);
    await pressPad(page, PAD.b);
    await waitForState(page, { isPaused: false, phase: "fight" });

    // Winning opens the chart, which ignores a button still being mashed, then listens.
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.invoke("winEncounter");
    });
    await pressPad(page, PAD.a);
    await waitForState(page, { phase: "chart", columnIndex: 1 });
    await waitForAnimationFrames(page, 40);
    await pressPad(page, PAD.a);
    await waitForState(page, { phase: "sailing", columnIndex: 1 });

    await pressPad(page, PAD.menu);
    await waitForState(page, { isPaused: true });
    await pressPad(page, PAD.right);
    await pressPad(page, PAD.a);
    await waitForScene(page, "launcher");
    await page.waitForFunction(() => window.__GAME_DEBUG__?.getActive() === null);
    expect(await readCursor(page)).toBe("default");

    errors.assertNoErrors();
  });
});
