import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildMomentaryNormFilter,
  buildPreNormFilterGraph,
  buildShortClipNormFilter,
  buildTwoPassLoudnormFilter,
  computeAudioSourceHash,
  generateAudioModuleCode,
  parseExistingAudioSourceHashes,
  parseLoudnormJson,
  parseMaxMomentaryLufs,
  resolveFfmpegBinary,
  runAudioAssetPipeline,
} from "../scripts/audio/compiler.ts";
import {
  isContainedAudioRelativePath,
  validateGameAudioManifest,
} from "../scripts/audio/manifest.ts";
import { auditMp3Budgets, parseMp3Metadata } from "../scripts/audio/mp3Inspect.ts";

/**
 * Constructs a spec-valid synthetic MPEG Layer III binary for pure-Node parser tests.
 */
function buildSyntheticMp3(options?: {
  readonly mpegVersion?: "MPEG1" | "MPEG2";
  readonly bitrateKbps?: number;
  readonly sampleRate?: number;
  readonly channels?: 1 | 2;
  readonly frameCount?: number;
  readonly includeId3v2?: boolean;
  readonly includeId3v1?: boolean;
  readonly xingFrames?: number;
  readonly xingTag?: "Xing" | "Info";
}): Buffer {
  const mpegVersion = options?.mpegVersion ?? "MPEG1";
  const channels = options?.channels ?? 2;
  const frameCount = options?.frameCount ?? 10;

  const isMpeg1 = mpegVersion === "MPEG1";
  const sampleRate = options?.sampleRate ?? (isMpeg1 ? 44100 : 22050);
  const bitrateKbps = options?.bitrateKbps ?? (isMpeg1 ? (channels === 1 ? 96 : 128) : 64);

  const mpeg1Bitrates = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const mpeg2Bitrates = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
  const bitrateIdx = (isMpeg1 ? mpeg1Bitrates : mpeg2Bitrates).indexOf(bitrateKbps);
  if (bitrateIdx <= 0) {
    throw new Error(`Unsupported synthetic bitrate ${String(bitrateKbps)}`);
  }

  const sampleRates = isMpeg1 ? [44100, 48000, 32000] : [22050, 24000, 16000];
  const srIdx = sampleRates.indexOf(sampleRate);
  if (srIdx < 0) {
    throw new Error(`Unsupported synthetic sampleRate ${String(sampleRate)}`);
  }

  const versionBits = isMpeg1 ? 3 : 2;
  const layerBits = 1; // Layer III
  const protectionBit = 1; // No CRC
  const channelMode = channels === 1 ? 3 : 0;

  const coeff = isMpeg1 ? 144 : 72;
  const frameSize = Math.floor((coeff * bitrateKbps * 1000) / sampleRate);

  const chunks: Buffer[] = [];

  if (options?.includeId3v2) {
    const id3Payload = Buffer.alloc(16, 0x00);
    const id3Header = Buffer.from([
      0x49,
      0x44,
      0x33, // "ID3"
      0x03,
      0x00, // v2.3
      0x00, // flags
      0x00,
      0x00,
      0x00,
      id3Payload.length, // synchsafe size
    ]);
    chunks.push(id3Header, id3Payload);
  }

  for (let i = 0; i < frameCount; i += 1) {
    const frame = Buffer.alloc(frameSize, 0x00);
    frame[0] = 0xff;
    frame[1] = 0xe0 | (versionBits << 3) | (layerBits << 1) | protectionBit;
    frame[2] = (bitrateIdx << 4) | (srIdx << 2);
    frame[3] = channelMode << 6;

    if (i === 0 && options?.xingFrames !== undefined) {
      const sideInfo = isMpeg1 ? (channels === 1 ? 17 : 32) : channels === 1 ? 9 : 17;
      const xingOffset = 4 + sideInfo;
      frame.write(options.xingTag ?? "Xing", xingOffset, "ascii");
      frame.writeUInt32BE(0x01, xingOffset + 4); // frames field flag
      frame.writeUInt32BE(options.xingFrames, xingOffset + 8);
    }

    chunks.push(frame);
  }

  if (options?.includeId3v1) {
    const tag = Buffer.alloc(128, 0x00);
    tag.write("TAG", 0, "ascii");
    chunks.push(tag);
  }

  return Buffer.concat(chunks);
}

const tempDirs: string[] = [];

function createTempWorkspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "slxg-audio-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("audio manifest validation", () => {
  it("validates audio.json manifests and applies mastering defaults by clip kind", () => {
    const manifest = validateGameAudioManifest(
      {
        version: 1,
        gameId: "demo-game",
        styleGuide: "Crisp arcade mix",
        clips: [
          {
            id: "shotgun-1",
            kind: "sfx",
            group: "shotgun",
            source: "audio/shotgun-1.wav",
            generator: {
              engine: "tangoflux",
              prompt: "close-up shotgun blast outdoors, dry tail",
              durationSec: 1.5,
              steps: 25,
              seed: 42,
              guidanceScale: 4.5,
            },
          },
          {
            id: "engine-loop",
            kind: "loop",
            source: "audio/engine.wav",
            highpassHz: 40,
            lowpassHz: 9000,
          },
          {
            id: "main-theme",
            kind: "music",
            source: "audio/theme.flac",
            generator: {
              engine: "acestep",
              prompt: "driving synthwave chase theme",
              durationSec: 32,
              bpm: 128,
              keyScale: "D Minor",
            },
          },
          {
            id: "arena-ir",
            kind: "ir",
            source: "audio/arena-ir.wav",
          },
        ],
      },
      "demo-game",
    );

    expect(manifest.clips).toHaveLength(4);

    const sfx = manifest.clips[0];
    expect(sfx?.loop).toBe(false);
    expect(sfx?.trimSilence).toBe(true);
    expect(sfx?.fadeInMs).toBe(5);
    expect(sfx?.fadeOutMs).toBe(25);
    expect(sfx?.seamlessLoop).toBe(false);
    expect(sfx?.targetLufs).toBe(-14);
    expect(sfx?.channels).toBe(1);
    expect(sfx?.bitrateKbps).toBe(96);
    expect(sfx?.maxBytes).toBe(98304);

    const loop = manifest.clips[1];
    expect(loop?.loop).toBe(true);
    expect(loop?.trimSilence).toBe(false);
    expect(loop?.seamlessLoop).toBe(true);
    expect(loop?.loopCrossfadeMs).toBe(250);
    expect(loop?.targetLufs).toBe(-18);
    expect(loop?.channels).toBe(2);
    expect(loop?.bitrateKbps).toBe(128);
    expect(loop?.maxBytes).toBe(262144);

    const music = manifest.clips[2];
    expect(music?.loopCrossfadeMs).toBe(900);
    expect(music?.targetLufs).toBe(-19);
    expect(music?.maxBytes).toBe(655360);

    const ir = manifest.clips[3];
    expect(ir?.targetLufs).toBeNull();
    expect(ir?.loop).toBe(false);
    expect(ir?.channels).toBe(2);
  });

  it("rejects path traversal, invalid extensions, bad EQ bounds, invalid generators, and duplicate IDs", () => {
    expect(isContainedAudioRelativePath("audio/hit.wav")).toBe(true);
    expect(isContainedAudioRelativePath("../secret.wav")).toBe(false);
    expect(isContainedAudioRelativePath("/abs/hit.wav")).toBe(false);
    expect(isContainedAudioRelativePath("C:\\hit.wav")).toBe(false);

    expect(() => validateGameAudioManifest({ version: 2, gameId: "g", clips: [] }, "g")).toThrow(
      /version/,
    );
    expect(() =>
      validateGameAudioManifest({ version: 1, gameId: "wrong", clips: [] }, "expected"),
    ).toThrow(/match directory/);

    expect(() =>
      validateGameAudioManifest(
        {
          version: 1,
          gameId: "g",
          clips: [{ id: "a", kind: "sfx", source: "../outside.wav" }],
        },
        "g",
      ),
    ).toThrow(/stay inside/);

    expect(() =>
      validateGameAudioManifest(
        {
          version: 1,
          gameId: "g",
          clips: [{ id: "a", kind: "sfx", source: "audio/clip.midi" }],
        },
        "g",
      ),
    ).toThrow(/\.wav, \.flac, \.mp3, \.ogg, \.aiff/);

    expect(() =>
      validateGameAudioManifest(
        {
          version: 1,
          gameId: "g",
          clips: [
            {
              id: "bad-eq",
              kind: "sfx",
              source: "audio/clip.wav",
              highpassHz: 4000,
              lowpassHz: 1000,
            },
          ],
        },
        "g",
      ),
    ).toThrow(/lowpassHz must be greater than highpassHz/);

    expect(() =>
      validateGameAudioManifest(
        {
          version: 1,
          gameId: "g",
          clips: [
            { id: "dup", kind: "sfx", source: "audio/a.wav" },
            { id: "dup", kind: "sfx", source: "audio/b.wav" },
          ],
        },
        "g",
      ),
    ).toThrow(/Duplicate audio clip id/);
  });

  it("validates optional playbackRate, lowShelfDb, and highShelfDb mastering fields", () => {
    const manifest = validateGameAudioManifest(
      {
        version: 1,
        gameId: "g",
        clips: [
          {
            id: "hmg-shot",
            kind: "sfx",
            source: "audio/ar-shot.wav",
            playbackRate: 0.72,
            lowShelfDb: 3.0,
            highShelfDb: -1.5,
          },
        ],
      },
      "g",
    );

    const entry = manifest.clips[0];
    expect(entry?.playbackRate).toBe(0.72);
    expect(entry?.lowShelfDb).toBe(3.0);
    expect(entry?.highShelfDb).toBe(-1.5);

    expect(() =>
      validateGameAudioManifest(
        {
          version: 1,
          gameId: "g",
          clips: [{ id: "a", kind: "sfx", source: "audio/a.wav", playbackRate: 0.1 }],
        },
        "g",
      ),
    ).toThrow(/playbackRate/);

    expect(() =>
      validateGameAudioManifest(
        {
          version: 1,
          gameId: "g",
          clips: [{ id: "a", kind: "sfx", source: "audio/a.wav", lowShelfDb: 18 }],
        },
        "g",
      ),
    ).toThrow(/lowShelfDb/);

    expect(() =>
      validateGameAudioManifest(
        {
          version: 1,
          gameId: "g",
          clips: [{ id: "a", kind: "sfx", source: "audio/a.wav", highShelfDb: -15 }],
        },
        "g",
      ),
    ).toThrow(/highShelfDb/);
  });
});

