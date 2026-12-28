import { TILE_SIZE, WALL_MARGIN_BOTTOM, WALL_MARGIN_TOP, WALL_MARGIN_X } from "./constants.ts";
import type { EnemyState, RectBox, RoomData } from "./types.ts";

const DEFAULT_GRID_CAPACITY = 32 * 20;

const CARDINAL_DC: readonly number[] = [0, 0, 1, -1];
const CARDINAL_DR: readonly number[] = [-1, 1, 0, 0];

const NEIGHBOR_DC: readonly number[] = [0, 0, 1, -1, 1, -1, 1, -1];
const NEIGHBOR_DR: readonly number[] = [-1, 1, 0, 0, -1, -1, 1, 1];

function isTileCenterBlocked(cx: number, cy: number, room: RoomData): boolean {
  if (
    cx < WALL_MARGIN_X ||
    cx > room.width - WALL_MARGIN_X ||
    cy < WALL_MARGIN_TOP ||
    cy > room.height - WALL_MARGIN_BOTTOM
  ) {
    return true;
  }
  const margin = 4;
  for (const box of room.voidBoxes) {
    if (
      cx >= box.x - margin &&
      cx <= box.x + box.w + margin &&
      cy >= box.y - margin &&
      cy <= box.y + box.h + margin
    ) {
      return true;
    }
  }
  for (const box of room.pillarBoxes) {
    if (
      cx >= box.x - margin &&
      cx <= box.x + box.w + margin &&
      cy >= box.y - margin &&
      cy <= box.y + box.h + margin
    ) {
      return true;
    }
  }
  for (const box of room.pitBoxes) {
    if (
      cx >= box.x - margin &&
      cx <= box.x + box.w + margin &&
      cy >= box.y - margin &&
      cy <= box.y + box.h + margin
    ) {
      return true;
    }
  }
  if (room.shopCounterBox) {
    const box = room.shopCounterBox;
    if (
      cx >= box.x - margin &&
      cx <= box.x + box.w + margin &&
      cy >= box.y - margin &&
      cy <= box.y + box.h + margin
    ) {
      return true;
    }
  }
  return false;
}

export class RoomFlowField {
  private blocked = new Uint8Array(DEFAULT_GRID_CAPACITY);
  private dist = new Int16Array(DEFAULT_GRID_CAPACITY);
  private queue = new Int16Array(DEFAULT_GRID_CAPACITY);

  private cachedRoomId = -1;
  private cachedRoomSeed = -1;
  private cachedCols = 0;
  private cachedRows = 0;
  private cachedTargetCol = -1;
  private cachedTargetRow = -1;

  public invalidate(): void {
    this.cachedRoomId = -1;
    this.cachedRoomSeed = -1;
    this.cachedTargetCol = -1;
    this.cachedTargetRow = -1;
  }

  private ensureCapacity(totalCells: number): void {
    if (totalCells <= this.blocked.length) {
      return;
    }
    this.blocked = new Uint8Array(totalCells);
    this.dist = new Int16Array(totalCells);
    this.queue = new Int16Array(totalCells);
  }

  private rebuildBlockedGrid(room: RoomData): void {
    const cols = room.cols;
    const rows = room.rows;
    const totalCells = cols * rows;
    this.ensureCapacity(totalCells);

    for (let r = 0; r < rows; r += 1) {
      const cy = (r + 0.5) * TILE_SIZE;
      const rowOffset = r * cols;
      for (let c = 0; c < cols; c += 1) {
        const cx = (c + 0.5) * TILE_SIZE;
        this.blocked[rowOffset + c] = isTileCenterBlocked(cx, cy, room) ? 1 : 0;
      }
    }

    this.cachedRoomId = room.id;
    this.cachedRoomSeed = room.seed;
    this.cachedCols = cols;
    this.cachedRows = rows;
    this.cachedTargetCol = -1;
    this.cachedTargetRow = -1;
  }

