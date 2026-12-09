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

function splitWordToWidth(
  word: string,
  maxWidth: number,
  measureWidth: (value: string) => number,
): { readonly head: string; readonly remainder: string } {
  let end = 1;
  while (end < word.length && measureWidth(word.slice(0, end + 1)) <= maxWidth) {
    end += 1;
  }
  return {
    head: word.slice(0, end),
    remainder: word.slice(end),
  };
}

function fitWithEllipsis(
  value: string,
  maxWidth: number,
  measureWidth: (value: string) => number,
): string {
  const ellipsis = "...";
  const trimmed = value.trimEnd();
  if (measureWidth(`${trimmed}${ellipsis}`) <= maxWidth) {
    return `${trimmed}${ellipsis}`;
  }

  // Prefer dropping whole trailing words before cutting mid-word
  let wordTrimmed = trimmed;
  while (wordTrimmed.includes(" ")) {
    wordTrimmed = wordTrimmed.slice(0, wordTrimmed.lastIndexOf(" ")).trimEnd();
    if (wordTrimmed.length > 0 && measureWidth(`${wordTrimmed}${ellipsis}`) <= maxWidth) {
      return `${wordTrimmed}${ellipsis}`;
    }
  }

  // Fall back to character-level trim for a single long word
  let end = trimmed.length;
  while (end > 1 && measureWidth(`${trimmed.slice(0, end).trimEnd()}${ellipsis}`) > maxWidth) {
    end -= 1;
  }
  const head = trimmed.slice(0, end).trimEnd();
  return head.length > 0 ? `${head}${ellipsis}` : ellipsis;
}

export function wrapDescription(
  text: string,
  maxWidth = 42,
  maxLines = 3,
  measureWidth: (value: string) => number = (value) => value.length,
): string {
  const safeMaxLines = Math.max(1, Math.floor(maxLines));
  const safeMaxWidth = Math.max(4, maxWidth);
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
    if (measureWidth(candidate) <= safeMaxWidth) {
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
      if (measureWidth(word) <= safeMaxWidth) {
        current = word;
      } else if (lines.length === safeMaxLines - 1) {
        lines.push(word);
        current = "";
        truncated = true;
        break;
      } else {
        const { head, remainder } = splitWordToWidth(word, safeMaxWidth, measureWidth);
        lines.push(head);
        current = "";
        if (remainder.length > 0) {
          words.splice(i + 1, 0, remainder);
        }
      }
    } else {
      const { head, remainder } = splitWordToWidth(word, safeMaxWidth, measureWidth);
      lines.push(head);
      current = "";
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
    lines[lastIndex] = fitWithEllipsis(last, safeMaxWidth, measureWidth);
  }

  return lines.join("\n");
}
