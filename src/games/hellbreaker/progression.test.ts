import { describe, expect, it } from "vitest";
import {
  DEFAULT_DIFFICULTY_SLIDERS,
  ESSENCE_MAX_ARMOR_CAP,
  ESSENCE_MAX_HP_CAP,
  MAX_LIFE_SIGILS,
  PLAYER_MAX_ARMOR,
  PLAYER_MAX_HP,
  SHIELD_REGEN_RATE,
} from "./constants.ts";
import {
  DIFFICULTY_PRESETS,
  SHRINE_UPGRADES,
  applyDemonicEssenceCaps,
  canPurchaseShrineUpgrade,
  computeRetryAmmoFloor,
  computeUpgradeModifiers,
  consumeLifeSigilRevive,
  createDefaultSliders,
  evaluateAntiSoftlockDropPolicy,
  getParryWindowSec,
  getProjectileSpeedScale,
  purchaseShrineUpgrade,
  sanitizeDifficultySliders,
  shouldTriggerFodderReinforcement,
  stepDifficultySlider,
} from "./progression.ts";
import type { CurrencyState, DifficultySliders, ShrineUpgradeId, SliderTier } from "./types.ts";

function makeCurrencies(overrides?: Partial<CurrencyState>): CurrencyState {
  return {
    gold: 0,
    rubies: 0,
    wraithstones: 0,
    essenceCount: 0,
    lifeSigils: 1,
    maxLifeSigils: MAX_LIFE_SIGILS,
    ...overrides,
  };
}

