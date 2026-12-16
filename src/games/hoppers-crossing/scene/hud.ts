import {
  Actor,
  BaseAlign,
  Color,
  CoordPlane,
  Label,
  Rectangle,
  TextAlign,
  vec,
  type Canvas,
  type Scene,
} from "excalibur";
import { PauseGameOverOverlay } from "../../../shared/pauseOverlay.ts";
import { optimizeStaticActor } from "../../../shared/poolable.ts";
import { SCORE_FORMATTER, createUiLabel, getCachedColor } from "../../../shared/ui.ts";
import {
  CRITICAL_TIME_THRESHOLD_SEC,
  CROSSING_HEIGHT,
  CROSSING_WIDTH,
  LOW_TIME_THRESHOLD_SEC,
  getBiomeTheme,
} from "../config.ts";
import type { HoppersMatchState } from "../state/matchState.ts";
import {
  LIVES_CANVAS_W,
  createHudPillCanvas,
  createLivesCanvas,
  createPauseControlsCanvas,
  createPauseTipsCanvas,
} from "./hudArt.ts";

const TOP_HUD_Y = 30;
const BOTTOM_HUD_Y = 691;
const TIME_BAR_W = 168;
const TIME_BAR_H = 14;
const TIME_BAR_LEFT_X = 32;

const COLOR_BAR_BG = Color.fromHex("#1e293b");
const COLOR_TIME_HIGH = Color.fromHex("#22c55e");
const COLOR_TIME_MID = Color.fromHex("#f59e0b");
const COLOR_TIME_LOW = Color.fromHex("#ef4444");
const COLOR_SCORE = Color.fromHex("#fde047");
const COLOR_MUTED = Color.fromHex("#94a3b8");
const COLOR_BANNER_BG = Color.fromRGB(10, 16, 30, 0.92);
const COLOR_LEVEL_LINE3 = Color.fromHex("#4ade80");

export interface HoppersHudCallbacks {
  readonly onResume: () => void;
  readonly onRestart: () => void;
  readonly onReturnToLauncher: () => void;
  readonly onHoverPauseButton?: (index: number) => void;
  readonly onHoverGameOverButton?: (index: number) => void;
}

export class HoppersHud {
  readonly overlay: PauseGameOverOverlay;

  private readonly levelLabel: Label;
  private readonly scoreLabel: Label;
  private readonly livesGraphic: Canvas;

  private readonly timeValueLabel: Label;
  private readonly timeFillActor: Actor;
  private readonly timeFillRect: Rectangle;

  private readonly bannerBgActor: Actor;
  private readonly bannerBgRect: Rectangle;
  private readonly bannerLabel: Label;

  // Cached render state for zero-churn updates
  private renderedLives = 3;
  private lastScore = -1;
  private lastLevel = -1;
  private lastLives = -1;
  private lastTimeSecCeil = -1;
  private lastTimeBarW = -1;
  private lastTimeColorTier = -1;
  private lastBannerText = "";
  private lastBannerColorHex = "";
  private lastBannerVisible: boolean | null = null;
  private lastOverlayPauseVisible = false;
  private lastOverlayGameOverVisible = false;

