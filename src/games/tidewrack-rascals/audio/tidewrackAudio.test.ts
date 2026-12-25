import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STEP_SEC } from "../contracts.ts";
import type { MusicMood, SimEvent } from "../contracts.ts";
import { createPose } from "../simulation/poses.ts";
import { neutralIntent } from "../simulation/testBots.ts";
import { stepGame } from "../simulation/voyage.ts";
import { LOOP_STEPS, MOODS, STEPS_PER_BAR, bassAt, expandMotif, leadAt, noteHz } from "./score.ts";
import { TidewrackAudio } from "./tidewrackAudio.ts";

interface ParamCall {
  readonly name: string;
  readonly value: number;
  readonly at: number;
}

/** Follows its schedule as a real parameter does, so jumps in level can be heard. */
class FakeParam {
  readonly calls: ParamCall[] = [];
  /** What is still going to happen, and what has: in order of time, without the cancelled. */
  private plan: ParamCall[] = [];

  get value(): number {
    return this.levelAt(ctx.currentTime);
  }

  set value(value: number) {
    this.plan.push({ name: "set", value, at: ctx.currentTime });
  }

  private schedule(call: ParamCall): void {
    this.calls.push(call);
    this.plan.push(call);
  }

  levelAt(sec: number): number {
    let before: ParamCall = { name: "set", value: 0, at: 0 };
    for (const call of this.plan) {
      if (call.at > sec) {
        const share = (sec - before.at) / (call.at - before.at);
        return call.name === "linear"
          ? before.value + (call.value - before.value) * share
          : call.name === "exponential"
            ? before.value * (call.value / before.value) ** share
            : before.value;
      }
      before = call;
    }
    return before.value;
  }

  setValueAtTime(value: number, at: number): void {
    this.schedule({ name: "set", value, at });
  }

  linearRampToValueAtTime(value: number, at: number): void {
    this.schedule({ name: "linear", value, at });
  }

  exponentialRampToValueAtTime(value: number, at: number): void {
    if (value <= 0) {
      throw new RangeError("exponential ramps cannot reach zero");
    }
    this.schedule({ name: "exponential", value, at });
  }

  cancelScheduledValues(at: number): void {
    this.calls.push({ name: "cancel", value: 0, at });
    this.plan = this.plan.filter((call) => call.at < at);
  }
}

class FakeNode {
  readonly gain = new FakeParam();
  readonly frequency = new FakeParam();
  readonly detune = new FakeParam();
  readonly targets: unknown[] = [];
  type = "";
  loop = false;
  buffer: unknown = null;
  onended: (() => void) | null = null;
  connected = false;
  startedAt = -1;
  stopped = 0;
  stoppedAt = Infinity;

  connect(target: unknown): void {
    this.targets.push(target);
    this.connected = true;
  }

  disconnect(): void {
    this.connected = false;
  }

  start(at: number): void {
    this.startedAt = at;
  }

  stop(at = 0): void {
    this.stopped += 1;
    this.stoppedAt = at;
  }
}

class FakeContext {
  state: AudioContextState = "running";
  currentTime = 0;
  readonly sampleRate = 100;
  readonly destination = {};
  readonly gains: FakeNode[] = [];
  readonly sources: FakeNode[] = [];
  readonly resume = vi.fn(() => Promise.resolve());
  readonly close = vi.fn(() => Promise.resolve());

  createGain(): FakeNode {
    const node = new FakeNode();
    this.gains.push(node);
    return node;
  }

  createOscillator(): FakeNode {
    const node = new FakeNode();
    this.sources.push(node);
    return node;
  }

  createBufferSource(): FakeNode {
    return this.createOscillator();
  }

  createBiquadFilter(): FakeNode {
    return new FakeNode();
  }

  createBuffer(_channels: number, length: number): unknown {
    const samples = new Float32Array(length);
    return { getChannelData: () => samples };
  }

  asReal(): AudioContext {
    return this as unknown as AudioContext;
  }

  /** Ends every sound, as time passing would. */
  finishAll(): void {
    for (const source of this.sources) {
      source.onended?.();
    }
  }
}

const listeners = new Set<() => void>();
const page = {
  hidden: false,
  visibilityState: "visible",
  addEventListener: (_type: string, handler: () => void): void => {
    listeners.add(handler);
  },
  removeEventListener: (_type: string, handler: () => void): void => {
    listeners.delete(handler);
  },
};

