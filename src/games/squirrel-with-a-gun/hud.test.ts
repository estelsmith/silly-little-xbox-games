import { describe, expect, it } from "vitest";
import { formatHeistClock, SquirrelHud } from "./hud.ts";
import { SquirrelSimulation } from "./simulation.ts";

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

describe("SquirrelHud", () => {
  it("formats heist clock cleanly", () => {
    expect(formatHeistClock(0)).toBe("00:00");
    expect(formatHeistClock(84.9)).toBe("01:24");
    expect(formatHeistClock(-5)).toBe("00:00");
  });

  it("handles headless stub containers safely without throwing", () => {
    const sim = new SquirrelSimulation(true);
    const minimalContainer = {
      ownerDocument: {
        createElement: () => ({}),
      },
      appendChild: () => ({}),
    } as unknown as HTMLElement;

    const hud = new SquirrelHud(minimalContainer, sim);
    expect(() => {
      hud.resize(1280, 720);
      hud.update(false);
      hud.dispose();
    }).not.toThrow();
  });

  it("renders title, gameplay reticle/ammo arc, Xbox vs KBM pause guide, takedown letterbox, victory, and defeat", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    doc.body.appendChild(container);
    const sim = new SquirrelSimulation(true);
    const hud = new SquirrelHud(container as unknown as HTMLElement, sim);

    hud.resize(1920, 1080);
    const root = container.children[0];
    expect(root?.style["transform"]).toContain("scale(1.5)");

    // Title overlay active initially
    hud.update(false, true);
    const titleOverlay = root?.findAll((el) => el.dataset["titleOverlay"] === "true")[0];
    expect(titleOverlay?.classList.contains("visible")).toBe(true);

    // Click Start Heist button
    const startBtn = root?.findAll((el) => el.dataset["menuOption"] === "start")[0];
    startBtn?.dispatch("mouseenter");
    startBtn?.dispatch("click");
    expect(sim.mode).toBe("playing");

    // Gameplay HUD updates: Pistol (9 pips), ADS reticle, hit marker, Boss bar, toast
    sim.setAds(true);
    sim.player.hitMarkerTimer = 0.15;
    sim.player.hitMarkerCrit = true;
    const boss = sim.agents.find((a) => a.isBoss);
    if (boss) {
      sim.setPose(boss.x, boss.y, boss.z - 5);
    }
    hud.update(false, false);

    const reticle = root?.findAll((el) => el.dataset["acornReticle"] === "true")[0];
    expect(reticle?.classList.contains("ads")).toBe(true);
    expect(reticle?.classList.contains("crit")).toBe(true);

    const bossBar = root?.findAll((el) => el.dataset["bossBar"] === "true")[0];
    expect(bossBar?.style["display"]).toBe("block");

    const promptPill = root?.findAll((el) => el.dataset["contextualPrompt"] === "true")[0];
    expect(promptPill?.textContent).toContain("CLICK TO AIM");

    // Switch weapons to verify bullet pip arc adapts (SMG -> 12, Shotgun -> 2 shells, Rocket -> 1 rocket)
    sim.giveAllWeapons();
    sim.setWeapon("shotgun");
    sim.setAmmo(1, 2.5);
    hud.update(true, true);

    const pips = root?.findAll((el) => el.dataset["bulletPip"] !== undefined) ?? [];
    const visibleShotgunPips = pips.filter((p) => p.style["display"] !== "none");
    expect(visibleShotgunPips).toHaveLength(2);
    expect(visibleShotgunPips[0]?.classList.contains("shell")).toBe(true);

    sim.setWeapon("rocket");
    hud.update(true, true);
    const visibleRocketPips = pips.filter((p) => p.style["display"] !== "none");
    expect(visibleRocketPips).toHaveLength(1);
    expect(visibleRocketPips[0]?.classList.contains("rocket")).toBe(true);

    // Contextual takedown prompt in Xbox vs KBM mode
    sim.contextualPrompt = { kind: "takedown", label: "TAKEDOWN!" };
    hud.update(true, true);
    expect(promptPill?.findAll((el) => el.dataset["xboxGlyph"] === "Y")).toHaveLength(1);
    hud.update(false, true);
    expect(promptPill?.textContent).toContain("Q");
    expect(promptPill?.textContent).toContain("TAKEDOWN!");

    // Active takedown hides gameplay HUD and shows letterbox
    sim.triggerTakedownState();
    hud.update(true, true);
    const letterbox = root?.findAll((el) => el.dataset["takedownLetterbox"] === "true")[0];
    expect(letterbox?.style["display"]).toBe("block");

    // Pause overlay switches cleanly between Xbox glyphs and KBM keycaps
    sim.activeTakedown = null;
    sim.setPaused(true);
    hud.update(true, true);
    const pauseCtrl = root?.findAll((el) => el.dataset["pauseControlsCard"] === "true")[0];
    expect(
      pauseCtrl?.findAll((el) => el.dataset["xboxGlyph"] !== undefined).length,
    ).toBeGreaterThan(5);

    hud.update(false, true);
    expect(pauseCtrl?.findAll((el) => el.classList.contains("sq-keycap")).length).toBeGreaterThan(
      5,
    );

    // Victory & Defeat overlays + button clicks
    sim.triggerVictory();
    hud.update(false, true);
    const endOverlay = root?.findAll((el) => el.dataset["endOverlay"] === "true")[0];
    expect(endOverlay?.classList.contains("visible")).toBe(true);
    expect(endOverlay?.textContent).toContain("HEIST COMPLETE!");

    sim.triggerDefeat();
    hud.update(false, true);
    expect(endOverlay?.textContent).toContain("CAUGHT BY THE AGENCY!");

    const restartBtn = root?.findAll((el) => el.dataset["endOption"] === "restart")[0];
    restartBtn?.dispatch("click");
    expect(sim.mode).toBe("playing");

    // Dispose cleans up root & style
    hud.dispose();
    hud.dispose(); // idempotent
    expect(container.children).toHaveLength(0);
    expect(doc.head.children).toHaveLength(0);
  });

  it("renders 5-stage level selector, Change Stage, Next Stage, stage objectives, and Father's Tank HUD", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    doc.body.appendChild(container);
    const sim = new SquirrelSimulation(true, "cookout-cul-de-sac", null);
    const hud = new SquirrelHud(container as unknown as HTMLElement, sim);

    // 5-stage selector cards on Title overlay
    hud.update(false, true);
    const stageCards = rootCards(container);
    expect(stageCards).toHaveLength(5);
    expect(stageCards[0]?.classList.contains("selected")).toBe(true);

    // Click Stage 2 (Secret Bunker) card -> updates level, emits ui-move, & updates title badge
    sim.consumeEvents();
    const bunkerCard = stageCards.find((el) => el.dataset["stageCard"] === "secret-bunker");
    bunkerCard?.dispatch("click");
    expect(sim.consumeEvents().some((e) => e.type === "ui-move")).toBe(true);
    hud.update(true, true);
    expect(sim.levelId).toBe("secret-bunker");
    const root = container.children[0];
    const badge = root?.findAll((el) => el.dataset["titleStageBadge"] === "true")[0];
    expect(badge?.textContent).toContain("STAGE 2");
    const selectorHint = root?.findAll((el) => el.dataset["stageSelectorHint"] === "true")[0];
    expect(selectorHint?.findAll((el) => el.dataset["xboxGlyph"] === "LB")).toHaveLength(1);

    // Start Secret Bunker -> Targets objective pill appears
    sim.startGame();
    hud.update(false, true);
    const objPill = root?.findAll((el) => el.dataset["stageObjective"] === "true")[0];
    expect(objPill?.style["display"]).toBe("block");
    expect(objPill?.textContent).toContain("TARGETS");

    // Pause overlay has "Change Stage" button & stage-specific tip
    sim.setPaused(true);
    hud.update(false, true);
    const changeStagePauseBtn = root?.findAll(
      (el) => el.dataset["pauseOption"] === "stage-select",
    )[0];
    expect(changeStagePauseBtn).toBeDefined();
    changeStagePauseBtn?.dispatch("click");
    expect(sim.mode).toBe("menu");

    // Victory on Stage 2 shows "Next Stage" button, clicking advances to Splash Zone
    sim.startGame();
    sim.triggerVictory();
    hud.update(false, true);
    const nextStageBtn = root?.findAll((el) => el.dataset["endOption"] === "next-stage")[0];
    expect(nextStageBtn?.style["display"]).toBe("flex");
    nextStageBtn?.dispatch("click");
    expect(sim.levelId).toBe("splash-zone");
    expect(sim.mode).toBe("playing");

    // Splash Zone shows Slide Fast Pass objective pill
    hud.update(false, true);
    expect(objPill?.textContent).toContain("SLIDE FAST PASS");

    // Platforms in the Sky shows Sky Islands squad lock pill
    sim.setLevel("platforms-in-the-sky", false);
    hud.update(false, true);
    expect(objPill?.textContent).toContain("SKY ISLANDS");

    // Father's Tank Hangar shows Tank Boss Bar (treads count -> stunned open hatch)
    sim.setLevel("fathers-tank-hangar", false);
    hud.update(false, true);
    const bossBar = root?.findAll((el) => el.dataset["bossBar"] === "true")[0];
    expect(bossBar?.style["display"]).toBe("block");
    expect(bossBar?.textContent).toContain("FATHER'S TANK");
    expect(bossBar?.textContent).toContain("TREADS 4/4");

    sim.setBossTankStunned();
    hud.update(false, true);
    expect(bossBar?.classList.contains("tank-stunned")).toBe(true);
    expect(bossBar?.textContent).toContain("HATCH OPEN");

    // Victory on final Stage 5 hides "Next Stage" button
    sim.triggerVictory();
    hud.update(false, true);
    expect(nextStageBtn?.style["display"]).toBe("none");

    hud.dispose();
  });

  it("splits reload-ring vs bullet-pip dirty checks so reload recharge never rewrites bullet pip DOM", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    doc.body.appendChild(container);
    const sim = new SquirrelSimulation(false, "cookout-cul-de-sac", null);
    const hud = new SquirrelHud(container as unknown as HTMLElement, sim);

    sim.setWeapon("pistol");
    sim.setAmmo(7, 2.0);
    hud.update(false, true);

    const root = container.children[0];
    const pips = root?.findAll((el) => el.dataset["bulletPip"] !== undefined) ?? [];
    expect(pips.length).toBeGreaterThan(0);

    // Sentinel mutation on pip[0].style.left proves bullet pip layout is NOT rewritten when only reloadCircles tick
    const pip0 = pips[0];
    if (pip0) {
      pip0.style["left"] = "sentinel";
    }
    sim.player.reloadCircles = 2.5;
    hud.update(false, true);
    expect(pip0?.style["left"]).toBe("sentinel");

    // Decrementing ammo on the same weapon updates spent class without rewriting pip layout
    sim.setAmmo(6, 2.75);
    hud.update(false, true);
    expect(pip0?.style["left"]).toBe("sentinel");

    // Switching weapons recomputes pip layout
    sim.giveAllWeapons();
    sim.setWeapon("shotgun");
    hud.update(false, true);
    expect(pip0?.style["left"]).not.toBe("sentinel");

    hud.dispose();
  });
});

function rootCards(container: FakeElement): FakeElement[] {
  return container.findAll((el) => el.dataset["stageCard"] !== undefined);
}
