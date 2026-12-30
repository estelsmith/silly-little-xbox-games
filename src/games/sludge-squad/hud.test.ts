import { describe, expect, it, vi } from "vitest";
import { CLASS_ORDER, OPERATION_ORDER, WEAPON_ORDER, ALL_WEAPON_IDS } from "./constants.ts";
import { formatBearingLabel, formatMissionTime, SludgeSquadHud } from "./hud.ts";
import type { PersistentProgress, ToxicHudActions, ToxicHudSnapshot } from "./types.ts";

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

  toggle(cls: string, force?: boolean): boolean {
    const next = force ?? !this.set.has(cls);
    if (next) this.set.add(cls);
    else this.set.delete(cls);
    return next;
  }
}

interface FakeEventInit {
  readonly button?: number;
  readonly detail?: number;
}

type FakeEventListener = (e: {
  readonly button?: number;
  readonly detail?: number;
  stopPropagation: () => void;
}) => void;

class FakeElement {
  readonly tagName: string;
  readonly ownerDocument: FakeDocument;
  readonly classList = new FakeClassList();
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  readonly children: FakeElement[] = [];
  private readonly listeners = new Map<string, FakeEventListener[]>();
  private _textContent = "";
  parentNode: FakeElement | null = null;
  type = "";
  tabIndex = 0;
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

  getContext(): null {
    return null;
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

  addEventListener(event: string, fn: FakeEventListener): void {
    const list = this.listeners.get(event) ?? [];
    list.push(fn);
    this.listeners.set(event, list);
  }

  removeEventListener(event: string, fn: FakeEventListener): void {
    const list = this.listeners.get(event);
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx >= 0) {
      list.splice(idx, 1);
    }
  }

  dispatch(event: string, init: FakeEventInit = {}): void {
    for (const fn of [...(this.listeners.get(event) ?? [])]) {
      fn({ ...init, stopPropagation: () => {} });
    }
  }