function show(visible: boolean): void {
  page.hidden = !visible;
  page.visibilityState = visible ? "visible" : "hidden";
  for (const listener of listeners) {
    listener();
  }
}

let ctx = new FakeContext();

function createAudio(): TidewrackAudio {
  return new TidewrackAudio(() => ctx.asReal());
}

/** Lets the scheduler run for a while. */
function pass(seconds: number): void {
  for (let i = 0; i < seconds / 0.04; i += 1) {
    ctx.currentTime += 0.04;
    vi.advanceTimersByTime(40);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("document", page);
  ctx = new FakeContext();
  listeners.clear();
  show(true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const SAMPLES: readonly SimEvent[] = [
  { type: "chestStolen" },
  { type: "shotFired", owner: "captain", heavy: false, x: 0, y: 0 },
  { type: "shotFired", owner: "rival", heavy: true, x: 0, y: 0 },
  ...(["wood", "piano", "rival", "water"] as const).map((surface) => ({
    type: "shotLanded" as const,
    surface,
    heavy: true,
    damage: 5,
    x: 0,
    y: 0,
  })),
  ...(["placed", "removed", "holed", "sealed", "wrecked", "destroyed"] as const).map((change) => ({
    type: "partChanged" as const,
    partId: 1,
    kind: "barrel" as const,
    change,
  })),
  ...(["steady", "allHands", "shipshape", "takeFive", "repel"] as const).map((whistle) => ({
    type: "whistled" as const,
    whistle,
  })),
  { type: "splash", x: 0, y: 0 },
  { type: "patchTick", partId: 1, byCaptain: true },
  { type: "ate", crewId: 1 },
  { type: "wentSoggy", crewId: 1, x: 0, y: 0 },
  { type: "fishedOut", crewId: 1 },
  { type: "popped", x: 0, y: 0 },
  { type: "gustWarning", dir: 1 },
  { type: "gust", dir: -1 },
  { type: "dimmed", seconds: 6 },
  { type: "blow", heavy: true, knockedOut: true, x: 0, y: 0 },
  { type: "hookThrown", x: 0, y: 0 },
  { type: "hookCaught", x: 0, y: 0 },
  { type: "hookMissed", x: 0, y: 0 },
  { type: "gained", pips: 3, scrap: 0, grub: 0, cause: "luck" },
  { type: "boardersIncoming", count: 2 },
  { type: "gunJammed", partId: 1 },
  { type: "tideBell" },
  { type: "grapnelReady" },
  { type: "surrendered", rival: "gulls" },
  { type: "finaleStage", stage: 1 },
  { type: "pullFilled" },
  { type: "chestDug", good: true, x: 0 },
  { type: "chestDug", good: false, x: 0 },
  { type: "chestBanked", count: 2 },
  { type: "swamped", corksLeft: 1 },
  { type: "hintShown", hint: "hook" },
  { type: "refused", problem: "cannotAfford" },
];

describe("the score", () => {
  it("fills exactly eight bars in every part", () => {
    expect(LOOP_STEPS).toBe(8 * STEPS_PER_BAR);
    for (const plan of Object.values(MOODS)) {
      for (const at of [leadAt, bassAt]) {
        let lastEnd = 0;
        for (let step = 0; step < LOOP_STEPS; step += 1) {
          const note = at(plan, step);
          if (note) {
            expect(step).toBeGreaterThanOrEqual(lastEnd);
            lastEnd = step + note.steps;
            expect(note.hz).toBeGreaterThan(30);
            expect(note.hz).toBeLessThan(700);
          }
          expect(at(plan, step + LOOP_STEPS)).toBe(note);
        }
        expect(lastEnd).toBeLessThanOrEqual(LOOP_STEPS);
        expect(lastEnd).toBeGreaterThan(LOOP_STEPS - STEPS_PER_BAR);
      }
    }
  });

  it("knows its notes", () => {
    expect(noteHz("A4")).toBe(440);
    expect(noteHz("A3")).toBe(220);
    expect(noteHz("C4")).toBeCloseTo(261.63, 1);
    expect(noteHz("F#4")).toBeCloseTo(369.99, 1);
    expect(
      expandMotif([
        ["A4", 2],
        [null, 1],
      ]),
    ).toEqual([{ hz: 440, steps: 2 }, null, null]);
  });
});

describe("the band", () => {
  it("plays every mood, at its own tempo", () => {
    const audio = createAudio();
    audio.start();
    audio.start();
    expect(audio.isRunning).toBe(true);
    const counts = new Map<MusicMood, number>();
    for (const mood of ["quay", "sailing", "battle", "brawl", "dig", "finale"] as const) {
      for (let region = 0; region < 3; region += 1) {
        audio.setMood(mood, region, false);
        pass(4);
        expect(audio.currentMood).toBe(mood);
      }
      const before = ctx.sources.length;
      pass(6);
      counts.set(mood, ctx.sources.length - before);
    }
    expect(counts.get("battle")).toBeGreaterThan(counts.get("sailing") ?? 0);
    expect(counts.get("dig")).toBeGreaterThan(0);
    audio.dispose();
  });

  it("changes mood on a bar line, with a cross-fade", () => {
    const audio = createAudio();
    audio.start();
    audio.setMood("sailing", 0, false);
    pass(3);
    audio.setMood("battle", 0, false);
    expect(audio.currentMood).toBe("sailing");
    pass(2);
    expect(audio.currentMood).toBe("battle");
    const [, , first, second] = ctx.gains;
    const last = (node: FakeNode | undefined): number | undefined => node?.gain.calls.at(-1)?.value;
    expect([last(first), last(second)].sort()).toEqual([0, 1]);
    const ramps = first?.gain.calls.map((call) => call.name) ?? [];
    expect(ramps.slice(-3)).toEqual(["cancel", "set", "linear"]);
    audio.setMood("silent", 0, false);
    pass(3);
    const silentFrom = ctx.sources.length;
    pass(4);
    expect(ctx.sources).toHaveLength(silentFrom);
  });

  it("never jumps in level, however fast the moods come", () => {
    const audio = createAudio();
    audio.start();
    const moods = ["brawl", "battle", "silent", "quay", "dig", "finale", "sailing"] as const;
    const groups = ctx.gains.slice(2, 4);
    let last = groups.map((group) => group.gain.value);
    let heard = 0;
    for (let i = 0; i < 1500; i += 1) {
      // Asks for something else all the time, so each change comes at the first bar line it can.
      audio.setMood(moods[Math.floor(i / 5) % moods.length] ?? "quay", 0, false);
      const from = ctx.currentTime;
      pass(0.04);
      for (let part = 1; part <= 8; part += 1) {
        const levels = groups.map((group) => group.gain.levelAt(from + (part / 8) * 0.04));
        levels.forEach((level, index) => {
          // A whole fade takes 0.6 s, so 5 ms moves it by less than a hundredth.
          expect(Math.abs(level - (last[index] ?? 0))).toBeLessThan(0.01);
        });
        last = levels;
      }
      heard = Math.max(heard, ...last);
    }
    expect(heard).toBe(1);
    audio.dispose();
  });

  it("writes no notes while the music is off, and picks up when it is back", () => {
    const audio = createAudio();
    audio.start();
    audio.setMood("battle", 0, false);
    pass(3);
    audio.setVolumes(0, 5);
    pass(0.2);
    const before = ctx.sources.length;
    audio.setMood("dig", 0, false);
    pass(6);
    expect(ctx.sources).toHaveLength(before);
    expect(audio.currentMood).toBe("dig");
    // Effects have a volume of their own.
    audio.handleEvents([{ type: "refused", problem: "cannotAfford" }]);
    expect(ctx.sources).toHaveLength(before + 2);
    audio.setVolumes(5, 5);
    pass(3);
    expect(ctx.sources.length).toBeGreaterThan(before + 2);
    audio.dispose();
  });

  it("drops the tune when the crew is glum, and hurries at the tide bell", () => {
    const audio = createAudio();
    audio.start();
    const countOver = (seconds: number): number => {
      const before = ctx.sources.length;
      pass(seconds);
      return ctx.sources.length - before;
    };
    audio.setMood("dig", 0, true);
    pass(4);
    expect(countOver(8)).toBe(0);
    audio.setMood("dig", 0, false);
    pass(4);
    const calm = countOver(12);
    audio.handleEvents([{ type: "tideBell" }]);
    expect(countOver(12)).toBeGreaterThan(calm + 10);
  });

  it("stops while the page is hidden and comes back after", () => {
    const audio = createAudio();
    audio.start();
    audio.setMood("battle", 0, false);
    pass(3);
    show(false);
    const before = ctx.sources.length;
    pass(3);
    expect(ctx.sources).toHaveLength(before);
    show(true);
    pass(1);
    expect(ctx.sources.length).toBeGreaterThan(before);
    audio.stop();
    expect(audio.isRunning).toBe(false);
    expect(listeners.size).toBe(0);
    const after = ctx.sources.length;
    pass(2);
    expect(ctx.sources).toHaveLength(after);
  });

  it("does not start playing on a hidden page", () => {
    show(false);
    const audio = createAudio();
    audio.start();
    audio.setMood("battle", 0, false);
    pass(3);
    expect(ctx.sources).toHaveLength(0);
    show(true);
    pass(1);
    expect(ctx.sources.length).toBeGreaterThan(0);
    audio.dispose();
  });
});

describe("the noises", () => {
  it("have something to play for each event that matters", () => {
    for (const event of SAMPLES) {
      ctx = new FakeContext();
      const audio = createAudio();
      audio.start();
      audio.handleEvents([event]);
      expect(ctx.sources.length, event.type).toBeGreaterThan(0);
      for (const source of ctx.sources) {
        expect(source.startedAt).toBeGreaterThanOrEqual(0);
        expect(source.stopped).toBe(1);
      }
      ctx.finishAll();
      expect(ctx.sources.every((source) => !source.connected)).toBe(true);
      audio.dispose();
    }
  });

  it("say nothing about losses, or events with no sound", () => {
    const audio = createAudio();
    audio.start();
    audio.handleEvents([
      { type: "gained", pips: -3, scrap: 0, grub: 0, cause: "wages" },
      { type: "phaseChanged", from: "chart", to: "sailing" },
    ]);
    audio.handleEvents([]);
    expect(ctx.sources).toHaveLength(0);
  });

  it("keep up with real, noisy play without leaking a voice", () => {
    const audio = createAudio();
    audio.start();
    for (const pose of ["boarders", "brawl", "dig", "finale3"] as const) {
      const state = createPose(pose);
      audio.setCrew(state.run.crew);
      const events: SimEvent[] = [];
      for (let i = 0; i < 20 * 60; i += 1) {
        events.length = 0;
        stepGame(state, { ...neutralIntent(), workHeld: true }, STEP_SEC, events);
        audio.handleEvents(events);
      }
    }
    expect(ctx.sources.length).toBeGreaterThan(12);
    ctx.finishAll();
    expect(ctx.sources.every((source) => !source.connected)).toBe(true);
  });

  it("give each animal its own voice, but not all at once", () => {
    const { crew } = createPose("fight").run;
    const [member] = crew;
    if (!member) {
      throw new Error("no crew");
    }
    const audio = createAudio();
    audio.start();
    const heard = new Set<string>();
    for (const species of ["otter", "puffin", "crab", "toad", "hedgehog"] as const) {
      audio.setCrew([{ ...member, species }]);
      const before = ctx.sources.length;
      const change: SimEvent = { type: "jobChanged", crewId: member.id, job: "guns" };
      audio.handleEvents([change, change]);
      const fresh = ctx.sources.slice(before);
      expect(fresh.length).toBeGreaterThan(0);
      heard.add(
        fresh.map((source) => `${source.type}${String(source.frequency.calls[0]?.value)}`).join(),
      );
      ctx.finishAll();
      ctx.currentTime += 2;
    }
    expect(heard.size).toBe(5);
    audio.setCrew([]);
    audio.handleEvents([{ type: "jobChanged", crewId: 77, job: "guns" }]);
    expect(ctx.sources.at(-1)?.startedAt).toBeGreaterThan(0);
  });

  it("never pile up beyond twelve voices", () => {
    const audio = createAudio();
    audio.start();
    const quiet: SimEvent = { type: "hookMissed", x: 0, y: 0 };
    audio.handleEvents(Array.from({ length: 40 }, () => quiet));
    expect(ctx.sources).toHaveLength(12);
    audio.handleEvents([{ type: "swamped", corksLeft: 0 }]);
    expect(ctx.sources).toHaveLength(14);
    expect(ctx.sources.filter((source) => source.stopped === 2)).toHaveLength(2);
    ctx.finishAll();
    audio.handleEvents([quiet]);
    expect(ctx.sources).toHaveLength(15);
  });

  it("fade a voice out before its place is taken", () => {
    const audio = createAudio();
    audio.start();
    const quiet: SimEvent = { type: "hookMissed", x: 0, y: 0 };
    audio.handleEvents(Array.from({ length: 12 }, () => quiet));
    ctx.currentTime = 0.05;
    const [level] = ctx.gains.slice(4);
    const loud = level?.gain.value ?? 0;
    expect(loud).toBeGreaterThan(0.01);
    audio.handleEvents([{ type: "swamped", corksLeft: 0 }]);
    expect(level?.gain.calls.slice(-3).map((call) => call.name)).toEqual([
      "cancel",
      "set",
      "linear",
    ]);
    expect(level?.gain.value).toBeCloseTo(loud);
    const stoppedAt = ctx.sources[0]?.stoppedAt ?? 0;
    expect(stoppedAt).toBeGreaterThan(0.05);
    expect(stoppedAt).toBeLessThan(0.08);
    expect(level?.gain.levelAt(stoppedAt)).toBe(0);
  });
});

describe("the context", () => {
  it("is shared, and never closed", () => {
    const audio = createAudio();
    audio.start();
    audio.handleEvents(SAMPLES);
    audio.dispose();
    audio.dispose();
    expect(ctx.close).not.toHaveBeenCalled();
    expect(ctx.gains.slice(0, 4).every((node) => !node.connected)).toBe(true);
    expect(audio.isRunning).toBe(false);
    audio.start();
    expect(audio.isRunning).toBe(true);
    audio.dispose();
  });

  it("is our own to close when nobody shares one", () => {
    const own = new FakeContext();
    vi.stubGlobal("window", {
      AudioContext: function Ctor() {
        return own;
      },
    });
    const audio = new TidewrackAudio();
    audio.start();
    audio.dispose();
    expect(own.close).toHaveBeenCalledTimes(1);
  });

  it("can be missing altogether", () => {
    const audio = new TidewrackAudio(() => null);
    expect(() => {
      audio.start();
      audio.setVolumes(3, 3);
      audio.setMood("battle", 1, false);
      audio.handleEvents(SAMPLES);
      audio.dispose();
    }).not.toThrow();
    expect(audio.isRunning).toBe(false);
  });

  it("gets nothing queued while it is asleep, only a nudge", () => {
    ctx.state = "suspended";
    ctx.resume.mockImplementation(() => Promise.reject(new Error("not yet")));
    const audio = createAudio();
    audio.setMood("battle", 0, false);
    audio.start();
    audio.setVolumes(2, 5);
    audio.handleEvents(SAMPLES);
    pass(2);
    expect(ctx.sources).toHaveLength(0);
    expect(ctx.resume).toHaveBeenCalled();
    const [music, effects] = ctx.gains;
    expect(music?.gain.calls).toHaveLength(0);
    ctx.state = "running";
    pass(0.4);
    expect(music?.gain.calls.at(-1)?.value).toBeCloseTo(0.06);
    expect(effects?.gain.calls.at(-1)?.value).toBeCloseTo(0.45);
    expect(ctx.sources.length).toBeGreaterThan(0);
  });

  it("is left alone once closed", () => {
    ctx.state = "closed";
    const audio = createAudio();
    audio.start();
    audio.handleEvents(SAMPLES);
    pass(1);
    expect(ctx.sources).toHaveLength(0);
    expect(ctx.resume).not.toHaveBeenCalled();
  });

  it("clamps the volume and never jumps", () => {
    const audio = createAudio();
    audio.start();
    audio.setVolumes(99, -4);
    const [music, effects] = ctx.gains;
    expect(music?.gain.calls.map((call) => call.name)).toEqual(["cancel", "set", "linear"]);
    expect(music?.gain.calls.at(-1)?.value).toBeCloseTo(0.3);
    expect(effects?.gain.calls.at(-1)?.value).toBe(0);
  });
});
