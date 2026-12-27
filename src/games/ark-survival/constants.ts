import type {
  BeaconTier,
  BiomeId,
  CraftRecipeSpec,
  DayPhase,
  DinoSpeciesId,
  DinoSpeciesSpec,
  EngramId,
  EngramSpec,
  PlayerStatKey,
  ResourceId,
} from "./types.ts";

export const GAME_ID = "ark-survival";
export const GAME_TITLE = "ARK: Survival Evolved";
export const SAVE_STORAGE_KEY = "slxg.ark-survival.save.v1";

export const ISLAND_HALF_SIZE = 110;
export const ISLAND_BOUNDARY_RADIUS = 96;
export const WATER_Y = 0;
export const OBELISK_PLATEAU_Y = 14.5;
export const OBELISK_POS = { x: 0, z: 68 } as const;
export const PLAYER_SPAWN = { x: 0, z: -66 } as const;
export const REX_CLEARING_POS = { x: 0, z: 30 } as const;

export const DAY_MINUTES = 1440;
export const MINUTES_PER_REAL_SECOND = 3.2;
export const INITIAL_TIME_MINUTES = 510; // 8:30 AM

export const PLAYER_EYE_HEIGHT = 1.65;
export const MIN_PITCH_RAD = -1.18;
export const MAX_PITCH_RAD = 1.22;
export const ARTIFACTS_REQUIRED = 3;
export const HOTBAR_SLOT_COUNT = 7;
export const MAX_WATERSKIN_CHARGES = 3;
export const NODE_RESPAWN_SECONDS = 75;

export const ALL_RESOURCE_IDS: readonly ResourceId[] = [
  "thatch",
  "wood",
  "stone",
  "flint",
  "fiber",
  "mejoberry",
  "narcoberry",
  "rawMeat",
  "cookedMeat",
  "hide",
  "narcotic",
  "artifact",
];

export const ALL_ENGRAM_IDS: readonly EngramId[] = [
  "stone-pick",
  "torch",
  "campfire",
  "stone-hatchet",
  "waterskin",
  "wooden-spear",
  "wooden-club",
  "bola",
  "thatch-hut",
  "storage-box",
  "hide-armor",
  "slingshot",
  "parasaur-saddle",
  "wood-shelter",
  "tranq-bow",
  "apex-saddle",
];

export const ALL_PLAYER_STATS: readonly PlayerStatKey[] = ["health", "stamina", "weight", "melee"];

export const RESOURCE_WEIGHTS: Readonly<Record<ResourceId, number>> = {
  thatch: 0.3,
  wood: 1.0,
  stone: 1.5,
  flint: 0.5,
  fiber: 0.2,
  mejoberry: 0.15,
  narcoberry: 0.15,
  rawMeat: 0.4,
  cookedMeat: 0.35,
  hide: 0.5,
  narcotic: 0.25,
  artifact: 2.0,
};

export const ALL_DINO_SPECIES: readonly DinoSpeciesId[] = [
  "dodo",
  "parasaur",
  "dilophosaur",
  "trike",
  "raptor",
  "trex",
];

export const BIOME_LABELS: Readonly<Record<BiomeId, string>> = {
  "south-beach": "South Beach",
  "emerald-jungle": "Emerald Jungle",
  "highland-ridge": "Highland Ridge",
  "obelisk-plateau": "Obelisk Plateau",
};

export const RESOURCE_META: Readonly<
  Record<ResourceId, { readonly label: string; readonly color: string }>
> = {
  thatch: { label: "Thatch", color: "#d8c382" },
  wood: { label: "Wood", color: "#8f623d" },
  stone: { label: "Stone", color: "#8f98a1" },
  flint: { label: "Flint", color: "#d49a56" },
  fiber: { label: "Fiber", color: "#79b85b" },
  mejoberry: { label: "Mejoberry", color: "#c26bff" },
  narcoberry: { label: "Narcoberry", color: "#4d597a" },
  rawMeat: { label: "Raw Meat", color: "#d95b5b" },
  cookedMeat: { label: "Cooked Meat", color: "#c97438" },
  hide: { label: "Hide", color: "#b58b62" },
  narcotic: { label: "Narcotic", color: "#68c76b" },
  artifact: { label: "Artifact", color: "#40d8ff" },
};

