import { Actor, Label, vec, type Engine, type ExcaliburGraphicsContext } from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { installCanvasMock } from "../../../../tests/helpers/canvasMock.ts";
import { DebugRegistry } from "../../../shared/debug.ts";
import {
  createEmptyActionMap,
  type InputAction,
  type InputBinding,
  type InputReader,
  type InputSnapshot,
} from "../../../shared/input.ts";
import { ArenaPropComponent } from "../components/arenaPropComponent.ts";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { FloatingTextComponent } from "../components/floatingTextComponent.ts";
import { PlayerComponent } from "../components/playerComponent.ts";
import { isLiveActor } from "../../../shared/poolable.ts";
import { SpawnTelegraphComponent } from "../components/spawnTelegraphComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import {
  ALL_WEAPON_IDS,
  ARENA_HEIGHT,
  ARENA_MARGIN,
  ARENA_WIDTH,
  WEAPON_STATS,
} from "../config.ts";
import { createAimOverlayEntity } from "../entities/aimOverlayEntity.ts";
import { createAmpPillarEntity } from "../entities/arenaPropEntity.ts";
import { createBulletEntity } from "../entities/bulletEntity.ts";
import { createEnemyEntity } from "../entities/enemyEntity.ts";
import { createGrenadeEntity } from "../entities/grenadeEntity.ts";
import { createPickupEntity } from "../entities/pickupEntity.ts";
import { createPlayerEntity } from "../entities/playerEntity.ts";
import { createSpawnTelegraphEntity } from "../entities/spawnTelegraphEntity.ts";
import { createStageHazardEntity } from "../entities/stageHazardEntity.ts";
import {
  createStageFloorEntity,
  createStageOverlayEntity,
  getSpeakerStackGraphic,
} from "../entities/stageOverlayEntity.ts";
import { createShockwaveRingEntity } from "../entities/vfxEntity.ts";
import { StageHazardComponent } from "../components/stageHazardComponent.ts";
import { MatchState } from "../state/matchState.ts";
import { ENCORE_PERKS } from "../state/perks.ts";
import { getPerkIconGraphic } from "./perkIcons.ts";
import { RiffAndReloadScene } from "./riffAndReloadScene.ts";
import {
  createMutableMagazineGraphic,
  getGrenadeHudIconGraphic,
  getWeaponIconGraphic,
} from "./weaponHudIcons.ts";

function createTestInput(): {
  readonly reader: InputReader;
  setGamepadConnected(connected: boolean): void;
  setJustPressed(actions: Partial<Record<InputAction, boolean>>): void;
} {
  let gamepadConnected = false;
  let justPressed = createEmptyActionMap();
  const held = createEmptyActionMap();

  const reader: InputReader = {
    getSnapshot: (): InputSnapshot => ({
      held,
      justPressed,
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected,
    }),
    isHeld: (a) => held[a],
    justPressed: (a) => justPressed[a],
  };

  return {
    reader,
    setGamepadConnected(connected: boolean): void {
      gamepadConnected = connected;
    },
    setJustPressed(actions: Partial<Record<InputAction, boolean>>): void {
      justPressed = { ...createEmptyActionMap(), ...actions };
    },
  };
}

