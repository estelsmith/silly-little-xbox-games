/** All tuning numbers. Owner: Package 2. Data only, plus types from contracts.ts. */
import type {
  DifficultyId,
  FlotsamKind,
  JobId,
  PartClass,
  PartKind,
  RegionId,
  RivalId,
  SpeciesId,
  WhistleId,
} from "./contracts.ts";

export interface PartSpec {
  readonly name: string;
  readonly partClass: PartClass;
  readonly w: number;
  readonly h: number;
  readonly scrap: number;
  readonly pips: number;
  readonly hp: number;
  readonly buoyancy: number;
  readonly weight: number;
  readonly blurb: string;
}

function part(
  name: string,
  partClass: PartClass,
  size: readonly [number, number],
  cost: readonly [scrap: number, pips: number],
  hp: number,
  buoyancy: number,
  weight: number,
  blurb: string,
): PartSpec {
  const [w, h] = size;
  const [scrap, pips] = cost;
  return { name, partClass, w, h, scrap, pips, hp, buoyancy, weight, blurb };
}

export const PARTS: Readonly<Record<PartKind, PartSpec>> = {
  barrel: part("Barrel Cluster", "float", [1, 1], [6, 0], 30, 10, 1, "Floats. Reliably."),
  bathtub: part("Bathtub", "float", [2, 1], [11, 0], 55, 24, 3, "Floats well, fills fast."),
  doorDeck: part("Door Deck", "deck", [1, 1], [3, 0], 20, 0, 1, "Somebody keeps knocking."),
  pianoLid: part("Piano Lid", "deck", [2, 1], [8, 0], 50, 0, 3, "Tough. Twangs when hit."),
  wardrobe: part("Wardrobe", "room", [1, 2], [9, 0], 40, 0, 3, "Sleeps one."),
  lobber: part("Fruit Lobber", "fixture", [1, 1], [10, 8], 25, 0, 3, "Lobs windfalls."),
  doubleBass: part("Double Bass", "fixture", [2, 1], [18, 20], 35, 0, 5, "Slow. Enormous."),
  bedsheetSail: part(
    "Bedsheet Sail",
    "fixture",
    [1, 2],
    [8, 0],
    20,
    0,
    1,
    "Crewed, it speeds you up.",
  ),
  galley: part("Stockpot Galley", "fixture", [1, 1], [9, 0], 25, 0, 2, "Better dinners."),
  manglePump: part("Mangle Pump", "fixture", [1, 1], [12, 0], 25, 0, 2, "Bails for two."),
  lamp: part("Lamp", "fixture", [1, 1], [5, 0], 15, 0, 1, "Moths can't dim it."),
  gramophone: part("Gramophone", "fixture", [1, 1], [10, 10], 15, 0, 1, "Cheers everyone."),
};

export const PART_ORDER: readonly PartKind[] = [
  "barrel",
  "bathtub",
  "doorDeck",
  "pianoLid",
  "wardrobe",
  "lobber",
  "doubleBass",
  "bedsheetSail",
  "galley",
  "manglePump",
  "lamp",
  "gramophone",
];

/** [kind, col, row] */
export const STARTING_RAFT: readonly (readonly [PartKind, number, number])[] = [
  ["barrel", 3, 0],
  ["barrel", 4, 0],
  ["barrel", 5, 0],
  ["barrel", 6, 0],
  ["doorDeck", 3, 1],
  ["doorDeck", 4, 1],
  ["doorDeck", 5, 1],
  ["doorDeck", 6, 1],
  ["wardrobe", 3, 2],
  ["lobber", 6, 2],
];

export const MAX_SAILS = 2;
export const REFUND_USED = 0.6;
export const MAX_UNDO = 20;
export const BASE_BERTHS = 2;
export const MAX_CREW = 5;

// Movement
export const CREW_WALK = 120;
export const CAPTAIN_WALK = 240;
export const CLAMBER_FACTOR = 0.6;
/** The captain is the one being steered, so climbs briskly and drops off ledges faster still. */
export const CAPTAIN_CLAMBER_FACTOR = 0.8;
export const CAPTAIN_DROP_FACTOR = 1.8;
export const WADE_FACTOR = 3;
export const POP_AFTER_SEC = 3;
export const POP_SEC = 0.35;

// Needs
export const START_CHEER = 65;
export const START_BELLY = 80;
export const HUNGRY_FACE_BELOW = 30;
export const BELLY_PER_SEC = 0.3;
export const EAT_BELOW = 45;
export const MEAL_RAW = 35;
export const MEAL_GALLEY = 55;
export const CHEER_HAPPY = 75;
export const CHEER_GLUM = 30;
export const FISHING_SEC = 20;

