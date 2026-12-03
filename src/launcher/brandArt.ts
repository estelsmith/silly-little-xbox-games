import { UI_FONT_FAMILY } from "../shared/ui.ts";

export const XBOX_THEME = {
  bg: "#0c0f14",
  bgElevated: "#121822",
  surface: "#151c27",
  surfaceSelected: "#1b2636",
  surfaceDeep: "#0f141d",
  border: "#253145",
  borderSubtle: "#1b2535",
  green: "#2ec24f",
  greenBright: "#5ae077",
  greenDark: "#107c10",
  greenBorder: "#1e7134",
  text: "#f3f6fb",
  textSecondary: "#c6d0e0",
  muted: "#9aa7bd",
  buttonY: "#f5c542",
  buttonB: "#e85353",
  buttonA: "#2ec24f",
  buttonX: "#4aa3ff",
} as const;

export interface XboxBackdropOptions {
  readonly glowX?: number;
  readonly glowY?: number;
  readonly glowRadius?: number;
  readonly secondaryGlowX?: number;
  readonly secondaryGlowY?: number;
  readonly secondaryGlowRadius?: number;
  readonly showEdgeBars?: boolean;
}

export interface ControllerEmblemOptions {
  readonly showAura?: boolean;
  readonly auraIntensity?: number;
  readonly guideGlow?: number;
  readonly tileFrame?: boolean;
}

export interface XboxWordmarkOptions {
  readonly titleSize?: number;
  readonly subtitle?: string;
  readonly subtitleSize?: number;
  readonly lineGap?: number;
}

