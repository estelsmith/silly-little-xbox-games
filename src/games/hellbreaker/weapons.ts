import { clamp, finiteOrZero } from "../../shared/gameMath.ts";
import {
  MELEE_ANIM_SEC,
  MELEE_DAMAGES,
  MELEE_MAX_CHARGES,
  MELEE_RANGE,
  MELEE_RECHARGE_SEC,
  SHOTGUN_COOLDOWN_SEC,
  SHOTGUN_MAX_SHELLS,
  SHOTGUN_PELLETS,
  SHOTGUN_PELLET_DAMAGE,
  SHOTGUN_RANGE,
  SHOTGUN_SPREAD_RAD,
  SHOTGUN_START_SHELLS,
} from "./constants.ts";
import type {
  AmmoPools,
  MeleeWeaponId,
  ReticleStyle,
  ShieldRuneId,
  WeaponClass,
  WeaponId,
} from "./types.ts";

interface UpgradeModifiersLike {
  readonly shotgunBlastAoe: boolean;
  readonly pincushionRadiusMult: number;
  readonly plasmaOverloadMult: number;
  readonly chainshotBossMult: number;
  readonly shieldRetaliationAoe: boolean;
  readonly bonusMaxShieldHp: number;
  readonly shieldRegenRate: number;
  readonly shieldThrowDmgMult: number;
  readonly runeEmpowered: boolean;
  readonly gauntletBonusCharges: number;
  readonly dreadmaceBonusCharges: number;
  readonly meleeCapstoneShock: boolean;
}

export interface WeaponDefinition {
  readonly id: WeaponId;
  readonly name: string;
  readonly shortLabel: string;
  readonly weaponClass: WeaponClass;
  readonly variantPair: WeaponId | null;
  readonly ammoPool: keyof Pick<AmmoPools, "shells" | "spikes" | "cells" | "cores" | "bfcBolts">;
  readonly ammoPerShot: number;
  readonly cooldownSec: number;
  readonly range: number;
  readonly pellets: number;
  readonly spreadRad: number;
  readonly damagePerHit: number;
  readonly headshotMultiplier: number;
  readonly reticle: ReticleStyle;
  readonly armorHeatFactor: number;
  readonly plasmaFactor: number;
  readonly isProjectile: boolean;
  readonly roleSummary: string;
}

export interface MeleeDefinition {
  readonly id: MeleeWeaponId;
  readonly name: string;
  readonly baseMaxCharges: number;
  readonly rechargeSec: number;
  readonly range: number;
  readonly coneCos: number;
  readonly comboDamages: readonly number[];
  readonly hitstopSec: readonly number[];
  readonly animSec: number;
  readonly armorShredMultiplier: number;
  readonly shattersSuperheated: boolean;
}

export interface ShieldRuneDefinition {
  readonly id: ShieldRuneId;
  readonly name: string;
  readonly description: string;
  readonly cooldownSec: number;
}

export interface DamageResolutionInput {
  readonly rawDamage: number;
  readonly sourceKind:
    | "ballistic"
    | "plasma"
    | "melee-gauntlet"
    | "melee-flail"
    | "melee-dreadmace"
    | "shield-throw"
    | "shield-charge"
    | "chainshot-full"
    | "bfc"
    | "rune"
    | "reflected";
  readonly armorHeatGain: number;
  readonly plasmaMultiplier: number;
  readonly applyShock?: boolean;
  readonly addEmbeddedSpike?: boolean;
  readonly applyBurnSec?: number;
  readonly demonDamageScale: number;
  readonly upgradeMods: UpgradeModifiersLike;
}

export interface DamageResolutionResult {
  readonly hpDamage: number;
  readonly armorDamage: number;
  readonly energyShieldDamage: number;
  readonly becameSuperheated: boolean;
  readonly shatteredMetalArmor: boolean;
  readonly overloadedEnergyShield: boolean;
  readonly triggeredShock: boolean;
  readonly blockedByMorale: boolean;
}

interface RuneParryEffect {
  readonly damage: number;
  readonly radius: number;
  readonly range: number;
  readonly daggerCount: number;
  readonly turretDurationSec: number;
  readonly staggerSec: number;
  readonly applyShock: boolean;
}

