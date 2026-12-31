import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ProceduralAudioBus,
  createSeededNoiseBuffer,
  rampParamSmooth,
  scheduleNoiseBurst,
  scheduleTone,
  type ProceduralAudioBusOptions,
} from "../src/shared/proceduralAudio.ts";
import { createFakeAudioContext } from "./helpers/fakeAudioContext.ts";
import { installFakeDom, type FakeDomHarness } from "./helpers/fakeDom.ts";

const MASTER = 0.6;

describe("procedural voices", () => {
  it("shapes a tone sweep and disconnects it when it ends", () => {
    const fake = createFakeAudioContext();
    const destination = {} as AudioNode;
    scheduleTone(fake.ctx, destination, {
      startTime: 3,
      startFreq: 440,
      endFreq: 0,
      durationSec: 0.4,
      volume: 0.2,
      type: "square",
    });
    const osc = fake.oscillators[0];
    const gain = fake.gains[0];
    expect(osc?.type).toBe("square");
    expect(osc?.frequency.setValueAtTime).toHaveBeenCalledWith(440, 3);
    expect(osc?.frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(1, 3.4);
    expect(gain?.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.2, 3.015);
    expect(gain?.gain.exponentialRampToValueAtTime).toHaveBeenCalledWith(0.0001, 3.4);
    expect(gain?.connect).toHaveBeenCalledWith(destination);
    expect(osc?.start).toHaveBeenCalledWith(3);
    expect(osc?.stop.mock.calls[0]?.[0]).toBeCloseTo(3.415);
    osc?.onended?.();
    expect(osc?.disconnect).toHaveBeenCalledTimes(1);
    expect(gain?.disconnect).toHaveBeenCalledTimes(1);
  });

  it("holds a steady pitch, shortens the attack of short tones, and honours a custom envelope", () => {
    const fake = createFakeAudioContext();
    const tone = {
      startTime: 0,
      startFreq: 200,
      endFreq: 200,
      durationSec: 0.02,
      volume: 0,
      type: "sine",
    } as const;
    scheduleTone(fake.ctx, {} as AudioNode, tone);
    expect(fake.oscillators[0]?.frequency.exponentialRampToValueAtTime).not.toHaveBeenCalled();
    expect(fake.gains[0]?.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.0002, 0.005);

    scheduleTone(fake.ctx, {} as AudioNode, tone, {
      maxAttackSec: 0.014,
      attackRatio: Number.POSITIVE_INFINITY,
      stopTailSec: 0.1,
    });
    expect(fake.gains[1]?.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.0002, 0.014);
    expect(fake.oscillators[1]?.stop.mock.calls[0]?.[0]).toBeCloseTo(0.12);
  });

  it("filters a noise burst and guards against a non-finite peak", () => {
    const fake = createFakeAudioContext();
    const buffer = {} as AudioBuffer;
    scheduleNoiseBurst(fake.ctx, {} as AudioNode, buffer, 1, {
      filterType: "bandpass",
      freqStart: 900,
      freqEnd: 5,
      q: 1.4,
      peak: Number.NaN,
      dur: 0.2,
    });
    expect(fake.bufferSources[0]?.buffer).toBe(buffer);
    expect(fake.filters[0]?.type).toBe("bandpass");
    expect(fake.filters[0]?.Q.setValueAtTime).toHaveBeenCalledWith(1.4, 1);
    expect(fake.filters[0]?.frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(20, 1.2);
    expect(fake.gains[0]?.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.0002, 1.012);
    fake.bufferSources[0]?.onended?.();
    expect(fake.filters[0]?.disconnect).toHaveBeenCalledTimes(1);
  });

  it("generates the same noise for the same seed", () => {
    const { ctx } = createFakeAudioContext();
    const first = createSeededNoiseBuffer(ctx, 0.01, 0x714a29c3)?.getChannelData(0);
    const second = createSeededNoiseBuffer(ctx, 0.01, 0x714a29c3)?.getChannelData(0);
    const other = createSeededNoiseBuffer(ctx, 0.01, 1)?.getChannelData(0);
    expect(first).toHaveLength(441);
    expect(first).toEqual(second);
    expect(first).not.toEqual(other);
    expect(first?.every((sample) => sample >= -1 && sample < 1)).toBe(true);
    expect(createSeededNoiseBuffer({} as AudioContext, 1, 1)).toBeNull();
  });

  it("anchors ramps at the current value", () => {
    const fake = createFakeAudioContext();
    const param = fake.ctx.createGain().gain;
    rampParamSmooth(param, Number.NaN, 5, 0.5);
    expect(fake.gains[0]?.gain.cancelScheduledValues).toHaveBeenCalledWith(5);
    expect(fake.gains[0]?.gain.setValueAtTime).toHaveBeenCalledWith(1, 5);
    expect(fake.gains[0]?.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.0001, 5.5);
  });
});

describe("ProceduralAudioBus", () => {
  let dom: FakeDomHarness;
  let wantsMusic: boolean;
  const onStep = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    onStep.mockClear();
    wantsMusic = true;
    dom = installFakeDom();
  });

  afterEach(() => {
    vi.useRealTimers();
    dom.restore();
  });

  function createBus(
    fake: ReturnType<typeof createFakeAudioContext>,
    overrides: Partial<ProceduralAudioBusOptions> = {},
  ): ProceduralAudioBus {
    return new ProceduralAudioBus({
      getSharedContext: () => fake.ctx,
      masterGain: MASTER,
      noise: { durationSec: 0.1, seed: 7 },
      music: {
        tickMs: 40,
        lookaheadSec: 0.16,
        stepDurationSec: 0.1,
        loopSteps: 8,
        isActive: () => wantsMusic,
        onStep,
      },
      ...overrides,
    });
  }

  function setHidden(hidden: boolean): void {
    dom.doc.hidden = hidden;
    dom.doc.dispatch("visibilitychange");
  }

  it("plays voices through one master gain and never closes a shared context", () => {
    const fake = createFakeAudioContext();
    const bus = createBus(fake);
    expect(bus.context).toBeNull();
    const ctx = bus.getRunningContext();
    if (!ctx) {
      throw new Error("Expected a running context");
    }
    expect(fake.gains[0]?.gain.setValueAtTime.mock.calls).toEqual([[MASTER, 2]]);
    bus.scheduleTone(ctx, 200, 100, 0.1, 0.2, "sine", 0.5);
    bus.scheduleMusicNote(ctx, 110, 4, 0.2, 0.1, "triangle");
    bus.scheduleNoiseBurst(ctx, 4, {
      filterType: "lowpass",
      freqStart: 800,
      freqEnd: 200,
      q: 1,
      peak: 0.2,
      dur: 0.1,
    });
    expect(fake.oscillators[0]?.start).toHaveBeenCalledWith(2.5);
    expect(fake.gains[2]?.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.1, 4.016);
    for (const voice of fake.gains.slice(1)) {
      expect(voice.connect).toHaveBeenCalledWith(bus.output);
    }
    expect(bus.getNoiseBuffer(ctx)).toBe(bus.getNoiseBuffer(ctx));

    bus.dispose();
    bus.dispose();
    expect(fake.gains[0]?.disconnect).toHaveBeenCalledTimes(1);
    expect(fake.close).not.toHaveBeenCalled();
    expect(bus.getRunningContext()).toBeNull();
    expect(bus.ensureContext()).toBeNull();
  });

  it("waits for a suspended context before touching gain or scheduling anything", async () => {
    const fake = createFakeAudioContext("suspended", { resumeStarts: true });
    const bus = createBus(fake);
    bus.syncMusic();
    expect(fake.gains[0]?.gain.setValueAtTime).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(onStep).not.toHaveBeenCalled();

    bus.unlock();
    await vi.advanceTimersByTimeAsync(80);
    expect(fake.gains[0]?.gain.setValueAtTime.mock.calls).toEqual([[MASTER, 2]]);
    expect(onStep).toHaveBeenCalled();
    bus.dispose();
  });

  it("asks a suspended context to resume but stays silent until it does", () => {
    const fake = createFakeAudioContext("suspended");
    const bus = createBus(fake);
    expect(bus.getRunningContext()).toBeNull();
    expect(fake.resume).toHaveBeenCalledTimes(1);
    fake.setState("closed");
    expect(bus.getRunningContext()).toBeNull();
    bus.dispose();
  });

  it("stops music and fades out while muted or hidden, then resumes", () => {
    const fake = createFakeAudioContext();
    const onSilencedChange = vi.fn();
    const bus = createBus(fake, { onSilencedChange });
    bus.unlock();
    vi.advanceTimersByTime(80);
    const heard = onStep.mock.calls.length;
    expect(heard).toBeGreaterThan(0);

    bus.setMuted(true);
    bus.setMuted(true);
    expect(bus.isMuted()).toBe(true);
    expect(onSilencedChange.mock.calls).toEqual([[true]]);
    expect(fake.gains[0]?.gain.value).toBe(0.0001);
    fake.setTime(3);
    vi.advanceTimersByTime(200);
    expect(onStep).toHaveBeenCalledTimes(heard);

    // Still muted when the tab comes back
    setHidden(true);
    setHidden(false);
    expect(bus.isSilenced()).toBe(true);
    bus.setMuted(false);
    expect(fake.gains[0]?.gain.value).toBe(MASTER);
    vi.advanceTimersByTime(80);
    expect(onStep.mock.calls.length).toBeGreaterThan(heard);

    setHidden(true);
    expect(bus.getRunningContext()).toBeNull();
    bus.dispose();
  });

  it("starts and stops the sequencer as the game asks for music", () => {
    const fake = createFakeAudioContext();
    const bus = createBus(fake);
    wantsMusic = false;
    bus.syncMusic();
    expect(bus.context).toBeNull();
    wantsMusic = true;
    bus.syncMusic();
    vi.advanceTimersByTime(80);
    const heard = onStep.mock.calls.length;
    expect(heard).toBeGreaterThan(0);
    wantsMusic = false;
    bus.syncMusic();
    fake.setTime(4);
    vi.advanceTimersByTime(200);
    expect(onStep).toHaveBeenCalledTimes(heard);
    bus.dispose();
  });

  it("closes a context it created itself", () => {
    const fake = createFakeAudioContext();
    vi.stubGlobal("window", { AudioContext: vi.fn(() => fake.ctx) });
    const bus = createBus(fake, { getSharedContext: undefined });
    bus.unlock();
    bus.dispose();
    expect(fake.close).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