// Jobs
export const JOB_THINK_SEC = 0.5;
export const JOB_MIN_HOLD_SEC = 2;
export const JOB_SWITCH_MARGIN = 1.15;
export const JOB_DISTANCE_COST = 2;
export const JOB_UNMET_SEC = 4;
export const APTITUDE_BONUS = 1.5;
export const SAFETY_BAIL_ON = 70;
export const SAFETY_BAIL_OFF = 55;

export const APTITUDE: Readonly<Record<SpeciesId, JobId>> = {
  otter: "sails",
  puffin: "guns",
  crab: "patch",
  toad: "bail",
  hedgehog: "bash",
};

export const WHISTLE_MULT: Readonly<
  Record<WhistleId, Readonly<Record<Exclude<JobId, "idle">, number>>>
> = {
  steady: { guns: 1, patch: 1, bail: 1, bash: 1, sails: 1, eat: 1, sing: 1 },
  allHands: { guns: 2, patch: 0.8, bail: 0.8, bash: 1, sails: 1, eat: 0.5, sing: 0.2 },
  shipshape: { guns: 0.8, patch: 2, bail: 2, bash: 0.7, sails: 1, eat: 1, sing: 0.6 },
  takeFive: { guns: 0.3, patch: 0.5, bail: 0.5, bash: 0.3, sails: 0.5, eat: 2, sing: 2 },
  repel: { guns: 0.7, patch: 0.6, bail: 0.6, bash: 2, sails: 0, eat: 0.3, sing: 0.2 },
};

// Water and repair
export const HOLED_WATER_PER_SEC = 2.2;
export const LEAKY_WATER_PER_SEC = 0.6;
export const LEAKY_BELOW = 0.5;
export const BATHTUB_LEAK_FACTOR = 1.2;
export const LOW_MARGIN = 0.1;
export const LOW_MARGIN_FACTOR = 1.25;
export const BAIL_PER_SEC = 1.8;
export const PATCH_CREW = 5;
export const PATCH_CAPTAIN = 10;
export const FREE_PATCH_CAP = 0.6;
export const SEAL_HP = 10;
export const HP_PER_SCRAP = 6;

// Voyage
export const LEG_SEC = 25;
export const SAIL_LEG_FACTOR = 0.85;
export const FLOTSAM_SLOTS = 6;
export const FLOTSAM_FIRST_SEC = 1.5;
export const FLOTSAM_EVERY_SEC = 4;
export const FLOTSAM_SPEED = 70;
export const FLOTSAM_GIVES: Readonly<
  Record<FlotsamKind, { readonly scrap: number; readonly grub: number }>
> = {
  crate: { scrap: 2, grub: 1 },
  plank: { scrap: 3, grub: 0 },
  fruit: { scrap: 0, grub: 2 },
};
export const HOOK_RANGE = 420;
export const HOOK_OUT_SEC = 0.25;
export const HOOK_BACK_SEC = 0.35;
export const START_PIPS = 30;
export const START_SCRAP = 24;
export const START_GRUB = 12;
export const WASHUP_GRUB = 10;

