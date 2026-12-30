import { describe, expect, it } from "vitest";
import { ALL_WEAPON_IDS, MELEE_WEAPON_ORDER, THROWABLE_ORDER, WEAPON_SPECS } from "./constants.ts";
import { getMeleeSheet, getThrowableSheet, getWeaponSheet } from "./gearStats.ts";
import type { WeaponRarityTier } from "./types.ts";

describe("Barracks gear sheets", () => {
  it("keeps every bar inside its track for every item and tier", () => {
    const sheets = [
      ...ALL_WEAPON_IDS.flatMap((id) =>
        ([0, 1, 2, 3, 4] as readonly WeaponRarityTier[]).map((t) => getWeaponSheet(id, t, true)),
      ),
      ...MELEE_WEAPON_ORDER.map(getMeleeSheet),
      ...THROWABLE_ORDER.map(getThrowableSheet),
    ];
    for (const sheet of sheets) {
      expect(sheet.stats.length).toBeLessThanOrEqual(5);
      for (const stat of sheet.stats) {
        for (const f of [stat.fraction, stat.next?.fraction ?? 0.5]) {
          expect(f).toBeGreaterThan(0);
          expect(f).toBeLessThanOrEqual(1.000001);
        }
      }
    }
  });

  it("shows the upgrade as a gain in damage and reload, and nothing beyond the top tier", () => {
    const sheet = getWeaponSheet("assault-rifle", 1, true);
    const changed = sheet.stats.filter((s) => s.next);
    expect(changed.map((s) => s.label)).toEqual(["DAMAGE", "RELOAD"]);
    for (const stat of changed) {
      expect(stat.next?.fraction).toBeGreaterThan(stat.fraction);
    }
    expect(getWeaponSheet("assault-rifle", 4, true).stats.some((s) => s.next)).toBe(false);
    expect(getWeaponSheet("assault-rifle", 1, false).stats.some((s) => s.next)).toBe(false);
  });

  it("spells out pellet counts so the shotgun does not look weaker than the rifle", () => {
    const damage = getWeaponSheet("holo-shotgun", 0, false).stats[0];
    expect(damage?.value).toBe(
      `${String(WEAPON_SPECS["holo-shotgun"].damage)} x ${String(WEAPON_SPECS["holo-shotgun"].pellets)}`,
    );
    expect(damage?.fraction).toBeGreaterThan(
      getWeaponSheet("assault-rifle", 0, false).stats[0]?.fraction ?? 1,
    );
  });
});
