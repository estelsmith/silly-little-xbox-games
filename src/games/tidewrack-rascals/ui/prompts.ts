import { UI_FONT_FAMILY, traceRoundedRect } from "../../../shared/ui.ts";
import {
  drawXboxGlyph,
  type InlineHintToken,
  measureXboxGlyphWidth,
} from "../../../shared/xboxIcons.ts";
import { INK, type InkName } from "../art/palette.ts";
import type { DeviceKind } from "../contracts.ts";

type PromptAction =
  "use" | "work" | "special" | "back" | "aim" | "fire" | "build" | "crew" | "whistle";

/** Menu buttons that play has no name for. */
type MenuAction =
  "move" | "choose" | "close" | "place" | "take" | "undo" | "group" | "tabs" | "anywhere";

type TokenPair = Readonly<Record<DeviceKind, readonly InlineHintToken[]>>;

const PLAY_TOKENS: Readonly<Record<PromptAction, TokenPair>> = {
  use: { gamepad: [{ glyph: "A" }], keyboardMouse: ["[Space]"] },
  work: { gamepad: [{ glyph: "X" }], keyboardMouse: ["[R]"] },
  special: { gamepad: [{ glyph: "Y" }], keyboardMouse: ["[Q]"] },
  back: { gamepad: [{ glyph: "B" }], keyboardMouse: ["[B]"] },
  aim: { gamepad: [{ glyph: "RS" }], keyboardMouse: ["[Mouse]"] },
  fire: { gamepad: [{ glyph: "RT" }], keyboardMouse: ["[Click]", " or ", "[E]"] },
  build: { gamepad: [{ glyph: "RB" }], keyboardMouse: ["[F]"] },
  crew: { gamepad: [{ glyph: "LB" }], keyboardMouse: ["[Shift]"] },
  whistle: { gamepad: [{ glyph: "DPAD" }], keyboardMouse: ["[1]", "[2]", "[3]", "[4]"] },
};

const MENU_TOKENS: Readonly<Record<MenuAction, TokenPair>> = {
  move: { gamepad: [{ glyph: "LS" }], keyboardMouse: ["[Arrows]"] },
  choose: { gamepad: [{ glyph: "A" }], keyboardMouse: ["[Enter]"] },
  close: { gamepad: [{ glyph: "B" }], keyboardMouse: ["[Esc]"] },
  place: { gamepad: [{ glyph: "A" }], keyboardMouse: ["[Enter]"] },
  take: { gamepad: [{ glyph: "X" }], keyboardMouse: ["[R]"] },
  undo: { gamepad: [{ glyph: "LT" }, { glyph: "X" }], keyboardMouse: ["[E]", "[X]"] },
  group: { gamepad: [{ glyph: "Y" }], keyboardMouse: ["[Q]"] },
  tabs: { gamepad: [{ glyph: "LB" }, { glyph: "RB" }], keyboardMouse: ["[Shift]", "[F]"] },
  anywhere: { gamepad: [{ glyph: "LT" }], keyboardMouse: ["[E]"] },
};

/** The button for an action: an Xbox glyph, or the key's name in square brackets. */
export function promptTokens(action: PromptAction, device: DeviceKind): readonly InlineHintToken[] {
  return PLAY_TOKENS[action][device];
}

export function menuTokens(action: MenuAction, device: DeviceKind): readonly InlineHintToken[] {
  return MENU_TOKENS[action][device];
}

interface Piece {
  readonly kind: "text" | "key" | "glyph";
  readonly token: InlineHintToken;
  readonly text: string;
}

const KEY = /(\[[^\]]+\])/;

function toPieces(tokens: readonly InlineHintToken[]): Piece[] {
  const pieces: Piece[] = [];
  for (const token of tokens) {
    if (typeof token !== "string") {
      pieces.push({ kind: "glyph", token, text: "" });
      continue;
    }
    for (const part of token.split(KEY)) {
      if (part.startsWith("[") && part.endsWith("]")) {
        pieces.push({ kind: "key", token, text: part.slice(1, -1) });
      } else if (part.length > 0) {
        pieces.push({ kind: "text", token, text: part });
      }
    }
  }
  return pieces;
}

interface HintStyle {
  readonly size: number;
  readonly ink: InkName;
  readonly align?: "left" | "center" | "right";
  readonly bold?: boolean;
  /** Shrinks the whole line to fit. */
  readonly maxWidth?: number;
}

function textFont(size: number, bold: boolean): string {
  return `${bold ? "bold " : ""}${size.toFixed(1)}px ${UI_FONT_FAMILY}`;
}