const SHOCKED_DAMAGE_MULT = 1.25;
const SHOCKED_DURATION_SEC = 4.0;
const ENERGY_SHIELD_BALLISTIC_MULT = 0.25;
const ENERGY_SHIELD_LIGHT_MULT = 0.75;
const ENERGY_SHIELD_OVERLOAD_GAIN_FACTOR = 1.15;
const METAL_ARMOR_MITIGATION_SHARE = 0.6;
const METAL_ARMOR_PASS_THROUGH = 1 - METAL_ARMOR_MITIGATION_SHARE;
const BOSS_HP_THRESHOLD = 400;
const MAX_EMBEDDED_SPIKES = 12;

const START_SPIKES = 60;
const START_CELLS = 80;
const START_CORES = 8;
const START_BFC_BOLTS = 1;

const ZERO_DAMAGE_RESULT: DamageResolutionResult = Object.freeze({
  hpDamage: 0,
  armorDamage: 0,
  energyShieldDamage: 0,
  becameSuperheated: false,
  shatteredMetalArmor: false,
  overloadedEnergyShield: false,
  triggeredShock: false,
  blockedByMorale: false,
});

const MORALE_BLOCKED_RESULT: DamageResolutionResult = Object.freeze({
  hpDamage: 0,
  armorDamage: 0,
  energyShieldDamage: 0,
  becameSuperheated: false,
  shatteredMetalArmor: false,
  overloadedEnergyShield: false,
  triggeredShock: false,
  blockedByMorale: true,
});

const EMPTY_PINCUSHION_RESULT: { readonly radius: number; readonly damage: number } = Object.freeze(
  {
    radius: 0,
    damage: 0,
  },
);

export const WEAPON_ORDER: readonly WeaponId[] = Object.freeze([
  "combat-shotgun",
  "super-shotgun",
  "shredder",
  "impaler",
  "accelerator",
  "cycler",
  "chainshot",
  "bfc",
]);

export const BASE_AMMO_CAPS: Readonly<Record<WeaponDefinition["ammoPool"], number>> = Object.freeze(
  {
    shells: SHOTGUN_MAX_SHELLS,
    spikes: 90,
    cells: 120,
    cores: 12,
    bfcBolts: 2,
  },
);

