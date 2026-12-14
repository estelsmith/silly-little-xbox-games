import {
  Actor,
  ImageFiltering,
  ImageSource,
  Scene,
  vec,
  type Canvas,
  type Engine,
} from "excalibur";
import { UiSoundPlayer } from "../shared/audio.ts";
import { formatBuildStampLines, getWebBuildInfo, type WebBuildInfo } from "../shared/buildInfo.ts";
import type { HostBuildInfo } from "../shared/hostBridge.ts";
import type { InputReader } from "../shared/input.ts";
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
const GRID_TOP_Y = 140;
const GRID_BOTTOM_MARGIN = 84;
const CARD_GLOW_PAD = 24;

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
  readonly normalGraphic: Canvas;
  readonly selectedGraphic: Canvas;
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

function createCardGraphic(game: GameModule, layout: CardLayout, selected: boolean): Canvas {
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

      // Card body with elevation shadow (or emerald focus aura when selected)
      ctx.save();
      if (selected) {
        ctx.shadowColor = "rgba(46, 194, 79, 0.44)";
        ctx.shadowBlur = 24;
        ctx.shadowOffsetY = 2;
      } else {
        ctx.shadowColor = "rgba(0, 0, 0, 0.48)";
        ctx.shadowBlur = 16;
        ctx.shadowOffsetY = 8;
      }

      traceRoundedRect(ctx, x, y, w, h, radius);
      const bodyGrad = ctx.createLinearGradient(x, y, x, y + h);
      if (selected) {
        bodyGrad.addColorStop(0, "#1e2a3d");
        bodyGrad.addColorStop(1, "#131b28");
      } else {
        bodyGrad.addColorStop(0, "#161e2b");
        bodyGrad.addColorStop(1, "#101620");
      }
      ctx.fillStyle = bodyGrad;
      ctx.fill();
      ctx.restore();

      // Subtle inner sheen along top of card
      ctx.save();
      traceRoundedRect(ctx, x + 2, y + 2, w - 4, 52, radius - 2);
      const topSheen = ctx.createLinearGradient(x, y, x, y + 52);
      topSheen.addColorStop(0, selected ? "rgba(90, 224, 119, 0.12)" : "rgba(255, 255, 255, 0.04)");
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
      ctx.lineWidth = selected ? 2 : 1.5;
      ctx.strokeStyle = selected ? "rgba(46, 194, 79, 0.65)" : "rgba(51, 67, 92, 0.7)";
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
      ctx.fillStyle = selected ? XBOX_THEME.text : "#dce4f0";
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
      ctx.fillStyle = selected ? XBOX_THEME.textSecondary : XBOX_THEME.muted;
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

      // Bottom card footer strip (live Play CTA on focused card)
      if (!layout.compact && selected) {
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

      // Outer border stroke
      traceRoundedRect(ctx, x, y, w, h, radius);
      ctx.lineWidth = selected ? 3.5 : 2;
      ctx.strokeStyle = selected ? XBOX_THEME.green : XBOX_THEME.border;
      ctx.stroke();

      // Top green highlight bar on focused card
      if (selected) {
        const barGrad = ctx.createLinearGradient(x + 28, y, x + w - 28, y);
        barGrad.addColorStop(0, "rgba(90, 224, 119, 0)");
        barGrad.addColorStop(0.5, "rgba(90, 224, 119, 0.95)");
        barGrad.addColorStop(1, "rgba(90, 224, 119, 0)");
        ctx.fillStyle = barGrad;
        ctx.fillRect(x + 28, y - 0.5, w - 56, 3);
      }
    },
  });
}

export class LauncherScene extends Scene {
  private selectedIndex = 0;
  private readonly cards: CardVisual[] = [];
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

  constructor(
    private readonly games: readonly GameModule[],
    private readonly sharedInput: InputReader,
    private readonly previewImages: ReadonlyMap<string, ImageSource>,
    private readonly sounds: UiSoundPlayer,
    private readonly onBeforeLaunch?: () => void,
    private readonly onLaunchGame?: (game: GameModule, engine: Engine) => Promise<void> | void,
    private readonly getHostBuildInfo?: () => HostBuildInfo | null,
    webBuildInfo?: WebBuildInfo,
  ) {
    super();
    this.webBuildInfo = webBuildInfo ?? getWebBuildInfo();
    validateGameRegistry(games);
  }

  override onActivate(): void {
    this.launchToken += 1;
    this.isLaunching = false;
    for (const card of this.cards) {
      card.pointerClick.resetPointer();
    }
    this.lastGamepadConnected = null;
    this.updateSelectionVisuals();
  }

