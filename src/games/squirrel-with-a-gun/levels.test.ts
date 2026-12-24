import { describe, expect, it, vi } from "vitest";
import type { StorageLike } from "../../shared/storage.ts";
import { AGENT_RADIUS, PLAYER_RADIUS, type WorldSolid } from "./config.ts";
import {
  createEmptyProgressMap,
  getLevelDefinition,
  getNextLevelId,
  isLevelId,
  LEVEL_DEFINITIONS,
  LEVEL_ORDER,
  loadLevelProgress,
  recordLevelProgress,
} from "./levels.ts";

function createMemoryStorage(): StorageLike & { readonly setCalls: number } {
  const map = new Map<string, string>();
  let setCalls = 0;
  return {
    get setCalls() {
      return setCalls;
    },
    getItem(key: string): string | null {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      setCalls += 1;
      map.set(key, value);
    },
    removeItem(key: string): void {
      map.delete(key);
    },
  };
}

function pointStrictlyInsideSolid(
  x: number,
  y: number,
  z: number,
  s: WorldSolid,
  padXZ = 0,
  padY = 0,
): boolean {
  const eps = 1e-4;
  return (
    x + padXZ > s.minX + eps &&
    x - padXZ < s.maxX - eps &&
    y + padY > s.minY + eps &&
    y < s.maxY - eps &&
    z + padXZ > s.minZ + eps &&
    z - padXZ < s.maxZ - eps
  );
}

