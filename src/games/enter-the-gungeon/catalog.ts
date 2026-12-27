import type {
  ActiveItemDef,
  ActiveItemId,
  BossKind,
  ChestRarity,
  EnemyKind,
  GunDef,
  GunId,
  GungeoneerDef,
  GungeoneerId,
  PassiveDef,
  PassiveId,
  SynergyDef,
} from "./types.ts";

export interface EnemyDef {
  readonly kind: EnemyKind;
  readonly name: string;
  readonly maxHp: number;
  readonly speed: number;
  readonly radius: number;
  readonly preferredRange: number;
  readonly attackCooldown: number;
  readonly score: number;
  readonly casingMin: number;
  readonly casingMax: number;
  readonly hitColorHex: string;
}

export interface BossDef {
  readonly kind: BossKind;
  readonly name: string;
  readonly subtitle: string;
  readonly maxHp: number;
  readonly speed: number;
  readonly radius: number;
  readonly attackCooldown: number;
  readonly score: number;
  readonly hitColorHex: string;
}

export const GUNGEONEER_IDS: readonly GungeoneerId[] = ["marine", "hunter", "convict", "pilot"];

export const GUNGEONEERS: Readonly<Record<GungeoneerId, GungeoneerDef>> = {
  marine: {
    id: "marine",
    name: "The Marine",
    title: "Former Hegemony Trooper",
    accentHex: "#3B82F6",
    maxHalfHearts: 6,
    startingArmor: 1,
    startingKeys: 1,
    startingGuns: ["marine-sidearm"],
    startingPassive: "military-training",
    startingActive: "supply-drop",
    summary: "3 Hearts + 1 Armor • Supply Drop • Faster Reload & Tighter Spread",
  },
  hunter: {
    id: "hunter",
    name: "The Hunter",
    title: "Beast-Tracking Marksman",
    accentHex: "#22C55E",
    maxHalfHearts: 6,
    startingArmor: 0,
    startingKeys: 1,
    startingGuns: ["rusty-sidearm", "crossbow"],
    startingPassive: "dog-sense",
    startingActive: null,
    summary: "3 Hearts • Crossbow & Junior II Corgi • Digs Up Extra Drops",
  },
  convict: {
    id: "convict",
    name: "The Convict",
    title: "Furious Outlaw",
    accentHex: "#EF4444",
    maxHalfHearts: 6,
    startingArmor: 0,
    startingKeys: 1,
    startingGuns: ["budget-revolver", "sawed-off"],
    startingPassive: "enraging-photo",
    startingActive: "molotov",
    summary: "3 Hearts • Sawed-Off & Molotov • 2x Rage Damage on Hit",
  },
  pilot: {
    id: "pilot",
    name: "The Pilot",
    title: "Charming Smuggler",
    accentHex: "#F59E0B",
    maxHalfHearts: 6,
    startingArmor: 0,
    startingKeys: 1,
    startingGuns: ["rogue-special"],
    startingPassive: "disarming-personality",
    startingActive: "trusty-lockpicks",
    summary: "3 Hearts • Trusty Lockpicks • 15% Shop Discount & 2 Active Slots",
  },
};