  override onDeactivate(): void {
    this.launchToken += 1;
    this.isLaunching = false;
    for (const card of this.cards) {
      card.pointerClick.resetPointer();
    }
  }

  override onInitialize(engine: Engine): void {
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

    // Adaptive card grid layout
    const columns = Math.min(GRID_COLUMNS, Math.max(1, this.games.length));
    const rows = Math.max(1, Math.ceil(this.games.length / columns));
    const availableHeight = height - GRID_BOTTOM_MARGIN - GRID_TOP_Y;
    const cardWidth = columns <= 2 ? 420 : 366;
    const cardGapX = columns <= 2 ? 48 : 32;
    const cardGapY = rows > 1 ? 22 : 40;
    const defaultCardHeight = columns <= 2 ? 368 : 344;
    const cardHeight =
      rows > 1
        ? Math.min(defaultCardHeight, Math.floor((availableHeight - (rows - 1) * cardGapY) / rows))
        : defaultCardHeight;

    const layout = computeCardLayout(cardWidth, cardHeight);
    const totalWidth = columns * cardWidth + (columns - 1) * cardGapX;
    const totalHeight = rows * cardHeight + (rows - 1) * cardGapY;
    const startX = (width - totalWidth) / 2 + cardWidth / 2;
    const startY = GRID_TOP_Y + (availableHeight - totalHeight) / 2 + cardHeight / 2;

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

    // Centered pagination / selection pill indicator below the cards
    if (this.games.length > 1) {
      const indicatorWidth = Math.max(120, this.games.length * 44);
      const indicatorHeight = 20;
      const indicatorGraphic = createCrispCanvas({
        width: indicatorWidth,
        height: indicatorHeight,
        cache: true,
        draw: (ctx: CanvasRenderingContext2D) => {
          const activeW = 34;
          const inactiveW = 9;
          const dotH = 8;
          const gap = 12;
          const total =
            activeW + (this.games.length - 1) * inactiveW + (this.games.length - 1) * gap;
          let cursorX = (indicatorWidth - total) / 2;
          const cy = (indicatorHeight - dotH) / 2;

          for (let i = 0; i < this.games.length; i += 1) {
            const isSelected = i === this.selectedIndex;
            const segW = isSelected ? activeW : inactiveW;
            traceRoundedRect(ctx, cursorX, cy, segW, dotH, dotH / 2);
            ctx.fillStyle = isSelected ? XBOX_THEME.green : "#2d3b52";
            ctx.fill();
            cursorX += segW + gap;
          }
        },
      });
      this.indicatorGraphic = indicatorGraphic;

      const indicatorActor = new Actor({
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
    const normalGraphic = createCardGraphic(game, layout, false);
    const selectedGraphic = createCardGraphic(game, layout, true);

    const card = new Actor({
      pos: vec(x, y),
      width: layout.width,
      height: layout.height,
      z: 1,
    });
    card.graphics.use(normalGraphic);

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
      onHover: () => {
        if (this.isLaunching) {
          return;
        }
        if (this.selectedIndex !== index) {
          this.selectedIndex = index;
          this.updateSelectionVisuals();
          this.sounds.playMove();
        }
      },
      onClick: () => {
        if (this.isLaunching) {
          return;
        }
        if (this.selectedIndex !== index) {
          this.selectedIndex = index;
          this.updateSelectionVisuals();
        }
        this.launchSelectedGame(engine);
      },
    });

    return { root: card, normalGraphic, selectedGraphic, pointerClick };
  }

  private updateSelectionVisuals(): void {
    for (let i = 0; i < this.cards.length; i += 1) {
      const card = this.cards[i];
      if (!card) {
        continue;
      }
      const isSelected = i === this.selectedIndex;
      card.root.graphics.use(isSelected ? card.selectedGraphic : card.normalGraphic);
      if (isSelected) {
        card.root.scale.setTo(1.035, 1.035);
      } else {
        card.root.scale.setTo(1, 1);
      }
      card.root.z = isSelected ? 3 : 1;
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
    this.isLaunching = true;
    const token = (this.launchToken += 1);
    this.onBeforeLaunch?.();
    this.sounds.playConfirm();
    try {
      const launchResult = this.onLaunchGame
        ? this.onLaunchGame(selected, engine)
        : engine.goToScene(selected.id);
      void Promise.resolve(launchResult)
        .catch(() => {})
        .finally(() => {
          if (this.launchToken === token) {
            this.isLaunching = false;
          }
        });
    } catch {
      if (this.launchToken === token) {
        this.isLaunching = false;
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
      this.selectedIndex = nextIndex;
      this.updateSelectionVisuals();
      this.sounds.playMove();
    }

    if (snapshot.justPressed.confirm) {
      this.launchSelectedGame(engine);
    }
  }
}
