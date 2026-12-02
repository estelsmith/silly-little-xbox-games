import {
  Actor,
  BaseAlign,
  Circle,
  Color,
  Label,
  Rectangle,
  TextAlign,
  vec,
  type Scene,
} from "excalibur";
import { createUiButton, createUiLabel, type UiButtonHandle } from "../../../shared/ui.ts";
import { ARENA_HEIGHT, ARENA_WIDTH, MAX_GRENADES, PLAYER_MAX_HP } from "../config.ts";
import type { MatchState } from "../state/matchState.ts";

const HP_BAR_WIDTH = 220;
const HP_BAR_HEIGHT = 18;
const INTENSITY_BAR_WIDTH = 160;
const INTENSITY_BAR_HEIGHT = 10;

const COLOR_BAR_BG = Color.fromHex("#1e293b");
const COLOR_BAR_BORDER = Color.fromHex("#475569");
const COLOR_HP_HIGH = Color.fromHex("#22c55e");
const COLOR_HP_MID = Color.fromHex("#f59e0b");
const COLOR_HP_LOW = Color.fromHex("#ef4444");
const COLOR_GRENADE_FILLED = Color.fromHex("#f59e0b");
const COLOR_GRENADE_FILLED_STROKE = Color.fromHex("#fef08a");
const COLOR_INTENSITY_BG = Color.fromHex("#1e1b2e");
const COLOR_INTENSITY_LOW = Color.fromHex("#38bdf8");
const COLOR_INTENSITY_MID = Color.fromHex("#f97316");
const COLOR_INTENSITY_HIGH = Color.fromHex("#ef4444");
const COLOR_SCORE = Color.fromHex("#fde047");
const COLOR_MUTED = Color.fromHex("#94a3b8");
const COLOR_HINT = Color.fromHex("#cbd5e1");
const COLOR_OVERLAY = Color.fromRGB(8, 10, 16, 0.78);
const COLOR_BTN_PRIMARY = Color.fromHex("#15803d");
const COLOR_BTN_PRIMARY_STROKE = Color.fromHex("#4ade80");
const COLOR_BTN_SECONDARY = Color.fromHex("#334155");
const COLOR_BTN_SECONDARY_STROKE = Color.fromHex("#94a3b8");

export interface ArenaHudCallbacks {
  readonly onPrimaryAction?: () => void;
  readonly onReturnToLauncher?: () => void;
}

type OverlayMode = "none" | "paused" | "gameover";

export class ArenaHud {
  private readonly hpFill: Rectangle;
  private readonly hpText: Label;
  private readonly grenadeIcons: Circle[] = [];
  private readonly waveLabel: Label;
  private readonly scoreLabel: Label;
  private readonly intensityFill: Rectangle;
  private readonly overlayBackdrop: Actor;
  private readonly overlayTitle: Label;
  private readonly overlayHint: Label;
  private readonly primaryButton: UiButtonHandle;
  private readonly launcherButton: UiButtonHandle;

  private lastHpWidth = -1;
  private lastHpColor: Color | null = null;
  private lastHpDisplay = -1;
  private lastGrenades = -1;
  private lastWave = -1;
  private lastScore = -1;
  private lastIntensityWidth = -1;
  private lastIntensityColor: Color | null = null;
  private lastOverlayMode: OverlayMode = "none";
  private lastGameOverScore = -1;

