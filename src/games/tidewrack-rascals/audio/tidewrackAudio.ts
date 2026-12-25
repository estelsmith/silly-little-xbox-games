/** A wheezy harbour band and a box of noises, all made on the spot with Web Audio. */
import {
  WebAudioLookaheadScheduler,
  acquireAudioContext,
  disconnectOnEnded,
  subscribeVisibilityChange,
} from "../../../shared/audio.ts";
import type { CrewMember, MusicMood, SimEvent, SpeciesId, WhistleId } from "../contracts.ts";
import { LOOP_STEPS, MOODS, STEPS_PER_BAR, bassAt, leadAt } from "./score.ts";
import type { LeadVoice, MoodPlan } from "./score.ts";

const TICK_MS = 40;
const LOOKAHEAD_SEC = 0.12;
const FADE_SEC = 0.6;
const VOLUME_FADE_SEC = 0.08;
const MUSIC_LEVEL = 0.3;
const SFX_LEVEL = 0.9;
const MAX_VOICES = 12;
/** Effects at or under this gain give way when every voice is busy. */
const QUIET_GAIN = 0.16;
const CHATTER_GAP_SEC = 1.2;
const IDLE_STEP_SEC = 0.2;
const SILENCE = 0.0001;
/** How quickly a voice bows out when another needs its place. */
const DROP_SEC = 0.01;

interface MoodRequest {
  readonly mood: MusicMood;
  readonly region: number;
  readonly glum: boolean;
}

interface Tone {
  readonly type: OscillatorType;
  readonly from: number;
  readonly to?: number;
  readonly sec: number;
  readonly gain: number;
  readonly delay?: number;
}

interface Hiss {
  readonly filter: BiquadFilterType;
  readonly from: number;
  readonly to?: number;
  readonly sec: number;
  readonly gain: number;
  readonly delay?: number;
}

const WHISTLE_CALLS: Readonly<Record<WhistleId, readonly [number, number]>> = {
  steady: [740, 740],
  allHands: [784, 1175],
  shipshape: [988, 740],
  takeFive: [659, 523],
  repel: [1047, 1245],
};

const CHATTER: Readonly<Record<SpeciesId, readonly Tone[]>> = {
  otter: [
    { type: "sine", from: 900, to: 1300, sec: 0.05, gain: 0.1 },
    { type: "sine", from: 1100, to: 1500, sec: 0.05, gain: 0.1, delay: 0.08 },
  ],
  puffin: [{ type: "sawtooth", from: 150, to: 110, sec: 0.16, gain: 0.07 }],
  crab: [
    { type: "square", from: 1900, sec: 0.015, gain: 0.06 },
    { type: "square", from: 2200, sec: 0.015, gain: 0.06, delay: 0.06 },
    { type: "square", from: 1900, sec: 0.015, gain: 0.06, delay: 0.12 },
  ],
  toad: [{ type: "triangle", from: 95, to: 70, sec: 0.18, gain: 0.16 }],
  hedgehog: [
    { type: "triangle", from: 420, to: 350, sec: 0.04, gain: 0.1 },
    { type: "triangle", from: 400, to: 330, sec: 0.04, gain: 0.1, delay: 0.07 },
  ],
};
const SPECIES_BY_ID: readonly SpeciesId[] = ["otter", "puffin", "crab", "toad", "hedgehog"];

export class TidewrackAudio {
  private readonly getSharedAudioContext: (() => AudioContext | null) | undefined;
  private readonly scheduler: WebAudioLookaheadScheduler;
  private readonly species = new Map<number, SpeciesId>();
  private readonly voices: {
    readonly source: AudioScheduledSourceNode;
    readonly level: GainNode;
    readonly quiet: boolean;
  }[] = [];
  private ctx: AudioContext | null = null;
  private ownsContext = false;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  /** Two music groups that take turns, so moods can cross-fade. */
  private groups: readonly [GainNode, GainNode] | null = null;
  private activeGroup: 0 | 1 = 0;
  private noise: AudioBuffer | null = null;
  private running = false;
  private unsubscribeVisibility: (() => void) | null = null;
  private musicVolume = 6;
  private sfxVolume = 8;
  private volumesPending = false;
  private wanted: MoodRequest = { mood: "silent", region: 0, glum: false };
  private playing: MoodRequest = this.wanted;
  private lastChatterSec = -CHATTER_GAP_SEC;
  /** The tide bell has rung: the washboard joins in until the mood changes. */
  private hurry = false;

