import {
  appendInlineHintElements,
  createXboxGlyphElement,
  type InlineHintToken,
  type XboxGlyphId,
} from "../../shared/xboxIcons.ts";
import { GAME_TITLE, PALETTE, TOTAL_WAVES } from "./constants.ts";
import {
  SHRINE_CARD_GUNS_ASSET,
  SHRINE_CARD_MELEE_ASSET,
  SHRINE_CARD_SHIELD_ASSET,
} from "./assets/assets.generated.ts";
import {
  buildCurrencyIconSvg,
  buildMeleeSilhouetteSvg,
  buildShieldRuneIconSvg,
  buildTitleCrestSvg,
  buildWeaponSilhouetteSvg,
} from "./hudStyles.ts";
import {
  canPurchaseShrineUpgrade,
  getParryWindowSec,
  getProjectileSpeedScale,
  SHRINE_UPGRADES,
  type ShrineUpgradeDef,
} from "./progression.ts";
import type {
  CurrencyState,
  DifficultyPresetId,
  DifficultySliderKey,
  DifficultySliders,
  GameMode,
  HellbreakerHudActions,
  HellbreakerHudRenderState,
  HellbreakerRecords,
  HudMenuNavInput,
  InputMode,
  MeleeWeaponId,
  ShieldRuneId,
  ShrineCategory,
  ShrineUpgradeId,
  SiegeZoneId,
  WeaponId,
} from "./types.ts";
import {
  getAmmoForWeapon,
  MELEE_DEFS,
  SHIELD_RUNE_DEFS,
  WEAPON_DEFS,
  WEAPON_ORDER,
} from "./weapons.ts";

interface MenuButtonBinding {
  readonly element: HTMLButtonElement;
  readonly labelEl: HTMLSpanElement;
  readonly onActivate: () => void;
}

interface ControlBindingRow {
  readonly action: string;
  readonly xbox: readonly InlineHintToken[];
  readonly kbm: readonly string[];
}

interface TipRowSpec {
  readonly title: string;
  readonly accent: string;
  readonly xbox: readonly InlineHintToken[];
  readonly kbm: readonly string[];
}

interface SliderRowSpec {
  readonly key: DifficultySliderKey;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly format: (sliders: DifficultySliders) => string;
  readonly valueOf: (sliders: DifficultySliders) => number;
}

interface SliderRowDom {
  readonly key: DifficultySliderKey;
  readonly rowEl: HTMLDivElement;
  readonly fillEl: HTMLDivElement;
  readonly valueEl: HTMLDivElement;
}

interface ShrineRowDom {
  readonly def: ShrineUpgradeDef;
  readonly buttonEl: HTMLButtonElement;
  readonly costEl: HTMLSpanElement;
}

interface ShrineEquipDom<T extends string> {
  readonly id: T;
  readonly buttonEl: HTMLButtonElement;
  readonly statusEl: HTMLSpanElement;
}

interface WheelNodeDom {
  readonly weaponId: WeaponId;
  readonly buttonEl: HTMLButtonElement;
  readonly ammoEl: HTMLSpanElement;
}

const PRESET_ORDER: readonly Exclude<DifficultyPresetId, "custom">[] = [
  "aspiring-slayer",
  "hurt-me-plenty",
  "ultra-violence",
  "nightmare",
];

const PRESET_LABELS: Readonly<Record<DifficultyPresetId, string>> = {
  "aspiring-slayer": "ASPIRING SLAYER",
  "hurt-me-plenty": "HURT ME PLENTY",
  "ultra-violence": "ULTRA-VIOLENCE",
  nightmare: "NIGHTMARE",
  custom: "CUSTOM",
};

const PRESET_SHORT_LABELS: Readonly<Record<Exclude<DifficultyPresetId, "custom">, string>> = {
  "aspiring-slayer": "ASPIRING",
  "hurt-me-plenty": "STANDARD",
  "ultra-violence": "VIOLENCE",
  nightmare: "NIGHTMARE",
};

const SHRINE_CATEGORIES: readonly ShrineCategory[] = ["guns", "shield", "melee"];
const SIEGE_ZONE_LABELS: Readonly<Record<SiegeZoneId, string>> = {
  viaduct: "OUTER VIADUCT",
  courtyard: "SENTINEL COURTYARD",
  citadel: "HELL CITADEL PIT",
  warfront: "TITAN WARFRONT",
};
const RUNE_ORDER: readonly ShieldRuneId[] = [
  "ground-fissure",
  "holy-swarm",
  "auto-turret",
  "heaven-splitter",
];
const MELEE_ORDER: readonly MeleeWeaponId[] = ["gauntlet", "flail", "dreadmace"];

const SLIDER_SPECS: readonly SliderRowSpec[] = [
  {
    key: "gameSpeed",
    label: "Game Speed",
    min: 0.5,
    max: 1.5,
    valueOf: (s) => s.gameSpeed,
    format: (s) => `${String(Math.round(s.gameSpeed * 100))}%`,
  },
  {
    key: "parryWindowTier",
    label: "Parry Window",
    min: 1,
    max: 5,
    valueOf: (s) => s.parryWindowTier,
    format: (s) =>
      `T${String(s.parryWindowTier)} (${String(Math.round(getParryWindowSec(s.parryWindowTier) * 1000))}ms)`,
  },
  {
    key: "projectileSpeedTier",
    label: "Projectile Speed",
    min: 1,
    max: 5,
    valueOf: (s) => s.projectileSpeedTier,
    format: (s) =>
      `T${String(s.projectileSpeedTier)} (${getProjectileSpeedScale(s.projectileSpeedTier).toFixed(2)}x)`,
  },
  {
    key: "dazeDurationScale",
    label: "Daze Duration",
    min: 0.5,
    max: 1.5,
    valueOf: (s) => s.dazeDurationScale,
    format: (s) => `${String(Math.round(s.dazeDurationScale * 100))}%`,
  },
  {
    key: "damageToPlayerScale",
    label: "Damage to Slayer",
    min: 0.5,
    max: 5.0,
    valueOf: (s) => s.damageToPlayerScale,
    format: (s) => `${String(Math.round(s.damageToPlayerScale * 100))}%`,
  },
  {
    key: "damageToDemonsScale",
    label: "Damage to Demons",
    min: 0.5,
    max: 2.0,
    valueOf: (s) => s.damageToDemonsScale,
    format: (s) => `${String(Math.round(s.damageToDemonsScale * 100))}%`,
  },
];

const CONTROLS_ROWS: readonly ControlBindingRow[] = [
  { action: "Move / Auto-Sprint", xbox: [{ glyph: "LS" }], kbm: ["WASD"] },
  { action: "Look / Aim", xbox: [{ glyph: "RS" }], kbm: ["Mouse"] },
  { action: "Fire / Charge Gun", xbox: [{ glyph: "RT" }], kbm: ["LMB"] },
  { action: "Shield Block & Parry", xbox: [{ glyph: "LT" }], kbm: ["RMB"] },
  { action: "Shield Throw / Recall", xbox: [{ glyph: "LB" }], kbm: ["Shift"] },
  { action: "Shield Charge Rush", xbox: [{ glyph: "LT" }, "+", { glyph: "RT" }], kbm: ["RMB+LMB"] },
  { action: "Melee / Glory Strike", xbox: [{ glyph: "RB" }], kbm: ["F"] },
  { action: "Quick Swap / Wheel", xbox: [{ glyph: "Y" }], kbm: ["Q"] },
  { action: "Switch Gun Variant", xbox: [{ glyph: "X" }], kbm: ["R"] },
  { action: "Jump / Auto-Mantle", xbox: [{ glyph: "A" }], kbm: ["Space"] },
  { action: "Sentinel Shrine", xbox: [{ glyph: "B" }], kbm: ["R", "B"] },
  { action: "Pause / Sliders", xbox: [{ glyph: "MENU" }], kbm: ["Esc"] },
];

const COMBAT_TIPS: readonly TipRowSpec[] = [
  {
    title: "GREEN HELL SURGE PARRY & SHIELD RUNES",
    accent: PALETTE.parryGreenCore,
    xbox: [
      "Tap ",
      { glyph: "LT" },
      " on Green Surge attacks to reflect 2.5x damage, refill Melee, and trigger your Shield Rune.",
    ],
    kbm: [
      "Tap RMB on Green Surge attacks to reflect 2.5x damage, refill Melee, and trigger your Shield Rune.",
    ],
  },
  {
    title: "SUPERHEAT METAL & PLASMA OVERLOAD",
    accent: PALETTE.plasmaBlue,
    xbox: [
      "Heat Metal Armor white-hot then shatter with ",
      { glyph: "LB" },
      " Shield Throw; overload Blue Energy Shields with Plasma.",
    ],
    kbm: [
      "Heat Metal Armor white-hot then shatter with Shift Shield Throw; overload Blue Energy Shields with Plasma.",
    ],
  },
  {
    title: "SHIELD CHARGE & GLORY STRIKES",
    accent: PALETTE.dazeViolet,
    xbox: [
      "Press ",
      { glyph: "LT" },
      "+",
      { glyph: "RT" },
      " to bull-rush barricades; hit ",
      { glyph: "RB" },
      " on Violet Dazed demons for Glory Strikes.",
    ],
    kbm: [
      "Press RMB+LMB to bull-rush barricades; press F on Violet Dazed demons for Glory Strikes.",
    ],
  },
];

