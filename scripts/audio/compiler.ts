import { execFile, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as prettier from "prettier";
import {
  validateGameAudioManifest,
  type AudioGeneratorEngine,
  type ResolvedAudioManifestEntry,
  type ResolvedGameAudioManifest,
} from "./manifest.ts";
import { auditMp3Budgets, parseMp3Metadata, type Mp3Inspection } from "./mp3Inspect.ts";

const AUDIO_ASSET_EXTENSIONS = new Set([".mp3", ".wav", ".ogg", ".m4a"]);
const SOURCE_HASH_COMMENT_PATTERN = /^\/\/ @source-hash ([a-z0-9-]+):([a-z0-9]+)$/gm;
const FFMPEG_DURATION_PATTERN = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/;
const FFMPEG_MEAN_VOLUME_PATTERN = /mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/;
const FFMPEG_MAX_VOLUME_PATTERN = /max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/;
const FFMPEG_MOMENTARY_PATTERN = /lavfi\.r128\.M=(-?\d+(?:\.\d+)?)/g;
const MOMENTARY_WINDOW_SEC = 0.4;
/** How far a click may be pushed into the limiter so quiet-bodied foley still reaches its level. */
const MAX_TICK_LIMITING_DB = 6;
const FFMPEG_N_SAMPLES_PATTERN = /n_samples:\s*(\d+)/g;
const MIN_AUDIBLE_PEAK_DB = -65;
const SHORT_CLIP_NORM_THRESHOLD_SEC = 1.2;
const SAFE_ALIMITER_FILTER = "alimiter=limit=0.84:level=false:attack=2:release=40";

export interface AudioPipelineRunOptions {
  readonly rootDir: string;
  readonly mode: "generate" | "build" | "check";
  readonly gameFilter?: string;
  readonly assetFilter?: string;
  readonly force?: boolean;
  readonly ffmpegBin?: string;
}

interface AudioPipelineGameSummary {
  readonly gameId: string;
  readonly clipCount: number;
  readonly generatedCount: number;
  readonly totalBytes: number;
  readonly totalDurationSec: number;
  readonly outputs: readonly string[];
}

export interface AudioPipelineRunResult {
  readonly ok: boolean;
  readonly games: readonly AudioPipelineGameSummary[];
  readonly errors: readonly string[];
}

interface CompiledAudioArtifact {
  readonly entry: ResolvedAudioManifestEntry;
  readonly filename: string;
  readonly relativeImport: string;
  readonly sourceHash: string;
  readonly inspection: Mp3Inspection;
}

interface GeneratorBatchJob {
  readonly id: string;
  readonly outputPath: string;
  readonly prompt: string;
  readonly durationSec: number;
  readonly steps?: number;
  readonly seed?: number;
  readonly guidanceScale?: number;
  readonly bpm?: number;
  readonly keyScale?: string;
  readonly negativePrompt?: string;
}

function toUpperSnake(id: string): string {
  return id.replace(/[^a-zA-Z0-9]+/g, "_").toUpperCase();
}

function toCamelCase(id: string): string {
  return id.replace(/-([a-z0-9])/g, (_match, char: string) => char.toUpperCase());
}

function isExecutableFile(candidate: string): boolean {
  try {
    fs.accessSync(candidate, fs.constants.X_OK);
    return fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
}

export function resolveFfmpegBinary(explicitBin?: string): string | null {
  const envBin = process.env["FFMPEG_BIN"]?.trim();
  const candidates: string[] = [];
  if (explicitBin && explicitBin.trim().length > 0) {
    candidates.push(explicitBin.trim());
  }
  if (envBin) {
    candidates.push(envBin);
  }

  const home = os.homedir();
  const miseFfmpegDir = path.join(home, ".local", "share", "mise", "installs", "ffmpeg");
  candidates.push(
    path.join(miseFfmpegDir, "latest", "bin", "ffmpeg"),
    path.join(miseFfmpegDir, "latest", "ffmpeg"),
  );
  if (fs.existsSync(miseFfmpegDir)) {
    try {
      const subdirs = fs
        .readdirSync(miseFfmpegDir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort()
        .reverse();
      for (const sub of subdirs) {
        candidates.push(
          path.join(miseFfmpegDir, sub, "bin", "ffmpeg"),
          path.join(miseFfmpegDir, sub, "ffmpeg"),
        );
      }
    } catch {
      // Ignore unreadable mise directory
    }
  }

  candidates.push(
    path.join(home, ".local", "share", "mise", "shims", "ffmpeg"),
    "/opt/homebrew/bin/ffmpeg",
    "/usr/local/bin/ffmpeg",
    "/usr/bin/ffmpeg",
  );

  for (const candidate of candidates) {
    if (isExecutableFile(candidate)) {
      return candidate;
    }
  }

  const whichCmd = process.platform === "win32" ? "where" : "which";
  const probe = spawnSync(whichCmd, ["ffmpeg"], { encoding: "utf8" });
  if (probe.status === 0) {
    const resolved = probe.stdout.trim().split(/\r?\n/)[0]?.trim();
    if (resolved && isExecutableFile(resolved)) {
      return resolved;
    }
  }

  return null;
}

export function parseExistingAudioSourceHashes(generatedCode: string): ReadonlyMap<string, string> {
  const hashes = new Map<string, string>();
  SOURCE_HASH_COMMENT_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SOURCE_HASH_COMMENT_PATTERN.exec(generatedCode)) !== null) {
    const id = match[1];
    const hash = match[2];
    if (id && hash) {
      hashes.set(id, hash);
    }
  }
  return hashes;
}

export function computeAudioSourceHash(
  gameSrcDir: string,
  entry: ResolvedAudioManifestEntry,
): string {
  const hash = crypto.createHash("sha256");
  hash.update(
    JSON.stringify({
      id: entry.id,
      kind: entry.kind,
      source: entry.source,
      group: entry.group ?? null,
      gain: entry.gain,
      loop: entry.loop,
      trimSilence: entry.trimSilence,
      trimStartSec: entry.trimStartSec ?? null,
      maxDurationSec: entry.maxDurationSec ?? null,
      fadeInMs: entry.fadeInMs,
      fadeOutMs: entry.fadeOutMs,
      seamlessLoop: entry.seamlessLoop,
      loopCrossfadeMs: entry.loopCrossfadeMs,
      targetLufs: entry.targetLufs,
      highpassHz: entry.highpassHz ?? null,
      lowpassHz: entry.lowpassHz ?? null,
      channels: entry.channels,
      sampleRate: entry.sampleRate,
      bitrateKbps: entry.bitrateKbps,
      ...(entry.playbackRate !== undefined ? { playbackRate: entry.playbackRate } : {}),
      ...(entry.lowShelfDb !== undefined ? { lowShelfDb: entry.lowShelfDb } : {}),
      ...(entry.highShelfDb !== undefined ? { highShelfDb: entry.highShelfDb } : {}),
      ...(entry.targetMomentaryLufs !== undefined
        ? { targetMomentaryLufs: entry.targetMomentaryLufs }
        : {}),
    }),
  );

  const sourcePath = path.join(gameSrcDir, entry.source);
  hash.update("\0source\0");
  hash.update(fs.readFileSync(sourcePath));

  return hash.digest("hex").slice(0, 16);
}

interface ProcessResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly error?: Error;
}

