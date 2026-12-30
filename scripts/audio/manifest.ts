import path from "node:path";
import type { AudioClipKind } from "../../src/shared/soundAssets.ts";

export type AudioGeneratorEngine = "tangoflux" | "acestep";

interface ResolvedAudioGeneratorSpec {
  readonly engine: AudioGeneratorEngine;
  readonly prompt: string;
  readonly durationSec: number;
  readonly steps?: number;
  readonly seed?: number;
  readonly guidanceScale?: number;
  readonly bpm?: number;
  readonly keyScale?: string;
  readonly negativePrompt?: string;
}

export interface ResolvedAudioManifestEntry {
  readonly id: string;
  readonly kind: AudioClipKind;
  readonly source: string;
  readonly group?: string;
  readonly gain: number;
  readonly loop: boolean;
  readonly generator?: ResolvedAudioGeneratorSpec;
  readonly trimSilence: boolean;
  readonly trimStartSec?: number;
  readonly maxDurationSec?: number;
  readonly fadeInMs: number;
  readonly fadeOutMs: number;
  readonly seamlessLoop: boolean;
  readonly loopCrossfadeMs: number;
  readonly targetLufs: number | null;
  /**
   * Loudest 0.4 s in K-weighted LUFS. Use it for every short sound: unlike `targetLufs` it hears a
   * sub-heavy clip as quiet as an ear does. Replaces `targetLufs` when set.
   */
  readonly targetMomentaryLufs?: number;
  readonly highpassHz?: number;
  readonly lowpassHz?: number;
  readonly playbackRate?: number;
  readonly lowShelfDb?: number;
  readonly highShelfDb?: number;
  readonly channels: 1 | 2;
  readonly sampleRate: number;
  readonly bitrateKbps: number;
  readonly maxBytes: number;
}

export interface ResolvedGameAudioManifest {
  readonly version: 1;
  readonly gameId: string;
  readonly styleGuide?: string;
  readonly clips: readonly ResolvedAudioManifestEntry[];
}

const VALID_KINDS: ReadonlySet<string> = new Set<AudioClipKind>([
  "sfx",
  "loop",
  "music",
  "ambience",
  "ir",
]);
const VALID_ENGINES: ReadonlySet<string> = new Set<AudioGeneratorEngine>(["tangoflux", "acestep"]);
const VALID_SOURCE_EXTENSIONS: ReadonlySet<string> = new Set([
  ".wav",
  ".flac",
  ".mp3",
  ".ogg",
  ".aiff",
]);
const VALID_SAMPLE_RATES: ReadonlySet<number> = new Set([22050, 24000, 32000, 44100, 48000]);

const CLIP_ID_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const WINDOWS_DRIVE_PREFIX = /^[a-zA-Z]:/;

const DEFAULT_MAX_BYTES_BY_KIND: Readonly<Record<AudioClipKind, number>> = {
  sfx: 98304,
  ir: 98304,
  loop: 262144,
  ambience: 262144,
  music: 655360,
};

const DEFAULT_TARGET_LUFS_BY_KIND: Readonly<Record<AudioClipKind, number | null>> = {
  sfx: -14,
  loop: -18,
  ambience: -18,
  music: -19,
  ir: null,
};

const DEFAULT_LOOP_CROSSFADE_MS_BY_KIND: Readonly<Record<AudioClipKind, number>> = {
  sfx: 0,
  ir: 0,
  loop: 250,
  ambience: 900,
  music: 900,
};

export function isContainedAudioRelativePath(source: string): boolean {
  if (
    source.includes("\0") ||
    path.isAbsolute(source) ||
    path.posix.isAbsolute(source) ||
    path.win32.isAbsolute(source) ||
    WINDOWS_DRIVE_PREFIX.test(source)
  ) {
    return false;
  }

  const segments = source.split(/[\\/]/);
  if (segments.some((segment) => segment === "..")) {
    return false;
  }

  const posixNormalized = path.posix.normalize(source.replace(/\\/g, "/"));
  if (
    posixNormalized === "" ||
    posixNormalized === "." ||
    posixNormalized === ".." ||
    posixNormalized.startsWith("../") ||
    path.posix.isAbsolute(posixNormalized)
  ) {
    return false;
  }

  const virtualRoot = path.resolve(path.sep, "assets-src-root");
  const resolved = path.resolve(virtualRoot, posixNormalized);
  const rel = path.relative(virtualRoot, resolved);
  return (
    rel.length > 0 &&
    rel !== "." &&
    rel !== ".." &&
    !rel.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(rel)
  );
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertPositiveNumber(value: unknown, fieldPath: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new Error(`${fieldPath} must be a positive finite number`);
  }
  return value;
}

