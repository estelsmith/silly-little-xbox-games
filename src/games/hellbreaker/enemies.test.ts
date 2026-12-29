import { describe, expect, it } from "vitest";
import {
  DAZE_BASE_DURATION_SEC,
  DAZE_HP_THRESHOLD,
  IMP_PROJECTILE_SPEED,
  SHIELD_THROW_EMBED_SEC,
  TOTAL_WAVES,
  ZONE_3_BASIN_FLOOR_Y,
  ZONE_3_HALF_W,
  ZONE_3_MIN_Z,
  ZONE_GATE_1_Z,
  ZONE_GATE_2_Z,
} from "./constants.ts";
import {
  buildEnemyAttackProjectiles,
  computeAntiSoftlockFodderSpawns,
  createEnemyState,
  ENCOUNTER_WAVES,
  ENEMY_ARCHETYPES,
  evaluateBossPhaseTransition,
  evaluateMoraleShieldBroken,
  shouldEnterDazedState,
} from "./enemies.ts";
import type { EnemyAiState, EnemyKind, EnemyState } from "./types.ts";

const ALL_KINDS: readonly EnemyKind[] = [
  "imp-stalker",
  "shield-soldier-metal",
  "shield-soldier-energy",
  "hell-knight",
  "mancubus",
  "leader-demon",
  "vagary-champion",
  "hell-titan",
];

function withOverrides(base: EnemyState, patch: Partial<EnemyState>): EnemyState {
  return { ...base, ...patch };
}

describe("hellbreaker enemies — archetypes & encounter waves", () => {
  it("defines all 8 archetypes with valid stats, tiers, and shield-embed contracts", () => {
    for (const kind of ALL_KINDS) {
      const def = ENEMY_ARCHETYPES[kind];
      expect(def.kind).toBe(kind);
      expect(def.displayName.length).toBeGreaterThan(0);
      expect(def.maxHp).toBeGreaterThan(0);
      expect(def.speed).toBeGreaterThan(0);
      expect(def.radius).toBeGreaterThan(0);
      expect(def.height).toBeGreaterThan(0);
      expect(def.engageRange).toBeGreaterThan(0);
      expect(def.windupSec).toBeGreaterThan(0);
      expect(def.scoreValue).toBeGreaterThan(0);
      expect(def.goldDrop).toBeGreaterThan(0);
    }

    // Fodder cleaves (canEmbedShieldSec === 0); heavies embed 2.5s; boss embeds 1.5s
    expect(ENEMY_ARCHETYPES["imp-stalker"].tier).toBe("fodder");
    expect(ENEMY_ARCHETYPES["imp-stalker"].canEmbedShieldSec).toBe(0);
    expect(ENEMY_ARCHETYPES["shield-soldier-metal"].metalArmor).toBeGreaterThan(0);
    expect(ENEMY_ARCHETYPES["shield-soldier-metal"].energyShield).toBe(0);
    expect(ENEMY_ARCHETYPES["shield-soldier-energy"].energyShield).toBeGreaterThan(0);
    expect(ENEMY_ARCHETYPES["shield-soldier-energy"].metalArmor).toBe(0);
    expect(ENEMY_ARCHETYPES["hell-knight"].canEmbedShieldSec).toBe(SHIELD_THROW_EMBED_SEC);
    expect(ENEMY_ARCHETYPES.mancubus.canEmbedShieldSec).toBe(SHIELD_THROW_EMBED_SEC);
    expect(ENEMY_ARCHETYPES["leader-demon"].canEmbedShieldSec).toBe(SHIELD_THROW_EMBED_SEC);
    expect(ENEMY_ARCHETYPES["vagary-champion"].canEmbedShieldSec).toBe(1.5);
    expect(ENEMY_ARCHETYPES["vagary-champion"].maxStagger).toBeGreaterThan(0);
    expect(ENEMY_ARCHETYPES["hell-titan"].tier).toBe("titan");
    expect(ENEMY_ARCHETYPES["hell-titan"].maxStagger).toBeGreaterThan(0);
  });

  it("covers all 8 archetypes across 5 waves with obstacle-free spawn points", () => {
    expect(ENCOUNTER_WAVES).toHaveLength(TOTAL_WAVES);

    const seenKinds = new Set<EnemyKind>();
    let id = 1;
    for (const wave of ENCOUNTER_WAVES) {
      expect(wave.length).toBeGreaterThan(0);
      for (let i = 0; i < wave.length; i += 1) {
        const entry = wave[i];
        if (!entry) continue;
        seenKinds.add(entry.kind);
        const created = createEnemyState(
          id++,
          entry.kind,
          entry.x,
          entry.z,
          "advance",
          entry.moraleLinkGroupId ?? null,
          i,
        );
        // Every wave spawn point is strictly clear of pillars/barricades/walls
        expect(created.x).toBeCloseTo(entry.x, 3);
        expect(created.z).toBeCloseTo(entry.z, 3);
      }
    }

    for (const kind of ALL_KINDS) {
      expect(seenKinds.has(kind)).toBe(true);
    }

    // Wave 3: Leader Demon + linked warband; Wave 4: Vagary Boss; Wave 5: Hell Titan
    const wave3 = ENCOUNTER_WAVES[2] ?? [];
    const leader = wave3.find((e) => e.kind === "leader-demon");
    expect(leader?.moraleLinkGroupId).toBe(1);
    const linkedMinions = wave3.filter(
      (e) => e.kind !== "leader-demon" && e.moraleLinkGroupId === 1,
    );
    expect(linkedMinions.length).toBeGreaterThanOrEqual(3);

    expect((ENCOUNTER_WAVES[3] ?? []).some((e) => e.kind === "vagary-champion")).toBe(true);
    expect((ENCOUNTER_WAVES[4] ?? []).some((e) => e.kind === "hell-titan")).toBe(true);
  });
});