  private findNearestWalkableSeed(targetCol: number, targetRow: number): number {
    const cols = this.cachedCols;
    const rows = this.cachedRows;
    const directIdx = targetRow * cols + targetCol;
    if ((this.blocked[directIdx] ?? 1) === 0) {
      return directIdx;
    }

    for (let radius = 1; radius <= 4; radius += 1) {
      let bestIdx = -1;
      let bestDistSq = Number.POSITIVE_INFINITY;
      const minR = Math.max(0, targetRow - radius);
      const maxR = Math.min(rows - 1, targetRow + radius);
      const minC = Math.max(0, targetCol - radius);
      const maxC = Math.min(cols - 1, targetCol + radius);
      for (let r = minR; r <= maxR; r += 1) {
        const rowOffset = r * cols;
        for (let c = minC; c <= maxC; c += 1) {
          const idx = rowOffset + c;
          if ((this.blocked[idx] ?? 1) === 0) {
            const dc = c - targetCol;
            const dr = r - targetRow;
            const dSq = dc * dc + dr * dr;
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              bestIdx = idx;
            }
          }
        }
      }
      if (bestIdx >= 0) {
        return bestIdx;
      }
    }
    return -1;
  }

  public rebuild(room: RoomData, targetX: number, targetY: number): void {
    const roomChanged =
      room.id !== this.cachedRoomId ||
      room.seed !== this.cachedRoomSeed ||
      room.cols !== this.cachedCols ||
      room.rows !== this.cachedRows;

    if (roomChanged) {
      this.rebuildBlockedGrid(room);
    }

    const cols = this.cachedCols;
    const rows = this.cachedRows;
    if (cols <= 0 || rows <= 0) {
      return;
    }

    const targetCol = Math.max(0, Math.min(cols - 1, Math.floor(targetX / TILE_SIZE)));
    const targetRow = Math.max(0, Math.min(rows - 1, Math.floor(targetY / TILE_SIZE)));

    if (!roomChanged && targetCol === this.cachedTargetCol && targetRow === this.cachedTargetRow) {
      return;
    }

    this.cachedTargetCol = targetCol;
    this.cachedTargetRow = targetRow;

    const totalCells = cols * rows;
    this.dist.fill(-1, 0, totalCells);

    const seedIdx = this.findNearestWalkableSeed(targetCol, targetRow);
    if (seedIdx < 0) {
      return;
    }

    this.dist[seedIdx] = 0;
    this.queue[0] = seedIdx;
    let head = 0;
    let tail = 1;

    while (head < tail) {
      const curIdx = this.queue[head] ?? -1;
      head += 1;
      if (curIdx < 0) {
        break;
      }
      const curDist = this.dist[curIdx] ?? -1;
      const curCol = curIdx % cols;
      const curRow = (curIdx - curCol) / cols;

      for (let i = 0; i < 4; i += 1) {
        const nc = curCol + (CARDINAL_DC[i] ?? 0);
        const nr = curRow + (CARDINAL_DR[i] ?? 0);
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) {
          continue;
        }
        const nIdx = nr * cols + nc;
        if ((this.blocked[nIdx] ?? 1) !== 0 || (this.dist[nIdx] ?? -1) !== -1) {
          continue;
        }
        this.dist[nIdx] = curDist + 1;
        this.queue[tail] = nIdx;
        tail += 1;
      }
    }
  }

  public sampleDirection(x: number, y: number, out: { x: number; y: number }): boolean {
    const cols = this.cachedCols;
    const rows = this.cachedRows;
    if (cols <= 0 || rows <= 0) {
      out.x = 0;
      out.y = 0;
      return false;
    }

    const col = Math.max(0, Math.min(cols - 1, Math.floor(x / TILE_SIZE)));
    const row = Math.max(0, Math.min(rows - 1, Math.floor(y / TILE_SIZE)));
    const curIdx = row * cols + col;
    const curDist = this.dist[curIdx] ?? -1;

    if (curDist === 0) {
      out.x = 0;
      out.y = 0;
      return false;
    }

    let bestCol = -1;
    let bestRow = -1;
    let bestScore = curDist >= 0 ? curDist * 10 : Number.POSITIVE_INFINITY;

    for (let i = 0; i < 8; i += 1) {
      const dc = NEIGHBOR_DC[i] ?? 0;
      const dr = NEIGHBOR_DR[i] ?? 0;
      const nc = col + dc;
      const nr = row + dr;
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) {
        continue;
      }
      const nIdx = nr * cols + nc;
      const nDist = this.dist[nIdx] ?? -1;
      if (nDist < 0) {
        continue;
      }
      const isDiag = dc !== 0 && dr !== 0;
      if (isDiag) {
        // Prevent corner clipping against pillars, pits, or void cutouts
        const adjH = row * cols + nc;
        const adjV = nr * cols + col;
        if ((this.blocked[adjH] ?? 1) !== 0 || (this.blocked[adjV] ?? 1) !== 0) {
          continue;
        }
      }
      // Slight preference for diagonal shortcuts when they strictly improve BFS distance
      const score = nDist * 10 + (isDiag ? -2 : 0);
      if (score < bestScore) {
        bestScore = score;
        bestCol = nc;
        bestRow = nr;
      }
    }

    if (bestCol < 0 || bestRow < 0) {
      out.x = 0;
      out.y = 0;
      return false;
    }

    const goalX = (bestCol + 0.5) * TILE_SIZE;
    const goalY = (bestRow + 0.5) * TILE_SIZE;
    const dx = goalX - x;
    const dy = goalY - y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) {
      out.x = 0;
      out.y = 0;
      return false;
    }
    out.x = dx / len;
    out.y = dy / len;
    return true;
  }
}