function assertNonNegativeNumber(value: unknown, fieldPath: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`${fieldPath} must be a non-negative finite number`);
  }
  return value;
}

function assertPositiveInt(value: unknown, fieldPath: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new Error(`${fieldPath} must be a positive integer`);
  }
  return value;
}

function validateGeneratorSpec(raw: unknown, prefix: string): ResolvedAudioGeneratorSpec {
  if (!isPlainRecord(raw)) {
    throw new Error(`${prefix}.generator must be an object`);
  }
  const engine = raw["engine"];
  if (typeof engine !== "string" || !VALID_ENGINES.has(engine)) {
    throw new Error(`${prefix}.generator.engine must be one of: tangoflux, acestep`);
  }
  const prompt = raw["prompt"];
  if (typeof prompt !== "string" || prompt.trim().length === 0) {
    throw new Error(`${prefix}.generator.prompt must be a non-empty string`);
  }
  const durationSec = assertPositiveNumber(raw["durationSec"], `${prefix}.generator.durationSec`);
  if (durationSec > 300) {
    throw new Error(`${prefix}.generator.durationSec must be <= 300 seconds`);
  }

  let steps: number | undefined;
  if (raw["steps"] !== undefined) {
    steps = assertPositiveInt(raw["steps"], `${prefix}.generator.steps`);
  }

  let seed: number | undefined;
  if (raw["seed"] !== undefined) {
    if (typeof raw["seed"] !== "number" || !Number.isInteger(raw["seed"])) {
      throw new Error(`${prefix}.generator.seed must be an integer`);
    }
    seed = raw["seed"];
  }

  let guidanceScale: number | undefined;
  if (raw["guidanceScale"] !== undefined) {
    guidanceScale = assertPositiveNumber(raw["guidanceScale"], `${prefix}.generator.guidanceScale`);
  }

  let bpm: number | undefined;
  if (raw["bpm"] !== undefined) {
    bpm = assertPositiveInt(raw["bpm"], `${prefix}.generator.bpm`);
    if (bpm < 30 || bpm > 300) {
      throw new Error(`${prefix}.generator.bpm must be between 30 and 300`);
    }
  }

  let keyScale: string | undefined;
  if (raw["keyScale"] !== undefined) {
    if (typeof raw["keyScale"] !== "string" || raw["keyScale"].trim().length === 0) {
      throw new Error(`${prefix}.generator.keyScale must be a non-empty string`);
    }
    keyScale = raw["keyScale"];
  }

  let negativePrompt: string | undefined;
  if (raw["negativePrompt"] !== undefined) {
    if (typeof raw["negativePrompt"] !== "string") {
      throw new Error(`${prefix}.generator.negativePrompt must be a string`);
    }
    negativePrompt = raw["negativePrompt"];
  }

  return {
    engine: engine as AudioGeneratorEngine,
    prompt,
    durationSec,
    ...(steps !== undefined ? { steps } : {}),
    ...(seed !== undefined ? { seed } : {}),
    ...(guidanceScale !== undefined ? { guidanceScale } : {}),
    ...(bpm !== undefined ? { bpm } : {}),
    ...(keyScale !== undefined ? { keyScale } : {}),
    ...(negativePrompt !== undefined ? { negativePrompt } : {}),
  };
}

