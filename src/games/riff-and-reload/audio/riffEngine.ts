// Deterministic DOOM / Death Metal Riff Engine in D Phrygian Dominant
export const DROP_D_ROOT_HZ = 73.42; // D2

// D Phrygian Dominant scale intervals in semitones: D, Eb, F#, G, A, Bb, C
export const PHRYGIAN_DOMINANT_SEMITONES: readonly number[] = [0, 1, 4, 5, 7, 8, 10];

// Core 16-step binary syncopated djent rhythmic mask (1 = accented riff hit, 0 = rest or gallop fill)
export const CORE_RIFF_MASK: readonly (0 | 1)[] = [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 0, 0];

// 4 rotating 2-bar (32-step) chromatic D Phrygian Dominant + tritone riff contours (semitones above D2)
// Gives a full 8-bar (~12s) evolving riff cycle without any random note noodle.
const RIFF_CONTOURS: readonly (readonly number[])[] = [
  // Phrase 0: Stalking Phrygian grind (D -> Eb -> D -> G -> F# -> Eb)
  [0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 5, 0, 0, 4, 1, 0, 0, 0, 1, 0, 0, 6, 0, 5, 0, 0, 4, 0, 0, 1, 0],
  // Phrase 1: Evil Tritone / Ab2 DOOM stomp (D -> Ab -> G -> D -> Bb -> A)
  [0, 0, 0, 6, 0, 0, 5, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 8, 0, 0, 7, 0, 6, 0, 0, 5, 0, 0, 1, 0],
  // Phrase 2: Climbing Phrygian Dominant menace (D -> Eb -> F# -> G -> A -> Bb -> C)
  [0, 0, 0, 1, 0, 0, 4, 0, 5, 0, 0, 7, 0, 0, 5, 4, 0, 0, 0, 8, 0, 0, 7, 0, 10, 0, 0, 8, 0, 0, 7, 6],
  // Phrase 3: Descending Death Metal turnaround (A -> Ab -> G -> F# -> Eb -> D)
  [7, 0, 0, 6, 0, 0, 5, 0, 4, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 4, 0, 6, 0, 0, 5, 0, 0, 1, 0],
];

// 2-bar quantized lead arpeggio base degrees in PHRYGIAN_DOMINANT_SEMITONES
const LEAD_PHRASE_BASE_DEGREES: readonly number[] = [0, 1, 4, 5, 3, 2, 5, 1];
// Triplet-feel Phrygian Dominant arpeggio offset pattern across 16 steps (null = rest)
const LEAD_STEP_OFFSETS: readonly (number | null)[] = [
  0,
  null,
  2,
  1,
  null,
  3,
  2,
  null,
  4,
  3,
  null,
  2,
  1,
  null,
  0,
  null,
];

export type IntensityTier = 0 | 1 | 2 | 3;

export interface GuitarStepPlan {
  readonly freq: number;
  readonly includeFifth: boolean;
  readonly palmMute: boolean;
  readonly accent: boolean;
  readonly durationSteps: number;
}

export interface LeadStepPlan {
  readonly freq: number;
  readonly harmonyFreq: number;
  readonly durationSteps: number;
}

export interface DrumStepPlan {
  readonly kick: boolean;
  readonly snare: boolean;
  readonly hihat: boolean;
  readonly hihatAccent: boolean;
  readonly crash: boolean;
  readonly china: boolean;
  readonly tomHi: boolean;
  readonly tomLo: boolean;
}

export interface StepPlan {
  readonly stepInBar: number;
  readonly barInPhrase: number; // 0..1 within 2-bar boundary
  readonly barInCycle: number; // 0..7 within 8-bar cycle
  readonly guitar: GuitarStepPlan | null;
  readonly bassFreq: number | null;
  readonly subDrop: boolean;
  readonly drums: DrumStepPlan;
  readonly lead: LeadStepPlan | null;
}

export function semitoneToHz(rootHz: number, semitones: number): number {
  return rootHz * Math.pow(2, semitones / 12);
}

