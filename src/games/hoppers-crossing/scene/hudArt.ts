import type { Canvas } from "excalibur";
import { createCrispCanvas, traceRoundedRect, UI_FONT_FAMILY } from "../../../shared/ui.ts";
import { drawInlineHintLine, type InlineHintToken } from "../../../shared/xboxIcons.ts";
import { MAX_LIVES } from "../config.ts";

export const PAUSE_CARD_W = 516;
export const PAUSE_CARD_H = 388;
export const LIVES_CANVAS_W = 192;
const LIVES_CANVAS_H = 34;

const HUD_PILL_BG_HEX = "rgba(9, 15, 29, 0.78)";
const HUD_PILL_BORDER_HEX = "rgba(148, 163, 184, 0.32)";
const PAUSE_GUIDE_BG_HEX = "rgba(15, 23, 42, 0.94)";
const PAUSE_GUIDE_BORDER_HEX = "#475569";
const PAUSE_GUIDE_BODY_HEX = "#cbd5e1";

const PAUSE_CONTROL_ROWS: readonly {
  readonly action: string;
  readonly tokens: readonly InlineHintToken[];
}[] = [
  { action: "Hop (4 Directions)", tokens: [{ glyph: "DPAD" }, " / ", { glyph: "LS" }] },
  { action: "Pause / Resume", tokens: [{ glyph: "MENU" }] },
  { action: "Menu Select", tokens: [{ glyph: "A" }] },
  { action: "Menu Back", tokens: [{ glyph: "B" }] },
];

const PAUSE_GUIDE_TIPS: readonly {
  readonly title: string;
  readonly colorHex: string;
  readonly line1: readonly InlineHintToken[];
  readonly line2: readonly InlineHintToken[];
}[] = [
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

function drawPauseCardFrame(ctx: CanvasRenderingContext2D): void {
  traceRoundedRect(ctx, 1.5, 1.5, PAUSE_CARD_W - 3, PAUSE_CARD_H - 3, 10);
  ctx.fillStyle = PAUSE_GUIDE_BG_HEX;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = PAUSE_GUIDE_BORDER_HEX;
  ctx.stroke();
}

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
  return createCrispCanvas({
    width: PAUSE_CARD_W,
    height: PAUSE_CARD_H,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      drawPauseCardFrame(ctx);

      ctx.font = `700 20px ${UI_FONT_FAMILY}`;
      ctx.fillStyle = "#fde047";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("CONTROLS", PAUSE_CARD_W / 2, 30);

      for (let i = 0; i < PAUSE_CONTROL_ROWS.length; i += 1) {
        const row = PAUSE_CONTROL_ROWS[i];
        if (!row) continue;
        const rowY = 112 + i * 64;

        ctx.font = `700 16px ${UI_FONT_FAMILY}`;
        ctx.fillStyle = PAUSE_GUIDE_BODY_HEX;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(row.action, 28, rowY);
        const actionWidth = ctx.measureText(row.action).width;

        const iconsWidth = drawInlineHintLine(ctx, row.tokens, PAUSE_CARD_W - 28, rowY, {
          fontSize: 15,
          bold: true,
          color: "#94a3b8",
          align: "right",
          glyphHeight: 23,
        });

        const dotGrid = 8;
        const dotStartX = Math.ceil((28 + actionWidth + 14) / dotGrid) * dotGrid;
        const dotEndX = Math.floor((PAUSE_CARD_W - 28 - iconsWidth - 14) / dotGrid) * dotGrid;
        if (dotEndX > dotStartX) {
          ctx.save();
          ctx.strokeStyle = "rgba(148, 163, 184, 0.24)";
          ctx.lineWidth = 1.6;
          ctx.lineCap = "round";
          ctx.setLineDash([1, 7]);
          ctx.beginPath();
          ctx.moveTo(dotStartX, rowY + 1);
          ctx.lineTo(dotEndX, rowY + 1);
          ctx.stroke();
          ctx.restore();
        }
      }
    },
  });
}

export function createPauseTipsCanvas(): Canvas {
  return createCrispCanvas({
    width: PAUSE_CARD_W,
    height: PAUSE_CARD_H,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      drawPauseCardFrame(ctx);

      ctx.font = `700 20px ${UI_FONT_FAMILY}`;
      ctx.fillStyle = "#4ade80";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("HOW TO PLAY", PAUSE_CARD_W / 2, 30);

      for (let i = 0; i < PAUSE_GUIDE_TIPS.length; i += 1) {
        const tip = PAUSE_GUIDE_TIPS[i];
        if (!tip) continue;
        const baseY = 72 + i * 84;

        ctx.font = `700 15px ${UI_FONT_FAMILY}`;
        ctx.fillStyle = tip.colorHex;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(tip.title, 28, baseY);

        drawInlineHintLine(ctx, tip.line1, 28, baseY + 24, {
          fontSize: 14,
          color: PAUSE_GUIDE_BODY_HEX,
          align: "left",
          glyphHeight: 19,
        });
        drawInlineHintLine(ctx, tip.line2, 28, baseY + 47, {
          fontSize: 14,
          color: PAUSE_GUIDE_BODY_HEX,
          align: "left",
          glyphHeight: 19,
        });
      }
    },
  });
}
