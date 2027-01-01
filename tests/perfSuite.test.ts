import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import type { Engine as ExcaliburEngine } from "excalibur";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LauncherScene } from "../src/launcher/launcherScene.ts";
import { UiSoundPlayer } from "../src/shared/audio.ts";
import { DebugRegistry } from "../src/shared/debug.ts";
import { createEmptyActionMap, type InputSnapshot } from "../src/shared/input.ts";
import {
  createGpuTimerProbe,
  isXboxWebViewOrBrowser,
  probeDeviceCapabilities,
} from "../src/shared/perfSuite/benchmarks.ts";
import { createPerfSuiteModule, PERF_SUITE_GAME_ID } from "../src/shared/perfSuite/index.ts";
import { PerfSuiteOverlay } from "../src/shared/perfSuite/overlay.ts";
import {
  buildScorecardRows,
  computePercentile,
  createVramCheckpointStore,
  DEFAULT_TIMING_CONFIG,
  detectRefreshRateHz,
  FAST_TIMING_CONFIG,
  findHighestPassingStep,
  formatCountCompact,
  formatVramCheckpointSummary,
  isPerfSuiteChordTriggered,
  isStepHolding60Fps,
  resolveTimingConfig,
  round1,
  round2,
  runDeterministicCpuWorkload,
  summarizeFrameSamples,
  VRAM_CHECKPOINT_STORAGE_KEY,
} from "../src/shared/perfSuite/metrics.ts";
import type {
  PerfSuiteReport,
  StepMeasurement,
  VramCheckpoint,
} from "../src/shared/perfSuite/types.ts";
import type { GameModule } from "../src/shared/types.ts";
import { installFakeDom, type FakeDomHarness } from "./helpers/fakeDom.ts";
import { createControllableInput } from "./helpers/fakeInput.ts";
import { createMemoryStorage } from "./helpers/memoryStorage.ts";

let activeFakeDom: FakeDomHarness | null = null;

afterEach(() => {
  activeFakeDom?.restore();
  activeFakeDom = null;
});

function makeInputSnapshot(
  held: Partial<Record<keyof ReturnType<typeof createEmptyActionMap>, boolean>> = {},
  justPressed: Partial<Record<keyof ReturnType<typeof createEmptyActionMap>, boolean>> = {},
): InputSnapshot {
  return {
    held: { ...createEmptyActionMap(), ...held },
    justPressed: { ...createEmptyActionMap(), ...justPressed },
    moveX: 0,
    moveY: 0,
    aimX: 0,
    aimY: 0,
    gamepadConnected: true,
  };
}