export function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function drawXboxBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: XboxBackdropOptions = {},
): void {
  ctx.save();

  // Base deep obsidian fill
  ctx.fillStyle = XBOX_THEME.bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle vertical depth wash
  const baseGrad = ctx.createLinearGradient(0, 0, 0, height);
  baseGrad.addColorStop(0, "rgba(22, 34, 48, 0.28)");
  baseGrad.addColorStop(0.5, "rgba(12, 15, 20, 0)");
  baseGrad.addColorStop(1, "rgba(16, 124, 16, 0.09)");
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, width, height);

  // Primary Xbox emerald radial spotlight
  const glowX = options.glowX ?? width * 0.34;
  const glowY = options.glowY ?? height * 0.45;
  const glowRadius = options.glowRadius ?? Math.max(width, height) * 0.42;
  const primaryGlow = ctx.createRadialGradient(glowX, glowY, 0, glowX, glowY, glowRadius);
  primaryGlow.addColorStop(0, "rgba(46, 194, 79, 0.19)");
  primaryGlow.addColorStop(0.45, "rgba(16, 124, 16, 0.08)");
  primaryGlow.addColorStop(1, "rgba(12, 15, 20, 0)");
  ctx.fillStyle = primaryGlow;
  ctx.fillRect(0, 0, width, height);

  // Optional secondary ambient wash
  if (options.secondaryGlowX !== undefined && options.secondaryGlowY !== undefined) {
    const secRadius = options.secondaryGlowRadius ?? Math.max(width, height) * 0.38;
    const secGlow = ctx.createRadialGradient(
      options.secondaryGlowX,
      options.secondaryGlowY,
      0,
      options.secondaryGlowX,
      options.secondaryGlowY,
      secRadius,
    );
    secGlow.addColorStop(0, "rgba(46, 194, 79, 0.11)");
    secGlow.addColorStop(0.55, "rgba(30, 113, 52, 0.04)");
    secGlow.addColorStop(1, "rgba(12, 15, 20, 0)");
    ctx.fillStyle = secGlow;
    ctx.fillRect(0, 0, width, height);
  }

  // Subtle architectural Xbox dashboard diagonal sheen bands
  ctx.fillStyle = "rgba(255, 255, 255, 0.016)";
  ctx.beginPath();
  ctx.moveTo(width * 0.62, 0);
  ctx.lineTo(width * 0.8, 0);
  ctx.lineTo(width * 0.52, height);
  ctx.lineTo(width * 0.34, height);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "rgba(46, 194, 79, 0.022)";
  ctx.beginPath();
  ctx.moveTo(width * 0.83, 0);
  ctx.lineTo(width * 0.9, 0);
  ctx.lineTo(width * 0.62, height);
  ctx.lineTo(width * 0.55, height);
  ctx.closePath();
  ctx.fill();

  // Delicate dot matrix accent across upper-right and lower-left corners
  ctx.fillStyle = "rgba(154, 167, 189, 0.065)";
  const spacing = 36;
  for (let y = spacing; y < height; y += spacing) {
    for (let x = spacing; x < width; x += spacing) {
      const distTopRight = Math.hypot((x - width) / width, y / height);
      const distBottomLeft = Math.hypot(x / width, (y - height) / height);
      if (distTopRight < 0.45 || distBottomLeft < 0.42) {
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }

  // Crisp Xbox emerald top accent line
  if (options.showEdgeBars !== false) {
    const topBarGrad = ctx.createLinearGradient(0, 0, width, 0);
    topBarGrad.addColorStop(0, "rgba(46, 194, 79, 0.08)");
    topBarGrad.addColorStop(0.25, "rgba(46, 194, 79, 0.72)");
    topBarGrad.addColorStop(0.5, "rgba(90, 224, 119, 0.92)");
    topBarGrad.addColorStop(0.75, "rgba(46, 194, 79, 0.72)");
    topBarGrad.addColorStop(1, "rgba(46, 194, 79, 0.08)");
    ctx.fillStyle = topBarGrad;
    ctx.fillRect(0, 0, width, 3);
  }

  ctx.restore();
}

export function drawXboxControllerEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale = 1,
  options: ControllerEmblemOptions = {},
): void {
  const showAura = options.showAura ?? true;
  const auraIntensity = options.auraIntensity ?? 1;
  const guideGlow = options.guideGlow ?? 0.65;
  const tileFrame = options.tileFrame ?? false;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // Optional Xbox UWP rounded tile frame (mirrors Square150x150Logo.scale-200.png)
  if (tileFrame) {
    const tileSize = 248;
    const half = tileSize / 2;
    traceRoundedRect(ctx, -half, -half, tileSize, tileSize, 42);
    const tileGrad = ctx.createRadialGradient(0, -10, 12, 0, 0, half * 1.15);
    tileGrad.addColorStop(0, "#12241a");
    tileGrad.addColorStop(0.65, "#0e141b");
    tileGrad.addColorStop(1, "#0b0f14");
    ctx.fillStyle = tileGrad;
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = XBOX_THEME.greenBorder;
    ctx.stroke();
  }

  // Soft emerald aura behind controller
  if (showAura) {
    const aura = ctx.createRadialGradient(0, 0, 14, 0, 0, 148);
    aura.addColorStop(0, `rgba(46, 194, 79, ${String(0.28 * auraIntensity)})`);
    aura.addColorStop(0.55, `rgba(16, 124, 16, ${String(0.11 * auraIntensity)})`);
    aura.addColorStop(1, "rgba(12, 15, 20, 0)");
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, 148, 0, Math.PI * 2);
    ctx.fill();
  }

  // Controller ergonomic silhouette (matches SplashScreen.scale-200.png)
  ctx.beginPath();
  ctx.moveTo(0, -42);
  ctx.bezierCurveTo(-18, -42, -32, -53, -52, -53);
  ctx.bezierCurveTo(-78, -53, -90, -28, -96, 12);
  ctx.bezierCurveTo(-101, 44, -92, 64, -72, 64);
  ctx.bezierCurveTo(-55, 64, -45, 48, -36, 26);
  ctx.lineTo(36, 26);
  ctx.bezierCurveTo(45, 48, 55, 64, 72, 64);
  ctx.bezierCurveTo(92, 64, 101, 44, 96, 12);
  ctx.bezierCurveTo(90, -28, 78, -53, 52, -53);
  ctx.bezierCurveTo(32, -53, 18, -42, 0, -42);
  ctx.closePath();

  const bodyGrad = ctx.createLinearGradient(0, -54, 0, 64);
  bodyGrad.addColorStop(0, "#1d2636");
  bodyGrad.addColorStop(1, "#131924");
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  ctx.lineWidth = 8.5;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.strokeStyle = XBOX_THEME.green;
  ctx.stroke();

  // Center Xbox Guide button with soft luminous halo
  if (guideGlow > 0) {
    const halo = ctx.createRadialGradient(0, -22, 4, 0, -22, 32);
    halo.addColorStop(0, `rgba(90, 224, 119, ${String(0.45 * guideGlow)})`);
    halo.addColorStop(1, "rgba(46, 194, 79, 0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, -22, 32, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.beginPath();
  ctx.arc(0, -22, 15, 0, Math.PI * 2);
  ctx.fillStyle = XBOX_THEME.greenDark;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = XBOX_THEME.green;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, -22, 5.5, 0, Math.PI * 2);
  ctx.fillStyle = XBOX_THEME.text;
  ctx.fill();

  // Left D-Pad (+)
  ctx.fillStyle = XBOX_THEME.green;
  traceRoundedRect(ctx, -68, -4.5, 32, 11, 3);
  ctx.fill();
  traceRoundedRect(ctx, -57.5, -15, 11, 32, 3);
  ctx.fill();

  // Right ABXY face buttons in authentic Xbox diamond layout
  const buttonRadius = 6.8;
  const faceButtons: readonly [number, number, string][] = [
    [52, -13.5, XBOX_THEME.buttonY], // Y (top)
    [66.5, 1, XBOX_THEME.buttonB], // B (right)
    [52, 15.5, XBOX_THEME.buttonA], // A (bottom)
    [37.5, 1, XBOX_THEME.buttonX], // X (left)
  ];
  for (const [bx, by, color] of faceButtons) {
    ctx.beginPath();
    ctx.arc(bx, by, buttonRadius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  ctx.restore();
}

export function drawXboxWordmark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  options: XboxWordmarkOptions = {},
): void {
  const titleSize = options.titleSize ?? 56;
  const lineGap = options.lineGap ?? Math.round(titleSize * 1.14);
  const subtitle = options.subtitle ?? "ARCADE LAUNCHER";
  const subtitleSize = options.subtitleSize ?? Math.max(14, Math.round(titleSize * 0.36));

  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "top";

  ctx.font = `800 ${String(titleSize)}px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = XBOX_THEME.text;
  ctx.fillText("Estel's Silly Little", x, y);

  ctx.fillStyle = XBOX_THEME.green;
  ctx.fillText("Xbox Games", x, y + lineGap);

  if (subtitle.length > 0) {
    ctx.font = `700 ${String(subtitleSize)}px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = XBOX_THEME.muted;
    drawTrackedText(ctx, subtitle, x + 2, y + lineGap * 2 + Math.round(titleSize * 0.24), 2.4);
  }

  ctx.restore();
}

