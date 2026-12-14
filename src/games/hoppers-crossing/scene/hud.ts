import {
  Actor,
  BaseAlign,
  Color,
  Label,
  Rectangle,
  TextAlign,
  vec,
  type Canvas,
  type Scene,
} from "excalibur";
import { createUiButton, createUiLabel, type UiButtonHandle } from "../../../shared/ui.ts";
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
  PAUSE_CARD_H,
  PAUSE_CARD_W,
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
const COLOR_SUBTEXT = Color.fromHex("#cbd5e1");
const COLOR_BANNER_BG = Color.fromRGB(10, 16, 30, 0.92);
const COLOR_OVERLAY = Color.fromRGB(6, 10, 20, 0.85);
const COLOR_BTN_PRIMARY = Color.fromHex("#15803d");
const COLOR_BTN_PRIMARY_FOCUSED = Color.fromHex("#16a34a");
const COLOR_BTN_PRIMARY_STROKE = Color.fromHex("#4ade80");
const COLOR_BTN_SECONDARY = Color.fromHex("#334155");
const COLOR_BTN_SECONDARY_FOCUSED = Color.fromHex("#475569");
const COLOR_BTN_SECONDARY_STROKE = Color.fromHex("#94a3b8");

export interface HoppersHudCallbacks {
  readonly onResume: () => void;
  readonly onRestart: () => void;
  readonly onReturnToLauncher: () => void;
  readonly onHoverPauseButton?: (index: number) => void;
  readonly onHoverGameOverButton?: (index: number) => void;
}

export class HoppersHud {
  private readonly levelLabel: Label;
  private readonly scoreLabel: Label;
  private readonly livesGraphic: Canvas;

  private readonly timeValueLabel: Label;
  private readonly timeFillActor: Actor;
  private readonly timeFillRect: Rectangle;

  private readonly bannerBgActor: Actor;
  private readonly bannerBgRect: Rectangle;
  private readonly bannerLabel: Label;

  private readonly overlayBackdrop: Actor;
  private readonly pauseControlsCard: Actor;
  private readonly pauseTipsCard: Actor;
  private readonly pauseActors: Actor[] = [];
  private readonly pauseResumeBtn: UiButtonHandle;
  private readonly pauseLauncherBtn: UiButtonHandle;
  private pauseGuideBuilt = false;

  private readonly gameOverActors: Actor[] = [];
  private readonly gameOverScoreLabel: Label;
  private readonly gameOverBestLabel: Label;
  private readonly gameOverLevelLabel: Label;
  private readonly gameOverBonusLabel: Label;
  private readonly gameOverRetryBtn: UiButtonHandle;
  private readonly gameOverLauncherBtn: UiButtonHandle;

  private pauseFocusIndex = 0;
  private gameOverFocusIndex = 0;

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
  private lastPauseVisible: boolean | null = null;
  private lastGameOverVisible: boolean | null = null;