export function computeTargetTier(
  intensity: number,
  bossMode: boolean,
  overdriveMode: boolean,
): IntensityTier {
  if (bossMode || overdriveMode || intensity >= 0.85) {
    return 3;
  }
  if (intensity >= 0.6) {
    return 2;
  }
  if (intensity >= 0.3) {
    return 1;
  }
  return 0;
}

export function evaluateRiffStep(
  stepIndex: number,
  tier: IntensityTier,
  bossMode: boolean,
): StepPlan {
  const stepInBar = stepIndex % 16;
  const stepInTwoBars = stepIndex % 32;
  const barInPhrase = Math.floor(stepInTwoBars / 16);
  const totalBars = Math.floor(stepIndex / 16);
  const barInCycle = totalBars % 8;
  const phraseIdx = Math.floor(barInCycle / 2) % RIFF_CONTOURS.length;
  const contour = RIFF_CONTOURS[phraseIdx] ?? RIFF_CONTOURS[0];
  const maskBit = CORE_RIFF_MASK[stepInBar] ?? 0;

  // In Boss Mode, alternate every 2 bars between Crushing Half-Time Breakdown and Full Double-Kick Chaos
  const isBossBreakdown = bossMode && Math.floor(totalBars / 2) % 2 === 0;
  const isBar4Fill = barInCycle % 4 === 3 && stepInBar >= 12 && tier >= 1;

  // 1. Guitar & Bass Note Selection (Deterministic 16-step mask + Phrygian Dominant contour)
  const contourSemitone = contour?.[stepInTwoBars] ?? 0;
  let guitar: GuitarStepPlan | null = null;
  let bassFreq: number | null = null;

  if (maskBit === 1) {
    const freq = semitoneToHz(DROP_D_ROOT_HZ, contourSemitone);
    const isOpenChord = tier >= 1 && (stepInBar === 0 || stepInBar === 6 || stepInBar === 11);
    guitar = {
      freq,
      includeFifth: tier >= 1,
      palmMute: tier === 0 || !isOpenChord,
      accent: true,
      durationSteps: isOpenChord ? 2 : 1,
    };
    bassFreq = freq;
  } else if (tier >= 2 && !isBossBreakdown) {
    // Tier 2 & 3 (high bullet density / assault): fill mask 0s with relentless 16th-note D2 palm-muted chugs
    const chugSemitone = stepInBar === 14 || stepInBar === 15 ? contourSemitone : 0;
    const freq = semitoneToHz(DROP_D_ROOT_HZ, chugSemitone);
    guitar = {
      freq,
      includeFifth: tier === 3 && stepInBar % 4 === 0,
      palmMute: true,
      accent: false,
      durationSteps: 1,
    };
    if (stepInBar % 2 === 0) {
      bassFreq = freq;
    }
  } else if (isBossBreakdown && (stepInBar === 2 || stepInBar === 10)) {
    // Syncopated double-chug stabs during Boss Half-Time Breakdown
    guitar = {
      freq: DROP_D_ROOT_HZ,
      includeFifth: true,
      palmMute: true,
      accent: true,
      durationSteps: 1,
    };
    bassFreq = DROP_D_ROOT_HZ;
  }

  // Sub-bass impact drops on 2-bar downbeats at Tier 1+ and every Boss breakdown bar-0
  const subDrop = stepInTwoBars === 0 && (tier >= 1 || bossMode);

  // 2. Deterministic Metal Drum Plan (Half-Time -> Driving Thrash -> 16th Double-Kick + Bar-4 Fills)
  let kick = false;
  let snare = false;
  let hihat = false;
  let hihatAccent = false;
  let crash = false;
  let china = false;
  let tomHi = false;
  let tomLo = false;

  if (isBar4Fill) {
    const fillVariant = Math.floor(totalBars / 4) % 3;
    if (fillVariant === 0) {
      snare = stepInBar === 12;
      tomHi = stepInBar === 13 || stepInBar === 14;
      tomLo = stepInBar === 15;
    } else if (fillVariant === 1) {
      kick = stepInBar === 12 || stepInBar === 13;
      snare = stepInBar === 14 || stepInBar === 15;
    } else {
      tomHi = stepInBar === 12;
      kick = stepInBar === 13 || stepInBar === 15;
      tomLo = stepInBar === 14;
      china = stepInBar === 15;
    }
  } else if (tier === 0 || isBossBreakdown) {
    // Half-time crushing stomp: snare on beat 3 (step 8), kicks locked to syncopated mask
    kick = maskBit === 1 || stepInBar === 0 || (isBossBreakdown && stepInBar === 2);
    snare = stepInBar === 8;
    if (isBossBreakdown) {
      china = stepInBar % 4 === 0;
    } else {
      hihat = stepInBar % 4 === 0;
      hihatAccent = stepInBar === 0 || stepInBar === 8;
    }
  } else if (tier === 1) {
    // Driving heavy metal beat: snare on beats 2 & 4 (steps 4 & 12), punchy syncopated kicks
    kick = maskBit === 1 || stepInBar === 0 || stepInBar === 8 || stepInBar === 10;
    snare = stepInBar === 4 || stepInBar === 12;
    hihat = stepInBar % 2 === 0;
    hihatAccent = stepInBar % 4 === 0;
  } else {
    // Tier 2 & 3: Relentless 16th-note double-kick assault + cracking beats 2 & 4 snare
    kick = true;
    snare = stepInBar === 4 || stepInBar === 12;
    hihat = stepInBar % 2 === 0;
    hihatAccent = stepInBar % 4 === 0;
  }

  // Crash / China accents on 2-bar downbeats
  if (stepInTwoBars === 0) {
    if (bossMode || tier === 3) {
      china = true;
    } else {
      crash = true;
    }
  }

  // 3. Tier 3 (Boss / Overdrive) Screaming Octave-Higher Phrygian Dominant Lead Layer
  // Base scale degree updates strictly on 2-bar boundaries (phraseIdx).
  let lead: LeadStepPlan | null = null;
  if (tier === 3) {
    const stepOffset = LEAD_STEP_OFFSETS[stepInBar];
    if (stepOffset !== null && stepOffset !== undefined) {
      const twoBarBlock = Math.floor(totalBars / 2) % LEAD_PHRASE_BASE_DEGREES.length;
      const baseDegree = LEAD_PHRASE_BASE_DEGREES[twoBarBlock] ?? 0;
      const scaleLen = PHRYGIAN_DOMINANT_SEMITONES.length;
      const degreeIdx = (baseDegree + stepOffset) % scaleLen;
      const octaveBump = Math.floor((baseDegree + stepOffset) / scaleLen) * 12;
      const semitones = (PHRYGIAN_DOMINANT_SEMITONES[degreeIdx] ?? 0) + octaveBump;
      // Two octaves above Drop-D root (D4 = 293.66 Hz up to D5+)
      const freq = semitoneToHz(DROP_D_ROOT_HZ * 4, semitones);
      // Harmonized minor/major third above in Phrygian Dominant scale
      const harmIdx = (degreeIdx + 2) % scaleLen;
      const harmOctave = Math.floor((degreeIdx + 2) / scaleLen) * 12;
      const harmSemitones = (PHRYGIAN_DOMINANT_SEMITONES[harmIdx] ?? 0) + octaveBump + harmOctave;
      const harmonyFreq = semitoneToHz(DROP_D_ROOT_HZ * 4, harmSemitones);
      lead = {
        freq,
        harmonyFreq,
        durationSteps: 2,
      };
    }
  }

  return {
    stepInBar,
    barInPhrase,
    barInCycle,
    guitar,
    bassFreq,
    subDrop,
    drums: {
      kick,
      snare,
      hihat,
      hihatAccent,
      crash,
      china,
      tomHi,
      tomLo,
    },
    lead,
  };
}