export const ENGRAM_SPECS: readonly EngramSpec[] = [
  {
    id: "stone-pick",
    label: "Stone Pick",
    description: "Harvests flint, thatch & raw meat efficiently.",
    minLevel: 1,
    epCost: 1,
  },
  {
    id: "torch",
    label: "Torch",
    description: "Lights dark nights and warms you by +14°C.",
    minLevel: 1,
    epCost: 1,
  },
  {
    id: "campfire",
    label: "Campfire",
    description: "Cooks raw meat and keeps night chill away.",
    minLevel: 1,
    epCost: 2,
  },
  {
    id: "stone-hatchet",
    label: "Stone Hatchet",
    description: "Harvests wood, stone & animal hide.",
    minLevel: 1,
    epCost: 2,
  },
  {
    id: "waterskin",
    label: "Waterskin",
    description: "Holds 3 water sips; refills in water or rain.",
    minLevel: 1,
    epCost: 1,
  },
  {
    id: "wooden-spear",
    label: "Wooden Spear",
    description: "Reach melee poke or secondary ranged throw.",
    minLevel: 2,
    epCost: 2,
  },
  {
    id: "wooden-club",
    label: "Wooden Club",
    description: "Melee bludgeon that inflicts heavy Torpor.",
    minLevel: 2,
    epCost: 2,
  },
  {
    id: "bola",
    label: "Bola",
    description: "Weighted rope that snares agile dinos for 20s.",
    minLevel: 2,
    epCost: 2,
  },
  {
    id: "thatch-hut",
    label: "Thatch Hut",
    description: "Sheltered beach cabin & island respawn bed.",
    minLevel: 2,
    epCost: 3,
  },
  {
    id: "storage-box",
    label: "Storage Box",
    description: "Wooden crate that adds +80 carry weight capacity.",
    minLevel: 2,
    epCost: 2,
  },
  {
    id: "hide-armor",
    label: "Hide Armor",
    description: "Reduces dino damage by 35% and adds +4°C warmth.",
    minLevel: 3,
    epCost: 3,
  },
  {
    id: "slingshot",
    label: "Slingshot",
    description: "Launches beach stones to knock out dinos at range.",
    minLevel: 3,
    epCost: 3,
  },
  {
    id: "parasaur-saddle",
    label: "Parasaur Saddle",
    description: "Equips tamed Parasaurs for swift riding & sonar ping.",
    minLevel: 3,
    epCost: 3,
  },
  {
    id: "wood-shelter",
    label: "Wood Shelter",
    description: "Sturdy timber cabin: +11°C warmth & respawn bed.",
    minLevel: 3,
    epCost: 3,
  },
  {
    id: "tranq-bow",
    label: "Tranq Bow",
    description: "Fires narcotic-tipped arrows for apex knockout.",
    minLevel: 4,
    epCost: 4,
  },
  {
    id: "apex-saddle",
    label: "Apex Saddle",
    description: "Equips tamed Trikes, Raptors & T-Rexes for riding.",
    minLevel: 4,
    epCost: 4,
  },
];

