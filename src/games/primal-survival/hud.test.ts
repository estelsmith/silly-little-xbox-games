import { describe, expect, it, vi } from "vitest";
import { CRAFT_RECIPES, BLUEPRINT_SPECS, HOTBAR_SLOT_COUNT } from "./constants.ts";
import {
  PrimalHud,
  type PrimalLoadingState,
  WHISTLE_WHEEL_SECTORS,
  computeDistanceMeters,
  computeRelativeBearingDeg,
  formatHeadingCardinal,
  formatSpoilCountdown,
  resolveCompassMarkerPositions,
  resolvePromptHints,
} from "./hud.ts";
import {
  getCodexGridColumns,
  getCodexControlHints,
  getContainerCenterActions,
  hasNearbyStation,
  isRecipeOwned,
  stepCodexGridSelection,
} from "./hudCodex.ts";
import { worldToMapCoord } from "./hudMap.ts";
import { HUD_STYLES, buildIconSvg, clamp01, createSvgElement } from "./hudStyles.ts";
import { formatDinoStatGainLabel } from "./survivalSystems.ts";
import type {
  ActiveContainerSnapshot,
  PrimalSnapshot,
  DinoSnapshot,
  HotbarSlotSnapshot,
  HudActions,
  PromptAction,
  StructureSnapshot,
} from "./types.ts";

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
  scrollTop = 0;
  scrollHeight = 0;
  clientHeight = 0;
  readonly scrollIntoView = vi.fn();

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
  createElementCount = 0;

  constructor() {
    this.head = new FakeElement("head", this);
    this.body = new FakeElement("body", this);
  }

  createElement(tag: string): FakeElement {
    this.createElementCount += 1;
    return new FakeElement(tag, this);
  }

  createElementNS(_ns: string, tag: string): FakeElement {
    this.createElementCount += 1;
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
    onSelectCodexTab: vi.fn(),
    onSelectCodexItem: vi.fn(),
    onUnlockBlueprint: vi.fn(),
    onCraftRecipe: vi.fn(),
    onCommandDino: vi.fn(),
    onCloseCodex: vi.fn(),
    onRespawn: vi.fn(),
    onContinueSandbox: vi.fn(),
    onSelectHotbarSlot: vi.fn(),
    onAllocateStat: vi.fn(),
    onSetDinoStance: vi.fn(),
    onToggleAudioMute: vi.fn(),
    onTransferItem: vi.fn(),
    onToggleContainerPower: vi.fn(),
    onAllocateDinoStat: vi.fn(),
    onSelectWhistleOption: vi.fn(),
    onCloseWhistleWheel: vi.fn(),
    onRepairActiveTool: vi.fn(),
    onDropResource: vi.fn(),
    onOpenDinoInventory: vi.fn(),
    onUnclaimDino: vi.fn(),
  };
}

function createDefaultHotbar(): readonly HotbarSlotSnapshot[] {
  return [
    {
      index: 0,
      role: "pick",
      itemId: "stone-pick",
      label: "Pick",
      unlocked: true,
      count: null,
      durability: 0.85,
    },
    {
      index: 1,
      role: "hatchet",
      itemId: "stone-hatchet",
      label: "Hatchet",
      unlocked: true,
      count: null,
      durability: 0.45,
    },
    {
      index: 2,
      role: "spear",
      itemId: "wooden-spear",
      label: "Spear",
      unlocked: true,
      count: 3,
      durability: 0.2,
    },
    {
      index: 3,
      role: "knockout",
      itemId: "tranq-bow",
      label: "Tranq Bow",
      unlocked: true,
      count: 6,
      durability: 0.9,
    },
    {
      index: 4,
      role: "torch",
      itemId: "torch",
      label: "Torch",
      unlocked: true,
      count: null,
      durability: 0.65,
    },
    {
      index: 5,
      role: "food",
      itemId: "food",
      label: "Food",
      unlocked: true,
      count: 5,
      durability: null,
    },
    {
      index: 6,
      role: "bola",
      itemId: "bola",
      label: "Bola",
      unlocked: true,
      count: 2,
      durability: null,
    },
  ];
}

function createMockStructure(overrides: Partial<StructureSnapshot> = {}): StructureSnapshot {
  return {
    id: "struct-1",
    kind: "campfire",
    tier: "thatch",
    x: 0,
    y: 2,
    z: -60,
    yaw: 0,
    lit: false,
    doorOpen: false,
    fuelSeconds: 0,
    maxFuelSeconds: 180,
    hasContainer: true,
    inventory: {},
    processProgress: 0,
    ...overrides,
  };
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
    xp: 25,
    xpToNext: 100,
    statPoints: 0,
    statLevels: { health: 0, stamina: 0, weight: 0, melee: 0 },
    weight: 10,
    maxWeight: 260,
    saddleArmor: 0,
    passiveTameable: false,
    flying: false,
    aquatic: false,
    plateMode: "hardened",
    bleedTimer: 0,
    inventory: {},
    ...overrides,
  };
}

function createMockSnapshot(overrides: Partial<PrimalSnapshot> = {}): PrimalSnapshot {
  return {
    worldRevision: 1,
    mode: "playing",
    activeOverlay: "none",
    codexTab: "craft",
    codexSelection: 0,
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
      oxygen: 100,
      maxOxygen: 100,
      underwater: false,
      torpor: 0,
      maxTorpor: 100,
      isUnconscious: false,
      crouching: false,
      isOverweight: false,
      hasHomeShelter: false,
      temperatureC: 25,
      isCold: false,
      venomTimer: 0,
      level: 1,
      xp: 20,
      xpToNext: 60,
      blueprintPoints: 6,
      hasHideArmor: false,
      hasFlakArmor: false,
      hasParasaurSaddle: false,
      hasApexSaddle: false,
      hasPick: false,
      hasMetalPick: false,
      hasHatchet: false,
      hasMetalHatchet: false,
      hasPike: false,
      hasTorch: false,
      hasClub: false,
      hasSlingshot: false,
      hasTranqBow: false,
      hasCrossbow: false,
      selectedSlot: 0,
      mountedDinoId: null,
      swingProgress: 0,
      awakeningProgress: 0,
      hurtFlash: 0,
      placementKind: null,
      placementPos: null,
      placementValid: true,
      placementSnapped: false,
      placementTier: "thatch",
      statPoints: 0,
      statLevels: { health: 0, stamina: 0, oxygen: 0, weight: 0, melee: 0 },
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
      xpBoostTimer: 0,
      rawMeatSpoilTimer: 90,
      cookedMeatSpoilTimer: 360,
    },
    resources: {
      thatch: 10,
      wood: 8,
      stone: 6,
      flint: 4,
      fiber: 10,
      sweetberry: 8,
      drowsyberry: 6,
      rawMeat: 4,
      cookedMeat: 2,
      spoiledMeat: 2,
      hide: 6,
      sedative: 2,
      charcoal: 2,
      flintpowder: 2,
      gunpowder: 0,
      metalOre: 4,
      metalIngot: 2,
      silicaPearl: 1,
      artifact: 0,
    },
    hotbar: createDefaultHotbar(),
    unlockedBlueprints: ["stone-pick", "campfire", "waterskin"],
    dinos: [],
    focusedDinoId: null,
    nodes: [],
    structures: [],
    beacons: [],
    projectiles: [],
    droppedSpears: [],
    deathBeacon: { x: 0, y: 0, z: 0, active: false, remainingSeconds: 0 },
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
    whistleWheelSelection: "follow",
    whistleMoveTarget: null,
    activeContainer: null,
    fieldJournals: [
      {
        id: "note-clara-beach",
        title: "Clara's Beach Journal",
        author: "Dr. Clara Vance",
        excerpt: "I woke beneath a glowing wrist codex on golden sand.",
        x: 24,
        y: 2,
        z: -60,
        yaw: -0.6,
        discovered: true,
      },
      {
        id: "note-finch-sedative",
        title: "Finch's Sedative Formula",
        author: "Prof. Alistair Finch",
        excerpt: "Crush three Drowsyberries with Spoiled Meat.",
        x: -26,
        y: 3,
        z: -22,
        yaw: 0.8,
        discovered: false,
      },
    ],
    activeJournalBanner: null,
    artifactCave: {
      entranceX: -44,
      entranceZ: 42,
      pedestalX: -52,
      pedestalY: 6,
      pedestalZ: 50,
      artifactReady: true,
      respawnRemaining: 0,
    },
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
  hud: PrimalHud;
} {
  const doc = new FakeDocument();
  const container = doc.createElement("div");
  doc.body.appendChild(container);
  const actions = createMockActions();
  const hud = new PrimalHud(container as unknown as HTMLElement, actions, 1280, 720);
  const root = container.children[0];
  if (!root) {
    throw new Error("Expected HUD root element to be mounted");
  }
  return { doc, container, root, actions, hud };
}

function xboxGlyphIds(el: FakeElement | undefined): string[] {
  return (el?.findAll((c) => c.dataset["xboxGlyph"] !== undefined) ?? []).map(
    (c) => c.dataset["xboxGlyph"] ?? "",
  );
}

function keycaps(el: FakeElement | undefined): string[] {
  return (el?.findAll((c) => c.classList.contains("primal-keycap")) ?? []).map(
    (c) => c.textContent,
  );
}

function byData(root: FakeElement, key: string, value: string): FakeElement | undefined {
  return root.findAll((el) => el.dataset[key] === value)[0];
}

describe("PrimalHud pure helpers & modular utilities", () => {
  it("formats compass cardinals, bearings, distances, clamping & map coordinates accurately", () => {
    expect(formatHeadingCardinal(0)).toBe("N");
    expect(formatHeadingCardinal(Math.PI / 4)).toBe("NE");
    expect(formatHeadingCardinal(Math.PI / 2)).toBe("E");
    expect(formatHeadingCardinal(Math.PI)).toBe("S");
    expect(formatHeadingCardinal(-Math.PI / 2)).toBe("W");
    expect(formatHeadingCardinal(Number.NaN)).toBe("N");

    expect(computeRelativeBearingDeg(0, -66, 0, 0, 68)).toBe(0);
    expect(computeRelativeBearingDeg(0, 0, 0, 20, 0)).toBe(90);
    expect(computeRelativeBearingDeg(0, 0, 0, -20, 0)).toBe(-90);
    expect(computeRelativeBearingDeg(5, 5, 0, 5, 5)).toBe(0);
    expect(computeDistanceMeters(0, -66, 0, 68)).toBe(134);
    expect(computeDistanceMeters(0, 0, Number.NaN, 0)).toBe(0);

    expect(clamp01(Number.NaN)).toBe(0);
    expect(clamp01(-0.5)).toBe(0);
    expect(clamp01(1.5)).toBe(1);
    expect(clamp01(0.4)).toBe(0.4);

    const center = worldToMapCoord(0, 0);
    expect(center).toEqual({ mx: 120, my: 120 });
    const north = worldToMapCoord(0, 110);
    expect(north.my).toBeLessThan(center.my);
  });

  it("handles SVG creation fallback when createElementNS is unavailable and dark-silhouette icon styling", () => {
    const fallbackDoc = {
      createElement: (tag: string) => new FakeElement(tag, new FakeDocument()),
    } as unknown as Document;
    const spanEl = createSvgElement(fallbackDoc, "svg") as unknown as FakeElement;
    expect(spanEl.tagName).toBe("SPAN");

    const doc = new FakeDocument();
    const silIcon = buildIconSvg(
      doc as unknown as Document,
      "M0 0h10v10H0Z",
      "#4fe8ff",
      15,
      false,
      "#4fe8ff",
    ) as unknown as FakeElement;
    expect(silIcon.children[0]?.getAttribute("fill")).toBe("#0D1F29");
    expect(silIcon.children[0]?.getAttribute("stroke")).toBe("#4fe8ff");

    const strokeSilIcon = buildIconSvg(
      doc as unknown as Document,
      "M0 0L10 10",
      "#4fe8ff",
      15,
      true,
      "#4fe8ff",
    ) as unknown as FakeElement;
    expect(strokeSilIcon.children[0]?.getAttribute("fill")).toBe("none");
    expect(strokeSilIcon.children[0]?.getAttribute("stroke")).toBe("#4fe8ff");
  });

  it("resolves colliding compass markers with guaranteed minimum separation and edge bounds", () => {
    expect(resolveCompassMarkerPositions([])).toEqual([]);
    expect(resolveCompassMarkerPositions([50])).toEqual([50]);
    expect(resolveCompassMarkerPositions([2])).toEqual([9]);
    expect(resolveCompassMarkerPositions([50, 50])).toEqual([42, 58]);
    expect(resolveCompassMarkerPositions([20, 75])).toEqual([20, 75]);

    const quad = resolveCompassMarkerPositions([50, 50, 50, 50]);
    expect(quad).toEqual([26, 42, 58, 74]);
    for (let i = 1; i < quad.length; i += 1) {
      expect((quad[i] ?? 0) - (quad[i - 1] ?? 0)).toBeGreaterThanOrEqual(16);
    }

    expect(resolveCompassMarkerPositions([5, 5, 6])).toEqual([9, 25, 41]);
    expect(resolveCompassMarkerPositions([95, 95, 94])).toEqual([75, 91, 59]);
  });

  it("checks recipe ownership across all primitive & metal gear and nearby station detection", () => {
    const base = createMockSnapshot();
    const allOwned: PrimalSnapshot = {
      ...base,
      player: {
        ...base.player,
        hasPick: true,
        hasMetalPick: true,
        hasHatchet: true,
        hasMetalHatchet: true,
        hasPike: true,
        hasTorch: true,
        hasWaterskin: true,
        hasClub: true,
        hasSlingshot: true,
        hasTranqBow: true,
        hasCrossbow: true,
        hasHideArmor: true,
        hasFlakArmor: true,
        hasParasaurSaddle: true,
        hasApexSaddle: true,
        nearFire: true,
      },
      structures: [
        createMockStructure({ id: "m1", kind: "mortar-pestle", x: 1, z: -65 }),
        createMockStructure({ id: "f1", kind: "refining-forge", x: 2, z: -65, lit: true }),
        createMockStructure({ id: "s1", kind: "smithy", x: -2, z: -65 }),
      ],
    };

    for (const id of [
      "stone-pick",
      "metal-pick",
      "stone-hatchet",
      "metal-hatchet",
      "pike",
      "torch",
      "waterskin",
      "wooden-club",
      "slingshot",
      "tranq-bow",
      "crossbow",
      "hide-armor",
      "flak-armor",
      "parasaur-saddle",
      "apex-saddle",
    ] as const) {
      expect(isRecipeOwned(allOwned, id)).toBe(true);
    }
    expect(isRecipeOwned(allOwned, "campfire")).toBe(false);

    // A lit Refining Forge sets player.nearFire=true, but MUST NOT satisfy "campfire" (Cook Raw Meat)!
    expect(hasNearbyStation(allOwned, "campfire")).toBe(false);
    expect(hasNearbyStation(allOwned, "mortar-pestle")).toBe(true);
    expect(hasNearbyStation(allOwned, "refining-forge")).toBe(true);
    expect(hasNearbyStation(allOwned, "smithy")).toBe(true);
    expect(hasNearbyStation(base, "smithy")).toBe(false);
    expect(hasNearbyStation(base, "refining-forge")).toBe(false);

    // Only an actual lit campfire satisfies "campfire"
    const withLitCampfire: PrimalSnapshot = {
      ...allOwned,
      structures: [
        ...allOwned.structures,
        createMockStructure({ id: "cf-1", kind: "campfire", x: 1, z: -65, lit: true }),
      ],
    };
    expect(hasNearbyStation(withLitCampfire, "campfire")).toBe(true);
    const withUnlitCampfire: PrimalSnapshot = {
      ...base,
      player: { ...base.player, nearFire: true },
      structures: [
        createMockStructure({ id: "cf-unlit", kind: "campfire", x: 1, z: -65, lit: false }),
      ],
    };
    expect(hasNearbyStation(withUnlitCampfire, "campfire")).toBe(false);

    // Active container satisfies station check (and checks lit for forge/campfire)
    const forgeContainer: ActiveContainerSnapshot = {
      id: "f-active",
      kind: "structure",
      title: "Refining Forge",
      subtitle: "Smelts Metal Ore",
      structureKind: "refining-forge",
      dinoId: null,
      lit: true,
      canToggleLit: true,
      fuelSeconds: 60,
      maxFuelSeconds: 180,
      processProgress: 0.5,
      weight: 10,
      maxWeight: 120,
      inventory: { metalOre: 4 },
    };
    expect(hasNearbyStation({ ...base, activeContainer: forgeContainer }, "refining-forge")).toBe(
      true,
    );
    expect(
      hasNearbyStation(
        { ...base, activeContainer: { ...forgeContainer, lit: false } },
        "refining-forge",
      ),
    ).toBe(false);
    expect(
      hasNearbyStation(
        {
          ...base,
          activeContainer: { ...forgeContainer, structureKind: "smithy", canToggleLit: false },
        },
        "smithy",
      ),
    ).toBe(true);
  });
});

