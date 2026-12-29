import { disconnectOnEnded } from "../../shared/audio.ts";
import type { PickupKind, SimEvent, WeaponId } from "./types.ts";

export class HellbreakerAudioFallback {
  private noiseBuffer: AudioBuffer | null = null;
  private noiseCtx: AudioContext | null = null;

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    if (this.noiseBuffer && this.noiseCtx === ctx) {
      return this.noiseBuffer;
    }
    if (typeof ctx.createBuffer !== "function") {
      return null;
    }
    const sampleRate = Math.max(8000, ctx.sampleRate || 44100);
    const length = Math.min(sampleRate, 44100);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const channel = buffer.getChannelData(0);
    let seed = 0x51a7e29d;
    for (let i = 0; i < channel.length; i += 1) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      channel[i] = (seed / 0xffffffff) * 2 - 1;
    }
    this.noiseBuffer = buffer;
    this.noiseCtx = ctx;
    return buffer;
  }

  private connectWithPan(
    ctx: AudioContext,
    dest: AudioNode,
    node: AudioNode,
    pan?: number,
  ): AudioNode[] {
    if (pan !== undefined && Math.abs(pan) > 0.02 && typeof ctx.createStereoPanner === "function") {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(panner);
      panner.connect(dest);
      return [panner];
    }
    node.connect(dest);
    return [];
  }

  private playTone(
    ctx: AudioContext,
    dest: AudioNode,
    startFreq: number,
    endFreq: number,
    durationSec: number,
    volume: number,
    type: OscillatorType,
    delaySec = 0,
    pan?: number,
  ): void {
    if (ctx.state !== "running" || typeof ctx.createOscillator !== "function") {
      return;
    }
    const now = ctx.currentTime + Math.max(0, delaySec);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(18, startFreq), now);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(18, endFreq), now + durationSec);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.01, durationSec * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    const extraNodes = this.connectWithPan(ctx, dest, gain, pan);
    disconnectOnEnded(osc, [osc, gain, ...extraNodes]);

    osc.start(now);
    osc.stop(now + durationSec + 0.015);
  }

  private playNoise(
    ctx: AudioContext,
    dest: AudioNode,
    durationSec: number,
    volume: number,
    filterType: BiquadFilterType,
    startFreq: number,
    endFreq: number,
    q = 1.1,
    delaySec = 0,
    pan?: number,
  ): void {
    if (ctx.state !== "running" || typeof ctx.createBufferSource !== "function") {
      return;
    }
    const buffer = this.getNoiseBuffer(ctx);
    if (!buffer) {
      return;
    }
    const now = ctx.currentTime + Math.max(0, delaySec);
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.setValueAtTime(q, now);
    filter.frequency.setValueAtTime(Math.max(40, startFreq), now);
    if (endFreq !== startFreq) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + durationSec);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.008, durationSec * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    src.connect(filter);
    filter.connect(gain);
    const extraNodes = this.connectWithPan(ctx, dest, gain, pan);
    disconnectOnEnded(src, [src, filter, gain, ...extraNodes]);

    src.start(now);
    src.stop(now + durationSec + 0.015);
  }

  playUiMove(ctx: AudioContext, dest: AudioNode): void {
    this.playTone(ctx, dest, 510, 620, 0.045, 0.14, "triangle");
  }

  playUiConfirm(ctx: AudioContext, dest: AudioNode): void {
    this.playTone(ctx, dest, 370, 370, 0.11, 0.16, "triangle");
    this.playTone(ctx, dest, 554.37, 740, 0.14, 0.17, "sawtooth", 0.025);
  }

  playUiCancel(ctx: AudioContext, dest: AudioNode): void {
    this.playTone(ctx, dest, 415, 245, 0.09, 0.14, "triangle");
  }

  private playWeaponFire(ctx: AudioContext, dest: AudioNode, weaponId: WeaponId): void {
    switch (weaponId) {
      case "super-shotgun":
        this.playTone(ctx, dest, 64, 22, 0.28, 0.44, "sine");
        this.playNoise(ctx, dest, 0.26, 0.42, "bandpass", 1200, 180, 0.75);
        return;
      case "shredder":
        this.playTone(ctx, dest, 190, 82, 0.08, 0.22, "sawtooth");
        this.playNoise(ctx, dest, 0.08, 0.22, "bandpass", 1900, 700, 1.3);
        return;
      case "impaler":
        this.playTone(ctx, dest, 340, 90, 0.14, 0.28, "sawtooth");
        this.playNoise(ctx, dest, 0.12, 0.26, "highpass", 1600, 700, 1.4);
        return;
      case "accelerator":
      case "cycler":
        this.playTone(ctx, dest, 620, 210, 0.09, 0.22, "sawtooth");
        this.playNoise(ctx, dest, 0.07, 0.18, "highpass", 2400, 1200, 2.0);
        return;
      case "chainshot":
        this.playTone(ctx, dest, 88, 30, 0.24, 0.38, "triangle");
        this.playNoise(ctx, dest, 0.18, 0.3, "bandpass", 1600, 500, 1.4);
        return;
      case "bfc":
        this.playTone(ctx, dest, 54, 20, 0.55, 0.48, "sine");
        this.playTone(ctx, dest, 480, 110, 0.45, 0.28, "sawtooth", 0.02);
        this.playNoise(ctx, dest, 0.45, 0.36, "bandpass", 2200, 280, 1.0);
        return;
      case "combat-shotgun":
        this.playTone(ctx, dest, 72, 26, 0.2, 0.38, "sine");
        this.playNoise(ctx, dest, 0.18, 0.35, "bandpass", 1100, 240, 0.85);
        return;
    }
  }

  private playPickup(ctx: AudioContext, dest: AudioNode, kind: PickupKind): void {
    switch (kind) {
      case "health":
        this.playTone(ctx, dest, 523.25, 783.99, 0.11, 0.16, "sine");
        this.playTone(ctx, dest, 1046.5, 1318.5, 0.1, 0.12, "sine", 0.03);
        return;
      case "armor":
        this.playTone(ctx, dest, 260, 196, 0.12, 0.18, "triangle");
        this.playTone(ctx, dest, 587.33, 659.25, 0.1, 0.14, "triangle", 0.02);
        this.playNoise(ctx, dest, 0.07, 0.15, "highpass", 2800, 1200, 1.8);
        return;
      case "shells":
      case "universal-ammo":
        this.playTone(ctx, dest, 329.63, 493.88, 0.09, 0.15, "triangle");
        this.playNoise(ctx, dest, 0.05, 0.14, "bandpass", 2100, 900, 1.6);
        return;
      case "gold":
        this.playTone(ctx, dest, 880, 1318.5, 0.1, 0.15, "sine");
        this.playTone(ctx, dest, 1318.5, 1760, 0.11, 0.12, "sine", 0.03);
        return;
      case "ruby":
      case "wraithstone":
      case "demonic-essence":
      case "life-sigil":
        this.playTone(ctx, dest, 440, 659.25, 0.15, 0.16, "triangle");
        this.playTone(ctx, dest, 659.25, 987.77, 0.18, 0.14, "sine", 0.025);
        return;
    }
  }

  playEvent(ctx: AudioContext, dest: AudioNode, event: SimEvent): void {
    if (ctx.state !== "running") {
      return;
    }
    switch (event.kind) {
      case "weapon-fire":
        this.playWeaponFire(ctx, dest, event.weaponId);
        return;
      case "weapon-dry":
        this.playTone(ctx, dest, 1780, 680, 0.038, 0.14, "square");
        return;
      case "shield-raise":
        this.playTone(ctx, dest, 210, 410, 0.08, 0.14, "triangle");
        return;
      case "shield-block":
        this.playTone(ctx, dest, 180, 72, 0.13, 0.28, "triangle");
        this.playNoise(ctx, dest, 0.09, 0.2, "highpass", 2400, 950, 1.8);
        if (event.guardBroken) {
          this.playTone(ctx, dest, 320, 92, 0.32, 0.3, "sawtooth");
          this.playNoise(ctx, dest, 0.28, 0.28, "bandpass", 1400, 240, 1.5);
        }
        return;
      case "shield-parry":
        this.playTone(ctx, dest, 880, 920, 0.26, 0.22, "triangle");
        this.playTone(ctx, dest, 1318.5, 1360, 0.28, 0.18, "sine", 0.01);
        this.playTone(ctx, dest, 52, 30, 0.34, 0.42, "sine");
        return;
      case "shield-throw":
        this.playTone(ctx, dest, 290, 560, 0.16, 0.16, "sawtooth");
        this.playNoise(ctx, dest, 0.18, 0.18, "bandpass", 1600, 720, 2.2);
        return;
      case "shield-embed":
        this.playTone(ctx, dest, 185, 145, 0.2, 0.22, "sawtooth");
        this.playNoise(ctx, dest, 0.2, 0.22, "bandpass", 2200, 1200, 2.6);
        return;
      case "shield-catch":
        this.playTone(ctx, dest, 540, 250, 0.075, 0.16, "triangle");
        return;
      case "shield-charge-start":
      case "shield-charge-impact":
      case "barricade-shatter":
        this.playTone(ctx, dest, 96, 32, 0.24, 0.36, "sawtooth");
        this.playNoise(ctx, dest, 0.22, 0.3, "bandpass", 1100, 220, 1.1);
        return;
      case "melee-swing":
        this.playNoise(ctx, dest, 0.12, 0.18, "bandpass", 680, 220, 1.1);
        if (event.hit) {
          this.playTone(ctx, dest, 120, 34, 0.2, 0.34, "sine");
        }
        return;
      case "glory-strike":
        this.playTone(ctx, dest, 80, 24, 0.34, 0.44, "sine");
        this.playNoise(ctx, dest, 0.28, 0.34, "bandpass", 1600, 260, 1.2);
        return;
      case "armor-superheated":
        this.playTone(ctx, dest, 480, 740, 0.16, 0.14, "sine");
        return;
      case "armor-shatter":
        this.playNoise(ctx, dest, 0.26, 0.3, "highpass", 2400, 900, 1.5, 0, event.pan);
        this.playTone(ctx, dest, 120, 42, 0.22, 0.3, "triangle", 0, event.pan);
        return;
      case "plasma-overload":
        this.playTone(ctx, dest, 760, 180, 0.26, 0.28, "sawtooth", 0, event.pan);
        this.playNoise(ctx, dest, 0.24, 0.28, "bandpass", 3000, 900, 2.0, 0, event.pan);
        return;
      case "pincushion-detonate":
      case "shield-rune-proc":
      case "morale-shield-broken":
      case "boss-phase-shift":
      case "life-sigil-revive":
        this.playTone(ctx, dest, 220, 68, 0.28, 0.3, "sawtooth");
        this.playTone(ctx, dest, 660, 990, 0.22, 0.16, "triangle", 0.02);
        return;
      case "acid-pool-spawn":
        this.playNoise(ctx, dest, 0.22, 0.16, "bandpass", 1400, 420, 1.8);
        return;
      case "shrine-upgrade":
        this.playTone(ctx, dest, 440, 880, 0.24, 0.2, "triangle");
        this.playNoise(ctx, dest, 0.2, 0.16, "highpass", 2200, 900, 1.4, 0.04);
        return;
      case "player-jump":
      case "player-mantle":
        this.playTone(ctx, dest, 105, 165, 0.09, 0.15, "triangle");
        return;
      case "player-land":
        this.playTone(
          ctx,
          dest,
          event.heavy ? 72 : 92,
          event.heavy ? 24 : 42,
          event.heavy ? 0.26 : 0.1,
          event.heavy ? 0.38 : 0.16,
          "sine",
        );
        return;
      case "player-footstep":
        this.playTone(
          ctx,
          dest,
          event.sprinting ? 90 : 76,
          42,
          0.06,
          event.sprinting ? 0.11 : 0.08,
          "sine",
        );
        return;
      case "player-damage":
        this.playTone(ctx, dest, 125, 44, 0.18, 0.32, "sawtooth");
        this.playNoise(ctx, dest, 0.12, 0.22, "bandpass", 1100, 280, 1.2);
        return;
      case "enemy-telegraph-green":
        this.playTone(ctx, dest, 440, 880, 0.18, 0.18, "sine", 0, event.pan);
        this.playTone(ctx, dest, 660, 1120, 0.15, 0.12, "triangle", 0.03, event.pan);
        return;
      case "enemy-telegraph-red":
        this.playTone(ctx, dest, 185, 330, 0.2, 0.2, "sawtooth", 0, event.pan);
        this.playNoise(ctx, dest, 0.16, 0.14, "bandpass", 1400, 620, 1.6, 0, event.pan);
        return;
      case "enemy-roar":
        this.playTone(ctx, dest, 130, 62, 0.32, 0.24, "sawtooth", 0, event.pan);
        return;
      case "enemy-fireball":
        if (event.projectileKind === "plasma-enemy") {
          this.playTone(ctx, dest, 920, 260, 0.14, 0.2, "sawtooth", 0, event.pan);
          this.playNoise(ctx, dest, 0.1, 0.16, "highpass", 2600, 1100, 2.0, 0, event.pan);
        } else if (event.enemyKind === "mancubus" || event.enemyKind === "hell-titan") {
          this.playTone(ctx, dest, 110, 38, 0.24, 0.3, "sine", 0, event.pan);
          this.playNoise(ctx, dest, 0.22, 0.26, "bandpass", 950, 220, 1.0, 0, event.pan);
        } else {
          this.playTone(ctx, dest, 220, 90, 0.15, 0.18, "triangle", 0, event.pan);
          this.playNoise(ctx, dest, 0.16, 0.18, "bandpass", 1200, 380, 1.2, 0, event.pan);
        }
        return;
      case "enemy-melee-attack": {
        const isTitan = event.enemyKind === "hell-titan";
        const vol = event.hit ? 0.34 : 0.24;
        this.playTone(
          ctx,
          dest,
          isTitan ? 75 : 135,
          isTitan ? 24 : 48,
          isTitan ? 0.3 : 0.18,
          isTitan ? vol * 1.15 : vol,
          isTitan ? "sine" : "triangle",
          0,
          event.pan,
        );
        this.playNoise(
          ctx,
          dest,
          isTitan ? 0.26 : 0.16,
          vol * 0.85,
          "bandpass",
          isTitan ? 900 : 1400,
          isTitan ? 180 : 280,
          1.1,
          0,
          event.pan,
        );
        return;
      }
      case "projectile-impact":
        if (event.hitType === "wall" || event.hitType === "floor" || event.hitType === "enemy") {
          const reflected = event.projectileKind === "reflected-surge";
          this.playTone(
            ctx,
            dest,
            reflected ? 340 : 145,
            reflected ? 95 : 42,
            0.16,
            reflected ? 0.28 : 0.2,
            reflected ? "triangle" : "sine",
            0,
            event.pan,
          );
          this.playNoise(ctx, dest, 0.16, 0.2, "bandpass", 1600, 320, 1.2, 0, event.pan);
        }
        return;
      case "enemy-hit":
        if (event.killed) {
          this.playTone(ctx, dest, 150, 46, 0.24, 0.26, "sawtooth", 0, event.pan);
        } else {
          this.playTone(ctx, dest, 720, 420, 0.055, 0.16, "triangle", 0, event.pan);
          this.playNoise(ctx, dest, 0.04, 0.12, "highpass", 2600, 1400, 1.5, 0, event.pan);
        }
        return;
      case "pickup-collected":
        this.playPickup(ctx, dest, event.pickupKind);
        return;
      case "atlan-punch":
      case "atlan-stomp":
      case "atlan-finisher":
        this.playTone(ctx, dest, 68, 22, 0.34, 0.44, "sine");
        this.playNoise(ctx, dest, 0.24, 0.32, "lowpass", 650, 140, 1.0);
        return;
      case "atlan-perfect-dodge":
        this.playTone(ctx, dest, 320, 640, 0.18, 0.2, "triangle");
        return;
      case "wave-started":
        this.playTone(ctx, dest, 92.5, 90, 0.5, 0.22, "sawtooth");
        this.playTone(ctx, dest, 138.59, 136, 0.45, 0.16, "sawtooth", 0.05);
        return;
      case "run-victory":
        this.playTone(ctx, dest, 185, 369.99, 0.48, 0.22, "triangle");
        return;
      case "run-defeat":
        this.playTone(ctx, dest, 138.59, 69.3, 0.52, 0.24, "sawtooth");
        return;
    }
  }

  reset(): void {
    this.noiseBuffer = null;
    this.noiseCtx = null;
  }
}