describe("hellbreaker progression — Sentinel Shrine upgrades", () => {
  it("defines 12 unique upgrades evenly split across guns, shield, and melee", () => {
    expect(SHRINE_UPGRADES).toHaveLength(12);

    const ids = new Set(SHRINE_UPGRADES.map((u) => u.id));
    expect(ids.size).toBe(12);

    const guns = SHRINE_UPGRADES.filter((u) => u.category === "guns");
    const shield = SHRINE_UPGRADES.filter((u) => u.category === "shield");
    const melee = SHRINE_UPGRADES.filter((u) => u.category === "melee");
    expect(guns).toHaveLength(4);
    expect(shield).toHaveLength(4);
    expect(melee).toHaveLength(4);

    for (const upgrade of SHRINE_UPGRADES) {
      expect(upgrade.title.length).toBeGreaterThan(0);
      expect(upgrade.description.length).toBeGreaterThan(0);
      expect(upgrade.costGold).toBeGreaterThan(0);
      expect(upgrade.costRubies).toBeGreaterThanOrEqual(0);
      expect(upgrade.costWraithstones).toBeGreaterThanOrEqual(0);
      if (upgrade.requires) {
        expect(ids.has(upgrade.requires)).toBe(true);
      }
    }
  });

  it("enforces affordability, prerequisites, duplicate protection, and unknown IDs", () => {
    const empty = new Set<ShrineUpgradeId>();
    const broke = makeCurrencies({ gold: 25, rubies: 0, wraithstones: 0 });
    expect(canPurchaseShrineUpgrade("shotgun-blast", broke, empty)).toBe(false);

    const rich = makeCurrencies({ gold: 500, rubies: 10, wraithstones: 10 });
    expect(canPurchaseShrineUpgrade("shotgun-blast", rich, empty)).toBe(true);

    // Prerequisite check: chainshot-eldritch requires plasma-overload-amp
    expect(canPurchaseShrineUpgrade("chainshot-eldritch", rich, empty)).toBe(false);
    expect(
      canPurchaseShrineUpgrade("chainshot-eldritch", rich, new Set(["plasma-overload-amp"])),
    ).toBe(true);

    // Insufficient rubies / wraithstones
    expect(
      canPurchaseShrineUpgrade(
        "plasma-overload-amp",
        makeCurrencies({ gold: 200, rubies: 0, wraithstones: 5 }),
        empty,
      ),
    ).toBe(false);
    expect(
      canPurchaseShrineUpgrade(
        "chainshot-eldritch",
        makeCurrencies({ gold: 500, rubies: 5, wraithstones: 0 }),
        new Set(["plasma-overload-amp"]),
      ),
    ).toBe(false);

    // Already purchased
    expect(canPurchaseShrineUpgrade("shotgun-blast", rich, new Set(["shotgun-blast"]))).toBe(false);

    // Unknown ID guard
    expect(canPurchaseShrineUpgrade("unknown-upgrade" as ShrineUpgradeId, rich, empty)).toBe(false);
  });

  it("deducts currencies immutably and unlocks prerequisites through full 12-upgrade purchase", () => {
    const startCurrencies = makeCurrencies({
      gold: 2000,
      rubies: 20,
      wraithstones: 10,
      essenceCount: 2,
      lifeSigils: 2,
    });
    const startPurchased = new Set<ShrineUpgradeId>();

    // Failed purchase preserves exact references
    const failed = purchaseShrineUpgrade("melee-capstone", startCurrencies, startPurchased);
    expect(failed.ok).toBe(false);
    expect(failed.currencies).toBe(startCurrencies);
    expect(failed.nextPurchased).toBe(startPurchased);

    // Unknown ID fails cleanly
    const unknown = purchaseShrineUpgrade(
      "nonexistent" as ShrineUpgradeId,
      startCurrencies,
      startPurchased,
    );
    expect(unknown.ok).toBe(false);

    // Buy every single upgrade in catalog order (prerequisites appear before dependents)
    let currencies = startCurrencies;
    let purchased: ReadonlySet<ShrineUpgradeId> = startPurchased;
    let totalGold = 0;
    let totalRubies = 0;
    let totalWraithstones = 0;

    for (const def of SHRINE_UPGRADES) {
      const res = purchaseShrineUpgrade(def.id, currencies, purchased);
      expect(res.ok).toBe(true);
      expect(res.nextPurchased.has(def.id)).toBe(true);
      totalGold += def.costGold;
      totalRubies += def.costRubies;
      totalWraithstones += def.costWraithstones;
      currencies = res.currencies;
      purchased = res.nextPurchased;
    }

    expect(purchased.size).toBe(12);
    expect(currencies.gold).toBe(startCurrencies.gold - totalGold);
    expect(currencies.rubies).toBe(startCurrencies.rubies - totalRubies);
    expect(currencies.wraithstones).toBe(startCurrencies.wraithstones - totalWraithstones);
    expect(currencies.essenceCount).toBe(2);
    expect(currencies.lifeSigils).toBe(2);
    // Original set was never mutated
    expect(startPurchased.size).toBe(0);
  });

  it("computes baseline and upgraded combat modifiers accurately", () => {
    const base = computeUpgradeModifiers(new Set());
    expect(base).toEqual({
      shotgunBlastAoe: false,
      pincushionRadiusMult: 1,
      plasmaOverloadMult: 1,
      chainshotBossMult: 1,
      shieldRetaliationAoe: false,
      bonusMaxShieldHp: 0,
      shieldRegenRate: SHIELD_REGEN_RATE,
      shieldThrowDmgMult: 1,
      runeEmpowered: false,
      gauntletBonusCharges: 0,
      dreadmaceBonusCharges: 0,
      meleeCapstoneShock: false,
    });

    const all = computeUpgradeModifiers(new Set(SHRINE_UPGRADES.map((u) => u.id)));
    expect(all).toEqual({
      shotgunBlastAoe: true,
      pincushionRadiusMult: 1.45,
      plasmaOverloadMult: 1.4,
      chainshotBossMult: 1.5,
      shieldRetaliationAoe: true,
      bonusMaxShieldHp: 50,
      shieldRegenRate: SHIELD_REGEN_RATE + 25,
      shieldThrowDmgMult: 1.5,
      runeEmpowered: true,
      gauntletBonusCharges: 1,
      dreadmaceBonusCharges: 1,
      meleeCapstoneShock: true,
    });
  });
});

