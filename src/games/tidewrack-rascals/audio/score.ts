/** The tunes, as plain data. Written for this game. One step is one eighth note; six to a bar. */
import type { MusicMood } from "../contracts.ts";

export const STEPS_PER_BAR = 6;
export const LOOP_STEPS = 48;

/** [note, or null for a rest; length in steps] */
type Motif = readonly (readonly [string | null, number])[];

/** Bouncy, lopsided, and never quite lands where it means to. D Dorian. */
const RASCALS: Motif = [
  ["D4", 2],
  ["A4", 1],
  ["G4", 1],
  [null, 1],
  ["F4", 1],
  ["E4", 2],
  ["C4", 1],
  ["E4", 3],
  ["F4", 1],
  ["G4", 1],
  ["F4", 1],
  ["D5", 2],
  ["C5", 1],
  ["A4", 4],
  [null, 2],
  ["B4", 2],
  ["G4", 1],
  ["A4", 1],
  [null, 1],
  ["E4", 1],
  ["F4", 2],
  ["D4", 1],
  ["C4", 2],
  ["E4", 1],
  ["G4", 1],
  ["F4", 1],
  ["E4", 1],
  ["A3", 2],
  ["C4", 1],
  ["D4", 4],
  [null, 2],
];

/** Prim little steps with the corners pressed flat. B minor. */
const HESTER: Motif = [
  ["B4", 1],
  [null, 1],
  ["F#4", 1],
  ["G4", 1],
  ["F#4", 1],
  [null, 1],
  ["A#4", 1],
  [null, 1],
  ["E4", 1],
  ["F#4", 1],
  ["C#5", 1],
  [null, 1],
  ["D5", 1],
  ["C#5", 1],
  ["B4", 1],
  [null, 1],
  ["G4", 2],
  ["F#4", 3],
  [null, 3],
  ["E4", 1],
  [null, 1],
  ["G4", 1],
  ["B4", 1],
  ["A#4", 1],
  [null, 1],
  ["F#4", 1],
  [null, 1],
  ["D4", 1],
  ["E4", 1],
  ["F#4", 1],
  [null, 1],
  ["G4", 1],
  ["E4", 1],
  ["C#4", 1],
  [null, 1],
  ["A#3", 2],
  ["B3", 4],
  [null, 2],
];

/** Tuba: root and answer, one bar each. */
const RASCALS_BASS: readonly (readonly [string, string])[] = [
  ["D2", "A2"],
  ["C2", "G2"],
  ["F2", "A2"],
  ["A1", "E2"],
  ["G2", "D2"],
  ["F2", "C2"],
  ["C2", "E2"],
  ["D2", "D2"],
];
const HESTER_BASS: readonly (readonly [string, string])[] = [
  ["B1", "F#2"],
  ["F#2", "C#2"],
  ["B1", "D2"],
  ["F#2", "F#1"],
  ["E2", "G2"],
  ["F#2", "A#1"],
  ["E2", "F#2"],
  ["B1", "B1"],
];

export interface NoteOn {
  readonly hz: number;
  readonly steps: number;
}

const SEMITONES: Readonly<Record<string, number>> = {
  C: 0,
  "C#": 1,
  D: 2,
  "D#": 3,
  E: 4,
  F: 5,
  "F#": 6,
  G: 7,
  "G#": 8,
  A: 9,
  "A#": 10,
  B: 11,
};

/** Scientific pitch to hertz: "A4" is 440. */
export function noteHz(note: string): number {
  const semitone = SEMITONES[note.slice(0, -1)] ?? 0;
  const octave = Number(note.slice(-1));
  return 440 * Math.pow(2, (semitone - 9) / 12 + octave - 4);
}

/** One entry per step: the note that starts there, or null. */
export function expandMotif(motif: Motif): readonly (NoteOn | null)[] {
  const steps: (NoteOn | null)[] = [];
  for (const [note, length] of motif) {
    steps.push(note === null ? null : { hz: noteHz(note), steps: length });
    for (let i = 1; i < length; i += 1) {
      steps.push(null);
    }
  }
  return steps;
}

function expandBass(bars: readonly (readonly [string, string])[]): readonly (NoteOn | null)[] {
  return expandMotif(
    bars.flatMap(([root, answer]) => [
      [root, 2] as const,
      [null, 1] as const,
      [answer, 3] as const,
    ]),
  );
}

const TUNES = {
  rascals: { lead: expandMotif(RASCALS), bass: expandBass(RASCALS_BASS) },
  hester: { lead: expandMotif(HESTER), bass: expandBass(HESTER_BASS) },
} as const;

export type LeadVoice = "squeezebox" | "stab" | "bottle" | "pluck";

export interface MoodPlan {
  readonly tune: keyof typeof TUNES;
  readonly stepSec: number;
  readonly lead: LeadVoice;
  readonly bass: boolean;
  readonly washboard: boolean;
  /** Bottle-blow echoes of the lead, a bar behind. */
  readonly answers: boolean;
}

/** Seconds per eighth note, with three eighths to the beat. */
function lilting(beatsPerMinute: number): number {
  return 20 / beatsPerMinute;
}

export const MOODS: Readonly<Record<Exclude<MusicMood, "silent">, MoodPlan>> = {
  quay: {
    tune: "rascals",
    stepSec: lilting(80),
    lead: "bottle",
    bass: true,
    washboard: false,
    answers: false,
  },
  sailing: {
    tune: "rascals",
    stepSec: lilting(92),
    lead: "squeezebox",
    bass: true,
    washboard: false,
    answers: false,
  },
  battle: {
    tune: "rascals",
    stepSec: lilting(112),
    lead: "squeezebox",
    bass: true,
    washboard: true,
    answers: true,
  },
  brawl: {
    tune: "rascals",
    stepSec: lilting(124),
    lead: "stab",
    bass: true,
    washboard: true,
    answers: false,
  },
  dig: {
    tune: "rascals",
    stepSec: lilting(92),
    lead: "pluck",
    bass: false,
    washboard: false,
    answers: false,
  },
  finale: {
    tune: "hester",
    stepSec: 30 / 126,
    lead: "stab",
    bass: true,
    washboard: true,
    answers: true,
  },
};

export function leadAt(plan: MoodPlan, step: number): NoteOn | null {
  return TUNES[plan.tune].lead[step % LOOP_STEPS] ?? null;
}

export function bassAt(plan: MoodPlan, step: number): NoteOn | null {
  return TUNES[plan.tune].bass[step % LOOP_STEPS] ?? null;
}
