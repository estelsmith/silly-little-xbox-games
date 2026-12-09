import type { Engine } from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DebugRegistry } from "../../../shared/debug.ts";
import {
  createEmptyActionMap,
  type ActionMap,
  type InputAction,
  type InputReader,
} from "../../../shared/input.ts";
import { installCanvasMock } from "../../../../tests/helpers/canvasMock.ts";
import { isLiveActor } from "../../../shared/poolable.ts";
import { ProjectileComponent } from "../components/projectileComponent.ts";
import { createHighwayInterceptorScene } from "../index.ts";
import { HighwayInterceptorScene } from "./highwayScene.ts";

function createTestHarness() {
  let held: ActionMap = createEmptyActionMap();
  let justPressed: ActionMap = createEmptyActionMap();

  const input: InputReader = {
    getSnapshot: () => ({
      held,
      justPressed,
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected: false,
    }),
    isHeld: (action: InputAction) => held[action],
    justPressed: (action: InputAction) => justPressed[action],
    rumble: vi.fn(),
  };

  const debug = new DebugRegistry();
  const returnToLauncher = vi.fn();
  const uiSounds = {
    playMove: vi.fn(),
    playConfirm: vi.fn(),
    playBack: vi.fn(),
  };

  const created = createHighwayInterceptorScene({
    input,
    returnToLauncher,
    debug,
    getAudioContext: () => null,
    uiSounds,
  });
  if (!(created instanceof HighwayInterceptorScene)) {
    throw new Error("Expected HighwayInterceptorScene instance");
  }
  const scene = created;

  const canvasStyle = { cursor: "default" };
  const fakeEngine = {
    drawWidth: 1280,
    drawHeight: 720,
    canvas: { style: canvasStyle },
  } as unknown as Engine;

  Object.defineProperty(scene, "engine", {
    configurable: true,
    value: fakeEngine,
  });

  return {
    scene,
    debug,
    returnToLauncher,
    uiSounds,
    fakeEngine,
    canvasStyle,
    setJustPressed(partial: Partial<ActionMap>): void {
      justPressed = { ...createEmptyActionMap(), ...partial };
    },
    setHeld(partial: Partial<ActionMap>): void {
      held = { ...createEmptyActionMap(), ...partial };
    },
    clearInput(): void {
      held = createEmptyActionMap();
      justPressed = createEmptyActionMap();
    },
  };
}