export const GUNS: Readonly<Record<GunId, GunDef>> = {
  "marine-sidearm": {
    id: "marine-sidearm",
    name: "Marine Sidearm",
    subtitle: "Standard Issue",
    infiniteReserve: true,
    clipSize: 10,
    maxReserve: Number.POSITIVE_INFINITY,
    fireCooldownSec: 0.22,
    reloadSec: 1.0,
    damage: 6,
    bulletSpeed: 580,
    bulletRadius: 5,
    pelletCount: 1,
    spreadRad: 0.05,
    knockback: 75,
    pierceCount: 0,
    bounceCount: 0,
    homingStrength: 0,
    explosiveRadius: 0,
    splitOnImpact: false,
    bulletVisual: "player-brass",
    casingKind: "brass",
    shakeAmount: 1.5,
    tier: "brown",
  },
  "rusty-sidearm": {
    id: "rusty-sidearm",
    name: "Rusty Sidearm",
    subtitle: "Old Reliable",
    infiniteReserve: true,
    clipSize: 6,
    maxReserve: Number.POSITIVE_INFINITY,
    fireCooldownSec: 0.24,
    reloadSec: 0.95,
    damage: 6.5,
    bulletSpeed: 560,
    bulletRadius: 5,
    pelletCount: 1,
    spreadRad: 0.07,
    knockback: 80,
    pierceCount: 0,
    bounceCount: 0,
    homingStrength: 0,
    explosiveRadius: 0,
    splitOnImpact: false,
    bulletVisual: "player-brass",
    casingKind: "brass",
    shakeAmount: 1.6,
    tier: "brown",
  },
  "budget-revolver": {
    id: "budget-revolver",
    name: "Budget Revolver",
    subtitle: "Quick on the Draw",
    infiniteReserve: true,
    clipSize: 5,
    maxReserve: Number.POSITIVE_INFINITY,
    fireCooldownSec: 0.17,
    reloadSec: 0.85,
    damage: 5.5,
    bulletSpeed: 600,
    bulletRadius: 5,
    pelletCount: 1,
    spreadRad: 0.09,
    knockback: 70,
    pierceCount: 0,
    bounceCount: 0,
    homingStrength: 0,
    explosiveRadius: 0,
    splitOnImpact: false,
    bulletVisual: "player-brass",
    casingKind: "brass",
    shakeAmount: 1.6,
    tier: "brown",
  },
  "rogue-special": {
    id: "rogue-special",
    name: "Rogue Special",
    subtitle: "Smuggler's Blaster",
    infiniteReserve: true,
    clipSize: 8,
    maxReserve: Number.POSITIVE_INFINITY,
    fireCooldownSec: 0.22,
    reloadSec: 1.05,
    damage: 5.5,
    bulletSpeed: 540,
    bulletRadius: 5.5,
    pelletCount: 1,
    spreadRad: 0.12,
    knockback: 65,
    pierceCount: 0,
    bounceCount: 0,
    homingStrength: 0,
    explosiveRadius: 0,
    splitOnImpact: false,
    bulletVisual: "player-cyan",
    casingKind: "blue",
    shakeAmount: 1.5,
    tier: "brown",
  },
  crossbow: {
    id: "crossbow",
    name: "Crossbow",
    subtitle: "Silent & Deadly",
    infiniteReserve: false,
    clipSize: 1,
    maxReserve: 60,
    fireCooldownSec: 0.24,
    reloadSec: 0.65,
    damage: 22,
    bulletSpeed: 720,
    bulletRadius: 6,
    pelletCount: 1,
    spreadRad: 0.02,
    knockback: 140,
    pierceCount: 1,
    bounceCount: 0,
    homingStrength: 0,
    explosiveRadius: 0,
    splitOnImpact: false,
    bulletVisual: "player-bolt",
    casingKind: "brass",
    shakeAmount: 3.2,
    tier: "brown",
  },
  "sawed-off": {
    id: "sawed-off",
    name: "Sawed-Off",
    subtitle: "Close Quarters",
    infiniteReserve: false,
    clipSize: 4,
    maxReserve: 80,
    fireCooldownSec: 0.45,
    reloadSec: 1.15,
    damage: 4.5,
    bulletSpeed: 510,
    bulletRadius: 4.5,
    pelletCount: 5,
    spreadRad: 0.34,
    knockback: 110,
    pierceCount: 0,
    bounceCount: 0,
    homingStrength: 0,
    explosiveRadius: 0,
    splitOnImpact: false,
    bulletVisual: "player-brass",
    casingKind: "red",
    shakeAmount: 4.5,
    tier: "brown",
  },
  "ak-47": {
    id: "ak-47",
    name: "AK-47",
    subtitle: "Accept No Substitutes",
    infiniteReserve: false,
    clipSize: 30,
    maxReserve: 240,
    fireCooldownSec: 0.11,
    reloadSec: 1.2,
    damage: 6.5,
    bulletSpeed: 640,
    bulletRadius: 5,
    pelletCount: 1,
    spreadRad: 0.08,
    knockback: 75,
    pierceCount: 0,
    bounceCount: 0,
    homingStrength: 0,
    explosiveRadius: 0,
    splitOnImpact: false,
    bulletVisual: "player-brass",
    casingKind: "brass",
    shakeAmount: 2.2,
    tier: "green",
  },
  "shotgun-full": {
    id: "shotgun-full",
    name: "Regular Shotgun",
    subtitle: "Lead Wall",
    infiniteReserve: false,
    clipSize: 8,
    maxReserve: 120,
    fireCooldownSec: 0.55,
    reloadSec: 1.25,
    damage: 5.5,
    bulletSpeed: 560,
    bulletRadius: 5,
    pelletCount: 6,
    spreadRad: 0.28,
    knockback: 120,
    pierceCount: 0,
    bounceCount: 0,
    homingStrength: 0,
    explosiveRadius: 0,
    splitOnImpact: false,
    bulletVisual: "player-brass",
    casingKind: "red",
    shakeAmount: 5.0,
    tier: "blue",
  },
  "laser-rifle": {
    id: "laser-rifle",
    name: "Laser Rifle",
    subtitle: "Piercing Beam Burst",
    infiniteReserve: false,
    clipSize: 18,
    maxReserve: 180,
    fireCooldownSec: 0.14,
    reloadSec: 1.1,
    damage: 8,
    bulletSpeed: 760,
    bulletRadius: 5,
    pelletCount: 1,
    spreadRad: 0.03,
    knockback: 60,
    pierceCount: 2,
    bounceCount: 1,
    homingStrength: 0,
    explosiveRadius: 0,
    splitOnImpact: false,
    burstCount: 3,
    bulletVisual: "player-cyan",
    casingKind: "blue",
    shakeAmount: 2.0,
    tier: "green",
  },
  "rpg-launcher": {
    id: "rpg-launcher",
    name: "RPG",
    subtitle: "Rocket-Propelled Gungeon",
    infiniteReserve: false,
    clipSize: 1,
    maxReserve: 24,
    fireCooldownSec: 0.5,
    reloadSec: 1.35,
    damage: 42,
    bulletSpeed: 470,
    bulletRadius: 8,
    pelletCount: 1,
    spreadRad: 0.02,
    knockback: 220,
    pierceCount: 0,
    bounceCount: 0,
    homingStrength: 0,
    explosiveRadius: 96,
    splitOnImpact: false,
    bulletVisual: "player-rocket",
    casingKind: "red",
    shakeAmount: 10.0,
    tier: "red",
  },
  hexagun: {
    id: "hexagun",
    name: "Hexagun",
    subtitle: "Arcane Sniper",
    infiniteReserve: false,
    clipSize: 1,
    maxReserve: 48,
    fireCooldownSec: 0.35,
    reloadSec: 0.9,
    damage: 34,
    bulletSpeed: 820,
    bulletRadius: 6.5,
    pelletCount: 1,
    spreadRad: 0.01,
    knockback: 180,
    pierceCount: 2,
    bounceCount: 0,
    homingStrength: 0,
    explosiveRadius: 0,
    splitOnImpact: false,
    bulletVisual: "player-magenta",
    casingKind: "blue",
    shakeAmount: 6.0,
    tier: "red",
  },
  scrambler: {
    id: "scrambler",
    name: "The Scrambler",
    subtitle: "Homing Swarm Eggs",
    infiniteReserve: false,
    clipSize: 1,
    maxReserve: 50,
    fireCooldownSec: 0.35,
    reloadSec: 0.95,
    damage: 14,
    bulletSpeed: 480,
    bulletRadius: 7,
    pelletCount: 1,
    spreadRad: 0.03,
    knockback: 90,
    pierceCount: 0,
    bounceCount: 0,
    homingStrength: 4.5,
    explosiveRadius: 0,
    splitOnImpact: true,
    bulletVisual: "player-magenta",
    casingKind: "blue",
    shakeAmount: 5.0,
    tier: "black",
  },
};

