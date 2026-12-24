import {
  Actor,
  BaseAlign,
  Color,
  CoordPlane,
  Label,
  Rectangle,
  TextAlign,
  vec,
  type Canvas,
  type Graphic,
  type Scene,
} from "excalibur";
import type { InputBinding } from "../../../shared/input.ts";
import {
  PAUSE_GUIDE_CARD_HEIGHT,
  PAUSE_GUIDE_CARD_WIDTH,
  createPauseControlsCardCanvas,
  createPauseTipsCardCanvas,
  type PauseControlRow,
  type PauseGuideTip,
} from "../../../shared/pauseGuide.ts";
import { optimizeStaticActor } from "../../../shared/poolable.ts";
import {
  bindPointerClick,
  createCrispCanvas,
  createDimBackdropActor,
  createUiButton,
  createUiLabel,
  traceRoundedRect,
  UI_FONT_FAMILY,
  type PointerClickHandle,
  type UiButtonHandle,
} from "../../../shared/ui.ts";
import {
  drawInlineHintLine,
  drawXboxGlyph,
  type InlineHintToken,
} from "../../../shared/xboxIcons.ts";
import type { PlayerSlot } from "../components/playerComponent.ts";
import type { WeaponComponent } from "../components/weaponComponent.ts";
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  COMBO_DECAY_SEC,
  MAX_GRENADES,
  WEAPON_STATS,
  type WeaponId,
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
  createMutableMagazineGraphic,
  getGrenadeHudIconGraphic,
  getWeaponIconGraphic,
  GRENADE_HUD_ICON_SIZE,
  MAGAZINE_ICON_HEIGHT,
  MAGAZINE_ICON_WIDTH,
  WEAPON_ICON_HEIGHT,
  WEAPON_ICON_WIDTH,
  type MutableMagazineGraphic,
  type WeaponHudVisualState,
} from "./weaponHudIcons.ts";

const HP_BAR_WIDTH = 220;
const HP_BAR_HEIGHT = 18;
const HP_BAR_Y = 22;
const INTENSITY_BAR_WIDTH = 300;
const INTENSITY_BAR_HEIGHT = 10;
const INTENSITY_BAR_Y = 40;
const AMP_BAR_WIDTH = HP_BAR_WIDTH;
const AMP_BAR_HEIGHT = 7;
const AMP_BAR_Y = 40;
const BOSS_BAR_WIDTH = 440;
const BOSS_BAR_HEIGHT = 16;
const OWNED_PERK_ICON_SIZE = 28;
const P1_HP_BAR_LEFT_1P_X = 30;
const P1_HP_BAR_LEFT_COOP_X = 68;
const P1_LOADOUT_LEFT_X = 50;
const OWNED_PERK_ICON_START_X = P1_LOADOUT_LEFT_X + OWNED_PERK_ICON_SIZE / 2;
const OWNED_PERK_ICON_Y = 68;
const OWNED_PERK_ICON_STEP = 34;
const OWNED_PERK_ICONS_PER_ROW = 8;
const P2_HP_BAR_LEFT_X = 992;
const P2_OWNED_PERK_START_X = P2_HP_BAR_LEFT_X + HP_BAR_WIDTH - OWNED_PERK_ICON_SIZE / 2;
const P2_LOADOUT_LEFT_X = 1008;
const P1_GRENADE_HUD_START_X = P1_LOADOUT_LEFT_X + GRENADE_HUD_ICON_SIZE / 2;
const P2_GRENADE_HUD_START_X = P2_LOADOUT_LEFT_X + GRENADE_HUD_ICON_SIZE / 2;
const GRENADE_HUD_Y = 592;
const GRENADE_HUD_STEP = 34;
const WEAPON_HUD_Y = 642;
const P1_WEAPON_ICON_X = P1_LOADOUT_LEFT_X + WEAPON_ICON_WIDTH / 2;
const P1_MAGAZINE_ICON_X = P1_LOADOUT_LEFT_X + WEAPON_ICON_WIDTH + 8 + MAGAZINE_ICON_WIDTH / 2;
const P1_AMMO_COUNT_X = P1_LOADOUT_LEFT_X + WEAPON_ICON_WIDTH + 8 + MAGAZINE_ICON_WIDTH + 10;
const P2_WEAPON_ICON_X = P2_LOADOUT_LEFT_X + WEAPON_ICON_WIDTH / 2;
const P2_MAGAZINE_ICON_X = P2_LOADOUT_LEFT_X + WEAPON_ICON_WIDTH + 8 + MAGAZINE_ICON_WIDTH / 2;
const P2_AMMO_COUNT_X = P2_LOADOUT_LEFT_X + WEAPON_ICON_WIDTH + 8 + MAGAZINE_ICON_WIDTH + 10;
const AMMO_STATUS_Y = 657;
const PERK_CARD_ICON_SIZE = 38;
const PERK_CARD_SPACING = 348;
const LOBBY_CARD_WIDTH = 380;
const LOBBY_CARD_HEIGHT = 256;
const LOBBY_CARD_Y = 324;
const LOBBY_P1_CARD_X = 425;
const LOBBY_P2_CARD_X = 855;
const LOBBY_HINT_WIDTH = 720;
const LOBBY_HINT_HEIGHT = 48;
const LOBBY_HINT_Y = 516;
const COMBO_BADGE_WIDTH = 166;
const COMBO_BADGE_HEIGHT = 56;
const COMBO_TIMER_BAR_WIDTH = 144;
const COMBO_TIMER_BAR_HEIGHT = 5;
const COMBO_BADGE_X = ARENA_WIDTH / 2;
const COMBO_BADGE_Y = 84;
const COMBO_BADGE_OVERDRIVE_Y = 98;

const COLOR_BAR_BG = Color.fromHex("#1e293b");
const COLOR_BAR_BORDER = Color.fromHex("#475569");
const COLOR_HP_HIGH = Color.fromHex("#22c55e");
const COLOR_HP_P2_HIGH = Color.fromHex("#38bdf8");
const COLOR_HP_MID = Color.fromHex("#f59e0b");
const COLOR_HP_LOW = Color.fromHex("#ef4444");
const COLOR_P1_TAG = Color.fromHex("#4ade80");
const COLOR_P2_TAG = Color.fromHex("#38bdf8");
const COLOR_PERK_BG_P1_FOCUSED = Color.fromHex("#14532d");
const COLOR_PERK_BG_P1_LOCKED = Color.fromHex("#166534");
const COLOR_PERK_BG_P2_FOCUSED = Color.fromHex("#0c4a6e");
const COLOR_PERK_BG_P2_LOCKED = Color.fromHex("#083344");
const COLOR_PERK_BORDER_P1 = Color.fromHex("#4ade80");
const COLOR_PERK_BORDER_P2 = Color.fromHex("#38bdf8");
const COLOR_INTENSITY_BG = Color.fromHex("#1e1b2e");
const COLOR_INTENSITY_LOW = Color.fromHex("#38bdf8");
const COLOR_INTENSITY_MID = Color.fromHex("#f97316");
const COLOR_INTENSITY_HIGH = Color.fromHex("#ef4444");
const COLOR_INTENSITY_OVERDRIVE = Color.fromHex("#fde047");
const COLOR_AMP_CHARGING = Color.fromHex("#a855f7");
const COLOR_AMP_READY_FILL = Color.fromRGB(255, 244, 255, 1);
const COLOR_AMP_READY_BORDER = Color.fromRGB(255, 255, 255, 1);
const COLOR_AMP_GLOW = Color.fromRGB(232, 121, 249, 0.55);
const AMP_PULSE_HZ = 2.4;
const AMP_PULSE_STEPS = 12;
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
const COLOR_HINT = Color.fromHex("#cbd5e1");
const COLOR_OVERLAY = Color.fromRGB(8, 10, 16, 0.82);
const COLOR_GAMEOVER_TITLE = Color.fromHex("#f87171");
const COLOR_GAMEOVER_CARD_BG = Color.fromRGB(15, 23, 42, 0.95);
const COLOR_GAMEOVER_WAVE = Color.fromHex("#e879f9");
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

let cachedPauseControlsCardGraphic: Canvas | null = null;
let cachedPauseTipsCardGraphic: Canvas | null = null;
type PerkCardVariant =
  | "solo_normal"
  | "solo_focused"
  | "p1_normal"
  | "p1_focused"
  | "p1_locked"
  | "p2_normal"
  | "p2_focused"
  | "p2_locked";
const perkCardRectCache = new Map<string, Rectangle>();

export function clearPauseGuideCardCache(): void {
  cachedPauseControlsCardGraphic = null;
  cachedPauseTipsCardGraphic = null;
  perkCardRectCache.clear();
}

function getPerkCardGraphic(height: number, variant: PerkCardVariant): Rectangle {
  const key = `${String(height)}:${variant}`;
  const cached = perkCardRectCache.get(key);
  if (cached) {
    return cached;
  }
  let color = COLOR_PERK_BG;
  let strokeColor = COLOR_PERK_BORDER;
  let lineWidth = 2.5;
  switch (variant) {
    case "solo_focused":
      color = COLOR_PERK_BG_FOCUSED;
      strokeColor = COLOR_PERK_BORDER_FOCUSED;
      lineWidth = 5;
      break;
    case "solo_normal":
      color = COLOR_PERK_BG;
      strokeColor = COLOR_PERK_BORDER;
      lineWidth = 2.5;
      break;
    case "p1_focused":
      color = COLOR_PERK_BG_P1_FOCUSED;
      strokeColor = COLOR_PERK_BORDER_FOCUSED;
      lineWidth = 5;
      break;
    case "p1_locked":
      color = COLOR_PERK_BG_P1_LOCKED;
      strokeColor = COLOR_PERK_BORDER_P1;
      lineWidth = 5;
      break;
    case "p1_normal":
      color = COLOR_PERK_BG;
      strokeColor = COLOR_PERK_BORDER_P1;
      lineWidth = 2.5;
      break;
    case "p2_focused":
      color = COLOR_PERK_BG_P2_FOCUSED;
      strokeColor = COLOR_PERK_BORDER_FOCUSED;
      lineWidth = 5;
      break;
    case "p2_locked":
      color = COLOR_PERK_BG_P2_LOCKED;
      strokeColor = COLOR_PERK_BORDER_P2;
      lineWidth = 5;
      break;
    case "p2_normal":
      color = COLOR_PERK_BG;
      strokeColor = COLOR_PERK_BORDER_P2;
      lineWidth = 2.5;
      break;
  }
  const rect = new Rectangle({
    width: 322,
    height,
    color,
    strokeColor,
    lineWidth,
  });
  perkCardRectCache.set(key, rect);
  return rect;
}

function setActorGraphicIfChanged(actor: Actor, graphic: Graphic): void {
  if (actor.graphics.current !== graphic) {
    actor.graphics.use(graphic);
  }
}

function configureHudActorTree(actor: Actor, interactive = false): void {
  if (!actor.parent) {
    actor.transform.coordPlane = CoordPlane.Screen;
  }
  if (interactive) {
    actor.addTag("ex.is_sleeping");
    actor.graphics.forceOnScreen = true;
  } else {
    optimizeStaticActor(actor, { forceOnScreen: true });
  }
  for (const child of actor.children) {
    if (child instanceof Actor) {
      configureHudActorTree(child, false);
    }
  }
}

function getPauseControlsCardGraphic(): Canvas {
  cachedPauseControlsCardGraphic ??= createPauseControlsCardCanvas({
    rows: PAUSE_CONTROL_ROWS,
    rowStartY: 72,
    rowStepY: 33,
  });
  return cachedPauseControlsCardGraphic;
}

