import {
  Actor,
  ImageFiltering,
  ImageSource,
  Scene,
  vec,
  type Canvas,
  type Engine,
  type SceneActivationContext,
} from "excalibur";
import { UiSoundPlayer } from "../shared/audio.ts";
import { formatBuildStampLines, getWebBuildInfo, type WebBuildInfo } from "../shared/buildInfo.ts";
import type { HostBuildInfo } from "../shared/hostBridge.ts";
import type { InputReader } from "../shared/input.ts";
import { isPerfSuiteChordTriggered } from "../shared/perfSuite/metrics.ts";
import { flushSceneQueries, optimizeStaticActor } from "../shared/poolable.ts";
import type { GameModule } from "../shared/types.ts";
import {
  bindPointerClick,
  createCrispCanvas,
  traceRoundedRect,
  UI_FONT_FAMILY,
  type PointerClickHandle,
} from "../shared/ui.ts";
import { drawXboxGlyph } from "../shared/xboxIcons.ts";
import {
  drawInputStatusPill,
  drawTrackedText,
  drawXboxBackdrop,
  drawXboxControllerEmblem,
  XBOX_THEME,
} from "./brandArt.ts";
import { moveSelection, validateGameRegistry, wrapDescription } from "./navigation.ts";

const GRID_COLUMNS = 3;
const MAX_VISIBLE_ROWS = 3;
const GRID_TOP_Y = 140;
const GRID_BOTTOM_MARGIN = 84;
const HIDDEN_CARD_POS = -2000;
const CARD_GLOW_PAD = 24;
const CARD_SHADOW_PAD = 18;
const ERROR_BANNER_WIDTH = 660;
const ERROR_BANNER_HEIGHT = 76;

const STATUS_PILL_CANVAS_WIDTH = 276;
const STATUS_PILL_HEIGHT = 42;
const HEADER_HEIGHT = 112;
const BUILD_STAMP_WIDTH = 460;
const BUILD_STAMP_HEIGHT = 40;

interface CardLayout {
  readonly width: number;
  readonly height: number;
  readonly previewWidth: number;
  readonly previewHeight: number;
  readonly previewTopPad: number;
  readonly compact: boolean;
}

interface CardVisual {
  readonly root: Actor;
  readonly preview: Actor;
  readonly pointerClick: PointerClickHandle;
}

function computeCardLayout(cardWidth: number, cardHeight: number): CardLayout {
  const compact = cardHeight < 290;
  const previewTopPad = compact ? 10 : 14;
  const maxPreviewHeight = compact
    ? Math.max(88, Math.round(cardHeight * 0.52))
    : Math.min(196, Math.round(cardHeight * 0.52));
  const maxPreviewWidth = cardWidth - (compact ? 24 : 36);

  let previewWidth = Math.min(maxPreviewWidth, Math.round(maxPreviewHeight * (16 / 9)));
  let previewHeight = Math.round(previewWidth * (9 / 16));
  if (previewHeight > maxPreviewHeight) {
    previewHeight = maxPreviewHeight;
    previewWidth = Math.round(previewHeight * (16 / 9));
  }

  return {
    width: cardWidth,
    height: cardHeight,
    previewWidth,
    previewHeight,
    previewTopPad,
    compact,
  };
}

function createLauncherBackdropGraphic(width: number, height: number): Canvas {
  return createCrispCanvas({
    width,
    height,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      drawXboxBackdrop(ctx, width, height, {
        glowX: 168,
        glowY: 70,
        glowRadius: 340,
        secondaryGlowX: width / 2,
        secondaryGlowY: height * 0.54,
        secondaryGlowRadius: 520,
      });

      // Frosted console header strip
      const headerGrad = ctx.createLinearGradient(0, 0, 0, HEADER_HEIGHT);
      headerGrad.addColorStop(0, "rgba(15, 20, 29, 0.88)");
      headerGrad.addColorStop(1, "rgba(12, 15, 20, 0.25)");
      ctx.fillStyle = headerGrad;
      ctx.fillRect(0, 0, width, HEADER_HEIGHT);

      // Header bottom divider with emerald accent on the left
      const dividerGrad = ctx.createLinearGradient(0, HEADER_HEIGHT, width, HEADER_HEIGHT);
      dividerGrad.addColorStop(0, "rgba(46, 194, 79, 0.08)");
      dividerGrad.addColorStop(0.18, "rgba(46, 194, 79, 0.55)");
      dividerGrad.addColorStop(0.55, "rgba(37, 49, 69, 0.7)");
      dividerGrad.addColorStop(1, "rgba(37, 49, 69, 0.15)");
      ctx.fillStyle = dividerGrad;
      ctx.fillRect(0, HEADER_HEIGHT, width, 1.5);

      // Top-left Xbox UWP tile badge (mirrors Square150x150Logo.scale-200.png)
      const headerMidY = 58;
      drawXboxControllerEmblem(ctx, 90, headerMidY, 0.25, {
        showAura: false,
        guideGlow: 0.7,
        tileFrame: true,
      });

      // Two-tone brand header vertically centered beside the controller tile
      ctx.save();
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.font = `800 34px ${UI_FONT_FAMILY}`;
      const prefix = "Estel's Silly Little ";
      ctx.fillStyle = XBOX_THEME.text;
      ctx.fillText(prefix, 142, headerMidY + 1);
      const prefixWidth = ctx.measureText(prefix).width;
      ctx.fillStyle = XBOX_THEME.green;
      ctx.fillText("Xbox Games", 142 + prefixWidth, headerMidY + 1);
      ctx.restore();
    },
  });
}

