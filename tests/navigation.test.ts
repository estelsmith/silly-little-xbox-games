import { Scene } from "excalibur";
import { describe, expect, it } from "vitest";
import { games } from "../src/games/registry.ts";
import { moveSelection, validateGameRegistry } from "../src/launcher/navigation.ts";
import type { GameModule } from "../src/shared/types.ts";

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

  it("returns -1 for empty lists", () => {
    expect(moveSelection(0, 0, 2, "right")).toBe(-1);
  });
});

describe("validateGameRegistry", () => {
  it("validates the registered example games", () => {
    expect(() => {
      validateGameRegistry(games);
    }).not.toThrow();
    expect(games.length).toBe(2);
  });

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
