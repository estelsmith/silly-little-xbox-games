import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  computeAudioSourceHash,
  generateAudioModuleCode,
  parseExistingAudioSourceHashes,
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
});
