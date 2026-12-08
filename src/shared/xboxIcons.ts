import iconA from "./assets/xbox-icons/a.svg";
import iconB from "./assets/xbox-icons/b.svg";
import iconDpad from "./assets/xbox-icons/dpad.svg";
import iconLb from "./assets/xbox-icons/lb.svg";
import iconLs from "./assets/xbox-icons/ls.svg";
import iconLt from "./assets/xbox-icons/lt.svg";
import iconMenu from "./assets/xbox-icons/menu.svg";
import iconRb from "./assets/xbox-icons/rb.svg";
import iconRs from "./assets/xbox-icons/rs.svg";
import iconRt from "./assets/xbox-icons/rt.svg";
import iconX from "./assets/xbox-icons/x.svg";
import iconY from "./assets/xbox-icons/y.svg";
import { traceRoundedRect, UI_FONT_FAMILY } from "./ui.ts";

export type XboxGlyphId =
  "A" | "B" | "X" | "Y" | "LB" | "RB" | "LT" | "RT" | "LS" | "RS" | "DPAD" | "MENU";

export type InlineHintToken = string | { readonly glyph: XboxGlyphId };

export interface InlineHintOptions {
  readonly fontSize: number;
  readonly bold?: boolean;
  readonly color: string;
  readonly align?: "left" | "center" | "right";
  readonly glyphHeight?: number;
}

export interface DomXboxGlyphOptions {
  readonly sizePx?: number;
  readonly inline?: boolean;
}

export const XBOX_ICON_URLS: Readonly<Record<XboxGlyphId, string>> = {
  A: iconA,
  B: iconB,
  X: iconX,
  Y: iconY,
  LB: iconLb,
  RB: iconRb,
  LT: iconLt,
  RT: iconRt,
  LS: iconLs,
  RS: iconRs,
  DPAD: iconDpad,
  MENU: iconMenu,
};

const XBOX_GLYPH_LABELS: Readonly<Record<XboxGlyphId, string>> = {
  A: "A",
  B: "B",
  X: "X",
  Y: "Y",
  LB: "LB",
  RB: "RB",
  LT: "LT",
  RT: "RT",
  LS: "Left Stick",
  RS: "Right Stick",
  DPAD: "D-Pad",
  MENU: "Menu",
};

const FACE_BUTTON_COLORS: Readonly<Record<"A" | "B" | "X" | "Y", string>> = {
  A: "#2ec24f",
  B: "#e85353",
  X: "#4aa3ff",
  Y: "#f5c542",
};

const FLAT_BEZEL_FILL = "rgba(7, 13, 22, 0.85)";
const FLAT_DARK_FILL = "#1e293b";
const FLAT_BORDER_STROKE = "#cbd5e1";
const FLAT_LIGHT_INK = "#f8fafc";
const FLAT_DARK_INK = "#08120c";

export function measureXboxGlyphWidth(glyph: XboxGlyphId, height: number): number {
  switch (glyph) {
    case "A":
    case "B":
    case "X":
    case "Y":
    case "LS":
    case "RS":
    case "DPAD":
    case "MENU":
      return height;
    case "LB":
    case "RB":
      return height * (38 / 26);
    case "LT":
    case "RT":
      return height * (34 / 26);
  }
}

/**
 * Creates a crisp flat Xbox button icon `<img>` backed by the shared SVG assets
 * in `src/shared/assets/xbox-icons/` for DOM/HTML HUDs (e.g. Babylon.js games).
 */
export function createXboxGlyphElement(
  doc: Document,
  glyph: XboxGlyphId,
  options: DomXboxGlyphOptions = {},
): HTMLImageElement {
  const sizePx = options.sizePx ?? (options.inline ? 22 : 26);
  const img = doc.createElement("img");
  img.src = XBOX_ICON_URLS[glyph];
  img.alt = XBOX_GLYPH_LABELS[glyph];
  img.draggable = false;
  img.dataset["xboxGlyph"] = glyph;
  img.style.display = "inline-block";
  img.style.height = `${String(sizePx)}px`;
  img.style.width = `${String(Math.round(measureXboxGlyphWidth(glyph, sizePx)))}px`;
  img.style.verticalAlign = "middle";
  img.style.flexShrink = "0";
  if (options.inline) {
    img.style.margin = "0 2px";
    img.style.transform = "translateY(-1px)";
  }
  return img;
}