function execFileSafe(
  bin: string,
  args: readonly string[],
  maxBuffer: number,
): Promise<ProcessResult> {
  return new Promise((resolve) => {
    execFile(bin, [...args], { encoding: "utf8", maxBuffer }, (err, stdout, stderr) => {
      if (!err) {
        resolve({ status: 0, stdout, stderr });
        return;
      }
      const execErr = err as NodeJS.ErrnoException & { readonly code?: string | number };
      if (typeof execErr.code === "number") {
        resolve({ status: execErr.code, stdout, stderr });
        return;
      }
      resolve({ status: null, stdout, stderr, error: err });
    });
  });
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  if (items.length === 0) {
    return results;
  }
  const workerCount = Math.max(1, Math.min(limit, items.length));
  let nextIndex = 0;

  const runWorker = async (): Promise<void> => {
    while (nextIndex < items.length) {
      const idx = nextIndex;
      nextIndex += 1;
      const item = items[idx];
      if (item !== undefined) {
        results[idx] = await worker(item, idx);
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

async function probeDurationWithFfmpeg(
  ffmpegBin: string,
  sourcePath: string,
): Promise<number | null> {
  const proc = await execFileSafe(ffmpegBin, ["-hide_banner", "-i", sourcePath], 4 * 1024 * 1024);
  const output = `${proc.stderr || ""}\n${proc.stdout || ""}`;
  const match = FFMPEG_DURATION_PATTERN.exec(output);
  if (!match) {
    return null;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || !Number.isFinite(seconds)) {
    return null;
  }
  return hours * 3600 + minutes * 60 + seconds;
}

export function buildPreNormFilterGraph(
  entry: ResolvedAudioManifestEntry,
  effectiveDurationSec: number | null,
  normFilter: string | null = null,
): { readonly filterComplex: string; readonly outputLabel: string } {
  const preStages: string[] = [];

  // Downmix stereo sources to mono BEFORE silence trimming, volume detection, loudnorm,
  // and limiting so centered mono SFX never receive a post-limiter +3 dB sum boost.
  // Using `<` preserves 1.0x gain on already-mono inputs and 0.5*L+0.5*R on stereo inputs.
  if (entry.channels === 1) {
    preStages.push("pan=mono|c0<c0+c1");
  }

  if (entry.playbackRate !== undefined && entry.playbackRate !== 1) {
    const scaledRate = Math.max(1000, Math.round(entry.sampleRate * entry.playbackRate));
    preStages.push(
      `aresample=${String(entry.sampleRate)}`,
      `asetrate=${String(scaledRate)}`,
      `aresample=${String(entry.sampleRate)}`,
    );
  }

  if (entry.trimStartSec !== undefined) {
    preStages.push(`atrim=start=${String(entry.trimStartSec)}`, "asetpts=PTS-STARTPTS");
  }

  if (entry.trimSilence) {
    preStages.push(
      "silenceremove=start_periods=1:start_duration=0.01:start_threshold=-42dB:detection=peak",
    );
  }

  if (entry.maxDurationSec !== undefined) {
    preStages.push(`atrim=duration=${String(entry.maxDurationSec)}`, "asetpts=PTS-STARTPTS");
  }

  if (entry.trimSilence) {
    preStages.push(
      "areverse",
      "silenceremove=start_periods=1:start_duration=0.01:start_threshold=-42dB:detection=peak",
      "areverse",
    );
  }

  if (entry.highpassHz !== undefined) {
    preStages.push(`highpass=f=${String(entry.highpassHz)}`);
  }
  if (entry.lowpassHz !== undefined) {
    preStages.push(`lowpass=f=${String(entry.lowpassHz)}`);
  }
  if (entry.lowShelfDb !== undefined && entry.lowShelfDb !== 0) {
    preStages.push(`bass=g=${String(entry.lowShelfDb)}:f=120:w=0.6`);
  }
  if (entry.highShelfDb !== undefined && entry.highShelfDb !== 0) {
    preStages.push(`treble=g=${String(entry.highShelfDb)}:f=3500:w=0.6`);
  }

  const crossfadeSec = entry.loopCrossfadeMs / 1000;
  const canSeamlessLoop =
    entry.seamlessLoop &&
    crossfadeSec > 0 &&
    effectiveDurationSec !== null &&
    effectiveDurationSec > crossfadeSec * 2.2;

  const postStages: string[] = [];
  if (entry.fadeInMs > 0) {
    const fadeInSec = entry.fadeInMs / 1000;
    postStages.push(`afade=t=in:st=0:d=${fadeInSec.toFixed(4)}`);
  }
  if (entry.fadeOutMs > 0) {
    const fadeOutSec = entry.fadeOutMs / 1000;
    postStages.push("areverse", `afade=t=in:st=0:d=${fadeOutSec.toFixed(4)}`, "areverse");
  }

  const chains: string[] = [];
  let currentLabel = "0:a";

  if (preStages.length > 0) {
    chains.push(`[${currentLabel}]${preStages.join(",")}[pre]`);
    currentLabel = "pre";
  }

  // For seamless loops, apply normalization + SAFE_ALIMITER_FILTER strictly BEFORE acrossfade
  // so alimiter's 2 ms attack lookahead never introduces a silent gap at the t=0 wrap boundary.
  if (canSeamlessLoop) {
    if (normFilter) {
      chains.push(`[${currentLabel}]${normFilter}[norm]`);
      currentLabel = "norm";
    }
    const xfade = crossfadeSec.toFixed(4);
    chains.push(
      `[${currentLabel}]asplit=2[loop_a][loop_b]`,
      `[loop_a]atrim=start=${xfade},asetpts=PTS-STARTPTS[loop_body]`,
      `[loop_b]atrim=end=${xfade},asetpts=PTS-STARTPTS[loop_head]`,
      `[loop_body][loop_head]acrossfade=d=${xfade}:c1=tri:c2=tri[looped]`,
    );
    currentLabel = "looped";
  }

  if (postStages.length > 0) {
    chains.push(`[${currentLabel}]${postStages.join(",")}[post]`);
    currentLabel = "post";
  }

  if (!canSeamlessLoop && normFilter) {
    chains.push(`[${currentLabel}]${normFilter}[norm]`);
    currentLabel = "norm";
  }

  return {
    filterComplex: chains.join(";"),
    outputLabel: currentLabel,
  };
}

export interface VolumeDetectStats {
  readonly sampleCount: number | null;
  readonly meanVolumeDb: number | null;
  readonly maxVolumeDb: number | null;
}

export interface LoudnormMeasuredStats {
  readonly inputI: number;
  readonly inputTp: number;
  readonly inputLra: number;
  readonly inputThresh: number;
  readonly targetOffset: number;
}

export function buildShortClipNormFilter(
  volumeStats: VolumeDetectStats,
  targetLufs: number | null,
): string {
  const maxVolDb = volumeStats.maxVolumeDb;
  if (maxVolDb !== null && maxVolDb > -70) {
    const peakCapGain = -2.0 - maxVolDb;
    const meanVolDb = volumeStats.meanVolumeDb;
    const rawGainDb =
      meanVolDb !== null && targetLufs !== null
        ? Math.min(peakCapGain, targetLufs - 2.0 - meanVolDb)
        : peakCapGain;
    const gainDb = Math.max(-24, Math.min(18, rawGainDb));
    return `volume=${gainDb.toFixed(2)}dB,${SAFE_ALIMITER_FILTER}`;
  }
  return SAFE_ALIMITER_FILTER;
}

/** Linear gain to a momentary-loudness target; only a peak above -2 dBFS reaches the limiter. */
export function buildMomentaryNormFilter(
  maxVolumeDb: number | null,
  measuredMomentaryLufs: number,
  targetMomentaryLufs: number,
): string {
  const wanted = targetMomentaryLufs - measuredMomentaryLufs;
  const allowed = maxVolumeDb === null ? wanted : -2 - maxVolumeDb + MAX_TICK_LIMITING_DB;
  const gainDb = Math.max(-48, Math.min(36, wanted, allowed));
  return `volume=${gainDb.toFixed(2)}dB,${SAFE_ALIMITER_FILTER}`;
}

/** Loudest momentary (0.4 s) value in `ebur128=metadata=1,ametadata=print` output. */
export function parseMaxMomentaryLufs(output: string): number | null {
  let loudest: number | null = null;
  for (const match of output.matchAll(FFMPEG_MOMENTARY_PATTERN)) {
    const value = Number(match[1]);
    if (Number.isFinite(value) && value > -100 && (loudest === null || value > loudest)) {
      loudest = value;
    }
  }
  return loudest;
}

async function measureMaxMomentaryLufs(
  ffmpegBin: string,
  sourcePath: string,
  filterComplex: string,
  outputLabel: string,
): Promise<number | null> {
  // The window needs 0.4 s of input, so short clips get silence after them.
  const meter = `apad=pad_dur=${String(MOMENTARY_WINDOW_SEC)},ebur128=metadata=1:framelog=quiet,ametadata=mode=print:key=lavfi.r128.M:file=-`;
  const graph = `${filterComplex ? `${filterComplex};` : ""}[${outputLabel}]${meter}[lm]`;
  const proc = await execFileSafe(
    ffmpegBin,
    ["-hide_banner", "-i", sourcePath, "-filter_complex", graph, "-map", "[lm]", "-f", "null", "-"],
    32 * 1024 * 1024,
  );
  return parseMaxMomentaryLufs(`${proc.stdout || ""}\n${proc.stderr || ""}`);
}

export function parseLoudnormJson(output: string): LoudnormMeasuredStats | null {
  const jsonMatches = output.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/g);
  if (!jsonMatches || jsonMatches.length === 0) {
    return null;
  }
  const candidate = jsonMatches[jsonMatches.length - 1];
  if (!candidate) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") {
    return null;
  }
  const record = parsed as Record<string, unknown>;
  const inputI = Number(record["input_i"]);
  const inputTp = Number(record["input_tp"]);
  const inputLra = Number(record["input_lra"]);
  const inputThresh = Number(record["input_thresh"]);
  const targetOffset = Number(record["target_offset"]);

  if (
    !Number.isFinite(inputI) ||
    !Number.isFinite(inputTp) ||
    !Number.isFinite(inputLra) ||
    !Number.isFinite(inputThresh) ||
    !Number.isFinite(targetOffset) ||
    inputI <= -70
  ) {
    return null;
  }
  return { inputI, inputTp, inputLra, inputThresh, targetOffset };
}

export function buildTwoPassLoudnormFilter(
  targetLufs: number,
  measured: LoudnormMeasuredStats,
): string {
  return (
    [
      `loudnorm=I=${String(targetLufs)}`,
      "TP=-2.0",
      "LRA=11",
      `measured_I=${measured.inputI.toFixed(2)}`,
      `measured_TP=${measured.inputTp.toFixed(2)}`,
      `measured_LRA=${measured.inputLra.toFixed(2)}`,
      `measured_thresh=${measured.inputThresh.toFixed(2)}`,
      `offset=${measured.targetOffset.toFixed(2)}`,
      "linear=true",
      "print_format=summary",
    ].join(":") + `,${SAFE_ALIMITER_FILTER}`
  );
}

async function measureLoudnormPass1(
  ffmpegBin: string,
  sourcePath: string,
  filterComplex: string,
  outputLabel: string,
  targetLufs: number,
): Promise<LoudnormMeasuredStats | null> {
  const pass1Filter = `loudnorm=I=${String(targetLufs)}:TP=-2.0:LRA=11:print_format=json`;
  const fullGraph = filterComplex
    ? `${filterComplex};[${outputLabel}]${pass1Filter}[ln]`
    : `[${outputLabel}]${pass1Filter}[ln]`;

  const proc = await execFileSafe(
    ffmpegBin,
    [
      "-hide_banner",
      "-i",
      sourcePath,
      "-filter_complex",
      fullGraph,
      "-map",
      "[ln]",
      "-f",
      "null",
      "-",
    ],
    8 * 1024 * 1024,
  );

  if (proc.error || proc.status !== 0) {
    return null;
  }
  const output = `${proc.stderr || ""}\n${proc.stdout || ""}`;
  return parseLoudnormJson(output);
}

async function detectVolumeStats(
  ffmpegBin: string,
  sourcePath: string,
  filterComplex: string,
  outputLabel: string,
  entry: ResolvedAudioManifestEntry,
): Promise<VolumeDetectStats> {
  const channelLayout = entry.channels === 1 ? "mono" : "stereo";
  // Conform sample rate and channel layout BEFORE volumedetect so n_samples / (sampleRate * channels)
  // always yields the exact post-trim duration regardless of source WAV rate/channel differences.
  const conformAndDetect = `aresample=${String(entry.sampleRate)},aformat=channel_layouts=${channelLayout},volumedetect`;
  const fullGraph = filterComplex
    ? `${filterComplex};[${outputLabel}]${conformAndDetect}[vd]`
    : `[${outputLabel}]${conformAndDetect}[vd]`;

  const proc = await execFileSafe(
    ffmpegBin,
    [
      "-hide_banner",
      "-i",
      sourcePath,
      "-filter_complex",
      fullGraph,
      "-map",
      "[vd]",
      "-ar",
      String(entry.sampleRate),
      "-ac",
      String(entry.channels),
      "-f",
      "null",
      "-",
    ],
    8 * 1024 * 1024,
  );

  const output = `${proc.stderr || ""}\n${proc.stdout || ""}`;
  let sampleCount: number | null = null;
  FFMPEG_N_SAMPLES_PATTERN.lastIndex = 0;
  let sampleMatch: RegExpExecArray | null;
  while ((sampleMatch = FFMPEG_N_SAMPLES_PATTERN.exec(output)) !== null) {
    const parsed = Number(sampleMatch[1]);
    if (Number.isFinite(parsed)) {
      sampleCount = parsed;
    }
  }

  const meanMatch = FFMPEG_MEAN_VOLUME_PATTERN.exec(output);
  const parsedMeanDb = meanMatch ? Number(meanMatch[1]) : Number.NaN;
  const meanVolumeDb = Number.isFinite(parsedMeanDb) ? parsedMeanDb : null;

  const match = FFMPEG_MAX_VOLUME_PATTERN.exec(output);
  const parsedDb = match ? Number(match[1]) : Number.NaN;
  const maxVolumeDb = Number.isFinite(parsedDb) ? parsedDb : null;
  return { sampleCount, meanVolumeDb, maxVolumeDb };
}

async function runFfmpegEncode(
  ffmpegBin: string,
  sourcePath: string,
  outPath: string,
  entry: ResolvedAudioManifestEntry,
  effectiveDurationSec: number | null,
  normFilter: string | null,
): Promise<{ readonly ok: boolean; readonly errorOutput: string }> {
  const args: string[] = ["-hide_banner", "-loglevel", "error", "-y", "-i", sourcePath];

  const { filterComplex: finalGraph, outputLabel: finalLabel } = buildPreNormFilterGraph(
    entry,
    effectiveDurationSec,
    normFilter,
  );

  if (finalGraph) {
    args.push("-filter_complex", finalGraph, "-map", `[${finalLabel}]`);
  }

  args.push(
    "-vn",
    "-ac",
    String(entry.channels),
    "-ar",
    String(entry.sampleRate),
    "-c:a",
    "libmp3lame",
    "-b:a",
    `${String(entry.bitrateKbps)}k`,
    "-write_xing",
    "1",
    outPath,
  );

  const proc = await execFileSafe(ffmpegBin, args, 16 * 1024 * 1024);

  if (proc.error) {
    return {
      ok: false,
      errorOutput: `Failed to execute ffmpeg (${ffmpegBin}): ${proc.error.message}`,
    };
  }
  if (proc.status !== 0) {
    const out = [proc.stderr, proc.stdout].filter(Boolean).join("\n").trim();
    return {
      ok: false,
      errorOutput: `ffmpeg exited with status ${String(proc.status)}:\n${out.slice(-2000)}`,
    };
  }
  return { ok: true, errorOutput: "" };
}

async function compileClipWithFfmpeg(
  ffmpegBin: string,
  sourcePath: string,
  outPath: string,
  entry: ResolvedAudioManifestEntry,
): Promise<void> {
  const rawDuration = await probeDurationWithFfmpeg(ffmpegBin, sourcePath);
  let effectiveDuration = rawDuration;
  if (effectiveDuration !== null) {
    if (entry.playbackRate !== undefined) {
      effectiveDuration = effectiveDuration / entry.playbackRate;
    }
    if (entry.trimStartSec !== undefined) {
      effectiveDuration = Math.max(0, effectiveDuration - entry.trimStartSec);
    }
    if (entry.maxDurationSec !== undefined) {
      effectiveDuration = Math.min(effectiveDuration, entry.maxDurationSec);
    }
  }

  const { filterComplex, outputLabel } = buildPreNormFilterGraph(entry, effectiveDuration);

  const volumeStats = await detectVolumeStats(
    ffmpegBin,
    sourcePath,
    filterComplex,
    outputLabel,
    entry,
  );
  if (volumeStats.sampleCount === 0) {
    throw new Error(
      `Filtered audio is empty (0 samples after trimming/silenceremove). Check whether "${entry.source}" is silent or adjust trimSilence/trimStartSec.`,
    );
  }
  if (volumeStats.maxVolumeDb !== null && volumeStats.maxVolumeDb <= MIN_AUDIBLE_PEAK_DB) {
    throw new Error(
      `Filtered audio is effectively silent (peak ${volumeStats.maxVolumeDb.toFixed(1)} dB <= ${String(MIN_AUDIBLE_PEAK_DB)} dB). Regenerate "${entry.source}" with a different prompt or seed.`,
    );
  }

  if (entry.targetMomentaryLufs !== undefined) {
    const momentary = await measureMaxMomentaryLufs(
      ffmpegBin,
      sourcePath,
      filterComplex,
      outputLabel,
    );
    if (momentary === null) {
      throw new Error(`Could not measure the momentary loudness of "${entry.source}"`);
    }
    const res = await runFfmpegEncode(
      ffmpegBin,
      sourcePath,
      outPath,
      entry,
      effectiveDuration,
      buildMomentaryNormFilter(volumeStats.maxVolumeDb, momentary, entry.targetMomentaryLufs),
    );
    if (!res.ok) {
      throw new Error(res.errorOutput);
    }
    return;
  }

  const buildPeakNormFilter = (): string => buildShortClipNormFilter(volumeStats, entry.targetLufs);

  if (entry.targetLufs === null) {
    const res = await runFfmpegEncode(
      ffmpegBin,
      sourcePath,
      outPath,
      entry,
      effectiveDuration,
      null,
    );
    if (!res.ok) {
      throw new Error(res.errorOutput);
    }
    return;
  }

  // Short transient SFX (< 1.2s post-trim) can fail or distort under EBU R128 loudnorm;
  // use RMS/peak-targeted linear volume + non-boosting limiter to hit targetLufs without clipping.
  const postTrimDurationSec =
    volumeStats.sampleCount !== null && volumeStats.sampleCount > 0
      ? volumeStats.sampleCount / (entry.sampleRate * entry.channels)
      : effectiveDuration;
  const useShortTransientNorm =
    postTrimDurationSec !== null && postTrimDurationSec < SHORT_CLIP_NORM_THRESHOLD_SEC;
  if (useShortTransientNorm) {
    const res = await runFfmpegEncode(
      ffmpegBin,
      sourcePath,
      outPath,
      entry,
      effectiveDuration,
      buildPeakNormFilter(),
    );
    if (!res.ok) {
      throw new Error(res.errorOutput);
    }
    return;
  }

  const measuredLoudnorm = await measureLoudnormPass1(
    ffmpegBin,
    sourcePath,
    filterComplex,
    outputLabel,
    entry.targetLufs,
  );
  const loudnormFilter = measuredLoudnorm
    ? buildTwoPassLoudnormFilter(entry.targetLufs, measuredLoudnorm)
    : `loudnorm=I=${String(entry.targetLufs)}:TP=-2.0:LRA=11,${SAFE_ALIMITER_FILTER}`;
  const primary = await runFfmpegEncode(
    ffmpegBin,
    sourcePath,
    outPath,
    entry,
    effectiveDuration,
    loudnormFilter,
  );
  if (primary.ok) {
    return;
  }

  // Fallback to peak/RMS normalization if loudnorm rejects a post-trimmed clip
  const fallback = await runFfmpegEncode(
    ffmpegBin,
    sourcePath,
    outPath,
    entry,
    effectiveDuration,
    buildPeakNormFilter(),
  );
  if (!fallback.ok) {
    throw new Error(fallback.errorOutput || primary.errorOutput);
  }
}

function invokeGeneratorBatch(
  rootDir: string,
  engine: AudioGeneratorEngine,
  jobs: readonly GeneratorBatchJob[],
): void {
  if (jobs.length === 0) {
    return;
  }

  const pythonBin =
    engine === "tangoflux"
      ? path.join(rootDir, ".cache", "audio-tools", "tangoflux", ".venv", "bin", "python")
      : path.join(rootDir, ".cache", "audio-tools", "acestep", "repo", ".venv", "bin", "python");

  if (!isExecutableFile(pythonBin)) {
    throw new Error(
      `Project-local ${engine} Python environment not found at ${path.relative(rootDir, pythonBin)}. Run \`yarn audio:setup ${engine}\` first.`,
    );
  }

  const runnerPath = path.join(
    rootDir,
    "scripts",
    "audio",
    engine === "tangoflux" ? "tangoflux_runner.py" : "acestep_runner.py",
  );
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), `slxg-audio-${engine}-`));
  const batchPath = path.join(tempDir, "batch.json");

  try {
    fs.writeFileSync(batchPath, JSON.stringify(jobs, null, 2), "utf8");
    const proc = spawnSync(pythonBin, [runnerPath, "--batch", batchPath], {
      cwd: rootDir,
      stdio: "inherit",
    });
    if (proc.error) {
      throw new Error(`Failed to execute ${engine} generator: ${proc.error.message}`);
    }
    if (proc.status !== 0) {
      throw new Error(`${engine} generator exited with status ${String(proc.status)}`);
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

export async function generateAudioModuleCode(
  manifest: ResolvedGameAudioManifest,
  artifacts: readonly CompiledAudioArtifact[],
  rootDir: string,
): Promise<string> {
  const lines: string[] = [
    "// AUTO-GENERATED BY `yarn audio:build` — DO NOT EDIT MANUALLY.",
    `// Source manifest: assets-src/${manifest.gameId}/audio.json`,
  ];

  for (const artifact of artifacts) {
    lines.push(`// @source-hash ${artifact.entry.id}:${artifact.sourceHash}`);
  }

  lines.push("");
  lines.push('import type { CompiledAudioAsset } from "../../../shared/soundAssets.ts";');

  for (const artifact of artifacts) {
    const varName = `${toCamelCase(artifact.entry.id)}AudioUrl`;
    lines.push(`import ${varName} from ${JSON.stringify(artifact.relativeImport)};`);
  }

  lines.push("");

  const exportNames: { readonly id: string; readonly constName: string }[] = [];

  for (const artifact of artifacts) {
    const { entry, inspection } = artifact;
    const exportName = `${toUpperSnake(entry.id)}_AUDIO`;
    const urlVar = `${toCamelCase(entry.id)}AudioUrl`;
    exportNames.push({ id: entry.id, constName: exportName });

    lines.push(`const ${exportName}: CompiledAudioAsset = {`);
    lines.push(`  id: ${JSON.stringify(entry.id)},`);
    lines.push(`  url: ${urlVar},`);
    lines.push(`  kind: ${JSON.stringify(entry.kind)},`);
    lines.push(`  durationSec: ${String(inspection.durationSec)},`);
    lines.push(`  sampleRate: ${String(inspection.sampleRate)},`);
    lines.push(`  channels: ${String(inspection.channels)},`);
    lines.push(`  bytes: ${String(inspection.byteLength)},`);
    lines.push(`  loop: ${String(entry.loop)},`);
    lines.push(`  gain: ${String(entry.gain)},`);
    if (entry.group !== undefined) {
      lines.push(`  group: ${JSON.stringify(entry.group)},`);
    }
    lines.push("};");
    lines.push("");
  }

  lines.push("export const AUDIO_ASSET_LIST: readonly CompiledAudioAsset[] = [");
  for (const item of exportNames) {
    lines.push(`  ${item.constName},`);
  }
  lines.push("];");
  lines.push("");

  const rawSource = lines.join("\n");
  const prettierConfig = await prettier.resolveConfig(path.join(rootDir, ".prettierrc.json"));
  return prettier.format(rawSource, {
    ...prettierConfig,
    parser: "typescript",
  });
}

function listAudioFilesRecursive(dirPath: string): string[] {
  if (!fs.existsSync(dirPath)) {
    return [];
  }
  const found: string[] = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      found.push(...listAudioFilesRecursive(full));
    } else if (
      entry.isFile() &&
      AUDIO_ASSET_EXTENSIONS.has(path.extname(entry.name).toLowerCase())
    ) {
      found.push(full);
    }
  }
  return found.sort();
}