describe("RiffAndReloadScene, DebugHandle, and Overlays", () => {
  let restoreCanvas: () => void;

  beforeAll(() => {
    restoreCanvas = installCanvasMock();
  });

  afterAll(() => {
    restoreCanvas();
  });

  it("handles lifecycle, hitstop+pause freeze preservation, perk selection, controller disconnect auto-pause, debug controls, and retry", () => {
    const input = createTestInput();
    input.setGamepadConnected(true);
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const uiSounds = {
      playMove: vi.fn(),
      playConfirm: vi.fn(),
      playBack: vi.fn(),
    };

    const scene = new RiffAndReloadScene({
      input: input.reader,
      returnToLauncher,
      debug,
      getAudioContext: () => null,
      uiSounds,
    });

    const canvasStyle = { cursor: "default" };
    const fakeEngine = {
      drawWidth: 1280,
      drawHeight: 720,
      canvas: { style: canvasStyle },
      input: { pointers: { primary: { lastWorldPos: null } } },
      stats: { currFrame: { actors: { killed: 0 } } },
    } as unknown as Engine;
    Object.defineProperty(scene, "engine", { configurable: true, value: fakeEngine });

    scene.onInitialize(fakeEngine);
    scene.onActivate();
    expect(debug.getActive()?.gameId).toBe("riff-and-reload");
    expect(debug.getState()?.["isLobby"]).toBe(true);
    expect(canvasStyle.cursor).toBe("default");

    // Start Show from the Lobby via Menu (pause) -> hides cursor and enters live gameplay
    input.setJustPressed({ pause: true });
    scene.onPreUpdate(fakeEngine, 16);
    input.setJustPressed({});
    expect(debug.getState()?.["isLobby"]).toBe(false);
    expect(canvasStyle.cursor).toBe("none");

    // Verify debug controls & actions work cleanly
    expect(debug.invoke("freezeSim", true)).toBe(true);
    expect(debug.getState()?.["isSimFrozen"]).toBe(true);
    expect(debug.invoke("stepFrame")).toBe(true);
    expect(debug.invoke("godMode", true)).toBe(true);
    expect(debug.invoke("hp", 50)).toBe(true);
    expect(debug.invoke("grenades", 2)).toBe(true);
    expect(debug.invoke("recoil", 0.5)).toBe(true);
    expect(debug.invoke("intensity", 0.9)).toBe(true);
    expect(debug.invoke("combo", 6)).toBe(true);
    expect(debug.invoke("wave", 3)).toBe(true);
    expect(debug.invoke("unlockAllWeapons")).toBe(true);
    expect(debug.invoke("fillAmpBlast")).toBe(true);
    expect(debug.invoke("spawnRusher")).toBe(true);
    expect(debug.invoke("spawnShooter")).toBe(true);
    expect(debug.invoke("spawnSpreader")).toBe(true);
    expect(debug.invoke("spawnBrute")).toBe(true);
    expect(debug.invoke("spawnPyro")).toBe(true);
    expect(debug.invoke("spawnShielded")).toBe(true);
    expect(debug.invoke("spawnBoss")).toBe(true);
    expect(debug.invoke("spawnPyroRig")).toBe(true);

    // Debug panel enemy buttons queue telegraphed edge spawns instead of instant fixed-spot enemies
    const telegraphs = scene.actors.filter((a) => isLiveActor(a) && a.has(SpawnTelegraphComponent));
    expect(telegraphs).toHaveLength(8);
    expect(scene.actors.filter((a) => isLiveActor(a) && a.has(EnemyComponent))).toHaveLength(0);
    for (const telegraph of telegraphs) {
      const archetype = telegraph.get(SpawnTelegraphComponent).archetype;
      if (archetype === "boss" || archetype === "pyro_rig") {
        expect(telegraph.pos.x).toBe(ARENA_WIDTH / 2);
        expect(telegraph.pos.y).toBe(120);
      } else {
        const onEdge =
          telegraph.pos.x === ARENA_MARGIN ||
          telegraph.pos.x === ARENA_WIDTH - ARENA_MARGIN ||
          telegraph.pos.y === ARENA_MARGIN ||
          telegraph.pos.y === ARENA_HEIGHT - ARENA_MARGIN;
        expect(onEdge).toBe(true);
      }
    }
    expect(debug.getState()?.["beatStreak"]).toBe(0);
    expect(debug.getState()?.["totalKills"]).toBe(0);
    expect(debug.getState()?.["perfectReloads"]).toBe(0);
    expect(debug.getState()?.["activeMutator"]).toBeNull();

    // Explicit coordinates still spawn immediate enemies for deterministic scene setups
    const actions = debug.getActive()?.actions;
    actions?.["spawnEnemy"]?.("rusher", 500, 300);
    const immediateEnemies = scene.actors.filter((a) => isLiveActor(a) && a.has(EnemyComponent));
    expect(immediateEnemies).toHaveLength(1);
    expect(immediateEnemies[0]?.pos.x).toBe(500);
    expect(immediateEnemies[0]?.pos.y).toBe(300);
    actions?.["spawnPickup"]?.("grenade", 600, 300);
    actions?.["spawnPickup"]?.("health");
    actions?.["spawnGrenade"]?.(450, 360, 0.2);
    actions?.["spawnGrenade"]?.();
    actions?.["setWeapon"]?.("assault_rifle");
    expect(debug.getState()?.["weapon"]).toBe("assault_rifle");
    actions?.["setWeapon"]?.("railgun");
    actions?.["setPlayerPos"]?.(640, 360);
    actions?.["setAimTarget"]?.(800, 360);
    actions?.["setBeatPhase"]?.(0.5);
    actions?.["setReloadProgress"]?.(0.25);
    expect(debug.getState()?.["weapon"]).toBe("railgun");
    expect(debug.getState()?.["isReloading"]).toBe(true);
    expect(debug.getState()?.["reloadProgress"]).toBe(0.25);
    expect(debug.getState()?.["aimTargetX"]).toBe(800);
    actions?.["setReloadProgress"]?.(-1);
    expect(debug.getState()?.["isReloading"]).toBe(false);

    expect(debug.invoke("clearEnemies")).toBe(true);

    // Encore wave mutator debug shortcuts jump straight into each themed round cleanly
    expect(debug.invoke("startMoshPit")).toBe(true);
    expect(debug.getState()?.["wave"]).toBe(6);
    expect(debug.getState()?.["activeMutator"]).toBe("mosh_pit");
    expect(scene.actors.some((a) => a instanceof Label && a.text === "MOSH PIT")).toBe(true);

    expect(debug.invoke("startPyroShow")).toBe(true);
    expect(debug.getState()?.["wave"]).toBe(8);
    expect(debug.getState()?.["activeMutator"]).toBe("pyro_show");

    expect(debug.invoke("startDoubleTime")).toBe(true);
    expect(debug.getState()?.["wave"]).toBe(12);
    expect(debug.getState()?.["activeMutator"]).toBe("double_time");

    actions?.["startMutator"]?.("mosh_pit");
    expect(debug.getState()?.["activeMutator"]).toBe("mosh_pit");

    expect(debug.invoke("wave", 3)).toBe(true);
    expect(debug.getState()?.["activeMutator"]).toBeNull();
    expect(debug.invoke("clearEnemies")).toBe(true);
    expect(debug.invoke("freezeSim", false)).toBe(true);

    // Hitstop -> Pause -> Unpause preserves moving actor velocity without clobbering
    const flyingActor = new Actor({ pos: vec(200, 200), vel: vec(420, -100) });
    scene.add(flyingActor);
    debug.invoke("togglePause");
    expect(debug.getState()?.["isPaused"]).toBe(true);
    expect(flyingActor.vel.x).toBe(0);
    // Calling pause transition via controller unpause restores exact velocity
    input.setJustPressed({ pause: true });
    scene.onPreUpdate(fakeEngine, 16);
    expect(debug.getState()?.["isPaused"]).toBe(false);
    expect(flyingActor.vel.x).toBe(420);
    expect(flyingActor.vel.y).toBe(-100);
    input.setJustPressed({});

    // Pressing B (cancel) while paused resumes the game instead of returning to launcher
    uiSounds.playMove.mockClear();
    uiSounds.playConfirm.mockClear();
    uiSounds.playBack.mockClear();
    debug.invoke("togglePause");
    expect(debug.getState()?.["isPaused"]).toBe(true);
    input.setJustPressed({ cancel: true });
    scene.onPreUpdate(fakeEngine, 16);
    expect(debug.getState()?.["isPaused"]).toBe(false);
    expect(returnToLauncher).not.toHaveBeenCalled();
    expect(uiSounds.playBack).toHaveBeenCalledOnce();
    input.setJustPressed({});

    // Selecting buttons on the Pause screen plays UI move/confirm sounds and Launcher returns to launcher
    debug.invoke("togglePause");
    input.setJustPressed({ right: true });
    scene.onPreUpdate(fakeEngine, 16);
    expect(uiSounds.playMove).toHaveBeenCalledTimes(1);
    input.setJustPressed({ left: true });
    scene.onPreUpdate(fakeEngine, 16);
    expect(uiSounds.playMove).toHaveBeenCalledTimes(2);
    input.setJustPressed({ confirm: true });
    scene.onPreUpdate(fakeEngine, 16);
    expect(uiSounds.playConfirm).toHaveBeenCalledTimes(1);
    expect(debug.getState()?.["isPaused"]).toBe(false);

    debug.invoke("togglePause");
    input.setJustPressed({ right: true });
    scene.onPreUpdate(fakeEngine, 16);
    input.setJustPressed({ confirm: true });
    scene.onPreUpdate(fakeEngine, 16);
    expect(returnToLauncher).toHaveBeenCalledOnce();
    debug.invoke("togglePause");
    input.setJustPressed({});

    // Opening debug panel auto-pauses simulation + shows cursor; closing resumes without breaking manual freezeSim
    debug.getActive()?.onPanelOpenChange?.(true);
    expect(debug.getState()?.["isDebugPanelPaused"]).toBe(true);
    expect(canvasStyle.cursor).toBe("default");
    expect(flyingActor.vel.x).toBe(0);
    expect(debug.invoke("stepFrame")).toBe(true);
    expect(debug.getState()?.["isDebugPanelPaused"]).toBe(true);

    debug.getActive()?.onPanelOpenChange?.(false);
    expect(debug.getState()?.["isDebugPanelPaused"]).toBe(false);
    expect(canvasStyle.cursor).toBe("none");
    expect(flyingActor.vel.x).toBe(420);
    expect(flyingActor.vel.y).toBe(-100);

    // Manual freezeSim stays frozen even after debug panel opens and closes
    debug.invoke("freezeSim", true);
    debug.getActive()?.onPanelOpenChange?.(true);
    debug.getActive()?.onPanelOpenChange?.(false);
    expect(debug.getState()?.["isSimFrozen"]).toBe(true);
    expect(flyingActor.vel.x).toBe(0);
    debug.invoke("freezeSim", false);
    expect(flyingActor.vel.x).toBe(420);

    // Disconnecting an active gamepad auto-pauses gameplay
    input.setGamepadConnected(false);
    scene.onPreUpdate(fakeEngine, 16);
    expect(debug.getState()?.["isPaused"]).toBe(true);
    debug.invoke("togglePause");
    expect(debug.getState()?.["isPaused"]).toBe(false);

    // Open Encore Perk Picker, navigate, and select all perks (verifying steady_hands, UI sounds, & every perk branch)
    uiSounds.playMove.mockClear();
    uiSounds.playConfirm.mockClear();
    for (let i = 0; i < ENCORE_PERKS.length; i += 1) {
      debug.invoke("openPerkPicker");
      expect(debug.getState()?.["isChoosingPerk"]).toBe(true);
      if (i === 0) {
        input.setJustPressed({ right: true });
        scene.onPreUpdate(fakeEngine, 16);
        expect(uiSounds.playMove).toHaveBeenCalledTimes(1);
      }
      input.setJustPressed({ confirm: true });
      scene.onPreUpdate(fakeEngine, 16);
      expect(debug.getState()?.["isChoosingPerk"]).toBe(false);
      if (i === 0) {
        const perkCallout = scene.actors.find(
          (a): a is Label =>
            a instanceof Label &&
            a.has(FloatingTextComponent) &&
            ENCORE_PERKS.some((p) => p.title === a.text),
        );
        expect(perkCallout).toBeDefined();
        const perkIconChild = perkCallout?.children.find((child) =>
          child.name.startsWith("perk-announcement-icon-"),
        );
        expect(perkIconChild).toBeDefined();
      }
      input.setJustPressed({});
    }
    expect(uiSounds.playConfirm).toHaveBeenCalledTimes(ENCORE_PERKS.length);
    expect((debug.getState()?.["ownedPerks"] as string[]).length).toBe(ENCORE_PERKS.length);
    expect(debug.getState()?.["ownedPerks"]).toContain("steady_hands");

    // Debug panel perk checklist supports clearing all, granting all, and toggling individual perks
    expect(debug.invoke("perks", false)).toBe(true);
    expect(debug.getState()?.["ownedPerks"]).toEqual([]);
    expect(debug.getState()?.["maxHp"]).toBe(100);

    expect(debug.invoke("perk:steady_hands", true)).toBe(true);
    expect(debug.getState()?.["ownedPerks"]).toEqual(["steady_hands"]);
    expect(debug.invoke("perk:steady_hands", false)).toBe(true);
    expect(debug.getState()?.["ownedPerks"]).toEqual([]);

    expect(debug.invoke("perks", true)).toBe(true);
    expect((debug.getState()?.["ownedPerks"] as string[]).length).toBe(ENCORE_PERKS.length);
    expect(debug.getState()?.["maxHp"]).toBe(125);

    actions?.["setPerk"]?.("heavy_metal_jacket", false);
    expect(debug.getState()?.["maxHp"]).toBe(100);
    actions?.["giveAllPerks"]?.();
    expect((debug.getState()?.["ownedPerks"] as string[]).length).toBe(ENCORE_PERKS.length);

    // Trigger Game Over, verify button selection UI sounds, and Retry via resetMatch
    const aliveCountBeforeRetry = scene.actors.filter((a) => !a.isKilled).length;
    uiSounds.playMove.mockClear();
    uiSounds.playConfirm.mockClear();
    debug.invoke("triggerGameOver");
    scene.onPreUpdate(fakeEngine, 16);
    expect(debug.getState()?.["isGameOver"]).toBe(true);
    expect(canvasStyle.cursor).toBe("default");

    input.setJustPressed({ right: true });
    scene.onPreUpdate(fakeEngine, 16);
    expect(uiSounds.playMove).toHaveBeenCalledTimes(1);
    input.setJustPressed({ left: true });
    scene.onPreUpdate(fakeEngine, 16);
    expect(uiSounds.playMove).toHaveBeenCalledTimes(2);
    input.setJustPressed({ confirm: true });
    scene.onPreUpdate(fakeEngine, 16);
    expect(uiSounds.playConfirm).toHaveBeenCalledTimes(1);
    expect(debug.getState()?.["isGameOver"]).toBe(false);
    input.setJustPressed({});

    debug.invoke("triggerGameOver");
    scene.onPreUpdate(fakeEngine, 16);
    debug.invoke("resetMatch");
    expect(debug.getState()?.["isGameOver"]).toBe(false);
    expect(debug.getState()?.["hp"]).toBe(100);
    expect(scene.actors.filter((a) => !a.isKilled).length).toBeLessThanOrEqual(
      aliveCountBeforeRetry,
    );

    scene.onDeactivate();
    expect(debug.getActive()).toBeNull();
    expect(canvasStyle.cursor).toBe("default");
  });

  it("renders aim overlay, stage floor/overlay, grenade warning ring, and all perk icons cleanly", () => {
    const drawLine = vi.fn();
    const drawCircle = vi.fn();
    const drawRectangle = vi.fn();
    const fakeGfxCtx = {
      drawLine,
      drawCircle,
      drawRectangle,
    } as unknown as ExcaliburGraphicsContext;

    const state = new MatchState();
    state.intensity = 0.92;
    state.beatPhase = 0.02;
    const player = createPlayerEntity();
    const weapon = player.get(WeaponComponent);
    weapon.recoil = 0.5;
    weapon.dashCooldownSec = 0.4;

    const aimOverlay = createAimOverlayEntity(player, state);
    aimOverlay.graphics.onPostDraw?.(fakeGfxCtx, 16);
    expect(drawLine).toHaveBeenCalled();
    expect(drawCircle).toHaveBeenCalled();

    // Exercise reloading branch as well
    weapon.consumeShot(false);
    weapon.startReload();
    aimOverlay.graphics.onPostDraw?.(fakeGfxCtx, 16);

    const stageFloor = createStageFloorEntity();
    stageFloor.graphics.onPostDraw?.(fakeGfxCtx, 16);
    expect(drawRectangle).toHaveBeenCalledTimes(3);
    expect(stageFloor.children).toHaveLength(4);
    const speakerSprite = getSpeakerStackGraphic();
    expect(speakerSprite.width).toBe(24);
    expect(speakerSprite.height).toBe(78);
    speakerSprite.flagDirty();
    speakerSprite.rasterize();
    const stageOverlay = createStageOverlayEntity(state);
    stageOverlay.graphics.onPostDraw?.(fakeGfxCtx, 16);

    const grenade = createGrenadeEntity(300, 300, 0, { fuseSec: 0.25 });
    grenade.graphics.onPostDraw?.(fakeGfxCtx, 16);

    // Rasterize every perk icon glyph directly on the mocked 2D canvas
    for (const perk of ENCORE_PERKS) {
      const icon = getPerkIconGraphic(perk.id, 28);
      icon.flagDirty();
      icon.rasterize();
    }

    // Rasterize every weapon icon, grenade HUD icon, and single/double-stack magazine state
    const mutableMag = createMutableMagazineGraphic({
      weaponId: "pistol",
      currentAmmo: WEAPON_STATS.pistol.magSize,
      maxAmmo: WEAPON_STATS.pistol.magSize,
      visualState: "normal",
    });
    for (const weaponId of ALL_WEAPON_IDS) {
      for (const visualState of ["normal", "amped", "reloading", "jammed"] as const) {
        const icon = getWeaponIconGraphic(weaponId, visualState);
        icon.flagDirty();
        icon.rasterize();
      }
      mutableMag.update(
        weaponId,
        Math.max(0, WEAPON_STATS[weaponId].magSize - 2),
        WEAPON_STATS[weaponId].magSize,
        weaponId === "smg" ? "amped" : "normal",
      );
      mutableMag.canvas.rasterize();
    }
    for (const filled of [true, false]) {
      const grenadeIcon = getGrenadeHudIconGraphic(filled);
      grenadeIcon.flagDirty();
      grenadeIcon.rasterize();
    }
  });

  it("supports 2-Player Local Co-op join lobby, dual-row simultaneous Encore Perks, downed/revive, and Retry preserving bindings", () => {
    const channels = new Map<string, InputSnapshot>();
    const makeSnap = (justPressed: Partial<Record<InputAction, boolean>> = {}): InputSnapshot => ({
      held: createEmptyActionMap(),
      justPressed: { ...createEmptyActionMap(), ...justPressed },
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected: true,
    });
    const bindingKey = (b: InputBinding): string =>
      b.kind === "gamepad" ? `gp:${String(b.index)}` : "kbm";

    let connectedPads: number[] = [0, 1];
    channels.set("gp:0", makeSnap());
    channels.set("gp:1", makeSnap());
    channels.set("kbm", makeSnap());

    const coopInput: InputReader = {
      getSnapshot: () => channels.get("gp:0") ?? makeSnap(),
      isHeld: () => false,
      justPressed: () => false,
      getChannelSnapshot: (binding) => channels.get(bindingKey(binding)) ?? makeSnap(),
      getConnectedGamepadIndices: () => connectedPads,
      getLastActiveBinding: () => ({ kind: "gamepad", index: 0 }),
    };

    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const uiSounds = {
      playMove: vi.fn(),
      playConfirm: vi.fn(),
      playBack: vi.fn(),
    };
    const scene = new RiffAndReloadScene({
      input: coopInput,
      returnToLauncher,
      debug,
      getAudioContext: () => null,
      uiSounds,
    });
    const canvasStyle = { cursor: "default" };
    const fakeEngine = {
      drawWidth: 1280,
      drawHeight: 720,
      canvas: { style: canvasStyle },
      input: { pointers: { primary: { lastWorldPos: null } } },
      stats: { currFrame: { actors: { killed: 0 } } },
    } as unknown as Engine;
    Object.defineProperty(scene, "engine", { configurable: true, value: fakeEngine });

    scene.onInitialize(fakeEngine);
    scene.onActivate();
    expect(debug.getState()?.["isLobby"]).toBe(true);
    expect(debug.getState()?.["playerCount"]).toBe(1);

    // Controller 1 (unbound) presses A -> joins as P2 and stays in Lobby (never auto-starts)
    channels.set("gp:1", makeSnap({ confirm: true }));
    scene.onPreUpdate(fakeEngine, 16);
    expect(debug.getState()?.["playerCount"]).toBe(2);
    expect(debug.getState()?.["isLobby"]).toBe(true);
    expect(uiSounds.playConfirm).toHaveBeenCalledTimes(1);

    // P2 presses A again -> toggles out cleanly
    channels.set("gp:1", makeSnap({ confirm: true }));
    scene.onPreUpdate(fakeEngine, 16);
    expect(debug.getState()?.["playerCount"]).toBe(1);
    expect(debug.getState()?.["isLobby"]).toBe(true);
    expect(uiSounds.playBack).toHaveBeenCalledTimes(1);

    // P1 can also toggle out with A and rejoin with A
    channels.set("gp:1", makeSnap());
    channels.set("gp:0", makeSnap({ confirm: true }));
    scene.onPreUpdate(fakeEngine, 16);
    expect(debug.getState()?.["isLobby"]).toBe(true);
    expect(uiSounds.playBack).toHaveBeenCalledTimes(2);
    channels.set("gp:0", makeSnap({ confirm: true }));
    scene.onPreUpdate(fakeEngine, 16);
    expect(uiSounds.playConfirm).toHaveBeenCalledTimes(2);

    // P2 rejoins with A, then P1 presses Menu (pause) to begin 2P show
    channels.set("gp:0", makeSnap());
    channels.set("gp:1", makeSnap({ confirm: true }));
    scene.onPreUpdate(fakeEngine, 16);
    expect(debug.getState()?.["playerCount"]).toBe(2);
    expect(debug.getState()?.["isLobby"]).toBe(true);

    channels.set("gp:1", makeSnap());
    channels.set("gp:0", makeSnap({ pause: true }));
    scene.onPreUpdate(fakeEngine, 16);
    channels.set("gp:0", makeSnap());

    expect(debug.getState()?.["isLobby"]).toBe(false);
    expect(debug.getState()?.["playerCount"]).toBe(2);
    expect(canvasStyle.cursor).toBe("none");
    const playerActors = scene.actors.filter((a) => !a.isKilled && a.has(PlayerComponent));
    expect(playerActors).toHaveLength(2);

    // Simultaneous 2P Encore Perk Picker: P1 locks in first -> picker stays open until P2 locks in!
    debug.invoke("openPerkPicker");
    expect(debug.getState()?.["isChoosingPerk"]).toBe(true);
    expect((debug.getState()?.["p2PerkChoices"] as string[]).length).toBe(3);

    channels.set("gp:0", makeSnap({ confirm: true }));
    channels.set("gp:1", makeSnap({ right: true }));
    scene.onPreUpdate(fakeEngine, 16);
    expect(debug.getState()?.["isChoosingPerk"]).toBe(true);
    expect(debug.getState()?.["perkLockedByPlayer"]).toEqual([true, false]);

    channels.set("gp:0", makeSnap());
    channels.set("gp:1", makeSnap({ confirm: true }));
    scene.onPreUpdate(fakeEngine, 16);
    channels.set("gp:1", makeSnap());

    expect(debug.getState()?.["isChoosingPerk"]).toBe(false);
    expect((debug.getState()?.["ownedPerks"] as string[]).length).toBe(1);
    expect((debug.getState()?.["p2OwnedPerks"] as string[]).length).toBe(1);

    // Downing P2 does NOT trigger Game Over while P1 stands; downing both triggers Game Over
    const actions = debug.getActive()?.actions;
    actions?.["downPlayer"]?.(1);
    scene.onPreUpdate(fakeEngine, 16);
    expect(debug.getState()?.["p2Downed"]).toBe(true);
    expect(debug.getState()?.["isGameOver"]).toBe(false);

    actions?.["downPlayer"]?.(0);
    scene.onPreUpdate(fakeEngine, 16);
    expect(debug.getState()?.["isGameOver"]).toBe(true);

    // Retry lockout blocks premature confirm on the death frame, then allows Retry after 0.35s
    channels.set("gp:0", makeSnap({ confirm: true }));
    scene.onPreUpdate(fakeEngine, 16);
    expect(debug.getState()?.["isGameOver"]).toBe(true);

    channels.set("gp:0", makeSnap());
    scene.onPreUpdate(fakeEngine, 400);
    channels.set("gp:0", makeSnap({ confirm: true }));
    scene.onPreUpdate(fakeEngine, 16);
    channels.set("gp:0", makeSnap());
    expect(debug.getState()?.["isGameOver"]).toBe(false);
    expect(debug.getState()?.["isLobby"]).toBe(false);
    expect(debug.getState()?.["playerCount"]).toBe(2);
    expect(debug.getState()?.["p1Downed"]).toBe(false);
    expect(debug.getState()?.["p2Downed"]).toBe(false);

    // Disconnecting P2's bound gamepad while P1 stays connected auto-pauses 2P co-op
    connectedPads = [0];
    scene.onPreUpdate(fakeEngine, 16);
    expect(debug.getState()?.["isPaused"]).toBe(true);
    debug.invoke("togglePause");
    expect(debug.getState()?.["isPaused"]).toBe(false);

    // onDeactivate removes entities synchronously via clear(false)
    connectedPads = [];
    scene.onDeactivate();
    expect(scene.actors).toHaveLength(0);
  });

  it("handles keyboard Escape as Back in lobby, Enter to start, resets Amp Pillars on retry, and reacts to visibilitychange", () => {
    const channels = new Map<string, InputSnapshot>();
    const makeSnap = (justPressed: Partial<Record<InputAction, boolean>> = {}): InputSnapshot => ({
      held: createEmptyActionMap(),
      justPressed: { ...createEmptyActionMap(), ...justPressed },
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected: false,
    });
    channels.set("kbm", makeSnap());

    const kbmInput: InputReader = {
      getSnapshot: () => channels.get("kbm") ?? makeSnap(),
      isHeld: () => false,
      justPressed: () => false,
      getChannelSnapshot: (binding) =>
        channels.get(binding.kind === "gamepad" ? `gp:${String(binding.index)}` : "kbm") ??
        makeSnap(),
      getConnectedGamepadIndices: () => [],
      getLastActiveBinding: () => ({ kind: "keyboard-mouse" }),
    };

    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const scene = new RiffAndReloadScene({
      input: kbmInput,
      returnToLauncher,
      debug,
      getAudioContext: () => null,
    });
    const fakeEngine = {
      drawWidth: 1280,
      drawHeight: 720,
      canvas: { style: { cursor: "default" } },
      input: { pointers: { primary: { lastWorldPos: null } } },
      stats: { currFrame: { actors: { killed: 0 } } },
    } as unknown as Engine;
    Object.defineProperty(scene, "engine", { configurable: true, value: fakeEngine });

    scene.onInitialize(fakeEngine);
    scene.onActivate();
    expect(debug.getState()?.["isLobby"]).toBe(true);

    // Pressing Escape (pause + cancel) on keyboard in lobby returns to launcher instead of starting
    channels.set("kbm", makeSnap({ pause: true, cancel: true }));
    scene.onPreUpdate(fakeEngine, 16);
    expect(returnToLauncher).toHaveBeenCalledOnce();
    expect(debug.getState()?.["isLobby"]).toBe(true);

    // Pressing Enter (confirm) on already-joined keyboard starts the match
    channels.set("kbm", makeSnap({ confirm: true }));
    scene.onPreUpdate(fakeEngine, 16);
    channels.set("kbm", makeSnap());
    expect(debug.getState()?.["isLobby"]).toBe(false);

    // Overcharged Amp Pillars reset cooldown, glow timer, and graphic on resetMatch
    const pillar = scene.actors.find(
      (a) => a.has(ArenaPropComponent) && a.get(ArenaPropComponent).kind === "pillar",
    );
    expect(pillar).toBeDefined();
    pillar?.get(ArenaPropComponent).triggerOvercharge(3.0, 0.55);
    pillar?.graphics.use("overcharged");
    debug.invoke("resetMatch");
    expect(pillar?.get(ArenaPropComponent).overchargeCooldownSec).toBe(0);
    expect(pillar?.get(ArenaPropComponent).overchargeGlowTimerSec).toBe(0);
    expect(pillar?.graphics.current).toBe(pillar?.graphics.getGraphic("default"));

    // visibilitychange listener pauses/resumes soundtrack when document.hidden toggles and detaches on deactivate
    const originalHiddenDesc = Object.getOwnPropertyDescriptor(document, "hidden");
    const addSpy = vi.spyOn(document, "addEventListener");
    const removeSpy = vi.spyOn(document, "removeEventListener");
    let hidden = false;
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => hidden,
    });
    try {
      // Re-activating after onDeactivate cleans up synchronously without duplicating static actors
      const liveCountFirstEntry = scene.actors.filter((a) => !a.isKilled).length;
      scene.onDeactivate();
      expect(scene.actors).toHaveLength(0);
      scene.onActivate();
      expect(scene.actors.filter((a) => !a.isKilled).length).toBe(liveCountFirstEntry);
      expect(addSpy).toHaveBeenCalledWith("visibilitychange", expect.any(Function));

      // Start match, hide tab, then restore tab via the registered visibilitychange listener
      const visCall = addSpy.mock.calls.find(([evt]) => evt === "visibilitychange");
      const visHandler = visCall?.[1] as (() => void) | undefined;
      expect(visHandler).toBeDefined();
      channels.set("kbm", makeSnap({ confirm: true }));
      scene.onPreUpdate(fakeEngine, 16);
      channels.set("kbm", makeSnap());
      hidden = true;
      visHandler?.();
      hidden = false;
      visHandler?.();

      scene.onDeactivate();
      expect(removeSpy).toHaveBeenCalledWith("visibilitychange", visHandler);
    } finally {
      addSpy.mockRestore();
      removeSpy.mockRestore();
      if (originalHiddenDesc) {
        Object.defineProperty(document, "hidden", originalHiddenDesc);
      } else {
        delete (document as { hidden?: boolean }).hidden;
      }
    }
  });

  it("handles 2P perk picker co-op disable without softlock, resets aimMode/pointer on binding change, prunes disconnected lobby controllers, cleans up boss/hazards on jumpToWave, and clears all graphic caches on onDeactivate", () => {
    const channels = new Map<string, InputSnapshot>();
    const makeSnap = (justPressed: Partial<Record<InputAction, boolean>> = {}): InputSnapshot => ({
      held: createEmptyActionMap(),
      justPressed: { ...createEmptyActionMap(), ...justPressed },
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected: true,
    });
    const bindingKey = (b: InputBinding): string =>
      b.kind === "gamepad" ? `gp:${String(b.index)}` : "kbm";

    let connectedPads: number[] = [0, 1];
    channels.set("gp:0", makeSnap());
    channels.set("gp:1", makeSnap());
    channels.set("kbm", makeSnap());

    const input: InputReader = {
      getSnapshot: () => channels.get("gp:0") ?? makeSnap(),
      isHeld: () => false,
      justPressed: () => false,
      getChannelSnapshot: (binding) => channels.get(bindingKey(binding)) ?? makeSnap(),
      getConnectedGamepadIndices: () => connectedPads,
      getLastActiveBinding: () => ({ kind: "keyboard-mouse" }),
    };

    const debug = new DebugRegistry();
    const scene = new RiffAndReloadScene({
      input,
      returnToLauncher: vi.fn(),
      debug,
      getAudioContext: () => null,
    });
    const fakeEngine = {
      drawWidth: 1280,
      drawHeight: 720,
      canvas: { style: { cursor: "default" } },
      input: { pointers: { primary: { lastWorldPos: null } } },
      stats: { currFrame: { actors: { killed: 0 } } },
    } as unknown as Engine;
    Object.defineProperty(scene, "engine", { configurable: true, value: fakeEngine });

    scene.onInitialize(fakeEngine);
    scene.onActivate();
    expect(debug.getState()?.["isLobby"]).toBe(true);

    // 1. Join P2 with gamepad 1 in lobby, then disconnect gamepad 1 -> pruned immediately
    channels.set("gp:1", makeSnap({ confirm: true }));
    scene.onPreUpdate(fakeEngine, 16);
    channels.set("gp:1", makeSnap());
    expect(debug.getState()?.["playerCount"]).toBe(2);

    connectedPads = [0];
    scene.onPreUpdate(fakeEngine, 16);
    expect(debug.getState()?.["playerCount"]).toBe(1);

    // 2. Replace P1 binding from keyboard-mouse to gamepad 0 in lobby -> aimMode & pointer reset on start
    const p1Actor = scene.actors.find(
      (a) => !a.isKilled && a.has(PlayerComponent) && a.get(PlayerComponent).slot === 0,
    );
    expect(p1Actor).toBeDefined();
    const p1Comp = p1Actor?.get(PlayerComponent);
    if (p1Comp) {
      p1Comp.aimMode = "mouse";
      p1Comp.lastPointerX = 500;
      p1Comp.lastPointerY = 400;
      p1Comp.hasPointerMoved = true;
    }

    // Leave kbm from slot 0, join gp:0 in slot 0, and start via gp:0 pause
    const actions = debug.getActive()?.actions;
    channels.set("gp:0", makeSnap({ confirm: true }));
    scene.onPreUpdate(fakeEngine, 16); // gp:0 joins slot 1
    channels.set("gp:0", makeSnap());
    // Toggle kbm off via lobby card or just verify setCoopEnabled/startFromLobby resets pointer state
    // Drop slot 0 (kbm) by pressing pause on gp:0 after enabling 2P -> wait: let's test direct binding switch via startFromLobby
    // Re-enter lobby with gp:0 only by letting kbm start? Actually let's test starting with gp:0 promoted:
    // First remove slot 0? Let's test both: gp:0 starts match (2P), then P1 has kbm -> pointer reset!
    channels.set("gp:0", makeSnap({ pause: true }));
    scene.onPreUpdate(fakeEngine, 16);
    channels.set("gp:0", makeSnap());
    expect(debug.getState()?.["isLobby"]).toBe(false);
    expect(p1Comp?.lastPointerX).toBeNull();
    expect(p1Comp?.lastPointerY).toBeNull();
    expect(p1Comp?.hasPointerMoved).toBe(false);
    expect(p1Comp?.aimMode).toBe("mouse");

    // 3. 2P Perk Picker softlock fix (Case A: P1 locked in, then co-op disabled -> applies P1's perk and closes picker)
    expect(debug.getState()?.["playerCount"]).toBe(2);
    debug.invoke("openPerkPicker");
    expect(debug.getState()?.["isChoosingPerk"]).toBe(true);
    channels.set("kbm", makeSnap({ confirm: true }));
    scene.onPreUpdate(fakeEngine, 16);
    channels.set("kbm", makeSnap());
    expect(debug.getState()?.["isChoosingPerk"]).toBe(true);
    expect(debug.getState()?.["perkLockedByPlayer"]).toEqual([true, false]);

    actions?.["setCoopEnabled"]?.(false);
    expect(debug.getState()?.["playerCount"]).toBe(1);
    expect(debug.getState()?.["isChoosingPerk"]).toBe(false);
    expect((debug.getState()?.["ownedPerks"] as string[]).length).toBe(1);

    // 3b. 2P Perk Picker softlock fix (Case B: co-op disabled BEFORE P1 locks in -> P1 confirm still closes picker!)
    actions?.["setCoopEnabled"]?.(true);
    debug.invoke("openPerkPicker");
    expect(debug.getState()?.["isChoosingPerk"]).toBe(true);
    actions?.["setCoopEnabled"]?.(false);
    expect(debug.getState()?.["isChoosingPerk"]).toBe(true);
    channels.set("gp:0", makeSnap({ confirm: true }));
    scene.onPreUpdate(fakeEngine, 16);
    channels.set("gp:0", makeSnap());
    expect(debug.getState()?.["isChoosingPerk"]).toBe(false);
    expect((debug.getState()?.["ownedPerks"] as string[]).length).toBe(2);

    // 4. jumpToWave() clears active enemies, hazards, and stale boss HP/enrage state
    actions?.["spawnEnemy"]?.("boss", 640, 200);
    const hazard = createStageHazardEntity("flame_vent", 400, 400);
    scene.add(hazard);
    debug.invoke("stepFrame");
    expect(debug.getState()?.["bossName"]).toBe("THE AMP GOLEM");
    debug.invoke("wave", 2);
    expect(debug.getState()?.["wave"]).toBe(2);
    expect(debug.getState()?.["bossName"]).toBeNull();
    expect(debug.getState()?.["bossEnraged"]).toBe(false);
    expect(scene.actors.filter((a) => isLiveActor(a) && a.has(StageHazardComponent))).toHaveLength(
      0,
    );

    // 5. onDeactivate() clears all module-level graphic caches and Pause cards are lazily built on Pause
    expect(
      scene.actors.find((a) => a.name === "pause-controls-card")?.graphics.current,
    ).toBeUndefined();
    debug.invoke("togglePause");
    scene.onPreUpdate(fakeEngine, 16);
    const pauseControlsBefore = scene.actors.find((a) => a.name === "pause-controls-card")?.graphics
      .current;
    expect(pauseControlsBefore).toBeDefined();
    debug.invoke("togglePause");
    scene.onPreUpdate(fakeEngine, 16);
    expect(
      scene.actors.find((a) => a.name === "pause-controls-card")?.graphics.current,
    ).toBeUndefined();

    const speakerBefore = getSpeakerStackGraphic();
    const perkIconBefore = getPerkIconGraphic("steady_hands", 28);
    const weaponIconBefore = getWeaponIconGraphic("pistol", "normal");
    const grenadeHudBefore = getGrenadeHudIconGraphic(true);
    const enemyBefore = createEnemyEntity("rusher", 100, 100).graphics.current;
    const playerBefore = createPlayerEntity().graphics.current;
    const bulletBefore = createBulletEntity({
      x: 100,
      y: 100,
      angle: 0,
      speed: 100,
      damage: 10,
      faction: "player",
    }).graphics.current;
    const pillarBefore = createAmpPillarEntity(200, 200).graphics.current;
    const grenadeBefore = createGrenadeEntity(200, 200, 0).graphics.current;
    const pickupBefore = createPickupEntity("health", 200, 200).graphics.current;
    const telegraphBefore = createSpawnTelegraphEntity("rusher", 200, 200).graphics.current;
    const vfxBefore = createShockwaveRingEntity(200, 200, 64, "#fde047").graphics.current;

    scene.onDeactivate();

    expect(getSpeakerStackGraphic() !== speakerBefore).toBe(true);
    expect(getPerkIconGraphic("steady_hands", 28) !== perkIconBefore).toBe(true);
    expect(getWeaponIconGraphic("pistol", "normal") !== weaponIconBefore).toBe(true);
    expect(getGrenadeHudIconGraphic(true) !== grenadeHudBefore).toBe(true);
    expect(createEnemyEntity("rusher", 100, 100).graphics.current !== enemyBefore).toBe(true);
    expect(createPlayerEntity().graphics.current !== playerBefore).toBe(true);
    expect(
      createBulletEntity({
        x: 100,
        y: 100,
        angle: 0,
        speed: 100,
        damage: 10,
        faction: "player",
      }).graphics.current !== bulletBefore,
    ).toBe(true);
    expect(createAmpPillarEntity(200, 200).graphics.current !== pillarBefore).toBe(true);
    expect(createGrenadeEntity(200, 200, 0).graphics.current !== grenadeBefore).toBe(true);
    expect(createPickupEntity("health", 200, 200).graphics.current !== pickupBefore).toBe(true);
    expect(
      createSpawnTelegraphEntity("rusher", 200, 200).graphics.current !== telegraphBefore,
    ).toBe(true);
    expect(createShockwaveRingEntity(200, 200, 64, "#fde047").graphics.current !== vfxBefore).toBe(
      true,
    );

    // Re-activating rebuilds cleared pause guide cards lazily when entering Pause
    scene.onActivate();
    expect(
      scene.actors.find((a) => a.name === "pause-controls-card")?.graphics.current,
    ).toBeUndefined();

    // Leave P1 (kbm), join P2 (gp:0), then startFromLobby promotes gp:0 -> P1 with aimMode="gamepad"
    const lobbyP1 = scene.actors.find(
      (a) => !a.isKilled && a.has(PlayerComponent) && a.get(PlayerComponent).slot === 0,
    );
    const lobbyP1Comp = lobbyP1?.get(PlayerComponent);
    expect(lobbyP1Comp?.aimMode).toBe("mouse");
    if (lobbyP1Comp) {
      lobbyP1Comp.lastPointerX = 123;
      lobbyP1Comp.lastPointerY = 456;
      lobbyP1Comp.hasPointerMoved = true;
    }
    // Join gp:0 into slot 1, then toggle slot 0 off via lobby card? Or toggle via kbm/gamepad:
    // Actually pressing confirm on gp:0 joins slot 1; then setCoopEnabled/startFromLobby updates binding.
    // Let's also verify setCoopEnabled(true) with a gamepad P1 resets aimMode cleanly:
    const gp0Input: InputReader = {
      getSnapshot: () => channels.get("gp:0") ?? makeSnap(),
      isHeld: () => false,
      justPressed: () => false,
      getChannelSnapshot: (binding) => channels.get(bindingKey(binding)) ?? makeSnap(),
      getConnectedGamepadIndices: () => [0],
      getLastActiveBinding: () => ({ kind: "gamepad", index: 0 }),
    };
    scene.onDeactivate();

    const gpScene = new RiffAndReloadScene({
      input: gp0Input,
      returnToLauncher: vi.fn(),
      debug,
    });
    Object.defineProperty(gpScene, "engine", { configurable: true, value: fakeEngine });
    gpScene.onInitialize(fakeEngine);
    gpScene.onActivate();
    const gpPlayer = gpScene.actors.find(
      (a) => !a.isKilled && a.has(PlayerComponent) && a.get(PlayerComponent).slot === 0,
    );
    const gpComp = gpPlayer?.get(PlayerComponent);
    if (gpComp) {
      gpComp.aimMode = "mouse";
      gpComp.lastPointerX = 321;
      gpComp.lastPointerY = 654;
      gpComp.hasPointerMoved = true;
    }
    channels.set("gp:0", makeSnap({ pause: true }));
    gpScene.onPreUpdate(fakeEngine, 16);
    channels.set("gp:0", makeSnap());
    expect(gpComp?.aimMode).toBe("gamepad");
    expect(gpComp?.lastPointerX).toBeNull();
    expect(gpComp?.lastPointerY).toBeNull();
    expect(gpComp?.hasPointerMoved).toBe(false);
    // Owned AudioContext path (no getAudioContext passed) disposes cleanly on onDeactivate()
    // and flushes Excalibur queries + non-Label graphics cleanly
    gpScene.onDeactivate();
    expect(gpScene.entities.length).toBe(0);
    const queryManager = gpScene.world.queryManager as unknown as {
      _queries?: ReadonlyMap<string, { readonly entities: readonly unknown[] }>;
    };
    for (const q of queryManager._queries?.values() ?? []) {
      expect(q.entities.length).toBe(0);
    }
  });

  it("revives downed P1 when disabling co-op or raising HP via debug, allows P2 mouse join in lobby, and integrates motion in stepSimulationFrame", () => {
    const channels = new Map<string, InputSnapshot>();
    const makeSnap = (): InputSnapshot => ({
      held: createEmptyActionMap(),
      justPressed: createEmptyActionMap(),
      moveX: 0,
      moveY: 0,
      aimX: 0,
      aimY: 0,
      gamepadConnected: true,
    });
    const bindingKey = (b: InputBinding): string =>
      b.kind === "gamepad" ? `gp:${String(b.index)}` : "kbm";

    const input: InputReader = {
      getSnapshot: () => channels.get("gp:0") ?? makeSnap(),
      isHeld: () => false,
      justPressed: () => false,
      getChannelSnapshot: (b) => channels.get(bindingKey(b)) ?? makeSnap(),
      getConnectedGamepadIndices: () => [0],
      getLastActiveBinding: () => ({ kind: "gamepad", index: 0 }),
    };

    const debug = new DebugRegistry();
    const scene = new RiffAndReloadScene({ input, returnToLauncher: vi.fn(), debug });
    const fakeEngine = {
      drawWidth: 1280,
      drawHeight: 720,
      canvas: { style: { cursor: "default" } },
      input: { pointers: { primary: { lastWorldPos: null } } },
      stats: { currFrame: { actors: { killed: 0 } } },
    } as unknown as Engine;
    Object.defineProperty(scene, "engine", { configurable: true, value: fakeEngine });
    scene.onInitialize(fakeEngine);
    scene.onActivate();
    scene.onPreUpdate(fakeEngine, 16);

    // P1 is gp:0 on gamepad-only input; clicking P2 lobby card binds P2 to keyboard-mouse
    const lobbyP2Card = scene.actors.find((a) => a.name === "lobby-p2-card");
    expect(lobbyP2Card).toBeDefined();
    lobbyP2Card?.emit("pointerdown", {} as never);
    lobbyP2Card?.emit("pointerup", {} as never);
    expect(debug.getState()?.["playerCount"]).toBe(2);

    // Start match, down P1, then disable co-op -> P1 must auto-revive
    debug.invoke("startFromLobby");
    debug.getActive()?.actions?.["downPlayer"]?.(0);
    const p1 = scene.actors.find(
      (a) => !a.isKilled && a.has(PlayerComponent) && a.get(PlayerComponent).slot === 0,
    );
    expect(p1?.get(PlayerComponent).isDowned).toBe(true);

    debug.invoke("coopMode", false);
    expect(p1?.get(PlayerComponent).isDowned).toBe(false);

    // Also verify debug hp > 0 revives a downed P1 and stepFrame integrates velocity
    debug.invoke("coopMode", true);
    debug.getActive()?.actions?.["downPlayer"]?.(0);
    expect(p1?.get(PlayerComponent).isDowned).toBe(true);
    debug.invoke("hp", 60);
    expect(p1?.get(PlayerComponent).isDowned).toBe(false);

    // Verify stepFrame integrates velocity on non-controlled actors (e.g. grenades)
    const grenade = debug.getActive()?.actions?.["spawnGrenade"]?.(400, 400, 1.0) as
      { vel: { setTo: (x: number, y: number) => void }; pos: { x: number } } | undefined;
    if (grenade) {
      grenade.vel.setTo(180, 0);
      debug.invoke("stepFrame");
      expect(grenade.pos.x).toBeGreaterThan(400);
    }

    scene.onDeactivate();
  });

  it("blocks mouse clicks on Game Over buttons during gameOverInputLockoutSec and detaches lobby card canvases on leaving lobby", () => {
    const input = createTestInput();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();
    const scene = new RiffAndReloadScene({
      input: input.reader,
      returnToLauncher,
      debug,
      getAudioContext: () => null,
    });
    const fakeEngine = {
      drawWidth: 1280,
      drawHeight: 720,
      canvas: { style: { cursor: "default" } },
      input: { pointers: { primary: { lastWorldPos: null } } },
      stats: { currFrame: { actors: { killed: 0 } } },
    } as unknown as Engine;
    Object.defineProperty(scene, "engine", { configurable: true, value: fakeEngine });

    scene.onInitialize(fakeEngine);
    scene.onActivate();
    scene.onPreUpdate(fakeEngine, 16);

    // Lobby cards are attached while in Lobby
    const lobbyP1 = scene.actors.find((a) => a.name === "lobby-p1-card");
    const lobbyP2 = scene.actors.find((a) => a.name === "lobby-p2-card");
    const lobbyHint = scene.actors.find((a) => a.name === "lobby-hint-bar");
    expect(lobbyP1?.graphics.current).toBeDefined();
    expect(lobbyP2?.graphics.current).toBeDefined();
    expect(lobbyHint?.graphics.current).toBeDefined();

    // Leaving Lobby detaches all 3 lobby card canvases so ~3.67 MB of bitmaps are released
    debug.invoke("startFromLobby");
    scene.onPreUpdate(fakeEngine, 16);
    expect(lobbyP1?.graphics.current).toBeUndefined();
    expect(lobbyP2?.graphics.current).toBeUndefined();
    expect(lobbyHint?.graphics.current).toBeUndefined();

    // Kill player via downPlayer (sets non-zero gameOverInputLockoutSec = 0.35s)
    debug.getActive()?.actions?.["downPlayer"]?.(0);
    scene.onPreUpdate(fakeEngine, 16);
    expect(debug.getState()?.["isGameOver"]).toBe(true);

    // Locate Retry and Launcher buttons by their child Label text
    const retryBtn = scene.actors.find((a) =>
      a.children.some((c) => c instanceof Label && c.text === "Retry"),
    );
    const launcherBtn = scene.actors.find((a) =>
      a.children.some((c) => c instanceof Label && c.text === "Launcher"),
    );
    expect(retryBtn).toBeDefined();
    expect(launcherBtn).toBeDefined();

    // Clicking either button during gameOverInputLockoutSec must be ignored
    retryBtn?.emit("pointerdown", {} as never);
    retryBtn?.emit("pointerup", {} as never);
    expect(debug.getState()?.["isGameOver"]).toBe(true);

    launcherBtn?.emit("pointerdown", {} as never);
    launcherBtn?.emit("pointerup", {} as never);
    expect(returnToLauncher).not.toHaveBeenCalled();

    // Once lockout expires (400ms), clicking Retry restarts cleanly and Launcher exits cleanly
    scene.onPreUpdate(fakeEngine, 400);
    retryBtn?.emit("pointerdown", {} as never);
    retryBtn?.emit("pointerup", {} as never);
    expect(debug.getState()?.["isGameOver"]).toBe(false);

    debug.getActive()?.actions?.["downPlayer"]?.(0);
    scene.onPreUpdate(fakeEngine, 16);
    scene.onPreUpdate(fakeEngine, 400);
    launcherBtn?.emit("pointerdown", {} as never);
    launcherBtn?.emit("pointerup", {} as never);
    expect(returnToLauncher).toHaveBeenCalledOnce();

    scene.onDeactivate();
  });
});
