import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  PAUSE_GUIDE_CARD_HEIGHT,
  PAUSE_GUIDE_CARD_WIDTH,
  createPauseControlsCardCanvas,
  createPauseTipsCardCanvas,
} from "../src/shared/pauseGuide.ts";
import { installCanvasMock } from "./helpers/canvasMock.ts";

describe("pauseGuide cards", () => {
  let restoreCanvas: () => void;

  beforeAll(() => {
    restoreCanvas = installCanvasMock();
  });

  afterAll(() => {
    restoreCanvas();
  });

  it("renders controls card with header, action rows, glyphs, and dotted leaders", () => {
    const canvas = createPauseControlsCardCanvas({
      rows: [
        { action: "Move", tokens: [{ glyph: "LS" }] },
        { action: "Swap", tokens: [{ glyph: "Y" }, " / ", { glyph: "DPAD" }] },
      ],
      rowStartY: 86,
      rowStepY: 48,
    });

    expect(canvas.width).toBe(PAUSE_GUIDE_CARD_WIDTH);
    expect(canvas.height).toBe(PAUSE_GUIDE_CARD_HEIGHT);

    const fillText = vi.fn();
    const setLineDash = vi.fn();
    const fakeCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillText,
      setLineDash,
      measureText: (text: string) => ({ width: text.length * 8 }),
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      lineCap: "butt",
      font: "",
      textAlign: "left",
      textBaseline: "alphabetic",
    } as unknown as CanvasRenderingContext2D;

    canvas.execute(fakeCtx);
    expect(fillText).toHaveBeenCalledWith("CONTROLS", PAUSE_GUIDE_CARD_WIDTH / 2, 30);
    expect(fillText).toHaveBeenCalledWith("Move", 28, 86);
    expect(fillText).toHaveBeenCalledWith("Swap", 28, 134);
    expect(setLineDash).toHaveBeenCalledWith([1, 7]);
  });

  it("renders tips card with default and custom accent title colors", () => {
    const tips = [
      {
        title: "TIP ONE",
        colorHex: "#fde047",
        line1: ["Press ", { glyph: "A" }, " to boost."],
        line2: ["Hold ", { glyph: "RT" }, " to accelerate."],
      },
    ] as const;

    const defaultCard = createPauseTipsCardCanvas({ tips });
    const customCard = createPauseTipsCardCanvas({ tips, titleColorHex: "#4ade80" });
    expect(defaultCard.width).toBe(PAUSE_GUIDE_CARD_WIDTH);
    expect(customCard.height).toBe(PAUSE_GUIDE_CARD_HEIGHT);

    const fillText = vi.fn();
    const fakeCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      closePath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillText,
      measureText: (text: string) => ({ width: text.length * 7 }),
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      font: "",
      textAlign: "left",
      textBaseline: "alphabetic",
    } as unknown as CanvasRenderingContext2D;

    defaultCard.execute(fakeCtx);
    customCard.execute(fakeCtx);
    expect(fillText).toHaveBeenCalledWith("HOW TO PLAY", PAUSE_GUIDE_CARD_WIDTH / 2, 30);
    expect(fillText).toHaveBeenCalledWith("TIP ONE", 28, 72);
  });
});
