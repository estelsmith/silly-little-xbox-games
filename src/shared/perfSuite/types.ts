import type { AbstractEngine } from "@babylonjs/core/Engines/abstractEngine";
import type { HostBuildInfo } from "../hostBridge.ts";
import type { StorageLike } from "../storage.ts";

export const PERF_SUITE_GAME_ID = "__perf-suite__";

export type SuiteRunMode = "full" | "vram";

type SuiteSectionId =
  "cpu" | "drawCalls" | "triangles" | "lighting" | "postFx" | "combined" | "canvas2d" | "vram";

export type SuiteSectionStatus = "pass" | "warn" | "fail" | "info" | "skipped";

interface CompressedTextureSupport {
  readonly s3tc: boolean;
  readonly bptc: boolean;
  readonly etc: boolean;
  readonly astc: boolean;
}

export interface DeviceCapabilities {
  readonly renderer: string;
  readonly vendor: string;
  readonly webglVersion: string;
  readonly maxTextureSize: number;
  readonly maxFragmentUniformVectors: number;
  readonly maxUniformBufferBindings: number;
  readonly maxSamples: number;
  readonly maxDrawBuffers: number;
  readonly compressedTextures: CompressedTextureSupport;
  readonly timerQueryAvailable: boolean;
  readonly webGpuAvailable: boolean;
  readonly hardwareConcurrency: number;
  readonly deviceMemoryGb: number | null;
  readonly isXboxHost: boolean;
  readonly viewportCssWidth: number;
  readonly viewportCssHeight: number;
  readonly devicePixelRatio: number;
  readonly backingWidth: number;
  readonly backingHeight: number;
  readonly detectedRefreshHz: number;
  readonly webBuildHash: string;
  readonly uwpVersion: string | null;
}

export interface FrameStatsSummary {
  readonly sampleCount: number;
  readonly p50RafMs: number;
  readonly p95RafMs: number;
  readonly maxRafMs: number;
  readonly fps: number;
  readonly p50CpuMs: number;
  readonly p95CpuMs: number;
  readonly maxCpuMs: number;
  readonly p50GpuMs: number | null;
  readonly p95GpuMs: number | null;
  readonly framesOver33Ms: number;
}

export interface StepMeasurement extends FrameStatsSummary {
  readonly id: string;
  readonly label: string;
  readonly loadValue: number;
  readonly loadUnit: string;
  readonly compileMs: number | null;
  readonly passed60Fps: boolean;
  readonly note?: string;
}

export interface SuiteSectionResult {
  readonly id: SuiteSectionId;
  readonly title: string;
  readonly headline: string;
  readonly detailSummary: string;
  readonly status: SuiteSectionStatus;
  readonly steps: readonly StepMeasurement[];
}

export type VramCheckpointStatus = "running" | "completed" | "context-lost" | "oom" | "error";

export interface VramCheckpoint {
  readonly version: 1;
  readonly updatedAtIso: string;
  readonly status: VramCheckpointStatus;
  readonly lastPassedMb: number;
  readonly attemptingMb: number;
  readonly maxPassedMb: number;
  readonly formatLabel: string;
  readonly note?: string;
}

export interface PerfSuiteReport {
  readonly runMode: SuiteRunMode;
  readonly capabilities: DeviceCapabilities;
  readonly sections: readonly SuiteSectionResult[];
  readonly vramCheckpoint: VramCheckpoint | null;
  readonly totalDurationSec: number;
  readonly completedAtIso: string;
  readonly aborted: boolean;
}

export interface PerfSuiteProgress {
  readonly phase: "idle" | "running" | "done";
  readonly runMode: SuiteRunMode;
  readonly currentIndex: number;
  readonly totalSteps: number;
  readonly stageTitle: string;
  readonly stepLabel: string;
  readonly liveFps: number;
  readonly liveCpuMs: number;
}

export interface ScorecardRow {
  readonly id: SuiteSectionId;
  readonly label: string;
  readonly result: string;
  readonly timing: string;
  readonly status: SuiteSectionStatus;
}

export interface PerfSuiteTimingConfig {
  readonly refreshProbeFrames: number;
  readonly warmupFrames: number;
  readonly sampleFrames: number;
  readonly cpuSampleFrames: number;
  readonly cpuWorkUnitsPerFrame: number;
  readonly vramSettleFrames: number;
  readonly drawCallTiers: readonly number[];
  readonly triangleTiers: readonly number[];
  readonly vramTiersMb: readonly number[];
  readonly canvas2dTiers: readonly number[];
}

export interface PerfSuiteOptions {
  readonly engineFactory?: (canvas: HTMLCanvasElement) => AbstractEngine;
  readonly getHostBuildInfo?: () => HostBuildInfo | null;
  readonly storage?: StorageLike | null;
  readonly fastMode?: boolean;
  readonly autoStart?: boolean;
  readonly timingOverrides?: Partial<PerfSuiteTimingConfig>;
}