function createStatusPillGraphic(gamepadConnected: boolean): Canvas {
  return createCrispCanvas({
    width: STATUS_PILL_CANVAS_WIDTH,
    height: STATUS_PILL_HEIGHT,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      const pillWidth = gamepadConnected ? 272 : 206;
      const offsetX = STATUS_PILL_CANVAS_WIDTH - pillWidth;
      ctx.save();
      ctx.translate(offsetX, 0);
      drawInputStatusPill(ctx, pillWidth, STATUS_PILL_HEIGHT, gamepadConnected);
      ctx.restore();
    },
  });
}

function createCardGraphic(game: GameModule, layout: CardLayout): Canvas {
  const canvasW = layout.width + CARD_SHADOW_PAD * 2;
  const canvasH = layout.height + CARD_SHADOW_PAD * 2;

  return createCrispCanvas({
    width: canvasW,
    height: canvasH,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      const x = CARD_SHADOW_PAD;
      const y = CARD_SHADOW_PAD;
      const w = layout.width;
      const h = layout.height;
      const radius = 18;

      // Card body with elevation shadow
      ctx.save();
      ctx.shadowColor = "rgba(0, 0, 0, 0.48)";
      ctx.shadowBlur = 16;
      ctx.shadowOffsetY = 8;

      traceRoundedRect(ctx, x, y, w, h, radius);
      const bodyGrad = ctx.createLinearGradient(x, y, x, y + h);
      bodyGrad.addColorStop(0, "#17202f");
      bodyGrad.addColorStop(1, "#101620");
      ctx.fillStyle = bodyGrad;
      ctx.fill();
      ctx.restore();

      // Subtle inner sheen along top of card
      ctx.save();
      traceRoundedRect(ctx, x + 2, y + 2, w - 4, 52, radius - 2);
      const topSheen = ctx.createLinearGradient(x, y, x, y + 52);
      topSheen.addColorStop(0, "rgba(255, 255, 255, 0.05)");
      topSheen.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = topSheen;
      ctx.fill();
      ctx.restore();

      // Preview frame backdrop (sits behind the Sprite child actor)
      const framePad = 3;
      const previewX = x + (w - layout.previewWidth) / 2;
      const previewY = y + layout.previewTopPad;
      traceRoundedRect(
        ctx,
        previewX - framePad,
        previewY - framePad,
        layout.previewWidth + framePad * 2,
        layout.previewHeight + framePad * 2,
        10,
      );
      ctx.fillStyle = "#0a0d13";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "rgba(51, 67, 92, 0.7)";
      ctx.stroke();

      // Game title
      const textPadX = layout.compact ? 16 : 20;
      const textX = x + textPadX;
      const maxTextWidth = w - textPadX * 2;
      const titleY = previewY + layout.previewHeight + (layout.compact ? 12 : 14);
      const titleSize = layout.compact ? 21 : 24;
      ctx.save();
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.font = `800 ${String(titleSize)}px ${UI_FONT_FAMILY}`;
      ctx.fillStyle = "#e6edf8";
      ctx.fillText(game.title, textX, titleY, maxTextWidth);

      // Wrapped description (pixel-measured across full card width, up to 3 lines)
      const descSize = layout.compact ? 13.5 : 14;
      const descLineHeight = layout.compact ? 18 : 19;
      const descY = titleY + (layout.compact ? 26 : 30);
      const descBottomLimit = layout.compact ? y + h - 12 : y + h - 54;
      const availableDescHeight = Math.max(descSize, descBottomLimit - descY);
      const maxLines = Math.max(
        1,
        Math.min(3, 1 + Math.floor((availableDescHeight - descSize) / descLineHeight)),
      );
      ctx.font = `400 ${String(descSize)}px ${UI_FONT_FAMILY}`;
      ctx.fillStyle = XBOX_THEME.textSecondary;
      const wrapped = wrapDescription(
        game.description,
        maxTextWidth,
        maxLines,
        (value) => ctx.measureText(value).width,
      );
      const descLines = wrapped.length > 0 ? wrapped.split("\n") : [];
      for (let lineIdx = 0; lineIdx < descLines.length; lineIdx += 1) {
        const line = descLines[lineIdx];
        if (line) {
          ctx.fillText(line, textX, descY + lineIdx * descLineHeight);
        }
      }
      ctx.restore();

      // Outer border stroke
      traceRoundedRect(ctx, x, y, w, h, radius);
      ctx.lineWidth = 2;
      ctx.strokeStyle = XBOX_THEME.border;
      ctx.stroke();
    },
  });
}

