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

const PAUSE_GUIDE_BG_HEX = "rgba(15, 23, 42, 0.94)";
const PAUSE_GUIDE_BORDER_HEX = "#475569";
const PAUSE_GUIDE_BODY_HEX = "#cbd5e1";

const PAUSE_CONTROL_ROWS: readonly {
  readonly action: string;
  readonly tokens: readonly InlineHintToken[];
}[] = [
  { action: "Steer Left / Right", tokens: [{ glyph: "LS" }] },
  { action: "Accelerate", tokens: [{ glyph: "RT" }] },
  { action: "Brake", tokens: [{ glyph: "LT" }] },
  { action: "Machine Guns", tokens: [{ glyph: "RB" }] },
  { action: "Heavy Gadget", tokens: [{ glyph: "A" }] },
  { action: "Pause / Resume", tokens: [{ glyph: "MENU" }] },
];

const PAUSE_GUIDE_TIPS: readonly {
  readonly title: string;
  readonly colorHex: string;
  readonly line1: readonly InlineHintToken[];
  readonly line2: readonly InlineHintToken[];
}[] = [
  {
    title: "RAMMING & MACHINE GUNS",
    colorHex: "#fde047",
    line1: ["Shove rivals off the road for instant fiery crashes."],
    line2: ["Hold ", { glyph: "RB" }, " to shred lighter pursuit cars ahead."],
  },
  {
    title: "WEAPONS VAN DOCKING",
    colorHex: "#4ade80",
    line1: ["Pull into the moving van's glowing green rear ramp"],
    line2: ["to repair hull armor and equip heavy gadgets."],
  },
  {
    title: "HEAVY GADGETS & SLINGSHOT",
    colorHex: "#c084fc",
    line1: ["Press ", { glyph: "A" }, " for Smoke Screen, Oil Slick, or Rockets."],
    line2: ["Surge ahead with ", { glyph: "RT" }, " to drop smoke & oil on tails."],
  },
  {
    title: "CIVILIANS & COMBO STREAK",
    colorHex: "#fb923c",
    line1: ["Dodge pastel civilians & oil slicks to protect your"],
    line2: ["multiplier (up to 8×) across four coastal sectors."],
  },
];

export interface HighwayHudCallbacks {
  readonly onResume: () => void;
  readonly onRestart: () => void;
  readonly onReturnToLauncher: () => void;
  readonly onHoverPauseButton?: (index: number) => void;
  readonly onHoverGameOverButton?: (index: number) => void;
}

export class HighwayHud {
  private readonly hpFillActor: Actor;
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
  private lastDistHundredthsKm = -1;
  private lastCombo = -1;
  private lastComboBarW = -1;
  private lastComboVisible: boolean | null = null;
  private lastBannerText = "";
  private lastBannerColorHex = "";
  private lastBannerVisible: boolean | null = null;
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
    this.hpFillActor = new Actor({
      pos: vec(LEFT_PANEL_X - HP_BAR_W / 2, TOP_PANEL_Y - 26),
      anchor: vec(0, 0.5),
      z: 52,
    });
    this.hpFillActor.graphics.use(this.hpFillRect);
    scene.add(this.hpFillActor);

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
      width: 390,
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

    // --- Pause Overlay (Dual-panel layout mirroring Riff & Reload) ---
    const cardWidth = 516;
    const cardHeight = 388;
    const cardY = 304;
    const drawCardFrame = (ctx: CanvasRenderingContext2D): void => {
      traceRoundedRect(ctx, 1.5, 1.5, cardWidth - 3, cardHeight - 3, 10);
      ctx.fillStyle = PAUSE_GUIDE_BG_HEX;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = PAUSE_GUIDE_BORDER_HEX;
      ctx.stroke();
    };