describe("hellbreaker progression — Demonic Essence & Life Sigils", () => {
  it("scales permanent Health, Armor, and Ammo caps monotonically and respects maximum caps", () => {
    expect(applyDemonicEssenceCaps(0)).toEqual({
      maxHp: PLAYER_MAX_HP,
      maxArmor: PLAYER_MAX_ARMOR,
      ammoCapScale: 1,
    });
    expect(applyDemonicEssenceCaps(1)).toEqual({
      maxHp: 125,
      maxArmor: 75,
      ammoCapScale: 1.2,
    });
    expect(applyDemonicEssenceCaps(2)).toEqual({
      maxHp: 150,
      maxArmor: 100,
      ammoCapScale: 1.4,
    });
    expect(applyDemonicEssenceCaps(3)).toEqual({
      maxHp: 175,
      maxArmor: 125,
      ammoCapScale: 1.6,
    });
    expect(applyDemonicEssenceCaps(4)).toEqual({
      maxHp: ESSENCE_MAX_HP_CAP,
      maxArmor: ESSENCE_MAX_ARMOR_CAP,
      ammoCapScale: 1.8,
    });
    expect(applyDemonicEssenceCaps(5)).toEqual({
      maxHp: ESSENCE_MAX_HP_CAP,
      maxArmor: ESSENCE_MAX_ARMOR_CAP,
      ammoCapScale: 2,
    });
    // Overshoot and invalid values clamp cleanly
    expect(applyDemonicEssenceCaps(99)).toEqual({
      maxHp: ESSENCE_MAX_HP_CAP,
      maxArmor: ESSENCE_MAX_ARMOR_CAP,
      ammoCapScale: 2,
    });
    expect(applyDemonicEssenceCaps(-3)).toEqual({
      maxHp: PLAYER_MAX_HP,
      maxArmor: PLAYER_MAX_ARMOR,
      ammoCapScale: 1,
    });
    expect(applyDemonicEssenceCaps(Number.NaN)).toEqual({
      maxHp: PLAYER_MAX_HP,
      maxArmor: PLAYER_MAX_ARMOR,
      ammoCapScale: 1,
    });
  });

  it("consumes Life Sigils on lethal hits down to zero and stops reviving when exhausted", () => {
    let currencies = makeCurrencies({ lifeSigils: 3, maxLifeSigils: MAX_LIFE_SIGILS });

    for (let expectedRemaining = 2; expectedRemaining >= 0; expectedRemaining -= 1) {
      const res = consumeLifeSigilRevive(currencies);
      expect(res.revived).toBe(true);
      expect(res.currencies.lifeSigils).toBe(expectedRemaining);
      expect(res.reviveHpFraction).toBe(0.5);
      expect(res.invulnSec).toBe(2.0);
      expect(res.knockbackRadius).toBe(8.0);
      currencies = res.currencies;
    }

    const exhausted = consumeLifeSigilRevive(currencies);
    expect(exhausted.revived).toBe(false);
    expect(exhausted.currencies).toBe(currencies);
    expect(exhausted.reviveHpFraction).toBe(0);
    expect(exhausted.invulnSec).toBe(0);
    expect(exhausted.knockbackRadius).toBe(0);
  });

  it("clamps invalid or over-cap Life Sigil counts safely", () => {
    const overCap = makeCurrencies({ lifeSigils: 10, maxLifeSigils: 9 });
    const res = consumeLifeSigilRevive(overCap);
    expect(res.revived).toBe(true);
    expect(res.currencies.maxLifeSigils).toBe(MAX_LIFE_SIGILS);
    expect(res.currencies.lifeSigils).toBe(MAX_LIFE_SIGILS - 1);

    const nanSigils = makeCurrencies({
      lifeSigils: Number.NaN,
      maxLifeSigils: Number.POSITIVE_INFINITY,
    });
    const failed = consumeLifeSigilRevive(nanSigils);
    expect(failed.revived).toBe(false);
  });
});