function createCardFocusOverlayGraphic(layout: CardLayout): Canvas {
  const canvasW = layout.width + CARD_GLOW_PAD * 2;
  const canvasH = layout.height + CARD_GLOW_PAD * 2;

  return createCrispCanvas({
    width: canvasW,
    height: canvasH,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      const x = CARD_GLOW_PAD;
      const y = CARD_GLOW_PAD;
      const w = layout.width;
      const h = layout.height;
      const radius = 18;

      // Subtle emerald top inner tint (transparent interior preserves card text/preview)
      ctx.save();
      traceRoundedRect(ctx, x + 2, y + 2, w - 4, 52, radius - 2);
      const topSheen = ctx.createLinearGradient(x, y, x, y + 52);
      topSheen.addColorStop(0, "rgba(90, 224, 119, 0.14)");
      topSheen.addColorStop(1, "rgba(90, 224, 119, 0)");
      ctx.fillStyle = topSheen;
      ctx.fill();
      ctx.restore();

      // Highlighted preview frame border
      const framePad = 3;
      const previewX = x + (w - layout.previewWidth) / 2;
      const previewY = y + layout.previewTopPad;
      traceRoundedRect(
        ctx,
        previewX - framePad,
        previewY - framePad,
        layout.previewWidth + framePad * 2,
        layout.previewHeight + framePad * 2,
        10,
      );
      ctx.lineWidth = 2;
      ctx.strokeStyle = "rgba(46, 194, 79, 0.68)";
      ctx.stroke();

      // Bottom card footer strip (live Play CTA on focused card)
      if (!layout.compact) {
        const footerTopY = y + h - 46;
        ctx.fillStyle = "rgba(46, 194, 79, 0.24)";
        ctx.fillRect(x + 20, footerTopY, w - 40, 1);

        const stripMidY = footerTopY + 23;
        const pillW = 104;
        const pillH = 28;
        const pillX = x + w - 20 - pillW;
        const pillY = stripMidY - pillH / 2;

        traceRoundedRect(ctx, pillX, pillY, pillW, pillH, 14);
        const pillGrad = ctx.createLinearGradient(pillX, pillY, pillX, pillY + pillH);
        pillGrad.addColorStop(0, "#1c982c");
        pillGrad.addColorStop(1, XBOX_THEME.greenDark);
        ctx.fillStyle = pillGrad;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = XBOX_THEME.greenBright;
        ctx.stroke();

        drawXboxGlyph(ctx, "A", pillX + 18, stripMidY, 9.5 * (28 / 12));

        ctx.save();
        ctx.font = `800 13px ${UI_FONT_FAMILY}`;
        ctx.fillStyle = XBOX_THEME.text;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        drawTrackedText(ctx, "PLAY", pillX + 35, stripMidY + 0.5, 1.4);
        ctx.restore();
      }

      // Emerald focus aura + outer border stroke
      ctx.save();
      ctx.shadowColor = "rgba(46, 194, 79, 0.52)";
      ctx.shadowBlur = 22;
      ctx.shadowOffsetY = 2;
      traceRoundedRect(ctx, x, y, w, h, radius);
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = XBOX_THEME.green;
      ctx.stroke();
      ctx.restore();

      // Top green highlight bar on focused card
      const barGrad = ctx.createLinearGradient(x + 28, y, x + w - 28, y);
      barGrad.addColorStop(0, "rgba(90, 224, 119, 0)");
      barGrad.addColorStop(0.5, "rgba(90, 224, 119, 0.95)");
      barGrad.addColorStop(1, "rgba(90, 224, 119, 0)");
      ctx.fillStyle = barGrad;
      ctx.fillRect(x + 28, y - 0.5, w - 56, 3);
    },
  });
}

function createErrorBannerGraphic(getMessage: () => string): Canvas {
  return createCrispCanvas({
    width: ERROR_BANNER_WIDTH,
    height: ERROR_BANNER_HEIGHT,
    cache: true,
    draw: (ctx: CanvasRenderingContext2D) => {
      const w = ERROR_BANNER_WIDTH;
      const h = ERROR_BANNER_HEIGHT;
      traceRoundedRect(ctx, 2, 2, w - 4, h - 4, 14);
      ctx.fillStyle = "rgba(28, 14, 18, 0.96)";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#f87171";
      ctx.stroke();

      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `700 18px ${UI_FONT_FAMILY}`;
      ctx.fillStyle = "#fecaca";
      ctx.fillText(getMessage(), w / 2, 27, w - 36);

      const hintY = 53;
      const part1 = "Press";
      const part2 = "to dismiss  ·";
      const part3 = "to retry";
      ctx.font = `600 14px ${UI_FONT_FAMILY}`;
      const w1 = ctx.measureText(part1).width;
      const w2 = ctx.measureText(part2).width;
      const w3 = ctx.measureText(part3).width;
      const glyphSize = 18;
      const gap = 8;
      const totalW = w1 + gap + glyphSize + gap + w2 + gap + glyphSize + gap + w3;
      let cursorX = (w - totalW) / 2;

      ctx.textAlign = "left";
      ctx.fillStyle = "#e2e8f0";
      ctx.fillText(part1, cursorX, hintY);
      cursorX += w1 + gap;
      drawXboxGlyph(ctx, "B", cursorX + glyphSize / 2, hintY, glyphSize);
      cursorX += glyphSize + gap;
      ctx.fillStyle = "#e2e8f0";
      ctx.fillText(part2, cursorX, hintY);
      cursorX += w2 + gap;
      drawXboxGlyph(ctx, "A", cursorX + glyphSize / 2, hintY, glyphSize);
      cursorX += glyphSize + gap;
      ctx.fillStyle = "#e2e8f0";
      ctx.fillText(part3, cursorX, hintY);
      ctx.restore();
    },
  });
}

