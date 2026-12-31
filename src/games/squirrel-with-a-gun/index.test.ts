import { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FakeDomHarness, installFakeDom } from "../../../tests/helpers/fakeDom.ts";
import { createControllableInput } from "../../../tests/helpers/fakeInput.ts";
import { DebugRegistry } from "../../shared/debug.ts";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import { GAME_ID } from "./config.ts";
import { mountSquirrelWithAGun } from "./index.ts";

describe("mountSquirrelWithAGun", () => {
  let dom: FakeDomHarness;

  beforeEach(() => {
    dom = installFakeDom();
  });

  afterEach(() => {
    dom.restore();
  });

  it("mounts cleanly with NullEngine, runs debug controls & actions, and disposes cleanly", () => {
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const uiSounds = {
      playMove: vi.fn(),
      playConfirm: vi.fn(),
      playBack: vi.fn(),
    };

    const input = createControllableInput();

    const handle = mountSquirrelWithAGun(
      dom.container,
      {
        input: input.reader,
        pollInput: () => input.reader.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
        uiSounds,
      },
      {
        engineFactory: () => new NullEngine(),
        startInMenu: true,
      },
    );

    expect(input.setMouseRightAsTriggerLeft).toHaveBeenCalledWith(true);
    expect(debug.getActive()?.gameId).toBe(GAME_ID);
    const initState = debug.getState();
    expect(initState?.["runtime"]).toBe("babylon");
    expect(initState?.["mode"]).toBe("menu");
    expect(initState?.["loading"]).toBe(false);
    expect(initState?.["loadingProgress"]).toBe(1);
    expect(initState?.["coldLoadMs"]).toBeNull();
    expect(initState?.["modelsReady"]).toBe(true);
    expect(initState?.["totalModels"]).toBe(11);
    expect(initState?.["totalGoldenAcorns"]).toBe(6);
    expect(initState?.["levelId"]).toBe("cookout-cul-de-sac");
    expect(initState?.["stageNumber"]).toBe(1);

    // Title menu navigation emits UI move sound
    input.setJustPressed({ down: true });
    debug.invoke("stepFrame");
    expect(uiSounds.playMove).toHaveBeenCalledTimes(1);
    input.setJustPressed({});

    // Start game via debug action
    debug.getActive()?.actions?.["startGame"]?.();
    expect(debug.getState()?.["mode"]).toBe("playing");
    expect(uiSounds.playConfirm).toHaveBeenCalled();

    // Clear post-resume guard frame, then fire a shot & verify rumble + ammo decrement
    debug.invoke("stepFrame");
    const ammoBefore = Number(debug.getState()?.["ammo"]);
    input.setHeld({ triggerRight: true });
    input.setJustPressed({ triggerRight: true });
    debug.invoke("stepFrame");
    expect(Number(debug.getState()?.["ammo"])).toBe(ammoBefore - 1);
    expect(input.rumble).toHaveBeenCalled();
    input.setHeld({});
    input.setJustPressed({});

    // Exercise debug controls & actions
    debug.invoke("freezeSim", true);
    expect(debug.getState()?.["frozen"]).toBe(true);
    debug.getActive()?.actions?.["freezeSim"]?.(false);
    expect(debug.getState()?.["frozen"]).toBe(false);

    debug.invoke("giveAllWeapons");
    debug.getActive()?.actions?.["setWeapon"]?.("smg");
    expect(debug.getState()?.["weapon"]).toBe("smg");

    debug.getActive()?.actions?.["setAds"]?.(true);
    expect(debug.getState()?.["adsActive"]).toBe(true);

    debug.getActive()?.actions?.["setAmmo"]?.(5, 2.5);
    expect(debug.getState()?.["ammo"]).toBe(5);
    expect(debug.getState()?.["reloadCircles"]).toBe(2.5);

    debug.invoke("refillReloadCircles");
    expect(debug.getState()?.["reloadCircles"]).toBe(4);

    debug.getActive()?.actions?.["setPose"]?.(4, 2, -6, 0.5, -0.2);
    expect(debug.getState()?.["x"]).toBe(4);

    debug.getActive()?.actions?.["collectGoldenAcorn"]?.(0);
    expect(debug.getState()?.["goldenAcorns"]).toBe(1);

    debug.getActive()?.actions?.["setAirborneJetpackPreview"]?.();
    expect(debug.getState()?.["grounded"]).toBe(false);
    expect(debug.getState()?.["weapon"]).toBe("smg");

    debug.getActive()?.actions?.["triggerTakedownState"]?.();
    expect(debug.getState()?.["activeTakedown"]).toBe(true);
    debug.getActive()?.actions?.["triggerTakedownPreview"]?.();
    expect(debug.getState()?.["activeTakedown"]).toBe(true);

    debug.getActive()?.actions?.["setInputMode"]?.("xbox");
    expect(debug.getState()?.["inputMode"]).toBe("xbox");
    debug.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
    expect(debug.getState()?.["inputMode"]).toBe("keyboard-mouse");
    debug.getActive()?.actions?.["setInputMode"]?.(null);

    debug.getActive()?.actions?.["clearToast"]?.();
    debug.getActive()?.actions?.["setPaused"]?.(true);
    expect(debug.getState()?.["isPaused"]).toBe(true);
    debug.getActive()?.actions?.["setPaused"]?.(false);
    expect(debug.getState()?.["isPaused"]).toBe(false);

    debug.getActive()?.actions?.["triggerDefeat"]?.();
    expect(debug.getState()?.["mode"]).toBe("defeat");
    debug.getActive()?.actions?.["triggerVictory"]?.();
    expect(debug.getState()?.["mode"]).toBe("victory");

    // Exercise multi-level debug actions (setLevel, nextStage control, setBossTankStunned)
    debug.getActive()?.actions?.["setLevel"]?.("invalid-stage-id", false);
    expect(debug.getState()?.["levelId"]).toBe("cookout-cul-de-sac");

    debug.getActive()?.actions?.["setLevel"]?.("secret-bunker", false);
    expect(debug.getState()?.["levelId"]).toBe("secret-bunker");
    expect(debug.getState()?.["stageNumber"]).toBe(2);
    expect(debug.getState()?.["targetsTotal"]).toBe(6);

    debug.invoke("nextStage");
    expect(debug.getState()?.["levelId"]).toBe("splash-zone");
    expect(debug.getState()?.["slidesTotal"]).toBe(3);

    debug.getActive()?.actions?.["setLevel"]?.("fathers-tank-hangar", false);
    expect(debug.getState()?.["levelId"]).toBe("fathers-tank-hangar");
    expect(debug.getState()?.["stageNumber"]).toBe(5);
    input.rumble.mockClear();
    debug.getActive()?.actions?.["setBossTankStunned"]?.();
    const bossTankState = debug.getState()?.["bossTank"] as { state?: string } | null;
    expect(bossTankState?.state).toBe("stunned_hatch_open");
    expect(input.rumble).toHaveBeenCalled();

    debug.getActive()?.onPanelOpenChange?.(true);
    debug.getActive()?.onPanelOpenChange?.(false);

    // Reset to menu and cancel to trigger returnToLauncher (runtimeShell plays exit sound; sim avoids double ui-back)
    uiSounds.playBack.mockClear();
    debug.getActive()?.actions?.["setLevel"]?.("cookout-cul-de-sac", true);
    expect(debug.getState()?.["mode"]).toBe("menu");
    input.setJustPressed({ cancel: true });
    debug.invoke("stepFrame");
    expect(returnToLauncher).toHaveBeenCalledOnce();
    expect(uiSounds.playBack).not.toHaveBeenCalled();

    handle.dispose();
    expect(debug.getActive()).toBeNull();
  });

  it("latches firing on click-to-lock, applies mouse look while locked, and pauses on unexpected pointer unlock", () => {
    const debug = new DebugRegistry();
    const input = createControllableInput();

    const handle = mountSquirrelWithAGun(
      dom.container,
      {
        input: input.reader,
        pollInput: () => input.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => new NullEngine(),
        startInMenu: false,
      },
    );

    // Clear post-resume guard frame
    debug.invoke("stepFrame");

    // Click canvas to acquire pointer lock -> firing must be latched until triggerRight releases
    const ammoBefore = Number(debug.getState()?.["ammo"]);
    const canvas = dom.rawContainer.getOne((element) => element.tagName === "CANVAS");
    canvas.dispatch("mousedown", { button: 0 });
    canvas.dispatch("click", { button: 0 });
    input.setHeld({ triggerRight: true });
    input.setJustPressed({ triggerRight: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["ammo"]).toBe(ammoBefore);

    // Release trigger -> latch clears -> next press fires
    input.setHeld({});
    input.setJustPressed({});
    debug.invoke("stepFrame");
    input.setHeld({ triggerRight: true });
    input.setJustPressed({ triggerRight: true });
    debug.invoke("stepFrame");
    expect(Number(debug.getState()?.["ammo"])).toBe(ammoBefore - 1);
    input.setHeld({});
    input.setJustPressed({});

    // Simulate pointer lock active -> mousemove updates yaw
    dom.doc.pointerLockElement = canvas;
    dom.doc.dispatch("pointerlockchange");
    const yawBefore = Number(debug.getState()?.["yaw"]);
    dom.doc.dispatch("mousemove", { movementX: 120, movementY: -40 });
    debug.invoke("stepFrame");
    expect(Number(debug.getState()?.["yaw"])).not.toBeCloseTo(yawBefore, 3);

    // Simulate user pressing Escape -> unexpected pointer unlock pauses cleanly
    // Even if a same-frame Escape keydown arrives with pause+cancel, it must stay paused!
    dom.doc.pointerLockElement = null;
    dom.doc.dispatch("pointerlockchange");
    expect(debug.getState()?.["isPaused"]).toBe(true);
    input.setJustPressed({ pause: true, cancel: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["isPaused"]).toBe(true);
    input.setJustPressed({});

    // Resuming while LMB is still held (e.g. clicking Resume button) must latch fire until release
    const ammoBeforeResume = Number(debug.getState()?.["ammo"]);
    debug.getActive()?.actions?.["setPaused"]?.(false);
    input.setHeld({ triggerRight: true });
    input.setJustPressed({ triggerRight: true });
    debug.invoke("stepFrame");
    debug.invoke("stepFrame");
    expect(Number(debug.getState()?.["ammo"])).toBe(ammoBeforeResume);
    input.setHeld({});
    input.setJustPressed({});
    debug.invoke("stepFrame");

    // Dispose cleanly removes listeners and exits lock if owned
    dom.doc.pointerLockElement = canvas;
    handle.dispose();
    expect(dom.doc.exitPointerLock).toHaveBeenCalledOnce();
    expect(dom.doc.listeners.get("pointerlockchange")).toHaveLength(0);
  });

  it("dispatches sound and rumble for multi-biome events (targets, lava, water, slides, void, and Boss Tank)", () => {
    const debug = new DebugRegistry();
    const input = createControllableInput();

    const handle = mountSquirrelWithAGun(
      dom.container,
      {
        input: input.reader,
        pollInput: () => input.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => new NullEngine(),
        startInMenu: false,
      },
    );

    const stepDt = (dt: number): void => {
      debug.getActive()?.actions?.["stepFrame"]?.(dt);
    };

    const fireOnce = (): void => {
      input.setHeld({ triggerRight: true });
      input.setJustPressed({ triggerRight: true });
      stepDt(0.016);
      input.setHeld({});
      input.setJustPressed({});
      stepDt(0.016);
    };

    // 1. Secret Bunker: shoot a target panel + trigger lava hazard respawn
    debug.getActive()?.actions?.["setLevel"]?.("secret-bunker", false);
    stepDt(0.016);
    debug.getActive()?.actions?.["setPose"]?.(-24, 5.0, -7.5, -Math.PI * 0.5, 0);
    fireOnce();
    expect(Number(debug.getState()?.["targetsLit"])).toBeGreaterThanOrEqual(1);

    input.rumble.mockClear();
    debug.getActive()?.actions?.["setPose"]?.(0, 0.05, -18, 0, 0);
    stepDt(0.016);
    expect(input.rumble).toHaveBeenCalled();

    // 2. Splash Zone: trigger water splash bounce + complete a slide chute
    debug.getActive()?.actions?.["setLevel"]?.("splash-zone", false);
    stepDt(0.016);
    input.rumble.mockClear();
    debug.getActive()?.actions?.["setPose"]?.(0, 0.05, -18, 0, 0);
    stepDt(0.016);
    expect(input.rumble).toHaveBeenCalled();

    debug.getActive()?.actions?.["setPose"]?.(-22.0, 5.85, 0, Math.PI * 0.5, 0);
    for (let i = 0; i < 35; i += 1) {
      stepDt(0.03);
    }
    expect(Number(debug.getState()?.["slidesCompleted"])).toBeGreaterThanOrEqual(1);

    // 3. Platforms in the Sky: trigger void hazard respawn
    debug.getActive()?.actions?.["setLevel"]?.("platforms-in-the-sky", false);
    stepDt(0.016);
    input.rumble.mockClear();
    debug.getActive()?.actions?.["setPose"]?.(0, -13, 0, 0, 0);
    stepDt(0.016);
    expect(input.rumble).toHaveBeenCalled();

    // 4. Father's Tank Hangar: tank cannon fire + tread hit + stunned + hatch hit!
    debug.getActive()?.actions?.["setLevel"]?.("fathers-tank-hangar", false);
    stepDt(0.016);
    // Advance enough simulated time (> 1.8s cooldown + 0.85s telegraph) for tank cannon fire
    input.rumble.mockClear();
    for (let i = 0; i < 65; i += 1) {
      stepDt(0.05);
    }
    expect(input.rumble).toHaveBeenCalled();

    // Reset hangar, shoot an intact tread, then stun & clear all 3 phases!
    debug.getActive()?.actions?.["setLevel"]?.("fathers-tank-hangar", false);
    stepDt(0.016);
    const tankInit = debug.getState()?.["bossTank"] as {
      x: number;
      z: number;
      phase: number;
      phaseHp: number;
      treadsIntact: number;
    };
    // Aim at tank's front-left tread pod from close range with shotgun (multi-pellet hits coalesce into 1 rumble IPC call!)
    input.rumble.mockClear();
    debug.getActive()?.actions?.["setWeapon"]?.("shotgun");
    debug.getActive()?.actions?.["setPose"]?.(tankInit.x - 1.4, 0.4, tankInit.z - 2.6, 0.1, 0.05);
    fireOnce();
    const afterTread = debug.getState()?.["bossTank"] as { treadsIntact: number };
    expect(afterTread.treadsIntact).toBeLessThan(tankInit.treadsIntact);
    expect(input.rumble).toHaveBeenCalledTimes(1);

    // Phase 1: stun -> pistol chip hit -> shotgun phase clear!
    debug.getActive()?.actions?.["setBossTankStunned"]?.();
    const t1 = debug.getState()?.["bossTank"] as { x: number; z: number; phaseHp: number };
    debug.getActive()?.actions?.["setWeapon"]?.("pistol");
    debug.getActive()?.actions?.["setPose"]?.(t1.x, 2.9, t1.z - 1.2, 0, -0.45);
    fireOnce();
    const t1Chip = debug.getState()?.["bossTank"] as { phaseHp: number; phase: number };
    expect(t1Chip.phase).toBe(1);
    expect(t1Chip.phaseHp).toBeLessThan(t1.phaseHp);

    debug.getActive()?.actions?.["setWeapon"]?.("shotgun");
    debug.getActive()?.actions?.["setPose"]?.(t1.x, 2.9, t1.z - 1.2, 0, -0.45);
    fireOnce();
    const t2 = debug.getState()?.["bossTank"] as { phase: number; x: number; z: number };
    expect(t2.phase).toBe(2);

    // Phase 2 & Phase 3 -> defeat tank!
    for (const expectedNext of [3, 3]) {
      debug.getActive()?.actions?.["setBossTankStunned"]?.();
      const cur = debug.getState()?.["bossTank"] as { x: number; z: number; state: string };
      debug.getActive()?.actions?.["setWeapon"]?.("shotgun");
      debug.getActive()?.actions?.["setAmmo"]?.(2);
      debug.getActive()?.actions?.["setPose"]?.(cur.x, 2.9, cur.z - 1.2, 0, -0.45);
      fireOnce();
      debug.getActive()?.actions?.["setWeapon"]?.("shotgun");
      debug.getActive()?.actions?.["setAmmo"]?.(2);
      debug.getActive()?.actions?.["setPose"]?.(cur.x, 2.9, cur.z - 1.2, 0, -0.45);
      fireOnce();
      const next = debug.getState()?.["bossTank"] as { phase: number; state: string };
      expect(next.phase).toBe(expectedNext);
    }
    const finalTank = debug.getState()?.["bossTank"] as { state: string };
    expect(finalTank.state).toBe("defeated");

    handle.dispose();
  });

  it("runs progressive loading lifecycle with overlay mounted after HUD, 10 Stage-1 models, post-load input guard, and coldLoadMs", async () => {
    const frameQueue: (() => void)[] = [];
    const yieldFrame = (): Promise<void> =>
      new Promise<void>((resolve) => {
        frameQueue.push(resolve);
      });
    const flushFrame = async (): Promise<void> => {
      const next = frameQueue.shift();
      next?.();
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    };

    const loadedModelSources: string[] = [];
    const mockLoader: ModelContainerLoader = (source, targetScene) => {
      if (typeof source === "string") {
        loadedModelSources.push(source);
      }
      const ac = new AssetContainer(targetScene);
      const box = CreateBox("sq-prog-box", { size: 0.5 }, targetScene);
      const mat = new StandardMaterial("sq-prog-mat", targetScene);
      box.material = mat;
      targetScene.removeMesh(box);
      targetScene.removeMaterial(mat);
      ac.meshes.push(box);
      ac.materials.push(mat);
      return Promise.resolve(ac);
    };

    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const input = createControllableInput();

    let createdEngine: NullEngine | null = null;
    const handle = mountSquirrelWithAGun(
      dom.container,
      {
        input: input.reader,
        pollInput: () => input.reader.getSnapshot(),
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
        startInMenu: true,
        progressiveLoading: true,
        yieldFrame,
      },
    );

    // Synchronously registered debug handle reports loading=true and modelsReady=false
    expect(debug.getActive()?.gameId).toBe(GAME_ID);
    const loadingInit = debug.getState();
    expect(loadingInit?.["loading"]).toBe(true);
    expect(loadingInit?.["modelsReady"]).toBe(false);
    expect(loadingInit?.["coldLoadMs"]).toBeNull();

    // BabylonLoadingOverlay mounted AFTER SquirrelHud (canvas, HUD root, overlay)
    const hudIdx = dom.rawContainer.children.findIndex((c) => c.classList.contains("sq-hud-root"));
    const overlayIdx = dom.rawContainer.children.findIndex(
      (c) => c.dataset["overlay"] === "loading",
    );
    expect(hudIdx).toBeGreaterThanOrEqual(0);
    expect(overlayIdx).toBeGreaterThan(hudIdx);
    const overlayEl = dom.rawContainer.children[overlayIdx];
    expect(overlayEl?.style["display"]).toBe("flex");

    // Scene camera & shadows muted while loading
    const babylonScene = (createdEngine as NullEngine | null)?.scenes[0];
    expect(babylonScene?.shadowsEnabled).toBe(false);
    expect(babylonScene?.activeCamera?.layerMask).toBe(0);

    // Switching inputMode while loading updates overlay hint cleanly without throwing
    debug.getActive()?.actions?.["setInputMode"]?.("xbox");
    expect(overlayEl?.findAll((el) => el.dataset["xboxGlyph"] === "B")[0]).toBeDefined();
    debug.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");

    // While loading, cancel when debug panel is open must NOT return to launcher
    debug.getActive()?.onPanelOpenChange?.(true);
    input.setJustPressed({ cancel: true });
    debug.invoke("stepFrame");
    expect(returnToLauncher).not.toHaveBeenCalled();
    debug.getActive()?.onPanelOpenChange?.(false);
    input.setJustPressed({});

    // Advance all progressive startup stages to completion
    let guard = 0;
    while (debug.getState()?.["loading"] === true && guard < 12) {
      guard += 1;
      await flushFrame();
    }

    const readyState = debug.getState();
    expect(readyState?.["loading"]).toBe(false);
    expect(readyState?.["loadingProgress"]).toBe(1);
    expect(readyState?.["modelsReady"]).toBe(true);
    expect(readyState?.["loadedModels"]).toBe(10);
    expect(typeof readyState?.["coldLoadMs"]).toBe("number");
    expect(Number(readyState?.["coldLoadMs"])).toBeGreaterThanOrEqual(0);
    expect(loadedModelSources.some((src) => src.includes("boss-tank"))).toBe(false);
    expect(overlayEl?.style["display"]).toBe("none");
    expect(babylonScene?.activeCamera?.layerMask).not.toBe(0);

    // Post-load 2-frame input guard suppresses misfired confirm/cancel keys on frames 1 & 2
    input.setJustPressed({ confirm: true, cancel: true });
    debug.invoke("stepFrame");
    debug.invoke("stepFrame");
    expect(debug.getState()?.["mode"]).toBe("menu");
    expect(returnToLauncher).not.toHaveBeenCalled();

    // Frame 3 accepts input normally
    input.setJustPressed({ confirm: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["mode"]).toBe("playing");
    input.setJustPressed({});

    handle.dispose();
    expect(
      dom.rawContainer.children.find((c) => c.dataset["overlay"] === "loading"),
    ).toBeUndefined();
  });

  it("allows cancel/pause to return to launcher while loading and handles mid-load dispose & startup errors safely", async () => {
    const frameQueue: (() => void)[] = [];
    const yieldFrame = (): Promise<void> =>
      new Promise<void>((resolve) => {
        frameQueue.push(resolve);
      });

    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const input = createControllableInput();

    let engine1: NullEngine | null = null;
    const handle1 = mountSquirrelWithAGun(
      dom.container,
      {
        input: input.reader,
        pollInput: () => input.reader.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          engine1 = new NullEngine();
          return engine1;
        },
        progressiveLoading: true,
        yieldFrame,
      },
    );

    const scene1 = (engine1 as NullEngine | null)?.scenes[0];
    expect(debug.getState()?.["loading"]).toBe(true);
    expect(scene1?.activeCamera?.layerMask).toBe(0);
    input.setJustPressed({ cancel: true });
    debug.invoke("stepFrame");
    expect(returnToLauncher).toHaveBeenCalledOnce();
    input.setJustPressed({});

    // Mid-load cancel/dispose restores camera layerMask cleanly and cancels frame yielder
    expect(scene1?.activeCamera?.layerMask).not.toBe(0);
    handle1.dispose();
    // Flush any remaining callbacks after dispose -> must not throw
    while (frameQueue.length > 0) {
      frameQueue.shift()?.();
    }
    await Promise.resolve();
    await Promise.resolve();
    expect(debug.getActive()).toBeNull();

    // Error fallback path: rejecting yieldFrame recovers cleanly and flips loading=false
    const handle2 = mountSquirrelWithAGun(
      dom.container,
      {
        input: input.reader,
        pollInput: () => input.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => new NullEngine(),
        progressiveLoading: true,
        yieldFrame: () => Promise.reject(new Error("yield failed")),
      },
    );

    for (let i = 0; i < 6; i += 1) {
      await Promise.resolve();
    }
    expect(debug.getState()?.["loading"]).toBe(false);
    expect(debug.getState()?.["modelsReady"]).toBe(true);
    handle2.dispose();
  });

  it("immediately cancels frameYielder and active model queue on mid-load cancel without waiting for dispose", async () => {
    const frameQueue: (() => void)[] = [];
    const yieldFrame = (): Promise<void> =>
      new Promise<void>((resolve) => {
        frameQueue.push(resolve);
      });

    const startedSources: string[] = [];
    const pendingModelResolvers: (() => void)[] = [];
    const deferredLoader: ModelContainerLoader = (source, targetScene) => {
      if (typeof source === "string") {
        startedSources.push(source);
      }
      return new Promise<AssetContainer>((resolve) => {
        pendingModelResolvers.push(() => {
          const ac = new AssetContainer(targetScene);
          const box = CreateBox("sq-cancel-box", { size: 0.5 }, targetScene);
          const mat = new StandardMaterial("sq-cancel-mat", targetScene);
          box.material = mat;
          targetScene.removeMesh(box);
          targetScene.removeMaterial(mat);
          ac.meshes.push(box);
          ac.materials.push(mat);
          resolve(ac);
        });
      });
    };

    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const input = createControllableInput();

    const handle = mountSquirrelWithAGun(
      dom.container,
      {
        input: input.reader,
        pollInput: () => input.reader.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => new NullEngine(),
        modelLoader: deferredLoader,
        progressiveLoading: true,
        yieldFrame,
      },
    );

    // Flush Stage 0 frame yield so Stage 1 model queue begins (concurrency 6 of 10 models)
    frameQueue.shift()?.();
    for (let i = 0; i < 6; i += 1) {
      await Promise.resolve();
    }
    expect(startedSources).toHaveLength(6);

    // Mid-load cancel must immediately cancel frameYielder & activeModelQueue even if returnToLauncher does not dispose yet
    input.setJustPressed({ cancel: true });
    debug.invoke("stepFrame");
    debug.invoke("stepFrame");
    expect(returnToLauncher).toHaveBeenCalledTimes(1);
    input.setJustPressed({});

    // Resolving in-flight models & flushing any yields must NOT start the remaining 4 queued models or finish startup
    while (pendingModelResolvers.length > 0) {
      pendingModelResolvers.shift()?.();
    }
    while (frameQueue.length > 0) {
      frameQueue.shift()?.();
    }
    for (let i = 0; i < 12; i += 1) {
      await Promise.resolve();
    }

    expect(startedSources).toHaveLength(6);
    expect(debug.getState()?.["loading"]).toBe(true);
    expect(debug.getState()?.["modelsReady"]).toBe(false);

    handle.dispose();
  });

  it("restores renderMuteHandle and camera FOV cleanly if shader warmup throws during progressive startup", async () => {
    const frameQueue: (() => void)[] = [];
    const yieldFrame = (): Promise<void> =>
      new Promise<void>((resolve) => {
        frameQueue.push(resolve);
      });
    const flushFrame = async (): Promise<void> => {
      frameQueue.shift()?.();
      for (let i = 0; i < 8; i += 1) {
        await Promise.resolve();
      }
    };

    const instantLoader: ModelContainerLoader = (_source, targetScene) => {
      const ac = new AssetContainer(targetScene);
      const box = CreateBox("sq-warmup-err-box", { size: 0.5 }, targetScene);
      const mat = new StandardMaterial("sq-warmup-err-mat", targetScene);
      box.material = mat;
      targetScene.removeMesh(box);
      targetScene.removeMaterial(mat);
      ac.meshes.push(box);
      ac.materials.push(mat);
      return Promise.resolve(ac);
    };

    const debug = new DebugRegistry();
    const input = createControllableInput();

    let createdEngine: NullEngine | null = null;
    const handle = mountSquirrelWithAGun(
      dom.container,
      {
        input: input.reader,
        pollInput: () => input.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => {
          createdEngine = new NullEngine();
          return createdEngine;
        },
        modelLoader: instantLoader,
        progressiveLoading: true,
        yieldFrame,
      },
    );

    const babylonScene = (createdEngine as NullEngine | null)?.scenes[0];
    expect(babylonScene).toBeDefined();
    let threwDuringWarmup = false;
    if (babylonScene) {
      const originalRender = babylonScene.render.bind(babylonScene);
      vi.spyOn(babylonScene, "render").mockImplementation(() => {
        if (!threwDuringWarmup && Math.abs((babylonScene.activeCamera?.fov ?? 0) - 1.55) < 0.01) {
          threwDuringWarmup = true;
          throw new Error("simulated shader warmup throw");
        }
        originalRender();
      });
    }

    let guard = 0;
    while (debug.getState()?.["loading"] === true && guard < 12) {
      guard += 1;
      await flushFrame();
    }

    expect(threwDuringWarmup).toBe(true);
    expect(debug.getState()?.["loading"]).toBe(false);
    expect(babylonScene?.shadowsEnabled).toBe(true);
    expect(babylonScene?.activeCamera?.layerMask).not.toBe(0);
    expect(babylonScene?.activeCamera?.fov).not.toBeCloseTo(1.55, 2);

    handle.dispose();
  });
});
