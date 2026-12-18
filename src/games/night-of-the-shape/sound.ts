import {
  acquireAudioContext,
  disconnectOnEnded,
  subscribeVisibilityChange,
  WebAudioLookaheadScheduler,
} from "../../shared/audio.ts";

// Original eerie 10-step (5/4 feel) minor-key slasher synth/piano ostinato (frequencies in Hz)
const OSTINATO_NOTES: readonly number[] = [
  523.25, // C5
  349.23, // F4
  349.23, // F4
  523.25, // C5
  349.23, // F4
  349.23, // F4
  523.25, // C5
  349.23, // F4
  554.37, // C#5 (unsettling semitone tension)
  349.23, // F4
];

const BASS_DRONE_NOTES: readonly number[] = [
  87.31, // F2
  82.41, // E2
  77.78, // Eb2
  87.31, // F2
];

export class StalkerSoundPlayer {
  private ctx: AudioContext | null = null;
  private ownedContext = false;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private readonly getSharedContext: (() => AudioContext | null) | undefined;
  private readonly unsubscribeVisibility: () => void;
  private readonly scheduler: WebAudioLookaheadScheduler;

  private musicActive = false;
  private tension = 0; // 0..1 proximity / chase intensity
  private inChase = false;
  private pageHidden = typeof document !== "undefined" ? document.hidden : false;
  private disposed = false;

  constructor(getSharedContext?: () => AudioContext | null) {
    this.getSharedContext = getSharedContext;
    this.scheduler = new WebAudioLookaheadScheduler({
      tickMs: 50,
      lookaheadSec: 0.16,
      stepDurationSec: 0.21,
      loopSteps: 40,
      canSchedule: () => this.musicActive && !this.pageHidden && !this.disposed,
      onStep: (ctx, stepTime, stepIndex) => {
        this.scheduleMusicStep(ctx, stepTime, stepIndex);
      },
    });

    this.unsubscribeVisibility = subscribeVisibilityChange((hidden) => {
      this.pageHidden = hidden;
      if (hidden) {
        this.scheduler.stop();
      } else if (this.musicActive && this.ctx && !this.disposed) {
        this.scheduler.start(this.ctx, false);
      }
    });
  }

  private ensureContext(): AudioContext | null {
    if (this.disposed) {
      return null;
    }
    if (this.ctx) {
      return this.ctx;
    }
    const acquired = acquireAudioContext(this.getSharedContext);
    if (!acquired) {
      return null;
    }
    this.ctx = acquired.context;
    this.ownedContext = acquired.owned;
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.setValueAtTime(0.62, this.ctx.currentTime);
    this.masterGain.connect(this.ctx.destination);
    return this.ctx;
  }

