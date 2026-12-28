import { Scene } from "excalibur";
import { describe, expect, it, vi } from "vitest";
import { games } from "../src/games/registry.ts";
import {
  moveSelection,
  validateGameRegistry,
  wrapDescription,
} from "../src/launcher/navigation.ts";
import { SplashScene } from "../src/launcher/splashScene.ts";
import { UiSoundPlayer } from "../src/shared/audio.ts";
import { createEmptyActionMap, type InputReader } from "../src/shared/input.ts";
import { isCustomGameModule, type GameModule } from "../src/shared/types.ts";

describe("moveSelection", () => {
  it("wraps left and right across items", () => {
    expect(moveSelection(0, 2, 2, "right")).toBe(1);
    expect(moveSelection(1, 2, 2, "right")).toBe(0);
    expect(moveSelection(0, 2, 2, "left")).toBe(1);
  });

  it("moves vertically by column count without going out of bounds", () => {
    expect(moveSelection(0, 4, 2, "down")).toBe(2);
    expect(moveSelection(2, 4, 2, "down")).toBe(2);
    expect(moveSelection(2, 4, 2, "up")).toBe(0);
    expect(moveSelection(0, 4, 2, "up")).toBe(0);
  });

  it("navigates across 11 cards in a 3-column grid including the 4th row", () => {
    expect(moveSelection(0, 11, 3, "down")).toBe(3);
    expect(moveSelection(6, 11, 3, "down")).toBe(9);
    expect(moveSelection(7, 11, 3, "down")).toBe(10);
    expect(moveSelection(8, 11, 3, "down")).toBe(8);
    expect(moveSelection(9, 11, 3, "right")).toBe(10);
    expect(moveSelection(10, 11, 3, "right")).toBe(0);
    expect(moveSelection(10, 11, 3, "up")).toBe(7);
  });

  it("navigates across 13 cards in a 3-column grid including the 5th row", () => {
    expect(moveSelection(9, 13, 3, "down")).toBe(12);
    expect(moveSelection(10, 13, 3, "down")).toBe(10);
    expect(moveSelection(12, 13, 3, "right")).toBe(0);
    expect(moveSelection(0, 13, 3, "left")).toBe(12);
    expect(moveSelection(12, 13, 3, "up")).toBe(9);
  });

  it("returns -1 for empty lists", () => {
    expect(moveSelection(0, 0, 2, "right")).toBe(-1);
  });
});

describe("validateGameRegistry", () => {
  it("validates the registered example games and creates scenes", async () => {
    expect(() => {
      validateGameRegistry(games);
    }).not.toThrow();
    expect(games.length).toBe(15);

    const mockInput: InputReader = {
      getSnapshot: () => ({
        held: createEmptyActionMap(),
        justPressed: createEmptyActionMap(),
        moveX: 0,
        moveY: 0,
        aimX: 0,
        aimY: 0,
        gamepadConnected: false,
      }),
      isHeld: () => false,
      justPressed: () => false,
    };

    const mockContext = {
      input: mockInput,
      returnToLauncher: () => {},
    };

    for (const game of games) {
      expect(game.previewImage.length).toBeGreaterThan(0);
      if (isCustomGameModule(game)) {
        expect(typeof game.mount).toBe("function");
      } else {
        expect(await game.createScene(mockContext)).toBeInstanceOf(Scene);
      }
    }
  }, 30_000);

  it("throws on duplicate game ids", () => {
    const duplicate: GameModule = {
      id: "dup",
      title: "Dup",
      description: "Duplicate",
      previewImage: "",
      createScene: () => new Scene(),
    };
    expect(() => {
      validateGameRegistry([duplicate, duplicate]);
    }).toThrow(/Duplicate game id/);
  });
});

describe("SplashScene", () => {
  it("unlocks audio and invokes onStart once", () => {
    const mockInput: InputReader = {
      getSnapshot: () => ({
        held: createEmptyActionMap(),
        justPressed: createEmptyActionMap(),
        moveX: 0,
        moveY: 0,
        aimX: 0,
        aimY: 0,
        gamepadConnected: false,
      }),
      isHeld: () => false,
      justPressed: () => false,
    };

    const sounds = new UiSoundPlayer(() => null);
    const onStart = vi.fn();
    const splash = new SplashScene(mockInput, sounds, onStart);

    splash.triggerStart();
    splash.triggerStart();

    expect(onStart).toHaveBeenCalledOnce();
  });
});

