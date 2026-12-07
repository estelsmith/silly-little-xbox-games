import { Actor, BaseAlign, Color, Label, Rectangle, TextAlign, vec, type Scene } from "excalibur";
import {
  createCrispCanvas,
  createUiButton,
  createUiLabel,
  traceRoundedRect,
  UI_FONT_FAMILY,
  type UiButtonHandle,
} from "../../../shared/ui.ts";
import { drawInlineHintLine, type InlineHintToken } from "../../../shared/xboxIcons.ts";
import {
  COMBO_DECAY_SEC,
  GADGET_SPECS,
  HIGHWAY_HEIGHT,
  HIGHWAY_WIDTH,
  MAX_SPEED_MPH,
  MIN_SPEED_MPH,
  getSectorTheme,
  type GadgetKind,
} from "../config.ts";
import { getComboTierInfo, type HighwayMatchState } from "../state/matchState.ts";

const PANEL_W = 256;
const PANEL_H = 148;
const LEFT_PANEL_X = 148;
const RIGHT_PANEL_X = HIGHWAY_WIDTH - 148;
const TOP_PANEL_Y = 92;

const HP_BAR_W = 216;
const HP_BAR_H = 16;
const SPEED_BAR_W = 216;
const SPEED_BAR_H = 12;
const COMBO_BAR_W = 146;
const COMBO_BAR_H = 5;

const COLOR_PANEL_BG = Color.fromRGB(10, 16, 30, 0.86);
const COLOR_PANEL_BORDER = Color.fromHex("#334155");
const COLOR_BAR_BG = Color.fromHex("#1e293b");
const COLOR_HP_HIGH = Color.fromHex("#22c55e");
const COLOR_HP_MID = Color.fromHex("#f59e0b");
const COLOR_HP_LOW = Color.fromHex("#ef4444");
const COLOR_SPEED_NORMAL = Color.fromHex("#38bdf8");
const COLOR_SPEED_FAST = Color.fromHex("#f59e0b");
const COLOR_SPEED_REDLINE = Color.fromHex("#ef4444");
const COLOR_MUTED = Color.fromHex("#94a3b8");
const COLOR_SUBTEXT = Color.fromHex("#cbd5e1");
const COLOR_SCORE = Color.fromHex("#fde047");
const COLOR_COMBO_BG = Color.fromRGB(15, 23, 42, 0.92);
const COLOR_COMBO_BORDER = Color.fromHex("#fb923c");
const COLOR_BANNER_BG = Color.fromRGB(10, 16, 30, 0.88);
const COLOR_OVERLAY = Color.fromRGB(6, 10, 20, 0.84);
const COLOR_BTN_PRIMARY = Color.fromHex("#15803d");
const COLOR_BTN_PRIMARY_FOCUSED = Color.fromHex("#16a34a");
const COLOR_BTN_PRIMARY_STROKE = Color.fromHex("#4ade80");
const COLOR_BTN_SECONDARY = Color.fromHex("#334155");
const COLOR_BTN_SECONDARY_FOCUSED = Color.fromHex("#475569");
const COLOR_BTN_SECONDARY_STROKE = Color.fromHex("#94a3b8");

const GADGET_COLORS: Readonly<Record<GadgetKind, Color>> = {
  none: Color.fromHex("#94a3b8"),
  smoke_screen: Color.fromHex(GADGET_SPECS.smoke_screen.accentHex),
  oil_slick: Color.fromHex(GADGET_SPECS.oil_slick.accentHex),
  roof_rockets: Color.fromHex(GADGET_SPECS.roof_rockets.accentHex),
};

const BOTTOM_HINT_TOKENS: readonly InlineHintToken[] = [
  { glyph: "LS" },
  " Steer   ",
  { glyph: "RT" },
  " Gas   ",
  { glyph: "LT" },
  " Brake   ",
  { glyph: "RB" },
  " Guns   ",
  { glyph: "A" },
  " Heavy Gadget   ",
  { glyph: "MENU" },
  " Pause",
];