export class LauncherScene extends Scene {
  private selectedIndex = 0;
  private scrollRowOffset = 0;
  private gridColumns = GRID_COLUMNS;
  private gridTotalRows = 1;
  private gridVisibleRows = 1;
  private gridStartX = 0;
  private gridStartY = 0;
  private gridStepX = 0;
  private gridStepY = 0;
  private readonly cards: CardVisual[] = [];
  private focusOverlayActor: Actor | null = null;
  private statusPillActor: Actor | null = null;
  private keyboardPillGraphic: Canvas | null = null;
  private gamepadPillGraphic: Canvas | null = null;
  private indicatorGraphic: Canvas | null = null;
  private buildStampGraphic: Canvas | null = null;
  private buildStampLines: readonly string[] = [];
  private lastBuildStampSignature = "";
  private lastHostBuildInfo: HostBuildInfo | null = null;
  private readonly webBuildInfo: WebBuildInfo;
  private lastGamepadConnected: boolean | null = null;
  private isLaunching = false;
  private launchToken = 0;
  private visualsBuilt = false;
  private lastEngine: Engine | null = null;
  private launchErrorMessage: string | null = null;
  private errorBannerActor: Actor | null = null;
  private errorBannerGraphic: Canvas | null = null;
  private errorBannerPointerClick: PointerClickHandle | null = null;
  private wheelListenerAttached = false;

  private readonly handleWheel = (event: WheelEvent): void => {
    if (this.isLaunching || this.gridTotalRows <= this.gridVisibleRows || event.deltaY === 0) {
      return;
    }
    const maxScroll = Math.max(0, this.gridTotalRows - this.gridVisibleRows);
    const dir = event.deltaY > 0 ? 1 : -1;
    const nextScroll = Math.max(0, Math.min(maxScroll, this.scrollRowOffset + dir));
    if (nextScroll === this.scrollRowOffset) {
      return;
    }
    this.scrollRowOffset = nextScroll;
    const selectedRow = Math.floor(this.selectedIndex / this.gridColumns);
    if (selectedRow < this.scrollRowOffset) {
      const targetRow = this.scrollRowOffset;
      const col = this.selectedIndex % this.gridColumns;
      this.selectedIndex = Math.min(this.games.length - 1, targetRow * this.gridColumns + col);
    } else if (selectedRow >= this.scrollRowOffset + this.gridVisibleRows) {
      const targetRow = this.scrollRowOffset + this.gridVisibleRows - 1;
      const col = this.selectedIndex % this.gridColumns;
      this.selectedIndex = Math.min(this.games.length - 1, targetRow * this.gridColumns + col);
    }
    this.dismissErrorBanner();
    this.updateSelectionVisuals();
    this.sounds.playMove();
  };

  constructor(
    private readonly games: readonly GameModule[],
    private readonly sharedInput: InputReader,
    private readonly previewImages: ReadonlyMap<string, ImageSource>,
    private readonly sounds: UiSoundPlayer,
    private readonly onBeforeLaunch?: () => void,
    private readonly onLaunchGame?: (game: GameModule, engine: Engine) => Promise<void> | void,
    private readonly getHostBuildInfo?: () => HostBuildInfo | null,
    webBuildInfo?: WebBuildInfo,
    private readonly onLaunchPerfSuite?: (engine: Engine) => Promise<void> | void,
  ) {
    super();
    this.webBuildInfo = webBuildInfo ?? getWebBuildInfo();
    validateGameRegistry(games);
  }

  override onActivate(context?: SceneActivationContext<unknown>): void {
    const activeEngine = context?.engine ?? this.lastEngine;
    if (activeEngine) {
      this.ensureVisuals(activeEngine);
    }
    this.launchToken += 1;
    this.isLaunching = false;
    this.dismissErrorBanner();
    for (const card of this.cards) {
      card.pointerClick.resetPointer();
    }
    this.lastGamepadConnected = null;
    if (typeof window !== "undefined" && !this.wheelListenerAttached) {
      window.addEventListener("wheel", this.handleWheel, { passive: true });
      this.wheelListenerAttached = true;
    }
    this.updateSelectionVisuals();
  }

