import {
  readStorageJson,
  sanitizeMinInt,
  writeStorageJson,
  type StorageLike,
} from "../../shared/storage.ts";
import {
  ALL_WEAPON_IDS,
  CLASS_ORDER,
  DEFAULT_LOADOUT,
  HEAVY_WEAPON_ORDER,
  LOOK_SENSITIVITY_ORDER,
  MELEE_WEAPON_ORDER,
  OPERATION_ORDER,
  PRIMARY_WEAPON_ORDER,
  SECONDARY_WEAPON_ORDER,
  SKILL_MORPH_SPECS,
  STORAGE_KEY,
  THROWABLE_ORDER,
  VEHICLE_ORDER,
  WEAPON_RARITY_UPGRADE_COSTS,
} from "./constants.ts";
import type {
  CommandoClassId,
  HeavyWeaponId,
  LoadoutSelection,
  LookSensitivityPreset,
  MeleeWeaponId,
  MissionRank,
  OperationId,
  PersistentProgress,
  PrimaryWeaponId,
  SecondaryWeaponId,
  SkillMorphId,
  ThrowableKind,
  VehicleKind,
  WeaponId,
  WeaponRarityTier,
} from "./types.ts";

const CLASS_XP_PER_LEVEL = 250;
const MAX_CLASS_LEVEL = 40;

const DEFAULT_CLASS_XP: Readonly<Record<CommandoClassId, number>> = {
  strike: 0,
  operator: 0,
  medic: 0,
  defender: 0,
};

const DEFAULT_SELECTED_MORPHS: Readonly<Record<CommandoClassId, SkillMorphId>> = {
  strike: "base",
  operator: "base",
  medic: "base",
  defender: "base",
};

export const DEFAULT_PROGRESS: PersistentProgress = {
  bestScore: 0,
  bestRank: null,
  totalKills: 0,
  missionsCompleted: 0,
  selectedClass: "strike",
  selectedOperation: "sludge-valley",
  audioMuted: false,
  lookSensitivity: "medium",
  invertY: false,
  sludgite: 0,
  classXp: { ...DEFAULT_CLASS_XP },
  selectedMorphs: { ...DEFAULT_SELECTED_MORPHS },
  weaponTiers: {},
  selectedLoadout: { ...DEFAULT_LOADOUT },
  selectedVehicle: "auto",
  sfxVolume: 1,
  musicVolume: 1,
  voiceVolume: 1,
  subtitlesEnabled: true,
};

const RANK_WEIGHT: Readonly<Record<MissionRank, number>> = {
  C: 1,
  B: 2,
  A: 3,
  S: 4,
};

function isMissionRank(value: unknown): value is MissionRank {
  return value === "S" || value === "A" || value === "B" || value === "C";
}

function isCommandoClassId(value: unknown): value is CommandoClassId {
  return typeof value === "string" && (CLASS_ORDER as readonly string[]).includes(value);
}

function isOperationId(value: unknown): value is OperationId {
  return typeof value === "string" && (OPERATION_ORDER as readonly string[]).includes(value);
}

function isLookSensitivityPreset(value: unknown): value is LookSensitivityPreset {
  return typeof value === "string" && (LOOK_SENSITIVITY_ORDER as readonly string[]).includes(value);
}

function isPrimaryWeaponId(value: unknown): value is PrimaryWeaponId {
  return typeof value === "string" && (PRIMARY_WEAPON_ORDER as readonly string[]).includes(value);
}

function isSecondaryWeaponId(value: unknown): value is SecondaryWeaponId {
  return typeof value === "string" && (SECONDARY_WEAPON_ORDER as readonly string[]).includes(value);
}

function isHeavyWeaponId(value: unknown): value is HeavyWeaponId {
  return typeof value === "string" && (HEAVY_WEAPON_ORDER as readonly string[]).includes(value);
}

function isMeleeWeaponId(value: unknown): value is MeleeWeaponId {
  return typeof value === "string" && (MELEE_WEAPON_ORDER as readonly string[]).includes(value);
}

function isThrowableKind(value: unknown): value is ThrowableKind {
  return typeof value === "string" && (THROWABLE_ORDER as readonly string[]).includes(value);
}

function isVehicleSelection(value: unknown): value is VehicleKind | "auto" {
  return (
    value === "auto" ||
    (typeof value === "string" && (VEHICLE_ORDER as readonly string[]).includes(value))
  );
}

function isValidMorphForClass(classId: CommandoClassId, value: unknown): value is SkillMorphId {
  if (value === "base") {
    return true;
  }
  if (typeof value !== "string") {
    return false;
  }
  return SKILL_MORPH_SPECS.some((spec) => spec.classId === classId && spec.id === value);
}

function sanitizeUnitVolume(value: unknown, fallback = 1): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0, Math.min(1, value));
}

function sanitizeWeaponRarityTier(value: unknown): WeaponRarityTier | null {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  const floored = Math.floor(value);
  if (floored <= 0) {
    return 0;
  }
  if (floored === 1) {
    return 1;
  }
  if (floored === 2) {
    return 2;
  }
  if (floored === 3) {
    return 3;
  }
  return 4;
}

