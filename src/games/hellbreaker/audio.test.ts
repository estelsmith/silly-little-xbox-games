import { afterEach, describe, expect, it, vi } from "vitest";
import { HellbreakerAudio } from "./audio.ts";
import { BRAZIER_PLACEMENTS, DEFAULT_DIFFICULTY_SLIDERS } from "./constants.ts";
import type { ShieldState, SimEvent, SimSnapshot } from "./types.ts";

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

interface MockCompressor {
  threshold: MockAudioParam;
  knee: MockAudioParam;
  ratio: MockAudioParam;
  attack: MockAudioParam;
  release: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockConvolver {
  buffer: AudioBuffer | null;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface MockBufferSource {
  buffer: AudioBuffer | null;
  loop: boolean;
  playbackRate: MockAudioParam;
  detune: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  onended: ((ev: Event) => void) | null;
}

interface MockPanner {
  pan: MockAudioParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

function makeParam(initial = 0): MockAudioParam {
  const param: MockAudioParam = {
    value: initial,
    cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn((v: number) => {
      param.value = v;
    }),
    linearRampToValueAtTime: vi.fn((v: number) => {
      param.value = v;
    }),
    exponentialRampToValueAtTime: vi.fn((v: number) => {
      param.value = v;
    }),
  };
  return param;
}

function createFakeAudioBuffer(duration = 1.0): AudioBuffer {
  const data = new Float32Array(256);
  return {
    duration,
    length: 256,
    numberOfChannels: 2,
    sampleRate: 44100,
    getChannelData: () => data,
  } as unknown as AudioBuffer;
}

function createFakeAudioContext(
  initialState: AudioContextState = "running",
  options?: { withStereoPanner?: boolean; rejectResume?: boolean },
) {
  const oscillators: MockOscillator[] = [];
  const gains: MockGain[] = [];
  const filters: MockFilter[] = [];
  const compressors: MockCompressor[] = [];
  const convolvers: MockConvolver[] = [];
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
        gain: makeParam(1),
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
    createDynamicsCompressor: () => {
      const node: MockCompressor = {
        threshold: makeParam(-12),
        knee: makeParam(18),
        ratio: makeParam(4),
        attack: makeParam(0.003),
        release: makeParam(0.18),
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      compressors.push(node);
      return node;
    },
    createConvolver: () => {
      const node: MockConvolver = {
        buffer: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
      };
      convolvers.push(node);
      return node;
    },
    createBuffer: (_channels: number, length: number, _rate: number) => {
      const data = new Float32Array(length);
      return {
        duration: length / 44100,
        length,
        numberOfChannels: 2,
        sampleRate: 44100,
        getChannelData: () => data,
      } as unknown as AudioBuffer;
    },
    createBufferSource: () => {
      const node: MockBufferSource = {
        buffer: null,
        loop: false,
        playbackRate: makeParam(1),
        detune: makeParam(0),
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
    compressors,
    convolvers,
    bufferSources,
    panners,
    close,
    resume,
  };
}

function makeSnapshot(overrides?: {
  mode?: SimSnapshot["mode"];
  simMode?: SimSnapshot["simMode"];
  hp?: number;
  slowMoTimer?: number;
  weaponWheelOpen?: boolean;
  bossActive?: boolean;
  atlanActive?: boolean;
  shieldState?: ShieldState;
  playerX?: number;
  playerZ?: number;
}): SimSnapshot {
  return {
    worldRevision: 1,
    mode: overrides?.mode ?? "playing",
    simMode: overrides?.simMode ?? "infantry",
    biomeMood: "siege-rain",
    activeZone: overrides?.atlanActive ? "warfront" : "viaduct",
    zoneGate1Open: false,
    zoneGate2Open: false,
    zoneGate1Breachable: false,
    wave: 1,
    totalWaves: 5,
    enemiesRemaining: 3,
    enemiesKilled: 0,
    parriesCount: 0,
    gloryStrikesCount: 0,
    score: 0,
    elapsedSec: 10,
    hitstopTimer: 0,
    slowMoTimer: overrides?.slowMoTimer ?? 0,
    timeScale: 1,
    visualClockSec: 10,
    weaponWheelOpen: overrides?.weaponWheelOpen ?? false,
    shrineAvailable: false,
    shrineNearPlayer: false,
    purchasedUpgrades: [],
    currencies: {
      gold: 0,
      rubies: 0,
      wraithstones: 0,
      essenceCount: 0,
      lifeSigils: 1,
      maxLifeSigils: 3,
    },
    sliders: DEFAULT_DIFFICULTY_SLIDERS,
    boss: {
      active: overrides?.bossActive ?? false,
      enemyId: overrides?.bossActive ? 99 : null,
      name: "VAGARY CHAMPION",
      hp: 800,
      maxHp: 800,
      stagger: 0,
      maxStagger: 100,
      phase: 1,
      isTitan: false,
    },
    atlan: {
      active: overrides?.atlanActive ?? false,
      hullHp: 1000,
      maxHullHp: 1000,
      specialCharge: 0,
      maxSpecialCharge: 100,
      comboStep: 0,
      punchAnimTimer: 0,
      dodgeWindowTimer: 0,
      dodgeCooldown: 0,
      stompCooldown: 0,
      finisherReady: false,
      titanId: null,
    },
    activeWaypoint: null,
    brokenObstacleIds: [],
    player: {
      x: overrides?.playerX ?? 0,
      y: 0,
      z: overrides?.playerZ ?? 0,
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
      ammo: {
        shells: 14,
        maxShells: 18,
        spikes: 30,
        maxSpikes: 40,
        cells: 50,
        maxCells: 60,
        cores: 10,
        maxCores: 12,
        bfcBolts: 1,
        maxBfcBolts: 2,
      },
      equippedWeapon: "combat-shotgun",
      previousWeapon: "super-shotgun",
      weaponSwapTimer: 0,
      weaponSwapDuration: 0.34,
      weaponCooldown: 0,
      weaponRecoil: 0,
      acceleratorHeat: 0,
      chainshotCharge: 0,
      chainshotParryCharged: false,
      impalerEmpowered: false,
      equippedMelee: "gauntlet",
      unlockedMelees: ["gauntlet"],
      equippedRune: "ground-fissure",
      runeCooldownTimer: 0,
      autoTurretTimer: 0,
      shieldState: overrides?.shieldState ?? "ready",
      shieldHp: 150,
      maxShieldHp: 150,
      shieldRaiseProgress: 0,
      guardBreakTimer: 0,
      parryWindowTimer: 0,
      parryFlashTimer: 0,
      shieldCharge: {
        active: false,
        timer: 0,
        maxDuration: 0.65,
        targetEnemyId: null,
        dirX: 0,
        dirZ: -1,
        cooldown: 0,
      },
      meleeCharges: 3,
      maxMeleeCharges: 3,
      meleeRechargeProgress: 0,
      meleeComboStep: 0,
      meleeAnimTimer: 0,
      meleeAnimDuration: 0.28,
      gloryStrikeTimer: 0,
      gloryStrikeTargetId: null,
      gloryLockTargetId: null,
      invulnTimer: 0,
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
    hazards: [],
  };
}

function buildAllSimEvents(): SimEvent[] {
  const pos = { x: 2, y: 1, z: -5 };
  return [
    {
      kind: "weapon-fire",
      weaponId: "combat-shotgun",
      origin: pos,
      target: pos,
      hit: true,
      headshot: false,
      charged: false,
    },
    {
      kind: "weapon-fire",
      weaponId: "super-shotgun",
      origin: pos,
      target: pos,
      hit: true,
      headshot: false,
      charged: false,
    },
    {
      kind: "weapon-fire",
      weaponId: "shredder",
      origin: pos,
      target: pos,
      hit: true,
      headshot: false,
      charged: false,
    },
    {
      kind: "weapon-fire",
      weaponId: "impaler",
      origin: pos,
      target: pos,
      hit: true,
      headshot: true,
      charged: true,
    },
    {
      kind: "weapon-fire",
      weaponId: "accelerator",
      origin: pos,
      target: pos,
      hit: true,
      headshot: false,
      charged: false,
    },
    {
      kind: "weapon-fire",
      weaponId: "cycler",
      origin: pos,
      target: pos,
      hit: true,
      headshot: false,
      charged: false,
    },
    {
      kind: "weapon-fire",
      weaponId: "chainshot",
      origin: pos,
      target: pos,
      hit: true,
      headshot: false,
      charged: true,
    },
    {
      kind: "weapon-fire",
      weaponId: "bfc",
      origin: pos,
      target: pos,
      hit: true,
      headshot: false,
      charged: false,
    },
    { kind: "weapon-dry", weaponId: "combat-shotgun" },
    { kind: "shield-raise" },
    { kind: "shield-block", absorbed: 24, guardBroken: true },
    { kind: "shield-parry", position: pos, reflected: true, heavy: true },
    { kind: "shield-throw", origin: pos },
    { kind: "shield-embed", position: pos },
    { kind: "shield-catch" },
    { kind: "shield-charge-start", origin: pos },
    { kind: "shield-charge-impact", position: pos, brokeBarricade: true },
    { kind: "barricade-shatter", obstacleId: "barricade-n", position: pos },
    { kind: "gate-breached", gate: 1, position: pos },
    { kind: "gate-breached", gate: 2, position: pos },
    { kind: "melee-swing", meleeId: "gauntlet", comboStep: 1, hit: false, position: pos },
    { kind: "melee-swing", meleeId: "flail", comboStep: 2, hit: true, position: pos },
    { kind: "melee-swing", meleeId: "dreadmace", comboStep: 3, hit: true, position: pos },
    { kind: "glory-strike", position: pos, enemyKind: "hell-knight" },
    { kind: "armor-superheated", position: pos },
    { kind: "armor-shatter", position: pos, pan: -0.65 },
    { kind: "plasma-overload", position: pos, pan: 0.72 },
    { kind: "pincushion-detonate", position: pos, spikes: 4 },
    { kind: "shield-rune-proc", runeId: "heaven-splitter", origin: pos, target: pos },
    { kind: "shield-rune-proc", runeId: "holy-swarm", origin: pos, target: pos },
    { kind: "morale-shield-broken", position: pos },
    { kind: "boss-phase-shift", phase: 2, position: pos },
    { kind: "acid-pool-spawn", position: pos },
    { kind: "life-sigil-revive", position: pos, remaining: 1 },
    { kind: "shrine-upgrade", upgradeId: "shotgun-blast" },
    { kind: "player-jump" },
    { kind: "player-mantle", position: pos },
    { kind: "player-land", heavy: true, position: pos },
    { kind: "player-footstep", sprinting: true },
    { kind: "player-damage", amount: 18, angleRad: 0.4 },
    { kind: "enemy-telegraph-green", position: pos, pan: -0.95 },
    { kind: "enemy-roar", enemyKind: "imp-stalker", position: pos, pan: -0.5 },
    { kind: "enemy-roar", enemyKind: "hell-knight", position: pos, pan: 0.4 },
    { kind: "enemy-roar", enemyKind: "vagary-champion", position: pos, pan: 0.2 },
    { kind: "enemy-fireball", position: pos, pan: 0.6 },
    {
      kind: "enemy-hit",
      position: pos,
      enemyKind: "imp-stalker",
      killed: false,
      burningKill: false,
      pan: -0.3,
    },
    {
      kind: "enemy-hit",
      position: pos,
      enemyKind: "hell-knight",
      killed: true,
      burningKill: true,
      pan: 0.5,
    },
    { kind: "pickup-collected", pickupKind: "health", amount: 25 },
    { kind: "pickup-collected", pickupKind: "armor", amount: 15 },
    { kind: "pickup-collected", pickupKind: "demonic-essence", amount: 1 },
    { kind: "pickup-collected", pickupKind: "shells", amount: 4 },
    { kind: "pickup-collected", pickupKind: "universal-ammo", amount: 1 },
    { kind: "pickup-collected", pickupKind: "gold", amount: 25 },
    { kind: "pickup-collected", pickupKind: "ruby", amount: 1 },
    { kind: "pickup-collected", pickupKind: "wraithstone", amount: 1 },
    { kind: "atlan-punch", comboStep: 3, hit: true, position: pos },
    { kind: "atlan-perfect-dodge", position: pos },
    { kind: "atlan-stomp", position: pos },
    { kind: "atlan-finisher", position: pos },
    { kind: "wave-started", wave: 1, isBossWave: false, isAtlanWave: false },
    { kind: "wave-started", wave: 4, isBossWave: true, isAtlanWave: false },
    { kind: "wave-started", wave: 5, isBossWave: false, isAtlanWave: true },
    { kind: "run-victory" },
    { kind: "run-defeat" },
  ];
}

async function flushMicrotasks(rounds = 8): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
}

describe("HellbreakerAudio", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("preloads SoundBank clips, wires gothic hall IR reverb, and routes all 49 audio cues & 4 music states", async () => {
    const fake = createFakeAudioContext("running");
    const loadedUrls: string[] = [];
    const loader = vi.fn((url: string) => {
      loadedUrls.push(url);
      return Promise.resolve(createFakeAudioBuffer(url.includes("music-") ? 22.0 : 0.45));
    });

    const audio = new HellbreakerAudio(() => fake.ctx, { loader });
    audio.unlock();
    await flushMicrotasks(20);

    // All 49 canonical clips decoded & IR wired into convolver
    expect(loadedUrls.length).toBe(49);
    expect(fake.convolvers.length).toBe(1);
    expect(fake.convolvers[0]?.buffer).not.toBeNull();
    expect(fake.compressors.length).toBe(1);

    // UI cues play via SoundBank buffer sources (zero procedural oscillators);
    // first running interaction also auto-starts the queued "title" music track.
    const beforeUi = fake.bufferSources.length;
    audio.playUiMove();
    audio.playUiConfirm();
    audio.playUiCancel();
    const newSources = fake.bufferSources.slice(beforeUi);
    expect(newSources.filter((s) => s.loop).length).toBe(1);
    expect(newSources.filter((s) => !s.loop).length).toBe(3);
    expect(fake.oscillators.length).toBe(0);

    // All 4 adaptive music states + none crossfade via setMusicState & update()
    audio.setMusicState("title");
    audio.setMusicState("combat");
    audio.setMusicState("boss");
    audio.setMusicState("atlan");
    audio.setMusicState("none", 0.5);
    audio.setCombatActive(true);
    audio.setCombatActive(false);

    // Update drives music state transitions + master lowpass during slow-mo/weapon-wheel
    audio.update(0.016, makeSnapshot({ mode: "title" }));
    audio.update(0.016, makeSnapshot({ mode: "playing", slowMoTimer: 0.2 }));
    audio.update(0.016, makeSnapshot({ mode: "playing", bossActive: true, weaponWheelOpen: true }));
    audio.update(0.016, makeSnapshot({ mode: "playing", simMode: "atlan", atlanActive: true }));
    audio.update(0.016, makeSnapshot({ mode: "victory" }));

    // Shield Saw rev loop modulates playbackRate (0.95..1.32) & lowpassHz (3200..9000)
    const states: readonly ShieldState[] = [
      "raising",
      "blocking",
      "charging",
      "thrown",
      "recalling",
      "embedded",
      "guard-broken",
      "ready",
    ];
    for (const s of states) {
      audio.syncShieldSawLoop(s, true);
    }
    audio.syncShieldSawLoop("blocking", false);

    // Ambience + brazier proximity (close to first brazier vs far away)
    const firstBrazier = BRAZIER_PLACEMENTS[0];
    expect(firstBrazier).toBeDefined();
    if (firstBrazier) {
      audio.syncAmbience(firstBrazier.x, firstBrazier.z, false);
      audio.syncAmbience(firstBrazier.x, firstBrazier.z, true);
    }
    audio.syncAmbience(0, 0, true); // > 14m from corners -> ember loop fades out

    // Play every SimEvent via handleEvents + playSimEvent (advancing time to test all branches)
    const events = buildAllSimEvents();
    for (const ev of events) {
      fake.raw.currentTime += 0.6;
      audio.playSimEvent(ev);
    }
    // Also exercise non-heavy land, non-sprinting footstep, and non-charged impaler/chainshot
    fake.raw.currentTime += 0.6;
    audio.handleEvents([
      { kind: "player-land", heavy: false, position: { x: 0, y: 0, z: 0 } },
      { kind: "player-footstep", sprinting: false },
      {
        kind: "weapon-fire",
        weaponId: "impaler",
        origin: { x: 0, y: 0, z: 0 },
        target: { x: 0, y: 0, z: -5 },
        hit: false,
        headshot: false,
        charged: false,
      },
      {
        kind: "weapon-fire",
        weaponId: "chainshot",
        origin: { x: 0, y: 0, z: 0 },
        target: { x: 0, y: 0, z: -5 },
        hit: false,
        headshot: false,
        charged: false,
      },
      { kind: "shield-block", absorbed: 10, guardBroken: false },
      { kind: "shield-parry", position: { x: 0, y: 0, z: 0 }, reflected: false, heavy: false },
      { kind: "shield-charge-impact", position: { x: 0, y: 0, z: 0 }, brokeBarricade: false },
      {
        kind: "melee-swing",
        meleeId: "dreadmace",
        comboStep: 1,
        hit: false,
        position: { x: 0, y: 0, z: 0 },
      },
      {
        kind: "melee-swing",
        meleeId: "flail",
        comboStep: 1,
        hit: false,
        position: { x: 0, y: 0, z: 0 },
      },
      { kind: "atlan-punch", comboStep: 1, hit: false, position: { x: 0, y: 0, z: 0 } },
    ]);

    expect(fake.bufferSources.length).toBeGreaterThan(45);
    // Pan clamped strictly within [-0.8, +0.8]
    expect(fake.panners.length).toBeGreaterThan(0);
    for (const panner of fake.panners) {
      expect(Math.abs(panner.pan.value)).toBeLessThanOrEqual(0.8001);
    }

    // Never closes shared AudioContext on dispose
    audio.dispose();
    expect(fake.close).not.toHaveBeenCalled();

    // Post-dispose calls are safe no-ops
    const countAfterDispose = fake.bufferSources.length;
    audio.playUiMove();
    audio.handleEvents([{ kind: "player-jump" }]);
    audio.dispose();
    expect(fake.bufferSources.length).toBe(countAfterDispose);
  });

  it("enforces strict duckMusic=0 on rapid-fire weapons and footsteps while ducking on parry slow-mo", async () => {
    const fake = createFakeAudioContext("running");
    const loader = vi.fn(() => Promise.resolve(createFakeAudioBuffer(0.4)));
    const audio = new HellbreakerAudio(() => fake.ctx, { loader });
    audio.unlock();
    await flushMicrotasks(20);

    // SoundBank creates: [0] masterBus, [1] sfxBus, [2] ambienceBus, [3] musicDuckGain, [4] musicBus, [5] reverbSend, [6] reverbWetGain, [7] fallbackGain
    const musicDuckGain = fake.gains[3];
    expect(musicDuckGain).toBeDefined();
    const duckRampsBefore = musicDuckGain?.gain.linearRampToValueAtTime.mock.calls.length ?? 0;

    const pos = { x: 0, y: 1, z: -4 };
    audio.handleEvents([
      {
        kind: "weapon-fire",
        weaponId: "combat-shotgun",
        origin: pos,
        target: pos,
        hit: true,
        headshot: false,
        charged: false,
      },
      {
        kind: "weapon-fire",
        weaponId: "shredder",
        origin: pos,
        target: pos,
        hit: true,
        headshot: false,
        charged: false,
      },
      {
        kind: "weapon-fire",
        weaponId: "accelerator",
        origin: pos,
        target: pos,
        hit: true,
        headshot: false,
        charged: false,
      },
      {
        kind: "weapon-fire",
        weaponId: "cycler",
        origin: pos,
        target: pos,
        hit: true,
        headshot: false,
        charged: false,
      },
      {
        kind: "weapon-fire",
        weaponId: "impaler",
        origin: pos,
        target: pos,
        hit: true,
        headshot: false,
        charged: false,
      },
      {
        kind: "weapon-fire",
        weaponId: "chainshot",
        origin: pos,
        target: pos,
        hit: true,
        headshot: false,
        charged: false,
      },
      { kind: "player-footstep", sprinting: true },
    ]);
    audio.playUiMove();
    expect(musicDuckGain?.gain.linearRampToValueAtTime.mock.calls.length).toBe(duckRampsBefore);

    // Signature parry slow-mo DOES duck music
    audio.playSimEvent({ kind: "shield-parry", position: pos, reflected: true, heavy: true });
    expect(musicDuckGain?.gain.linearRampToValueAtTime.mock.calls.length).toBeGreaterThan(
      duckRampsBefore,
    );

    audio.dispose();
  });

  it("uses compact procedural fallback cleanly while buffers are unavailable (headless/preload)", () => {
    const fake = createFakeAudioContext("running", { withStereoPanner: true });
    const nullLoader = vi.fn(() => Promise.resolve(null));
    const audio = new HellbreakerAudio(() => fake.ctx, { loader: nullLoader });

    audio.playUiMove();
    audio.playUiConfirm();
    audio.playUiCancel();
    expect(fake.oscillators.length).toBeGreaterThan(0);

    // Trigger onended on a fallback oscillator to confirm zero-leak disconnection
    const firstOsc = fake.oscillators[0];
    expect(firstOsc?.onended).toBeTypeOf("function");
    firstOsc?.onended?.();
    expect(firstOsc?.disconnect).toHaveBeenCalledTimes(1);

    // Exercise every SimEvent through the procedural fallback
    const events = buildAllSimEvents();
    for (const ev of events) {
      fake.raw.currentTime += 0.5;
      audio.playSimEvent(ev);
    }
    expect(fake.oscillators.length).toBeGreaterThan(30);
    expect(fake.panners.length).toBeGreaterThan(0);

    // Cooldown deduplicates immediate repeat at identical currentTime
    const oscBefore = fake.oscillators.length;
    audio.handleEvents([
      {
        kind: "weapon-fire",
        weaponId: "combat-shotgun",
        origin: { x: 0, y: 0, z: 0 },
        target: { x: 0, y: 0, z: -5 },
        hit: false,
        headshot: false,
        charged: false,
      },
      {
        kind: "weapon-fire",
        weaponId: "combat-shotgun",
        origin: { x: 0, y: 0, z: 0 },
        target: { x: 0, y: 0, z: -5 },
        hit: false,
        headshot: false,
        charged: false,
      },
    ]);
    expect(fake.oscillators.length).toBe(oscBefore + 1);

    audio.dispose();
    expect(fake.close).not.toHaveBeenCalled();
  });

  it("closes an owned fallback window.AudioContext on dispose and handles missing StereoPanner", () => {
    const fake = createFakeAudioContext("running", { withStereoPanner: false });
    function FallbackAudioContext() {
      return fake.ctx;
    }
    vi.stubGlobal("window", { AudioContext: FallbackAudioContext });

    const audio = new HellbreakerAudio(undefined, { loader: () => Promise.resolve(null) });
    audio.unlock();
    audio.playUiMove();
    audio.playSimEvent({
      kind: "enemy-telegraph-green",
      position: { x: 3, y: 1, z: -4 },
      pan: 0.75,
    });
    expect(fake.oscillators.length).toBe(3);

    audio.dispose();
    expect(fake.close).toHaveBeenCalledTimes(1);
  });

  it("skips all scheduling while AudioContext is suspended and handles rejected resume cleanly", () => {
    const fake = createFakeAudioContext("suspended", { rejectResume: true });
    const audio = new HellbreakerAudio(() => fake.ctx, { loader: () => Promise.resolve(null) });

    audio.playUiMove();
    audio.playUiConfirm();
    audio.playUiCancel();
    audio.handleEvents([{ kind: "weapon-dry", weaponId: "combat-shotgun" }]);
    audio.syncShieldSawLoop("blocking", true);
    audio.syncAmbience(0, 0, true);
    audio.update(0.016, makeSnapshot());
    expect(fake.oscillators.length).toBe(0);
    expect(fake.bufferSources.length).toBe(0);

    audio.unlock();
    expect(fake.resume).toHaveBeenCalledTimes(1);
    audio.dispose();
  });

  it("respects mute, suspended flag, and document visibilitychange across suspended AudioContext", async () => {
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
    const audio = new HellbreakerAudio(() => fake.ctx, { loader: () => Promise.resolve(null) });
    audio.unlock();

    // Mute blocks playback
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

    // Tab hidden ramps master bus down to 0
    const bankMasterGain = fake.gains[0]?.gain;
    expect(bankMasterGain).toBeDefined();
    fakeDoc.hidden = true;
    fakeDoc.visibilityState = "hidden";
    listeners.get("visibilitychange")?.();
    expect(bankMasterGain?.linearRampToValueAtTime).toHaveBeenLastCalledWith(
      0,
      fake.raw.currentTime + 0.04,
    );

    // Context suspends while hidden, then tab returns while still suspended -> zero ramps while suspended
    fake.raw.state = "suspended";
    const rampsBeforeReturn = bankMasterGain?.linearRampToValueAtTime.mock.calls.length ?? 0;
    fakeDoc.hidden = false;
    fakeDoc.visibilityState = "visible";
    listeners.get("visibilitychange")?.();
    expect(bankMasterGain?.linearRampToValueAtTime.mock.calls.length).toBe(rampsBeforeReturn);

    // Context becomes running again; update() reconciles master gain back above 0
    fake.raw.state = "running";
    fake.raw.currentTime += 0.25;
    audio.update(0.016, makeSnapshot({ mode: "playing" }));
    const lastRampArgs = bankMasterGain?.linearRampToValueAtTime.mock.calls.at(-1);
    expect(lastRampArgs?.[0]).toBeGreaterThan(0);

    // Subsequent update does not redundantly re-ramp masterGain
    const rampsAfterReconcile = bankMasterGain?.linearRampToValueAtTime.mock.calls.length ?? 0;
    fake.raw.currentTime += 0.016;
    audio.update(0.016, makeSnapshot({ mode: "playing" }));
    expect(bankMasterGain?.linearRampToValueAtTime.mock.calls.length).toBe(rampsAfterReconcile);

    // Async unlock() resume also reconciles immediately
    fakeDoc.hidden = true;
    fakeDoc.visibilityState = "hidden";
    listeners.get("visibilitychange")?.();
    fake.raw.state = "suspended";
    fakeDoc.hidden = false;
    fakeDoc.visibilityState = "visible";
    listeners.get("visibilitychange")?.();
    fake.raw.currentTime += 0.2;
    audio.unlock();
    await flushMicrotasks(4);
    expect(bankMasterGain?.linearRampToValueAtTime.mock.calls.at(-1)?.[0]).toBeGreaterThan(0);

    audio.dispose();
    expect(fakeDoc.removeEventListener).toHaveBeenCalledTimes(1);
  });

  it("attenuates spatial enemy and detonation cues by distance from player while preserving clamped pan", async () => {
    const fake = createFakeAudioContext("running");
    const loader = vi.fn(() => Promise.resolve(createFakeAudioBuffer(0.45)));
    const audio = new HellbreakerAudio(() => fake.ctx, { loader });
    audio.unlock();
    await flushMicrotasks(20);

    // Place player at (10, -5)
    audio.update(0.016, makeSnapshot({ mode: "playing", playerX: 10, playerZ: -5 }));

    const playAndMeasure = (event: SimEvent): { readonly gain: number; readonly pan: number } => {
      const gainsBefore = fake.gains.length;
      const pannersBefore = fake.panners.length;
      const sourcesBefore = fake.bufferSources.length;
      fake.raw.currentTime += 1.0;
      audio.playSimEvent(event);
      const voiceGain = fake.gains[gainsBefore];
      const voicePanner = fake.panners[pannersBefore];
      const voiceSource = fake.bufferSources[sourcesBefore];
      expect(voiceGain).toBeDefined();
      expect(voicePanner).toBeDefined();
      const result = {
        gain: voiceGain?.gain.value ?? 0,
        pan: voicePanner?.pan.value ?? 0,
      };
      voiceSource?.onended?.(new Event("ended"));
      return result;
    };

    // Near roar (0m away) vs mid roar (21m away, ~0.5x) vs far roar (60m away, clamped at 0.35x floor)
    const nearRoar = playAndMeasure({
      kind: "enemy-roar",
      enemyKind: "hell-knight",
      position: { x: 10, y: 1, z: -5 },
      pan: -0.9,
    });
    const midRoar = playAndMeasure({
      kind: "enemy-roar",
      enemyKind: "hell-knight",
      position: { x: 31, y: 1, z: -5 },
      pan: 0.5,
    });
    const farRoar = playAndMeasure({
      kind: "enemy-roar",
      enemyKind: "hell-knight",
      position: { x: 70, y: 1, z: -5 },
      pan: 0.95,
    });

    expect(nearRoar.gain).toBeGreaterThan(midRoar.gain);
    expect(midRoar.gain).toBeGreaterThan(farRoar.gain);
    expect(midRoar.gain / nearRoar.gain).toBeCloseTo(0.5, 2);
    expect(farRoar.gain / nearRoar.gain).toBeCloseTo(0.35, 2);
    expect(nearRoar.pan).toBeCloseTo(-0.8, 3);
    expect(midRoar.pan).toBeCloseTo(0.5, 3);
    expect(farRoar.pan).toBeCloseTo(0.8, 3);

    // Near vs far armor shatter & enemy hit also attenuate cleanly
    const nearShatter = playAndMeasure({
      kind: "armor-shatter",
      position: { x: 10, y: 1, z: -5 },
      pan: -0.4,
    });
    const farShatter = playAndMeasure({
      kind: "armor-shatter",
      position: { x: 10, y: 1, z: -55 },
      pan: 0.4,
    });
    expect(farShatter.gain / nearShatter.gain).toBeCloseTo(0.35, 2);

    audio.dispose();
  });

  it("triggers layered metallic gate-shatter audio and fallback crash for gate-breached, strictly gated on ctx.state === 'running'", async () => {
    // 1. Sampled SoundBank layered combo when running
    const fake = createFakeAudioContext("running");
    const loader = vi.fn(() => Promise.resolve(createFakeAudioBuffer(0.6)));
    const audio = new HellbreakerAudio(() => fake.ctx, { loader });
    audio.unlock();
    await flushMicrotasks(20);

    const sourcesBefore = fake.bufferSources.length;
    const musicDuckGain = fake.gains[3];
    const ducksBefore = musicDuckGain?.gain.linearRampToValueAtTime.mock.calls.length ?? 0;

    audio.handleEvents([{ kind: "gate-breached", gate: 1, position: { x: 0, y: 0, z: 18 } }]);
    const newSources = fake.bufferSources.slice(sourcesBefore);
    // Layered shield-charge + armor-shatter + land-heavy + stinger-encounter-clear (4 one-shots + optional queued title music)
    const gate1OneShots = newSources.filter((s) => !s.loop);
    expect(gate1OneShots.length).toBe(4);
    expect(musicDuckGain?.gain.linearRampToValueAtTime.mock.calls.length).toBeGreaterThan(
      ducksBefore,
    );
    for (const s of gate1OneShots) {
      s.onended?.(new Event("ended"));
    }

    // Gate 2 also plays layered combo after cooldown & voice completion
    fake.raw.currentTime += 1.0;
    const sourcesBeforeG2 = fake.bufferSources.length;
    audio.playSimEvent({ kind: "gate-breached", gate: 2, position: { x: 0, y: 0, z: -22 } });
    expect(fake.bufferSources.slice(sourcesBeforeG2).filter((s) => !s.loop).length).toBe(4);
    audio.dispose();

    // 2. Procedural fallback heavy crash when buffers are unavailable
    const fbFake = createFakeAudioContext("running");
    const fbAudio = new HellbreakerAudio(() => fbFake.ctx, {
      loader: () => Promise.resolve(null),
    });
    fbAudio.handleEvents([{ kind: "gate-breached", gate: 1, position: { x: 0, y: 0, z: 18 } }]);
    expect(fbFake.oscillators.length).toBeGreaterThanOrEqual(2);
    expect(fbFake.bufferSources.length).toBeGreaterThanOrEqual(1);
    fbAudio.dispose();

    // 3. Strictly silent when AudioContext is suspended
    const suspFake = createFakeAudioContext("suspended");
    const suspAudio = new HellbreakerAudio(() => suspFake.ctx, { loader });
    suspAudio.handleEvents([{ kind: "gate-breached", gate: 1, position: { x: 0, y: 0, z: 18 } }]);
    expect(suspFake.bufferSources.length).toBe(0);
    expect(suspFake.oscillators.length).toBe(0);
    suspAudio.dispose();
  });
});