  override onDeactivate(): void {
    if (typeof window !== "undefined" && this.wheelListenerAttached) {
      window.removeEventListener("wheel", this.handleWheel);
      this.wheelListenerAttached = false;
    }
    this.launchToken += 1;
    this.isLaunching = false;
    this.dismissErrorBanner();
    for (const card of this.cards) {
      card.pointerClick.dispose();
    }
    this.cards.length = 0;
    this.errorBannerPointerClick?.dispose();
    this.errorBannerPointerClick = null;
    this.errorBannerActor = null;
    this.errorBannerGraphic = null;
    this.focusOverlayActor = null;
    this.statusPillActor = null;
    this.keyboardPillGraphic = null;
    this.gamepadPillGraphic = null;
    this.indicatorGraphic = null;
    this.buildStampGraphic = null;
    this.lastGamepadConnected = null;
    this.scrollRowOffset = 0;
    this.visualsBuilt = false;
    this.clear(false);
    flushSceneQueries(this);
  }

  override onInitialize(engine: Engine): void {
    this.ensureVisuals(engine);
  }

  private ensureVisuals(engine: Engine): void {
    this.lastEngine = engine;
    if (this.visualsBuilt) {
      return;
    }
    this.visualsBuilt = true;

    const width = engine.drawWidth;
    const height = engine.drawHeight;

    // Atmospheric backdrop + header chrome
    const backdrop = new Actor({
      pos: vec(width / 2, height / 2),
      width,
      height,
      z: 0,
    });
    backdrop.graphics.use(createLauncherBackdropGraphic(width, height));
    this.add(backdrop);

    // Top-right live input status pill (zero per-frame redraw)
    this.keyboardPillGraphic = createStatusPillGraphic(false);
    this.gamepadPillGraphic = createStatusPillGraphic(true);
    const statusPill = new Actor({
      pos: vec(width - 52 - STATUS_PILL_CANVAS_WIDTH / 2, 58),
      width: STATUS_PILL_CANVAS_WIDTH,
      height: STATUS_PILL_HEIGHT,
      z: 2,
    });
    statusPill.graphics.use(this.keyboardPillGraphic);
    this.statusPillActor = statusPill;
    this.add(statusPill);

    // Adaptive card grid layout (3-row vertical scroll window for 10+ games)
    const columns = Math.min(GRID_COLUMNS, Math.max(1, this.games.length));
    const totalRows = Math.max(1, Math.ceil(this.games.length / columns));
    const visibleRows = Math.min(MAX_VISIBLE_ROWS, totalRows);
    const availableHeight = height - GRID_BOTTOM_MARGIN - GRID_TOP_Y;
    const cardWidth = columns <= 2 ? 420 : 366;
    const cardGapX = columns <= 2 ? 48 : 32;
    const cardGapY = visibleRows > 1 ? 22 : 40;
    const defaultCardHeight = columns <= 2 ? 368 : 344;
    const cardHeight =
      visibleRows > 1
        ? Math.min(
            defaultCardHeight,
            Math.floor((availableHeight - (visibleRows - 1) * cardGapY) / visibleRows),
          )
        : defaultCardHeight;

    const layout = computeCardLayout(cardWidth, cardHeight);
    const totalWidth = columns * cardWidth + (columns - 1) * cardGapX;
    const totalHeight = visibleRows * cardHeight + (visibleRows - 1) * cardGapY;
    const startX = (width - totalWidth) / 2 + cardWidth / 2;
    const startY = GRID_TOP_Y + (availableHeight - totalHeight) / 2 + cardHeight / 2;

    this.gridColumns = columns;
    this.gridTotalRows = totalRows;
    this.gridVisibleRows = visibleRows;
    this.gridStartX = startX;
    this.gridStartY = startY;
    this.gridStepX = cardWidth + cardGapX;
    this.gridStepY = cardHeight + cardGapY;

    for (let i = 0; i < this.games.length; i += 1) {
      const game = this.games[i];
      if (!game) {
        continue;
      }

      const col = i % columns;
      const row = Math.floor(i / columns);
      const x = startX + col * (cardWidth + cardGapX);
      const y = startY + row * (cardHeight + cardGapY);

      const cardVisual = this.createCard(engine, game, i, x, y, layout);
      this.cards.push(cardVisual);
      this.add(cardVisual.root);
    }

    // Single shared focus-glow overlay positioned over whichever card is selected
    const focusOverlay = new Actor({
      name: "launcher-card-focus-overlay",
      pos: vec(startX, startY),
      width: layout.width,
      height: layout.height,
      z: 4,
    });
    optimizeStaticActor(focusOverlay, { keepPointer: false });
    focusOverlay.graphics.use(createCardFocusOverlayGraphic(layout));
    focusOverlay.graphics.isVisible = this.cards.length > 0;
    this.focusOverlayActor = focusOverlay;
    this.add(focusOverlay);

    // Centered pagination / selection pill indicator below the cards (with scroll chevrons when > 3 rows)
    if (this.games.length > 1) {
      const scrollable = totalRows > MAX_VISIBLE_ROWS;
      const activeW = scrollable ? 30 : 34;
      const inactiveW = scrollable ? 8 : 9;
      const dotH = 8;
      const gap = scrollable ? 10 : 12;
      const chevronSpace = scrollable ? 56 : 0;
      const dotsTotalW =
        activeW + (this.games.length - 1) * inactiveW + (this.games.length - 1) * gap;
      const indicatorWidth = Math.max(120, dotsTotalW + chevronSpace + 24);
      const indicatorHeight = 20;
      const indicatorGraphic = createCrispCanvas({
        width: indicatorWidth,
        height: indicatorHeight,
        cache: true,
        draw: (ctx: CanvasRenderingContext2D) => {
          const dotsStartX = (indicatorWidth - dotsTotalW) / 2;
          let cursorX = dotsStartX;
          const cy = (indicatorHeight - dotH) / 2;

          for (let i = 0; i < this.games.length; i += 1) {
            const isSelected = i === this.selectedIndex;
            const segW = isSelected ? activeW : inactiveW;
            traceRoundedRect(ctx, cursorX, cy, segW, dotH, dotH / 2);
            ctx.fillStyle = isSelected ? XBOX_THEME.green : "#2d3b52";
            ctx.fill();
            cursorX += segW + gap;
          }

          if (scrollable) {
            const canScrollUp = this.scrollRowOffset > 0;
            const canScrollDown = this.scrollRowOffset + this.gridVisibleRows < this.gridTotalRows;
            const midY = indicatorHeight / 2;

            // Up chevron (▲) on left
            const leftX = dotsStartX - 18;
            ctx.beginPath();
            ctx.moveTo(leftX, midY - 4);
            ctx.lineTo(leftX - 5, midY + 3);
            ctx.lineTo(leftX + 5, midY + 3);
            ctx.closePath();
            ctx.fillStyle = canScrollUp ? XBOX_THEME.greenBright : "rgba(71, 85, 105, 0.45)";
            ctx.fill();

            // Down chevron (▼) on right
            const rightX = dotsStartX + dotsTotalW + 18;
            ctx.beginPath();
            ctx.moveTo(rightX, midY + 4);
            ctx.lineTo(rightX - 5, midY - 3);
            ctx.lineTo(rightX + 5, midY - 3);
            ctx.closePath();
            ctx.fillStyle = canScrollDown ? XBOX_THEME.greenBright : "rgba(71, 85, 105, 0.45)";
            ctx.fill();
          }
        },
      });
      this.indicatorGraphic = indicatorGraphic;

      const indicatorActor = new Actor({
        name: "launcher-pagination-indicator",
        pos: vec(width / 2, height - 52),
        width: indicatorWidth,
        height: indicatorHeight,
        z: 2,
      });
      indicatorActor.graphics.use(indicatorGraphic);
      this.add(indicatorActor);
    }

    // Subtle bottom-right build stamp (web commit/time, plus installed UWP build when hosted on Xbox)
    const initialHostBuildInfo = this.getHostBuildInfo?.() ?? null;
    this.lastHostBuildInfo = initialHostBuildInfo;
    this.buildStampLines = formatBuildStampLines(this.webBuildInfo, initialHostBuildInfo);
    this.lastBuildStampSignature = this.buildStampLines.join("\n");
    const buildStampGraphic = createCrispCanvas({
      width: BUILD_STAMP_WIDTH,
      height: BUILD_STAMP_HEIGHT,
      cache: true,
      draw: (ctx: CanvasRenderingContext2D) => {
        if (this.buildStampLines.length === 0) {
          return;
        }
        ctx.save();
        ctx.font = `500 13px ${UI_FONT_FAMILY}`;
        ctx.fillStyle = "rgba(154, 167, 189, 0.42)";
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        const lineHeight = 17;
        for (let i = 0; i < this.buildStampLines.length; i += 1) {
          const line = this.buildStampLines[i];
          if (!line) continue;
          const offsetFromBottom = (this.buildStampLines.length - 1 - i) * lineHeight;
          ctx.fillText(line, BUILD_STAMP_WIDTH - 2, BUILD_STAMP_HEIGHT - 2 - offsetFromBottom);
        }
        ctx.restore();
      },
    });
    this.buildStampGraphic = buildStampGraphic;

    const buildStampActor = new Actor({
      name: "launcher-build-info",
      pos: vec(width - 26 - BUILD_STAMP_WIDTH / 2, height - 16 - BUILD_STAMP_HEIGHT / 2),
      width: BUILD_STAMP_WIDTH,
      height: BUILD_STAMP_HEIGHT,
      z: 2,
    });
    buildStampActor.graphics.use(buildStampGraphic);
    this.add(buildStampActor);

    // Controller/pointer-dismissible error banner for failed lazy game launches
    const errorBannerGraphic = createErrorBannerGraphic(() => this.launchErrorMessage ?? "");
    this.errorBannerGraphic = errorBannerGraphic;
    const errorBannerActor = new Actor({
      name: "launcher-error-banner",
      pos: vec(width / 2, height - 54),
      width: ERROR_BANNER_WIDTH,
      height: ERROR_BANNER_HEIGHT,
      z: 10,
    });
    errorBannerActor.graphics.use(errorBannerGraphic);
    errorBannerActor.graphics.isVisible = false;
    this.errorBannerPointerClick = bindPointerClick(errorBannerActor, {
      isEnabled: () => this.launchErrorMessage !== null,
      onClick: () => {
        this.dismissErrorBanner();
        this.sounds.playBack();
      },
    });
    this.errorBannerActor = errorBannerActor;
    this.add(errorBannerActor);

    this.updateSelectionVisuals();
  }