describe("hellbreaker progression — Difficulty Sliders & Presets", () => {
  it("exposes 4 presets matching difficulty ordering and default Hurt Me Plenty", () => {
    expect(createDefaultSliders()).toEqual(DEFAULT_DIFFICULTY_SLIDERS);
    expect(DIFFICULTY_PRESETS["hurt-me-plenty"]).toEqual(DEFAULT_DIFFICULTY_SLIDERS);

    const aspiring = DIFFICULTY_PRESETS["aspiring-slayer"];
    const hmp = DIFFICULTY_PRESETS["hurt-me-plenty"];
    const uv = DIFFICULTY_PRESETS["ultra-violence"];
    const nightmare = DIFFICULTY_PRESETS.nightmare;

    expect(aspiring.damageToPlayerScale).toBeLessThan(hmp.damageToPlayerScale);
    expect(hmp.damageToPlayerScale).toBeLessThan(uv.damageToPlayerScale);
    expect(uv.damageToPlayerScale).toBeLessThan(nightmare.damageToPlayerScale);

    expect(aspiring.parryWindowTier).toBeGreaterThan(hmp.parryWindowTier);
    expect(hmp.parryWindowTier).toBeGreaterThan(uv.parryWindowTier);
    expect(uv.parryWindowTier).toBeGreaterThan(nightmare.parryWindowTier);

    expect(aspiring.projectileSpeedTier).toBeLessThan(hmp.projectileSpeedTier);
    expect(hmp.projectileSpeedTier).toBeLessThan(uv.projectileSpeedTier);
    expect(uv.projectileSpeedTier).toBeLessThan(nightmare.projectileSpeedTier);
  });

  it("maps parry window and projectile speed tiers accurately and clamps invalid inputs", () => {
    const expectedParry: readonly [SliderTier, number][] = [
      [1, 0.14],
      [2, 0.2],
      [3, 0.26],
      [4, 0.33],
      [5, 0.4],
    ];
    for (const [tier, sec] of expectedParry) {
      expect(getParryWindowSec(tier)).toBe(sec);
    }
    expect(getParryWindowSec(0 as SliderTier)).toBe(0.14);
    expect(getParryWindowSec(99 as SliderTier)).toBe(0.4);
    expect(getParryWindowSec(Number.NaN as SliderTier)).toBe(0.26);

    const expectedProj: readonly [SliderTier, number][] = [
      [1, 0.65],
      [2, 0.82],
      [3, 1.0],
      [4, 1.2],
      [5, 1.4],
    ];
    for (const [tier, mult] of expectedProj) {
      expect(getProjectileSpeedScale(tier)).toBe(mult);
    }
    expect(getProjectileSpeedScale(-5 as SliderTier)).toBe(0.65);
    expect(getProjectileSpeedScale(12 as SliderTier)).toBe(1.4);
  });

  it("sanitizes partial, out-of-range, and malformed slider inputs", () => {
    expect(sanitizeDifficultySliders(null)).toEqual(DEFAULT_DIFFICULTY_SLIDERS);
    expect(sanitizeDifficultySliders(undefined)).toEqual(DEFAULT_DIFFICULTY_SLIDERS);
    expect(sanitizeDifficultySliders({ preset: "nightmare" })).toEqual(
      DIFFICULTY_PRESETS.nightmare,
    );

    const clamped = sanitizeDifficultySliders({
      preset: "custom",
      gameSpeed: 9.9,
      parryWindowTier: 0 as SliderTier,
      projectileSpeedTier: 9 as SliderTier,
      dazeDurationScale: 0.01,
      damageToPlayerScale: 100,
      damageToDemonsScale: -2,
    });
    expect(clamped).toEqual({
      preset: "custom",
      gameSpeed: 1.5,
      parryWindowTier: 1,
      projectileSpeedTier: 5,
      dazeDurationScale: 0.5,
      damageToPlayerScale: 5.0,
      damageToDemonsScale: 0.5,
    });

    const nanFallback = sanitizeDifficultySliders({
      preset: "aspiring-slayer",
      gameSpeed: Number.NaN,
      parryWindowTier: Number.POSITIVE_INFINITY as SliderTier,
    });
    expect(nanFallback).toEqual(DIFFICULTY_PRESETS["aspiring-slayer"]);
  });

  it("steps all 6 sliders with clamping, switches to custom, and recovers matching preset", () => {
    let sliders: DifficultySliders = createDefaultSliders();

    // Zero or non-finite delta is a no-op
    expect(stepDifficultySlider(sliders, "gameSpeed", 0)).toEqual(sliders);
    expect(stepDifficultySlider(sliders, "gameSpeed", Number.NaN)).toEqual(sliders);

    // Step gameSpeed up -> custom, step back -> hurt-me-plenty
    sliders = stepDifficultySlider(sliders, "gameSpeed", 1);
    expect(sliders.gameSpeed).toBe(1.1);
    expect(sliders.preset).toBe("custom");
    sliders = stepDifficultySlider(sliders, "gameSpeed", -1);
    expect(sliders.gameSpeed).toBe(1.0);
    expect(sliders.preset).toBe("hurt-me-plenty");

    // Step every other slider across min/max bounds
    const maxSpeed = stepDifficultySlider(sliders, "gameSpeed", 20);
    expect(maxSpeed.gameSpeed).toBe(1.5);
    const minSpeed = stepDifficultySlider(sliders, "gameSpeed", -20);
    expect(minSpeed.gameSpeed).toBe(0.5);

    const upParry = stepDifficultySlider(sliders, "parryWindowTier", 1);
    expect(upParry.parryWindowTier).toBe(4);
    expect(stepDifficultySlider(upParry, "parryWindowTier", 10).parryWindowTier).toBe(5);

    const downProj = stepDifficultySlider(sliders, "projectileSpeedTier", -2);
    expect(downProj.projectileSpeedTier).toBe(1);
    expect(stepDifficultySlider(downProj, "projectileSpeedTier", -5).projectileSpeedTier).toBe(1);

    const upDaze = stepDifficultySlider(sliders, "dazeDurationScale", 3);
    expect(upDaze.dazeDurationScale).toBe(1.3);

    const upPlayerDmg = stepDifficultySlider(sliders, "damageToPlayerScale", 2);
    expect(upPlayerDmg.damageToPlayerScale).toBe(1.5);
    expect(stepDifficultySlider(sliders, "damageToPlayerScale", 100).damageToPlayerScale).toBe(5.0);

    const downDemonDmg = stepDifficultySlider(sliders, "damageToDemonsScale", -3);
    expect(downDemonDmg.damageToDemonsScale).toBe(0.7);
  });
});