describe("perfSuite pure metrics & chord helpers", () => {
  it("triggers the LB+RB chord only when both bumpers are held and at least one was just pressed", () => {
    expect(isPerfSuiteChordTriggered(makeInputSnapshot({}, {}))).toBe(false);
    expect(
      isPerfSuiteChordTriggered(makeInputSnapshot({ bumperLeft: true }, { bumperLeft: true })),
    ).toBe(false);
    expect(
      isPerfSuiteChordTriggered(makeInputSnapshot({ bumperRight: true }, { bumperRight: true })),
    ).toBe(false);
    expect(
      isPerfSuiteChordTriggered(makeInputSnapshot({ bumperLeft: true, bumperRight: true }, {})),
    ).toBe(false);
    expect(
      isPerfSuiteChordTriggered(
        makeInputSnapshot({ bumperLeft: true, bumperRight: true }, { bumperRight: true }),
      ),
    ).toBe(true);
    expect(
      isPerfSuiteChordTriggered(
        makeInputSnapshot({ bumperLeft: true, bumperRight: true }, { bumperLeft: true }),
      ),
    ).toBe(true);
  });

  it("computes percentiles, frame summaries, refresh rates, and 60fps knees accurately", () => {
    expect(computePercentile([], 95)).toBe(0);
    expect(computePercentile([10, 12, 14, 16, 18, 20], 50)).toBe(14);
    expect(computePercentile([10, 12, 14, 16, 18, 20], 95)).toBe(20);
    expect(round2(Number.NaN)).toBe(0);
    expect(round1(16.666)).toBe(16.7);

    const empty = summarizeFrameSamples([], []);
    expect(empty.sampleCount).toBe(0);
    expect(empty.p95GpuMs).toBeNull();

    const summary = summarizeFrameSamples(
      [16.5, 16.7, 16.8, 17.1, 35.0],
      [3.1, 3.4, 3.9, 4.2, 8.5],
      [2.0, 2.5, 3.0],
    );
    expect(summary.sampleCount).toBe(5);
    expect(summary.p50RafMs).toBe(16.8);
    expect(summary.p95RafMs).toBe(35);
    expect(summary.framesOver33Ms).toBe(1);
    expect(summary.p50CpuMs).toBe(3.9);
    expect(summary.p50GpuMs).toBe(2.5);
    expect(summary.p95GpuMs).toBe(3);

    expect(detectRefreshRateHz([])).toBe(60);
    expect(detectRefreshRateHz([16.6, 16.7, 16.8, 16.6])).toBe(60);
    expect(detectRefreshRateHz([8.3, 8.4, 8.33, 8.31])).toBe(120);
    expect(detectRefreshRateHz([33.3, 33.4, 33.2])).toBe(30);
    expect(detectRefreshRateHz([20, 20, 20])).toBe(50);

    expect(isStepHolding60Fps(16.7, 60, 16.6)).toBe(true);
    expect(isStepHolding60Fps(19.5, 59.8, 16.7)).toBe(true);
    expect(isStepHolding60Fps(20.5, 59.8, 16.7)).toBe(false);
    expect(isStepHolding60Fps(18.0, 52.0, 16.7)).toBe(false);
    expect(isStepHolding60Fps(18.0, 60.0, 19.0)).toBe(false);
    expect(isStepHolding60Fps(0)).toBe(false);

    const steps: StepMeasurement[] = [
      {
        ...summary,
        id: "s1",
        label: "150",
        loadValue: 150,
        loadUnit: "DC",
        compileMs: null,
        passed60Fps: true,
      },
      {
        ...summary,
        id: "s2",
        label: "500",
        loadValue: 500,
        loadUnit: "DC",
        compileMs: null,
        passed60Fps: true,
      },
      {
        ...summary,
        id: "s3",
        label: "1000",
        loadValue: 1000,
        loadUnit: "DC",
        compileMs: null,
        passed60Fps: false,
      },
    ];
    expect(findHighestPassingStep(steps)?.loadValue).toBe(500);
    expect(findHighestPassingStep([])).toBeNull();
  });

  it("runs deterministic CPU workload and compacts counts cleanly", () => {
    const a = runDeterministicCpuWorkload(500);
    const b = runDeterministicCpuWorkload(500);
    expect(a).toBe(b);
    expect(Number.isFinite(a)).toBe(true);

    expect(formatCountCompact(450)).toBe("450");
    expect(formatCountCompact(150_000)).toBe("150k");
    expect(formatCountCompact(1_500_000)).toBe("1.5M");
    expect(formatCountCompact(2_000_000)).toBe("2M");

    expect(resolveTimingConfig(false)).toEqual(DEFAULT_TIMING_CONFIG);
    expect(resolveTimingConfig(true)).toEqual(FAST_TIMING_CONFIG);
    expect(resolveTimingConfig(true, { sampleFrames: 9 }).sampleFrames).toBe(9);
  });

  it("persists, recovers, and formats VRAM crash checkpoints cleanly", () => {
    const storage = createMemoryStorage();
    const store = createVramCheckpointStore(storage, () => "2026-12-31T00:00:00.000Z");

    expect(store.load()).toBeNull();

    const attempting = store.markAttempting(384, 320, "RGBA8+mips 1024px");
    expect(attempting.status).toBe("running");
    expect(store.load()).toEqual(attempting);

    const crashSummary = formatVramCheckpointSummary(store.load());
    expect(crashSummary.headline).toContain("CRASHED @ 384 MB");
    expect(crashSummary.headline).toContain("stable: 320 MB");
    expect(crashSummary.status).toBe("warn");

    const oom = store.markFailed(256, 320, "oom", "RGBA8+mips 1024px", "gl.OUT_OF_MEMORY");
    expect(formatVramCheckpointSummary(oom).status).toBe("fail");
    expect(formatVramCheckpointSummary(oom).headline).toContain("OOM @ 320 MB");

    const ctxLost = store.markFailed(
      512,
      640,
      "context-lost",
      "RGBA8+mips 1024px",
      "webglcontextlost",
    );
    expect(formatVramCheckpointSummary(ctxLost).headline).toContain("CTX LOST @ 640 MB");

    const completed = store.markCompleted(512, "RGBA8+mips 1024px", "96 tex");
    expect(formatVramCheckpointSummary(completed).status).toBe("pass");
    expect(formatVramCheckpointSummary(completed).headline).toBe("Stable up to 512 MB");

    expect(formatVramCheckpointSummary(null).status).toBe("info");

    // Corrupted JSON falls back cleanly to null
    storage.setItem(VRAM_CHECKPOINT_STORAGE_KEY, "{bad-json");
    expect(store.load()).toBeNull();

    store.clear();
    expect(store.load()).toBeNull();
  });

  it("builds ordered scorecard rows with persisted VRAM fallback", () => {
    const checkpoint: VramCheckpoint = {
      version: 1,
      updatedAtIso: "2026-12-31T00:00:00.000Z",
      status: "completed",
      lastPassedMb: 512,
      attemptingMb: 512,
      maxPassedMb: 512,
      formatLabel: "RGBA8+mips 1024px",
    };
    const report: PerfSuiteReport = {
      runMode: "full",
      capabilities: {
        renderer: "Mock GPU",
        vendor: "Mock",
        webglVersion: "WebGL 2.0",
        maxTextureSize: 16384,
        maxFragmentUniformVectors: 1024,
        maxUniformBufferBindings: 14,
        maxSamples: 8,
        maxDrawBuffers: 8,
        compressedTextures: { s3tc: true, bptc: true, etc: false, astc: false },
        timerQueryAvailable: false,
        webGpuAvailable: false,
        hardwareConcurrency: 6,
        deviceMemoryGb: 4,
        isXboxHost: true,
        viewportCssWidth: 1280,
        viewportCssHeight: 720,
        devicePixelRatio: 1.5,
        backingWidth: 1920,
        backingHeight: 1080,
        detectedRefreshHz: 60,
        webBuildHash: "abc1234",
        uwpVersion: "1.0.0",
      },
      sections: [
        {
          id: "cpu",
          title: "JS Main-Thread CPU",
          headline: "2.4 ms p50",
          detailSummary: "p95 3.1 ms",
          status: "pass",
          steps: [],
        },
        {
          id: "drawCalls",
          title: "Draw Call Ceiling",
          headline: ">= 800 DC @ 60fps",
          detailSummary: "p95 16.9 ms",
          status: "pass",
          steps: [],
        },
      ],
      vramCheckpoint: checkpoint,
      totalDurationSec: 12.3,
      completedAtIso: "2026-12-31T00:00:00.000Z",
      aborted: false,
    };

    const rows = buildScorecardRows(report);
    expect(rows.map((r) => r.id)).toEqual(["cpu", "drawCalls", "vram"]);
    expect(rows[2]?.result).toBe("Stable up to 512 MB");
  });
});

