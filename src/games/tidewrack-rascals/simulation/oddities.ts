/** One-screen choices. The first option is always free. */
import { nextRandom } from "../../../shared/gameMath.ts";
import type { GameState, OddityId, SimEvent } from "../contracts.ts";
import { changeCheer } from "./crew.ts";

interface OddityOption {
  readonly label: string;
  readonly stakes: string;
  /** 1 = certain. */
  readonly odds: number;
  readonly free: boolean;
}

export interface OddityText {
  readonly title: string;
  readonly body: string;
  readonly options: readonly OddityOption[];
}

function free(label: string, stakes: string): OddityOption {
  return { label, stakes, odds: 1, free: true };
}

function deal(label: string, stakes: string, odds = 1): OddityOption {
  return { label, stakes, odds, free: false };
}

export const ODDITIES: Readonly<Record<OddityId, OddityText>> = {
  wardrobeGuest: {
    title: "A Wardrobe, Occupied",
    body: "It drifts past, doors shut. Someone inside is humming.",
    options: [
      free("Wave politely", "Everyone +2 Cheer"),
      deal("Knock", "+14 pips, or everyone -4 Cheer", 0.6),
      deal("Tow it", "-2 grub, +9 scrap"),
    ],
  },
  gooseToll: {
    title: "The Goose Toll",
    body: "It has a little hat. It is official.",
    options: [
      free("Row the long way", "Everyone -3 Cheer"),
      deal("Pay the goose", "-8 pips, everyone +6 Cheer"),
      deal("Honk back", "+16 pips, or Water +15", 0.5),
    ],
  },
  lonelyKeeper: {
    title: "A Lonely Keeper",
    body: "He has made too much soup. He has set out bowls.",
    options: [
      free("Wave at the lamp", "Nothing happens, warmly"),
      deal("Stay for soup", "Everyone +30 Belly, Water +5"),
      deal("Trade a few planks", "-6 scrap, +14 pips"),
    ],
  },
  notBees: {
    title: 'Crate Marked "Not Bees"',
    body: "The writing is very insistent. The crate is very warm.",
    options: [
      free("Leave it be", "Nothing happens"),
      deal("Open it", "+16 scrap, or everyone -8 Cheer", 0.65),
      deal("Sell it as seen", "+7 pips"),
    ],
  },
};

interface Outcome {
  readonly text: string;
  readonly pips?: number;
  readonly scrap?: number;
  readonly grub?: number;
  readonly cheer?: number;
  readonly belly?: number;
  readonly water?: number;
}

type Branch = readonly [good: Outcome, bad?: Outcome];

const OUTCOMES: Readonly<Record<OddityId, readonly Branch[]>> = {
  wardrobeGuest: [
    [{ text: "The humming gets a little happier.", cheer: 2 }],
    [
      { text: "A hand passes out a purse, then shuts the door.", pips: 14 },
      { text: "A voice says it is engaged. Everyone is mortified.", cheer: -4 },
    ],
    [{ text: "The guest steps out at the shallows and leaves the timber.", grub: -2, scrap: 9 }],
  ],
  gooseToll: [
    [{ text: "The goose watches you go. It writes something down.", cheer: -3 }],
    [{ text: "You are given a receipt. It is a feather. It is lovely.", pips: -8, cheer: 6 }],
    [
      { text: "The goose respects this enormously, and pays you.", pips: 16 },
      { text: "The goose has colleagues. They splash.", water: 15 },
    ],
  ],
  lonelyKeeper: [
    [{ text: "The lamp blinks twice. That is a wave, from a lamp." }],
    [{ text: "It is good soup. Some of it ends up in the raft.", belly: 30, water: 5 }],
    [{ text: "He is building a second chair, just in case.", scrap: -6, pips: 14 }],
  ],
  notBees: [
    [{ text: "It hums at you as it goes by. Definitely not bees." }],
    [
      { text: "It is not bees. It is hinges. Beautiful hinges.", scrap: 16 },
      { text: "It is wasps. Technically, the label was honest.", cheer: -8 },
    ],
    [{ text: "The buyer asks no questions. You answer none.", pips: 7 }],
  ],
};

function canAfford(state: GameState, outcome: Outcome): boolean {
  const { run } = state;
  return (
    run.pips + (outcome.pips ?? 0) >= 0 &&
    run.scrap + (outcome.scrap ?? 0) >= 0 &&
    run.grub + (outcome.grub ?? 0) >= 0
  );
}

/** For greying out an option on the card. */
export function canAffordOddity(state: GameState, option: number): boolean {
  const { oddity } = state;
  const branch = oddity ? OUTCOMES[oddity.id][option] : undefined;
  return branch !== undefined && canAfford(state, branch[0]);
}

/** Applies a choice. False when it was already made, unknown or unaffordable. */
export function resolveOddity(state: GameState, option: number, out: SimEvent[]): boolean {
  const { oddity, run } = state;
  if (!oddity || oddity.chosen >= 0 || !canAffordOddity(state, option)) {
    return false;
  }
  const text = ODDITIES[oddity.id];
  const branch = OUTCOMES[oddity.id][option];
  const choice = text.options[option];
  if (!branch || !choice) {
    return false;
  }
  const [good, bad] = branch;
  const outcome = bad && nextRandom(run.rng) >= choice.odds ? bad : good;
  const pips = outcome.pips ?? 0;
  const scrap = outcome.scrap ?? 0;
  const grub = outcome.grub ?? 0;
  run.pips += pips;
  run.scrap += scrap;
  run.grub += grub;
  if (pips !== 0 || scrap !== 0 || grub !== 0) {
    out.push({ type: "gained", pips, scrap, grub, cause: text.title });
  }
  // Oddities can soak you, but never sink you: there is no way to bail on this screen.
  run.water = Math.max(run.water, Math.min(MAX_ODDITY_WATER, run.water + (outcome.water ?? 0)));
  for (const member of run.crew) {
    member.belly = Math.min(100, member.belly + (outcome.belly ?? 0));
    if (outcome.cheer !== undefined) {
      changeCheer(member, outcome.cheer, text.title, out);
    }
  }
  oddity.chosen = option;
  oddity.outcomeText = outcome.text;
  return true;
}

const MAX_ODDITY_WATER = 95;