function formatHudTime(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = safe - mins * 60;
  const secStr = secs < 10 ? `0${secs.toFixed(1)}` : secs.toFixed(1);
  return `${String(mins)}:${secStr}`;
}

function isPrimaryClick(ev: Event): boolean {
  const mouseEv = ev as { button?: number; stopPropagation?: () => void };
  if (typeof mouseEv.button === "number" && mouseEv.button !== 0) {
    return false;
  }
  if (typeof mouseEv.stopPropagation === "function") {
    mouseEv.stopPropagation();
  }
  return true;
}

export class HellbreakerHudMenus {
  private readonly doc: Document;
  private readonly actions: HellbreakerHudActions;
  private readonly cleanupListeners: (() => void)[] = [];

  // Overlays
  private readonly titleOverlay: HTMLDivElement;
  private readonly titleRecordsEl: HTMLDivElement;
  private readonly titleDifficultyLabelEl: HTMLSpanElement;
  private readonly titleHintFooter: HTMLDivElement;

  private readonly pauseOverlay: HTMLDivElement;
  private readonly pauseSubEl: HTMLDivElement;
  private readonly controlsPanel: HTMLDivElement;
  private readonly controlsTableEl: HTMLDivElement;
  private readonly controlsTipsEl: HTMLDivElement;
  private readonly slidersPanel: HTMLDivElement;
  private readonly slidersPresetRowEl: HTMLDivElement;
  private readonly slidersPresetBadgeEl: HTMLSpanElement;
  private readonly presetButtons = new Map<
    Exclude<DifficultyPresetId, "custom">,
    HTMLButtonElement
  >();
  private readonly sliderRows: SliderRowDom[] = [];
  private readonly pauseHintFooter: HTMLDivElement;
  private readonly muteLabelEl: HTMLSpanElement;

  // Sentinel Shrine 3-Card UI
  private readonly shrineOverlay: HTMLDivElement;
  private readonly shrineCardEls = new Map<ShrineCategory, HTMLDivElement>();
  private readonly shrineBadgeEls = new Map<ShrineCategory, HTMLSpanElement>();
  private readonly shrineRowsByCat = new Map<ShrineCategory, ShrineRowDom[]>();
  private readonly shrineRuneBtns: ShrineEquipDom<ShieldRuneId>[] = [];
  private readonly shrineMeleeBtns: ShrineEquipDom<MeleeWeaponId>[] = [];
  private readonly shrineWalletGoldEl: HTMLSpanElement;
  private readonly shrineWalletRubyEl: HTMLSpanElement;
  private readonly shrineWalletWraithEl: HTMLSpanElement;
  private readonly shrineHintFooter: HTMLDivElement;

  // Radial Weapon Wheel
  private readonly wheelBackdrop: HTMLDivElement;
  private readonly wheelNodes: WheelNodeDom[] = [];
  private readonly wheelHubNameEl: HTMLDivElement;
  private readonly wheelHubAmmoEl: HTMLDivElement;
  private readonly wheelHubMetaEl: HTMLDivElement;
  private readonly wheelQuickMeleeBtn: HTMLButtonElement;
  private readonly wheelQuickRuneBtn: HTMLButtonElement;

  // Victory / Defeat Overlay
  private readonly outcomeOverlay: HTMLDivElement;
  private readonly outcomeHeadingEl: HTMLHeadingElement;
  private readonly outcomeSubEl: HTMLDivElement;
  private readonly outcomeStatScore: HTMLDivElement;
  private readonly outcomeStatWaves: HTMLDivElement;
  private readonly outcomeStatParries: HTMLDivElement;
  private readonly outcomeStatGlories: HTMLDivElement;
  private readonly outcomeStatTime: HTMLDivElement;
  private readonly outcomeStatBest: HTMLDivElement;
  private readonly outcomeVictoryList: HTMLDivElement;
  private readonly outcomeDefeatList: HTMLDivElement;
  private readonly outcomeHintFooter: HTMLDivElement;

  private readonly menuButtons: Record<
    "title" | "paused" | "victory" | "defeat",
    MenuButtonBinding[]
  > = {
    title: [],
    paused: [],
    victory: [],
    defeat: [],
  };

  // Logical state & caches
  private disposed = false;
  private focusedIndex = 0;
  private controlsGuideOpen = false;
  private slidersPanelOpen = false;
  private sliderFocusRow = 0; // 0 = presets, 1..6 = sliders
  private shrineColIndex = 0; // 0 = guns, 1 = shield, 2 = melee
  private shrineRowIndex = 0;
  private wheelFocusIndex = 0;

  private lastMode: GameMode | null = null;
  private lastInputMode: InputMode | null = null;
  private lastMuted: boolean | null = null;
  private lastRecordsKey = "";
  private lastOutcomeKey = "";
  private lastSlidersKey = "";
  private lastShrineKey = "";
  private lastWheelKey = "";
  private lastPauseWaveKey = "";
  private currentSliders: DifficultySliders | null = null;
  private currentUnlockedMelees: readonly MeleeWeaponId[] = ["gauntlet"];
  private currentEquippedMelee: MeleeWeaponId = "gauntlet";
  private currentEquippedRune: ShieldRuneId = "ground-fissure";

  constructor(doc: Document, stage: HTMLDivElement, actions: HellbreakerHudActions) {
    this.doc = doc;
    this.actions = actions;

    // --- 1. Title Overlay (ref-01) ---
    const titleOverlay = doc.createElement("div");
    titleOverlay.className = "hb-overlay hb-overlay-title hb-hidden";
    titleOverlay.dataset["overlay"] = "title";
    const titleTop = doc.createElement("div");
    const brandBlock = doc.createElement("div");
    brandBlock.className = "hb-brand-block";
    const titleH1 = doc.createElement("h1");
    titleH1.className = "hb-brand-title";
    titleH1.appendChild(buildTitleCrestSvg(doc, GAME_TITLE));
    const subRow = doc.createElement("div");
    subRow.className = "hb-brand-sub-row";
    const ruleL = doc.createElement("div");
    ruleL.className = "hb-brand-rule";
    const subSpan = doc.createElement("span");
    subSpan.className = "hb-brand-sub";
    subSpan.textContent = "SENTINEL COURTYARD SIEGE";
    const ruleR = doc.createElement("div");
    ruleR.className = "hb-brand-rule";
    subRow.appendChild(ruleL);
    subRow.appendChild(subSpan);
    subRow.appendChild(ruleR);
    const recordsStrip = doc.createElement("div");
    recordsStrip.className = "hb-records-strip";
    brandBlock.appendChild(titleH1);
    brandBlock.appendChild(subRow);
    brandBlock.appendChild(recordsStrip);

    const titleMenuList = doc.createElement("div");
    titleMenuList.className = "hb-menu-list";
    this.registerMenuButton(titleMenuList, "title", "PLAY SIEGE", () => {
      this.actions.onStartRun();
    });
    const diffBtn = this.registerMenuButton(
      titleMenuList,
      "title",
      "DIFFICULTY: HURT ME PLENTY",
      () => {
        this.cycleTitleDifficultyPreset(1);
      },
    );
    this.titleDifficultyLabelEl = diffBtn.labelEl;
    this.registerMenuButton(titleMenuList, "title", "RETURN TO LAUNCHER", () => {
      this.actions.onReturnToLauncher();
    });

    titleTop.appendChild(brandBlock);
    titleTop.appendChild(titleMenuList);
    const titleFooter = doc.createElement("div");
    titleFooter.className = "hb-hint-footer";
    titleOverlay.appendChild(titleTop);
    titleOverlay.appendChild(titleFooter);
    stage.appendChild(titleOverlay);
    this.titleOverlay = titleOverlay;
    this.titleRecordsEl = recordsStrip;
    this.titleHintFooter = titleFooter;

    // --- 2. Pause Overlay (+ Controls Guide + Live Difficulty Sliders) ---
    const pauseOverlay = doc.createElement("div");
    pauseOverlay.className = "hb-overlay hb-overlay-modal hb-hidden";
    pauseOverlay.dataset["overlay"] = "paused";
    const pauseGrid = doc.createElement("div");
    pauseGrid.className = "hb-pause-grid";
    const pauseCol = doc.createElement("div");
    pauseCol.className = "hb-pause-col";
    const pauseH = doc.createElement("h2");
    pauseH.className = "hb-modal-heading";
    pauseH.textContent = "PAUSED";
    const pauseSub = doc.createElement("div");
    pauseSub.className = "hb-modal-sub";
    pauseSub.textContent = `SENTINEL COURTYARD · WAVE 1 / ${String(TOTAL_WAVES)}`;
    const pauseMenuList = doc.createElement("div");
    pauseMenuList.className = "hb-menu-list";
    this.registerMenuButton(pauseMenuList, "paused", "RESUME", () => {
      this.actions.onResume();
    });
    this.registerMenuButton(pauseMenuList, "paused", "DIFFICULTY SLIDERS", () => {
      this.setSlidersPanelOpen(!this.slidersPanelOpen);
    });
    this.registerMenuButton(pauseMenuList, "paused", "CONTROLS GUIDE", () => {
      this.setControlsGuideOpen(!this.controlsGuideOpen);
    });
    const muteBinding = this.registerMenuButton(pauseMenuList, "paused", "AUDIO: ON", () => {
      this.actions.onToggleMute();
    });
    this.muteLabelEl = muteBinding.labelEl;
    this.registerMenuButton(pauseMenuList, "paused", "RESTART SIEGE", () => {
      this.actions.onRestart();
    });
    this.registerMenuButton(pauseMenuList, "paused", "RETURN TO LAUNCHER", () => {
      this.actions.onReturnToLauncher();
    });
    pauseCol.appendChild(pauseH);
    pauseCol.appendChild(pauseSub);
    pauseCol.appendChild(pauseMenuList);

    // Controls Guide Side Panel
    const controlsPanel = doc.createElement("div");
    controlsPanel.className = "hb-side-panel hb-hidden";
    controlsPanel.dataset["panel"] = "controls";
    const panelTitle = doc.createElement("div");
    panelTitle.className = "hb-panel-title";
    panelTitle.textContent = "SLAYER CONTROLS & COMBAT TRIANGLE";
    const controlsTable = doc.createElement("div");
    controlsTable.className = "hb-controls-table";
    const controlsTips = doc.createElement("div");
    controlsTips.className = "hb-tips-list";
    controlsPanel.appendChild(panelTitle);
    controlsPanel.appendChild(controlsTable);
    controlsPanel.appendChild(controlsTips);

    // Difficulty Sliders Side Panel
    const slidersPanel = doc.createElement("div");
    slidersPanel.className = "hb-side-panel hb-hidden";
    slidersPanel.dataset["panel"] = "sliders";
    const slidersTitle = doc.createElement("div");
    slidersTitle.className = "hb-panel-title";
    const slidersTitleText = doc.createElement("span");
    slidersTitleText.textContent = "LIVE DIFFICULTY SLIDERS";
    const slidersBadge = doc.createElement("span");
    slidersBadge.dataset["presetBadge"] = "true";
    slidersBadge.textContent = "HURT ME PLENTY";
    slidersTitle.appendChild(slidersTitleText);
    slidersTitle.appendChild(slidersBadge);
    slidersPanel.appendChild(slidersTitle);

    const presetRow = doc.createElement("div");
    presetRow.className = "hb-preset-row";
    presetRow.dataset["sliderRow"] = "0";
    for (const presetId of PRESET_ORDER) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.className = "hb-preset-btn";
      btn.dataset["preset"] = presetId;
      btn.textContent = PRESET_SHORT_LABELS[presetId];
      this.bindClick(btn, () => {
        this.sliderFocusRow = 0;
        this.refreshSliderFocusStyles();
        this.actions.onApplyDifficultyPreset(presetId);
      });
      presetRow.appendChild(btn);
      this.presetButtons.set(presetId, btn);
    }
    slidersPanel.appendChild(presetRow);