describe("wrapDescription", () => {
  it("wraps cleanly within maxLines and normalizes repeated whitespace without bogus ellipsis", () => {
    expect(wrapDescription("Short   description  text", 40, 2)).toBe("Short description text");
    expect(
      wrapDescription(
        "Twin-stick bullet-hell arena shooter with grenades and reactive heavy metal.",
        40,
        2,
      ),
    ).toBe("Twin-stick bullet-hell arena shooter\nwith grenades and reactive heavy metal.");
    expect(
      wrapDescription(
        "Twin-stick bullet-hell arena shooter with grenades and reactive heavy metal music.",
        32,
        2,
      ),
    ).toBe("Twin-stick bullet-hell arena\nshooter with grenades and...");
  });

  it("enforces maxLines = 1 without overflowing into extra lines", () => {
    const wrapped = wrapDescription(
      "Twin-stick bullet-hell arena shooter with grenades and reactive heavy metal.",
      30,
      1,
    );
    expect(wrapped.split("\n")).toHaveLength(1);
    expect(wrapped.endsWith("...")).toBe(true);
    expect(wrapped.length).toBeLessThanOrEqual(30);
  });

  it("handles empty or whitespace-only input", () => {
    expect(wrapDescription("   ", 40, 2)).toBe("");
  });

  it("keeps every line strictly within maxCharsPerLine for long words and only adds ellipsis when truncated", () => {
    // Word exceeding maxChars on second line is truncated to <= 10 chars
    const longSecondWord = wrapDescription("hello supercalifragilistic", 10, 2);
    const linesA = longSecondWord.split("\n");
    expect(linesA).toEqual(["hello", "superca..."]);
    for (const line of linesA) {
      expect(line.length).toBeLessThanOrEqual(10);
    }

    // Long word that fits cleanly across 2 lines has no bogus ellipsis
    const exactFit = wrapDescription("supercalifragilistic", 10, 2);
    expect(exactFit).toBe("supercalif\nragilistic");

    // Long word that still overflows 2 lines truncates cleanly with ellipsis within limit
    const overflow = wrapDescription("supercalifragilisticexpialidocious", 10, 2);
    const linesC = overflow.split("\n");
    expect(linesC).toHaveLength(2);
    expect(linesC[1]?.endsWith("...")).toBe(true);
    for (const line of linesC) {
      expect(line.length).toBeLessThanOrEqual(10);
    }
  });

  it("wraps across up to 3 lines using a custom pixel measureWidth callback without mid-word ellipsis cuts", () => {
    // Proportional width mock: narrow chars (i, l, t, space) = 4px, standard chars = 7px
    const measurePx = (value: string): number => {
      let width = 0;
      for (const ch of value) {
        width += "ilt .,:;-'".includes(ch) ? 4 : 7;
      }
      return width;
    };

    const fullDesc =
      "1–2P local co-op heavy metal twin-stick shooter. Master active reloads, dash & amp blasts, unlock weapons & perks, and battle huge bosses.";
    const wrapped = wrapDescription(fullDesc, 334, 3, measurePx);
    const lines = wrapped.split("\n");
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines.length).toBeLessThanOrEqual(3);
    expect(wrapped.endsWith("...")).toBe(false);
    for (const line of lines) {
      expect(measurePx(line)).toBeLessThanOrEqual(334);
    }

    // When text overflows maxLines, trims whole trailing word before adding ellipsis instead of mid-word cut
    const truncated = wrapDescription(
      "Dodge busy traffic, ride logs & diving turtles across the river",
      200,
      1,
      measurePx,
    );
    expect(truncated.split("\n")).toHaveLength(1);
    expect(truncated.endsWith("...")).toBe(true);
    expect(measurePx(truncated)).toBeLessThanOrEqual(200);
    expect(truncated).not.toMatch(/\bdiv\.\.\.$/);
  });
});
