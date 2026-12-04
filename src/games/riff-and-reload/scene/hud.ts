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
import {
  bindPointerClick,
  createCrispCanvas,
  createUiButton,
  createUiLabel,
  traceRoundedRect,
  UI_FONT_FAMILY,
  type PointerClickHandle,
  type UiButtonHandle,
} from "../../../shared/ui.ts";
import { drawInlineHintLine, type InlineHintToken } from "../../../shared/xboxIcons.ts";
import type { WeaponComponent } from "../components/weaponComponent.ts";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  COMBO_DECAY_SEC,
  MAX_GRENADES,
  WEAPON_STATS,
} from "../config.ts";
import {
  getComboTierInfo,
  WAVE_MUTATORS,
  type MatchState,
  type WaveMutatorId,
} from "../state/matchState.ts";
import { ENCORE_PERKS, type EncorePerkDefinition, type EncorePerkId } from "../state/perks.ts";
import { getPerkIconGraphic } from "./perkIcons.ts";
import {
  createMagazineGraphic,
  getGrenadeHudIconGraphic,
  getWeaponIconGraphic,
  GRENADE_HUD_ICON_SIZE,
  MAGAZINE_ICON_HEIGHT,
  MAGAZINE_ICON_WIDTH,
  WEAPON_ICON_HEIGHT,
  WEAPON_ICON_WIDTH,
  type MagazineRenderState,
  type WeaponHudVisualState,
} from "./weaponHudIcons.ts";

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
const OWNED_PERK_ICON_Y = 62;
const OWNED_PERK_ICON_STEP = 34;
const OWNED_PERK_ICONS_PER_ROW = 8;
const LOADOUT_LEFT_X = 1008;
const GRENADE_HUD_START_X = LOADOUT_LEFT_X + GRENADE_HUD_ICON_SIZE / 2;
const GRENADE_HUD_Y = 592;
const GRENADE_HUD_STEP = 34;
const WEAPON_HUD_Y = 642;
const WEAPON_ICON_X = LOADOUT_LEFT_X + WEAPON_ICON_WIDTH / 2;
const MAGAZINE_ICON_X = LOADOUT_LEFT_X + WEAPON_ICON_WIDTH + 8 + MAGAZINE_ICON_WIDTH / 2;
const AMMO_COUNT_X = LOADOUT_LEFT_X + WEAPON_ICON_WIDTH + 8 + MAGAZINE_ICON_WIDTH + 10;
const AMMO_STATUS_Y = 657;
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
const COLOR_INTENSITY_BG = Color.fromHex("#1e1b2e");
const COLOR_INTENSITY_LOW = Color.fromHex("#38bdf8");
const COLOR_INTENSITY_MID = Color.fromHex("#f97316");
const COLOR_INTENSITY_HIGH = Color.fromHex("#ef4444");
const COLOR_INTENSITY_OVERDRIVE = Color.fromHex("#fde047");
const COLOR_AMP_CHARGING = Color.fromHex("#a855f7");
const COLOR_AMP_GLOW = Color.fromRGB(232, 121, 249, 0.55);
const AMP_PULSE_HZ = 2.4;
const AMP_PULSE_STEPS = 12;
const AMP_READY_FILL_COLORS: readonly Color[] = Array.from(
  { length: AMP_PULSE_STEPS + 1 },
  (_, i) => {
    const t = i / AMP_PULSE_STEPS;
    return Color.fromRGB(
      Math.round(217 + t * 38),
      Math.round(70 + t * 174),
      Math.round(239 + t * 16),
      1,
    );
  },
);
const AMP_READY_BORDER_COLORS: readonly Color[] = Array.from(
  { length: AMP_PULSE_STEPS + 1 },
  (_, i) => {
    const t = i / AMP_PULSE_STEPS;
    return Color.fromRGB(
      Math.round(232 + t * 23),
      Math.round(121 + t * 134),
      Math.round(249 + t * 6),
      1,
    );
  },
);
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
const COLOR_WEAPON_JAMMED = Color.fromHex("#ef4444");

const PAUSE_GUIDE_BG_HEX = "rgba(15, 23, 42, 0.94)";
const PAUSE_GUIDE_BORDER_HEX = "#475569";
const PAUSE_GUIDE_BODY_HEX = "#cbd5e1";