    const slidersList = doc.createElement("div");
    slidersList.className = "hb-sliders-list";
    for (let i = 0; i < SLIDER_SPECS.length; i += 1) {
      const spec = SLIDER_SPECS[i];
      if (!spec) continue;
      const rowEl = doc.createElement("div");
      rowEl.className = "hb-slider-row";
      rowEl.dataset["sliderKey"] = spec.key;
      rowEl.dataset["sliderRow"] = String(i + 1);

      const labelEl = doc.createElement("div");
      labelEl.className = "hb-slider-label";
      labelEl.textContent = spec.label;

      const trackWrap = doc.createElement("div");
      trackWrap.className = "hb-slider-track-wrap";
      const decBtn = doc.createElement("button");
      decBtn.type = "button";
      decBtn.className = "hb-slider-step-btn";
      decBtn.dataset["sliderStep"] = `${spec.key}:-1`;
      decBtn.textContent = "−";
      this.bindClick(decBtn, () => {
        this.sliderFocusRow = i + 1;
        this.refreshSliderFocusStyles();
        this.actions.onChangeSlider(spec.key, -1);
      });

      const barEl = doc.createElement("div");
      barEl.className = "hb-slider-bar";
      const fillEl = doc.createElement("div");
      fillEl.className = "hb-slider-fill";
      barEl.appendChild(fillEl);

      const incBtn = doc.createElement("button");
      incBtn.type = "button";
      incBtn.className = "hb-slider-step-btn";
      incBtn.dataset["sliderStep"] = `${spec.key}:1`;
      incBtn.textContent = "+";
      this.bindClick(incBtn, () => {
        this.sliderFocusRow = i + 1;
        this.refreshSliderFocusStyles();
        this.actions.onChangeSlider(spec.key, 1);
      });

      trackWrap.appendChild(decBtn);
      trackWrap.appendChild(barEl);
      trackWrap.appendChild(incBtn);

      const valueEl = doc.createElement("div");
      valueEl.className = "hb-slider-value";
      valueEl.textContent = "100%";

      rowEl.appendChild(labelEl);
      rowEl.appendChild(trackWrap);
      rowEl.appendChild(valueEl);
      slidersList.appendChild(rowEl);
      this.sliderRows.push({ key: spec.key, rowEl, fillEl, valueEl });
    }
    slidersPanel.appendChild(slidersList);

    pauseGrid.appendChild(pauseCol);
    pauseGrid.appendChild(controlsPanel);
    pauseGrid.appendChild(slidersPanel);
    const pauseFooter = doc.createElement("div");
    pauseFooter.className = "hb-hint-footer";
    pauseOverlay.appendChild(pauseGrid);
    pauseOverlay.appendChild(pauseFooter);
    stage.appendChild(pauseOverlay);
    this.pauseOverlay = pauseOverlay;
    this.pauseSubEl = pauseSub;
    this.controlsPanel = controlsPanel;
    this.controlsTableEl = controlsTable;
    this.controlsTipsEl = controlsTips;
    this.slidersPanel = slidersPanel;
    this.slidersPresetRowEl = presetRow;
    this.slidersPresetBadgeEl = slidersBadge;
    this.pauseHintFooter = pauseFooter;

    // --- 3. Sentinel Shrine 3-Card Overlay (ref-05) ---
    const shrineOverlay = doc.createElement("div");
    shrineOverlay.className = "hb-overlay hb-shrine-overlay hb-hidden";
    shrineOverlay.dataset["overlay"] = "shrine";

    const shrineHeader = doc.createElement("div");
    shrineHeader.className = "hb-shrine-header";
    const shrineTitleRow = doc.createElement("div");
    shrineTitleRow.className = "hb-shrine-title-row";
    const shrineH2 = doc.createElement("h2");
    shrineH2.className = "hb-shrine-title";
    shrineH2.textContent = "SENTINEL SHRINE";
    const shrineCloseBtn = doc.createElement("button");
    shrineCloseBtn.type = "button";
    shrineCloseBtn.className = "hb-shrine-close-btn";
    shrineCloseBtn.dataset["shrineClose"] = "true";
    shrineCloseBtn.textContent = "EXIT SHRINE";
    this.bindClick(shrineCloseBtn, () => {
      this.actions.onCloseShrine();
    });
    shrineTitleRow.appendChild(shrineH2);
    shrineTitleRow.appendChild(shrineCloseBtn);
    const shrineRule = doc.createElement("div");
    shrineRule.className = "hb-shrine-rule";
    shrineHeader.appendChild(shrineTitleRow);
    shrineHeader.appendChild(shrineRule);

    const shrineCards = doc.createElement("div");
    shrineCards.className = "hb-shrine-cards";

