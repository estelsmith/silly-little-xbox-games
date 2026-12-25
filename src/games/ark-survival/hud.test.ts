import { describe, expect, it, vi } from "vitest";
import { CRAFT_RECIPES, ENGRAM_SPECS } from "./constants.ts";
import {
  ArkHud,
  computeDistanceMeters,
  computeRelativeBearingDeg,
  formatHeadingCardinal,
} from "./hud.ts";
import { ArkSimulation } from "./simulation.ts";
import type { ArkSnapshot, HudActions } from "./types.ts";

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
  };
}

function createHarness(sim?: ArkSimulation): {
  doc: FakeDocument;
  container: FakeElement;
  root: FakeElement;
  actions: MockHudActions;
  sim: ArkSimulation;
  hud: ArkHud;
} {
  const doc = new FakeDocument();
  const container = doc.createElement("div");
  doc.body.appendChild(container);
  const actions = createMockActions();
  const activeSim = sim ?? new ArkSimulation(null);
  const hud = new ArkHud(container as unknown as HTMLElement, actions, 1280, 720);
  const root = container.children[0];
  if (!root) {
    throw new Error("Expected HUD root element to be mounted");
  }
  return { doc, container, root, actions, sim: activeSim, hud };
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
});

describe("ArkHud headless safety & lifecycle", () => {
  it("handles bare/headless stub containers safely without throwing", () => {
    const actions = createMockActions();
    const sim = new ArkSimulation(null);
    const snap = sim.getSnapshot();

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

  it("never injects backdrop-filter CSS, scales via resize(), and cleans up idempotently on dispose()", () => {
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

    expect(() => {
      hud.resize(1280, 720);
      hud.update(sim.getSnapshot(), "xbox");
    }).not.toThrow();
  });
});

describe("ArkHud Title, Playing HUD, Implant Menu, Pause, Death & Ascension", () => {
  it("renders title screen, toggles Continue Island based on hasSavedRun, and dispatches clicks", () => {
    const { root, actions, sim, hud } = createHarness();
    const snap = sim.getSnapshot();

    hud.update(snap, "keyboard-mouse", 0);
    const titleOverlay = root.findAll((el) => el.dataset["overlay"] === "title")[0];
    expect(titleOverlay?.classList.contains("visible")).toBe(true);

    const startBtn = root.findAll((el) => el.dataset["titleOption"] === "0")[0];
    const continueBtn = root.findAll((el) => el.dataset["titleOption"] === "1")[0];
    const launcherBtn = root.findAll((el) => el.dataset["titleOption"] === "2")[0];
    expect(startBtn?.classList.contains("selected")).toBe(true);
    expect(continueBtn?.classList.contains("ark-title-btn-hidden")).toBe(true);

    // Enable saved run, focus index 1 highlights Continue Island, switch to Xbox hints
    hud.update({ ...snap, hasSavedRun: true }, "xbox", 1);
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

  it("renders live gameplay HUD (clock, compass, vitals, hotbar, dino scan, mount vitals, prompts & vignettes)", () => {
    const { root, actions, sim, hud } = createHarness();
    sim.startNewRun();
    sim.grantStarterKit();
    sim.placeStructureDirect("campfire", 0, -64, 0);
    sim.placeStructureDirect("thatch-hut", 2, -62, 0);
    const dinoId = sim.spawnOrFocusDino("trike", { x: 0, z: -60, knockedOut: true });
    sim.setPlayerPose(0, null, -65, 0, 0);

    const baseSnap = sim.getSnapshot();
    const enrichedSnap: ArkSnapshot = {
      ...baseSnap,
      focusedDinoId: dinoId,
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
      deathBeacon: { x: -10, y: 1, z: -50, active: true },
      player: {
        ...baseSnap.player,
        hp: 24,
        stamina: 15,
        food: 18,
        water: 20,
        isCold: true,
        nearFire: true,
        sheltered: true,
        venomTimer: 2.5,
        hurtFlash: 0.5,
      },
      toast: { text: "Trike knocked unconscious!", tone: "tame", remaining: 3 },
    };

    hud.update(enrichedSnap, "xbox");

    const playingHud = root.findAll((el) => el.dataset["hud"] === "playing")[0];
    expect(playingHud?.classList.contains("visible")).toBe(true);

    const clockEl = root.findAll((el) => el.dataset["hudField"] === "clock")[0];
    expect(clockEl?.textContent).toContain("Day 1");

    const biomeEl = root.findAll((el) => el.dataset["hudField"] === "biome")[0];
    expect(biomeEl?.textContent).toBe("South Beach");

    const toastEl = root.findAll((el) => el.dataset["hudField"] === "toast")[0];
    expect(toastEl?.classList.contains("visible")).toBe(true);
    expect(toastEl?.classList.contains("tame")).toBe(true);

    // Vignettes
    const hurtVig = root.findAll((el) => el.dataset["hudField"] === "hurt-vignette")[0];
    const coldVig = root.findAll((el) => el.dataset["hudField"] === "cold-vignette")[0];
    const venomVig = root.findAll((el) => el.dataset["hudField"] === "venom-vignette")[0];
    expect(hurtVig?.style["opacity"]).toBe("0.5");
    expect(coldVig?.style["opacity"]).toBe("0.75");
    expect(venomVig?.style["opacity"]).toBe("0.8");

    // Dino scan bracket shows unconscious Trike with Torpor & Taming bars
    const dinoScan = root.findAll((el) => el.dataset["hudField"] === "dino-scan")[0];
    expect(dinoScan?.classList.contains("visible")).toBe(true);
    expect(dinoScan?.classList.contains("unconscious")).toBe(true);
    expect(dinoScan?.textContent).toContain("Triceratops");
    expect(dinoScan?.textContent).toContain("UNCONSCIOUS");

    // Context prompt in Xbox mode shows Xbox glyphs (X + Y for unconscious dino)
    const promptEl = root.findAll((el) => el.dataset["hudField"] === "prompt")[0];
    expect(promptEl?.classList.contains("visible")).toBe(true);
    expect(promptEl?.findAll((el) => el.dataset["xboxGlyph"] === "X")).toHaveLength(1);
    expect(promptEl?.findAll((el) => el.dataset["xboxGlyph"] === "Y")).toHaveLength(1);

    // Hotbar click dispatches onSelectHotbarSlot
    const slots = root.findAll((el) => el.dataset["hotbarSlot"] !== undefined);
    expect(slots).toHaveLength(6);
    expect(slots[0]?.dataset["active"]).toBe("true");
    slots[3]?.dispatch("click");
    expect(actions.onSelectHotbarSlot).toHaveBeenCalledWith(3);

    // Mount dino -> Mount Vitals card appears, Dino Scan hides for mounted dino
    sim.tameDino(dinoId);
    sim.mountDino(dinoId);
    hud.update(sim.getSnapshot(), "keyboard-mouse");

    const mountCard = root.findAll((el) => el.dataset["hudField"] === "mount-vitals")[0];
    expect(mountCard?.classList.contains("visible")).toBe(true);
    expect(mountCard?.textContent).toContain("Triceratops");
    expect(mountCard?.textContent).toContain("Horned Charge");
    expect(mountCard?.findAll((el) => el.classList.contains("ark-keycap")).length).toBeGreaterThan(
      0,
    );

    // Switch mount hints to Xbox mode
    hud.update(sim.getSnapshot(), "xbox");
    expect(mountCard?.findAll((el) => el.dataset["xboxGlyph"] === "LT")).toHaveLength(1);
    expect(mountCard?.findAll((el) => el.dataset["xboxGlyph"] === "Y")).toHaveLength(1);

    // Dismount and test invalid placement prompt
    sim.dismountDino();
    hud.update(
      {
        ...sim.getSnapshot(),
        focusedDinoId: null,
        toast: null,
        player: { ...sim.getSnapshot().player, placementKind: "campfire", placementValid: false },
        prompt: {
          kind: "placement",
          title: "Place Campfire",
          primaryLabel: "Invalid Slope / Ground",
          secondaryLabel: "Cancel (Refund)",
          targetId: null,
        },
      },
      "keyboard-mouse",
    );
    expect(mountCard?.classList.contains("visible")).toBe(false);
    expect(promptEl?.classList.contains("invalid")).toBe(true);
    expect(toastEl?.classList.contains("visible")).toBe(false);

    hud.dispose();
  });

  it("renders Implant Menu across all 4 tabs and dispatches tab, craft, engram, dino & close callbacks", () => {
    const { root, actions, sim, hud } = createHarness();
    sim.startNewRun();
    sim.openImplant("craft");

    hud.update(sim.getSnapshot(), "keyboard-mouse");
    const implantOverlay = root.findAll((el) => el.dataset["overlay"] === "implant")[0];
    expect(implantOverlay?.classList.contains("visible")).toBe(true);

    // Craft tab renders all recipes
    const craftCards = root.findAll((el) => el.dataset["implantItem"] !== undefined);
    expect(craftCards).toHaveLength(CRAFT_RECIPES.length);
    craftCards[0]?.dispatch("click");
    expect(actions.onSelectImplantItem).toHaveBeenCalledWith(0);
    expect(actions.onCraftRecipe).toHaveBeenCalledWith("stone-pick");

    // Click Engrams tab button
    const engramsTabBtn = root.findAll((el) => el.dataset["implantTab"] === "engrams")[0];
    engramsTabBtn?.dispatch("click");
    expect(actions.onSelectImplantTab).toHaveBeenCalledWith("engrams");

    // Switch simulation to Engrams tab & render in Xbox mode
    sim.setImplantTab("engrams");
    hud.update(sim.getSnapshot(), "xbox");
    const engramCards = root.findAll((el) => el.dataset["implantItem"] !== undefined);
    expect(engramCards).toHaveLength(ENGRAM_SPECS.length);
    engramCards[0]?.dispatch("click");
    expect(actions.onUnlockEngram).toHaveBeenCalledWith("stone-pick");

    // Dinos tab: empty state first
    sim.setImplantTab("dinos");
    hud.update(sim.getSnapshot(), "xbox");
    expect(implantOverlay?.textContent).toContain("No dinosaurs tamed yet");

    // Tame a dino -> Dinos tab renders card with Follow/Stay buttons
    sim.grantStarterKit();
    const dodoId = sim.spawnOrFocusDino("dodo", { tamed: true });
    hud.update(sim.getSnapshot(), "xbox");
    const stayBtn = root.findAll((el) => el.dataset["dinoOrder"] === "stay")[0];
    const followBtn = root.findAll((el) => el.dataset["dinoOrder"] === "follow")[0];
    stayBtn?.dispatch("click");
    followBtn?.dispatch("click");
    expect(actions.onCommandDino).toHaveBeenCalledWith(dodoId, "stay");
    expect(actions.onCommandDino).toHaveBeenCalledWith(dodoId, "follow");

    // Island tab
    sim.setImplantTab("island");
    hud.update(sim.getSnapshot(), "keyboard-mouse");
    expect(implantOverlay?.textContent).toContain("OBELISK TRIBUTE & ASCENSION");
    expect(implantOverlay?.textContent).toContain("ISLAND BIOMES & TAMING GUIDE");

    // Close button
    const closeBtn = root.findAll((el) => el.dataset["implantAction"] === "close")[0];
    closeBtn?.dispatch("click");
    expect(actions.onCloseImplant).toHaveBeenCalledTimes(1);

    hud.dispose();
  });

  it("renders dual-card Pause overlay in both Xbox and Keyboard/Mouse modes and dispatches options", () => {
    const { root, actions, sim, hud } = createHarness();
    sim.startNewRun();
    sim.setPaused(true);
    const pauseSnap = sim.getSnapshot();

    hud.update(pauseSnap, "xbox", 1);
    const pauseOverlay = root.findAll((el) => el.dataset["overlay"] === "paused")[0];
    expect(pauseOverlay?.classList.contains("visible")).toBe(true);

    const ctrlCard = root.findAll((el) => el.dataset["pauseControlsCard"] === "true")[0];
    const tipsCard = root.findAll((el) => el.dataset["pauseTipsCard"] === "true")[0];
    expect(ctrlCard?.findAll((el) => el.dataset["xboxGlyph"] !== undefined).length).toBeGreaterThan(
      8,
    );
    expect(tipsCard?.findAll((el) => el.dataset["xboxGlyph"] !== undefined).length).toBeGreaterThan(
      4,
    );

    const pauseOpt1 = root.findAll((el) => el.dataset["pauseOption"] === "1")[0];
    expect(pauseOpt1?.classList.contains("selected")).toBe(true);

    // Switch to Keyboard & Mouse mode
    hud.update(pauseSnap, "keyboard-mouse", 0);
    expect(ctrlCard?.findAll((el) => el.classList.contains("ark-keycap")).length).toBeGreaterThan(
      8,
    );
    expect(tipsCard?.findAll((el) => el.classList.contains("ark-keycap")).length).toBeGreaterThan(
      4,
    );

    root.findAll((el) => el.dataset["pauseOption"] === "0")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["pauseOption"] === "1")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["pauseOption"] === "2")[0]?.dispatch("click");
    expect(actions.onResume).toHaveBeenCalledTimes(1);
    expect(actions.onResetRun).toHaveBeenCalledTimes(1);
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(1);

    hud.dispose();
  });

  it("renders Death and Ascension overlays and dispatches all callbacks", () => {
    const { root, actions, sim, hud } = createHarness();
    sim.startNewRun();
    sim.triggerDeath();

    hud.update(sim.getSnapshot(), "keyboard-mouse", 0);
    const deathOverlay = root.findAll((el) => el.dataset["overlay"] === "dead")[0];
    expect(deathOverlay?.classList.contains("visible")).toBe(true);
    const respawnBtn = root.findAll((el) => el.dataset["deathAction"] === "respawn")[0];
    expect(respawnBtn?.textContent).toContain("South Beach");
    respawnBtn?.dispatch("click");
    root.findAll((el) => el.dataset["deathAction"] === "launcher")[0]?.dispatch("click");
    expect(actions.onRespawn).toHaveBeenCalledTimes(1);
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(1);

    // With Thatch Hut built, respawn label adapts to Thatch Hut Bed
    sim.respawnPlayer();
    sim.placeStructureDirect("thatch-hut", 0, -60, 0);
    sim.triggerDeath();
    hud.update(sim.getSnapshot(), "xbox", 1);
    expect(respawnBtn?.textContent).toContain("Thatch Hut Bed");

    // Ascension Victory overlay
    sim.respawnPlayer();
    sim.grantStarterKit();
    sim.triggerAscension();
    hud.update(sim.getSnapshot(), "keyboard-mouse", 0);
    const ascendOverlay = root.findAll((el) => el.dataset["overlay"] === "ascended")[0];
    expect(ascendOverlay?.classList.contains("visible")).toBe(true);

    const rankEl = root.findAll((el) => el.dataset["ascendField"] === "rank")[0];
    expect(["S", "A", "B", "C"]).toContain(rankEl?.textContent);
    const scoreEl = root.findAll((el) => el.dataset["ascendField"] === "score")[0];
    expect(scoreEl?.textContent).toContain("PTS");

    root.findAll((el) => el.dataset["ascendAction"] === "continue")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["ascendAction"] === "new-run")[0]?.dispatch("click");
    root.findAll((el) => el.dataset["ascendAction"] === "launcher")[0]?.dispatch("click");
    expect(actions.onContinueSandbox).toHaveBeenCalledTimes(1);
    expect(actions.onStartNew).toHaveBeenCalledTimes(1);
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(2);

    hud.dispose();
  });

  it("avoids redundant DOM writes when snapshot values are unchanged", () => {
    const { root, sim, hud } = createHarness();
    sim.startNewRun();
    const snap = sim.getSnapshot();

    hud.update(snap, "keyboard-mouse");
    const clockEl = root.findAll((el) => el.dataset["hudField"] === "clock")[0];
    expect(clockEl).toBeDefined();
    if (clockEl) {
      clockEl.textContent = "SENTINEL";
    }
    hud.update(snap, "keyboard-mouse");
    expect(clockEl?.textContent).toBe("SENTINEL");

    // Owned permanent tools show OWNED badge in Craft tab and compass tracks latest Thatch Hut bed
    sim.grantStarterKit();
    sim.placeStructureDirect("thatch-hut", 0, -56, 0);
    sim.placeStructureDirect("thatch-hut", 0, -20, 0);
    sim.setPlayerPose(0, null, -66, 0, 0);
    sim.openImplant("craft");
    hud.update(sim.getSnapshot(), "keyboard-mouse");
    const pickCard = root.findAll((el) => el.dataset["recipeId"] === "stone-pick")[0];
    expect(pickCard?.textContent).toContain("OWNED");

    sim.closeImplant();
    hud.update(sim.getSnapshot(), "xbox");
    const compassEl = root.findAll((el) => el.dataset["hudField"] === "compass")[0];
    // Distance to latest hut (-20 from -66 = 46m), not oldest hut (-56 from -66 = 10m)
    expect(compassEl?.textContent).toContain("⌂ 46m");
    const hotbarHints = root.findAll((el) => el.classList.contains("ark-hotbar-hints"))[0];
    expect(hotbarHints?.textContent).toContain("↓ Whistle");

    hud.dispose();
  });

  it("keeps mountHintsEl DOM nodes intact across mount stamina and HP ticks, rebuilding only on species or inputMode change", () => {
    const { root, sim, hud } = createHarness();
    sim.startNewRun();
    sim.grantStarterKit();
    const trikeId = sim.spawnOrFocusDino("trike", { x: 0, z: -60, tamed: true });
    const parasaurId = sim.spawnOrFocusDino("parasaur", { x: 4, z: -60, tamed: true });
    sim.mountDino(trikeId);

    const baseSnap = sim.getSnapshot();
    hud.update(baseSnap, "keyboard-mouse");

    const mountCard = root.findAll((el) => el.dataset["hudField"] === "mount-vitals")[0];
    const mountHints = root.findAll((el) => el.classList.contains("ark-mount-hints"))[0];
    expect(mountCard?.classList.contains("visible")).toBe(true);
    expect(mountHints).toBeDefined();
    const initialChildren = [...(mountHints?.children ?? [])];
    expect(initialChildren.length).toBeGreaterThan(0);

    // Simulate 5 frames of mount stamina drain and HP ticks with unchanged species & inputMode
    for (let tick = 1; tick <= 5; tick += 1) {
      const nextSnap: ArkSnapshot = {
        ...baseSnap,
        dinos: baseSnap.dinos.map((d) =>
          d.id === trikeId
            ? {
                ...d,
                stamina: Math.max(0, d.stamina - tick * 7),
                hp: Math.max(10, d.hp - tick * 5),
              }
            : d,
        ),
      };
      hud.update(nextSnap, "keyboard-mouse");

      expect(mountHints?.children).toHaveLength(initialChildren.length);
      for (let i = 0; i < initialChildren.length; i += 1) {
        expect(mountHints?.children[i]).toBe(initialChildren[i]);
      }
    }
    expect(mountCard?.textContent).toContain("Horned Charge");

    // Switching inputMode rebuilds mountHints with Xbox glyphs
    hud.update(baseSnap, "xbox");
    expect(mountHints?.children[0]).not.toBe(initialChildren[0]);
    expect(mountHints?.findAll((el) => el.dataset["xboxGlyph"] === "LT")).toHaveLength(1);
    const xboxChildren = [...(mountHints?.children ?? [])];

    // Switching mounted species rebuilds mountHints with new species special ability
    sim.dismountDino();
    sim.mountDino(parasaurId);
    hud.update(sim.getSnapshot(), "xbox");
    expect(mountHints?.children[0]).not.toBe(xboxChildren[0]);
    expect(mountHints?.textContent).toContain("Predator Ping");

    hud.dispose();
  });

  it("performs zero DOM mutations across consecutive hud.update() calls with unchanged snapshots", () => {
    const { root, sim, hud } = createHarness();
    sim.startNewRun();
    sim.grantStarterKit();
    sim.placeStructureDirect("thatch-hut", 0, -40, 0);
    const trikeId = sim.spawnOrFocusDino("trike", { x: 0, z: -60, tamed: true });
    const wildId = sim.spawnOrFocusDino("dodo", { x: 2, z: -60 });
    sim.mountDino(trikeId);

    const baseSnap = sim.getSnapshot();
    const richSnap: ArkSnapshot = {
      ...baseSnap,
      focusedDinoId: wildId,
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
      toast: { text: "Steady state check", tone: "info", remaining: 2 },
    };

    // Initial render populates all caches
    hud.update(richSnap, "xbox");

    // Spy on DOM mutation methods across every mounted element under root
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

    // Multiple consecutive steady-state frames must cause zero DOM mutations
    hud.update(richSnap, "xbox");
    hud.update(richSnap, "xbox");
    hud.update(richSnap, "xbox");
    expect(mutations).toBe(0);

    // Changing a single hotbar slot still updates cleanly
    const updatedSnap: ArkSnapshot = {
      ...richSnap,
      player: { ...richSnap.player, selectedSlot: 2 },
    };
    hud.update(updatedSnap, "xbox");
    expect(mutations).toBeGreaterThan(0);
    const slot2 = root.findAll((el) => el.dataset["hotbarSlot"] === "2")[0];
    expect(slot2?.dataset["active"]).toBe("true");

    hud.dispose();
  });
});
