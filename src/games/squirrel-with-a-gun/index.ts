import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { mountBabylonGame } from "../../shared/babylonHost.ts";
import {
  createBabylonStartupSession,
  shouldUseProgressiveLoading,
  type BabylonLoadingTheme,
} from "../../shared/babylonLoading.ts";
import { createEmptyActionMap, type InputSnapshot } from "../../shared/input.ts";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import type { CustomGameContext, GameRuntimeHandle } from "../../shared/types.ts";
import { GAME_ID, GAME_TITLE, WEAPON_ORDER, type WeaponId } from "./config.ts";
import { SquirrelHud } from "./hud.ts";
import { isLevelId } from "./levels.ts";
import { SquirrelSimulation, type SimEvent } from "./simulation.ts";
import { SquirrelSoundPlayer } from "./sound.ts";
import { SquirrelWorldRenderer } from "./worldRenderer.ts";

const FIXED_STEP_SECONDS = 1 / 60;

const SQUIRREL_LOADING_THEME: BabylonLoadingTheme = {
  background: "radial-gradient(ellipse at 50% 22%, #132c47 0%, #0f172a 56%, #090f1c 100%)",
  cardBackground: "rgba(15, 23, 42, 0.94)",
  cardBorder: "rgba(251, 191, 36, 0.52)",
  accentColor: "#fbbf24",
  barGradient: "linear-gradient(90deg, #d97706, #fbbf24, #fde047)",
  titleColor: "#ffffff",
  eyebrowColor: "#38bdf8",
  subtitleColor: "#fef08a",
  stageColor: "#f8fafc",
  detailColor: "#94a3b8",
  keycapBg: "rgba(251, 191, 36, 0.16)",
  keycapBorder: "rgba(251, 191, 36, 0.5)",
  titleShadow: "0 4px 20px rgba(251, 191, 36, 0.35)",
};