  constructor(getSharedAudioContext?: () => AudioContext | null) {
    this.getSharedAudioContext = getSharedAudioContext;
    const stepSec = (): number => this.plan()?.stepSec ?? IDLE_STEP_SEC;
    this.scheduler = new WebAudioLookaheadScheduler({
      tickMs: TICK_MS,
      lookaheadSec: LOOKAHEAD_SEC,
      // Read afresh for every step, so each mood keeps its own tempo.
      get stepDurationSec() {
        return stepSec();
      },
      loopSteps: LOOP_STEPS,
      canSchedule: () => this.running && this.groups !== null,
      onStep: (ctx, when, step) => {
        this.playStep(ctx, when, step);
      },
    });
  }

  get isRunning(): boolean {
    return this.running;
  }

  get currentMood(): MusicMood {
    return this.playing.mood;
  }

  start(): void {
    if (this.running || !this.ensureContext()) {
      return;
    }
    this.running = true;
    this.unsubscribeVisibility ??= subscribeVisibilityChange((hidden) => {
      if (hidden) {
        this.scheduler.stop();
      } else {
        this.resume();
      }
    });
    if (typeof document === "undefined" || document.visibilityState !== "hidden") {
      this.resume();
    }
  }

  stop(): void {
    this.running = false;
    this.unsubscribeVisibility?.();
    this.unsubscribeVisibility = null;
    this.scheduler.stop();
  }

