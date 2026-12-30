import { describe, expect, it, vi } from "vitest";
import { DEFAULT_DIFFICULTY_SLIDERS } from "./constants.ts";
import { HellbreakerHud } from "./hud.ts";
import { buildHellbreakerStyles } from "./hudStyles.ts";
import type {
  AmmoPools,
  AtlanState,
  BossHudState,
  CurrencyState,
  DifficultySliders,
  EnemyState,
  GameMode,
  HellbreakerHudActions,
  HellbreakerHudRenderState,
  HellbreakerRecords,
  HudMenuNavInput,
  InputMode,
  MeleeWeaponId,
  PickupKind,
  PlayerState,
  ProjectileState,
  ShieldRuneId,
  ShieldState,
  SiegeZoneId,
  SimEvent,
  SimSnapshot,
  SlayerPortraitMood,
  WeaponId,
} from "./types.ts";
import { WEAPON_ORDER } from "./weapons.ts";

class FakeClassList {
  private readonly set = new Set<string>();

  setFromString(value: string): void {
    this.set.clear();
    for (const part of value.split(/\s+/)) {
      if (part) this.set.add(part);
    }
  }

  toString(): string {
    return [...this.set].join(" ");
  }

  contains(cls: string): boolean {
    return this.set.has(cls);
  }

  add(cls: string): void {
    this.set.add(cls);
  }

  remove(cls: string): void {
    this.set.delete(cls);
  }

  toggle(cls: string, force?: boolean): boolean {
    const next = force ?? !this.set.has(cls);
    if (next) this.set.add(cls);
    else this.set.delete(cls);
    return next;
  }
}

class FakeElement {
  readonly tagName: string;
  readonly ownerDocument: FakeDocument;
  readonly classList = new FakeClassList();
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  readonly children: FakeElement[] = [];
  private readonly listeners = new Map<string, ((ev: unknown) => void)[]>();
  private _textContent = "";
  textMutations = 0;
  attrMutations = 0;
  parentNode: FakeElement | null = null;
  type = "";
  src = "";
  alt = "";
  draggable = false;
  clientWidth = 1280;
  clientHeight = 720;

  constructor(tagName: string, doc: FakeDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = doc;
  }

  get className(): string {
    return this.classList.toString();
  }

  set className(val: string) {
    this.classList.setFromString(val);
  }

  get textContent(): string {
    return this._textContent;
  }

  set textContent(val: string) {
    this._textContent = val;
    this.textMutations += 1;
    if (val === "") {
      this.children.length = 0;
    }
  }

