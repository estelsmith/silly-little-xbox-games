import {
  Actor,
  Circle,
  Color,
  Font,
  FontUnit,
  Label,
  Rectangle,
  TextAlign,
  vec,
  type Scene,
} from "excalibur";
import { ARENA_HEIGHT, ARENA_WIDTH, MAX_GRENADES, PLAYER_MAX_HP } from "../config.ts";
import type { MatchState } from "../state/matchState.ts";

const HP_BAR_WIDTH = 220;
const HP_BAR_HEIGHT = 18;
const INTENSITY_BAR_WIDTH = 160;
const INTENSITY_BAR_HEIGHT = 10;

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

  constructor(scene: Scene) {
    // Health Bar (Top-Left)
    const hpBg = new Actor({ pos: vec(140, 30), width: HP_BAR_WIDTH, height: HP_BAR_HEIGHT, z: 50 });
    hpBg.graphics.use(
      new Rectangle({
        width: HP_BAR_WIDTH,
        height: HP_BAR_HEIGHT,
        color: Color.fromHex("#1e293b"),
        strokeColor: Color.fromHex("#475569"),
        lineWidth: 2,
      }),
    );
    scene.add(hpBg);

    this.hpFill = new Rectangle({
      width: HP_BAR_WIDTH,
      height: HP_BAR_HEIGHT - 4,
      color: Color.fromHex("#22c55e"),
    });
    const hpFillActor = new Actor({
      pos: vec(30, 30),
      anchor: vec(0, 0.5),
      z: 51,
    });
    hpFillActor.graphics.use(this.hpFill);
    scene.add(hpFillActor);

    this.hpText = new Label({
      text: `HP ${String(PLAYER_MAX_HP)}`,
      pos: vec(264, 37),
      z: 51,
      font: new Font({
        family: "Segoe UI, system-ui, sans-serif",
        size: 18,
        unit: FontUnit.Px,
        bold: true,
        color: Color.White,
      }),
    });
    scene.add(this.hpText);

    // 3 Grenade Slots (Below HP Bar)
    const grenadeTitle = new Label({
      text: "GRENADES",
      pos: vec(30, 64),
      z: 51,
      font: new Font({
        family: "Segoe UI, system-ui, sans-serif",
        size: 13,
        unit: FontUnit.Px,
        bold: true,
        color: Color.fromHex("#94a3b8"),
      }),
    });
    scene.add(grenadeTitle);

    for (let i = 0; i < MAX_GRENADES; i += 1) {
      const icon = new Circle({
        radius: 9,
        color: Color.fromHex("#f59e0b"),
        strokeColor: Color.fromHex("#fef08a"),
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
    this.waveLabel = new Label({
      text: "WAVE 1",
      pos: vec(ARENA_WIDTH / 2, 34),
      z: 51,
      font: new Font({
        family: "Segoe UI, system-ui, sans-serif",
        size: 26,
        unit: FontUnit.Px,
        bold: true,
        color: Color.White,
        textAlign: TextAlign.Center,
      }),
    });
    scene.add(this.waveLabel);

    const intensityBg = new Actor({
      pos: vec(ARENA_WIDTH / 2, 54),
      width: INTENSITY_BAR_WIDTH,
      height: INTENSITY_BAR_HEIGHT,
      z: 50,
    });
    intensityBg.graphics.use(
      new Rectangle({
        width: INTENSITY_BAR_WIDTH,
        height: INTENSITY_BAR_HEIGHT,
        color: Color.fromHex("#1e1b2e"),
        strokeColor: Color.fromHex("#475569"),
        lineWidth: 1,
      }),
    );
    scene.add(intensityBg);

    this.intensityFill = new Rectangle({
      width: 4,
      height: INTENSITY_BAR_HEIGHT - 2,
      color: Color.fromHex("#ef4444"),
    });
    const intensityActor = new Actor({
      pos: vec(ARENA_WIDTH / 2 - INTENSITY_BAR_WIDTH / 2, 54),
      anchor: vec(0, 0.5),
      z: 51,
    });
    intensityActor.graphics.use(this.intensityFill);
    scene.add(intensityActor);

    // Score (Top-Right)
    this.scoreLabel = new Label({
      text: "SCORE 0",
      pos: vec(ARENA_WIDTH - 32, 36),
      z: 51,
      font: new Font({
        family: "Segoe UI, system-ui, sans-serif",
        size: 24,
        unit: FontUnit.Px,
        bold: true,
        color: Color.fromHex("#fde047"),
        textAlign: TextAlign.Right,
      }),
    });
    scene.add(this.scoreLabel);

    // Controls hint (Bottom-Center)
    const controlsHint = new Label({
      text: "L-Stick/WASD: Move  |  R-Stick/Mouse: Aim  |  RT/LMB: Pistol  |  LT/RMB/Space: Grenade  |  Menu/Esc: Pause",
      pos: vec(ARENA_WIDTH / 2, ARENA_HEIGHT - 16),
      z: 51,
      font: new Font({
        family: "Segoe UI, system-ui, sans-serif",
        size: 14,
        unit: FontUnit.Px,
        color: Color.fromHex("#94a3b8"),
        textAlign: TextAlign.Center,
      }),
    });
    scene.add(controlsHint);

    // Pause / Game Over Overlay (hidden by default)
    this.overlayBackdrop = new Actor({
      pos: vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2),
      width: ARENA_WIDTH,
      height: ARENA_HEIGHT,
      color: Color.fromRGB(8, 10, 16, 0.78),
      z: 90,
    });
    this.overlayBackdrop.graphics.isVisible = false;
    scene.add(this.overlayBackdrop);

    this.overlayTitle = new Label({
      text: "",
      pos: vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2 - 40),
      z: 91,
      font: new Font({
        family: "Segoe UI, system-ui, sans-serif",
        size: 64,
        unit: FontUnit.Px,
        bold: true,
        color: Color.White,
        textAlign: TextAlign.Center,
      }),
    });
    this.overlayTitle.graphics.isVisible = false;
    scene.add(this.overlayTitle);

    this.overlayHint = new Label({
      text: "",
      pos: vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2 + 36),
      z: 91,
      font: new Font({
        family: "Segoe UI, system-ui, sans-serif",
        size: 24,
        unit: FontUnit.Px,
        color: Color.fromHex("#cbd5e1"),
        textAlign: TextAlign.Center,
      }),
    });
    this.overlayHint.graphics.isVisible = false;
    scene.add(this.overlayHint);
  }

  sync(hp: number, grenades: number, state: MatchState): void {
    const ratio = Math.max(0, Math.min(1, hp / PLAYER_MAX_HP));
    this.hpFill.width = Math.max(1, HP_BAR_WIDTH * ratio);
    this.hpFill.color =
      ratio > 0.5
        ? Color.fromHex("#22c55e")
        : ratio > 0.25
          ? Color.fromHex("#f59e0b")
          : Color.fromHex("#ef4444");
    this.hpText.text = `HP ${String(Math.ceil(hp))}`;

    for (let i = 0; i < this.grenadeIcons.length; i += 1) {
      const icon = this.grenadeIcons[i];
      if (!icon) continue;
      const filled = i < grenades;
      icon.color = filled ? Color.fromHex("#f59e0b") : Color.fromHex("#1e293b");
      icon.strokeColor = filled ? Color.fromHex("#fef08a") : Color.fromHex("#475569");
    }

    this.waveLabel.text = state.wave > 0 ? `WAVE ${String(state.wave)}` : "GET READY";
    this.scoreLabel.text = `SCORE ${String(state.score)}`;
    this.intensityFill.width = Math.max(2, INTENSITY_BAR_WIDTH * state.intensity);
    this.intensityFill.color =
      state.intensity >= 0.65
        ? Color.fromHex("#ef4444")
        : state.intensity >= 0.28
          ? Color.fromHex("#f97316")
          : Color.fromHex("#38bdf8");

    const showOverlay = state.isPaused || state.isGameOver;
    this.overlayBackdrop.graphics.isVisible = showOverlay;
    this.overlayTitle.graphics.isVisible = showOverlay;
    this.overlayHint.graphics.isVisible = showOverlay;

    if (state.isGameOver) {
      this.overlayTitle.text = "GAME OVER";
      this.overlayHint.text = `Final Score: ${String(state.score)}   |   Press A / Enter to Retry   |   B / Esc for Launcher`;
    } else if (state.isPaused) {
      this.overlayTitle.text = "PAUSED";
      this.overlayHint.text = "Press A / Enter / Menu to Resume   |   B to Return to Launcher";
    }
  }
}
