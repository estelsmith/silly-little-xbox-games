import type { AnchorMode, ResolvedChromaKeyConfig } from "./manifest.ts";

export interface RgbColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface PixelBounds {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface CellQualityAuditOptions {
  readonly expectTransparency: boolean;
  readonly allowEdgeBleed: boolean;
  readonly frameLabel: string;
}

export interface CellQualityMetrics {
  readonly transparentRatio: number;
  readonly opaqueRatio: number;
  readonly clippedSides: readonly string[];
  readonly errors: readonly string[];
}

export function parseHexRgb(hex: string): RgbColor {
  const normalized = hex.startsWith("#") ? hex.slice(1) : hex;
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) {
    throw new Error(`Invalid hex RGB color: "${hex}"`);
  }
  return {
    r: Number.parseInt(normalized.slice(0, 2), 16),
    g: Number.parseInt(normalized.slice(2, 4), 16),
    b: Number.parseInt(normalized.slice(4, 6), 16),
  };
}

function rgbDistance(r: number, g: number, b: number, key: RgbColor): number {
  const dr = r - key.r;
  const dg = g - key.g;
  const db = b - key.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

export function detectCornerChromaKey(
  rgba: Uint8Array,
  width: number,
  height: number,
): RgbColor | null {
  const patch = Math.max(1, Math.min(4, Math.floor(Math.min(width, height) / 8)));
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];

  const corners: readonly [number, number][] = [
    [0, 0],
    [Math.max(0, width - patch), 0],
    [0, Math.max(0, height - patch)],
    [Math.max(0, width - patch), Math.max(0, height - patch)],
  ];

  for (const [startX, startY] of corners) {
    for (let dy = 0; dy < patch; dy += 1) {
      const y = Math.min(height - 1, startY + dy);
      for (let dx = 0; dx < patch; dx += 1) {
        const x = Math.min(width - 1, startX + dx);
        const offset = (y * width + x) * 4;
        if ((rgba[offset + 3] ?? 0) < 16) {
          continue;
        }
        rs.push(rgba[offset] ?? 0);
        gs.push(rgba[offset + 1] ?? 0);
        bs.push(rgba[offset + 2] ?? 0);
      }
    }
  }

  if (rs.length === 0) {
    return null;
  }

  return {
    r: median(rs),
    g: median(gs),
    b: median(bs),
  };
}

function clearSmallOpaqueIslands(
  rgba: Uint8Array,
  width: number,
  height: number,
  minIslandPixels: number,
  visited: Uint8Array,
  queue: Int32Array,
): void {
  if (minIslandPixels <= 1) {
    return;
  }
  const pixelCount = width * height;
  visited.fill(0);
  const component = new Int32Array(pixelCount);

  for (let start = 0; start < pixelCount; start += 1) {
    if (visited[start] === 1) continue;
    if ((rgba[start * 4 + 3] ?? 0) < 16) continue;

    let head = 0;
    let tail = 0;
    let compSize = 0;
    queue[tail] = start;
    tail += 1;
    visited[start] = 1;

    while (head < tail) {
      const idx = queue[head] ?? 0;
      head += 1;
      component[compSize] = idx;
      compSize += 1;

      const x = idx % width;
      const y = Math.floor(idx / width);

      if (x > 0) {
        const next = idx - 1;
        if (visited[next] !== 1 && (rgba[next * 4 + 3] ?? 0) >= 16) {
          visited[next] = 1;
          queue[tail] = next;
          tail += 1;
        }
      }
      if (x + 1 < width) {
        const next = idx + 1;
        if (visited[next] !== 1 && (rgba[next * 4 + 3] ?? 0) >= 16) {
          visited[next] = 1;
          queue[tail] = next;
          tail += 1;
        }
      }
      if (y > 0) {
        const next = idx - width;
        if (visited[next] !== 1 && (rgba[next * 4 + 3] ?? 0) >= 16) {
          visited[next] = 1;
          queue[tail] = next;
          tail += 1;
        }
      }
      if (y + 1 < height) {
        const next = idx + width;
        if (visited[next] !== 1 && (rgba[next * 4 + 3] ?? 0) >= 16) {
          visited[next] = 1;
          queue[tail] = next;
          tail += 1;
        }
      }
    }

    if (compSize < minIslandPixels) {
      for (let i = 0; i < compSize; i += 1) {
        const offset = (component[i] ?? 0) * 4;
        rgba[offset] = 0;
        rgba[offset + 1] = 0;
        rgba[offset + 2] = 0;
        rgba[offset + 3] = 0;
      }
    }
  }
}

