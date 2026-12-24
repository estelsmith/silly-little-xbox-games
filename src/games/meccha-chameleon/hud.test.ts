import { describe, expect, it, vi } from "vitest";
import { PATTERN_ORDER, POSE_ORDER, SEEKER_MAX_HEARTS, SWATCH_PALETTE } from "./constants.ts";
import { formatTimer, getRoughnessLabel, MecchaHud } from "./hud.ts";
import { MecchaChameleonSimulation } from "./simulation.ts";
import type { HudActions, MecchaSnapshot } from "./types.ts";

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
  src = "";
  alt = "";
  title = "";
  value = "";
  min = "";
  max = "";
  step = "";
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
    onSelectRole: vi.fn(),
    onSelectStage: vi.fn(),
    onStartRound: vi.fn(),
    onResume: vi.fn(),
    onRestartRound: vi.fn(),
    onSwapRoleAndStart: vi.fn(),
    onNextStageAndStart: vi.fn(),
    onReturnToTitle: vi.fn(),
    onReturnToLauncher: vi.fn(),
    onTogglePaintOverlay: vi.fn(),
    onTogglePoseOverlay: vi.fn(),
    onSelectPose: vi.fn(),
    onToggleWallStick: vi.fn(),
    onLockHideEarly: vi.fn(),
    onTriggerTaunt: vi.fn(),
    onSelectSwatch: vi.fn(),
    onSetHsv: vi.fn(),
    onSetRoughness: vi.fn(),
    onSelectPattern: vi.fn(),
    onSelectBrushSize: vi.fn(),
    onSelectTargetZone: vi.fn(),
    onFillBodyOrZone: vi.fn(),
    onTriggerEyedropper: vi.fn(),
    onUndoPaint: vi.fn(),
    onResetPaintWhite: vi.fn(),
  };
}

function createHarness(sim?: MecchaChameleonSimulation): {
  doc: FakeDocument;
  container: FakeElement;
  root: FakeElement;
  actions: MockHudActions;
  sim: MecchaChameleonSimulation;
  hud: MecchaHud;
} {
  const doc = new FakeDocument();
  const container = doc.createElement("div");
  doc.body.appendChild(container);
  const actions = createMockActions();
  const activeSim = sim ?? new MecchaChameleonSimulation({ storage: null, startInTitle: true });
  const hud = new MecchaHud(container as unknown as HTMLElement, actions);
  const root = container.children[0];
  if (!root) {
    throw new Error("Expected HUD root element to be mounted");
  }
  return { doc, container, root, actions, sim: activeSim, hud };
}

describe("MecchaHud helpers", () => {
  it("formats countdown timers cleanly", () => {
    expect(formatTimer(0)).toBe("0");
    expect(formatTimer(39.1)).toBe("40");
    expect(formatTimer(-12)).toBe("0");
    expect(formatTimer(Number.NaN)).toBe("0");
  });

  it("classifies roughness bands accurately", () => {
    expect(getRoughnessLabel(0)).toBe("GLOSSY");
    expect(getRoughnessLabel(0.25)).toBe("GLOSSY");
    expect(getRoughnessLabel(0.45)).toBe("SATIN");
    expect(getRoughnessLabel(0.65)).toBe("SATIN");
    expect(getRoughnessLabel(0.75)).toBe("MATTE");
    expect(getRoughnessLabel(0.95)).toBe("MATTE");
  });
});

