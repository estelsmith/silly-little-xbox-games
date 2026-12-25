/** Plain words for things the player is about to choose. No numbers are typed in here. */
import {
  APTITUDE,
  DANGER_DAMAGE,
  DANGER_LOOT,
  DANGER_NERVE,
  DIFFICULTY,
  DIG_GOOD_SPOTS,
  DIG_SEC,
  PAY_PER_CREW,
  REGIONS,
  RETREAT_SCRAP_LOSS,
  SHORT_PAY_SHARE,
  STOAT_DAMAGE,
} from "../config.ts";
import type {
  ChartNodeKind,
  DifficultyId,
  IconId,
  JobId,
  RivalId,
  RunState,
  SpeciesId,
  WhistleId,
} from "../contracts.ts";
import { chestWorth, createDig } from "../simulation/dig.ts";
import { ODDITIES } from "../simulation/oddities.ts";

export const RIVAL_NAMES: Readonly<Record<RivalId, string>> = {
  gulls: "Buttoned Gulls",
  stoats: "Gumboot Stoats",
  hushmoths: "Hushmoths",
  wrens: "Hester's Wrens",
};

const RIVAL_HABITS: Readonly<Record<RivalId, string>> = {
  gulls: "Paperwork jams guns",
  stoats: "They climb aboard",
  hushmoths: "They dim the lights",
  wrens: "They tidy you up",
};

export const NODE_NAMES: Readonly<Record<ChartNodeKind, string>> = {
  fight: "Fight",
  dig: "Dig",
  oddity: "Oddity",
  harbour: "Harbour",
  finale: "Finale",
};

export const DIFFICULTY_NAMES: Readonly<Record<DifficultyId, string>> = {
  breezy: "Breezy",
  blustery: "Blustery",
  barmy: "Barmy",
};

export const SPECIES_NAMES: Readonly<Record<SpeciesId, string>> = {
  otter: "Otter",
  puffin: "Puffin",
  crab: "Crab",
  toad: "Toad",
  hedgehog: "Hedgehog",
};

const KNACKS: Readonly<Record<JobId, string>> = {
  guns: "gunnery",
  patch: "patching",
  bail: "bailing",
  bash: "bashing",
  sails: "sailing",
  eat: "eating",
  sing: "singing",
  idle: "nothing",
};

export function knackText(species: SpeciesId): string {
  return `Good at ${KNACKS[APTITUDE[species]]}`;
}

export const JOB_NAMES: Readonly<Record<JobId, string>> = {
  guns: "a gun",
  patch: "patching",
  bail: "bailing",
  bash: "boarders",
  sails: "a sail",
  eat: "dinner",
  sing: "a song",
  idle: "nothing",
};

const UNMET_VERB: Readonly<Record<JobId, string>> = {
  guns: "fire",
  patch: "patch",
  bail: "bail",
  bash: "bash",
  sails: "sail",
  eat: "eat",
  sing: "sing",
  idle: "idle",
};

/** Said on the raft when a job is waiting and nobody is free, or too few are at it already. */
export function unmetText(job: JobId, isStarted: boolean): string {
  return `${isStarted ? "Too few" : "Nobody"} to ${UNMET_VERB[job]}`;
}

/** "Uncle Brisket" is Uncle to nobody, so titles keep their second word. */
export function firstName(name: string): string {
  const [first = name, second] = name.split(" ");
  return second && TITLES.has(first) ? name : first;
}
const TITLES: ReadonlySet<string> = new Set(["Uncle", "Old", "The"]);

interface WhistleInfo {
  readonly name: string;
  readonly effect: string;
  readonly icon: IconId;
  readonly key: string;
}

export const WHISTLES: Readonly<Record<WhistleId, WhistleInfo>> = {
  steady: { name: "Steady", effect: "Crew decide", icon: "idle", key: "" },
  allHands: { name: "All Hands", effect: "Guns first", icon: "guns", key: "1" },
  shipshape: { name: "Shipshape", effect: "Patch and bail", icon: "patch", key: "2" },
  takeFive: { name: "Take Five", effect: "Eat and sing", icon: "eat", key: "3" },
  repel: { name: "Repel", effect: "Bash boarders", icon: "bash", key: "4" },
};

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

