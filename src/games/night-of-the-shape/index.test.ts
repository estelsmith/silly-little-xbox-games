import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { describe, expect, it, vi } from "vitest";
import { DebugRegistry } from "../../shared/debug.ts";
import {
  createEmptyActionMap,
  type InputAction,
  type InputReader,
  type InputSnapshot,
} from "../../shared/input.ts";
import { GAME_ID } from "./config.ts";
import { formatNightClock } from "./hud.ts";
import { mountNightOfTheShape } from "./index.ts";
import { computeFpSlashPose } from "./worldRenderer.ts";

function createFakeContainer(): HTMLElement {
  const children: unknown[] = [];
  const fakeEl = (): Record<string, unknown> => ({
    dataset: {},
    style: { width: "", height: "", display: "", touchAction: "", outline: "", cursor: "" },
    width: 0,
    height: 0,
    tabIndex: 0,
    getContext: () => null,
    addEventListener: () => {},
    removeEventListener: () => {},
    remove: () => {},
  });

  return {
    clientWidth: 1280,
    clientHeight: 720,
    style: { cursor: "default" },
    ownerDocument: {
      createElement: fakeEl,
    },
    appendChild: (node: unknown) => {
      children.push(node);
      return node;
    },
  } as unknown as HTMLElement;
}