export const LOOT_GUN_IDS: readonly GunId[] = [
  "crossbow",
  "sawed-off",
  "shotgun-full",
  "ak-47",
  "laser-rifle",
  "rpg-launcher",
  "hexagun",
  "scrambler",
];

export const PASSIVES: Readonly<Record<PassiveId, PassiveDef>> = {
  "military-training": {
    id: "military-training",
    name: "Military Training",
    subtitle: "Faster reload & tighter spread",
    colorHex: "#3B82F6",
    tier: "brown",
  },
  "dog-sense": {
    id: "dog-sense",
    name: "Junior II",
    subtitle: "Good boy digs up extra pickups",
    colorHex: "#22C55E",
    tier: "brown",
  },
  "enraging-photo": {
    id: "enraging-photo",
    name: "Enraging Photo",
    subtitle: "Taking damage grants 2x damage & instant reload",
    colorHex: "#EF4444",
    tier: "brown",
  },
  "disarming-personality": {
    id: "disarming-personality",
    name: "Disarming Personality",
    subtitle: "15% off at Bello's Shop & +10% ammo",
    colorHex: "#F59E0B",
    tier: "brown",
  },
  "heart-holster": {
    id: "heart-holster",
    name: "Heart Holster",
    subtitle: "+1 Max Heart Container & heal",
    colorHex: "#E8332A",
    tier: "blue",
  },
  "fat-bullets": {
    id: "fat-bullets",
    name: "Fat Bullets",
    subtitle: "+30% bullet damage & larger rounds",
    colorHex: "#F97316",
    tier: "green",
  },
  scope: {
    id: "scope",
    name: "Scope",
    subtitle: "Tighter aim & +15% projectile speed",
    colorHex: "#38BDF8",
    tier: "brown",
  },
  "shotgun-coffee": {
    id: "shotgun-coffee",
    name: "Shotgun Coffee",
    subtitle: "+18% move speed & brisker dodge roll",
    colorHex: "#A855F7",
    tier: "blue",
  },
  "omega-bullets": {
    id: "omega-bullets",
    name: "Omega Bullets",
    subtitle: "Final round in clip deals 2x damage",
    colorHex: "#EAB308",
    tier: "red",
  },
  "table-tech-blank": {
    id: "table-tech-blank",
    name: "Table Tech Blank",
    subtitle: "Flipping a table triggers a mini-Blank",
    colorHex: "#06B6D4",
    tier: "green",
  },
  "bouncy-bullets": {
    id: "bouncy-bullets",
    name: "Bouncy Bullets",
    subtitle: "All shots gain +2 wall ricochets",
    colorHex: "#10B981",
    tier: "blue",
  },
  "armor-vest": {
    id: "armor-vest",
    name: "Gunknight Armor",
    subtitle: "+2 Armor Shields immediately",
    colorHex: "#60A5FA",
    tier: "green",
  },
  "master-round": {
    id: "master-round",
    name: "Master Round",
    subtitle: "+1 Max Heart — Flawless Boss Victory!",
    colorHex: "#FACC15",
    tier: "black",
  },
};

