/**
 * Records what the player hears (everything sent to AudioContext.destination) while a scenario
 * drives the real game, and logs which clips started when. See the game-audio-assets skill.
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, type Page } from "@playwright/test";

/** The tap stores 16-bit samples with 12 dB of headroom, so peaks above 0 dBFS stay visible. */
const TAP_SCALE = 8192;

interface ScenarioTools {
  readonly page: Page;
  readonly record: (name: string, play: () => Promise<void>) => Promise<void>;
  readonly wait: (ms: number) => Promise<void>;
}

interface TapTake {
  readonly rate: number;
  readonly starts: readonly { readonly t: number; readonly clip: number }[];
  readonly pcmBase64: string;
}

interface AudioTap {
  begin(): Promise<void>;
  end(): TapTake;
}

declare global {
  interface Window {
    __AUDIO_TAP__?: AudioTap;
  }
}

/** FNV-1a. Vite inlines small clips as data URIs, so clips are identified by content, not URL. */
function hashClipBytes(bytes: Uint8Array): number {
  let hash = 2166136261;
  for (const byte of bytes) {
    hash = Math.imul(hash ^ byte, 16777619) >>> 0;
  }
  return hash;
}

/** Stereo 32-bit float WAV from interleaved tap samples. */
function encodeTapWav(samples: Int16Array, rate: number): Buffer {
  const data = Float32Array.from(samples, (sample) => sample / TAP_SCALE);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + data.byteLength, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(3, 20);
  head.writeUInt16LE(2, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 8, 28);
  head.writeUInt16LE(8, 32);
  head.writeUInt16LE(32, 34);
  head.write("data", 36);
  head.writeUInt32LE(data.byteLength, 40);
  return Buffer.concat([head, Buffer.from(data.buffer)]);
}

/** Runs inside the page before any game code, so it must not use anything from this module. */
function installTap(tapScale: number): void {
  const clipByBuffer = new WeakMap<AudioBuffer, number>();
  const taps = new Map<BaseAudioContext, { blocks: Int16Array[]; node: Promise<AudioNode> }>();
  const pendingReady = new Set<Promise<unknown>>();
  let starts: { t: number; clip: number }[] = [];
  let recording = false;
  let startedAt = 0;

  const trackPending = <T>(promise: Promise<T>): Promise<T> => {
    pendingReady.add(promise);
    void promise.finally(() => {
      pendingReady.delete(promise);
    });
    return promise;
  };

  /* eslint-disable @typescript-eslint/unbound-method -- originals are re-applied with .call(this) */
  const decode = BaseAudioContext.prototype.decodeAudioData;
  const start = AudioBufferSourceNode.prototype.start;
  const connect = AudioNode.prototype.connect as (this: AudioNode, ...args: unknown[]) => AudioNode;
  /* eslint-enable @typescript-eslint/unbound-method */

  BaseAudioContext.prototype.decodeAudioData = async function (data: ArrayBuffer) {
    let hash = 2166136261;
    for (const byte of new Uint8Array(data)) {
      hash = Math.imul(hash ^ byte, 16777619) >>> 0;
    }
    const buffer = await decode.call(this, data);
    clipByBuffer.set(buffer, hash);
    return buffer;
  };
  AudioBufferSourceNode.prototype.start = function (...args) {
    if (recording) {
      const delay = Math.max(0, (args[0] ?? 0) - this.context.currentTime);
      const clip = this.buffer ? (clipByBuffer.get(this.buffer) ?? 0) : 0;
      starts.push({ t: (performance.now() - startedAt) / 1000 + delay, clip });
    }
    start.apply(this, args);
  };

  const processor = `registerProcessor("tap", class extends AudioWorkletProcessor {
    process([input]) {
      const block = new Int16Array(256);
      const left = input[0];
      const right = input[1] ?? left;
      if (left) for (let i = 0; i < 128; i++) {
        block[2 * i] = Math.max(-32768, Math.min(32767, left[i] * ${String(tapScale)}));
        block[2 * i + 1] = Math.max(-32768, Math.min(32767, right[i] * ${String(tapScale)}));
      }
      this.port.postMessage(block);
      return true;
    }
  });`;
  const tapFor = (ctx: BaseAudioContext): Promise<AudioNode> => {
    const known = taps.get(ctx);
    if (known) {
      return known.node;
    }
    const blocks: Int16Array[] = [];
    const url = URL.createObjectURL(new Blob([processor], { type: "text/javascript" }));
    const node = trackPending(
      ctx.audioWorklet.addModule(url).then(() => {
        const tap = new AudioWorkletNode(ctx, "tap", {
          channelCount: 2,
          channelCountMode: "explicit",
        });
        tap.port.onmessage = (event: MessageEvent<Int16Array>) => {
          if (recording) {
            blocks.push(event.data);
          }
        };
        connect.call(tap, ctx.destination);
        return tap;
      }),
    );
    taps.set(ctx, { blocks, node });
    return node;
  };
  AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
    if (args[0] instanceof AudioDestinationNode && !(this.context instanceof OfflineAudioContext)) {
      void trackPending(tapFor(this.context).then((tap) => connect.call(this, tap)));
    }
    return connect.apply(this, args);
  };

  window.__AUDIO_TAP__ = {
    async begin() {
      // Wait for every audioWorklet.addModule() and tap connection initiated so far to finish
      // before starting capture so early sounds are never missed.
      while (pendingReady.size > 0) {
        await Promise.allSettled([...pendingReady]);
      }
      for (const tap of taps.values()) {
        await tap.node;
        tap.blocks.length = 0;
      }
      starts = [];
      startedAt = performance.now();
      recording = true;
    },
    end() {
      recording = false;
      // A page can use several contexts at once; the speakers play their sum.
      const contexts = [...taps.entries()];
      const length = Math.max(0, ...contexts.map(([, tap]) => tap.blocks.length));
      const mix = new Int16Array(length * 256);
      for (const [, tap] of contexts) {
        tap.blocks.forEach((block, index) => {
          block.forEach((sample, i) => {
            const at = index * 256 + i;
            mix[at] = Math.max(-32768, Math.min(32767, (mix[at] ?? 0) + sample));
          });
        });
      }
      const bytes = new Uint8Array(mix.buffer);
      let binary = "";
      for (let i = 0; i < bytes.length; i += 32768) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
      }
      return { rate: contexts[0]?.[0].sampleRate ?? 48000, starts, pcmBase64: btoa(binary) };
    },
  };
}