    for (let c = 0; c < SHRINE_CATEGORIES.length; c += 1) {
      const cat = SHRINE_CATEGORIES[c];
      if (!cat) continue;
      const card = doc.createElement("div");
      card.className = "hb-shrine-card";
      card.dataset["shrineCard"] = cat;

      const hero = doc.createElement("div");
      hero.className = "hb-shrine-hero";
      hero.dataset["shrineHero"] = cat;
      const heroImg = doc.createElement("img");
      heroImg.className = "hb-shrine-hero-img";
      heroImg.setAttribute("data-shrine-hero-art", cat);
      heroImg.alt = "";
      heroImg.decoding = "sync";
      heroImg.src =
        cat === "guns"
          ? SHRINE_CARD_GUNS_ASSET.url
          : cat === "shield"
            ? SHRINE_CARD_SHIELD_ASSET.url
            : SHRINE_CARD_MELEE_ASSET.url;
      hero.appendChild(heroImg);
      for (const corner of ["is-tl", "is-tr", "is-bl", "is-br"] as const) {
        const bracket = doc.createElement("div");
        bracket.className = `hb-shrine-bracket ${corner}`;
        hero.appendChild(bracket);
      }

      const head = doc.createElement("div");
      head.className = "hb-shrine-card-head";
      const catTitle = doc.createElement("span");
      catTitle.className = "hb-shrine-card-title";
      catTitle.textContent = cat.toUpperCase();
      head.appendChild(catTitle);
      hero.appendChild(head);

      const badgeBar = doc.createElement("div");
      badgeBar.className = "hb-shrine-card-badge-bar";
      badgeBar.appendChild(buildCurrencyIconSvg(doc, "gold", { size: 14 }));
      const catBadge = doc.createElement("span");
      catBadge.className = "hb-shrine-card-badge";
      catBadge.textContent = "UPGRADES AVAILABLE!";
      badgeBar.appendChild(catBadge);
      hero.appendChild(badgeBar);
      card.appendChild(hero);

      const rowsWrap = doc.createElement("div");
      rowsWrap.className = "hb-shrine-rows";
      const catRows: ShrineRowDom[] = [];
      const defs = SHRINE_UPGRADES.filter((u) => u.category === cat);
      for (let r = 0; r < defs.length; r += 1) {
        const def = defs[r];
        if (!def) continue;
        const rowBtn = doc.createElement("button");
        rowBtn.type = "button";
        rowBtn.className = "hb-shrine-row";
        rowBtn.dataset["upgradeId"] = def.id;

        const rowTop = doc.createElement("div");
        rowTop.className = "hb-shrine-row-top";
        const rowTitle = doc.createElement("span");
        rowTitle.className = "hb-shrine-row-title";
        rowTitle.textContent = def.title;
        const rowCost = doc.createElement("span");
        rowCost.className = "hb-shrine-row-cost";
        rowTop.appendChild(rowTitle);
        rowTop.appendChild(rowCost);

        const rowDesc = doc.createElement("div");
        rowDesc.className = "hb-shrine-row-desc";
        rowDesc.textContent = def.description;

        rowBtn.appendChild(rowTop);
        rowBtn.appendChild(rowDesc);
        this.bindHoverAndClick(
          rowBtn,
          () => {
            this.shrineColIndex = c;
            this.shrineRowIndex = r;
            this.refreshShrineFocusStyles();
          },
          () => {
            this.shrineColIndex = c;
            this.shrineRowIndex = r;
            this.refreshShrineFocusStyles();
            this.actions.onBuyShrineUpgrade(def.id);
          },
        );
        rowsWrap.appendChild(rowBtn);
        catRows.push({ def, buttonEl: rowBtn, costEl: rowCost });
      }
      card.appendChild(rowsWrap);
      this.shrineRowsByCat.set(cat, catRows);

      // Shield Rune Equip Bar inside SHIELD card
      if (cat === "shield") {
        const loadout = doc.createElement("div");
        loadout.className = "hb-shrine-loadout";
        const loadoutTitle = doc.createElement("div");
        loadoutTitle.className = "hb-shrine-loadout-title";
        loadoutTitle.textContent = "ACTIVE SHIELD RUNE";
        const grid = doc.createElement("div");
        grid.className = "hb-shrine-loadout-grid";
        for (let ri = 0; ri < RUNE_ORDER.length; ri += 1) {
          const runeId = RUNE_ORDER[ri];
          if (!runeId) continue;
          const btn = doc.createElement("button");
          btn.type = "button";
          btn.className = "hb-shrine-equip-btn";
          btn.dataset["equipRune"] = runeId;
          const leftWrap = doc.createElement("span");
          leftWrap.className = "hb-prompt-inline";
          leftWrap.appendChild(buildShieldRuneIconSvg(doc, runeId, { size: 18 }));
          const nm = doc.createElement("span");
          nm.textContent = SHIELD_RUNE_DEFS[runeId].name;
          leftWrap.appendChild(nm);
          const status = doc.createElement("span");
          status.textContent = "";
          btn.appendChild(leftWrap);
          btn.appendChild(status);
          const itemIdx = catRows.length + ri;
          this.bindHoverAndClick(
            btn,
            () => {
              this.shrineColIndex = c;
              this.shrineRowIndex = itemIdx;
              this.refreshShrineFocusStyles();
            },
            () => {
              this.shrineColIndex = c;
              this.shrineRowIndex = itemIdx;
              this.refreshShrineFocusStyles();
              this.actions.onEquipRune(runeId);
            },
          );
          grid.appendChild(btn);
          this.shrineRuneBtns.push({ id: runeId, buttonEl: btn, statusEl: status });
        }
        loadout.appendChild(loadoutTitle);
        loadout.appendChild(grid);
        card.appendChild(loadout);
      }

      // Melee Equip Bar inside MELEE card
      if (cat === "melee") {
        const loadout = doc.createElement("div");
        loadout.className = "hb-shrine-loadout";
        const loadoutTitle = doc.createElement("div");
        loadoutTitle.className = "hb-shrine-loadout-title";
        loadoutTitle.textContent = "EQUIPPED MELEE WEAPON";
        const grid = doc.createElement("div");
        grid.className = "hb-shrine-loadout-grid";
        for (let mi = 0; mi < MELEE_ORDER.length; mi += 1) {
          const meleeId = MELEE_ORDER[mi];
          if (!meleeId) continue;
          const btn = doc.createElement("button");
          btn.type = "button";
          btn.className = "hb-shrine-equip-btn";
          btn.dataset["equipMelee"] = meleeId;
          const leftWrap = doc.createElement("span");
          leftWrap.className = "hb-prompt-inline";
          leftWrap.appendChild(buildMeleeSilhouetteSvg(doc, meleeId, { size: 18 }));
          const nm = doc.createElement("span");
          nm.textContent = MELEE_DEFS[meleeId].name;
          leftWrap.appendChild(nm);
          const status = doc.createElement("span");
          status.textContent = "";
          btn.appendChild(leftWrap);
          btn.appendChild(status);
          const itemIdx = catRows.length + mi;
          this.bindHoverAndClick(
            btn,
            () => {
              this.shrineColIndex = c;
              this.shrineRowIndex = itemIdx;
              this.refreshShrineFocusStyles();
            },
            () => {
              this.shrineColIndex = c;
              this.shrineRowIndex = itemIdx;
              this.refreshShrineFocusStyles();
              if (this.currentUnlockedMelees.includes(meleeId)) {
                this.actions.onEquipMelee(meleeId);
              }
            },
          );
          grid.appendChild(btn);
          this.shrineMeleeBtns.push({ id: meleeId, buttonEl: btn, statusEl: status });
        }
        loadout.appendChild(loadoutTitle);
        loadout.appendChild(grid);
        card.appendChild(loadout);
      }

      shrineCards.appendChild(card);
      this.shrineCardEls.set(cat, card);
      this.shrineBadgeEls.set(cat, catBadge);
    }

    const shrineFooter = doc.createElement("div");
    shrineFooter.className = "hb-shrine-footer";
    const shrineHints = doc.createElement("div");
    shrineHints.className = "hb-hint-footer";
    const shrineWallet = doc.createElement("div");
    shrineWallet.className = "hb-shrine-wallet";
    shrineWallet.dataset["shrineWallet"] = "true";
    const availLbl = doc.createElement("span");
    availLbl.textContent = "Available:";
    shrineWallet.appendChild(availLbl);

    const buildWalletItem = (
      kind: "gold" | "ruby" | "wraithstone",
      cls: string,
    ): HTMLSpanElement => {
      const wrap = doc.createElement("span");
      wrap.className = `hb-currency-item ${cls}`;
      wrap.appendChild(buildCurrencyIconSvg(doc, kind, { size: 20 }));
      const val = doc.createElement("span");
      val.textContent = "0";
      wrap.appendChild(val);
      shrineWallet.appendChild(wrap);
      return val;
    };
    this.shrineWalletGoldEl = buildWalletItem("gold", "hb-currency-gold");
    this.shrineWalletRubyEl = buildWalletItem("ruby", "hb-currency-ruby");
    this.shrineWalletWraithEl = buildWalletItem("wraithstone", "hb-currency-wraith");

    shrineFooter.appendChild(shrineHints);
    shrineFooter.appendChild(shrineWallet);
    shrineOverlay.appendChild(shrineHeader);
    shrineOverlay.appendChild(shrineCards);
    shrineOverlay.appendChild(shrineFooter);
    stage.appendChild(shrineOverlay);
    this.shrineOverlay = shrineOverlay;
    this.shrineHintFooter = shrineHints;

    // --- 4. 0.15x Slow-Mo Radial Weapon Wheel (380px) ---
    const wheelBackdrop = doc.createElement("div");
    wheelBackdrop.className = "hb-weapon-wheel-backdrop hb-hidden";
    wheelBackdrop.dataset["overlay"] = "weapon-wheel";
    const wheel = doc.createElement("div");
    wheel.className = "hb-weapon-wheel";

    const hub = doc.createElement("div");
    hub.className = "hb-wheel-hub";
    const hubName = doc.createElement("div");
    hubName.className = "hb-wheel-hub-name";
    hubName.textContent = "Combat Shotgun";
    const hubAmmo = doc.createElement("div");
    hubAmmo.className = "hb-wheel-hub-ammo";
    hubAmmo.textContent = "14 / 18";
    const hubMeta = doc.createElement("div");
    hubMeta.className = "hb-wheel-hub-meta";
    hubMeta.textContent = "Gauntlet · Fissure";
    hub.appendChild(hubName);
    hub.appendChild(hubAmmo);
    hub.appendChild(hubMeta);
    wheel.appendChild(hub);

    const center = 190;
    const radius = 142;
    for (let i = 0; i < WEAPON_ORDER.length; i += 1) {
      const weaponId = WEAPON_ORDER[i];
      if (!weaponId) continue;
      const angle = (i / WEAPON_ORDER.length) * Math.PI * 2 - Math.PI / 2;
      const nx = Math.round(center + Math.cos(angle) * radius);
      const ny = Math.round(center + Math.sin(angle) * radius);

      const node = doc.createElement("button");
      node.type = "button";
      node.className = "hb-wheel-node";
      node.dataset["wheelWeapon"] = weaponId;
      node.style.left = `${String(nx)}px`;
      node.style.top = `${String(ny)}px`;

      node.appendChild(buildWeaponSilhouetteSvg(doc, weaponId, { width: 64, height: 18 }));
      const lbl = doc.createElement("span");
      lbl.className = "hb-wheel-node-label";
      lbl.textContent = WEAPON_DEFS[weaponId].shortLabel;
      const ammo = doc.createElement("span");
      ammo.className = "hb-wheel-node-ammo";
      ammo.textContent = "0/0";
      node.appendChild(lbl);
      node.appendChild(ammo);

      this.bindHoverAndClick(
        node,
        () => {
          this.wheelFocusIndex = i;
        },
        () => {
          this.wheelFocusIndex = i;
          this.actions.onSelectWeaponWheel(weaponId);
        },
      );
      wheel.appendChild(node);
      this.wheelNodes.push({ weaponId, buttonEl: node, ammoEl: ammo });
    }