export const WEAPON_DEFS: Readonly<Record<WeaponId, WeaponDefinition>> = Object.freeze({
  "combat-shotgun": Object.freeze({
    id: "combat-shotgun",
    name: "Combat Shotgun",
    shortLabel: "CSG",
    weaponClass: "shotgun",
    variantPair: "super-shotgun",
    ammoPool: "shells",
    ammoPerShot: 1,
    cooldownSec: SHOTGUN_COOLDOWN_SEC,
    range: SHOTGUN_RANGE,
    pellets: SHOTGUN_PELLETS,
    spreadRad: SHOTGUN_SPREAD_RAD,
    damagePerHit: SHOTGUN_PELLET_DAMAGE,
    headshotMultiplier: 1.35,
    reticle: "shotgun-arcs",
    armorHeatFactor: 0.06,
    plasmaFactor: 0,
    isProjectile: false,
    roleSummary:
      "8-pellet incendiary scattergun. Burns demons for armor shards and rapidly heats metal armor.",
  }),
  "super-shotgun": Object.freeze({
    id: "super-shotgun",
    name: "Super Shotgun",
    shortLabel: "SSG",
    weaponClass: "shotgun",
    variantPair: "combat-shotgun",
    ammoPool: "shells",
    ammoPerShot: 2,
    cooldownSec: 1.05,
    range: 22,
    pellets: 12,
    spreadRad: 0.115,
    damagePerHit: 14,
    headshotMultiplier: 1.25,
    reticle: "shotgun-arcs",
    armorHeatFactor: 0.08,
    plasmaFactor: 0,
    isProjectile: false,
    roleSummary:
      "12-pellet double-barrel point-blank deleter. Consumes 2 shells for crushing close-range burst.",
  }),
  shredder: Object.freeze({
    id: "shredder",
    name: "Shredder",
    shortLabel: "SHR",
    weaponClass: "railspike",
    variantPair: "impaler",
    ammoPool: "spikes",
    ammoPerShot: 1,
    cooldownSec: 0.11,
    range: 46,
    pellets: 1,
    spreadRad: 0.022,
    damagePerHit: 16,
    headshotMultiplier: 1.4,
    reticle: "precision-chevron",
    armorHeatFactor: 0.16,
    plasmaFactor: 0,
    isProjectile: false,
    roleSummary:
      "Rapid railspike repeater. Stacks Pincushion spikes that detonate on Shield Throw, Charge, or Flail.",
  }),
  impaler: Object.freeze({
    id: "impaler",
    name: "Impaler",
    shortLabel: "IMP",
    weaponClass: "railspike",
    variantPair: "shredder",
    ammoPool: "spikes",
    ammoPerShot: 2,
    cooldownSec: 0.72,
    range: 64,
    pellets: 1,
    spreadRad: 0.004,
    damagePerHit: 78,
    headshotMultiplier: 2.0,
    reticle: "precision-chevron",
    armorHeatFactor: 0.35,
    plasmaFactor: 0,
    isProjectile: false,
    roleSummary:
      "Heavy precision railspike. 2x headshots refill +1 melee charge; Stalwart parries refund ammo.",
  }),
  accelerator: Object.freeze({
    id: "accelerator",
    name: "Accelerator",
    shortLabel: "ACC",
    weaponClass: "plasma",
    variantPair: "cycler",
    ammoPool: "cells",
    ammoPerShot: 1,
    cooldownSec: 0.1,
    range: 42,
    pellets: 1,
    spreadRad: 0.028,
    damagePerHit: 15,
    headshotMultiplier: 1.25,
    reticle: "plasma-ring",
    armorHeatFactor: 0.14,
    plasmaFactor: 1.65,
    isProjectile: false,
    roleSummary:
      "Rapid plasma repeater that builds heat and destabilizes Blue Energy Shields into electric blasts.",
  }),
  cycler: Object.freeze({
    id: "cycler",
    name: "Cycler",
    shortLabel: "CYC",
    weaponClass: "plasma",
    variantPair: "accelerator",
    ammoPool: "cells",
    ammoPerShot: 2,
    cooldownSec: 0.24,
    range: 44,
    pellets: 2,
    spreadRad: 0.036,
    damagePerHit: 19,
    headshotMultiplier: 1.25,
    reticle: "plasma-ring",
    armorHeatFactor: 0.1,
    plasmaFactor: 1.85,
    isProjectile: false,
    roleSummary:
      "Twin-barrel arc plasma rifle. Applies Shocked (+25% damage taken) and chains shield overloads.",
  }),
  chainshot: Object.freeze({
    id: "chainshot",
    name: "Chainshot",
    shortLabel: "CHN",
    weaponClass: "chainshot",
    variantPair: null,
    ammoPool: "cores",
    ammoPerShot: 1,
    cooldownSec: 0.85,
    range: 36,
    pellets: 1,
    spreadRad: 0.01,
    damagePerHit: 115,
    headshotMultiplier: 1.3,
    reticle: "shotgun-arcs",
    armorHeatFactor: 0.4,
    plasmaFactor: 0,
    isProjectile: true,
    roleSummary:
      "Hold-charge iron cannonball. Full charge shatters Superheated metal; Eldritch Blessing grants free max-charge on Green Parry.",
  }),
  bfc: Object.freeze({
    id: "bfc",
    name: "Ballistic Force Crossbow",
    shortLabel: "BFC",
    weaponClass: "ultimate",
    variantPair: null,
    ammoPool: "bfcBolts",
    ammoPerShot: 1,
    cooldownSec: 1.4,
    range: 68,
    pellets: 1,
    spreadRad: 0,
    damagePerHit: 420,
    headshotMultiplier: 1.0,
    reticle: "bfc-halo",
    armorHeatFactor: 1.0,
    plasmaFactor: 2.5,
    isProjectile: true,
    roleSummary:
      "Ultimate siege crossbow firing a room-clearing arcane bolt with massive blast damage.",
  }),
});