describe("HighwayInterceptorScene lifecycle, overlays & debug bridge", () => {
  let restoreCanvas: () => void;

  beforeAll(() => {
    restoreCanvas = installCanvasMock();
  });

  afterAll(() => {
    restoreCanvas();
  });

  it("initializes, hides cursor during live driving, handles pause/game-over navigation & cleans up on deactivate", () => {
    const h = createTestHarness();

    h.scene.onInitialize(h.fakeEngine);
    h.scene.onActivate();

    expect(h.debug.getActive()?.gameId).toBe("highway-interceptor");
    expect(h.canvasStyle.cursor).toBe("none");
    expect(h.debug.getState()?.hp).toBe(100);
    // Gameplay HUD omits any bottom controls instruction strip (controls live on the Pause screen)
    const bottomHudActor = h.scene.actors.find((actor) => actor.z === 50 && actor.pos.y > 650);
    expect(bottomHudActor).toBeUndefined();

    // Press Escape (sets both pause & cancel on the same frame) -> pauses cleanly without immediately unpausing
    h.setJustPressed({ pause: true, cancel: true });
    h.scene.onPreUpdate();
    expect(h.debug.getState()?.isPaused).toBe(true);
    expect(h.canvasStyle.cursor).toBe("default");

    // Navigate Right to focus Return to Launcher, then Left back to Resume, then Confirm to resume
    h.setJustPressed({ right: true });
    h.scene.onPreUpdate();
    expect(h.uiSounds.playMove).toHaveBeenCalledTimes(1);

    h.setJustPressed({ left: true });
    h.scene.onPreUpdate();
    h.setJustPressed({ confirm: true });
    h.scene.onPreUpdate();
    expect(h.debug.getState()?.isPaused).toBe(false);
    expect(h.canvasStyle.cursor).toBe("none");

    // Open Pause again and press Cancel -> resumes
    h.setJustPressed({ pause: true });
    h.scene.onPreUpdate();
    h.setJustPressed({ cancel: true });
    h.scene.onPreUpdate();
    expect(h.debug.getState()?.isPaused).toBe(false);

    // Open Pause, move right to Launcher, press Confirm -> returns to launcher
    h.setJustPressed({ pause: true });
    h.scene.onPreUpdate();
    h.setJustPressed({ right: true });
    h.scene.onPreUpdate();
    h.setJustPressed({ confirm: true });
    h.scene.onPreUpdate();
    expect(h.returnToLauncher).toHaveBeenCalledTimes(1);

    // Trigger Game Over -> shows cursor; Confirm on Play Again resets run
    h.clearInput();
    h.debug.invoke("triggerGameOver");
    expect(h.debug.getState()?.isGameOver).toBe(true);
    expect(h.canvasStyle.cursor).toBe("default");

    h.setJustPressed({ confirm: true });
    h.scene.onPreUpdate();
    expect(h.debug.getState()?.isGameOver).toBe(false);
    expect(h.debug.getState()?.hp).toBe(100);

    // Trigger Game Over -> Right + Confirm returns to launcher
    h.debug.invoke("triggerGameOver");
    h.setJustPressed({ right: true });
    h.scene.onPreUpdate();
    h.setJustPressed({ confirm: true });
    h.scene.onPreUpdate();
    expect(h.returnToLauncher).toHaveBeenCalledTimes(2);

    // Deactivate cleans up debug handle, resets God Mode & restores cursor
    h.debug.invoke("godMode", true);
    expect(h.debug.getState()?.isGodMode).toBe(true);
    h.scene.onDeactivate();
    expect(h.debug.getActive()).toBeNull();
    expect(h.canvasStyle.cursor).toBe("default");
    h.scene.onActivate();
    expect(h.debug.getState()?.isGodMode).toBe(false);
    h.scene.onDeactivate();
  });

  it("plays UI move, confirm, and back sounds consistently across pause and game-over pointer/keyboard interactions", () => {
    const h = createTestHarness();
    h.scene.onInitialize(h.fakeEngine);
    h.scene.onActivate();

    const findButtonByLabel = (text: string, expectedY?: number) =>
      h.scene.actors.find(
        (actor) =>
          actor.children.some((child) => "text" in child && child.text === text) &&
          (expectedY === undefined || actor.pos.y === expectedY),
      );

    const resumeBtn = findButtonByLabel("Resume", 582);
    const launcherBtn = findButtonByLabel("Launcher", 582);
    const retryBtn = findButtonByLabel("Retry", 520);
    const gameOverLauncherBtn = findButtonByLabel("Launcher", 520);
    expect(resumeBtn).toBeDefined();
    expect(launcherBtn).toBeDefined();
    expect(retryBtn).toBeDefined();
    expect(gameOverLauncherBtn).toBeDefined();

    // Open Pause (focus starts on Resume = 0)
    h.setJustPressed({ pause: true });
    h.scene.onPreUpdate();
    expect(h.debug.getState()?.isPaused).toBe(true);

    // Hovering already-focused Resume does not play a duplicate move sound
    resumeBtn?.emit("pointerenter", {} as never);
    expect(h.uiSounds.playMove).not.toHaveBeenCalled();

    // Hovering Launcher switches focus and plays move sound once
    launcherBtn?.emit("pointerenter", {} as never);
    expect(h.uiSounds.playMove).toHaveBeenCalledTimes(1);
    launcherBtn?.emit("pointerenter", {} as never);
    expect(h.uiSounds.playMove).toHaveBeenCalledTimes(1);

    // Hovering back to Resume plays move sound again
    resumeBtn?.emit("pointerenter", {} as never);
    expect(h.uiSounds.playMove).toHaveBeenCalledTimes(2);

    // Clicking Resume plays confirm sound and unpauses
    resumeBtn?.emit("pointerdown", {} as never);
    resumeBtn?.emit("pointerup", {} as never);
    expect(h.uiSounds.playConfirm).toHaveBeenCalledTimes(1);
    expect(h.debug.getState()?.isPaused).toBe(false);

    // Pause and press Pause again -> plays back sound and unpauses
    h.setJustPressed({ pause: true });
    h.scene.onPreUpdate();
    expect(h.uiSounds.playBack).not.toHaveBeenCalled();
    h.setJustPressed({ pause: true });
    h.scene.onPreUpdate();
    expect(h.uiSounds.playBack).toHaveBeenCalledTimes(1);
    expect(h.debug.getState()?.isPaused).toBe(false);

    // Clicking Launcher delegates directly to returnToLauncher without double-playing playBack
    h.setJustPressed({ pause: true });
    h.scene.onPreUpdate();
    launcherBtn?.emit("pointerdown", {} as never);
    launcherBtn?.emit("pointerup", {} as never);
    expect(h.returnToLauncher).toHaveBeenCalledTimes(1);
    expect(h.uiSounds.playBack).toHaveBeenCalledTimes(1);

    // Game Over hover switching & Retry click sounds
    h.clearInput();
    h.debug.invoke("triggerGameOver");
    retryBtn?.emit("pointerenter", {} as never);
    expect(h.uiSounds.playMove).toHaveBeenCalledTimes(2);
    gameOverLauncherBtn?.emit("pointerenter", {} as never);
    expect(h.uiSounds.playMove).toHaveBeenCalledTimes(3);
    retryBtn?.emit("pointerenter", {} as never);
    expect(h.uiSounds.playMove).toHaveBeenCalledTimes(4);

    retryBtn?.emit("pointerdown", {} as never);
    retryBtn?.emit("pointerup", {} as never);
    expect(h.uiSounds.playConfirm).toHaveBeenCalledTimes(2);
    expect(h.debug.getState()?.isGameOver).toBe(false);
  });

  it("supports all debug panel controls, programmatic actions, and debug-panel auto-pause", () => {
    const h = createTestHarness();
    h.scene.onInitialize(h.fakeEngine);
    h.scene.onActivate();

    const handle = h.debug.getActive();
    expect(handle).not.toBeNull();

    // Panel open auto-pauses and shows cursor; closing resumes
    handle?.onPanelOpenChange?.(true);
    expect(h.debug.getState()?.isDebugPanelPaused).toBe(true);
    expect(h.canvasStyle.cursor).toBe("default");
    h.scene.onPreUpdate();
    handle?.onPanelOpenChange?.(false);
    expect(h.debug.getState()?.isDebugPanelPaused).toBe(false);
    expect(h.canvasStyle.cursor).toBe("none");

    // Exercise debug controls
    h.debug.invoke("freezeSim", true);
    expect(h.debug.getState()?.isSimFrozen).toBe(true);
    h.debug.invoke("godMode", true);
    expect(h.debug.getState()?.isGodMode).toBe(true);
    h.debug.invoke("hp", 35);
    expect(h.debug.getState()?.hp).toBe(35);
    h.debug.invoke("speedMph", 180);
    expect(h.debug.getState()?.speedMph).toBe(180);
    h.debug.invoke("sector", 3);
    expect(h.debug.getState()?.sector).toBe(3);

    h.debug.invoke("equipSmoke");
    expect(h.debug.getState()?.activeGadget).toBe("smoke_screen");
    h.debug.invoke("equipOil");
    expect(h.debug.getState()?.activeGadget).toBe("oil_slick");
    h.debug.invoke("equipRockets");
    expect(h.debug.getState()?.activeGadget).toBe("roof_rockets");

    h.debug.invoke("clearTraffic");
    h.debug.invoke("spawnSwitcher");
    h.debug.invoke("spawnEnforcer");
    h.debug.invoke("spawnSlasher");
    h.debug.invoke("spawnRoadLord");
    h.debug.invoke("spawnCivilian");
    h.debug.invoke("spawnWeaponsVan");
    expect(h.debug.getState()?.enemyCount).toBe(4);
    expect(h.debug.getState()?.civilianCount).toBe(1);
    expect(h.debug.getState()?.vanActive).toBe(true);

    // Programmatic actions
    handle?.actions?.setPlayerPos?.(562, 530);
    expect(h.debug.getState()?.playerX).toBe(562);
    handle?.actions?.setSpeed?.(150);
    handle?.actions?.setRoadScroll?.(240);
    handle?.actions?.setGadget?.("oil_slick");
    handle?.actions?.setCombo?.(6);
    handle?.actions?.setStatusBanner?.("WEAPONS VAN APPROACHING", "#4ade80");
    handle?.actions?.spawnEnemy?.("switcher", 408, 280);
    handle?.actions?.spawnCivilian?.("coupe_mint", 718, 300);
    handle?.actions?.spawnVan?.("roof_rockets", 872, 240);
    handle?.actions?.spawnHazard?.("world_oil", 562, 360);
    handle?.actions?.fireGuns?.();
    handle?.actions?.deployGadget?.();
    h.debug.invoke("stepFrame");

    expect(h.debug.getState()?.combo).toBe(6);
    expect(h.debug.getState()?.comboMultiplier).toBe(3);

    h.debug.invoke("togglePause");
    expect(h.debug.getState()?.isPaused).toBe(true);
    h.debug.invoke("resetMatch");
    expect(h.debug.getState()?.isPaused).toBe(false);
    expect(h.debug.getState()?.hp).toBe(100);
  });

  it("lazily builds pause guide cards on first pause, resets pointers on deactivate, and freezes newly spawned debug projectiles", () => {
    const h = createTestHarness();
    h.scene.onInitialize(h.fakeEngine);
    h.scene.onActivate();

    // 1. Pause guide cards are NOT created eagerly before the first Pause
    expect(h.scene.actors.find((a) => a.name === "pause-controls-card")).toBeUndefined();
    expect(h.scene.actors.find((a) => a.name === "pause-tips-card")).toBeUndefined();

    // First Pause creates both cards once
    h.setJustPressed({ pause: true });
    h.scene.onPreUpdate();
    expect(h.scene.actors.filter((a) => a.name === "pause-controls-card")).toHaveLength(1);
    expect(h.scene.actors.filter((a) => a.name === "pause-tips-card")).toHaveLength(1);

    // Unpause and Pause again does not duplicate the guide cards
    h.setJustPressed({ pause: true });
    h.scene.onPreUpdate();
    h.setJustPressed({ pause: true });
    h.scene.onPreUpdate();
    expect(h.scene.actors.filter((a) => a.name === "pause-controls-card")).toHaveLength(1);
    expect(h.scene.actors.filter((a) => a.name === "pause-tips-card")).toHaveLength(1);

    // 2. onDeactivate resets pressed button pointers so stale pointerdown cannot fire on re-entry
    const launcherBtn = h.scene.actors.find(
      (actor) =>
        actor.pos.y === 582 &&
        actor.children.some((child) => "text" in child && child.text === "Launcher"),
    );
    expect(launcherBtn).toBeDefined();
    launcherBtn?.emit("pointerdown", {} as never);
    h.scene.onDeactivate();
    h.scene.onActivate();
    h.setJustPressed({ pause: true });
    h.scene.onPreUpdate();
    launcherBtn?.emit("pointerup", {} as never);
    expect(h.returnToLauncher).not.toHaveBeenCalled();

    // Unpause for frozen-sim debug projectile test
    h.setJustPressed({ pause: true });
    h.scene.onPreUpdate();

    // 3. Freezing sim then firing debug guns / rockets freezes the newly spawned projectiles immediately
    h.debug.invoke("freezeSim", true);
    const handle = h.debug.getActive();
    handle?.actions?.fireGuns?.();
    const frozenBullets = h.scene.actors.filter(
      (a) =>
        isLiveActor(a) && a.has(ProjectileComponent) && a.get(ProjectileComponent).kind === "mg",
    );
    expect(frozenBullets).toHaveLength(2);
    for (const bullet of frozenBullets) {
      expect(bullet.vel.y).toBe(0);
    }

    handle?.actions?.setGadget?.("roof_rockets");
    handle?.actions?.deployGadget?.();
    const frozenRockets = h.scene.actors.filter(
      (a) =>
        isLiveActor(a) &&
        a.has(ProjectileComponent) &&
        a.get(ProjectileComponent).kind === "rocket",
    );
    expect(frozenRockets).toHaveLength(2);
    for (const rocket of frozenRockets) {
      expect(rocket.vel.y).toBe(0);
    }

    // Unfreezing restores projectile velocities
    h.debug.invoke("freezeSim", false);
    for (const bullet of frozenBullets) {
      expect(bullet.vel.y).toBeLessThan(0);
    }
    for (const rocket of frozenRockets) {
      expect(rocket.vel.y).toBeLessThan(0);
    }

    h.scene.onDeactivate();
  });
});