const PERK_ACCENT_COLORS = new Map<EncorePerkId, Color>(
  ENCORE_PERKS.map((perk) => [perk.id, Color.fromHex(perk.accentHex)]),
);
const MUTATOR_COLORS = new Map<WaveMutatorId, Color>(
  Object.values(WAVE_MUTATORS).map((mutator) => [mutator.id, Color.fromHex(mutator.colorHex)]),
);

const PAUSE_CONTROL_ROWS: readonly {
  readonly action: string;
  readonly tokens: readonly InlineHintToken[];
}[] = [
  { action: "Move", tokens: [{ glyph: "LS" }] },
  { action: "Aim", tokens: [{ glyph: "RS" }] },
  { action: "Fire Weapon", tokens: [{ glyph: "RT" }] },
  { action: "Throw Grenade", tokens: [{ glyph: "LT" }] },
  { action: "Active Reload", tokens: [{ glyph: "X" }] },
  { action: "Stage-Dive Dash", tokens: [{ glyph: "LB" }] },
  { action: "Swap Weapon", tokens: [{ glyph: "Y" }, " / ", { glyph: "DPAD" }] },
  { action: "Amp Shockwave", tokens: [{ glyph: "RB" }, " / ", { glyph: "A" }] },
  { action: "Pause / Resume", tokens: [{ glyph: "MENU" }] },
];

