import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import {
  createBabylonStartupSession,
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
import { MecchaAudio } from "./audio.ts";
import {
  BODY_ZONE_ORDER,
  DEFAULT_CAMERA_FOV,
  FIXED_STEP_SECONDS,
  GAME_ID,
  GAME_TITLE,
  PATTERN_ORDER,
  POSE_ORDER,
} from "./constants.ts";
import { MecchaEntities3D } from "./entities3d.ts";
import { MecchaHud } from "./hud.ts";
import { MecchaModelCatalog } from "./modelCatalog.ts";
import { hexToHsv, normalizeHex } from "./paintMath.ts";
import { MecchaChameleonSimulation } from "./simulation.ts";
import { getStageDefinition, isStageId, sampleStageSurfaceAtPoint } from "./stages.ts";
import type {
  ActiveOverlay,
  ChameleonPoseId,
  GameMode,
  GameRole,
  HudActions,
  InputMode,
  PaintTargetZone,
  PatternStampId,
  SimEvent,
  Vec3Like,
} from "./types.ts";
import { MecchaWorldBuilder } from "./worldBuilder.ts";

const PAINT_DRAG_MIN_PX = 6;
const GAMEPAD_PAINT_INTERVAL_SEC = 0.065;
const PAINT_STUDIO_PANEL_WIDTH_RATIO = 0.29;
const MAX_PENDING_DRAG_PAINT_COORDS = 12; // up to 6 (x, y) pairs coalesced per rAF frame
const WARMUP_WIDE_FOV = 1.55;
const WARMUP_CAMERA_POSES: readonly WideFovWarmupPose[] = [
  { x: -9.5, y: 4.4, z: -9.5, yaw: Math.PI / 4, pitch: 0.166 },
  { x: 9.5, y: 4.4, z: 9.5, yaw: (-3 * Math.PI) / 4, pitch: 0.166 },
];

const MECCHA_LOADING_THEME: BabylonLoadingTheme = {
  background: "radial-gradient(ellipse at 50% 24%, #2b1815 0%, #0d121d 56%, #080b12 100%)",
  cardBackground: "rgba(13, 18, 29, 0.94)",
  cardBorder: "rgba(62, 255, 211, 0.48)",
  accentColor: "#3effd3",
  barGradient: "linear-gradient(90deg, #10b981, #3effd3, #facc15)",
  titleColor: "#ffffff",
  eyebrowColor: "#3effd3",
  subtitleColor: "#fde047",
  stageColor: "#f8fafc",
  detailColor: "#cbd5e1",
  keycapBg: "rgba(62, 255, 211, 0.14)",
  keycapBorder: "rgba(62, 255, 211, 0.48)",
  titleShadow: "0 4px 22px rgba(62, 255, 211, 0.35)",
  fontFamily: '"Segoe UI", "Trebuchet MS", system-ui, -apple-system, sans-serif',
};

function isGameRole(value: unknown): value is GameRole {
  return value === "hider" || value === "seeker";
}

function isActiveOverlay(value: unknown): value is ActiveOverlay {
  return value === "none" || value === "paint" || value === "pose";
}

function isChameleonPoseId(value: unknown): value is ChameleonPoseId {
  return typeof value === "string" && (POSE_ORDER as readonly string[]).includes(value);
}

function isPatternStampId(value: unknown): value is PatternStampId {
  return typeof value === "string" && (PATTERN_ORDER as readonly string[]).includes(value);
}

function isPaintTargetZone(value: unknown): value is PaintTargetZone {
  return (
    value === "all" ||
    (typeof value === "string" && (BODY_ZONE_ORDER as readonly string[]).includes(value))
  );
}

function isDebugPhase(value: unknown): value is "prep" | "hunt" | "reveal" {
  return value === "prep" || value === "hunt" || value === "reveal";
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

export interface MecchaSceneControllerOptions {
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

export class MecchaSceneController {
  public readonly camera: UniversalCamera;
  public readonly sim: MecchaChameleonSimulation;
  public readonly catalog: MecchaModelCatalog;
  public readonly worldBuilder: MecchaWorldBuilder;
  public readonly entities3d: MecchaEntities3D;
  public readonly audio: MecchaAudio;
  public readonly hud: MecchaHud;

  private readonly scene: Scene;
  private readonly canvas: HTMLCanvasElement;
  private readonly context: CustomGameContext;
  private readonly startup: BabylonStartupSession;

  private fittedWidth: number;
  private fittedHeight: number;
  private debugPanelOpen = false;
  private debugInputModeOverride: InputMode | null = null;
  private wasPointerLocked: boolean;
  private intentionalPointerUnlock = false;
  private pointerLockBlocked = false;
  private fireLockUntilRelease = false;
  private suppressNextPauseToggle = false;
  private postTransitionGuardFrames = 0;
  private lastMouseRightAsTriggerLeft: boolean | null = null;
  private prevMode: GameMode;
  private prevOverlay: ActiveOverlay;

  // Mouse direct-paint & RMB camera-orbit state
  private pendingMouseDx = 0;
  private pendingMouseDy = 0;
  private mousePainting = false;
  private mouseDragUndoRecorded = false;
  private mouseLeftDown = false;
  private suppressGamepadPaintFromMouse = false;
  private rmbOrbiting = false;
  private lastPaintX = Number.NaN;
  private lastPaintY = Number.NaN;
  private pendingPaintLastX = Number.NaN;
  private pendingPaintLastY = Number.NaN;
  private readonly pendingPaintCoords: number[] = [];
  private lastMouseCanvasX: number | null = null;
  private lastMouseCanvasY: number | null = null;
  private gamepadPaintCooldown = 0;
  private gamepadPaintUndoRecorded = false;
  private suppressMusicDuringStepFrame = false;

  private returnedToLauncher = false;
  private disposed = false;

  // Bound DOM listeners (all strictly detached in dispose())
  private readonly handleCanvasMouseDown: (event: MouseEvent) => void;
  private readonly handleCanvasClick: () => void;
  private readonly handleCanvasContextMenu: (event: MouseEvent) => void;
  private readonly handleDocumentMouseDown: (event: MouseEvent) => void;
  private readonly handleDocumentMouseMove: (event: MouseEvent) => void;
  private readonly handleDocumentMouseUp: (event: MouseEvent) => void;
  private readonly handleWindowBlur: () => void;
  private readonly handlePointerLockChange: () => void;
  private readonly handlePointerLockError: () => void;

  constructor(options: MecchaSceneControllerOptions) {
    this.scene = options.scene;
    this.canvas = options.canvas;
    this.context = options.context;
    this.fittedWidth = options.fittedWidth;
    this.fittedHeight = options.fittedHeight;

    // 1. UniversalCamera with default Babylon inputs detached so 100% flows through SharedInput
    this.camera = new UniversalCamera("meccha-camera", new Vector3(-7.2, 3.1, -7.6), options.scene);
    this.camera.inputs.clear();
    this.camera.minZ = 0.08;
    this.camera.maxZ = 140;
    this.camera.fov = DEFAULT_CAMERA_FOV;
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
        eyebrow: "メッチャカメレオン • PARTY MANSION",
        title: "MECCHA CHAMELEON",
        subtitle: "Sample the Room · Paint Your Skin · Fool the Seeker",
        initialStage: "INITIALIZING",
        initialDetail: "Preparing Party Mansion stage...",
        theme: MECCHA_LOADING_THEME,
        initialWidth: options.fittedWidth,
        initialHeight: options.fittedHeight,
        visibleInitially: true,
      },
    });

    // 2. Core simulation, audio, compiled 3D catalog, world & articulated entities
    this.sim = new MecchaChameleonSimulation({
      ...(options.storage !== undefined ? { storage: options.storage } : {}),
      ...(options.startInTitle !== undefined ? { startInTitle: options.startInTitle } : {}),
    });
    this.prevMode = this.sim.mode;
    this.prevOverlay = this.sim.activeOverlay;

    this.audio = new MecchaAudio(this.context.getAudioContext);

    this.catalog = new MecchaModelCatalog(options.scene, {
      ...(options.modelLoader ? { loader: options.modelLoader } : {}),
      autoLoad: !this.startup.progressive,
      onAllLoaded: () => {
        if (this.disposed || this.startup.isLoading()) {
          return;
        }
        const snap = this.sim.getSnapshot();
        this.worldBuilder.syncStage(snap.stageId, snap.worldRevision);
        const syncDt = snap.paused || snap.frozen || this.sim.debugPanelPaused ? 0 : 1e-4;
        this.entities3d.sync(snap, [], syncDt);
      },
    });
    this.startup.trackQueue({
      cancel: () => {
        this.catalog.cancelLoad();
      },
    });
    this.worldBuilder = new MecchaWorldBuilder(options.scene, this.catalog);
    this.entities3d = new MecchaEntities3D(options.scene, this.camera, this.catalog);

    // 3. Wire every HudActions callback cleanly to simulation & 3D eyedropper (suppressed while loading/disposed)
    const runHudAction = (action: () => void): void => {
      if (this.startup.isLoading() || this.disposed || this.returnedToLauncher) {
        return;
      }
      this.audio.unlock();
      action();
    };
    const hudActions: HudActions = {
      onSelectRole: (role) => {
        runHudAction(() => {
          this.sim.selectRole(role);
          this.flushPendingAndSync(0);
        });
      },
      onSelectStage: (stageId) => {
        runHudAction(() => {
          this.sim.selectStage(stageId, true);
          this.flushPendingAndSync(0);
        });
      },
      onStartRound: () => {
        runHudAction(() => {
          this.armPostTransitionGuard();
          this.sim.startRound();
          this.flushPendingAndSync(0);
        });
      },
      onResume: () => {
        runHudAction(() => {
          this.armPostTransitionGuard();
          this.sim.setPaused(false);
          this.flushPendingAndSync(0);
        });
      },
      onRestartRound: () => {
        runHudAction(() => {
          this.armPostTransitionGuard();
          this.sim.startRound(this.sim.role, this.sim.stageId);
          this.flushPendingAndSync(0);
        });
      },
      onSwapRoleAndStart: () => {
        runHudAction(() => {
          this.armPostTransitionGuard();
          this.sim.swapRoleAndStart();
          this.flushPendingAndSync(0);
        });
      },
      onNextStageAndStart: () => {
        runHudAction(() => {
          this.armPostTransitionGuard();
          this.sim.nextStageAndStart();
          this.flushPendingAndSync(0);
        });
      },
      onReturnToTitle: () => {
        runHudAction(() => {
          this.sim.resetRun(true);
          this.flushPendingAndSync(0);
        });
      },
      onReturnToLauncher: () => {
        runHudAction(() => {
          this.triggerReturnToLauncher();
        });
      },
      onTogglePaintOverlay: () => {
        runHudAction(() => {
          const next: ActiveOverlay = this.sim.activeOverlay === "paint" ? "none" : "paint";
          if (next === "none") {
            this.armPostTransitionGuard();
          }
          this.sim.setOverlay(next);
          this.flushPendingAndSync(0);
        });
      },
      onTogglePoseOverlay: () => {
        runHudAction(() => {
          const next: ActiveOverlay = this.sim.activeOverlay === "pose" ? "none" : "pose";
          if (next === "none") {
            this.armPostTransitionGuard();
          }
          this.sim.setOverlay(next);
          this.flushPendingAndSync(0);
        });
      },
      onSelectPose: (pose) => {
        runHudAction(() => {
          this.sim.setPlayerPose(pose);
          this.flushPendingAndSync(0);
        });
      },
      onToggleWallStick: () => {
        runHudAction(() => {
          this.sim.toggleWallStick();
          this.flushPendingAndSync(0);
        });
      },
      onLockHideEarly: () => {
        runHudAction(() => {
          this.armPostTransitionGuard();
          this.sim.lockHideEarly();
          this.flushPendingAndSync(0);
        });
      },
      onTriggerTaunt: () => {
        runHudAction(() => {
          this.sim.triggerWhistleTaunt();
          this.flushPendingAndSync(0);
        });
      },
      onSelectSwatch: (index) => {
        runHudAction(() => {
          this.sim.selectSwatch(index);
          this.flushPendingAndSync(0);
        });
      },
      onSetHsv: (h, s, v) => {
        runHudAction(() => {
          this.sim.setPaintColorHsv(h, s, v);
          this.flushPendingAndSync(0);
        });
      },
      onSetRoughness: (roughness) => {
        runHudAction(() => {
          this.sim.setPaintRoughness(roughness);
          this.flushPendingAndSync(0);
        });
      },
      onSelectPattern: (pattern) => {
        runHudAction(() => {
          this.sim.setPaintPattern(pattern);
          this.flushPendingAndSync(0);
        });
      },
      onSelectBrushSize: (size) => {
        runHudAction(() => {
          this.sim.setBrushSize(size);
          this.flushPendingAndSync(0);
        });
      },
      onSelectTargetZone: (zone) => {
        runHudAction(() => {
          this.sim.setTargetZone(zone);
          this.flushPendingAndSync(0);
        });
      },
      onFillBodyOrZone: () => {
        runHudAction(() => {
          this.sim.applyFillOrPattern();
          this.flushPendingAndSync(0);
        });
      },
      onTriggerEyedropper: () => {
        runHudAction(() => {
          this.performWorldEyedropperSample();
          this.flushPendingAndSync(0);
        });
      },
      onUndoPaint: () => {
        runHudAction(() => {
          this.sim.undoPaint();
          this.flushPendingAndSync(0);
        });
      },
      onResetPaintWhite: () => {
        runHudAction(() => {
          this.sim.resetPaintWhite();
          this.flushPendingAndSync(0);
        });
      },
    };

    this.hud = new MecchaHud(options.container, hudActions);
    this.hud.resize(options.fittedWidth, options.fittedHeight);

    this.syncMouseRightMapping();
    this.wasPointerLocked = this.isPointerLocked();

    // 4. DOM event handlers for pointer lock, direct 3D mouse painting & RMB camera orbit
    this.handleDocumentMouseDown = (event: MouseEvent): void => {
      if (this.disposed || this.startup.isLoading()) {
        return;
      }
      if (event.button === 0) {
        this.mouseLeftDown = true;
        this.suppressGamepadPaintFromMouse = true;
      }
    };

    this.handleCanvasMouseDown = (event: MouseEvent): void => {
      if (this.disposed || this.debugPanelOpen || this.startup.isLoading()) {
        return;
      }
      this.audio.unlock();

      if (this.isPaintStudioActive()) {
        if (event.button === 0) {
          const pt = this.clientToCanvasCoords(event.clientX, event.clientY);
          this.lastMouseCanvasX = pt.x;
          this.lastMouseCanvasY = pt.y;
          const { width, height } = this.getCanvasCssSize();
          if (this.isPointInPaintViewport(pt.x, pt.y, width, height)) {
            this.flushPendingDragPaint();
            this.mousePainting = true;
            this.mouseDragUndoRecorded = false;
            this.lastPaintX = Number.NaN;
            this.lastPaintY = Number.NaN;
            this.pendingPaintLastX = Number.NaN;
            this.pendingPaintLastY = Number.NaN;
            this.sim.setPaintCursor(pt.x / width, pt.y / height);
            if (this.paintAtCanvasCoords(pt.x, pt.y, true, true)) {
              this.pendingPaintLastX = pt.x;
              this.pendingPaintLastY = pt.y;
            }
          }
        } else if (event.button === 2) {
          this.rmbOrbiting = true;
        }
        return;
      }

      // Allow RMB drag to smoothly orbit the 3rd-person Hider camera even without pointer lock
      if (
        event.button === 2 &&
        this.sim.role === "hider" &&
        this.isActiveGameplayMode() &&
        this.sim.activeOverlay === "none"
      ) {
        this.rmbOrbiting = true;
        return;
      }

      if (event.button === 0 && this.canAcquirePointerLock()) {
        if (
          !this.pointerLockBlocked &&
          !this.isPointerLocked() &&
          typeof this.canvas.requestPointerLock === "function"
        ) {
          this.fireLockUntilRelease = true;
        }
      }
    };

    this.handleCanvasClick = (): void => {
      if (this.disposed || this.startup.isLoading() || !this.canAcquirePointerLock()) {
        return;
      }
      this.audio.unlock();
      this.requestCanvasPointerLock();
    };

    this.handleCanvasContextMenu = (event: MouseEvent): void => {
      if (this.sim.mode === "prep" || this.sim.mode === "hunt") {
        if (typeof event.preventDefault === "function") {
          event.preventDefault();
        }
      }
    };

    this.handleDocumentMouseMove = (event: MouseEvent): void => {
      if (
        this.disposed ||
        this.startup.isLoading() ||
        this.debugPanelOpen ||
        this.sim.frozen ||
        this.sim.debugPanelPaused
      ) {
        return;
      }

      if (this.isPointerLocked() && this.canAcquirePointerLock()) {
        const dx = event.movementX;
        const dy = event.movementY;
        if (Number.isFinite(dx) && Number.isFinite(dy)) {
          this.pendingMouseDx += dx;
          this.pendingMouseDy += dy;
        }
        return;
      }

      if (this.isPaintStudioActive()) {
        const pt = this.clientToCanvasCoords(event.clientX, event.clientY);
        this.lastMouseCanvasX = pt.x;
        this.lastMouseCanvasY = pt.y;
        const { width, height } = this.getCanvasCssSize();

        if (this.rmbOrbiting) {
          const dx = event.movementX;
          const dy = event.movementY;
          if (Number.isFinite(dx) && Number.isFinite(dy)) {
            this.pendingMouseDx += dx;
            this.pendingMouseDy += dy;
          }
        } else {
          // Keep visual brush reticle synced to mouse cursor while hovering the 3D viewport
          const inViewport = this.isPointInPaintViewport(pt.x, pt.y, width, height);
          if (inViewport) {
            this.sim.setPaintCursor(pt.x / width, pt.y / height);
          }
          if (this.mousePainting && inViewport) {
            this.queueDragPaintPoint(pt.x, pt.y);
          }
        }
        return;
      }

      if (
        this.rmbOrbiting &&
        this.sim.role === "hider" &&
        this.isActiveGameplayMode() &&
        this.sim.activeOverlay === "none"
      ) {
        const dx = event.movementX;
        const dy = event.movementY;
        if (Number.isFinite(dx) && Number.isFinite(dy)) {
          this.pendingMouseDx += dx;
          this.pendingMouseDy += dy;
        }
      }
    };

    this.handleDocumentMouseUp = (event: MouseEvent): void => {
      if (event.button === 0) {
        this.flushPendingDragPaint();
        this.mouseLeftDown = false;
        this.mousePainting = false;
        this.mouseDragUndoRecorded = false;
        this.lastPaintX = Number.NaN;
        this.lastPaintY = Number.NaN;
        this.pendingPaintLastX = Number.NaN;
        this.pendingPaintLastY = Number.NaN;
      } else if (event.button === 2) {
        this.rmbOrbiting = false;
      }
    };

    this.handleWindowBlur = (): void => {
      this.mouseLeftDown = false;
      this.suppressGamepadPaintFromMouse = false;
      this.mousePainting = false;
      this.mouseDragUndoRecorded = false;
      this.rmbOrbiting = false;
      this.lastPaintX = Number.NaN;
      this.lastPaintY = Number.NaN;
      this.pendingPaintLastX = Number.NaN;
      this.pendingPaintLastY = Number.NaN;
      this.pendingPaintCoords.length = 0;
    };

    this.handlePointerLockError = (): void => {
      this.pointerLockBlocked = true;
      this.fireLockUntilRelease = false;
    };

    this.handlePointerLockChange = (): void => {
      const locked = this.isPointerLocked();
      if (this.wasPointerLocked && !locked) {
        const shouldIgnore =
          this.startup.isLoading() ||
          this.intentionalPointerUnlock ||
          this.debugPanelOpen ||
          this.sim.frozen ||
          this.sim.debugPanelPaused ||
          !this.isActiveGameplayMode() ||
          this.sim.activeOverlay !== "none";
        this.intentionalPointerUnlock = false;
        if (!shouldIgnore) {
          this.suppressNextPauseToggle = true;
          this.sim.setPaused(true);
          this.flushPendingAndSync(0);
        }
      } else if (locked) {
        this.intentionalPointerUnlock = false;
        this.pointerLockBlocked = false;
      }
      this.wasPointerLocked = locked;
    };

    if (typeof this.canvas.addEventListener === "function") {
      this.canvas.addEventListener("mousedown", this.handleCanvasMouseDown);
      this.canvas.addEventListener("click", this.handleCanvasClick);
      this.canvas.addEventListener("contextmenu", this.handleCanvasContextMenu);
    }
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("pointerlockchange", this.handlePointerLockChange);
      document.addEventListener("pointerlockerror", this.handlePointerLockError);
      document.addEventListener("mousedown", this.handleDocumentMouseDown);
      document.addEventListener("mousemove", this.handleDocumentMouseMove);
      document.addEventListener("mouseup", this.handleDocumentMouseUp);
    }
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("blur", this.handleWindowBlur);
    }

    // 5. Register comprehensive GameDebugHandle synchronously
    this.context.debug?.register(this.createDebugHandle());

    // 6. Progressive async startup on real WebGL2 canvases, or immediate synchronous sync on NullEngine
    if (this.startup.progressive) {
      void this.runProgressiveStartup();
    } else {
      this.flushPendingAndSync(0);
    }
  }

  private async yieldStartupFrame(): Promise<boolean> {
    if (this.startup.isCancelled()) {
      return false;
    }
    await this.startup.yielder.yieldFrame();
    return !this.startup.isCancelled();
  }

  private async runProgressiveStartup(): Promise<void> {
    try {
      // Stage 0 (0% -> 8%): yield 1 frame so Frame 0 paints the opaque overlay cleanly
      this.startup.setProgress(0.04, "INITIALIZING", "Preparing Party Mansion stage...");
      if (!(await this.yieldStartupFrame())) {
        return;
      }

      // Stage 1 (8% -> 56%): await all 10 GLBs BEFORE syncStage() so compiled props attach directly
      const totalModels = this.catalog.getTotalModelCount();
      this.startup.setProgress(
        0.08,
        "LOADING 3D MODELS",
        `Loading compiled 3D props (0/${String(totalModels)})...`,
      );
      const modelsOk = await this.catalog.loadAll({
        concurrency: 6,
        onModelLoaded: (loaded, total) => {
          if (this.startup.isCancelled()) {
            return;
          }
          const ratio = total > 0 ? loaded / total : 1;
          this.startup.setProgress(
            0.08 + ratio * 0.48,
            "LOADING 3D MODELS",
            `Loading compiled 3D props (${String(loaded)}/${String(total)})...`,
          );
        },
      });
      if (!modelsOk || this.startup.isCancelled()) {
        return;
      }

      // Stage 2 (56% -> 84%): build room geometry + room DynamicTextures, then chameleon rigs + paint surfaces
      this.startup.setProgress(
        0.56,
        "BUILDING STAGE",
        "Constructing Party Mansion & room textures...",
      );
      if (!(await this.yieldStartupFrame())) {
        return;
      }
      const stageSnap = this.sim.getSnapshot();
      this.worldBuilder.syncStage(stageSnap.stageId, stageSnap.worldRevision);

      this.startup.setProgress(
        0.72,
        "PAINTING CHAMELEONS",
        "Preparing chameleon rigs & paint surfaces...",
      );
      if (!(await this.yieldStartupFrame())) {
        return;
      }
      // Keep confettiMesh.isEnabled() === false by syncing with empty events and dt = 0
      const entitySnap = this.sim.getSnapshot();
      this.entities3d.sync(entitySnap, [], 0);

      // Stage 3 (84% -> 100%): restore camera/shadows & run 2-pass wide-FOV shader warmup behind overlay
      this.startup.setProgress(0.84, "WARMING SHADERS", "Compiling stage shaders...");
      if (!(await this.yieldStartupFrame())) {
        return;
      }

      this.startup.restoreRenderMute();
      this.startup.setProgress(0.92, "WARMING SHADERS", "Finalizing lighting & reflections...");

      runWideFovShaderWarmup(this.scene, this.camera, {
        warmupFov: WARMUP_WIDE_FOV,
        poses: WARMUP_CAMERA_POSES,
        isCancelled: () => this.startup.isCancelled(),
        onAfterRestore: () => {
          this.entities3d.resetVisualPhase();
          this.flushPendingAndSync(0);
        },
        renderRestoredFrame: true,
      });

      if (this.startup.isCancelled()) {
        return;
      }

      this.startup.finish();
    } catch {
      this.startup.restoreRenderMute();
      if (!this.startup.isCancelled()) {
        this.entities3d.resetVisualPhase();
        this.flushPendingAndSync(0);
        this.startup.finish();
      }
    }
  }

  private isActiveGameplayMode(): boolean {
    return this.sim.mode === "prep" || this.sim.mode === "hunt";
  }

  private isPaintStudioActive(): boolean {
    return (
      this.sim.mode === "prep" && this.sim.role === "hider" && this.sim.activeOverlay === "paint"
    );
  }

  private isPointerLocked(): boolean {
    return typeof document !== "undefined" && document.pointerLockElement === this.canvas;
  }

  private canAcquirePointerLock(): boolean {
    return (
      !this.startup.isLoading() &&
      this.isActiveGameplayMode() &&
      this.sim.activeOverlay === "none" &&
      !this.debugPanelOpen &&
      !this.sim.frozen &&
      !this.sim.debugPanelPaused
    );
  }

  private getActiveInputMode(): InputMode {
    if (this.debugInputModeOverride !== null) {
      return this.debugInputModeOverride;
    }
    const activeBinding = this.context.input.getLastActiveBinding?.();
    if (activeBinding) {
      return activeBinding.kind === "gamepad" ? "xbox" : "keyboard-mouse";
    }
    return this.context.input.getSnapshot().gamepadConnected ? "xbox" : "keyboard-mouse";
  }

  private syncMouseRightMapping(): void {
    // Only bind RMB -> triggerLeft in Seeker mode (Inspect Zoom). In Hider mode, RMB drags
    // orbit the 3rd-person camera cleanly without accidentally triggering Lock Hide Early.
    const wantRightAsTriggerLeft = this.sim.role === "seeker" && this.sim.activeOverlay === "none";
    if (this.lastMouseRightAsTriggerLeft === wantRightAsTriggerLeft) {
      return;
    }
    this.lastMouseRightAsTriggerLeft = wantRightAsTriggerLeft;
    this.context.input.setMouseRightAsTriggerLeft?.(wantRightAsTriggerLeft);
  }

  private armPostTransitionGuard(): void {
    this.postTransitionGuardFrames = 1;
    const raw = this.context.input.getSnapshot();
    if (raw.held.triggerRight || raw.held.actionPrimary) {
      this.fireLockUntilRelease = true;
    }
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
        this.fireLockUntilRelease = true;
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
              this.fireLockUntilRelease = false;
            },
          );
        }
      } catch {
        this.pointerLockBlocked = true;
        this.fireLockUntilRelease = false;
      }
    }
  }

  private getCanvasCssSize(): { readonly width: number; readonly height: number } {
    const w = this.canvas.clientWidth > 0 ? this.canvas.clientWidth : Math.max(1, this.fittedWidth);
    const h =
      this.canvas.clientHeight > 0 ? this.canvas.clientHeight : Math.max(1, this.fittedHeight);
    return { width: w, height: h };
  }

  private clientToCanvasCoords(
    clientX: number,
    clientY: number,
  ): { readonly x: number; readonly y: number } {
    if (typeof this.canvas.getBoundingClientRect === "function") {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: clientX - rect.left,
        y: clientY - rect.top,
      };
    }
    return { x: clientX, y: clientY };
  }

  private isPointInPaintViewport(x: number, y: number, width: number, height: number): boolean {
    return (
      width > 0 &&
      height > 0 &&
      x >= width * PAINT_STUDIO_PANEL_WIDTH_RATIO &&
      x <= width &&
      y >= 0 &&
      y <= height
    );
  }

  private queueDragPaintPoint(canvasX: number, canvasY: number): void {
    const refX = Number.isFinite(this.pendingPaintLastX) ? this.pendingPaintLastX : this.lastPaintX;
    const refY = Number.isFinite(this.pendingPaintLastY) ? this.pendingPaintLastY : this.lastPaintY;
    if (Number.isFinite(refX) && Number.isFinite(refY)) {
      if (Math.hypot(canvasX - refX, canvasY - refY) < PAINT_DRAG_MIN_PX) {
        return;
      }
    }
    if (this.pendingPaintCoords.length < MAX_PENDING_DRAG_PAINT_COORDS) {
      this.pendingPaintCoords.push(canvasX, canvasY);
    } else {
      this.pendingPaintCoords[this.pendingPaintCoords.length - 2] = canvasX;
      this.pendingPaintCoords[this.pendingPaintCoords.length - 1] = canvasY;
    }
    this.pendingPaintLastX = canvasX;
    this.pendingPaintLastY = canvasY;
  }

  private flushPendingDragPaint(): void {
    if (this.pendingPaintCoords.length === 0) {
      return;
    }
    for (let i = 0; i < this.pendingPaintCoords.length; i += 2) {
      const x = this.pendingPaintCoords[i];
      const y = this.pendingPaintCoords[i + 1];
      if (x !== undefined && y !== undefined) {
        this.paintAtCanvasCoords(x, y, false, false);
      }
    }
    this.pendingPaintCoords.length = 0;
  }

  private paintAtCanvasCoords(
    canvasX: number,
    canvasY: number,
    force: boolean,
    flushNow = false,
  ): boolean {
    if (!this.isPaintStudioActive()) {
      return false;
    }
    const { width, height } = this.getCanvasCssSize();
    if (!this.isPointInPaintViewport(canvasX, canvasY, width, height)) {
      return false;
    }
    if (!force && Number.isFinite(this.lastPaintX) && Number.isFinite(this.lastPaintY)) {
      const dist = Math.hypot(canvasX - this.lastPaintX, canvasY - this.lastPaintY);
      if (dist < PAINT_DRAG_MIN_PX) {
        return false;
      }
    }
    const pick = this.entities3d.pickChameleonPaintTarget(canvasX, canvasY);
    if (!pick) {
      return false;
    }
    this.lastPaintX = canvasX;
    this.lastPaintY = canvasY;
    const recordUndo = !this.mouseDragUndoRecorded;
    this.sim.applyBrushStroke(pick.zone, pick.u, pick.v, recordUndo);
    this.mouseDragUndoRecorded = true;
    if (flushNow) {
      this.flushPendingAndSync(0);
    }
    return true;
  }

  /**
   * Samples the 3D world surface at `(screenX, screenY)` (or screen center / reticle),
   * falling back to `sampleStageSurfaceAtPoint` in headless/no-hit cases.
   */
  private performWorldEyedropperSample(screenX?: number, screenY?: number): boolean {
    const { width, height } = this.getCanvasCssSize();
    const snap = this.sim.getSnapshot();
    let pickX: number;
    let pickY: number;
    if (
      typeof screenX === "number" &&
      Number.isFinite(screenX) &&
      typeof screenY === "number" &&
      Number.isFinite(screenY)
    ) {
      pickX = screenX;
      pickY = screenY;
    } else if (this.isPaintStudioActive()) {
      if (
        this.getActiveInputMode() === "keyboard-mouse" &&
        this.lastMouseCanvasX !== null &&
        this.lastMouseCanvasY !== null &&
        this.lastMouseCanvasX >= width * 0.3
      ) {
        pickX = this.lastMouseCanvasX;
        pickY = this.lastMouseCanvasY;
      } else if (this.getActiveInputMode() === "keyboard-mouse") {
        // Mouse clicked a button inside the left Paint Studio panel: sample visible 3D viewport
        pickX = width * 0.62;
        pickY = height * 0.5;
      } else {
        pickX = snap.paintTool.cursorU * width;
        pickY = snap.paintTool.cursorV * height;
      }
    } else {
      pickX = width * 0.5;
      pickY = height * 0.5;
    }

    const picked = this.entities3d.pickWorldEyedropperTarget(pickX, pickY);
    if (picked) {
      this.sim.applyEyedropperSample(
        picked.colorHex,
        picked.roughness,
        picked.label,
        picked.secondaryHex,
      );
      return true;
    }

    // Analytical stage fallback (headless NullEngine or sky/void pick)
    const stage = getStageDefinition(snap.stageId);
    const player = snap.playerHider;
    const sampleX = player ? player.x : snap.seeker.x;
    const sampleY = (player ? player.y : snap.seeker.y) + 0.7;
    const sampleZ = player ? player.z : snap.seeker.z;
    const fallback = sampleStageSurfaceAtPoint(stage, sampleX, sampleY, sampleZ);
    this.sim.applyEyedropperSample(
      fallback.colorHex,
      fallback.roughness,
      fallback.label,
      fallback.secondaryHex,
    );
    return true;
  }

  private handleGamepadPaintActions(snap: InputSnapshot, dtSeconds: number): void {
    if (!this.isPaintStudioActive()) {
      this.gamepadPaintCooldown = 0;
      this.gamepadPaintUndoRecorded = false;
      if (!this.mouseLeftDown && !snap.held.triggerRight) {
        this.suppressGamepadPaintFromMouse = false;
      }
      return;
    }

    if (this.gamepadPaintCooldown > 0) {
      this.gamepadPaintCooldown = Math.max(0, this.gamepadPaintCooldown - dtSeconds);
    }

    const fromMouseClick = this.mouseLeftDown || this.suppressGamepadPaintFromMouse;
    if (!this.mouseLeftDown && !snap.held.triggerRight) {
      this.suppressGamepadPaintFromMouse = false;
    }
    if (!snap.held.triggerRight && !snap.justPressed.actionPrimary) {
      this.gamepadPaintUndoRecorded = false;
    }

    const paintTool = this.sim.getPaintTool();
    const allowPrimaryPaint = paintTool.focusSection !== "reset";
    const edgePaint =
      (!fromMouseClick && snap.justPressed.triggerRight) ||
      (allowPrimaryPaint && snap.justPressed.actionPrimary);
    const heldPaint = !fromMouseClick && snap.held.triggerRight && !this.mousePainting;
    if (!edgePaint && (!heldPaint || this.gamepadPaintCooldown > 0)) {
      return;
    }

    const { width, height } = this.getCanvasCssSize();
    const screenX = paintTool.cursorU * width;
    const screenY = paintTool.cursorV * height;

    const pick = this.entities3d.pickChameleonPaintTarget(screenX, screenY);
    if (pick) {
      const recordUndo = edgePaint || !this.gamepadPaintUndoRecorded;
      this.sim.applyBrushStroke(pick.zone, pick.u, pick.v, recordUndo);
      this.gamepadPaintUndoRecorded = true;
      this.gamepadPaintCooldown = GAMEPAD_PAINT_INTERVAL_SEC;
    }
  }

  private dispatchAudioAndRumble(events: readonly SimEvent[]): void {
    if (events.length === 0) {
      return;
    }
    this.audio.handleEvents(events);

    let rumbleDurationMs = 0;
    let rumbleWeak = 0;
    let rumbleStrong = 0;
    const queueRumble = (durationMs: number, weak: number, strong: number): void => {
      if (durationMs > rumbleDurationMs) rumbleDurationMs = durationMs;
      if (weak > rumbleWeak) rumbleWeak = weak;
      if (strong > rumbleStrong) rumbleStrong = strong;
    };

    for (const ev of events) {
      switch (ev.type) {
        case "shotgun-fired":
          queueRumble(180, 0.8, 0.72);
          break;
        case "shot-miss":
          queueRumble(160, 0.6, 0.45);
          break;
        case "chameleon-spotted":
          queueRumble(240, 0.72, 0.85);
          break;
        case "whistle-taunt":
          queueRumble(150, 0.5, 0.35);
          break;
        case "taunt-survived":
          queueRumble(200, 0.55, 0.48);
          break;
        case "close-call":
          queueRumble(140, 0.45, 0.32);
          break;
        case "round-reveal":
          queueRumble(280, 0.65, 0.75);
          break;
        case "eyedropper-sample":
          queueRumble(55, 0.28, 0.12);
          break;
        case "paint-fill":
          queueRumble(90, 0.38, 0.22);
          break;
        case "paint-stroke":
          queueRumble(30, 0.16, 0.06);
          break;
        case "pose-changed":
          queueRumble(65, 0.3, 0.15);
          break;
        case "wall-stick":
          queueRumble(85, 0.36, 0.24);
          break;
        case "sonar-ping":
          queueRumble(110, 0.42, 0.25);
          break;
        case "buried-warning":
          queueRumble(120, 0.45, 0.3);
          break;
        default:
          break;
      }
    }

    if (rumbleDurationMs > 0) {
      this.context.input.rumble?.({
        durationMs: rumbleDurationMs,
        weakMagnitude: rumbleWeak,
        strongMagnitude: rumbleStrong,
      });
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

  private flushPendingAndSync(dtSeconds = 0): void {
    if (this.disposed) {
      return;
    }

    if (this.sim.returnToLauncherRequested) {
      const exitEvents = this.sim.consumeEvents();
      if (exitEvents.length > 0) {
        this.dispatchAudioAndRumble(exitEvents);
      }
      this.triggerReturnToLauncher();
      return;
    }

    const snap = this.sim.getSnapshot();
    const overlayOrMenuOpen =
      (snap.mode !== "prep" && snap.mode !== "hunt") || snap.activeOverlay !== "none";
    if (overlayOrMenuOpen) {
      this.releasePointerLock();
    }
    if (snap.activeOverlay !== "paint") {
      this.mousePainting = false;
      this.mouseDragUndoRecorded = false;
      this.pendingPaintCoords.length = 0;
      this.pendingPaintLastX = Number.NaN;
      this.pendingPaintLastY = Number.NaN;
      if (snap.role !== "hider" || (snap.mode !== "prep" && snap.mode !== "hunt")) {
        this.rmbOrbiting = false;
      }
    }

    this.syncMouseRightMapping();

    const musicMode: GameMode =
      this.sim.frozen || this.sim.debugPanelPaused || this.suppressMusicDuringStepFrame
        ? "paused"
        : snap.mode;
    this.audio.updateMusic(musicMode, snap.phaseTimeRemaining, snap.heartbeatIntensity);

    const events = this.sim.consumeEvents();
    if (events.length > 0) {
      this.dispatchAudioAndRumble(events);
    }

    const renderDt = snap.paused || snap.frozen || this.sim.debugPanelPaused ? 0 : dtSeconds;
    this.worldBuilder.syncStage(snap.stageId, snap.worldRevision);
    this.entities3d.sync(snap, events, renderDt);
    this.hud.update(snap, this.getActiveInputMode());

    this.prevMode = snap.mode;
    this.prevOverlay = snap.activeOverlay;
  }

  public update(dtSeconds: number): void {
    if (this.disposed) {
      return;
    }

    if (
      this.startup.tickLoading(this.context.input, {
        debugPaused: this.debugPanelOpen || this.sim.debugPanelPaused,
        debugInputModeOverride: this.debugInputModeOverride,
        onCancel: () => {
          this.triggerReturnToLauncher();
        },
      })
    ) {
      this.pendingMouseDx = 0;
      this.pendingMouseDy = 0;
      this.pendingPaintCoords.length = 0;
      return;
    }

    const rawSnap = this.context.input.getSnapshot();

    if (
      rawSnap.justPressed.confirm ||
      rawSnap.justPressed.triggerRight ||
      rawSnap.justPressed.actionPrimary ||
      rawSnap.justPressed.actionSecondary ||
      rawSnap.justPressed.actionTertiary
    ) {
      this.audio.unlock();
    }

    let snap: InputSnapshot = rawSnap;

    if (this.startup.consumePostLoadGuard()) {
      snap = {
        ...snap,
        justPressed: {
          ...snap.justPressed,
          confirm: false,
          cancel: false,
          pause: false,
          actionPrimary: false,
          actionSecondary: false,
          actionTertiary: false,
          triggerRight: false,
          triggerLeft: false,
          bumperLeft: false,
          bumperRight: false,
        },
      };
    }

    // If an overlay/menu transitioned into active gameplay while fire/primary is held, latch until release
    const inActiveNow = this.isActiveGameplayMode() && this.sim.activeOverlay === "none";
    const wasInActive =
      (this.prevMode === "prep" || this.prevMode === "hunt") && this.prevOverlay === "none";
    if (!wasInActive && inActiveNow && (rawSnap.held.triggerRight || rawSnap.held.actionPrimary)) {
      this.fireLockUntilRelease = true;
    }

    if (this.suppressNextPauseToggle) {
      this.suppressNextPauseToggle = false;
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

    if (this.fireLockUntilRelease) {
      if (!rawSnap.held.triggerRight && !rawSnap.held.actionPrimary) {
        this.fireLockUntilRelease = false;
      } else {
        snap = {
          ...snap,
          held: {
            ...snap.held,
            triggerRight: false,
            actionPrimary: false,
          },
          justPressed: {
            ...snap.justPressed,
            triggerRight: false,
            actionPrimary: false,
          },
        };
      }
    }

    if (this.postTransitionGuardFrames > 0) {
      this.postTransitionGuardFrames -= 1;
      snap = {
        ...snap,
        justPressed: {
          ...snap.justPressed,
          confirm: false,
          cancel: false,
          actionPrimary: false,
          actionSecondary: false,
          actionTertiary: false,
          triggerRight: false,
          triggerLeft: false,
          bumperLeft: false,
          bumperRight: false,
        },
      };
    }

    const mouseDx = this.pendingMouseDx;
    const mouseDy = this.pendingMouseDy;
    this.pendingMouseDx = 0;
    this.pendingMouseDy = 0;

    if (!this.sim.debugPanelPaused && !this.sim.frozen) {
      // Intercept 3D Eyedropper (bumperLeft) in Hider Prep so live 3D raycast takes precedence over analytical fallback
      if (
        snap.justPressed.bumperLeft &&
        this.sim.role === "hider" &&
        this.sim.mode === "prep" &&
        (this.sim.activeOverlay === "none" || this.sim.activeOverlay === "paint")
      ) {
        this.performWorldEyedropperSample();
        snap = {
          ...snap,
          justPressed: {
            ...snap.justPressed,
            bumperLeft: false,
          },
        };
      }

      this.sim.step(dtSeconds, snap, mouseDx, mouseDy);

      // Flush coalesced mouse-drag strokes & handle gamepad reticle painting once per rAF frame
      this.flushPendingDragPaint();
      this.handleGamepadPaintActions(snap, dtSeconds);
    }

    // Arm 1-frame guard when leaving pause, title, reveal, or overlays into live 3D gameplay
    const transitionedOutOfMenuOrOverlay =
      (!wasInActive && this.isActiveGameplayMode() && this.sim.activeOverlay === "none") ||
      (this.prevMode === "paused" && this.sim.mode !== "paused");
    if (transitionedOutOfMenuOrOverlay) {
      this.postTransitionGuardFrames = Math.max(this.postTransitionGuardFrames, 1);
    }

    this.flushPendingAndSync(dtSeconds);
  }

  public resize(width: number, height: number): void {
    if (this.disposed) {
      return;
    }
    this.fittedWidth = width;
    this.fittedHeight = height;
    this.hud.resize(width, height);
    this.startup.resize(width, height);
  }

  private setDebugPanelPaused(paused: boolean): void {
    this.debugPanelOpen = paused;
    this.sim.setDebugPanelPaused(paused);
    if (paused) {
      this.releasePointerLock();
    }
    if (!this.startup.isLoading()) {
      this.flushPendingAndSync(0);
    }
  }

  private runStepFrame(dtArg?: unknown): void {
    const stepDt =
      typeof dtArg === "number" && Number.isFinite(dtArg) && dtArg > 0 ? dtArg : FIXED_STEP_SECONDS;
    const prevFrozen = this.sim.frozen;
    const prevDebugPaused = this.sim.debugPanelPaused;
    this.suppressMusicDuringStepFrame = prevFrozen || prevDebugPaused;
    this.sim.setFrozen(false);
    this.sim.setDebugPanelPaused(false);
    try {
      this.update(stepDt);
    } finally {
      this.suppressMusicDuringStepFrame = false;
      this.sim.setFrozen(prevFrozen);
      this.sim.setDebugPanelPaused(prevDebugPaused);
      if (prevFrozen || prevDebugPaused) {
        this.audio.updateMusic("paused", 0, 0);
      }
    }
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
            this.sim.setFrozen(value);
            this.flushPendingAndSync(0);
          },
        },
        {
          kind: "action",
          id: "stepFrame",
          label: "Step Frame",
          run: () => {
            this.runStepFrame(FIXED_STEP_SECONDS);
          },
        },
        {
          kind: "action",
          id: "nextStage",
          label: "Next Stage",
          run: () => {
            this.sim.nextStageAndStart();
            this.flushPendingAndSync(0);
          },
        },
        {
          kind: "action",
          id: "swapRole",
          label: "Swap Role (Hider / Seeker)",
          run: () => {
            this.sim.swapRoleAndStart();
            this.flushPendingAndSync(0);
          },
        },
        {
          kind: "action",
          id: "revealChameleons",
          label: "Reveal Chameleons",
          run: () => {
            this.sim.triggerRevealWithTracers();
            this.flushPendingAndSync(0);
          },
        },
        {
          kind: "action",
          id: "resetRun",
          label: "Reset Run",
          run: () => {
            this.sim.resetRun(false);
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
        startGame: (role?: unknown, stageId?: unknown) => {
          const nextRole = isGameRole(role) ? role : undefined;
          const nextStage = isStageId(stageId) ? stageId : undefined;
          this.sim.startRound(nextRole, nextStage);
          this.flushPendingAndSync(0);
        },
        setMode: (role: unknown) => {
          if (!isGameRole(role)) {
            return;
          }
          if (this.sim.mode === "title") {
            this.sim.selectRole(role);
          } else {
            this.sim.startRound(role, this.sim.stageId);
          }
          this.flushPendingAndSync(0);
        },
        setStage: (stageId: unknown, stayOnTitle?: unknown) => {
          if (!isStageId(stageId)) {
            return;
          }
          const keepTitle =
            typeof stayOnTitle === "boolean" ? stayOnTitle : this.sim.mode === "title";
          this.sim.selectStage(stageId, keepTitle);
          this.flushPendingAndSync(0);
        },
        setPhase: (phase: unknown) => {
          if (!isDebugPhase(phase)) {
            return;
          }
          this.sim.setPhaseForDebug(phase);
          this.flushPendingAndSync(0);
        },
        setOverlay: (overlay: unknown) => {
          if (!isActiveOverlay(overlay)) {
            return;
          }
          this.sim.setOverlay(overlay);
          this.flushPendingAndSync(0);
        },
        openPaintStudio: () => {
          if (this.sim.mode === "title") {
            this.sim.startRound("hider", this.sim.stageId);
          }
          this.sim.setOverlay("paint");
          this.flushPendingAndSync(0);
        },
        closePaintStudio: () => {
          if (this.sim.activeOverlay === "paint") {
            this.sim.setOverlay("none");
            this.flushPendingAndSync(0);
          }
        },
        openPoseWheel: () => {
          if (this.sim.mode === "title") {
            this.sim.startRound("hider", this.sim.stageId);
          }
          this.sim.setOverlay("pose");
          this.flushPendingAndSync(0);
        },
        closePoseWheel: () => {
          if (this.sim.activeOverlay === "pose") {
            this.sim.setOverlay("none");
            this.flushPendingAndSync(0);
          }
        },
        setPose: (pose: unknown) => {
          if (!isChameleonPoseId(pose)) {
            return;
          }
          this.sim.setPlayerPose(pose);
          this.flushPendingAndSync(0);
        },
        applyPaintPreset: (
          hex: unknown,
          roughness?: unknown,
          pattern?: unknown,
          zone?: unknown,
          secondaryHex?: unknown,
        ) => {
          if (typeof hex !== "string") {
            return;
          }
          const normHex = normalizeHex(hex);
          const hsv = hexToHsv(normHex);
          const curTool = this.sim.getPaintTool();
          const nextRough =
            typeof roughness === "number" && Number.isFinite(roughness)
              ? roughness
              : curTool.roughness;
          if (typeof secondaryHex === "string") {
            this.sim.applyEyedropperSample(normHex, nextRough, "Preset", secondaryHex);
            this.sim.clearToast();
          } else {
            this.sim.setPaintColorHsv(hsv.h, hsv.s, hsv.v);
          }
          if (typeof roughness === "number" && Number.isFinite(roughness)) {
            this.sim.setPaintRoughness(roughness);
          }
          if (isPatternStampId(pattern)) {
            this.sim.setPaintPattern(pattern);
          }
          const targetZone: PaintTargetZone = isPaintTargetZone(zone) ? zone : "all";
          this.sim.setTargetZone(targetZone);
          this.sim.applyFillOrPattern(targetZone);
          this.flushPendingAndSync(0);
        },
        sampleEyedropper: (screenX?: unknown, screenY?: unknown) => {
          this.performWorldEyedropperSample(
            typeof screenX === "number" ? screenX : undefined,
            typeof screenY === "number" ? screenY : undefined,
          );
          this.flushPendingAndSync(0);
        },
        teleportPlayer: (
          x: unknown,
          y: unknown,
          z: unknown,
          yaw?: unknown,
          pitch?: unknown,
          wallStuck?: unknown,
          normalX?: unknown,
          normalZ?: unknown,
        ) => {
          if (typeof x !== "number" || typeof y !== "number" || typeof z !== "number") {
            return;
          }
          this.sim.teleportPlayer(
            x,
            y,
            z,
            typeof yaw === "number" ? yaw : undefined,
            typeof pitch === "number" ? pitch : undefined,
            typeof wallStuck === "boolean" ? wallStuck : undefined,
            typeof normalX === "number" ? normalX : undefined,
            typeof normalZ === "number" ? normalZ : undefined,
          );
          this.flushPendingAndSync(0);
        },
        setOrbit: (yaw: unknown, pitch: unknown, distance?: unknown) => {
          if (typeof yaw !== "number" || typeof pitch !== "number") {
            return;
          }
          this.sim.setOrbit(yaw, pitch, typeof distance === "number" ? distance : undefined);
          this.flushPendingAndSync(0);
        },
        triggerTaunt: () => {
          this.sim.triggerWhistleTaunt();
          this.flushPendingAndSync(0);
        },
        fireShot: (aimDir?: unknown) => {
          let parsedDir: Vec3Like | undefined;
          if (
            aimDir &&
            typeof aimDir === "object" &&
            "x" in aimDir &&
            "y" in aimDir &&
            "z" in aimDir
          ) {
            const d = aimDir as Record<string, unknown>;
            if (
              typeof d["x"] === "number" &&
              typeof d["y"] === "number" &&
              typeof d["z"] === "number"
            ) {
              parsedDir = { x: d["x"], y: d["y"], z: d["z"] };
            }
          }
          const fired = this.sim.fireSeekerShot(parsedDir);
          this.flushPendingAndSync(0);
          return fired;
        },
        revealChameleons: (withTracers?: unknown) => {
          if (withTracers === false) {
            this.sim.setPhaseForDebug("reveal");
          } else {
            this.sim.triggerRevealWithTracers();
          }
          this.flushPendingAndSync(0);
        },
        freezeSim: (frozen?: unknown) => {
          this.sim.setFrozen(typeof frozen === "boolean" ? frozen : !this.sim.frozen);
          this.flushPendingAndSync(0);
        },
        stepFrame: (dt?: unknown) => {
          this.runStepFrame(dt);
        },
        setInputMode: (mode: unknown) => {
          if (mode === "xbox" || mode === "gamepad") {
            this.debugInputModeOverride = "xbox";
          } else if (mode === "keyboard-mouse" || mode === "keyboard") {
            this.debugInputModeOverride = "keyboard-mouse";
          } else {
            this.debugInputModeOverride = null;
          }
          if (this.startup.isLoading()) {
            this.startup.tickLoading(this.context.input, {
              debugPaused: true,
              debugInputModeOverride: this.debugInputModeOverride,
              onCancel: () => {
                this.triggerReturnToLauncher();
              },
            });
          } else {
            this.flushPendingAndSync(0);
          }
        },
        setPaused: (paused: unknown) => {
          if (typeof paused === "boolean") {
            this.sim.setPaused(paused);
            this.flushPendingAndSync(0);
          }
        },
        clearToast: () => {
          this.sim.clearToast();
          this.flushPendingAndSync(0);
        },
        resetVisualPhase: () => {
          this.entities3d.resetVisualPhase();
          this.flushPendingAndSync(0);
        },
        resetRun: (startInTitle?: unknown) => {
          this.sim.resetRun(startInTitle === true);
          this.flushPendingAndSync(0);
        },
        returnToLauncher: () => {
          this.triggerReturnToLauncher();
        },
      },
      getState: () => {
        const simDebug = this.sim.getDebugState();
        const paintTool = this.sim.getPaintTool();
        return {
          runtime: "babylon",
          ...simDebug,
          debugPanelPaused: this.sim.debugPanelPaused,
          loading: this.startup.isLoading(),
          loadingProgress: Number(this.startup.getProgress().toFixed(3)),
          modelsReady: !this.startup.isLoading() && this.catalog.areModelsReady(),
          coldLoadMs: this.startup.progressive ? this.startup.getColdLoadMs() : null,
          loadedModels: this.catalog.getLoadedModelCount(),
          totalModels: this.catalog.getTotalModelCount(),
          activeLights: this.worldBuilder.getActiveLightCount(),
          pointerLocked: this.isPointerLocked(),
          inputMode: this.getActiveInputMode(),
          paintReticleX: Number(paintTool.cursorU.toFixed(3)),
          paintReticleY: Number(paintTool.cursorV.toFixed(3)),
          camera: {
            x: Number(this.camera.position.x.toFixed(2)),
            y: Number(this.camera.position.y.toFixed(2)),
            z: Number(this.camera.position.z.toFixed(2)),
            fov: Number(this.camera.fov.toFixed(3)),
          },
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
    this.sim.setDebugPanelPaused(false);
    this.debugPanelOpen = false;
    this.mouseLeftDown = false;
    this.suppressGamepadPaintFromMouse = false;
    this.mousePainting = false;
    this.mouseDragUndoRecorded = false;
    this.rmbOrbiting = false;
    this.pendingPaintCoords.length = 0;

    if (typeof this.canvas.removeEventListener === "function") {
      this.canvas.removeEventListener("mousedown", this.handleCanvasMouseDown);
      this.canvas.removeEventListener("click", this.handleCanvasClick);
      this.canvas.removeEventListener("contextmenu", this.handleCanvasContextMenu);
    }
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("pointerlockchange", this.handlePointerLockChange);
      document.removeEventListener("pointerlockerror", this.handlePointerLockError);
      document.removeEventListener("mousedown", this.handleDocumentMouseDown);
      document.removeEventListener("mousemove", this.handleDocumentMouseMove);
      document.removeEventListener("mouseup", this.handleDocumentMouseUp);
    }
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("blur", this.handleWindowBlur);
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
