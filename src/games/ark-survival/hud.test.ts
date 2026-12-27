import { describe, expect, it, vi } from "vitest";
import { CRAFT_RECIPES, ENGRAM_SPECS, HOTBAR_SLOT_COUNT } from "./constants.ts";
import {
  ArkHud,
  computeDistanceMeters,
  computeRelativeBearingDeg,
  formatHeadingCardinal,
  resolveCompassMarkerPositions,
} from "./hud.ts";
import type { ArkSnapshot, DinoSnapshot, HotbarSlotSnapshot, HudActions } from "./types.ts";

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

  add(...classes: string[]): void {
    for (const cls of classes) {
      if (cls) this.set.add(cls);
    }
  }

  remove(...classes: string[]): void {
    for (const cls of classes) {
      this.set.delete(cls);
    }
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
  private readonly listeners = new Map<string, ((e: { stopPropagation: () => void }) => void)[]>();
  private _textContent = "";
  parentNode: FakeElement | null = null;
  type = "";
  tabIndex = 0;
  disabled = false;
  src = "";
  alt = "";
  draggable = false;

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
    if (this.children.length === 0) return this._textContent;
    return this._textContent + this.children.map((c) => c.textContent).join("");
  }

  set textContent(val: string) {
    this._textContent = val;
    this.children.length = 0;
  }

  appendChild<T extends FakeElement>(child: T): T {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
    if (name === "class") {
      this.className = value;
    }
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  addEventListener(event: string, fn: (e: { stopPropagation: () => void }) => void): void {
    const list = this.listeners.get(event) ?? [];
    list.push(fn);
    this.listeners.set(event, list);
  }

  dispatch(event: string): void {
    for (const fn of this.listeners.get(event) ?? []) {
      fn({ stopPropagation: () => {} });
    }
  }

  remove(): void {
    if (!this.parentNode) return;
    const idx = this.parentNode.children.indexOf(this);
    if (idx >= 0) this.parentNode.children.splice(idx, 1);
    this.parentNode = null;
  }

  findAll(predicate: (el: FakeElement) => boolean): FakeElement[] {
    const out: FakeElement[] = [];
    const walk = (node: FakeElement): void => {
      if (predicate(node)) out.push(node);
      for (const c of node.children) walk(c);
    };
    walk(this);
    return out;
  }
}

class FakeDocument {
  readonly head: FakeElement;
  readonly body: FakeElement;

  constructor() {
    this.head = new FakeElement("head", this);
    this.body = new FakeElement("body", this);
  }

  createElement(tag: string): FakeElement {
    return new FakeElement(tag, this);
  }

  createElementNS(_ns: string, tag: string): FakeElement {
    return new FakeElement(tag, this);
  }
}

type MockHudActions = {
  readonly [K in keyof HudActions]: ReturnType<typeof vi.fn>;
};

function createMockActions(): MockHudActions {
  return {
    onStartNew: vi.fn(),
    onContinueSave: vi.fn(),
    onResume: vi.fn(),
    onResetRun: vi.fn(),
    onReturnToLauncher: vi.fn(),
    onSelectImplantTab: vi.fn(),
    onSelectImplantItem: vi.fn(),
    onUnlockEngram: vi.fn(),
    onCraftRecipe: vi.fn(),
    onCommandDino: vi.fn(),
    onCloseImplant: vi.fn(),
    onRespawn: vi.fn(),
    onContinueSandbox: vi.fn(),
    onSelectHotbarSlot: vi.fn(),
    onAllocateStat: vi.fn(),
    onSetDinoStance: vi.fn(),
    onToggleAudioMute: vi.fn(),
  };
}

function createDefaultHotbar(): readonly HotbarSlotSnapshot[] {
  return [
    { index: 0, role: "pick", itemId: "stone-pick", label: "Pick", unlocked: true, count: null },
    {
      index: 1,
      role: "hatchet",
      itemId: "stone-hatchet",
      label: "Hatchet",
      unlocked: true,
      count: null,
    },
    { index: 2, role: "spear", itemId: "wooden-spear", label: "Spear", unlocked: true, count: 3 },
    {
      index: 3,
      role: "knockout",
      itemId: "tranq-bow",
      label: "Tranq Bow",
      unlocked: true,
      count: 6,
    },
    { index: 4, role: "torch", itemId: "torch", label: "Torch", unlocked: true, count: null },
    { index: 5, role: "food", itemId: "food", label: "Food", unlocked: true, count: 5 },
    { index: 6, role: "bola", itemId: "bola", label: "Bola", unlocked: true, count: 2 },
  ];
}

function createMockDino(overrides: Partial<DinoSnapshot> = {}): DinoSnapshot {
  return {
    id: "dino-trike-1",
    species: "trike",
    name: "Triceratops",
    level: 18,
    diet: "herbivore",
    colorVariant: 0,
    x: 0,
    y: 2,
    z: -56,
    yaw: 0,
    speed: 0,
    hp: 320,
    maxHp: 340,
    torpor: 180,
    maxTorpor: 180,
    stamina: 110,
    maxStamina: 130,
    tameProgress: 42,
    tamed: false,
    saddled: false,
    rideable: true,
    aiState: "unconscious",
    whistleOrder: "follow",
    attackTimer: 0,
    roarPulse: 0,
    feedCooldown: 0,
    stance: "neutral",
    tameEffectiveness: 96,
    hungerProgress: 1,
    bolaTimer: 0,
    carcassRemaining: 0,
    isBoss: false,
    ...overrides,
  };
}

