import { appendInlineHintElements } from "./xboxIcons.ts";

export type LoadingInputMode = "xbox" | "gamepad" | "keyboard-mouse";

export interface BabylonLoadingState {
  readonly active: boolean;
  /** Clamped to [0, 1] by BabylonLoadingOverlay. */
  readonly progress: number;
  readonly stageLabel: string;
  readonly detailLabel: string;
}

export interface BabylonLoadingTheme {
  readonly background: string;
  readonly cardBackground: string;
  readonly cardBorder: string;
  readonly accentColor: string;
  readonly barGradient: string;
  readonly titleColor: string;
  readonly eyebrowColor: string;
  readonly subtitleColor: string;
  readonly stageColor: string;
  readonly detailColor: string;
  readonly keycapBg: string;
  readonly keycapBorder: string;
  readonly titleShadow?: string;
  readonly fontFamily?: string;
  readonly titleFontFamily?: string;
  /** Defaults to 90 (above all game HUD layers z-index 2..50). */
  readonly zIndex?: number;
}

export interface BabylonLoadingOverlayOptions {
  readonly gameId: string;
  readonly title: string;
  readonly eyebrow: string;
  readonly subtitle?: string;
  /** Defaults to "Return to Launcher". */
  readonly cancelLabel?: string;
  /** Defaults to "INITIALIZING". */
  readonly initialStage?: string;
  /** Defaults to "Preparing 3D scene...". */
  readonly initialDetail?: string;
  readonly theme: BabylonLoadingTheme;
  /** Defaults to 1280. */
  readonly initialWidth?: number;
  /** Defaults to 720. */
  readonly initialHeight?: number;
  /** Defaults to true. */
  readonly visibleInitially?: boolean;
}

export interface SceneEngineLike {
  getEngine(): {
    getRenderingCanvas(): unknown;
  };
}

export interface SceneRenderMuteTarget {
  shadowsEnabled: boolean;
  postProcessesEnabled?: boolean;
}

export interface CameraLayerMaskTarget {
  layerMask: number;
}

export interface SceneRenderMuteHandle {
  isMuted(): boolean;
  restore(): void;
}

export interface FrameYielderOptions {
  readonly customYieldFrame?: () => Promise<void>;
}

export interface FrameYielder {
  yieldFrame(): Promise<void>;
  cancel(): void;
  isCancelled(): boolean;
}

export interface ConcurrentQueueOptions<T> {
  /** Maximum concurrent in-flight workers. Defaults to 6, clamped to >= 1. */
  readonly concurrency?: number;
  /** Count of items already loaded before this queue started (for progress reporting). Defaults to 0. */
  readonly alreadyLoaded?: number;
  /** Total item denominator for progress callbacks. Defaults to alreadyLoaded + unique items. */
  readonly totalCount?: number;
  /** External cancellation predicate (e.g., disposed or scene.isDisposed). */
  readonly isInactive?: () => boolean;
  /** Optional frame yield called between items pulled by a worker. */
  readonly yieldFrame?: () => Promise<void>;
  /** Fired after each item settles (when still active). */
  readonly onItemLoaded?: (loaded: number, total: number, item: T, ok: boolean) => void;
}

export interface ConcurrentQueueHandle<T> {
  /** Resolves true if queue finished normally, false if cancelled/inactive. */
  readonly promise: Promise<boolean>;
  /** Moves a still-queued item to the front of the pending queue. Returns true if moved. */
  prioritize(item: T): boolean;
  /** Cancels pending work cleanly (in-flight workers exit without pulling more items). */
  cancel(): void;
  isDone(): boolean;
}

interface Vec3MutableLike {
  x: number;
  y: number;
  z: number;
}

interface QuaternionMutableLike {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface ShaderWarmupCameraLike {
  fov: number;
  readonly position: Vec3MutableLike;
  readonly rotation: Vec3MutableLike;
  rotationQuaternion?: QuaternionMutableLike | null;
  readonly upVector?: Vec3MutableLike;
}

export interface ShaderWarmupSceneLike {
  render(): void;
}

export interface WideFovWarmupPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly roll?: number;
  readonly fov?: number;
}

export interface WideFovShaderWarmupOptions {
  readonly warmupFov?: number;
  readonly poses?: readonly WideFovWarmupPose[];
  readonly onAfterRestore?: () => void;
  readonly renderRestoredFrame?: boolean;
  readonly isCancelled?: () => boolean;
}

export interface LoadingInputReaderLike {
  getLastActiveBinding?(): { readonly kind: string } | null | undefined;
  getSnapshot(): { readonly gamepadConnected: boolean };
}

export interface StartupSessionInputLike extends LoadingInputReaderLike {
  getSnapshot(): {
    readonly gamepadConnected: boolean;
    readonly justPressed: {
      readonly cancel: boolean;
      readonly pause: boolean;
    };
  };
}

interface StartupSessionCancelableLike {
  cancel(): void;
}

