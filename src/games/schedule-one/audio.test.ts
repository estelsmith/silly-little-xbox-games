import { afterEach, describe, expect, it, vi } from "vitest";
import { ScheduleOneAudio } from "./audio.ts";
import type { SimEvent } from "./types.ts";

interface MockOscillator {
  type: OscillatorType;
  frequency: {
    setValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  onended: (() => void) | null;
}

interface MockGain {
  gain: {
    value: number;
    cancelScheduledValues: ReturnType<typeof vi.fn>;
    setValueAtTime: ReturnType<typeof vi.fn>;
    linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockBufferSource {
  buffer: AudioBuffer | null;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  onended: (() => void) | null;
}

function createFakeAudioContext(state: AudioContextState = "running") {
  const oscillators: MockOscillator[] = [];
  const gains: MockGain[] = [];
  const bufferSources: MockBufferSource[] = [];
  const close = vi.fn().mockResolvedValue(undefined);
  const resume = vi.fn().mockResolvedValue(undefined);
  const destination = {} as AudioDestinationNode;

  const ctx = {
    state,
    currentTime: 1.0,
    sampleRate: 44100,
    destination,
    close,
    resume,
    createGain: () => {
      const node: MockGain = {
        gain: {
          value: 0.58,
          cancelScheduledValues: vi.fn(),
          setValueAtTime: vi.fn(),
          linearRampToValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      gains.push(node);
      return node;
    },
    createBiquadFilter: () => ({
      type: "lowpass",
      Q: { setValueAtTime: vi.fn() },
      frequency: {
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
      disconnect: vi.fn(),
    }),
    createBuffer: (_ch: number, len: number) => ({
      getChannelData: () => new Float32Array(len),
    }),
    createBufferSource: () => {
      const src: MockBufferSource = {
        buffer: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
      bufferSources.push(src);
      return src;
    },
    createOscillator: () => {
      const osc: MockOscillator = {
        type: "sine",
        frequency: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
      oscillators.push(osc);
      return osc;
    },
  } as unknown as AudioContext;

  return { ctx, oscillators, gains, bufferSources, close, resume };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("ScheduleOneAudio", () => {
  it("dispatches every SimEvent and disconnects transient nodes without closing shared AudioContext", () => {
    const fake = createFakeAudioContext("running");
    const audio = new ScheduleOneAudio(() => fake.ctx);

    const events: SimEvent[] = [
      { type: "ui-move" },
      { type: "ui-confirm" },
      { type: "ui-back" },
      { type: "phone-ping", sender: "Trent Sherman" },
      { type: "soil-pour", x: 0, y: 0, z: 0 },
      { type: "water-splash", x: 0, y: 0, z: 0 },
      { type: "plant-harvest", x: 0, y: 0, z: 0, count: 4 },
      { type: "strain-mixed", strainName: "Spicy Kush", isNew: true },
      { type: "strain-mixed", strainName: "Spicy Kush", isNew: false },
      { type: "packaged", packageType: "baggie", count: 1 },
      { type: "packaged", packageType: "jar", count: 1 },
      {
        type: "deal-completed",
        x: 0,
        y: 0,
        z: 0,
        cash: 60,
        curfewBonus: 12,
        effects: ["spicy"],
      },
      {
        type: "sample-accepted",
        x: 0,
        y: 0,
        z: 0,
        customerName: "Jessi Waters",
        effects: ["glowing"],
      },
      { type: "sample-rejected", customerName: "Kyle Cooley" },
      { type: "dead-drop-ready", dropName: "Motel Alley Stash" },
      { type: "dead-drop-looted", totalSeeds: 2 },
      { type: "atm-deposit", amount: 50 },
      { type: "shop-buy", itemName: "Chili Peppers", cost: 14 },
      { type: "skateboard-toggle", riding: true },
      { type: "skateboard-toggle", riding: false },
      { type: "jump", onSkateboard: true },
      { type: "jump", onSkateboard: false },
      { type: "rank-up", rankTitle: "Street Rat II" },
      { type: "police-alert", level: 1 },
      { type: "police-alert", level: 2 },
      { type: "busted", fine: 60 },
      { type: "sleep-advance", nextDay: 2 },
    ];

    audio.handleEvents(events);

    expect(fake.oscillators.length).toBeGreaterThanOrEqual(40);
    expect(fake.bufferSources.length).toBeGreaterThanOrEqual(8);

    // Verify disconnectOnEnded disconnects transient nodes
    fake.oscillators[0]?.onended?.();
    expect(fake.oscillators[0]?.disconnect).toHaveBeenCalled();
    fake.bufferSources[0]?.onended?.();
    expect(fake.bufferSources[0]?.disconnect).toHaveBeenCalled();

    audio.dispose();
    expect(fake.gains[0]?.disconnect).toHaveBeenCalled();
    expect(fake.close).not.toHaveBeenCalled();
  });

  it("switches adaptive music modes across day, curfew, wanted, and off", () => {
    vi.useFakeTimers();
    const fake = createFakeAudioContext("running");
    const audio = new ScheduleOneAudio(() => fake.ctx);

    expect(audio.getMusicMode()).toBe("off");

    const advanceSteps = (steps: number): void => {
      for (let i = 0; i < steps; i += 1) {
        (fake.ctx as { currentTime: number }).currentTime += 0.19;
        vi.advanceTimersByTime(55);
      }
    };

    audio.setMusicState(true, "morning", 0);
    expect(audio.getMusicMode()).toBe("day");
    const beforeDay = fake.oscillators.length;
    advanceSteps(10);
    expect(fake.oscillators.length).toBeGreaterThan(beforeDay + 4);

    audio.setMusicState(true, "night", 0);
    expect(audio.getMusicMode()).toBe("curfew");
    const beforeCurfew = fake.oscillators.length;
    advanceSteps(10);
    expect(fake.oscillators.length).toBeGreaterThan(beforeCurfew);

    audio.setMusicState(true, "night", 2);
    expect(audio.getMusicMode()).toBe("wanted");
    const beforeWanted = fake.oscillators.length;
    advanceSteps(8);
    expect(fake.oscillators.length).toBeGreaterThan(beforeWanted + 4);

    audio.setMusicState(false, "morning", 0);
    expect(audio.getMusicMode()).toBe("off");

    audio.dispose();
  });

  it("gates all playback when suspended, supports mute ramp anchoring, and closes owned contexts", () => {
    vi.useFakeTimers();
    const suspendedFake = createFakeAudioContext("suspended");
    const suspendedAudio = new ScheduleOneAudio(() => suspendedFake.ctx);

    suspendedAudio.unlock();
    expect(suspendedFake.resume).toHaveBeenCalled();
    suspendedAudio.playPhonePing();
    suspendedAudio.setMusicState(true, "morning", 0);
    vi.advanceTimersByTime(150);
    expect(suspendedFake.oscillators).toHaveLength(0);
    suspendedAudio.dispose();

    // Mute test + anchored gain ramp
    const runningFake = createFakeAudioContext("running");
    const mutedAudio = new ScheduleOneAudio(() => runningFake.ctx);
    mutedAudio.playUiConfirm();
    const beforeMute = runningFake.oscillators.length;
    mutedAudio.setMuted(true);
    expect(mutedAudio.isMuted()).toBe(true);
    expect(runningFake.gains[0]?.gain.cancelScheduledValues).toHaveBeenCalled();
    expect(runningFake.gains[0]?.gain.setValueAtTime).toHaveBeenCalled();
    expect(runningFake.gains[0]?.gain.linearRampToValueAtTime).toHaveBeenCalled();
    mutedAudio.playCashRegister(true);
    expect(runningFake.oscillators.length).toBe(beforeMute);
    mutedAudio.setMuted(false);
    mutedAudio.playCashRegister(true);
    expect(runningFake.oscillators.length).toBeGreaterThan(beforeMute);
    mutedAudio.dispose();

    // Owned fallback context closes on dispose
    const ownedFake = createFakeAudioContext("running");
    const origWindow = globalThis.window;
    function FakeCtor() {
      return ownedFake.ctx;
    }
    vi.stubGlobal("window", { AudioContext: FakeCtor });
    try {
      const ownedAudio = new ScheduleOneAudio();
      ownedAudio.playUiMove();
      expect(ownedFake.oscillators.length).toBeGreaterThan(0);
      ownedAudio.dispose();
      expect(ownedFake.close).toHaveBeenCalledTimes(1);
      ownedAudio.dispose();
      expect(ownedFake.close).toHaveBeenCalledTimes(1);
    } finally {
      vi.stubGlobal("window", origWindow);
    }
  });

  it("does not start idle interval timers while suspended, resyncs masterGain after mute-across-suspend, and resets scheduler on dispose (M5)", () => {
    vi.useFakeTimers();

    // 1. Calling setMusicState while suspended must NOT start a setInterval timer
    const suspendedFake = createFakeAudioContext("suspended");
    const audio = new ScheduleOneAudio(() => suspendedFake.ctx);
    audio.setMusicState(true, "morning", 0);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(250);
    expect(suspendedFake.oscillators).toHaveLength(0);

    // Transition context to running -> setMusicState starts scheduler cleanly
    (suspendedFake.ctx as { state: AudioContextState }).state = "running";
    audio.setMusicState(true, "morning", 0);
    expect(vi.getTimerCount()).toBe(1);

    // 2. Mute while running -> suspend -> unmute while suspended -> resume -> masterGain must resync back up!
    audio.setMuted(true);
    expect(vi.getTimerCount()).toBe(0);
    const masterGain = suspendedFake.gains[0];
    expect(masterGain).toBeDefined();
    masterGain?.gain.linearRampToValueAtTime.mockClear();

    (suspendedFake.ctx as { state: AudioContextState }).state = "suspended";
    audio.setMuted(false);
    // Still suspended -> no timer started and gain ramp deferred
    expect(vi.getTimerCount()).toBe(0);
    expect(masterGain?.gain.linearRampToValueAtTime).not.toHaveBeenCalled();

    // Context resumes -> next SFX call resyncs masterGain back to MASTER_GAIN_LEVEL (0.58)
    (suspendedFake.ctx as { state: AudioContextState }).state = "running";
    audio.playUiMove();
    expect(masterGain?.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0.58, expect.any(Number));

    // 3. Restart music and verify dispose stops timer and resets scheduler (releases ctx)
    audio.setMusicState(true, "morning", 0);
    expect(vi.getTimerCount()).toBe(1);
    audio.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});
