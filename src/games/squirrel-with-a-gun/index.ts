import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { mountBabylonGame } from "../../shared/babylonHost.ts";
import type { InputSnapshot } from "../../shared/input.ts";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import type { CustomGameContext, GameRuntimeHandle } from "../../shared/types.ts";
import { GAME_ID, GAME_TITLE, WEAPON_ORDER, type WeaponId } from "./config.ts";
import { SquirrelHud } from "./hud.ts";
import { isLevelId } from "./levels.ts";
import { SquirrelSimulation, type SimEvent } from "./simulation.ts";
import { SquirrelSoundPlayer } from "./sound.ts";
import { SquirrelWorldRenderer } from "./worldRenderer.ts";

const FIXED_STEP_SECONDS = 1 / 60;

export interface SquirrelWithAGunOptions {
  readonly engineFactory?: (canvas: HTMLCanvasElement) => AbstractEngine;
  readonly modelLoader?: ModelContainerLoader;
  readonly startInMenu?: boolean;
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
      const sim = new SquirrelSimulation(options.startInMenu ?? true);
      const renderer = new SquirrelWorldRenderer(scene, sim, {
        ...(options.modelLoader ? { modelLoader: options.modelLoader } : {}),
      });
      const hud = new SquirrelHud(container, sim);
      hud.resize(fittedWidth, fittedHeight);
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

      const dispatchEvents = (events: readonly SimEvent[]): void => {
        renderer.handleEvents(events);
        for (const ev of events) {
          switch (ev.type) {
            case "weapon-fired": {
              sound.playWeaponFire(ev.weaponId);
              const heavy = ev.weaponId === "shotgun" || ev.weaponId === "rocket";
              context.input.rumble?.({
                durationMs: heavy ? 175 : ev.weaponId === "smg" ? 55 : 95,
                weakMagnitude: heavy ? 0.85 : ev.weaponId === "smg" ? 0.32 : 0.45,
                strongMagnitude: heavy ? 0.78 : ev.weaponId === "smg" ? 0.16 : 0.25,
              });
              break;
            }
            case "reload-start":
              sound.playReloadStart();
              break;
            case "reload-complete":
              sound.playReloadComplete();
              break;
            case "acorn-pickup":
              sound.playAcornPickup(ev.golden);
              if (ev.golden) {
                context.input.rumble?.({
                  durationMs: 240,
                  weakMagnitude: 0.55,
                  strongMagnitude: 0.65,
                });
              }
              break;
            case "weapon-unlock":
              sound.playAcornPickup(true);
              context.input.rumble?.({
                durationMs: 180,
                weakMagnitude: 0.5,
                strongMagnitude: 0.45,
              });
              break;
            case "agent-alert":
              sound.playAgentAlert();
              break;
            case "agent-hit":
              sound.playAgentHit(ev.crit);
              if (ev.crit || ev.staggered) {
                context.input.rumble?.({
                  durationMs: 110,
                  weakMagnitude: 0.48,
                  strongMagnitude: 0.3,
                });
              }
              break;
            case "squirrel-bite":
              sound.playBite();
              context.input.rumble?.({
                durationMs: 130,
                weakMagnitude: 0.6,
                strongMagnitude: 0.45,
              });
              break;
            case "takedown-start":
              sound.playTakedownStart();
              context.input.rumble?.({
                durationMs: 160,
                weakMagnitude: 0.45,
                strongMagnitude: 0.6,
              });
              break;
            case "takedown-impact":
              sound.playTakedownImpact();
              context.input.rumble?.({
                durationMs: 280,
                weakMagnitude: 0.85,
                strongMagnitude: 0.95,
              });
              break;
            case "explosion":
              sound.playExplosion();
              context.input.rumble?.({
                durationMs: 260,
                weakMagnitude: 0.82,
                strongMagnitude: 0.9,
              });
              break;
            case "umbrella-bounce":
              sound.playUmbrellaBounce();
              context.input.rumble?.({
                durationMs: 120,
                weakMagnitude: 0.42,
                strongMagnitude: 0.35,
              });
              break;
            case "trash-bin-hit":
              sound.playAgentHit(false);
              break;
            case "target-hit":
              sound.playTargetHit(ev.wingCleared);
              context.input.rumble?.({
                durationMs: ev.wingCleared ? 200 : 85,
                weakMagnitude: ev.wingCleared ? 0.55 : 0.32,
                strongMagnitude: ev.wingCleared ? 0.5 : 0.18,
              });
              break;
            case "water-splash":
              sound.playWaterSplash();
              context.input.rumble?.({
                durationMs: 95,
                weakMagnitude: 0.32,
                strongMagnitude: 0.18,
              });
              break;
            case "slide-complete":
              sound.playSlideWhoosh(ev.allCompleted);
              context.input.rumble?.({
                durationMs: ev.allCompleted ? 240 : 140,
                weakMagnitude: ev.allCompleted ? 0.6 : 0.42,
                strongMagnitude: ev.allCompleted ? 0.65 : 0.32,
              });
              break;
            case "hazard-respawn":
              if (ev.kind === "lava") {
                sound.playLavaSizzle();
              } else {
                sound.playPlayerDamaged();
              }
              context.input.rumble?.({
                durationMs: 220,
                weakMagnitude: 0.72,
                strongMagnitude: 0.78,
              });
              break;
            case "tank-fire":
              sound.playTankCannon();
              context.input.rumble?.({
                durationMs: 210,
                weakMagnitude: 0.65,
                strongMagnitude: 0.8,
              });
              break;
            case "tank-tread-hit":
              sound.playAgentHit(ev.destroyed);
              context.input.rumble?.({
                durationMs: ev.destroyed ? 180 : 85,
                weakMagnitude: ev.destroyed ? 0.65 : 0.38,
                strongMagnitude: ev.destroyed ? 0.6 : 0.22,
              });
              break;
            case "tank-stunned":
              sound.playTankStun();
              context.input.rumble?.({
                durationMs: 260,
                weakMagnitude: 0.68,
                strongMagnitude: 0.78,
              });
              break;
            case "tank-hatch-hit":
              if (ev.defeated) {
                sound.playTankDefeated();
                context.input.rumble?.({
                  durationMs: 380,
                  weakMagnitude: 0.85,
                  strongMagnitude: 0.95,
                });
              } else {
                sound.playTankHatchHit(ev.phaseCleared);
                context.input.rumble?.({
                  durationMs: ev.phaseCleared ? 280 : 110,
                  weakMagnitude: ev.phaseCleared ? 0.75 : 0.5,
                  strongMagnitude: ev.phaseCleared ? 0.85 : 0.35,
                });
              }
              break;
            case "player-damaged":
              sound.playPlayerDamaged();
              context.input.rumble?.({
                durationMs: 200,
                weakMagnitude: 0.72,
                strongMagnitude: 0.82,
              });
              break;
            case "player-dash":
              sound.playDash();
              break;
            case "player-jump":
              sound.playJump();
              break;
            case "vault-unlocked":
              sound.playAcornPickup(true);
              break;
            case "victory":
              sound.playVictory();
              context.input.rumble?.({
                durationMs: 320,
                weakMagnitude: 0.55,
                strongMagnitude: 0.7,
              });
              break;
            case "defeat":
              sound.playDefeat();
              context.input.rumble?.({
                durationMs: 300,
                weakMagnitude: 0.6,
                strongMagnitude: 0.8,
              });
              break;
            case "ui-move":
              context.uiSounds?.playMove();
              break;
            case "ui-confirm":
              context.uiSounds?.playConfirm();
              break;
            case "ui-back":
              context.uiSounds?.playBack();
              break;
            case "agent-shot":
              break;
          }
        }
      };

