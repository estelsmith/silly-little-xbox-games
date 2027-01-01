import "@babylonjs/core/Engines/Extensions/engine.rawTexture";
import "@babylonjs/core/Lights/Clustered/clusteredLightContainer";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import "@babylonjs/core/PostProcesses/RenderPipeline/postProcessRenderPipelineManagerSceneComponent";
import "@babylonjs/core/Rendering/prePassRendererSceneComponent";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import { Constants } from "@babylonjs/core/Engines/constants";
import { ClusteredLightContainer } from "@babylonjs/core/Lights/Clustered/clusteredLightContainer";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import type { Light } from "@babylonjs/core/Lights/light";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { CascadedShadowGenerator } from "@babylonjs/core/Lights/Shadows/cascadedShadowGenerator";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import type { Material } from "@babylonjs/core/Materials/material";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import { RawCubeTexture } from "@babylonjs/core/Materials/Textures/rawCubeTexture";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CubeMapToSphericalPolynomialTools } from "@babylonjs/core/Misc/HighDynamicRange/cubemapToSphericalPolynomial";
import { DefaultRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline";
import { SSAO2RenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/ssao2RenderingPipeline";
import type { Scene } from "@babylonjs/core/scene";
import { getWebBuildInfo } from "../buildInfo.ts";
import { isXboxHostApp, type HostBuildInfo } from "../hostBridge.ts";
import {
  detectRefreshRateHz,
  EARLY_STOP_P95_MS,
  findHighestPassingStep,
  formatCountCompact,
  isStepHolding60Fps,
  round1,
  round2,
  runDeterministicCpuWorkload,
  summarizeFrameSamples,
  type VramCheckpointStore,
} from "./metrics.ts";
import type {
  DeviceCapabilities,
  PerfSuiteProgress,
  PerfSuiteReport,
  PerfSuiteTimingConfig,
  StepMeasurement,
  SuiteRunMode,
  SuiteSectionResult,
  VramCheckpoint,
} from "./types.ts";

interface WebGLDebugRendererInfo {
  readonly UNMASKED_VENDOR_WEBGL: number;
  readonly UNMASKED_RENDERER_WEBGL: number;
}

interface ExtDisjointTimerQueryWebGL2 {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

interface EngineWithGl {
  readonly _gl?: WebGL2RenderingContext | WebGLRenderingContext | null;
}

interface NavigatorWithExtras {
  readonly hardwareConcurrency?: number;
  readonly deviceMemory?: number;
  readonly gpu?: unknown;
}

export interface BenchmarkFrameTicker {
  waitFrames(
    count: number,
    onFrame?: (dtRafMs: number, cpuMs: number, gpuMs: number | null) => void,
  ): Promise<{
    readonly rafDeltasMs: number[];
    readonly cpuDeltasMs: number[];
    readonly gpuDeltasMs: number[];
  }>;
  setFrameWork(callback: ((dtSec: number) => void) | null): void;
  getLastGpuMs(): number | null;
}

export interface BenchmarkRunnerDeps {
  readonly engine: AbstractEngine;
  readonly scene: Scene;
  readonly canvas: HTMLCanvasElement;
  readonly hostContainer: HTMLElement;
  readonly timing: PerfSuiteTimingConfig;
  readonly ticker: BenchmarkFrameTicker;
  readonly checkpointStore: VramCheckpointStore;
  readonly getHostBuildInfo?: () => HostBuildInfo | null;
  readonly isAborted: () => boolean;
  readonly onProgress: (progress: PerfSuiteProgress) => void;
  readonly setBlurTestOverlay: (visible: boolean) => void;
}

export function getWebGL2Context(engine: AbstractEngine): WebGL2RenderingContext | null {
  const gl = (engine as unknown as EngineWithGl)._gl;
  if (!gl) {
    return null;
  }
  if (typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext) {
    return gl;
  }
  if (typeof (gl as Partial<WebGL2RenderingContext>).getParameter === "function") {
    return gl as WebGL2RenderingContext;
  }
  return null;
}

export function isXboxWebViewOrBrowser(
  win: unknown = typeof window !== "undefined" ? window : undefined,
  nav: { readonly userAgent?: string } | undefined = typeof navigator !== "undefined"
    ? navigator
    : undefined,
): boolean {
  if (isXboxHostApp(win)) {
    return true;
  }
  const ua = typeof nav?.userAgent === "string" ? nav.userAgent : "";
  return /\bXbox\b/i.test(ua);
}

export function createGpuTimerProbe(
  gl: WebGL2RenderingContext | null,
  options?: { readonly disabled?: boolean },
): {
  readonly supported: boolean;
  begin(): void;
  end(): void;
  pollCompletedMs(): number | null;
  dispose(): void;
} {
  const noopProbe = {
    supported: false,
    begin() {},
    end() {},
    pollCompletedMs: () => null,
    dispose() {},
  };

  // Xbox WebView2 / Edge ANGLE D3D11 crashes the GPU process (GpuProcessExited) when
  // EXT_disjoint_timer_query_webgl2 queries (TIME_ELAPSED_EXT) are issued. Never enable
  // or execute WebGL timer queries on Xbox.
  if (options?.disabled ?? isXboxWebViewOrBrowser()) {
    return noopProbe;
  }

  if (
    !gl ||
    typeof gl.createQuery !== "function" ||
    typeof gl.beginQuery !== "function" ||
    typeof gl.endQuery !== "function" ||
    (typeof gl.isContextLost === "function" && gl.isContextLost())
  ) {
    return noopProbe;
  }

  let ext: ExtDisjointTimerQueryWebGL2 | null = null;
  try {
    const supportedExts =
      typeof gl.getSupportedExtensions === "function" ? gl.getSupportedExtensions() : null;
    if (supportedExts && !supportedExts.includes("EXT_disjoint_timer_query_webgl2")) {
      return noopProbe;
    }
    ext = gl.getExtension("EXT_disjoint_timer_query_webgl2") as ExtDisjointTimerQueryWebGL2 | null;
  } catch {
    ext = null;
  }
  if (!ext) {
    return noopProbe;
  }

  const pending: WebGLQuery[] = [];
  let activeQuery: WebGLQuery | null = null;
  let broken = false;

  const isLost = (): boolean => typeof gl.isContextLost === "function" && gl.isContextLost();

  return {
    supported: true,
    begin(): void {
      if (broken || activeQuery || pending.length >= 6 || isLost()) {
        return;
      }
      try {
        const query = gl.createQuery() as WebGLQuery | null;
        if (!query) {
          broken = true;
          return;
        }
        gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
        activeQuery = query;
      } catch {
        broken = true;
      }
    },
    end(): void {
      if (broken || !activeQuery || isLost()) {
        activeQuery = null;
        return;
      }
      try {
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        pending.push(activeQuery);
      } catch {
        broken = true;
      } finally {
        activeQuery = null;
      }
    },
    pollCompletedMs(): number | null {
      if (broken || pending.length === 0 || isLost()) {
        return null;
      }
      try {
        const disjoint = Boolean(gl.getParameter(ext.GPU_DISJOINT_EXT));
        if (disjoint) {
          while (pending.length > 0) {
            const q = pending.shift();
            if (q) gl.deleteQuery(q);
          }
          return null;
        }
        const oldest = pending[0];
        if (!oldest) {
          return null;
        }
        const available = Boolean(gl.getQueryParameter(oldest, gl.QUERY_RESULT_AVAILABLE));
        if (!available) {
          return null;
        }
        pending.shift();
        const ns = Number(gl.getQueryParameter(oldest, gl.QUERY_RESULT));
        gl.deleteQuery(oldest);
        if (!Number.isFinite(ns) || ns < 0) {
          return null;
        }
        return ns / 1_000_000;
      } catch {
        broken = true;
        return null;
      }
    },
    dispose(): void {
      if (activeQuery) {
        try {
          gl.endQuery(ext.TIME_ELAPSED_EXT);
          gl.deleteQuery(activeQuery);
        } catch {
          // Ignore teardown errors
        }
        activeQuery = null;
      }
      while (pending.length > 0) {
        const q = pending.shift();
        if (q) {
          try {
            gl.deleteQuery(q);
          } catch {
            // Ignore teardown errors
          }
        }
      }
    },
  };
}

export function probeDeviceCapabilities(
  engine: AbstractEngine,
  canvas: HTMLCanvasElement,
  detectedRefreshHz: number,
  getHostBuildInfo?: () => HostBuildInfo | null,
  options?: { readonly disableTimerQuery?: boolean },
): DeviceCapabilities {
  const gl = getWebGL2Context(engine);
  const webBuild = getWebBuildInfo();
  const hostInfo = getHostBuildInfo?.() ?? null;
  const nav = (typeof navigator !== "undefined" ? navigator : {}) as NavigatorWithExtras;

  let renderer = "Headless / NullEngine";
  let vendor = "Unknown";
  let webglVersion = "NullEngine";
  let maxTextureSize = 0;
  let maxFragmentUniformVectors = 0;
  let maxUniformBufferBindings = 0;
  let maxSamples = 0;
  let maxDrawBuffers = 0;
  let s3tc = false;
  let bptc = false;
  let etc = false;
  let astc = false;
  let timerQueryAvailable = false;

  if (gl) {
    try {
      webglVersion = String(gl.getParameter(gl.VERSION) ?? "WebGL2");
      renderer = String(gl.getParameter(gl.RENDERER) ?? "WebGL2");
      vendor = String(gl.getParameter(gl.VENDOR) ?? "Unknown");
      const debugInfo = gl.getExtension(
        "WEBGL_debug_renderer_info",
      ) as WebGLDebugRendererInfo | null;
      if (debugInfo) {
        const unmaskedRenderer: unknown = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
        const unmaskedVendor: unknown = gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL);
        if (typeof unmaskedRenderer === "string" && unmaskedRenderer.length > 0) {
          renderer = unmaskedRenderer;
        }
        if (typeof unmaskedVendor === "string" && unmaskedVendor.length > 0) {
          vendor = unmaskedVendor;
        }
      }
      maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0;
      maxFragmentUniformVectors = Number(gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS)) || 0;
      maxUniformBufferBindings =
        typeof gl.MAX_UNIFORM_BUFFER_BINDINGS === "number"
          ? Number(gl.getParameter(gl.MAX_UNIFORM_BUFFER_BINDINGS)) || 0
          : 0;
      maxSamples =
        typeof gl.MAX_SAMPLES === "number" ? Number(gl.getParameter(gl.MAX_SAMPLES)) || 0 : 0;
      maxDrawBuffers =
        typeof gl.MAX_DRAW_BUFFERS === "number"
          ? Number(gl.getParameter(gl.MAX_DRAW_BUFFERS)) || 0
          : 0;
      s3tc = Boolean(
        gl.getExtension("WEBGL_compressed_texture_s3tc") ??
        gl.getExtension("WEBGL_compressed_texture_s3tc_srgb"),
      );
      bptc = Boolean(gl.getExtension("EXT_texture_compression_bptc"));
      etc = Boolean(gl.getExtension("WEBGL_compressed_texture_etc"));
      astc = Boolean(gl.getExtension("WEBGL_compressed_texture_astc"));
      const disableTimerQuery = options?.disableTimerQuery ?? isXboxWebViewOrBrowser();
      timerQueryAvailable = disableTimerQuery
        ? false
        : Boolean(gl.getExtension("EXT_disjoint_timer_query_webgl2"));
    } catch {
      // Keep safe defaults if WebGL query throws
    }
  }

  const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
  const cssWidth =
    canvas.clientWidth > 0
      ? canvas.clientWidth
      : typeof window !== "undefined" && window.innerWidth > 0
        ? window.innerWidth
        : 1280;
  const cssHeight =
    canvas.clientHeight > 0
      ? canvas.clientHeight
      : typeof window !== "undefined" && window.innerHeight > 0
        ? window.innerHeight
        : 720;

  return {
    renderer,
    vendor,
    webglVersion,
    maxTextureSize,
    maxFragmentUniformVectors,
    maxUniformBufferBindings,
    maxSamples,
    maxDrawBuffers,
    compressedTextures: { s3tc, bptc, etc, astc },
    timerQueryAvailable,
    webGpuAvailable: typeof nav.gpu === "object" && nav.gpu !== null,
    hardwareConcurrency:
      typeof nav.hardwareConcurrency === "number" && nav.hardwareConcurrency > 0
        ? nav.hardwareConcurrency
        : 0,
    deviceMemoryGb:
      typeof nav.deviceMemory === "number" && Number.isFinite(nav.deviceMemory)
        ? nav.deviceMemory
        : null,
    isXboxHost: isXboxHostApp(),
    viewportCssWidth: Math.round(cssWidth),
    viewportCssHeight: Math.round(cssHeight),
    devicePixelRatio: round2(dpr),
    backingWidth: canvas.width || engine.getRenderWidth(),
    backingHeight: canvas.height || engine.getRenderHeight(),
    detectedRefreshHz,
    webBuildHash: webBuild.gitHash,
    uwpVersion: hostInfo?.version ?? null,
  };
}

function createProceduralEnvironmentCube(scene: Scene, hasWebGL: boolean): RawCubeTexture | null {
  if (!hasWebGL) {
    return null;
  }
  const faceSize = 16;
  const makeFace = (
    topR: number,
    topG: number,
    topB: number,
    botR: number,
    botG: number,
    botB: number,
  ): Uint8Array => {
    const data = new Uint8Array(faceSize * faceSize * 4);
    for (let y = 0; y < faceSize; y += 1) {
      const t = y / (faceSize - 1);
      const r = Math.round(topR + (botR - topR) * t);
      const g = Math.round(topG + (botG - topG) * t);
      const b = Math.round(topB + (botB - topB) * t);
      for (let x = 0; x < faceSize; x += 1) {
        const idx = (y * faceSize + x) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    }
    return data;
  };

  const right = makeFace(120, 165, 220, 48, 56, 66);
  const left = makeFace(105, 148, 200, 44, 52, 62);
  const up = makeFace(185, 215, 250, 150, 190, 235);
  const down = makeFace(48, 52, 58, 30, 34, 40);
  const front = makeFace(135, 175, 225, 52, 58, 68);
  const back = makeFace(95, 132, 180, 40, 46, 56);

  const cube = new RawCubeTexture(
    scene,
    [right, left, up, down, front, back],
    faceSize,
    Constants.TEXTUREFORMAT_RGBA,
    Constants.TEXTURETYPE_UNSIGNED_BYTE,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
  cube.name = "perf-suite-ibl";
  cube.gammaSpace = true;
  cube.sphericalPolynomial = CubeMapToSphericalPolynomialTools.ConvertCubeMapToSphericalPolynomial({
    right,
    left,
    up,
    down,
    front,
    back,
    size: faceSize,
    type: Constants.TEXTURETYPE_UNSIGNED_BYTE,
    format: Constants.TEXTUREFORMAT_RGBA,
    gammaSpace: true,
  });
  return cube;
}

function createProceduralPbrTexture(
  scene: Scene,
  size: number,
  seed: number,
  hasWebGL: boolean,
): RawTexture | null {
  if (!hasWebGL) {
    return null;
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const checker = ((x >> 4) + (y >> 4)) & 1;
      const wave = Math.floor(24 * Math.sin((x + seed) * 0.12) * Math.cos((y - seed) * 0.12));
      const base = checker ? 168 : 96;
      data[idx] = Math.max(20, Math.min(245, base + wave));
      data[idx + 1] = Math.max(20, Math.min(245, base + 18 - wave));
      data[idx + 2] = Math.max(20, Math.min(245, base + 32));
      data[idx + 3] = 255;
    }
  }
  return RawTexture.CreateRGBATexture(
    data,
    size,
    size,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE,
  );
}

class StageResourceBag {
  private readonly meshes: Mesh[] = [];
  private readonly materials: Material[] = [];
  private readonly lights: Light[] = [];
  private readonly textures: BaseTexture[] = [];
  private readonly disposables: (() => void)[] = [];

  trackMesh(mesh: Mesh): Mesh {
    this.meshes.push(mesh);
    return mesh;
  }

  trackMaterial<T extends Material>(material: T): T {
    this.materials.push(material);
    return material;
  }

  trackLight<T extends Light>(light: T): T {
    this.lights.push(light);
    return light;
  }

  trackTexture<T extends BaseTexture>(texture: T): T {
    this.textures.push(texture);
    return texture;
  }

  trackDispose(fn: () => void): void {
    this.disposables.push(fn);
  }

  disposeAll(): void {
    for (let i = this.disposables.length - 1; i >= 0; i -= 1) {
      try {
        this.disposables[i]?.();
      } catch {
        // Best-effort cleanup
      }
    }
    this.disposables.length = 0;

    for (const mesh of this.meshes) {
      try {
        mesh.dispose(false, false);
      } catch {
        // Ignore already-disposed mesh
      }
    }
    this.meshes.length = 0;

    for (const material of this.materials) {
      try {
        material.dispose(true, false);
      } catch {
        // Ignore already-disposed material
      }
    }
    this.materials.length = 0;

    for (const light of this.lights) {
      try {
        light.dispose();
      } catch {
        // Ignore already-disposed light
      }
    }
    this.lights.length = 0;

    for (const texture of this.textures) {
      try {
        texture.dispose();
      } catch {
        // Ignore already-disposed texture
      }
    }
    this.textures.length = 0;
  }
}

export async function runPerfBenchmarkSuite(
  deps: BenchmarkRunnerDeps,
  mode: SuiteRunMode,
): Promise<PerfSuiteReport> {
  const startTimeMs = performance.now();
  const { engine, scene, canvas, hostContainer, timing, ticker, checkpointStore } = deps;
  const gl = getWebGL2Context(engine);
  const hasWebGL = gl !== null;

  const camera = new FreeCamera("perfSuiteCam", new Vector3(0, 7.5, -18), scene);
  camera.setTarget(new Vector3(0, 1.5, 0));
  camera.minZ = 0.25;
  camera.maxZ = 180;
  scene.activeCamera = camera;

  const totalSteps = mode === "vram" ? timing.vramTiersMb.length + 1 : 22;
  let stepCounter = 0;

  const reportProgress = (
    stageTitle: string,
    stepLabel: string,
    liveFps = 0,
    liveCpuMs = 0,
  ): void => {
    deps.onProgress({
      phase: "running",
      runMode: mode,
      currentIndex: Math.min(stepCounter, totalSteps),
      totalSteps,
      stageTitle,
      stepLabel,
      liveFps,
      liveCpuMs,
    });
  };

  const measureCompileFrame = async (stageTitle: string, label: string): Promise<number | null> => {
    reportProgress(stageTitle, `${label} (compiling...)`);
    const sample = await ticker.waitFrames(1);
    if (deps.isAborted()) {
      return null;
    }
    const firstCpu = sample.cpuDeltasMs[0];
    return firstCpu !== undefined ? round2(firstCpu) : null;
  };

  const measureCurrentScene = async (
    id: string,
    label: string,
    loadValue: number,
    loadUnit: string,
    stageTitle: string,
    compileMs: number | null,
    note?: string,
  ): Promise<StepMeasurement> => {
    stepCounter += 1;
    reportProgress(stageTitle, label);
    await ticker.waitFrames(timing.warmupFrames);
    if (deps.isAborted()) {
      const empty = summarizeFrameSamples([], []);
      return {
        ...empty,
        id,
        label,
        loadValue,
        loadUnit,
        compileMs,
        passed60Fps: false,
        ...(note ? { note } : {}),
      };
    }

    let runningRafSum = 0;
    let runningCpuSum = 0;
    let runningCount = 0;
    const sampled = await ticker.waitFrames(timing.sampleFrames, (dtRaf, cpuMs) => {
      runningRafSum += dtRaf;
      runningCpuSum += cpuMs;
      runningCount += 1;
      if (runningCount % 10 === 0 || runningCount === timing.sampleFrames) {
        const avgRaf = runningRafSum / runningCount;
        const avgCpu = runningCpuSum / runningCount;
        reportProgress(stageTitle, label, avgRaf > 0 ? round1(1000 / avgRaf) : 0, round2(avgCpu));
      }
    });

    const summary = summarizeFrameSamples(
      sampled.rafDeltasMs,
      sampled.cpuDeltasMs,
      sampled.gpuDeltasMs,
    );
    return {
      ...summary,
      id,
      label,
      loadValue,
      loadUnit,
      compileMs,
      passed60Fps: isStepHolding60Fps(summary.p95RafMs, summary.fps, summary.p50RafMs),
      ...(note ? { note } : {}),
    };
  };

  // Stage 0: Capabilities & Refresh Rate Probe
  reportProgress("Capabilities & Display", "Probing WebGL2 caps & refresh rate");
  const refreshProbe = await ticker.waitFrames(timing.refreshProbeFrames);
  const detectedRefreshHz = detectRefreshRateHz(refreshProbe.rafDeltasMs);
  const capabilities = probeDeviceCapabilities(
    engine,
    canvas,
    detectedRefreshHz,
    deps.getHostBuildInfo,
  );

  const sections: SuiteSectionResult[] = [];
  let vramCheckpoint: VramCheckpoint | null = checkpointStore.load();

  try {
    if (mode === "vram") {
      const vramResult = await runVramStressStage(deps, hasWebGL, gl, reportProgress, () => {
        stepCounter += 1;
      });
      sections.push(vramResult.section);
      vramCheckpoint = vramResult.checkpoint;
    } else {
      // 1. Deterministic CPU Baseline
      if (!deps.isAborted()) {
        sections.push(
          await runCpuBaselineStage(timing, ticker, reportProgress, () => {
            stepCounter += 1;
          }),
        );
      }

      // 2. Draw Call Ladder
      if (!deps.isAborted()) {
        sections.push(
          await runDrawCallStage(scene, timing, ticker, deps.isAborted, measureCurrentScene),
        );
      }

      // 3. Triangle Throughput Ladder
      if (!deps.isAborted()) {
        sections.push(
          await runTriangleStage(scene, timing, ticker, deps.isAborted, measureCurrentScene),
        );
      }

      // 4. Lighting & Shader Scaling (Forward 4/6/8 + Clustered 24/48)
      if (!deps.isAborted()) {
        sections.push(
          await runLightingStage(
            scene,
            hasWebGL,
            ticker,
            deps.isAborted,
            measureCompileFrame,
            measureCurrentScene,
          ),
        );
      }

      // 5. Shadows, Post-FX & Compositor Blur Matrix
      if (!deps.isAborted()) {
        sections.push(
          await runPostFxStage(
            scene,
            camera,
            hasWebGL,
            ticker,
            deps.isAborted,
            deps.setBlurTestOverlay,
            measureCompileFrame,
            measureCurrentScene,
          ),
        );
      }

      // 6. Combined Realistic Heavy Scene
      if (!deps.isAborted()) {
        sections.push(
          await runCombinedHeavyStage(
            scene,
            camera,
            hasWebGL,
            ticker,
            measureCompileFrame,
            measureCurrentScene,
          ),
        );
      }

      // 7. 2D Canvas / Excalibur Sprite Blit Probe
      if (!deps.isAborted()) {
        sections.push(
          await runCanvas2dStage(
            hostContainer,
            timing,
            ticker,
            deps.isAborted,
            reportProgress,
            () => {
              stepCounter += 1;
            },
          ),
        );
      }
    }
  } finally {
    ticker.setFrameWork(null);
    deps.setBlurTestOverlay(false);
    scene.environmentTexture = null;
  }

  const totalDurationSec = round1((performance.now() - startTimeMs) / 1000);
  return {
    runMode: mode,
    capabilities,
    sections,
    vramCheckpoint,
    totalDurationSec,
    completedAtIso: new Date().toISOString(),
    aborted: deps.isAborted(),
  };
}

async function runCpuBaselineStage(
  timing: PerfSuiteTimingConfig,
  ticker: BenchmarkFrameTicker,
  reportProgress: (stage: string, step: string, fps?: number, cpuMs?: number) => void,
  bumpStep: () => void,
): Promise<SuiteSectionResult> {
  bumpStep();
  const label = `${formatCountCompact(timing.cpuWorkUnitsPerFrame)} ops/frame`;
  reportProgress("CPU Baseline (JS Main Thread)", label);

  const workDurationsMs: number[] = [];
  let checksum = 0;

  ticker.setFrameWork(() => {
    const t0 = performance.now();
    checksum += runDeterministicCpuWorkload(timing.cpuWorkUnitsPerFrame);
    workDurationsMs.push(performance.now() - t0);
  });

  await ticker.waitFrames(timing.warmupFrames);
  workDurationsMs.length = 0;
  const sampled = await ticker.waitFrames(timing.cpuSampleFrames);
  ticker.setFrameWork(null);

  // Use workDurationsMs directly for pure JS timing (excluding Babylon scene overhead)
  const summary = summarizeFrameSamples(sampled.rafDeltasMs, workDurationsMs);
  const opsPerMs =
    summary.p50CpuMs > 0 ? Math.round(timing.cpuWorkUnitsPerFrame / summary.p50CpuMs) : 0;
  const step: StepMeasurement = {
    ...summary,
    id: "cpu-baseline",
    label,
    loadValue: timing.cpuWorkUnitsPerFrame,
    loadUnit: "ops",
    compileMs: null,
    passed60Fps: summary.p95CpuMs <= 8.0,
    note: `chk=${(checksum % 10).toFixed(1)} · ${formatCountCompact(opsPerMs)} ops/ms`,
  };

  return {
    id: "cpu",
    title: "JS Main-Thread CPU",
    headline: `${String(summary.p50CpuMs)} ms p50 · ${formatCountCompact(opsPerMs)} ops/ms`,
    detailSummary: `p95 ${String(summary.p95CpuMs)} ms (${formatCountCompact(timing.cpuWorkUnitsPerFrame)} ops)`,
    status: summary.p95CpuMs <= 8.0 ? "pass" : summary.p95CpuMs <= 12.8 ? "warn" : "fail",
    steps: [step],
  };
}

async function runDrawCallStage(
  scene: Scene,
  timing: PerfSuiteTimingConfig,
  ticker: BenchmarkFrameTicker,
  isAborted: () => boolean,
  measureStep: (
    id: string,
    label: string,
    loadValue: number,
    loadUnit: string,
    stageTitle: string,
    compileMs: number | null,
    note?: string,
  ) => Promise<StepMeasurement>,
): Promise<SuiteSectionResult> {
  const bag = new StageResourceBag();
  const steps: StepMeasurement[] = [];

  try {
    const hemi = bag.trackLight(new HemisphericLight("dcHemi", new Vector3(0.3, 1, -0.4), scene));
    hemi.intensity = 0.85;
    const dir = bag.trackLight(new DirectionalLight("dcDir", new Vector3(-0.5, -1, 0.5), scene));
    dir.intensity = 0.7;

    const palette: StandardMaterial[] = [];
    for (let i = 0; i < 6; i += 1) {
      const mat = bag.trackMaterial(new StandardMaterial(`dcMat_${String(i)}`, scene));
      mat.diffuseColor = Color3.FromHSV((i * 55) % 360, 0.55, 0.78);
      mat.specularColor = new Color3(0.18, 0.18, 0.18);
      palette.push(mat);
    }

    const meshes: Mesh[] = [];
    let angle = 0;
    ticker.setFrameWork((dtSec) => {
      angle += dtSec * 0.9;
      for (let i = 0; i < meshes.length; i += 1) {
        const m = meshes[i];
        if (m) {
          m.rotation.y = angle + (i % 7) * 0.25;
        }
      }
    });

    for (const targetCount of timing.drawCallTiers) {
      if (isAborted()) break;
      const cols = Math.ceil(Math.sqrt(targetCount));
      while (meshes.length < targetCount) {
        const idx = meshes.length;
        const row = Math.floor(idx / cols);
        const col = idx % cols;
        const box = bag.trackMesh(CreateBox(`dcBox_${String(idx)}`, { size: 0.42 }, scene));
        box.position.set(
          (col - cols / 2) * 0.68,
          ((idx % 5) - 2) * 0.55 + 1.5,
          (row - cols / 2) * 0.68 + 6,
        );
        box.material = palette[idx % palette.length] ?? null;
        box.alwaysSelectAsActiveMesh = true;
        meshes.push(box);
      }

      const measurement = await measureStep(
        `draw-calls-${String(targetCount)}`,
        `${String(targetCount)} draw calls`,
        targetCount,
        "DC",
        "Draw Call Ladder (ANGLE CPU)",
        null,
      );
      steps.push(measurement);

      if (measurement.p95RafMs > EARLY_STOP_P95_MS) {
        break;
      }
    }
  } finally {
    ticker.setFrameWork(null);
    bag.disposeAll();
  }

  const knee = findHighestPassingStep(steps);
  const peak = steps[steps.length - 1];
  const kneeText = knee
    ? `>= ${String(knee.loadValue)} DC @ 60fps`
    : `< ${String(timing.drawCallTiers[0] ?? 150)} DC @ 60fps`;
  const timingText = knee
    ? `p95 ${String(knee.p95RafMs)} ms · CPU ${String(knee.p95CpuMs)} ms`
    : peak
      ? `p95 ${String(peak.p95RafMs)} ms · CPU ${String(peak.p95CpuMs)} ms`
      : "aborted";

  return {
    id: "drawCalls",
    title: "Draw Call Ceiling",
    headline: kneeText,
    detailSummary: timingText,
    status:
      knee && knee.loadValue >= 500 ? "pass" : knee && knee.loadValue >= 300 ? "warn" : "fail",
    steps,
  };
}

async function runTriangleStage(
  scene: Scene,
  timing: PerfSuiteTimingConfig,
  ticker: BenchmarkFrameTicker,
  isAborted: () => boolean,
  measureStep: (
    id: string,
    label: string,
    loadValue: number,
    loadUnit: string,
    stageTitle: string,
    compileMs: number | null,
    note?: string,
  ) => Promise<StepMeasurement>,
): Promise<SuiteSectionResult> {
  const bag = new StageResourceBag();
  const steps: StepMeasurement[] = [];

  try {
    const hemi = bag.trackLight(new HemisphericLight("triHemi", new Vector3(0, 1, 0), scene));
    hemi.intensity = 0.7;
    const dir = bag.trackLight(new DirectionalLight("triDir", new Vector3(-0.6, -1, 0.4), scene));
    dir.intensity = 0.9;

    const mat = bag.trackMaterial(new StandardMaterial("triMat", scene));
    mat.diffuseColor = new Color3(0.32, 0.72, 0.46);
    mat.specularColor = new Color3(0.35, 0.35, 0.35);

    // 32-segment UV sphere ≈ 2,048 triangles per thin instance (1 draw call total!)
    const sphere = bag.trackMesh(CreateSphere("triProto", { diameter: 0.72, segments: 32 }, scene));
    sphere.material = mat;
    sphere.alwaysSelectAsActiveMesh = true;
    const trisPerInstance = Math.max(1, Math.floor(sphere.getTotalIndices() / 3));

    let spin = 0;
    ticker.setFrameWork((dtSec) => {
      spin += dtSec * 0.45;
      sphere.rotation.y = spin;
    });

    for (const targetTris of timing.triangleTiers) {
      if (isAborted()) break;
      const instanceCount = Math.max(1, Math.ceil(targetTris / trisPerInstance));
      const actualTris = instanceCount * trisPerInstance;
      const matrices = new Float32Array(instanceCount * 16);
      const cols = Math.ceil(Math.sqrt(instanceCount));
      const tmp = new Matrix();
      const scale = new Vector3(1, 1, 1);
      const rot = Quaternion.Identity();
      const pos = new Vector3();

      for (let i = 0; i < instanceCount; i += 1) {
        const col = i % cols;
        const row = Math.floor(i / cols);
        pos.set(
          (col - cols / 2) * 0.85,
          Math.sin(i * 0.6) * 1.4 + 1.5,
          (row - cols / 2) * 0.85 + 6,
        );
        Matrix.ComposeToRef(scale, rot, pos, tmp);
        tmp.copyToArray(matrices, i * 16);
      }
      sphere.thinInstanceSetBuffer("matrix", matrices, 16, true);
      sphere.thinInstanceRefreshBoundingInfo(false);

      const measurement = await measureStep(
        `tris-${formatCountCompact(targetTris)}`,
        `${formatCountCompact(actualTris)} tris (${String(instanceCount)} inst)`,
        actualTris,
        "tris",
        "Triangle Throughput (RDNA 2 GPU)",
        null,
      );
      steps.push(measurement);

      if (measurement.p95RafMs > EARLY_STOP_P95_MS) {
        break;
      }
    }
  } finally {
    ticker.setFrameWork(null);
    bag.disposeAll();
  }

  const knee = findHighestPassingStep(steps);
  const peak = steps[steps.length - 1];
  const kneeText = knee
    ? `>= ${formatCountCompact(knee.loadValue)} tris @ 60fps`
    : `< ${formatCountCompact(timing.triangleTiers[0] ?? 150_000)} tris @ 60fps`;
  const gpuNote =
    knee?.p50GpuMs !== null && knee?.p50GpuMs !== undefined
      ? ` · GPU ${String(knee.p50GpuMs)} ms`
      : "";
  const timingText = knee
    ? `p95 ${String(knee.p95RafMs)} ms · CPU ${String(knee.p95CpuMs)} ms${gpuNote}`
    : peak
      ? `p95 ${String(peak.p95RafMs)} ms · CPU ${String(peak.p95CpuMs)} ms`
      : "aborted";

  return {
    id: "triangles",
    title: "Triangle Throughput",
    headline: kneeText,
    detailSummary: timingText,
    status:
      knee && knee.loadValue >= 600_000
        ? "pass"
        : knee && knee.loadValue >= 300_000
          ? "warn"
          : "fail",
    steps,
  };
}

async function runLightingStage(
  scene: Scene,
  hasWebGL: boolean,
  ticker: BenchmarkFrameTicker,
  isAborted: () => boolean,
  measureCompileFrame: (stageTitle: string, label: string) => Promise<number | null>,
  measureStep: (
    id: string,
    label: string,
    loadValue: number,
    loadUnit: string,
    stageTitle: string,
    compileMs: number | null,
    note?: string,
  ) => Promise<StepMeasurement>,
): Promise<SuiteSectionResult> {
  const bag = new StageResourceBag();
  const steps: StepMeasurement[] = [];

  try {
    const ibl = createProceduralEnvironmentCube(scene, hasWebGL);
    if (ibl) {
      bag.trackTexture(ibl);
      scene.environmentTexture = ibl;
    }

    const albedo = createProceduralPbrTexture(scene, 256, 7, hasWebGL);
    if (albedo) {
      bag.trackTexture(albedo);
    }
    const floor = bag.trackMesh(
      CreateGround("litFloor", { width: 28, height: 28, subdivisions: 24 }, scene),
    );
    const spheres: Mesh[] = [];
    for (let i = 0; i < 36; i += 1) {
      const col = i % 6;
      const row = Math.floor(i / 6);
      const s = bag.trackMesh(
        CreateSphere(`litSphere_${String(i)}`, { diameter: 1.35, segments: 24 }, scene),
      );
      s.position.set((col - 2.5) * 3.0, 1.1, (row - 2.5) * 3.0 + 3);
      spheres.push(s);
    }

    let phase = 0;
    const activeLights: PointLight[] = [];
    ticker.setFrameWork((dtSec) => {
      phase += dtSec * 1.4;
      for (let i = 0; i < activeLights.length; i += 1) {
        const light = activeLights[i];
        if (!light) continue;
        const a = phase + (i / Math.max(1, activeLights.length)) * Math.PI * 2;
        const radius = 6 + (i % 3) * 2.5;
        light.position.set(
          Math.cos(a) * radius,
          3.2 + Math.sin(a * 2) * 0.8,
          Math.sin(a) * radius + 3,
        );
      }
    });

    const assignFreshPbr = (maxLights: number, suffix: string): PBRMaterial => {
      const mat = bag.trackMaterial(new PBRMaterial(`litPbr_${suffix}`, scene));
      mat.albedoTexture = albedo;
      mat.metallic = 0.25;
      mat.roughness = 0.48;
      mat.maxSimultaneousLights = maxLights;
      floor.material = mat;
      for (const s of spheres) {
        s.material = mat;
      }
      return mat;
    };

    // Forward lighting tiers: 4, 6, 8 simultaneous lights
    const hemi = bag.trackLight(new HemisphericLight("litHemi", new Vector3(0, 1, 0), scene));
    hemi.intensity = 0.35;

    for (const lightCount of [4, 6, 8]) {
      if (isAborted()) break;
      const neededPoints = Math.max(1, lightCount - 1);
      while (activeLights.length < neededPoints) {
        const idx = activeLights.length;
        const pt = bag.trackLight(
          new PointLight(`litPt_${String(idx)}`, new Vector3(0, 3, 0), scene),
        );
        pt.diffuse = Color3.FromHSV((idx * 47) % 360, 0.75, 1);
        pt.intensity = 18;
        pt.range = 16;
        activeLights.push(pt);
      }

      assignFreshPbr(lightCount, `fwd_${String(lightCount)}`);
      const compileMs = await measureCompileFrame(
        "Lighting & Shader Scaling",
        `Forward PBR ${String(lightCount)} lights`,
      );
      if (isAborted()) break;

      const step = await measureStep(
        `lights-fwd-${String(lightCount)}`,
        `Forward PBR ${String(lightCount)} lights`,
        lightCount,
        "lights",
        "Lighting & Shader Scaling",
        compileMs,
      );
      steps.push(step);
    }

    // Babylon 9 ClusteredLightContainer (Forward+) test: 24 & 48 dynamic point lights
    if (!isAborted() && hasWebGL) {
      // Clear forward point lights before building clustered container
      for (const pt of activeLights) {
        pt.dispose();
      }
      activeLights.length = 0;

      for (const clusterCount of [24, 48]) {
        if (isAborted()) break;
        const clusterLights: PointLight[] = [];
        let container: ClusteredLightContainer | null = null;
        try {
          for (let i = 0; i < clusterCount; i += 1) {
            const pt = new PointLight(
              `clPt_${String(clusterCount)}_${String(i)}`,
              new Vector3(0, 3, 0),
              scene,
            );
            pt.diffuse = Color3.FromHSV((i * 29) % 360, 0.8, 1);
            pt.intensity = 12;
            pt.range = 12;
            clusterLights.push(pt);
            activeLights.push(pt);
          }

          container = new ClusteredLightContainer(
            `perfCluster_${String(clusterCount)}`,
            clusterLights,
            scene,
          );
          if (!container.isSupported) {
            steps.push({
              ...summarizeFrameSamples([], []),
              id: `lights-clustered-${String(clusterCount)}`,
              label: `Clustered ${String(clusterCount)} lights`,
              loadValue: clusterCount,
              loadUnit: "lights",
              compileMs: null,
              passed60Fps: false,
              note: "ClusteredLightContainer unsupported",
            });
            break;
          }

          assignFreshPbr(4, `clustered_${String(clusterCount)}`);
          const compileMs = await measureCompileFrame(
            "Lighting & Shader Scaling",
            `Clustered ${String(clusterCount)} lights`,
          );
          if (isAborted()) break;

          const step = await measureStep(
            `lights-clustered-${String(clusterCount)}`,
            `Clustered ${String(clusterCount)} lights`,
            clusterCount,
            "lights",
            "Lighting & Shader Scaling",
            compileMs,
          );
          steps.push(step);
        } catch (error) {
          steps.push({
            ...summarizeFrameSamples([], []),
            id: `lights-clustered-${String(clusterCount)}`,
            label: `Clustered ${String(clusterCount)} lights`,
            loadValue: clusterCount,
            loadUnit: "lights",
            compileMs: null,
            passed60Fps: false,
            note: error instanceof Error ? error.message.slice(0, 40) : "unsupported",
          });
          break;
        } finally {
          if (container) {
            container.dispose();
          } else {
            for (const pt of clusterLights) {
              pt.dispose();
            }
          }
          activeLights.length = 0;
        }
      }
    }
  } finally {
    ticker.setFrameWork(null);
    scene.environmentTexture = null;
    bag.disposeAll();
  }

  const fwdSteps = steps.filter((s) => s.id.startsWith("lights-fwd-"));
  const clSteps = steps.filter((s) => s.id.startsWith("lights-clustered-"));
  const bestFwd = findHighestPassingStep(fwdSteps);
  const bestCl = findHighestPassingStep(clSteps);

  const fwdSummary = bestFwd ? `Fwd ${String(bestFwd.loadValue)}L` : "Fwd <4L";
  const clSummary = bestCl
    ? `Cluster ${String(bestCl.loadValue)}L OK`
    : clSteps.length > 0
      ? "Cluster N/A"
      : "Cluster skipped";
  const peakCompile = Math.max(0, ...steps.map((s) => s.compileMs ?? 0));

  return {
    id: "lighting",
    title: "Lighting & Shaders",
    headline: `${fwdSummary} · ${clSummary}`,
    detailSummary: `max compile ${String(round1(peakCompile))} ms`,
    status: bestFwd && bestFwd.loadValue >= 6 ? "pass" : bestFwd ? "warn" : "fail",
    steps,
  };
}

async function runPostFxStage(
  scene: Scene,
  camera: FreeCamera,
  hasWebGL: boolean,
  ticker: BenchmarkFrameTicker,
  isAborted: () => boolean,
  setBlurTestOverlay: (visible: boolean) => void,
  measureCompileFrame: (stageTitle: string, label: string) => Promise<number | null>,
  measureStep: (
    id: string,
    label: string,
    loadValue: number,
    loadUnit: string,
    stageTitle: string,
    compileMs: number | null,
    note?: string,
  ) => Promise<StepMeasurement>,
): Promise<SuiteSectionResult> {
  const bag = new StageResourceBag();
  const steps: StepMeasurement[] = [];

  try {
    const ibl = createProceduralEnvironmentCube(scene, hasWebGL);
    if (ibl) {
      bag.trackTexture(ibl);
      scene.environmentTexture = ibl;
    }

    const hemi = bag.trackLight(new HemisphericLight("fxHemi", new Vector3(0, 1, 0), scene));
    hemi.intensity = 0.45;
    const sun = bag.trackLight(new DirectionalLight("fxSun", new Vector3(-0.55, -1, 0.45), scene));
    sun.position = new Vector3(14, 24, -12);
    sun.intensity = 1.45;
    sun.shadowMinZ = 1;
    sun.shadowMaxZ = 65;

    const tex = createProceduralPbrTexture(scene, 512, 19, hasWebGL);
    if (tex) {
      bag.trackTexture(tex);
    }
    const mat = bag.trackMaterial(new PBRMaterial("fxMat", scene));
    mat.albedoTexture = tex;
    mat.metallic = 0.35;
    mat.roughness = 0.42;

    const ground = bag.trackMesh(
      CreateGround("fxGround", { width: 36, height: 36, subdivisions: 20 }, scene),
    );
    ground.material = mat;
    ground.receiveShadows = true;

    const props: Mesh[] = [];
    for (let i = 0; i < 64; i += 1) {
      const col = i % 8;
      const row = Math.floor(i / 8);
      const m = bag.trackMesh(
        i % 2 === 0
          ? CreateSphere(`fxProp_${String(i)}`, { diameter: 1.4, segments: 24 }, scene)
          : CreateBox(`fxProp_${String(i)}`, { size: 1.35 }, scene),
      );
      m.position.set((col - 3.5) * 2.6, 1.0 + (i % 3) * 0.45, (row - 3.5) * 2.6 + 3);
      m.material = mat;
      m.receiveShadows = true;
      props.push(m);
    }

    let spin = 0;
    ticker.setFrameWork((dtSec) => {
      spin += dtSec * 0.8;
      for (let i = 0; i < props.length; i += 1) {
        const p = props[i];
        if (p) p.rotation.y = spin + i * 0.1;
      }
    });

    // 1. Baseline PBR + IBL
    const baseStep = await measureStep(
      "fx-base",
      "Base PBR + IBL",
      1,
      "pass",
      "Post-FX & Compositor Matrix",
      null,
    );
    steps.push(baseStep);

    // 2. + 1024px PCF ShadowGenerator
    if (!isAborted() && hasWebGL) {
      let sg: ShadowGenerator | null = null;
      try {
        sg = new ShadowGenerator(1024, sun);
        sg.usePercentageCloserFiltering = true;
        sg.filteringQuality = ShadowGenerator.QUALITY_LOW;
        for (const p of props) {
          sg.addShadowCaster(p, false);
        }
        const compileMs = await measureCompileFrame(
          "Post-FX & Compositor Matrix",
          "+ 1024px PCF Shadows",
        );
        if (!isAborted()) {
          steps.push(
            await measureStep(
              "fx-pcf1024",
              "+ 1024px PCF Shadows",
              1024,
              "px",
              "Post-FX & Compositor Matrix",
              compileMs,
            ),
          );
        }
      } finally {
        sg?.dispose();
      }
    }

    // 3. + 2048px 2-Cascade CSM
    if (!isAborted() && hasWebGL) {
      let csm: CascadedShadowGenerator | null = null;
      try {
        csm = new CascadedShadowGenerator(2048, sun);
        csm.numCascades = 2;
        csm.stabilizeCascades = true;
        csm.usePercentageCloserFiltering = true;
        csm.filteringQuality = ShadowGenerator.QUALITY_LOW;
        csm.shadowMaxZ = 55;
        for (const p of props) {
          csm.addShadowCaster(p, false);
        }
        const compileMs = await measureCompileFrame(
          "Post-FX & Compositor Matrix",
          "+ 2048px 2-Cascade CSM",
        );
        if (!isAborted()) {
          steps.push(
            await measureStep(
              "fx-csm2048",
              "+ 2048px 2-Cascade CSM",
              2048,
              "px",
              "Post-FX & Compositor Matrix",
              compileMs,
            ),
          );
        }
      } finally {
        csm?.dispose();
      }
    }

    // 4. + HDR DefaultRenderingPipeline (ACES + Half-Res Bloom + FXAA)
    if (!isAborted() && hasWebGL) {
      let pipeline: DefaultRenderingPipeline | null = null;
      try {
        pipeline = new DefaultRenderingPipeline("fxHdrPipe", true, scene, [camera]);
        pipeline.imageProcessingEnabled = true;
        pipeline.imageProcessing.toneMappingEnabled = true;
        pipeline.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
        pipeline.bloomEnabled = true;
        pipeline.bloomScale = 0.5;
        pipeline.bloomKernel = 32;
        pipeline.bloomWeight = 0.25;
        pipeline.fxaaEnabled = true;
        const compileMs = await measureCompileFrame(
          "Post-FX & Compositor Matrix",
          "+ HDR ACES + Bloom + FXAA",
        );
        if (!isAborted()) {
          steps.push(
            await measureStep(
              "fx-aces-bloom",
              "+ HDR ACES + Bloom + FXAA",
              1,
              "pipe",
              "Post-FX & Compositor Matrix",
              compileMs,
            ),
          );
        }
      } finally {
        pipeline?.dispose();
      }
    }

    // 5. + Half-Res SSAO2
    if (!isAborted() && hasWebGL && SSAO2RenderingPipeline.IsSupported) {
      let ssao: SSAO2RenderingPipeline | null = null;
      try {
        ssao = new SSAO2RenderingPipeline(
          "fxSsao2",
          scene,
          { ssaoRatio: 0.5, blurRatio: 0.5 },
          [camera],
          false,
        );
        ssao.radius = 1.6;
        ssao.totalStrength = 1.0;
        ssao.samples = 8;
        ssao.expensiveBlur = false;
        const compileMs = await measureCompileFrame(
          "Post-FX & Compositor Matrix",
          "+ Half-Res SSAO2",
        );
        if (!isAborted()) {
          steps.push(
            await measureStep(
              "fx-ssao2",
              "+ Half-Res SSAO2",
              8,
              "samp",
              "Post-FX & Compositor Matrix",
              compileMs,
            ),
          );
        }
      } catch {
        // Skip SSAO2 if driver fails MRT pre-pass
      } finally {
        ssao?.dispose();
        scene.disablePrePassRenderer();
      }
    }

    // 6. + CSS backdrop-filter: blur(12px) HUD overlay over live WebGL2 canvas
    if (!isAborted()) {
      setBlurTestOverlay(true);
      try {
        steps.push(
          await measureStep(
            "fx-css-blur",
            "+ CSS backdrop-filter blur",
            12,
            "px",
            "Post-FX & Compositor Matrix",
            null,
          ),
        );
      } finally {
        setBlurTestOverlay(false);
      }
    }
  } finally {
    ticker.setFrameWork(null);
    setBlurTestOverlay(false);
    scene.environmentTexture = null;
    bag.disposeAll();
  }

  const byId = new Map(steps.map((s) => [s.id, s]));
  const base = byId.get("fx-base");
  const csm = byId.get("fx-csm2048");
  const hdr = byId.get("fx-aces-bloom");
  const ssao = byId.get("fx-ssao2");
  const blur = byId.get("fx-css-blur");

  const flag = (label: string, s: StepMeasurement | undefined): string =>
    s ? `${label}:${s.passed60Fps ? "60" : `${String(round1(s.fps))}f`}` : `${label}:-`;

  const headline = [
    flag("CSM", csm),
    flag("HDR", hdr),
    flag("SSAO", ssao),
    flag("Blur", blur),
  ].join(" · ");

  const worst = steps.reduce<StepMeasurement | null>(
    (acc, s) => (!acc || s.p95RafMs > acc.p95RafMs ? s : acc),
    null,
  );
  const allCorePass = [csm, hdr].every((s) => !s || s.passed60Fps);

  const gpuSummary =
    base?.p50GpuMs !== null &&
    base?.p50GpuMs !== undefined &&
    csm?.p50GpuMs !== null &&
    csm?.p50GpuMs !== undefined &&
    hdr?.p50GpuMs !== null &&
    hdr?.p50GpuMs !== undefined
      ? `GPU: base ${String(base.p50GpuMs)} / CSM ${String(csm.p50GpuMs)} / HDR ${String(hdr.p50GpuMs)}${ssao?.p50GpuMs !== null && ssao?.p50GpuMs !== undefined ? ` / SSAO ${String(ssao.p50GpuMs)}` : ""} ms`
      : worst
        ? `worst: ${worst.label.replace(/^\+\s*/, "")} (${String(worst.p95RafMs)} ms)`
        : "no samples";

  return {
    id: "postFx",
    title: "Shadows, Post-FX & Blur",
    headline,
    detailSummary: gpuSummary,
    status: allCorePass ? (blur && !blur.passed60Fps ? "warn" : "pass") : "warn",
    steps,
  };
}

async function runCombinedHeavyStage(
  scene: Scene,
  camera: FreeCamera,
  hasWebGL: boolean,
  ticker: BenchmarkFrameTicker,
  measureCompileFrame: (stageTitle: string, label: string) => Promise<number | null>,
  measureStep: (
    id: string,
    label: string,
    loadValue: number,
    loadUnit: string,
    stageTitle: string,
    compileMs: number | null,
    note?: string,
  ) => Promise<StepMeasurement>,
): Promise<SuiteSectionResult> {
  const bag = new StageResourceBag();
  let step: StepMeasurement;

  try {
    const ibl = createProceduralEnvironmentCube(scene, hasWebGL);
    if (ibl) {
      bag.trackTexture(ibl);
      scene.environmentTexture = ibl;
    }

    const hemi = bag.trackLight(new HemisphericLight("cmbHemi", new Vector3(0, 1, 0), scene));
    hemi.intensity = 0.4;
    const sun = bag.trackLight(new DirectionalLight("cmbSun", new Vector3(-0.6, -1, 0.5), scene));
    sun.position = new Vector3(16, 26, -14);
    sun.intensity = 1.4;
    sun.shadowMinZ = 1;
    sun.shadowMaxZ = 65;

    const pt1 = bag.trackLight(new PointLight("cmbPt1", new Vector3(-6, 4, 2), scene));
    pt1.diffuse = new Color3(1, 0.62, 0.28);
    pt1.intensity = 14;
    const pt2 = bag.trackLight(new PointLight("cmbPt2", new Vector3(6, 4, 5), scene));
    pt2.diffuse = new Color3(0.32, 0.72, 1);
    pt2.intensity = 14;

    const tex = createProceduralPbrTexture(scene, 512, 33, hasWebGL);
    if (tex) {
      bag.trackTexture(tex);
    }
    const mat = bag.trackMaterial(new PBRMaterial("cmbMat", scene));
    mat.albedoTexture = tex;
    mat.metallic = 0.3;
    mat.roughness = 0.45;
    mat.maxSimultaneousLights = 4;

    const ground = bag.trackMesh(
      CreateGround("cmbGround", { width: 40, height: 40, subdivisions: 24 }, scene),
    );
    ground.material = mat;
    ground.receiveShadows = true;

    // 250 unbatched prop draw calls + instanced hero foliage (~350k tris total)
    const dynamicProps: Mesh[] = [];
    for (let i = 0; i < 250; i += 1) {
      const col = i % 16;
      const row = Math.floor(i / 16);
      const b = bag.trackMesh(CreateBox(`cmbBox_${String(i)}`, { size: 0.72 }, scene));
      b.position.set((col - 7.5) * 1.6, 0.5 + (i % 3) * 0.45, (row - 7.5) * 1.6 + 6);
      b.material = mat;
      b.alwaysSelectAsActiveMesh = true;
      dynamicProps.push(b);
    }

    const instProto = bag.trackMesh(
      CreateSphere("cmbInstProto", { diameter: 0.85, segments: 28 }, scene),
    );
    instProto.material = mat;
    instProto.alwaysSelectAsActiveMesh = true;
    const trisPerInst = Math.max(1, Math.floor(instProto.getTotalIndices() / 3));
    const instCount = Math.ceil(320_000 / trisPerInst);
    const matrices = new Float32Array(instCount * 16);
    const tmp = new Matrix();
    const scale = new Vector3(1, 1, 1);
    const rot = Quaternion.Identity();
    const pos = new Vector3();
    for (let i = 0; i < instCount; i += 1) {
      const col = i % 16;
      const row = Math.floor(i / 16);
      pos.set((col - 7.5) * 1.7, 2.3 + (i % 2) * 0.6, (row - 7.5) * 1.7 + 7);
      Matrix.ComposeToRef(scale, rot, pos, tmp);
      tmp.copyToArray(matrices, i * 16);
    }
    instProto.thinInstanceSetBuffer("matrix", matrices, 16, true);
    const approxTris = instCount * trisPerInst + dynamicProps.length * 12;

    if (hasWebGL) {
      const sg = new ShadowGenerator(1024, sun);
      sg.usePercentageCloserFiltering = true;
      sg.filteringQuality = ShadowGenerator.QUALITY_LOW;
      for (let i = 0; i < Math.min(80, dynamicProps.length); i += 1) {
        const mesh = dynamicProps[i];
        if (mesh) sg.addShadowCaster(mesh, false);
      }
      bag.trackDispose(() => {
        sg.dispose();
      });

      const pipe = new DefaultRenderingPipeline("cmbHdrPipe", true, scene, [camera]);
      pipe.imageProcessingEnabled = true;
      pipe.imageProcessing.toneMappingEnabled = true;
      pipe.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
      pipe.bloomEnabled = true;
      pipe.bloomScale = 0.5;
      pipe.fxaaEnabled = true;
      bag.trackDispose(() => {
        pipe.dispose();
      });
    }

    let t = 0;
    ticker.setFrameWork((dtSec) => {
      t += dtSec;
      for (let i = 0; i < dynamicProps.length; i += 1) {
        const p = dynamicProps[i];
        if (p) p.rotation.y = t * 0.7 + i * 0.05;
      }
      pt1.position.x = Math.cos(t) * 7;
      pt2.position.z = Math.sin(t) * 7 + 4;
    });

    const compileMs = await measureCompileFrame(
      "Combined Heavy Game Scene",
      `~252 DC + ${formatCountCompact(approxTris)} tris + PBR/PCF/HDR`,
    );

    step = await measureStep(
      "combined-heavy",
      `~252 DC + ${formatCountCompact(approxTris)} tris + PBR/PCF/HDR`,
      approxTris,
      "tris",
      "Combined Heavy Game Scene",
      compileMs,
    );
  } finally {
    ticker.setFrameWork(null);
    scene.environmentTexture = null;
    bag.disposeAll();
  }

  return {
    id: "combined",
    title: "Combined Heavy 3D",
    headline: `${String(step.fps)} FPS · p95 ${String(step.p95RafMs)} ms`,
    detailSummary: `CPU ${String(step.p95CpuMs)} ms · compile ${String(step.compileMs ?? 0)} ms · 252 DC / 320k tris`,
    status: step.passed60Fps && step.p95CpuMs <= 12.8 ? "pass" : step.fps >= 45 ? "warn" : "fail",
    steps: [step],
  };
}

async function runCanvas2dStage(
  hostContainer: HTMLElement,
  timing: PerfSuiteTimingConfig,
  ticker: BenchmarkFrameTicker,
  isAborted: () => boolean,
  reportProgress: (stage: string, step: string, fps?: number, cpuMs?: number) => void,
  bumpStep: () => void,
): Promise<SuiteSectionResult> {
  const steps: StepMeasurement[] = [];
  const doc = hostContainer.ownerDocument;
  const c2d = doc.createElement("canvas");
  c2d.width = 1280;
  c2d.height = 720;
  c2d.style.position = "absolute";
  c2d.style.inset = "0";
  c2d.style.width = "100%";
  c2d.style.height = "100%";
  c2d.style.pointerEvents = "none";
  c2d.style.zIndex = "3";
  c2d.style.opacity = "0.88";

  const sprite = doc.createElement("canvas");
  sprite.width = 64;
  sprite.height = 64;

  const ctx = typeof c2d.getContext === "function" ? c2d.getContext("2d") : null;
  const sctx = typeof sprite.getContext === "function" ? sprite.getContext("2d") : null;

  if (!ctx || !sctx) {
    return {
      id: "canvas2d",
      title: "2D Canvas Sprites",
      headline: "2D context unavailable",
      detailSummary: "Skipped in headless DOM",
      status: "skipped",
      steps: [],
    };
  }

  sctx.fillStyle = "#2ec24f";
  sctx.beginPath();
  sctx.arc(32, 32, 26, 0, Math.PI * 2);
  sctx.fill();
  sctx.strokeStyle = "#f8fafc";
  sctx.lineWidth = 4;
  sctx.stroke();

  hostContainer.appendChild(c2d);

  try {
    for (const spriteCount of timing.canvas2dTiers) {
      if (isAborted()) break;
      bumpStep();
      const label = `${String(spriteCount)} rotated sprites`;
      reportProgress("2D Canvas / Excalibur Throughput", label);

      const drawTimesMs: number[] = [];
      let tick = 0;
      ticker.setFrameWork(() => {
        const t0 = performance.now();
        tick += 0.04;
        ctx.clearRect(0, 0, 1280, 720);
        for (let i = 0; i < spriteCount; i += 1) {
          const x = ((i * 73) % 1200) + 40;
          const y = ((i * 41) % 640) + 40;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(tick + (i & 15) * 0.2);
          ctx.globalAlpha = 0.72;
          ctx.drawImage(sprite, -20, -20, 40, 40);
          ctx.restore();
        }
        drawTimesMs.push(performance.now() - t0);
      });

      await ticker.waitFrames(timing.warmupFrames);
      drawTimesMs.length = 0;
      const sampled = await ticker.waitFrames(timing.sampleFrames);
      ticker.setFrameWork(null);

      const summary = summarizeFrameSamples(sampled.rafDeltasMs, drawTimesMs);
      steps.push({
        ...summary,
        id: `canvas2d-${String(spriteCount)}`,
        label,
        loadValue: spriteCount,
        loadUnit: "sprites",
        compileMs: null,
        passed60Fps: isStepHolding60Fps(summary.p95RafMs, summary.fps, summary.p50RafMs),
      });
    }
  } finally {
    ticker.setFrameWork(null);
    c2d.width = 0;
    c2d.height = 0;
    c2d.remove();
  }

  const knee = findHighestPassingStep(steps);
  const last = steps[steps.length - 1];
  return {
    id: "canvas2d",
    title: "2D Canvas Sprites",
    headline: knee
      ? `>= ${String(knee.loadValue)} sprites @ 60fps`
      : last
        ? `${String(last.loadValue)} sprites @ ${String(last.fps)} FPS`
        : "No samples",
    detailSummary: last
      ? `p95 ${String(last.p95RafMs)} ms · draw ${String(last.p95CpuMs)} ms`
      : "skipped",
    status: knee ? "pass" : "warn",
    steps,
  };
}

async function runVramStressStage(
  deps: BenchmarkRunnerDeps,
  hasWebGL: boolean,
  gl: WebGL2RenderingContext | null,
  reportProgress: (stage: string, step: string, fps?: number, cpuMs?: number) => void,
  bumpStep: () => void,
): Promise<{ readonly section: SuiteSectionResult; readonly checkpoint: VramCheckpoint }> {
  const { scene, canvas, timing, ticker, checkpointStore } = deps;
  const formatLabel = "RGBA8+mips 1024px";
  const bag = new StageResourceBag();
  const steps: StepMeasurement[] = [];

  // Each 1024x1024 RGBA8 texture with mipmaps occupies ~5.333 MiB on GPU
  const TEX_SIZE = hasWebGL ? 1024 : 32;
  const MB_PER_TEX = (1024 * 1024 * 4 * (4 / 3)) / (1024 * 1024);

  const lossState = { lost: false };
  const isContextLost = (): boolean => lossState.lost;
  let lastPassedMb = 0;
  let attemptingMb = 0;
  const onContextLost = (): void => {
    lossState.lost = true;
    checkpointStore.markFailed(
      lastPassedMb,
      attemptingMb || lastPassedMb,
      "context-lost",
      formatLabel,
      "webglcontextlost event fired",
    );
  };
  if (typeof canvas.addEventListener === "function") {
    canvas.addEventListener("webglcontextlost", onContextLost);
  }

  let finalCheckpoint: VramCheckpoint;
  try {
    const hemi = bag.trackLight(new HemisphericLight("vramHemi", new Vector3(0, 1, 0), scene));
    hemi.intensity = 1.0;

    // Reusable noise buffer (mutated slightly per texture so driver cannot deduplicate)
    const pixelBuf = new Uint8Array(TEX_SIZE * TEX_SIZE * 4);
    for (let i = 0; i < pixelBuf.length; i += 4) {
      pixelBuf[i] = (i * 13) & 255;
      pixelBuf[i + 1] = (i * 29 + 71) & 255;
      pixelBuf[i + 2] = (i * 53 + 131) & 255;
      pixelBuf[i + 3] = 255;
    }

    let allocatedCount = 0;
    let failureStatus: "context-lost" | "oom" | "error" | null = null;
    let failureNote = "";

    for (const tierMb of timing.vramTiersMb) {
      if (deps.isAborted() || isContextLost()) break;
      bumpStep();
      attemptingMb = tierMb;
      reportProgress("VRAM Allocation Stress", `Allocating ${String(tierMb)} MB (${formatLabel})`);
      checkpointStore.markAttempting(tierMb, lastPassedMb, formatLabel);

      const targetCount = Math.max(1, Math.ceil(tierMb / MB_PER_TEX));
      try {
        while (allocatedCount < targetCount) {
          if (deps.isAborted() || isContextLost()) break;
          // Perturb a stripe of pixels so every texture has distinct contents
          const offset = (allocatedCount * 97) % Math.max(4, pixelBuf.length - 4);
          pixelBuf[offset] = (allocatedCount * 37) & 255;
          pixelBuf[offset + 1] = (allocatedCount * 83) & 255;

          const mat = bag.trackMaterial(
            new StandardMaterial(`vramMat_${String(allocatedCount)}`, scene),
          );
          if (hasWebGL) {
            const tex = bag.trackTexture(
              RawTexture.CreateRGBATexture(
                pixelBuf,
                TEX_SIZE,
                TEX_SIZE,
                scene,
                true,
                false,
                Texture.TRILINEAR_SAMPLINGMODE,
              ),
            );
            mat.emissiveTexture = tex;
          }
          mat.disableLighting = true;

          const quad = bag.trackMesh(
            CreatePlane(`vramQuad_${String(allocatedCount)}`, { size: 0.7 }, scene),
          );
          const col = allocatedCount % 20;
          const row = Math.floor(allocatedCount / 20);
          quad.position.set((col - 9.5) * 0.75, (row - 5) * 0.75 + 2, 4);
          quad.material = mat;
          quad.alwaysSelectAsActiveMesh = true;
          allocatedCount += 1;
        }
      } catch (error) {
        failureStatus = "error";
        failureNote = error instanceof Error ? error.message.slice(0, 48) : "allocation failed";
        break;
      }

      const sampled = await ticker.waitFrames(timing.vramSettleFrames);
      const summary = summarizeFrameSamples(sampled.rafDeltasMs, sampled.cpuDeltasMs);

      if (isContextLost()) {
        failureStatus = "context-lost";
        failureNote = "WebGL context lost";
        break;
      }

      if (gl && typeof gl.getError === "function") {
        const err = gl.getError();
        if (err === gl.OUT_OF_MEMORY) {
          failureStatus = "oom";
          failureNote = "gl.OUT_OF_MEMORY";
          break;
        }
      }

      lastPassedMb = tierMb;
      steps.push({
        ...summary,
        id: `vram-${String(tierMb)}mb`,
        label: `${String(tierMb)} MB (${String(allocatedCount)} tex)`,
        loadValue: tierMb,
        loadUnit: "MB",
        compileMs: null,
        passed60Fps: isStepHolding60Fps(summary.p95RafMs, summary.fps, summary.p50RafMs),
      });
    }

    if (failureStatus) {
      finalCheckpoint = checkpointStore.markFailed(
        lastPassedMb,
        attemptingMb,
        failureStatus,
        formatLabel,
        failureNote,
      );
    } else if (!deps.isAborted()) {
      finalCheckpoint = checkpointStore.markCompleted(
        lastPassedMb,
        formatLabel,
        `${String(allocatedCount)} textures committed`,
      );
    } else {
      finalCheckpoint = checkpointStore.markCompleted(lastPassedMb, formatLabel, "aborted by user");
    }
  } finally {
    if (typeof canvas.removeEventListener === "function") {
      canvas.removeEventListener("webglcontextlost", onContextLost);
    }
    bag.disposeAll();
  }

  const headline =
    finalCheckpoint.status === "completed"
      ? `Stable up to ${String(finalCheckpoint.maxPassedMb)} MB`
      : `${finalCheckpoint.status.toUpperCase()} @ ${String(finalCheckpoint.attemptingMb)} MB (stable: ${String(finalCheckpoint.lastPassedMb)} MB)`;

  return {
    checkpoint: finalCheckpoint,
    section: {
      id: "vram",
      title: "Texture VRAM Ceiling",
      headline,
      detailSummary: `${formatLabel}${finalCheckpoint.note ? ` · ${finalCheckpoint.note}` : ""}`,
      status: finalCheckpoint.maxPassedMb >= 320 ? "pass" : "warn",
      steps,
    },
  };
}