  constructor(scene: Scene, callbacks: ArenaHudCallbacks = {}) {
    // Health Bar (Top-Left)
    const hpBg = new Actor({
      pos: vec(140, 30),
      width: HP_BAR_WIDTH,
      height: HP_BAR_HEIGHT,
      z: 50,
    });
    hpBg.graphics.use(
      new Rectangle({
        width: HP_BAR_WIDTH,
        height: HP_BAR_HEIGHT,
        color: COLOR_BAR_BG,
        strokeColor: COLOR_BAR_BORDER,
        lineWidth: 2,
      }),
    );
    scene.add(hpBg);

    this.hpFill = new Rectangle({
      width: HP_BAR_WIDTH,
      height: HP_BAR_HEIGHT - 4,
      color: COLOR_HP_HIGH,
    });
    const hpFillActor = new Actor({
      pos: vec(30, 30),
      anchor: vec(0, 0.5),
      z: 51,
    });
    hpFillActor.graphics.use(this.hpFill);
    scene.add(hpFillActor);

    this.hpText = createUiLabel({
      text: `HP ${String(PLAYER_MAX_HP)}`,
      pos: vec(264, 30),
      z: 51,
      size: 18,
      bold: true,
      color: Color.White,
      baseAlign: BaseAlign.Middle,
    });
    scene.add(this.hpText);

    // 3 Grenade Slots (Below HP Bar)
    const grenadeTitle = createUiLabel({
      text: "GRENADES",
      pos: vec(30, 59),
      z: 51,
      size: 13,
      bold: true,
      color: COLOR_MUTED,
      baseAlign: BaseAlign.Middle,
    });
    scene.add(grenadeTitle);

    for (let i = 0; i < MAX_GRENADES; i += 1) {
      const icon = new Circle({
        radius: 9,
        color: COLOR_GRENADE_FILLED,
        strokeColor: COLOR_GRENADE_FILLED_STROKE,
        lineWidth: 2,
      });
      const slot = new Actor({
        pos: vec(122 + i * 28, 59),
        z: 51,
      });
      slot.graphics.use(icon);
      this.grenadeIcons.push(icon);
      scene.add(slot);
    }

    // Wave & Metal Intensity Meter (Top-Center)
    this.waveLabel = createUiLabel({
      text: "GET READY",
      pos: vec(ARENA_WIDTH / 2, 22),
      z: 51,
      size: 26,
      bold: true,
      color: Color.White,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    scene.add(this.waveLabel);

    const intensityBg = new Actor({
      pos: vec(ARENA_WIDTH / 2, 48),
      width: INTENSITY_BAR_WIDTH,
      height: INTENSITY_BAR_HEIGHT,
      z: 50,
    });
    intensityBg.graphics.use(
      new Rectangle({
        width: INTENSITY_BAR_WIDTH,
        height: INTENSITY_BAR_HEIGHT,
        color: COLOR_INTENSITY_BG,
        strokeColor: COLOR_BAR_BORDER,
        lineWidth: 1,
      }),
    );
    scene.add(intensityBg);

    this.intensityFill = new Rectangle({
      width: 4,
      height: INTENSITY_BAR_HEIGHT - 2,
      color: COLOR_INTENSITY_LOW,
    });
    const intensityActor = new Actor({
      pos: vec(ARENA_WIDTH / 2 - INTENSITY_BAR_WIDTH / 2, 48),
      anchor: vec(0, 0.5),
      z: 51,
    });
    intensityActor.graphics.use(this.intensityFill);
    scene.add(intensityActor);

    // Score (Top-Right)
    this.scoreLabel = createUiLabel({
      text: "SCORE 0 ",
      pos: vec(ARENA_WIDTH - 30, 22),
      z: 51,
      size: 24,
      bold: true,
      color: COLOR_SCORE,
      textAlign: TextAlign.Right,
      baseAlign: BaseAlign.Middle,
    });
    scene.add(this.scoreLabel);

    // Controls hint (Bottom-Center)
    const controlsHint = createUiLabel({
      text: "L-Stick/WASD: Move  |  R-Stick/Mouse: Aim  |  RT/LMB: Pistol  |  LT/RMB/Space: Grenade  |  Menu/Esc: Pause",
      pos: vec(ARENA_WIDTH / 2, ARENA_HEIGHT - 18),
      z: 51,
      size: 14,
      color: COLOR_MUTED,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    scene.add(controlsHint);

    // Pause / Game Over Overlay (hidden by default)
    this.overlayBackdrop = new Actor({
      pos: vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2),
      width: ARENA_WIDTH,
      height: ARENA_HEIGHT,
      color: COLOR_OVERLAY,
      z: 90,
    });
    this.overlayBackdrop.graphics.isVisible = false;
    scene.add(this.overlayBackdrop);

    this.overlayTitle = createUiLabel({
      text: "",
      pos: vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2 - 72),
      z: 91,
      size: 64,
      bold: true,
      color: Color.White,
      textAlign: TextAlign.Center,
    });
    this.overlayTitle.graphics.isVisible = false;
    scene.add(this.overlayTitle);

    this.overlayHint = createUiLabel({
      text: "",
      pos: vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2 - 4),
      z: 91,
      size: 22,
      color: COLOR_HINT,
      textAlign: TextAlign.Center,
    });
    this.overlayHint.graphics.isVisible = false;
    scene.add(this.overlayHint);

    // Clickable overlay buttons for mouse play (matched pointerdown -> pointerup)
    this.primaryButton = createUiButton({
      text: "Resume",
      pos: vec(ARENA_WIDTH / 2 - 140, ARENA_HEIGHT / 2 + 82),
      width: 240,
      height: 56,
      color: COLOR_BTN_PRIMARY,
      strokeColor: COLOR_BTN_PRIMARY_STROKE,
      lineWidth: 3,
      fontSize: 22,
      z: 92,
      isEnabled: () => this.lastOverlayMode !== "none",
      onClick: () => {
        callbacks.onPrimaryAction?.();
      },
    });
    this.primaryButton.setVisible(false);
    scene.add(this.primaryButton.actor);

    this.launcherButton = createUiButton({
      text: "Launcher",
      pos: vec(ARENA_WIDTH / 2 + 140, ARENA_HEIGHT / 2 + 82),
      width: 240,
      height: 56,
      color: COLOR_BTN_SECONDARY,
      strokeColor: COLOR_BTN_SECONDARY_STROKE,
      lineWidth: 3,
      fontSize: 22,
      z: 92,
      isEnabled: () => this.lastOverlayMode !== "none",
      onClick: () => {
        callbacks.onReturnToLauncher?.();
      },
    });
    this.launcherButton.setVisible(false);
    scene.add(this.launcherButton.actor);
  }

  sync(hp: number, grenades: number, state: MatchState): void {
    const ratio = Math.max(0, Math.min(1, hp / PLAYER_MAX_HP));
    const hpWidth = Math.max(1, Math.round(HP_BAR_WIDTH * ratio));
    const hpColor = ratio > 0.5 ? COLOR_HP_HIGH : ratio > 0.25 ? COLOR_HP_MID : COLOR_HP_LOW;
    const hpDisplay = Math.ceil(hp);

    if (hpWidth !== this.lastHpWidth) {
      this.lastHpWidth = hpWidth;
      this.hpFill.width = hpWidth;
    }
    if (hpColor !== this.lastHpColor) {
      this.lastHpColor = hpColor;
      this.hpFill.color = hpColor;
    }
    if (hpDisplay !== this.lastHpDisplay) {
      this.lastHpDisplay = hpDisplay;
      this.hpText.text = `HP ${String(hpDisplay)}`;
    }

    if (grenades !== this.lastGrenades) {
      this.lastGrenades = grenades;
      for (let i = 0; i < this.grenadeIcons.length; i += 1) {
        const icon = this.grenadeIcons[i];
        if (!icon) continue;
        const filled = i < grenades;
        icon.color = filled ? COLOR_GRENADE_FILLED : COLOR_BAR_BG;
        icon.strokeColor = filled ? COLOR_GRENADE_FILLED_STROKE : COLOR_BAR_BORDER;
      }
    }

    if (state.wave !== this.lastWave) {
      this.lastWave = state.wave;
      this.waveLabel.text = state.wave > 0 ? `WAVE ${String(state.wave)}` : "GET READY";
    }

    if (state.score !== this.lastScore) {
      this.lastScore = state.score;
      this.scoreLabel.text = `SCORE ${String(state.score)} `;
    }

    const intensityWidth = Math.max(2, Math.round(INTENSITY_BAR_WIDTH * state.intensity));
    const intensityColor =
      state.intensity >= 0.65
        ? COLOR_INTENSITY_HIGH
        : state.intensity >= 0.28
          ? COLOR_INTENSITY_MID
          : COLOR_INTENSITY_LOW;

    if (intensityWidth !== this.lastIntensityWidth) {
      this.lastIntensityWidth = intensityWidth;
      this.intensityFill.width = intensityWidth;
    }
    if (intensityColor !== this.lastIntensityColor) {
      this.lastIntensityColor = intensityColor;
      this.intensityFill.color = intensityColor;
    }

    const overlayMode: OverlayMode = state.isGameOver
      ? "gameover"
      : state.isPaused
        ? "paused"
        : "none";

    if (
      overlayMode !== this.lastOverlayMode ||
      (overlayMode === "gameover" && state.score !== this.lastGameOverScore)
    ) {
      this.lastOverlayMode = overlayMode;
      const showOverlay = overlayMode !== "none";
      this.overlayBackdrop.graphics.isVisible = showOverlay;
      this.overlayTitle.graphics.isVisible = showOverlay;
      this.overlayHint.graphics.isVisible = showOverlay;
      this.primaryButton.setVisible(showOverlay);
      this.launcherButton.setVisible(showOverlay);

      if (overlayMode === "gameover") {
        this.lastGameOverScore = state.score;
        this.overlayTitle.text = "GAME OVER";
        this.overlayHint.text = `Final Score: ${String(state.score)}   |   A / Enter: Retry   |   B / Backspace / Esc: Launcher`;
        this.primaryButton.label.text = "Retry";
      } else if (overlayMode === "paused") {
        this.overlayTitle.text = "PAUSED";
        this.overlayHint.text =
          "A / Enter / Menu / Esc: Resume   |   B / Backspace: Return to Launcher";
        this.primaryButton.label.text = "Resume";
      }
    }
  }
}