function createMockSnapshot(overrides: Partial<ArkSnapshot> = {}): ArkSnapshot {
  return {
    worldRevision: 1,
    mode: "playing",
    activeOverlay: "none",
    implantTab: "craft",
    implantSelection: 0,
    day: 1,
    timeMinutes: 510,
    dayPhase: "day",
    biome: "south-beach",
    player: {
      x: 0,
      y: 2,
      z: -66,
      yaw: 0,
      pitch: 0,
      onGround: true,
      inWater: false,
      sheltered: false,
      nearFire: false,
      sprinting: false,
      hp: 100,
      maxHp: 100,
      stamina: 100,
      maxStamina: 100,
      food: 95,
      maxFood: 100,
      water: 95,
      maxWater: 100,
      temperatureC: 25,
      isCold: false,
      venomTimer: 0,
      level: 1,
      xp: 20,
      xpToNext: 60,
      engramPoints: 6,
      hasHideArmor: false,
      hasParasaurSaddle: false,
      hasApexSaddle: false,
      hasPick: false,
      hasHatchet: false,
      hasTorch: false,
      hasClub: false,
      hasSlingshot: false,
      hasTranqBow: false,
      selectedSlot: 0,
      mountedDinoId: null,
      swingProgress: 0,
      awakeningProgress: 0,
      hurtFlash: 0,
      placementKind: null,
      placementPos: null,
      placementValid: true,
      statPoints: 0,
      statLevels: { health: 0, stamina: 0, weight: 0, melee: 0 },
      weight: 28,
      maxWeight: 180,
      isEncumbered: false,
      isHot: false,
      isInjured: false,
      hasWaterskin: false,
      waterskinCharges: 0,
      hasBola: false,
      bolaCount: 0,
      placementYawOffset: 0,
      cameraView: "first-person",
    },
    resources: {
      thatch: 10,
      wood: 8,
      stone: 6,
      flint: 4,
      fiber: 10,
      mejoberry: 8,
      narcoberry: 6,
      rawMeat: 4,
      cookedMeat: 2,
      hide: 6,
      narcotic: 2,
      artifact: 0,
    },
    hotbar: createDefaultHotbar(),
    unlockedEngrams: ["stone-pick", "campfire", "waterskin"],
    dinos: [],
    focusedDinoId: null,
    nodes: [],
    structures: [],
    beacons: [],
    projectiles: [],
    deathBeacon: { x: 0, y: 0, z: 0, active: false },
    prompt: {
      kind: "none",
      title: "",
      primaryLabel: "",
      secondaryLabel: null,
      targetId: null,
    },
    milestones: {
      survivedBuilt: false,
      masteredBeasts: false,
      artifactsCollected: 0,
      artifactsRequired: 3,
    },
    whistleMode: "follow",
    toast: null,
    stats: {
      dinosTamed: 0,
      dinosDefeated: 0,
      structuresBuilt: 0,
      beaconsLooted: 0,
      deaths: 0,
      totalScore: 420,
      rank: "A",
    },
    sandboxContinued: false,
    inCombat: false,
    nearObelisk: false,
    hasSavedRun: false,
    weather: "clear",
    harvestFeed: [],
    boss: {
      active: false,
      guardianDinoId: null,
      name: "Alpha Rex Obelisk Guardian",
      hp: 1150,
      maxHp: 1150,
      defeated: false,
    },
    ...overrides,
  };
}

function createHarness(): {
  doc: FakeDocument;
  container: FakeElement;
  root: FakeElement;
  actions: MockHudActions;
  hud: ArkHud;
} {
  const doc = new FakeDocument();
  const container = doc.createElement("div");
  doc.body.appendChild(container);
  const actions = createMockActions();
  const hud = new ArkHud(container as unknown as HTMLElement, actions, 1280, 720);
  const root = container.children[0];
  if (!root) {
    throw new Error("Expected HUD root element to be mounted");
  }
  return { doc, container, root, actions, hud };
}

describe("ArkHud pure helpers", () => {
  it("formats compass cardinals cleanly across full 360 degrees", () => {
    expect(formatHeadingCardinal(0)).toBe("N");
    expect(formatHeadingCardinal(Math.PI / 4)).toBe("NE");
    expect(formatHeadingCardinal(Math.PI / 2)).toBe("E");
    expect(formatHeadingCardinal(Math.PI)).toBe("S");
    expect(formatHeadingCardinal(-Math.PI / 2)).toBe("W");
    expect(formatHeadingCardinal(Number.NaN)).toBe("N");
  });

  it("computes relative bearings and distances accurately", () => {
    expect(computeRelativeBearingDeg(0, -66, 0, 0, 68)).toBe(0);
    expect(computeRelativeBearingDeg(0, 0, 0, 20, 0)).toBe(90);
    expect(computeRelativeBearingDeg(0, 0, 0, -20, 0)).toBe(-90);
    expect(computeRelativeBearingDeg(5, 5, 0, 5, 5)).toBe(0);
    expect(computeDistanceMeters(0, -66, 0, 68)).toBe(134);
    expect(computeDistanceMeters(0, 0, Number.NaN, 0)).toBe(0);
  });

  it("resolves colliding compass markers with guaranteed minimum separation and edge bounds", () => {
    expect(resolveCompassMarkerPositions([])).toEqual([]);
    expect(resolveCompassMarkerPositions([50])).toEqual([50]);
    expect(resolveCompassMarkerPositions([2])).toEqual([9]);

    // Two markers at identical center azimuth split symmetrically by 16%
    expect(resolveCompassMarkerPositions([50, 50])).toEqual([42, 58]);

    // Non-colliding markers stay untouched
    expect(resolveCompassMarkerPositions([20, 75])).toEqual([20, 75]);

    // Four markers stacked at the same azimuth spread cleanly inside [9, 91]
    const quad = resolveCompassMarkerPositions([50, 50, 50, 50]);
    expect(quad).toEqual([26, 42, 58, 74]);
    for (let i = 1; i < quad.length; i += 1) {
      expect((quad[i] ?? 0) - (quad[i - 1] ?? 0)).toBeGreaterThanOrEqual(16);
    }

    // Left-edge and right-edge clusters stay inside [9, 91] with >= 16% spacing & order preserved
    expect(resolveCompassMarkerPositions([5, 5, 6])).toEqual([9, 25, 41]);
    expect(resolveCompassMarkerPositions([95, 95, 94])).toEqual([75, 91, 59]);
  });
});

