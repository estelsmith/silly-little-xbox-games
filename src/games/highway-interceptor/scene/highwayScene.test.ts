import { Rectangle, Scene, type Engine } from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DebugRegistry } from "../../../shared/debug.ts";
import {
  createEmptyActionMap,
  type ActionMap,
  type InputAction,
  type InputReader,
} from "../../../shared/input.ts";
import { installCanvasMock } from "../../../../tests/helpers/canvasMock.ts";
import { PoolableComponent, isLiveActor } from "../../../shared/poolable.ts";
import { ProjectileComponent } from "../components/projectileComponent.ts";
import { MAX_SPEED_MPH, MIN_SPEED_MPH } from "../config.ts";
import { createHighwayInterceptorScene } from "../index.ts";
import { HighwayMatchState } from "../state/matchState.ts";
import { HighwayInterceptorScene } from "./highwayScene.ts";
import { HighwayHud } from "./hud.ts";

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
    stats: { currFrame: { actors: { killed: 0 } } },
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

  it("lazily attaches pause guide cards on first pause, detaches graphics on deactivate, resets pointers, and freezes newly spawned debug projectiles", () => {
    const h = createTestHarness();
    h.scene.onInitialize(h.fakeEngine);
    h.scene.onActivate();

    // 1. Pause guide card actors are pre-created empty (no @2x canvas attached before first Pause)
    const controlsCard = h.scene.actors.find((a) => a.name === "pause-controls-card");
    const tipsCard = h.scene.actors.find((a) => a.name === "pause-tips-card");
    expect(controlsCard).toBeDefined();
    expect(tipsCard).toBeDefined();
    expect(controlsCard?.graphics.current).toBeUndefined();
    expect(tipsCard?.graphics.current).toBeUndefined();

    // First Pause lazily attaches both @2x canvases once
    h.setJustPressed({ pause: true });
    h.scene.onPreUpdate();
    expect(h.scene.actors.filter((a) => a.name === "pause-controls-card")).toHaveLength(1);
    expect(h.scene.actors.filter((a) => a.name === "pause-tips-card")).toHaveLength(1);
    const controlsCanvasBefore = controlsCard?.graphics.current;
    const tipsCanvasBefore = tipsCard?.graphics.current;
    expect(controlsCanvasBefore).toBeDefined();
    expect(tipsCanvasBefore).toBeDefined();

    // Unpausing releases the @2x pause guide cards to reclaim RAM; pausing again rebuilds without duplicating actors
    h.setJustPressed({ pause: true });
    h.scene.onPreUpdate();
    expect(controlsCard?.graphics.current).toBeUndefined();
    expect(tipsCard?.graphics.current).toBeUndefined();
    h.setJustPressed({ pause: true });
    h.scene.onPreUpdate();
    expect(h.scene.actors.filter((a) => a.name === "pause-controls-card")).toHaveLength(1);
    expect(h.scene.actors.filter((a) => a.name === "pause-tips-card")).toHaveLength(1);
    expect(controlsCard?.graphics.current).toBeDefined();
    expect(tipsCard?.graphics.current).toBeDefined();
    expect(controlsCard?.graphics.current).not.toBe(controlsCanvasBefore);

    // Game Over while paused also releases the @2x pause guide cards
    h.debug.invoke("triggerGameOver");
    expect(controlsCard?.graphics.current).toBeUndefined();
    expect(tipsCard?.graphics.current).toBeUndefined();
    h.debug.invoke("resetMatch");
    h.setJustPressed({ pause: true });
    h.scene.onPreUpdate();
    expect(controlsCard?.graphics.current).toBeDefined();
    h.debug.invoke("resetMatch");
    expect(controlsCard?.graphics.current).toBeUndefined();
    expect(tipsCard?.graphics.current).toBeUndefined();

    // Pause again before deactivate check
    h.setJustPressed({ pause: true });
    h.scene.onPreUpdate();
    expect(controlsCard?.graphics.current).toBeDefined();
    expect(tipsCard?.graphics.current).toBeDefined();

    // 2. onDeactivate clears the scene, detaches player/pooled/pause-card graphics and disposes buttons
    const player = h.scene.actors.find((a) => a.name === "highway-player");
    expect(player?.graphics.current).toBeDefined();
    const playerGraphicBefore = player?.graphics.current;

    const launcherBtn = h.scene.actors.find(
      (actor) =>
        actor.pos.y === 582 &&
        actor.children.some((child) => "text" in child && child.text === "Launcher"),
    );
    expect(launcherBtn).toBeDefined();
    launcherBtn?.emit("pointerdown", {} as never);
    h.scene.onDeactivate();

    expect(h.scene.actors).toHaveLength(0);
    expect(player?.graphics.current).toBeUndefined();
    expect(controlsCard?.graphics.current).toBeUndefined();
    expect(tipsCard?.graphics.current).toBeUndefined();
    launcherBtn?.emit("pointerup", {} as never);
    expect(h.returnToLauncher).not.toHaveBeenCalled();

    // Re-activating rebuilds fresh player/HUD actors; re-pausing rebuilds pause canvases without duplicating actors
    h.scene.onActivate();
    const playerAfter = h.scene.actors.find((a) => a.name === "highway-player");
    expect(playerAfter).toBeDefined();
    expect(playerAfter).not.toBe(player);
    expect(playerAfter?.graphics.current).toBeDefined();
    expect(playerAfter?.graphics.current).not.toBe(playerGraphicBefore);

    h.setJustPressed({ pause: true });
    h.scene.onPreUpdate();
    const controlsCardsAfter = h.scene.actors.filter((a) => a.name === "pause-controls-card");
    const tipsCardsAfter = h.scene.actors.filter((a) => a.name === "pause-tips-card");
    expect(controlsCardsAfter).toHaveLength(1);
    expect(tipsCardsAfter).toHaveLength(1);
    expect(controlsCardsAfter[0]?.graphics.current).toBeDefined();
    expect(controlsCardsAfter[0]?.graphics.current).not.toBe(controlsCanvasBefore);
    expect(tipsCardsAfter[0]?.graphics.current).toBeDefined();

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

  it("scales HUD fill bars without mutating Rectangle.width and caches HP/speed color tiers", () => {
    const hudScene = new Scene();
    const state = new HighwayMatchState();
    state.reset();
    const hud = new HighwayHud(hudScene, {
      onResume: vi.fn(),
      onRestart: vi.fn(),
      onReturnToLauncher: vi.fn(),
    });

    // Locate the three fill actors (anchor (0, 0.5) with Rectangle graphics)
    const leftAlignedFillActors = hudScene.actors.filter(
      (a) => a.anchor.x === 0 && a.anchor.y === 0.5 && a.graphics.current instanceof Rectangle,
    );
    expect(leftAlignedFillActors).toHaveLength(3);

    const hpFillActor = leftAlignedFillActors.find((a) => a.pos.x < 100);
    const speedFillActor = leftAlignedFillActors.find((a) => a.pos.x > 900);
    const comboFillActor = leftAlignedFillActors.find((a) => a.pos.x < 0);
    expect(hpFillActor).toBeDefined();
    expect(speedFillActor).toBeDefined();
    expect(comboFillActor).toBeDefined();

    const hpRect = hpFillActor?.graphics.current as Rectangle;
    const speedRect = speedFillActor?.graphics.current as Rectangle;
    const comboRect = comboFillActor?.graphics.current as Rectangle;

    // Initial full sync
    state.combo = 3;
    state.comboTimerSec = 2.5;
    hud.sync(state);

    expect(hpRect.width).toBe(216);
    expect(speedRect.width).toBe(216);
    expect(comboRect.width).toBe(146);

    const hpFlagDirty = vi.spyOn(hpRect, "flagDirty");
    const speedFlagDirty = vi.spyOn(speedRect, "flagDirty");
    const comboFlagDirty = vi.spyOn(comboRect, "flagDirty");

    // Changing HP, speed, and combo timer within the same color tier scales actors without dirtying Rectangles
    state.playerHp = 75; // still > 55% (tier 2)
    state.speedMph = 120; // still < 130 MPH (tier 0)
    state.comboTimerSec = 1.25;
    hud.sync(state);

    expect(hpRect.width).toBe(216);
    expect(speedRect.width).toBe(216);
    expect(comboRect.width).toBe(146);
    expect(hpFillActor?.scale.x).toBeCloseTo(0.75, 5);
    expect(speedFillActor?.scale.x).toBeCloseTo(
      (120 - MIN_SPEED_MPH) / (MAX_SPEED_MPH - MIN_SPEED_MPH),
      5,
    );
    expect(comboFillActor?.scale.x).toBeLessThan(0.5);
    expect(hpFlagDirty).not.toHaveBeenCalled();
    expect(speedFlagDirty).not.toHaveBeenCalled();
    expect(comboFlagDirty).not.toHaveBeenCalled();

    // Crossing HP and speed color tiers updates Rectangle color once per tier change
    state.playerHp = 40; // tier 1 (mid)
    state.speedMph = 145; // tier 1 (fast)
    hud.sync(state);
    expect(hpFlagDirty).toHaveBeenCalledTimes(1);
    expect(speedFlagDirty).toHaveBeenCalledTimes(1);

    // Another update in the same tier does not dirty again
    state.playerHp = 35;
    state.speedMph = 155;
    hud.sync(state);
    expect(hpFlagDirty).toHaveBeenCalledTimes(1);
    expect(speedFlagDirty).toHaveBeenCalledTimes(1);

    // Crossing into critical/redline tiers updates once more
    state.playerHp = 15; // tier 0 (low)
    state.speedMph = 180; // tier 2 (redline)
    hud.sync(state);
    expect(hpFlagDirty).toHaveBeenCalledTimes(2);
    expect(speedFlagDirty).toHaveBeenCalledTimes(2);
  });

  it("preserves debug-panel pause across Reset Run and clears it on deactivate", () => {
    const h = createTestHarness();
    h.scene.onInitialize(h.fakeEngine);
    h.scene.onActivate();

    const handle = h.debug.getActive();
    expect(handle).not.toBeNull();

    // Open debug panel -> pauses sim & shows cursor
    handle?.onPanelOpenChange?.(true);
    expect(h.debug.getState()?.isDebugPanelPaused).toBe(true);
    expect(h.canvasStyle.cursor).toBe("default");

    // Mutate state, then trigger Debug Panel "Reset Run" while panel stays open
    h.debug.invoke("hp", 25);
    expect(h.debug.getState()?.hp).toBe(25);
    h.debug.invoke("resetMatch");

    // Run resets cleanly while staying debug-panel paused and keeping cursor visible
    expect(h.debug.getState()?.hp).toBe(100);
    expect(h.debug.getState()?.isDebugPanelPaused).toBe(true);
    expect(h.canvasStyle.cursor).toBe("default");

    // Even after firing debug guns & running onPreUpdate, motion remains frozen while debug panel is open
    handle?.actions?.fireGuns?.();
    h.scene.onPreUpdate();
    const bullets = h.scene.actors.filter(
      (a) =>
        isLiveActor(a) && a.has(ProjectileComponent) && a.get(ProjectileComponent).kind === "mg",
    );
    expect(bullets).toHaveLength(2);
    for (const bullet of bullets) {
      expect(bullet.vel.y).toBe(0);
    }

    // Deactivating while debug panel is open clears isDebugPanelPaused so next activation runs normally
    h.scene.onDeactivate();
    h.scene.onActivate();
    expect(h.debug.getState()?.isDebugPanelPaused).toBe(false);
    expect(h.canvasStyle.cursor).toBe("none");
    h.scene.onDeactivate();
  });

  it("guards stepSimulationFrame while paused/gameOver, replaces duplicate debug vans, and throttles HUD speedometer text", () => {
    const h = createTestHarness();
    h.scene.onInitialize(h.fakeEngine);
    h.scene.onActivate();
    const handle = h.debug.getActive();
    expect(handle).not.toBeNull();

    // 1. spawnVan replaces existing live van instead of stacking duplicates
    handle?.actions?.spawnVan?.("smoke_screen");
    handle?.actions?.spawnVan?.("oil_slick");
    const liveVans = h.scene.actors.filter(
      (a) => isLiveActor(a) && a.name === "highway-weapons-van",
    );
    expect(liveVans).toHaveLength(1);

    // 2. stepFrame returns early when paused or gameOver
    handle?.actions?.fireGuns?.();
    const bullet = h.scene.actors.find(
      (a) =>
        isLiveActor(a) && a.has(ProjectileComponent) && a.get(ProjectileComponent).kind === "mg",
    );
    expect(bullet).toBeDefined();
    const bulletYBeforePause = bullet?.pos.y ?? 0;
    h.setJustPressed({ pause: true });
    h.scene.onPreUpdate();
    h.clearInput();
    expect(h.debug.getState()?.isPaused).toBe(true);
    h.debug.invoke("stepFrame", 16);
    expect(bullet?.pos.y).toBe(bulletYBeforePause);

    h.setJustPressed({ pause: true });
    h.scene.onPreUpdate();
    h.clearInput();
    expect(h.debug.getState()?.isPaused).toBe(false);
    h.debug.invoke("triggerGameOver");
    h.debug.invoke("stepFrame", 16);
    expect(bullet?.pos.y).toBe(bulletYBeforePause);
    h.scene.onDeactivate();

    // 3. HighwayHud throttles 1-MPH text churn within 60ms while keeping fill bar live
    const hudScene = new Scene();
    const state = new HighwayMatchState();
    state.reset();
    const hud = new HighwayHud(hudScene, {
      onResume: vi.fn(),
      onRestart: vi.fn(),
      onReturnToLauncher: vi.fn(),
    });
    const speedLabel = hudScene.actors.find((a) => "text" in a && a.text === "102 MPH") as
      { text: string } | undefined;
    expect(speedLabel).toBeDefined();

    state.speedMph = 102;
    state.elapsedSec = 0;
    hud.sync(state);
    expect(speedLabel?.text).toBe("102 MPH");

    // 1 MPH delta within 20ms skips text re-rasterization
    state.speedMph = 103;
    state.elapsedSec = 0.02;
    hud.sync(state);
    expect(speedLabel?.text).toBe("102 MPH");

    // Staying steady at 103 MPH past 60ms flushes the pending 1 MPH change (never sticks 1 MPH off!)
    state.elapsedSec = 0.07;
    hud.sync(state);
    expect(speedLabel?.text).toBe("103 MPH");

    // Another 1 MPH delta within 20ms flushes immediately when paused
    state.speedMph = 104;
    state.elapsedSec = 0.085;
    hud.sync(state);
    expect(speedLabel?.text).toBe("103 MPH");
    state.isPaused = true;
    hud.sync(state);
    expect(speedLabel?.text).toBe("104 MPH");
    state.isPaused = false;

    // >= 2 MPH jump updates immediately even within 16ms
    state.speedMph = 107;
    state.elapsedSec = 0.096;
    hud.sync(state);
    expect(speedLabel?.text).toBe("107 MPH");

    // Left and right HUD side panels share one Rectangle graphic instance
    const sidePanels = hudScene.actors.filter(
      (a) =>
        a.z === 50 &&
        a.pos.y === 92 &&
        a.graphics.current instanceof Rectangle &&
        a.graphics.current.width === 256,
    );
    expect(sidePanels).toHaveLength(2);
    expect(sidePanels[0]?.graphics.current).toBe(sidePanels[1]?.graphics.current);
    hud.dispose();
  });

  it("optimizes player & pooled actors with staticMotion/forceOnScreen and clears ECS scratch arrays on reset and deactivate", () => {
    const h = createTestHarness();
    h.scene.onInitialize(h.fakeEngine);
    h.scene.onActivate();

    const player = h.scene.actors.find((a) => a.name === "highway-player");
    expect(player).toBeDefined();
    expect(player?.hasTag("ex.is_sleeping")).toBe(true);
    expect(player?.graphics.forceOnScreen).toBe(true);

    // Spawn traffic & fire guns, step a frame to populate ECS scratch arrays
    const handle = h.debug.getActive();
    handle?.actions?.spawnEnemy?.("switcher", 407.5, 300);
    handle?.actions?.spawnCivilian?.("sedan_blue", 717.5, 340);
    handle?.actions?.fireGuns?.();
    h.debug.invoke("stepFrame", 16);

    const liveProj = h.scene.actors.find((a) => isLiveActor(a) && a.has(ProjectileComponent));
    expect(liveProj).toBeDefined();
    expect(liveProj?.hasTag("ex.is_sleeping")).toBe(false);
    expect(liveProj?.graphics.forceOnScreen).toBe(true);

    const parkedProj = h.scene.actors.find(
      (a) =>
        a.has(ProjectileComponent) && a.has(PoolableComponent) && a.get(PoolableComponent).inPool,
    );
    expect(parkedProj).toBeDefined();
    expect(parkedProj?.hasTag("ex.is_sleeping")).toBe(true);
    expect(parkedProj?.graphics.forceOnScreen).toBe(true);

    const internalScene = h.scene as unknown as {
      aiSystem: { vehicles: unknown[] } | null;
      collisionSystem: { enemies: unknown[]; civilians: unknown[] } | null;
    };
    expect(internalScene.aiSystem?.vehicles.length).toBeGreaterThan(0);
    expect(internalScene.collisionSystem?.enemies.length).toBeGreaterThan(0);
    expect(internalScene.collisionSystem?.civilians.length).toBeGreaterThan(0);

    // resetMatch clears scratch arrays and re-sleeps released projectiles
    h.debug.invoke("resetMatch");
    expect(internalScene.aiSystem?.vehicles).toHaveLength(0);
    expect(internalScene.collisionSystem?.enemies).toHaveLength(0);
    expect(internalScene.collisionSystem?.civilians).toHaveLength(0);
    expect(liveProj?.hasTag("ex.is_sleeping")).toBe(true);

    // Repopulate and verify onDeactivate also clears scratch arrays
    handle?.actions?.spawnEnemy?.("enforcer", 562.5, 300);
    handle?.actions?.spawnCivilian?.("hatch_yellow", 872.5, 340);
    h.debug.invoke("stepFrame", 16);
    expect(internalScene.aiSystem?.vehicles.length).toBeGreaterThan(0);
    h.scene.onDeactivate();
    expect(internalScene.aiSystem?.vehicles).toHaveLength(0);
    expect(internalScene.collisionSystem?.enemies).toHaveLength(0);
    expect(internalScene.collisionSystem?.civilians).toHaveLength(0);
  });
});
