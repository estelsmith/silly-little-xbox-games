import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import {
  createBabylonStartupSession,
  runWideFovShaderWarmup,
  shouldUseProgressiveLoading,
  type BabylonLoadingTheme,
  type BabylonStartupSession,
  type LoadingInputMode,
  type WideFovWarmupPose,
} from "../../shared/babylonLoading.ts";
import type { GameDebugHandle } from "../../shared/debug.ts";
import type { ModelContainerLoader } from "../../shared/modelAssets.ts";
import type { StorageLike } from "../../shared/storage.ts";
import type { CustomGameContext } from "../../shared/types.ts";
import { ScheduleOneAudio } from "./audio.ts";
import {
  EYE_HEIGHT_CROUCH,
  EYE_HEIGHT_SKATEBOARD,
  EYE_HEIGHT_STAND,
  GAME_ID,
  GAME_TITLE,
} from "./constants.ts";
import { ScheduleOneEntities3D } from "./entities3d.ts";
import { ScheduleOneHud, type HudActions, type InputMode } from "./hud.ts";
import { ScheduleOneModelCatalog } from "./modelCatalog.ts";
import { ScheduleOneSimulation } from "./simulation.ts";
import {
  ATM_KIOSK_SPOT,
  DEAD_DROP_SPOTS,
  MOTEL_BED_SPOT,
  PLAYER_START_POSE,
  SHOP_COUNTER_SPOT,
  SWEATSHOP_DOOR_SPOT,
  getCustomerSpotById,
} from "./townLayout.ts";
import type {
  EffectId,
  PhoneTab,
  PoliceAlertState,
  ScheduleOneSnapshot,
  SimEvent,
} from "./types.ts";
import { ScheduleOneWorldBuilder } from "./worldBuilder.ts";

const FIXED_STEP_SECONDS = 1 / 60;
const BASE_CAMERA_FOV = 0.94;
const SKATE_CAMERA_FOV = 1.04;
const WARMUP_CAMERA_FOV = 1.55;
const POST_LOAD_GUARD_FRAMES = 2;
const TITLE_LOOK_TARGET = new Vector3(-32.0, 2.7, -14.0);
const WARMUP_POSES: readonly WideFovWarmupPose[] = [
  {
    x: 14,
    y: 15,
    z: -24,
    yaw: Math.atan2(-38, 18),
    pitch: Math.atan2(13, Math.hypot(38, 18)),
  },
  {
    x: -30,
    y: 6,
    z: 14,
    yaw: Math.atan2(-2, -24),
    pitch: Math.atan2(4.5, Math.hypot(2, 24)),
  },
];

const SCHEDULE_ONE_LOADING_THEME: BabylonLoadingTheme = {
  background: "radial-gradient(ellipse at 50% 24%, #1a1230 0%, #0f141c 56%, #080b12 100%)",
  cardBackground: "rgba(15, 20, 28, 0.94)",
  cardBorder: "rgba(74, 222, 128, 0.45)",
  accentColor: "#4ade80",
  barGradient: "linear-gradient(90deg, #22c55e, #4ade80, #a855f7)",
  titleColor: "#ffffff",
  eyebrowColor: "#4ade80",
  subtitleColor: "#c084fc",
  stageColor: "#f8fafc",
  detailColor: "#94a3b8",
  keycapBg: "rgba(74, 222, 128, 0.14)",
  keycapBorder: "rgba(74, 222, 128, 0.45)",
  titleShadow: "0 4px 24px rgba(168, 85, 247, 0.45)",
  fontFamily: '"Bahnschrift", "Segoe UI", system-ui, -apple-system, sans-serif',
};

const VALID_EFFECT_IDS: readonly EffectId[] = [
  "calming",
  "refreshing",
  "energizing",
  "sedating",
  "calorie-dense",
  "gingeritis",
  "anti-gravity",
  "balding",
  "spicy",
  "bright-eyed",
  "glowing",
  "cyclopean",
  "explosive",
];

interface TeleportPreset {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
}

const TELEPORT_PRESETS: Readonly<Record<string, TeleportPreset>> = {
  "grow-room": {
    x: PLAYER_START_POSE.x,
    y: PLAYER_START_POSE.y,
    z: PLAYER_START_POSE.z,
    yaw: PLAYER_START_POSE.yaw,
    pitch: PLAYER_START_POSE.pitch,
  },
  motel: {
    x: -22.5,
    y: 0,
    z: -12.0,
    yaw: -0.92,
    pitch: 0.04,
  },
  "motel-bed": {
    x: MOTEL_BED_SPOT.x - 1.4,
    y: 0,
    z: MOTEL_BED_SPOT.z - 1.2,
    yaw: 0.72,
    pitch: -0.18,
  },
  "skate-park": {
    x: -11.5,
    y: 0,
    z: -4.5,
    yaw: 0.55,
    pitch: -0.05,
  },
  "taco-ticklers": {
    x: 0.0,
    y: 0,
    z: 17.5,
    yaw: 0,
    pitch: 0.02,
  },
  "gas-mart": {
    x: SHOP_COUNTER_SPOT.x - 3.0,
    y: 0,
    z: SHOP_COUNTER_SPOT.z + 2.5,
    yaw: 2.35,
    pitch: -0.04,
  },
  atm: {
    x: ATM_KIOSK_SPOT.x - 2.2,
    y: 0,
    z: ATM_KIOSK_SPOT.z - 1.8,
    yaw: 0.85,
    pitch: -0.04,
  },
  sweatshop: {
    x: SWEATSHOP_DOOR_SPOT.x - 3.0,
    y: 0,
    z: SWEATSHOP_DOOR_SPOT.z,
    yaw: Math.PI / 2,
    pitch: 0.02,
  },
  "dead-drop": {
    x: (DEAD_DROP_SPOTS[0]?.x ?? -42.4) - 1.8,
    y: 0,
    z: DEAD_DROP_SPOTS[0]?.z ?? -14.5,
    yaw: Math.PI / 2,
    pitch: -0.08,
  },
  trent: {
    x: getCustomerSpotById("spot-motel-courtyard").x + 2.4,
    y: 0,
    z: getCustomerSpotById("spot-motel-courtyard").z - 1.6,
    yaw: -0.98,
    pitch: -0.04,
  },
  overpass: {
    x: -6.0,
    y: 0,
    z: 38.0,
    yaw: 0.12,
    pitch: 0.08,
  },
};

