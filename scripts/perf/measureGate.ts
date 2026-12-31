/**
 * Reusable Playwright-based 2D/3D performance & cold-load gate CLI.
 *
 * Usage:
 *   yarn perf:gate --game <id> --url <url> [--scenario <file.mjs>] \
 *     [--p95-ms 18] [--max-frame-ms 45] [--cold-load-ms 5000] \
 *     [--max-vram-mb <mb>] [--sample-frames 180] [--warmup-frames 30] \
 *     [--no-metal] [--out <report.json>]
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { chromium, type Page } from "@playwright/test";

interface PerfGateCliArgs {
  readonly gameId: string;
  readonly url: string;
  readonly scenarioPath?: string;
  readonly p95MsBudget: number;
  readonly maxFrameMsBudget?: number;
  readonly coldLoadMsBudget: number;
  readonly maxVramMbBudget?: number;
  readonly sampleFrames: number;
  readonly warmupFrames: number;
  readonly noMetal: boolean;
  readonly outPath?: string;
}

interface PerfScenarioTools {
  readonly page: Page;
  readonly gameId: string;
  readonly waitFrames: (count: number) => Promise<void>;
  readonly markLaunchStart: () => void;
  readonly measureTransition: <T>(label: string, action: () => Promise<T>) => Promise<T>;
}

interface GameplaySnapshot {
  readonly scene: string | null;
  readonly activeGameId: string | null;
  readonly state: Record<string, unknown> | null;
  readonly activeGameplay: boolean;
  readonly reason: string;
}

interface EngineTelemetry {
  readonly activeMeshes: number | null;
  readonly drawCalls: number | null;
  readonly textureCount: number | null;
  readonly textureVramBytes: number | null;
}

interface FrameStats {
  readonly sampleCount: number;
  readonly meanMs: number;
  readonly fps: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly maxMs: number;
  readonly droppedFramesOver20Ms: number;
}

interface PerfGateReport {
  readonly gameId: string;
  readonly url: string;
  readonly platform: string;
  readonly metalAngleEnabled: boolean;
  readonly coldLoadMs: number;
  readonly steadyState: FrameStats;
  readonly transitionMaxMs: number;
  readonly transitions: readonly { readonly label: string; readonly maxFrameMs: number }[];
  readonly telemetry: EngineTelemetry;
  readonly startCheck: GameplaySnapshot;
  readonly endCheck: GameplaySnapshot;
  readonly budgets: {
    readonly p95Ms: number;
    readonly maxFrameMs?: number;
    readonly coldLoadMs: number;
    readonly maxVramMb?: number;
  };
  readonly consoleErrors: readonly string[];
  readonly pageErrors: readonly string[];
  readonly failures: readonly string[];
  readonly passed: boolean;
}

interface WindowPerfDebugBridge {
  getScene?(): string | null;
  getActive?(): {
    readonly gameId?: string;
    readonly actions?: Readonly<Record<string, (...args: unknown[]) => unknown>>;
    getState?(): Record<string, unknown>;
  } | null;
  getState?(): Record<string, unknown> | null;
}

interface BabylonLikeTexture {
  readonly width?: number;
  readonly height?: number;
  readonly generateMipMaps?: boolean;
  readonly format?: number;
  readonly isCube?: boolean;
  readonly isReady?: boolean;
  readonly _internalTexture?: {
    readonly width?: number;
    readonly height?: number;
    readonly generateMipMaps?: boolean;
    readonly format?: number;
    readonly isCube?: boolean;
  };
  getSize?(): { readonly width: number; readonly height: number };
}

interface BabylonLikeEngine {
  getLoadedTexturesCache?(): readonly BabylonLikeTexture[];
  readonly scenes?: readonly {
    getActiveMeshes?(): { readonly length: number };
    readonly _activeMeshes?: { readonly length: number };
    readonly _renderId?: number;
    readonly drawCalls?: { readonly current?: number };
    readonly _sceneInstrumentation?: { readonly drawCallsCounter?: { readonly current?: number } };
  }[];
  readonly _drawCalls?: { readonly current?: number };
}

interface WindowPerfHooks {
  readonly __GAME_DEBUG__?: WindowPerfDebugBridge;
  readonly __BABYLON_ENGINE__?: BabylonLikeEngine;
  readonly __PERF_GATE_ENGINE__?: BabylonLikeEngine;
  readonly __PERF_GATE_RAF__?: {
    start(): void;
    stop(): number[];
    isRunning(): boolean;
  };
}

const NON_GAMEPLAY_MODES = new Set([
  "loading",
  "boot",
  "splash",
  "launcher",
  "title",
  "menu",
  "main-menu",
  "pause",
  "paused",
  "gameover",
  "game-over",
  "game_over",
  "defeat",
  "victory",
  "dead",
  "died",
  "results",
  "summary",
  "gameover_screen",
]);

function requireArg(argv: readonly string[], index: number, flag: string): string {
  const next = argv[index + 1];
  if (!next) {
    throw new Error(`${flag} requires an argument`);
  }
  return next;
}

function parsePositiveNumber(raw: string, flag: string): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error(`${flag} must be a positive number`);
  }
  return num;
}

function parsePositiveInt(raw: string, flag: string): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new Error(`${flag} must be a positive integer`);
  }
  return num;
}

function parseArgs(argv: readonly string[]): PerfGateCliArgs {
  let gameId: string | undefined;
  let url: string | undefined;
  let scenarioPath: string | undefined;
  let p95MsBudget = 18;
  let maxFrameMsBudget: number | undefined;
  let coldLoadMsBudget = 5000;
  let maxVramMbBudget: number | undefined;
  let sampleFrames = 180;
  let warmupFrames = 30;
  let noMetal = false;
  let outPath: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i] ?? "";
    if (flag === "--game") {
      gameId = requireArg(argv, i, flag);
      i += 1;
    } else if (flag === "--url") {
      url = requireArg(argv, i, flag);
      i += 1;
    } else if (flag === "--scenario") {
      scenarioPath = requireArg(argv, i, flag);
      i += 1;
    } else if (flag === "--p95-ms") {
      p95MsBudget = parsePositiveNumber(requireArg(argv, i, flag), flag);
      i += 1;
    } else if (flag === "--max-frame-ms") {
      maxFrameMsBudget = parsePositiveNumber(requireArg(argv, i, flag), flag);
      i += 1;
    } else if (flag === "--cold-load-ms") {
      coldLoadMsBudget = parsePositiveNumber(requireArg(argv, i, flag), flag);
      i += 1;
    } else if (flag === "--max-vram-mb") {
      maxVramMbBudget = parsePositiveNumber(requireArg(argv, i, flag), flag);
      i += 1;
    } else if (flag === "--sample-frames") {
      sampleFrames = parsePositiveInt(requireArg(argv, i, flag), flag);
      i += 1;
    } else if (flag === "--warmup-frames") {
      warmupFrames = parsePositiveInt(requireArg(argv, i, flag), flag);
      i += 1;
    } else if (flag === "--no-metal") {
      noMetal = true;
    } else if (flag === "--out") {
      outPath = requireArg(argv, i, flag);
      i += 1;
    } else {
      throw new Error(`Unknown argument: ${flag}`);
    }
  }

  if (!gameId || !url) {
    throw new Error(
      "Usage: yarn perf:gate --game <id> --url <url> [--scenario <file.mjs>] [--p95-ms 18] [--max-frame-ms <ms>] [--cold-load-ms 5000] [--max-vram-mb <mb>] [--sample-frames 180] [--warmup-frames 30] [--no-metal] [--out <json>]",
    );
  }

  return {
    gameId,
    url,
    ...(scenarioPath !== undefined ? { scenarioPath } : {}),
    p95MsBudget,
    ...(maxFrameMsBudget !== undefined ? { maxFrameMsBudget } : {}),
    coldLoadMsBudget,
    ...(maxVramMbBudget !== undefined ? { maxVramMbBudget } : {}),
    sampleFrames,
    warmupFrames,
    noMetal,
    ...(outPath !== undefined ? { outPath } : {}),
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) {
    return 0;
  }
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx] ?? 0;
}

function computeFrameStats(intervals: readonly number[]): FrameStats {
  if (intervals.length === 0) {
    return {
      sampleCount: 0,
      meanMs: 0,
      fps: 0,
      p50Ms: 0,
      p95Ms: 0,
      maxMs: 0,
      droppedFramesOver20Ms: 0,
    };
  }
  const sorted = [...intervals].sort((a, b) => a - b);
  const sum = intervals.reduce((acc, v) => acc + v, 0);
  const meanMs = sum / intervals.length;
  const maxMs = sorted[sorted.length - 1] ?? 0;
  const droppedFramesOver20Ms = intervals.filter((ms) => ms > 20).length;
  return {
    sampleCount: intervals.length,
    meanMs: round2(meanMs),
    fps: meanMs > 0 ? round2(1000 / meanMs) : 0,
    p50Ms: round2(percentile(sorted, 50)),
    p95Ms: round2(percentile(sorted, 95)),
    maxMs: round2(maxMs),
    droppedFramesOver20Ms,
  };
}

function evaluateGameplayState(
  scene: string | null,
  activeGameId: string | null,
  state: Record<string, unknown> | null,
  expectedGameId: string,
): GameplaySnapshot {
  const matchesGame = activeGameId === expectedGameId || scene === expectedGameId;
  if (!matchesGame) {
    return {
      scene,
      activeGameId,
      state,
      activeGameplay: false,
      reason: `Expected game "${expectedGameId}", got scene=${String(scene)}, active=${String(activeGameId)}`,
    };
  }

  if (!state) {
    return {
      scene,
      activeGameId,
      state,
      activeGameplay: false,
      reason: `Debug handle for "${expectedGameId}" returned null state`,
    };
  }

  for (const flagKey of [
    "loading",
    "isLoading",
    "paused",
    "isPaused",
    "gameOver",
    "isGameOver",
    "defeated",
    "isDefeat",
  ]) {
    if (state[flagKey] === true) {
      return {
        scene,
        activeGameId,
        state,
        activeGameplay: false,
        reason: `State flag ${flagKey}=true indicates non-gameplay state`,
      };
    }
  }

  for (const modeKey of ["mode", "phase", "screen", "status", "gameState", "runState"]) {
    const raw = state[modeKey];
    if (typeof raw === "string") {
      const normalized = raw.trim().toLowerCase();
      if (NON_GAMEPLAY_MODES.has(normalized)) {
        return {
          scene,
          activeGameId,
          state,
          activeGameplay: false,
          reason: `State ${modeKey}="${raw}" is not active gameplay`,
        };
      }
      return {
        scene,
        activeGameId,
        state,
        activeGameplay: true,
        reason: `Active gameplay confirmed (${modeKey}="${raw}")`,
      };
    }
  }

  return {
    scene,
    activeGameId,
    state,
    activeGameplay: true,
    reason: "Active gameplay confirmed (non-loading, non-paused, non-gameover state)",
  };
}

async function waitFrames(page: Page, count: number): Promise<void> {
  await page.evaluate(
    (target) =>
      new Promise<void>((resolve) => {
        let remaining = target;
        const step = (): void => {
          remaining -= 1;
          if (remaining <= 0) {
            resolve();
          } else {
            requestAnimationFrame(step);
          }
        };
        requestAnimationFrame(step);
      }),
    Math.max(1, count),
  );
}

async function readGameplaySnapshot(page: Page, gameId: string): Promise<GameplaySnapshot> {
  const raw = await page.evaluate(() => {
    const win = window as unknown as WindowPerfHooks;
    const dbg = win.__GAME_DEBUG__;
    const scene = dbg?.getScene?.() ?? null;
    const active = dbg?.getActive?.() ?? null;
    const activeGameId = typeof active?.gameId === "string" ? active.gameId : null;
    const state = dbg?.getState?.() ?? active?.getState?.() ?? null;
    return { scene, activeGameId, state };
  });
  return evaluateGameplayState(raw.scene, raw.activeGameId, raw.state, gameId);
}

async function collectEngineTelemetry(page: Page): Promise<EngineTelemetry> {
  return page.evaluate(() => {
    const win = window as unknown as WindowPerfHooks;
    const dbg = win.__GAME_DEBUG__;
    const active = dbg?.getActive?.() ?? null;
    const state = dbg?.getState?.() ?? active?.getState?.() ?? null;

    const readNumericField = (
      obj: Record<string, unknown> | null,
      keys: readonly string[],
    ): number | null => {
      if (!obj) return null;
      for (const key of keys) {
        const val = obj[key];
        if (typeof val === "number" && Number.isFinite(val)) {
          return val;
        }
      }
      return null;
    };

    const getEngineFromDebug = (): BabylonLikeEngine | null => {
      if (win.__PERF_GATE_ENGINE__) return win.__PERF_GATE_ENGINE__;
      if (win.__BABYLON_ENGINE__) return win.__BABYLON_ENGINE__;
      const fn = active?.actions?.["getEngine"] ?? active?.actions?.["getBabylonEngine"];
      if (typeof fn === "function") {
        const candidate = fn();
        if (candidate && typeof candidate === "object") {
          return candidate;
        }
      }
      return null;
    };

    const perfAction = active?.actions?.["getPerfStats"] ?? active?.actions?.["getMetrics"];
    const actionStats =
      typeof perfAction === "function"
        ? ((perfAction() as Record<string, unknown> | null) ?? null)
        : null;

    let activeMeshes =
      readNumericField(actionStats, ["activeMeshes", "activeMeshCount"]) ??
      readNumericField(state, ["activeMeshes", "activeMeshCount"]);
    let drawCalls =
      readNumericField(actionStats, ["drawCalls", "drawCallCount"]) ??
      readNumericField(state, ["drawCalls", "drawCallCount"]);
    let textureCount =
      readNumericField(actionStats, ["textureCount", "loadedTextures"]) ??
      readNumericField(state, ["textureCount", "loadedTextures"]);
    let textureVramBytes =
      readNumericField(actionStats, ["textureVramBytes", "vramBytes"]) ??
      readNumericField(state, ["textureVramBytes", "vramBytes"]);

    const engine = getEngineFromDebug();
    if (engine) {
      const scene = engine.scenes?.[0];
      if (activeMeshes === null && scene) {
        const activeList = scene.getActiveMeshes?.() ?? scene._activeMeshes;
        if (activeList && typeof activeList.length === "number") {
          activeMeshes = activeList.length;
        }
      }
      if (drawCalls === null) {
        const dc =
          scene?._sceneInstrumentation?.drawCallsCounter?.current ??
          scene?.drawCalls?.current ??
          engine._drawCalls?.current;
        if (typeof dc === "number" && Number.isFinite(dc)) {
          drawCalls = dc;
        }
      }
      if (typeof engine.getLoadedTexturesCache === "function") {
        const textures = engine.getLoadedTexturesCache();
        textureCount = textures.length;
        let vram = 0;
        for (const tex of textures) {
          const internal = tex._internalTexture;
          const size = typeof tex.getSize === "function" ? tex.getSize() : undefined;
          const w = internal?.width ?? tex.width ?? size?.width ?? 0;
          const h = internal?.height ?? tex.height ?? size?.height ?? 0;
          if (w <= 0 || h <= 0) continue;
          const format = internal?.format ?? tex.format ?? 5;
          // WebGL2 compressed formats (BC/ASTC/ETC/S3TC) have enum values >= 0x83F0 (~1 Bpp);
          // standard uncompressed RGBA/RGB formats use 4 Bpp on GPU.
          const bytesPerPixel = format >= 0x83f0 ? 1 : 4;
          const mipFactor = (internal?.generateMipMaps ?? tex.generateMipMaps) ? 4 / 3 : 1;
          const faces = (internal?.isCube ?? tex.isCube) ? 6 : 1;
          vram += Math.ceil(w * h * bytesPerPixel * mipFactor * faces);
        }
        textureVramBytes = vram;
      }
    }

    return {
      activeMeshes,
      drawCalls,
      textureCount,
      textureVramBytes,
    };
  });
}

async function sampleRafFrames(page: Page, frameCount: number): Promise<number[]> {
  return page.evaluate(
    (target) =>
      new Promise<number[]>((resolve) => {
        const deltas: number[] = [];
        let lastTs: number | null = null;
        const tick = (ts: number): void => {
          if (lastTs !== null) {
            deltas.push(ts - lastTs);
          }
          lastTs = ts;
          if (deltas.length >= target) {
            resolve(deltas);
          } else {
            requestAnimationFrame(tick);
          }
        };
        requestAnimationFrame(tick);
      }),
    Math.max(1, frameCount),
  );
}

function installRafRecorderInitScript(): void {
  const win = window as unknown as {
    __PERF_GATE_RAF__?: {
      start(): void;
      stop(): number[];
      isRunning(): boolean;
    };
  };
  let running = false;
  let lastTs: number | null = null;
  let deltas: number[] = [];
  const loop = (ts: number): void => {
    if (!running) return;
    if (lastTs !== null) {
      deltas.push(ts - lastTs);
    }
    lastTs = ts;
    requestAnimationFrame(loop);
  };
  win.__PERF_GATE_RAF__ = {
    start() {
      deltas = [];
      lastTs = null;
      running = true;
      requestAnimationFrame(loop);
    },
    stop() {
      running = false;
      return deltas;
    },
    isRunning() {
      return running;
    },
  };
}

function formatSummaryTable(report: PerfGateReport): string {
  const vramMb =
    report.telemetry.textureVramBytes !== null
      ? `${(report.telemetry.textureVramBytes / (1024 * 1024)).toFixed(2)} MB`
      : "n/a";
  const rows: readonly [string, string, string][] = [
    ["Game", report.gameId, report.passed ? "PASS" : "FAIL"],
    [
      "Cold Load",
      `${String(report.coldLoadMs)} ms`,
      `budget <= ${String(report.budgets.coldLoadMs)} ms`,
    ],
    [
      "Steady rAF p50 / p95 / max",
      `${String(report.steadyState.p50Ms)} / ${String(report.steadyState.p95Ms)} / ${String(report.steadyState.maxMs)} ms (${String(report.steadyState.fps)} FPS)`,
      `budget p95 <= ${String(report.budgets.p95Ms)} ms`,
    ],
    [
      "Transition Peak Frame",
      `${String(report.transitionMaxMs)} ms`,
      report.budgets.maxFrameMs !== undefined
        ? `budget <= ${String(report.budgets.maxFrameMs)} ms`
        : "informational",
    ],
    [
      "Active Meshes / Draw Calls",
      `${String(report.telemetry.activeMeshes ?? "n/a")} / ${String(report.telemetry.drawCalls ?? "n/a")}`,
      "scene hook",
    ],
    [
      "Textures / VRAM",
      `${String(report.telemetry.textureCount ?? "n/a")} / ${vramMb}`,
      report.budgets.maxVramMb !== undefined
        ? `budget <= ${String(report.budgets.maxVramMb)} MB`
        : "informational",
    ],
    [
      "Active Gameplay Start -> End",
      `${report.startCheck.activeGameplay ? "YES" : "NO"} -> ${report.endCheck.activeGameplay ? "YES" : "NO"}`,
      "required YES -> YES",
    ],
  ];
  const lines = ["=== Perf Gate Summary ==="];
  for (const [label, value, note] of rows) {
    lines.push(`  ${label.padEnd(28)} ${value.padEnd(42)} (${note})`);
  }
  if (report.failures.length > 0) {
    lines.push("Failures:");
    for (const failure of report.failures) {
      lines.push(`  - ${failure}`);
    }
  }
  return lines.join("\n");
}

async function runPerfGate(args: PerfGateCliArgs): Promise<PerfGateReport> {
  const metalAngleEnabled = process.platform === "darwin" && !args.noMetal;
  const launchArgs = ["--autoplay-policy=no-user-gesture-required"];
  if (metalAngleEnabled) {
    launchArgs.push("--use-gl=angle", "--use-angle=metal");
  }

  const browser = await chromium.launch({
    channel: "chromium",
    args: launchArgs,
  });

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const transitions: { readonly label: string; readonly maxFrameMs: number }[] = [];

  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });

    await page.addInitScript(installRafRecorderInitScript);

    let launchStartMs = performance.now();
    await page.goto(args.url, { waitUntil: "domcontentloaded" });

    const measureTransition = async <T>(label: string, action: () => Promise<T>): Promise<T> => {
      await page.evaluate(() => {
        const win = window as unknown as WindowPerfHooks;
        win.__PERF_GATE_RAF__?.start();
      });
      const result = await action();
      await waitFrames(page, 2);
      const deltas = await page.evaluate(() => {
        const win = window as unknown as WindowPerfHooks;
        return win.__PERF_GATE_RAF__?.stop() ?? [];
      });
      const peak = deltas.length > 0 ? round2(Math.max(...deltas)) : 0;
      transitions.push({ label, maxFrameMs: peak });
      return result;
    };

    if (args.scenarioPath) {
      const scenarioMod = (await import(pathToFileURL(path.resolve(args.scenarioPath)).href)) as {
        readonly default?: (tools: PerfScenarioTools) => Promise<void>;
      };
      if (typeof scenarioMod.default !== "function") {
        throw new Error(
          `Scenario module ${args.scenarioPath} must export a default async function`,
        );
      }
      await scenarioMod.default({
        page,
        gameId: args.gameId,
        waitFrames: (count) => waitFrames(page, count),
        markLaunchStart: () => {
          launchStartMs = performance.now();
        },
        measureTransition,
      });
    } else {
      // Wait up to coldLoadMsBudget + 5s for active gameplay to appear on direct game URLs
      const waitTimeout = Math.max(10_000, args.coldLoadMsBudget + 5000);
      await page
        .waitForFunction(
          (targetGameId) => {
            const win = window as unknown as WindowPerfHooks;
            const dbg = win.__GAME_DEBUG__;
            const active = dbg?.getActive?.();
            return active?.gameId === targetGameId || dbg?.getScene?.() === targetGameId;
          },
          args.gameId,
          { timeout: waitTimeout },
        )
        .catch(() => {
          // Handled by startCheck failure below
        });
    }

    await waitFrames(page, 2);
    const coldLoadMs = round2(performance.now() - launchStartMs);

    const startCheck = await readGameplaySnapshot(page, args.gameId);

    // Warmup frames before steady-state measurement
    const warmupDeltas = await sampleRafFrames(page, args.warmupFrames);
    const warmupPeak = warmupDeltas.length > 0 ? round2(Math.max(...warmupDeltas)) : 0;

    // Steady-state rAF sampling
    const steadyDeltas = await sampleRafFrames(page, args.sampleFrames);
    const steadyState = computeFrameStats(steadyDeltas);

    const telemetry = await collectEngineTelemetry(page);
    const endCheck = await readGameplaySnapshot(page, args.gameId);

    const transitionMaxMs = round2(
      Math.max(warmupPeak, steadyState.maxMs, ...transitions.map((item) => item.maxFrameMs)),
    );

    const failures: string[] = [];
    if (!startCheck.activeGameplay) {
      failures.push(`Start gameplay check failed: ${startCheck.reason}`);
    }
    if (!endCheck.activeGameplay) {
      failures.push(`End gameplay check failed: ${endCheck.reason}`);
    }
    if (coldLoadMs > args.coldLoadMsBudget) {
      failures.push(
        `Cold load ${String(coldLoadMs)} ms exceeded budget ${String(args.coldLoadMsBudget)} ms`,
      );
    }
    if (steadyState.p95Ms > args.p95MsBudget) {
      failures.push(
        `Steady-state p95 ${String(steadyState.p95Ms)} ms exceeded budget ${String(args.p95MsBudget)} ms`,
      );
    }
    if (args.maxFrameMsBudget !== undefined && steadyState.maxMs > args.maxFrameMsBudget) {
      failures.push(
        `Steady-state max frame ${String(steadyState.maxMs)} ms exceeded budget ${String(args.maxFrameMsBudget)} ms`,
      );
    }
    if (
      args.maxVramMbBudget !== undefined &&
      telemetry.textureVramBytes !== null &&
      telemetry.textureVramBytes > args.maxVramMbBudget * 1024 * 1024
    ) {
      const actualMb = (telemetry.textureVramBytes / (1024 * 1024)).toFixed(2);
      failures.push(
        `Texture VRAM ${actualMb} MB exceeded budget ${String(args.maxVramMbBudget)} MB`,
      );
    }
    if (pageErrors.length > 0) {
      failures.push(`Uncaught page error(s): ${pageErrors.join("; ")}`);
    }
    if (consoleErrors.length > 0) {
      failures.push(`Console error(s): ${consoleErrors.join("; ")}`);
    }

    return {
      gameId: args.gameId,
      url: args.url,
      platform: process.platform,
      metalAngleEnabled,
      coldLoadMs,
      steadyState,
      transitionMaxMs,
      transitions,
      telemetry,
      startCheck,
      endCheck,
      budgets: {
        p95Ms: args.p95MsBudget,
        ...(args.maxFrameMsBudget !== undefined ? { maxFrameMs: args.maxFrameMsBudget } : {}),
        coldLoadMs: args.coldLoadMsBudget,
        ...(args.maxVramMbBudget !== undefined ? { maxVramMb: args.maxVramMbBudget } : {}),
      },
      consoleErrors,
      pageErrors,
      failures,
      passed: failures.length === 0,
    };
  } finally {
    await browser.close();
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const report = await runPerfGate(args);
  if (args.outPath) {
    const resolved = path.resolve(args.outPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }
  console.log(formatSummaryTable(report));
  console.log(JSON.stringify(report, null, 2));
  if (!report.passed) {
    process.exitCode = 1;
  }
}

await main();
