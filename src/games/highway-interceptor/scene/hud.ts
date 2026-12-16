import {
  Actor,
  BaseAlign,
  Color,
  CoordPlane,
  Label,
  Rectangle,
  TextAlign,
  vec,
  type Scene,
} from "excalibur";
import {
  createPauseControlsCardCanvas,
  createPauseTipsCardCanvas,
  type PauseControlRow,
  type PauseGuideTip,
} from "../../../shared/pauseGuide.ts";
import { PauseGameOverOverlay } from "../../../shared/pauseOverlay.ts";
import { optimizeStaticActor } from "../../../shared/poolable.ts";
import { SCORE_FORMATTER, createUiLabel, getCachedColor } from "../../../shared/ui.ts";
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
const COLOR_DISTANCE_LINE3 = Color.fromHex("#38bdf8");

const GADGET_COLORS: Readonly<Record<GadgetKind, Color>> = {
  none: Color.fromHex("#94a3b8"),
  smoke_screen: Color.fromHex(GADGET_SPECS.smoke_screen.accentHex),
  oil_slick: Color.fromHex(GADGET_SPECS.oil_slick.accentHex),
  roof_rockets: Color.fromHex(GADGET_SPECS.roof_rockets.accentHex),
};

const PAUSE_CONTROL_ROWS: readonly PauseControlRow[] = [
  { action: "Steer Left / Right", tokens: [{ glyph: "LS" }] },
  { action: "Accelerate", tokens: [{ glyph: "RT" }] },
  { action: "Brake", tokens: [{ glyph: "LT" }] },
  { action: "Machine Guns", tokens: [{ glyph: "RB" }] },
  { action: "Heavy Gadget", tokens: [{ glyph: "A" }] },
  { action: "Pause / Resume", tokens: [{ glyph: "MENU" }] },
];