describe("ArkHud headless safety & CSS guardrails", () => {
  it("handles bare/headless stub containers safely without throwing", () => {
    const actions = createMockActions();
    const snap = createMockSnapshot({ mode: "title" });

    const noDocContainer = {} as unknown as HTMLElement;
    const hudA = new ArkHud(noDocContainer, actions, 1280, 720);
    expect(() => {
      hudA.resize(1280, 720);
      hudA.update(snap, "keyboard-mouse");
      hudA.dispose();
    }).not.toThrow();

    const stubDocContainer = {
      ownerDocument: {
        createElement: () => ({}),
      },
      appendChild: () => ({}),
    } as unknown as HTMLElement;
    const hudB = new ArkHud(stubDocContainer, actions, 1920, 1080);
    expect(() => {
      hudB.resize(1920, 1080);
      hudB.update(snap, "xbox");
      hudB.dispose();
    }).not.toThrow();
  });

  it("never injects backdrop-filter CSS, uses hex-grid holographic styling, scales via resize(), and disposes idempotently", () => {
    const { doc, container, hud } = createHarness();
    const styleEl = doc.head.children[0];
    expect(styleEl).toBeDefined();
    expect(styleEl?.textContent).not.toContain("backdrop-filter");
    expect(styleEl?.textContent).toContain("data:image/svg+xml");
    expect(styleEl?.textContent).toContain("white-space: nowrap");
    expect(styleEl?.textContent).toContain("rgba(54, 196, 48");

    hud.resize(1920, 1080);
    expect(container.children[0]?.style["transform"]).toContain("scale(1.5)");

    hud.resize(100, 100);
    expect(container.children[0]?.style["transform"]).toContain("scale(0.25)");

    hud.dispose();
    hud.dispose();
    expect(container.children).toHaveLength(0);
    expect(doc.head.children).toHaveLength(0);

    expect(() => {
      hud.resize(1280, 720);
      hud.update(createMockSnapshot(), "xbox");
    }).not.toThrow();
  });
});

