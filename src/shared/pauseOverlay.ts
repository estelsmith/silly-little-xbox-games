import {
  Actor,
  Color,
  CoordPlane,
  Label,
  Rectangle,
  TextAlign,
  BaseAlign,
  vec,
  type Canvas,
  type Scene,
} from "excalibur";
import type { InputReader } from "./input.ts";
import { PAUSE_GUIDE_CARD_HEIGHT, PAUSE_GUIDE_CARD_WIDTH } from "./pauseGuide.ts";
import { optimizeStaticActor } from "./poolable.ts";
import type { UiSoundEffects } from "./types.ts";
import {
  createDimBackdropActor,
  createUiButton,
  createUiLabel,
  type UiButtonHandle,
} from "./ui.ts";

const COLOR_OVERLAY = Color.fromRGB(8, 12, 22, 0.8);
const COLOR_SCORE = Color.fromHex("#fde047");
const COLOR_SUBTEXT = Color.fromHex("#cbd5e1");
const COLOR_CARD_BG = Color.fromRGB(15, 23, 42, 0.95);
const COLOR_CARD_STROKE = Color.fromHex("#475569");
const COLOR_TITLE_GAME_OVER = Color.fromHex("#f87171");
const COLOR_BTN_PRIMARY = Color.fromHex("#15803d");
const COLOR_BTN_PRIMARY_FOCUSED = Color.fromHex("#16a34a");
const COLOR_BTN_PRIMARY_STROKE = Color.fromHex("#4ade80");
const COLOR_BTN_SECONDARY = Color.fromHex("#334155");
const COLOR_BTN_SECONDARY_FOCUSED = Color.fromHex("#475569");
const COLOR_BTN_SECONDARY_STROKE = Color.fromHex("#94a3b8");

export interface PauseGameOverOverlayCallbacks {
  readonly onResume: () => void;
  readonly onRestart: () => void;
  readonly onReturnToLauncher: () => void;
  readonly onHoverPauseButton?: (index: number) => void;
  readonly onHoverGameOverButton?: (index: number) => void;
}

export interface PauseGameOverOverlayOptions {
  readonly scene: Scene;
  readonly width: number;
  readonly height: number;
  readonly gameOverTitle: string;
  readonly line3Color: Color;
  readonly createControlsCard: () => Canvas;
  readonly createTipsCard: () => Canvas;
  readonly callbacks: PauseGameOverOverlayCallbacks;
}

export interface PauseGameOverSyncPayload {
  readonly showPause: boolean;
  readonly showGameOver: boolean;
  readonly scoreText?: string;
  readonly bestText?: string;
  readonly line3Text?: string;
  readonly line4Text?: string;
}

/**
 * Shared 2D Pause (dual 516x388 guide cards) & Game Over overlay controller
 * using zero-bitmap dim backdrop rendering, `CoordPlane.Screen`, and full cleanup.
 */
export class PauseGameOverOverlay {
  private readonly overlayBackdrop: Actor;
  private readonly pauseControlsCard: Actor;
  private readonly pauseTipsCard: Actor;
  private readonly pauseActors: Actor[] = [];
  private readonly gameOverActors: Actor[] = [];
  private readonly gameOverScoreLabel: Label;
  private readonly gameOverBestLabel: Label;
  private readonly gameOverLine3Label: Label;
  private readonly gameOverLine4Label: Label;
  private readonly pauseResumeBtn: UiButtonHandle;
  private readonly pauseLauncherBtn: UiButtonHandle;
  private readonly gameOverRetryBtn: UiButtonHandle;
  private readonly gameOverLauncherBtn: UiButtonHandle;
  private readonly createControlsCard: () => Canvas;
  private readonly createTipsCard: () => Canvas;
  private readonly callbacks: PauseGameOverOverlayCallbacks;

  private pauseFocusIndex = 0;
  private gameOverFocusIndex = 0;
  private lastPauseVisible: boolean | null = null;
  private lastGameOverVisible: boolean | null = null;
  private pauseCardsBuilt = false;