describe("hellbreaker enemies — createEnemyState", () => {
  it("initializes every AI state and archetype defaults cleanly", () => {
    const states: readonly EnemyAiState[] = [
      "idle",
      "advance",
      "windup-green",
      "windup-red",
      "attack",
      "staggered",
      "embedded",
      "dazed",
      "dead",
    ];

    for (let i = 0; i < states.length; i += 1) {
      const state = states[i] ?? "advance";
      const enemy = createEnemyState(i + 1, "hell-knight", 0, -10, state, null, i);
      expect(enemy.aiState).toBe(state);
      if (state === "dead") {
        expect(enemy.hp).toBe(0);
        expect(enemy.stateTimer).toBe(0);
      } else if (state === "dazed") {
        expect(enemy.dazeTimer).toBe(DAZE_BASE_DURATION_SEC);
        expect(enemy.stateTimer).toBe(DAZE_BASE_DURATION_SEC);
      } else if (state === "embedded") {
        expect(enemy.staggerTimer).toBe(SHIELD_THROW_EMBED_SEC);
      } else if (state === "staggered") {
        expect(enemy.staggerTimer).toBe(2.0);
      } else if (state === "windup-green" || state === "windup-red") {
        expect(enemy.stateTimer).toBe(ENEMY_ARCHETYPES["hell-knight"].windupSec);
      } else if (state === "attack") {
        expect(enemy.stateTimer).toBeGreaterThan(0);
      } else if (state === "idle") {
        expect(enemy.stateTimer).toBe(0);
      } else {
        expect(enemy.stateTimer).toBeGreaterThan(0);
      }
    }

    // Embedded fallback for an archetype with canEmbedShieldSec === 0
    const embeddedImp = createEnemyState(20, "imp-stalker", 0, -10, "embedded", null, 0);
    expect(embeddedImp.staggerTimer).toBe(1.5);
  });

  it("activates Golden Morale Shield only for linked leader-demon and clamps invalid spawns", () => {
    const linkedLeader = createEnemyState(1, "leader-demon", 0, -12, "advance", 1, 0);
    const soloLeader = createEnemyState(2, "leader-demon", 0, -12, "advance", null, 0);
    const linkedImp = createEnemyState(3, "imp-stalker", -6, -12, "advance", 1, 0);

    expect(linkedLeader.moraleShieldActive).toBe(true);
    expect(soloLeader.moraleShieldActive).toBe(false);
    expect(linkedImp.moraleShieldActive).toBe(false);

    // Out-of-bounds and NaN coordinates clamp cleanly inside 3-zone arena bounds with continuous floorY
    const clamped = createEnemyState(4, "mancubus", 99, -99, "advance", null, 2);
    expect(Math.abs(clamped.x)).toBeLessThanOrEqual(ZONE_3_HALF_W - clamped.radius + 1e-4);
    expect(clamped.z).toBeGreaterThanOrEqual(ZONE_3_MIN_Z + clamped.radius - 1e-4);
    expect(clamped.y).toBeCloseTo(ZONE_3_BASIN_FLOOR_Y, 4);

    // Closed Gate 1 clamps spawn strictly inside Zone 1 Viaduct (y = 0)
    const gated = createEnemyState(6, "imp-stalker", 0, -5, "advance", null, 0, {
      gate1Open: false,
      gate2Open: false,
    });
    expect(gated.z).toBeGreaterThanOrEqual(ZONE_GATE_1_Z + gated.radius - 1e-4);
    expect(gated.y).toBe(0);

    const sanitized = createEnemyState(
      5,
      "imp-stalker",
      Number.NaN,
      Number.POSITIVE_INFINITY,
      "advance",
      null,
      Number.NaN,
    );
    expect(Number.isFinite(sanitized.x)).toBe(true);
    expect(Number.isFinite(sanitized.z)).toBe(true);
    expect(Number.isFinite(sanitized.stateTimer)).toBe(true);
  });
});