  appendChild(child: FakeElement): FakeElement {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  setAttribute(name: string, value: string): void {
    this.attrMutations += 1;
    this.attributes.set(name, value);
    if (name === "class") {
      this.classList.setFromString(value);
    }
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  addEventListener(type: string, fn: (ev: unknown) => void): void {
    const arr = this.listeners.get(type) ?? [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }

  removeEventListener(type: string, fn: (ev: unknown) => void): void {
    const arr = this.listeners.get(type);
    if (!arr) return;
    const idx = arr.indexOf(fn);
    if (idx >= 0) arr.splice(idx, 1);
  }

  dispatch(type: string, ev: unknown = {}): void {
    const arr = this.listeners.get(type) ?? [];
    for (const fn of [...arr]) {
      fn(ev);
    }
  }

  remove(): void {
    if (!this.parentNode) return;
    const idx = this.parentNode.children.indexOf(this);
    if (idx >= 0) this.parentNode.children.splice(idx, 1);
    this.parentNode = null;
  }

  findAll(predicate: (el: FakeElement) => boolean, out: FakeElement[] = []): FakeElement[] {
    if (predicate(this)) out.push(this);
    for (const child of this.children) {
      child.findAll(predicate, out);
    }
    return out;
  }

  findOne(predicate: (el: FakeElement) => boolean): FakeElement | null {
    return this.findAll(predicate)[0] ?? null;
  }
}

class FakeDocument {
  createElement(tag: string): FakeElement {
    return new FakeElement(tag, this);
  }

  createElementNS(_ns: string, tag: string): FakeElement {
    return new FakeElement(tag, this);
  }
}

function createActions(): HellbreakerHudActions {
  return {
    onStartRun: vi.fn(),
    onResume: vi.fn(),
    onRestart: vi.fn(),
    onRetryWave: vi.fn(),
    onReturnToTitle: vi.fn(),
    onReturnToLauncher: vi.fn(),
    onToggleMute: vi.fn(),
    onCloseShrine: vi.fn(),
    onBuyShrineUpgrade: vi.fn(),
    onEquipMelee: vi.fn(),
    onEquipRune: vi.fn(),
    onSelectWeaponWheel: vi.fn(),
    onChangeSlider: vi.fn(),
    onApplyDifficultyPreset: vi.fn(),
  };
}

const EMPTY_NAV: HudMenuNavInput = {
  up: false,
  down: false,
  left: false,
  right: false,
  confirm: false,
  cancel: false,
};

function makeRenderState(overrides?: {
  mode?: GameMode;
  inputMode?: InputMode;
  pointerLocked?: boolean;
  muted?: boolean;
  waveBannerText?: string | null;
  waveBannerTimer?: number;
  toastText?: string | null;
  weaponWheelHovered?: WeaponId | null;
  recentEvents?: readonly SimEvent[];
  records?: Partial<HellbreakerRecords>;
  snapshot?: Partial<SimSnapshot>;
  player?: Partial<PlayerState>;
  ammo?: Partial<AmmoPools>;
  currencies?: Partial<CurrencyState>;
  sliders?: Partial<DifficultySliders>;
  boss?: Partial<BossHudState>;
  atlan?: Partial<AtlanState>;
}): HellbreakerHudRenderState {
  const ammo: AmmoPools = {
    shells: 14,
    maxShells: 18,
    spikes: 60,
    maxSpikes: 90,
    cells: 80,
    maxCells: 120,
    cores: 8,
    maxCores: 12,
    bfcBolts: 1,
    maxBfcBolts: 2,
    ...overrides?.ammo,
  };

  const player: PlayerState = {
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    pitch: 0,
    grounded: true,
    sprinting: false,
    stridePhase: 0,
    moveSpeedNorm: 0,
    hp: 100,
    maxHp: 100,
    armor: 25,
    maxArmor: 50,
    shells: ammo.shells,
    maxShells: ammo.maxShells,
    ammo,
    equippedWeapon: "combat-shotgun",
    previousWeapon: "super-shotgun",
    weaponSwapTimer: 0,
    weaponSwapDuration: 0.32,
    weaponCooldown: 0,
    weaponRecoil: 0,
    acceleratorHeat: 0,
    chainshotCharge: 0,
    chainshotParryCharged: false,
    impalerEmpowered: false,
    equippedMelee: "gauntlet",
    unlockedMelees: ["gauntlet"],
    equippedRune: "ground-fissure",
    runeCooldownTimer: 0,
    autoTurretTimer: 0,
    shieldState: "ready",
    shieldHp: 150,
    maxShieldHp: 150,
    shieldRaiseProgress: 0,
    guardBreakTimer: 0,
    parryWindowTimer: 0,
    parryFlashTimer: 0,
    shieldCharge: {
      active: false,
      timer: 0,
      maxDuration: 0.65,
      targetEnemyId: null,
      dirX: 0,
      dirZ: -1,
      cooldown: 0,
    },
    meleeCharges: 3,
    maxMeleeCharges: 3,
    meleeRechargeProgress: 0,
    meleeComboStep: 0,
    meleeAnimTimer: 0,
    meleeAnimDuration: 0.28,
    gloryStrikeTimer: 0,
    gloryStrikeTargetId: null,
    gloryLockTargetId: null,
    invulnTimer: 0,
    shotgunCooldown: 0,
    shotgunRecoil: 0,
    muzzleFlashTimer: 0,
    hitMarkerTimer: 0,
    killMarkerTimer: 0,
    damageFlashTimer: 0,
    damageDirectionRad: 0,
    cameraFovRad: 1.25,
    screenShake: 0,
    portraitMood: "neutral",
    ...overrides?.player,
  };

  const currencies: CurrencyState = {
    gold: 75,
    rubies: 1,
    wraithstones: 0,
    essenceCount: 0,
    lifeSigils: 2,
    maxLifeSigils: 3,
    ...overrides?.currencies,
  };

  const sliders: DifficultySliders = {
    ...DEFAULT_DIFFICULTY_SLIDERS,
    ...overrides?.sliders,
  };

  const boss: BossHudState = {
    active: false,
    enemyId: null,
    name: "Vagary Champion",
    hp: 900,
    maxHp: 900,
    stagger: 0,
    maxStagger: 100,
    phase: 1,
    isTitan: false,
    ...overrides?.boss,
  };

  const atlan: AtlanState = {
    active: false,
    hullHp: 600,
    maxHullHp: 600,
    specialCharge: 0,
    maxSpecialCharge: 100,
    comboStep: 0,
    punchAnimTimer: 0,
    dodgeWindowTimer: 0,
    dodgeCooldown: 0,
    stompCooldown: 0,
    finisherReady: false,
    titanId: null,
    ...overrides?.atlan,
  };

  const snapshot: SimSnapshot = {
    worldRevision: 1,
    mode: overrides?.mode ?? "playing",
    simMode: atlan.active ? "atlan" : "infantry",
    biomeMood: "siege-rain",
    activeZone: atlan.active ? "warfront" : "courtyard",
    zoneGate1Open: true,
    zoneGate2Open: false,
    zoneGate1Breachable: false,
    wave: 1,
    totalWaves: 5,
    enemiesRemaining: 4,
    enemiesKilled: 2,
    parriesCount: 1,
    gloryStrikesCount: 2,
    score: 450,
    elapsedSec: 65.4,
    hitstopTimer: 0,
    slowMoTimer: 0,
    timeScale: 1,
    visualClockSec: 1.0,
    weaponWheelOpen: false,
    shrineAvailable: false,
    shrineNearPlayer: false,
    purchasedUpgrades: [],
    currencies,
    sliders,
    boss,
    atlan,
    activeWaypoint: null,
    brokenObstacleIds: [],
    player,
    thrownShield: {
      active: false,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      spinAngle: 0,
      embeddedEnemyId: null,
      embedTimer: 0,
      recalling: false,
      traveledDist: 0,
    },
    enemies: [],
    projectiles: [],
    pickups: [],
    hazards: [],
    ...overrides?.snapshot,
  };

  const records: HellbreakerRecords = {
    bestScore: 1200,
    bestWave: 5,
    fastestClearSec: 84.2,
    totalParries: 7,
    ...overrides?.records,
  };

  return {
    snapshot,
    inputMode: overrides?.inputMode ?? "keyboard-mouse",
    records,
    pointerLocked: overrides?.pointerLocked ?? true,
    muted: overrides?.muted ?? false,
    waveBannerText: overrides?.waveBannerText ?? null,
    waveBannerTimer: overrides?.waveBannerTimer ?? 0,
    toastText: overrides?.toastText ?? null,
    weaponWheelHovered: overrides?.weaponWheelHovered ?? null,
    recentEvents: overrides?.recentEvents,
  };
}

describe("HellbreakerHud", () => {
  it("no-ops cleanly on minimal headless mock containers (gameContracts safety)", () => {
    const minimalContainer = {
      clientWidth: 1280,
      clientHeight: 720,
      ownerDocument: {
        createElement: () => ({ dataset: {}, style: {} }),
      },
      appendChild: () => ({}),
    } as unknown as HTMLElement;

    const actions = createActions();
    const hud = new HellbreakerHud(minimalContainer, actions);

    expect(() => {
      hud.sync(makeRenderState({ mode: "title" }));
      hud.render(makeRenderState({ mode: "playing" }));
      hud.resize(1920, 1080);
      hud.setFocusedMenuIndex(2);
      expect(hud.getFocusedMenuIndex()).toBe(2);
      hud.setControlsGuideOpen(true);
      expect(hud.isControlsGuideOpen()).toBe(true);
      hud.setSlidersPanelOpen(true);
      expect(hud.isSlidersPanelOpen()).toBe(true);
      expect(hud.isControlsGuideOpen()).toBe(false);
      expect(hud.handleMenuNav({ ...EMPTY_NAV, down: true }, "title")).toBe(false);
      hud.dispose();
    }).not.toThrow();
  });

  it("enforces zero backdrop-filter, >=14px 10-foot TV typography, and non-colliding layout CSS", () => {
    const css = buildHellbreakerStyles();
    expect(css.toLowerCase()).not.toContain("backdrop-filter");

    // Verify zero microscopic font sizes (< 14px) anywhere in the stylesheet
    const fontMatches = [...css.matchAll(/font-size:\s*(\d+)px/g)];
    expect(fontMatches.length).toBeGreaterThan(20);
    for (const m of fontMatches) {
      const px = Number(m[1]);
      expect(px).toBeGreaterThanOrEqual(14);
    }

    // Verify pointer hint sits cleanly below top-right currency strip
    expect(css).toContain(".hb-currency-strip");
    expect(css).toContain("top: 88px;");

    // Verify top-left objective & top-center compass carry solid dark-slate gradient backdrops
    const objRule = /\.hb-objective-box\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    const compassRule = /\.hb-compass\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(objRule).toContain("linear-gradient(");
    expect(objRule).toContain("rgba(7, 13, 14");
    expect(compassRule).toContain("linear-gradient(");
    expect(compassRule).toContain("rgba(7, 13, 14");

    // Verify bottom-center survival cluster and bottom-right weapon cluster leave >= 48px gap at 1280px
    const survivalRule = /\.hb-survival-cluster\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    const weaponRule = /\.hb-weapon-cluster\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    const survivalMaxW = Number(/max-width:\s*(\d+)px/.exec(survivalRule)?.[1] ?? "0");
    const weaponMaxW = Number(/max-width:\s*(\d+)px/.exec(weaponRule)?.[1] ?? "0");
    const weaponRight = Number(/right:\s*(\d+)px/.exec(weaponRule)?.[1] ?? "0");
    expect(survivalMaxW).toBeGreaterThan(0);
    expect(survivalMaxW).toBeLessThanOrEqual(340);
    expect(weaponMaxW).toBeGreaterThan(0);
    expect(weaponMaxW).toBeLessThanOrEqual(360);
    expect(weaponRight).toBe(64);
    const survivalRightEdge = 640 + survivalMaxW / 2;
    const weaponLeftEdge = 1280 - weaponRight - weaponMaxW;
    expect(weaponLeftEdge - survivalRightEdge).toBeGreaterThanOrEqual(48);

    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const hud = new HellbreakerHud(container as unknown as HTMLElement, createActions());

    const stage = container.findOne((el) => el.classList.contains("hb-hud-stage"));
    expect(stage?.style["transform"]).toContain("scale(1.0000)");
    hud.resize(1920, 1080);
    expect(stage?.style["transform"]).toContain("scale(1.5000)");
    hud.resize(1920, 1080); // cached no-op
    hud.dispose();
  });

  it("renders Title overlay with Difficulty Preset cycling, records, and mouse clicks", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const actions = createActions();
    const hud = new HellbreakerHud(container as unknown as HTMLElement, actions);

    hud.sync(
      makeRenderState({
        mode: "title",
        records: { bestScore: 0, bestWave: 0, fastestClearSec: 0, totalParries: 0 },
      }),
    );

    const titleOverlay = container.findOne((el) => el.dataset["overlay"] === "title");
    const playingHud = container.findOne((el) => el.dataset["hud"] === "playing");
    expect(titleOverlay?.classList.contains("hb-hidden")).toBe(false);
    expect(playingHud?.classList.contains("hb-hidden")).toBe(true);

    const titleButtons = titleOverlay?.findAll((el) => el.tagName === "BUTTON") ?? [];
    expect(titleButtons.length).toBe(3);

    // Focus 0 -> PLAY SIEGE, Focus 1 -> DIFFICULTY preset, Focus 2 -> RETURN TO LAUNCHER
    expect(hud.getFocusedMenuIndex()).toBe(0);
    expect(hud.handleMenuNav({ ...EMPTY_NAV, confirm: true }, "title")).toBe(true);
    expect(actions.onStartRun).toHaveBeenCalledTimes(1);

    expect(hud.handleMenuNav({ ...EMPTY_NAV, down: true }, "title")).toBe(true);
    expect(hud.getFocusedMenuIndex()).toBe(1);
    expect(hud.handleMenuNav({ ...EMPTY_NAV, right: true }, "title")).toBe(true);
    expect(actions.onApplyDifficultyPreset).toHaveBeenCalledWith("ultra-violence");
    expect(hud.handleMenuNav({ ...EMPTY_NAV, left: true }, "title")).toBe(true);
    expect(actions.onApplyDifficultyPreset).toHaveBeenCalledWith("aspiring-slayer");

    // Non-primary click ignored, primary click activates Return to Launcher
    titleButtons[2]?.dispatch("mouseenter");
    expect(hud.getFocusedMenuIndex()).toBe(2);
    titleButtons[2]?.dispatch("click", { button: 2 });
    expect(actions.onReturnToLauncher).not.toHaveBeenCalled();
    titleButtons[2]?.dispatch("click", { button: 0, stopPropagation: vi.fn() });
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(1);

    // Cancel on title returns to launcher
    expect(hud.handleMenuNav({ ...EMPTY_NAV, cancel: true }, "title")).toBe(true);
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(2);

    hud.dispose();
  });

  it("renders all combat HUD clusters (compass, boss bar, Atlan meter, currencies, 8 weapons, 4 reticles, 3 melees, 4 runes, Glory lock) with zero per-frame DOM churn", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const hud = new HellbreakerHud(container as unknown as HTMLElement, createActions());

    const baseState = makeRenderState({
      mode: "playing",
      inputMode: "keyboard-mouse",
      pointerLocked: false,
      waveBannerText: "WAVE 1 · SIEGE VANGUARD",
      waveBannerTimer: 2.0,
      toastText: "+3 SHELLS",
      currencies: { gold: 120, rubies: 2, wraithstones: 1, lifeSigils: 2, maxLifeSigils: 3 },
      ammo: { shells: 4, maxShells: 18 },
      snapshot: {
        shrineAvailable: true,
        shrineNearPlayer: true,
        activeWaypoint: { id: "wp-shrine", label: "Shrine", kind: "shrine", x: 5, y: 0, z: -15 },
      },
      player: {
        hp: 82,
        armor: 30,
        yaw: 0.4,
        meleeCharges: 2,
        maxMeleeCharges: 4,
        meleeRechargeProgress: 0.5,
        weaponRecoil: 0.4,
        sprinting: true,
        hitMarkerTimer: 0.1,
        damageFlashTimer: 0.25,
        damageDirectionRad: Math.PI / 2,
        gloryLockTargetId: 7,
      },
    });
    hud.render(baseState);

    const hpEl = container.findOne((el) => el.classList.contains("hb-health-num"));
    const armorEl = container.findOne((el) => el.classList.contains("hb-armor-num"));
    const ammoEl = container.findOne((el) => el.classList.contains("hb-ammo-count"));
    const teethEl = container.findOne((el) => el.getAttribute("data-shield-teeth") === "true");
    const compassEl = container.findOne((el) => el.dataset["compass"] === "true");
    const bossEl = container.findOne((el) => el.dataset["bossBar"] === "true");
    const gloryEl = container.findOne((el) => el.dataset["gloryLock"] === "true");
    const shrinePrompt = container.findOne((el) => el.dataset["shrinePrompt"] === "true");
    const goldEl = container.findOne((el) => el.dataset["currency"] === "gold");
    const rubyEl = container.findOne((el) => el.dataset["currency"] === "ruby");
    const wraithEl = container.findOne((el) => el.dataset["currency"] === "wraithstone");
    const sigilEl = container.findOne((el) => el.dataset["currency"] === "life-sigil");
    const pointerHint = container.findOne((el) => el.classList.contains("hb-pointer-hint"));

    expect(hpEl?.textContent).toBe("82");
    expect(armorEl?.textContent).toBe("30");
    expect(ammoEl?.textContent).toBe("4");
    expect(ammoEl?.classList.contains("is-low")).toBe(true);
    expect(teethEl?.getAttribute("data-retracted")).toBe("false");
    expect(compassEl?.classList.contains("hb-hidden")).toBe(false);
    expect(compassEl?.findAll((el) => el.classList.contains("hb-compass-dot")).length).toBe(11);
    expect(bossEl?.classList.contains("hb-hidden")).toBe(true);
    expect(gloryEl?.classList.contains("hb-hidden")).toBe(false);
    expect(shrinePrompt?.classList.contains("hb-hidden")).toBe(false);
    expect(goldEl?.textContent).toBe("120");
    expect(rubyEl?.textContent).toBe("2");
    expect(wraithEl?.textContent).toBe("1");
    expect(sigilEl?.textContent).toBe("2/3");
    expect(pointerHint?.classList.contains("hb-hidden")).toBe(false);

    // Identical second render must cause ZERO DOM churn
    const hpMut = hpEl?.textMutations ?? 0;
    const ammoMut = ammoEl?.textMutations ?? 0;
    const goldMut = goldEl?.textMutations ?? 0;
    const teethAttr = teethEl?.attrMutations ?? 0;
    hud.render(baseState);
    expect(hpEl?.textMutations).toBe(hpMut);
    expect(ammoEl?.textMutations).toBe(ammoMut);
    expect(goldEl?.textMutations).toBe(goldMut);
    expect(teethEl?.attrMutations).toBe(teethAttr);

    // Boss HP & Violet Stagger Bar swaps cleanly with 11-dot Compass
    hud.render(
      makeRenderState({
        mode: "playing",
        snapshot: { wave: 4 },
        boss: {
          active: true,
          enemyId: 99,
          name: "Vagary Champion",
          hp: 450,
          maxHp: 900,
          stagger: 65,
          maxStagger: 100,
          phase: 2,
          isTitan: false,
        },
      }),
    );
    expect(compassEl?.classList.contains("hb-hidden")).toBe(true);
    expect(bossEl?.classList.contains("hb-hidden")).toBe(false);
    const bossHpFill = container.findOne((el) => el.dataset["bossHpFill"] === "true");
    const bossStaggerFill = container.findOne((el) => el.dataset["bossStaggerFill"] === "true");
    expect(bossHpFill?.style["width"]).toBe("50%");
    expect(bossStaggerFill?.style["width"]).toBe("65%");

    // Wave 5 Atlan Finisher Meter + Hell Titan Boss Bar
    hud.render(
      makeRenderState({
        mode: "playing",
        snapshot: { wave: 5 },
        boss: {
          active: true,
          enemyId: 100,
          name: "Hell Titan",
          hp: 1200,
          maxHp: 2000,
          stagger: 40,
          maxStagger: 100,
          phase: 1,
          isTitan: true,
        },
        atlan: {
          active: true,
          hullHp: 420,
          maxHullHp: 600,
          specialCharge: 100,
          maxSpecialCharge: 100,
          finisherReady: true,
          stompCooldown: 2.5,
        },
      }),
    );
    const atlanMeter = container.findOne((el) => el.dataset["atlanMeter"] === "true");
    expect(atlanMeter?.classList.contains("hb-hidden")).toBe(false);
    expect(atlanMeter?.classList.contains("is-ready")).toBe(true);
    expect(hpEl?.textContent).toBe("420");

    // Cycle all 8 firearms, 4 reticles, 3 melees, 4 Shield Runes, 8 Shield states & 7 portrait moods
    const reticleEl = container.findOne((el) => el.classList.contains("hb-reticle"));
    for (const weaponId of WEAPON_ORDER) {
      hud.render(
        makeRenderState({
          mode: "playing",
          player: {
            equippedWeapon: weaponId,
            acceleratorHeat: 0.85,
            chainshotParryCharged: true,
            impalerEmpowered: true,
          },
        }),
      );
      expect(
        container.findOne((el) => el.getAttribute("data-weapon-svg") === weaponId),
      ).not.toBeNull();
    }
    expect(reticleEl?.dataset["reticleStyle"]).toBe("bfc-halo");

    const melees: MeleeWeaponId[] = ["gauntlet", "flail", "dreadmace"];
    for (const meleeId of melees) {
      hud.render(makeRenderState({ mode: "playing", player: { equippedMelee: meleeId } }));
      expect(
        container.findOne((el) => el.getAttribute("data-melee-svg") === meleeId),
      ).not.toBeNull();
    }

    const runes: ShieldRuneId[] = [
      "ground-fissure",
      "holy-swarm",
      "auto-turret",
      "heaven-splitter",
    ];
    for (const runeId of runes) {
      hud.render(
        makeRenderState({
          mode: "playing",
          player: { equippedRune: runeId, runeCooldownTimer: 1.5 },
        }),
      );
      const badge = container.findOne((el) => el.dataset["shieldRune"] === runeId);
      expect(badge).not.toBeNull();
      expect(badge?.classList.contains("is-cooldown")).toBe(true);
    }

    const shieldStates: ShieldState[] = [
      "raising",
      "blocking",
      "charging",
      "thrown",
      "embedded",
      "recalling",
      "guard-broken",
      "ready",
    ];
    for (const shieldState of shieldStates) {
      hud.render(
        makeRenderState({
          mode: "playing",
          player: {
            shieldState,
            shieldHp: shieldState === "guard-broken" ? 0 : 120,
            parryFlashTimer: shieldState === "blocking" ? 0.15 : 0,
            shieldCharge: {
              active: shieldState === "charging",
              timer: shieldState === "charging" ? 0.2 : 0,
              maxDuration: 0.65,
              targetEnemyId: null,
              dirX: 0,
              dirZ: -1,
              cooldown: shieldState === "ready" ? 0.5 : 0,
            },
          },
        }),
      );
      const expectedRetracted =
        shieldState === "thrown" || shieldState === "embedded" || shieldState === "recalling";
      expect(teethEl?.getAttribute("data-retracted")).toBe(expectedRetracted ? "true" : "false");
    }

    const moods: SlayerPortraitMood[] = [
      "neutral",
      "firing",
      "parry",
      "hurt",
      "bruised",
      "critical",
      "victory",
    ];
    const portraitSvg = container.findOne((el) => el.classList.contains("hb-slayer-portrait"));
    for (const mood of moods) {
      hud.render(
        makeRenderState({
          mode: "playing",
          ammo: { shells: 0 },
          player: { hp: 18, killMarkerTimer: 0.2, portraitMood: mood },
        }),
      );
      expect(portraitSvg?.getAttribute("data-portrait-mood")).toBe(mood);
    }
    expect(hpEl?.classList.contains("is-critical")).toBe(true);
    expect(ammoEl?.classList.contains("is-empty")).toBe(true);

    hud.dispose();
  });

  it("renders 3-Card Sentinel Shrine UI and supports full gamepad/keyboard/mouse upgrade & loadout flows", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const actions = createActions();
    const hud = new HellbreakerHud(container as unknown as HTMLElement, actions);

    hud.render(
      makeRenderState({
        mode: "shrine",
        currencies: { gold: 150, rubies: 2, wraithstones: 1, lifeSigils: 2, maxLifeSigils: 3 },
        snapshot: { purchasedUpgrades: ["shotgun-blast", "unlock-flail"] },
        player: {
          equippedRune: "ground-fissure",
          equippedMelee: "gauntlet",
          unlockedMelees: ["gauntlet", "flail"],
        },
      }),
    );

    const shrineOverlay = container.findOne((el) => el.dataset["overlay"] === "shrine");
    const playingHud = container.findOne((el) => el.dataset["hud"] === "playing");
    expect(shrineOverlay?.classList.contains("hb-hidden")).toBe(false);
    expect(playingHud?.classList.contains("hb-hidden")).toBe(true);

    // 3 hero cards: guns (active), shield & melee (secondary affordable)
    const gunsCard = container.findOne((el) => el.dataset["shrineCard"] === "guns");
    const shieldCard = container.findOne((el) => el.dataset["shrineCard"] === "shield");
    const meleeCard = container.findOne((el) => el.dataset["shrineCard"] === "melee");
    expect(gunsCard?.classList.contains("is-active")).toBe(true);
    expect(shieldCard?.classList.contains("is-secondary")).toBe(true);
    expect(meleeCard?.classList.contains("is-secondary")).toBe(true);

    // Row 0 in guns is owned ("shotgun-blast"); move down to row 1 ("shredder-pincushion") & buy
    expect(hud.handleMenuNav({ ...EMPTY_NAV, down: true }, "shrine")).toBe(true);
    expect(hud.handleMenuNav({ ...EMPTY_NAV, confirm: true }, "shrine")).toBe(true);
    expect(actions.onBuyShrineUpgrade).toHaveBeenCalledWith("shredder-pincushion");

    // Tab right -> SHIELD card, navigate down to rune items (index 4 = ground-fissure, index 5 = holy-swarm)
    expect(hud.handleMenuNav({ ...EMPTY_NAV, tabRight: true }, "shrine")).toBe(true);
    expect(shieldCard?.classList.contains("is-active")).toBe(true);
    for (let i = 0; i < 4; i += 1) {
      hud.handleMenuNav({ ...EMPTY_NAV, down: true }, "shrine");
    }
    expect(hud.handleMenuNav({ ...EMPTY_NAV, confirm: true }, "shrine")).toBe(true);
    expect(actions.onEquipRune).toHaveBeenCalledWith("holy-swarm");

    // Click Iron Flail button inside MELEE card (unlocked -> calls onEquipMelee)
    const flailBtn = container.findOne((el) => el.dataset["equipMelee"] === "flail");
    flailBtn?.dispatch("click", { button: 0 });
    expect(actions.onEquipMelee).toHaveBeenCalledWith("flail");

    // Click locked Dreadmace -> ignored
    const maceBtn = container.findOne((el) => el.dataset["equipMelee"] === "dreadmace");
    maceBtn?.dispatch("click", { button: 0 });
    expect(actions.onEquipMelee).toHaveBeenCalledTimes(1);

    // Click upgrade row directly + test left/up nav & rune click in Shrine
    const powerTossBtn = container.findOne((el) => el.dataset["upgradeId"] === "shield-power-toss");
    powerTossBtn?.dispatch("mouseenter");
    powerTossBtn?.dispatch("click", { button: 0 });
    expect(actions.onBuyShrineUpgrade).toHaveBeenCalledWith("shield-power-toss");
    const turretRuneBtn = container.findOne((el) => el.dataset["equipRune"] === "auto-turret");
    turretRuneBtn?.dispatch("mouseenter");
    turretRuneBtn?.dispatch("click", { button: 0 });
    expect(actions.onEquipRune).toHaveBeenCalledWith("auto-turret");
    expect(hud.handleMenuNav({ ...EMPTY_NAV, left: true }, "shrine")).toBe(true);
    expect(hud.handleMenuNav({ ...EMPTY_NAV, up: true }, "shrine")).toBe(true);

    // Cancel closes Shrine
    expect(hud.handleMenuNav({ ...EMPTY_NAV, cancel: true }, "shrine")).toBe(true);
    expect(actions.onCloseShrine).toHaveBeenCalledTimes(1);

    // Close button click also closes Shrine
    const closeBtn = container.findOne((el) => el.dataset["shrineClose"] === "true");
    closeBtn?.dispatch("click", { button: 0 });
    expect(actions.onCloseShrine).toHaveBeenCalledTimes(2);

    hud.dispose();
  });

  it("renders 0.15x Slow-Mo Radial Weapon Wheel with all 8 weapons and melee/rune quick-toggle", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const actions = createActions();
    const hud = new HellbreakerHud(container as unknown as HTMLElement, actions);

    hud.render(
      makeRenderState({
        mode: "playing",
        snapshot: { weaponWheelOpen: true },
        weaponWheelHovered: "accelerator",
        player: {
          equippedWeapon: "combat-shotgun",
          equippedMelee: "gauntlet",
          unlockedMelees: ["gauntlet", "flail"],
          equippedRune: "ground-fissure",
        },
      }),
    );

    const wheelOverlay = container.findOne((el) => el.dataset["overlay"] === "weapon-wheel");
    expect(wheelOverlay?.classList.contains("hb-hidden")).toBe(false);
    const nodes =
      wheelOverlay?.findAll((el) => typeof el.dataset["wheelWeapon"] === "string") ?? [];
    expect(nodes.length).toBe(8);

    // Click Cycler slice
    const cyclerNode = container.findOne((el) => el.dataset["wheelWeapon"] === "cycler");
    cyclerNode?.dispatch("click", { button: 0 });
    expect(actions.onSelectWeaponWheel).toHaveBeenCalledWith("cycler");

    // Quick-toggle Melee & Rune buttons
    const quickMelee = container.findOne((el) => el.dataset["wheelQuickMelee"] === "true");
    const quickRune = container.findOne((el) => el.dataset["wheelQuickRune"] === "true");
    quickMelee?.dispatch("click", { button: 0 });
    expect(actions.onEquipMelee).toHaveBeenCalledWith("flail");
    quickRune?.dispatch("click", { button: 0 });
    expect(actions.onEquipRune).toHaveBeenCalledWith("holy-swarm");

    // D-Pad navigation selects prev/next/confirm weapon while wheel is open
    cyclerNode?.dispatch("mouseenter");
    expect(hud.handleMenuNav({ ...EMPTY_NAV, right: true }, "playing")).toBe(true);
    expect(hud.handleMenuNav({ ...EMPTY_NAV, left: true }, "playing")).toBe(true);
    expect(hud.handleMenuNav({ ...EMPTY_NAV, confirm: true }, "playing")).toBe(true);
    expect(actions.onSelectWeaponWheel).toHaveBeenCalledTimes(4);

    // Closed wheel ignores playing nav
    hud.render(makeRenderState({ mode: "playing", snapshot: { weaponWheelOpen: false } }));
    expect(hud.handleMenuNav({ ...EMPTY_NAV, confirm: true }, "playing")).toBe(false);

    hud.dispose();
  });

