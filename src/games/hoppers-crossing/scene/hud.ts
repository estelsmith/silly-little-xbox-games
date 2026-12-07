import {
  Actor,
  BaseAlign,
  Canvas,
  CollisionType,
  Color,
  Label,
  Rectangle,
  TextAlign,
  vec,
  type Scene,
} from "excalibur";
import { createUiButton, createUiLabel, type UiButtonHandle } from "../../../shared/ui.ts";
import {
  CRITICAL_TIME_THRESHOLD_SEC,
  CROSSING_HEIGHT,
  CROSSING_WIDTH,
  HOME_BAY_COUNT,
  LOW_TIME_THRESHOLD_SEC,
  getBiomeTheme,
} from "../config.ts";
import type { HoppersMatchState } from "../state/matchState.ts";
import {
  HUD_SIDE_PANEL_W,
  PAUSE_CARD_H,
  PAUSE_CARD_W,
  createHomeBaysCanvas,
  createLivesCanvas,
  createPauseControlsCanvas,
  createPauseTipsCanvas,
  createQuickControlsCanvas,
  createScoringGuideCanvas,
} from "./hudArt.ts";

const LEFT_PANEL_X = 132;
const RIGHT_PANEL_X = CROSSING_WIDTH - 132;

const TIME_BAR_W = 196;
const TIME_BAR_H = 22;