  private createCard(
    engine: Engine,
    game: GameModule,
    index: number,
    x: number,
    y: number,
    layout: CardLayout,
  ): CardVisual {
    const cardGraphic = createCardGraphic(game, layout);

    const card = new Actor({
      pos: vec(x, y),
      width: layout.width,
      height: layout.height,
      z: 1,
    });
    card.graphics.use(cardGraphic);

    const previewActor = new Actor({
      pos: vec(0, -layout.height / 2 + layout.previewTopPad + layout.previewHeight / 2),
      width: layout.previewWidth,
      height: layout.previewHeight,
      z: 2,
    });

    const preloadedImage = this.previewImages.get(game.id);
    if (preloadedImage && preloadedImage.isLoaded) {
      const sprite = preloadedImage.toSprite();
      sprite.destSize = { width: layout.previewWidth, height: layout.previewHeight };
      previewActor.graphics.use(sprite);
    } else {
      const imageSource =
        preloadedImage ?? new ImageSource(game.previewImage, { filtering: ImageFiltering.Blended });
      void imageSource
        .load()
        .then(() => {
          const sprite = imageSource.toSprite();
          sprite.destSize = { width: layout.previewWidth, height: layout.previewHeight };
          previewActor.graphics.use(sprite);
        })
        .catch(() => {});
    }
    card.addChild(previewActor);

    const pointerClick = bindPointerClick(card, {
      isEnabled: () => this.isCardVisible(index),
      onHover: () => {
        if (this.isLaunching) {
          return;
        }
        if (this.selectedIndex !== index) {
          this.dismissErrorBanner();
          this.selectedIndex = index;
          this.updateSelectionVisuals();
          this.sounds.playMove();
        }
      },
      onClick: () => {
        if (this.isLaunching) {
          return;
        }
        this.dismissErrorBanner();
        if (this.selectedIndex !== index) {
          this.selectedIndex = index;
          this.updateSelectionVisuals();
        }
        this.launchSelectedGame(engine);
      },
    });

    return { root: card, preview: previewActor, pointerClick };
  }