describe("hellbreaker progression — Anti-Softlock Policies", () => {
  it("biases health and universal ammo drops when HP or ammo is low, or on melee/glory kills", () => {
    const healthyGunKill = evaluateAntiSoftlockDropPolicy({
      hpRatio: 0.85,
      primaryAmmoRatio: 0.8,
      isMeleeKill: false,
      isGloryStrike: false,
    });
    expect(healthyGunKill).toEqual({
      guaranteeHealthDrop: false,
      healthDropAmount: 0,
      guaranteeUniversalAmmo: false,
      universalAmmoFraction: 0,
      recommendedPickup: "gold",
    });

    const lowHpKill = evaluateAntiSoftlockDropPolicy({
      hpRatio: 0.35,
      primaryAmmoRatio: 0.9,
      isMeleeKill: false,
      isGloryStrike: false,
    });
    expect(lowHpKill.guaranteeHealthDrop).toBe(true);
    expect(lowHpKill.healthDropAmount).toBe(14);
    expect(lowHpKill.recommendedPickup).toBe("health");

    const criticalHpKill = evaluateAntiSoftlockDropPolicy({
      hpRatio: 0.15,
      primaryAmmoRatio: 0.2,
      isMeleeKill: true,
      isGloryStrike: false,
    });
    expect(criticalHpKill.guaranteeHealthDrop).toBe(true);
    expect(criticalHpKill.healthDropAmount).toBe(20);
    expect(criticalHpKill.guaranteeUniversalAmmo).toBe(true);
    expect(criticalHpKill.universalAmmoFraction).toBe(0.3);

    const healthyMelee = evaluateAntiSoftlockDropPolicy({
      hpRatio: 0.9,
      primaryAmmoRatio: 0.9,
      isMeleeKill: true,
      isGloryStrike: false,
    });
    expect(healthyMelee.guaranteeHealthDrop).toBe(false);
    expect(healthyMelee.guaranteeUniversalAmmo).toBe(true);
    expect(healthyMelee.universalAmmoFraction).toBe(0.2);
    expect(healthyMelee.recommendedPickup).toBe("universal-ammo");

    const lowAmmoGun = evaluateAntiSoftlockDropPolicy({
      hpRatio: 0.8,
      primaryAmmoRatio: 0.25,
      isMeleeKill: false,
      isGloryStrike: false,
    });
    expect(lowAmmoGun.guaranteeUniversalAmmo).toBe(true);
    expect(lowAmmoGun.universalAmmoFraction).toBe(0.25);
    expect(lowAmmoGun.recommendedPickup).toBe("universal-ammo");

    const glory = evaluateAntiSoftlockDropPolicy({
      hpRatio: 0.9,
      primaryAmmoRatio: 0.9,
      isMeleeKill: false,
      isGloryStrike: true,
    });
    expect(glory.guaranteeHealthDrop).toBe(true);
    expect(glory.healthDropAmount).toBe(25);
    expect(glory.guaranteeUniversalAmmo).toBe(true);
    expect(glory.universalAmmoFraction).toBe(0.35);

    const nanRatios = evaluateAntiSoftlockDropPolicy({
      hpRatio: Number.NaN,
      primaryAmmoRatio: Number.NaN,
      isMeleeKill: false,
      isGloryStrike: false,
    });
    expect(nanRatios.recommendedPickup).toBe("gold");
  });

  it("enforces >= 40% starter ammo floor on checkpoint/retry without reducing surplus ammo", () => {
    expect(computeRetryAmmoFloor(0, 18)).toBe(8); // ceil(7.2) = 8 >= 40%
    expect(computeRetryAmmoFloor(4, 20, 0.4)).toBe(8);
    expect(computeRetryAmmoFloor(15, 18, 0.4)).toBe(15);
    expect(computeRetryAmmoFloor(25, 18, 0.4)).toBe(18);
    expect(computeRetryAmmoFloor(3, 0)).toBe(0);
    expect(computeRetryAmmoFloor(Number.NaN, 10, Number.NaN)).toBe(4);
  });

  it("triggers fodder reinforcements during boss/heavy encounters only when dry and off cooldown", () => {
    expect(
      shouldTriggerFodderReinforcement({
        activeBossOrHeavyCount: 1,
        activeFodderCount: 0,
        hpRatio: 0.3,
        primaryAmmoRatio: 0.8,
        sinceLastReinforcementSec: 12,
      }),
    ).toBe(true);

    expect(
      shouldTriggerFodderReinforcement({
        activeBossOrHeavyCount: 2,
        activeFodderCount: 1,
        hpRatio: 0.8,
        primaryAmmoRatio: 0.2,
        sinceLastReinforcementSec: 10,
      }),
    ).toBe(true);

    // No boss/heavy active
    expect(
      shouldTriggerFodderReinforcement({
        activeBossOrHeavyCount: 0,
        activeFodderCount: 0,
        hpRatio: 0.1,
        primaryAmmoRatio: 0.1,
        sinceLastReinforcementSec: 20,
      }),
    ).toBe(false);

    // Too many fodder already alive
    expect(
      shouldTriggerFodderReinforcement({
        activeBossOrHeavyCount: 1,
        activeFodderCount: 2,
        hpRatio: 0.1,
        primaryAmmoRatio: 0.1,
        sinceLastReinforcementSec: 20,
      }),
    ).toBe(false);

    // Still on cooldown or non-finite timer
    expect(
      shouldTriggerFodderReinforcement({
        activeBossOrHeavyCount: 1,
        activeFodderCount: 0,
        hpRatio: 0.1,
        primaryAmmoRatio: 0.1,
        sinceLastReinforcementSec: 9.5,
      }),
    ).toBe(false);
    expect(
      shouldTriggerFodderReinforcement({
        activeBossOrHeavyCount: 1,
        activeFodderCount: 0,
        hpRatio: 0.1,
        primaryAmmoRatio: 0.1,
        sinceLastReinforcementSec: Number.NaN,
      }),
    ).toBe(false);

    // Player is well supplied on both HP and ammo
    expect(
      shouldTriggerFodderReinforcement({
        activeBossOrHeavyCount: 1,
        activeFodderCount: 0,
        hpRatio: 0.75,
        primaryAmmoRatio: 0.65,
        sinceLastReinforcementSec: 15,
      }),
    ).toBe(false);
  });
});