describe("hellbreaker enemies — buildEnemyAttackProjectiles", () => {
  const playerTarget = { x: 0, y: 0, z: 11 };

  it("builds readable horizontal fans across all 8 archetypes for green and red attacks", () => {
    for (const kind of ALL_KINDS) {
      const enemy = createEnemyState(1, kind, 0, -10, "advance", null, 0);
      const greenShots = buildEnemyAttackProjectiles(enemy, playerTarget, true, 1.0);
      const redShots = buildEnemyAttackProjectiles(enemy, playerTarget, false, 1.0);

      expect(greenShots.length).toBeGreaterThan(0);
      expect(redShots.length).toBeGreaterThan(0);
      expect(greenShots.some((s) => s.kind === "green-surge")).toBe(true);
      expect(redShots.every((s) => s.kind !== "green-surge")).toBe(true);

      for (const shot of [...greenShots, ...redShots]) {
        expect(Number.isFinite(shot.vx)).toBe(true);
        expect(Number.isFinite(shot.vy)).toBe(true);
        expect(Number.isFinite(shot.vz)).toBe(true);
        expect(shot.damage).toBeGreaterThan(0);
      }
    }
  });

  it("matches signature patterns for Imp 3-orb fan, Energy Soldier plasma, and Mancubus 5-orb curtain", () => {
    const imp = createEnemyState(1, "imp-stalker", 0, -10, "advance", null, 0);
    const impGreen = buildEnemyAttackProjectiles(imp, playerTarget, true, 1.0);
    expect(impGreen).toHaveLength(3);
    expect(impGreen[0]?.kind).toBe("red-fire");
    expect(impGreen[1]?.kind).toBe("green-surge");
    expect(impGreen[2]?.kind).toBe("red-fire");
    // Symmetric horizontal spread around +Z axis (left negative vx, center ~0, right positive vx)
    expect(impGreen[0]?.vx ?? 0).toBeLessThan(-1);
    expect(Math.abs(impGreen[1]?.vx ?? 1)).toBeLessThan(0.01);
    expect(impGreen[2]?.vx ?? 0).toBeGreaterThan(1);

    const energyTrooper = createEnemyState(2, "shield-soldier-energy", 0, -10, "advance", null, 0);
    const plasmaRed = buildEnemyAttackProjectiles(energyTrooper, playerTarget, false, 1.0);
    expect(plasmaRed).toHaveLength(3);
    expect(plasmaRed.every((s) => s.kind === "plasma-enemy")).toBe(true);

    const mancubus = createEnemyState(3, "mancubus", 0, -10, "advance", null, 0);
    const mancGreen = buildEnemyAttackProjectiles(mancubus, playerTarget, true, 1.0);
    const mancRed = buildEnemyAttackProjectiles(mancubus, playerTarget, false, 1.0);
    expect(mancGreen).toHaveLength(5);
    expect(mancGreen[2]?.kind).toBe("green-surge");
    expect(mancRed).toHaveLength(5);
    expect(mancRed.every((s) => s.kind === "red-fire")).toBe(true);
  });

  it("escalates Vagary Champion acid-glob and green-surge patterns across Phases 1, 2, and 3", () => {
    const vagaryP1 = createEnemyState(10, "vagary-champion", 0, -10, "advance", null, 0);
    const vagaryP2 = withOverrides(vagaryP1, { bossPhase: 2 });
    const vagaryP3 = withOverrides(vagaryP1, { bossPhase: 3 });

    const p1Green = buildEnemyAttackProjectiles(vagaryP1, playerTarget, true, 1.0);
    const p2Green = buildEnemyAttackProjectiles(vagaryP2, playerTarget, true, 1.0);
    const p3Green = buildEnemyAttackProjectiles(vagaryP3, playerTarget, true, 1.0);
    const p1Red = buildEnemyAttackProjectiles(vagaryP1, playerTarget, false, 1.0);
    const p2Red = buildEnemyAttackProjectiles(vagaryP2, playerTarget, false, 1.0);
    const p3Red = buildEnemyAttackProjectiles(vagaryP3, playerTarget, false, 1.0);

    expect(p1Green).toHaveLength(3);
    expect(p2Green).toHaveLength(5);
    expect(p3Green).toHaveLength(5);
    expect(p3Green.filter((s) => s.kind === "green-surge")).toHaveLength(3);
    expect(p1Red.every((s) => s.kind === "acid-glob")).toBe(true);
    expect(p2Red).toHaveLength(4);
    expect(p3Red).toHaveLength(5);

    // Acid globs descend toward the floor (including sunken -1.2m Boss Pit floor!)
    const acidShot = p1Red[1];
    expect(acidShot?.vy ?? 0).toBeLessThan(0);

    const sunkenVagary = createEnemyState(11, "vagary-champion", 0, -46, "advance", null, 0);
    expect(sunkenVagary.y).toBeCloseTo(ZONE_3_BASIN_FLOOR_Y, 4);
    const sunkenRed = buildEnemyAttackProjectiles(
      sunkenVagary,
      { x: 0, y: ZONE_3_BASIN_FLOOR_Y + 1.2, z: -31 },
      false,
      1.0,
    );
    expect(sunkenRed[1]?.vy ?? 0).toBeLessThan(0);

    // Speed increases with boss phase
    const speedP1 = Math.hypot(p1Green[1]?.vx ?? 0, p1Green[1]?.vy ?? 0, p1Green[1]?.vz ?? 0);
    const speedP3 = Math.hypot(p3Green[2]?.vx ?? 0, p3Green[2]?.vy ?? 0, p3Green[2]?.vz ?? 0);
    expect(speedP3).toBeGreaterThan(speedP1);
  });

  it("scales Hell Titan phase speed, honors projectileSpeedScale slider, and handles edge cases", () => {
    const titanP1 = createEnemyState(11, "hell-titan", 0, -10, "advance", null, 0);
    const titanP2 = withOverrides(titanP1, { bossPhase: 2 });
    const titanP3 = withOverrides(titanP1, { bossPhase: 3 });

    const s1 = buildEnemyAttackProjectiles(titanP1, { x: 0, y: 6, z: 10 }, true, 1.0);
    const s2 = buildEnemyAttackProjectiles(titanP2, { x: 0, y: 6, z: 10 }, true, 1.0);
    const s3 = buildEnemyAttackProjectiles(titanP3, { x: 0, y: 6, z: 10 }, false, 1.0);
    expect(s1).toHaveLength(3);
    expect(s3).toHaveLength(5);
    const v1 = Math.hypot(s1[1]?.vx ?? 0, s1[1]?.vy ?? 0, s1[1]?.vz ?? 0);
    const v2 = Math.hypot(s2[1]?.vx ?? 0, s2[1]?.vy ?? 0, s2[1]?.vz ?? 0);
    expect(v2).toBeGreaterThan(v1);

    // Slider projectile speed scaling (0.65x vs 1.40x) and invalid-scale fallback
    const imp = createEnemyState(12, "imp-stalker", 0, -10, "advance", null, 0);
    const slow = buildEnemyAttackProjectiles(imp, playerTarget, true, 0.65);
    const fast = buildEnemyAttackProjectiles(imp, playerTarget, true, 1.4);
    const fallback = buildEnemyAttackProjectiles(imp, playerTarget, true, Number.NaN);
    const slowSpeed = Math.hypot(slow[1]?.vx ?? 0, slow[1]?.vy ?? 0, slow[1]?.vz ?? 0);
    const fastSpeed = Math.hypot(fast[1]?.vx ?? 0, fast[1]?.vy ?? 0, fast[1]?.vz ?? 0);
    const fallbackSpeed = Math.hypot(
      fallback[1]?.vx ?? 0,
      fallback[1]?.vy ?? 0,
      fallback[1]?.vz ?? 0,
    );
    expect(slowSpeed).toBeCloseTo(IMP_PROJECTILE_SPEED * 0.65, 2);
    expect(fastSpeed).toBeCloseTo(IMP_PROJECTILE_SPEED * 1.4, 2);
    expect(fallbackSpeed).toBeCloseTo(IMP_PROJECTILE_SPEED, 2);

    // Dead enemy emits zero projectiles; zero-distance target falls back cleanly to enemy.yaw
    const deadImp = withOverrides(imp, { aiState: "dead", hp: 0 });
    expect(buildEnemyAttackProjectiles(deadImp, playerTarget, true, 1.0)).toHaveLength(0);

    const samePosShots = buildEnemyAttackProjectiles(imp, { x: imp.x, y: 1.2, z: imp.z }, true, 1);
    expect(samePosShots).toHaveLength(3);
  });

  it("assigns scaled radiusOverride for Hell Titan (0.72) and Mancubus/Vagary (0.44) while leaving lighter foes default", () => {
    const titan = createEnemyState(20, "hell-titan", 0, -48, "advance", null, 0);
    const mancubus = createEnemyState(21, "mancubus", 0, -10, "advance", null, 0);
    const vagary = createEnemyState(22, "vagary-champion", 0, -46, "advance", null, 0);
    const imp = createEnemyState(23, "imp-stalker", 0, -10, "advance", null, 0);
    const knight = createEnemyState(24, "hell-knight", 0, -10, "advance", null, 0);

    const titanShots = buildEnemyAttackProjectiles(titan, { x: 0, y: 4, z: -30 }, false, 1.0);
    const mancShots = buildEnemyAttackProjectiles(mancubus, playerTarget, false, 1.0);
    const vagaryShots = buildEnemyAttackProjectiles(vagary, { x: 0, y: 0, z: -30 }, true, 1.0);
    const impShots = buildEnemyAttackProjectiles(imp, playerTarget, true, 1.0);
    const knightShots = buildEnemyAttackProjectiles(knight, playerTarget, false, 1.0);

    expect(titanShots.every((s) => s.radiusOverride === 0.72)).toBe(true);
    expect(mancShots.every((s) => s.radiusOverride === 0.44)).toBe(true);
    expect(vagaryShots.every((s) => s.radiusOverride === 0.44)).toBe(true);
    expect(impShots.every((s) => s.radiusOverride === undefined)).toBe(true);
    expect(knightShots.every((s) => s.radiusOverride === undefined)).toBe(true);
  });
});