function sanitizeClassXp(raw: unknown): Readonly<Record<CommandoClassId, number>> {
  const source =
    raw && typeof raw === "object" ? (raw as Partial<Record<string, unknown>>) : undefined;
  return {
    strike: sanitizeMinInt(source?.["strike"], 0),
    operator: sanitizeMinInt(source?.["operator"], 0),
    medic: sanitizeMinInt(source?.["medic"], 0),
    defender: sanitizeMinInt(source?.["defender"], 0),
  };
}

function sanitizeSelectedMorphs(raw: unknown): Readonly<Record<CommandoClassId, SkillMorphId>> {
  const source =
    raw && typeof raw === "object" ? (raw as Partial<Record<string, unknown>>) : undefined;
  return {
    strike: isValidMorphForClass("strike", source?.["strike"]) ? source["strike"] : "base",
    operator: isValidMorphForClass("operator", source?.["operator"]) ? source["operator"] : "base",
    medic: isValidMorphForClass("medic", source?.["medic"]) ? source["medic"] : "base",
    defender: isValidMorphForClass("defender", source?.["defender"]) ? source["defender"] : "base",
  };
}

function sanitizeWeaponTiers(raw: unknown): Readonly<Partial<Record<WeaponId, WeaponRarityTier>>> {
  const result: Partial<Record<WeaponId, WeaponRarityTier>> = {};
  if (!raw || typeof raw !== "object") {
    return result;
  }
  const source = raw as Partial<Record<string, unknown>>;
  for (const weaponId of ALL_WEAPON_IDS) {
    const val = source[weaponId];
    if (val === undefined) {
      continue;
    }
    const tier = sanitizeWeaponRarityTier(val);
    if (tier !== null) {
      result[weaponId] = tier;
    }
  }
  return result;
}

function sanitizeLoadout(raw: unknown): LoadoutSelection {
  const source =
    raw && typeof raw === "object" ? (raw as Partial<Record<string, unknown>>) : undefined;
  return {
    primary: isPrimaryWeaponId(source?.["primary"]) ? source["primary"] : DEFAULT_LOADOUT.primary,
    secondary: isSecondaryWeaponId(source?.["secondary"])
      ? source["secondary"]
      : DEFAULT_LOADOUT.secondary,
    heavy: isHeavyWeaponId(source?.["heavy"]) ? source["heavy"] : DEFAULT_LOADOUT.heavy,
    melee: isMeleeWeaponId(source?.["melee"]) ? source["melee"] : DEFAULT_LOADOUT.melee,
    throwable: isThrowableKind(source?.["throwable"])
      ? source["throwable"]
      : DEFAULT_LOADOUT.throwable,
  };
}

function cloneDefaultProgress(): PersistentProgress {
  return {
    ...DEFAULT_PROGRESS,
    classXp: { ...DEFAULT_CLASS_XP },
    selectedMorphs: { ...DEFAULT_SELECTED_MORPHS },
    weaponTiers: {},
    selectedLoadout: { ...DEFAULT_LOADOUT },
  };
}

export function loadProgress(storage?: StorageLike | null): PersistentProgress {
  const parsed = readStorageJson(STORAGE_KEY, storage) as Partial<Record<string, unknown>> | null;
  if (!parsed || typeof parsed !== "object") {
    return cloneDefaultProgress();
  }

  return {
    bestScore: sanitizeMinInt(parsed["bestScore"], 0),
    bestRank: isMissionRank(parsed["bestRank"]) ? parsed["bestRank"] : null,
    totalKills: sanitizeMinInt(parsed["totalKills"], 0),
    missionsCompleted: sanitizeMinInt(parsed["missionsCompleted"], 0),
    selectedClass: isCommandoClassId(parsed["selectedClass"])
      ? parsed["selectedClass"]
      : DEFAULT_PROGRESS.selectedClass,
    selectedOperation: isOperationId(parsed["selectedOperation"])
      ? parsed["selectedOperation"]
      : "sludge-valley",
    audioMuted: typeof parsed["audioMuted"] === "boolean" ? parsed["audioMuted"] : false,
    lookSensitivity: isLookSensitivityPreset(parsed["lookSensitivity"])
      ? parsed["lookSensitivity"]
      : "medium",
    invertY: typeof parsed["invertY"] === "boolean" ? parsed["invertY"] : false,
    sludgite: sanitizeMinInt(parsed["sludgite"], 0),
    classXp: sanitizeClassXp(parsed["classXp"]),
    selectedMorphs: sanitizeSelectedMorphs(parsed["selectedMorphs"]),
    weaponTiers: sanitizeWeaponTiers(parsed["weaponTiers"]),
    selectedLoadout: sanitizeLoadout(parsed["selectedLoadout"]),
    selectedVehicle: isVehicleSelection(parsed["selectedVehicle"])
      ? parsed["selectedVehicle"]
      : "auto",
    sfxVolume: sanitizeUnitVolume(parsed["sfxVolume"], 1),
    musicVolume: sanitizeUnitVolume(parsed["musicVolume"], 1),
    voiceVolume: sanitizeUnitVolume(parsed["voiceVolume"], 1),
    subtitlesEnabled:
      typeof parsed["subtitlesEnabled"] === "boolean" ? parsed["subtitlesEnabled"] : true,
  };
}