  private isCardVisible(index: number): boolean {
    const row = Math.floor(index / this.gridColumns);
    const localRow = row - this.scrollRowOffset;
    return localRow >= 0 && localRow < this.gridVisibleRows;
  }

  private showErrorBanner(gameTitle: string): void {
    this.launchErrorMessage = `Could not load ${gameTitle}. Check your connection and try again.`;
    if (this.errorBannerActor && this.errorBannerGraphic) {
      this.errorBannerGraphic.flagDirty();
      this.errorBannerActor.graphics.isVisible = true;
    }
  }

  private dismissErrorBanner(): void {
    if (this.launchErrorMessage === null) {
      return;
    }
    this.launchErrorMessage = null;
    if (this.errorBannerActor) {
      this.errorBannerActor.graphics.isVisible = false;
    }
    this.errorBannerPointerClick?.resetPointer();
  }

  private updateSelectionVisuals(): void {
    const selectedRow = Math.floor(this.selectedIndex / this.gridColumns);
    const maxScroll = Math.max(0, this.gridTotalRows - this.gridVisibleRows);
    if (selectedRow < this.scrollRowOffset) {
      this.scrollRowOffset = selectedRow;
    } else if (selectedRow >= this.scrollRowOffset + this.gridVisibleRows) {
      this.scrollRowOffset = selectedRow - this.gridVisibleRows + 1;
    }
    this.scrollRowOffset = Math.max(0, Math.min(maxScroll, this.scrollRowOffset));

    let selectedCard: CardVisual | null = null;
    for (let i = 0; i < this.cards.length; i += 1) {
      const card = this.cards[i];
      if (!card) {
        continue;
      }
      const col = i % this.gridColumns;
      const row = Math.floor(i / this.gridColumns);
      const localRow = row - this.scrollRowOffset;
      const visible = localRow >= 0 && localRow < this.gridVisibleRows;

      if (visible) {
        card.root.pos.setTo(
          this.gridStartX + col * this.gridStepX,
          this.gridStartY + localRow * this.gridStepY,
        );
        card.root.graphics.isVisible = true;
        card.preview.graphics.isVisible = true;
      } else {
        card.root.pos.setTo(HIDDEN_CARD_POS, HIDDEN_CARD_POS);
        card.root.graphics.isVisible = false;
        card.preview.graphics.isVisible = false;
        card.pointerClick.resetPointer();
      }

      const isSelected = i === this.selectedIndex;
      if (isSelected && visible) {
        card.root.scale.setTo(1.035, 1.035);
        selectedCard = card;
      } else {
        card.root.scale.setTo(1, 1);
      }
      card.root.z = isSelected ? 3 : 1;
    }
    if (this.focusOverlayActor) {
      if (selectedCard) {
        this.focusOverlayActor.pos.setTo(selectedCard.root.pos.x, selectedCard.root.pos.y);
        this.focusOverlayActor.scale.setTo(1.035, 1.035);
        this.focusOverlayActor.graphics.isVisible = true;
      } else {
        this.focusOverlayActor.graphics.isVisible = false;
      }
    }
    this.indicatorGraphic?.flagDirty();
  }

