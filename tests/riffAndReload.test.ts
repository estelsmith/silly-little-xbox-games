import { Actor, vec } from "excalibur";
import { describe, expect, it } from "vitest";
import { EnemyComponent } from "../src/games/riff-and-reload/components/enemyComponent.ts";
import { GrenadeComponent } from "../src/games/riff-and-reload/components/grenadeComponent.ts";
import { HealthComponent } from "../src/games/riff-and-reload/components/healthComponent.ts";
import { WeaponComponent } from "../src/games/riff-and-reload/components/weaponComponent.ts";
import { freezeActors, unfreezeActors } from "../src/games/riff-and-reload/scene/pauseFreeze.ts";
import {
  ARENA_HEIGHT,
  ARENA_MARGIN,
  ARENA_WIDTH,
  GRENADE_FUSE_SEC,
  MAX_GRENADES,
} from "../src/games/riff-and-reload/config.ts";
import {
  buildWaveRoster,
  computeGrenadeBlinkRateHz,
  MatchState,
  pickEdgeSpawnPoint,
  rollPickupDrop,
} from "../src/games/riff-and-reload/state/matchState.ts";

describe("HealthComponent", () => {
  it("applies damage, respects invulnerability frames, and caps healing", () => {
    const health = new HealthComponent(100);
    expect(health.applyDamage(30, 0.5)).toBe(true);
    expect(health.hp).toBe(70);

    // Blocked while invulnerable
    expect(health.applyDamage(20, 0.5)).toBe(false);
    expect(health.hp).toBe(70);

    health.tickTimers(0.6);
    expect(health.invulnerableTimerSec).toBe(0);
    expect(health.heal(50)).toBe(30);
    expect(health.hp).toBe(100);
  });
});

describe("WeaponComponent", () => {
  it("enforces semi-auto cooldown and grenade capacity", () => {
    const weapon = new WeaponComponent(MAX_GRENADES, MAX_GRENADES);
    expect(weapon.canFire()).toBe(true);
    weapon.consumeShot();
    expect(weapon.canFire()).toBe(false);

    weapon.tick(0.2);
    expect(weapon.canFire()).toBe(true);

    expect(weapon.consumeGrenade()).toBe(true);
    expect(weapon.grenades).toBe(MAX_GRENADES - 1);
    expect(weapon.addGrenade(1)).toBe(true);
    expect(weapon.grenades).toBe(MAX_GRENADES);
    expect(weapon.addGrenade(1)).toBe(false);
  });
});

describe("Riff & Reload MatchState & Helpers", () => {
  it("escalates wave rosters with new enemy archetypes", () => {
    const wave1 = buildWaveRoster(1);
    const wave4 = buildWaveRoster(4);
    expect(wave1.length).toBeGreaterThan(0);
    expect(wave4.length).toBeGreaterThan(wave1.length);
    expect(wave4).toContain("shooter");
    expect(wave4).toContain("spreader");
    expect(wave4).toContain("brute");
  });

  it("accelerates grenade blink rate as fuse approaches zero", () => {
    const early = computeGrenadeBlinkRateHz(GRENADE_FUSE_SEC, GRENADE_FUSE_SEC);
    const mid = computeGrenadeBlinkRateHz(GRENADE_FUSE_SEC / 2, GRENADE_FUSE_SEC);
    const late = computeGrenadeBlinkRateHz(0.05, GRENADE_FUSE_SEC);

    expect(mid).toBeGreaterThan(early);
    expect(late).toBeGreaterThan(mid);
  });

  it("rolls pickup drops deterministically with injected rng", () => {
    expect(rollPickupDrop(() => 0.9)).toBeNull();
    let calls = 0;
    const healthDrop = rollPickupDrop(() => {
      calls += 1;
      return calls === 1 ? 0.05 : 0.2;
    });
    expect(healthDrop).toBe("health");

    calls = 0;
    const grenadeDrop = rollPickupDrop(() => {
      calls += 1;
      return calls === 1 ? 0.05 : 0.8;
    });
    expect(grenadeDrop).toBe("grenade");
  });

  it("picks edge spawn points along the arena perimeter", () => {
    const top = pickEdgeSpawnPoint(() => 0.05);
    expect(top.edge).toBe("top");
    expect(top.y).toBe(ARENA_MARGIN);
    expect(top.x).toBeGreaterThanOrEqual(ARENA_MARGIN);
    expect(top.x).toBeLessThanOrEqual(ARENA_WIDTH - ARENA_MARGIN);

    const right = pickEdgeSpawnPoint(() => 0.9);
    expect(right.edge).toBe("right");
    expect(right.x).toBe(ARENA_WIDTH - ARENA_MARGIN);
    expect(right.y).toBeGreaterThanOrEqual(ARENA_MARGIN);
    expect(right.y).toBeLessThanOrEqual(ARENA_HEIGHT - ARENA_MARGIN);
  });

  it("tracks combat intensity and decays smoothly toward activity floor", () => {
    const state = new MatchState();
    state.addIntensity(0.9);
    expect(state.intensity).toBeCloseTo(0.9);

    state.decayIntensity(1.0, 0, 0);
    expect(state.intensity).toBeLessThan(0.9);

    state.reset();
    expect(state.intensity).toBe(0);
    expect(state.score).toBe(0);
  });

  it("initializes EnemyComponent and GrenadeComponent with valid stats", () => {
    const spreader = new EnemyComponent("spreader");
    expect(spreader.fireCooldownSec).toBeGreaterThan(0);
    const grenade = new GrenadeComponent();
    expect(grenade.explosionRadius).toBeGreaterThan(0);
  });

  it("freezes and restores all actor velocities on pause and resume", () => {
    const enemy = new Actor({ vel: vec(120, -80), angularVelocity: 4 });
    const stationary = new Actor({ vel: vec(0, 0), angularVelocity: 0 });

    const saved = freezeActors([enemy, stationary]);
    expect(saved.size).toBe(1);
    expect(enemy.vel.x).toBe(0);
    expect(enemy.vel.y).toBe(0);
    expect(enemy.angularVelocity).toBe(0);

    unfreezeActors(saved);
    expect(saved.size).toBe(0);
    expect(enemy.vel.x).toBe(120);
    expect(enemy.vel.y).toBe(-80);
    expect(enemy.angularVelocity).toBe(4);
  });
});
