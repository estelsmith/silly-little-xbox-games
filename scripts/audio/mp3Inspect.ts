export interface Mp3Inspection {
  readonly byteLength: number;
  readonly durationSec: number;
  readonly sampleRate: number;
  readonly channels: 1 | 2;
  readonly bitrateKbps: number;
  readonly frameCount: number;
  readonly mpegVersion: "MPEG1" | "MPEG2" | "MPEG2.5";
}

export interface Mp3BudgetSpec {
  readonly label: string;
  readonly maxBytes: number;
  readonly expectedChannels?: 1 | 2;
  readonly expectedSampleRate?: number;
}

const MPEG1_LAYER3_BITRATES: readonly number[] = [
  0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0,
];
const MPEG2_LAYER3_BITRATES: readonly number[] = [
  0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0,
];

const SAMPLE_RATES_BY_VERSION: Readonly<Record<number, readonly number[]>> = {
  3: [44100, 48000, 32000], // MPEG 1
  2: [22050, 24000, 16000], // MPEG 2
  0: [11025, 12000, 8000], // MPEG 2.5
};

interface ParsedFrameHeader {
  readonly versionId: 0 | 2 | 3;
  readonly mpegVersion: "MPEG1" | "MPEG2" | "MPEG2.5";
  readonly bitrateKbps: number;
  readonly sampleRate: number;
  readonly padding: number;
  readonly channels: 1 | 2;
  readonly samplesPerFrame: number;
  readonly frameLength: number;
}

function parseFrameHeaderAt(bytes: Uint8Array, offset: number): ParsedFrameHeader | null {
  if (offset < 0 || offset + 4 > bytes.byteLength) {
    return null;
  }
  const b0 = bytes[offset] ?? 0;
  const b1 = bytes[offset + 1] ?? 0;
  const b2 = bytes[offset + 2] ?? 0;
  const b3 = bytes[offset + 3] ?? 0;

  if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) {
    return null;
  }

  const versionBits = (b1 >> 3) & 0x03;
  if (versionBits === 1) {
    return null;
  }
  const layerBits = (b1 >> 1) & 0x03;
  if (layerBits !== 1) {
    // Only MPEG Layer III (MP3)
    return null;
  }

  const bitrateIdx = (b2 >> 4) & 0x0f;
  const sampleRateIdx = (b2 >> 2) & 0x03;
  const padding = (b2 >> 1) & 0x01;
  const channelMode = (b3 >> 6) & 0x03;

  if (bitrateIdx === 0 || bitrateIdx === 15 || sampleRateIdx === 3) {
    return null;
  }

  const versionId = versionBits as 0 | 2 | 3;
  const isMpeg1 = versionId === 3;
  const bitrateTable = isMpeg1 ? MPEG1_LAYER3_BITRATES : MPEG2_LAYER3_BITRATES;
  const bitrateKbps = bitrateTable[bitrateIdx] ?? 0;
  const sampleRate = SAMPLE_RATES_BY_VERSION[versionId]?.[sampleRateIdx] ?? 0;
  if (bitrateKbps <= 0 || sampleRate <= 0) {
    return null;
  }

  const samplesPerFrame = isMpeg1 ? 1152 : 576;
  const coeff = isMpeg1 ? 144 : 72;
  const frameLength = Math.floor((coeff * bitrateKbps * 1000) / sampleRate) + padding;
  if (frameLength < 4) {
    return null;
  }

  const channels: 1 | 2 = channelMode === 3 ? 1 : 2;
  const mpegVersion = versionId === 3 ? "MPEG1" : versionId === 2 ? "MPEG2" : "MPEG2.5";

  return {
    versionId,
    mpegVersion,
    bitrateKbps,
    sampleRate,
    padding,
    channels,
    samplesPerFrame,
    frameLength,
  };
}

