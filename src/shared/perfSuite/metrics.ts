import type { InputSnapshot } from "../input.ts";
import { getSafeStorage, readStorageJson, writeStorageJson, type StorageLike } from "../storage.ts";
import type {
  FrameStatsSummary,
  PerfSuiteReport,
  PerfSuiteTimingConfig,
  ScorecardRow,
  StepMeasurement,
  SuiteSectionResult,
  VramCheckpoint,
  VramCheckpointStatus,
} from "./types.ts";

const SIXTY_FPS_P50_BUDGET_MS = 18.0;
const SIXTY_FPS_P95_BUDGET_MS = 20.0;
const SIXTY_FPS_MIN_FPS = 57.5;
const HITCH_THRESHOLD_MS = 33.0;
export const EARLY_STOP_P95_MS = 42.0;
export const VRAM_CHECKPOINT_STORAGE_KEY = "slxg.perfSuite.vramCheckpoint.v1";

export const DEFAULT_TIMING_CONFIG: PerfSuiteTimingConfig = {
  refreshProbeFrames: 30,
  warmupFrames: 12,
  sampleFrames: 45,
  cpuSampleFrames: 30,
  cpuWorkUnitsPerFrame: 20_000,
  vramSettleFrames: 12,
  drawCallTiers: [150, 300, 500, 800, 1200, 1600],
  triangleTiers: [150_000, 300_000, 600_000, 1_000_000, 1_500_000, 2_500_000],
  vramTiersMb: [64, 128, 192, 256, 320, 384, 512, 640, 768, 896, 1024],
  canvas2dTiers: [500, 1500],
};

export const FAST_TIMING_CONFIG: PerfSuiteTimingConfig = {
  refreshProbeFrames: 4,
  warmupFrames: 2,
  sampleFrames: 6,
  cpuSampleFrames: 5,
  cpuWorkUnitsPerFrame: 2_000,
  vramSettleFrames: 2,
  drawCallTiers: [150, 300],
  triangleTiers: [150_000, 300_000],
  vramTiersMb: [16, 32],
  canvas2dTiers: [200, 500],
};

export function resolveTimingConfig(
  fastMode: boolean,
  overrides?: Partial<PerfSuiteTimingConfig>,
): PerfSuiteTimingConfig {
  const base = fastMode ? FAST_TIMING_CONFIG : DEFAULT_TIMING_CONFIG;
  if (!overrides) {
    return base;
  }
  return {
    refreshProbeFrames: overrides.refreshProbeFrames ?? base.refreshProbeFrames,
    warmupFrames: overrides.warmupFrames ?? base.warmupFrames,
    sampleFrames: overrides.sampleFrames ?? base.sampleFrames,
    cpuSampleFrames: overrides.cpuSampleFrames ?? base.cpuSampleFrames,
    cpuWorkUnitsPerFrame: overrides.cpuWorkUnitsPerFrame ?? base.cpuWorkUnitsPerFrame,
    vramSettleFrames: overrides.vramSettleFrames ?? base.vramSettleFrames,
    drawCallTiers: overrides.drawCallTiers ?? base.drawCallTiers,
    triangleTiers: overrides.triangleTiers ?? base.triangleTiers,
    vramTiersMb: overrides.vramTiersMb ?? base.vramTiersMb,
    canvas2dTiers: overrides.canvas2dTiers ?? base.canvas2dTiers,
  };
}

/**
 * Triggers the hidden Xbox performance verification suite from the launcher when
 * LB + RB (`bumperLeft` + `bumperRight`, or Shift + F on keyboard) are held
 * together and at least one of them was freshly pressed on this frame.
 */
export function isPerfSuiteChordTriggered(snapshot: InputSnapshot): boolean {
  return (
    snapshot.held.bumperLeft &&
    snapshot.held.bumperRight &&
    (snapshot.justPressed.bumperLeft || snapshot.justPressed.bumperRight)
  );
}

export function round2(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.round(value * 100) / 100;
}

export function round1(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.round(value * 10) / 10;
}

export function computePercentile(sortedAscending: readonly number[], percentile: number): number {
  if (sortedAscending.length === 0) {
    return 0;
  }
  const clampedP = Math.max(0, Math.min(100, percentile));
  const idx = Math.min(
    sortedAscending.length - 1,
    Math.max(0, Math.ceil((clampedP / 100) * sortedAscending.length) - 1),
  );
  return sortedAscending[idx] ?? 0;
}