  constructor(scene: Scene, callbacks: HoppersHudCallbacks) {
    // --- Top-Left Minimal Level Badge ---
    const levelPill = new Actor({
      pos: vec(84, TOP_HUD_Y),
      z: 50,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(levelPill, { screenSpace: true });
    levelPill.graphics.use(createHudPillCanvas(132, 34));
    scene.add(levelPill);

    this.levelLabel = createUiLabel({
      text: "LEVEL 1",
      pos: vec(84, TOP_HUD_Y),
      size: 16,
      bold: true,
      color: getCachedColor("#4ade80"),
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 51,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.levelLabel, { screenSpace: true });
    scene.add(this.levelLabel);

    // --- Top-Right Score Readout ---
    const scorePill = new Actor({
      pos: vec(CROSSING_WIDTH - 118, TOP_HUD_Y),
      z: 50,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(scorePill, { screenSpace: true });
    scorePill.graphics.use(createHudPillCanvas(200, 38));
    scene.add(scorePill);

    const scoreTitleLabel = createUiLabel({
      text: "SCORE",
      pos: vec(CROSSING_WIDTH - 202, TOP_HUD_Y),
      size: 13,
      bold: true,
      color: COLOR_MUTED,
      textAlign: TextAlign.Left,
      baseAlign: BaseAlign.Middle,
      z: 51,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(scoreTitleLabel, { screenSpace: true });
    scene.add(scoreTitleLabel);

    this.scoreLabel = createUiLabel({
      text: "0",
      pos: vec(CROSSING_WIDTH - 34, TOP_HUD_Y),
      size: 24,
      bold: true,
      color: COLOR_SCORE,
      textAlign: TextAlign.Right,
      baseAlign: BaseAlign.Middle,
      z: 51,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.scoreLabel, { screenSpace: true });
    scene.add(this.scoreLabel);

    // --- Bottom-Left Countdown Bar + Seconds ---
    const timePill = new Actor({
      pos: vec(142, BOTTOM_HUD_Y),
      z: 50,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(timePill, { screenSpace: true });
    timePill.graphics.use(createHudPillCanvas(248, 34));
    scene.add(timePill);

    const timeBg = new Actor({
      pos: vec(TIME_BAR_LEFT_X + TIME_BAR_W / 2, BOTTOM_HUD_Y),
      z: 51,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(timeBg, { screenSpace: true });
    timeBg.graphics.use(
      new Rectangle({ width: TIME_BAR_W, height: TIME_BAR_H, color: COLOR_BAR_BG }),
    );
    scene.add(timeBg);

    this.timeFillRect = new Rectangle({
      width: TIME_BAR_W,
      height: TIME_BAR_H,
      color: COLOR_TIME_HIGH,
    });
    this.timeFillActor = new Actor({
      name: "hoppers-time-fill",
      pos: vec(TIME_BAR_LEFT_X, BOTTOM_HUD_Y),
      anchor: vec(0, 0.5),
      z: 52,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.timeFillActor, { screenSpace: true });
    this.timeFillActor.graphics.use(this.timeFillRect);
    scene.add(this.timeFillActor);

    this.timeValueLabel = createUiLabel({
      text: "30s",
      pos: vec(TIME_BAR_LEFT_X + TIME_BAR_W + 12, BOTTOM_HUD_Y),
      size: 18,
      bold: true,
      color: COLOR_TIME_HIGH,
      textAlign: TextAlign.Left,
      baseAlign: BaseAlign.Middle,
      z: 52,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.timeValueLabel, { screenSpace: true });
    scene.add(this.timeValueLabel);

    // --- Bottom-Right Frogs Remaining Icons ---
    this.livesGraphic = createLivesCanvas(() => this.renderedLives);
    const livesActor = new Actor({
      name: "hoppers-lives-hud",
      pos: vec(CROSSING_WIDTH - 18 - LIVES_CANVAS_W / 2, BOTTOM_HUD_Y),
      z: 51,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(livesActor, { screenSpace: true });
    livesActor.graphics.use(this.livesGraphic);
    scene.add(livesActor);

    // --- Center Status Banner (sits cleanly over top highway border without blocking river/bays) ---
    this.bannerBgActor = new Actor({
      pos: vec(CROSSING_WIDTH / 2, 414),
      z: 53,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bannerBgActor, { screenSpace: true });
    this.bannerBgRect = new Rectangle({
      width: 400,
      height: 38,
      color: COLOR_BANNER_BG,
      strokeColor: getCachedColor("#4ade80"),
      lineWidth: 2,
    });
    this.bannerBgActor.graphics.use(this.bannerBgRect);
    this.bannerLabel = createUiLabel({
      text: "",
      pos: vec(0, 0),
      size: 18,
      bold: true,
      color: getCachedColor("#4ade80"),
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 1,
    });
    optimizeStaticActor(this.bannerLabel);
    this.bannerBgActor.addChild(this.bannerLabel);
    scene.add(this.bannerBgActor);

    // --- Shared Pause & Game Over Overlay ---
    this.overlay = new PauseGameOverOverlay({
      scene,
      width: CROSSING_WIDTH,
      height: CROSSING_HEIGHT,
      gameOverTitle: "SQUISHED!",
      line3Color: COLOR_LEVEL_LINE3,
      createControlsCard: createPauseControlsCanvas,
      createTipsCard: createPauseTipsCanvas,
      callbacks,
    });
  }

  getPauseFocusIndex(): number {
    return this.overlay.getPauseFocusIndex();
  }

  getGameOverFocusIndex(): number {
    return this.overlay.getGameOverFocusIndex();
  }

  setPauseFocus(index: number): void {
    this.overlay.setPauseFocus(index);
  }

  setGameOverFocus(index: number): void {
    this.overlay.setGameOverFocus(index);
  }

  resetPointers(): void {
    this.overlay.resetPointers();
  }

  releasePauseCards(): void {
    this.overlay.releasePauseCards();
  }

  dispose(): void {
    this.overlay.dispose();
  }

  sync(state: HoppersMatchState): void {
    // Level
    if (state.level !== this.lastLevel) {
      this.lastLevel = state.level;
      const theme = getBiomeTheme(state.level);
      this.levelLabel.text = `LEVEL ${String(state.level)}`;
      this.levelLabel.font.color = getCachedColor(theme.accentHex);
    }

    // Score
    const score = Math.floor(state.score);
    if (score !== this.lastScore) {
      this.lastScore = score;
      this.scoreLabel.text = SCORE_FORMATTER.format(score);
    }

    // Lives
    if (state.lives !== this.lastLives) {
      this.lastLives = state.lives;
      this.renderedLives = state.lives;
      this.livesGraphic.flagDirty();
    }

    // Countdown Timer
    const secCeil = Math.max(0, Math.ceil(state.timeRemainingSec));
    const ratio =
      state.roundTimeLimitSec > 0
        ? Math.max(0, Math.min(1, state.timeRemainingSec / state.roundTimeLimitSec))
        : 0;
    const barW = Math.round(TIME_BAR_W * ratio);
    const colorTier =
      state.timeRemainingSec <= CRITICAL_TIME_THRESHOLD_SEC
        ? 0
        : state.timeRemainingSec <= LOW_TIME_THRESHOLD_SEC
          ? 1
          : 2;

    if (secCeil !== this.lastTimeSecCeil) {
      this.lastTimeSecCeil = secCeil;
      this.timeValueLabel.text = `${String(secCeil)}s`;
    }
    if (barW !== this.lastTimeBarW) {
      this.lastTimeBarW = barW;
      if (barW <= 0) {
        this.timeFillActor.graphics.isVisible = false;
      } else {
        this.timeFillActor.graphics.isVisible = true;
        this.timeFillActor.scale.setTo(barW / TIME_BAR_W, 1);
      }
    }
    if (colorTier !== this.lastTimeColorTier) {
      this.lastTimeColorTier = colorTier;
      const color =
        colorTier === 0 ? COLOR_TIME_LOW : colorTier === 1 ? COLOR_TIME_MID : COLOR_TIME_HIGH;
      this.timeFillRect.color = color;
      this.timeValueLabel.font.color = color;
    }

    // Status Banner
    const showBanner = state.bannerTimerSec > 0 && state.bannerText.length > 0;
    if (showBanner !== this.lastBannerVisible) {
      this.lastBannerVisible = showBanner;
      this.bannerBgActor.graphics.isVisible = showBanner;
      this.bannerLabel.graphics.isVisible = showBanner;
    }
    if (showBanner) {
      if (state.bannerText !== this.lastBannerText) {
        this.lastBannerText = state.bannerText;
        this.bannerLabel.text = state.bannerText;
      }
      if (state.bannerColorHex !== this.lastBannerColorHex) {
        this.lastBannerColorHex = state.bannerColorHex;
        const c = getCachedColor(state.bannerColorHex);
        this.bannerBgRect.strokeColor = c;
        this.bannerLabel.font.color = c;
      }
    }

    // Overlays
    const showPause = state.isPaused && !state.isGameOver;
    const showGameOver = state.isGameOver;
    if (
      showPause !== this.lastOverlayPauseVisible ||
      showGameOver !== this.lastOverlayGameOverVisible
    ) {
      this.lastOverlayPauseVisible = showPause;
      this.lastOverlayGameOverVisible = showGameOver;
      if (showGameOver) {
        const best = Math.floor(state.bestScore);
        const theme = getBiomeTheme(state.level);
        this.overlay.sync({
          showPause: false,
          showGameOver: true,
          scoreText: `SCORE  ${SCORE_FORMATTER.format(score)}`,
          bestText: `BEST  ${SCORE_FORMATTER.format(best)}`,
          line3Text: `LEVEL ${String(state.level)} · ${theme.name}`,
          line4Text: `BAYS ${String(state.totalBaysFilled)}  ·  FLIES ${String(state.fliesCollected)}  ·  ESCORTS ${String(state.ladyFrogsEscorted)}`,
        });
      } else {
        this.overlay.sync({
          showPause,
          showGameOver: false,
        });
      }
    }
  }
}
