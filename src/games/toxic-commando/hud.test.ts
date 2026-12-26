import { describe, expect, it, vi } from "vitest";
import { CLASS_ORDER, WEAPON_ORDER } from "./constants.ts";
import { formatBearingLabel, formatMissionTime, ToxicCommandoHud } from "./hud.ts";
import { ToxicCommandoSimulation } from "./simulation.ts";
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

type FakeEventListener = (e: { stopPropagation: () => void }) => void;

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

  dispatch(event: string): void {
    for (const fn of [...(this.listeners.get(event) ?? [])]) {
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
  readonly [K in keyof ToxicHudActions]: ReturnType<typeof vi.fn>;
};

const DEFAULT_PROGRESS: PersistentProgress = {
  bestScore: 3450,
  bestRank: "A",
  totalKills: 128,
  missionsCompleted: 3,
  selectedClass: "strike",
};

function createMockActions(): MockHudActions {
  return {
    onSelectClass: vi.fn(),
    onResume: vi.fn(),
    onRestart: vi.fn(),
    onReturnToTitle: vi.fn(),
    onReturnToLauncher: vi.fn(),
  };
}

function createHarness(sim?: ToxicCommandoSimulation): {
  doc: FakeDocument;
  container: FakeElement;
  root: FakeElement;
  actions: MockHudActions;
  sim: ToxicCommandoSimulation;
  hud: ToxicCommandoHud;
} {
  const doc = new FakeDocument();
  const container = doc.createElement("div");
  doc.body.appendChild(container);
  const actions = createMockActions();
  const activeSim = sim ?? new ToxicCommandoSimulation("strike", 42);
  const hud = new ToxicCommandoHud(container as unknown as HTMLElement, actions);
  const root = container.children[0];
  if (!root) {
    throw new Error("Expected HUD root element to be mounted");
  }
  return { doc, container, root, actions, sim: activeSim, hud };
}

describe("ToxicCommandoHud helpers", () => {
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

describe("ToxicCommandoHud headless & lifecycle safety", () => {
  it("handles bare and gameContracts-style fake containers cleanly without throwing", () => {
    const actions = createMockActions();
    const sim = new ToxicCommandoSimulation("strike", 7);
    const snap = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);

    const noDocContainer = {} as unknown as HTMLElement;
    const hudA = new ToxicCommandoHud(noDocContainer, actions);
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
    const hudB = new ToxicCommandoHud(stubDocContainer, actions);
    expect(() => {
      hudB.resize(1920, 1080);
      hudB.update({ ...snap, inputMode: "xbox" });
      hudB.dispose();
    }).not.toThrow();
  });

  it("never injects backdrop-filter CSS, scales cleanly, and removes DOM + listeners on dispose()", () => {
    const { doc, container, root, actions, hud, sim } = createHarness();
    const styleEl = doc.head.children[0];
    expect(styleEl).toBeDefined();
    expect(styleEl?.textContent).not.toContain("backdrop-filter");

    hud.resize(1920, 1080);
    expect(root.style["transform"]).toContain("scale(1.5)");

    hud.resize(100, 100);
    expect(root.style["transform"]).toContain("scale(0.25)");

    // Non-finite resize dimensions fall back safely to logical 1280x720 (scale 1)
    hud.resize(Number.NaN, Number.NaN);
    expect(root.style["transform"]).toContain("scale(1)");
    expect(root.style["transform"]).not.toContain("NaN");

    hud.resize(Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY);
    expect(root.style["transform"]).toContain("scale(1)");

    const classCard = root.findAll((el) => el.dataset["classOption"] === "strike")[0];
    expect(classCard).toBeDefined();

    hud.dispose();
    hud.dispose();
    expect(container.children).toHaveLength(0);
    expect(doc.head.children).toHaveLength(0);

    // Clicking a detached button after dispose must not invoke callbacks
    classCard?.dispatch("click");
    expect(actions.onSelectClass).not.toHaveBeenCalled();

    // Post-dispose resize/update safely no-op
    expect(() => {
      hud.resize(1280, 720);
      hud.update(sim.getHudSnapshot(false, "xbox", DEFAULT_PROGRESS, 0));
    }).not.toThrow();
  });
});

describe("ToxicCommandoHud Title, Gameplay, Vehicle, Boss, Pause & End Overlays", () => {
  it("renders title screen with 4 classes, invokes callbacks, updates focus rings & switches KBM vs Xbox hints", () => {
    const { root, actions, sim, hud } = createHarness();
    const titleSnap = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);

    hud.update(titleSnap);
    const titleOverlay = root.findAll((el) => el.dataset["overlay"] === "title")[0];
    expect(titleOverlay?.classList.contains("visible")).toBe(true);
    expect(root.dataset["inputMode"]).toBe("keyboard-mouse");

    const bestBadge = root.findAll((el) => el.dataset["titleField"] === "best-badge")[0];
    expect(bestBadge?.textContent).toContain("3450");
    expect(bestBadge?.textContent).toContain("RANK A");

    const classCards = root.findAll((el) => el.dataset["classOption"] !== undefined);
    expect(classCards).toHaveLength(CLASS_ORDER.length);
    for (const classId of CLASS_ORDER) {
      const card = classCards.find((c) => c.dataset["classOption"] === classId);
      card?.dispatch("click");
      expect(actions.onSelectClass).toHaveBeenCalledWith(classId);
    }

    // Title overlay keeps focus purely on the 4 class cards (no Deploy/Launcher buttons)
    expect(root.findAll((el) => el.dataset["titleAction"] !== undefined)).toHaveLength(0);
    const strikeCard = classCards.find((c) => c.dataset["classOption"] === "strike");
    expect(strikeCard?.classList.contains("tc-focus-ring")).toBe(true);

    const hintsEl = root.findAll((el) => el.dataset["titleField"] === "hints")[0];
    expect(hintsEl?.findAll((el) => el.dataset["keycap"] === "true").length).toBeGreaterThan(0);
    expect(hintsEl?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)).toHaveLength(0);

    // Switch class in Xbox mode
    hud.update({ ...titleSnap, classId: "medic", focusIndex: 0, inputMode: "xbox" });
    expect(root.dataset["inputMode"]).toBe("xbox");
    const medicCard = classCards.find((c) => c.dataset["classOption"] === "medic");
    expect(medicCard?.classList.contains("selected")).toBe(true);
    expect(medicCard?.classList.contains("tc-focus-ring")).toBe(true);
    expect(hintsEl?.findAll((el) => el.dataset["xboxGlyph"] !== undefined).length).toBeGreaterThan(
      0,
    );
    expect(hintsEl?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(0);

    hud.dispose();
  });

  it("renders On-Foot HUD: objective, compass, radio clearing, vitals, reload, crosshair, hitmarker & prompt", () => {
    const { root, sim, hud } = createHarness();
    sim.startMission("medic");
    const baseSnap = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);

    const activeSnap: ToxicHudSnapshot = {
      ...baseSnap,
      hp: 30,
      maxHp: 125,
      sludgeContamination: 55,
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
      prompt: { kind: "enter-vehicle", label: "ENTER MAVERICK 4x4" },
      radio: { speaker: "LEON DORSEY", text: "Purge those nests!", remainingSec: 4 },
    };

    hud.update(activeSnap);

    const playingRoot = root.findAll((el) => el.dataset["hudRoot"] === "playing")[0];
    expect(playingRoot?.classList.contains("visible")).toBe(true);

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
    expect(promptPill?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(1);
    expect(promptPill?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)).toHaveLength(0);

    // Clear radio/toast, switch to Xbox prompt, activate skill, and clear prompt
    hud.update({
      ...activeSnap,
      inputMode: "xbox",
      radio: null,
      skillActiveSec: 8.2,
      skillCooldownSec: 0,
      sludgeContamination: 0,
      damageFlashSec: 0,
      hitMarkerSec: 0,
      prompt: { kind: "winch-gate", label: "HOLD WINCH TO RIP BLAST GATE" },
    });
    expect(radioEl?.classList.contains("visible")).toBe(false);
    expect(radioEl?.textContent).toBe("");
    expect(skillPill?.classList.contains("active")).toBe(true);
    expect(skillPill?.textContent).toContain("ACTIVE 9s");
    expect(sludgeMeter?.classList.contains("visible")).toBe(false);
    expect(promptPill?.classList.contains("winch")).toBe(true);
    expect(promptPill?.findAll((el) => el.dataset["xboxGlyph"] === "LT")).toHaveLength(1);
    expect(grenadePill?.textContent).toContain("FRAG ×2");
    expect(grenadePill?.findAll((el) => el.dataset["xboxGlyph"] === "LB")).toHaveLength(1);
    expect(grenadePill?.findAll((el) => el.dataset["xboxGlyph"] === "DPAD")).toHaveLength(0);
    expect(grenadePill?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(0);

    hud.update({ ...activeSnap, prompt: null });
    expect(promptPill?.classList.contains("visible")).toBe(false);

    hud.dispose();
  });

  it("switches smoothly between On-Foot HUD and Maverick 4x4 Vehicle HUD", () => {
    const { root, sim, hud } = createHarness();
    sim.startMission("operator");
    sim.setInVehicle(true);
    const baseVehSnap = sim.getHudSnapshot(false, "xbox", DEFAULT_PROGRESS, 0);

    const drivingSnap: ToxicHudSnapshot = {
      ...baseVehSnap,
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
    };

    hud.update(drivingSnap);

    const onFootVitals = root.findAll((el) => el.dataset["hudField"] === "onfoot-vitals")[0];
    const vehicleHud = root.findAll((el) => el.dataset["hudField"] === "vehicle-hud")[0];
    const onFootWeapons = root.findAll((el) => el.dataset["hudField"] === "onfoot-weapons")[0];
    const turretPanel = root.findAll((el) => el.dataset["hudField"] === "turret-panel")[0];
    const speedEl = root.findAll((el) => el.dataset["hudField"] === "vehicle-speed")[0];
    const mudBadge = root.findAll((el) => el.dataset["hudField"] === "mud-badge")[0];
    const winchPill = root.findAll((el) => el.dataset["hudField"] === "winch-pill")[0];
    const empPill = root.findAll((el) => el.dataset["hudField"] === "emp-pill")[0];

    expect(onFootVitals?.classList.contains("hidden")).toBe(true);
    expect(vehicleHud?.classList.contains("visible")).toBe(true);
    expect(onFootWeapons?.classList.contains("hidden")).toBe(true);
    expect(turretPanel?.classList.contains("visible")).toBe(true);
    expect(speedEl?.textContent).toBe("54 KPH");
    expect(mudBadge?.classList.contains("visible")).toBe(true);
    expect(winchPill?.classList.contains("active")).toBe(true);
    expect(winchPill?.textContent).toContain("WINCHING");
    expect(winchPill?.findAll((el) => el.dataset["xboxGlyph"] === "LT")).toHaveLength(1);
    expect(empPill?.textContent).toContain("EMP 5s");

    // Exit mud, release winch, EMP ready, KBM mode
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

    hud.dispose();
  });

  it("displays Slob Boss health bar during boss stage and Extraction holdout bar during extraction", () => {
    const { root, sim, hud } = createHarness();
    sim.startMission("strike");
    sim.spawnSlobBossAt(0, 70);
    const bossSnap = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);

    hud.update(bossSnap);
    const bossBar = root.findAll((el) => el.dataset["hudField"] === "boss-bar")[0];
    const extractBar = root.findAll((el) => el.dataset["hudField"] === "extraction-bar")[0];
    expect(bossBar?.classList.contains("visible")).toBe(true);
    expect(bossBar?.textContent).toContain("1800 / 1800");
    expect(extractBar?.classList.contains("visible")).toBe(false);

    sim.triggerExtractionPhase();
    const extSnap = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    hud.update({ ...extSnap, extractionRemainingSec: 18.2, extractionInside: true });
    expect(bossBar?.classList.contains("visible")).toBe(false);
    expect(extractBar?.classList.contains("visible")).toBe(true);
    expect(extractBar?.textContent).toContain("19s");
    expect(extractBar?.textContent).toContain("HOLDING HELIPAD");

    hud.update({ ...extSnap, extractionRemainingSec: 18.2, extractionInside: false });
    expect(extractBar?.textContent).toContain("ENTER HELIPAD RING!");

    hud.dispose();
  });

  it("renders Pause overlay with strict KBM vs Xbox control & tip cards and dispatches button actions", () => {
    const { root, actions, sim, hud } = createHarness();
    sim.startMission("defender");
    const pausedKbm = sim.getHudSnapshot(true, "keyboard-mouse", DEFAULT_PROGRESS, 0);

    hud.update(pausedKbm);
    const pauseOverlay = root.findAll((el) => el.dataset["overlay"] === "paused")[0];
    const crosshair = root.findAll((el) => el.dataset["hudField"] === "crosshair")[0];
    const ctrlCard = root.findAll((el) => el.dataset["pauseControlsCard"] === "true")[0];
    const tipsCard = root.findAll((el) => el.dataset["pauseTipsCard"] === "true")[0];

    expect(pauseOverlay?.classList.contains("visible")).toBe(true);
    expect(crosshair?.style["display"]).toBe("none");

    const ctrlList = ctrlCard?.findAll((el) => el.dataset["inputMode"] !== undefined)[0];
    expect(ctrlList?.dataset["inputMode"]).toBe("keyboard-mouse");
    expect(ctrlCard?.findAll((el) => el.dataset["keycap"] === "true").length).toBeGreaterThan(10);
    expect(ctrlCard?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)).toHaveLength(0);
    expect(tipsCard?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)).toHaveLength(0);

    const kbmRows = ctrlCard?.findAll((el) => el.classList.contains("tc-ctrl-row")) ?? [];
    const kbmGrenadeRow = kbmRows.find((r) => r.textContent.includes("Throw Frag Grenade"));
    expect(
      kbmGrenadeRow?.findAll((el) => el.dataset["keycap"] === "true").map((el) => el.textContent),
    ).toEqual(["G", "4"]);

    // Switch to Xbox mode: zero keycaps, many Xbox glyphs
    hud.update({ ...pausedKbm, inputMode: "xbox", focusIndex: 1 });
    expect(ctrlList?.dataset["inputMode"]).toBe("xbox");
    expect(ctrlCard?.findAll((el) => el.dataset["xboxGlyph"] !== undefined).length).toBeGreaterThan(
      10,
    );
    expect(ctrlCard?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(0);
    expect(ctrlCard?.findAll((el) => el.dataset["xboxGlyph"] === "DPAD")).toHaveLength(0);

    const xboxRows = ctrlCard?.findAll((el) => el.classList.contains("tc-ctrl-row")) ?? [];
    const sprintRow = xboxRows.find((r) => r.textContent.includes("Jump / Sprint"));
    expect(sprintRow?.findAll((el) => el.dataset["xboxGlyph"] === "A")).toHaveLength(1);
    expect(sprintRow?.findAll((el) => el.dataset["xboxGlyph"] === "LS")).toHaveLength(1);
    expect(sprintRow?.textContent).toContain("Click");
    expect(sprintRow?.findAll((el) => el.dataset["xboxGlyph"] === "LB")).toHaveLength(0);

    const weaponRow = xboxRows.find((r) => r.textContent.includes("Cycle / Select Weapon"));
    expect(weaponRow?.findAll((el) => el.dataset["xboxGlyph"] === "Y")).toHaveLength(1);
    expect(weaponRow?.findAll((el) => el.dataset["xboxGlyph"] === "DPAD")).toHaveLength(0);

    const grenadeRow = xboxRows.find((r) => r.textContent.includes("Throw Frag Grenade"));
    expect(grenadeRow?.findAll((el) => el.dataset["xboxGlyph"] === "LB")).toHaveLength(1);
    expect(grenadeRow?.findAll((el) => el.dataset["xboxGlyph"] === "DPAD")).toHaveLength(0);

    expect(tipsCard?.findAll((el) => el.dataset["xboxGlyph"] !== undefined).length).toBeGreaterThan(
      3,
    );
    expect(tipsCard?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(0);

    const resumeBtn = root.findAll((el) => el.dataset["pauseAction"] === "resume")[0];
    const restartBtn = root.findAll((el) => el.dataset["pauseAction"] === "restart")[0];
    const launcherBtn = root.findAll((el) => el.dataset["pauseAction"] === "launcher")[0];
    expect(restartBtn?.classList.contains("tc-focus-ring")).toBe(true);
    expect(resumeBtn?.classList.contains("tc-focus-ring")).toBe(false);

    resumeBtn?.dispatch("click");
    restartBtn?.dispatch("click");
    launcherBtn?.dispatch("click");
    expect(actions.onResume).toHaveBeenCalledTimes(1);
    expect(actions.onRestart).toHaveBeenCalledTimes(1);
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(1);

    hud.dispose();
  });

  it("renders Victory and Defeat overlays with rank, stats, callbacks, and zero redundant DOM writes", () => {
    const { root, actions, sim, hud } = createHarness();
    sim.startMission("strike");
    sim.triggerVictory();
    const baseVic = sim.getHudSnapshot(false, "xbox", DEFAULT_PROGRESS, 0);
    const victorySnap: ToxicHudSnapshot = {
      ...baseVic,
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
    };

    hud.update(victorySnap);
    const goOverlay = root.findAll((el) => el.dataset["overlay"] === "gameover")[0];
    const rankEl = root.findAll((el) => el.dataset["gameoverField"] === "rank")[0];
    const scoreEl = root.findAll((el) => el.dataset["gameoverField"] === "score")[0];
    const timeEl = root.findAll((el) => el.dataset["gameoverField"] === "time")[0];
    const roadkillsEl = root.findAll((el) => el.dataset["gameoverField"] === "roadkills")[0];

    expect(goOverlay?.classList.contains("visible")).toBe(true);
    expect(goOverlay?.textContent).toContain("MISSION COMPLETE");
    expect(rankEl?.textContent).toBe("S");
    expect(rankEl?.classList.contains("rank-S")).toBe(true);
    expect(scoreEl?.textContent).toBe("4820 PTS");
    expect(timeEl?.textContent).toBe("03:05");
    expect(roadkillsEl?.textContent).toBe("14");

    // Zero redundant DOM writes when snapshot is unchanged
    if (scoreEl) {
      scoreEl.textContent = "SENTINEL";
    }
    hud.update(victorySnap);
    expect(scoreEl?.textContent).toBe("SENTINEL");

    // Click all 3 game-over actions
    root.findAll((el) => el.dataset["gameoverAction"] === "retry")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["gameoverAction"] === "title")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["gameoverAction"] === "launcher")[0]?.dispatch("click");
    expect(actions.onRestart).toHaveBeenCalledTimes(1);
    expect(actions.onReturnToTitle).toHaveBeenCalledTimes(1);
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
    const launcherBtn = root.findAll((el) => el.dataset["gameoverAction"] === "launcher")[0];
    expect(launcherBtn?.classList.contains("tc-focus-ring")).toBe(true);

    hud.dispose();
  });

  it("avoids DOM node recreation on Maverick speed ticks, camera compass turns, and menu focus changes", () => {
    const { root, sim, hud } = createHarness();

    // 1. Title overlay hint footer preserves child nodes when class/focus change without inputMode change
    const titleSnap = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    hud.update(titleSnap);
    const titleHintsEl = root.findAll((el) => el.dataset["titleField"] === "hints")[0];
    const firstTitleHintNode = titleHintsEl?.children[0];
    expect(firstTitleHintNode).toBeDefined();

    hud.update({ ...titleSnap, classId: "medic", focusIndex: 1 });
    hud.update({ ...titleSnap, classId: "defender", focusIndex: 2 });
    expect(titleHintsEl?.children[0]).toBe(firstTitleHintNode);

    // 2. Maverick speed ticks preserve winch-pill and emp-pill child identity (zero DOM recreation)
    sim.startMission("operator");
    sim.setInVehicle(true);
    const baseVehSnap = sim.getHudSnapshot(false, "xbox", DEFAULT_PROGRESS, 0);
    const drivingSnap: ToxicHudSnapshot = {
      ...baseVehSnap,
      inVehicle: true,
      vehicleSpeedKph: 18,
      vehicleWinchActive: false,
      vehicleWinchAvailable: true,
      vehicleEmpCooldownSec: 0,
      objectiveBearingDeg: 10,
      objectiveDistanceM: 42,
    };
    hud.update(drivingSnap);

    const speedEl = root.findAll((el) => el.dataset["hudField"] === "vehicle-speed")[0];
    const winchPill = root.findAll((el) => el.dataset["hudField"] === "winch-pill")[0];
    const empPill = root.findAll((el) => el.dataset["hudField"] === "emp-pill")[0];
    const winchIconSlot = winchPill?.children[0];
    const winchIconNode = winchIconSlot?.children[0];
    const winchLabelNode = winchPill?.children[1];
    const empIconSlot = empPill?.children[0];
    const empIconNode = empIconSlot?.children[0];
    const empLabelNode = empPill?.children[1];
    expect(winchIconNode).toBeDefined();
    expect(empIconNode).toBeDefined();

    for (const kph of [24, 39, 52, 64]) {
      hud.update({ ...drivingSnap, vehicleSpeedKph: kph });
    }
    expect(speedEl?.textContent).toBe("64 KPH");
    expect(winchPill?.children[0]).toBe(winchIconSlot);
    expect(winchIconSlot?.children[0]).toBe(winchIconNode);
    expect(winchPill?.children[1]).toBe(winchLabelNode);
    expect(empPill?.children[0]).toBe(empIconSlot);
    expect(empIconSlot?.children[0]).toBe(empIconNode);
    expect(empPill?.children[1]).toBe(empLabelNode);

    // Winch/EMP state changes update labels while still preserving icon DOM nodes
    hud.update({
      ...drivingSnap,
      vehicleSpeedKph: 64,
      vehicleWinchActive: true,
      vehicleEmpCooldownSec: 3.4,
    });
    expect(winchLabelNode?.textContent).toBe("WINCHING");
    expect(empLabelNode?.textContent).toBe("EMP 4s");
    expect(winchIconSlot?.children[0]).toBe(winchIconNode);
    expect(empIconSlot?.children[0]).toBe(empIconNode);

    // 3. Compass bearing/distance changes never rewrite static objective title, detail, or stage tag
    const objCard = root.findAll((el) => el.dataset["hudField"] === "objective")[0];
    const stageTagEl = objCard?.findAll((el) => el.classList.contains("tc-stage-tag"))[0];
    const objTitleEl = objCard?.findAll((el) => el.classList.contains("tc-obj-title"))[0];
    const objDetailEl = objCard?.findAll((el) => el.classList.contains("tc-obj-detail"))[0];
    const compassEl = root.findAll((el) => el.dataset["hudField"] === "compass")[0];
    const compassArrowEl = compassEl?.children[0];
    const compassDistEl = compassEl?.children[1];

    expect(stageTagEl).toBeDefined();
    expect(objTitleEl).toBeDefined();
    expect(objDetailEl).toBeDefined();
    if (stageTagEl) stageTagEl.textContent = "SENTINEL_STAGE";
    if (objTitleEl) objTitleEl.textContent = "SENTINEL_TITLE";
    if (objDetailEl) objDetailEl.textContent = "SENTINEL_DETAIL";

    hud.update({ ...drivingSnap, objectiveBearingDeg: 85, objectiveDistanceM: 37 });
    hud.update({ ...drivingSnap, objectiveBearingDeg: -170, objectiveDistanceM: 31 });
    expect(compassArrowEl?.style["transform"]).toBe("rotate(-170deg)");
    expect(compassDistEl?.textContent).toBe("31m BEHIND");
    expect(stageTagEl?.textContent).toBe("SENTINEL_STAGE");
    expect(objTitleEl?.textContent).toBe("SENTINEL_TITLE");
    expect(objDetailEl?.textContent).toBe("SENTINEL_DETAIL");

    // 4. Game-over hint footer preserves child nodes when focusIndex changes without inputMode change
    sim.triggerVictory();
    const goSnap = sim.getHudSnapshot(false, "xbox", DEFAULT_PROGRESS, 0);
    hud.update(goSnap);
    const goHintsEl = root.findAll((el) => el.dataset["gameoverField"] === "hints")[0];
    const firstGoHintNode = goHintsEl?.children[0];
    expect(firstGoHintNode).toBeDefined();

    hud.update({ ...goSnap, focusIndex: 1 });
    hud.update({ ...goSnap, focusIndex: 2 });
    expect(goHintsEl?.children[0]).toBe(firstGoHintNode);

    hud.dispose();
  });

  it("syncs screen-edge blood spatter opacity & cluster variants cleanly with zero redundant DOM writes", () => {
    const { root, sim, hud } = createHarness();
    sim.startMission("strike");
    const baseSnap = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);

    const bloodEl = root.findAll((el) => el.dataset["hudField"] === "blood-spatter")[0];
    expect(bloodEl).toBeDefined();
    const clusters = bloodEl?.findAll((el) => el.getAttribute("data-blood-cluster") !== null) ?? [];
    expect(clusters).toHaveLength(4);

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
    expect(clusters.filter((c) => c.classList.contains("active"))).toHaveLength(0);

    // Light spatter activates 1 cluster selected by seed % 4
    hud.update({ ...baseSnap, screenBloodIntensity: 0.2, screenBloodSeed: 1 });
    expect(Number(bloodEl?.style["opacity"])).toBeGreaterThan(0);
    expect(bloodEl?.dataset["bloodSeed"]).toBe("1");
    expect(clusters.filter((c) => c.classList.contains("active"))).toHaveLength(1);
    expect(clusters[1]?.classList.contains("active")).toBe(true);

    // Unchanged quantized intensity + seed performs zero DOM writes
    if (bloodEl) {
      bloodEl.style["opacity"] = "SENTINEL";
    }
    hud.update({ ...baseSnap, screenBloodIntensity: 0.2, screenBloodSeed: 1 });
    expect(bloodEl?.style["opacity"]).toBe("SENTINEL");

    // Heavy drenched spatter activates all 4 perimeter clusters
    hud.update({ ...baseSnap, screenBloodIntensity: 0.9, screenBloodSeed: 3 });
    expect(Number(bloodEl?.style["opacity"])).toBeGreaterThan(0.7);
    expect(clusters.filter((c) => c.classList.contains("active"))).toHaveLength(4);

    // Pausing hides screen blood spatter cleanly
    hud.update({ ...baseSnap, isPaused: true, screenBloodIntensity: 0.9, screenBloodSeed: 3 });
    expect(bloodEl?.style["opacity"]).toBe("0");
    expect(clusters.filter((c) => c.classList.contains("active"))).toHaveLength(0);

    // Restores when unpaused and clears when returning to title
    hud.update({ ...baseSnap, isPaused: false, screenBloodIntensity: 0.6, screenBloodSeed: 2 });
    expect(Number(bloodEl?.style["opacity"])).toBeGreaterThan(0.4);
    expect(clusters.filter((c) => c.classList.contains("active"))).toHaveLength(3);

    hud.update({ ...baseSnap, mode: "title", screenBloodIntensity: 0.6, screenBloodSeed: 2 });
    expect(bloodEl?.style["opacity"]).toBe("0");
    expect(clusters.filter((c) => c.classList.contains("active"))).toHaveLength(0);

    hud.dispose();
  });

  it("renders dedicated Loading Screen overlay, clamps progress bar scaleX, skips redundant DOM writes & switches KBM vs Xbox hints", () => {
    const { doc, root, sim, hud } = createHarness();

    // Verify stylesheet still contains zero backdrop-filter rules with loading overlay added
    const styleEl = doc.head.children[0];
    expect(styleEl?.textContent).toContain(".tc-loading-overlay");
    expect(styleEl?.textContent).not.toContain("backdrop-filter");

    // Start from an active playing state with vignettes/blood active to verify loading hides everything cleanly
    sim.startMission("strike");
    const playingSnap = sim.getHudSnapshot(false, "keyboard-mouse", DEFAULT_PROGRESS, 0);
    hud.update({
      ...playingSnap,
      damageFlashSec: 0.3,
      sludgeContamination: 50,
      screenBloodIntensity: 0.85,
      screenBloodSeed: 2,
    });

    const loadingOverlay = root.findAll((el) => el.dataset["overlay"] === "loading")[0];
    const titleOverlay = root.findAll((el) => el.dataset["overlay"] === "title")[0];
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

    const loadingSnap: ToxicHudSnapshot = {
      ...playingSnap,
      mode: "title",
      isPaused: false,
      inputMode: "keyboard-mouse",
      loading: {
        active: true,
        progress: 0.42,
        stageLabel: "LOADING 3D ARSENAL & HORDE",
        detailLabel: "Loading 3D models (6/18)...",
      },
    };
    hud.update(loadingSnap);

    // Only loading overlay is visible; all other overlays, crosshair, and vignettes are hidden
    expect(loadingOverlay?.classList.contains("visible")).toBe(true);
    expect(titleOverlay?.classList.contains("visible")).toBe(false);
    expect(playingRoot?.classList.contains("visible")).toBe(false);
    expect(pauseOverlay?.classList.contains("visible")).toBe(false);
    expect(goOverlay?.classList.contains("visible")).toBe(false);
    expect(crosshair?.style["display"]).toBe("none");
    expect(damageVig?.style["opacity"]).toBe("0");
    expect(sludgeVig?.style["opacity"]).toBe("0");
    expect(bloodEl?.style["opacity"]).toBe("0");

    // Progress bar scaleX, percentage readout, stage heading, and detail subtitle
    expect(stageEl?.textContent).toBe("LOADING 3D ARSENAL & HORDE");
    expect(pctEl?.textContent).toBe("42%");
    expect(barEl?.style["transform"]).toBe("scaleX(0.42)");
    expect(detailEl?.textContent).toBe("Loading 3D models (6/18)...");

    // KBM cancel hint
    expect(hintsEl?.textContent).toContain("Esc");
    expect(hintsEl?.textContent).toContain("Return to Launcher");
    expect(hintsEl?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(1);
    expect(hintsEl?.findAll((el) => el.dataset["xboxGlyph"] !== undefined)).toHaveLength(0);

    // Zero per-frame DOM churn when quantized progress, labels, and inputMode are unchanged
    const firstKbmHintChild = hintsEl?.children[0];
    if (stageEl) stageEl.textContent = "SENTINEL_STAGE";
    if (pctEl) pctEl.textContent = "SENTINEL_PCT";
    if (barEl) barEl.style["transform"] = "SENTINEL_BAR";
    if (detailEl) detailEl.textContent = "SENTINEL_DETAIL";

    hud.update({
      ...loadingSnap,
      loading: {
        active: true,
        progress: 0.421, // still rounds to 42%
        stageLabel: "LOADING 3D ARSENAL & HORDE",
        detailLabel: "Loading 3D models (6/18)...",
      },
    });
    expect(stageEl?.textContent).toBe("SENTINEL_STAGE");
    expect(pctEl?.textContent).toBe("SENTINEL_PCT");
    expect(barEl?.style["transform"]).toBe("SENTINEL_BAR");
    expect(detailEl?.textContent).toBe("SENTINEL_DETAIL");
    expect(hintsEl?.children[0]).toBe(firstKbmHintChild);

    // Switch to Xbox mode and advance progress (also test clamping > 1)
    hud.update({
      ...loadingSnap,
      inputMode: "xbox",
      loading: {
        active: true,
        progress: 1.4,
        stageLabel: "WARMING SHADERS",
        detailLabel: "Ready for deployment...",
      },
    });
    expect(pctEl?.textContent).toBe("100%");
    expect(barEl?.style["transform"]).toBe("scaleX(1.00)");
    expect(stageEl?.textContent).toBe("WARMING SHADERS");
    expect(detailEl?.textContent).toBe("Ready for deployment...");
    expect(hintsEl?.textContent).toContain("Return to Launcher");
    expect(hintsEl?.findAll((el) => el.dataset["xboxGlyph"] === "B")).toHaveLength(1);
    expect(hintsEl?.findAll((el) => el.dataset["keycap"] === "true")).toHaveLength(0);

    // Non-finite progress falls back cleanly to 0%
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

    // Clearing loading (loading: null) transitions cleanly to Title overlay
    hud.update({ ...loadingSnap, mode: "title", loading: null });
    expect(loadingOverlay?.classList.contains("visible")).toBe(false);
    expect(titleOverlay?.classList.contains("visible")).toBe(true);

    hud.dispose();
  });
});
