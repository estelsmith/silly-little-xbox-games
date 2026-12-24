import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { mountBabylonGame } from "../../shared/babylonHost.ts";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import type { StorageLike } from "../../shared/storage.ts";
import type { CustomGameContext, GameRuntimeHandle } from "../../shared/types.ts";
import {
  GAME_ID,
  GAME_TITLE,
  LEVEL_IDS,
  WEAPON_IDS,
  type LevelId,
  type WeaponId,
} from "./config.ts";
import { BarHud, createBarHudInputFromSim } from "./hud.ts";
import {
  BrawlSimulation,
  type BrawlStateSnapshot,
  type GameMode,
  type RagePowerType,
  type SimEvent,
} from "./simulation.ts";
import { BarSoundEngine } from "./sound.ts";
import { BarWorldRenderer } from "./worldRenderer.ts";

const FIXED_STEP_SECONDS = 1 / 60;
const MAX_KILL_FEED_ENTRIES = 4;

export interface MountPaintTheBarRedOptions {
  readonly engineFactory?: (canvas: HTMLCanvasElement) => AbstractEngine;
  readonly modelLoader?: ModelContainerLoader;
  readonly storage?: StorageLike | null;
  readonly startInMenu?: boolean;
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
  return value === "shockwave" || value === "berserk";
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
    engineFactory: options.engineFactory,
    setup({ scene, canvas, fittedWidth, fittedHeight }) {
      const sim = new BrawlSimulation(options.startInMenu ?? true, options.storage);
      const renderer = new BarWorldRenderer(scene, sim, {
        ...(options.modelLoader ? { modelLoader: options.modelLoader } : {}),
      });
      const sound = new BarSoundEngine(context.getAudioContext);

      let debugPanelOpen = false;
      let debugInputModeOverride: "xbox" | "keyboard-mouse" | null = null;
      let wasPointerLocked =
        typeof document !== "undefined" && document.pointerLockElement === canvas;
      let intentionalPointerUnlock = false;
      let pointerLockBlocked = false;
      let returnedToLauncher = false;
      let lastKillFeedRevision = sim.worldRevision;
      const killFeed: string[] = [];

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

      const requestCanvasPointerLock = (): void => {
        if (sim.mode !== "playing" || debugPanelOpen) {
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
            case "hit":
              if (ev.byPlayer) {
                context.input.rumble?.({
                  durationMs: ev.ko ? 200 : ev.heavy ? 150 : 95,
                  weakMagnitude: ev.ko ? 0.82 : ev.heavy ? 0.65 : 0.42,
                  strongMagnitude: ev.ko ? 0.78 : ev.heavy ? 0.55 : 0.28,
                });
              }
              break;
            case "kick":
              context.input.rumble?.({
                durationMs: 120,
                weakMagnitude: 0.45,
                strongMagnitude: 0.52,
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
            case "playerHurt":
              context.input.rumble?.({
                durationMs: ev.blocked ? 95 : 190,
                weakMagnitude: ev.blocked ? 0.4 : 0.72,
                strongMagnitude: ev.blocked ? 0.35 : 0.85,
              });
              break;
            case "enemyKo": {
              const name = findPatronName(ev.targetId);
              pushKillFeed(ev.byPlayer ? `KO'D ${name}` : `${name} KNOCKED OUT`);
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
            case "weaponBreak":
              if (ev.material === "glass") {
                pushKillFeed("BOTTLE SHATTERED!");
              } else if (ev.material === "wood") {
                pushKillFeed("WEAPON SPLINTERED!");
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

      const hud = new BarHud(container, {
        onSelectMenuOption: (option) => {
          sound.unlock();
          sim.activateMenuOption(option);
          flushPendingAndSync(0);
        },
        onHoverMenuOption: (index) => {
          sim.setMenuSelectedIndex(index);
          flushPendingAndSync(0);
        },
        onSelectLevel: (levelId) => {
          sound.unlock();
          const prevLevel = sim.levelId;
          sim.selectLevel(levelId, true);
          if (sim.levelId === prevLevel) {
            sound.playUiMove();
          }
          flushPendingAndSync(0);
        },
        onSelectPauseOption: (option) => {
          sound.unlock();
          sim.activatePauseOption(option);
          flushPendingAndSync(0);
        },
        onHoverPauseOption: (index) => {
          sim.setPauseSelectedIndex(index);
          flushPendingAndSync(0);
        },
        onSelectEndOption: (option) => {
          sound.unlock();
          sim.activateEndOption(option);
          flushPendingAndSync(0);
        },
        onHoverEndOption: (index) => {
          sim.setEndSelectedIndex(index);
          flushPendingAndSync(0);
        },
        onPointerLockMouseDown: () => {
          sound.unlock();
          sim.attackLockUntilRelease = true;
          sim.isChargingAttack = false;
          sim.heavyChargeSec = 0;
        },
        onPointerLockRequest: () => {
          sound.unlock();
          requestCanvasPointerLock();
        },
      });
      hud.resize(fittedWidth, fittedHeight);

      const updateHudNow = (simSnapshot?: BrawlStateSnapshot): void => {
        const snap = context.input.getSnapshot();
        hud.update(
          createBarHudInputFromSim(sim, {
            ...(simSnapshot ? { snapshot: simSnapshot } : {}),
            useXboxControls: isXboxControlsActive(),
            gamepadConnected: snap.gamepadConnected,
            pointerLocked: isPointerLocked(),
            killFeed,
          }),
        );
      };

      const flushPendingAndSync = (dtSeconds = 0): void => {
        if (sim.returnToLauncherRequested) {
          triggerReturnToLauncher();
          return;
        }
        if (sim.mode !== "playing") {
          releasePointerLock();
        }
        if (sim.worldRevision !== lastKillFeedRevision) {
          lastKillFeedRevision = sim.worldRevision;
          killFeed.length = 0;
        }

        const snap = sim.getStateSnapshot();
        const musicActive = sim.mode === "playing" && !sim.isSimulationFrozen();
        sound.setMusicState(
          musicActive,
          sim.brawlActive,
          sim.berserkTimer > 0,
          snap.levelMusicTheme,
        );

        const events = sim.consumeEvents();
        if (events.length > 0) {
          dispatchAudioRumbleAndFeed(events);
        }

        renderer.sync(snap, events, dtSeconds);
        updateHudNow(snap);
      };

      const handleCanvasMouseDown = (event: MouseEvent): void => {
        if (event.button !== 0 || sim.mode !== "playing" || debugPanelOpen) {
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
        if (sim.mode !== "playing" || debugPanelOpen) {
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
        if (sim.mode !== "playing" || sim.isSimulationFrozen() || debugPanelOpen) {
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
        const snap = context.input.getSnapshot();
        if (
          snap.justPressed.confirm ||
          snap.justPressed.triggerRight ||
          snap.justPressed.actionPrimary
        ) {
          sound.unlock();
        }
        if (!sim.debugPanelPaused) {
          const effectiveDt = sim.isSimulationFrozen() ? 0 : dtSeconds;
          sim.update(effectiveDt, snap);
        }
        const renderDt = sim.mode === "paused" || sim.isSimulationFrozen() ? 0 : dtSeconds;
        flushPendingAndSync(renderDt);
      };

      const setDebugPanelPaused = (paused: boolean): void => {
        debugPanelOpen = paused;
        sim.debugPanelPaused = paused;
        if (paused) {
          releasePointerLock();
        }
        updateHudNow();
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
            label: "Rage Meter (0–100)",
            min: 0,
            max: 100,
            step: 5,
            presets: [0, 50, 100],
            get: () => Math.round(sim.playerRage),
            set: (value) => {
              sim.setRage(value);
              flushPendingAndSync(0);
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
              const clamped = Math.max(0, Math.min(1, progress));
              if (clamped <= 0 || clamped >= 1) {
                sim.swingTimer = 0;
              } else {
                if (sim.swingDuration <= 0) {
                  sim.swingDuration = 0.38;
                }
                sim.swingTimer = (1 - clamped) * sim.swingDuration;
              }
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
            updateHudNow();
          },
          setDebugPanelPaused: (paused: unknown) => {
            if (typeof paused === "boolean") {
              setDebugPanelPaused(paused);
            }
          },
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
            equippedWeapon: snapshot.equippedWeapon,
            weaponDurability: snapshot.weaponDurability,
            aliveCount: snapshot.remainingPatrons,
            remainingPatrons: snapshot.remainingPatrons,
            totalPatrons: snapshot.totalPatrons,
            koCount: snapshot.koCount,
            score: snapshot.score,
            combo: snapshot.combo,
            maxCombo: snapshot.maxCombo,
            bloodSplatterCount: snapshot.bloodSplatterCount,
            loadedModels: stats.loadedModels,
            totalModels: stats.totalModels,
            modelsReady: stats.modelsReady,
            activeBloodVoxels: stats.activeBloodVoxels,
            activeBloodDecals: stats.activeBloodDecals,
            activeLights: stats.activeLights,
            worldRevision: snapshot.worldRevision,
          };
        },
      });

      // Initial render & HUD sync
      flushPendingAndSync(0);

      return {
        onUpdate(dtSeconds: number): void {
          stepFrame(dtSeconds);
        },
        onResize(width: number, height: number): void {
          hud.resize(width, height);
        },
        onDispose(): void {
          sim.debugPanelPaused = false;
          debugPanelOpen = false;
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
