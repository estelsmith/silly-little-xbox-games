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
import {
  bindPointerClick,
  createUiButton,
  createUiLabel,
  type PointerClickHandle,
  type UiButtonHandle,
} from "../../../shared/ui.ts";
import type { WeaponComponent } from "../components/weaponComponent.ts";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  COMBO_DECAY_SEC,
  MAX_GRENADES,
  PLAYER_MAX_HP,
} from "../config.ts";
import { getComboTierInfo, type MatchState } from "../state/matchState.ts";
import { ENCORE_PERKS, type EncorePerkDefinition, type EncorePerkId } from "../state/perks.ts";
import { getPerkIconGraphic } from "./perkIcons.ts";

const HP_BAR_WIDTH = 220;
const HP_BAR_HEIGHT = 18;
const INTENSITY_BAR_WIDTH = 180;
const INTENSITY_BAR_HEIGHT = 10;
const AMP_BAR_WIDTH = 180;
const AMP_BAR_HEIGHT = 7;
const BOSS_BAR_WIDTH = 440;
const BOSS_BAR_HEIGHT = 16;
const OWNED_PERK_ICON_SIZE = 28;
const OWNED_PERK_ICON_START_X = 48 + OWNED_PERK_ICON_SIZE / 2;
const OWNED_PERK_ICON_Y = 116;
const OWNED_PERK_ICON_STEP = 34;
const PERK_CARD_ICON_SIZE = 38;
const PERK_CARD_SPACING = 348;
const COMBO_BADGE_WIDTH = 166;
const COMBO_BADGE_HEIGHT = 56;
const COMBO_TIMER_BAR_WIDTH = 144;
const COMBO_TIMER_BAR_HEIGHT = 5;
const COMBO_BADGE_X = 842;
const COMBO_BADGE_Y = 68;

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
const COLOR_INTENSITY_OVERDRIVE = Color.fromHex("#fde047");
const COLOR_AMP_CHARGING = Color.fromHex("#a855f7");
const COLOR_AMP_READY = Color.fromHex("#e879f9");
const COLOR_BOSS_FILL = Color.fromHex("#dc2626");
const COLOR_BOSS_STROKE = Color.fromHex("#facc15");
const COLOR_SCORE = Color.fromHex("#fde047");
const COLOR_COMBO_1X = Color.fromHex("#38bdf8");
const COLOR_COMBO_2X = Color.fromHex("#fde047");
const COLOR_COMBO_3X = Color.fromHex("#fb923c");
const COLOR_COMBO_4X = Color.fromHex("#f97316");
const COLOR_COMBO_6X = Color.fromHex("#f43f5e");
const COLOR_COMBO_8X = Color.fromHex("#e879f9");
const COLOR_COMBO_BG = Color.fromRGB(15, 23, 42, 0.9);
const COLOR_COMBO_BG_HOT = Color.fromRGB(46, 16, 48, 0.94);
const COLOR_MUTED = Color.fromHex("#94a3b8");
const COLOR_HINT = Color.fromHex("#cbd5e1");
const COLOR_OVERLAY = Color.fromRGB(8, 10, 16, 0.82);
const COLOR_BTN_PRIMARY = Color.fromHex("#15803d");
const COLOR_BTN_PRIMARY_FOCUSED = Color.fromHex("#16a34a");
const COLOR_BTN_PRIMARY_STROKE = Color.fromHex("#4ade80");
const COLOR_BTN_SECONDARY = Color.fromHex("#334155");
const COLOR_BTN_SECONDARY_FOCUSED = Color.fromHex("#475569");
const COLOR_BTN_SECONDARY_STROKE = Color.fromHex("#94a3b8");
const COLOR_PERK_BG = Color.fromHex("#181825");
const COLOR_PERK_BG_FOCUSED = Color.fromHex("#2e1065");
const COLOR_PERK_BORDER = Color.fromHex("#475569");
const COLOR_PERK_BORDER_FOCUSED = Color.fromHex("#fde047");
const COLOR_WEAPON_DEFAULT = Color.fromHex("#e2e8f0");
const COLOR_WEAPON_AMPED = Color.fromHex("#fde047");
const COLOR_WEAPON_RELOAD = Color.fromHex("#38bdf8");
const COLOR_GUIDE_BG = Color.fromRGB(15, 23, 42, 0.94);
const COLOR_GUIDE_BORDER = Color.fromHex("#475569");
const COLOR_GUIDE_KEY = Color.fromHex("#f8fafc");
const COLOR_GUIDE_BODY = Color.fromHex("#cbd5e1");
const COLOR_GUIDE_DASH = Color.fromHex("#4ade80");
const COLOR_GUIDE_PERK = Color.fromHex("#fb923c");

const PERK_ACCENT_COLORS = new Map<EncorePerkId, Color>(
  ENCORE_PERKS.map((perk) => [perk.id, Color.fromHex(perk.accentHex)]),
);

const PAUSE_CONTROL_ROWS: readonly { readonly action: string; readonly binding: string }[] = [
  { action: "Move", binding: "L-Stick  /  WASD" },
  { action: "Aim", binding: "R-Stick  /  Mouse" },
  { action: "Fire Weapon", binding: "RT  /  Left Click" },
  { action: "Throw Grenade", binding: "LT  /  Right Click / E" },
  { action: "Active Reload", binding: "X  /  R" },
  { action: "Stage-Dive Dash", binding: "LB  /  Shift" },
  { action: "Swap Weapon", binding: "Y  /  Q" },
  { action: "Amp Shockwave", binding: "RB / A  /  F" },
  { action: "Pause / Resume", binding: "Menu  /  Esc" },
];