describe("mountNightOfTheShape", () => {
  it("mounts cleanly with NullEngine, runs debug actions, and disposes without leaks", () => {
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const rumble = vi.fn();
    const setMouseRightAsTriggerLeft = vi.fn();
    const uiSounds = {
      playMove: vi.fn(),
      playConfirm: vi.fn(),
      playBack: vi.fn(),
    };

    let nextJustPressed: Partial<Record<InputAction, boolean>> = {};
    const mockInput: InputReader = {
      getSnapshot: (): InputSnapshot => ({
        held: createEmptyActionMap(),
        justPressed: { ...createEmptyActionMap(), ...nextJustPressed },
        moveX: 0,
        moveY: 0,
        aimX: 0,
        aimY: 0,
        gamepadConnected: false,
      }),
      isHeld: () => false,
      justPressed: (action) => Boolean(nextJustPressed[action]),
      rumble,
      setMouseRightAsTriggerLeft,
    };

    const handle = mountNightOfTheShape(
      createFakeContainer(),
      {
        input: mockInput,
        pollInput: () => mockInput.getSnapshot(),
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

    expect(setMouseRightAsTriggerLeft).toHaveBeenCalledWith(false);
    expect(debug.getActive()?.gameId).toBe(GAME_ID);
    expect(debug.getState()?.["mode"]).toBe("menu");

    // Title menu navigation & selection triggers UI move and confirm sounds
    nextJustPressed = { down: true };
    debug.invoke("stepFrame");
    expect(uiSounds.playMove).toHaveBeenCalledTimes(1);
    nextJustPressed = { up: true };
    debug.invoke("stepFrame");
    expect(uiSounds.playMove).toHaveBeenCalledTimes(2);
    nextJustPressed = {};

    // Open Character Select, switch preview to Jason, confirm & toggle back
    expect(debug.getState()?.["selectedCharacter"]).toBe("the-shape");
    debug.getActive()?.actions?.["openCharacterSelect"]?.();
    expect(debug.getState()?.["mode"]).toBe("character-select");
    debug.getActive()?.actions?.["setCharacterPreview"]?.("jason", false);
    expect(debug.getState()?.["previewCharacter"]).toBe("jason");
    for (let i = 0; i < 6; i += 1) {
      debug.invoke("stepFrame");
    }
    nextJustPressed = { confirm: true };
    debug.invoke("stepFrame");
    nextJustPressed = {};
    expect(debug.getState()?.["mode"]).toBe("menu");
    expect(debug.getState()?.["selectedCharacter"]).toBe("jason");
    debug.invoke("toggleCharacter");
    expect(debug.getState()?.["selectedCharacter"]).toBe("ghost");
    debug.invoke("toggleCharacter");
    expect(debug.getState()?.["selectedCharacter"]).toBe("the-shape");
    debug.getActive()?.actions?.["selectCharacter"]?.("ghost");
    expect(debug.getState()?.["selectedCharacter"]).toBe("ghost");
    debug.getActive()?.actions?.["selectCharacter"]?.("jason");
    expect(debug.getState()?.["selectedCharacter"]).toBe("jason");
    debug.getActive()?.actions?.["selectCharacter"]?.("the-shape");
    expect(debug.getState()?.["selectedCharacter"]).toBe("the-shape");

    // Start hunt via debug action, step frames, toggle camera, stalk & slash target
    debug.getActive()?.actions?.["startHunt"]?.();
    debug.invoke("stepFrame");
    expect(uiSounds.playConfirm).toHaveBeenCalled();
    expect(debug.getState()?.["mode"]).toBe("playing");
    expect(debug.getState()?.["remaining"]).toBe(12);
    expect(debug.getState()?.["nightId"]).toBe(1);

    // Pause menu navigation emits move & back sounds
    nextJustPressed = { pause: true };
    debug.invoke("stepFrame");
    expect(debug.getState()?.["isPaused"]).toBe(true);
    expect(uiSounds.playBack).toHaveBeenCalledTimes(1);
    nextJustPressed = { down: true };
    debug.invoke("stepFrame");
    expect(uiSounds.playMove).toHaveBeenCalledTimes(4);
    nextJustPressed = { pause: true };
    debug.invoke("stepFrame");
    expect(debug.getState()?.["isPaused"]).toBe(false);
    nextJustPressed = {};

    expect(debug.getState()?.["cameraMode"]).toBe("first-person");
    debug.getActive()?.actions?.["setCameraMode"]?.("third-person");
    expect(debug.getState()?.["cameraMode"]).toBe("third-person");
    debug.getActive()?.actions?.["setCameraMode"]?.("first-person");
    debug.getActive()?.actions?.["setSlashProgress"]?.(0.38);
    debug.getActive()?.actions?.["setSlashProgress"]?.(0);
    debug.getActive()?.actions?.["setKillCam"]?.("rib-lift", 0.52, 0);
    expect(debug.getState()?.["killCamActive"]).toBe(true);
    expect(debug.getState()?.["killCamVariant"]).toBe("rib-lift");
    debug.getActive()?.actions?.["setKillCam"]?.(null);
    expect(debug.getState()?.["killCamActive"]).toBe(false);

    // Opening the debug panel automatically freezes simulation, and kill cam preview buttons play live
    debug.getActive()?.onPanelOpenChange?.(true);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(true);
    debug.invoke("playKillCamHeadTilt");
    expect(debug.getState()?.["killCamActive"]).toBe(true);
    expect(debug.getState()?.["killCamVariant"]).toBe("head-tilt-slash");
    debug.invoke("playKillCamBackLunge");
    expect(debug.getState()?.["killCamVariant"]).toBe("back-lunge");
    debug.invoke("playKillCamSedanSlam");
    expect(debug.getState()?.["killCamVariant"]).toBe("sedan-slam");
    debug.invoke("playKillCamWallPin");
    expect(debug.getState()?.["killCamVariant"]).toBe("wall-pin");
    debug.invoke("playKillCamRibLift");
    expect(debug.getState()?.["killCamVariant"]).toBe("rib-lift");
    debug.invoke("killCamProgress", 0.5);
    expect(debug.getState()?.["killCamActive"]).toBe(true);
    debug.invoke("evilTier", 3);
    expect(debug.getState()?.["evilTier"]).toBe(3);
    debug.invoke("evilTier", 1);
    expect(debug.getState()?.["evilTier"]).toBe(1);
    debug.invoke("nightId", 3);
    expect(debug.getState()?.["nightId"]).toBe(3);
    debug.invoke("nightId", 1);
    expect(debug.getState()?.["nightId"]).toBe(1);
    debug.invoke("sabotageNwFuse");
    expect(debug.getState()?.["fuseBoxesSabotaged"]).toBe(1);
    debug.invoke("teleportInsideHouse");
    expect(debug.getState()?.["isIndoors"]).toBe(true);
    debug.getActive()?.actions?.["setKillCam"]?.(null);
    debug.getActive()?.onPanelOpenChange?.(false);
    expect(debug.getState()?.["debugPanelPaused"]).toBe(false);

    debug.getActive()?.actions?.["setStalking"]?.(true);
    expect(debug.getState()?.["isStalking"]).toBe(true);

    debug.getActive()?.actions?.["positionNearTarget"]?.(0, 1.3);
    expect(debug.getState()?.["contextualPrompt"]).toBeTruthy();
    debug.getActive()?.actions?.["triggerSlash"]?.();
    for (let i = 0; i < 10; i += 1) {
      debug.invoke("stepFrame");
    }
    expect(Number(debug.getState()?.["eliminated"])).toBeGreaterThanOrEqual(1);
    expect(rumble).toHaveBeenCalled();

    debug.getActive()?.actions?.["setInputMode"]?.("xbox");
    debug.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
    debug.getActive()?.actions?.["setInputMode"]?.(null);

    // Trigger victory state
    debug.getActive()?.actions?.["triggerVictory"]?.();
    expect(debug.getState()?.["mode"]).toBe("victory");
    expect(debug.getState()?.["remaining"]).toBe(0);
    expect(Number(debug.getState()?.["lastScore"])).toBeGreaterThan(0);
    expect(debug.getState()?.["lastRank"]).toBeTruthy();

    // Return to launcher via menu cancel
    debug.getActive()?.actions?.["openMainMenu"]?.();
    nextJustPressed = { cancel: true };
    debug.invoke("stepFrame");
    expect(returnToLauncher).toHaveBeenCalledOnce();

    handle.dispose();
    expect(debug.getActive()).toBeNull();
    expect(setMouseRightAsTriggerLeft).toHaveBeenLastCalledWith(true);
  });

  it("formats night clock cleanly", () => {
    expect(formatNightClock(0)).toBe("00:00");
    expect(formatNightClock(65.9)).toBe("01:05");
    expect(formatNightClock(-4)).toBe("00:00");
  });

  it("sweeps first-person knife smoothly from upper-right wind-up to lower-left cleave and back to rest", () => {
    const rest = computeFpSlashPose(0);
    const windUp = computeFpSlashPose(0.18);
    const midSlash = computeFpSlashPose(0.38);
    const endSlash = computeFpSlashPose(0.58);
    const recovered = computeFpSlashPose(1);

    // Wind-up pulls right & up
    expect(windUp.x).toBeGreaterThan(rest.x);
    expect(windUp.y).toBeGreaterThan(rest.y);
    // Cleave sweeps diagonally across screen to lower-left while thrusting forward
    expect(midSlash.z).toBeGreaterThan(windUp.z);
    expect(endSlash.x).toBeLessThan(0);
    expect(endSlash.y).toBeLessThan(windUp.y);
    // Recovery returns cleanly to rest pose
    expect(recovered.x).toBeCloseTo(rest.x, 5);
    expect(recovered.y).toBeCloseTo(rest.y, 5);
    expect(recovered.z).toBeCloseTo(rest.z, 5);
  });
});
