export class DigSoundPlayer {
  private sharedCtx: AudioContext | null = null;
  private ownedCtx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private jetpackSource: AudioBufferSourceNode | null = null;
  private jetpackFilter: BiquadFilterNode | null = null;
  private jetpackGain: GainNode | null = null;
  private jetpackActive = false;
  private mutedByVisibility = false;
  private disposed = false;

  private readonly handleVisibilityChange = (): void => {
    if (typeof document === "undefined") {
      return;
    }
    this.mutedByVisibility = document.hidden;
    if (this.mutedByVisibility) {
      this.setJetpackLoop(false);
    }
  };

  constructor(private readonly getSharedContext?: () => AudioContext | null) {
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", this.handleVisibilityChange);
    }
  }

  private resolveContext(): AudioContext | null {
    if (this.disposed || this.mutedByVisibility) {
      return null;
    }

    if (!this.sharedCtx) {
      this.sharedCtx = this.getSharedContext?.() ?? null;
    }
    const existing = this.sharedCtx ?? this.ownedCtx;
    if (existing) {
      if (existing.state === "suspended") {
        void existing.resume().catch(() => {});
      }
      return existing;
    }

    if (typeof AudioContext === "undefined") {
      return null;
    }
    try {
      this.ownedCtx = new AudioContext();
      if (this.ownedCtx.state === "suspended") {
        void this.ownedCtx.resume().catch(() => {});
      }
      return this.ownedCtx;
    } catch {
      return null;
    }
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.max(1, Math.floor(ctx.sampleRate * 0.6));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      channel[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  playDig(depth: number): void {
    const ctx = this.resolveContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Crunchy soil noise burst
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(Math.max(240, 560 - depth * 10), now);
    filter.Q.setValueAtTime(1.1, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
    src.start(now);
    src.stop(now + 0.15);

    // Low earthy thump
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.11);
    const oGain = ctx.createGain();
    oGain.gain.setValueAtTime(0.18, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(oGain);
    oGain.connect(ctx.destination);
    osc.onended = () => {
      osc.disconnect();
      oGain.disconnect();
    };
    osc.start(now);
    osc.stop(now + 0.125);
  }

  playHardClink(): void {
    const ctx = this.resolveContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "square";
    osc.frequency.setValueAtTime(840, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.09);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playLoot(value: number): void {
    const ctx = this.resolveContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const base = value >= 180 ? 660 : value >= 70 ? 540 : 440;
    const notes = [base, base * 1.25, base * 1.5];
    for (let i = 0; i < notes.length; i += 1) {
      const freq = notes[i];
      if (!freq) continue;
      const start = now + i * 0.055;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.11, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(start);
      osc.stop(start + 0.19);
    }
  }

  playSellOrUpgrade(): void {
    const ctx = this.resolveContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    for (let i = 0; i < notes.length; i += 1) {
      const freq = notes[i];
      if (!freq) continue;
      const start = now + i * 0.05;
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, start);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.12, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(start);
      osc.stop(start + 0.17);
    }
  }

  playExplosion(): void {
    const ctx = this.resolveContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(480, now);
    filter.frequency.exponentialRampToValueAtTime(60, now + 0.45);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
    src.start(now);
    src.stop(now + 0.5);

    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.4);
    const oGain = ctx.createGain();
    oGain.gain.setValueAtTime(0.24, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(oGain);
    oGain.connect(ctx.destination);
    osc.onended = () => {
      osc.disconnect();
      oGain.disconnect();
    };
    osc.start(now);
    osc.stop(now + 0.43);
  }

  playPipeZap(): void {
    const ctx = this.resolveContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.linearRampToValueAtTime(620, now + 0.08);
    osc.frequency.linearRampToValueAtTime(190, now + 0.24);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
    osc.start(now);
    osc.stop(now + 0.27);
  }

  playLampClick(): void {
    const ctx = this.resolveContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(720, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.05);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
    osc.start(now);
    osc.stop(now + 0.08);
  }

  playVictory(): void {
    const ctx = this.resolveContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const chord = [392.0, 493.88, 587.33, 783.99, 987.77];
    for (let i = 0; i < chord.length; i += 1) {
      const freq = chord[i];
      if (!freq) continue;
      const start = now + i * 0.08;
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, start);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.13, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(start);
      osc.stop(start + 0.47);
    }
  }

  setJetpackLoop(active: boolean): void {
    const shouldPlay = active && !this.disposed && !this.mutedByVisibility;
    if (shouldPlay === this.jetpackActive) {
      return;
    }
    this.jetpackActive = shouldPlay;

    if (!shouldPlay) {
      if (this.jetpackSource) {
        try {
          this.jetpackSource.stop();
        } catch {
          // Already stopped
        }
        this.jetpackSource.disconnect();
        this.jetpackSource = null;
      }
      if (this.jetpackFilter) {
        this.jetpackFilter.disconnect();
        this.jetpackFilter = null;
      }
      if (this.jetpackGain) {
        this.jetpackGain.disconnect();
        this.jetpackGain = null;
      }
      return;
    }

    const ctx = this.resolveContext();
    if (!ctx) {
      this.jetpackActive = false;
      return;
    }

    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(340, ctx.currentTime);
    filter.Q.setValueAtTime(1.4, ctx.currentTime);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.08, ctx.currentTime);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
    src.start();
    this.jetpackSource = src;
    this.jetpackFilter = filter;
    this.jetpackGain = gain;
  }

  dispose(): void {
    this.disposed = true;
    this.setJetpackLoop(false);
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    }
    if (this.ownedCtx) {
      void this.ownedCtx.close().catch(() => {});
      this.ownedCtx = null;
    }
    this.sharedCtx = null;
    this.noiseBuffer = null;
  }
}