describe("MecchaHud headless & lifecycle safety", () => {
  it("handles bare/headless stub containers safely without throwing", () => {
    const actions = createMockActions();
    const sim = new MecchaChameleonSimulation({ storage: null, startInTitle: true });
    const snap = sim.getSnapshot();

    const noDocContainer = {} as unknown as HTMLElement;
    const hudA = new MecchaHud(noDocContainer, actions);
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
    const hudB = new MecchaHud(stubDocContainer, actions);
    expect(() => {
      hudB.resize(1920, 1080);
      hudB.update(snap, "xbox");
      hudB.dispose();
    }).not.toThrow();
  });

  it("never injects backdrop-filter CSS and cleans up idempotently on dispose()", () => {
    const { doc, container, hud, sim } = createHarness();
    const styleEl = doc.head.children[0];
    expect(styleEl).toBeDefined();
    expect(styleEl?.textContent).not.toContain("backdrop-filter");

    hud.resize(1920, 1080);
    expect(container.children[0]?.style["transform"]).toContain("scale(1.5)");

    hud.resize(100, 100);
    expect(container.children[0]?.style["transform"]).toContain("scale(0.25)");

    hud.dispose();
    hud.dispose();
    expect(container.children).toHaveLength(0);
    expect(doc.head.children).toHaveLength(0);

    // Subsequent resize/update after dispose safely no-op
    expect(() => {
      hud.resize(1280, 720);
      hud.update(sim.getSnapshot(), "xbox");
    }).not.toThrow();
  });
});

