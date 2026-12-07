const STORAGE_KEY = "silly-little-xbox-games:highway-interceptor:records:v1";

export interface HighwayHighScoreRecord {
  readonly bestScore: number;
  readonly bestDistanceMeters: number;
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

export function loadHighwayHighScore(): HighwayHighScoreRecord {
  const storage = getSafeStorage();
  if (!storage) {
    return { bestScore: 0, bestDistanceMeters: 0 };
  }
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) {
      return { bestScore: 0, bestDistanceMeters: 0 };
    }
    const parsed = JSON.parse(raw) as Partial<HighwayHighScoreRecord>;
    const bestScore =
      typeof parsed.bestScore === "number" && Number.isFinite(parsed.bestScore)
        ? Math.max(0, Math.floor(parsed.bestScore))
        : 0;
    const bestDistanceMeters =
      typeof parsed.bestDistanceMeters === "number" && Number.isFinite(parsed.bestDistanceMeters)
        ? Math.max(0, Math.floor(parsed.bestDistanceMeters))
        : 0;
    return { bestScore, bestDistanceMeters };
  } catch {
    return { bestScore: 0, bestDistanceMeters: 0 };
  }
}

export function saveHighwayHighScore(
  score: number,
  distanceMeters: number,
): HighwayHighScoreRecord {
  const existing = loadHighwayHighScore();
  const next: HighwayHighScoreRecord = {
    bestScore: Math.max(existing.bestScore, Math.max(0, Math.floor(score))),
    bestDistanceMeters: Math.max(
      existing.bestDistanceMeters,
      Math.max(0, Math.floor(distanceMeters)),
    ),
  };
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