function computeKeySpillAmount(r: number, g: number, b: number, key: RgbColor): number {
  const maxKey = Math.max(key.r, key.g, key.b);
  const minKey = Math.min(key.r, key.g, key.b);
  if (maxKey - minKey < 60) {
    return 0;
  }
  // Magenta-family key (high R & B, low G): spill is excess of min(R, B) above G
  if (key.r > key.g + 60 && key.b > key.g + 60) {
    return Math.max(0, Math.min(r, b) - g) / 255;
  }
  // Green-family key (high G, low R & B): spill is excess of G above max(R, B)
  if (key.g > key.r + 60 && key.g > key.b + 60) {
    return Math.max(0, g - Math.max(r, b)) / 255;
  }
  // Cyan-family key (high G & B, low R): spill is excess of min(G, B) above R
  if (key.g > key.r + 60 && key.b > key.r + 60) {
    return Math.max(0, Math.min(g, b) - r) / 255;
  }
  // Blue-family key (high B, low R & G)
  if (key.b > key.r + 60 && key.b > key.g + 60) {
    return Math.max(0, b - Math.max(r, g)) / 255;
  }
  return 0;
}

export function removeChromaKey(
  sourceRgba: Uint8Array,
  width: number,
  height: number,
  config: ResolvedChromaKeyConfig,
): Uint8Array {
  const out = new Uint8Array(sourceRgba);
  if (config.color === "none" || width <= 0 || height <= 0) {
    return out;
  }

  const keyRgb =
    config.color === "auto-corner"
      ? detectCornerChromaKey(out, width, height)
      : parseHexRgb(config.color);
  if (keyRgb === null) {
    return out;
  }

  const pixelCount = width * height;
  const maxDist = config.tolerance + config.feather;
  const visited = new Uint8Array(pixelCount);
  const isBgRegion = new Uint8Array(pixelCount);
  const queue = new Int32Array(pixelCount);

  let head = 0;
  let tail = 0;

  const tryEnqueue = (idx: number, threshold: number): void => {
    if (visited[idx] === 1) return;
    const offset = idx * 4;
    const alpha = out[offset + 3] ?? 0;
    const dist = rgbDistance(out[offset] ?? 0, out[offset + 1] ?? 0, out[offset + 2] ?? 0, keyRgb);
    if (alpha === 0 || dist <= threshold) {
      visited[idx] = 1;
      isBgRegion[idx] = 1;
      queue[tail] = idx;
      tail += 1;
    }
  };

  // Seed 4-connected BFS from all four image edges so exterior backdrop is always removed
  for (let x = 0; x < width; x += 1) {
    tryEnqueue(x, maxDist);
    tryEnqueue((height - 1) * width + x, maxDist);
  }
  for (let y = 1; y < height - 1; y += 1) {
    tryEnqueue(y * width, maxDist);
    tryEnqueue(y * width + (width - 1), maxDist);
  }

  // Optional strict interior pure-key seed (handles enclosed gaps between arms/legs)
  if (config.removeInteriorKey) {
    const strictInteriorThreshold = Math.max(8, config.tolerance * 0.65);
    for (let idx = 0; idx < pixelCount; idx += 1) {
      if (visited[idx] === 1) continue;
      const offset = idx * 4;
      if ((out[offset + 3] ?? 0) === 0) continue;
      const dist = rgbDistance(
        out[offset] ?? 0,
        out[offset + 1] ?? 0,
        out[offset + 2] ?? 0,
        keyRgb,
      );
      if (dist <= strictInteriorThreshold) {
        visited[idx] = 1;
        isBgRegion[idx] = 1;
        queue[tail] = idx;
        tail += 1;
      }
    }
  }

  while (head < tail) {
    const idx = queue[head] ?? 0;
    head += 1;
    const x = idx % width;
    const y = Math.floor(idx / width);
    if (x > 0) tryEnqueue(idx - 1, maxDist);
    if (x + 1 < width) tryEnqueue(idx + 1, maxDist);
    if (y > 0) tryEnqueue(idx - width, maxDist);
    if (y + 1 < height) tryEnqueue(idx + width, maxDist);
  }

  // Apply crisp alpha cutoff + smooth anti-aliased feathering
  for (let idx = 0; idx < pixelCount; idx += 1) {
    if (isBgRegion[idx] !== 1) continue;
    const offset = idx * 4;
    const origAlpha = out[offset + 3] ?? 0;
    if (origAlpha === 0) continue;
    const dist = rgbDistance(out[offset] ?? 0, out[offset + 1] ?? 0, out[offset + 2] ?? 0, keyRgb);
    if (dist <= config.tolerance || config.feather <= 0) {
      out[offset] = 0;
      out[offset + 1] = 0;
      out[offset + 2] = 0;
      out[offset + 3] = 0;
    } else {
      const t = Math.max(0, Math.min(1, (dist - config.tolerance) / config.feather));
      const nextAlpha = Math.round(origAlpha * t * t);
      out[offset + 3] = nextAlpha;
      if (nextAlpha === 0) {
        out[offset] = 0;
        out[offset + 1] = 0;
        out[offset + 2] = 0;
      }
    }
  }

  // Edge despill: blend boundary pixels contaminated by key color toward clean opaque neighbors
  if (config.despill > 0) {
    const snapshot = new Uint8Array(out);
    const despillRadiusDist = config.tolerance + config.feather * 2.4;

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const idx = y * width + x;
        const offset = idx * 4;
        const alpha = snapshot[offset + 3] ?? 0;
        if (alpha === 0) continue;

        let touchesTransparent = alpha < 255;
        if (!touchesTransparent) {
          for (let dy = -1; dy <= 1 && !touchesTransparent; dy += 1) {
            const ny = y + dy;
            if (ny < 0 || ny >= height) continue;
            for (let dx = -1; dx <= 1; dx += 1) {
              const nx = x + dx;
              if (nx < 0 || nx >= width || (dx === 0 && dy === 0)) continue;
              if ((snapshot[(ny * width + nx) * 4 + 3] ?? 0) < 200) {
                touchesTransparent = true;
                break;
              }
            }
          }
        }
        if (!touchesTransparent) continue;

        const r = snapshot[offset] ?? 0;
        const g = snapshot[offset + 1] ?? 0;
        const b = snapshot[offset + 2] ?? 0;
        const dist = rgbDistance(r, g, b, keyRgb);
        const hueSpill = computeKeySpillAmount(r, g, b, keyRgb);
        if (dist > despillRadiusDist && hueSpill <= 0.04 && alpha === 255) continue;

        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let weightSum = 0;

        for (let dy = -2; dy <= 2; dy += 1) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -2; dx <= 2; dx += 1) {
            const nx = x + dx;
            if (nx < 0 || nx >= width || (dx === 0 && dy === 0)) continue;
            const nOffset = (ny * width + nx) * 4;
            const nAlpha = snapshot[nOffset + 3] ?? 0;
            if (nAlpha < 245) continue;
            const nr = snapshot[nOffset] ?? 0;
            const ng = snapshot[nOffset + 1] ?? 0;
            const nb = snapshot[nOffset + 2] ?? 0;
            const nDist = rgbDistance(nr, ng, nb, keyRgb);
            const nSpill = computeKeySpillAmount(nr, ng, nb, keyRgb);
            if (nDist < maxDist * 1.1 || nSpill > 0.06) continue;
            const w = 1 / (Math.abs(dx) + Math.abs(dy));
            sumR += nr * w;
            sumG += ng * w;
            sumB += nb * w;
            weightSum += w;
          }
        }

        if (weightSum > 0) {
          const avgR = sumR / weightSum;
          const avgG = sumG / weightSum;
          const avgB = sumB / weightSum;
          const closeness = Math.max(0, Math.min(1, 1 - dist / Math.max(1, despillRadiusDist)));
          const spillFactor = Math.min(1, hueSpill * 4.5);
          const blend = Math.min(
            1,
            config.despill * Math.max(closeness, spillFactor, alpha < 255 ? 0.8 : 0),
          );
          out[offset] = Math.round(r * (1 - blend) + avgR * blend);
          out[offset + 1] = Math.round(g * (1 - blend) + avgG * blend);
          out[offset + 2] = Math.round(b * (1 - blend) + avgB * blend);
        }
      }
    }
  }

  clearSmallOpaqueIslands(out, width, height, config.minIslandPixels, visited, queue);

  // Zero RGB channels on all fully transparent pixels to improve compression and prevent chroma fringes
  for (let idx = 0; idx < pixelCount; idx += 1) {
    const offset = idx * 4;
    if ((out[offset + 3] ?? 0) === 0) {
      out[offset] = 0;
      out[offset + 1] = 0;
      out[offset + 2] = 0;
    }
  }

  return out;
}

