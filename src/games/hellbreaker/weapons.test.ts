import { describe, expect, it } from "vitest";
import {
  MELEE_DAMAGES,
  SHOTGUN_MAX_SHELLS,
  SHOTGUN_PELLETS,
  SHOTGUN_START_SHELLS,
  WEAPON_SWAP_CROSS_SEC,
  WEAPON_SWAP_VARIANT_SEC,
} from "./constants.ts";
import type { MeleeWeaponId, ShieldRuneId, WeaponId } from "./types.ts";
import {
  BASE_AMMO_CAPS,
  MELEE_DEFS,
  SHIELD_RUNE_DEFS,
  WEAPON_DEFS,
  WEAPON_ORDER,
  clampAmmoRetryFloor,
  computePincushionDetonation,
  computePlasmaOverloadAoe,
  computeRuneParryEffect,
  computeSuperheatShatterAoe,
  consumeWeaponAmmo,
  createInitialAmmoPools,
  getAmmoForWeapon,
  getDirectSlotWeapon,
  getWeaponVariant,
  refillUniversalAmmo,
  resolveArmorAndShieldDamage,
} from "./weapons.ts";

const BASE_UPGRADES = Object.freeze({
  shotgunBlastAoe: false,
  pincushionRadiusMult: 1,
  plasmaOverloadMult: 1,
  chainshotBossMult: 1,
  shieldRetaliationAoe: false,
  bonusMaxShieldHp: 0,
  shieldRegenRate: 55,
  shieldThrowDmgMult: 1,
  runeEmpowered: false,
  gauntletBonusCharges: 0,
  dreadmaceBonusCharges: 0,
  meleeCapstoneShock: false,
});

function makeEnemy(
  overrides: Partial<{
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
  }> = {},
) {
  return {
    hp: 200,
    maxHp: 200,
    metalArmor: 0,
    maxMetalArmor: 0,
    armorHeat: 0,
    superheated: false,
    energyShield: 0,
    maxEnergyShield: 0,
    plasmaOverload: 0,
    moraleShieldActive: false,
    embeddedSpikes: 0,
    shockedTimer: 0,
    burningTimer: 0,
    ...overrides,
  };
}