    const quickBar = doc.createElement("div");
    quickBar.className = "hb-wheel-quick-bar";
    const quickMelee = doc.createElement("button");
    quickMelee.type = "button";
    quickMelee.className = "hb-wheel-quick-btn";
    quickMelee.dataset["wheelQuickMelee"] = "true";
    quickMelee.textContent = "MELEE: POWER GAUNTLET";
    this.bindClick(quickMelee, () => {
      const unlocked = this.currentUnlockedMelees;
      if (unlocked.length > 1) {
        const idx = unlocked.indexOf(this.currentEquippedMelee);
        const next = unlocked[(idx + 1) % unlocked.length];
        if (next) this.actions.onEquipMelee(next);
      }
    });
    const quickRune = doc.createElement("button");
    quickRune.type = "button";
    quickRune.className = "hb-wheel-quick-btn";
    quickRune.dataset["wheelQuickRune"] = "true";
    quickRune.textContent = "RUNE: GROUND FISSURE";
    this.bindClick(quickRune, () => {
      const idx = RUNE_ORDER.indexOf(this.currentEquippedRune);
      const next = RUNE_ORDER[(idx + 1) % RUNE_ORDER.length];
      if (next) this.actions.onEquipRune(next);
    });
    quickBar.appendChild(quickMelee);
    quickBar.appendChild(quickRune);
    wheel.appendChild(quickBar);

    wheelBackdrop.appendChild(wheel);
    stage.appendChild(wheelBackdrop);
    this.wheelBackdrop = wheelBackdrop;
    this.wheelHubNameEl = hubName;
    this.wheelHubAmmoEl = hubAmmo;
    this.wheelHubMetaEl = hubMeta;
    this.wheelQuickMeleeBtn = quickMelee;
    this.wheelQuickRuneBtn = quickRune;

    // --- 5. Victory / Defeat Overlay ---
    const outcomeOverlay = doc.createElement("div");
    outcomeOverlay.className = "hb-overlay hb-overlay-modal hb-hidden";
    outcomeOverlay.dataset["overlay"] = "victory";
    const outcomeTop = doc.createElement("div");
    const outcomeHeading = doc.createElement("h2");
    outcomeHeading.className = "hb-modal-heading";
    outcomeHeading.textContent = "SIEGE BROKEN";
    const outcomeSub = doc.createElement("div");
    outcomeSub.className = "hb-modal-sub";
    outcomeSub.textContent = "ALL DEMONIC WAVES PURGED";
    const summaryCard = doc.createElement("div");
    summaryCard.className = "hb-summary-card";
    this.outcomeStatScore = this.appendStatCell(summaryCard, "SCORE");
    this.outcomeStatWaves = this.appendStatCell(summaryCard, "WAVES");
    this.outcomeStatParries = this.appendStatCell(summaryCard, "PARRIES");
    this.outcomeStatGlories = this.appendStatCell(summaryCard, "GLORIES");
    this.outcomeStatTime = this.appendStatCell(summaryCard, "TIME");
    this.outcomeStatBest = this.appendStatCell(summaryCard, "BEST SCORE");

    const victoryList = doc.createElement("div");
    victoryList.className = "hb-menu-list";
    this.registerMenuButton(victoryList, "victory", "PLAY AGAIN", () => {
      this.actions.onRestart();
    });
    this.registerMenuButton(victoryList, "victory", "RETURN TO TITLE", () => {
      this.actions.onReturnToTitle();
    });
    this.registerMenuButton(victoryList, "victory", "RETURN TO LAUNCHER", () => {
      this.actions.onReturnToLauncher();
    });

    const defeatList = doc.createElement("div");
    defeatList.className = "hb-menu-list hb-hidden";
    this.registerMenuButton(defeatList, "defeat", "RETRY WAVE", () => {
      this.actions.onRetryWave();
    });
    this.registerMenuButton(defeatList, "defeat", "RESTART SIEGE", () => {
      this.actions.onRestart();
    });
    this.registerMenuButton(defeatList, "defeat", "RETURN TO TITLE", () => {
      this.actions.onReturnToTitle();
    });
    this.registerMenuButton(defeatList, "defeat", "RETURN TO LAUNCHER", () => {
      this.actions.onReturnToLauncher();
    });

    outcomeTop.appendChild(outcomeHeading);
    outcomeTop.appendChild(outcomeSub);
    outcomeTop.appendChild(summaryCard);
    outcomeTop.appendChild(victoryList);
    outcomeTop.appendChild(defeatList);
    const outcomeFooter = doc.createElement("div");
    outcomeFooter.className = "hb-hint-footer";
    outcomeOverlay.appendChild(outcomeTop);
    outcomeOverlay.appendChild(outcomeFooter);
    stage.appendChild(outcomeOverlay);

    this.outcomeOverlay = outcomeOverlay;
    this.outcomeHeadingEl = outcomeHeading;
    this.outcomeSubEl = outcomeSub;
    this.outcomeVictoryList = victoryList;
    this.outcomeDefeatList = defeatList;
    this.outcomeHintFooter = outcomeFooter;