const PAUSE_GUIDE_TIPS: readonly {
  readonly title: string;
  readonly color: Color;
  readonly line1: string;
  readonly line2: string;
}[] = [
  {
    title: "POWER-CHORD RELOAD",
    color: COLOR_SCORE,
    line1: "Press X / R in the gold bar zone for an",
    line2: "instant mag of +35% dmg, shield-piercing rounds.",
  },
  {
    title: "OVERDRIVE & AMP SHOCKWAVE",
    color: COLOR_AMP_READY,
    line1: "High aggression triggers Overdrive (+25% fire rate).",
    line2: "Full purple bar: RB / F clears bullets & blasts foes.",
  },
  {
    title: "STAGE-DIVE DASH & BEAT SYNC",
    color: COLOR_GUIDE_DASH,
    line1: "LB / Shift dashes through fire with brief i-frames.",
    line2: "Shots timed on the beat deal +15% bonus damage.",
  },
  {
    title: "WEAPONS, PROPS & ENCORE PERKS",
    color: COLOR_GUIDE_PERK,
    line1: "Unlock Shotgun, SMG, Rifle & Railgun across waves.",
    line2: "Shoot Pyro Barrels & pick Encore Perks every 2 waves.",
  },
];

function getComboTierColor(multiplier: number): Color {
  if (multiplier >= 8) return COLOR_COMBO_8X;
  if (multiplier >= 6) return COLOR_COMBO_6X;
  if (multiplier >= 4) return COLOR_COMBO_4X;
  if (multiplier >= 3) return COLOR_COMBO_3X;
  if (multiplier >= 2) return COLOR_COMBO_2X;
  return COLOR_COMBO_1X;
}

export interface ArenaHudCallbacks {
  readonly onPrimaryAction?: () => void;
  readonly onReturnToLauncher?: () => void;
  readonly onSelectPerk?: (index: number) => void;
  readonly onHoverPerk?: (index: number) => void;
  readonly onHoverOverlayButton?: (index: number) => void;
}

type OverlayMode = "none" | "paused" | "gameover" | "perk";

interface PerkCardHandle {
  readonly actor: Actor;
  readonly box: Rectangle;
  readonly icon: Actor;
  readonly title: Label;
  readonly subtitle: Label;
  readonly pointerClick: PointerClickHandle;
}

export class ArenaHud {
  private readonly hpFill: Rectangle;
  private readonly hpText: Label;
  private readonly grenadeSlots: { readonly actor: Actor; readonly icon: Circle }[] = [];
  private readonly weaponLabel: Label;
  private readonly ownedPerkIcons: Actor[] = [];
  private readonly waveLabel: Label;
  private readonly intensityFill: Rectangle;
  private readonly ampFill: Rectangle;
  private readonly statusBadge: Label;
  private readonly scoreLabel: Label;
  private readonly bestLabel: Label;
  private readonly comboBadgeActor: Actor;
  private readonly comboBadgeBox: Rectangle;
  private readonly comboMultLabel: Label;
  private readonly comboRankLabel: Label;
  private readonly comboStreakLabel: Label;
  private readonly comboTimerBgActor: Actor;
  private readonly comboTimerFillActor: Actor;
  private readonly comboTimerFill: Rectangle;

  private readonly bossBarBg: Actor;
  private readonly bossBarFillActor: Actor;
  private readonly bossBarFill: Rectangle;
  private readonly bossLabel: Label;

  private readonly overlayBackdrop: Actor;
  private readonly overlayTitle: Label;
  private readonly overlayHint: Label;
  private readonly primaryButton: UiButtonHandle;
  private readonly launcherButton: UiButtonHandle;
  private readonly perkCards: PerkCardHandle[] = [];
  private readonly pauseGuideActors: Actor[] = [];

  private lastHpWidth = -1;
  private lastHpColor: Color | null = null;
  private lastHpDisplay = "";
  private lastGrenades = -1;
  private lastMaxGrenades = -1;
  private lastWeaponText = "";
  private lastWeaponColor: Color | null = null;
  private lastOwnedPerksSignature = "";
  private lastWave = -1;
  private lastScore = -1;
  private lastBest = -1;
  private lastComboVisible = false;
  private lastComboMultText = "";
  private lastComboRankText = "";
  private lastComboStreakText = "";
  private lastComboColor: Color | null = null;
  private lastComboBgColor: Color | null = null;
  private lastComboBorderWidth = -1;
  private lastComboTimerWidth = -1;
  private lastComboScale = -1;
  private lastIntensityWidth = -1;
  private lastIntensityColor: Color | null = null;
  private lastAmpWidth = -1;
  private lastAmpColor: Color | null = null;
  private lastStatusBadge = "";
  private lastBossVisible = false;
  private lastBossWidth = -1;
  private lastOverlayMode: OverlayMode = "none";
  private lastGameOverScore = -1;
  private lastPerkIndex = -1;
  private lastPerkSignature = "";
  private lastPerkLocked = false;
  private lastOverlayButtonIndex = -1;

