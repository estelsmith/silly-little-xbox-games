import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import {
  createBabylonStartupSession,
  resolveLoadingInputMode,
  runWideFovShaderWarmup,
  type BabylonLoadingTheme,
  type BabylonStartupSession,
  type WideFovWarmupPose,
} from "../../shared/babylonLoading.ts";
import type { GameDebugHandle } from "../../shared/debug.ts";
import type { InputSnapshot } from "../../shared/input.ts";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import type { StorageLike } from "../../shared/storage.ts";
import type { CustomGameContext } from "../../shared/types.ts";
import { TeardownAudio } from "./audio.ts";
import {
  CHUNK_COUNT,
  GAME_ID,
  GAME_TITLE,
  PLAYER_EYE_CROUCH,
  PLAYER_EYE_STAND,
  QUICK_EQUIP_TOOLS,
  TOOL_BY_ID,
  WORLD_SIZE_X,
  WORLD_SIZE_Z,
} from "./constants.ts";
import { TeardownEntities3D } from "./entities3d.ts";
import { TeardownHud, type HudActions } from "./hud.ts";
import { MISSIONS } from "./levels.ts";
import { TeardownModelCatalog } from "./modelCatalog.ts";
import { EMPTY_FRAME_INPUT, TeardownSimulation } from "./simulation.ts";
import { loadTeardownSave, recordMissionCompletion, saveTeardownSave } from "./storage.ts";
import type {
  ActiveOverlay,
  FrameInput,
  InputMode,
  MissionId,
  SimEvent,
  TeardownSaveData,
  ToolId,
  Vec3,
} from "./types.ts";
import { TeardownWorldRenderer } from "./worldRenderer.ts";

const FIXED_STEP_SECONDS = 1 / 60;
const BASE_CAMERA_FOV = 1.0;
const SPRINT_CAMERA_FOV = 1.07;
const VEHICLE_CAMERA_FOV = 1.08;
const WARMUP_CAMERA_FOV = 1.55;
const STARTUP_CHUNK_BATCH_SIZE = 6;
const MOUSE_LOOK_SENSITIVITY = 0.0024;
const STICK_YAW_SPEED = 2.45;
const STICK_PITCH_SPEED = 1.85;
const MAX_MOUSE_DELTA_PX = 160;

function createWarmupPose(
  x: number,
  y: number,
  z: number,
  targetX: number,
  targetY: number,
  targetZ: number,
): WideFovWarmupPose {
  const dx = targetX - x;
  const dy = targetY - y;
  const dz = targetZ - z;
  return {
    x,
    y,
    z,
    yaw: Math.atan2(dx, dz),
    pitch: Math.atan2(-dy, Math.hypot(dx, dz)),
  };
}

const TEARDOWN_WARMUP_POSES: readonly WideFovWarmupPose[] = [
  // Pass 1: Southwest corner wide sweep across Lee Chemicals compound
  createWarmupPose(4, 15, 4, WORLD_SIZE_X - 10, 2.5, WORLD_SIZE_Z - 10),
  // Pass 2: Northeast corner opposite sweep across compound & horizon
  createWarmupPose(WORLD_SIZE_X - 4, 15, WORLD_SIZE_Z - 4, 10, 2.5, 10),
];

const TEARDOWN_LOADING_THEME: BabylonLoadingTheme = {
  background: "radial-gradient(ellipse at 50% 22%, #1d2838 0%, #0f141c 58%, #090c11 100%)",
  cardBackground: "rgba(15, 20, 28, 0.94)",
  cardBorder: "rgba(249, 115, 22, 0.55)",
  accentColor: "#f97316",
  barGradient: "linear-gradient(90deg, #ea580c, #f97316, #fbbf24)",
  titleColor: "#f8fafc",
  eyebrowColor: "#fbbf24",
  subtitleColor: "#cbd5e1",
  stageColor: "#fff7ed",
  detailColor: "#94a3b8",
  keycapBg: "rgba(249, 115, 22, 0.16)",
  keycapBorder: "rgba(249, 115, 22, 0.5)",
  titleShadow: "0 4px 22px rgba(249, 115, 22, 0.35)",
};

const VALID_MISSION_IDS: readonly MissionId[] = [
  "lee-chemicals",
  "west-point-marina",
  "villa-gordon",
];

const VALID_TOOL_IDS: readonly ToolId[] = [
  "sledgehammer",
  "spray-can",
  "shotgun",
  "blowtorch",
  "plank-gun",
  "pipe-bomb",
  "extinguisher",
];

interface TitleCameraPreset {
  readonly eyeX: number;
  readonly eyeY: number;
  readonly eyeZ: number;
  readonly targetX: number;
  readonly targetY: number;
  readonly targetZ: number;
}

const TITLE_CAMERA_PRESETS: Readonly<Record<MissionId, TitleCameraPreset>> = {
  "lee-chemicals": {
    eyeX: 28,
    eyeY: 11.2,
    eyeZ: 45,
    targetX: 25,
    targetY: 3.0,
    targetZ: 21,
  },
  "west-point-marina": {
    eyeX: 27,
    eyeY: 10.6,
    eyeZ: 48,
    targetX: 27,
    targetY: 2.6,
    targetZ: 23,
  },
  "villa-gordon": {
    eyeX: 35,
    eyeY: 11.4,
    eyeZ: 45,
    targetX: 25,
    targetY: 4.0,
    targetZ: 21,
  },
};

function isMissionId(value: unknown): value is MissionId {
  return typeof value === "string" && (VALID_MISSION_IDS as readonly string[]).includes(value);
}

function isToolId(value: unknown): value is ToolId {
  return typeof value === "string" && (VALID_TOOL_IDS as readonly string[]).includes(value);
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function applyStickCurve(raw: number): number {
  const mag = Math.min(1, Math.abs(raw));
  if (mag <= 0) {
    return 0;
  }
  return Math.sign(raw) * Math.pow(mag, 1.35);
}

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = (target - current) % (Math.PI * 2);
  if (diff > Math.PI) {
    diff -= Math.PI * 2;
  } else if (diff < -Math.PI) {
    diff += Math.PI * 2;
  }
  return current + diff * alpha;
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
    // Ignore pointer lock errors in headless contexts
  }
}

export interface CameraDebugState {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly fov: number;
}

export interface TeardownSceneControllerOptions {
  readonly scene: Scene;
  readonly canvas: HTMLCanvasElement;
  readonly container: HTMLElement;
  readonly context: CustomGameContext;
  readonly fittedWidth: number;
  readonly fittedHeight: number;
  readonly modelLoader?: ModelContainerLoader;
  readonly storage?: StorageLike | null;
  readonly startInTitle?: boolean;
  readonly progressiveLoading?: boolean;
  readonly yieldFrame?: () => Promise<void>;
}

export class TeardownSceneController {
  public readonly camera: UniversalCamera;
  public readonly sim: TeardownSimulation;
  public readonly catalog: TeardownModelCatalog;
  public readonly worldRenderer: TeardownWorldRenderer;
  public readonly entities3d: TeardownEntities3D;
  public readonly audio: TeardownAudio;
  public readonly hud: TeardownHud;

  private readonly scene: Scene;
  private readonly canvas: HTMLCanvasElement;
  private readonly context: CustomGameContext;
  private readonly storage: StorageLike | null | undefined;
  private readonly startup: BabylonStartupSession;

  private saveData: TeardownSaveData;

  private isPaused = false;
  private mapOpen = false;
  private frozen = false;
  private debugPanelPaused = false;
  private debugInputModeOverride: InputMode | null = null;
  private visualPhase = 0;
  private titleOrbitPhase = 0;

  // Input guardrails & pointer-lock state
  private wasPointerLocked = false;
  private intentionalPointerUnlock = false;
  private pointerLockBlocked = false;
  private interactLockUntilRelease = false;
  private suppressNextPauseToggle = false;
  private postResumeGuardFrames = 0;
  private pendingMouseYaw = 0;
  private pendingMousePitch = 0;

