import { appendInlineHintElements, type InlineHintToken } from "../../shared/xboxIcons.ts";
import { GAME_TITLE, PALETTE, SENTINEL_SHRINE_POS } from "./constants.ts";
import { HellbreakerHudMenus } from "./hudMenus.ts";
import {
  buildCurrencyIconSvg,
  buildHellbreakerStyles,
  buildMeleeSilhouetteSvg,
  buildShieldRuneIconSvg,
  buildSlayerPortraitSvg,
  buildTitleCrestSvg,
  buildWeaponSilhouetteSvg,
  createSvgElement,
  LOGICAL_H,
  LOGICAL_W,
  setAttrs,
} from "./hudStyles.ts";
import type {
  GameMode,
  HellbreakerHudActions,
  HellbreakerHudRenderState,
  HellbreakerLoadingState,
  HudMenuNavInput,
  InputMode,
  MeleeWeaponId,
  PickupKind,
  ReticleStyle,
  ShieldRuneId,
  ShieldState,
  SiegeZoneId,
  SimSnapshot,
  SlayerPortraitMood,
  WeaponId,
} from "./types.ts";
import { getAmmoForWeapon, MELEE_DEFS, SHIELD_RUNE_DEFS, WEAPON_DEFS } from "./weapons.ts";

const SHIELD_ARC_CIRCUMFERENCE = 2 * Math.PI * 28; // r = 28
const COMPASS_DOT_COUNT = 11;
const CARDINAL_LABELS: readonly string[] = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const ZONE_TRANSITION_TOAST_SEC = 2.4;
const PICKUP_VIGNETTE_SEC = 0.32;
const PICKUP_PULSE_SEC = 0.32;
const PICKUP_DELTA_SEC = 0.65;
const GREEN_TELEGRAPH_HOLD_SEC = 0.36;
const GREEN_PROJECTILE_THREAT_RANGE = 14.0;
const GREEN_ENEMY_THREAT_RANGE = 18.0;
const GREEN_THREAT_CENTER_ANGLE_RAD = 0.36;
const GREEN_ENEMY_FOV_MAX_RAD = 2.0;

type PickupTone =
  "health" | "armor" | "shells" | "ammo" | "gold" | "ruby" | "wraithstone" | "essence" | "sigil";

type GreenThreatSide = "none" | "center" | "left" | "right";

const PICKUP_TONE_CLASSES: readonly PickupTone[] = [
  "health",
  "armor",
  "shells",
  "ammo",
  "gold",
  "ruby",
  "wraithstone",
  "essence",
  "sigil",
];

function pickupToneForKind(kind: PickupKind): PickupTone {
  switch (kind) {
    case "health":
      return "health";
    case "armor":
      return "armor";
    case "shells":
      return "shells";
    case "universal-ammo":
      return "ammo";
    case "gold":
      return "gold";
    case "ruby":
      return "ruby";
    case "wraithstone":
      return "wraithstone";
    case "demonic-essence":
      return "essence";
    case "life-sigil":
      return "sigil";
  }
}

function pickupPriority(kind: PickupKind): number {
  switch (kind) {
    case "life-sigil":
    case "demonic-essence":
    case "wraithstone":
    case "ruby":
      return 3;
    case "health":
    case "armor":
      return 2;
    case "shells":
    case "universal-ammo":
    case "gold":
      return 1;
  }
}

function formatPickupDelta(kind: PickupKind, amount: number): string {
  const n = Math.max(0, Math.round(amount));
  switch (kind) {
    case "health":
      return n > 0 ? `+${String(n)} HP` : "+HP";
    case "armor":
      return n > 0 ? `+${String(n)} ARMOR` : "+ARMOR";
    case "shells":
      return n > 0 ? `+${String(n)} SHELLS` : "+SHELLS";
    case "universal-ammo":
      return n > 0 ? `+${String(n)} AMMO` : "+AMMO";
    case "gold":
      return n > 0 ? `+${String(n)} GOLD` : "+GOLD";
    case "ruby":
      return n > 1 ? `+${String(n)} RUBIES` : "+1 RUBY";
    case "wraithstone":
      return n > 1 ? `+${String(n)} WRAITHSTONES` : "+1 WRAITHSTONE";
    case "demonic-essence":
      return n > 1 ? `+${String(n)} ESSENCE` : "+1 ESSENCE";
    case "life-sigil":
      return n > 1 ? `+${String(n)} LIFE SIGILS` : "+1 LIFE SIGIL";
  }
}

const SIEGE_ZONE_LABELS: Readonly<Record<SiegeZoneId, string>> = {
  viaduct: "OUTER VIADUCT",
  courtyard: "SENTINEL COURTYARD",
  citadel: "HELL CITADEL PIT",
  warfront: "TITAN WARFRONT",
};