export const CRAFT_RECIPES: readonly CraftRecipeSpec[] = [
  {
    id: "stone-pick",
    label: "Stone Pick",
    description: "Upgrades slot 1 from Fists to Stone Pick.",
    requiresEngram: "stone-pick",
    costs: { stone: 1, wood: 1, thatch: 4 },
    category: "tool",
  },
  {
    id: "stone-hatchet",
    label: "Stone Hatchet",
    description: "Unlocks slot 2 for wood, stone & hide gathering.",
    requiresEngram: "stone-hatchet",
    costs: { stone: 2, wood: 2, flint: 2, thatch: 4 },
    category: "tool",
  },
  {
    id: "torch",
    label: "Torch",
    description: "Unlocks slot 5 portable firelight & warmth.",
    requiresEngram: "torch",
    costs: { wood: 2, flint: 1, fiber: 2 },
    category: "tool",
  },
  {
    id: "waterskin",
    label: "Waterskin",
    description: "Leather canteen holding 3 sips of fresh water.",
    requiresEngram: "waterskin",
    costs: { hide: 4, fiber: 6 },
    category: "gear",
  },
  {
    id: "campfire",
    label: "Campfire",
    description: "Place a crackling fire to cook meat & stay warm.",
    requiresEngram: "campfire",
    costs: { stone: 6, wood: 4, thatch: 4, flint: 2 },
    category: "structure",
  },
  {
    id: "wooden-spear",
    label: "Wooden Spear (×3)",
    description: "Crafts 3 spears for slot 3 melee & throwing.",
    requiresEngram: "wooden-spear",
    costs: { wood: 4, flint: 2, fiber: 4 },
    category: "tool",
  },
  {
    id: "wooden-club",
    label: "Wooden Club",
    description: "Unlocks slot 4 knockout club for early taming.",
    requiresEngram: "wooden-club",
    costs: { wood: 5, fiber: 4 },
    category: "tool",
  },
  {
    id: "bola",
    label: "Bola (×2)",
    description: "Crafts 2 weighted ropes for slot 7 to snare fast dinos.",
    requiresEngram: "bola",
    costs: { thatch: 6, stone: 3, fiber: 8, hide: 2 },
    category: "tool",
  },
  {
    id: "thatch-hut",
    label: "Thatch Hut",
    description: "Place a sheltered hut that acts as your respawn bed.",
    requiresEngram: "thatch-hut",
    costs: { thatch: 12, wood: 8, fiber: 6 },
    category: "structure",
  },
  {
    id: "storage-box",
    label: "Storage Box",
    description: "Place a wooden crate that adds +80 carry weight capacity.",
    requiresEngram: "storage-box",
    costs: { wood: 8, thatch: 6, fiber: 4 },
    category: "structure",
  },
  {
    id: "hide-armor",
    label: "Hide Armor",
    description: "Permanent leather armor: -35% damage & +4°C warmth.",
    requiresEngram: "hide-armor",
    costs: { hide: 6, fiber: 6 },
    category: "gear",
  },
  {
    id: "slingshot",
    label: "Slingshot",
    description: "Upgrades slot 4 to fire stones for ranged torpor.",
    requiresEngram: "slingshot",
    costs: { wood: 4, hide: 2, fiber: 6 },
    category: "tool",
  },
  {
    id: "parasaur-saddle",
    label: "Parasaur Saddle",
    description: "Saddles all tamed Parasaurs for riding.",
    requiresEngram: "parasaur-saddle",
    costs: { hide: 6, fiber: 6, wood: 3 },
    category: "gear",
  },
  {
    id: "wood-shelter",
    label: "Wood Shelter",
    description: "Place a sturdy timber cabin (+11°C warmth & respawn bed).",
    requiresEngram: "wood-shelter",
    costs: { wood: 16, thatch: 10, fiber: 8 },
    category: "structure",
  },
  {
    id: "narcotic",
    label: "Narcotic (×2)",
    description: "Potent sedative for Tranq Arrows & keeping dinos asleep.",
    requiresEngram: null,
    costs: { narcoberry: 3, rawMeat: 1 },
    category: "consumable",
  },
  {
    id: "tranq-bow",
    label: "Tranq Bow (+6 Arrows)",
    description: "Upgrades slot 4 to the premier narcotic taming bow.",
    requiresEngram: "tranq-bow",
    costs: { wood: 8, fiber: 8, narcotic: 2 },
    category: "tool",
  },
  {
    id: "tranq-arrows",
    label: "Tranq Arrows (×5)",
    description: "Refills 5 glowing narcotic arrows for the Tranq Bow.",
    requiresEngram: "tranq-bow",
    costs: { thatch: 3, flint: 2, narcotic: 1 },
    category: "consumable",
  },
  {
    id: "apex-saddle",
    label: "Apex Saddle",
    description: "Saddles all tamed Trikes, Raptors & T-Rexes.",
    requiresEngram: "apex-saddle",
    costs: { hide: 12, fiber: 10, stone: 4 },
    category: "gear",
  },
  {
    id: "cook-meat",
    label: "Cook Raw Meat",
    description: "Roasts 1 Raw Meat at a nearby lit Campfire.",
    requiresEngram: null,
    requiresCampfire: true,
    costs: { rawMeat: 1 },
    category: "consumable",
  },
];