  clickPrimary(): void {
    this.dispatch("pointerdown", { button: 0 });
    this.dispatch("pointerup", { button: 0 });
    this.dispatch("click", { button: 0, detail: 1 });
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
  readonly [K in keyof ToxicHudActions]: ReturnType<typeof vi.fn>;
};

const DEFAULT_PROGRESS: PersistentProgress = {
  bestScore: 3450,
  bestRank: "A",
  totalKills: 128,
  missionsCompleted: 3,
  selectedClass: "strike",
  selectedOperation: "sludge-valley",
  audioMuted: false,
  lookSensitivity: "medium",
  invertY: false,
};

function createMockActions(): MockHudActions {
  return {
    onSelectClass: vi.fn(),
    onSelectOperation: vi.fn(),
    onDeployMission: vi.fn(),
    onCloseHubModal: vi.fn(),
    onResume: vi.fn(),
    onRestart: vi.fn(),
    onReturnToHub: vi.fn(),
    onReturnToLauncher: vi.fn(),
    onToggleAudioMute: vi.fn(),
    onCycleLookSensitivity: vi.fn(),
    onToggleInvertY: vi.fn(),
    onSelectBarracksTab: vi.fn(),
    onSelectVehicle: vi.fn(),
    onSelectJukeboxTrack: vi.fn(),
    onSelectSkillMorph: vi.fn(),
    onSelectLoadout: vi.fn(),
    onUpgradeWeapon: vi.fn(),
    onAdjustVolume: vi.fn(),
    onToggleSubtitles: vi.fn(),
    onSelectPersonalization: vi.fn(),
  };
}

function createSnapshot(overrides: Partial<ToxicHudSnapshot> = {}): ToxicHudSnapshot {
  return {
    mode: "hub",
    isPaused: false,
    inputMode: "keyboard-mouse",
    classId: "strike",
    stage: "nests",
    objectiveTitle: "PURGE SLUDGE NESTS (0/3)",
    objectiveDetail: "Destroy all 3 glowing Sludge Nests in the valley.",
    objectiveDistanceM: 42,
    objectiveBearingDeg: 0,
    nestsDestroyed: 0,
    nestsTotal: 3,
    blastGateOpen: false,
    blastGatePullRatio: 0,
    bossVisible: false,
    bossHp: 1800,
    bossMaxHp: 1800,
    extractionRemainingSec: 35,
    extractionTotalSec: 35,
    extractionInside: false,
    hp: 100,
    maxHp: 100,
    sludgeContamination: 0,
    inVehicle: false,
    activeWeapon: "assault-rifle",
    mag: 30,
    magSize: 30,
    reserve: 180,
    reloadingRatio: 0,
    grenades: 3,
    skillCooldownSec: 0,
    skillDurationSec: 0,
    skillActiveSec: 0,
    vehicleArmor: 140,
    vehicleMaxArmor: 140,
    vehicleFuel: 100,
    vehicleMaxFuel: 100,
    vehicleSpeedKph: 0,
    vehicleInMud: false,
    vehicleWinchActive: false,
    vehicleWinchAvailable: false,
    vehicleEmpCooldownSec: 0,
    vehicleDisabledSec: 0,
    adsBlend: 0,
    hitMarkerSec: 0,
    hitMarkerCrit: false,
    damageFlashSec: 0,
    screenBloodIntensity: 0,
    screenBloodSeed: 0,
    prompt: null,
    radio: null,
    stats: {
      kills: 0,
      crits: 0,
      roadkills: 0,
      meleeKills: 0,
      damageTaken: 0,
      elapsedSec: 0,
    },
    score: 0,
    rank: "C",
    progress: DEFAULT_PROGRESS,
    activeHordeCount: 0,
    focusIndex: 0,
    hubModal: "none",
    operationId: "sludge-valley",
    spareParts: 1,
    rangeHits: 0,
    rangeHeadshots: 0,
    bossTelegraph: "none",
    barracksFocusSection: "operation",
    loading: null,
    ...overrides,
  };
}

function createHarness(): {
  doc: FakeDocument;
  container: FakeElement;
  root: FakeElement;
  actions: MockHudActions;
  hud: SludgeSquadHud;
} {
  const doc = new FakeDocument();
  const container = doc.createElement("div");
  doc.body.appendChild(container);
  const actions = createMockActions();
  const hud = new SludgeSquadHud(container as unknown as HTMLElement, actions);
  const root = container.children[0];
  if (!root) {
    throw new Error("Expected HUD root element to be mounted");
  }
  return { doc, container, root, actions, hud };
}

describe("SludgeSquadHud helpers", () => {
  it("formats mission elapsed time as MM:SS safely", () => {
    expect(formatMissionTime(0)).toBe("00:00");
    expect(formatMissionTime(65.9)).toBe("01:05");
    expect(formatMissionTime(-12)).toBe("00:00");
    expect(formatMissionTime(Number.NaN)).toBe("00:00");
  });

  it("classifies objective bearing directions cleanly", () => {
    expect(formatBearingLabel(0)).toBe("AHEAD");
    expect(formatBearingLabel(-18)).toBe("AHEAD");
    expect(formatBearingLabel(75)).toBe("RIGHT");
    expect(formatBearingLabel(-80)).toBe("LEFT");
    expect(formatBearingLabel(172)).toBe("BEHIND");
    expect(formatBearingLabel(-168)).toBe("BEHIND");
    expect(formatBearingLabel(Number.NaN)).toBe("AHEAD");
  });
});

describe("SludgeSquadHud headless, pointer guards & lifecycle safety", () => {
  it("handles bare and stub fake containers cleanly without throwing", () => {
    const actions = createMockActions();
    const snap = createSnapshot();

    const noDocContainer = {} as unknown as HTMLElement;
    const hudA = new SludgeSquadHud(noDocContainer, actions);
    expect(() => {
      hudA.resize(1280, 720);
      hudA.update(snap);
      hudA.dispose();
    }).not.toThrow();

    const stubDocContainer = {
      ownerDocument: {
        createElement: () => ({
          dataset: {},
          style: {},
        }),
      },
      appendChild: () => ({}),
    } as unknown as HTMLElement;
    const hudB = new SludgeSquadHud(stubDocContainer, actions);
    expect(() => {
      hudB.resize(1920, 1080);
      hudB.update({ ...snap, inputMode: "xbox" });
      hudB.dispose();
    }).not.toThrow();
  });

  it("never injects backdrop-filter CSS, scales cleanly, enforces matched pointer guards & cleans up on dispose()", () => {
    const { doc, container, root, actions, hud } = createHarness();
    const styleEl = doc.head.children[0];
    expect(styleEl).toBeDefined();
    expect(styleEl?.textContent).not.toContain("backdrop-filter");
    expect(styleEl?.textContent).not.toContain("border-radius: 10px");
    expect(styleEl?.textContent).not.toContain("border-radius: 999px");
    expect(styleEl?.textContent).toContain("--tc-crimson-accent: #dc2626");
    expect(styleEl?.textContent).toContain("--tc-hp-mint: #2ce66d");
    expect(styleEl?.textContent).toContain("--tc-obj-gold: #e8c938");
    expect(styleEl?.textContent).toContain("outline: 2px solid #ffffff");

    // Static title overlay is completely removed in favor of playable Outpost Hub
    expect(root.findAll((el) => el.dataset["overlay"] === "title")).toHaveLength(0);

    hud.resize(1920, 1080);
    expect(root.style["transform"]).toContain("scale(1.5)");

    hud.resize(100, 100);
    expect(root.style["transform"]).toContain("scale(0.25)");

    hud.resize(Number.NaN, Number.NaN);
    expect(root.style["transform"]).toContain("scale(1)");
    expect(root.style["transform"]).not.toContain("NaN");

    hud.resize(Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY);
    expect(root.style["transform"]).toContain("scale(1)");

    const deployBtn = root.findAll((el) => el.dataset["action"] === "deploy-mission")[0];
    expect(deployBtn).toBeDefined();

    // Stray pointerup without pointerdown must NOT fire (prevents cross-scene click bleed)
    deployBtn?.dispatch("pointerup", { button: 0 });
    expect(actions.onDeployMission).not.toHaveBeenCalled();

    // Stray mouse click (detail: 1) without pointerdown must NOT fire
    deployBtn?.dispatch("click", { button: 0, detail: 1 });
    expect(actions.onDeployMission).not.toHaveBeenCalled();

    // Right-click (button: 2) must be ignored
    deployBtn?.dispatch("pointerdown", { button: 2 });
    deployBtn?.dispatch("pointerup", { button: 2 });
    deployBtn?.dispatch("click", { button: 2, detail: 1 });
    expect(actions.onDeployMission).not.toHaveBeenCalled();

    // Drag-off cancel (pointerdown -> pointerleave -> pointerup) must NOT fire
    deployBtn?.dispatch("pointerdown", { button: 0 });
    deployBtn?.dispatch("pointerleave");
    deployBtn?.dispatch("pointerup", { button: 0 });
    expect(actions.onDeployMission).not.toHaveBeenCalled();

    // Matched pointerdown -> pointerup (+ browser synthetic click) fires exactly ONCE
    deployBtn?.clickPrimary();
    expect(actions.onDeployMission).toHaveBeenCalledTimes(1);

    // Keyboard activation (click with detail: 0) fires once
    deployBtn?.dispatch("click", { button: 0, detail: 0 });
    expect(actions.onDeployMission).toHaveBeenCalledTimes(2);

    hud.dispose();
    hud.dispose();
    expect(container.children).toHaveLength(0);
    expect(doc.head.children).toHaveLength(0);

    // Clicking detached button after dispose must not invoke callbacks
    deployBtn?.clickPrimary();
    expect(actions.onDeployMission).toHaveBeenCalledTimes(2);

    // Post-dispose resize/update safely no-op
    expect(() => {
      hud.resize(1280, 720);
      hud.update(createSnapshot({ inputMode: "xbox" }));
    }).not.toThrow();
  });
});

describe("SludgeSquadHud Playable Outpost Hub, Barracks Terminal & Class Locker", () => {
  it("renders playable Outpost Hub HUD with live vitals/weapons, hub banner, range counter & hub prompts", () => {
    const { root, hud } = createHarness();
    const hubSnap = createSnapshot({
      mode: "hub",
      hubModal: "none",
      operationId: "red-tide",
      classId: "operator",
      activeWeapon: "assault-rifle",
      mag: 24,
      magSize: 30,
      reserve: 150,
      grenades: 3,
      rangeHits: 0,
      rangeHeadshots: 0,
      prompt: { kind: "hub-barracks", label: "OPEN BARRACKS MISSION TERMINAL" },
    });

    hud.update(hubSnap);

    const playingRoot = root.findAll((el) => el.dataset["hudRoot"] === "playing")[0];
    const hubBanner = root.findAll((el) => el.dataset["hudField"] === "hub-banner")[0];
    const hubOpChip = root.findAll((el) => el.dataset["hudField"] === "hub-op-chip")[0];
    const rangeBadge = root.findAll((el) => el.dataset["hudField"] === "range-badge")[0];
    const scoreStrip = root.findAll((el) => el.dataset["hudField"] === "score-strip")[0];
    const spareParts = root.findAll((el) => el.dataset["hudField"] === "spare-parts")[0];
    const objectiveCard = root.findAll((el) => el.dataset["hudField"] === "objective")[0];
    const crosshair = root.findAll((el) => el.dataset["hudField"] === "crosshair")[0];
    const vitalsCard = root.findAll((el) => el.dataset["hudField"] === "vitals")[0];
    const weaponsCard = root.findAll((el) => el.dataset["hudField"] === "weapons")[0];
    const promptPill = root.findAll((el) => el.dataset["hudField"] === "prompt")[0];
    const barracksOverlay = root.findAll((el) => el.dataset["overlay"] === "barracks")[0];
    const lockerOverlay = root.findAll((el) => el.dataset["overlay"] === "locker")[0];

    expect(playingRoot?.classList.contains("visible")).toBe(true);
    expect(playingRoot?.classList.contains("hub-mode")).toBe(true);
    expect(hubBanner?.classList.contains("visible")).toBe(true);
    expect(hubBanner?.textContent).toContain("OUTPOST HUB • LEON'S RIDGE");
    expect(hubBanner?.textContent).toContain("VISIT BARRACKS TERMINAL TO DEPLOY");
    expect(hubBanner?.textContent).toContain("TEST WEAPONS AT FIRING RANGE / CLASS LOCKER");
    expect(hubBanner?.findAll((el) => el.tagName === "SVG").length).toBeGreaterThanOrEqual(2);
    expect(hubOpChip?.textContent).toBe("OP 02: CHURCH OF THE DAMNED");
    expect(rangeBadge?.classList.contains("visible")).toBe(false);

    // Hairline compass is active even in Outpost Hub mode
    const compassStrip = root.findAll((el) => el.dataset["hudField"] === "compass")[0];
    expect(compassStrip).toBeDefined();
    expect(compassStrip?.textContent).toContain("42m AHEAD");

    // Mission-only chrome stays hidden in Hub mode; live gunplay HUD & prompt remain visible
    expect(scoreStrip?.classList.contains("hidden")).toBe(true);
    expect(spareParts?.classList.contains("hidden")).toBe(true);
    expect(objectiveCard?.classList.contains("hidden")).toBe(true);
    expect(crosshair?.style["display"]).toBe("block");
    expect(vitalsCard?.textContent).toContain("Ruby • Operator");
    expect(weaponsCard?.textContent).toContain("M4-Tactical AR");
    expect(weaponsCard?.findAll((el) => el.tagName === "SVG").length).toBeGreaterThanOrEqual(5);
    expect(promptPill?.classList.contains("visible")).toBe(true);
    expect(promptPill?.classList.contains("hub")).toBe(true);
    expect(promptPill?.textContent).toContain("OPEN BARRACKS MISSION TERMINAL");
    expect(barracksOverlay?.classList.contains("visible")).toBe(false);
    expect(lockerOverlay?.classList.contains("visible")).toBe(false);

    // Hitting Firing Range targets shows compact HITS / HEADSHOTS counter with zero churn on repeat
    hud.update({
      ...hubSnap,
      rangeHits: 7,
      rangeHeadshots: 4,
      hitMarkerSec: 0.1,
      hitMarkerCrit: true,
      inputMode: "xbox",
      prompt: { kind: "hub-ammo", label: "REFILL AMMO & GRENADES" },
    });
    expect(rangeBadge?.classList.contains("visible")).toBe(true);
    const rangeStats = root.findAll((el) => el.dataset["hudField"] === "range-stats")[0];
    expect(rangeStats?.textContent).toBe("HITS: 7 • HEADSHOTS: 4");
    expect(promptPill?.findAll((el) => el.dataset["xboxGlyph"] === "X")).toHaveLength(1);
    expect(promptPill?.textContent).toContain("REFILL AMMO & GRENADES");

    if (rangeStats) rangeStats.textContent = "SENTINEL";
    hud.update({ ...hubSnap, rangeHits: 7, rangeHeadshots: 4, inputMode: "xbox" });
    expect(rangeStats?.textContent).toBe("SENTINEL");

    hud.dispose();
  });

  it("renders Barracks Mission Terminal overlay, dispatches Operation/Class/Deploy/Close actions & tracks 3-row focus", () => {
    const { root, actions, hud } = createHarness();
    const barracksSnap = createSnapshot({
      mode: "hub",
      hubModal: "barracks",
      operationId: "sludge-valley",
      classId: "strike",
      barracksFocusSection: "operation",
      focusIndex: 1,
      inputMode: "keyboard-mouse",
      damageFlashSec: 0.3,
      screenBloodIntensity: 0.7,
      screenBloodSeed: 2,
    });

    hud.update(barracksSnap);

    const barracksOverlay = root.findAll((el) => el.dataset["overlay"] === "barracks")[0];
    const playingRoot = root.findAll((el) => el.dataset["hudRoot"] === "playing")[0];
    const crosshair = root.findAll((el) => el.dataset["hudField"] === "crosshair")[0];
    const bloodEl = root.findAll((el) => el.dataset["hudField"] === "blood-spatter")[0];
    expect(barracksOverlay?.classList.contains("visible")).toBe(true);
    expect(playingRoot?.classList.contains("visible")).toBe(false);
    expect(crosshair?.style["display"]).toBe("none");
    expect(bloodEl?.style["opacity"]).toBe("0");

    expect(barracksOverlay?.textContent).toContain("BARRACKS // OPS MISSION TERMINAL");
    const bestBadge = root.findAll((el) => el.dataset["barracksField"] === "best-badge")[0];
    expect(bestBadge?.textContent).toContain("3450 PTS • RANK A");

    // Row 1: 3 Operation Cards
    const opCards = barracksOverlay?.findAll((el) => el.dataset["opId"] !== undefined) ?? [];
    expect(opCards).toHaveLength(OPERATION_ORDER.length);
    expect(opCards[0]?.textContent).toContain("OP 01: SLUDGE VALLEY");
    expect(opCards[0]?.textContent).toContain("1.0× SCORE");
    expect(opCards[1]?.textContent).toContain("OP 02: CHURCH OF THE DAMNED");
    expect(opCards[1]?.textContent).toContain("1.5× SCORE");
    expect(opCards[2]?.textContent).toContain("OP 03: NEON MOTEL CATACLYSM");
    expect(opCards[2]?.textContent).toContain("1.25× SCORE");

    // Focus ring on Operation card 1 ("red-tide") while "sludge-valley" is selected
    const opSection = barracksOverlay?.findAll(
      (el) => el.dataset["barracksSection"] === "operation",
    )[0];
    const classSection = barracksOverlay?.findAll(
      (el) => el.dataset["barracksSection"] === "class",
    )[0];
    const playTab = barracksOverlay?.findAll((el) => el.dataset["barracksTab"] === "play")[0];
    const classTab = barracksOverlay?.findAll((el) => el.dataset["barracksTab"] === "class")[0];
    const loadoutTab = barracksOverlay?.findAll((el) => el.dataset["barracksTab"] === "loadout")[0];
    const armoryTab = barracksOverlay?.findAll((el) => el.dataset["barracksTab"] === "armory")[0];
    expect(playTab?.classList.contains("active")).toBe(true);
    expect(classTab?.classList.contains("active")).toBe(false);
    expect(loadoutTab?.classList.contains("active")).toBe(false);
    expect(armoryTab?.classList.contains("active")).toBe(false);
    expect(opSection?.classList.contains("focused")).toBe(true);
    expect(classSection?.classList.contains("focused")).toBe(false);
    expect(opCards[0]?.classList.contains("selected")).toBe(true);
    expect(opCards[1]?.classList.contains("tc-focus-ring")).toBe(true);
    expect(opCards[0]?.classList.contains("tc-focus-ring")).toBe(false);

    for (const opId of OPERATION_ORDER) {
      const card = opCards.find((el) => el.dataset["opId"] === opId);
      card?.clickPrimary();
      expect(actions.onSelectOperation).toHaveBeenCalledWith(opId);
    }

    // Row 2: 4 Commando Class Cards
    const classCards = barracksOverlay?.findAll((el) => el.dataset["classId"] !== undefined) ?? [];
    expect(classCards).toHaveLength(CLASS_ORDER.length);
    for (const classId of CLASS_ORDER) {
      const card = classCards.find((el) => el.dataset["classId"] === classId);
      card?.clickPrimary();
      expect(actions.onSelectClass).toHaveBeenCalledWith(classId);
    }

    // Row 3: Deploy button & Close button
    const deployBtn = barracksOverlay?.findAll(
      (el) => el.dataset["action"] === "deploy-mission",
    )[0];
    expect(deployBtn?.textContent).toBe("DEPLOY ON OPERATION");
    deployBtn?.clickPrimary();
    expect(actions.onDeployMission).toHaveBeenCalledTimes(1);

    const closeBtn = barracksOverlay?.findAll((el) => el.dataset["action"] === "close-barracks")[0];
    closeBtn?.clickPrimary();
    expect(actions.onCloseHubModal).toHaveBeenCalledTimes(1);

    // KBM hints preserved across focus changes when inputMode is unchanged
    const hintsEl = root.findAll((el) => el.dataset["barracksField"] === "hints")[0];
    expect(hintsEl?.findAll((el) => el.dataset["keycap"] === "true").length).toBeGreaterThan(0);
    expect(hintsEl?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)).toHaveLength(0);
    const firstHintChild = hintsEl?.children[0];

    // Move focus to Class row (index 2 = medic)
    hud.update({
      ...barracksSnap,
      barracksFocusSection: "class",
      classId: "medic",
      focusIndex: 2,
    });
    expect(playTab?.classList.contains("active")).toBe(true);
    expect(opSection?.classList.contains("focused")).toBe(false);
    expect(classSection?.classList.contains("focused")).toBe(true);
    expect(classCards[2]?.classList.contains("selected")).toBe(true);
    expect(classCards[2]?.classList.contains("tc-focus-ring")).toBe(true);
    expect(deployBtn?.classList.contains("tc-focus-ring")).toBe(false);
    expect(hintsEl?.children[0]).toBe(firstHintChild);

    // Move focus to Deploy CTA in Xbox mode
    hud.update({
      ...barracksSnap,
      barracksFocusSection: "deploy",
      focusIndex: 0,
      inputMode: "xbox",
    });
    expect(playTab?.classList.contains("active")).toBe(true);
    expect(classSection?.classList.contains("focused")).toBe(false);
    expect(deployBtn?.classList.contains("selected")).toBe(true);
    expect(deployBtn?.classList.contains("tc-focus-ring")).toBe(true);
    expect(hintsEl?.findAll((el) => el.dataset["xboxGlyph"] !== undefined).length).toBeGreaterThan(
      2,
    );
    expect(hintsEl?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(0);

    hud.dispose();
  });

  it("renders Armory Class Locker overlay for instant Hub class swapping", () => {
    const { root, actions, hud } = createHarness();
    const lockerSnap = createSnapshot({
      mode: "hub",
      hubModal: "locker",
      classId: "defender",
      focusIndex: 3,
      inputMode: "keyboard-mouse",
    });

    hud.update(lockerSnap);

    const lockerOverlay = root.findAll((el) => el.dataset["overlay"] === "locker")[0];
    const playingRoot = root.findAll((el) => el.dataset["hudRoot"] === "playing")[0];
    const crosshair = root.findAll((el) => el.dataset["hudField"] === "crosshair")[0];

    expect(lockerOverlay?.classList.contains("visible")).toBe(true);
    expect(playingRoot?.classList.contains("visible")).toBe(false);
    expect(crosshair?.style["display"]).toBe("none");
    expect(lockerOverlay?.textContent).toContain("ARMORY // CLASS LOCKER");

    const classCards = lockerOverlay?.findAll((el) => el.dataset["classId"] !== undefined) ?? [];
    expect(classCards).toHaveLength(CLASS_ORDER.length);
    const defenderCard = classCards.find((el) => el.dataset["classId"] === "defender");
    expect(defenderCard?.classList.contains("selected")).toBe(true);
    expect(defenderCard?.classList.contains("tc-focus-ring")).toBe(true);

    for (const classId of CLASS_ORDER) {
      const card = classCards.find((el) => el.dataset["classId"] === classId);
      card?.clickPrimary();
      expect(actions.onSelectClass).toHaveBeenCalledWith(classId);
    }

    const closeBtn = lockerOverlay?.findAll((el) => el.dataset["action"] === "close-locker")[0];
    closeBtn?.clickPrimary();
    expect(actions.onCloseHubModal).toHaveBeenCalledTimes(1);

    const hintsEl = root.findAll((el) => el.dataset["lockerField"] === "hints")[0];
    expect(hintsEl?.findAll((el) => el.dataset["keycap"] === "true").length).toBeGreaterThan(0);

    hud.update({ ...lockerSnap, classId: "medic", focusIndex: 2, inputMode: "xbox" });
    expect(hintsEl?.findAll((el) => el.dataset["xboxGlyph"] !== undefined).length).toBeGreaterThan(
      2,
    );
    expect(hintsEl?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(0);

    hud.dispose();
  });

  it("renders 3-row squad vitals, downed slate-blue ECG banner, world revive/ping markers, 4 hearts, #38BDF8 overheal, crimson empty reserve, hit-arc, adaptive reticles, radio portrait & 1px gold phase banner with zero backdrop-filter or DOM churn", () => {
    const { doc, root, hud } = createHarness();
    const styleText = doc.head.children[0]?.textContent ?? "";
    expect(styleText).not.toContain("backdrop-filter");
    expect(styleText).not.toContain("border-radius: 999px");
    expect(styleText).toContain("#38bdf8");
    expect(styleText).toContain("#dc2626");
    expect(styleText).toContain("#e8c938");

    const squadmates = [
      {
        index: 0 as const,
        classId: "operator" as const,
        mercName: "Ruby",
        hp: 110,
        maxHp: 120,
        downed: false,
        bleedoutSec: 0,
        reviveProgress: 0,
        spareParts: 3,
        medkits: 1,
        skillReady: true,
        distanceM: 12,
        bearingDeg: 15,
      },
      {
        index: 1 as const,
        classId: "medic" as const,
        mercName: "Astrid",
        hp: 0,
        maxHp: 120,
        downed: true,
        bleedoutSec: 16.4,
        reviveProgress: 0,
        spareParts: 2,
        medkits: 1,
        skillReady: false,
        distanceM: 87,
        bearingDeg: -22,
      },
      {
        index: 2 as const,
        classId: "defender" as const,
        mercName: "Cato",
        hp: 40,
        maxHp: 120,
        downed: false,
        bleedoutSec: 0,
        reviveProgress: 0,
        spareParts: 1,
        medkits: 0,
        skillReady: false,
        distanceM: 18,
        bearingDeg: 30,
      },
    ];

    const combatSnap = createSnapshot({
      mode: "playing",
      inputMode: "keyboard-mouse",
      activeWeapon: "holo-shotgun",
      hp: 140,
      maxHp: 100,
      hearts: 3,
      maxHearts: 4,
      medkits: 2,
      maxMedkits: 2,
      hasSludgeSeed: true,
      reserve: 0,
      meleeSwingActive: true,
      squadmates,
      activePing: { kind: "fortification", label: "SHOCK COIL", distanceM: 21, bearingDeg: 12 },
      screenPingMarker: {
        visible: true,
        screenX: 0.55,
        screenY: 0.42,
        distanceM: 21,
        bearingDeg: 12,
        label: "SHOCK COIL",
        kind: "ping",
      },
      screenReviveMarkers: [
        {
          visible: true,
          screenX: 0.48,
          screenY: 0.44,
          distanceM: 87,
          bearingDeg: -22,
          label: "Astrid",
          kind: "revive",
          squadIndex: 1,
        },
      ],
      hitIndicator: { bearingDeg: 90, intensity: 0.85 },
      radio: { speaker: "LEON DORSEY", text: "Hold the perimeter!", remainingSec: 4 },
      phaseBanner: { title: "NEST PURGED", subtitle: "2 SLUDGE NESTS REMAIN", remainingSec: 3 },
    });

    hud.update(combatSnap);

    // 1. 3-row squad vitals + downed slate-blue ECG banner
    const squadStrip = root.findAll((el) => el.dataset["hudField"] === "squad-vitals")[0];
    const sqRows = squadStrip?.findAll((el) => el.dataset["squadRow"] !== undefined) ?? [];
    expect(squadStrip?.classList.contains("visible")).toBe(true);
    expect(sqRows).toHaveLength(3);
    expect(sqRows[0]?.classList.contains("visible")).toBe(true);
    expect(sqRows[0]?.classList.contains("downed")).toBe(false);
    expect(sqRows[0]?.textContent).toContain("Ruby");
    expect(sqRows[0]?.findAll((el) => el.dataset["squadSkillReady"] === "true")).toHaveLength(1);
    expect(sqRows[1]?.classList.contains("downed")).toBe(true);
    expect(sqRows[1]?.textContent).toContain("Astrid");
    expect(sqRows[1]?.textContent).toContain("17s");
    expect(sqRows[1]?.findAll((el) => el.dataset["squadEcg"] === "true")).toHaveLength(1);

    // 2. 4-heart counter, #38BDF8 overheal, Medkit slot, Sludge Seed & crimson empty reserve
    const heartsRow = root.findAll((el) => el.dataset["hudField"] === "hearts")[0];
    const filledHearts = heartsRow?.findAll((el) => el.classList.contains("filled")) ?? [];
    expect(heartsRow?.dataset["hearts"]).toBe("3");
    expect(filledHearts).toHaveLength(3);

    const hpReadout = root.findAll((el) => el.classList.contains("tc-hp-readout"))[0];
    const hpFill = root.findAll((el) => el.classList.contains("tc-hp-fill"))[0];
    expect(hpReadout?.textContent).toBe("140");
    expect(hpReadout?.classList.contains("overheal")).toBe(true);
    expect(hpFill?.classList.contains("overheal")).toBe(true);

    const medkitSlot = root.findAll((el) => el.dataset["hudField"] === "medkit-slot")[0];
    expect(medkitSlot?.textContent).toContain("MED ×2");
    const medkitKeycaps = medkitSlot?.findAll((el) => el.dataset["keycap"] === "true") ?? [];
    expect(medkitKeycaps).toHaveLength(1);
    expect(medkitKeycaps[0]?.textContent).toBe("RMB+G");
    const seedBadge = root.findAll((el) => el.dataset["hudField"] === "sludge-seed")[0];
    expect(seedBadge?.classList.contains("visible")).toBe(true);

    const ammoRes = root.findAll((el) => el.classList.contains("tc-ammo-res"))[0];
    expect(ammoRes?.classList.contains("empty-reserve")).toBe(true);

    // 3. Directional red hit-arc, world ping (21m ▼), world revive diamond (87m), compass pins
    const hitArc = root.findAll((el) => el.dataset["hudField"] === "hit-arc")[0];
    expect(hitArc?.style["display"]).toBe("block");
    expect(hitArc?.style["transform"]).toBe("rotate(90deg)");
    expect(Number(hitArc?.style["opacity"])).toBeGreaterThan(0.8);

    const worldPing = root.findAll((el) => el.dataset["hudField"] === "world-ping")[0];
    expect(worldPing?.classList.contains("visible")).toBe(true);
    expect(worldPing?.textContent).toContain("21m ▼");

    const worldRevives = root.findAll((el) => el.dataset["hudField"] === "world-revive");
    expect(worldRevives[0]?.classList.contains("visible")).toBe(true);
    expect(worldRevives[0]?.textContent).toContain("87m");

    const compassPing = root.findAll((el) => el.dataset["hudField"] === "compass-ping-pin")[0];
    const compassRevive = root.findAll((el) => el.dataset["hudField"] === "compass-revive-pin")[0];
    expect(compassPing?.classList.contains("visible")).toBe(true);
    expect(compassRevive?.classList.contains("visible")).toBe(true);

    // 4. Shotgun 4-corner bracket reticle + melee flash + radio speaker portrait + 1px gold phase banner
    const crosshair = root.findAll((el) => el.dataset["hudField"] === "crosshair")[0];
    expect(crosshair?.dataset["reticle"]).toBe("shotgun");
    expect(crosshair?.classList.contains("reticle-shotgun")).toBe(true);
    expect(crosshair?.classList.contains("melee-active")).toBe(true);

    const radioPortrait = root.findAll((el) => el.dataset["hudField"] === "radio-portrait")[0];
    expect(radioPortrait?.dataset["portrait"]).toBe("leon");
    expect(radioPortrait?.findAll((el) => el.tagName === "SVG")).toHaveLength(1);

    const phaseBanner = root.findAll((el) => el.dataset["hudField"] === "phase-banner")[0];
    expect(phaseBanner?.classList.contains("visible")).toBe(true);
    expect(phaseBanner?.textContent).toContain("NEST PURGED");

    // 5. Player downed bleedout overlay (Sludge Seed prompt stays visible alongside BOT INCOMING & SQUAD REVIVING) + Xbox mode purity
    hud.update({
      ...combatSnap,
      inputMode: "keyboard-mouse",
      downed: true,
      bleedoutSec: 12.2,
      hp: 0,
      hasSludgeSeed: true,
      reviveProgress: 0,
    });
    const downedOverlay = root.findAll((el) => el.dataset["hudField"] === "downed-overlay")[0];
    const downedPrompt = root.findAll((el) => el.dataset["hudField"] === "downed-prompt")[0];
    expect(downedOverlay?.classList.contains("visible")).toBe(true);
    expect(downedOverlay?.textContent).toContain("13s");
    expect(downedPrompt?.textContent).toContain("HELP IS COMING");
    expect(downedPrompt?.textContent).toContain("USE SLUDGE SEED");
    expect(downedPrompt?.findAll((el) => el.dataset["keycap"] === "true")[0]?.textContent).toBe(
      "Space",
    );

    // While a squadmate is actively reviving, Sludge Seed self-revive hint remains visible alongside revive %
    hud.update({
      ...combatSnap,
      inputMode: "keyboard-mouse",
      downed: true,
      bleedoutSec: 12.2,
      hp: 0,
      hasSludgeSeed: true,
      reviveProgress: 0.45,
    });
    expect(downedPrompt?.textContent).toContain("SQUAD REVIVING — 45%");
    expect(downedPrompt?.textContent).toContain("USE SLUDGE SEED");
    expect(downedPrompt?.findAll((el) => el.dataset["keycap"] === "true")[0]?.textContent).toBe(
      "Space",
    );

    // In-vehicle KBM medkit badge aligns with sceneController.ts dpadLeft (G)
    hud.update({
      ...combatSnap,
      inputMode: "keyboard-mouse",
      inVehicle: true,
      downed: false,
    });
    expect(medkitSlot?.findAll((el) => el.dataset["keycap"] === "true")[0]?.textContent).toBe("G");

    // Without Sludge Seed, downed prompt shows clean inbound / reviving text with zero self-revive badge
    hud.update({
      ...combatSnap,
      inputMode: "keyboard-mouse",
      downed: true,
      bleedoutSec: 12.2,
      hp: 0,
      hasSludgeSeed: false,
      reviveProgress: 0,
    });
    expect(downedPrompt?.textContent).toBe("HELP IS COMING — CRAWL TO COVER");
    expect(downedPrompt?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(0);

    hud.update({
      ...combatSnap,
      inputMode: "xbox",
      downed: true,
      bleedoutSec: 12.2,
      hp: 0,
      hasSludgeSeed: true,
      reviveProgress: 0.45,
    });
    expect(downedOverlay?.classList.contains("visible")).toBe(true);
    expect(downedOverlay?.textContent).toContain("13s");
    expect(downedPrompt?.textContent).toContain("SQUAD REVIVING — 45%");
    expect(downedPrompt?.textContent).toContain("USE SLUDGE SEED");
    expect(downedOverlay?.findAll((el) => el.dataset["xboxGlyph"] === "A")).toHaveLength(1);
    expect(medkitSlot?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(0);
    expect(medkitSlot?.findAll((el) => el.dataset["xboxGlyph"] === "DPAD")).toHaveLength(0);

    // Zero DOM churn on steady repeat frame
    if (hitArc) hitArc.style["transform"] = "SENTINEL_ARC";
    if (worldPing) worldPing.style["transform"] = "SENTINEL_PING";
    hud.update({
      ...combatSnap,
      inputMode: "xbox",
      downed: true,
      bleedoutSec: 12.2,
      hp: 0,
      hasSludgeSeed: true,
      reviveProgress: 0.45,
    });
    expect(hitArc?.style["transform"]).toBe("SENTINEL_ARC");
    expect(worldPing?.style["transform"]).toBe("SENTINEL_PING");

    hud.dispose();
  });
});

describe("SludgeSquadHud Playing Mission HUD, Vehicle, Boss Telegraphs, Pause & End Overlays", () => {
  it("renders On-Foot Mission HUD: Spare Parts, objective, compass, radio, vitals, reload, crosshair & prompts", () => {
    const { root, hud } = createHarness();
    const activeSnap = createSnapshot({
      mode: "playing",
      classId: "medic",
      hp: 30,
      maxHp: 125,
      sludgeContamination: 55,
      spareParts: 3,
      activeWeapon: "holo-shotgun",
      mag: 2,
      magSize: 8,
      reserve: 40,
      reloadingRatio: 0.65,
      grenades: 2,
      skillCooldownSec: 5.4,
      skillActiveSec: 0,
      vehicleDisabledSec: 4.1,
      blastGateOpen: false,
      blastGatePullRatio: 0.5,
      adsBlend: 0.85,
      hitMarkerSec: 0.12,
      hitMarkerCrit: true,
      damageFlashSec: 0.25,
      prompt: { kind: "build-fortification", label: "DEPLOY SHOCK COIL (2 SPARE PARTS)" },
      radio: { speaker: "LEON DORSEY", text: "Purge those nests!", remainingSec: 4 },
    });

    hud.update(activeSnap);

    const playingRoot = root.findAll((el) => el.dataset["hudRoot"] === "playing")[0];
    const hubBanner = root.findAll((el) => el.dataset["hudField"] === "hub-banner")[0];
    const spareParts = root.findAll((el) => el.dataset["hudField"] === "spare-parts")[0];
    expect(playingRoot?.classList.contains("visible")).toBe(true);
    expect(playingRoot?.classList.contains("hub-mode")).toBe(false);
    expect(hubBanner?.classList.contains("visible")).toBe(false);
    expect(spareParts?.classList.contains("hidden")).toBe(false);
    expect(spareParts?.classList.contains("empty")).toBe(false);
    expect(spareParts?.textContent).toContain("SPARE PARTS: 3");

    const radioEl = root.findAll((el) => el.dataset["hudField"] === "radio")[0];
    expect(radioEl?.classList.contains("visible")).toBe(true);
    expect(radioEl?.textContent).toContain("LEON DORSEY");
    expect(radioEl?.textContent).toContain("Purge those nests!");

    const gateBar = root.findAll((el) => el.dataset["hudField"] === "gate-bar")[0];
    expect(gateBar?.classList.contains("visible")).toBe(true);
    expect(gateBar?.textContent).toContain("50%");

    const sludgeMeter = root.findAll((el) => el.dataset["hudField"] === "sludge-meter")[0];
    expect(sludgeMeter?.classList.contains("visible")).toBe(true);
    expect(sludgeMeter?.textContent).toContain("55%");

    const skillPill = root.findAll((el) => el.dataset["hudField"] === "skill-pill")[0];
    expect(skillPill?.classList.contains("cooldown")).toBe(true);
    expect(skillPill?.textContent).toContain("COOLDOWN 6s");

    const grenadePill = root.findAll((el) => el.dataset["hudField"] === "grenades")[0];
    expect(grenadePill?.textContent).toContain("FRAG ×2");
    expect(grenadePill?.findAll((el) => el.dataset["keycap"] === "true")[0]?.textContent).toBe("G");
    expect(grenadePill?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)).toHaveLength(0);

    const recoverBadge = root.findAll((el) => el.dataset["hudField"] === "vehicle-recover")[0];
    expect(recoverBadge?.classList.contains("visible")).toBe(true);
    expect(recoverBadge?.textContent).toContain("5s");

    const reloadBar = root.findAll((el) => el.dataset["hudField"] === "reload-bar")[0];
    expect(reloadBar?.classList.contains("visible")).toBe(true);

    const weaponSlots = root.findAll((el) => el.dataset["weaponSlot"] !== undefined);
    expect(weaponSlots).toHaveLength(WEAPON_ORDER.length);
    expect(
      weaponSlots
        .find((el) => el.dataset["weaponSlot"] === "holo-shotgun")
        ?.classList.contains("active"),
    ).toBe(true);

    const crosshair = root.findAll((el) => el.dataset["hudField"] === "crosshair")[0];
    expect(crosshair?.classList.contains("ads")).toBe(true);

    const hitmarker = root.findAll((el) => el.dataset["hudField"] === "hitmarker")[0];
    expect(hitmarker?.classList.contains("visible")).toBe(true);
    expect(hitmarker?.classList.contains("crit")).toBe(true);

    const damageVig = root.findAll((el) => el.dataset["hudField"] === "damage-vignette")[0];
    expect(Number(damageVig?.style["opacity"])).toBeGreaterThan(0);

    const promptPill = root.findAll((el) => el.dataset["hudField"] === "prompt")[0];
    expect(promptPill?.classList.contains("visible")).toBe(true);
    expect(promptPill?.classList.contains("fortification")).toBe(true);
    expect(promptPill?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(1);
    expect(promptPill?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)).toHaveLength(0);

    // Spend spare parts to 0, clear radio, switch to Xbox winch prompt, activate skill
    hud.update({
      ...activeSnap,
      inputMode: "xbox",
      spareParts: 0,
      radio: null,
      skillActiveSec: 8.2,
      skillCooldownSec: 0,
      sludgeContamination: 0,
      damageFlashSec: 0,
      hitMarkerSec: 0,
      prompt: { kind: "winch-gate", label: "HOLD WINCH TO RIP BLAST GATE" },
    });
    expect(spareParts?.classList.contains("empty")).toBe(true);
    expect(spareParts?.textContent).toContain("SPARE PARTS: 0");
    expect(radioEl?.classList.contains("visible")).toBe(false);
    expect(radioEl?.textContent).toBe("");
    expect(skillPill?.classList.contains("active")).toBe(true);
    expect(skillPill?.textContent).toContain("ACTIVE 9s");
    expect(sludgeMeter?.classList.contains("visible")).toBe(false);
    expect(promptPill?.classList.contains("winch")).toBe(true);
    expect(promptPill?.classList.contains("fortification")).toBe(false);
    expect(promptPill?.findAll((el) => el.dataset["xboxGlyph"] === "LT")).toHaveLength(1);
    expect(grenadePill?.findAll((el) => el.dataset["xboxGlyph"] === "LB")).toHaveLength(1);
    expect(grenadePill?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(0);

    hud.update({ ...activeSnap, prompt: null });
    expect(promptPill?.classList.contains("visible")).toBe(false);

    hud.dispose();
  });

  it("switches smoothly between On-Foot HUD and Maverick 4x4 Vehicle HUD with zero DOM recreation", () => {
    const { root, hud } = createHarness();
    const drivingSnap = createSnapshot({
      mode: "playing",
      classId: "operator",
      inputMode: "xbox",
      inVehicle: true,
      vehicleSpeedKph: 54,
      vehicleArmor: 120,
      vehicleMaxArmor: 182,
      vehicleFuel: 68,
      vehicleMaxFuel: 100,
      vehicleInMud: true,
      vehicleWinchActive: true,
      vehicleWinchAvailable: true,
      vehicleEmpCooldownSec: 4.3,
      objectiveBearingDeg: 10,
      objectiveDistanceM: 42,
    });

    hud.update(drivingSnap);

    const onFootVitals = root.findAll((el) => el.dataset["hudField"] === "onfoot-vitals")[0];
    const vehicleHud = root.findAll((el) => el.dataset["hudField"] === "vehicle-hud")[0];
    const vehicleControls = root.findAll((el) => el.dataset["hudField"] === "vehicle-controls")[0];
    const onFootWeapons = root.findAll((el) => el.dataset["hudField"] === "onfoot-weapons")[0];
    const turretPanel = root.findAll((el) => el.dataset["hudField"] === "turret-panel")[0];
    const speedEl = root.findAll((el) => el.dataset["hudField"] === "vehicle-speed")[0];
    const mudBadge = root.findAll((el) => el.dataset["hudField"] === "mud-badge")[0];
    const winchPill = root.findAll((el) => el.dataset["hudField"] === "winch-pill")[0];
    const empPill = root.findAll((el) => el.dataset["hudField"] === "emp-pill")[0];
    const armorGauge = root.findAll((el) => el.dataset["vehicleGauge"] === "armor")[0];
    const fuelGauge = root.findAll((el) => el.dataset["vehicleGauge"] === "fuel")[0];
    const turretGauge = root.findAll((el) => el.dataset["vehicleGauge"] === "turret")[0];
    const armorRing = root.findAll((el) => el.getAttribute("data-gauge-ring") === "armor")[0];
    const fuelRing = root.findAll((el) => el.getAttribute("data-gauge-ring") === "fuel")[0];

    expect(onFootVitals?.classList.contains("hidden")).toBe(true);
    expect(vehicleHud?.classList.contains("visible")).toBe(true);
    expect(vehicleControls?.classList.contains("visible")).toBe(true);
    expect(onFootWeapons?.classList.contains("hidden")).toBe(true);
    expect(turretPanel?.classList.contains("visible")).toBe(true);
    expect(speedEl?.textContent).toBe("54 KPH");
    expect(mudBadge?.classList.contains("visible")).toBe(true);
    expect(winchPill?.classList.contains("active")).toBe(true);
    expect(winchPill?.textContent).toContain("WINCHING");
    expect(winchPill?.findAll((el) => el.dataset["xboxGlyph"] === "LT")).toHaveLength(1);
    expect(empPill?.textContent).toContain("EMP 5s");
    expect(empPill?.findAll((el) => el.classList.contains("tc-emp-diamond-shape"))).toHaveLength(1);
    expect(turretGauge?.textContent).toContain("∞");
    expect(armorGauge?.textContent).toContain("66%");
    expect(fuelGauge?.textContent).toContain("68%");
    expect(Number(armorRing?.getAttribute("stroke-dashoffset"))).toBeGreaterThan(0);
    expect(Number(fuelRing?.getAttribute("stroke-dashoffset"))).toBeGreaterThan(0);
    expect(armorRing?.classList.contains("low")).toBe(false);
    expect(fuelRing?.classList.contains("low")).toBe(false);

    // Speed ticks preserve winch/emp icon nodes (zero DOM recreation)
    const winchIconNode = winchPill?.findAll((el) => el.dataset["xboxGlyph"] === "LT")[0];
    const empIconNode = empPill?.findAll((el) => el.dataset["xboxGlyph"] === "RB")[0];
    for (const kph of [24, 39, 52, 64]) {
      hud.update({ ...drivingSnap, vehicleSpeedKph: kph });
    }
    expect(speedEl?.textContent).toBe("64 KPH");
    expect(winchPill?.findAll((el) => el.dataset["xboxGlyph"] === "LT")[0]).toBe(winchIconNode);
    expect(empPill?.findAll((el) => el.dataset["xboxGlyph"] === "RB")[0]).toBe(empIconNode);

    // Low armor and fuel trigger circular gauge critical tier
    hud.update({ ...drivingSnap, vehicleArmor: 20, vehicleFuel: 12 });
    expect(armorRing?.classList.contains("low")).toBe(true);
    expect(fuelRing?.classList.contains("low")).toBe(true);

    // Hairline compass turns slide pin + rotate arrow + show edge chevrons without rewriting objective text
    const objCard = root.findAll((el) => el.dataset["hudField"] === "objective")[0];
    const stageTagEl = objCard?.findAll((el) => el.classList.contains("tc-stage-tag"))[0];
    const objTitleEl = objCard?.findAll((el) => el.classList.contains("tc-obj-title"))[0];
    const objDetailEl = objCard?.findAll((el) => el.classList.contains("tc-obj-detail"))[0];
    const compassPinEl = root.findAll((el) => el.dataset["hudField"] === "compass-pin")[0];
    const compassArrowEl = root.findAll((el) => el.classList.contains("tc-compass-arrow"))[0];
    const compassDistEl = root.findAll((el) => el.classList.contains("tc-compass-dist"))[0];
    if (stageTagEl) stageTagEl.textContent = "SENTINEL_STAGE";
    if (objTitleEl) objTitleEl.textContent = "SENTINEL_TITLE";
    if (objDetailEl) objDetailEl.textContent = "SENTINEL_DETAIL";

    hud.update({ ...drivingSnap, objectiveBearingDeg: -170, objectiveDistanceM: 31 });
    expect(compassPinEl?.style["transform"]).toBe("translateX(-152px)");
    expect(compassArrowEl?.style["transform"]).toBe("rotate(-170deg)");
    expect(compassDistEl?.textContent).toBe("31m BEHIND");
    expect(stageTagEl?.textContent).toBe("SENTINEL_STAGE");
    expect(objTitleEl?.textContent).toBe("SENTINEL_TITLE");
    expect(objDetailEl?.textContent).toBe("SENTINEL_DETAIL");

    // Exit mud, release winch, EMP ready, KBM mode (vehicle control strip switches to PC keycaps)
    hud.update({
      ...drivingSnap,
      inputMode: "keyboard-mouse",
      vehicleInMud: false,
      vehicleWinchActive: false,
      vehicleWinchAvailable: true,
      vehicleEmpCooldownSec: 0,
    });
    expect(mudBadge?.classList.contains("visible")).toBe(false);
    expect(winchPill?.classList.contains("ready")).toBe(true);
    expect(winchPill?.textContent).toContain("WINCH READY");
    expect(winchPill?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(1);
    expect(empPill?.classList.contains("ready")).toBe(true);
    expect(empPill?.textContent).toContain("EMP READY");
    expect(
      vehicleControls?.findAll((el) => el.dataset["keycap"] === "true").length,
    ).toBeGreaterThanOrEqual(4);
    // The winch and special keep their keys on their own badges, so the strip must not repeat them
    expect(vehicleControls?.textContent).not.toContain("Winch");
    expect(vehicleControls?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)).toHaveLength(0);

    hud.dispose();
  });

  it("displays Slob Boss health bar, slam/charge telegraph banners & Extraction holdout bar", () => {
    const { root, hud } = createHarness();
    const bossSnap = createSnapshot({
      mode: "playing",
      stage: "boss",
      bossVisible: true,
      bossHp: 1420,
      bossMaxHp: 1800,
      bossTelegraph: "none",
    });

    hud.update(bossSnap);
    const bossBar = root.findAll((el) => el.dataset["hudField"] === "boss-bar")[0];
    const bossTelegraph = root.findAll((el) => el.dataset["hudField"] === "boss-telegraph")[0];
    const extractBar = root.findAll((el) => el.dataset["hudField"] === "extraction-bar")[0];

    expect(bossBar?.classList.contains("visible")).toBe(true);
    expect(bossBar?.textContent).toContain("1420 / 1800");
    expect(bossTelegraph?.classList.contains("visible")).toBe(false);
    expect(extractBar?.classList.contains("visible")).toBe(false);

    // Slam telegraph warning banner
    hud.update({ ...bossSnap, bossTelegraph: "slam" });
    expect(bossTelegraph?.classList.contains("visible")).toBe(true);
    expect(bossTelegraph?.dataset["telegraphKind"]).toBe("slam");
    expect(bossTelegraph?.textContent).toBe("INCOMING GROUND SLAM — EVADE!");

    // Bull rush charge telegraph warning banner
    hud.update({ ...bossSnap, bossTelegraph: "charge" });
    expect(bossTelegraph?.classList.contains("visible")).toBe(true);
    expect(bossTelegraph?.dataset["telegraphKind"]).toBe("charge");
    expect(bossTelegraph?.textContent).toBe("SLOB BULL RUSH — DODGE!");

    // Sludge artillery telegraph warning banner
    hud.update({ ...bossSnap, bossTelegraph: "artillery" });
    expect(bossTelegraph?.classList.contains("visible")).toBe(true);
    expect(bossTelegraph?.dataset["telegraphKind"]).toBe("artillery");
    expect(bossTelegraph?.textContent).toBe("SLUDGE ARTILLERY!");

    // Transition to Extraction hides boss bar & telegraph cleanly
    const extSnap = createSnapshot({
      mode: "playing",
      stage: "extraction",
      bossVisible: false,
      bossTelegraph: "none",
      extractionRemainingSec: 18.2,
      extractionTotalSec: 35,
      extractionInside: true,
    });
    hud.update(extSnap);
    expect(bossBar?.classList.contains("visible")).toBe(false);
    expect(bossTelegraph?.classList.contains("visible")).toBe(false);
    expect(extractBar?.classList.contains("visible")).toBe(true);
    expect(extractBar?.textContent).toContain("19s");
    expect(extractBar?.textContent).toContain("HOLDING HELIPAD");

    hud.update({ ...extSnap, extractionInside: false });
    expect(extractBar?.textContent).toContain("ENTER HELIPAD RING!");

    hud.dispose();
  });

  it("renders Pause overlay with strict KBM vs Xbox cards and dispatches Resume/Retry/Hub/Launcher actions", () => {
    const { root, actions, hud } = createHarness();
    const pausedKbm = createSnapshot({
      mode: "playing",
      isPaused: true,
      classId: "defender",
      operationId: "slob-blitz",
      stage: "boss",
      inputMode: "keyboard-mouse",
      focusIndex: 2,
    });

    hud.update(pausedKbm);
    const pauseOverlay = root.findAll((el) => el.dataset["overlay"] === "paused")[0];
    const crosshair = root.findAll((el) => el.dataset["hudField"] === "crosshair")[0];
    const ctrlCard = root.findAll((el) => el.dataset["pauseControlsCard"] === "true")[0];
    const tipsCard = root.findAll((el) => el.dataset["pauseTipsCard"] === "true")[0];

    expect(pauseOverlay?.classList.contains("visible")).toBe(true);
    expect(pauseOverlay?.textContent).toContain("MISSION PAUSED");
    expect(pauseOverlay?.textContent).toContain("OP 03: NEON MOTEL CATACLYSM");
    expect(crosshair?.style["display"]).toBe("none");

    const ctrlList = ctrlCard?.findAll((el) => el.dataset["inputMode"] !== undefined)[0];
    expect(ctrlList?.dataset["inputMode"]).toBe("keyboard-mouse");
    expect(ctrlCard?.findAll((el) => el.dataset["keycap"] === "true").length).toBeGreaterThan(10);
    expect(ctrlCard?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)).toHaveLength(0);
    expect(tipsCard?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)).toHaveLength(0);
    expect(tipsCard?.textContent).toContain("FORTIFY THE HELIPAD");
    expect(tipsCard?.textContent).toContain("KILLING THE SLOB");
    const pauseHints = root.findAll((el) => el.dataset["pauseField"] === "hints")[0];
    expect(pauseHints?.findAll((el) => el.dataset["keycap"] === "true").length).toBeGreaterThan(0);
    expect(pauseHints?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)).toHaveLength(0);
    expect(pauseHints?.textContent).toContain("W / S");
    expect(pauseHints?.textContent).toContain("↑ ↓");
    expect(pauseHints?.textContent).not.toContain("A / D");

    // Switch to Xbox mode: zero keycaps, many Xbox glyphs
    hud.update({ ...pausedKbm, inputMode: "xbox", focusIndex: 2 });
    expect(ctrlList?.dataset["inputMode"]).toBe("xbox");
    expect(ctrlCard?.findAll((el) => el.dataset["xboxGlyph"] !== undefined).length).toBeGreaterThan(
      10,
    );
    expect(ctrlCard?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(0);
    expect(
      ctrlCard?.findAll((el) => el.dataset["xboxGlyph"] === "DPAD").length,
    ).toBeGreaterThanOrEqual(2);
    expect(ctrlCard?.textContent).not.toContain("D-Pad");
    expect(tipsCard?.findAll((el) => el.dataset["xboxGlyph"] !== undefined).length).toBeGreaterThan(
      3,
    );
    expect(tipsCard?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(0);
    expect(pauseHints?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)).toHaveLength(4);
    expect(pauseHints?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(0);

    const resumeBtn = root.findAll((el) => el.dataset["pauseAction"] === "resume")[0];
    const restartBtn = root.findAll((el) => el.dataset["pauseAction"] === "restart")[0];
    const hubBtn = root.findAll((el) => el.dataset["pauseAction"] === "hub")[0];
    const launcherBtn = root.findAll((el) => el.dataset["pauseAction"] === "launcher")[0];
    expect(hubBtn?.textContent).toBe("RETURN TO OUTPOST HUB");
    expect(hubBtn?.classList.contains("tc-focus-ring")).toBe(true);
    expect(resumeBtn?.classList.contains("tc-focus-ring")).toBe(false);

    resumeBtn?.clickPrimary();
    restartBtn?.clickPrimary();
    hubBtn?.clickPrimary();
    launcherBtn?.clickPrimary();
    expect(actions.onResume).toHaveBeenCalledTimes(1);
    expect(actions.onRestart).toHaveBeenCalledTimes(1);
    expect(actions.onReturnToHub).toHaveBeenCalledTimes(1);
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(1);

    // Pausing inside Outpost Hub updates Pause heading cleanly
    hud.update({ ...pausedKbm, mode: "hub" });
    expect(pauseOverlay?.textContent).toContain("OUTPOST PAUSED");

    // Pause settings rows (indices 4, 5, 6): AUDIO, LOOK SENSITIVITY, INVERT Y
    const audioBtn = root.findAll((el) => el.dataset["pauseAction"] === "toggle-audio")[0];
    const sensBtn = root.findAll((el) => el.dataset["pauseAction"] === "cycle-sensitivity")[0];
    const invertBtn = root.findAll((el) => el.dataset["pauseAction"] === "toggle-invert-y")[0];
    const audioVal = root.findAll((el) => el.dataset["pauseSetting"] === "audio")[0];
    const sensVal = root.findAll((el) => el.dataset["pauseSetting"] === "sensitivity")[0];
    const invertVal = root.findAll((el) => el.dataset["pauseSetting"] === "invert-y")[0];

    expect(audioBtn).toBeDefined();
    expect(sensBtn).toBeDefined();
    expect(invertBtn).toBeDefined();
    expect(audioVal?.textContent).toBe("ON");
    expect(sensVal?.textContent).toBe("MED");
    expect(invertVal?.textContent).toBe("OFF");

    audioBtn?.clickPrimary();
    sensBtn?.clickPrimary();
    invertBtn?.clickPrimary();
    expect(actions.onToggleAudioMute).toHaveBeenCalledTimes(1);
    expect(actions.onCycleLookSensitivity).toHaveBeenCalledWith(1);
    expect(actions.onToggleInvertY).toHaveBeenCalledTimes(1);

    // Focus ring highlights setting row 5 & reflects updated setting values
    hud.update({
      ...pausedKbm,
      focusIndex: 5,
      audioMuted: true,
      lookSensitivity: "high",
      invertY: true,
    });
    expect(sensBtn?.classList.contains("tc-focus-ring")).toBe(true);
    expect(hubBtn?.classList.contains("tc-focus-ring")).toBe(false);
    expect(audioVal?.textContent).toBe("MUTED");
    expect(audioVal?.classList.contains("muted")).toBe(true);
    expect(sensVal?.textContent).toBe("HIGH");
    expect(invertVal?.textContent).toBe("ON");

    hud.update({
      ...pausedKbm,
      focusIndex: 6,
      audioMuted: false,
      lookSensitivity: "low",
      invertY: false,
    });
    expect(invertBtn?.classList.contains("tc-focus-ring")).toBe(true);
    expect(audioVal?.textContent).toBe("ON");
    expect(sensVal?.textContent).toBe("LOW");
    expect(invertVal?.textContent).toBe("OFF");

    // Pause footer hints keep strict KBM vs Xbox glyph separation with Adjust cues
    expect(pauseHints?.textContent).toContain("← →");
    expect(pauseHints?.textContent).toContain("Adjust");
    hud.update({ ...pausedKbm, inputMode: "xbox", focusIndex: 4 });
    expect(pauseHints?.textContent).toContain("Adjust");
    expect(pauseHints?.findAll((el) => el.dataset["xboxGlyph"] === "DPAD")).toHaveLength(1);
    expect(pauseHints?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(0);

    hud.dispose();
  });

  it("renders box-free 3-pip melee stamina micro-bar beside Wonderboy prompt and preserves it across inputMode toggles", () => {
    const { root, hud } = createHarness();
    const baseSnap = createSnapshot({
      mode: "playing",
      meleeStamina: 3,
      maxMeleeStamina: 3,
      inputMode: "keyboard-mouse",
    });

    hud.update(baseSnap);
    const staminaEl = root.findAll((el) => el.dataset["hudField"] === "melee-stamina")[0];
    expect(staminaEl).toBeDefined();
    expect(staminaEl?.dataset["staminaPips"]).toBe("3");
    const fills = staminaEl?.findAll((el) => el.classList.contains("tc-melee-pip-fill")) ?? [];
    expect(fills).toHaveLength(3);
    expect(fills[0]?.style["transform"]).toBe("scaleX(1.00)");
    expect(fills[1]?.style["transform"]).toBe("scaleX(1.00)");
    expect(fills[2]?.style["transform"]).toBe("scaleX(1.00)");
    expect(fills[2]?.classList.contains("recharging")).toBe(false);

    // Partial recharge (1.5 pips): pip 0 full, pip 1 half & recharging, pip 2 empty
    hud.update({ ...baseSnap, meleeStamina: 1.5 });
    expect(staminaEl?.dataset["staminaPips"]).toBe("1");
    expect(fills[0]?.style["transform"]).toBe("scaleX(1.00)");
    expect(fills[0]?.classList.contains("recharging")).toBe(false);
    expect(fills[1]?.style["transform"]).toBe("scaleX(0.50)");
    expect(fills[1]?.classList.contains("recharging")).toBe(true);
    expect(fills[2]?.style["transform"]).toBe("scaleX(0.00)");

    // Exhausted (< 1 pip): recharging warning tint on active pip & survives KBM -> Xbox switch
    hud.update({ ...baseSnap, meleeStamina: 0.4, inputMode: "xbox" });
    const staminaAfterSwitch = root.findAll((el) => el.dataset["hudField"] === "melee-stamina")[0];
    expect(staminaAfterSwitch).toBe(staminaEl);
    expect(staminaEl?.dataset["staminaPips"]).toBe("0");
    expect(fills[0]?.style["transform"]).toBe("scaleX(0.40)");
    expect(fills[0]?.classList.contains("recharging")).toBe(true);

    hud.dispose();
  });

  it("renders Victory and Defeat overlays with Return to Outpost Hub action, rank, stats & zero redundant writes", () => {
    const { root, actions, hud } = createHarness();
    const victorySnap = createSnapshot({
      mode: "victory",
      inputMode: "xbox",
      operationId: "red-tide",
      classId: "strike",
      score: 4820,
      rank: "S",
      stats: {
        kills: 64,
        crits: 19,
        roadkills: 14,
        meleeKills: 9,
        damageTaken: 42,
        elapsedSec: 185,
      },
      focusIndex: 1,
    });

    hud.update(victorySnap);
    const goOverlay = root.findAll((el) => el.dataset["overlay"] === "gameover")[0];
    const rankEl = root.findAll((el) => el.dataset["gameoverField"] === "rank")[0];
    const scoreEl = root.findAll((el) => el.dataset["gameoverField"] === "score")[0];
    const timeEl = root.findAll((el) => el.dataset["gameoverField"] === "time")[0];
    const roadkillsEl = root.findAll((el) => el.dataset["gameoverField"] === "roadkills")[0];
    const goHintsEl = root.findAll((el) => el.dataset["gameoverField"] === "hints")[0];

    expect(goOverlay?.classList.contains("visible")).toBe(true);
    expect(goOverlay?.textContent).toContain("MISSION COMPLETE");
    expect(goOverlay?.textContent).toContain("OP 02: CHURCH OF THE DAMNED");
    expect(rankEl?.textContent).toBe("S");
    expect(rankEl?.classList.contains("rank-S")).toBe(true);
    expect(scoreEl?.textContent).toBe("4820 PTS");
    expect(timeEl?.textContent).toBe("03:05");
    expect(roadkillsEl?.textContent).toBe("14");

    // Zero redundant DOM writes when snapshot is unchanged
    const firstGoHintNode = goHintsEl?.children[0];
    if (scoreEl) scoreEl.textContent = "SENTINEL";
    hud.update(victorySnap);
    expect(scoreEl?.textContent).toBe("SENTINEL");
    expect(goHintsEl?.children[0]).toBe(firstGoHintNode);

    // Click all 3 game-over actions (Retry Operation, Return to Outpost Hub, Return to Launcher)
    const retryBtn = root.findAll((el) => el.dataset["gameoverAction"] === "retry")[0];
    const hubBtn = root.findAll((el) => el.dataset["gameoverAction"] === "hub")[0];
    const launcherBtn = root.findAll((el) => el.dataset["gameoverAction"] === "launcher")[0];
    expect(retryBtn?.textContent).toBe("RETRY OPERATION");
    expect(hubBtn?.textContent).toBe("RETURN TO OUTPOST HUB");
    expect(hubBtn?.classList.contains("tc-focus-ring")).toBe(true);

    retryBtn?.clickPrimary();
    hubBtn?.clickPrimary();
    launcherBtn?.clickPrimary();
    expect(actions.onRestart).toHaveBeenCalledTimes(1);
    expect(actions.onReturnToHub).toHaveBeenCalledTimes(1);
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(1);

    // Switch to Defeat in KBM mode
    hud.update({
      ...victorySnap,
      mode: "defeat",
      rank: "C",
      score: 620,
      inputMode: "keyboard-mouse",
      focusIndex: 2,
    });
    expect(goOverlay?.textContent).toContain("SQUAD OVERRUN");
    expect(rankEl?.textContent).toBe("C");
    expect(launcherBtn?.classList.contains("tc-focus-ring")).toBe(true);
    expect(goHintsEl?.textContent).toContain("W / S");
    expect(goHintsEl?.textContent).toContain("↑ ↓");
    expect(goHintsEl?.textContent).toContain("Outpost Hub");
    expect(goHintsEl?.textContent).not.toContain("A / D");

    hud.dispose();
  });

  it("fades one pre-painted blood overlay with intensity, mirrors it by seed, and clears on pause/modal", () => {
    const { root, hud } = createHarness();
    const baseSnap = createSnapshot({ mode: "playing" });

    const bloodEl = root.findAll((el) => el.dataset["hudField"] === "blood-spatter")[0];
    expect(bloodEl).toBeDefined();
    // One bitmap to composite, not layered vector shapes
    expect(bloodEl?.findAll((el) => el.tagName === "CANVAS")).toHaveLength(1);
    expect(bloodEl?.findAll((el) => el.tagName === "PATH")).toHaveLength(0);

    // Safe default when optional fields are omitted
    const {
      screenBloodIntensity: initialIntensity,
      screenBloodSeed: initialSeed,
      ...withoutBlood
    } = baseSnap;
    expect(initialIntensity).toBe(0);
    expect(initialSeed).toBe(0);
    hud.update(withoutBlood);
    expect(bloodEl?.style["opacity"]).toBe("0");

    hud.update({ ...baseSnap, screenBloodIntensity: 0.2, screenBloodSeed: 1 });
    const light = Number(bloodEl?.style["opacity"]);
    expect(light).toBeGreaterThan(0);
    const seedOneTransform = bloodEl?.style["transform"];

    // Unchanged quantized intensity + seed performs zero DOM writes
    if (bloodEl) bloodEl.style["opacity"] = "SENTINEL";
    hud.update({ ...baseSnap, screenBloodIntensity: 0.2, screenBloodSeed: 1 });
    expect(bloodEl?.style["opacity"]).toBe("SENTINEL");

    // A new hit looks different and a heavier one covers more
    hud.update({ ...baseSnap, screenBloodIntensity: 0.9, screenBloodSeed: 2 });
    expect(Number(bloodEl?.style["opacity"])).toBeGreaterThan(light);
    expect(bloodEl?.style["transform"]).not.toBe(seedOneTransform);

    hud.update({ ...baseSnap, isPaused: true, screenBloodIntensity: 0.9, screenBloodSeed: 2 });
    expect(bloodEl?.style["opacity"]).toBe("0");

    hud.update({ ...baseSnap, isPaused: false, screenBloodIntensity: 0.6, screenBloodSeed: 2 });
    expect(Number(bloodEl?.style["opacity"])).toBeGreaterThan(0.4);

    hud.update({
      ...baseSnap,
      mode: "hub",
      hubModal: "barracks",
      screenBloodIntensity: 0.6,
      screenBloodSeed: 2,
    });
    expect(bloodEl?.style["opacity"]).toBe("0");

    hud.dispose();
  });

  it("keeps blood on screen while the player is close to death, after the hit itself has faded", () => {
    const { root, hud } = createHarness();
    const bloodEl = root.findAll((el) => el.dataset["hudField"] === "blood-spatter")[0];
    const opacityAt = (overrides: Partial<ToxicHudSnapshot>) => {
      hud.update(createSnapshot({ mode: "playing", screenBloodIntensity: 0, ...overrides }));
      return Number(bloodEl?.style["opacity"]);
    };

    expect(opacityAt({ hp: 60, maxHp: 100 })).toBe(0);
    const hurt = opacityAt({ hp: 25, maxHp: 100 });
    expect(hurt).toBeGreaterThan(0);
    expect(opacityAt({ hp: 8, maxHp: 100 })).toBeGreaterThan(hurt);
    // Downed has its own overlay
    expect(opacityAt({ hp: 0, maxHp: 100, downed: true })).toBe(0);
    expect(opacityAt({ hp: 80, maxHp: 100 })).toBe(0);

    hud.dispose();
  });

  it("renders dedicated Loading Screen overlay and transitions cleanly into playable Outpost Hub", () => {
    const { doc, root, hud } = createHarness();

    const styleEl = doc.head.children[0];
    expect(styleEl?.textContent).toContain(".tc-loading-overlay");
    expect(styleEl?.textContent).not.toContain("backdrop-filter");

    // Start from playing state with active vignettes to ensure loading clears everything
    hud.update(
      createSnapshot({
        mode: "playing",
        damageFlashSec: 0.3,
        sludgeContamination: 50,
        screenBloodIntensity: 0.85,
        screenBloodSeed: 2,
      }),
    );

    const loadingOverlay = root.findAll((el) => el.dataset["overlay"] === "loading")[0];
    const barracksOverlay = root.findAll((el) => el.dataset["overlay"] === "barracks")[0];
    const lockerOverlay = root.findAll((el) => el.dataset["overlay"] === "locker")[0];
    const playingRoot = root.findAll((el) => el.dataset["hudRoot"] === "playing")[0];
    const pauseOverlay = root.findAll((el) => el.dataset["overlay"] === "paused")[0];
    const goOverlay = root.findAll((el) => el.dataset["overlay"] === "gameover")[0];
    const crosshair = root.findAll((el) => el.dataset["hudField"] === "crosshair")[0];
    const damageVig = root.findAll((el) => el.dataset["hudField"] === "damage-vignette")[0];
    const sludgeVig = root.findAll((el) => el.dataset["hudField"] === "sludge-vignette")[0];
    const bloodEl = root.findAll((el) => el.dataset["hudField"] === "blood-spatter")[0];

    const stageEl = root.findAll((el) => el.dataset["loadingField"] === "stage")[0];
    const pctEl = root.findAll((el) => el.dataset["loadingField"] === "pct")[0];
    const barEl = root.findAll((el) => el.dataset["loadingField"] === "bar")[0];
    const detailEl = root.findAll((el) => el.dataset["loadingField"] === "detail")[0];
    const hintsEl = root.findAll((el) => el.dataset["loadingField"] === "hints")[0];

    expect(loadingOverlay?.classList.contains("visible")).toBe(false);

    const loadingSnap = createSnapshot({
      mode: "hub",
      hubModal: "none",
      inputMode: "keyboard-mouse",
      loading: {
        active: true,
        progress: 0.42,
        stageLabel: "LOADING 3D ARSENAL & HORDE",
        detailLabel: "Loading 3D models (9/22)...",
      },
    });
    hud.update(loadingSnap);

    expect(loadingOverlay?.classList.contains("visible")).toBe(true);
    expect(barracksOverlay?.classList.contains("visible")).toBe(false);
    expect(lockerOverlay?.classList.contains("visible")).toBe(false);
    expect(playingRoot?.classList.contains("visible")).toBe(false);
    expect(pauseOverlay?.classList.contains("visible")).toBe(false);
    expect(goOverlay?.classList.contains("visible")).toBe(false);
    expect(crosshair?.style["display"]).toBe("none");
    expect(damageVig?.style["opacity"]).toBe("0");
    expect(sludgeVig?.style["opacity"]).toBe("0");
    expect(bloodEl?.style["opacity"]).toBe("0");

    expect(stageEl?.textContent).toBe("LOADING 3D ARSENAL & HORDE");
    expect(pctEl?.textContent).toBe("42%");
    expect(barEl?.style["transform"]).toBe("scaleX(0.42)");
    expect(detailEl?.textContent).toBe("Loading 3D models (9/22)...");
    expect(hintsEl?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(1);

    // Zero per-frame DOM churn when quantized progress and labels are unchanged
    const firstHintChild = hintsEl?.children[0];
    if (stageEl) stageEl.textContent = "SENTINEL_STAGE";
    if (pctEl) pctEl.textContent = "SENTINEL_PCT";
    if (barEl) barEl.style["transform"] = "SENTINEL_BAR";
    if (detailEl) detailEl.textContent = "SENTINEL_DETAIL";

    hud.update({
      ...loadingSnap,
      loading: {
        active: true,
        progress: 0.421,
        stageLabel: "LOADING 3D ARSENAL & HORDE",
        detailLabel: "Loading 3D models (9/22)...",
      },
    });
    expect(stageEl?.textContent).toBe("SENTINEL_STAGE");
    expect(pctEl?.textContent).toBe("SENTINEL_PCT");
    expect(barEl?.style["transform"]).toBe("SENTINEL_BAR");
    expect(detailEl?.textContent).toBe("SENTINEL_DETAIL");
    expect(hintsEl?.children[0]).toBe(firstHintChild);

    // Switch to Xbox mode, clamp > 1, then non-finite fallback
    hud.update({
      ...loadingSnap,
      inputMode: "xbox",
      loading: {
        active: true,
        progress: 1.4,
        stageLabel: "WARMING SHADERS",
        detailLabel: "Ready for Outpost deployment...",
      },
    });
    expect(pctEl?.textContent).toBe("100%");
    expect(barEl?.style["transform"]).toBe("scaleX(1.00)");
    expect(hintsEl?.findAll((el) => el.dataset["xboxGlyph"] === "B")).toHaveLength(1);

    hud.update({
      ...loadingSnap,
      inputMode: "xbox",
      loading: {
        active: true,
        progress: Number.NaN,
        stageLabel: "INITIALIZING ENGINE",
        detailLabel: "Bootstrapping...",
      },
    });
    expect(pctEl?.textContent).toBe("0%");
    expect(barEl?.style["transform"]).toBe("scaleX(0.00)");

    // Clearing loading transitions directly into live playable Outpost Hub HUD
    hud.update({ ...loadingSnap, mode: "hub", hubModal: "none", loading: null });
    expect(loadingOverlay?.classList.contains("visible")).toBe(false);
    expect(playingRoot?.classList.contains("visible")).toBe(true);
    expect(playingRoot?.classList.contains("hub-mode")).toBe(true);
    expect(crosshair?.style["display"]).toBe("block");

    hud.dispose();
  });

  it("hides vignettes and blood spatter via display:none at opacity 0 and changes only opacity on fade ticks", () => {
    const { doc, root, hud } = createHarness();
    const styleText = doc.head.children[0]?.textContent ?? "";

    // Telegraph pulse uses compositor-only opacity/transform (no animated box-shadow/border-color)
    const telegraphMatch = /@keyframes tc-telegraph-pulse\s*\{[\s\S]*?\n\}/.exec(styleText);
    expect(telegraphMatch?.[0]).toBeDefined();
    expect(telegraphMatch?.[0]).toContain("opacity");
    expect(telegraphMatch?.[0]).toContain("transform");
    expect(telegraphMatch?.[0]).not.toContain("box-shadow");
    expect(telegraphMatch?.[0]).not.toContain("border-color");
    expect(styleText).toContain("will-change: transform");
    expect(styleText).toContain("will-change: opacity");
    expect(styleText).toContain("contain: layout style paint");

    const baseSnap = createSnapshot({ mode: "playing" });
    hud.update(baseSnap);

    const damageVig = root.findAll((el) => el.dataset["hudField"] === "damage-vignette")[0];
    const sludgeVig = root.findAll((el) => el.dataset["hudField"] === "sludge-vignette")[0];
    const bloodEl = root.findAll((el) => el.dataset["hudField"] === "blood-spatter")[0];

    // At opacity 0, all full-screen overlays are removed from paint/compositor via display:none
    expect(damageVig?.style["display"]).toBe("none");
    expect(sludgeVig?.style["display"]).toBe("none");
    expect(bloodEl?.style["display"]).toBe("none");

    // Activating vignettes & blood shows them
    hud.update({
      ...baseSnap,
      damageFlashSec: 0.25,
      sludgeContamination: 40,
      screenBloodIntensity: 0.92,
      screenBloodSeed: 2,
    });
    expect(damageVig?.style["display"]).toBe("block");
    expect(sludgeVig?.style["display"]).toBe("block");
    expect(bloodEl?.style["display"]).toBe("block");

    // Fade ticks update opacity only and never touch the mirroring transform
    if (bloodEl) bloodEl.style["transform"] = "SENTINEL";
    for (const intensity of [0.88, 0.84, 0.8, 0.76]) {
      hud.update({
        ...baseSnap,
        damageFlashSec: 0.2,
        sludgeContamination: 40,
        screenBloodIntensity: intensity,
        screenBloodSeed: 2,
      });
    }
    expect(bloodEl?.style["transform"]).toBe("SENTINEL");

    // Clearing returns all overlays cleanly to display:none
    hud.update({
      ...baseSnap,
      damageFlashSec: 0,
      sludgeContamination: 0,
      screenBloodIntensity: 0,
      screenBloodSeed: 2,
    });
    expect(damageVig?.style["display"]).toBe("none");
    expect(sludgeVig?.style["display"]).toBe("none");
    expect(bloodEl?.style["display"]).toBe("none");

    hud.dispose();
  });

  it("decouples reload, vitals, compass, and extraction dirty checks so ticks never rewrite unrelated DOM", () => {
    const { root, hud } = createHarness();
    const baseSnap = createSnapshot({
      mode: "playing",
      stage: "extraction",
      extractionRemainingSec: 25.8,
      extractionTotalSec: 35,
      extractionInside: true,
      objectiveBearingDeg: 40,
      classId: "strike",
      hp: 80,
      maxHp: 100,
      sludgeContamination: 20,
      skillCooldownSec: 6.4,
      grenades: 2,
      activeWeapon: "assault-rifle",
      mag: 12,
      magSize: 30,
      reserve: 120,
      reloadingRatio: 0.2,
    });

    hud.update(baseSnap);

    // 1. Reload progress ticks must NOT rewrite weapon name, mag, reserve, or weapon slot classes
    const weaponNameEl = root.findAll((el) => el.classList.contains("tc-weapon-name"))[0];
    const ammoMagEl = root.findAll((el) => el.classList.contains("tc-ammo-mag"))[0];
    const ammoResEl = root.findAll((el) => el.classList.contains("tc-ammo-res"))[0];
    const reloadFillEl = root.findAll((el) => el.classList.contains("reload"))[0];
    const arSlotEl = root.findAll((el) => el.dataset["weaponSlot"] === "assault-rifle")[0];
    const slotSpy = arSlotEl ? vi.spyOn(arSlotEl.classList, "toggle") : null;

    if (weaponNameEl) weaponNameEl.textContent = "SENTINEL_WEP";
    if (ammoMagEl) ammoMagEl.textContent = "SENTINEL_MAG";
    if (ammoResEl) ammoResEl.textContent = "SENTINEL_RES";

    hud.update({ ...baseSnap, reloadingRatio: 0.65 });
    expect(reloadFillEl?.style["transform"]).toBe("scaleX(0.65)");
    expect(weaponNameEl?.textContent).toBe("SENTINEL_WEP");
    expect(ammoMagEl?.textContent).toBe("SENTINEL_MAG");
    expect(ammoResEl?.textContent).toBe("SENTINEL_RES");
    expect(slotSpy).not.toHaveBeenCalled();

    // 2. Vitals skill cooldown ticks must NOT rewrite class tag, HP readout, sludge, or grenades
    const classTagEl = root.findAll((el) => el.classList.contains("tc-class-tag"))[0];
    const hpReadoutEl = root.findAll((el) => el.classList.contains("tc-hp-readout"))[0];
    const skillNameEl = root.findAll((el) => el.classList.contains("tc-skill-name"))[0];
    const skillStatusEl = root.findAll((el) => el.classList.contains("tc-skill-status"))[0];
    const grenadeEl = root.findAll((el) => el.dataset["hudField"] === "grenades")[0];
    const grenadeCountEl = grenadeEl?.children[2];

    if (classTagEl) classTagEl.textContent = "SENTINEL_CLASS";
    if (hpReadoutEl) hpReadoutEl.textContent = "SENTINEL_HP";
    if (skillNameEl) skillNameEl.textContent = "SENTINEL_SKILL";
    if (grenadeCountEl) grenadeCountEl.textContent = "SENTINEL_GREN";

    hud.update({ ...baseSnap, reloadingRatio: 0.65, skillCooldownSec: 4.2 });
    expect(skillStatusEl?.textContent).toBe("COOLDOWN 5s");
    expect(classTagEl?.textContent).toBe("SENTINEL_CLASS");
    expect(hpReadoutEl?.textContent).toBe("SENTINEL_HP");
    expect(skillNameEl?.textContent).toBe("SENTINEL_SKILL");
    expect(grenadeCountEl?.textContent).toBe("SENTINEL_GREN");

    // 3. Extraction bar progress ticks within the same whole second must NOT rewrite title/status
    const extractTitleEl = root.findAll((el) => el.classList.contains("tc-extract-title"))[0];
    const extractStatusEl = root.findAll((el) => el.classList.contains("tc-extract-status"))[0];
    const extractFillEl = root.findAll((el) => el.classList.contains("tc-extract-fill"))[0];

    if (extractTitleEl) extractTitleEl.textContent = "SENTINEL_EXT_TITLE";
    if (extractStatusEl) extractStatusEl.textContent = "SENTINEL_EXT_STATUS";

    hud.update({
      ...baseSnap,
      reloadingRatio: 0.65,
      skillCooldownSec: 4.2,
      extractionRemainingSec: 25.1,
    });
    expect(extractFillEl?.style["transform"]).toBe("scaleX(0.28)");
    expect(extractTitleEl?.textContent).toBe("SENTINEL_EXT_TITLE");
    expect(extractStatusEl?.textContent).toBe("SENTINEL_EXT_STATUS");

    // 4. Compass arrow bearing is quantized to 2-degree steps to suppress micro-jitter DOM writes
    const compassArrowEl = root.findAll((el) => el.classList.contains("tc-compass-arrow"))[0];
    if (compassArrowEl) compassArrowEl.style["transform"] = "SENTINEL_COMPASS";
    hud.update({
      ...baseSnap,
      reloadingRatio: 0.65,
      skillCooldownSec: 4.2,
      extractionRemainingSec: 25.1,
      objectiveBearingDeg: 40.4,
    });
    expect(compassArrowEl?.style["transform"]).toBe("SENTINEL_COMPASS");

    hud.update({
      ...baseSnap,
      reloadingRatio: 0.65,
      skillCooldownSec: 4.2,
      extractionRemainingSec: 25.1,
      objectiveBearingDeg: 42.2,
    });
    expect(compassArrowEl?.style["transform"]).toBe("rotate(42deg)");

    hud.dispose();
  });

  it("renders box-free circular hold-to-interact SVG ring with quantized strokeDashoffset and zero DOM churn", () => {
    const { doc, root, hud } = createHarness();
    const styleText = doc.head.children[0]?.textContent ?? "";
    expect(styleText).not.toContain("backdrop-filter");
    expect(styleText).not.toContain("border-radius: 999px");
    expect(styleText).toContain("flex-direction: column");
    expect(styleText).toContain(".tc-prompt-badge-slot");
    expect(styleText).toContain("border-radius: 50%");

    const promptPill = root.findAll((el) => el.dataset["hudField"] === "prompt")[0];
    const ringSvg = root.findAll((el) => el.dataset["hudField"] === "prompt-hold-ring")[0];
    const holdArc = root.findAll((el) => el.dataset["hudField"] === "prompt-hold-arc")[0];
    const badgeSlot = promptPill?.findAll((el) => el.classList.contains("tc-prompt-badge-slot"))[0];
    const labelEl = promptPill?.findAll((el) => el.classList.contains("tc-prompt-label"))[0];

    expect(promptPill).toBeDefined();
    expect(ringSvg).toBeDefined();
    expect(holdArc).toBeDefined();
    expect(badgeSlot).toBeDefined();
    expect(labelEl).toBeDefined();

    // Holdable supply crate prompt at 0% -> ring visible, strokeDashoffset at full circumference (119.38)
    const crateSnap = createSnapshot({
      mode: "playing",
      inputMode: "keyboard-mouse",
      prompt: { kind: "supply-crate", label: "HOLD TO RESUPPLY" },
      interactHoldKind: "supply-crate",
      interactHoldDurationSec: 0.8,
      interactHoldProgress: 0,
    });
    hud.update(crateSnap);
    expect(promptPill?.classList.contains("visible")).toBe(true);
    expect(ringSvg?.classList.contains("visible")).toBe(true);
    expect(holdArc?.style["strokeDashoffset"]).toBe("119.38");
    expect(holdArc?.getAttribute("stroke-dashoffset")).toBe("119.38");
    expect(badgeSlot?.findAll((el) => el.dataset["keycap"] === "true")[0]?.textContent).toBe("R");
    expect(labelEl?.textContent).toBe("HOLD TO RESUPPLY");

    // 50% progress -> strokeDashoffset updates to 59.69 without rebuilding badge slot or label
    const firstBadgeChild = badgeSlot?.children[0];
    if (labelEl) labelEl.textContent = "SENTINEL_LABEL";
    hud.update({ ...crateSnap, interactHoldProgress: 0.5 });
    expect(holdArc?.style["strokeDashoffset"]).toBe("59.69");
    expect(holdArc?.getAttribute("stroke-dashoffset")).toBe("59.69");
    expect(badgeSlot?.children[0]).toBe(firstBadgeChild);
    expect(labelEl?.textContent).toBe("SENTINEL_LABEL");

    // Steady progress within same quantized step -> zero DOM writes on holdArc
    if (holdArc) holdArc.style["strokeDashoffset"] = "SENTINEL_ARC";
    hud.update({ ...crateSnap, interactHoldProgress: 0.501 });
    expect(holdArc?.style["strokeDashoffset"]).toBe("SENTINEL_ARC");

    // 100% progress -> strokeDashoffset updates to 0.00
    hud.update({ ...crateSnap, interactHoldProgress: 1.0 });
    expect(holdArc?.style["strokeDashoffset"]).toBe("0.00");
    expect(holdArc?.getAttribute("stroke-dashoffset")).toBe("0.00");

    // Switching to Xbox renders X glyph inside circular badge while keeping hold ring active
    hud.update({ ...crateSnap, inputMode: "xbox", interactHoldProgress: 0.75 });
    expect(badgeSlot?.findAll((el) => el.dataset["xboxGlyph"] === "X")).toHaveLength(1);
    expect(badgeSlot?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(0);
    expect(ringSvg?.classList.contains("visible")).toBe(true);

    // Tap-only prompt (hub-barracks, interactHoldDurationSec = 0) hides outer hold ring
    hud.update(
      createSnapshot({
        mode: "hub",
        inputMode: "keyboard-mouse",
        prompt: { kind: "hub-barracks", label: "OPEN BARRACKS MISSION TERMINAL" },
        interactHoldDurationSec: 0,
        interactHoldProgress: 0,
      }),
    );
    expect(promptPill?.classList.contains("visible")).toBe(true);
    expect(ringSvg?.classList.contains("visible")).toBe(false);
    expect(holdArc?.style["strokeDashoffset"]).toBe("119.38");

    // Non-finite progress safely clamps to 0%
    hud.update({
      ...crateSnap,
      interactHoldProgress: Number.NaN,
    });
    expect(holdArc?.style["strokeDashoffset"]).toBe("119.38");

    hud.dispose();
  });

  it("shows and hides live grenade proximity crimson diamond indicator with quantized fuse/bearing updates", () => {
    const { root, hud } = createHarness();
    const hazardEl = root.findAll((el) => el.dataset["hudField"] === "grenade-hazard")[0];
    const distEl = root.findAll((el) => el.dataset["hudField"] === "grenade-hazard-dist")[0];
    const dirEl = hazardEl?.findAll((el) => el.classList.contains("tc-grenade-hazard-dir"))[0];
    const diamondEl = hazardEl?.findAll((el) => el.classList.contains("tc-grenade-diamond"))[0];

    expect(hazardEl).toBeDefined();
    expect(distEl).toBeDefined();
    expect(dirEl).toBeDefined();
    expect(diamondEl).toBeDefined();

    // Hidden when grenadeHazard is null/omitted
    const baseSnap = createSnapshot({ mode: "playing", grenadeHazard: null });
    hud.update(baseSnap);
    expect(hazardEl?.classList.contains("visible")).toBe(false);

    // Visible with ahead grenade: shows distance, hides off-center chevron, not urgent yet
    hud.update({
      ...baseSnap,
      grenadeHazard: { distanceM: 4.4, bearingDeg: 6, fuseRatio: 0.25 },
    });
    expect(hazardEl?.classList.contains("visible")).toBe(true);
    expect(hazardEl?.classList.contains("urgent")).toBe(false);
    expect(distEl?.textContent).toBe("4M");
    expect(dirEl?.classList.contains("visible")).toBe(false);
    expect(hazardEl?.style["transform"]).toContain("translateX(");
    expect(hazardEl?.style["transform"]).toContain("scale(");

    // Steady quantized values produce zero redundant DOM writes
    if (hazardEl) hazardEl.style["transform"] = "SENTINEL_TRANSFORM";
    if (distEl) distEl.textContent = "SENTINEL_DIST";
    hud.update({
      ...baseSnap,
      grenadeHazard: { distanceM: 4.3, bearingDeg: 7, fuseRatio: 0.26 },
    });
    expect(hazardEl?.style["transform"]).toBe("SENTINEL_TRANSFORM");
    expect(distEl?.textContent).toBe("SENTINEL_DIST");

    // Off-center urgent grenade shows rotated directional chevron & urgent crimson state
    hud.update({
      ...baseSnap,
      grenadeHazard: { distanceM: 2.1, bearingDeg: -48, fuseRatio: 0.85 },
    });
    expect(hazardEl?.classList.contains("urgent")).toBe(true);
    expect(distEl?.textContent).toBe("2M");
    expect(dirEl?.classList.contains("visible")).toBe(true);
    expect(dirEl?.style["transform"]).toBe("rotate(-48deg)");

    // Pausing clears grenade hazard cleanly
    hud.update({
      ...baseSnap,
      isPaused: true,
      grenadeHazard: { distanceM: 2.1, bearingDeg: -48, fuseRatio: 0.85 },
    });
    expect(hazardEl?.classList.contains("visible")).toBe(false);

    // Returning to live play with null hazard keeps it hidden
    hud.update({ ...baseSnap, isPaused: false, grenadeHazard: null });
    expect(hazardEl?.classList.contains("visible")).toBe(false);

    hud.dispose();
  });

  it("renders dripping obsidian-crimson sludgeCoating vignette & Medic golden-emerald healing vignette with zero DOM churn", () => {
    const { doc, root, hud } = createHarness();
    const styleText = doc.head.children[0]?.textContent ?? "";

    // Zero backdrop-filter / border-radius: 999px guardrails
    expect(styleText).not.toContain("backdrop-filter");
    expect(styleText).not.toContain("border-radius: 999px");
    // Healing pulse keyframes use compositor-only opacity (no animated box-shadow/border-color)
    const healMatch = /@keyframes tc-heal-pulse\s*\{[\s\S]*?\n\}/.exec(styleText);
    expect(healMatch?.[0]).toBeDefined();
    expect(healMatch?.[0]).toContain("opacity");
    expect(healMatch?.[0]).not.toContain("box-shadow");
    expect(healMatch?.[0]).not.toContain("border-color");
    expect(styleText).toContain("rgba(255, 208, 59, 0.22)");
    expect(styleText).toContain("rgba(44, 230, 109, 0.2)");

    const sludgeVig = root.findAll((el) => el.dataset["hudField"] === "sludge-vignette")[0];
    const healVig = root.findAll((el) => el.dataset["hudField"] === "heal-vignette")[0];
    expect(sludgeVig).toBeDefined();
    expect(healVig).toBeDefined();

    expect(sludgeVig?.findAll((el) => el.tagName === "CANVAS")).toHaveLength(1);

    const baseSnap = createSnapshot({ mode: "playing" });
    hud.update(baseSnap);
    expect(sludgeVig?.style["display"]).toBe("none");
    expect(sludgeVig?.style["opacity"]).toBe("0");
    expect(healVig?.style["display"]).toBe("none");
    expect(healVig?.style["opacity"]).toBe("0");
    expect(healVig?.classList.contains("active")).toBe(false);

    // Threshold <= 0.005 and non-finite sludgeCoating remain hidden
    hud.update({ ...baseSnap, sludgeCoating: 0.004 });
    expect(sludgeVig?.style["display"]).toBe("none");
    hud.update({ ...baseSnap, sludgeCoating: Number.NaN });
    expect(sludgeVig?.style["display"]).toBe("none");

    // Active obsidian tar coating drives quantized opacity and display:block
    hud.update({ ...baseSnap, sludgeCoating: 0.65, isHealingVignette: true });
    expect(sludgeVig?.style["display"]).toBe("block");
    expect(Number(sludgeVig?.style["opacity"])).toBeGreaterThan(0.5);
    expect(healVig?.style["display"]).toBe("block");
    expect(healVig?.style["opacity"]).toBe("1");
    expect(healVig?.classList.contains("active")).toBe(true);

    // Same quantized sludge bucket & unchanged healing state execute ZERO DOM writes
    if (sludgeVig) sludgeVig.style["opacity"] = "SENTINEL_SLUDGE";
    if (healVig) healVig.style["opacity"] = "SENTINEL_HEAL";
    hud.update({ ...baseSnap, sludgeCoating: 0.66, isHealingVignette: true });
    expect(sludgeVig?.style["opacity"]).toBe("SENTINEL_SLUDGE");
    expect(healVig?.style["opacity"]).toBe("SENTINEL_HEAL");

    // Pausing clears both dripping sludge tar and healing vignette cleanly
    hud.update({ ...baseSnap, isPaused: true, sludgeCoating: 0.9, isHealingVignette: true });
    expect(sludgeVig?.style["display"]).toBe("none");
    expect(sludgeVig?.style["opacity"]).toBe("0");
    expect(healVig?.style["display"]).toBe("none");
    expect(healVig?.style["opacity"]).toBe("0");
    expect(healVig?.classList.contains("active")).toBe(false);

    hud.dispose();
  });

  it("distinguishes hit, crit, and crimson kill-confirm hitmarker states with unobtrusive ADS dot", () => {
    const { doc, root, hud } = createHarness();
    const styleText = doc.head.children[0]?.textContent ?? "";
    // Aiming must not fade the arms out: only weapons whose optic draws a reticle hide them
    const adsArms = /\.tc-crosshair\.ads \.tc-ch-arm\s*\{[^}]*opacity: ([\d.]+)/.exec(styleText);
    expect(Number(adsArms?.[1])).toBeGreaterThanOrEqual(0.7);

    const hitmarker = root.findAll((el) => el.dataset["hudField"] === "hitmarker")[0];
    expect(hitmarker).toBeDefined();
    expect(hitmarker?.findAll((el) => el.classList.contains("tc-hm-kill-outer"))).toHaveLength(1);

    const baseSnap = createSnapshot({ mode: "playing" });

    // Standard hit -> white X (.visible only)
    hud.update({ ...baseSnap, hitMarkerSec: 0.14, hitMarkerCrit: false, hitMarkerKind: "hit" });
    expect(hitmarker?.classList.contains("visible")).toBe(true);
    expect(hitmarker?.classList.contains("crit")).toBe(false);
    expect(hitmarker?.classList.contains("kill")).toBe(false);
    expect(hitmarker?.dataset["hitKind"]).toBe("hit");
    expect(hitmarker?.style["color"]).toBe("#FFFFFF");

    // Non-lethal crit -> gold-amber X (.visible.crit)
    hud.update({ ...baseSnap, hitMarkerSec: 0.14, hitMarkerCrit: true, hitMarkerKind: "crit" });
    expect(hitmarker?.classList.contains("visible")).toBe(true);
    expect(hitmarker?.classList.contains("crit")).toBe(true);
    expect(hitmarker?.classList.contains("kill")).toBe(false);
    expect(hitmarker?.dataset["hitKind"]).toBe("crit");
    expect(hitmarker?.style["color"]).toBe("#F5B82E");

    // Body kill -> bold arterial crimson expanded X (.visible.kill)
    hud.update({ ...baseSnap, hitMarkerSec: 0.14, hitMarkerCrit: false, hitMarkerKind: "kill" });
    expect(hitmarker?.classList.contains("visible")).toBe(true);
    expect(hitmarker?.classList.contains("crit")).toBe(false);
    expect(hitmarker?.classList.contains("kill")).toBe(true);
    expect(hitmarker?.dataset["hitKind"]).toBe("kill");
    expect(hitmarker?.style["color"]).toBe("#EF4444");

    // Headshot kill -> bold arterial crimson X + CRIT tag (.visible.kill.crit)
    hud.update({ ...baseSnap, hitMarkerSec: 0.14, hitMarkerCrit: true, hitMarkerKind: "kill" });
    expect(hitmarker?.classList.contains("visible")).toBe(true);
    expect(hitmarker?.classList.contains("crit")).toBe(true);
    expect(hitmarker?.classList.contains("kill")).toBe(true);
    expect(hitmarker?.dataset["hitKind"]).toBe("kill");
    expect(hitmarker?.style["color"]).toBe("#EF4444");

    // Unchanged hitmarker state performs zero DOM writes
    if (hitmarker) hitmarker.style["color"] = "SENTINEL_HM";
    hud.update({ ...baseSnap, hitMarkerSec: 0.08, hitMarkerCrit: true, hitMarkerKind: "kill" });
    expect(hitmarker?.style["color"]).toBe("SENTINEL_HM");

    // Clearing hides hitmarker cleanly
    hud.update({ ...baseSnap, hitMarkerSec: 0, hitMarkerCrit: false, hitMarkerKind: "hit" });
    expect(hitmarker?.classList.contains("visible")).toBe(false);
    expect(hitmarker?.classList.contains("crit")).toBe(false);
    expect(hitmarker?.classList.contains("kill")).toBe(false);
    expect(hitmarker?.dataset["hitKind"]).toBe("none");

    hud.dispose();
  });

  it("renders compact 3-row borderless tactical killfeed with persistent DOM slots and zero-churn dirty checks", () => {
    const { root, hud } = createHarness();
    const killFeedEl = root.findAll((el) => el.dataset["hudField"] === "killfeed")[0];
    expect(killFeedEl).toBeDefined();

    const rows = killFeedEl?.findAll((el) => el.dataset["killfeedRow"] !== undefined) ?? [];
    expect(rows).toHaveLength(3);
    const initialRowRefs = [...rows];

    const baseSnap = createSnapshot({ mode: "playing", killFeed: [] });
    hud.update(baseSnap);
    for (const row of rows) {
      expect(row.style["display"]).toBe("none");
      expect(row.style["opacity"]).toBe("0");
    }

    // Push 2 entries: newest appears in row 0, older in row 1, row 2 stays hidden
    const entries = [
      { id: 101, label: "SPITTER HEADSHOT", points: 140, isHeadshot: true, ttlSec: 2.8 },
      { id: 102, label: "SLOB ABOMINATION", points: 1200, isHeadshot: false, ttlSec: 3.1 },
    ];
    hud.update({ ...baseSnap, killFeed: entries });

    const row0Label = rows[0]?.findAll((el) => el.dataset["kfLabel"] === "true")[0];
    const row0Points = rows[0]?.findAll((el) => el.dataset["kfPoints"] === "true")[0];
    const row1Label = rows[1]?.findAll((el) => el.dataset["kfLabel"] === "true")[0];
    const row1Points = rows[1]?.findAll((el) => el.dataset["kfPoints"] === "true")[0];

    expect(rows[0]?.style["display"]).toBe("flex");
    expect(rows[0]?.style["opacity"]).toBe("1.0");
    expect(rows[0]?.classList.contains("headshot")).toBe(false);
    expect(row0Label?.textContent).toBe("SLOB ABOMINATION");
    expect(row0Points?.textContent).toBe("+1200");

    expect(rows[1]?.style["display"]).toBe("flex");
    expect(rows[1]?.style["opacity"]).toBe("1.0");
    expect(rows[1]?.classList.contains("headshot")).toBe(true);
    expect(row1Label?.textContent).toBe("SPITTER HEADSHOT");
    expect(row1Points?.textContent).toBe("+140");
    expect(rows[1]?.findAll((el) => el.tagName === "SVG").length).toBeGreaterThanOrEqual(1);

    expect(rows[2]?.style["display"]).toBe("none");

    // Steady ttlSec tick (> 0.8s) with same entry IDs executes ZERO DOM writes
    if (row0Label) row0Label.textContent = "SENTINEL_KF_LABEL";
    if (row0Points) row0Points.textContent = "SENTINEL_KF_PTS";
    if (rows[0]) rows[0].style["opacity"] = "SENTINEL_KF_OPACITY";
    hud.update({
      ...baseSnap,
      killFeed: [
        { id: 101, label: "SPITTER HEADSHOT", points: 140, isHeadshot: true, ttlSec: 2.1 },
        { id: 102, label: "SLOB ABOMINATION", points: 1200, isHeadshot: false, ttlSec: 2.4 },
      ],
    });
    expect(row0Label?.textContent).toBe("SENTINEL_KF_LABEL");
    expect(row0Points?.textContent).toBe("SENTINEL_KF_PTS");
    expect(rows[0]?.style["opacity"]).toBe("SENTINEL_KF_OPACITY");

    // Fade-out tick (< 0.8s) updates quantized opacity ONLY without rewriting label/points
    hud.update({
      ...baseSnap,
      killFeed: [
        { id: 101, label: "SPITTER HEADSHOT", points: 140, isHeadshot: true, ttlSec: 0.4 },
        { id: 102, label: "SLOB ABOMINATION", points: 1200, isHeadshot: false, ttlSec: 2.2 },
      ],
    });
    expect(rows[1]?.style["opacity"]).toBe("0.5");
    expect(row0Label?.textContent).toBe("SENTINEL_KF_LABEL");

    // More than 3 entries caps cleanly to 3 newest using the EXACT same persistent row DOM nodes
    hud.update({
      ...baseSnap,
      killFeed: [
        { id: 100, label: "OLD KILL", points: 40, isHeadshot: false, ttlSec: 0.5 },
        { id: 101, label: "HEADSHOT", points: 65, isHeadshot: true, ttlSec: 1.5 },
        { id: 102, label: "ROADKILL", points: 90, isHeadshot: false, ttlSec: 2.0 },
        { id: 103, label: "NEST PURGED", points: 300, isHeadshot: false, ttlSec: 3.0 },
      ],
    });
    const currentRows = killFeedEl?.findAll((el) => el.dataset["killfeedRow"] !== undefined) ?? [];
    expect(currentRows).toEqual(initialRowRefs);
    expect(row0Label?.textContent).toBe("NEST PURGED");
    expect(row0Points?.textContent).toBe("+300");
    expect(row1Label?.textContent).toBe("ROADKILL");
    expect(rows[2]?.findAll((el) => el.dataset["kfLabel"] === "true")[0]?.textContent).toBe(
      "HEADSHOT",
    );
    expect(rows[2]?.classList.contains("headshot")).toBe(true);

    // Pausing hides all killfeed rows cleanly
    hud.update({
      ...baseSnap,
      isPaused: true,
      killFeed: [{ id: 103, label: "NEST PURGED", points: 300, isHeadshot: false, ttlSec: 3.0 }],
    });
    for (const row of rows) {
      expect(row.style["display"]).toBe("none");
    }

    hud.dispose();
  });

  it("renders 3-row squad vitals, downed slate-blue ECG banner, world revive/ping markers, 4 hearts, #38BDF8 overheal, crimson empty reserve, hit-arc, adaptive reticles, radio portrait & 1px gold phase banner with zero backdrop-filter or DOM churn", () => {
    const { doc, root, hud } = createHarness();
    const styleText = doc.head.children[0]?.textContent ?? "";
    expect(styleText).not.toContain("backdrop-filter");
    expect(styleText).not.toContain("border-radius: 999px");
    expect(styleText).toContain("#38bdf8");
    expect(styleText).toContain("#dc2626");
    expect(styleText).toContain("#e8c938");

    const squadmates = [
      {
        index: 0 as const,
        classId: "operator" as const,
        mercName: "Ruby",
        hp: 110,
        maxHp: 120,
        downed: false,
        bleedoutSec: 0,
        reviveProgress: 0,
        spareParts: 3,
        medkits: 1,
        skillReady: true,
        distanceM: 12,
        bearingDeg: 15,
      },
      {
        index: 1 as const,
        classId: "medic" as const,
        mercName: "Astrid",
        hp: 0,
        maxHp: 120,
        downed: true,
        bleedoutSec: 16.4,
        reviveProgress: 0,
        spareParts: 2,
        medkits: 1,
        skillReady: false,
        distanceM: 87,
        bearingDeg: -22,
      },
      {
        index: 2 as const,
        classId: "defender" as const,
        mercName: "Cato",
        hp: 40,
        maxHp: 120,
        downed: false,
        bleedoutSec: 0,
        reviveProgress: 0,
        spareParts: 1,
        medkits: 0,
        skillReady: false,
        distanceM: 18,
        bearingDeg: 30,
      },
    ];

    const combatSnap = createSnapshot({
      mode: "playing",
      inputMode: "keyboard-mouse",
      activeWeapon: "holo-shotgun",
      hp: 140,
      maxHp: 100,
      hearts: 3,
      maxHearts: 4,
      medkits: 2,
      maxMedkits: 2,
      hasSludgeSeed: true,
      reserve: 0,
      meleeSwingActive: true,
      squadmates,
      activePing: { kind: "fortification", label: "SHOCK COIL", distanceM: 21, bearingDeg: 12 },
      screenPingMarker: {
        visible: true,
        screenX: 0.55,
        screenY: 0.42,
        distanceM: 21,
        bearingDeg: 12,
        label: "SHOCK COIL",
        kind: "ping",
      },
      screenReviveMarkers: [
        {
          visible: true,
          screenX: 0.48,
          screenY: 0.44,
          distanceM: 87,
          bearingDeg: -22,
          label: "Astrid",
          kind: "revive",
          squadIndex: 1,
        },
      ],
      hitIndicator: { bearingDeg: 90, intensity: 0.85 },
      radio: { speaker: "LEON DORSEY", text: "Hold the perimeter!", remainingSec: 4 },
      phaseBanner: { title: "NEST PURGED", subtitle: "2 SLUDGE NESTS REMAIN", remainingSec: 3 },
    });

    hud.update(combatSnap);

    // 1. 3-row squad vitals + downed slate-blue ECG banner
    const squadStrip = root.findAll((el) => el.dataset["hudField"] === "squad-vitals")[0];
    const sqRows = squadStrip?.findAll((el) => el.dataset["squadRow"] !== undefined) ?? [];
    expect(squadStrip?.classList.contains("visible")).toBe(true);
    expect(sqRows).toHaveLength(3);
    expect(sqRows[0]?.classList.contains("visible")).toBe(true);
    expect(sqRows[0]?.classList.contains("downed")).toBe(false);
    expect(sqRows[0]?.textContent).toContain("Ruby");
    expect(sqRows[0]?.findAll((el) => el.dataset["squadSkillReady"] === "true")).toHaveLength(1);
    expect(sqRows[1]?.classList.contains("downed")).toBe(true);
    expect(sqRows[1]?.textContent).toContain("Astrid");
    expect(sqRows[1]?.textContent).toContain("17s");
    expect(sqRows[1]?.findAll((el) => el.dataset["squadEcg"] === "true")).toHaveLength(1);

    // 2. 4-heart counter, #38BDF8 overheal, Medkit slot, Sludge Seed & crimson empty reserve
    const heartsRow = root.findAll((el) => el.dataset["hudField"] === "hearts")[0];
    const filledHearts = heartsRow?.findAll((el) => el.classList.contains("filled")) ?? [];
    expect(heartsRow?.dataset["hearts"]).toBe("3");
    expect(filledHearts).toHaveLength(3);

    const hpReadout = root.findAll((el) => el.classList.contains("tc-hp-readout"))[0];
    const hpFill = root.findAll((el) => el.classList.contains("tc-hp-fill"))[0];
    expect(hpReadout?.textContent).toBe("140");
    expect(hpReadout?.classList.contains("overheal")).toBe(true);
    expect(hpFill?.classList.contains("overheal")).toBe(true);

    const medkitSlot = root.findAll((el) => el.dataset["hudField"] === "medkit-slot")[0];
    expect(medkitSlot?.textContent).toContain("MED ×2");
    const medkitKeycaps = medkitSlot?.findAll((el) => el.dataset["keycap"] === "true") ?? [];
    expect(medkitKeycaps).toHaveLength(1);
    expect(medkitKeycaps[0]?.textContent).toBe("RMB+G");
    const seedBadge = root.findAll((el) => el.dataset["hudField"] === "sludge-seed")[0];
    expect(seedBadge?.classList.contains("visible")).toBe(true);

    const ammoRes = root.findAll((el) => el.classList.contains("tc-ammo-res"))[0];
    expect(ammoRes?.classList.contains("empty-reserve")).toBe(true);

    // 3. Directional red hit-arc, world ping (21m ▼), world revive diamond (87m), compass pins
    const hitArc = root.findAll((el) => el.dataset["hudField"] === "hit-arc")[0];
    expect(hitArc?.style["display"]).toBe("block");
    expect(hitArc?.style["transform"]).toBe("rotate(90deg)");
    expect(Number(hitArc?.style["opacity"])).toBeGreaterThan(0.8);

    const worldPing = root.findAll((el) => el.dataset["hudField"] === "world-ping")[0];
    expect(worldPing?.classList.contains("visible")).toBe(true);
    expect(worldPing?.textContent).toContain("21m ▼");

    const worldRevives = root.findAll((el) => el.dataset["hudField"] === "world-revive");
    expect(worldRevives[0]?.classList.contains("visible")).toBe(true);
    expect(worldRevives[0]?.textContent).toContain("87m");

    const compassPing = root.findAll((el) => el.dataset["hudField"] === "compass-ping-pin")[0];
    const compassRevive = root.findAll((el) => el.dataset["hudField"] === "compass-revive-pin")[0];
    expect(compassPing?.classList.contains("visible")).toBe(true);
    expect(compassRevive?.classList.contains("visible")).toBe(true);

    // 4. Shotgun 4-corner bracket reticle + melee flash + radio speaker portrait + 1px gold phase banner
    const crosshair = root.findAll((el) => el.dataset["hudField"] === "crosshair")[0];
    expect(crosshair?.dataset["reticle"]).toBe("shotgun");
    expect(crosshair?.classList.contains("reticle-shotgun")).toBe(true);
    expect(crosshair?.classList.contains("melee-active")).toBe(true);

    const radioPortrait = root.findAll((el) => el.dataset["hudField"] === "radio-portrait")[0];
    expect(radioPortrait?.dataset["portrait"]).toBe("leon");
    expect(radioPortrait?.findAll((el) => el.tagName === "SVG")).toHaveLength(1);

    const phaseBanner = root.findAll((el) => el.dataset["hudField"] === "phase-banner")[0];
    expect(phaseBanner?.classList.contains("visible")).toBe(true);
    expect(phaseBanner?.textContent).toContain("NEST PURGED");

    // 5. Player downed bleedout overlay (Sludge Seed prompt stays visible alongside BOT INCOMING & SQUAD REVIVING) + Xbox mode purity
    hud.update({
      ...combatSnap,
      inputMode: "keyboard-mouse",
      downed: true,
      bleedoutSec: 12.2,
      hp: 0,
      hasSludgeSeed: true,
      reviveProgress: 0,
    });
    const downedOverlay = root.findAll((el) => el.dataset["hudField"] === "downed-overlay")[0];
    const downedPrompt = root.findAll((el) => el.dataset["hudField"] === "downed-prompt")[0];
    expect(downedOverlay?.classList.contains("visible")).toBe(true);
    expect(downedOverlay?.textContent).toContain("13s");
    expect(downedPrompt?.textContent).toContain("HELP IS COMING");
    expect(downedPrompt?.textContent).toContain("USE SLUDGE SEED");
    expect(downedPrompt?.findAll((el) => el.dataset["keycap"] === "true")[0]?.textContent).toBe(
      "Space",
    );

    // While a squadmate is actively reviving, Sludge Seed self-revive hint remains visible alongside revive %
    hud.update({
      ...combatSnap,
      inputMode: "keyboard-mouse",
      downed: true,
      bleedoutSec: 12.2,
      hp: 0,
      hasSludgeSeed: true,
      reviveProgress: 0.45,
    });
    expect(downedPrompt?.textContent).toContain("SQUAD REVIVING — 45%");
    expect(downedPrompt?.textContent).toContain("USE SLUDGE SEED");
    expect(downedPrompt?.findAll((el) => el.dataset["keycap"] === "true")[0]?.textContent).toBe(
      "Space",
    );

    // In-vehicle KBM medkit badge aligns with sceneController.ts dpadLeft (G)
    hud.update({
      ...combatSnap,
      inputMode: "keyboard-mouse",
      inVehicle: true,
      downed: false,
    });
    expect(medkitSlot?.findAll((el) => el.dataset["keycap"] === "true")[0]?.textContent).toBe("G");

    // Without Sludge Seed, downed prompt shows clean inbound / reviving text with zero self-revive badge
    hud.update({
      ...combatSnap,
      inputMode: "keyboard-mouse",
      downed: true,
      bleedoutSec: 12.2,
      hp: 0,
      hasSludgeSeed: false,
      reviveProgress: 0,
    });
    expect(downedPrompt?.textContent).toBe("HELP IS COMING — CRAWL TO COVER");
    expect(downedPrompt?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(0);

    hud.update({
      ...combatSnap,
      inputMode: "xbox",
      downed: true,
      bleedoutSec: 12.2,
      hp: 0,
      hasSludgeSeed: true,
      reviveProgress: 0.45,
    });
    expect(downedOverlay?.classList.contains("visible")).toBe(true);
    expect(downedOverlay?.textContent).toContain("13s");
    expect(downedPrompt?.textContent).toContain("SQUAD REVIVING — 45%");
    expect(downedPrompt?.textContent).toContain("USE SLUDGE SEED");
    expect(downedOverlay?.findAll((el) => el.dataset["xboxGlyph"] === "A")).toHaveLength(1);
    expect(medkitSlot?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(0);
    expect(medkitSlot?.findAll((el) => el.dataset["xboxGlyph"] === "DPAD")).toHaveLength(0);

    // Zero DOM churn on steady repeat frame
    if (hitArc) hitArc.style["transform"] = "SENTINEL_ARC";
    if (worldPing) worldPing.style["transform"] = "SENTINEL_PING";
    hud.update({
      ...combatSnap,
      inputMode: "xbox",
      downed: true,
      bleedoutSec: 12.2,
      hp: 0,
      hasSludgeSeed: true,
      reviveProgress: 0.45,
    });
    expect(hitArc?.style["transform"]).toBe("SENTINEL_ARC");
    expect(worldPing?.style["transform"]).toBe("SENTINEL_PING");

    hud.dispose();
  });

  it("places compass aux pins on a dedicated row below the heading labels and clamps projected world ping clear of the top-center boss bar", () => {
    const { doc, root, hud } = createHarness();
    const styleText = doc.head.children[0]?.textContent ?? "";

    // 1. Auxiliary compass pins (ping & revive skull) sit on their own row
    const auxPinBlock = /\.tc-compass-aux-pin\s*\{[^}]*\}/.exec(styleText)?.[0] ?? "";
    const auxTop = Number(/top: (\d+)px/.exec(auxPinBlock)?.[1]);
    const poiBlock = /\.tc-compass-poi-pin\s*\{[^}]*\}/.exec(styleText)?.[0] ?? "";
    // Pin row 16 + rail 3 + heading labels 26: anything above 45 px covers the labels
    expect(auxTop).toBeGreaterThanOrEqual(45);
    expect(Number(/top: (\d+)px/.exec(poiBlock)?.[1])).toBeGreaterThanOrEqual(45);
    const mainPinBlock = /\.tc-compass-pin\s*\{[^}]*\}/.exec(styleText)?.[0] ?? "";
    expect(mainPinBlock).toContain("top: 0");
    const topCenterBlock = /\.tc-top-center\s*\{[^}]*\}/.exec(styleText)?.[0] ?? "";
    expect(topCenterBlock).toContain("z-index: 4");

    const basePing = {
      visible: true,
      screenX: 0.5, // px = 640 (inside [360..920] boss-bar safe zone)
      screenY: 0.16, // raw py = 115 (would collide with boss bar)
      distanceM: 28,
      bearingDeg: 0,
      label: "SLOB BOSS",
      kind: "ping" as const,
    };

    // 2. Boss bar visible alone -> clamps worldPingEl cleanly below boss bar (>= 170px, visual top >= 124px)
    hud.update(
      createSnapshot({
        mode: "playing",
        stage: "boss",
        bossVisible: true,
        bossHp: 1800,
        bossMaxHp: 1800,
        bossTelegraph: "none",
        phaseBanner: null,
        screenPingMarker: basePing,
      }),
    );
    const worldPing = root.findAll((el) => el.dataset["hudField"] === "world-ping")[0];
    expect(worldPing?.classList.contains("visible")).toBe(true);
    const bossOnlyMatch = /translate3d\((\d+)px,\s*(\d+)px,\s*0\)/.exec(
      worldPing?.style["transform"] ?? "",
    );
    expect(Number(bossOnlyMatch?.[1])).toBe(640);
    expect(Number(bossOnlyMatch?.[2])).toBeGreaterThanOrEqual(170);

    // 3. Boss bar + simultaneous phase banner (boss reveal) -> pushes ping further below stacked boss bar (>= 236px)
    hud.update(
      createSnapshot({
        mode: "playing",
        stage: "boss",
        bossVisible: true,
        bossHp: 1800,
        bossMaxHp: 1800,
        bossTelegraph: "none",
        phaseBanner: {
          title: "SLOB ABOMINATION",
          subtitle: "SHOOT THE GLOWING CRIMSON SHOULDER PUSTULES",
          remainingSec: 3.5,
        },
        screenPingMarker: { ...basePing, screenY: 0.28 }, // raw py = 202 (collided with WEAK SPOT line)
      }),
    );
    const stackedMatch = /translate3d\((\d+)px,\s*(\d+)px,\s*0\)/.exec(
      worldPing?.style["transform"] ?? "",
    );
    expect(Number(stackedMatch?.[1])).toBe(640);
    expect(Number(stackedMatch?.[2])).toBeGreaterThanOrEqual(236);

    // 4. Ping horizontally outside the boss-bar safe zone (px < 360) keeps its raw screenY
    hud.update(
      createSnapshot({
        mode: "playing",
        stage: "boss",
        bossVisible: true,
        bossHp: 1800,
        bossMaxHp: 1800,
        bossTelegraph: "none",
        phaseBanner: null,
        screenPingMarker: { ...basePing, screenX: 0.15, screenY: 0.16 }, // px = 192, py = 115
      }),
    );
    expect(worldPing?.style["transform"]).toBe("translate3d(192px, 115px, 0)");

    // 5. Boss bar hidden & no phase banner -> center ping keeps its raw screenY
    hud.update(
      createSnapshot({
        mode: "playing",
        stage: "nests",
        bossVisible: false,
        phaseBanner: null,
        screenPingMarker: basePing,
      }),
    );
    expect(worldPing?.style["transform"]).toBe("translate3d(640px, 115px, 0)");

    hud.dispose();
  });

  it("renders 4-Tab Outpost Barracks (PLAY | CLASS | LOADOUT | ARMORY), Vehicle Bay, Jukebox, Cobalt Skill Tree & Armory upgrades with zero glyph cross-leak", () => {
    const { doc, root, actions, hud } = createHarness();
    const styleEl = doc.head.children[0];
    expect(styleEl?.textContent).not.toContain("backdrop-filter");

    const richProgress: PersistentProgress = {
      ...DEFAULT_PROGRESS,
      sludgite: 160,
      classXp: { strike: 1500, operator: 3600, medic: 0, defender: 2600 },
      selectedMorphs: {
        strike: "strike-shatterblast",
        operator: "operator-overclock",
        medic: "base",
        defender: "defender-aegis",
      },
      weaponTiers: { "assault-rifle": 1, "mk110-sniper": 4 },
      selectedLoadout: {
        primary: "mk110-sniper",
        secondary: "casull-revolver",
        heavy: "thumper-gl",
        melee: "katana",
        throwable: "molotov",
      },
      selectedVehicle: "thunder",
    };

    const baseBarracks = createSnapshot({
      mode: "hub",
      hubModal: "barracks",
      barracksTab: "play",
      classId: "strike",
      selectedVehicle: "thunder",
      jukeboxTrack: "horde",
      inputMode: "keyboard-mouse",
      progress: richProgress,
    });

    hud.update(baseBarracks);
    const barracks = root.findAll((el) => el.dataset["overlay"] === "barracks")[0];
    const sludgiteChip = root.findAll((el) => el.dataset["barracksField"] === "sludgite")[0];
    const classLvlChip = root.findAll((el) => el.dataset["barracksField"] === "class-level")[0];
    expect(sludgiteChip?.textContent).toBe("◆ 160 SLUDGITE");
    expect(classLvlChip?.textContent).toBe("STRIKE LVL 7");

    // Zero Xbox glyphs in KBM mode on Barracks tabs + footer
    expect(barracks?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)).toHaveLength(0);
    expect(barracks?.findAll((el) => el.dataset["keycap"] === "true").length).toBeGreaterThan(2);

    // PLAY tab: Vehicle Bay + Jukebox buttons dispatch cleanly
    const thunderBtn = barracks?.findAll((el) => el.dataset["vehicleId"] === "thunder")[0];
    const ambulanceBtn = barracks?.findAll((el) => el.dataset["vehicleId"] === "ambulance")[0];
    expect(thunderBtn?.classList.contains("selected")).toBe(true);
    ambulanceBtn?.clickPrimary();
    expect(actions.onSelectVehicle).toHaveBeenCalledWith("ambulance");

    const hordeTrackBtn = barracks?.findAll((el) => el.dataset["jukeboxTrack"] === "horde")[0];
    const bossTrackBtn = barracks?.findAll((el) => el.dataset["jukeboxTrack"] === "boss")[0];
    expect(hordeTrackBtn?.classList.contains("selected")).toBe(true);
    bossTrackBtn?.clickPrimary();
    expect(actions.onSelectJukeboxTrack).toHaveBeenCalledWith("boss");

    // Tab buttons dispatch onSelectBarracksTab
    const classTabBtn = barracks?.findAll((el) => el.dataset["barracksTab"] === "class")[0];
    classTabBtn?.clickPrimary();
    expect(actions.onSelectBarracksTab).toHaveBeenCalledWith("class");

    // CLASS tab: Cobalt #081B4B semicircular skill tree + morph clicks (unlocked vs locked)
    hud.update({ ...baseBarracks, barracksTab: "class", classId: "strike", inputMode: "xbox" });
    expect(barracks?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(0);
    expect(
      barracks?.findAll((el) => el.dataset["xboxGlyph"] === "LB").length,
    ).toBeGreaterThanOrEqual(2);
    expect(
      barracks?.findAll((el) => el.dataset["xboxGlyph"] === "RB").length,
    ).toBeGreaterThanOrEqual(2);

    const classPanel = barracks?.findAll((el) => el.dataset["barracksPanel"] === "class")[0];
    expect(classPanel?.classList.contains("visible")).toBe(true);
    const treeSvg = barracks?.findAll((el) => el.dataset["barracksField"] === "skill-tree-svg")[0];
    expect(treeSvg).toBeDefined();
    expect(treeSvg?.textContent).toContain("LVL 1");
    expect(treeSvg?.textContent).toContain("LVL 5");
    expect(treeSvg?.textContent).toContain("LVL 10");
    expect(treeSvg?.textContent).toContain("LVL 15");

    // Strike is Lvl 7 -> Lvl 1 & Lvl 5 morphs unlocked, Lvl 10 morph locked
    const morphCards = barracks?.findAll((el) => el.dataset["morphSlot"] !== undefined) ?? [];
    expect(morphCards).toHaveLength(3);
    expect(morphCards[1]?.classList.contains("selected")).toBe(true);
    expect(morphCards[1]?.classList.contains("locked")).toBe(false);
    expect(morphCards[2]?.classList.contains("locked")).toBe(true);
    morphCards[0]?.clickPrimary();
    expect(actions.onSelectSkillMorph).toHaveBeenCalledWith("strike", "base");
    morphCards[2]?.clickPrimary(); // locked morph should not fire
    expect(actions.onSelectSkillMorph).toHaveBeenCalledTimes(1);

    // Operator has 3600 XP (Lvl 15) -> Mastery passive active
    hud.update({ ...baseBarracks, barracksTab: "class", classId: "operator", inputMode: "xbox" });
    const masteryBadge = barracks?.findAll(
      (el) => el.dataset["barracksField"] === "mastery-badge",
    )[0];
    expect(masteryBadge?.textContent).toContain("ACTIVE");

    // LOADOUT tab: all 5 slots dispatch onSelectLoadout
    hud.update({ ...baseBarracks, barracksTab: "loadout" });
    const loadoutPanel = barracks?.findAll((el) => el.dataset["barracksPanel"] === "loadout")[0];
    expect(loadoutPanel?.classList.contains("visible")).toBe(true);
    const sniperCard = loadoutPanel?.findAll(
      (el) =>
        el.dataset["loadoutSlot"] === "primary" && el.dataset["loadoutValue"] === "mk110-sniper",
    )[0];
    expect(sniperCard?.classList.contains("selected")).toBe(true);
    const axeCard = loadoutPanel?.findAll(
      (el) => el.dataset["loadoutSlot"] === "melee" && el.dataset["loadoutValue"] === "fire-axe",
    )[0];
    axeCard?.clickPrimary();
    expect(actions.onSelectLoadout).toHaveBeenCalledWith({ melee: "fire-axe" });

    // ARMORY tab: rarity labels, stat deltas, Sludgite costs & upgrade callback
    hud.update({ ...baseBarracks, barracksTab: "armory" });
    const armoryPanel = barracks?.findAll((el) => el.dataset["barracksPanel"] === "armory")[0];
    expect(armoryPanel?.classList.contains("visible")).toBe(true);
    const arRarity = armoryPanel?.findAll(
      (el) => el.dataset["armoryRarity"] === "assault-rifle",
    )[0];
    expect(arRarity?.textContent).toBe("UNCOMMON ♦");
    const arUpgradeBtn = armoryPanel?.findAll(
      (el) => el.dataset["armoryUpgrade"] === "assault-rifle",
    )[0];
    expect(arUpgradeBtn?.textContent).toContain("◆ 80");
    expect(arUpgradeBtn?.classList.contains("disabled")).toBe(false);
    arUpgradeBtn?.clickPrimary();
    expect(actions.onUpgradeWeapon).toHaveBeenCalledWith("assault-rifle");

    const sniperRarity = armoryPanel?.findAll(
      (el) => el.dataset["armoryRarity"] === "mk110-sniper",
    )[0];
    expect(sniperRarity?.textContent).toBe("LEGENDARY ♦♦♦♦");
    const sniperUpgradeBtn = armoryPanel?.findAll(
      (el) => el.dataset["armoryUpgrade"] === "mk110-sniper",
    )[0];
    expect(sniperUpgradeBtn?.textContent).toBe("MAX LEGENDARY");
    expect(sniperUpgradeBtn?.classList.contains("disabled")).toBe(true);

    hud.dispose();
  });

  it("rings the equipped card of the focused Loadout row and previews that item", () => {
    const { root, hud } = createHarness();
    const base = createSnapshot({
      mode: "hub",
      hubModal: "barracks",
      barracksTab: "loadout",
      progress: {
        ...DEFAULT_PROGRESS,
        selectedLoadout: {
          primary: "keris-smg",
          secondary: "casull-revolver",
          heavy: "thumper-gl",
          melee: "katana",
          throwable: "bait-grenade",
        },
      },
    });
    const cards = root.findAll((el) => el.dataset["loadoutSlot"] !== undefined);
    const ringed = () =>
      cards
        .filter((c) => c.classList.contains("tc-focus-ring"))
        .map((c) => c.dataset["loadoutValue"]);
    const preview = root.findAll((el) => el.dataset["barracksField"] === "loadout-preview")[0];

    // focusIndex is the row the player moved to, not a card number
    const expected = [
      ["keris-smg", "Keris V10 SMG", "FIRE RATE"],
      ["casull-revolver", "Casull 6 Revolver", "MAGAZINE"],
      ["thumper-gl", "Thumper Break-Action GL", "DAMAGE"],
      ["katana", "Tachibana Katana", "REACH"],
      ["bait-grenade", "Sludge Bait Grenade", "LURES FROM"],
    ] as const;
    for (const [row, [value, title, stat]] of expected.entries()) {
      hud.update({ ...base, focusIndex: row });
      expect(ringed()).toEqual([value]);
      expect(preview?.textContent).toContain(title);
      expect(preview?.textContent).toContain(stat);
    }
    hud.dispose();
  });

  it("shows a picture of the gear once one is ready and a drawn silhouette until then", () => {
    const { doc, root, hud } = createHarness();
    const picture = doc.createElement("canvas");
    let ready = false;
    const asked: string[] = [];
    hud.setBarracksArtSource((id) => {
      asked.push(id);
      return ready ? (picture as unknown as HTMLCanvasElement) : null;
    });
    const snap = createSnapshot({ mode: "hub", hubModal: "barracks", barracksTab: "armory" });
    hud.update(snap);
    const preview = root.findAll((el) => el.dataset["barracksField"] === "armory-preview")[0];
    expect(asked).toContain("assault-rifle");
    expect(preview?.findAll((el) => el.tagName === "SVG").length).toBeGreaterThan(0);

    ready = true;
    hud.refreshBarracksArt();
    hud.update(snap);
    expect(preview?.findAll((el) => el === picture)).toHaveLength(1);
    expect(preview?.findAll((el) => el.tagName === "SVG")).toHaveLength(0);

    // An idle menu asks for nothing more
    asked.length = 0;
    hud.update(snap);
    expect(asked).toHaveLength(0);
    hud.dispose();
  });

  it("rings the equipped skill on the Class tab whichever class row is focused", () => {
    const { root, hud } = createHarness();
    hud.update(
      createSnapshot({
        mode: "hub",
        hubModal: "barracks",
        barracksTab: "class",
        classId: "defender",
        focusIndex: 3,
        progress: {
          ...DEFAULT_PROGRESS,
          classXp: { strike: 0, operator: 0, medic: 0, defender: 3000 },
          selectedMorphs: {
            strike: "base",
            operator: "base",
            medic: "base",
            defender: "defender-aegis",
          },
        },
      }),
    );
    const ringed = root
      .findAll((el) => el.dataset["morphSlot"] !== undefined)
      .filter((el) => el.classList.contains("tc-focus-ring"));
    expect(ringed.map((el) => el.dataset["morphId"])).toEqual(["defender-aegis"]);
    hud.dispose();
  });

  it("carries the Barracks accent colour and squad patch onto the live HUD", () => {
    const { root, hud } = createHarness();
    const hudRoot = root.findAll((el) => el.classList.contains("tc-hud-root"))[0];
    const patch = root.findAll((el) => el.dataset["hudField"] === "squad-patch")[0];
    const shown = () =>
      patch?.findAll((el) => el.tagName === "SVG")[0]?.getAttribute("data-squad-patch");
    hud.update(createSnapshot({ mode: "playing" }));
    const before = [hudRoot?.dataset["accent"], shown()];
    hud.update(
      createSnapshot({
        mode: "playing",
        personalization: {
          visorAccent: "toxic-lime",
          squadPatch: "v8-turbo",
          vehicleLivery: "olive-drab",
        },
      }),
    );
    expect(hudRoot?.dataset["accent"]).toBe("toxic-lime");
    expect(shown()).toBe("v8-turbo");
    expect(before).not.toEqual(["toxic-lime", "v8-turbo"]);
    hud.dispose();
  });

  it("shows exactly one aiming mark down the sights, whichever weapon draws it", () => {
    const { root, hud } = createHarness();
    const crosshair = root.findAll((el) => el.dataset["hudField"] === "crosshair")[0];
    for (const weapon of ALL_WEAPON_IDS) {
      hud.update(createSnapshot({ mode: "playing", activeWeapon: weapon, adsBlend: 1 }));
      const hudMarkShown =
        crosshair?.style["display"] !== "none" && !crosshair?.classList.contains("ads-holo");
      // The sniper's scope overlay replaces both the model's sight and the crosshair
      expect(hudMarkShown, weapon).toBe(false);
      hud.update(createSnapshot({ mode: "playing", activeWeapon: weapon, adsBlend: 0 }));
      expect(crosshair?.style["display"], weapon).not.toBe("none");
      expect(crosshair?.classList.contains("ads-holo"), weapon).toBe(false);
    }
    hud.dispose();
  });

  it("names the gear and vehicle the player actually has in the pause guide", () => {
    const { root, hud } = createHarness();
    const paused = createSnapshot({
      mode: "playing",
      isPaused: true,
      classId: "medic",
      equippedMelee: "katana",
      equippedThrowable: "molotov",
      vehicleKind: "ambulance",
    });
    hud.update(paused);
    const guide = () =>
      root
        .findAll(
          (el) =>
            el.dataset["pauseControlsCard"] === "true" || el.dataset["pauseTipsCard"] === "true",
        )
        .map((el) => el.textContent)
        .join(" ");
    expect(guide()).toContain("Katana");
    expect(guide()).toContain("Molotov");
    expect(guide()).toContain("SMG");
    expect(guide()).not.toMatch(/Wonderboy|HMG|EMP Blast/);

    hud.update({ ...paused, equippedMelee: "fire-axe", vehicleKind: "thunder" });
    expect(guide()).toContain("Fire Axe");
    expect(guide()).not.toContain("Katana");
    expect(guide()).toContain("Flame");
    hud.dispose();
  });

  it("scrolls the compass tape with the player's heading and only when it changes", () => {
    const { root, hud } = createHarness();
    const tape = root.findAll((el) => el.classList.contains("tc-compass-tape"))[0];
    const offset = () =>
      Number(/translateX\((-?\d+)px\)/.exec(tape?.style["transform"] ?? "")?.[1]);
    hud.setHeading(0);
    const north = offset();
    hud.setHeading(Math.PI / 2);
    const east = offset();
    expect(east).toBeLessThan(north);
    hud.setHeading(Math.PI / 2 + Math.PI * 4);
    expect(offset()).toBe(east);
    if (tape) tape.style["transform"] = "SENTINEL";
    hud.setHeading(Math.PI / 2);
    expect(tape?.style["transform"]).toBe("SENTINEL");
    hud.dispose();
  });

  it("restarts the throwable counter shake on every empty throw", () => {
    const { root, hud } = createHarness();
    const pill = root.findAll((el) => el.dataset["hudField"] === "grenades")[0];
    expect(pill).toBeDefined();
    hud.flashEmptyThrowable();
    const first = pill?.classList.contains("dry-a");
    hud.flashEmptyThrowable();
    expect(pill?.classList.contains("dry-a")).toBe(!first);
    expect(pill?.classList.contains("dry-b")).toBe(first);
    hud.dispose();
  });

  it("sets no HUD text below 16 px at the 1280x720 logical size", () => {
    const { doc, root, hud } = createHarness();
    const styleText = doc.head.children[0]?.textContent ?? "";
    const sizes = Array.from(styleText.matchAll(/font-size:\s*([\d.]+)px/g), (m) => Number(m[1]));
    expect(sizes.length).toBeGreaterThan(100);
    expect(sizes.filter((px) => px < 16)).toEqual([]);
    const inline = root
      .findAll((el) => el.style["fontSize"] !== undefined)
      .map((el) => Number.parseFloat(el.style["fontSize"] ?? "16"));
    expect(inline.filter((px) => px < 16)).toEqual([]);
    hud.dispose();
  });

  it("renders Sniper circular glass scope + rangefinder, 5-tier weapon rarity pips, dynamic arsenal/melee/throwables, POIs, Sludge Eye, repair skill-check & fort cycle strip", () => {
    const { root, hud } = createHarness();

    hud.update(
      createSnapshot({
        mode: "playing",
        activeWeapon: "mk110-sniper",
        equippedSlots: ["mk110-sniper", "casull-revolver", "thumper-gl"],
        equippedMelee: "katana",
        equippedThrowable: "molotov",
        weaponTiers: { "mk110-sniper": 3, "casull-revolver": 2, "thumper-gl": 4 },
        adsBlend: 0.9,
        sniperRangeM: 48,
        grenades: 2,
        snared: true,
        crouching: true,
        carryingFuelCan: true,
        sludgeEyePhase: "cataclysm",
        sludgeEyeTimerSec: 12,
        cataclysmStormActive: true,
        churchWave: 2,
        compassPois: [
          { kind: "vehicle", bearingDeg: -30, distanceM: 28 },
          { kind: "fuel", bearingDeg: 18, distanceM: 14 },
          { kind: "purple-drop", bearingDeg: 45, distanceM: 52 },
        ],
        repairSkillCheck: {
          active: true,
          cursor: 0.5,
          zoneStart: 0.4,
          zoneEnd: 0.6,
          failedFlashSec: 0,
          successFlashSec: 0.25,
        },
        nearbyUnbuiltFortKind: "mortar",
        nearbyUnbuiltFortCost: 2,
        inputMode: "keyboard-mouse",
      }),
    );

    // Sniper scope visible + layered metallic housing/turrets + recessed rangefinder + crosshair hidden while scoped
    const scopeEl = root.findAll((el) => el.dataset["hudField"] === "sniper-scope")[0];
    const rangeHousingEl = root.findAll(
      (el) => el.dataset["hudField"] === "sniper-range-housing",
    )[0];
    const rangeEl = root.findAll((el) => el.dataset["hudField"] === "sniper-range")[0];
    const crosshair = root.findAll((el) => el.dataset["hudField"] === "crosshair")[0];
    expect(scopeEl?.classList.contains("visible")).toBe(true);
    expect(rangeEl?.textContent).toBe("48m");
    expect(rangeHousingEl?.textContent).toContain("LRF");
    expect(rangeHousingEl?.textContent).toContain("10×");
    expect(scopeEl?.findAll((el) => el.getAttribute("data-scope-part") === "housing")).toHaveLength(
      1,
    );
    expect(
      scopeEl?.findAll((el) => el.getAttribute("data-scope-part") === "eye-relief-mask"),
    ).toHaveLength(1);
    expect(
      scopeEl?.findAll((el) => el.getAttribute("data-scope-part") === "lens-optics"),
    ).toHaveLength(1);
    expect(
      scopeEl?.findAll((el) => el.getAttribute("data-scope-turret") === "elevation"),
    ).toHaveLength(1);
    expect(
      scopeEl?.findAll((el) => el.getAttribute("data-scope-turret") === "windage"),
    ).toHaveLength(1);
    expect(
      scopeEl?.findAll((el) => el.getAttribute("id") === "tc-scope-barrel-metal"),
    ).toHaveLength(1);
    expect(
      scopeEl?.findAll((el) => el.getAttribute("id") === "tc-scope-inner-tunnel"),
    ).toHaveLength(1);
    expect(scopeEl?.findAll((el) => el.getAttribute("id") === "tc-scope-eye-relief")).toHaveLength(
      1,
    );
    expect(scopeEl?.findAll((el) => el.getAttribute("id") === "tc-scope-ar-coating")).toHaveLength(
      1,
    );
    expect(scopeEl?.findAll((el) => el.getAttribute("id") === "tc-scope-glass-glare")).toHaveLength(
      1,
    );
    expect(
      scopeEl?.findAll((el) => el.getAttribute("id") === "tc-scope-lens-sheen-warm"),
    ).toHaveLength(1);
    expect(crosshair?.style["display"]).toBe("none");

    // 5-tier weapon rarity pips, dynamic slots, katana SVG & molotov throwable
    const pipsEl = root.findAll((el) => el.dataset["hudField"] === "weapon-rarity-pips")[0];
    expect(pipsEl?.textContent).toBe("♦♦♦");
    expect(pipsEl?.dataset["rarityTier"]).toBe("3");
    const slots = root.findAll((el) => el.dataset["weaponSlot"] !== undefined);
    expect(slots.map((s) => s.dataset["weaponSlot"])).toEqual([
      "mk110-sniper",
      "casull-revolver",
      "thumper-gl",
    ]);
    const meleeSvgSlot = root.findAll((el) => el.dataset["hudField"] === "melee-svg-slot")[0];
    expect(
      meleeSvgSlot?.findAll((el) => el.getAttribute("data-melee-icon") === "katana"),
    ).toHaveLength(1);
    const grenadeEl = root.findAll((el) => el.dataset["hudField"] === "grenades")[0];
    expect(grenadeEl?.textContent).toContain("MOLOTOV ×2");

    // Status chips
    expect(
      root
        .findAll((el) => el.dataset["hudField"] === "snared-chip")[0]
        ?.classList.contains("visible"),
    ).toBe(true);
    expect(
      root
        .findAll((el) => el.dataset["hudField"] === "crouch-chip")[0]
        ?.classList.contains("visible"),
    ).toBe(true);
    expect(
      root
        .findAll((el) => el.dataset["hudField"] === "fuel-can-chip")[0]
        ?.classList.contains("visible"),
    ).toBe(true);

    // Compass POIs + Sludge Eye Dial + Church Wave Badge
    const visiblePois = root
      .findAll((el) => el.dataset["hudField"] === "compass-poi")
      .filter((el) => el.classList.contains("visible"));
    expect(visiblePois).toHaveLength(3);
    expect(visiblePois[0]?.dataset["poiKind"]).toBe("vehicle");
    expect(visiblePois[2]?.dataset["poiKind"]).toBe("purple-drop");

    const eyeDial = root.findAll((el) => el.dataset["hudField"] === "sludge-eye-dial")[0];
    // Hidden while MK110 Sniper Scope is active so it never overlaps the scope bezel
    expect(eyeDial?.classList.contains("visible")).toBe(false);

    const churchWave = root.findAll((el) => el.dataset["hudField"] === "church-wave")[0];
    expect(churchWave?.classList.contains("visible")).toBe(true);
    expect(churchWave?.textContent).toBe("CHURCH SIEGE • WAVE 2 / 3");

    // Repair Skill-Check Bar active suppresses Fortification Cycle Strip so the two bars never overlap
    const scEl = root.findAll((el) => el.dataset["hudField"] === "repair-skill-check")[0];
    expect(scEl?.classList.contains("visible")).toBe(true);
    expect(scEl?.classList.contains("success")).toBe(true);
    expect(scEl?.textContent).toContain("SPACE");

    const fortEl = root.findAll((el) => el.dataset["hudField"] === "fort-cycle-strip")[0];
    expect(fortEl?.classList.contains("visible")).toBe(false);

    // Unscoping restores crosshair + active Sludge Eye dial; clearing skill-check shows fort strip
    hud.update(
      createSnapshot({
        mode: "playing",
        activeWeapon: "mk110-sniper",
        equippedMelee: "fire-axe",
        adsBlend: 0.1,
        sludgeEyePhase: "cataclysm",
        sludgeEyeTimerSec: 12,
        cataclysmStormActive: true,
        inputMode: "xbox",
        repairSkillCheck: {
          active: false,
          cursor: 0.2,
          zoneStart: 0.4,
          zoneEnd: 0.6,
          failedFlashSec: 0,
          successFlashSec: 0,
        },
        nearbyUnbuiltFortKind: "mortar",
        nearbyUnbuiltFortCost: 2,
      }),
    );
    expect(scopeEl?.classList.contains("visible")).toBe(false);
    expect(crosshair?.style["display"]).toBe("block");
    expect(eyeDial?.classList.contains("visible")).toBe(true);
    expect(eyeDial?.classList.contains("cataclysm")).toBe(true);
    expect(eyeDial?.textContent).toContain("CATACLYSM • 12s");
    expect(fortEl?.classList.contains("visible")).toBe(true);
    expect(fortEl?.textContent).toContain("2 PARTS");
    const mortarChip = fortEl?.findAll((el) => el.dataset["fortKind"] === "mortar")[0];
    expect(mortarChip?.classList.contains("active")).toBe(true);
    expect(fortEl?.findAll((el) => el.dataset["xboxGlyph"] === "Y")).toHaveLength(1);
    expect(
      meleeSvgSlot?.findAll((el) => el.getAttribute("data-melee-icon") === "fire-axe"),
    ).toHaveLength(1);

    // Active skill-check in Xbox mode shows TAP A + fail flash and suppresses fort strip
    hud.update(
      createSnapshot({
        mode: "playing",
        activeWeapon: "mk110-sniper",
        equippedMelee: "fire-axe",
        adsBlend: 0.1,
        inputMode: "xbox",
        repairSkillCheck: {
          active: true,
          cursor: 0.2,
          zoneStart: 0.4,
          zoneEnd: 0.6,
          failedFlashSec: 0.3,
          successFlashSec: 0,
        },
        nearbyUnbuiltFortKind: "saw-trap",
      }),
    );
    expect(scEl?.classList.contains("visible")).toBe(true);
    expect(scEl?.classList.contains("fail")).toBe(true);
    expect(scEl?.textContent).toContain("TAP A");
    expect(fortEl?.classList.contains("visible")).toBe(false);

    hud.dispose();
  });

  it("adapts Vehicle HUD for Thunder & Ambulance #274, Pause volume/subtitle controls, Victory XP/Sludgite/Debrief & zero DOM churn on downed prompt ticks", () => {
    const { root, actions, hud } = createHarness();

    // 1. Adaptive Vehicle HUD: Thunder & Ambulance #274 + Crew + Clingers + 1P/3P Cam
    hud.update(
      createSnapshot({
        mode: "playing",
        inVehicle: true,
        vehicleKind: "thunder",
        vehicleCameraMode: "cab",
        vehicleClingerCount: 2,
        vehicleEmpCooldownSec: 0,
        inputMode: "keyboard-mouse",
      }),
    );
    const vehTitle = root.findAll((el) => el.dataset["hudField"] === "vehicle-title")[0];
    const vehCrew = root.findAll((el) => el.dataset["hudField"] === "vehicle-crew")[0];
    const vehClinger = root.findAll((el) => el.dataset["hudField"] === "vehicle-clingers")[0];
    const empPill = root.findAll((el) => el.dataset["hudField"] === "emp-pill")[0];
    const vehControls = root.findAll((el) => el.dataset["hudField"] === "vehicle-controls")[0];
    expect(vehTitle?.textContent).toBe("THUNDER PYRO PICKUP");
    expect(vehCrew?.textContent).toBe("DRIVER • 3 CREW • 1P");
    expect(vehClinger?.classList.contains("visible")).toBe(true);
    expect(vehClinger?.textContent).toContain("2 CLINGING");
    expect(empPill?.textContent).toContain("BURN READY");
    expect(vehControls?.textContent).toContain("Flame Bed");
    expect(vehControls?.textContent).toContain("3P Cam");

    hud.update(
      createSnapshot({
        mode: "playing",
        inVehicle: true,
        vehicleKind: "ambulance",
        vehicleCameraMode: "chase",
        vehicleClingerCount: 0,
        vehicleEmpCooldownSec: 4.2,
        inputMode: "xbox",
      }),
    );
    expect(vehTitle?.textContent).toBe("AMBULANCE #274");
    expect(vehCrew?.textContent).toBe("DRIVER • 3 CREW • 3P");
    expect(vehClinger?.classList.contains("visible")).toBe(false);
    expect(empPill?.textContent).toContain("HEAL 5s");
    expect(vehControls?.textContent).toContain("Roof SMG");
    expect(vehControls?.textContent).toContain("D-PAD ↓");
    expect(vehControls?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(0);

    // 2. P3-1 Zero DOM Churn on Downed Prompt reviveProgress ticks
    hud.update(
      createSnapshot({
        mode: "playing",
        downed: true,
        bleedoutSec: 16,
        reviveProgress: 0.2,
        hasSludgeSeed: true,
        inputMode: "xbox",
      }),
    );
    const downedPrompt = root.findAll((el) => el.dataset["hudField"] === "downed-prompt")[0];
    const textSpanBefore = downedPrompt?.children[0];
    const badgeSpanBefore = downedPrompt?.children[1];
    const glyphBefore = badgeSpanBefore?.children[0];
    hud.update(
      createSnapshot({
        mode: "playing",
        downed: true,
        bleedoutSec: 15,
        reviveProgress: 0.75,
        hasSludgeSeed: true,
        inputMode: "xbox",
      }),
    );
    expect(downedPrompt?.children[0]).toBe(textSpanBefore);
    expect(downedPrompt?.children[1]).toBe(badgeSpanBefore);
    expect(badgeSpanBefore?.children[0]).toBe(glyphBefore);
    expect(textSpanBefore?.textContent).toContain("75%");

    // 3. Subtitles disabled hides radio banner
    hud.update(
      createSnapshot({
        mode: "playing",
        subtitlesEnabled: false,
        radio: { speaker: "LEON", text: "Hold the ridge!", remainingSec: 3 },
      }),
    );
    const radioEl = root.findAll((el) => el.dataset["hudField"] === "radio")[0];
    expect(radioEl?.classList.contains("visible")).toBe(false);

    // 4. Pause Menu SFX / Music / Voice Volumes + Subtitles Toggle
    hud.update(
      createSnapshot({
        mode: "playing",
        isPaused: true,
        sfxVolume: 0.8,
        musicVolume: 0.5,
        voiceVolume: 0.9,
        subtitlesEnabled: false,
        focusIndex: 7,
      }),
    );
    const sfxBtn = root.findAll((el) => el.dataset["pauseAction"] === "adjust-sfx")[0];
    const musicBtn = root.findAll((el) => el.dataset["pauseAction"] === "adjust-music")[0];
    const voiceBtn = root.findAll((el) => el.dataset["pauseAction"] === "adjust-voice")[0];
    const subBtn = root.findAll((el) => el.dataset["pauseAction"] === "toggle-subtitles")[0];
    expect(sfxBtn?.classList.contains("tc-focus-ring")).toBe(true);
    expect(root.findAll((el) => el.dataset["pauseSetting"] === "sfx-volume")[0]?.textContent).toBe(
      "80%",
    );
    expect(
      root.findAll((el) => el.dataset["pauseSetting"] === "music-volume")[0]?.textContent,
    ).toBe("50%");
    expect(
      root.findAll((el) => el.dataset["pauseSetting"] === "voice-volume")[0]?.textContent,
    ).toBe("90%");
    expect(root.findAll((el) => el.dataset["pauseSetting"] === "subtitles")[0]?.textContent).toBe(
      "OFF",
    );
    sfxBtn?.clickPrimary();
    musicBtn?.clickPrimary();
    voiceBtn?.clickPrimary();
    subBtn?.clickPrimary();
    expect(actions.onAdjustVolume).toHaveBeenCalledWith("sfx", 0.1);
    expect(actions.onAdjustVolume).toHaveBeenCalledWith("music", 0.1);
    expect(actions.onAdjustVolume).toHaveBeenCalledWith("voice", 0.1);
    expect(actions.onToggleSubtitles).toHaveBeenCalledTimes(1);

    // 5. Victory Earned XP, Sludgite & 4-Squad Debrief Table
    hud.update(
      createSnapshot({
        mode: "victory",
        score: 5200,
        rank: "S",
        lastEarnedXp: 420,
        lastEarnedSludgite: 85,
        squadDebrief: [
          { name: "Walter", classId: "strike", isPlayer: true, kills: 64, revives: 2 },
          { name: "Ruby", classId: "operator", isPlayer: false, kills: 31, revives: 1 },
          { name: "Astrid", classId: "medic", isPlayer: false, kills: 22, revives: 4 },
          { name: "Cato", classId: "defender", isPlayer: false, kills: 29, revives: 1 },
        ],
      }),
    );
    expect(root.findAll((el) => el.dataset["gameoverField"] === "earned-xp")[0]?.textContent).toBe(
      "+420 CLASS XP",
    );
    expect(
      root.findAll((el) => el.dataset["gameoverField"] === "earned-sludgite")[0]?.textContent,
    ).toBe("+85 ◆ SLUDGITE");
    const debriefGrid = root.findAll((el) => el.dataset["gameoverField"] === "squad-debrief")[0];
    expect(debriefGrid?.classList.contains("visible")).toBe(true);
    const debriefRows = debriefGrid?.findAll((el) => el.dataset["debriefRow"] !== undefined) ?? [];
    expect(debriefRows).toHaveLength(4);
    expect(debriefRows[0]?.classList.contains("player")).toBe(true);
    expect(debriefRows[0]?.textContent).toContain("YOU • Walter");
    expect(debriefRows[0]?.textContent).toContain("64 KILLS • 2 REV");
    expect(debriefRows[2]?.textContent).toContain("Astrid");
    expect(debriefRows[2]?.textContent).toContain("22 KILLS • 4 REV");

    hud.dispose();
  });

  it("hides Sludge Eye when dormant or scoped, keeps KBM hold-to-exit ring Xbox-glyph-free, and hides fortCycleStrip during repair skill checks", () => {
    const { root, hud } = createHarness();
    const eyeDial = root.findAll((el) => el.dataset["hudField"] === "sludge-eye-dial")[0];
    const promptPill = root.findAll((el) => el.dataset["hudField"] === "prompt")[0];
    const badgeSlot = promptPill?.findAll((el) => el.classList.contains("tc-prompt-badge-slot"))[0];
    const fortEl = root.findAll((el) => el.dataset["hudField"] === "fort-cycle-strip")[0];
    const scEl = root.findAll((el) => el.dataset["hudField"] === "repair-skill-check")[0];

    // 1. Dormant Sludge Eye stays hidden on OP 01/OP 02
    hud.update(
      createSnapshot({
        mode: "playing",
        activeWeapon: "assault-rifle",
        adsBlend: 0,
        sludgeEyePhase: "dormant",
        sludgeEyeTimerSec: 0,
        inputMode: "keyboard-mouse",
      }),
    );
    expect(eyeDial?.classList.contains("visible")).toBe(false);

    // 2. Active Sludge Eye shows when unscoped, hides immediately when MK110 Sniper Scope opens
    hud.update(
      createSnapshot({
        mode: "playing",
        activeWeapon: "mk110-sniper",
        adsBlend: 0.2,
        sludgeEyePhase: "watching",
        sludgeEyeTimerSec: 18,
        inputMode: "keyboard-mouse",
      }),
    );
    expect(eyeDial?.classList.contains("visible")).toBe(true);

    hud.update(
      createSnapshot({
        mode: "playing",
        activeWeapon: "mk110-sniper",
        adsBlend: 0.92,
        sludgeEyePhase: "watching",
        sludgeEyeTimerSec: 18,
        inputMode: "keyboard-mouse",
      }),
    );
    expect(eyeDial?.classList.contains("visible")).toBe(false);

    // 3. KBM Hold-to-Exit ring renders crisp KBM 'R' keycap with 0 Xbox glyphs; Xbox renders X SVG with 0 PC keycaps
    hud.update(
      createSnapshot({
        mode: "playing",
        inVehicle: true,
        vehicleKind: "thunder",
        inputMode: "keyboard-mouse",
        prompt: { kind: "exit-vehicle", label: "HOLD TO EXIT THUNDER" },
        interactHoldKind: "exit-vehicle",
        interactHoldDurationSec: 0.4,
        interactHoldProgress: 0.35,
      }),
    );
    expect(promptPill?.classList.contains("visible")).toBe(true);
    expect(badgeSlot?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)).toHaveLength(0);
    const kbmKeycaps = badgeSlot?.findAll((el) => el.dataset["keycap"] === "true") ?? [];
    expect(kbmKeycaps).toHaveLength(1);
    expect(kbmKeycaps[0]?.textContent).toBe("R");

    hud.update(
      createSnapshot({
        mode: "playing",
        inVehicle: true,
        vehicleKind: "thunder",
        inputMode: "xbox",
        prompt: { kind: "exit-vehicle", label: "HOLD TO EXIT THUNDER" },
        interactHoldKind: "exit-vehicle",
        interactHoldDurationSec: 0.4,
        interactHoldProgress: 0.35,
      }),
    );
    expect(badgeSlot?.findAll((el) => el.dataset["xboxGlyph"] === "X")).toHaveLength(1);
    expect(badgeSlot?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(0);

    // 4. fortCycleStrip hides whenever repairSkillCheck.active is true and returns when inactive
    hud.update(
      createSnapshot({
        mode: "playing",
        inVehicle: false,
        inputMode: "keyboard-mouse",
        nearbyUnbuiltFortKind: "auto-turret",
        nearbyUnbuiltFortCost: 1,
        repairSkillCheck: {
          active: true,
          cursor: 0.45,
          zoneStart: 0.42,
          zoneEnd: 0.62,
          failedFlashSec: 0,
          successFlashSec: 0,
        },
      }),
    );
    expect(scEl?.classList.contains("visible")).toBe(true);
    expect(fortEl?.classList.contains("visible")).toBe(false);

    hud.update(
      createSnapshot({
        mode: "playing",
        inVehicle: false,
        inputMode: "keyboard-mouse",
        nearbyUnbuiltFortKind: "auto-turret",
        nearbyUnbuiltFortCost: 1,
        repairSkillCheck: {
          active: false,
          cursor: 0,
          zoneStart: 0.42,
          zoneEnd: 0.62,
          failedFlashSec: 0,
          successFlashSec: 0,
        },
      }),
    );
    expect(scEl?.classList.contains("visible")).toBe(false);
    expect(fortEl?.classList.contains("visible")).toBe(true);

    hud.dispose();
  });

  it("renders Common tier-0 weapons in crisp white (#F4F7FA, hidden pips), 5th PERSONALIZATION Barracks tab with zero backdrop-filter, and Sludge Cocoon countdown (U3/U7/U8)", () => {
    const { doc, root, hud, actions } = createHarness();
    const styleEl = doc.head.children[0];
    expect(styleEl).toBeDefined();
    expect(styleEl?.textContent).not.toContain("backdrop-filter");

    // 1. Common tier-0 active weapon renders crisp #F4F7FA white (never emerald #2CE66D) with hidden pips
    hud.update(
      createSnapshot({
        mode: "playing",
        activeWeapon: "assault-rifle",
        weaponTiers: { "assault-rifle": 0 },
      }),
    );
    const arSlot = root.findAll((el) => el.dataset["weaponSlot"] === "assault-rifle")[0];
    const pipsEl = root.findAll((el) => el.dataset["hudField"] === "weapon-rarity-pips")[0];
    expect(arSlot?.style["color"]).toBe("#F4F7FA");
    expect(pipsEl?.style["display"]).toBe("none");
    expect(pipsEl?.textContent).toBe("");

    // Uncommon tier-1 differentiates clearly in emerald #2CE66D with 1 pip
    hud.update(
      createSnapshot({
        mode: "playing",
        activeWeapon: "assault-rifle",
        weaponTiers: { "assault-rifle": 1 },
      }),
    );
    expect(arSlot?.style["color"]).toBe("#2CE66D");
    expect(pipsEl?.style["display"]).toBe("");
    expect(pipsEl?.textContent).toBe("♦");

    // 2. 5th PERSONALIZATION Barracks tab renders 3 customization rows + live preview and dispatches selection
    hud.update(
      createSnapshot({
        mode: "hub",
        hubModal: "barracks",
        barracksTab: "personalization",
        personalization: {
          visorAccent: "crimson-ops",
          squadPatch: "v8-turbo",
          vehicleLivery: "midnight-ops",
        },
      }),
    );
    const persTabBtn = root.findAll((el) => el.dataset["barracksTab"] === "personalization")[0];
    const persPanel = root.findAll((el) => el.dataset["barracksPanel"] === "personalization")[0];
    const persPreview = root.findAll(
      (el) => el.dataset["barracksField"] === "personalization-preview",
    )[0];
    expect(persTabBtn?.textContent).toBe("PERSONALIZATION");
    expect(persTabBtn?.classList.contains("active")).toBe(true);
    expect(persPanel?.classList.contains("visible")).toBe(true);
    expect(persPreview?.textContent).toContain("CRIMSON OPS");
    expect(persPreview?.textContent).toContain("V8 TURBO");
    expect(persPreview?.textContent).toContain("MIDNIGHT OPS");

    const limeBtn = root.findAll(
      (el) =>
        el.dataset["personalizationSlot"] === "visorAccent" &&
        el.dataset["personalizationValue"] === "toxic-lime",
    )[0];
    limeBtn?.clickPrimary();
    expect(actions.onSelectPersonalization).toHaveBeenCalledWith({ visorAccent: "toxic-lime" });

    // 3. Player Sludge Cocoon downed overlay displays rescue countdown cleanly
    hud.update(
      createSnapshot({
        mode: "playing",
        hubModal: "none",
        downed: true,
        cocooned: true,
        cocoonSec: 4.3,
        bleedoutSec: 0,
      }),
    );
    const downedPrompt = root.findAll((el) => el.dataset["hudField"] === "downed-prompt")[0];
    const downedOverlay = root.findAll((el) => el.classList.contains("tc-downed-overlay"))[0];
    expect(downedOverlay?.textContent).toContain("SLUDGE COCOON");
    expect(downedOverlay?.textContent).not.toContain("BLEEDING OUT");
    expect(downedOverlay?.textContent).toContain("5s");
    expect(downedPrompt?.textContent).toBe("SQUAD IS CUTTING YOU FREE");
    // The tar vignette closes in even when the contamination meter reads zero
    const tar = root.findAll((el) => el.dataset["hudField"] === "sludge-vignette")[0];
    expect(tar?.style["display"]).toBe("block");

    hud.dispose();
  });

  it("toggles .ads-holo on the crosshair to hide the redundant 2D center dot during M4 & Shotgun ADS and restores it at hip-fire and in vehicle mode", () => {
    const { doc, root, hud } = createHarness();
    const styleText = doc.head.children[0]?.textContent ?? "";
    expect(styleText).toContain(".tc-crosshair.ads-holo .tc-ch-dot");

    const crosshair = root.findAll((el) => el.dataset["hudField"] === "crosshair")[0];
    expect(crosshair).toBeDefined();

    // Hip-fire M4: no .ads, no .ads-holo
    hud.update(createSnapshot({ mode: "playing", activeWeapon: "assault-rifle", adsBlend: 0 }));
    expect(crosshair?.classList.contains("ads")).toBe(false);
    expect(crosshair?.classList.contains("ads-holo")).toBe(false);

    // Partial ADS below holo cutover (adsBlend = 0.4): .ads active, .ads-holo not yet active
    hud.update(createSnapshot({ mode: "playing", activeWeapon: "assault-rifle", adsBlend: 0.4 }));
    expect(crosshair?.classList.contains("ads")).toBe(true);
    expect(crosshair?.classList.contains("ads-holo")).toBe(false);

    // Active M4 ADS (adsBlend = 0.85): .ads-holo hides redundant 2D center dot
    hud.update(createSnapshot({ mode: "playing", activeWeapon: "assault-rifle", adsBlend: 0.85 }));
    expect(crosshair?.classList.contains("ads")).toBe(true);
    expect(crosshair?.classList.contains("ads-holo")).toBe(true);

    // Active Holo Shotgun ADS (adsBlend = 1.0): .ads-holo hides redundant 2D center dot
    hud.update(createSnapshot({ mode: "playing", activeWeapon: "holo-shotgun", adsBlend: 1.0 }));
    expect(crosshair?.classList.contains("ads")).toBe(true);
    expect(crosshair?.classList.contains("ads-holo")).toBe(true);
    expect(crosshair?.classList.contains("reticle-shotgun")).toBe(true);

    // Returning to Shotgun hip-fire restores 2D center dot
    hud.update(createSnapshot({ mode: "playing", activeWeapon: "holo-shotgun", adsBlend: 0 }));
    expect(crosshair?.classList.contains("ads")).toBe(false);
    expect(crosshair?.classList.contains("ads-holo")).toBe(false);

    // Vehicle mode never sets .ads-holo
    hud.update(
      createSnapshot({
        mode: "playing",
        inVehicle: true,
        activeWeapon: "assault-rifle",
        adsBlend: 1.0,
      }),
    );
    expect(crosshair?.classList.contains("vehicle")).toBe(true);
    expect(crosshair?.classList.contains("ads-holo")).toBe(false);

    hud.dispose();
  });
});