function getPauseTipsCardGraphic(): Canvas {
  cachedPauseTipsCardGraphic ??= createPauseTipsCardCanvas({
    tips: PAUSE_GUIDE_TIPS,
  });
  return cachedPauseTipsCardGraphic;
}

const PERK_ACCENT_COLORS = new Map<EncorePerkId, Color>(
  ENCORE_PERKS.map((perk) => [perk.id, Color.fromHex(perk.accentHex)]),
);
const MUTATOR_COLORS = new Map<WaveMutatorId, Color>(
  Object.values(WAVE_MUTATORS).map((mutator) => [mutator.id, Color.fromHex(mutator.colorHex)]),
);

const PAUSE_CONTROL_ROWS: readonly PauseControlRow[] = [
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

const PAUSE_GUIDE_TIPS: readonly PauseGuideTip[] = [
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

export interface HudPlayerSnapshot {
  readonly hp: number;
  readonly maxHp: number;
  readonly weapon: WeaponComponent;
  readonly isDowned?: boolean;
}

export interface HudCoopSyncData {
  readonly p1Downed?: boolean;
  readonly p2?: HudPlayerSnapshot | null;
}

export interface ArenaHudCallbacks {
  readonly onPrimaryAction?: () => void;
  readonly onReturnToLauncher?: () => void;
  readonly onSelectPerk?: (index: number, slot?: PlayerSlot) => void;
  readonly onHoverPerk?: (index: number, slot?: PlayerSlot) => void;
  readonly onHoverOverlayButton?: (index: number) => void;
  readonly onToggleLobbySlot?: (slot: PlayerSlot) => void;
  readonly onStartFromLobby?: () => void;
}

type OverlayMode = "none" | "lobby" | "paused" | "gameover" | "perk";

function formatBindingLabel(binding: InputBinding | null): string {
  if (!binding) {
    return "";
  }
  return binding.kind === "gamepad"
    ? `CONTROLLER ${String(binding.index + 1)}`
    : "KEYBOARD & MOUSE";
}

function drawLobbyPlayerCard(
  ctx: CanvasRenderingContext2D,
  slot: PlayerSlot,
  joined: boolean,
  binding: InputBinding | null,
): void {
  const w = LOBBY_CARD_WIDTH;
  const h = LOBBY_CARD_HEIGHT;
  const accentHex = slot === 0 ? "#22c55e" : "#38bdf8";
  const accentBrightHex = slot === 0 ? "#4ade80" : "#7dd3fc";
  const pillFillHex = slot === 0 ? "#14532d" : "#0c4a6e";

  ctx.save();
  traceRoundedRect(ctx, 2, 2, w - 4, h - 4, 14);
  ctx.fillStyle = joined ? "rgba(15, 23, 42, 0.96)" : "rgba(15, 23, 42, 0.78)";
  ctx.fill();

  if (joined) {
    ctx.lineWidth = 3;
    ctx.strokeStyle = accentHex;
    ctx.stroke();

    // Top color-coded player strip
    ctx.save();
    traceRoundedRect(ctx, 2, 2, w - 4, h - 4, 14);
    ctx.clip();
    ctx.fillStyle = accentHex;
    ctx.fillRect(0, 0, w, 8);
    ctx.restore();
  } else {
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#475569";
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Player header
  ctx.font = `800 24px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = joined ? accentBrightHex : "#94a3b8";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(slot === 0 ? "PLAYER 1" : "PLAYER 2", w / 2, 46);

  if (joined) {
    // READY pill badge
    const pillW = 196;
    const pillH = 58;
    traceRoundedRect(ctx, (w - pillW) / 2, h / 2 - pillH / 2 + 4, pillW, pillH, 12);
    ctx.fillStyle = pillFillHex;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = accentBrightHex;
    ctx.stroke();

    ctx.font = `800 28px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = accentBrightHex;
    ctx.fillText("READY", w / 2, h / 2 + 5);

    // Input device tag
    ctx.font = `700 15px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = "#cbd5e1";
    ctx.fillText(formatBindingLabel(binding), w / 2, h - 38);
  } else {
    // Empty P2 card: just the Xbox (A) glyph (clean & unmistakable from couch distance)
    drawXboxGlyph(ctx, "A", w / 2, h / 2 + 18, 68);
  }

  ctx.restore();
}

interface PerkCardHandle {
  readonly actor: Actor;
  readonly icon: Actor;
  readonly title: Label;
  readonly subtitle: Label;
  readonly pointerClick: PointerClickHandle;
}

interface LoadoutHudGroup {
  readonly grenadeSlots: readonly Actor[];
  readonly weaponIconActor: Actor;
  readonly magazineGraphic: MutableMagazineGraphic;
  readonly ammoCountLabel: Label;
  readonly ammoStatusLabel: Label;
  readonly ownedPerkIcons: readonly Actor[];
}

interface LoadoutCacheState {
  lastGrenades: number;
  lastMaxGrenades: number;
  lastWeaponId: WeaponId | null;
  lastVisualState: WeaponHudVisualState | null;
  lastAmmo: number;
  lastMaxAmmo: number;
  lastAmmoCountColor: Color | null;
  lastAmmoStatusText: string;
  lastAmmoStatusColor: Color | null;
  lastOwnedPerksVersion: number;
}

function createLoadoutCacheState(): LoadoutCacheState {
  return {
    lastGrenades: -1,
    lastMaxGrenades: -1,
    lastWeaponId: null,
    lastVisualState: null,
    lastAmmo: -1,
    lastMaxAmmo: -1,
    lastAmmoCountColor: null,
    lastAmmoStatusText: "",
    lastAmmoStatusColor: null,
    lastOwnedPerksVersion: -1,
  };
}

function resetLoadoutCacheState(cache: LoadoutCacheState): void {
  cache.lastGrenades = -1;
  cache.lastMaxGrenades = -1;
  cache.lastWeaponId = null;
  cache.lastVisualState = null;
  cache.lastAmmo = -1;
  cache.lastMaxAmmo = -1;
  cache.lastAmmoCountColor = null;
  cache.lastAmmoStatusText = "__reset__";
  cache.lastAmmoStatusColor = null;
  cache.lastOwnedPerksVersion = -1;
}

interface AmpBarHandle {
  readonly glowActor: Actor;
  readonly bgActor: Actor;
  readonly fillActor: Actor;
  lastWidthPx: number;
  lastReady: boolean;
  lastPulseStep: number;
  pulsePhase: number;
}

export class ArenaHud {
  private readonly hpBgActor: Actor;
  private readonly hpFillActor: Actor;
  private readonly hpFill: Rectangle;
  private readonly p1TagLabel: Label;
  private readonly p1AmpBar: AmpBarHandle;
  private readonly p1LoadoutCache = createLoadoutCacheState();
  private readonly grenadeSlots: Actor[] = [];
  private readonly weaponIconActor: Actor;
  private readonly magazineActor: Actor;
  private readonly p1MagazineGraphic: MutableMagazineGraphic;
  private readonly ammoCountLabel: Label;
  private readonly ammoStatusLabel: Label;
  private readonly ownedPerkIcons: Actor[] = [];
  private readonly p1LoadoutGroup: LoadoutHudGroup;

  // P2 HUD group (hidden in 1P, grouped on right side in 2P)
  private readonly p2LoadoutCache = createLoadoutCacheState();
  private readonly p2TagLabel: Label;
  private readonly p2HpBgActor: Actor;
  private readonly p2HpFillActor: Actor;
  private readonly p2HpFill: Rectangle;
  private readonly p2AmpBar: AmpBarHandle;
  private readonly p2GrenadeSlots: Actor[] = [];
  private readonly p2WeaponIconActor: Actor;
  private readonly p2MagazineActor: Actor;
  private readonly p2MagazineGraphic: MutableMagazineGraphic;
  private readonly p2AmmoCountLabel: Label;
  private readonly p2AmmoStatusLabel: Label;
  private readonly p2OwnedPerkIcons: Actor[] = [];
  private readonly p2LoadoutGroup: LoadoutHudGroup;

  private readonly waveLabel: Label;
  private readonly intensityFillActor: Actor;
  private readonly intensityFill: Rectangle;
  private readonly statusBadge: Label;
  private readonly mutatorBadge: Label;
  private readonly scoreLabel: Label;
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
  private readonly bossLabel: Label;

  private readonly overlayBackdrop: Actor;
  private readonly overlayTitle: Label;
  private readonly newBestBadge: Label;
  private readonly gameOverCard: Actor;
  private readonly overlayHint: Label;
  private readonly gameOverBestLabel: Label;
  private readonly gameOverWaveLabel: Label;
  private readonly gameOverStatsLabel: Label;
  private readonly primaryButton: UiButtonHandle;
  private readonly launcherButton: UiButtonHandle;
  private readonly perkCards: PerkCardHandle[] = [];
  private readonly p2PerkCards: PerkCardHandle[] = [];
  private readonly p1PerkHeader: Label;
  private readonly p2PerkHeader: Label;
  private readonly lobbyP1Card: Actor;
  private readonly lobbyP2Card: Actor;
  private lobbyP1Graphic: Canvas | null = null;
  private lobbyP2Graphic: Canvas | null = null;
  private readonly lobbyP1Click: PointerClickHandle;
  private readonly lobbyP2Click: PointerClickHandle;
  private readonly lobbyHintActor: Actor;
  private lobbyHintGraphic: Canvas | null = null;
  private readonly lobbyHintClick: PointerClickHandle;
  private lobbyP1Joined = true;
  private lobbyP1Binding: InputBinding | null = { kind: "keyboard-mouse" };
  private lobbyP2Joined = false;
  private lobbyP2Binding: InputBinding | null = null;
  private readonly pauseControlsCard: Actor;
  private readonly pauseTipsCard: Actor;
  private readonly pauseGuideActors: Actor[] = [];
  private pauseCardsAttached = false;

  private lastCoopLayout = false;
  private lastP1Downed = false;
  private lastP2Downed = false;
  private lastHpWidth = -1;
  private lastHpColor: Color | null = null;

  private lastP2HpWidth = -1;
  private lastP2HpColor: Color | null = null;

  private lastWave = -1;
  private lastScore = -1;
  private lastComboVisible = false;
  private lastCombo = -1;
  private lastComboMult = -1;
  private lastComboOverdrive = false;
  private lastComboRankText = "";
  private lastComboColor: Color | null = null;
  private lastComboBgColor: Color | null = null;
  private lastComboBorderWidth = -1;
  private lastComboTimerWidth = -1;
  private lastComboScale = -1;
  private lastComboY = COMBO_BADGE_Y;
  private lastIntensityWidth = -1;
  private lastIntensityColor: Color | null = null;
  private lastStatusBadge = "";
  private lastMutatorId: WaveMutatorId | null = null;
  private lastMutatorY = 58;
  private lastBossVisible = false;
  private lastBossWidth = -1;
  private lastBossName = "";
  private lastBossEnraged = false;
  private lastOverlayMode: OverlayMode = "none";
  private lastGameOverScore = -1;
  private lastGameOverWave = -1;
  private lastGameOverKills = -1;
  private lastGameOverBestCombo = -1;
  private lastGameOverReloads = -1;
  private lastGameOverIsNewBest = false;
  private lastPerkIndex = -1;
  private lastPerkPlayerCount = -1;
  private lastPerkP2Index = -1;
  private lastPerkLocked0 = false;
  private lastPerkLocked1 = false;
  private lastPerkChoiceCount = -1;
  private lastPerkId0: EncorePerkId | null = null;
  private lastPerkId1: EncorePerkId | null = null;
  private lastPerkId2: EncorePerkId | null = null;
  private lastP2PerkChoiceCount = -1;
  private lastP2PerkId0: EncorePerkId | null = null;
  private lastP2PerkId1: EncorePerkId | null = null;
  private lastP2PerkId2: EncorePerkId | null = null;
  private lastLobbyJoinedCount = -1;
  private lastLobbyP1Kind: InputBinding["kind"] | null = null;
  private lastLobbyP1Index = -1;
  private lastLobbyP2Kind: InputBinding["kind"] | null = null;
  private lastLobbyP2Index = -1;
  private lastOverlayButtonIndex = -1;

  constructor(scene: Scene, callbacks: ArenaHudCallbacks = {}) {
    // Health & Amp Blast Bars (Top-Left, P1)
    this.p1TagLabel = createUiLabel({
      text: "P1",
      pos: vec(30, 30),
      z: 51,
      size: 16,
      bold: true,
      color: COLOR_P1_TAG,
      textAlign: TextAlign.Left,
      baseAlign: BaseAlign.Middle,
    });
    this.p1TagLabel.name = "hud-p1-tag";
    this.p1TagLabel.graphics.isVisible = false;
    scene.add(this.p1TagLabel);

    this.hpBgActor = new Actor({
      pos: vec(P1_HP_BAR_LEFT_1P_X + HP_BAR_WIDTH / 2, HP_BAR_Y),
      width: HP_BAR_WIDTH,
      height: HP_BAR_HEIGHT,
      z: 50,
    });
    this.hpBgActor.graphics.use(
      new Rectangle({
        width: HP_BAR_WIDTH,
        height: HP_BAR_HEIGHT,
        color: COLOR_BAR_BG,
        strokeColor: COLOR_BAR_BORDER,
        lineWidth: 2,
      }),
    );
    scene.add(this.hpBgActor);

    this.hpFill = new Rectangle({
      width: HP_BAR_WIDTH,
      height: HP_BAR_HEIGHT - 4,
      color: COLOR_HP_HIGH,
    });
    this.hpFillActor = new Actor({
      pos: vec(P1_HP_BAR_LEFT_1P_X, HP_BAR_Y),
      anchor: vec(0, 0.5),
      z: 51,
    });
    this.hpFillActor.graphics.use(this.hpFill);
    scene.add(this.hpFillActor);

    this.p1AmpBar = this.createAmpBar(scene, "hud-amp", P1_HP_BAR_LEFT_1P_X, true);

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

    // P1 Bottom-Left Loadout Cluster (consistent in both 1P and 2P): Grenades + Weapon + Magazine + Ammo
    for (let i = 0; i < MAX_GRENADES + 1; i += 1) {
      const slot = new Actor({
        name: `hud-grenade-slot-${String(i)}`,
        pos: vec(P1_GRENADE_HUD_START_X + i * GRENADE_HUD_STEP, GRENADE_HUD_Y),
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
      pos: vec(P1_WEAPON_ICON_X, WEAPON_HUD_Y),
      width: WEAPON_ICON_WIDTH,
      height: WEAPON_ICON_HEIGHT,
      z: 51,
    });
    this.weaponIconActor.graphics.use(getWeaponIconGraphic("pistol", "normal"));
    scene.add(this.weaponIconActor);

    const initialMagazineState = {
      weaponId: "pistol" as const,
      currentAmmo: WEAPON_STATS.pistol.magSize,
      maxAmmo: WEAPON_STATS.pistol.magSize,
      visualState: "normal" as const,
    };
    this.p1MagazineGraphic = createMutableMagazineGraphic(initialMagazineState);
    this.magazineActor = new Actor({
      name: "hud-ammo-magazine",
      pos: vec(P1_MAGAZINE_ICON_X, WEAPON_HUD_Y),
      width: MAGAZINE_ICON_WIDTH,
      height: MAGAZINE_ICON_HEIGHT,
      z: 51,
    });
    this.magazineActor.graphics.use(this.p1MagazineGraphic.canvas);
    scene.add(this.magazineActor);

    this.ammoCountLabel = createUiLabel({
      text: `${String(WEAPON_STATS.pistol.magSize)}/${String(WEAPON_STATS.pistol.magSize)}`,
      pos: vec(P1_AMMO_COUNT_X, WEAPON_HUD_Y),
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
      pos: vec(P1_AMMO_COUNT_X, AMMO_STATUS_Y),
      z: 51,
      size: 12,
      bold: true,
      color: COLOR_WEAPON_AMPED,
      textAlign: TextAlign.Left,
      baseAlign: BaseAlign.Middle,
    });
    this.ammoStatusLabel.name = "hud-ammo-status";
    scene.add(this.ammoStatusLabel);

    this.p1LoadoutGroup = {
      grenadeSlots: this.grenadeSlots,
      weaponIconActor: this.weaponIconActor,
      magazineGraphic: this.p1MagazineGraphic,
      ammoCountLabel: this.ammoCountLabel,
      ammoStatusLabel: this.ammoStatusLabel,
      ownedPerkIcons: this.ownedPerkIcons,
    };

    // P2 Grouped HUD (Top-Right HP + Amp + Perks, Bottom-Right Loadout; hidden in 1P)
    this.p2TagLabel = createUiLabel({
      text: "P2 ",
      pos: vec(ARENA_WIDTH - 28, 30),
      z: 51,
      size: 16,
      bold: true,
      color: COLOR_P2_TAG,
      textAlign: TextAlign.Right,
      baseAlign: BaseAlign.Middle,
    });
    this.p2TagLabel.name = "hud-p2-tag";
    this.p2TagLabel.graphics.isVisible = false;
    scene.add(this.p2TagLabel);

    this.p2HpBgActor = new Actor({
      name: "hud-p2-hp-bg",
      pos: vec(P2_HP_BAR_LEFT_X + HP_BAR_WIDTH / 2, HP_BAR_Y),
      width: HP_BAR_WIDTH,
      height: HP_BAR_HEIGHT,
      z: 50,
    });
    this.p2HpBgActor.graphics.use(
      new Rectangle({
        width: HP_BAR_WIDTH,
        height: HP_BAR_HEIGHT,
        color: COLOR_BAR_BG,
        strokeColor: COLOR_P2_TAG,
        lineWidth: 2,
      }),
    );
    this.p2HpBgActor.graphics.isVisible = false;
    scene.add(this.p2HpBgActor);

    this.p2HpFill = new Rectangle({
      width: HP_BAR_WIDTH,
      height: HP_BAR_HEIGHT - 4,
      color: COLOR_HP_P2_HIGH,
    });
    this.p2HpFillActor = new Actor({
      name: "hud-p2-hp-fill",
      pos: vec(P2_HP_BAR_LEFT_X, HP_BAR_Y),
      anchor: vec(0, 0.5),
      z: 51,
    });
    this.p2HpFillActor.graphics.use(this.p2HpFill);
    this.p2HpFillActor.graphics.isVisible = false;
    scene.add(this.p2HpFillActor);

    this.p2AmpBar = this.createAmpBar(scene, "hud-p2-amp", P2_HP_BAR_LEFT_X, false);

    for (let i = 0; i < ENCORE_PERKS.length; i += 1) {
      const col = i % OWNED_PERK_ICONS_PER_ROW;
      const row = Math.floor(i / OWNED_PERK_ICONS_PER_ROW);
      const iconActor = new Actor({
        name: `p2-owned-perk-icon-${String(i)}`,
        pos: vec(
          P2_OWNED_PERK_START_X - col * OWNED_PERK_ICON_STEP,
          OWNED_PERK_ICON_Y + row * OWNED_PERK_ICON_STEP,
        ),
        width: OWNED_PERK_ICON_SIZE,
        height: OWNED_PERK_ICON_SIZE,
        z: 51,
      });
      iconActor.graphics.isVisible = false;
      this.p2OwnedPerkIcons.push(iconActor);
      scene.add(iconActor);
    }

    for (let i = 0; i < MAX_GRENADES + 1; i += 1) {
      const slot = new Actor({
        name: `hud-p2-grenade-slot-${String(i)}`,
        pos: vec(P2_GRENADE_HUD_START_X + i * GRENADE_HUD_STEP, GRENADE_HUD_Y),
        width: GRENADE_HUD_ICON_SIZE,
        height: GRENADE_HUD_ICON_SIZE,
        z: 51,
      });
      slot.graphics.use(getGrenadeHudIconGraphic(true));
      slot.graphics.isVisible = false;
      this.p2GrenadeSlots.push(slot);
      scene.add(slot);
    }

    this.p2WeaponIconActor = new Actor({
      name: "hud-p2-weapon-icon",
      pos: vec(P2_WEAPON_ICON_X, WEAPON_HUD_Y),
      width: WEAPON_ICON_WIDTH,
      height: WEAPON_ICON_HEIGHT,
      z: 51,
    });
    this.p2WeaponIconActor.graphics.use(getWeaponIconGraphic("pistol", "normal"));
    this.p2WeaponIconActor.graphics.isVisible = false;
    scene.add(this.p2WeaponIconActor);

    this.p2MagazineGraphic = createMutableMagazineGraphic(initialMagazineState);
    this.p2MagazineActor = new Actor({
      name: "hud-p2-ammo-magazine",
      pos: vec(P2_MAGAZINE_ICON_X, WEAPON_HUD_Y),
      width: MAGAZINE_ICON_WIDTH,
      height: MAGAZINE_ICON_HEIGHT,
      z: 51,
    });
    this.p2MagazineActor.graphics.use(this.p2MagazineGraphic.canvas);
    this.p2MagazineActor.graphics.isVisible = false;
    scene.add(this.p2MagazineActor);

    this.p2AmmoCountLabel = createUiLabel({
      text: `${String(WEAPON_STATS.pistol.magSize)}/${String(WEAPON_STATS.pistol.magSize)}`,
      pos: vec(P2_AMMO_COUNT_X, WEAPON_HUD_Y),
      z: 51,
      size: 20,
      bold: true,
      color: COLOR_WEAPON_DEFAULT,
      textAlign: TextAlign.Left,
      baseAlign: BaseAlign.Middle,
    });
    this.p2AmmoCountLabel.name = "hud-p2-ammo-count";
    this.p2AmmoCountLabel.graphics.isVisible = false;
    scene.add(this.p2AmmoCountLabel);

    this.p2AmmoStatusLabel = createUiLabel({
      text: "",
      pos: vec(P2_AMMO_COUNT_X, AMMO_STATUS_Y),
      z: 51,
      size: 12,
      bold: true,
      color: COLOR_WEAPON_AMPED,
      textAlign: TextAlign.Left,
      baseAlign: BaseAlign.Middle,
    });
    this.p2AmmoStatusLabel.name = "hud-p2-ammo-status";
    this.p2AmmoStatusLabel.graphics.isVisible = false;
    scene.add(this.p2AmmoStatusLabel);

    this.p2LoadoutGroup = {
      grenadeSlots: this.p2GrenadeSlots,
      weaponIconActor: this.p2WeaponIconActor,
      magazineGraphic: this.p2MagazineGraphic,
      ammoCountLabel: this.p2AmmoCountLabel,
      ammoStatusLabel: this.p2AmmoStatusLabel,
      ownedPerkIcons: this.p2OwnedPerkIcons,
    };

    // Wave (Left of Center), Score (Right of Center), & Overdrive Bar (Top-Center)
    this.waveLabel = createUiLabel({
      text: "GET READY",
      pos: vec(ARENA_WIDTH / 2 - INTENSITY_BAR_WIDTH / 2, 20),
      z: 51,
      size: 22,
      bold: true,
      color: Color.White,
      textAlign: TextAlign.Left,
      baseAlign: BaseAlign.Middle,
    });
    this.waveLabel.name = "hud-wave-label";
    scene.add(this.waveLabel);

    // Trailing space absorbs Excalibur's TextAlign.Right canvas padding overhang so the last digit is never clipped
    this.scoreLabel = createUiLabel({
      text: "SCORE 0 ",
      pos: vec(ARENA_WIDTH / 2 + INTENSITY_BAR_WIDTH / 2 - 2, 20),
      z: 51,
      size: 22,
      bold: true,
      color: COLOR_SCORE,
      textAlign: TextAlign.Right,
      baseAlign: BaseAlign.Middle,
    });
    this.scoreLabel.name = "hud-score-label";
    scene.add(this.scoreLabel);

    const intensityBg = new Actor({
      pos: vec(ARENA_WIDTH / 2, INTENSITY_BAR_Y),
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
      width: INTENSITY_BAR_WIDTH,
      height: INTENSITY_BAR_HEIGHT - 2,
      color: COLOR_INTENSITY_LOW,
    });
    this.intensityFillActor = new Actor({
      pos: vec(ARENA_WIDTH / 2 - INTENSITY_BAR_WIDTH / 2, INTENSITY_BAR_Y),
      anchor: vec(0, 0.5),
      z: 51,
    });
    this.intensityFillActor.graphics.use(this.intensityFill);
    this.intensityFillActor.graphics.isVisible = false;
    scene.add(this.intensityFillActor);

    this.statusBadge = createUiLabel({
      text: "",
      pos: vec(ARENA_WIDTH / 2, 57),
      z: 51,
      size: 13,
      bold: true,
      color: COLOR_SCORE,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    scene.add(this.statusBadge);

    this.mutatorBadge = createUiLabel({
      text: "",
      pos: vec(ARENA_WIDTH / 2, 58),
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

    // Prominent Arcade Score Multiplier & Combo Decay Badge (Centered beneath Overdrive bar)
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

    const bossBarFill = new Rectangle({
      width: BOSS_BAR_WIDTH - 4,
      height: BOSS_BAR_HEIGHT - 4,
      color: COLOR_BOSS_FILL,
    });
    this.bossBarFillActor = new Actor({
      pos: vec(ARENA_WIDTH / 2 - (BOSS_BAR_WIDTH - 4) / 2, ARENA_HEIGHT - 36),
      anchor: vec(0, 0.5),
      z: 51,
    });
    this.bossBarFillActor.graphics.use(bossBarFill);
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
    this.overlayBackdrop = createDimBackdropActor({
      width: ARENA_WIDTH,
      height: ARENA_HEIGHT,
      color: COLOR_OVERLAY,
      z: 90,
      name: "overlay-backdrop",
      coordPlane: CoordPlane.Screen,
    });
    this.overlayBackdrop.graphics.isVisible = false;
    scene.add(this.overlayBackdrop);

    this.overlayTitle = createUiLabel({
      text: "SHOW'S OVER",
      pos: vec(ARENA_WIDTH / 2, 178),
      z: 91,
      size: 56,
      bold: true,
      color: COLOR_GAMEOVER_TITLE,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    this.overlayTitle.name = "gameover-title";
    this.overlayTitle.graphics.isVisible = false;
    scene.add(this.overlayTitle);

    this.newBestBadge = createUiLabel({
      text: "★ NEW BEST! ★",
      pos: vec(ARENA_WIDTH / 2, 224),
      z: 92,
      size: 18,
      bold: true,
      color: COLOR_SCORE,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    this.newBestBadge.name = "gameover-new-best";
    this.newBestBadge.graphics.isVisible = false;
    scene.add(this.newBestBadge);

    this.gameOverCard = new Actor({
      name: "gameover-card",
      pos: vec(ARENA_WIDTH / 2, 344),
      width: 560,
      height: 196,
      z: 91,
    });
    this.gameOverCard.graphics.use(
      new Rectangle({
        width: 560,
        height: 196,
        color: COLOR_GAMEOVER_CARD_BG,
        strokeColor: COLOR_BAR_BORDER,
        lineWidth: 2,
      }),
    );
    this.gameOverCard.graphics.isVisible = false;
    scene.add(this.gameOverCard);

    this.overlayHint = createUiLabel({
      text: "",
      pos: vec(ARENA_WIDTH / 2, 286),
      z: 92,
      size: 28,
      bold: true,
      color: COLOR_SCORE,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    this.overlayHint.name = "gameover-score";
    this.overlayHint.graphics.isVisible = false;
    scene.add(this.overlayHint);

    this.gameOverBestLabel = createUiLabel({
      text: "",
      pos: vec(ARENA_WIDTH / 2, 326),
      z: 92,
      size: 20,
      bold: true,
      color: COLOR_HINT,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    this.gameOverBestLabel.name = "gameover-best";
    this.gameOverBestLabel.graphics.isVisible = false;
    scene.add(this.gameOverBestLabel);

    this.gameOverWaveLabel = createUiLabel({
      text: "",
      pos: vec(ARENA_WIDTH / 2, 366),
      z: 92,
      size: 20,
      bold: true,
      color: COLOR_GAMEOVER_WAVE,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    this.gameOverWaveLabel.name = "gameover-wave";
    this.gameOverWaveLabel.graphics.isVisible = false;
    scene.add(this.gameOverWaveLabel);

    this.gameOverStatsLabel = createUiLabel({
      text: "",
      pos: vec(ARENA_WIDTH / 2, 404),
      z: 92,
      size: 19,
      bold: true,
      color: Color.White,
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
      coordPlane: CoordPlane.Screen,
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
      coordPlane: CoordPlane.Screen,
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
      cardActor.graphics.use(getPerkCardGraphic(170, "solo_normal"));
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
          callbacks.onHoverPerk?.(i, 0);
        },
        onClick: () => {
          callbacks.onSelectPerk?.(i, 0);
        },
      });

      this.perkCards.push({
        actor: cardActor,
        icon: cardIcon,
        title: cardTitle,
        subtitle: cardSub,
        pointerClick,
      });
      scene.add(cardActor);
    }

    // 2P Dual-Row Encore Perk Headers & P2 Perk Cards
    this.p1PerkHeader = createUiLabel({
      text: "PLAYER 1",
      pos: vec(ARENA_WIDTH / 2, 158),
      z: 92,
      size: 20,
      bold: true,
      color: COLOR_P1_TAG,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    this.p1PerkHeader.name = "perk-header-p1";
    this.p1PerkHeader.graphics.isVisible = false;
    scene.add(this.p1PerkHeader);

    this.p2PerkHeader = createUiLabel({
      text: "PLAYER 2",
      pos: vec(ARENA_WIDTH / 2, 394),
      z: 92,
      size: 20,
      bold: true,
      color: COLOR_P2_TAG,
      textAlign: TextAlign.Center,
      baseAlign: BaseAlign.Middle,
    });
    this.p2PerkHeader.name = "perk-header-p2";
    this.p2PerkHeader.graphics.isVisible = false;
    scene.add(this.p2PerkHeader);

    for (let i = 0; i < 3; i += 1) {
      const cardX = ARENA_WIDTH / 2 + (i - 1) * cardSpacing;
      const cardY = 474;
      const cardActor = new Actor({
        pos: vec(cardX, cardY),
        width: 322,
        height: 156,
        z: 92,
      });
      cardActor.graphics.use(getPerkCardGraphic(156, "p2_normal"));
      cardActor.graphics.isVisible = false;

      const cardIcon = new Actor({
        pos: vec(0, -40),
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
        pos: vec(0, 40),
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
          callbacks.onHoverPerk?.(i, 1);
        },
        onClick: () => {
          callbacks.onSelectPerk?.(i, 1);
        },
      });

      this.p2PerkCards.push({
        actor: cardActor,
        icon: cardIcon,
        title: cardTitle,
        subtitle: cardSub,
        pointerClick,
      });
      scene.add(cardActor);
    }

    // Co-op Join Lobby Cards (graphics created lazily while in lobby and detached on exit)
    this.lobbyP1Card = new Actor({
      name: "lobby-p1-card",
      pos: vec(LOBBY_P1_CARD_X, LOBBY_CARD_Y),
      width: LOBBY_CARD_WIDTH,
      height: LOBBY_CARD_HEIGHT,
      z: 92,
    });
    this.lobbyP1Card.graphics.isVisible = false;
    this.lobbyP1Click = bindPointerClick(this.lobbyP1Card, {
      isEnabled: () => this.lastOverlayMode === "lobby",
      onClick: () => {
        callbacks.onToggleLobbySlot?.(0);
      },
    });
    scene.add(this.lobbyP1Card);

    this.lobbyP2Card = new Actor({
      name: "lobby-p2-card",
      pos: vec(LOBBY_P2_CARD_X, LOBBY_CARD_Y),
      width: LOBBY_CARD_WIDTH,
      height: LOBBY_CARD_HEIGHT,
      z: 92,
    });
    this.lobbyP2Card.graphics.isVisible = false;
    this.lobbyP2Click = bindPointerClick(this.lobbyP2Card, {
      isEnabled: () => this.lastOverlayMode === "lobby",
      onClick: () => {
        callbacks.onToggleLobbySlot?.(1);
      },
    });
    scene.add(this.lobbyP2Card);

    // Minimal Xbox controller hint bar below the join cards (Menu to Start, A Join/Leave, B Back)
    this.lobbyHintActor = new Actor({
      name: "lobby-hint-bar",
      pos: vec(ARENA_WIDTH / 2, LOBBY_HINT_Y),
      width: LOBBY_HINT_WIDTH,
      height: LOBBY_HINT_HEIGHT,
      z: 92,
    });
    this.lobbyHintActor.graphics.isVisible = false;
    this.lobbyHintClick = bindPointerClick(this.lobbyHintActor, {
      isEnabled: () =>
        this.lastOverlayMode === "lobby" && (this.lobbyP1Joined || this.lobbyP2Joined),
      onClick: () => {
        callbacks.onStartFromLobby?.();
      },
    });
    scene.add(this.lobbyHintActor);

    // Pause Screen Mini-Tutorial shells (516x388 @2x cards built lazily on Pause & freed on resume)
    const pauseCardY = 304;
    this.pauseControlsCard = new Actor({
      name: "pause-controls-card",
      pos: vec(356, pauseCardY),
      width: PAUSE_GUIDE_CARD_WIDTH,
      height: PAUSE_GUIDE_CARD_HEIGHT,
      z: 91,
    });
    this.pauseControlsCard.graphics.isVisible = false;
    this.pauseGuideActors.push(this.pauseControlsCard);
    scene.add(this.pauseControlsCard);

    this.pauseTipsCard = new Actor({
      name: "pause-tips-card",
      pos: vec(924, pauseCardY),
      width: PAUSE_GUIDE_CARD_WIDTH,
      height: PAUSE_GUIDE_CARD_HEIGHT,
      z: 91,
    });
    this.pauseTipsCard.graphics.isVisible = false;
    this.pauseGuideActors.push(this.pauseTipsCard);
    scene.add(this.pauseTipsCard);

    // Put all HUD elements on Screen CoordPlane & strip PointerComponent from non-interactive widgets
    configureHudActorTree(this.p1TagLabel);
    configureHudActorTree(this.hpBgActor);
    configureHudActorTree(this.hpFillActor);
    configureHudActorTree(this.p1AmpBar.glowActor);
    configureHudActorTree(this.p1AmpBar.bgActor);
    configureHudActorTree(this.p1AmpBar.fillActor);
    for (const actor of this.ownedPerkIcons) configureHudActorTree(actor);
    for (const actor of this.grenadeSlots) configureHudActorTree(actor);
    configureHudActorTree(this.weaponIconActor);
    configureHudActorTree(this.magazineActor);
    configureHudActorTree(this.ammoCountLabel);
    configureHudActorTree(this.ammoStatusLabel);
    configureHudActorTree(this.p2TagLabel);
    configureHudActorTree(this.p2HpBgActor);
    configureHudActorTree(this.p2HpFillActor);
    configureHudActorTree(this.p2AmpBar.glowActor);
    configureHudActorTree(this.p2AmpBar.bgActor);
    configureHudActorTree(this.p2AmpBar.fillActor);
    for (const actor of this.p2OwnedPerkIcons) configureHudActorTree(actor);
    for (const actor of this.p2GrenadeSlots) configureHudActorTree(actor);
    configureHudActorTree(this.p2WeaponIconActor);
    configureHudActorTree(this.p2MagazineActor);
    configureHudActorTree(this.p2AmmoCountLabel);
    configureHudActorTree(this.p2AmmoStatusLabel);
    configureHudActorTree(this.waveLabel);
    configureHudActorTree(this.scoreLabel);
    configureHudActorTree(intensityBg);
    configureHudActorTree(this.intensityFillActor);
    configureHudActorTree(this.statusBadge);
    configureHudActorTree(this.mutatorBadge);
    configureHudActorTree(this.comboBadgeActor);
    configureHudActorTree(this.bossBarBg);
    configureHudActorTree(this.bossBarFillActor);
    configureHudActorTree(this.bossLabel);
    configureHudActorTree(this.overlayTitle);
    configureHudActorTree(this.newBestBadge);
    configureHudActorTree(this.gameOverCard);
    configureHudActorTree(this.overlayHint);
    configureHudActorTree(this.gameOverBestLabel);
    configureHudActorTree(this.gameOverWaveLabel);
    configureHudActorTree(this.gameOverStatsLabel);
    configureHudActorTree(this.p1PerkHeader);
    configureHudActorTree(this.p2PerkHeader);
    for (const card of this.perkCards) configureHudActorTree(card.actor, true);
    for (const card of this.p2PerkCards) configureHudActorTree(card.actor, true);
    configureHudActorTree(this.lobbyP1Card, true);
    configureHudActorTree(this.lobbyP2Card, true);
    configureHudActorTree(this.lobbyHintActor, true);
    for (const actor of this.pauseGuideActors) configureHudActorTree(actor);
  }

  private createAmpBar(
    scene: Scene,
    namePrefix: string,
    leftX: number,
    initialVisible: boolean,
  ): AmpBarHandle {
    const centerX = leftX + AMP_BAR_WIDTH / 2;
    const glowActor = new Actor({
      name: `${namePrefix}-glow`,
      pos: vec(centerX, AMP_BAR_Y),
      width: AMP_BAR_WIDTH + 10,
      height: AMP_BAR_HEIGHT + 8,
      z: 49,
    });
    glowActor.graphics.use(
      new Rectangle({
        width: AMP_BAR_WIDTH + 10,
        height: AMP_BAR_HEIGHT + 8,
        color: COLOR_AMP_GLOW,
      }),
    );
    glowActor.graphics.isVisible = false;
    scene.add(glowActor);

    const bgNormal = new Rectangle({
      width: AMP_BAR_WIDTH,
      height: AMP_BAR_HEIGHT,
      color: COLOR_INTENSITY_BG,
      strokeColor: COLOR_BAR_BORDER,
      lineWidth: 1,
    });
    const bgReady = new Rectangle({
      width: AMP_BAR_WIDTH,
      height: AMP_BAR_HEIGHT,
      color: COLOR_INTENSITY_BG,
      strokeColor: COLOR_AMP_READY_BORDER,
      lineWidth: 2,
    });
    const bgActor = new Actor({
      name: `${namePrefix}-bg`,
      pos: vec(centerX, AMP_BAR_Y),
      width: AMP_BAR_WIDTH,
      height: AMP_BAR_HEIGHT,
      z: 50,
    });
    bgActor.graphics.add("normal", bgNormal);
    bgActor.graphics.add("ready", bgReady);
    bgActor.graphics.use("normal");
    bgActor.graphics.isVisible = initialVisible;
    scene.add(bgActor);

    const fillCharging = new Rectangle({
      width: AMP_BAR_WIDTH,
      height: AMP_BAR_HEIGHT - 2,
      color: COLOR_AMP_CHARGING,
    });
    const fillReady = new Rectangle({
      width: AMP_BAR_WIDTH,
      height: AMP_BAR_HEIGHT - 2,
      color: COLOR_AMP_READY_FILL,
    });
    const fillActor = new Actor({
      name: `${namePrefix}-fill`,
      pos: vec(leftX, AMP_BAR_Y),
      anchor: vec(0, 0.5),
      z: 51,
    });
    fillActor.graphics.add("charging", fillCharging);
    fillActor.graphics.add("ready", fillReady);
    fillActor.graphics.use("charging");
    fillActor.graphics.isVisible = false;
    scene.add(fillActor);

    return {
      glowActor,
      bgActor,
      fillActor,
      lastWidthPx: -1,
      lastReady: false,
      lastPulseStep: -1,
      pulsePhase: 0,
    };
  }

  private resetAmpBar(bar: AmpBarHandle): void {
    bar.lastWidthPx = -1;
    bar.lastReady = false;
    bar.lastPulseStep = -1;
    bar.pulsePhase = 0;
    bar.glowActor.graphics.isVisible = false;
    bar.glowActor.scale.setTo(1, 1);
    bar.bgActor.scale.setTo(1, 1);
    bar.fillActor.scale.setTo(1, 1);
    bar.fillActor.graphics.isVisible = false;
    bar.bgActor.graphics.use("normal");
    bar.fillActor.graphics.use("charging");
  }

  private syncAmpBar(
    bar: AmpBarHandle,
    charge: number,
    ready: boolean,
    isSimulationHalted: boolean,
    dtSec: number,
  ): void {
    const clampedCharge = Math.max(0, Math.min(1, charge));
    const widthPx = Math.round(AMP_BAR_WIDTH * clampedCharge);
    const scaleX = widthPx / AMP_BAR_WIDTH;

    if (ready) {
      if (!bar.lastReady) {
        bar.lastReady = true;
        bar.pulsePhase = 0;
        bar.glowActor.graphics.isVisible = true;
        bar.bgActor.graphics.use("ready");
        bar.fillActor.graphics.use("ready");
        bar.lastPulseStep = -1;
      } else if (!isSimulationHalted && dtSec > 0) {
        bar.pulsePhase = (bar.pulsePhase + dtSec * AMP_PULSE_HZ) % 1;
      }
      const pulse = 0.5 + 0.5 * Math.cos(bar.pulsePhase * Math.PI * 2);
      const pulseStep = Math.round(pulse * AMP_PULSE_STEPS);
      if (pulseStep !== bar.lastPulseStep || widthPx !== bar.lastWidthPx) {
        bar.lastPulseStep = pulseStep;
        bar.lastWidthPx = widthPx;
        const norm = pulseStep / AMP_PULSE_STEPS;
        bar.glowActor.graphics.opacity = 0.22 + norm * 0.78;
        bar.glowActor.scale.setTo(1 + norm * 0.05, 1 + norm * 0.45);
        const barScaleY = 1 + norm * 0.3;
        bar.bgActor.scale.setTo(1, barScaleY);
        bar.fillActor.graphics.isVisible = widthPx > 0;
        if (widthPx > 0) {
          bar.fillActor.scale.setTo(scaleX, barScaleY);
        }
      }
    } else {
      if (bar.lastReady || bar.lastPulseStep !== -1) {
        bar.lastReady = false;
        bar.lastPulseStep = -1;
        bar.pulsePhase = 0;
        bar.glowActor.graphics.isVisible = false;
        bar.glowActor.scale.setTo(1, 1);
        bar.bgActor.scale.setTo(1, 1);
        bar.bgActor.graphics.use("normal");
        bar.fillActor.graphics.use("charging");
        bar.lastWidthPx = -1;
      }
      if (widthPx !== bar.lastWidthPx) {
        bar.lastWidthPx = widthPx;
        bar.fillActor.graphics.isVisible = widthPx > 0;
        if (widthPx > 0) {
          bar.fillActor.scale.setTo(scaleX, 1);
        }
      }
    }
  }

  private ensureLobbyGraphics(): void {
    if (!this.lobbyP1Graphic) {
      this.lobbyP1Graphic = createCrispCanvas({
        width: LOBBY_CARD_WIDTH,
        height: LOBBY_CARD_HEIGHT,
        cache: true,
        draw: (ctx: CanvasRenderingContext2D) => {
          drawLobbyPlayerCard(ctx, 0, this.lobbyP1Joined, this.lobbyP1Binding);
        },
      });
      this.lobbyP1Card.graphics.use(this.lobbyP1Graphic);
    }
    if (!this.lobbyP2Graphic) {
      this.lobbyP2Graphic = createCrispCanvas({
        width: LOBBY_CARD_WIDTH,
        height: LOBBY_CARD_HEIGHT,
        cache: true,
        draw: (ctx: CanvasRenderingContext2D) => {
          drawLobbyPlayerCard(ctx, 1, this.lobbyP2Joined, this.lobbyP2Binding);
        },
      });
      this.lobbyP2Card.graphics.use(this.lobbyP2Graphic);
    }
    if (!this.lobbyHintGraphic) {
      this.lobbyHintGraphic = createCrispCanvas({
        width: LOBBY_HINT_WIDTH,
        height: LOBBY_HINT_HEIGHT,
        cache: true,
        draw: (ctx: CanvasRenderingContext2D) => {
          const hasJoined = this.lobbyP1Joined || this.lobbyP2Joined;
          const tokens: readonly InlineHintToken[] = hasJoined
            ? [
                { glyph: "MENU" },
                " Start      ",
                { glyph: "A" },
                " Join / Leave      ",
                { glyph: "B" },
                " Back",
              ]
            : [{ glyph: "A" }, " Join      ", { glyph: "B" }, " Back"];
          drawInlineHintLine(ctx, tokens, LOBBY_HINT_WIDTH / 2, LOBBY_HINT_HEIGHT / 2, {
            fontSize: 19,
            bold: true,
            color: "#cbd5e1",
            align: "center",
            glyphHeight: 26,
          });
        },
      });
      this.lobbyHintActor.graphics.use(this.lobbyHintGraphic);
    }
  }

  private releaseLobbyGraphics(): void {
    if (!this.lobbyP1Graphic && !this.lobbyP2Graphic && !this.lobbyHintGraphic) {
      return;
    }
    this.lobbyP1Card.graphics.isVisible = false;
    this.lobbyP2Card.graphics.isVisible = false;
    this.lobbyHintActor.graphics.isVisible = false;
    this.lobbyP1Card.graphics.remove("default");
    this.lobbyP2Card.graphics.remove("default");
    this.lobbyHintActor.graphics.remove("default");
    this.lobbyP1Graphic = null;
    this.lobbyP2Graphic = null;
    this.lobbyHintGraphic = null;
  }

  private attachPauseGuideCards(): void {
    if (this.pauseCardsAttached) {
      return;
    }
    this.pauseCardsAttached = true;
    this.pauseControlsCard.graphics.use(getPauseControlsCardGraphic());
    this.pauseTipsCard.graphics.use(getPauseTipsCardGraphic());
  }

  private releasePauseGuideCards(): void {
    if (!this.pauseCardsAttached) {
      return;
    }
    this.pauseCardsAttached = false;
    this.pauseControlsCard.graphics.isVisible = false;
    this.pauseTipsCard.graphics.isVisible = false;
    this.pauseControlsCard.graphics.remove("default");
    this.pauseTipsCard.graphics.remove("default");
    cachedPauseControlsCardGraphic = null;
    cachedPauseTipsCardGraphic = null;
  }

  dispose(): void {
    this.releaseLobbyGraphics();
    this.releasePauseGuideCards();
    this.primaryButton.dispose();
    this.launcherButton.dispose();
    this.lobbyP1Click.dispose();
    this.lobbyP2Click.dispose();
    this.lobbyHintClick.dispose();
    for (const card of this.perkCards) {
      card.pointerClick.dispose();
    }
    for (const card of this.p2PerkCards) {
      card.pointerClick.dispose();
    }
  }

  reset(): void {
    this.lastCoopLayout = false;
    this.lastP1Downed = false;
    this.lastP2Downed = false;
    this.lastHpWidth = -1;
    this.lastHpColor = null;
    resetLoadoutCacheState(this.p1LoadoutCache);

    this.lastP2HpWidth = -1;
    this.lastP2HpColor = null;
    resetLoadoutCacheState(this.p2LoadoutCache);

    this.lastWave = -1;
    this.lastScore = -1;
    this.lastComboVisible = false;
    this.lastCombo = -1;
    this.lastComboMult = -1;
    this.lastComboOverdrive = false;
    this.lastComboRankText = "";
    this.lastComboColor = null;
    this.lastComboBgColor = null;
    this.lastComboBorderWidth = -1;
    this.lastComboTimerWidth = -1;
    this.lastComboScale = -1;
    this.lastComboY = COMBO_BADGE_Y;
    this.lastIntensityWidth = -1;
    this.lastIntensityColor = null;
    this.lastStatusBadge = "__reset__";
    this.lastMutatorId = null;
    this.lastMutatorY = 58;
    this.lastBossVisible = false;
    this.lastBossWidth = -1;
    this.lastBossName = "";
    this.lastBossEnraged = false;
    this.lastOverlayMode = "none";
    this.lastGameOverScore = -1;
    this.lastGameOverWave = -1;
    this.lastGameOverKills = -1;
    this.lastGameOverBestCombo = -1;
    this.lastGameOverReloads = -1;
    this.lastGameOverIsNewBest = false;
    this.lastPerkIndex = -1;
    this.lastPerkPlayerCount = -1;
    this.lastPerkP2Index = -1;
    this.lastPerkLocked0 = false;
    this.lastPerkLocked1 = false;
    this.lastPerkChoiceCount = -1;
    this.lastPerkId0 = null;
    this.lastPerkId1 = null;
    this.lastPerkId2 = null;
    this.lastP2PerkChoiceCount = -1;
    this.lastP2PerkId0 = null;
    this.lastP2PerkId1 = null;
    this.lastP2PerkId2 = null;
    this.lastLobbyJoinedCount = -1;
    this.lastLobbyP1Kind = null;
    this.lastLobbyP1Index = -1;
    this.lastLobbyP2Kind = null;
    this.lastLobbyP2Index = -1;
    this.lastOverlayButtonIndex = -1;

    this.applyCoopLayout(false);
    this.p1TagLabel.text = "P1";
    this.p1TagLabel.color = COLOR_P1_TAG;
    this.p2TagLabel.text = "P2 ";
    this.p2TagLabel.color = COLOR_P2_TAG;

    this.comboBadgeActor.pos.setTo(COMBO_BADGE_X, COMBO_BADGE_Y);
    this.comboBadgeActor.graphics.isVisible = false;
    this.comboMultLabel.graphics.isVisible = false;
    this.comboRankLabel.graphics.isVisible = false;
    this.comboStreakLabel.graphics.isVisible = false;
    this.comboTimerBgActor.graphics.isVisible = false;
    this.comboTimerFillActor.graphics.isVisible = false;
    this.comboBadgeActor.scale.setTo(1, 1);

    this.resetAmpBar(this.p1AmpBar);
    this.resetAmpBar(this.p2AmpBar);

    this.bossBarBg.graphics.isVisible = false;
    this.bossBarFillActor.graphics.isVisible = false;
    this.bossLabel.graphics.isVisible = false;
    this.mutatorBadge.pos.setTo(ARENA_WIDTH / 2, 58);
    this.mutatorBadge.graphics.isVisible = false;

    this.overlayBackdrop.graphics.isVisible = false;
    this.overlayTitle.graphics.isVisible = false;
    this.newBestBadge.graphics.isVisible = false;
    this.gameOverCard.graphics.isVisible = false;
    this.overlayHint.graphics.isVisible = false;
    this.gameOverBestLabel.graphics.isVisible = false;
    this.gameOverWaveLabel.graphics.isVisible = false;
    this.gameOverStatsLabel.graphics.isVisible = false;
    this.primaryButton.setVisible(false);
    this.launcherButton.setVisible(false);
    this.releaseLobbyGraphics();
    this.releasePauseGuideCards();
    this.lobbyP1Card.graphics.isVisible = false;
    this.lobbyP2Card.graphics.isVisible = false;
    this.lobbyHintActor.graphics.isVisible = false;
    this.lobbyP1Click.resetPointer();
    this.lobbyP2Click.resetPointer();
    this.lobbyHintClick.resetPointer();
    this.p1PerkHeader.graphics.isVisible = false;
    this.p2PerkHeader.graphics.isVisible = false;
    for (const guideActor of this.pauseGuideActors) {
      guideActor.graphics.isVisible = false;
    }
    for (const iconActor of this.ownedPerkIcons) {
      iconActor.graphics.isVisible = false;
    }
    for (const iconActor of this.p2OwnedPerkIcons) {
      iconActor.graphics.isVisible = false;
    }
    for (const card of this.perkCards) {
      card.actor.graphics.isVisible = false;
      card.icon.graphics.isVisible = false;
      card.title.graphics.isVisible = false;
      card.subtitle.graphics.isVisible = false;
      card.pointerClick.resetPointer();
    }
    for (const card of this.p2PerkCards) {
      card.actor.graphics.isVisible = false;
      card.icon.graphics.isVisible = false;
      card.title.graphics.isVisible = false;
      card.subtitle.graphics.isVisible = false;
      card.pointerClick.resetPointer();
    }
  }

  private applyCoopLayout(isCoop: boolean): void {
    this.p1TagLabel.graphics.isVisible = isCoop;
    const p1LeftX = isCoop ? P1_HP_BAR_LEFT_COOP_X : P1_HP_BAR_LEFT_1P_X;
    this.hpBgActor.pos.x = p1LeftX + HP_BAR_WIDTH / 2;
    this.hpFillActor.pos.x = p1LeftX;
    this.p1AmpBar.glowActor.pos.x = p1LeftX + AMP_BAR_WIDTH / 2;
    this.p1AmpBar.bgActor.pos.x = p1LeftX + AMP_BAR_WIDTH / 2;
    this.p1AmpBar.fillActor.pos.x = p1LeftX;
    const p1PerkStartX =
      (isCoop ? P1_HP_BAR_LEFT_COOP_X : P1_LOADOUT_LEFT_X) + OWNED_PERK_ICON_SIZE / 2;
    for (let i = 0; i < this.ownedPerkIcons.length; i += 1) {
      const iconActor = this.ownedPerkIcons[i];
      if (!iconActor) continue;
      const col = i % OWNED_PERK_ICONS_PER_ROW;
      iconActor.pos.x = p1PerkStartX + col * OWNED_PERK_ICON_STEP;
    }

    // P2 HUD group visibility
    this.p2TagLabel.graphics.isVisible = isCoop;
    this.p2HpBgActor.graphics.isVisible = isCoop;
    this.p2HpFillActor.graphics.isVisible = false;
    this.p2AmpBar.bgActor.graphics.isVisible = isCoop;
    this.p2AmpBar.fillActor.graphics.isVisible = false;
    this.p2WeaponIconActor.graphics.isVisible = isCoop;
    this.p2MagazineActor.graphics.isVisible = isCoop;
    this.p2AmmoCountLabel.graphics.isVisible = isCoop;
    this.p2AmmoStatusLabel.graphics.isVisible = isCoop;
    this.lastP2HpWidth = -1;
    this.p2AmpBar.lastWidthPx = -1;
    if (!isCoop) {
      this.resetAmpBar(this.p2AmpBar);
      for (const slot of this.p2GrenadeSlots) {
        slot.graphics.isVisible = false;
      }
      for (const iconActor of this.p2OwnedPerkIcons) {
        iconActor.graphics.isVisible = false;
      }
      this.p2LoadoutCache.lastGrenades = -1;
      this.p2LoadoutCache.lastOwnedPerksVersion = -1;
    }
  }

  sync(
    hp: number,
    maxHp: number,
    weapon: WeaponComponent,
    state: MatchState,
    dtSec = 0,
    coop?: HudCoopSyncData,
  ): void {
    const isCoopLayout = state.playerCount === 2 && !state.isLobby && coop?.p2 != null;
    if (isCoopLayout !== this.lastCoopLayout) {
      this.lastCoopLayout = isCoopLayout;
      this.applyCoopLayout(isCoopLayout);
    }

    const p1Downed = coop?.p1Downed === true;
    if (isCoopLayout && p1Downed !== this.lastP1Downed) {
      this.lastP1Downed = p1Downed;
      this.p1TagLabel.text = p1Downed ? "DOWN" : "P1";
      this.p1TagLabel.color = p1Downed ? COLOR_HP_LOW : COLOR_P1_TAG;
    }

    const safeMaxHp = Math.max(1, maxHp);
    const ratio = Math.max(0, Math.min(1, hp / safeMaxHp));
    const hpWidth = Math.round(HP_BAR_WIDTH * ratio);
    const hpColor = ratio > 0.5 ? COLOR_HP_HIGH : ratio > 0.25 ? COLOR_HP_MID : COLOR_HP_LOW;

    if (hpWidth !== this.lastHpWidth) {
      this.lastHpWidth = hpWidth;
      this.hpFillActor.graphics.isVisible = hpWidth > 0;
      if (hpWidth > 0) {
        this.hpFillActor.scale.setTo(hpWidth / HP_BAR_WIDTH, 1);
      }
    }
    if (hpColor !== this.lastHpColor) {
      this.lastHpColor = hpColor;
      this.hpFill.color = hpColor;
    }

    this.syncPlayerLoadout(
      weapon,
      state.perksVersion,
      state.ownedPerks,
      this.p1LoadoutGroup,
      this.p1LoadoutCache,
    );

    // P2 Grouped HUD sync (only when in 2P mode)
    const p2Data = coop?.p2;
    if (isCoopLayout && p2Data) {
      this.syncP2Hud(p2Data, state, dtSec);
    }

    if (state.wave !== this.lastWave) {
      this.lastWave = state.wave;
      this.waveLabel.text = state.wave > 0 ? `WAVE ${String(state.wave)}` : "GET READY";
    }

    if (state.score !== this.lastScore) {
      this.lastScore = state.score;
      this.scoreLabel.text = `SCORE ${String(state.score)} `;
    }

    // Prominent Arcade Multiplier & Combo Decay Badge sync (centered beneath Overdrive bar)
    const showCombo = state.combo >= 2 || state.comboMultiplier >= 2;
    if (showCombo !== this.lastComboVisible) {
      this.lastComboVisible = showCombo;
      this.comboBadgeActor.graphics.isVisible = showCombo;
      this.comboMultLabel.graphics.isVisible = showCombo;
      this.comboRankLabel.graphics.isVisible = showCombo;
      this.comboStreakLabel.graphics.isVisible = showCombo;
      this.comboTimerBgActor.graphics.isVisible = showCombo;
      this.comboTimerFillActor.graphics.isVisible = showCombo;
      if (showCombo) {
        this.lastComboTimerWidth = -1;
      }
    }

    const comboY = state.isOverdrive ? COMBO_BADGE_OVERDRIVE_Y : COMBO_BADGE_Y;
    if (showCombo) {
      if (comboY !== this.lastComboY) {
        this.lastComboY = comboY;
        this.comboBadgeActor.pos.y = comboY;
      }
      const mult = state.comboMultiplier;
      const tierInfo = getComboTierInfo(mult);
      const tierColor = getComboTierColor(mult);
      const bgColor = mult >= 6 ? COLOR_COMBO_BG_HOT : COLOR_COMBO_BG;
      const borderWidth = mult >= 6 ? 3.5 : mult >= 4 ? 3 : 2.5;
      const rankText = state.combo < 2 && state.isOverdrive ? "OVERDRIVE" : tierInfo.rank;
      const timerRatio =
        state.comboTimerSec > 0
          ? Math.max(0, Math.min(1, state.comboTimerSec / COMBO_DECAY_SEC))
          : state.isOverdrive
            ? 1
            : 0;
      const timerWidth = Math.round(COMBO_TIMER_BAR_WIDTH * timerRatio);

      if (mult !== this.lastComboMult) {
        this.lastComboMult = mult;
        this.comboMultLabel.text = `${String(mult)}x`;
      }
      if (rankText !== this.lastComboRankText || state.isOverdrive !== this.lastComboOverdrive) {
        this.lastComboRankText = rankText;
        this.lastComboOverdrive = state.isOverdrive;
        this.comboRankLabel.text = rankText;
      }
      if (state.combo !== this.lastCombo) {
        this.lastCombo = state.combo;
        this.comboStreakLabel.text = state.combo >= 2 ? `${String(state.combo)} HITS` : "2x BOOST";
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
        this.comboTimerFillActor.graphics.isVisible = timerWidth > 0;
        if (timerWidth > 0) {
          this.comboTimerFillActor.scale.setTo(timerWidth / COMBO_TIMER_BAR_WIDTH, 1);
        }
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

    const intensityWidth = Math.round(
      INTENSITY_BAR_WIDTH * Math.max(0, Math.min(1, state.intensity)),
    );
    const intensityColor = state.isOverdrive
      ? COLOR_INTENSITY_OVERDRIVE
      : state.intensity >= 0.65
        ? COLOR_INTENSITY_HIGH
        : state.intensity >= 0.28
          ? COLOR_INTENSITY_MID
          : COLOR_INTENSITY_LOW;
    if (intensityWidth !== this.lastIntensityWidth) {
      this.lastIntensityWidth = intensityWidth;
      this.intensityFillActor.graphics.isVisible = intensityWidth > 0;
      if (intensityWidth > 0) {
        this.intensityFillActor.scale.setTo(intensityWidth / INTENSITY_BAR_WIDTH, 1);
      }
    }
    if (intensityColor !== this.lastIntensityColor) {
      this.lastIntensityColor = intensityColor;
      this.intensityFill.color = intensityColor;
    }

    this.syncAmpBar(
      this.p1AmpBar,
      state.getOverdriveCharge(0),
      state.isAmpBlastReadyFor(0),
      state.isSimulationHalted,
      dtSec,
    );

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
    if (activeMutator) {
      const mutatorY = showCombo
        ? comboY + COMBO_BADGE_HEIGHT / 2 + 14
        : state.isOverdrive
          ? 74
          : 58;
      if (mutatorY !== this.lastMutatorY) {
        this.lastMutatorY = mutatorY;
        this.mutatorBadge.pos.y = mutatorY;
      }
    }

    // Boss HP Bar sync
    const showBoss = state.bossMaxHp > 0 && state.bossHp > 0;
    if (showBoss !== this.lastBossVisible) {
      this.lastBossVisible = showBoss;
      this.bossBarBg.graphics.isVisible = showBoss;
      this.bossBarFillActor.graphics.isVisible = showBoss;
      this.bossLabel.graphics.isVisible = showBoss;
      if (showBoss) {
        this.lastBossWidth = -1;
      }
    }
    if (showBoss) {
      const bossMaxFillWidth = BOSS_BAR_WIDTH - 4;
      const bossWidth = Math.round(
        bossMaxFillWidth * Math.max(0, Math.min(1, state.bossHp / state.bossMaxHp)),
      );
      if (bossWidth !== this.lastBossWidth) {
        this.lastBossWidth = bossWidth;
        this.bossBarFillActor.graphics.isVisible = bossWidth > 0;
        if (bossWidth > 0) {
          this.bossBarFillActor.scale.setTo(bossWidth / bossMaxFillWidth, 1);
        }
      }
      if (state.bossName !== this.lastBossName || state.bossEnraged !== this.lastBossEnraged) {
        this.lastBossName = state.bossName;
        this.lastBossEnraged = state.bossEnraged;
        this.bossLabel.text = state.bossEnraged ? `${state.bossName} • OVERLOAD` : state.bossName;
      }
    }

    // Overlays: Lobby > Game Over > Paused > Encore Perk Picker > None
    const overlayMode: OverlayMode = state.isLobby
      ? "lobby"
      : state.isGameOver
        ? "gameover"
        : state.isPaused
          ? "paused"
          : state.isChoosingPerk
            ? "perk"
            : "none";

    const p1Choice0 = state.perkChoices[0]?.id ?? null;
    const p1Choice1 = state.perkChoices[1]?.id ?? null;
    const p1Choice2 = state.perkChoices[2]?.id ?? null;
    const p2Choice0 = state.p2PerkChoices[0]?.id ?? null;
    const p2Choice1 = state.p2PerkChoices[1]?.id ?? null;
    const p2Choice2 = state.p2PerkChoices[2]?.id ?? null;
    const perkChanged =
      overlayMode === "perk" &&
      (state.selectedPerkIndex !== this.lastPerkIndex ||
        state.playerCount !== this.lastPerkPlayerCount ||
        state.p2SelectedPerkIndex !== this.lastPerkP2Index ||
        state.perkLockedByPlayer[0] !== this.lastPerkLocked0 ||
        state.perkLockedByPlayer[1] !== this.lastPerkLocked1 ||
        state.perkChoices.length !== this.lastPerkChoiceCount ||
        p1Choice0 !== this.lastPerkId0 ||
        p1Choice1 !== this.lastPerkId1 ||
        p1Choice2 !== this.lastPerkId2 ||
        state.p2PerkChoices.length !== this.lastP2PerkChoiceCount ||
        p2Choice0 !== this.lastP2PerkId0 ||
        p2Choice1 !== this.lastP2PerkId1 ||
        p2Choice2 !== this.lastP2PerkId2);

    const b0 = state.playerBindings[0];
    const b1 = state.playerBindings[1];
    const b0Kind = b0?.kind ?? null;
    const b0Index = b0?.kind === "gamepad" ? b0.index : -1;
    const b1Kind = b1?.kind ?? null;
    const b1Index = b1?.kind === "gamepad" ? b1.index : -1;
    const lobbyChanged =
      overlayMode === "lobby" &&
      (state.joinedPlayerCount !== this.lastLobbyJoinedCount ||
        b0Kind !== this.lastLobbyP1Kind ||
        b0Index !== this.lastLobbyP1Index ||
        b1Kind !== this.lastLobbyP2Kind ||
        b1Index !== this.lastLobbyP2Index);

    const gameOverChanged =
      overlayMode === "gameover" &&
      (state.score !== this.lastGameOverScore ||
        state.wave !== this.lastGameOverWave ||
        state.totalKills !== this.lastGameOverKills ||
        state.bestCombo !== this.lastGameOverBestCombo ||
        state.perfectReloads !== this.lastGameOverReloads ||
        state.isNewBestScore !== this.lastGameOverIsNewBest);

    if (
      overlayMode !== this.lastOverlayMode ||
      lobbyChanged ||
      gameOverChanged ||
      ((overlayMode === "paused" || overlayMode === "gameover") &&
        state.selectedOverlayButtonIndex !== this.lastOverlayButtonIndex) ||
      perkChanged
    ) {
      this.lastOverlayMode = overlayMode;
      const showOverlay = overlayMode !== "none";
      const showStdButtons = overlayMode === "paused" || overlayMode === "gameover";
      const showPerkCards = overlayMode === "perk";
      const showPauseGuide = overlayMode === "paused";
      const showGameOver = overlayMode === "gameover";
      const showLobby = overlayMode === "lobby";

      this.overlayBackdrop.graphics.isVisible = showOverlay;
      this.overlayTitle.graphics.isVisible = showGameOver;
      this.gameOverCard.graphics.isVisible = showGameOver;
      this.overlayHint.graphics.isVisible = showGameOver;
      this.gameOverBestLabel.graphics.isVisible = showGameOver;
      this.gameOverWaveLabel.graphics.isVisible = showGameOver;
      this.gameOverStatsLabel.graphics.isVisible = showGameOver;
      this.newBestBadge.graphics.isVisible = showGameOver && state.isNewBestScore;
      this.primaryButton.setVisible(showStdButtons);
      this.launcherButton.setVisible(showStdButtons);
      if (showLobby) {
        this.ensureLobbyGraphics();
      } else {
        this.releaseLobbyGraphics();
        this.lobbyP1Click.resetPointer();
        this.lobbyP2Click.resetPointer();
        this.lobbyHintClick.resetPointer();
      }
      this.lobbyP1Card.graphics.isVisible = showLobby;
      this.lobbyP2Card.graphics.isVisible = showLobby;
      this.lobbyHintActor.graphics.isVisible = showLobby;

      if (showPauseGuide) {
        this.attachPauseGuideCards();
      } else {
        this.releasePauseGuideCards();
      }
      for (const guideActor of this.pauseGuideActors) {
        guideActor.graphics.isVisible = showPauseGuide;
      }

      if (showStdButtons) {
        this.lastOverlayButtonIndex = state.selectedOverlayButtonIndex;
        this.primaryButton.setFocused(state.selectedOverlayButtonIndex === 0);
        this.launcherButton.setFocused(state.selectedOverlayButtonIndex === 1);
      }

      if (overlayMode === "lobby") {
        this.lastLobbyJoinedCount = state.joinedPlayerCount;
        this.lastLobbyP1Kind = b0Kind;
        this.lastLobbyP1Index = b0Index;
        this.lastLobbyP2Kind = b1Kind;
        this.lastLobbyP2Index = b1Index;
        this.lobbyP1Joined = b0 !== null;
        this.lobbyP1Binding = b0;
        this.lobbyP2Joined = b1 !== null;
        this.lobbyP2Binding = b1;
        this.lobbyP1Graphic?.flagDirty();
        this.lobbyP2Graphic?.flagDirty();
        this.lobbyHintGraphic?.flagDirty();
      } else if (overlayMode === "gameover") {
        this.lastGameOverScore = state.score;
        this.lastGameOverWave = state.wave;
        this.lastGameOverKills = state.totalKills;
        this.lastGameOverBestCombo = state.bestCombo;
        this.lastGameOverReloads = state.perfectReloads;
        this.lastGameOverIsNewBest = state.isNewBestScore;
        this.primaryButton.actor.pos = vec(ARENA_WIDTH / 2 - 140, 520);
        this.launcherButton.actor.pos = vec(ARENA_WIDTH / 2 + 140, 520);
        this.overlayTitle.text = "SHOW'S OVER";
        this.overlayHint.text = `FINAL SCORE: ${String(state.score)}`;
        this.gameOverBestLabel.text = `BEST SCORE: ${String(state.bestScore)}`;
        this.gameOverWaveLabel.text = `WAVE ${String(Math.max(1, state.wave))}  •  BEST STREAK: ${String(state.bestCombo)}`;
        this.gameOverStatsLabel.text = `KILLS: ${String(state.totalKills)}  •  PERFECT RELOADS: ${String(state.perfectReloads)}`;
        this.primaryButton.label.text = "Retry";
      } else if (overlayMode === "paused") {
        this.primaryButton.actor.pos = vec(ARENA_WIDTH / 2 - 140, 582);
        this.launcherButton.actor.pos = vec(ARENA_WIDTH / 2 + 140, 582);
        this.primaryButton.label.text = "Resume";
      } else if (overlayMode === "perk") {
        this.lastPerkIndex = state.selectedPerkIndex;
        this.lastPerkPlayerCount = state.playerCount;
        this.lastPerkP2Index = state.p2SelectedPerkIndex;
        this.lastPerkLocked0 = state.perkLockedByPlayer[0];
        this.lastPerkLocked1 = state.perkLockedByPlayer[1];
        this.lastPerkChoiceCount = state.perkChoices.length;
        this.lastPerkId0 = p1Choice0;
        this.lastPerkId1 = p1Choice1;
        this.lastPerkId2 = p1Choice2;
        this.lastP2PerkChoiceCount = state.p2PerkChoices.length;
        this.lastP2PerkId0 = p2Choice0;
        this.lastP2PerkId1 = p2Choice1;
        this.lastP2PerkId2 = p2Choice2;
      }

      this.syncPerkPicker(showPerkCards, state);
    }
  }

  private syncPlayerLoadout(
    weapon: WeaponComponent,
    perksVersion: number,
    ownedPerks: ReadonlySet<EncorePerkId>,
    group: LoadoutHudGroup,
    cache: LoadoutCacheState,
  ): void {
    if (weapon.grenades !== cache.lastGrenades || weapon.maxGrenades !== cache.lastMaxGrenades) {
      cache.lastGrenades = weapon.grenades;
      cache.lastMaxGrenades = weapon.maxGrenades;
      for (let i = 0; i < group.grenadeSlots.length; i += 1) {
        const slot = group.grenadeSlots[i];
        if (!slot) continue;
        const visible = i < weapon.maxGrenades;
        slot.graphics.isVisible = visible;
        if (visible) {
          setActorGraphicIfChanged(slot, getGrenadeHudIconGraphic(i < weapon.grenades));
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

    const weaponOrVisualChanged =
      weapon.weaponId !== cache.lastWeaponId || visualState !== cache.lastVisualState;
    const ammoChanged =
      weapon.currentAmmo !== cache.lastAmmo || weapon.maxAmmo !== cache.lastMaxAmmo;

    if (weaponOrVisualChanged) {
      setActorGraphicIfChanged(
        group.weaponIconActor,
        getWeaponIconGraphic(weapon.weaponId, visualState),
      );
    }

    if (weaponOrVisualChanged || ammoChanged) {
      group.magazineGraphic.update(
        weapon.weaponId,
        weapon.currentAmmo,
        weapon.maxAmmo,
        visualState,
      );
    }

    const ammoColor =
      visualState === "jammed"
        ? COLOR_WEAPON_JAMMED
        : visualState === "reloading"
          ? COLOR_WEAPON_RELOAD
          : visualState === "amped"
            ? COLOR_WEAPON_AMPED
            : COLOR_WEAPON_DEFAULT;
    if (ammoChanged) {
      group.ammoCountLabel.text = `${String(weapon.currentAmmo)}/${String(weapon.maxAmmo)}`;
    }
    if (weaponOrVisualChanged || ammoChanged) {
      cache.lastWeaponId = weapon.weaponId;
      cache.lastVisualState = visualState;
      cache.lastAmmo = weapon.currentAmmo;
      cache.lastMaxAmmo = weapon.maxAmmo;
    }
    if (ammoColor !== cache.lastAmmoCountColor) {
      cache.lastAmmoCountColor = ammoColor;
      group.ammoCountLabel.color = ammoColor;
    }

    const statusText =
      visualState === "jammed"
        ? "JAMMED"
        : visualState === "reloading"
          ? "RELOAD"
          : visualState === "amped"
            ? "AMPED!"
            : "";
    if (statusText !== cache.lastAmmoStatusText) {
      cache.lastAmmoStatusText = statusText;
      group.ammoStatusLabel.text = statusText;
      group.ammoCountLabel.pos.y = statusText.length > 0 ? WEAPON_HUD_Y - 8 : WEAPON_HUD_Y;
    }
    if (ammoColor !== cache.lastAmmoStatusColor) {
      cache.lastAmmoStatusColor = ammoColor;
      group.ammoStatusLabel.color = ammoColor;
    }

    if (perksVersion !== cache.lastOwnedPerksVersion) {
      cache.lastOwnedPerksVersion = perksVersion;
      let idx = 0;
      for (const perkId of ownedPerks) {
        const iconActor = group.ownedPerkIcons[idx];
        if (!iconActor) break;
        setActorGraphicIfChanged(iconActor, getPerkIconGraphic(perkId, OWNED_PERK_ICON_SIZE));
        iconActor.graphics.isVisible = true;
        idx += 1;
      }
      for (let i = idx; i < group.ownedPerkIcons.length; i += 1) {
        const iconActor = group.ownedPerkIcons[i];
        if (iconActor) {
          iconActor.graphics.isVisible = false;
        }
      }
    }
  }

  private syncP2Hud(p2: HudPlayerSnapshot, state: MatchState, dtSec: number): void {
    const p2Downed = p2.isDowned === true;
    if (p2Downed !== this.lastP2Downed) {
      this.lastP2Downed = p2Downed;
      this.p2TagLabel.text = p2Downed ? "DOWN " : "P2 ";
      this.p2TagLabel.color = p2Downed ? COLOR_HP_LOW : COLOR_P2_TAG;
    }

    const safeMaxHp = Math.max(1, p2.maxHp);
    const ratio = Math.max(0, Math.min(1, p2.hp / safeMaxHp));
    const hpWidth = Math.round(HP_BAR_WIDTH * ratio);
    const hpColor = ratio > 0.5 ? COLOR_HP_P2_HIGH : ratio > 0.25 ? COLOR_HP_MID : COLOR_HP_LOW;

    if (hpWidth !== this.lastP2HpWidth) {
      this.lastP2HpWidth = hpWidth;
      this.p2HpFillActor.graphics.isVisible = hpWidth > 0;
      if (hpWidth > 0) {
        this.p2HpFillActor.scale.setTo(hpWidth / HP_BAR_WIDTH, 1);
      }
    }
    if (hpColor !== this.lastP2HpColor) {
      this.lastP2HpColor = hpColor;
      this.p2HpFill.color = hpColor;
    }

    this.syncAmpBar(
      this.p2AmpBar,
      state.getOverdriveCharge(1),
      state.isAmpBlastReadyFor(1),
      state.isSimulationHalted,
      dtSec,
    );

    this.syncPlayerLoadout(
      p2.weapon,
      state.perksVersion,
      state.p2OwnedPerks,
      this.p2LoadoutGroup,
      this.p2LoadoutCache,
    );
  }

  private syncPerkPicker(visible: boolean, state: MatchState): void {
    const isCoop = state.playerCount === 2;
    const showHeaders = visible && isCoop;
    this.p1PerkHeader.graphics.isVisible = showHeaders;
    this.p2PerkHeader.graphics.isVisible = showHeaders;
    if (showHeaders) {
      this.p1PerkHeader.text =
        state.perkChoices.length === 0
          ? "PLAYER 1 — ALL PERKS OWNED"
          : state.perkLockedByPlayer[0]
            ? "PLAYER 1 — LOCKED IN ✓"
            : "PLAYER 1";
      this.p2PerkHeader.text =
        state.p2PerkChoices.length === 0
          ? "PLAYER 2 — ALL PERKS OWNED"
          : state.perkLockedByPlayer[1]
            ? "PLAYER 2 — LOCKED IN ✓"
            : "PLAYER 2";
    }

    this.syncPerkRow(
      this.perkCards,
      visible,
      state.perkChoices,
      state.selectedPerkIndex,
      isCoop ? 258 : ARENA_HEIGHT / 2,
      isCoop ? 156 : 170,
      isCoop ? 0 : null,
      state.perkLockedByPlayer[0],
    );

    this.syncPerkRow(
      this.p2PerkCards,
      visible && isCoop,
      state.p2PerkChoices,
      state.p2SelectedPerkIndex,
      494,
      156,
      1,
      state.perkLockedByPlayer[1],
    );
  }

  private syncPerkRow(
    cards: readonly PerkCardHandle[],
    visible: boolean,
    choices: readonly EncorePerkDefinition[],
    selectedIndex: number,
    rowY: number,
    cardHeight: number,
    coopSlot: PlayerSlot | null,
    isLockedIn: boolean,
  ): void {
    const visibleCount = Math.min(cards.length, choices.length);
    for (let i = 0; i < cards.length; i += 1) {
      const card = cards[i];
      if (!card) continue;
      const def = choices[i];
      const show = visible && def !== undefined;
      card.actor.graphics.isVisible = show;
      card.icon.graphics.isVisible = show;
      card.title.graphics.isVisible = show;
      card.subtitle.graphics.isVisible = show;
      if (show) {
        const cardX = ARENA_WIDTH / 2 + (i - (visibleCount - 1) / 2) * PERK_CARD_SPACING;
        card.actor.pos.setTo(cardX, rowY);
        const focused = i === selectedIndex;
        const variant: PerkCardVariant =
          coopSlot === 0
            ? focused
              ? isLockedIn
                ? "p1_locked"
                : "p1_focused"
              : "p1_normal"
            : coopSlot === 1
              ? focused
                ? isLockedIn
                  ? "p2_locked"
                  : "p2_focused"
                : "p2_normal"
              : focused
                ? "solo_focused"
                : "solo_normal";
        setActorGraphicIfChanged(card.actor, getPerkCardGraphic(cardHeight, variant));
        card.actor.graphics.opacity = isLockedIn && !focused ? 0.45 : 1;
        if (focused) {
          card.actor.scale.setTo(1.04, 1.04);
        } else {
          card.actor.scale.setTo(1, 1);
        }
        setActorGraphicIfChanged(card.icon, getPerkIconGraphic(def.id, PERK_CARD_ICON_SIZE));
        card.title.text = def.title;
        card.title.color = PERK_ACCENT_COLORS.get(def.id) ?? COLOR_SCORE;
        card.subtitle.text = def.subtitle;
      } else {
        card.pointerClick.resetPointer();
      }
    }
  }
}