  private launchSelectedGame(engine: Engine): void {
    if (this.isLaunching) {
      return;
    }
    const selected = this.games[this.selectedIndex];
    if (!selected) {
      return;
    }
    this.dismissErrorBanner();
    this.isLaunching = true;
    const token = (this.launchToken += 1);
    this.onBeforeLaunch?.();
    this.sounds.playConfirm();
    try {
      const launchResult = this.onLaunchGame
        ? this.onLaunchGame(selected, engine)
        : engine.goToScene(selected.id);
      void Promise.resolve(launchResult)
        .catch(() => {
          if (this.launchToken === token) {
            this.sounds.playBack();
            this.showErrorBanner(selected.title);
          }
        })
        .finally(() => {
          if (this.launchToken === token) {
            this.isLaunching = false;
          }
        });
    } catch {
      if (this.launchToken === token) {
        this.isLaunching = false;
        this.sounds.playBack();
        this.showErrorBanner(selected.title);
      }
    }
  }

  private launchPerfSuite(engine: Engine): void {
    if (this.isLaunching || !this.onLaunchPerfSuite) {
      return;
    }
    this.dismissErrorBanner();
    this.isLaunching = true;
    const token = (this.launchToken += 1);
    this.onBeforeLaunch?.();
    this.sounds.playConfirm();
    try {
      const launchResult = this.onLaunchPerfSuite(engine);
      void Promise.resolve(launchResult)
        .catch(() => {
          if (this.launchToken === token) {
            this.sounds.playBack();
            this.showErrorBanner("Performance Suite");
          }
        })
        .finally(() => {
          if (this.launchToken === token) {
            this.isLaunching = false;
          }
        });
    } catch {
      if (this.launchToken === token) {
        this.isLaunching = false;
        this.sounds.playBack();
        this.showErrorBanner("Performance Suite");
      }
    }
  }

  private syncBuildStamp(): void {
    const currentHost = this.getHostBuildInfo?.() ?? null;
    if (currentHost === this.lastHostBuildInfo) {
      return;
    }
    this.lastHostBuildInfo = currentHost;
    const nextLines = formatBuildStampLines(this.webBuildInfo, currentHost);
    const nextSig = nextLines.join("\n");
    if (nextSig !== this.lastBuildStampSignature) {
      this.lastBuildStampSignature = nextSig;
      this.buildStampLines = nextLines;
      this.buildStampGraphic?.flagDirty();
    }
  }

  override onPreUpdate(engine: Engine): void {
    const snapshot = this.sharedInput.getSnapshot();
    this.syncBuildStamp();

    if (
      this.statusPillActor &&
      this.keyboardPillGraphic &&
      this.gamepadPillGraphic &&
      snapshot.gamepadConnected !== this.lastGamepadConnected
    ) {
      this.lastGamepadConnected = snapshot.gamepadConnected;
      this.statusPillActor.graphics.use(
        snapshot.gamepadConnected ? this.gamepadPillGraphic : this.keyboardPillGraphic,
      );
    }

    if (this.isLaunching) {
      return;
    }

    if (this.launchErrorMessage !== null && snapshot.justPressed.cancel) {
      this.dismissErrorBanner();
      this.sounds.playBack();
      return;
    }

    if (this.onLaunchPerfSuite && isPerfSuiteChordTriggered(snapshot)) {
      this.launchPerfSuite(engine);
      return;
    }

    const columns = Math.min(GRID_COLUMNS, Math.max(1, this.games.length));
    let nextIndex = this.selectedIndex;

    if (snapshot.justPressed.left) {
      nextIndex = moveSelection(this.selectedIndex, this.games.length, columns, "left");
    } else if (snapshot.justPressed.right) {
      nextIndex = moveSelection(this.selectedIndex, this.games.length, columns, "right");
    } else if (snapshot.justPressed.up) {
      nextIndex = moveSelection(this.selectedIndex, this.games.length, columns, "up");
    } else if (snapshot.justPressed.down) {
      nextIndex = moveSelection(this.selectedIndex, this.games.length, columns, "down");
    }

    if (nextIndex !== this.selectedIndex) {
      this.dismissErrorBanner();
      this.selectedIndex = nextIndex;
      this.updateSelectionVisuals();
      this.sounds.playMove();
    }

    if (snapshot.justPressed.confirm) {
      this.launchSelectedGame(engine);
    }
  }
}