export const MELEE_DEFS: Readonly<Record<MeleeWeaponId, MeleeDefinition>> = Object.freeze({
  gauntlet: Object.freeze({
    id: "gauntlet",
    name: "Power Gauntlet",
    baseMaxCharges: MELEE_MAX_CHARGES,
    rechargeSec: MELEE_RECHARGE_SEC,
    range: MELEE_RANGE,
    coneCos: Math.cos((55 * Math.PI) / 180),
    comboDamages: Object.freeze([MELEE_DAMAGES[0], MELEE_DAMAGES[1], MELEE_DAMAGES[2], 82]),
    hitstopSec: Object.freeze([0.035, 0.05, 0.065, 0.075]),
    animSec: MELEE_ANIM_SEC,
    armorShredMultiplier: 1.0,
    shattersSuperheated: false,
  }),
  flail: Object.freeze({
    id: "flail",
    name: "Iron Flail",
    baseMaxCharges: 3,
    rechargeSec: 9.0,
    range: 4.1,
    coneCos: Math.cos((70 * Math.PI) / 180),
    comboDamages: Object.freeze([58, 72, 96]),
    hitstopSec: Object.freeze([0.05, 0.06, 0.075]),
    animSec: 0.36,
    armorShredMultiplier: 2.5,
    shattersSuperheated: true,
  }),
  dreadmace: Object.freeze({
    id: "dreadmace",
    name: "Dreadmace",
    baseMaxCharges: 1,
    rechargeSec: 18.0,
    range: 4.5,
    coneCos: Math.cos((80 * Math.PI) / 180),
    comboDamages: Object.freeze([165, 195]),
    hitstopSec: Object.freeze([0.09, 0.095]),
    animSec: 0.48,
    armorShredMultiplier: 3.0,
    shattersSuperheated: true,
  }),
});

export const SHIELD_RUNE_DEFS: Readonly<Record<ShieldRuneId, ShieldRuneDefinition>> = Object.freeze(
  {
    "ground-fissure": Object.freeze({
      id: "ground-fissure",
      name: "Ground Fissure",
      description:
        "Green parries unleash a forward seismic fissure that staggers demons and drops armor shards.",
      cooldownSec: 4.5,
    }),
    "holy-swarm": Object.freeze({
      id: "holy-swarm",
      name: "Holy Swarm",
      description:
        "Green parries release homing energy daggers that seek nearby demons across the courtyard.",
      cooldownSec: 4.0,
    }),
    "auto-turret": Object.freeze({
      id: "auto-turret",
      name: "Auto Turret",
      description:
        "Green parries deploy a rapid shoulder turret burst that shreds fodder and drops health.",
      cooldownSec: 6.0,
    }),
    "heaven-splitter": Object.freeze({
      id: "heaven-splitter",
      name: "Heaven Splitter",
      description:
        "Green parries call down an orbital lightning bolt that stuns in an AoE and applies Shocked (+25% damage).",
      cooldownSec: 5.5,
    }),
  },
);

const RUNE_PARRY_BASE: Readonly<Record<ShieldRuneId, RuneParryEffect>> = Object.freeze({
  "ground-fissure": Object.freeze({
    damage: 95,
    radius: 3.2,
    range: 14,
    daggerCount: 0,
    turretDurationSec: 0,
    staggerSec: 1.4,
    applyShock: false,
  }),
  "holy-swarm": Object.freeze({
    damage: 42,
    radius: 1.8,
    range: 24,
    daggerCount: 4,
    turretDurationSec: 0,
    staggerSec: 0.6,
    applyShock: false,
  }),
  "auto-turret": Object.freeze({
    damage: 22,
    radius: 1.2,
    range: 26,
    daggerCount: 0,
    turretDurationSec: 4.5,
    staggerSec: 0.35,
    applyShock: false,
  }),
  "heaven-splitter": Object.freeze({
    damage: 115,
    radius: 5.0,
    range: 20,
    daggerCount: 0,
    turretDurationSec: 0,
    staggerSec: 2.0,
    applyShock: true,
  }),
});