export function computeOpaqueBounds(
  rgba: Uint8Array,
  width: number,
  height: number,
  alphaThreshold = 16,
): PixelBounds | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x += 1) {
      const alpha = rgba[(rowOffset + x) * 4 + 3] ?? 0;
      if (alpha >= alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return null;
  }

  return {
    left: minX,
    top: minY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

export function cropRgbaRegion(rgba: Uint8Array, width: number, bounds: PixelBounds): Uint8Array {
  const cropped = new Uint8Array(bounds.width * bounds.height * 4);
  for (let y = 0; y < bounds.height; y += 1) {
    const srcStart = ((bounds.top + y) * width + bounds.left) * 4;
    const dstStart = y * bounds.width * 4;
    cropped.set(rgba.subarray(srcStart, srcStart + bounds.width * 4), dstStart);
  }
  return cropped;
}

export function computeAnchorPlacement(
  cellWidth: number,
  cellHeight: number,
  spriteWidth: number,
  spriteHeight: number,
  padding: number,
  anchor: AnchorMode,
  offset: readonly [number, number],
): { readonly x: number; readonly y: number } {
  const x = Math.round((cellWidth - spriteWidth) / 2) + offset[0];
  let y: number;
  switch (anchor) {
    case "bottom-center":
      y = cellHeight - padding - spriteHeight + offset[1];
      break;
    case "top-center":
      y = padding + offset[1];
      break;
    case "center":
      y = Math.round((cellHeight - spriteHeight) / 2) + offset[1];
      break;
  }
  return { x, y };
}

export function blitIntoCell(
  spriteRgba: Uint8Array,
  spriteWidth: number,
  spriteHeight: number,
  cellWidth: number,
  cellHeight: number,
  destX: number,
  destY: number,
): Uint8Array {
  const cell = new Uint8Array(cellWidth * cellHeight * 4);
  for (let sy = 0; sy < spriteHeight; sy += 1) {
    const dy = destY + sy;
    if (dy < 0 || dy >= cellHeight) continue;
    for (let sx = 0; sx < spriteWidth; sx += 1) {
      const dx = destX + sx;
      if (dx < 0 || dx >= cellWidth) continue;
      const srcIdx = (sy * spriteWidth + sx) * 4;
      const dstIdx = (dy * cellWidth + dx) * 4;
      cell[dstIdx] = spriteRgba[srcIdx] ?? 0;
      cell[dstIdx + 1] = spriteRgba[srcIdx + 1] ?? 0;
      cell[dstIdx + 2] = spriteRgba[srcIdx + 2] ?? 0;
      cell[dstIdx + 3] = spriteRgba[srcIdx + 3] ?? 0;
    }
  }
  return cell;
}

export function auditCellQuality(
  rgba: Uint8Array,
  width: number,
  height: number,
  options: CellQualityAuditOptions,
): CellQualityMetrics {
  const totalPixels = Math.max(1, width * height);
  let transparentCount = 0;
  let opaqueCount = 0;

  for (let i = 0; i < totalPixels; i += 1) {
    const alpha = rgba[i * 4 + 3] ?? 0;
    if (alpha < 16) transparentCount += 1;
    if (alpha >= 128) opaqueCount += 1;
  }

  const transparentRatio = transparentCount / totalPixels;
  const opaqueRatio = opaqueCount / totalPixels;
  const errors: string[] = [];

  if (options.expectTransparency && transparentCount === 0) {
    errors.push(
      `${options.frameLabel} has 0% transparent pixels — chroma-key removal did not strip the background`,
    );
  }
  if (opaqueRatio < 0.015) {
    errors.push(
      `${options.frameLabel} has only ${(opaqueRatio * 100).toFixed(2)}% opaque pixels — chroma-key tolerance may be eating the sprite`,
    );
  }

  const clippedSides: string[] = [];
  if (!options.allowEdgeBleed) {
    let topClip = false;
    let bottomClip = false;
    let leftClip = false;
    let rightClip = false;

    for (let x = 0; x < width; x += 1) {
      if ((rgba[x * 4 + 3] ?? 0) >= 128) topClip = true;
      if ((rgba[((height - 1) * width + x) * 4 + 3] ?? 0) >= 128) bottomClip = true;
    }
    for (let y = 0; y < height; y += 1) {
      if ((rgba[y * width * 4 + 3] ?? 0) >= 128) leftClip = true;
      if ((rgba[(y * width + (width - 1)) * 4 + 3] ?? 0) >= 128) rightClip = true;
    }

    if (topClip) clippedSides.push("top");
    if (bottomClip) clippedSides.push("bottom");
    if (leftClip) clippedSides.push("left");
    if (rightClip) clippedSides.push("right");

    if (clippedSides.length > 0) {
      errors.push(
        `${options.frameLabel} has opaque pixels touching cell border (${clippedSides.join(", ")}) — increase padding or adjust scaleOverride/offset`,
      );
    }
  }

  return {
    transparentRatio,
    opaqueRatio,
    clippedSides,
    errors,
  };
}

export function renderContactSheetOverlay(
  sheetRgba: Uint8Array,
  sheetWidth: number,
  sheetHeight: number,
  cellWidth: number,
  cellHeight: number,
  columns: number,
  frameCount: number,
  padding: number,
  anchor: AnchorMode,
): Uint8Array {
  const out = new Uint8Array(sheetWidth * sheetHeight * 4);
  const checkerSize = 8;

  // Composite sprite sheet over checkerboard
  for (let y = 0; y < sheetHeight; y += 1) {
    for (let x = 0; x < sheetWidth; x += 1) {
      const light = (Math.floor(x / checkerSize) + Math.floor(y / checkerSize)) % 2 === 0;
      const bg = light ? 210 : 165;
      const idx = (y * sheetWidth + x) * 4;
      const sr = sheetRgba[idx] ?? 0;
      const sg = sheetRgba[idx + 1] ?? 0;
      const sb = sheetRgba[idx + 2] ?? 0;
      const sa = (sheetRgba[idx + 3] ?? 0) / 255;

      out[idx] = Math.round(sr * sa + bg * (1 - sa));
      out[idx + 1] = Math.round(sg * sa + bg * (1 - sa));
      out[idx + 2] = Math.round(sb * sa + bg * (1 - sa));
      out[idx + 3] = 255;
    }
  }

  const plot = (x: number, y: number, r: number, g: number, b: number): void => {
    if (x < 0 || x >= sheetWidth || y < 0 || y >= sheetHeight) return;
    const idx = (y * sheetWidth + x) * 4;
    out[idx] = r;
    out[idx + 1] = g;
    out[idx + 2] = b;
    out[idx + 3] = 255;
  };

  for (let f = 0; f < frameCount; f += 1) {
    const col = f % columns;
    const row = Math.floor(f / columns);
    const ox = col * cellWidth;
    const oy = row * cellHeight;

    // Cyan cell border
    for (let x = 0; x < cellWidth; x += 1) {
      plot(ox + x, oy, 14, 165, 233);
      plot(ox + x, oy + cellHeight - 1, 14, 165, 233);
    }
    for (let y = 0; y < cellHeight; y += 1) {
      plot(ox, oy + y, 14, 165, 233);
      plot(ox + cellWidth - 1, oy + y, 14, 165, 233);
    }

    // Red anchor crosshair
    const ax = ox + Math.round(cellWidth / 2);
    const ay =
      anchor === "bottom-center"
        ? oy + cellHeight - padding - 1
        : anchor === "top-center"
          ? oy + padding
          : oy + Math.round(cellHeight / 2);
    for (let d = -5; d <= 5; d += 1) {
      plot(ax + d, ay, 239, 68, 68);
      plot(ax, ay + d, 239, 68, 68);
    }
  }

  return out;
}