export function saveProgress(storage: StorageLike | null, progress: PersistentProgress): void {
  writeStorageJson(STORAGE_KEY, progress, storage);
}

export function getClassLevel(progress: PersistentProgress, classId: CommandoClassId): number {
  const xp = sanitizeMinInt(progress.classXp?.[classId], 0);
  return Math.min(MAX_CLASS_LEVEL, 1 + Math.floor(xp / CLASS_XP_PER_LEVEL));
}

export function isMorphUnlocked(progress: PersistentProgress, morphId: SkillMorphId): boolean {
  if (morphId === "base") {
    return true;
  }
  const spec = SKILL_MORPH_SPECS.find((entry) => entry.id === morphId);
  if (!spec) {
    return false;
  }
  return getClassLevel(progress, spec.classId) >= spec.unlockLevel;
}

export function getWeaponTier(progress: PersistentProgress, weaponId: WeaponId): WeaponRarityTier {
  const raw = progress.weaponTiers?.[weaponId];
  return sanitizeWeaponRarityTier(raw) ?? 0;
}

export function getWeaponUpgradeCost(tier: WeaponRarityTier): number | null {
  if (tier === 4) {
    return null;
  }
  return WEAPON_RARITY_UPGRADE_COSTS[tier];
}

export function upgradeWeaponWithSludgite(
  progress: PersistentProgress,
  weaponId: WeaponId,
): PersistentProgress | null {
  const currentTier = getWeaponTier(progress, weaponId);
  const cost = getWeaponUpgradeCost(currentTier);
  if (cost === null) {
    return null;
  }
  const currentSludgite = sanitizeMinInt(progress.sludgite, 0);
  if (currentSludgite < cost) {
    return null;
  }
  const nextTier = (currentTier + 1) as WeaponRarityTier;
  return {
    ...progress,
    sludgite: currentSludgite - cost,
    weaponTiers: {
      ...progress.weaponTiers,
      [weaponId]: nextTier,
    },
  };
}

export function recordMissionResult(
  current: PersistentProgress,
  result: {
    readonly victory: boolean;
    readonly score: number;
    readonly rank: MissionRank;
    readonly kills: number;
    readonly classId: CommandoClassId;
    readonly operationId?: OperationId;
    readonly earnedXp?: number;
    readonly earnedSludgite?: number;
  },
): PersistentProgress {
  const safeScore = sanitizeMinInt(result.score, 0);
  const safeKills = sanitizeMinInt(result.kills, 0);
  const safeEarnedXp = sanitizeMinInt(result.earnedXp, 0);
  const safeEarnedSludgite = sanitizeMinInt(result.earnedSludgite, 0);

  let nextRank: MissionRank | null = current.bestRank;
  if (result.victory) {
    if (nextRank === null || RANK_WEIGHT[result.rank] > RANK_WEIGHT[nextRank]) {
      nextRank = result.rank;
    }
  }

  const baseClassXp = sanitizeClassXp(current.classXp);
  const nextClassXp: Record<CommandoClassId, number> = {
    ...baseClassXp,
    [result.classId]: baseClassXp[result.classId] + safeEarnedXp,
  };

  return {
    bestScore: Math.max(current.bestScore, safeScore),
    bestRank: nextRank,
    totalKills: current.totalKills + safeKills,
    missionsCompleted: current.missionsCompleted + (result.victory ? 1 : 0),
    selectedClass: result.classId,
    selectedOperation: result.operationId ?? current.selectedOperation ?? "sludge-valley",
    audioMuted: current.audioMuted ?? false,
    lookSensitivity: current.lookSensitivity ?? "medium",
    invertY: current.invertY ?? false,
    sludgite: sanitizeMinInt(current.sludgite, 0) + safeEarnedSludgite,
    classXp: nextClassXp,
    selectedMorphs: sanitizeSelectedMorphs(current.selectedMorphs),
    weaponTiers: sanitizeWeaponTiers(current.weaponTiers),
    selectedLoadout: sanitizeLoadout(current.selectedLoadout),
    selectedVehicle: isVehicleSelection(current.selectedVehicle) ? current.selectedVehicle : "auto",
    sfxVolume: sanitizeUnitVolume(current.sfxVolume, 1),
    musicVolume: sanitizeUnitVolume(current.musicVolume, 1),
    voiceVolume: sanitizeUnitVolume(current.voiceVolume, 1),
    subtitlesEnabled:
      typeof current.subtitlesEnabled === "boolean" ? current.subtitlesEnabled : true,
  };
}
