import type { GameModule } from "../shared/types.ts";

export type NavigationDirection = "up" | "down" | "left" | "right";

export function moveSelection(
  currentIndex: number,
  itemCount: number,
  columns: number,
  direction: NavigationDirection,
): number {
  if (itemCount <= 0) {
    return -1;
  }

  const safeColumns = Math.max(1, columns);
  const clampedCurrent = Math.max(0, Math.min(itemCount - 1, currentIndex));

  switch (direction) {
    case "left":
      return (clampedCurrent - 1 + itemCount) % itemCount;
    case "right":
      return (clampedCurrent + 1) % itemCount;
    case "up": {
      const target = clampedCurrent - safeColumns;
      return target >= 0 ? target : clampedCurrent;
    }
    case "down": {
      const target = clampedCurrent + safeColumns;
      return target < itemCount ? target : clampedCurrent;
    }
  }
}

export function validateGameRegistry(games: readonly GameModule[]): void {
  const seenIds = new Set<string>();
  for (const game of games) {
    if (game.id.trim().length === 0) {
      throw new Error("Game registry contains a game with an empty id.");
    }
    if (seenIds.has(game.id)) {
      throw new Error(`Duplicate game id in registry: "${game.id}".`);
    }
    if (game.title.trim().length === 0) {
      throw new Error(`Game "${game.id}" must have a non-empty title.`);
    }
    seenIds.add(game.id);
  }
}
