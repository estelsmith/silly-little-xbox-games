import type { Canvas } from "excalibur";
import {
  PAUSE_GUIDE_CARD_HEIGHT,
  PAUSE_GUIDE_CARD_WIDTH,
  createPauseControlsCardCanvas,
  createPauseTipsCardCanvas,
  type PauseControlRow,
  type PauseGuideTip,
} from "../../../shared/pauseGuide.ts";
import { createCrispCanvas, traceRoundedRect } from "../../../shared/ui.ts";
import { MAX_LIVES } from "../config.ts";

export const PAUSE_CARD_W = PAUSE_GUIDE_CARD_WIDTH;
export const PAUSE_CARD_H = PAUSE_GUIDE_CARD_HEIGHT;
export const LIVES_CANVAS_W = 192;
const LIVES_CANVAS_H = 34;

const HUD_PILL_BG_HEX = "rgba(9, 15, 29, 0.78)";
const HUD_PILL_BORDER_HEX = "rgba(148, 163, 184, 0.32)";

const PAUSE_CONTROL_ROWS: readonly PauseControlRow[] = [
  { action: "Hop (4 Directions)", tokens: [{ glyph: "DPAD" }, " / ", { glyph: "LS" }] },
  { action: "Pause / Resume", tokens: [{ glyph: "MENU" }] },
  { action: "Menu Select", tokens: [{ glyph: "A" }] },
  { action: "Menu Back", tokens: [{ glyph: "B" }] },
];

const PAUSE_GUIDE_TIPS: readonly PauseGuideTip[] = [
  {
    title: "BUSY HIGHWAY & SAFE MEDIAN",
    colorHex: "#fde047",
    line1: ["Hop across 5 lanes of cars, trucks, and race cars."],
    line2: ["Rest safely on the center median before the river."],
  },
  {
    title: "LOGS, TURTLES & PREDATORS",
    colorHex: "#38bdf8",
    line1: ["Ride logs & turtles—watch for flashing turtles diving!"],
    line2: ["On Level 2+, dodge snakes on logs & crocodile jaws."],
  },
  {
    title: "FIVE HOME BAYS & TIMER",
    colorHex: "#4ade80",
    line1: ["Fill all 5 lily-pad bays to clear the level (+1,000)."],
    line2: ["Beat the countdown clock—unused seconds add points!"],
  },
  {
    title: "BONUS FLIES & LADY FROG",
    colorHex: "#f472b6",
    line1: ["Grab shimmering bay flies (+200) before they vanish."],
    line2: ["Pick up the pink Lady Frog on logs & escort her home!"],
  },
];

export function createHudPillCanvas(width: number, height: number): Canvas {
  return createCrispCanvas({
    width,
    height,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      traceRoundedRect(ctx, 1, 1, width - 2, height - 2, height / 2);
      ctx.fillStyle = HUD_PILL_BG_HEX;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = HUD_PILL_BORDER_HEX;
      ctx.stroke();
    },
  });
}

export function createLivesCanvas(getLivesCount: () => number): Canvas {
  return createCrispCanvas({
    width: LIVES_CANVAS_W,
    height: LIVES_CANVAS_H,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      const count = Math.max(0, Math.min(MAX_LIVES, getLivesCount()));
      if (count === 0) {
        return;
      }
      const spacing = 34;
      const pillW = count * spacing + 16;
      const pillX = LIVES_CANVAS_W - pillW;
      traceRoundedRect(ctx, pillX + 1, 1, pillW - 2, LIVES_CANVAS_H - 2, LIVES_CANVAS_H / 2);
      ctx.fillStyle = HUD_PILL_BG_HEX;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = HUD_PILL_BORDER_HEX;
      ctx.stroke();

      const startX = LIVES_CANVAS_W - 24;
      for (let i = 0; i < count; i += 1) {
        const cx = startX - i * spacing;
        ctx.beginPath();
        ctx.ellipse(cx, 19, 10, 9, 0, 0, Math.PI * 2);
        ctx.fillStyle = "#22c55e";
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "#86efac";
        ctx.stroke();

        ctx.fillStyle = "#fef08a";
        ctx.beginPath();
        ctx.arc(cx - 4.5, 11.5, 2.8, 0, Math.PI * 2);
        ctx.arc(cx + 4.5, 11.5, 2.8, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#090d16";
        ctx.beginPath();
        ctx.arc(cx - 4.5, 11.5, 1.2, 0, Math.PI * 2);
        ctx.arc(cx + 4.5, 11.5, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  });
}

export function createPauseControlsCanvas(): Canvas {
  return createPauseControlsCardCanvas({
    rows: PAUSE_CONTROL_ROWS,
    rowStartY: 112,
    rowStepY: 64,
  });
}

export function createPauseTipsCanvas(): Canvas {
  return createPauseTipsCardCanvas({
    tips: PAUSE_GUIDE_TIPS,
    titleColorHex: "#4ade80",
  });
}