const PAUSE_CONTROL_ROWS: readonly {
  readonly action: string;
  readonly xbox: readonly InlineHintToken[];
  readonly kb: string;
}[] = [
  { action: "Steer Left / Right", xbox: [{ glyph: "LS" }], kb: "A / D  or  Left / Right" },
  { action: "Accelerate", xbox: [{ glyph: "RT" }], kb: "W  or  Up" },
  { action: "Brake", xbox: [{ glyph: "LT" }], kb: "S  or  Down" },
  { action: "Forward Machine Guns", xbox: [{ glyph: "RB" }], kb: "Left Click" },
  { action: "Deploy Heavy Gadget", xbox: [{ glyph: "A" }], kb: "Right Click" },
  { action: "Pause / Guide", xbox: [{ glyph: "MENU" }], kb: "Esc" },
];

export interface HighwayHudCallbacks {
  readonly onResume: () => void;
  readonly onRestart: () => void;
  readonly onReturnToLauncher: () => void;
}

export class HighwayHud {
  private readonly hpFillRect: Rectangle;
  private readonly hpValueLabel: Label;
  private readonly gadgetTitleLabel: Label;
  private readonly gadgetDetailLabel: Label;

  private readonly scoreLabel: Label;
  private readonly sectorLabel: Label;

  private readonly speedValueLabel: Label;
  private readonly speedFillRect: Rectangle;
  private readonly distanceLabel: Label;
  private readonly bestScoreLabel: Label;

  private readonly comboActor: Actor;
  private readonly comboTitleLabel: Label;
  private readonly comboTierLabel: Label;
  private readonly comboBarFill: Rectangle;

  private readonly bannerBgActor: Actor;
  private readonly bannerBgRect: Rectangle;
  private readonly bannerLabel: Label;

  private readonly overlayBackdrop: Actor;
  private readonly pauseActors: Actor[] = [];
  private readonly pauseResumeBtn: UiButtonHandle;
  private readonly pauseLauncherBtn: UiButtonHandle;

  private readonly gameOverActors: Actor[] = [];
  private readonly gameOverScoreLabel: Label;
  private readonly gameOverBestLabel: Label;
  private readonly gameOverDistanceLabel: Label;
  private readonly gameOverCombatLabel: Label;
  private readonly gameOverRetryBtn: UiButtonHandle;
  private readonly gameOverLauncherBtn: UiButtonHandle;

  private pauseFocusIndex = 0;
  private gameOverFocusIndex = 0;

  // Cached values for zero-churn HUD updates
  private lastHp = -1;
  private lastMaxHp = -1;
  private lastGadget: GadgetKind | null = null;
  private lastGadgetAmmo = -1;
  private lastScore = -1;
  private lastBestScore = -1;
  private lastSector = -1;
  private lastSpeedMph = -1;
  private lastDistText = "";
  private lastCombo = -1;
  private lastComboBarW = -1;
  private lastBannerText = "";
  private lastBannerColorHex = "";
  private lastPauseVisible: boolean | null = null;
  private lastGameOverVisible: boolean | null = null;

