const STORAGE_KEY = "silly-little-xbox-games:riff-and-reload:records:v1";

export interface HighScoreRecord {
  readonly bestScore: number;
  readonly bestWave: number;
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

export function loadHighScoreRecord(): HighScoreRecord {
  const storage = getSafeStorage();
  if (!storage) {
    return { bestScore: 0, bestWave: 0 };
  }
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) {
      return { bestScore: 0, bestWave: 0 };
    }
    const parsed = JSON.parse(raw) as Partial<HighScoreRecord>;
    const bestScore =
      typeof parsed.bestScore === "number" && Number.isFinite(parsed.bestScore)
        ? Math.max(0, Math.floor(parsed.bestScore))
        : 0;
    const bestWave =
      typeof parsed.bestWave === "number" && Number.isFinite(parsed.bestWave)
        ? Math.max(0, Math.floor(parsed.bestWave))
        : 0;
    return { bestScore, bestWave };
  } catch {
    return { bestScore: 0, bestWave: 0 };
  }
}

export function saveHighScoreRecord(score: number, wave: number): HighScoreRecord {
  const existing = loadHighScoreRecord();
  const next: HighScoreRecord = {
    bestScore: Math.max(existing.bestScore, Math.max(0, Math.floor(score))),
    bestWave: Math.max(existing.bestWave, Math.max(0, Math.floor(wave))),
  };
  const storage = getSafeStorage();
  if (storage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota or privacy mode errors
    }
  }
  return next;
}