function pieceWidth(ctx: CanvasRenderingContext2D, piece: Piece, style: HintStyle): number {
  const { size } = style;
  if (piece.kind === "glyph") {
    return typeof piece.token === "string"
      ? 0
      : measureXboxGlyphWidth(piece.token.glyph, size * 1.35) + size * 0.2;
  }
  ctx.font = textFont(size, piece.kind === "key" || !!style.bold);
  const { width } = ctx.measureText(piece.text);
  return piece.kind === "key" ? Math.max(width + size * 0.7, size * 1.35) + size * 0.2 : width;
}

/** How wide `drawHint` would make this line, before any shrinking. */
export function measureHint(
  ctx: CanvasRenderingContext2D,
  tokens: readonly InlineHintToken[],
  style: HintStyle,
): number {
  ctx.save();
  const width = toPieces(tokens).reduce((sum, piece) => sum + pieceWidth(ctx, piece, style), 0);
  ctx.restore();
  return width;
}

/** One line mixing words, Xbox glyphs and paper keycaps, vertically centred on y. */
export function drawHint(
  ctx: CanvasRenderingContext2D,
  tokens: readonly InlineHintToken[],
  x: number,
  y: number,
  options: HintStyle,
): number {
  let style = options;
  let total = measureHint(ctx, tokens, style);
  // Fonts do not shrink in proportion to their size, so what was asked for is measured again.
  for (let tries = 0; tries < 3 && total > (options.maxWidth ?? Infinity); tries += 1) {
    style = { ...style, size: style.size * ((options.maxWidth ?? total) / total) };
    total = measureHint(ctx, tokens, style);
  }
  const { size } = style;
  let left = options.align === "center" ? x - total / 2 : options.align === "right" ? x - total : x;
  ctx.save();
  ctx.textBaseline = "middle";
  for (const piece of toPieces(tokens)) {
    const width = pieceWidth(ctx, piece, style);
    const middle = left + width / 2;
    if (typeof piece.token !== "string") {
      drawXboxGlyph(ctx, piece.token.glyph, middle, y, size * 1.35);
    } else if (piece.kind === "key") {
      const w = width - size * 0.2;
      traceRoundedRect(ctx, middle - w / 2, y - size * 0.68, w, size * 1.36, size * 0.25);
      ctx.fillStyle = INK.ink;
      ctx.fill();
      traceRoundedRect(ctx, middle - w / 2 + 2, y - size * 0.68 + 2, w - 4, size * 1.36 - 6, 4);
      ctx.fillStyle = INK.cream;
      ctx.fill();
      ctx.fillStyle = INK.ink;
      ctx.font = textFont(size, true);
      ctx.textAlign = "center";
      ctx.fillText(piece.text, middle, y - 0.5);
    } else {
      ctx.fillStyle = INK[style.ink];
      ctx.font = textFont(size, !!style.bold);
      ctx.textAlign = "left";
      ctx.fillText(piece.text, left, y);
    }
    left += width;
  }
  ctx.restore();
  return total;
}

/** Splits text at spaces so that every line fits. */
function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  size: number,
  maxWidth: number,
  bold = false,
): string[] {
  ctx.save();
  ctx.font = textFont(size, bold);
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const longer = line.length > 0 ? `${line} ${word}` : word;
    if (line.length > 0 && ctx.measureText(longer).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = longer;
    }
  }
  lines.push(line);
  ctx.restore();
  return lines;
}

interface ParagraphStyle {
  readonly size: number;
  readonly ink: InkName;
  readonly maxWidth: number;
  readonly maxLines: number;
  readonly bold?: boolean;
  readonly align?: "left" | "center";
}

const LINE = 1.24;

/** Wrapped text whose first line is centred on y. Shrinks until it fits. Returns the height used. */
export function drawParagraph(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  style: ParagraphStyle,
): number {
  let { size } = style;
  let lines = wrapText(ctx, text, size, style.maxWidth, style.bold);
  while (lines.length > style.maxLines && size > 12) {
    size -= 1;
    lines = wrapText(ctx, text, size, style.maxWidth, style.bold);
  }
  ctx.save();
  ctx.font = textFont(size, !!style.bold);
  ctx.fillStyle = INK[style.ink];
  ctx.textAlign = style.align ?? "left";
  ctx.textBaseline = "middle";
  lines.forEach((line, index) => {
    ctx.fillText(line, x, y + index * size * LINE);
  });
  ctx.restore();
  return lines.length * size * LINE;
}
