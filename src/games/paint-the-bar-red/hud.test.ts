import { describe, expect, it, vi } from "vitest";
import {
  BarHud,
  BarHudInputBridge,
  createBarHudInputFromSim,
  formatBarClock,
  type BarHudInput,
  type BarHudSimOptions,
} from "./hud.ts";
import { BrawlSimulation } from "./simulation.ts";

class FakeClassList {
  private readonly classes = new Set<string>();

  setFromString(value: string): void {
    this.classes.clear();
    for (const part of value.split(/\s+/)) {
      if (part) this.classes.add(part);
    }
  }

  toString(): string {
    return Array.from(this.classes).join(" ");
  }

  contains(name: string): boolean {
    return this.classes.has(name);
  }

  add(name: string): void {
    this.classes.add(name);
  }

  remove(name: string): void {
    this.classes.delete(name);
  }

  toggle(name: string, force?: boolean): boolean {
    if (force === undefined) {
      if (this.classes.has(name)) {
        this.classes.delete(name);
        return false;
      }
      this.classes.add(name);
      return true;
    }
    if (force) {
      this.classes.add(name);
      return true;
    }
    this.classes.delete(name);
    return false;
  }
}

class FakeElement {
  readonly tagName: string;
  readonly ownerDocument: FakeDocument;
  readonly dataset: Record<string, string | undefined> = {};
  readonly style: Record<string, string> = {};
  readonly classList = new FakeClassList();
  readonly children: FakeElement[] = [];
  readonly attributes = new Map<string, string>();
  private readonly listeners = new Map<
    string,
    ((event: { button: number; stopPropagation: () => void }) => void)[]
  >();
  parentNode: FakeElement | null = null;
  type = "";
  tabIndex = 0;
  src = "";
  alt = "";
  draggable = false;
  private _textContent = "";