const RUNE_PARRY_UPGRADED: Readonly<Record<ShieldRuneId, RuneParryEffect>> = Object.freeze({
  "ground-fissure": Object.freeze({
    damage: 135,
    radius: 4.2,
    range: 18,
    daggerCount: 0,
    turretDurationSec: 0,
    staggerSec: 1.9,
    applyShock: false,
  }),
  "holy-swarm": Object.freeze({
    damage: 58,
    radius: 2.2,
    range: 28,
    daggerCount: 6,
    turretDurationSec: 0,
    staggerSec: 0.9,
    applyShock: false,
  }),
  "auto-turret": Object.freeze({
    damage: 30,
    radius: 1.5,
    range: 30,
    daggerCount: 0,
    turretDurationSec: 6.5,
    staggerSec: 0.5,
    applyShock: false,
  }),
  "heaven-splitter": Object.freeze({
    damage: 160,
    radius: 6.4,
    range: 24,
    daggerCount: 0,
    turretDurationSec: 0,
    staggerSec: 2.6,
    applyShock: true,
  }),
});

function sanitizePositiveScale(raw: number, fallback: number): number {
  const value = finiteOrZero(raw);
  return value > 0 ? value : fallback;
}

export function createInitialAmmoPools(ammoScale = 1): AmmoPools {
  const scale = clamp(sanitizePositiveScale(ammoScale, 1), 0.5, 4);
  const maxShells = Math.max(1, Math.round(BASE_AMMO_CAPS.shells * scale));
  const maxSpikes = Math.max(1, Math.round(BASE_AMMO_CAPS.spikes * scale));
  const maxCells = Math.max(1, Math.round(BASE_AMMO_CAPS.cells * scale));
  const maxCores = Math.max(1, Math.round(BASE_AMMO_CAPS.cores * scale));
  const maxBfcBolts = Math.max(
    BASE_AMMO_CAPS.bfcBolts,
    Math.round(BASE_AMMO_CAPS.bfcBolts * scale),
  );

  return {
    shells: Math.min(maxShells, Math.round(SHOTGUN_START_SHELLS * scale)),
    maxShells,
    spikes: Math.min(maxSpikes, Math.round(START_SPIKES * scale)),
    maxSpikes,
    cells: Math.min(maxCells, Math.round(START_CELLS * scale)),
    maxCells,
    cores: Math.min(maxCores, Math.round(START_CORES * scale)),
    maxCores,
    bfcBolts: Math.min(maxBfcBolts, START_BFC_BOLTS),
    maxBfcBolts,
  };
}

export function getAmmoForWeapon(
  ammo: AmmoPools,
  weaponId: WeaponId,
): { readonly current: number; readonly max: number } {
  const pool = WEAPON_DEFS[weaponId].ammoPool;
  switch (pool) {
    case "shells":
      return { current: ammo.shells, max: ammo.maxShells };
    case "spikes":
      return { current: ammo.spikes, max: ammo.maxSpikes };
    case "cells":
      return { current: ammo.cells, max: ammo.maxCells };
    case "cores":
      return { current: ammo.cores, max: ammo.maxCores };
    case "bfcBolts":
      return { current: ammo.bfcBolts, max: ammo.maxBfcBolts };
  }
}

export function consumeWeaponAmmo(ammo: AmmoPools, weaponId: WeaponId): AmmoPools | null {
  const def = WEAPON_DEFS[weaponId];
  const cost = def.ammoPerShot;

  switch (def.ammoPool) {
    case "shells":
      return ammo.shells >= cost ? { ...ammo, shells: ammo.shells - cost } : null;
    case "spikes":
      return ammo.spikes >= cost ? { ...ammo, spikes: ammo.spikes - cost } : null;
    case "cells":
      return ammo.cells >= cost ? { ...ammo, cells: ammo.cells - cost } : null;
    case "cores":
      return ammo.cores >= cost ? { ...ammo, cores: ammo.cores - cost } : null;
    case "bfcBolts":
      return ammo.bfcBolts >= cost ? { ...ammo, bfcBolts: ammo.bfcBolts - cost } : null;
  }
}

