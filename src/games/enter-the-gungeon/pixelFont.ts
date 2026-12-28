/**
 * Pure Canvas 2D integer-scaled 5x7 pixel-art bitmap font and stepped-corner
 * pixel UI frame / speech-bubble / diegetic price-tag renderer for Enter the Gungeon.
 *
 * Zero external dependencies, zero smooth arcTo/roundRect curves, and zero
 * anti-aliased system fonts so gameplay HUD, world prompts, shop prices,
 * Bello speech bubbles, and menus share one cohesive 16-bit pixel-art style.
 */

export interface PixelTextOptions {
  readonly scale: number;
  readonly color: string;
  readonly outlineColor?: string;
  readonly shadowColor?: string;
  readonly align?: "left" | "center" | "right";
  readonly baseline?: "top" | "middle" | "bottom";
}

export interface PixelTextMetrics {
  readonly width: number;
  readonly height: number;
}

export interface PixelFrameOptions {
  readonly fill: string;
  readonly border: string;
  readonly innerBevel?: string;
  readonly outerShadow?: string;
  readonly notch?: number;
  readonly borderWidth?: number;
}

export interface PixelSpeechBubbleOptions {
  readonly fill?: string;
  readonly border?: string;
  readonly innerBorder?: string;
  readonly highlight?: string;
  readonly tailHeight?: number;
}

interface GlyphDef {
  /** Pixel width of the glyph (1..5 columns; advance is width + 1). */
  readonly w: number;
  /** 7 rows packed with bit (w - 1 - col) representing pixel (col, row). */
  readonly rows: readonly [number, number, number, number, number, number, number];
}

export const PIXEL_FONT_HEIGHT = 7;

function g(
  w: number,
  r0: number,
  r1: number,
  r2: number,
  r3: number,
  r4: number,
  r5: number,
  r6: number,
): GlyphDef {
  return { w, rows: [r0, r1, r2, r3, r4, r5, r6] };
}

/**
 * Hand-crafted crisp 5x7 bitmap glyph table covering A-Z, a-z, 0-9,
 * standard punctuation, and Gungeon UI symbols (middle dot, multiply, infinity, arrows).
 */