export async function runAudioAssetPipeline(
  options: AudioPipelineRunOptions,
): Promise<AudioPipelineRunResult> {
  const { rootDir, mode, gameFilter, assetFilter, force } = options;
  const assetsSrcRoot = path.join(rootDir, "assets-src");
  const gamesRoot = path.join(rootDir, "src", "games");
  const errors: string[] = [];
  const games: AudioPipelineGameSummary[] = [];

  const manifestGameIds: string[] = [];
  if (fs.existsSync(assetsSrcRoot)) {
    const entries = fs.readdirSync(assetsSrcRoot, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (gameFilter && entry.name !== gameFilter) continue;
      const audioManifestPath = path.join(assetsSrcRoot, entry.name, "audio.json");
      if (fs.existsSync(audioManifestPath)) {
        manifestGameIds.push(entry.name);
      }
    }
  }
  manifestGameIds.sort();

  // Mode: generate (batches TangoFlux & ACE-Step jobs across all matching manifests)
  if (mode === "generate") {
    const jobsByEngine: Record<AudioGeneratorEngine, GeneratorBatchJob[]> = {
      tangoflux: [],
      acestep: [],
    };
    const generatedByGame = new Map<string, string[]>();
    const totalClipsByGame = new Map<string, number>();

    for (const gameId of manifestGameIds) {
      const gameSrcDir = path.join(assetsSrcRoot, gameId);
      const manifestPath = path.join(gameSrcDir, "audio.json");
      let manifest: ResolvedGameAudioManifest;
      try {
        const parsed: unknown = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
        manifest = validateGameAudioManifest(parsed, gameId);
      } catch (err) {
        errors.push(
          `Invalid audio manifest at assets-src/${gameId}/audio.json: ${err instanceof Error ? err.message : String(err)}`,
        );
        continue;
      }

      totalClipsByGame.set(gameId, manifest.clips.length);
      const gameOutputs: string[] = [];
      generatedByGame.set(gameId, gameOutputs);

      for (const entry of manifest.clips) {
        if (assetFilter !== undefined && assetFilter !== entry.id) {
          continue;
        }
        if (!entry.generator) {
          continue;
        }
        const sourcePath = path.join(gameSrcDir, entry.source);
        if (!force && fs.existsSync(sourcePath)) {
          continue;
        }
        jobsByEngine[entry.generator.engine].push({
          id: `${gameId}/${entry.id}`,
          outputPath: sourcePath,
          prompt: entry.generator.prompt,
          durationSec: entry.generator.durationSec,
          ...(entry.generator.steps !== undefined ? { steps: entry.generator.steps } : {}),
          ...(entry.generator.seed !== undefined ? { seed: entry.generator.seed } : {}),
          ...(entry.generator.guidanceScale !== undefined
            ? { guidanceScale: entry.generator.guidanceScale }
            : {}),
          ...(entry.generator.bpm !== undefined ? { bpm: entry.generator.bpm } : {}),
          ...(entry.generator.keyScale !== undefined ? { keyScale: entry.generator.keyScale } : {}),
          ...(entry.generator.negativePrompt !== undefined
            ? { negativePrompt: entry.generator.negativePrompt }
            : {}),
        });
        gameOutputs.push(path.relative(rootDir, sourcePath));
      }
    }

    if (errors.length === 0) {
      for (const engine of ["tangoflux", "acestep"] as const) {
        const engineJobs = jobsByEngine[engine];
        if (engineJobs.length === 0) continue;
        try {
          invokeGeneratorBatch(rootDir, engine, engineJobs);
        } catch (err) {
          errors.push(err instanceof Error ? err.message : String(err));
        }
      }
    }

    for (const gameId of manifestGameIds) {
      const outputs = generatedByGame.get(gameId) ?? [];
      games.push({
        gameId,
        clipCount: totalClipsByGame.get(gameId) ?? 0,
        generatedCount: outputs.length,
        totalBytes: 0,
        totalDurationSec: 0,
        outputs,
      });
    }

    return {
      ok: errors.length === 0,
      games,
      errors,
    };
  }

  // Modes: build & check
  let ffmpegBin: string | null = null;
  let ffmpegResolved = false;
  const ensureFfmpegBin = (): string | null => {
    if (!ffmpegResolved) {
      ffmpegBin = resolveFfmpegBinary(options.ffmpegBin);
      ffmpegResolved = true;
    }
    return ffmpegBin;
  };
  const clipConcurrency = Math.max(1, Math.min(4, os.availableParallelism()));

  const declaredOutputFilesByGame = new Map<string, Set<string>>();
  const failedGameIds = new Set<string>();

  for (const gameId of manifestGameIds) {
    const gameSrcDir = path.join(assetsSrcRoot, gameId);
    const gameTargetDir = path.join(gamesRoot, gameId);
    if (!fs.existsSync(gameTargetDir)) {
      errors.push(
        `assets-src/${gameId}/audio.json does not match an existing game folder at src/games/${gameId}/`,
      );
      continue;
    }

    const manifestPath = path.join(gameSrcDir, "audio.json");
    let manifest: ResolvedGameAudioManifest;
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      manifest = validateGameAudioManifest(parsed, gameId);
    } catch (err) {
      errors.push(
        `Invalid audio manifest at assets-src/${gameId}/audio.json: ${err instanceof Error ? err.message : String(err)}`,
      );
      failedGameIds.add(gameId);
      continue;
    }

    const outAssetsDir = path.join(gameTargetDir, "assets");
    const outAudioDir = path.join(outAssetsDir, "audio");
    const generatedModulePath = path.join(outAssetsDir, "audio.generated.ts");

    const existingSourceHashes =
      mode === "build" && fs.existsSync(generatedModulePath)
        ? parseExistingAudioSourceHashes(fs.readFileSync(generatedModulePath, "utf8"))
        : null;

    if (mode === "build") {
      fs.mkdirSync(outAudioDir, { recursive: true });
    }

    const declaredFiles = new Set<string>();
    for (const entry of manifest.clips) {
      declaredFiles.add(path.resolve(path.join(outAudioDir, `${entry.id}.mp3`)));
    }

    interface PreparedClipTask {
      readonly entry: ResolvedAudioManifestEntry;
      readonly sourcePath: string;
      readonly filename: string;
      readonly outPath: string;
      readonly sourceHash: string;
      readonly matchesFilter: boolean;
      readonly shouldBuild: boolean;
    }

    const preparedTasks: (PreparedClipTask | { readonly error: string })[] = [];
    let needsFfmpeg = false;
    for (const entry of manifest.clips) {
      const sourcePath = path.join(gameSrcDir, entry.source);
      if (!fs.existsSync(sourcePath)) {
        preparedTasks.push({
          error: `[${gameId}] ${entry.id}: missing source file "${entry.source}"`,
        });
        continue;
      }

      const filename = `${entry.id}.mp3`;
      const outPath = path.join(outAudioDir, filename);
      const sourceHash = computeAudioSourceHash(gameSrcDir, entry);
      const matchesFilter = assetFilter === undefined || assetFilter === entry.id;
      const isUpToDate =
        mode === "build" &&
        !force &&
        fs.existsSync(outPath) &&
        existingSourceHashes?.get(entry.id) === sourceHash;
      const shouldBuild = mode === "build" && matchesFilter && !isUpToDate;
      if (shouldBuild) {
        needsFfmpeg = true;
      }
      preparedTasks.push({
        entry,
        sourcePath,
        filename,
        outPath,
        sourceHash,
        matchesFilter,
        shouldBuild,
      });
    }

    let resolvedFfmpeg: string | null = null;
    if (needsFfmpeg) {
      resolvedFfmpeg = ensureFfmpegBin();
      if (!resolvedFfmpeg) {
        return {
          ok: false,
          games: [],
          errors: [
            "ffmpeg executable not found. Install ffmpeg (e.g. via mise or Homebrew) or set FFMPEG_BIN.",
          ],
        };
      }
    }

    interface ClipProcessOutcome {
      readonly artifact?: CompiledAudioArtifact;
      readonly output?: string;
      readonly errors: readonly string[];
    }

    const clipOutcomes = await mapWithConcurrency(
      preparedTasks,
      needsFfmpeg ? clipConcurrency : 1,
      async (task): Promise<ClipProcessOutcome> => {
        if ("error" in task) {
          return { errors: [task.error] };
        }
        const { entry, sourcePath, filename, outPath, sourceHash, matchesFilter, shouldBuild } =
          task;

        if (shouldBuild && resolvedFfmpeg) {
          const tempOutPath = path.join(outAudioDir, `.${entry.id}.tmp-${String(process.pid)}.mp3`);
          try {
            await compileClipWithFfmpeg(resolvedFfmpeg, sourcePath, tempOutPath, entry);
            const mp3Bytes = fs.readFileSync(tempOutPath);
            const inspection = parseMp3Metadata(mp3Bytes);
            const budgetErrors = auditMp3Budgets(inspection, {
              label: `[${gameId}] ${entry.id}`,
              maxBytes: entry.maxBytes,
              expectedChannels: entry.channels,
              expectedSampleRate: entry.sampleRate,
            });
            if (budgetErrors.length > 0) {
              return { errors: budgetErrors };
            }

            fs.renameSync(tempOutPath, outPath);
            return {
              artifact: {
                entry,
                filename,
                relativeImport: `./audio/${filename}`,
                sourceHash,
                inspection,
              },
              output: path.relative(rootDir, outPath),
              errors: [],
            };
          } catch (err) {
            return {
              errors: [
                `[${gameId}] ${entry.id}: ${err instanceof Error ? err.message : String(err)}`,
              ],
            };
          } finally {
            fs.rmSync(tempOutPath, { force: true });
          }
        }

        if (!fs.existsSync(outPath)) {
          return {
            errors: [
              `[${gameId}] Missing compiled audio ${path.relative(rootDir, outPath)} — run \`yarn audio:build\``,
            ],
          };
        }
        try {
          const mp3Bytes = fs.readFileSync(outPath);
          const inspection = parseMp3Metadata(mp3Bytes);
          const budgetErrors = auditMp3Budgets(inspection, {
            label: `[${gameId}] ${entry.id}`,
            maxBytes: entry.maxBytes,
            expectedChannels: entry.channels,
            expectedSampleRate: entry.sampleRate,
          });
          if (budgetErrors.length > 0) {
            return { errors: budgetErrors };
          }
          const preservedSourceHash =
            mode === "build" && !matchesFilter
              ? (existingSourceHashes?.get(entry.id) ?? "unbuilt")
              : sourceHash;
          return {
            artifact: {
              entry,
              filename,
              relativeImport: `./audio/${filename}`,
              sourceHash: preservedSourceHash,
              inspection,
            },
            output: path.relative(rootDir, outPath),
            errors: [],
          };
        } catch (err) {
          return {
            errors: [
              `[${gameId}] ${entry.id}: invalid MP3 (${err instanceof Error ? err.message : String(err)})`,
            ],
          };
        }
      },
    );

    const artifacts: CompiledAudioArtifact[] = [];
    const outputs: string[] = [];
    let totalBytes = 0;
    let totalDurationSec = 0;

    for (const outcome of clipOutcomes) {
      if (outcome.errors.length > 0) {
        errors.push(...outcome.errors);
      } else if (outcome.artifact && outcome.output) {
        artifacts.push(outcome.artifact);
        outputs.push(outcome.output);
        totalBytes += outcome.artifact.inspection.byteLength;
        totalDurationSec += outcome.artifact.inspection.durationSec;
      }
    }

    if (artifacts.length !== manifest.clips.length) {
      failedGameIds.add(gameId);
      continue;
    }

    const generatedModuleSource = await generateAudioModuleCode(manifest, artifacts, rootDir);

    if (mode === "build") {
      fs.writeFileSync(generatedModulePath, generatedModuleSource, "utf8");

      if (!assetFilter) {
        for (const audioPath of listAudioFilesRecursive(outAudioDir)) {
          if (!declaredFiles.has(path.resolve(audioPath))) {
            fs.unlinkSync(audioPath);
          }
        }
      }
    } else if (!fs.existsSync(generatedModulePath)) {
      errors.push(
        `[${gameId}] Missing ${path.relative(rootDir, generatedModulePath)} — run \`yarn audio:build\``,
      );
    } else {
      const existingCode = fs.readFileSync(generatedModulePath, "utf8");
      if (existingCode !== generatedModuleSource) {
        errors.push(
          `[${gameId}] ${path.relative(rootDir, generatedModulePath)} is out of sync with assets-src/${gameId}/ — run \`yarn audio:build\``,
        );
      }
    }

    outputs.push(path.relative(rootDir, generatedModulePath));
    declaredOutputFilesByGame.set(gameId, declaredFiles);
    games.push({
      gameId,
      clipCount: artifacts.length,
      generatedCount: 0,
      totalBytes,
      totalDurationSec: Math.round(totalDurationSec * 100) / 100,
      outputs,
    });
  }

  // Guard against rogue/untracked audio files committed anywhere inside src/games/*/assets/
  if (fs.existsSync(gamesRoot)) {
    const gameDirs = fs
      .readdirSync(gamesRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .filter((name) => !gameFilter || name === gameFilter)
      .sort();

    for (const gameId of gameDirs) {
      if (failedGameIds.has(gameId)) {
        continue;
      }
      const assetsDir = path.join(gamesRoot, gameId, "assets");
      const audioFiles = listAudioFilesRecursive(assetsDir);
      const declared = declaredOutputFilesByGame.get(gameId) ?? new Set<string>();
      for (const audioPath of audioFiles) {
        if (!declared.has(path.resolve(audioPath))) {
          errors.push(
            `[${gameId}] Untracked audio file ${path.relative(rootDir, audioPath)} is not declared in assets-src/${gameId}/audio.json`,
          );
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    games,
    errors,
  };
}