export function refillUniversalAmmo(ammo: AmmoPools, fraction: number): AmmoPools {
  const frac = clamp(finiteOrZero(fraction), 0, 1);
  if (frac <= 0) {
    return ammo;
  }
  const addShells = Math.max(1, Math.ceil(ammo.maxShells * frac));
  const addSpikes = Math.max(1, Math.ceil(ammo.maxSpikes * frac));
  const addCells = Math.max(1, Math.ceil(ammo.maxCells * frac));
  const addCores = Math.max(1, Math.ceil(ammo.maxCores * frac));

  return {
    ...ammo,
    shells: Math.min(ammo.maxShells, ammo.shells + addShells),
    spikes: Math.min(ammo.maxSpikes, ammo.spikes + addSpikes),
    cells: Math.min(ammo.maxCells, ammo.cells + addCells),
    cores: Math.min(ammo.maxCores, ammo.cores + addCores),
  };
}

export function clampAmmoRetryFloor(ammo: AmmoPools, minFraction = 0.4): AmmoPools {
  const frac = clamp(finiteOrZero(minFraction), 0, 1);
  return {
    ...ammo,
    shells: Math.min(ammo.maxShells, Math.max(ammo.shells, Math.ceil(ammo.maxShells * frac))),
    spikes: Math.min(ammo.maxSpikes, Math.max(ammo.spikes, Math.ceil(ammo.maxSpikes * frac))),
    cells: Math.min(ammo.maxCells, Math.max(ammo.cells, Math.ceil(ammo.maxCells * frac))),
    cores: Math.min(ammo.maxCores, Math.max(ammo.cores, Math.ceil(ammo.maxCores * frac))),
    bfcBolts: clamp(ammo.bfcBolts, 0, ammo.maxBfcBolts),
  };
}

export function getWeaponVariant(weaponId: WeaponId): WeaponId {
  return WEAPON_DEFS[weaponId].variantPair ?? weaponId;
}

export function getDirectSlotWeapon(slot: 1 | 2 | 3 | 4, current: WeaponId): WeaponId {
  switch (slot) {
    case 1:
      return current === "combat-shotgun" ? "super-shotgun" : "combat-shotgun";
    case 2:
      return current === "shredder" ? "impaler" : "shredder";
    case 3:
      if (current === "accelerator") {
        return "cycler";
      }
      if (current === "cycler") {
        return "chainshot";
      }
      return "accelerator";
    case 4:
      return "bfc";
  }
}

function isSuperheatShatterSource(sourceKind: DamageResolutionInput["sourceKind"]): boolean {
  switch (sourceKind) {
    case "shield-throw":
    case "shield-charge":
    case "melee-flail":
    case "melee-dreadmace":
    case "chainshot-full":
    case "bfc":
      return true;
    default:
      return false;
  }
}

function isMeleeSource(sourceKind: DamageResolutionInput["sourceKind"]): boolean {
  return (
    sourceKind === "melee-gauntlet" ||
    sourceKind === "melee-flail" ||
    sourceKind === "melee-dreadmace"
  );
}

function getMetalArmorShredMultiplier(sourceKind: DamageResolutionInput["sourceKind"]): number {
  switch (sourceKind) {
    case "melee-flail":
      return MELEE_DEFS.flail.armorShredMultiplier;
    case "melee-dreadmace":
      return MELEE_DEFS.dreadmace.armorShredMultiplier;
    case "chainshot-full":
    case "shield-charge":
    case "bfc":
    case "reflected":
      return 1.6;
    default:
      return 1.0;
  }
}