export const LOOT_PASSIVE_IDS: readonly PassiveId[] = [
  "scope",
  "heart-holster",
  "shotgun-coffee",
  "bouncy-bullets",
  "fat-bullets",
  "table-tech-blank",
  "armor-vest",
  "omega-bullets",
];

export const ACTIVE_ITEMS: Readonly<Record<ActiveItemId, ActiveItemDef>> = {
  "supply-drop": {
    id: "supply-drop",
    name: "Supply Drop",
    subtitle: "Calls down an Ammo Box (single-use)",
    colorHex: "#3B82F6",
    tier: "brown",
    chargeMax: 0,
    singleUse: true,
  },
  "trusty-lockpicks": {
    id: "trusty-lockpicks",
    name: "Trusty Lockpicks",
    subtitle: "50% chance to unlock a chest for free",
    colorHex: "#F59E0B",
    tier: "brown",
    chargeMax: 220,
    singleUse: false,
  },
  molotov: {
    id: "molotov",
    name: "Molotov",
    subtitle: "Tosses a burning bottle of napalm",
    colorHex: "#F97316",
    tier: "brown",
    chargeMax: 220,
    singleUse: false,
  },
  medkit: {
    id: "medkit",
    name: "Medkit",
    subtitle: "Restores 2 Full Hearts (single-use)",
    colorHex: "#EF4444",
    tier: "blue",
    chargeMax: 0,
    singleUse: true,
  },
  "potion-of-lead-skin": {
    id: "potion-of-lead-skin",
    name: "Potion of Lead Skin",
    subtitle: "Brief invulnerability & bullet reflection",
    colorHex: "#94A3B8",
    tier: "green",
    chargeMax: 260,
    singleUse: false,
  },
  bomb: {
    id: "bomb",
    name: "Bomb",
    subtitle: "Detonates enemies, bullets & secret walls",
    colorHex: "#A855F7",
    tier: "blue",
    chargeMax: 180,
    singleUse: false,
  },
};

export const LOOT_ACTIVE_IDS: readonly ActiveItemId[] = [
  "supply-drop",
  "trusty-lockpicks",
  "molotov",
  "medkit",
  "bomb",
  "potion-of-lead-skin",
];