const PAUSE_GUIDE_TIPS: readonly {
  readonly title: string;
  readonly colorHex: string;
  readonly line1: readonly InlineHintToken[];
  readonly line2: readonly InlineHintToken[];
}[] = [
  {
    title: "POWER-CHORD RELOAD",
    colorHex: "#fde047",
    line1: ["Press ", { glyph: "X" }, " in the gold bar zone for an"],
    line2: ["instant mag of +35% dmg, shield-piercing rounds."],
  },
  {
    title: "OVERDRIVE & AMP SHOCKWAVE",
    colorHex: "#e879f9",
    line1: ["High aggression triggers Overdrive (+25% fire rate)."],
    line2: [
      "Pulsing purple bar: ",
      { glyph: "RB" },
      " / ",
      { glyph: "A" },
      " blasts foes & clears fire.",
    ],
  },
  {
    title: "STAGE-DIVE DASH & BEAT SYNC",
    colorHex: "#4ade80",
    line1: [{ glyph: "LB" }, " dashes through fire with brief i-frames."],
    line2: ["Shots timed on the beat deal +15% bonus damage."],
  },
  {
    title: "WEAPONS, PROPS & ENCORE PERKS",
    colorHex: "#fb923c",
    line1: ["Unlock Shotgun, SMG, Rifle & Railgun across waves."],
    line2: ["Overcharge Amp Pillars, blast Barrels & pick Perks."],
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
  private readonly grenadeSlots: Actor[] = [];
  private readonly weaponIconActor: Actor;
  private readonly magazineActor: Actor;
  private readonly magazineGraphic: Canvas;
  private readonly magazineState: MagazineRenderState;
  private readonly ammoCountLabel: Label;
  private readonly ammoStatusLabel: Label;
  private readonly ownedPerkIcons: Actor[] = [];
  private readonly waveLabel: Label;
  private readonly intensityFill: Rectangle;
  private readonly ampGlowActor: Actor;
  private readonly ampBgActor: Actor;
  private readonly ampBgBox: Rectangle;
  private readonly ampFillActor: Actor;
  private readonly ampFill: Rectangle;
  private readonly statusBadge: Label;
  private readonly mutatorBadge: Label;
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
  private readonly newBestBadge: Label;
  private readonly overlayHint: Label;
  private readonly gameOverStatsLabel: Label;
  private readonly primaryButton: UiButtonHandle;
  private readonly launcherButton: UiButtonHandle;
  private readonly perkCards: PerkCardHandle[] = [];
  private readonly pauseGuideActors: Actor[] = [];

  private lastHpWidth = -1;
  private lastHpColor: Color | null = null;
  private lastGrenades = -1;
  private lastMaxGrenades = -1;
  private lastWeaponIconKey = "";
  private lastMagazineSignature = "";
  private lastAmmoCountText = "";
  private lastAmmoCountColor: Color | null = null;
  private lastAmmoStatusText = "";
  private lastAmmoStatusColor: Color | null = null;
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
  private lastAmpReady = false;
  private lastAmpPulseStep = -1;
  private ampPulsePhase = 0;
  private lastStatusBadge = "";
  private lastMutatorId: WaveMutatorId | null = null;
  private lastBossVisible = false;
  private lastBossWidth = -1;
  private lastBossTitle = "";
  private lastOverlayMode: OverlayMode = "none";
  private lastGameOverScore = -1;
  private lastGameOverStatsSig = "";
  private lastPerkIndex = -1;
  private lastPerkSignature = "";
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

    // Owned Power-Up Icons (Top-Left compact rows wrapping every 8 perks; hidden until earned)
    for (let i = 0; i < ENCORE_PERKS.length; i += 1) {
      const col = i % OWNED_PERK_ICONS_PER_ROW;
      const row = Math.floor(i / OWNED_PERK_ICONS_PER_ROW);
      const iconActor = new Actor({
        name: `owned-perk-icon-${String(i)}`,
        pos: vec(
          OWNED_PERK_ICON_START_X + col * OWNED_PERK_ICON_STEP,
          OWNED_PERK_ICON_Y + row * OWNED_PERK_ICON_STEP,
        ),
        width: OWNED_PERK_ICON_SIZE,
        height: OWNED_PERK_ICON_SIZE,
        z: 51,
      });
      iconActor.graphics.isVisible = false;
      this.ownedPerkIcons.push(iconActor);
      scene.add(iconActor);
    }

    // Bottom-Right Loadout Cluster: Grenade Icons + Active Weapon Icon + Stacked Magazine + Ammo Count
    for (let i = 0; i < MAX_GRENADES + 1; i += 1) {
      const slot = new Actor({
        name: `hud-grenade-slot-${String(i)}`,
        pos: vec(GRENADE_HUD_START_X + i * GRENADE_HUD_STEP, GRENADE_HUD_Y),
        width: GRENADE_HUD_ICON_SIZE,
        height: GRENADE_HUD_ICON_SIZE,
        z: 51,
      });
      slot.graphics.use(getGrenadeHudIconGraphic(true));
      slot.graphics.isVisible = i < MAX_GRENADES;
      this.grenadeSlots.push(slot);
      scene.add(slot);
    }

    this.weaponIconActor = new Actor({
      name: "hud-weapon-icon",
      pos: vec(WEAPON_ICON_X, WEAPON_HUD_Y),
      width: WEAPON_ICON_WIDTH,
      height: WEAPON_ICON_HEIGHT,
      z: 51,
    });
    this.weaponIconActor.graphics.use(getWeaponIconGraphic("pistol", "normal"));
    scene.add(this.weaponIconActor);

    this.magazineState = {
      weaponId: "pistol",
      currentAmmo: WEAPON_STATS.pistol.magSize,
      maxAmmo: WEAPON_STATS.pistol.magSize,
      visualState: "normal",
    };
    this.magazineGraphic = createMagazineGraphic(this.magazineState);
    this.magazineActor = new Actor({
      name: "hud-ammo-magazine",
      pos: vec(MAGAZINE_ICON_X, WEAPON_HUD_Y),
      width: MAGAZINE_ICON_WIDTH,
      height: MAGAZINE_ICON_HEIGHT,
      z: 51,
    });
    this.magazineActor.graphics.use(this.magazineGraphic);
    scene.add(this.magazineActor);

    this.ammoCountLabel = createUiLabel({
      text: `${String(WEAPON_STATS.pistol.magSize)}/${String(WEAPON_STATS.pistol.magSize)}`,
      pos: vec(AMMO_COUNT_X, WEAPON_HUD_Y),
      z: 51,
      size: 20,
      bold: true,
      color: COLOR_WEAPON_DEFAULT,
      textAlign: TextAlign.Left,
      baseAlign: BaseAlign.Middle,
    });
    this.ammoCountLabel.name = "hud-ammo-count";
    scene.add(this.ammoCountLabel);

    this.ammoStatusLabel = createUiLabel({
      text: "",
      pos: vec(AMMO_COUNT_X, AMMO_STATUS_Y),
      z: 51,
      size: 12,
      bold: true,
      color: COLOR_WEAPON_AMPED,
      textAlign: TextAlign.Left,
      baseAlign: BaseAlign.Middle,
    });
    this.ammoStatusLabel.name = "hud-ammo-status";
    scene.add(this.ammoStatusLabel);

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

    // Amp Shockwave Charge Bar (pulses with glow halo when fully charged)
    this.ampGlowActor = new Actor({
      name: "hud-amp-glow",
      pos: vec(ARENA_WIDTH / 2, 58),
      width: AMP_BAR_WIDTH + 10,
      height: AMP_BAR_HEIGHT + 8,
      z: 49,
    });
    this.ampGlowActor.graphics.use(
      new Rectangle({
        width: AMP_BAR_WIDTH + 10,
        height: AMP_BAR_HEIGHT + 8,
        color: COLOR_AMP_GLOW,
      }),
    );
    this.ampGlowActor.graphics.isVisible = false;
    scene.add(this.ampGlowActor);

    this.ampBgBox = new Rectangle({
      width: AMP_BAR_WIDTH,
      height: AMP_BAR_HEIGHT,
      color: COLOR_INTENSITY_BG,
      strokeColor: COLOR_BAR_BORDER,
      lineWidth: 1,
    });
    this.ampBgActor = new Actor({
      name: "hud-amp-bg",
      pos: vec(ARENA_WIDTH / 2, 58),
      width: AMP_BAR_WIDTH,
      height: AMP_BAR_HEIGHT,
      z: 50,
    });
    this.ampBgActor.graphics.use(this.ampBgBox);
    scene.add(this.ampBgActor);

    this.ampFill = new Rectangle({
      width: 2,
      height: AMP_BAR_HEIGHT - 2,
      color: COLOR_AMP_CHARGING,
    });
    this.ampFillActor = new Actor({
      name: "hud-amp-fill",
      pos: vec(ARENA_WIDTH / 2 - AMP_BAR_WIDTH / 2, 58),
      anchor: vec(0, 0.5),
      z: 51,
    });
    this.ampFillActor.graphics.use(this.ampFill);
    scene.add(this.ampFillActor);

    this.statusBadge = createUiLabel({
      text: "",
      pos: vec(ARENA_WIDTH / 2, 76),
      z: 51,
      size: 14,
      bold: true,
      color: COLOR_SCORE,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    scene.add(this.statusBadge);

    this.mutatorBadge = createUiLabel({
      text: "",
      pos: vec(ARENA_WIDTH / 2, 92),
      z: 51,
      size: 13,
      bold: true,
      color: COLOR_SCORE,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    this.mutatorBadge.name = "hud-mutator-badge";
    this.mutatorBadge.graphics.isVisible = false;
    scene.add(this.mutatorBadge);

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

    this.newBestBadge = createUiLabel({
      text: "★ NEW BEST! ★",
      pos: vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2 - 46),
      z: 91,
      size: 20,
      bold: true,
      color: COLOR_SCORE,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    this.newBestBadge.name = "gameover-new-best";
    this.newBestBadge.graphics.isVisible = false;
    scene.add(this.newBestBadge);

    this.overlayHint = createUiLabel({
      text: "",
      pos: vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2 - 12),
      z: 91,
      size: 24,
      bold: true,
      color: Color.White,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    this.overlayHint.graphics.isVisible = false;
    scene.add(this.overlayHint);

    this.gameOverStatsLabel = createUiLabel({
      text: "",
      pos: vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2 + 24),
      z: 91,
      size: 17,
      color: COLOR_HINT,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    this.gameOverStatsLabel.name = "gameover-stats";
    this.gameOverStatsLabel.graphics.isVisible = false;
    scene.add(this.gameOverStatsLabel);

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
    const drawCardFrame = (ctx: CanvasRenderingContext2D): void => {
      traceRoundedRect(ctx, 1.5, 1.5, cardWidth - 3, cardHeight - 3, 10);
      ctx.fillStyle = PAUSE_GUIDE_BG_HEX;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = PAUSE_GUIDE_BORDER_HEX;
      ctx.stroke();
    };

    // Left Card: Xbox Controller Reference (with authentic button icons)
    const controlsCard = new Actor({
      name: "pause-controls-card",
      pos: vec(356, cardY),
      width: cardWidth,
      height: cardHeight,
      z: 91,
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
            const rowY = 72 + i * 33;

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

            // Subtle vertically-aligned dotted leader line connecting action label to Xbox button icon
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
    controlsCard.graphics.isVisible = false;
    this.pauseGuideActors.push(controlsCard);
    scene.add(controlsCard);

    // Right Card: How To Play / Mechanics Mini-Tutorial (with inline Xbox icons)
    const tipsCard = new Actor({
      name: "pause-tips-card",
      pos: vec(924, cardY),
      width: cardWidth,
      height: cardHeight,
      z: 91,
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
    tipsCard.graphics.isVisible = false;
    this.pauseGuideActors.push(tipsCard);
    scene.add(tipsCard);
  }

  reset(): void {
    this.lastHpWidth = -1;
    this.lastHpColor = null;
    this.lastGrenades = -1;
    this.lastMaxGrenades = -1;
    this.lastWeaponIconKey = "";
    this.lastMagazineSignature = "";
    this.lastAmmoCountText = "";
    this.lastAmmoCountColor = null;
    this.lastAmmoStatusText = "__reset__";
    this.lastAmmoStatusColor = null;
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
    this.lastAmpReady = false;
    this.lastAmpPulseStep = -1;
    this.ampPulsePhase = 0;
    this.lastStatusBadge = "__reset__";
    this.lastMutatorId = null;
    this.lastBossVisible = false;
    this.lastBossWidth = -1;
    this.lastBossTitle = "";
    this.lastOverlayMode = "none";
    this.lastGameOverScore = -1;
    this.lastGameOverStatsSig = "";
    this.lastPerkIndex = -1;
    this.lastPerkSignature = "";
    this.lastOverlayButtonIndex = -1;

    this.comboBadgeActor.graphics.isVisible = false;
    this.comboMultLabel.graphics.isVisible = false;
    this.comboRankLabel.graphics.isVisible = false;
    this.comboStreakLabel.graphics.isVisible = false;
    this.comboTimerBgActor.graphics.isVisible = false;
    this.comboTimerFillActor.graphics.isVisible = false;
    this.comboBadgeActor.scale.setTo(1, 1);

    this.ampGlowActor.graphics.isVisible = false;
    this.ampGlowActor.scale.setTo(1, 1);
    this.ampBgActor.scale.setTo(1, 1);
    this.ampFillActor.scale.setTo(1, 1);
    this.ampBgBox.strokeColor = COLOR_BAR_BORDER;
    this.ampBgBox.lineWidth = 1;
    this.ampFill.color = COLOR_AMP_CHARGING;

    this.bossBarBg.graphics.isVisible = false;
    this.bossBarFillActor.graphics.isVisible = false;
    this.bossLabel.graphics.isVisible = false;
    this.mutatorBadge.graphics.isVisible = false;

    this.overlayBackdrop.graphics.isVisible = false;
    this.overlayTitle.graphics.isVisible = false;
    this.newBestBadge.graphics.isVisible = false;
    this.overlayHint.graphics.isVisible = false;
    this.gameOverStatsLabel.graphics.isVisible = false;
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

  sync(hp: number, maxHp: number, weapon: WeaponComponent, state: MatchState, dtSec = 0): void {
    const safeMaxHp = Math.max(1, maxHp);
    const ratio = Math.max(0, Math.min(1, hp / safeMaxHp));
    const hpWidth = Math.max(1, Math.round(HP_BAR_WIDTH * ratio));
    const hpColor = ratio > 0.5 ? COLOR_HP_HIGH : ratio > 0.25 ? COLOR_HP_MID : COLOR_HP_LOW;

    if (hpWidth !== this.lastHpWidth) {
      this.lastHpWidth = hpWidth;
      this.hpFill.width = hpWidth;
    }
    if (hpColor !== this.lastHpColor) {
      this.lastHpColor = hpColor;
      this.hpFill.color = hpColor;
    }

    if (weapon.grenades !== this.lastGrenades || weapon.maxGrenades !== this.lastMaxGrenades) {
      this.lastGrenades = weapon.grenades;
      this.lastMaxGrenades = weapon.maxGrenades;
      for (let i = 0; i < this.grenadeSlots.length; i += 1) {
        const slot = this.grenadeSlots[i];
        if (!slot) continue;
        const visible = i < weapon.maxGrenades;
        slot.graphics.isVisible = visible;
        if (visible) {
          slot.graphics.use(getGrenadeHudIconGraphic(i < weapon.grenades));
        }
      }
    }

    const visualState: WeaponHudVisualState = weapon.isReloading
      ? weapon.reloadJammed
        ? "jammed"
        : "reloading"
      : weapon.isAmped
        ? "amped"
        : "normal";

    const weaponIconKey = `${weapon.weaponId}:${visualState}`;
    if (weaponIconKey !== this.lastWeaponIconKey) {
      this.lastWeaponIconKey = weaponIconKey;
      this.weaponIconActor.graphics.use(getWeaponIconGraphic(weapon.weaponId, visualState));
    }

    const magazineSignature = `${weapon.weaponId}:${String(weapon.currentAmmo)}/${String(weapon.maxAmmo)}:${visualState}`;
    if (magazineSignature !== this.lastMagazineSignature) {
      this.lastMagazineSignature = magazineSignature;
      this.magazineState.weaponId = weapon.weaponId;
      this.magazineState.currentAmmo = weapon.currentAmmo;
      this.magazineState.maxAmmo = weapon.maxAmmo;
      this.magazineState.visualState = visualState;
      this.magazineGraphic.flagDirty();
    }

    const ammoCountText = `${String(weapon.currentAmmo)}/${String(weapon.maxAmmo)}`;
    const ammoColor =
      visualState === "jammed"
        ? COLOR_WEAPON_JAMMED
        : visualState === "reloading"
          ? COLOR_WEAPON_RELOAD
          : visualState === "amped"
            ? COLOR_WEAPON_AMPED
            : COLOR_WEAPON_DEFAULT;
    if (ammoCountText !== this.lastAmmoCountText) {
      this.lastAmmoCountText = ammoCountText;
      this.ammoCountLabel.text = ammoCountText;
    }
    if (ammoColor !== this.lastAmmoCountColor) {
      this.lastAmmoCountColor = ammoColor;
      this.ammoCountLabel.color = ammoColor;
    }

    const statusText =
      visualState === "jammed"
        ? "JAMMED"
        : visualState === "reloading"
          ? "RELOAD"
          : visualState === "amped"
            ? "AMPED!"
            : "";
    if (statusText !== this.lastAmmoStatusText) {
      this.lastAmmoStatusText = statusText;
      this.ammoStatusLabel.text = statusText;
      this.ammoCountLabel.pos.y = statusText.length > 0 ? WEAPON_HUD_Y - 8 : WEAPON_HUD_Y;
    }
    if (ammoColor !== this.lastAmmoStatusColor) {
      this.lastAmmoStatusColor = ammoColor;
      this.ammoStatusLabel.color = ammoColor;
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
    if (ampWidth !== this.lastAmpWidth) {
      this.lastAmpWidth = ampWidth;
      this.ampFill.width = ampWidth;
    }

    const ampReady = state.isAmpBlastReady;
    if (ampReady) {
      if (!this.lastAmpReady) {
        this.lastAmpReady = true;
        this.ampPulsePhase = 0;
        this.ampGlowActor.graphics.isVisible = true;
        this.ampBgBox.lineWidth = 2;
      } else if (!state.isSimulationHalted && dtSec > 0) {
        this.ampPulsePhase = (this.ampPulsePhase + dtSec * AMP_PULSE_HZ) % 1;
      }
      const pulse = 0.5 + 0.5 * Math.cos(this.ampPulsePhase * Math.PI * 2);
      const pulseStep = Math.round(pulse * AMP_PULSE_STEPS);
      if (pulseStep !== this.lastAmpPulseStep) {
        this.lastAmpPulseStep = pulseStep;
        const norm = pulseStep / AMP_PULSE_STEPS;
        this.ampFill.color = AMP_READY_FILL_COLORS[pulseStep] ?? COLOR_AMP_CHARGING;
        this.ampBgBox.strokeColor = AMP_READY_BORDER_COLORS[pulseStep] ?? COLOR_BAR_BORDER;
        this.ampGlowActor.graphics.opacity = 0.22 + norm * 0.78;
        this.ampGlowActor.scale.setTo(1 + norm * 0.05, 1 + norm * 0.45);
        const barScaleY = 1 + norm * 0.3;
        this.ampBgActor.scale.setTo(1, barScaleY);
        this.ampFillActor.scale.setTo(1, barScaleY);
      }
    } else if (this.lastAmpReady || this.lastAmpPulseStep !== -1) {
      this.lastAmpReady = false;
      this.lastAmpPulseStep = -1;
      this.ampPulsePhase = 0;
      this.ampGlowActor.graphics.isVisible = false;
      this.ampGlowActor.scale.setTo(1, 1);
      this.ampBgActor.scale.setTo(1, 1);
      this.ampFillActor.scale.setTo(1, 1);
      this.ampBgBox.strokeColor = COLOR_BAR_BORDER;
      this.ampBgBox.lineWidth = 1;
      this.ampFill.color = COLOR_AMP_CHARGING;
    }

    const badgeText = state.isOverdrive ? "OVERDRIVE SHRED!" : "";
    if (badgeText !== this.lastStatusBadge) {
      this.lastStatusBadge = badgeText;
      this.statusBadge.text = badgeText;
      this.statusBadge.color = COLOR_SCORE;
    }

    const activeMutator = state.activeMutator;
    const mutatorId = activeMutator?.id ?? null;
    if (mutatorId !== this.lastMutatorId) {
      this.lastMutatorId = mutatorId;
      if (activeMutator) {
        this.mutatorBadge.text = activeMutator.title;
        this.mutatorBadge.color = MUTATOR_COLORS.get(activeMutator.id) ?? COLOR_SCORE;
        this.mutatorBadge.graphics.isVisible = true;
      } else {
        this.mutatorBadge.text = "";
        this.mutatorBadge.graphics.isVisible = false;
      }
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
      const bossTitle = state.bossEnraged ? `${state.bossName} • OVERLOAD` : state.bossName;
      if (bossTitle !== this.lastBossTitle) {
        this.lastBossTitle = bossTitle;
        this.bossLabel.text = bossTitle;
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
    const gameOverStatsSig = `${String(state.wave)}|${String(state.totalKills)}|${String(state.bestCombo)}|${String(state.perfectReloads)}|${String(state.isNewBestScore)}`;

    if (
      overlayMode !== this.lastOverlayMode ||
      (overlayMode === "gameover" &&
        (state.score !== this.lastGameOverScore ||
          gameOverStatsSig !== this.lastGameOverStatsSig)) ||
      ((overlayMode === "paused" || overlayMode === "gameover") &&
        state.selectedOverlayButtonIndex !== this.lastOverlayButtonIndex) ||
      (overlayMode === "perk" &&
        (state.selectedPerkIndex !== this.lastPerkIndex || perkSig !== this.lastPerkSignature))
    ) {
      this.lastOverlayMode = overlayMode;
      const showOverlay = overlayMode !== "none";
      const showStdButtons = overlayMode === "paused" || overlayMode === "gameover";
      const showPerkCards = overlayMode === "perk";
      const showPauseGuide = overlayMode === "paused";
      const showGameOver = overlayMode === "gameover";

      this.overlayBackdrop.graphics.isVisible = showOverlay;
      this.overlayTitle.graphics.isVisible = showOverlay;
      this.overlayHint.graphics.isVisible = showGameOver;
      this.gameOverStatsLabel.graphics.isVisible = showGameOver;
      this.newBestBadge.graphics.isVisible = showGameOver && state.isNewBestScore;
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
        this.lastGameOverStatsSig = gameOverStatsSig;
        this.overlayTitle.pos = vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2 - 104);
        this.newBestBadge.pos = vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2 - 48);
        this.overlayHint.pos = vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2 - 14);
        this.gameOverStatsLabel.pos = vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2 + 24);
        this.primaryButton.actor.pos = vec(ARENA_WIDTH / 2 - 140, ARENA_HEIGHT / 2 + 98);
        this.launcherButton.actor.pos = vec(ARENA_WIDTH / 2 + 140, ARENA_HEIGHT / 2 + 98);
        this.overlayTitle.text = "GAME OVER";
        this.overlayHint.text = `Score: ${String(state.score)}  (Best: ${String(state.bestScore)})`;
        this.gameOverStatsLabel.text = `Wave ${String(Math.max(1, state.wave))}  •  Kills ${String(state.totalKills)}  •  Best Combo ${String(state.bestCombo)}x  •  Perfect Reloads ${String(state.perfectReloads)}`;
        this.primaryButton.label.text = "Retry";
      } else if (overlayMode === "paused") {
        this.overlayTitle.pos = vec(ARENA_WIDTH / 2, 74);
        this.primaryButton.actor.pos = vec(ARENA_WIDTH / 2 - 140, 582);
        this.launcherButton.actor.pos = vec(ARENA_WIDTH / 2 + 140, 582);
        this.overlayTitle.text = "PAUSED";
        this.primaryButton.label.text = "Resume";
      } else if (overlayMode === "perk") {
        this.lastPerkIndex = state.selectedPerkIndex;
        this.lastPerkSignature = perkSig;
        this.overlayTitle.pos = vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2 - 115);
        this.overlayTitle.text = "ENCORE UPGRADE";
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