// Duel
export const GRAVITY = 700;
export const LAUNCH_SPEED = 860;
export const AIM_MIN_DEG = 5;
export const AIM_MAX_DEG = 80;
export const AIM_DEG_PER_SEC = 60;
export const AIM_TURN_DEG_PER_SEC = 240;
export const AIM_START_DEG = 30;
export const CAPTAIN_DAMAGE = 17;
export const CAPTAIN_RELOAD = 2.6;
export const CREW_DAMAGE = 10;
export const CREW_RELOAD = 5;
export const CREW_ACCURACY = 0.72;
export const BASS_DAMAGE = 22;
export const BASS_RELOAD = 8;
export const PUFFIN_ACCURACY = 0.08;
export const RIVAL_RELOAD = 4.6;
export const RIVAL_ACCURACY = 0.7;
export const RIVAL_FLOAT_BIAS = 0.55;
/** Rival lobs are slow and high, so the landing marker always gets its full warning. */
export const RIVAL_FLIGHT_SEC = 1.5;
export const RIVAL_RELOAD_JITTER = 0.8;
export const STOAT_DAMAGE = 0.8;
export const PAPERWORK_CHANCE = 0.35;
export const PAPERWORK_DAMAGE = 4;
export const RIVAL_GUN_HP = 40;
/** A silenced rival gun is lashed back together after this long. */
export const RIVAL_GUN_MEND_SEC = 20;
export const CREW_AT_GUNS = 0.4;
export const DAZE_CHANCE = 0.25;
export const DAZE_SEC = 2;
export const MARKER_LEAD_SEC = 0.9;
export const JAM_SEC = 6;
export const DIM_SEC = 4;
export const TWIST_ACCURACY = 0.15;
export const FIRST_DIM_SEC = 14;
export const DIM_EVERY_SEC = 18;
export const BEAM_HALF_WIDTH = 240;
export const FIRST_GUST_SEC = 12;
export const GUST_EVERY_SEC = 16;
export const GUST_WARN_SEC = 2;
export const GUST_SEC = 2.5;
export const GUST_ACCEL = 120;
export const GUN_BREAK_NERVE = 10;
export const BOARDER_KO_NERVE = 15;
export const GRAPNEL_BELOW = 0.5;
export const RETREAT_AFTER_SEC = 15;
export const RETREAT_HOLD_SEC = 2;
export const RETREAT_SCRAP_LOSS = 0.25;
export const ESCALATE_AFTER_SEC = 90;
export const ESCALATE_EVERY_SEC = 15;
export const ESCALATE_STEP = 0.25;
/** Nobody fights past teatime: after this the rival loses heart by itself, so every duel ends. */
export const WEARY_AFTER_SEC = 240;
export const WEARY_NERVE_PER_SEC = 13;
export const SHOT_SLOTS = 24;
export const BOARDER_SLOTS = 6;

export interface RegionSpec {
  readonly id: RegionId;
  readonly name: string;
  readonly harbour: string;
  readonly nerve: number;
  readonly rivalGuns: number;
  readonly rivalDamage: number;
  readonly fightPips: number;
  readonly fightScrap: number;
  readonly digPips: number;
  readonly digScrap: number;
  readonly recruitPips: number;
  readonly rivals: readonly RivalId[];
}

export const REGIONS: readonly [RegionSpec, RegionSpec, RegionSpec] = [
  {
    id: "pippin",
    name: "Pippin Shallows",
    harbour: "Ladder's End",
    nerve: 270,
    rivalGuns: 1,
    rivalDamage: 14,
    fightPips: 26,
    fightScrap: 12,
    digPips: 16,
    digScrap: 14,
    recruitPips: 13,
    rivals: ["gulls", "stoats"],
  },
  {
    id: "lights",
    name: "The Stooping Lights",
    harbour: "Wickhouse",
    nerve: 440,
    rivalGuns: 2,
    rivalDamage: 15,
    fightPips: 34,
    fightScrap: 16,
    digPips: 22,
    digScrap: 18,
    recruitPips: 16,
    rivals: ["stoats", "hushmoths"],
  },
  {
    id: "steps",
    name: "Bellwether Steps",
    harbour: "Last Orders",
    nerve: 460,
    rivalGuns: 3,
    rivalDamage: 19,
    fightPips: 42,
    fightScrap: 20,
    digPips: 28,
    digScrap: 22,
    recruitPips: 19,
    rivals: ["gulls", "hushmoths"],
  },
];

/** Index by danger 1..3; index 0 is unused. */
export const DANGER_NERVE: readonly number[] = [1, 1, 1.15, 1.3];
export const DANGER_DAMAGE: readonly number[] = [1, 1, 1.15, 1.3];

/** Bolder choices pay more. Applies to fights and digs. */
export const DANGER_LOOT: readonly number[] = [1, 1, 1.25, 1.5];

export const DIFFICULTY: Readonly<
  Record<DifficultyId, { readonly damage: number; readonly corks: number }>
> = {
  breezy: { damage: 0.7, corks: 4 },
  blustery: { damage: 1, corks: 3 },
  barmy: { damage: 1.6, corks: 1 },
};