export const SYNERGIES: readonly SynergyDef[] = [
  {
    id: "kalibers-grip",
    name: "Kaliber's Grip",
    subtitle: "+20% bullet damage & tighter accuracy",
    requiredGun: "ak-47",
    requiredPassives: ["scope"],
  },
  {
    id: "heavy-artillery",
    name: "Heavy Artillery",
    subtitle: "+35% RPG explosion blast radius",
    requiredGun: "rpg-launcher",
    requiredPassives: ["fat-bullets"],
  },
  {
    id: "table-flipper",
    name: "Table Flipper",
    subtitle: "+50% flipped table HP & wider Table Blank",
    requiredPassives: ["table-tech-blank", "armor-vest"],
  },
  {
    id: "lead-storm",
    name: "Lead Storm",
    subtitle: "+25% shotgun pellet speed & fire rate",
    requiredGun: "shotgun-full",
    requiredPassives: ["shotgun-coffee"],
  },
];

export const ENEMIES: Readonly<Record<EnemyKind, EnemyDef>> = {
  "bullet-kin": {
    kind: "bullet-kin",
    name: "Bullet Kin",
    maxHp: 16,
    speed: 86,
    radius: 14,
    preferredRange: 210,
    attackCooldown: 1.5,
    score: 60,
    casingMin: 1,
    casingMax: 3,
    hitColorHex: "#F5C242",
  },
  "red-shotgun": {
    kind: "red-shotgun",
    name: "Red Shotgun Kin",
    maxHp: 28,
    speed: 72,
    radius: 16,
    preferredRange: 175,
    attackCooldown: 2.0,
    score: 110,
    casingMin: 2,
    casingMax: 4,
    hitColorHex: "#EF4444",
  },
  "blue-shotgun": {
    kind: "blue-shotgun",
    name: "Blue Shotgun Kin",
    maxHp: 34,
    speed: 68,
    radius: 16,
    preferredRange: 185,
    attackCooldown: 1.9,
    score: 135,
    casingMin: 2,
    casingMax: 5,
    hitColorHex: "#3B82F6",
  },
  "bullet-bat": {
    kind: "bullet-bat",
    name: "Bullat",
    maxHp: 11,
    speed: 142,
    radius: 12,
    preferredRange: 130,
    attackCooldown: 1.35,
    score: 75,
    casingMin: 1,
    casingMax: 2,
    hitColorHex: "#A855F7",
  },
  bookllet: {
    kind: "bookllet",
    name: "Bookllet",
    maxHp: 24,
    speed: 78,
    radius: 15,
    preferredRange: 240,
    attackCooldown: 2.1,
    score: 120,
    casingMin: 2,
    casingMax: 4,
    hitColorHex: "#E879F9",
  },
  blobulon: {
    kind: "blobulon",
    name: "Blobulon",
    maxHp: 26,
    speed: 82,
    radius: 16,
    preferredRange: 140,
    attackCooldown: 1.8,
    score: 100,
    casingMin: 1,
    casingMax: 3,
    hitColorHex: "#FB923C",
  },
  "mini-blobulon": {
    kind: "mini-blobulon",
    name: "Blobuloid",
    maxHp: 10,
    speed: 118,
    radius: 10,
    preferredRange: 110,
    attackCooldown: 1.7,
    score: 45,
    casingMin: 1,
    casingMax: 2,
    hitColorHex: "#FDBA74",
  },
  "gun-nut": {
    kind: "gun-nut",
    name: "Gun Nut",
    maxHp: 62,
    speed: 60,
    radius: 19,
    preferredRange: 125,
    attackCooldown: 2.3,
    score: 210,
    casingMin: 4,
    casingMax: 7,
    hitColorHex: "#94A3B8",
  },
  "gun-cultist": {
    kind: "gun-cultist",
    name: "Gun Cultist",
    maxHp: 22,
    speed: 88,
    radius: 14,
    preferredRange: 230,
    attackCooldown: 1.65,
    score: 115,
    casingMin: 2,
    casingMax: 4,
    hitColorHex: "#C084FC",
  },
  chancellor: {
    kind: "chancellor",
    name: "Bullet Kin Chancellor",
    maxHp: 24,
    speed: 130,
    radius: 12,
    preferredRange: 40,
    attackCooldown: 1.4,
    score: 80,
    casingMin: 2,
    casingMax: 4,
    hitColorHex: "#FACC15",
  },
};

