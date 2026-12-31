import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import type { Observer } from "@babylonjs/core/Misc/observable";
import type { Scene } from "@babylonjs/core/scene";
import { mountBabylonGame } from "../../shared/babylonHost.ts";
import {
  createBabylonStartupSession,
  nowPerfMs,
  resolveLoadingInputMode,
  type BabylonLoadingOverlayOptions,
} from "../../shared/babylonLoading.ts";
import type { InputSnapshot } from "../../shared/input.ts";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import type { StorageLike } from "../../shared/storage.ts";
import type { CustomGameContext, GameRuntimeHandle } from "../../shared/types.ts";
import {
  GAME_ID,
  GAME_TITLE,
  LEVEL_IDS,
  PLAYER_MAX_RAGE,
  WEAPON_IDS,
  type LevelId,
  type WeaponId,
} from "./config.ts";
import { BarHud, BarHudInputBridge, clampLookSensitivity, type BarHudSimOptions } from "./hud.ts";
import {
  BrawlSimulation,
  type BrawlStateSnapshot,
  type GameMode,
  type PauseOptionId,
  type RagePowerType,
  type SimEvent,
} from "./simulation.ts";
import { BarSoundEngine } from "./sound.ts";
import { BarWorldRenderer } from "./worldRenderer.ts";

const FIXED_STEP_SECONDS = 1 / 60;
const MAX_KILL_FEED_ENTRIES = 4;
const PAUSE_ROW_COUNT = 5; // 0: resume, 1: restart, 2: launcher, 3: audio-mute, 4: look-sensitivity
const PAUSE_OPTION_IDS: readonly PauseOptionId[] = ["resume", "restart", "launcher"];
const LOOK_SENSITIVITY_STEP = 0.25;
const FIGHTER_SPAWN_CHUNK_SIZE = 6;

const LOADING_OVERLAY_OPTIONS: BabylonLoadingOverlayOptions = {
  gameId: GAME_ID,
  eyebrow: "VOXEL MELEE BRAWLER • BIKER BAR",
  title: "PAINT THE BAR RED",
  subtitle: "Grab Anything · Break Everything · Survive the Brawl",
  initialStage: "ENTERING BIKER BAR",
  initialDetail: "Preparing 3D roadhouse scene...",
  theme: {
    background: "radial-gradient(ellipse at 50% 25%, #2b0b0e 0%, #10080a 58%, #070506 100%)",
    cardBackground: "rgba(20, 10, 12, 0.94)",
    cardBorder: "rgba(239, 68, 68, 0.55)",
    accentColor: "#ef4444",
    barGradient: "linear-gradient(90deg, #991b1b, #ef4444, #f59e0b)",
    titleColor: "#fff5f5",
    eyebrowColor: "#f59e0b",
    subtitleColor: "#fca5a5",
    stageColor: "#fef2f2",
    detailColor: "#d6a3a3",
    keycapBg: "rgba(239, 68, 68, 0.16)",
    keycapBorder: "rgba(239, 68, 68, 0.5)",
    titleShadow: "0 4px 24px rgba(239, 68, 68, 0.45)",
  },
};

export const MATCHED_SHOT_IDS = [
  "shot-01-biker-bar-brawl",
  "shot-02-biker-bar-backroom-gore",
  "shot-03-berserk-fists",
  "shot-04-disco-dancefloor",
  "shot-05-disco-smite-debris",
  "shot-06-prison-cafeteria-riot",
  "shot-07-first-person-slash",
] as const;

export type MatchedShotId = (typeof MATCHED_SHOT_IDS)[number];

export interface MountPaintTheBarRedOptions {
  readonly engineFactory?: (canvas: HTMLCanvasElement) => AbstractEngine;
  readonly modelLoader?: ModelContainerLoader;
  readonly storage?: StorageLike | null;
  readonly startInMenu?: boolean;
  readonly progressiveLoading?: boolean;
  readonly yieldFrame?: () => Promise<void>;
}

interface SpatialAudioHost {
  isMuted(): boolean;
  setListenerPose?(x: number, y: number, z: number, yaw: number): void;
  preload?(): void;
}

function preloadSoundHost(host: SpatialAudioHost): void {
  host.preload?.();
}

function syncSoundSpatialState(host: SpatialAudioHost, snap: BrawlStateSnapshot): void {
  host.setListenerPose?.(snap.x, snap.y, snap.z, snap.yaw);
}

function isWeaponId(value: unknown): value is WeaponId {
  return typeof value === "string" && (WEAPON_IDS as readonly string[]).includes(value);
}

function isLevelId(value: unknown): value is LevelId {
  return typeof value === "string" && (LEVEL_IDS as readonly string[]).includes(value);
}

function isGameMode(value: unknown): value is GameMode {
  return (
    value === "menu" ||
    value === "playing" ||
    value === "paused" ||
    value === "victory" ||
    value === "defeat"
  );
}

function isRagePowerType(value: unknown): value is RagePowerType {
  return value === "shockwave" || value === "berserk" || value === "smite";
}

function isMatchedShotId(value: unknown): value is MatchedShotId {
  return typeof value === "string" && (MATCHED_SHOT_IDS as readonly string[]).includes(value);
}

function exitPointerLockIfOwned(canvas: HTMLCanvasElement): void {
  if (typeof document === "undefined") {
    return;
  }
  try {
    if (document.pointerLockElement === canvas && typeof document.exitPointerLock === "function") {
      document.exitPointerLock();
    }
  } catch {
    // Ignore pointer lock release errors in headless contexts
  }
}