/**
 * Appends a sequence of text strings and shared flat Xbox icon elements into a DOM container.
 */
export function appendInlineHintElements(
  doc: Document,
  parent: HTMLElement,
  tokens: readonly InlineHintToken[],
  options: DomXboxGlyphOptions = {},
): void {
  for (const token of tokens) {
    if (typeof token === "string") {
      const span = doc.createElement("span");
      span.textContent = token;
      parent.appendChild(span);
    } else {
      parent.appendChild(createXboxGlyphElement(doc, token.glyph, options));
    }
  }
}

function traceTriggerRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  topR: number,
  bottomR: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + topR, y);
  ctx.lineTo(x + w - topR, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + topR);
  ctx.lineTo(x + w, y + h - bottomR);
  ctx.quadraticCurveTo(x + w, y + h, x + w - bottomR, y + h);
  ctx.lineTo(x + bottomR, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - bottomR);
  ctx.lineTo(x, y + topR);
  ctx.quadraticCurveTo(x, y, x + topR, y);
  ctx.closePath();
}

/**
 * Draws a crisp flat Xbox button glyph directly onto a 2D canvas, matching the
 * exact geometry and palette of `src/shared/assets/xbox-icons/*.svg`.
 */
export function drawXboxGlyph(
  ctx: CanvasRenderingContext2D,
  glyph: XboxGlyphId,
  cx: number,
  cy: number,
  height: number,
): void {
  ctx.save();

  if (glyph === "A" || glyph === "B" || glyph === "X" || glyph === "Y") {
    const outerR = height * (13.5 / 28);
    const r = height * (12 / 28);

    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.fillStyle = FLAT_BEZEL_FILL;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = FACE_BUTTON_COLORS[glyph];
    ctx.fill();

    ctx.fillStyle = FLAT_DARK_INK;
    ctx.font = `900 ${String(Math.round(height * 0.5))}px ${UI_FONT_FAMILY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(glyph, cx, cy + 0.5);
    ctx.restore();
    return;
  }

  if (glyph === "LB" || glyph === "RB") {
    const outerW = height * (37 / 26);
    const outerH = height * (25 / 26);
    const w = height * (34 / 26);
    const h = height * (22 / 26);
    const strokeW = Math.max(1.2, height * (1.8 / 26));

    traceRoundedRect(ctx, cx - outerW / 2, cy - outerH / 2, outerW, outerH, height * (8.5 / 26));
    ctx.fillStyle = FLAT_BEZEL_FILL;
    ctx.fill();

    traceRoundedRect(ctx, cx - w / 2, cy - h / 2, w, h, height * (7 / 26));
    ctx.fillStyle = FLAT_DARK_FILL;
    ctx.fill();
    ctx.lineWidth = strokeW;
    ctx.strokeStyle = FLAT_BORDER_STROKE;
    ctx.stroke();

    ctx.fillStyle = FLAT_LIGHT_INK;
    ctx.font = `900 ${String(Math.round(height * (12 / 26)))}px ${UI_FONT_FAMILY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(glyph, cx, cy + 0.5);
    ctx.restore();
    return;
  }

  if (glyph === "LT" || glyph === "RT") {
    const outerW = height * (33 / 26);
    const outerH = height * (25 / 26);
    const w = height * (30 / 26);
    const h = height * (22 / 26);
    const strokeW = Math.max(1.2, height * (1.8 / 26));

    traceTriggerRect(
      ctx,
      cx - outerW / 2,
      cy - outerH / 2,
      outerW,
      outerH,
      height * (6 / 26),
      height * (9.5 / 26),
    );
    ctx.fillStyle = FLAT_BEZEL_FILL;
    ctx.fill();

    traceTriggerRect(ctx, cx - w / 2, cy - h / 2, w, h, height * (5 / 26), height * (8 / 26));
    ctx.fillStyle = FLAT_DARK_FILL;
    ctx.fill();
    ctx.lineWidth = strokeW;
    ctx.strokeStyle = FLAT_BORDER_STROKE;
    ctx.stroke();

    ctx.fillStyle = FLAT_LIGHT_INK;
    ctx.font = `900 ${String(Math.round(height * (12 / 26)))}px ${UI_FONT_FAMILY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(glyph, cx, cy + 0.5);
    ctx.restore();
    return;
  }

  // Circular flat dark buttons: LS, RS, DPAD, MENU
  const outerR = height * (13.5 / 28);
  const r = height * (11.5 / 28);
  const strokeW = Math.max(1.2, height * (1.8 / 28));

  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.fillStyle = FLAT_BEZEL_FILL;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = FLAT_DARK_FILL;
  ctx.fill();
  ctx.lineWidth = strokeW;
  ctx.strokeStyle = FLAT_BORDER_STROKE;
  ctx.stroke();

  if (glyph === "LS" || glyph === "RS") {
    ctx.fillStyle = FLAT_LIGHT_INK;
    ctx.font = `900 ${String(Math.round(height * (13.5 / 28)))}px ${UI_FONT_FAMILY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(glyph === "LS" ? "L" : "R", cx, cy + 0.5);
    ctx.restore();
    return;
  }

  if (glyph === "DPAD") {
    const armLen = height * (13 / 28);
    const armThick = Math.max(2.5, height * (4.5 / 28));
    const armR = Math.max(1, height * (1.2 / 28));
    ctx.fillStyle = FLAT_LIGHT_INK;
    traceRoundedRect(ctx, cx - armLen / 2, cy - armThick / 2, armLen, armThick, armR);
    ctx.fill();
    traceRoundedRect(ctx, cx - armThick / 2, cy - armLen / 2, armThick, armLen, armR);
    ctx.fill();
    ctx.restore();
    return;
  }

  // MENU button: 3 crisp flat horizontal bars
  const barW = height * (11 / 28);
  const barH = Math.max(1.5, height * (1.9 / 28));
  const barGap = height * (3.85 / 28);
  const barR = barH / 2;
  ctx.fillStyle = FLAT_LIGHT_INK;
  for (const dy of [-barGap, 0, barGap]) {
    traceRoundedRect(ctx, cx - barW / 2, cy + dy - barH / 2, barW, barH, barR);
    ctx.fill();
  }

  ctx.restore();
}

export function drawInlineHintLine(
  ctx: CanvasRenderingContext2D,
  tokens: readonly InlineHintToken[],
  x: number,
  y: number,
  options: InlineHintOptions,
): number {
  const glyphHeight = options.glyphHeight ?? Math.round(options.fontSize * 1.32);
  const glyphPad = Math.max(2, Math.round(options.fontSize * 0.14));
  const align = options.align ?? "left";

  ctx.save();
  ctx.font = `${options.bold ? "700" : "500"} ${String(options.fontSize)}px ${UI_FONT_FAMILY}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";

  const widths: number[] = tokens.map((token) =>
    typeof token === "string"
      ? ctx.measureText(token).width
      : measureXboxGlyphWidth(token.glyph, glyphHeight) + glyphPad * 2,
  );
  const totalWidth = widths.reduce((sum, w) => sum + w, 0);

  let cursorX = align === "center" ? x - totalWidth / 2 : align === "right" ? x - totalWidth : x;

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const tokenW = widths[i] ?? 0;
    if (token === undefined) continue;

    if (typeof token === "string") {
      ctx.fillStyle = options.color;
      ctx.fillText(token, cursorX, y + 0.5);
    } else {
      drawXboxGlyph(ctx, token.glyph, cursorX + tokenW / 2, y, glyphHeight);
    }
    cursorX += tokenW;
  }

  ctx.restore();
  return totalWidth;
}