export const DINO_SPECIES_SPECS: Readonly<Record<DinoSpeciesId, DinoSpeciesSpec>> = {
  dodo: {
    id: "dodo",
    label: "Dodo",
    diet: "herbivore",
    rideable: false,
    saddleType: "none",
    temperament: "docile",
    baseHp: 50,
    baseTorpor: 35,
    baseStamina: 60,
    walkSpeed: 2.2,
    runSpeed: 4.4,
    attackDamage: 5,
    attackRange: 1.8,
    attackCooldown: 1.4,
    aggroRange: 0,
    radius: 0.65,
    height: 0.92,
    cameraDistance: 5.0,
    torporDecayPerSec: 0.7,
    tamePerFeed: 50,
    xpOnKill: 15,
    xpOnTame: 45,
    specialLabel: null,
  },
  parasaur: {
    id: "parasaur",
    label: "Parasaur",
    diet: "herbivore",
    rideable: true,
    saddleType: "parasaur",
    temperament: "skittish",
    baseHp: 160,
    baseTorpor: 95,
    baseStamina: 140,
    walkSpeed: 3.8,
    runSpeed: 9.8,
    attackDamage: 14,
    attackRange: 2.8,
    attackCooldown: 1.1,
    aggroRange: 0,
    radius: 1.15,
    height: 2.35,
    cameraDistance: 6.2,
    torporDecayPerSec: 1.1,
    tamePerFeed: 35,
    xpOnKill: 35,
    xpOnTame: 80,
    specialLabel: "Predator Ping",
  },
  dilophosaur: {
    id: "dilophosaur",
    label: "Dilophosaur",
    diet: "carnivore",
    rideable: false,
    saddleType: "none",
    temperament: "aggressive",
    baseHp: 110,
    baseTorpor: 70,
    baseStamina: 90,
    walkSpeed: 3.2,
    runSpeed: 6.8,
    attackDamage: 14,
    attackRange: 2.4,
    attackCooldown: 1.25,
    aggroRange: 14,
    radius: 0.85,
    height: 1.38,
    cameraDistance: 5.5,
    torporDecayPerSec: 1.2,
    tamePerFeed: 40,
    xpOnKill: 40,
    xpOnTame: 90,
    specialLabel: null,
    rangedSpit: true,
  },
  trike: {
    id: "trike",
    label: "Triceratops",
    diet: "herbivore",
    rideable: true,
    saddleType: "apex",
    temperament: "defensive",
    baseHp: 340,
    baseTorpor: 180,
    baseStamina: 130,
    walkSpeed: 3.2,
    runSpeed: 8.5,
    attackDamage: 32,
    attackRange: 3.6,
    attackCooldown: 1.3,
    aggroRange: 0,
    radius: 1.55,
    height: 2.65,
    cameraDistance: 8.0,
    torporDecayPerSec: 1.3,
    tamePerFeed: 28,
    xpOnKill: 75,
    xpOnTame: 140,
    specialLabel: "Horned Charge",
  },
  raptor: {
    id: "raptor",
    label: "Raptor",
    diet: "carnivore",
    rideable: true,
    saddleType: "apex",
    temperament: "aggressive",
    baseHp: 200,
    baseTorpor: 135,
    baseStamina: 165,
    walkSpeed: 4.5,
    runSpeed: 11.8,
    attackDamage: 24,
    attackRange: 2.9,
    attackCooldown: 0.9,
    aggroRange: 18,
    radius: 1.05,
    height: 1.85,
    cameraDistance: 7.2,
    torporDecayPerSec: 1.6,
    tamePerFeed: 34,
    xpOnKill: 70,
    xpOnTame: 145,
    specialLabel: "Leap Pounce",
  },
  trex: {
    id: "trex",
    label: "T-Rex",
    diet: "carnivore",
    rideable: true,
    saddleType: "apex",
    temperament: "aggressive",
    baseHp: 680,
    baseTorpor: 320,
    baseStamina: 180,
    walkSpeed: 4.2,
    runSpeed: 10.2,
    attackDamage: 58,
    attackRange: 5.2,
    attackCooldown: 1.45,
    aggroRange: 22,
    radius: 2.25,
    height: 4.8,
    cameraDistance: 11.5,
    torporDecayPerSec: 1.9,
    tamePerFeed: 24,
    xpOnKill: 180,
    xpOnTame: 260,
    specialLabel: "Apex Roar",
  },
};

export const DINO_COLOR_PALETTES: Readonly<
  Record<DinoSpeciesId, readonly [string, string, string, string]>
> = {
  dodo: ["#4a6b78", "#6f5342", "#47785c", "#7c4b66"],
  parasaur: ["#4f7846", "#3d6b80", "#8c6936", "#5c5280"],
  dilophosaur: ["#2f6e54", "#6e3838", "#355d7d", "#5e6e2f"],
  trike: ["#8f5134", "#5b6344", "#6d5268", "#48636b"],
  raptor: ["#6b2d3a", "#2e5c6b", "#5c4d2d", "#4c326e"],
  trex: ["#334828", "#5e2b24", "#2a3c52", "#4f4228"],
};

export const SUPPLY_BEACON_COLORS: Readonly<Record<BeaconTier, string>> = {
  white: "#e8f6ff",
  green: "#45e683",
  blue: "#3bb8ff",
  gold: "#ffcb47",
};

export function getDayPhase(timeMinutes: number): DayPhase {
  const m = ((timeMinutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  if (m >= 330 && m < 450) {
    return "dawn";
  }
  if (m >= 450 && m < 1050) {
    return "day";
  }
  if (m >= 1050 && m < 1170) {
    return "dusk";
  }
  return "night";
}

export function formatClockTime(timeMinutes: number): string {
  const normalized = ((Math.floor(timeMinutes) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  const hour24 = Math.floor(normalized / 60);
  const mins = normalized % 60;
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${String(hour12)}:${String(mins).padStart(2, "0")} ${suffix}`;
}

export function getXpToNextLevel(level: number): number {
  return 60 + Math.max(0, level - 1) * 45;
}