const GLYPHS: Readonly<Record<string, GlyphDef>> = {
  " ": g(3, 0, 0, 0, 0, 0, 0, 0),

  // Digits 0-9 (slashed 0, chunky EtG legibility)
  "0": g(5, 0b01110, 0b10011, 0b10101, 0b10101, 0b11001, 0b10001, 0b01110),
  "1": g(4, 0b0110, 0b1010, 0b0010, 0b0010, 0b0010, 0b0010, 0b1111),
  "2": g(5, 0b01110, 0b10001, 0b00001, 0b00110, 0b01000, 0b10000, 0b11111),
  "3": g(5, 0b11110, 0b00001, 0b00001, 0b01110, 0b00001, 0b00001, 0b11110),
  "4": g(5, 0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010),
  "5": g(5, 0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110),
  "6": g(5, 0b01110, 0b10000, 0b11110, 0b10001, 0b10001, 0b10001, 0b01110),
  "7": g(5, 0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000),
  "8": g(5, 0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110),
  "9": g(5, 0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00010, 0b01100),

  // Uppercase A-Z
  A: g(5, 0b01110, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001),
  B: g(5, 0b11110, 0b10001, 0b10001, 0b11110, 0b10001, 0b10001, 0b11110),
  C: g(5, 0b01110, 0b10001, 0b10000, 0b10000, 0b10000, 0b10001, 0b01110),
  D: g(5, 0b11100, 0b10010, 0b10001, 0b10001, 0b10001, 0b10010, 0b11100),
  E: g(5, 0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b11111),
  F: g(5, 0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b10000),
  G: g(5, 0b01110, 0b10001, 0b10000, 0b10111, 0b10001, 0b10001, 0b01110),
  H: g(5, 0b10001, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001),
  I: g(3, 0b111, 0b010, 0b010, 0b010, 0b010, 0b010, 0b111),
  J: g(5, 0b00111, 0b00010, 0b00010, 0b00010, 0b10010, 0b10010, 0b01100),
  K: g(5, 0b10001, 0b10010, 0b10100, 0b11000, 0b10100, 0b10010, 0b10001),
  L: g(4, 0b1000, 0b1000, 0b1000, 0b1000, 0b1000, 0b1000, 0b1111),
  M: g(5, 0b10001, 0b11011, 0b10101, 0b10101, 0b10001, 0b10001, 0b10001),
  N: g(5, 0b10001, 0b11001, 0b10101, 0b10011, 0b10001, 0b10001, 0b10001),
  O: g(5, 0b01110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110),
  P: g(5, 0b11110, 0b10001, 0b10001, 0b11110, 0b10000, 0b10000, 0b10000),
  Q: g(5, 0b01110, 0b10001, 0b10001, 0b10001, 0b10101, 0b10010, 0b01101),
  R: g(5, 0b11110, 0b10001, 0b10001, 0b11110, 0b10100, 0b10010, 0b10001),
  S: g(5, 0b01111, 0b10000, 0b10000, 0b01110, 0b00001, 0b00001, 0b11110),
  T: g(5, 0b11111, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100),
  U: g(5, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110),
  V: g(5, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01010, 0b00100),
  W: g(5, 0b10001, 0b10001, 0b10001, 0b10101, 0b10101, 0b11011, 0b10001),
  X: g(5, 0b10001, 0b10001, 0b01010, 0b00100, 0b01010, 0b10001, 0b10001),
  Y: g(5, 0b10001, 0b10001, 0b01010, 0b00100, 0b00100, 0b00100, 0b00100),
  Z: g(5, 0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b10000, 0b11111),

  // Lowercase a-z (crisp 16-bit dialogue shapes matching Bello speech bubbles in ref-04)
  a: g(4, 0b0000, 0b0000, 0b0110, 0b0001, 0b0111, 0b1001, 0b0111),
  b: g(4, 0b1000, 0b1000, 0b1110, 0b1001, 0b1001, 0b1001, 0b1110),
  c: g(4, 0b0000, 0b0000, 0b0111, 0b1000, 0b1000, 0b1000, 0b0111),
  d: g(4, 0b0001, 0b0001, 0b0111, 0b1001, 0b1001, 0b1001, 0b0111),
  e: g(4, 0b0000, 0b0000, 0b0110, 0b1001, 0b1111, 0b1000, 0b0111),
  f: g(4, 0b0011, 0b0100, 0b1110, 0b0100, 0b0100, 0b0100, 0b0100),
  g: g(4, 0b0000, 0b0111, 0b1001, 0b1001, 0b0111, 0b0001, 0b1110),
  h: g(4, 0b1000, 0b1000, 0b1110, 0b1001, 0b1001, 0b1001, 0b1001),
  i: g(2, 0b10, 0b00, 0b10, 0b10, 0b10, 0b10, 0b11),
  j: g(3, 0b001, 0b000, 0b001, 0b001, 0b001, 0b101, 0b010),
  k: g(4, 0b1000, 0b1000, 0b1001, 0b1010, 0b1100, 0b1010, 0b1001),
  l: g(2, 0b10, 0b10, 0b10, 0b10, 0b10, 0b10, 0b01),
  m: g(5, 0b00000, 0b00000, 0b11010, 0b10101, 0b10101, 0b10101, 0b10001),
  n: g(4, 0b0000, 0b0000, 0b1110, 0b1001, 0b1001, 0b1001, 0b1001),
  o: g(4, 0b0000, 0b0000, 0b0110, 0b1001, 0b1001, 0b1001, 0b0110),
  p: g(4, 0b0000, 0b1110, 0b1001, 0b1001, 0b1110, 0b1000, 0b1000),
  q: g(4, 0b0000, 0b0111, 0b1001, 0b1001, 0b0111, 0b0001, 0b0001),
  r: g(4, 0b0000, 0b0000, 0b1011, 0b1100, 0b1000, 0b1000, 0b1000),
  s: g(4, 0b0000, 0b0000, 0b0111, 0b1000, 0b0110, 0b0001, 0b1110),
  t: g(4, 0b0100, 0b0100, 0b1110, 0b0100, 0b0100, 0b0101, 0b0010),
  u: g(4, 0b0000, 0b0000, 0b1001, 0b1001, 0b1001, 0b1001, 0b0111),
  v: g(4, 0b0000, 0b0000, 0b1001, 0b1001, 0b1001, 0b0110, 0b0110),
  w: g(5, 0b00000, 0b00000, 0b10001, 0b10001, 0b10101, 0b10101, 0b01010),
  x: g(4, 0b0000, 0b0000, 0b1001, 0b0110, 0b0110, 0b1001, 0b1001),
  y: g(4, 0b0000, 0b1001, 0b1001, 0b1001, 0b0111, 0b0001, 0b1110),
  z: g(4, 0b0000, 0b0000, 0b1111, 0b0010, 0b0100, 0b1000, 0b1111),

  // Punctuation & symbols
  "!": g(2, 0b11, 0b11, 0b11, 0b11, 0b11, 0b00, 0b11),
  "?": g(5, 0b01110, 0b10001, 0b00010, 0b00100, 0b00100, 0b00000, 0b00100),
  ".": g(2, 0b00, 0b00, 0b00, 0b00, 0b00, 0b11, 0b11),
  ",": g(2, 0b00, 0b00, 0b00, 0b00, 0b01, 0b01, 0b10),
  ":": g(2, 0b00, 0b11, 0b11, 0b00, 0b11, 0b11, 0b00),
  ";": g(2, 0b00, 0b01, 0b01, 0b00, 0b01, 0b01, 0b10),
  "-": g(4, 0b0000, 0b0000, 0b0000, 0b1111, 0b0000, 0b0000, 0b0000),
  "+": g(5, 0b00000, 0b00100, 0b00100, 0b11111, 0b00100, 0b00100, 0b00000),
  "/": g(4, 0b0001, 0b0001, 0b0010, 0b0010, 0b0100, 0b1000, 0b1000),
  "(": g(3, 0b001, 0b010, 0b100, 0b100, 0b100, 0b010, 0b001),
  ")": g(3, 0b100, 0b010, 0b001, 0b001, 0b001, 0b010, 0b100),
  "[": g(3, 0b111, 0b100, 0b100, 0b100, 0b100, 0b100, 0b111),
  "]": g(3, 0b111, 0b001, 0b001, 0b001, 0b001, 0b001, 0b111),
  "'": g(2, 0b01, 0b01, 0b10, 0b00, 0b00, 0b00, 0b00),
  '"': g(4, 0b1010, 0b1010, 0b1010, 0b0000, 0b0000, 0b0000, 0b0000),
  "%": g(5, 0b11001, 0b11010, 0b00010, 0b00100, 0b01000, 0b01011, 0b10011),
  "&": g(5, 0b01100, 0b10010, 0b10100, 0b01000, 0b10101, 0b10010, 0b01101),
  "*": g(5, 0b00000, 0b10101, 0b01110, 0b11111, 0b01110, 0b10101, 0b00000),
  "#": g(5, 0b01010, 0b11111, 0b01010, 0b01010, 0b11111, 0b01010, 0b00000),
  "=": g(4, 0b0000, 0b0000, 0b1111, 0b0000, 0b1111, 0b0000, 0b0000),
  _: g(5, 0b00000, 0b00000, 0b00000, 0b00000, 0b00000, 0b00000, 0b11111),
  "·": g(2, 0b00, 0b00, 0b11, 0b11, 0b00, 0b00, 0b00),
  "×": g(5, 0b00000, 0b10001, 0b01010, 0b00100, 0b01010, 0b10001, 0b00000),
  "∞": g(5, 0b00000, 0b00000, 0b01010, 0b10101, 0b01010, 0b00000, 0b00000),
  "↑": g(5, 0b00100, 0b01110, 0b10101, 0b00100, 0b00100, 0b00100, 0b00100),
  "↓": g(5, 0b00100, 0b00100, 0b00100, 0b00100, 0b10101, 0b01110, 0b00100),
  "←": g(5, 0b00000, 0b00100, 0b01000, 0b11111, 0b01000, 0b00100, 0b00000),
  "→": g(5, 0b00000, 0b00100, 0b00010, 0b11111, 0b00010, 0b00100, 0b00000),
  "—": g(5, 0b00000, 0b00000, 0b00000, 0b11111, 0b00000, 0b00000, 0b00000),
  "–": g(4, 0b0000, 0b0000, 0b0000, 0b1111, 0b0000, 0b0000, 0b0000),
};