interface StartupSessionTickOptions {
  readonly debugPaused?: boolean;
  readonly debugInputModeOverride?: LoadingInputMode | null;
  readonly onCancel: () => void;
}

export interface BabylonStartupSessionOptions {
  readonly scene: SceneEngineLike & SceneRenderMuteTarget & { readonly isDisposed?: boolean };
  readonly container?: HTMLElement | null;
  readonly overlay?: BabylonLoadingOverlayOptions;
  readonly progressiveLoading?: boolean;
  readonly yieldFrame?: () => Promise<void>;
  readonly isContextCancelled?: () => boolean;
  readonly camera?: CameraLayerMaskTarget | null;
  readonly postLoadGuardFrames?: number;
  readonly mountStartMs?: number;
}

export interface BabylonStartupSession {
  readonly progressive: boolean;
  readonly yielder: FrameYielder;
  readonly overlay: BabylonLoadingOverlay | null;
  isLoading(): boolean;
  isCancelled(): boolean;
  getProgress(): number;
  getColdLoadMs(): number | null;
  setProgress(progress: number, stageLabel: string, detailLabel: string): void;
  mute(camera?: CameraLayerMaskTarget | null): SceneRenderMuteHandle | null;
  restoreRenderMute(): void;
  trackQueue(handle: StartupSessionCancelableLike | null): void;
  untrackQueue(handle: StartupSessionCancelableLike | null): void;
  finish(): void;
  abort(): void;
  tickLoading(input: StartupSessionInputLike, options: StartupSessionTickOptions): boolean;
  consumePostLoadGuard(): boolean;
  resize(width: number, height: number): void;
  dispose(): void;
}

interface GlobalPerfContainer {
  readonly performance?: {
    readonly now?: () => number;
  };
}

interface GlobalFrameScheduler {
  readonly requestAnimationFrame?: (callback: FrameRequestCallback) => number;
  readonly cancelAnimationFrame?: (handle: number) => void;
}

const LOGICAL_WIDTH = 1280;
const LOGICAL_HEIGHT = 720;
const DEFAULT_CONCURRENCY = 6;
const DEFAULT_Z_INDEX = 90;
const DEFAULT_FONT_FAMILY = '"Segoe UI", system-ui, -apple-system, sans-serif';
const MIN_STAGE_SCALE = 0.25;
const DEFAULT_WARMUP_FOV = 1.55;
const DEFAULT_POST_LOAD_GUARD_FRAMES = 2;

export function nowPerfMs(): number {
  const perf = (globalThis as GlobalPerfContainer).performance;
  if (typeof perf?.now === "function") {
    return perf.now();
  }
  return Date.now();
}

export function shouldUseProgressiveLoading(scene: SceneEngineLike, explicit?: boolean): boolean {
  if (explicit !== undefined) {
    return explicit;
  }
  return Boolean(scene.getEngine().getRenderingCanvas());
}

export function createFrameYielder(options?: FrameYielderOptions): FrameYielder {
  const customYieldFrame = options?.customYieldFrame;
  let cancelled = false;
  const pendingCancels = new Set<() => void>();

  return {
    yieldFrame(): Promise<void> {
      if (cancelled) {
        return Promise.resolve();
      }
      if (customYieldFrame) {
        return new Promise<void>((resolve, reject) => {
          let settled = false;
          const finish = (): void => {
            if (settled) {
              return;
            }
            settled = true;
            pendingCancels.delete(cancelWaiter);
            resolve();
          };
          const cancelWaiter = (): void => {
            finish();
          };
          pendingCancels.add(cancelWaiter);
          let customPromise: Promise<void>;
          try {
            customPromise = customYieldFrame();
          } catch (error) {
            settled = true;
            pendingCancels.delete(cancelWaiter);
            reject(error instanceof Error ? error : new Error(String(error)));
            return;
          }
          customPromise.then(finish, (error: unknown) => {
            if (settled) {
              return;
            }
            settled = true;
            pendingCancels.delete(cancelWaiter);
            reject(error instanceof Error ? error : new Error(String(error)));
          });
        });
      }

      const scheduler = globalThis as GlobalFrameScheduler;
      const raf = scheduler.requestAnimationFrame;
      const cancelRaf = scheduler.cancelAnimationFrame;

      return new Promise<void>((resolve) => {
        let settled = false;
        let rafId: number | null = null;
        let timerId: ReturnType<typeof setTimeout> | null = null;

        const finish = (): void => {
          if (settled) {
            return;
          }
          settled = true;
          rafId = null;
          timerId = null;
          pendingCancels.delete(cancelWaiter);
          resolve();
        };

        const cancelWaiter = (): void => {
          if (settled) {
            return;
          }
          settled = true;
          if (rafId !== null && typeof cancelRaf === "function") {
            cancelRaf(rafId);
          }
          if (timerId !== null) {
            clearTimeout(timerId);
          }
          rafId = null;
          timerId = null;
          pendingCancels.delete(cancelWaiter);
          resolve();
        };

        pendingCancels.add(cancelWaiter);
        if (typeof raf === "function") {
          rafId = raf(() => {
            finish();
          });
        } else {
          timerId = setTimeout(finish, 0);
        }
      });
    },

    cancel(): void {
      if (cancelled) {
        return;
      }
      cancelled = true;
      const waiters = Array.from(pendingCancels);
      pendingCancels.clear();
      for (const cancelWaiter of waiters) {
        cancelWaiter();
      }
    },

    isCancelled(): boolean {
      return cancelled;
    },
  };
}

