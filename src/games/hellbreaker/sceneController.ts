import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import type { GameDebugHandle } from "../../shared/debug.ts";
import type { InputSnapshot } from "../../shared/input.ts";
import type { StorageLike } from "../../shared/storage.ts";
import type { CustomGameContext } from "../../shared/types.ts";
import { HellbreakerAudio } from "./audio.ts";
import {
  GAME_ID,
  PLAYER_EYE_HEIGHT,
  PLAYER_START_POS,
  SENTINEL_SHRINE_POS,
  TOTAL_WAVES,
  WEAPON_WHEEL_HOLD_SEC,
  ZONE_3_BASIN_FLOOR_Y,
} from "./constants.ts";
import { HellbreakerHud } from "./hud.ts";
import { MAX_CONCURRENT_MODEL_LOADS, TIER1_STARTUP_MODEL_IDS } from "./modelCatalog.ts";
import { EMPTY_FRAME_INPUT, HellbreakerSimulation } from "./simulation.ts";
import {
  loadDifficultySliders,
  loadHellbreakerRecords,
  saveDifficultySliders,
  saveHellbreakerRun,
} from "./storage.ts";
import type {
  DifficultyPresetId,
  DifficultySliderKey,
  DifficultySliders,
  EnemyAiState,
  EnemyKind,
  FrameInput,
  GameMode,
  HellbreakerDebugState,
  HellbreakerHudActions,
  HellbreakerHudRenderState,
  HellbreakerLoadingState,
  HellbreakerModelId,
  HellbreakerRecords,
  HudMenuNavInput,
  InputMode,
  MeleeWeaponId,
  PickupKind,
  ProjectileKind,
  ShieldRuneId,
  ShrineUpgradeId,
  SiegeZoneId,
  SimEvent,
  SimSnapshot,
  WeaponId,
} from "./types.ts";
import { WEAPON_ORDER } from "./weapons.ts";
import { HellbreakerWorldRenderer } from "./worldRenderer.ts";

const FIXED_STEP_SECONDS = 1 / 60;
const MOUSE_LOOK_SENSITIVITY = 0.0024;
const STICK_YAW_SPEED = 2.6;
const STICK_PITCH_SPEED = 1.9;
const MAX_MOUSE_DELTA_PX = 160;
const WHEEL_STICK_DEADZONE = 0.35;
const WAVE_BANNER_DURATION_SEC = 2.6;
const TOAST_DURATION_SEC = 2.2;
const TIER2_PLAYING_FLUSH_BUDGET_MS = 4;
const TIER2_BACKGROUND_CONCURRENCY = 1;
const EMPTY_EVENTS: readonly SimEvent[] = [];

const WEAPON_TO_MODEL_ID: Readonly<Record<WeaponId, HellbreakerModelId>> = {
  "combat-shotgun": "vm-combat-shotgun",
  "super-shotgun": "vm-super-shotgun",
  shredder: "vm-shredder",
  impaler: "vm-impaler",
  accelerator: "vm-accelerator",
  cycler: "vm-accelerator",
  chainshot: "vm-chainshot",
  bfc: "vm-bfc",
};

const MELEE_TO_MODEL_ID: Readonly<Record<MeleeWeaponId, HellbreakerModelId>> = {
  gauntlet: "vm-melee-gauntlet",
  flail: "vm-melee-flail",
  dreadmace: "vm-melee-flail",
};

const ENEMY_TO_MODEL_ID: Readonly<Record<EnemyKind, HellbreakerModelId>> = {
  "imp-stalker": "enemy-imp-stalker",
  "shield-soldier-metal": "enemy-shield-soldier",
  "shield-soldier-energy": "enemy-shield-soldier",
  "hell-knight": "enemy-hell-knight",
  mancubus: "enemy-mancubus",
  "leader-demon": "enemy-hell-knight",
  "vagary-champion": "enemy-vagary-boss",
  "hell-titan": "enemy-atlan-titan",
};

const PICKUP_TO_MODEL_ID: Readonly<Record<PickupKind, HellbreakerModelId>> = {
  health: "pickup-health",
  armor: "pickup-armor",
  shells: "pickup-shells",
  "universal-ammo": "pickup-ammo",
  gold: "pickup-gold",
  ruby: "pickup-ruby",
  wraithstone: "pickup-wraithstone",
  "demonic-essence": "pickup-essence",
  "life-sigil": "pickup-sigil",
};

