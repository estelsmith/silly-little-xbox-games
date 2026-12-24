import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { mountBabylonGame } from "../../shared/babylonHost.ts";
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
import { getBrowserStorage, type SaveStorage } from "./saveData.ts";
import { DigSimulation, type SimEvent } from "./simulation.ts";
import { DigSoundPlayer } from "./sound.ts";
import { WorldRenderer } from "./worldRenderer.ts";

const FIXED_STEP_SECONDS = 1 / 60;
const MAX_MOUSE_LOOK_DELTA_PX = 120;

export interface ImDigginYourHoleOptions {
  readonly engineFactory?: (canvas: HTMLCanvasElement) => AbstractEngine;
  readonly seed?: number;
  readonly storage?: SaveStorage | null;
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
      const renderer = new WorldRenderer(scene, sim);
      const hud = new DigHud(container, sim);
      hud.resize(fittedWidth, fittedHeight);
      const sound = new DigSoundPlayer(context.getAudioContext);

      // Reserve right-click exclusively for camera look; keep keyboard E / gamepad LT for Jetpack
      context.input.setMouseRightAsTriggerLeft?.(false);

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
        if (event.button !== 0 || sim.mode !== "playing" || debugPanelOpen) {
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
        if (sim.mode !== "playing" || debugPanelOpen) {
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
        if (sim.mode !== "playing" || sim.frozen || debugPanelOpen) {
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

      const stepFrame = (dtSeconds: number): void => {
        const snap = context.input.getSnapshot();
        sim.update(dtSeconds, snap);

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
          modelsReady: renderer.areModelsReady(),
          loadedModels: renderer.getLoadedModelCount(),
        }),
      });

      // Render initial HUD state immediately
      hud.update(context.input.getSnapshot().gamepadConnected);

      return {
        onUpdate(dtSeconds: number): void {
          stepFrame(dtSeconds);
        },
        onResize(width: number, height: number): void {
          hud.resize(width, height);
        },
        onDispose(): void {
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