  it("handles Pause menu, live Difficulty Sliders navigation, Controls Guide, KBM/Xbox glyphs, and Victory/Defeat", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const actions = createActions();
    const hud = new HellbreakerHud(container as unknown as HTMLElement, actions);

    // KBM vs Gamepad glyph switching
    hud.render(makeRenderState({ mode: "paused", inputMode: "keyboard-mouse", muted: false }));
    expect(container.findAll((el) => el.classList.contains("hb-keycap")).length).toBeGreaterThan(0);
    expect(
      container.findAll((el) => el.tagName === "IMG" && typeof el.dataset["xboxGlyph"] === "string")
        .length,
    ).toBe(0);

    hud.render(makeRenderState({ mode: "paused", inputMode: "gamepad", muted: false }));
    const xboxImgs = container.findAll(
      (el) => el.tagName === "IMG" && typeof el.dataset["xboxGlyph"] === "string",
    );
    expect(xboxImgs.length).toBeGreaterThan(8);
    const glyphs = new Set(xboxImgs.map((img) => img.dataset["xboxGlyph"]));
    expect(glyphs.has("LB")).toBe(true);
    expect(glyphs.has("RB")).toBe(true);
    expect(glyphs.has("LT")).toBe(true);
    expect(glyphs.has("RT")).toBe(true);
    expect(glyphs.has("Y")).toBe(true);
    expect(glyphs.has("X")).toBe(true);

    const slidersPanel = container.findOne((el) => el.dataset["panel"] === "sliders");
    const controlsPanel = container.findOne((el) => el.dataset["panel"] === "controls");
    expect(slidersPanel?.classList.contains("hb-hidden")).toBe(true);
    expect(controlsPanel?.classList.contains("hb-hidden")).toBe(true);

    // Open Difficulty Sliders (index 1)
    hud.setFocusedMenuIndex(1);
    expect(hud.handleMenuNav({ ...EMPTY_NAV, confirm: true }, "paused")).toBe(true);
    expect(hud.isSlidersPanelOpen()).toBe(true);
    expect(slidersPanel?.classList.contains("hb-hidden")).toBe(false);

    // Row 0 -> Presets (right cycles preset)
    expect(hud.handleMenuNav({ ...EMPTY_NAV, right: true }, "paused")).toBe(true);
    expect(actions.onApplyDifficultyPreset).toHaveBeenCalledWith("ultra-violence");

    // Row 1 -> gameSpeed slider (right increments, left decrements)
    expect(hud.handleMenuNav({ ...EMPTY_NAV, down: true }, "paused")).toBe(true);
    expect(hud.handleMenuNav({ ...EMPTY_NAV, right: true }, "paused")).toBe(true);
    expect(actions.onChangeSlider).toHaveBeenCalledWith("gameSpeed", 1);
    expect(hud.handleMenuNav({ ...EMPTY_NAV, left: true }, "paused")).toBe(true);
    expect(actions.onChangeSlider).toHaveBeenCalledWith("gameSpeed", -1);

    // Click + and - buttons on sliders & preset button directly
    const parryIncBtn = container.findOne((el) => el.dataset["sliderStep"] === "parryWindowTier:1");
    parryIncBtn?.dispatch("click", { button: 0 });
    expect(actions.onChangeSlider).toHaveBeenCalledWith("parryWindowTier", 1);
    const speedDecBtn = container.findOne((el) => el.dataset["sliderStep"] === "gameSpeed:-1");
    speedDecBtn?.dispatch("click", { button: 0 });
    expect(actions.onChangeSlider).toHaveBeenCalledWith("gameSpeed", -1);
    const nightmareBtn = container.findOne((el) => el.dataset["preset"] === "nightmare");
    nightmareBtn?.dispatch("click", { button: 0 });
    expect(actions.onApplyDifficultyPreset).toHaveBeenCalledWith("nightmare");

    // Navigate up in Sliders and cancel closes Sliders cleanly
    expect(hud.handleMenuNav({ ...EMPTY_NAV, up: true }, "paused")).toBe(true);
    expect(hud.handleMenuNav({ ...EMPTY_NAV, cancel: true }, "paused")).toBe(true);
    expect(hud.isSlidersPanelOpen()).toBe(false);
    expect(actions.onResume).not.toHaveBeenCalled();

    // Tab switch opens Sliders then swaps Sliders -> Controls Guide cleanly
    expect(hud.handleMenuNav({ ...EMPTY_NAV, tabRight: true }, "paused")).toBe(true);
    expect(hud.isSlidersPanelOpen()).toBe(true);
    expect(hud.handleMenuNav({ ...EMPTY_NAV, tabRight: true }, "paused")).toBe(true);
    expect(hud.isControlsGuideOpen()).toBe(true);
    expect(hud.isSlidersPanelOpen()).toBe(false);

    // First cancel closes Controls Guide without resuming; second cancel resumes
    expect(hud.handleMenuNav({ ...EMPTY_NAV, cancel: true }, "paused")).toBe(true);
    expect(hud.isControlsGuideOpen()).toBe(false);
    expect(actions.onResume).not.toHaveBeenCalled();
    expect(hud.handleMenuNav({ ...EMPTY_NAV, cancel: true }, "paused")).toBe(true);
    expect(actions.onResume).toHaveBeenCalledTimes(1);

    // Mute toggle (index 3)
    hud.setFocusedMenuIndex(3);
    hud.handleMenuNav({ ...EMPTY_NAV, confirm: true }, "paused");
    expect(actions.onToggleMute).toHaveBeenCalledTimes(1);
    hud.render(makeRenderState({ mode: "paused", muted: true }));
    expect(container.findOne((el) => el.textContent === "AUDIO: MUTED")).not.toBeNull();

    // Victory overlay
    hud.render(makeRenderState({ mode: "victory", snapshot: { score: 3200, elapsedSec: 128.4 } }));
    const outcomeOverlay = container.findOne((el) => el.dataset["overlay"] === "victory");
    expect(outcomeOverlay?.classList.contains("hb-hidden")).toBe(false);
    hud.handleMenuNav({ ...EMPTY_NAV, confirm: true }, "victory");
    expect(actions.onRestart).toHaveBeenCalledTimes(1);

    // Defeat overlay -> index 0 is RETRY WAVE
    hud.render(makeRenderState({ mode: "defeat" }));
    expect(outcomeOverlay?.dataset["overlay"]).toBe("defeat");
    hud.handleMenuNav({ ...EMPTY_NAV, confirm: true }, "defeat");
    expect(actions.onRetryWave).toHaveBeenCalledTimes(1);

    // Cancel on Defeat returns to Title
    hud.handleMenuNav({ ...EMPTY_NAV, cancel: true }, "defeat");
    expect(actions.onReturnToTitle).toHaveBeenCalledTimes(1);

    // Dispose cleans up root
    hud.dispose();
    expect(container.children.length).toBe(0);
    expect(hud.handleMenuNav({ ...EMPTY_NAV, confirm: true }, "defeat")).toBe(false);
    hud.dispose();
  });

  it("hides playingHud and clears all vignettes & parry ring across every non-playing mode", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const hud = new HellbreakerHud(container as unknown as HTMLElement, createActions());

    const playingHud = container.findOne((el) => el.dataset["hud"] === "playing");
    const damageVig = container.findOne((el) => el.classList.contains("hb-damage-vignette"));
    const lowHpVig = container.findOne((el) => el.classList.contains("hb-lowhp-vignette"));
    const parryVig = container.findOne((el) => el.classList.contains("hb-parry-vignette"));
    const parryRing = container.findOne((el) => el.classList.contains("hb-reticle-parry-ring"));

    for (const overlayMode of ["title", "paused", "shrine", "victory", "defeat"] as const) {
      hud.render(
        makeRenderState({
          mode: "playing",
          player: { hp: 15, damageFlashTimer: 0.3, parryFlashTimer: 0.2 },
        }),
      );
      expect(playingHud?.classList.contains("hb-hidden")).toBe(false);
      expect(parryRing?.classList.contains("is-active")).toBe(true);

      hud.render(
        makeRenderState({
          mode: overlayMode,
          player: { hp: 15, damageFlashTimer: 0.3, parryFlashTimer: 0.2 },
        }),
      );
      expect(playingHud?.classList.contains("hb-hidden")).toBe(true);
      expect(damageVig?.style["opacity"]).toBe("0");
      expect(lowHpVig?.classList.contains("is-active")).toBe(false);
      expect(parryVig?.classList.contains("is-active")).toBe(false);
      expect(parryRing?.classList.contains("is-active")).toBe(false);
    }

    hud.dispose();
  });

  it("displays R (not E) on the KBM Sentinel Shrine proximity prompt and R/B in the Controls Guide", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const hud = new HellbreakerHud(container as unknown as HTMLElement, createActions());

    hud.render(
      makeRenderState({
        mode: "playing",
        inputMode: "keyboard-mouse",
        snapshot: { shrineAvailable: true, shrineNearPlayer: true },
      }),
    );

    const shrinePrompt = container.findOne((el) => el.dataset["shrinePrompt"] === "true");
    expect(shrinePrompt?.classList.contains("hb-hidden")).toBe(false);
    const promptKeycaps =
      shrinePrompt
        ?.findAll((el) => el.classList.contains("hb-keycap"))
        .map((el) => el.textContent) ?? [];
    expect(promptKeycaps).toContain("R");
    expect(promptKeycaps).not.toContain("E");

    const controlRows = container.findAll((el) => el.classList.contains("hb-control-row"));
    const shrineRow = controlRows.find((row) =>
      row.children.some((child) => child.textContent === "Sentinel Shrine"),
    );
    expect(shrineRow).toBeDefined();
    const rowKeycaps =
      shrineRow?.findAll((el) => el.classList.contains("hb-keycap")).map((el) => el.textContent) ??
      [];
    expect(rowKeycaps).toEqual(["R", "B"]);
    expect(rowKeycaps).not.toContain("E");

    hud.dispose();
  });

  it("activates dedicated Atlan Mech Cockpit Visor HUD, hides all infantry clusters, and switches KBM/Xbox glyphs", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const hud = new HellbreakerHud(container as unknown as HTMLElement, createActions());

    const root = container.findOne((el) => el.dataset["gameHud"] === "hellbreaker");
    const visorFrame = container.findOne((el) => el.dataset["atlanVisorFrame"] === "true");
    const atlanLeft = container.findOne((el) => el.dataset["atlanControlsLeft"] === "true");
    const atlanRight = container.findOne((el) => el.dataset["atlanControlsRight"] === "true");
    const shieldCluster = container.findOne((el) => el.dataset["shieldCluster"] === "true");
    const weaponCluster = container.findOne((el) => el.dataset["weaponCluster"] === "true");
    const reticlePips = container.findOne((el) => el.dataset["reticlePips"] === "true");
    const reticleEl = container.findOne((el) => el.classList.contains("hb-reticle"));
    const gloryLock = container.findOne((el) => el.dataset["gloryLock"] === "true");

    // Infantry mode: visor off, infantry clusters visible, Atlan cockpit controls hidden
    hud.render(makeRenderState({ mode: "playing", inputMode: "keyboard-mouse" }));
    expect(root?.dataset["atlanVisor"]).toBe("false");
    expect(visorFrame?.classList.contains("hb-hidden")).toBe(true);
    expect(atlanLeft?.classList.contains("hb-hidden")).toBe(true);
    expect(atlanRight?.classList.contains("hb-hidden")).toBe(true);
    expect(shieldCluster?.classList.contains("hb-hidden")).toBe(false);
    expect(weaponCluster?.classList.contains("hb-hidden")).toBe(false);
    expect(reticlePips?.classList.contains("hb-hidden")).toBe(false);

    // Wave 5 Atlan mode (KBM): visor active on root, all infantry clusters hidden, KBM keycaps rendered
    hud.render(
      makeRenderState({
        mode: "playing",
        inputMode: "keyboard-mouse",
        snapshot: { wave: 5, activeZone: "warfront", weaponWheelOpen: true },
        player: { gloryLockTargetId: 42 },
        boss: {
          active: true,
          enemyId: 100,
          name: "Hell Titan",
          hp: 1500,
          maxHp: 2000,
          stagger: 50,
          maxStagger: 100,
          phase: 1,
          isTitan: true,
        },
        atlan: {
          active: true,
          hullHp: 520,
          maxHullHp: 600,
          specialCharge: 60,
          maxSpecialCharge: 100,
          comboStep: 2,
          dodgeWindowTimer: 0.2,
          dodgeCooldown: 0.4,
          stompCooldown: 0,
          finisherReady: false,
        },
      }),
    );

    expect(root?.dataset["atlanVisor"]).toBe("true");
    expect(visorFrame?.classList.contains("hb-hidden")).toBe(false);
    expect(atlanLeft?.classList.contains("hb-hidden")).toBe(false);
    expect(atlanRight?.classList.contains("hb-hidden")).toBe(false);
    expect(shieldCluster?.classList.contains("hb-hidden")).toBe(true);
    expect(weaponCluster?.classList.contains("hb-hidden")).toBe(true);
    expect(reticlePips?.classList.contains("hb-hidden")).toBe(true);
    expect(reticleEl?.dataset["reticleStyle"]).toBe("atlan-mech");
    expect(gloryLock?.classList.contains("hb-hidden")).toBe(true);

    // Weapon wheel must remain hidden in Atlan mode
    const wheelOverlay = container.findOne((el) => el.dataset["overlay"] === "weapon-wheel");
    expect(wheelOverlay?.classList.contains("hb-hidden")).toBe(true);

    const kbmLeftKeys =
      atlanLeft?.findAll((el) => el.classList.contains("hb-keycap")).map((el) => el.textContent) ??
      [];
    const kbmRightKeys =
      atlanRight?.findAll((el) => el.classList.contains("hb-keycap")).map((el) => el.textContent) ??
      [];
    expect(kbmLeftKeys).toEqual(["LMB", "SPACE"]);
    expect(kbmRightKeys).toEqual(["SHIFT", "F"]);
    expect(atlanLeft?.findAll((el) => el.classList.contains("is-active")).length).toBe(2);
    expect(atlanLeft?.findOne((el) => el.textContent === "EVADE")).not.toBeNull();
    expect(atlanRight?.findOne((el) => el.textContent === "50%+")).not.toBeNull();

    // Switch to Xbox Gamepad mode: Atlan strips swap cleanly to RT, A, LB, RB glyphs
    hud.render(
      makeRenderState({
        mode: "playing",
        inputMode: "gamepad",
        snapshot: { wave: 5, activeZone: "warfront" },
        atlan: {
          active: true,
          hullHp: 520,
          maxHullHp: 600,
          specialCharge: 100,
          maxSpecialCharge: 100,
          comboStep: 3,
          dodgeWindowTimer: 0,
          dodgeCooldown: 0.6,
          stompCooldown: 3.0,
          finisherReady: true,
        },
      }),
    );

    const leftXbox =
      atlanLeft?.findAll((el) => el.tagName === "IMG").map((img) => img.dataset["xboxGlyph"]) ?? [];
    const rightXbox =
      atlanRight?.findAll((el) => el.tagName === "IMG").map((img) => img.dataset["xboxGlyph"]) ??
      [];
    expect(leftXbox).toEqual(["RT", "A"]);
    expect(rightXbox).toEqual(["LB", "RB"]);
    expect(atlanLeft?.findOne((el) => el.textContent === "COOLING")).not.toBeNull();
    expect(atlanRight?.findOne((el) => el.textContent === "PALM FINISHER")).not.toBeNull();

    // Pausing from Atlan mode clears data-atlan-visor on root
    hud.render(
      makeRenderState({
        mode: "paused",
        snapshot: { wave: 5, activeZone: "warfront" },
        atlan: { active: true },
      }),
    );
    expect(root?.dataset["atlanVisor"]).toBe("false");
    const pauseSub = container.findOne((el) => el.classList.contains("hb-modal-sub"));
    expect(pauseSub?.textContent).toContain("TITAN WARFRONT");

    hud.dispose();
  });

  it("renders 3-zone siege subtitles, gate breach prompt in KBM & Xbox modes, and zone-transition toasts", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const hud = new HellbreakerHud(container as unknown as HTMLElement, createActions());

    const zoneEl = container.findOne((el) => typeof el.dataset["siegeZone"] === "string");
    const objTitleEl = container.findOne((el) => el.classList.contains("hb-objective-title"));
    const breachPrompt = container.findOne((el) => el.dataset["breachPrompt"] === "true");
    const toastEl = container.findOne((el) => el.dataset["toast"] === "info");

    // Verify all 4 SiegeZoneId labels
    const expectedZones: readonly [SiegeZoneId, string][] = [
      ["viaduct", "OUTER VIADUCT"],
      ["courtyard", "SENTINEL COURTYARD"],
      ["citadel", "HELL CITADEL PIT"],
      ["warfront", "TITAN WARFRONT"],
    ];
    for (const [zoneId, expectedLabel] of expectedZones) {
      hud.render(
        makeRenderState({
          mode: "playing",
          snapshot: { activeZone: zoneId, worldRevision: 1 },
        }),
      );
      expect(zoneEl?.dataset["siegeZone"]).toBe(zoneId);
      expect(zoneEl?.textContent).toBe(expectedLabel);
    }

    // Zone 1 breachable Iron Siege Gate displays ember breach prompt with KBM & Xbox glyphs
    hud.render(
      makeRenderState({
        mode: "playing",
        inputMode: "keyboard-mouse",
        snapshot: {
          worldRevision: 2,
          activeZone: "viaduct",
          zoneGate1Open: false,
          zoneGate2Open: false,
          zoneGate1Breachable: true,
          visualClockSec: 10,
        },
      }),
    );
    expect(objTitleEl?.textContent).toBe("BREACH IRON SIEGE GATE");
    expect(breachPrompt?.classList.contains("hb-hidden")).toBe(false);
    const kbmBreachKeys =
      breachPrompt
        ?.findAll((el) => el.classList.contains("hb-keycap"))
        .map((el) => el.textContent) ?? [];
    expect(kbmBreachKeys).toEqual(["RMB+LMB"]);

    hud.render(
      makeRenderState({
        mode: "playing",
        inputMode: "gamepad",
        snapshot: {
          worldRevision: 2,
          activeZone: "viaduct",
          zoneGate1Open: false,
          zoneGate2Open: false,
          zoneGate1Breachable: true,
          visualClockSec: 10.5,
        },
      }),
    );
    const xboxBreachGlyphs =
      breachPrompt?.findAll((el) => el.tagName === "IMG").map((img) => img.dataset["xboxGlyph"]) ??
      [];
    expect(xboxBreachGlyphs).toEqual(["LT", "RT"]);

    // Gate 1 breached (same worldRevision): hides breach prompt and fires crisp zone-transition toast
    hud.render(
      makeRenderState({
        mode: "playing",
        inputMode: "gamepad",
        snapshot: {
          worldRevision: 2,
          activeZone: "courtyard",
          zoneGate1Open: true,
          zoneGate2Open: false,
          zoneGate1Breachable: false,
          visualClockSec: 11.0,
        },
      }),
    );
    expect(breachPrompt?.classList.contains("hb-hidden")).toBe(true);
    expect(toastEl?.classList.contains("hb-hidden")).toBe(false);
    expect(toastEl?.textContent).toContain("SENTINEL COURTYARD");

    // Toast expires after duration elapses
    hud.render(
      makeRenderState({
        mode: "playing",
        inputMode: "gamepad",
        snapshot: {
          worldRevision: 2,
          activeZone: "courtyard",
          zoneGate1Open: true,
          zoneGate2Open: false,
          zoneGate1Breachable: false,
          visualClockSec: 14.0,
        },
      }),
    );
    expect(toastEl?.classList.contains("hb-hidden")).toBe(true);

    // Gate 2 breached (same worldRevision): fires Citadel Pit transition toast
    hud.render(
      makeRenderState({
        mode: "playing",
        inputMode: "gamepad",
        snapshot: {
          worldRevision: 2,
          activeZone: "citadel",
          zoneGate1Open: true,
          zoneGate2Open: true,
          zoneGate1Breachable: false,
          visualClockSec: 15.0,
        },
      }),
    );
    expect(toastEl?.classList.contains("hb-hidden")).toBe(false);
    expect(toastEl?.textContent).toContain("HELL CITADEL PIT");

    // New worldRevision resets gate transition toast without spurious banner
    hud.render(
      makeRenderState({
        mode: "playing",
        snapshot: {
          worldRevision: 3,
          activeZone: "viaduct",
          zoneGate1Open: false,
          zoneGate2Open: false,
          zoneGate1Breachable: false,
          visualClockSec: 1.0,
        },
      }),
    );
    expect(toastEl?.classList.contains("hb-hidden")).toBe(true);

    hud.dispose();
  });

  it("renders beveled metallic HELLBREAKER title crest and studio-lit Shrine hero showcase art on all 3 cards with zero backdrop-filter", () => {
    const css = buildHellbreakerStyles();
    expect(css.toLowerCase()).not.toContain("backdrop-filter");

    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const hud = new HellbreakerHud(container as unknown as HTMLElement, createActions());

    // 1. Metallic beveled HELLBREAKER title crest emblem
    hud.render(makeRenderState({ mode: "title" }));
    const titleCrest = container.findOne((el) => el.getAttribute("data-title-crest") === "true");
    expect(titleCrest).not.toBeNull();
    expect(titleCrest?.tagName).toBe("SVG");
    const titleText = titleCrest?.findOne((el) => el.getAttribute("data-title-text") === "true");
    expect(titleText?.textContent).toBe("HELLBREAKER");
    const stopColors = new Set(
      titleCrest?.findAll((el) => el.tagName === "STOP").map((s) => s.getAttribute("stop-color")) ??
        [],
    );
    expect(stopColors.has("#D4C3A3")).toBe(true);
    expect(stopColors.has("#8F775A")).toBe(true);
    expect(stopColors.has("#3C2F24")).toBe(true);

    // 2. Studio-lit 3-card Sentinel Shrine hero art panels + forged corner brackets
    hud.render(makeRenderState({ mode: "shrine" }));
    for (const cat of ["guns", "shield", "melee"] as const) {
      const heroWrap = container.findOne((el) => el.dataset["shrineHero"] === cat);
      expect(heroWrap).not.toBeNull();
      const heroImg = heroWrap?.findOne((el) => el.getAttribute("data-shrine-hero-art") === cat);
      expect(heroImg).not.toBeNull();
      expect(heroImg?.tagName).toBe("IMG");
      expect(heroImg?.classList.contains("hb-shrine-hero-img")).toBe(true);
      expect(typeof (heroImg as unknown as { src?: string }).src).toBe("string");
      expect(((heroImg as unknown as { src?: string }).src ?? "").length).toBeGreaterThan(0);
      const brackets = heroWrap?.findAll((el) => el.classList.contains("hb-shrine-bracket")) ?? [];
      expect(brackets.length).toBe(4);
    }

    hud.dispose();
  });

  it("suppresses zone-transition toasts & wave banners while weaponWheelOpen is true and enforces compact Atlan HUD & subtle parry vignette", () => {
    const css = buildHellbreakerStyles();
    expect(css.toLowerCase()).not.toContain("backdrop-filter");

    // Compact Atlan Finisher bar <= 36px height
    const atlanMeterRule = /\.hb-atlan-meter\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    const meterHeight = Number(/height:\s*(\d+)px/.exec(atlanMeterRule)?.[1] ?? "999");
    expect(meterHeight).toBeGreaterThan(0);
    expect(meterHeight).toBeLessThanOrEqual(36);
    expect(atlanMeterRule).toContain("flex-direction: row");

    // Bottom Atlan control strips tucked at bottom: 24px in compact single-row
    const atlanControlsRule =
      /\.hb-atlan-controls-left,\s*\.hb-atlan-controls-right\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(atlanControlsRule).toContain("bottom: 24px");
    expect(atlanControlsRule).toContain("flex-direction: row");

    // Subtle emerald parry vignette alpha <= 0.16
    const parryVigRule = /\.hb-parry-vignette\s*\{\s*box-shadow:([^}]*)\}/.exec(css)?.[1] ?? "";
    const alphaMatch = /rgba\(\s*74,\s*255,\s*145,\s*([\d.]+)\s*\)/.exec(parryVigRule);
    expect(alphaMatch).not.toBeNull();
    expect(Number(alphaMatch?.[1] ?? "1")).toBeLessThanOrEqual(0.16);

    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const hud = new HellbreakerHud(container as unknown as HTMLElement, createActions());

    const toastEl = container.findOne((el) => el.dataset["toast"] === "info");
    const waveBannerEl = container.findOne((el) => el.dataset["banner"] === "wave");

    // Seed gate 1 closed, then breach gate 1 so zone-transition toast fires
    hud.render(
      makeRenderState({
        mode: "playing",
        snapshot: {
          worldRevision: 10,
          zoneGate1Open: false,
          visualClockSec: 5.0,
          weaponWheelOpen: false,
        },
      }),
    );
    hud.render(
      makeRenderState({
        mode: "playing",
        waveBannerText: "WAVE 2 · SENTINEL COURTYARD",
        waveBannerTimer: 2.0,
        snapshot: {
          worldRevision: 10,
          zoneGate1Open: true,
          visualClockSec: 5.5,
          weaponWheelOpen: false,
        },
      }),
    );
    expect(toastEl?.classList.contains("hb-hidden")).toBe(false);
    expect(toastEl?.textContent).toContain("IRON SIEGE GATE BREACHED");
    expect(waveBannerEl?.classList.contains("hb-hidden")).toBe(false);

    // Opening Weapon Wheel cleanly suppresses both zone-transition toast, explicit toastText, and wave banner
    hud.render(
      makeRenderState({
        mode: "playing",
        waveBannerText: "WAVE 2 · SENTINEL COURTYARD",
        waveBannerTimer: 2.0,
        toastText: "GATE BREACHED",
        snapshot: {
          worldRevision: 10,
          zoneGate1Open: true,
          visualClockSec: 6.0,
          weaponWheelOpen: true,
        },
      }),
    );
    expect(toastEl?.classList.contains("hb-hidden")).toBe(true);
    expect(waveBannerEl?.classList.contains("hb-hidden")).toBe(true);

    // Closing Weapon Wheel before expiry restores active toast cleanly
    hud.render(
      makeRenderState({
        mode: "playing",
        waveBannerText: "WAVE 2 · SENTINEL COURTYARD",
        waveBannerTimer: 2.0,
        snapshot: {
          worldRevision: 10,
          zoneGate1Open: true,
          visualClockSec: 6.2,
          weaponWheelOpen: false,
        },
      }),
    );
    expect(toastEl?.classList.contains("hb-hidden")).toBe(false);
    expect(waveBannerEl?.classList.contains("hb-hidden")).toBe(false);

    hud.dispose();
  });

  it("renders pickup edge vignette, stat pill pulse, and floating +DELTA badge across all pickup kinds with clean expiry and zero idle churn", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const hud = new HellbreakerHud(container as unknown as HTMLElement, createActions());

    const pickupVig = container.findOne((el) => el.dataset["pickupVignette"] === "true");
    const pickupDelta = container.findOne((el) => el.dataset["pickupDelta"] === "true");
    const hpEl = container.findOne((el) => el.classList.contains("hb-health-num"));
    const hpChevron = container.findOne((el) => el.classList.contains("hb-chevron-health"));
    const armorEl = container.findOne((el) => el.classList.contains("hb-armor-num"));
    const armorChevron = container.findOne((el) => el.classList.contains("hb-chevron-armor"));
    const ammoEl = container.findOne((el) => el.classList.contains("hb-ammo-count"));
    const goldItem = container.findOne((el) => el.dataset["currencyItem"] === "gold");
    const rubyItem = container.findOne((el) => el.dataset["currencyItem"] === "ruby");
    const wraithItem = container.findOne((el) => el.dataset["currencyItem"] === "wraithstone");
    const sigilItem = container.findOne((el) => el.dataset["currencyItem"] === "life-sigil");

    const cases: readonly {
      kind: PickupKind;
      amount: number;
      expectedText: string;
      expectedTone: string;
      pulsed: (FakeElement | null)[];
    }[] = [
      {
        kind: "health",
        amount: 25,
        expectedText: "+25 HP",
        expectedTone: "health",
        pulsed: [hpEl, hpChevron],
      },
      {
        kind: "armor",
        amount: 20,
        expectedText: "+20 ARMOR",
        expectedTone: "armor",
        pulsed: [armorEl, armorChevron],
      },
      {
        kind: "shells",
        amount: 8,
        expectedText: "+8 SHELLS",
        expectedTone: "shells",
        pulsed: [ammoEl],
      },
      {
        kind: "universal-ammo",
        amount: 35,
        expectedText: "+35 AMMO",
        expectedTone: "ammo",
        pulsed: [ammoEl],
      },
      {
        kind: "gold",
        amount: 50,
        expectedText: "+50 GOLD",
        expectedTone: "gold",
        pulsed: [goldItem],
      },
      {
        kind: "ruby",
        amount: 1,
        expectedText: "+1 RUBY",
        expectedTone: "ruby",
        pulsed: [rubyItem],
      },
      {
        kind: "wraithstone",
        amount: 1,
        expectedText: "+1 WRAITHSTONE",
        expectedTone: "wraithstone",
        pulsed: [wraithItem],
      },
      {
        kind: "demonic-essence",
        amount: 1,
        expectedText: "+1 ESSENCE",
        expectedTone: "essence",
        pulsed: [hpEl, hpChevron, armorEl, armorChevron],
      },
      {
        kind: "life-sigil",
        amount: 1,
        expectedText: "+1 LIFE SIGIL",
        expectedTone: "sigil",
        pulsed: [sigilItem],
      },
    ];

    let clock = 2.0;
    for (const c of cases) {
      clock += 1.0;
      hud.render(
        makeRenderState({
          mode: "playing",
          snapshot: { worldRevision: 1, visualClockSec: clock },
          recentEvents: [{ kind: "pickup-collected", pickupKind: c.kind, amount: c.amount }],
        }),
      );
      expect(pickupVig?.dataset["pickupTone"]).toBe(c.expectedTone);
      expect(pickupVig?.classList.contains(`is-${c.expectedTone}`)).toBe(true);
      expect(Number(pickupVig?.style["opacity"] ?? "0")).toBeGreaterThan(0);
      expect(pickupDelta?.classList.contains("hb-hidden")).toBe(false);
      expect(pickupDelta?.textContent).toBe(c.expectedText);
      expect(pickupDelta?.dataset["pickupTone"]).toBe(c.expectedTone);
      for (const el of c.pulsed) {
        expect(el?.classList.contains("is-pickup-pulse")).toBe(true);
      }
    }

    // Same-frame identical-kind pickups sum cleanly; zero DOM churn on repeated identical frame
    hud.render(
      makeRenderState({
        mode: "playing",
        snapshot: { worldRevision: 1, visualClockSec: 20.0 },
        recentEvents: [
          { kind: "pickup-collected", pickupKind: "gold", amount: 15 },
          { kind: "pickup-collected", pickupKind: "gold", amount: 25 },
        ],
      }),
    );
    expect(pickupDelta?.textContent).toBe("+40 GOLD");
    const deltaMutBefore = pickupDelta?.textMutations ?? 0;
    hud.render(
      makeRenderState({
        mode: "playing",
        snapshot: { worldRevision: 1, visualClockSec: 20.0 },
      }),
    );
    expect(pickupDelta?.textMutations).toBe(deltaMutBefore);

    // Mid-fade (~0.20s): vignette fades partially, delta still visible and rising
    hud.render(
      makeRenderState({
        mode: "playing",
        snapshot: { worldRevision: 1, visualClockSec: 20.2 },
      }),
    );
    expect(Number(pickupVig?.style["opacity"] ?? "1")).toBeLessThan(1);
    expect(Number(pickupVig?.style["opacity"] ?? "0")).toBeGreaterThan(0);
    expect(pickupDelta?.classList.contains("hb-hidden")).toBe(false);

    // Past vignette/pulse (0.40s): vignette & pulse cleared, delta still fading out
    hud.render(
      makeRenderState({
        mode: "playing",
        snapshot: { worldRevision: 1, visualClockSec: 20.4 },
      }),
    );
    expect(pickupVig?.style["opacity"]).toBe("0");
    expect(goldItem?.classList.contains("is-pickup-pulse")).toBe(false);
    expect(pickupDelta?.classList.contains("hb-hidden")).toBe(false);

    // Past delta duration (0.70s): badge hidden cleanly
    hud.render(
      makeRenderState({
        mode: "playing",
        snapshot: { worldRevision: 1, visualClockSec: 20.7 },
      }),
    );
    expect(pickupDelta?.classList.contains("hb-hidden")).toBe(true);

    // Rare pickup outranks common pickup in the same frame; weapon wheel suppresses, pause clears
    hud.render(
      makeRenderState({
        mode: "playing",
        snapshot: { worldRevision: 1, visualClockSec: 25.0 },
        recentEvents: [
          { kind: "pickup-collected", pickupKind: "gold", amount: 10 },
          { kind: "pickup-collected", pickupKind: "ruby", amount: 2 },
        ],
      }),
    );
    expect(pickupDelta?.textContent).toBe("+2 RUBIES");
    hud.render(
      makeRenderState({
        mode: "playing",
        snapshot: { worldRevision: 1, visualClockSec: 25.05, weaponWheelOpen: true },
      }),
    );
    expect(pickupDelta?.classList.contains("hb-hidden")).toBe(true);
    expect(pickupVig?.style["opacity"]).toBe("0");

    hud.render(
      makeRenderState({
        mode: "playing",
        snapshot: { worldRevision: 1, visualClockSec: 25.1, weaponWheelOpen: false },
      }),
    );
    expect(pickupDelta?.classList.contains("hb-hidden")).toBe(false);

    // Pausing clears active pickup feedback cleanly
    hud.render(
      makeRenderState({
        mode: "paused",
        snapshot: { worldRevision: 1, visualClockSec: 25.12 },
      }),
    );
    expect(pickupVig?.style["opacity"]).toBe("0");
    expect(pickupDelta?.classList.contains("hb-hidden")).toBe(true);
    expect(rubyItem?.classList.contains("is-pickup-pulse")).toBe(false);

    hud.dispose();
  });

  it("displays directional green-surge threat cue (center/left/right) for incoming parryable attacks and hides cleanly when idle, paused, or reset", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const hud = new HellbreakerHud(container as unknown as HTMLElement, createActions());

    const threatEl = container.findOne((el) => typeof el.dataset["greenThreat"] === "string");
    const centerGroup = container.findOne((el) => el.getAttribute("data-threat-dir") === "center");
    const leftGroup = container.findOne((el) => el.getAttribute("data-threat-dir") === "left");
    const rightGroup = container.findOne((el) => el.getAttribute("data-threat-dir") === "right");

    const makeProj = (overrides: Partial<ProjectileState>): ProjectileState => ({
      id: 1,
      kind: "green-surge",
      x: 0,
      y: 1.2,
      z: 8,
      vx: 0,
      vy: 0,
      vz: -12,
      radius: 0.36,
      damage: 18,
      life: 2.0,
      ownerEnemyId: 10,
      fromPlayer: false,
      charged: false,
      ...overrides,
    });

    const makeEnemy = (overrides: Partial<EnemyState>): EnemyState => ({
      id: 10,
      kind: "hell-knight",
      tier: "heavy",
      x: 0,
      y: 0,
      z: 10,
      yaw: Math.PI,
      radius: 0.7,
      height: 2.4,
      hp: 150,
      maxHp: 150,
      metalArmor: 0,
      maxMetalArmor: 0,
      armorHeat: 0,
      superheated: false,
      energyShield: 0,
      maxEnergyShield: 0,
      plasmaOverload: 0,
      moraleShieldActive: false,
      moraleLinkGroupId: null,
      stagger: 0,
      maxStagger: 100,
      bossPhase: 1,
      embeddedSpikes: 0,
      shockedTimer: 0,
      dazeTimer: 0,
      aiState: "windup-green",
      stateTimer: 0.4,
      hitFlashTimer: 0,
      burningTimer: 0,
      staggerTimer: 0,
      walkPhase: 0,
      ...overrides,
    });

    // Idle playing state -> hidden
    hud.render(makeRenderState({ mode: "playing", player: { x: 0, z: 0, yaw: 0 } }));
    expect(threatEl?.classList.contains("hb-hidden")).toBe(true);
    expect(threatEl?.dataset["greenThreat"]).toBe("none");

    // Incoming green-surge directly ahead (player yaw = 0 faces +Z)
    const centerState = makeRenderState({
      mode: "playing",
      player: { x: 0, z: 0, yaw: 0 },
      snapshot: { projectiles: [makeProj({ x: 0, z: 5.5, vx: 0, vz: -14 })] },
    });
    hud.render(centerState);
    expect(threatEl?.classList.contains("hb-hidden")).toBe(false);
    expect(threatEl?.dataset["greenThreat"]).toBe("center");
    expect(threatEl?.classList.contains("is-imminent")).toBe(true);
    expect(centerGroup?.classList.contains("hb-hidden")).toBe(false);
    expect(leftGroup?.classList.contains("hb-hidden")).toBe(true);
    expect(rightGroup?.classList.contains("hb-hidden")).toBe(true);

    // Zero DOM churn on identical repeat render
    const centerAttrBefore = threatEl?.attrMutations ?? 0;
    hud.render(centerState);
    expect(threatEl?.attrMutations).toBe(centerAttrBefore);

    // Incoming green-surge from LEFT (x = -6, z = 6 when facing +Z)
    hud.render(
      makeRenderState({
        mode: "playing",
        player: { x: 0, z: 0, yaw: 0 },
        snapshot: { projectiles: [makeProj({ x: -6, z: 6, vx: 8, vz: -8 })] },
      }),
    );
    expect(threatEl?.dataset["greenThreat"]).toBe("left");
    expect(leftGroup?.classList.contains("hb-hidden")).toBe(false);
    expect(centerGroup?.classList.contains("hb-hidden")).toBe(true);

    // Incoming green-surge from RIGHT (x = 6, z = 6 when facing +Z)
    hud.render(
      makeRenderState({
        mode: "playing",
        player: { x: 0, z: 0, yaw: 0 },
        snapshot: { projectiles: [makeProj({ x: 6, z: 6, vx: -8, vz: -8 })] },
      }),
    );
    expect(threatEl?.dataset["greenThreat"]).toBe("right");
    expect(rightGroup?.classList.contains("hb-hidden")).toBe(false);

    // Projectile flying AWAY from player or player-owned reflected surge -> hidden
    hud.render(
      makeRenderState({
        mode: "playing",
        player: { x: 0, z: 0, yaw: 0 },
        snapshot: {
          projectiles: [
            makeProj({ x: 0, z: 6, vx: 0, vz: 14 }),
            makeProj({ id: 2, x: 0, z: 4, vx: 0, vz: -12, fromPlayer: true }),
          ],
        },
      }),
    );
    expect(threatEl?.classList.contains("hb-hidden")).toBe(true);

    // Enemy windup-green to the RIGHT when player faces -Z (yaw = Math.PI -> right is -X)
    hud.render(
      makeRenderState({
        mode: "playing",
        player: { x: 0, z: 10, yaw: Math.PI },
        snapshot: {
          enemies: [
            makeEnemy({ x: -6, z: 4, aiState: "windup-green", stateTimer: 0.2 }),
            makeEnemy({ id: 11, x: 0, z: 2, aiState: "windup-red", stateTimer: 0.1 }),
          ],
        },
      }),
    );
    expect(threatEl?.classList.contains("hb-hidden")).toBe(false);
    expect(threatEl?.dataset["greenThreat"]).toBe("right");
    expect(threatEl?.classList.contains("is-imminent")).toBe(true);

    // Event-driven enemy-telegraph-green fallback activates & expires cleanly
    hud.render(
      makeRenderState({
        mode: "playing",
        player: { x: 0, z: 0, yaw: 0 },
        snapshot: { worldRevision: 1, visualClockSec: 30.0, enemies: [], projectiles: [] },
        recentEvents: [
          { kind: "enemy-telegraph-green", position: { x: -7, y: 1.5, z: 7 }, pan: -0.5 },
        ],
      }),
    );
    expect(threatEl?.dataset["greenThreat"]).toBe("left");
    hud.render(
      makeRenderState({
        mode: "playing",
        player: { x: 0, z: 0, yaw: 0 },
        snapshot: { worldRevision: 1, visualClockSec: 30.5, enemies: [], projectiles: [] },
      }),
    );
    expect(threatEl?.classList.contains("hb-hidden")).toBe(true);

    // World revision change & non-playing modes clear threat cue cleanly
    hud.render(
      makeRenderState({
        mode: "playing",
        player: { x: 0, z: 0, yaw: 0 },
        snapshot: {
          worldRevision: 1,
          visualClockSec: 31.0,
          projectiles: [makeProj({ x: 0, z: 5, vx: 0, vz: -12 })],
        },
      }),
    );
    expect(threatEl?.classList.contains("hb-hidden")).toBe(false);

    hud.render(
      makeRenderState({
        mode: "shrine",
        player: { x: 0, z: 0, yaw: 0 },
        snapshot: {
          worldRevision: 1,
          visualClockSec: 31.1,
          projectiles: [makeProj({ x: 0, z: 5, vx: 0, vz: -12 })],
        },
      }),
    );
    expect(threatEl?.classList.contains("hb-hidden")).toBe(true);
    expect(threatEl?.dataset["greenThreat"]).toBe("none");

    hud.render(
      makeRenderState({
        mode: "playing",
        player: { x: 0, z: 0, yaw: 0 },
        snapshot: {
          worldRevision: 2,
          visualClockSec: 1.0,
          projectiles: [makeProj({ x: 0, z: 5, vx: 0, vz: -12 })],
        },
      }),
    );
    expect(threatEl?.classList.contains("hb-hidden")).toBe(false);

    hud.dispose();
    expect(threatEl?.classList.contains("hb-hidden")).toBe(true);
    expect(container.children.length).toBe(0);
  });

  it("renders the opaque gothic loading overlay with live stage/progress updates, KBM/Xbox exit hints, and cleanly hands off to Title overlay", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const hud = new HellbreakerHud(container as unknown as HTMLElement, createActions());

    const loadingOverlay = container.findOne((el) => el.dataset["overlay"] === "loading");
    const titleOverlay = container.findOne((el) => el.dataset["overlay"] === "title");
    const stageEl = container.findOne((el) => el.dataset["loadingField"] === "stage");
    const pctEl = container.findOne((el) => el.dataset["loadingField"] === "pct");
    const barEl = container.findOne((el) => el.dataset["loadingField"] === "bar");
    const detailEl = container.findOne((el) => el.dataset["loadingField"] === "detail");
    const hintsEl = container.findOne((el) => el.dataset["loadingField"] === "hints");

    expect(loadingOverlay?.classList.contains("hb-hidden")).toBe(true);

    // Active loading state shows opaque loading overlay, hides Title overlay, and updates progress
    hud.render({
      ...makeRenderState({ mode: "title", inputMode: "keyboard-mouse" }),
      loadingState: {
        active: true,
        progress: 0.45,
        stageLabel: "STREAMING 3D MODELS",
        detailLabel: "Loading core siege models (7/15)...",
      },
    });
    expect(loadingOverlay?.classList.contains("hb-hidden")).toBe(false);
    expect(titleOverlay?.classList.contains("hb-hidden")).toBe(true);
    expect(stageEl?.textContent).toBe("STREAMING 3D MODELS");
    expect(pctEl?.textContent).toBe("45%");
    expect(barEl?.style["transform"]).toBe("scaleX(0.4500)");
    expect(detailEl?.textContent).toBe("Loading core siege models (7/15)...");
    expect(hintsEl?.children.map((c) => c.textContent).join(" ")).toContain("ESC");

    // Gamepad mode swaps loading exit hint to Xbox B glyph
    hud.render({
      ...makeRenderState({ mode: "title", inputMode: "gamepad" }),
      loadingState: {
        active: true,
        progress: 0.92,
        stageLabel: "COMPILING SHADERS",
        detailLabel: "Warming 3-light Viaduct & demon shaders...",
      },
    });
    expect(pctEl?.textContent).toBe("92%");
    expect(hintsEl?.findAll((el) => el.dataset["xboxGlyph"] === "B").length).toBeGreaterThan(0);

    // Loading completes -> hides loading overlay, reveals Title overlay, AND rebuilds combat/menu prompts
    // even when inputMode matches the mode rendered during loading (regression guard for lastInputMode).
    hud.render({
      ...makeRenderState({ mode: "title", inputMode: "keyboard-mouse" }),
      loadingState: null,
    });
    expect(loadingOverlay?.classList.contains("hb-hidden")).toBe(true);
    expect(titleOverlay?.classList.contains("hb-hidden")).toBe(false);

    const atlanLeft = container.findOne((el) => el.dataset["atlanControlsLeft"] === "true");
    const atlanRight = container.findOne((el) => el.dataset["atlanControlsRight"] === "true");
    expect(
      atlanLeft?.findAll((el) => el.classList.contains("hb-keycap")).map((el) => el.textContent),
    ).toEqual(["LMB", "SPACE"]);
    expect(
      atlanRight?.findAll((el) => el.classList.contains("hb-keycap")).map((el) => el.textContent),
    ).toEqual(["SHIFT", "F"]);

    hud.dispose();
  });
});