const COLOR_PANEL_BG = Color.fromRGB(13, 21, 38, 0.94);
const COLOR_PANEL_BORDER = Color.fromHex("#334155");
const COLOR_BAR_BG = Color.fromHex("#1e293b");
const COLOR_TIME_HIGH = Color.fromHex("#22c55e");
const COLOR_TIME_MID = Color.fromHex("#f59e0b");
const COLOR_TIME_LOW = Color.fromHex("#ef4444");
const COLOR_SCORE = Color.fromHex("#fde047");
const COLOR_MUTED = Color.fromHex("#94a3b8");
const COLOR_SUBTEXT = Color.fromHex("#cbd5e1");
const COLOR_ESCORT_ACTIVE = Color.fromHex("#f472b6");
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
  private readonly biomeLabel: Label;
  private readonly scoreLabel: Label;
  private readonly bestScoreLabel: Label;
  private readonly baysCountLabel: Label;
  private readonly livesGraphic: Canvas;
  private readonly baysGraphic: Canvas;
  private readonly escortLabel: Label;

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
  private pauseGuideBuilt = false;
  private readonly pauseResumeBtn: UiButtonHandle;
  private readonly pauseLauncherBtn: UiButtonHandle;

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
  private renderedBaysFilled = 0;
  private lastScore = -1;
  private lastBestScore = -1;
  private lastLevel = -1;
  private lastLives = -1;
  private lastBaysFilled = -1;
  private lastCarryingLady: boolean | null = null;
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
    // --- Left Sidebar: Title / Level Card ---
    this.addPanel(scene, LEFT_PANEL_X, 92, HUD_SIDE_PANEL_W, 136);
    scene.add(
      createUiLabel({
        text: "HOPPER'S",
        pos: vec(LEFT_PANEL_X, 46),
        size: 23,
        bold: true,
        color: Color.fromHex("#4ade80"),
        textAlign: TextAlign.Center,
        baseAlign: BaseAlign.Middle,
        z: 51,
      }),
    );
    scene.add(
      createUiLabel({
        text: "CROSSING",
        pos: vec(LEFT_PANEL_X, 72),
        size: 21,
        bold: true,
        color: Color.White,
        textAlign: TextAlign.Center,
        baseAlign: BaseAlign.Middle,
        z: 51,
      }),
    );
    this.levelLabel = createUiLabel({
      text: "LEVEL 1",
      pos: vec(LEFT_PANEL_X, 110),
      size: 16,
      bold: true,
      color: COLOR_SCORE,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 51,
    });
    scene.add(this.levelLabel);

    this.biomeLabel = createUiLabel({
      text: "SUNLIT MARSH",
      pos: vec(LEFT_PANEL_X, 134),
      size: 13,
      bold: true,
      color: Color.fromHex("#4ade80"),
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 51,
    });
    scene.add(this.biomeLabel);

    // --- Left Sidebar: Score & Best Card ---
    this.addPanel(scene, LEFT_PANEL_X, 266, HUD_SIDE_PANEL_W, 172);
    scene.add(
      createUiLabel({
        text: "SCORE",
        pos: vec(LEFT_PANEL_X, 200),
        size: 13,
        bold: true,
        color: COLOR_MUTED,
        textAlign: TextAlign.Center,
        baseAlign: BaseAlign.Middle,
        z: 51,
      }),
    );
    this.scoreLabel = createUiLabel({
      text: "0",
      pos: vec(LEFT_PANEL_X, 232),
      size: 32,
      bold: true,
      color: COLOR_SCORE,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 51,
    });
    scene.add(this.scoreLabel);

    this.bestScoreLabel = createUiLabel({
      text: "BEST  0",
      pos: vec(LEFT_PANEL_X, 268),
      size: 14,
      bold: true,
      color: COLOR_SUBTEXT,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 51,
    });
    scene.add(this.bestScoreLabel);

    this.baysCountLabel = createUiLabel({
      text: "HOME BAYS  0 / 5",
      pos: vec(LEFT_PANEL_X, 302),
      size: 13,
      bold: true,
      color: COLOR_MUTED,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 51,
    });
    scene.add(this.baysCountLabel);

    this.baysGraphic = createHomeBaysCanvas(() => this.renderedBaysFilled);
    const baysActor = new Actor({
      pos: vec(LEFT_PANEL_X, 328),
      z: 51,
      collisionType: CollisionType.PreventCollision,
    });
    baysActor.graphics.use(this.baysGraphic);
    scene.add(baysActor);

    // --- Left Sidebar: Lives & Escort Status Card ---
    this.addPanel(scene, LEFT_PANEL_X, 518, HUD_SIDE_PANEL_W, 290);
    scene.add(
      createUiLabel({
        text: "FROGS REMAINING",
        pos: vec(LEFT_PANEL_X, 412),
        size: 13,
        bold: true,
        color: COLOR_MUTED,
        textAlign: TextAlign.Center,
        baseAlign: BaseAlign.Middle,
        z: 51,
      }),
    );

    this.livesGraphic = createLivesCanvas(() => this.renderedLives);
    const livesActor = new Actor({
      pos: vec(LEFT_PANEL_X, 456),
      z: 51,
      collisionType: CollisionType.PreventCollision,
    });
    livesActor.graphics.use(this.livesGraphic);
    scene.add(livesActor);

    scene.add(
      createUiLabel({
        text: "BONUS STATUS",
        pos: vec(LEFT_PANEL_X, 524),
        size: 13,
        bold: true,
        color: COLOR_MUTED,
        textAlign: TextAlign.Center,
        baseAlign: BaseAlign.Middle,
        z: 51,
      }),
    );

    this.escortLabel = createUiLabel({
      text: "SOLO HOPPER",
      pos: vec(LEFT_PANEL_X, 558),
      size: 15,
      bold: true,
      color: COLOR_SUBTEXT,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 51,
    });
    scene.add(this.escortLabel);

    scene.add(
      createUiLabel({
        text: "1UP at 10,000 pts",
        pos: vec(LEFT_PANEL_X, 608),
        size: 13,
        color: COLOR_MUTED,
        textAlign: TextAlign.Center,
        baseAlign: BaseAlign.Middle,
        z: 51,
      }),
    );

    // --- Right Sidebar: Countdown Timer Card ---
    this.addPanel(scene, RIGHT_PANEL_X, 108, HUD_SIDE_PANEL_W, 168);
    scene.add(
      createUiLabel({
        text: "COUNTDOWN TIME",
        pos: vec(RIGHT_PANEL_X, 48),
        size: 13,
        bold: true,
        color: COLOR_MUTED,
        textAlign: TextAlign.Center,
        baseAlign: BaseAlign.Middle,
        z: 51,
      }),
    );
    this.timeValueLabel = createUiLabel({
      text: "30s",
      pos: vec(RIGHT_PANEL_X, 92),
      size: 38,
      bold: true,
      color: COLOR_TIME_HIGH,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 51,
    });
    scene.add(this.timeValueLabel);

    const timeBg = new Actor({
      pos: vec(RIGHT_PANEL_X, 146),
      z: 51,
      collisionType: CollisionType.PreventCollision,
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
      pos: vec(RIGHT_PANEL_X - TIME_BAR_W / 2, 146),
      anchor: vec(0, 0.5),
      z: 52,
      collisionType: CollisionType.PreventCollision,
    });
    this.timeFillActor.graphics.use(this.timeFillRect);
    scene.add(this.timeFillActor);

    // --- Right Sidebar: Classic Scoring Guide Card ---
    const scoringCard = new Actor({
      pos: vec(RIGHT_PANEL_X, 344),
      z: 50,
      collisionType: CollisionType.PreventCollision,
    });
    scoringCard.graphics.use(createScoringGuideCanvas());
    scene.add(scoringCard);

    // --- Right Sidebar: Compact Controls Hint Card ---
    const quickControlsCard = new Actor({
      pos: vec(RIGHT_PANEL_X, 580),
      z: 50,
      collisionType: CollisionType.PreventCollision,
    });
    quickControlsCard.graphics.use(createQuickControlsCanvas());
    scene.add(quickControlsCard);

    // --- Center Status Banner (sits cleanly over the top highway border without blocking river/bays) ---
    this.bannerBgActor = new Actor({
      pos: vec(CROSSING_WIDTH / 2, 414),
      z: 53,
      collisionType: CollisionType.PreventCollision,
    });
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
      collisionType: CollisionType.PreventCollision,
    });
    this.overlayBackdrop.graphics.use(
      new Rectangle({
        width: CROSSING_WIDTH,
        height: CROSSING_HEIGHT,
        color: COLOR_OVERLAY,
      }),
    );
    scene.add(this.overlayBackdrop);

    // --- Pause Overlay (Dual-panel Xbox + How To Play, canvases rasterized lazily on first pause) ---
    const cardY = 304;
    this.pauseControlsCard = new Actor({
      name: "pause-controls-card",
      pos: vec(356, cardY),
      width: PAUSE_CARD_W,
      height: PAUSE_CARD_H,
      z: 62,
      collisionType: CollisionType.PreventCollision,
    });
    scene.add(this.pauseControlsCard);
    this.pauseActors.push(this.pauseControlsCard);

    this.pauseTipsCard = new Actor({
      name: "pause-tips-card",
      pos: vec(924, cardY),
      width: PAUSE_CARD_W,
      height: PAUSE_CARD_H,
      z: 62,
      collisionType: CollisionType.PreventCollision,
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

    const statsCard = new Actor({
      pos: vec(CROSSING_WIDTH / 2, 344),
      z: 62,
      collisionType: CollisionType.PreventCollision,
    });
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

  sync(state: HoppersMatchState): void {
    // Level & Biome
    if (state.level !== this.lastLevel) {
      this.lastLevel = state.level;
      const theme = getBiomeTheme(state.level);
      this.levelLabel.text = `LEVEL ${String(state.level)}`;
      this.biomeLabel.text = theme.name;
      this.biomeLabel.font.color = Color.fromHex(theme.accentHex);
    }

    // Score & Best
    const score = Math.floor(state.score);
    if (score !== this.lastScore) {
      this.lastScore = score;
      this.scoreLabel.text = score.toLocaleString("en-US");
    }
    const best = Math.floor(state.bestScore);
    if (best !== this.lastBestScore) {
      this.lastBestScore = best;
      this.bestScoreLabel.text = `BEST  ${best.toLocaleString("en-US")}`;
    }

    // Home Bays
    if (state.baysFilledThisLevel !== this.lastBaysFilled) {
      this.lastBaysFilled = state.baysFilledThisLevel;
      this.renderedBaysFilled = state.baysFilledThisLevel;
      this.baysCountLabel.text = `HOME BAYS  ${String(state.baysFilledThisLevel)} / ${String(HOME_BAY_COUNT)}`;
      this.baysGraphic.flagDirty();
    }

    // Lives
    if (state.lives !== this.lastLives) {
      this.lastLives = state.lives;
      this.renderedLives = state.lives;
      this.livesGraphic.flagDirty();
    }

    // Lady Frog Escort Status
    if (state.carryingLadyFrog !== this.lastCarryingLady) {
      this.lastCarryingLady = state.carryingLadyFrog;
      if (state.carryingLadyFrog) {
        this.escortLabel.text = "ESCORTING LADY FROG!";
        this.escortLabel.font.color = COLOR_ESCORT_ACTIVE;
      } else {
        this.escortLabel.text = "SOLO HOPPER";
        this.escortLabel.font.color = COLOR_SUBTEXT;
      }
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
      if (barW > 0) {
        this.timeFillActor.graphics.isVisible = true;
        this.timeFillRect.width = barW;
      } else {
        this.timeFillActor.graphics.isVisible = false;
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
        this.gameOverScoreLabel.text = `SCORE  ${score.toLocaleString("en-US")}`;
        this.gameOverBestLabel.text = `BEST  ${best.toLocaleString("en-US")}`;
        const theme = getBiomeTheme(state.level);
        this.gameOverLevelLabel.text = `LEVEL ${String(state.level)} · ${theme.name}`;
        this.gameOverBonusLabel.text = `BAYS ${String(state.totalBaysFilled)}  ·  FLIES ${String(state.fliesCollected)}  ·  ESCORTS ${String(state.ladyFrogsEscorted)}`;
      }
      this.setOverlaysVisible(showPause, showGameOver);
    }
  }

  private addPanel(scene: Scene, x: number, y: number, width: number, height: number): void {
    const panel = new Actor({
      pos: vec(x, y),
      z: 50,
      collisionType: CollisionType.PreventCollision,
    });
    panel.graphics.use(
      new Rectangle({
        width,
        height,
        color: COLOR_PANEL_BG,
        strokeColor: COLOR_PANEL_BORDER,
        lineWidth: 2,
      }),
    );
    scene.add(panel);
  }

  private ensurePauseGuideBuilt(): void {
    if (this.pauseGuideBuilt) {
      return;
    }
    this.pauseGuideBuilt = true;
    this.pauseControlsCard.graphics.use(createPauseControlsCanvas());
    this.pauseTipsCard.graphics.use(createPauseTipsCanvas());
  }

  private setOverlaysVisible(showPause: boolean, showGameOver: boolean): void {
    if (showPause) {
      this.ensurePauseGuideBuilt();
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