export const BOSSES: Readonly<Record<BossKind, BossDef>> = {
  "bullet-king": {
    kind: "bullet-king",
    name: "BULLET KING",
    subtitle: "IN THE LEAD THRONE",
    maxHp: 340,
    speed: 62,
    radius: 30,
    attackCooldown: 1.55,
    score: 1000,
    hitColorHex: "#FACC15",
  },
  "trigger-smiley": {
    kind: "trigger-smiley",
    name: "SMILEY",
    subtitle: "DOUBLE TAP",
    maxHp: 220,
    speed: 82,
    radius: 26,
    attackCooldown: 1.45,
    score: 750,
    hitColorHex: "#FDE047",
  },
  "trigger-shades": {
    kind: "trigger-shades",
    name: "SHADES",
    subtitle: "DOUBLE TAP",
    maxHp: 220,
    speed: 76,
    radius: 26,
    attackCooldown: 1.65,
    score: 750,
    hitColorHex: "#F59E0B",
  },
  "gatling-gull": {
    kind: "gatling-gull",
    name: "GATLING GULL",
    subtitle: "RAPID FIRE RAPTOR",
    maxHp: 480,
    speed: 74,
    radius: 32,
    attackCooldown: 1.4,
    score: 1600,
    hitColorHex: "#F87171",
  },
};

const CHEST_RARITY_ORDER: readonly ChestRarity[] = ["brown", "blue", "green", "red", "black"];

const CHEST_WEIGHTS_BY_CHAMBER: Readonly<Record<1 | 2 | 3, readonly number[]>> = {
  1: [32, 34, 22, 9, 3],
  2: [18, 30, 28, 17, 7],
  3: [8, 22, 30, 26, 14],
};

export const CHEST_RARITY_COLORS: Readonly<Record<ChestRarity, string>> = {
  brown: "#B07A48",
  blue: "#3B82F6",
  green: "#22C55E",
  red: "#EF4444",
  black: "#C084FC",
};

export function pickChestRarity(chamber: 1 | 2 | 3, rng: () => number): ChestRarity {
  const weights = CHEST_WEIGHTS_BY_CHAMBER[chamber];
  let total = 0;
  for (const weight of weights) {
    total += weight;
  }
  let roll = rng() * total;
  for (let i = 0; i < weights.length; i += 1) {
    roll -= weights[i] ?? 0;
    if (roll <= 0) {
      return CHEST_RARITY_ORDER[i] ?? "blue";
    }
  }
  return "blue";
}

function rarityRank(rarity: ChestRarity): number {
  const idx = CHEST_RARITY_ORDER.indexOf(rarity);
  return idx >= 0 ? idx : 1;
}

export function pickLootGun(
  rarity: ChestRarity,
  ownedGuns: readonly GunId[],
  rng: () => number,
): GunId {
  const owned = new Set<GunId>(ownedGuns);
  const targetRank = rarityRank(rarity);
  const unowned = LOOT_GUN_IDS.filter((id) => !owned.has(id));
  const pool = unowned.length > 0 ? unowned : LOOT_GUN_IDS;
  const nearTier = pool.filter((id) => Math.abs(rarityRank(GUNS[id].tier) - targetRank) <= 1);
  const candidates = nearTier.length > 0 ? nearTier : pool;
  const idx = Math.floor(rng() * candidates.length);
  return candidates[idx] ?? "ak-47";
}

export function pickLootPassive(
  rarity: ChestRarity,
  ownedPassives: readonly PassiveId[],
  rng: () => number,
): PassiveId {
  const owned = new Set<PassiveId>(ownedPassives);
  const targetRank = rarityRank(rarity);
  const unowned = LOOT_PASSIVE_IDS.filter((id) => !owned.has(id));
  const pool = unowned.length > 0 ? unowned : LOOT_PASSIVE_IDS;
  const nearTier = pool.filter((id) => Math.abs(rarityRank(PASSIVES[id].tier) - targetRank) <= 1);
  const candidates = nearTier.length > 0 ? nearTier : pool;
  const idx = Math.floor(rng() * candidates.length);
  return candidates[idx] ?? "fat-bullets";
}

export function pickLootActive(
  rarity: ChestRarity,
  ownedActives: readonly ActiveItemId[],
  rng: () => number,
): ActiveItemId {
  const owned = new Set<ActiveItemId>(ownedActives);
  const targetRank = rarityRank(rarity);
  const unowned = LOOT_ACTIVE_IDS.filter((id) => !owned.has(id));
  const pool = unowned.length > 0 ? unowned : LOOT_ACTIVE_IDS;
  const nearTier = pool.filter(
    (id) => Math.abs(rarityRank(ACTIVE_ITEMS[id].tier) - targetRank) <= 1,
  );
  const candidates = nearTier.length > 0 ? nearTier : pool;
  const idx = Math.floor(rng() * candidates.length);
  return candidates[idx] ?? "medkit";
}
