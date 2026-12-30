import {
  MELEE_WEAPON_SPECS,
  WEAPON_RARITY_DAMAGE_MULT,
  WEAPON_RARITY_LABELS,
  WEAPON_RARITY_RELOAD_MULT,
  WEAPON_SPECS,
} from "./constants.ts";
import type { MeleeWeaponId, ThrowableKind, WeaponId, WeaponRarityTier } from "./types.ts";

interface GearStat {
  readonly label: string;
  readonly value: string;
  /** Bar length, 0 to 1, against the best item of the same kind. */
  readonly fraction: number;
  /** Set when the next upgrade changes this stat. */
  readonly next?: { readonly value: string; readonly fraction: number };
}

export interface GearSheet {
  readonly title: string;
  readonly tag: string;
  readonly note: string;
  readonly stats: readonly GearStat[];
}

const WEAPON_NOTES: Readonly<Record<WeaponId, string>> = {
  "assault-rifle": "Steady at any distance. The safe pick.",
  "holo-shotgun": "Clears a doorway. Weak past 30 m.",
  "keris-smg": "Fastest trigger in the locker. Burns ammo.",
  "mk110-sniper": "Drops specials from across the valley.",
  "casull-revolver": "Six heavy rounds. Rewards headshots.",
  flamethrower: "Sets a whole horde alight up close.",
  "thumper-gl": "One shell, one crater. Mind your feet.",
};

const MELEE_NOTES: Readonly<Record<MeleeWeaponId, string>> = {
  "wonderboy-bat": "Wide swing that shoves the horde back.",
  katana: "Quick, long cuts that take limbs off.",
  "fire-axe": "Slow and brutal. Bites through armor.",
};

const THROWABLE_SHEETS: Readonly<Record<ThrowableKind, GearSheet>> = {
  frag: {
    title: "M67 Frag Grenade",
    tag: "THROWABLE",
    note: "Hardest single blast you can throw.",
    stats: [
      { label: "DAMAGE", value: "240", fraction: 1 },
      { label: "RADIUS", value: "8.5 m", fraction: 1 },
      { label: "BURNS FOR", value: "4.5 s", fraction: 4.5 / 8.5 },
    ],
  },
  molotov: {
    title: "Molotov Cocktail",
    tag: "THROWABLE",
    note: "Three pools of fire that hold a choke point.",
    stats: [
      { label: "DAMAGE", value: "45", fraction: 45 / 240 },
      { label: "RADIUS", value: "4.5 m", fraction: 4.5 / 8.5 },
      { label: "BURNS FOR", value: "8.5 s", fraction: 1 },
    ],
  },
  "bait-grenade": {
    title: "Sludge Bait Grenade",
    tag: "THROWABLE",
    note: "Pulls the horde to one spot, then goes off.",
    stats: [
      { label: "DAMAGE", value: "160", fraction: 160 / 240 },
      { label: "RADIUS", value: "6.5 m", fraction: 6.5 / 8.5 },
      { label: "LURES FROM", value: "24 m", fraction: 1 },
      { label: "LURES FOR", value: "6 s", fraction: 1 },
    ],
  },
};

const weaponSpecs = Object.values(WEAPON_SPECS);
const meleeSpecs = Object.values(MELEE_WEAPON_SPECS);
const TOP_TIER_DAMAGE = WEAPON_RARITY_DAMAGE_MULT[4];
const MAX_SHOT_DAMAGE = Math.max(...weaponSpecs.map((s) => s.damage * s.pellets)) * TOP_TIER_DAMAGE;
const MAX_FIRE_RATE = Math.max(...weaponSpecs.map((s) => 1 / s.fireIntervalSec));
const MAX_MAGAZINE = Math.max(...weaponSpecs.map((s) => s.magSize));
const MAX_RANGE = Math.max(...weaponSpecs.map((s) => s.range));
const FASTEST_RELOAD_SEC =
  Math.min(...weaponSpecs.map((s) => s.reloadSec)) * WEAPON_RARITY_RELOAD_MULT[4];
const MAX_MELEE_DAMAGE = Math.max(...meleeSpecs.map((s) => s.damage));
const MAX_SWING_RATE = Math.max(...meleeSpecs.map((s) => 1 / s.cooldownFreshSec));
const MAX_REACH = Math.max(...meleeSpecs.map((s) => s.range));
const MAX_KNOCKBACK = Math.max(...meleeSpecs.map((s) => s.knockback));

export function getWeaponSheet(
  id: WeaponId,
  tier: WeaponRarityTier,
  showUpgrade: boolean,
): GearSheet {
  const spec = WEAPON_SPECS[id];
  const nextTier = showUpgrade && tier < 4 ? ((tier + 1) as WeaponRarityTier) : null;
  const damageAt = (t: WeaponRarityTier): number => spec.damage * WEAPON_RARITY_DAMAGE_MULT[t];
  const reloadAt = (t: WeaponRarityTier): number => spec.reloadSec * WEAPON_RARITY_RELOAD_MULT[t];
  const damageStat = (t: WeaponRarityTier) => ({
    value:
      spec.pellets > 1
        ? `${String(Math.round(damageAt(t)))} x ${String(spec.pellets)}`
        : String(Math.round(damageAt(t))),
    // Square root: one grenade shell would otherwise flatten every rifle to an empty bar.
    fraction: Math.sqrt((damageAt(t) * spec.pellets) / MAX_SHOT_DAMAGE),
  });
  const reloadStat = (t: WeaponRarityTier) => ({
    value: `${reloadAt(t).toFixed(2)} s`,
    fraction: FASTEST_RELOAD_SEC / reloadAt(t),
  });
  const rate = 1 / spec.fireIntervalSec;
  return {
    title: spec.name,
    tag: WEAPON_RARITY_LABELS[tier].toUpperCase(),
    note: WEAPON_NOTES[id],
    stats: [
      {
        label: "DAMAGE",
        ...damageStat(tier),
        ...(nextTier === null ? {} : { next: damageStat(nextTier) }),
      },
      { label: "FIRE RATE", value: `${rate.toFixed(1)} /s`, fraction: rate / MAX_FIRE_RATE },
      {
        label: "RELOAD",
        ...reloadStat(tier),
        ...(nextTier === null ? {} : { next: reloadStat(nextTier) }),
      },
      { label: "MAGAZINE", value: String(spec.magSize), fraction: spec.magSize / MAX_MAGAZINE },
      { label: "RANGE", value: `${String(spec.range)} m`, fraction: spec.range / MAX_RANGE },
    ],
  };
}

export function getMeleeSheet(id: MeleeWeaponId): GearSheet {
  const spec = MELEE_WEAPON_SPECS[id];
  const rate = 1 / spec.cooldownFreshSec;
  return {
    title: spec.name,
    tag: spec.isBladed ? "BLADED" : "BLUNT",
    note: MELEE_NOTES[id],
    stats: [
      { label: "DAMAGE", value: String(spec.damage), fraction: spec.damage / MAX_MELEE_DAMAGE },
      { label: "SWINGS", value: `${rate.toFixed(1)} /s`, fraction: rate / MAX_SWING_RATE },
      { label: "REACH", value: `${spec.range.toFixed(1)} m`, fraction: spec.range / MAX_REACH },
      {
        label: "KNOCKBACK",
        value: String(spec.knockback),
        fraction: spec.knockback / MAX_KNOCKBACK,
      },
    ],
  };
}

export function getThrowableSheet(kind: ThrowableKind): GearSheet {
  return THROWABLE_SHEETS[kind];
}
