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

const FACE_BUTTON_COLORS: Readonly<Record<"A" | "B" | "X" | "Y", string>> = {
  A: "#2ec24f",
  B: "#e85353",
  X: "#4aa3ff",
  Y: "#f5c542",
};

export function measureXboxGlyphWidth(glyph: XboxGlyphId, height: number): number {
  switch (glyph) {
    case "A":
    case "B":
    case "X":
    case "Y":
    case "MENU":
      return height;
    case "LS":
    case "RS":
    case "DPAD":
      return height * 1.08;
    case "LB":
    case "RB":
      return height * 1.68;
    case "LT":
    case "RT":
      return height * 1.38;
  }
}

export function drawXboxGlyph(
  ctx: CanvasRenderingContext2D,
  glyph: XboxGlyphId,
  cx: number,
  cy: number,
  height: number,
): void {
  ctx.save();

  if (glyph === "A" || glyph === "B" || glyph === "X" || glyph === "Y") {
    const r = height * 0.48;
    const fill = FACE_BUTTON_COLORS[glyph];

    // Dark outer bezel
    ctx.beginPath();
    ctx.arc(cx, cy, r + 1.4, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(7, 13, 22, 0.85)";
    ctx.fill();

    // Colored face button disc
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();

    // Top gloss highlight arc
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(1, r - 1), Math.PI * 1.12, Math.PI * 1.88);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.52)";
    ctx.lineWidth = Math.max(1.1, r * 0.14);
    ctx.stroke();

    // Crisp dark letter centered inside disc
    ctx.fillStyle = "#08120c";
    ctx.font = `800 ${String(Math.round(r * 1.3))}px ${UI_FONT_FAMILY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(glyph, cx, cy + 0.6);
    ctx.restore();
    return;
  }

  if (glyph === "LB" || glyph === "RB") {
    const w = height * 1.62;
    const h = height * 0.82;
    const x = cx - w / 2;
    const y = cy - h / 2;

    // Rounded shoulder bumper silhouette with gently angled outer corner
    ctx.beginPath();
    if (glyph === "LB") {
      ctx.moveTo(x + 7, y);
      ctx.lineTo(x + w - 3, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + 3);
      ctx.lineTo(x + w, y + h - 3);
      ctx.quadraticCurveTo(x + w, y + h, x + w - 3, y + h);
      ctx.lineTo(x + 4, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - 4);
      ctx.lineTo(x, y + 7);
      ctx.quadraticCurveTo(x, y, x + 7, y);
    } else {
      ctx.moveTo(x + 3, y);
      ctx.lineTo(x + w - 7, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + 7);
      ctx.lineTo(x + w, y + h - 4);
      ctx.quadraticCurveTo(x + w, y + h, x + w - 4, y + h);
      ctx.lineTo(x + 3, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - 3);
      ctx.lineTo(x, y + 3);
      ctx.quadraticCurveTo(x, y, x + 3, y);
    }
    ctx.closePath();

    ctx.fillStyle = "#334155";
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#cbd5e1";
    ctx.stroke();

    ctx.fillStyle = "#f8fafc";
    ctx.font = `800 ${String(Math.round(height * 0.52))}px ${UI_FONT_FAMILY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(glyph, cx, cy + 0.5);
    ctx.restore();
    return;
  }

  if (glyph === "LT" || glyph === "RT") {
    const w = height * 1.3;
    const h = height * 0.98;
    const x = cx - w / 2;
    const y = cy - h / 2;
    const topInset = w * 0.16;

    // Tapered trigger silhouette (narrower top, wider rounded bottom)
    ctx.beginPath();
    if (glyph === "LT") {
      ctx.moveTo(x + topInset + 3, y);
      ctx.lineTo(x + w - 3, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + 3);
      ctx.lineTo(x + w, y + h - 4);
      ctx.quadraticCurveTo(x + w, y + h, x + w - 4, y + h);
      ctx.lineTo(x + 4, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - 4);
      ctx.lineTo(x + topInset * 0.4, y + 4);
      ctx.quadraticCurveTo(x + topInset * 0.7, y, x + topInset + 3, y);
    } else {
      ctx.moveTo(x + 3, y);
      ctx.lineTo(x + w - topInset - 3, y);
      ctx.quadraticCurveTo(x + w - topInset * 0.7, y, x + w - topInset * 0.4, y + 4);
      ctx.lineTo(x + w, y + h - 4);
      ctx.quadraticCurveTo(x + w, y + h, x + w - 4, y + h);
      ctx.lineTo(x + 4, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - 4);
      ctx.lineTo(x, y + 3);
      ctx.quadraticCurveTo(x, y, x + 3, y);
    }
    ctx.closePath();

    ctx.fillStyle = "#1e293b";
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = "#e2e8f0";
    ctx.stroke();

    ctx.fillStyle = "#f8fafc";
    ctx.font = `800 ${String(Math.round(height * 0.5))}px ${UI_FONT_FAMILY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(glyph, cx, cy + 0.8);
    ctx.restore();
    return;
  }

  if (glyph === "LS" || glyph === "RS") {
    const r = height * 0.5;
    // Outer thumbstick base ring
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = "#334155";
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = "#e2e8f0";
    ctx.stroke();

    // Concave inner rubber cap
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
    ctx.fillStyle = "#0f172a";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#64748b";
    ctx.stroke();

    ctx.fillStyle = "#f8fafc";
    ctx.font = `800 ${String(Math.round(r * 1.15))}px ${UI_FONT_FAMILY}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(glyph === "LS" ? "L" : "R", cx, cy + 0.6);
    ctx.restore();
    return;
  }

  if (glyph === "DPAD") {
    const r = height * 0.5;
    // Recessed circular well
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = "#1e293b";
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = "#94a3b8";
    ctx.stroke();

    // Crisp "+" directional cross
    const armLen = r * 1.32;
    const armThick = Math.max(3, r * 0.44);
    ctx.fillStyle = "#f8fafc";
    traceRoundedRect(ctx, cx - armLen / 2, cy - armThick / 2, armLen, armThick, 1.4);
    ctx.fill();
    traceRoundedRect(ctx, cx - armThick / 2, cy - armLen / 2, armThick, armLen, 1.4);
    ctx.fill();
    ctx.restore();
    return;
  }

  // MENU button: circular dark Xbox button with 3 crisp horizontal bars
  const r = height * 0.48;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = "#1e293b";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#cbd5e1";
  ctx.stroke();

  const barW = r * 1.05;
  const barH = Math.max(1.5, r * 0.18);
  const barGap = r * 0.42;
  ctx.fillStyle = "#f8fafc";
  for (const dy of [-barGap, 0, barGap]) {
    ctx.fillRect(cx - barW / 2, cy + dy - barH / 2, barW, barH);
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
