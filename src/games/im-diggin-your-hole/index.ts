import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { mountBabylonGame } from "../../shared/babylonHost.ts";
import {
  createBabylonStartupSession,
  type BabylonLoadingOverlayOptions,
} from "../../shared/babylonLoading.ts";
import { createEmptyActionMap, type ActionMap, type InputSnapshot } from "../../shared/input.ts";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import type { CustomGameContext, GameRuntimeHandle } from "../../shared/types.ts";
import {
  BACKPACK_TIERS,
  BATTERY_TIERS,
  GAME_ID,
  GAME_TITLE,
  JETPACK_TIERS,
  SHOVEL_TIERS,
} from "./config.ts";
import { DigHud } from "./hud.ts";
import { WAVE1_MODEL_IDS } from "./modelCatalog.ts";
import { getBrowserStorage, type SaveStorage } from "./saveData.ts";
import { DigSimulation, type SimEvent } from "./simulation.ts";
import { DigSoundPlayer } from "./sound.ts";
import { WorldRenderer } from "./worldRenderer.ts";

const FIXED_STEP_SECONDS = 1 / 60;
const MAX_MOUSE_LOOK_DELTA_PX = 120;
const INITIAL_CHUNKS_PER_FRAME = 9;

const DIG_LOADING_OVERLAY_OPTIONS: BabylonLoadingOverlayOptions = {
  gameId: GAME_ID,
  eyebrow: "BACKYARD EXCAVATION • SUBTERRANEAN MYSTERY",
  title: "I'M DIGGIN' YOUR HOLE",
  subtitle: "Dig Deep · Upgrade Gear · Uncover What Lies Beneath",
  initialStage: "INITIALIZING",
  initialDetail: "Preparing backyard excavation...",
  theme: {
    background: "radial-gradient(ellipse at 50% 22%, #1d3528 0%, #171410 58%, #0c0a08 100%)",
    cardBackground: "rgba(24, 20, 15, 0.94)",
    cardBorder: "rgba(245, 158, 11, 0.52)",
    accentColor: "#f59e0b",
    barGradient: "linear-gradient(90deg, #65a30d, #eab308, #f59e0b)",
    titleColor: "#fefce8",
    eyebrowColor: "#86efac",
    subtitleColor: "#d6d3d1",
    stageColor: "#fef3c7",
    detailColor: "#a8a29e",
    keycapBg: "rgba(245, 158, 11, 0.16)",
    keycapBorder: "rgba(245, 158, 11, 0.5)",
    titleShadow: "0 4px 20px rgba(245, 158, 11, 0.35)",
  },
};

export interface ImDigginYourHoleOptions {
  readonly engineFactory?: (canvas: HTMLCanvasElement) => AbstractEngine;
  readonly seed?: number;
  readonly storage?: SaveStorage | null;
  readonly progressiveLoading?: boolean;
  readonly yieldFrame?: () => Promise<void>;
  readonly modelLoader?: ModelContainerLoader;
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
    // Ignore pointer lock exit failures in restricted contexts
  }
}

