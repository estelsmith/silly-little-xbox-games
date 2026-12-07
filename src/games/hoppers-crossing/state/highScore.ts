const STORAGE_KEY = "silly-little-xbox-games:hoppers-crossing:records:v1";

export interface HoppersHighScoreRecord {
  readonly bestScore: number;
  readonly bestLevel: number;
}

function getSafeStorage(): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadHoppersHighScore(): HoppersHighScoreRecord {
  const storage = getSafeStorage();
  if (!storage) {
    return { bestScore: 0, bestLevel: 1 };
  }
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) {
      return { bestScore: 0, bestLevel: 1 };
    }
    const parsed = JSON.parse(raw) as Partial<HoppersHighScoreRecord>;
    const bestScore =
      typeof parsed.bestScore === "number" && Number.isFinite(parsed.bestScore)
        ? Math.max(0, Math.floor(parsed.bestScore))
        : 0;
    const bestLevel =
      typeof parsed.bestLevel === "number" && Number.isFinite(parsed.bestLevel)
        ? Math.max(1, Math.floor(parsed.bestLevel))
        : 1;
    return { bestScore, bestLevel };
  } catch {
    return { bestScore: 0, bestLevel: 1 };
  }
}

export function saveHoppersHighScore(score: number, level: number): HoppersHighScoreRecord {
  const existing = loadHoppersHighScore();
  const safeScore = Number.isFinite(score) ? Math.max(0, Math.floor(score)) : 0;
  const safeLevel = Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;
  const next: HoppersHighScoreRecord = {
    bestScore: Math.max(existing.bestScore, safeScore),
    bestLevel: Math.max(existing.bestLevel, safeLevel),
  };
  if (next.bestScore === existing.bestScore && next.bestLevel === existing.bestLevel) {
    return existing;
  }
  const storage = getSafeStorage();
  if (storage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota / privacy mode errors
    }
  }
  return next;
}