describe("squirrel-with-a-gun 5-stage level definitions & geometry integrity", () => {
  it("exports all 5 stages in order with valid lookup helpers", () => {
    expect(LEVEL_ORDER).toEqual([
      "cookout-cul-de-sac",
      "secret-bunker",
      "splash-zone",
      "platforms-in-the-sky",
      "fathers-tank-hangar",
    ]);

    expect(isLevelId("secret-bunker")).toBe(true);
    expect(isLevelId("unknown-stage")).toBe(false);
    expect(isLevelId(123)).toBe(false);

    expect(getNextLevelId("cookout-cul-de-sac")).toBe("secret-bunker");
    expect(getNextLevelId("secret-bunker")).toBe("splash-zone");
    expect(getNextLevelId("splash-zone")).toBe("platforms-in-the-sky");
    expect(getNextLevelId("platforms-in-the-sky")).toBe("fathers-tank-hangar");
    expect(getNextLevelId("fathers-tank-hangar")).toBeNull();

    LEVEL_ORDER.forEach((id, idx) => {
      const def = getLevelDefinition(id);
      expect(def).toBe(LEVEL_DEFINITIONS[id]);
      expect(def.stageNumber).toBe(idx + 1);
      expect(def.goldenAcorns).toHaveLength(6);
      expect(def.startingWeapons.length).toBeGreaterThanOrEqual(1);
    });
  });

  it("ensures zero solid-overlap and valid bounds for every entity across all 5 stages", () => {
    for (const id of LEVEL_ORDER) {
      const lvl = getLevelDefinition(id);
      const limit = lvl.arenaPlayLimit;

      // Every solid must have positive dimensions
      for (const s of lvl.solids) {
        expect(s.maxX, `${id} solid ${s.id} maxX`).toBeGreaterThan(s.minX);
        expect(s.maxY, `${id} solid ${s.id} maxY`).toBeGreaterThan(s.minY);
        expect(s.maxZ, `${id} solid ${s.id} maxZ`).toBeGreaterThan(s.minZ);
      }

      // Player spawn in bounds & clear of solids
      expect(Math.abs(lvl.playerSpawn.x), `${id} playerSpawn.x`).toBeLessThanOrEqual(limit);
      expect(Math.abs(lvl.playerSpawn.z), `${id} playerSpawn.z`).toBeLessThanOrEqual(limit);
      for (const s of lvl.solids) {
        expect(
          pointStrictlyInsideSolid(
            lvl.playerSpawn.x,
            lvl.playerSpawn.y + 0.05,
            lvl.playerSpawn.z,
            s,
            PLAYER_RADIUS * 0.5,
            0.35,
          ),
          `${id} playerSpawn inside ${s.id}`,
        ).toBe(false);
      }

      // Golden Acorns: in bounds, clear of solids, valid lock references
      for (const g of lvl.goldenAcorns) {
        expect(Math.abs(g.x), `${id} golden #${String(g.id)} x`).toBeLessThanOrEqual(limit);
        expect(Math.abs(g.z), `${id} golden #${String(g.id)} z`).toBeLessThanOrEqual(limit);
        for (const s of lvl.solids) {
          expect(
            pointStrictlyInsideSolid(g.x, g.y, g.z, s, 0.15, 0.15),
            `${id} golden #${String(g.id)} (${g.name}) inside ${s.id}`,
          ).toBe(false);
        }
        const lockKind = g.lockKind ?? (g.vaultProtected ? "vault" : "none");
        if (lockKind === "target-group") {
          expect(g.lockGroupId, `${id} golden #${String(g.id)} target group`).toBeTruthy();
          expect(
            lvl.shootTargets.some((t) => t.groupId === g.lockGroupId),
            `${id} golden #${String(g.id)} matches shootTargets`,
          ).toBe(true);
        } else if (lockKind === "slides-all") {
          expect(lvl.slideChutes.length, `${id} slides-all requires slideChutes`).toBeGreaterThan(
            0,
          );
        } else if (lockKind === "agent-group") {
          expect(g.lockGroupId, `${id} golden #${String(g.id)} agent group`).toBeTruthy();
          expect(
            lvl.agents.some((a) => a.groupId === g.lockGroupId),
            `${id} golden #${String(g.id)} matches agents`,
          ).toBe(true);
        } else if (lockKind === "boss-phase") {
          expect(lvl.bossTank, `${id} boss-phase requires bossTank`).not.toBeNull();
          expect([1, 2, 3]).toContain(g.lockPhase);
        }
      }

      // Brown Acorns: in bounds & clear of solids
      lvl.brownAcorns.forEach((b, idx) => {
        expect(Math.abs(b.x), `${id} brown #${String(idx)} x`).toBeLessThanOrEqual(limit);
        expect(Math.abs(b.z), `${id} brown #${String(idx)} z`).toBeLessThanOrEqual(limit);
        for (const s of lvl.solids) {
          expect(
            pointStrictlyInsideSolid(b.x, b.y, b.z, s, 0.05, 0.05),
            `${id} brown #${String(idx)} inside ${s.id}`,
          ).toBe(false);
        }
      });

      // Weapon Pickups
      for (const w of lvl.weaponPickups) {
        expect(Math.abs(w.x), `${id} weapon ${w.id} x`).toBeLessThanOrEqual(limit);
        expect(Math.abs(w.z), `${id} weapon ${w.id} z`).toBeLessThanOrEqual(limit);
        for (const s of lvl.solids) {
          expect(
            pointStrictlyInsideSolid(w.x, w.y + 0.1, w.z, s, 0.15, 0.3),
            `${id} weapon ${w.id} inside ${s.id}`,
          ).toBe(false);
        }
      }

      // Agents (+ Boss Tank reinforcement Agents)
      const allAgents = [...lvl.agents, ...(lvl.bossTank ? lvl.bossTank.reinforcementSpawns : [])];
      for (const a of allAgents) {
        expect(Math.abs(a.x), `${id} agent ${a.name} x`).toBeLessThanOrEqual(limit);
        expect(Math.abs(a.z), `${id} agent ${a.name} z`).toBeLessThanOrEqual(limit);
        for (const s of lvl.solids) {
          expect(
            pointStrictlyInsideSolid(a.x, a.y + 0.1, a.z, s, AGENT_RADIUS * 0.8, 1.5),
            `${id} agent ${a.name} spawn inside ${s.id}`,
          ).toBe(false);
        }
        for (const wp of a.patrolPoints) {
          expect(Math.abs(wp.x), `${id} agent ${a.name} wp.x`).toBeLessThanOrEqual(limit);
          expect(Math.abs(wp.z), `${id} agent ${a.name} wp.z`).toBeLessThanOrEqual(limit);
          for (const s of lvl.solids) {
            expect(
              pointStrictlyInsideSolid(wp.x, a.y + 0.1, wp.z, s, AGENT_RADIUS * 0.8, 1.5),
              `${id} agent ${a.name} patrol wp inside ${s.id}`,
            ).toBe(false);
          }
        }
      }

      // Trash Bins, Propane Tanks, Umbrellas/Bounce Pads, Shoot Targets
      for (const bin of lvl.trashBins) {
        expect(Math.abs(bin.x)).toBeLessThanOrEqual(limit);
        expect(Math.abs(bin.z)).toBeLessThanOrEqual(limit);
        for (const s of lvl.solids) {
          expect(
            pointStrictlyInsideSolid(bin.x, bin.y + 0.1, bin.z, s, 0.25, 0.7),
            `${id} trashBin #${String(bin.id)} inside ${s.id}`,
          ).toBe(false);
        }
      }
      for (const tank of lvl.propaneTanks) {
        expect(Math.abs(tank.x)).toBeLessThanOrEqual(limit);
        expect(Math.abs(tank.z)).toBeLessThanOrEqual(limit);
        for (const s of lvl.solids) {
          expect(
            pointStrictlyInsideSolid(tank.x, tank.y + 0.1, tank.z, s, 0.25, 0.7),
            `${id} propane #${String(tank.id)} inside ${s.id}`,
          ).toBe(false);
        }
      }
      for (const u of lvl.umbrellas) {
        expect(Math.abs(u.x)).toBeLessThanOrEqual(limit);
        expect(Math.abs(u.z)).toBeLessThanOrEqual(limit);
        for (const s of lvl.solids) {
          expect(
            pointStrictlyInsideSolid(u.x, u.y + 0.1, u.z, s, 0.25, 0.4),
            `${id} umbrella/pad #${String(u.id)} inside ${s.id}`,
          ).toBe(false);
        }
      }
      for (const target of lvl.shootTargets) {
        expect(Math.abs(target.x)).toBeLessThanOrEqual(limit);
        expect(Math.abs(target.z)).toBeLessThanOrEqual(limit);
        for (const s of lvl.solids) {
          expect(
            pointStrictlyInsideSolid(target.x, target.y, target.z, s, 0.05, 0.05),
            `${id} shootTarget #${String(target.id)} inside ${s.id}`,
          ).toBe(false);
        }
      }

      // Moving platform sweeps stay clear of static solids
      for (const mp of lvl.movingPlatforms) {
        const minX = mp.baseX - mp.ampX - mp.width * 0.5;
        const maxX = mp.baseX + mp.ampX + mp.width * 0.5;
        const minY = mp.baseY - mp.ampY - mp.height * 0.5;
        const maxY = mp.baseY + mp.ampY + mp.height * 0.5;
        const minZ = mp.baseZ - mp.ampZ - mp.depth * 0.5;
        const maxZ = mp.baseZ + mp.ampZ + mp.depth * 0.5;
        for (const s of lvl.solids) {
          const overlaps =
            maxX > s.minX + 1e-3 &&
            minX < s.maxX - 1e-3 &&
            maxY > s.minY + 1e-3 &&
            minY < s.maxY - 1e-3 &&
            maxZ > s.minZ + 1e-3 &&
            minZ < s.maxZ - 1e-3;
          expect(overlaps, `${id} moving platform ${mp.id} sweeps into ${s.id}`).toBe(false);
        }
      }
    }
  });
});