describe("hellbreaker enemies — Leader Morale Shield, Boss Phases & Purple-Dazed", () => {
  it("keeps Leader Golden Morale Shield active while any linked warband minion lives and shatters once cleared", () => {
    const leader = createEnemyState(1, "leader-demon", 0, -12, "advance", 1, 0);
    const minionA = createEnemyState(2, "hell-knight", -5, -12, "advance", 1, 1);
    const minionB = createEnemyState(3, "imp-stalker", 5, -12, "advance", 1, 2);
    const unlinkedMancubus = createEnemyState(4, "mancubus", 6, -12, "advance", null, 3);

    expect(evaluateMoraleShieldBroken(leader, [leader, minionA, minionB, unlinkedMancubus])).toBe(
      false,
    );

    const deadMinionA = withOverrides(minionA, { aiState: "dead", hp: 0 });
    expect(
      evaluateMoraleShieldBroken(leader, [leader, deadMinionA, minionB, unlinkedMancubus]),
    ).toBe(false);

    // Clearing all linked warband minions shatters shield even if unlinked Mancubus still lives
    const deadMinionB = withOverrides(minionB, { aiState: "dead", hp: 0 });
    expect(
      evaluateMoraleShieldBroken(leader, [leader, deadMinionA, deadMinionB, unlinkedMancubus]),
    ).toBe(true);

    // Already broken or dead leader never re-triggers
    expect(
      evaluateMoraleShieldBroken(withOverrides(leader, { moraleShieldActive: false }), [leader]),
    ).toBe(false);
    expect(
      evaluateMoraleShieldBroken(withOverrides(leader, { aiState: "dead", hp: 0 }), [leader]),
    ).toBe(false);

    // Active shield with null group shatters immediately
    expect(
      evaluateMoraleShieldBroken(withOverrides(leader, { moraleLinkGroupId: null }), [leader]),
    ).toBe(true);
  });

  it("shifts Vagary Champion at 66% and 33% HP with carapace regrowth and monotonically for Titan without armor", () => {
    const vagary = createEnemyState(1, "vagary-champion", 0, -11, "advance", null, 0);
    expect(evaluateBossPhaseTransition(vagary)).toEqual({
      nextPhase: 1,
      shifted: false,
      refreshArmor: false,
    });

    const at66 = withOverrides(vagary, { hp: Math.floor(vagary.maxHp * 0.66) });
    expect(evaluateBossPhaseTransition(at66)).toEqual({
      nextPhase: 2,
      shifted: true,
      refreshArmor: true,
    });

    const inP2StillAbove33 = withOverrides(vagary, {
      bossPhase: 2,
      hp: Math.floor(vagary.maxHp * 0.5),
    });
    expect(evaluateBossPhaseTransition(inP2StillAbove33)).toEqual({
      nextPhase: 2,
      shifted: false,
      refreshArmor: false,
    });

    const at33 = withOverrides(vagary, {
      bossPhase: 2,
      hp: Math.floor(vagary.maxHp * 0.33),
    });
    expect(evaluateBossPhaseTransition(at33)).toEqual({
      nextPhase: 3,
      shifted: true,
      refreshArmor: true,
    });

    // Never regresses from Phase 3 if HP is higher, and dead boss never shifts
    expect(evaluateBossPhaseTransition(withOverrides(vagary, { bossPhase: 3 }))).toEqual({
      nextPhase: 3,
      shifted: false,
      refreshArmor: false,
    });
    expect(evaluateBossPhaseTransition(withOverrides(vagary, { hp: 0, aiState: "dead" }))).toEqual({
      nextPhase: 1,
      shifted: false,
      refreshArmor: false,
    });

    // Hell Titan shifts without armor refresh; non-bosses never shift
    const titanLow = withOverrides(createEnemyState(2, "hell-titan", 0, -10, "advance", null, 0), {
      hp: 600,
    });
    expect(evaluateBossPhaseTransition(titanLow)).toEqual({
      nextPhase: 3,
      shifted: true,
      refreshArmor: false,
    });

    const lowKnight = withOverrides(
      createEnemyState(3, "hell-knight", 0, -10, "advance", null, 0),
      { hp: 10 },
    );
    expect(evaluateBossPhaseTransition(lowKnight)).toEqual({
      nextPhase: 1,
      shifted: false,
      refreshArmor: false,
    });
  });

  it("triggers Purple-Dazed Glory Strike window for low-HP or stagger-broken non-fodder only", () => {
    const imp = createEnemyState(1, "imp-stalker", 0, -10, "advance", null, 0);
    expect(shouldEnterDazedState(withOverrides(imp, { hp: 1 }))).toBe(false);

    const soldier = createEnemyState(2, "shield-soldier-metal", 0, -10, "advance", null, 0);
    expect(shouldEnterDazedState(withOverrides(soldier, { hp: 1 }))).toBe(false);

    const knight = createEnemyState(3, "hell-knight", 0, -10, "advance", null, 0);
    expect(shouldEnterDazedState(knight)).toBe(false);
    expect(
      shouldEnterDazedState(
        withOverrides(knight, { hp: Math.floor(knight.maxHp * DAZE_HP_THRESHOLD) }),
      ),
    ).toBe(true);
    expect(shouldEnterDazedState(withOverrides(knight, { stagger: knight.maxStagger }))).toBe(true);
    expect(shouldEnterDazedState(withOverrides(knight, { hp: 10, aiState: "dazed" }))).toBe(false);
    expect(shouldEnterDazedState(withOverrides(knight, { hp: 0, aiState: "dead" }))).toBe(false);

    // Invulnerable Leader Demon cannot be dazed until Golden Morale Shield shatters
    const leader = createEnemyState(4, "leader-demon", 0, -12, "advance", 1, 0);
    expect(shouldEnterDazedState(withOverrides(leader, { stagger: leader.maxStagger }))).toBe(
      false,
    );
    expect(
      shouldEnterDazedState(
        withOverrides(leader, { moraleShieldActive: false, stagger: leader.maxStagger }),
      ),
    ).toBe(true);
  });
});