export function resolveArmorAndShieldDamage(
  enemy: {
    hp: number;
    maxHp: number;
    metalArmor: number;
    maxMetalArmor: number;
    armorHeat: number;
    superheated: boolean;
    energyShield: number;
    maxEnergyShield: number;
    plasmaOverload: number;
    moraleShieldActive: boolean;
    embeddedSpikes: number;
    shockedTimer: number;
    burningTimer: number;
  },
  input: DamageResolutionInput,
): DamageResolutionResult {
  if (enemy.hp <= 0) {
    return ZERO_DAMAGE_RESULT;
  }
  if (enemy.moraleShieldActive) {
    return MORALE_BLOCKED_RESULT;
  }

  const raw = Math.max(0, finiteOrZero(input.rawDamage));
  const demonScale = Math.max(0, finiteOrZero(input.demonDamageScale));
  const wasShocked = enemy.shockedTimer > 0;

  let triggeredShock = false;
  if (
    input.applyShock === true ||
    (isMeleeSource(input.sourceKind) && input.upgradeMods.meleeCapstoneShock)
  ) {
    enemy.shockedTimer = Math.max(enemy.shockedTimer, SHOCKED_DURATION_SEC);
    triggeredShock = true;
  }

  if (input.addEmbeddedSpike === true) {
    enemy.embeddedSpikes = Math.min(MAX_EMBEDDED_SPIKES, enemy.embeddedSpikes + 1);
  }

  if (input.applyBurnSec !== undefined && input.applyBurnSec > 0) {
    enemy.burningTimer = Math.max(enemy.burningTimer, finiteOrZero(input.applyBurnSec));
  }

  let remainingDmg = raw * demonScale;
  if (wasShocked) {
    remainingDmg *= SHOCKED_DAMAGE_MULT;
  }
  if (input.sourceKind === "shield-throw") {
    remainingDmg *= sanitizePositiveScale(input.upgradeMods.shieldThrowDmgMult, 1);
  } else if (input.sourceKind === "chainshot-full" && enemy.maxHp >= BOSS_HP_THRESHOLD) {
    remainingDmg *= sanitizePositiveScale(input.upgradeMods.chainshotBossMult, 1);
  }

  let energyShieldDamage = 0;
  let overloadedEnergyShield = false;

  if (enemy.energyShield > 0) {
    const prevShield = enemy.energyShield;
    const overloadAmp = sanitizePositiveScale(input.upgradeMods.plasmaOverloadMult, 1);
    const plasmaInputMult = Math.max(0, finiteOrZero(input.plasmaMultiplier));

    let shieldMult = 1.0;
    let buildsOverload = false;

    if (input.sourceKind === "ballistic") {
      shieldMult = ENERGY_SHIELD_BALLISTIC_MULT;
    } else if (input.sourceKind === "plasma") {
      shieldMult = Math.max(1, plasmaInputMult) * overloadAmp;
      buildsOverload = true;
    } else if (input.sourceKind === "bfc") {
      shieldMult = Math.max(2.0, plasmaInputMult) * overloadAmp;
      buildsOverload = true;
    } else if (input.sourceKind === "melee-gauntlet" || input.sourceKind === "shield-throw") {
      shieldMult = ENERGY_SHIELD_LIGHT_MULT;
    } else if (input.sourceKind === "rune" || input.sourceKind === "reflected") {
      shieldMult = Math.max(1.25, plasmaInputMult);
      buildsOverload = plasmaInputMult > 0;
    } else if (plasmaInputMult > 0) {
      shieldMult = Math.max(1, plasmaInputMult);
      buildsOverload = true;
    }

    const shieldAttempt = remainingDmg * shieldMult;
    const absorbed = Math.min(prevShield, shieldAttempt);
    enemy.energyShield = Math.max(0, prevShield - shieldAttempt);
    energyShieldDamage = absorbed;

    if (buildsOverload) {
      const denom = Math.max(1, enemy.maxEnergyShield);
      const gain =
        input.sourceKind === "bfc"
          ? 1
          : (shieldAttempt / denom) * ENERGY_SHIELD_OVERLOAD_GAIN_FACTOR;
      enemy.plasmaOverload = clamp(enemy.plasmaOverload + gain, 0, 1);
    }

    if (enemy.plasmaOverload >= 1 || (enemy.energyShield <= 0 && buildsOverload)) {
      overloadedEnergyShield = true;
      energyShieldDamage = prevShield;
      enemy.energyShield = 0;
      enemy.plasmaOverload = 0;
      enemy.shockedTimer = Math.max(enemy.shockedTimer, SHOCKED_DURATION_SEC);
      triggeredShock = true;
    }

    if (enemy.energyShield > 0) {
      remainingDmg = 0;
    } else {
      const overflow = Math.max(0, shieldAttempt - prevShield);
      remainingDmg = shieldMult > 0 ? overflow / shieldMult : 0;
    }
  }

  let armorDamage = 0;
  let becameSuperheated = false;
  let shatteredMetalArmor = false;

  if (enemy.metalArmor > 0 && enemy.energyShield <= 0) {
    if (enemy.superheated && isSuperheatShatterSource(input.sourceKind)) {
      shatteredMetalArmor = true;
      armorDamage = enemy.metalArmor;
      enemy.metalArmor = 0;
      enemy.armorHeat = 0;
      enemy.superheated = false;
    } else if (remainingDmg > 0 || input.armorHeatGain > 0) {
      const heatGain = Math.max(0, finiteOrZero(input.armorHeatGain));
      if (heatGain > 0 && !enemy.superheated) {
        enemy.armorHeat = clamp(enemy.armorHeat + heatGain, 0, 1);
        if (enemy.armorHeat >= 1) {
          enemy.superheated = true;
          becameSuperheated = true;
        }
      }

      if (remainingDmg > 0) {
        const shredMult = getMetalArmorShredMultiplier(input.sourceKind);
        const armorShare = remainingDmg * METAL_ARMOR_MITIGATION_SHARE * shredMult;
        const actualArmorDmg = Math.min(enemy.metalArmor, armorShare);
        enemy.metalArmor = Math.max(0, enemy.metalArmor - actualArmorDmg);
        armorDamage = actualArmorDmg;

        if (enemy.metalArmor <= 0) {
          enemy.armorHeat = 0;
          enemy.superheated = false;
          const usedFrac = armorShare > 0 ? actualArmorDmg / armorShare : 1;
          remainingDmg =
            remainingDmg * METAL_ARMOR_PASS_THROUGH +
            remainingDmg * METAL_ARMOR_MITIGATION_SHARE * (1 - usedFrac);
        } else {
          remainingDmg *= METAL_ARMOR_PASS_THROUGH;
        }
      }
    }
  }

  const hpDamage = Math.min(enemy.hp, Math.max(0, remainingDmg));
  enemy.hp = Math.max(0, enemy.hp - hpDamage);

  return {
    hpDamage,
    armorDamage,
    energyShieldDamage,
    becameSuperheated,
    shatteredMetalArmor,
    overloadedEnergyShield,
    triggeredShock,
    blockedByMorale: false,
  };
}

