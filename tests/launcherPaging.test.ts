import {
  PointerButton,
  PointerType,
  Rectangle,
  Scene,
  type Actor,
  type Engine,
  type ImageSource,
} from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { LauncherScene } from "../src/launcher/launcherScene.ts";
import { UiSoundPlayer } from "../src/shared/audio.ts";
import { createEmptyActionMap, type InputAction, type InputReader } from "../src/shared/input.ts";
import type { GameModule } from "../src/shared/types.ts";
import { installCanvasMock } from "./helpers/canvasMock.ts";

const COLUMNS = 3;
const VISIBLE_CARDS = 9;
const SCREEN_WIDTH = 1280;
const SCREEN_HEIGHT = 720;
const HEADER_BOTTOM = 112;
const INDICATOR_TOP = SCREEN_HEIGHT - 62;
const FOCUS_SCALE = 1.035;

interface LauncherHarness {
  readonly launcher: LauncherScene;
  readonly games: readonly GameModule[];
  readonly launchedIds: readonly string[];
  press(action: InputAction): void;
  cards(): readonly Actor[];
  card(index: number): Actor;
  selectedIndex(): number;
  visibleIndices(): readonly number[];
  click(index: number): void;
}

function createHarness(gameCount: number): LauncherHarness {
  const games: readonly GameModule[] = Array.from({ length: gameCount }, (_, index) => ({
    id: `game-${String(index)}`,
    title: `Game ${String(index)}`,
    description: "A small game used to fill the launcher grid.",
    previewImage: "data:image/svg+xml,<svg/>",
    createScene: () => new Scene(),
  }));
  const previewImages = new Map<string, ImageSource>(
    games.map((game) => [
      game.id,
      {
        isLoaded: true,
        toSprite: () => new Rectangle({ width: 320, height: 180 }),
      } as unknown as ImageSource,
    ]),
  );

  let justPressed = createEmptyActionMap();
  const input: InputReader = {
    getSnapshot: () => ({
      held: createEmptyActionMap(),
      justPressed,
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected: false,
    }),
    isHeld: () => false,
    justPressed: (action) => justPressed[action],
  };

  const engine = {
    drawWidth: SCREEN_WIDTH,
    drawHeight: SCREEN_HEIGHT,
    input: { pointers: { primary: {} } },
    goToScene: vi.fn().mockResolvedValue(undefined),
  } as unknown as Engine;

  const launchedIds: string[] = [];
  const launcher = new LauncherScene(
    games,
    input,
    previewImages,
    new UiSoundPlayer(() => null),
    undefined,
    (game) => {
      launchedIds.push(game.id);
    },
  );
  launcher.onInitialize(engine);
  launcher.onActivate();

  const cards = (): readonly Actor[] =>
    launcher.actors.filter((actor) => actor.z === 1 || actor.z === 3);
  const card = (index: number): Actor => {
    const found = cards()[index];
    if (!found) {
      throw new Error(`No launcher card at index ${String(index)}.`);
    }
    return found;
  };

  return {
    launcher,
    games,
    launchedIds,
    press(action): void {
      justPressed = { ...createEmptyActionMap(), [action]: true };
      launcher.onPreUpdate(engine);
      justPressed = createEmptyActionMap();
      launcher.onPreUpdate(engine);
    },
    cards,
    card,
    selectedIndex: () => cards().findIndex((actor) => actor.z === 3),
    visibleIndices: () =>
      cards().flatMap((actor, index) => (actor.graphics.isVisible ? [index] : [])),
    click(index): void {
      const event = { button: PointerButton.Left, pointerType: PointerType.Mouse };
      const target = card(index);
      target.emit("pointerenter", event as never);
      target.emit("pointerdown", event as never);
      target.emit("pointerup", event as never);
    },
  };
}

function range(start: number, end: number): readonly number[] {
  return Array.from({ length: end - start }, (_, offset) => start + offset);
}

/** The selected card is on screen, clear of the header and page dots, and wears the focus ring. */
function expectSelectionInView(harness: LauncherHarness): void {
  const selected = harness.card(harness.selectedIndex());
  const halfHeight = (selected.height * FOCUS_SCALE) / 2;
  expect(selected.graphics.isVisible).toBe(true);
  expect(selected.pos.y - halfHeight).toBeGreaterThanOrEqual(HEADER_BOTTOM);
  expect(selected.pos.y + halfHeight).toBeLessThanOrEqual(INDICATOR_TOP);

  const focus = harness.launcher.actors.find(
    (actor) => actor.name === "launcher-card-focus-overlay",
  );
  expect(focus?.graphics.isVisible).toBe(true);
  expect(focus?.pos.x).toBe(selected.pos.x);
  expect(focus?.pos.y).toBe(selected.pos.y);
}