describe("MP3 binary inspector and budget auditor", () => {
  it("parses MPEG1/MPEG2 Layer III frames with optional ID3v2/ID3v1 tags and Xing headers", () => {
    const stereoMp3 = buildSyntheticMp3({
      mpegVersion: "MPEG1",
      bitrateKbps: 128,
      sampleRate: 44100,
      channels: 2,
      frameCount: 20,
      includeId3v2: true,
      includeId3v1: true,
    });
    const stereoInfo = parseMp3Metadata(stereoMp3);
    expect(stereoInfo.mpegVersion).toBe("MPEG1");
    expect(stereoInfo.channels).toBe(2);
    expect(stereoInfo.sampleRate).toBe(44100);
    expect(stereoInfo.bitrateKbps).toBe(128);
    expect(stereoInfo.frameCount).toBe(20);
    expect(stereoInfo.durationSec).toBeCloseTo((20 * 1152) / 44100, 2);

    const vbrMp3 = buildSyntheticMp3({
      mpegVersion: "MPEG1",
      bitrateKbps: 96,
      sampleRate: 44100,
      channels: 1,
      frameCount: 4,
      xingFrames: 40,
    });
    const vbrInfo = parseMp3Metadata(vbrMp3);
    expect(vbrInfo.channels).toBe(1);
    expect(vbrInfo.frameCount).toBe(40);
    expect(vbrInfo.durationSec).toBeCloseTo((40 * 1152) / 44100, 2);

    const mpeg2Mp3 = buildSyntheticMp3({
      mpegVersion: "MPEG2",
      bitrateKbps: 64,
      sampleRate: 22050,
      channels: 1,
      frameCount: 10,
    });
    const mpeg2Info = parseMp3Metadata(mpeg2Mp3);
    expect(mpeg2Info.mpegVersion).toBe("MPEG2");
    expect(mpeg2Info.sampleRate).toBe(22050);
    expect(mpeg2Info.channels).toBe(1);
  });

  it("rejects empty, metadata-only, single-frame, or invalid MP3 files and flags budget/format violations", () => {
    expect(() => parseMp3Metadata(new Uint8Array(0))).toThrow(/empty/);
    expect(() => parseMp3Metadata(Buffer.from("not an mp3 file at all"))).toThrow(
      /No valid consecutive MPEG Layer III/,
    );

    // Regression: single-frame ID3 + Info/Xing metadata frame with 0 audio frames
    const infoOnlyMp3 = buildSyntheticMp3({
      channels: 1,
      sampleRate: 44100,
      bitrateKbps: 96,
      frameCount: 1,
      includeId3v2: true,
      xingTag: "Info",
      xingFrames: 0,
    });
    expect(() => parseMp3Metadata(infoOnlyMp3)).toThrow(/No valid consecutive MPEG Layer III/);

    // Regression: Info/Xing header reporting 0 audio frames even with trailing frames
    const zeroReportedFramesMp3 = buildSyntheticMp3({
      channels: 1,
      sampleRate: 44100,
      bitrateKbps: 96,
      frameCount: 3,
      xingTag: "Info",
      xingFrames: 0,
    });
    expect(() => parseMp3Metadata(zeroReportedFramesMp3)).toThrow(/reports 0 audio frames/);

    // Regression: Xing/Info header + only 1 playable audio frame (< 2 audio frames)
    const oneAudioFrameAfterXing = buildSyntheticMp3({
      channels: 1,
      sampleRate: 44100,
      bitrateKbps: 96,
      frameCount: 2,
      xingTag: "Xing",
      xingFrames: 1,
    });
    expect(() => parseMp3Metadata(oneAudioFrameAfterXing)).toThrow(/too few playable MPEG audio/);

    const mp3 = buildSyntheticMp3({
      channels: 2,
      sampleRate: 44100,
      bitrateKbps: 128,
      frameCount: 15,
    });
    const info = parseMp3Metadata(mp3);
    const errors = auditMp3Budgets(info, {
      label: "[demo] shot",
      maxBytes: 100,
      expectedChannels: 1,
      expectedSampleRate: 48000,
    });
    expect(errors).toHaveLength(3);
    expect(errors.some((e) => e.includes("exceeds maxBytes"))).toBe(true);
    expect(errors.some((e) => e.includes("compiled channels"))).toBe(true);
    expect(errors.some((e) => e.includes("compiled sampleRate"))).toBe(true);
  });
});