describe("squirrel-with-a-gun per-stage progress persistence", () => {
  it("loads defaults when storage is empty or malformed and merges monotonically", () => {
    const empty = createEmptyProgressMap();
    expect(loadLevelProgress(null)).toEqual(empty);

    const storage = createMemoryStorage();
    storage.setItem("slxg:squirrel-with-a-gun:progress:v1", "{bad-json");
    expect(loadLevelProgress(storage)).toEqual(empty);
    storage.removeItem("slxg:squirrel-with-a-gun:progress:v1");

    const writesBefore = storage.setCalls;
    // Partial progress (3 acorns, uncleared)
    let map = recordLevelProgress("secret-bunker", 3, false, 45.2, null, storage);
    expect(map["secret-bunker"]).toEqual({
      bestGoldenAcorns: 3,
      cleared: false,
      bestClearTimeSec: null,
      bestRank: null,
    });
    expect(storage.setCalls).toBe(writesBefore + 1);

    // Lower acorn count does not regress or trigger redundant write
    map = recordLevelProgress("secret-bunker", 2, false, 30.0, null, storage);
    expect(map["secret-bunker"].bestGoldenAcorns).toBe(3);
    expect(storage.setCalls).toBe(writesBefore + 1);

    // First clear saves time & rank
    map = recordLevelProgress("secret-bunker", 6, true, 92.46, "B", storage);
    expect(map["secret-bunker"]).toEqual({
      bestGoldenAcorns: 6,
      cleared: true,
      bestClearTimeSec: 92.5,
      bestRank: "B",
    });

    // Faster clear & better rank improve monotonically; slower clear & worse rank ignored
    map = recordLevelProgress("secret-bunker", 6, true, 120.0, "C", storage);
    expect(map["secret-bunker"].bestClearTimeSec).toBe(92.5);
    expect(map["secret-bunker"].bestRank).toBe("B");

    map = recordLevelProgress("secret-bunker", 6, true, 64.12, "S", storage);
    expect(map["secret-bunker"].bestClearTimeSec).toBe(64.1);
    expect(map["secret-bunker"].bestRank).toBe("S");

    // Reloading from storage restores sanitized values
    const reloaded = loadLevelProgress(storage);
    expect(reloaded["secret-bunker"]).toEqual(map["secret-bunker"]);

    // Corrupt/out-of-range fields are sanitized cleanly
    const spyStorage: StorageLike = {
      getItem: vi.fn().mockReturnValue(
        JSON.stringify({
          "splash-zone": {
            bestGoldenAcorns: 999,
            cleared: true,
            bestClearTimeSec: -5,
            bestRank: "INVALID",
          },
        }),
      ),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    };
    const sanitized = loadLevelProgress(spyStorage);
    expect(sanitized["splash-zone"]).toEqual({
      bestGoldenAcorns: 6,
      cleared: true,
      bestClearTimeSec: null,
      bestRank: null,
    });
  });
});