describe("LauncherScene paging", () => {
  let restoreCanvas: () => void;

  beforeAll(() => {
    restoreCanvas = installCanvasMock();
  });

  afterAll(() => {
    restoreCanvas();
  });

  it("keeps the original 3x3 layout for 9 games and never scrolls it", () => {
    const harness = createHarness(9);
    const expectOriginalLayout = (): void => {
      expect(harness.visibleIndices()).toEqual(range(0, 9));
      for (const index of range(0, 9)) {
        const card = harness.card(index);
        expect(card.pos.x).toBe(242 + (index % COLUMNS) * 398);
        expect(card.pos.y).toBe(216 + Math.floor(index / COLUMNS) * 172);
      }
    };

    expect(harness.cards()).toHaveLength(9);
    expect(harness.selectedIndex()).toBe(0);
    expectOriginalLayout();

    harness.press("left");
    expect(harness.selectedIndex()).toBe(8);
    expectOriginalLayout();
  });

  it.each([10, 14, 16])(
    "shows the first three rows at the 9-game positions for %i games",
    (count) => {
      const reference = createHarness(9);
      const harness = createHarness(count);

      expect(harness.cards()).toHaveLength(count);
      expect(harness.visibleIndices()).toEqual(range(0, VISIBLE_CARDS));
      for (const index of range(0, VISIBLE_CARDS)) {
        expect(harness.card(index).pos.x).toBe(reference.card(index).pos.x);
        expect(harness.card(index).pos.y).toBe(reference.card(index).pos.y);
      }
      expectSelectionInView(harness);
    },
  );

  it.each([9, 10, 14, 16])("visits all %i cards with right, keeping focus in view", (count) => {
    const harness = createHarness(count);

    for (const index of range(0, count)) {
      expect(harness.selectedIndex()).toBe(index);
      expectSelectionInView(harness);
      harness.press("right");
    }

    expect(harness.selectedIndex()).toBe(0);
    expect(harness.visibleIndices()).toEqual(range(0, VISIBLE_CARDS));
  });

  it("reaches card index 13 with down four times then right, and launches it", () => {
    const harness = createHarness(14);

    for (const expected of [3, 6, 9, 12]) {
      harness.press("down");
      expect(harness.selectedIndex()).toBe(expected);
      expectSelectionInView(harness);
    }
    harness.press("right");
    expect(harness.selectedIndex()).toBe(13);
    expect(harness.visibleIndices()).toEqual(range(6, 14));
    expectSelectionInView(harness);

    harness.press("confirm");
    expect(harness.launchedIds).toEqual(["game-13"]);
  });

  it("scrolls back up only once the selection leaves the visible rows", () => {
    const harness = createHarness(16);
    for (let step = 0; step < 5; step += 1) {
      harness.press("down");
    }
    expect(harness.selectedIndex()).toBe(15);
    expect(harness.visibleIndices()).toEqual(range(9, 16));

    harness.press("up");
    harness.press("up");
    expect(harness.selectedIndex()).toBe(9);
    expect(harness.visibleIndices()).toEqual(range(9, 16));

    harness.press("up");
    expect(harness.selectedIndex()).toBe(6);
    expect(harness.visibleIndices()).toEqual(range(6, 15));
    expectSelectionInView(harness);
  });

  it.each([10, 14, 16])("wraps left from the first of %i cards to the last", (count) => {
    const harness = createHarness(count);
    const lastRow = Math.floor((count - 1) / COLUMNS);

    harness.press("left");

    expect(harness.selectedIndex()).toBe(count - 1);
    expect(harness.visibleIndices()).toEqual(range((lastRow - 2) * COLUMNS, count));
    expectSelectionInView(harness);
  });

  it.each([10, 14, 16])("ignores hover and clicks on hidden cards with %i games", (count) => {
    const harness = createHarness(count);

    for (const index of range(VISIBLE_CARDS, count)) {
      harness.click(index);
    }
    expect(harness.selectedIndex()).toBe(0);
    expect(harness.launchedIds).toEqual([]);

    // Scrolled to the end, the first row is now the hidden one and the last card is live.
    harness.press("left");
    harness.click(0);
    expect(harness.selectedIndex()).toBe(count - 1);
    expect(harness.launchedIds).toEqual([]);

    harness.click(count - 1);
    expect(harness.launchedIds).toEqual([`game-${String(count - 1)}`]);
  });

  it.each([10, 14, 16])("shows the selected row again after leaving with %i games", (count) => {
    const harness = createHarness(count);
    harness.press("left");
    const visibleBefore = harness.visibleIndices();

    harness.launcher.onDeactivate();
    harness.launcher.onActivate();

    expect(harness.cards()).toHaveLength(count);
    expect(harness.selectedIndex()).toBe(count - 1);
    expect(harness.visibleIndices()).toEqual(visibleBefore);
    expectSelectionInView(harness);
  });
});