    this.refreshMenuFocusStyles("title");
    this.refreshSliderFocusStyles();
    this.refreshShrineFocusStyles();
  }

  private bindClick(el: HTMLElement, onClickAction: () => void): void {
    const handler = (ev: Event): void => {
      if (this.disposed || !isPrimaryClick(ev)) return;
      onClickAction();
    };
    if (typeof el.addEventListener === "function") {
      el.addEventListener("click", handler);
      this.cleanupListeners.push(() => {
        if (typeof el.removeEventListener === "function") {
          el.removeEventListener("click", handler);
        }
      });
    }
  }

  private bindHoverAndClick(
    el: HTMLElement,
    onEnterAction: () => void,
    onClickAction: () => void,
  ): void {
    const onEnter = (): void => {
      if (this.disposed) return;
      onEnterAction();
    };
    const onClick = (ev: Event): void => {
      if (this.disposed || !isPrimaryClick(ev)) return;
      onClickAction();
    };
    if (typeof el.addEventListener === "function") {
      el.addEventListener("mouseenter", onEnter);
      el.addEventListener("click", onClick);
      this.cleanupListeners.push(() => {
        if (typeof el.removeEventListener === "function") {
          el.removeEventListener("mouseenter", onEnter);
          el.removeEventListener("click", onClick);
        }
      });
    }
  }

  private appendStatCell(parent: HTMLElement, label: string): HTMLDivElement {
    const cell = this.doc.createElement("div");
    cell.className = "hb-stat-cell";
    const labelEl = this.doc.createElement("div");
    labelEl.className = "hb-stat-label";
    labelEl.textContent = label;
    const valEl = this.doc.createElement("div");
    valEl.className = "hb-stat-value";
    valEl.textContent = "0";
    cell.appendChild(labelEl);
    cell.appendChild(valEl);
    parent.appendChild(cell);
    return valEl;
  }

  private registerMenuButton(
    parent: HTMLElement,
    mode: "title" | "paused" | "victory" | "defeat",
    label: string,
    onActivate: () => void,
  ): MenuButtonBinding {
    const button = this.doc.createElement("button");
    button.type = "button";
    button.className = "hb-sword-btn";
    const labelSpan = this.doc.createElement("span");
    labelSpan.textContent = label;
    button.appendChild(labelSpan);

    const list = this.menuButtons[mode];
    const index = list.length;

    this.bindHoverAndClick(
      button,
      () => {
        this.focusedIndex = index;
        this.refreshMenuFocusStyles(mode);
      },
      () => {
        this.focusedIndex = index;
        this.refreshMenuFocusStyles(mode);
        onActivate();
      },
    );

    parent.appendChild(button);
    const binding: MenuButtonBinding = { element: button, labelEl: labelSpan, onActivate };
    list.push(binding);
    return binding;
  }

  private renderPromptInto(
    parent: HTMLElement,
    inputMode: InputMode,
    xboxTokens: readonly InlineHintToken[],
    kbmKeys: readonly string[],
    sizePx = 20,
  ): void {
    parent.textContent = "";
    if (inputMode === "gamepad") {
      appendInlineHintElements(this.doc, parent, xboxTokens, { sizePx, inline: true });
      return;
    }
    for (let i = 0; i < kbmKeys.length; i += 1) {
      if (i > 0) {
        const sep = this.doc.createElement("span");
        sep.textContent = "/";
        parent.appendChild(sep);
      }
      const key = this.doc.createElement("span");
      key.className = "hb-keycap";
      key.textContent = kbmKeys[i] ?? "";
      parent.appendChild(key);
    }
  }

  private renderFooterHints(
    footer: HTMLElement,
    inputMode: InputMode,
    items: readonly { readonly glyph: XboxGlyphId; readonly key: string; readonly label: string }[],
  ): void {
    footer.textContent = "";
    for (const item of items) {
      const wrap = this.doc.createElement("span");
      wrap.className = "hb-prompt-inline";
      if (inputMode === "gamepad") {
        wrap.appendChild(
          createXboxGlyphElement(this.doc, item.glyph, { sizePx: 20, inline: true }),
        );
      } else {
        const keycap = this.doc.createElement("span");
        keycap.className = "hb-keycap";
        keycap.textContent = item.key;
        wrap.appendChild(keycap);
      }
      const txt = this.doc.createElement("span");
      txt.textContent = item.label;
      wrap.appendChild(txt);
      footer.appendChild(wrap);
    }
  }

  private rebuildInputModeElements(inputMode: InputMode): void {
    this.controlsTableEl.textContent = "";
    for (const row of CONTROLS_ROWS) {
      const rowEl = this.doc.createElement("div");
      rowEl.className = "hb-control-row";
      const actEl = this.doc.createElement("span");
      actEl.textContent = row.action;
      const bindEl = this.doc.createElement("span");
      bindEl.className = "hb-prompt-inline";
      this.renderPromptInto(bindEl, inputMode, row.xbox, row.kbm, 20);
      rowEl.appendChild(actEl);
      rowEl.appendChild(bindEl);
      this.controlsTableEl.appendChild(rowEl);
    }

    this.controlsTipsEl.textContent = "";
    for (const tip of COMBAT_TIPS) {
      const card = this.doc.createElement("div");
      card.className = "hb-tip-card";
      card.style.borderLeftColor = tip.accent;
      const heading = this.doc.createElement("div");
      heading.className = "hb-tip-title";
      heading.style.color = tip.accent;
      heading.textContent = tip.title;
      const body = this.doc.createElement("div");
      if (inputMode === "gamepad") {
        appendInlineHintElements(this.doc, body, tip.xbox, { sizePx: 18, inline: true });
      } else {
        body.textContent = tip.kbm.join(" ");
      }
      card.appendChild(heading);
      card.appendChild(body);
      this.controlsTipsEl.appendChild(card);
    }

    this.renderFooterHints(this.titleHintFooter, inputMode, [
      { glyph: "DPAD", key: "W/S", label: "Navigate" },
      { glyph: "A", key: "ENTER", label: "Select" },
      { glyph: "B", key: "ESC", label: "Launcher" },
    ]);
    this.renderFooterHints(this.pauseHintFooter, inputMode, [
      { glyph: "DPAD", key: "W/S/A/D", label: "Navigate / Adjust" },
      { glyph: "A", key: "ENTER", label: "Confirm" },
      { glyph: "B", key: "ESC", label: "Resume / Close" },
    ]);
    this.renderFooterHints(this.shrineHintFooter, inputMode, [
      { glyph: "DPAD", key: "WASD", label: "Category & Upgrade" },
      { glyph: "A", key: "ENTER", label: "Forge / Equip" },
      { glyph: "B", key: "ESC", label: "Exit Shrine" },
    ]);
    this.renderFooterHints(this.outcomeHintFooter, inputMode, [
      { glyph: "DPAD", key: "W/S", label: "Navigate" },
      { glyph: "A", key: "ENTER", label: "Confirm" },
      { glyph: "B", key: "ESC", label: "Title" },
    ]);
  }

  private cycleTitleDifficultyPreset(dir: 1 | -1): void {
    const cur = this.currentSliders?.preset ?? "hurt-me-plenty";
    const curIdx = cur === "custom" ? 1 : Math.max(0, PRESET_ORDER.indexOf(cur));
    const nextIdx = (curIdx + dir + PRESET_ORDER.length) % PRESET_ORDER.length;
    const nextPreset = PRESET_ORDER[nextIdx] ?? "hurt-me-plenty";
    this.actions.onApplyDifficultyPreset(nextPreset);
  }

  private renderRecordsStrip(records: HellbreakerRecords): void {
    const fastest = records.fastestClearSec > 0 ? formatHudTime(records.fastestClearSec) : "--:--";
    const key = `${String(records.bestScore)}|${String(records.bestWave)}|${String(records.totalParries)}|${fastest}`;
    if (key === this.lastRecordsKey) return;
    this.lastRecordsKey = key;

    this.titleRecordsEl.textContent = "";
    const entries: readonly [string, string][] = [
      ["BEST SCORE", String(records.bestScore)],
      ["BEST WAVE", `${String(records.bestWave)} / ${String(TOTAL_WAVES)}`],
      ["TOTAL PARRIES", String(records.totalParries)],
      ["FASTEST CLEAR", fastest],
    ];
    for (const [label, value] of entries) {
      const span = this.doc.createElement("span");
      span.textContent = `${label} `;
      const strong = this.doc.createElement("strong");
      strong.textContent = value;
      span.appendChild(strong);
      this.titleRecordsEl.appendChild(span);
    }
  }

  private syncSliders(sliders: DifficultySliders): void {
    this.currentSliders = sliders;
    const key = `${sliders.preset}|${String(sliders.gameSpeed)}|${String(sliders.parryWindowTier)}|${String(sliders.projectileSpeedTier)}|${String(sliders.dazeDurationScale)}|${String(sliders.damageToPlayerScale)}|${String(sliders.damageToDemonsScale)}`;
    if (key === this.lastSlidersKey) return;
    this.lastSlidersKey = key;

    const presetName = PRESET_LABELS[sliders.preset];
    this.titleDifficultyLabelEl.textContent = `DIFFICULTY: ${presetName}`;
    this.slidersPresetBadgeEl.textContent = presetName;

    for (const [presetId, btn] of this.presetButtons) {
      btn.classList.toggle("is-active", sliders.preset === presetId);
    }

    for (let i = 0; i < SLIDER_SPECS.length; i += 1) {
      const spec = SLIDER_SPECS[i];
      const row = this.sliderRows[i];
      if (!spec || !row) continue;
      const val = spec.valueOf(sliders);
      const pct = Math.max(
        0,
        Math.min(100, Math.round(((val - spec.min) / (spec.max - spec.min)) * 100)),
      );
      row.fillEl.style.width = `${String(pct)}%`;
      row.valueEl.textContent = spec.format(sliders);
    }
  }

  private syncShrine(
    currencies: CurrencyState,
    purchased: readonly ShrineUpgradeId[],
    equippedRune: ShieldRuneId,
    equippedMelee: MeleeWeaponId,
    unlockedMelees: readonly MeleeWeaponId[],
  ): void {
    const key = `${String(currencies.gold)}|${String(currencies.rubies)}|${String(currencies.wraithstones)}|${purchased.join(",")}|${equippedRune}|${equippedMelee}|${unlockedMelees.join(",")}`;
    if (key === this.lastShrineKey) return;
    this.lastShrineKey = key;

    this.shrineWalletGoldEl.textContent = String(currencies.gold);
    this.shrineWalletRubyEl.textContent = String(currencies.rubies);
    this.shrineWalletWraithEl.textContent = String(currencies.wraithstones);

    const purchasedSet = new Set<ShrineUpgradeId>(purchased);
    for (const cat of SHRINE_CATEGORIES) {
      const rows = this.shrineRowsByCat.get(cat) ?? [];
      let affordableCount = 0;
      let ownedCount = 0;
      for (const row of rows) {
        const owned = purchasedSet.has(row.def.id);
        const reqMet = row.def.requires === undefined || purchasedSet.has(row.def.requires);
        const affordable = canPurchaseShrineUpgrade(row.def.id, currencies, purchasedSet);
        if (owned) ownedCount += 1;
        if (affordable) affordableCount += 1;

        row.buttonEl.classList.toggle("is-owned", owned);
        row.buttonEl.classList.toggle("is-locked", !owned && (!reqMet || !affordable));

        row.costEl.textContent = "";
        row.costEl.classList.toggle("is-owned", owned);
        row.costEl.classList.toggle("is-locked", !owned && !reqMet);
        if (owned) {
          row.costEl.textContent = "OWNED";
        } else if (!reqMet) {
          row.costEl.textContent = "LOCKED";
        } else {
          if (row.def.costGold > 0) {
            row.costEl.appendChild(buildCurrencyIconSvg(this.doc, "gold", { size: 15 }));
            const g = this.doc.createElement("span");
            g.textContent = String(row.def.costGold);
            row.costEl.appendChild(g);
          }
          if (row.def.costRubies > 0) {
            row.costEl.appendChild(buildCurrencyIconSvg(this.doc, "ruby", { size: 15 }));
            const r = this.doc.createElement("span");
            r.textContent = String(row.def.costRubies);
            row.costEl.appendChild(r);
          }
          if (row.def.costWraithstones > 0) {
            row.costEl.appendChild(buildCurrencyIconSvg(this.doc, "wraithstone", { size: 15 }));
            const w = this.doc.createElement("span");
            w.textContent = String(row.def.costWraithstones);
            row.costEl.appendChild(w);
          }
        }
      }

      const cardEl = this.shrineCardEls.get(cat);
      const badgeEl = this.shrineBadgeEls.get(cat);
      if (cardEl) {
        cardEl.dataset["affordable"] = affordableCount > 0 ? "true" : "false";
      }
      if (badgeEl) {
        badgeEl.textContent =
          ownedCount === rows.length
            ? "MASTERED"
            : affordableCount > 0
              ? "UPGRADES AVAILABLE!"
              : "INSUFFICIENT RESOURCES";
      }
    }

    for (const runeBtn of this.shrineRuneBtns) {
      const active = runeBtn.id === equippedRune;
      runeBtn.buttonEl.classList.toggle("is-equipped", active);
      runeBtn.statusEl.textContent = active ? "ON" : "";
    }

    for (const meleeBtn of this.shrineMeleeBtns) {
      const unlocked = unlockedMelees.includes(meleeBtn.id);
      const active = meleeBtn.id === equippedMelee;
      meleeBtn.buttonEl.classList.toggle("is-equipped", active);
      meleeBtn.buttonEl.classList.toggle("is-locked", !unlocked);
      meleeBtn.statusEl.textContent = active ? "ON" : unlocked ? "EQUIP" : "LOCK";
    }

    this.refreshShrineFocusStyles();
  }

  private syncWeaponWheel(state: HellbreakerHudRenderState): void {
    const { snapshot, weaponWheelHovered } = state;
    const visible =
      snapshot.mode === "playing" && snapshot.weaponWheelOpen && !snapshot.atlan.active;
    const { player } = snapshot;

    const hoveredId =
      weaponWheelHovered ?? WEAPON_ORDER[this.wheelFocusIndex] ?? player.equippedWeapon;
    const ammoKey = `${String(player.ammo.shells)}:${String(player.ammo.spikes)}:${String(player.ammo.cells)}:${String(player.ammo.cores)}:${String(player.ammo.bfcBolts)}`;
    const key = `${visible ? "1" : "0"}|${player.equippedWeapon}|${hoveredId}|${player.equippedMelee}|${player.equippedRune}|${ammoKey}`;
    if (key === this.lastWheelKey) return;
    this.lastWheelKey = key;

    this.wheelBackdrop.classList.toggle("hb-hidden", !visible);
    if (!visible) return;

    for (const node of this.wheelNodes) {
      const pool = getAmmoForWeapon(player.ammo, node.weaponId);
      node.ammoEl.textContent = `${String(pool.current)}/${String(pool.max)}`;
      node.buttonEl.classList.toggle("is-equipped", node.weaponId === player.equippedWeapon);
      node.buttonEl.classList.toggle("is-hovered", node.weaponId === hoveredId);
    }

    const focusDef = WEAPON_DEFS[hoveredId];
    const focusAmmo = getAmmoForWeapon(player.ammo, hoveredId);
    this.wheelHubNameEl.textContent = focusDef.name;
    this.wheelHubAmmoEl.textContent = `${String(focusAmmo.current)} / ${String(focusAmmo.max)}`;
    this.wheelHubMetaEl.textContent = `${MELEE_DEFS[player.equippedMelee].name} · ${SHIELD_RUNE_DEFS[player.equippedRune].name}`;
    this.wheelQuickMeleeBtn.textContent = `MELEE: ${MELEE_DEFS[player.equippedMelee].name.toUpperCase()}`;
    this.wheelQuickRuneBtn.textContent = `RUNE: ${SHIELD_RUNE_DEFS[player.equippedRune].name.toUpperCase()}`;
  }

  private refreshMenuFocusStyles(mode: GameMode): void {
    if (mode === "playing" || mode === "shrine") return;
    const list = this.menuButtons[mode];
    if (list.length === 0) return;
    const clamped = ((this.focusedIndex % list.length) + list.length) % list.length;
    this.focusedIndex = clamped;
    for (let i = 0; i < list.length; i += 1) {
      const btn = list[i];
      if (!btn) continue;
      btn.element.classList.toggle("is-focused", i === clamped);
    }
  }

  private refreshSliderFocusStyles(): void {
    const total = SLIDER_SPECS.length + 1;
    const clamped = ((this.sliderFocusRow % total) + total) % total;
    this.sliderFocusRow = clamped;
    this.slidersPresetRowEl.classList.toggle("is-focused", clamped === 0);
    for (let i = 0; i < this.sliderRows.length; i += 1) {
      const row = this.sliderRows[i];
      if (!row) continue;
      row.rowEl.classList.toggle("is-focused", clamped === i + 1);
    }
  }

  private getShrineColumnItemCount(colIndex: number): number {
    const cat = SHRINE_CATEGORIES[colIndex] ?? "guns";
    const upgradeCount = (this.shrineRowsByCat.get(cat) ?? []).length;
    if (cat === "shield") return upgradeCount + this.shrineRuneBtns.length;
    if (cat === "melee") return upgradeCount + this.shrineMeleeBtns.length;
    return upgradeCount;
  }

  private refreshShrineFocusStyles(): void {
    const colCount = SHRINE_CATEGORIES.length;
    const col = ((this.shrineColIndex % colCount) + colCount) % colCount;
    this.shrineColIndex = col;
    const itemCount = Math.max(1, this.getShrineColumnItemCount(col));
    const row = ((this.shrineRowIndex % itemCount) + itemCount) % itemCount;
    this.shrineRowIndex = row;

    for (let c = 0; c < colCount; c += 1) {
      const cat = SHRINE_CATEGORIES[c];
      if (!cat) continue;
      const cardEl = this.shrineCardEls.get(cat);
      const isColActive = c === col;
      const isAffordable = cardEl?.dataset["affordable"] === "true";
      cardEl?.classList.toggle("is-active", isColActive);
      cardEl?.classList.toggle("is-secondary", !isColActive && isAffordable);

      const rows = this.shrineRowsByCat.get(cat) ?? [];
      for (let r = 0; r < rows.length; r += 1) {
        rows[r]?.buttonEl.classList.toggle("is-focused", isColActive && r === row);
      }

      if (cat === "shield") {
        for (let ri = 0; ri < this.shrineRuneBtns.length; ri += 1) {
          this.shrineRuneBtns[ri]?.buttonEl.classList.toggle(
            "is-focused",
            isColActive && rows.length + ri === row,
          );
        }
      } else if (cat === "melee") {
        for (let mi = 0; mi < this.shrineMeleeBtns.length; mi += 1) {
          this.shrineMeleeBtns[mi]?.buttonEl.classList.toggle(
            "is-focused",
            isColActive && rows.length + mi === row,
          );
        }
      }
    }
  }

  private activateFocusedShrineItem(): void {
    const cat = SHRINE_CATEGORIES[this.shrineColIndex] ?? "guns";
    const rows = this.shrineRowsByCat.get(cat) ?? [];
    if (this.shrineRowIndex < rows.length) {
      const target = rows[this.shrineRowIndex];
      if (target) {
        this.actions.onBuyShrineUpgrade(target.def.id);
      }
      return;
    }
    const extraIdx = this.shrineRowIndex - rows.length;
    if (cat === "shield") {
      const runeBtn = this.shrineRuneBtns[extraIdx];
      if (runeBtn) this.actions.onEquipRune(runeBtn.id);
    } else if (cat === "melee") {
      const meleeBtn = this.shrineMeleeBtns[extraIdx];
      if (meleeBtn && this.currentUnlockedMelees.includes(meleeBtn.id)) {
        this.actions.onEquipMelee(meleeBtn.id);
      }
    }
  }

  hideAll(): void {
    if (this.disposed) return;
    this.lastMode = null;
    this.lastWheelKey = "";
    this.titleOverlay.classList.add("hb-hidden");
    this.pauseOverlay.classList.add("hb-hidden");
    this.shrineOverlay.classList.add("hb-hidden");
    this.outcomeOverlay.classList.add("hb-hidden");
    this.wheelBackdrop.classList.add("hb-hidden");
  }

  sync(state: HellbreakerHudRenderState): void {
    if (this.disposed) return;
    const { snapshot, inputMode, records, muted } = state;
    const { mode, player } = snapshot;

    this.currentUnlockedMelees = player.unlockedMelees;
    this.currentEquippedMelee = player.equippedMelee;
    this.currentEquippedRune = player.equippedRune;

    if (this.lastInputMode !== inputMode) {
      this.lastInputMode = inputMode;
      this.rebuildInputModeElements(inputMode);
    }

    if (this.lastMode !== mode) {
      this.lastMode = mode;
      this.focusedIndex = 0;
      if (mode !== "paused") {
        this.controlsGuideOpen = false;
        this.slidersPanelOpen = false;
        this.controlsPanel.classList.add("hb-hidden");
        this.slidersPanel.classList.add("hb-hidden");
      }
      this.titleOverlay.classList.toggle("hb-hidden", mode !== "title");
      this.pauseOverlay.classList.toggle("hb-hidden", mode !== "paused");
      this.shrineOverlay.classList.toggle("hb-hidden", mode !== "shrine");
      const isOutcome = mode === "victory" || mode === "defeat";
      this.outcomeOverlay.classList.toggle("hb-hidden", !isOutcome);

      if (isOutcome) {
        this.outcomeOverlay.dataset["overlay"] = mode;
        this.outcomeHeadingEl.textContent =
          mode === "victory" ? "SIEGE BROKEN" : "FALLEN IN BATTLE";
        this.outcomeHeadingEl.classList.toggle("is-victory", mode === "victory");
        this.outcomeHeadingEl.classList.toggle("is-defeat", mode === "defeat");
        this.outcomeSubEl.textContent =
          mode === "victory"
            ? "HELL TITAN DESTROYED · SENTINEL COURTYARD PURGED"
            : "THE SLAYER HAS FALLEN — RISE AGAIN";
        this.outcomeVictoryList.classList.toggle("hb-hidden", mode !== "victory");
        this.outcomeDefeatList.classList.toggle("hb-hidden", mode !== "defeat");
      }

      if (mode === "shrine") {
        this.refreshShrineFocusStyles();
      } else {
        this.refreshMenuFocusStyles(mode);
      }
    }

    if (this.lastMuted !== muted) {
      this.lastMuted = muted;
      this.muteLabelEl.textContent = muted ? "AUDIO: MUTED" : "AUDIO: ON";
    }

    this.syncSliders(snapshot.sliders);

    if (mode === "title") {
      this.renderRecordsStrip(records);
    }

    if (mode === "paused") {
      const zoneLabel = SIEGE_ZONE_LABELS[snapshot.activeZone];
      const waveKey = `${zoneLabel}|${String(snapshot.wave)}/${String(snapshot.totalWaves)}`;
      if (waveKey !== this.lastPauseWaveKey) {
        this.lastPauseWaveKey = waveKey;
        this.pauseSubEl.textContent = `${zoneLabel} · WAVE ${String(snapshot.wave)}/${String(snapshot.totalWaves)}`;
      }
    }

    if (mode === "shrine") {
      this.syncShrine(
        snapshot.currencies,
        snapshot.purchasedUpgrades,
        player.equippedRune,
        player.equippedMelee,
        player.unlockedMelees,
      );
    }

    if (mode === "victory" || mode === "defeat") {
      const clearStr = formatHudTime(snapshot.elapsedSec);
      const outcomeKey = `${mode}|${String(snapshot.score)}|${String(snapshot.wave)}|${String(snapshot.parriesCount)}|${String(snapshot.gloryStrikesCount)}|${clearStr}|${String(records.bestScore)}`;
      if (outcomeKey !== this.lastOutcomeKey) {
        this.lastOutcomeKey = outcomeKey;
        this.outcomeStatScore.textContent = String(snapshot.score);
        this.outcomeStatWaves.textContent = `${String(snapshot.wave)} / ${String(snapshot.totalWaves)}`;
        this.outcomeStatParries.textContent = String(snapshot.parriesCount);
        this.outcomeStatGlories.textContent = String(snapshot.gloryStrikesCount);
        this.outcomeStatTime.textContent = clearStr;
        this.outcomeStatBest.textContent = String(Math.max(records.bestScore, snapshot.score));
      }
    }

    this.syncWeaponWheel(state);
  }

  handleMenuNav(nav: HudMenuNavInput, mode: GameMode): boolean {
    if (this.disposed) return false;

    // Weapon wheel nav while playing
    if (mode === "playing") {
      if (this.wheelBackdrop.classList.contains("hb-hidden")) {
        return false;
      }
      const total = WEAPON_ORDER.length;
      if (nav.left || nav.up) {
        this.wheelFocusIndex = (this.wheelFocusIndex - 1 + total) % total;
        const w = WEAPON_ORDER[this.wheelFocusIndex];
        if (w) this.actions.onSelectWeaponWheel(w);
        return true;
      }
      if (nav.right || nav.down) {
        this.wheelFocusIndex = (this.wheelFocusIndex + 1) % total;
        const w = WEAPON_ORDER[this.wheelFocusIndex];
        if (w) this.actions.onSelectWeaponWheel(w);
        return true;
      }
      if (nav.confirm) {
        const w = WEAPON_ORDER[this.wheelFocusIndex];
        if (w) this.actions.onSelectWeaponWheel(w);
        return true;
      }
      return false;
    }

    // Sentinel Shrine 3-card navigation
    if (mode === "shrine") {
      if (nav.cancel) {
        this.actions.onCloseShrine();
        return true;
      }
      if (nav.left || nav.tabLeft) {
        this.shrineColIndex =
          (this.shrineColIndex - 1 + SHRINE_CATEGORIES.length) % SHRINE_CATEGORIES.length;
        const maxRows = this.getShrineColumnItemCount(this.shrineColIndex);
        this.shrineRowIndex = Math.min(this.shrineRowIndex, Math.max(0, maxRows - 1));
        this.refreshShrineFocusStyles();
        return true;
      }
      if (nav.right || nav.tabRight) {
        this.shrineColIndex = (this.shrineColIndex + 1) % SHRINE_CATEGORIES.length;
        const maxRows = this.getShrineColumnItemCount(this.shrineColIndex);
        this.shrineRowIndex = Math.min(this.shrineRowIndex, Math.max(0, maxRows - 1));
        this.refreshShrineFocusStyles();
        return true;
      }
      if (nav.up) {
        const count = this.getShrineColumnItemCount(this.shrineColIndex);
        this.shrineRowIndex = (this.shrineRowIndex - 1 + count) % count;
        this.refreshShrineFocusStyles();
        return true;
      }
      if (nav.down) {
        const count = this.getShrineColumnItemCount(this.shrineColIndex);
        this.shrineRowIndex = (this.shrineRowIndex + 1) % count;
        this.refreshShrineFocusStyles();
        return true;
      }
      if (nav.confirm) {
        this.activateFocusedShrineItem();
        return true;
      }
      return false;
    }

    // Pause menu sub-panel navigation (Difficulty Sliders & Tab switching)
    if (mode === "paused") {
      if (nav.tabLeft || nav.tabRight) {
        if (this.slidersPanelOpen) {
          this.setControlsGuideOpen(true);
        } else {
          this.setSlidersPanelOpen(true);
        }
        return true;
      }

      if (this.slidersPanelOpen) {
        if (nav.cancel) {
          this.setSlidersPanelOpen(false);
          return true;
        }
        const totalRows = SLIDER_SPECS.length + 1;
        if (nav.up) {
          this.sliderFocusRow = (this.sliderFocusRow - 1 + totalRows) % totalRows;
          this.refreshSliderFocusStyles();
          return true;
        }
        if (nav.down) {
          this.sliderFocusRow = (this.sliderFocusRow + 1) % totalRows;
          this.refreshSliderFocusStyles();
          return true;
        }
        if (nav.left || nav.right || nav.confirm) {
          const dir: 1 | -1 = nav.left ? -1 : 1;
          if (this.sliderFocusRow === 0) {
            this.cycleTitleDifficultyPreset(dir);
          } else {
            const spec = SLIDER_SPECS[this.sliderFocusRow - 1];
            if (spec) {
              this.actions.onChangeSlider(spec.key, dir);
            }
          }
          return true;
        }
        return false;
      }

      if (nav.cancel) {
        if (this.controlsGuideOpen) {
          this.setControlsGuideOpen(false);
          return true;
        }
        this.actions.onResume();
        return true;
      }
    }

    if (nav.cancel) {
      if (mode === "title") {
        this.actions.onReturnToLauncher();
        return true;
      }
      this.actions.onReturnToTitle();
      return true;
    }

    const list = this.menuButtons[mode];
    const count = list.length;
    if (count === 0) return false;

    // On Title screen, Left/Right adjusts Difficulty Preset when focused on row 1
    if (mode === "title" && this.focusedIndex === 1 && (nav.left || nav.right)) {
      this.cycleTitleDifficultyPreset(nav.left ? -1 : 1);
      return true;
    }

    if (nav.up || nav.left) {
      this.focusedIndex = (this.focusedIndex - 1 + count) % count;
      this.refreshMenuFocusStyles(mode);
      return true;
    }

    if (nav.down || nav.right) {
      this.focusedIndex = (this.focusedIndex + 1) % count;
      this.refreshMenuFocusStyles(mode);
      return true;
    }

    if (nav.confirm) {
      const clamped = ((this.focusedIndex % count) + count) % count;
      this.focusedIndex = clamped;
      list[clamped]?.onActivate();
      return true;
    }

    return false;
  }

  setControlsGuideOpen(open: boolean): void {
    this.controlsGuideOpen = open;
    if (open && this.slidersPanelOpen) {
      this.slidersPanelOpen = false;
      this.slidersPanel.classList.add("hb-hidden");
    }
    this.controlsPanel.classList.toggle("hb-hidden", !open);
  }

  isControlsGuideOpen(): boolean {
    return this.controlsGuideOpen;
  }

  setSlidersPanelOpen(open: boolean): void {
    this.slidersPanelOpen = open;
    if (open && this.controlsGuideOpen) {
      this.controlsGuideOpen = false;
      this.controlsPanel.classList.add("hb-hidden");
    }
    this.slidersPanel.classList.toggle("hb-hidden", !open);
    if (open) {
      this.refreshSliderFocusStyles();
    }
  }

  isSlidersPanelOpen(): boolean {
    return this.slidersPanelOpen;
  }

  getFocusedMenuIndex(): number {
    return this.focusedIndex;
  }

  setFocusedMenuIndex(index: number): void {
    const mode =
      this.lastMode && this.lastMode !== "playing" && this.lastMode !== "shrine"
        ? this.lastMode
        : "title";
    const count = this.menuButtons[mode].length;
    if (count === 0) {
      this.focusedIndex = Math.max(0, Math.floor(index));
      return;
    }
    const safe = Math.floor(Number.isFinite(index) ? index : 0);
    this.focusedIndex = ((safe % count) + count) % count;
    this.refreshMenuFocusStyles(mode);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const cleanup of this.cleanupListeners) {
      cleanup();
    }
    this.cleanupListeners.length = 0;
  }
}