    // Left Card: Xbox Controller Reference with faint dotted leader lines
    const controlsCard = new Actor({
      name: "pause-controls-card",
      pos: vec(356, cardY),
      width: cardWidth,
      height: cardHeight,
      z: 62,
    });
    controlsCard.graphics.use(
      createCrispCanvas({
        width: cardWidth,
        height: cardHeight,
        cache: true,
        draw: (ctx: CanvasRenderingContext2D) => {
          drawCardFrame(ctx);

          ctx.font = `700 20px ${UI_FONT_FAMILY}`;
          ctx.fillStyle = "#fde047";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("CONTROLS", cardWidth / 2, 30);

          for (let i = 0; i < PAUSE_CONTROL_ROWS.length; i += 1) {
            const row = PAUSE_CONTROL_ROWS[i];
            if (!row) continue;
            const rowY = 86 + i * 48;

            ctx.font = `700 16px ${UI_FONT_FAMILY}`;
            ctx.fillStyle = PAUSE_GUIDE_BODY_HEX;
            ctx.textAlign = "left";
            ctx.textBaseline = "middle";
            ctx.fillText(row.action, 28, rowY);
            const actionWidth = ctx.measureText(row.action).width;

            const iconsWidth = drawInlineHintLine(ctx, row.tokens, cardWidth - 28, rowY, {
              fontSize: 15,
              bold: true,
              color: "#94a3b8",
              align: "right",
              glyphHeight: 23,
            });

            // Faint vertically-aligned dotted leader line connecting action label to Xbox button icon
            const dotGrid = 8;
            const dotStartX = Math.ceil((28 + actionWidth + 14) / dotGrid) * dotGrid;
            const dotEndX = Math.floor((cardWidth - 28 - iconsWidth - 14) / dotGrid) * dotGrid;
            if (dotEndX > dotStartX) {
              ctx.save();
              ctx.strokeStyle = "rgba(148, 163, 184, 0.24)";
              ctx.lineWidth = 1.6;
              ctx.lineCap = "round";
              ctx.setLineDash([1, 7]);
              ctx.beginPath();
              ctx.moveTo(dotStartX, rowY + 1);
              ctx.lineTo(dotEndX, rowY + 1);
              ctx.stroke();
              ctx.restore();
            }
          }
        },
      }),
    );
    scene.add(controlsCard);
    this.pauseActors.push(controlsCard);

    // Right Card: How To Play / Gameplay Instructions
    const tipsCard = new Actor({
      name: "pause-tips-card",
      pos: vec(924, cardY),
      width: cardWidth,
      height: cardHeight,
      z: 62,
    });
    tipsCard.graphics.use(
      createCrispCanvas({
        width: cardWidth,
        height: cardHeight,
        cache: true,
        draw: (ctx: CanvasRenderingContext2D) => {
          drawCardFrame(ctx);

          ctx.font = `700 20px ${UI_FONT_FAMILY}`;
          ctx.fillStyle = "#38bdf8";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("HOW TO PLAY", cardWidth / 2, 30);

          for (let i = 0; i < PAUSE_GUIDE_TIPS.length; i += 1) {
            const tip = PAUSE_GUIDE_TIPS[i];
            if (!tip) continue;
            const baseY = 72 + i * 84;

            ctx.font = `700 15px ${UI_FONT_FAMILY}`;
            ctx.fillStyle = tip.colorHex;
            ctx.textAlign = "left";
            ctx.textBaseline = "middle";
            ctx.fillText(tip.title, 28, baseY);

            drawInlineHintLine(ctx, tip.line1, 28, baseY + 24, {
              fontSize: 14,
              color: PAUSE_GUIDE_BODY_HEX,
              align: "left",
              glyphHeight: 19,
            });
            drawInlineHintLine(ctx, tip.line2, 28, baseY + 47, {
              fontSize: 14,
              color: PAUSE_GUIDE_BODY_HEX,
              align: "left",
              glyphHeight: 19,
            });
          }
        },
      }),
    );
    scene.add(tipsCard);
    this.pauseActors.push(tipsCard);

    this.pauseResumeBtn = createUiButton({
      text: "Resume",
      pos: vec(HIGHWAY_WIDTH / 2 - 140, 582),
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
      pos: vec(HIGHWAY_WIDTH / 2 + 140, 582),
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

  sync(state: HighwayMatchState): void {
    // Hull bar
    const hp = Math.max(0, Math.round(state.playerHp));
    const maxHp = Math.max(1, Math.round(state.playerMaxHp));
    if (hp !== this.lastHp || maxHp !== this.lastMaxHp) {
      this.lastHp = hp;
      this.lastMaxHp = maxHp;
      const ratio = Math.max(0, Math.min(1, hp / maxHp));
      this.hpFillActor.graphics.isVisible = hp > 0;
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

    // Distance (integer hundredths-of-a-km check avoids per-frame string allocation)
    const distHundredthsKm = Math.round(Math.max(0, state.distanceMeters) / 10);
    if (distHundredthsKm !== this.lastDistHundredthsKm) {
      this.lastDistHundredthsKm = distHundredthsKm;
      this.distanceLabel.text = `DIST  ${(distHundredthsKm / 100).toFixed(2)} km`;
    }

    // Combo badge
    const showCombo = state.combo >= 2;
    if (showCombo !== this.lastComboVisible) {
      this.lastComboVisible = showCombo;
      this.comboActor.graphics.isVisible = showCombo;
      this.comboTitleLabel.graphics.isVisible = showCombo;
      this.comboTierLabel.graphics.isVisible = showCombo;
      for (const child of this.comboActor.children) {
        if (child instanceof Actor) {
          child.graphics.isVisible = showCombo;
        }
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
    if (bannerVisible !== this.lastBannerVisible) {
      this.lastBannerVisible = bannerVisible;
      this.bannerBgActor.graphics.isVisible = bannerVisible;
      this.bannerLabel.graphics.isVisible = bannerVisible;
    }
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
