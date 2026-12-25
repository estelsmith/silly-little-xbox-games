import { describe, expect, it, vi } from "vitest";
import {
  formatCountdown,
  formatScore,
  formatStarString,
  formatToolAmmo,
  TeardownHud,
  type HudActions,
  type HudMenuNavInput,
} from "./hud.ts";
import { TeardownSimulation } from "./simulation.ts";
import { createDefaultTeardownSave, recordMissionCompletion } from "./storage.ts";
import type { ActiveOverlay, HudSnapshot, InputMode } from "./types.ts";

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
  private readonly listeners = new Map<
    string,
    ((e: { target: FakeElement; stopPropagation: () => void }) => void)[]
  >();
  private _textContent = "";
  parentNode: FakeElement | null = null;
  type = "";
  disabled = false;
  width = 0;
  height = 0;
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

  getContext(): null {
    return null;
  }

  addEventListener(
    event: string,
    fn: (e: { target: FakeElement; stopPropagation: () => void }) => void,
  ): void {
    const list = this.listeners.get(event) ?? [];
    list.push(fn);
    this.listeners.set(event, list);
  }

  dispatch(event: string, target: FakeElement = this): void {
    for (const fn of this.listeners.get(event) ?? []) {
      fn({ target, stopPropagation: () => {} });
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

  findOne(predicate: (el: FakeElement) => boolean): FakeElement {
    const found = this.findAll(predicate)[0];
    if (!found) {
      throw new Error("Expected element not found");
    }
    return found;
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

const EMPTY_NAV: HudMenuNavInput = {
  up: false,
  down: false,
  left: false,
  right: false,
  confirm: false,
  cancel: false,
  altToggle: false,
};

function nav(overrides: Partial<HudMenuNavInput>): HudMenuNavInput {
  return { ...EMPTY_NAV, ...overrides };
}

type MockHudActions = {
  readonly [K in keyof HudActions]-?: ReturnType<typeof vi.fn>;
};

function createMockActions(): MockHudActions {
  return {
    onSelectMission: vi.fn(),
    onToggleSandbox: vi.fn(),
    onToggleRelaxedTimer: vi.fn(),
    onStartMission: vi.fn(),
    onResume: vi.fn(),
    onCloseMap: vi.fn(),
    onSavePrepSnapshot: vi.fn(),
    onRetryFromPrep: vi.fn(),
    onRestartMission: vi.fn(),
    onNextMission: vi.fn(),
    onReturnToTitle: vi.fn(),
    onReturnToLauncher: vi.fn(),
    onToggleMute: vi.fn(),
    onSelectTool: vi.fn(),
  };
}

function createHarness(): {
  doc: FakeDocument;
  container: FakeElement;
  root: FakeElement;
  actions: MockHudActions;
  hud: TeardownHud;
} {
  const doc = new FakeDocument();
  const container = doc.createElement("div");
  const actions = createMockActions();
  const hud = new TeardownHud(container as unknown as HTMLElement, actions);
  const root = container.findOne((el) => el.dataset["teardownHud"] === "true");
  return { doc, container, root, actions, hud };
}

function makeSnapshot(
  sim: TeardownSimulation,
  overlay: ActiveOverlay,
  inputMode: InputMode = "keyboard-mouse",
  pointerLocked = true,
  progress = createDefaultTeardownSave().missions,
): HudSnapshot {
  return sim.getHudSnapshot(overlay, inputMode, pointerLocked, progress);
}

describe("TeardownHud formatters", () => {
  it("formats countdown, score, stars, and tool ammo cleanly", () => {
    expect(formatCountdown(42.54)).toBe("42.5s");
    expect(formatCountdown(-5)).toBe("0.0s");
    expect(formatCountdown(Number.NaN)).toBe("0.0s");

    expect(formatScore(4250)).toBe("$4,250");
    expect(formatScore(-100)).toBe("$0");

    expect(formatStarString(0)).toBe("☆☆☆");
    expect(formatStarString(2)).toBe("★★☆");
    expect(formatStarString(5)).toBe("★★★");

    expect(formatToolAmmo(null, "sledgehammer", false)).toBe("∞");
    expect(formatToolAmmo(24, "shotgun", false)).toBe("24");
    expect(formatToolAmmo(24, "shotgun", true)).toBe("∞");
    expect(formatToolAmmo(85, "blowtorch", false)).toBe("85%");
    expect(formatToolAmmo(60, "extinguisher", false)).toBe("60%");
  });
});

describe("TeardownHud DOM & interactions", () => {
  it("never uses CSS backdrop-filter and mounts all required data attributes", () => {
    const { doc, root, hud } = createHarness();
    const styleEl = doc.head.children[0];
    expect(styleEl?.textContent).not.toContain("backdrop-filter");

    for (const overlay of ["title", "map", "pause", "victory", "failed"]) {
      expect(root.findAll((el) => el.dataset["overlay"] === overlay)).toHaveLength(1);
    }
    for (const id of ["lee-chemicals", "west-point-marina", "villa-gordon"]) {
      expect(root.findAll((el) => el.dataset["missionCard"] === id)).toHaveLength(1);
    }
    for (const action of ["start", "sandbox", "timer", "launcher"]) {
      expect(root.findAll((el) => el.dataset["titleAction"] === action)).toHaveLength(1);
    }
    for (const field of [
      "phase",
      "targets",
      "timer",
      "hotbar",
      "tool-name",
      "prompt",
      "vehicle",
      "toast",
    ]) {
      expect(root.findAll((el) => el.dataset["hudField"] === field)).toHaveLength(1);
    }

    hud.resize(1920, 1080);
    expect(root.style["transform"]).toContain("scale(1.5)");

    hud.dispose();
    expect(doc.head.children).toHaveLength(0);
    // Double dispose is a safe no-op
    hud.dispose();
  });

  it("cleanly no-ops in headless stub containers like gameContracts.test.ts", () => {
    const actions = createMockActions();
    const stubContainer = {
      ownerDocument: {
        createElement: () => ({
          dataset: {},
          style: {},
        }),
      },
      appendChild: (node: unknown) => node,
    } as unknown as HTMLElement;

    const sim = new TeardownSimulation("lee-chemicals", true);
    const hud = new TeardownHud(stubContainer, actions);
    hud.resize(1280, 720);
    hud.update(makeSnapshot(sim, "title"), sim);
    hud.setFocusIndex(0);
    hud.handleMenuInput(nav({ confirm: true }));
    expect(actions.onStartMission).toHaveBeenCalledTimes(1);

    // Headless pause & failed navigation also work safely
    hud.update(makeSnapshot(sim, "pause"), sim);
    hud.handleMenuInput(nav({ down: true })); // skips disabled retry-prep (1) -> save-prep (2)
    expect(hud.getFocusIndex()).toBe(2);
    hud.handleMenuInput(nav({ confirm: true }));
    expect(actions.onSavePrepSnapshot).toHaveBeenCalledTimes(1);

    hud.update(makeSnapshot(sim, "failed"), sim);
    expect(hud.getFocusIndex()).toBe(1); // skips disabled retry-prep (0)
    hud.handleMenuInput(nav({ confirm: true }));
    expect(actions.onRestartMission).toHaveBeenCalledTimes(1);

    hud.setMuted(true);
    hud.dispose();
  });

  it("handles Title mission cards, progress stars, toggles, mouse clicks, and menu nav", () => {
    const { root, actions, hud } = createHarness();
    const sim = new TeardownSimulation("lee-chemicals", true);
    const save = recordMissionCompletion(
      createDefaultTeardownSave(),
      "lee-chemicals",
      3,
      24.5,
      4500,
      120,
    );

    hud.update(makeSnapshot(sim, "title", "keyboard-mouse", false, save.missions), sim);

    const titleOverlay = root.findOne((el) => el.dataset["overlay"] === "title");
    expect(titleOverlay.classList.contains("visible")).toBe(true);

    const leeCard = root.findOne((el) => el.dataset["missionCard"] === "lee-chemicals");
    expect(leeCard.classList.contains("selected")).toBe(true);
    expect(leeCard.textContent).toContain("★★★");
    expect(leeCard.textContent).toContain("24.5s");
    expect(leeCard.textContent).toContain("$4,500");

    // Click Villa Gordon card & title actions
    root.findOne((el) => el.dataset["missionCard"] === "villa-gordon").dispatch("click");
    expect(actions.onSelectMission).toHaveBeenCalledWith("villa-gordon");

    root.findOne((el) => el.dataset["titleAction"] === "sandbox").dispatch("click");
    expect(actions.onToggleSandbox).toHaveBeenCalledTimes(1);

    root.findOne((el) => el.dataset["titleAction"] === "timer").dispatch("click");
    expect(actions.onToggleRelaxedTimer).toHaveBeenCalledTimes(1);

    root.findOne((el) => el.dataset["titleAction"] === "start").dispatch("click");
    expect(actions.onStartMission).toHaveBeenCalledTimes(1);

    root.findOne((el) => el.dataset["titleAction"] === "launcher").dispatch("click");
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(1);

    // Keyboard/gamepad navigation on Title
    // Default focus = 0 (Start Heist): Enter/A starts immediately!
    hud.handleMenuInput(nav({ confirm: true }));
    expect(actions.onStartMission).toHaveBeenCalledTimes(2);

    // Left/Right cycles mission selection
    hud.handleMenuInput(nav({ right: true }));
    expect(actions.onSelectMission).toHaveBeenLastCalledWith("west-point-marina");
    hud.handleMenuInput(nav({ left: true }));
    expect(actions.onSelectMission).toHaveBeenLastCalledWith("lee-chemicals");

    // Down moves through Sandbox -> Timer -> Launcher
    hud.handleMenuInput(nav({ down: true }));
    hud.handleMenuInput(nav({ confirm: true }));
    expect(actions.onToggleSandbox).toHaveBeenCalledTimes(2);

    hud.handleMenuInput(nav({ down: true }));
    hud.handleMenuInput(nav({ confirm: true }));
    expect(actions.onToggleRelaxedTimer).toHaveBeenCalledTimes(2);

    hud.handleMenuInput(nav({ down: true }));
    hud.handleMenuInput(nav({ confirm: true }));
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(2);

    // Alt toggle (Y/Q) toggles sandbox, Cancel returns to launcher
    hud.handleMenuInput(nav({ altToggle: true }));
    expect(actions.onToggleSandbox).toHaveBeenCalledTimes(3);
    hud.handleMenuInput(nav({ cancel: true }));
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(3);
  });

  it("renders active gameplay HUD, alarm countdown, prompts, vehicle badge, and hotbar with Xbox glyphs", () => {
    const { root, actions, hud } = createHarness();
    const sim = new TeardownSimulation("lee-chemicals", false);

    // Planning phase in KBM mode
    hud.update(makeSnapshot(sim, "none", "keyboard-mouse", false), sim);
    expect(root.findOne((el) => el.dataset["hudField"] === "phase").textContent).toBe("PLANNING");
    expect(root.findOne((el) => el.dataset["hudField"] === "targets").textContent).toContain(
      "REQUIRED 0/3",
    );
    expect(root.findOne((el) => el.dataset["hudField"] === "timer").textContent).toContain(
      "60.0s READY",
    );

    // Trigger alarm, set critical countdown (<15s), collect all required targets, stand near dump truck, switch to Xbox
    sim.triggerAlarm("TEST");
    sim.setAlarmTime(11.4);
    sim.collectTarget("lc-req-1");
    sim.collectTarget("lc-req-2");
    sim.collectTarget("lc-req-3");
    sim.selectTool("pipe-bomb");
    const truck = sim.vehicles[0];
    if (truck) {
      sim.setPose(truck.x + 1.5, truck.y, truck.z, 0, 0);
    }

    hud.update(makeSnapshot(sim, "none", "xbox", true), sim);

    // On-foot interaction prompt shows Xbox X glyph clearly
    const promptEl = root.findOne((el) => el.dataset["hudField"] === "prompt");
    expect(promptEl.classList.contains("visible")).toBe(true);
    expect(promptEl.findAll((el) => el.dataset["xboxGlyph"] === "X")).toHaveLength(1);

    // Enter vehicle: vehicle badge displays with Xbox glyphs and suppresses redundant center EXIT prompt
    sim.enterVehicle("lc-dump-truck");
    hud.update(makeSnapshot(sim, "none", "xbox", true), sim);

    expect(root.dataset["inputMode"]).toBe("xbox");
    expect(root.findOne((el) => el.dataset["hudField"] === "phase").textContent).toBe(
      "ALARM ACTIVE",
    );
    expect(root.findOne((el) => el.dataset["hudField"] === "timer").textContent).toBe("11.4s");
    expect(root.findOne((el) => el.dataset["hudField"] === "targets").textContent).toContain(
      "ESCAPE VAN READY!",
    );
    expect(root.findOne((el) => el.dataset["hudField"] === "tool-name").textContent).toContain(
      "PIPE BOMB",
    );

    const vehicleBadge = root.findOne((el) => el.dataset["hudField"] === "vehicle");
    expect(vehicleBadge.classList.contains("visible")).toBe(true);
    expect(vehicleBadge.textContent).toContain("HEAVY DUMP TRUCK");
    expect(vehicleBadge.findAll((el) => Boolean(el.dataset["xboxGlyph"])).length).toBeGreaterThan(
      0,
    );
    expect(promptEl.classList.contains("visible")).toBe(false);

    const toastEl = root.findOne((el) => el.dataset["hudField"] === "toast");
    expect(toastEl.classList.contains("visible")).toBe(true);

    // Clicking hotbar slot fires onSelectTool
    const shotgunSlot = root.findOne((el) => el.dataset["toolId"] === "shotgun");
    shotgunSlot.dispatch("click");
    expect(actions.onSelectTool).toHaveBeenCalledWith("shotgun");

    // Alarm vignette is active
    const vig = root.findOne((el) => el.dataset["hudField"] === "alarm-vignette");
    expect(Number(vig.style["opacity"])).toBeGreaterThan(0);

    // Calling update twice with identical state is a clean zero-churn no-op
    const snap = makeSnapshot(sim, "none", "xbox", true);
    hud.update(snap, sim);
    hud.update(snap, sim);
  });

  it("renders Tactical Blueprint Map overlay and closes cleanly via nav or click", () => {
    const { root, actions, hud } = createHarness();
    const sim = new TeardownSimulation("west-point-marina", false);
    sim.collectTarget(0);
    sim.placePlankDirect({ x: 24, y: 1, z: 20 }, { x: 28, y: 1, z: 20 });

    hud.update(makeSnapshot(sim, "map", "keyboard-mouse", false), sim);

    const mapOverlay = root.findOne((el) => el.dataset["overlay"] === "map");
    expect(mapOverlay.classList.contains("visible")).toBe(true);
    expect(mapOverlay.textContent).toContain("WEST POINT MARINA");
    expect(mapOverlay.textContent).toContain("Harbor GPS Buoy");
    expect(mapOverlay.findAll((el) => el.dataset["mapCanvas"] === "true")).toHaveLength(1);

    hud.handleMenuInput(nav({ altToggle: true }));
    expect(actions.onCloseMap).toHaveBeenCalledTimes(1);

    hud.handleMenuInput(nav({ cancel: true }));
    expect(actions.onCloseMap).toHaveBeenCalledTimes(2);

    // Clicking backdrop closes map
    mapOverlay.dispatch("click", mapOverlay);
    expect(actions.onCloseMap).toHaveBeenCalledTimes(3);
  });

  it("switches Pause controls guide between Keyboard+Mouse and Xbox SVG glyphs and respects disabled buttons", () => {
    const { root, actions, hud } = createHarness();
    const sim = new TeardownSimulation("lee-chemicals", false);

    // Pause in planning with NO prep snapshot yet (retry-prep disabled)
    hud.update(makeSnapshot(sim, "pause", "keyboard-mouse", false), sim);
    const guide = root.findOne((el) => Boolean(el.dataset["pauseControls"]));
    expect(guide.dataset["pauseControls"]).toBe("keyboard-mouse");
    expect(guide.findAll((el) => Boolean(el.dataset["xboxGlyph"]))).toHaveLength(0);

    // Focus starts at 0 (Resume); moving down skips disabled Retry From Prep (1) -> Save Prep (2)
    expect(hud.getFocusIndex()).toBe(0);
    hud.handleMenuInput(nav({ down: true }));
    expect(hud.getFocusIndex()).toBe(2);
    hud.handleMenuInput(nav({ confirm: true }));
    expect(actions.onSavePrepSnapshot).toHaveBeenCalledTimes(1);

    // Switch to Xbox mode & trigger alarm (now Retry From Prep is enabled, Save Prep is disabled!)
    sim.triggerAlarm("ALARM");
    hud.update(makeSnapshot(sim, "pause", "xbox", false), sim);
    expect(guide.dataset["pauseControls"]).toBe("xbox");
    expect(guide.findAll((el) => Boolean(el.dataset["xboxGlyph"])).length).toBeGreaterThan(10);

    // Focus index 2 (Save Prep) became disabled -> automatically resolves to enabled button
    hud.setFocusIndex(0);
    hud.handleMenuInput(nav({ down: true }));
    expect(hud.getFocusIndex()).toBe(1); // Retry From Prep enabled!
    hud.handleMenuInput(nav({ confirm: true }));
    expect(actions.onRetryFromPrep).toHaveBeenCalledTimes(1);

    // Mute button delegates to onToggleMute callback (single source of truth via controller setMuted)
    const muteBtn = root.findOne((el) => el.dataset["pauseAction"] === "mute");
    expect(muteBtn.textContent).toContain("MUTE AUDIO");
    muteBtn.dispatch("click");
    expect(actions.onToggleMute).toHaveBeenCalledTimes(1);
    expect(muteBtn.textContent).toContain("MUTE AUDIO");

    hud.setMuted(true);
    expect(muteBtn.textContent).toContain("UNMUTE AUDIO");

    hud.setMuted(false);
    expect(muteBtn.textContent).toContain("MUTE AUDIO");

    // Cancel resumes
    hud.handleMenuInput(nav({ cancel: true }));
    expect(actions.onResume).toHaveBeenCalledTimes(1);
  });

  it("renders Victory and Failed overlays with Retry From Prep prominently focused when available", () => {
    const { root, actions, hud } = createHarness();
    const sim = new TeardownSimulation("lee-chemicals", false);
    sim.triggerAlarm("ALARM");
    sim.collectTarget("lc-req-1");
    sim.collectTarget("lc-req-2");
    sim.collectTarget("lc-req-3");
    sim.collectTarget("lc-opt-1");
    sim.setAlarmTime(22.0);
    sim.completeMission();

    hud.update(makeSnapshot(sim, "victory", "keyboard-mouse", false), sim);
    const victoryOverlay = root.findOne((el) => el.dataset["overlay"] === "victory");
    expect(victoryOverlay.classList.contains("visible")).toBe(true);
    expect(victoryOverlay.textContent).toContain("★★★");
    expect(victoryOverlay.textContent).toContain("22.0s");

    hud.handleMenuInput(nav({ confirm: true }));
    expect(actions.onNextMission).toHaveBeenCalledTimes(1);
    hud.handleMenuInput(nav({ cancel: true }));
    expect(actions.onReturnToTitle).toHaveBeenCalledTimes(1);

    // Failed overlay WITH prep snapshot -> Retry From Prep (index 0) prominently focused!
    sim.restartMission();
    sim.triggerAlarm("ALARM"); // auto-captures prep snapshot
    sim.triggerFail("TIME EXPIRED");

    hud.update(makeSnapshot(sim, "failed", "xbox", false), sim);
    const failedOverlay = root.findOne((el) => el.dataset["overlay"] === "failed");
    expect(failedOverlay.classList.contains("visible")).toBe(true);
    expect(failedOverlay.textContent).toContain("TIME EXPIRED");
    expect(hud.getFocusIndex()).toBe(0);
    hud.handleMenuInput(nav({ confirm: true }));
    expect(actions.onRetryFromPrep).toHaveBeenCalledTimes(1);

    // Failed overlay WITHOUT prep snapshot -> auto-focuses Restart Mission (index 1)
    sim.restartMission();
    sim.triggerFail("CAUGHT");
    hud.update(makeSnapshot(sim, "none", "xbox", false), sim);
    hud.update(makeSnapshot(sim, "failed", "xbox", false), sim);
    expect(hud.getFocusIndex()).toBe(1);
    hud.handleMenuInput(nav({ confirm: true }));
    expect(actions.onRestartMission).toHaveBeenCalledTimes(1);

    // 2x2 grid navigation on Victory & Failed: Down/Up moves vertically (±2), Left/Right moves horizontally (±1)
    hud.update(makeSnapshot(sim, "victory", "xbox", false), sim);
    expect(hud.getFocusIndex()).toBe(0);
    hud.handleMenuInput(nav({ down: true }));
    expect(hud.getFocusIndex()).toBe(2); // Next Mission (0) -> Mission Select (2)
    hud.handleMenuInput(nav({ right: true }));
    expect(hud.getFocusIndex()).toBe(3); // Mission Select (2) -> Return to Launcher (3)
    hud.handleMenuInput(nav({ up: true }));
    expect(hud.getFocusIndex()).toBe(1); // Return to Launcher (3) -> Retry Mission (1)
    hud.handleMenuInput(nav({ left: true }));
    expect(hud.getFocusIndex()).toBe(0); // Retry Mission (1) -> Next Mission (0)

    // Failed overlay with disabled Retry From Prep (0): pressing Up from Mission Select (2) skips 0 -> lands on Restart (1)
    hud.update(makeSnapshot(sim, "failed", "xbox", false), sim);
    expect(hud.getFocusIndex()).toBe(1);
    hud.handleMenuInput(nav({ down: true }));
    expect(hud.getFocusIndex()).toBe(3);
    hud.handleMenuInput(nav({ left: true }));
    expect(hud.getFocusIndex()).toBe(2);
    hud.handleMenuInput(nav({ up: true }));
    expect(hud.getFocusIndex()).toBe(1);
  });

  it("preserves vehicle hint DOM nodes across speed ticks, guards hotbar driving toggle, and zeroes idle DOM churn", () => {
    const { root, hud } = createHarness();
    const sim = new TeardownSimulation("lee-chemicals", false);
    sim.enterVehicle("lc-dump-truck");

    const baseSnap = makeSnapshot(sim, "none", "keyboard-mouse", true);
    const withSpeed = (speedKmh: number, inputMode: InputMode = "keyboard-mouse"): HudSnapshot => ({
      ...baseSnap,
      inputMode,
      activeVehicle: {
        id: "lc-dump-truck",
        label: "Heavy Dump Truck",
        speedKmh,
      },
    });

    hud.update(withSpeed(10), sim);

    const vehicleBadge = root.findOne((el) => el.dataset["hudField"] === "vehicle");
    const vehicleSpeedEl = vehicleBadge.findOne((el) => el.classList.contains("td-veh-speed"));
    const vehicleHintsEl = vehicleBadge.findOne((el) => el.classList.contains("td-veh-hints"));
    const hotbarWrapEl = root.findOne((el) => el.classList.contains("td-hotbar-wrap"));
    const activeHudEl = root.findOne((el) => el.classList.contains("td-active-hud"));
    const firstSlotEl = root.findOne((el) => el.dataset["toolId"] === "sledgehammer");

    expect(vehicleSpeedEl.textContent).toBe("10 KM/H");
    expect(hotbarWrapEl.classList.contains("driving")).toBe(true);
    const initialHintChildren = [...vehicleHintsEl.children];
    expect(initialHintChildren.length).toBeGreaterThan(0);

    const hotbarToggleSpy = vi.spyOn(hotbarWrapEl.classList, "toggle");
    const activeHudToggleSpy = vi.spyOn(activeHudEl.classList, "toggle");
    const slotToggleSpy = vi.spyOn(firstSlotEl.classList, "toggle");

    // Sequential speed changes must only mutate speed text — never rebuild hints or re-toggle driving/hotbar classes
    hud.update(withSpeed(11), sim);
    hud.update(withSpeed(12), sim);
    hud.update(withSpeed(12), sim);

    expect(vehicleSpeedEl.textContent).toBe("12 KM/H");
    expect(vehicleHintsEl.children).toHaveLength(initialHintChildren.length);
    for (let i = 0; i < initialHintChildren.length; i += 1) {
      expect(vehicleHintsEl.children[i]).toBe(initialHintChildren[i]);
    }
    expect(hotbarToggleSpy).not.toHaveBeenCalled();
    expect(activeHudToggleSpy).not.toHaveBeenCalled();
    expect(slotToggleSpy).not.toHaveBeenCalled();

    // Switching input mode updates static vehicle hints to Xbox SVG glyphs
    hud.update(withSpeed(12, "xbox"), sim);
    expect(vehicleHintsEl.findAll((el) => Boolean(el.dataset["xboxGlyph"]))).toHaveLength(3);
    expect(hotbarToggleSpy).not.toHaveBeenCalled();

    // Exiting vehicle toggles driving class off exactly once
    hud.update({ ...baseSnap, inputMode: "xbox", activeVehicle: null }, sim);
    expect(hotbarWrapEl.classList.contains("driving")).toBe(false);
    expect(hotbarToggleSpy).toHaveBeenCalledTimes(1);

    // Primitive dirty-check still updates hotbar when tool or ammo changes
    const prevAmmo = baseSnap.toolAmmo.shotgun;
    hud.update(
      {
        ...baseSnap,
        inputMode: "xbox",
        activeVehicle: null,
        selectedTool: "shotgun",
        toolAmmo: { ...baseSnap.toolAmmo, shotgun: (prevAmmo ?? 1) - 1 },
      },
      sim,
    );
    expect(root.findOne((el) => el.dataset["hudField"] === "tool-name").textContent).toContain(
      "SHOTGUN",
    );
    expect(slotToggleSpy).toHaveBeenCalledTimes(1);

    // Dispose releases blueprint map canvas backing store
    const mapCanvas = root.findOne((el) => el.dataset["mapCanvas"] === "true");
    expect(mapCanvas.width).toBe(520);
    expect(mapCanvas.height).toBe(520);
    hud.dispose();
    expect(mapCanvas.width).toBe(0);
    expect(mapCanvas.height).toBe(0);
  });

  it("falls back to local mute toggle only when onToggleMute is omitted", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const mock = createMockActions();
    const actionsWithoutMute: HudActions = {
      onSelectMission: mock.onSelectMission,
      onToggleSandbox: mock.onToggleSandbox,
      onToggleRelaxedTimer: mock.onToggleRelaxedTimer,
      onStartMission: mock.onStartMission,
      onResume: mock.onResume,
      onCloseMap: mock.onCloseMap,
      onSavePrepSnapshot: mock.onSavePrepSnapshot,
      onRetryFromPrep: mock.onRetryFromPrep,
      onRestartMission: mock.onRestartMission,
      onNextMission: mock.onNextMission,
      onReturnToTitle: mock.onReturnToTitle,
      onReturnToLauncher: mock.onReturnToLauncher,
      onSelectTool: mock.onSelectTool,
    };
    const hud = new TeardownHud(container as unknown as HTMLElement, actionsWithoutMute);
    const root = container.findOne((el) => el.dataset["teardownHud"] === "true");
    const sim = new TeardownSimulation("lee-chemicals", false);

    hud.update(makeSnapshot(sim, "pause", "keyboard-mouse", false), sim);
    const muteBtn = root.findOne((el) => el.dataset["pauseAction"] === "mute");
    expect(muteBtn.textContent).toContain("MUTE AUDIO");

    muteBtn.dispatch("click");
    expect(muteBtn.textContent).toContain("UNMUTE AUDIO");

    // Keyboard activation of mute button (index 4) toggles back
    hud.setFocusIndex(4);
    hud.handleMenuInput(nav({ confirm: true }));
    expect(muteBtn.textContent).toContain("MUTE AUDIO");

    hud.dispose();
  });
});