export function drawTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  letterSpacing: number,
): void {
  let cursorX = x;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (!ch) {
      continue;
    }
    ctx.fillText(ch, cursorX, y);
    cursorX += ctx.measureText(ch).width + letterSpacing;
  }
}

export function drawXboxFaceButton(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  letter: string,
  color: string,
): void {
  ctx.save();

  // Dark bezel ring so the button disc pops clearly even on green CTA surfaces
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 1.5, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(8, 18, 12, 0.72)";
  ctx.fill();

  // Outer glossy disc
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();

  // Subtle top highlight arc
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 1, Math.PI * 1.12, Math.PI * 1.88);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
  ctx.lineWidth = Math.max(1.2, radius * 0.12);
  ctx.stroke();

  // Centered bold letter
  ctx.fillStyle = "#07140b";
  ctx.font = `800 ${String(Math.round(radius * 1.2))}px ${UI_FONT_FAMILY}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(letter, cx, cy + 0.5);

  ctx.restore();
}

export function drawInputStatusPill(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  gamepadConnected: boolean,
): void {
  ctx.save();
  const pad = 2;
  const pillW = width - pad * 2;
  const pillH = height - pad * 2;
  const radius = pillH / 2;

  traceRoundedRect(ctx, pad, pad, pillW, pillH, radius);
  ctx.fillStyle = gamepadConnected ? "rgba(16, 124, 16, 0.24)" : "rgba(21, 28, 39, 0.92)";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = gamepadConnected ? XBOX_THEME.green : XBOX_THEME.border;
  ctx.stroke();

  // Status indicator dot
  const dotX = pad + 20;
  const dotY = height / 2;
  if (gamepadConnected) {
    const dotGlow = ctx.createRadialGradient(dotX, dotY, 1, dotX, dotY, 11);
    dotGlow.addColorStop(0, "rgba(90, 224, 119, 0.7)");
    dotGlow.addColorStop(1, "rgba(46, 194, 79, 0)");
    ctx.fillStyle = dotGlow;
    ctx.beginPath();
    ctx.arc(dotX, dotY, 11, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.beginPath();
  ctx.arc(dotX, dotY, 5, 0, Math.PI * 2);
  ctx.fillStyle = gamepadConnected ? XBOX_THEME.green : XBOX_THEME.muted;
  ctx.fill();

  // Label text
  const label = gamepadConnected ? "Xbox Controller Connected" : "Keyboard & Mouse";
  ctx.font = `700 16px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = gamepadConnected ? XBOX_THEME.text : XBOX_THEME.textSecondary;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(label, dotX + 14, dotY + 0.5);

  ctx.restore();
}
