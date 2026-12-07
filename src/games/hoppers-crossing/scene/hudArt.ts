import type { Canvas } from "excalibur";
import { createCrispCanvas, traceRoundedRect, UI_FONT_FAMILY } from "../../../shared/ui.ts";
import { drawInlineHintLine, type InlineHintToken } from "../../../shared/xboxIcons.ts";
import { HOME_BAY_COUNT, MAX_LIVES } from "../config.ts";

export const HUD_SIDE_PANEL_W = 232;
export const PAUSE_CARD_W = 516;
export const PAUSE_CARD_H = 388;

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

const SCORING_GUIDE_ROWS: readonly {
  readonly label: string;
  readonly pts: string;
  readonly color: string;
}[] = [
  { label: "Forward Step", pts: "+10", color: "#cbd5e1" },
  { label: "Home Bay", pts: "+50", color: "#4ade80" },
  { label: "Time Bonus", pts: "+10/s", color: "#38bdf8" },
  { label: "Bonus Fly", pts: "+200", color: "#fde047" },
  { label: "Lady Frog", pts: "+200", color: "#f472b6" },
  { label: "Level Clear", pts: "+1000", color: "#fb923c" },
];

function drawPauseCardFrame(ctx: CanvasRenderingContext2D): void {
  traceRoundedRect(ctx, 1.5, 1.5, PAUSE_CARD_W - 3, PAUSE_CARD_H - 3, 10);
  ctx.fillStyle = PAUSE_GUIDE_BG_HEX;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = PAUSE_GUIDE_BORDER_HEX;
  ctx.stroke();
}

export function createHomeBaysCanvas(getFilledCount: () => number): Canvas {
  return createCrispCanvas({
    width: 190,
    height: 28,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      const filledCount = getFilledCount();
      const spacing = 36;
      const startX = 23;
      for (let i = 0; i < HOME_BAY_COUNT; i += 1) {
        const cx = startX + i * spacing;
        const filled = i < filledCount;
        ctx.beginPath();
        ctx.arc(cx, 14, 10, 0, Math.PI * 2);
        ctx.fillStyle = filled ? "#22c55e" : "#1e293b";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = filled ? "#86efac" : "#475569";
        ctx.stroke();
        if (filled) {
          ctx.beginPath();
          ctx.arc(cx - 3, 12, 2, 0, Math.PI * 2);
          ctx.arc(cx + 3, 12, 2, 0, Math.PI * 2);
          ctx.fillStyle = "#fef08a";
          ctx.fill();
        }
      }
    },
  });
}

export function createLivesCanvas(getLivesCount: () => number): Canvas {
  return createCrispCanvas({
    width: 200,
    height: 40,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      const count = Math.max(0, Math.min(MAX_LIVES, getLivesCount()));
      const spacing = 36;
      const totalW = (MAX_LIVES - 1) * spacing;
      const startX = 100 - totalW / 2;
      for (let i = 0; i < MAX_LIVES; i += 1) {
        const cx = startX + i * spacing;
        const active = i < count;
        ctx.beginPath();
        ctx.ellipse(cx, 22, 11, 10, 0, 0, Math.PI * 2);
        ctx.fillStyle = active ? "#22c55e" : "#1e293b";
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = active ? "#86efac" : "#334155";
        ctx.stroke();
        if (active) {
          ctx.fillStyle = "#fef08a";
          ctx.beginPath();
          ctx.arc(cx - 5, 14, 3, 0, Math.PI * 2);
          ctx.arc(cx + 5, 14, 3, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#090d16";
          ctx.beginPath();
          ctx.arc(cx - 5, 14, 1.3, 0, Math.PI * 2);
          ctx.arc(cx + 5, 14, 1.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    },
  });
}

export function createScoringGuideCanvas(): Canvas {
  return createCrispCanvas({
    width: HUD_SIDE_PANEL_W,
    height: 264,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      traceRoundedRect(ctx, 1, 1, HUD_SIDE_PANEL_W - 2, 262, 6);
      ctx.fillStyle = "rgba(13, 21, 38, 0.94)";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#334155";
      ctx.stroke();

      ctx.font = `700 14px ${UI_FONT_FAMILY}`;
      ctx.fillStyle = "#94a3b8";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("SCORING GUIDE", HUD_SIDE_PANEL_W / 2, 26);

      for (let i = 0; i < SCORING_GUIDE_ROWS.length; i += 1) {
        const row = SCORING_GUIDE_ROWS[i];
        if (!row) continue;
        const y = 62 + i * 33;
        ctx.font = `600 14px ${UI_FONT_FAMILY}`;
        ctx.fillStyle = "#cbd5e1";
        ctx.textAlign = "left";
        ctx.fillText(row.label, 18, y);

        ctx.font = `700 14px ${UI_FONT_FAMILY}`;
        ctx.fillStyle = row.color;
        ctx.textAlign = "right";
        ctx.fillText(row.pts, HUD_SIDE_PANEL_W - 18, y);
      }
    },
  });
}

export function createQuickControlsCanvas(): Canvas {
  return createCrispCanvas({
    width: HUD_SIDE_PANEL_W,
    height: 168,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      traceRoundedRect(ctx, 1, 1, HUD_SIDE_PANEL_W - 2, 166, 6);
      ctx.fillStyle = "rgba(13, 21, 38, 0.94)";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#334155";
      ctx.stroke();

      ctx.font = `700 14px ${UI_FONT_FAMILY}`;
      ctx.fillStyle = "#94a3b8";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("CONTROLS", HUD_SIDE_PANEL_W / 2, 26);

      drawInlineHintLine(
        ctx,
        [{ glyph: "DPAD" }, " / ", { glyph: "LS" }, "  Hop"],
        HUD_SIDE_PANEL_W / 2,
        68,
        {
          fontSize: 15,
          bold: true,
          color: "#e2e8f0",
          align: "center",
          glyphHeight: 22,
        },
      );
      drawInlineHintLine(ctx, [{ glyph: "MENU" }, "  Pause & Guide"], HUD_SIDE_PANEL_W / 2, 108, {
        fontSize: 14,
        bold: true,
        color: "#cbd5e1",
        align: "center",
        glyphHeight: 20,
      });
      ctx.font = `500 12.5px ${UI_FONT_FAMILY}`;
      ctx.fillStyle = "#94a3b8";
      ctx.textAlign = "center";
      ctx.fillText("PC: WASD / Arrows · Esc", HUD_SIDE_PANEL_W / 2, 144);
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