describe("ArkHud Title, Live Gameplay, Boss, Harvest Feed, Vitals & 7-Slot Hotbar", () => {
  it("renders title screen, toggles Continue Island based on hasSavedRun, and dispatches clicks", () => {
    const { root, actions, hud } = createHarness();
    const titleSnap = createMockSnapshot({ mode: "title", hasSavedRun: false });

    hud.update(titleSnap, "keyboard-mouse", 0);
    const titleOverlay = root.findAll((el) => el.dataset["overlay"] === "title")[0];
    expect(titleOverlay?.classList.contains("visible")).toBe(true);

    const startBtn = root.findAll((el) => el.dataset["titleOption"] === "0")[0];
    const continueBtn = root.findAll((el) => el.dataset["titleOption"] === "1")[0];
    const launcherBtn = root.findAll((el) => el.dataset["titleOption"] === "2")[0];
    expect(startBtn?.classList.contains("selected")).toBe(true);
    expect(continueBtn?.classList.contains("ark-title-btn-hidden")).toBe(true);

    hud.update({ ...titleSnap, hasSavedRun: true }, "xbox", 1);
    expect(continueBtn?.classList.contains("ark-title-btn-hidden")).toBe(false);
    expect(continueBtn?.classList.contains("selected")).toBe(true);
    const titleHints = root.findAll((el) => el.dataset["titleField"] === "hints")[0];
    expect(titleHints?.findAll((el) => el.dataset["xboxGlyph"] === "A")).toHaveLength(1);

    startBtn?.dispatch("click");
    continueBtn?.dispatch("click");
    launcherBtn?.dispatch("click");
    expect(actions.onStartNew).toHaveBeenCalledTimes(1);
    expect(actions.onContinueSave).toHaveBeenCalledTimes(1);
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(1);

    hud.dispose();
  });

  it("renders 6-icon vitals (XP+LevelUp, Weight, Water, Food, Stamina, HP), 7 status icons, harvest feed, 7-slot hotbar, Boss bar & Dino Scan TE%/Bola/Stance", () => {
    const { root, actions, hud } = createHarness();
    const koTrike = createMockDino({
      id: "dino-trike-ko",
      aiState: "unconscious",
      tameProgress: 56,
      tameEffectiveness: 94,
      hungerProgress: 1,
      bolaTimer: 12.2,
    });
    const base = createMockSnapshot();
    const snap: ArkSnapshot = {
      ...base,
      weather: "rain",
      focusedDinoId: koTrike.id,
      dinos: [koTrike],
      beacons: [
        {
          id: "beacon-1",
          tier: "gold",
          x: 20,
          z: -40,
          groundY: 2,
          currentY: 2,
          landed: true,
          looted: false,
        },
      ],
      structures: [{ id: "s-1", kind: "wood-shelter", x: 0, y: 2, z: -20, yaw: 0, lit: false }],
      deathBeacon: { x: -10, y: 1, z: -50, active: true },
      harvestFeed: [
        { id: 1, text: "+4 Wood", color: "#8f623d", remaining: 3.0 },
        { id: 2, text: "+2 Flint", color: "#d49a56", remaining: 0.5 },
      ],
      boss: {
        active: true,
        guardianDinoId: "boss-1",
        name: "Alpha Rex Obelisk Guardian",
        hp: 720,
        maxHp: 1150,
        defeated: false,
      },
      prompt: {
        kind: "tame-dino",
        title: "Unconscious Triceratops",
        primaryLabel: "Feed Mejoberry",
        secondaryLabel: "Feed Narcotic",
        targetId: koTrike.id,
      },
      player: {
        ...base.player,
        hp: 24,
        stamina: 15,
        food: 18,
        water: 20,
        weight: 162,
        maxWeight: 180,
        statPoints: 2,
        isCold: true,
        isHot: true,
        isInjured: true,
        isEncumbered: true,
        nearFire: true,
        sheltered: true,
        venomTimer: 2.5,
        hurtFlash: 0.5,
        hasWaterskin: true,
        waterskinCharges: 2,
        hasHideArmor: true,
        cameraView: "third-person",
      },
      toast: { text: "Alpha Rex summoned!", tone: "warn", remaining: 3 },
    };

    hud.update(snap, "xbox");

    expect(
      root.findAll((el) => el.dataset["hud"] === "playing")[0]?.classList.contains("visible"),
    ).toBe(true);
    expect(root.findAll((el) => el.dataset["hudField"] === "clock")[0]?.textContent).toContain(
      "Day 1",
    );
    expect(root.findAll((el) => el.dataset["hudField"] === "biome")[0]?.textContent).toBe(
      "South Beach",
    );
    expect(
      root.findAll((el) => el.dataset["hudField"] === "weather-chip")[0]?.textContent,
    ).toContain("RAIN");
    expect(
      root.findAll((el) => el.dataset["hudField"] === "waterskin-chip")[0]?.textContent,
    ).toContain("2/3");
    expect(
      root.findAll((el) => el.dataset["hudField"] === "camera-chip")[0]?.style["display"],
    ).toBe("inline-block");

    // Vignettes
    expect(
      root.findAll((el) => el.dataset["hudField"] === "hurt-vignette")[0]?.style["opacity"],
    ).toBe("0.5");
    expect(
      root.findAll((el) => el.dataset["hudField"] === "cold-vignette")[0]?.style["opacity"],
    ).toBe("0.75");
    expect(
      root.findAll((el) => el.dataset["hudField"] === "venom-vignette")[0]?.style["opacity"],
    ).toBe("0.8");

    // 6-icon vitals stack including XP level-up badge & Weight
    const vitalRows = root.findAll((el) => el.dataset["vital"] !== undefined);
    expect(vitalRows).toHaveLength(6);
    expect(root.findAll((el) => el.dataset["vital"] === "xp")[0]?.textContent).toContain("LV 1 +2");
    expect(root.findAll((el) => el.dataset["vital"] === "weight")[0]?.textContent).toContain(
      "162/180",
    );

    // All 7 bottom-left status icons visible
    for (const icon of ["cold", "hot", "injured", "encumbered", "venom", "fire", "shelter"]) {
      const badge = root.findAll((el) => el.dataset["statusIcon"] === icon)[0];
      expect(badge?.classList.contains("visible")).toBe(true);
    }

    // Left-side pooled harvest feed (2 visible, 3 hidden)
    const feed0 = root.findAll((el) => el.dataset["feedSlot"] === "0")[0];
    const feed1 = root.findAll((el) => el.dataset["feedSlot"] === "1")[0];
    const feed2 = root.findAll((el) => el.dataset["feedSlot"] === "2")[0];
    expect(feed0?.classList.contains("visible")).toBe(true);
    expect(feed0?.textContent).toBe("+4 Wood");
    expect(feed1?.style["opacity"]).toBe("0.5");
    expect(feed2?.classList.contains("visible")).toBe(false);

    // Top-center Boss HP bar
    const bossBar = root.findAll((el) => el.dataset["hudField"] === "boss-bar")[0];
    expect(bossBar?.classList.contains("visible")).toBe(true);
    expect(bossBar?.textContent).toContain("ALPHA REX OBELISK GUARDIAN");
    expect(bossBar?.textContent).toContain("720 / 1150");

    // Toast shifts down when boss bar is active
    const toastEl = root.findAll((el) => el.dataset["hudField"] === "toast")[0];
    expect(toastEl?.classList.contains("boss-offset")).toBe(true);

    // Dino Scan shows unconscious Trike with TE%, HUNGRY, and Bola Snared
    const dinoScan = root.findAll((el) => el.dataset["hudField"] === "dino-scan")[0];
    expect(dinoScan?.classList.contains("visible")).toBe(true);
    expect(dinoScan?.classList.contains("unconscious")).toBe(true);
    expect(dinoScan?.textContent).toContain("56% · 94% TE · HUNGRY");
    expect(dinoScan?.textContent).toContain("SNARED 13s");

    // 7-slot hotbar including slot 6 (Bola)
    const slots = root.findAll((el) => el.dataset["hotbarSlot"] !== undefined);
    expect(slots).toHaveLength(HOTBAR_SLOT_COUNT);
    expect(slots[6]?.textContent).toContain("Bola");
    slots[6]?.dispatch("click");
    expect(actions.onSelectHotbarSlot).toHaveBeenCalledWith(6);

    // Demolish prompt uses Y (Xbox) / Q (KBM)
    const demolishSnap: ArkSnapshot = {
      ...snap,
      weather: "fog",
      boss: { ...snap.boss, active: false },
      dinos: [
        createMockDino({
          id: "dino-tamed-1",
          species: "raptor",
          name: "Raptor",
          tamed: true,
          aiState: "follow",
          stance: "aggressive",
          bolaTimer: 0,
        }),
      ],
      focusedDinoId: "dino-tamed-1",
      harvestFeed: [],
      toast: null,
      prompt: {
        kind: "demolish-structure",
        title: "Storage Box",
        primaryLabel: "Demolish (50% Refund)",
        secondaryLabel: null,
        targetId: "s-1",
      },
      player: { ...snap.player, isCold: false, isHot: true, nearFire: false, venomTimer: 0 },
    };
    hud.update(demolishSnap, "xbox");
    expect(dinoScan?.classList.contains("tamed")).toBe(true);
    expect(dinoScan?.textContent).toContain("AGGRESSIVE");
    const promptEl = root.findAll((el) => el.dataset["hudField"] === "prompt")[0];
    expect(promptEl?.findAll((el) => el.dataset["xboxGlyph"] === "Y")).toHaveLength(1);
    expect(
      root.findAll((el) => el.dataset["hudField"] === "weather-chip")[0]?.textContent,
    ).toContain("FOG");
    expect(feed0?.classList.contains("visible")).toBe(false);
    expect(bossBar?.classList.contains("visible")).toBe(false);

    // Hostile wild Alpha Boss scan + Mount vitals offsets Dino Scan below mount card
    const mountedTrike = createMockDino({
      id: "mount-1",
      species: "trike",
      name: "Triceratops",
      tamed: true,
      saddled: true,
      aiState: "mounted",
    });
    const bossRex = createMockDino({
      id: "wild-rex",
      species: "trex",
      name: "Alpha Rex",
      tamed: false,
      aiState: "chase",
      isBoss: true,
    });
    hud.update(
      {
        ...demolishSnap,
        dinos: [mountedTrike, bossRex],
        focusedDinoId: bossRex.id,
        player: { ...demolishSnap.player, mountedDinoId: mountedTrike.id },
      },
      "keyboard-mouse",
    );
    expect(dinoScan?.classList.contains("hostile")).toBe(true);
    expect(dinoScan?.classList.contains("mount-below")).toBe(true);
    expect(dinoScan?.textContent).toContain("ALPHA BOSS");
    const mountCard = root.findAll((el) => el.dataset["hudField"] === "mount-vitals")[0];
    expect(mountCard?.classList.contains("visible")).toBe(true);
    expect(mountCard?.textContent).toContain("Horned Charge");

    hud.dispose();
  });
});

