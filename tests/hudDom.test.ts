import { describe, expect, it, vi } from "vitest";
import {
  createKeycapFactory,
  createSvgElement,
  fitHudToCanvas,
  formatClock,
  getActiveInputMode,
  HUD_HEIGHT,
  HUD_WIDTH,
} from "../src/shared/hudDom.ts";
import { FakeDocument } from "./helpers/fakeDom.ts";

function fakeDocument(): Document {
  return new FakeDocument() as unknown as Document;
}

describe("createSvgElement", () => {
  it("creates the element in the SVG namespace", () => {
    const doc = fakeDocument();
    const createElementNS = vi.spyOn(doc, "createElementNS");
    expect(createSvgElement(doc, "path").tagName.toLowerCase()).toBe("path");
    expect(createElementNS).toHaveBeenCalledWith("http://www.w3.org/2000/svg", "path");
  });

  it("falls back to a plain element where SVG is missing", () => {
    const createElement = vi.fn((tag: string) => ({ tagName: tag }));
    const doc = { createElement } as unknown as Document;
    expect(createSvgElement(doc, "path").tagName).toBe("span");
  });
});

describe("createKeycapFactory", () => {
  it("uses the game's class and marks inline keycaps", () => {
    const doc = fakeDocument();
    const createKeycap = createKeycapFactory("td-keycap");
    const block = createKeycap(doc, "ESC");
    expect([block.className, block.textContent]).toEqual(["td-keycap", "ESC"]);
    expect(createKeycap(doc, "E", true).className).toBe("td-keycap inline");
  });
});

describe("fitHudToCanvas", () => {
  const transformFor = (width: number, height: number): string => {
    const root = fakeDocument().createElement("div");
    fitHudToCanvas(root, width, height);
    return root.style.transform;
  };

  it("scales to the tighter side and never below a readable size", () => {
    expect(transformFor(HUD_WIDTH, HUD_HEIGHT)).toBe("translate(-50%, -50%) scale(1)");
    expect(transformFor(1920, 1080)).toBe("translate(-50%, -50%) scale(1.5)");
    expect(transformFor(1920, 720)).toBe("translate(-50%, -50%) scale(1)");
    expect(transformFor(100, 100)).toBe("translate(-50%, -50%) scale(0.25)");
  });
});

describe("formatClock", () => {
  it("pads, rounds down and never goes negative", () => {
    expect([0, 9.99, 61, 3599, 6000, -5].map(formatClock)).toEqual([
      "00:00",
      "00:09",
      "01:01",
      "59:59",
      "100:00",
      "00:00",
    ]);
  });
});

describe("getActiveInputMode", () => {
  const reader = (kind: string | null, gamepadConnected: boolean) => ({
    getLastActiveBinding: () => (kind === null ? null : { kind }),
    getSnapshot: () => ({ gamepadConnected }),
  });

  it("follows the device used last, whatever else is connected", () => {
    expect(getActiveInputMode(reader("gamepad", false))).toBe("xbox");
    expect(getActiveInputMode(reader("keyboard-mouse", true))).toBe("keyboard-mouse");
  });

  it("goes by the connected controller before any input", () => {
    expect(getActiveInputMode(reader(null, true))).toBe("xbox");
    expect(getActiveInputMode(reader(null, false))).toBe("keyboard-mouse");
    expect(getActiveInputMode({ getSnapshot: () => ({ gamepadConnected: true }) })).toBe("xbox");
  });
});
