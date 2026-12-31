import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  installFakeDom,
  type FakeDocument,
  type FakeElement,
} from "../../../tests/helpers/fakeDom.ts";
import {
  createControllableInput,
  type ControllableInput,
} from "../../../tests/helpers/fakeInput.ts";
import { createMemoryStorage } from "../../../tests/helpers/memoryStorage.ts";
import { DebugRegistry } from "../../shared/debug.ts";
import type { InputReader, RumbleOptions } from "../../shared/input.ts";
import type { StorageLike } from "../../shared/storage.ts";
import { GAME_ID, PLAYER_MAX_HP, SENTINEL_SHRINE_POS, ZONE_3_BASIN_FLOOR_Y } from "./constants.ts";
import { mountHellbreaker } from "./index.ts";
import { HellbreakerSceneController } from "./sceneController.ts";
import { loadDifficultySliders, loadHellbreakerRecords, saveDifficultySliders } from "./storage.ts";

interface ControllerFixture {
  readonly doc: FakeDocument;
  readonly container: FakeElement;
  readonly canvas: FakeElement;
  readonly engine: NullEngine;
  readonly scene: Scene;
  readonly debug: DebugRegistry;
  readonly input: ControllableInput;
  readonly storage: StorageLike;
  readonly returnToLauncher: ReturnType<typeof vi.fn>;
  readonly controller: HellbreakerSceneController;
  cleanup(): void;
}

function createControllerFixture(options?: {
  readonly startInTitle?: boolean;
  readonly omitLastActiveBinding?: boolean;
  readonly storage?: StorageLike;
}): ControllerFixture {
  const dom = installFakeDom();
  const { doc, container, rawContainer } = dom;
  const canvas = doc.createElement("canvas");
  rawContainer.appendChild(canvas);

  const engine = new NullEngine();
  const scene = new Scene(engine);
  const debug = new DebugRegistry();
  const input = createControllableInput();
  const storage = options?.storage ?? createMemoryStorage();
  const returnToLauncher = vi.fn();

  const reader: InputReader = options?.omitLastActiveBinding
    ? {
        getSnapshot: () => input.reader.getSnapshot(),
        isHeld: (action) => input.reader.isHeld(action),
        justPressed: (action) => input.reader.justPressed(action),
        rumble: (opts) => {
          input.reader.rumble?.(opts);
        },
        setMouseRightAsTriggerLeft: (enabled) => {
          input.reader.setMouseRightAsTriggerLeft?.(enabled);
        },
      }
    : input.reader;

  const controller = new HellbreakerSceneController({
    scene,
    canvas: canvas as unknown as HTMLCanvasElement,
    container,
    context: {
      input: reader,
      pollInput: () => reader.getSnapshot(),
      returnToLauncher,
      debug,
      getAudioContext: () => null,
    },
    fittedWidth: 1280,
    fittedHeight: 720,
    storage,
    startInTitle: options?.startInTitle ?? true,
  });

  return {
    doc,
    container: rawContainer,
    canvas,
    engine,
    scene,
    debug,
    input,
    storage,
    returnToLauncher,
    controller,
    cleanup() {
      controller.dispose();
      scene.dispose();
      engine.dispose();
      dom.restore();
    },
  };
}

const activeCleanups: (() => void)[] = [];

afterEach(() => {
  while (activeCleanups.length > 0) {
    activeCleanups.pop()?.();
  }
});

