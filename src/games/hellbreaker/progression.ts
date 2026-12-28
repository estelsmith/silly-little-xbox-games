import {
  DEFAULT_DIFFICULTY_SLIDERS,
  ESSENCE_MAX_ARMOR_CAP,
  ESSENCE_MAX_HP_CAP,
  MAX_LIFE_SIGILS,
  PLAYER_MAX_ARMOR,
  PLAYER_MAX_HP,
  SHIELD_REGEN_RATE,
} from "./constants.ts";
import type {
  CurrencyState,
  DifficultyPresetId,
  DifficultySliderKey,
  DifficultySliders,
  PickupKind,
  ShrineCategory,
  ShrineUpgradeId,
  SliderTier,
} from "./types.ts";

export interface ShrineUpgradeDef {
  readonly id: ShrineUpgradeId;
  readonly category: ShrineCategory;
  readonly title: string;
  readonly description: string;
  readonly costGold: number;
  readonly costRubies: number;
  readonly costWraithstones: number;
  readonly requires?: ShrineUpgradeId;
}

export interface UpgradeModifiers {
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

export const SHRINE_UPGRADES: readonly ShrineUpgradeDef[] = Object.freeze([
  // GUNS (4)
  {
    id: "shotgun-blast",
    category: "guns",
    title: "Blast Furnace",
    description: "Shotgun blasts erupt in molten shrapnel AoE on close hits and Superheated armor.",
    costGold: 50,
    costRubies: 0,
    costWraithstones: 0,
  },
  {
    id: "shredder-pincushion",
    category: "guns",
    title: "Pincushion Burst",
    description: "Shield Throw & Charge detonate embedded Shredder spikes in a 45% wider blast.",
    costGold: 75,
    costRubies: 0,
    costWraithstones: 0,
  },
  {
    id: "plasma-overload-amp",
    category: "guns",
    title: "Overload Surge",
    description: "Energy-shield Plasma Overloads detonate for +40% electric chain damage.",
    costGold: 100,
    costRubies: 1,
    costWraithstones: 0,
  },
  {
    id: "chainshot-eldritch",
    category: "guns",
    title: "Eldritch Blessing",
    description:
      "Charged Chainshot impacts deal +50% core damage to Leaders, Champions, and Bosses.",
    costGold: 125,
    costRubies: 1,
    costWraithstones: 1,
    requires: "plasma-overload-amp",
  },
  // SHIELD (4)
  {
    id: "shield-retaliation",
    category: "shield",
    title: "Retaliation Shock",
    description:
      "Parrying Green Hell Surge unleashes a close-range shockwave that staggers demons.",
    costGold: 50,
    costRubies: 0,
    costWraithstones: 0,
  },
  {
    id: "shield-steadfast",
    category: "shield",
    title: "Steadfast Bulwark",
    description: "Adds +50 max Shield Saw durability and accelerates shield recharge rate.",
    costGold: 75,
    costRubies: 0,
    costWraithstones: 0,
  },
  {
    id: "shield-power-toss",
    category: "shield",
    title: "Power Toss",
    description: "Thrown Shield Saw deals +50% cleave and heavy-embed shred damage.",
    costGold: 100,
    costRubies: 1,
    costWraithstones: 0,
    requires: "shield-retaliation",
  },
  {
    id: "shield-rune-mastery",
    category: "shield",
    title: "Rune Mastery",
    description: "Empowers all four Shield Runes with greater radius, damage, and chain reach.",
    costGold: 125,
    costRubies: 1,
    costWraithstones: 1,
    requires: "shield-steadfast",
  },
  // MELEE (4)
  {
    id: "gauntlet-fourth-charge",
    category: "melee",
    title: "Titan Knuckles",
    description: "Adds a 4th Power Gauntlet charge and unlocks the crushing 4-hit combo finisher.",
    costGold: 50,
    costRubies: 0,
    costWraithstones: 0,
  },
  {
    id: "unlock-flail",
    category: "melee",
    title: "Forge Iron Flail",
    description:
      "Unlocks the Iron Flail: wide 140° cleave, 2.5x armor shred, and Armor shard drops.",
    costGold: 75,
    costRubies: 1,
    costWraithstones: 0,
  },
  {
    id: "unlock-dreadmace",
    category: "melee",
    title: "Forge Dreadmace",
    description:
      "Unlocks the Dreadmace: colossal 4.5m AoE smash yielding Health & full ammo burst.",
    costGold: 100,
    costRubies: 1,
    costWraithstones: 0,
    requires: "unlock-flail",
  },
  {
    id: "melee-capstone",
    category: "melee",
    title: "Breaker's Wrath",
    description: "Grants a 2nd Dreadmace charge and infuses melee finishers with Shock (+25% dmg).",
    costGold: 150,
    costRubies: 1,
    costWraithstones: 1,
    requires: "unlock-dreadmace",
  },
]);

const SHRINE_UPGRADE_BY_ID: ReadonlyMap<ShrineUpgradeId, ShrineUpgradeDef> = new Map(
  SHRINE_UPGRADES.map((def) => [def.id, def]),
);

type NamedDifficultyPresetId = Exclude<DifficultyPresetId, "custom">;

export const DIFFICULTY_PRESETS: Readonly<Record<NamedDifficultyPresetId, DifficultySliders>> =
  Object.freeze({
    "aspiring-slayer": Object.freeze({
      preset: "aspiring-slayer",
      gameSpeed: 0.9,
      parryWindowTier: 5,
      projectileSpeedTier: 1,
      dazeDurationScale: 1.4,
      damageToPlayerScale: 0.5,
      damageToDemonsScale: 1.4,
    }),
    "hurt-me-plenty": DEFAULT_DIFFICULTY_SLIDERS,
    "ultra-violence": Object.freeze({
      preset: "ultra-violence",
      gameSpeed: 1.1,
      parryWindowTier: 2,
      projectileSpeedTier: 4,
      dazeDurationScale: 0.8,
      damageToPlayerScale: 1.75,
      damageToDemonsScale: 0.9,
    }),
    nightmare: Object.freeze({
      preset: "nightmare",
      gameSpeed: 1.2,
      parryWindowTier: 1,
      projectileSpeedTier: 5,
      dazeDurationScale: 0.6,
      damageToPlayerScale: 2.75,
      damageToDemonsScale: 0.8,
    }),
  });

const NAMED_PRESET_IDS: readonly NamedDifficultyPresetId[] = [
  "aspiring-slayer",
  "hurt-me-plenty",
  "ultra-violence",
  "nightmare",
];

const PARRY_WINDOW_BY_TIER: Readonly<Record<SliderTier, number>> = {
  1: 0.14,
  2: 0.2,
  3: 0.26,
  4: 0.33,
  5: 0.4,
};

const PROJECTILE_SPEED_BY_TIER: Readonly<Record<SliderTier, number>> = {
  1: 0.65,
  2: 0.82,
  3: 1.0,
  4: 1.2,
  5: 1.4,
};

interface SliderRangeSpec {
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly isTier: boolean;
}

const SLIDER_SPECS: Readonly<Record<DifficultySliderKey, SliderRangeSpec>> = {
  gameSpeed: { min: 0.5, max: 1.5, step: 0.1, isTier: false },
  parryWindowTier: { min: 1, max: 5, step: 1, isTier: true },
  projectileSpeedTier: { min: 1, max: 5, step: 1, isTier: true },
  dazeDurationScale: { min: 0.5, max: 1.5, step: 0.1, isTier: false },
  damageToPlayerScale: { min: 0.5, max: 5.0, step: 0.25, isTier: false },
  damageToDemonsScale: { min: 0.5, max: 2.0, step: 0.1, isTier: false },
};

const ESSENCE_HP_PER_TIER = 25;
const ESSENCE_ARMOR_PER_TIER = 25;
const ESSENCE_AMMO_SCALE_PER_TIER = 0.2;
const ESSENCE_MAX_AMMO_SCALE = 2.0;

const LIFE_SIGIL_REVIVE_HP_FRACTION = 0.5;
const LIFE_SIGIL_REVIVE_INVULN_SEC = 2.0;
const LIFE_SIGIL_REVIVE_KNOCKBACK_RADIUS = 8.0;

const ANTI_SOFTLOCK_LOW_HP_THRESHOLD = 0.4;
const ANTI_SOFTLOCK_CRITICAL_HP_THRESHOLD = 0.25;
const ANTI_SOFTLOCK_LOW_AMMO_THRESHOLD = 0.4;
const ANTI_SOFTLOCK_REINFORCE_AMMO_THRESHOLD = 0.35;
const ANTI_SOFTLOCK_REINFORCE_COOLDOWN_SEC = 10.0;

function isNamedPreset(value: unknown): value is NamedDifficultyPresetId {
  return (
    value === "aspiring-slayer" ||
    value === "hurt-me-plenty" ||
    value === "ultra-violence" ||
    value === "nightmare"
  );
}

function sanitizeSteppedFloat(
  value: unknown,
  min: number,
  max: number,
  step: number,
  fallback: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  const clamped = Math.max(min, Math.min(max, value));
  const stepped = Math.round(clamped / step) * step;
  const rounded = Math.round(stepped * 100) / 100;
  return Math.max(min, Math.min(max, rounded));
}

function sanitizeTier(value: unknown, fallback: SliderTier): SliderTier {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  const clamped = Math.max(1, Math.min(5, Math.round(value)));
  return clamped as SliderTier;
}

function detectMatchingPreset(values: Omit<DifficultySliders, "preset">): DifficultyPresetId {
  for (const presetId of NAMED_PRESET_IDS) {
    const preset = DIFFICULTY_PRESETS[presetId];
    if (
      values.gameSpeed === preset.gameSpeed &&
      values.parryWindowTier === preset.parryWindowTier &&
      values.projectileSpeedTier === preset.projectileSpeedTier &&
      values.dazeDurationScale === preset.dazeDurationScale &&
      values.damageToPlayerScale === preset.damageToPlayerScale &&
      values.damageToDemonsScale === preset.damageToDemonsScale
    ) {
      return presetId;
    }
  }
  return "custom";
}

export function createDefaultSliders(): DifficultySliders {
  return { ...DEFAULT_DIFFICULTY_SLIDERS };
}

export function sanitizeDifficultySliders(
  raw: Partial<DifficultySliders> | null | undefined,
): DifficultySliders {
  if (!raw || typeof raw !== "object") {
    return createDefaultSliders();
  }
  const base = isNamedPreset(raw.preset)
    ? DIFFICULTY_PRESETS[raw.preset]
    : DEFAULT_DIFFICULTY_SLIDERS;
  const values: Omit<DifficultySliders, "preset"> = {
    gameSpeed: sanitizeSteppedFloat(
      raw.gameSpeed,
      SLIDER_SPECS.gameSpeed.min,
      SLIDER_SPECS.gameSpeed.max,
      SLIDER_SPECS.gameSpeed.step,
      base.gameSpeed,
    ),
    parryWindowTier: sanitizeTier(raw.parryWindowTier, base.parryWindowTier),
    projectileSpeedTier: sanitizeTier(raw.projectileSpeedTier, base.projectileSpeedTier),
    dazeDurationScale: sanitizeSteppedFloat(
      raw.dazeDurationScale,
      SLIDER_SPECS.dazeDurationScale.min,
      SLIDER_SPECS.dazeDurationScale.max,
      SLIDER_SPECS.dazeDurationScale.step,
      base.dazeDurationScale,
    ),
    damageToPlayerScale: sanitizeSteppedFloat(
      raw.damageToPlayerScale,
      SLIDER_SPECS.damageToPlayerScale.min,
      SLIDER_SPECS.damageToPlayerScale.max,
      SLIDER_SPECS.damageToPlayerScale.step,
      base.damageToPlayerScale,
    ),
    damageToDemonsScale: sanitizeSteppedFloat(
      raw.damageToDemonsScale,
      SLIDER_SPECS.damageToDemonsScale.min,
      SLIDER_SPECS.damageToDemonsScale.max,
      SLIDER_SPECS.damageToDemonsScale.step,
      base.damageToDemonsScale,
    ),
  };
  return {
    preset: detectMatchingPreset(values),
    ...values,
  };
}

export function stepDifficultySlider(
  sliders: DifficultySliders,
  key: DifficultySliderKey,
  delta: number,
): DifficultySliders {
  const clean = sanitizeDifficultySliders(sliders);
  if (!Number.isFinite(delta) || delta === 0) {
    return clean;
  }
  const spec = SLIDER_SPECS[key];
  const current = clean[key];
  const rawNext = current + delta * spec.step;
  const nextVal = spec.isTier
    ? sanitizeTier(rawNext, clean[key] as SliderTier)
    : sanitizeSteppedFloat(rawNext, spec.min, spec.max, spec.step, current);

  const values: Omit<DifficultySliders, "preset"> = {
    gameSpeed: clean.gameSpeed,
    parryWindowTier: clean.parryWindowTier,
    projectileSpeedTier: clean.projectileSpeedTier,
    dazeDurationScale: clean.dazeDurationScale,
    damageToPlayerScale: clean.damageToPlayerScale,
    damageToDemonsScale: clean.damageToDemonsScale,
    [key]: nextVal,
  };
  return {
    preset: detectMatchingPreset(values),
    ...values,
  };
}

export function getParryWindowSec(tier: SliderTier): number {
  return PARRY_WINDOW_BY_TIER[sanitizeTier(tier, DEFAULT_DIFFICULTY_SLIDERS.parryWindowTier)];
}

export function getProjectileSpeedScale(tier: SliderTier): number {
  return PROJECTILE_SPEED_BY_TIER[
    sanitizeTier(tier, DEFAULT_DIFFICULTY_SLIDERS.projectileSpeedTier)
  ];
}

export function computeUpgradeModifiers(purchased: ReadonlySet<ShrineUpgradeId>): UpgradeModifiers {
  const steadfast = purchased.has("shield-steadfast");
  const capstone = purchased.has("melee-capstone");
  return {
    shotgunBlastAoe: purchased.has("shotgun-blast"),
    pincushionRadiusMult: purchased.has("shredder-pincushion") ? 1.45 : 1,
    plasmaOverloadMult: purchased.has("plasma-overload-amp") ? 1.4 : 1,
    chainshotBossMult: purchased.has("chainshot-eldritch") ? 1.5 : 1,
    shieldRetaliationAoe: purchased.has("shield-retaliation"),
    bonusMaxShieldHp: steadfast ? 50 : 0,
    shieldRegenRate: steadfast ? SHIELD_REGEN_RATE + 25 : SHIELD_REGEN_RATE,
    shieldThrowDmgMult: purchased.has("shield-power-toss") ? 1.5 : 1,
    runeEmpowered: purchased.has("shield-rune-mastery"),
    gauntletBonusCharges: purchased.has("gauntlet-fourth-charge") ? 1 : 0,
    dreadmaceBonusCharges: capstone ? 1 : 0,
    meleeCapstoneShock: capstone,
  };
}

export function canPurchaseShrineUpgrade(
  id: ShrineUpgradeId,
  currencies: CurrencyState,
  purchased: ReadonlySet<ShrineUpgradeId>,
): boolean {
  const def = SHRINE_UPGRADE_BY_ID.get(id);
  if (!def) {
    return false;
  }
  if (purchased.has(id)) {
    return false;
  }
  if (def.requires !== undefined && !purchased.has(def.requires)) {
    return false;
  }
  return (
    currencies.gold >= def.costGold &&
    currencies.rubies >= def.costRubies &&
    currencies.wraithstones >= def.costWraithstones
  );
}

export function purchaseShrineUpgrade(
  id: ShrineUpgradeId,
  currencies: CurrencyState,
  purchased: ReadonlySet<ShrineUpgradeId>,
): {
  readonly ok: boolean;
  readonly currencies: CurrencyState;
  readonly nextPurchased: ReadonlySet<ShrineUpgradeId>;
} {
  const def = SHRINE_UPGRADE_BY_ID.get(id);
  if (!def || !canPurchaseShrineUpgrade(id, currencies, purchased)) {
    return {
      ok: false,
      currencies,
      nextPurchased: purchased,
    };
  }
  const nextPurchased = new Set<ShrineUpgradeId>(purchased);
  nextPurchased.add(id);
  const nextCurrencies: CurrencyState = {
    ...currencies,
    gold: currencies.gold - def.costGold,
    rubies: currencies.rubies - def.costRubies,
    wraithstones: currencies.wraithstones - def.costWraithstones,
  };
  return {
    ok: true,
    currencies: nextCurrencies,
    nextPurchased,
  };
}

export function applyDemonicEssenceCaps(essenceCount: number): {
  readonly maxHp: number;
  readonly maxArmor: number;
  readonly ammoCapScale: number;
} {
  const tiers = Number.isFinite(essenceCount) ? Math.max(0, Math.floor(essenceCount)) : 0;
  const maxHp = Math.min(ESSENCE_MAX_HP_CAP, PLAYER_MAX_HP + tiers * ESSENCE_HP_PER_TIER);
  const maxArmor = Math.min(
    ESSENCE_MAX_ARMOR_CAP,
    PLAYER_MAX_ARMOR + tiers * ESSENCE_ARMOR_PER_TIER,
  );
  const rawAmmoScale = 1 + tiers * ESSENCE_AMMO_SCALE_PER_TIER;
  const ammoCapScale = Math.min(ESSENCE_MAX_AMMO_SCALE, Math.round(rawAmmoScale * 100) / 100);
  return { maxHp, maxArmor, ammoCapScale };
}

export function consumeLifeSigilRevive(currencies: CurrencyState): {
  readonly revived: boolean;
  readonly currencies: CurrencyState;
  readonly reviveHpFraction: number;
  readonly invulnSec: number;
  readonly knockbackRadius: number;
} {
  const cap = Number.isFinite(currencies.maxLifeSigils)
    ? Math.max(0, Math.min(MAX_LIFE_SIGILS, Math.floor(currencies.maxLifeSigils)))
    : MAX_LIFE_SIGILS;
  const available = Number.isFinite(currencies.lifeSigils)
    ? Math.max(0, Math.min(cap, Math.floor(currencies.lifeSigils)))
    : 0;
  if (available <= 0) {
    return {
      revived: false,
      currencies,
      reviveHpFraction: 0,
      invulnSec: 0,
      knockbackRadius: 0,
    };
  }
  return {
    revived: true,
    currencies: {
      ...currencies,
      lifeSigils: available - 1,
      maxLifeSigils: cap,
    },
    reviveHpFraction: LIFE_SIGIL_REVIVE_HP_FRACTION,
    invulnSec: LIFE_SIGIL_REVIVE_INVULN_SEC,
    knockbackRadius: LIFE_SIGIL_REVIVE_KNOCKBACK_RADIUS,
  };
}

export function evaluateAntiSoftlockDropPolicy(params: {
  readonly hpRatio: number;
  readonly primaryAmmoRatio: number;
  readonly isMeleeKill: boolean;
  readonly isGloryStrike: boolean;
}): {
  readonly guaranteeHealthDrop: boolean;
  readonly healthDropAmount: number;
  readonly guaranteeUniversalAmmo: boolean;
  readonly universalAmmoFraction: number;
  readonly recommendedPickup: PickupKind;
} {
  const hpRatio = Number.isFinite(params.hpRatio) ? Math.max(0, Math.min(1, params.hpRatio)) : 1;
  const ammoRatio = Number.isFinite(params.primaryAmmoRatio)
    ? Math.max(0, Math.min(1, params.primaryAmmoRatio))
    : 1;

  const lowHp = hpRatio < ANTI_SOFTLOCK_LOW_HP_THRESHOLD;
  const criticalHp = hpRatio < ANTI_SOFTLOCK_CRITICAL_HP_THRESHOLD;
  const lowAmmo = ammoRatio < ANTI_SOFTLOCK_LOW_AMMO_THRESHOLD;

  const guaranteeHealthDrop = lowHp || params.isGloryStrike;
  const healthDropAmount = params.isGloryStrike ? 25 : criticalHp ? 20 : lowHp ? 14 : 0;

  const guaranteeUniversalAmmo = params.isMeleeKill || params.isGloryStrike || lowAmmo;
  const universalAmmoFraction = params.isGloryStrike
    ? 0.35
    : params.isMeleeKill && lowAmmo
      ? 0.3
      : params.isMeleeKill
        ? 0.2
        : lowAmmo
          ? 0.25
          : 0;

  const recommendedPickup: PickupKind = guaranteeHealthDrop
    ? "health"
    : guaranteeUniversalAmmo
      ? "universal-ammo"
      : "gold";

  return {
    guaranteeHealthDrop,
    healthDropAmount,
    guaranteeUniversalAmmo,
    universalAmmoFraction,
    recommendedPickup,
  };
}

export function computeRetryAmmoFloor(current: number, max: number, minFraction = 0.4): number {
  if (!Number.isFinite(max) || max <= 0) {
    return 0;
  }
  const safeMax = Math.floor(max);
  const safeCurrent = Number.isFinite(current) ? Math.max(0, Math.floor(current)) : 0;
  const safeFraction = Number.isFinite(minFraction) ? Math.max(0, Math.min(1, minFraction)) : 0.4;
  const floor = Math.ceil(safeMax * safeFraction);
  return Math.min(safeMax, Math.max(safeCurrent, floor));
}

export function shouldTriggerFodderReinforcement(params: {
  readonly activeBossOrHeavyCount: number;
  readonly activeFodderCount: number;
  readonly hpRatio: number;
  readonly primaryAmmoRatio: number;
  readonly sinceLastReinforcementSec: number;
}): boolean {
  if (params.activeBossOrHeavyCount <= 0) {
    return false;
  }
  if (params.activeFodderCount > 1) {
    return false;
  }
  if (
    !Number.isFinite(params.sinceLastReinforcementSec) ||
    params.sinceLastReinforcementSec < ANTI_SOFTLOCK_REINFORCE_COOLDOWN_SEC
  ) {
    return false;
  }
  const hpDry = Number.isFinite(params.hpRatio) && params.hpRatio < ANTI_SOFTLOCK_LOW_HP_THRESHOLD;
  const ammoDry =
    Number.isFinite(params.primaryAmmoRatio) &&
    params.primaryAmmoRatio < ANTI_SOFTLOCK_REINFORCE_AMMO_THRESHOLD;
  return hpDry || ammoDry;
}