describe("weapons definitions, shared ammo pools & variant switching", () => {
  it("defines all 8 firearms across 5 shared ammo pools with distinct identities", () => {
    expect(WEAPON_ORDER).toHaveLength(8);
    expect(new Set(WEAPON_ORDER).size).toBe(8);

    const expectedIds: WeaponId[] = [
      "combat-shotgun",
      "super-shotgun",
      "shredder",
      "impaler",
      "accelerator",
      "cycler",
      "chainshot",
      "bfc",
    ];
    expect(WEAPON_ORDER).toEqual(expectedIds);

    for (const id of WEAPON_ORDER) {
      const def = WEAPON_DEFS[id];
      expect(def.id).toBe(id);
      expect(def.name.length).toBeGreaterThan(2);
      expect(def.shortLabel.length).toBe(3);
      expect(def.ammoPerShot).toBeGreaterThanOrEqual(1);
      expect(def.cooldownSec).toBeGreaterThan(0);
      expect(def.range).toBeGreaterThan(15);
      expect(def.pellets).toBeGreaterThanOrEqual(1);
      expect(def.damagePerHit).toBeGreaterThan(0);
      expect(def.roleSummary.length).toBeGreaterThan(10);
    }

    // Iconic firearm specs
    expect(WEAPON_DEFS["combat-shotgun"].pellets).toBe(SHOTGUN_PELLETS);
    expect(WEAPON_DEFS["super-shotgun"].pellets).toBe(12);
    expect(WEAPON_DEFS["super-shotgun"].ammoPerShot).toBe(2);
    expect(WEAPON_DEFS.impaler.headshotMultiplier).toBe(2.0);
    expect(WEAPON_DEFS.accelerator.plasmaFactor).toBeGreaterThan(1);
    expect(WEAPON_DEFS.cycler.plasmaFactor).toBeGreaterThan(WEAPON_DEFS.accelerator.plasmaFactor);
    expect(WEAPON_DEFS.chainshot.isProjectile).toBe(true);
    expect(WEAPON_DEFS.bfc.isProjectile).toBe(true);
    expect(WEAPON_DEFS.bfc.reticle).toBe("bfc-halo");
  });

  it("shares ammo pools by class, scales caps with Demonic Essence, and enforces retry floor without refilling BFC", () => {
    const base = createInitialAmmoPools();
    expect(base.shells).toBe(SHOTGUN_START_SHELLS);
    expect(base.maxShells).toBe(SHOTGUN_MAX_SHELLS);
    expect(base.maxSpikes).toBe(BASE_AMMO_CAPS.spikes);
    expect(base.maxCells).toBe(BASE_AMMO_CAPS.cells);
    expect(base.maxCores).toBe(BASE_AMMO_CAPS.cores);
    expect(base.maxBfcBolts).toBe(BASE_AMMO_CAPS.bfcBolts);
    expect(base.bfcBolts).toBe(1);

    // Invalid scale falls back to 1
    expect(createInitialAmmoPools(Number.NaN)).toEqual(base);
    expect(createInitialAmmoPools(-2)).toEqual(base);

    // Essence scaling (+40%) boosts caps cleanly
    const scaled = createInitialAmmoPools(1.4);
    expect(scaled.maxShells).toBe(Math.round(SHOTGUN_MAX_SHELLS * 1.4));
    expect(scaled.maxSpikes).toBe(Math.round(BASE_AMMO_CAPS.spikes * 1.4));
    expect(scaled.maxBfcBolts).toBe(3);

    // Shared class pool consumption across Combat Shotgun & Super Shotgun
    expect(getAmmoForWeapon(base, "combat-shotgun")).toEqual({
      current: base.shells,
      max: base.maxShells,
    });
    const afterCsg = consumeWeaponAmmo(base, "combat-shotgun");
    expect(afterCsg).not.toBeNull();
    if (!afterCsg) return;
    expect(afterCsg.shells).toBe(base.shells - 1);
    const afterSsg = consumeWeaponAmmo(afterCsg, "super-shotgun");
    expect(afterSsg?.shells).toBe(base.shells - 3);

    // Super Shotgun cannot fire on 1 shell, while Combat Shotgun can
    const oneShell = { ...base, shells: 1 };
    expect(consumeWeaponAmmo(oneShell, "super-shotgun")).toBeNull();
    expect(consumeWeaponAmmo(oneShell, "combat-shotgun")?.shells).toBe(0);

    // Shared Railspike, Plasma, Chainshot, and BFC consumption
    expect(consumeWeaponAmmo(base, "shredder")?.spikes).toBe(base.spikes - 1);
    expect(consumeWeaponAmmo(base, "impaler")?.spikes).toBe(base.spikes - 2);
    expect(consumeWeaponAmmo(base, "accelerator")?.cells).toBe(base.cells - 1);
    expect(consumeWeaponAmmo(base, "cycler")?.cells).toBe(base.cells - 2);
    expect(consumeWeaponAmmo(base, "chainshot")?.cores).toBe(base.cores - 1);
    const afterBfc = consumeWeaponAmmo(base, "bfc");
    expect(afterBfc).not.toBeNull();
    if (!afterBfc) return;
    expect(afterBfc.bfcBolts).toBe(0);
    expect(consumeWeaponAmmo(afterBfc, "bfc")).toBeNull();

    // Insufficient ammo on spikes, cells, cores returns null
    const emptyPools = { ...base, shells: 0, spikes: 0, cells: 0, cores: 0, bfcBolts: 0 };
    expect(consumeWeaponAmmo(emptyPools, "shredder")).toBeNull();
    expect(consumeWeaponAmmo(emptyPools, "accelerator")).toBeNull();
    expect(consumeWeaponAmmo(emptyPools, "chainshot")).toBeNull();
    expect(getAmmoForWeapon(emptyPools, "shredder")).toEqual({ current: 0, max: base.maxSpikes });
    expect(getAmmoForWeapon(emptyPools, "accelerator")).toEqual({ current: 0, max: base.maxCells });
    expect(getAmmoForWeapon(emptyPools, "chainshot")).toEqual({ current: 0, max: base.maxCores });
    expect(getAmmoForWeapon(emptyPools, "bfc")).toEqual({ current: 0, max: base.maxBfcBolts });

    // Universal ammo refills all non-BFC pools, never BFC
    expect(refillUniversalAmmo(emptyPools, 0)).toBe(emptyPools);
    const refilled = refillUniversalAmmo(emptyPools, 0.25);
    expect(refilled.shells).toBe(Math.ceil(base.maxShells * 0.25));
    expect(refilled.spikes).toBe(Math.ceil(base.maxSpikes * 0.25));
    expect(refilled.cells).toBe(Math.ceil(base.maxCells * 0.25));
    expect(refilled.cores).toBe(Math.ceil(base.maxCores * 0.25));
    expect(refilled.bfcBolts).toBe(0);

    // Retry floor guarantees 40% non-BFC floor without lowering surplus or touching BFC
    const floored = clampAmmoRetryFloor({ ...emptyPools, shells: 16, bfcBolts: 1 });
    expect(floored.shells).toBe(16);
    expect(floored.spikes).toBe(Math.ceil(base.maxSpikes * 0.4));
    expect(floored.cells).toBe(Math.ceil(base.maxCells * 0.4));
    expect(floored.cores).toBe(Math.ceil(base.maxCores * 0.4));
    expect(floored.bfcBolts).toBe(1);
  });

  it("toggles weapon variants and cycles direct slots across all 8 firearms", () => {
    expect(getWeaponVariant("combat-shotgun")).toBe("super-shotgun");
    expect(getWeaponVariant("super-shotgun")).toBe("combat-shotgun");
    expect(getWeaponVariant("shredder")).toBe("impaler");
    expect(getWeaponVariant("impaler")).toBe("shredder");
    expect(getWeaponVariant("accelerator")).toBe("cycler");
    expect(getWeaponVariant("cycler")).toBe("accelerator");
    expect(getWeaponVariant("chainshot")).toBe("chainshot");
    expect(getWeaponVariant("bfc")).toBe("bfc");

    // Slot 1: shotguns
    expect(getDirectSlotWeapon(1, "impaler")).toBe("combat-shotgun");
    expect(getDirectSlotWeapon(1, "combat-shotgun")).toBe("super-shotgun");
    expect(getDirectSlotWeapon(1, "super-shotgun")).toBe("combat-shotgun");

    // Slot 2: railspikes
    expect(getDirectSlotWeapon(2, "combat-shotgun")).toBe("shredder");
    expect(getDirectSlotWeapon(2, "shredder")).toBe("impaler");
    expect(getDirectSlotWeapon(2, "impaler")).toBe("shredder");

    // Slot 3: plasma + chainshot
    expect(getDirectSlotWeapon(3, "combat-shotgun")).toBe("accelerator");
    expect(getDirectSlotWeapon(3, "accelerator")).toBe("cycler");
    expect(getDirectSlotWeapon(3, "cycler")).toBe("chainshot");
    expect(getDirectSlotWeapon(3, "chainshot")).toBe("accelerator");

    // Slot 4: BFC
    expect(getDirectSlotWeapon(4, "combat-shotgun")).toBe("bfc");

    // Heavy swap cadence alignment: same-class variants use 0.32s, cross-class uses 0.38s
    const swapDuration = (from: WeaponId, to: WeaponId): number =>
      WEAPON_DEFS[from].weaponClass === WEAPON_DEFS[to].weaponClass
        ? WEAPON_SWAP_VARIANT_SEC
        : WEAPON_SWAP_CROSS_SEC;
    expect(swapDuration("combat-shotgun", "super-shotgun")).toBe(0.32);
    expect(swapDuration("shredder", "impaler")).toBe(0.32);
    expect(swapDuration("accelerator", "cycler")).toBe(0.32);
    expect(swapDuration("combat-shotgun", "impaler")).toBe(0.38);
    expect(swapDuration("cycler", "chainshot")).toBe(0.38);
  });
});

