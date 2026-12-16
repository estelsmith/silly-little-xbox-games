import bassA1Url from "./samples/bass_a1.flac?url";
import bassE1Url from "./samples/bass_e1.flac?url";
import bassF1Url from "./samples/bass_f1.flac?url";
import drumChinaUrl from "./samples/drum_china.flac?url";
import drumCrashUrl from "./samples/drum_crash.flac?url";
import drumHihatUrl from "./samples/drum_hihat.flac?url";
import drumKickUrl from "./samples/drum_kick.flac?url";
import drumSnareUrl from "./samples/drum_snare.flac?url";
import drumTomHiUrl from "./samples/drum_tom_hi.flac?url";
import drumTomLoUrl from "./samples/drum_tom_lo.flac?url";
import gtrChugD2Url from "./samples/gtr_chug_d2.flac?url";
import gtrLeadD5Url from "./samples/gtr_lead_d5.flac?url";
import gtrLeadE4Url from "./samples/gtr_lead_e4.flac?url";
import gtrOpenA2Url from "./samples/gtr_open_a2.flac?url";
import gtrOpenD2Url from "./samples/gtr_open_d2.flac?url";
import gtrOpenF2Url from "./samples/gtr_open_f2.flac?url";

export type MetalSampleId =
  | "gtr_chug_d2"
  | "gtr_open_d2"
  | "gtr_open_f2"
  | "gtr_open_a2"
  | "gtr_lead_e4"
  | "gtr_lead_d5"
  | "bass_e1"
  | "bass_f1"
  | "bass_a1"
  | "drum_kick"
  | "drum_snare"
  | "drum_hihat"
  | "drum_crash"
  | "drum_china"
  | "drum_tom_hi"
  | "drum_tom_lo";

const METAL_SAMPLE_URLS: Readonly<Record<MetalSampleId, string>> = {
  gtr_chug_d2: gtrChugD2Url,
  gtr_open_d2: gtrOpenD2Url,
  gtr_open_f2: gtrOpenF2Url,
  gtr_open_a2: gtrOpenA2Url,
  gtr_lead_e4: gtrLeadE4Url,
  gtr_lead_d5: gtrLeadD5Url,
  bass_e1: bassE1Url,
  bass_f1: bassF1Url,
  bass_a1: bassA1Url,
  drum_kick: drumKickUrl,
  drum_snare: drumSnareUrl,
  drum_hihat: drumHihatUrl,
  drum_crash: drumCrashUrl,
  drum_china: drumChinaUrl,
  drum_tom_hi: drumTomHiUrl,
  drum_tom_lo: drumTomLoUrl,
};

export const ALL_METAL_SAMPLE_IDS: readonly MetalSampleId[] = [
  "gtr_chug_d2",
  "gtr_open_d2",
  "gtr_open_f2",
  "gtr_open_a2",
  "gtr_lead_e4",
  "gtr_lead_d5",
  "bass_e1",
  "bass_f1",
  "bass_a1",
  "drum_kick",
  "drum_snare",
  "drum_hihat",
  "drum_crash",
  "drum_china",
  "drum_tom_hi",
  "drum_tom_lo",
];

export class MetalSampleBank {
  private readonly buffers = new Map<MetalSampleId, AudioBuffer>();
  private loadingPromise: Promise<void> | null = null;
  private loadedForContext: AudioContext | null = null;
  private loadGeneration = 0;
  private abortController: AbortController | null = null;

  constructor(preloadedBuffers?: ReadonlyMap<MetalSampleId, AudioBuffer>) {
    if (preloadedBuffers) {
      for (const [id, buf] of preloadedBuffers) {
        this.buffers.set(id, buf);
      }
    }
  }

  getBuffer(id: MetalSampleId): AudioBuffer | null {
    return this.buffers.get(id) ?? null;
  }

  get loadedCount(): number {
    return this.buffers.size;
  }

  load(ctx: AudioContext): Promise<void> {
    if (this.buffers.size === ALL_METAL_SAMPLE_IDS.length) {
      return Promise.resolve();
    }
    if (this.loadingPromise && this.loadedForContext === ctx) {
      return this.loadingPromise;
    }
    this.abortController?.abort();
    this.loadGeneration += 1;
    const generation = this.loadGeneration;
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    this.abortController = controller;
    this.loadedForContext = ctx;

    if (typeof globalThis.fetch !== "function" || typeof ctx.decodeAudioData !== "function") {
      return Promise.resolve();
    }

    const tasks = ALL_METAL_SAMPLE_IDS.map(async (id) => {
      if (this.buffers.has(id)) {
        return;
      }
      try {
        const url = METAL_SAMPLE_URLS[id];
        const response = controller
          ? await globalThis.fetch(url, { signal: controller.signal })
          : await globalThis.fetch(url);
        if (!response.ok) {
          return;
        }
        const arrayBuffer = await response.arrayBuffer();
        // Only decode/store if this AudioContext & load generation are still active
        if (generation !== this.loadGeneration || this.loadedForContext !== ctx) {
          return;
        }
        const decoded = await ctx.decodeAudioData(arrayBuffer);
        if (generation === this.loadGeneration && this.loadedForContext === ctx) {
          this.buffers.set(id, decoded);
        }
      } catch {
        // Ignore abort/decode/fetch errors in headless/offline contexts
      }
    });

    const promise = Promise.all(tasks)
      .then(() => {})
      .finally(() => {
        if (this.loadingPromise === promise && this.buffers.size < ALL_METAL_SAMPLE_IDS.length) {
          this.loadingPromise = null;
        }
        if (this.abortController === controller) {
          this.abortController = null;
        }
      });
    this.loadingPromise = promise;
    return promise;
  }

  clear(): void {
    this.loadGeneration += 1;
    this.abortController?.abort();
    this.abortController = null;
    this.buffers.clear();
    this.loadingPromise = null;
    this.loadedForContext = null;
  }
}