const PAUSE_GUIDE_TIPS: readonly PauseGuideTip[] = [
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
  readonly overlay: PauseGameOverOverlay;

  private readonly hpFillActor: Actor;
  private readonly hpFillRect: Rectangle;
  private readonly hpValueLabel: Label;
  private readonly gadgetTitleLabel: Label;
  private readonly gadgetDetailLabel: Label;

  private readonly scoreLabel: Label;
  private readonly sectorLabel: Label;

  private readonly speedValueLabel: Label;
  private readonly speedFillActor: Actor;
  private readonly speedFillRect: Rectangle;
  private readonly distanceLabel: Label;
  private readonly bestScoreLabel: Label;

  private readonly comboActor: Actor;
  private readonly comboTitleLabel: Label;
  private readonly comboTierLabel: Label;
  private readonly comboBarFillActor: Actor;

  private readonly bannerBgActor: Actor;
  private readonly bannerBgRect: Rectangle;
  private readonly bannerLabel: Label;

  // Cached values for zero-churn HUD updates
  private lastHp = -1;
  private lastMaxHp = -1;
  private lastHpColorTier = 2;
  private lastGadget: GadgetKind | null = null;
  private lastGadgetAmmo = -1;
  private lastScore = -1;
  private lastBestScore = -1;
  private lastSector = -1;
  private lastSpeedMph = -1;
  private lastSpeedLabelMph = -1;
  private lastSpeedTextTimeSec = -1;
  private lastSpeedColorTier = 0;
  private lastDistHundredthsKm = -1;
  private lastCombo = -1;
  private lastComboBarW = -1;
  private lastComboVisible: boolean | null = null;
  private lastBannerText = "";
  private lastBannerColorHex = "";
  private lastBannerVisible: boolean | null = null;
  private lastOverlayPauseVisible = false;
  private lastOverlayGameOverVisible = false;

  constructor(scene: Scene, callbacks: HighwayHudCallbacks) {
    // --- Left HUD Panel (Hull Armor & Heavy Weapon) ---
    const leftPanel = new Actor({
      pos: vec(LEFT_PANEL_X, TOP_PANEL_Y),
      z: 50,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(leftPanel, { screenSpace: true });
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

    const hullTitleLabel = createUiLabel({
      text: "HULL ARMOR",
      pos: vec(LEFT_PANEL_X - 108, TOP_PANEL_Y - 56),
      size: 13,
      bold: true,
      color: COLOR_MUTED,
      z: 51,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(hullTitleLabel, { screenSpace: true });
    scene.add(hullTitleLabel);

    this.hpValueLabel = createUiLabel({
      text: "100 / 100",
      pos: vec(LEFT_PANEL_X + 108, TOP_PANEL_Y - 56),
      size: 13,
      bold: true,
      color: Color.White,
      textAlign: TextAlign.Right,
      z: 51,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.hpValueLabel, { screenSpace: true });
    scene.add(this.hpValueLabel);

    const hpBg = new Actor({
      pos: vec(LEFT_PANEL_X, TOP_PANEL_Y - 26),
      z: 51,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(hpBg, { screenSpace: true });
    hpBg.graphics.use(new Rectangle({ width: HP_BAR_W, height: HP_BAR_H, color: COLOR_BAR_BG }));
    scene.add(hpBg);

    this.hpFillRect = new Rectangle({ width: HP_BAR_W, height: HP_BAR_H, color: COLOR_HP_HIGH });
    this.hpFillActor = new Actor({
      pos: vec(LEFT_PANEL_X - HP_BAR_W / 2, TOP_PANEL_Y - 26),
      anchor: vec(0, 0.5),
      z: 52,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.hpFillActor, { screenSpace: true });
    this.hpFillActor.graphics.use(this.hpFillRect);
    scene.add(this.hpFillActor);

    const heavyGadgetLabel = createUiLabel({
      text: "HEAVY GADGET",
      pos: vec(LEFT_PANEL_X - 108, TOP_PANEL_Y + 4),
      size: 13,
      bold: true,
      color: COLOR_MUTED,
      z: 51,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(heavyGadgetLabel, { screenSpace: true });
    scene.add(heavyGadgetLabel);

    this.gadgetTitleLabel = createUiLabel({
      text: "NONE",
      pos: vec(LEFT_PANEL_X - 108, TOP_PANEL_Y + 24),
      size: 20,
      bold: true,
      color: COLOR_MUTED,
      z: 51,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.gadgetTitleLabel, { screenSpace: true });
    scene.add(this.gadgetTitleLabel);

    this.gadgetDetailLabel = createUiLabel({
      text: "Dock Weapons Van ramp",
      pos: vec(LEFT_PANEL_X - 108, TOP_PANEL_Y + 50),
      size: 13,
      color: COLOR_SUBTEXT,
      z: 51,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.gadgetDetailLabel, { screenSpace: true });
    scene.add(this.gadgetDetailLabel);

    // --- Center Score & Sector Pill ---
    const scorePill = new Actor({
      pos: vec(HIGHWAY_WIDTH / 2, 42),
      z: 50,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(scorePill, { screenSpace: true });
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
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.scoreLabel, { screenSpace: true });
    scene.add(this.scoreLabel);

    this.sectorLabel = createUiLabel({
      text: "SECTOR 1 · SUNSET COAST",
      pos: vec(HIGHWAY_WIDTH / 2, 56),
      size: 13,
      bold: true,
      color: getCachedColor("#38bdf8"),
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 51,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.sectorLabel, { screenSpace: true });
    scene.add(this.sectorLabel);

    // --- Combo Badge (child z is relative to parent z=50 so it stays beneath z=60 overlays!) ---
    this.comboActor = new Actor({
      pos: vec(HIGHWAY_WIDTH / 2, 108),
      z: 50,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.comboActor, { screenSpace: true });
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
    optimizeStaticActor(this.comboTitleLabel);
    this.comboActor.addChild(this.comboTitleLabel);

    this.comboTierLabel = createUiLabel({
      text: "LOCKED IN",
      pos: vec(0, 7),
      size: 11,
      bold: true,
      color: getCachedColor("#fb923c"),
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 1,
    });
    optimizeStaticActor(this.comboTierLabel);
    this.comboActor.addChild(this.comboTierLabel);

    const comboBarBg = new Actor({ pos: vec(0, 18), z: 1 });
    optimizeStaticActor(comboBarBg);
    comboBarBg.graphics.use(
      new Rectangle({ width: COMBO_BAR_W, height: COMBO_BAR_H, color: COLOR_BAR_BG }),
    );
    this.comboActor.addChild(comboBarBg);

    const comboBarFill = new Rectangle({
      width: COMBO_BAR_W,
      height: COMBO_BAR_H,
      color: COLOR_SCORE,
    });
    this.comboBarFillActor = new Actor({
      pos: vec(-COMBO_BAR_W / 2, 18),
      anchor: vec(0, 0.5),
      z: 2,
    });
    optimizeStaticActor(this.comboBarFillActor);
    this.comboBarFillActor.graphics.use(comboBarFill);
    this.comboActor.addChild(this.comboBarFillActor);
    scene.add(this.comboActor);

    // --- Status Banner (Weapons Van approach / Rearm / Sector transition) ---
    this.bannerBgActor = new Actor({
      pos: vec(HIGHWAY_WIDTH / 2, 162),
      z: 53,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bannerBgActor, { screenSpace: true });
    this.bannerBgRect = new Rectangle({
      width: 390,
      height: 36,
      color: COLOR_BANNER_BG,
      strokeColor: getCachedColor("#4ade80"),
      lineWidth: 2,
    });
    this.bannerBgActor.graphics.use(this.bannerBgRect);
    this.bannerLabel = createUiLabel({
      text: "",
      pos: vec(0, 0),
      size: 17,
      bold: true,
      color: getCachedColor("#4ade80"),
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
      z: 1,
    });
    optimizeStaticActor(this.bannerLabel);
    this.bannerBgActor.addChild(this.bannerLabel);
    scene.add(this.bannerBgActor);

    // --- Right HUD Panel (Speedometer, Distance & Best) ---
    const rightPanel = new Actor({
      pos: vec(RIGHT_PANEL_X, TOP_PANEL_Y),
      z: 50,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(rightPanel, { screenSpace: true });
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

    const speedTitleLabel = createUiLabel({
      text: "SPEED",
      pos: vec(RIGHT_PANEL_X - 108, TOP_PANEL_Y - 56),
      size: 13,
      bold: true,
      color: COLOR_MUTED,
      z: 51,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(speedTitleLabel, { screenSpace: true });
    scene.add(speedTitleLabel);

    this.speedValueLabel = createUiLabel({
      text: "102 MPH",
      pos: vec(RIGHT_PANEL_X + 108, TOP_PANEL_Y - 60),
      size: 26,
      bold: true,
      color: COLOR_SPEED_NORMAL,
      textAlign: TextAlign.Right,
      z: 51,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.speedValueLabel, { screenSpace: true });
    scene.add(this.speedValueLabel);

    const speedBg = new Actor({
      pos: vec(RIGHT_PANEL_X, TOP_PANEL_Y - 18),
      z: 51,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(speedBg, { screenSpace: true });
    speedBg.graphics.use(
      new Rectangle({ width: SPEED_BAR_W, height: SPEED_BAR_H, color: COLOR_BAR_BG }),
    );
    scene.add(speedBg);

    this.speedFillRect = new Rectangle({
      width: SPEED_BAR_W,
      height: SPEED_BAR_H,
      color: COLOR_SPEED_NORMAL,
    });
    this.speedFillActor = new Actor({
      pos: vec(RIGHT_PANEL_X - SPEED_BAR_W / 2, TOP_PANEL_Y - 18),
      anchor: vec(0, 0.5),
      z: 52,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.speedFillActor, { screenSpace: true });
    this.speedFillActor.scale.setTo(0.4, 1);
    this.speedFillActor.graphics.use(this.speedFillRect);
    scene.add(this.speedFillActor);

    this.distanceLabel = createUiLabel({
      text: "DIST  0.00 km",
      pos: vec(RIGHT_PANEL_X - 108, TOP_PANEL_Y + 12),
      size: 16,
      bold: true,
      color: Color.White,
      z: 51,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.distanceLabel, { screenSpace: true });
    scene.add(this.distanceLabel);

    this.bestScoreLabel = createUiLabel({
      text: "BEST  0",
      pos: vec(RIGHT_PANEL_X - 108, TOP_PANEL_Y + 42),
      size: 15,
      bold: true,
      color: COLOR_SUBTEXT,
      z: 51,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bestScoreLabel, { screenSpace: true });
    scene.add(this.bestScoreLabel);

    // --- Shared Pause & Game Over Overlay ---
    this.overlay = new PauseGameOverOverlay({
      scene,
      width: HIGHWAY_WIDTH,
      height: HIGHWAY_HEIGHT,
      gameOverTitle: "INTERCEPTOR WRECKED",
      line3Color: COLOR_DISTANCE_LINE3,
      createControlsCard: () =>
        createPauseControlsCardCanvas({
          rows: PAUSE_CONTROL_ROWS,
          rowStartY: 86,
          rowStepY: 48,
        }),
      createTipsCard: () =>
        createPauseTipsCardCanvas({
          tips: PAUSE_GUIDE_TIPS,
        }),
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

  sync(state: HighwayMatchState): void {
    // Hull bar
    const hp = Math.max(0, Math.round(state.playerHp));
    const maxHp = Math.max(1, Math.round(state.playerMaxHp));
    if (hp !== this.lastHp || maxHp !== this.lastMaxHp) {
      this.lastHp = hp;
      this.lastMaxHp = maxHp;
      const ratio = Math.max(0, Math.min(1, hp / maxHp));
      this.hpFillActor.graphics.isVisible = hp > 0;
      this.hpFillActor.scale.setTo(ratio, 1);
      const hpColorTier = ratio > 0.55 ? 2 : ratio > 0.25 ? 1 : 0;
      if (hpColorTier !== this.lastHpColorTier) {
        this.lastHpColorTier = hpColorTier;
        this.hpFillRect.color =
          hpColorTier === 2 ? COLOR_HP_HIGH : hpColorTier === 1 ? COLOR_HP_MID : COLOR_HP_LOW;
      }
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
      this.scoreLabel.text = SCORE_FORMATTER.format(score);
    }
    const best = Math.floor(state.bestScore);
    if (best !== this.lastBestScore) {
      this.lastBestScore = best;
      this.bestScoreLabel.text = `BEST  ${SCORE_FORMATTER.format(best)}`;
    }

    // Sector
    if (state.sector !== this.lastSector) {
      this.lastSector = state.sector;
      const theme = getSectorTheme(state.sector);
      this.sectorLabel.text = `SECTOR ${String(state.sector)} · ${theme.name}`;
      this.sectorLabel.font.color = getCachedColor(theme.accentHex);
    }

    // Speedometer (bar & color update immediately; label re-rasterization throttled to >=2 MPH or >=60ms)
    const mph = Math.round(state.speedMph);
    if (mph !== this.lastSpeedMph) {
      this.lastSpeedMph = mph;
      const ratio = Math.max(
        0,
        Math.min(1, (mph - MIN_SPEED_MPH) / Math.max(1, MAX_SPEED_MPH - MIN_SPEED_MPH)),
      );
      this.speedFillActor.scale.setTo(Math.max(4 / SPEED_BAR_W, ratio), 1);
      const speedColorTier = mph >= 165 ? 2 : mph >= 130 ? 1 : 0;
      if (speedColorTier !== this.lastSpeedColorTier) {
        this.lastSpeedColorTier = speedColorTier;
        const speedColor =
          speedColorTier === 2
            ? COLOR_SPEED_REDLINE
            : speedColorTier === 1
              ? COLOR_SPEED_FAST
              : COLOR_SPEED_NORMAL;
        this.speedFillRect.color = speedColor;
        this.speedValueLabel.font.color = speedColor;
      }
      const elapsedSpeedMs = (state.elapsedSec - this.lastSpeedTextTimeSec) * 1000;
      if (
        this.lastSpeedLabelMph < 0 ||
        elapsedSpeedMs < 0 ||
        Math.abs(mph - this.lastSpeedLabelMph) >= 2 ||
        elapsedSpeedMs >= 60 ||
        state.isPaused ||
        state.isGameOver
      ) {
        this.lastSpeedLabelMph = mph;
        this.lastSpeedTextTimeSec = state.elapsedSec;
        this.speedValueLabel.text = `${String(mph)} MPH`;
      }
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
        this.comboBarFillActor.scale.setTo(nextBarW / COMBO_BAR_W, 1);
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
        const c = getCachedColor(state.statusBannerColorHex);
        this.bannerBgRect.strokeColor = c;
        this.bannerLabel.font.color = c;
      }
    }

    // Pause / Game Over overlays
    const pauseVisible = state.isPaused && !state.isGameOver;
    const gameOverVisible = state.isGameOver;
    if (
      pauseVisible !== this.lastOverlayPauseVisible ||
      gameOverVisible !== this.lastOverlayGameOverVisible
    ) {
      this.lastOverlayPauseVisible = pauseVisible;
      this.lastOverlayGameOverVisible = gameOverVisible;
      if (gameOverVisible) {
        const km = (state.distanceMeters / 1000).toFixed(2);
        this.overlay.sync({
          showPause: false,
          showGameOver: true,
          scoreText: `FINAL SCORE: ${SCORE_FORMATTER.format(Math.floor(state.score))}`,
          bestText: `BEST SCORE: ${SCORE_FORMATTER.format(Math.floor(state.bestScore))}`,
          line3Text: `DISTANCE: ${km} km   ·   SECTOR ${String(state.sector)}`,
          line4Text: `ENEMIES WRECKED: ${String(state.enemiesDestroyed)}   ·   VANS DOCKED: ${String(state.vansDocked)}`,
        });
      } else {
        this.overlay.sync({
          showPause: pauseVisible,
          showGameOver: false,
        });
      }
    }
  }
}