export interface SquirrelWithAGunOptions {
  readonly engineFactory?: (canvas: HTMLCanvasElement) => AbstractEngine;
  readonly modelLoader?: ModelContainerLoader;
  readonly startInMenu?: boolean;
  readonly progressiveLoading?: boolean;
  readonly yieldFrame?: () => Promise<void>;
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

function isWeaponId(value: unknown): value is WeaponId {
  return typeof value === "string" && (WEAPON_ORDER as readonly string[]).includes(value);
}

export function mountSquirrelWithAGun(
  container: HTMLElement,
  context: CustomGameContext,
  options: SquirrelWithAGunOptions = {},
): GameRuntimeHandle {
  return mountBabylonGame(container, context, {
    gameId: GAME_ID,
    clearColor: Color4.FromHexString("#7ec8f8ff"),
    engineFactory: options.engineFactory,
    setup({ scene, canvas, fittedWidth, fittedHeight }) {
      const useProgressiveLoading = shouldUseProgressiveLoading(scene, options.progressiveLoading);

      const sim = new SquirrelSimulation(options.startInMenu ?? true);
      const renderer = new SquirrelWorldRenderer(scene, sim, {
        ...(options.modelLoader ? { modelLoader: options.modelLoader } : {}),
        deferBuild: useProgressiveLoading,
      });
      const hud = new SquirrelHud(container, sim);
      hud.resize(fittedWidth, fittedHeight);

      let returnedToLauncher = false;
      // Mount startup session AFTER SquirrelHud so hud.test.ts container.children[0] invariant stays untouched
      const startup = createBabylonStartupSession({
        scene,
        container,
        camera: renderer.getCamera(),
        progressiveLoading: useProgressiveLoading,
        ...(options.yieldFrame ? { yieldFrame: options.yieldFrame } : {}),
        isContextCancelled: () => returnedToLauncher,
        postLoadGuardFrames: 2,
        overlay: {
          gameId: GAME_ID,
          eyebrow: "STAGE 1 • COOKOUT CUL-DE-SAC",
          title: "SQUIRREL WITH A GUN",
          subtitle: "Recoil Jetpack · Disarm Agents · Steal the Golden Acorns",
          initialStage: "INITIALIZING",
          initialDetail: "Preparing sunlit cul-de-sac...",
          theme: SQUIRREL_LOADING_THEME,
          initialWidth: fittedWidth,
          initialHeight: fittedHeight,
          visibleInitially: true,
        },
      });

      const sound = new SquirrelSoundPlayer(context.getAudioContext);

      // Keep RMB mapped to triggerLeft (LT) for Aim-Down-Sights
      context.input.setMouseRightAsTriggerLeft?.(true);

      let debugPanelOpen = false;
      let debugInputModeOverride: "xbox" | "keyboard-mouse" | null = null;
      let fireLockUntilRelease = false;
      let suppressNextPauseToggle = false;
      let prevSimMode = sim.mode;
      let pendingMouseDx = 0;
      let pendingMouseDy = 0;
      let wasPointerLocked =
        typeof document !== "undefined" && document.pointerLockElement === canvas;
      let intentionalPointerUnlock = false;
      let pointerLockBlocked = false;

      const isPointerLocked = (): boolean =>
        typeof document !== "undefined" && document.pointerLockElement === canvas;

      const isXboxControlsActive = (): boolean => {
        if (debugInputModeOverride !== null) {
          return debugInputModeOverride === "xbox";
        }
        const activeBinding = context.input.getLastActiveBinding?.();
        if (activeBinding) {
          return activeBinding.kind === "gamepad";
        }
        return context.input.getSnapshot().gamepadConnected;
      };

      const releasePointerLock = (): void => {
        if (isPointerLocked()) {
          intentionalPointerUnlock = true;
          exitPointerLockIfOwned(canvas);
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

      const syncLoadingHints = (): void => {
        startup.tickLoading(context.input, {
          debugPaused: true,
          debugInputModeOverride,
          onCancel: triggerReturnToLauncher,
        });
      };

      const playedSoundKeys = new Set<string>();

      const dispatchEvents = (events: readonly SimEvent[]): void => {
        renderer.handleEvents(events);
        playedSoundKeys.clear();
        let rumbleDurationMs = 0;
        let rumbleWeak = 0;
        let rumbleStrong = 0;

        const playOnce = (key: string, fn: () => void): void => {
          if (playedSoundKeys.has(key)) {
            return;
          }
          playedSoundKeys.add(key);
          fn();
        };

        const queueRumble = (
          durationMs: number,
          weakMagnitude: number,
          strongMagnitude: number,
        ): void => {
          if (durationMs > rumbleDurationMs) rumbleDurationMs = durationMs;
          if (weakMagnitude > rumbleWeak) rumbleWeak = weakMagnitude;
          if (strongMagnitude > rumbleStrong) rumbleStrong = strongMagnitude;
        };

        for (const ev of events) {
          switch (ev.type) {
            case "weapon-fired": {
              playOnce(`weapon-fired:${ev.weaponId}`, () => {
                sound.playWeaponFire(ev.weaponId);
              });
              const heavy = ev.weaponId === "shotgun" || ev.weaponId === "rocket";
              queueRumble(
                heavy ? 175 : ev.weaponId === "smg" ? 55 : 95,
                heavy ? 0.85 : ev.weaponId === "smg" ? 0.32 : 0.45,
                heavy ? 0.78 : ev.weaponId === "smg" ? 0.16 : 0.25,
              );
              break;
            }
            case "reload-start":
              playOnce("reload-start", () => {
                sound.playReloadStart();
              });
              break;
            case "reload-complete":
              playOnce("reload-complete", () => {
                sound.playReloadComplete();
              });
              break;
            case "acorn-pickup":
              playOnce(ev.golden ? "acorn-golden" : "acorn-brown", () => {
                sound.playAcornPickup(ev.golden);
              });
              if (ev.golden) {
                queueRumble(240, 0.55, 0.65);
              }
              break;
            case "weapon-unlock":
              playOnce("weapon-unlock", () => {
                sound.playAcornPickup(true);
              });
              queueRumble(180, 0.5, 0.45);
              break;
            case "agent-alert":
              playOnce("agent-alert", () => {
                sound.playAgentAlert();
              });
              break;
            case "agent-hit":
              playOnce(ev.crit ? "agent-hit:crit" : "agent-hit:body", () => {
                sound.playAgentHit(ev.crit);
              });
              if (ev.crit || ev.staggered) {
                queueRumble(110, 0.48, 0.3);
              }
              break;
            case "squirrel-bite":
              playOnce("squirrel-bite", () => {
                sound.playBite();
              });
              queueRumble(130, 0.6, 0.45);
              break;
            case "takedown-start":
              playOnce("takedown-start", () => {
                sound.playTakedownStart();
              });
              queueRumble(160, 0.45, 0.6);
              break;
            case "takedown-impact":
              playOnce("takedown-impact", () => {
                sound.playTakedownImpact();
              });
              queueRumble(280, 0.85, 0.95);
              break;
            case "explosion":
              playOnce("explosion", () => {
                sound.playExplosion();
              });
              queueRumble(260, 0.82, 0.9);
              break;
            case "umbrella-bounce":
              playOnce("umbrella-bounce", () => {
                sound.playUmbrellaBounce();
              });
              queueRumble(120, 0.42, 0.35);
              break;
            case "trash-bin-hit":
              playOnce("trash-bin-hit", () => {
                sound.playAgentHit(false);
              });
              break;
            case "target-hit":
              playOnce(ev.wingCleared ? "target-hit:clear" : "target-hit", () => {
                sound.playTargetHit(ev.wingCleared);
              });
              queueRumble(
                ev.wingCleared ? 200 : 85,
                ev.wingCleared ? 0.55 : 0.32,
                ev.wingCleared ? 0.5 : 0.18,
              );
              break;
            case "water-splash":
              playOnce("water-splash", () => {
                sound.playWaterSplash();
              });
              queueRumble(95, 0.32, 0.18);
              break;
            case "slide-complete":
              playOnce(ev.allCompleted ? "slide-complete:all" : "slide-complete", () => {
                sound.playSlideWhoosh(ev.allCompleted);
              });
              queueRumble(
                ev.allCompleted ? 240 : 140,
                ev.allCompleted ? 0.6 : 0.42,
                ev.allCompleted ? 0.65 : 0.32,
              );
              break;
            case "hazard-respawn":
              playOnce(`hazard-respawn:${ev.kind}`, () => {
                if (ev.kind === "lava") {
                  sound.playLavaSizzle();
                } else {
                  sound.playPlayerDamaged();
                }
              });
              queueRumble(220, 0.72, 0.78);
              break;
            case "tank-fire":
              playOnce("tank-fire", () => {
                sound.playTankCannon();
              });
              queueRumble(210, 0.65, 0.8);
              break;
            case "tank-tread-hit":
              playOnce(ev.destroyed ? "tank-tread-hit:destroyed" : "tank-tread-hit", () => {
                sound.playAgentHit(ev.destroyed);
              });
              queueRumble(
                ev.destroyed ? 180 : 85,
                ev.destroyed ? 0.65 : 0.38,
                ev.destroyed ? 0.6 : 0.22,
              );
              break;
            case "tank-stunned":
              playOnce("tank-stunned", () => {
                sound.playTankStun();
              });
              queueRumble(260, 0.68, 0.78);
              break;
            case "tank-hatch-hit":
              if (ev.defeated) {
                playOnce("tank-hatch-hit:defeated", () => {
                  sound.playTankDefeated();
                });
                queueRumble(380, 0.85, 0.95);
              } else {
                playOnce(ev.phaseCleared ? "tank-hatch-hit:clear" : "tank-hatch-hit", () => {
                  sound.playTankHatchHit(ev.phaseCleared);
                });
                queueRumble(
                  ev.phaseCleared ? 280 : 110,
                  ev.phaseCleared ? 0.75 : 0.5,
                  ev.phaseCleared ? 0.85 : 0.35,
                );
              }
              break;
            case "player-damaged":
              playOnce("player-damaged", () => {
                sound.playPlayerDamaged();
              });
              queueRumble(200, 0.72, 0.82);
              break;
            case "player-dash":
              playOnce("player-dash", () => {
                sound.playDash();
              });
              break;
            case "player-jump":
              playOnce("player-jump", () => {
                sound.playJump();
              });
              break;
            case "vault-unlocked":
              playOnce("vault-unlocked", () => {
                sound.playAcornPickup(true);
              });
              break;
            case "victory":
              playOnce("victory", () => {
                sound.playVictory();
              });
              queueRumble(320, 0.55, 0.7);
              break;
            case "defeat":
              playOnce("defeat", () => {
                sound.playDefeat();
              });
              queueRumble(300, 0.6, 0.8);
              break;
            case "ui-move":
              playOnce("ui-move", () => {
                context.uiSounds?.playMove();
              });
              break;
            case "ui-confirm":
              playOnce("ui-confirm", () => {
                context.uiSounds?.playConfirm();
              });
              break;
            case "ui-back":
              playOnce("ui-back", () => {
                context.uiSounds?.playBack();
              });
              break;
            case "agent-shot":
              break;
          }
        }

        if (rumbleDurationMs > 0) {
          context.input.rumble?.({
            durationMs: rumbleDurationMs,
            weakMagnitude: rumbleWeak,
            strongMagnitude: rumbleStrong,
          });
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
          // Latch firing until mouse button is released so acquiring pointer lock never wastes a shot
          fireLockUntilRelease = true;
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
            fireLockUntilRelease = true;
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
                  fireLockUntilRelease = false;
                },
              );
            }
          } catch {
            // Headless, WebView2-blocked, or post-Escape cooldown pointer lock rejection
            pointerLockBlocked = true;
            fireLockUntilRelease = false;
          }
        }
      };

      const handlePointerLockError = (): void => {
        pointerLockBlocked = true;
        fireLockUntilRelease = false;
      };

      const handlePointerLockChange = (): void => {
        const locked = isPointerLocked();
        if (wasPointerLocked && !locked) {
          const shouldIgnore =
            startup.isLoading() ||
            intentionalPointerUnlock ||
            debugPanelOpen ||
            sim.frozen ||
            sim.debugPanelPaused ||
            sim.mode !== "playing";
          intentionalPointerUnlock = false;
          if (!shouldIgnore) {
            suppressNextPauseToggle = true;
            sim.setPaused(true);
            hud.update(isXboxControlsActive(), false);
          }
        } else if (locked) {
          intentionalPointerUnlock = false;
          pointerLockBlocked = false;
        }
        wasPointerLocked = locked;
      };

      const handleMouseMove = (event: MouseEvent): void => {
        if (
          startup.isLoading() ||
          sim.mode !== "playing" ||
          sim.frozen ||
          sim.debugPanelPaused ||
          debugPanelOpen
        ) {
          return;
        }
        if (isPointerLocked()) {
          pendingMouseDx += event.movementX;
          pendingMouseDy += event.movementY;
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

      const syncFrameVisuals = (dtSeconds = 0): void => {
        if (startup.isLoading()) {
          syncLoadingHints();
          return;
        }
        renderer.update(dtSeconds);
        hud.update(isXboxControlsActive(), isPointerLocked());
      };

      const finishProgressiveLoading = (): void => {
        startup.finish();
        hud.update(isXboxControlsActive(), isPointerLocked());
      };

      const runProgressiveStartup = async (): Promise<void> => {
        if (!startup.progressive) {
          return;
        }
        try {
          // Stage 0 (0% -> 8%): yield 1 frame to paint opaque overlay, then kick off Stage-1 10-GLB concurrent fetch
          startup.setProgress(0.02, "INITIALIZING", "Preparing sunlit cul-de-sac...");
          await startup.yielder.yieldFrame();
          if (startup.isCancelled()) {
            return;
          }

          const totalInitialModels = renderer.getInitialModelCount();
          startup.setProgress(
            0.08,
            "LOADING MODELS",
            `Loading 3D assets (0/${String(totalInitialModels)})...`,
          );

          const modelQueue = renderer.startInitialModelLoad({
            concurrency: 6,
            onProgress: (loaded, total) => {
              if (startup.isCancelled()) {
                return;
              }
              const ratio = total > 0 ? loaded / total : 1;
              const progress = 0.08 + ratio * (0.62 - 0.08);
              startup.setProgress(
                progress,
                "LOADING MODELS",
                `Loading 3D assets (${String(loaded)}/${String(total)})...`,
              );
            },
          });
          startup.trackQueue(modelQueue);

          // Stage 1 (8% -> 62%): await Stage-1 10 GLBs (boss-tank remains Stage-5 lazy)
          const completed = await modelQueue.promise;
          startup.untrackQueue(modelQueue);
          if (!completed || startup.isCancelled()) {
            return;
          }

          // Stage 2 (62% -> 84%): build persistent rigs/VFX pools, yield, then build Stage 1 neighborhood & mount models
          startup.setProgress(0.62, "BUILDING SQUIRREL", "Rigging hero squirrel and VFX pools...");
          renderer.buildPersistentSystems();
          startup.setProgress(0.72, "BUILDING NEIGHBORHOOD", "Constructing Cookout Cul-de-Sac...");
          await startup.yielder.yieldFrame();
          if (startup.isCancelled()) {
            return;
          }

          renderer.buildInitialStageAndPopulateModels();
          startup.setProgress(0.84, "WARMING SHADERS", "Compiling scene shaders...");
          await startup.yielder.yieldFrame();
          if (startup.isCancelled()) {
            return;
          }

          // Stage 3 (84% -> 100%): restore camera/shadows, 2-pass wide-FOV shader warmup, clean frame & reveal
          startup.restoreRenderMute();
          renderer.runShaderWarmup(() => startup.isCancelled());
          if (startup.isCancelled()) {
            return;
          }

          startup.setProgress(1, "READY", "Lock and load!");
          finishProgressiveLoading();
        } catch {
          startup.restoreRenderMute();
          if (startup.isCancelled()) {
            return;
          }
          renderer.buildPersistentSystems();
          renderer.buildInitialStageAndPopulateModels();
          renderer.update(0);
          finishProgressiveLoading();
        }
      };

      const stepFrame = (dtSeconds: number): void => {
        if (
          startup.tickLoading(context.input, {
            debugPaused: debugPanelOpen || sim.debugPanelPaused,
            debugInputModeOverride,
            onCancel: triggerReturnToLauncher,
          })
        ) {
          pendingMouseDx = 0;
          pendingMouseDy = 0;
          return;
        }

        const rawSnap = context.input.getSnapshot();
        let snap: InputSnapshot = rawSnap;

        if (startup.consumePostLoadGuard()) {
          snap = {
            ...snap,
            held: {
              ...snap.held,
              triggerRight: false,
              confirm: false,
              cancel: false,
              pause: false,
            },
            justPressed: createEmptyActionMap(),
          };
        }

        // If an HTML overlay button transitioned into gameplay while LMB is still held, latch fire until release
        if (prevSimMode !== "playing" && sim.mode === "playing" && rawSnap.held.triggerRight) {
          fireLockUntilRelease = true;
        }

        if (suppressNextPauseToggle) {
          suppressNextPauseToggle = false;
          if (snap.justPressed.pause || snap.justPressed.cancel) {
            snap = {
              ...snap,
              justPressed: {
                ...snap.justPressed,
                pause: false,
                cancel: false,
              },
            };
          }
        }

        if (fireLockUntilRelease) {
          if (!rawSnap.held.triggerRight) {
            fireLockUntilRelease = false;
          } else {
            snap = {
              ...snap,
              held: { ...snap.held, triggerRight: false },
              justPressed: { ...snap.justPressed, triggerRight: false },
            };
          }
        }

        const mouseDx = pendingMouseDx;
        const mouseDy = pendingMouseDy;
        pendingMouseDx = 0;
        pendingMouseDy = 0;

        sim.step(dtSeconds, snap, mouseDx, mouseDy);

        if (sim.returnToLauncherRequested) {
          const exitEvents = sim.consumeEvents();
          if (exitEvents.length > 0) {
            dispatchEvents(exitEvents);
          }
          triggerReturnToLauncher();
          return;
        }

        if (sim.mode !== "playing") {
          releasePointerLock();
        }

        prevSimMode = sim.mode;

        const events = sim.consumeEvents();
        if (events.length > 0) {
          dispatchEvents(events);
        }

        syncFrameVisuals(dtSeconds);
      };

      const runStepFrame = (dtArg?: unknown): void => {
        const dt =
          typeof dtArg === "number" && Number.isFinite(dtArg) && dtArg >= 0
            ? dtArg
            : FIXED_STEP_SECONDS;
        const prevFrozen = sim.frozen;
        const prevDebugPaused = sim.debugPanelPaused;
        sim.frozen = false;
        sim.debugPanelPaused = false;
        stepFrame(dt);
        sim.frozen = prevFrozen;
        sim.debugPanelPaused = prevDebugPaused;
      };

      context.debug?.register({
        gameId: GAME_ID,
        title: GAME_TITLE,
        onPanelOpenChange(open: boolean) {
          debugPanelOpen = open;
          sim.debugPanelPaused = open;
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
              runStepFrame(FIXED_STEP_SECONDS);
            },
          },
          {
            kind: "action",
            id: "giveAllWeapons",
            label: "Give All 4 Weapons",
            run: () => {
              sim.giveAllWeapons();
              syncFrameVisuals(0);
            },
          },
          {
            kind: "action",
            id: "refillReloadCircles",
            label: "Refill Reload Circles",
            run: () => {
              sim.refillReloadCircles();
              syncFrameVisuals(0);
            },
          },
          {
            kind: "action",
            id: "nextStage",
            label: "Next Stage",
            run: () => {
              sim.cycleLevel(1, sim.mode === "menu");
              const events = sim.consumeEvents();
              if (events.length > 0) {
                dispatchEvents(events);
              }
              syncFrameVisuals(0);
            },
          },
          {
            kind: "action",
            id: "resetRun",
            label: "Restart Heist",
            run: () => {
              sim.reset(false);
              syncFrameVisuals(0);
            },
          },
        ],
        actions: {
          freezeSim: (value: unknown) => {
            if (typeof value === "boolean") {
              sim.frozen = value;
            }
          },
          stepFrame: (dt?: unknown) => {
            runStepFrame(dt);
          },
          resetRun: (startInMenu?: unknown) => {
            sim.reset(startInMenu === true);
            syncFrameVisuals(0);
          },
          setLevel: (levelId: unknown, startInMenu?: unknown) => {
            if (isLevelId(levelId)) {
              sim.setLevel(levelId, startInMenu === true);
              syncFrameVisuals(0);
            }
          },
          setBossTankStunned: () => {
            if (sim.setBossTankStunned()) {
              const events = sim.consumeEvents();
              if (events.length > 0) {
                dispatchEvents(events);
              }
              syncFrameVisuals(0);
            }
          },
          startGame: () => {
            sim.startGame();
            const events = sim.consumeEvents();
            if (events.length > 0) {
              dispatchEvents(events);
            }
            syncFrameVisuals(0);
          },
          setPose: (x: unknown, y: unknown, z: unknown, yaw?: unknown, pitch?: unknown) => {
            if (typeof x === "number" && typeof y === "number" && typeof z === "number") {
              sim.setPose(
                x,
                y,
                z,
                typeof yaw === "number" ? yaw : undefined,
                typeof pitch === "number" ? pitch : undefined,
              );
              syncFrameVisuals(0);
            }
          },
          setWeapon: (weaponId: unknown) => {
            if (isWeaponId(weaponId)) {
              sim.setWeapon(weaponId);
              syncFrameVisuals(0);
            }
          },
          setAds: (active: unknown) => {
            if (typeof active === "boolean") {
              sim.setAds(active);
              syncFrameVisuals(0);
            }
          },
          setAmmo: (ammo: unknown, reloadCircles?: unknown) => {
            if (typeof ammo === "number") {
              sim.setAmmo(ammo, typeof reloadCircles === "number" ? reloadCircles : undefined);
              syncFrameVisuals(0);
            }
          },
          giveAllWeapons: () => {
            sim.giveAllWeapons();
            syncFrameVisuals(0);
          },
          refillReloadCircles: () => {
            sim.refillReloadCircles();
            syncFrameVisuals(0);
          },
          collectGoldenAcorn: (index: unknown) => {
            if (typeof index === "number") {
              sim.collectGoldenAcorn(index);
              const events = sim.consumeEvents();
              if (events.length > 0) {
                dispatchEvents(events);
              }
              syncFrameVisuals(0);
            }
          },
          setAirborneJetpackPreview: () => {
            sim.setAirborneJetpackPreview();
            syncFrameVisuals(0);
          },
          triggerTakedownState: () => {
            sim.triggerTakedownState();
            syncFrameVisuals(0);
          },
          triggerTakedownPreview: () => {
            sim.triggerTakedownState();
            syncFrameVisuals(0);
          },
          triggerVictory: () => {
            sim.triggerVictory();
            const events = sim.consumeEvents();
            if (events.length > 0) {
              dispatchEvents(events);
            }
            syncFrameVisuals(0);
          },
          triggerDefeat: () => {
            sim.triggerDefeat();
            const events = sim.consumeEvents();
            if (events.length > 0) {
              dispatchEvents(events);
            }
            syncFrameVisuals(0);
          },
          setPaused: (paused: unknown) => {
            if (typeof paused === "boolean") {
              sim.setPaused(paused);
              syncFrameVisuals(0);
            }
          },
          setInputMode: (mode: unknown) => {
            if (mode === "xbox" || mode === "keyboard-mouse") {
              debugInputModeOverride = mode;
            } else {
              debugInputModeOverride = null;
            }
            if (startup.isLoading()) {
              syncLoadingHints();
            } else {
              hud.update(isXboxControlsActive(), isPointerLocked());
            }
          },
          clearToast: () => {
            sim.clearToast();
            hud.update(isXboxControlsActive(), isPointerLocked());
          },
        },
        getState: () => {
          const base = sim.getDebugState();
          return {
            runtime: "babylon",
            ...base,
            loading: startup.isLoading(),
            loadingProgress: startup.getProgress(),
            coldLoadMs: startup.progressive ? startup.getColdLoadMs() : null,
            modelsReady: !startup.isLoading() && renderer.areModelsReady(),
            loadedModels: renderer.getLoadedModelCount(),
            totalModels: renderer.getTotalModelCount(),
            totalGoldenAcorns: sim.goldenAcorns.length,
            weapon: sim.player.equippedWeapon,
            activeTakedown: sim.activeTakedown !== null,
            player: {
              x: Number(sim.player.x.toFixed(2)),
              y: Number(sim.player.y.toFixed(2)),
              z: Number(sim.player.z.toFixed(2)),
              yaw: Number(sim.player.yaw.toFixed(3)),
              pitch: Number(sim.player.pitch.toFixed(3)),
              grounded: sim.player.grounded,
            },
            inputMode: isXboxControlsActive() ? "xbox" : "keyboard-mouse",
          };
        },
      });

      if (startup.progressive) {
        syncLoadingHints();
        void runProgressiveStartup();
      } else {
        syncFrameVisuals(0);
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
          if (
            typeof document !== "undefined" &&
            typeof document.removeEventListener === "function"
          ) {
            document.removeEventListener("pointerlockchange", handlePointerLockChange);
            document.removeEventListener("pointerlockerror", handlePointerLockError);
          }
          releasePointerLock();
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