describe("charge-based melee weapons & 4 parry Shield Runes", () => {
  it("defines Gauntlet, Flail, and Dreadmace with distinct combos, hitstop, and armor properties", () => {
    const meleeIds: MeleeWeaponId[] = ["gauntlet", "flail", "dreadmace"];
    for (const id of meleeIds) {
      const def = MELEE_DEFS[id];
      expect(def.id).toBe(id);
      expect(def.comboDamages.length).toBe(def.hitstopSec.length);
      expect(def.baseMaxCharges).toBeGreaterThanOrEqual(1);
    }

    // Gauntlet escalating 34/42/68 + 35/50/65ms hitstop
    expect(MELEE_DEFS.gauntlet.comboDamages.slice(0, 3)).toEqual([...MELEE_DAMAGES]);
    expect(MELEE_DEFS.gauntlet.hitstopSec.slice(0, 3)).toEqual([0.035, 0.05, 0.065]);
    expect(MELEE_DEFS.gauntlet.shattersSuperheated).toBe(false);

    // Flail 3 charges, heavy armor shred & superheat shatter
    expect(MELEE_DEFS.flail.baseMaxCharges).toBe(3);
    expect(MELEE_DEFS.flail.armorShredMultiplier).toBe(2.5);
    expect(MELEE_DEFS.flail.shattersSuperheated).toBe(true);

    // Dreadmace boss-chunking slam with 90ms hitstop
    expect(MELEE_DEFS.dreadmace.baseMaxCharges).toBe(1);
    expect(MELEE_DEFS.dreadmace.hitstopSec[0]).toBe(0.09);
    expect(MELEE_DEFS.dreadmace.comboDamages[0]).toBeGreaterThan(150);
    expect(MELEE_DEFS.dreadmace.shattersSuperheated).toBe(true);
  });

  it("defines all 4 parry Shield Runes and empowers them when upgraded", () => {
    const runeIds: ShieldRuneId[] = [
      "ground-fissure",
      "holy-swarm",
      "auto-turret",
      "heaven-splitter",
    ];
    for (const id of runeIds) {
      expect(SHIELD_RUNE_DEFS[id].id).toBe(id);
      expect(SHIELD_RUNE_DEFS[id].cooldownSec).toBeGreaterThan(0);

      const base = computeRuneParryEffect(id, false);
      const up = computeRuneParryEffect(id, true);
      expect(up.damage).toBeGreaterThan(base.damage);
      expect(up.radius).toBeGreaterThan(base.radius);
      expect(up.range).toBeGreaterThan(base.range);
    }

    expect(computeRuneParryEffect("holy-swarm", false).daggerCount).toBe(4);
    expect(computeRuneParryEffect("holy-swarm", true).daggerCount).toBe(6);
    expect(computeRuneParryEffect("auto-turret", false).turretDurationSec).toBeGreaterThan(4);
    expect(computeRuneParryEffect("auto-turret", true).turretDurationSec).toBeGreaterThan(
      computeRuneParryEffect("auto-turret", false).turretDurationSec,
    );
    expect(computeRuneParryEffect("heaven-splitter", false).applyShock).toBe(true);
    expect(computeRuneParryEffect("ground-fissure", false).applyShock).toBe(false);
  });
});