export function mountPaintTheBarRed(
  container: HTMLElement,
  context: CustomGameContext,
  options: MountPaintTheBarRedOptions = {},
): GameRuntimeHandle {
  return mountBabylonGame(container, context, {
    gameId: GAME_ID,
    clearColor: new Color4(0.08, 0.06, 0.06, 1),
    // The scene renders into an HDR DefaultRenderingPipeline, so a 4x MSAA default backbuffer is unused.
    antialias: false,
    engineFactory: options.engineFactory,
    setup({ scene, canvas, fittedWidth, fittedHeight }) {
      let returnedToLauncher = false;
      const startup = createBabylonStartupSession({
        scene,
        container,
        overlay: {
          ...LOADING_OVERLAY_OPTIONS,
          initialWidth: fittedWidth,
          initialHeight: fittedHeight,
          visibleInitially: true,
        },
        progressiveLoading: options.progressiveLoading,
        yieldFrame: options.yieldFrame,
        isContextCancelled: () => returnedToLauncher,
      });
      const sim = new BrawlSimulation(options.startInMenu ?? true, options.storage);
      const renderer = new BarWorldRenderer(scene, sim, {
        ...(options.modelLoader ? { modelLoader: options.modelLoader } : {}),
        deferBuild: startup.progressive,
      });
      startup.mute(renderer.getCamera());
      const sound = new BarSoundEngine(context.getAudioContext);
      preloadSoundHost(sound);

      let debugPanelOpen = false;
      let debugInputModeOverride: "xbox" | "keyboard-mouse" | null = null;
      let hudHiddenForCapture = false;
      let pauseFocusIndex = 0;
      let pauseLocalGuardFrames = 0;
      let lastObservedMode: GameMode = sim.mode;
      let wasPointerLocked =
        typeof document !== "undefined" && document.pointerLockElement === canvas;
      let intentionalPointerUnlock = false;
      let pointerLockBlocked = false;
      let lastKillFeedRevision = sim.worldRevision;
      const killFeed: string[] = [];

      // Active CPU frame timing hooks for Measured Performance Gate
      let lastSimMs = 0;
      let lastRenderMs = 0;
      let renderStartMs = 0;
      const beforeRenderObserver: Observer<Scene> = scene.onBeforeRenderObservable.add(() => {
        renderStartMs = nowPerfMs();
      });
      const afterRenderObserver: Observer<Scene> = scene.onAfterRenderObservable.add(() => {
        if (renderStartMs > 0) {
          lastRenderMs = Math.max(0, nowPerfMs() - renderStartMs);
        }
      });

      const isPointerLocked = (): boolean =>
        typeof document !== "undefined" && document.pointerLockElement === canvas;

      const isXboxControlsActive = (): boolean =>
        resolveLoadingInputMode(context.input, debugInputModeOverride) === "xbox";

      const releasePointerLock = (): void => {
        if (isPointerLocked()) {
          intentionalPointerUnlock = true;
          exitPointerLockIfOwned(canvas);
        }
      };

      const requestCanvasPointerLock = (): void => {
        if (startup.isLoading() || sim.mode !== "playing" || debugPanelOpen) {
          return;
        }
        if (
          typeof document !== "undefined" &&
          document.pointerLockElement !== canvas &&
          typeof canvas.requestPointerLock === "function"
        ) {
          if (!pointerLockBlocked) {
            sim.attackLockUntilRelease = true;
            sim.isChargingAttack = false;
            sim.heavyChargeSec = 0;
          }
          try {
            const result: unknown = canvas.requestPointerLock();
            if (result && typeof (result as Promise<void>).then === "function") {
              void (result as Promise<void>).then(
                () => {
                  pointerLockBlocked = false;
                },
                () => {
                  pointerLockBlocked = true;
                  sim.attackLockUntilRelease = false;
                },
              );
            }
          } catch {
            // Headless, WebView2-blocked, or post-Escape cooldown pointer lock rejection
            pointerLockBlocked = true;
            sim.attackLockUntilRelease = false;
          }
        }
      };

      const triggerReturnToLauncher = (): void => {
        if (returnedToLauncher) {
          return;
        }
        returnedToLauncher = true;
        startup.abort();
        releasePointerLock();
        context.returnToLauncher();
      };

      const pushKillFeed = (entry: string): void => {
        killFeed.push(entry);
        if (killFeed.length > MAX_KILL_FEED_ENTRIES) {
          killFeed.splice(0, killFeed.length - MAX_KILL_FEED_ENTRIES);
        }
      };

      const findPatronName = (id: string): string => {
        const found = sim.patrons.find((p) => p.id === id);
        return found ? found.name.toUpperCase() : "BRAWLER";
      };

      const dispatchAudioRumbleAndFeed = (events: readonly SimEvent[]): void => {
        if (events.length === 0) {
          return;
        }
        sound.handleEvents(events);

        for (const ev of events) {
          switch (ev.type) {
            case "brawlStarted":
              pushKillFeed(`${sim.level.brawlBadgeLabel} IGNITED!`);
              context.input.rumble?.({
                durationMs: 240,
                weakMagnitude: 0.55,
                strongMagnitude: 0.72,
              });
              break;
            case "bossEntered":
              pushKillFeed(`${sim.level.bossName.toUpperCase()} ENTERED THE BRAWL!`);
              context.input.rumble?.({
                durationMs: 280,
                weakMagnitude: 0.6,
                strongMagnitude: 0.82,
              });
              break;
            case "bossPhaseChange":
              pushKillFeed(`${sim.level.bossName.toUpperCase()} PHASE ${String(ev.phase)}!`);
              context.input.rumble?.({
                durationMs: 260,
                weakMagnitude: 0.75,
                strongMagnitude: 0.88,
              });
              break;
            case "hit":
              if (ev.byPlayer) {
                context.input.rumble?.({
                  durationMs: ev.ko ? 200 : ev.heavy || ev.headshot ? 150 : 95,
                  weakMagnitude: ev.ko ? 0.82 : ev.heavy || ev.headshot ? 0.65 : 0.42,
                  strongMagnitude: ev.ko ? 0.78 : ev.heavy || ev.headshot ? 0.55 : 0.28,
                });
              }
              break;
            case "dismember":
              pushKillFeed(ev.limb === "head" ? "DECAPITATION!" : "LIMB SEVERED!");
              context.input.rumble?.({
                durationMs: 210,
                weakMagnitude: 0.85,
                strongMagnitude: 0.76,
              });
              break;
            case "gunshot":
              if (ev.byPlayer) {
                const isShotgun = ev.weaponId === "shotgun";
                context.input.rumble?.({
                  durationMs: isShotgun ? 210 : 110,
                  weakMagnitude: isShotgun ? 0.78 : 0.48,
                  strongMagnitude: isShotgun ? 0.95 : 0.52,
                });
              }
              break;
            case "kick":
              context.input.rumble?.({
                durationMs: ev.isKoKick ? 165 : 115,
                weakMagnitude: ev.isKoKick ? 0.62 : 0.42,
                strongMagnitude: ev.isKoKick ? 0.74 : 0.48,
              });
              break;
            case "parry":
              pushKillFeed(`PARRIED ${findPatronName(ev.attackerId)}!`);
              context.input.rumble?.({
                durationMs: 165,
                weakMagnitude: 0.85,
                strongMagnitude: 0.45,
              });
              break;
            case "guardBreak":
              pushKillFeed("GUARD BROKEN!");
              context.input.rumble?.({
                durationMs: 200,
                weakMagnitude: 0.68,
                strongMagnitude: 0.82,
              });
              break;
            case "playerHurt":
              context.input.rumble?.({
                durationMs: ev.blocked ? 95 : 190,
                weakMagnitude: ev.blocked ? 0.4 : 0.72,
                strongMagnitude: ev.blocked ? 0.35 : 0.85,
              });
              break;
            case "enemyKo": {
              const name = findPatronName(ev.targetId);
              if (ev.decapitated) {
                pushKillFeed(`DECAPITATED ${name}!`);
              } else {
                pushKillFeed(ev.byPlayer ? `KO'D ${name}` : `${name} KNOCKED OUT`);
              }
              if (ev.byPlayer) {
                const isBoss = ev.archetype === "boss";
                context.input.rumble?.({
                  durationMs: isBoss ? 320 : 200,
                  weakMagnitude: isBoss ? 0.9 : 0.72,
                  strongMagnitude: isBoss ? 1.0 : 0.78,
                });
              }
              break;
            }
            case "shockwave":
              pushKillFeed("CRIMSON SHOCKWAVE!");
              context.input.rumble?.({
                durationMs: 280,
                weakMagnitude: 0.85,
                strongMagnitude: 0.95,
              });
              break;
            case "berserkStart":
              pushKillFeed("BERSERK UNLEASHED!");
              context.input.rumble?.({
                durationMs: 340,
                weakMagnitude: 0.75,
                strongMagnitude: 0.95,
              });
              break;
            case "smiteAimStart":
              pushKillFeed("SMITE LOCKED!");
              context.input.rumble?.({
                durationMs: 140,
                weakMagnitude: 0.72,
                strongMagnitude: 0.35,
              });
              break;
            case "smiteStrike":
              pushKillFeed("SMITE OBLITERATION!");
              context.input.rumble?.({
                durationMs: 360,
                weakMagnitude: 0.95,
                strongMagnitude: 1.0,
              });
              break;
            case "propBreak":
              context.input.rumble?.({
                durationMs: 115,
                weakMagnitude: 0.52,
                strongMagnitude: 0.38,
              });
              break;
            case "weaponBreak":
              if (ev.material === "glass") {
                pushKillFeed("BOTTLE SHATTERED!");
              } else if (ev.material === "wood") {
                pushKillFeed("WEAPON SPLINTERED!");
              } else if (ev.material === "metal") {
                pushKillFeed("BLADE SHATTERED!");
              }
              context.input.rumble?.({
                durationMs: 150,
                weakMagnitude: 0.78,
                strongMagnitude: 0.42,
              });
              break;
            case "victory":
              context.input.rumble?.({
                durationMs: 320,
                weakMagnitude: 0.55,
                strongMagnitude: 0.75,
              });
              break;
            case "defeat":
              context.input.rumble?.({
                durationMs: 260,
                weakMagnitude: 0.4,
                strongMagnitude: 0.8,
              });
              break;
            default:
              break;
          }
        }
      };

      const toggleAudioMute = (syncNow = true): void => {
        sound.unlock();
        sound.setMuted(!sound.isMuted());
        if (!sound.isMuted()) {
          sound.handleEvent({ type: "uiConfirm" });
        }
        if (syncNow) {
          flushPendingAndSync(0);
        }
      };

      const setLookSensitivityValue = (nextSensitivity: number): void => {
        const clamped = clampLookSensitivity(nextSensitivity);
        if (Math.abs(clamped - sim.lookSensitivity) > 0.001) {
          sim.setLookSensitivity(clamped);
          sound.handleEvent({ type: "uiMove" });
        }
        flushPendingAndSync(0);
      };

      const hud = new BarHud(container, {
        onSelectMenuOption: (option) => {
          if (startup.isLoading()) return;
          sound.unlock();
          sim.activateMenuOption(option);
          flushPendingAndSync(0);
        },
        onHoverMenuOption: (index) => {
          if (startup.isLoading()) return;
          sim.setMenuSelectedIndex(index);
          flushPendingAndSync(0);
        },
        onSelectLevel: (levelId) => {
          if (startup.isLoading()) return;
          sound.unlock();
          const prevLevel = sim.levelId;
          sim.selectLevel(levelId, true);
          if (sim.levelId === prevLevel) {
            sound.handleEvent({ type: "uiMove" });
          }
          flushPendingAndSync(0);
        },
        onSelectPauseOption: (option) => {
          if (startup.isLoading()) return;
          sound.unlock();
          sim.activatePauseOption(option);
          flushPendingAndSync(0);
        },
        onHoverPauseOption: (index) => {
          if (startup.isLoading()) return;
          const clamped = Math.max(0, Math.min(PAUSE_ROW_COUNT - 1, index));
          if (clamped !== pauseFocusIndex) {
            pauseFocusIndex = clamped;
            if (clamped < PAUSE_OPTION_IDS.length) {
              sim.setPauseSelectedIndex(clamped);
            } else {
              sound.handleEvent({ type: "uiMove" });
            }
          }
          flushPendingAndSync(0);
        },
        onToggleMute: () => {
          if (startup.isLoading()) return;
          toggleAudioMute();
        },
        onChangeSensitivity: (next) => {
          if (startup.isLoading()) return;
          sound.unlock();
          setLookSensitivityValue(next);
        },
        onSelectEndOption: (option) => {
          if (startup.isLoading()) return;
          sound.unlock();
          sim.activateEndOption(option);
          flushPendingAndSync(0);
        },
        onHoverEndOption: (index) => {
          if (startup.isLoading()) return;
          sim.setEndSelectedIndex(index);
          flushPendingAndSync(0);
        },
        onPointerLockMouseDown: () => {
          if (startup.isLoading()) return;
          sound.unlock();
          sim.attackLockUntilRelease = true;
          sim.isChargingAttack = false;
          sim.heavyChargeSec = 0;
        },
        onPointerLockRequest: () => {
          if (startup.isLoading()) return;
          sound.unlock();
          requestCanvasPointerLock();
        },
      });
      hud.resize(fittedWidth, fittedHeight);

      const hudInputBridge = new BarHudInputBridge();
      const hudOptions: BarHudSimOptions = {
        snapshot: undefined,
        useXboxControls: false,
        gamepadConnected: false,
        pointerLocked: false,
        killFeed,
        pauseFocusIndex: 0,
        audioMuted: false,
        lookSensitivity: sim.lookSensitivity,
        hiddenForCapture: false,
      };

      const updateHudNow = (simSnapshot?: BrawlStateSnapshot): void => {
        const snap = context.input.getSnapshot();
        hudOptions.snapshot = simSnapshot;
        hudOptions.useXboxControls = isXboxControlsActive();
        hudOptions.gamepadConnected = snap.gamepadConnected;
        hudOptions.pointerLocked = isPointerLocked();
        hudOptions.pauseFocusIndex = pauseFocusIndex;
        hudOptions.audioMuted = sound.isMuted();
        hudOptions.lookSensitivity = sim.lookSensitivity;
        hudOptions.hiddenForCapture = hudHiddenForCapture;
        hud.update(hudInputBridge.build(sim, hudOptions));
      };

      const flushPendingAndSync = (dtSeconds = 0, extraEvents: readonly SimEvent[] = []): void => {
        if (startup.isLoading()) {
          return;
        }
        if (sim.returnToLauncherRequested) {
          triggerReturnToLauncher();
          return;
        }
        if (sim.mode !== "playing") {
          releasePointerLock();
        }
        if (sim.mode === "paused" && lastObservedMode !== "paused") {
          pauseFocusIndex = sim.pauseSelectedIndex;
        }
        lastObservedMode = sim.mode;

        if (sim.worldRevision !== lastKillFeedRevision) {
          lastKillFeedRevision = sim.worldRevision;
          killFeed.length = 0;
        }

        const snap = sim.getStateSnapshot();
        const isPaused = sim.mode === "paused";
        const musicActive = sim.mode === "playing" && !sim.isSimulationFrozen();
        sound.setMusicState(
          musicActive,
          sim.brawlActive,
          sim.berserkTimer > 0,
          snap.levelMusicTheme,
          isPaused,
        );
        syncSoundSpatialState(sound, snap);

        const simEvents = sim.consumeEvents();
        const events = extraEvents.length > 0 ? [...simEvents, ...extraEvents] : simEvents;
        if (events.length > 0) {
          dispatchAudioRumbleAndFeed(events);
        }

        renderer.sync(snap, events, dtSeconds);
        updateHudNow(snap);
      };

      const handlePausedNavigation = (snap: InputSnapshot): void => {
        if (pauseLocalGuardFrames > 0) {
          pauseLocalGuardFrames -= 1;
          return;
        }
        // Strict pause-before-cancel priority
        if (snap.justPressed.pause) {
          sim.setPaused(false);
          return;
        }
        if (snap.justPressed.cancel) {
          sim.setPaused(false);
          return;
        }
        if (snap.justPressed.up || snap.justPressed.dpadUp) {
          pauseFocusIndex = (pauseFocusIndex - 1 + PAUSE_ROW_COUNT) % PAUSE_ROW_COUNT;
          if (pauseFocusIndex < PAUSE_OPTION_IDS.length) {
            sim.setPauseSelectedIndex(pauseFocusIndex);
          } else {
            sound.handleEvent({ type: "uiMove" });
          }
          return;
        }
        if (snap.justPressed.down || snap.justPressed.dpadDown) {
          pauseFocusIndex = (pauseFocusIndex + 1) % PAUSE_ROW_COUNT;
          if (pauseFocusIndex < PAUSE_OPTION_IDS.length) {
            sim.setPauseSelectedIndex(pauseFocusIndex);
          } else {
            sound.handleEvent({ type: "uiMove" });
          }
          return;
        }
        if (pauseFocusIndex === 3) {
          if (
            snap.justPressed.confirm ||
            snap.justPressed.left ||
            snap.justPressed.right ||
            snap.justPressed.dpadLeft ||
            snap.justPressed.dpadRight
          ) {
            toggleAudioMute(false);
          }
          return;
        }
        if (pauseFocusIndex === 4) {
          if (snap.justPressed.left || snap.justPressed.dpadLeft || snap.justPressed.bumperLeft) {
            sim.setLookSensitivity(
              clampLookSensitivity(sim.lookSensitivity - LOOK_SENSITIVITY_STEP),
            );
            sound.handleEvent({ type: "uiMove" });
          } else if (
            snap.justPressed.right ||
            snap.justPressed.dpadRight ||
            snap.justPressed.bumperRight
          ) {
            sim.setLookSensitivity(
              clampLookSensitivity(sim.lookSensitivity + LOOK_SENSITIVITY_STEP),
            );
            sound.handleEvent({ type: "uiMove" });
          } else if (snap.justPressed.confirm) {
            const next =
              sim.lookSensitivity >= 1.99
                ? 0.5
                : clampLookSensitivity(sim.lookSensitivity + LOOK_SENSITIVITY_STEP);
            sim.setLookSensitivity(next);
            sound.handleEvent({ type: "uiMove" });
          }
          return;
        }
        if (snap.justPressed.confirm) {
          const opt = PAUSE_OPTION_IDS[pauseFocusIndex] ?? "resume";
          sim.activatePauseOption(opt);
        }
      };

      const handleCanvasMouseDown = (event: MouseEvent): void => {
        if (startup.isLoading() || event.button !== 0 || sim.mode !== "playing" || debugPanelOpen) {
          return;
        }
        sound.unlock();
        if (
          !pointerLockBlocked &&
          typeof document !== "undefined" &&
          document.pointerLockElement !== canvas &&
          typeof canvas.requestPointerLock === "function"
        ) {
          sim.attackLockUntilRelease = true;
          sim.isChargingAttack = false;
          sim.heavyChargeSec = 0;
        }
      };

      const handleCanvasClick = (): void => {
        if (startup.isLoading() || sim.mode !== "playing" || debugPanelOpen) {
          return;
        }
        sound.unlock();
        requestCanvasPointerLock();
      };

      const handlePointerLockError = (): void => {
        pointerLockBlocked = true;
        sim.attackLockUntilRelease = false;
      };

      const handlePointerLockChange = (): void => {
        const locked = isPointerLocked();
        if (wasPointerLocked && !locked) {
          const shouldIgnore =
            intentionalPointerUnlock ||
            debugPanelOpen ||
            sim.isSimulationFrozen() ||
            sim.mode !== "playing";
          intentionalPointerUnlock = false;
          if (!shouldIgnore) {
            sim.setPaused(true, true);
            pauseFocusIndex = 0;
            pauseLocalGuardFrames = 2;
            flushPendingAndSync(0);
          }
        } else if (locked) {
          intentionalPointerUnlock = false;
          pointerLockBlocked = false;
          updateHudNow();
        }
        wasPointerLocked = locked;
      };

      const handleDocumentMouseMove = (event: MouseEvent): void => {
        if (
          startup.isLoading() ||
          sim.mode !== "playing" ||
          sim.isSimulationFrozen() ||
          debugPanelOpen
        ) {
          return;
        }
        if (isPointerLocked()) {
          sim.applyMouseLook(event.movementX, event.movementY);
        }
      };

      if (typeof canvas.addEventListener === "function") {
        canvas.addEventListener("mousedown", handleCanvasMouseDown);
        canvas.addEventListener("click", handleCanvasClick);
      }
      if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
        document.addEventListener("pointerlockchange", handlePointerLockChange);
        document.addEventListener("pointerlockerror", handlePointerLockError);
        document.addEventListener("mousemove", handleDocumentMouseMove);
      }

      const stepFrame = (dtSeconds: number): void => {
        const t0 = nowPerfMs();
        if (
          startup.tickLoading(context.input, {
            debugPaused: debugPanelOpen || sim.debugPanelPaused,
            debugInputModeOverride,
            onCancel: triggerReturnToLauncher,
          })
        ) {
          lastSimMs = Math.max(0, nowPerfMs() - t0);
          return;
        }
        if (startup.consumePostLoadGuard()) {
          const renderDt = sim.mode === "paused" || sim.isSimulationFrozen() ? 0 : dtSeconds;
          flushPendingAndSync(renderDt);
          lastSimMs = Math.max(0, nowPerfMs() - t0);
          return;
        }
        const snap = context.input.getSnapshot();
        if (
          snap.justPressed.confirm ||
          snap.justPressed.triggerRight ||
          snap.justPressed.actionPrimary
        ) {
          sound.unlock();
        }
        if (!sim.debugPanelPaused) {
          if (sim.mode === "paused") {
            handlePausedNavigation(snap);
          } else {
            const effectiveDt = sim.isSimulationFrozen() ? 0 : dtSeconds;
            sim.update(effectiveDt, snap);
          }
        }
        const renderDt = sim.mode === "paused" || sim.isSimulationFrozen() ? 0 : dtSeconds;
        flushPendingAndSync(renderDt);
        lastSimMs = Math.max(0, nowPerfMs() - t0);
      };

      const setDebugPanelPaused = (paused: boolean): void => {
        debugPanelOpen = paused;
        sim.debugPanelPaused = paused;
        if (paused) {
          releasePointerLock();
        }
        updateHudNow();
      };

      const setSwingProgressImmediate = (progress: number): void => {
        const clamped = Math.max(0, Math.min(1, progress));
        if (clamped <= 0 || clamped >= 1) {
          sim.swingTimer = 0;
        } else {
          if (sim.swingDuration <= 0) {
            sim.swingDuration = 0.38;
          }
          sim.swingTimer = (1 - clamped) * sim.swingDuration;
        }
      };

      const captureMatchedShot = (shotId: MatchedShotId): boolean => {
        hudHiddenForCapture = true;
        sim.frozen = true;

        switch (shotId) {
          case "shot-01-biker-bar-brawl": {
            sim.selectLevel("biker-bar", false);
            sim.setPlayerPose(-0.6, 0, -5.2, 0.14, -0.04);
            sim.equipWeapon("broken-bottle");
            sim.spawnTestChaos(6);
            // Break two foreground chairs/stools for overturned roadhouse wreckage
            let brokenCount = 0;
            for (const prop of sim.destructibleProps) {
              if (!prop.broken && Math.hypot(prop.x - -0.4, prop.z - -2.6) < 4.5) {
                prop.broken = true;
                prop.hp = 0;
                brokenCount += 1;
                if (brokenCount >= 2) break;
              }
            }
            // Position unarmed wounded foreground biker facing player with carved jaw gore
            // (exclude armed bartender so no held bat hovers vertically across the face)
            const fgBiker =
              sim.patrons.find(
                (p) => p.state !== "downed" && p.archetype === "biker" && p.weaponId === "fists",
              ) ??
              sim.patrons.find(
                (p) =>
                  p.state !== "downed" && p.archetype !== "boss" && p.archetype !== "bartender",
              ) ??
              sim.patrons[0];
            if (fgBiker) {
              fgBiker.weaponId = "fists";
              fgBiker.x = -0.2;
              fgBiker.y = 0;
              fgBiker.z = -2.7;
              fgBiker.yaw = Math.atan2(-0.6 - -0.2, -5.2 - -2.7);
              fgBiker.state = "staggered";
              fgBiker.stateTimer = 0.7;
              fgBiker.face = "wince";
              fgBiker.zoneHits.head = 3;
              fgBiker.jawCarved = true;
              fgBiker.bloodLevel = 0.8;
              fgBiker.hp = Math.max(15, Math.round(fgBiker.maxHp * 0.35));
            }
            sim.weaponBloodLevel = 0.65;
            sim.clearToast();
            flushPendingAndSync(0.05);
            return true;
          }

          case "shot-02-biker-bar-backroom-gore": {
            sim.selectLevel("biker-bar", false);
            sim.setPlayerPose(-0.3, 0, 10.2, 0.04, -0.04);
            sim.equipWeapon("baseball-bat");
            sim.triggerBrawl();
            flushPendingAndSync(0);

            const chef = sim.patrons.find(
              (p) => p.archetype === "bartender" || p.name.toLowerCase().includes("chef"),
            );
            const nonBoss = sim.patrons.filter((p) => p.archetype !== "boss" && p !== chef);
            const targetBiker = nonBoss[0];
            if (chef) {
              chef.x = -1.75;
              chef.y = 0;
              chef.z = 12.25;
              chef.yaw = Math.atan2(-0.3 - -1.75, 10.2 - 12.25);
              chef.state = "chase";
              chef.face = "angry";
              chef.bloodLevel = 0.45;
            }
            if (targetBiker) {
              targetBiker.x = -0.18;
              targetBiker.y = 0;
              targetBiker.z = 11.95;
              targetBiker.yaw = Math.atan2(-0.3 - -0.18, 10.2 - 11.95);
              targetBiker.state = "staggered";
              targetBiker.stateTimer = 0.8;
              targetBiker.face = "wince";
              targetBiker.zoneHits.head = 4;
              targetBiker.jawCarved = true;
              targetBiker.torsoCarved = true;
              targetBiker.severedRightArm = true;
              targetBiker.bloodLevel = 0.95;
              targetBiker.hp = Math.max(12, Math.round(targetBiker.maxHp * 0.2));
            }
            // Frame raised baseball bat on right foreground (ref-03) leaving carved jaw/flesh unobstructed
            sim.triggerMeleeSwing(true);
            setSwingProgressImmediate(0.18);
            sim.weaponBloodLevel = 0.88;
            sim.clearToast();

            const goreEvents: SimEvent[] = [
              {
                type: "bloodBurst",
                x: -0.18,
                y: 1.56,
                z: 11.95,
                dirX: 0.08,
                dirZ: 0.99,
                count: 52,
                heavy: true,
                sharp: false,
              },
              {
                type: "bloodSplatter",
                x: -0.15,
                y: 0.01,
                z: 11.5,
                normalX: 0,
                normalY: 1,
                normalZ: 0,
                scale: 1.25,
                count: 8,
                dirX: 0.05,
                dirZ: 1,
              },
              {
                type: "bloodSplatter",
                x: -0.4,
                y: 0.01,
                z: 12.6,
                normalX: 0,
                normalY: 1,
                normalZ: 0,
                scale: 1.15,
                count: 6,
                dirX: -0.1,
                dirZ: 0.9,
              },
              {
                type: "bloodSplatter",
                x: -0.85,
                y: 1.48,
                z: 14.92,
                normalX: 0,
                normalY: 0,
                normalZ: -1,
                scale: 0.92,
                count: 6,
              },
              {
                type: "bloodSplatter",
                x: 0.65,
                y: 1.38,
                z: 14.92,
                normalX: 0,
                normalY: 0,
                normalZ: -1,
                scale: 0.88,
                count: 6,
              },
            ];
            flushPendingAndSync(0.04, goreEvents);
            return true;
          }

          case "shot-03-berserk-fists": {
            sim.selectLevel("biker-bar", false);
            // Frame the main Biker Bar roadhouse hall (Island Bar canopy left, emerald pool lamps
            // & mezzanine rafters ahead) with brawlers illuminated directly by the molten fists
            sim.setPlayerPose(-1.7, 0, -3.1, 0.1, -0.02);
            sim.equipWeapon("fists");
            sim.triggerBrawl();
            sim.triggerPower("berserk", true);
            flushPendingAndSync(0);

            const hallBrawlers = sim.patrons.filter(
              (p) => p.state !== "downed" && p.archetype !== "boss" && p.archetype !== "bartender",
            );
            const brawlerA = hallBrawlers[0];
            if (brawlerA) {
              brawlerA.weaponId = "fists";
              brawlerA.x = -1.0;
              brawlerA.y = 0;
              brawlerA.z = -0.75;
              brawlerA.yaw = Math.atan2(-1.7 - -1.0, -3.1 - -0.75);
              brawlerA.state = "windup";
              brawlerA.face = "angry";
              brawlerA.bloodLevel = 0.55;
            }
            const brawlerB = hallBrawlers[1];
            if (brawlerB) {
              brawlerB.weaponId = "fists";
              brawlerB.x = -2.35;
              brawlerB.y = 0;
              brawlerB.z = -0.95;
              brawlerB.yaw = Math.atan2(-1.7 - -2.35, -3.1 - -0.95);
              brawlerB.state = "chase";
              brawlerB.face = "angry";
              brawlerB.bloodLevel = 0.4;
            }

            // Step Berserk flame emitters so 24+ molten flame cubes billow around knuckles
            for (let i = 0; i < 10; i += 1) {
              sim.berserkTimer = 5.5;
              flushPendingAndSync(0.05);
            }
            sim.triggerMeleeSwing(false);
            sim.swingComboStep = 0; // Left molten punch extended center-left (ref-06)
            setSwingProgressImmediate(0.38);
            sim.clearToast();
            flushPendingAndSync(0.01, [
              {
                type: "bloodSplatter",
                x: -1.15,
                y: 0.01,
                z: -1.15,
                normalX: 0,
                normalY: 1,
                normalZ: 0,
                scale: 1.05,
                count: 5,
              },
              {
                type: "bloodSplatter",
                x: -0.55,
                y: 0.01,
                z: -0.2,
                normalX: 0,
                normalY: 1,
                normalZ: 0,
                scale: 0.95,
                count: 4,
              },
            ]);
            return true;
          }

          case "shot-04-disco-dancefloor": {
            sim.selectLevel("disco", false);
            sim.resetRun(false);
            sim.setPlayerPose(-4.2, 0, -6.4, 0.42, 0.05);
            sim.equipWeapon("fists");
            sim.clearToast();
            flushPendingAndSync(0.14);
            return true;
          }

          case "shot-05-disco-smite-debris": {
            sim.selectLevel("disco", false);
            sim.setPlayerPose(-3.6, 0, -5.8, 0.36, 0.02);
            sim.spawnTestChaos(5);
            // Frame a live foreground dancer on the right edge matching ref-10
            const fgDancer = sim.patrons.find(
              (p) => p.state !== "downed" && p.archetype !== "boss",
            );
            if (fgDancer) {
              fgDancer.x = -1.65;
              fgDancer.y = 0;
              fgDancer.z = -3.7;
              fgDancer.yaw = Math.atan2(-3.6 - -1.65, -5.8 - -3.7);
              fgDancer.state = "chase";
              fgDancer.face = "angry";
            }
            sim.clearToast();
            flushPendingAndSync(0);
            renderer.triggerSmiteVisual(-1.6, 0, -0.8, 2.8);
            renderer.setSmiteVisualProgress(0.18);
            return true;
          }

          case "shot-06-prison-cafeteria-riot": {
            sim.selectLevel("prison", false);
            sim.setPlayerPose(4.6, 3.2, -7.8, -0.46, -0.34);
            sim.spawnTestChaos(6);
            // Stage inmates and slate-blue guard colliding near the yellow line at (0.5, 0, -1.5)
            const guard = sim.patrons.find((p) => p.state !== "downed" && p.faction === "guard");
            const inmates = sim.patrons.filter(
              (p) => p.state !== "downed" && p.faction !== "guard" && p.archetype !== "boss",
            );
            if (guard) {
              guard.x = 1.05;
              guard.y = 0;
              guard.z = -1.45;
              guard.yaw = -Math.PI * 0.5;
              guard.state = "windup";
              guard.face = "angry";
            }
            const firstInmate = inmates[0];
            if (firstInmate) {
              firstInmate.x = -0.1;
              firstInmate.y = 0;
              firstInmate.z = -1.55;
              firstInmate.yaw = Math.PI * 0.5;
              firstInmate.state = "chase";
              firstInmate.face = "angry";
            }
            const secondInmate = inmates[1];
            if (secondInmate) {
              secondInmate.x = 0.55;
              secondInmate.y = 0;
              secondInmate.z = -2.4;
              secondInmate.yaw = 0;
              secondInmate.state = "chase";
              secondInmate.face = "angry";
            }
            sim.clearToast();
            flushPendingAndSync(0);
            renderer.triggerSmiteVisual(0.5, 0, -1.5, 2.0);
            renderer.setSmiteVisualProgress(0.32);
            return true;
          }

          case "shot-07-first-person-slash": {
            sim.selectLevel("biker-bar", false);
            // Frame open roadhouse aisle beside the Island Bar (off the counter) with an unarmed
            // biker target so no held bat hovers beside the machete blade
            sim.setPlayerPose(-1.6, 0, -2.4, -0.26, -0.02);
            sim.equipWeapon("machete");
            sim.triggerBrawl();
            flushPendingAndSync(0);

            const slashTarget =
              sim.patrons.find(
                (p) => p.state !== "downed" && p.archetype === "biker" && p.weaponId === "fists",
              ) ??
              sim.patrons.find(
                (p) =>
                  p.state !== "downed" && p.archetype !== "boss" && p.archetype !== "bartender",
              ) ??
              sim.patrons[0];
            if (slashTarget) {
              slashTarget.weaponId = "fists";
              slashTarget.x = -1.95;
              slashTarget.y = 0;
              slashTarget.z = -1.07;
              slashTarget.yaw = Math.atan2(-1.6 - -1.95, -2.4 - -1.07);
              slashTarget.state = "staggered";
              slashTarget.stateTimer = 0.7;
              slashTarget.face = "wince";
              slashTarget.zoneHits.head = 4;
              slashTarget.jawCarved = true;
              slashTarget.torsoCarved = true;
              slashTarget.bloodLevel = 0.88;
            }
            // Mid-slash pose frames the gleaming machete slicing cleanly below the carved voxel jaw (ref-08)
            sim.triggerMeleeSwing(true);
            setSwingProgressImmediate(0.36);
            sim.weaponBloodLevel = 0.88;
            sim.clearToast();

            const slashEvents: SimEvent[] = [
              {
                type: "bloodBurst",
                x: -1.95,
                y: 1.5,
                z: -1.07,
                dirX: -0.26,
                dirZ: 0.96,
                count: 34,
                heavy: true,
                sharp: true,
              },
              {
                type: "bloodSplatter",
                x: -1.9,
                y: 0.01,
                z: -1.2,
                normalX: 0,
                normalY: 1,
                normalZ: 0,
                scale: 1.15,
                count: 6,
                dirX: -0.25,
                dirZ: 0.95,
              },
              {
                type: "bloodSplatter",
                x: -3.16,
                y: 0.85,
                z: -1.05,
                normalX: 1,
                normalY: 0,
                normalZ: 0,
                scale: 0.95,
                count: 7,
              },
            ];
            flushPendingAndSync(0.03, slashEvents);
            renderer.triggerSlashSparkVisual(-1.92, 1.48, -1.22);
            return true;
          }
        }
      };

      const setupHeaviestPerfScene = (): boolean => {
        hudHiddenForCapture = false;
        sim.selectLevel("biker-bar", false);
        sim.frozen = false;
        sim.setPlayerPose(-0.6, 0, -4.6, 0.1, -0.04);
        sim.equipWeapon("machete");
        sim.triggerBrawl();
        sim.activateBoss();
        sim.setRage(PLAYER_MAX_RAGE);
        sim.triggerPower("berserk", true);
        sim.spawnTestChaos(4);
        flushPendingAndSync(0.05);
        renderer.triggerSmiteVisual(0.2, 0, -0.5, 2.8);
        return true;
      };

      const getPerfStats = (): Record<string, unknown> => {
        const stats = renderer.getStats();
        return {
          ...stats,
          lastSimMs: Number(lastSimMs.toFixed(3)),
          lastRenderMs: Number(lastRenderMs.toFixed(3)),
          lastMainThreadMs: Number((lastSimMs + lastRenderMs).toFixed(3)),
        };
      };

      context.debug?.register({
        gameId: GAME_ID,
        title: GAME_TITLE,
        onPanelOpenChange(open: boolean) {
          setDebugPanelPaused(open);
        },
        controls: [
          {
            kind: "toggle",
            id: "freezeSim",
            label: "Freeze Simulation",
            get: () => sim.frozen,
            set: (value) => {
              sim.frozen = value;
              flushPendingAndSync(0);
            },
          },
          {
            kind: "toggle",
            id: "audioMuted",
            label: "Mute Audio",
            get: () => sound.isMuted(),
            set: (value) => {
              sound.setMuted(value);
              updateHudNow();
            },
          },
          {
            kind: "action",
            id: "stepFrame",
            label: "Step Frame",
            run: () => {
              const prevFrozen = sim.frozen;
              const prevDebugPaused = sim.debugPanelPaused;
              sim.frozen = false;
              sim.debugPanelPaused = false;
              stepFrame(FIXED_STEP_SECONDS);
              sim.frozen = prevFrozen;
              sim.debugPanelPaused = prevDebugPaused;
            },
          },
          {
            kind: "action",
            id: "selectLevelBikerBar",
            label: "Level: Biker Bar",
            run: () => {
              sim.selectLevel("biker-bar", sim.mode === "menu");
              flushPendingAndSync(0);
            },
          },
          {
            kind: "action",
            id: "selectLevelDisco",
            label: "Level: The Disco",
            run: () => {
              sim.selectLevel("disco", sim.mode === "menu");
              flushPendingAndSync(0);
            },
          },
          {
            kind: "action",
            id: "selectLevelPrison",
            label: "Level: The Prison",
            run: () => {
              sim.selectLevel("prison", sim.mode === "menu");
              flushPendingAndSync(0);
            },
          },
          {
            kind: "action",
            id: "startGame",
            label: "Start Brawl",
            run: () => {
              sim.startGame();
              flushPendingAndSync(0);
            },
          },
          {
            kind: "action",
            id: "triggerBrawl",
            label: "Trigger Bar Brawl",
            run: () => {
              if (sim.mode === "menu") {
                sim.startGame();
              }
              sim.triggerBrawl();
              flushPendingAndSync(0);
            },
          },
          {
            kind: "action",
            id: "spawnTestChaos",
            label: "Spawn Brawl Chaos",
            run: () => {
              sim.spawnTestChaos(4);
              flushPendingAndSync(0.05);
            },
          },
          {
            kind: "action",
            id: "triggerSwing",
            label: "Trigger Melee Swing",
            run: () => {
              sim.triggerMeleeSwing(false);
              flushPendingAndSync(0.06);
            },
          },
          {
            kind: "action",
            id: "triggerKick",
            label: "Trigger Front Kick",
            run: () => {
              sim.startFrontKick();
              flushPendingAndSync(0.06);
            },
          },
          {
            kind: "number",
            id: "setRage",
            label: "Rage Meter (0–150)",
            min: 0,
            max: PLAYER_MAX_RAGE,
            step: 5,
            presets: [0, 50, 100, 150],
            get: () => Math.round(sim.playerRage),
            set: (value) => {
              sim.setRage(value);
              flushPendingAndSync(0);
            },
          },
          {
            kind: "number",
            id: "lookSensitivity",
            label: "Look Sensitivity (0.5–2.0)",
            min: 0.5,
            max: 2.0,
            step: 0.25,
            presets: [0.5, 1.0, 1.5, 2.0],
            get: () => sim.lookSensitivity,
            set: (value) => {
              sim.setLookSensitivity(value);
              updateHudNow();
            },
          },
          {
            kind: "action",
            id: "triggerShockwave",
            label: "Trigger Shockwave",
            run: () => {
              sim.triggerPower("shockwave", true);
              flushPendingAndSync(0.05);
            },
          },
          {
            kind: "action",
            id: "triggerBerserk",
            label: "Trigger Berserk",
            run: () => {
              sim.triggerPower("berserk", true);
              flushPendingAndSync(0.05);
            },
          },
          {
            kind: "action",
            id: "triggerSmite",
            label: "Trigger Smite Aim",
            run: () => {
              sim.triggerPower("smite", true);
              flushPendingAndSync(0.05);
            },
          },
          {
            kind: "action",
            id: "activateBoss",
            label: "Activate Scenario Boss",
            run: () => {
              if (sim.mode === "menu") {
                sim.startGame();
              }
              sim.activateBoss();
              flushPendingAndSync(0);
            },
          },
          {
            kind: "action",
            id: "teleportMezzanine",
            label: "Teleport: Mezzanine / Catwalk",
            run: () => {
              if (sim.mode === "menu") {
                sim.startGame();
              }
              if (sim.levelId === "disco") {
                sim.setPlayerPose(9.8, 3.2, 1.5, -Math.PI / 2, -0.22);
              } else if (sim.levelId === "prison") {
                sim.setPlayerPose(0, 3.2, 8.6, Math.PI, -0.22);
              } else {
                sim.setPlayerPose(0, 3.2, 6.6, Math.PI, -0.25);
              }
              flushPendingAndSync(0);
            },
          },
          {
            kind: "action",
            id: "teleportBackroom",
            label: "Teleport: Backroom / Boss Wing",
            run: () => {
              if (sim.mode === "menu") {
                sim.startGame();
              }
              if (sim.levelId === "prison") {
                sim.setPlayerPose(1.8, 0, 11.2, 0, -0.04);
              } else {
                sim.setPlayerPose(0, 0, 10.6, 0, -0.04);
              }
              flushPendingAndSync(0);
            },
          },
          {
            kind: "action",
            id: "setVictory",
            label: "Trigger Victory",
            run: () => {
              sim.setVictory();
              flushPendingAndSync(0);
            },
          },
          {
            kind: "action",
            id: "setDefeat",
            label: "Trigger Defeat",
            run: () => {
              sim.setDefeat();
              flushPendingAndSync(0);
            },
          },
          {
            kind: "action",
            id: "resetRun",
            label: "Reset Run",
            run: () => {
              sim.resetRun(false);
              flushPendingAndSync(0);
            },
          },
          {
            kind: "action",
            id: "returnToLauncher",
            label: "Return to Launcher",
            run: () => {
              triggerReturnToLauncher();
            },
          },
        ],
        actions: {
          freezeSim: (value: unknown) => {
            sim.frozen = typeof value === "boolean" ? value : !sim.frozen;
            flushPendingAndSync(0);
          },
          setPhase: (phase: unknown) => {
            if (isGameMode(phase)) {
              sim.setPhase(phase);
              flushPendingAndSync(0);
            }
          },
          startGame: () => {
            sim.startGame();
            flushPendingAndSync(0);
          },
          selectLevel: (levelId: unknown, openMenu?: unknown) => {
            if (isLevelId(levelId)) {
              sim.selectLevel(levelId, openMenu !== false);
              flushPendingAndSync(0);
            }
          },
          openMainMenu: () => {
            sim.openMainMenu();
            flushPendingAndSync(0);
          },
          resetRun: (openMenu?: unknown) => {
            sim.resetRun(openMenu === true);
            flushPendingAndSync(0);
          },
          setPose: (x: unknown, y: unknown, z: unknown, yaw: unknown, pitch?: unknown) => {
            sim.setPlayerPose(
              typeof x === "number" ? x : sim.playerX,
              typeof y === "number" ? y : sim.playerY,
              typeof z === "number" ? z : sim.playerZ,
              typeof yaw === "number" ? yaw : sim.playerYaw,
              typeof pitch === "number" ? pitch : sim.playerPitch,
            );
            flushPendingAndSync(0);
          },
          triggerBrawl: (customToast?: unknown) => {
            sim.triggerBrawl(typeof customToast === "string" ? customToast : undefined);
            flushPendingAndSync(0);
          },
          equipWeapon: (weaponId: unknown) => {
            if (isWeaponId(weaponId)) {
              sim.equipWeapon(weaponId);
              flushPendingAndSync(0);
            }
          },
          setRage: (value: unknown) => {
            if (typeof value === "number" && Number.isFinite(value)) {
              sim.setRage(value);
              flushPendingAndSync(0);
            }
          },
          triggerPower: (power: unknown, ignoreCost?: unknown) => {
            if (isRagePowerType(power)) {
              const ok = sim.triggerPower(power, ignoreCost !== false);
              flushPendingAndSync(0.05);
              return ok;
            }
            return false;
          },
          triggerSwing: (heavy?: unknown) => {
            sim.triggerMeleeSwing(heavy === true);
            flushPendingAndSync(0.08);
          },
          setSwingProgress: (progress: unknown) => {
            if (typeof progress === "number" && Number.isFinite(progress)) {
              setSwingProgressImmediate(progress);
              flushPendingAndSync(0);
            }
          },
          triggerKick: () => {
            sim.startFrontKick();
            flushPendingAndSync(0.06);
          },
          activateBoss: () => {
            sim.activateBoss();
            flushPendingAndSync(0);
          },
          spawnTestChaos: (koCount?: unknown) => {
            sim.spawnTestChaos(typeof koCount === "number" ? koCount : 4);
            flushPendingAndSync(0.05);
          },
          setVictory: () => {
            sim.setVictory();
            flushPendingAndSync(0);
          },
          setDefeat: () => {
            sim.setDefeat();
            flushPendingAndSync(0);
          },
          setInputMode: (mode: unknown) => {
            if (mode === "xbox" || mode === "keyboard-mouse") {
              debugInputModeOverride = mode;
            } else {
              debugInputModeOverride = null;
            }
            if (startup.isLoading()) {
              startup.tickLoading(context.input, {
                debugPaused: true,
                debugInputModeOverride,
                onCancel: triggerReturnToLauncher,
              });
            }
            updateHudNow();
          },
          setDebugPanelPaused: (paused: unknown) => {
            if (typeof paused === "boolean") {
              setDebugPanelPaused(paused);
            }
          },
          setHudVisible: (visible: unknown) => {
            if (typeof visible === "boolean") {
              hudHiddenForCapture = !visible;
              updateHudNow();
            }
          },
          setAudioMuted: (muted: unknown) => {
            if (typeof muted === "boolean") {
              sound.setMuted(muted);
              updateHudNow();
            }
          },
          setLookSensitivity: (mult: unknown) => {
            if (typeof mult === "number" && Number.isFinite(mult)) {
              sim.setLookSensitivity(mult);
              updateHudNow();
            }
          },
          captureMatchedShot: (shotId: unknown) => {
            if (!isMatchedShotId(shotId)) {
              return false;
            }
            return captureMatchedShot(shotId);
          },
          setupHeaviestPerfScene: () => setupHeaviestPerfScene(),
          getPerfStats: () => getPerfStats(),
          clearToast: () => {
            sim.clearToast();
            updateHudNow();
          },
          returnToLauncher: () => {
            triggerReturnToLauncher();
          },
        },
        getState: () => {
          const snapshot = sim.getStateSnapshot();
          const stats = renderer.getStats();
          const coldLoadMs = startup.getColdLoadMs();
          return {
            runtime: "babylon",
            levelId: snapshot.levelId,
            levelTitle: snapshot.levelTitle,
            mode: snapshot.mode,
            isPaused: snapshot.mode === "paused",
            frozen: sim.frozen,
            debugPanelPaused: sim.debugPanelPaused,
            brawlActive: snapshot.brawlActive,
            bossActive: snapshot.bossActive,
            x: Number(snapshot.x.toFixed(2)),
            y: Number(snapshot.y.toFixed(2)),
            z: Number(snapshot.z.toFixed(2)),
            yaw: Number(snapshot.yaw.toFixed(3)),
            pitch: Number(snapshot.pitch.toFixed(3)),
            zone: snapshot.zone,
            playerHp: snapshot.playerHp,
            playerStamina: snapshot.playerStamina,
            playerRage: snapshot.playerRage,
            berserkActive: snapshot.berserkActive,
            smiteAiming: snapshot.smiteAiming,
            equippedWeapon: snapshot.equippedWeapon,
            weaponDurability: snapshot.weaponDurability,
            weaponAmmo: snapshot.weaponAmmo,
            weaponMaxAmmo: snapshot.weaponMaxAmmo,
            isCrouching: snapshot.isCrouching,
            isSprinting: snapshot.isSprinting,
            lookSensitivity: snapshot.lookSensitivity,
            audioMuted: sound.isMuted(),
            hudVisible: !hudHiddenForCapture,
            aliveCount: snapshot.remainingPatrons,
            remainingPatrons: snapshot.remainingPatrons,
            totalPatrons: snapshot.totalPatrons,
            koCount: snapshot.koCount,
            score: snapshot.score,
            combo: snapshot.combo,
            maxCombo: snapshot.maxCombo,
            bloodSplatterCount: snapshot.bloodSplatterCount,
            loading: startup.isLoading(),
            loadingProgress: Number(startup.getProgress().toFixed(3)),
            coldLoadMs: coldLoadMs === null ? null : Number(coldLoadMs.toFixed(1)),
            loadedModels: stats.loadedModels,
            totalModels: stats.totalModels,
            modelsReady: !startup.isLoading() && stats.modelsReady,
            activeBloodVoxels: stats.activeBloodVoxels,
            activeBloodDecals: stats.activeBloodDecals,
            activeLights: stats.activeLights,
            drawCalls: stats.drawCalls,
            activeTriangles: stats.activeTriangles,
            decodedTextureMb: stats.decodedTextureMb,
            lastMainThreadMs: Number((lastSimMs + lastRenderMs).toFixed(3)),
            worldRevision: snapshot.worldRevision,
          };
        },
      });

      const runProgressiveStartup = async (): Promise<void> => {
        try {
          // Stage 0 (0% -> 8%): Yield 1 frame so Frame 0 paints the opaque overlay in < 16ms,
          // then start active-level 19-GLB concurrent fetch in parallel with scene construction.
          startup.setProgress(0.02, "ENTERING BIKER BAR", "Preparing 3D roadhouse scene...");
          await startup.yielder.yieldFrame();
          if (startup.isCancelled()) {
            return;
          }

          const totalModels = renderer.getTotalModelCount();
          let latestLoadedModels = renderer.getLoadedModelCount();
          let inModelStage = false;
          const modelQueue = renderer.startInitialModelLoad({
            concurrency: 6,
            onProgress: (loaded, total) => {
              latestLoadedModels = loaded;
              if (inModelStage && !startup.isCancelled()) {
                const ratio = total > 0 ? loaded / total : 1;
                startup.setProgress(
                  0.62 + ratio * 0.2,
                  "STOCKING WEAPONS & PROPS",
                  `Loading 3D models (${String(loaded)}/${String(total)})...`,
                );
              }
            },
          });
          startup.trackQueue(modelQueue);
          startup.setProgress(0.08, "ENTERING BIKER BAR", "Initializing renderer & lighting...");

          // Stage 1 (8% -> 30%): Yielded builds of DefaultRenderingPipeline, 1024px PCF ShadowGenerator,
          // procedural RawCubeTexture IBL, VoxelFighterSharedAssets, and 4 VFX DynamicTextures.
          renderer.initPostProcessAndShadows();
          startup.setProgress(
            0.15,
            "BUILDING LIGHTING",
            "Configuring ACES tone mapping & PCF shadows...",
          );
          await startup.yielder.yieldFrame();
          if (startup.isCancelled()) {
            return;
          }

          renderer.initLightingAndFighterAssets();
          startup.setProgress(
            0.22,
            "BUILDING LIGHTING",
            "Generating cubemap reflections & fighter rigs...",
          );
          await startup.yielder.yieldFrame();
          if (startup.isCancelled()) {
            return;
          }

          renderer.initVfxDynamicTextures();
          startup.setProgress(
            0.3,
            "PREPARING VFX",
            "Compiling blood splatter & plasma textures...",
          );
          await startup.yielder.yieldFrame();
          if (startup.isCancelled()) {
            return;
          }

          // Stage 2 (30% -> 62%): Build Biker Bar architecture -> yield -> spawn 22-24 VoxelFighterRigs
          // in chunks of 6 per yielded frame.
          renderer.buildInitialLevelEnvironment();
          startup.setProgress(
            0.42,
            "CONSTRUCTING BAR",
            "Assembling timber rafters, tables & mezzanine...",
          );
          await startup.yielder.yieldFrame();
          if (startup.isCancelled()) {
            return;
          }

          const totalPatrons = sim.patrons.length;
          let spawned = 0;
          while (spawned < totalPatrons) {
            spawned = renderer.spawnFightersBatch(spawned, FIGHTER_SPAWN_CHUNK_SIZE);
            const ratio = totalPatrons > 0 ? spawned / totalPatrons : 1;
            startup.setProgress(
              0.42 + ratio * 0.18,
              "SEATING PATRONS",
              `Spawning voxel brawlers (${String(spawned)}/${String(totalPatrons)})...`,
            );
            await startup.yielder.yieldFrame();
            if (startup.isCancelled()) {
              return;
            }
          }

          renderer.finalizeInitialEntities();
          startup.setProgress(
            0.62,
            "STOCKING WEAPONS & PROPS",
            `Loading 3D models (${String(latestLoadedModels)}/${String(totalModels)})...`,
          );

          // Stage 3 (62% -> 84%): Await active-level 19 GLBs -> upgradeLoadedModels(false)
          inModelStage = true;
          const completed = await modelQueue.promise;
          startup.untrackQueue(modelQueue);
          if (!completed || startup.isCancelled()) {
            return;
          }
          inModelStage = false;
          startup.setProgress(
            0.82,
            "STOCKING WEAPONS & PROPS",
            "Mounting compiled 3D weapons & props...",
          );
          renderer.upgradeLoadedModels(false);
          await startup.yielder.yieldFrame();
          if (startup.isCancelled()) {
            return;
          }

          // Stage 4 (84% -> 100%): Restore render state -> prewarm FX light shaders + wide-FOV
          // camera warmup pass -> flushPendingAndSync(0) + yield 1 frame -> reveal!
          startup.setProgress(
            0.88,
            "WARMING SHADERS",
            "Pre-compiling combat & lighting shaders...",
          );
          startup.restoreRenderMute();
          renderer.runStartupShaderWarmup(sim.getStateSnapshot());
          startup.setProgress(0.96, "WARMING SHADERS", "Finalizing first frame...");
          await startup.yielder.yieldFrame();
          if (startup.isCancelled()) {
            return;
          }

          startup.setProgress(1, "READY", "Opening the Biker Bar...");
          startup.finish();
          flushPendingAndSync(0);
        } catch {
          startup.restoreRenderMute();
          if (startup.isCancelled()) {
            return;
          }
          renderer.ensureFallbackBuildComplete();
          startup.finish();
          flushPendingAndSync(0);
        }
      };

      if (startup.progressive) {
        startup.tickLoading(context.input, {
          debugPaused: true,
          debugInputModeOverride,
          onCancel: triggerReturnToLauncher,
        });
        void runProgressiveStartup();
      } else {
        // Initial synchronous render & HUD sync (headless NullEngine / non-progressive mode)
        flushPendingAndSync(0);
      }

      return {
        onUpdate(dtSeconds: number): void {
          stepFrame(dtSeconds);
        },
        onResize(width: number, height: number): void {
          hud.resize(width, height);
          startup.resize(width, height);
        },
        onDispose(): void {
          startup.dispose();
          sim.debugPanelPaused = false;
          debugPanelOpen = false;
          scene.onBeforeRenderObservable.remove(beforeRenderObserver);
          scene.onAfterRenderObservable.remove(afterRenderObserver);
          if (typeof canvas.removeEventListener === "function") {
            canvas.removeEventListener("mousedown", handleCanvasMouseDown);
            canvas.removeEventListener("click", handleCanvasClick);
          }
          if (
            typeof document !== "undefined" &&
            typeof document.removeEventListener === "function"
          ) {
            document.removeEventListener("pointerlockchange", handlePointerLockChange);
            document.removeEventListener("pointerlockerror", handlePointerLockError);
            document.removeEventListener("mousemove", handleDocumentMouseMove);
          }
          releasePointerLock();
          context.debug?.unregister(GAME_ID);
          sound.dispose();
          hud.dispose();
          renderer.dispose();
        },
      };
    },
  });
}