export function muteSceneForLoading(
  scene: SceneRenderMuteTarget,
  camera?: CameraLayerMaskTarget | null,
): SceneRenderMuteHandle {
  const prevShadows = scene.shadowsEnabled;
  const hasPostProcesses = typeof scene.postProcessesEnabled === "boolean";
  const prevPostProcesses = scene.postProcessesEnabled === true;
  const prevLayerMask = camera ? camera.layerMask : null;

  scene.shadowsEnabled = false;
  if (hasPostProcesses) {
    scene.postProcessesEnabled = false;
  }
  if (camera) {
    camera.layerMask = 0;
  }

  let muted = true;

  return {
    isMuted(): boolean {
      return muted;
    },
    restore(): void {
      if (!muted) {
        return;
      }
      muted = false;
      scene.shadowsEnabled = prevShadows;
      if (hasPostProcesses) {
        scene.postProcessesEnabled = prevPostProcesses;
      }
      if (camera && prevLayerMask !== null) {
        camera.layerMask = prevLayerMask;
      }
    },
  };
}

export function runConcurrentQueue<T>(
  items: readonly T[],
  loadItem: (item: T) => Promise<boolean>,
  options?: ConcurrentQueueOptions<T>,
): ConcurrentQueueHandle<T> {
  const pending: T[] = [];
  const seen = new Set<T>();
  for (const item of items) {
    if (!seen.has(item)) {
      seen.add(item);
      pending.push(item);
    }
  }

  const rawConcurrency = options?.concurrency;
  const concurrency = Math.max(
    1,
    Math.floor(
      typeof rawConcurrency === "number" && Number.isFinite(rawConcurrency)
        ? rawConcurrency
        : DEFAULT_CONCURRENCY,
    ),
  );

  const rawAlreadyLoaded = options?.alreadyLoaded;
  const alreadyLoaded =
    typeof rawAlreadyLoaded === "number" && Number.isFinite(rawAlreadyLoaded)
      ? Math.max(0, Math.floor(rawAlreadyLoaded))
      : 0;

  const rawTotal = options?.totalCount;
  const total =
    typeof rawTotal === "number" && Number.isFinite(rawTotal)
      ? Math.max(0, Math.floor(rawTotal))
      : alreadyLoaded + pending.length;

  let loaded = alreadyLoaded;
  let cancelled = false;
  let done = false;

  const isStopped = (): boolean => cancelled || options?.isInactive?.() === true;

  if (pending.length === 0) {
    done = true;
    const completed = !isStopped();
    return {
      promise: Promise.resolve(completed),
      prioritize(): boolean {
        return false;
      },
      cancel(): void {
        cancelled = true;
      },
      isDone(): boolean {
        return true;
      },
    };
  }

  const runWorker = async (): Promise<void> => {
    while (!isStopped() && pending.length > 0) {
      const item = pending.shift();
      if (item === undefined) {
        return;
      }
      let ok: boolean;
      try {
        ok = await loadItem(item);
      } catch {
        ok = false;
      }
      if (isStopped()) {
        return;
      }
      loaded += 1;
      options?.onItemLoaded?.(loaded, total, item, ok);
      if (options?.yieldFrame && pending.length > 0 && !isStopped()) {
        try {
          await options.yieldFrame();
        } catch {
          // Ignore yield errors; loop check handles cancellation.
        }
        if (isStopped()) {
          return;
        }
      }
    }
  };

  const workerCount = Math.min(concurrency, pending.length);
  const workers: Promise<void>[] = [];
  for (let i = 0; i < workerCount; i += 1) {
    workers.push(runWorker());
  }

  const promise = Promise.all(workers).then(() => {
    done = true;
    return !isStopped();
  });

  return {
    promise,
    prioritize(item: T): boolean {
      if (done || cancelled) {
        return false;
      }
      const index = pending.indexOf(item);
      if (index < 0) {
        return false;
      }
      if (index > 0) {
        pending.splice(index, 1);
        pending.unshift(item);
      }
      return true;
    },
    cancel(): void {
      cancelled = true;
      pending.length = 0;
    },
    isDone(): boolean {
      return done;
    },
  };
}

function sanitizeLoadingGameId(rawGameId: string): string {
  const sanitized = rawGameId.toLowerCase().replace(/[^a-z0-9-]/g, "");
  return sanitized.length > 0 ? sanitized : "game";
}

