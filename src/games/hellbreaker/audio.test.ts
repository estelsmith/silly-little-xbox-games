import { afterEach, describe, expect, it, vi } from "vitest";
import { HellbreakerAudio } from "./audio.ts";
import type { SimEvent, SimSnapshot } from "./types.ts";

interface MockAudioParam {
  value: number;
  cancelScheduledValues: ReturnType<typeof vi.fn>;
  setValueAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
}

interface MockOscillator {
  type: OscillatorType;
  frequency: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  onended: (() => void) | null;
}

interface MockGain {
  gain: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockFilter {
  type: BiquadFilterType;
  Q: MockAudioParam;
  frequency: MockAudioParam;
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

interface MockPanner {
  pan: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

function makeParam(initial = 0): MockAudioParam {
  return {
    value: initial,
    cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  };
}

function createFakeAudioContext(
  initialState: AudioContextState = "running",
  options?: { withStereoPanner?: boolean; rejectResume?: boolean },
) {
  const oscillators: MockOscillator[] = [];
  const gains: MockGain[] = [];
  const filters: MockFilter[] = [];
  const bufferSources: MockBufferSource[] = [];
  const panners: MockPanner[] = [];

  const close = vi.fn().mockResolvedValue(undefined);
  const resume = options?.rejectResume
    ? vi.fn().mockRejectedValue(new Error("blocked"))
    : vi.fn().mockImplementation(() => {
        ctx.state = "running";
        return Promise.resolve();
      });

  const ctx = {
    state: initialState,
    currentTime: 2.0,
    sampleRate: 44100,
    destination: {} as AudioDestinationNode,
    close,
    resume,
    createGain: () => {
      const node: MockGain = {
        gain: makeParam(0.48),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      gains.push(node);
      return node;
    },
    createOscillator: () => {
      const node: MockOscillator = {
        type: "sine",
        frequency: makeParam(440),
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
      oscillators.push(node);
      return node;
    },
    createBiquadFilter: () => {
      const node: MockFilter = {
        type: "lowpass",
        Q: makeParam(1),
        frequency: makeParam(1000),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      filters.push(node);
      return node;
    },
    createBuffer: (_channels: number, length: number, _rate: number) => {
      const data = new Float32Array(length);
      return {
        getChannelData: () => data,
      } as unknown as AudioBuffer;
    },
    createBufferSource: () => {
      const node: MockBufferSource = {
        buffer: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
      bufferSources.push(node);
      return node;
    },
    ...(options?.withStereoPanner !== false
      ? {
          createStereoPanner: () => {
            const node: MockPanner = {
              pan: makeParam(0),
              connect: vi.fn(),
              disconnect: vi.fn(),
            };
            panners.push(node);
            return node;
          },
        }
      : {}),
  };

  return {
    ctx: ctx as unknown as AudioContext,
    raw: ctx,
    oscillators,
    gains,
    filters,
    bufferSources,
    panners,
    close,
    resume,
  };
}

function makeSnapshot(overrides?: {
  mode?: SimSnapshot["mode"];
  hp?: number;
  slowMoTimer?: number;
  enemiesRemaining?: number;
}): SimSnapshot {
  return {
    worldRevision: 1,
    mode: overrides?.mode ?? "playing",
    wave: 1,
    totalWaves: 3,
    enemiesRemaining: overrides?.enemiesRemaining ?? 3,
    enemiesKilled: 0,
    parriesCount: 0,
    score: 0,
    elapsedSec: 10,
    hitstopTimer: 0,
    slowMoTimer: overrides?.slowMoTimer ?? 0,
    timeScale: 1,
    visualClockSec: 10,
    player: {
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: 0,
      pitch: 0,
      grounded: true,
      sprinting: false,
      stridePhase: 0,
      moveSpeedNorm: 0,
      hp: overrides?.hp ?? 100,
      maxHp: 100,
      armor: 25,
      maxArmor: 50,
      shells: 14,
      maxShells: 18,
      shieldState: "ready",
      shieldHp: 150,
      maxShieldHp: 150,
      shieldRaiseProgress: 0,
      guardBreakTimer: 0,
      parryWindowTimer: 0,
      parryFlashTimer: 0,
      meleeCharges: 3,
      maxMeleeCharges: 3,
      meleeRechargeProgress: 0,
      meleeComboStep: 0,
      meleeAnimTimer: 0,
      meleeAnimDuration: 0.28,
      shotgunCooldown: 0,
      shotgunRecoil: 0,
      muzzleFlashTimer: 0,
      hitMarkerTimer: 0,
      killMarkerTimer: 0,
      damageFlashTimer: 0,
      damageDirectionRad: 0,
      cameraFovRad: 1.25,
      screenShake: 0,
      portraitMood: "neutral",
    },
    thrownShield: {
      active: false,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      spinAngle: 0,
      embeddedEnemyId: null,
      embedTimer: 0,
      recalling: false,
      traveledDist: 0,
    },
    enemies: [],
    projectiles: [],
    pickups: [],
  };
}

describe("HellbreakerAudio", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("never closes a shared AudioContext on dispose, and disconnects its master bus", () => {
    const fake = createFakeAudioContext("running");
    const audio = new HellbreakerAudio(() => fake.ctx);

    audio.unlock();
    audio.playUiConfirm();
    expect(fake.oscillators.length).toBeGreaterThan(0);

    // Trigger onended on a transient oscillator and verify clean node disconnection
    const firstOsc = fake.oscillators[0];
    expect(firstOsc?.onended).toBeTypeOf("function");
    firstOsc?.onended?.();
    expect(firstOsc?.disconnect).toHaveBeenCalledTimes(1);

    audio.dispose();
    expect(fake.close).not.toHaveBeenCalled();
    expect(fake.gains[0]?.disconnect).toHaveBeenCalled();
    // Subsequent calls after dispose are safe no-ops
    const oscCount = fake.oscillators.length;
    audio.playUiMove();
    audio.dispose();
    expect(fake.oscillators.length).toBe(oscCount);
  });

  it("closes an owned fallback window.AudioContext on dispose", () => {
    const fake = createFakeAudioContext("running");
    function FallbackAudioContext() {
      return fake.ctx;
    }
    vi.stubGlobal("window", { AudioContext: FallbackAudioContext });

    const audio = new HellbreakerAudio();
    audio.unlock();
    audio.playUiMove();
    expect(fake.oscillators.length).toBe(1);

    audio.dispose();
    expect(fake.close).toHaveBeenCalledTimes(1);
  });

  it("skips all scheduling while suspended and resumes cleanly on unlock", () => {
    const fake = createFakeAudioContext("suspended", { rejectResume: true });
    const audio = new HellbreakerAudio(() => fake.ctx);

    audio.playUiMove();
    audio.playUiConfirm();
    audio.playUiCancel();
    audio.handleEvents([{ kind: "shotgun-dry" }]);
    audio.setCombatActive(true);
    audio.update(0.016, makeSnapshot());
    expect(fake.oscillators.length).toBe(0);
    expect(fake.bufferSources.length).toBe(0);

    // Calling unlock attempts resume and catches rejection cleanly
    audio.unlock();
    expect(fake.resume).toHaveBeenCalledTimes(1);
    audio.dispose();
  });

  it("respects mute, suspended flag, and document visibilitychange", () => {
    const listeners = new Map<string, () => void>();
    const fakeDoc = {
      hidden: false,
      visibilityState: "visible",
      addEventListener: vi.fn((type: string, fn: () => void) => {
        listeners.set(type, fn);
      }),
      removeEventListener: vi.fn((type: string) => {
        listeners.delete(type);
      }),
    };
    vi.stubGlobal("document", fakeDoc);

    const fake = createFakeAudioContext("running");
    const audio = new HellbreakerAudio(() => fake.ctx);
    audio.unlock();

    // Muted blocks playback
    audio.setMuted(true);
    expect(audio.isMuted()).toBe(true);
    audio.playUiMove();
    expect(fake.oscillators.length).toBe(0);
    audio.setMuted(false);

    // Suspended blocks playback
    audio.setSuspended(true);
    audio.playUiCancel();
    expect(fake.oscillators.length).toBe(0);
    audio.setSuspended(false);

    // Tab hidden silences & anchors linearRampToValueAtTime with cancelScheduledValues + setValueAtTime
    fakeDoc.hidden = true;
    fakeDoc.visibilityState = "hidden";
    listeners.get("visibilitychange")?.();
    const masterParam = fake.gains[0]?.gain;
    expect(masterParam?.cancelScheduledValues).toHaveBeenCalled();
    expect(masterParam?.setValueAtTime).toHaveBeenCalled();
    expect(masterParam?.linearRampToValueAtTime).toHaveBeenCalled();

    audio.playUiMove();
    expect(fake.oscillators.length).toBe(0);

    // Visible again restores playback
    fakeDoc.hidden = false;
    fakeDoc.visibilityState = "visible";
    listeners.get("visibilitychange")?.();
    audio.playUiMove();
    expect(fake.oscillators.length).toBe(1);

    audio.dispose();
    expect(fakeDoc.removeEventListener).toHaveBeenCalledTimes(1);
  });

  it("synthesizes every SimEvent kind cleanly, supports spatial pan, and enforces per-cue cooldowns", () => {
    const fake = createFakeAudioContext("running", { withStereoPanner: true });
    const audio = new HellbreakerAudio(() => fake.ctx);
    const pos = { x: 0, y: 1, z: -5 };

    const allEvents: SimEvent[] = [
      { kind: "shotgun-fire", origin: pos, target: pos, hit: true },
      { kind: "shotgun-dry" },
      { kind: "shield-raise" },
      { kind: "shield-block", absorbed: 18, guardBroken: true },
      { kind: "shield-parry", position: pos, reflected: true },
      { kind: "shield-throw", origin: pos },
      { kind: "shield-embed", position: pos },
      { kind: "shield-catch" },
      { kind: "melee-swing", comboStep: 1, hit: false, position: pos },
      { kind: "player-jump" },
      { kind: "player-land", heavy: true, position: pos },
      { kind: "player-footstep", sprinting: true },
      { kind: "player-damage", amount: 16, angleRad: 0.4 },
      { kind: "enemy-telegraph-green", position: pos, pan: -0.65 },
      {
        kind: "enemy-hit",
        position: pos,
        enemyKind: "imp-stalker",
        killed: false,
        burningKill: false,
      },
      {
        kind: "enemy-hit",
        position: pos,
        enemyKind: "hell-knight",
        killed: true,
        burningKill: true,
      },
      { kind: "pickup-collected", pickupKind: "health", amount: 25 },
      { kind: "pickup-collected", pickupKind: "armor", amount: 12 },
      { kind: "pickup-collected", pickupKind: "shells", amount: 3 },
      { kind: "wave-started", wave: 2 },
      { kind: "run-victory" },
      { kind: "run-defeat" },
    ];

    audio.handleEvents(allEvents);
    expect(fake.oscillators.length).toBeGreaterThan(25);
    expect(fake.bufferSources.length).toBeGreaterThan(8);
    expect(fake.panners.length).toBeGreaterThan(0);

    // Cooldown deduplicates immediate repeat of shotgun-fire at identical currentTime
    const countBefore = fake.oscillators.length;
    audio.handleEvents([{ kind: "shotgun-fire", origin: pos, target: pos, hit: false }]);
    expect(fake.oscillators.length).toBe(countBefore);

    // Advancing currentTime allows subsequent variants (comboStep 3 hit, non-heavy land, non-sprinting step)
    fake.raw.currentTime += 0.5;
    audio.handleEvents([
      { kind: "melee-swing", comboStep: 3, hit: true, position: pos },
      { kind: "player-land", heavy: false, position: pos },
      { kind: "player-footstep", sprinting: false },
    ]);
    expect(fake.oscillators.length).toBeGreaterThan(countBefore);

    audio.dispose();
  });

  it("falls back cleanly when createStereoPanner is unavailable and modulates F# minor combat drone", () => {
    const fake = createFakeAudioContext("running", { withStereoPanner: false });
    const audio = new HellbreakerAudio(() => fake.ctx);

    // Spatial event still works without StereoPannerNode
    audio.handleEvents([
      { kind: "enemy-telegraph-green", position: { x: 2, y: 1, z: -4 }, pan: 0.8 },
    ]);
    expect(fake.oscillators.length).toBe(2);

    // Combat drone starts lazily during active combat and responds to slow-mo & critical HP
    audio.setCombatActive(true);
    audio.update(0.016, makeSnapshot({ mode: "playing", hp: 100, enemiesRemaining: 5 }));
    expect(fake.oscillators.length).toBe(4); // +2 drone oscillators (F#1 + F#2)

    fake.raw.currentTime += 0.2;
    audio.update(0.016, makeSnapshot({ mode: "playing", hp: 100, slowMoTimer: 0.15 }));
    fake.raw.currentTime += 0.2;
    audio.update(0.05, makeSnapshot({ mode: "playing", hp: 20, enemiesRemaining: 2 }));

    // Exiting combat ramps drone back down cleanly
    fake.raw.currentTime += 0.2;
    audio.setCombatActive(false);
    audio.update(0.016, makeSnapshot({ mode: "paused" }));

    audio.dispose();
    // Both drone oscillators stopped & disconnected
    const droneOsc1 = fake.oscillators[2];
    const droneOsc2 = fake.oscillators[3];
    expect(droneOsc1?.stop).toHaveBeenCalled();
    expect(droneOsc2?.stop).toHaveBeenCalled();
    expect(droneOsc1?.disconnect).toHaveBeenCalled();
    expect(droneOsc2?.disconnect).toHaveBeenCalled();
  });

  it("reconciles masterGain back above 0 after tab hide/return across suspended AudioContext", async () => {
    const listeners = new Map<string, () => void>();
    const fakeDoc = {
      hidden: false,
      visibilityState: "visible",
      addEventListener: vi.fn((type: string, fn: () => void) => {
        listeners.set(type, fn);
      }),
      removeEventListener: vi.fn((type: string) => {
        listeners.delete(type);
      }),
    };
    vi.stubGlobal("document", fakeDoc);

    const fake = createFakeAudioContext("running");
    const audio = new HellbreakerAudio(() => fake.ctx);
    audio.unlock();
    audio.setCombatActive(true);
    audio.update(0.016, makeSnapshot({ mode: "playing" }));

    const masterParam = fake.gains[0]?.gain;
    expect(masterParam).toBeDefined();

    // 1. Tab hides while ctx is still running -> masterGain ramps down to 0
    fakeDoc.hidden = true;
    fakeDoc.visibilityState = "hidden";
    listeners.get("visibilitychange")?.();
    expect(masterParam?.linearRampToValueAtTime).toHaveBeenLastCalledWith(
      0,
      fake.raw.currentTime + 0.04,
    );
    if (masterParam) {
      masterParam.value = 0;
    }

    // 2. Host suspends AudioContext asynchronously, then tab becomes visible while still suspended
    fake.raw.state = "suspended";
    const rampsBeforeReturn = masterParam?.linearRampToValueAtTime.mock.calls.length ?? 0;
    fakeDoc.hidden = false;
    fakeDoc.visibilityState = "visible";
    listeners.get("visibilitychange")?.();
    // No AudioParam mutations while context is suspended
    expect(masterParam?.linearRampToValueAtTime.mock.calls.length).toBe(rampsBeforeReturn);

    // 3. Context becomes running again; update() anchors & reconciles masterGain back above 0
    fake.raw.state = "running";
    fake.raw.currentTime += 0.25;
    audio.update(0.016, makeSnapshot({ mode: "playing" }));

    expect(masterParam?.cancelScheduledValues).toHaveBeenLastCalledWith(fake.raw.currentTime);
    expect(masterParam?.setValueAtTime).toHaveBeenLastCalledWith(0, fake.raw.currentTime);
    const lastRampArgs = masterParam?.linearRampToValueAtTime.mock.calls.at(-1);
    expect(lastRampArgs?.[0]).toBeGreaterThan(0);
    expect(lastRampArgs?.[1]).toBeCloseTo(fake.raw.currentTime + 0.04, 5);

    // Subsequent update does not redundantly re-ramp masterGain
    const rampsAfterReconcile = masterParam?.linearRampToValueAtTime.mock.calls.length ?? 0;
    fake.raw.currentTime += 0.016;
    audio.update(0.016, makeSnapshot({ mode: "playing" }));
    expect(masterParam?.linearRampToValueAtTime.mock.calls.length).toBe(rampsAfterReconcile);

    // 4. Async unlock() resume also reconciles masterGain & drone immediately on resolution
    fakeDoc.hidden = true;
    fakeDoc.visibilityState = "hidden";
    listeners.get("visibilitychange")?.();
    if (masterParam) masterParam.value = 0;
    fake.raw.state = "suspended";
    fakeDoc.hidden = false;
    fakeDoc.visibilityState = "visible";
    listeners.get("visibilitychange")?.();

    fake.raw.currentTime += 0.2;
    audio.unlock();
    await Promise.resolve();
    const lastUnlockRamp = masterParam?.linearRampToValueAtTime.mock.calls.at(-1);
    expect(lastUnlockRamp?.[0]).toBeGreaterThan(0);
    expect(lastUnlockRamp?.[1]).toBeCloseTo(fake.raw.currentTime + 0.04, 5);

    audio.dispose();
  });
});
