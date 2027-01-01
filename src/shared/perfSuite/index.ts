import { Color4 } from "@babylonjs/core/Maths/math.color";
import { mountBabylonGame } from "../babylonHost.ts";
import type { CustomGameContext, CustomGameModule, GameRuntimeHandle } from "../types.ts";
import {
  createGpuTimerProbe,
  getWebGL2Context,
  runPerfBenchmarkSuite,
  type BenchmarkFrameTicker,
} from "./benchmarks.ts";
import { createVramCheckpointStore, resolveTimingConfig } from "./metrics.ts";
import { PerfSuiteOverlay } from "./overlay.ts";
import {
  PERF_SUITE_GAME_ID,
  type PerfSuiteOptions,
  type PerfSuiteProgress,
  type PerfSuiteReport,
  type SuiteRunMode,
} from "./types.ts";

export { PERF_SUITE_GAME_ID };

interface PendingFrameWait {
  remaining: number;
  readonly rafDeltasMs: number[];
  readonly cpuDeltasMs: number[];
  readonly gpuDeltasMs: number[];
  readonly onFrame?: (dtRafMs: number, cpuMs: number, gpuMs: number | null) => void;
  resolve: (result: {
    readonly rafDeltasMs: number[];
    readonly cpuDeltasMs: number[];
    readonly gpuDeltasMs: number[];
  }) => void;
}