function validateClipEntry(raw: unknown, index: number): ResolvedAudioManifestEntry {
  const prefix = `clips[${String(index)}]`;
  if (!isPlainRecord(raw)) {
    throw new Error(`${prefix} must be an object`);
  }

  const id = raw["id"];
  if (typeof id !== "string" || !CLIP_ID_PATTERN.test(id)) {
    throw new Error(`${prefix}.id must be a kebab-case identifier (e.g. "shotgun-blast")`);
  }

  const kind = raw["kind"];
  if (typeof kind !== "string" || !VALID_KINDS.has(kind)) {
    throw new Error(`${prefix}.kind must be one of: sfx, loop, music, ambience, ir`);
  }
  const typedKind = kind as AudioClipKind;

  const source = raw["source"];
  if (typeof source !== "string" || source.trim().length === 0) {
    throw new Error(`${prefix}.source must be a non-empty relative path`);
  }
  if (!isContainedAudioRelativePath(source)) {
    throw new Error(`${prefix}.source ("${source}") must stay inside the game's assets-src folder`);
  }
  const sourceExt = path.extname(source).toLowerCase();
  if (!VALID_SOURCE_EXTENSIONS.has(sourceExt)) {
    throw new Error(
      `${prefix}.source ("${source}") must end with one of: .wav, .flac, .mp3, .ogg, .aiff`,
    );
  }

  let group: string | undefined;
  if (raw["group"] !== undefined) {
    if (typeof raw["group"] !== "string" || raw["group"].trim().length === 0) {
      throw new Error(`${prefix}.group must be a non-empty string`);
    }
    group = raw["group"];
  }

  const gain = raw["gain"] ?? 1.0;
  if (typeof gain !== "number" || !Number.isFinite(gain) || gain < 0.05 || gain > 3.0) {
    throw new Error(`${prefix}.gain must be a finite number between 0.05 and 3.0`);
  }

  const isLoopKind = typedKind === "loop" || typedKind === "music" || typedKind === "ambience";
  const loop = raw["loop"] ?? isLoopKind;
  if (typeof loop !== "boolean") {
    throw new Error(`${prefix}.loop must be a boolean`);
  }

  let generator: ResolvedAudioGeneratorSpec | undefined;
  if (raw["generator"] !== undefined) {
    generator = validateGeneratorSpec(raw["generator"], prefix);
  }

  const trimSilence = raw["trimSilence"] ?? typedKind === "sfx";
  if (typeof trimSilence !== "boolean") {
    throw new Error(`${prefix}.trimSilence must be a boolean`);
  }

  let trimStartSec: number | undefined;
  if (raw["trimStartSec"] !== undefined) {
    trimStartSec = assertNonNegativeNumber(raw["trimStartSec"], `${prefix}.trimStartSec`);
  }

  let maxDurationSec: number | undefined;
  if (raw["maxDurationSec"] !== undefined) {
    maxDurationSec = assertPositiveNumber(raw["maxDurationSec"], `${prefix}.maxDurationSec`);
  }

  const seamlessLoop = raw["seamlessLoop"] ?? isLoopKind;
  if (typeof seamlessLoop !== "boolean") {
    throw new Error(`${prefix}.seamlessLoop must be a boolean`);
  }

  const defaultFadeIn = typedKind === "sfx" ? 5 : 0;
  const defaultFadeOut = typedKind === "sfx" ? 25 : 0;
  const fadeInMs =
    raw["fadeInMs"] === undefined
      ? defaultFadeIn
      : assertNonNegativeNumber(raw["fadeInMs"], `${prefix}.fadeInMs`);
  const fadeOutMs =
    raw["fadeOutMs"] === undefined
      ? defaultFadeOut
      : assertNonNegativeNumber(raw["fadeOutMs"], `${prefix}.fadeOutMs`);

  const loopCrossfadeMs =
    raw["loopCrossfadeMs"] === undefined
      ? DEFAULT_LOOP_CROSSFADE_MS_BY_KIND[typedKind]
      : assertNonNegativeNumber(raw["loopCrossfadeMs"], `${prefix}.loopCrossfadeMs`);

  let targetLufs: number | null = DEFAULT_TARGET_LUFS_BY_KIND[typedKind];
  if (raw["targetLufs"] !== undefined) {
    if (raw["targetLufs"] === null) {
      targetLufs = null;
    } else if (
      typeof raw["targetLufs"] !== "number" ||
      !Number.isFinite(raw["targetLufs"]) ||
      raw["targetLufs"] < -40 ||
      raw["targetLufs"] > -1
    ) {
      throw new Error(`${prefix}.targetLufs must be null or a finite number between -40 and -1`);
    } else {
      targetLufs = raw["targetLufs"];
    }
  }

  let targetMomentaryLufs: number | undefined;
  if (raw["targetMomentaryLufs"] !== undefined) {
    const value = raw["targetMomentaryLufs"];
    if (typeof value !== "number" || !Number.isFinite(value) || value < -50 || value > -6) {
      throw new Error(`${prefix}.targetMomentaryLufs must be a finite number between -50 and -6`);
    }
    targetMomentaryLufs = value;
  }

  let highpassHz: number | undefined;
  if (raw["highpassHz"] !== undefined) {
    highpassHz = assertPositiveNumber(raw["highpassHz"], `${prefix}.highpassHz`);
  }

  let lowpassHz: number | undefined;
  if (raw["lowpassHz"] !== undefined) {
    lowpassHz = assertPositiveNumber(raw["lowpassHz"], `${prefix}.lowpassHz`);
  }

  if (highpassHz !== undefined && lowpassHz !== undefined && lowpassHz <= highpassHz) {
    throw new Error(`${prefix}.lowpassHz must be greater than highpassHz`);
  }

  let playbackRate: number | undefined;
  if (raw["playbackRate"] !== undefined) {
    if (
      typeof raw["playbackRate"] !== "number" ||
      !Number.isFinite(raw["playbackRate"]) ||
      raw["playbackRate"] < 0.25 ||
      raw["playbackRate"] > 4.0
    ) {
      throw new Error(`${prefix}.playbackRate must be a finite number between 0.25 and 4.0`);
    }
    playbackRate = raw["playbackRate"];
  }

  let lowShelfDb: number | undefined;
  if (raw["lowShelfDb"] !== undefined) {
    if (
      typeof raw["lowShelfDb"] !== "number" ||
      !Number.isFinite(raw["lowShelfDb"]) ||
      raw["lowShelfDb"] < -12 ||
      raw["lowShelfDb"] > 12
    ) {
      throw new Error(`${prefix}.lowShelfDb must be a finite number between -12 and 12`);
    }
    lowShelfDb = raw["lowShelfDb"];
  }

  let highShelfDb: number | undefined;
  if (raw["highShelfDb"] !== undefined) {
    if (
      typeof raw["highShelfDb"] !== "number" ||
      !Number.isFinite(raw["highShelfDb"]) ||
      raw["highShelfDb"] < -12 ||
      raw["highShelfDb"] > 12
    ) {
      throw new Error(`${prefix}.highShelfDb must be a finite number between -12 and 12`);
    }
    highShelfDb = raw["highShelfDb"];
  }

  const rawChannels = raw["channels"] ?? (typedKind === "sfx" ? 1 : 2);
  if (rawChannels !== 1 && rawChannels !== 2) {
    throw new Error(`${prefix}.channels must be 1 or 2`);
  }
  const channels: 1 | 2 = rawChannels;

  const sampleRate =
    raw["sampleRate"] === undefined
      ? 44100
      : assertPositiveInt(raw["sampleRate"], `${prefix}.sampleRate`);
  if (!VALID_SAMPLE_RATES.has(sampleRate)) {
    throw new Error(`${prefix}.sampleRate must be one of: 22050, 24000, 32000, 44100, 48000`);
  }

  const bitrateKbps =
    raw["bitrateKbps"] === undefined
      ? channels === 1
        ? 96
        : 128
      : assertPositiveInt(raw["bitrateKbps"], `${prefix}.bitrateKbps`);
  if (bitrateKbps < 32 || bitrateKbps > 320) {
    throw new Error(`${prefix}.bitrateKbps must be between 32 and 320`);
  }

  const maxBytes =
    raw["maxBytes"] === undefined
      ? DEFAULT_MAX_BYTES_BY_KIND[typedKind]
      : assertPositiveInt(raw["maxBytes"], `${prefix}.maxBytes`);

  return {
    id,
    kind: typedKind,
    source,
    ...(group !== undefined ? { group } : {}),
    gain,
    loop,
    ...(generator !== undefined ? { generator } : {}),
    trimSilence,
    ...(trimStartSec !== undefined ? { trimStartSec } : {}),
    ...(maxDurationSec !== undefined ? { maxDurationSec } : {}),
    fadeInMs,
    fadeOutMs,
    seamlessLoop,
    loopCrossfadeMs,
    targetLufs,
    ...(targetMomentaryLufs !== undefined ? { targetMomentaryLufs } : {}),
    ...(highpassHz !== undefined ? { highpassHz } : {}),
    ...(lowpassHz !== undefined ? { lowpassHz } : {}),
    ...(playbackRate !== undefined ? { playbackRate } : {}),
    ...(lowShelfDb !== undefined ? { lowShelfDb } : {}),
    ...(highShelfDb !== undefined ? { highShelfDb } : {}),
    channels,
    sampleRate,
    bitrateKbps,
    maxBytes,
  };
}