function readClipNames(rootDir: string): Map<number, string> {
  const names = new Map<number, string>();
  const gamesDir = path.join(rootDir, "src", "games");
  for (const game of fs.readdirSync(gamesDir)) {
    const audioDir = path.join(gamesDir, game, "assets", "audio");
    for (const file of fs.existsSync(audioDir) ? fs.readdirSync(audioDir) : []) {
      const bytes = fs.readFileSync(path.join(audioDir, file));
      names.set(hashClipBytes(bytes), path.basename(file, ".mp3"));
    }
  }
  return names;
}

export async function recordRuntimeAudio(options: {
  readonly rootDir: string;
  readonly url: string;
  readonly scenario: string;
  readonly outDir: string;
  readonly noMetal?: boolean;
}): Promise<void> {
  const loaded = (await import(pathToFileURL(path.resolve(options.scenario)).href)) as {
    readonly default: (tools: ScenarioTools) => Promise<void>;
  };
  const names = readClipNames(options.rootDir);
  fs.mkdirSync(options.outDir, { recursive: true });
  const launchArgs = ["--autoplay-policy=no-user-gesture-required"];
  if (process.platform === "darwin" && !options.noMetal) {
    launchArgs.push("--use-gl=angle", "--use-angle=metal");
  }
  const browser = await chromium.launch({
    channel: "chromium",
    args: launchArgs,
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.addInitScript(installTap, TAP_SCALE);
    await page.goto(options.url);
    const record = async (name: string, play: () => Promise<void>): Promise<void> => {
      await page.evaluate(() => window.__AUDIO_TAP__?.begin());
      await play();
      const take = await page.evaluate(() => window.__AUDIO_TAP__?.end());
      if (!take || take.pcmBase64 === "") {
        throw new Error(`${name}: the game sent nothing to the speakers`);
      }
      const bytes = Uint8Array.from(Buffer.from(take.pcmBase64, "base64"));
      const starts = take.starts.map(({ t, clip }) => ({
        t: Number(t.toFixed(3)),
        id: names.get(clip) ?? "unknown",
      }));
      const durationSec = Number((bytes.length / 4 / take.rate).toFixed(2));
      const file = path.join(options.outDir, name);
      fs.writeFileSync(`${file}.wav`, encodeTapWav(new Int16Array(bytes.buffer), take.rate));
      fs.writeFileSync(`${file}.json`, JSON.stringify({ durationSec, starts }, null, 1));
      console.log(`${name}: ${String(durationSec)} s, ${String(starts.length)} sounds started`);
    };
    await loaded.default({
      page,
      record,
      wait: (ms) => new Promise((done) => setTimeout(done, ms)),
    });
  } finally {
    await browser.close();
  }
}