export function computeSuperheatShatterAoe(upgradeMods: UpgradeModifiersLike): {
  readonly radius: number;
  readonly damage: number;
  readonly staggerSec: number;
} {
  return {
    radius: upgradeMods.shieldRetaliationAoe ? 6.2 : 5.5,
    damage: upgradeMods.shotgunBlastAoe ? 215 : 180,
    staggerSec: 1.8,
  };
}

export function computePlasmaOverloadAoe(upgradeMods: UpgradeModifiersLike): {
  readonly radius: number;
  readonly damage: number;
  readonly staggerSec: number;
  readonly shockSec: number;
} {
  const mult = sanitizePositiveScale(upgradeMods.plasmaOverloadMult, 1);
  return {
    radius: Number((6.0 * (1 + (mult - 1) * 0.35)).toFixed(2)),
    damage: Math.round(145 * mult),
    staggerSec: 1.5,
    shockSec: 4.5,
  };
}

export function computePincushionDetonation(
  embeddedSpikes: number,
  upgradeMods: UpgradeModifiersLike,
): { readonly radius: number; readonly damage: number } {
  const spikes = Math.min(
    MAX_EMBEDDED_SPIKES,
    Math.floor(Math.max(0, finiteOrZero(embeddedSpikes))),
  );
  if (spikes <= 0) {
    return EMPTY_PINCUSHION_RESULT;
  }
  const radiusMult = sanitizePositiveScale(upgradeMods.pincushionRadiusMult, 1);
  const baseRadius = 3.2 + Math.min(spikes, 8) * 0.25;
  const baseDamage = 35 + spikes * 26;
  return {
    radius: Number((baseRadius * radiusMult).toFixed(2)),
    damage: Math.round(baseDamage * (1 + (radiusMult - 1) * 0.5)),
  };
}

export function computeRuneParryEffect(
  runeId: ShieldRuneId,
  upgraded: boolean,
): {
  readonly damage: number;
  readonly radius: number;
  readonly range: number;
  readonly daggerCount: number;
  readonly turretDurationSec: number;
  readonly staggerSec: number;
  readonly applyShock: boolean;
} {
  return upgraded ? RUNE_PARRY_UPGRADED[runeId] : RUNE_PARRY_BASE[runeId];
}