export function summarizeFrameSamples(
  rafDeltasMs: readonly number[],
  cpuDeltasMs: readonly number[],
  gpuDeltasMs?: readonly number[],
): FrameStatsSummary {
  const validRaf = rafDeltasMs.filter((v) => Number.isFinite(v) && v >= 0);
  const validCpu = cpuDeltasMs.filter((v) => Number.isFinite(v) && v >= 0);
  const validGpu = (gpuDeltasMs ?? []).filter((v) => Number.isFinite(v) && v >= 0);

  if (validRaf.length === 0) {
    return {
      sampleCount: 0,
      p50RafMs: 0,
      p95RafMs: 0,
      maxRafMs: 0,
      fps: 0,
      p50CpuMs: 0,
      p95CpuMs: 0,
      maxCpuMs: 0,
      p50GpuMs: null,
      p95GpuMs: null,
      framesOver33Ms: 0,
    };
  }

  const sortedRaf = [...validRaf].sort((a, b) => a - b);
  const sortedCpu = [...validCpu].sort((a, b) => a - b);
  const sortedGpu = [...validGpu].sort((a, b) => a - b);

  const rafMean = validRaf.reduce((sum, v) => sum + v, 0) / validRaf.length;
  const framesOver33Ms = validRaf.filter((v) => v > HITCH_THRESHOLD_MS).length;

  return {
    sampleCount: validRaf.length,
    p50RafMs: round2(computePercentile(sortedRaf, 50)),
    p95RafMs: round2(computePercentile(sortedRaf, 95)),
    maxRafMs: round2(sortedRaf[sortedRaf.length - 1] ?? 0),
    fps: rafMean > 0 ? round1(1000 / rafMean) : 0,
    p50CpuMs: sortedCpu.length > 0 ? round2(computePercentile(sortedCpu, 50)) : 0,
    p95CpuMs: sortedCpu.length > 0 ? round2(computePercentile(sortedCpu, 95)) : 0,
    maxCpuMs: sortedCpu.length > 0 ? round2(sortedCpu[sortedCpu.length - 1] ?? 0) : 0,
    p50GpuMs: sortedGpu.length > 0 ? round2(computePercentile(sortedGpu, 50)) : null,
    p95GpuMs: sortedGpu.length > 0 ? round2(computePercentile(sortedGpu, 95)) : null,
    framesOver33Ms,
  };
}

export function detectRefreshRateHz(rafDeltasMs: readonly number[]): number {
  const valid = rafDeltasMs.filter((v) => Number.isFinite(v) && v >= 2 && v <= 100);
  if (valid.length === 0) {
    return 60;
  }
  const sorted = [...valid].sort((a, b) => a - b);
  const p50 = computePercentile(sorted, 50);
  if (p50 <= 0) {
    return 60;
  }
  const rawHz = 1000 / p50;
  const standardRates = [30, 60, 120, 144, 240];
  for (const rate of standardRates) {
    if (Math.abs(rawHz - rate) / rate <= 0.1) {
      return rate;
    }
  }
  return Math.max(24, Math.min(240, Math.round(rawHz)));
}

export function isStepHolding60Fps(p95RafMs: number, fps?: number, p50RafMs?: number): boolean {
  if (!Number.isFinite(p95RafMs) || p95RafMs <= 0 || p95RafMs > SIXTY_FPS_P95_BUDGET_MS) {
    return false;
  }
  if (
    p50RafMs !== undefined &&
    (!Number.isFinite(p50RafMs) || p50RafMs > SIXTY_FPS_P50_BUDGET_MS)
  ) {
    return false;
  }
  if (fps !== undefined && (!Number.isFinite(fps) || fps < SIXTY_FPS_MIN_FPS)) {
    return false;
  }
  return true;
}

export function findHighestPassingStep(steps: readonly StepMeasurement[]): StepMeasurement | null {
  let highest: StepMeasurement | null = null;
  for (const step of steps) {
    if (step.passed60Fps) {
      highest = step;
    }
  }
  return highest;
}