function mountPerfSuite(
  container: HTMLElement,
  context: CustomGameContext,
  options: PerfSuiteOptions = {},
): GameRuntimeHandle {
  const timing = resolveTimingConfig(options.fastMode === true, options.timingOverrides);
  const checkpointStore = createVramCheckpointStore(options.storage);
  const autoStart = options.autoStart !== false;

  return mountBabylonGame(container, context, {
    gameId: PERF_SUITE_GAME_ID,
    clearColor: new Color4(8 / 255, 11 / 255, 18 / 255, 1),
    antialias: false,
    engineFactory: options.engineFactory,
    setup({ engine, scene, canvas }) {
      const gl = getWebGL2Context(engine);
      const gpuTimer = createGpuTimerProbe(gl);

      let disposed = false;
      let aborted = false;
      let phase: "idle" | "running" | "done" = "idle";
      let runGeneration = 0;
      let inputGuardFrames = 2;
      let lastReport: PerfSuiteReport | null = null;
      let lastError: string | null = null;
      let lastProgress: PerfSuiteProgress = {
        phase: "idle",
        runMode: "full",
        currentIndex: 0,
        totalSteps: 1,
        stageTitle: "Ready",
        stepLabel: "Waiting to start",
        liveFps: 0,
        liveCpuMs: 0,
      };
      let activeFrameWork: ((dtSec: number) => void) | null = null;
      let pendingWait: PendingFrameWait | null = null;
      let lastFrameStartMs: number | null = null;
      let currentFrameRafDeltaMs = 16.67;
      let currentFrameCpuStartMs = 0;
      let lastCpuMs = 0;
      let lastGpuMs: number | null = null;

      const finishPendingWait = (): void => {
        if (!pendingWait) {
          return;
        }
        const wait = pendingWait;
        pendingWait = null;
        wait.resolve({
          rafDeltasMs: wait.rafDeltasMs,
          cpuDeltasMs: wait.cpuDeltasMs,
          gpuDeltasMs: wait.gpuDeltasMs,
        });
      };

      const ticker: BenchmarkFrameTicker = {
        waitFrames(count, onFrame) {
          const target = Math.max(1, Math.floor(count));
          if (disposed || aborted) {
            return Promise.resolve({ rafDeltasMs: [], cpuDeltasMs: [], gpuDeltasMs: [] });
          }
          finishPendingWait();
          return new Promise((resolve) => {
            pendingWait = {
              remaining: target,
              rafDeltasMs: [],
              cpuDeltasMs: [],
              gpuDeltasMs: [],
              onFrame,
              resolve,
            };
          });
        },
        setFrameWork(callback) {
          activeFrameWork = callback;
        },
        getLastGpuMs: () => lastGpuMs,
      };

      const abortAndExit = (): void => {
        aborted = true;
        runGeneration += 1;
        finishPendingWait();
        context.returnToLauncher();
      };

      const startRun = (mode: SuiteRunMode): void => {
        if (disposed) {
          return;
        }
        const generation = ++runGeneration;
        aborted = false;
        lastError = null;
        phase = "running";
        inputGuardFrames = 2;
        overlay.setPage("summary");
        lastProgress = {
          phase: "running",
          runMode: mode,
          currentIndex: 0,
          totalSteps: 1,
          stageTitle: mode === "vram" ? "VRAM Allocation Stress" : "Xbox WebView2 Perf Suite",
          stepLabel: "Preparing scene...",
          liveFps: 0,
          liveCpuMs: 0,
        };
        overlay.showProgress(lastProgress);

        void runPerfBenchmarkSuite(
          {
            engine,
            scene,
            canvas,
            hostContainer: container,
            timing,
            ticker,
            checkpointStore,
            getHostBuildInfo: options.getHostBuildInfo,
            isAborted: () => disposed || aborted || generation !== runGeneration,
            onProgress: (progress) => {
              if (disposed || generation !== runGeneration) {
                return;
              }
              lastProgress = progress;
              overlay.showProgress(progress);
            },
            setBlurTestOverlay: (visible) => {
              if (!disposed) {
                overlay.setBlurTestVisible(visible);
              }
            },
          },
          mode,
        )
          .then((report) => {
            if (disposed || generation !== runGeneration) {
              return;
            }
            if (report.aborted) {
              return;
            }
            lastReport = report;
            phase = "done";
            inputGuardFrames = 0;
            lastProgress = {
              ...lastProgress,
              phase: "done",
              currentIndex: lastProgress.totalSteps,
            };
            overlay.showReport(report);
            context.uiSounds?.playConfirm();
          })
          .catch((error: unknown) => {
            if (disposed || generation !== runGeneration) {
              return;
            }
            lastError = error instanceof Error ? error.message : String(error);
            phase = "done";
            inputGuardFrames = 2;
            overlay.showError(lastError);
          });
      };

      const overlay = new PerfSuiteOverlay(container, {
        onRerunFull: () => {
          if (phase === "done") {
            context.uiSounds?.playConfirm();
            startRun("full");
          }
        },
        onRunVramStress: () => {
          if (phase === "done") {
            context.uiSounds?.playConfirm();
            startRun("vram");
          }
        },
        onTogglePage: () => {
          if (phase === "done") {
            context.uiSounds?.playMove();
            overlay.togglePage();
          }
        },
        onExit: () => {
          abortAndExit();
        },
      });

      const beforeRenderObserver = scene.onBeforeRenderObservable.add(() => {
        gpuTimer.begin();
      });

      const afterRenderObserver = scene.onAfterRenderObservable.add(() => {
        gpuTimer.end();
        const cpuMs = Math.max(0, performance.now() - currentFrameCpuStartMs);
        lastCpuMs = cpuMs;

        const completedGpuMs = gpuTimer.pollCompletedMs();
        if (completedGpuMs !== null) {
          lastGpuMs = completedGpuMs;
        }

        if (pendingWait) {
          pendingWait.rafDeltasMs.push(currentFrameRafDeltaMs);
          pendingWait.cpuDeltasMs.push(cpuMs);
          if (completedGpuMs !== null) {
            pendingWait.gpuDeltasMs.push(completedGpuMs);
          }
          pendingWait.remaining -= 1;
          pendingWait.onFrame?.(currentFrameRafDeltaMs, cpuMs, completedGpuMs);
          if (pendingWait.remaining <= 0) {
            finishPendingWait();
          }
        }
      });

      context.debug?.register({
        gameId: PERF_SUITE_GAME_ID,
        title: "Xbox WebView2 Perf Suite",
        controls: [
          {
            kind: "action",
            id: "runFull",
            label: "Run Full Perf Suite",
            run: () => {
              startRun("full");
            },
          },
          {
            kind: "action",
            id: "runVram",
            label: "Run VRAM Stress",
            run: () => {
              startRun("vram");
            },
          },
          {
            kind: "action",
            id: "togglePage",
            label: "Toggle Summary / Details",
            run: () => {
              overlay.togglePage();
            },
          },
        ],
        actions: {
          runFull: () => {
            startRun("full");
          },
          runVram: () => {
            startRun("vram");
          },
          setPage: (page: unknown) => {
            if (page === "summary" || page === "details" || page === "details2") {
              overlay.setPage(page);
            }
          },
          getReport: () => lastReport,
        },
        getState: () => ({
          runtime: "babylon",
          phase,
          page: overlay.getPage(),
          stageTitle: lastProgress.stageTitle,
          stepLabel: lastProgress.stepLabel,
          currentIndex: lastProgress.currentIndex,
          totalSteps: lastProgress.totalSteps,
          lastCpuMs: Number(lastCpuMs.toFixed(2)),
          hasReport: lastReport !== null,
          lastError,
          report: lastReport,
        }),
      });

      if (autoStart) {
        startRun("full");
      }

      return {
        onUpdate(dtSeconds: number): void {
          const frameStartNow = performance.now();
          currentFrameRafDeltaMs =
            lastFrameStartMs !== null ? Math.max(0.1, frameStartNow - lastFrameStartMs) : 16.67;
          lastFrameStartMs = frameStartNow;
          currentFrameCpuStartMs = frameStartNow;
          const snap = context.input.getSnapshot();

          if (inputGuardFrames > 0) {
            inputGuardFrames -= 1;
          } else if (phase === "running") {
            if (snap.justPressed.cancel || snap.justPressed.pause) {
              abortAndExit();
              return;
            }
          } else if (phase === "done") {
            if (snap.justPressed.cancel || snap.justPressed.pause) {
              abortAndExit();
              return;
            }
            if (snap.justPressed.confirm) {
              context.uiSounds?.playConfirm();
              startRun("full");
              return;
            }
            if (snap.justPressed.actionSecondary) {
              context.uiSounds?.playConfirm();
              startRun("vram");
              return;
            }
            if (snap.justPressed.bumperLeft || snap.justPressed.bumperRight) {
              context.uiSounds?.playMove();
              overlay.togglePage();
            }
          }

          activeFrameWork?.(dtSeconds);
        },
        onDispose(): void {
          disposed = true;
          aborted = true;
          runGeneration += 1;
          activeFrameWork = null;
          finishPendingWait();
          scene.onBeforeRenderObservable.remove(beforeRenderObserver);
          scene.onAfterRenderObservable.remove(afterRenderObserver);
          gpuTimer.dispose();
          overlay.dispose();
        },
      };
    },
  });
}

export function createPerfSuiteModule(options: PerfSuiteOptions = {}): CustomGameModule {
  return {
    id: PERF_SUITE_GAME_ID,
    title: "Xbox WebView2 Perf Suite",
    description:
      "Hardware verification suite for Xbox WebView2 WebGL2, CPU, post-FX, and VRAM limits.",
    previewImage: "",
    runtime: "babylon",
    mount(container: HTMLElement, context: CustomGameContext): GameRuntimeHandle {
      return mountPerfSuite(container, context, options);
    },
  };
}