describe("hellbreaker enemies — computeAntiSoftlockFodderSpawns", () => {
  it("replenishes unlinked fodder during Leader and Boss encounters with faster cadence when starved", () => {
    const boss = createEnemyState(1, "vagary-champion", 0, -11, "advance", null, 0);
    const oneImp = createEnemyState(2, "imp-stalker", -14, -4, "advance", null, 1);

    // Healthy player waits 10s
    expect(computeAntiSoftlockFodderSpawns(4, [boss], 0.9, 0.8, 7.0)).toHaveLength(0);
    const twoSpawns = computeAntiSoftlockFodderSpawns(4, [boss], 0.9, 0.8, 10.5);
    expect(twoSpawns).toHaveLength(2);
    expect(
      twoSpawns.every(
        (s) => s.kind === "imp-stalker" && s.moraleLinkGroupId === undefined && s.z < ZONE_GATE_2_Z,
      ),
    ).toBe(true);

    // Wave 1 reinforcements spawn on Outer Rainy Viaduct (z > ZONE_GATE_1_Z)
    const viaductHeavy = createEnemyState(99, "hell-knight", 0, 26, "advance", null, 0);
    const viaductSpawns = computeAntiSoftlockFodderSpawns(1, [viaductHeavy], 0.2, 0.1, 12.0);
    expect(viaductSpawns).toHaveLength(2);
    expect(viaductSpawns.every((s) => s.z > ZONE_GATE_1_Z)).toBe(true);

    // Starved player gets faster 6s cooldown and only spawns up to 2 fodder
    const oneSpawn = computeAntiSoftlockFodderSpawns(4, [boss, oneImp], 0.3, 0.8, 6.5);
    expect(oneSpawn).toHaveLength(1);

    // Already has 2 fodder -> no extra spawns
    const secondImp = createEnemyState(3, "imp-stalker", 14, -4, "advance", null, 2);
    expect(
      computeAntiSoftlockFodderSpawns(4, [boss, oneImp, secondImp], 0.2, 0.1, 15.0),
    ).toHaveLength(0);
  });

  it("supports starved heavy waves while never spawning on Wave 5 Titan or overcrowded arenas", () => {
    const knight = createEnemyState(1, "hell-knight", 0, -10, "advance", null, 0);
    expect(computeAntiSoftlockFodderSpawns(2, [knight], 0.8, 0.8, 12.0)).toHaveLength(0);
    expect(computeAntiSoftlockFodderSpawns(2, [knight], 0.8, 0.15, 10.5)).toHaveLength(2);

    // Never spawns on Wave 5 or when a Titan is present
    const titan = createEnemyState(2, "hell-titan", 0, -10, "advance", null, 0);
    expect(computeAntiSoftlockFodderSpawns(5, [titan], 0.1, 0.0, 20.0)).toHaveLength(0);
    expect(computeAntiSoftlockFodderSpawns(4, [titan], 0.1, 0.0, 20.0)).toHaveLength(0);

    // Never spawns when arena is full, empty, or elapsed <= 0
    const crowd: EnemyState[] = [createEnemyState(10, "leader-demon", 0, -12, "advance", 1, 0)];
    for (let i = 0; i < 9; i += 1) {
      crowd.push(createEnemyState(20 + i, "hell-knight", -10 + i * 2, -5, "advance", null, i));
    }
    expect(computeAntiSoftlockFodderSpawns(3, crowd, 0.1, 0.1, 20.0)).toHaveLength(0);
    expect(computeAntiSoftlockFodderSpawns(3, [], 0.1, 0.1, 20.0)).toHaveLength(0);
    expect(computeAntiSoftlockFodderSpawns(3, [knight], 0.1, 0.1, 0)).toHaveLength(0);
  });
});
