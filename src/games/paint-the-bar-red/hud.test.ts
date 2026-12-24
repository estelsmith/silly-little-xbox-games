import { describe, expect, it, vi } from "vitest";
import { BarHud, createBarHudInputFromSim, formatBarClock, type BarHudInput } from "./hud.ts";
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
  private readonly listeners = new Map<
    string,
    ((event: { stopPropagation: () => void }) => void)[]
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

  addEventListener(type: string, fn: (event: { stopPropagation: () => void }) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  dispatch(type: string): void {
    const list = this.listeners.get(type) ?? [];
    for (const fn of list) {
      fn({ stopPropagation: () => {} });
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
});