// Boarding and brawls
export const RIVAL_HP: Readonly<Record<RivalId, number>> = {
  gulls: 30,
  stoats: 40,
  hushmoths: 25,
  wrens: 20,
};
export const RIVAL_BLOW = 6;
export const RIVAL_BLOW_SEC = 1.1;
export const CAPTAIN_GRIT = 100;
export const CREW_GRIT = 50;
export const SWING_DAMAGE = 12;
export const SWING_SEC = 0.35;
export const HEAVY_DAMAGE = 25;
export const HEAVY_CHARGE_SEC = 0.8;
export const CREW_BLOW = 6;
export const CREW_BLOW_SEC = 0.8;
export const HOP_SAFE_SEC = 0.3;
export const HOP_COOLDOWN_SEC = 0.9;
export const CREW_SOGGY_SEC = 8;
export const CAPTAIN_SOGGY_SEC = 3;
export const BOARDER_WALK = 95;
export const BOARDER_CHEW_PER_SEC = 4;
export const STOAT_FIRST_WAVE_SEC = 12;
export const STOAT_WAVE_SEC = 25;
export const STOAT_WAVE_SIZE = 2;
export const BRAWL_SEC = 45;
export const BRAWL_LEFT = 260;
export const BRAWL_RIGHT = 1020;
export const BRAWL_DECK_Y = 500;
export const BRAWL_CREW_MAX = 3;
export const BRAWL_CAPTAIN_SPEED = 230;
export const BRAWL_CREW_SPEED = 110;
export const BRAWL_FOE_SPEED = 95;
export const BRAWL_REACH = 56;
/** Rivals fight harder on their own deck, and a little harder each region. */
export const BRAWL_FOE_HP: readonly number[] = [2.4, 3, 3.6];
export const BRAWL_FOE_BLOW = 10;
/** A wound-up swing catches this many at once. */
export const HEAVY_TARGETS = 2;
export const BRAWL_STAND_OFF = 40;
export const BRAWL_WINDUP_SEC = 0.35;
export const KNOCKBACK_TAP = 90;
export const KNOCKBACK_HEAVY = 240;
export const KNOCKBACK_HEDGEHOG = 200;
export const KNOCKBACK_DECAY = 600;
export const HOP_SPEED = 320;
export const HOP_GRAVITY = 1000;
export const BRAWL_LOOT_BONUS = 0.25;
export const BRAWL_LOSS_WATER = 20;

// Dig
export const DIG_SEC = 60;
export const DIG_BELL_SEC = 20;
export const DIG_TILES = 30;
export const DIG_SPOTS = 5;
export const DIG_GOOD_SPOTS = 3;
export const DIG_HOLD_SEC = 2.4;
export const DIG_HELPED_SEC = 1.5;
export const DIG_CARRY_SLOW = 0.16;

export const DIG_WORLD_W = 1920;
export const DIG_MOORING_X = 200;
export const DIG_REACH = 48;
export const DIG_HELPER_REACH = 90;
export const DIG_BOOT_SCRAP = 2;
export const DIG_CHEST_GRUB = 2;
export const DIG_DAZE_SEC = 1.2;
export const GOOSE_SIGHT = 260;
export const GOOSE_SPEED = 150;
export const GOOSE_REACH = 60;
export const GOOSE_STUN_SEC = 4;
export const FRUIT_EVERY_SEC = 5;
export const FRUIT_WARN_SEC = 0.9;

// Finale
export const FINALE_DAMAGE = 28;
export const STILT_HP = 100;
export const PIN_HP = 80;
export const WREN_HOLD_SEC = 40;
export const WREN_KO_GOAL = 8;
export const WREN_WAVE_SEC = 6;
export const WREN_WAVE_SIZE = 2;
export const PULL_METER_SEC = 60;
export const PULL_FILL_WATER = 40;

// Economy
export const PAY_PER_CREW = 5;
export const GRUB_PRICE = 2;
export const SHORT_PAY_SHARE = 0.5;
export const TRADE_PIPS = 3;
export const TRADE_PIPS_GIVES_SCRAP = 2;
export const TRADE_SCRAP = 3;
export const TRADE_SCRAP_GIVES_PIPS = 2;

// Cheer
export const CHEER_WIN = 10;
export const CHEER_GOOD_DIG = 6;
export const CHEER_FULL_PAY = 8;
export const CHEER_SHORT_PAY = -12;
export const CHEER_NO_GRUB = -6;
export const CHEER_GRAMOPHONE = 4;

// Score
export const SCORE_ENCOUNTER = 10;
export const SCORE_REGION = 50;
export const SCORE_CREW = 15;
export const SCORE_WIN = 200;
export const SCORE_CORK = 40;

/** Longest single step the simulation accepts. */
export const STEP_LIMIT_SEC = 0.05;

export const HINT_SEC = 12;
export const REGION_COLUMNS = 3;
export const CHART_COLUMNS = 10;

/** First two are the starting crew; the rest are met at harbours, three at a time. */
export const CREW_NAMES: readonly string[] = [
  "Tansy Plume",
  "Old Crumb",
  "Barnaby Oddsock",
  "Nettie Grubb",
  "Figgis",
  "Dollop",
  "Mossop",
  "Pim Latchkey",
  "Wanda Spoke",
  "Uncle Brisket",
  "Tuppence Rill",
  "Gorsey",
];