      const handleCanvasMouseDown = (event: MouseEvent): void => {
        if (event.button !== 0 || sim.mode !== "playing" || debugPanelOpen) {
          return;
        }
        if (
          typeof document !== "undefined" &&
          document.pointerLockElement !== canvas &&
          typeof canvas.requestPointerLock === "function"
        ) {
          // Latch firing until mouse button is released so acquiring pointer lock never wastes a shot
          fireLockUntilRelease = true;
        }
      };

      const handleCanvasClick = (): void => {
        if (sim.mode !== "playing" || debugPanelOpen) {
          return;
        }
        if (
          typeof document !== "undefined" &&
          document.pointerLockElement !== canvas &&
          typeof canvas.requestPointerLock === "function"
        ) {
          fireLockUntilRelease = true;
          try {
            const result: unknown = canvas.requestPointerLock();
            if (result && typeof (result as Promise<void>).catch === "function") {
              void (result as Promise<void>).catch(() => {});
            }
          } catch {
            // Headless or browser-blocked pointer lock
          }
        }
      };

      const handlePointerLockChange = (): void => {
        const locked = isPointerLocked();
        if (wasPointerLocked && !locked) {
          const shouldIgnore =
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
        }
        wasPointerLocked = locked;
      };

      const handleMouseMove = (event: MouseEvent): void => {
        if (sim.mode !== "playing" || sim.frozen || sim.debugPanelPaused || debugPanelOpen) {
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
      }
      if (typeof window !== "undefined") {
        window.addEventListener("mousemove", handleMouseMove);
      }

      const syncFrameVisuals = (dtSeconds = 0): void => {
        renderer.update(dtSeconds);
        hud.update(isXboxControlsActive(), isPointerLocked());
      };

      const stepFrame = (dtSeconds: number): void => {
        const rawSnap = context.input.getSnapshot();
        let snap: InputSnapshot = rawSnap;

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
          releasePointerLock();
          context.returnToLauncher();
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
            hud.update(isXboxControlsActive(), isPointerLocked());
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
            modelsReady: renderer.areModelsReady(),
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

      syncFrameVisuals(0);

      return {
        onUpdate(dtSeconds: number): void {
          stepFrame(dtSeconds);
        },
        onResize(width: number, height: number): void {
          hud.resize(width, height);
        },
        onDispose(): void {
          sim.debugPanelPaused = false;
          if (
            typeof document !== "undefined" &&
            typeof document.removeEventListener === "function"
          ) {
            document.removeEventListener("pointerlockchange", handlePointerLockChange);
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