const FALLBACK_GLYPH: GlyphDef = g(
  5,
  0b01110,
  0b10001,
  0b00010,
  0b00100,
  0b00100,
  0b00000,
  0b00100,
);

function resolveGlyph(ch: string): GlyphDef {
  const direct = GLYPHS[ch];
  if (direct !== undefined) {
    return direct;
  }
  const upper = GLYPHS[ch.toUpperCase()];
  return upper ?? FALLBACK_GLYPH;
}

function normalizeScale(scale: number): number {
  if (!Number.isFinite(scale) || scale <= 0) {
    return 1;
  }
  return Math.max(1, Math.round(scale));
}

export function measurePixelText(text: string, scale: number): PixelTextMetrics {
  const s = normalizeScale(scale);
  if (text.length === 0) {
    return { width: 0, height: PIXEL_FONT_HEIGHT * s };
  }
  let units = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? " ";
    units += resolveGlyph(ch).w;
    if (i < text.length - 1) {
      units += 1;
    }
  }
  return {
    width: units * s,
    height: PIXEL_FONT_HEIGHT * s,
  };
}

function fillGlyphLayer(
  ctx: CanvasRenderingContext2D,
  text: string,
  originX: number,
  originY: number,
  scale: number,
  color: string,
): void {
  ctx.fillStyle = color;
  let cursorX = originX;
  for (let i = 0; i < text.length; i += 1) {
    const glyph = resolveGlyph(text[i] ?? " ");
    const w = glyph.w;
    const rows = glyph.rows;
    for (let r = 0; r < PIXEL_FONT_HEIGHT; r += 1) {
      const bits = rows[r] ?? 0;
      if (bits === 0) {
        continue;
      }
      const py = originY + r * scale;
      let runStart = -1;
      for (let c = 0; c <= w; c += 1) {
        const bitOn = c < w && ((bits >> (w - 1 - c)) & 1) !== 0;
        if (bitOn) {
          if (runStart < 0) {
            runStart = c;
          }
        } else if (runStart >= 0) {
          ctx.fillRect(cursorX + runStart * scale, py, (c - runStart) * scale, scale);
          runStart = -1;
        }
      }
    }
    cursorX += (w + 1) * scale;
  }
}

