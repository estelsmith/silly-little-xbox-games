import { describe, expect, it } from "vitest";
import type { StorageLike } from "../../shared/storage.ts";
import { DEFAULT_LOADOUT, STORAGE_KEY } from "./constants.ts";
import {
  DEFAULT_PROGRESS,
  getClassLevel,
  getWeaponTier,
  getWeaponUpgradeCost,
  isMorphUnlocked,
  loadProgress,
  recordMissionResult,
  saveProgress,
  upgradeWeaponWithSludgite,
} from "./storage.ts";
import type { PersistentProgress } from "./types.ts";

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe("storage", () => {
  it("returns defaults safely when storage is null, empty, malformed, or legacy Wave 1 JSON", () => {
    expect(loadProgress(null)).toEqual(DEFAULT_PROGRESS);

    const mem = createMemoryStorage();
    expect(loadProgress(mem)).toEqual(DEFAULT_PROGRESS);

    mem.setItem(STORAGE_KEY, "{not-valid-json");
    expect(loadProgress(mem)).toEqual(DEFAULT_PROGRESS);

    mem.setItem(STORAGE_KEY, JSON.stringify("not-an-object"));
    expect(loadProgress(mem)).toEqual(DEFAULT_PROGRESS);

    // Invalid/negative field values sanitize cleanly across legacy and new progression fields
    mem.setItem(
      STORAGE_KEY,
      JSON.stringify({
        bestScore: -999,
        bestRank: "Z",
        totalKills: Number.NaN,
        missionsCompleted: 3.9,
        selectedClass: "unknown-class",
        selectedOperation: "nonexistent-op",
        audioMuted: "yes",
        lookSensitivity: "ultra",
        invertY: 1,
        sludgite: -50,
        classXp: { strike: -10, operator: 512.7, medic: Number.NaN, defender: "high" },
        selectedMorphs: {
          strike: "medic-emergency-aid", // cross-class mismatch rejected
          operator: "operator-emp-drone",
          medic: "invalid-morph",
          defender: 42,
        },
        weaponTiers: {
          "assault-rifle": 9, // clamped to 4
          "keris-smg": -2, // clamped to 0
          "mk110-sniper": 2.9, // floored to 2
          "bogus-gun": 3, // stripped
          flamethrower: "epic", // stripped
        },
        selectedLoadout: {
          primary: "bad-gun",
          secondary: "casull-revolver",
          heavy: "thumper-gl",
          melee: "katana",
          throwable: "invalid-nade",
        },
        selectedVehicle: "tank",
        sfxVolume: 4.5,
        musicVolume: -0.5,
        voiceVolume: Number.NaN,
        subtitlesEnabled: "off",
      }),
    );
    expect(loadProgress(mem)).toEqual({
      ...DEFAULT_PROGRESS,
      missionsCompleted: 3,
      classXp: { strike: 0, operator: 512, medic: 0, defender: 0 },
      selectedMorphs: {
        strike: "base",
        operator: "operator-emp-drone",
        medic: "base",
        defender: "base",
      },
      weaponTiers: {
        "assault-rifle": 4,
        "keris-smg": 0,
        "mk110-sniper": 2,
      },
      selectedLoadout: {
        primary: DEFAULT_LOADOUT.primary,
        secondary: "casull-revolver",
        heavy: "thumper-gl",
        melee: "katana",
        throwable: DEFAULT_LOADOUT.throwable,
      },
      selectedVehicle: "auto",
      sfxVolume: 1,
      musicVolume: 0,
      voiceVolume: 1,
      subtitlesEnabled: true,
    });

    // Legacy Wave 1 saved JSON preserves bestScore, rank, kills, missionsCompleted, class & settings while initializing new progression fields
    mem.setItem(
      STORAGE_KEY,
      JSON.stringify({
        bestScore: 1800,
        bestRank: "A",
        totalKills: 50,
        missionsCompleted: 1,
        selectedClass: "medic",
        selectedOperation: "red-tide",
        audioMuted: true,
        lookSensitivity: "high",
        invertY: true,
      }),
    );
    expect(loadProgress(mem)).toEqual({
      ...DEFAULT_PROGRESS,
      bestScore: 1800,
      bestRank: "A",
      totalKills: 50,
      missionsCompleted: 1,
      selectedClass: "medic",
      selectedOperation: "red-tide",
      audioMuted: true,
      lookSensitivity: "high",
      invertY: true,
    });
  });

  it("saves and reloads valid progress including Wave 2+3 progression, loadout, vehicle, and audio settings", () => {
    const mem = createMemoryStorage();
    const saved: PersistentProgress = {
      bestScore: 4450,
      bestRank: "S",
      totalKills: 120,
      missionsCompleted: 2,
      selectedClass: "operator",
      selectedOperation: "red-tide",
      audioMuted: true,
      lookSensitivity: "high",
      invertY: true,
      sludgite: 260,
      classXp: { strike: 1250, operator: 2600, medic: 500, defender: 0 },
      selectedMorphs: {
        strike: "strike-shatterblast",
        operator: "operator-overclock",
        medic: "base",
        defender: "base",
      },
      weaponTiers: {
        "assault-rifle": 2,
        "mk110-sniper": 3,
      },
      selectedLoadout: {
        primary: "mk110-sniper",
        secondary: "casull-revolver",
        heavy: "thumper-gl",
        melee: "fire-axe",
        throwable: "molotov",
      },
      selectedVehicle: "thunder",
      sfxVolume: 0.85,
      musicVolume: 0.65,
      voiceVolume: 0.9,
      subtitlesEnabled: false,
    };

    saveProgress(null, saved);
    saveProgress(mem, saved);
    expect(loadProgress(mem)).toEqual(saved);

    const lowSens: PersistentProgress = {
      ...saved,
      audioMuted: false,
      lookSensitivity: "low",
      invertY: false,
      selectedVehicle: "ambulance",
    };
    saveProgress(mem, lowSens);
    expect(loadProgress(mem)).toEqual(lowSens);
  });

  it("computes Class XP to Level (1..40), enforces Lv 5/10 morph unlock rules, and handles Sludgite weapon rarity upgrades", () => {
    const baseProgress: PersistentProgress = {
      ...DEFAULT_PROGRESS,
      sludgite: 300,
      classXp: {
        strike: 0, // Lv 1
        operator: 1000, // Lv 5
        medic: 2250, // Lv 10
        defender: 99999, // Capped at Lv 40
      },
    };

    expect(getClassLevel(baseProgress, "strike")).toBe(1);
    expect(getClassLevel(baseProgress, "operator")).toBe(5);
    expect(getClassLevel(baseProgress, "medic")).toBe(10);
    expect(getClassLevel(baseProgress, "defender")).toBe(40);
    // Missing classXp on legacy object safely evaluates to Lv 1
    const legacyNoXp: PersistentProgress = {
      bestScore: 0,
      bestRank: null,
      totalKills: 0,
      missionsCompleted: 0,
      selectedClass: "strike",
    };
    expect(getClassLevel(legacyNoXp, "strike")).toBe(1);

    // Morph unlock rules
    expect(isMorphUnlocked(baseProgress, "base")).toBe(true);
    expect(isMorphUnlocked(baseProgress, "strike-shatterblast")).toBe(false);
    expect(isMorphUnlocked(baseProgress, "strike-sentinel")).toBe(false);
    expect(isMorphUnlocked(baseProgress, "operator-emp-drone")).toBe(true);
    expect(isMorphUnlocked(baseProgress, "operator-overclock")).toBe(false);
    expect(isMorphUnlocked(baseProgress, "medic-emergency-aid")).toBe(true);
    expect(isMorphUnlocked(baseProgress, "medic-overcharge-dome")).toBe(true);
    expect(isMorphUnlocked(baseProgress, "defender-aegis")).toBe(true);
    expect(isMorphUnlocked(baseProgress, "defender-triad")).toBe(true);

    // Weapon rarity tier costs: 40 -> 80 -> 140 -> 220 -> null
    expect(getWeaponUpgradeCost(0)).toBe(40);
    expect(getWeaponUpgradeCost(1)).toBe(80);
    expect(getWeaponUpgradeCost(2)).toBe(140);
    expect(getWeaponUpgradeCost(3)).toBe(220);
    expect(getWeaponUpgradeCost(4)).toBeNull();

    expect(getWeaponTier(baseProgress, "keris-smg")).toBe(0);

    // Upgrade 0 -> 1 (cost 40, remaining 260)
    const tier1 = upgradeWeaponWithSludgite(baseProgress, "keris-smg");
    expect(tier1).not.toBeNull();
    expect(tier1?.sludgite).toBe(260);
    expect(tier1 ? getWeaponTier(tier1, "keris-smg") : -1).toBe(1);

    // Upgrade 1 -> 2 (cost 80, remaining 180)
    const tier2 = tier1 ? upgradeWeaponWithSludgite(tier1, "keris-smg") : null;
    expect(tier2?.sludgite).toBe(180);
    expect(tier2 ? getWeaponTier(tier2, "keris-smg") : -1).toBe(2);

    // Upgrade 2 -> 3 (cost 140, remaining 40)
    const tier3 = tier2 ? upgradeWeaponWithSludgite(tier2, "keris-smg") : null;
    expect(tier3?.sludgite).toBe(40);
    expect(tier3 ? getWeaponTier(tier3, "keris-smg") : -1).toBe(3);

    // Insufficient Sludgite for 3 -> 4 (needs 220, has 40) returns null
    expect(tier3 ? upgradeWeaponWithSludgite(tier3, "keris-smg") : "missing").toBeNull();

    // Grant Sludgite and upgrade 3 -> 4 (Legendary); further upgrade returns null
    const fundedTier3: PersistentProgress = { ...(tier3 ?? baseProgress), sludgite: 250 };
    const tier4 = upgradeWeaponWithSludgite(fundedTier3, "keris-smg");
    expect(tier4?.sludgite).toBe(30);
    expect(tier4 ? getWeaponTier(tier4, "keris-smg") : -1).toBe(4);
    expect(tier4 ? upgradeWeaponWithSludgite(tier4, "keris-smg") : "missing").toBeNull();
  });

  it("records mission results, upgrades rank monotonically, accumulates XP & Sludgite, and preserves settings", () => {
    const withCustomSettings: PersistentProgress = {
      ...DEFAULT_PROGRESS,
      audioMuted: true,
      lookSensitivity: "high",
      invertY: true,
      selectedVehicle: "ambulance",
      sfxVolume: 0.75,
      subtitlesEnabled: false,
    };

    // Defeat accumulates kills, score, XP, Sludgite, updates class & operation, does not set rank or missionsCompleted
    const afterDefeat = recordMissionResult(withCustomSettings, {
      victory: false,
      score: 1200,
      rank: "C",
      kills: 24,
      classId: "medic",
      operationId: "slob-blitz",
      earnedXp: 300,
      earnedSludgite: 45,
    });
    expect(afterDefeat).toEqual({
      ...withCustomSettings,
      bestScore: 1200,
      bestRank: null,
      totalKills: 24,
      missionsCompleted: 0,
      selectedClass: "medic",
      selectedOperation: "slob-blitz",
      sludgite: 45,
      classXp: { strike: 0, operator: 0, medic: 300, defender: 0 },
    });

    // First victory with B rank (omitting operationId preserves previous selection & settings)
    const afterWinB = recordMissionResult(afterDefeat, {
      victory: true,
      score: 2600,
      rank: "B",
      kills: 40,
      classId: "defender",
      earnedXp: 1100,
      earnedSludgite: 120,
    });
    expect(afterWinB).toEqual({
      ...withCustomSettings,
      bestScore: 2600,
      bestRank: "B",
      totalKills: 64,
      missionsCompleted: 1,
      selectedClass: "defender",
      selectedOperation: "slob-blitz",
      sludgite: 165,
      classXp: { strike: 0, operator: 0, medic: 300, defender: 1100 },
    });

    // Lower rank victory does not downgrade bestRank or bestScore
    const afterWinC = recordMissionResult(afterWinB, {
      victory: true,
      score: 1500,
      rank: "C",
      kills: 15,
      classId: "strike",
      operationId: "red-tide",
    });
    expect(afterWinC.bestRank).toBe("B");
    expect(afterWinC.bestScore).toBe(2600);
    expect(afterWinC.totalKills).toBe(79);
    expect(afterWinC.missionsCompleted).toBe(2);
    expect(afterWinC.selectedOperation).toBe("red-tide");
    expect(afterWinC.audioMuted).toBe(true);
    expect(afterWinC.lookSensitivity).toBe("high");
    expect(afterWinC.invertY).toBe(true);
    expect(afterWinC.sludgite).toBe(165);

    // Higher S rank upgrades bestRank and bestScore and keeps settings defaults for legacy progress objects
    const legacyProgress: PersistentProgress = {
      bestScore: 1000,
      bestRank: "C",
      totalKills: 10,
      missionsCompleted: 1,
      selectedClass: "strike",
    };
    const afterWinS = recordMissionResult(legacyProgress, {
      victory: true,
      score: 5100,
      rank: "S",
      kills: 60,
      classId: "operator",
      earnedXp: 500,
      earnedSludgite: 90,
    });
    expect(afterWinS.bestRank).toBe("S");
    expect(afterWinS.bestScore).toBe(5100);
    expect(afterWinS.missionsCompleted).toBe(2);
    expect(afterWinS.selectedOperation).toBe("sludge-valley");
    expect(afterWinS.audioMuted).toBe(false);
    expect(afterWinS.lookSensitivity).toBe("medium");
    expect(afterWinS.invertY).toBe(false);
    expect(afterWinS.sludgite).toBe(90);
    expect(afterWinS.classXp?.operator).toBe(500);
    expect(afterWinS.selectedVehicle).toBe("auto");
    expect(afterWinS.sfxVolume).toBe(1);
    expect(afterWinS.subtitlesEnabled).toBe(true);
  });
});