  constructor(
    scene: Scene,
    private readonly callbacks: HighwayHudCallbacks,
  ) {
    // --- Left HUD Panel (Hull Armor & Heavy Weapon) ---
    const leftPanel = new Actor({ pos: vec(LEFT_PANEL_X, TOP_PANEL_Y), z: 50 });
    leftPanel.graphics.use(
      new Rectangle({
        width: PANEL_W,
        height: PANEL_H,
        color: COLOR_PANEL_BG,
        strokeColor: COLOR_PANEL_BORDER,
        lineWidth: 2,
      }),
    );
    scene.add(leftPanel);

    scene.add(
      createUiLabel({
        text: "HULL ARMOR",
        pos: vec(LEFT_PANEL_X - 108, TOP_PANEL_Y - 56),
        size: 13,
        bold: true,
        color: COLOR_MUTED,
        z: 51,
      }),
    );
    this.hpValueLabel = createUiLabel({
      text: "100 / 100",
      pos: vec(LEFT_PANEL_X + 108, TOP_PANEL_Y - 56),
      size: 13,
      bold: true,
      color: Color.White,
      textAlign: TextAlign.Right,
      z: 51,
    });
    scene.add(this.hpValueLabel);

    const hpBg = new Actor({ pos: vec(LEFT_PANEL_X, TOP_PANEL_Y - 26), z: 51 });
    hpBg.graphics.use(new Rectangle({ width: HP_BAR_W, height: HP_BAR_H, color: COLOR_BAR_BG }));
    scene.add(hpBg);

    this.hpFillRect = new Rectangle({ width: HP_BAR_W, height: HP_BAR_H, color: COLOR_HP_HIGH });
    const hpFill = new Actor({
      pos: vec(LEFT_PANEL_X - HP_BAR_W / 2, TOP_PANEL_Y - 26),
      anchor: vec(0, 0.5),
      z: 52,
    });
    hpFill.graphics.use(this.hpFillRect);
    scene.add(hpFill);

    scene.add(
      createUiLabel({
        text: "HEAVY GADGET",
        pos: vec(LEFT_PANEL_X - 108, TOP_PANEL_Y + 4),
        size: 13,
        bold: true,
        color: COLOR_MUTED,
        z: 51,
      }),
    );
    this.gadgetTitleLabel = createUiLabel({
      text: "NONE",
      pos: vec(LEFT_PANEL_X - 108, TOP_PANEL_Y + 24),
      size: 20,
      bold: true,
      color: COLOR_MUTED,
      z: 51,
    });
    scene.add(this.gadgetTitleLabel);

    this.gadgetDetailLabel = createUiLabel({
      text: "Dock Weapons Van ramp",
      pos: vec(LEFT_PANEL_X - 108, TOP_PANEL_Y + 50),
      size: 13,
      color: COLOR_SUBTEXT,
      z: 51,
    });
    scene.add(this.gadgetDetailLabel);

    // --- Center Score & Sector Pill ---
    const scorePill = new Actor({ pos: vec(HIGHWAY_WIDTH / 2, 42), z: 50 });
    scorePill.graphics.use(
      new Rectangle({
        width: 310,
        height: 62,
        color: COLOR_PANEL_BG,
        strokeColor: COLOR_PANEL_BORDER,
        lineWidth: 2,
      }),
    );
    scene.add(scorePill);

    this.scoreLabel = createUiLabel({
      text: "0",
      pos: vec(HIGHWAY_WIDTH / 2, 28),
      size: 28,
      bold: true,
      color: COLOR_SCORE,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 51,
    });
    scene.add(this.scoreLabel);

    this.sectorLabel = createUiLabel({
      text: "SECTOR 1 · SUNSET COAST",
      pos: vec(HIGHWAY_WIDTH / 2, 56),
      size: 13,
      bold: true,
      color: Color.fromHex("#38bdf8"),
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 51,
    });
    scene.add(this.sectorLabel);

    // --- Combo Badge (child z is relative to parent z=50 so it stays beneath z=60 overlays!) ---
    this.comboActor = new Actor({ pos: vec(HIGHWAY_WIDTH / 2, 108), z: 50 });
    this.comboActor.graphics.use(
      new Rectangle({
        width: 170,
        height: 48,
        color: COLOR_COMBO_BG,
        strokeColor: COLOR_COMBO_BORDER,
        lineWidth: 2,
      }),
    );
    this.comboTitleLabel = createUiLabel({
      text: "2×",
      pos: vec(0, -10),
      size: 20,
      bold: true,
      color: COLOR_SCORE,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 1,
    });
    this.comboActor.addChild(this.comboTitleLabel);
    this.comboTierLabel = createUiLabel({
      text: "LOCKED IN",
      pos: vec(0, 7),
      size: 11,
      bold: true,
      color: Color.fromHex("#fb923c"),
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 1,
    });
    this.comboActor.addChild(this.comboTierLabel);

    const comboBarBg = new Actor({ pos: vec(0, 18), z: 1 });
    comboBarBg.graphics.use(
      new Rectangle({ width: COMBO_BAR_W, height: COMBO_BAR_H, color: COLOR_BAR_BG }),
    );
    this.comboActor.addChild(comboBarBg);

    this.comboBarFill = new Rectangle({
      width: COMBO_BAR_W,
      height: COMBO_BAR_H,
      color: COLOR_SCORE,
    });
    const comboBarFillActor = new Actor({
      pos: vec(-COMBO_BAR_W / 2, 18),
      anchor: vec(0, 0.5),
      z: 2,
    });
    comboBarFillActor.graphics.use(this.comboBarFill);
    this.comboActor.addChild(comboBarFillActor);
    scene.add(this.comboActor);

    // --- Status Banner (Weapons Van approach / Rearm / Sector transition) ---
    this.bannerBgActor = new Actor({ pos: vec(HIGHWAY_WIDTH / 2, 162), z: 53 });
    this.bannerBgRect = new Rectangle({
      width: 520,
      height: 36,
      color: COLOR_BANNER_BG,
      strokeColor: Color.fromHex("#4ade80"),
      lineWidth: 2,
    });
    this.bannerBgActor.graphics.use(this.bannerBgRect);
    this.bannerLabel = createUiLabel({
      text: "",
      pos: vec(0, 0),
      size: 17,
      bold: true,
      color: Color.fromHex("#4ade80"),
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 1,
    });
    this.bannerBgActor.addChild(this.bannerLabel);
    scene.add(this.bannerBgActor);

    // --- Right HUD Panel (Speedometer, Distance & Best) ---
    const rightPanel = new Actor({ pos: vec(RIGHT_PANEL_X, TOP_PANEL_Y), z: 50 });
    rightPanel.graphics.use(
      new Rectangle({
        width: PANEL_W,
        height: PANEL_H,
        color: COLOR_PANEL_BG,
        strokeColor: COLOR_PANEL_BORDER,
        lineWidth: 2,
      }),
    );
    scene.add(rightPanel);

    scene.add(
      createUiLabel({
        text: "SPEED",
        pos: vec(RIGHT_PANEL_X - 108, TOP_PANEL_Y - 56),
        size: 13,
        bold: true,
        color: COLOR_MUTED,
        z: 51,
      }),
    );
    this.speedValueLabel = createUiLabel({
      text: "102 MPH",
      pos: vec(RIGHT_PANEL_X + 108, TOP_PANEL_Y - 60),
      size: 26,
      bold: true,
      color: COLOR_SPEED_NORMAL,
      textAlign: TextAlign.Right,
      z: 51,
    });
    scene.add(this.speedValueLabel);

    const speedBg = new Actor({ pos: vec(RIGHT_PANEL_X, TOP_PANEL_Y - 18), z: 51 });
    speedBg.graphics.use(
      new Rectangle({ width: SPEED_BAR_W, height: SPEED_BAR_H, color: COLOR_BAR_BG }),
    );
    scene.add(speedBg);

    this.speedFillRect = new Rectangle({
      width: SPEED_BAR_W * 0.4,
      height: SPEED_BAR_H,
      color: COLOR_SPEED_NORMAL,
    });
    const speedFill = new Actor({
      pos: vec(RIGHT_PANEL_X - SPEED_BAR_W / 2, TOP_PANEL_Y - 18),
      anchor: vec(0, 0.5),
      z: 52,
    });
    speedFill.graphics.use(this.speedFillRect);
    scene.add(speedFill);

    this.distanceLabel = createUiLabel({
      text: "DIST  0.00 km",
      pos: vec(RIGHT_PANEL_X - 108, TOP_PANEL_Y + 12),
      size: 16,
      bold: true,
      color: Color.White,
      z: 51,
    });
    scene.add(this.distanceLabel);

    this.bestScoreLabel = createUiLabel({
      text: "BEST  0",
      pos: vec(RIGHT_PANEL_X - 108, TOP_PANEL_Y + 42),
      size: 15,
      bold: true,
      color: COLOR_SUBTEXT,
      z: 51,
    });
    scene.add(this.bestScoreLabel);

    // --- Bottom Xbox Controls Strip (cached once, zero per-frame draw cost) ---
    const bottomStrip = new Actor({ pos: vec(HIGHWAY_WIDTH / 2, HIGHWAY_HEIGHT - 22), z: 50 });
    bottomStrip.graphics.use(
      createCrispCanvas({
        width: 780,
        height: 36,
        draw: (ctx) => {
          ctx.fillStyle = "rgba(10, 16, 30, 0.84)";
          traceRoundedRect(ctx, 2, 2, 776, 32, 16);
          ctx.fill();
          ctx.strokeStyle = "rgba(71, 85, 105, 0.7)";
          ctx.lineWidth = 1.5;
          ctx.stroke();
          drawInlineHintLine(ctx, BOTTOM_HINT_TOKENS, 390, 18, {
            fontSize: 13,
            bold: true,
            color: "#e2e8f0",
            align: "center",
            glyphHeight: 19,
          });
        },
      }),
    );
    scene.add(bottomStrip);

    // --- Shared Dim Backdrop for Pause & Game Over ---
    this.overlayBackdrop = new Actor({
      pos: vec(HIGHWAY_WIDTH / 2, HIGHWAY_HEIGHT / 2),
      z: 60,
    });
    this.overlayBackdrop.graphics.use(
      new Rectangle({
        width: HIGHWAY_WIDTH,
        height: HIGHWAY_HEIGHT,
        color: COLOR_OVERLAY,
      }),
    );
    scene.add(this.overlayBackdrop);

    // --- Pause Overlay ---
    const pauseTitle = createUiLabel({
      text: "PAUSED",
      pos: vec(HIGHWAY_WIDTH / 2, 118),
      size: 56,
      bold: true,
      color: Color.White,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 62,
    });
    scene.add(pauseTitle);
    this.pauseActors.push(pauseTitle);

    const pauseGuideCard = new Actor({ pos: vec(HIGHWAY_WIDTH / 2, 344), z: 62 });
    pauseGuideCard.graphics.use(
      createCrispCanvas({
        width: 760,
        height: 336,
        draw: (ctx) => {
          ctx.fillStyle = "rgba(15, 23, 42, 0.95)";
          traceRoundedRect(ctx, 2, 2, 756, 332, 14);
          ctx.fill();
          ctx.strokeStyle = "#475569";
          ctx.lineWidth = 2;
          ctx.stroke();

          ctx.fillStyle = "#38bdf8";
          ctx.font = `800 18px ${UI_FONT_FAMILY}`;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText("CONTROLS & INTERCEPTOR INTEL", 28, 34);

          ctx.fillStyle = "#94a3b8";
          ctx.font = `700 13px ${UI_FONT_FAMILY}`;
          ctx.fillText("ACTION", 28, 68);
          ctx.fillText("XBOX", 295, 68);
          ctx.fillText("KEYBOARD / MOUSE", 460, 68);

          let rowY = 100;
          for (const row of PAUSE_CONTROL_ROWS) {
            ctx.fillStyle = "rgba(30, 41, 59, 0.55)";
            traceRoundedRect(ctx, 22, rowY - 14, 716, 28, 6);
            ctx.fill();

            ctx.fillStyle = "#f8fafc";
            ctx.font = `600 15px ${UI_FONT_FAMILY}`;
            ctx.textAlign = "left";
            ctx.fillText(row.action, 32, rowY);

            drawInlineHintLine(ctx, row.xbox, 305, rowY, {
              fontSize: 14,
              bold: true,
              color: "#e2e8f0",
              align: "left",
              glyphHeight: 20,
            });

            ctx.fillStyle = "#cbd5e1";
            ctx.font = `500 14px ${UI_FONT_FAMILY}`;
            ctx.fillText(row.kb, 460, rowY);
            rowY += 32;
          }

          ctx.fillStyle = "#4ade80";
          ctx.font = `700 13px ${UI_FONT_FAMILY}`;
          ctx.fillText(
            "TIP: Ram rivals off-road, dodge civilians & oil, and dock the Weapons Van for Smoke, Oil & Rockets!",
            28,
            306,
          );
        },
      }),
    );
    scene.add(pauseGuideCard);
    this.pauseActors.push(pauseGuideCard);

    this.pauseResumeBtn = createUiButton({
      text: "Resume Pursuit",
      pos: vec(HIGHWAY_WIDTH / 2 - 150, 578),
      width: 260,
      height: 58,
      color: COLOR_BTN_PRIMARY,
      selectedColor: COLOR_BTN_PRIMARY_FOCUSED,
      strokeColor: COLOR_BTN_PRIMARY_STROKE,
      fontSize: 22,
      z: 63,
      isEnabled: () => this.lastPauseVisible === true,
      onHover: () => {
        this.setPauseFocus(0);
      },
      onClick: () => {
        this.callbacks.onResume();
      },
    });
    scene.add(this.pauseResumeBtn.actor);

    this.pauseLauncherBtn = createUiButton({
      text: "Return to Launcher",
      pos: vec(HIGHWAY_WIDTH / 2 + 150, 578),
      width: 260,
      height: 58,
      color: COLOR_BTN_SECONDARY,
      selectedColor: COLOR_BTN_SECONDARY_FOCUSED,
      strokeColor: COLOR_BTN_SECONDARY_STROKE,
      fontSize: 22,
      z: 63,
      isEnabled: () => this.lastPauseVisible === true,
      onHover: () => {
        this.setPauseFocus(1);
      },
      onClick: () => {
        this.callbacks.onReturnToLauncher();
      },
    });
    scene.add(this.pauseLauncherBtn.actor);

    // --- Game Over Overlay ---
    const gameOverTitle = createUiLabel({
      text: "INTERCEPTOR WRECKED",
      pos: vec(HIGHWAY_WIDTH / 2, 178),
      size: 56,
      bold: true,
      color: Color.fromHex("#f87171"),
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 62,
    });
    scene.add(gameOverTitle);
    this.gameOverActors.push(gameOverTitle);

    const statsCard = new Actor({ pos: vec(HIGHWAY_WIDTH / 2, 344), z: 62 });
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
      pos: vec(HIGHWAY_WIDTH / 2, 286),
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
      pos: vec(HIGHWAY_WIDTH / 2, 326),
      size: 20,
      bold: true,
      color: COLOR_SUBTEXT,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 63,
    });
    scene.add(this.gameOverBestLabel);
    this.gameOverActors.push(this.gameOverBestLabel);

    this.gameOverDistanceLabel = createUiLabel({
      text: "",
      pos: vec(HIGHWAY_WIDTH / 2, 366),
      size: 20,
      bold: true,
      color: Color.fromHex("#38bdf8"),
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 63,
    });
    scene.add(this.gameOverDistanceLabel);
    this.gameOverActors.push(this.gameOverDistanceLabel);

    this.gameOverCombatLabel = createUiLabel({
      text: "",
      pos: vec(HIGHWAY_WIDTH / 2, 404),
      size: 19,
      bold: true,
      color: Color.White,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 63,
    });
    scene.add(this.gameOverCombatLabel);
    this.gameOverActors.push(this.gameOverCombatLabel);

    this.gameOverRetryBtn = createUiButton({
      text: "Play Again",
      pos: vec(HIGHWAY_WIDTH / 2 - 150, 520),
      width: 260,
      height: 58,
      color: COLOR_BTN_PRIMARY,
      selectedColor: COLOR_BTN_PRIMARY_FOCUSED,
      strokeColor: COLOR_BTN_PRIMARY_STROKE,
      fontSize: 22,
      z: 63,
      isEnabled: () => this.lastGameOverVisible === true,
      onHover: () => {
        this.setGameOverFocus(0);
      },
      onClick: () => {
        this.callbacks.onRestart();
      },
    });
    scene.add(this.gameOverRetryBtn.actor);

    this.gameOverLauncherBtn = createUiButton({
      text: "Return to Launcher",
      pos: vec(HIGHWAY_WIDTH / 2 + 150, 520),
      width: 260,
      height: 58,
      color: COLOR_BTN_SECONDARY,
      selectedColor: COLOR_BTN_SECONDARY_FOCUSED,
      strokeColor: COLOR_BTN_SECONDARY_STROKE,
      fontSize: 22,
      z: 63,
      isEnabled: () => this.lastGameOverVisible === true,
      onHover: () => {
        this.setGameOverFocus(1);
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

  sync(state: HighwayMatchState): void {
    // Hull bar
    const hp = Math.max(0, Math.round(state.playerHp));
    const maxHp = Math.max(1, Math.round(state.playerMaxHp));
    if (hp !== this.lastHp || maxHp !== this.lastMaxHp) {
      this.lastHp = hp;
      this.lastMaxHp = maxHp;
      const ratio = Math.max(0, Math.min(1, hp / maxHp));
      this.hpFillRect.width = Math.max(0.01, HP_BAR_W * ratio);
      this.hpFillRect.color =
        ratio > 0.55 ? COLOR_HP_HIGH : ratio > 0.25 ? COLOR_HP_MID : COLOR_HP_LOW;
      this.hpValueLabel.text = `${String(hp)} / ${String(maxHp)}`;
    }

    // Active Heavy Weapon
    if (state.activeGadget !== this.lastGadget || state.gadgetAmmo !== this.lastGadgetAmmo) {
      this.lastGadget = state.activeGadget;
      this.lastGadgetAmmo = state.gadgetAmmo;
      this.gadgetTitleLabel.font.color = GADGET_COLORS[state.activeGadget];
      if (state.activeGadget === "none") {
        this.gadgetTitleLabel.text = "NONE EQUIPPED";
        this.gadgetDetailLabel.text = "Dock Weapons Van ramp";
      } else {
        const spec = GADGET_SPECS[state.activeGadget];
        this.gadgetTitleLabel.text = spec.label;
        const pips =
          "●".repeat(state.gadgetAmmo) + "○".repeat(Math.max(0, spec.maxAmmo - state.gadgetAmmo));
        this.gadgetDetailLabel.text = `${pips}  (${String(state.gadgetAmmo)}/${String(spec.maxAmmo)})`;
      }
    }

    // Score & Best Score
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

    // Sector
    if (state.sector !== this.lastSector) {
      this.lastSector = state.sector;
      const theme = getSectorTheme(state.sector);
      this.sectorLabel.text = `SECTOR ${String(state.sector)} · ${theme.name}`;
      this.sectorLabel.font.color = Color.fromHex(theme.accentHex);
    }

    // Speedometer
    const mph = Math.round(state.speedMph);
    if (mph !== this.lastSpeedMph) {
      this.lastSpeedMph = mph;
      this.speedValueLabel.text = `${String(mph)} MPH`;
      const ratio = Math.max(
        0,
        Math.min(1, (mph - MIN_SPEED_MPH) / Math.max(1, MAX_SPEED_MPH - MIN_SPEED_MPH)),
      );
      this.speedFillRect.width = Math.max(4, SPEED_BAR_W * ratio);
      const speedColor =
        mph >= 165 ? COLOR_SPEED_REDLINE : mph >= 130 ? COLOR_SPEED_FAST : COLOR_SPEED_NORMAL;
      this.speedFillRect.color = speedColor;
      this.speedValueLabel.font.color = speedColor;
    }

    // Distance
    const distKm = (state.distanceMeters / 1000).toFixed(2);
    if (distKm !== this.lastDistText) {
      this.lastDistText = distKm;
      this.distanceLabel.text = `DIST  ${distKm} km`;
    }

    // Combo badge
    const showCombo = state.combo >= 2;
    this.comboActor.graphics.isVisible = showCombo;
    this.comboTitleLabel.graphics.isVisible = showCombo;
    this.comboTierLabel.graphics.isVisible = showCombo;
    for (const child of this.comboActor.children) {
      if (child instanceof Actor) {
        child.graphics.isVisible = showCombo;
      }
    }
    if (showCombo) {
      if (state.combo !== this.lastCombo) {
        this.lastCombo = state.combo;
        const tier = getComboTierInfo(state.combo);
        this.comboTitleLabel.text = `${String(tier.multiplier)}× COMBO`;
        this.comboTierLabel.text = tier.label;
      }
      const nextBarW = Math.max(
        1,
        Math.round(COMBO_BAR_W * Math.max(0, Math.min(1, state.comboTimerSec / COMBO_DECAY_SEC))),
      );
      if (nextBarW !== this.lastComboBarW) {
        this.lastComboBarW = nextBarW;
        this.comboBarFill.width = nextBarW;
      }
    }

    // Status Banner
    const bannerVisible = state.statusBannerTimerSec > 0 && state.statusBannerText.length > 0;
    this.bannerBgActor.graphics.isVisible = bannerVisible;
    this.bannerLabel.graphics.isVisible = bannerVisible;
    if (bannerVisible) {
      if (state.statusBannerText !== this.lastBannerText) {
        this.lastBannerText = state.statusBannerText;
        this.bannerLabel.text = state.statusBannerText;
      }
      if (state.statusBannerColorHex !== this.lastBannerColorHex) {
        this.lastBannerColorHex = state.statusBannerColorHex;
        const c = Color.fromHex(state.statusBannerColorHex);
        this.bannerBgRect.strokeColor = c;
        this.bannerLabel.font.color = c;
      }
    }

    // Pause / Game Over overlays
    const pauseVisible = state.isPaused && !state.isGameOver;
    const gameOverVisible = state.isGameOver;
    if (pauseVisible !== this.lastPauseVisible || gameOverVisible !== this.lastGameOverVisible) {
      if (gameOverVisible) {
        const km = (state.distanceMeters / 1000).toFixed(2);
        this.gameOverScoreLabel.text = `FINAL SCORE: ${Math.floor(state.score).toLocaleString("en-US")}`;
        this.gameOverBestLabel.text = `BEST SCORE: ${Math.floor(state.bestScore).toLocaleString("en-US")}`;
        this.gameOverDistanceLabel.text = `DISTANCE: ${km} km   ·   SECTOR ${String(state.sector)}`;
        this.gameOverCombatLabel.text = `ENEMIES WRECKED: ${String(state.enemiesDestroyed)}   ·   VANS DOCKED: ${String(state.vansDocked)}`;
      }
      this.setOverlaysVisible(pauseVisible, gameOverVisible);
    }
  }

  private setOverlaysVisible(pauseVisible: boolean, gameOverVisible: boolean): void {
    this.lastPauseVisible = pauseVisible;
    this.lastGameOverVisible = gameOverVisible;
    this.overlayBackdrop.graphics.isVisible = pauseVisible || gameOverVisible;

    for (const actor of this.pauseActors) {
      actor.graphics.isVisible = pauseVisible;
    }
    this.pauseResumeBtn.setVisible(pauseVisible);
    this.pauseLauncherBtn.setVisible(pauseVisible);

    for (const actor of this.gameOverActors) {
      actor.graphics.isVisible = gameOverVisible;
    }
    this.gameOverRetryBtn.setVisible(gameOverVisible);
    this.gameOverLauncherBtn.setVisible(gameOverVisible);
  }
}
