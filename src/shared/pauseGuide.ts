import type { Canvas } from "excalibur";
import { createCrispCanvas, traceRoundedRect, UI_FONT_FAMILY } from "./ui.ts";
import { drawInlineHintLine, type InlineHintToken } from "./xboxIcons.ts";

export const PAUSE_GUIDE_CARD_WIDTH = 516;
export const PAUSE_GUIDE_CARD_HEIGHT = 388;

const PAUSE_GUIDE_BG_HEX = "rgba(15, 23, 42, 0.94)";
const PAUSE_GUIDE_BORDER_HEX = "#475569";
const PAUSE_GUIDE_BODY_HEX = "#cbd5e1";

export interface PauseControlRow {
  readonly action: string;
  readonly tokens: readonly InlineHintToken[];
}

export interface PauseGuideTip {
  readonly title: string;
  readonly colorHex: string;
  readonly line1: readonly InlineHintToken[];
  readonly line2: readonly InlineHintToken[];
}

export interface PauseControlsCardOptions {
  readonly rows: readonly PauseControlRow[];
  readonly rowStartY: number;
  readonly rowStepY: number;
}

export interface PauseTipsCardOptions {
  readonly tips: readonly PauseGuideTip[];
  readonly titleColorHex?: string;
}

function drawPauseCardFrame(ctx: CanvasRenderingContext2D): void {
  traceRoundedRect(ctx, 1.5, 1.5, PAUSE_GUIDE_CARD_WIDTH - 3, PAUSE_GUIDE_CARD_HEIGHT - 3, 10);
  ctx.fillStyle = PAUSE_GUIDE_BG_HEX;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = PAUSE_GUIDE_BORDER_HEX;
  ctx.stroke();
}

/**
 * Renders a 10-foot "CONTROLS" pause guide card with action labels, flat Xbox
 * button glyphs, and vertically-aligned dotted leader lines.
 */
export function createPauseControlsCardCanvas(options: PauseControlsCardOptions): Canvas {
  return createCrispCanvas({
    width: PAUSE_GUIDE_CARD_WIDTH,
    height: PAUSE_GUIDE_CARD_HEIGHT,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      drawPauseCardFrame(ctx);

      ctx.font = `700 20px ${UI_FONT_FAMILY}`;
      ctx.fillStyle = "#fde047";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("CONTROLS", PAUSE_GUIDE_CARD_WIDTH / 2, 30);

      for (let i = 0; i < options.rows.length; i += 1) {
        const row = options.rows[i];
        if (!row) continue;
        const rowY = options.rowStartY + i * options.rowStepY;

        ctx.font = `700 16px ${UI_FONT_FAMILY}`;
        ctx.fillStyle = PAUSE_GUIDE_BODY_HEX;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(row.action, 28, rowY);
        const actionWidth = ctx.measureText(row.action).width;

        const iconsWidth = drawInlineHintLine(ctx, row.tokens, PAUSE_GUIDE_CARD_WIDTH - 28, rowY, {
          fontSize: 15,
          bold: true,
          color: "#94a3b8",
          align: "right",
          glyphHeight: 23,
        });

        const dotGrid = 8;
        const dotStartX = Math.ceil((28 + actionWidth + 14) / dotGrid) * dotGrid;
        const dotEndX =
          Math.floor((PAUSE_GUIDE_CARD_WIDTH - 28 - iconsWidth - 14) / dotGrid) * dotGrid;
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

/**
 * Renders a 10-foot "HOW TO PLAY" pause guide card with colored section headings
 * and two inline-hint instruction lines per tip.
 */
export function createPauseTipsCardCanvas(options: PauseTipsCardOptions): Canvas {
  const titleColorHex = options.titleColorHex ?? "#38bdf8";
  return createCrispCanvas({
    width: PAUSE_GUIDE_CARD_WIDTH,
    height: PAUSE_GUIDE_CARD_HEIGHT,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      drawPauseCardFrame(ctx);

      ctx.font = `700 20px ${UI_FONT_FAMILY}`;
      ctx.fillStyle = titleColorHex;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("HOW TO PLAY", PAUSE_GUIDE_CARD_WIDTH / 2, 30);

      for (let i = 0; i < options.tips.length; i += 1) {
        const tip = options.tips[i];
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