export function drawPixelText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  opts: PixelTextOptions,
): void {
  if (text.length === 0) {
    return;
  }
  const s = normalizeScale(opts.scale);
  const metrics = measurePixelText(text, s);

  let originX = x;
  if (opts.align === "center") {
    originX = x - metrics.width * 0.5;
  } else if (opts.align === "right") {
    originX = x - metrics.width;
  }

  let originY = y;
  if (opts.baseline === "middle") {
    originY = y - metrics.height * 0.5;
  } else if (opts.baseline === "bottom") {
    originY = y - metrics.height;
  }

  const ox = Math.round(originX);
  const oy = Math.round(originY);

  ctx.imageSmoothingEnabled = false;

  if (opts.outlineColor) {
    fillGlyphLayer(ctx, text, ox - s, oy, s, opts.outlineColor);
    fillGlyphLayer(ctx, text, ox + s, oy, s, opts.outlineColor);
    fillGlyphLayer(ctx, text, ox, oy - s, s, opts.outlineColor);
    fillGlyphLayer(ctx, text, ox, oy + s, s, opts.outlineColor);
    fillGlyphLayer(ctx, text, ox + s, oy + s, s, opts.outlineColor);
  }
  if (opts.shadowColor) {
    fillGlyphLayer(ctx, text, ox + s, oy + s, s, opts.shadowColor);
  }

  fillGlyphLayer(ctx, text, ox, oy, s, opts.color);
}

