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

  constructor(private readonly createContext?: () => AudioContextLike | null) {}

  private getContext(): AudioContextLike | null {
    if (this.context) {
      if (this.context.state === "suspended") {
        void this.context.resume();
      }
      return this.context;
    }

    if (this.createContext) {
      this.context = this.createContext();
    } else if (typeof window !== "undefined" && typeof window.AudioContext === "function") {
      this.context = new window.AudioContext();
    }

    if (this.context?.state === "suspended") {
      void this.context.resume();
    }

    return this.context;
  }

  private playTone(
    startFreq: number,
    endFreq: number,
    durationSec: number,
    volume: number,
    type: OscillatorType = "triangle",
    delaySec = 0,
  ): void {
    const ctx = this.getContext();
    if (!ctx) {
      return;
    }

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

    oscillator.start(now);
    oscillator.stop(now + durationSec + 0.01);
  }

  playMove(): void {
    this.playTone(440, 540, 0.055, 0.12, "triangle");
  }

  playConfirm(): void {
    this.playTone(523.25, 587.33, 0.08, 0.14, "sine", 0);
    this.playTone(783.99, 783.99, 0.14, 0.14, "sine", 0.065);
  }

  playBack(): void {
    this.playTone(440, 310, 0.09, 0.12, "triangle");
  }

  dispose(): void {
    if (this.context) {
      void this.context.close();
      this.context = null;
    }
  }
}