function normalizeAngleRad(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function yawToCardinal(yaw: number): string {
  const safe = Number.isFinite(yaw) ? yaw : 0;
  const norm = ((safe % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const idx = Math.round((norm / (Math.PI * 2)) * 8) % 8;
  return CARDINAL_LABELS[idx] ?? "N";
}

function shieldStateLabel(state: ShieldState, parryActive: boolean): string {
  if (parryActive) return "PARRY";
  switch (state) {
    case "ready":
      return "READY";
    case "raising":
    case "blocking":
      return "BLOCK";
    case "charging":
      return "CHARGE";
    case "thrown":
      return "THROWN";
    case "embedded":
      return "EMBED";
    case "recalling":
      return "RECALL";
    case "guard-broken":
      return "BROKEN";
  }
}

function isShieldRetracted(state: ShieldState): boolean {
  return state === "thrown" || state === "embedded" || state === "recalling";
}

export class HellbreakerHud {
  private readonly doc: Document | null = null;
  private readonly root: HTMLDivElement | null = null;
  private readonly stage: HTMLDivElement | null = null;
  private readonly menus: HellbreakerHudMenus | null = null;

  // Opaque Gothic Loading Overlay
  private readonly loadingOverlayEl: HTMLDivElement | null = null;
  private readonly loadingStageEl: HTMLDivElement | null = null;
  private readonly loadingPctEl: HTMLSpanElement | null = null;
  private readonly loadingBarEl: HTMLDivElement | null = null;
  private readonly loadingDetailEl: HTMLDivElement | null = null;
  private readonly loadingHintsEl: HTMLDivElement | null = null;
  private lastLoadingVisible: boolean | null = null;
  private lastLoadingPct = -1;
  private lastLoadingScale = "";
  private lastLoadingStage = "";
  private lastLoadingDetail = "";
  private lastLoadingHintInputMode: InputMode | null = null;

  // Vignettes
  private readonly damageVignette: HTMLDivElement | null = null;
  private readonly lowHpVignette: HTMLDivElement | null = null;
  private readonly parryVignette: HTMLDivElement | null = null;
  private readonly pickupVignette: HTMLDivElement | null = null;

  // Combat HUD container
  private readonly playingHud: HTMLDivElement | null = null;

  // Top-left objective tracker
  private readonly objectiveZoneEl: HTMLDivElement | null = null;
  private readonly objectiveTitleEl: HTMLDivElement | null = null;
  private readonly objectiveSubEl: HTMLSpanElement | null = null;
  private readonly scoreReadoutEl: HTMLSpanElement | null = null;
  private readonly parryReadoutEl: HTMLSpanElement | null = null;

  // Top-center 11-dot compass
  private readonly compassEl: HTMLDivElement | null = null;
  private readonly compassBlipEl: HTMLDivElement | null = null;
  private readonly compassHeadingEl: HTMLDivElement | null = null;

  // Top-center Crimson Trapezoid Boss HP & Violet Stagger Bar
  private readonly bossHudEl: HTMLDivElement | null = null;
  private readonly bossHpFillEl: HTMLDivElement | null = null;
  private readonly bossStaggerFillEl: HTMLDivElement | null = null;
  private readonly bossNameEl: HTMLDivElement | null = null;
  private readonly bossPhaseEl: HTMLSpanElement | null = null;

  // Wave 5 Atlan Mech Cockpit Visor Frame, Compact Finisher Meter & Dedicated Control Strips
  private readonly atlanVisorFrameEl: HTMLDivElement | null = null;
  private readonly atlanMeterEl: HTMLDivElement | null = null;
  private readonly atlanMeterLblEl: HTMLSpanElement | null = null;
  private readonly atlanPctEl: HTMLSpanElement | null = null;
  private readonly atlanFillEl: HTMLDivElement | null = null;
  private readonly atlanControlsLeftEl: HTMLDivElement | null = null;
  private readonly atlanPunchKeyEl: HTMLSpanElement | null = null;
  private readonly atlanComboPips: HTMLDivElement[] = [];
  private readonly atlanDodgeKeyEl: HTMLSpanElement | null = null;
  private readonly atlanDodgeStateEl: HTMLSpanElement | null = null;
  private readonly atlanControlsRightEl: HTMLDivElement | null = null;
  private readonly atlanStompKeyEl: HTMLSpanElement | null = null;
  private readonly atlanStompStateEl: HTMLSpanElement | null = null;
  private readonly atlanFinisherKeyEl: HTMLSpanElement | null = null;
  private readonly atlanFinisherLabelEl: HTMLSpanElement | null = null;
  private readonly atlanFinisherStateEl: HTMLSpanElement | null = null;

  // Top-right Currencies & Life Sigils
  private readonly goldItemEl: HTMLSpanElement | null = null;
  private readonly goldValEl: HTMLSpanElement | null = null;
  private readonly rubyItemEl: HTMLSpanElement | null = null;
  private readonly rubyValEl: HTMLSpanElement | null = null;
  private readonly wraithItemEl: HTMLSpanElement | null = null;
  private readonly wraithValEl: HTMLSpanElement | null = null;
  private readonly sigilItemEl: HTMLSpanElement | null = null;
  private readonly sigilValEl: HTMLSpanElement | null = null;

  // Ephemeral banners & prompts
  private readonly waveBannerEl: HTMLDivElement | null = null;
  private readonly toastEl: HTMLDivElement | null = null;
  private readonly pickupDeltaEl: HTMLDivElement | null = null;
  private readonly pointerHintEl: HTMLDivElement | null = null;
  private readonly shrinePromptEl: HTMLDivElement | null = null;
  private readonly shrinePromptKeyEl: HTMLSpanElement | null = null;
  private readonly breachPromptEl: HTMLDivElement | null = null;
  private readonly breachPromptKeyEl: HTMLSpanElement | null = null;

  // Center dynamic reticle & Glory Strike lock
  private readonly reticleEl: HTMLDivElement | null = null;
  private readonly reticleArcLeft: HTMLDivElement | null = null;
  private readonly reticleArcRight: HTMLDivElement | null = null;
  private readonly reticlePlasmaSvg: Element | null = null;
  private readonly reticlePlasmaRingPath: Element | null = null;
  private readonly reticleChevronSvg: Element | null = null;
  private readonly reticleChevronPath: Element | null = null;
  private readonly reticleBfcSvg: Element | null = null;
  private readonly reticleHitSvg: Element | null = null;
  private readonly reticleHitLine1: Element | null = null;
  private readonly reticleHitLine2: Element | null = null;
  private readonly reticleParryRing: HTMLDivElement | null = null;
  private readonly greenThreatEl: HTMLDivElement | null = null;
  private readonly greenThreatCenterGroup: Element | null = null;
  private readonly greenThreatLeftGroup: Element | null = null;
  private readonly greenThreatRightGroup: Element | null = null;
  private readonly reticlePipsWrapEl: HTMLDivElement | null = null;
  private readonly reticlePips: HTMLDivElement[] = [];
  private readonly gloryLockEl: HTMLDivElement | null = null;
  private readonly gloryKeyEl: HTMLSpanElement | null = null;

  // Bottom-left Shield Saw Dial & Rune badge
  private readonly shieldClusterEl: HTMLDivElement | null = null;
  private readonly shieldArcEl: Element | null = null;
  private readonly shieldTeethGroup: Element | null = null;
  private readonly shieldStatusEl: HTMLDivElement | null = null;
  private readonly shieldChargeBadgeEl: HTMLSpanElement | null = null;
  private readonly shieldRuneBadgeEl: HTMLDivElement | null = null;
  private readonly shieldRuneIconHost: HTMLSpanElement | null = null;
  private readonly shieldRuneNameEl: HTMLSpanElement | null = null;
  private readonly shieldPromptEl: HTMLDivElement | null = null;

  // Bottom-center Survival Cluster
  private readonly armorNumEl: HTMLDivElement | null = null;
  private readonly armorChevronSvg: Element | null = null;
  private readonly armorFillRect: Element | null = null;
  private readonly healthNumEl: HTMLDivElement | null = null;
  private readonly healthChevronSvg: Element | null = null;
  private readonly healthFillRect: Element | null = null;
  private readonly healthChevronStroke: Element | null = null;
  private readonly portraitSvg: Element | null = null;
  private readonly portraitMoodLayers: ReadonlyMap<SlayerPortraitMood, Element> = new Map();

  // Bottom-right Melee & Weapon Cluster
  private readonly weaponClusterEl: HTMLDivElement | null = null;
  private readonly meleePips: HTMLDivElement[] = [];
  private readonly meleeCountEl: HTMLDivElement | null = null;
  private readonly meleeRechargeFill: HTMLDivElement | null = null;
  private readonly meleeIconHost: HTMLSpanElement | null = null;
  private readonly meleeLabelEl: HTMLDivElement | null = null;
  private readonly meleePromptEl: HTMLDivElement | null = null;
  private readonly ammoCountEl: HTMLDivElement | null = null;
  private readonly gunSilhouetteHost: HTMLDivElement | null = null;
  private readonly gunNameEl: HTMLSpanElement | null = null;
  private readonly variantPromptWrap: HTMLSpanElement | null = null;
  private readonly variantPromptKeyEl: HTMLSpanElement | null = null;
  private readonly wheelPromptKeyEl: HTMLSpanElement | null = null;

  // Fallback state when mounted on minimal headless mock DOM
  private fallbackControlsGuideOpen = false;
  private fallbackSlidersPanelOpen = false;
  private fallbackFocusedIndex = 0;

  // Zero-churn caches
  private disposed = false;
  private lastMode: GameMode | null = null;
  private lastInputMode: InputMode | null = null;
  private lastAtlanVisorOn: boolean | null = null;
  private lastAtlanActive: boolean | null = null;
  private lastActiveZone: SiegeZoneId | null = null;
  private lastObjectiveTitle = "";
  private lastObjectiveSub = "";
  private lastScore = -1;
  private lastParries = -1;
  private lastCompassKey = "";
  private lastBossActive: boolean | null = null;
  private lastBossKey = "";
  private lastAtlanKey = "";
  private lastCurrencyKey = "";
  private lastWaveBannerKey = "";
  private lastToastKey = "";
  private lastPointerHintVisible = false;
  private lastShrinePromptVisible = false;
  private lastBreachPromptVisible = false;
  private lastWorldRevision = -1;
  private lastGate1Open = false;
  private lastGate2Open = false;
  private zoneTransitionToastText = "";
  private zoneTransitionToastUntilSec = 0;
  private lastHp = -1;
  private lastMaxHp = -1;
  private lastArmor = -1;
  private lastMaxArmor = -1;
  private lastMood: SlayerPortraitMood | null = null;
  private lastShieldPct = -1;
  private lastShieldState: ShieldState | null = null;
  private lastParryActive = false;
  private lastShieldChargeKey = "";
  private lastRuneKey = "";
  private lastEquippedRune: ShieldRuneId | null = null;
  private lastMeleeCharges = -1;
  private lastMaxMeleeCharges = -1;
  private lastMeleeRechargePct = -1;
  private lastEquippedMelee: MeleeWeaponId | null = null;
  private lastEquippedWeapon: WeaponId | null = null;
  private lastAmmoCurrent = -1;
  private lastAmmoMax = -1;
  private lastReticleStyle: ReticleStyle | null = null;
  private lastReticleSpreadPx = -1;
  private lastReticleSpecialKey = "";
  private lastHitState: "none" | "hit" | "kill" = "none";
  private lastGloryLockVisible = false;
  private lastDamageKey = "";
  private lastLowHp = false;
  private pickupFlashKind: PickupKind | null = null;
  private pickupFlashText = "";
  private pickupFlashStartSec = -1;
  private lastPickupVignetteKey = "0";
  private lastPickupPulseKey = "";
  private lastPickupDeltaKey = "0";
  private recentGreenTelegraphX = 0;
  private recentGreenTelegraphZ = 0;
  private recentGreenTelegraphStartSec = -1;
  private recentGreenTelegraphUntilSec = -1;
  private lastGreenThreatKey = "none";
  private lastWidth = -1;
  private lastHeight = -1;

  constructor(container: HTMLElement, actions: HellbreakerHudActions) {
    // Minimal mock DOM guard for headless contract tests (tests/gameContracts.test.ts)
    const doc = container.ownerDocument as Document | null | undefined;
    if (
      !doc ||
      typeof container.appendChild !== "function" ||
      typeof Reflect.get(doc, "createElement") !== "function"
    ) {
      return;
    }
    const probe = doc.createElement("div");
    if (!("classList" in probe) || typeof probe.appendChild !== "function") {
      return;
    }

    this.doc = doc;
    const root = doc.createElement("div");
    root.className = "hb-hud-root";
    root.dataset["gameHud"] = "hellbreaker";
    root.dataset["atlanVisor"] = "false";

    const styleEl = doc.createElement("style");
    styleEl.textContent = buildHellbreakerStyles();
    root.appendChild(styleEl);

    const stage = doc.createElement("div");
    stage.className = "hb-hud-stage";
    root.appendChild(stage);
    this.root = root;
    this.stage = stage;

    // 1. Screen-edge vignettes
    const vignetteLayer = doc.createElement("div");
    vignetteLayer.className = "hb-vignette-layer";
    const damageVignette = doc.createElement("div");
    damageVignette.className = "hb-damage-vignette";
    const lowHpVignette = doc.createElement("div");
    lowHpVignette.className = "hb-lowhp-vignette";
    const parryVignette = doc.createElement("div");
    parryVignette.className = "hb-parry-vignette";
    const pickupVignette = doc.createElement("div");
    pickupVignette.className = "hb-pickup-vignette";
    pickupVignette.dataset["pickupVignette"] = "true";
    vignetteLayer.appendChild(damageVignette);
    vignetteLayer.appendChild(lowHpVignette);
    vignetteLayer.appendChild(parryVignette);
    vignetteLayer.appendChild(pickupVignette);
    stage.appendChild(vignetteLayer);
    this.damageVignette = damageVignette;
    this.lowHpVignette = lowHpVignette;
    this.parryVignette = parryVignette;
    this.pickupVignette = pickupVignette;

    // 2. Playing Combat HUD
    const playingHud = doc.createElement("div");
    playingHud.className = "hb-playing-hud hb-hidden";
    playingHud.dataset["hud"] = "playing";
    stage.appendChild(playingHud);
    this.playingHud = playingHud;

    // Dedicated Atlan Mech Cockpit Visor Frame (Wave 5 only, zero backdrop-filter)
    const atlanVisorFrame = doc.createElement("div");
    atlanVisorFrame.className = "hb-atlan-visor-frame hb-hidden";
    atlanVisorFrame.dataset["atlanVisorFrame"] = "true";
    const visorTop = doc.createElement("div");
    visorTop.className = "hb-atlan-visor-top";
    const visorBottom = doc.createElement("div");
    visorBottom.className = "hb-atlan-visor-bottom";
    const visorLeftRail = doc.createElement("div");
    visorLeftRail.className = "hb-atlan-visor-rail is-left";
    const visorRightRail = doc.createElement("div");
    visorRightRail.className = "hb-atlan-visor-rail is-right";
    atlanVisorFrame.appendChild(visorTop);
    atlanVisorFrame.appendChild(visorBottom);
    atlanVisorFrame.appendChild(visorLeftRail);
    atlanVisorFrame.appendChild(visorRightRail);
    for (const corner of ["is-tl", "is-tr", "is-bl", "is-br"] as const) {
      const bracket = doc.createElement("div");
      bracket.className = `hb-atlan-bracket ${corner}`;
      atlanVisorFrame.appendChild(bracket);
    }
    playingHud.appendChild(atlanVisorFrame);
    this.atlanVisorFrameEl = atlanVisorFrame;

    // Top-Left Objective Box
    const objBox = doc.createElement("div");
    objBox.className = "hb-objective-box";
    const objBang = doc.createElement("div");
    objBang.className = "hb-objective-bang";
    const objBody = doc.createElement("div");
    objBody.className = "hb-objective-body";
    const objZone = doc.createElement("div");
    objZone.className = "hb-objective-zone";
    objZone.dataset["siegeZone"] = "viaduct";
    objZone.textContent = SIEGE_ZONE_LABELS.viaduct;
    const objTitle = doc.createElement("div");
    objTitle.className = "hb-objective-title";
    objTitle.textContent = "SLAY THE SIEGE HORDE";
    const objSubRow = doc.createElement("div");
    objSubRow.className = "hb-objective-sub";
    const objDiamond = doc.createElement("span");
    objDiamond.className = "hb-objective-diamond";
    objDiamond.textContent = "◇";
    const objSubText = doc.createElement("span");
    objSubText.textContent = "WAVE 1 / 5 · 0 REMAINING";
    objSubRow.appendChild(objDiamond);
    objSubRow.appendChild(objSubText);
    const objRule = doc.createElement("div");
    objRule.className = "hb-objective-rule";
    const objMeta = doc.createElement("div");
    objMeta.className = "hb-objective-meta";
    const scoreSpan = doc.createElement("span");
    scoreSpan.textContent = "SCORE 0";
    const parrySpan = doc.createElement("span");
    parrySpan.className = "hb-objective-parries";
    parrySpan.textContent = "PARRIES 0";
    objMeta.appendChild(scoreSpan);
    objMeta.appendChild(parrySpan);
    objBody.appendChild(objZone);
    objBody.appendChild(objTitle);
    objBody.appendChild(objSubRow);
    objBody.appendChild(objRule);
    objBody.appendChild(objMeta);
    objBox.appendChild(objBang);
    objBox.appendChild(objBody);
    playingHud.appendChild(objBox);
    this.objectiveZoneEl = objZone;
    this.objectiveTitleEl = objTitle;
    this.objectiveSubEl = objSubText;
    this.scoreReadoutEl = scoreSpan;
    this.parryReadoutEl = parrySpan;

    // Top-Center 11-Dot Exploration Compass (ref-03)
    const compassEl = doc.createElement("div");
    compassEl.className = "hb-compass";
    compassEl.dataset["compass"] = "true";
    const compassTrack = doc.createElement("div");
    compassTrack.className = "hb-compass-track";
    for (let i = 0; i < COMPASS_DOT_COUNT; i += 1) {
      const dot = doc.createElement("div");
      dot.className = i === 5 ? "hb-compass-dot is-center" : "hb-compass-dot";
      compassTrack.appendChild(dot);
    }
    const compassBlip = doc.createElement("div");
    compassBlip.className = "hb-compass-blip hb-hidden";
    compassBlip.dataset["compassBlip"] = "shrine";
    compassTrack.appendChild(compassBlip);
    const compassRule = doc.createElement("div");
    compassRule.className = "hb-compass-rule";
    const compassHeading = doc.createElement("div");
    compassHeading.className = "hb-compass-heading";
    compassHeading.textContent = "N";
    compassEl.appendChild(compassTrack);
    compassEl.appendChild(compassRule);
    compassEl.appendChild(compassHeading);
    playingHud.appendChild(compassEl);
    this.compassEl = compassEl;
    this.compassBlipEl = compassBlip;
    this.compassHeadingEl = compassHeading;

    // Top-Center Crimson Angled Trapezoid Boss HP + Violet Stagger Bar (ref-04)
    const bossHud = doc.createElement("div");
    bossHud.className = "hb-boss-hud hb-hidden";
    bossHud.dataset["bossBar"] = "true";
    const bossHpFrame = doc.createElement("div");
    bossHpFrame.className = "hb-boss-hp-frame";
    const bossHpFill = doc.createElement("div");
    bossHpFill.className = "hb-boss-hp-fill";
    bossHpFill.dataset["bossHpFill"] = "true";
    bossHpFrame.appendChild(bossHpFill);

    const bossStaggerFrame = doc.createElement("div");
    bossStaggerFrame.className = "hb-boss-stagger-frame";
    const bossStaggerFill = doc.createElement("div");
    bossStaggerFill.className = "hb-boss-stagger-fill";
    bossStaggerFill.dataset["bossStaggerFill"] = "true";
    bossStaggerFrame.appendChild(bossStaggerFill);

    const bossNameRow = doc.createElement("div");
    bossNameRow.className = "hb-boss-name-row";
    const bossName = doc.createElement("div");
    bossName.className = "hb-boss-name";
    bossName.textContent = "VAGARY CHAMPION";
    const bossPhase = doc.createElement("span");
    bossPhase.className = "hb-boss-phase";
    bossPhase.textContent = "PHASE 1";
    bossNameRow.appendChild(bossName);
    bossNameRow.appendChild(bossPhase);

    bossHud.appendChild(bossHpFrame);
    bossHud.appendChild(bossStaggerFrame);
    bossHud.appendChild(bossNameRow);
    playingHud.appendChild(bossHud);
    this.bossHudEl = bossHud;
    this.bossHpFillEl = bossHpFill;
    this.bossStaggerFillEl = bossStaggerFill;
    this.bossNameEl = bossName;
    this.bossPhaseEl = bossPhase;

    // Wave 5 Sleek Single-Row Atlan Finisher Bar (height <= 36px, tucked neatly below Boss HP)
    const atlanMeter = doc.createElement("div");
    atlanMeter.className = "hb-atlan-meter hb-hidden";
    atlanMeter.dataset["atlanMeter"] = "true";
    const atlanLbl = doc.createElement("span");
    atlanLbl.className = "hb-atlan-meter-label";
    atlanLbl.textContent = "ATLAN FINISHER";
    const atlanTrack = doc.createElement("div");
    atlanTrack.className = "hb-atlan-meter-track";
    const atlanFill = doc.createElement("div");
    atlanFill.className = "hb-atlan-meter-fill";
    atlanTrack.appendChild(atlanFill);
    const atlanPct = doc.createElement("span");
    atlanPct.className = "hb-atlan-meter-pct";
    atlanPct.textContent = "0%";
    atlanMeter.appendChild(atlanLbl);
    atlanMeter.appendChild(atlanTrack);
    atlanMeter.appendChild(atlanPct);
    playingHud.appendChild(atlanMeter);
    this.atlanMeterEl = atlanMeter;
    this.atlanMeterLblEl = atlanLbl;
    this.atlanPctEl = atlanPct;
    this.atlanFillEl = atlanFill;

    // Top-Right Currencies (Gold, Ruby, Wraithstone) & Life Sigils (ref-03/04)
    const currencyStrip = doc.createElement("div");
    currencyStrip.className = "hb-currency-strip";
    currencyStrip.dataset["currencies"] = "true";

    const addCurrency = (
      kind: "gold" | "ruby" | "wraithstone" | "life-sigil",
      cls: string,
      initial: string,
    ): { wrap: HTMLSpanElement; val: HTMLSpanElement } => {
      const wrap = doc.createElement("span");
      wrap.className = `hb-currency-item ${cls}`;
      wrap.dataset["currencyItem"] = kind;
      wrap.appendChild(buildCurrencyIconSvg(doc, kind, { size: 18 }));
      const val = doc.createElement("span");
      val.dataset["currency"] = kind;
      val.textContent = initial;
      wrap.appendChild(val);
      currencyStrip.appendChild(wrap);
      return { wrap, val };
    };
    const goldEntry = addCurrency("gold", "hb-currency-gold", "0");
    const rubyEntry = addCurrency("ruby", "hb-currency-ruby", "0");
    const wraithEntry = addCurrency("wraithstone", "hb-currency-wraith", "0");
    const sigilEntry = addCurrency("life-sigil", "hb-currency-sigil", "1/3");
    this.goldItemEl = goldEntry.wrap;
    this.goldValEl = goldEntry.val;
    this.rubyItemEl = rubyEntry.wrap;
    this.rubyValEl = rubyEntry.val;
    this.wraithItemEl = wraithEntry.wrap;
    this.wraithValEl = wraithEntry.val;
    this.sigilItemEl = sigilEntry.wrap;
    this.sigilValEl = sigilEntry.val;
    playingHud.appendChild(currencyStrip);

    // Ephemeral banners & non-colliding pointer hint (top: 88px below currency strip)
    const waveBanner = doc.createElement("div");
    waveBanner.className = "hb-wave-banner hb-hidden";
    waveBanner.dataset["banner"] = "wave";
    playingHud.appendChild(waveBanner);
    this.waveBannerEl = waveBanner;

    const toastEl = doc.createElement("div");
    toastEl.className = "hb-toast-banner hb-hidden";
    toastEl.dataset["toast"] = "info";
    playingHud.appendChild(toastEl);
    this.toastEl = toastEl;

    const pickupDeltaEl = doc.createElement("div");
    pickupDeltaEl.className = "hb-pickup-delta hb-hidden";
    pickupDeltaEl.dataset["pickupDelta"] = "true";
    playingHud.appendChild(pickupDeltaEl);
    this.pickupDeltaEl = pickupDeltaEl;

    const pointerHint = doc.createElement("div");
    pointerHint.className = "hb-pointer-hint hb-hidden";
    pointerHint.textContent = "Click arena to aim · Esc to pause";
    playingHud.appendChild(pointerHint);
    this.pointerHintEl = pointerHint;

    // Sentinel Shrine Proximity Prompt
    const shrinePrompt = doc.createElement("div");
    shrinePrompt.className = "hb-shrine-prompt hb-hidden";
    shrinePrompt.dataset["shrinePrompt"] = "true";
    const shrinePromptKey = doc.createElement("span");
    shrinePromptKey.className = "hb-prompt-inline";
    const shrinePromptText = doc.createElement("span");
    shrinePromptText.textContent = "OPEN SENTINEL SHRINE";
    shrinePrompt.appendChild(shrinePromptKey);
    shrinePrompt.appendChild(shrinePromptText);
    playingHud.appendChild(shrinePrompt);
    this.shrinePromptEl = shrinePrompt;
    this.shrinePromptKeyEl = shrinePromptKey;

    // Zone 1 Iron Siege Gate Breach Prompt
    const breachPrompt = doc.createElement("div");
    breachPrompt.className = "hb-breach-prompt hb-hidden";
    breachPrompt.dataset["breachPrompt"] = "true";
    const breachPromptKey = doc.createElement("span");
    breachPromptKey.className = "hb-prompt-inline";
    const breachPromptText = doc.createElement("span");
    breachPromptText.textContent = "SHIELD CHARGE GATE TO BREACH";
    breachPrompt.appendChild(breachPromptKey);
    breachPrompt.appendChild(breachPromptText);
    playingHud.appendChild(breachPrompt);
    this.breachPromptEl = breachPrompt;
    this.breachPromptKeyEl = breachPromptKey;

    // Center Dynamic Reticle (4 weapon classes + 3-4 melee pips + Glory Strike lock)
    const reticle = doc.createElement("div");
    reticle.className = "hb-reticle";
    reticle.dataset["reticleStyle"] = "shotgun-arcs";
    const dot = doc.createElement("div");
    dot.className = "hb-reticle-dot";

    // Shotgun / Chainshot arcs
    const arcLeft = doc.createElement("div");
    arcLeft.className = "hb-reticle-arc hb-reticle-arc-left";
    const arcRight = doc.createElement("div");
    arcRight.className = "hb-reticle-arc hb-reticle-arc-right";

    // Segmented cyan Plasma ring (Accelerator / Cycler)
    const plasmaSvg = createSvgElement(doc, "svg");
    setAttrs(plasmaSvg, {
      class: "hb-reticle-plasma hb-hidden",
      viewBox: "0 0 44 44",
      "data-reticle-geom": "plasma-ring",
    });
    const plasmaPath = createSvgElement(doc, "circle");
    setAttrs(plasmaPath, {
      cx: "22",
      cy: "22",
      r: "16",
      fill: "none",
      stroke: PALETTE.plasmaBlue,
      "stroke-width": "2.4",
      "stroke-dasharray": "18 7",
    });
    plasmaSvg.appendChild(plasmaPath);

    // Precision Chevron (Shredder / Impaler)
    const chevronSvg = createSvgElement(doc, "svg");
    setAttrs(chevronSvg, {
      class: "hb-reticle-chevron hb-hidden",
      viewBox: "0 0 48 40",
      "data-reticle-geom": "precision-chevron",
    });
    const chevronPath = createSvgElement(doc, "path");
    setAttrs(chevronPath, {
      d: "M4 20 H15 M33 20 H44 M16 26 L24 18 L32 26",
      fill: "none",
      stroke: "#E6F8FC",
      "stroke-width": "2.2",
    });
    chevronSvg.appendChild(chevronPath);

    // Wide BFC Halo
    const bfcSvg = createSvgElement(doc, "svg");
    setAttrs(bfcSvg, {
      class: "hb-reticle-bfc hb-hidden",
      viewBox: "0 0 60 60",
      "data-reticle-geom": "bfc-halo",
    });
    const bfcRing = createSvgElement(doc, "circle");
    setAttrs(bfcRing, {
      cx: "30",
      cy: "30",
      r: "24",
      fill: "none",
      stroke: PALETTE.parryGreenCore,
      "stroke-width": "2.2",
      "stroke-dasharray": "24 13",
    });
    const bfcTicks = createSvgElement(doc, "path");
    setAttrs(bfcTicks, {
      d: "M30 2 V10 M30 50 V58 M2 30 H10 M50 30 H58",
      stroke: "#C8A4FF",
      "stroke-width": "2.2",
    });
    bfcSvg.appendChild(bfcRing);
    bfcSvg.appendChild(bfcTicks);

    // Hit / Kill X
    const hitSvg = createSvgElement(doc, "svg");
    setAttrs(hitSvg, { class: "hb-reticle-hit", viewBox: "0 0 28 28" });
    const hitLine1 = createSvgElement(doc, "line");
    setAttrs(hitLine1, {
      x1: "5",
      y1: "5",
      x2: "23",
      y2: "23",
      stroke: "#FFFFFF",
      "stroke-width": "2.4",
    });
    const hitLine2 = createSvgElement(doc, "line");
    setAttrs(hitLine2, {
      x1: "23",
      y1: "5",
      x2: "5",
      y2: "23",
      stroke: "#FFFFFF",
      "stroke-width": "2.4",
    });
    hitSvg.appendChild(hitLine1);
    hitSvg.appendChild(hitLine2);

    const parryRing = doc.createElement("div");
    parryRing.className = "hb-reticle-parry-ring";

    // Incoming Green-Surge Directional Threat Cue (left/right/center emerald chevron/arc)
    const greenThreatEl = doc.createElement("div");
    greenThreatEl.className = "hb-green-threat-arc hb-hidden";
    greenThreatEl.dataset["greenThreat"] = "none";
    const greenThreatSvg = createSvgElement(doc, "svg");
    setAttrs(greenThreatSvg, { class: "hb-green-threat-svg", viewBox: "0 0 120 120" });

    const threatCenterG = createSvgElement(doc, "g");
    setAttrs(threatCenterG, { class: "hb-hidden", "data-threat-dir": "center" });
    const threatCenterArc = createSvgElement(doc, "path");
    setAttrs(threatCenterArc, {
      d: "M 24 35 A 44 44 0 0 1 96 35",
      fill: "none",
      stroke: "#56FF9C",
      "stroke-width": "3.2",
      "stroke-linecap": "round",
    });
    const threatCenterCore = createSvgElement(doc, "path");
    setAttrs(threatCenterCore, {
      d: "M 34 26 A 44 44 0 0 1 86 26",
      fill: "none",
      stroke: "#D8FFE8",
      "stroke-width": "1.6",
      "stroke-linecap": "round",
    });
    const threatCenterTick = createSvgElement(doc, "path");
    setAttrs(threatCenterTick, {
      d: "M 54 12 L 60 6 L 66 12 M 14 52 L 22 60 L 14 68 M 106 52 L 98 60 L 106 68",
      fill: "none",
      stroke: "#7CFF9E",
      "stroke-width": "2.4",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    });
    threatCenterG.appendChild(threatCenterArc);
    threatCenterG.appendChild(threatCenterCore);
    threatCenterG.appendChild(threatCenterTick);

    const threatLeftG = createSvgElement(doc, "g");
    setAttrs(threatLeftG, { class: "hb-hidden", "data-threat-dir": "left" });
    const threatLeftArc = createSvgElement(doc, "path");
    setAttrs(threatLeftArc, {
      d: "M 28 29 A 44 44 0 0 0 28 91",
      fill: "none",
      stroke: "#56FF9C",
      "stroke-width": "3.2",
      "stroke-linecap": "round",
    });
    const threatLeftChevron = createSvgElement(doc, "path");
    setAttrs(threatLeftChevron, {
      d: "M 15 47 L 4 60 L 15 73 M 23 51 L 14 60 L 23 69",
      fill: "none",
      stroke: "#D8FFE8",
      "stroke-width": "2.6",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    });
    threatLeftG.appendChild(threatLeftArc);
    threatLeftG.appendChild(threatLeftChevron);

    const threatRightG = createSvgElement(doc, "g");
    setAttrs(threatRightG, { class: "hb-hidden", "data-threat-dir": "right" });
    const threatRightArc = createSvgElement(doc, "path");
    setAttrs(threatRightArc, {
      d: "M 92 29 A 44 44 0 0 1 92 91",
      fill: "none",
      stroke: "#56FF9C",
      "stroke-width": "3.2",
      "stroke-linecap": "round",
    });
    const threatRightChevron = createSvgElement(doc, "path");
    setAttrs(threatRightChevron, {
      d: "M 105 47 L 116 60 L 105 73 M 97 51 L 106 60 L 97 69",
      fill: "none",
      stroke: "#D8FFE8",
      "stroke-width": "2.6",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    });
    threatRightG.appendChild(threatRightArc);
    threatRightG.appendChild(threatRightChevron);

    greenThreatSvg.appendChild(threatCenterG);
    greenThreatSvg.appendChild(threatLeftG);
    greenThreatSvg.appendChild(threatRightG);
    greenThreatEl.appendChild(greenThreatSvg);

    // Up to 4 underslung melee pips at +28px Y
    const reticlePipsWrap = doc.createElement("div");
    reticlePipsWrap.className = "hb-reticle-pips";
    reticlePipsWrap.dataset["reticlePips"] = "true";
    for (let i = 0; i < 4; i += 1) {
      const pip = doc.createElement("div");
      pip.className = i === 3 ? "hb-reticle-pip hb-hidden" : "hb-reticle-pip";
      reticlePipsWrap.appendChild(pip);
      this.reticlePips.push(pip);
    }

    reticle.appendChild(dot);
    reticle.appendChild(arcLeft);
    reticle.appendChild(arcRight);
    reticle.appendChild(plasmaSvg);
    reticle.appendChild(chevronSvg);
    reticle.appendChild(bfcSvg);
    reticle.appendChild(hitSvg);
    reticle.appendChild(parryRing);
    reticle.appendChild(greenThreatEl);
    reticle.appendChild(reticlePipsWrap);
    playingHud.appendChild(reticle);

    this.reticleEl = reticle;
    this.reticleArcLeft = arcLeft;
    this.reticleArcRight = arcRight;
    this.reticlePlasmaSvg = plasmaSvg;
    this.reticlePlasmaRingPath = plasmaPath;
    this.reticleChevronSvg = chevronSvg;
    this.reticleChevronPath = chevronPath;
    this.reticleBfcSvg = bfcSvg;
    this.reticleHitSvg = hitSvg;
    this.reticleHitLine1 = hitLine1;
    this.reticleHitLine2 = hitLine2;
    this.reticleParryRing = parryRing;
    this.greenThreatEl = greenThreatEl;
    this.greenThreatCenterGroup = threatCenterG;
    this.greenThreatLeftGroup = threatLeftG;
    this.greenThreatRightGroup = threatRightG;
    this.reticlePipsWrapEl = reticlePipsWrap;

    // Purple Glory Strike Lock Prompt (U3)
    const gloryLock = doc.createElement("div");
    gloryLock.className = "hb-glory-lock hb-hidden";
    gloryLock.dataset["gloryLock"] = "true";
    const gloryDiamond = doc.createElement("div");
    gloryDiamond.className = "hb-glory-diamond";
    const gloryBadge = doc.createElement("div");
    gloryBadge.className = "hb-glory-badge";
    const gloryKey = doc.createElement("span");
    gloryKey.className = "hb-prompt-inline";
    const gloryLabel = doc.createElement("span");
    gloryLabel.textContent = "GLORY STRIKE";
    gloryBadge.appendChild(gloryKey);
    gloryBadge.appendChild(gloryLabel);
    gloryLock.appendChild(gloryDiamond);
    gloryLock.appendChild(gloryBadge);
    playingHud.appendChild(gloryLock);
    this.gloryLockEl = gloryLock;
    this.gloryKeyEl = gloryKey;

    // Bottom-Left Shield Saw Dial + Active Rune Badge + Shield Charge Cue
    const shieldCluster = doc.createElement("div");
    shieldCluster.className = "hb-shield-cluster";
    shieldCluster.dataset["shieldCluster"] = "true";
    const dialWrap = doc.createElement("div");
    dialWrap.className = "hb-shield-dial-wrap";
    const shieldSvg = createSvgElement(doc, "svg");
    setAttrs(shieldSvg, { class: "hb-shield-svg", viewBox: "0 0 74 74" });

    const teethGroup = createSvgElement(doc, "g");
    setAttrs(teethGroup, {
      class: "hb-shield-teeth",
      "data-shield-teeth": "true",
      "data-retracted": "false",
    });
    for (let i = 0; i < 6; i += 1) {
      const angleDeg = i * 60 - 90;
      const tooth = createSvgElement(doc, "polygon");
      setAttrs(tooth, {
        points: "34,2 40,2 37,-5",
        fill: "#B8DCE4",
        stroke: "#070D0E",
        "stroke-width": "1",
        transform: `rotate(${String(angleDeg)} 37 37)`,
      });
      teethGroup.appendChild(tooth);
    }
    shieldSvg.appendChild(teethGroup);

    const dialPlate = createSvgElement(doc, "circle");
    setAttrs(dialPlate, {
      cx: "37",
      cy: "37",
      r: "31",
      fill: "rgba(9, 17, 20, 0.94)",
      stroke: "rgba(117, 222, 238, 0.35)",
      "stroke-width": "1.5",
    });
    const dialTrack = createSvgElement(doc, "circle");
    setAttrs(dialTrack, {
      cx: "37",
      cy: "37",
      r: "28",
      fill: "none",
      stroke: "rgba(38, 72, 82, 0.65)",
      "stroke-width": "5",
    });
    const dialArc = createSvgElement(doc, "circle");
    setAttrs(dialArc, {
      cx: "37",
      cy: "37",
      r: "28",
      fill: "none",
      stroke: PALETTE.shieldCyan,
      "stroke-width": "5",
      "stroke-dasharray": SHIELD_ARC_CIRCUMFERENCE.toFixed(2),
      "stroke-dashoffset": "0",
      "stroke-linecap": "butt",
      transform: "rotate(-90 37 37)",
    });
    const dialInner = createSvgElement(doc, "circle");
    setAttrs(dialInner, {
      cx: "37",
      cy: "37",
      r: "14",
      fill: "none",
      stroke: "rgba(117, 222, 238, 0.48)",
      "stroke-width": "1.5",
    });
    const dialHub = createSvgElement(doc, "path");
    setAttrs(dialHub, {
      d: "M37 21 V53 M21 37 H53",
      stroke: "rgba(117, 222, 238, 0.32)",
      "stroke-width": "1.2",
    });
    shieldSvg.appendChild(dialPlate);
    shieldSvg.appendChild(dialTrack);
    shieldSvg.appendChild(dialArc);
    shieldSvg.appendChild(dialInner);
    shieldSvg.appendChild(dialHub);
    dialWrap.appendChild(shieldSvg);

    const shieldInfo = doc.createElement("div");
    shieldInfo.className = "hb-shield-info";
    const shieldTopRow = doc.createElement("div");
    shieldTopRow.className = "hb-shield-top-row";
    const shieldStatus = doc.createElement("div");
    shieldStatus.className = "hb-shield-status";
    shieldStatus.textContent = "READY";
    const shieldChargeBadge = doc.createElement("span");
    shieldChargeBadge.className = "hb-shield-charge-badge";
    shieldChargeBadge.dataset["shieldChargeReady"] = "true";
    shieldChargeBadge.textContent = "CHARGE";
    shieldTopRow.appendChild(shieldStatus);
    shieldTopRow.appendChild(shieldChargeBadge);

    const shieldRuneBadge = doc.createElement("div");
    shieldRuneBadge.className = "hb-rune-badge";
    shieldRuneBadge.dataset["shieldRune"] = "ground-fissure";
    const shieldRuneIconHost = doc.createElement("span");
    shieldRuneIconHost.className = "hb-prompt-inline";
    const shieldRuneName = doc.createElement("span");
    shieldRuneName.textContent = "GROUND FISSURE";
    shieldRuneBadge.appendChild(shieldRuneIconHost);
    shieldRuneBadge.appendChild(shieldRuneName);

    const shieldPrompts = doc.createElement("div");
    shieldPrompts.className = "hb-shield-prompts";

    shieldInfo.appendChild(shieldTopRow);
    shieldInfo.appendChild(shieldRuneBadge);
    shieldInfo.appendChild(shieldPrompts);
    shieldCluster.appendChild(dialWrap);
    shieldCluster.appendChild(shieldInfo);
    playingHud.appendChild(shieldCluster);

    this.shieldClusterEl = shieldCluster;
    this.shieldArcEl = dialArc;
    this.shieldTeethGroup = teethGroup;
    this.shieldStatusEl = shieldStatus;
    this.shieldChargeBadgeEl = shieldChargeBadge;
    this.shieldRuneBadgeEl = shieldRuneBadge;
    this.shieldRuneIconHost = shieldRuneIconHost;
    this.shieldRuneNameEl = shieldRuneName;
    this.shieldPromptEl = shieldPrompts;

    // Bottom-Center Survival Cluster (Armor Chevron + Slayer Live Portrait + Health Chevron)
    const survival = doc.createElement("div");
    survival.className = "hb-survival-cluster";
    const armorNum = doc.createElement("div");
    armorNum.className = "hb-vital-num hb-armor-num";
    armorNum.textContent = "25";

    const { svg: armorSvg, fillRect: armorFill } = this.buildChevronSvg(doc, "left");
    const portrait = buildSlayerPortraitSvg(doc);
    const {
      svg: healthSvg,
      fillRect: healthFill,
      strokePoly: healthStroke,
    } = this.buildChevronSvg(doc, "right");

    const healthNum = doc.createElement("div");
    healthNum.className = "hb-vital-num hb-health-num";
    healthNum.textContent = "100";

    survival.appendChild(armorNum);
    survival.appendChild(armorSvg);
    survival.appendChild(portrait.svg);
    survival.appendChild(healthSvg);
    survival.appendChild(healthNum);
    playingHud.appendChild(survival);

    this.armorNumEl = armorNum;
    this.armorChevronSvg = armorSvg;
    this.armorFillRect = armorFill;
    this.healthNumEl = healthNum;
    this.healthChevronSvg = healthSvg;
    this.healthFillRect = healthFill;
    this.healthChevronStroke = healthStroke;
    this.portraitSvg = portrait.svg;
    this.portraitMoodLayers = portrait.moodLayers;

    // Bottom-Right Melee & Weapon Cluster
    const weaponCluster = doc.createElement("div");
    weaponCluster.className = "hb-weapon-cluster";
    weaponCluster.dataset["weaponCluster"] = "true";

    const meleeBox = doc.createElement("div");
    meleeBox.className = "hb-melee-box";
    const meleeTop = doc.createElement("div");
    meleeTop.className = "hb-melee-top";
    const meleePipsCol = doc.createElement("div");
    meleePipsCol.className = "hb-melee-pips-col";
    const meleePipsRow = doc.createElement("div");
    meleePipsRow.className = "hb-melee-pips";
    for (let i = 0; i < 4; i += 1) {
      const pip = doc.createElement("div");
      pip.className = i === 3 ? "hb-melee-pip hb-hidden" : "hb-melee-pip";
      meleePipsRow.appendChild(pip);
      this.meleePips.push(pip);
    }
    const meleeTrack = doc.createElement("div");
    meleeTrack.className = "hb-melee-recharge-track";
    const meleeFill = doc.createElement("div");
    meleeFill.className = "hb-melee-recharge-fill";
    meleeTrack.appendChild(meleeFill);
    meleePipsCol.appendChild(meleePipsRow);
    meleePipsCol.appendChild(meleeTrack);

    const meleeCount = doc.createElement("div");
    meleeCount.className = "hb-melee-count";
    meleeCount.textContent = "3";
    const meleeIconHost = doc.createElement("span");
    meleeIconHost.className = "hb-prompt-inline";
    const meleePrompt = doc.createElement("div");
    meleePrompt.className = "hb-prompt-inline";
    meleeTop.appendChild(meleePipsCol);
    meleeTop.appendChild(meleeCount);
    meleeTop.appendChild(meleeIconHost);
    meleeTop.appendChild(meleePrompt);
    const meleeLabel = doc.createElement("div");
    meleeLabel.className = "hb-melee-label";
    meleeLabel.textContent = "POWER GAUNTLET";
    meleeBox.appendChild(meleeTop);
    meleeBox.appendChild(meleeLabel);

    const divider = doc.createElement("div");
    divider.className = "hb-weapon-divider";

    const gunBox = doc.createElement("div");
    gunBox.className = "hb-gun-box";
    const gunTop = doc.createElement("div");
    gunTop.className = "hb-gun-top";
    const ammoCount = doc.createElement("div");
    ammoCount.className = "hb-ammo-count";
    ammoCount.textContent = "14";
    const gunSilhouetteHost = doc.createElement("div");
    gunSilhouetteHost.className = "hb-gun-silhouette-wrap";
    gunTop.appendChild(ammoCount);
    gunTop.appendChild(gunSilhouetteHost);

    const gunMetaRow = doc.createElement("div");
    gunMetaRow.className = "hb-gun-meta-row";
    const gunName = doc.createElement("span");
    gunName.className = "hb-gun-name";
    gunName.textContent = "COMBAT SHOTGUN";
    const gunPromptsRow = doc.createElement("div");
    gunPromptsRow.className = "hb-gun-prompts-row";
    const variantWrap = doc.createElement("span");
    variantWrap.className = "hb-prompt-inline";
    const variantKey = doc.createElement("span");
    variantKey.className = "hb-prompt-inline";
    const variantLbl = doc.createElement("span");
    variantLbl.textContent = "VAR";
    variantWrap.appendChild(variantKey);
    variantWrap.appendChild(variantLbl);

    const wheelWrap = doc.createElement("span");
    wheelWrap.className = "hb-prompt-inline";
    const wheelKey = doc.createElement("span");
    wheelKey.className = "hb-prompt-inline";
    const wheelLbl = doc.createElement("span");
    wheelLbl.textContent = "WHEEL";
    wheelWrap.appendChild(wheelKey);
    wheelWrap.appendChild(wheelLbl);

    gunPromptsRow.appendChild(variantWrap);
    gunPromptsRow.appendChild(wheelWrap);
    gunMetaRow.appendChild(gunName);
    gunMetaRow.appendChild(gunPromptsRow);
    gunBox.appendChild(gunTop);
    gunBox.appendChild(gunMetaRow);

    weaponCluster.appendChild(meleeBox);
    weaponCluster.appendChild(divider);
    weaponCluster.appendChild(gunBox);
    playingHud.appendChild(weaponCluster);

    this.weaponClusterEl = weaponCluster;
    this.meleeCountEl = meleeCount;
    this.meleeRechargeFill = meleeFill;
    this.meleeIconHost = meleeIconHost;
    this.meleeLabelEl = meleeLabel;
    this.meleePromptEl = meleePrompt;
    this.ammoCountEl = ammoCount;
    this.gunSilhouetteHost = gunSilhouetteHost;
    this.gunNameEl = gunName;
    this.variantPromptWrap = variantWrap;
    this.variantPromptKeyEl = variantKey;
    this.wheelPromptKeyEl = wheelKey;

    // Dedicated Bottom-Left Compact Single-Row Atlan Drive Strip (Wave 5 only, bottom: 24px)
    const atlanLeft = doc.createElement("div");
    atlanLeft.className = "hb-atlan-controls-left hb-hidden";
    atlanLeft.dataset["atlanControlsLeft"] = "true";

    const punchRow = doc.createElement("div");
    punchRow.className = "hb-atlan-control-row";
    const punchKey = doc.createElement("span");
    punchKey.className = "hb-prompt-inline";
    const punchLbl = doc.createElement("span");
    punchLbl.textContent = "PUNCH";
    const comboPips = doc.createElement("span");
    comboPips.className = "hb-atlan-combo-pips";
    for (let i = 0; i < 3; i += 1) {
      const pip = doc.createElement("div");
      pip.className = "hb-atlan-combo-pip";
      comboPips.appendChild(pip);
      this.atlanComboPips.push(pip);
    }
    punchRow.appendChild(punchKey);
    punchRow.appendChild(punchLbl);
    punchRow.appendChild(comboPips);

    const atlanLeftDiv = doc.createElement("div");
    atlanLeftDiv.className = "hb-atlan-strip-divider";

    const dodgeRow = doc.createElement("div");
    dodgeRow.className = "hb-atlan-control-row";
    const dodgeKey = doc.createElement("span");
    dodgeKey.className = "hb-prompt-inline";
    const dodgeLbl = doc.createElement("span");
    dodgeLbl.textContent = "DODGE";
    const dodgeState = doc.createElement("span");
    dodgeState.className = "hb-atlan-state-pill";
    dodgeState.textContent = "READY";
    dodgeRow.appendChild(dodgeKey);
    dodgeRow.appendChild(dodgeLbl);
    dodgeRow.appendChild(dodgeState);

    atlanLeft.appendChild(punchRow);
    atlanLeft.appendChild(atlanLeftDiv);
    atlanLeft.appendChild(dodgeRow);
    playingHud.appendChild(atlanLeft);

    this.atlanControlsLeftEl = atlanLeft;
    this.atlanPunchKeyEl = punchKey;
    this.atlanDodgeKeyEl = dodgeKey;
    this.atlanDodgeStateEl = dodgeState;

    // Dedicated Bottom-Right Compact Single-Row Atlan Heavy Strip (Wave 5 only, bottom: 24px)
    const atlanRight = doc.createElement("div");
    atlanRight.className = "hb-atlan-controls-right hb-hidden";
    atlanRight.dataset["atlanControlsRight"] = "true";

    const stompRow = doc.createElement("div");
    stompRow.className = "hb-atlan-control-row";
    const stompKey = doc.createElement("span");
    stompKey.className = "hb-prompt-inline";
    const stompLbl = doc.createElement("span");
    stompLbl.textContent = "STOMP";
    const stompState = doc.createElement("span");
    stompState.className = "hb-atlan-state-pill";
    stompState.textContent = "READY";
    stompRow.appendChild(stompKey);
    stompRow.appendChild(stompLbl);
    stompRow.appendChild(stompState);

    const atlanRightDiv = doc.createElement("div");
    atlanRightDiv.className = "hb-atlan-strip-divider";

    const finisherRow = doc.createElement("div");
    finisherRow.className = "hb-atlan-control-row";
    const finisherKey = doc.createElement("span");
    finisherKey.className = "hb-prompt-inline";
    const finisherLbl = doc.createElement("span");
    finisherLbl.textContent = "FINISHER";
    const finisherState = doc.createElement("span");
    finisherState.className = "hb-atlan-state-pill is-cooldown";
    finisherState.textContent = "0%";
    finisherRow.appendChild(finisherKey);
    finisherRow.appendChild(finisherLbl);
    finisherRow.appendChild(finisherState);

    atlanRight.appendChild(stompRow);
    atlanRight.appendChild(atlanRightDiv);
    atlanRight.appendChild(finisherRow);
    playingHud.appendChild(atlanRight);

    this.atlanControlsRightEl = atlanRight;
    this.atlanStompKeyEl = stompKey;
    this.atlanStompStateEl = stompState;
    this.atlanFinisherKeyEl = finisherKey;
    this.atlanFinisherLabelEl = finisherLbl;
    this.atlanFinisherStateEl = finisherState;

    // 3. Overlays & Menus (Title, Pause + Controls/Sliders, Sentinel Shrine, Weapon Wheel, Victory/Defeat)
    this.menus = new HellbreakerHudMenus(doc, stage, actions);

    // 4. Opaque Gothic Forged-Iron Loading Overlay (gates Title & Gameplay during Tier-1 streaming + shader warmup)
    const loadingOverlay = doc.createElement("div");
    loadingOverlay.className = "hb-overlay hb-overlay-loading hb-hidden";
    loadingOverlay.dataset["overlay"] = "loading";

    const loadingHeader = doc.createElement("div");
    loadingHeader.className = "hb-loading-header";
    const crestHost = doc.createElement("div");
    crestHost.className = "hb-brand-title";
    crestHost.appendChild(buildTitleCrestSvg(doc, GAME_TITLE));
    const subRow = doc.createElement("div");
    subRow.className = "hb-brand-sub-row";
    const ruleL = doc.createElement("span");
    ruleL.className = "hb-brand-rule";
    const subTxt = doc.createElement("span");
    subTxt.className = "hb-brand-sub";
    subTxt.textContent = "SENTINEL COURTYARD SIEGE";
    const ruleR = doc.createElement("span");
    ruleR.className = "hb-brand-rule";
    subRow.appendChild(ruleL);
    subRow.appendChild(subTxt);
    subRow.appendChild(ruleR);
    loadingHeader.appendChild(crestHost);
    loadingHeader.appendChild(subRow);

    const loadingCard = doc.createElement("div");
    loadingCard.className = "hb-loading-card";
    const loadingHead = doc.createElement("div");
    loadingHead.className = "hb-loading-head";
    const loadingStage = doc.createElement("div");
    loadingStage.className = "hb-loading-stage";
    loadingStage.dataset["loadingField"] = "stage";
    loadingStage.textContent = "FORGING SIEGE ARENA";
    const loadingPct = doc.createElement("span");
    loadingPct.className = "hb-loading-pct";
    loadingPct.dataset["loadingField"] = "pct";
    loadingPct.textContent = "0%";
    loadingHead.appendChild(loadingStage);
    loadingHead.appendChild(loadingPct);

    const loadingTrack = doc.createElement("div");
    loadingTrack.className = "hb-loading-track";
    const loadingBar = doc.createElement("div");
    loadingBar.className = "hb-loading-bar";
    loadingBar.dataset["loadingField"] = "bar";
    loadingTrack.appendChild(loadingBar);

    const loadingDetail = doc.createElement("div");
    loadingDetail.className = "hb-loading-detail";
    loadingDetail.dataset["loadingField"] = "detail";
    loadingDetail.textContent = "Preparing Sentinel Courtyard...";

    loadingCard.appendChild(loadingHead);
    loadingCard.appendChild(loadingTrack);
    loadingCard.appendChild(loadingDetail);

    const loadingHints = doc.createElement("div");
    loadingHints.className = "hb-loading-hints";
    loadingHints.dataset["loadingField"] = "hints";

    loadingOverlay.appendChild(loadingHeader);
    loadingOverlay.appendChild(loadingCard);
    loadingOverlay.appendChild(loadingHints);
    stage.appendChild(loadingOverlay);

    this.loadingOverlayEl = loadingOverlay;
    this.loadingStageEl = loadingStage;
    this.loadingPctEl = loadingPct;
    this.loadingBarEl = loadingBar;
    this.loadingDetailEl = loadingDetail;
    this.loadingHintsEl = loadingHints;

    container.appendChild(root);
    this.resize(container.clientWidth || LOGICAL_W, container.clientHeight || LOGICAL_H);
  }

  private buildChevronSvg(
    doc: Document,
    side: "left" | "right",
  ): { svg: Element; fillRect: Element; strokePoly: Element } {
    const isLeft = side === "left";
    const clipId = isLeft ? "hb-armor-chevron-clip" : "hb-health-chevron-clip";
    const trackColor = isLeft ? "#143A22" : "#142E4D";
    const fillColor = isLeft ? PALETTE.armorGreen : PALETTE.healthBlue;
    const outerPoints = isLeft
      ? "52,4 10,32 52,60 40,60 2,32 40,4"
      : "6,4 48,32 6,60 18,60 56,32 18,4";
    const pocketPoints = isLeft ? "54,10 18,32 54,54" : "4,10 40,32 4,54";

    const svg = createSvgElement(doc, "svg");
    setAttrs(svg, {
      class: isLeft ? "hb-chevron-svg hb-chevron-armor" : "hb-chevron-svg hb-chevron-health",
      viewBox: "0 0 58 64",
    });

    const defs = createSvgElement(doc, "defs");
    const clipPath = createSvgElement(doc, "clipPath");
    clipPath.setAttribute("id", clipId);
    const clipPoly = createSvgElement(doc, "polygon");
    clipPoly.setAttribute("points", outerPoints);
    clipPath.appendChild(clipPoly);
    defs.appendChild(clipPath);
    svg.appendChild(defs);

    const pocket = createSvgElement(doc, "polygon");
    setAttrs(pocket, { points: pocketPoints, fill: "rgba(7, 13, 14, 0.86)" });
    svg.appendChild(pocket);

    const track = createSvgElement(doc, "polygon");
    setAttrs(track, { points: outerPoints, fill: trackColor });
    svg.appendChild(track);

    const fillRect = createSvgElement(doc, "rect");
    setAttrs(fillRect, {
      x: "0",
      y: "4",
      width: "58",
      height: "56",
      fill: fillColor,
      "clip-path": `url(#${clipId})`,
    });
    svg.appendChild(fillRect);

    const strokePoly = createSvgElement(doc, "polygon");
    setAttrs(strokePoly, {
      points: outerPoints,
      fill: "none",
      stroke: fillColor,
      "stroke-width": "1.6",
    });
    svg.appendChild(strokePoly);

    if (isLeft) {
      const vest = createSvgElement(doc, "path");
      setAttrs(vest, {
        d: "M35 23 L41 21 L47 23 L46 33 L41 42 L36 33 Z",
        fill: PALETTE.armorGreen,
        stroke: "#070D0E",
        "stroke-width": "1.2",
      });
      svg.appendChild(vest);
    } else {
      const crossBg = createSvgElement(doc, "circle");
      setAttrs(crossBg, {
        cx: "18",
        cy: "32",
        r: "8.5",
        fill: "rgba(7, 13, 14, 0.9)",
        stroke: PALETTE.healthBlue,
        "stroke-width": "1.4",
      });
      const cross = createSvgElement(doc, "path");
      setAttrs(cross, {
        d: "M18 26.5 V37.5 M12.5 32 H23.5",
        stroke: "#90D4FF",
        "stroke-width": "2.6",
      });
      svg.appendChild(crossBg);
      svg.appendChild(cross);
    }

    return { svg, fillRect, strokePoly };
  }

  private renderPromptInto(
    parent: HTMLElement | null,
    inputMode: InputMode,
    xboxTokens: readonly InlineHintToken[],
    kbmKeys: readonly string[],
    sizePx = 20,
  ): void {
    const doc = this.doc;
    if (!doc || !parent) return;
    parent.textContent = "";
    if (inputMode === "gamepad") {
      appendInlineHintElements(doc, parent, xboxTokens, { sizePx, inline: true });
      return;
    }
    for (let i = 0; i < kbmKeys.length; i += 1) {
      if (i > 0) {
        const sep = doc.createElement("span");
        sep.textContent = "/";
        parent.appendChild(sep);
      }
      const key = doc.createElement("span");
      key.className = "hb-keycap";
      key.textContent = kbmKeys[i] ?? "";
      parent.appendChild(key);
    }
  }

  private rebuildCombatPrompts(inputMode: InputMode): void {
    const doc = this.doc;
    if (!doc) return;

    if (this.shieldPromptEl) {
      this.shieldPromptEl.textContent = "";
      const throwWrap = doc.createElement("span");
      throwWrap.className = "hb-prompt-inline";
      this.renderPromptInto(throwWrap, inputMode, [{ glyph: "LB" }], ["SHIFT"], 18);
      const throwLbl = doc.createElement("span");
      throwLbl.textContent = "THROW";
      throwWrap.appendChild(throwLbl);

      const blockWrap = doc.createElement("span");
      blockWrap.className = "hb-prompt-inline";
      this.renderPromptInto(blockWrap, inputMode, [{ glyph: "LT" }], ["RMB"], 18);
      const blockLbl = doc.createElement("span");
      blockLbl.textContent = "PARRY";
      blockWrap.appendChild(blockLbl);

      this.shieldPromptEl.appendChild(throwWrap);
      this.shieldPromptEl.appendChild(blockWrap);
    }

    this.renderPromptInto(this.meleePromptEl, inputMode, [{ glyph: "RB" }], ["F"], 18);
    this.renderPromptInto(this.variantPromptKeyEl, inputMode, [{ glyph: "X" }], ["R"], 18);
    this.renderPromptInto(this.wheelPromptKeyEl, inputMode, [{ glyph: "Y" }], ["Q"], 18);
    this.renderPromptInto(this.gloryKeyEl, inputMode, [{ glyph: "RB" }], ["F"], 20);
    this.renderPromptInto(this.shrinePromptKeyEl, inputMode, [{ glyph: "B" }], ["R"], 20);
    this.renderPromptInto(
      this.breachPromptKeyEl,
      inputMode,
      [{ glyph: "LT" }, "+", { glyph: "RT" }],
      ["RMB+LMB"],
      20,
    );
    this.renderPromptInto(this.atlanPunchKeyEl, inputMode, [{ glyph: "RT" }], ["LMB"], 18);
    this.renderPromptInto(this.atlanDodgeKeyEl, inputMode, [{ glyph: "A" }], ["SPACE"], 18);
    this.renderPromptInto(this.atlanStompKeyEl, inputMode, [{ glyph: "LB" }], ["SHIFT"], 18);
    this.renderPromptInto(this.atlanFinisherKeyEl, inputMode, [{ glyph: "RB" }], ["F"], 18);
  }

  sync(state: HellbreakerHudRenderState): void {
    this.render(state);
  }

  private updateLoadingOverlay(loading: HellbreakerLoadingState, inputMode: InputMode): void {
    const clamped = Math.max(
      0,
      Math.min(1, Number.isFinite(loading.progress) ? loading.progress : 0),
    );
    const pct = Math.round(clamped * 100);
    if (pct !== this.lastLoadingPct) {
      this.lastLoadingPct = pct;
      if (this.loadingPctEl) {
        this.loadingPctEl.textContent = `${String(pct)}%`;
      }
    }
    const scaleStr = clamped.toFixed(4);
    if (scaleStr !== this.lastLoadingScale) {
      this.lastLoadingScale = scaleStr;
      if (this.loadingBarEl) {
        this.loadingBarEl.style.transform = `scaleX(${scaleStr})`;
      }
    }
    if (loading.stageLabel !== this.lastLoadingStage) {
      this.lastLoadingStage = loading.stageLabel;
      if (this.loadingStageEl) {
        this.loadingStageEl.textContent = loading.stageLabel;
      }
    }
    if (loading.detailLabel !== this.lastLoadingDetail) {
      this.lastLoadingDetail = loading.detailLabel;
      if (this.loadingDetailEl) {
        this.loadingDetailEl.textContent = loading.detailLabel;
      }
    }
    if (this.loadingHintsEl && inputMode !== this.lastLoadingHintInputMode) {
      this.lastLoadingHintInputMode = inputMode;
      const doc = this.doc;
      if (doc) {
        this.loadingHintsEl.textContent = "";
        if (inputMode === "gamepad") {
          appendInlineHintElements(doc, this.loadingHintsEl, [{ glyph: "B" }, "Launcher"], {
            sizePx: 20,
            inline: true,
          });
        } else {
          const key = doc.createElement("span");
          key.className = "hb-keycap";
          key.textContent = "ESC";
          const lbl = doc.createElement("span");
          lbl.textContent = "RETURN TO LAUNCHER";
          this.loadingHintsEl.appendChild(key);
          this.loadingHintsEl.appendChild(lbl);
        }
      }
    }
  }

  render(state: HellbreakerHudRenderState): void {
    if (this.disposed || !this.root) return;

    const {
      snapshot,
      inputMode,
      pointerLocked,
      waveBannerText,
      waveBannerTimer,
      toastText,
      loadingState,
    } = state;
    const { mode, player, boss, atlan, currencies } = snapshot;

    // 0. Dedicated opaque loading screen overlay (gates all other HUD & modal layers)
    const isLoading = Boolean(loadingState?.active);
    if (this.lastLoadingVisible !== isLoading) {
      this.lastLoadingVisible = isLoading;
      this.loadingOverlayEl?.classList.toggle("hb-hidden", !isLoading);
      if (isLoading) {
        this.lastMode = null;
        this.playingHud?.classList.add("hb-hidden");
        this.menus?.hideAll();
        this.setVignettesZero();
      }
    }
    if (isLoading && loadingState) {
      this.root.dataset["inputMode"] = inputMode;
      this.updateLoadingOverlay(loadingState, inputMode);
      return;
    }

    // Input mode prompts rebuild (only on change)
    if (this.lastInputMode !== inputMode) {
      this.lastInputMode = inputMode;
      this.root.dataset["inputMode"] = inputMode;
      this.rebuildCombatPrompts(inputMode);
    }

    // Mode visibility (hide playingHud strictly whenever mode !== "playing")
    if (this.lastMode !== mode) {
      this.lastMode = mode;
      this.playingHud?.classList.toggle("hb-hidden", mode !== "playing");
    }

    // Track Atlan cockpit visor attribute on HUD root
    const atlanVisorOn = mode === "playing" && atlan.active;
    if (atlanVisorOn !== this.lastAtlanVisorOn) {
      this.lastAtlanVisorOn = atlanVisorOn;
      this.root.dataset["atlanVisor"] = atlanVisorOn ? "true" : "false";
    }

    // Track gate-breach transitions within the same run for zone-transition toast
    if (snapshot.worldRevision !== this.lastWorldRevision) {
      this.lastWorldRevision = snapshot.worldRevision;
      this.lastGate1Open = snapshot.zoneGate1Open;
      this.lastGate2Open = snapshot.zoneGate2Open;
      this.zoneTransitionToastText = "";
      this.zoneTransitionToastUntilSec = 0;
      this.clearCombatFeedback();
    } else {
      if (!this.lastGate1Open && snapshot.zoneGate1Open) {
        this.zoneTransitionToastText = "IRON SIEGE GATE BREACHED · SENTINEL COURTYARD";
        this.zoneTransitionToastUntilSec = snapshot.visualClockSec + ZONE_TRANSITION_TOAST_SEC;
      } else if (!this.lastGate2Open && snapshot.zoneGate2Open) {
        this.zoneTransitionToastText = "OBSIDIAN GATE UNSEALED · HELL CITADEL PIT";
        this.zoneTransitionToastUntilSec = snapshot.visualClockSec + ZONE_TRANSITION_TOAST_SEC;
      }
      this.lastGate1Open = snapshot.zoneGate1Open;
      this.lastGate2Open = snapshot.zoneGate2Open;
    }

    // Sync menus & overlays (Title, Pause/Controls/Sliders, Sentinel Shrine, Weapon Wheel, Outcome)
    this.menus?.sync(state);

    if (mode !== "playing") {
      this.setVignettesZero();
      return;
    }

    // Toggle infantry vs dedicated Atlan Mech Cockpit HUD isolation
    if (atlan.active !== this.lastAtlanActive) {
      this.lastAtlanActive = atlan.active;
      this.shieldClusterEl?.classList.toggle("hb-hidden", atlan.active);
      this.weaponClusterEl?.classList.toggle("hb-hidden", atlan.active);
      this.reticlePipsWrapEl?.classList.toggle("hb-hidden", atlan.active);
      this.atlanVisorFrameEl?.classList.toggle("hb-hidden", !atlan.active);
      this.atlanControlsLeftEl?.classList.toggle("hb-hidden", !atlan.active);
      this.atlanControlsRightEl?.classList.toggle("hb-hidden", !atlan.active);
      this.lastReticleStyle = null;
    }

    // --- 1. Top-Left Objective Tracker & Siege Zone Subtitle ---
    if (snapshot.activeZone !== this.lastActiveZone) {
      this.lastActiveZone = snapshot.activeZone;
      if (this.objectiveZoneEl) {
        this.objectiveZoneEl.dataset["siegeZone"] = snapshot.activeZone;
        this.objectiveZoneEl.textContent = SIEGE_ZONE_LABELS[snapshot.activeZone];
        this.objectiveZoneEl.classList.toggle("is-warfront", snapshot.activeZone === "warfront");
        this.objectiveZoneEl.classList.toggle("is-citadel", snapshot.activeZone === "citadel");
      }
    }

    const gate1Ready = snapshot.zoneGate1Breachable && !snapshot.zoneGate1Open;
    const objTitle = atlan.active
      ? "DESTROY THE HELL TITAN"
      : gate1Ready
        ? "BREACH IRON SIEGE GATE"
        : boss.active
          ? `VANQUISH ${boss.name.toUpperCase()}`
          : snapshot.wave === 3
            ? "PURGE THE LEADER WARBAND"
            : "SLAY THE SIEGE HORDE";
    if (objTitle !== this.lastObjectiveTitle) {
      this.lastObjectiveTitle = objTitle;
      if (this.objectiveTitleEl) this.objectiveTitleEl.textContent = objTitle;
    }

    const objSub = atlan.active
      ? `WAVE ${String(snapshot.wave)} / ${String(snapshot.totalWaves)} · ATLAN DUEL`
      : gate1Ready
        ? `WAVE ${String(snapshot.wave)} / ${String(snapshot.totalWaves)} · SHATTER GATE SEAL`
        : `WAVE ${String(snapshot.wave)} / ${String(snapshot.totalWaves)} · ${String(snapshot.enemiesRemaining)} REMAINING`;
    if (objSub !== this.lastObjectiveSub) {
      this.lastObjectiveSub = objSub;
      if (this.objectiveSubEl) this.objectiveSubEl.textContent = objSub;
    }

    if (snapshot.score !== this.lastScore) {
      this.lastScore = snapshot.score;
      if (this.scoreReadoutEl) this.scoreReadoutEl.textContent = `SCORE ${String(snapshot.score)}`;
    }
    if (snapshot.parriesCount !== this.lastParries) {
      this.lastParries = snapshot.parriesCount;
      if (this.parryReadoutEl) {
        this.parryReadoutEl.textContent = `PARRIES ${String(snapshot.parriesCount)}`;
      }
    }

    // --- 2. Top-Center 11-Dot Compass <-> Crimson Trapezoid Boss HP + Violet Stagger Bar ---
    if (boss.active !== this.lastBossActive) {
      this.lastBossActive = boss.active;
      this.compassEl?.classList.toggle("hb-hidden", boss.active);
      this.bossHudEl?.classList.toggle("hb-hidden", !boss.active);
    }

    if (boss.active) {
      const hpPct = Math.round(Math.max(0, Math.min(1, boss.hp / Math.max(1, boss.maxHp))) * 100);
      const stagPct = Math.round(
        Math.max(0, Math.min(1, boss.stagger / Math.max(1, boss.maxStagger))) * 100,
      );
      const bossNameUpper = boss.name.toUpperCase();
      const phaseLabel = boss.isTitan ? "TITAN" : `PHASE ${String(boss.phase)}`;
      const bossKey = `${bossNameUpper}|${String(hpPct)}|${String(stagPct)}|${phaseLabel}`;
      if (bossKey !== this.lastBossKey) {
        this.lastBossKey = bossKey;
        if (this.bossHpFillEl) this.bossHpFillEl.style.width = `${String(hpPct)}%`;
        if (this.bossStaggerFillEl) this.bossStaggerFillEl.style.width = `${String(stagPct)}%`;
        if (this.bossNameEl) this.bossNameEl.textContent = bossNameUpper;
        if (this.bossPhaseEl) this.bossPhaseEl.textContent = phaseLabel;
      }
    } else {
      const cardinal = yawToCardinal(player.yaw);
      const wp = snapshot.activeWaypoint;
      const targetPos = wp
        ? { x: wp.x, z: wp.z, kind: wp.kind }
        : snapshot.shrineAvailable
          ? { x: SENTINEL_SHRINE_POS.x, z: SENTINEL_SHRINE_POS.z, kind: "shrine" as const }
          : null;
      let blipPct = -1;
      let blipKind = "none";
      if (targetPos) {
        const dx = targetPos.x - player.x;
        const dz = targetPos.z - player.z;
        const worldAngle = Math.atan2(dx, dz);
        const rel = normalizeAngleRad(worldAngle - player.yaw);
        const norm = Math.max(-1, Math.min(1, rel / (Math.PI / 2)));
        blipPct = Math.round(50 + norm * 46);
        blipKind = targetPos.kind;
      }
      const compassKey = `${cardinal}|${blipKind}|${String(blipPct)}`;
      if (compassKey !== this.lastCompassKey) {
        this.lastCompassKey = compassKey;
        if (this.compassHeadingEl) this.compassHeadingEl.textContent = cardinal;
        if (this.compassBlipEl) {
          const showBlip = blipPct >= 0;
          this.compassBlipEl.classList.toggle("hb-hidden", !showBlip);
          if (showBlip) {
            this.compassBlipEl.style.left = `${String(blipPct)}%`;
            this.compassBlipEl.dataset["compassBlip"] = blipKind;
            this.compassBlipEl.classList.toggle("is-leader", blipKind === "leader");
            this.compassBlipEl.classList.toggle("is-boss", blipKind === "boss");
            this.compassBlipEl.classList.toggle("is-titan", blipKind === "titan");
          }
        }
      }
    }

    // --- 3. Wave 5 Atlan Finisher Meter & Cockpit Control Strips ---
    const atlanPct = atlan.active
      ? Math.round(
          Math.max(0, Math.min(1, atlan.specialCharge / Math.max(1, atlan.maxSpecialCharge))) * 100,
        )
      : 0;
    const stompReady = atlan.stompCooldown <= 0;
    const rocketReady = atlan.specialCharge >= 50;
    const dodgeEvading = atlan.dodgeWindowTimer > 0;
    const dodgeReady = atlan.dodgeCooldown <= 0;
    const dodgeState = dodgeEvading ? "E" : dodgeReady ? "R" : "C";
    const atlanKey = atlan.active
      ? `1|${String(atlanPct)}|${atlan.finisherReady ? "1" : "0"}|${rocketReady ? "1" : "0"}|${stompReady ? "1" : "0"}|${String(atlan.comboStep)}|${dodgeState}`
      : "0";
    if (atlanKey !== this.lastAtlanKey) {
      this.lastAtlanKey = atlanKey;
      this.atlanMeterEl?.classList.toggle("hb-hidden", !atlan.active);
      if (atlan.active) {
        this.atlanMeterEl?.classList.toggle("is-ready", atlan.finisherReady);
        if (this.atlanMeterLblEl) {
          this.atlanMeterLblEl.textContent = atlan.finisherReady
            ? "PALM FINISHER READY"
            : rocketReady
              ? "ROCKET PUNCH READY"
              : "ATLAN FINISHER";
        }
        if (this.atlanPctEl) this.atlanPctEl.textContent = `${String(atlanPct)}%`;
        if (this.atlanFillEl) this.atlanFillEl.style.width = `${String(atlanPct)}%`;

        for (let i = 0; i < this.atlanComboPips.length; i += 1) {
          this.atlanComboPips[i]?.classList.toggle("is-active", i < atlan.comboStep);
        }
        if (this.atlanDodgeStateEl) {
          this.atlanDodgeStateEl.textContent = dodgeEvading
            ? "EVADE"
            : dodgeReady
              ? "READY"
              : "COOLING";
          this.atlanDodgeStateEl.classList.toggle("is-evade", dodgeEvading);
          this.atlanDodgeStateEl.classList.toggle("is-cooldown", !dodgeEvading && !dodgeReady);
        }
        if (this.atlanStompStateEl) {
          this.atlanStompStateEl.textContent = stompReady ? "READY" : "COOLING";
          this.atlanStompStateEl.classList.toggle("is-ready", stompReady);
          this.atlanStompStateEl.classList.toggle("is-cooldown", !stompReady);
        }
        if (this.atlanFinisherLabelEl) {
          this.atlanFinisherLabelEl.textContent = atlan.finisherReady
            ? "PALM FINISHER"
            : "FINISHER";
        }
        if (this.atlanFinisherStateEl) {
          this.atlanFinisherStateEl.textContent = atlan.finisherReady
            ? "READY"
            : rocketReady
              ? "50%+"
              : `${String(atlanPct)}%`;
          this.atlanFinisherStateEl.classList.toggle(
            "is-ready",
            atlan.finisherReady || rocketReady,
          );
          this.atlanFinisherStateEl.classList.toggle(
            "is-cooldown",
            !atlan.finisherReady && !rocketReady,
          );
        }
      }
    }

    // --- 4. Top-Right Currencies & Life Sigils ---
    const currencyKey = `${String(currencies.gold)}|${String(currencies.rubies)}|${String(currencies.wraithstones)}|${String(currencies.lifeSigils)}/${String(currencies.maxLifeSigils)}`;
    if (currencyKey !== this.lastCurrencyKey) {
      this.lastCurrencyKey = currencyKey;
      if (this.goldValEl) this.goldValEl.textContent = String(currencies.gold);
      if (this.rubyValEl) this.rubyValEl.textContent = String(currencies.rubies);
      if (this.wraithValEl) this.wraithValEl.textContent = String(currencies.wraithstones);
      if (this.sigilValEl) {
        this.sigilValEl.textContent = `${String(currencies.lifeSigils)}/${String(currencies.maxLifeSigils)}`;
      }
    }

    // --- 5. Ephemeral Banners, Pointer Hint & Shrine Prompt ---
    const bannerKey =
      !snapshot.weaponWheelOpen && waveBannerText && waveBannerTimer > 0 ? waveBannerText : "";
    if (bannerKey !== this.lastWaveBannerKey) {
      this.lastWaveBannerKey = bannerKey;
      if (this.waveBannerEl) {
        this.waveBannerEl.classList.toggle("hb-hidden", bannerKey.length === 0);
        if (bannerKey.length > 0) this.waveBannerEl.textContent = bannerKey;
      }
    }
    const activeZoneToast =
      this.zoneTransitionToastText.length > 0 &&
      snapshot.visualClockSec < this.zoneTransitionToastUntilSec
        ? this.zoneTransitionToastText
        : "";
    const toastKey = snapshot.weaponWheelOpen ? "" : (toastText ?? activeZoneToast);
    if (toastKey !== this.lastToastKey) {
      this.lastToastKey = toastKey;
      if (this.toastEl) {
        this.toastEl.classList.toggle("hb-hidden", toastKey.length === 0);
        if (toastKey.length > 0) this.toastEl.textContent = toastKey;
      }
    }

    const showPtrHint =
      inputMode === "keyboard-mouse" && !pointerLocked && !snapshot.weaponWheelOpen;
    if (showPtrHint !== this.lastPointerHintVisible) {
      this.lastPointerHintVisible = showPtrHint;
      this.pointerHintEl?.classList.toggle("hb-hidden", !showPtrHint);
    }

    const showBreachPrompt = gate1Ready && !snapshot.weaponWheelOpen && !atlan.active;
    if (showBreachPrompt !== this.lastBreachPromptVisible) {
      this.lastBreachPromptVisible = showBreachPrompt;
      this.breachPromptEl?.classList.toggle("hb-hidden", !showBreachPrompt);
    }

    const showShrinePrompt =
      snapshot.shrineAvailable &&
      snapshot.shrineNearPlayer &&
      !snapshot.weaponWheelOpen &&
      !showBreachPrompt &&
      !atlan.active;
    if (showShrinePrompt !== this.lastShrinePromptVisible) {
      this.lastShrinePromptVisible = showShrinePrompt;
      this.shrinePromptEl?.classList.toggle("hb-hidden", !showShrinePrompt);
    }

    // --- 6. Bottom-Center Survival Cluster (Armor & Health Chevrons + Slayer Portrait) ---
    const activeHp = atlan.active ? atlan.hullHp : player.hp;
    const activeMaxHp = atlan.active ? atlan.maxHullHp : player.maxHp;
    const hpInt = Math.max(0, Math.ceil(activeHp));
    const maxHp = Math.max(1, activeMaxHp);
    if (hpInt !== this.lastHp || maxHp !== this.lastMaxHp) {
      this.lastHp = hpInt;
      this.lastMaxHp = maxHp;
      const ratio = Math.max(0, Math.min(1, activeHp / maxHp));
      const fillH = Math.round(56 * ratio);
      const fillY = 60 - fillH;
      const isCrit = atlan.active ? ratio <= 0.25 : hpInt <= 25;
      const color = isCrit ? "#FF3B3B" : PALETTE.healthBlue;
      if (this.healthNumEl) {
        this.healthNumEl.textContent = String(hpInt);
        this.healthNumEl.classList.toggle("is-critical", isCrit);
      }
      if (this.healthFillRect) {
        this.healthFillRect.setAttribute("y", String(fillY));
        this.healthFillRect.setAttribute("height", String(fillH));
        this.healthFillRect.setAttribute("fill", color);
      }
      if (this.healthChevronStroke) {
        this.healthChevronStroke.setAttribute("stroke", color);
      }
    }

    const armorInt = Math.max(0, Math.ceil(player.armor));
    const maxArmor = Math.max(1, player.maxArmor);
    if (armorInt !== this.lastArmor || maxArmor !== this.lastMaxArmor) {
      this.lastArmor = armorInt;
      this.lastMaxArmor = maxArmor;
      const ratio = Math.max(0, Math.min(1, player.armor / maxArmor));
      const fillH = Math.round(56 * ratio);
      const fillY = 60 - fillH;
      if (this.armorNumEl) this.armorNumEl.textContent = String(armorInt);
      if (this.armorFillRect) {
        this.armorFillRect.setAttribute("y", String(fillY));
        this.armorFillRect.setAttribute("height", String(fillH));
      }
    }

    if (player.portraitMood !== this.lastMood) {
      this.lastMood = player.portraitMood;
      this.portraitSvg?.setAttribute("data-portrait-mood", player.portraitMood);
      for (const [mood, layer] of this.portraitMoodLayers) {
        layer.setAttribute("display", mood === player.portraitMood ? "inline" : "none");
      }
    }

    // --- 7. Bottom-Left Shield Saw Dial, 6 Retractable Teeth, Charge Cue & Active Rune ---
    const shieldPct = Math.round(
      Math.max(0, Math.min(1, player.shieldHp / Math.max(1, player.maxShieldHp))) * 100,
    );
    const parryActive = player.parryFlashTimer > 0;
    if (
      shieldPct !== this.lastShieldPct ||
      player.shieldState !== this.lastShieldState ||
      parryActive !== this.lastParryActive
    ) {
      this.lastShieldPct = shieldPct;
      this.lastShieldState = player.shieldState;
      this.lastParryActive = parryActive;

      if (this.shieldArcEl) {
        const dashOffset = SHIELD_ARC_CIRCUMFERENCE * (1 - shieldPct / 100);
        this.shieldArcEl.setAttribute("stroke-dashoffset", dashOffset.toFixed(2));
        const arcColor = parryActive
          ? PALETTE.parryGreenCore
          : player.shieldState === "guard-broken"
            ? "#FF4D4D"
            : player.shieldState === "charging"
              ? PALETTE.focusEmber
              : PALETTE.shieldCyan;
        this.shieldArcEl.setAttribute("stroke", arcColor);
      }
      if (this.shieldTeethGroup) {
        const retracted = isShieldRetracted(player.shieldState);
        this.shieldTeethGroup.setAttribute("data-retracted", retracted ? "true" : "false");
        this.shieldTeethGroup.classList.toggle("is-retracted", retracted);
      }
      if (this.shieldStatusEl) {
        this.shieldStatusEl.textContent = shieldStateLabel(player.shieldState, parryActive);
        this.shieldStatusEl.classList.toggle("is-parry", parryActive);
        this.shieldStatusEl.classList.toggle(
          "is-charge",
          !parryActive && player.shieldState === "charging",
        );
        this.shieldStatusEl.classList.toggle("is-broken", player.shieldState === "guard-broken");
      }
      this.reticleParryRing?.classList.toggle("is-active", parryActive);
      this.parryVignette?.classList.toggle("is-active", parryActive);
    }

    const chargeReady = player.shieldCharge.cooldown <= 0 && player.shieldState !== "guard-broken";
    const chargeKey = player.shieldCharge.active ? "A" : chargeReady ? "R" : "C";
    if (chargeKey !== this.lastShieldChargeKey) {
      this.lastShieldChargeKey = chargeKey;
      if (this.shieldChargeBadgeEl) {
        this.shieldChargeBadgeEl.dataset["shieldChargeReady"] = chargeReady ? "true" : "false";
        this.shieldChargeBadgeEl.classList.toggle(
          "is-cooldown",
          !chargeReady && !player.shieldCharge.active,
        );
        this.shieldChargeBadgeEl.textContent = player.shieldCharge.active
          ? "RUSHING"
          : chargeReady
            ? "CHARGE"
            : "COOLING";
      }
    }

    const runeCooling = player.runeCooldownTimer > 0;
    const runeKey = `${player.equippedRune}|${runeCooling ? "1" : "0"}`;
    if (runeKey !== this.lastRuneKey) {
      this.lastRuneKey = runeKey;
      if (this.shieldRuneBadgeEl) {
        this.shieldRuneBadgeEl.dataset["shieldRune"] = player.equippedRune;
        this.shieldRuneBadgeEl.classList.toggle("is-cooldown", runeCooling);
      }
      if (this.lastEquippedRune !== player.equippedRune) {
        this.lastEquippedRune = player.equippedRune;
        if (this.shieldRuneIconHost && this.doc) {
          this.shieldRuneIconHost.textContent = "";
          this.shieldRuneIconHost.appendChild(
            buildShieldRuneIconSvg(this.doc, player.equippedRune, { size: 18 }),
          );
        }
        if (this.shieldRuneNameEl) {
          this.shieldRuneNameEl.textContent =
            SHIELD_RUNE_DEFS[player.equippedRune].name.toUpperCase();
        }
      }
    }

    // --- 8. Bottom-Right Melee Pips, Active Melee & Active Weapon Silhouette ---
    const maxCharges = Math.max(1, Math.min(4, Math.floor(player.maxMeleeCharges)));
    const charges = Math.max(0, Math.min(maxCharges, Math.floor(player.meleeCharges)));
    if (charges !== this.lastMeleeCharges || maxCharges !== this.lastMaxMeleeCharges) {
      this.lastMeleeCharges = charges;
      this.lastMaxMeleeCharges = maxCharges;
      if (this.meleeCountEl) this.meleeCountEl.textContent = String(charges);
      for (let i = 0; i < 4; i += 1) {
        const visible = i < maxCharges;
        const filled = i < charges;
        this.reticlePips[i]?.classList.toggle("hb-hidden", !visible);
        this.reticlePips[i]?.classList.toggle("is-filled", filled);
        this.meleePips[i]?.classList.toggle("hb-hidden", !visible);
        this.meleePips[i]?.classList.toggle("is-filled", filled);
      }
    }

    const rechargePct =
      charges >= maxCharges
        ? 100
        : Math.round(Math.max(0, Math.min(1, player.meleeRechargeProgress)) * 100);
    if (rechargePct !== this.lastMeleeRechargePct) {
      this.lastMeleeRechargePct = rechargePct;
      if (this.meleeRechargeFill) {
        this.meleeRechargeFill.style.width = `${String(rechargePct)}%`;
      }
    }

    if (player.equippedMelee !== this.lastEquippedMelee) {
      this.lastEquippedMelee = player.equippedMelee;
      if (this.meleeIconHost && this.doc) {
        this.meleeIconHost.textContent = "";
        this.meleeIconHost.appendChild(
          buildMeleeSilhouetteSvg(this.doc, player.equippedMelee, { size: 24 }),
        );
      }
      if (this.meleeLabelEl) {
        this.meleeLabelEl.textContent = MELEE_DEFS[player.equippedMelee].name.toUpperCase();
      }
    }

    if (player.equippedWeapon !== this.lastEquippedWeapon) {
      this.lastEquippedWeapon = player.equippedWeapon;
      const def = WEAPON_DEFS[player.equippedWeapon];
      if (this.gunSilhouetteHost && this.doc) {
        this.gunSilhouetteHost.textContent = "";
        this.gunSilhouetteHost.appendChild(
          buildWeaponSilhouetteSvg(this.doc, player.equippedWeapon, { width: 78, height: 24 }),
        );
      }
      if (this.gunNameEl) {
        this.gunNameEl.textContent = def.name.toUpperCase();
      }
      this.variantPromptWrap?.classList.toggle("hb-hidden", def.variantPair === null);
    }

    const ammoPool = getAmmoForWeapon(player.ammo, player.equippedWeapon);
    const ammoCurr = Math.max(0, Math.floor(ammoPool.current));
    const ammoMax = Math.max(1, Math.floor(ammoPool.max));
    if (ammoCurr !== this.lastAmmoCurrent || ammoMax !== this.lastAmmoMax) {
      this.lastAmmoCurrent = ammoCurr;
      this.lastAmmoMax = ammoMax;
      if (this.ammoCountEl) {
        this.ammoCountEl.textContent = String(ammoCurr);
        this.ammoCountEl.classList.toggle("is-empty", ammoCurr === 0);
        this.ammoCountEl.classList.toggle(
          "is-low",
          ammoCurr > 0 && ammoCurr <= Math.ceil(ammoMax * 0.25),
        );
      }
    }

    // --- 9. Center Weapon-Class Reticle, Hit/Kill Markers & Purple Glory Strike Lock ---
    const reticleStyle = WEAPON_DEFS[player.equippedWeapon].reticle;
    if (reticleStyle !== this.lastReticleStyle) {
      this.lastReticleStyle = reticleStyle;
      if (this.reticleEl) {
        this.reticleEl.dataset["reticleStyle"] = atlan.active ? "atlan-mech" : reticleStyle;
      }
      const showArcs = !atlan.active && reticleStyle === "shotgun-arcs";
      this.reticleArcLeft?.classList.toggle("hb-hidden", !showArcs);
      this.reticleArcRight?.classList.toggle("hb-hidden", !showArcs);
      this.reticlePlasmaSvg?.classList.toggle(
        "hb-hidden",
        atlan.active || reticleStyle !== "plasma-ring",
      );
      this.reticleChevronSvg?.classList.toggle(
        "hb-hidden",
        atlan.active || reticleStyle !== "precision-chevron",
      );
      this.reticleBfcSvg?.classList.toggle(
        "hb-hidden",
        atlan.active || reticleStyle !== "bfc-halo",
      );
    }

    const recoil = Math.max(player.weaponRecoil, player.shotgunRecoil);
    const spreadPx = Math.round(14 + Math.max(0, recoil) * 18 + (player.sprinting ? 4 : 0));
    if (spreadPx !== this.lastReticleSpreadPx) {
      this.lastReticleSpreadPx = spreadPx;
      if (this.reticleArcLeft) this.reticleArcLeft.style.left = `${String(-(spreadPx + 10))}px`;
      if (this.reticleArcRight) this.reticleArcRight.style.left = `${String(spreadPx)}px`;
    }

    const chainCharged = player.chainshotParryCharged || player.chainshotCharge >= 0.95;
    const plasmaHot = player.acceleratorHeat >= 0.65;
    const specialKey = `${chainCharged ? "1" : "0"}|${plasmaHot ? "1" : "0"}|${player.impalerEmpowered ? "1" : "0"}`;
    if (specialKey !== this.lastReticleSpecialKey) {
      this.lastReticleSpecialKey = specialKey;
      this.reticleArcLeft?.classList.toggle("is-charged", chainCharged);
      this.reticleArcRight?.classList.toggle("is-charged", chainCharged);
      this.reticlePlasmaRingPath?.setAttribute(
        "stroke",
        plasmaHot ? PALETTE.superheatAmber : PALETTE.plasmaBlue,
      );
      this.reticleChevronPath?.setAttribute(
        "stroke",
        player.impalerEmpowered ? PALETTE.moraleGold : "#E6F8FC",
      );
    }

    const hitState: "none" | "hit" | "kill" =
      player.killMarkerTimer > 0 ? "kill" : player.hitMarkerTimer > 0 ? "hit" : "none";
    if (hitState !== this.lastHitState) {
      this.lastHitState = hitState;
      this.reticleHitSvg?.classList.toggle("is-active", hitState !== "none");
      const stroke = hitState === "kill" ? "#FF3B3B" : "#FFFFFF";
      this.reticleHitLine1?.setAttribute("stroke", stroke);
      this.reticleHitLine2?.setAttribute("stroke", stroke);
    }

    const gloryLocked =
      player.gloryLockTargetId !== null && !snapshot.weaponWheelOpen && !atlan.active;
    if (gloryLocked !== this.lastGloryLockVisible) {
      this.lastGloryLockVisible = gloryLocked;
      this.gloryLockEl?.classList.toggle("hb-hidden", !gloryLocked);
    }

    // --- 10. Screen-Edge Directional Damage & Low-HP Vignettes ---
    const lowHp = hpInt > 0 && (atlan.active ? activeHp / maxHp <= 0.25 : hpInt <= 25);
    if (lowHp !== this.lastLowHp) {
      this.lastLowHp = lowHp;
      this.lowHpVignette?.classList.toggle("is-active", lowHp);
    }

    const dmgAlpha =
      player.damageFlashTimer > 0
        ? Math.min(0.75, Math.round(player.damageFlashTimer * 20) / 10)
        : 0;
    const dirBucket = Math.round((player.damageDirectionRad / Math.PI) * 4);
    const dmgKey = dmgAlpha > 0 ? `${dmgAlpha.toFixed(2)}|${String(dirBucket)}` : "0";
    if (dmgKey !== this.lastDamageKey) {
      this.lastDamageKey = dmgKey;
      if (this.damageVignette) {
        if (dmgAlpha <= 0) {
          this.damageVignette.style.opacity = "0";
        } else {
          const cx = Math.round(50 + Math.sin(player.damageDirectionRad) * 44);
          const cy = Math.round(50 - Math.cos(player.damageDirectionRad) * 44);
          this.damageVignette.style.background = `radial-gradient(circle at ${String(cx)}% ${String(cy)}%, rgba(210, 22, 26, 0.56) 0%, rgba(125, 17, 17, 0.12) 48%, transparent 72%)`;
          this.damageVignette.style.opacity = String(dmgAlpha);
        }
      }
    }

    // --- 11. Pickup Collection Feedback & Incoming Green-Surge Directional Threat Cue ---
    this.consumeRecentEvents(state.recentEvents, snapshot.visualClockSec);
    this.updatePickupFeedback(snapshot.visualClockSec, snapshot.weaponWheelOpen);
    this.updateGreenThreatCue(snapshot);
  }

  private consumeRecentEvents(
    recentEvents: HellbreakerHudRenderState["recentEvents"],
    visualClockSec: number,
  ): void {
    if (!recentEvents || recentEvents.length === 0) return;

    let bestPickupKind: PickupKind | null = null;
    let bestPickupAmount = 0;
    let bestPickupPriority = -1;

    for (let i = 0; i < recentEvents.length; i += 1) {
      const ev = recentEvents[i];
      if (!ev) continue;
      if (ev.kind === "pickup-collected") {
        const prio = pickupPriority(ev.pickupKind);
        if (bestPickupKind === ev.pickupKind) {
          bestPickupAmount += ev.amount;
        } else if (prio >= bestPickupPriority) {
          bestPickupKind = ev.pickupKind;
          bestPickupAmount = ev.amount;
          bestPickupPriority = prio;
        }
      } else if (ev.kind === "enemy-telegraph-green") {
        this.recentGreenTelegraphX = ev.position.x;
        this.recentGreenTelegraphZ = ev.position.z;
        this.recentGreenTelegraphStartSec = visualClockSec;
        this.recentGreenTelegraphUntilSec = visualClockSec + GREEN_TELEGRAPH_HOLD_SEC;
      }
    }

    if (bestPickupKind !== null) {
      this.pickupFlashKind = bestPickupKind;
      this.pickupFlashText = formatPickupDelta(bestPickupKind, bestPickupAmount);
      this.pickupFlashStartSec = visualClockSec;
    }
  }

  private updatePickupFeedback(visualClockSec: number, suppressed: boolean): void {
    if (this.pickupFlashKind !== null) {
      const elapsed = visualClockSec - this.pickupFlashStartSec;
      if (elapsed < 0 || elapsed >= PICKUP_DELTA_SEC) {
        this.pickupFlashKind = null;
        this.pickupFlashText = "";
        this.pickupFlashStartSec = -1;
      }
    }

    const activeKind = this.pickupFlashKind;
    const age = activeKind !== null ? visualClockSec - this.pickupFlashStartSec : PICKUP_DELTA_SEC;
    const tone = activeKind !== null && !suppressed ? pickupToneForKind(activeKind) : null;

    // 1. Subtle screen-edge pickup vignette tint
    let vigOpacity = 0;
    if (tone !== null && age < PICKUP_VIGNETTE_SEC) {
      vigOpacity =
        age < 0.12
          ? 1
          : Math.max(0, Math.round((1 - (age - 0.12) / (PICKUP_VIGNETTE_SEC - 0.12)) * 10) / 10);
    }
    const vigKey = tone !== null && vigOpacity > 0 ? `${tone}|${vigOpacity.toFixed(1)}` : "0";
    if (vigKey !== this.lastPickupVignetteKey) {
      this.lastPickupVignetteKey = vigKey;
      if (this.pickupVignette) {
        if (tone === null || vigOpacity <= 0) {
          this.pickupVignette.style.opacity = "0";
          this.pickupVignette.dataset["pickupTone"] = "none";
          for (const t of PICKUP_TONE_CLASSES) {
            this.pickupVignette.classList.remove(`is-${t}`);
          }
        } else {
          this.pickupVignette.dataset["pickupTone"] = tone;
          for (const t of PICKUP_TONE_CLASSES) {
            this.pickupVignette.classList.toggle(`is-${t}`, t === tone);
          }
          this.pickupVignette.style.opacity = String(vigOpacity);
        }
      }
    }

    // 2. Tactile stat pill / chevron pulse
    const pulseKey = tone !== null && age < PICKUP_PULSE_SEC ? tone : "";
    if (pulseKey !== this.lastPickupPulseKey) {
      this.lastPickupPulseKey = pulseKey;
      const pulseHealth = pulseKey === "health" || pulseKey === "essence";
      const pulseArmor = pulseKey === "armor" || pulseKey === "essence";
      const pulseAmmo = pulseKey === "shells" || pulseKey === "ammo";
      this.healthNumEl?.classList.toggle("is-pickup-pulse", pulseHealth);
      this.healthChevronSvg?.classList.toggle("is-pickup-pulse", pulseHealth);
      this.armorNumEl?.classList.toggle("is-pickup-pulse", pulseArmor);
      this.armorChevronSvg?.classList.toggle("is-pickup-pulse", pulseArmor);
      this.ammoCountEl?.classList.toggle("is-pickup-pulse", pulseAmmo);
      this.goldItemEl?.classList.toggle("is-pickup-pulse", pulseKey === "gold");
      this.rubyItemEl?.classList.toggle("is-pickup-pulse", pulseKey === "ruby");
      this.wraithItemEl?.classList.toggle("is-pickup-pulse", pulseKey === "wraithstone");
      this.sigilItemEl?.classList.toggle("is-pickup-pulse", pulseKey === "sigil");
    }

    // 3. Floating +DELTA pickup readout badge
    let deltaOpacity = 0;
    let risePx = 0;
    if (tone !== null && age < PICKUP_DELTA_SEC && this.pickupFlashText.length > 0) {
      const progress = Math.max(0, Math.min(1, age / PICKUP_DELTA_SEC));
      risePx = Math.round(progress * 14);
      deltaOpacity =
        progress < 0.65 ? 1 : Math.max(0, Math.round((1 - (progress - 0.65) / 0.35) * 10) / 10);
    }
    const deltaKey =
      tone !== null && deltaOpacity > 0
        ? `${tone}|${this.pickupFlashText}|${String(risePx)}|${deltaOpacity.toFixed(1)}`
        : "0";
    if (deltaKey !== this.lastPickupDeltaKey) {
      this.lastPickupDeltaKey = deltaKey;
      if (this.pickupDeltaEl) {
        if (tone === null || deltaOpacity <= 0) {
          this.pickupDeltaEl.classList.add("hb-hidden");
          this.pickupDeltaEl.dataset["pickupTone"] = "none";
          for (const t of PICKUP_TONE_CLASSES) {
            this.pickupDeltaEl.classList.remove(`is-${t}`);
          }
        } else {
          this.pickupDeltaEl.classList.remove("hb-hidden");
          this.pickupDeltaEl.dataset["pickupTone"] = tone;
          for (const t of PICKUP_TONE_CLASSES) {
            this.pickupDeltaEl.classList.toggle(`is-${t}`, t === tone);
          }
          this.pickupDeltaEl.textContent = this.pickupFlashText;
          this.pickupDeltaEl.style.transform = `translate(-50%, -${String(risePx)}px)`;
          this.pickupDeltaEl.style.opacity = String(deltaOpacity);
        }
      }
    }
  }

  private updateGreenThreatCue(snapshot: SimSnapshot): void {
    let side: GreenThreatSide = "none";
    let imminent = false;

    if (!snapshot.weaponWheelOpen) {
      const { player, projectiles, enemies, visualClockSec } = snapshot;
      let bestUrgency = -Infinity;
      let bestRel = 0;

      for (let i = 0; i < projectiles.length; i += 1) {
        const proj = projectiles[i];
        if (!proj || proj.kind !== "green-surge" || proj.fromPlayer || proj.life <= 0) continue;
        const dx = proj.x - player.x;
        const dz = proj.z - player.z;
        const dist = Math.hypot(dx, dz);
        if (dist > GREEN_PROJECTILE_THREAT_RANGE) continue;
        const speedSq = proj.vx * proj.vx + proj.vz * proj.vz;
        if (speedSq > 0.01 && dist > 1.5) {
          const toPlayerDot = proj.vx * -dx + proj.vz * -dz;
          if (toPlayerDot <= 0) continue;
        }
        const urgency = 100 - dist * 5;
        if (urgency > bestUrgency) {
          bestUrgency = urgency;
          bestRel = normalizeAngleRad(Math.atan2(dx, dz) - player.yaw);
          imminent = dist <= 6.5;
        }
      }

      for (let i = 0; i < enemies.length; i += 1) {
        const enemy = enemies[i];
        if (!enemy || enemy.aiState !== "windup-green" || enemy.hp <= 0) continue;
        const dx = enemy.x - player.x;
        const dz = enemy.z - player.z;
        const dist = Math.hypot(dx, dz);
        if (dist > GREEN_ENEMY_THREAT_RANGE) continue;
        const rel = normalizeAngleRad(Math.atan2(dx, dz) - player.yaw);
        if (dist > 8.0 && Math.abs(rel) > GREEN_ENEMY_FOV_MAX_RAD) continue;
        const urgency = 60 - dist * 2;
        if (urgency > bestUrgency) {
          bestUrgency = urgency;
          bestRel = rel;
          imminent = enemy.stateTimer <= 0.25 || dist <= 5.5;
        }
      }

      if (
        bestUrgency === -Infinity &&
        this.recentGreenTelegraphUntilSec > 0 &&
        visualClockSec >= this.recentGreenTelegraphStartSec &&
        visualClockSec < this.recentGreenTelegraphUntilSec
      ) {
        const dx = this.recentGreenTelegraphX - player.x;
        const dz = this.recentGreenTelegraphZ - player.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= GREEN_ENEMY_THREAT_RANGE) {
          bestUrgency = 40;
          bestRel = normalizeAngleRad(Math.atan2(dx, dz) - player.yaw);
          imminent = dist <= 6.5;
        }
      } else if (
        this.recentGreenTelegraphUntilSec > 0 &&
        (visualClockSec < this.recentGreenTelegraphStartSec ||
          visualClockSec >= this.recentGreenTelegraphUntilSec)
      ) {
        this.recentGreenTelegraphStartSec = -1;
        this.recentGreenTelegraphUntilSec = -1;
      }

      if (bestUrgency > -Infinity) {
        if (Math.abs(bestRel) <= GREEN_THREAT_CENTER_ANGLE_RAD) {
          side = "center";
        } else {
          side = bestRel < 0 ? "left" : "right";
        }
      }
    }

    const threatKey = side === "none" ? "none" : `${side}|${imminent ? "1" : "0"}`;
    if (threatKey !== this.lastGreenThreatKey) {
      this.lastGreenThreatKey = threatKey;
      if (this.greenThreatEl) {
        this.greenThreatEl.classList.toggle("hb-hidden", side === "none");
        this.greenThreatEl.dataset["greenThreat"] = side;
        this.greenThreatEl.classList.toggle("is-center", side === "center");
        this.greenThreatEl.classList.toggle("is-left", side === "left");
        this.greenThreatEl.classList.toggle("is-right", side === "right");
        this.greenThreatEl.classList.toggle("is-imminent", side !== "none" && imminent);
      }
      this.greenThreatCenterGroup?.classList.toggle("hb-hidden", side !== "center");
      this.greenThreatLeftGroup?.classList.toggle("hb-hidden", side !== "left");
      this.greenThreatRightGroup?.classList.toggle("hb-hidden", side !== "right");
    }
  }

  private clearCombatFeedback(): void {
    this.pickupFlashKind = null;
    this.pickupFlashText = "";
    this.pickupFlashStartSec = -1;
    this.recentGreenTelegraphStartSec = -1;
    this.recentGreenTelegraphUntilSec = -1;

    if (this.lastPickupVignetteKey !== "0") {
      this.lastPickupVignetteKey = "0";
      if (this.pickupVignette) {
        this.pickupVignette.style.opacity = "0";
        this.pickupVignette.dataset["pickupTone"] = "none";
        for (const t of PICKUP_TONE_CLASSES) {
          this.pickupVignette.classList.remove(`is-${t}`);
        }
      }
    }
    if (this.lastPickupPulseKey !== "") {
      this.lastPickupPulseKey = "";
      this.healthNumEl?.classList.remove("is-pickup-pulse");
      this.healthChevronSvg?.classList.remove("is-pickup-pulse");
      this.armorNumEl?.classList.remove("is-pickup-pulse");
      this.armorChevronSvg?.classList.remove("is-pickup-pulse");
      this.ammoCountEl?.classList.remove("is-pickup-pulse");
      this.goldItemEl?.classList.remove("is-pickup-pulse");
      this.rubyItemEl?.classList.remove("is-pickup-pulse");
      this.wraithItemEl?.classList.remove("is-pickup-pulse");
      this.sigilItemEl?.classList.remove("is-pickup-pulse");
    }
    if (this.lastPickupDeltaKey !== "0") {
      this.lastPickupDeltaKey = "0";
      if (this.pickupDeltaEl) {
        this.pickupDeltaEl.classList.add("hb-hidden");
        this.pickupDeltaEl.dataset["pickupTone"] = "none";
        for (const t of PICKUP_TONE_CLASSES) {
          this.pickupDeltaEl.classList.remove(`is-${t}`);
        }
      }
    }
    if (this.lastGreenThreatKey !== "none") {
      this.lastGreenThreatKey = "none";
      if (this.greenThreatEl) {
        this.greenThreatEl.classList.add("hb-hidden");
        this.greenThreatEl.dataset["greenThreat"] = "none";
        this.greenThreatEl.classList.remove("is-center");
        this.greenThreatEl.classList.remove("is-left");
        this.greenThreatEl.classList.remove("is-right");
        this.greenThreatEl.classList.remove("is-imminent");
      }
      this.greenThreatCenterGroup?.classList.add("hb-hidden");
      this.greenThreatLeftGroup?.classList.add("hb-hidden");
      this.greenThreatRightGroup?.classList.add("hb-hidden");
    }
  }

  private setVignettesZero(): void {
    if (this.lastDamageKey !== "0") {
      this.lastDamageKey = "0";
      if (this.damageVignette) this.damageVignette.style.opacity = "0";
    }
    if (this.lastLowHp) {
      this.lastLowHp = false;
      this.lowHpVignette?.classList.remove("is-active");
    }
    if (this.lastParryActive) {
      this.lastParryActive = false;
      this.lastShieldPct = -1;
      this.parryVignette?.classList.remove("is-active");
      this.reticleParryRing?.classList.remove("is-active");
    }
    this.clearCombatFeedback();
  }

  handleMenuNav(nav: HudMenuNavInput, mode: GameMode): boolean {
    if (this.disposed || !this.menus) return false;
    return this.menus.handleMenuNav(nav, mode);
  }

  getFocusedMenuIndex(): number {
    return this.menus ? this.menus.getFocusedMenuIndex() : this.fallbackFocusedIndex;
  }

  setFocusedMenuIndex(index: number): void {
    if (this.menus) {
      this.menus.setFocusedMenuIndex(index);
      return;
    }
    this.fallbackFocusedIndex = Math.max(0, Math.floor(Number.isFinite(index) ? index : 0));
  }

  setControlsGuideOpen(open: boolean): void {
    if (this.menus) {
      this.menus.setControlsGuideOpen(open);
      return;
    }
    this.fallbackControlsGuideOpen = open;
    if (open) this.fallbackSlidersPanelOpen = false;
  }

  isControlsGuideOpen(): boolean {
    return this.menus ? this.menus.isControlsGuideOpen() : this.fallbackControlsGuideOpen;
  }

  setSlidersPanelOpen(open: boolean): void {
    if (this.menus) {
      this.menus.setSlidersPanelOpen(open);
      return;
    }
    this.fallbackSlidersPanelOpen = open;
    if (open) this.fallbackControlsGuideOpen = false;
  }

  isSlidersPanelOpen(): boolean {
    return this.menus ? this.menus.isSlidersPanelOpen() : this.fallbackSlidersPanelOpen;
  }

  resize(width: number, height: number): void {
    if (this.disposed || !this.stage) return;
    const safeW = Math.max(1, Math.round(Number.isFinite(width) ? width : LOGICAL_W));
    const safeH = Math.max(1, Math.round(Number.isFinite(height) ? height : LOGICAL_H));
    if (safeW === this.lastWidth && safeH === this.lastHeight) return;
    this.lastWidth = safeW;
    this.lastHeight = safeH;
    const scale = Math.min(safeW / LOGICAL_W, safeH / LOGICAL_H);
    this.stage.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(4)})`;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearCombatFeedback();
    this.menus?.dispose();
    if (this.root && typeof this.root.remove === "function") {
      this.root.remove();
    }
  }
}
