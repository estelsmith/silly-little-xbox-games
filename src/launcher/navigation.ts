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

export function wrapDescription(text: string, maxCharsPerLine = 42, maxLines = 2): string {
  const safeMaxLines = Math.max(1, Math.floor(maxLines));
  const safeMaxChars = Math.max(4, Math.floor(maxCharsPerLine));
  const normalized = text.trim().replace(/\s+/g, " ");
  if (normalized.length === 0) {
    return "";
  }

  const words = normalized.split(" ");
  const lines: string[] = [];
  let current = "";
  let truncated = false;

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    if (!word) {
      continue;
    }

    const candidate = current.length === 0 ? word : `${current} ${word}`;
    if (candidate.length <= safeMaxChars) {
      current = candidate;
      continue;
    }

    if (lines.length === safeMaxLines - 1) {
      // On the final allowed line: truncate and stop.
      const base = current.length > 0 ? current : word;
      lines.push(base);
      current = "";
      truncated = true;
      break;
    }

    if (current.length > 0) {
      lines.push(current);
      if (word.length <= safeMaxChars) {
        current = word;
      } else if (lines.length === safeMaxLines - 1) {
        lines.push(word);
        current = "";
        truncated = true;
        break;
      } else {
        lines.push(word.slice(0, safeMaxChars));
        current = "";
        const remainder = word.slice(safeMaxChars);
        if (remainder.length > 0) {
          words.splice(i + 1, 0, remainder);
        }
      }
    } else {
      lines.push(word.slice(0, safeMaxChars));
      current = "";
      const remainder = word.slice(safeMaxChars);
      if (remainder.length > 0) {
        words.splice(i + 1, 0, remainder);
      }
    }
  }

  if (current.length > 0 && lines.length < safeMaxLines) {
    lines.push(current);
  }

  if (truncated && lines.length > 0) {
    const lastIndex = lines.length - 1;
    const last = lines[lastIndex] ?? "";
    lines[lastIndex] =
      last.length > safeMaxChars - 3
        ? `${last.slice(0, safeMaxChars - 3).trimEnd()}...`
        : `${last}...`;
  }

  return lines.join("\n");
}