/**
 * Deterministic JS main-thread math/ECS benchmark workload.
 * Runs fixed trigonometry, vector normalization, AABB collision, and matrix-like
 * dot products so comparing elapsed ms on Xbox vs. dev Mac gives the true
 * single-core CPU scaling ratio.
 */
export function runDeterministicCpuWorkload(iterations: number): number {
  const count = Math.max(1, Math.floor(iterations));
  let acc = 0.123456789;
  let px = 1.5;
  let py = -2.25;
  let pz = 0.75;
  for (let i = 0; i < count; i += 1) {
    const angle = (i & 1023) * 0.006135923 + acc * 0.001;
    const s = Math.sin(angle);
    const c = Math.cos(angle);
    const nx = px * c - pz * s + 0.013;
    const nz = px * s + pz * c - 0.007;
    const ny = py * 0.995 + s * 0.05;
    const invLen = 1 / Math.hypot(nx, ny, nz, 1e-4);
    px = nx * invLen * 4.0;
    py = ny * invLen * 4.0;
    pz = nz * invLen * 4.0;
    const hit = px > -1.5 && px < 1.5 && pz > -1.5 && pz < 1.5 ? 1 : 0;
    acc = (acc * 0.9999 + px * 0.31 + py * 0.17 + pz * 0.23 + hit * 0.01) % 1024;
  }
  return acc;
}

export function formatCountCompact(value: number): string {
  if (value >= 1_000_000) {
    const m = value / 1_000_000;
    return `${Number.isInteger(m) ? String(m) : m.toFixed(1)}M`;
  }
  if (value >= 1_000) {
    const k = value / 1_000;
    return `${Number.isInteger(k) ? String(k) : k.toFixed(0)}k`;
  }
  return String(Math.round(value));
}

function isValidVramCheckpoint(value: unknown): value is VramCheckpoint {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const rec = value as Record<string, unknown>;
  const validStatus =
    rec["status"] === "running" ||
    rec["status"] === "completed" ||
    rec["status"] === "context-lost" ||
    rec["status"] === "oom" ||
    rec["status"] === "error";
  return (
    rec["version"] === 1 &&
    validStatus &&
    typeof rec["updatedAtIso"] === "string" &&
    typeof rec["lastPassedMb"] === "number" &&
    Number.isFinite(rec["lastPassedMb"]) &&
    typeof rec["attemptingMb"] === "number" &&
    Number.isFinite(rec["attemptingMb"]) &&
    typeof rec["maxPassedMb"] === "number" &&
    Number.isFinite(rec["maxPassedMb"]) &&
    typeof rec["formatLabel"] === "string"
  );
}

export interface VramCheckpointStore {
  load(): VramCheckpoint | null;
  markAttempting(attemptingMb: number, lastPassedMb: number, formatLabel: string): VramCheckpoint;
  markCompleted(maxPassedMb: number, formatLabel: string, note?: string): VramCheckpoint;
  markFailed(
    lastPassedMb: number,
    attemptingMb: number,
    status: Exclude<VramCheckpointStatus, "running" | "completed">,
    formatLabel: string,
    note?: string,
  ): VramCheckpoint;
  clear(): void;
}

export function createVramCheckpointStore(
  storage?: StorageLike | null,
  nowIso: () => string = () => new Date().toISOString(),
): VramCheckpointStore {
  const resolveStorage = (): StorageLike | null =>
    storage === undefined ? getSafeStorage() : storage;

  const save = (checkpoint: VramCheckpoint): VramCheckpoint => {
    writeStorageJson(VRAM_CHECKPOINT_STORAGE_KEY, checkpoint, resolveStorage());
    return checkpoint;
  };

  return {
    load(): VramCheckpoint | null {
      const raw = readStorageJson(VRAM_CHECKPOINT_STORAGE_KEY, resolveStorage());
      return isValidVramCheckpoint(raw) ? raw : null;
    },
    markAttempting(
      attemptingMb: number,
      lastPassedMb: number,
      formatLabel: string,
    ): VramCheckpoint {
      return save({
        version: 1,
        updatedAtIso: nowIso(),
        status: "running",
        lastPassedMb,
        attemptingMb,
        maxPassedMb: lastPassedMb,
        formatLabel,
      });
    },
    markCompleted(maxPassedMb: number, formatLabel: string, note?: string): VramCheckpoint {
      return save({
        version: 1,
        updatedAtIso: nowIso(),
        status: "completed",
        lastPassedMb: maxPassedMb,
        attemptingMb: maxPassedMb,
        maxPassedMb,
        formatLabel,
        ...(note !== undefined ? { note } : {}),
      });
    },
    markFailed(
      lastPassedMb: number,
      attemptingMb: number,
      status: Exclude<VramCheckpointStatus, "running" | "completed">,
      formatLabel: string,
      note?: string,
    ): VramCheckpoint {
      return save({
        version: 1,
        updatedAtIso: nowIso(),
        status,
        lastPassedMb,
        attemptingMb,
        maxPassedMb: lastPassedMb,
        formatLabel,
        ...(note !== undefined ? { note } : {}),
      });
    },
    clear(): void {
      const s = resolveStorage();
      if (!s) {
        return;
      }
      try {
        s.removeItem(VRAM_CHECKPOINT_STORAGE_KEY);
      } catch {
        // Ignore storage write failures
      }
    },
  };
}