  constructor(scene: Scene, callbacks: ArenaHudCallbacks = {}) {
    // Health Bar (Top-Left)
    const hpBg = new Actor({
      pos: vec(140, 28),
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
      pos: vec(30, 28),
      anchor: vec(0, 0.5),
      z: 51,
    });
    hpFillActor.graphics.use(this.hpFill);
    scene.add(hpFillActor);

    this.hpText = createUiLabel({
      text: `HP ${String(PLAYER_MAX_HP)}`,
      pos: vec(264, 28),
      z: 51,
      size: 18,
      bold: true,
      color: Color.White,
      baseAlign: BaseAlign.Middle,
    });
    scene.add(this.hpText);

    // Grenade Slots (up to MAX_GRENADES + 1 with Mega Pyro perk)
    const grenadeTitle = createUiLabel({
      text: "GRENADES",
      pos: vec(48, 58),
      z: 51,
      size: 13,
      bold: true,
      color: COLOR_MUTED,
      baseAlign: BaseAlign.Middle,
    });
    scene.add(grenadeTitle);

    for (let i = 0; i < MAX_GRENADES + 1; i += 1) {
      const icon = new Circle({
        radius: 8.5,
        color: COLOR_GRENADE_FILLED,
        strokeColor: COLOR_GRENADE_FILLED_STROKE,
        lineWidth: 2,
      });
      const slot = new Actor({
        pos: vec(140 + i * 26, 58),
        z: 51,
      });
      slot.graphics.use(icon);
      slot.graphics.isVisible = i < MAX_GRENADES;
      this.grenadeSlots.push({ actor: slot, icon });
      scene.add(slot);
    }

    // Active Weapon & Magazine Readout (Below Grenades)
    this.weaponLabel = createUiLabel({
      text: "HEAVY PISTOL  12/12",
      pos: vec(48, 84),
      z: 51,
      size: 15,
      bold: true,
      color: COLOR_WEAPON_DEFAULT,
      baseAlign: BaseAlign.Middle,
    });
    scene.add(this.weaponLabel);

    // Owned Power-Up Icons (compact horizontal row below weapon readout; hidden until earned)
    for (let i = 0; i < ENCORE_PERKS.length; i += 1) {
      const iconActor = new Actor({
        name: `owned-perk-icon-${String(i)}`,
        pos: vec(OWNED_PERK_ICON_START_X + i * OWNED_PERK_ICON_STEP, OWNED_PERK_ICON_Y),
        width: OWNED_PERK_ICON_SIZE,
        height: OWNED_PERK_ICON_SIZE,
        z: 51,
      });
      iconActor.graphics.isVisible = false;
      this.ownedPerkIcons.push(iconActor);
      scene.add(iconActor);
    }

    // Wave, Shred Intensity & Amp Blast Meter (Top-Center)
    this.waveLabel = createUiLabel({
      text: "GET READY",
      pos: vec(ARENA_WIDTH / 2, 20),
      z: 51,
      size: 26,
      bold: true,
      color: Color.White,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    scene.add(this.waveLabel);

    const intensityBg = new Actor({
      pos: vec(ARENA_WIDTH / 2, 44),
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
      pos: vec(ARENA_WIDTH / 2 - INTENSITY_BAR_WIDTH / 2, 44),
      anchor: vec(0, 0.5),
      z: 51,
    });
    intensityActor.graphics.use(this.intensityFill);
    scene.add(intensityActor);

    // Amp Shockwave Charge Bar
    const ampBg = new Actor({
      pos: vec(ARENA_WIDTH / 2, 58),
      width: AMP_BAR_WIDTH,
      height: AMP_BAR_HEIGHT,
      z: 50,
    });
    ampBg.graphics.use(
      new Rectangle({
        width: AMP_BAR_WIDTH,
        height: AMP_BAR_HEIGHT,
        color: COLOR_INTENSITY_BG,
        strokeColor: COLOR_BAR_BORDER,
        lineWidth: 1,
      }),
    );
    scene.add(ampBg);

    this.ampFill = new Rectangle({
      width: 2,
      height: AMP_BAR_HEIGHT - 2,
      color: COLOR_AMP_CHARGING,
    });
    const ampActor = new Actor({
      pos: vec(ARENA_WIDTH / 2 - AMP_BAR_WIDTH / 2, 58),
      anchor: vec(0, 0.5),
      z: 51,
    });
    ampActor.graphics.use(this.ampFill);
    scene.add(ampActor);

    this.statusBadge = createUiLabel({
      text: "",
      pos: vec(ARENA_WIDTH / 2, 76),
      z: 51,
      size: 14,
      bold: true,
      color: COLOR_AMP_READY,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    scene.add(this.statusBadge);

    // Score, Best Score & Combo Multiplier (Top-Right)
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

    this.bestLabel = createUiLabel({
      text: "BEST 0 ",
      pos: vec(ARENA_WIDTH - 30, 46),
      z: 51,
      size: 14,
      bold: true,
      color: COLOR_MUTED,
      textAlign: TextAlign.Right,
      baseAlign: BaseAlign.Middle,
    });
    scene.add(this.bestLabel);

    // Prominent Arcade Score Multiplier & Combo Decay Badge (Upper Center-Right, beside Wave/Intensity)
    this.comboBadgeActor = new Actor({
      name: "combo-multiplier-badge",
      pos: vec(COMBO_BADGE_X, COMBO_BADGE_Y),
      width: COMBO_BADGE_WIDTH,
      height: COMBO_BADGE_HEIGHT,
      z: 50,
    });
    this.comboBadgeBox = new Rectangle({
      width: COMBO_BADGE_WIDTH,
      height: COMBO_BADGE_HEIGHT,
      color: COLOR_COMBO_BG,
      strokeColor: COLOR_COMBO_2X,
      lineWidth: 2.5,
    });
    this.comboBadgeActor.graphics.use(this.comboBadgeBox);
    this.comboBadgeActor.graphics.isVisible = false;

    this.comboMultLabel = createUiLabel({
      text: "2x",
      pos: vec(-46, -4),
      z: 1,
      size: 32,
      bold: true,
      color: COLOR_COMBO_2X,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    this.comboMultLabel.graphics.isVisible = false;
    this.comboBadgeActor.addChild(this.comboMultLabel);

    this.comboRankLabel = createUiLabel({
      text: "AMPED",
      pos: vec(26, -11),
      z: 1,
      size: 12,
      bold: true,
      color: Color.White,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    this.comboRankLabel.graphics.isVisible = false;
    this.comboBadgeActor.addChild(this.comboRankLabel);

    this.comboStreakLabel = createUiLabel({
      text: "",
      pos: vec(26, 6),
      z: 1,
      size: 12,
      bold: true,
      color: COLOR_HINT,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    this.comboStreakLabel.graphics.isVisible = false;
    this.comboBadgeActor.addChild(this.comboStreakLabel);

    this.comboTimerBgActor = new Actor({
      pos: vec(0, 20),
      width: COMBO_TIMER_BAR_WIDTH,
      height: COMBO_TIMER_BAR_HEIGHT,
      z: 1,
    });
    this.comboTimerBgActor.graphics.use(
      new Rectangle({
        width: COMBO_TIMER_BAR_WIDTH,
        height: COMBO_TIMER_BAR_HEIGHT,
        color: COLOR_BAR_BG,
      }),
    );
    this.comboTimerBgActor.graphics.isVisible = false;
    this.comboBadgeActor.addChild(this.comboTimerBgActor);

    this.comboTimerFill = new Rectangle({
      width: COMBO_TIMER_BAR_WIDTH,
      height: COMBO_TIMER_BAR_HEIGHT,
      color: COLOR_COMBO_2X,
    });
    this.comboTimerFillActor = new Actor({
      pos: vec(-COMBO_TIMER_BAR_WIDTH / 2, 20),
      anchor: vec(0, 0.5),
      z: 2,
    });
    this.comboTimerFillActor.graphics.use(this.comboTimerFill);
    this.comboTimerFillActor.graphics.isVisible = false;
    this.comboBadgeActor.addChild(this.comboTimerFillActor);

    scene.add(this.comboBadgeActor);

    // Boss HP Bar (Bottom-Center — hidden unless Boss is active)
    this.bossBarBg = new Actor({
      pos: vec(ARENA_WIDTH / 2, ARENA_HEIGHT - 36),
      width: BOSS_BAR_WIDTH,
      height: BOSS_BAR_HEIGHT,
      z: 50,
    });
    this.bossBarBg.graphics.use(
      new Rectangle({
        width: BOSS_BAR_WIDTH,
        height: BOSS_BAR_HEIGHT,
        color: COLOR_BAR_BG,
        strokeColor: COLOR_BOSS_STROKE,
        lineWidth: 2,
      }),
    );
    this.bossBarBg.graphics.isVisible = false;
    scene.add(this.bossBarBg);

    this.bossBarFill = new Rectangle({
      width: BOSS_BAR_WIDTH - 4,
      height: BOSS_BAR_HEIGHT - 4,
      color: COLOR_BOSS_FILL,
    });
    this.bossBarFillActor = new Actor({
      pos: vec(ARENA_WIDTH / 2 - (BOSS_BAR_WIDTH - 4) / 2, ARENA_HEIGHT - 36),
      anchor: vec(0, 0.5),
      z: 51,
    });
    this.bossBarFillActor.graphics.use(this.bossBarFill);
    this.bossBarFillActor.graphics.isVisible = false;
    scene.add(this.bossBarFillActor);

    this.bossLabel = createUiLabel({
      text: "THE AMP GOLEM",
      pos: vec(ARENA_WIDTH / 2, ARENA_HEIGHT - 56),
      z: 51,
      size: 16,
      bold: true,
      color: COLOR_BOSS_STROKE,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    this.bossLabel.graphics.isVisible = false;
    scene.add(this.bossLabel);

    // Pause / Game Over / Encore Perk Overlay (hidden by default)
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
      baseAlign: BaseAlign.Middle,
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
      baseAlign: BaseAlign.Middle,
    });
    this.overlayHint.graphics.isVisible = false;
    scene.add(this.overlayHint);

    // Clickable & selectable overlay buttons for Pause / Game Over
    this.primaryButton = createUiButton({
      text: "Resume",
      pos: vec(ARENA_WIDTH / 2 - 140, ARENA_HEIGHT / 2 + 82),
      width: 240,
      height: 56,
      color: COLOR_BTN_PRIMARY,
      strokeColor: COLOR_BTN_PRIMARY_STROKE,
      selectedColor: COLOR_BTN_PRIMARY_FOCUSED,
      selectedStrokeColor: COLOR_PERK_BORDER_FOCUSED,
      lineWidth: 3,
      selectedLineWidth: 5,
      selectedScale: 1.05,
      fontSize: 22,
      z: 92,
      isEnabled: () => this.lastOverlayMode === "paused" || this.lastOverlayMode === "gameover",
      onHover: () => {
        callbacks.onHoverOverlayButton?.(0);
      },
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
      selectedColor: COLOR_BTN_SECONDARY_FOCUSED,
      selectedStrokeColor: COLOR_PERK_BORDER_FOCUSED,
      lineWidth: 3,
      selectedLineWidth: 5,
      selectedScale: 1.05,
      fontSize: 22,
      z: 92,
      isEnabled: () => this.lastOverlayMode === "paused" || this.lastOverlayMode === "gameover",
      onHover: () => {
        callbacks.onHoverOverlayButton?.(1);
      },
      onClick: () => {
        callbacks.onReturnToLauncher?.();
      },
    });
    this.launcherButton.setVisible(false);
    scene.add(this.launcherButton.actor);

    // 3 Selectable Encore Perk Cards (shown only when overlayMode === "perk")
    const cardSpacing = 348;
    for (let i = 0; i < 3; i += 1) {
      const cardX = ARENA_WIDTH / 2 + (i - 1) * cardSpacing;
      const cardY = ARENA_HEIGHT / 2 + 65;
      const cardActor = new Actor({
        pos: vec(cardX, cardY),
        width: 322,
        height: 170,
        z: 92,
      });
      const cardBox = new Rectangle({
        width: 322,
        height: 170,
        color: COLOR_PERK_BG,
        strokeColor: COLOR_PERK_BORDER,
        lineWidth: 3,
      });
      cardActor.graphics.use(cardBox);
      cardActor.graphics.isVisible = false;

      const cardIcon = new Actor({
        pos: vec(0, -42),
        width: PERK_CARD_ICON_SIZE,
        height: PERK_CARD_ICON_SIZE,
        z: 1,
      });
      cardIcon.graphics.isVisible = false;
      cardActor.addChild(cardIcon);

      const cardTitle = createUiLabel({
        text: "",
        pos: vec(0, 6),
        z: 1,
        size: 21,
        bold: true,
        color: COLOR_SCORE,
        textAlign: TextAlign.Center,
        baseAlign: BaseAlign.Middle,
      });
      cardTitle.graphics.isVisible = false;
      cardActor.addChild(cardTitle);

      const cardSub = createUiLabel({
        text: "",
        pos: vec(0, 42),
        z: 1,
        size: 15,
        color: Color.White,
        textAlign: TextAlign.Center,
        baseAlign: BaseAlign.Middle,
      });
      cardSub.graphics.isVisible = false;
      cardActor.addChild(cardSub);

      const pointerClick = bindPointerClick(cardActor, {
        isEnabled: () => this.lastOverlayMode === "perk",
        onHover: () => {
          callbacks.onHoverPerk?.(i);
        },
        onClick: () => {
          callbacks.onSelectPerk?.(i);
        },
      });

      this.perkCards.push({
        actor: cardActor,
        box: cardBox,
        icon: cardIcon,
        title: cardTitle,
        subtitle: cardSub,
        pointerClick,
      });
      scene.add(cardActor);
    }

    // Pause Screen Mini-Tutorial: Left = Controls Card, Right = How To Play Card
    this.buildPauseGuideCards(scene);
  }

  private buildPauseGuideCards(scene: Scene): void {
    const cardWidth = 516;
    const cardHeight = 388;
    const cardY = 326;

    // Left Card: Controls Reference
    const controlsCard = new Actor({
      pos: vec(356, cardY),
      width: cardWidth,
      height: cardHeight,
      z: 91,
    });
    controlsCard.graphics.use(
      new Rectangle({
        width: cardWidth,
        height: cardHeight,
        color: COLOR_GUIDE_BG,
        strokeColor: COLOR_GUIDE_BORDER,
        lineWidth: 2.5,
      }),
    );
    controlsCard.graphics.isVisible = false;
    this.pauseGuideActors.push(controlsCard);
    scene.add(controlsCard);

    const controlsHeader = createUiLabel({
      text: "CONTROLS",
      pos: vec(356, cardY - 164),
      z: 92,
      size: 20,
      bold: true,
      color: COLOR_SCORE,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    controlsHeader.graphics.isVisible = false;
    this.pauseGuideActors.push(controlsHeader);
    scene.add(controlsHeader);

    for (let i = 0; i < PAUSE_CONTROL_ROWS.length; i += 1) {
      const row = PAUSE_CONTROL_ROWS[i];
      if (!row) continue;
      const rowY = cardY - 122 + i * 33;

      const actionLabel = createUiLabel({
        text: row.action,
        pos: vec(356 - 230, rowY),
        z: 92,
        size: 16,
        bold: true,
        color: COLOR_GUIDE_BODY,
        textAlign: TextAlign.Left,
        baseAlign: BaseAlign.Middle,
      });
      actionLabel.graphics.isVisible = false;
      this.pauseGuideActors.push(actionLabel);
      scene.add(actionLabel);

      const bindLabel = createUiLabel({
        text: `${row.binding} `,
        pos: vec(356 + 230, rowY),
        z: 92,
        size: 16,
        bold: true,
        color: COLOR_GUIDE_KEY,
        textAlign: TextAlign.Right,
        baseAlign: BaseAlign.Middle,
      });
      bindLabel.graphics.isVisible = false;
      this.pauseGuideActors.push(bindLabel);
      scene.add(bindLabel);
    }

    // Right Card: How To Play / Mechanics Mini-Tutorial
    const tipsCard = new Actor({
      pos: vec(924, cardY),
      width: cardWidth,
      height: cardHeight,
      z: 91,
    });
    tipsCard.graphics.use(
      new Rectangle({
        width: cardWidth,
        height: cardHeight,
        color: COLOR_GUIDE_BG,
        strokeColor: COLOR_GUIDE_BORDER,
        lineWidth: 2.5,
      }),
    );
    tipsCard.graphics.isVisible = false;
    this.pauseGuideActors.push(tipsCard);
    scene.add(tipsCard);

    const tipsHeader = createUiLabel({
      text: "HOW TO PLAY",
      pos: vec(924, cardY - 164),
      z: 92,
      size: 20,
      bold: true,
      color: COLOR_WEAPON_RELOAD,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    tipsHeader.graphics.isVisible = false;
    this.pauseGuideActors.push(tipsHeader);
    scene.add(tipsHeader);

    for (let i = 0; i < PAUSE_GUIDE_TIPS.length; i += 1) {
      const tip = PAUSE_GUIDE_TIPS[i];
      if (!tip) continue;
      const baseY = cardY - 122 + i * 84;

      const titleLabel = createUiLabel({
        text: tip.title,
        pos: vec(924 - 230, baseY),
        z: 92,
        size: 15,
        bold: true,
        color: tip.color,
        textAlign: TextAlign.Left,
        baseAlign: BaseAlign.Middle,
      });
      titleLabel.graphics.isVisible = false;
      this.pauseGuideActors.push(titleLabel);
      scene.add(titleLabel);

      const line1Label = createUiLabel({
        text: tip.line1,
        pos: vec(924 - 230, baseY + 23),
        z: 92,
        size: 14,
        color: COLOR_GUIDE_BODY,
        textAlign: TextAlign.Left,
        baseAlign: BaseAlign.Middle,
      });
      line1Label.graphics.isVisible = false;
      this.pauseGuideActors.push(line1Label);
      scene.add(line1Label);

      const line2Label = createUiLabel({
        text: tip.line2,
        pos: vec(924 - 230, baseY + 43),
        z: 92,
        size: 14,
        color: COLOR_GUIDE_BODY,
        textAlign: TextAlign.Left,
        baseAlign: BaseAlign.Middle,
      });
      line2Label.graphics.isVisible = false;
      this.pauseGuideActors.push(line2Label);
      scene.add(line2Label);
    }
  }

  reset(): void {
    this.lastHpWidth = -1;
    this.lastHpColor = null;
    this.lastHpDisplay = "";
    this.lastGrenades = -1;
    this.lastMaxGrenades = -1;
    this.lastWeaponText = "";
    this.lastWeaponColor = null;
    this.lastOwnedPerksSignature = "__reset__";
    this.lastWave = -1;
    this.lastScore = -1;
    this.lastBest = -1;
    this.lastComboVisible = false;
    this.lastComboMultText = "";
    this.lastComboRankText = "";
    this.lastComboStreakText = "";
    this.lastComboColor = null;
    this.lastComboBgColor = null;
    this.lastComboBorderWidth = -1;
    this.lastComboTimerWidth = -1;
    this.lastComboScale = -1;
    this.lastIntensityWidth = -1;
    this.lastIntensityColor = null;
    this.lastAmpWidth = -1;
    this.lastAmpColor = null;
    this.lastStatusBadge = "__reset__";
    this.lastBossVisible = false;
    this.lastBossWidth = -1;
    this.lastOverlayMode = "none";
    this.lastGameOverScore = -1;
    this.lastPerkIndex = -1;
    this.lastPerkSignature = "";
    this.lastPerkLocked = false;
    this.lastOverlayButtonIndex = -1;

    this.comboBadgeActor.graphics.isVisible = false;
    this.comboMultLabel.graphics.isVisible = false;
    this.comboRankLabel.graphics.isVisible = false;
    this.comboStreakLabel.graphics.isVisible = false;
    this.comboTimerBgActor.graphics.isVisible = false;
    this.comboTimerFillActor.graphics.isVisible = false;
    this.comboBadgeActor.scale.setTo(1, 1);

    this.bossBarBg.graphics.isVisible = false;
    this.bossBarFillActor.graphics.isVisible = false;
    this.bossLabel.graphics.isVisible = false;

    this.overlayBackdrop.graphics.isVisible = false;
    this.overlayTitle.graphics.isVisible = false;
    this.overlayHint.graphics.isVisible = false;
    this.primaryButton.setVisible(false);
    this.launcherButton.setVisible(false);
    for (const guideActor of this.pauseGuideActors) {
      guideActor.graphics.isVisible = false;
    }
    for (const iconActor of this.ownedPerkIcons) {
      iconActor.graphics.isVisible = false;
    }
    for (const card of this.perkCards) {
      card.actor.graphics.isVisible = false;
      card.icon.graphics.isVisible = false;
      card.title.graphics.isVisible = false;
      card.subtitle.graphics.isVisible = false;
      card.pointerClick.resetPointer();
    }
  }

  sync(hp: number, maxHp: number, weapon: WeaponComponent, state: MatchState): void {
    const safeMaxHp = Math.max(1, maxHp);
    const ratio = Math.max(0, Math.min(1, hp / safeMaxHp));
    const hpWidth = Math.max(1, Math.round(HP_BAR_WIDTH * ratio));
    const hpColor = ratio > 0.5 ? COLOR_HP_HIGH : ratio > 0.25 ? COLOR_HP_MID : COLOR_HP_LOW;
    const hpDisplay = `HP ${String(Math.ceil(hp))}${safeMaxHp > PLAYER_MAX_HP ? `/${String(safeMaxHp)}` : ""}`;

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
      this.hpText.text = hpDisplay;
    }

    if (weapon.grenades !== this.lastGrenades || weapon.maxGrenades !== this.lastMaxGrenades) {
      this.lastGrenades = weapon.grenades;
      this.lastMaxGrenades = weapon.maxGrenades;
      for (let i = 0; i < this.grenadeSlots.length; i += 1) {
        const slot = this.grenadeSlots[i];
        if (!slot) continue;
        slot.actor.graphics.isVisible = i < weapon.maxGrenades;
        const filled = i < weapon.grenades;
        slot.icon.color = filled ? COLOR_GRENADE_FILLED : COLOR_BAR_BG;
        slot.icon.strokeColor = filled ? COLOR_GRENADE_FILLED_STROKE : COLOR_BAR_BORDER;
      }
    }

    const ammoStatus = weapon.isReloading
      ? weapon.reloadJammed
        ? "JAMMED..."
        : "RELOADING [X/R]"
      : `${String(weapon.currentAmmo)}/${String(weapon.maxAmmo)}${weapon.isAmped ? " AMPED!" : ""}`;
    const weaponText = `${weapon.stats.name}  ${ammoStatus}`;
    const weaponColor = weapon.isAmped
      ? COLOR_WEAPON_AMPED
      : weapon.isReloading
        ? COLOR_WEAPON_RELOAD
        : COLOR_WEAPON_DEFAULT;
    if (weaponText !== this.lastWeaponText) {
      this.lastWeaponText = weaponText;
      this.weaponLabel.text = weaponText;
    }
    if (weaponColor !== this.lastWeaponColor) {
      this.lastWeaponColor = weaponColor;
      this.weaponLabel.color = weaponColor;
    }

    // Owned Power-Up Icons (Top-Left compact horizontal row)
    const ownedPerksList = Array.from(state.ownedPerks);
    const ownedPerksSig = ownedPerksList.join(",");
    if (ownedPerksSig !== this.lastOwnedPerksSignature) {
      this.lastOwnedPerksSignature = ownedPerksSig;
      for (let i = 0; i < this.ownedPerkIcons.length; i += 1) {
        const iconActor = this.ownedPerkIcons[i];
        if (!iconActor) continue;
        const perkId = ownedPerksList[i];
        const show = perkId !== undefined;
        if (show) {
          iconActor.graphics.use(getPerkIconGraphic(perkId, OWNED_PERK_ICON_SIZE));
        }
        iconActor.graphics.isVisible = show;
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
    if (state.bestScore !== this.lastBest) {
      this.lastBest = state.bestScore;
      this.bestLabel.text = `BEST ${String(state.bestScore)} `;
    }

    // Prominent Arcade Multiplier & Combo Decay Badge sync
    const showCombo = state.combo >= 2 || state.comboMultiplier >= 2;
    if (showCombo !== this.lastComboVisible) {
      this.lastComboVisible = showCombo;
      this.comboBadgeActor.graphics.isVisible = showCombo;
      this.comboMultLabel.graphics.isVisible = showCombo;
      this.comboRankLabel.graphics.isVisible = showCombo;
      this.comboStreakLabel.graphics.isVisible = showCombo;
      this.comboTimerBgActor.graphics.isVisible = showCombo;
      this.comboTimerFillActor.graphics.isVisible = showCombo;
    }

    if (showCombo) {
      const mult = state.comboMultiplier;
      const tierInfo = getComboTierInfo(mult);
      const tierColor = getComboTierColor(mult);
      const bgColor = mult >= 6 ? COLOR_COMBO_BG_HOT : COLOR_COMBO_BG;
      const borderWidth = mult >= 6 ? 3.5 : mult >= 4 ? 3 : 2.5;
      const multText = `${String(mult)}x`;
      const rankText = state.combo < 2 && state.isOverdrive ? "OVERDRIVE" : tierInfo.rank;
      const streakText = state.combo >= 2 ? `${String(state.combo)} HITS` : "2x BOOST";
      const timerRatio =
        state.comboTimerSec > 0
          ? Math.max(0, Math.min(1, state.comboTimerSec / COMBO_DECAY_SEC))
          : state.isOverdrive
            ? 1
            : 0;
      const timerWidth = Math.max(2, Math.round(COMBO_TIMER_BAR_WIDTH * timerRatio));

      if (multText !== this.lastComboMultText) {
        this.lastComboMultText = multText;
        this.comboMultLabel.text = multText;
      }
      if (rankText !== this.lastComboRankText) {
        this.lastComboRankText = rankText;
        this.comboRankLabel.text = rankText;
      }
      if (streakText !== this.lastComboStreakText) {
        this.lastComboStreakText = streakText;
        this.comboStreakLabel.text = streakText;
      }
      if (tierColor !== this.lastComboColor) {
        this.lastComboColor = tierColor;
        this.comboBadgeBox.strokeColor = tierColor;
        this.comboMultLabel.color = tierColor;
        this.comboRankLabel.color = tierColor;
        this.comboTimerFill.color = tierColor;
      }
      if (bgColor !== this.lastComboBgColor) {
        this.lastComboBgColor = bgColor;
        this.comboBadgeBox.color = bgColor;
      }
      if (borderWidth !== this.lastComboBorderWidth) {
        this.lastComboBorderWidth = borderWidth;
        this.comboBadgeBox.lineWidth = borderWidth;
      }
      if (timerWidth !== this.lastComboTimerWidth) {
        this.lastComboTimerWidth = timerWidth;
        this.comboTimerFill.width = timerWidth;
      }

      const popRatio = Math.min(1, state.comboPopTimerSec / 0.4);
      const beatPulse =
        mult >= 4 ? Math.max(0, 1 - Math.min(state.beatPhase, 1 - state.beatPhase) * 6) : 0;
      const targetScale = Math.round((1 + popRatio * 0.28 + beatPulse * 0.05) * 1000) / 1000;
      if (targetScale !== this.lastComboScale) {
        this.lastComboScale = targetScale;
        this.comboBadgeActor.scale.setTo(targetScale, targetScale);
      }
    }

    const intensityWidth = Math.max(2, Math.round(INTENSITY_BAR_WIDTH * state.intensity));
    const intensityColor = state.isOverdrive
      ? COLOR_INTENSITY_OVERDRIVE
      : state.intensity >= 0.65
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

    const ampWidth = Math.max(2, Math.round(AMP_BAR_WIDTH * state.overdriveCharge));
    const ampColor = state.isAmpBlastReady ? COLOR_AMP_READY : COLOR_AMP_CHARGING;
    if (ampWidth !== this.lastAmpWidth) {
      this.lastAmpWidth = ampWidth;
      this.ampFill.width = ampWidth;
    }
    if (ampColor !== this.lastAmpColor) {
      this.lastAmpColor = ampColor;
      this.ampFill.color = ampColor;
    }

    const badgeText = state.isAmpBlastReady
      ? "RB / F: AMP BLAST READY!"
      : state.isOverdrive
        ? "OVERDRIVE SHRED!"
        : "";
    if (badgeText !== this.lastStatusBadge) {
      this.lastStatusBadge = badgeText;
      this.statusBadge.text = badgeText;
      this.statusBadge.color = state.isAmpBlastReady ? COLOR_AMP_READY : COLOR_SCORE;
    }

    // Boss HP Bar sync
    const showBoss = state.bossMaxHp > 0 && state.bossHp > 0;
    if (showBoss !== this.lastBossVisible) {
      this.lastBossVisible = showBoss;
      this.bossBarBg.graphics.isVisible = showBoss;
      this.bossBarFillActor.graphics.isVisible = showBoss;
      this.bossLabel.graphics.isVisible = showBoss;
    }
    if (showBoss) {
      const bossWidth = Math.max(
        2,
        Math.round((BOSS_BAR_WIDTH - 4) * Math.max(0, Math.min(1, state.bossHp / state.bossMaxHp))),
      );
      if (bossWidth !== this.lastBossWidth) {
        this.lastBossWidth = bossWidth;
        this.bossBarFill.width = bossWidth;
      }
    }

    // Overlays: Game Over > Paused > Encore Perk Picker > None
    const overlayMode: OverlayMode = state.isGameOver
      ? "gameover"
      : state.isPaused
        ? "paused"
        : state.isChoosingPerk
          ? "perk"
          : "none";

    const perkSig = state.perkChoices.map((p) => p.id).join(",");
    const perkLocked = state.perkSelectLockoutSec > 0;

    if (
      overlayMode !== this.lastOverlayMode ||
      (overlayMode === "gameover" && state.score !== this.lastGameOverScore) ||
      ((overlayMode === "paused" || overlayMode === "gameover") &&
        state.selectedOverlayButtonIndex !== this.lastOverlayButtonIndex) ||
      (overlayMode === "perk" &&
        (state.selectedPerkIndex !== this.lastPerkIndex ||
          perkSig !== this.lastPerkSignature ||
          perkLocked !== this.lastPerkLocked))
    ) {
      this.lastOverlayMode = overlayMode;
      const showOverlay = overlayMode !== "none";
      const showStdButtons = overlayMode === "paused" || overlayMode === "gameover";
      const showPerkCards = overlayMode === "perk";
      const showPauseGuide = overlayMode === "paused";

      this.overlayBackdrop.graphics.isVisible = showOverlay;
      this.overlayTitle.graphics.isVisible = showOverlay;
      this.overlayHint.graphics.isVisible = showOverlay;
      this.primaryButton.setVisible(showStdButtons);
      this.launcherButton.setVisible(showStdButtons);
      for (const guideActor of this.pauseGuideActors) {
        guideActor.graphics.isVisible = showPauseGuide;
      }

      if (showStdButtons) {
        this.lastOverlayButtonIndex = state.selectedOverlayButtonIndex;
        this.primaryButton.setFocused(state.selectedOverlayButtonIndex === 0);
        this.launcherButton.setFocused(state.selectedOverlayButtonIndex === 1);
      }

      if (overlayMode === "gameover") {
        this.lastGameOverScore = state.score;
        this.overlayTitle.pos = vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2 - 72);
        this.overlayHint.pos = vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2 - 4);
        this.primaryButton.actor.pos = vec(ARENA_WIDTH / 2 - 140, ARENA_HEIGHT / 2 + 82);
        this.launcherButton.actor.pos = vec(ARENA_WIDTH / 2 + 140, ARENA_HEIGHT / 2 + 82);
        this.overlayTitle.text = "GAME OVER";
        this.overlayHint.text = `Score: ${String(state.score)}  (Best: ${String(state.bestScore)})   |   Left / Right: Select   |   A / Enter / Click: Confirm`;
        this.primaryButton.label.text = "Retry";
      } else if (overlayMode === "paused") {
        this.overlayTitle.pos = vec(ARENA_WIDTH / 2, 74);
        this.overlayHint.pos = vec(ARENA_WIDTH / 2, 650);
        this.primaryButton.actor.pos = vec(ARENA_WIDTH / 2 - 140, 582);
        this.launcherButton.actor.pos = vec(ARENA_WIDTH / 2 + 140, 582);
        this.overlayTitle.text = "PAUSED";
        this.overlayHint.text =
          "Left / Right / Hover: Select   |   A / Enter / Click: Confirm   |   Menu / Esc: Resume";
        this.primaryButton.label.text = "Resume";
      } else if (overlayMode === "perk") {
        this.lastPerkIndex = state.selectedPerkIndex;
        this.lastPerkSignature = perkSig;
        this.lastPerkLocked = perkLocked;
        this.overlayTitle.pos = vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2 - 155);
        this.overlayHint.pos = vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2 - 92);
        this.overlayTitle.text = "ENCORE UPGRADE";
        this.overlayHint.text = perkLocked
          ? "Read your upgrade choices..."
          : "Choose a perk:  Left / Right / Hover + A / Enter / Click";
      }

      this.syncPerkCards(showPerkCards, state.perkChoices, state.selectedPerkIndex);
    }
  }

  private syncPerkCards(
    visible: boolean,
    choices: readonly EncorePerkDefinition[],
    selectedIndex: number,
  ): void {
    const visibleCount = Math.min(this.perkCards.length, choices.length);
    for (let i = 0; i < this.perkCards.length; i += 1) {
      const card = this.perkCards[i];
      if (!card) continue;
      const def = choices[i];
      const show = visible && def !== undefined;
      card.actor.graphics.isVisible = show;
      card.icon.graphics.isVisible = show;
      card.title.graphics.isVisible = show;
      card.subtitle.graphics.isVisible = show;
      if (show) {
        const cardX = ARENA_WIDTH / 2 + (i - (visibleCount - 1) / 2) * PERK_CARD_SPACING;
        card.actor.pos.setTo(cardX, ARENA_HEIGHT / 2 + 65);
        const focused = i === selectedIndex;
        card.box.color = focused ? COLOR_PERK_BG_FOCUSED : COLOR_PERK_BG;
        card.box.strokeColor = focused ? COLOR_PERK_BORDER_FOCUSED : COLOR_PERK_BORDER;
        card.box.lineWidth = focused ? 5 : 2.5;
        if (focused) {
          card.actor.scale.setTo(1.04, 1.04);
        } else {
          card.actor.scale.setTo(1, 1);
        }
        card.icon.graphics.use(getPerkIconGraphic(def.id, PERK_CARD_ICON_SIZE));
        card.title.text = def.title;
        card.title.color = PERK_ACCENT_COLORS.get(def.id) ?? COLOR_SCORE;
        card.subtitle.text = def.subtitle;
      } else {
        card.pointerClick.resetPointer();
      }
    }
  }
}