/**
 * Draws an authentic stepped-corner pixel-art box with crisp integer borders
 * and optional inner top highlight / outer dark ink shadow (zero smooth curves).
 */
export function drawPixelFrame(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: PixelFrameOptions,
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  const iw = Math.max(4, Math.round(w));
  const ih = Math.max(4, Math.round(h));
  const b = Math.max(1, Math.round(opts.borderWidth ?? 2));
  const n = Math.max(0, Math.min(Math.round(opts.notch ?? 2), Math.floor(Math.min(iw, ih) / 3)));

  ctx.imageSmoothingEnabled = false;

  // Optional crisp 1-step dark outer ink shadow (drop shadow to bottom-right)
  if (opts.outerShadow) {
    ctx.fillStyle = opts.outerShadow;
    ctx.fillRect(ix + n + b, iy + ih, Math.max(0, iw - 2 * n), b);
    ctx.fillRect(ix + iw, iy + n + b, b, Math.max(0, ih - 2 * n));
    if (n > 0) {
      ctx.fillRect(ix + iw - n + b, iy + ih - n + b, n, n);
    }
  }

  // Interior fill (stepped corners clipped cleanly)
  ctx.fillStyle = opts.fill;
  if (n > 0) {
    ctx.fillRect(ix + n, iy + b, Math.max(0, iw - 2 * n), Math.max(0, ih - 2 * b));
    ctx.fillRect(ix + b, iy + n, Math.max(0, iw - 2 * b), Math.max(0, ih - 2 * n));
  } else {
    ctx.fillRect(ix + b, iy + b, Math.max(0, iw - 2 * b), Math.max(0, ih - 2 * b));
  }

  // Optional inner top bevel highlight
  if (opts.innerBevel) {
    const bevelH = Math.max(1, Math.floor(b * 0.5));
    ctx.fillStyle = opts.innerBevel;
    ctx.fillRect(ix + Math.max(b, n), iy + b, Math.max(0, iw - 2 * Math.max(b, n)), bevelH);
  }

  // Crisp stepped pixel border bars
  ctx.fillStyle = opts.border;
  ctx.fillRect(ix + n, iy, Math.max(0, iw - 2 * n), b);
  ctx.fillRect(ix + n, iy + ih - b, Math.max(0, iw - 2 * n), b);
  ctx.fillRect(ix, iy + n, b, Math.max(0, ih - 2 * n));
  ctx.fillRect(ix + iw - b, iy + n, b, Math.max(0, ih - 2 * n));

  // Stepped inner corner connectors when notch >= 2
  if (n >= b) {
    const step = Math.max(b, n - b);
    ctx.fillRect(ix + b, iy + b, step, b);
    ctx.fillRect(ix + iw - b - step, iy + b, step, b);
    ctx.fillRect(ix + b, iy + ih - 2 * b, step, b);
    ctx.fillRect(ix + iw - b - step, iy + ih - 2 * b, step, b);
    if (n > 2 * b) {
      ctx.fillRect(ix + b, iy + 2 * b, b, n - 2 * b);
      ctx.fillRect(ix + iw - 2 * b, iy + 2 * b, b, n - 2 * b);
      ctx.fillRect(ix + b, iy + ih - n, b, n - 2 * b);
      ctx.fillRect(ix + iw - 2 * b, iy + ih - n, b, n - 2 * b);
    }
  }
}

/**
 * Draws an authentic Enter the Gungeon parchment pixel speech bubble with
 * stepped corners, inner recessed frame, and stepped pixel pointer tail (ref-04).
 */