describe("PrimalHud headless safety & zero-blur CSS guardrails", () => {
  it("handles bare/headless stub containers safely without throwing", () => {
    const actions = createMockActions();
    const snap = createMockSnapshot({ mode: "title" });

    const noDocContainer = {} as unknown as HTMLElement;
    const hudA = new PrimalHud(noDocContainer, actions, 1280, 720);
    expect(() => {
      hudA.resize(1280, 720);
      hudA.setWhistleWheelState(true, 1);
      hudA.triggerHitFeedback(32, false);
      hudA.update(snap, "keyboard-mouse");
      hudA.dispose();
    }).not.toThrow();

    const stubDocContainer = {
      ownerDocument: {
        createElement: () => ({}),
      },
      appendChild: () => ({}),
    } as unknown as HTMLElement;
    const hudB = new PrimalHud(stubDocContainer, actions, 1920, 1080);
    expect(() => {
      hudB.resize(1920, 1080);
      hudB.update(snap, "xbox");
      hudB.dispose();
    }).not.toThrow();
  });

  it("contains STRICTLY zero backdrop-filter CSS, uses hex-grid styling, scales via resize(), and disposes idempotently", () => {
    expect(HUD_STYLES).not.toContain("backdrop-filter");
    const { doc, container, hud } = createHarness();
    const styleEl = doc.head.children[0];
    expect(styleEl).toBeDefined();
    expect(styleEl?.getAttribute("id")).toBe("primal-hud-styles");
    expect(styleEl?.textContent).not.toContain("backdrop-filter");
    expect(styleEl?.textContent).toContain("data:image/svg+xml");
    expect(styleEl?.textContent).toContain("white-space: nowrap");
    expect(styleEl?.textContent).toContain("#0d1f29");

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

describe("PrimalHud Vitals (Oxygen & Torpor), Vignettes, Hotbar Durability, Hitmarkers, Pooled Damage & Field Journal Banner", () => {
  it("renders title screen, toggles Continue Island based on hasSavedRun, and dispatches clicks", () => {
    const { root, actions, hud } = createHarness();
    const titleSnap = createMockSnapshot({ mode: "title", hasSavedRun: false });

    hud.update(titleSnap, "keyboard-mouse", 0);
    const titleOverlay = root.findAll((el) => el.dataset["overlay"] === "title")[0];
    expect(titleOverlay?.classList.contains("visible")).toBe(true);
    expect(titleOverlay?.textContent).toContain("PRIMAL SURVIVAL");
    expect(titleOverlay?.textContent).toContain("PRIMEVAL ISLE");

    const startBtn = root.findAll((el) => el.dataset["titleOption"] === "0")[0];
    const continueBtn = root.findAll((el) => el.dataset["titleOption"] === "1")[0];
    const launcherBtn = root.findAll((el) => el.dataset["titleOption"] === "2")[0];
    expect(startBtn?.classList.contains("selected")).toBe(true);
    expect(continueBtn?.classList.contains("primal-title-btn-hidden")).toBe(true);

    hud.update({ ...titleSnap, hasSavedRun: true }, "xbox", 1);
    expect(continueBtn?.classList.contains("primal-title-btn-hidden")).toBe(false);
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

  it("renders conditional Oxygen (pulsing < 25%), Player Torpor alert, 10 status badges, 5 vignettes, Field Journal banner, hotbar durability, ADS brackets & pooled hit feedback", () => {
    const { doc, root, actions, hud } = createHarness();
    const koTrike = createMockDino({
      id: "dino-trike-ko",
      aiState: "unconscious",
      tameProgress: 56,
      tameEffectiveness: 94,
      hungerProgress: 1,
      bolaTimer: 12.2,
      bleedTimer: 4.5,
    });
    const base = createMockSnapshot();
    const snap: PrimalSnapshot = {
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
      structures: [createMockStructure({ id: "s-1", kind: "wood-shelter", x: 0, z: -20 })],
      deathBeacon: { x: -10, y: 1, z: -50, active: true, remainingSeconds: 420 },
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
      activeJournalBanner: {
        id: "note-clara-beach",
        title: "Clara's Beach Journal",
        author: "Dr. Clara Vance",
        excerpt: "Gentle Dodos will eat Sweetberries straight from your hand.",
        remaining: 6.0,
      },
      prompt: {
        kind: "tame-dino",
        title: "Unconscious Triceratops",
        primaryLabel: "Feed Sweetberry",
        secondaryLabel: "Feed Sedative",
        targetId: koTrike.id,
      },
      player: {
        ...base.player,
        hp: 24,
        stamina: 15,
        food: 18,
        water: 16,
        oxygen: 18,
        maxOxygen: 100,
        inWater: true,
        underwater: true,
        torpor: 62,
        maxTorpor: 100,
        isUnconscious: true,
        crouching: true,
        hasHomeShelter: true,
        xpBoostTimer: 120,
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
        hasFlakArmor: true,
        cameraView: "third-person",
      },
      toast: { text: "Alpha Rex summoned!", tone: "warn", remaining: 3 },
    };

    hud.update(snap, "xbox", 0, false, 0.75, 1 / 60);

    // All 5 edge vignettes active
    expect(
      root.findAll((el) => el.dataset["hudField"] === "hurt-vignette")[0]?.style["opacity"],
    ).toBe("0.5");
    expect(
      root.findAll((el) => el.dataset["hudField"] === "cold-vignette")[0]?.style["opacity"],
    ).toBe("0.75");
    expect(
      root.findAll((el) => el.dataset["hudField"] === "venom-vignette")[0]?.style["opacity"],
    ).toBe("0.8");
    expect(
      root.findAll((el) => el.dataset["hudField"] === "underwater-vignette")[0]?.style["opacity"],
    ).toBe("0.82");
    expect(
      root.findAll((el) => el.dataset["hudField"] === "heat-vignette")[0]?.style["opacity"],
    ).toBe("0.68");

    // 7 vital rows (including conditional Oxygen pulsing crimson < 25%) + Player Torpor alert
    const vitalRows = root.findAll((el) => el.dataset["vital"] !== undefined);
    expect(vitalRows).toHaveLength(7);
    const oxygenRow = root.findAll((el) => el.dataset["vital"] === "oxygen")[0];
    expect(oxygenRow?.classList.contains("visible")).toBe(true);
    expect(oxygenRow?.textContent).toContain("18 O₂");
    expect(oxygenRow?.findAll((el) => el.classList.contains("oxygen-low")).length).toBe(1);

    const torporAlert = root.findAll((el) => el.dataset["hudField"] === "player-torpor")[0];
    expect(torporAlert?.classList.contains("visible")).toBe(true);
    expect(torporAlert?.classList.contains("unconscious")).toBe(true);
    expect(torporAlert?.textContent).toContain("UNCONSCIOUS!");
    expect(torporAlert?.textContent).toContain("62 / 100");

    // All 10 status badges visible (incl. home, xp-boost, crouch)
    for (const icon of [
      "cold",
      "hot",
      "injured",
      "encumbered",
      "venom",
      "fire",
      "shelter",
      "home",
      "xp-boost",
      "crouch",
    ]) {
      const badge = root.findAll((el) => el.dataset["statusIcon"] === icon)[0];
      expect(badge?.classList.contains("visible")).toBe(true);
    }

    // Armor chip shows Flak Armor -55% & 2x XP chip visible
    expect(root.findAll((el) => el.dataset["hudField"] === "armor-chip")[0]?.textContent).toBe(
      "FLAK ARMOR -55%",
    );
    expect(
      root.findAll((el) => el.dataset["hudField"] === "xp-boost-chip")[0]?.textContent,
    ).toContain("2× XP 120s");

    // Field Journal Banner visible with boss-offset & Toast shifted to journal-offset
    const journalBanner = root.findAll((el) => el.dataset["hudField"] === "journal-banner")[0];
    expect(journalBanner?.classList.contains("visible")).toBe(true);
    expect(journalBanner?.classList.contains("boss-offset")).toBe(true);
    expect(journalBanner?.textContent).toContain("Clara's Beach Journal");
    expect(
      root
        .findAll((el) => el.dataset["hudField"] === "toast")[0]
        ?.classList.contains("journal-offset"),
    ).toBe(true);

    // Hotbar durability strips: slot 0 ok (0.85), slot 1 mid (0.45), slot 2 low (0.2), slot 4 torch fuel (0.65)
    const durFills = root.findAll((el) => el.dataset["slotDurability"] === "true");
    expect(durFills).toHaveLength(HOTBAR_SLOT_COUNT);
    expect(durFills[0]?.classList.contains("ok")).toBe(true);
    expect(durFills[1]?.classList.contains("mid")).toBe(true);
    expect(durFills[2]?.classList.contains("low")).toBe(true);
    expect(durFills[4]?.classList.contains("fuel")).toBe(true);
    expect(durFills[0]?.style["transform"]).toBe("scaleX(0.85)");

    // ADS tension brackets visible when aimDrawProgress > 0
    const adsEl = root.findAll((el) => el.dataset["hudField"] === "ads-brackets")[0];
    expect(adsEl?.classList.contains("visible")).toBe(true);

    // Trigger Hit Feedback (damage + torpor) & verify ZERO runtime createElement calls across 8 triggers!
    const createdBefore = doc.createElementCount;
    hud.triggerHitFeedback(48, false, 640, 320);
    hud.triggerHitFeedback(65, true, 660, 300);
    for (let i = 0; i < 6; i += 1) {
      hud.triggerHitFeedback(15 + i, i % 2 === 0);
    }
    expect(doc.createElementCount).toBe(createdBefore);

    const hitmarker = root.findAll((el) => el.dataset["hudField"] === "hitmarker")[0];
    expect(hitmarker?.classList.contains("visible")).toBe(true);
    const dmgSlots = root.findAll((el) => el.dataset["damageSlot"] !== undefined);
    expect(dmgSlots).toHaveLength(6);
    expect(dmgSlots.every((el) => el.classList.contains("visible"))).toBe(true);

    // Advance dt so hitmarker expires (0.28s) and damage numbers rise & expire (0.9s)
    for (let step = 0; step < 12; step += 1) {
      hud.update(snap, "xbox", 0, false, 0, 0.1);
    }
    expect(hitmarker?.classList.contains("visible")).toBe(false);
    expect(adsEl?.classList.contains("visible")).toBe(false);
    expect(dmgSlots.every((el) => !el.classList.contains("visible"))).toBe(true);

    // Clicking hotbar slot dispatches callback
    root.findAll((el) => el.dataset["hotbarSlot"] === "6")[0]?.dispatch("click");
    expect(actions.onSelectHotbarSlot).toHaveBeenCalledWith(6);

    // Verify passive-tame Dodo scan, mounted Pteranodon flight & Stego plate badges
    const passiveDodo = createMockDino({
      id: "dodo-p",
      species: "dodo",
      name: "Dodo",
      aiState: "wander",
      tamed: false,
      passiveTameable: true,
      torpor: 0,
      tameProgress: 0,
    });
    const flyingPtera = createMockDino({
      id: "mount-ptera",
      species: "pteranodon",
      name: "Pteranodon",
      tamed: true,
      saddled: true,
      aiState: "mounted",
      flying: true,
    });
    hud.update(
      {
        ...base,
        dinos: [flyingPtera, passiveDodo],
        focusedDinoId: passiveDodo.id,
        player: { ...base.player, mountedDinoId: flyingPtera.id },
      },
      "keyboard-mouse",
    );
    expect(
      root.findAll((el) => el.dataset["scanField"] === "passive")[0]?.classList.contains("visible"),
    ).toBe(true);
    const mountBadge = root.findAll((el) => el.dataset["mountField"] === "mode-badge")[0];
    expect(mountBadge?.classList.contains("visible")).toBe(true);
    expect(mountBadge?.textContent).toContain("AIRBORNE FLIGHT");

    // Stego mount plate badge
    const stegoMount = createMockDino({
      id: "mount-stego",
      species: "stego",
      name: "Stegosaurus",
      tamed: true,
      saddled: true,
      aiState: "mounted",
      plateMode: "sharpened",
    });
    hud.update(
      {
        ...base,
        dinos: [stegoMount],
        player: { ...base.player, mountedDinoId: stegoMount.id },
      },
      "xbox",
    );
    expect(mountBadge?.textContent).toContain("SHARPENED");

    hud.dispose();
  });
});

describe("PrimalHud Whistle Radial Wheel, 3-Column Container Transfer, Dark-Silhouette Blueprints, Codex & Map", () => {
  it("renders 7-sector Whistle Radial Wheel via snapshot and setWhistleWheelState() with Xbox/KBM glyphs & callbacks", () => {
    const { root, actions, hud } = createHarness();
    const base = createMockSnapshot();

    // Open via snapshot overlay
    hud.update(
      {
        ...base,
        activeOverlay: "whistle-wheel",
        whistleWheelSelection: "attack-target",
      },
      "xbox",
    );
    const wheelOverlay = root.findAll((el) => el.dataset["overlay"] === "whistle-wheel")[0];
    expect(wheelOverlay?.classList.contains("visible")).toBe(true);

    const sectors = root.findAll((el) => el.dataset["whistleSector"] !== undefined);
    expect(WHISTLE_WHEEL_SECTORS).toHaveLength(7);
    expect(sectors).toHaveLength(7);
    expect(sectors[2]?.classList.contains("selected")).toBe(true);
    const hintsEl = root.findAll((el) => el.dataset["whistleField"] === "hints")[0];
    expect(hintsEl?.findAll((el) => el.dataset["xboxGlyph"] === "A")).toHaveLength(1);

    // Selecting stance-aggressive highlights sector 6 cleanly (no 6-vs-7 mismatch)
    hud.update(
      {
        ...base,
        activeOverlay: "whistle-wheel",
        whistleWheelSelection: "stance-aggressive",
      },
      "xbox",
    );
    expect(sectors[6]?.classList.contains("selected")).toBe(true);
    expect(sectors[5]?.classList.contains("selected")).toBe(false);

    // Click Follow All (sector 0), Neutral (sector 5), Aggressive (sector 6) & Center Cancel
    sectors[0]?.dispatch("click");
    expect(actions.onSelectWhistleOption).toHaveBeenCalledWith("follow");
    sectors[5]?.dispatch("click");
    expect(actions.onSelectWhistleOption).toHaveBeenCalledWith("stance-neutral");
    sectors[6]?.dispatch("click");
    expect(actions.onSelectWhistleOption).toHaveBeenCalledWith("stance-aggressive");

    // Switch to KBM & test direct setWhistleWheelState API
    hud.update({ ...base, activeOverlay: "none" }, "keyboard-mouse");
    expect(wheelOverlay?.classList.contains("visible")).toBe(false);

    hud.setWhistleWheelState(true, 6);
    expect(wheelOverlay?.classList.contains("visible")).toBe(true);
    expect(sectors[6]?.classList.contains("selected")).toBe(true);
    expect(hintsEl?.findAll((el) => el.classList.contains("primal-keycap")).length).toBeGreaterThan(
      0,
    );

    const closeBtn = root.findAll((el) => el.dataset["whistleAction"] === "close")[0];
    closeBtn?.dispatch("click");
    expect(actions.onCloseWhistleWheel).toHaveBeenCalledTimes(1);

    hud.setWhistleWheelState(false);
    expect(wheelOverlay?.classList.contains("visible")).toBe(false);

    hud.dispose();
  });

  it("renders 3-Column Container Transfer for Structures (Fuel/Ignite/Craft) and Tamed Dinos (Leveling), plus Dark-Silhouette Blueprints, Codex & 2D Map", () => {
    const { root, actions, hud } = createHarness();
    const tamedRaptor = createMockDino({
      id: "tame-raptor-1",
      species: "raptor",
      name: "Raptor",
      tamed: true,
      saddled: true,
      saddleArmor: 25,
      aiState: "follow",
      whistleOrder: "follow",
      stance: "neutral",
      statPoints: 2,
      x: 14,
      z: -28,
      inventory: { rawMeat: 6, hide: 4 },
    });

    const forgeContainer: ActiveContainerSnapshot = {
      id: "forge-1",
      kind: "structure",
      title: "Refining Forge",
      subtitle: "Burns fuel to smelt Metal Ore into Ingots",
      structureKind: "refining-forge",
      dinoId: null,
      lit: true,
      canToggleLit: true,
      fuelSeconds: 90,
      maxFuelSeconds: 180,
      processProgress: 0.45,
      weight: 18,
      maxWeight: 120,
      inventory: { metalOre: 6, wood: 4 },
    };

    const base = createMockSnapshot({
      activeOverlay: "codex",
      codexTab: "container",
      activeContainer: forgeContainer,
      dinos: [tamedRaptor],
      whistleMoveTarget: { x: 10, y: 2, z: -20 },
      structures: [
        createMockStructure({ id: "s1", kind: "campfire", x: -4, z: -60, lit: true }),
        createMockStructure({ id: "s2", kind: "storage-box", x: 2, z: -60 }),
        createMockStructure({ id: "s3", kind: "wood-shelter", x: 6, z: -58 }),
        createMockStructure({ id: "s4", kind: "mortar-pestle", x: 0, z: -58 }),
        createMockStructure({ id: "s5", kind: "refining-forge", x: -2, z: -58, lit: true }),
        createMockStructure({ id: "s6", kind: "smithy", x: 4, z: -58 }),
        createMockStructure({ id: "s7", kind: "foundation", x: -8, z: -56 }),
        createMockStructure({ id: "s8", kind: "wall", x: -8, z: -53 }),
        createMockStructure({ id: "s9", kind: "doorframe", x: -5, z: -56 }),
        createMockStructure({ id: "s10", kind: "roof", x: -8, z: -56 }),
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
      deathBeacon: { x: -12, y: 2, z: -48, active: true, remainingSeconds: 300 },
    });

    const withStatPts: PrimalSnapshot = {
      ...base,
      player: {
        ...base.player,
        statPoints: 2,
        hasPick: true,
        hasWaterskin: true,
      },
    };

    // 1. 3-Column Container Transfer (Refining Forge)
    hud.setContainerFocus("player", 0);
    hud.update(withStatPts, "keyboard-mouse");
    expect(root.findAll((el) => el.dataset["containerColumn"] === "player")).toHaveLength(1);
    expect(root.findAll((el) => el.dataset["containerColumn"] === "center")).toHaveLength(1);
    expect(root.findAll((el) => el.dataset["containerColumn"] === "container")).toHaveLength(1);

    root
      .findAll((el) => el.dataset["transferAction"] === "deposit-one:thatch")[0]
      ?.dispatch("click");
    expect(actions.onTransferItem).toHaveBeenCalledWith("forge-1", "thatch", 1);

    root
      .findAll((el) => el.dataset["transferAction"] === "deposit-all:thatch")[0]
      ?.dispatch("click");
    expect(actions.onTransferItem).toHaveBeenCalledWith("forge-1", "thatch", 10);

    root.findAll((el) => el.dataset["transferAction"] === "drop:thatch")[0]?.dispatch("click");
    expect(actions.onDropResource).toHaveBeenCalledWith("thatch", 5);

    root
      .findAll((el) => el.dataset["transferAction"] === "take-one:metalOre")[0]
      ?.dispatch("click");
    expect(actions.onTransferItem).toHaveBeenCalledWith("forge-1", "metalOre", -1);

    root
      .findAll((el) => el.dataset["transferAction"] === "take-all:metalOre")[0]
      ?.dispatch("click");
    expect(actions.onTransferItem).toHaveBeenCalledWith("forge-1", "metalOre", -6);

    root.findAll((el) => el.dataset["containerAction"] === "toggle-power")[0]?.dispatch("click");
    expect(actions.onToggleContainerPower).toHaveBeenCalledWith("forge-1");

    root.findAll((el) => el.dataset["containerCraft"] === "smelt-ingot")[0]?.dispatch("click");
    expect(actions.onCraftRecipe).toHaveBeenCalledWith("smelt-ingot");

    // Repair active tool button in stat bar
    root.findAll((el) => el.dataset["codexAction"] === "repair-tool")[0]?.dispatch("click");
    expect(actions.onRepairActiveTool).toHaveBeenCalledTimes(1);

    // 2. 3-Column Container Transfer for Tamed Dino Inventory + Dino Stat Leveling
    const dinoContainer: ActiveContainerSnapshot = {
      id: tamedRaptor.id,
      kind: "dino",
      title: "Raptor Inventory",
      subtitle: "Companion saddle pack & leveling",
      structureKind: null,
      dinoId: tamedRaptor.id,
      lit: false,
      canToggleLit: false,
      fuelSeconds: 0,
      maxFuelSeconds: 0,
      processProgress: 0,
      weight: 4,
      maxWeight: 260,
      inventory: { rawMeat: 6 },
    };
    hud.setContainerFocus("container", 0);
    hud.update({ ...withStatPts, activeContainer: dinoContainer }, "xbox");
    root.findAll((el) => el.dataset["containerDinoStat"] === "melee")[0]?.dispatch("click");
    expect(actions.onAllocateDinoStat).toHaveBeenCalledWith(tamedRaptor.id, "melee");

    // Empty container fallback
    hud.update({ ...withStatPts, activeContainer: null }, "xbox");
    expect(root.findAll((el) => el.dataset["containerField"] === "empty")).toHaveLength(1);

    // 3. Craft tab + 5 Survivor stats (including oxygen)
    hud.update({ ...withStatPts, codexTab: "craft" }, "keyboard-mouse");
    const craftCards = root.findAll((el) => el.dataset["codexItem"] !== undefined);
    expect(craftCards).toHaveLength(CRAFT_RECIPES.length);
    const waterskinCard = root.findAll((el) => el.dataset["recipeId"] === "waterskin")[0];
    expect(waterskinCard?.textContent).toContain("OWNED");

    const o2StatBtn = root.findAll((el) => el.dataset["codexStat"] === "oxygen")[0];
    expect(o2StatBtn).toBeDefined();
    o2StatBtn?.dispatch("click");
    expect(actions.onAllocateStat).toHaveBeenCalledWith("oxygen");

    craftCards[0]?.dispatch("click");
    expect(actions.onCraftRecipe).toHaveBeenCalledWith("stone-pick");

    // 4. Blueprints tab: dark-silhouette (#0D1F29) locked tiles vs unlocked full-color + LEARN BLUEPRINT bar
    hud.update({ ...withStatPts, codexTab: "blueprints", codexSelection: 5 }, "xbox");
    const blueprintCards = root.findAll((el) => el.dataset["codexItem"] !== undefined);
    expect(blueprintCards).toHaveLength(BLUEPRINT_SPECS.length);
    const lockedCard = root.findAll((el) => el.dataset["blueprintState"] === "locked")[0];
    expect(lockedCard?.findAll((el) => el.classList.contains("silhouette"))).toHaveLength(1);
    const lockedPath = lockedCard?.findAll((el) => el.tagName === "PATH")[0];
    expect(lockedPath?.getAttribute("stroke")).toBe("#4fe8ff");

    const learnSelectedBtn = root.findAll(
      (el) => el.dataset["blueprintAction"] === "learn-selected",
    )[0];
    expect(learnSelectedBtn).toBeDefined();
    learnSelectedBtn?.dispatch("click");
    expect(actions.onUnlockBlueprint).toHaveBeenCalled();

    // 5. Tribe Dinos tab (Follow/Stay/Inventory/Stances/Dino Stat Leveling)
    hud.update({ ...withStatPts, codexTab: "dinos" }, "xbox");
    root.findAll((el) => el.dataset["dinoStance"] === "passive")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["dinoOrder"] === "stay")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["dinoAction"] === "open-inventory")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["dinoStat"] === "health")[0]?.dispatch("click");
    expect(actions.onSetDinoStance).toHaveBeenCalledWith(tamedRaptor.id, "passive");
    expect(actions.onCommandDino).toHaveBeenCalledWith(tamedRaptor.id, "stay");
    expect(actions.onOpenDinoInventory).toHaveBeenCalledWith(tamedRaptor.id);
    expect(actions.onAllocateDinoStat).toHaveBeenCalledWith(tamedRaptor.id, "health");

    // Empty dinos state
    hud.update({ ...withStatPts, codexTab: "dinos", dinos: [] }, "xbox");
    expect(root.findAll((el) => el.dataset["overlay"] === "codex")[0]?.textContent).toContain(
      "No dinosaurs tamed yet",
    );

    // 6. Island & Lore tab: 2D SVG Map (Artifact Cave, Field Journals, all structures, Whistle ping, Obelisks, Death Cache) + Codex
    hud.update({ ...withStatPts, codexTab: "island" }, "keyboard-mouse");
    const mapSvg = root.findAll((el) => el.getAttribute("data-island-map") === "true")[0];
    expect(mapSvg).toBeDefined();
    expect(
      mapSvg?.findAll((el) => el.getAttribute("data-map-feature") === "coastline"),
    ).toHaveLength(1);
    expect(mapSvg?.findAll((el) => el.getAttribute("data-map-feature") === "river")).toHaveLength(
      1,
    );
    expect(
      mapSvg?.findAll((el) => el.getAttribute("data-map-marker") === "artifact-cave"),
    ).toHaveLength(1);
    expect(
      mapSvg?.findAll((el) => el.getAttribute("data-map-marker") === "field-journal"),
    ).toHaveLength(2);
    expect(
      mapSvg?.findAll((el) => el.getAttribute("data-map-marker") === "whistle-target"),
    ).toHaveLength(1);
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

    const codex = root.findAll((el) => el.dataset["codexField"] === "lore-codex")[0];
    expect(codex?.textContent).toContain("1 / 2 DISCOVERED");
    expect(codex?.textContent).toContain("Clara's Beach Journal");
    expect(codex?.textContent).toContain("Undiscovered Field Journal");

    root.findAll((el) => el.dataset["codexAction"] === "close")[0]?.dispatch("click");
    expect(actions.onCloseCodex).toHaveBeenCalledTimes(1);

    hud.dispose();
  });
});

describe("PrimalHud Pause, Death, Ascension, Zero Steady-State DOM Churn & Wired Input Hints", () => {
  it("renders Pause overlay with Audio Mute toggle, Xbox & KBM guide cards, Death beds & timer, and Ascension summary", () => {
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
    expect(
      ctrlCard?.findAll((el) => el.classList.contains("primal-keycap")).length,
    ).toBeGreaterThan(8);
    expect(ctrlCard?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)).toHaveLength(0);

    root.findAll((el) => el.dataset["pauseOption"] === "0")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["pauseOption"] === "1")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["pauseOption"] === "2")[0]?.dispatch("click");
    expect(actions.onResume).toHaveBeenCalledTimes(1);
    expect(actions.onResetRun).toHaveBeenCalledTimes(1);
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(1);

    // Death overlay: Beach -> Thatch Hut Bed -> Wood Shelter Bed
    hud.update(
      createMockSnapshot({
        mode: "dead",
        structures: [],
        deathBeacon: { x: 0, y: 2, z: -50, active: true, remainingSeconds: 540 },
      }),
      "keyboard-mouse",
      0,
    );
    const respawnBtn = root.findAll((el) => el.dataset["deathAction"] === "respawn")[0];
    expect(respawnBtn?.textContent).toContain("South Beach");
    respawnBtn?.dispatch("click");
    expect(actions.onRespawn).toHaveBeenCalledTimes(1);

    hud.update(
      createMockSnapshot({
        mode: "dead",
        structures: [createMockStructure({ id: "h1", kind: "thatch-hut" })],
      }),
      "xbox",
      0,
    );
    expect(respawnBtn?.textContent).toContain("Thatch Hut Bed");

    hud.update(
      createMockSnapshot({
        mode: "dead",
        structures: [createMockStructure({ id: "w1", kind: "wood-shelter" })],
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

  it("performs STRICTLY zero DOM mutations across consecutive steady-state hud.update() calls", () => {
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
      passiveTameable: true,
    });
    const base = createMockSnapshot();
    const richSnap: PrimalSnapshot = {
      ...base,
      weather: "rain",
      dinos: [mountDino, wildDino],
      focusedDinoId: wildDino.id,
      structures: [createMockStructure({ id: "s1", kind: "thatch-hut", x: 0, z: -40 })],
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
      deathBeacon: { x: -8, y: 1, z: -48, active: true, remainingSeconds: 300 },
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
        inWater: true,
        underwater: true,
        oxygen: 64,
        torpor: 18,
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

  it("highlights focused +STAT button across all 5 stats via setCodexStatFocus() and renders wired LB+↓ / Shift+3 camera hints", () => {
    const { root, hud } = createHarness();
    const base = createMockSnapshot({
      activeOverlay: "codex",
      codexTab: "craft",
    });
    const withPts: PrimalSnapshot = {
      ...base,
      player: { ...base.player, statPoints: 3 },
    };

    hud.update(withPts, "keyboard-mouse");
    const getStatBtn = (stat: string) => root.findAll((el) => el.dataset["codexStat"] === stat)[0];
    expect(getStatBtn("health")?.classList.contains("focused")).toBe(true);
    expect(getStatBtn("oxygen")?.classList.contains("focused")).toBe(false);

    // Index 2 is now Oxygen (health=0, stamina=1, oxygen=2, weight=3, melee=4)
    hud.setCodexStatFocus(2);
    expect(getStatBtn("health")?.classList.contains("focused")).toBe(false);
    expect(getStatBtn("oxygen")?.classList.contains("focused")).toBe(true);

    hud.setCodexStatFocus(3);
    expect(getStatBtn("weight")?.classList.contains("focused")).toBe(true);

    hud.update(withPts, "xbox");
    const xboxHint = root.findAll((el) => el.dataset["codexField"] === "stat-hint")[0];
    expect(xboxHint?.findAll((el) => el.dataset["xboxGlyph"] === "Y")).toHaveLength(1);
    expect(xboxHint?.findAll((el) => el.dataset["xboxGlyph"] === "LT")).toHaveLength(1);
    expect(xboxHint?.findAll((el) => el.dataset["xboxGlyph"] === "RT")).toHaveLength(0);

    hud.setCodexStatFocus(null);
    expect(getStatBtn("weight")?.classList.contains("focused")).toBe(false);

    // Wired LB+↓ / Shift+3 camera hints in gameplay hotbar & Pause controls
    const playSnap = createMockSnapshot({ mode: "playing" });
    hud.update(playSnap, "xbox");
    const hotbarHints = root.findAll((el) => el.classList.contains("primal-hotbar-hints"))[0];
    const xboxCamPair = hotbarHints?.findAll(
      (el) => el.classList.contains("primal-hint-pair") && el.textContent.includes("Cam"),
    )[0];
    expect(
      xboxCamPair
        ?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)
        .map((el) => el.dataset["xboxGlyph"]),
    ).toEqual(["LB", "DPAD"]);

    hud.update(playSnap, "keyboard-mouse");
    const kbmCamPair = hotbarHints?.findAll(
      (el) => el.classList.contains("primal-hint-pair") && el.textContent.includes("Cam"),
    )[0];
    expect(
      kbmCamPair
        ?.findAll((el) => el.classList.contains("primal-keycap"))
        .map((el) => el.textContent),
    ).toEqual(["Shift+3"]);

    const pauseSnap = createMockSnapshot({ mode: "paused" });
    hud.update(pauseSnap, "xbox", 0, false);
    const ctrlCard = root.findAll((el) => el.dataset["pauseControlsCard"] === "true")[0];
    const xboxCamRow = ctrlCard?.findAll(
      (el) =>
        el.classList.contains("primal-ctrl-row") && el.textContent.includes("3rd-Person View"),
    )[0];
    expect(
      xboxCamRow
        ?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)
        .map((el) => el.dataset["xboxGlyph"]),
    ).toEqual(["DPAD", "LB", "DPAD"]);
    expect(xboxCamRow?.findAll((el) => el.dataset["xboxGlyph"] === "RS")).toHaveLength(0);

    hud.update(pauseSnap, "keyboard-mouse", 0, false);
    const kbmCamRow = ctrlCard?.findAll(
      (el) =>
        el.classList.contains("primal-ctrl-row") && el.textContent.includes("3rd-Person View"),
    )[0];
    expect(
      kbmCamRow
        ?.findAll((el) => el.classList.contains("primal-keycap"))
        .map((el) => el.textContent),
    ).toEqual(["3", "Shift+3"]);
    expect(
      ctrlCard?.findAll((el) => el.classList.contains("primal-keycap")).map((el) => el.textContent),
    ).not.toContain("V");

    hud.dispose();
  });

  it("resets codex scrollTop on tab switch, pins Blueprints header above scroll grid, scrolls selection into view, syncs 6.8m station range & modular tier costs, shows Tribe Dinos LT/Y inventory hint, and holds 0.28s hitmarker / 0.9s damage numbers", () => {
    const { root, hud } = createHarness();
    const base = createMockSnapshot();

    // 1. Station proximity range sync: 6.8m for Smithy/Mortar/Forge, 9.0m for lit Campfire
    const atSevenPointFive = {
      ...base,
      structures: [
        createMockStructure({ id: "sm-far", kind: "smithy", x: 0, z: -66 + 7.5 }),
        createMockStructure({ id: "mp-far", kind: "mortar-pestle", x: 7.5, z: -66 }),
        createMockStructure({ id: "fg-far", kind: "refining-forge", x: -7.5, z: -66, lit: true }),
        createMockStructure({ id: "cf-ok", kind: "campfire", x: 0, z: -66 + 8.5, lit: true }),
      ],
    };
    expect(hasNearbyStation(atSevenPointFive, "smithy")).toBe(false);
    expect(hasNearbyStation(atSevenPointFive, "mortar-pestle")).toBe(false);
    expect(hasNearbyStation(atSevenPointFive, "refining-forge")).toBe(false);
    expect(hasNearbyStation(atSevenPointFive, "campfire")).toBe(true);

    const atSixPointFive = {
      ...base,
      structures: [
        createMockStructure({ id: "sm-ok", kind: "smithy", x: 0, z: -66 + 6.5 }),
        createMockStructure({ id: "cf-far", kind: "campfire", x: 0, z: -66 + 9.4, lit: true }),
      ],
    };
    expect(hasNearbyStation(atSixPointFive, "smithy")).toBe(true);
    expect(hasNearbyStation(atSixPointFive, "campfire")).toBe(false);

    // 2. Modular building recipes reflect active placementTier costs & update when tier changes
    const stoneCraftSnap: PrimalSnapshot = {
      ...base,
      activeOverlay: "codex",
      codexTab: "craft",
      unlockedBlueprints: [...base.unlockedBlueprints, "foundation"],
      player: { ...base.player, placementTier: "stone" },
    };
    hud.update(stoneCraftSnap, "xbox");
    const stoneFoundationCard = root.findAll((el) => el.dataset["recipeId"] === "foundation")[0];
    expect(stoneFoundationCard?.dataset["modularTier"]).toBe("stone");
    expect(stoneFoundationCard?.textContent).toContain("STONE TIER");
    expect(stoneFoundationCard?.textContent).toContain("Stone 6/12");

    hud.update(
      { ...stoneCraftSnap, player: { ...stoneCraftSnap.player, placementTier: "wood" } },
      "xbox",
    );
    const woodFoundationCard = root.findAll((el) => el.dataset["recipeId"] === "foundation")[0];
    expect(woodFoundationCard?.dataset["modularTier"]).toBe("wood");
    expect(woodFoundationCard?.textContent).toContain("WOOD TIER");
    expect(woodFoundationCard?.textContent).toContain("Wood 8/8");

    // 3. Switching to Blueprints resets codexBodyEl.scrollTop = 0, pins bar before scroll grid, and scrolls selected into view
    const codexBody = root.findAll((el) => el.dataset["codexField"] === "body")[0];
    expect(codexBody).toBeDefined();
    if (codexBody) {
      codexBody.scrollTop = 240;
    }

    hud.update({ ...stoneCraftSnap, codexTab: "blueprints", codexSelection: 0 }, "xbox");
    expect(codexBody?.scrollTop).toBe(0);

    const blueprintLayout = codexBody?.children[0];
    expect(blueprintLayout?.classList.contains("primal-blueprint-layout")).toBe(true);
    expect(blueprintLayout?.children[0]?.dataset["codexField"]).toBe("blueprint-bar");
    expect(blueprintLayout?.children[1]?.dataset["codexField"]).toBe("blueprint-scroll");

    const firstBlueprintCard = root.findAll((el) => el.dataset["blueprintId"] === "stone-pick")[0];
    expect(firstBlueprintCard?.classList.contains("selected")).toBe(true);
    expect(firstBlueprintCard?.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });

    // Moving selection scrolls the new selected card into view
    hud.update({ ...stoneCraftSnap, codexTab: "blueprints", codexSelection: 24 }, "xbox");
    const selectedLaterCard = root.findAll((el) => el.dataset["codexItem"] === "24")[0];
    expect(selectedLaterCard?.classList.contains("selected")).toBe(true);
    expect(selectedLaterCard?.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });

    // 4. TRIBE DINOS footer shows Xbox LT / Y & KBM Open Inventory hints
    const tamedDodo = createMockDino({
      id: "dodo-tame-1",
      species: "dodo",
      name: "Dodo",
      tamed: true,
      aiState: "follow",
    });
    hud.update({ ...stoneCraftSnap, codexTab: "dinos", dinos: [tamedDodo] }, "xbox");
    const xboxDinosHint = root.findAll((el) => el.dataset["codexField"] === "footer")[0];
    expect(xboxDinosHint?.textContent).toContain("Open Inventory");
    const xboxGlyphs = xboxDinosHint
      ?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)
      .map((el) => el.dataset["xboxGlyph"]);
    expect(xboxGlyphs).toContain("LT");
    expect(xboxGlyphs).toContain("Y");

    hud.update({ ...stoneCraftSnap, codexTab: "dinos", dinos: [tamedDodo] }, "keyboard-mouse");
    const kbmDinosHint = root.findAll((el) => el.dataset["codexField"] === "footer")[0];
    expect(kbmDinosHint?.textContent).toContain("Open Inventory");
    expect(
      kbmDinosHint?.findAll((el) => el.classList.contains("primal-keycap")).length,
    ).toBeGreaterThan(0);

    // 5. Hitmarker stays visible at 0.20s (expires after 0.28s) & damage number stays visible at 0.80s (expires after 0.90s)
    const playSnap = createMockSnapshot({ mode: "playing", activeOverlay: "none" });
    hud.update(playSnap, "xbox", 0, false, 0, 0.016);
    hud.triggerHitFeedback(64, false, 640, 320);

    const hitmarker = root.findAll((el) => el.dataset["hudField"] === "hitmarker")[0];
    const dmgSlot0 = root.findAll((el) => el.dataset["damageSlot"] === "0")[0];
    expect(hitmarker?.dataset["hitmarkerMode"]).toBe("damage");
    expect(hitmarker?.classList.contains("visible")).toBe(true);
    expect(dmgSlot0?.classList.contains("visible")).toBe(true);

    // After 0.20s, hitmarker is still crisp and visible (0.28s duration)
    hud.update(playSnap, "xbox", 0, false, 0, 0.1);
    hud.update(playSnap, "xbox", 0, false, 0, 0.1);
    expect(hitmarker?.classList.contains("visible")).toBe(true);
    expect(dmgSlot0?.classList.contains("visible")).toBe(true);

    // After 0.30s total, hitmarker expires while damage number remains visible until 0.90s
    hud.update(playSnap, "xbox", 0, false, 0, 0.1);
    expect(hitmarker?.classList.contains("visible")).toBe(false);
    expect(dmgSlot0?.classList.contains("visible")).toBe(true);

    for (let i = 0; i < 5; i += 1) {
      hud.update(playSnap, "xbox", 0, false, 0, 0.1);
    }
    // 0.80s elapsed -> still visible (< 0.90s)
    expect(dmgSlot0?.classList.contains("visible")).toBe(true);

    hud.update(playSnap, "xbox", 0, false, 0, 0.1);
    hud.update(playSnap, "xbox", 0, false, 0, 0.05);
    expect(dmgSlot0?.classList.contains("visible")).toBe(false);

    // Torpor hit switches hitmarker mode to torpor (violet)
    hud.triggerHitFeedback(45, true, 640, 320);
    expect(hitmarker?.dataset["hitmarkerMode"]).toBe("torpor");
    expect(hitmarker?.classList.contains("torpor")).toBe(true);

    hud.dispose();
  });
});

describe("PrimalHud Round 3 Parity: Distinct Mount Prompts, 3-Column Container Focus, Spoilage Chip, Scroll-Fold Cue & Pause Accuracy", () => {
  it("renders distinct [Y/Q] Ride Mount and [X/R] Open Inventory glyphs for mount-dino prompts (zero duplicate Y/Q)", () => {
    const { root, hud } = createHarness();
    const base = createMockSnapshot();
    const mountPromptSnap: PrimalSnapshot = {
      ...base,
      prompt: {
        kind: "mount-dino",
        title: "Tamed Triceratops (Lv 18)",
        primaryLabel: "Ride Mount",
        secondaryLabel: "Open Inventory",
        targetId: "dino-trike-1",
      },
    };

    // Xbox glyphs: Primary = Y, Secondary = X (never duplicate Y!)
    hud.update(mountPromptSnap, "xbox");
    const promptEl = root.findAll((el) => el.dataset["hudField"] === "prompt")[0];
    expect(promptEl?.classList.contains("visible")).toBe(true);
    const primEl = promptEl?.children[1];
    const secEl = promptEl?.children[2];
    expect(primEl?.textContent).toContain("Ride Mount");
    expect(secEl?.textContent).toContain("Open Inventory");
    expect(
      primEl
        ?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)
        .map((el) => el.dataset["xboxGlyph"]),
    ).toEqual(["Y"]);
    expect(
      secEl
        ?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)
        .map((el) => el.dataset["xboxGlyph"]),
    ).toEqual(["X"]);

    // KBM keycaps: Primary = Q, Secondary = R (never duplicate Q!)
    hud.update(mountPromptSnap, "keyboard-mouse");
    expect(
      primEl?.findAll((el) => el.classList.contains("primal-keycap")).map((el) => el.textContent),
    ).toEqual(["Q"]);
    expect(
      secEl?.findAll((el) => el.classList.contains("primal-keycap")).map((el) => el.textContent),
    ).toEqual(["R"]);

    // Placement prompt keeps RT/LMB primary and B/Esc secondary
    hud.update(
      {
        ...base,
        prompt: {
          kind: "placement",
          title: "Place WOOD Foundation (D-Pad ↑ / 1: Tier)",
          primaryLabel: "Place Structure",
          secondaryLabel: "Cancel Placement",
          targetId: null,
        },
      },
      "xbox",
    );
    expect(
      primEl
        ?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)
        .map((el) => el.dataset["xboxGlyph"]),
    ).toEqual(["RT"]);
    expect(
      secEl
        ?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)
        .map((el) => el.dataset["xboxGlyph"]),
    ).toEqual(["B"]);

    hud.dispose();
  });

  it("exposes deterministic getContainerCenterActions(), highlights 3-column center focus, renders per-species Dino Stat gains & Repair/Drop Heavy buttons", () => {
    const { root, actions, hud } = createHarness();
    const base = createMockSnapshot();

    // Null activeContainer -> empty actions
    expect(getContainerCenterActions(base)).toEqual([]);

    // Refining Forge center actions: toggle-power + smelt-ingot
    const forgeContainer: ActiveContainerSnapshot = {
      id: "forge-9",
      kind: "structure",
      title: "Refining Forge",
      subtitle: "Smelts Metal Ore",
      structureKind: "refining-forge",
      dinoId: null,
      lit: false,
      canToggleLit: true,
      fuelSeconds: 0,
      maxFuelSeconds: 180,
      processProgress: 0,
      weight: 4,
      maxWeight: 120,
      inventory: { wood: 4 },
    };
    const forgeSnap: PrimalSnapshot = {
      ...base,
      activeOverlay: "codex",
      codexTab: "container",
      activeContainer: forgeContainer,
      player: {
        ...base.player,
        isEncumbered: true,
        isOverweight: true,
      },
    };
    expect(getContainerCenterActions(forgeSnap)).toEqual([
      { kind: "toggle-power", containerId: "forge-9" },
      { kind: "craft-recipe", recipeId: "smelt-ingot" },
    ]);

    // Focus center column index 0 -> Ignite Fire button selected + center column has focused-col
    hud.setContainerFocus("center", 0);
    hud.update(forgeSnap, "xbox");
    const centerCol = root.findAll((el) => el.dataset["containerColumn"] === "center")[0];
    expect(centerCol?.classList.contains("focused-col")).toBe(true);
    const powerBtn = root.findAll((el) => el.dataset["containerAction"] === "toggle-power")[0];
    expect(powerBtn?.classList.contains("selected")).toBe(true);
    expect(powerBtn?.dataset["focused"]).toBe("true");
    const smeltBtn = root.findAll((el) => el.dataset["containerCraft"] === "smelt-ingot")[0];
    expect(smeltBtn?.classList.contains("selected")).toBe(false);

    // Focus center column index 1 -> Smelt Metal Ingot recipe button selected
    hud.setContainerFocus("center", 1);
    hud.update(forgeSnap, "xbox");
    const smeltBtnFocused = root.findAll((el) => el.dataset["containerCraft"] === "smelt-ingot")[0];
    expect(smeltBtnFocused?.classList.contains("selected")).toBe(true);
    expect(smeltBtnFocused?.dataset["focused"]).toBe("true");

    // X gives or takes items on the container tab, so Drop Heavy only shows there for the mouse
    expect(root.findAll((el) => el.dataset["codexAction"] === "drop-heavy")).toHaveLength(0);
    hud.update(forgeSnap, "keyboard-mouse");
    const clickDropBtn = root.findAll((el) => el.dataset["codexAction"] === "drop-heavy")[0];
    expect(keycaps(clickDropBtn)).toEqual(["Click"]);

    // Craft tab: Repair shows [RT], Drop Heavy shows [X] & danger class when overweight
    const craftSnap: PrimalSnapshot = { ...forgeSnap, codexTab: "craft" };
    hud.update(craftSnap, "xbox");
    const repairBtn = root.findAll((el) => el.dataset["codexAction"] === "repair-tool")[0];
    expect(xboxGlyphIds(repairBtn)).toEqual(["RT"]);
    const dropBtn = root.findAll((el) => el.dataset["codexAction"] === "drop-heavy")[0];
    expect(dropBtn?.classList.contains("danger")).toBe(true);
    expect(xboxGlyphIds(dropBtn)).toEqual(["X"]);
    expect(dropBtn?.dataset["dropResource"]).not.toBe("artifact");
    dropBtn?.dispatch("click");
    expect(actions.onDropResource).toHaveBeenCalledTimes(1);

    // KBM Drop Heavy hint (encumbered -> warn)
    hud.update(
      {
        ...craftSnap,
        player: { ...craftSnap.player, isEncumbered: true, isOverweight: false },
      },
      "keyboard-mouse",
    );
    const kbmDropBtn = root.findAll((el) => el.dataset["codexAction"] === "drop-heavy")[0];
    expect(kbmDropBtn?.classList.contains("warn")).toBe(true);
    expect(keycaps(kbmDropBtn)).toEqual(["R"]);

    // Tamed Trike Container -> 4 dino stat actions with exact per-species formatDinoStatGainLabel() values!
    const tamedTrike = createMockDino({
      id: "trike-lvl-1",
      species: "trike",
      name: "Triceratops",
      tamed: true,
      saddled: true,
      aiState: "follow",
      statPoints: 2,
    });
    const trikeContainer: ActiveContainerSnapshot = {
      id: tamedTrike.id,
      kind: "dino",
      title: "Triceratops Inventory",
      subtitle: "Companion pack & leveling",
      structureKind: null,
      dinoId: tamedTrike.id,
      lit: false,
      canToggleLit: false,
      fuelSeconds: 0,
      maxFuelSeconds: 0,
      processProgress: 0,
      weight: 10,
      maxWeight: 320,
      inventory: {},
    };
    const trikeSnap: PrimalSnapshot = {
      ...base,
      activeOverlay: "codex",
      codexTab: "container",
      dinos: [tamedTrike],
      activeContainer: trikeContainer,
    };
    expect(getContainerCenterActions(trikeSnap)).toEqual([
      { kind: "dino-stat", dinoId: "trike-lvl-1", stat: "health" },
      { kind: "dino-stat", dinoId: "trike-lvl-1", stat: "stamina" },
      { kind: "dino-stat", dinoId: "trike-lvl-1", stat: "weight" },
      { kind: "dino-stat", dinoId: "trike-lvl-1", stat: "melee" },
      { kind: "unclaim-dino", dinoId: "trike-lvl-1" },
    ]);

    hud.setContainerFocus("center", 2);
    hud.update(trikeSnap, "xbox");
    const hpStatBtn = root.findAll((el) => el.dataset["containerDinoStat"] === "health")[0];
    const wtStatBtn = root.findAll((el) => el.dataset["containerDinoStat"] === "weight")[0];
    const dmgStatBtn = root.findAll((el) => el.dataset["containerDinoStat"] === "melee")[0];
    expect(hpStatBtn?.textContent).toBe(`+HP (${formatDinoStatGainLabel("trike", "health")})`);
    expect(wtStatBtn?.textContent).toBe("+WT (+40)");
    expect(dmgStatBtn?.textContent).toBe("+DMG (+10%)");
    expect(wtStatBtn?.classList.contains("selected")).toBe(true);
    expect(hpStatBtn?.classList.contains("selected")).toBe(false);

    // Container footer hints show 3-column controls + LB/RB Tabs
    const footer = root.findAll((el) => el.classList.contains("primal-codex-footer"))[0];
    expect(footer?.textContent).toContain("Column");
    expect(footer?.textContent).toContain("Tabs");

    hud.dispose();
  });

  it("renders live Raw/Cooked Meat spoilage chip with urgent amber < 30s, Codex pouch countdowns, scroll-fold cue, and 7-sector Pause guides", () => {
    const { root, hud } = createHarness();
    const base = createMockSnapshot();

    expect(formatSpoilCountdown(84)).toBe("1:24");
    expect(formatSpoilCountdown(5.2)).toBe("0:06");
    expect(formatSpoilCountdown(Number.NaN)).toBe("0:00");

    // 1. Live HUD spoil chip shows Raw Meat when shorter than Cooked Meat (normal green >= 30s)
    hud.update(
      {
        ...base,
        resources: { ...base.resources, rawMeat: 3, cookedMeat: 2 },
        player: { ...base.player, rawMeatSpoilTimer: 84, cookedMeatSpoilTimer: 340 },
      },
      "xbox",
    );
    const spoilChip = root.findAll((el) => el.dataset["hudField"] === "spoil-chip")[0];
    expect(spoilChip?.style["display"]).toBe("inline-block");
    expect(spoilChip?.textContent).toBe("🥩 Raw 1:24");
    expect(spoilChip?.classList.contains("urgent")).toBe(false);

    // Urgent amber when < 30s
    hud.update(
      {
        ...base,
        resources: { ...base.resources, rawMeat: 3, cookedMeat: 2 },
        player: { ...base.player, rawMeatSpoilTimer: 18, cookedMeatSpoilTimer: 300 },
      },
      "xbox",
    );
    expect(spoilChip?.textContent).toBe("🥩 Raw 0:18");
    expect(spoilChip?.classList.contains("urgent")).toBe(true);

    // Cooked Meat shown when no Raw Meat carried
    hud.update(
      {
        ...base,
        resources: { ...base.resources, rawMeat: 0, cookedMeat: 4 },
        player: { ...base.player, rawMeatSpoilTimer: 0, cookedMeatSpoilTimer: 215 },
      },
      "xbox",
    );
    expect(spoilChip?.textContent).toBe("🍖 Cooked 3:35");
    expect(spoilChip?.classList.contains("urgent")).toBe(false);

    // Hidden when carrying neither Raw nor Cooked Meat
    hud.update(
      {
        ...base,
        resources: { ...base.resources, rawMeat: 0, cookedMeat: 0 },
        player: { ...base.player, rawMeatSpoilTimer: 0, cookedMeatSpoilTimer: 0 },
      },
      "xbox",
    );
    expect(spoilChip?.style["display"]).toBe("none");

    // 2. Codex pouch displays live spoilage countdowns & scroll-fold cue responds to overflow/scroll
    const codexBody = root.findAll((el) => el.dataset["codexField"] === "body")[0];
    const scrollCue = root.findAll((el) => el.dataset["codexField"] === "scroll-cue")[0];
    if (codexBody) {
      codexBody.scrollHeight = 900;
      codexBody.clientHeight = 360;
      codexBody.scrollTop = 0;
    }
    hud.update(
      {
        ...base,
        activeOverlay: "codex",
        codexTab: "craft",
        resources: { ...base.resources, rawMeat: 2, cookedMeat: 3 },
        player: { ...base.player, rawMeatSpoilTimer: 22, cookedMeatSpoilTimer: 185 },
      },
      "xbox",
    );
    const pouch = root.findAll((el) => el.dataset["codexField"] === "resources")[0];
    expect(pouch?.textContent).toContain("Raw Meat: 2 (0:22)");
    expect(pouch?.textContent).toContain("Cooked Meat: 3 (3:05)");
    expect(pouch?.findAll((el) => el.classList.contains("spoil-warn"))).toHaveLength(1);
    expect(scrollCue?.classList.contains("visible")).toBe(true);
    expect(scrollCue?.textContent).toContain("MORE BELOW");

    // Scrolling to bottom hides scroll-fold cue cleanly
    if (codexBody) {
      codexBody.scrollTop = 540;
      codexBody.dispatch("scroll");
    }
    expect(scrollCue?.classList.contains("visible")).toBe(false);

    // 3. Pause Guides (Xbox & KBM) strictly say "7-sector Whistle Wheel" (ZERO "6-sector") & document Crouch / Dive / Tier Cycle
    const pauseSnap = createMockSnapshot({ mode: "paused" });
    hud.update(pauseSnap, "xbox", 0, false);
    const tipsCard = root.findAll((el) => el.dataset["pauseTipsCard"] === "true")[0];
    const ctrlCard = root.findAll((el) => el.dataset["pauseControlsCard"] === "true")[0];
    expect(tipsCard?.textContent).toContain("7-sector Whistle Wheel");
    expect(tipsCard?.textContent).not.toContain("6-sector");
    expect(ctrlCard?.textContent).toContain("Crouch");
    expect(ctrlCard?.textContent).toContain("Flyer Descend");
    expect(ctrlCard?.textContent).toContain("Build Tier Cycle");

    hud.update(pauseSnap, "keyboard-mouse", 0, false);
    expect(tipsCard?.textContent).toContain("7-sector Whistle Wheel");
    expect(tipsCard?.textContent).not.toContain("6-sector");

    hud.dispose();
  });

  it("scopes flex: 1 to .primal-dino-actions .primal-mini-btn and prevents .primal-center-box recipe buttons from stretching vertically with zero backdrop-filter", () => {
    expect(HUD_STYLES).not.toContain("backdrop-filter");

    const baseMiniBtnRule = /(?:^|\n)\.primal-mini-btn\s*\{([^}]*)\}/.exec(HUD_STYLES);
    expect(baseMiniBtnRule).not.toBeNull();
    expect(baseMiniBtnRule?.[1]).not.toMatch(/\bflex\s*:\s*1\b/);

    const dinoActionsMiniBtnRule =
      /(?:^|\n)\.primal-dino-actions\s+\.primal-mini-btn\s*\{([^}]*)\}/.exec(HUD_STYLES);
    expect(dinoActionsMiniBtnRule).not.toBeNull();
    expect(dinoActionsMiniBtnRule?.[1]).toMatch(/\bflex\s*:\s*1\s*;/);

    const centerBoxMiniBtnRule =
      /(?:^|\n)\.primal-center-box\s*>\s*\.primal-mini-btn\s*\{([^}]*)\}/.exec(HUD_STYLES);
    expect(centerBoxMiniBtnRule).not.toBeNull();
    expect(centerBoxMiniBtnRule?.[1]).toMatch(/\bflex\s*:\s*0\s+0\s+auto\s*;/);
    expect(centerBoxMiniBtnRule?.[1]).toMatch(/\bwidth\s*:\s*100%\s*;/);
    expect(centerBoxMiniBtnRule?.[1]).toMatch(/\bpadding\s*:\s*7px\s+10px\s*;/);
  });

  it("renders opaque loading screen overlay with clamped progress, dynamic KBM/Xbox cancel hints, zero DOM churn, and clean teardown", () => {
    expect(HUD_STYLES).not.toContain("backdrop-filter");
    const loadingRule = /(?:^|\n)\.primal-loading-overlay\s*\{([^}]*)\}/.exec(HUD_STYLES);
    expect(loadingRule).not.toBeNull();
    expect(loadingRule?.[1]).toMatch(/\bz-index\s*:\s*40\s*;/);

    const { doc, container, root, hud } = createHarness();
    const titleSnap = createMockSnapshot({ mode: "title" });
    const playingSnap = createMockSnapshot({ mode: "playing", activeOverlay: "whistle-wheel" });

    const loadingOverlay = root.findAll((el) => el.dataset["overlay"] === "loading")[0];
    const titleOverlay = root.findAll((el) => el.dataset["overlay"] === "title")[0];
    const playingHud = root.findAll((el) => el.dataset["hud"] === "playing")[0];
    const whistleOverlay = root.findAll((el) => el.dataset["overlay"] === "whistle-wheel")[0];
    const stageEl = root.findAll((el) => el.dataset["loadingField"] === "stage")[0];
    const pctEl = root.findAll((el) => el.dataset["loadingField"] === "pct")[0];
    const barEl = root.findAll((el) => el.dataset["loadingField"] === "bar")[0];
    const detailEl = root.findAll((el) => el.dataset["loadingField"] === "detail")[0];
    const hintsEl = root.findAll((el) => el.dataset["loadingField"] === "hints")[0];

    expect(loadingOverlay).toBeDefined();
    expect(loadingOverlay?.classList.contains("visible")).toBe(false);

    // 1. Entering loading while playing/whistle hides all other layers and reveals [data-overlay="loading"]
    hud.update(playingSnap, "keyboard-mouse");
    expect(playingHud?.classList.contains("visible")).toBe(true);
    expect(whistleOverlay?.classList.contains("visible")).toBe(true);

    const midLoad: PrimalLoadingState = {
      active: true,
      progress: 0.42,
      stageLabel: "STREAMING 3D MODELS",
      detailLabel: "Loaded 14 / 35 island assets...",
    };
    hud.update(titleSnap, "keyboard-mouse", 0, false, 0, 1 / 60, midLoad);

    expect(loadingOverlay?.classList.contains("visible")).toBe(true);
    expect(titleOverlay?.classList.contains("visible")).toBe(false);
    expect(playingHud?.classList.contains("visible")).toBe(false);
    expect(whistleOverlay?.classList.contains("visible")).toBe(false);
    expect(stageEl?.textContent).toBe("STREAMING 3D MODELS");
    expect(pctEl?.textContent).toBe("42%");
    expect(barEl?.style["transform"]).toBe("scaleX(0.4200)");
    expect(detailEl?.textContent).toBe("Loaded 14 / 35 island assets...");
    expect(
      hintsEl?.findAll((el) => el.classList.contains("primal-keycap")).map((el) => el.textContent),
    ).toEqual(["Esc"]);
    expect(hintsEl?.textContent).toContain("Return to Launcher");

    // 2. Zero DOM churn on identical repeat frames
    const createsAfterFirst = doc.createElementCount;
    hud.update(titleSnap, "keyboard-mouse", 0, false, 0, 1 / 60, midLoad);
    expect(doc.createElementCount).toBe(createsAfterFirst);

    // 3. Progress clamping (negative, NaN, > 1) and live text updates
    hud.update(titleSnap, "keyboard-mouse", 0, false, 0, 1 / 60, {
      active: true,
      progress: -0.25,
      stageLabel: "INITIALIZING ISLAND",
      detailLabel: "Preparing Primal Survival...",
    });
    expect(pctEl?.textContent).toBe("0%");
    expect(barEl?.style["transform"]).toBe("scaleX(0.0000)");
    expect(stageEl?.textContent).toBe("INITIALIZING ISLAND");
    expect(detailEl?.textContent).toBe("Preparing Primal Survival...");

    hud.update(titleSnap, "keyboard-mouse", 0, false, 0, 1 / 60, {
      active: true,
      progress: Number.NaN,
      stageLabel: "INITIALIZING ISLAND",
      detailLabel: "Preparing Primal Survival...",
    });
    expect(pctEl?.textContent).toBe("0%");
    expect(barEl?.style["transform"]).toBe("scaleX(0.0000)");

    hud.update(titleSnap, "keyboard-mouse", 0, false, 0, 1 / 60, {
      active: true,
      progress: 1.45,
      stageLabel: "COMPILING SHADERS",
      detailLabel: "Warming island lighting...",
    });
    expect(pctEl?.textContent).toBe("100%");
    expect(barEl?.style["transform"]).toBe("scaleX(1.0000)");
    expect(stageEl?.textContent).toBe("COMPILING SHADERS");
    expect(detailEl?.textContent).toBe("Warming island lighting...");

    // 4. Switching to Xbox renders [B] glyph hint inside [data-loading-field="hints"] with zero churn on repeats
    hud.update(titleSnap, "xbox", 0, false, 0, 1 / 60, {
      active: true,
      progress: 0.75,
      stageLabel: "STAGING GROVES & DINOSAURS",
      detailLabel: "Instantiating island species...",
    });
    expect(pctEl?.textContent).toBe("75%");
    expect(barEl?.style["transform"]).toBe("scaleX(0.7500)");
    expect(
      hintsEl
        ?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)
        .map((el) => el.dataset["xboxGlyph"]),
    ).toEqual(["B"]);
    expect(hintsEl?.textContent).toContain("Return to Launcher");

    const createsAfterXbox = doc.createElementCount;
    hud.update(titleSnap, "xbox", 0, false, 0, 1 / 60, {
      active: true,
      progress: 0.75,
      stageLabel: "STAGING GROVES & DINOSAURS",
      detailLabel: "Instantiating island species...",
    });
    expect(doc.createElementCount).toBe(createsAfterXbox);

    // 5. Transitioning loadingState back to null hides loading overlay and restores [data-overlay="title"]
    hud.update(titleSnap, "xbox", 0, false, 0, 1 / 60, null);
    expect(loadingOverlay?.classList.contains("visible")).toBe(false);
    expect(titleOverlay?.classList.contains("visible")).toBe(true);

    // Inactive loadingState object also keeps loading overlay hidden
    hud.update(titleSnap, "keyboard-mouse", 0, false, 0, 1 / 60, {
      active: false,
      progress: 0.5,
      stageLabel: "IGNORED",
      detailLabel: "IGNORED",
    });
    expect(loadingOverlay?.classList.contains("visible")).toBe(false);
    expect(titleOverlay?.classList.contains("visible")).toBe(true);

    // 6. dispose() removes the loading overlay cleanly with root
    hud.dispose();
    expect(container.children).toHaveLength(0);
    expect(doc.head.children).toHaveLength(0);
  });

  it("matches HUD_STYLES CSS grid columns to getCodexGridColumns() and steps full & ragged grids column-preservingly", () => {
    expect(getCodexGridColumns("craft")).toBe(3);
    expect(getCodexGridColumns("blueprints")).toBe(4);
    expect(getCodexGridColumns("dinos")).toBe(2);
    expect(getCodexGridColumns("island")).toBe(1);
    expect(getCodexGridColumns("container")).toBe(1);

    const extractGridCols = (selector: string): number => {
      const rule = new RegExp(`(?:^|\\n)\\.${selector}\\s*\\{([^}]*)\\}`).exec(HUD_STYLES);
      expect(rule).not.toBeNull();
      const match = /grid-template-columns\s*:\s*repeat\((\d+)\s*,\s*1fr\)/.exec(rule?.[1] ?? "");
      expect(match).not.toBeNull();
      return Number(match?.[1]);
    };

    expect(extractGridCols("primal-recipe-grid")).toBe(getCodexGridColumns("craft"));
    expect(extractGridCols("primal-blueprint-grid")).toBe(getCodexGridColumns("blueprints"));
    expect(extractGridCols("primal-dino-list")).toBe(getCodexGridColumns("dinos"));

    // Full 4-col Blueprints grid (28 items)
    expect(stepCodexGridSelection(0, 28, 4, 1, 0)).toBe(4);
    expect(stepCodexGridSelection(1, 28, 4, 1, 0)).toBe(5);
    expect(stepCodexGridSelection(5, 28, 4, -1, 0)).toBe(1);
    expect(stepCodexGridSelection(25, 28, 4, 1, 0)).toBe(1);
    expect(stepCodexGridSelection(1, 28, 4, -1, 0)).toBe(25);
    expect(stepCodexGridSelection(0, 28, 4, 0, -1)).toBe(27);
    expect(stepCodexGridSelection(27, 28, 4, 0, 1)).toBe(0);

    // Ragged 4-col grid (26 items: last row has indices 24, 25)
    expect(stepCodexGridSelection(25, 26, 4, 1, 0)).toBe(1);
    expect(stepCodexGridSelection(24, 26, 4, 1, 0)).toBe(0);
    expect(stepCodexGridSelection(22, 26, 4, 1, 0)).toBe(2);
    expect(stepCodexGridSelection(23, 26, 4, 1, 0)).toBe(3);
    expect(stepCodexGridSelection(2, 26, 4, -1, 0)).toBe(22);
    expect(stepCodexGridSelection(3, 26, 4, -1, 0)).toBe(23);

    // Ragged 3-col Craft grid (35 recipes: last row has indices 33, 34)
    expect(stepCodexGridSelection(30, 35, 3, 1, 0)).toBe(33);
    expect(stepCodexGridSelection(33, 35, 3, 1, 0)).toBe(0);
    expect(stepCodexGridSelection(31, 35, 3, 1, 0)).toBe(34);
    expect(stepCodexGridSelection(34, 35, 3, 1, 0)).toBe(1);
    expect(stepCodexGridSelection(32, 35, 3, 1, 0)).toBe(2);
    expect(stepCodexGridSelection(2, 35, 3, -1, 0)).toBe(32);

    // Ragged 2-col Tribe Dinos grid (3 dinos: col 0 = [0, 2], col 1 = [1])
    expect(stepCodexGridSelection(0, 3, 2, 1, 0)).toBe(2);
    expect(stepCodexGridSelection(2, 3, 2, 1, 0)).toBe(0);
    expect(stepCodexGridSelection(1, 3, 2, 1, 0)).toBe(1);
    expect(stepCodexGridSelection(1, 3, 2, -1, 0)).toBe(1);

    // Degenerate / non-finite edge cases
    expect(stepCodexGridSelection(0, 0, 4, 1, 0)).toBe(0);
    expect(stepCodexGridSelection(0, 1, 4, 1, 1)).toBe(0);
    expect(stepCodexGridSelection(Number.NaN, 12, Number.NaN, 0, 0)).toBe(0);
  });

  it("renders 2-step Arm -> Confirm unclaim controls in Tribe Dinos and Dino Container tabs, dispatches onUnclaimDino, and disarms on tab switch or close", () => {
    expect(HUD_STYLES).toContain(".primal-mini-btn.danger");
    expect(HUD_STYLES).toContain(".primal-mini-btn.danger.selected");
    expect(HUD_STYLES).toContain(".primal-mini-btn.danger.armed");
    expect(HUD_STYLES).not.toContain("backdrop-filter");

    const { root, actions, hud } = createHarness();
    const tamedRaptor = createMockDino({
      id: "raptor-rel-1",
      species: "raptor",
      name: "Velociraptor",
      tamed: true,
      saddled: true,
      aiState: "follow",
      statPoints: 1,
    });
    const tamedDodo = createMockDino({
      id: "dodo-rel-2",
      species: "dodo",
      name: "Dodo",
      tamed: true,
      saddled: false,
      rideable: false,
      aiState: "stay",
    });
    const dinoContainer: ActiveContainerSnapshot = {
      id: tamedRaptor.id,
      kind: "dino",
      title: "Velociraptor Inventory",
      subtitle: "Companion saddle pack & leveling",
      structureKind: null,
      dinoId: tamedRaptor.id,
      lit: false,
      canToggleLit: false,
      fuelSeconds: 0,
      maxFuelSeconds: 0,
      processProgress: 0,
      weight: 4,
      maxWeight: 180,
      inventory: { rawMeat: 3 },
    };

    const dinosSnap = createMockSnapshot({
      activeOverlay: "codex",
      codexTab: "dinos",
      codexSelection: 0,
      dinos: [tamedRaptor, tamedDodo],
      activeContainer: dinoContainer,
    });

    // 1. Tribe Dinos tab: Xbox & KBM hints preserve LT/Y Open Inventory and append Release
    hud.update(dinosSnap, "xbox");
    const xboxHint = root.findAll((el) => el.dataset["codexField"] === "footer")[0];
    expect(xboxHint?.textContent).toContain("Open Inventory");
    expect(xboxHint?.textContent).toContain("Release");
    const xboxGlyphs = xboxHint
      ?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)
      .map((el) => el.dataset["xboxGlyph"]);
    expect(xboxGlyphs).toEqual(["DPAD", "A", "X", "LT", "Y", "RT", "LB", "RB", "B"]);

    hud.update(dinosSnap, "keyboard-mouse");
    const kbmHint = root.findAll((el) => el.dataset["codexField"] === "footer")[0];
    expect(kbmHint?.textContent).toContain("Open Inventory");
    expect(kbmHint?.textContent).toContain("Release");

    // Unarmed Release buttons on both cards
    const releaseBtns = root.findAll((el) => el.dataset["dinoAction"] === "unclaim");
    expect(releaseBtns).toHaveLength(2);
    expect(releaseBtns[0]?.textContent).toBe("Release");
    expect(releaseBtns[0]?.dataset["dinoArmed"]).toBe("false");
    expect(releaseBtns[0]?.classList.contains("danger")).toBe(true);
    expect(releaseBtns[0]?.classList.contains("armed")).toBe(false);

    // Click dispatches onSelectCodexItem + onUnclaimDino
    releaseBtns[1]?.dispatch("click");
    expect(actions.onSelectCodexItem).toHaveBeenCalledWith(1);
    expect(actions.onUnclaimDino).toHaveBeenCalledWith(tamedDodo.id);

    // Arming tamedRaptor immediately triggers re-render on identical snapshot
    expect(hud.getArmedUnclaimDinoId()).toBeNull();
    hud.setArmedUnclaimDinoId(tamedRaptor.id);
    expect(hud.getArmedUnclaimDinoId()).toBe(tamedRaptor.id);
    hud.update(dinosSnap, "keyboard-mouse");
    const armedBtns = root.findAll((el) => el.dataset["dinoAction"] === "unclaim");
    expect(armedBtns[0]?.textContent).toBe("Confirm?");
    expect(armedBtns[0]?.dataset["dinoArmed"]).toBe("true");
    expect(armedBtns[0]?.classList.contains("armed")).toBe(true);
    expect(armedBtns[1]?.textContent).toBe("Release");
    expect(armedBtns[1]?.dataset["dinoArmed"]).toBe("false");

    // 2. Switching codexTab disarms armedUnclaimDinoId automatically
    const containerSnap: PrimalSnapshot = { ...dinosSnap, codexTab: "container" };
    hud.setContainerFocus("center", 4);
    hud.update(containerSnap, "xbox");
    expect(hud.getArmedUnclaimDinoId()).toBeNull();

    const containerUnclaimBtn = root.findAll(
      (el) => el.dataset["containerAction"] === "unclaim-dino",
    )[0];
    expect(containerUnclaimBtn?.textContent).toBe("RELEASE DINO");
    expect(containerUnclaimBtn?.dataset["dinoArmed"]).toBe("false");
    expect(containerUnclaimBtn?.dataset["focused"]).toBe("true");
    expect(containerUnclaimBtn?.classList.contains("danger")).toBe(true);
    expect(containerUnclaimBtn?.classList.contains("selected")).toBe(true);
    expect(containerUnclaimBtn?.classList.contains("armed")).toBe(false);

    // Arming in Container tab immediately updates to CONFIRM RELEASE? + armed + selected
    hud.setArmedUnclaimDinoId(tamedRaptor.id);
    hud.update(containerSnap, "xbox");
    const armedContainerBtn = root.findAll(
      (el) => el.dataset["containerAction"] === "unclaim-dino",
    )[0];
    expect(armedContainerBtn?.textContent).toBe("CONFIRM RELEASE?");
    expect(armedContainerBtn?.dataset["dinoArmed"]).toBe("true");
    expect(armedContainerBtn?.dataset["focused"]).toBe("true");
    expect(armedContainerBtn?.classList.contains("armed")).toBe(true);
    expect(armedContainerBtn?.classList.contains("selected")).toBe(true);

    armedContainerBtn?.dispatch("click");
    expect(actions.onUnclaimDino).toHaveBeenCalledWith(tamedRaptor.id);

    // 3. Closing Codex clears armedUnclaimDinoId cleanly
    hud.update({ ...containerSnap, activeOverlay: "none" }, "xbox");
    expect(hud.getArmedUnclaimDinoId()).toBeNull();

    hud.dispose();
  });
});