  constructor(tagName: string, doc: FakeDocument) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = doc;
  }

  get className(): string {
    return this.classList.toString();
  }

  set className(value: string) {
    this.classList.setFromString(value);
  }

  get textContent(): string {
    if (this.children.length === 0) {
      return this._textContent;
    }
    return this._textContent + this.children.map((c) => c.textContent).join("");
  }

  set textContent(value: string) {
    this._textContent = value;
    for (const child of this.children) {
      child.parentNode = null;
    }
    this.children.length = 0;
  }

  appendChild(child: FakeElement): FakeElement {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  remove(): void {
    if (!this.parentNode) return;
    const idx = this.parentNode.children.indexOf(this);
    if (idx >= 0) {
      this.parentNode.children.splice(idx, 1);
    }
    this.parentNode = null;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  addEventListener(
    type: string,
    fn: (event: { button: number; stopPropagation: () => void }) => void,
  ): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  dispatch(type: string, eventInit?: { button?: number }): void {
    const list = this.listeners.get(type) ?? [];
    const button = eventInit?.button ?? 0;
    for (const fn of list) {
      fn({ button, stopPropagation: () => {} });
    }
  }

  findAll(predicate: (el: FakeElement) => boolean): FakeElement[] {
    const out: FakeElement[] = [];
    const visit = (el: FakeElement): void => {
      if (predicate(el)) out.push(el);
      for (const child of el.children) {
        visit(child);
      }
    };
    visit(this);
    return out;
  }

  findOne(predicate: (el: FakeElement) => boolean): FakeElement | null {
    return this.findAll(predicate)[0] ?? null;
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

  createElementNS(_namespace: string, tag: string): FakeElement {
    return new FakeElement(tag, this);
  }
}

function createDomHarness() {
  const doc = new FakeDocument();
  const container = doc.createElement("div");
  doc.body.appendChild(container);
  return { doc, container: container as unknown as HTMLElement, rawContainer: container };
}

describe("formatBarClock", () => {
  it("formats elapsed seconds as zero-padded MM:SS", () => {
    expect(formatBarClock(0)).toBe("00:00");
    expect(formatBarClock(65.9)).toBe("01:05");
    expect(formatBarClock(-10)).toBe("00:00");
  });
});

describe("BarHud", () => {
  it("safely degrades to no-op when mounted inside a minimal headless stub container", () => {
    const stubContainer = {
      ownerDocument: {
        createElement: () => ({ style: {}, dataset: {} }),
      },
      appendChild: () => {},
    } as unknown as HTMLElement;

    const sim = new BrawlSimulation(true, null);
    const hud = new BarHud(stubContainer);
    expect(() => {
      hud.resize(1280, 720);
      hud.update(createBarHudInputFromSim(sim, { useXboxControls: true }));
      hud.dispose();
      hud.dispose();
    }).not.toThrow();
  });

  it("renders title menu overlay, best records, how-to-play drawer, and dispatches click/hover callbacks", () => {
    const { doc, container, rawContainer } = createDomHarness();
    const onSelectMenuOption = vi.fn();
    const onHoverMenuOption = vi.fn();
    const hud = new BarHud(container, { onSelectMenuOption, onHoverMenuOption });
    const sim = new BrawlSimulation(true, null);
    sim.records = { bestScore: 5200, bestTimeSec: 94, bestCombo: 14, wins: 2 };

    hud.update(createBarHudInputFromSim(sim, { useXboxControls: true }));

    const menuOverlay = rawContainer.findOne((el) => el.dataset["overlay"] === "menu");
    expect(menuOverlay?.classList.contains("visible")).toBe(true);

    const recordStrip = rawContainer.findOne((el) => el.dataset["hudField"] === "best-record");
    expect(recordStrip?.classList.contains("visible")).toBe(true);
    expect(recordStrip?.textContent).toContain("5,200");
    expect(recordStrip?.textContent).toContain("01:34");

    // Xbox glyphs present in menu footer
    const footer = rawContainer.findOne((el) => el.dataset["hudField"] === "menu-footer");
    expect(footer?.findAll((el) => el.dataset["xboxGlyph"] !== undefined).length).toBeGreaterThan(
      0,
    );

    // Toggle How To Play drawer & switch to keyboard-mouse controls
    sim.howToPlayOpen = true;
    sim.menuSelectedIndex = 1;
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false }));

    const drawer = rawContainer.findOne((el) => el.dataset["hudField"] === "how-to-play-drawer");
    expect(drawer?.classList.contains("visible")).toBe(true);

    const howToBtn = rawContainer.findOne((el) => el.dataset["menuOption"] === "how-to-play");
    expect(howToBtn?.classList.contains("selected")).toBe(true);

    const startBtn = rawContainer.findOne((el) => el.dataset["menuOption"] === "start");
    startBtn?.dispatch("mouseenter");
    startBtn?.dispatch("click");
    expect(onHoverMenuOption).toHaveBeenCalledWith(0);
    expect(onSelectMenuOption).toHaveBeenCalledWith("start");

    // Clean disposal removes HUD root and injected <style>
    expect(doc.head.children.length).toBe(1);
    hud.dispose();
    expect(doc.head.children.length).toBe(0);
    expect(rawContainer.children.length).toBe(0);
  });

  it("updates playing HUD fields, rage states, pickup prompt, boss banner, and pointer-lock prompt", () => {
    const { container, rawContainer } = createDomHarness();
    const onPointerLockRequest = vi.fn();
    const hud = new BarHud(container, { onPointerLockRequest });
    const sim = new BrawlSimulation(false, null);

    // Calm phase initial frame (desktop, unlocked mouse)
    hud.update(
      createBarHudInputFromSim(sim, {
        useXboxControls: false,
        gamepadConnected: false,
        pointerLocked: false,
      }),
    );

    expect(rawContainer.findOne((el) => el.dataset["hudField"] === "alive")?.textContent).toBe(
      "22 ALIVE",
    );
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "brawl-status")?.textContent,
    ).toBe("CALM BAR — START A FIGHT");
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "weapon-name")?.textContent,
    ).toBe("FISTS");
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "weapon-durability")?.textContent,
    ).toBe("∞");

    const lockBtn = rawContainer.findOne((el) => el.dataset["hudField"] === "pointer-lock-prompt");
    expect(lockBtn?.classList.contains("visible")).toBe(true);
    lockBtn?.dispatch("click");
    expect(onPointerLockRequest).toHaveBeenCalledTimes(1);

    // Brawl active, Boss active, Moose Machete equipped, 65 Rage (Shockwave ready), pickup targeted, Xbox controls
    sim.triggerBrawl();
    sim.activateBoss();
    sim.equipWeapon("machete");
    sim.weaponDurability = 9;
    sim.setRage(65);
    sim.combo = 5;
    sim.score = 1250;
    sim.enemyInStrikeRange = true;
    sim.targetedPickup = {
      id: "moose-machete",
      weaponId: "machete",
      name: "Moose Machete",
      isMooseMachete: true,
      distance: 1.5,
    };

    const brawlInput: BarHudInput = {
      ...createBarHudInputFromSim(sim, {
        useXboxControls: true,
        gamepadConnected: true,
        pointerLocked: false,
        killFeed: ["KNOCKED OUT KNUCKLES", "PARRY!"],
      }),
      targetedPickupDurability: 12,
      targetedPickupMaxDurability: 12,
    };
    hud.update(brawlInput);

    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "brawl-status")?.textContent,
    ).toContain("BIG RED ACTIVE");
    const bossBanner = rawContainer.findOne((el) => el.dataset["hudField"] === "boss-banner");
    expect(bossBanner?.classList.contains("visible")).toBe(true);
    expect(bossBanner?.textContent).toContain("BIG RED");

    expect(rawContainer.findOne((el) => el.dataset["hudField"] === "combo")?.textContent).toBe(
      "5× COMBO",
    );
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "killfeed")?.children.length,
    ).toBe(2);

    const pickupPrompt = rawContainer.findOne((el) => el.dataset["hudField"] === "pickup-prompt");
    expect(pickupPrompt?.classList.contains("visible")).toBe(true);
    expect(pickupPrompt?.classList.contains("moose")).toBe(true);
    expect(pickupPrompt?.textContent).toContain("PULL MOOSE MACHETE • 100%");
    expect(pickupPrompt?.findOne((el) => el.dataset["xboxGlyph"] === "RB")).not.toBeNull();

    const rageStatus = rawContainer.findOne((el) => el.dataset["hudField"] === "rage-status");
    expect(rageStatus?.textContent).toContain("SHOCKWAVE READY");
    expect(rageStatus?.findOne((el) => el.dataset["xboxGlyph"] === "X")).not.toBeNull();

    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "weapon-durability")?.textContent,
    ).toBe("9 / 12");
    expect(lockBtn?.classList.contains("visible")).toBe(false);

    // Full 100 Rage -> Berserk ready; then trigger Berserk active countdown & test crosshair states
    sim.setRage(100);
    sim.isChargingAttack = true;
    sim.heavyChargeSec = 0.4;
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false, pointerLocked: true }));
    expect(rageStatus?.textContent).toContain("BERSERK READY");
    expect(
      rawContainer
        .findOne((el) => el.dataset["hudField"] === "crosshair")
        ?.classList.contains("charging"),
    ).toBe(true);

    sim.isChargingAttack = false;
    sim.isBlocking = true;
    sim.triggerPower("berserk");
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: true, gamepadConnected: true }));
    expect(rageStatus?.textContent).toContain("BERSERK 6.0s");
    expect(
      rawContainer
        .findOne((el) => el.dataset["hudField"] === "crosshair")
        ?.classList.contains("blocking"),
    ).toBe(true);

    // Low HP & damage flash vignette
    sim.berserkTimer = 0;
    sim.playerHp = 22;
    sim.damageFlashTimer = 0.25;
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: true, gamepadConnected: true }));
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "hp")?.classList.contains("low"),
    ).toBe(true);

    hud.resize(1920, 1080);
    const rootEl = rawContainer.findOne((el) => el.dataset["barHud"] === "true");
    expect(rootEl?.style["transform"]).toBe("translate(-50%, -50%) scale(1.5)");

    hud.dispose();
  });

  it("switches pause controls between Xbox glyphs and PC keycaps and fires pause/end callbacks", () => {
    const { container, rawContainer } = createDomHarness();
    const onSelectPauseOption = vi.fn();
    const onHoverPauseOption = vi.fn();
    const onSelectEndOption = vi.fn();
    const onHoverEndOption = vi.fn();

    const hud = new BarHud(container, {
      onSelectPauseOption,
      onHoverPauseOption,
      onSelectEndOption,
      onHoverEndOption,
    });
    const sim = new BrawlSimulation(false, null);

    // Pause mode with Xbox controls
    sim.setPaused(true);
    sim.pauseSelectedIndex = 1;
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: true }));

    const pauseOverlay = rawContainer.findOne((el) => el.dataset["overlay"] === "paused");
    expect(pauseOverlay?.classList.contains("visible")).toBe(true);
    const pauseCtrl = rawContainer.findOne((el) => el.dataset["pauseControls"] === "true");
    expect(pauseCtrl?.dataset["inputMode"]).toBe("xbox");
    expect(
      pauseCtrl?.findAll((el) => el.dataset["xboxGlyph"] !== undefined).length,
    ).toBeGreaterThan(5);

    // Switch pause to PC keycaps
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false }));
    expect(pauseCtrl?.dataset["inputMode"]).toBe("keyboard-mouse");
    expect(pauseCtrl?.findAll((el) => el.dataset["xboxGlyph"] !== undefined).length).toBe(0);

    const restartBtn = rawContainer.findOne((el) => el.dataset["pauseOption"] === "restart");
    expect(restartBtn?.classList.contains("selected")).toBe(true);
    restartBtn?.dispatch("mouseenter");
    restartBtn?.dispatch("click");
    expect(onHoverPauseOption).toHaveBeenCalledWith(1);
    expect(onSelectPauseOption).toHaveBeenCalledWith("restart");

    // Victory overlay
    sim.score = 4900;
    sim.maxCombo = 12;
    sim.parryCount = 4;
    sim.setVictory();
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false }));

    const endOverlay = rawContainer.findOne((el) => el.dataset["overlay"] === "end");
    expect(endOverlay?.classList.contains("visible")).toBe(true);
    expect(rawContainer.findOne((el) => el.dataset["hudField"] === "end-title")?.textContent).toBe(
      "TOWN PAINTED RED!",
    );
    expect(rawContainer.findOne((el) => el.dataset["hudField"] === "end-rank")?.textContent).toBe(
      "S",
    );

    // Defeat overlay
    sim.resetRun(false);
    sim.setDefeat();
    sim.endSelectedIndex = 2;
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false }));
    expect(rawContainer.findOne((el) => el.dataset["hudField"] === "end-title")?.textContent).toBe(
      "KNOCKED OUT",
    );
    expect(rawContainer.findOne((el) => el.dataset["hudField"] === "end-rank")?.textContent).toBe(
      "KO",
    );

    const launcherBtn = rawContainer.findOne((el) => el.dataset["endOption"] === "launcher");
    expect(launcherBtn?.classList.contains("selected")).toBe(true);
    launcherBtn?.dispatch("mouseenter");
    launcherBtn?.dispatch("click");
    expect(onHoverEndOption).toHaveBeenCalledWith(2);
    expect(onSelectEndOption).toHaveBeenCalledWith("launcher");

    hud.dispose();
  });

  it("renders 3-card scenario selector, per-level records, Xbox/PC hints, and fires onSelectLevel", () => {
    const { container, rawContainer } = createDomHarness();
    const onSelectLevel = vi.fn();
    const hud = new BarHud(container, { onSelectLevel });
    const sim = new BrawlSimulation(true, null);

    // Seed distinct per-level records (Biker Bar & Disco played, Prison unplayed)
    sim.allLevelRecords = {
      "biker-bar": { bestScore: 4800, bestTimeSec: 112, bestCombo: 12, wins: 1 },
      disco: { bestScore: 6150, bestTimeSec: 88, bestCombo: 18, wins: 2 },
      prison: { bestScore: 0, bestTimeSec: 0, bestCombo: 0, wins: 0 },
    };
    sim.records = sim.allLevelRecords["biker-bar"];

    // Initial render in Xbox mode on Biker Bar
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: true }));

    const selector = rawContainer.findOne((el) => el.dataset["levelSelector"] === "true");
    expect(selector?.classList.contains("visible")).toBe(true);

    const bikerCard = rawContainer.findOne((el) => el.dataset["levelCard"] === "biker-bar");
    const discoCard = rawContainer.findOne((el) => el.dataset["levelCard"] === "disco");
    const prisonCard = rawContainer.findOne((el) => el.dataset["levelCard"] === "prison");
    expect(bikerCard?.classList.contains("selected")).toBe(true);
    expect(discoCard?.classList.contains("selected")).toBe(false);
    expect(prisonCard?.classList.contains("selected")).toBe(false);

    // Per-level record badges on each card
    expect(
      rawContainer.findOne((el) => el.dataset["levelRecord"] === "biker-bar")?.textContent,
    ).toContain("4,800");
    expect(
      rawContainer.findOne((el) => el.dataset["levelRecord"] === "disco")?.textContent,
    ).toContain("6,150");
    expect(
      rawContainer.findOne((el) => el.dataset["levelRecord"] === "disco")?.textContent,
    ).toContain("01:28");
    expect(rawContainer.findOne((el) => el.dataset["levelRecord"] === "prison")?.textContent).toBe(
      "UNPLAYED",
    );

    // Xbox scenario switch hint uses LB/RB glyphs with zero PC keycaps
    const switchHint = rawContainer.findOne((el) => el.dataset["hudField"] === "level-switch-hint");
    expect(switchHint?.dataset["inputMode"]).toBe("xbox");
    expect(switchHint?.findOne((el) => el.dataset["xboxGlyph"] === "LB")).not.toBeNull();
    expect(switchHint?.findOne((el) => el.dataset["xboxGlyph"] === "RB")).not.toBeNull();
    expect(switchHint?.findAll((el) => el.classList.contains("bar-keycap")).length).toBe(0);

    // Clicking Disco & Prison cards fires onSelectLevel
    discoCard?.dispatch("click");
    prisonCard?.dispatch("click");
    expect(onSelectLevel).toHaveBeenNthCalledWith(1, "disco");
    expect(onSelectLevel).toHaveBeenNthCalledWith(2, "prison");

    // Switch sim to Disco + PC controls
    sim.selectLevel("disco", true);
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false }));
    expect(discoCard?.classList.contains("selected")).toBe(true);
    expect(bikerCard?.classList.contains("selected")).toBe(false);
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "menu-eyebrow")?.textContent,
    ).toBe("STUDIO '78 DISCO • JUNE 1978");
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "best-record")?.textContent,
    ).toContain("6,150");

    // PC switch hint has keycaps and zero Xbox glyphs
    expect(switchHint?.dataset["inputMode"]).toBe("keyboard-mouse");
    expect(switchHint?.findAll((el) => el.dataset["xboxGlyph"] !== undefined).length).toBe(0);
    expect(switchHint?.findAll((el) => el.classList.contains("bar-keycap")).length).toBeGreaterThan(
      0,
    );

    // Switch sim to Prison (unplayed -> left sidebar best record hidden, eyebrow updated)
    sim.selectLevel("prison", true);
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false }));
    expect(prisonCard?.classList.contains("selected")).toBe(true);
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "menu-eyebrow")?.textContent,
    ).toBe("CELLBLOCK 94 PRISON • OCTOBER 1994");
    expect(
      rawContainer
        .findOne((el) => el.dataset["hudField"] === "best-record")
        ?.classList.contains("visible"),
    ).toBe(false);

    // Opening How-To-Play drawer hides the bottom-right scenario strip so nothing overlaps
    sim.howToPlayOpen = true;
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false }));
    expect(selector?.classList.contains("visible")).toBe(false);

    hud.dispose();
  });

  it("renders dynamic playing badges, boss names, pause eyebrows, and victory titles for Disco & Prison", () => {
    const { container, rawContainer } = createDomHarness();
    const hud = new BarHud(container);
    const sim = new BrawlSimulation(false, null, "disco");

    // Disco calm -> brawl -> boss -> pause -> victory
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false }));
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "brawl-status")?.textContent,
    ).toBe("GROOVY NIGHT — START A FIGHT");

    sim.triggerBrawl();
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false }));
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "brawl-status")?.textContent,
    ).toBe("DISCO BRAWL!");

    sim.activateBoss();
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false }));
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "brawl-status")?.textContent,
    ).toBe("DISCO BRAWL • THE BLACK DRAGON ACTIVE!");
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "boss-banner")?.textContent,
    ).toContain("THE BLACK DRAGON");

    // Knocking out the Boss clears the "ACTIVE!" status badge & hides boss bar while brawl continues
    const discoBoss = sim.patrons.find((p) => p.archetype === "boss");
    if (discoBoss) {
      discoBoss.hp = 0;
      discoBoss.state = "downed";
    }
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false }));
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "brawl-status")?.textContent,
    ).toBe("DISCO BRAWL!");
    expect(
      rawContainer
        .findOne((el) => el.dataset["hudField"] === "boss-banner")
        ?.classList.contains("visible"),
    ).toBe(false);

    sim.setPaused(true);
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false }));
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "pause-eyebrow")?.textContent,
    ).toBe("STUDIO '78 DISCO");

    sim.setVictory();
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false }));
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "end-eyebrow")?.textContent,
    ).toBe("STUDIO '78 DISCO CLEARED");
    expect(rawContainer.findOne((el) => el.dataset["hudField"] === "end-title")?.textContent).toBe(
      "DISCO PAINTED RED!",
    );

    // Prison calm -> riot -> boss -> pause -> victory
    sim.selectLevel("prison", false);
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: true }));
    expect(rawContainer.findOne((el) => el.dataset["hudField"] === "alive")?.textContent).toBe(
      "24 ALIVE",
    );
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "brawl-status")?.textContent,
    ).toBe("CHOW TIME — START A FIGHT");

    sim.triggerBrawl();
    sim.activateBoss();
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: true }));
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "brawl-status")?.textContent,
    ).toBe("PRISON RIOT • IRON JAW ACTIVE!");
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "boss-banner")?.textContent,
    ).toContain("IRON JAW");

    sim.setPaused(true);
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: true }));
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "pause-eyebrow")?.textContent,
    ).toBe("CELLBLOCK 94 PRISON");

    sim.setVictory();
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: true }));
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "end-eyebrow")?.textContent,
    ).toBe("CELLBLOCK 94 PRISON CLEARED");
    expect(rawContainer.findOne((el) => el.dataset["hudField"] === "end-title")?.textContent).toBe(
      "PRISON PAINTED RED!",
    );

    hud.dispose();
  });

  it("uses GPU-composited scaleX transforms on HUD bars, shows BERSERK FISTS during Berserk, and stops mousedown on pointer-lock prompt", () => {
    const { container, rawContainer } = createDomHarness();
    const onPointerLockMouseDown = vi.fn();
    const onPointerLockRequest = vi.fn();
    const hud = new BarHud(container, { onPointerLockMouseDown, onPointerLockRequest });
    const sim = new BrawlSimulation(false, null);

    sim.equipWeapon("machete");
    sim.playerHp = 60;
    sim.playerStamina = 50;
    sim.setRage(100);
    const snap = sim.getStateSnapshot();
    hud.update(
      createBarHudInputFromSim(sim, {
        snapshot: snap,
        useXboxControls: false,
        gamepadConnected: false,
        pointerLocked: false,
      }),
    );

    // Mousedown on lockPromptBtn triggers onPointerLockMouseDown without bubbling
    const lockBtn = rawContainer.findOne((el) => el.dataset["hudField"] === "pointer-lock-prompt");
    lockBtn?.dispatch("mousedown");
    expect(onPointerLockMouseDown).toHaveBeenCalledTimes(1);

    // Progress bars use transform: scaleX(...) rather than layout-triggering width
    const hpFill = rawContainer.findOne((el) => el.classList.contains("bar-hp-fill"));
    const staminaFill = rawContainer.findOne((el) => el.classList.contains("bar-stamina-fill"));
    const weaponDurFill = rawContainer.findOne((el) =>
      el.classList.contains("bar-weapon-dur-fill"),
    );
    expect(hpFill?.style["transform"]).toBe("scaleX(0.6)");
    expect(hpFill?.style["width"]).toBeUndefined();
    expect(staminaFill?.style["transform"]).toBe("scaleX(0.5)");
    expect(weaponDurFill?.style["transform"]).toBe("scaleX(1)");

    // Trigger Berserk -> weapon card switches to "BERSERK FISTS" (RAGE, ∞) even while machete is held
    sim.triggerPower("berserk", false);
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false }));
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "weapon-name")?.textContent,
    ).toBe("BERSERK FISTS");
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "weapon-durability")?.textContent,
    ).toBe("∞");

    // End Berserk -> restores MOOSE MACHETE on weapon card
    sim.berserkTimer = 0;
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false }));
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "weapon-name")?.textContent,
    ).toBe("MOOSE MACHETE");

    hud.dispose();
  });

  it("enforces zero-overlap top-center lock prompt, zero backdrop-filter, 10-foot font floor, and framed SVG scenario thumbnails", () => {
    const { doc, container, rawContainer } = createDomHarness();
    const hud = new BarHud(container);
    const sim = new BrawlSimulation(true, null);

    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false }));

    const styleCss = doc.head.children[0]?.textContent ?? "";
    expect(styleCss).not.toContain("backdrop-filter");
    // .bar-lock-prompt must be anchored top-center (top: 66px) so it never collides with bottom-right action hints
    const lockRuleMatch = /\.bar-lock-prompt\s*\{[^}]*\}/.exec(styleCss);
    expect(lockRuleMatch?.[0]).toContain("top: 66px");
    expect(lockRuleMatch?.[0]).not.toContain("bottom:");

    // Verify zero sub-13px font sizes anywhere in HUD_STYLES (10-foot TV legibility floor)
    const fontMatches = Array.from(styleCss.matchAll(/font-size:\s*([\d.]+)px/g));
    expect(fontMatches.length).toBeGreaterThan(20);
    for (const m of fontMatches) {
      expect(Number(m[1])).toBeGreaterThanOrEqual(13);
    }

    // Verify framed custom SVG scenario art preview thumbnails on all 3 scenario cards
    for (const id of ["biker-bar", "disco", "prison"]) {
      const thumb = rawContainer.findOne((el) => el.dataset["levelThumb"] === id);
      expect(thumb).not.toBeNull();
      expect(thumb?.src).toContain("data:image/svg+xml");
    }

    // Menu footer in PC mode includes Esc Back hint
    const menuFooter = rawContainer.findOne((el) => el.dataset["hudField"] === "menu-footer");
    expect(menuFooter?.textContent).toContain("Esc");
    expect(menuFooter?.textContent).toContain("Back");

    hud.dispose();
  });

  it("renders 3-tier Rage bar (Shockwave/Berserk/Smite), firearm ammo & empty CLUB state, and Boss Phase 2 banner", () => {
    const { container, rawContainer } = createDomHarness();
    const hud = new BarHud(container);
    const sim = new BrawlSimulation(false, null);

    // 3 Rage segments present
    const rageSegs = rawContainer.findOne((el) => el.dataset["hudField"] === "rage-segments");
    expect(rageSegs?.children.length).toBe(3);

    // 150 Rage -> SMITE READY (Xbox X glyph, then PC R keycap)
    sim.setRage(150);
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: true, gamepadConnected: true }));
    const rageStatus = rawContainer.findOne((el) => el.dataset["hudField"] === "rage-status");
    expect(rageStatus?.textContent).toContain("SMITE READY");
    expect(rageStatus?.findOne((el) => el.dataset["xboxGlyph"] === "X")).not.toBeNull();

    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false, pointerLocked: true }));
    expect(rageStatus?.textContent).toContain("SMITE READY");
    expect(rageStatus?.findAll((el) => el.dataset["xboxGlyph"] !== undefined).length).toBe(0);

    // Smite aiming active -> crosshair smite class + smite prompt
    sim.triggerPower("smite", true);
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false, pointerLocked: true }));
    expect(
      rawContainer
        .findOne((el) => el.dataset["hudField"] === "crosshair")
        ?.classList.contains("smite"),
    ).toBe(true);
    const smitePrompt = rawContainer.findOne((el) => el.dataset["hudField"] === "smite-prompt");
    expect(smitePrompt?.classList.contains("visible")).toBe(true);
    expect(smitePrompt?.textContent).toContain("FIRE SMITE");

    // Firearm ammo display: Shotgun 4/4 -> Pistol 6/6 -> Empty CLUB
    sim.smiteAimTimer = 0;
    sim.equipWeapon("shotgun");
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false, pointerLocked: true }));
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "weapon-kind")?.textContent,
    ).toBe("FIREARM");
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "weapon-durability")?.textContent,
    ).toBe("4 / 4");

    sim.equipWeapon("pistol");
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false, pointerLocked: true }));
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "weapon-durability")?.textContent,
    ).toBe("6 / 6");

    sim.weaponAmmo = 0;
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false, pointerLocked: true }));
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "weapon-kind")?.textContent,
    ).toBe("CLUB");
    expect(
      rawContainer.findOne((el) => el.dataset["hudField"] === "weapon-durability")?.textContent,
    ).toBe("CLUB");

    // Boss Phase 2 banner styling
    sim.triggerBrawl();
    sim.activateBoss();
    const boss = sim.patrons.find((p) => p.archetype === "boss");
    if (boss) {
      boss.bossPhase = 2;
      boss.hp = Math.round(boss.maxHp * 0.4);
    }
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false, pointerLocked: true }));
    const bossBanner = rawContainer.findOne((el) => el.dataset["hudField"] === "boss-banner");
    expect(bossBanner?.classList.contains("phase-2")).toBe(true);
    expect(bossBanner?.textContent).toContain("PHASE 2");

    hud.dispose();
  });

  it("renders reactive crosshair telemetry (hit confirm, charge ring, parry arc, damage arc, late-stage locator) and hiddenForCapture", () => {
    const { container, rawContainer } = createDomHarness();
    const hud = new BarHud(container);
    const sim = new BrawlSimulation(false, null);

    sim.triggerBrawl();
    sim.isChargingAttack = true;
    sim.heavyChargeSec = 0.52;
    sim.hitConfirmTimer = 0.22;
    sim.hitConfirmKo = true;
    sim.damageFlashTimer = 0.3;
    sim.lastDamageAngle = Math.PI / 2;
    sim.nearestEnemyAngle = -Math.PI / 2;
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: true, gamepadConnected: true }));

    const chargeRing = rawContainer.findOne((el) => el.dataset["hudField"] === "charge-ring");
    expect(chargeRing?.classList.contains("visible")).toBe(true);
    expect(Number(chargeRing?.dataset["chargePct"])).toBeGreaterThanOrEqual(75);
    expect(chargeRing?.style["background"]).toBeUndefined();
    const chargeProgress = rawContainer.findOne(
      (el) => el.dataset["hudField"] === "charge-ring-progress",
    );
    expect(chargeProgress).not.toBeNull();
    expect(Number(chargeProgress?.style["strokeDashoffset"])).toBeLessThan(40);

    const hitConfirm = rawContainer.findOne((el) => el.dataset["hudField"] === "hit-confirm");
    expect(hitConfirm?.classList.contains("visible")).toBe(true);
    expect(hitConfirm?.classList.contains("ko")).toBe(true);

    const damageArc = rawContainer.findOne((el) => el.dataset["hudField"] === "damage-arc");
    expect(damageArc?.classList.contains("visible")).toBe(true);
    expect(damageArc?.style["transform"]).toBe("rotate(90deg)");

    const locator = rawContainer.findOne((el) => el.dataset["hudField"] === "enemy-locator");
    expect(locator?.classList.contains("visible")).toBe(true);
    expect(locator?.style["transform"]).toBe("rotate(-90deg)");

    // Parry arc highlights on active parry flash
    sim.parryFlashTimer = 0.2;
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: true, gamepadConnected: true }));
    expect(
      rawContainer
        .findOne((el) => el.dataset["hudField"] === "parry-arc")
        ?.classList.contains("parry"),
    ).toBe(true);

    // hiddenForCapture hides root cleanly and restores on false
    const rootEl = rawContainer.findOne((el) => el.dataset["barHud"] === "true");
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false, hiddenForCapture: true }));
    expect(rootEl?.style["display"]).toBe("none");
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false, hiddenForCapture: false }));
    expect(rootEl?.style["display"]).toBe("");

    hud.dispose();
  });

  it("wires Pause Audio Mute toggle, Look Sensitivity controls (0.5x-2.0x), and complete Pause/End nav footers", () => {
    const { container, rawContainer } = createDomHarness();
    const onToggleMute = vi.fn();
    const onChangeSensitivity = vi.fn();
    const onHoverPauseOption = vi.fn();
    const hud = new BarHud(container, {
      onToggleMute,
      onChangeSensitivity,
      onHoverPauseOption,
    });
    const sim = new BrawlSimulation(false, null);

    sim.setPaused(true);
    hud.update(
      createBarHudInputFromSim(sim, {
        useXboxControls: true,
        pauseFocusIndex: 3,
        audioMuted: false,
        lookSensitivity: 1.0,
      }),
    );

    const muteRow = rawContainer.findOne((el) => el.dataset["pauseControl"] === "audio-mute");
    const mutePill = rawContainer.findOne((el) => el.dataset["hudField"] === "audio-mute-status");
    const sensRow = rawContainer.findOne((el) => el.dataset["pauseControl"] === "look-sensitivity");
    const sensVal = rawContainer.findOne((el) => el.dataset["hudField"] === "look-sensitivity-val");
    expect(muteRow?.classList.contains("selected")).toBe(true);
    expect(mutePill?.textContent).toBe("ON");
    expect(sensVal?.textContent).toBe("1.00×");

    // Click audio mute -> fires onToggleMute
    muteRow?.dispatch("click");
    expect(onToggleMute).toHaveBeenCalledTimes(1);

    // Click sensitivity + and - -> steps by 0.25 within [0.5, 2.0]
    const sensUp = rawContainer.findOne((el) => el.dataset["sensitivityStep"] === "up");
    const sensDown = rawContainer.findOne((el) => el.dataset["sensitivityStep"] === "down");
    sensUp?.dispatch("click");
    expect(onChangeSensitivity).toHaveBeenCalledWith(1.25);
    sensDown?.dispatch("click");
    expect(onChangeSensitivity).toHaveBeenCalledWith(0.75);

    // Focus sensitivity row (index 4), set muted=true and sensitivity=1.75
    hud.update(
      createBarHudInputFromSim(sim, {
        useXboxControls: false,
        pauseFocusIndex: 4,
        audioMuted: true,
        lookSensitivity: 1.75,
      }),
    );
    expect(sensRow?.classList.contains("selected")).toBe(true);
    expect(mutePill?.textContent).toBe("MUTED");
    expect(mutePill?.classList.contains("muted")).toBe(true);
    expect(sensVal?.textContent).toBe("1.75×");

    const pauseFooter = rawContainer.findOne((el) => el.dataset["hudField"] === "pause-footer");
    expect(pauseFooter?.textContent).toContain("Esc");
    expect(pauseFooter?.textContent).toContain("Back");

    hud.dispose();
  });

  it("hides pointer-lock prompt in Xbox mode even without physical gamepad, aligns KBM guide to Shift/B, and renders non-truncated full boss names with rich SVG thumbnails", () => {
    const { doc, container, rawContainer } = createDomHarness();
    const hud = new BarHud(container);
    const sim = new BrawlSimulation(false, null);

    // 1. Xbox mode (`useXboxControls: true`) must NEVER show desktop mouse lock prompt even if gamepadConnected is false
    hud.update(
      createBarHudInputFromSim(sim, {
        useXboxControls: true,
        gamepadConnected: false,
        pointerLocked: false,
      }),
    );
    const lockBtn = rawContainer.findOne((el) => el.dataset["hudField"] === "pointer-lock-prompt");
    expect(lockBtn?.classList.contains("visible")).toBe(false);

    // Switching back to desktop KBM without pointer lock reveals it again
    hud.update(
      createBarHudInputFromSim(sim, {
        useXboxControls: false,
        gamepadConnected: false,
        pointerLocked: false,
      }),
    );
    expect(lockBtn?.classList.contains("visible")).toBe(true);

    // 2. Pause Controls Card in KBM mode uses actual src/shared/input.ts bindings (Shift & B, never unbound Ctrl or C)
    sim.setPaused(true);
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false }));
    const pauseCtrl = rawContainer.findOne((el) => el.dataset["pauseControls"] === "true");
    const keycapLabels =
      pauseCtrl?.findAll((el) => el.classList.contains("bar-keycap")).map((el) => el.textContent) ??
      [];
    expect(keycapLabels).toContain("Hold Shift");
    expect(keycapLabels).toContain("Tap Shift");
    expect(keycapLabels).toContain("B");
    expect(keycapLabels).not.toContain("Ctrl");
    expect(keycapLabels).not.toContain("C");

    // 3. Scenario cards render full boss names without ellipsis truncation & rich gradient SVG thumbnails
    sim.openMainMenu();
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false }));
    expect(rawContainer.findOne((el) => el.dataset["levelMeta"] === "biker-bar")?.textContent).toBe(
      "22 FOES • BIG RED",
    );
    expect(rawContainer.findOne((el) => el.dataset["levelMeta"] === "disco")?.textContent).toBe(
      "22 FOES • THE BLACK DRAGON",
    );
    expect(rawContainer.findOne((el) => el.dataset["levelMeta"] === "prison")?.textContent).toBe(
      "24 FOES • IRON JAW",
    );

    const styleCss = doc.head.children[0]?.textContent ?? "";
    const metaRuleMatch = /\.bar-level-card-meta\s*\{[^}]*\}/.exec(styleCss);
    expect(metaRuleMatch?.[0]).not.toContain("text-overflow: ellipsis");
    expect(metaRuleMatch?.[0]).not.toContain("overflow: hidden");

    for (const id of ["biker-bar", "disco", "prison"]) {
      const thumb = rawContainer.findOne((el) => el.dataset["levelThumb"] === id);
      const decodedSvg = decodeURIComponent(
        (thumb?.src ?? "").replace(/^data:image\/svg\+xml;utf8,/, ""),
      );
      expect(decodedSvg).toContain("<defs>");
      expect(decodedSvg).toMatch(/linearGradient|radialGradient/);
      expect(decodedSvg.length).toBeGreaterThan(1800);
    }

    // 4. Stamina label renders beside KO KICK in bottom-left card
    const staminaLbl = rawContainer.findOne((el) => el.classList.contains("bar-stamina-lbl"));
    expect(staminaLbl?.textContent).toBe("STAMINA");

    hud.dispose();
  });

  it("maintains >= 22px gutter between .bar-menu-left/.bar-menu-footer and .bar-level-selector and documents 1/2/3 & D-Pad Rage power tiers", () => {
    const { doc, container, rawContainer } = createDomHarness();
    const hud = new BarHud(container);
    const sim = new BrawlSimulation(true, null);

    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false }));

    const styleCss = doc.head.children[0]?.textContent ?? "";
    const shellMatch = /\.bar-menu-shell\s*\{[^}]*\}/.exec(styleCss);
    const leftMatch = /\.bar-menu-left\s*\{[^}]*\}/.exec(styleCss);
    const selectorMatch = /\.bar-level-selector\s*\{[^}]*\}/.exec(styleCss);
    const footerMatch = /\.bar-menu-footer\s*\{[^}]*\}/.exec(styleCss);

    const padMatch = /padding:\s*\d+px\s+(\d+)px/.exec(shellMatch?.[0] ?? "");
    const leftWidthMatch = /width:\s*(\d+)px/.exec(leftMatch?.[0] ?? "");
    const selectorWidthMatch = /width:\s*(\d+)px/.exec(selectorMatch?.[0] ?? "");

    const padX = Number(padMatch?.[1] ?? 0);
    const leftWidth = Number(leftWidthMatch?.[1] ?? 0);
    const selectorWidth = Number(selectorWidthMatch?.[1] ?? 0);
    const innerWidth = 1280 - padX * 2;
    const horizontalGutter = innerWidth - leftWidth - selectorWidth;

    expect(leftWidth).toBeGreaterThanOrEqual(380);
    expect(selectorWidth).toBeGreaterThanOrEqual(720);
    expect(horizontalGutter).toBeGreaterThanOrEqual(22);

    expect(footerMatch?.[0]).toContain("flex-wrap: nowrap");
    expect(footerMatch?.[0]).toContain("max-width: 100%");
    const footerFontMatch = /font-size:\s*([\d.]+)px/.exec(footerMatch?.[0] ?? "");
    expect(Number(footerFontMatch?.[1] ?? 0)).toBeGreaterThanOrEqual(13);

    // Compact non-overflowing title footer text in KBM and Xbox modes
    const menuFooter = rawContainer.findOne((el) => el.dataset["hudField"] === "menu-footer");
    expect(menuFooter?.textContent).toContain("W/S");
    expect(menuFooter?.textContent).toContain("Move");
    expect(menuFooter?.textContent).toContain("Enter");
    expect(menuFooter?.textContent).toContain("Play");
    expect(menuFooter?.textContent).toContain("Esc");
    expect(menuFooter?.textContent).toContain("Back");

    hud.update(createBarHudInputFromSim(sim, { useXboxControls: true }));
    expect(menuFooter?.findOne((el) => el.dataset["xboxGlyph"] === "DPAD")).not.toBeNull();
    expect(menuFooter?.textContent).toContain("Move");
    expect(menuFooter?.textContent).toContain("Play");
    expect(menuFooter?.textContent).toContain("Back");

    // Pause Controls & Tips advertise direct 1/2/3 (KBM) and D-Pad (Xbox) Rage tier selection
    sim.startGame();
    sim.setPaused(true);
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false }));
    const pauseCtrl = rawContainer.findOne((el) => el.dataset["pauseControls"] === "true");
    const pauseOverlay = rawContainer.findOne((el) => el.dataset["overlay"] === "paused");
    const kbmKeycaps =
      pauseCtrl?.findAll((el) => el.classList.contains("bar-keycap")).map((el) => el.textContent) ??
      [];
    expect(kbmKeycaps).toContain("1/2/3");
    expect(pauseOverlay?.textContent).toContain("Shockwave, Berserk, or Smite");
    expect(pauseOverlay?.textContent).toContain("full Rage");

    hud.update(createBarHudInputFromSim(sim, { useXboxControls: true }));
    expect(pauseCtrl?.findOne((el) => el.dataset["xboxGlyph"] === "DPAD")).not.toBeNull();
    expect(pauseOverlay?.textContent).toContain("Up/Right/Down");

    hud.dispose();
  });

  it("avoids rebuilding rageStatusEl DOM on 1% Rage ticks, filters non-primary lock-prompt clicks, and reuses BarHudInputBridge objects", () => {
    const { container, rawContainer } = createDomHarness();
    const onPointerLockMouseDown = vi.fn();
    const hud = new BarHud(container, { onPointerLockMouseDown });
    const sim = new BrawlSimulation(false, null);

    // 1. P2-6: right/middle mousedown on pointer-lock prompt must NOT latch attack
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: false, pointerLocked: false }));
    const lockBtn = rawContainer.findOne((el) => el.dataset["hudField"] === "pointer-lock-prompt");
    lockBtn?.dispatch("mousedown", { button: 2 });
    lockBtn?.dispatch("mousedown", { button: 1 });
    expect(onPointerLockMouseDown).not.toHaveBeenCalled();
    lockBtn?.dispatch("mousedown", { button: 0 });
    expect(onPointerLockMouseDown).toHaveBeenCalledTimes(1);

    // 2. P2-5: incrementing Rage from 50 -> 99 updates bar fills without tearing down rageStatusEl DOM/SVG nodes
    sim.setRage(50);
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: true, gamepadConnected: true }));
    const rageStatus = rawContainer.findOne((el) => el.dataset["hudField"] === "rage-status");
    const firstShockwaveChild = rageStatus?.children[0];
    expect(firstShockwaveChild).toBeDefined();
    expect(rageStatus?.textContent).toContain("SHOCKWAVE READY");

    for (const r of [51, 63, 78, 99]) {
      sim.setRage(r);
      hud.update(createBarHudInputFromSim(sim, { useXboxControls: true, gamepadConnected: true }));
      expect(rageStatus?.children[0]).toBe(firstShockwaveChild);
    }

    // Crossing to 100 updates tier to BERSERK READY, then 101..149 keeps DOM identity intact
    sim.setRage(100);
    hud.update(createBarHudInputFromSim(sim, { useXboxControls: true, gamepadConnected: true }));
    const firstBerserkChild = rageStatus?.children[0];
    expect(firstBerserkChild).toBeDefined();
    expect(firstBerserkChild).not.toBe(firstShockwaveChild);
    expect(rageStatus?.textContent).toContain("BERSERK READY");

    for (const r of [105, 125, 149]) {
      sim.setRage(r);
      hud.update(createBarHudInputFromSim(sim, { useXboxControls: true, gamepadConnected: true }));
      expect(rageStatus?.children[0]).toBe(firstBerserkChild);
    }

    // 3. P2-4: BarHudInputBridge reuses input and boss objects across frames and re-caches boss on level switch
    sim.triggerBrawl();
    sim.activateBoss();
    const bridge = new BarHudInputBridge();
    const opts: BarHudSimOptions = { useXboxControls: true, gamepadConnected: true };
    const firstInput = bridge.build(sim, opts);
    const secondInput = bridge.build(sim, opts);
    expect(secondInput).toBe(firstInput);
    expect(secondInput.boss).not.toBeNull();
    expect(secondInput.boss).toBe(firstInput.boss);
    expect(secondInput.boss?.name).toBe("Big Red");

    sim.selectLevel("disco", false);
    sim.triggerBrawl();
    sim.activateBoss();
    const discoInput = bridge.build(sim, opts);
    expect(discoInput).toBe(firstInput);
    expect(discoInput.boss?.name).toBe("The Black Dragon");

    hud.dispose();
  });
});