  // Camera smoothing, chase cam & tactile shake
  private currentEyeHeight = PLAYER_EYE_STAND;
  private currentFov = BASE_CAMERA_FOV;
  private chaseCamYaw = 0;
  private lastActiveVehicleId: string | null = null;
  private shakeTime = 0;
  private shakeIntensity = 0;
  private lastWorldRevision = -1;
  private readonly titleTargetVec = new Vector3();
  private readonly chaseTargetVec = new Vector3();

  private returnedToLauncher = false;
  private disposed = false;

  // Bound DOM listeners (strictly detached in dispose())
  private readonly handleCanvasMouseDown: (event: MouseEvent) => void;
  private readonly handleCanvasClick: () => void;
  private readonly handlePointerLockChange: () => void;
  private readonly handlePointerLockError: () => void;
  private readonly handleDocumentMouseMove: (event: MouseEvent) => void;

  constructor(options: TeardownSceneControllerOptions) {
    this.scene = options.scene;
    this.canvas = options.canvas;
    this.context = options.context;
    this.storage = options.storage;

    // Bind right-click to triggerLeft (Grab/Throw Propane, Cancel Plank, Reverse) and restore on dispose
    this.context.input.setMouseRightAsTriggerLeft?.(true);

    // 1. UniversalCamera with default Babylon inputs disabled (100% routed via SharedInput)
    this.camera = new UniversalCamera("teardown-camera", new Vector3(27, 2.3, 41), options.scene);
    this.camera.inputs.clear();
    // Recompute upVector from (pitch, yaw, roll) every frame so decaying camera shakeRoll
    // while pitched up/down never leaves Babylon's cached upVector stuck tilted sideways.
    this.camera.updateUpVectorFromRotation = true;
    this.camera.minZ = 0.08;
    this.camera.maxZ = 240;
    this.camera.fov = BASE_CAMERA_FOV;
    options.scene.activeCamera = this.camera;

    this.startup = createBabylonStartupSession({
      scene: options.scene,
      container: options.container,
      camera: this.camera,
      ...(options.progressiveLoading !== undefined
        ? { progressiveLoading: options.progressiveLoading }
        : {}),
      ...(options.yieldFrame ? { yieldFrame: options.yieldFrame } : {}),
      isContextCancelled: () => this.disposed || this.returnedToLauncher,
      overlay: {
        gameId: GAME_ID,
        eyebrow: "LEE CHEMICALS • PRECISION VOXEL HEIST",
        title: "TEARDOWN",
        subtitle: "Plan the Route · Rig the Detonators · Beat the 60-Second Alarm",
        initialStage: "INITIALIZING",
        initialDetail: "Preparing Lee Chemicals compound...",
        theme: TEARDOWN_LOADING_THEME,
        initialWidth: options.fittedWidth,
        initialHeight: options.fittedHeight,
        visibleInitially: true,
      },
    });
    if (this.startup.isLoading()) {
      this.syncLoadingHints();
    }

    // 2. Load persistence, simulation, audio, compiled 3D catalog, world & entities
    this.saveData = loadTeardownSave(this.storage);
    this.sim = new TeardownSimulation("lee-chemicals", options.startInTitle ?? true);
    this.sim.setRelaxedTimer(this.saveData.relaxedTimer);
    this.lastWorldRevision = this.sim.worldRevision;

    this.audio = new TeardownAudio(this.context.getAudioContext);

    this.catalog = new TeardownModelCatalog(options.scene, {
      ...(options.modelLoader ? { loader: options.modelLoader } : {}),
      autoLoad: !this.startup.progressive,
      onAllLoaded: () => {
        if (this.disposed || this.startup.isLoading()) {
          return;
        }
        this.worldRenderer.rebuildModels();
        this.entities3d.rebuildModels();
      },
    });
    this.worldRenderer = new TeardownWorldRenderer(options.scene, this.catalog);
    this.entities3d = new TeardownEntities3D(options.scene, this.catalog);

    // 3. Wire DOM HUD & Tactical Blueprint Map
    const guardHudAction = <Args extends unknown[]>(
      fn: (...args: Args) => void,
    ): ((...args: Args) => void) => {
      return (...args: Args) => {
        if (this.startup.isLoading()) {
          return;
        }
        fn(...args);
      };
    };

    const hudActions: HudActions = {
      onSelectMission: guardHudAction((missionId) => {
        this.audio.unlock();
        this.audio.playUiMove();
        this.isPaused = false;
        this.mapOpen = false;
        this.sim.loadMission(missionId, {
          sandbox: this.sim.sandbox,
          relaxedTimer: this.sim.relaxedTimer,
          startPlaying: false,
        });
        this.syncPresentation(0, []);
      }),
      onToggleSandbox: guardHudAction(() => {
        this.audio.unlock();
        this.audio.playUiClick();
        this.sim.setSandbox(!this.sim.sandbox);
        this.syncPresentation(0, []);
      }),
      onToggleRelaxedTimer: guardHudAction(() => {
        this.audio.unlock();
        this.audio.playUiClick();
        this.sim.setRelaxedTimer(!this.sim.relaxedTimer);
        this.persistRelaxedTimer(this.sim.relaxedTimer);
        this.syncPresentation(0, []);
      }),
      onStartMission: guardHudAction(() => {
        this.audio.unlock();
        this.audio.playUiClick();
        this.startMissionFlow(this.sim.missionId, this.sim.sandbox);
      }),
      onResume: guardHudAction(() => {
        this.audio.unlock();
        this.audio.playUiClick();
        this.resumeFromOverlay();
      }),
      onCloseMap: guardHudAction(() => {
        this.audio.unlock();
        this.audio.playUiClick();
        this.mapOpen = false;
        this.postResumeGuardFrames = 1;
        this.latchIfTriggerHeld();
        this.syncPresentation(0, []);
      }),
      onSavePrepSnapshot: guardHudAction(() => {
        this.audio.unlock();
        if (this.sim.phase !== "alarm") {
          this.audio.playUiClick();
          this.sim.capturePrepSnapshot();
          this.syncPresentation(0, []);
        }
      }),
      onRetryFromPrep: guardHudAction(() => {
        this.audio.unlock();
        if (this.sim.retryFromPrep()) {
          this.audio.playUiClick();
          this.isPaused = false;
          this.mapOpen = false;
          this.postResumeGuardFrames = 1;
          this.latchIfTriggerHeld();
          this.syncPresentation(0, []);
        }
      }),
      onRestartMission: guardHudAction(() => {
        this.audio.unlock();
        this.audio.playUiClick();
        this.isPaused = false;
        this.mapOpen = false;
        this.postResumeGuardFrames = 1;
        this.latchIfTriggerHeld();
        this.sim.restartMission();
        this.syncPresentation(0, []);
      }),
      onNextMission: guardHudAction(() => {
        this.audio.unlock();
        this.audio.playUiClick();
        const nextIndex = (this.sim.mission.index + 1) % MISSIONS.length;
        const nextMission = MISSIONS[nextIndex] ?? MISSIONS[0];
        if (nextMission) {
          this.startMissionFlow(nextMission.id, this.sim.sandbox);
        }
      }),
      onReturnToTitle: guardHudAction(() => {
        this.audio.unlock();
        this.audio.playUiClick();
        this.isPaused = false;
        this.mapOpen = false;
        this.releasePointerLock();
        this.sim.loadMission(this.sim.missionId, {
          sandbox: this.sim.sandbox,
          relaxedTimer: this.sim.relaxedTimer,
          startPlaying: false,
        });
        this.syncPresentation(0, []);
      }),
      onReturnToLauncher: guardHudAction(() => {
        this.triggerReturnToLauncher();
      }),
      onToggleMute: guardHudAction(() => {
        const nextMuted = !this.audio.isMuted();
        this.audio.setMuted(nextMuted);
        this.hud.setMuted(nextMuted);
        this.syncHudOnly();
      }),
      onSelectTool: guardHudAction((toolId) => {
        this.audio.unlock();
        this.postResumeGuardFrames = 1;
        this.latchIfTriggerHeld();
        this.sim.selectTool(toolId);
        this.syncPresentation(0, []);
      }),
    };
    this.hud = new TeardownHud(options.container, hudActions);
    this.hud.resize(options.fittedWidth, options.fittedHeight);

    this.wasPointerLocked = this.isPointerLocked();

    // 4. DOM event handlers (pointer lock and locked mouse look)
    this.handleCanvasMouseDown = (event: MouseEvent): void => {
      if (event.button !== 0 || !this.canAcquirePointerLock()) {
        return;
      }
      this.audio.unlock();
      if (
        !this.pointerLockBlocked &&
        typeof document !== "undefined" &&
        document.pointerLockElement !== this.canvas &&
        typeof this.canvas.requestPointerLock === "function"
      ) {
        this.interactLockUntilRelease = true;
      }
    };

    this.handleCanvasClick = (): void => {
      if (!this.canAcquirePointerLock()) {
        return;
      }
      this.audio.unlock();
      this.requestCanvasPointerLock();
    };

    this.handlePointerLockError = (): void => {
      this.pointerLockBlocked = true;
      this.interactLockUntilRelease = false;
    };

    this.handlePointerLockChange = (): void => {
      const locked = this.isPointerLocked();
      if (this.wasPointerLocked && !locked) {
        const shouldIgnore =
          this.intentionalPointerUnlock ||
          this.startup.isLoading() ||
          this.debugPanelPaused ||
          this.frozen ||
          this.sim.mode !== "playing" ||
          this.isPaused ||
          this.mapOpen;
        this.intentionalPointerUnlock = false;
        if (!shouldIgnore) {
          this.isPaused = true;
          this.suppressNextPauseToggle = true;
          this.pendingMouseYaw = 0;
          this.pendingMousePitch = 0;
          this.syncPresentation(0, []);
        }
      } else if (locked) {
        this.intentionalPointerUnlock = false;
        this.pointerLockBlocked = false;
        this.syncHudOnly();
      }
      this.wasPointerLocked = locked;
    };

    this.handleDocumentMouseMove = (event: MouseEvent): void => {
      if (
        !this.isPointerLocked() ||
        this.startup.isLoading() ||
        this.debugPanelPaused ||
        this.frozen ||
        this.sim.mode !== "playing" ||
        this.isPaused ||
        this.mapOpen
      ) {
        return;
      }
      const dx = event.movementX;
      const dy = event.movementY;
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
        return;
      }
      this.pendingMouseYaw +=
        clamp(dx, -MAX_MOUSE_DELTA_PX, MAX_MOUSE_DELTA_PX) * MOUSE_LOOK_SENSITIVITY;
      this.pendingMousePitch +=
        clamp(dy, -MAX_MOUSE_DELTA_PX, MAX_MOUSE_DELTA_PX) * MOUSE_LOOK_SENSITIVITY;
    };