function skipId3v2Header(bytes: Uint8Array): number {
  let offset = 0;
  while (
    offset + 10 <= bytes.byteLength &&
    bytes[offset] === 0x49 &&
    bytes[offset + 1] === 0x44 &&
    bytes[offset + 2] === 0x33
  ) {
    const flags = bytes[offset + 5] ?? 0;
    const s0 = bytes[offset + 6] ?? 0;
    const s1 = bytes[offset + 7] ?? 0;
    const s2 = bytes[offset + 8] ?? 0;
    const s3 = bytes[offset + 9] ?? 0;
    if ((s0 | s1 | s2 | s3) & 0x80) {
      break;
    }
    const tagSize = (s0 << 21) | (s1 << 14) | (s2 << 7) | s3;
    const footerSize = (flags & 0x10) !== 0 ? 10 : 0;
    offset += 10 + tagSize + footerSize;
  }
  return Math.min(offset, bytes.byteLength);
}

function readUInt32BE(bytes: Uint8Array, offset: number): number {
  const b0 = bytes[offset] ?? 0;
  const b1 = bytes[offset + 1] ?? 0;
  const b2 = bytes[offset + 2] ?? 0;
  const b3 = bytes[offset + 3] ?? 0;
  return ((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) >>> 0;
}

function matchAscii4(bytes: Uint8Array, offset: number, text: string): boolean {
  if (offset + 4 > bytes.byteLength) {
    return false;
  }
  return (
    bytes[offset] === text.charCodeAt(0) &&
    bytes[offset + 1] === text.charCodeAt(1) &&
    bytes[offset + 2] === text.charCodeAt(2) &&
    bytes[offset + 3] === text.charCodeAt(3)
  );
}

interface VbrHeaderInfo {
  readonly tag: "Xing" | "Info" | "VBRI";
  readonly frames: number | null;
}

function readVbrHeaderInfo(
  bytes: Uint8Array,
  frameOffset: number,
  header: ParsedFrameHeader,
): VbrHeaderInfo | null {
  const sideInfoSize =
    header.versionId === 3 ? (header.channels === 1 ? 17 : 32) : header.channels === 1 ? 9 : 17;
  const xingOffset = frameOffset + 4 + sideInfoSize;
  if (xingOffset + 12 <= bytes.byteLength) {
    const isXing = matchAscii4(bytes, xingOffset, "Xing");
    const isInfo = !isXing && matchAscii4(bytes, xingOffset, "Info");
    if (isXing || isInfo) {
      const flags = readUInt32BE(bytes, xingOffset + 4);
      const frames = (flags & 0x01) !== 0 ? readUInt32BE(bytes, xingOffset + 8) : null;
      return { tag: isXing ? "Xing" : "Info", frames };
    }
  }

  const vbriOffset = frameOffset + 4 + 32;
  if (vbriOffset + 18 <= bytes.byteLength && matchAscii4(bytes, vbriOffset, "VBRI")) {
    const frames = readUInt32BE(bytes, vbriOffset + 14);
    return { tag: "VBRI", frames };
  }

  return null;
}

function findFirstValidFrame(
  bytes: Uint8Array,
  startOffset: number,
): { readonly offset: number; readonly header: ParsedFrameHeader } | null {
  const maxScan = Math.min(bytes.byteLength - 4, startOffset + 65536);
  for (let offset = startOffset; offset <= maxScan; offset += 1) {
    const header = parseFrameHeaderAt(bytes, offset);
    if (!header) {
      continue;
    }
    const nextOffset = offset + header.frameLength;
    if (nextOffset + 4 <= bytes.byteLength) {
      const nextHeader = parseFrameHeaderAt(bytes, nextOffset);
      if (
        nextHeader &&
        nextHeader.versionId === header.versionId &&
        nextHeader.sampleRate === header.sampleRate
      ) {
        return { offset, header };
      }
    }
  }
  return null;
}

export function parseMp3Metadata(bytes: Uint8Array): Mp3Inspection {
  if (bytes.byteLength === 0) {
    throw new Error("MP3 file is empty (0 bytes)");
  }

  const dataStart = skipId3v2Header(bytes);
  const first = findFirstValidFrame(bytes, dataStart);
  if (!first) {
    throw new Error("No valid consecutive MPEG Layer III frames found in MP3 binary");
  }

  const vbrHeader = readVbrHeaderInfo(bytes, first.offset, first.header);
  if (vbrHeader && vbrHeader.frames === 0) {
    throw new Error(`MP3 ${vbrHeader.tag} header reports 0 audio frames`);
  }

  // Walk sequential frames to compute exact duration and average bitrate.
  // Skip the first frame when it is a Xing/Info/VBRI metadata frame so it is
  // never counted as playable audio.
  let offset = vbrHeader ? first.offset + first.header.frameLength : first.offset;
  let walkedAudioFrames = 0;
  let totalBitrateKbps = 0;
  let totalDurationSec = 0;

  while (offset + 4 <= bytes.byteLength) {
    // Stop cleanly before trailing ID3v1 tag ("TAG")
    if (
      offset + 128 === bytes.byteLength &&
      bytes[offset] === 0x54 &&
      bytes[offset + 1] === 0x41 &&
      bytes[offset + 2] === 0x47
    ) {
      break;
    }
    const frame = parseFrameHeaderAt(bytes, offset);
    if (!frame || frame.versionId !== first.header.versionId) {
      break;
    }
    if (offset + frame.frameLength > bytes.byteLength) {
      break;
    }
    walkedAudioFrames += 1;
    totalBitrateKbps += frame.bitrateKbps;
    totalDurationSec += frame.samplesPerFrame / frame.sampleRate;
    offset += frame.frameLength;
  }

  if (walkedAudioFrames < 2) {
    throw new Error(
      `MP3 contains too few playable MPEG audio frames (${String(walkedAudioFrames)}; expected at least 2)`,
    );
  }

  const vbrFrames = vbrHeader?.frames ?? null;
  const frameCount = vbrFrames !== null && vbrFrames > 0 ? vbrFrames : walkedAudioFrames;
  const durationSec =
    vbrFrames !== null && vbrFrames > 0
      ? (vbrFrames * first.header.samplesPerFrame) / first.header.sampleRate
      : totalDurationSec;

  if (!Number.isFinite(durationSec) || durationSec <= 0.02) {
    throw new Error(`MP3 duration (${durationSec.toFixed(4)}s) must be greater than 0.02s`);
  }

  const avgBitrateKbps = Math.round(totalBitrateKbps / walkedAudioFrames);

  return {
    byteLength: bytes.byteLength,
    durationSec: Math.round(durationSec * 1000) / 1000,
    sampleRate: first.header.sampleRate,
    channels: first.header.channels,
    bitrateKbps: avgBitrateKbps,
    frameCount,
    mpegVersion: first.header.mpegVersion,
  };
}

export function auditMp3Budgets(inspection: Mp3Inspection, budget: Mp3BudgetSpec): string[] {
  const errors: string[] = [];

  if (inspection.byteLength <= 0) {
    errors.push(`${budget.label}: compiled MP3 is empty (0 bytes)`);
  }
  if (inspection.byteLength > budget.maxBytes) {
    errors.push(
      `${budget.label}: compiled size ${String(inspection.byteLength)} bytes exceeds maxBytes ${String(budget.maxBytes)}`,
    );
  }
  if (inspection.durationSec <= 0.02) {
    errors.push(
      `${budget.label}: duration ${inspection.durationSec.toFixed(3)}s must be greater than 0.02s`,
    );
  }
  if (budget.expectedChannels !== undefined && inspection.channels !== budget.expectedChannels) {
    errors.push(
      `${budget.label}: compiled channels (${String(inspection.channels)}) does not match manifest channels (${String(budget.expectedChannels)})`,
    );
  }
  if (
    budget.expectedSampleRate !== undefined &&
    inspection.sampleRate !== budget.expectedSampleRate
  ) {
    errors.push(
      `${budget.label}: compiled sampleRate (${String(inspection.sampleRate)}) does not match manifest sampleRate (${String(budget.expectedSampleRate)})`,
    );
  }

  return errors;
}