function clampProgress(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

function formatScaleX(clamped: number): string {
  return String(Math.round(clamped * 10000) / 10000);
}

function computeStageScale(fittedWidth: number, fittedHeight: number): string {
  const safeW = Number.isFinite(fittedWidth) && fittedWidth > 0 ? fittedWidth : LOGICAL_WIDTH;
  const safeH = Number.isFinite(fittedHeight) && fittedHeight > 0 ? fittedHeight : LOGICAL_HEIGHT;
  const scale = Math.max(MIN_STAGE_SCALE, Math.min(safeW / LOGICAL_WIDTH, safeH / LOGICAL_HEIGHT));
  return String(scale);
}

function buildOverlayCss(
  scopeAttrValue: string,
  theme: BabylonLoadingTheme,
  zIndex: number,
): string {
  const fontFamily = theme.fontFamily ?? DEFAULT_FONT_FAMILY;
  const titleFontFamily = theme.titleFontFamily ?? fontFamily;
  const titleShadow = theme.titleShadow ?? "0 4px 20px rgba(0, 0, 0, 0.5)";
  const scope = `.bl-loading-overlay[data-loading-game-id="${scopeAttrValue}"]`;

  return [
    `${scope} {`,
    `  position: fixed;`,
    `  inset: 0;`,
    `  z-index: ${String(zIndex)};`,
    `  background: ${theme.background};`,
    `  display: flex;`,
    `  align-items: center;`,
    `  justify-content: center;`,
    `  pointer-events: auto;`,
    `  user-select: none;`,
    `  font-family: ${fontFamily};`,
    `  overflow: hidden;`,
    `}`,
    `${scope} .bl-loading-stage {`,
    `  width: ${String(LOGICAL_WIDTH)}px;`,
    `  height: ${String(LOGICAL_HEIGHT)}px;`,
    `  flex-shrink: 0;`,
    `  transform-origin: center center;`,
    `  display: flex;`,
    `  align-items: center;`,
    `  justify-content: center;`,
    `  padding: 48px;`,
    `  box-sizing: border-box;`,
    `}`,
    `${scope} .bl-loading-card {`,
    `  width: 840px;`,
    `  max-width: 100%;`,
    `  padding: 44px 52px 36px;`,
    `  border-radius: 18px;`,
    `  background: ${theme.cardBackground};`,
    `  border: 2px solid ${theme.cardBorder};`,
    `  border-top: 4px solid ${theme.accentColor};`,
    `  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.06);`,
    `  display: flex;`,
    `  flex-direction: column;`,
    `  align-items: center;`,
    `  text-align: center;`,
    `  box-sizing: border-box;`,
    `}`,
    `${scope} .bl-loading-eyebrow {`,
    `  font-size: 15px;`,
    `  font-weight: 800;`,
    `  letter-spacing: 0.22em;`,
    `  text-transform: uppercase;`,
    `  color: ${theme.eyebrowColor};`,
    `  margin-bottom: 12px;`,
    `}`,
    `${scope} .bl-loading-title {`,
    `  font-family: ${titleFontFamily};`,
    `  font-size: 46px;`,
    `  font-weight: 900;`,
    `  letter-spacing: 0.05em;`,
    `  line-height: 1.06;`,
    `  text-transform: uppercase;`,
    `  color: ${theme.titleColor};`,
    `  text-shadow: ${titleShadow};`,
    `  margin: 0;`,
    `}`,
    `${scope} .bl-loading-subtitle {`,
    `  font-size: 19px;`,
    `  font-weight: 600;`,
    `  letter-spacing: 0.04em;`,
    `  color: ${theme.subtitleColor};`,
    `  margin-top: 12px;`,
    `}`,
    `${scope} .bl-loading-progress-wrap {`,
    `  width: 100%;`,
    `  margin-top: 34px;`,
    `}`,
    `${scope} .bl-loading-meta {`,
    `  display: flex;`,
    `  align-items: baseline;`,
    `  justify-content: space-between;`,
    `  gap: 16px;`,
    `  margin-bottom: 12px;`,
    `}`,
    `${scope} .bl-loading-stage-label {`,
    `  font-size: 18px;`,
    `  font-weight: 800;`,
    `  letter-spacing: 0.14em;`,
    `  text-transform: uppercase;`,
    `  color: ${theme.stageColor};`,
    `  text-align: left;`,
    `}`,
    `${scope} .bl-loading-pct {`,
    `  font-size: 22px;`,
    `  font-weight: 900;`,
    `  font-variant-numeric: tabular-nums;`,
    `  color: ${theme.accentColor};`,
    `  text-align: right;`,
    `  min-width: 68px;`,
    `}`,
    `${scope} .bl-loading-track {`,
    `  width: 100%;`,
    `  height: 16px;`,
    `  border-radius: 999px;`,
    `  background: rgba(255, 255, 255, 0.09);`,
    `  border: 1px solid rgba(255, 255, 255, 0.12);`,
    `  overflow: hidden;`,
    `  box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.45);`,
    `}`,
    `${scope} .bl-loading-bar {`,
    `  width: 100%;`,
    `  height: 100%;`,
    `  border-radius: 999px;`,
    `  background: ${theme.barGradient};`,
    `  transform-origin: left center;`,
    `  will-change: transform;`,
    `  transform: scaleX(0);`,
    `}`,
    `${scope} .bl-loading-detail {`,
    `  font-size: 16px;`,
    `  font-weight: 500;`,
    `  color: ${theme.detailColor};`,
    `  margin-top: 14px;`,
    `  min-height: 22px;`,
    `  text-align: left;`,
    `}`,
    `${scope} .bl-loading-hints {`,
    `  margin-top: 28px;`,
    `  padding-top: 18px;`,
    `  width: 100%;`,
    `  border-top: 1px solid rgba(255, 255, 255, 0.1);`,
    `  display: flex;`,
    `  align-items: center;`,
    `  justify-content: center;`,
    `  gap: 6px;`,
    `  font-size: 16px;`,
    `  font-weight: 600;`,
    `  color: ${theme.detailColor};`,
    `}`,
    `${scope} .bl-keycap {`,
    `  display: inline-flex;`,
    `  align-items: center;`,
    `  justify-content: center;`,
    `  padding: 3px 10px;`,
    `  border-radius: 6px;`,
    `  font-size: 14px;`,
    `  font-weight: 800;`,
    `  letter-spacing: 0.06em;`,
    `  color: ${theme.titleColor};`,
    `  background: ${theme.keycapBg};`,
    `  border: 1px solid ${theme.keycapBorder};`,
    `}`,
  ].join("\n");
}

function clearElementChildren(el: HTMLElement): void {
  if (typeof el.replaceChildren === "function") {
    el.replaceChildren();
    return;
  }
  el.textContent = "";
}

export class BabylonLoadingOverlay {
  private doc: Document | null = null;
  private root: HTMLElement | null = null;
  private stageEl: HTMLElement | null = null;
  private stageLabelEl: HTMLElement | null = null;
  private pctEl: HTMLElement | null = null;
  private barEl: HTMLElement | null = null;
  private detailEl: HTMLElement | null = null;
  private hintsEl: HTMLElement | null = null;

  private readonly cancelLabel: string;

  private lastVisible = false;
  private lastPct = 0;
  private lastScaleStr = "0";
  private lastStage = "";
  private lastDetail = "";
  private lastUseXbox: boolean | null = null;
  private lastStageScale = "";

  constructor(container: HTMLElement, options: BabylonLoadingOverlayOptions) {
    this.cancelLabel = options.cancelLabel ?? "Return to Launcher";

    const ownerDoc = (container as Partial<HTMLElement>).ownerDocument;
    if (
      !ownerDoc ||
      typeof container.appendChild !== "function" ||
      typeof Reflect.get(ownerDoc, "createElement") !== "function"
    ) {
      return;
    }

    const probe = ownerDoc.createElement("div");
    if (!("classList" in probe) || typeof probe.appendChild !== "function") {
      return;
    }

    const zIndex = options.theme.zIndex ?? DEFAULT_Z_INDEX;
    const initialStage = options.initialStage ?? "INITIALIZING";
    const initialDetail = options.initialDetail ?? "Preparing 3D scene...";
    const initialVisible = options.visibleInitially ?? true;
    const sanitizedGameId = sanitizeLoadingGameId(options.gameId);

    this.doc = ownerDoc;
    this.root = probe;
    this.root.className = "bl-loading-overlay";
    this.root.dataset["overlay"] = "loading";
    this.root.dataset["loadingGameId"] = sanitizedGameId;
    this.root.style.zIndex = String(zIndex);

    const styleEl = ownerDoc.createElement("style");
    styleEl.textContent = buildOverlayCss(sanitizedGameId, options.theme, zIndex);
    this.root.appendChild(styleEl);

    const stageEl = ownerDoc.createElement("div");
    stageEl.className = "bl-loading-stage";
    this.stageEl = stageEl;
    this.root.appendChild(stageEl);

    const cardEl = ownerDoc.createElement("div");
    cardEl.className = "bl-loading-card";
    stageEl.appendChild(cardEl);

    const eyebrowEl = ownerDoc.createElement("div");
    eyebrowEl.className = "bl-loading-eyebrow";
    eyebrowEl.textContent = options.eyebrow;
    cardEl.appendChild(eyebrowEl);

    const titleEl = ownerDoc.createElement("h1");
    titleEl.className = "bl-loading-title";
    titleEl.textContent = options.title;
    cardEl.appendChild(titleEl);

    if (options.subtitle) {
      const subtitleEl = ownerDoc.createElement("div");
      subtitleEl.className = "bl-loading-subtitle";
      subtitleEl.textContent = options.subtitle;
      cardEl.appendChild(subtitleEl);
    }

    const progressWrapEl = ownerDoc.createElement("div");
    progressWrapEl.className = "bl-loading-progress-wrap";
    cardEl.appendChild(progressWrapEl);

    const metaEl = ownerDoc.createElement("div");
    metaEl.className = "bl-loading-meta";
    progressWrapEl.appendChild(metaEl);

    const stageLabelEl = ownerDoc.createElement("div");
    stageLabelEl.className = "bl-loading-stage-label";
    stageLabelEl.dataset["loadingField"] = "stage";
    stageLabelEl.textContent = initialStage;
    this.stageLabelEl = stageLabelEl;
    this.lastStage = initialStage;
    metaEl.appendChild(stageLabelEl);

    const pctEl = ownerDoc.createElement("div");
    pctEl.className = "bl-loading-pct";
    pctEl.dataset["loadingField"] = "pct";
    pctEl.textContent = "0%";
    this.pctEl = pctEl;
    this.lastPct = 0;
    metaEl.appendChild(pctEl);

    const trackEl = ownerDoc.createElement("div");
    trackEl.className = "bl-loading-track";
    progressWrapEl.appendChild(trackEl);

    const barEl = ownerDoc.createElement("div");
    barEl.className = "bl-loading-bar";
    barEl.dataset["loadingField"] = "bar";
    barEl.style.transform = "scaleX(0)";
    this.barEl = barEl;
    this.lastScaleStr = "0";
    trackEl.appendChild(barEl);

    const detailEl = ownerDoc.createElement("div");
    detailEl.className = "bl-loading-detail";
    detailEl.dataset["loadingField"] = "detail";
    detailEl.textContent = initialDetail;
    this.detailEl = detailEl;
    this.lastDetail = initialDetail;
    progressWrapEl.appendChild(detailEl);

    const hintsEl = ownerDoc.createElement("div");
    hintsEl.className = "bl-loading-hints";
    hintsEl.dataset["loadingField"] = "hints";
    this.hintsEl = hintsEl;
    cardEl.appendChild(hintsEl);

    this.renderHints(false);
    this.resize(options.initialWidth ?? LOGICAL_WIDTH, options.initialHeight ?? LOGICAL_HEIGHT);
    this.applyVisibility(initialVisible);

    container.appendChild(this.root);
  }

  update(state: BabylonLoadingState | null, inputMode?: LoadingInputMode): void {
    if (!this.root) {
      return;
    }
    if (!state || !state.active) {
      this.setVisible(false);
      return;
    }

    this.setVisible(true);

    const clamped = clampProgress(state.progress);
    const pct = Math.round(clamped * 100);
    if (pct !== this.lastPct && this.pctEl) {
      this.lastPct = pct;
      this.pctEl.textContent = `${String(pct)}%`;
    }

    const scaleStr = formatScaleX(clamped);
    if (scaleStr !== this.lastScaleStr && this.barEl) {
      this.lastScaleStr = scaleStr;
      this.barEl.style.transform = `scaleX(${scaleStr})`;
    }

    if (state.stageLabel !== this.lastStage && this.stageLabelEl) {
      this.lastStage = state.stageLabel;
      this.stageLabelEl.textContent = state.stageLabel;
    }

    if (state.detailLabel !== this.lastDetail && this.detailEl) {
      this.lastDetail = state.detailLabel;
      this.detailEl.textContent = state.detailLabel;
    }

    const useXbox = inputMode === "xbox" || inputMode === "gamepad";
    if (useXbox !== this.lastUseXbox) {
      this.renderHints(useXbox);
    }
  }

  setVisible(visible: boolean): void {
    if (!this.root || visible === this.lastVisible) {
      return;
    }
    this.applyVisibility(visible);
  }

  hide(): void {
    this.setVisible(false);
  }

  isVisible(): boolean {
    return this.root !== null && this.lastVisible;
  }

  resize(fittedWidth: number, fittedHeight: number): void {
    if (!this.stageEl) {
      return;
    }
    const scaleStr = computeStageScale(fittedWidth, fittedHeight);
    if (scaleStr === this.lastStageScale) {
      return;
    }
    this.lastStageScale = scaleStr;
    this.stageEl.style.transform = `scale(${scaleStr})`;
  }

  dispose(): void {
    const root = this.root;
    if (!root) {
      return;
    }
    this.root = null;
    this.doc = null;
    this.stageEl = null;
    this.stageLabelEl = null;
    this.pctEl = null;
    this.barEl = null;
    this.detailEl = null;
    this.hintsEl = null;
    this.lastVisible = false;
    if (typeof root.remove === "function") {
      root.remove();
    } else {
      root.parentNode?.removeChild(root);
    }
  }

  private applyVisibility(visible: boolean): void {
    this.lastVisible = visible;
    if (!this.root) {
      return;
    }
    this.root.style.display = visible ? "flex" : "none";
    this.root.style.pointerEvents = visible ? "auto" : "none";
  }

  private renderHints(useXbox: boolean): void {
    if (!this.doc || !this.hintsEl) {
      return;
    }
    this.lastUseXbox = useXbox;
    clearElementChildren(this.hintsEl);
    if (useXbox) {
      appendInlineHintElements(this.doc, this.hintsEl, [{ glyph: "B" }, ` ${this.cancelLabel}`], {
        sizePx: 18,
        inline: true,
      });
      return;
    }

    const keycap = this.doc.createElement("span");
    keycap.className = "bl-keycap";
    keycap.textContent = "Esc";
    const label = this.doc.createElement("span");
    label.textContent = ` ${this.cancelLabel}`;
    this.hintsEl.appendChild(keycap);
    this.hintsEl.appendChild(label);
  }
}

export function runWideFovShaderWarmup(
  scene: ShaderWarmupSceneLike,
  camera: ShaderWarmupCameraLike,
  options?: WideFovShaderWarmupOptions,
): void {
  const origPosX = camera.position.x;
  const origPosY = camera.position.y;
  const origPosZ = camera.position.z;
  const origRotX = camera.rotation.x;
  const origRotY = camera.rotation.y;
  const origRotZ = camera.rotation.z;
  const origQuat = camera.rotationQuaternion;
  const hasOrigQuat = origQuat !== undefined && origQuat !== null;
  const origQuatX = hasOrigQuat ? origQuat.x : 0;
  const origQuatY = hasOrigQuat ? origQuat.y : 0;
  const origQuatZ = hasOrigQuat ? origQuat.z : 0;
  const origQuatW = hasOrigQuat ? origQuat.w : 1;
  const origFov = camera.fov;
  const origUp = camera.upVector;
  const origUpX = origUp ? origUp.x : 0;
  const origUpY = origUp ? origUp.y : 0;
  const origUpZ = origUp ? origUp.z : 0;

  const rawWarmupFov = options?.warmupFov;
  const warmupFov =
    typeof rawWarmupFov === "number" && Number.isFinite(rawWarmupFov) && rawWarmupFov > 0
      ? rawWarmupFov
      : DEFAULT_WARMUP_FOV;

  try {
    // Babylon ignores Euler `camera.rotation` whenever `rotationQuaternion` is set; clear it
    // temporarily so Euler warmup poses and the 180-degree Y hemisphere sweep actually rotate.
    if (hasOrigQuat) {
      camera.rotationQuaternion = null;
    }

    const poses = options?.poses;
    if (poses !== undefined) {
      for (const pose of poses) {
        if (options?.isCancelled?.()) {
          return;
        }
        camera.position.x = pose.x;
        camera.position.y = pose.y;
        camera.position.z = pose.z;
        camera.rotation.x = pose.pitch;
        camera.rotation.y = pose.yaw;
        camera.rotation.z = pose.roll ?? 0;
        camera.fov = pose.fov ?? warmupFov;
        scene.render();
      }
    } else {
      if (options?.isCancelled?.()) {
        return;
      }
      camera.fov = warmupFov;
      scene.render();

      if (options?.isCancelled?.()) {
        return;
      }
      camera.rotation.y = origRotY + Math.PI;
      camera.fov = warmupFov;
      scene.render();
    }
  } finally {
    camera.position.x = origPosX;
    camera.position.y = origPosY;
    camera.position.z = origPosZ;
    camera.rotation.x = origRotX;
    camera.rotation.y = origRotY;
    camera.rotation.z = origRotZ;
    if (hasOrigQuat) {
      origQuat.x = origQuatX;
      origQuat.y = origQuatY;
      origQuat.z = origQuatZ;
      origQuat.w = origQuatW;
      camera.rotationQuaternion = origQuat;
    }
    if (origUp) {
      origUp.x = origUpX;
      origUp.y = origUpY;
      origUp.z = origUpZ;
    }
    camera.fov = origFov;
  }

  if (options?.isCancelled?.()) {
    return;
  }
  options?.onAfterRestore?.();
  if (options?.renderRestoredFrame !== false) {
    scene.render();
  }
}

export function resolveLoadingInputMode(
  input: LoadingInputReaderLike,
  debugOverride?: LoadingInputMode | null,
): LoadingInputMode {
  if (debugOverride !== undefined && debugOverride !== null) {
    return debugOverride;
  }
  const activeBinding = input.getLastActiveBinding?.();
  if (activeBinding) {
    return activeBinding.kind === "gamepad" ? "xbox" : "keyboard-mouse";
  }
  return input.getSnapshot().gamepadConnected ? "xbox" : "keyboard-mouse";
}

export function createBabylonStartupSession(
  options: BabylonStartupSessionOptions,
): BabylonStartupSession {
  const progressive = shouldUseProgressiveLoading(options.scene, options.progressiveLoading);
  const yielder = createFrameYielder(
    options.yieldFrame ? { customYieldFrame: options.yieldFrame } : undefined,
  );
  const overlay =
    progressive && options.container && options.overlay
      ? new BabylonLoadingOverlay(options.container, options.overlay)
      : null;

  const mountStartMs = options.mountStartMs ?? nowPerfMs();
  const rawGuardFrames = options.postLoadGuardFrames;
  const guardFrames =
    typeof rawGuardFrames === "number" && Number.isFinite(rawGuardFrames)
      ? Math.max(0, Math.floor(rawGuardFrames))
      : DEFAULT_POST_LOAD_GUARD_FRAMES;

  let loading = progressive;
  let aborted = false;
  let disposed = false;
  let currentProgress = progressive ? 0 : 1;
  let currentStage = options.overlay?.initialStage ?? "INITIALIZING";
  let currentDetail = options.overlay?.initialDetail ?? "Preparing 3D scene...";
  let lastInputMode: LoadingInputMode = "keyboard-mouse";
  let coldLoadMs: number | null = progressive ? null : 0;
  let postLoadGuardRemaining = 0;
  let renderMuteHandle: SceneRenderMuteHandle | null = null;
  const trackedQueues = new Set<StartupSessionCancelableLike>();

  const mute = (camera?: CameraLayerMaskTarget | null): SceneRenderMuteHandle | null => {
    if (!progressive || !loading || disposed || aborted) {
      return null;
    }
    if (renderMuteHandle?.isMuted()) {
      return renderMuteHandle;
    }
    renderMuteHandle = muteSceneForLoading(options.scene, camera);
    return renderMuteHandle;
  };

  const restoreRenderMute = (): void => {
    if (!renderMuteHandle) {
      return;
    }
    const handle = renderMuteHandle;
    renderMuteHandle = null;
    handle.restore();
  };

  const abort = (): void => {
    aborted = true;
    yielder.cancel();
    if (trackedQueues.size > 0) {
      const queues = Array.from(trackedQueues);
      trackedQueues.clear();
      for (const queue of queues) {
        queue.cancel();
      }
    }
    restoreRenderMute();
  };

  if (progressive && options.camera) {
    mute(options.camera);
  }

  return {
    progressive,
    yielder,
    overlay,

    isLoading(): boolean {
      return loading;
    },

    isCancelled(): boolean {
      return (
        disposed ||
        aborted ||
        Boolean(options.scene.isDisposed) ||
        Boolean(options.isContextCancelled?.())
      );
    },

    getProgress(): number {
      return loading ? currentProgress : 1;
    },

    getColdLoadMs(): number | null {
      return coldLoadMs;
    },

    setProgress(progress: number, stageLabel: string, detailLabel: string): void {
      if (!loading || disposed || aborted) {
        return;
      }
      currentProgress = clampProgress(progress);
      currentStage = stageLabel;
      currentDetail = detailLabel;
      overlay?.update(
        {
          active: true,
          progress: currentProgress,
          stageLabel: currentStage,
          detailLabel: currentDetail,
        },
        lastInputMode,
      );
    },

    mute,
    restoreRenderMute,

    trackQueue(handle: StartupSessionCancelableLike | null): void {
      if (!handle) {
        return;
      }
      if (aborted || disposed) {
        handle.cancel();
        return;
      }
      trackedQueues.add(handle);
    },

    untrackQueue(handle: StartupSessionCancelableLike | null): void {
      if (!handle) {
        return;
      }
      trackedQueues.delete(handle);
    },

    finish(): void {
      restoreRenderMute();
      const wasLoading = loading;
      loading = false;
      currentProgress = 1;
      overlay?.hide();
      if (coldLoadMs === null) {
        coldLoadMs = Math.max(0, Math.round(nowPerfMs() - mountStartMs));
      }
      if (wasLoading) {
        postLoadGuardRemaining = guardFrames;
      }
    },

    abort,

    tickLoading(input: StartupSessionInputLike, tickOptions: StartupSessionTickOptions): boolean {
      if (!loading) {
        return false;
      }
      const inputMode = resolveLoadingInputMode(input, tickOptions.debugInputModeOverride);
      lastInputMode = inputMode;
      if (overlay) {
        overlay.update(
          {
            active: true,
            progress: currentProgress,
            stageLabel: currentStage,
            detailLabel: currentDetail,
          },
          inputMode,
        );
      }
      if (!tickOptions.debugPaused && !aborted) {
        const snap = input.getSnapshot();
        if (snap.justPressed.cancel || snap.justPressed.pause) {
          abort();
          tickOptions.onCancel();
        }
      }
      return true;
    },

    consumePostLoadGuard(): boolean {
      if (postLoadGuardRemaining > 0) {
        postLoadGuardRemaining -= 1;
        return true;
      }
      return false;
    },

    resize(width: number, height: number): void {
      overlay?.resize(width, height);
    },

    dispose(): void {
      disposed = true;
      abort();
      overlay?.dispose();
    },
  };
}