describe("PrimalHud couch readability & truthful controls", () => {
  function promptSnapshot(
    prompt: Partial<PrimalSnapshot["prompt"]>,
    overrides: Partial<PrimalSnapshot> = {},
  ): PrimalSnapshot {
    const base = createMockSnapshot(overrides);
    return { ...base, prompt: { ...base.prompt, targetId: "s1", ...prompt } };
  }

  function forgeWithItems(): ActiveContainerSnapshot {
    return {
      id: "forge-1",
      kind: "structure",
      title: "Refining Forge",
      subtitle: "Unlit",
      structureKind: "refining-forge",
      dinoId: null,
      lit: false,
      canToggleLit: true,
      fuelSeconds: 0,
      maxFuelSeconds: 360,
      processProgress: 0,
      weight: 4,
      maxWeight: 300,
      inventory: { wood: 4 },
    };
  }

  it("keeps every HUD font at 12 px or larger", () => {
    const sizes = [...HUD_STYLES.matchAll(/font-size:\s*([\d.]+)px/g)].map((m) => Number(m[1]));
    expect(sizes.length).toBeGreaterThan(40);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
    const fontShorthand = [...HUD_STYLES.matchAll(/font:[^;]*?([\d.]+)px/g)].map((m) =>
      Number(m[1]),
    );
    expect(Math.min(12, ...fontShorthand)).toBe(12);
  });

  it("relabels the erase buttons while armed and restores them on null", () => {
    const { root, hud } = createHarness();
    hud.update(createMockSnapshot({ mode: "title", hasSavedRun: true }), "xbox", 0);
    const armed = (): FakeElement[] => root.findAll((el) => el.classList.contains("confirm-armed"));
    const labels = root.findAll((el) => el.tagName === "BUTTON").map((el) => el.textContent);
    const titleHints = root.findAll((el) => el.classList.contains("primal-title-hints"))[0];
    expect(titleHints?.textContent).toContain("Return to Launcher");

    hud.setConfirmArmed("new-run");
    expect(armed().length).toBeGreaterThan(0);
    for (const btn of armed()) expect(btn.textContent).toBe("Erase save & start new?");
    // B only disarms while the button is armed
    expect(titleHints?.textContent).not.toContain("Return to Launcher");
    expect(titleHints?.textContent).toContain("Keep Save");

    hud.setConfirmArmed("restart");
    expect(armed().map((el) => el.textContent)).toEqual(["Erase save & restart?"]);

    hud.setConfirmArmed(null);
    expect(armed()).toHaveLength(0);
    expect(root.findAll((el) => el.tagName === "BUTTON").map((el) => el.textContent)).toEqual(
      labels,
    );
    expect(titleHints?.textContent).toContain("Return to Launcher");
    hud.dispose();
  });

  it("scrolls the focused container row into view and keeps the scroll position after a transfer", () => {
    const { root, hud } = createHarness();
    const snap = createMockSnapshot({
      activeOverlay: "codex",
      codexTab: "container",
      activeContainer: forgeWithItems(),
    });
    const scroller = (): FakeElement | undefined =>
      byData(root, "containerColumn", "player")?.findAll((el) =>
        el.classList.contains("primal-transfer-list"),
      )[0];
    const focusedRow = (): FakeElement | undefined =>
      root.findAll(
        (el) => el.dataset["transferRow"] !== undefined && el.classList.contains("selected"),
      )[0];

    for (const mode of ["xbox", "keyboard-mouse"] as const) {
      hud.setContainerFocus("player", 0);
      hud.update(snap, mode);
      hud.setContainerFocus("player", 14);
      hud.update(snap, mode);
      const before = focusedRow();
      expect(before?.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });

      const list = scroller();
      if (!list) throw new Error("Expected the player transfer list");
      list.scrollTop = 110;
      const wood = mode === "xbox" ? 7 : 6;
      hud.update({ ...snap, resources: { ...snap.resources, wood } }, mode);
      expect(scroller()).not.toBe(list);
      expect(scroller()?.scrollTop).toBe(110);
      expect(focusedRow()?.dataset["transferRow"]).toBe(before?.dataset["transferRow"]);
      expect(focusedRow()?.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    }

    // Storage and centre columns follow the focus too
    hud.setContainerFocus("container", 0);
    hud.update(snap, "xbox");
    expect(focusedRow()?.dataset["transferRow"]).toBe("container:wood");
    expect(focusedRow()?.scrollIntoView).toHaveBeenCalled();
    hud.setContainerFocus("center", 1);
    hud.update(snap, "xbox");
    expect(byData(root, "containerCraft", "smelt-ingot")?.scrollIntoView).toHaveBeenCalled();

    // A mouse-wheel scroll is respected until the selection moves again
    hud.setContainerFocus("player", 1);
    hud.update(snap, "keyboard-mouse");
    byData(root, "codexField", "body")?.dispatch("wheel");
    hud.update({ ...snap, resources: { ...snap.resources, wood: 3 } }, "keyboard-mouse");
    expect(focusedRow()?.scrollIntoView).not.toHaveBeenCalled();
    hud.setContainerFocus("player", 2);
    hud.update(snap, "keyboard-mouse");
    expect(focusedRow()?.scrollIntoView).toHaveBeenCalled();
    hud.dispose();
  });

  it("states what each button does on every Codex tab", () => {
    const base = createMockSnapshot({ activeOverlay: "codex", activeContainer: forgeWithItems() });
    const tame = createMockDino({ id: "t1", tamed: true, aiState: "follow" });
    const labels = (
      snap: PrimalSnapshot,
      column: "player" | "center" | "container" = "player",
      index = 0,
      armed: string | null = null,
    ): Record<string, string> => {
      const out: Record<string, string> = {};
      for (const hint of getCodexControlHints(snap, { column, index }, armed)) {
        const token = hint.xbox.find((t) => typeof t !== "string");
        if (token && typeof token !== "string") out[token.glyph] = hint.label;
      }
      return out;
    };
    const fresh = { ...base, hotbar: base.hotbar.map((s) => ({ ...s, durability: null })) };

    expect(labels({ ...fresh, codexTab: "craft" })).toEqual({
      DPAD: "Select",
      A: "Craft",
      X: "Drop Heavy",
      LB: "Tabs",
      B: "Close",
    });
    expect(labels({ ...fresh, codexTab: "blueprints" })["A"]).toBe("Learn");
    const island = labels({ ...fresh, codexTab: "island" });
    expect(island["A"]).toBeUndefined();
    expect(island["X"]).toBe("Drop Heavy");

    const dinos: PrimalSnapshot = { ...fresh, codexTab: "dinos", dinos: [tame] };
    expect(labels(dinos)).toMatchObject({
      A: "Order Stay",
      X: "Next Stance",
      LT: "Open Inventory",
      RT: "Release Dino",
    });
    expect(labels(dinos, "player", 0, "t1")["RT"]).toBe("Confirm Release");
    expect(getCodexControlHints(dinos, { column: "player", index: 0 })).toContainEqual(
      expect.objectContaining({ label: "Release Dino", tone: "danger" }),
    );
    expect(labels({ ...dinos, dinos: [] })["RT"]).toBeUndefined();

    const box: PrimalSnapshot = { ...fresh, codexTab: "container" };
    expect(labels(box, "player")).toMatchObject({ A: "Give 1", X: "Give 5", Y: "Drop 5" });
    expect(labels(box, "container")).toMatchObject({ A: "Take 1", X: "Take 5", Y: "Light Fire" });
    expect(labels(box, "center", 0)["A"]).toBe("Light Fire");
    expect(labels(box, "center", 1)["A"]).toBe("Craft");
  });

  it("offers stat upgrades only where the buttons really spend them", () => {
    const { root, hud } = createHarness();
    const base = createMockSnapshot({ activeOverlay: "codex" });
    const snap: PrimalSnapshot = {
      ...base,
      dinos: [createMockDino({ id: "t1", tamed: true, aiState: "follow" })],
      player: { ...base.player, statPoints: 2 },
    };
    const hint = (): FakeElement | undefined => byData(root, "codexField", "stat-hint");
    const plus = (): FakeElement | undefined => byData(root, "codexStat", "health");

    hud.update({ ...snap, codexTab: "craft" }, "xbox");
    expect(xboxGlyphIds(hint())).toEqual(["Y", "LT"]);
    expect(plus()?.disabled).toBe(false);

    hud.update({ ...snap, codexTab: "dinos" }, "xbox");
    expect(xboxGlyphIds(hint())).toEqual([]);
    expect(hint()?.textContent).toBe("Spend them on the Craft tab");
    expect(plus()?.disabled).toBe(true);

    hud.update({ ...snap, codexTab: "dinos" }, "keyboard-mouse");
    expect(keycaps(hint())).toEqual(["Click"]);
    expect(plus()?.disabled).toBe(false);
    hud.dispose();
  });

  it("renders one control per prompt action and device, and falls back to the classic labels", () => {
    const { root, hud } = createHarness();
    const actions: readonly PromptAction[] = [
      "place",
      "rotate",
      "cycle-tier",
      "cancel",
      "interact",
      "mount-or-sedative",
      "demolish-hold",
    ];
    const snap = promptSnapshot({
      kind: "placement",
      title: "Place",
      hints: actions.map((action) => ({ action, label: action })),
    });
    const pairs = (): FakeElement[] =>
      root.findAll((el) => el.dataset["promptAction"] !== undefined);

    hud.update(snap, "xbox");
    expect(pairs().map((el) => el.dataset["promptAction"])).toEqual(actions);
    expect(pairs().map(xboxGlyphIds)).toEqual([
      ["RT"],
      ["RB"],
      ["DPAD"],
      ["B"],
      ["X"],
      ["Y"],
      ["Y"],
    ]);
    expect(pairs().flatMap(keycaps)).toEqual([]);

    hud.update(snap, "keyboard-mouse");
    expect(pairs().map(keycaps)).toEqual([["LMB"], ["R"], ["1"], ["B"], ["R"], ["Q"], ["Hold Q"]]);
    expect(pairs().flatMap(xboxGlyphIds)).toEqual([]);

    const fallback = (kind: PrimalSnapshot["prompt"]["kind"], secondaryLabel: string | null) =>
      resolvePromptHints({
        ...snap.prompt,
        kind,
        hints: [],
        primaryLabel: "P",
        secondaryLabel,
      }).map((h) => h.action);
    expect(fallback("placement", "Cancel")).toEqual(["place", "cancel"]);
    expect(fallback("mount-dino", "Open")).toEqual(["mount-or-sedative", "interact"]);
    expect(fallback("tame-dino", "Feed Sedative")).toEqual(["interact", "mount-or-sedative"]);
    expect(fallback("campfire", "Demolish (Refund)")).toEqual(["interact", "demolish-hold"]);
    expect(fallback("demolish-structure", null)).toEqual(["demolish-hold"]);
    hud.dispose();
  });

  it("fills the Hold demolish hint from holdProgress without rebuilding the prompt", () => {
    const { doc, root, hud } = createHarness();
    const prompt: Partial<PrimalSnapshot["prompt"]> = {
      kind: "demolish-structure",
      title: "Thatch Hut",
      primaryLabel: "Demolish",
      hints: [{ action: "demolish-hold", label: "Demolish" }],
    };
    hud.update(promptSnapshot(prompt), "xbox");
    const pair = byData(root, "promptAction", "demolish-hold");
    expect(pair?.textContent).toContain("Hold");
    const fill = byData(root, "promptField", "hold-fill");
    const created = doc.createElementCount;

    hud.update(promptSnapshot({ ...prompt, holdProgress: 0.5 }), "xbox");
    expect(fill?.style["transform"]).toBe("scaleX(0.5)");
    hud.update(promptSnapshot({ ...prompt, holdProgress: 1 }), "xbox");
    expect(fill?.style["transform"]).toBe("scaleX(1)");
    hud.update(promptSnapshot(prompt), "xbox");
    expect(fill?.style["transform"]).toBe("scaleX(0)");
    expect(byData(root, "promptField", "hold-fill")).toBe(fill);
    expect(doc.createElementCount).toBe(created);
    hud.dispose();
  });

  it("matches the hint strip to walking, swimming, riding, flying and placing", () => {
    const { root, hud } = createHarness();
    const base = createMockSnapshot();
    const ride = (
      dino: Partial<DinoSnapshot>,
      player: Partial<PrimalSnapshot["player"]> = {},
    ): PrimalSnapshot => ({
      ...base,
      dinos: [createMockDino({ id: "m1", tamed: true, aiState: "mounted", ...dino })],
      player: { ...base.player, mountedDinoId: "m1", ...player },
    });
    const onFoot = (player: Partial<PrimalSnapshot["player"]>): PrimalSnapshot => ({
      ...base,
      player: { ...base.player, ...player },
    });
    const cases: readonly (readonly [string, PrimalSnapshot, readonly string[], string])[] = [
      ["foot", base, ["RB", "B", "DPAD", "LB", "DPAD", "MENU"], "Slot"],
      [
        "swimming",
        onFoot({ inWater: true, underwater: true }),
        ["A", "B", "RB", "DPAD", "DPAD", "MENU"],
        "Dive",
      ],
      ["mounted", ride({}), ["RT", "A", "Y", "B", "DPAD", "MENU"], "Dismount"],
      [
        "mounted-deep",
        ride({}, { inWater: true, underwater: true }),
        ["RT", "A", "Y", "DPAD", "DPAD", "MENU"],
        "Dismount",
      ],
      [
        "perched",
        ride({ species: "pteranodon" }),
        ["RT", "A", "Y", "B", "DPAD", "MENU"],
        "Take Off",
      ],
      [
        "flying",
        ride({ species: "pteranodon", flying: true }),
        ["A", "B", "RT", "Y", "DPAD", "MENU"],
        "Descend",
      ],
      ["placing", onFoot({ placementKind: "campfire" }), ["RT", "RB", "B"], "Cancel Build"],
      [
        "placing-modular",
        onFoot({ placementKind: "foundation" }),
        ["RT", "RB", "DPAD", "B"],
        "Material",
      ],
    ];
    for (const [state, snap, glyphs, label] of cases) {
      hud.update(snap, "xbox");
      const strip = byData(root, "hintState", state);
      expect(strip, state).toBeDefined();
      expect(xboxGlyphIds(strip), state).toEqual(glyphs);
      expect(strip?.textContent, state).toContain(label);
      expect(keycaps(strip), state).toEqual([]);
      hud.update(snap, "keyboard-mouse");
      expect(xboxGlyphIds(byData(root, "hintState", state)), state).toEqual([]);
      expect(keycaps(byData(root, "hintState", state)).length, state).toBeGreaterThan(0);
    }
    hud.dispose();
  });

  it("marks compass targets beyond the edge with an arrow and a faded class", () => {
    const { root, hud } = createHarness();
    const base = createMockSnapshot();
    const face = (yaw: number): FakeElement[] => {
      hud.update({ ...base, player: { ...base.player, yaw } }, "xbox");
      return root.findAll((el) => el.dataset["compassSide"] !== undefined);
    };
    const seen = new Set<string>();
    for (let i = 0; i < 8; i += 1) {
      for (const marker of face((i * Math.PI) / 4)) {
        const side = marker.dataset["compassSide"] ?? "";
        seen.add(side);
        expect(marker.classList.contains("off-edge")).toBe(side !== "on");
        expect(marker.textContent.startsWith("◀")).toBe(side === "left");
        expect(marker.textContent.endsWith("▶")).toBe(side === "right");
      }
    }
    expect([...seen].sort()).toEqual(["left", "on", "right"]);
    hud.dispose();
  });

  it("hides the journal banner and prompt beneath the wheel, and counts the XP boost down", () => {
    const { root, hud } = createHarness();
    const base = createMockSnapshot();
    const withBoost = (xpBoostTimer: number): PrimalSnapshot => ({
      ...base,
      activeJournalBanner: {
        id: "note-clara-beach",
        title: "Clara's Beach Journal",
        author: "Dr. Clara Vance",
        excerpt: "I woke beneath a glowing wrist codex.",
        remaining: 6,
      },
      player: { ...base.player, xpBoostTimer },
    });
    const boost = (): string | undefined => byData(root, "hudField", "journal-boost")?.textContent;
    hud.update(withBoost(180), "xbox");
    expect(boost()).toBe("2× XP BOOST · 3:00");
    hud.update(withBoost(64.2), "xbox");
    expect(boost()).toBe("2× XP BOOST · 1:05");
    hud.update(withBoost(0), "xbox");
    expect(boost()).toBe("XP BOOST OVER");

    const playing = root.findAll((el) => el.classList.contains("primal-playing-hud"))[0];
    expect(playing?.classList.contains("wheel-open")).toBe(false);
    hud.update({ ...withBoost(60), activeOverlay: "whistle-wheel" }, "xbox");
    expect(playing?.classList.contains("wheel-open")).toBe(true);
    for (const cls of ["primal-journal-banner", "primal-prompt-pill"]) {
      expect(HUD_STYLES).toMatch(new RegExp(`\\.wheel-open \\.${cls}`));
    }
    hud.update(withBoost(60), "xbox");
    expect(playing?.classList.contains("wheel-open")).toBe(false);
    hud.dispose();
  });

  it("lists hold-to-demolish in the pause guide for both devices", () => {
    const { root, hud } = createHarness();
    const snap = createMockSnapshot({ mode: "paused" });
    const row = (): FakeElement | undefined =>
      root.findAll(
        (el) =>
          el.classList.contains("primal-ctrl-row") && el.textContent.includes("Demolish Structure"),
      )[0];
    hud.update(snap, "xbox");
    expect(row()?.textContent).toContain("Hold");
    expect(xboxGlyphIds(row())).toEqual(["Y"]);
    hud.update(snap, "keyboard-mouse");
    expect(keycaps(row())).toEqual(["Hold Q"]);
    hud.dispose();
  });
});