describe("WebGL2 capability probe & GPU timer query", () => {
  it("probes extensions and handles timer query completion and disjoint resets", () => {
    const queryToken = { id: 1 } as unknown as WebGLQuery;
    let disjoint = false;
    let available = true;
    const deleted: WebGLQuery[] = [];

    const mockGl = {
      VERSION: 0x1f02,
      RENDERER: 0x1f01,
      VENDOR: 0x1f00,
      MAX_TEXTURE_SIZE: 0x0d33,
      MAX_FRAGMENT_UNIFORM_VECTORS: 0x8dfd,
      MAX_UNIFORM_BUFFER_BINDINGS: 0x8a2f,
      MAX_SAMPLES: 0x8d57,
      MAX_DRAW_BUFFERS: 0x8824,
      QUERY_RESULT_AVAILABLE: 0x8867,
      QUERY_RESULT: 0x8866,
      getExtension: (name: string) => {
        if (name === "WEBGL_debug_renderer_info") {
          return { UNMASKED_RENDERER_WEBGL: 0x9246, UNMASKED_VENDOR_WEBGL: 0x9245 };
        }
        if (name === "EXT_disjoint_timer_query_webgl2") {
          return { TIME_ELAPSED_EXT: 0x88bf, GPU_DISJOINT_EXT: 0x8fbb };
        }
        if (name === "WEBGL_compressed_texture_s3tc" || name === "EXT_texture_compression_bptc") {
          return {};
        }
        return null;
      },
      getParameter: (param: number) => {
        switch (param) {
          case 0x9246:
            return "ANGLE (AMD, RDNA 2 Direct3D11 vs_5_0 ps_5_0)";
          case 0x9245:
            return "Google Inc. (AMD)";
          case 0x1f02:
            return "WebGL 2.0";
          case 0x0d33:
            return 16384;
          case 0x8dfd:
            return 1024;
          case 0x8a2f:
            return 14;
          case 0x8d57:
            return 8;
          case 0x8824:
            return 8;
          case 0x8fbb:
            return disjoint;
          default:
            return 0;
        }
      },
      createQuery: () => queryToken,
      beginQuery: vi.fn(),
      endQuery: vi.fn(),
      getQueryParameter: (_q: WebGLQuery, pname: number) =>
        pname === 0x8867 ? available : 4_500_000,
      deleteQuery: (q: WebGLQuery) => {
        deleted.push(q);
      },
    } as unknown as WebGL2RenderingContext;

    const fakeEngine = {
      _gl: mockGl,
      getRenderWidth: () => 1920,
      getRenderHeight: () => 1080,
    } as unknown as NullEngine;
    const fakeCanvas = {
      clientWidth: 1280,
      clientHeight: 720,
      width: 1920,
      height: 1080,
    } as unknown as HTMLCanvasElement;

    const caps = probeDeviceCapabilities(fakeEngine, fakeCanvas, 60, () => ({
      version: "1.2.3",
    }));
    expect(caps.renderer).toContain("RDNA 2");
    expect(caps.compressedTextures.s3tc).toBe(true);
    expect(caps.compressedTextures.bptc).toBe(true);
    expect(caps.compressedTextures.etc).toBe(false);
    expect(caps.timerQueryAvailable).toBe(true);
    expect(caps.maxTextureSize).toBe(16384);
    expect(caps.uwpVersion).toBe("1.2.3");

    const timer = createGpuTimerProbe(mockGl);
    expect(timer.supported).toBe(true);
    timer.begin();
    timer.end();
    expect(timer.pollCompletedMs()).toBe(4.5);

    // Disjoint clears pending queries cleanly
    available = false;
    timer.begin();
    timer.end();
    expect(timer.pollCompletedMs()).toBeNull();
    disjoint = true;
    expect(timer.pollCompletedMs()).toBeNull();
    expect(deleted.length).toBeGreaterThanOrEqual(2);
    timer.dispose();

    expect(createGpuTimerProbe(null).supported).toBe(false);
  });

  it("disables EXT_disjoint_timer_query_webgl2 completely on Xbox WebView2 and Xbox Edge to prevent GpuProcessExited", () => {
    const fakeWebViewHost = {
      chrome: {
        webview: {
          postMessage: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        },
      },
    };
    expect(isXboxWebViewOrBrowser(fakeWebViewHost, { userAgent: "Mozilla/5.0" })).toBe(true);
    expect(
      isXboxWebViewOrBrowser(
        {},
        { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; Xbox; Xbox Series X) Edg/120.0" },
      ),
    ).toBe(true);
    expect(
      isXboxWebViewOrBrowser({}, { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)" }),
    ).toBe(false);

    const getExtension = vi.fn((name: string) => {
      if (name === "EXT_disjoint_timer_query_webgl2") {
        throw new Error("should never touch timer query extension on Xbox");
      }
      return null;
    });
    const beginQuery = vi.fn();
    const mockGl = {
      VERSION: 0x1f02,
      RENDERER: 0x1f01,
      VENDOR: 0x1f00,
      MAX_TEXTURE_SIZE: 0x0d33,
      MAX_FRAGMENT_UNIFORM_VECTORS: 0x8dfd,
      getExtension,
      getParameter: () => "WebGL 2.0",
      createQuery: vi.fn(),
      beginQuery,
      endQuery: vi.fn(),
      getQueryParameter: vi.fn(),
      deleteQuery: vi.fn(),
    } as unknown as WebGL2RenderingContext;

    const timer = createGpuTimerProbe(mockGl, { disabled: true });
    expect(timer.supported).toBe(false);
    timer.begin();
    timer.end();
    expect(timer.pollCompletedMs()).toBeNull();
    expect(beginQuery).not.toHaveBeenCalled();
    expect(getExtension).not.toHaveBeenCalledWith("EXT_disjoint_timer_query_webgl2");

    const fakeEngine = {
      _gl: mockGl,
      getRenderWidth: () => 1920,
      getRenderHeight: () => 1080,
    } as unknown as NullEngine;
    const fakeCanvas = {
      clientWidth: 1280,
      clientHeight: 720,
      width: 1920,
      height: 1080,
    } as unknown as HTMLCanvasElement;

    const caps = probeDeviceCapabilities(fakeEngine, fakeCanvas, 60, undefined, {
      disableTimerQuery: true,
    });
    expect(caps.timerQueryAvailable).toBe(false);
    expect(getExtension).not.toHaveBeenCalledWith("EXT_disjoint_timer_query_webgl2");
  });

  it("guards GPU timer probe against null queries, lost contexts, and missing supported extensions", () => {
    let contextLost = false;
    const beginQuery = vi.fn();
    const glMissingExt = {
      getSupportedExtensions: () => ["WEBGL_debug_renderer_info"],
      getExtension: vi.fn(),
      createQuery: vi.fn(),
      beginQuery,
      endQuery: vi.fn(),
    } as unknown as WebGL2RenderingContext;
    expect(createGpuTimerProbe(glMissingExt, { disabled: false }).supported).toBe(false);

    const glNullQuery = {
      isContextLost: () => contextLost,
      getExtension: () => ({ TIME_ELAPSED_EXT: 0x88bf, GPU_DISJOINT_EXT: 0x8fbb }),
      createQuery: () => null,
      beginQuery,
      endQuery: vi.fn(),
      getParameter: vi.fn(),
      getQueryParameter: vi.fn(),
      deleteQuery: vi.fn(),
    } as unknown as WebGL2RenderingContext;
    const probe = createGpuTimerProbe(glNullQuery, { disabled: false });
    expect(probe.supported).toBe(true);
    probe.begin();
    expect(beginQuery).not.toHaveBeenCalled();

    contextLost = true;
    expect(createGpuTimerProbe(glNullQuery, { disabled: false }).supported).toBe(false);
  });

  it("renders visible error state on PerfSuiteOverlay.showError", () => {
    activeFakeDom = installFakeDom();
    const overlay = new PerfSuiteOverlay(activeFakeDom.container, {
      onRerunFull: vi.fn(),
      onRunVramStress: vi.fn(),
      onTogglePage: vi.fn(),
      onExit: vi.fn(),
    });
    overlay.showError("WebGL init failed");
    expect(activeFakeDom.container.textContent).toContain("Performance Suite Error");
    expect(activeFakeDom.container.textContent).toContain("WebGL init failed");
    overlay.dispose();
  });
});

describe("PerfSuite module headless lifecycle & Launcher LB+RB integration", () => {
  it("runs full suite + VRAM stress to completion under NullEngine, toggles pages, and disposes cleanly", async () => {
    activeFakeDom = installFakeDom();
    const controllable = createControllableInput();
    const storage = createMemoryStorage();
    const debug = new DebugRegistry();
    const returnToLauncher = vi.fn();

    let renderCallback: (() => void) | null = null;
    let engineInstance: NullEngine | null = null;

    const module = createPerfSuiteModule({
      fastMode: true,
      storage,
      getHostBuildInfo: () => ({ version: "1.0.9" }),
      engineFactory: () => {
        const engine = new NullEngine();
        engineInstance = engine;
        engine.runRenderLoop = (cb: () => void) => {
          renderCallback = cb;
        };
        engine.stopRenderLoop = () => {
          renderCallback = null;
        };
        return engine;
      },
    });

    expect(module.id).toBe(PERF_SUITE_GAME_ID);
    const handle = await Promise.resolve(
      module.mount(activeFakeDom.container, {
        input: controllable.reader,
        returnToLauncher,
        debug,
        pollInput: () => controllable.reader.getSnapshot(),
        uiSounds: new UiSoundPlayer(),
      }),
    );
    handle.start();

    const tickFrame = (): void => {
      renderCallback?.();
    };

    const pumpFrames = async (maxTicks: number, until: () => boolean): Promise<void> => {
      for (let i = 0; i < maxTicks && !until(); i += 1) {
        tickFrame();
        await Promise.resolve();
        await Promise.resolve();
      }
    };

    await pumpFrames(300, () => debug.getState()?.["phase"] === "done");
    const state = debug.getState();
    expect(state?.["lastError"]).toBeNull();
    expect(state?.["phase"]).toBe("done");
    expect(state?.["hasReport"]).toBe(true);
    const report = state?.["report"] as PerfSuiteReport;
    expect(report.sections.map((s) => s.id)).toEqual([
      "cpu",
      "drawCalls",
      "triangles",
      "lighting",
      "postFx",
      "combined",
      "canvas2d",
    ]);

    // Step past 2-frame input guard, then toggle details page with LB
    tickFrame();
    tickFrame();
    controllable.setJustPressed({ bumperLeft: true });
    tickFrame();
    controllable.setJustPressed({});
    expect(debug.getState()?.["page"]).toBe("details");

    // Trigger VRAM stress via actionSecondary (Xbox X)
    controllable.setJustPressed({ actionSecondary: true });
    tickFrame();
    controllable.setJustPressed({});
    expect(debug.getState()?.["phase"]).toBe("running");

    await pumpFrames(120, () => debug.getState()?.["phase"] === "done");
    const vramReport = debug.getState()?.["report"] as PerfSuiteReport;
    expect(vramReport.runMode).toBe("vram");
    expect(vramReport.vramCheckpoint?.status).toBe("completed");
    expect(vramReport.vramCheckpoint?.maxPassedMb).toBe(32);

    // Step past input guard, then press B / cancel to return to launcher
    tickFrame();
    tickFrame();
    controllable.setJustPressed({ cancel: true });
    tickFrame();
    expect(returnToLauncher).toHaveBeenCalledTimes(1);

    handle.dispose();
    expect(engineInstance).not.toBeNull();
    expect(debug.getActive()).toBeNull();
  });

  it("launches the perf suite from LauncherScene on LB+RB without altering normal single-bumper navigation", () => {
    const controllable = createControllableInput();
    const onLaunchPerfSuite = vi.fn(() => Promise.resolve());
    const dummyGame: GameModule = {
      id: "dummy",
      title: "Dummy Game",
      description: "Test game",
      previewImage: "",
      createScene: () => {
        throw new Error("unused");
      },
    };

    const scene = new LauncherScene(
      [dummyGame],
      controllable.reader,
      new Map(),
      new UiSoundPlayer(),
      undefined,
      undefined,
      undefined,
      undefined,
      onLaunchPerfSuite,
    );

    const fakeEngine = {} as ExcaliburEngine;

    // Single LB press does nothing
    controllable.setHeld({ bumperLeft: true });
    controllable.setJustPressed({ bumperLeft: true });
    scene.onPreUpdate(fakeEngine);
    expect(onLaunchPerfSuite).not.toHaveBeenCalled();

    // Pressing RB while LB is held triggers the hidden perf suite
    controllable.setHeld({ bumperLeft: true, bumperRight: true });
    controllable.setJustPressed({ bumperRight: true });
    scene.onPreUpdate(fakeEngine);
    expect(onLaunchPerfSuite).toHaveBeenCalledTimes(1);
  });
});