export function signed(value: number): string {
  return value >= 0 ? `+${String(value)}` : `-${String(-value)}`;
}

/** 1:05 */
export function clockText(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, "0")}`;
}

interface NodeForecast {
  readonly title: string;
  readonly risk: readonly [string, string];
  readonly reward: readonly [string, string];
}

/** Risk and reward for one packet on the chart, in lines short enough for its card. */
export function forecastNode(run: RunState, column: number, index: number): NodeForecast | null {
  const node = run.chart[column]?.nodes[index];
  const region = REGIONS[run.chart[column]?.region ?? 0];
  if (!node || !region) {
    return null;
  }
  switch (node.kind) {
    case "fight": {
      const rival = node.rival ?? region.rivals[0] ?? "gulls";
      const stoats = rival === "stoats";
      const guns = Math.max(1, region.rivalGuns - (stoats ? 1 : 0));
      const hit = Math.round(
        region.rivalDamage *
          (DANGER_DAMAGE[node.danger] ?? 1) *
          DIFFICULTY[run.difficulty].damage *
          (stoats ? STOAT_DAMAGE : 1),
      );
      const loot = DANGER_LOOT[node.danger] ?? 1;
      const nerve = Math.round(region.nerve * (DANGER_NERVE[node.danger] ?? 1));
      return {
        title: RIVAL_NAMES[rival],
        risk: [
          `${plural(guns, "gun")}, ${String(hit)} a hit, ${String(nerve)} nerve`,
          RIVAL_HABITS[rival],
        ],
        reward: [
          `+${String(Math.round(region.fightPips * loot))} pips, +${String(Math.round(region.fightScrap * loot))} scrap`,
          `Flee: lose ${String(RETREAT_SCRAP_LOSS * 100)}% of scrap`,
        ],
      };
    }
    case "dig": {
      const there: RunState = { ...run, columnIndex: column, chosenNode: index, rng: { value: 1 } };
      const worth = chestWorth(there);
      const geese = createDig(there).geese.length;
      return {
        title: "Windfall Island",
        risk: [
          plural(geese, "chest-thieving goose", "chest-thieving geese"),
          `The tide wins in ${String(DIG_SEC)} s`,
        ],
        reward: [
          `${String(DIG_GOOD_SPOTS)} chests to find, each:`,
          `${String(worth.pips)} pips, ${String(worth.scrap)} scrap, ${String(worth.grub)} grub`,
        ],
      };
    }
    case "oddity":
      return {
        title: ODDITIES[node.oddity ?? "notBees"].title,
        risk: ["No fighting. One choice", "One way out is always safe"],
        reward: ["Pips, scrap or Cheer", "Odds shown before you pick"],
      };
    case "harbour":
      return {
        title: region.harbour,
        risk: [
          `Share-out due: ${plural(PAY_PER_CREW * run.crew.length, "pip")}`,
          "Short pay costs Cheer",
        ],
        reward: ["Hire, mend, swap and build", "Take your time"],
      };
    case "finale":
      return {
        title: "Dame Hester Quillfeather",
        risk: [
          "Three stages, no running away",
          run.finaleStage > 0
            ? `You reached stage ${String(run.finaleStage + 1)}`
            : "Barrels, then wrens",
        ],
        reward: ["Break The Long Spoon", "Keep the sea in the sea"],
      };
  }
}

export function wageFor(run: RunState): { readonly full: number; readonly short: number } {
  const full = PAY_PER_CREW * run.crew.length;
  return { full, short: Math.min(run.pips, Math.floor(full * SHORT_PAY_SHARE)) };
}

/** What each kind of weather means, in one breath. */
export function difficultyText(id: DifficultyId): string {
  const { corks, damage } = DIFFICULTY[id];
  const change = Math.round((damage - 1) * 100);
  const hits =
    change === 0
      ? "Rivals hit as hard as they like."
      : `Rivals hit ${String(Math.abs(change))}% ${change < 0 ? "softer" : "harder"}.`;
  return `${hits} You start with ${plural(corks, "Lucky Cork")}. Applies to the next voyage.`;
}