function nowPerfMs(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type NamedDifficultyPresetId = Exclude<DifficultyPresetId, "custom">;

const VALID_GAME_MODES: readonly GameMode[] = [
  "title",
  "playing",
  "paused",
  "shrine",
  "victory",
  "defeat",
];
const VALID_ENEMY_KINDS: readonly EnemyKind[] = [
  "imp-stalker",
  "shield-soldier-metal",
  "shield-soldier-energy",
  "hell-knight",
  "mancubus",
  "leader-demon",
  "vagary-champion",
  "hell-titan",
];
const VALID_ENEMY_AI_STATES: readonly EnemyAiState[] = [
  "idle",
  "advance",
  "windup-green",
  "windup-red",
  "attack",
  "staggered",
  "embedded",
  "dazed",
  "dead",
];
const VALID_PROJECTILE_KINDS: readonly ProjectileKind[] = [
  "green-surge",
  "red-fire",
  "reflected-surge",
  "acid-glob",
  "plasma-enemy",
  "chainshot-ball",
  "bfc-bolt",
  "holy-dagger",
  "turret-bolt",
];
const VALID_MELEE_IDS: readonly MeleeWeaponId[] = ["gauntlet", "flail", "dreadmace"];
const VALID_SHIELD_RUNE_IDS: readonly ShieldRuneId[] = [
  "ground-fissure",
  "holy-swarm",
  "auto-turret",
  "heaven-splitter",
];
const VALID_NAMED_PRESETS: readonly NamedDifficultyPresetId[] = [
  "aspiring-slayer",
  "hurt-me-plenty",
  "ultra-violence",
  "nightmare",
];
const VALID_SHRINE_UPGRADES: readonly ShrineUpgradeId[] = [
  "shotgun-blast",
  "shredder-pincushion",
  "plasma-overload-amp",
  "chainshot-eldritch",
  "shield-retaliation",
  "shield-steadfast",
  "shield-power-toss",
  "shield-rune-mastery",
  "gauntlet-fourth-charge",
  "unlock-flail",
  "unlock-dreadmace",
  "melee-capstone",
];
const VALID_SIEGE_ZONES: readonly SiegeZoneId[] = ["viaduct", "courtyard", "citadel", "warfront"];
const VALID_PICKUP_KINDS: readonly PickupKind[] = [
  "health",
  "armor",
  "shells",
  "universal-ammo",
  "gold",
  "ruby",
  "wraithstone",
  "demonic-essence",
  "life-sigil",
];

function isGameMode(value: unknown): value is GameMode {
  return typeof value === "string" && (VALID_GAME_MODES as readonly string[]).includes(value);
}

function isEnemyKind(value: unknown): value is EnemyKind {
  return typeof value === "string" && (VALID_ENEMY_KINDS as readonly string[]).includes(value);
}

function isEnemyAiState(value: unknown): value is EnemyAiState {
  return typeof value === "string" && (VALID_ENEMY_AI_STATES as readonly string[]).includes(value);
}

function isProjectileKind(value: unknown): value is ProjectileKind {
  return typeof value === "string" && (VALID_PROJECTILE_KINDS as readonly string[]).includes(value);
}

function isWeaponId(value: unknown): value is WeaponId {
  return typeof value === "string" && (WEAPON_ORDER as readonly string[]).includes(value);
}

function isMeleeWeaponId(value: unknown): value is MeleeWeaponId {
  return typeof value === "string" && (VALID_MELEE_IDS as readonly string[]).includes(value);
}

function isShieldRuneId(value: unknown): value is ShieldRuneId {
  return typeof value === "string" && (VALID_SHIELD_RUNE_IDS as readonly string[]).includes(value);
}

function isNamedPresetId(value: unknown): value is NamedDifficultyPresetId {
  return typeof value === "string" && (VALID_NAMED_PRESETS as readonly string[]).includes(value);
}

function isShrineUpgradeId(value: unknown): value is ShrineUpgradeId {
  return typeof value === "string" && (VALID_SHRINE_UPGRADES as readonly string[]).includes(value);
}

function isSiegeZoneId(value: unknown): value is SiegeZoneId {
  return typeof value === "string" && (VALID_SIEGE_ZONES as readonly string[]).includes(value);
}

function isPickupKind(value: unknown): value is PickupKind {
  return typeof value === "string" && (VALID_PICKUP_KINDS as readonly string[]).includes(value);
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

function selectWeaponFromStick(aimX: number, aimY: number): WeaponId | null {
  const mag = Math.hypot(aimX, aimY);
  if (mag < WHEEL_STICK_DEADZONE) {
    return null;
  }
  // Matches hudMenus.ts radial layout where index 0 is top (-PI/2), clockwise
  const rawAngle = Math.atan2(aimY, aimX) + Math.PI / 2;
  const twoPi = Math.PI * 2;
  const norm = ((rawAngle % twoPi) + twoPi) % twoPi;
  const idx = Math.round((norm / twoPi) * WEAPON_ORDER.length) % WEAPON_ORDER.length;
  return WEAPON_ORDER[idx] ?? null;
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

export interface HellbreakerSceneControllerOptions {
  readonly scene: Scene;
  readonly canvas: HTMLCanvasElement;
  readonly container: HTMLElement;
  readonly context: CustomGameContext;
  readonly fittedWidth: number;
  readonly fittedHeight: number;
  readonly storage?: StorageLike | null;
  readonly startInTitle?: boolean;
}

export class HellbreakerSceneController {
  public readonly camera: UniversalCamera;
  public readonly sim: HellbreakerSimulation;
  public readonly worldRenderer: HellbreakerWorldRenderer;
  public readonly hud: HellbreakerHud;
  public readonly audio: HellbreakerAudio;

  private readonly scene: Scene;
  private readonly canvas: HTMLCanvasElement;
  private readonly container: HTMLElement;
  private readonly context: CustomGameContext;
  private readonly storage: StorageLike | null | undefined;

  private records: HellbreakerRecords;
  private persistedWorldRevision = -1;

  // Progressive loading, shader warmup & Tier-2 background streaming state
  private readonly mountStartMs: number;
  private isLoading = false;
  private loadingState: HellbreakerLoadingState | null = null;
  private coldLoadMs: number | null = null;
  private startupPromise: Promise<void> | null = null;
  private tier2Promise: Promise<void> | null = null;
  private readonly pendingTier2UpgradeIds: HellbreakerModelId[] = [];
  private pendingYieldCancel: (() => void) | null = null;

  // Debug & lifecycle state
  private frozen = false;
  private godMode = false;
  private debugPanelPaused = false;
  private debugInputModeOverride: InputMode | null = null;
  private returnedToLauncher = false;
  private disposed = false;

  // Pointer-lock & input guardrails
  private wasPointerLocked = false;
  private intentionalPointerUnlock = false;
  private pointerLockBlocked = false;
  private fireLatchUntilRelease = false;
  private suppressNextPauseToggle = false;
  private postResumeGuardFrames = 0;
  private pendingMouseYaw = 0;
  private pendingMousePitch = 0;

  // Weapon Wheel tap-vs-hold state (actionTertiary: Xbox Y / KBM Q)
  private actionTertiaryHoldSec = 0;
  private actionTertiaryHeldPrev = false;
  private weaponWheelHovered: WeaponId | null = null;

  // Ephemeral HUD banners
  private waveBannerText: string | null = null;
  private waveBannerTimer = 0;
  private toastText: string | null = null;
  private toastTimer = 0;

  // Reusable per-frame scratch wrappers (zero-alloc 60 FPS hot loop)
  private readonly scratchFrameInput: Mutable<FrameInput> = { ...EMPTY_FRAME_INPUT };
  private readonly scratchMenuNav: Mutable<HudMenuNavInput> = {
    up: false,
    down: false,
    left: false,
    right: false,
    confirm: false,
    cancel: false,
    tabLeft: false,
    tabRight: false,
  };
  private readonly scratchHudState: Mutable<HellbreakerHudRenderState>;
  private readonly pendingHudEvents: SimEvent[] = [];

  // Bound DOM listeners (strictly detached in dispose())
  private readonly handleCanvasMouseDown: (event: MouseEvent) => void;
  private readonly handleCanvasClick: () => void;
  private readonly handlePointerLockChange: () => void;
  private readonly handlePointerLockError: () => void;
  private readonly handleDocumentMouseMove: (event: MouseEvent) => void;

  constructor(options: HellbreakerSceneControllerOptions) {
    this.scene = options.scene;
    this.canvas = options.canvas;
    this.container = options.container;
    this.context = options.context;
    this.storage = options.storage;
    this.mountStartMs = nowPerfMs();

    // Bind RMB to triggerLeft (Shield Saw Block / Parry) and restore on dispose
    this.context.input.setMouseRightAsTriggerLeft?.(true);

    // 1. UniversalCamera with default Babylon camera inputs disabled (100% routed via SharedInput)
    this.camera = new UniversalCamera(
      "hellbreaker-camera",
      new Vector3(PLAYER_START_POS.x, PLAYER_START_POS.y + PLAYER_EYE_HEIGHT, PLAYER_START_POS.z),
      options.scene,
    );
    this.camera.inputs.clear();
    this.camera.updateUpVectorFromRotation = true;
    options.scene.activeCamera = this.camera;

    // 2. Load persistence (records + live Difficulty Sliders), simulation, world renderer, audio & HUD
    this.records = loadHellbreakerRecords(this.storage);
    const initialSliders = loadDifficultySliders(this.storage);
    const startPlaying = options.startInTitle === false;
    const useProgressiveStartup = Boolean(options.scene.getEngine().getRenderingCanvas());

    this.sim = new HellbreakerSimulation(startPlaying, initialSliders);
    this.worldRenderer = new HellbreakerWorldRenderer(options.scene, this.camera, {
      autoPreload: !useProgressiveStartup,
    });
    this.audio = new HellbreakerAudio(this.context.getAudioContext);
    this.audio.setCombatActive(startPlaying);
    this.audio.setMusicState(startPlaying ? "combat" : "title");

    if (useProgressiveStartup) {
      this.isLoading = true;
      this.loadingState = {
        active: true,
        progress: 0.04,
        stageLabel: "FORGING SIEGE ARENA",
        detailLabel: "Preparing Sentinel Courtyard...",
      };
      // Zero hidden 3D mesh/shadow rendering behind opaque loading overlay during Tier-1 streaming
      this.camera.layerMask = 0;
      options.scene.shadowsEnabled = false;
      this.audio.preloadIfUnlocked();
    } else {
      this.coldLoadMs = 0;
    }

    this.scratchHudState = {
      snapshot: this.sim.getLiveView(),
      inputMode: "keyboard-mouse",
      records: this.records,
      pointerLocked: false,
      muted: false,
      waveBannerText: null,
      waveBannerTimer: 0,
      toastText: null,
      weaponWheelHovered: null,
      recentEvents: this.pendingHudEvents,
      loadingState: this.loadingState,
    };

    const hudActions: HellbreakerHudActions = {
      onStartRun: () => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        this.startNewRunFlow();
      },
      onResume: () => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        this.resumeFromPause();
      },
      onRestart: () => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        this.startNewRunFlow();
      },
      onRetryWave: () => {
        this.audio.unlock();
        this.audio.playUiConfirm();
        this.retryWaveFlow();
      },
      onReturnToTitle: () => {
        this.audio.unlock();
        this.audio.playUiCancel();
        this.returnToTitleFlow();
      },
      onReturnToLauncher: () => {
        this.audio.unlock();
        this.audio.playUiCancel();
        this.triggerReturnToLauncher();
      },
      onToggleMute: () => {
        this.audio.unlock();
        const nextMuted = !this.audio.isMuted();
        this.audio.setMuted(nextMuted);
        if (!nextMuted) {
          this.audio.playUiMove();
        }
        this.syncHudOnly();
      },
      onCloseShrine: () => {
        this.audio.unlock();
        this.audio.playUiCancel();
        this.closeShrineFlow();
      },
      onBuyShrineUpgrade: (id: ShrineUpgradeId) => {
        this.audio.unlock();
        const purchased = this.sim.buyShrineUpgrade(id);
        if (purchased) {
          const events = this.sim.consumeEvents();
          this.handleSimEvents(events);
          this.syncPresentation(0, events);
        } else {
          this.audio.playUiCancel();
          this.syncHudOnly();
        }
      },
      onEquipMelee: (id: MeleeWeaponId) => {
        this.audio.unlock();
        this.sim.equipMelee(id);
        this.audio.playUiConfirm();
        this.syncPresentation(0, EMPTY_EVENTS);
      },
      onEquipRune: (id: ShieldRuneId) => {
        this.audio.unlock();
        this.sim.equipRune(id);
        this.audio.playUiConfirm();
        this.syncPresentation(0, EMPTY_EVENTS);
      },
      onSelectWeaponWheel: (id: WeaponId) => {
        this.audio.unlock();
        this.sim.equipWeapon(id);
        this.sim.setWeaponWheelOpen(false);
        this.weaponWheelHovered = null;
        this.actionTertiaryHoldSec = 0;
        this.actionTertiaryHeldPrev = false;
        this.postResumeGuardFrames = 1;
        this.latchIfTriggerHeld();
        this.audio.playUiConfirm();
        this.syncPresentation(0, EMPTY_EVENTS);
      },
      onChangeSlider: (key: DifficultySliderKey, delta: number) => {
        this.audio.unlock();
        const next = this.sim.changeSlider(key, delta);
        saveDifficultySliders(next, this.storage);
        this.audio.playUiMove();
        this.syncHudOnly();
      },
      onApplyDifficultyPreset: (preset: DifficultyPresetId) => {
        this.audio.unlock();
        if (preset !== "custom") {
          const next = this.sim.applyDifficultyPreset(preset);
          saveDifficultySliders(next, this.storage);
          this.audio.playUiConfirm();
          this.syncHudOnly();
        }
      },
    };
    this.hud = new HellbreakerHud(options.container, hudActions);
    this.hud.resize(options.fittedWidth, options.fittedHeight);

    this.wasPointerLocked = this.isPointerLocked();

    // 3. Pointer lock & locked mouse look listeners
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
        // Latch fire on the lock-acquiring click until LMB is released so clicking to lock never misfires
        this.fireLatchUntilRelease = true;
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
      this.fireLatchUntilRelease = false;
    };

    this.handlePointerLockChange = (): void => {
      const locked = this.isPointerLocked();
      if (this.wasPointerLocked && !locked) {
        const shouldIgnore =
          this.intentionalPointerUnlock ||
          this.debugPanelPaused ||
          this.frozen ||
          this.sim.getMode() !== "playing";
        this.intentionalPointerUnlock = false;
        if (!shouldIgnore) {
          this.sim.setMode("paused");
          this.audio.setCombatActive(false);
          this.audio.setMusicState("title");
          this.suppressNextPauseToggle = true;
          this.pendingMouseYaw = 0;
          this.pendingMousePitch = 0;
          this.resetWeaponWheelHoldState();
          this.syncPresentation(0, EMPTY_EVENTS);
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
        this.debugPanelPaused ||
        this.frozen ||
        this.sim.getMode() !== "playing" ||
        this.sim.getLiveView().weaponWheelOpen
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

    // 4. Register GameDebugHandle
    this.context.debug?.register(this.createDebugHandle());

    // 5. Initial synchronous presentation sync
    const initEvents = this.sim.consumeEvents();
    this.handleSimEvents(initEvents);
    if (this.isLoading) {
      this.syncHudOnly();
      this.startupPromise = this.runProgressiveStartup(options.scene);
    } else {
      this.syncPresentation(0, initEvents);
    }
  }

  private cancelPendingYieldFrame(): void {
    const cancel = this.pendingYieldCancel;
    this.pendingYieldCancel = null;
    cancel?.();
  }

  private yieldNextFrame(): Promise<void> {
    if (this.disposed || this.scene.isDisposed) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      let settled = false;
      let rafId = 0;
      let timeoutId: ReturnType<typeof setTimeout> | null = null;
      const finish = (): void => {
        if (settled) {
          return;
        }
        settled = true;
        if (rafId !== 0 && typeof cancelAnimationFrame === "function") {
          cancelAnimationFrame(rafId);
        }
        if (timeoutId !== null) {
          clearTimeout(timeoutId);
        }
        if (this.pendingYieldCancel === finish) {
          this.pendingYieldCancel = null;
        }
        resolve();
      };
      this.pendingYieldCancel = finish;
      if (typeof requestAnimationFrame === "function") {
        rafId = requestAnimationFrame(finish);
      } else {
        timeoutId = setTimeout(finish, 0);
      }
    });
  }

  private isStartupCancelled(scene: Scene): boolean {
    return this.disposed || scene.isDisposed;
  }

  private setLoadingProgress(progress: number, stageLabel: string, detailLabel: string): void {
    if (this.disposed) {
      return;
    }
    this.loadingState = {
      active: true,
      progress: clamp(progress, 0, 1),
      stageLabel,
      detailLabel,
    };
    this.syncHudOnly();
  }

  private async runProgressiveStartup(scene: Scene): Promise<void> {
    const yieldFrame = (): Promise<void> => this.yieldNextFrame();
    const isCancelled = (): boolean => this.isStartupCancelled(scene);

    try {
      // Frame 0: Let browser composite opaque gothic loading overlay immediately (<16 ms)
      await yieldFrame();
      if (isCancelled()) {
        return;
      }

      // Stage 1 (0.06 -> 0.68): Stream 15 critical Tier-1 Title + Wave 1 GLB/KTX2 models
      const tier1Total = TIER1_STARTUP_MODEL_IDS.length;
      this.setLoadingProgress(
        0.08,
        "STREAMING 3D MODELS",
        `Loading core siege models (0/${String(tier1Total)})...`,
      );
      await this.worldRenderer.loadModelsProgressive({
        ids: TIER1_STARTUP_MODEL_IDS,
        concurrency: MAX_CONCURRENT_MODEL_LOADS,
        onModelLoaded: (loaded, total) => {
          if (isCancelled()) {
            return;
          }
          const ratio = total > 0 ? loaded / total : 1;
          this.setLoadingProgress(
            0.08 + 0.6 * ratio,
            "STREAMING 3D MODELS",
            `Loading core siege models (${String(loaded)}/${String(total)})...`,
          );
        },
      });
      if (isCancelled()) {
        return;
      }

      await yieldFrame();
      if (isCancelled()) {
        return;
      }

      // Stage 2 (0.70 -> 0.84): Stagger Tier-1 instantiation across 3 frames
      this.setLoadingProgress(
        0.72,
        "STAGING SIEGE ARENA",
        "Placing Slayer Diorama, Shrine & gothic arches...",
      );
      const arenaModels: readonly HellbreakerModelId[] = [
        "slayer-diorama",
        "prop-sentinel-shrine",
        "prop-gothic-arch",
        "prop-brazier",
        "prop-war-banner",
        "enemy-atlan-titan",
      ];
      for (let i = 0; i < arenaModels.length; i += 1) {
        const id = arenaModels[i];
        if (id) {
          this.worldRenderer.upgradeLoadedModel(id);
        }
      }
      if (isCancelled()) {
        return;
      }

      await yieldFrame();
      if (isCancelled()) {
        return;
      }

      this.setLoadingProgress(
        0.78,
        "STAGING SIEGE ARENA",
        "Arming Shield Saw, Combat Shotgun & pickups...",
      );
      const gearAndPickupModels: readonly HellbreakerModelId[] = [
        "vm-shield-saw",
        "vm-combat-shotgun",
        "vm-melee-gauntlet",
        "pickup-health",
        "pickup-armor",
        "pickup-shells",
        "pickup-gold",
      ];
      for (let i = 0; i < gearAndPickupModels.length; i += 1) {
        const id = gearAndPickupModels[i];
        if (id) {
          this.worldRenderer.upgradeLoadedModel(id);
        }
      }
      if (isCancelled()) {
        return;
      }

      await yieldFrame();
      if (isCancelled()) {
        return;
      }

      this.setLoadingProgress(0.84, "STAGING SIEGE ARENA", "Pre-warming Wave 1 demon rigs...");
      this.worldRenderer.upgradeLoadedModel("enemy-imp-stalker");
      this.worldRenderer.upgradeLoadedModel("enemy-shield-soldier");
      this.worldRenderer.prewarmWave1EnemyRigs();
      this.worldRenderer.resyncAllContainerLights();
      if (isCancelled()) {
        return;
      }

      await yieldFrame();
      if (isCancelled()) {
        return;
      }

      // Stage 3 (0.86 -> 0.99): 3-pass multi-light (4/3/2 lights) + skeletal + viewmodel + VFX shader warmup.
      // Run 2 renders on pass1 & pass2 so KHR_parallel_shader_compile finishes linking each light
      // permutation before switching light count, eliminating multi-second early-play shader stalls.
      this.camera.layerMask = 0x0fffffff;
      scene.shadowsEnabled = true;

      const renderWarmupPasses = async (passes: number): Promise<void> => {
        for (let i = 0; i < passes; i += 1) {
          if (isCancelled()) {
            return;
          }
          scene.render();
          await yieldFrame();
        }
      };

      this.setLoadingProgress(
        0.88,
        "COMPILING SHADERS",
        "Warming 4-light courtyard & combat shaders...",
      );
      this.worldRenderer.setShaderWarmupMode("pass1-4light");
      this.worldRenderer.sync(this.sim.getLiveView(), EMPTY_EVENTS, 0);
      await renderWarmupPasses(2);
      if (isCancelled()) {
        this.worldRenderer.setShaderWarmupMode("off");
        return;
      }

      this.setLoadingProgress(
        0.93,
        "COMPILING SHADERS",
        "Warming 3-light Viaduct & demon shaders...",
      );
      this.worldRenderer.setShaderWarmupMode("pass2-3light");
      this.worldRenderer.sync(this.sim.getLiveView(), EMPTY_EVENTS, 0);
      await renderWarmupPasses(2);
      if (isCancelled()) {
        this.worldRenderer.setShaderWarmupMode("off");
        return;
      }

      this.setLoadingProgress(0.98, "COMPILING SHADERS", "Finalizing Sentinel Courtyard vista...");
      this.worldRenderer.setShaderWarmupMode("pass3-2light");
      this.worldRenderer.sync(this.sim.getLiveView(), EMPTY_EVENTS, 0);
      await renderWarmupPasses(1);
      if (isCancelled()) {
        this.worldRenderer.setShaderWarmupMode("off");
        return;
      }

      this.worldRenderer.setShaderWarmupMode("off");
      this.isLoading = false;
      this.loadingState = null;
      if (this.coldLoadMs === null) {
        this.coldLoadMs = Math.max(0, Math.round(nowPerfMs() - this.mountStartMs));
      }
      this.postResumeGuardFrames = 2;
      this.syncPresentation(0, EMPTY_EVENTS);

      // Stage 4 (Non-blocking): Stream remaining 16 Tier-2 models silently in the background
      this.tier2Promise = this.runBackgroundTier2Streaming(scene);
    } catch {
      this.camera.layerMask = 0x0fffffff;
      scene.shadowsEnabled = true;
      this.worldRenderer.setShaderWarmupMode("off");
      if (!this.disposed) {
        this.isLoading = false;
        this.loadingState = null;
        if (this.coldLoadMs === null) {
          this.coldLoadMs = Math.max(0, Math.round(nowPerfMs() - this.mountStartMs));
        }
        this.syncPresentation(0, EMPTY_EVENTS);
      }
    }
  }

  private async runBackgroundTier2Streaming(scene: Scene): Promise<void> {
    if (this.isStartupCancelled(scene)) {
      return;
    }
    const remaining = this.worldRenderer.getRemainingModelIds();
    if (remaining.length === 0) {
      return;
    }
    await this.worldRenderer.loadModelsProgressive({
      ids: remaining,
      concurrency: TIER2_BACKGROUND_CONCURRENCY,
      yieldFrame: () => this.yieldNextFrame(),
      onModelLoaded: (_loaded, _total, id) => {
        if (!this.isStartupCancelled(scene)) {
          this.pendingTier2UpgradeIds.push(id);
        }
      },
    });
  }

  private flushPendingTier2Upgrades(budgetMs: number, maxModels: number): void {
    if (this.pendingTier2UpgradeIds.length === 0 || this.disposed) {
      return;
    }
    const startMs = nowPerfMs();
    let processed = 0;
    while (this.pendingTier2UpgradeIds.length > 0 && processed < maxModels) {
      const id = this.pendingTier2UpgradeIds.shift();
      if (id) {
        this.worldRenderer.upgradeLoadedModel(id);
        processed += 1;
      }
      if (nowPerfMs() - startMs >= budgetMs) {
        break;
      }
    }
  }

  private prioritizeNeededTier2Models(snap: SimSnapshot): void {
    const equippedWpnModel = WEAPON_TO_MODEL_ID[snap.player.equippedWeapon];
    this.worldRenderer.prioritizeModel(equippedWpnModel);
    const equippedMeleeModel = MELEE_TO_MODEL_ID[snap.player.equippedMelee];
    this.worldRenderer.prioritizeModel(equippedMeleeModel);

    if (snap.simMode === "atlan" || snap.atlan.active || snap.wave >= 4) {
      this.worldRenderer.prioritizeModel("vm-atlan-gauntlet");
    }
    if (snap.wave >= 2) {
      this.worldRenderer.prioritizeModel("enemy-hell-knight");
      this.worldRenderer.prioritizeModel("enemy-mancubus");
    }
    if (snap.wave >= 3) {
      this.worldRenderer.prioritizeModel("enemy-vagary-boss");
    }
    for (let i = 0; i < snap.enemies.length; i += 1) {
      const e = snap.enemies[i];
      if (e) {
        this.worldRenderer.prioritizeModel(ENEMY_TO_MODEL_ID[e.kind]);
      }
    }
    for (let i = 0; i < snap.pickups.length; i += 1) {
      const pk = snap.pickups[i];
      if (pk) {
        this.worldRenderer.prioritizeModel(PICKUP_TO_MODEL_ID[pk.kind]);
      }
    }
  }

  private isDisposed(): boolean {
    return this.disposed;
  }

  private async ensureAllModelsLoadedAndUpgraded(): Promise<number> {
    if (this.isDisposed()) {
      return 0;
    }
    if (this.startupPromise) {
      await this.startupPromise;
    }
    if (this.isDisposed()) {
      return 0;
    }
    const remaining = this.worldRenderer.getRemainingModelIds();
    if (remaining.length > 0) {
      await this.worldRenderer.loadModelsProgressive({
        ids: remaining,
        concurrency: MAX_CONCURRENT_MODEL_LOADS,
      });
    } else if (this.tier2Promise) {
      await this.tier2Promise;
    }
    if (this.isDisposed()) {
      return 0;
    }
    this.pendingTier2UpgradeIds.length = 0;
    this.worldRenderer.upgradeAllLoadedModels();
    this.syncPresentation(0, EMPTY_EVENTS);
    return this.worldRenderer.getLoadedModelCount();
  }

  private isPointerLocked(): boolean {
    return typeof document !== "undefined" && document.pointerLockElement === this.canvas;
  }

  private canAcquirePointerLock(): boolean {
    return (
      this.sim.getMode() === "playing" &&
      !this.sim.getLiveView().weaponWheelOpen &&
      !this.debugPanelPaused &&
      !this.frozen
    );
  }

  private getActiveInputMode(): InputMode {
    if (this.debugInputModeOverride !== null) {
      return this.debugInputModeOverride;
    }
    const activeBinding = this.context.input.getLastActiveBinding?.();
    if (activeBinding) {
      return activeBinding.kind === "gamepad" ? "gamepad" : "keyboard-mouse";
    }
    return this.context.input.getSnapshot().gamepadConnected ? "gamepad" : "keyboard-mouse";
  }

  private resetWeaponWheelHoldState(): void {
    this.actionTertiaryHoldSec = 0;
    this.actionTertiaryHeldPrev = false;
    this.weaponWheelHovered = null;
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
        this.fireLatchUntilRelease = true;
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
              this.fireLatchUntilRelease = false;
            },
          );
        }
      } catch {
        this.pointerLockBlocked = true;
        this.fireLatchUntilRelease = false;
      }
    }
  }

  private latchIfTriggerHeld(): void {
    if (this.context.input.getSnapshot().held.triggerRight) {
      this.fireLatchUntilRelease = true;
    }
  }

  private syncMusicForLiveState(): void {
    const view = this.sim.getLiveView();
    if (view.mode === "victory" || view.mode === "defeat") {
      this.audio.setCombatActive(false);
      this.audio.setMusicState("none");
      return;
    }
    if (view.mode !== "playing") {
      this.audio.setCombatActive(false);
      this.audio.setMusicState("title");
      return;
    }
    this.audio.setCombatActive(true);
    if (view.simMode === "atlan" || view.atlan.active) {
      this.audio.setMusicState("atlan");
    } else if (view.boss.active) {
      this.audio.setMusicState("boss");
    } else {
      this.audio.setMusicState("combat");
    }
  }

  private persistCurrentRun(victory: boolean): void {
    const snap = this.sim.getLiveView();
    if (this.persistedWorldRevision === snap.worldRevision) {
      return;
    }
    if (!victory && snap.score === 0 && snap.parriesCount === 0 && snap.enemiesKilled === 0) {
      return;
    }
    this.persistedWorldRevision = snap.worldRevision;
    this.records = saveHellbreakerRun(
      {
        score: snap.score,
        wave: snap.wave,
        victory,
        elapsedSec: snap.elapsedSec,
        parries: snap.parriesCount,
      },
      this.storage,
    );
  }

  private startNewRunFlow(): void {
    this.persistCurrentRun(this.sim.getMode() === "victory");
    this.hud.setControlsGuideOpen(false);
    this.hud.setSlidersPanelOpen(false);
    this.waveBannerText = null;
    this.waveBannerTimer = 0;
    this.toastText = null;
    this.toastTimer = 0;
    this.pendingMouseYaw = 0;
    this.pendingMousePitch = 0;
    this.resetWeaponWheelHoldState();
    this.postResumeGuardFrames = 1;
    this.latchIfTriggerHeld();

    this.sim.resetRun(true);
    this.syncMusicForLiveState();
    const events = this.sim.consumeEvents();
    this.handleSimEvents(events);
    this.syncPresentation(0, events);
  }

  private retryWaveFlow(): void {
    this.hud.setControlsGuideOpen(false);
    this.hud.setSlidersPanelOpen(false);
    this.waveBannerText = null;
    this.waveBannerTimer = 0;
    this.toastText = null;
    this.toastTimer = 0;
    this.pendingMouseYaw = 0;
    this.pendingMousePitch = 0;
    this.resetWeaponWheelHoldState();
    this.postResumeGuardFrames = 1;
    this.latchIfTriggerHeld();

    this.sim.retryWave();
    this.syncMusicForLiveState();
    const events = this.sim.consumeEvents();
    this.handleSimEvents(events);
    this.syncPresentation(0, events);
  }

  private resumeFromPause(): void {
    this.hud.setControlsGuideOpen(false);
    this.hud.setSlidersPanelOpen(false);
    this.pendingMouseYaw = 0;
    this.pendingMousePitch = 0;
    this.resetWeaponWheelHoldState();
    this.postResumeGuardFrames = 1;
    this.latchIfTriggerHeld();
    this.sim.setMode("playing");
    this.syncMusicForLiveState();
    this.syncPresentation(0, EMPTY_EVENTS);
  }

  private closeShrineFlow(): void {
    this.pendingMouseYaw = 0;
    this.pendingMousePitch = 0;
    this.resetWeaponWheelHoldState();
    this.postResumeGuardFrames = 1;
    this.latchIfTriggerHeld();
    this.sim.closeShrine();
    this.syncMusicForLiveState();
    this.syncPresentation(0, EMPTY_EVENTS);
  }

  private returnToTitleFlow(): void {
    this.persistCurrentRun(this.sim.getMode() === "victory");
    this.hud.setControlsGuideOpen(false);
    this.hud.setSlidersPanelOpen(false);
    this.releasePointerLock();
    this.waveBannerText = null;
    this.waveBannerTimer = 0;
    this.toastText = null;
    this.toastTimer = 0;
    this.pendingMouseYaw = 0;
    this.pendingMousePitch = 0;
    this.resetWeaponWheelHoldState();

    this.sim.resetRun(false);
    this.syncMusicForLiveState();
    const events = this.sim.consumeEvents();
    this.syncPresentation(0, events);
  }

  private triggerReturnToLauncher(): void {
    if (this.returnedToLauncher) {
      return;
    }
    this.returnedToLauncher = true;
    this.persistCurrentRun(this.sim.getMode() === "victory");
    this.releasePointerLock();
    this.audio.setCombatActive(false);
    this.audio.setMusicState("none");
    this.context.returnToLauncher();
  }

  private setToast(text: string): void {
    this.toastText = text;
    this.toastTimer = TOAST_DURATION_SEC;
  }

  private rumble(durationMs: number, strongMagnitude: number, weakMagnitude: number): void {
    this.context.input.rumble?.({ durationMs, strongMagnitude, weakMagnitude });
  }

  private enforceGodMode(): void {
    if (!this.godMode) {
      return;
    }
    const liveView = this.sim.getLiveView();
    if (liveView.mode === "playing" && liveView.player.hp < liveView.player.maxHp) {
      this.sim.setPlayerVitals(liveView.player.maxHp);
    }
  }

  private handleSimEvents(events: readonly SimEvent[]): void {
    if (events.length === 0) {
      return;
    }

    this.audio.handleEvents(events);

    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      if (!ev) continue;

      switch (ev.kind) {
        case "weapon-fire":
          if (ev.weaponId === "bfc") {
            this.rumble(320, 1.0, 0.9);
          } else if (ev.weaponId === "super-shotgun") {
            this.rumble(170, 0.85, 0.65);
          } else if (ev.weaponId === "chainshot") {
            this.rumble(ev.charged ? 185 : 110, ev.charged ? 0.88 : 0.58, ev.charged ? 0.72 : 0.45);
          } else if (ev.weaponId === "combat-shotgun") {
            this.rumble(110, 0.65, 0.45);
          } else if (ev.weaponId === "impaler") {
            this.rumble(105, 0.6, 0.42);
          } else {
            this.rumble(55, 0.26, 0.32);
          }
          break;

        case "shield-block":
          if (ev.guardBroken) {
            this.setToast("SHIELD GUARD BROKEN");
            this.rumble(260, 0.9, 0.7);
          } else {
            this.rumble(85, 0.4, 0.35);
          }
          break;

        case "shield-parry":
          this.setToast(ev.heavy ? "HEAVY PARRY · +2 MELEE" : "HELL SURGE PARRIED · +1 MELEE");
          this.rumble(195, 0.88, 0.92);
          break;

        case "shield-throw":
          this.rumble(60, 0.3, 0.45);
          break;

        case "shield-embed":
          this.setToast("SHIELD SAW EMBEDDED · HEAVY STUNNED");
          this.rumble(145, 0.55, 0.75);
          break;

        case "shield-catch":
          this.rumble(50, 0.25, 0.35);
          break;

        case "shield-charge-start":
          this.rumble(110, 0.55, 0.65);
          break;

        case "shield-charge-impact":
          this.setToast(
            ev.brokeBarricade ? "BARRICADE SHATTERED · CACHE EXPOSED" : "SHIELD CHARGE SLAM",
          );
          this.rumble(210, 0.92, 0.82);
          break;

        case "barricade-shatter":
          this.rumble(180, 0.85, 0.7);
          break;

        case "gate-breached":
          this.setToast(
            ev.gate === 1
              ? "IRON SIEGE GATE BREACHED · SENTINEL COURTYARD"
              : "OBSIDIAN GATE OPENED · HELL CITADEL PIT",
          );
          this.rumble(280, 0.96, 0.88);
          break;

        case "melee-swing":
          if (ev.hit) {
            if (ev.meleeId === "dreadmace") {
              this.rumble(210, 0.95, 0.8);
            } else if (ev.meleeId === "flail") {
              this.rumble(140, 0.72, 0.62);
            } else {
              this.rumble(ev.comboStep >= 3 ? 165 : 95, ev.comboStep >= 3 ? 0.8 : 0.45, 0.55);
            }
          }
          break;

        case "glory-strike":
          this.setToast("GLORY STRIKE · VITALS & AMMO BURST");
          this.rumble(220, 0.94, 0.86);
          break;

        case "armor-superheated":
          this.setToast("METAL ARMOR SUPERHEATED · SHATTER NOW");
          break;

        case "armor-shatter":
          this.setToast("SUPERHEATED ARMOR SHATTERED");
          this.rumble(200, 0.88, 0.84);
          break;

        case "plasma-overload":
          this.setToast("ENERGY SHIELD OVERLOADED · SHOCK CHAIN");
          this.rumble(190, 0.76, 0.92);
          break;

        case "pincushion-detonate":
          this.setToast("PINCUSHION DETONATED");
          this.rumble(170, 0.78, 0.75);
          break;

        case "shield-rune-proc":
          this.rumble(135, 0.62, 0.85);
          break;

        case "morale-shield-broken":
          this.setToast("LEADER MORALE SHIELD SHATTERED");
          this.rumble(220, 0.85, 0.88);
          break;

        case "boss-phase-shift":
          this.setToast(`VAGARY CHAMPION · PHASE ${String(ev.phase)}`);
          this.rumble(240, 0.9, 0.7);
          break;

        case "life-sigil-revive":
          this.setToast(`LIFE SIGIL REVIVE · ${String(ev.remaining)} REMAINING`);
          this.rumble(290, 0.96, 0.9);
          break;

        case "shrine-upgrade":
          this.setToast("SENTINEL SHRINE UPGRADE FORGED");
          this.rumble(130, 0.5, 0.7);
          break;

        case "player-land":
          if (ev.heavy) {
            this.rumble(150, 0.75, 0.5);
          }
          break;

        case "player-damage":
          this.rumble(145, 0.72, 0.42);
          break;

        case "atlan-punch":
          if (ev.hit) {
            this.rumble(
              ev.comboStep === 3 ? 230 : 145,
              ev.comboStep === 3 ? 0.98 : 0.78,
              ev.comboStep === 3 ? 0.88 : 0.65,
            );
          }
          break;

        case "atlan-perfect-dodge":
          this.setToast("ATLAN PERFECT DODGE · +40% FINISHER");
          this.rumble(180, 0.72, 0.9);
          break;

        case "atlan-stomp":
          this.setToast("EARTH STOMP · HULL REPAIRED");
          this.rumble(260, 0.95, 0.82);
          break;

        case "atlan-finisher":
          this.setToast("ATLAN ROCKET PUNCH FINISHER");
          this.rumble(340, 1.0, 0.95);
          break;

        case "wave-started":
          if (ev.isAtlanWave) {
            this.waveBannerText = `WAVE ${String(ev.wave)} / ${String(TOTAL_WAVES)} · ATLAN MECH VS. HELL TITAN`;
          } else if (ev.isBossWave) {
            this.waveBannerText = `WAVE ${String(ev.wave)} / ${String(TOTAL_WAVES)} · VAGARY CHAMPION BOSS`;
          } else if (ev.wave === 3) {
            this.waveBannerText = `WAVE ${String(ev.wave)} / ${String(TOTAL_WAVES)} · LEADER DEMON WARBAND`;
          } else if (ev.wave === 1) {
            this.waveBannerText = `WAVE ${String(ev.wave)} / ${String(TOTAL_WAVES)} · OUTER RAINY VIADUCT`;
          } else {
            this.waveBannerText = `WAVE ${String(ev.wave)} / ${String(TOTAL_WAVES)} · SENTINEL COURTYARD`;
          }
          this.waveBannerTimer = WAVE_BANNER_DURATION_SEC;
          break;

        case "run-victory":
          this.rumble(240, 0.5, 0.65);
          this.persistCurrentRun(true);
          this.releasePointerLock();
          this.audio.setCombatActive(false);
          this.audio.setMusicState("none");
          break;

        case "run-defeat":
          this.rumble(300, 0.92, 0.62);
          this.persistCurrentRun(false);
          this.releasePointerLock();
          this.audio.setCombatActive(false);
          this.audio.setMusicState("none");
          break;

        case "pickup-collected":
          switch (ev.pickupKind) {
            case "ruby":
              this.setToast("RUBY ACQUIRED");
              this.rumble(110, 0.34, 0.58);
              break;
            case "wraithstone":
              this.setToast("WRAITHSTONE ACQUIRED");
              this.rumble(110, 0.34, 0.58);
              break;
            case "demonic-essence":
              this.setToast("DEMONIC ESSENCE · CAPS RAISED");
              this.rumble(110, 0.34, 0.58);
              break;
            case "life-sigil":
              this.setToast("LIFE SIGIL ACQUIRED");
              this.rumble(110, 0.34, 0.58);
              break;
            case "health":
            case "armor":
            case "shells":
            case "universal-ammo":
            case "gold":
              this.rumble(55, 0.16, 0.34);
              break;
          }
          break;

        case "enemy-melee-attack": {
          const p = this.sim.getLiveView().player;
          const dist = Math.hypot(ev.position.x - p.x, ev.position.z - p.z);
          if (ev.enemyKind === "hell-titan") {
            if (dist <= 28) {
              this.rumble(130, 0.6, 0.45);
            }
          } else if (dist <= 6.5) {
            this.rumble(85, 0.38, 0.3);
          }
          break;
        }

        case "projectile-impact": {
          const p = this.sim.getLiveView().player;
          const dist = Math.hypot(ev.position.x - p.x, ev.position.z - p.z);
          if (ev.hitType !== "player" && ev.hitType !== "shield" && dist <= 5.5) {
            this.rumble(65, 0.28, 0.22);
          }
          break;
        }

        case "weapon-dry":
        case "shield-raise":
        case "acid-pool-spawn":
        case "player-jump":
        case "player-mantle":
        case "player-footstep":
        case "enemy-telegraph-green":
        case "enemy-telegraph-red":
        case "enemy-roar":
        case "enemy-fireball":
        case "enemy-hit":
          break;
      }
    }

    this.enforceGodMode();
  }

  private unlockAudioIfInputActive(snap: InputSnapshot): void {
    const jp = snap.justPressed;
    if (
      jp.confirm ||
      jp.cancel ||
      jp.pause ||
      jp.triggerRight ||
      jp.triggerLeft ||
      jp.bumperLeft ||
      jp.bumperRight ||
      jp.actionPrimary ||
      jp.actionSecondary ||
      jp.actionTertiary
    ) {
      this.audio.unlock();
    }
  }

  private cycleWeaponWheelHover(delta: 1 | -1, fallbackWeapon: WeaponId): void {
    const cur = this.weaponWheelHovered ?? fallbackWeapon;
    const idx = Math.max(0, WEAPON_ORDER.indexOf(cur));
    const next = WEAPON_ORDER[(idx + delta + WEAPON_ORDER.length) % WEAPON_ORDER.length];
    if (next && next !== this.weaponWheelHovered) {
      this.weaponWheelHovered = next;
      this.audio.playUiMove();
    }
  }

  private buildGameplayFrameInput(
    snap: InputSnapshot,
    dtSec: number,
    guarded: boolean,
  ): FrameInput {
    const liveView = this.sim.getLiveView();
    const isInfantry = liveView.simMode === "infantry";
    const fireLatched = this.fireLatchUntilRelease;

    // 1. Weapon Wheel Hold (>= 180ms) vs Quick-Swap Tap (< 180ms) on actionTertiary (Y / Q)
    let weaponSwapJustPressed = false;
    let weaponWheelHeld = false;
    let weaponWheelSelect: WeaponId | null = null;

    if (isInfantry && !guarded) {
      if (snap.held.actionTertiary) {
        if (!this.actionTertiaryHeldPrev) {
          this.actionTertiaryHoldSec = 0;
        }
        this.actionTertiaryHoldSec += dtSec;
        this.actionTertiaryHeldPrev = true;
        if (this.actionTertiaryHoldSec >= WEAPON_WHEEL_HOLD_SEC) {
          weaponWheelHeld = true;
          if (this.weaponWheelHovered === null) {
            this.weaponWheelHovered = liveView.player.equippedWeapon;
          }
          const stickPick = selectWeaponFromStick(snap.aimX, snap.aimY);
          if (stickPick !== null && stickPick !== this.weaponWheelHovered) {
            this.weaponWheelHovered = stickPick;
            this.audio.playUiMove();
          } else if (snap.justPressed.dpadLeft || snap.justPressed.left) {
            this.cycleWeaponWheelHover(-1, liveView.player.equippedWeapon);
          } else if (snap.justPressed.dpadRight || snap.justPressed.right) {
            this.cycleWeaponWheelHover(1, liveView.player.equippedWeapon);
          }
        }
      } else if (this.actionTertiaryHeldPrev) {
        if (this.actionTertiaryHoldSec >= WEAPON_WHEEL_HOLD_SEC) {
          weaponWheelSelect = this.weaponWheelHovered;
          this.postResumeGuardFrames = 1;
          this.latchIfTriggerHeld();
          if (weaponWheelSelect !== null) {
            this.audio.playUiConfirm();
          }
        } else {
          weaponSwapJustPressed = true;
        }
        this.actionTertiaryHoldSec = 0;
        this.actionTertiaryHeldPrev = false;
        this.weaponWheelHovered = null;
      } else if (snap.justPressed.actionTertiary) {
        // Synthetic single-frame tap (justPressed without held)
        weaponSwapJustPressed = true;
      } else if (liveView.weaponWheelOpen) {
        // Wheel opened externally/via debug: allow D-pad/stick + confirm/cancel
        const stickPick = selectWeaponFromStick(snap.aimX, snap.aimY);
        if (stickPick !== null && stickPick !== this.weaponWheelHovered) {
          this.weaponWheelHovered = stickPick;
          this.audio.playUiMove();
        } else if (snap.justPressed.dpadLeft || snap.justPressed.left) {
          this.cycleWeaponWheelHover(-1, liveView.player.equippedWeapon);
        } else if (snap.justPressed.dpadRight || snap.justPressed.right) {
          this.cycleWeaponWheelHover(1, liveView.player.equippedWeapon);
        } else if (snap.justPressed.confirm) {
          weaponWheelSelect = this.weaponWheelHovered ?? liveView.player.equippedWeapon;
          this.weaponWheelHovered = null;
          this.postResumeGuardFrames = 1;
          this.latchIfTriggerHeld();
          this.audio.playUiConfirm();
        } else if (snap.justPressed.cancel && !snap.justPressed.pause) {
          this.sim.setWeaponWheelOpen(false);
          this.weaponWheelHovered = null;
          this.postResumeGuardFrames = 1;
          this.audio.playUiCancel();
        }
      }
    } else if (!isInfantry && !guarded && snap.justPressed.actionTertiary) {
      // In Atlan mode, actionTertiary can also trigger Rocket Punch / Finisher
      weaponSwapJustPressed = true;
    }

    const wheelActive = weaponWheelHeld || (liveView.weaponWheelOpen && weaponWheelSelect === null);

    // 2. Camera look (suppressed while Radial Weapon Wheel is open so stick chooses weapons)
    const stickYaw = wheelActive ? 0 : applyStickCurve(snap.aimX) * STICK_YAW_SPEED * dtSec;
    const stickPitch = wheelActive ? 0 : applyStickCurve(snap.aimY) * STICK_PITCH_SPEED * dtSec;

    const yawDelta = wheelActive ? 0 : this.pendingMouseYaw + stickYaw;
    const pitchDelta = wheelActive ? 0 : this.pendingMousePitch + stickPitch;
    this.pendingMouseYaw = 0;
    this.pendingMousePitch = 0;

    // 3. Direct D-Pad weapon class slots (1=Shotgun, 2=Railspike, 3=Plasma/Chainshot, 4=BFC)
    let directWeaponSlot: 0 | 1 | 2 | 3 | 4 = 0;
    if (!guarded && !wheelActive && isInfantry) {
      if (snap.justPressed.dpadUp) {
        directWeaponSlot = 1;
      } else if (snap.justPressed.dpadRight) {
        directWeaponSlot = 2;
      } else if (snap.justPressed.dpadDown) {
        directWeaponSlot = 3;
      } else if (snap.justPressed.dpadLeft) {
        directWeaponSlot = 4;
      }
    }

    // 4. Sentinel Shrine Proximity Interaction vs Weapon Variant Swap
    const nearShrine = isInfantry && liveView.shrineAvailable && liveView.shrineNearPlayer;
    const cancelInteract =
      !guarded && !wheelActive && snap.justPressed.cancel && !snap.justPressed.pause;
    const secondaryPressed = !guarded && !wheelActive && snap.justPressed.actionSecondary;
    const interactJustPressed = nearShrine && (cancelInteract || secondaryPressed);
    const variantSwitchJustPressed = secondaryPressed && !interactJustPressed;

    // 5. Shield Charge (LT + RT / RMB + LMB) takes precedence over weapon fire while blocking
    const shieldChargeJustPressed =
      !guarded &&
      !wheelActive &&
      !fireLatched &&
      snap.held.triggerLeft &&
      snap.justPressed.triggerRight;

    const out = this.scratchFrameInput;
    out.moveX = snap.moveX;
    out.moveY = snap.moveY;
    out.yawDelta = yawDelta;
    out.pitchDelta = pitchDelta;
    out.fireHeld =
      !fireLatched &&
      !guarded &&
      !wheelActive &&
      !shieldChargeJustPressed &&
      snap.held.triggerRight;
    out.fireJustPressed =
      !fireLatched &&
      !guarded &&
      !wheelActive &&
      !shieldChargeJustPressed &&
      snap.justPressed.triggerRight;
    out.blockHeld = !wheelActive && snap.held.triggerLeft;
    out.blockJustPressed = !guarded && !wheelActive && snap.justPressed.triggerLeft;
    out.shieldThrowJustPressed = !guarded && !wheelActive && snap.justPressed.bumperLeft;
    out.shieldChargeJustPressed = shieldChargeJustPressed;
    out.meleeJustPressed = !guarded && !wheelActive && snap.justPressed.bumperRight;
    out.jumpJustPressed = !guarded && !wheelActive && snap.justPressed.actionPrimary;
    out.weaponSwapJustPressed = weaponSwapJustPressed;
    out.weaponWheelHeld = weaponWheelHeld;
    out.weaponWheelSelect = weaponWheelSelect;
    out.variantSwitchJustPressed = variantSwitchJustPressed;
    out.directWeaponSlot = directWeaponSlot;
    out.interactJustPressed = interactJustPressed;
    return out;
  }

  private stepSimulationWithEvents(dtSec: number, frameInput: FrameInput): readonly SimEvent[] {
    const modeBefore = this.sim.getMode();
    this.sim.step(dtSec, frameInput);
    this.enforceGodMode();
    const events = this.sim.consumeEvents();
    this.handleSimEvents(events);
    if (modeBefore === "playing" && this.sim.getMode() === "shrine") {
      this.releasePointerLock();
      this.resetWeaponWheelHoldState();
      this.audio.playUiConfirm();
      this.syncMusicForLiveState();
    }
    return events;
  }

  private populateHudState(snapshot: SimSnapshot): HellbreakerHudRenderState {
    const state = this.scratchHudState;
    state.snapshot = snapshot;
    state.inputMode = this.getActiveInputMode();
    state.records = this.records;
    state.pointerLocked = this.isPointerLocked();
    state.muted = this.audio.isMuted();
    state.waveBannerText = this.waveBannerText;
    state.waveBannerTimer = this.waveBannerTimer;
    state.toastText = this.toastText;
    state.weaponWheelHovered = this.weaponWheelHovered;
    state.recentEvents = this.pendingHudEvents;
    state.loadingState = this.loadingState;
    return state;
  }

  private syncHudOnly(): void {
    if (this.disposed) {
      return;
    }
    this.pendingHudEvents.length = 0;
    this.hud.render(this.populateHudState(this.sim.getLiveView()));
  }

  private syncPresentation(dtSec: number, events: readonly SimEvent[]): void {
    if (this.disposed) {
      return;
    }
    const snapshot = this.sim.getLiveView();
    this.worldRenderer.setAnimationsEnabled(
      !this.frozen && !this.debugPanelPaused && snapshot.mode !== "paused",
    );
    this.worldRenderer.sync(snapshot, events, dtSec);
    this.audio.update(dtSec, snapshot);
    this.pendingHudEvents.length = 0;
    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      if (ev) {
        this.pendingHudEvents.push(ev);
      }
    }
    this.hud.render(this.populateHudState(snapshot));
    this.pendingHudEvents.length = 0;
  }

  public update(dtSeconds: number): void {
    if (this.disposed) {
      return;
    }

    const dtSec = Number.isFinite(dtSeconds) && dtSeconds > 0 ? Math.min(dtSeconds, 0.1) : 0;
    const snap = this.context.input.getSnapshot();

    // Release fire latch only once LMB / RT is released
    if (this.fireLatchUntilRelease && !snap.held.triggerRight) {
      this.fireLatchUntilRelease = false;
    }

    if (!snap.justPressed.pause) {
      this.suppressNextPauseToggle = false;
    }

    this.unlockAudioIfInputActive(snap);

    if (this.isLoading) {
      this.pendingMouseYaw = 0;
      this.pendingMousePitch = 0;
      if (snap.justPressed.cancel || snap.justPressed.pause) {
        this.triggerReturnToLauncher();
        return;
      }
      this.syncHudOnly();
      return;
    }

    // Drain background-loaded Tier-2 models within a strict 4 ms / 1-model budget during play
    // (or immediately while on Title, Paused, Shrine, Victory, or Defeat overlays)
    if (this.pendingTier2UpgradeIds.length > 0) {
      const isPlaying = this.sim.getMode() === "playing";
      this.flushPendingTier2Upgrades(
        isPlaying ? TIER2_PLAYING_FLUSH_BUDGET_MS : Number.POSITIVE_INFINITY,
        isPlaying ? 1 : Number.POSITIVE_INFINITY,
      );
    }
    if (!this.worldRenderer.areModelsReady()) {
      this.prioritizeNeededTier2Models(this.sim.getLiveView());
    }

    if (this.debugPanelPaused) {
      this.pendingMouseYaw = 0;
      this.pendingMousePitch = 0;
      this.syncHudOnly();
      return;
    }

    if (this.frozen) {
      this.pendingMouseYaw = 0;
      this.pendingMousePitch = 0;
      this.syncHudOnly();
      return;
    }

    // Decay ephemeral HUD banners during active play
    if (this.sim.getMode() === "playing") {
      if (this.waveBannerTimer > 0) {
        this.waveBannerTimer = Math.max(0, this.waveBannerTimer - dtSec);
        if (this.waveBannerTimer <= 0) {
          this.waveBannerText = null;
        }
      }
      if (this.toastTimer > 0) {
        this.toastTimer = Math.max(0, this.toastTimer - dtSec);
        if (this.toastTimer <= 0) {
          this.toastText = null;
        }
      }
    }

    const mode = this.sim.getMode();

    if (mode === "playing") {
      const guarded = this.postResumeGuardFrames > 0;
      if (guarded) {
        this.postResumeGuardFrames -= 1;
      }

      if (!guarded && snap.justPressed.pause && !this.suppressNextPauseToggle) {
        this.sim.setMode("paused");
        this.audio.setCombatActive(false);
        this.audio.setMusicState("title");
        this.audio.playUiCancel();
        this.releasePointerLock();
        this.pendingMouseYaw = 0;
        this.pendingMousePitch = 0;
        this.resetWeaponWheelHoldState();
        this.syncPresentation(0, EMPTY_EVENTS);
        return;
      }

      const frameInput = this.buildGameplayFrameInput(snap, dtSec, guarded);
      const events = this.stepSimulationWithEvents(dtSec, frameInput);
      this.syncPresentation(dtSec, events);
      return;
    }

    // Non-playing modes (Title, Paused, Shrine, Victory, Defeat)
    this.pendingMouseYaw = 0;
    this.pendingMousePitch = 0;
    this.resetWeaponWheelHoldState();

    // SharedInput maps Escape to both pause and cancel; suppress cancel too on the
    // pointer-lock-exit frame so Escape never immediately unpauses the game.
    const suppressedPauseEscape = this.suppressNextPauseToggle && snap.justPressed.pause;
    const pauseCancel =
      (mode === "paused" || mode === "shrine") &&
      snap.justPressed.pause &&
      !this.suppressNextPauseToggle;
    if (suppressedPauseEscape) {
      this.suppressNextPauseToggle = false;
    }

    const nav = this.scratchMenuNav;
    nav.up = snap.justPressed.up || snap.justPressed.dpadUp;
    nav.down = snap.justPressed.down || snap.justPressed.dpadDown;
    nav.left = snap.justPressed.left || snap.justPressed.dpadLeft;
    nav.right = snap.justPressed.right || snap.justPressed.dpadRight;
    nav.confirm = snap.justPressed.confirm;
    nav.cancel = (!suppressedPauseEscape && snap.justPressed.cancel) || pauseCancel;
    nav.tabLeft = snap.justPressed.bumperLeft;
    nav.tabRight = snap.justPressed.bumperRight;

    const navMoved = nav.up || nav.down || nav.left || nav.right || nav.tabLeft || nav.tabRight;
    const navHandled = this.hud.handleMenuNav(nav, mode);
    if (navHandled && navMoved) {
      this.audio.playUiMove();
    }

    if (this.returnedToLauncher) {
      return;
    }

    // Advance scenic title diorama orbit while on Title screen
    if (this.sim.getMode() === "title") {
      const events = this.stepSimulationWithEvents(dtSec, EMPTY_FRAME_INPUT);
      this.syncPresentation(dtSec, events);
      return;
    }

    this.syncPresentation(0, EMPTY_EVENTS);
  }

  public resize(width: number, height: number): void {
    if (this.disposed) {
      return;
    }
    this.hud.resize(width, height);
  }

  private getDebugState(): HellbreakerDebugState {
    const snap = this.sim.getSnapshot();
    const telemetry = this.worldRenderer.getTelemetry();
    return {
      mode: snap.mode,
      simMode: snap.simMode,
      biomeMood: snap.biomeMood,
      activeZone: snap.activeZone,
      zoneGate1Open: snap.zoneGate1Open,
      zoneGate2Open: snap.zoneGate2Open,
      inputMode: this.getActiveInputMode(),
      frozen: this.frozen,
      worldRevision: snap.worldRevision,
      wave: snap.wave,
      totalWaves: snap.totalWaves,
      enemiesRemaining: snap.enemiesRemaining,
      enemiesKilled: snap.enemiesKilled,
      parriesCount: snap.parriesCount,
      gloryStrikesCount: snap.gloryStrikesCount,
      score: snap.score,
      hp: snap.player.hp,
      maxHp: snap.player.maxHp,
      armor: snap.player.armor,
      maxArmor: snap.player.maxArmor,
      shells: snap.player.shells,
      equippedWeapon: snap.player.equippedWeapon,
      equippedMelee: snap.player.equippedMelee,
      equippedRune: snap.player.equippedRune,
      shieldState: snap.player.shieldState,
      shieldHp: snap.player.shieldHp,
      meleeCharges: snap.player.meleeCharges,
      gold: snap.currencies.gold,
      rubies: snap.currencies.rubies,
      wraithstones: snap.currencies.wraithstones,
      lifeSigils: snap.currencies.lifeSigils,
      bossActive: snap.boss.active,
      bossHp: snap.boss.hp,
      bossStagger: snap.boss.stagger,
      weaponWheelOpen: snap.weaponWheelOpen,
      shrineAvailable: snap.shrineAvailable,
      atlanActive: snap.atlan.active,
      playerPos: { x: snap.player.x, y: snap.player.y, z: snap.player.z },
      playerYaw: snap.player.yaw,
      playerPitch: snap.player.pitch,
      activeLights: telemetry.activeLights,
      modelsLoaded: telemetry.loadedModelCount,
      totalModels: this.worldRenderer.getTotalModelCount(),
      loading: this.isLoading,
      loadingProgress: Number((this.loadingState?.progress ?? 1).toFixed(2)),
      modelsReady:
        !this.isLoading &&
        this.worldRenderer.areModelsReady() &&
        this.pendingTier2UpgradeIds.length === 0,
      coldLoadMs: this.coldLoadMs,
      riggedEnemies: this.worldRenderer.getRiggedEnemyCount(),
      dioramaAnimated: this.worldRenderer.isTitleDioramaAnimated(),
      drawCalls: telemetry.drawCalls,
      activeTriangles: telemetry.activeTriangles,
      lastFrameMainThreadMs: telemetry.lastFrameMainThreadMs,
      decodedTextureMB: telemetry.decodedTextureMB,
      controlsGuideOpen: this.hud.isControlsGuideOpen(),
      slidersPanelOpen: this.hud.isSlidersPanelOpen(),
      pointerLocked: this.isPointerLocked(),
      muted: this.audio.isMuted(),
    };
  }

  private createDebugHandle(): GameDebugHandle {
    const resetRunAction = (startPlayingArg?: unknown): void => {
      const startPlaying = typeof startPlayingArg === "boolean" ? startPlayingArg : true;
      this.persistCurrentRun(this.sim.getMode() === "victory");
      this.hud.setControlsGuideOpen(false);
      this.hud.setSlidersPanelOpen(false);
      this.waveBannerText = null;
      this.waveBannerTimer = 0;
      this.toastText = null;
      this.toastTimer = 0;
      this.pendingMouseYaw = 0;
      this.pendingMousePitch = 0;
      this.resetWeaponWheelHoldState();
      this.sim.resetRun(startPlaying);
      this.syncMusicForLiveState();
      const events = this.sim.consumeEvents();
      this.handleSimEvents(events);
      this.syncPresentation(0, events);
    };

    const setModeAction = (rawMode: unknown): void => {
      if (!isGameMode(rawMode)) {
        return;
      }
      if (rawMode !== "playing") {
        this.releasePointerLock();
      }
      if (rawMode !== "paused") {
        this.hud.setControlsGuideOpen(false);
        this.hud.setSlidersPanelOpen(false);
      }
      this.sim.setMode(rawMode);
      this.syncMusicForLiveState();
      const events = this.sim.consumeEvents();
      this.handleSimEvents(events);
      this.syncPresentation(0, events);
    };

    const stepSimAction = (secondsArg?: unknown): void => {
      const dt =
        typeof secondsArg === "number" && Number.isFinite(secondsArg) && secondsArg > 0
          ? secondsArg
          : FIXED_STEP_SECONDS;
      const events = this.stepSimulationWithEvents(dt, EMPTY_FRAME_INPUT);
      this.syncPresentation(dt, events);
    };

    const forceOutcomeAction = (outcome: unknown): void => {
      if (outcome !== "victory" && outcome !== "defeat") {
        return;
      }
      this.sim.forceOutcome(outcome);
      const events = this.sim.consumeEvents();
      this.handleSimEvents(events);
      this.syncPresentation(0, events);
    };

    const equipRuneAction = (runeId: unknown): void => {
      if (!isShieldRuneId(runeId)) {
        return;
      }
      this.sim.equipRune(runeId);
      this.syncPresentation(0, EMPTY_EVENTS);
    };

    const setSlidersAction = (partial: unknown): DifficultySliders => {
      if (!partial || typeof partial !== "object" || Array.isArray(partial)) {
        return this.sim.getSnapshot().sliders;
      }
      const next = this.sim.setSliders(partial);
      saveDifficultySliders(next, this.storage);
      this.syncHudOnly();
      return next;
    };

    const openWeaponWheelAction = (openArg?: unknown): void => {
      const open = typeof openArg === "boolean" ? openArg : true;
      this.sim.setWeaponWheelOpen(open);
      this.weaponWheelHovered = open ? this.sim.getSnapshot().player.equippedWeapon : null;
      this.syncPresentation(0, EMPTY_EVENTS);
    };

    const startBossAction = (): void => {
      this.sim.startBossShowcase();
      this.sim.setPlayerPose(0, ZONE_3_BASIN_FLOOR_Y, -32.0, Math.PI, -0.04);
      this.sim.grantCurrencies(240, 3, 2, 2);
      // Land one reflected surge into the Vagary Champion so both Crimson HP & Violet Stagger bars are visibly active
      this.sim.spawnProjectile(
        "reflected-surge",
        0,
        ZONE_3_BASIN_FLOOR_Y + 2.0,
        -43.5,
        0,
        0,
        -28,
        180,
      );
      const events: SimEvent[] = [...this.sim.consumeEvents()];
      for (let i = 0; i < 4; i += 1) {
        events.push(...this.stepSimulationWithEvents(FIXED_STEP_SECONDS, EMPTY_FRAME_INPUT));
      }
      this.waveBannerText = null;
      this.waveBannerTimer = 0;
      this.toastText = null;
      this.toastTimer = 0;
      this.sim.resetVisualPhase();
      this.syncMusicForLiveState();
      this.syncPresentation(0, events);
    };

    const startAtlanAction = (): void => {
      this.sim.startAtlanShowcase();
      this.sim.setPlayerPose(0, ZONE_3_BASIN_FLOOR_Y, -34.0, Math.PI, -0.14);
      this.sim.grantCurrencies(320, 4, 2, 2);
      const punchInput: FrameInput = { ...EMPTY_FRAME_INPUT, fireJustPressed: true };
      const events: SimEvent[] = [
        ...this.sim.consumeEvents(),
        ...this.stepSimulationWithEvents(FIXED_STEP_SECONDS, punchInput),
      ];
      for (let i = 0; i < 4; i += 1) {
        events.push(...this.stepSimulationWithEvents(FIXED_STEP_SECONDS, EMPTY_FRAME_INPUT));
      }
      this.waveBannerText = null;
      this.waveBannerTimer = 0;
      this.toastText = null;
      this.toastTimer = 0;
      this.sim.resetVisualPhase();
      this.syncMusicForLiveState();
      this.syncPresentation(0, events);
    };

    const drivePerfBenchmarkAction = (dtArg?: unknown): Record<string, unknown> => {
      const dt = clamp(finiteNumber(dtArg, FIXED_STEP_SECONDS), 1 / 120, 0.1);
      let live = this.sim.getLiveView();
      if (live.mode !== "playing" || live.simMode !== "infantry" || !live.boss.active) {
        startBossAction();
        this.godMode = true;
        live = this.sim.getLiveView();
      }

      // Keep Boss Pit populated with Vagary Champion + 4 adds + active projectiles & acid pools
      if (live.enemiesRemaining < 5) {
        const idx = live.enemiesRemaining;
        const xOffset = idx % 2 === 0 ? -9.5 : 9.5;
        const zOffset = -37.5 - (idx % 3) * 2.5;
        this.sim.spawnEnemy(
          idx % 2 === 0 ? "imp-stalker" : "shield-soldier-energy",
          xOffset,
          zOffset,
          "advance",
        );
      }
      if (live.player.ammo.cells < 20) {
        this.sim.setPlayerVitals(live.player.maxHp, live.player.maxArmor, live.player.maxShells);
        this.sim.equipWeapon("combat-shotgun", true);
        this.sim.equipWeapon("accelerator", true);
      }

      const t = live.elapsedSec;
      const strafeX = Math.sin(t * 1.4) >= 0 ? 0.65 : -0.65;
      const phaseCycle = Math.floor(t * 2) % 6;
      const benchInput: FrameInput = {
        ...EMPTY_FRAME_INPUT,
        moveX: strafeX,
        fireHeld: phaseCycle !== 5,
        fireJustPressed: phaseCycle === 0,
        blockHeld: phaseCycle === 5,
        blockJustPressed: phaseCycle === 5,
      };
      const events = this.stepSimulationWithEvents(dt, benchInput);
      this.syncPresentation(dt, events);
      const after = this.sim.getLiveView();
      return {
        elapsedSec: after.elapsedSec,
        activeZone: after.activeZone,
        enemiesRemaining: after.enemiesRemaining,
        projectilesCount: after.projectiles.length,
        hazardsCount: after.hazards.length,
        activeLights: this.worldRenderer.getActiveLightCount(),
      };
    };

    return {
      gameId: GAME_ID,
      title: "Hellbreaker",
      controls: [
        {
          kind: "toggle",
          id: "freezeSim",
          label: "Freeze Simulation",
          get: () => this.frozen,
          set: (value: boolean) => {
            this.frozen = value;
            this.worldRenderer.setAnimationsEnabled(
              !this.frozen && !this.debugPanelPaused && this.sim.getMode() !== "paused",
            );
            this.syncHudOnly();
          },
        },
        {
          kind: "action",
          id: "stepFrame",
          label: "Step Frame (1/60s)",
          run: () => {
            stepSimAction(FIXED_STEP_SECONDS);
          },
        },
        {
          kind: "action",
          id: "resetRun",
          label: "Reset Run",
          run: () => {
            resetRunAction(true);
          },
        },
        {
          kind: "toggle",
          id: "godMode",
          label: "God Mode",
          get: () => this.godMode,
          set: (value: boolean) => {
            this.godMode = value;
            if (value) {
              this.enforceGodMode();
              this.syncHudOnly();
            }
          },
        },
      ],
      actions: {
        preloadModels: () => {
          void this.ensureAllModelsLoadedAndUpgraded().catch(() => {});
          return this.worldRenderer.getLoadedModelCount();
        },
        startRun: () => {
          resetRunAction(true);
        },
        retryWave: () => {
          this.retryWaveFlow();
        },
        setMode: setModeAction,
        setPaused: (paused: unknown) => {
          if (typeof paused === "boolean") {
            setModeAction(paused ? "paused" : "playing");
          }
        },
        resetRun: resetRunAction,
        setFreezeSim: (frozen: unknown) => {
          if (typeof frozen === "boolean") {
            this.frozen = frozen;
            this.syncHudOnly();
          }
        },
        stepSim: stepSimAction,
        setInputMode: (mode: unknown) => {
          if (mode === "gamepad" || mode === "xbox") {
            this.debugInputModeOverride = "gamepad";
          } else if (mode === "keyboard-mouse" || mode === "keyboard") {
            this.debugInputModeOverride = "keyboard-mouse";
          } else {
            this.debugInputModeOverride = null;
          }
          this.syncHudOnly();
        },
        setPlayerPose: (x: unknown, y: unknown, z: unknown, yaw?: unknown, pitch?: unknown) => {
          const cur = this.sim.getSnapshot().player;
          this.sim.setPlayerPose(
            finiteNumber(x, cur.x),
            finiteNumber(y, cur.y),
            finiteNumber(z, cur.z),
            finiteNumber(yaw, cur.yaw),
            finiteNumber(pitch, cur.pitch),
          );
          this.syncPresentation(0, EMPTY_EVENTS);
        },
        setPlayerVitals: (hp: unknown, armor?: unknown, shells?: unknown, shieldHp?: unknown) => {
          const cur = this.sim.getSnapshot().player;
          this.sim.setPlayerVitals(
            finiteNumber(hp, cur.hp),
            typeof armor === "number" && Number.isFinite(armor) ? armor : undefined,
            typeof shells === "number" && Number.isFinite(shells) ? shells : undefined,
            typeof shieldHp === "number" && Number.isFinite(shieldHp) ? shieldHp : undefined,
          );
          this.syncHudOnly();
        },
        equipWeapon: (weaponId: unknown, instant?: unknown) => {
          if (!isWeaponId(weaponId)) {
            return;
          }
          this.sim.equipWeapon(weaponId, typeof instant === "boolean" ? instant : true);
          this.syncPresentation(0, EMPTY_EVENTS);
        },
        equipMelee: (meleeId: unknown) => {
          if (!isMeleeWeaponId(meleeId)) {
            return;
          }
          this.sim.equipMelee(meleeId);
          this.syncPresentation(0, EMPTY_EVENTS);
        },
        equipRune: equipRuneAction,
        equipShieldRune: equipRuneAction,
        openWeaponWheel: openWeaponWheelAction,
        setWeaponWheelOpen: (open: unknown) => {
          if (typeof open === "boolean") {
            openWeaponWheelAction(open);
          }
        },
        openShrine: () => {
          if (this.sim.getMode() === "title") {
            this.sim.resetRun(true);
            this.sim.consumeEvents();
          }
          // Frame the glowing Sentinel Shrine altar cleanly behind the 3-card upgrade UI
          this.sim.setPlayerPose(
            SENTINEL_SHRINE_POS.x,
            0,
            SENTINEL_SHRINE_POS.z + 5.2,
            Math.PI,
            -0.05,
          );
          const opened = this.sim.openShrine();
          if (opened) {
            this.releasePointerLock();
            this.syncMusicForLiveState();
            this.syncPresentation(0, EMPTY_EVENTS);
          }
          return opened;
        },
        closeShrine: () => {
          this.closeShrineFlow();
        },
        buyUpgrade: (upgradeId: unknown) => {
          if (!isShrineUpgradeId(upgradeId)) {
            return false;
          }
          const ok = this.sim.buyShrineUpgrade(upgradeId);
          if (ok) {
            const events = this.sim.consumeEvents();
            this.handleSimEvents(events);
            this.syncPresentation(0, events);
          }
          return ok;
        },
        grantCurrencies: (
          gold: unknown,
          rubies: unknown,
          wraithstones: unknown,
          lifeSigils?: unknown,
        ) => {
          this.sim.grantCurrencies(
            finiteNumber(gold, 0),
            finiteNumber(rubies, 0),
            finiteNumber(wraithstones, 0),
            typeof lifeSigils === "number" && Number.isFinite(lifeSigils) ? lifeSigils : undefined,
          );
          this.syncHudOnly();
        },
        setSliders: setSlidersAction,
        setDifficultySliders: setSlidersAction,
        applyDifficultyPreset: (preset: unknown) => {
          if (!isNamedPresetId(preset)) {
            return this.sim.getSnapshot().sliders;
          }
          const next = this.sim.applyDifficultyPreset(preset);
          saveDifficultySliders(next, this.storage);
          this.syncHudOnly();
          return next;
        },
        spawnEnemy: (kind: unknown, x: unknown, z: unknown, aiState?: unknown) => {
          if (!isEnemyKind(kind)) {
            return -1;
          }
          const id = this.sim.spawnEnemy(
            kind,
            finiteNumber(x, 0),
            finiteNumber(z, -6),
            isEnemyAiState(aiState) ? aiState : "advance",
          );
          this.syncPresentation(0, EMPTY_EVENTS);
          return id;
        },
        spawnProjectile: (
          kind: unknown,
          x: unknown,
          y: unknown,
          z: unknown,
          vx: unknown,
          vy: unknown,
          vz: unknown,
        ) => {
          if (!isProjectileKind(kind)) {
            return -1;
          }
          const id = this.sim.spawnProjectile(
            kind,
            finiteNumber(x, 0),
            finiteNumber(y, 1.4),
            finiteNumber(z, 0),
            finiteNumber(vx, 0),
            finiteNumber(vy, 0),
            finiteNumber(vz, 0),
          );
          this.syncPresentation(0, EMPTY_EVENTS);
          return id;
        },
        spawnPickup: (kind: unknown, x: unknown, z: unknown, amount?: unknown) => {
          if (!isPickupKind(kind)) {
            return -1;
          }
          const cur = this.sim.getLiveView().player;
          const defaultX = cur.x + Math.sin(cur.yaw) * 3.5;
          const defaultZ = cur.z + Math.cos(cur.yaw) * 3.5;
          const cleanAmount =
            typeof amount === "number" && Number.isFinite(amount) && amount > 0
              ? amount
              : undefined;
          const id = this.sim.spawnPickupDebug(
            kind,
            finiteNumber(x, defaultX),
            finiteNumber(z, defaultZ),
            cleanAmount,
          );
          this.syncPresentation(0, EMPTY_EVENTS);
          return id;
        },
        spawnPickupShowcase: () => {
          resetRunAction(true);
          this.sim.clearEnemiesAndProjectiles();
          this.sim.clearPickups();
          // Pitch slightly downward (0.21 rad) from z=11.0 so both staggered rows sit cleanly
          // in the central viewport window, clear of both Shield Saw (bottom-left) & Shotgun (bottom-right)
          this.sim.setPlayerPose(0, 0, 11.0, Math.PI, 0.21);
          this.sim.consumeEvents();
          this.sim.setPlayerVitals(92, 36, 14, 150);
          this.sim.grantCurrencies(175, 2, 1, 2);
          // Front semicircular arc (5 common pickups, 5.1m-6.1m away — beyond 5.0m vacuum radius;
          // in Babylon LH with yaw=PI, +X is screen-left and -X is screen-right)
          this.sim.spawnPickupDebug("gold", 1.55, 5.8, 50);
          this.sim.spawnPickupDebug("universal-ammo", 0.35, 5.9, 35);
          this.sim.spawnPickupDebug("shells", -0.85, 5.95, 4);
          this.sim.spawnPickupDebug("armor", -2.05, 5.9, 15);
          this.sim.spawnPickupDebug("health", -3.25, 5.8, 25);
          // Rear staggered arc (4 rare pickups, 6.4m-6.78m away in the gaps between front pickups)
          this.sim.spawnPickupDebug("life-sigil", 1.15, 4.7, 1);
          this.sim.spawnPickupDebug("demonic-essence", -0.3, 4.6, 1);
          this.sim.spawnPickupDebug("wraithstone", -1.75, 4.6, 1);
          this.sim.spawnPickupDebug("ruby", -3.05, 4.95, 1);
          this.waveBannerText = null;
          this.waveBannerTimer = 0;
          this.toastText = null;
          this.toastTimer = 0;
          this.frozen = true;
          this.sim.resetVisualPhase();
          this.syncPresentation(0, EMPTY_EVENTS);
        },
        spawnAttackVfxShowcase: () => {
          resetRunAction(true);
          this.sim.clearEnemiesAndProjectiles();
          this.sim.clearPickups();
          this.sim.setPlayerPose(0, 0, 11.0, Math.PI, 0.03);
          this.sim.consumeEvents();
          this.sim.setPlayerVitals(92, 36, 14, 150);
          this.sim.grantCurrencies(175, 2, 1, 2);
          // Stage 3 live enemy windup telegraphs across wide non-overlapping courtyard lanes
          // (+X = screen-left, -X = screen-right, clear of Shield Saw & Combat Shotgun)
          this.sim.spawnEnemy("mancubus", 3.6, -0.2, "windup-red");
          this.sim.spawnEnemy("hell-knight", -0.6, 1.4, "windup-green");
          this.sim.spawnEnemy("imp-stalker", -5.4, 0.8, "windup-green");
          // Stage 4 layered mid-air enemy projectiles on 3/4 oblique crossing trajectories in the
          // open gaps between/above enemies so velocity-aligned wake tails & embers read cleanly
          this.sim.spawnProjectile("acid-glob", 5.4, 2.45, 4.9, -7.8, -1.8, 5.0);
          this.sim.spawnProjectile("red-fire", 1.7, 2.55, 4.5, -8.5, -1.2, 5.5);
          this.sim.spawnProjectile("plasma-enemy", -2.2, 2.7, 4.3, 8.0, -1.0, 5.5);
          this.sim.spawnProjectile("green-surge", -5.6, 1.95, 4.8, 9.2, -0.5, 5.2);
          // Step 2 frames so wake trails and converging telegraph phases advance cleanly
          for (let i = 0; i < 2; i += 1) {
            const stepEvents = this.stepSimulationWithEvents(FIXED_STEP_SECONDS, EMPTY_FRAME_INPUT);
            this.syncPresentation(FIXED_STEP_SECONDS, stepEvents);
          }
          // Emit deterministic showcase cast, floor impact & melee slam VFX events on open sightlines
          this.sim.emitShowcaseEvent({
            kind: "enemy-fireball",
            position: { x: 3.1, y: 2.1, z: 0.9 },
            pan: -0.35,
            isGreen: false,
            projectileKind: "red-fire",
            enemyKind: "mancubus",
          });
          this.sim.emitShowcaseEvent({
            kind: "projectile-impact",
            projectileKind: "red-fire",
            position: { x: -2.8, y: 0.35, z: 3.4 },
            hitType: "floor",
            pan: 0.28,
          });
          this.sim.emitShowcaseEvent({
            kind: "enemy-melee-attack",
            enemyKind: "hell-knight",
            position: { x: -0.6, y: 0.2, z: 2.4 },
            isGreen: true,
            hit: false,
            pan: 0,
          });
          const showcaseEvents = this.sim.consumeEvents();
          this.handleSimEvents(showcaseEvents);
          this.waveBannerText = null;
          this.waveBannerTimer = 0;
          this.toastText = null;
          this.toastTimer = 0;
          this.frozen = true;
          this.syncPresentation(0.05, showcaseEvents);
        },
        clearEnemiesAndProjectiles: () => {
          this.sim.clearEnemiesAndProjectiles();
          this.syncPresentation(0, EMPTY_EVENTS);
        },
        triggerParryShowcase: () => {
          this.sim.triggerParryShowcase();
          const events = this.sim.consumeEvents();
          this.handleSimEvents(events);
          this.syncPresentation(FIXED_STEP_SECONDS, events);
        },
        spawnCombatShowcase: () => {
          resetRunAction(true);
          this.sim.clearEnemiesAndProjectiles();
          this.sim.setPlayerPose(0, 0, 10.5, Math.PI, 0.04);
          this.sim.setPlayerVitals(88, 32, 12, 150);
          this.sim.grantCurrencies(175, 2, 1, 2);
          // Frame Hell Knight, Plasma Shield Soldier & flanking Imp Stalkers before the Hell Rift
          this.sim.spawnEnemy("hell-knight", 2.4, -1.5, "advance");
          this.sim.spawnEnemy("shield-soldier-energy", -3.4, -2.2, "advance");
          this.sim.spawnEnemy("imp-stalker", -5.4, -5.5, "windup-green");
          this.sim.spawnEnemy("imp-stalker", 5.2, -6.0, "windup-red");
          // Mid-air orthogonal projectiles (Green Hell Surge + Red Hell Fire)
          this.sim.spawnProjectile("green-surge", -2.5, 1.55, 2.5, 0.9, 0, 5.2);
          this.sim.spawnProjectile("red-fire", 3.4, 1.5, 1.8, -1.0, 0, 5.4);
          this.waveBannerText = null;
          this.waveBannerTimer = 0;
          this.toastText = null;
          this.toastTimer = 0;
          this.sim.resetVisualPhase();
          this.syncPresentation(0, EMPTY_EVENTS);
        },
        spawnSuperheatShowcase: () => {
          resetRunAction(true);
          this.sim.clearEnemiesAndProjectiles();
          this.sim.setPlayerPose(0, 0, 9.5, Math.PI, 0.02);
          this.sim.setPlayerVitals(92, 30, 12, 150);
          this.sim.grantCurrencies(210, 2, 1, 2);
          const knightId = this.sim.spawnEnemy("hell-knight", 0, 1.5, "advance");
          const soldierId = this.sim.spawnEnemy("shield-soldier-metal", -3.4, 4.6, "advance");
          this.sim.spawnEnemy("imp-stalker", 4.4, -1.8, "advance");
          // Embed spinning Shield Saw into Hell Knight first, then heat its metal armor white-hot
          const throwInput: FrameInput = {
            ...EMPTY_FRAME_INPUT,
            shieldThrowJustPressed: true,
          };
          const events: SimEvent[] = [
            ...this.stepSimulationWithEvents(FIXED_STEP_SECONDS, throwInput),
          ];
          for (let i = 0; i < 12; i += 1) {
            events.push(...this.stepSimulationWithEvents(FIXED_STEP_SECONDS, EMPTY_FRAME_INPUT));
            if (this.sim.getSnapshot().thrownShield.embeddedEnemyId !== null) {
              break;
            }
          }
          if (knightId > 0) {
            this.sim.superheatEnemy(knightId);
          }
          if (soldierId > 0) {
            this.sim.dazeEnemy(soldierId);
          }
          events.push(...this.sim.consumeEvents());
          this.waveBannerText = null;
          this.waveBannerTimer = 0;
          this.toastText = null;
          this.toastTimer = 0;
          this.sim.resetVisualPhase();
          this.syncPresentation(FIXED_STEP_SECONDS, events);
        },
        spawnIncomingParryOrb: () => {
          const p = this.sim.getSnapshot().player;
          const dirX = Math.sin(p.yaw);
          const dirZ = Math.cos(p.yaw);
          const dist = 2.4;
          const id = this.sim.spawnProjectile(
            "green-surge",
            p.x + dirX * dist,
            p.y + 1.45,
            p.z + dirZ * dist,
            -dirX * 14,
            0,
            -dirZ * 14,
          );
          this.syncPresentation(0, EMPTY_EVENTS);
          return id;
        },
        triggerShieldBlock: () => {
          const blockInput: FrameInput = {
            ...EMPTY_FRAME_INPUT,
            blockJustPressed: true,
            blockHeld: true,
          };
          const events = this.stepSimulationWithEvents(0.06, blockInput);
          this.syncPresentation(0.06, events);
        },
        triggerShieldThrow: () => {
          const throwInput: FrameInput = {
            ...EMPTY_FRAME_INPUT,
            shieldThrowJustPressed: true,
          };
          const events: SimEvent[] = [
            ...this.stepSimulationWithEvents(FIXED_STEP_SECONDS, throwInput),
          ];
          for (let i = 0; i < 12; i += 1) {
            events.push(...this.stepSimulationWithEvents(FIXED_STEP_SECONDS, EMPTY_FRAME_INPUT));
            if (this.sim.getSnapshot().thrownShield.embeddedEnemyId !== null) {
              break;
            }
          }
          this.syncPresentation(FIXED_STEP_SECONDS, events);
        },
        triggerShieldCharge: () => {
          this.sim.triggerShieldCharge();
          const events = this.sim.consumeEvents();
          this.handleSimEvents(events);
          this.syncPresentation(FIXED_STEP_SECONDS, events);
        },
        triggerGloryStrike: () => {
          const executed = this.sim.triggerGloryStrike();
          const events = this.sim.consumeEvents();
          this.handleSimEvents(events);
          this.syncPresentation(FIXED_STEP_SECONDS, events);
          return executed;
        },
        triggerMelee: () => {
          const meleeInput: FrameInput = {
            ...EMPTY_FRAME_INPUT,
            meleeJustPressed: true,
          };
          const events = this.stepSimulationWithEvents(FIXED_STEP_SECONDS, meleeInput);
          this.syncPresentation(FIXED_STEP_SECONDS, events);
        },
        superheatEnemy: (enemyId: unknown) => {
          if (typeof enemyId !== "number" || !Number.isFinite(enemyId)) {
            return;
          }
          this.sim.superheatEnemy(enemyId);
          const events = this.sim.consumeEvents();
          this.handleSimEvents(events);
          this.syncPresentation(0, events);
        },
        dazeEnemy: (enemyId: unknown) => {
          if (typeof enemyId !== "number" || !Number.isFinite(enemyId)) {
            return;
          }
          this.sim.dazeEnemy(enemyId);
          this.syncPresentation(0, EMPTY_EVENTS);
        },
        startLeaderWave: () => {
          this.sim.startLeaderWave();
          const events = this.sim.consumeEvents();
          this.handleSimEvents(events);
          this.syncMusicForLiveState();
          this.syncPresentation(0, events);
        },
        startBossShowcase: startBossAction,
        startBossFight: startBossAction,
        startAtlanShowcase: startAtlanAction,
        startAtlanClimax: startAtlanAction,
        goToZone: (zone: unknown) => {
          if (!isSiegeZoneId(zone)) {
            return;
          }
          this.sim.goToZone(zone);
          const events = this.sim.consumeEvents();
          this.handleSimEvents(events);
          this.syncMusicForLiveState();
          this.syncPresentation(0, events);
        },
        breachGate1: () => {
          const breached = this.sim.breachGate1();
          const events = this.sim.consumeEvents();
          this.handleSimEvents(events);
          this.syncMusicForLiveState();
          this.syncPresentation(0, events);
          return breached;
        },
        drivePerfBenchmark: drivePerfBenchmarkAction,
        forceWave: (wave: unknown) => {
          this.sim.forceWave(finiteNumber(wave, 1));
          const events = this.sim.consumeEvents();
          this.handleSimEvents(events);
          this.syncMusicForLiveState();
          this.syncPresentation(0, events);
        },
        forceOutcome: forceOutcomeAction,
        forceVictory: () => {
          forceOutcomeAction("victory");
        },
        forceDefeat: () => {
          forceOutcomeAction("defeat");
        },
        setControlsGuideOpen: (open: unknown) => {
          if (typeof open === "boolean") {
            this.hud.setControlsGuideOpen(open);
            this.syncHudOnly();
          }
        },
        setSlidersPanelOpen: (open: unknown) => {
          if (typeof open === "boolean") {
            this.hud.setSlidersPanelOpen(open);
            this.syncHudOnly();
          }
        },
        clearBannerAndToast: () => {
          this.waveBannerText = null;
          this.waveBannerTimer = 0;
          this.toastText = null;
          this.toastTimer = 0;
          this.syncHudOnly();
        },
        resetVisualPhase: () => {
          this.sim.resetVisualPhase();
          this.syncPresentation(0, EMPTY_EVENTS);
          this.worldRenderer.resetAnimationPhases();
        },
        returnToLauncher: () => {
          this.triggerReturnToLauncher();
        },
      },
      onPanelOpenChange: (open: boolean) => {
        this.debugPanelPaused = open;
        this.worldRenderer.setAnimationsEnabled(
          !this.frozen && !this.debugPanelPaused && this.sim.getMode() !== "paused",
        );
        this.audio.setSuspended(open);
        if (open) {
          this.releasePointerLock();
        }
        this.syncHudOnly();
      },
      getState: () => this.getDebugState(),
    };
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.cancelPendingYieldFrame();
    this.isLoading = false;
    this.loadingState = null;
    this.pendingTier2UpgradeIds.length = 0;
    this.camera.layerMask = 0x0fffffff;
    this.scene.shadowsEnabled = true;
    this.debugPanelPaused = false;
    this.frozen = false;
    this.worldRenderer.setAnimationsEnabled(true);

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
    this.container.style.cursor = "default";

    this.audio.dispose();
    this.hud.dispose();
    this.worldRenderer.dispose();
    this.camera.dispose();
  }
}
