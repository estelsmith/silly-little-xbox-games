import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { mountBabylonGame } from "../../shared/babylonHost.ts";
import {
  createBabylonStartupSession,
  resolveLoadingInputMode,
  type BabylonLoadingTheme,
} from "../../shared/babylonLoading.ts";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import type { CustomGameContext, GameRuntimeHandle } from "../../shared/types.ts";
import {
  GAME_ID,
  GAME_TITLE,
  getPlayableCharacterIndex,
  PLAYABLE_CHARACTERS,
  SLASH_DURATION_SEC,
  TOWN_HOUSES,
  type NightId,
} from "./config.ts";
import { StalkerHud } from "./hud.ts";
import { getKillCamProgress, KILL_CAM_VARIANTS, type KillCamVariant } from "./killCams.ts";
import { StalkerSimulation, type EvilWithinTier, type SimEvent } from "./simulation.ts";
import { StalkerSoundPlayer } from "./sound.ts";
import { TownWorldRenderer } from "./worldRenderer.ts";

const FIXED_STEP_SECONDS = 1 / 60;

const SHAPE_LOADING_THEME: BabylonLoadingTheme = {
  background: "radial-gradient(ellipse at 50% 24%, #1a0d16 0%, #0b101c 56%, #060a12 100%)",
  cardBackground: "rgba(10, 12, 18, 0.94)",
  cardBorder: "rgba(185, 28, 28, 0.58)",
  accentColor: "#ef4444",
  barGradient: "linear-gradient(90deg, #b91c1c, #ef4444, #f97316)",
  titleColor: "#f8fafc",
  eyebrowColor: "#f97316",
  subtitleColor: "#9aa7bd",
  stageColor: "#f8fafc",
  detailColor: "#94a3b8",
  keycapBg: "rgba(239, 68, 68, 0.16)",
  keycapBorder: "rgba(239, 68, 68, 0.5)",
  titleShadow: "0 4px 24px rgba(239, 68, 68, 0.42)",
};

