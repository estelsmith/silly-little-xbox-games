import { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FakeDocument,
  installFakeDom,
  type FakeDomHarness,
  type FakeElement,
} from "../../../tests/helpers/fakeDom.ts";
import { createControllableInput } from "../../../tests/helpers/fakeInput.ts";
import { createMemoryStorage } from "../../../tests/helpers/memoryStorage.ts";
import { DebugRegistry } from "../../shared/debug.ts";
import type { InputReader } from "../../shared/input.ts";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import { GAME_ID, PATRON_SPAWNS } from "./config.ts";
import { MATCHED_SHOT_IDS, mountPaintTheBarRed } from "./index.ts";
import { LEVEL_MODEL_IDS } from "./modelCatalog.ts";
import { BarSoundEngine } from "./sound.ts";
import { BarWorldRenderer } from "./worldRenderer.ts";

/** A real element tree the HUD can build into, without a global `document`. */
function createDomContainer(): {
  readonly container: HTMLElement;
  readonly rawContainer: FakeElement;
} {
  const doc = new FakeDocument();
  const rawContainer = doc.body.appendChild(doc.createElement("div"));
  return { container: rawContainer as unknown as HTMLElement, rawContainer };
}

describe("mountPaintTheBarRed", () => {
  let dom: FakeDomHarness | null = null;

  afterEach(() => {
    dom?.restore();
    dom = null;
  });

  it("mounts cleanly with NullEngine, runs full debug/combat lifecycle, and disposes cleanly", () => {
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const storage = createMemoryStorage();
    const { container } = createDomContainer();

    const handle = mountPaintTheBarRed(
      container,
      {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => new NullEngine(),
        storage,
        startInMenu: true,
      },
    );

    expect(debug.getActive()?.gameId).toBe(GAME_ID);
    const initialState = debug.getState();
    expect(initialState?.["runtime"]).toBe("babylon");
    expect(initialState?.["levelId"]).toBe("biker-bar");
    expect(initialState?.["levelTitle"]).toBe("Biker Bar");
    expect(initialState?.["mode"]).toBe("menu");
    expect(initialState?.["aliveCount"]).toBe(PATRON_SPAWNS.length);
    expect(initialState?.["totalModels"]).toBe(LEVEL_MODEL_IDS["biker-bar"].length);
    expect(initialState?.["loading"]).toBe(false);
    expect(initialState?.["loadingProgress"]).toBe(1);
    expect(initialState?.["modelsReady"]).toBe(true);
    expect(initialState?.["coldLoadMs"]).toBe(0);
    expect(initialState?.["activeLights"]).toBe(4);

    // Start run via menu confirm input
    inputCtrl.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("playing");
    expect(debug.getState()?.["brawlActive"]).toBe(false);

    // Pause & resume via pause input
    inputCtrl.setJustPressed({ pause: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["isPaused"]).toBe(true);
    inputCtrl.setJustPressed({ pause: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["isPaused"]).toBe(false);
    inputCtrl.setJustPressed({});

    // Debug actions: equip weapon, pose, trigger brawl, chaos, swing, kick, powers, boss
    const actions = debug.getActive()?.actions;
    expect(actions).toBeDefined();

    actions?.["equipWeapon"]?.("baseball-bat");
    expect(debug.getState()?.["equippedWeapon"]).toBe("baseball-bat");
    // Invalid weapon id is safely ignored
    actions?.["equipWeapon"]?.("non-existent-weapon");
    expect(debug.getState()?.["equippedWeapon"]).toBe("baseball-bat");

    actions?.["setPose"]?.(1.5, 0, -2.0, 0.5, -0.1);
    expect(debug.getState()?.["x"]).toBe(1.5);
    expect(debug.getState()?.["z"]).toBe(-2);
    expect(debug.getState()?.["yaw"]).toBe(0.5);

    actions?.["spawnTestChaos"]?.(4);
    const chaosState = debug.getState();
    expect(chaosState?.["brawlActive"]).toBe(true);
    expect(Number(chaosState?.["koCount"])).toBeGreaterThanOrEqual(4);
    expect(Number(chaosState?.["activeBloodVoxels"])).toBeGreaterThan(0);
    expect(Number(chaosState?.["activeBloodDecals"])).toBeGreaterThan(0);
    expect(inputCtrl.rumble).toHaveBeenCalled();

    actions?.["triggerSwing"]?.(true);
    actions?.["setSwingProgress"]?.(0.42);
    actions?.["setSwingProgress"]?.(0);
    actions?.["triggerKick"]?.();

    debug.invoke("setRage", 100);
    expect(debug.getState()?.["playerRage"]).toBe(100);
    actions?.["triggerPower"]?.("shockwave", false);
    expect(debug.getState()?.["playerRage"]).toBe(50);
    actions?.["triggerPower"]?.("berserk", true);
    expect(debug.getState()?.["berserkActive"]).toBe(true);

    debug.invoke("activateBoss");
    expect(debug.getState()?.["bossActive"]).toBe(true);

    debug.invoke("teleportMezzanine");
    expect(debug.getState()?.["zone"]).toBe("mezzanine");
    debug.invoke("teleportBackroom");
    expect(debug.getState()?.["zone"]).toBe("backroom");

    // Debug panel pause persists across resetRun and clears on dispose
    actions?.["setDebugPanelPaused"]?.(true);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
    const revBeforeReset = Number(debug.getState()?.["worldRevision"]);
    debug.invoke("resetRun");
    expect(Number(debug.getState()?.["worldRevision"])).toBeGreaterThan(revBeforeReset);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
    expect(debug.getState()?.["activeBloodVoxels"]).toBe(0);
    expect(debug.getState()?.["activeBloodDecals"]).toBe(0);
    debug.getActive()?.onPanelOpenChange?.(false);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(false);

    // Phase transitions, input mode toggle, victory & defeat
    actions?.["setInputMode"]?.("xbox");
    actions?.["setInputMode"]?.("keyboard-mouse");
    actions?.["setInputMode"]?.(null);
    actions?.["clearToast"]?.();

    actions?.["setPhase"]?.("paused");
    expect(debug.getState()?.["mode"]).toBe("paused");
    actions?.["setPhase"]?.("playing");
    expect(debug.getState()?.["mode"]).toBe("playing");

    debug.invoke("setVictory");
    expect(debug.getState()?.["mode"]).toBe("victory");

    debug.invoke("resetRun");
    debug.invoke("setDefeat");
    expect(debug.getState()?.["mode"]).toBe("defeat");

    // Return to launcher debug action invokes callback once
    debug.invoke("returnToLauncher");
    debug.invoke("returnToLauncher");
    expect(returnToLauncher).toHaveBeenCalledOnce();

    handle.dispose();
    expect(debug.getActive()).toBeNull();
  });

  it("handles pointer lock click-latch, mouse look, unlock auto-pause, and cleans up document listeners", () => {
    dom = installFakeDom();
    const { doc, container, rawContainer } = dom;
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();

    const handle = mountPaintTheBarRed(
      container,
      {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => new NullEngine(),
        storage: createMemoryStorage(),
        startInMenu: false,
      },
    );

    const canvas = rawContainer.getOne((el) => el.tagName === "CANVAS");
    expect(doc.listeners.get("pointerlockchange")?.length).toBe(1);
    expect(doc.listeners.get("mousemove")?.length).toBe(1);

    // Clear initial actionGuardFrames
    debug.invoke("stepFrame");
    debug.invoke("stepFrame");

    // 1. Clicking canvas acquires pointer lock & latches attack until release
    canvas.dispatch("mousedown", { button: 0 });
    canvas.dispatch("click");
    expect(canvas.requestPointerLock).toHaveBeenCalledOnce();

    // Holding triggerRight on that acquiring click must NOT start a swing
    inputCtrl.setHeld({ triggerRight: true });
    debug.invoke("stepFrame");
    inputCtrl.setHeld({});
    debug.invoke("stepFrame");
    // Still calm (didn't swing on acquiring click)
    expect(debug.getState()?.["brawlActive"]).toBe(false);

    // 2. While pointer-locked, mousemove drives player yaw & pitch
    doc.pointerLockElement = canvas;
    doc.dispatch("pointerlockchange");
    const yawBefore = Number(debug.getState()?.["yaw"]);
    doc.dispatch("mousemove", { movementX: 120, movementY: -40 });
    const yawAfter = Number(debug.getState()?.["yaw"]);
    expect(yawAfter).not.toBe(yawBefore);

    // 3. Pressing Esc (browser releases pointer lock) auto-pauses cleanly
    doc.pointerLockElement = null;
    doc.dispatch("pointerlockchange");
    expect(debug.getState()?.["mode"]).toBe("paused");
    expect(debug.getState()?.["isPaused"]).toBe(true);

    // Mousemove while paused must be ignored
    const yawPaused = Number(debug.getState()?.["yaw"]);
    doc.pointerLockElement = canvas;
    doc.dispatch("mousemove", { movementX: 200, movementY: 0 });
    expect(debug.getState()?.["yaw"]).toBe(yawPaused);

    // 4. Dispose releases pointer lock if owned and removes all document listeners
    handle.dispose();
    expect(doc.exitPointerLock).toHaveBeenCalledOnce();
    expect(doc.listeners.get("pointerlockchange")?.length).toBe(0);
    expect(doc.listeners.get("mousemove")?.length).toBe(0);
  });

  it("switches scenarios cleanly via debug selectLevel actions, debug panel controls, and HUD card clicks", () => {
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const storage = createMemoryStorage();

    const { container, rawContainer } = createDomContainer();
    const clickLevelCard = (levelId: string): void => {
      rawContainer
        .getOne((el) => el.dataset["levelCard"] === levelId)
        .dispatch("click", { button: 0 });
    };

    const handle = mountPaintTheBarRed(
      container,
      {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => new NullEngine(),
        storage,
        startInMenu: true,
      },
    );

    expect(debug.getState()?.["levelId"]).toBe("biker-bar");
    expect(debug.getState()?.["totalModels"]).toBe(LEVEL_MODEL_IDS["biker-bar"].length);
    expect(rawContainer.findAll((el) => Boolean(el.dataset["levelCard"]))).toHaveLength(3);

    // 1. Clicking Prison scenario card switches level via BarHud onSelectLevel callback
    clickLevelCard("prison");
    expect(debug.getState()?.["levelId"]).toBe("prison");
    expect(debug.getState()?.["levelTitle"]).toBe("The Prison");
    expect(debug.getState()?.["totalPatrons"]).toBe(24);
    expect(debug.getState()?.["mode"]).toBe("menu");

    // Clicking already-selected card is safe and stays on prison
    clickLevelCard("prison");
    expect(debug.getState()?.["levelId"]).toBe("prison");

    // 2. Debug action selectLevel switches to Disco (menu and immediate play) and ignores invalid ids
    const actions = debug.getActive()?.actions;
    actions?.["selectLevel"]?.("disco", false);
    expect(debug.getState()?.["levelId"]).toBe("disco");
    expect(debug.getState()?.["levelTitle"]).toBe("The Disco");
    expect(debug.getState()?.["totalPatrons"]).toBe(22);
    expect(debug.getState()?.["mode"]).toBe("playing");

    actions?.["selectLevel"]?.("invalid-level-id");
    expect(debug.getState()?.["levelId"]).toBe("disco");

    // 3. Debug panel action controls switch cleanly across all 3 levels
    debug.invoke("selectLevelPrison");
    expect(debug.getState()?.["levelId"]).toBe("prison");
    debug.invoke("teleportMezzanine");
    expect(debug.getState()?.["zone"]).toBe("mezzanine");
    debug.invoke("teleportBackroom");
    expect(debug.getState()?.["zone"]).toBe("backroom");

    debug.invoke("selectLevelDisco");
    expect(debug.getState()?.["levelId"]).toBe("disco");
    debug.invoke("teleportMezzanine");
    expect(debug.getState()?.["zone"]).toBe("mezzanine");

    debug.invoke("selectLevelBikerBar");
    expect(debug.getState()?.["levelId"]).toBe("biker-bar");
    expect(debug.getState()?.["activeLights"]).toBe(4);

    handle.dispose();
    expect(debug.getActive()).toBeNull();
  });

  it("exercises all HUD callbacks, debug panel controls, combat event dispatchers, and resize/binding hooks", () => {
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const storage = createMemoryStorage();
    let activeBindingKind: "gamepad" | "keyboard" = "gamepad";

    const readerWithBinding: InputReader = {
      ...inputCtrl.reader,
      getLastActiveBinding: () =>
        activeBindingKind === "gamepad"
          ? { kind: "gamepad", index: 0 }
          : { kind: "keyboard-mouse" },
    };

    const { container, rawContainer } = createDomContainer();
    const dispatchTo = (datasetKey: string, value: string, type: string): void => {
      rawContainer.getOne((el) => el.dataset[datasetKey] === value).dispatch(type, { button: 0 });
    };

    // Install fake window so mountBabylonGame wires resize listener cleanly
    const winListeners = new Map<string, (() => void)[]>();
    const origWindow = Reflect.get(globalThis, "window") as unknown;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      writable: true,
      value: {
        devicePixelRatio: 1,
        addEventListener: (type: string, fn: () => void) => {
          const list = winListeners.get(type) ?? [];
          list.push(fn);
          winListeners.set(type, list);
        },
        removeEventListener: (type: string, fn: () => void) => {
          const list = winListeners.get(type);
          if (!list) return;
          const idx = list.indexOf(fn);
          if (idx >= 0) list.splice(idx, 1);
        },
      },
    });

    try {
      const handle = mountPaintTheBarRed(
        container,
        {
          input: readerWithBinding,
          pollInput: () => readerWithBinding.getSnapshot(),
          returnToLauncher,
          debug,
          getAudioContext: () => null,
        },
        {
          engineFactory: () => new NullEngine(),
          storage,
          startInMenu: true,
        },
      );

      // 1. Trigger window resize callback (covers onResize -> hud.resize)
      for (const fn of winListeners.get("resize") ?? []) {
        fn();
      }

      // 2. Exercise HUD menu/pause/end hover, click & pointer-lock callbacks
      dispatchTo("menuOption", "how-to-play", "mouseenter");
      dispatchTo("menuOption", "start", "click");
      expect(debug.getState()?.["mode"]).toBe("playing");

      // Trigger pointer lock prompt click callback
      activeBindingKind = "keyboard";
      dispatchTo("hudField", "pointer-lock-prompt", "click");

      // Pause overlay callbacks
      const actions = debug.getActive()?.actions;
      actions?.["setPhase"]?.("paused");
      dispatchTo("pauseOption", "restart", "mouseenter");
      dispatchTo("pauseOption", "resume", "click");
      expect(debug.getState()?.["mode"]).toBe("playing");

      // End overlay callbacks
      actions?.["setVictory"]?.();
      expect(debug.getState()?.["mode"]).toBe("victory");
      dispatchTo("endOption", "menu", "mouseenter");
      dispatchTo("endOption", "menu", "click");
      expect(debug.getState()?.["mode"]).toBe("menu");

      // 3. Exercise ALL debug panel controls (toggle, number, and actions from menu)
      const controls = debug.getActive()?.controls ?? [];
      for (const ctrl of controls) {
        if (ctrl.kind === "toggle") {
          expect(ctrl.get()).toBe(false);
          ctrl.set(true);
          expect(ctrl.get()).toBe(true);
          ctrl.set(false);
        } else if (ctrl.kind === "number") {
          const sample = ctrl.presets?.[1] ?? ctrl.max;
          ctrl.set(sample);
          expect(ctrl.get()).toBe(sample);
        }
      }

      debug.invoke("triggerBrawl");
      expect(debug.getState()?.["brawlActive"]).toBe(true);
      actions?.["openMainMenu"]?.();
      expect(debug.getState()?.["mode"]).toBe("menu");

      debug.invoke("activateBoss");
      expect(debug.getState()?.["bossActive"]).toBe(true);
      actions?.["openMainMenu"]?.();

      debug.invoke("teleportMezzanine");
      expect(debug.getState()?.["zone"]).toBe("mezzanine");
      actions?.["openMainMenu"]?.();

      debug.invoke("teleportBackroom");
      expect(debug.getState()?.["zone"]).toBe("backroom");

      debug.invoke("startGame");
      debug.invoke("spawnTestChaos");
      debug.invoke("triggerSwing");
      debug.invoke("triggerKick");
      debug.invoke("triggerShockwave");
      debug.invoke("triggerBerserk");

      // 4. Exercise remaining debug actions & invalid-arg guards
      actions?.["freezeSim"]?.();
      expect(debug.getState()?.["frozen"]).toBe(true);
      actions?.["freezeSim"]?.(false);
      expect(debug.getState()?.["frozen"]).toBe(false);
      actions?.["startGame"]?.();
      actions?.["resetRun"]?.(true);
      expect(debug.getState()?.["mode"]).toBe("menu");
      actions?.["startGame"]?.();
      actions?.["triggerBrawl"]?.("CUSTOM BRAWL TOAST");
      actions?.["setRage"]?.(55);
      expect(debug.getState()?.["playerRage"]).toBe(55);
      expect(actions?.["triggerPower"]?.("invalid-power")).toBe(false);
      actions?.["setSwingProgress"]?.(0.5);
      actions?.["activateBoss"]?.();
      actions?.["setDefeat"]?.();
      expect(debug.getState()?.["mode"]).toBe("defeat");

      // 5. Exercise combat event dispatch branches: glass shatter, wood splinter, block/hurt & parry
      actions?.["startGame"]?.();
      // Glass weapon break: equip 1-durability beer-bottle and throw against floor/patron
      actions?.["equipWeapon"]?.("beer-bottle");
      actions?.["setPose"]?.(-2.9, 0, -4.4, 0, 0);
      inputCtrl.setJustPressed({ actionTertiary: true });
      for (let i = 0; i < 4; i += 1) debug.invoke("stepFrame");
      inputCtrl.setJustPressed({});
      for (let i = 0; i < 30; i += 1) debug.invoke("stepFrame");

      // Wood weapon break: throw fragile wooden-chair into wall
      actions?.["equipWeapon"]?.("wooden-chair");
      actions?.["setPose"]?.(11.0, 0, 0, Math.PI / 2, 0);
      inputCtrl.setJustPressed({ actionTertiary: true });
      debug.invoke("stepFrame");
      inputCtrl.setJustPressed({});
      for (let i = 0; i < 25; i += 1) debug.invoke("stepFrame");

      // Enemy attacks player -> cover parry + blocked playerHurt + unblocked playerHurt
      actions?.["startGame"]?.();
      actions?.["triggerBrawl"]?.();
      actions?.["setPose"]?.(-2.4, 0, -2.8, 0, 0);
      // Let nearby biker close in and swing; pulse block/parry then drop block to take a clean hit
      for (let i = 0; i < 120; i += 1) {
        if (i % 18 === 0) {
          inputCtrl.setJustPressed({ triggerLeft: true });
          inputCtrl.setHeld({ triggerLeft: true });
        } else if (i % 18 < 6) {
          inputCtrl.setJustPressed({});
          inputCtrl.setHeld({ triggerLeft: true });
        } else {
          inputCtrl.setJustPressed({});
          inputCtrl.setHeld({});
        }
        debug.invoke("stepFrame");
      }
      inputCtrl.setJustPressed({});
      inputCtrl.setHeld({});
      expect(inputCtrl.rumble).toHaveBeenCalled();

      // Verify clicking pointer-lock prompt mousedown + click while calm latches attackLockUntilRelease
      // and clears heavy charge without firing a melee swing or igniting the brawl!
      actions?.["resetRun"]?.(false);
      expect(debug.getState()?.["brawlActive"]).toBe(false);
      dispatchTo("hudField", "pointer-lock-prompt", "mousedown");
      dispatchTo("hudField", "pointer-lock-prompt", "click");
      inputCtrl.setHeld({ triggerRight: true });
      debug.invoke("stepFrame");
      inputCtrl.setHeld({});
      debug.invoke("stepFrame");
      expect(debug.getState()?.["brawlActive"]).toBe(false);

      // Verify pausing freezes renderer blood VFX (activeBloodVoxels does not decay while paused)
      actions?.["spawnTestChaos"]?.(4);
      const voxelsBeforePause = Number(debug.getState()?.["activeBloodVoxels"] ?? 0);
      expect(voxelsBeforePause).toBeGreaterThan(0);
      actions?.["setPhase"]?.("paused");
      for (let i = 0; i < 6; i += 1) {
        debug.invoke("stepFrame");
      }
      expect(Number(debug.getState()?.["activeBloodVoxels"] ?? 0)).toBe(voxelsBeforePause);

      // Verify opening Debug Panel suppresses Esc/pause and menu/end inputs
      actions?.["setPhase"]?.("playing");
      actions?.["setDebugPanelPaused"]?.(true);
      expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
      actions?.["setDebugPanelPaused"]?.(false);

      // Test returnToLauncher action directly
      actions?.["returnToLauncher"]?.();
      expect(returnToLauncher).toHaveBeenCalledOnce();

      handle.dispose();
    } finally {
      if (origWindow === undefined) {
        Reflect.deleteProperty(globalThis, "window");
      } else {
        Object.defineProperty(globalThis, "window", {
          configurable: true,
          writable: true,
          value: origWindow,
        });
      }
    }
  });

  it("supports Pause Audio Mute & Look Sensitivity gamepad/keyboard navigation, Smite, all 7 captureMatchedShot setups, and getPerfStats", () => {
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const storage = createMemoryStorage();
    const { container } = createDomContainer();

    const handle = mountPaintTheBarRed(
      container,
      {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => new NullEngine(),
        storage,
        startInMenu: false,
      },
    );

    const actions = debug.getActive()?.actions;
    expect(actions).toBeDefined();

    // Pause -> navigate down 3 times to Audio Mute (row 3), toggle mute via confirm, then row 4 Look Sensitivity via right/left
    inputCtrl.setJustPressed({ pause: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["mode"]).toBe("paused");
    expect(debug.getState()?.["audioMuted"]).toBe(false);

    for (let i = 0; i < 3; i += 1) {
      inputCtrl.setJustPressed({ dpadDown: true });
      debug.invoke("stepFrame");
    }
    inputCtrl.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["audioMuted"]).toBe(true);

    // Move to Look Sensitivity (row 4) and adjust up & down
    inputCtrl.setJustPressed({ dpadDown: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({ dpadRight: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["lookSensitivity"]).toBe(1.25);
    inputCtrl.setJustPressed({ dpadLeft: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["lookSensitivity"]).toBe(1.0);

    // Resume via pause (pause-before-cancel priority)
    inputCtrl.setJustPressed({ pause: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("playing");

    // Debug setters for HUD visibility, audio mute, look sensitivity, and Smite power
    actions?.["setAudioMuted"]?.(false);
    expect(debug.getState()?.["audioMuted"]).toBe(false);
    actions?.["setLookSensitivity"]?.(1.5);
    expect(debug.getState()?.["lookSensitivity"]).toBe(1.5);
    actions?.["setHudVisible"]?.(false);
    expect(debug.getState()?.["hudVisible"]).toBe(false);
    actions?.["setHudVisible"]?.(true);
    expect(debug.getState()?.["hudVisible"]).toBe(true);

    expect(actions?.["triggerPower"]?.("smite", true)).toBe(true);
    expect(debug.getState()?.["smiteAiming"]).toBe(true);

    // All 7 matched shots execute cleanly and hide HUD for capture; invalid shot id returns false
    expect(actions?.["captureMatchedShot"]?.("invalid-shot-id")).toBe(false);
    for (const shotId of MATCHED_SHOT_IDS) {
      expect(actions?.["captureMatchedShot"]?.(shotId)).toBe(true);
      expect(debug.getState()?.["hudVisible"]).toBe(false);
      if (shotId === "shot-03-berserk-fists") {
        // Berserk shot frames the main Biker Bar hall with active brawlers (not empty backroom wall)
        expect(debug.getState()?.["zone"]).toBe("main-hall");
        expect(debug.getState()?.["brawlActive"]).toBe(true);
        expect(debug.getState()?.["berserkActive"]).toBe(true);
      } else if (shotId === "shot-07-first-person-slash") {
        expect(debug.getState()?.["zone"]).toBe("main-hall");
        expect(debug.getState()?.["equippedWeapon"]).toBe("machete");
      }
    }

    // Heaviest performance gate scene setup & getPerfStats
    expect(actions?.["setupHeaviestPerfScene"]?.()).toBe(true);
    const state = debug.getState();
    expect(state?.["levelId"]).toBe("biker-bar");
    expect(state?.["brawlActive"]).toBe(true);
    expect(state?.["bossActive"]).toBe(true);
    expect(state?.["berserkActive"]).toBe(true);
    expect(state?.["hudVisible"]).toBe(true);

    const perf = actions?.["getPerfStats"]?.() as Record<string, unknown> | undefined;
    expect(perf).toBeDefined();
    expect(typeof perf?.["drawCalls"]).toBe("number");
    expect(typeof perf?.["activeTriangles"]).toBe("number");
    expect(typeof perf?.["decodedTextureMb"]).toBe("number");
    expect(typeof perf?.["lastMainThreadMs"]).toBe("number");

    handle.dispose();
  });

  it("does not redundantly call syncAmbient twice per frame during flushPendingAndSync", () => {
    const syncAmbientSpy = vi.spyOn(BarSoundEngine.prototype, "syncAmbient");
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const { container } = createDomContainer();

    try {
      const handle = mountPaintTheBarRed(
        container,
        {
          input: inputCtrl.reader,
          pollInput: () => inputCtrl.reader.getSnapshot(),
          returnToLauncher: vi.fn(),
          debug,
          getAudioContext: () => null,
        },
        {
          engineFactory: () => new NullEngine(),
          storage: createMemoryStorage(),
          startInMenu: false,
        },
      );

      // Steady-state frame: syncSoundSpatialState must NOT invoke syncAmbient a second time
      syncAmbientSpy.mockClear();
      debug.invoke("stepFrame");
      expect(syncAmbientSpy.mock.calls.length).toBeLessThanOrEqual(1);

      // Mode transition without brawlStarted event: syncAmbient fires at most once (via setMusicState only)
      syncAmbientSpy.mockClear();
      debug.getActive()?.actions?.["setPhase"]?.("paused");
      expect(syncAmbientSpy.mock.calls.length).toBe(1);

      syncAmbientSpy.mockClear();
      debug.getActive()?.actions?.["setPhase"]?.("playing");
      expect(syncAmbientSpy.mock.calls.length).toBe(1);

      handle.dispose();
    } finally {
      syncAmbientSpy.mockRestore();
    }
  });

  it("unlocks audio when toggling mute via gamepad/keyboard in Pause and passes paused lowpass flag to setMusicState", () => {
    const unlockSpy = vi.spyOn(BarSoundEngine.prototype, "unlock");
    const setMusicStateSpy = vi.spyOn(BarSoundEngine.prototype, "setMusicState");
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const { container } = createDomContainer();

    try {
      const handle = mountPaintTheBarRed(
        container,
        {
          input: inputCtrl.reader,
          pollInput: () => inputCtrl.reader.getSnapshot(),
          returnToLauncher: vi.fn(),
          debug,
          getAudioContext: () => null,
        },
        {
          engineFactory: () => new NullEngine(),
          storage: createMemoryStorage(),
          startInMenu: false,
        },
      );

      // Enter Pause -> setMusicState receives paused = true
      setMusicStateSpy.mockClear();
      inputCtrl.setJustPressed({ pause: true });
      debug.invoke("stepFrame");
      expect(debug.getState()?.["mode"]).toBe("paused");
      expect(setMusicStateSpy).toHaveBeenCalledWith(false, false, false, "roadhouse", true);

      // Navigate to row 3 (Audio Mute) and toggle mute ON then OFF via keyboard/gamepad
      for (let i = 0; i < 3; i += 1) {
        inputCtrl.setJustPressed({ dpadDown: true });
        debug.invoke("stepFrame");
      }
      unlockSpy.mockClear();
      inputCtrl.setJustPressed({ dpadRight: true });
      debug.invoke("stepFrame");
      expect(debug.getState()?.["audioMuted"]).toBe(true);
      expect(unlockSpy).toHaveBeenCalled();

      unlockSpy.mockClear();
      inputCtrl.setJustPressed({ dpadLeft: true });
      debug.invoke("stepFrame");
      expect(debug.getState()?.["audioMuted"]).toBe(false);
      expect(unlockSpy).toHaveBeenCalled();

      // Resume -> setMusicState receives paused = false
      setMusicStateSpy.mockClear();
      inputCtrl.setJustPressed({ pause: true });
      debug.invoke("stepFrame");
      expect(debug.getState()?.["mode"]).toBe("playing");
      expect(setMusicStateSpy).toHaveBeenCalledWith(true, false, false, "roadhouse", false);

      handle.dispose();
    } finally {
      unlockSpy.mockRestore();
      setMusicStateSpy.mockRestore();
    }
  });

  it("runs progressiveLoading lifecycle with muted scene, overlay updates, post-load input guard, and instant menu level switch", async () => {
    const { container, rawContainer } = createDomContainer();

    const yieldResolvers: Array<() => void> = [];
    const yieldFrame = (): Promise<void> =>
      new Promise<void>((resolve) => {
        yieldResolvers.push(resolve);
      });

    const mockLoader: ModelContainerLoader = (_source, targetScene) => {
      const container = new AssetContainer(targetScene);
      const mesh = CreateBox("idx-prog-mesh", { size: 0.3 }, targetScene);
      const mat = new StandardMaterial("idx-prog-mat", targetScene);
      mesh.material = mat;
      container.meshes.push(mesh);
      container.materials.push(mat);
      targetScene.removeMesh(mesh);
      return Promise.resolve(container);
    };

    let createdEngine: NullEngine | null = null;
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();

    const handle = mountPaintTheBarRed(
      container,
      {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          createdEngine = new NullEngine();
          return createdEngine;
        },
        modelLoader: mockLoader,
        storage: createMemoryStorage(),
        startInMenu: true,
        progressiveLoading: true,
        yieldFrame,
      },
    );

    // Debug handle is registered synchronously even while loading
    expect(debug.getActive()?.gameId).toBe(GAME_ID);
    const startState = debug.getState();
    expect(startState?.["loading"]).toBe(true);
    expect(startState?.["modelsReady"]).toBe(false);
    expect(startState?.["coldLoadMs"]).toBeNull();
    expect(Number(startState?.["loadingProgress"])).toBeLessThan(0.2);

    // Scene and camera are muted behind the opaque overlay while loading
    const babylonScene = (createdEngine as NullEngine | null)?.scenes[0];
    expect(babylonScene?.shadowsEnabled).toBe(false);
    expect(babylonScene?.activeCamera?.layerMask).toBe(0);

    const overlayEl = rawContainer.findOne((n) => n.dataset["overlay"] === "loading");
    expect(overlayEl).not.toBeNull();
    expect(overlayEl?.style["display"]).not.toBe("none");

    // While loading, confirm input is suppressed and setInputMode("xbox") switches hint glyph
    inputCtrl.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("menu");

    debug.getActive()?.actions?.["setInputMode"]?.("xbox");
    const hintsEl = overlayEl
      ? overlayEl.findOne((n) => n.dataset["loadingField"] === "hints")
      : null;
    expect(hintsEl ? hintsEl.findOne((n) => n.dataset["xboxGlyph"] === "B") : null).not.toBeNull();
    debug.getActive()?.actions?.["setInputMode"]?.(null);

    // Drain yielded frames until progressive startup completes
    let guard = 0;
    while (debug.getState()?.["loading"] === true && guard < 40) {
      const next = yieldResolvers.shift();
      if (next) {
        next();
      }
      await Promise.resolve();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
      guard += 1;
    }

    const readyState = debug.getState();
    expect(readyState?.["loading"]).toBe(false);
    expect(readyState?.["loadingProgress"]).toBe(1);
    expect(readyState?.["modelsReady"]).toBe(true);
    expect(readyState?.["loadedModels"]).toBe(LEVEL_MODEL_IDS["biker-bar"].length);
    expect(typeof readyState?.["coldLoadMs"]).toBe("number");
    expect(Number(readyState?.["coldLoadMs"])).toBeGreaterThanOrEqual(0);
    expect(overlayEl?.style["display"]).toBe("none");
    expect(babylonScene?.shadowsEnabled).toBe(true);
    expect(babylonScene?.activeCamera?.layerMask).not.toBe(0);

    // 2-frame post-load input guard prevents held/edge confirm from misfiring on Frames 1 & 2
    inputCtrl.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["mode"]).toBe("menu");
    debug.invoke("stepFrame");
    expect(debug.getState()?.["mode"]).toBe("menu");
    // Frame 3 confirm starts the game normally
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("playing");

    // Main Menu scenario switching remains synchronous/instant without re-showing loading overlay
    debug.getActive()?.actions?.["selectLevel"]?.("disco", true);
    expect(debug.getState()?.["levelId"]).toBe("disco");
    expect(debug.getState()?.["loading"]).toBe(false);
    expect(overlayEl?.style["display"]).toBe("none");

    handle.dispose();
  });

  it("supports cancel/pause abort to launcher while loading (respecting debugPanelPaused) and safe mid-load dispose", async () => {
    const yieldResolvers: Array<() => void> = [];
    const yieldFrame = (): Promise<void> =>
      new Promise<void>((resolve) => {
        yieldResolvers.push(resolve);
      });

    const pendingModelResolvers: Array<(c: AssetContainer) => void> = [];
    const slowLoader: ModelContainerLoader = () =>
      new Promise<AssetContainer>((resolve) => {
        pendingModelResolvers.push(resolve);
      });

    // 1. Cancel-to-launcher while loading
    const debug1 = new DebugRegistry();
    const returnToLauncher1 = vi.fn();
    const inputCtrl1 = createControllableInput();
    const { container: container1 } = createDomContainer();

    const handle1 = mountPaintTheBarRed(
      container1,
      {
        input: inputCtrl1.reader,
        pollInput: () => inputCtrl1.reader.getSnapshot(),
        returnToLauncher: returnToLauncher1,
        debug: debug1,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => new NullEngine(),
        modelLoader: slowLoader,
        storage: createMemoryStorage(),
        progressiveLoading: true,
        yieldFrame,
      },
    );

    expect(debug1.getState()?.["loading"]).toBe(true);

    // While debug panel is open, cancel/pause must NOT exit to launcher
    debug1.getActive()?.actions?.["setDebugPanelPaused"]?.(true);
    inputCtrl1.setJustPressed({ cancel: true });
    debug1.invoke("stepFrame");
    expect(returnToLauncher1).not.toHaveBeenCalled();

    // Closing debug panel allows cancel to immediately abort to launcher
    debug1.getActive()?.actions?.["setDebugPanelPaused"]?.(false);
    inputCtrl1.setJustPressed({ cancel: true });
    debug1.invoke("stepFrame");
    expect(returnToLauncher1).toHaveBeenCalledOnce();
    handle1.dispose();

    // 2. Mid-load dispose while waiting on yieldFrame & GLB promises restores mute state and never throws
    let engine2: NullEngine | null = null;
    const debug2 = new DebugRegistry();
    const returnToLauncher2 = vi.fn();
    const inputCtrl2 = createControllableInput();
    const { container: container2 } = createDomContainer();

    const handle2 = mountPaintTheBarRed(
      container2,
      {
        input: inputCtrl2.reader,
        pollInput: () => inputCtrl2.reader.getSnapshot(),
        returnToLauncher: returnToLauncher2,
        debug: debug2,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          engine2 = new NullEngine();
          return engine2;
        },
        modelLoader: slowLoader,
        storage: createMemoryStorage(),
        progressiveLoading: true,
        yieldFrame,
      },
    );

    // Release Stage 0 yield so GLB queue is actively in-flight
    yieldResolvers.shift()?.();
    await Promise.resolve();
    await Promise.resolve();

    const scene2 = (engine2 as NullEngine | null)?.scenes[0];
    expect(scene2?.activeCamera?.layerMask).toBe(0);

    // Pause button also aborts to launcher when loading
    inputCtrl2.setJustPressed({ pause: true });
    debug2.invoke("stepFrame");
    expect(returnToLauncher2).toHaveBeenCalledOnce();

    // Dispose mid-load
    expect(() => {
      handle2.dispose();
    }).not.toThrow();

    // Late yield and GLB resolutions after dispose are safely ignored
    while (yieldResolvers.length > 0) {
      yieldResolvers.shift()?.();
    }
    while (pendingModelResolvers.length > 0) {
      pendingModelResolvers.shift()?.({
        materials: [],
        meshes: [],
        dispose: vi.fn(),
      } as unknown as AssetContainer);
    }
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(debug2.getActive()).toBeNull();
  });

  it("restores camera FOV and render mute unconditionally when progressive startup or shader warmup throws", async () => {
    const yieldResolvers: Array<() => void> = [];
    const yieldFrame = (): Promise<void> =>
      new Promise<void>((resolve) => {
        yieldResolvers.push(resolve);
      });

    const mockLoader: ModelContainerLoader = (_source, targetScene) => {
      const container = new AssetContainer(targetScene);
      const mesh = CreateBox("warmup-throw-mesh", { size: 0.3 }, targetScene);
      const mat = new StandardMaterial("warmup-throw-mat", targetScene);
      mesh.material = mat;
      container.meshes.push(mesh);
      container.materials.push(mat);
      targetScene.removeMesh(mesh);
      return Promise.resolve(container);
    };

    // 1. Throw during Stage 4 wide-FOV warmup pass -> FOV and render mute are both restored and game recovers
    let engine1: NullEngine | null = null;
    const debug1 = new DebugRegistry();
    const inputCtrl1 = createControllableInput();
    const { container: container1 } = createDomContainer();

    const handle1 = mountPaintTheBarRed(
      container1,
      {
        input: inputCtrl1.reader,
        pollInput: () => inputCtrl1.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug: debug1,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          engine1 = new NullEngine();
          return engine1;
        },
        modelLoader: mockLoader,
        storage: createMemoryStorage(),
        startInMenu: false,
        progressiveLoading: true,
        yieldFrame,
      },
    );

    const scene1 = (engine1 as NullEngine | null)?.scenes[0];
    expect(scene1).toBeDefined();
    expect(scene1?.shadowsEnabled).toBe(false);
    expect(scene1?.activeCamera?.layerMask).toBe(0);

    let warmupThrowTriggered = false;
    const renderSpy = scene1
      ? vi.spyOn(scene1, "render").mockImplementation(() => {
          if (!warmupThrowTriggered && (scene1.activeCamera?.fov ?? 0) > 1.4) {
            warmupThrowTriggered = true;
            throw new Error("simulated warmup render failure");
          }
        })
      : null;

    try {
      let guard = 0;
      while (debug1.getState()?.["loading"] === true && guard < 40) {
        yieldResolvers.shift()?.();
        await Promise.resolve();
        await Promise.resolve();
        await new Promise((resolve) => setTimeout(resolve, 0));
        guard += 1;
      }

      expect(warmupThrowTriggered).toBe(true);
      expect(debug1.getState()?.["loading"]).toBe(false);
      expect(scene1?.shadowsEnabled).toBe(true);
      expect(scene1?.activeCamera?.layerMask).not.toBe(0);
      expect(scene1?.activeCamera?.fov).toBeCloseTo(0.96, 3);
    } finally {
      renderSpy?.mockRestore();
      handle1.dispose();
    }

    // 2. Throw while scene is still muted during Stage 1 -> catch unconditionally restores render mute
    let engine2: NullEngine | null = null;
    const debug2 = new DebugRegistry();
    const inputCtrl2 = createControllableInput();
    const { container: container2 } = createDomContainer();
    const initPostSpy = vi
      .spyOn(BarWorldRenderer.prototype, "initPostProcessAndShadows")
      .mockImplementationOnce(() => {
        throw new Error("simulated stage 1 failure");
      });

    const handle2 = mountPaintTheBarRed(
      container2,
      {
        input: inputCtrl2.reader,
        pollInput: () => inputCtrl2.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug: debug2,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          engine2 = new NullEngine();
          return engine2;
        },
        modelLoader: mockLoader,
        storage: createMemoryStorage(),
        startInMenu: true,
        progressiveLoading: true,
        yieldFrame,
      },
    );

    try {
      const scene2 = (engine2 as NullEngine | null)?.scenes[0];
      expect(scene2?.shadowsEnabled).toBe(false);
      expect(scene2?.activeCamera?.layerMask).toBe(0);

      // Release Stage 0 yield -> Stage 1 throws while scene is muted -> catch restores mute + fallback builds
      yieldResolvers.shift()?.();
      await Promise.resolve();
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(debug2.getState()?.["loading"]).toBe(false);
      expect(scene2?.shadowsEnabled).toBe(true);
      expect(scene2?.activeCamera?.layerMask).not.toBe(0);
      expect(scene2?.activeCamera?.fov).toBeCloseTo(0.96, 3);
    } finally {
      initPostSpy.mockRestore();
      handle2.dispose();
    }
  });
});
