import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installFakeDom, type FakeDomHarness } from "../../../tests/helpers/fakeDom.ts";
import { createControllableInput } from "../../../tests/helpers/fakeInput.ts";
import { createMemoryStorage } from "../../../tests/helpers/memoryStorage.ts";
import { createMockModelLoader } from "../../../tests/helpers/mockModelLoader.ts";
import { DebugRegistry } from "../../shared/debug.ts";
import { GAME_ID, SEEKER_MAX_HEARTS } from "./constants.ts";
import { mountMecchaChameleon } from "./index.ts";
import { MECCHA_MODEL_IDS } from "./modelCatalog.ts";
import { MecchaSceneController } from "./sceneController.ts";
import { getStageDefinition } from "./stages.ts";

describe("mountMecchaChameleon headless NullEngine integration", () => {
  let dom: FakeDomHarness | null = null;

  afterEach(() => {
    dom?.restore();
    dom = null;
  });

  function installDomHarness(): FakeDomHarness {
    dom = installFakeDom();
    return dom;
  }

  it("mounts cleanly on a bare fake container compatible with gameContracts.test.ts", () => {
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const bareContainer = {
      clientWidth: 1280,
      clientHeight: 720,
      style: { cursor: "default" },
      ownerDocument: {
        createElement: () => ({
          dataset: {},
          style: { width: "", height: "", display: "", touchAction: "", outline: "" },
          width: 0,
          height: 0,
          tabIndex: 0,
          getContext: () => null,
          remove: () => {},
        }),
      },
      appendChild: (node: unknown) => node,
    } as unknown as HTMLElement;

    const handle = mountMecchaChameleon(
      bareContainer,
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
      },
    );

    expect(debug.getActive()?.gameId).toBe(GAME_ID);
    expect(debug.getState()?.["runtime"]).toBe("babylon");
    expect(debug.getState()?.["loading"]).toBe(false);
    expect(debug.getState()?.["loadingProgress"]).toBe(1);
    expect(debug.getState()?.["coldLoadMs"]).toBeNull();
    expect(debug.getState()?.["totalModels"]).toBe(MECCHA_MODEL_IDS.length);

    handle.dispose();
    expect(debug.getActive()).toBeNull();
    expect(bareContainer.style.cursor).toBe("default");
  });

  it("runs Title -> Hider Prep -> Paint Studio (mouse/gamepad paint, eyedropper, poses, wall-stick) -> Hunt (taunt) -> Reveal -> Reset", async () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();
    const storage = createMemoryStorage();

    const handle = mountMecchaChameleon(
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
        modelLoader: createMockModelLoader().loader,
        storage,
        startInTitle: true,
      },
    );

    await vi.waitFor(() => {
      expect(debug.getState()?.["modelsReady"]).toBe(true);
    });
    expect(debug.getState()?.["loadedModels"]).toBe(MECCHA_MODEL_IDS.length);
    expect(debug.getState()?.["mode"]).toBe("title");
    expect(debug.getState()?.["activeLights"]).toBeLessThanOrEqual(3);

    // Select stage & start Hider round via HUD buttons
    rawContainer.findOne((el) => el.dataset["stageOption"] === "party-mansion")?.dispatch("click");
    rawContainer.findOne((el) => el.dataset["roleOption"] === "hider")?.dispatch("click");
    rawContainer.findOne((el) => el.dataset["titleAction"] === "start")?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("prep");
    expect(debug.getState()?.["role"]).toBe("hider");

    // Step one frame to clear postTransitionGuardFrames
    debug.invoke("stepFrame");

    // Open Paint Studio via HUD button (releases pointer lock & disables RMB->triggerLeft)
    rawContainer.findOne((el) => el.dataset["hudAction"] === "toggle-paint")?.dispatch("click");
    expect(debug.getState()?.["activeOverlay"]).toBe("paint");
    expect(inputCtrl.setMouseRightAsTriggerLeft).toHaveBeenLastCalledWith(false);

    // Exercise Paint Studio HUD controls: swatch, roughness, pattern, target zone, brush size, fill, undo, reset, eyedropper
    rawContainer.findOne((el) => el.dataset["paintSwatch"] === "2")?.dispatch("click");
    rawContainer.findOne((el) => el.dataset["paintPattern"] === "stripes")?.dispatch("click");
    rawContainer.findOne((el) => el.dataset["paintZone"] === "torso")?.dispatch("click");
    rawContainer.findOne((el) => el.dataset["paintBrush"] === "large")?.dispatch("click");
    rawContainer.findOne((el) => el.dataset["paintAction"] === "fill")?.dispatch("click");
    expect(inputCtrl.rumble).toHaveBeenCalled();

    rawContainer.findOne((el) => el.dataset["paintAction"] === "eyedropper")?.dispatch("click");
    rawContainer.findOne((el) => el.dataset["paintAction"] === "undo")?.dispatch("click");
    rawContainer.findOne((el) => el.dataset["paintAction"] === "reset")?.dispatch("click");

    // Mouse painting & RMB orbit drag while Paint Studio is open
    const canvas = rawContainer.findOne((el) => el.tagName === "CANVAS");
    expect(canvas).not.toBeNull();
    canvas?.dispatch("mousedown", { button: 0, clientX: 640, clientY: 360 });
    doc.dispatch("mousemove", { clientX: 660, clientY: 370, movementX: 20, movementY: 10 });
    doc.dispatch("mouseup", { button: 0 });
    canvas?.dispatch("mousedown", { button: 2, clientX: 640, clientY: 360 });
    doc.dispatch("mousemove", { clientX: 680, clientY: 365, movementX: 40, movementY: 5 });
    doc.dispatch("mouseup", { button: 2 });
    const ctxResult = canvas?.dispatch("contextmenu");
    expect(ctxResult?.prevented).toBe(true);

    // Gamepad reticle movement + RT paint/fill + LB 3D eyedropper inside Paint Studio
    const retXBefore = Number(debug.getState()?.["paintReticleX"]);
    inputCtrl.setAxes({ moveX: 1, moveY: -0.5 });
    inputCtrl.setJustPressed({ triggerRight: true, bumperLeft: true });
    debug.invoke("stepFrame");
    inputCtrl.setAxes({});
    inputCtrl.setJustPressed({});
    expect(Number(debug.getState()?.["paintReticleX"])).toBeGreaterThan(retXBefore);

    // Close Paint Studio & open Pose Wheel (Hider keeps RMB free for 3rd-person orbit drag)
    rawContainer.findOne((el) => el.dataset["paintAction"] === "close")?.dispatch("click");
    expect(debug.getState()?.["activeOverlay"]).toBe("none");
    expect(inputCtrl.setMouseRightAsTriggerLeft).toHaveBeenLastCalledWith(false);

    rawContainer.findOne((el) => el.dataset["hudAction"] === "toggle-pose")?.dispatch("click");
    expect(debug.getState()?.["activeOverlay"]).toBe("pose");
    rawContainer.findOne((el) => el.dataset["poseOption"] === "balloon-ball")?.dispatch("click");
    expect(debug.getState()?.["pose"]).toBe("balloon-ball");
    expect(debug.getState()?.["activeOverlay"]).toBe("none");

    // Teleport next to wall and wall-stick via actionSecondary
    const stage = getStageDefinition("party-mansion");
    const actions = debug.getActive()?.actions;
    actions?.["teleportPlayer"]?.(stage.arenaHalfW - 0.5, 0, 0);
    debug.invoke("stepFrame"); // clear 1-frame guard
    inputCtrl.setJustPressed({ actionSecondary: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["wallStuck"]).toBe(true);

    // Lock hide early -> Hunt phase, then trigger Whistle Taunt
    rawContainer.findOne((el) => el.dataset["hudAction"] === "lock-hide")?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("hunt");

    inputCtrl.rumble.mockClear();
    actions?.["triggerTaunt"]?.();
    expect(inputCtrl.rumble).toHaveBeenCalled();

    // Reveal finale -> Swap Role & Next Stage & Return to Title
    actions?.["revealChameleons"]?.(true);
    expect(debug.getState()?.["mode"]).toBe("reveal");
    expect(debug.getState()?.["revealRank"]).not.toBeNull();

    rawContainer.findOne((el) => el.dataset["revealAction"] === "replay")?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("prep");

    actions?.["revealChameleons"]?.(false);
    rawContainer.findOne((el) => el.dataset["revealAction"] === "swap-role")?.dispatch("click");
    expect(debug.getState()?.["role"]).toBe("seeker");

    actions?.["revealChameleons"]?.(true);
    rawContainer.findOne((el) => el.dataset["revealAction"] === "next-stage")?.dispatch("click");
    expect(debug.getState()?.["stageId"]).toBe("barn-studio");

    actions?.["revealChameleons"]?.(true);
    rawContainer.findOne((el) => el.dataset["revealAction"] === "title")?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("title");

    // Dispose cleanly & verify every listener removed
    handle.dispose();
    handle.dispose();
    expect(debug.getActive()).toBeNull();
    expect(doc.listeners.get("pointerlockchange")?.length ?? 0).toBe(0);
    expect(doc.listeners.get("pointerlockerror")?.length ?? 0).toBe(0);
    expect(doc.listeners.get("mousedown")?.length ?? 0).toBe(0);
    expect(doc.listeners.get("mousemove")?.length ?? 0).toBe(0);
    expect(doc.listeners.get("mouseup")?.length ?? 0).toBe(0);
    expect(canvas?.listeners.get("mousedown")?.length ?? 0).toBe(0);
    expect(canvas?.listeners.get("click")?.length ?? 0).toBe(0);
    expect(canvas?.listeners.get("contextmenu")?.length ?? 0).toBe(0);
    expect(inputCtrl.setMouseRightAsTriggerLeft).toHaveBeenLastCalledWith(true);
  });

  it("prevents mouse Paint Studio clicks from overwriting Reset White and supports Hider RMB orbit without Lock Hide", () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();

    const handle = mountMecchaChameleon(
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
        startInTitle: false,
      },
    );

    const canvas = rawContainer.findOne((el) => el.tagName === "CANVAS");
    expect(canvas).not.toBeNull();

    // Hider Prep: RMB drag orbits camera cleanly and does NOT map RMB -> triggerLeft (no accidental Lock Hide)
    expect(inputCtrl.setMouseRightAsTriggerLeft).toHaveBeenLastCalledWith(false);
    const camBefore = debug.getState()?.["camera"] as { x: number; z: number };
    canvas?.dispatch("mousedown", { button: 2, clientX: 640, clientY: 360 });
    doc.dispatch("mousemove", { clientX: 740, clientY: 360, movementX: 100, movementY: 0 });
    debug.invoke("stepFrame");
    doc.dispatch("mouseup", { button: 2 });
    const camAfter = debug.getState()?.["camera"] as { x: number; z: number };
    expect(debug.getState()?.["mode"]).toBe("prep");
    expect(Math.hypot(camAfter.x - camBefore.x, camAfter.z - camBefore.z)).toBeGreaterThan(0.1);

    // Open Paint Studio, paint mint, then simulate mouse click on Reset White (fires document mousedown + triggerRight)
    debug.getActive()?.actions?.["openPaintStudio"]?.();
    debug.getActive()?.actions?.["applyPaintPreset"]?.("#3EFFD3", 0.05, "solid", "all");
    expect(debug.getState()?.["roughness"]).toBe(0.05);

    doc.dispatch("mousedown", { button: 0, clientX: 100, clientY: 640 });
    rawContainer.findOne((el) => el.dataset["paintAction"] === "reset")?.dispatch("click");
    inputCtrl.setHeld({ triggerRight: true });
    inputCtrl.setJustPressed({ triggerRight: true });
    debug.invoke("stepFrame");
    doc.dispatch("mouseup", { button: 0 });
    inputCtrl.setHeld({});
    inputCtrl.setJustPressed({});
    debug.invoke("stepFrame");

    // Reset White MUST NOT be overwritten by mouse triggerRight bleed!
    expect(debug.getState()?.["roughness"]).toBe(0.75);

    // Switching to Seeker mode re-enables RMB -> triggerLeft for Inspect Zoom
    debug.getActive()?.actions?.["startGame"]?.("seeker", "barn-studio");
    expect(inputCtrl.setMouseRightAsTriggerLeft).toHaveBeenLastCalledWith(true);

    handle.dispose();
  });

  it("runs Seeker Mode (zoom, aim, hit & miss shots, sonar ping) and pointer-lock click-latch / Esc auto-pause", () => {
    const { doc, container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();

    const handle = mountMecchaChameleon(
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
        storage: createMemoryStorage(),
        startInTitle: true,
      },
    );

    const actions = debug.getActive()?.actions;
    const canvas = rawContainer.findOne((el) => el.tagName === "CANVAS");
    expect(canvas).not.toBeNull();

    // Start Seeker Mode directly in Barn Studio Hunt phase
    actions?.["startGame"]?.("seeker", "barn-studio");
    actions?.["setPhase"]?.("hunt");
    expect(debug.getState()?.["mode"]).toBe("hunt");
    expect(debug.getState()?.["role"]).toBe("seeker");
    expect(debug.getState()?.["stageId"]).toBe("barn-studio");
    expect(debug.getState()?.["missHearts"]).toBe(SEEKER_MAX_HEARTS);

    // Click to acquire pointer lock while triggerRight is held -> latched, MUST NOT fire!
    canvas?.dispatch("mousedown", { button: 0, clientX: 640, clientY: 360 });
    canvas?.dispatch("click");
    expect(canvas?.requestPointerLock).toHaveBeenCalledTimes(1);

    inputCtrl.setHeld({ triggerRight: true });
    inputCtrl.setJustPressed({ triggerRight: true });
    debug.invoke("stepFrame");
    expect(debug.getState()?.["missHearts"]).toBe(SEEKER_MAX_HEARTS);

    // Release button clears click-latch
    inputCtrl.setHeld({});
    inputCtrl.setJustPressed({});
    debug.invoke("stepFrame");

    // Simulate browser granting pointer lock + mouse look
    doc.pointerLockElement = canvas;
    doc.dispatch("pointerlockchange");
    expect(debug.getState()?.["pointerLocked"]).toBe(true);

    const playerBefore = debug.getState()?.["player"] as { yaw: number };
    doc.dispatch("mousemove", { movementX: 90, movementY: -15 });
    debug.invoke("stepFrame");
    const playerAfter = debug.getState()?.["player"] as { yaw: number };
    expect(playerAfter.yaw).not.toBe(playerBefore.yaw);

    // Hold Inspect Zoom (triggerLeft) + Sonar Ping (bumperRight)
    inputCtrl.setHeld({ triggerLeft: true });
    inputCtrl.setJustPressed({ bumperRight: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["zooming"]).toBe(true);
    inputCtrl.setHeld({});
    debug.invoke("stepFrame");

    // Fire a guaranteed MISS straight into ceiling -> loses 1 heart + rumble
    inputCtrl.rumble.mockClear();
    const firedMiss = actions?.["fireShot"]?.({ x: 0, y: 1, z: 0 });
    expect(firedMiss).toBe(true);
    expect(debug.getState()?.["missHearts"]).toBe(SEEKER_MAX_HEARTS - 1);
    expect(inputCtrl.rumble).toHaveBeenCalled();

    // Advance past shot cooldown (0.52s)
    for (let i = 0; i < 40; i += 1) {
      debug.invoke("stepFrame");
    }

    // Fire a HIT directly at an unspotted AI chameleon -> remainingHiders drops by 1
    const stage = getStageDefinition("barn-studio");
    const remainingBefore = Number(debug.getState()?.["remainingHiders"]);
    // Teleport near first hiding anchor and shoot across each anchor until one hits
    let hitOne = false;
    for (const anchor of stage.hidingAnchors) {
      actions?.["teleportPlayer"]?.(anchor.x, 0, anchor.z - 2.0, 0, 0);
      const dx = 0;
      const dy = anchor.y + 0.55 - 1.48;
      const dz = 2.0;
      const fired = actions?.["fireShot"]?.({ x: dx, y: dy, z: dz });
      if (fired && Number(debug.getState()?.["remainingHiders"]) < remainingBefore) {
        hitOne = true;
        break;
      }
      for (let i = 0; i < 40; i += 1) {
        debug.invoke("stepFrame");
      }
      if (debug.getState()?.["mode"] === "reveal") {
        break;
      }
    }
    expect(hitOne).toBe(true);

    // Unintentional pointer unlock (Esc) pauses cleanly and suppresses next pause key edge
    actions?.["startGame"]?.("seeker", "barn-studio");
    actions?.["setPhase"]?.("hunt");
    doc.pointerLockElement = canvas;
    doc.dispatch("pointerlockchange");
    doc.pointerLockElement = null;
    doc.dispatch("pointerlockchange");
    expect(debug.getState()?.["mode"]).toBe("paused");

    // Next pause press is suppressed so Esc doesn't immediately unpause
    inputCtrl.setJustPressed({ pause: true });
    debug.invoke("stepFrame");
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("paused");

    // Resume via HUD pause button & test pointerlockerror resilience
    rawContainer.findOne((el) => el.dataset["pauseOption"] === "0")?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("hunt");
    doc.dispatch("pointerlockerror");
    expect(debug.getState()?.["mode"]).toBe("hunt");

    handle.dispose();
  });

  it("exercises all GameDebugHandle actions/controls, input mode toggle, and debugPanelPaused preservation across reset", () => {
    const { container, rawContainer } = installDomHarness();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const inputCtrl = createControllableInput();

    const handle = mountMecchaChameleon(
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
        storage: createMemoryStorage(),
        startInTitle: true,
      },
    );

    const actions = debug.getActive()?.actions;
    expect(actions).toBeDefined();

    // Title mode role & stage changes
    actions?.["setMode"]?.("seeker");
    expect(debug.getState()?.["role"]).toBe("seeker");
    expect(debug.getState()?.["mode"]).toBe("title");

    actions?.["setStage"]?.("backrooms-lounge", true);
    expect(debug.getState()?.["stageId"]).toBe("backrooms-lounge");
    expect(debug.getState()?.["mode"]).toBe("title");

    // Open Paint Studio from title starts Hider Prep automatically
    actions?.["openPaintStudio"]?.();
    expect(debug.getState()?.["mode"]).toBe("prep");
    expect(debug.getState()?.["role"]).toBe("hider");
    expect(debug.getState()?.["activeOverlay"]).toBe("paint");

    actions?.["applyPaintPreset"]?.("#3EFFD3", 0.0, "spots", "all", "#E821A5");
    expect(debug.getState()?.["activeHex"]).toBe("#3EFFD3");
    expect(debug.getState()?.["roughness"]).toBe(0);
    expect(debug.getState()?.["pattern"]).toBe("spots");

    actions?.["sampleEyedropper"]?.(640, 360);
    actions?.["closePaintStudio"]?.();
    expect(debug.getState()?.["activeOverlay"]).toBe("none");

    actions?.["openPoseWheel"]?.();
    expect(debug.getState()?.["activeOverlay"]).toBe("pose");
    actions?.["setPose"]?.("flat-plank");
    expect(debug.getState()?.["pose"]).toBe("flat-plank");
    actions?.["closePoseWheel"]?.();
    expect(debug.getState()?.["activeOverlay"]).toBe("none");

    actions?.["setOverlay"]?.("paint");
    expect(debug.getState()?.["activeOverlay"]).toBe("paint");
    actions?.["setOverlay"]?.("none");

    actions?.["setOrbit"]?.(1.2, 0.35, 3.0);
    actions?.["clearToast"]?.();
    actions?.["resetVisualPhase"]?.();

    // Pause + Input mode toggling (Xbox vs Keyboard-Mouse)
    actions?.["setPaused"]?.(true);
    expect(debug.getState()?.["isPaused"]).toBe(true);
    actions?.["setInputMode"]?.("xbox");
    expect(debug.getState()?.["inputMode"]).toBe("xbox");
    actions?.["setInputMode"]?.("keyboard-mouse");
    expect(debug.getState()?.["inputMode"]).toBe("keyboard-mouse");
    actions?.["setInputMode"]?.(null);

    // Pause menu buttons (Restart & Title & Launcher)
    rawContainer.findOne((el) => el.dataset["pauseOption"] === "1")?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("prep");

    // Debug controls: freezeSim, nextStage, swapRole, revealChameleons, resetRun
    debug.invoke("freezeSim", true);
    expect(debug.getState()?.["frozen"]).toBe(true);
    debug.invoke("freezeSim", false);
    expect(debug.getState()?.["frozen"]).toBe(false);

    debug.invoke("nextStage");
    expect(debug.getState()?.["stageId"]).toBe("party-mansion");

    debug.invoke("swapRole");
    expect(debug.getState()?.["role"]).toBe("seeker");

    debug.invoke("revealChameleons");
    expect(debug.getState()?.["mode"]).toBe("reveal");

    // onPanelOpenChange preserves debugPanelPaused across Debug Panel "Reset Run"
    debug.getActive()?.onPanelOpenChange?.(true);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
    debug.invoke("resetRun");
    expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
    debug.getActive()?.onPanelOpenChange?.(false);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(false);

    // Return to launcher control
    debug.invoke("returnToLauncher");
    expect(returnToLauncher).toHaveBeenCalledTimes(1);

    handle.dispose();
  });

  it("ignores Paint Studio mouse strokes inside the left UI panel, coalesces viewport drags into one undo step, and keeps frozen stepFrame music silent", () => {
    const { doc, container, rawContainer } = installDomHarness();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const rawCanvas = doc.createElement("canvas");
    rawCanvas.clientWidth = 1280;
    rawCanvas.clientHeight = 720;
    rawContainer.appendChild(rawCanvas);
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();

    const controller = new MecchaSceneController({
      scene,
      canvas: rawCanvas as unknown as HTMLCanvasElement,
      container,
      context: {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      storage: createMemoryStorage(),
      startInTitle: false,
    });

    // Open Paint Studio & stub 3D paint picker to always report a valid chameleon torso hit
    controller.sim.setOverlay("paint");
    const pickSpy = vi
      .spyOn(controller.entities3d, "pickChameleonPaintTarget")
      .mockReturnValue({ chameleonId: "player-hider", zone: "torso", u: 0.5, v: 0.75 });
    const hudUpdateSpy = vi.spyOn(controller.hud, "update");

    // 1. Clicking/dragging inside the docked left Paint Studio panel (x < 1280 * 0.29 = 371.2) MUST NOT paint
    rawCanvas.dispatch("mousedown", { button: 0, clientX: 120, clientY: 360 });
    doc.dispatch("mousemove", { clientX: 200, clientY: 360, movementX: 80, movementY: 0 });
    doc.dispatch("mouseup", { button: 0 });
    expect(pickSpy).not.toHaveBeenCalled();
    expect(controller.sim.getSnapshot().playerHider?.paint.ops.length).toBe(0);

    // 2. Starting in 3D viewport then dragging leftward into panel ignores left-panel points
    //    and does NOT synchronously flush HUD/redraws during mousemove; whole drag = 1 undo step!
    rawCanvas.dispatch("mousedown", { button: 0, clientX: 640, clientY: 360 });
    expect(pickSpy).toHaveBeenCalledTimes(1);
    hudUpdateSpy.mockClear();

    doc.dispatch("mousemove", { clientX: 660, clientY: 360, movementX: 20, movementY: 0 });
    doc.dispatch("mousemove", { clientX: 680, clientY: 360, movementX: 20, movementY: 0 });
    doc.dispatch("mousemove", { clientX: 150, clientY: 360, movementX: -530, movementY: 0 });
    // Zero synchronous HUD updates or picks during mousemove (coalesced for rAF!)
    expect(hudUpdateSpy).not.toHaveBeenCalled();
    expect(pickSpy).toHaveBeenCalledTimes(1);

    // rAF update flushes the 2 in-viewport queued points once (and ignores clientX=150)
    controller.update(1 / 60);
    expect(pickSpy).toHaveBeenCalledTimes(3);
    expect(hudUpdateSpy).toHaveBeenCalledTimes(1);
    expect(controller.sim.getSnapshot().playerHider?.paint.ops.length).toBe(3);

    doc.dispatch("mouseup", { button: 0 });

    // Single undoPaint reverts the entire 3-dot mouse drag back to 0 ops
    controller.sim.undoPaint();
    expect(controller.sim.getSnapshot().playerHider?.paint.ops.length).toBe(0);

    // 3. Frozen simulation + debug stepFrame MUST keep audio music mode "off"
    controller.sim.setOverlay("none");
    debug.invoke("freezeSim", true);
    expect(controller.audio.getMusicMode()).toBe("off");
    debug.invoke("stepFrame");
    expect(controller.sim.frozen).toBe(true);
    expect(controller.audio.getMusicMode()).toBe("off");

    controller.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("runs staged progressive loading (muted render, 10 GLBs before syncStage, 2-pass warmup, idle confetti invariant, post-load guard)", async () => {
    const { doc, container, rawContainer } = installDomHarness();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const rawCanvas = doc.createElement("canvas");
    rawCanvas.clientWidth = 1280;
    rawCanvas.clientHeight = 720;
    rawContainer.appendChild(rawCanvas);
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const returnToLauncher = vi.fn();

    const frameResolvers: Array<() => void> = [];
    const yieldFrame = (): Promise<void> =>
      new Promise<void>((resolve) => {
        frameResolvers.push(resolve);
      });
    const flushOneFrame = async (): Promise<void> => {
      const next = frameResolvers.shift();
      next?.();
      await Promise.resolve();
      await Promise.resolve();
    };

    const observedRenderFovs: number[] = [];
    const originalRender = scene.render.bind(scene);
    const renderSpy = vi.spyOn(scene, "render").mockImplementation(() => {
      observedRenderFovs.push(Number(controller.camera.fov.toFixed(2)));
      originalRender();
    });

    const controller = new MecchaSceneController({
      scene,
      canvas: rawCanvas as unknown as HTMLCanvasElement,
      container,
      context: {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      modelLoader: createMockModelLoader().loader,
      storage: createMemoryStorage(),
      startInTitle: true,
      progressiveLoading: true,
      yieldFrame,
    });

    const confettiMesh = scene.meshes.find((m) => m.name === "meccha-confetti-base");
    expect(confettiMesh?.isEnabled()).toBe(false);

    // Synchronously registered debug handle reports loading state, muted camera/shadows, and skipped syncStage
    expect(debug.getActive()?.gameId).toBe(GAME_ID);
    expect(debug.getState()?.["loading"]).toBe(true);
    expect(debug.getState()?.["modelsReady"]).toBe(false);
    expect(debug.getState()?.["coldLoadMs"]).toBeNull();
    expect(controller.worldBuilder.getActiveStageId()).toBeNull();
    expect(controller.camera.layerMask).toBe(0);
    expect(scene.shadowsEnabled).toBe(false);

    // Loading overlay is mounted and visible; input mode switching updates Xbox/KBM hint live
    const loadingOverlayEl = rawContainer.findOne((el) => el.dataset["overlay"] === "loading");
    expect(loadingOverlayEl).not.toBeNull();
    expect(loadingOverlayEl?.style["display"]).toBe("flex");
    debug.getActive()?.actions?.["setInputMode"]?.("xbox");
    expect(loadingOverlayEl?.findOne((el) => el.dataset["xboxGlyph"] === "B")).not.toBeNull();
    debug.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
    expect(loadingOverlayEl?.findOne((el) => el.classList.contains("bl-keycap"))).not.toBeNull();
    controller.resize(1920, 1080);

    // While loading, confirm does NOT start the round
    inputCtrl.setJustPressed({ confirm: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("title");
    expect(debug.getState()?.["loading"]).toBe(true);

    // Advance yielded startup frames until loading completes
    for (let i = 0; i < 12 && debug.getState()?.["loading"] === true; i += 1) {
      await flushOneFrame();
    }
    await vi.waitFor(() => {
      expect(debug.getState()?.["loading"]).toBe(false);
    });

    // Verify completion telemetry, restored render flags, 2-pass wide-FOV warmup, and idle confetti invariant
    expect(debug.getState()?.["loadingProgress"]).toBe(1);
    expect(debug.getState()?.["modelsReady"]).toBe(true);
    expect(debug.getState()?.["loadedModels"]).toBe(MECCHA_MODEL_IDS.length);
    expect(typeof debug.getState()?.["coldLoadMs"]).toBe("number");
    expect(Number(debug.getState()?.["coldLoadMs"])).toBeGreaterThanOrEqual(0);
    expect(controller.worldBuilder.getActiveStageId()).toBe("party-mansion");
    expect(controller.camera.layerMask).not.toBe(0);
    expect(scene.shadowsEnabled).toBe(true);
    expect(observedRenderFovs.filter((fov) => fov === 1.55)).toHaveLength(2);
    expect(renderSpy.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(confettiMesh?.isEnabled()).toBe(false);
    expect(loadingOverlayEl?.style["display"]).toBe("none");

    // 2-frame post-load guard suppresses accidental Title confirm on Frames 1 & 2, then allows on Frame 3
    inputCtrl.setJustPressed({ confirm: true });
    controller.update(1 / 60);
    expect(debug.getState()?.["mode"]).toBe("title");
    controller.update(1 / 60);
    expect(debug.getState()?.["mode"]).toBe("title");
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(debug.getState()?.["mode"]).toBe("prep");

    controller.dispose();
    scene.dispose();
    engine.dispose();
  });

  it("allows cancel/pause to return to launcher while loading (unless debug panel is paused) and cleans up cleanly on mid-load dispose", async () => {
    const { doc, container, rawContainer } = installDomHarness();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const rawCanvas = doc.createElement("canvas");
    rawCanvas.clientWidth = 1280;
    rawCanvas.clientHeight = 720;
    rawContainer.appendChild(rawCanvas);
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const returnToLauncher = vi.fn();

    const pendingYield = (): Promise<void> => new Promise<void>(() => {});

    const controller = new MecchaSceneController({
      scene,
      canvas: rawCanvas as unknown as HTMLCanvasElement,
      container,
      context: {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      storage: createMemoryStorage(),
      progressiveLoading: true,
      yieldFrame: pendingYield,
    });

    expect(debug.getState()?.["loading"]).toBe(true);
    expect(scene.shadowsEnabled).toBe(false);
    expect(controller.camera.layerMask).toBe(0);
    expect(rawContainer.findOne((el) => el.dataset["overlay"] === "loading")).not.toBeNull();

    // When debug panel is open, cancel/pause must NOT return to launcher
    debug.getActive()?.onPanelOpenChange?.(true);
    inputCtrl.setJustPressed({ cancel: true });
    controller.update(1 / 60);
    expect(returnToLauncher).not.toHaveBeenCalled();

    // Close debug panel, then pause/cancel returns to launcher immediately
    debug.getActive()?.onPanelOpenChange?.(false);
    inputCtrl.setJustPressed({ pause: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(returnToLauncher).toHaveBeenCalledTimes(1);

    // Mid-load dispose restores muted scene/camera state and removes loading overlay DOM cleanly
    controller.dispose();
    await Promise.resolve();
    expect(debug.getActive()).toBeNull();
    expect(scene.shadowsEnabled).toBe(true);
    expect(controller.camera.layerMask).not.toBe(0);
    expect(rawContainer.findOne((el) => el.dataset["overlay"] === "loading")).toBeNull();

    scene.dispose();
    engine.dispose();
  });

  it("handles progressiveLoading: true safely on a bare fake container without crashing", async () => {
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const bareContainer = {
      clientWidth: 1280,
      clientHeight: 720,
      style: { cursor: "default" },
      ownerDocument: {
        createElement: () => ({
          dataset: {},
          style: { width: "", height: "", display: "", touchAction: "", outline: "" },
          width: 0,
          height: 0,
          tabIndex: 0,
          getContext: () => null,
          remove: () => {},
        }),
      },
      appendChild: (node: unknown) => node,
    } as unknown as HTMLElement;

    const handle = mountMecchaChameleon(
      bareContainer,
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
        progressiveLoading: true,
        yieldFrame: () => Promise.resolve(),
      },
    );

    await vi.waitFor(() => {
      expect(debug.getState()?.["loading"]).toBe(false);
    });
    expect(debug.getState()?.["modelsReady"]).toBe(true);
    expect(typeof debug.getState()?.["coldLoadMs"]).toBe("number");

    handle.dispose();
    expect(debug.getActive()).toBeNull();
  });

  it("immediately cancels queued model loads on mid-load cancel before dispose and suppresses HUD actions while loading", async () => {
    const { doc, container, rawContainer } = installDomHarness();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const rawCanvas = doc.createElement("canvas");
    rawCanvas.clientWidth = 1280;
    rawCanvas.clientHeight = 720;
    rawContainer.appendChild(rawCanvas);
    const debug = new DebugRegistry();
    const inputCtrl = createControllableInput();
    const returnToLauncher = vi.fn();

    const frameResolvers: Array<() => void> = [];
    const yieldFrame = (): Promise<void> =>
      new Promise<void>((resolve) => {
        frameResolvers.push(resolve);
      });

    const pendingModelResolvers: Array<(c: AssetContainer) => void> = [];
    const mockLoader = vi.fn(
      (_source: string | ArrayBufferView, _targetScene: Scene) =>
        new Promise<AssetContainer>((resolve) => {
          pendingModelResolvers.push(resolve);
        }),
    );

    const controller = new MecchaSceneController({
      scene,
      canvas: rawCanvas as unknown as HTMLCanvasElement,
      container,
      context: {
        input: inputCtrl.reader,
        pollInput: () => inputCtrl.reader.getSnapshot(),
        returnToLauncher,
        debug,
        getAudioContext: () => null,
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      modelLoader: mockLoader,
      storage: createMemoryStorage(),
      startInTitle: true,
      progressiveLoading: true,
      yieldFrame,
    });

    // Advance past Stage 0 yield so Stage 1 begins loading 6 concurrent models (leaving 4 queued)
    frameResolvers.shift()?.();
    await vi.waitFor(() => {
      expect(mockLoader).toHaveBeenCalledTimes(6);
    });
    expect(debug.getState()?.["loading"]).toBe(true);

    // HUD callbacks MUST be suppressed while loading
    rawContainer.findOne((el) => el.dataset["roleOption"] === "seeker")?.dispatch("click");
    rawContainer.findOne((el) => el.dataset["stageOption"] === "barn-studio")?.dispatch("click");
    rawContainer.findOne((el) => el.dataset["titleAction"] === "start")?.dispatch("click");
    rawContainer.findOne((el) => el.dataset["titleAction"] === "launcher")?.dispatch("click");
    expect(debug.getState()?.["mode"]).toBe("title");
    expect(debug.getState()?.["role"]).toBe("hider");
    expect(debug.getState()?.["stageId"]).toBe("party-mansion");
    expect(returnToLauncher).not.toHaveBeenCalled();

    // Mid-load cancel immediately aborts queued model loads BEFORE dispose()
    inputCtrl.setJustPressed({ cancel: true });
    controller.update(1 / 60);
    inputCtrl.setJustPressed({});
    expect(returnToLauncher).toHaveBeenCalledTimes(1);

    // Resolve all 6 in-flight loads without disposing: the 4 remaining queued models must NOT start
    while (pendingModelResolvers.length > 0) {
      const resolve = pendingModelResolvers.shift();
      resolve?.({
        materials: [],
        meshes: [],
        dispose: vi.fn(),
      } as unknown as AssetContainer);
    }
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(mockLoader).toHaveBeenCalledTimes(6);
    expect(controller.catalog.isReady()).toBe(false);
    expect(controller.worldBuilder.getActiveStageId()).toBeNull();

    controller.dispose();
    scene.dispose();
    engine.dispose();
  });
});
