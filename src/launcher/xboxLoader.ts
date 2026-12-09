import { DefaultLoader, ImageFiltering, type Engine, type Loadable } from "excalibur";
import { traceRoundedRect, UI_CANVAS_QUALITY, UI_FONT_FAMILY } from "../shared/ui.ts";
import {
  drawTrackedText,
  drawXboxBackdrop,
  drawXboxControllerEmblem,
  drawXboxWordmark,
  getShowcasePanelRect,
  XBOX_THEME,
} from "./brandArt.ts";

const DEFAULT_WIDTH = 1280;
const DEFAULT_HEIGHT = 720;
export const DEFAULT_MIN_LOADING_MS = 2_500;
const COMPLETE_HOLD_MS = 160;

export function clampProgress(progress: number): number {
  if (!Number.isFinite(progress)) {
    return 0;
  }
  return Math.max(0, Math.min(1, progress));
}

export function computeDisplayProgress(
  actualProgress: number,
  elapsedSeconds: number,
  minDurationSeconds: number,
): number {
  const safeActual = clampProgress(actualProgress);
  if (!Number.isFinite(minDurationSeconds) || minDurationSeconds <= 0) {
    return safeActual;
  }
  const safeElapsed = Number.isFinite(elapsedSeconds) ? Math.max(0, elapsedSeconds) : 0;
  const linearTime = clampProgress(safeElapsed / minDurationSeconds);
  const easedTime = 1 - Math.pow(1 - linearTime, 1.35);
  return Math.min(safeActual, easedTime);
}

function drawXboxLoadingStaticBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  ctx.save();

  drawXboxBackdrop(ctx, width, height, {
    glowX: width * 0.33,
    glowY: height * 0.42,
    glowRadius: Math.max(width, height) * 0.42,
    secondaryGlowX: width * 0.72,
    secondaryGlowY: height * 0.78,
    secondaryGlowRadius: Math.max(width, height) * 0.32,
  });

  // Wide310x150Logo-inspired green-trimmed rounded showcase frame (aligned with SplashScene)
  const {
    x: panelX,
    y: panelY,
    width: panelWidth,
    height: panelHeight,
  } = getShowcasePanelRect(width, height);

  traceRoundedRect(ctx, panelX, panelY, panelWidth, panelHeight, 28);
  const panelGrad = ctx.createLinearGradient(panelX, panelY, panelX, panelY + panelHeight);
  panelGrad.addColorStop(0, "rgba(18, 25, 36, 0.88)");
  panelGrad.addColorStop(1, "rgba(11, 15, 22, 0.94)");
  ctx.fillStyle = panelGrad;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = XBOX_THEME.greenBorder;
  ctx.stroke();

  // Subtle top sheen along panel border
  const rimGrad = ctx.createLinearGradient(panelX + 40, panelY, panelX + panelWidth - 40, panelY);
  rimGrad.addColorStop(0, "rgba(46, 194, 79, 0)");
  rimGrad.addColorStop(0.5, "rgba(90, 224, 119, 0.45)");
  rimGrad.addColorStop(1, "rgba(46, 194, 79, 0)");
  ctx.fillStyle = rimGrad;
  ctx.fillRect(panelX + 40, panelY + 1, panelWidth - 80, 2);

  // Static emerald loading bar track (aligned vertically with SplashScene's Start CTA)
  const barWidth = Math.min(620, width - 160);
  const barHeight = 16;
  const barX = (width - barWidth) / 2;
  const barY = panelY + panelHeight + 70;

  traceRoundedRect(ctx, barX, barY, barWidth, barHeight, barHeight / 2);
  ctx.fillStyle = XBOX_THEME.surface;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = XBOX_THEME.greenBorder;
  ctx.stroke();

  ctx.restore();
}

function drawXboxLoadingForeground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  progress: number,
  elapsedSeconds = 0,
): void {
  const safeProgress = clampProgress(progress);
  const pulse = 0.65 + Math.sin(elapsedSeconds * 3.4) * 0.35;

  ctx.save();

  const { x: panelX, y: panelY, height: panelHeight } = getShowcasePanelRect(width, height);

  // Xbox controller emblem + two-tone brand wordmark (mirrors SplashScreen.scale-200.png)
  const centerY = panelY + panelHeight / 2;
  drawXboxControllerEmblem(ctx, panelX + 218, centerY, 1.32, {
    showAura: true,
    auraIntensity: 0.95 + pulse * 0.25,
    guideGlow: 0.55 + pulse * 0.45,
  });

  drawXboxWordmark(ctx, panelX + 392, centerY - 62, {
    titleSize: 54,
    lineGap: 62,
  });

  // Animated fill + sheen inside the pre-rendered loading bar track
  const barWidth = Math.min(620, width - 160);
  const barHeight = 16;
  const barX = (width - barWidth) / 2;
  const barY = panelY + panelHeight + 70;

  const innerPad = 3;
  const maxFillW = barWidth - innerPad * 2;
  const fillH = barHeight - innerPad * 2;
  const fillW = Math.max(fillH * 1.4, Math.round(maxFillW * safeProgress));

  ctx.save();
  traceRoundedRect(ctx, barX + innerPad, barY + innerPad, maxFillW, fillH, fillH / 2);
  ctx.clip();

  const fillGrad = ctx.createLinearGradient(barX, barY, barX + Math.max(fillW, 1), barY);
  fillGrad.addColorStop(0, XBOX_THEME.greenDark);
  fillGrad.addColorStop(0.65, XBOX_THEME.green);
  fillGrad.addColorStop(1, XBOX_THEME.greenBright);
  ctx.fillStyle = fillGrad;
  traceRoundedRect(ctx, barX + innerPad, barY + innerPad, fillW, fillH, fillH / 2);
  ctx.fill();

  // Animated subtle sheen sweeping across the filled segment
  const sheenSpan = 120;
  const sheenOffset = ((elapsedSeconds * 260) % (barWidth + sheenSpan * 2)) - sheenSpan;
  const sheenGrad = ctx.createLinearGradient(
    barX + sheenOffset,
    barY,
    barX + sheenOffset + sheenSpan,
    barY,
  );
  sheenGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
  sheenGrad.addColorStop(0.5, "rgba(255, 255, 255, 0.35)");
  sheenGrad.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = sheenGrad;
  ctx.fillRect(barX + innerPad, barY + innerPad, fillW, fillH);
  ctx.restore();

  // Status text + percentage readout
  const pct = Math.round(safeProgress * 100);
  const statusY = barY + barHeight + 28;
  ctx.font = `700 15px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = XBOX_THEME.muted;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  drawTrackedText(ctx, pct >= 100 ? "STARTING..." : "LOADING ASSETS...", barX + 2, statusY, 1.8);

  ctx.font = `800 18px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = XBOX_THEME.green;
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillText(`${String(pct)}%`, barX + barWidth - 2, statusY);

  ctx.restore();
}