export function formatVramCheckpointSummary(checkpoint: VramCheckpoint | null): {
  readonly headline: string;
  readonly detail: string;
  readonly status: "pass" | "warn" | "fail" | "info";
} {
  if (!checkpoint) {
    return {
      headline: "Not run (Press X to test)",
      detail: "Separate opt-in RGBA8 VRAM ladder (auto-checkpoints before each step)",
      status: "info",
    };
  }
  switch (checkpoint.status) {
    case "completed":
      return {
        headline: `Stable up to ${String(checkpoint.maxPassedMb)} MB`,
        detail: `${checkpoint.formatLabel}${checkpoint.note ? ` · ${checkpoint.note}` : ""}`,
        status: checkpoint.maxPassedMb >= 320 ? "pass" : "warn",
      };
    case "running":
      return {
        headline: `CRASHED @ ${String(checkpoint.attemptingMb)} MB (stable: ${String(checkpoint.lastPassedMb)} MB)`,
        detail: `Recovered crash checkpoint (${checkpoint.formatLabel})`,
        status: checkpoint.lastPassedMb >= 320 ? "warn" : "fail",
      };
    case "context-lost":
      return {
        headline: `CTX LOST @ ${String(checkpoint.attemptingMb)} MB (stable: ${String(checkpoint.lastPassedMb)} MB)`,
        detail: `${checkpoint.formatLabel}${checkpoint.note ? ` · ${checkpoint.note}` : ""}`,
        status: checkpoint.lastPassedMb >= 320 ? "warn" : "fail",
      };
    case "oom":
    case "error":
      return {
        headline: `${checkpoint.status === "oom" ? "OOM" : "ERR"} @ ${String(checkpoint.attemptingMb)} MB (stable: ${String(checkpoint.lastPassedMb)} MB)`,
        detail: `${checkpoint.formatLabel}${checkpoint.note ? ` · ${checkpoint.note}` : ""}`,
        status: checkpoint.lastPassedMb >= 320 ? "warn" : "fail",
      };
  }
}

export function buildScorecardRows(report: PerfSuiteReport): readonly ScorecardRow[] {
  const rows: ScorecardRow[] = [];
  const byId = new Map<string, SuiteSectionResult>();
  for (const section of report.sections) {
    byId.set(section.id, section);
  }

  const orderedIds = [
    "cpu",
    "drawCalls",
    "triangles",
    "lighting",
    "postFx",
    "combined",
    "canvas2d",
  ] as const;

  for (const id of orderedIds) {
    const section = byId.get(id);
    if (!section) {
      continue;
    }
    rows.push({
      id: section.id,
      label: section.title,
      result: section.headline,
      timing: section.detailSummary,
      status: section.status,
    });
  }

  const vramSection = byId.get("vram");
  if (vramSection) {
    rows.push({
      id: "vram",
      label: vramSection.title,
      result: vramSection.headline,
      timing: vramSection.detailSummary,
      status: vramSection.status,
    });
  } else {
    const formatted = formatVramCheckpointSummary(report.vramCheckpoint);
    rows.push({
      id: "vram",
      label: "Texture VRAM Ceiling",
      result: formatted.headline,
      timing: formatted.detail,
      status: formatted.status,
    });
  }

  return rows;
}