  constructor(
    scene: Scene,
    private readonly callbacks: HoppersHudCallbacks,
  ) {
    // --- Top-Left Minimal Level Badge ---
    const levelPill = new Actor({ pos: vec(84, TOP_HUD_Y), z: 50 });
    levelPill.graphics.use(createHudPillCanvas(132, 34));
    scene.add(levelPill);

    this.levelLabel = createUiLabel({
      text: "LEVEL 1",
      pos: vec(84, TOP_HUD_Y),
      size: 16,
      bold: true,
      color: Color.fromHex("#4ade80"),
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 51,
    });
    scene.add(this.levelLabel);

    // --- Top-Right Score Readout ---
    const scorePill = new Actor({ pos: vec(CROSSING_WIDTH - 118, TOP_HUD_Y), z: 50 });
    scorePill.graphics.use(createHudPillCanvas(200, 38));
    scene.add(scorePill);

    scene.add(
      createUiLabel({
        text: "SCORE",
        pos: vec(CROSSING_WIDTH - 202, TOP_HUD_Y),
        size: 13,
        bold: true,
        color: COLOR_MUTED,
        textAlign: TextAlign.Left,
        baseAlign: BaseAlign.Middle,
        z: 51,
      }),
    );

    this.scoreLabel = createUiLabel({
      text: "0",
      pos: vec(CROSSING_WIDTH - 34, TOP_HUD_Y),
      size: 24,
      bold: true,
      color: COLOR_SCORE,
      textAlign: TextAlign.Right,
      baseAlign: BaseAlign.Middle,
      z: 51,
    });
    scene.add(this.scoreLabel);

    // --- Bottom-Left Countdown Bar + Seconds ---
    const timePill = new Actor({ pos: vec(142, BOTTOM_HUD_Y), z: 50 });
    timePill.graphics.use(createHudPillCanvas(248, 34));
    scene.add(timePill);

    const timeBg = new Actor({
      pos: vec(TIME_BAR_LEFT_X + TIME_BAR_W / 2, BOTTOM_HUD_Y),
      z: 51,
    });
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
    });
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
    });
    scene.add(this.timeValueLabel);

    // --- Bottom-Right Frogs Remaining Icons ---
    this.livesGraphic = createLivesCanvas(() => this.renderedLives);
    const livesActor = new Actor({
      name: "hoppers-lives-hud",
      pos: vec(CROSSING_WIDTH - 18 - LIVES_CANVAS_W / 2, BOTTOM_HUD_Y),
      z: 51,
    });
    livesActor.graphics.use(this.livesGraphic);
    scene.add(livesActor);

    // --- Center Status Banner (sits cleanly over top highway border without blocking river/bays) ---
    this.bannerBgActor = new Actor({ pos: vec(CROSSING_WIDTH / 2, 414), z: 53 });
    this.bannerBgRect = new Rectangle({
      width: 400,
      height: 38,
      color: COLOR_BANNER_BG,
      strokeColor: Color.fromHex("#4ade80"),
      lineWidth: 2,
    });
    this.bannerBgActor.graphics.use(this.bannerBgRect);
    this.bannerLabel = createUiLabel({
      text: "",
      pos: vec(0, 0),
      size: 18,
      bold: true,
      color: Color.fromHex("#4ade80"),
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 1,
    });
    this.bannerBgActor.addChild(this.bannerLabel);
    scene.add(this.bannerBgActor);

    // --- Shared Dim Backdrop for Pause & Game Over ---
    this.overlayBackdrop = new Actor({
      pos: vec(CROSSING_WIDTH / 2, CROSSING_HEIGHT / 2),
      z: 60,
    });
    this.overlayBackdrop.graphics.use(
      new Rectangle({
        width: CROSSING_WIDTH,
        height: CROSSING_HEIGHT,
        color: COLOR_OVERLAY,
      }),
    );
    scene.add(this.overlayBackdrop);

    // --- Pause Overlay (Dual-panel Xbox Controls + How To Play; canvases built lazily on first Pause) ---
    const cardY = 304;
    this.pauseControlsCard = new Actor({
      name: "pause-controls-card",
      pos: vec(356, cardY),
      width: PAUSE_CARD_W,
      height: PAUSE_CARD_H,
      z: 62,
    });
    scene.add(this.pauseControlsCard);
    this.pauseActors.push(this.pauseControlsCard);

    this.pauseTipsCard = new Actor({
      name: "pause-tips-card",
      pos: vec(924, cardY),
      width: PAUSE_CARD_W,
      height: PAUSE_CARD_H,
      z: 62,
    });
    scene.add(this.pauseTipsCard);
    this.pauseActors.push(this.pauseTipsCard);

    this.pauseResumeBtn = createUiButton({
      text: "Resume",
      pos: vec(CROSSING_WIDTH / 2 - 140, 582),
      width: 240,
      height: 56,
      color: COLOR_BTN_PRIMARY,
      selectedColor: COLOR_BTN_PRIMARY_FOCUSED,
      strokeColor: COLOR_BTN_PRIMARY_STROKE,
      fontSize: 22,
      z: 63,
      isEnabled: () => this.lastPauseVisible === true,
      onHover: () => {
        if (this.callbacks.onHoverPauseButton) {
          this.callbacks.onHoverPauseButton(0);
        } else {
          this.setPauseFocus(0);
        }
      },
      onClick: () => {
        this.callbacks.onResume();
      },
    });
    scene.add(this.pauseResumeBtn.actor);

    this.pauseLauncherBtn = createUiButton({
      text: "Launcher",
      pos: vec(CROSSING_WIDTH / 2 + 140, 582),
      width: 240,
      height: 56,
      color: COLOR_BTN_SECONDARY,
      selectedColor: COLOR_BTN_SECONDARY_FOCUSED,
      strokeColor: COLOR_BTN_SECONDARY_STROKE,
      fontSize: 22,
      z: 63,
      isEnabled: () => this.lastPauseVisible === true,
      onHover: () => {
        if (this.callbacks.onHoverPauseButton) {
          this.callbacks.onHoverPauseButton(1);
        } else {
          this.setPauseFocus(1);
        }
      },
      onClick: () => {
        this.callbacks.onReturnToLauncher();
      },
    });
    scene.add(this.pauseLauncherBtn.actor);

    // --- Game Over Overlay ---
    const gameOverTitle = createUiLabel({
      text: "SQUISHED!",
      pos: vec(CROSSING_WIDTH / 2, 178),
      size: 56,
      bold: true,
      color: Color.fromHex("#f87171"),
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 62,
    });
    scene.add(gameOverTitle);
    this.gameOverActors.push(gameOverTitle);

    const statsCard = new Actor({ pos: vec(CROSSING_WIDTH / 2, 344), z: 62 });
    statsCard.graphics.use(
      new Rectangle({
        width: 560,
        height: 196,
        color: Color.fromRGB(15, 23, 42, 0.95),
        strokeColor: Color.fromHex("#475569"),
        lineWidth: 2,
      }),
    );
    scene.add(statsCard);
    this.gameOverActors.push(statsCard);

    this.gameOverScoreLabel = createUiLabel({
      text: "",
      pos: vec(CROSSING_WIDTH / 2, 286),
      size: 28,
      bold: true,
      color: COLOR_SCORE,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 63,
    });
    scene.add(this.gameOverScoreLabel);
    this.gameOverActors.push(this.gameOverScoreLabel);

    this.gameOverBestLabel = createUiLabel({
      text: "",
      pos: vec(CROSSING_WIDTH / 2, 326),
      size: 20,
      bold: true,
      color: COLOR_SUBTEXT,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 63,
    });
    scene.add(this.gameOverBestLabel);
    this.gameOverActors.push(this.gameOverBestLabel);

    this.gameOverLevelLabel = createUiLabel({
      text: "",
      pos: vec(CROSSING_WIDTH / 2, 366),
      size: 20,
      bold: true,
      color: Color.fromHex("#4ade80"),
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 63,
    });
    scene.add(this.gameOverLevelLabel);
    this.gameOverActors.push(this.gameOverLevelLabel);

    this.gameOverBonusLabel = createUiLabel({
      text: "",
      pos: vec(CROSSING_WIDTH / 2, 404),
      size: 19,
      bold: true,
      color: Color.White,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 63,
    });
    scene.add(this.gameOverBonusLabel);
    this.gameOverActors.push(this.gameOverBonusLabel);

    this.gameOverRetryBtn = createUiButton({
      text: "Retry",
      pos: vec(CROSSING_WIDTH / 2 - 140, 520),
      width: 240,
      height: 56,
      color: COLOR_BTN_PRIMARY,
      selectedColor: COLOR_BTN_PRIMARY_FOCUSED,
      strokeColor: COLOR_BTN_PRIMARY_STROKE,
      fontSize: 22,
      z: 63,
      isEnabled: () => this.lastGameOverVisible === true,
      onHover: () => {
        if (this.callbacks.onHoverGameOverButton) {
          this.callbacks.onHoverGameOverButton(0);
        } else {
          this.setGameOverFocus(0);
        }
      },
      onClick: () => {
        this.callbacks.onRestart();
      },
    });
    scene.add(this.gameOverRetryBtn.actor);

    this.gameOverLauncherBtn = createUiButton({
      text: "Launcher",
      pos: vec(CROSSING_WIDTH / 2 + 140, 520),
      width: 240,
      height: 56,
      color: COLOR_BTN_SECONDARY,
      selectedColor: COLOR_BTN_SECONDARY_FOCUSED,
      strokeColor: COLOR_BTN_SECONDARY_STROKE,
      fontSize: 22,
      z: 63,
      isEnabled: () => this.lastGameOverVisible === true,
      onHover: () => {
        if (this.callbacks.onHoverGameOverButton) {
          this.callbacks.onHoverGameOverButton(1);
        } else {
          this.setGameOverFocus(1);
        }
      },
      onClick: () => {
        this.callbacks.onReturnToLauncher();
      },
    });
    scene.add(this.gameOverLauncherBtn.actor);

    this.setPauseFocus(0);
    this.setGameOverFocus(0);
    this.setOverlaysVisible(false, false);
  }

  getPauseFocusIndex(): number {
    return this.pauseFocusIndex;
  }

  getGameOverFocusIndex(): number {
    return this.gameOverFocusIndex;
  }

  setPauseFocus(index: number): void {
    this.pauseFocusIndex = index === 1 ? 1 : 0;
    this.pauseResumeBtn.setFocused(this.pauseFocusIndex === 0);
    this.pauseLauncherBtn.setFocused(this.pauseFocusIndex === 1);
  }

  setGameOverFocus(index: number): void {
    this.gameOverFocusIndex = index === 1 ? 1 : 0;
    this.gameOverRetryBtn.setFocused(this.gameOverFocusIndex === 0);
    this.gameOverLauncherBtn.setFocused(this.gameOverFocusIndex === 1);
  }

  resetPointers(): void {
    this.pauseResumeBtn.resetPointer();
    this.pauseLauncherBtn.resetPointer();
    this.gameOverRetryBtn.resetPointer();
    this.gameOverLauncherBtn.resetPointer();
  }

  releasePauseCards(): void {
    this.pauseControlsCard.graphics.remove("default");
    this.pauseTipsCard.graphics.remove("default");
    this.pauseGuideBuilt = false;
  }

  sync(state: HoppersMatchState): void {
    // Level
    if (state.level !== this.lastLevel) {
      this.lastLevel = state.level;
      const theme = getBiomeTheme(state.level);
      this.levelLabel.text = `LEVEL ${String(state.level)}`;
      this.levelLabel.font.color = Color.fromHex(theme.accentHex);
    }

    // Score
    const score = Math.floor(state.score);
    if (score !== this.lastScore) {
      this.lastScore = score;
      this.scoreLabel.text = score.toLocaleString("en-US");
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
        const c = Color.fromHex(state.bannerColorHex);
        this.bannerBgRect.strokeColor = c;
        this.bannerLabel.font.color = c;
      }
    }

    // Overlays
    const showPause = state.isPaused && !state.isGameOver;
    const showGameOver = state.isGameOver;
    if (showPause !== this.lastPauseVisible || showGameOver !== this.lastGameOverVisible) {
      if (showGameOver) {
        const best = Math.floor(state.bestScore);
        this.gameOverScoreLabel.text = `SCORE  ${score.toLocaleString("en-US")}`;
        this.gameOverBestLabel.text = `BEST  ${best.toLocaleString("en-US")}`;
        const theme = getBiomeTheme(state.level);
        this.gameOverLevelLabel.text = `LEVEL ${String(state.level)} · ${theme.name}`;
        this.gameOverBonusLabel.text = `BAYS ${String(state.totalBaysFilled)}  ·  FLIES ${String(state.fliesCollected)}  ·  ESCORTS ${String(state.ladyFrogsEscorted)}`;
      }
      this.setOverlaysVisible(showPause, showGameOver);
    }
  }

  private setOverlaysVisible(showPause: boolean, showGameOver: boolean): void {
    if (showPause && !this.pauseGuideBuilt) {
      this.pauseGuideBuilt = true;
      this.pauseControlsCard.graphics.use(createPauseControlsCanvas());
      this.pauseTipsCard.graphics.use(createPauseTipsCanvas());
    }
    this.lastPauseVisible = showPause;
    this.lastGameOverVisible = showGameOver;
    this.overlayBackdrop.graphics.isVisible = showPause || showGameOver;

    for (const actor of this.pauseActors) {
      actor.graphics.isVisible = showPause;
    }
    this.pauseResumeBtn.setVisible(showPause);
    this.pauseLauncherBtn.setVisible(showPause);

    for (const actor of this.gameOverActors) {
      actor.graphics.isVisible = showGameOver;
    }
    this.gameOverRetryBtn.setVisible(showGameOver);
    this.gameOverLauncherBtn.setVisible(showGameOver);
  }
}