function segmentIntersectsBox(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  box: RectBox,
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (x1 < box.x || x1 > box.x + box.w) {
      return false;
    }
  } else {
    const invDx = 1 / dx;
    let t1 = (box.x - x1) * invDx;
    let t2 = (box.x + box.w - x1) * invDx;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) {
      tMin = t1;
    }
    if (t2 < tMax) {
      tMax = t2;
    }
    if (tMin > tMax) {
      return false;
    }
  }

  if (Math.abs(dy) < 1e-8) {
    if (y1 < box.y || y1 > box.y + box.h) {
      return false;
    }
  } else {
    const invDy = 1 / dy;
    let t1 = (box.y - y1) * invDy;
    let t2 = (box.y + box.h - y1) * invDy;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) {
      tMin = t1;
    }
    if (t2 < tMax) {
      tMax = t2;
    }
    if (tMin > tMax) {
      return false;
    }
  }

  return tMax >= 0 && tMin <= 1;
}

export function hasLineOfSight(
  room: RoomData,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): boolean {
  for (const box of room.pillarBoxes) {
    if (segmentIntersectsBox(x1, y1, x2, y2, box)) {
      return false;
    }
  }
  for (const box of room.voidBoxes) {
    if (segmentIntersectsBox(x1, y1, x2, y2, box)) {
      return false;
    }
  }
  return true;
}

export function computeEnemySeparation(
  enemies: readonly EnemyState[],
  selfIndex: number,
  out: { x: number; y: number },
): void {
  out.x = 0;
  out.y = 0;
  const self = enemies[selfIndex];
  if (!self || !self.alive) {
    return;
  }

  let accX = 0;
  let accY = 0;

  for (let i = 0; i < enemies.length; i += 1) {
    if (i === selfIndex) {
      continue;
    }
    const other = enemies[i];
    if (!other || !other.alive || other.airborneSec > 0) {
      continue;
    }
    const minDist = self.radius + other.radius + 10;
    const dx = self.x - other.x;
    const dy = self.y - other.y;
    const distSq = dx * dx + dy * dy;
    if (distSq >= minDist * minDist) {
      continue;
    }
    if (distSq < 1e-4) {
      const angle = (selfIndex * 1.6180339 + i * 2.39996) % (Math.PI * 2);
      accX += Math.cos(angle);
      accY += Math.sin(angle);
    } else {
      const dist = Math.sqrt(distSq);
      const strength = (minDist - dist) / minDist;
      accX += (dx / dist) * strength;
      accY += (dy / dist) * strength;
    }
  }

  const mag = Math.hypot(accX, accY);
  if (mag > 1.5) {
    const scale = 1.5 / mag;
    out.x = accX * scale;
    out.y = accY * scale;
  } else {
    out.x = accX;
    out.y = accY;
  }
}