export function drawXboxLoadingScreen(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  progress: number,
  elapsedSeconds = 0,
): void {
  drawXboxLoadingStaticBackdrop(ctx, width, height);
  drawXboxLoadingForeground(ctx, width, height, progress, elapsedSeconds);
}

export class XboxLoader extends DefaultLoader {
  private elapsedSeconds = 0;
  private loadStartTimeMs = 0;
  private readonly minDurationMs: number;
  private staticBackdropCanvas: HTMLCanvasElement | null = null;
  private staticBackdropWidth = 0;
  private staticBackdropHeight = 0;

  constructor(loadables: Loadable<unknown>[] = [], minDurationMs = DEFAULT_MIN_LOADING_MS) {
    super({ loadables });
    this.minDurationMs = Math.max(0, minDurationMs);
    this.canvas.quality = UI_CANVAS_QUALITY;
    this.canvas.smoothing = true;
    this.canvas.filtering = ImageFiltering.Blended;
  }

  private ensureStaticBackdrop(width: number, height: number): HTMLCanvasElement | null {
    if (
      this.staticBackdropCanvas &&
      this.staticBackdropWidth === width &&
      this.staticBackdropHeight === height
    ) {
      return this.staticBackdropCanvas;
    }
    if (typeof document === "undefined") {
      return null;
    }
    const offscreen = document.createElement("canvas");
    offscreen.width = Math.max(1, Math.round(width * UI_CANVAS_QUALITY));
    offscreen.height = Math.max(1, Math.round(height * UI_CANVAS_QUALITY));
    const offCtx = offscreen.getContext("2d");
    if (!offCtx) {
      return null;
    }
    offCtx.save();
    offCtx.scale(UI_CANVAS_QUALITY, UI_CANVAS_QUALITY);
    drawXboxLoadingStaticBackdrop(offCtx, width, height);
    offCtx.restore();

    this.staticBackdropCanvas = offscreen;
    this.staticBackdropWidth = width;
    this.staticBackdropHeight = height;
    return offscreen;
  }

  override onInitialize(engine: Engine): void {
    super.onInitialize(engine);
    this.canvas.quality = UI_CANVAS_QUALITY;
    this.canvas.smoothing = true;
    this.canvas.filtering = ImageFiltering.Blended;
    const width = this.canvas.width > 0 ? this.canvas.width : DEFAULT_WIDTH;
    const height = this.canvas.height > 0 ? this.canvas.height : DEFAULT_HEIGHT;
    this.ensureStaticBackdrop(width, height);
  }

  get displayProgress(): number {
    return computeDisplayProgress(this.progress, this.elapsedSeconds, this.minDurationMs / 1000);
  }

  override async onBeforeLoad(): Promise<void> {
    this.elapsedSeconds = 0;
    this.loadStartTimeMs = Date.now();
    await super.onBeforeLoad();
  }

  override onUpdate(engine: Engine, elapsed: number): void {
    super.onUpdate(engine, elapsed);
    this.elapsedSeconds += elapsed / 1000;
    this.canvas.flagDirty();
  }

  override onDraw(ctx: CanvasRenderingContext2D): void {
    const width = this.canvas.width > 0 ? this.canvas.width : DEFAULT_WIDTH;
    const height = this.canvas.height > 0 ? this.canvas.height : DEFAULT_HEIGHT;
    const backdrop = this.ensureStaticBackdrop(width, height);
    if (backdrop) {
      ctx.drawImage(backdrop, 0, 0, width, height);
      drawXboxLoadingForeground(ctx, width, height, this.displayProgress, this.elapsedSeconds);
    } else {
      drawXboxLoadingScreen(ctx, width, height, this.displayProgress, this.elapsedSeconds);
    }
  }

  override async onAfterLoad(): Promise<void> {
    if (this.minDurationMs <= 0) {
      return;
    }
    const startedAt = this.loadStartTimeMs > 0 ? this.loadStartTimeMs : Date.now();
    const elapsedMs = Date.now() - startedAt;
    const remainingMs = Math.max(0, this.minDurationMs - elapsedMs);
    const totalWaitMs = remainingMs + COMPLETE_HOLD_MS;
    if (totalWaitMs > 0) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, totalWaitMs);
      });
    }
  }
}