function isPhoneTab(value: unknown): value is PhoneTab {
  return value === "messages" || value === "products" || value === "map" || value === "empire";
}

function isPoliceAlertState(value: unknown): value is PoliceAlertState {
  return (
    value === "patrol" || value === "suspicious" || value === "searching" || value === "pursuit"
  );
}

function isEffectId(value: unknown): value is EffectId {
  return typeof value === "string" && (VALID_EFFECT_IDS as readonly string[]).includes(value);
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

export interface CameraDebugState {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly fov: number;
}

export interface ScheduleOneSceneControllerOptions {
  readonly scene: Scene;
  readonly canvas: HTMLCanvasElement;
  readonly container: HTMLElement;
  readonly context: CustomGameContext;
  readonly fittedWidth: number;
  readonly fittedHeight: number;
  readonly modelLoader?: ModelContainerLoader;
  readonly storage?: StorageLike | null;
  readonly startInMenu?: boolean;
  readonly progressiveLoading?: boolean;
  readonly yieldFrame?: () => Promise<void>;
}

export class ScheduleOneSceneController {
  public readonly camera: UniversalCamera;
  public readonly sim: ScheduleOneSimulation;
  public readonly catalog: ScheduleOneModelCatalog;
  public readonly worldBuilder: ScheduleOneWorldBuilder;
  public readonly entities3d: ScheduleOneEntities3D;
  public readonly audio: ScheduleOneAudio;
  public readonly hud: ScheduleOneHud;

  private readonly scene: Scene;
  private readonly canvas: HTMLCanvasElement;
  private readonly context: CustomGameContext;
  private readonly startup: BabylonStartupSession;

  private debugPanelOpen = false;
  private debugInputModeOverride: InputMode | null = null;
  private wasPointerLocked: boolean;
  private intentionalPointerUnlock = false;
  private pointerLockBlocked = false;
  private returnedToLauncher = false;
  private disposed = false;

  // Camera smoothing, title orbit & subtle tactile shake state
  private currentEyeHeight = EYE_HEIGHT_STAND;
  private currentFov = BASE_CAMERA_FOV;
  private titleOrbitPhase = 0;
  private shakeTime = 0;
  private shakeIntensity = 0;
  private lastWorldRevision: number;

  // Bound DOM listeners (detached strictly in dispose())
  private readonly handleCanvasMouseDown: (event: MouseEvent) => void;
  private readonly handleCanvasClick: () => void;
  private readonly handleCanvasWheel: (event: WheelEvent) => void;
  private readonly handlePointerLockChange: () => void;
  private readonly handlePointerLockError: () => void;
  private readonly handleDocumentMouseMove: (event: MouseEvent) => void;

  constructor(options: ScheduleOneSceneControllerOptions) {
    this.scene = options.scene;
    this.canvas = options.canvas;
    this.context = options.context;
    const useProgressiveLoading = shouldUseProgressiveLoading(
      options.scene,
      options.progressiveLoading,
    );

    // Bind right mouse button to triggerLeft (Sprint / Skateboard Push) and restore on dispose
    this.context.input.setMouseRightAsTriggerLeft?.(true);

    // 1. UniversalCamera with default Babylon inputs detached so 100% flows through SharedInput
    this.camera = new UniversalCamera(
      "schedule-one-camera",
      new Vector3(PLAYER_START_POSE.x, EYE_HEIGHT_STAND, PLAYER_START_POSE.z),
      options.scene,
    );
    this.camera.inputs.clear();
    this.camera.minZ = 0.08;
    this.camera.maxZ = 220;
    this.camera.fov = BASE_CAMERA_FOV;
    this.camera.rotation.set(-PLAYER_START_POSE.pitch, PLAYER_START_POSE.yaw, 0);
    options.scene.activeCamera = this.camera;

    // 2. Core simulation, audio, compiled 3D catalog, world & entity rigs
    this.sim = new ScheduleOneSimulation(options.startInMenu ?? true, options.storage);
    this.lastWorldRevision = this.sim.worldRevision;
    this.audio = new ScheduleOneAudio(this.context.getAudioContext);

    this.catalog = new ScheduleOneModelCatalog(options.scene, {
      ...(options.modelLoader ? { loader: options.modelLoader } : {}),
      autoLoad: !useProgressiveLoading,
      onAllLoaded: () => {
        if (this.disposed || this.returnedToLauncher || this.startup.isLoading()) {
          return;
        }
        this.worldBuilder.refreshCompiledModels();
        this.entities3d.refreshCompiledModels();
      },
    });
    this.worldBuilder = new ScheduleOneWorldBuilder(options.scene, this.catalog, {
      deferBuild: useProgressiveLoading,
    });
    this.entities3d = new ScheduleOneEntities3D(options.scene, this.camera, this.catalog, {
      deferBuild: useProgressiveLoading,
    });

    // 3. Wire EVERY HudActions callback cleanly to ScheduleOneSimulation
    const runHudAction = (action: () => void): void => {
      if (this.startup.isLoading() || this.disposed || this.returnedToLauncher) {
        return;
      }
      this.audio.unlock();
      action();
    };
    const hudActions: HudActions = {
      onActivateTitleOption: (index) => {
        runHudAction(() => {
          this.sim.activateTitleOption(index);
          this.flushPendingAndSync(0);
        });
      },
      onActivatePauseOption: (index) => {
        runHudAction(() => {
          this.sim.activatePauseOption(index);
          this.flushPendingAndSync(0);
        });
      },
      onOpenOverlay: (overlay) => {
        runHudAction(() => {
          this.sim.openOverlay(overlay);
          this.flushPendingAndSync(0);
        });
      },
      onCloseOverlay: () => {
        runHudAction(() => {
          this.sim.closeOverlay();
          this.flushPendingAndSync(0);
        });
      },
      onSelectHotbarSlot: (slotIndex) => {
        runHudAction(() => {
          this.sim.interactLockUntilRelease = true;
          this.sim.selectHotbarSlot(slotIndex);
          this.flushPendingAndSync(0);
        });
      },
      onSelectPhoneTab: (tab) => {
        runHudAction(() => {
          this.sim.selectPhoneTab(tab);
          this.flushPendingAndSync(0);
        });
      },
      onSelectPhoneThread: (threadIndex) => {
        runHudAction(() => {
          this.sim.selectPhoneThread(threadIndex);
          this.flushPendingAndSync(0);
        });
      },
      onExecutePhoneAction: (actionIndex) => {
        runHudAction(() => {
          this.sim.executePhoneAction(actionIndex);
          this.flushPendingAndSync(0);
        });
      },
      onAdjustCounterOffer: (priceDelta, qtyDelta) => {
        runHudAction(() => {
          this.sim.adjustCounterOffer(priceDelta, qtyDelta);
          this.flushPendingAndSync(0);
        });
      },
      onToggleProductListed: (strainIndex) => {
        runHudAction(() => {
          this.sim.toggleProductListed(strainIndex);
          this.flushPendingAndSync(0);
        });
      },
      onAdjustProductPrice: (delta, strainIndex) => {
        runHudAction(() => {
          this.sim.adjustProductPrice(delta, strainIndex);
          this.flushPendingAndSync(0);
        });
      },
      onOrderSupplierSeed: (baseStrainId, quantity) => {
        runHudAction(() => {
          this.sim.orderSupplierSeed(baseStrainId, quantity);
          this.flushPendingAndSync(0);
        });
      },
      onBuyShopItem: (itemIndex) => {
        runHudAction(() => {
          this.sim.buyShopItem(itemIndex);
          this.flushPendingAndSync(0);
        });
      },
      onSelectMixingBud: (budListIndex) => {
        runHudAction(() => {
          this.sim.selectMixingBud(budListIndex);
          this.flushPendingAndSync(0);
        });
      },
      onSelectMixingIngredient: (ingredientListIndex) => {
        runHudAction(() => {
          this.sim.selectMixingIngredient(ingredientListIndex);
          this.flushPendingAndSync(0);
        });
      },
      onSelectPackagingBud: (budListIndex) => {
        runHudAction(() => {
          this.sim.selectPackagingBud(budListIndex);
          this.flushPendingAndSync(0);
        });
      },
      onSelectPackagingMode: (mode) => {
        runHudAction(() => {
          this.sim.selectPackagingMode(mode);
          this.flushPendingAndSync(0);
        });
      },
      onExecuteMix: (budListIndex, ingredientListIndex) => {
        runHudAction(() => {
          this.sim.executeMix(budListIndex, ingredientListIndex);
          this.flushPendingAndSync(0);
        });
      },
      onExecutePackage: (budListIndex, mode) => {
        runHudAction(() => {
          this.sim.executePackage(budListIndex, mode);
          this.flushPendingAndSync(0);
        });
      },
      onExecuteDialogueOption: (optionIndex) => {
        runHudAction(() => {
          this.sim.executeDialogueOption(optionIndex);
          this.flushPendingAndSync(0);
        });
      },
      onExecuteAtmAction: (actionIndex) => {
        runHudAction(() => {
          this.sim.executeAtmAction(actionIndex);
          this.flushPendingAndSync(0);
        });
      },
      onDismissDaySummary: () => {
        runHudAction(() => {
          this.sim.dismissDaySummary();
          this.flushPendingAndSync(0);
        });
      },
      onRequestPointerLock: () => {
        runHudAction(() => {
          this.sim.interactLockUntilRelease = true;
          this.requestCanvasPointerLock();
        });
      },
    };
    this.hud = new ScheduleOneHud(options.container, hudActions);
    this.hud.resize(options.fittedWidth, options.fittedHeight);

    this.startup = createBabylonStartupSession({
      scene: options.scene,
      container: options.container,
      camera: this.camera,
      progressiveLoading: useProgressiveLoading,
      ...(options.yieldFrame ? { yieldFrame: options.yieldFrame } : {}),
      isContextCancelled: () => this.disposed || this.returnedToLauncher,
      postLoadGuardFrames: POST_LOAD_GUARD_FRAMES,
      overlay: {
        gameId: GAME_ID,
        eyebrow: "HYLAND POINT • MOTEL ROOM #1",
        title: "SCHEDULE I",
        subtitle: "Grow · Mix Strains · Dodge Curfew Patrols · Build an Empire",
        initialStage: "INITIALIZING",
        initialDetail: "Opening Motel Room #1...",
        theme: SCHEDULE_ONE_LOADING_THEME,
        initialWidth: options.fittedWidth,
        initialHeight: options.fittedHeight,
        visibleInitially: true,
      },
    });
    this.syncLoadingHints();

    this.wasPointerLocked = this.isPointerLocked();

    // 4. DOM event handlers for pointer lock, mouse look & wheel hotbar cycling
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
        this.sim.interactLockUntilRelease = true;
      }
    };

    this.handleCanvasClick = (): void => {
      if (!this.canAcquirePointerLock()) {
        return;
      }
      this.audio.unlock();
      this.requestCanvasPointerLock();
    };

    this.handleCanvasWheel = (event: WheelEvent): void => {
      if (
        this.startup.isLoading() ||
        this.sim.getMode() !== "playing" ||
        this.sim.getActiveOverlay() !== "none" ||
        this.debugPanelOpen
      ) {
        return;
      }
      if (event.deltaY !== 0) {
        this.sim.cycleHotbar(event.deltaY > 0 ? 1 : -1);
        this.flushPendingAndSync(0);
      }
    };

    this.handlePointerLockError = (): void => {
      this.pointerLockBlocked = true;
      this.sim.interactLockUntilRelease = false;
    };

    this.handlePointerLockChange = (): void => {
      const locked = this.isPointerLocked();
      if (this.wasPointerLocked && !locked) {
        const shouldIgnore =
          this.intentionalPointerUnlock ||
          this.debugPanelOpen ||
          this.sim.frozen ||
          this.sim.debugPanelPaused ||
          this.sim.getMode() !== "playing" ||
          this.sim.getActiveOverlay() !== "none";
        this.intentionalPointerUnlock = false;
        if (!shouldIgnore) {
          this.sim.setPaused(true, true);
          this.flushPendingAndSync(0);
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
        this.startup.isLoading() ||
        !this.isPointerLocked() ||
        this.debugPanelOpen ||
        this.sim.frozen
      ) {
        return;
      }
      const dx = event.movementX;
      const dy = event.movementY;
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
        return;
      }
      this.sim.applyMouseLook(dx, dy);
    };

    if (typeof this.canvas.addEventListener === "function") {
      this.canvas.addEventListener("mousedown", this.handleCanvasMouseDown);
      this.canvas.addEventListener("click", this.handleCanvasClick);
      this.canvas.addEventListener("wheel", this.handleCanvasWheel, { passive: true });
    }
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("pointerlockchange", this.handlePointerLockChange);
      document.addEventListener("pointerlockerror", this.handlePointerLockError);
      document.addEventListener("mousemove", this.handleDocumentMouseMove);
    }

    // 5. Register rich GameDebugHandle synchronously
    this.context.debug?.register(this.createDebugHandle());

    // 6. Launch progressive startup or perform initial synchronous render & HUD sync
    if (this.startup.progressive) {
      void this.runProgressiveStartup();
    } else {
      this.flushPendingAndSync(0);
    }
  }

  private getLoadingInputModeOverride(): LoadingInputMode | null {
    if (this.debugInputModeOverride === null) {
      return null;
    }
    return this.debugInputModeOverride === "gamepad" ? "gamepad" : "keyboard-mouse";
  }

  private syncLoadingHints(): void {
    this.startup.tickLoading(this.context.input, {
      debugPaused: true,
      debugInputModeOverride: this.getLoadingInputModeOverride(),
      onCancel: () => {
        this.triggerReturnToLauncher();
      },
    });
  }

  private runShaderWarmup(): void {
    runWideFovShaderWarmup(this.scene, this.camera, {
      warmupFov: WARMUP_CAMERA_FOV,
      poses: WARMUP_POSES,
      isCancelled: () => this.startup.isCancelled(),
      onAfterRestore: () => {
        this.titleOrbitPhase = 0;
        this.worldBuilder.resetAnimTime();
        this.flushPendingAndSync(0);
      },
    });
  }

  private finishProgressiveLoading(): void {
    this.startup.finish();
    this.flushPendingAndSync(0);
  }

  private async runProgressiveStartup(): Promise<void> {
    const cancelableCatalog = {
      cancel: (): void => {
        this.catalog.cancelLoad();
      },
    };
    this.startup.trackQueue(cancelableCatalog);
    try {
      // Stage 0 (0% -> 8%): Paint opaque overlay on Frame 0, then kick off 12-GLB concurrent fetch
      this.startup.setProgress(0.02, "INITIALIZING", "Opening Motel Room #1...");
      await this.startup.yielder.yieldFrame();
      if (this.startup.isCancelled()) {
        return;
      }

      const totalModels = this.catalog.totalCount;
      let loadedModelsCount = this.catalog.loadedModelCount;
      let inModelStage = false;
      const modelsPromise = this.catalog.loadAll({
        concurrency: 6,
        onModelLoaded: (loaded, total) => {
          loadedModelsCount = loaded;
          if (inModelStage && this.startup.isLoading() && !this.startup.isCancelled()) {
            const frac = total > 0 ? loaded / total : 1;
            this.startup.setProgress(
              0.5 + frac * 0.34,
              "STREAMING ASSETS",
              `Loading Hyland Point props (${String(loaded)}/${String(total)})...`,
            );
          }
        },
      });
      this.startup.setProgress(0.08, "BUILDING HYLAND POINT", "Laying roads, canal & Motel #1...");

      // Stage 1 (8% -> 50%): Build Hyland Point world, yield, then build entity & viewmodel rigs
      this.worldBuilder.build();
      this.startup.setProgress(0.32, "STAGING GROW ROOM", "Setting up pots, stations & locals...");
      await this.startup.yielder.yieldFrame();
      if (this.startup.isCancelled()) {
        return;
      }

      this.entities3d.build();
      inModelStage = true;
      const initialModelFrac = totalModels > 0 ? loadedModelsCount / totalModels : 1;
      this.startup.setProgress(
        0.5 + initialModelFrac * 0.34,
        "STREAMING ASSETS",
        `Loading Hyland Point props (${String(loadedModelsCount)}/${String(totalModels)})...`,
      );
      await this.startup.yielder.yieldFrame();
      if (this.startup.isCancelled()) {
        return;
      }

      // Stage 2 (50% -> 84%): Await remaining GLBs and swap in compiled 3D assets
      await modelsPromise;
      inModelStage = false;
      if (this.startup.isCancelled()) {
        return;
      }

      this.startup.setProgress(0.84, "UPGRADING MODELS", "Attaching compiled 3D assets...");
      this.worldBuilder.refreshCompiledModels();
      this.entities3d.refreshCompiledModels();
      await this.startup.yielder.yieldFrame();
      if (this.startup.isCancelled()) {
        return;
      }

      // Stage 3 (84% -> 100%): Restore render pass, run 2-pass wide-FOV shader warmup & reveal
      this.startup.setProgress(0.9, "COMPILING SHADERS", "Warming up Hyland Point lighting...");
      this.startup.restoreRenderMute();
      this.flushPendingAndSync(0);
      this.runShaderWarmup();

      this.startup.setProgress(1, "READY", "Welcome to Hyland Point");
      await this.startup.yielder.yieldFrame();
      if (this.startup.isCancelled()) {
        return;
      }

      this.finishProgressiveLoading();
    } catch {
      this.startup.restoreRenderMute();
      if (!this.startup.isCancelled()) {
        this.worldBuilder.build();
        this.entities3d.build();
        this.worldBuilder.refreshCompiledModels();
        this.entities3d.refreshCompiledModels();
        this.finishProgressiveLoading();
      }
    } finally {
      this.startup.untrackQueue(cancelableCatalog);
    }
  }

  private isPointerLocked(): boolean {
    return typeof document !== "undefined" && document.pointerLockElement === this.canvas;
  }

  private canAcquirePointerLock(): boolean {
    return (
      !this.startup.isLoading() &&
      this.sim.getMode() === "playing" &&
      this.sim.getActiveOverlay() === "none" &&
      !this.debugPanelOpen
    );
  }

  private getActiveInputMode(): InputMode {
    if (this.debugInputModeOverride !== null) {
      return this.debugInputModeOverride;
    }
    const activeBinding = this.context.input.getLastActiveBinding?.();
    if (activeBinding) {
      return activeBinding.kind === "gamepad" ? "gamepad" : "keyboard";
    }
    return this.context.input.getSnapshot().gamepadConnected ? "gamepad" : "keyboard";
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
        this.sim.interactLockUntilRelease = true;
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
              this.sim.interactLockUntilRelease = false;
            },
          );
        }
      } catch {
        this.pointerLockBlocked = true;
        this.sim.interactLockUntilRelease = false;
      }
    }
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

  private dispatchAudioRumbleAndShake(events: readonly SimEvent[]): void {
    if (events.length === 0) {
      return;
    }
    this.audio.handleEvents(events);

    for (const ev of events) {
      switch (ev.type) {
        case "deal-completed":
          this.addCameraShake(0.014, 0.16);
          this.context.input.rumble?.({
            durationMs: ev.curfewBonus > 0 ? 220 : 170,
            weakMagnitude: 0.55,
            strongMagnitude: 0.45,
          });
          break;
        case "sample-accepted":
          this.addCameraShake(0.01, 0.12);
          this.context.input.rumble?.({
            durationMs: 120,
            weakMagnitude: 0.45,
            strongMagnitude: 0.25,
          });
          break;
        case "strain-mixed":
          this.addCameraShake(ev.isNew ? 0.02 : 0.012, ev.isNew ? 0.22 : 0.14);
          this.context.input.rumble?.({
            durationMs: ev.isNew ? 220 : 120,
            weakMagnitude: ev.isNew ? 0.65 : 0.4,
            strongMagnitude: ev.isNew ? 0.55 : 0.25,
          });
          break;
        case "plant-harvest":
          this.addCameraShake(0.008, 0.1);
          this.context.input.rumble?.({
            durationMs: 110,
            weakMagnitude: 0.42,
            strongMagnitude: 0.24,
          });
          break;
        case "packaged":
          this.context.input.rumble?.({
            durationMs: 80,
            weakMagnitude: 0.3,
            strongMagnitude: 0.15,
          });
          break;
        case "rank-up":
          this.addCameraShake(0.018, 0.24);
          this.context.input.rumble?.({
            durationMs: 260,
            weakMagnitude: 0.6,
            strongMagnitude: 0.7,
          });
          break;
        case "police-alert":
          this.addCameraShake(ev.level >= 2 ? 0.024 : 0.012, ev.level >= 2 ? 0.22 : 0.14);
          this.context.input.rumble?.({
            durationMs: ev.level >= 2 ? 220 : 130,
            weakMagnitude: ev.level >= 2 ? 0.75 : 0.45,
            strongMagnitude: ev.level >= 2 ? 0.85 : 0.35,
          });
          break;
        case "busted":
          this.addCameraShake(0.04, 0.32);
          this.context.input.rumble?.({
            durationMs: 320,
            weakMagnitude: 0.8,
            strongMagnitude: 1.0,
          });
          break;
        case "jump":
          if (ev.onSkateboard) {
            this.addCameraShake(0.01, 0.09);
            this.context.input.rumble?.({
              durationMs: 75,
              weakMagnitude: 0.35,
              strongMagnitude: 0.22,
            });
          }
          break;
        case "skateboard-toggle":
          this.context.input.rumble?.({
            durationMs: 65,
            weakMagnitude: 0.28,
            strongMagnitude: 0.2,
          });
          break;
        case "phone-ping":
        case "dead-drop-ready":
          this.context.input.rumble?.({
            durationMs: 60,
            weakMagnitude: 0.32,
            strongMagnitude: 0.1,
          });
          break;
        default:
          break;
      }
    }
  }

  private syncCamera(snapshot: ScheduleOneSnapshot, dtSeconds: number): void {
    const dt = Number.isFinite(dtSeconds) ? Math.max(0, Math.min(0.1, dtSeconds)) : 0;

    if (snapshot.mode === "title") {
      if (!snapshot.frozen && !snapshot.debugPanelPaused) {
        this.titleOrbitPhase = (this.titleOrbitPhase + dt * 0.16) % (Math.PI * 200);
      }
      const swayX = Math.sin(this.titleOrbitPhase) * 2.0;
      const swayZ = Math.cos(this.titleOrbitPhase) * 1.2;
      this.camera.position.set(-13.5 + swayX, 4.1, -21.8 + swayZ);
      this.camera.setTarget(TITLE_LOOK_TARGET);
      this.camera.fov = BASE_CAMERA_FOV;
      return;
    }

    const targetEyeHeight = snapshot.ridingSkateboard
      ? EYE_HEIGHT_SKATEBOARD
      : snapshot.isCrouching
        ? EYE_HEIGHT_CROUCH
        : EYE_HEIGHT_STAND;
    const targetFov = snapshot.ridingSkateboard ? SKATE_CAMERA_FOV : BASE_CAMERA_FOV;

    if (dt <= 0) {
      this.currentEyeHeight = targetEyeHeight;
      this.currentFov = targetFov;
    } else {
      const alpha = Math.min(1, dt * 11);
      this.currentEyeHeight += (targetEyeHeight - this.currentEyeHeight) * alpha;
      this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 8);
    }

    let bobX = 0;
    let bobY = 0;
    let rollZ = 0;
    if (
      snapshot.mode === "playing" &&
      snapshot.activeOverlay === "none" &&
      snapshot.isGrounded &&
      snapshot.playerSpeed > 0.1
    ) {
      const speedRatio = Math.min(1, snapshot.playerSpeed / 7.2);
      const ampY = snapshot.ridingSkateboard ? 0.018 : 0.032;
      const ampX = snapshot.ridingSkateboard ? 0.012 : 0.018;
      bobY = Math.sin(snapshot.viewBobPhase * 2) * ampY * speedRatio;
      bobX = Math.cos(snapshot.viewBobPhase) * ampX * speedRatio;
      if (snapshot.ridingSkateboard) {
        rollZ = Math.sin(snapshot.viewBobPhase * 0.65) * 0.018 * speedRatio;
      }
    }

    let shakePitch = 0;
    let shakeYaw = 0;
    let shakeRoll = 0;
    if (this.shakeTime > 0 && !snapshot.frozen && snapshot.mode === "playing") {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const decay =
        this.shakeIntensity * (this.shakeTime > 0 ? Math.min(1, this.shakeTime * 6) : 0);
      const t = this.shakeTime * 48;
      shakePitch = Math.sin(t * 1.3) * decay;
      shakeYaw = Math.cos(t * 1.7) * decay * 0.7;
      shakeRoll = Math.sin(t * 2.1) * decay * 0.8;
      if (this.shakeTime === 0) {
        this.shakeIntensity = 0;
      }
    }

    const rightX = Math.cos(snapshot.playerYaw);
    const rightZ = -Math.sin(snapshot.playerYaw);

    this.camera.position.set(
      snapshot.playerX + rightX * bobX,
      snapshot.playerY + this.currentEyeHeight + bobY,
      snapshot.playerZ + rightZ * bobX,
    );
    this.camera.rotation.set(
      -snapshot.playerPitch + shakePitch,
      snapshot.playerYaw + shakeYaw,
      rollZ + shakeRoll,
    );
    this.camera.fov = this.currentFov;
  }

  private syncHudOnly(snapshot?: ScheduleOneSnapshot): void {
    const snap = snapshot ?? this.sim.getRenderView();
    this.hud.sync(snap, this.getActiveInputMode(), this.isPointerLocked());
  }

  private flushPendingAndSync(dtSeconds = 0): void {
    if (this.disposed) {
      return;
    }
    if (this.sim.returnToLauncherRequested) {
      this.triggerReturnToLauncher();
      return;
    }

    const snap = this.sim.getRenderView();
    if (snap.mode !== "playing" || snap.activeOverlay !== "none") {
      this.releasePointerLock();
    }

    if (snap.worldRevision !== this.lastWorldRevision) {
      this.lastWorldRevision = snap.worldRevision;
      this.titleOrbitPhase = 0;
      this.shakeTime = 0;
      this.shakeIntensity = 0;
      this.worldBuilder.resetForWorldRevision();
      this.entities3d.resetTransientEffects();
    }

    const musicActive =
      !this.startup.isLoading() &&
      snap.mode === "playing" &&
      !this.sim.frozen &&
      !this.sim.debugPanelPaused;
    this.audio.setMusicState(musicActive, snap.dayPhase, snap.policeWantedLevel);

    if (!this.startup.isLoading()) {
      const events = this.sim.consumeEvents();
      if (events.length > 0) {
        this.dispatchAudioRumbleAndShake(events);
        this.entities3d.triggerEvents(events);
      }
    }

    const renderDt = snap.mode === "paused" || this.sim.frozen ? 0 : dtSeconds;
    this.syncCamera(snap, renderDt);
    this.worldBuilder.sync(snap, renderDt);
    this.entities3d.sync(snap, renderDt);
    this.syncHudOnly(snap);
  }

  public update(dtSeconds: number): void {
    if (this.disposed) {
      return;
    }
    if (
      this.startup.tickLoading(this.context.input, {
        debugPaused: this.debugPanelOpen || this.sim.debugPanelPaused,
        debugInputModeOverride: this.getLoadingInputModeOverride(),
        onCancel: () => {
          this.triggerReturnToLauncher();
        },
      })
    ) {
      return;
    }
    if (this.startup.consumePostLoadGuard()) {
      this.flushPendingAndSync(0);
      return;
    }
    const inputSnap = this.context.input.getSnapshot();
    if (
      inputSnap.justPressed.confirm ||
      inputSnap.justPressed.triggerRight ||
      inputSnap.justPressed.actionPrimary ||
      inputSnap.justPressed.actionSecondary
    ) {
      this.audio.unlock();
    }
    if (!this.sim.debugPanelPaused) {
      const effectiveDt = this.sim.frozen ? 0 : dtSeconds;
      this.sim.update(effectiveDt, inputSnap);
    }
    this.flushPendingAndSync(dtSeconds);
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
      pitch: Number((-this.camera.rotation.x).toFixed(3)),
      fov: Number(this.camera.fov.toFixed(3)),
    };
  }

  private setDebugPanelPaused(paused: boolean): void {
    this.debugPanelOpen = paused;
    this.sim.debugPanelPaused = paused;
    if (paused) {
      this.releasePointerLock();
    }
    this.syncHudOnly();
  }

  private ensurePlayingMode(): void {
    const mode = this.sim.getMode();
    if (mode === "title" || mode === "day-summary") {
      this.sim.startGame(false);
    } else if (mode === "paused") {
      this.sim.setPaused(false);
    }
  }

  private teleportToTarget(
    targetOrX: unknown,
    z?: unknown,
    yaw?: unknown,
    pitch?: unknown,
  ): boolean {
    if (typeof targetOrX === "string") {
      const preset = TELEPORT_PRESETS[targetOrX];
      if (!preset) {
        return false;
      }
      this.ensurePlayingMode();
      this.sim.closeOverlay();
      this.sim.setPlayerPose(preset.x, preset.y, preset.z, preset.yaw, preset.pitch);
      this.flushPendingAndSync(0);
      return true;
    }
    if (typeof targetOrX === "number" && Number.isFinite(targetOrX)) {
      const pose = this.sim.getPlayerPose();
      const targetZ = typeof z === "number" && Number.isFinite(z) ? z : pose.z;
      const targetYaw = typeof yaw === "number" && Number.isFinite(yaw) ? yaw : pose.yaw;
      const targetPitch = typeof pitch === "number" && Number.isFinite(pitch) ? pitch : pose.pitch;
      this.ensurePlayingMode();
      this.sim.closeOverlay();
      this.sim.setPlayerPose(targetOrX, 0, targetZ, targetYaw, targetPitch);
      this.flushPendingAndSync(0);
      return true;
    }
    return false;
  }

  private createDebugHandle(): GameDebugHandle {
    return {
      gameId: GAME_ID,
      title: GAME_TITLE,
      onPanelOpenChange: (open: boolean) => {
        this.setDebugPanelPaused(open);
      },
      controls: [
        {
          kind: "toggle",
          id: "freezeSim",
          label: "Freeze Simulation",
          get: () => this.sim.frozen,
          set: (value) => {
            this.sim.frozen = value;
            this.flushPendingAndSync(0);
          },
        },
        {
          kind: "action",
          id: "stepFrame",
          label: "Step Frame",
          run: () => {
            const prevFrozen = this.sim.frozen;
            const prevDebugPaused = this.sim.debugPanelPaused;
            this.sim.frozen = false;
            this.sim.debugPanelPaused = false;
            this.update(FIXED_STEP_SECONDS);
            this.sim.frozen = prevFrozen;
            this.sim.debugPanelPaused = prevDebugPaused;
          },
        },
        {
          kind: "action",
          id: "startGame",
          label: "Start Game",
          run: () => {
            this.sim.startGame(false);
            this.flushPendingAndSync(0);
          },
        },
        {
          kind: "action",
          id: "openPhone",
          label: "Open Smartphone",
          run: () => {
            this.ensurePlayingMode();
            this.sim.openOverlay("phone");
            this.flushPendingAndSync(0);
          },
        },
        {
          kind: "action",
          id: "advanceGrowth",
          label: "Mature Grow Pots",
          run: () => {
            this.ensurePlayingMode();
            this.sim.advanceGrowth(1.0);
            this.flushPendingAndSync(0);
          },
        },
        {
          kind: "action",
          id: "setMorning",
          label: "Time: Morning (9:00 AM)",
          run: () => {
            this.sim.setTimeMinutes(540);
            this.flushPendingAndSync(0);
          },
        },
        {
          kind: "action",
          id: "setAfternoon",
          label: "Time: Afternoon (2:30 PM)",
          run: () => {
            this.sim.setTimeMinutes(870);
            this.flushPendingAndSync(0);
          },
        },
        {
          kind: "action",
          id: "setDusk",
          label: "Time: Dusk (6:45 PM)",
          run: () => {
            this.sim.setTimeMinutes(1125);
            this.flushPendingAndSync(0);
          },
        },
        {
          kind: "action",
          id: "setNightCurfew",
          label: "Time: Curfew Night (10:15 PM)",
          run: () => {
            this.sim.setTimeMinutes(1335);
            this.flushPendingAndSync(0);
          },
        },
        {
          kind: "action",
          id: "grantCash",
          label: "Grant +$250 Cash & Bank",
          run: () => {
            this.sim.grantCash(250, 250);
            this.flushPendingAndSync(0);
          },
        },
        {
          kind: "action",
          id: "spawnDeal",
          label: "Spawn Deal Offer",
          run: () => {
            this.ensurePlayingMode();
            this.sim.spawnDemoDeal();
            this.flushPendingAndSync(0);
          },
        },
        {
          kind: "action",
          id: "triggerMutation",
          label: "Trigger NPC Flame Mutation",
          run: () => {
            this.ensurePlayingMode();
            this.sim.triggerNpcMutation("trent-sherman", ["spicy", "glowing"]);
            this.flushPendingAndSync(0);
          },
        },
        {
          kind: "action",
          id: "triggerPolice",
          label: "Trigger Police Pursuit",
          run: () => {
            this.ensurePlayingMode();
            this.sim.setTimeMinutes(1335);
            this.sim.triggerPoliceEncounter("pursuit");
            this.flushPendingAndSync(0);
          },
        },
        {
          kind: "action",
          id: "openMixing",
          label: "Open Mixing Station",
          run: () => {
            this.ensurePlayingMode();
            this.sim.openOverlay("mixing");
            this.flushPendingAndSync(0);
          },
        },
        {
          kind: "action",
          id: "openShop",
          label: "Open Gas-Mart Shop",
          run: () => {
            this.ensurePlayingMode();
            this.sim.openOverlay("shop");
            this.flushPendingAndSync(0);
          },
        },
        {
          kind: "action",
          id: "equipSkateboard",
          label: "Equip & Ride Skateboard",
          run: () => {
            this.ensurePlayingMode();
            this.sim.equipSkateboard(true);
            this.flushPendingAndSync(0);
          },
        },
        {
          kind: "action",
          id: "triggerDaySummary",
          label: "Trigger Day Summary",
          run: () => {
            this.ensurePlayingMode();
            this.sim.triggerDaySummary();
            this.flushPendingAndSync(0);
          },
        },
        {
          kind: "action",
          id: "togglePause",
          label: "Toggle Pause",
          run: () => {
            const mode = this.sim.getMode();
            if (mode === "playing") {
              this.sim.setPaused(true);
            } else if (mode === "paused") {
              this.sim.setPaused(false);
            }
            this.flushPendingAndSync(0);
          },
        },
        {
          kind: "action",
          id: "resetRun",
          label: "Reset Run",
          run: () => {
            this.sim.resetEmpire();
            this.flushPendingAndSync(0);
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
        freezeSim: (value: unknown) => {
          this.sim.frozen = typeof value === "boolean" ? value : !this.sim.frozen;
          this.flushPendingAndSync(0);
        },
        stepFrame: (dt?: unknown) => {
          const stepDt =
            typeof dt === "number" && Number.isFinite(dt) && dt > 0 ? dt : FIXED_STEP_SECONDS;
          const prevFrozen = this.sim.frozen;
          const prevDebugPaused = this.sim.debugPanelPaused;
          this.sim.frozen = false;
          this.sim.debugPanelPaused = false;
          this.update(stepDt);
          this.sim.frozen = prevFrozen;
          this.sim.debugPanelPaused = prevDebugPaused;
        },
        startGame: (newEmpire?: unknown) => {
          this.sim.startGame(newEmpire === true);
          this.flushPendingAndSync(0);
        },
        openPhone: (tab?: unknown) => {
          this.ensurePlayingMode();
          this.sim.openOverlay("phone");
          if (isPhoneTab(tab)) {
            this.sim.selectPhoneTab(tab);
          }
          this.flushPendingAndSync(0);
        },
        closePhone: () => {
          if (this.sim.getActiveOverlay() === "phone") {
            this.sim.closeOverlay();
            this.flushPendingAndSync(0);
          }
        },
        setPhoneTab: (tab: unknown) => {
          if (isPhoneTab(tab)) {
            this.sim.selectPhoneTab(tab);
            this.flushPendingAndSync(0);
          }
        },
        teleportTo: (targetOrX: unknown, z?: unknown, yaw?: unknown, pitch?: unknown) => {
          return this.teleportToTarget(targetOrX, z, yaw, pitch);
        },
        setPose: (x: unknown, y: unknown, z: unknown, yaw?: unknown, pitch?: unknown) => {
          const pose = this.sim.getPlayerPose();
          this.sim.setPlayerPose(
            typeof x === "number" && Number.isFinite(x) ? x : pose.x,
            typeof y === "number" && Number.isFinite(y) ? y : pose.y,
            typeof z === "number" && Number.isFinite(z) ? z : pose.z,
            typeof yaw === "number" && Number.isFinite(yaw) ? yaw : pose.yaw,
            typeof pitch === "number" && Number.isFinite(pitch) ? pitch : pose.pitch,
          );
          this.flushPendingAndSync(0);
        },
        setTime: (minutes: unknown) => {
          if (typeof minutes === "number" && Number.isFinite(minutes)) {
            this.sim.setTimeMinutes(minutes);
            this.flushPendingAndSync(0);
          }
        },
        grantCash: (cashDelta?: unknown, bankDelta?: unknown) => {
          const cash =
            typeof cashDelta === "number" && Number.isFinite(cashDelta) ? cashDelta : 250;
          const bank = typeof bankDelta === "number" && Number.isFinite(bankDelta) ? bankDelta : 0;
          this.sim.grantCash(cash, bank);
          this.flushPendingAndSync(0);
        },
        advanceGrowth: (amount?: unknown) => {
          const step = typeof amount === "number" && Number.isFinite(amount) ? amount : 1.0;
          this.sim.advanceGrowth(step);
          this.flushPendingAndSync(0);
        },
        spawnDeal: (customerId?: unknown) => {
          this.ensurePlayingMode();
          const deal = this.sim.spawnDemoDeal(
            typeof customerId === "string" ? customerId : "trent-sherman",
          );
          this.flushPendingAndSync(0);
          return deal;
        },
        triggerMutation: (customerId?: unknown, effects?: unknown) => {
          const id = typeof customerId === "string" ? customerId : "trent-sherman";
          const parsed = Array.isArray(effects) ? effects.filter(isEffectId) : [];
          const finalEffects: readonly EffectId[] =
            parsed.length > 0 ? parsed : ["spicy", "glowing"];
          this.sim.triggerNpcMutation(id, finalEffects);
          this.flushPendingAndSync(0);
        },
        triggerPolice: (state?: unknown) => {
          const target: PoliceAlertState = isPoliceAlertState(state) ? state : "pursuit";
          this.ensurePlayingMode();
          this.sim.triggerPoliceEncounter(target);
          this.flushPendingAndSync(0);
        },
        triggerDaySummary: () => {
          this.ensurePlayingMode();
          this.sim.triggerDaySummary();
          this.flushPendingAndSync(0);
        },
        openMixing: () => {
          this.ensurePlayingMode();
          this.sim.openOverlay("mixing");
          this.flushPendingAndSync(0);
        },
        openShop: () => {
          this.ensurePlayingMode();
          this.sim.openOverlay("shop");
          this.flushPendingAndSync(0);
        },
        openPackaging: () => {
          this.ensurePlayingMode();
          this.sim.openOverlay("packaging");
          this.flushPendingAndSync(0);
        },
        openAtm: () => {
          this.ensurePlayingMode();
          this.sim.openOverlay("atm");
          this.flushPendingAndSync(0);
        },
        equipSkateboard: (riding?: unknown) => {
          this.ensurePlayingMode();
          this.sim.equipSkateboard(riding !== false);
          this.flushPendingAndSync(0);
        },
        togglePause: () => {
          const mode = this.sim.getMode();
          if (mode === "playing") {
            this.sim.setPaused(true);
          } else if (mode === "paused") {
            this.sim.setPaused(false);
          }
          this.flushPendingAndSync(0);
        },
        setPaused: (paused: unknown, suppressNextToggle?: unknown) => {
          if (typeof paused === "boolean") {
            this.sim.setPaused(paused, suppressNextToggle === true);
            this.flushPendingAndSync(0);
          }
        },
        setInputMode: (mode: unknown) => {
          if (mode === "gamepad" || mode === "xbox") {
            this.debugInputModeOverride = "gamepad";
          } else if (mode === "keyboard" || mode === "keyboard-mouse") {
            this.debugInputModeOverride = "keyboard";
          } else {
            this.debugInputModeOverride = null;
          }
          this.syncHudOnly();
          this.syncLoadingHints();
        },
        setDebugPanelPaused: (paused: unknown) => {
          if (typeof paused === "boolean") {
            this.setDebugPanelPaused(paused);
          }
        },
        clearToast: () => {
          this.sim.clearToast();
          this.syncHudOnly();
        },
        resetVisualPhase: () => {
          this.titleOrbitPhase = 0;
          this.shakeTime = 0;
          this.shakeIntensity = 0;
          this.worldBuilder.resetAnimTime();
          this.entities3d.resetTransientEffects();
          this.flushPendingAndSync(0);
        },
        resetRun: () => {
          this.sim.resetEmpire();
          this.flushPendingAndSync(0);
        },
        returnToLauncher: () => {
          this.triggerReturnToLauncher();
        },
      },
      getState: () => {
        const simDebug = this.sim.getDebugState();
        const entityStats = this.entities3d.getStats();
        return {
          runtime: "babylon",
          ...simDebug,
          camera: this.getCamera(),
          loading: this.startup.isLoading(),
          loadingProgress: this.startup.getProgress(),
          coldLoadMs: this.startup.progressive ? this.startup.getColdLoadMs() : null,
          loadedModels: this.catalog.loadedModelCount,
          totalModels: this.catalog.totalCount,
          modelsReady: !this.startup.isLoading() && this.catalog.isReady(),
          activeLights: this.worldBuilder.getActiveLightCount(),
          pointerLocked: this.isPointerLocked(),
          inputMode: this.getActiveInputMode(),
          entities: entityStats,
        };
      },
    };
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.startup.dispose();
    this.sim.debugPanelPaused = false;
    this.debugPanelOpen = false;

    if (typeof this.canvas.removeEventListener === "function") {
      this.canvas.removeEventListener("mousedown", this.handleCanvasMouseDown);
      this.canvas.removeEventListener("click", this.handleCanvasClick);
      this.canvas.removeEventListener("wheel", this.handleCanvasWheel);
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
    this.worldBuilder.dispose();
    this.catalog.dispose();
    this.camera.dispose();
  }
}