  /** Lets go of everything. A shared context is left open for whoever owns it. */
  dispose(): void {
    this.stop();
    this.scheduler.reset();
    this.groups?.forEach((group) => {
      group.disconnect();
    });
    this.musicBus?.disconnect();
    this.sfxBus?.disconnect();
    this.groups = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.noise = null;
    this.voices.length = 0;
    this.species.clear();
    this.hurry = false;
    this.playing = { mood: "silent", region: 0, glum: false };
    this.lastChatterSec = -CHATTER_GAP_SEC;
    if (this.ctx && this.ownsContext) {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.ownsContext = false;
  }

  /** 0..10 each. */
  setVolumes(music: number, sfx: number): void {
    this.musicVolume = Math.min(10, Math.max(0, music));
    this.sfxVolume = Math.min(10, Math.max(0, sfx));
    this.volumesPending = true;
    this.applyVolumes();
  }

  /** Takes effect at the next bar line. */
  setMood(mood: MusicMood, region: number, glum: boolean): void {
    const { wanted } = this;
    if (wanted.mood !== mood || wanted.region !== region || wanted.glum !== glum) {
      this.wanted = { mood, region, glum };
    }
  }

  /** Optional: lets each animal chatter in its own voice. */
  setCrew(crew: readonly CrewMember[]): void {
    this.species.clear();
    for (const member of crew) {
      this.species.set(member.id, member.species);
    }
  }

  handleEvents(events: readonly SimEvent[]): void {
    if (events.length === 0 || !this.running || !this.readyContext()) {
      return;
    }
    for (const event of events) {
      this.playEvent(event);
    }
  }

  // -------------------------------------------------------------- context

  private ensureContext(): AudioContext | null {
    if (this.ctx) {
      return this.ctx;
    }
    const acquired = acquireAudioContext(this.getSharedAudioContext);
    if (!acquired) {
      return null;
    }
    const { context, owned } = acquired;
    this.ctx = context;
    this.ownsContext = owned;
    const musicBus = context.createGain();
    musicBus.gain.value = this.musicLevel();
    musicBus.connect(context.destination);
    const sfxBus = context.createGain();
    sfxBus.gain.value = this.sfxLevel();
    sfxBus.connect(context.destination);
    const first = context.createGain();
    const second = context.createGain();
    for (const group of [first, second]) {
      group.gain.value = 0;
      group.connect(musicBus);
    }
    this.musicBus = musicBus;
    this.sfxBus = sfxBus;
    this.groups = [first, second];
    this.volumesPending = false;
    return context;
  }

  /** The context, but only while it is really running. Nudges a suspended one awake. */
  private readyContext(): AudioContext | null {
    const { ctx } = this;
    if (ctx?.state === "suspended") {
      void ctx.resume().catch(() => {});
      return null;
    }
    return ctx?.state === "running" ? ctx : null;
  }

  private resume(): void {
    const { ctx } = this;
    if (!this.running || !ctx || ctx.state === "closed") {
      return;
    }
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    this.scheduler.start(ctx);
  }

  private musicLevel(): number {
    return (MUSIC_LEVEL * this.musicVolume) / 10;
  }

  private sfxLevel(): number {
    return (SFX_LEVEL * this.sfxVolume) / 10;
  }

  private applyVolumes(): void {
    const { ctx, musicBus, sfxBus } = this;
    if (!this.volumesPending || ctx?.state !== "running" || !musicBus || !sfxBus) {
      return;
    }
    this.volumesPending = false;
    fade(musicBus.gain, this.musicLevel(), ctx.currentTime, VOLUME_FADE_SEC);
    fade(sfxBus.gain, this.sfxLevel(), ctx.currentTime, VOLUME_FADE_SEC);
  }

  // -------------------------------------------------------------- music

  private plan(): MoodPlan | null {
    return this.playing.mood === "silent" ? null : MOODS[this.playing.mood];
  }

  private playStep(ctx: AudioContext, when: number, step: number): void {
    this.applyVolumes();
    if (step % STEPS_PER_BAR === 0 && this.playing !== this.wanted) {
      this.changeMood(when);
    }
    if (this.musicVolume === 0) {
      return;
    }
    const plan = this.plan();
    const group = this.groups?.[this.activeGroup];
    if (!plan || !group) {
      return;
    }
    const { region, glum } = this.playing;
    const lead = glum ? null : leadAt(plan, step);
    if (lead) {
      playLead(ctx, group, plan.lead, lead.hz, when, lead.steps * plan.stepSec);
    }
    const bass = plan.bass ? bassAt(plan, step) : null;
    if (bass) {
      playTuba(ctx, group, bass.hz, when, bass.steps * plan.stepSec);
    }
    if ((plan.washboard || this.hurry) && step % STEPS_PER_BAR !== 1) {
      this.playWashboard(ctx, group, when, step % 3 === 0 ? 0.1 : 0.05);
    }
    const answer = plan.answers ? leadAt(plan, step + LOOP_STEPS - STEPS_PER_BAR) : null;
    if (answer && answer.steps >= 2) {
      playLead(ctx, group, "bottle", answer.hz * 2, when, plan.stepSec * 1.5);
    }
    if (region === 1 && step % (STEPS_PER_BAR * 2) === 0) {
      const root = bassAt(MOODS.sailing, step);
      playLead(ctx, group, "bottle", (root?.hz ?? 73.4) * 4, when, plan.stepSec * 9);
    }
    if (region === 2 && step % (STEPS_PER_BAR * 2) === STEPS_PER_BAR) {
      playBell(ctx, group, 587.33, when);
    }
  }

  private changeMood(when: number): void {
    const { groups } = this;
    const changesTune = this.playing.mood !== this.wanted.mood;
    this.playing = this.wanted;
    this.hurry = this.hurry && !changesTune;
    if (!groups || !changesTune) {
      return;
    }
    fade(groups[this.activeGroup].gain, 0, when, FADE_SEC);
    this.activeGroup = this.activeGroup === 0 ? 1 : 0;
    fade(groups[this.activeGroup].gain, 1, when, FADE_SEC);
  }

  private playWashboard(ctx: AudioContext, group: GainNode, when: number, gain: number): void {
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.setValueAtTime(4200, when);
    const level = ctx.createGain();
    level.gain.setValueAtTime(gain, when);
    level.gain.exponentialRampToValueAtTime(SILENCE, when + 0.025);
    source.connect(filter);
    filter.connect(level);
    level.connect(group);
    disconnectOnEnded(source, [source, filter, level]);
    source.start(when, 0, 0.03);
  }

  // -------------------------------------------------------------- effects

  private playEvent(event: SimEvent): void {
    switch (event.type) {
      case "shotFired": {
        const low = event.heavy ? 0.6 : 1;
        const gain = event.owner === "captain" ? 0.4 : 0.22;
        this.tone({ type: "sine", from: 420 * low, to: 90 * low, sec: 0.09, gain });
        this.hiss({ filter: "lowpass", from: 1200, sec: 0.08, gain: gain * 0.4 });
        return;
      }
      case "shotLanded":
        this.playLanding(event.surface, event.heavy);
        return;
      case "partChanged":
        this.playPartChange(event.change);
        return;
      case "patchTick":
        this.tone({ type: "triangle", from: 260, to: 190, sec: 0.05, gain: 0.16 });
        this.tone({ type: "triangle", from: 230, to: 170, sec: 0.05, gain: 0.16, delay: 0.22 });
        return;
      case "whistled": {
        const [first, second] = WHISTLE_CALLS[event.whistle];
        this.tone({ type: "sine", from: first, sec: 0.12, gain: 0.26 });
        this.tone({ type: "sine", from: second, sec: 0.2, gain: 0.26, delay: 0.14 });
        return;
      }
      case "jobChanged":
        this.chatter(event.crewId);
        return;
      case "ate":
        this.hiss({ filter: "bandpass", from: 1600, sec: 0.05, gain: 0.12 });
        this.hiss({ filter: "bandpass", from: 1300, sec: 0.05, gain: 0.12, delay: 0.14 });
        return;
      case "wentSoggy":
      case "splash":
        this.splash(0.3);
        return;
      case "fishedOut":
        this.tone({ type: "sine", from: 300, to: 620, sec: 0.14, gain: 0.18 });
        return;
      case "popped":
        this.tone({ type: "sine", from: 520, to: 240, sec: 0.07, gain: 0.14 });
        return;
      case "hookThrown":
        this.hiss({ filter: "bandpass", from: 700, to: 2200, sec: 0.2, gain: 0.14 });
        return;
      case "hookCaught":
        this.tone({ type: "triangle", from: 520, to: 780, sec: 0.09, gain: 0.24 });
        return;
      case "hookMissed":
        this.splash(0.12);
        return;
      case "gained":
        if (event.pips > 0 || event.scrap > 0 || event.grub > 0) {
          this.tone({ type: "triangle", from: 988, sec: 0.07, gain: 0.18 });
          this.tone({ type: "triangle", from: 1319, sec: 0.12, gain: 0.18, delay: 0.07 });
        }
        return;
      case "blow":
        this.tone({ type: "triangle", from: event.heavy ? 160 : 220, to: 70, sec: 0.1, gain: 0.3 });
        if (event.knockedOut) {
          this.tone({ type: "square", from: 660, to: 330, sec: 0.16, gain: 0.12, delay: 0.05 });
        }
        return;
      default:
        this.playSignal(event);
    }
  }

  /** Rarer, more important sounds. */
  private playSignal(event: SimEvent): void {
    switch (event.type) {
      case "boardersIncoming":
        this.tone({ type: "sawtooth", from: 330, sec: 0.12, gain: 0.18 });
        this.tone({ type: "sawtooth", from: 330, sec: 0.12, gain: 0.18, delay: 0.16 });
        this.tone({ type: "sawtooth", from: 466, sec: 0.24, gain: 0.18, delay: 0.32 });
        return;
      case "gunJammed":
        this.hiss({ filter: "highpass", from: 2600, sec: 0.14, gain: 0.2 });
        this.tone({ type: "square", from: 140, to: 90, sec: 0.12, gain: 0.18, delay: 0.06 });
        return;
      case "gustWarning":
      case "tideBell":
        this.hurry = this.hurry || event.type === "tideBell";
        this.tone({ type: "sine", from: 880, sec: 0.7, gain: 0.26 });
        this.tone({ type: "sine", from: 2217, sec: 0.35, gain: 0.08 });
        return;
      case "gust":
        this.hiss({ filter: "bandpass", from: 300, to: 1100, sec: 1.1, gain: 0.28 });
        return;
      case "dimmed":
        this.tone({ type: "sine", from: 520, to: 130, sec: 0.5, gain: 0.2 });
        return;
      case "grapnelReady":
        this.tone({ type: "triangle", from: 587, sec: 0.1, gain: 0.24 });
        this.tone({ type: "triangle", from: 880, sec: 0.2, gain: 0.24, delay: 0.1 });
        return;
      case "surrendered":
        this.tone({ type: "triangle", from: 700, to: 180, sec: 0.6, gain: 0.26 });
        this.fanfare(0.55);
        return;
      case "finaleStage":
        this.tone({ type: "sawtooth", from: 123.5, to: 116.5, sec: 0.7, gain: 0.24 });
        return;
      case "pullFilled":
        this.tone({ type: "sine", from: 90, to: 240, sec: 0.8, gain: 0.36 });
        this.splash(0.36);
        return;
      case "chestDug":
        this.tone({ type: "triangle", from: 170, to: 120, sec: 0.08, gain: 0.3 });
        if (event.good) {
          this.fanfare(0.08);
        } else {
          this.quack(0.1);
        }
        return;
      case "chestStolen":
        this.tone({ type: "square", from: 420, to: 560, sec: 0.09, gain: 0.14 });
        this.quack(0.12);
        return;
      case "chestBanked":
        this.fanfare(0);
        return;
      case "swamped":
        this.splash(0.42);
        this.tone({ type: "sawtooth", from: 220, to: 55, sec: 1, gain: 0.26 });
        return;
      case "hintShown":
        this.hiss({ filter: "highpass", from: 3200, sec: 0.06, gain: 0.08 });
        return;
      case "refused":
        this.quack(0);
        return;
      default:
    }
  }

  private playLanding(surface: "wood" | "piano" | "rival" | "water", heavy: boolean): void {
    if (surface === "water") {
      this.splash(0.18);
      return;
    }
    if (surface === "piano") {
      for (const [index, hz] of [233, 262, 311, 370, 415].entries()) {
        this.tone({ type: "triangle", from: hz * (1 + index * 0.004), sec: 0.7, gain: 0.1 });
      }
      return;
    }
    const gain = surface === "wood" ? 0.38 : 0.26;
    this.tone({ type: "sine", from: heavy ? 105 : 140, to: 60, sec: 0.13, gain });
    this.hiss({ filter: "bandpass", from: 900, sec: 0.12, gain: gain * 0.5 });
  }

  private playPartChange(
    change: "placed" | "removed" | "holed" | "sealed" | "wrecked" | "destroyed",
  ): void {
    switch (change) {
      case "placed":
        this.tone({ type: "sine", from: 180, to: 80, sec: 0.09, gain: 0.32 });
        this.hiss({ filter: "highpass", from: 2800, sec: 0.09, gain: 0.1, delay: 0.03 });
        return;
      case "removed":
        this.hiss({ filter: "highpass", from: 1800, to: 3600, sec: 0.14, gain: 0.16 });
        return;
      case "sealed":
        this.tone({ type: "triangle", from: 392, to: 523, sec: 0.12, gain: 0.24 });
        return;
      case "holed":
        this.tone({ type: "sine", from: 200, to: 60, sec: 0.26, gain: 0.42 });
        this.hiss({ filter: "bandpass", from: 500, to: 1500, sec: 0.5, gain: 0.24, delay: 0.08 });
        return;
      default:
        this.hiss({ filter: "lowpass", from: 1500, to: 300, sec: 0.3, gain: 0.34 });
        this.tone({ type: "triangle", from: 150, to: 50, sec: 0.24, gain: 0.3 });
    }
  }

  private splash(gain: number): void {
    this.hiss({ filter: "bandpass", from: 1800, to: 300, sec: 0.35, gain });
  }

  private quack(delay: number): void {
    this.tone({ type: "sawtooth", from: 340, to: 290, sec: 0.07, gain: 0.12, delay });
    this.tone({ type: "sawtooth", from: 280, to: 230, sec: 0.1, gain: 0.12, delay: delay + 0.1 });
  }

  private fanfare(delay: number): void {
    this.tone({ type: "triangle", from: 587, sec: 0.1, gain: 0.22, delay });
    this.tone({ type: "triangle", from: 698, sec: 0.1, gain: 0.22, delay: delay + 0.09 });
    this.tone({ type: "triangle", from: 988, sec: 0.24, gain: 0.22, delay: delay + 0.18 });
  }

  private chatter(crewId: number): void {
    const now = this.ctx?.currentTime ?? 0;
    if (now - this.lastChatterSec < CHATTER_GAP_SEC) {
      return;
    }
    this.lastChatterSec = now;
    const species =
      this.species.get(crewId) ?? SPECIES_BY_ID[Math.abs(crewId) % SPECIES_BY_ID.length] ?? "otter";
    for (const blip of CHATTER[species]) {
      this.tone(blip);
    }
  }

  /** Makes room for a voice. False when a quiet one should be skipped. */
  private claimVoice(quiet: boolean, now: number): boolean {
    if (this.voices.length < MAX_VOICES) {
      return true;
    }
    if (quiet) {
      return false;
    }
    const index = Math.max(
      0,
      this.voices.findIndex((voice) => voice.quiet),
    );
    const [dropped] = this.voices.splice(index, 1);
    if (dropped) {
      fade(dropped.level.gain, 0, now, DROP_SEC);
      dropped.source.stop(now + DROP_SEC);
    }
    return true;
  }

  private play(
    source: OscillatorNode | AudioBufferSourceNode,
    level: GainNode,
    nodes: readonly AudioNode[],
    quiet: boolean,
    startAt: number,
    endAt: number,
  ): void {
    const voice = { source, level, quiet };
    this.voices.push(voice);
    disconnectOnEnded(source, nodes);
    const tidyUp = source.onended;
    source.onended = (event) => {
      const index = this.voices.indexOf(voice);
      if (index >= 0) {
        this.voices.splice(index, 1);
      }
      tidyUp?.call(source, event);
    };
    source.start(startAt);
    source.stop(endAt);
  }

  private tone(tone: Tone): void {
    const { sfxBus } = this;
    const ctx = this.readyContext();
    const quiet = tone.gain <= QUIET_GAIN;
    if (!ctx || !sfxBus || !this.claimVoice(quiet, ctx.currentTime)) {
      return;
    }
    const startAt = ctx.currentTime + (tone.delay ?? 0);
    const endAt = startAt + tone.sec;
    const osc = ctx.createOscillator();
    osc.type = tone.type;
    osc.frequency.setValueAtTime(tone.from, startAt);
    if (tone.to !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(tone.to, endAt);
    }
    const level = ctx.createGain();
    envelope(level.gain, tone.gain, startAt, endAt);
    osc.connect(level);
    level.connect(sfxBus);
    this.play(osc, level, [osc, level], quiet, startAt, endAt + 0.02);
  }

  private hiss(hiss: Hiss): void {
    const { sfxBus } = this;
    const ctx = this.readyContext();
    const quiet = hiss.gain <= QUIET_GAIN;
    if (!ctx || !sfxBus || !this.claimVoice(quiet, ctx.currentTime)) {
      return;
    }
    const startAt = ctx.currentTime + (hiss.delay ?? 0);
    const endAt = startAt + hiss.sec;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer(ctx);
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = hiss.filter;
    filter.frequency.setValueAtTime(hiss.from, startAt);
    if (hiss.to !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(hiss.to, endAt);
    }
    const level = ctx.createGain();
    envelope(level.gain, hiss.gain, startAt, endAt);
    source.connect(filter);
    filter.connect(level);
    level.connect(sfxBus);
    this.play(source, level, [source, filter, level], quiet, startAt, endAt + 0.02);
  }

  private noiseBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.noise) {
      const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const samples = buffer.getChannelData(0);
      let seed = 1;
      for (let i = 0; i < samples.length; i += 1) {
        seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
        samples[i] = (seed / 0xffffffff) * 2 - 1;
      }
      this.noise = buffer;
    }
    return this.noise;
  }
}