describe("mountHellbreaker & HellbreakerSceneController", () => {
  it("mounts via mountBabylonGame, loads persisted sliders, updates, resizes, registers debug handle, and cleans up on dispose", () => {
    const dom = installFakeDom();
    activeCleanups.push(() => {
      dom.restore();
    });
    const { container } = dom;

    const debug = new DebugRegistry();
    const input = createControllableInput();
    const storage = createMemoryStorage();
    saveDifficultySliders(
      {
        preset: "ultra-violence",
        gameSpeed: 1.1,
        parryWindowTier: 2,
        projectileSpeedTier: 4,
        dazeDurationScale: 0.9,
        damageToPlayerScale: 1.5,
        damageToDemonsScale: 1.0,
      },
      storage,
    );
    const returnToLauncher = vi.fn();

    let createdEngine: NullEngine | null = null;
    const handle = mountHellbreaker(
      container,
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
        storage,
        startInTitle: true,
      },
    );

    expect(debug.getActive()?.gameId).toBe(GAME_ID);
    expect(debug.getState()?.["mode"]).toBe("title");
    expect(debug.getState()?.["activeLights"]).toBeLessThanOrEqual(4);
    expect(debug.getState()?.["modelsLoaded"]).toBe(0);
    expect(input.setMouseRightAsTriggerLeft.mock.calls).toEqual([[true]]);

    handle.start();
    // Double start is safe no-op
    handle.start();

    // Trigger one render-loop frame and a window resize to exercise index.ts callbacks
    const eng = createdEngine as NullEngine | null;
    expect(eng).not.toBeNull();
    eng?.runRenderLoop(() => {});
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("resize"));
    }

    // Dispose cleans up debug handle, restores cursor & RMB binding
    handle.dispose();
    expect(debug.getActive()).toBeNull();
    expect(container.style.cursor).toBe("default");
    expect(input.setMouseRightAsTriggerLeft.mock.calls).toEqual([[true], [true]]);
  });

  it("mounts and disposes cleanly with a minimal gameContracts-style fake container", () => {
    const debug = new DebugRegistry();
    const input = createControllableInput();
    const children: unknown[] = [];
    const minimalContainer = {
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
      appendChild: (node: unknown) => {
        children.push(node);
        return node;
      },
    } as unknown as HTMLElement;

    const handle = mountHellbreaker(
      minimalContainer,
      {
        input: input.reader,
        pollInput: () => input.reader.getSnapshot(),
        returnToLauncher: vi.fn(),
        debug,
        getAudioContext: () => null,
      },
      {
        engineFactory: () => new NullEngine(),
      },
    );

    expect(debug.getActive()?.gameId).toBe(GAME_ID);
    expect(debug.getState()).not.toBeNull();

    handle.dispose();
    expect(debug.getActive()).toBeNull();
    expect(minimalContainer.style.cursor).toBe("default");
  });

  it("navigates Title -> Playing -> Pause -> Sliders live edit -> Controls Guide -> Mute -> Resume -> Return to Launcher", () => {
    const fx = createControllerFixture({ startInTitle: true });
    activeCleanups.push(() => {
      fx.cleanup();
    });

    // Advance title orbit safely
    fx.controller.update(0.05);
    expect(fx.debug.getState()?.["mode"]).toBe("title");

    // Navigate down to Difficulty preset row (index 1) and step right to cycle preset & persist
    fx.input.setJustPressed({ down: true });
    fx.controller.update(1 / 60);
    expect(fx.controller.hud.getFocusedMenuIndex()).toBe(1);

    fx.input.setJustPressed({ right: true });
    fx.controller.update(1 / 60);
    expect(loadDifficultySliders(fx.storage).preset).toBe("ultra-violence");

    // Navigate back up to PLAY SIEGE (index 0) and confirm
    fx.input.setJustPressed({ up: true });
    fx.controller.update(1 / 60);
    expect(fx.controller.hud.getFocusedMenuIndex()).toBe(0);

    fx.input.setJustPressed({ confirm: true });
    fx.controller.update(1 / 60);
    expect(fx.debug.getState()?.["mode"]).toBe("playing");

    // 1-frame post-unpause guard: immediate pause or fire on frame 1 must be ignored
    const shellsBefore = fx.controller.sim.getSnapshot().player.shells;
    fx.input.setHeld({ triggerRight: true });
    fx.input.setJustPressed({ triggerRight: true, pause: true });
    fx.controller.update(1 / 60);
    expect(fx.debug.getState()?.["mode"]).toBe("playing");
    expect(fx.controller.sim.getSnapshot().player.shells).toBe(shellsBefore);

    // Frame 2: pause now works cleanly
    fx.input.setHeld({});
    fx.input.setJustPressed({ pause: true });
    fx.controller.update(1 / 60);
    expect(fx.debug.getState()?.["mode"]).toBe("paused");

    // Open Difficulty Sliders panel via LB/RB tab switch and step a slider live
    fx.input.setJustPressed({ bumperRight: true });
    fx.controller.update(1 / 60);
    expect(fx.controller.hud.isSlidersPanelOpen()).toBe(true);

    // Move down to Game Speed slider (row 1) and step right -> persists custom slider
    fx.input.setJustPressed({ down: true });
    fx.controller.update(1 / 60);
    const speedBefore = fx.controller.sim.getSnapshot().sliders.gameSpeed;
    fx.input.setJustPressed({ right: true });
    fx.controller.update(1 / 60);
    expect(fx.controller.sim.getSnapshot().sliders.gameSpeed).toBeGreaterThan(speedBefore);
    expect(loadDifficultySliders(fx.storage).gameSpeed).toBe(
      fx.controller.sim.getSnapshot().sliders.gameSpeed,
    );

    // Tab switch to Controls Guide
    fx.input.setJustPressed({ bumperLeft: true });
    fx.controller.update(1 / 60);
    expect(fx.controller.hud.isControlsGuideOpen()).toBe(true);
    expect(fx.controller.hud.isSlidersPanelOpen()).toBe(false);

    // Cancel closes Controls Guide before resuming
    fx.input.setJustPressed({ cancel: true });
    fx.controller.update(1 / 60);
    expect(fx.controller.hud.isControlsGuideOpen()).toBe(false);
    expect(fx.debug.getState()?.["mode"]).toBe("paused");

    // Toggle Audio Mute (index 3)
    fx.controller.hud.setFocusedMenuIndex(3);
    fx.input.setJustPressed({ confirm: true });
    fx.controller.update(1 / 60);
    expect(fx.debug.getState()?.["muted"]).toBe(true);

    // Toggle back to unmuted
    fx.input.setJustPressed({ confirm: true });
    fx.controller.update(1 / 60);
    expect(fx.debug.getState()?.["muted"]).toBe(false);

    // Press Esc/pause while paused to resume
    fx.input.setJustPressed({ pause: true });
    fx.controller.update(1 / 60);
    expect(fx.debug.getState()?.["mode"]).toBe("playing");

    // Pause again, then select RETURN TO LAUNCHER (index 5)
    fx.input.setJustPressed({});
    fx.controller.update(1 / 60); // consume post-resume guard
    fx.input.setJustPressed({ pause: true });
    fx.controller.update(1 / 60);
    expect(fx.debug.getState()?.["mode"]).toBe("paused");

    fx.controller.hud.setFocusedMenuIndex(5);
    fx.input.setJustPressed({ confirm: true });
    fx.controller.update(1 / 60);
    expect(fx.returnToLauncher).toHaveBeenCalledTimes(1);
  });

  it("handles Weapon Wheel hold/select, quick-swap tap, D-pad direct slots, variant swap, and Sentinel Shrine flow", () => {
    const fx = createControllerFixture({ startInTitle: false });
    activeCleanups.push(() => {
      fx.cleanup();
    });

    // Clear enemies so we stay calm & test input flows cleanly
    fx.debug.getActive()?.actions?.["clearEnemiesAndProjectiles"]?.();

    // 1. Variant swap via actionSecondary (X/R): combat-shotgun -> super-shotgun
    fx.input.setJustPressed({ actionSecondary: true });
    fx.controller.update(1 / 60);
    expect(fx.controller.sim.getSnapshot().player.equippedWeapon).toBe("super-shotgun");

    // 2. Quick-swap tap (< 180ms) via actionTertiary (Y/Q): super-shotgun -> combat-shotgun
    fx.input.setHeld({ actionTertiary: true });
    fx.input.setJustPressed({ actionTertiary: true });
    fx.controller.update(0.05);
    fx.input.setHeld({});
    fx.input.setJustPressed({});
    fx.controller.update(0.05);
    expect(fx.controller.sim.getSnapshot().player.equippedWeapon).toBe("combat-shotgun");

    // 3. Synthetic single-frame tap (justPressed without held) swaps back
    fx.input.setHeld({});
    fx.input.setJustPressed({ actionTertiary: true });
    fx.controller.update(1 / 60);
    expect(fx.controller.sim.getSnapshot().player.equippedWeapon).toBe("super-shotgun");

    // 4. Direct weapon class slots via D-Pad (Right = Railspike/shredder, Down = Plasma/accelerator, Left = BFC, Up = Shotgun)
    fx.input.setHeld({});
    fx.input.setJustPressed({ dpadRight: true });
    fx.controller.update(1 / 60);
    expect(fx.controller.sim.getSnapshot().player.equippedWeapon).toBe("shredder");

    fx.input.setHeld({});
    fx.input.setJustPressed({ dpadDown: true });
    fx.controller.update(1 / 60);
    expect(fx.controller.sim.getSnapshot().player.equippedWeapon).toBe("accelerator");

    fx.input.setHeld({});
    fx.input.setJustPressed({ dpadLeft: true });
    fx.controller.update(1 / 60);
    expect(fx.controller.sim.getSnapshot().player.equippedWeapon).toBe("bfc");

    fx.input.setHeld({});
    fx.input.setJustPressed({ dpadUp: true });
    fx.controller.update(1 / 60);
    expect(fx.controller.sim.getSnapshot().player.equippedWeapon).toBe("combat-shotgun");

    // 5. Hold actionTertiary >= 180ms opens 0.15x Weapon Wheel, right-stick aims at bottom slot (accelerator), release equips it
    fx.input.setHeld({ actionTertiary: true });
    fx.input.setJustPressed({ actionTertiary: true });
    fx.controller.update(0.1);
    fx.input.setAxes({ aimX: 0, aimY: 1 });
    fx.input.setHeld({ actionTertiary: true });
    fx.input.setJustPressed({});
    fx.controller.update(0.1);
    expect(fx.controller.sim.getSnapshot().weaponWheelOpen).toBe(true);
    expect(fx.controller.sim.getSnapshot().timeScale).toBeLessThan(0.5);

    // Release actionTertiary -> selects hovered weapon ("accelerator") & closes wheel with 1-frame guard
    fx.input.setAxes({ aimX: 0, aimY: 0 });
    fx.input.setHeld({});
    fx.input.setJustPressed({});
    fx.controller.update(1 / 60);
    expect(fx.controller.sim.getSnapshot().weaponWheelOpen).toBe(false);
    expect(fx.controller.sim.getSnapshot().player.equippedWeapon).toBe("accelerator");

    // Consume 1-frame guard, then test wheel D-pad navigation & cancel close when opened via debug
    fx.controller.update(1 / 60);
    fx.debug.getActive()?.actions?.["openWeaponWheel"]?.(true);
    expect(fx.debug.getState()?.["weaponWheelOpen"]).toBe(true);
    fx.input.setHeld({});
    fx.input.setJustPressed({ dpadRight: true });
    fx.controller.update(1 / 60);
    fx.input.setHeld({});
    fx.input.setJustPressed({ cancel: true });
    fx.controller.update(1 / 60);
    expect(fx.debug.getState()?.["weaponWheelOpen"]).toBe(false);
    fx.controller.update(1 / 60);

    // 6. Sentinel Shrine proximity interaction via actionSecondary near SENTINEL_SHRINE_POS
    fx.debug.getActive()?.actions?.["grantCurrencies"]?.(200, 2, 1, 2);
    fx.debug
      .getActive()
      ?.actions?.["setPlayerPose"]?.(
        SENTINEL_SHRINE_POS.x,
        0,
        SENTINEL_SHRINE_POS.z + 2.0,
        Math.PI,
        0,
      );
    fx.input.setHeld({});
    fx.input.setJustPressed({ actionSecondary: true });
    fx.controller.update(1 / 60);
    expect(fx.debug.getState()?.["mode"]).toBe("shrine");

    // Purchase first Guns upgrade ("shotgun-blast") via confirm -> deducts 50 gold & triggers upgrade rumble
    const rumbleBeforeUpgrade = fx.input.rumble.mock.calls.length;
    fx.input.setHeld({});
    fx.input.setJustPressed({ confirm: true });
    fx.controller.update(1 / 60);
    expect(fx.debug.getState()?.["gold"]).toBe(150);
    expect(fx.input.rumble.mock.calls.length).toBeGreaterThan(rumbleBeforeUpgrade);

    // Switch to SHIELD card via bumperRight and equip rune via click
    fx.input.setHeld({});
    fx.input.setJustPressed({ bumperRight: true });
    fx.controller.update(1 / 60);
    const runeBtn = fx.container.findOne((el) => el.dataset["equipRune"] === "heaven-splitter");
    expect(runeBtn).not.toBeNull();
    runeBtn?.dispatch("click", { button: 0 });
    expect(fx.debug.getState()?.["equippedRune"]).toBe("heaven-splitter");

    // Close Shrine via Esc/pause -> returns to playing with 1-frame guard
    fx.input.setHeld({});
    fx.input.setJustPressed({ pause: true });
    fx.controller.update(1 / 60);
    expect(fx.debug.getState()?.["mode"]).toBe("playing");
  });

  it("executes Shield Charge (LT+RT), Glory Strike, and Atlan Mech climax with distinct dual-motor rumble profiles", () => {
    const fx = createControllerFixture({ startInTitle: false });
    activeCleanups.push(() => {
      fx.cleanup();
    });

    const actions = fx.debug.getActive()?.actions;
    actions?.["clearEnemiesAndProjectiles"]?.();
    actions?.["setPlayerPose"]?.(0, 0, 10, Math.PI, 0);
    actions?.["spawnEnemy"]?.("imp-stalker", 0, 5, "advance");

    // LT held + RT justPressed triggers Shield Charge (not firearm fire!)
    const shellsBefore = fx.controller.sim.getSnapshot().player.shells;
    const rumbleBeforeCharge = fx.input.rumble.mock.calls.length;
    fx.input.setHeld({ triggerLeft: true, triggerRight: true });
    fx.input.setJustPressed({ triggerRight: true });
    fx.controller.update(1 / 60);
    expect(fx.controller.sim.getSnapshot().player.shieldCharge.active).toBe(true);
    expect(fx.controller.sim.getSnapshot().player.shells).toBe(shellsBefore);
    expect(fx.input.rumble.mock.calls.length).toBeGreaterThan(rumbleBeforeCharge);

    // Glory Strike on a dazed Hell Knight
    actions?.["clearEnemiesAndProjectiles"]?.();
    actions?.["setPlayerPose"]?.(0, 0, 6, Math.PI, 0);
    const knightId = actions?.["spawnEnemy"]?.("hell-knight", 0, 2.5, "advance") as number;
    actions?.["dazeEnemy"]?.(knightId);
    const rumbleBeforeGlory = fx.input.rumble.mock.calls.length;
    const executed = actions?.["triggerGloryStrike"]?.();
    expect(executed).toBe(true);
    expect(fx.debug.getState()?.["gloryStrikesCount"]).toBe(1);
    expect(fx.input.rumble.mock.calls.length).toBeGreaterThan(rumbleBeforeGlory);

    // Superheated showcase & Boss showcase & Atlan climax showcase (verifying pitch sign convention:
    // negative pitch looks up, positive pitch looks down, matching simGeometry.getLookDirection)
    actions?.["spawnSuperheatShowcase"]?.();
    expect(fx.controller.sim.getSnapshot().thrownShield.embeddedEnemyId).not.toBeNull();
    expect(fx.debug.getState()?.["playerPitch"]).toBeCloseTo(0.02, 5);

    actions?.["startBossFight"]?.();
    expect(fx.debug.getState()?.["bossActive"]).toBe(true);
    expect(fx.debug.getState()?.["equippedWeapon"]).toBe("accelerator");
    expect(fx.debug.getState()?.["playerPitch"]).toBeCloseTo(-0.04, 5);
    expect(fx.debug.getState()?.["activeZone"]).toBe("citadel");
    expect(fx.debug.getState()?.["zoneGate1Open"]).toBe(true);
    expect(fx.debug.getState()?.["zoneGate2Open"]).toBe(true);
    expect((fx.debug.getState()?.["playerPos"] as { y: number }).y).toBeCloseTo(
      ZONE_3_BASIN_FLOOR_Y,
      3,
    );

    const rumbleBeforeAtlan = fx.input.rumble.mock.calls.length;
    actions?.["startAtlanClimax"]?.();
    expect(fx.debug.getState()?.["atlanActive"]).toBe(true);
    expect(fx.debug.getState()?.["simMode"]).toBe("atlan");
    expect(fx.debug.getState()?.["activeZone"]).toBe("warfront");
    expect(fx.debug.getState()?.["playerPitch"]).toBeCloseTo(-0.14, 5);
    expect((fx.debug.getState()?.["playerPos"] as { y: number }).y).toBeCloseTo(
      ZONE_3_BASIN_FLOOR_Y,
      3,
    );
    expect(fx.input.rumble.mock.calls.length).toBeGreaterThan(rumbleBeforeAtlan);

    // Atlan Earth Stomp via bumperLeft & Perfect Dodge via actionPrimary
    fx.input.setHeld({});
    fx.input.setJustPressed({ bumperLeft: true });
    fx.controller.update(1 / 60);
    fx.input.setHeld({});
    fx.input.setJustPressed({ actionPrimary: true });
    fx.controller.update(1 / 60);
    expect(fx.controller.sim.getSnapshot().atlan.stompCooldown).toBeGreaterThan(0);
    expect(fx.controller.sim.getSnapshot().atlan.dodgeCooldown).toBeGreaterThan(0);

    // Retry wave flow from defeat
    actions?.["forceDefeat"]?.();
    expect(fx.debug.getState()?.["mode"]).toBe("defeat");
    actions?.["retryWave"]?.();
    expect(fx.debug.getState()?.["mode"]).toBe("playing");
  });

  it("latches shotgun fire on pointer-lock click until LMB release and pauses on Esc pointerlockchange", async () => {
    const fx = createControllerFixture({ startInTitle: false });
    activeCleanups.push(() => {
      fx.cleanup();
    });

    // Consume initial frame cleanly
    fx.controller.update(1 / 60);
    const shellsStart = fx.controller.sim.getSnapshot().player.shells;

    // Mock requestPointerLock resolving as a Promise
    fx.canvas.requestPointerLock.mockReturnValueOnce(Promise.resolve());

    // Clicking canvas during playing latches fire until !held.triggerRight
    fx.canvas.dispatch("mousedown", { button: 0 });
    fx.canvas.dispatch("click");
    expect(fx.canvas.requestPointerLock).toHaveBeenCalledTimes(1);

    // Even while triggerRight is held/justPressed, shotgun MUST NOT misfire!
    fx.input.setHeld({ triggerRight: true });
    fx.input.setJustPressed({ triggerRight: true });
    fx.controller.update(1 / 60);
    expect(fx.controller.sim.getSnapshot().player.shells).toBe(shellsStart);

    // Releasing LMB clears the latch
    fx.input.setHeld({});
    fx.input.setJustPressed({});
    fx.controller.update(1 / 60);

    // Subsequent click now fires shotgun cleanly & triggers rumble
    fx.input.setHeld({ triggerRight: true });
    fx.input.setJustPressed({ triggerRight: true });
    fx.controller.update(1 / 60);
    expect(fx.controller.sim.getSnapshot().player.shells).toBe(shellsStart - 1);
    expect(fx.input.rumble.mock.calls.length).toBeGreaterThan(0);

    // Simulate browser acquiring pointer lock + locked mousemove look
    fx.doc.pointerLockElement = fx.canvas;
    fx.doc.dispatch("pointerlockchange");
    expect(fx.debug.getState()?.["pointerLocked"]).toBe(true);

    const yawBefore = fx.controller.sim.getSnapshot().player.yaw;
    fx.doc.dispatch("mousemove", { movementX: 100, movementY: 40 });
    fx.input.setHeld({});
    fx.input.setJustPressed({});
    fx.controller.update(1 / 60);
    expect(fx.controller.sim.getSnapshot().player.yaw).not.toBeCloseTo(yawBefore, 4);

    // Simulate Esc unlocking pointer lock -> pauses automatically
    fx.doc.pointerLockElement = null;
    fx.doc.dispatch("pointerlockchange");
    expect(fx.debug.getState()?.["mode"]).toBe("paused");

    // Pointer lock error / rejection fallback unblocks latch safely
    fx.controller.sim.setMode("playing");
    fx.canvas.requestPointerLock.mockReturnValueOnce(Promise.reject(new Error("denied")));
    fx.canvas.dispatch("click");
    await Promise.resolve();
    await Promise.resolve();
    fx.doc.dispatch("pointerlockerror");
    expect(fx.debug.getState()?.["mode"]).toBe("playing");
  });

  it("suppresses same-frame Escape pause+cancel bleed after pointerlockchange exit", () => {
    const fx = createControllerFixture({ startInTitle: false });
    activeCleanups.push(() => {
      fx.cleanup();
    });

    // Acquire pointer lock during active play
    fx.doc.pointerLockElement = fx.canvas;
    fx.doc.dispatch("pointerlockchange");
    expect(fx.debug.getState()?.["pointerLocked"]).toBe(true);
    expect(fx.debug.getState()?.["mode"]).toBe("playing");

    // Simulate Escape releasing pointer lock and also delivering pause + cancel in the same frame
    fx.doc.pointerLockElement = null;
    fx.doc.dispatch("pointerlockchange");
    expect(fx.controller.sim.getMode()).toBe("paused");

    fx.input.setJustPressed({ pause: true, cancel: true });
    fx.controller.update(1 / 60);
    expect(fx.controller.sim.getMode()).toBe("paused");

    // Next Escape press (pause + cancel) resumes cleanly once suppression is consumed
    fx.input.setJustPressed({ pause: true, cancel: true });
    fx.controller.update(1 / 60);
    expect(fx.controller.sim.getMode()).toBe("playing");
  });

  it("uses getLiveView() and reusable scratch state in update() without calling getSnapshot()", () => {
    const fx = createControllerFixture({ startInTitle: false });
    activeCleanups.push(() => {
      fx.cleanup();
    });

    const getSnapshotSpy = vi.spyOn(fx.controller.sim, "getSnapshot");
    const getLiveViewSpy = vi.spyOn(fx.controller.sim, "getLiveView");
    const hudRenderSpy = vi.spyOn(fx.controller.hud, "render");

    // Step several frames in playing mode (including combat input)
    fx.input.setAxes({ moveX: 0.5, moveY: -0.5, aimX: 0.2 });
    fx.input.setHeld({ triggerLeft: true });
    fx.controller.update(1 / 60);
    fx.controller.update(1 / 60);

    // Pause and step in non-playing mode
    fx.input.setHeld({});
    fx.input.setJustPressed({ pause: true });
    fx.controller.update(1 / 60);
    fx.input.setHeld({});
    fx.input.setJustPressed({ down: true });
    fx.controller.update(1 / 60);

    expect(getSnapshotSpy).not.toHaveBeenCalled();
    expect(getLiveViewSpy).toHaveBeenCalled();
    expect(hudRenderSpy.mock.calls.length).toBeGreaterThanOrEqual(4);
    const firstHudArg = hudRenderSpy.mock.calls[0]?.[0];
    const lastHudArg = hudRenderSpy.mock.calls.at(-1)?.[0];
    expect(firstHudArg).toBeDefined();
    expect(lastHudArg).toBe(firstHudArg);
  });

  it("supports right-stick Xbox look, KBM/Gamepad mode switching, resize, and rumble on combat events", () => {
    const fx = createControllerFixture({ startInTitle: false });
    activeCleanups.push(() => {
      fx.cleanup();
    });

    // Switch binding to gamepad and steer with right stick
    fx.input.setLastBinding("gamepad");
    fx.input.setGamepadConnected(true);
    fx.input.setAxes({ aimX: 0.8, aimY: -0.5 });
    const yawBefore = fx.controller.sim.getSnapshot().player.yaw;
    fx.controller.update(0.05);
    expect(fx.debug.getState()?.["inputMode"]).toBe("gamepad");
    expect(fx.controller.sim.getSnapshot().player.yaw).not.toBeCloseTo(yawBefore, 4);

    // Trigger parry showcase -> emits shield-parry + shield-rune-proc rumble
    const rumbleBefore = fx.input.rumble.mock.calls.length;
    fx.debug.getActive()?.actions?.["triggerParryShowcase"]?.();
    expect(fx.input.rumble.mock.calls.length).toBeGreaterThan(rumbleBefore);

    // Shield throw embed into Hell Knight -> emits shield-embed rumble
    fx.debug.getActive()?.actions?.["clearEnemiesAndProjectiles"]?.();
    fx.debug.getActive()?.actions?.["setPlayerPose"]?.(0, 0, 8, Math.PI, 0);
    fx.debug.getActive()?.actions?.["spawnEnemy"]?.("hell-knight", 0, 2, "advance");
    const rumbleBeforeThrow = fx.input.rumble.mock.calls.length;
    fx.debug.getActive()?.actions?.["triggerShieldThrow"]?.();
    expect(fx.controller.sim.getSnapshot().thrownShield.active).toBe(true);
    expect(fx.input.rumble.mock.calls.length).toBeGreaterThanOrEqual(rumbleBeforeThrow);

    // Melee hit across gauntlet, flail, and dreadmace -> distinct melee rumbles
    fx.debug.getActive()?.actions?.["clearEnemiesAndProjectiles"]?.();
    fx.debug.getActive()?.actions?.["setPlayerPose"]?.(0, 0, 8, Math.PI, 0);
    fx.debug.getActive()?.actions?.["spawnEnemy"]?.("hell-knight", 0, 6.0, "advance");
    const rumbleBeforeMelee = fx.input.rumble.mock.calls.length;
    fx.debug.getActive()?.actions?.["triggerMelee"]?.();
    fx.debug.getActive()?.actions?.["equipMelee"]?.("flail");
    fx.debug.getActive()?.actions?.["triggerMelee"]?.();
    fx.debug.getActive()?.actions?.["equipMelee"]?.("dreadmace");
    fx.debug.getActive()?.actions?.["triggerMelee"]?.();
    expect(fx.input.rumble.mock.calls.length).toBeGreaterThan(rumbleBeforeMelee);

    // Fire multiple weapon classes (super-shotgun, bfc, impaler, shredder) -> distinct weapon rumbles
    fx.input.setAxes({ aimX: 0, aimY: 0 });
    for (const weaponId of ["super-shotgun", "bfc", "impaler", "shredder"] as const) {
      fx.debug.getActive()?.actions?.["equipWeapon"]?.(weaponId, true);
      fx.input.setHeld({ triggerRight: true });
      fx.input.setJustPressed({ triggerRight: true });
      fx.controller.update(1 / 60);
      fx.input.setHeld({});
      fx.input.setJustPressed({});
      fx.controller.update(0.05);
    }

    // Heavy landing rumble
    fx.debug.getActive()?.actions?.["setPlayerPose"]?.(0, 4.5, 8, Math.PI, 0);
    const rumbleBeforeFall = fx.input.rumble.mock.calls.length;
    for (let i = 0; i < 45; i += 1) {
      fx.debug.getActive()?.actions?.["stepSim"]?.(1 / 60);
    }
    expect(fx.input.rumble.mock.calls.length).toBeGreaterThan(rumbleBeforeFall);

    // Normal frontal shield block rumble
    fx.debug.getActive()?.actions?.["clearEnemiesAndProjectiles"]?.();
    fx.debug.getActive()?.actions?.["setPlayerPose"]?.(0, 0, 8, Math.PI, 0);
    fx.debug.getActive()?.actions?.["setPlayerVitals"]?.(100, 0, 14, 100);
    fx.debug.getActive()?.actions?.["triggerShieldBlock"]?.();
    fx.debug.getActive()?.actions?.["spawnProjectile"]?.("red-fire", 0, 1.3, 6.9, 0, 0, 14);
    const rumbleBeforeBlock = fx.input.rumble.mock.calls.length;
    fx.input.setHeld({ triggerLeft: true });
    fx.input.setJustPressed({});
    fx.controller.update(0.05);
    expect(fx.input.rumble.mock.calls.length).toBeGreaterThan(rumbleBeforeBlock);
    expect(fx.controller.sim.getSnapshot().player.shieldHp).toBeLessThan(100);

    // Guard break rumble when shield HP drops to 0
    fx.debug.getActive()?.actions?.["setPlayerVitals"]?.(100, 0, 14, 10);
    fx.debug.getActive()?.actions?.["spawnProjectile"]?.("red-fire", 0, 1.3, 6.9, 0, 0, 14);
    const rumbleBeforeBreak = fx.input.rumble.mock.calls.length;
    fx.controller.update(0.05);
    expect(fx.input.rumble.mock.calls.length).toBeGreaterThan(rumbleBeforeBreak);
    expect(fx.controller.sim.getSnapshot().player.shieldState).toBe("guard-broken");

    // Direct hit damage rumble
    fx.input.setHeld({});
    fx.input.setJustPressed({});
    fx.debug.getActive()?.actions?.["spawnProjectile"]?.("red-fire", 0, 1.3, 6.9, 0, 0, 14);
    const rumbleBeforeDmg = fx.input.rumble.mock.calls.length;
    fx.controller.update(0.05);
    expect(fx.input.rumble.mock.calls.length).toBeGreaterThan(rumbleBeforeDmg);

    // Resize updates HUD safely
    fx.controller.resize(1920, 1080);
  });

  it("handles fallback inputMode without getLastActiveBinding and persists Victory/Defeat runs", () => {
    const fx = createControllerFixture({ startInTitle: false, omitLastActiveBinding: true });
    activeCleanups.push(() => {
      fx.cleanup();
    });

    fx.input.setGamepadConnected(true);
    expect(fx.debug.getState()?.["inputMode"]).toBe("gamepad");

    // Earn a parry & force victory -> persists records once
    fx.debug.getActive()?.actions?.["triggerParryShowcase"]?.();
    fx.debug.getActive()?.actions?.["stepSim"]?.(0.5);
    fx.debug.getActive()?.actions?.["forceVictory"]?.();
    expect(fx.debug.getState()?.["mode"]).toBe("victory");

    const afterVictory = loadHellbreakerRecords(fx.storage);
    expect(afterVictory.bestScore).toBeGreaterThanOrEqual(150);
    expect(afterVictory.totalParries).toBe(1);
    expect(afterVictory.fastestClearSec).toBeGreaterThan(0);

    // Return to title via outcome menu cancel must not double-count parries for same worldRevision
    fx.input.setJustPressed({ cancel: true });
    fx.controller.update(1 / 60);
    expect(fx.debug.getState()?.["mode"]).toBe("title");
    expect(loadHellbreakerRecords(fx.storage).totalParries).toBe(1);

    // Start new run & force defeat
    fx.debug.getActive()?.actions?.["startRun"]?.();
    fx.debug.getActive()?.actions?.["forceDefeat"]?.();
    expect(fx.debug.getState()?.["mode"]).toBe("defeat");
  });

  it("exercises all GameDebugHandle controls, actions, godMode, and debugPanelPaused lifecycle", () => {
    const fx = createControllerFixture({ startInTitle: true });
    activeCleanups.push(() => {
      fx.cleanup();
    });

    const handle = fx.debug.getActive();
    expect(handle).not.toBeNull();
    const actions = handle?.actions;

    // Preload models action returns loaded count safely in NullEngine
    expect(actions?.["preloadModels"]?.()).toBe(0);

    // Debug panel pause freezes update loop and survives resetRun control
    handle?.onPanelOpenChange?.(true);
    fx.debug.invoke("resetRun");
    expect(fx.debug.getState()?.["mode"]).toBe("playing");
    const elapsedBefore = fx.controller.sim.getSnapshot().elapsedSec;
    fx.controller.update(0.05);
    expect(fx.controller.sim.getSnapshot().elapsedSec).toBe(elapsedBefore);
    handle?.onPanelOpenChange?.(false);

    // freezeSim & stepFrame controls
    fx.debug.invoke("freezeSim", true);
    expect(fx.debug.getState()?.["frozen"]).toBe(true);
    const elapsedFrozen = fx.controller.sim.getSnapshot().elapsedSec;
    fx.controller.update(0.05);
    expect(fx.controller.sim.getSnapshot().elapsedSec).toBe(elapsedFrozen);

    fx.debug.invoke("stepFrame");
    expect(fx.controller.sim.getSnapshot().elapsedSec).toBeGreaterThan(elapsedFrozen);

    // godMode keeps HP full using dynamic maxHp
    fx.debug.invoke("godMode", true);
    actions?.["setPlayerVitals"]?.(30, 10, 5, 100);
    actions?.["stepSim"]?.(1 / 60);
    expect(fx.debug.getState()?.["hp"]).toBe(PLAYER_MAX_HP);
    fx.debug.invoke("godMode", false);

    // Debug actions: spawnCombatShowcase, spawnIncomingParryOrb, Shrine, Wheel, Sliders, Leader/Boss/Atlan
    actions?.["spawnCombatShowcase"]?.();
    expect(fx.debug.getState()?.["enemiesRemaining"]).toBe(4);
    expect(fx.debug.getState()?.["gold"]).toBe(175);
    expect(fx.debug.getState()?.["playerPitch"]).toBeCloseTo(0.04, 5);

    const orbId = actions?.["spawnIncomingParryOrb"]?.();
    expect(typeof orbId).toBe("number");

    actions?.["openShrine"]?.();
    expect(fx.debug.getState()?.["mode"]).toBe("shrine");
    expect(fx.debug.getState()?.["playerPitch"]).toBeCloseTo(-0.05, 5);
    expect(actions?.["buyUpgrade"]?.("shotgun-blast")).toBe(true);
    expect(actions?.["buyUpgrade"]?.("not-an-upgrade")).toBe(false);
    actions?.["closeShrine"]?.();
    expect(fx.debug.getState()?.["mode"]).toBe("playing");

    actions?.["equipWeapon"]?.("chainshot", true);
    expect(fx.debug.getState()?.["equippedWeapon"]).toBe("chainshot");
    actions?.["equipRune"]?.("holy-swarm");
    expect(fx.debug.getState()?.["equippedRune"]).toBe("holy-swarm");
    actions?.["equipShieldRune"]?.("auto-turret");
    expect(fx.debug.getState()?.["equippedRune"]).toBe("auto-turret");

    actions?.["setWeaponWheelOpen"]?.(true);
    expect(fx.debug.getState()?.["weaponWheelOpen"]).toBe(true);
    const wheelBtn = fx.container.findOne((el) => el.dataset["wheelWeapon"] === "cycler");
    wheelBtn?.dispatch("click", { button: 0 });
    expect(fx.debug.getState()?.["equippedWeapon"]).toBe("cycler");
    expect(fx.debug.getState()?.["weaponWheelOpen"]).toBe(false);

    actions?.["setDifficultySliders"]?.({ gameSpeed: 1.3, parryWindowTier: 5 });
    expect(fx.controller.sim.getSnapshot().sliders.gameSpeed).toBe(1.3);
    actions?.["applyDifficultyPreset"]?.("nightmare");
    expect(fx.controller.sim.getSnapshot().sliders.preset).toBe("nightmare");
    expect(loadDifficultySliders(fx.storage).preset).toBe("nightmare");

    actions?.["setInputMode"]?.("xbox");
    expect(fx.debug.getState()?.["inputMode"]).toBe("gamepad");
    actions?.["setInputMode"]?.("keyboard-mouse");
    expect(fx.debug.getState()?.["inputMode"]).toBe("keyboard-mouse");
    actions?.["setInputMode"]?.(null);

    actions?.["setPaused"]?.(true);
    expect(fx.debug.getState()?.["mode"]).toBe("paused");
    actions?.["setControlsGuideOpen"]?.(true);
    expect(fx.debug.getState()?.["controlsGuideOpen"]).toBe(true);
    actions?.["setSlidersPanelOpen"]?.(true);
    expect(fx.debug.getState()?.["slidersPanelOpen"]).toBe(true);
    expect(fx.debug.getState()?.["controlsGuideOpen"]).toBe(false);
    actions?.["setPaused"]?.(false);
    expect(fx.debug.getState()?.["mode"]).toBe("playing");
    expect(fx.debug.getState()?.["slidersPanelOpen"]).toBe(false);

    actions?.["startLeaderWave"]?.();
    expect(fx.debug.getState()?.["wave"]).toBe(3);

    actions?.["forceWave"]?.(2);
    expect(fx.debug.getState()?.["wave"]).toBe(2);
    expect(fx.debug.getState()?.["activeZone"]).toBe("courtyard");

    // 3-zone debug helpers: goToZone, breachGate1, and deterministic Performance Gate driver
    actions?.["goToZone"]?.("viaduct");
    expect(fx.debug.getState()?.["activeZone"]).toBe("viaduct");
    expect(fx.debug.getState()?.["zoneGate1Open"]).toBe(false);
    const rumbleBeforeBreach = fx.input.rumble.mock.calls.length;
    expect(actions?.["breachGate1"]?.()).toBe(true);
    expect(fx.debug.getState()?.["zoneGate1Open"]).toBe(true);
    expect(fx.input.rumble.mock.calls.length).toBeGreaterThan(rumbleBeforeBreach);
    expect(actions?.["breachGate1"]?.()).toBe(false); // already open
    actions?.["goToZone"]?.("citadel");
    expect(fx.debug.getState()?.["activeZone"]).toBe("citadel");
    actions?.["goToZone"]?.("warfront");
    expect(fx.debug.getState()?.["activeZone"]).toBe("warfront");
    actions?.["goToZone"]?.("not-a-zone");

    // Performance Gate driver runs continuous Boss Pit combat cleanly
    let perfSummary: Record<string, unknown> | undefined;
    for (let i = 0; i < 15; i += 1) {
      perfSummary = actions?.["drivePerfBenchmark"]?.(1 / 30) as Record<string, unknown>;
    }
    expect(perfSummary?.["activeZone"]).toBe("citadel");
    expect((perfSummary?.["enemiesRemaining"] as number) >= 4).toBe(true);
    expect(fx.debug.getState()?.["mode"]).toBe("playing");

    actions?.["triggerShieldCharge"]?.();
    expect(fx.controller.sim.getSnapshot().player.shieldCharge.active).toBe(true);

    actions?.["clearBannerAndToast"]?.();
    actions?.["resetVisualPhase"]?.();
    actions?.["setFreezeSim"]?.(false);
    expect(fx.debug.getState()?.["frozen"]).toBe(false);

    // Invalid inputs handled gracefully
    expect(actions?.["spawnEnemy"]?.("invalid", 0, 0)).toBe(-1);
    expect(actions?.["spawnProjectile"]?.("invalid", 0, 1, 0, 0, 0, 0)).toBe(-1);
    actions?.["setMode"]?.("not-a-mode");
    actions?.["forceOutcome"]?.("invalid");
    actions?.["equipWeapon"]?.("invalid");
    actions?.["equipMelee"]?.("invalid");
    actions?.["equipRune"]?.("invalid");
    actions?.["applyDifficultyPreset"]?.("invalid");
    actions?.["setSliders"]?.("invalid");
    actions?.["superheatEnemy"]?.("invalid");
    actions?.["dazeEnemy"]?.("invalid");

    // Return to launcher via debug action (idempotent)
    actions?.["returnToLauncher"]?.();
    actions?.["returnToLauncher"]?.();
    expect(fx.returnToLauncher).toHaveBeenCalledTimes(1);

    // Double dispose is safe no-op
    fx.controller.dispose();
    fx.controller.dispose();
    fx.controller.update(0.05);
    fx.controller.resize(640, 360);
  });

  it("supports spawnPickup, spawnPickupShowcase, spawnAttackVfxShowcase, pickup rumble/toast, enemy-attack rumble, and recentEvents HUD forwarding", () => {
    const fx = createControllerFixture({ startInTitle: false });
    activeCleanups.push(() => {
      fx.cleanup();
    });

    const actions = fx.debug.getActive()?.actions;
    expect(actions).toBeDefined();

    // 1. spawnPickup validates PickupKind and spawns at explicit or default forward coordinates
    expect(actions?.["spawnPickup"]?.("not-a-pickup", 0, 0)).toBe(-1);
    actions?.["clearEnemiesAndProjectiles"]?.();
    actions?.["setPlayerPose"]?.(0, 0, 10, Math.PI, 0);
    const healthId = actions?.["spawnPickup"]?.("health", 0, 4, 25);
    expect(typeof healthId).toBe("number");
    expect((healthId as number) > 0).toBe(true);
    const defaultPosId = actions?.["spawnPickup"]?.("gold", undefined, undefined);
    expect((defaultPosId as number) > 0).toBe(true);
    expect(fx.controller.sim.getSnapshot().pickups.length).toBe(2);

    // 2. spawnPickupShowcase frames all 9 distinct PickupKinds in unobstructed courtyard positions and freezes cleanly
    actions?.["spawnPickupShowcase"]?.();
    const showcaseSnap = fx.controller.sim.getSnapshot();
    expect(fx.debug.getState()?.["frozen"]).toBe(true);
    expect(showcaseSnap.activeZone).toBe("courtyard");
    expect(showcaseSnap.enemies.length).toBe(0);
    expect(showcaseSnap.projectiles.length).toBe(0);
    expect(showcaseSnap.pickups.length).toBe(9);
    const uniqueKinds = new Set(showcaseSnap.pickups.map((pk) => pk.kind));
    expect(uniqueKinds.size).toBe(9);
    for (const pk of showcaseSnap.pickups) {
      const dist = Math.hypot(pk.x - showcaseSnap.player.x, pk.z - showcaseSnap.player.z);
      expect(dist).toBeGreaterThanOrEqual(4.4);
      // Keep every pickup outside the bottom-left Shield Saw occlusion cone (+X = screen-left at yaw=PI)
      expect(pk.x).toBeLessThanOrEqual(1.8);
    }

    // Confirm frozen simulation keeps all 9 showcase pickups posed in place across update() ticks
    fx.controller.update(0.25);
    expect(fx.controller.sim.getSnapshot().pickups.length).toBe(9);
    actions?.["setFreezeSim"]?.(false);

    // 3. Pickup collection forwards recentEvents to hud.render (and clears immediately after),
    // triggers tactile rumble, and displays toast text for rare pickups
    const observedEventsByCall: string[][] = [];
    const origRender = fx.controller.hud.render.bind(fx.controller.hud);
    vi.spyOn(fx.controller.hud, "render").mockImplementation((state) => {
      observedEventsByCall.push((state.recentEvents ?? []).map((ev) => ev.kind));
      origRender(state);
    });

    actions?.["clearEnemiesAndProjectiles"]?.();
    actions?.["setPlayerPose"]?.(0, 0, 10, Math.PI, 0);
    actions?.["setPlayerVitals"]?.(60, 10, 10, 150);

    // Common pickup (health): light rumble + recentEvents delivery
    const rumbleBeforeHealth = fx.input.rumble.mock.calls.length;
    actions?.["spawnPickup"]?.("health", 0, 9.8, 25);
    fx.controller.update(1 / 60);
    expect(fx.input.rumble.mock.calls.length).toBeGreaterThan(rumbleBeforeHealth);
    expect(observedEventsByCall.some((kinds) => kinds.includes("pickup-collected"))).toBe(true);

    // Subsequent HUD-only render must NOT replay stale recentEvents
    const callsBeforeHudOnly = observedEventsByCall.length;
    actions?.["setInputMode"]?.("gamepad");
    expect(observedEventsByCall.length).toBeGreaterThan(callsBeforeHudOnly);
    expect(observedEventsByCall.at(-1)).toEqual([]);

    // Rare pickups (ruby, wraithstone, demonic-essence, life-sigil): stronger rumble + concise toast
    const rareExpectations: readonly {
      readonly kind: "ruby" | "wraithstone" | "demonic-essence" | "life-sigil";
      readonly toast: string;
    }[] = [
      { kind: "ruby", toast: "RUBY ACQUIRED" },
      { kind: "wraithstone", toast: "WRAITHSTONE ACQUIRED" },
      { kind: "demonic-essence", toast: "DEMONIC ESSENCE · CAPS RAISED" },
      { kind: "life-sigil", toast: "LIFE SIGIL ACQUIRED" },
    ];
    for (const rare of rareExpectations) {
      const rumbleBeforeRare = fx.input.rumble.mock.calls.length;
      fx.controller.sim.emitShowcaseEvent({
        kind: "pickup-collected",
        pickupKind: rare.kind,
        amount: 1,
        position: { x: 0, y: 1, z: 9.8 },
      });
      actions?.["stepSim"]?.(1 / 60);
      expect(fx.input.rumble.mock.calls.length).toBeGreaterThan(rumbleBeforeRare);
      const lastRumble = fx.input.rumble.mock.calls.at(-1)?.[0] as RumbleOptions | undefined;
      expect(lastRumble?.durationMs).toBe(110);
      expect(fx.container.textContent).toContain(rare.toast);
    }

    // 4. Exhaustive enemy-telegraph-red, enemy-melee-attack, and projectile-impact rumble handling
    const rumbleBeforeAttacks = fx.input.rumble.mock.calls.length;
    fx.controller.sim.emitShowcaseEvent({
      kind: "enemy-telegraph-red",
      enemyKind: "mancubus",
      position: { x: 0, y: 2, z: 4 },
      pan: 0,
    });
    fx.controller.sim.emitShowcaseEvent({
      kind: "enemy-melee-attack",
      enemyKind: "hell-titan",
      position: { x: 0, y: 0, z: 0 },
      isGreen: false,
      hit: true,
      pan: 0,
    });
    fx.controller.sim.emitShowcaseEvent({
      kind: "enemy-melee-attack",
      enemyKind: "hell-knight",
      position: { x: 0, y: 0.2, z: 8 },
      isGreen: true,
      hit: false,
      pan: 0,
    });
    fx.controller.sim.emitShowcaseEvent({
      kind: "projectile-impact",
      projectileKind: "red-fire",
      position: { x: 0, y: 1.0, z: 7.5 },
      hitType: "wall",
      pan: 0,
    });
    actions?.["stepSim"]?.(1 / 60);
    expect(fx.input.rumble.mock.calls.length).toBeGreaterThanOrEqual(rumbleBeforeAttacks + 3);
    expect(observedEventsByCall.at(-1)).toContain("enemy-telegraph-red");
    expect(observedEventsByCall.at(-1)).toContain("enemy-melee-attack");
    expect(observedEventsByCall.at(-1)).toContain("projectile-impact");

    // 5. spawnAttackVfxShowcase stages 3 winding-up enemies, 4 oblique layered projectiles, showcase VFX, and freezes cleanly
    actions?.["spawnAttackVfxShowcase"]?.();
    const vfxSnap = fx.controller.sim.getSnapshot();
    expect(fx.debug.getState()?.["frozen"]).toBe(true);
    expect(vfxSnap.activeZone).toBe("courtyard");
    expect(vfxSnap.enemies.length).toBe(3);
    expect(vfxSnap.enemies.some((e) => e.aiState === "windup-green")).toBe(true);
    expect(vfxSnap.enemies.some((e) => e.aiState === "windup-red")).toBe(true);
    expect(vfxSnap.projectiles.length).toBe(4);
    for (const proj of vfxSnap.projectiles) {
      expect(Math.abs(proj.vx)).toBeGreaterThanOrEqual(5);
      expect(proj.vz).toBeGreaterThan(0);
    }
    expect(observedEventsByCall.at(-1)).toContain("enemy-fireball");
    expect(observedEventsByCall.at(-1)).toContain("projectile-impact");
    expect(observedEventsByCall.at(-1)).toContain("enemy-melee-attack");
  });

  it("exposes loading/streaming telemetry in debug state and cleanly handles cancel-to-launcher during progressive startup", async () => {
    const fx = createControllerFixture();
    const state = fx.debug.getState();
    expect(state?.["loading"]).toBe(false);
    expect(state?.["loadingProgress"]).toBe(1);
    expect(state?.["totalModels"]).toBe(31);
    expect(state?.["modelsReady"]).toBe(true);
    expect(state?.["coldLoadMs"]).toBe(0);

    // Simulate browser progressive startup by providing a rendering canvas on NullEngine
    const doc = fx.doc;
    const fakeCanvas = doc.createElement("canvas");
    const engine = new NullEngine();
    const getCanvasSpy = vi
      .spyOn(engine, "getRenderingCanvas")
      .mockReturnValue(fakeCanvas as unknown as HTMLCanvasElement);
    const scene = new Scene(engine);
    const debug = new DebugRegistry();
    const input = createControllableInput();
    const returnToLauncher = vi.fn();
    const container = doc.createElement("div");
    container.appendChild(fakeCanvas);

    const controller = new HellbreakerSceneController({
      scene,
      canvas: fakeCanvas as unknown as HTMLCanvasElement,
      container: container as unknown as HTMLElement,
      context: {
        input: input.reader,
        returnToLauncher,
        debug,
        pollInput: vi.fn(),
      },
      fittedWidth: 1280,
      fittedHeight: 720,
      storage: createMemoryStorage(),
    });

    // Starts in opaque loading overlay with hidden 3D layer mask & disabled shadows
    expect(debug.getState()?.["loading"]).toBe(true);
    expect(controller.camera.layerMask).toBe(0);
    expect(scene.shadowsEnabled).toBe(false);
    const loadingEl = container.findOne((el) => el.dataset["overlay"] === "loading");
    expect(loadingEl?.classList.contains("hb-hidden")).toBe(false);

    // Pressing Cancel / Esc during loading exits cleanly back to Launcher
    input.setJustPressed({ cancel: true });
    controller.update(1 / 60);
    expect(returnToLauncher).toHaveBeenCalledTimes(1);

    controller.dispose();
    expect(controller.camera.layerMask).toBe(0x0fffffff);
    expect(scene.shadowsEnabled).toBe(true);
    getCanvasSpy.mockRestore();
    scene.dispose();
    engine.dispose();
    await Promise.resolve();
  });

  it("counts only successful models in the loading progress", async () => {
    const fx = createControllerFixture();
    const engine = new NullEngine();
    const canvas = fx.doc.createElement("canvas");
    vi.spyOn(engine, "getRenderingCanvas").mockReturnValue(canvas as unknown as HTMLCanvasElement);
    const scene = new Scene(engine);
    const container = fx.doc.createElement("div");
    const input = createControllableInput();
    const controller = new HellbreakerSceneController({
      scene,
      canvas: canvas as unknown as HTMLCanvasElement,
      container: container as unknown as HTMLElement,
      context: { input: input.reader, returnToLauncher: vi.fn(), pollInput: vi.fn() },
      fittedWidth: 1280,
      fittedHeight: 720,
      storage: createMemoryStorage(),
    });
    activeCleanups.push(() => {
      controller.dispose();
      scene.dispose();
      engine.dispose();
      fx.cleanup();
    });

    // Startup waits one frame before it asks for models, which leaves time to stand in for them
    const loadSpy = vi
      .spyOn(controller.worldRenderer, "loadModelsProgressive")
      .mockReturnValue(new Promise<number>(() => {}));
    await vi.waitFor(() => {
      expect(loadSpy).toHaveBeenCalledTimes(1);
    });
    const onModelLoaded = loadSpy.mock.calls[0]?.[0]?.onModelLoaded;
    const detail = container.getOne((el) => el.dataset["loadingField"] === "detail");

    onModelLoaded?.(1, 15, "slayer-diorama", true);
    expect(detail.ownText).toBe("Loading core siege models (1/15)...");
    onModelLoaded?.(2, 15, "prop-brazier", false);
    expect(detail.ownText).toBe("Loading core siege models (1/15)...");
    onModelLoaded?.(3, 15, "prop-gothic-arch", true);
    expect(detail.ownText).toBe("Loading core siege models (2/15)...");
  });
});