describe("armor counter-play puzzles (Superheated Metal, Energy Shield Overload, Pincushion & Morale)", () => {
  it("blocks all damage and statuses when Golden Morale Shield is active or enemy is already dead", () => {
    const leader = makeEnemy({ moraleShieldActive: true, metalArmor: 100, maxMetalArmor: 100 });
    const blocked = resolveArmorAndShieldDamage(leader, {
      rawDamage: 200,
      sourceKind: "bfc",
      armorHeatGain: 1,
      plasmaMultiplier: 2,
      applyShock: true,
      addEmbeddedSpike: true,
      applyBurnSec: 3,
      demonDamageScale: 1,
      upgradeMods: BASE_UPGRADES,
    });
    expect(blocked.blockedByMorale).toBe(true);
    expect(blocked.hpDamage).toBe(0);
    expect(leader.hp).toBe(200);
    expect(leader.metalArmor).toBe(100);
    expect(leader.embeddedSpikes).toBe(0);
    expect(leader.shockedTimer).toBe(0);

    const dead = makeEnemy({ hp: 0 });
    const deadHit = resolveArmorAndShieldDamage(dead, {
      rawDamage: 100,
      sourceKind: "ballistic",
      armorHeatGain: 0.5,
      plasmaMultiplier: 0,
      demonDamageScale: 1,
      upgradeMods: BASE_UPGRADES,
    });
    expect(deadHit.hpDamage).toBe(0);
    expect(deadHit.blockedByMorale).toBe(false);
  });

  it("heats Metal Armor with gunfire into Superheated state and shatters 100% armor on Shield Throw/Flail/Chainshot", () => {
    const soldier = makeEnemy({
      hp: 250,
      maxHp: 250,
      metalArmor: 120,
      maxMetalArmor: 120,
    });

    // Shot 1 heats metal armor partway & applies 60% mitigation
    const shot1 = resolveArmorAndShieldDamage(soldier, {
      rawDamage: 50,
      sourceKind: "ballistic",
      armorHeatGain: 0.6,
      plasmaMultiplier: 0,
      applyBurnSec: 2.5,
      demonDamageScale: 1,
      upgradeMods: BASE_UPGRADES,
    });
    expect(shot1.becameSuperheated).toBe(false);
    expect(shot1.shatteredMetalArmor).toBe(false);
    expect(shot1.armorDamage).toBeCloseTo(30, 5);
    expect(shot1.hpDamage).toBeCloseTo(20, 5);
    expect(soldier.armorHeat).toBeCloseTo(0.6, 5);
    expect(soldier.superheated).toBe(false);
    expect(soldier.burningTimer).toBe(2.5);

    // Shot 2 crosses 1.0 -> becomes Superheated!
    const shot2 = resolveArmorAndShieldDamage(soldier, {
      rawDamage: 40,
      sourceKind: "ballistic",
      armorHeatGain: 0.55,
      plasmaMultiplier: 0,
      demonDamageScale: 1,
      upgradeMods: BASE_UPGRADES,
    });
    expect(shot2.becameSuperheated).toBe(true);
    expect(shot2.shatteredMetalArmor).toBe(false);
    expect(soldier.superheated).toBe(true);
    expect(soldier.armorHeat).toBe(1);
    expect(soldier.metalArmor).toBeGreaterThan(0);

    // Further ballistic gunfire does NOT shatter superheated armor
    const shot3 = resolveArmorAndShieldDamage(soldier, {
      rawDamage: 20,
      sourceKind: "ballistic",
      armorHeatGain: 0.2,
      plasmaMultiplier: 0,
      demonDamageScale: 1,
      upgradeMods: BASE_UPGRADES,
    });
    expect(shot3.becameSuperheated).toBe(false);
    expect(shot3.shatteredMetalArmor).toBe(false);
    expect(soldier.superheated).toBe(true);

    // Shield Throw shatters 100% remaining metal armor and deals full unmitigated HP damage!
    const remainingArmorBefore = soldier.metalArmor;
    const shatter = resolveArmorAndShieldDamage(soldier, {
      rawDamage: 60,
      sourceKind: "shield-throw",
      armorHeatGain: 0,
      plasmaMultiplier: 0,
      demonDamageScale: 1,
      upgradeMods: { ...BASE_UPGRADES, shieldThrowDmgMult: 1.25 },
    });
    expect(shatter.shatteredMetalArmor).toBe(true);
    expect(shatter.armorDamage).toBeCloseTo(remainingArmorBefore, 5);
    expect(shatter.hpDamage).toBeCloseTo(75, 5);
    expect(soldier.metalArmor).toBe(0);
    expect(soldier.superheated).toBe(false);
    expect(soldier.armorHeat).toBe(0);

    // Superheat shatter AoE base & upgraded specs
    expect(computeSuperheatShatterAoe(BASE_UPGRADES)).toEqual({
      radius: 5.5,
      damage: 180,
      staggerSec: 1.8,
    });
    expect(
      computeSuperheatShatterAoe({
        ...BASE_UPGRADES,
        shieldRetaliationAoe: true,
        shotgunBlastAoe: true,
      }),
    ).toEqual({
      radius: 6.2,
      damage: 215,
      staggerSec: 1.8,
    });
  });

  it("supports Flail/Dreadmace armor shred, organic armor break overflow, and Chainshot boss scaling", () => {
    // Flail shreds metal armor at 2.5x and cleanly breaks remaining armor with overflow to HP
    const armored = makeEnemy({
      hp: 300,
      maxHp: 300,
      metalArmor: 40,
      maxMetalArmor: 100,
      armorHeat: 0.5,
    });
    const flailHit = resolveArmorAndShieldDamage(armored, {
      rawDamage: 80,
      sourceKind: "melee-flail",
      armorHeatGain: 0,
      plasmaMultiplier: 0,
      demonDamageScale: 1,
      upgradeMods: BASE_UPGRADES,
    });
    expect(flailHit.armorDamage).toBe(40);
    expect(armored.metalArmor).toBe(0);
    expect(armored.armorHeat).toBe(0);
    expect(flailHit.hpDamage).toBeGreaterThan(32); // 40% base + unabsorbed share

    // Full-charge Chainshot shatters superheated Boss armor and applies chainshotBossMult
    const boss = makeEnemy({
      hp: 900,
      maxHp: 900,
      metalArmor: 200,
      maxMetalArmor: 200,
      armorHeat: 1,
      superheated: true,
    });
    const chainHit = resolveArmorAndShieldDamage(boss, {
      rawDamage: 150,
      sourceKind: "chainshot-full",
      armorHeatGain: 0,
      plasmaMultiplier: 0,
      demonDamageScale: 1,
      upgradeMods: { ...BASE_UPGRADES, chainshotBossMult: 1.3 },
    });
    expect(chainHit.shatteredMetalArmor).toBe(true);
    expect(chainHit.armorDamage).toBe(200);
    expect(chainHit.hpDamage).toBeCloseTo(195, 5);

    // Dreadmace heavy shred & meleeCapstoneShock
    const knight = makeEnemy({
      hp: 260,
      maxHp: 260,
      metalArmor: 180,
      maxMetalArmor: 180,
    });
    const maceHit = resolveArmorAndShieldDamage(knight, {
      rawDamage: 100,
      sourceKind: "melee-dreadmace",
      armorHeatGain: 0,
      plasmaMultiplier: 0,
      demonDamageScale: 1,
      upgradeMods: { ...BASE_UPGRADES, meleeCapstoneShock: true },
    });
    expect(maceHit.armorDamage).toBe(180);
    expect(maceHit.triggeredShock).toBe(true);
    expect(knight.shockedTimer).toBe(4.0);

    // Reflected surge / Shield Charge against non-superheated metal armor shreds at 1.6x
    const nonSuperheated = makeEnemy({
      hp: 250,
      maxHp: 250,
      metalArmor: 150,
      maxMetalArmor: 150,
      superheated: false,
    });
    const reflectedHit = resolveArmorAndShieldDamage(nonSuperheated, {
      rawDamage: 100,
      sourceKind: "reflected",
      armorHeatGain: 0,
      plasmaMultiplier: 0,
      demonDamageScale: 1,
      upgradeMods: BASE_UPGRADES,
    });
    expect(reflectedHit.shatteredMetalArmor).toBe(false);
    expect(reflectedHit.armorDamage).toBeCloseTo(96, 5);
    expect(reflectedHit.hpDamage).toBeCloseTo(40, 5);

    // Impaler 2x headshot crit calculation against unarmored demon
    const impalerDef = WEAPON_DEFS.impaler;
    const fodder = makeEnemy({ hp: 200, maxHp: 200 });
    const impalerHeadshot = resolveArmorAndShieldDamage(fodder, {
      rawDamage: impalerDef.damagePerHit * impalerDef.headshotMultiplier,
      sourceKind: "ballistic",
      armorHeatGain: impalerDef.armorHeatFactor,
      plasmaMultiplier: impalerDef.plasmaFactor,
      demonDamageScale: 1,
      upgradeMods: BASE_UPGRADES,
    });
    expect(impalerHeadshot.hpDamage).toBe(156);
  });

  it("resists ballistic hits on Blue Energy Shields (0.25x), overloads under Plasma, applies Shocked (+25%), and domino-detonates adjacent shields", () => {
    const soldierA = makeEnemy({
      hp: 180,
      maxHp: 180,
      energyShield: 100,
      maxEnergyShield: 100,
    });

    // Ballistic hit reduced to 0.25x, zero overload, zero HP bleed
    const ball = resolveArmorAndShieldDamage(soldierA, {
      rawDamage: 40,
      sourceKind: "ballistic",
      armorHeatGain: 0.2,
      plasmaMultiplier: 0,
      demonDamageScale: 1,
      upgradeMods: BASE_UPGRADES,
    });
    expect(ball.energyShieldDamage).toBeCloseTo(10, 5);
    expect(ball.hpDamage).toBe(0);
    expect(ball.overloadedEnergyShield).toBe(false);
    expect(soldierA.energyShield).toBeCloseTo(90, 5);
    expect(soldierA.plasmaOverload).toBe(0);

    // Light melee (Gauntlet) deals 0.75x to energy shield without overload
    const punch = resolveArmorAndShieldDamage(soldierA, {
      rawDamage: 20,
      sourceKind: "melee-gauntlet",
      armorHeatGain: 0,
      plasmaMultiplier: 0,
      demonDamageScale: 1,
      upgradeMods: BASE_UPGRADES,
    });
    expect(punch.energyShieldDamage).toBeCloseTo(15, 5);
    expect(punch.overloadedEnergyShield).toBe(false);

    // Plasma bursts rapidly overload the Energy Shield!
    const plasma1 = resolveArmorAndShieldDamage(soldierA, {
      rawDamage: 25,
      sourceKind: "plasma",
      armorHeatGain: 0.1,
      plasmaMultiplier: 1.65,
      demonDamageScale: 1,
      upgradeMods: BASE_UPGRADES,
    });
    expect(plasma1.overloadedEnergyShield).toBe(false);
    expect(soldierA.plasmaOverload).toBeGreaterThan(0.4);

    const plasma2 = resolveArmorAndShieldDamage(soldierA, {
      rawDamage: 35,
      sourceKind: "plasma",
      armorHeatGain: 0.1,
      plasmaMultiplier: 1.85,
      applyShock: true,
      demonDamageScale: 1,
      upgradeMods: BASE_UPGRADES,
    });
    expect(plasma2.overloadedEnergyShield).toBe(true);
    expect(plasma2.triggeredShock).toBe(true);
    expect(soldierA.energyShield).toBe(0);
    expect(soldierA.plasmaOverload).toBe(0);
    expect(soldierA.shockedTimer).toBe(4.0);

    // Shocked target now takes +25% bonus damage on subsequent hits!
    const hpBeforeShockedHit = soldierA.hp;
    const shockedHit = resolveArmorAndShieldDamage(soldierA, {
      rawDamage: 40,
      sourceKind: "ballistic",
      armorHeatGain: 0,
      plasmaMultiplier: 0,
      demonDamageScale: 1,
      upgradeMods: BASE_UPGRADES,
    });
    expect(shockedHit.hpDamage).toBeCloseTo(50, 5);
    expect(soldierA.hp).toBeCloseTo(hpBeforeShockedHit - 50, 5);

    // Domino detonation: Plasma Overload AoE hits an adjacent Energy Shield Soldier and triggers chain overload!
    const aoe = computePlasmaOverloadAoe({ ...BASE_UPGRADES, plasmaOverloadMult: 1.35 });
    expect(aoe.radius).toBeGreaterThan(6.0);
    expect(aoe.damage).toBe(Math.round(145 * 1.35));
    expect(aoe.shockSec).toBe(4.5);

    const soldierB = makeEnemy({
      hp: 180,
      maxHp: 180,
      energyShield: 120,
      maxEnergyShield: 120,
    });
    const domino = resolveArmorAndShieldDamage(soldierB, {
      rawDamage: aoe.damage,
      sourceKind: "plasma",
      armorHeatGain: 0,
      plasmaMultiplier: 1.5,
      applyShock: true,
      demonDamageScale: 1,
      upgradeMods: { ...BASE_UPGRADES, plasmaOverloadMult: 1.35 },
    });
    expect(domino.overloadedEnergyShield).toBe(true);
    expect(soldierB.energyShield).toBe(0);
    expect(soldierB.shockedTimer).toBe(4.0);

    // BFC & Rune plasma hits also overload Energy Shields cleanly
    const soldierC = makeEnemy({ energyShield: 150, maxEnergyShield: 150 });
    const bfcHit = resolveArmorAndShieldDamage(soldierC, {
      rawDamage: 420,
      sourceKind: "bfc",
      armorHeatGain: 1,
      plasmaMultiplier: 2.5,
      demonDamageScale: 1,
      upgradeMods: BASE_UPGRADES,
    });
    expect(bfcHit.overloadedEnergyShield).toBe(true);

    const soldierD = makeEnemy({ energyShield: 60, maxEnergyShield: 60 });
    const runeHit = resolveArmorAndShieldDamage(soldierD, {
      rawDamage: 80,
      sourceKind: "rune",
      armorHeatGain: 0,
      plasmaMultiplier: 1.2,
      applyShock: true,
      demonDamageScale: 1,
      upgradeMods: BASE_UPGRADES,
    });
    expect(runeHit.overloadedEnergyShield).toBe(true);
    expect(runeHit.hpDamage).toBeGreaterThan(0);

    // Reflected / charge hit with plasmaMultiplier on energy shield
    const soldierE = makeEnemy({ energyShield: 80, maxEnergyShield: 80 });
    const chargeHit = resolveArmorAndShieldDamage(soldierE, {
      rawDamage: 100,
      sourceKind: "shield-charge",
      armorHeatGain: 0,
      plasmaMultiplier: 1.1,
      demonDamageScale: 1,
      upgradeMods: BASE_UPGRADES,
    });
    expect(chargeHit.overloadedEnergyShield).toBe(true);
  });

  it("stacks Shredder Pincushion spikes up to cap and computes scaled AoE detonation", () => {
    const enemy = makeEnemy({ hp: 400, maxHp: 400 });
    for (let i = 0; i < 15; i += 1) {
      resolveArmorAndShieldDamage(enemy, {
        rawDamage: 10,
        sourceKind: "ballistic",
        armorHeatGain: 0,
        plasmaMultiplier: 0,
        addEmbeddedSpike: true,
        demonDamageScale: 1,
        upgradeMods: BASE_UPGRADES,
      });
    }
    expect(enemy.embeddedSpikes).toBe(12);

    expect(computePincushionDetonation(0, BASE_UPGRADES)).toEqual({ radius: 0, damage: 0 });
    expect(computePincushionDetonation(-3, BASE_UPGRADES)).toEqual({ radius: 0, damage: 0 });

    const det4 = computePincushionDetonation(4, BASE_UPGRADES);
    const det8 = computePincushionDetonation(8, BASE_UPGRADES);
    const detUpgraded = computePincushionDetonation(8, {
      ...BASE_UPGRADES,
      pincushionRadiusMult: 1.4,
    });
    expect(det8.damage).toBeGreaterThan(det4.damage);
    expect(det8.radius).toBeGreaterThan(det4.radius);
    expect(detUpgraded.radius).toBeGreaterThan(det8.radius);
    expect(detUpgraded.damage).toBeGreaterThan(det8.damage);
  });
});