/** Anchors a parameter where it is, then ramps, so nothing clicks. */
function fade(param: AudioParam, to: number, at: number, seconds: number): void {
  // Read first: cancelling a ramp half way may put the value back to where the ramp began.
  const from = param.value;
  param.cancelScheduledValues(at);
  param.setValueAtTime(from, at);
  param.linearRampToValueAtTime(to, at + seconds);
}

function envelope(param: AudioParam, peak: number, startAt: number, endAt: number): void {
  param.setValueAtTime(SILENCE, startAt);
  param.linearRampToValueAtTime(peak, startAt + 0.006);
  param.exponentialRampToValueAtTime(SILENCE, endAt);
}

interface Voicing {
  readonly type: OscillatorType;
  /** Detune of each oscillator, in cents. */
  readonly cents: readonly number[];
  readonly cutoff: number;
  readonly gain: number;
  readonly attack: number;
  /** Share of the note that sounds. */
  readonly hold: number;
}

const VOICINGS: Readonly<Record<LeadVoice, Voicing>> = {
  squeezebox: {
    type: "sawtooth",
    cents: [-7, 7],
    cutoff: 1400,
    gain: 0.16,
    attack: 0.03,
    hold: 0.95,
  },
  stab: { type: "sawtooth", cents: [-7, 7], cutoff: 1700, gain: 0.17, attack: 0.008, hold: 0.45 },
  bottle: { type: "sine", cents: [0], cutoff: 2400, gain: 0.2, attack: 0.06, hold: 0.9 },
  pluck: { type: "triangle", cents: [0], cutoff: 3000, gain: 0.2, attack: 0.004, hold: 0.7 },
};