export interface NightOfTheShapeOptions {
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

export function mountNightOfTheShape(
  container: HTMLElement,
  context: CustomGameContext,
  options: NightOfTheShapeOptions = {},
): GameRuntimeHandle {
  return mountBabylonGame(container, context, {
    gameId: GAME_ID,
    clearColor: new Color4(0.045, 0.062, 0.11, 1),
    stencil: false,
    engineFactory: options.engineFactory,
    setup({ scene, canvas, fittedWidth, fittedHeight }) {
      const startup = createBabylonStartupSession({
        scene,
        container,
        ...(options.progressiveLoading !== undefined
          ? { progressiveLoading: options.progressiveLoading }
          : {}),
        ...(options.yieldFrame ? { yieldFrame: options.yieldFrame } : {}),
        overlay: {
          gameId: GAME_ID,
          eyebrow: "HOLLOWBROOK • OCTOBER 31",
          title: "NIGHT OF THE SHAPE",
          subtitle: "Stalk the Shadows · Cut the Power · Never Run",
          initialStage: "ENTERING HOLLOWBROOK",
          initialDetail: "Preparing foggy moonlit streets...",
          theme: SHAPE_LOADING_THEME,
          initialWidth: fittedWidth,
          initialHeight: fittedHeight,
          visibleInitially: true,
        },
      });
      const sim = new StalkerSimulation(options.startInMenu ?? true);
      const renderer = new TownWorldRenderer(scene, sim, {
        ...(options.modelLoader ? { modelLoader: options.modelLoader } : {}),
        deferBuild: startup.progressive,
      });
      startup.mute(renderer.getCamera());
      const hud = new StalkerHud(container, sim);
      hud.resize(fittedWidth, fittedHeight);
      const sound = new StalkerSoundPlayer(context.getAudioContext);

      // Reserve right-click drag for mouse camera look; keep Shift/E/LT/LB for Stalk
      context.input.setMouseRightAsTriggerLeft?.(false);

      let debugPanelOpen = false;
      let debugInputModeOverride: "xbox" | "keyboard-mouse" | null = null;
      let wasPointerLocked =
        typeof document !== "undefined" && document.pointerLockElement === canvas;
      let intentionalPointerUnlock = false;
      let suppressSlashForPointerLock = true;

      const isXboxControlsActive = (): boolean =>
        resolveLoadingInputMode(context.input, debugInputModeOverride) === "xbox";

      const syncLoadingHints = (): void => {
        startup.tickLoading(context.input, {
          debugPaused: true,
          debugInputModeOverride,
          onCancel: () => {},
        });
      };

      if (startup.isLoading()) {
        syncLoadingHints();
      }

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
            case "slash":
              sound.playSlash();
              context.input.rumble?.({
                durationMs: 75,
                weakMagnitude: 0.32,
                strongMagnitude: 0.18,
              });
              break;
            case "hit":
              sound.playHit(false, false);
              context.input.rumble?.({
                durationMs: 145,
                weakMagnitude: 0.65,
                strongMagnitude: 0.55,
              });
              break;
            case "kill":
              sound.playHit(true, ev.stealth);
              context.input.rumble?.({
                durationMs: 220,
                weakMagnitude: 0.8,
                strongMagnitude: 0.85,
              });
              break;
            case "killCamImpact":
              sound.playHit(ev.heavy, true);
              context.input.rumble?.({
                durationMs: ev.heavy ? 240 : 140,
                weakMagnitude: ev.heavy ? 0.75 : 0.45,
                strongMagnitude: ev.heavy ? 0.9 : 0.55,
              });
              break;
            case "fuseSabotaged":
              sound.playFuseSabotage();
              context.input.rumble?.({
                durationMs: 185,
                weakMagnitude: 0.6,
                strongMagnitude: 0.5,
              });
              break;
            case "bodyDiscovered":
              sound.playSpotted();
              context.input.rumble?.({
                durationMs: 140,
                weakMagnitude: 0.5,
                strongMagnitude: 0.35,
              });
              break;
            case "spotted":
              sound.playSpotted();
              context.input.rumble?.({
                durationMs: 110,
                weakMagnitude: 0.45,
                strongMagnitude: 0.25,
              });
              break;
            case "footstep":
              sound.playFootstep(ev.stalking);
              break;
            case "cameraToggle":
              context.uiSounds?.playMove();
              break;
            case "evilTierUp":
              sound.playEvilTierUp(ev.tier);
              context.input.rumble?.({
                durationMs: ev.tier === 3 ? 320 : 180,
                weakMagnitude: ev.tier === 3 ? 0.72 : 0.45,
                strongMagnitude: ev.tier === 3 ? 0.9 : 0.5,
              });
              break;
            case "evilTierDown":
              sound.playEvilTierDown();
              break;
            case "victory":
              sound.playVictory();
              context.input.rumble?.({
                durationMs: 320,
                weakMagnitude: 0.5,
                strongMagnitude: 0.7,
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
          }
        }
      };

      const onPointerLockFailed = (): void => {
        sim.slashLockUntilRelease = false;
        suppressSlashForPointerLock = false;
      };

      const handlePointerLockError = (): void => {
        onPointerLockFailed();
      };

      const handleCanvasMouseDown = (event: MouseEvent): void => {
        if (startup.isLoading() || event.button !== 0 || sim.mode !== "playing" || debugPanelOpen) {
          return;
        }
        if (
          suppressSlashForPointerLock &&
          typeof document !== "undefined" &&
          document.pointerLockElement !== canvas &&
          typeof canvas.requestPointerLock === "function"
        ) {
          sim.slashLockUntilRelease = true;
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
          if (suppressSlashForPointerLock) {
            sim.slashLockUntilRelease = true;
          }
          try {
            const result: unknown = canvas.requestPointerLock();
            if (result && typeof (result as Promise<void>).catch === "function") {
              void (result as Promise<void>).catch(() => {
                onPointerLockFailed();
              });
            }
          } catch {
            // Headless, browser-blocked, or post-Escape cooldown pointer lock: fall back cleanly
            onPointerLockFailed();
          }
        }
      };

      const handlePointerLockChange = (): void => {
        const isLocked = typeof document !== "undefined" && document.pointerLockElement === canvas;
        if (wasPointerLocked && !isLocked) {
          const shouldIgnore =
            startup.isLoading() ||
            intentionalPointerUnlock ||
            debugPanelOpen ||
            sim.isSimulationFrozen() ||
            sim.mode !== "playing";
          intentionalPointerUnlock = false;
          if (!shouldIgnore) {
            sim.setPaused(true, true);
            hud.update(isXboxControlsActive());
          }
        } else if (isLocked) {
          intentionalPointerUnlock = false;
          suppressSlashForPointerLock = true;
        }
        wasPointerLocked = isLocked;
      };

      const handleMouseMove = (event: MouseEvent): void => {
        if (
          startup.isLoading() ||
          sim.mode !== "playing" ||
          sim.isSimulationFrozen() ||
          debugPanelOpen
        ) {
          return;
        }
        const isLocked = typeof document !== "undefined" && document.pointerLockElement === canvas;
        const isRightDrag = (event.buttons & 2) !== 0;
        if (isLocked || isRightDrag) {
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
      }
      if (typeof window !== "undefined") {
        window.addEventListener("mousemove", handleMouseMove);
      }

      const stepFrame = (dtSeconds: number): void => {
        if (startup.isLoading()) {
          sound.setAtmosphere(false, 0, false);
          startup.tickLoading(context.input, {
            debugPaused: debugPanelOpen,
            debugInputModeOverride,
            onCancel: () => {
              releasePointerLock();
              context.returnToLauncher();
            },
          });
          return;
        }

        if (startup.consumePostLoadGuard()) {
          renderer.update(0);
          hud.update(isXboxControlsActive());
          return;
        }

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

        const atmosphereActive = sim.mode === "playing" && !sim.isSimulationFrozen();
        sound.setAtmosphere(
          atmosphereActive,
          Math.max(sim.heartbeatIntensity, sim.evilTier === 3 ? 0.75 : 0),
          sim.activeChaseCount > 0 || sim.evilTier === 3,
        );
        renderer.update(dtSeconds);
        hud.update(isXboxControlsActive());
      };

      const playDebugKillCam = (variant: KillCamVariant): void => {
        sim.startDebugKillCam(variant, undefined, 0, true);
        renderer.update(0);
        hud.update(isXboxControlsActive());
      };

      context.debug?.register({
        gameId: GAME_ID,
        title: GAME_TITLE,
        onPanelOpenChange(open: boolean) {
          debugPanelOpen = open;
          sim.debugPanelPaused = open;
          sim.debugKillCamPlayback = false;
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
            id: "playKillCamRibLift",
            label: "Play Kill Cam: Rib-Lift",
            run: () => {
              playDebugKillCam("rib-lift");
            },
          },
          {
            kind: "action",
            id: "playKillCamHeadTilt",
            label: "Play Kill Cam: Head-Tilt Slash",
            run: () => {
              playDebugKillCam("head-tilt-slash");
            },
          },
          {
            kind: "action",
            id: "playKillCamBackLunge",
            label: "Play Kill Cam: Back-Lunge",
            run: () => {
              playDebugKillCam("back-lunge");
            },
          },
          {
            kind: "action",
            id: "playKillCamSedanSlam",
            label: "Play Kill Cam: Sedan Slam",
            run: () => {
              playDebugKillCam("sedan-slam");
            },
          },
          {
            kind: "action",
            id: "playKillCamWallPin",
            label: "Play Kill Cam: Wall Pin",
            run: () => {
              playDebugKillCam("wall-pin");
            },
          },
          {
            kind: "number",
            id: "nightId",
            label: "Night (1–3)",
            min: 1,
            max: 3,
            step: 1,
            presets: [1, 2, 3],
            get: () => sim.selectedNightId,
            set: (value) => {
              const night: NightId = value >= 3 ? 3 : value >= 2 ? 2 : 1;
              sim.selectNight(night);
              renderer.update(0);
              hud.update(isXboxControlsActive());
            },
          },
          {
            kind: "action",
            id: "sabotageNwFuse",
            label: "Sabotage NW Fuse Box",
            run: () => {
              sim.mode = "playing";
              sim.activeKillCam = null;
              sim.sabotageFuseBoxById("fuse-nw-1");
              renderer.update(0);
              hud.update(isXboxControlsActive());
            },
          },
          {
            kind: "number",
            id: "evilTier",
            label: "Evil Within Tier",
            min: 1,
            max: 3,
            step: 1,
            presets: [1, 2, 3],
            get: () => sim.evilTier,
            set: (value) => {
              const tier: EvilWithinTier = value >= 3 ? 3 : value >= 2 ? 2 : 1;
              sim.setEvilTier(tier);
              renderer.update(0);
              hud.update(isXboxControlsActive());
            },
          },
          {
            kind: "action",
            id: "teleportInsideHouse",
            label: "Enter Open House",
            run: () => {
              const openHouse = TOWN_HOUSES.find((h) => h.enterable);
              if (!openHouse) return;
              sim.mode = "playing";
              sim.activeKillCam = null;
              sim.playerX = openHouse.x;
              sim.playerZ = openHouse.z + 1.4;
              sim.playerYaw = Math.PI;
              sim.playerPitch = -0.04;
              sim.isIndoors = true;
              renderer.update(0);
              hud.update(isXboxControlsActive());
            },
          },
          {
            kind: "number",
            id: "killCamProgress",
            label: "Kill Cam Scrub",
            min: 0,
            max: 1,
            step: 0.05,
            presets: [0, 0.25, 0.5, 0.75, 1],
            get: () =>
              sim.activeKillCam ? Number(getKillCamProgress(sim.activeKillCam).toFixed(2)) : 0,
            set: (value) => {
              const clamped = Math.max(0, Math.min(1, value));
              if (!sim.activeKillCam) {
                sim.startDebugKillCam("rib-lift", undefined, clamped, false);
              } else {
                sim.debugKillCamPlayback = false;
                sim.activeKillCam.elapsedSec = clamped * sim.activeKillCam.durationSec;
              }
              renderer.update(0);
              hud.update(isXboxControlsActive());
            },
          },
          {
            kind: "action",
            id: "toggleCharacter",
            label: "Cycle Character (Shape / Jason / Ghost)",
            run: () => {
              const curIdx = getPlayableCharacterIndex(sim.selectedCharacterId);
              const nextSpec =
                PLAYABLE_CHARACTERS[(curIdx + 1) % PLAYABLE_CHARACTERS.length] ??
                PLAYABLE_CHARACTERS[0];
              if (nextSpec) {
                sim.selectCharacter(nextSpec.id);
              }
              renderer.update(0);
              hud.update(isXboxControlsActive());
            },
          },
          {
            kind: "action",
            id: "toggleCamera",
            label: "Toggle 3rd/1st Person",
            run: () => {
              sim.toggleCameraMode();
              renderer.update(0);
              hud.update(isXboxControlsActive());
            },
          },
          {
            kind: "action",
            id: "resetRun",
            label: "Restart Night",
            run: () => {
              sim.resetNight(false);
              renderer.update(0);
              hud.update(isXboxControlsActive());
            },
          },
        ],
        actions: {
          startHunt: () => {
            sim.startHunt();
            renderer.update(0);
            hud.update(isXboxControlsActive());
          },
          openMainMenu: () => {
            sim.openMainMenu();
            renderer.update(0);
            hud.update(isXboxControlsActive());
          },
          openCharacterSelect: () => {
            sim.openCharacterSelect();
            renderer.update(0);
            hud.update(isXboxControlsActive());
          },
          setCharacterPreview: (characterId: unknown, snap?: unknown) => {
            if (characterId === "the-shape" || characterId === "jason" || characterId === "ghost") {
              sim.setCharacterPreviewIndex(getPlayableCharacterIndex(characterId), snap === true);
              renderer.update(0);
              hud.update(isXboxControlsActive());
            }
          },
          selectCharacter: (characterId: unknown) => {
            if (characterId === "the-shape" || characterId === "jason" || characterId === "ghost") {
              sim.selectCharacter(characterId);
              renderer.update(0);
              hud.update(isXboxControlsActive());
            }
          },
          setInputMode: (mode: unknown) => {
            if (mode === "xbox" || mode === "keyboard-mouse") {
              debugInputModeOverride = mode;
            } else {
              debugInputModeOverride = null;
            }
            syncLoadingHints();
            hud.update(isXboxControlsActive());
          },
          setPose: (x: unknown, z: unknown, yaw: unknown, pitch?: unknown) => {
            if (typeof x === "number") sim.playerX = x;
            if (typeof z === "number") sim.playerZ = z;
            if (typeof yaw === "number") sim.playerYaw = yaw;
            if (typeof pitch === "number") sim.playerPitch = pitch;
            sim.update(0, context.input.getSnapshot());
            renderer.update(0);
            hud.update(isXboxControlsActive());
          },
          setCameraMode: (mode: unknown) => {
            if (mode === "first-person" || mode === "third-person") {
              sim.cameraMode = mode;
              renderer.update(0);
              hud.update(isXboxControlsActive());
            }
          },
          setStalking: (stalking: unknown) => {
            if (typeof stalking === "boolean") {
              sim.isStalking = stalking;
              sim.headTiltRad = stalking ? 0.24 : 0;
              renderer.update(0);
              hud.update(isXboxControlsActive());
            }
          },
          setEvilTier: (tier: unknown, progress?: unknown) => {
            if (tier === 1 || tier === 2 || tier === 3) {
              sim.setEvilTier(tier);
              if (typeof progress === "number") {
                sim.evilProgress = Math.max(0, Math.min(1, progress));
              }
              renderer.update(0);
              hud.update(isXboxControlsActive());
            }
          },
          positionNearTarget: (index: unknown, distance?: unknown) => {
            const idx = typeof index === "number" ? index : 0;
            const dist = typeof distance === "number" ? distance : 1.6;
            const target = sim.townspeople[idx];
            if (!target) return;
            const backX = -Math.sin(target.yaw);
            const backZ = -Math.cos(target.yaw);
            sim.playerX = target.x + backX * dist;
            sim.playerZ = target.z + backZ * dist;
            sim.playerYaw = target.yaw;
            sim.playerPitch = -0.06;
            sim.update(0, context.input.getSnapshot());
            renderer.update(0);
            hud.update(isXboxControlsActive());
          },
          triggerSlash: () => {
            sim.triggerSlash();
            renderer.update(0);
            hud.update(isXboxControlsActive());
          },
          setSlashProgress: (progress: unknown) => {
            if (typeof progress === "number") {
              const clamped = Math.max(0, Math.min(1, progress));
              sim.slashTimer =
                clamped <= 0 || clamped >= 1 ? 0 : (1 - clamped) * SLASH_DURATION_SEC;
              renderer.update(0);
              hud.update(isXboxControlsActive());
            }
          },
          setKillCam: (variant: unknown, progress?: unknown, targetIndex?: unknown) => {
            if (variant === null) {
              sim.activeKillCam = null;
              renderer.update(0);
              hud.update(isXboxControlsActive());
              return;
            }
            const validVariant: KillCamVariant | undefined = KILL_CAM_VARIANTS.find(
              (v) => v === variant,
            );
            if (!validVariant) return;
            sim.startDebugKillCam(
              validVariant,
              typeof targetIndex === "number" ? targetIndex : 0,
              typeof progress === "number" ? progress : 0.48,
            );
            renderer.update(0);
            hud.update(isXboxControlsActive());
          },
          selectNight: (night: unknown) => {
            if (night === 1 || night === 2 || night === 3) {
              sim.selectNight(night);
              renderer.update(0);
              hud.update(isXboxControlsActive());
            }
          },
          sabotageFuseBox: (fuseId: unknown) => {
            if (typeof fuseId === "string") {
              sim.sabotageFuseBoxById(fuseId);
              renderer.update(0);
              hud.update(isXboxControlsActive());
            }
          },
          triggerVictory: () => {
            for (const person of sim.townspeople) {
              person.hp = 0;
              person.state = "eliminated";
              person.eliminatedProgress = 1;
            }
            sim.stealthKills = Math.max(sim.stealthKills, 9);
            sim.environmentalKills = Math.max(sim.environmentalKills, 2);
            sim.fuseBoxesSabotaged = Math.max(sim.fuseBoxesSabotaged, 1);
            sim.totalSlashes = Math.max(sim.totalSlashes, 12);
            sim.elapsedNightSec = Math.max(sim.elapsedNightSec, 94);
            sim.completeNight();
            renderer.update(0);
            hud.update(isXboxControlsActive());
          },
          clearToast: () => {
            sim.toast = null;
            hud.update(isXboxControlsActive());
          },
        },
        getState: () => ({
          runtime: "babylon",
          mode: sim.mode,
          nightId: sim.selectedNightId,
          selectedCharacter: sim.selectedCharacterId,
          previewCharacter: sim.getPreviewCharacterId(),
          isPaused: sim.mode === "paused",
          frozen: sim.frozen,
          debugPanelPaused: sim.debugPanelPaused,
          cameraMode: sim.cameraMode,
          killCamActive: sim.activeKillCam !== null,
          killCamVariant: sim.activeKillCam?.variant ?? null,
          evilTier: sim.evilTier,
          evilProgress: Number(sim.evilProgress.toFixed(2)),
          isIndoors: sim.isIndoors,
          isStalking: sim.isStalking,
          contextualPrompt: sim.contextualPrompt?.kind ?? null,
          x: Number(sim.playerX.toFixed(2)),
          z: Number(sim.playerZ.toFixed(2)),
          yaw: Number(sim.playerYaw.toFixed(3)),
          pitch: Number(sim.playerPitch.toFixed(3)),
          remaining: sim.getRemainingCount(),
          eliminated: sim.getEliminatedCount(),
          totalTargets: sim.townspeople.length,
          stealthKills: sim.stealthKills,
          environmentalKills: sim.environmentalKills,
          fuseBoxesSabotaged: sim.fuseBoxesSabotaged,
          bodiesDiscovered: sim.bodiesDiscovered,
          totalSlashes: sim.totalSlashes,
          activeChases: sim.activeChaseCount,
          lastScore: sim.lastScoreBreakdown?.totalScore ?? null,
          lastRank: sim.lastScoreBreakdown?.rank ?? null,
          nearestDist: Number.isFinite(sim.nearestTargetDist)
            ? Number(sim.nearestTargetDist.toFixed(2))
            : -1,
          loading: startup.isLoading(),
          loadingProgress: Number(startup.getProgress().toFixed(3)),
          modelsReady: !startup.isLoading() && renderer.areModelsReady(),
          loadedModels: renderer.getLoadedModelCount(),
          totalModels: renderer.getTotalModelCount(),
          coldLoadMs: startup.progressive ? startup.getColdLoadMs() : null,
        }),
      });

      const finishLoadingReveal = (): void => {
        startup.finish();
        hud.update(isXboxControlsActive());
      };

      const runProgressiveStartup = async (): Promise<void> => {
        const { yielder } = startup;
        const modelLoadCancelable = {
          cancel: (): void => {
            renderer.cancelModelLoad();
          },
        };
        try {
          // Stage 0 (0% -> 8%): Yield 1 frame to paint opaque themed loading overlay immediately
          startup.setProgress(0.02, "ENTERING HOLLOWBROOK", "Preparing foggy moonlit streets...");
          await yielder.yieldFrame();
          if (startup.isCancelled()) {
            return;
          }

          // Stage 1 (8% -> 62%): Concurrent 19-GLB fetch (concurrency: 6) with live progress
          const totalModels = renderer.getTotalModelCount();
          startup.setProgress(
            0.08,
            "SUMMONING MODELS",
            `Loading 3D props & characters (0/${String(totalModels)})...`,
          );
          const modelsPromise = renderer.loadModels({
            concurrency: 6,
            onModelLoaded: (loaded, total) => {
              if (startup.isCancelled()) {
                return;
              }
              const frac = total > 0 ? loaded / total : 1;
              startup.setProgress(
                0.08 + frac * 0.54,
                "SUMMONING MODELS",
                `Loading 3D props & characters (${String(loaded)}/${String(total)})...`,
              );
            },
          });
          startup.trackQueue(modelLoadCancelable);
          let modelsOk: boolean;
          try {
            modelsOk = await modelsPromise;
          } finally {
            startup.untrackQueue(modelLoadCancelable);
          }
          if (!modelsOk || startup.isCancelled()) {
            return;
          }

          // Stage 2 (62% -> 84%): Suburban town geometry + fuse boxes -> yield -> active killer + 12 townspeople + compiled models
          startup.setProgress(
            0.66,
            "BUILDING HOLLOWBROOK",
            "Constructing streets, lawns & fuse boxes...",
          );
          renderer.buildEnvironment();
          await yielder.yieldFrame();
          if (startup.isCancelled()) {
            return;
          }

          startup.setProgress(
            0.78,
            "POPULATING TOWN",
            "Placing townspeople, houses & autumn props...",
          );
          renderer.buildCharacters();
          renderer.populateCompiledModels();
          await yielder.yieldFrame();
          if (startup.isCancelled()) {
            return;
          }

          // Stage 3 (84% -> 100%): Restore render mute -> 2-pass wide-FOV shader warmup -> restore pose & clean render
          startup.setProgress(
            0.88,
            "WARMING SHADERS",
            "Pre-compiling moonlit fog & streetlamp shaders...",
          );
          startup.restoreRenderMute();
          renderer.runShaderWarmup(() => startup.isCancelled());
          if (startup.isCancelled()) {
            return;
          }

          startup.setProgress(1, "READY", "October 31 · Hollowbrook");
          await yielder.yieldFrame();
          if (startup.isCancelled()) {
            return;
          }

          finishLoadingReveal();
        } catch {
          startup.restoreRenderMute();
          if (!startup.isCancelled()) {
            renderer.buildEnvironment();
            renderer.buildCharacters();
            renderer.populateCompiledModels();
            renderer.update(0);
            finishLoadingReveal();
          }
        }
      };

      hud.update(isXboxControlsActive());
      if (startup.progressive) {
        void runProgressiveStartup();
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
          sim.debugKillCamPlayback = false;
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
