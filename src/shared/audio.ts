export interface AudioContextLike {
  readonly state: string;
  readonly currentTime: number;
  readonly destination: AudioDestinationNode;
  resume(): Promise<void>;
  createOscillator(): OscillatorNode;
  createGain(): GainNode;
  close(): Promise<void>;
}

export class UiSoundPlayer {
  private context: AudioContextLike | null = null;
  private unlocked = false;

  constructor(private readonly createContext?: () => AudioContextLike | null) {}

  get isUnlocked(): boolean {
    return this.unlocked && this.context?.state === "running";
  }

  /**
   * Returns the shared browser AudioContext (creating it lazily if available) so
   * games can reuse the hardware context already unlocked during the Splash gesture.
   */
  getAudioContext(): AudioContext | null {
    const ctx = this.ensureContext();
    if (
      ctx &&
      typeof window !== "undefined" &&
      typeof window.AudioContext === "function" &&
      ctx instanceof window.AudioContext
    ) {
      return ctx;
    }
    return null;
  }

  private ensureContext(): AudioContextLike | null {
    if (this.context) {
      return this.context;
    }

    if (this.createContext) {
      this.context = this.createContext();
    } else if (typeof window !== "undefined" && typeof window.AudioContext === "function") {
      this.context = new window.AudioContext();
    }

    return this.context;
  }

  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    if (this.unlocked && ctx.state === "running") {
      return;
    }
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    this.unlocked = true;
    // Prime the audio hardware synchronously inside the user gesture handler
    // so subsequent tones triggered from rAF/keyboard/gamepad play immediately.
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.00001, now);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.onended = (): void => {
      osc.onended = null;
      osc.disconnect();
      gain.disconnect();
    };
    osc.start(now);
    osc.stop(now + 0.001);
  }

  private scheduleTone(
    ctx: AudioContextLike,
    startFreq: number,
    endFreq: number,
    durationSec: number,
    volume: number,
    type: OscillatorType,
    delaySec: number,
  ): void {
    const now = ctx.currentTime + delaySec;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();

    oscillator.type = type;
    oscillator.frequency.setValueAtTime(startFreq, now);
    if (endFreq !== startFreq) {
      oscillator.frequency.exponentialRampToValueAtTime(endFreq, now + durationSec);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.onended = (): void => {
      oscillator.onended = null;
      oscillator.disconnect();
      gain.disconnect();
    };

    oscillator.start(now);
    oscillator.stop(now + durationSec + 0.01);
  }

  private playTone(
    startFreq: number,
    endFreq: number,
    durationSec: number,
    volume: number,
    type: OscillatorType = "triangle",
    delaySec = 0,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }

    if (ctx.state === "suspended") {
      void ctx
        .resume()
        .then(() => {
          this.scheduleTone(ctx, startFreq, endFreq, durationSec, volume, type, delaySec);
        })
        .catch(() => {});
      return;
    }

    this.scheduleTone(ctx, startFreq, endFreq, durationSec, volume, type, delaySec);
  }

  playMove(): void {
    this.playTone(440, 540, 0.055, 0.12, "triangle");
  }

  playConfirm(): void {
    this.playTone(523.25, 587.33, 0.08, 0.14, "sine", 0);
    this.playTone(783.99, 783.99, 0.14, 0.14, "sine", 0.065);
  }

  playBack(): void {
    this.playTone(523.25, 440, 0.075, 0.14, "sine", 0);
    this.playTone(392, 349.23, 0.11, 0.13, "sine", 0.055);
  }

  dispose(): void {
    this.unlocked = false;
    if (this.context) {
      void this.context.close().catch(() => {});
      this.context = null;
    }
  }
}