    if (typeof this.canvas.addEventListener === "function") {
      this.canvas.addEventListener("mousedown", this.handleCanvasMouseDown);
      this.canvas.addEventListener("click", this.handleCanvasClick);
    }
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("pointerlockchange", this.handlePointerLockChange);
      document.addEventListener("pointerlockerror", this.handlePointerLockError);
      document.addEventListener("mousemove", this.handleDocumentMouseMove);
    }

    // 5. Register GameDebugHandle synchronously
    this.context.debug?.register(this.createDebugHandle());

    // 6. Launch progressive startup OR initial synchronous render & HUD sync
    if (this.startup.progressive) {
      void this.runProgressiveStartup();
    } else {
      this.syncPresentation(0, []);
    }
  }

  private syncLoadingHints(): void {
    this.startup.tickLoading(this.context.input, {
      debugPaused: true,
      debugInputModeOverride: this.debugInputModeOverride,
      onCancel: () => {},
    });
  }

  private runShaderWarmup(): void {
    if (this.scene.isDisposed) {
      return;
    }
    runWideFovShaderWarmup(this.scene, this.camera, {
      warmupFov: WARMUP_CAMERA_FOV,
      poses: TEARDOWN_WARMUP_POSES,
      renderRestoredFrame: false,
      isCancelled: () => this.startup.isCancelled(),
    });
  }

  private finishLoading(): void {
    if (!this.startup.isLoading()) {
      return;
    }
    this.startup.finish();
    this.syncPresentation(0, []);
  }

  private async runProgressiveStartup(): Promise<void> {
    const { yielder } = this.startup;
    let modelLoadHandle: ReturnType<TeardownModelCatalog["loadModels"]> | null = null;

    try {
      // Stage 0 (0% -> 10%): Paint Frame 0 opaque overlay, then kick off 12-GLB concurrent fetch
      this.startup.setProgress(0.04, "INITIALIZING", "Preparing Lee Chemicals compound...");
      await yielder.yieldFrame();
      if (this.startup.isCancelled()) {
        return;
      }

      const totalModels = this.catalog.getTotalModelCount();
      let modelsLoaded = this.catalog.getLoadedModelCount();
      let inModelAwaitStage = false;
      modelLoadHandle = this.catalog.loadModels({
        concurrency: 6,
        onModelLoaded: (loaded, total) => {
          modelsLoaded = loaded;
          if (inModelAwaitStage && !this.startup.isCancelled()) {
            const frac = total > 0 ? loaded / total : 1;
            this.startup.setProgress(
              0.58 + frac * 0.22,
              "LOADING 3D ASSETS",
              `Loading demolition rigs & vehicles (${String(loaded)}/${String(total)})...`,
            );
          }
        },
      });
      this.startup.trackQueue(modelLoadHandle);
      this.startup.setProgress(0.1, "BUILDING COMPOUND", "Setting golden-hour yard lighting...");

      // Stage 1 (10% -> 58%): Apply mission atmosphere & static decor, then batch-mesh 36 chunks (6/frame)
      this.worldRenderer.prepareMissionEnvironment(this.sim);
      await yielder.yieldFrame();
      if (this.startup.isCancelled()) {
        return;
      }

      let meshedChunks = 0;
      while (this.sim.world.hasDirtyChunks()) {
        const batchCount = this.worldRenderer.flushChunkBatch(this.sim, STARTUP_CHUNK_BATCH_SIZE);
        if (batchCount === 0) {
          break;
        }
        meshedChunks = Math.min(CHUNK_COUNT, meshedChunks + batchCount);
        const chunkFrac = CHUNK_COUNT > 0 ? meshedChunks / CHUNK_COUNT : 1;
        this.startup.setProgress(
          0.14 + chunkFrac * 0.44,
          "MESHING VOXEL COMPOUND",
          `Meshing destructible terrain (${String(meshedChunks)}/${String(CHUNK_COUNT)} chunks)...`,
        );
        await yielder.yieldFrame();
        if (this.startup.isCancelled()) {
          return;
        }
      }

      // Stage 2 (58% -> 82%): Await 12 GLBs -> rebuild world & entity models + initial sync
      inModelAwaitStage = true;
      const modelFracStart = totalModels > 0 ? modelsLoaded / totalModels : 1;
      this.startup.setProgress(
        0.58 + modelFracStart * 0.22,
        "LOADING 3D ASSETS",
        `Loading demolition rigs & vehicles (${String(modelsLoaded)}/${String(totalModels)})...`,
      );
      await modelLoadHandle.promise;
      inModelAwaitStage = false;
      this.startup.untrackQueue(modelLoadHandle);
      modelLoadHandle = null;
      if (this.startup.isCancelled()) {
        return;
      }

      this.worldRenderer.rebuildModels();
      this.entities3d.rebuildModels();
      this.syncCamera(0);
      this.entities3d.sync(this.sim, this.camera, [], 0, 0);
      this.startup.setProgress(0.82, "ASSEMBLING HEIST", "Placing vehicles, targets & tools...");
      await yielder.yieldFrame();
      if (this.startup.isCancelled()) {
        return;
      }

      // Stage 3 (82% -> 100%): Restore render mute -> sync presentation -> 2-pass wide-FOV shader warmup
      this.startup.restoreRenderMute();
      this.startup.setProgress(0.88, "COMPILING SHADERS", "Pre-warming compound shaders...");
      this.syncPresentation(0, []);

      this.runShaderWarmup();
      if (this.startup.isCancelled()) {
        return;
      }

      this.titleOrbitPhase = 0;
      this.visualPhase = 0;
      this.syncPresentation(0, []);

      this.startup.setProgress(1, "READY", "Compound ready for heist planning");
      await yielder.yieldFrame();
      if (this.startup.isCancelled()) {
        return;
      }

      this.finishLoading();
    } catch {
      this.startup.untrackQueue(modelLoadHandle);
      this.startup.restoreRenderMute();
      if (!this.startup.isCancelled()) {
        this.worldRenderer.prepareMissionEnvironment(this.sim);
        this.worldRenderer.flushAllChunks(this.sim);
        this.worldRenderer.rebuildModels();
        this.entities3d.rebuildModels();
        this.finishLoading();
      }
    }
  }

  private getActiveOverlay(): ActiveOverlay {
    if (this.sim.mode === "title") {
      return "title";
    }
    if (this.sim.mode === "victory") {
      return "victory";
    }
    if (this.sim.mode === "failed") {
      return "failed";
    }
    if (this.isPaused) {
      return "pause";
    }
    if (this.mapOpen) {
      return "map";
    }
    return "none";
  }

  private isPointerLocked(): boolean {
    return typeof document !== "undefined" && document.pointerLockElement === this.canvas;
  }

  private canAcquirePointerLock(): boolean {
    return (
      !this.startup.isLoading() &&
      this.sim.mode === "playing" &&
      !this.isPaused &&
      !this.mapOpen &&
      !this.debugPanelPaused
    );
  }

  private getActiveInputMode(): InputMode {
    return resolveLoadingInputMode(this.context.input, this.debugInputModeOverride) ===
      "keyboard-mouse"
      ? "keyboard-mouse"
      : "xbox";
  }

  private releasePointerLock(): void {
    if (this.isPointerLocked()) {
      this.intentionalPointerUnlock = true;
      exitPointerLockIfOwned(this.canvas);
    }
  }

  private requestCanvasPointerLock(): void {
    if (!this.canAcquirePointerLock()) {
      return;
    }
    if (
      typeof document !== "undefined" &&
      document.pointerLockElement !== this.canvas &&
      typeof this.canvas.requestPointerLock === "function"
    ) {
      if (!this.pointerLockBlocked) {
        this.interactLockUntilRelease = true;
      }
      try {
        const result: unknown = this.canvas.requestPointerLock();
        if (result && typeof (result as Promise<void>).then === "function") {
          void (result as Promise<void>).then(
            () => {
              if (this.disposed) {
                return;
              }
              this.pointerLockBlocked = false;
            },
            () => {
              if (this.disposed) {
                return;
              }
              this.pointerLockBlocked = true;
              this.interactLockUntilRelease = false;
            },
          );
        }
      } catch {
        this.pointerLockBlocked = true;
        this.interactLockUntilRelease = false;
      }
    }
  }

  private latchIfTriggerHeld(): void {
    if (this.context.input.getSnapshot().held.triggerRight) {
      this.interactLockUntilRelease = true;
    }
  }

  private resumeFromOverlay(): void {
    this.isPaused = false;
    this.mapOpen = false;
    this.postResumeGuardFrames = 1;
    this.latchIfTriggerHeld();
    this.syncPresentation(0, []);
  }

  private startMissionFlow(missionId: MissionId, sandbox: boolean): void {
    this.isPaused = false;
    this.mapOpen = false;
    this.postResumeGuardFrames = 1;
    this.latchIfTriggerHeld();
    this.sim.loadMission(missionId, {
      sandbox,
      relaxedTimer: this.sim.relaxedTimer,
      startPlaying: true,
    });
    this.syncPresentation(0, []);
  }

  private persistRelaxedTimer(relaxed: boolean): void {
    this.saveData = {
      ...this.saveData,
      relaxedTimer: relaxed,
    };
    saveTeardownSave(this.saveData, this.storage);
  }

  private triggerReturnToLauncher(): void {
    if (this.returnedToLauncher) {
      return;
    }
    this.returnedToLauncher = true;
    this.startup.abort();
    this.releasePointerLock();
    this.context.returnToLauncher();
  }

  private addCameraShake(intensity: number, durationSec: number): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTime = Math.max(this.shakeTime, durationSec);
  }

  private handleSimEvents(events: readonly SimEvent[]): void {
    if (events.length === 0) {
      return;
    }

    this.audio.handleEvents(events);

    for (const ev of events) {
      switch (ev.type) {
        case "explosion":
          this.addCameraShake(0.055, 0.36);
          this.context.input.rumble?.({
            durationMs: 280,
            strongMagnitude: 0.95,
            weakMagnitude: 0.75,
          });
          break;
        case "vehicle-ram":
          this.addCameraShake(0.03 * Math.max(0.4, ev.intensity), 0.22);
          this.context.input.rumble?.({
            durationMs: 180,
            strongMagnitude: Math.min(1, 0.4 + ev.intensity * 0.6),
            weakMagnitude: 0.55,
          });
          break;
        case "voxel-break":
          this.addCameraShake(ev.count >= 6 ? 0.018 : 0.01, 0.12);
          this.context.input.rumble?.({
            durationMs: ev.count >= 6 ? 130 : 75,
            strongMagnitude: ev.count >= 6 ? 0.55 : 0.28,
            weakMagnitude: 0.4,
          });
          break;
        case "tool-use":
          if (ev.tool === "shotgun") {
            this.addCameraShake(0.024, 0.14);
            this.context.input.rumble?.({
              durationMs: 120,
              strongMagnitude: 0.65,
              weakMagnitude: 0.5,
            });
          } else if (ev.tool === "sledgehammer") {
            this.context.input.rumble?.({
              durationMs: 55,
              strongMagnitude: 0.2,
              weakMagnitude: 0.25,
            });
          }
          break;
        case "plank-placed":
          this.context.input.rumble?.({
            durationMs: 65,
            strongMagnitude: 0.25,
            weakMagnitude: 0.4,
          });
          break;
        case "target-collected":
          this.context.input.rumble?.({
            durationMs: 110,
            strongMagnitude: 0.3,
            weakMagnitude: 0.55,
          });
          break;
        case "alarm-triggered":
          this.addCameraShake(0.024, 0.24);
          this.context.input.rumble?.({
            durationMs: 260,
            strongMagnitude: 0.8,
            weakMagnitude: 0.85,
          });
          break;
        case "mission-victory":
          this.context.input.rumble?.({
            durationMs: 220,
            strongMagnitude: 0.45,
            weakMagnitude: 0.6,
          });
          if (!this.sim.sandbox) {
            this.saveData = recordMissionCompletion(
              this.saveData,
              this.sim.missionId,
              ev.stars,
              ev.timeRemaining,
              ev.score,
              this.sim.demolishedVoxels,
            );
            saveTeardownSave(this.saveData, this.storage);
          }
          this.releasePointerLock();
          break;
        case "mission-failed":
          this.addCameraShake(0.03, 0.24);
          this.context.input.rumble?.({
            durationMs: 300,
            strongMagnitude: 0.9,
            weakMagnitude: 0.6,
          });
          this.releasePointerLock();
          break;
        case "spray-painted":
        case "vehicle-enter":
        case "vehicle-exit":
        case "fire-extinguished":
          break;
      }
    }
  }

  private buildGameplayFrameInput(snap: InputSnapshot, dtSeconds: number): FrameInput {
    // Release pointer-lock acquisition latch once primary trigger is released
    if (this.interactLockUntilRelease && !snap.held.triggerRight) {
      this.interactLockUntilRelease = false;
    }

    const guarded = this.postResumeGuardFrames > 0;
    if (guarded) {
      this.postResumeGuardFrames -= 1;
    }

    const fireBlocked = this.interactLockUntilRelease;

    // Drain locked mouse movement + add right-stick analog aim
    const lookDeltaYaw =
      this.pendingMouseYaw + applyStickCurve(snap.aimX) * STICK_YAW_SPEED * dtSeconds;
    const lookDeltaPitch =
      this.pendingMousePitch + applyStickCurve(snap.aimY) * STICK_PITCH_SPEED * dtSeconds;
    this.pendingMouseYaw = 0;
    this.pendingMousePitch = 0;

    // Cycle tools via bumpers (Shift / F on keyboard, LB / RB on gamepad)
    let cycleDelta = 0;
    if (!guarded) {
      if (snap.justPressed.bumperLeft) {
        cycleDelta -= 1;
      }
      if (snap.justPressed.bumperRight) {
        cycleDelta += 1;
      }
    }
    const cycleToolDelta = cycleDelta === 0 ? 0 : Math.sign(cycleDelta);

    // Quick-equip Core 4 tools via D-Pad / keys 1-4
    let directToolSlot: number | null = null;
    if (!guarded) {
      const quickIndex = snap.justPressed.dpadUp
        ? 0
        : snap.justPressed.dpadRight
          ? 1
          : snap.justPressed.dpadDown
            ? 2
            : snap.justPressed.dpadLeft
              ? 3
              : -1;
      if (quickIndex >= 0) {
        const toolId = QUICK_EQUIP_TOOLS[quickIndex];
        if (toolId) {
          directToolSlot = TOOL_BY_ID[toolId].slot;
        }
      }
    }

    return {
      moveX: snap.moveX,
      moveY: snap.moveY,
      lookDeltaYaw,
      lookDeltaPitch,
      fireHeld: !fireBlocked && !guarded && snap.held.triggerRight,
      fireJustPressed: !fireBlocked && !guarded && snap.justPressed.triggerRight,
      altHeld: !guarded && snap.held.triggerLeft,
      altJustPressed: !guarded && snap.justPressed.triggerLeft,
      jumpJustPressed: !guarded && snap.justPressed.confirm,
      jumpHeld: snap.held.confirm,
      crouchJustPressed: !guarded && snap.justPressed.cancel,
      interactJustPressed: !guarded && snap.justPressed.actionSecondary,
      cycleToolDelta,
      directToolSlot,
    };
  }

  private syncCamera(dtSeconds: number): void {
    const dt = Number.isFinite(dtSeconds) ? Math.max(0, Math.min(0.1, dtSeconds)) : 0;

    // 1. Scenic title establishing overview
    if (this.sim.mode === "title") {
      if (!this.frozen && !this.debugPanelPaused) {
        this.titleOrbitPhase = (this.titleOrbitPhase + dt * 0.14) % (Math.PI * 200);
      }
      const preset = TITLE_CAMERA_PRESETS[this.sim.missionId];
      const swayX = Math.sin(this.titleOrbitPhase) * 3.0;
      const swayZ = Math.cos(this.titleOrbitPhase) * 1.4;
      this.camera.position.set(preset.eyeX + swayX, preset.eyeY, preset.eyeZ + swayZ);
      this.titleTargetVec.set(preset.targetX, preset.targetY, preset.targetZ);
      this.camera.setTarget(this.titleTargetVec);
      this.camera.fov = BASE_CAMERA_FOV;
      this.lastActiveVehicleId = null;
      return;
    }

    // Tactile camera shake decay
    let shakePitch = 0;
    let shakeYaw = 0;
    let shakeRoll = 0;
    if (this.shakeTime > 0 && !this.frozen && this.sim.mode === "playing" && !this.isPaused) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const decay =
        this.shakeIntensity * (this.shakeTime > 0 ? Math.min(1, this.shakeTime * 5.5) : 0);
      const t = this.shakeTime * 52;
      shakePitch = Math.sin(t * 1.3) * decay;
      shakeYaw = Math.cos(t * 1.7) * decay * 0.7;
      shakeRoll = Math.sin(t * 2.1) * decay * 0.85;
      if (this.shakeTime === 0) {
        this.shakeIntensity = 0;
      }
    }

    // 2. Third-person vehicle chase camera (authentic Teardown driving perspective)
    const vehicle = this.sim.activeVehicle;
    if (vehicle) {
      if (this.lastActiveVehicleId !== vehicle.id || dt <= 0) {
        this.chaseCamYaw = vehicle.yaw;
        this.lastActiveVehicleId = vehicle.id;
      } else {
        this.chaseCamYaw = lerpAngle(this.chaseCamYaw, vehicle.yaw, Math.min(1, dt * 6.5));
      }

      const dist = vehicle.kind === "dump-truck" ? 7.8 : 6.2;
      const heightOffset = vehicle.height + 2.35;
      const sinYaw = Math.sin(this.chaseCamYaw);
      const cosYaw = Math.cos(this.chaseCamYaw);

      let camX = clamp(vehicle.x - sinYaw * dist, 1.4, WORLD_SIZE_X - 1.4);
      let camY = Math.max(vehicle.y + 1.9, vehicle.y + heightOffset);
      let camZ = clamp(vehicle.z - cosYaw * dist, 1.4, WORLD_SIZE_Z - 1.4);

      // Pull chase camera forward whenever a solid wall/roof sits between the vehicle cab and camera
      const pivot: Vec3 = {
        x: vehicle.x,
        y: vehicle.y + vehicle.height * 0.85,
        z: vehicle.z,
      };
      const toCamX = camX - pivot.x;
      const toCamY = camY - pivot.y;
      const toCamZ = camZ - pivot.z;
      const desiredDist = Math.hypot(toCamX, toCamY, toCamZ);
      if (desiredDist > 1.8) {
        const hit = this.sim.world.raycast(pivot, { x: toCamX, y: toCamY, z: toCamZ }, desiredDist);
        if (hit.hit && hit.distance < desiredDist) {
          const safeDist = Math.max(1.8, hit.distance - 0.45);
          const scale = safeDist / desiredDist;
          camX = pivot.x + toCamX * scale;
          camY = pivot.y + toCamY * scale;
          camZ = pivot.z + toCamZ * scale;
        }
      }

      this.camera.position.set(camX, camY, camZ);
      this.chaseTargetVec.set(
        vehicle.x + Math.sin(vehicle.yaw) * 3.4,
        vehicle.y + vehicle.height * 0.72,
        vehicle.z + Math.cos(vehicle.yaw) * 3.4,
      );
      this.camera.setTarget(this.chaseTargetVec);
      this.camera.rotation.x += shakePitch;
      this.camera.rotation.y += shakeYaw;
      this.camera.rotation.z += shakeRoll;

      const speedRatio = Math.min(1, Math.abs(vehicle.speed) / Math.max(1, vehicle.maxSpeed));
      const targetFov = VEHICLE_CAMERA_FOV + speedRatio * 0.06;
      this.currentFov =
        dt <= 0 ? targetFov : this.currentFov + (targetFov - this.currentFov) * Math.min(1, dt * 8);
      this.camera.fov = this.currentFov;
      return;
    }

    this.lastActiveVehicleId = null;

    // 3. First-person on-foot camera
    const p = this.sim.player;
    const targetEyeHeight = p.crouching ? PLAYER_EYE_CROUCH : PLAYER_EYE_STAND;
    const targetFov = BASE_CAMERA_FOV + (SPRINT_CAMERA_FOV - BASE_CAMERA_FOV) * p.sprintFactor;
    if (dt <= 0) {
      this.currentEyeHeight = targetEyeHeight;
      this.currentFov = targetFov;
    } else {
      this.currentEyeHeight += (targetEyeHeight - this.currentEyeHeight) * Math.min(1, dt * 12);
      this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 8);
    }

    let bobX = 0;
    let bobY = 0;
    const horizSpeed = Math.hypot(p.vx, p.vz);
    if (
      this.sim.mode === "playing" &&
      this.getActiveOverlay() === "none" &&
      p.grounded &&
      horizSpeed > 0.25
    ) {
      const speedRatio = Math.min(1, horizSpeed / 8.0);
      bobY = Math.sin(p.bobPhase * 2) * 0.032 * speedRatio;
      bobX = Math.cos(p.bobPhase) * 0.018 * speedRatio;
    }

    const rightX = Math.cos(p.yaw);
    const rightZ = -Math.sin(p.yaw);

    this.camera.position.set(
      p.x + rightX * bobX,
      p.y + this.currentEyeHeight + bobY,
      p.z + rightZ * bobX,
    );
    // Simulation pitch matches Babylon LH convention (positive pitch looks down, y = -sin(pitch))
    this.camera.rotation.set(p.pitch + shakePitch, p.yaw + shakeYaw, shakeRoll);
    this.camera.fov = this.currentFov;
  }

  private syncHudOnly(): void {
    this.hud.setMuted(this.audio.isMuted());
    const overlay = this.getActiveOverlay();
    const hudSnap = this.sim.getHudSnapshot(
      overlay,
      this.getActiveInputMode(),
      this.isPointerLocked(),
      this.saveData.missions,
    );
    this.hud.update(hudSnap, this.sim);
  }

  private syncPresentation(dtSeconds: number, drainedEvents: readonly SimEvent[]): void {
    if (this.disposed) {
      return;
    }

    const overlay = this.getActiveOverlay();
    if (this.sim.mode !== "playing" || overlay !== "none" || this.debugPanelPaused) {
      this.releasePointerLock();
    }

    if (this.sim.worldRevision !== this.lastWorldRevision) {
      this.lastWorldRevision = this.sim.worldRevision;
      this.shakeTime = 0;
      this.shakeIntensity = 0;
      this.titleOrbitPhase = 0;
      this.currentEyeHeight = this.sim.player.crouching ? PLAYER_EYE_CROUCH : PLAYER_EYE_STAND;
      this.currentFov = BASE_CAMERA_FOV;
      this.lastActiveVehicleId = null;
      this.pendingMouseYaw = 0;
      this.pendingMousePitch = 0;
    }

    const clampedDt = Number.isFinite(dtSeconds) ? Math.max(0, Math.min(0.1, dtSeconds)) : 0;
    const pausedOrFrozen =
      this.startup.isLoading() ||
      this.isPaused ||
      this.mapOpen ||
      this.frozen ||
      this.debugPanelPaused;
    const renderDt = pausedOrFrozen ? 0 : clampedDt;
    if (renderDt > 0) {
      this.visualPhase += renderDt;
    }

    // Audio music & continuous tool/engine loops
    this.audio.updateMusic(
      this.sim.mode,
      this.sim.phase,
      this.sim.alarmTimeRemaining,
      pausedOrFrozen,
    );
    const activeVehicle = this.sim.activeVehicle;
    this.audio.updateContinuous({
      blowtorch: this.sim.blowtorchActive,
      extinguisher: this.sim.extinguisherActive,
      inVehicle: activeVehicle !== null,
      vehicleSpeedRatio: activeVehicle
        ? Math.min(1, Math.abs(activeVehicle.speed) / Math.max(1, activeVehicle.maxSpeed))
        : 0,
      paused: pausedOrFrozen || this.sim.mode !== "playing",
    });

    this.syncCamera(renderDt);
    this.worldRenderer.sync(this.sim, renderDt, this.visualPhase, drainedEvents);
    this.entities3d.sync(this.sim, this.camera, drainedEvents, renderDt, this.visualPhase);
    this.syncHudOnly();
  }

  public update(dtSeconds: number): void {
    if (this.disposed) {
      return;
    }

    const clampedDt = Number.isFinite(dtSeconds) ? Math.max(0, Math.min(0.1, dtSeconds)) : 0;

    if (
      this.startup.tickLoading(this.context.input, {
        debugPaused: this.debugPanelPaused,
        debugInputModeOverride: this.debugInputModeOverride,
        onCancel: () => {
          this.triggerReturnToLauncher();
        },
      })
    ) {
      this.pendingMouseYaw = 0;
      this.pendingMousePitch = 0;
      return;
    }

    if (this.startup.consumePostLoadGuard()) {
      this.pendingMouseYaw = 0;
      this.pendingMousePitch = 0;
      this.syncPresentation(clampedDt, []);
      return;
    }

    const inputSnap = this.context.input.getSnapshot();

    if (
      inputSnap.justPressed.confirm ||
      inputSnap.justPressed.triggerRight ||
      inputSnap.justPressed.actionSecondary ||
      inputSnap.justPressed.actionTertiary
    ) {
      this.audio.unlock();
    }

    if (this.debugPanelPaused) {
      this.pendingMouseYaw = 0;
      this.pendingMousePitch = 0;
      this.syncPresentation(0, []);
      return;
    }

    // Handle suppressed Esc edge right after unintentional pointer unlock auto-pause
    if (this.suppressNextPauseToggle) {
      if (inputSnap.justPressed.pause || inputSnap.justPressed.cancel) {
        this.suppressNextPauseToggle = false;
        this.syncPresentation(0, []);
        return;
      }
      this.suppressNextPauseToggle = false;
    }

    // Pause / Map toggle edges while in playing mode
    if (this.sim.mode === "playing") {
      if (inputSnap.justPressed.pause) {
        if (this.mapOpen) {
          this.mapOpen = false;
          this.postResumeGuardFrames = 1;
          this.latchIfTriggerHeld();
        } else {
          this.isPaused = !this.isPaused;
          if (!this.isPaused) {
            this.postResumeGuardFrames = 1;
            this.latchIfTriggerHeld();
          } else {
            this.releasePointerLock();
          }
        }
        this.audio.playUiClick();
        this.pendingMouseYaw = 0;
        this.pendingMousePitch = 0;
        this.syncPresentation(0, []);
        return;
      }

      if (!this.isPaused && inputSnap.justPressed.actionTertiary) {
        this.mapOpen = !this.mapOpen;
        if (this.mapOpen) {
          this.releasePointerLock();
        } else {
          this.postResumeGuardFrames = 1;
          this.latchIfTriggerHeld();
        }
        this.audio.playUiClick();
        this.pendingMouseYaw = 0;
        this.pendingMousePitch = 0;
        this.syncPresentation(0, []);
        return;
      }
    }

    const overlay = this.getActiveOverlay();
    if (overlay !== "none") {
      // Clear accumulated look deltas while an overlay is open
      this.pendingMouseYaw = 0;
      this.pendingMousePitch = 0;

      const jp = inputSnap.justPressed;
      const shouldPlayMove =
        overlay === "title"
          ? jp.up || jp.down
          : overlay !== "map" && (jp.up || jp.down || jp.left || jp.right);
      if (shouldPlayMove) {
        this.audio.playUiMove();
      }
      this.hud.handleMenuInput({
        up: jp.up,
        down: jp.down,
        left: jp.left,
        right: jp.right,
        confirm: jp.confirm,
        cancel: jp.cancel,
        altToggle: jp.actionTertiary,
      });

      const events = this.sim.drainEvents();
      this.handleSimEvents(events);
      this.syncPresentation(clampedDt, events);
      return;
    }

    // Active gameplay step
    if (!this.frozen && this.sim.mode === "playing") {
      const frameInput = this.buildGameplayFrameInput(inputSnap, clampedDt);
      this.sim.step(clampedDt, frameInput);
    } else {
      this.pendingMouseYaw = 0;
      this.pendingMousePitch = 0;
    }

    const events = this.sim.drainEvents();
    this.handleSimEvents(events);
    this.syncPresentation(clampedDt, events);
  }

  public resize(width: number, height: number): void {
    if (this.disposed) {
      return;
    }
    this.hud.resize(width, height);
    this.startup.resize(width, height);
  }

  public getCamera(): CameraDebugState {
    return {
      x: Number(this.camera.position.x.toFixed(2)),
      y: Number(this.camera.position.y.toFixed(2)),
      z: Number(this.camera.position.z.toFixed(2)),
      yaw: Number(this.camera.rotation.y.toFixed(3)),
      pitch: Number(this.camera.rotation.x.toFixed(3)),
      fov: Number(this.camera.fov.toFixed(3)),
    };
  }

  private ensurePlayingMode(): void {
    if (this.sim.mode !== "playing") {
      this.sim.loadMission(this.sim.missionId, {
        sandbox: this.sim.sandbox,
        relaxedTimer: this.sim.relaxedTimer,
        startPlaying: true,
      });
    }
    this.isPaused = false;
    this.mapOpen = false;
  }

  private runDebugDetonation(pos: Vec3, radius: number, strength: number): number {
    const broken = this.sim.detonateAt(pos, radius, strength);
    const events = this.sim.drainEvents();
    this.handleSimEvents(events);
    this.worldRenderer.flushAllChunks(this.sim);
    this.syncPresentation(0, events);
    return broken;
  }

  private createDebugHandle(): GameDebugHandle {
    const startMissionAction = (missionId?: unknown, sandbox?: unknown): void => {
      const targetMission = isMissionId(missionId) ? missionId : this.sim.missionId;
      const targetSandbox = typeof sandbox === "boolean" ? sandbox : this.sim.sandbox;
      this.isPaused = false;
      this.mapOpen = false;
      this.sim.loadMission(targetMission, {
        sandbox: targetSandbox,
        relaxedTimer: this.sim.relaxedTimer,
        startPlaying: true,
      });
      this.worldRenderer.flushAllChunks(this.sim);
      this.syncPresentation(0, []);
    };

    const selectMissionAction = (missionId: unknown): void => {
      if (!isMissionId(missionId)) {
        return;
      }
      const stayInPlaying = this.sim.mode === "playing";
      this.isPaused = false;
      this.mapOpen = false;
      this.sim.loadMission(missionId, {
        sandbox: this.sim.sandbox,
        relaxedTimer: this.sim.relaxedTimer,
        startPlaying: stayInPlaying,
      });
      this.worldRenderer.flushAllChunks(this.sim);
      this.syncPresentation(0, []);
    };

    const selectToolAction = (toolId: unknown): void => {
      if (!isToolId(toolId)) {
        return;
      }
      this.sim.selectTool(toolId);
      this.syncPresentation(0, []);
    };

    const triggerExplosionAction = (
      x: unknown,
      y: unknown,
      z: unknown,
      radius?: unknown,
      strength?: unknown,
    ): number => {
      const pos: Vec3 = {
        x: finiteNumber(x, this.sim.player.x),
        y: finiteNumber(y, this.sim.player.y + 1.0),
        z: finiteNumber(z, this.sim.player.z),
      };
      return this.runDebugDetonation(pos, finiteNumber(radius, 2.75), finiteNumber(strength, 5));
    };

    const addSprayArrowAction = (
      x: unknown,
      y: unknown,
      z: unknown,
      yaw?: unknown,
      isArrow?: unknown,
    ): void => {
      const pos: Vec3 = {
        x: finiteNumber(x, this.sim.player.x),
        y: finiteNumber(y, this.sim.player.y),
        z: finiteNumber(z, this.sim.player.z),
      };
      this.sim.addSprayMarkDirect(
        pos,
        { x: 0, y: 1, z: 0 },
        finiteNumber(yaw, this.sim.player.yaw),
        isArrow !== false,
      );
      const events = this.sim.drainEvents();
      this.syncPresentation(0, events);
    };

    const stepSingleFrame = (dt?: unknown): void => {
      const stepDt =
        typeof dt === "number" && Number.isFinite(dt) && dt > 0 ? dt : FIXED_STEP_SECONDS;
      const prevFrozen = this.frozen;
      const prevDebugPaused = this.debugPanelPaused;
      this.frozen = false;
      this.debugPanelPaused = false;
      try {
        this.update(stepDt);
      } finally {
        this.frozen = prevFrozen;
        this.debugPanelPaused = prevDebugPaused;
      }
    };

    const resetRunAction = (): void => {
      this.isPaused = false;
      this.mapOpen = false;
      this.sim.restartMission();
      const events = this.sim.drainEvents();
      this.worldRenderer.flushAllChunks(this.sim);
      this.syncPresentation(0, events);
    };

    return {
      gameId: GAME_ID,
      title: GAME_TITLE,
      onPanelOpenChange: (open: boolean) => {
        this.debugPanelPaused = open;
        if (open) {
          this.releasePointerLock();
        }
        if (this.startup.isLoading()) {
          this.syncLoadingHints();
        } else {
          this.syncPresentation(0, []);
        }
      },
      controls: [
        {
          kind: "toggle",
          id: "freezeSim",
          label: "Freeze Simulation",
          get: () => this.frozen,
          set: (value) => {
            this.frozen = value;
            this.syncPresentation(0, []);
          },
        },
        {
          kind: "action",
          id: "stepFrame",
          label: "Step Frame",
          run: () => {
            stepSingleFrame(FIXED_STEP_SECONDS);
          },
        },
        {
          kind: "toggle",
          id: "sandboxMode",
          label: "Sandbox Mode (No Alarm / Infinite Ammo)",
          get: () => this.sim.sandbox,
          set: (value) => {
            this.sim.setSandbox(value);
            this.syncPresentation(0, []);
          },
        },
        {
          kind: "toggle",
          id: "relaxedTimer",
          label: "Relaxed Timer (90s)",
          get: () => this.sim.relaxedTimer,
          set: (value) => {
            this.sim.setRelaxedTimer(value);
            this.persistRelaxedTimer(value);
            this.syncPresentation(0, []);
          },
        },
        {
          kind: "action",
          id: "triggerAlarm",
          label: "Trigger Heist Alarm",
          run: () => {
            this.ensurePlayingMode();
            this.sim.setSandbox(false);
            this.sim.triggerAlarm("DEBUG SECURITY ALARM!");
            const events = this.sim.drainEvents();
            this.handleSimEvents(events);
            this.syncPresentation(0, events);
          },
        },
        {
          kind: "action",
          id: "retryFromPrep",
          label: "Retry From Prep Snapshot",
          run: () => {
            if (this.sim.retryFromPrep()) {
              this.isPaused = false;
              this.mapOpen = false;
              this.worldRenderer.flushAllChunks(this.sim);
              this.syncPresentation(0, []);
            }
          },
        },
        {
          kind: "action",
          id: "resetRun",
          label: "Reset Mission",
          run: () => {
            resetRunAction();
          },
        },
        {
          kind: "action",
          id: "returnToLauncher",
          label: "Return to Launcher",
          run: () => {
            this.triggerReturnToLauncher();
          },
        },
      ],
      actions: {
        freezeSim: (enabled?: unknown) => {
          this.frozen = typeof enabled === "boolean" ? enabled : !this.frozen;
          this.syncPresentation(0, []);
        },
        stepFrame: (dt?: unknown) => {
          stepSingleFrame(dt);
        },
        resetVisualPhase: () => {
          this.visualPhase = 0;
          this.titleOrbitPhase = 0;
          this.shakeTime = 0;
          this.shakeIntensity = 0;
          this.worldRenderer.resetVisualPhase();
          this.entities3d.resetVisualPhase();
          this.syncPresentation(0, []);
        },
        clearToast: () => {
          this.sim.clearToast();
          this.syncHudOnly();
        },
        setPaused: (paused: unknown) => {
          if (typeof paused === "boolean") {
            if (paused) {
              this.ensurePlayingMode();
              this.isPaused = true;
              this.mapOpen = false;
              this.releasePointerLock();
            } else {
              this.isPaused = false;
            }
            this.syncPresentation(0, []);
          }
        },
        togglePause: () => {
          if (this.sim.mode === "playing") {
            this.isPaused = !this.isPaused;
            if (this.isPaused) {
              this.mapOpen = false;
              this.releasePointerLock();
            }
            this.syncPresentation(0, []);
          }
        },
        setMapOpen: (open: unknown) => {
          if (typeof open === "boolean") {
            if (open) {
              this.ensurePlayingMode();
              this.mapOpen = true;
              this.isPaused = false;
              this.releasePointerLock();
            } else {
              this.mapOpen = false;
            }
            this.syncPresentation(0, []);
          }
        },
        toggleMap: () => {
          if (this.sim.mode === "playing") {
            this.mapOpen = !this.mapOpen;
            if (this.mapOpen) {
              this.isPaused = false;
              this.releasePointerLock();
            }
            this.syncPresentation(0, []);
          }
        },
        setInputMode: (mode: unknown) => {
          if (mode === "xbox" || mode === "gamepad") {
            this.debugInputModeOverride = "xbox";
          } else if (mode === "keyboard-mouse" || mode === "keyboard") {
            this.debugInputModeOverride = "keyboard-mouse";
          } else {
            this.debugInputModeOverride = null;
          }
          this.syncLoadingHints();
          this.syncHudOnly();
        },
        startMission: startMissionAction,
        startGame: startMissionAction,
        selectTitleMission: (missionId: unknown) => {
          if (!isMissionId(missionId)) {
            return;
          }
          this.isPaused = false;
          this.mapOpen = false;
          this.sim.loadMission(missionId, {
            sandbox: this.sim.sandbox,
            relaxedTimer: this.sim.relaxedTimer,
            startPlaying: false,
          });
          this.worldRenderer.flushAllChunks(this.sim);
          this.syncPresentation(0, []);
        },
        selectMission: selectMissionAction,
        toggleSandbox: (enabled?: unknown) => {
          const next = typeof enabled === "boolean" ? enabled : !this.sim.sandbox;
          this.sim.setSandbox(next);
          this.syncPresentation(0, []);
        },
        toggleRelaxedTimer: (enabled?: unknown) => {
          const next = typeof enabled === "boolean" ? enabled : !this.sim.relaxedTimer;
          this.sim.setRelaxedTimer(next);
          this.persistRelaxedTimer(next);
          this.syncPresentation(0, []);
        },
        selectTool: selectToolAction,
        equipTool: selectToolAction,
        setPose: (x: unknown, y: unknown, z: unknown, yaw?: unknown, pitch?: unknown) => {
          this.sim.setPose(
            finiteNumber(x, this.sim.player.x),
            finiteNumber(y, this.sim.player.y),
            finiteNumber(z, this.sim.player.z),
            finiteNumber(yaw, this.sim.player.yaw),
            finiteNumber(pitch, this.sim.player.pitch),
          );
          this.syncPresentation(0, []);
        },
        triggerExplosion: triggerExplosionAction,
        detonateAt: (
          xOrPos: unknown,
          yOrRadius?: unknown,
          zOrStrength?: unknown,
          radius?: unknown,
          strength?: unknown,
        ) => {
          if (xOrPos && typeof xOrPos === "object") {
            const raw = xOrPos as Partial<Record<keyof Vec3, unknown>>;
            const pos: Vec3 = {
              x: finiteNumber(raw.x, this.sim.player.x),
              y: finiteNumber(raw.y, this.sim.player.y + 1.0),
              z: finiteNumber(raw.z, this.sim.player.z),
            };
            return this.runDebugDetonation(
              pos,
              finiteNumber(yOrRadius, 2.75),
              finiteNumber(zOrStrength, 5),
            );
          }
          return triggerExplosionAction(xOrPos, yOrRadius, zOrStrength, radius, strength);
        },
        placePlank: (
          ax: unknown,
          ay: unknown,
          az: unknown,
          bx: unknown,
          by: unknown,
          bz: unknown,
        ) => {
          const plank = this.sim.placePlankDirect(
            {
              x: finiteNumber(ax, this.sim.player.x),
              y: finiteNumber(ay, this.sim.player.y),
              z: finiteNumber(az, this.sim.player.z),
            },
            {
              x: finiteNumber(bx, this.sim.player.x + 2),
              y: finiteNumber(by, this.sim.player.y),
              z: finiteNumber(bz, this.sim.player.z),
            },
          );
          const events = this.sim.drainEvents();
          this.handleSimEvents(events);
          this.syncPresentation(0, events);
          return plank;
        },
        addSprayArrow: addSprayArrowAction,
        addSpray: addSprayArrowAction,
        triggerAlarm: (reason?: unknown) => {
          this.ensurePlayingMode();
          this.sim.setSandbox(false);
          const triggered = this.sim.triggerAlarm(
            typeof reason === "string" && reason.length > 0 ? reason : "SECURITY ALARM TRIPPED!",
          );
          const events = this.sim.drainEvents();
          this.handleSimEvents(events);
          this.syncPresentation(0, events);
          return triggered;
        },
        setAlarmTime: (seconds: unknown) => {
          if (typeof seconds === "number" && Number.isFinite(seconds)) {
            this.sim.setAlarmTime(seconds);
            this.syncPresentation(0, []);
          }
        },
        collectTarget: (idOrIndex?: unknown) => {
          this.ensurePlayingMode();
          let ok = false;
          if (typeof idOrIndex === "string" || typeof idOrIndex === "number") {
            ok = this.sim.collectTarget(idOrIndex);
          } else {
            const nextUncollected = this.sim.targets.find((t) => !t.collected);
            if (nextUncollected) {
              ok = this.sim.collectTarget(nextUncollected.id);
            }
          }
          const events = this.sim.drainEvents();
          this.handleSimEvents(events);
          this.syncPresentation(0, events);
          return ok;
        },
        enterVehicle: (vehicleId?: unknown) => {
          this.ensurePlayingMode();
          const ok = this.sim.enterVehicle(typeof vehicleId === "string" ? vehicleId : undefined);
          const events = this.sim.drainEvents();
          this.handleSimEvents(events);
          this.syncPresentation(0, events);
          return ok;
        },
        exitVehicle: () => {
          const ok = this.sim.exitVehicle();
          const events = this.sim.drainEvents();
          this.handleSimEvents(events);
          this.syncPresentation(0, events);
          return ok;
        },
        savePrepSnapshot: () => {
          this.sim.capturePrepSnapshot();
          this.syncPresentation(0, []);
        },
        retryFromPrep: () => {
          const ok = this.sim.retryFromPrep();
          if (ok) {
            this.isPaused = false;
            this.mapOpen = false;
            this.worldRenderer.flushAllChunks(this.sim);
            this.syncPresentation(0, []);
          }
          return ok;
        },
        completeMission: () => {
          this.ensurePlayingMode();
          const ok = this.sim.completeMission();
          const events = this.sim.drainEvents();
          this.handleSimEvents(events);
          this.syncPresentation(0, events);
          return ok;
        },
        triggerFail: (reason?: unknown) => {
          this.ensurePlayingMode();
          this.sim.triggerFail(
            typeof reason === "string" && reason.length > 0
              ? reason
              : "SECURITY ARRIVED — TIME EXPIRED!",
          );
          const events = this.sim.drainEvents();
          this.handleSimEvents(events);
          this.syncPresentation(0, events);
        },
        stepSimEmpty: (seconds?: unknown) => {
          const dt =
            typeof seconds === "number" && Number.isFinite(seconds) ? seconds : FIXED_STEP_SECONDS;
          this.sim.step(dt, EMPTY_FRAME_INPUT);
          const events = this.sim.drainEvents();
          this.handleSimEvents(events);
          this.syncPresentation(dt, events);
        },
        resetRun: resetRunAction,
        returnToLauncher: () => {
          this.triggerReturnToLauncher();
        },
      },
      getState: () => {
        const simSummary = this.sim.getDebugSummary();
        return {
          runtime: "babylon",
          ...simSummary,
          overlay: this.getActiveOverlay(),
          loading: this.startup.isLoading(),
          loadingProgress: this.startup.getProgress(),
          coldLoadMs: this.startup.progressive ? this.startup.getColdLoadMs() : null,
          isPaused: this.isPaused,
          mapOpen: this.mapOpen,
          frozen: this.frozen,
          debugPanelPaused: this.debugPanelPaused,
          modelsReady: !this.startup.isLoading() && this.catalog.areModelsReady(),
          loadedModels: this.catalog.getLoadedModelCount(),
          totalModels: this.catalog.getTotalModelCount(),
          activeLights: this.worldRenderer.getActiveLightCount(),
          pointerLocked: this.isPointerLocked(),
          inputMode: this.getActiveInputMode(),
          camera: this.getCamera(),
        };
      },
    };
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.debugPanelPaused = false;
    this.isPaused = false;
    this.mapOpen = false;

    this.startup.dispose();

    if (typeof this.canvas.removeEventListener === "function") {
      this.canvas.removeEventListener("mousedown", this.handleCanvasMouseDown);
      this.canvas.removeEventListener("click", this.handleCanvasClick);
    }
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("pointerlockchange", this.handlePointerLockChange);
      document.removeEventListener("pointerlockerror", this.handlePointerLockError);
      document.removeEventListener("mousemove", this.handleDocumentMouseMove);
    }

    this.releasePointerLock();
    this.context.input.setMouseRightAsTriggerLeft?.(true);
    this.context.debug?.unregister(GAME_ID);

    this.audio.dispose();
    this.hud.dispose();
    this.entities3d.dispose();
    this.worldRenderer.dispose();
    this.catalog.dispose();
    this.camera.dispose();
  }
}
