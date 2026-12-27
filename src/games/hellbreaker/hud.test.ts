import { describe, expect, it, vi } from "vitest";
import { HellbreakerHud } from "./hud.ts";
import type {
  GameMode,
  HellbreakerHudActions,
  HellbreakerHudRenderState,
  HellbreakerRecords,
  HudMenuNavInput,
  InputMode,
  PlayerState,
  ShieldState,
  SimSnapshot,
  SlayerPortraitMood,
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
  private readonly listeners = new Map<string, ((ev: unknown) => void)[]>();
  private _textContent = "";
  textMutations = 0;
  attrMutations = 0;
  parentNode: FakeElement | null = null;
  type = "";
  src = "";
  alt = "";
  draggable = false;
  clientWidth = 1280;
  clientHeight = 720;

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
    return this._textContent;
  }

  set textContent(val: string) {
    this._textContent = val;
    this.textMutations += 1;
    if (val === "") {
      this.children.length = 0;
    }
  }

  appendChild(child: FakeElement): FakeElement {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  setAttribute(name: string, value: string): void {
    this.attrMutations += 1;
    this.attributes.set(name, value);
    if (name === "class") {
      this.classList.setFromString(value);
    }
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  addEventListener(type: string, fn: (ev: unknown) => void): void {
    const arr = this.listeners.get(type) ?? [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }

  removeEventListener(type: string, fn: (ev: unknown) => void): void {
    const arr = this.listeners.get(type);
    if (!arr) return;
    const idx = arr.indexOf(fn);
    if (idx >= 0) arr.splice(idx, 1);
  }

  dispatch(type: string, ev: unknown = {}): void {
    const arr = this.listeners.get(type) ?? [];
    for (const fn of [...arr]) {
      fn(ev);
    }
  }

  remove(): void {
    if (!this.parentNode) return;
    const idx = this.parentNode.children.indexOf(this);
    if (idx >= 0) this.parentNode.children.splice(idx, 1);
    this.parentNode = null;
  }

  findAll(predicate: (el: FakeElement) => boolean, out: FakeElement[] = []): FakeElement[] {
    if (predicate(this)) out.push(this);
    for (const child of this.children) {
      child.findAll(predicate, out);
    }
    return out;
  }

  findOne(predicate: (el: FakeElement) => boolean): FakeElement | null {
    return this.findAll(predicate)[0] ?? null;
  }
}

class FakeDocument {
  createElement(tag: string): FakeElement {
    return new FakeElement(tag, this);
  }

  createElementNS(_ns: string, tag: string): FakeElement {
    return new FakeElement(tag, this);
  }
}

function createActions(): HellbreakerHudActions {
  return {
    onStartRun: vi.fn(),
    onResume: vi.fn(),
    onRestart: vi.fn(),
    onReturnToTitle: vi.fn(),
    onReturnToLauncher: vi.fn(),
    onToggleMute: vi.fn(),
  };
}

const EMPTY_NAV: HudMenuNavInput = {
  up: false,
  down: false,
  left: false,
  right: false,
  confirm: false,
  cancel: false,
};

function makeRenderState(overrides?: {
  mode?: GameMode;
  inputMode?: InputMode;
  pointerLocked?: boolean;
  muted?: boolean;
  waveBannerText?: string | null;
  waveBannerTimer?: number;
  toastText?: string | null;
  records?: Partial<HellbreakerRecords>;
  snapshot?: Partial<SimSnapshot>;
  player?: Partial<PlayerState>;
}): HellbreakerHudRenderState {
  const player: PlayerState = {
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    pitch: 0,
    grounded: true,
    sprinting: false,
    stridePhase: 0,
    moveSpeedNorm: 0,
    hp: 100,
    maxHp: 100,
    armor: 25,
    maxArmor: 50,
    shells: 14,
    maxShells: 18,
    shieldState: "ready",
    shieldHp: 150,
    maxShieldHp: 150,
    shieldRaiseProgress: 0,
    guardBreakTimer: 0,
    parryWindowTimer: 0,
    parryFlashTimer: 0,
    meleeCharges: 3,
    maxMeleeCharges: 3,
    meleeRechargeProgress: 0,
    meleeComboStep: 0,
    meleeAnimTimer: 0,
    meleeAnimDuration: 0.28,
    shotgunCooldown: 0,
    shotgunRecoil: 0,
    muzzleFlashTimer: 0,
    hitMarkerTimer: 0,
    killMarkerTimer: 0,
    damageFlashTimer: 0,
    damageDirectionRad: 0,
    cameraFovRad: 1.25,
    screenShake: 0,
    portraitMood: "neutral",
    ...overrides?.player,
  };

  const snapshot: SimSnapshot = {
    worldRevision: 1,
    mode: overrides?.mode ?? "playing",
    wave: 1,
    totalWaves: 3,
    enemiesRemaining: 4,
    enemiesKilled: 2,
    parriesCount: 1,
    score: 450,
    elapsedSec: 65.4,
    hitstopTimer: 0,
    slowMoTimer: 0,
    timeScale: 1,
    visualClockSec: 1.0,
    player,
    thrownShield: {
      active: false,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      spinAngle: 0,
      embeddedEnemyId: null,
      embedTimer: 0,
      recalling: false,
      traveledDist: 0,
    },
    enemies: [],
    projectiles: [],
    pickups: [],
    ...overrides?.snapshot,
  };

  const records: HellbreakerRecords = {
    bestScore: 1200,
    bestWave: 3,
    fastestClearSec: 84.2,
    totalParries: 7,
    ...overrides?.records,
  };

  return {
    snapshot,
    inputMode: overrides?.inputMode ?? "keyboard-mouse",
    records,
    pointerLocked: overrides?.pointerLocked ?? true,
    muted: overrides?.muted ?? false,
    waveBannerText: overrides?.waveBannerText ?? null,
    waveBannerTimer: overrides?.waveBannerTimer ?? 0,
    toastText: overrides?.toastText ?? null,
  };
}

describe("HellbreakerHud", () => {
  it("no-ops cleanly on minimal headless mock containers (gameContracts safety)", () => {
    const minimalContainer = {
      clientWidth: 1280,
      clientHeight: 720,
      ownerDocument: {
        createElement: () => ({ dataset: {}, style: {} }),
      },
      appendChild: () => ({}),
    } as unknown as HTMLElement;

    const actions = createActions();
    const hud = new HellbreakerHud(minimalContainer, actions);

    expect(() => {
      hud.render(makeRenderState({ mode: "title" }));
      hud.resize(1920, 1080);
      hud.setFocusedMenuIndex(1);
      hud.setControlsGuideOpen(true);
      expect(hud.isControlsGuideOpen()).toBe(true);
      expect(hud.handleMenuNav({ ...EMPTY_NAV, down: true }, "title")).toBe(false);
      hud.dispose();
    }).not.toThrow();
  });

  it("injects CSS with zero backdrop-filter and scales stage cleanly", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const hud = new HellbreakerHud(container as unknown as HTMLElement, createActions());

    const styleEl = container.findOne((el) => el.tagName === "STYLE");
    expect(styleEl).not.toBeNull();
    expect(styleEl?.textContent.toLowerCase()).not.toContain("backdrop-filter");

    const stage = container.findOne((el) => el.classList.contains("hb-hud-stage"));
    expect(stage?.style["transform"]).toContain("scale(1.0000)");

    hud.resize(1920, 1080);
    expect(stage?.style["transform"]).toContain("scale(1.5000)");
    hud.resize(1920, 1080); // cached no-op
    hud.dispose();
  });

  it("renders Title overlay, records, and supports full menu navigation & mouse clicks", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const actions = createActions();
    const hud = new HellbreakerHud(container as unknown as HTMLElement, actions);

    hud.render(
      makeRenderState({
        mode: "title",
        records: { bestScore: 0, bestWave: 0, fastestClearSec: 0, totalParries: 0 },
      }),
    );

    const titleOverlay = container.findOne((el) => el.dataset["overlay"] === "title");
    const playingHud = container.findOne((el) => el.dataset["hud"] === "playing");
    expect(titleOverlay?.classList.contains("hb-hidden")).toBe(false);
    expect(playingHud?.classList.contains("hb-hidden")).toBe(true);

    const recordsStrip = container.findOne((el) => el.classList.contains("hb-records-strip"));
    expect(recordsStrip?.children.length).toBe(4);

    // Navigate down -> focus index 1 ("RETURN TO LAUNCHER"), wrap -> 0 ("PLAY SIEGE")
    expect(hud.getFocusedMenuIndex()).toBe(0);
    expect(hud.handleMenuNav({ ...EMPTY_NAV, down: true }, "title")).toBe(true);
    expect(hud.getFocusedMenuIndex()).toBe(1);
    expect(hud.handleMenuNav({ ...EMPTY_NAV, up: true }, "title")).toBe(true);
    expect(hud.getFocusedMenuIndex()).toBe(0);

    // Confirm PLAY SIEGE
    expect(hud.handleMenuNav({ ...EMPTY_NAV, confirm: true }, "title")).toBe(true);
    expect(actions.onStartRun).toHaveBeenCalledTimes(1);

    // Cancel on title returns to launcher
    expect(hud.handleMenuNav({ ...EMPTY_NAV, cancel: true }, "title")).toBe(true);
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(1);

    // Non-primary mouse click ignored, primary click activates
    const titleButtons = titleOverlay?.findAll((el) => el.tagName === "BUTTON") ?? [];
    expect(titleButtons.length).toBe(2);
    titleButtons[1]?.dispatch("mouseenter");
    expect(hud.getFocusedMenuIndex()).toBe(1);
    titleButtons[1]?.dispatch("click", { button: 2 });
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(1);
    titleButtons[1]?.dispatch("click", { button: 0, stopPropagation: vi.fn() });
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(2);

    // Playing mode ignores handleMenuNav
    expect(hud.handleMenuNav({ ...EMPTY_NAV, confirm: true }, "playing")).toBe(false);
    hud.dispose();
  });

  it("renders combat HUD, retractable saw teeth, all moods, vignettes, and zero per-frame DOM churn", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const hud = new HellbreakerHud(container as unknown as HTMLElement, createActions());

    const baseState = makeRenderState({
      mode: "playing",
      inputMode: "keyboard-mouse",
      pointerLocked: false,
      waveBannerText: "WAVE 1 · IMP STALKERS",
      waveBannerTimer: 2.0,
      toastText: "+3 SHELLS",
      player: {
        hp: 82,
        armor: 30,
        shells: 4,
        meleeCharges: 2,
        meleeRechargeProgress: 0.5,
        shotgunRecoil: 0.4,
        sprinting: true,
        hitMarkerTimer: 0.1,
        damageFlashTimer: 0.25,
        damageDirectionRad: Math.PI / 2,
      },
    });
    hud.render(baseState);

    const hpEl = container.findOne((el) => el.classList.contains("hb-health-num"));
    const armorEl = container.findOne((el) => el.classList.contains("hb-armor-num"));
    const ammoEl = container.findOne((el) => el.classList.contains("hb-ammo-count"));
    const teethEl = container.findOne((el) => el.getAttribute("data-shield-teeth") === "true");
    const pointerHint = container.findOne((el) => el.classList.contains("hb-pointer-hint"));

    expect(hpEl?.textContent).toBe("82");
    expect(armorEl?.textContent).toBe("30");
    expect(ammoEl?.textContent).toBe("4");
    expect(ammoEl?.classList.contains("is-low")).toBe(true);
    expect(teethEl?.getAttribute("data-retracted")).toBe("false");
    expect(pointerHint?.classList.contains("hb-hidden")).toBe(false);

    // Second render with identical state must cause ZERO DOM text/attribute churn
    const hpMutBefore = hpEl?.textMutations ?? 0;
    const ammoMutBefore = ammoEl?.textMutations ?? 0;
    const teethAttrBefore = teethEl?.attrMutations ?? 0;
    hud.render(baseState);
    expect(hpEl?.textMutations).toBe(hpMutBefore);
    expect(ammoEl?.textMutations).toBe(ammoMutBefore);
    expect(teethEl?.attrMutations).toBe(teethAttrBefore);

    // Shield states & saw teeth retraction + parry + guard-broken
    const states: ShieldState[] = [
      "raising",
      "blocking",
      "thrown",
      "embedded",
      "recalling",
      "guard-broken",
      "ready",
    ];
    for (const shieldState of states) {
      hud.render(
        makeRenderState({
          mode: "playing",
          player: {
            shieldState,
            shieldHp: shieldState === "guard-broken" ? 0 : 120,
            parryFlashTimer: shieldState === "blocking" ? 0.15 : 0,
          },
        }),
      );
      const expectedRetracted =
        shieldState === "thrown" || shieldState === "embedded" || shieldState === "recalling";
      expect(teethEl?.getAttribute("data-retracted")).toBe(expectedRetracted ? "true" : "false");
    }

    // Critical HP, empty ammo, kill marker & all portrait moods
    const moods: SlayerPortraitMood[] = [
      "neutral",
      "firing",
      "parry",
      "hurt",
      "critical",
      "victory",
    ];
    const portraitSvg = container.findOne((el) => el.classList.contains("hb-slayer-portrait"));
    for (const mood of moods) {
      hud.render(
        makeRenderState({
          mode: "playing",
          player: {
            hp: 18,
            shells: 0,
            killMarkerTimer: 0.2,
            damageFlashTimer: 0,
            portraitMood: mood,
          },
        }),
      );
      expect(portraitSvg?.getAttribute("data-portrait-mood")).toBe(mood);
    }
    expect(hpEl?.classList.contains("is-critical")).toBe(true);
    expect(ammoEl?.classList.contains("is-empty")).toBe(true);

    // Returning to title clears vignettes cleanly
    hud.render(makeRenderState({ mode: "title" }));
    const lowHpVig = container.findOne((el) => el.classList.contains("hb-lowhp-vignette"));
    expect(lowHpVig?.classList.contains("is-active")).toBe(false);
    hud.dispose();
  });

  it("switches dynamically between KBM keycaps and shared Xbox SVG glyphs", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const hud = new HellbreakerHud(container as unknown as HTMLElement, createActions());

    hud.render(makeRenderState({ mode: "paused", inputMode: "keyboard-mouse" }));
    expect(container.findAll((el) => el.classList.contains("hb-keycap")).length).toBeGreaterThan(0);
    expect(container.findAll((el) => el.tagName === "IMG").length).toBe(0);

    hud.render(makeRenderState({ mode: "paused", inputMode: "gamepad" }));
    const xboxImgs = container.findAll(
      (el) => el.tagName === "IMG" && typeof el.dataset["xboxGlyph"] === "string",
    );
    expect(xboxImgs.length).toBeGreaterThan(6);
    const glyphs = new Set(xboxImgs.map((img) => img.dataset["xboxGlyph"]));
    expect(glyphs.has("LB")).toBe(true);
    expect(glyphs.has("RB")).toBe(true);
    expect(glyphs.has("LT")).toBe(true);
    expect(glyphs.has("RT")).toBe(true);
    hud.dispose();
  });

  it("handles Pause menu, Controls Guide toggle, Mute toggle, Victory & Defeat overlays", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const actions = createActions();
    const hud = new HellbreakerHud(container as unknown as HTMLElement, actions);

    // Pause menu
    hud.render(makeRenderState({ mode: "paused", muted: false }));
    const controlsPanel = container.findOne((el) => el.dataset["panel"] === "controls");
    expect(controlsPanel?.classList.contains("hb-hidden")).toBe(true);

    // Focus item 2 -> CONTROLS GUIDE, confirm opens it
    hud.setFocusedMenuIndex(2);
    expect(hud.handleMenuNav({ ...EMPTY_NAV, confirm: true }, "paused")).toBe(true);
    expect(hud.isControlsGuideOpen()).toBe(true);
    expect(controlsPanel?.classList.contains("hb-hidden")).toBe(false);

    // First cancel closes Controls Guide without calling onResume
    expect(hud.handleMenuNav({ ...EMPTY_NAV, cancel: true }, "paused")).toBe(true);
    expect(hud.isControlsGuideOpen()).toBe(false);
    expect(actions.onResume).not.toHaveBeenCalled();

    // Second cancel resumes
    expect(hud.handleMenuNav({ ...EMPTY_NAV, cancel: true }, "paused")).toBe(true);
    expect(actions.onResume).toHaveBeenCalledTimes(1);

    // Focus item 3 -> AUDIO toggle
    hud.setFocusedMenuIndex(3);
    expect(hud.handleMenuNav({ ...EMPTY_NAV, confirm: true }, "paused")).toBe(true);
    expect(actions.onToggleMute).toHaveBeenCalledTimes(1);
    hud.render(makeRenderState({ mode: "paused", muted: true }));
    const mutedBtn = container.findOne((el) => el.textContent === "AUDIO: MUTED");
    expect(mutedBtn).not.toBeNull();

    // Focus item 1 -> RESTART SIEGE, item 0 -> RESUME, item 4 -> RETURN TO LAUNCHER
    hud.setFocusedMenuIndex(1);
    hud.handleMenuNav({ ...EMPTY_NAV, confirm: true }, "paused");
    expect(actions.onRestart).toHaveBeenCalledTimes(1);
    hud.setFocusedMenuIndex(0);
    hud.handleMenuNav({ ...EMPTY_NAV, confirm: true }, "paused");
    expect(actions.onResume).toHaveBeenCalledTimes(2);
    hud.setFocusedMenuIndex(4);
    hud.handleMenuNav({ ...EMPTY_NAV, confirm: true }, "paused");
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(1);

    // Victory overlay
    hud.render(makeRenderState({ mode: "victory", snapshot: { score: 2500, elapsedSec: 128.4 } }));
    const outcomeOverlay = container.findOne((el) => el.dataset["overlay"] === "victory");
    expect(outcomeOverlay?.classList.contains("hb-hidden")).toBe(false);
    hud.handleMenuNav({ ...EMPTY_NAV, confirm: true }, "victory");
    expect(actions.onRestart).toHaveBeenCalledTimes(2);
    hud.handleMenuNav({ ...EMPTY_NAV, cancel: true }, "victory");
    expect(actions.onReturnToTitle).toHaveBeenCalledTimes(1);

    // Defeat overlay
    hud.render(makeRenderState({ mode: "defeat" }));
    expect(outcomeOverlay?.dataset["overlay"]).toBe("defeat");
    hud.setFocusedMenuIndex(1);
    hud.handleMenuNav({ ...EMPTY_NAV, confirm: true }, "defeat");
    expect(actions.onReturnToTitle).toHaveBeenCalledTimes(2);
    hud.setFocusedMenuIndex(2);
    hud.handleMenuNav({ ...EMPTY_NAV, confirm: true }, "defeat");
    expect(actions.onReturnToLauncher).toHaveBeenCalledTimes(2);

    // Dispose cleans root from container and makes future nav no-op
    hud.dispose();
    expect(container.children.length).toBe(0);
    expect(hud.handleMenuNav({ ...EMPTY_NAV, confirm: true }, "defeat")).toBe(false);
    hud.dispose(); // idempotent
  });

  it("shows playingHud only during playing mode and clears vignettes and reticle parry ring behind overlays", () => {
    const doc = new FakeDocument();
    const container = doc.createElement("div");
    const hud = new HellbreakerHud(container as unknown as HTMLElement, createActions());

    const playingHud = container.findOne((el) => el.dataset["hud"] === "playing");
    const damageVig = container.findOne((el) => el.classList.contains("hb-damage-vignette"));
    const lowHpVig = container.findOne((el) => el.classList.contains("hb-lowhp-vignette"));
    const parryVig = container.findOne((el) => el.classList.contains("hb-parry-vignette"));
    const parryRing = container.findOne((el) => el.classList.contains("hb-reticle-parry-ring"));
    const shieldStatus = container.findOne((el) => el.classList.contains("hb-shield-status"));

    // Title hides playingHud
    hud.render(makeRenderState({ mode: "title" }));
    expect(playingHud?.classList.contains("hb-hidden")).toBe(true);

    // Playing shows playingHud and activates damage, low-HP, and parry indicators
    hud.render(
      makeRenderState({
        mode: "playing",
        player: {
          hp: 15,
          shieldState: "ready",
          shieldHp: 150,
          damageFlashTimer: 0.3,
          parryFlashTimer: 0.2,
        },
      }),
    );
    expect(playingHud?.classList.contains("hb-hidden")).toBe(false);
    expect(damageVig?.style["opacity"]).not.toBe("0");
    expect(lowHpVig?.classList.contains("is-active")).toBe(true);
    expect(parryVig?.classList.contains("is-active")).toBe(true);
    expect(parryRing?.classList.contains("is-active")).toBe(true);
    expect(shieldStatus?.textContent).toBe("PARRY");

    // Overlay modes (paused, victory, defeat, title) hide playingHud and clear all vignettes & parry ring
    for (const overlayMode of ["paused", "victory", "defeat", "title"] as const) {
      hud.render(
        makeRenderState({
          mode: "playing",
          player: {
            hp: 15,
            shieldState: "ready",
            shieldHp: 150,
            damageFlashTimer: 0.3,
            parryFlashTimer: 0.2,
          },
        }),
      );
      expect(playingHud?.classList.contains("hb-hidden")).toBe(false);
      expect(parryRing?.classList.contains("is-active")).toBe(true);

      hud.render(
        makeRenderState({
          mode: overlayMode,
          player: {
            hp: 15,
            shieldState: "ready",
            shieldHp: 150,
            damageFlashTimer: 0.3,
            parryFlashTimer: 0.2,
          },
        }),
      );
      expect(playingHud?.classList.contains("hb-hidden")).toBe(true);
      expect(damageVig?.style["opacity"]).toBe("0");
      expect(lowHpVig?.classList.contains("is-active")).toBe(false);
      expect(parryVig?.classList.contains("is-active")).toBe(false);
      expect(parryRing?.classList.contains("is-active")).toBe(false);
    }

    // Starting a fresh run after returning to title during a parry flash does not retain stale parry ring/status
    hud.render(
      makeRenderState({
        mode: "playing",
        player: {
          hp: 100,
          shieldState: "ready",
          shieldHp: 150,
          damageFlashTimer: 0,
          parryFlashTimer: 0,
        },
      }),
    );
    expect(playingHud?.classList.contains("hb-hidden")).toBe(false);
    expect(parryRing?.classList.contains("is-active")).toBe(false);
    expect(parryVig?.classList.contains("is-active")).toBe(false);
    expect(shieldStatus?.textContent).toBe("READY");
    expect(shieldStatus?.classList.contains("is-parry")).toBe(false);

    hud.dispose();
  });
});