export function validateGameAudioManifest(
  raw: unknown,
  expectedGameId: string,
): ResolvedGameAudioManifest {
  if (!isPlainRecord(raw)) {
    throw new Error("Audio manifest root must be a JSON object");
  }
  if (raw["version"] !== 1) {
    throw new Error("Audio manifest version must be 1");
  }
  if (typeof raw["gameId"] !== "string" || raw["gameId"] !== expectedGameId) {
    throw new Error(
      `Audio manifest gameId ("${String(raw["gameId"])}") must match directory name "${expectedGameId}"`,
    );
  }

  let styleGuide: string | undefined;
  if (raw["styleGuide"] !== undefined) {
    if (typeof raw["styleGuide"] !== "string") {
      throw new Error("Audio manifest styleGuide must be a string");
    }
    styleGuide = raw["styleGuide"];
  }

  const rawClips = raw["clips"];
  if (!Array.isArray(rawClips)) {
    throw new Error("Audio manifest clips must be an array");
  }

  const clips: ResolvedAudioManifestEntry[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < rawClips.length; i += 1) {
    const entry = validateClipEntry(rawClips[i], i);
    if (seenIds.has(entry.id)) {
      throw new Error(`Duplicate audio clip id "${entry.id}" in manifest`);
    }
    seenIds.add(entry.id);
    clips.push(entry);
  }

  return {
    version: 1,
    gameId: expectedGameId,
    ...(styleGuide !== undefined ? { styleGuide } : {}),
    clips,
  };
}