  private getRunningContext(): AudioContext | null {
    const ctx = this.ensureContext();
    if (!ctx || this.pageHidden) {
      return null;
    }
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
      return null;
    }
    return ctx.state === "running" ? ctx : null;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    if (this.noiseBuffer) {
      return this.noiseBuffer;
    }
    if (typeof ctx.createBuffer !== "function") {
      return null;
    }
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.floor(sampleRate * 0.45);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let seed = 0x5f3759df;
    for (let i = 0; i < length; i += 1) {
      seed = (seed * 1664525 + 1013904223) | 0;
      data[i] = (seed >>> 16) / 32768 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  setAtmosphere(active: boolean, tension: number, inChase: boolean): void {
    this.musicActive = active;
    this.tension = Math.max(0, Math.min(1, tension));
    this.inChase = inChase;

    if (!active || this.pageHidden || this.disposed) {
      this.scheduler.stop();
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    if (!this.scheduler.isRunning) {
      this.scheduler.start(ctx, false);
    }
  }

  private scheduleMusicStep(ctx: AudioContext, stepTime: number, stepIndex: number): void {
    if (!this.masterGain || ctx.state !== "running") {
      return;
    }

    // Minimalist eerie synth-piano ostinato (louder during chase or close stalking)
    const noteFreq = OSTINATO_NOTES[stepIndex % OSTINATO_NOTES.length] ?? 349.23;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = this.inChase ? "sawtooth" : "triangle";

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(this.inChase ? 1850 : 980 + this.tension * 620, stepTime);

    osc.frequency.setValueAtTime(noteFreq, stepTime);
    const noteVol = 0.032 + this.tension * 0.045 + (this.inChase ? 0.025 : 0);
    gain.gain.setValueAtTime(0.0001, stepTime);
    gain.gain.linearRampToValueAtTime(noteVol, stepTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, stepTime + 0.19);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    disconnectOnEnded(osc, [osc, filter, gain]);
    osc.start(stepTime);
    osc.stop(stepTime + 0.2);

    // Deep ominous bass pulse on bar boundaries
    if (stepIndex % 10 === 0) {
      const bassIdx = Math.floor(stepIndex / 10) % BASS_DRONE_NOTES.length;
      const bassFreq = BASS_DRONE_NOTES[bassIdx] ?? 87.31;
      const bassOsc = ctx.createOscillator();
      const bassGain = ctx.createGain();
      bassOsc.type = "sine";
      bassOsc.frequency.setValueAtTime(bassFreq, stepTime);
      const bassVol = 0.07 + this.tension * 0.05;
      bassGain.gain.setValueAtTime(0.0001, stepTime);
      bassGain.gain.linearRampToValueAtTime(bassVol, stepTime + 0.06);
      bassGain.gain.exponentialRampToValueAtTime(0.0001, stepTime + 1.55);
      bassOsc.connect(bassGain);
      bassGain.connect(this.masterGain);
      disconnectOnEnded(bassOsc, [bassOsc, bassGain]);
      bassOsc.start(stepTime);
      bassOsc.stop(stepTime + 1.6);
    }

    // DbD-style proximity heartbeat (lub-dub) when near a townsperson or chasing
    const beatPeriod = this.inChase ? 4 : this.tension > 0.5 ? 6 : 8;
    if (this.tension > 0.18 && stepIndex % beatPeriod === 0) {
      this.scheduleHeartbeat(ctx, stepTime, 0.07 + this.tension * 0.14);
    }
  }

  private scheduleHeartbeat(ctx: AudioContext, startTime: number, volume: number): void {
    if (!this.masterGain) {
      return;
    }
    for (const [offset, pitch, scale] of [
      [0, 62, 1.0],
      [0.14, 52, 0.72],
    ] as const) {
      const t = startTime + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(pitch, t);
      osc.frequency.exponentialRampToValueAtTime(30, t + 0.11);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(volume * scale, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      osc.connect(gain);
      gain.connect(this.masterGain);
      disconnectOnEnded(osc, [osc, gain]);
      osc.start(t);
      osc.stop(t + 0.13);
    }
  }

  playSlash(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;

    // Metallic knife whoosh (filtered noise sweep)
    const buffer = this.getNoiseBuffer(ctx);
    if (buffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.Q.setValueAtTime(2.6, now);
      filter.frequency.setValueAtTime(2400, now);
      filter.frequency.exponentialRampToValueAtTime(480, now + 0.19);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.28, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      disconnectOnEnded(noise, [noise, filter, gain]);
      noise.start(now);
      noise.stop(now + 0.22);
    }

    // Crisp steel shimmer glint
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(1680, now);
    osc.frequency.exponentialRampToValueAtTime(920, now + 0.12);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.09, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    osc.connect(g);
    g.connect(this.masterGain);
    disconnectOnEnded(osc, [osc, g]);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  playHit(killed: boolean, stealth: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;

    // Heavy horror slash impact thud
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = "sine";
    thud.frequency.setValueAtTime(killed ? 150 : 190, now);
    thud.frequency.exponentialRampToValueAtTime(38, now + 0.22);
    thudGain.gain.setValueAtTime(0.0001, now);
    thudGain.gain.linearRampToValueAtTime(killed ? 0.36 : 0.28, now + 0.01);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
    thud.connect(thudGain);
    thudGain.connect(this.masterGain);
    disconnectOnEnded(thud, [thud, thudGain]);
    thud.start(now);
    thud.stop(now + 0.25);

    // Classic slasher dissonant violin-like sting on elimination
    if (killed) {
      const freqs = stealth ? [587.33, 622.25] : [698.46, 739.99];
      for (const freq of freqs) {
        const sting = ctx.createOscillator();
        const stingGain = ctx.createGain();
        sting.type = "sawtooth";
        sting.frequency.setValueAtTime(freq, now + 0.02);
        sting.frequency.linearRampToValueAtTime(freq * 0.96, now + 0.48);
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.setValueAtTime(2200, now + 0.02);
        stingGain.gain.setValueAtTime(0.0001, now + 0.02);
        stingGain.gain.linearRampToValueAtTime(0.11, now + 0.045);
        stingGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);
        sting.connect(lp);
        lp.connect(stingGain);
        stingGain.connect(this.masterGain);
        disconnectOnEnded(sting, [sting, lp, stingGain]);
        sting.start(now + 0.02);
        sting.stop(now + 0.54);
      }
    }
  }

  playSpotted(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    // Sharp startled tension chord
    for (const freq of [440, 466.16]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.12, now + 0.24);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(1600, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.09, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(this.masterGain);
      disconnectOnEnded(osc, [osc, lp, gain]);
      osc.start(now);
      osc.stop(now + 0.3);
    }
  }

  playFootstep(stalking: boolean): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(stalking ? 72 : 98, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.07);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(stalking ? 0.045 : 0.11, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
    osc.connect(gain);
    gain.connect(this.masterGain);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  playEvilTierUp(tier: 2 | 3): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    // Iconic rising horror piano sting (sharper & fuller for Evil Within III Exposed!)
    const notes = tier === 3 ? [523.25, 349.23, 554.37, 698.46] : [349.23, 523.25, 554.37];
    const spacing = tier === 3 ? 0.085 : 0.11;
    for (let i = 0; i < notes.length; i += 1) {
      const freq = notes[i] ?? 523.25;
      const t = now + i * spacing;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = tier === 3 ? "sawtooth" : "triangle";
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(tier === 3 ? 2600 : 1700, t);
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(tier === 3 ? 0.14 : 0.1, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + (tier === 3 ? 0.95 : 0.55));
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(this.masterGain);
      disconnectOnEnded(osc, [osc, lp, gain]);
      osc.start(t);
      osc.stop(t + 1.0);
    }

    if (tier === 3) {
      const boom = ctx.createOscillator();
      const boomGain = ctx.createGain();
      boom.type = "sine";
      boom.frequency.setValueAtTime(87.31, now);
      boom.frequency.exponentialRampToValueAtTime(43.65, now + 0.75);
      boomGain.gain.setValueAtTime(0.0001, now);
      boomGain.gain.linearRampToValueAtTime(0.24, now + 0.03);
      boomGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.85);
      boom.connect(boomGain);
      boomGain.connect(this.masterGain);
      disconnectOnEnded(boom, [boom, boomGain]);
      boom.start(now);
      boom.stop(now + 0.9);
    }
  }

  playEvilTierDown(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(261.63, now);
    osc.frequency.exponentialRampToValueAtTime(146.83, now + 0.5);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
    osc.connect(gain);
    gain.connect(this.masterGain);
    disconnectOnEnded(osc, [osc, gain]);
    osc.start(now);
    osc.stop(now + 0.6);
  }

  playFuseSabotage(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;

    // Sharp electrical arc crackle
    const buffer = this.getNoiseBuffer(ctx);
    if (buffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.setValueAtTime(3.2, now);
      bp.frequency.setValueAtTime(3400, now);
      bp.frequency.exponentialRampToValueAtTime(680, now + 0.24);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.32, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
      noise.connect(bp);
      bp.connect(gain);
      gain.connect(this.masterGain);
      disconnectOnEnded(noise, [noise, bp, gain]);
      noise.start(now);
      noise.stop(now + 0.28);
    }

    // Power-down drooping hum
    const hum = ctx.createOscillator();
    const humGain = ctx.createGain();
    hum.type = "sawtooth";
    hum.frequency.setValueAtTime(220, now);
    hum.frequency.exponentialRampToValueAtTime(48, now + 0.55);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(640, now);
    humGain.gain.setValueAtTime(0.0001, now);
    humGain.gain.linearRampToValueAtTime(0.14, now + 0.025);
    humGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.58);
    hum.connect(lp);
    lp.connect(humGain);
    humGain.connect(this.masterGain);
    disconnectOnEnded(hum, [hum, lp, humGain]);
    hum.start(now);
    hum.stop(now + 0.6);
  }

  playVictory(): void {
    const ctx = this.getRunningContext();
    if (!ctx || !this.masterGain) {
      return;
    }
    const now = ctx.currentTime;
    const chord = [174.61, 207.65, 261.63, 349.23]; // Haunting F minor resolution
    for (let i = 0; i < chord.length; i += 1) {
      const freq = chord[i] ?? 174.61;
      const t = now + i * 0.12;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
      osc.connect(gain);
      gain.connect(this.masterGain);
      disconnectOnEnded(osc, [osc, gain]);
      osc.start(t);
      osc.stop(t + 1.35);
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.musicActive = false;
    this.scheduler.stop();
    this.unsubscribeVisibility();
    if (this.masterGain) {
      this.masterGain.disconnect();
      this.masterGain = null;
    }
    this.noiseBuffer = null;
    if (this.ctx) {
      if (this.ownedContext) {
        void this.ctx.close().catch(() => {});
      }
      this.ctx = null;
      this.ownedContext = false;
    }
  }
}