describe("MecchaHud Title, Gameplay, Overlays & Input Modes", () => {
  it("renders title screen, dispatches role/stage/start/launcher callbacks, and switches KBM vs Xbox hints", () => {
    const { root, actions, sim, hud } = createHarness();
    const baseSnap = sim.getSnapshot();

    hud.update(baseSnap, "keyboard-mouse");
    const titleOverlay = root.findAll((el) => el.dataset["overlay"] === "title")[0];
    expect(titleOverlay?.classList.contains("visible")).toBe(true);
    expect(root.dataset["inputMode"]).toBe("keyboard-mouse");

    const startBtn = root.findAll((el) => el.dataset["titleAction"] === "start")[0];
    const launcherBtn = root.findAll((el) => el.dataset["titleAction"] === "launcher")[0];
    expect(startBtn?.classList.contains("mc-focus-ring")).toBe(true);
    expect(launcherBtn?.classList.contains("mc-focus-ring")).toBe(false);

    // Click role, stage, start, launcher
    const seekerRoleBtn = root.findAll((el) => el.dataset["roleOption"] === "seeker")[0];
    seekerRoleBtn?.dispatch("click");
    expect(actions.onSelectRole).toHaveBeenCalledWith("seeker");

    const barnBtn = root.findAll((el) => el.dataset["stageOption"] === "barn-studio")[0];
    barnBtn?.dispatch("click");
    expect(actions.onSelectStage).toHaveBeenCalledWith("barn-studio");

    startBtn?.dispatch("click");
    expect(actions.onStartRound).toHaveBeenCalledTimes(1);

    launcherBtn?.dispatch("click");
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(1);

    // Focus index 3 highlights launcher button; Xbox mode renders Xbox glyph images in hints
    const focusedSnap: MecchaSnapshot = { ...baseSnap, titleFocusIndex: 3 };
    hud.update(focusedSnap, "xbox");
    expect(root.dataset["inputMode"]).toBe("xbox");
    expect(launcherBtn?.classList.contains("mc-focus-ring")).toBe(true);
    const titleHints = root.findAll((el) => el.dataset["titleField"] === "hints")[0];
    expect(titleHints?.findAll((el) => el.dataset["xboxGlyph"] === "A")).toHaveLength(1);

    hud.dispose();
  });

  it("renders Hider Prep & Hunt HUD (camo tiers, buried warning, wall-stick, taunt, heartbeat, action strip)", () => {
    const { root, actions, sim, hud } = createHarness();
    sim.startRound("hider", "party-mansion");
    const snap = sim.getSnapshot();

    hud.update(snap, "keyboard-mouse");
    const topBar = root.findAll((el) => el.dataset["hudField"] === "top-bar")[0];
    const hiderHud = root.findAll((el) => el.dataset["hudField"] === "hider-hud")[0];
    expect(topBar?.style["display"]).toBe("flex");
    expect(hiderHud?.style["display"]).toBe("block");

    // Click action strip pills in Prep
    const paintPill = root.findAll((el) => el.dataset["hudAction"] === "toggle-paint")[0];
    const posePill = root.findAll((el) => el.dataset["hudAction"] === "toggle-pose")[0];
    const dropperPill = root.findAll((el) => el.dataset["hudAction"] === "eyedropper")[0];
    const wallPill = root.findAll((el) => el.dataset["hudAction"] === "wall")[0];
    const lockPill = root.findAll((el) => el.dataset["hudAction"] === "lock-hide")[0];
    paintPill?.dispatch("click");
    posePill?.dispatch("click");
    dropperPill?.dispatch("click");
    wallPill?.dispatch("click");
    lockPill?.dispatch("click");
    expect(actions.onTogglePaintOverlay).toHaveBeenCalledTimes(1);
    expect(actions.onTogglePoseOverlay).toHaveBeenCalledTimes(1);
    expect(actions.onTriggerEyedropper).toHaveBeenCalledTimes(1);
    expect(actions.onToggleWallStick).toHaveBeenCalledTimes(1);
    expect(actions.onLockHideEarly).toHaveBeenCalledTimes(1);

    // High camo, glossy, wall-stuck, buried warning, toast, taunt timer, heartbeat in Hunt
    const player = snap.playerHider;
    expect(player).not.toBeNull();
    if (!player) return;

    const huntSnap: MecchaSnapshot = {
      ...snap,
      mode: "hunt",
      phaseTimeRemaining: 8.2,
      heartbeatIntensity: 0.75,
      toastText: "WHISTLE TAUNT!",
      playerHider: {
        ...player,
        pose: "balloon-ball",
        wallStuck: true,
        tauntSurviveTimer: 6.4,
        paint: { ...player.paint, roughness: 0.05 },
        camo: {
          ...player.camo,
          totalPercent: 88,
          isBuriedWarning: true,
          nearestSurfaceLabel: "Mint Latex Balloons",
          nearestSurfaceHex: "#3EFFD3",
        },
      },
    };
    hud.update(huntSnap, "xbox");

    const timerEl = root.findAll((el) => el.dataset["hudField"] === "timer")[0];
    expect(timerEl?.textContent).toBe("9");
    expect(timerEl?.classList.contains("urgent")).toBe(true);

    const camoPct = root.findAll((el) => el.dataset["hudField"] === "camo-percent")[0];
    expect(camoPct?.textContent).toBe("88%");

    const buried = root.findAll((el) => el.dataset["hudField"] === "buried-warning")[0];
    expect(buried?.style["display"]).toBe("inline-flex");

    const toast = root.findAll((el) => el.dataset["hudField"] === "toast")[0];
    expect(toast?.style["display"]).toBe("block");
    expect(toast?.textContent).toBe("WHISTLE TAUNT!");

    const wallBadge = root.findAll((el) => el.dataset["hudField"] === "wall-stick-badge")[0];
    expect(wallBadge?.style["display"]).toBe("inline-flex");

    const tauntBadge = root.findAll((el) => el.dataset["hudField"] === "taunt-badge")[0];
    expect(tauntBadge?.textContent).toContain("DAREDEVIL 7s");

    const hbVig = root.findAll((el) => el.dataset["hudField"] === "heartbeat-vignette")[0];
    expect(hbVig?.style["opacity"]).toBe("0.75");

    // Hunt action strip has Xbox glyphs & Taunt click callback
    const tauntBtn = root.findAll((el) => el.dataset["hudAction"] === "taunt")[0];
    expect(tauntBtn?.findAll((el) => el.dataset["xboxGlyph"] === "X")).toHaveLength(1);
    tauntBtn?.dispatch("click");
    expect(actions.onTriggerTaunt).toHaveBeenCalledTimes(1);

    // Mid-tier camo & clearing toast
    const midSnap: MecchaSnapshot = {
      ...huntSnap,
      toastText: null,
      playerHider: {
        ...player,
        tauntSurviveTimer: 0,
        wallStuck: false,
        camo: { ...player.camo, totalPercent: 56, isBuriedWarning: false },
      },
    };
    hud.update(midSnap, "xbox");
    expect(camoPct?.classList.contains("mid")).toBe(true);
    expect(toast?.style["display"]).toBe("none");
    expect(buried?.style["display"]).toBe("none");

    hud.dispose();
  });

  it("renders Paint Studio & Pose Wheel overlays and dispatches all paint/pose callbacks", () => {
    const { root, actions, sim, hud } = createHarness();
    sim.startRound("hider", "party-mansion");
    sim.setOverlay("paint");
    sim.selectSwatch(2);
    sim.setPaintRoughness(0.04);
    sim.setPaintPattern("brick");
    sim.setTargetZone("torso");
    sim.setBrushSize("large");

    hud.update(sim.getSnapshot(), "keyboard-mouse");

    const paintOverlay = root.findAll((el) => el.dataset["overlay"] === "paint")[0];
    expect(paintOverlay?.classList.contains("visible")).toBe(true);

    const camoCard = root.findAll((el) => el.dataset["hudField"] === "camo-meter")[0];
    expect(camoCard?.classList.contains("shifted")).toBe(true);

    const hexEl = root.findAll((el) => el.dataset["paintField"] === "hex")[0];
    expect(hexEl?.textContent).toBe(SWATCH_PALETTE[2]);

    const roughEl = root.findAll((el) => el.dataset["paintField"] === "roughness")[0];
    expect(roughEl?.textContent).toBe("0.04 GLOSSY");

    // Verify counts & selection states
    const swatches = root.findAll((el) => el.dataset["paintSwatch"] !== undefined);
    expect(swatches).toHaveLength(SWATCH_PALETTE.length);
    expect(swatches[2]?.classList.contains("selected")).toBe(true);

    const patterns = root.findAll((el) => el.dataset["paintPattern"] !== undefined);
    expect(patterns).toHaveLength(PATTERN_ORDER.length);
    expect(
      patterns.find((p) => p.dataset["paintPattern"] === "brick")?.classList.contains("selected"),
    ).toBe(true);

    // Dispatch swatch, HSV sliders, roughness slider, pattern, zone, brush, and all 5 studio buttons
    swatches[5]?.dispatch("click");
    expect(actions.onSelectSwatch).toHaveBeenCalledWith(5);

    const hueSlider = root.findAll((el) => el.dataset["paintSlider"] === "hue")[0];
    const satSlider = root.findAll((el) => el.dataset["paintSlider"] === "sat")[0];
    const valSlider = root.findAll((el) => el.dataset["paintSlider"] === "val")[0];
    const roughSlider = root.findAll((el) => el.dataset["paintSlider"] === "roughness")[0];
    if (hueSlider && satSlider && valSlider && roughSlider) {
      hueSlider.value = "120";
      hueSlider.dispatch("input");
      satSlider.value = "80";
      satSlider.dispatch("input");
      valSlider.value = "60";
      valSlider.dispatch("input");
      roughSlider.value = "0.22";
      roughSlider.dispatch("input");
    }
    expect(actions.onSetHsv).toHaveBeenCalledTimes(3);
    expect(actions.onSetRoughness).toHaveBeenCalledWith(0.22);

    root.findAll((el) => el.dataset["paintPattern"] === "smiley")[0]?.dispatch("click");
    expect(actions.onSelectPattern).toHaveBeenCalledWith("smiley");

    root.findAll((el) => el.dataset["paintZone"] === "head")[0]?.dispatch("click");
    expect(actions.onSelectTargetZone).toHaveBeenCalledWith("head");

    root.findAll((el) => el.dataset["paintBrush"] === "small")[0]?.dispatch("click");
    expect(actions.onSelectBrushSize).toHaveBeenCalledWith("small");

    root.findAll((el) => el.dataset["paintAction"] === "eyedropper")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["paintAction"] === "fill")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["paintAction"] === "undo")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["paintAction"] === "reset")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["paintAction"] === "close")[0]?.dispatch("click");
    expect(actions.onTriggerEyedropper).toHaveBeenCalledTimes(1);
    expect(actions.onFillBodyOrZone).toHaveBeenCalledTimes(1);
    expect(actions.onUndoPaint).toHaveBeenCalledTimes(1);
    expect(actions.onResetPaintWhite).toHaveBeenCalledTimes(1);
    expect(actions.onTogglePaintOverlay).toHaveBeenCalledTimes(1);

    // Floating reticle reflects large brush size (50px)
    const reticle = root.findAll((el) => el.dataset["paintField"] === "reticle")[0];
    expect(reticle?.style["width"]).toBe("50px");

    // Pose Wheel overlay
    sim.setOverlay("pose");
    hud.update(sim.getSnapshot(), "xbox");
    const poseOverlay = root.findAll((el) => el.dataset["overlay"] === "pose")[0];
    expect(poseOverlay?.classList.contains("visible")).toBe(true);
    const poseBtns = root.findAll((el) => el.dataset["poseOption"] !== undefined);
    expect(poseBtns).toHaveLength(POSE_ORDER.length);

    const plankBtn = poseBtns.find((b) => b.dataset["poseOption"] === "flat-plank");
    plankBtn?.dispatch("click");
    expect(actions.onSelectPose).toHaveBeenCalledWith("flat-plank");
    expect(actions.onTogglePoseOverlay).toHaveBeenCalledTimes(1);

    root.findAll((el) => el.dataset["poseAction"] === "close")[0]?.dispatch("click");
    expect(actions.onTogglePoseOverlay).toHaveBeenCalledTimes(2);

    hud.dispose();
  });

  it("renders Seeker Prep/Hunt HUD (hearts, remaining hiders, zoom reticle/vignette, sonar states)", () => {
    const { root, sim, hud } = createHarness();
    sim.startRound("seeker", "barn-studio");

    // Seeker Prep countdown
    hud.update(sim.getSnapshot(), "keyboard-mouse");
    const seekerHud = root.findAll((el) => el.dataset["hudField"] === "seeker-hud")[0];
    expect(seekerHud?.style["display"]).toBe("block");

    // Seeker Hunt with zoom, 4/6 hearts, active sonar directional arrow
    sim.setPhaseForDebug("hunt");
    const huntSnap = sim.getSnapshot();
    const activeSeekerSnap: MecchaSnapshot = {
      ...huntSnap,
      remainingHiders: 3,
      seeker: {
        ...huntSnap.seeker,
        missHearts: 4,
        zooming: true,
        sonarCooldown: 5.2,
        sonarActiveTimer: 2.0,
        sonarTargetDir: { x: 1, y: 0, z: 0 },
      },
    };
    hud.update(activeSeekerSnap, "xbox");

    const crosshair = root.findAll((el) => el.dataset["hudField"] === "crosshair")[0];
    expect(crosshair?.classList.contains("zoomed")).toBe(true);

    const zoomVig = root.findAll((el) => el.dataset["hudField"] === "zoom-vignette")[0];
    expect(zoomVig?.style["opacity"]).toBe("1");

    const hearts = root.findAll((el) => el.dataset["heartIndex"] !== undefined);
    expect(hearts).toHaveLength(SEEKER_MAX_HEARTS);
    expect(hearts.filter((h) => h.classList.contains("empty"))).toHaveLength(SEEKER_MAX_HEARTS - 4);

    const remNum = root.findAll((el) => el.dataset["hudField"] === "remaining-hiders")[0];
    expect(remNum?.textContent).toBe("3");

    const sonarPill = root.findAll((el) => el.dataset["hudField"] === "sonar-pill")[0];
    expect(sonarPill?.classList.contains("active")).toBe(true);
    expect(sonarPill?.findAll((el) => el.dataset["xboxGlyph"] === "RB")).toHaveLength(1);

    const sonarInd = root.findAll((el) => el.dataset["hudField"] === "sonar-indicator")[0];
    expect(sonarInd?.style["display"]).toBe("inline-flex");

    // Cooldown sonar state in KBM mode
    hud.update(
      {
        ...activeSeekerSnap,
        seeker: { ...activeSeekerSnap.seeker, zooming: false, sonarActiveTimer: 0 },
      },
      "keyboard-mouse",
    );
    expect(sonarPill?.classList.contains("cooldown")).toBe(true);
    expect(sonarPill?.textContent).toContain("SONAR 6s");
    expect(sonarInd?.style["display"]).toBe("none");

    hud.dispose();
  });

  it("renders Reveal breakdown & Pause KBM/Xbox control/tip cards and dispatches all callbacks", () => {
    const { root, actions, sim, hud } = createHarness();
    sim.startRound("hider", "backrooms-lounge");
    sim.triggerRevealWithTracers();
    const revSnap = sim.getSnapshot();

    hud.update(revSnap, "keyboard-mouse");
    const revealOverlay = root.findAll((el) => el.dataset["overlay"] === "reveal")[0];
    expect(revealOverlay?.classList.contains("visible")).toBe(true);

    const rankEl = root.findAll((el) => el.dataset["revealField"] === "rank")[0];
    expect(["S", "A", "B", "C"]).toContain(rankEl?.textContent);
    const totalEl = root.findAll((el) => el.dataset["revealField"] === "total-score")[0];
    expect(totalEl?.textContent).toContain("PTS");

    root.findAll((el) => el.dataset["revealAction"] === "replay")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["revealAction"] === "swap-role")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["revealAction"] === "next-stage")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["revealAction"] === "title")[0]?.dispatch("click");
    expect(actions.onRestartRound).toHaveBeenCalledTimes(1);
    expect(actions.onSwapRoleAndStart).toHaveBeenCalledTimes(1);
    expect(actions.onNextStageAndStart).toHaveBeenCalledTimes(1);
    expect(actions.onReturnToTitle).toHaveBeenCalledTimes(1);

    // Pause overlay KBM vs Xbox
    sim.setPaused(true);
    const pauseSnap = sim.getSnapshot();
    hud.update(pauseSnap, "xbox");
    const pauseOverlay = root.findAll((el) => el.dataset["overlay"] === "paused")[0];
    expect(pauseOverlay?.classList.contains("visible")).toBe(true);

    const ctrlCard = root.findAll((el) => el.dataset["pauseControlsCard"] === "true")[0];
    const tipsCard = root.findAll((el) => el.dataset["pauseTipsCard"] === "true")[0];
    expect(ctrlCard?.findAll((el) => el.dataset["xboxGlyph"] !== undefined).length).toBeGreaterThan(
      8,
    );
    expect(tipsCard?.textContent).toContain("BACKROOMS LOUNGE");

    hud.update(pauseSnap, "keyboard-mouse");
    expect(ctrlCard?.findAll((el) => el.classList.contains("mc-keycap")).length).toBeGreaterThan(8);

    root.findAll((el) => el.dataset["pauseOption"] === "0")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["pauseOption"] === "1")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["pauseOption"] === "2")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["pauseOption"] === "3")[0]?.dispatch("click");
    expect(actions.onResume).toHaveBeenCalledTimes(1);
    expect(actions.onRestartRound).toHaveBeenCalledTimes(2);
    expect(actions.onReturnToTitle).toHaveBeenCalledTimes(2);
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(1);

    hud.dispose();
  });

  it("avoids redundant DOM writes when snapshot values are unchanged", () => {
    const { root, sim, hud } = createHarness();
    sim.startRound("hider", "party-mansion");
    const snap = sim.getSnapshot();

    hud.update(snap, "keyboard-mouse");
    const timerEl = root.findAll((el) => el.dataset["hudField"] === "timer")[0];
    expect(timerEl).toBeDefined();
    if (timerEl) {
      timerEl.textContent = "SENTINEL";
    }
    hud.update(snap, "keyboard-mouse");
    expect(timerEl?.textContent).toBe("SENTINEL");

    hud.dispose();
  });

  it("updates only sonarArrowEl transform while turning with active Seeker Sonar without rebuilding sonarPillEl DOM nodes", () => {
    const { root, sim, hud } = createHarness();
    sim.startRound("seeker", "barn-studio");
    sim.setPhaseForDebug("hunt");
    const baseHuntSnap = sim.getSnapshot();

    const frame1: MecchaSnapshot = {
      ...baseHuntSnap,
      remainingHiders: 3,
      seeker: {
        ...baseHuntSnap.seeker,
        yaw: 0,
        missHearts: 5,
        sonarCooldown: 11.8,
        sonarActiveTimer: 2.5,
        sonarTargetDir: { x: 1, y: 0, z: 0 }, // targetAngle = +90deg
      },
    };
    hud.update(frame1, "xbox");

    const sonarPill = root.findAll((el) => el.dataset["hudField"] === "sonar-pill")[0];
    const sonarArrow = root.findAll((el) => el.classList.contains("mc-sonar-arrow"))[0];
    const remNum = root.findAll((el) => el.dataset["hudField"] === "remaining-hiders")[0];
    expect(sonarPill).toBeDefined();
    expect(sonarArrow).toBeDefined();
    expect(remNum).toBeDefined();

    const initialIconNode = sonarPill?.children[0];
    const initialLabelNode = sonarPill?.children[1];
    expect(initialIconNode?.dataset["xboxGlyph"]).toBe("RB");
    expect(initialLabelNode?.textContent).toBe("SONAR TRACKING!");
    expect(sonarArrow?.style["transform"]).toBe("rotate(90deg)");

    // Put a sentinel on remainingNumEl to ensure unrelated Seeker HUD nodes are not rewritten
    if (remNum) {
      remNum.textContent = "SENTINEL";
    }

    // Turn camera across multiple frames while Sonar is active and underlying cooldown ticks down
    const frame2: MecchaSnapshot = {
      ...frame1,
      seeker: {
        ...frame1.seeker,
        yaw: Math.PI / 4, // 45deg -> arrowDeg = 45deg
        sonarCooldown: 10.6,
        sonarActiveTimer: 1.8,
      },
    };
    hud.update(frame2, "xbox");
    expect(sonarArrow?.style["transform"]).toBe("rotate(45deg)");
    expect(sonarPill?.children[0]).toBe(initialIconNode);
    expect(sonarPill?.children[1]).toBe(initialLabelNode);
    expect(remNum?.textContent).toBe("SENTINEL");

    const frame3: MecchaSnapshot = {
      ...frame1,
      seeker: {
        ...frame1.seeker,
        yaw: Math.PI / 2, // 90deg -> arrowDeg = 0deg
        sonarCooldown: 9.4,
        sonarActiveTimer: 0.7,
      },
    };
    hud.update(frame3, "xbox");
    expect(sonarArrow?.style["transform"]).toBe("rotate(0deg)");
    expect(sonarPill?.children[0]).toBe(initialIconNode);
    expect(sonarPill?.children[1]).toBe(initialLabelNode);
    expect(remNum?.textContent).toBe("SENTINEL");

    // Transition to cooldown & tick down under same input mode: label text updates in place without replacing nodes
    hud.update(
      {
        ...frame3,
        seeker: { ...frame3.seeker, sonarActiveTimer: 0, sonarCooldown: 5.2 },
      },
      "xbox",
    );
    expect(sonarPill?.children[0]).toBe(initialIconNode);
    expect(sonarPill?.children[1]).toBe(initialLabelNode);
    expect(sonarPill?.classList.contains("cooldown")).toBe(true);
    expect(initialLabelNode?.textContent).toBe("SONAR 6s");

    hud.update(
      {
        ...frame3,
        seeker: { ...frame3.seeker, sonarActiveTimer: 0, sonarCooldown: 0 },
      },
      "xbox",
    );
    expect(sonarPill?.children[0]).toBe(initialIconNode);
    expect(sonarPill?.children[1]).toBe(initialLabelNode);
    expect(sonarPill?.classList.contains("cooldown")).toBe(false);
    expect(initialLabelNode?.textContent).toBe("SONAR PING READY");

    // Switching input mode swaps the icon cleanly while preserving the label text
    hud.update(
      {
        ...frame3,
        seeker: { ...frame3.seeker, sonarActiveTimer: 0, sonarCooldown: 0 },
      },
      "keyboard-mouse",
    );
    expect(sonarPill?.children[0]?.classList.contains("mc-keycap")).toBe(true);
    expect(sonarPill?.children[0]?.textContent).toBe("F");
    expect(sonarPill?.children[1]).toBe(initialLabelNode);
    expect(initialLabelNode?.textContent).toBe("SONAR PING READY");

    hud.dispose();
  });
});