  constructor(options: PauseGameOverOverlayOptions) {
    const { scene, width, height, callbacks } = options;
    this.createControlsCard = options.createControlsCard;
    this.createTipsCard = options.createTipsCard;
    this.callbacks = callbacks;

    this.overlayBackdrop = createDimBackdropActor({
      width,
      height,
      color: COLOR_OVERLAY,
      z: 60,
      coordPlane: CoordPlane.Screen,
    });
    scene.add(this.overlayBackdrop);

    const cardY = 304;
    this.pauseControlsCard = new Actor({
      name: "pause-controls-card",
      pos: vec(356, cardY),
      width: PAUSE_GUIDE_CARD_WIDTH,
      height: PAUSE_GUIDE_CARD_HEIGHT,
      z: 62,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.pauseControlsCard, { screenSpace: true });
    scene.add(this.pauseControlsCard);
    this.pauseActors.push(this.pauseControlsCard);

    this.pauseTipsCard = new Actor({
      name: "pause-tips-card",
      pos: vec(924, cardY),
      width: PAUSE_GUIDE_CARD_WIDTH,
      height: PAUSE_GUIDE_CARD_HEIGHT,
      z: 62,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.pauseTipsCard, { screenSpace: true });
    scene.add(this.pauseTipsCard);
    this.pauseActors.push(this.pauseTipsCard);

    this.pauseResumeBtn = createUiButton({
      text: "Resume",
      pos: vec(width / 2 - 140, 582),
      width: 240,
      height: 56,
      color: COLOR_BTN_PRIMARY,
      selectedColor: COLOR_BTN_PRIMARY_FOCUSED,
      strokeColor: COLOR_BTN_PRIMARY_STROKE,
      fontSize: 22,
      z: 63,
      coordPlane: CoordPlane.Screen,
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
      pos: vec(width / 2 + 140, 582),
      width: 240,
      height: 56,
      color: COLOR_BTN_SECONDARY,
      selectedColor: COLOR_BTN_SECONDARY_FOCUSED,
      strokeColor: COLOR_BTN_SECONDARY_STROKE,
      fontSize: 22,
      z: 63,
      coordPlane: CoordPlane.Screen,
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

    const gameOverTitle = createUiLabel({
      text: options.gameOverTitle,
      pos: vec(width / 2, 178),
      size: 56,
      bold: true,
      color: COLOR_TITLE_GAME_OVER,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 62,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(gameOverTitle, { screenSpace: true });
    scene.add(gameOverTitle);
    this.gameOverActors.push(gameOverTitle);

    const statsCard = new Actor({
      pos: vec(width / 2, 344),
      z: 62,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(statsCard, { screenSpace: true });
    statsCard.graphics.use(
      new Rectangle({
        width: 560,
        height: 196,
        color: COLOR_CARD_BG,
        strokeColor: COLOR_CARD_STROKE,
        lineWidth: 2,
      }),
    );
    scene.add(statsCard);
    this.gameOverActors.push(statsCard);

    this.gameOverScoreLabel = createUiLabel({
      text: "",
      pos: vec(width / 2, 286),
      size: 28,
      bold: true,
      color: COLOR_SCORE,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 63,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.gameOverScoreLabel, { screenSpace: true });
    scene.add(this.gameOverScoreLabel);
    this.gameOverActors.push(this.gameOverScoreLabel);

    this.gameOverBestLabel = createUiLabel({
      text: "",
      pos: vec(width / 2, 326),
      size: 20,
      bold: true,
      color: COLOR_SUBTEXT,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 63,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.gameOverBestLabel, { screenSpace: true });
    scene.add(this.gameOverBestLabel);
    this.gameOverActors.push(this.gameOverBestLabel);

    this.gameOverLine3Label = createUiLabel({
      text: "",
      pos: vec(width / 2, 366),
      size: 20,
      bold: true,
      color: options.line3Color,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 63,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.gameOverLine3Label, { screenSpace: true });
    scene.add(this.gameOverLine3Label);
    this.gameOverActors.push(this.gameOverLine3Label);

    this.gameOverLine4Label = createUiLabel({
      text: "",
      pos: vec(width / 2, 404),
      size: 19,
      bold: true,
      color: Color.White,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 63,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.gameOverLine4Label, { screenSpace: true });
    scene.add(this.gameOverLine4Label);
    this.gameOverActors.push(this.gameOverLine4Label);

    this.gameOverRetryBtn = createUiButton({
      text: "Retry",
      pos: vec(width / 2 - 140, 520),
      width: 240,
      height: 56,
      color: COLOR_BTN_PRIMARY,
      selectedColor: COLOR_BTN_PRIMARY_FOCUSED,
      strokeColor: COLOR_BTN_PRIMARY_STROKE,
      fontSize: 22,
      z: 63,
      coordPlane: CoordPlane.Screen,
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
      pos: vec(width / 2 + 140, 520),
      width: 240,
      height: 56,
      color: COLOR_BTN_SECONDARY,
      selectedColor: COLOR_BTN_SECONDARY_FOCUSED,
      strokeColor: COLOR_BTN_SECONDARY_STROKE,
      fontSize: 22,
      z: 63,
      coordPlane: CoordPlane.Screen,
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
    this.setVisible(false, false);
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
    this.pauseCardsBuilt = false;
  }

  dispose(): void {
    this.releasePauseCards();
    this.pauseResumeBtn.dispose();
    this.pauseLauncherBtn.dispose();
    this.gameOverRetryBtn.dispose();
    this.gameOverLauncherBtn.dispose();
  }

  sync(payload: PauseGameOverSyncPayload): void {
    const { showPause, showGameOver } = payload;
    if (showPause === this.lastPauseVisible && showGameOver === this.lastGameOverVisible) {
      return;
    }
    if (showGameOver) {
      if (payload.scoreText !== undefined) {
        this.gameOverScoreLabel.text = payload.scoreText;
      }
      if (payload.bestText !== undefined) {
        this.gameOverBestLabel.text = payload.bestText;
      }
      if (payload.line3Text !== undefined) {
        this.gameOverLine3Label.text = payload.line3Text;
      }
      if (payload.line4Text !== undefined) {
        this.gameOverLine4Label.text = payload.line4Text;
      }
    }
    this.setVisible(showPause, showGameOver);
  }

  private ensurePauseCardsBuilt(): void {
    if (this.pauseCardsBuilt) {
      return;
    }
    this.pauseCardsBuilt = true;
    this.pauseControlsCard.graphics.use(this.createControlsCard());
    this.pauseTipsCard.graphics.use(this.createTipsCard());
  }

  private setVisible(showPause: boolean, showGameOver: boolean): void {
    const wasPauseVisible = this.lastPauseVisible === true;
    if (showPause) {
      this.ensurePauseCardsBuilt();
    } else if (wasPauseVisible) {
      this.releasePauseCards();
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

export function handlePauseOverlayInput(
  input: InputReader,
  overlay: PauseGameOverOverlay | null,
  uiSounds: UiSoundEffects | undefined,
  onResume: () => void,
  onReturnToLauncher: () => void,
): void {
  if (input.justPressed("left") || input.justPressed("right")) {
    const current = overlay?.getPauseFocusIndex() ?? 0;
    overlay?.setPauseFocus(current === 0 ? 1 : 0);
    uiSounds?.playMove();
  } else if (input.justPressed("cancel")) {
    uiSounds?.playBack();
    onResume();
  } else if (input.justPressed("confirm")) {
    const focus = overlay?.getPauseFocusIndex() ?? 0;
    if (focus === 0) {
      uiSounds?.playConfirm();
      onResume();
    } else {
      onReturnToLauncher();
    }
  }
}

export function handleGameOverOverlayInput(
  input: InputReader,
  overlay: PauseGameOverOverlay | null,
  uiSounds: UiSoundEffects | undefined,
  onRestart: () => void,
  onReturnToLauncher: () => void,
): void {
  if (input.justPressed("left") || input.justPressed("right")) {
    const current = overlay?.getGameOverFocusIndex() ?? 0;
    overlay?.setGameOverFocus(current === 0 ? 1 : 0);
    uiSounds?.playMove();
  } else if (input.justPressed("cancel") || input.justPressed("pause")) {
    onReturnToLauncher();
  } else if (input.justPressed("confirm")) {
    const focus = overlay?.getGameOverFocusIndex() ?? 0;
    if (focus === 0) {
      uiSounds?.playConfirm();
      onRestart();
    } else {
      onReturnToLauncher();
    }
  }
}