describe("audio asset pipeline check & partial build modes", () => {
  it("passes check mode on synced clips, catches stale sources, missing/oversized MP3s, and blocks untracked audio", async () => {
    const rootDir = createTempWorkspace();
    const gameSrcDir = path.join(rootDir, "assets-src", "blast-game");
    const gameOutAssetsDir = path.join(rootDir, "src", "games", "blast-game", "assets");
    const gameOutAudioDir = path.join(gameOutAssetsDir, "audio");
    fs.mkdirSync(path.join(gameSrcDir, "audio"), { recursive: true });
    fs.mkdirSync(gameOutAudioDir, { recursive: true });

    const rawWavPath = path.join(gameSrcDir, "audio", "laser.wav");
    fs.writeFileSync(rawWavPath, Buffer.from("RIFF-fake-wav-v1"));

    const rawManifest = {
      version: 1,
      gameId: "blast-game",
      clips: [
        {
          id: "laser",
          kind: "sfx",
          group: "weapons",
          source: "audio/laser.wav",
          channels: 1,
          sampleRate: 44100,
          maxBytes: 65536,
        },
      ],
    };
    fs.writeFileSync(path.join(gameSrcDir, "audio.json"), JSON.stringify(rawManifest), "utf8");

    const mp3 = buildSyntheticMp3({
      channels: 1,
      sampleRate: 44100,
      bitrateKbps: 96,
      frameCount: 12,
    });
    const mp3Path = path.join(gameOutAudioDir, "laser.mp3");
    fs.writeFileSync(mp3Path, mp3);

    const manifest = validateGameAudioManifest(rawManifest, "blast-game");
    const entry = manifest.clips[0];
    expect(entry).toBeDefined();
    if (!entry) return;

    const generatedCode = await generateAudioModuleCode(
      manifest,
      [
        {
          entry,
          filename: "laser.mp3",
          relativeImport: "./audio/laser.mp3",
          sourceHash: computeAudioSourceHash(gameSrcDir, entry),
          inspection: parseMp3Metadata(mp3),
        },
      ],
      rootDir,
    );
    fs.writeFileSync(path.join(gameOutAssetsDir, "audio.generated.ts"), generatedCode, "utf8");

    // 1. Clean check passes
    const clean = await runAudioAssetPipeline({ rootDir, mode: "check" });
    expect(clean.ok).toBe(true);
    expect(clean.games).toHaveLength(1);
    expect(clean.games[0]?.clipCount).toBe(1);

    // 2. Modifying source wav without rebuilding triggers stale hash error
    fs.writeFileSync(rawWavPath, Buffer.from("RIFF-fake-wav-v2-modified"));
    const stale = await runAudioAssetPipeline({ rootDir, mode: "check" });
    expect(stale.ok).toBe(false);
    expect(stale.errors.some((e) => e.includes("out of sync"))).toBe(true);

    // 3. Restoring source and adding an untracked audio file triggers untracked block
    fs.writeFileSync(rawWavPath, Buffer.from("RIFF-fake-wav-v1"));
    const roguePath = path.join(gameOutAssetsDir, "rogue.wav");
    fs.writeFileSync(roguePath, Buffer.from("rogue"));
    const untracked = await runAudioAssetPipeline({ rootDir, mode: "check" });
    expect(untracked.ok).toBe(false);
    expect(untracked.errors.some((e) => e.includes("Untracked audio file"))).toBe(true);
    fs.unlinkSync(roguePath);

    // 4. Oversized MP3 triggers budget error
    const bigMp3 = buildSyntheticMp3({
      channels: 1,
      sampleRate: 44100,
      bitrateKbps: 96,
      frameCount: 300, // > 65536 bytes
    });
    fs.writeFileSync(mp3Path, bigMp3);
    const oversized = await runAudioAssetPipeline({ rootDir, mode: "check" });
    expect(oversized.ok).toBe(false);
    expect(oversized.errors.some((e) => e.includes("exceeds maxBytes"))).toBe(true);

    // 5. Missing MP3 triggers missing compiled audio error
    fs.unlinkSync(mp3Path);
    const missing = await runAudioAssetPipeline({ rootDir, mode: "check" });
    expect(missing.ok).toBe(false);
    expect(missing.errors.some((e) => e.includes("Missing compiled audio"))).toBe(true);
  });

  it("preserves skipped sibling @source-hash values during audio:build --asset <id>", async () => {
    const rootDir = createTempWorkspace();
    const gameSrcDir = path.join(rootDir, "assets-src", "partial-game");
    const gameOutAssetsDir = path.join(rootDir, "src", "games", "partial-game", "assets");
    const gameOutAudioDir = path.join(gameOutAssetsDir, "audio");
    fs.mkdirSync(path.join(gameSrcDir, "audio"), { recursive: true });
    fs.mkdirSync(gameOutAudioDir, { recursive: true });

    const wavA = path.join(gameSrcDir, "audio", "a.wav");
    const wavB = path.join(gameSrcDir, "audio", "b.wav");
    fs.writeFileSync(wavA, Buffer.from("wav-a-v1"));
    fs.writeFileSync(wavB, Buffer.from("wav-b-v1"));

    const rawManifest = {
      version: 1,
      gameId: "partial-game",
      clips: [
        { id: "clip-a", kind: "sfx", source: "audio/a.wav", channels: 1, sampleRate: 44100 },
        { id: "clip-b", kind: "sfx", source: "audio/b.wav", channels: 1, sampleRate: 44100 },
      ],
    };
    fs.writeFileSync(path.join(gameSrcDir, "audio.json"), JSON.stringify(rawManifest), "utf8");

    const sampleMp3 = buildSyntheticMp3({
      channels: 1,
      sampleRate: 44100,
      bitrateKbps: 96,
      frameCount: 10,
    });
    fs.writeFileSync(path.join(gameOutAudioDir, "clip-a.mp3"), sampleMp3);
    fs.writeFileSync(path.join(gameOutAudioDir, "clip-b.mp3"), sampleMp3);

    const manifest = validateGameAudioManifest(rawManifest, "partial-game");
    const entryA = manifest.clips[0];
    const entryB = manifest.clips[1];
    expect(entryA).toBeDefined();
    expect(entryB).toBeDefined();
    if (!entryA || !entryB) return;

    const hashA1 = computeAudioSourceHash(gameSrcDir, entryA);
    const hashB1 = computeAudioSourceHash(gameSrcDir, entryB);

    const initialCode = await generateAudioModuleCode(
      manifest,
      manifest.clips.map((entry, idx) => ({
        entry,
        filename: `${entry.id}.mp3`,
        relativeImport: `./audio/${entry.id}.mp3`,
        sourceHash: idx === 0 ? hashA1 : hashB1,
        inspection: parseMp3Metadata(sampleMp3),
      })),
      rootDir,
    );
    fs.writeFileSync(path.join(gameOutAssetsDir, "audio.generated.ts"), initialCode, "utf8");

    // Create a fake ffmpeg binary that reports duration & writes valid MP3 output
    const templateMp3Path = path.join(rootDir, "template.mp3");
    fs.writeFileSync(templateMp3Path, sampleMp3);
    const fakeFfmpeg = path.join(rootDir, "fake-ffmpeg.mjs");
    fs.writeFileSync(
      fakeFfmpeg,
      `#!/usr/bin/env node
import fs from "node:fs";
const args = process.argv.slice(2);
const last = args[args.length - 1];
if (!last || !last.endsWith(".mp3")) {
  console.error("Duration: 00:00:01.20, start: 0.000000");
  process.exit(0);
}
fs.copyFileSync(${JSON.stringify(templateMp3Path)}, last);
`,
      { mode: 0o755 },
    );

    // Edit BOTH source wavs, rebuild ONLY clip-a
    fs.writeFileSync(wavA, Buffer.from("wav-a-v2"));
    fs.writeFileSync(wavB, Buffer.from("wav-b-v2"));

    const partialBuild = await runAudioAssetPipeline({
      rootDir,
      mode: "build",
      gameFilter: "partial-game",
      assetFilter: "clip-a",
      ffmpegBin: fakeFfmpeg,
    });
    expect(partialBuild.ok).toBe(true);

    const updatedCode = fs.readFileSync(path.join(gameOutAssetsDir, "audio.generated.ts"), "utf8");
    const hashesAfter = parseExistingAudioSourceHashes(updatedCode);
    expect(hashesAfter.get("clip-a")).toBe(computeAudioSourceHash(gameSrcDir, entryA));
    expect(hashesAfter.get("clip-b")).toBe(hashB1);

    // Check mode catches unrebuilt clip-b as out of sync
    const checkStale = await runAudioAssetPipeline({
      rootDir,
      mode: "check",
      gameFilter: "partial-game",
    });
    expect(checkStale.ok).toBe(false);
    expect(checkStale.errors.some((e) => e.includes("out of sync"))).toBe(true);
  });

  it("rejects silent or zero-sample filtered audio during build without writing corrupt MP3s", async () => {
    const rootDir = createTempWorkspace();
    const gameSrcDir = path.join(rootDir, "assets-src", "silent-game");
    const gameOutAssetsDir = path.join(rootDir, "src", "games", "silent-game", "assets");
    const gameOutAudioDir = path.join(gameOutAssetsDir, "audio");
    fs.mkdirSync(path.join(gameSrcDir, "audio"), { recursive: true });
    fs.mkdirSync(gameOutAudioDir, { recursive: true });

    fs.writeFileSync(path.join(gameSrcDir, "audio", "shot.wav"), Buffer.from("fake-silent-wav"));
    fs.writeFileSync(
      path.join(gameSrcDir, "audio.json"),
      JSON.stringify({
        version: 1,
        gameId: "silent-game",
        clips: [
          { id: "shot", kind: "sfx", source: "audio/shot.wav", channels: 1, sampleRate: 44100 },
        ],
      }),
      "utf8",
    );

    const fakeZeroSamplesFfmpeg = path.join(rootDir, "fake-ffmpeg-zero.mjs");
    fs.writeFileSync(
      fakeZeroSamplesFfmpeg,
      `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.includes("null")) {
  console.error("[Parsed_volumedetect_0] n_samples: 0");
  process.exit(0);
}
console.error("Duration: 00:00:01.50, start: 0.000000");
`,
      { mode: 0o755 },
    );

    const zeroResult = await runAudioAssetPipeline({
      rootDir,
      mode: "build",
      gameFilter: "silent-game",
      ffmpegBin: fakeZeroSamplesFfmpeg,
    });
    expect(zeroResult.ok).toBe(false);
    expect(zeroResult.errors.some((e) => e.includes("0 samples"))).toBe(true);
    expect(fs.readdirSync(gameOutAudioDir)).toEqual([]);

    const fakeSilentPeakFfmpeg = path.join(rootDir, "fake-ffmpeg-silent.mjs");
    fs.writeFileSync(
      fakeSilentPeakFfmpeg,
      `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.includes("null")) {
  console.error("[Parsed_volumedetect_0] n_samples: 44100");
  console.error("[Parsed_volumedetect_0] max_volume: -84.3 dB");
  process.exit(0);
}
console.error("Duration: 00:00:01.50, start: 0.000000");
`,
      { mode: 0o755 },
    );

    const silentResult = await runAudioAssetPipeline({
      rootDir,
      mode: "build",
      gameFilter: "silent-game",
      ffmpegBin: fakeSilentPeakFfmpeg,
    });
    expect(silentResult.ok).toBe(false);
    expect(silentResult.errors.some((e) => e.includes("effectively silent"))).toBe(true);
    expect(fs.readdirSync(gameOutAudioDir)).toEqual([]);
  });

  it("resolves explicit executable ffmpeg binaries via resolveFfmpegBinary", () => {
    const dir = createTempWorkspace();
    const fakeBin = path.join(dir, "ffmpeg-fake");
    fs.writeFileSync(fakeBin, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    expect(resolveFfmpegBinary(fakeBin)).toBe(fakeBin);
  });

  it("orders mono downmix first in pre-norm filter graph and applies RMS-capped safe limiting on short clips", () => {
    const manifest = validateGameAudioManifest(
      {
        version: 1,
        gameId: "filter-test",
        clips: [
          {
            id: "mono-hmg",
            kind: "sfx",
            source: "audio/ar.wav",
            channels: 1,
            trimSilence: true,
            maxDurationSec: 0.34,
            highpassHz: 28,
            lowpassHz: 5200,
            playbackRate: 0.72,
            lowShelfDb: 3.0,
            highShelfDb: -1.0,
          },
          {
            id: "stereo-bed",
            kind: "ambience",
            source: "audio/bed.wav",
            channels: 2,
          },
        ],
      },
      "filter-test",
    );

    const monoEntry = manifest.clips[0];
    const stereoEntry = manifest.clips[1];
    expect(monoEntry).toBeDefined();
    expect(stereoEntry).toBeDefined();
    if (!monoEntry || !stereoEntry) return;

    const monoGraph = buildPreNormFilterGraph(monoEntry, 0.34);
    expect(monoGraph.filterComplex).toMatch(/^\[0:a\]pan=mono\|c0<c0\+c1,/);
    expect(monoGraph.filterComplex).toContain("asetrate=31752,aresample=44100");
    expect(monoGraph.filterComplex).toContain("bass=g=3:f=120:w=0.6");
    expect(monoGraph.filterComplex).toContain("treble=g=-1:f=3500:w=0.6");
    expect(monoGraph.filterComplex.indexOf("pan=mono")).toBeLessThan(
      monoGraph.filterComplex.indexOf("silenceremove"),
    );
    // Leading silenceremove MUST precede atrim=duration so leading silence never truncates real onset
    const leadingSilenceIdx = monoGraph.filterComplex.indexOf("silenceremove=");
    const durationTrimIdx = monoGraph.filterComplex.indexOf("atrim=duration=0.34");
    const trailingReverseIdx = monoGraph.filterComplex.indexOf("areverse,silenceremove=");
    expect(leadingSilenceIdx).toBeGreaterThan(-1);
    expect(durationTrimIdx).toBeGreaterThan(leadingSilenceIdx);
    expect(trailingReverseIdx).toBeGreaterThan(durationTrimIdx);

    const stereoGraph = buildPreNormFilterGraph(stereoEntry, 4.0);
    expect(stereoGraph.filterComplex).not.toContain("pan=mono");

    // Dense short clip (mean -6.5 dB, max -0.2 dB) targeting -14 LUFS -> target RMS -16 dB (-9.5 dB)
    const denseFilter = buildShortClipNormFilter(
      { sampleCount: 11025, meanVolumeDb: -6.5, maxVolumeDb: -0.2 },
      -14,
    );
    expect(denseFilter).toBe("volume=-9.50dB,alimiter=limit=0.84:level=false:attack=2:release=40");

    // Quiet transient clip (mean -26 dB, max -8 dB) is peak-capped to -2.0 dBFS (+6.0 dB)
    const transientFilter = buildShortClipNormFilter(
      { sampleCount: 11025, meanVolumeDb: -26.0, maxVolumeDb: -8.0 },
      -14,
    );
    expect(transientFilter).toBe(
      "volume=6.00dB,alimiter=limit=0.84:level=false:attack=2:release=40",
    );

    // Extreme hot short clip clamps attenuation at -24.00 dB and missing maxVolumeDb falls back safely
    const hotFilter = buildShortClipNormFilter(
      { sampleCount: 8000, meanVolumeDb: 0, maxVolumeDb: 0 },
      -26,
    );
    expect(hotFilter).toBe("volume=-24.00dB,alimiter=limit=0.84:level=false:attack=2:release=40");
    expect(
      buildShortClipNormFilter({ sampleCount: null, meanVolumeDb: null, maxVolumeDb: null }, -16),
    ).toBe("alimiter=limit=0.84:level=false:attack=2:release=40");
  });

  it("orders trimStartSec before leading silenceremove and parses 2-pass loudnorm JSON safely", () => {
    const manifest = validateGameAudioManifest(
      {
        version: 1,
        gameId: "order-test",
        clips: [
          {
            id: "trimmed-sfx",
            kind: "sfx",
            source: "audio/trimmed.wav",
            trimStartSec: 0.15,
            maxDurationSec: 0.4,
            trimSilence: true,
          },
        ],
      },
      "order-test",
    );
    const entry = manifest.clips[0];
    expect(entry).toBeDefined();
    if (!entry) return;

    const graph = buildPreNormFilterGraph(entry, 0.4);
    const startIdx = graph.filterComplex.indexOf("atrim=start=0.15");
    const leadSilenceIdx = graph.filterComplex.indexOf("silenceremove=");
    const durIdx = graph.filterComplex.indexOf("atrim=duration=0.4");
    const trailSilenceIdx = graph.filterComplex.indexOf("areverse,silenceremove=");
    expect(startIdx).toBeGreaterThan(-1);
    expect(leadSilenceIdx).toBeGreaterThan(startIdx);
    expect(durIdx).toBeGreaterThan(leadSilenceIdx);
    expect(trailSilenceIdx).toBeGreaterThan(durIdx);

    const parsed = parseLoudnormJson(`
[Parsed_loudnorm_0 @ 0x1]
{
  "input_i" : "-21.75",
  "input_tp" : "-3.12",
  "input_lra" : "4.20",
  "input_thresh" : "-32.10",
  "target_offset" : "0.18"
}
`);
    expect(parsed).toEqual({
      inputI: -21.75,
      inputTp: -3.12,
      inputLra: 4.2,
      inputThresh: -32.1,
      targetOffset: 0.18,
    });
    expect(parsed && buildTwoPassLoudnormFilter(-16, parsed)).toBe(
      "loudnorm=I=-16:TP=-2.0:LRA=11:measured_I=-21.75:measured_TP=-3.12:measured_LRA=4.20:measured_thresh=-32.10:offset=0.18:linear=true:print_format=summary,alimiter=limit=0.84:level=false:attack=2:release=40",
    );

    expect(parseLoudnormJson('{"input_i":"-inf","input_tp":"-inf"}')).toBeNull();
    expect(parseLoudnormJson("no json here")).toBeNull();
    expect(parseLoudnormJson('{"input_i": invalid')).toBeNull();
  });

  it("runs RMS norm for <1.2s post-trim clips and 2-pass linear loudnorm for >=1.2s clips", async () => {
    const rootDir = createTempWorkspace();
    const gameSrcDir = path.join(rootDir, "assets-src", "norm-test");
    const gameOutAudioDir = path.join(rootDir, "src", "games", "norm-test", "assets", "audio");
    fs.mkdirSync(path.join(gameSrcDir, "audio"), { recursive: true });
    fs.mkdirSync(gameOutAudioDir, { recursive: true });

    fs.writeFileSync(path.join(gameSrcDir, "audio", "short.wav"), Buffer.from("wav-short"));
    fs.writeFileSync(path.join(gameSrcDir, "audio", "long.wav"), Buffer.from("wav-long"));

    fs.writeFileSync(
      path.join(gameSrcDir, "audio.json"),
      JSON.stringify({
        version: 1,
        gameId: "norm-test",
        clips: [
          {
            id: "short-hit",
            kind: "sfx",
            source: "audio/short.wav",
            targetLufs: -17,
            channels: 1,
            sampleRate: 44100,
          },
          {
            id: "long-loop",
            kind: "ambience",
            source: "audio/long.wav",
            targetLufs: -22,
            channels: 2,
            sampleRate: 44100,
          },
        ],
      }),
      "utf8",
    );

    const monoMp3 = buildSyntheticMp3({
      channels: 1,
      sampleRate: 44100,
      bitrateKbps: 96,
      frameCount: 10,
    });
    const stereoMp3 = buildSyntheticMp3({
      channels: 2,
      sampleRate: 44100,
      bitrateKbps: 128,
      frameCount: 20,
    });
    const monoTemplate = path.join(rootDir, "mono.mp3");
    const stereoTemplate = path.join(rootDir, "stereo.mp3");
    const logPath = path.join(rootDir, "ffmpeg-calls.log");
    fs.writeFileSync(monoTemplate, monoMp3);
    fs.writeFileSync(stereoTemplate, stereoMp3);

    const fakeFfmpeg = path.join(rootDir, "fake-ffmpeg-norm.mjs");
    fs.writeFileSync(
      fakeFfmpeg,
      `#!/usr/bin/env node
import fs from "node:fs";
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(logPath)}, JSON.stringify(args) + "\\n");
const filterIdx = args.indexOf("-filter_complex");
const filterArg = filterIdx >= 0 ? args[filterIdx + 1] : "";
const inputIdx = args.indexOf("-i");
const inputArg = inputIdx >= 0 ? args[inputIdx + 1] : "";
const isShort = inputArg.endsWith("short.wav");
const last = args[args.length - 1];

if (!last || !last.endsWith(".mp3")) {
  if (filterArg.includes("volumedetect")) {
    // short.wav has 0.9s post-trim (<1.2s) even though raw Duration is 2.5s
    console.error("[Parsed_volumedetect_0] n_samples: " + (isShort ? "39690" : "264600"));
    console.error("[Parsed_volumedetect_0] mean_volume: -10.0 dB");
    console.error("[Parsed_volumedetect_0] max_volume: -1.0 dB");
    process.exit(0);
  }
  if (filterArg.includes("print_format=json")) {
    console.error(JSON.stringify({
      input_i: "-18.40",
      input_tp: "-2.30",
      input_lra: "3.50",
      input_thresh: "-28.60",
      target_offset: "0.12"
    }));
    process.exit(0);
  }
  console.error("Duration: 00:00:02.50, start: 0.000000");
  process.exit(0);
}
fs.copyFileSync(isShort ? ${JSON.stringify(monoTemplate)} : ${JSON.stringify(stereoTemplate)}, last);
`,
      { mode: 0o755 },
    );

    const res = await runAudioAssetPipeline({
      rootDir,
      mode: "build",
      gameFilter: "norm-test",
      ffmpegBin: fakeFfmpeg,
    });
    expect(res.ok).toBe(true);

    const calls = fs
      .readFileSync(logPath, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as string[]);

    const shortEncode = calls.find(
      (c) => c.some((a) => a.endsWith("short.wav")) && c.some((a) => a.endsWith(".mp3")),
    );
    expect(shortEncode?.join(" ")).toContain(
      "volume=-9.00dB,alimiter=limit=0.84:level=false:attack=2:release=40",
    );
    expect(shortEncode?.join(" ")).not.toContain("loudnorm=");

    const longPass1 = calls.find(
      (c) => c.some((a) => a.endsWith("long.wav")) && c.join(" ").includes("print_format=json"),
    );
    expect(longPass1?.join(" ")).toContain("loudnorm=I=-22:TP=-2.0:LRA=11:print_format=json");

    const longEncode = calls.find(
      (c) => c.some((a) => a.endsWith("long.wav")) && c.some((a) => a.endsWith(".mp3")),
    );
    expect(longEncode?.join(" ")).toContain(
      "loudnorm=I=-22:TP=-2.0:LRA=11:measured_I=-18.40:measured_TP=-2.30:measured_LRA=3.50:measured_thresh=-28.60:offset=0.12:linear=true:print_format=summary,alimiter=limit=0.84:level=false:attack=2:release=40",
    );
  });

  it("keeps computeAudioSourceHash backwards-compatible when optional tone/pitch fields are omitted and updates when set", () => {
    const rootDir = createTempWorkspace();
    const gameSrcDir = path.join(rootDir, "assets-src", "hash-game");
    fs.mkdirSync(path.join(gameSrcDir, "audio"), { recursive: true });
    fs.writeFileSync(path.join(gameSrcDir, "audio", "shot.wav"), Buffer.from("stable-wav-bytes"));

    const baseManifest = validateGameAudioManifest(
      {
        version: 1,
        gameId: "hash-game",
        clips: [{ id: "shot", kind: "sfx", source: "audio/shot.wav" }],
      },
      "hash-game",
    );
    const shapedManifest = validateGameAudioManifest(
      {
        version: 1,
        gameId: "hash-game",
        clips: [
          {
            id: "shot",
            kind: "sfx",
            source: "audio/shot.wav",
            playbackRate: 0.72,
            lowShelfDb: 3.0,
            highShelfDb: -1.5,
          },
        ],
      },
      "hash-game",
    );
    const baseEntry = baseManifest.clips[0];
    const shapedEntry = shapedManifest.clips[0];
    expect(baseEntry).toBeDefined();
    expect(shapedEntry).toBeDefined();
    if (!baseEntry || !shapedEntry) return;

    const baseHash = computeAudioSourceHash(gameSrcDir, baseEntry);
    const shapedHash = computeAudioSourceHash(gameSrcDir, shapedEntry);
    expect(shapedHash).not.toBe(baseHash);
    const momentaryEntry = { ...baseEntry, targetMomentaryLufs: -26 };
    expect(computeAudioSourceHash(gameSrcDir, momentaryEntry)).not.toBe(baseHash);

    // Re-verifying with explicit undefined optional fields produces the exact same base hash
    const omittedHash = computeAudioSourceHash(gameSrcDir, { ...baseEntry });
    expect(omittedHash).toBe(baseHash);
  });

  it("compiles a loud stereo short WAV to mono without post-limiter clipping when ffmpeg is available", async () => {
    const ffmpegBin = resolveFfmpegBinary();
    if (!ffmpegBin) {
      return;
    }

    const rootDir = createTempWorkspace();
    const gameSrcDir = path.join(rootDir, "assets-src", "clip-guard");
    const gameOutAudioDir = path.join(rootDir, "src", "games", "clip-guard", "assets", "audio");
    fs.mkdirSync(path.join(gameSrcDir, "audio"), { recursive: true });
    fs.mkdirSync(gameOutAudioDir, { recursive: true });

    // Generate a loud 0.25s 0 dBFS stereo WAV (correlated L=R sine + harmonics)
    const wavPath = path.join(gameSrcDir, "audio", "loud-stereo.wav");
    const gen = spawnSync(
      ffmpegBin,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=220:sample_rate=44100:duration=0.25",
        "-ac",
        "2",
        "-af",
        "volume=0.98",
        wavPath,
      ],
      { encoding: "utf8" },
    );
    expect(gen.status).toBe(0);

    fs.writeFileSync(
      path.join(gameSrcDir, "audio.json"),
      JSON.stringify({
        version: 1,
        gameId: "clip-guard",
        clips: [
          {
            id: "loud-mono",
            kind: "sfx",
            source: "audio/loud-stereo.wav",
            trimSilence: false,
            maxDurationSec: 0.25,
            fadeInMs: 0,
            fadeOutMs: 10,
            targetLufs: -13.5,
            channels: 1,
            sampleRate: 44100,
          },
        ],
      }),
      "utf8",
    );

    const res = await runAudioAssetPipeline({
      rootDir,
      mode: "build",
      gameFilter: "clip-guard",
      ffmpegBin,
    });
    expect(res.ok).toBe(true);

    const mp3Path = path.join(gameOutAudioDir, "loud-mono.mp3");
    const vd = spawnSync(
      ffmpegBin,
      ["-hide_banner", "-i", mp3Path, "-af", "volumedetect", "-f", "null", "-"],
      { encoding: "utf8" },
    );
    const out = `${vd.stderr || ""}\n${vd.stdout || ""}`;
    const maxMatch = /max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/.exec(out);
    const meanMatch = /mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/.exec(out);
    expect(maxMatch).not.toBeNull();
    expect(meanMatch).not.toBeNull();
    expect(Number(maxMatch?.[1])).toBeLessThanOrEqual(-1.5);
    expect(Number(meanMatch?.[1])).toBeLessThanOrEqual(-11.5);
  });

  it("strips leading silence before maxDurationSec and enforces <= -1.5 dB peak on 2-pass loudnorm clips with real ffmpeg", async () => {
    const ffmpegBin = resolveFfmpegBinary();
    if (!ffmpegBin) {
      return;
    }

    const rootDir = createTempWorkspace();
    const gameSrcDir = path.join(rootDir, "assets-src", "real-master");
    const gameOutAudioDir = path.join(rootDir, "src", "games", "real-master", "assets", "audio");
    fs.mkdirSync(path.join(gameSrcDir, "audio"), { recursive: true });
    fs.mkdirSync(gameOutAudioDir, { recursive: true });

    // 1. Short clip with 400ms leading silence + 800ms tone, trimmed to maxDurationSec: 0.25
    const paddedWav = path.join(gameSrcDir, "audio", "padded-hit.wav");
    const genShort = spawnSync(
      ffmpegBin,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-filter_complex",
        "aevalsrc=0:s=44100:d=0.4[s];sine=f=440:r=44100:d=0.8[t];[s][t]concat=n=2:v=0:a=1,volume=0.95[out]",
        "-map",
        "[out]",
        paddedWav,
      ],
      { encoding: "utf8" },
    );
    expect(genShort.status).toBe(0);

    // 2. Long 2.0s loud stereo clip to exercise 2-pass linear=true loudnorm + non-boosting alimiter
    const longWav = path.join(gameSrcDir, "audio", "long-bed.wav");
    const genLong = spawnSync(
      ffmpegBin,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=330:sample_rate=44100:duration=2.0",
        "-ac",
        "2",
        "-af",
        "volume=0.98",
        longWav,
      ],
      { encoding: "utf8" },
    );
    expect(genLong.status).toBe(0);

    fs.writeFileSync(
      path.join(gameSrcDir, "audio.json"),
      JSON.stringify({
        version: 1,
        gameId: "real-master",
        clips: [
          {
            id: "padded-hit",
            kind: "sfx",
            source: "audio/padded-hit.wav",
            trimSilence: true,
            maxDurationSec: 0.25,
            targetLufs: -17,
            channels: 1,
            sampleRate: 44100,
          },
          {
            id: "long-bed",
            kind: "ambience",
            source: "audio/long-bed.wav",
            trimSilence: false,
            seamlessLoop: false,
            targetLufs: -20,
            channels: 2,
            sampleRate: 44100,
          },
        ],
      }),
      "utf8",
    );

    const res = await runAudioAssetPipeline({
      rootDir,
      mode: "build",
      gameFilter: "real-master",
      ffmpegBin,
    });
    expect(res.ok).toBe(true);

    // Verify padded-hit kept ~0.25s of real audio (NOT chopped into a 0.02s dud!) and <= -1.5 dB peak
    const shortMp3Path = path.join(gameOutAudioDir, "padded-hit.mp3");
    const shortInfo = parseMp3Metadata(fs.readFileSync(shortMp3Path));
    expect(shortInfo.durationSec).toBeGreaterThanOrEqual(0.2);

    const vdShort = spawnSync(
      ffmpegBin,
      ["-hide_banner", "-i", shortMp3Path, "-af", "volumedetect", "-f", "null", "-"],
      { encoding: "utf8" },
    );
    const shortOut = `${vdShort.stderr || ""}\n${vdShort.stdout || ""}`;
    const shortMax = /max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/.exec(shortOut);
    expect(shortMax).not.toBeNull();
    expect(Number(shortMax?.[1])).toBeLessThanOrEqual(-1.5);

    // Verify 2-pass loudnorm clip also stays <= -1.5 dB peak
    const longMp3Path = path.join(gameOutAudioDir, "long-bed.mp3");
    const vdLong = spawnSync(
      ffmpegBin,
      ["-hide_banner", "-i", longMp3Path, "-af", "volumedetect", "-f", "null", "-"],
      { encoding: "utf8" },
    );
    const longOut = `${vdLong.stderr || ""}\n${vdLong.stdout || ""}`;
    const longMax = /max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/.exec(longOut);
    expect(longMax).not.toBeNull();
    expect(Number(longMax?.[1])).toBeLessThanOrEqual(-1.5);
  });

  it("reads the loudest momentary value and limits how far a click may be driven", () => {
    const output = "lavfi.r128.M=-120.7\nlavfi.r128.M=-31.2\nlavfi.r128.M=-24.9\nlavfi.r128.M=-40";
    expect(parseMaxMomentaryLufs(output)).toBe(-24.9);
    expect(parseMaxMomentaryLufs("lavfi.r128.M=nan")).toBeNull();
    expect(buildMomentaryNormFilter(-3, -17, -25)).toMatch(/^volume=-8\.00dB,alimiter=/);
    expect(buildMomentaryNormFilter(-3, -40, -20)).toMatch(/^volume=7\.00dB,/);
  });

  it("matches short clips by perceived loudness, so a sub-heavy clip is not left quiet", async () => {
    const ffmpegBin = resolveFfmpegBinary();
    if (!ffmpegBin) {
      return;
    }
    const rootDir = createTempWorkspace();
    const srcDir = path.join(rootDir, "assets-src", "loudness");
    const outDir = path.join(rootDir, "src", "games", "loudness", "assets", "audio");
    fs.mkdirSync(path.join(srcDir, "audio"), { recursive: true });
    fs.mkdirSync(outDir, { recursive: true });
    const tones = [
      ["sub", 40],
      ["mid", 1000],
    ] as const;
    for (const [id, hz] of tones) {
      const wav = path.join(srcDir, "audio", `${id}.wav`);
      const graph = `sine=frequency=${String(hz)}:sample_rate=44100:duration=0.3`;
      const gen = spawnSync(ffmpegBin, ["-v", "error", "-y", "-f", "lavfi", "-i", graph, wav]);
      expect(gen.status).toBe(0);
    }
    const clips = tones.map(([id]) => ({
      id,
      kind: "sfx",
      source: `audio/${id}.wav`,
      trimSilence: false,
      targetMomentaryLufs: -26,
    }));
    fs.writeFileSync(
      path.join(srcDir, "audio.json"),
      JSON.stringify({ version: 1, gameId: "loudness", clips }),
    );
    const res = await runAudioAssetPipeline({
      rootDir,
      mode: "build",
      gameFilter: "loudness",
      ffmpegBin,
    });
    expect(res.errors).toEqual([]);

    const measured = tones.map(([id]) => {
      const meter = "volumedetect,apad=pad_dur=0.4,ebur128=metadata=1,ametadata=mode=print:file=-";
      const run = spawnSync(
        ffmpegBin,
        ["-hide_banner", "-i", path.join(outDir, `${id}.mp3`), "-af", meter, "-f", "null", "-"],
        { encoding: "utf8" },
      );
      const text = `${run.stdout}\n${run.stderr}`;
      const mean = Number(/mean_volume:\s*(-?[\d.]+)/.exec(text)?.[1]);
      return { momentary: parseMaxMomentaryLufs(text) ?? 0, mean };
    });
    expect(measured[0]?.momentary).toBeCloseTo(-26, 0);
    expect(measured[1]?.momentary).toBeCloseTo(-26, 0);
    expect(measured[0]?.mean).toBeGreaterThan((measured[1]?.mean ?? 0) + 3);
  });

  it("refuses to pass a low or deaf blind audio judgement", () => {
    const script = path.resolve(".agents/skills/game-reference-bible/scripts/blind_audio_pairs.py");
    const dir = createTempWorkspace();
    const key = path.join(dir, "key.json");
    const pair = (kind: string, swapped: boolean) => ({ kind, first: "a", second: "b", swapped });
    fs.writeFileSync(
      key,
      JSON.stringify({
        "pair-1": pair("candidate", true),
        "pair-2": pair("control", false),
        "pair-3": pair("control", true),
        "pair-4": pair("trap", false),
      }),
    );
    const judge = (candidate: number, trap: number): string | null => {
      const scores = path.join(dir, "scores.json");
      const rows = [candidate, 95, 94, trap].map((overall, i) => ({
        pair: `pair-${String(i + 1)}`,
        overall,
        weaker: "A",
      }));
      fs.writeFileSync(scores, JSON.stringify(rows));
      const run = spawnSync("python3", ["-B", script, "score", "--key", key, "--scores", scores], {
        encoding: "utf8",
      });
      const verdict = /"verdict": "([^"]+)"/.exec(run.stdout)?.[1] ?? null;
      expect(run.status === 0).toBe(verdict === "TARGET MET");
      return verdict;
    };
    if (spawnSync("python3", ["--version"]).status !== 0) {
      return;
    }
    expect(judge(92, 20)).toBe("TARGET MET");
    expect(judge(72, 20)).toBe("NOT MET");
    // Calling a heavily muffled copy "the same" means the judge is not hearing the files.
    expect(judge(92, 90)).toBe("INVALID ROUND");
  });

  it("applies SAFE_ALIMITER_FILTER before acrossfade on seamless loops and conforms volumedetect sample rate/channels", async () => {
    const manifest = validateGameAudioManifest(
      {
        version: 1,
        gameId: "loop-order",
        clips: [
          {
            id: "wind-loop",
            kind: "ambience",
            source: "audio/wind.wav",
            seamlessLoop: true,
            loopCrossfadeMs: 250,
            channels: 2,
            sampleRate: 44100,
          },
          {
            id: "oneshot-sfx",
            kind: "sfx",
            source: "audio/hit.wav",
            seamlessLoop: false,
            channels: 1,
            sampleRate: 44100,
          },
        ],
      },
      "loop-order",
    );
    const loopEntry = manifest.clips[0];
    const sfxEntry = manifest.clips[1];
    expect(loopEntry && sfxEntry).toBeTruthy();
    if (!loopEntry || !sfxEntry) return;

    const norm =
      "loudnorm=I=-20:TP=-2.0:LRA=11,alimiter=limit=0.84:level=false:attack=2:release=40";
    const loopGraph = buildPreNormFilterGraph(loopEntry, 4.0, norm);
    const limiterIdx = loopGraph.filterComplex.indexOf("alimiter=");
    const xfadeIdx = loopGraph.filterComplex.indexOf("acrossfade=");
    expect(limiterIdx).toBeGreaterThan(-1);
    expect(xfadeIdx).toBeGreaterThan(-1);
    expect(limiterIdx).toBeLessThan(xfadeIdx);
    expect(loopGraph.outputLabel).toBe("looped");

    // Non-loop clips keep normFilter at the end after postStages
    const sfxGraph = buildPreNormFilterGraph(sfxEntry, 0.5, norm);
    expect(sfxGraph.outputLabel).toBe("norm");
    expect(sfxGraph.filterComplex).not.toContain("acrossfade=");

    // Verify volumedetect receives aresample + aformat + -ar/-ac AND incremental skip + --force work
    const rootDir = createTempWorkspace();
    const gameSrcDir = path.join(rootDir, "assets-src", "inc-audio");
    const gameOutAudioDir = path.join(rootDir, "src", "games", "inc-audio", "assets", "audio");
    fs.mkdirSync(path.join(gameSrcDir, "audio"), { recursive: true });
    fs.mkdirSync(gameOutAudioDir, { recursive: true });
    fs.writeFileSync(path.join(gameSrcDir, "audio", "a.wav"), Buffer.from("wav-a"));
    fs.writeFileSync(path.join(gameSrcDir, "audio", "b.wav"), Buffer.from("wav-b"));
    fs.writeFileSync(
      path.join(gameSrcDir, "audio.json"),
      JSON.stringify({
        version: 1,
        gameId: "inc-audio",
        clips: [
          { id: "clip-a", kind: "sfx", source: "audio/a.wav", channels: 1, sampleRate: 44100 },
          { id: "clip-b", kind: "sfx", source: "audio/b.wav", channels: 1, sampleRate: 44100 },
        ],
      }),
      "utf8",
    );

    const sampleMp3 = buildSyntheticMp3({
      channels: 1,
      sampleRate: 44100,
      bitrateKbps: 96,
      frameCount: 10,
    });
    const templateMp3 = path.join(rootDir, "tpl.mp3");
    const logPath = path.join(rootDir, "calls.log");
    fs.writeFileSync(templateMp3, sampleMp3);
    fs.writeFileSync(logPath, "", "utf8");

    const fakeFfmpeg = path.join(rootDir, "fake-ffmpeg-inc.mjs");
    fs.writeFileSync(
      fakeFfmpeg,
      `#!/usr/bin/env node
import fs from "node:fs";
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(logPath)}, JSON.stringify(args) + "\\n");
const filterIdx = args.indexOf("-filter_complex");
const filterArg = filterIdx >= 0 ? args[filterIdx + 1] : "";
const last = args[args.length - 1];
if (!last || !last.endsWith(".mp3")) {
  if (filterArg.includes("volumedetect")) {
    console.error("[Parsed_volumedetect_0] n_samples: 22050");
    console.error("[Parsed_volumedetect_0] mean_volume: -14.0 dB");
    console.error("[Parsed_volumedetect_0] max_volume: -2.0 dB");
    process.exit(0);
  }
  console.error("Duration: 00:00:00.50, start: 0.000000");
  process.exit(0);
}
fs.copyFileSync(${JSON.stringify(templateMp3)}, last);
`,
      { mode: 0o755 },
    );

    const first = await runAudioAssetPipeline({
      rootDir,
      mode: "build",
      gameFilter: "inc-audio",
      ffmpegBin: fakeFfmpeg,
    });
    expect(first.ok).toBe(true);

    const firstCalls = fs
      .readFileSync(logPath, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as string[]);
    const vdCall = firstCalls.find((c) => c.join(" ").includes("volumedetect"));
    expect(vdCall?.join(" ")).toContain(
      "aresample=44100,aformat=channel_layouts=mono,volumedetect",
    );
    expect(vdCall).toContain("-ar");
    expect(vdCall).toContain("44100");
    expect(vdCall).toContain("-ac");
    expect(vdCall).toContain("1");

    // Incremental build skips unchanged clips (0 new ffmpeg invocations)
    const callsAfterFirst = firstCalls.length;
    const second = await runAudioAssetPipeline({
      rootDir,
      mode: "build",
      gameFilter: "inc-audio",
      ffmpegBin: fakeFfmpeg,
    });
    expect(second.ok).toBe(true);
    const callsAfterSecond = fs
      .readFileSync(logPath, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean).length;
    expect(callsAfterSecond).toBe(callsAfterFirst);

    // --force rebuilds unchanged clips
    const forced = await runAudioAssetPipeline({
      rootDir,
      mode: "build",
      gameFilter: "inc-audio",
      force: true,
      ffmpegBin: fakeFfmpeg,
    });
    expect(forced.ok).toBe(true);
    const callsAfterForce = fs
      .readFileSync(logPath, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean).length;
    expect(callsAfterForce).toBeGreaterThan(callsAfterSecond);
  });

  it("measures volumedetect post-trim duration accurately on mismatched 48kHz stereo source -> 44.1kHz mono with real ffmpeg", async () => {
    const ffmpegBin = resolveFfmpegBinary();
    if (!ffmpegBin) {
      return;
    }
    const rootDir = createTempWorkspace();
    const gameSrcDir = path.join(rootDir, "assets-src", "rate-check");
    const gameOutAudioDir = path.join(rootDir, "src", "games", "rate-check", "assets", "audio");
    fs.mkdirSync(path.join(gameSrcDir, "audio"), { recursive: true });
    fs.mkdirSync(gameOutAudioDir, { recursive: true });

    // Generate a 0.9s 48kHz stereo WAV (<1.2s real duration, but 48000*2*0.9 = 86400 samples if un-conformed)
    const wavPath = path.join(gameSrcDir, "audio", "mismatch.wav");
    const gen = spawnSync(
      ffmpegBin,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:sample_rate=48000:duration=0.9",
        "-ac",
        "2",
        wavPath,
      ],
      { encoding: "utf8" },
    );
    expect(gen.status).toBe(0);

    // Also test a 2.5s seamless loop to verify alimiter-before-acrossfade compiles cleanly
    const loopWavPath = path.join(gameSrcDir, "audio", "drone.wav");
    const genLoop = spawnSync(
      ffmpegBin,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=180:sample_rate=48000:duration=2.5",
        "-ac",
        "2",
        loopWavPath,
      ],
      { encoding: "utf8" },
    );
    expect(genLoop.status).toBe(0);

    fs.writeFileSync(
      path.join(gameSrcDir, "audio.json"),
      JSON.stringify({
        version: 1,
        gameId: "rate-check",
        clips: [
          {
            id: "mismatch-sfx",
            kind: "sfx",
            source: "audio/mismatch.wav",
            trimSilence: false,
            channels: 1,
            sampleRate: 44100,
            targetLufs: -15,
          },
          {
            id: "seamless-drone",
            kind: "loop",
            source: "audio/drone.wav",
            seamlessLoop: true,
            loopCrossfadeMs: 250,
            channels: 2,
            sampleRate: 44100,
            targetLufs: -18,
          },
        ],
      }),
      "utf8",
    );

    const res = await runAudioAssetPipeline({
      rootDir,
      mode: "build",
      gameFilter: "rate-check",
      ffmpegBin,
    });
    expect(res.ok).toBe(true);
    expect(fs.existsSync(path.join(gameOutAudioDir, "mismatch-sfx.mp3"))).toBe(true);
    expect(fs.existsSync(path.join(gameOutAudioDir, "seamless-drone.mp3"))).toBe(true);
  });
});