describe("ArkHud Implant (Stats, Craft/Engram Icons, Dino Stances, 2D Island Map), Pause Audio Mute, Death & Ascension", () => {
  it("renders Stat Point Allocation buttons, SVG recipe/engram icons, Dino Stances, and 2D Island Map markers", () => {
    const { root, actions, hud } = createHarness();
    const tamedRaptor = createMockDino({
      id: "tame-raptor-1",
      species: "raptor",
      name: "Raptor",
      tamed: true,
      saddled: true,
      aiState: "follow",
      whistleOrder: "follow",
      stance: "neutral",
      x: 14,
      z: -28,
    });

    const base = createMockSnapshot({
      activeOverlay: "implant",
      implantTab: "craft",
      dinos: [tamedRaptor],
      structures: [
        { id: "s1", kind: "campfire", x: -4, y: 2, z: -60, yaw: 0, lit: true },
        { id: "s2", kind: "storage-box", x: 2, y: 2, z: -60, yaw: 0, lit: false },
        { id: "s3", kind: "wood-shelter", x: 6, y: 2, z: -58, yaw: 0, lit: false },
      ],
      beacons: [
        {
          id: "b1",
          tier: "blue",
          x: -36,
          z: 22,
          groundY: 8,
          currentY: 8,
          landed: true,
          looted: false,
        },
      ],
      deathBeacon: { x: -12, y: 2, z: -48, active: true },
    });
    const withStatPts: ArkSnapshot = {
      ...base,
      player: {
        ...base.player,
        statPoints: 2,
        hasPick: true,
        hasWaterskin: true,
      },
    };

    // 1. Craft tab + Stat allocation bar
    hud.update(withStatPts, "keyboard-mouse");
    const craftCards = root.findAll((el) => el.dataset["implantItem"] !== undefined);
    expect(craftCards).toHaveLength(CRAFT_RECIPES.length);
    const waterskinCard = root.findAll((el) => el.dataset["recipeId"] === "waterskin")[0];
    expect(waterskinCard?.textContent).toContain("OWNED");

    const hpStatBtn = root.findAll((el) => el.dataset["implantStat"] === "health")[0];
    const wtStatBtn = root.findAll((el) => el.dataset["implantStat"] === "weight")[0];
    expect(hpStatBtn?.classList.contains("ready")).toBe(true);
    hpStatBtn?.dispatch("click");
    wtStatBtn?.dispatch("click");
    expect(actions.onAllocateStat).toHaveBeenCalledWith("health");
    expect(actions.onAllocateStat).toHaveBeenCalledWith("weight");

    craftCards[0]?.dispatch("click");
    expect(actions.onCraftRecipe).toHaveBeenCalledWith("stone-pick");

    // 2. Engrams tab
    hud.update({ ...withStatPts, implantTab: "engrams" }, "xbox");
    const engramCards = root.findAll((el) => el.dataset["implantItem"] !== undefined);
    expect(engramCards).toHaveLength(ENGRAM_SPECS.length);
    engramCards[0]?.dispatch("click");
    expect(actions.onUnlockEngram).toHaveBeenCalledWith("stone-pick");

    // 3. Tribe Dinos tab (Follow/Stay + Passive/Neutral/Aggressive stances)
    hud.update({ ...withStatPts, implantTab: "dinos" }, "xbox");
    const passiveBtn = root.findAll((el) => el.dataset["dinoStance"] === "passive")[0];
    const aggressiveBtn = root.findAll((el) => el.dataset["dinoStance"] === "aggressive")[0];
    const neutralBtn = root.findAll((el) => el.dataset["dinoStance"] === "neutral")[0];
    expect(neutralBtn?.classList.contains("active")).toBe(true);
    passiveBtn?.dispatch("click");
    aggressiveBtn?.dispatch("click");
    expect(actions.onSetDinoStance).toHaveBeenCalledWith(tamedRaptor.id, "passive");
    expect(actions.onSetDinoStance).toHaveBeenCalledWith(tamedRaptor.id, "aggressive");

    const stayBtn = root.findAll((el) => el.dataset["dinoOrder"] === "stay")[0];
    stayBtn?.dispatch("click");
    expect(actions.onCommandDino).toHaveBeenCalledWith(tamedRaptor.id, "stay");

    // Empty dinos state
    hud.update({ ...withStatPts, implantTab: "dinos", dinos: [] }, "xbox");
    expect(root.findAll((el) => el.dataset["overlay"] === "implant")[0]?.textContent).toContain(
      "No dinosaurs tamed yet",
    );

    // 4. Island & Obelisk tab -> 2D SVG Island Map renders coastline, river, 3 obelisks, beacon, structures, tames, death & player
    hud.update({ ...withStatPts, implantTab: "island" }, "keyboard-mouse");
    const mapSvg = root.findAll((el) => el.getAttribute("data-island-map") === "true")[0];
    expect(mapSvg).toBeDefined();
    expect(
      mapSvg?.findAll((el) => el.getAttribute("data-map-feature") === "coastline"),
    ).toHaveLength(1);
    expect(mapSvg?.findAll((el) => el.getAttribute("data-map-feature") === "river")).toHaveLength(
      1,
    );
    expect(
      mapSvg?.findAll((el) => el.getAttribute("data-map-marker") === "obelisk-green"),
    ).toHaveLength(1);
    expect(
      mapSvg?.findAll((el) => el.getAttribute("data-map-marker") === "obelisk-red"),
    ).toHaveLength(1);
    expect(
      mapSvg?.findAll((el) => el.getAttribute("data-map-marker") === "obelisk-blue"),
    ).toHaveLength(1);
    expect(mapSvg?.findAll((el) => el.getAttribute("data-map-marker") === "beacon")).toHaveLength(
      1,
    );
    expect(
      mapSvg?.findAll((el) => el.getAttribute("data-map-marker") === "tamed-dino"),
    ).toHaveLength(1);
    expect(
      mapSvg?.findAll((el) => el.getAttribute("data-map-marker") === "death-beacon"),
    ).toHaveLength(1);
    expect(mapSvg?.findAll((el) => el.getAttribute("data-map-marker") === "player")).toHaveLength(
      1,
    );

    const closeBtn = root.findAll((el) => el.dataset["implantAction"] === "close")[0];
    closeBtn?.dispatch("click");
    expect(actions.onCloseImplant).toHaveBeenCalledTimes(1);

    hud.dispose();
  });

  it("renders Pause overlay with Audio Mute toggle, Xbox & KBM guide cards, Death beds, and Ascension summary", () => {
    const { root, actions, hud } = createHarness();
    const pauseSnap = createMockSnapshot({ mode: "paused" });

    hud.update(pauseSnap, "xbox", 1, false);
    const audioBtn = root.findAll((el) => el.dataset["pauseAction"] === "toggle-audio")[0];
    expect(audioBtn?.textContent).toContain("AUDIO: ON");
    expect(audioBtn?.classList.contains("muted")).toBe(false);
    audioBtn?.dispatch("click");
    expect(actions.onToggleAudioMute).toHaveBeenCalledTimes(1);

    hud.update(pauseSnap, "keyboard-mouse", 0, true);
    expect(audioBtn?.textContent).toContain("AUDIO: MUTED");
    expect(audioBtn?.classList.contains("muted")).toBe(true);

    const ctrlCard = root.findAll((el) => el.dataset["pauseControlsCard"] === "true")[0];
    expect(ctrlCard?.findAll((el) => el.classList.contains("ark-keycap")).length).toBeGreaterThan(
      8,
    );
    expect(ctrlCard?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)).toHaveLength(0);

    root.findAll((el) => el.dataset["pauseOption"] === "0")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["pauseOption"] === "1")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["pauseOption"] === "2")[0]?.dispatch("click");
    expect(actions.onResume).toHaveBeenCalledTimes(1);
    expect(actions.onResetRun).toHaveBeenCalledTimes(1);
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(1);

    // Death overlay: Beach -> Thatch Hut Bed -> Wood Shelter Bed
    hud.update(createMockSnapshot({ mode: "dead", structures: [] }), "keyboard-mouse", 0);
    const respawnBtn = root.findAll((el) => el.dataset["deathAction"] === "respawn")[0];
    expect(respawnBtn?.textContent).toContain("South Beach");
    respawnBtn?.dispatch("click");
    expect(actions.onRespawn).toHaveBeenCalledTimes(1);

    hud.update(
      createMockSnapshot({
        mode: "dead",
        structures: [{ id: "h1", kind: "thatch-hut", x: 0, y: 2, z: -60, yaw: 0, lit: false }],
      }),
      "xbox",
      0,
    );
    expect(respawnBtn?.textContent).toContain("Thatch Hut Bed");

    hud.update(
      createMockSnapshot({
        mode: "dead",
        structures: [{ id: "w1", kind: "wood-shelter", x: 0, y: 2, z: -60, yaw: 0, lit: false }],
      }),
      "xbox",
      1,
    );
    expect(respawnBtn?.textContent).toContain("Wood Shelter Bed");

    // Ascension overlay
    hud.update(createMockSnapshot({ mode: "ascended" }), "keyboard-mouse", 0);
    expect(root.findAll((el) => el.dataset["ascendField"] === "rank")[0]?.textContent).toBe("A");
    expect(root.findAll((el) => el.dataset["ascendField"] === "score")[0]?.textContent).toContain(
      "420 PTS",
    );
    root.findAll((el) => el.dataset["ascendAction"] === "continue")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["ascendAction"] === "new-run")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["ascendAction"] === "launcher")[0]?.dispatch("click");
    expect(actions.onContinueSandbox).toHaveBeenCalledTimes(1);
    expect(actions.onStartNew).toHaveBeenCalledTimes(1);
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(2);

    hud.dispose();
  });

  it("performs zero DOM mutations across consecutive steady-state hud.update() calls", () => {
    const { root, hud } = createHarness();
    const mountDino = createMockDino({
      id: "m1",
      species: "trike",
      tamed: true,
      saddled: true,
      aiState: "mounted",
    });
    const wildDino = createMockDino({
      id: "w1",
      species: "dodo",
      name: "Dodo",
      tamed: false,
      aiState: "wander",
    });
    const base = createMockSnapshot();
    const richSnap: ArkSnapshot = {
      ...base,
      weather: "rain",
      dinos: [mountDino, wildDino],
      focusedDinoId: wildDino.id,
      structures: [{ id: "s1", kind: "thatch-hut", x: 0, y: 2, z: -40, yaw: 0, lit: false }],
      beacons: [
        {
          id: "beacon-zero-churn",
          tier: "blue",
          x: 15,
          z: -35,
          groundY: 2,
          currentY: 2,
          landed: true,
          looted: false,
        },
      ],
      deathBeacon: { x: -8, y: 1, z: -48, active: true },
      harvestFeed: [{ id: 9, text: "+3 Stone", color: "#8f98a1", remaining: 2.4 }],
      boss: {
        active: true,
        guardianDinoId: "boss-1",
        name: "Alpha Rex Obelisk Guardian",
        hp: 900,
        maxHp: 1150,
        defeated: false,
      },
      player: {
        ...base.player,
        mountedDinoId: mountDino.id,
        hasWaterskin: true,
        waterskinCharges: 3,
      },
      toast: { text: "Steady state check", tone: "info", remaining: 2 },
    };

    hud.update(richSnap, "xbox");

    const allEls = root.findAll(() => true);
    let mutations = 0;
    for (const el of allEls) {
      const origAppend = el.appendChild.bind(el);
      el.appendChild = <T extends FakeElement>(child: T): T => {
        mutations += 1;
        return origAppend(child);
      };

      const origAdd = el.classList.add.bind(el.classList);
      el.classList.add = (...classes: string[]): void => {
        mutations += 1;
        origAdd(...classes);
      };
      const origRemove = el.classList.remove.bind(el.classList);
      el.classList.remove = (...classes: string[]): void => {
        mutations += 1;
        origRemove(...classes);
      };
      const origToggle = el.classList.toggle.bind(el.classList);
      el.classList.toggle = (cls: string, force?: boolean): boolean => {
        mutations += 1;
        return origToggle(cls, force);
      };

      const origTextDesc = Object.getOwnPropertyDescriptor(FakeElement.prototype, "textContent");
      Object.defineProperty(el, "textContent", {
        get() {
          return origTextDesc?.get?.call(this) as string;
        },
        set(val: string) {
          mutations += 1;
          origTextDesc?.set?.call(this, val);
        },
      });

      const origClassDesc = Object.getOwnPropertyDescriptor(FakeElement.prototype, "className");
      Object.defineProperty(el, "className", {
        get() {
          return origClassDesc?.get?.call(this) as string;
        },
        set(val: string) {
          mutations += 1;
          origClassDesc?.set?.call(this, val);
        },
      });

      const rawStyle = el.style;
      Object.defineProperty(el, "style", {
        value: new Proxy(rawStyle, {
          set(target, prop, value: string) {
            mutations += 1;
            target[String(prop)] = value;
            return true;
          },
        }),
      });
    }

    hud.update(richSnap, "xbox");
    hud.update(richSnap, "xbox");
    hud.update(richSnap, "xbox");
    expect(mutations).toBe(0);

    // Changing a single hotbar slot updates cleanly
    hud.update(
      {
        ...richSnap,
        player: { ...richSnap.player, selectedSlot: 6 },
      },
      "xbox",
    );
    expect(mutations).toBeGreaterThan(0);
    expect(root.findAll((el) => el.dataset["hotbarSlot"] === "6")[0]?.dataset["active"]).toBe(
      "true",
    );

    hud.dispose();
  });

  it("de-overlaps compass markers when Obelisk, Camp, Beacon, and Death project to identical azimuths", () => {
    const { root, hud } = createHarness();
    const base = createMockSnapshot();
    // Player at (0, -66) facing yaw=0 (North +Z): Obelisk at (0, 68) is at bearing 0° (50%).
    // Place Wood Shelter, Beacon, and Death Cache directly along +Z so all 4 project to 50%.
    const alignedSnap: ArkSnapshot = {
      ...base,
      structures: [{ id: "hut-1", kind: "wood-shelter", x: 0, y: 2, z: -56, yaw: 0, lit: false }],
      beacons: [
        {
          id: "beacon-north",
          tier: "green",
          x: 0,
          z: -20,
          groundY: 2,
          currentY: 2,
          landed: true,
          looted: false,
        },
      ],
      deathBeacon: { x: 0, y: 2, z: -40, active: true },
    };

    hud.update(alignedSnap, "keyboard-mouse");

    const markerIds = ["obelisk", "beacon", "bed", "death"] as const;
    const leftPcts = markerIds.map((id) => {
      const el = root.findAll((n) => n.dataset["compassMarker"] === id)[0];
      expect(el?.classList.contains("visible")).toBe(true);
      const raw = el?.style["left"] ?? "";
      return Number.parseFloat(raw);
    });
    const sorted = [...leftPcts].sort((a, b) => a - b);
    expect(sorted[0]).toBeGreaterThanOrEqual(9);
    expect(sorted[sorted.length - 1]).toBeLessThanOrEqual(91);
    for (let i = 1; i < sorted.length; i += 1) {
      expect((sorted[i] ?? 0) - (sorted[i - 1] ?? 0)).toBeGreaterThanOrEqual(16);
    }

    hud.dispose();
  });

  it("renders full non-truncated Boss Dino Scan title and bright locked engram silhouettes", () => {
    const { doc, root, hud } = createHarness();
    const styleText = doc.head.children[0]?.textContent ?? "";
    expect(styleText).not.toContain("backdrop-filter");
    expect(styleText).toContain("max-width: 382px");
    expect(styleText).not.toContain(
      ".ark-scan-name {\n  font-size: 14.5px;\n  font-weight: 900;\n  letter-spacing: 0.5px;\n  color: #fde68a;\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;",
    );
    expect(styleText).toContain("border-color: #49b5cc");
    expect(styleText).toContain("opacity: 0.62");

    const guardian = createMockDino({
      id: "boss-guardian-1",
      species: "trex",
      name: "Alpha Rex Obelisk Guardian",
      level: 15,
      tamed: false,
      aiState: "chase",
      isBoss: true,
      hp: 1150,
      maxHp: 1150,
    });
    hud.update(
      createMockSnapshot({
        dinos: [guardian],
        focusedDinoId: guardian.id,
      }),
      "keyboard-mouse",
    );

    const dinoScan = root.findAll((el) => el.dataset["hudField"] === "dino-scan")[0];
    expect(dinoScan?.classList.contains("visible")).toBe(true);
    expect(dinoScan?.classList.contains("boss")).toBe(true);
    expect(dinoScan?.textContent).toContain("Alpha Rex Obelisk Guardian · Lv 15");
    expect(dinoScan?.textContent).toContain("ALPHA BOSS");

    hud.dispose();
  });

  it("highlights focused +STAT button via setImplantStatFocus() and renders KBM vs Xbox prompt hints with zero steady-state churn", () => {
    const { root, hud } = createHarness();
    const base = createMockSnapshot({
      activeOverlay: "implant",
      implantTab: "craft",
    });
    const withPts: ArkSnapshot = {
      ...base,
      player: { ...base.player, statPoints: 3 },
    };

    // Default focus is index 0 ("health") in KBM mode
    hud.update(withPts, "keyboard-mouse");
    const getStatBtn = (stat: string) =>
      root.findAll((el) => el.dataset["implantStat"] === stat)[0];
    expect(getStatBtn("health")?.classList.contains("focused")).toBe(true);
    expect(getStatBtn("stamina")?.classList.contains("focused")).toBe(false);

    const kbmHint = root.findAll((el) => el.dataset["implantField"] === "stat-hint")[0];
    expect(kbmHint).toBeDefined();
    expect(kbmHint?.textContent).toContain("Cycle");
    expect(kbmHint?.textContent).toContain("Upgrade");
    const kbmKeycaps = kbmHint?.findAll((el) => el.classList.contains("ark-keycap")) ?? [];
    expect(kbmKeycaps.map((el) => el.textContent)).toEqual(["Q", "E"]);
    expect(kbmHint?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)).toHaveLength(0);

    // Cycle focus via setImplantStatFocus() and switch to Xbox mode -> Y & LT SVG glyphs (never RT)
    hud.setImplantStatFocus(2);
    expect(getStatBtn("health")?.classList.contains("focused")).toBe(false);
    expect(getStatBtn("weight")?.classList.contains("focused")).toBe(true);

    hud.update(withPts, "xbox");
    expect(getStatBtn("weight")?.classList.contains("focused")).toBe(true);
    const xboxHint = root.findAll((el) => el.dataset["implantField"] === "stat-hint")[0];
    expect(xboxHint?.findAll((el) => el.dataset["xboxGlyph"] === "Y")).toHaveLength(1);
    expect(xboxHint?.findAll((el) => el.dataset["xboxGlyph"] === "LT")).toHaveLength(1);
    expect(xboxHint?.findAll((el) => el.dataset["xboxGlyph"] === "RT")).toHaveLength(0);
    expect(xboxHint?.textContent).toContain("Cycle");
    expect(xboxHint?.textContent).toContain("Upgrade");

    // Steady-state Implant update performs zero DOM mutations
    const statBar = root.findAll((el) => el.dataset["implantField"] === "stats")[0];
    let statMutations = 0;
    if (statBar) {
      const origAppend = statBar.appendChild.bind(statBar);
      statBar.appendChild = <T extends FakeElement>(child: T): T => {
        statMutations += 1;
        return origAppend(child);
      };
    }
    hud.update(withPts, "xbox");
    hud.update(withPts, "xbox");
    expect(statMutations).toBe(0);

    // Clearing focus with null removes highlight; 0 statPoints disables focus & hides hint
    hud.setImplantStatFocus(null);
    expect(getStatBtn("weight")?.classList.contains("focused")).toBe(false);
    hud.setImplantStatFocus(1);
    hud.update({ ...withPts, player: { ...withPts.player, statPoints: 0 } }, "xbox");
    expect(getStatBtn("stamina")?.classList.contains("focused")).toBe(false);
    expect(root.findAll((el) => el.dataset["implantField"] === "stat-hint")).toHaveLength(0);

    hud.dispose();
  });

  it("renders wired LB+↓ / Shift+3 3rd-person camera hints in both Gameplay Hotbar and Pause Controls with zero RS/V leftovers", () => {
    const { doc, root, hud } = createHarness();
    const styleText = doc.head.children[0]?.textContent ?? "";
    expect(styleText).not.toContain("backdrop-filter");

    // 1. Gameplay hotbar hints — Xbox mode
    const playSnap = createMockSnapshot({ mode: "playing" });
    hud.update(playSnap, "xbox");
    const hotbarHints = root.findAll((el) => el.classList.contains("ark-hotbar-hints"))[0];
    expect(hotbarHints).toBeDefined();
    const xboxCamPair = hotbarHints?.findAll(
      (el) => el.classList.contains("ark-hint-pair") && el.textContent.includes("Cam"),
    )[0];
    expect(xboxCamPair).toBeDefined();
    expect(
      xboxCamPair
        ?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)
        .map((el) => el.dataset["xboxGlyph"]),
    ).toEqual(["LB", "DPAD"]);
    expect(xboxCamPair?.textContent).toContain("+↓");
    expect(hotbarHints?.findAll((el) => el.dataset["xboxGlyph"] === "RS")).toHaveLength(0);

    // 2. Gameplay hotbar hints — KBM mode
    hud.update(playSnap, "keyboard-mouse");
    const kbmCamPair = hotbarHints?.findAll(
      (el) => el.classList.contains("ark-hint-pair") && el.textContent.includes("Cam"),
    )[0];
    expect(kbmCamPair).toBeDefined();
    expect(
      kbmCamPair?.findAll((el) => el.classList.contains("ark-keycap")).map((el) => el.textContent),
    ).toEqual(["Shift+3"]);
    expect(
      hotbarHints?.findAll((el) => el.classList.contains("ark-keycap")).map((el) => el.textContent),
    ).not.toContain("V");

    // 3. Pause Controls guide — Xbox mode
    const pauseSnap = createMockSnapshot({ mode: "paused" });
    hud.update(pauseSnap, "xbox", 0, false);
    const ctrlCard = root.findAll((el) => el.dataset["pauseControlsCard"] === "true")[0];
    const xboxCamRow = ctrlCard?.findAll(
      (el) => el.classList.contains("ark-ctrl-row") && el.textContent.includes("3rd-Person View"),
    )[0];
    expect(xboxCamRow).toBeDefined();
    expect(
      xboxCamRow
        ?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)
        .map((el) => el.dataset["xboxGlyph"]),
    ).toEqual(["DPAD", "LB", "DPAD"]);
    expect(xboxCamRow?.findAll((el) => el.dataset["xboxGlyph"] === "RS")).toHaveLength(0);
    expect(xboxCamRow?.textContent).toContain("↓ / ");
    expect(xboxCamRow?.textContent).toContain("+↓");

    // 4. Pause Controls guide — KBM mode
    hud.update(pauseSnap, "keyboard-mouse", 0, false);
    const kbmCamRow = ctrlCard?.findAll(
      (el) => el.classList.contains("ark-ctrl-row") && el.textContent.includes("3rd-Person View"),
    )[0];
    expect(kbmCamRow).toBeDefined();
    expect(
      kbmCamRow?.findAll((el) => el.classList.contains("ark-keycap")).map((el) => el.textContent),
    ).toEqual(["3", "Shift+3"]);
    expect(
      ctrlCard?.findAll((el) => el.classList.contains("ark-keycap")).map((el) => el.textContent),
    ).not.toContain("V");

    hud.dispose();
  });
});