export function drawPixelSpeechBubble(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tailX: number,
  opts: PixelSpeechBubbleOptions = {},
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  const iw = Math.max(20, Math.round(w));
  const ih = Math.max(16, Math.round(h));
  const fill = opts.fill ?? "#E6E0C6";
  const border = opts.border ?? "#120E18";
  const innerBorder = opts.innerBorder ?? "#B8B094";
  const highlight = opts.highlight ?? "#F7F3E0";
  const tailH = Math.max(6, Math.round(opts.tailHeight ?? 8));

  ctx.imageSmoothingEnabled = false;

  // Outer stepped parchment box
  drawPixelFrame(ctx, ix, iy, iw, ih, {
    fill,
    border,
    innerBevel: highlight,
    notch: 4,
    borderWidth: 2,
  });

  // Recessed inner border accent (gives the iconic double-lined EtG dialogue card look)
  ctx.fillStyle = innerBorder;
  ctx.fillRect(ix + 4, iy + ih - 4, Math.max(0, iw - 8), 2);
  ctx.fillRect(ix + iw - 4, iy + 4, 2, Math.max(0, ih - 8));

  // Stepped pixel pointer tail descending from bottom edge centered at tailX
  const tx = Math.max(ix + 10, Math.min(ix + iw - 10, Math.round(tailX)));
  const baseY = iy + ih - 2;

  // Open bottom border where tail connects to bubble interior
  ctx.fillStyle = fill;
  ctx.fillRect(tx - 4, baseY - 2, 8, 4);

  // Tier 1 (upper tail step)
  ctx.fillStyle = border;
  ctx.fillRect(tx - 6, baseY + 2, 2, 2);
  ctx.fillRect(tx + 4, baseY + 2, 2, 2);
  ctx.fillStyle = fill;
  ctx.fillRect(tx - 4, baseY + 2, 8, 2);

  // Tier 2 (mid tail step)
  ctx.fillStyle = border;
  ctx.fillRect(tx - 4, baseY + 4, 2, 2);
  ctx.fillRect(tx + 2, baseY + 4, 2, 2);
  ctx.fillStyle = fill;
  ctx.fillRect(tx - 2, baseY + 4, 4, 2);

  // Tier 3 (tail tip pixel)
  ctx.fillStyle = border;
  ctx.fillRect(tx - 2, baseY + 6, 4, Math.max(2, tailH - 4));
}

/**
 * Draws a crisp 6x7 pixel brass shell casing coin icon for diegetic shop price tags.
 */
export function drawPixelShellCoin(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale = 2,
): void {
  const s = normalizeScale(scale);
  const ix = Math.round(x);
  const iy = Math.round(y);
  ctx.imageSmoothingEnabled = false;

  // Dark 1-pixel ink silhouette
  ctx.fillStyle = "#0E0C12";
  ctx.fillRect(ix + s, iy, 4 * s, 7 * s);
  ctx.fillRect(ix, iy + s, 6 * s, 5 * s);

  // Brass casing body
  ctx.fillStyle = "#F4B41B";
  ctx.fillRect(ix + s, iy + s, 4 * s, 5 * s);

  // Bright gold specular highlight on top-left
  ctx.fillStyle = "#FFF4A3";
  ctx.fillRect(ix + s, iy + s, 2 * s, 2 * s);
  ctx.fillRect(ix + s, iy + 3 * s, s, s);

  // Deeper bronze rim shadow on bottom-right
  ctx.fillStyle = "#B45309";
  ctx.fillRect(ix + 4 * s, iy + 3 * s, s, 3 * s);
  ctx.fillRect(ix + 2 * s, iy + 5 * s, 3 * s, s);
}

/**
 * Draws a compact diegetic EtG shop price tag (crisp pixel shell casing + outlined pixel digits,
 * with zero bulky rounded pill border).
 */
export function drawPixelPriceTag(
  ctx: CanvasRenderingContext2D,
  price: number,
  x: number,
  y: number,
  affordable: boolean,
  scale = 2,
): void {
  const s = normalizeScale(scale);
  const text = String(Math.max(0, Math.floor(price)));
  const coinW = 6 * s;
  const gap = 2 * s;
  const metrics = measurePixelText(text, s);
  const totalW = coinW + gap + metrics.width;
  const startX = Math.round(x - totalW * 0.5);
  const topY = Math.round(y - PIXEL_FONT_HEIGHT * s * 0.5);

  drawPixelShellCoin(ctx, startX, topY, s);
  drawPixelText(ctx, text, startX + coinW + gap, Math.round(y), {
    scale: s,
    color: affordable ? "#FFE45C" : "#F87171",
    outlineColor: "#0E0C12",
    align: "left",
    baseline: "middle",
  });
}