function playVoicing(
  ctx: AudioContext,
  group: GainNode,
  voicing: Voicing,
  hz: number,
  when: number,
  seconds: number,
): void {
  const endAt = when + Math.max(0.08, seconds * voicing.hold);
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(voicing.cutoff, when);
  const level = ctx.createGain();
  level.gain.setValueAtTime(SILENCE, when);
  level.gain.linearRampToValueAtTime(voicing.gain, when + voicing.attack);
  level.gain.exponentialRampToValueAtTime(SILENCE, endAt);
  filter.connect(level);
  level.connect(group);
  voicing.cents.forEach((cents, index) => {
    const osc = ctx.createOscillator();
    osc.type = voicing.type;
    osc.frequency.setValueAtTime(hz, when);
    osc.detune.setValueAtTime(cents, when);
    osc.connect(filter);
    // The first oscillator also takes the shared nodes with it; all of them stop together.
    disconnectOnEnded(osc, index === 0 ? [osc, filter, level] : [osc]);
    osc.start(when);
    osc.stop(endAt + 0.02);
  });
}

function playLead(
  ctx: AudioContext,
  group: GainNode,
  voice: LeadVoice,
  hz: number,
  when: number,
  seconds: number,
): void {
  playVoicing(ctx, group, VOICINGS[voice], hz, when, seconds);
}

const TUBA: Voicing = {
  type: "triangle",
  cents: [0, -1200],
  cutoff: 400,
  gain: 0.34,
  attack: 0.02,
  hold: 0.7,
};

function playTuba(
  ctx: AudioContext,
  group: GainNode,
  hz: number,
  when: number,
  seconds: number,
): void {
  playVoicing(ctx, group, TUBA, hz, when, seconds);
}

const BELL: Voicing = {
  type: "sine",
  cents: [0, 1595],
  cutoff: 5000,
  gain: 0.06,
  attack: 0.004,
  hold: 1,
};

function playBell(ctx: AudioContext, group: GainNode, hz: number, when: number): void {
  playVoicing(ctx, group, BELL, hz, when, 1.6);
}
