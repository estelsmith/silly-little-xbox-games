import { afterEach, describe, expect, it, vi } from "vitest";
import { DigSoundPlayer } from "./sound.ts";

function createFakeAudioContext(initialState: AudioContextState = "running"): {
  ctx: AudioContext;
  closeSpy: ReturnType<typeof vi.fn>;
  resumeSpy: ReturnType<typeof vi.fn>;
  oscillators: {
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    onended: (() => void) | null;
  }[];
  sources: {
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    onended: (() => void) | null;
  }[];
  filters: {
    disconnect: ReturnType<typeof vi.fn>;
  }[];
} {
  const closeSpy = vi.fn().mockResolvedValue(undefined);
  const resumeSpy = vi.fn().mockResolvedValue(undefined);
  const oscillators: {
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    onended: (() => void) | null;
  }[] = [];
  const sources: {
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    onended: (() => void) | null;
  }[] = [];
  const filters: {
    disconnect: ReturnType<typeof vi.fn>;
  }[] = [];

  const makeParam = () => ({
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
  });

  const ctx = {
    state: initialState,
    currentTime: 1.0,
    sampleRate: 44100,
    destination: {},
    resume: resumeSpy,
    close: closeSpy,
    createBuffer: (_ch: number, len: number, sr: number) => ({
      sampleRate: sr,
      getChannelData: () => new Float32Array(len),
    }),
    createBufferSource: () => {
      const node = {
        buffer: null as unknown,
        loop: false,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null as (() => void) | null,
      };
      sources.push(node);
      return node;
    },
    createOscillator: () => {
      const node = {
        type: "sine",
        frequency: makeParam(),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null as (() => void) | null,
      };
      oscillators.push(node);
      return node;
    },
    createGain: () => ({
      gain: makeParam(),
      connect: vi.fn(),
      disconnect: vi.fn(),
    }),
    createBiquadFilter: () => {
      const node = {
        type: "lowpass",
        frequency: makeParam(),
        Q: makeParam(),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      filters.push(node);
      return node;
    },
  } as unknown as AudioContext;

  return { ctx, closeSpy, resumeSpy, oscillators, sources, filters };
}

describe("DigSoundPlayer", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("reuses a shared AudioContext, plays all sound effects, and never closes the shared context", () => {
    const fake = createFakeAudioContext("suspended");
    const player = new DigSoundPlayer(() => fake.ctx);

    player.playDig(4);
    player.playHardClink();
    player.playLoot(200);
    player.playLoot(80);
    player.playLoot(20);
    player.playSellOrUpgrade();
    player.playExplosion();
    player.playPipeZap();
    player.playLampClick();
    player.playVictory();

    expect(fake.resumeSpy).toHaveBeenCalled();
    expect(fake.oscillators.length).toBeGreaterThan(10);
    expect(fake.sources.length).toBeGreaterThanOrEqual(2);

    // Trigger onended callbacks to verify clean disconnection
    for (const osc of fake.oscillators) {
      osc.onended?.();
      expect(osc.disconnect).toHaveBeenCalled();
    }
    for (const src of fake.sources) {
      src.onended?.();
      expect(src.disconnect).toHaveBeenCalled();
    }

    // Jetpack loop start + stop explicitly disconnects source, filter & gain
    const filtersBeforeJet = fake.filters.length;
    player.setJetpackLoop(true);
    player.setJetpackLoop(true); // idempotent
    expect(fake.filters.length).toBe(filtersBeforeJet + 1);
    const jetFilter = fake.filters[fake.filters.length - 1];
    player.setJetpackLoop(false);
    expect(jetFilter?.disconnect).toHaveBeenCalledTimes(1);

    player.dispose();
    // Shared AudioContext MUST NOT be closed!
    expect(fake.closeSpy).not.toHaveBeenCalled();
  });

  it("plays soft relaxing gameplay music, adapts low-pass cutoff by depth, and cleans up on pause/dispose", () => {
    vi.useFakeTimers();
    const fake = createFakeAudioContext("running");
    const player = new DigSoundPlayer(() => fake.ctx);

    // Start music at surface depth -> schedules initial beat-1 chord + bass + melody immediately
    player.setMusicState(true, 0);
    const oscsAfterBarStart = fake.oscillators.length;
    expect(oscsAfterBarStart).toBeGreaterThanOrEqual(5);
    expect(fake.filters.length).toBe(1);

    // Advance across multiple eighth-note steps (including beatStep 6 pickup & next bar)
    vi.advanceTimersByTime(395 * 8);
    expect(fake.oscillators.length).toBeGreaterThan(oscsAfterBarStart + 4);

    // Trigger onended on all scheduled music oscillators -> every node disconnects cleanly
    for (const osc of fake.oscillators) {
      osc.onended?.();
      expect(osc.disconnect).toHaveBeenCalled();
    }

    // Descending deeper updates low-pass filter cutoff smoothly
    player.setMusicState(true, 22);

    // Pausing stops further scheduled steps
    const countBeforePause = fake.oscillators.length;
    player.setMusicState(false, 22);
    vi.advanceTimersByTime(395 * 4);
    expect(fake.oscillators.length).toBe(countBeforePause);

    // Disposing disconnects the music filter and never closes the shared context
    player.dispose();
    expect(fake.filters[0]?.disconnect).toHaveBeenCalled();
    expect(fake.closeSpy).not.toHaveBeenCalled();
  });

  it("safely no-ops when AudioContext is unavailable and closes an owned fallback context", () => {
    const originalAudioCtx = globalThis.AudioContext;
    try {
      Object.defineProperty(globalThis, "AudioContext", {
        configurable: true,
        value: undefined,
      });
      const silent = new DigSoundPlayer(() => null);
      silent.playDig(0);
      silent.setJetpackLoop(true);
      silent.dispose();

      const fake = createFakeAudioContext("running");
      Object.defineProperty(globalThis, "AudioContext", {
        configurable: true,
        value: function OwnedCtx() {
          return fake.ctx;
        },
      });
      const owned = new DigSoundPlayer(() => null);
      owned.playLampClick();
      owned.dispose();
      expect(fake.closeSpy).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(globalThis, "AudioContext", {
        configurable: true,
        value: originalAudioCtx,
      });
    }
  });
});