export function mountImDigginYourHole(
  container: HTMLElement,
  context: CustomGameContext,
  options: ImDigginYourHoleOptions = {},
): GameRuntimeHandle {
  return mountBabylonGame(container, context, {
    gameId: GAME_ID,
    clearColor: new Color4(0.46, 0.77, 0.96, 1),
    stencil: false,
    engineFactory: options.engineFactory,
    setup({ scene, canvas, fittedWidth, fittedHeight }) {
      const storage = options.storage !== undefined ? options.storage : getBrowserStorage();
      const sim = new DigSimulation(options.seed ?? 8112026, storage, true);
      let returnedToLauncher = false;

      const startup = createBabylonStartupSession({
        scene,
        container,
        overlay: {
          ...DIG_LOADING_OVERLAY_OPTIONS,
          initialWidth: fittedWidth,
          initialHeight: fittedHeight,
          visibleInitially: true,
        },
        progressiveLoading: options.progressiveLoading,
        yieldFrame: options.yieldFrame,
        isContextCancelled: () => returnedToLauncher,
      });

      const renderer = new WorldRenderer(scene, sim, {
        deferBuild: startup.progressive,
        ...(options.modelLoader ? { modelLoader: options.modelLoader } : {}),
      });
      // WorldRenderer initializes camera.layerMask = 0x0fffffff before muting so restore brings it back.
      startup.mute(renderer.camera);
      const hud = new DigHud(container, sim);
      hud.resize(fittedWidth, fittedHeight);
      const sound = new DigSoundPlayer(context.getAudioContext);

      // Reserve right-click exclusively for camera look; keep keyboard E / gamepad LT for Jetpack
      context.input.setMouseRightAsTriggerLeft?.(false);

      const guardedEmptyActions: Readonly<ActionMap> = createEmptyActionMap();
      const guardedSnapshot: {
        readonly held: Readonly<ActionMap>;
        readonly justPressed: Readonly<ActionMap>;
        readonly moveX: number;
        readonly moveY: number;
        readonly aimX: number;
        readonly aimY: number;
        gamepadConnected: boolean;
      } = {
        held: guardedEmptyActions,
        justPressed: guardedEmptyActions,
        moveX: 0,
        moveY: 0,
        aimX: 0,
        aimY: 0,
        gamepadConnected: false,
      };

      let debugPanelOpen = false;
      let wasPointerLocked =
        typeof document !== "undefined" && document.pointerLockElement === canvas;
      let intentionalPointerUnlock = false;
      let pointerLockBlocked = false;

      const releasePointerLock = (): void => {
        if (typeof document !== "undefined" && document.pointerLockElement === canvas) {
          intentionalPointerUnlock = true;
          exitPointerLockIfOwned(canvas);
        }
      };

      const dispatchEvents = (events: readonly SimEvent[]): void => {
        renderer.handleEvents(events);
        for (const ev of events) {
          switch (ev.type) {
            case "dig":
              sound.playDig(Math.max(0, -ev.pos.y));
              context.input.rumble?.({
                durationMs: 70,
                weakMagnitude: 0.35,
                strongMagnitude: 0.25,
              });
              break;
            case "hardBlock":
              sound.playHardClink();
              context.input.rumble?.({
                durationMs: 90,
                weakMagnitude: 0.55,
                strongMagnitude: 0.15,
              });
              break;
            case "loot":
              sound.playLoot(ev.value);
              context.input.rumble?.({ durationMs: 110, weakMagnitude: 0.4, strongMagnitude: 0.1 });
              break;
            case "sell":
            case "upgrade":
              sound.playSellOrUpgrade();
              break;
            case "lampPlaced":
              sound.playLampClick();
              break;
            case "dynamiteThrown":
              context.uiSounds?.playMove();
              break;
            case "explosion":
              sound.playExplosion();
              context.input.rumble?.({
                durationMs: 260,
                weakMagnitude: 0.75,
                strongMagnitude: 0.95,
              });
              break;
            case "pipeHit":
              sound.playPipeZap();
              context.input.rumble?.({
                durationMs: 190,
                weakMagnitude: 0.85,
                strongMagnitude: 0.45,
              });
              break;
            case "victory":
              sound.playVictory();
              context.input.rumble?.({
                durationMs: 320,
                weakMagnitude: 0.5,
                strongMagnitude: 0.65,
              });
              break;
            case "uiMove":
              context.uiSounds?.playMove();
              break;
            case "uiConfirm":
              context.uiSounds?.playConfirm();
              break;
            case "uiBack":
              context.uiSounds?.playBack();
              break;
            case "rescue":
              context.uiSounds?.playBack();
              break;
          }
        }
      };

      const handleCanvasMouseDown = (event: MouseEvent): void => {
        if (event.button !== 0 || startup.isLoading() || sim.mode !== "playing" || debugPanelOpen) {
          return;
        }
        if (
          !pointerLockBlocked &&
          typeof document !== "undefined" &&
          document.pointerLockElement !== canvas &&
          typeof canvas.requestPointerLock === "function"
        ) {
          sim.digLockUntilRelease = true;
        }
      };

      const handleCanvasClick = (): void => {
        if (startup.isLoading() || sim.mode !== "playing" || debugPanelOpen) {
          return;
        }
        if (
          typeof document !== "undefined" &&
          document.pointerLockElement !== canvas &&
          typeof canvas.requestPointerLock === "function"
        ) {
          if (!pointerLockBlocked) {
            sim.digLockUntilRelease = true;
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
                  sim.digLockUntilRelease = false;
                },
              );
            }
          } catch {
            // Headless, WebView2-blocked, or post-Escape cooldown pointer lock rejection
            pointerLockBlocked = true;
            sim.digLockUntilRelease = false;
          }
        }
      };

      const handlePointerLockError = (): void => {
        pointerLockBlocked = true;
        sim.digLockUntilRelease = false;
      };

      const handlePointerLockChange = (): void => {
        const isLocked = typeof document !== "undefined" && document.pointerLockElement === canvas;
        if (wasPointerLocked && !isLocked) {
          const shouldIgnore =
            intentionalPointerUnlock || debugPanelOpen || sim.frozen || sim.mode !== "playing";
          intentionalPointerUnlock = false;
          if (!shouldIgnore) {
            sim.setPaused(true);
            hud.update(context.input.getSnapshot().gamepadConnected);
          }
        } else if (isLocked) {
          intentionalPointerUnlock = false;
          pointerLockBlocked = false;
        }
        wasPointerLocked = isLocked;
      };

      const handleMouseMove = (event: MouseEvent): void => {
        if (startup.isLoading() || sim.mode !== "playing" || sim.frozen || debugPanelOpen) {
          return;
        }
        const isLocked = typeof document !== "undefined" && document.pointerLockElement === canvas;
        const isRightDrag = (event.buttons & 2) !== 0;
        if (isLocked || isRightDrag) {
          const rawX = Number.isFinite(event.movementX) ? event.movementX : 0;
          const rawY = Number.isFinite(event.movementY) ? event.movementY : 0;
          const dx = Math.max(-MAX_MOUSE_LOOK_DELTA_PX, Math.min(MAX_MOUSE_LOOK_DELTA_PX, rawX));
          const dy = Math.max(-MAX_MOUSE_LOOK_DELTA_PX, Math.min(MAX_MOUSE_LOOK_DELTA_PX, rawY));
          sim.applyMouseLook(dx, dy);
        }
      };

      if (typeof canvas.addEventListener === "function") {
        canvas.addEventListener("mousedown", handleCanvasMouseDown);
        canvas.addEventListener("click", handleCanvasClick);
      }
      if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
        document.addEventListener("pointerlockchange", handlePointerLockChange);
        document.addEventListener("pointerlockerror", handlePointerLockError);
      }
      if (typeof window !== "undefined") {
        window.addEventListener("mousemove", handleMouseMove);
      }

      const runProgressiveStartup = async (): Promise<void> => {
        try {
          // Stage 0 (0% -> 8%): Paint opaque overlay on Frame 0, then kick off Wave-1 10-GLB fetch in parallel
          startup.setProgress(0.02, "INITIALIZING", "Preparing backyard excavation...");
          await startup.yielder.yieldFrame();
          if (startup.isCancelled()) {
            return;
          }

          let wave1Loaded = 0;
          let wave1Total = WAVE1_MODEL_IDS.length;
          let inWave1Stage = false;
          const wave1Cancelable = {
            cancel(): void {
              renderer.cancelWave1ModelLoad();
            },
          };
          startup.trackQueue(wave1Cancelable);
          const wave1Promise = renderer.startWave1ModelLoad({
            concurrency: 6,
            onProgress: (loaded, total) => {
              wave1Loaded = loaded;
              wave1Total = total;
              if (inWave1Stage && !startup.isCancelled()) {
                const ratio = total > 0 ? loaded / total : 1;
                startup.setProgress(
                  0.65 + ratio * 0.16,
                  "LOADING 3D MODELS",
                  `Streaming backyard props (${String(loaded)}/${String(total)})...`,
                );
              }
            },
          });

          // Stage 1 (8% -> 25%): Build backyard environment & signage, yield, then tool fallbacks & VFX pools
          startup.setProgress(0.08, "BUILDING BACKYARD", "Constructing shed, charger & signage...");
          renderer.buildBackyardStage();
          startup.setProgress(0.16, "BUILDING BACKYARD", "Preparing tools & excavation gear...");
          await startup.yielder.yieldFrame();
          if (startup.isCancelled()) {
            return;
          }

          renderer.buildToolsAndVfxStage();
          const totalChunks = sim.world.chunkCount;
          startup.setProgress(
            0.25,
            "MESHING TERRAIN",
            `Sculpting underground strata (0/${String(totalChunks)} chunks)...`,
          );
          await startup.yielder.yieldFrame();
          if (startup.isCancelled()) {
            return;
          }

          // Stage 2 (25% -> 65%): Chunk-batched initial Surface Nets meshing (9 chunks/frame across 63 chunks)
          let builtChunks = 0;
          while (sim.world.hasDirtyChunks()) {
            const rebuilt = renderer.rebuildDirtyChunks(INITIAL_CHUNKS_PER_FRAME);
            if (rebuilt === 0) {
              break;
            }
            builtChunks = Math.min(totalChunks, builtChunks + rebuilt);
            const ratio = totalChunks > 0 ? builtChunks / totalChunks : 1;
            startup.setProgress(
              0.25 + ratio * 0.4,
              "MESHING TERRAIN",
              `Sculpting underground strata (${String(builtChunks)}/${String(totalChunks)} chunks)...`,
            );
            await startup.yielder.yieldFrame();
            if (startup.isCancelled()) {
              return;
            }
          }

          // Stage 3 (65% -> 85%): Await Wave-1 10 GLBs and upgrade surface environment, clouds & starter shovel
          inWave1Stage = true;
          const initialWave1Ratio = wave1Total > 0 ? wave1Loaded / wave1Total : 1;
          startup.setProgress(
            0.65 + initialWave1Ratio * 0.16,
            "LOADING 3D MODELS",
            `Streaming backyard props (${String(wave1Loaded)}/${String(wave1Total)})...`,
          );
          await wave1Promise;
          startup.untrackQueue(wave1Cancelable);
          inWave1Stage = false;
          if (startup.isCancelled()) {
            return;
          }

          startup.setProgress(0.83, "LOADING 3D MODELS", "Mounting backyard 3D props...");
          renderer.applyLoadedSurfaceModels();
          startup.setProgress(0.85, "WARMING SHADERS", "Compiling backyard shaders...");
          await startup.yielder.yieldFrame();
          if (startup.isCancelled()) {
            return;
          }

          // Stage 4 (85% -> 100%): Restore camera layerMask (0x0fffffff) & shadows, warm shaders, reveal menu
          startup.restoreRenderMute();
          renderer.syncDynamicWorld(0);
          startup.setProgress(
            0.92,
            "WARMING SHADERS",
            "Pre-compiling surface & lighting pipelines...",
          );
          renderer.runShaderWarmup();
          renderer.update(0);
          hud.update(context.input.getSnapshot().gamepadConnected);
          startup.setProgress(1, "READY", "Backyard ready!");
          await startup.yielder.yieldFrame();
          if (startup.isCancelled()) {
            return;
          }

          startup.finish();
          hud.update(context.input.getSnapshot().gamepadConnected);
        } catch {
          startup.restoreRenderMute();
          if (startup.isCancelled()) {
            return;
          }
          renderer.buildBackyardStage();
          renderer.buildToolsAndVfxStage();
          renderer.rebuildDirtyChunks();
          renderer.applyLoadedSurfaceModels();
          renderer.syncDynamicWorld(0);
          renderer.update(0);
          startup.finish();
          hud.update(context.input.getSnapshot().gamepadConnected);
        }
      };

      const stepFrame = (dtSeconds: number): void => {
        if (
          startup.tickLoading(context.input, {
            debugPaused: debugPanelOpen,
            onCancel: () => {
              if (returnedToLauncher) {
                return;
              }
              returnedToLauncher = true;
              releasePointerLock();
              context.returnToLauncher();
            },
          })
        ) {
          return;
        }

        const snap = context.input.getSnapshot();
        let activeSnap: InputSnapshot = snap;
        if (startup.consumePostLoadGuard()) {
          guardedSnapshot.gamepadConnected = snap.gamepadConnected;
          activeSnap = guardedSnapshot;
        }

        sim.update(dtSeconds, activeSnap);

        if (sim.returnToLauncherRequested) {
          releasePointerLock();
          context.returnToLauncher();
          return;
        }

        if (sim.mode !== "playing") {
          releasePointerLock();
        }

        const events = sim.consumeEvents();
        if (events.length > 0) {
          dispatchEvents(events);
        }

        const musicActive = (sim.mode === "playing" || sim.mode === "shop") && !sim.frozen;
        sound.setMusicState(musicActive, sim.getPlayerDepth());
        sound.setJetpackLoop(sim.mode === "playing" && !sim.frozen && sim.jetpackActive);
        renderer.update(dtSeconds);
        hud.update(snap.gamepadConnected);
      };

      context.debug?.register({
        gameId: GAME_ID,
        title: GAME_TITLE,
        onPanelOpenChange(open: boolean) {
          debugPanelOpen = open;
          if (open) {
            releasePointerLock();
          }
        },
        controls: [
          {
            kind: "toggle",
            id: "freezeSim",
            label: "Freeze Simulation",
            get: () => sim.frozen,
            set: (value) => {
              sim.frozen = value;
            },
          },
          {
            kind: "action",
            id: "stepFrame",
            label: "Step Frame",
            run: () => {
              const prevFrozen = sim.frozen;
              sim.frozen = false;
              stepFrame(FIXED_STEP_SECONDS);
              sim.frozen = prevFrozen;
            },
          },
          {
            kind: "action",
            id: "giveCash",
            label: "Add $500 Cash",
            run: () => {
              sim.cash += 500;
              hud.update(context.input.getSnapshot().gamepadConnected);
            },
          },
          {
            kind: "action",
            id: "refillBattery",
            label: "Refill Battery",
            run: () => {
              sim.battery = sim.getBatteryTier().capacity;
              hud.update(context.input.getSnapshot().gamepadConnected);
            },
          },
          {
            kind: "action",
            id: "openShop",
            label: "Open Shed Shop",
            run: () => {
              sim.openShop();
              hud.update(context.input.getSnapshot().gamepadConnected);
            },
          },
          {
            kind: "action",
            id: "saveGame",
            label: "Save Game",
            run: () => {
              sim.saveGame();
              hud.update(context.input.getSnapshot().gamepadConnected);
            },
          },
          {
            kind: "action",
            id: "resetRun",
            label: "Reset Backyard",
            run: () => {
              sim.startNewGame();
              renderer.update(0);
              hud.update(context.input.getSnapshot().gamepadConnected);
            },
          },
        ],
        actions: {
          startNewGame: () => {
            sim.startNewGame();
            renderer.update(0);
            hud.update(context.input.getSnapshot().gamepadConnected);
          },
          openMainMenu: () => {
            sim.openMainMenu();
            renderer.update(0);
            hud.update(context.input.getSnapshot().gamepadConnected);
          },
          loadGame: () => {
            const ok = sim.loadSavedGame();
            renderer.update(0);
            hud.update(context.input.getSnapshot().gamepadConnected);
            return ok;
          },
          clearSave: () => {
            sim.clearSavedGame();
            hud.update(context.input.getSnapshot().gamepadConnected);
          },
          setPose: (x: unknown, y: unknown, z: unknown, yaw: unknown, pitch: unknown) => {
            if (typeof x === "number") sim.playerX = x;
            if (typeof y === "number") sim.playerY = y;
            if (typeof z === "number") sim.playerZ = z;
            if (typeof yaw === "number") sim.yaw = yaw;
            if (typeof pitch === "number") sim.pitch = pitch;
            sim.velX = 0;
            sim.velY = 0;
            sim.velZ = 0;
            sim.update(0, context.input.getSnapshot());
            renderer.update(0);
            hud.update(context.input.getSnapshot().gamepadConnected);
          },
          carveShaft: (x: unknown, z: unknown, depth: unknown, radius: unknown) => {
            const cx = typeof x === "number" ? x : 0;
            const cz = typeof z === "number" ? z : 0;
            const d = typeof depth === "number" ? depth : 8;
            const r = typeof radius === "number" ? radius : 1.75;
            sim.carveDebugShaft(cx, cz, d, r);
            renderer.update(0);
            hud.update(context.input.getSnapshot().gamepadConnected);
          },
          placeLampAt: (
            x: unknown,
            y: unknown,
            z: unknown,
            nx?: unknown,
            ny?: unknown,
            nz?: unknown,
          ) => {
            if (typeof x === "number" && typeof y === "number" && typeof z === "number") {
              sim.addDebugLamp(
                { x, y, z },
                {
                  x: typeof nx === "number" ? nx : 0,
                  y: typeof ny === "number" ? ny : 1,
                  z: typeof nz === "number" ? nz : 0,
                },
              );
              renderer.update(0);
            }
          },
          clearToast: () => {
            sim.toast = null;
            hud.update(context.input.getSnapshot().gamepadConnected);
          },
          setCash: (amount: unknown) => {
            if (typeof amount === "number") {
              sim.cash = Math.max(0, Math.floor(amount));
              hud.update(context.input.getSnapshot().gamepadConnected);
            }
          },
          setTier: (kind: unknown, tierIdx: unknown) => {
            if (typeof tierIdx !== "number") return;
            if (kind === "shovel") {
              sim.shovelTierIdx = Math.max(0, Math.min(SHOVEL_TIERS.length - 1, tierIdx));
            } else if (kind === "battery") {
              sim.batteryTierIdx = Math.max(0, Math.min(BATTERY_TIERS.length - 1, tierIdx));
              sim.battery = sim.getBatteryTier().capacity;
            } else if (kind === "backpack") {
              sim.backpackTierIdx = Math.max(0, Math.min(BACKPACK_TIERS.length - 1, tierIdx));
            } else if (kind === "jetpack") {
              sim.jetpackTierIdx = Math.max(0, Math.min(JETPACK_TIERS.length - 1, tierIdx));
            }
            renderer.update(0);
            hud.update(context.input.getSnapshot().gamepadConnected);
          },
          triggerVictory: () => {
            sim.stats.maxDepth = Math.max(sim.stats.maxDepth, 29.6);
            sim.cash += 1000;
            sim.stats.totalCashEarned += 1000;
            sim.stats.treasuresCollected += 1;
            const vaultItem = sim.lootItems.find((item) => item.uid === "loot-vault-811");
            if (vaultItem) {
              vaultItem.revealed = true;
              vaultItem.collected = true;
            }
            sim.vaultUnlocked = true;
            sim.mode = "victory";
            sim.victorySelectedIndex = 0;
            hud.update(context.input.getSnapshot().gamepadConnected);
          },
        },
        getState: () => ({
          runtime: "babylon",
          mode: sim.mode,
          isPaused: sim.mode === "paused",
          frozen: sim.frozen,
          depth: Number(sim.getPlayerDepth().toFixed(2)),
          x: Number(sim.playerX.toFixed(2)),
          y: Number(sim.playerY.toFixed(2)),
          z: Number(sim.playerZ.toFixed(2)),
          yaw: Number(sim.yaw.toFixed(3)),
          pitch: Number(sim.pitch.toFixed(3)),
          cash: sim.cash,
          battery: Number(sim.battery.toFixed(1)),
          maxBattery: sim.getBatteryTier().capacity,
          backpackCount: sim.backpack.length,
          backpackCapacity: sim.getBackpackTier().capacity,
          shovelTier: sim.shovelTierIdx + 1,
          jetpackTier: sim.jetpackTierIdx + 1,
          headlampOwned: sim.headlampOwned,
          lamps: sim.lamps,
          dynamite: sim.dynamite,
          placedLamps: sim.placedLamps.length,
          maxDepth: Number(sim.stats.maxDepth.toFixed(2)),
          treasuresCollected: sim.stats.treasuresCollected,
          totalDirtDug: Number(sim.stats.totalDirtDug.toFixed(2)),
          nearShop: sim.nearShop,
          onChargerPad: sim.onChargerPad,
          vaultUnlocked: sim.vaultUnlocked,
          hasSavedGame: sim.hasSavedGame(),
          loading: startup.isLoading(),
          loadingProgress: Number(startup.getProgress().toFixed(3)),
          modelsReady: !startup.isLoading() && renderer.areModelsReady(),
          loadedModels: renderer.getLoadedModelCount(),
          coldLoadMs: startup.progressive ? startup.getColdLoadMs() : null,
        }),
      });

      if (startup.progressive) {
        void runProgressiveStartup();
      } else {
        // Render initial HUD state immediately on synchronous headless path
        hud.update(context.input.getSnapshot().gamepadConnected);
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
          renderer.cancelWave1ModelLoad();
          if (
            typeof document !== "undefined" &&
            typeof document.removeEventListener === "function"
          ) {
            document.removeEventListener("pointerlockchange", handlePointerLockChange);
            document.removeEventListener("pointerlockerror", handlePointerLockError);
          }
          releasePointerLock();
          context.input.setMouseRightAsTriggerLeft?.(true);
          if (typeof canvas.removeEventListener === "function") {
            canvas.removeEventListener("mousedown", handleCanvasMouseDown);
            canvas.removeEventListener("click", handleCanvasClick);
          }
          if (typeof window !== "undefined") {
            window.removeEventListener("mousemove", handleMouseMove);
          }
          sound.dispose();
          hud.dispose();
          renderer.dispose();
        },
      };
    },
  });
}
