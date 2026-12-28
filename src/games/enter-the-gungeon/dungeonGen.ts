import {
  ACTIVE_ITEMS,
  CHAMBERS,
  GUNS,
  NPCS,
  PASSIVES,
  pickChestRarity,
  pickLootActive,
  pickLootGun,
  pickLootPassive,
} from "./catalog.ts";
import {
  BOSS_ROOM_COLS,
  BOSS_ROOM_ROWS,
  BREAKABLE_HP,
  CHAMBER_NAMES,
  CHEST_BREAK_HP,
  CHEST_FUSE_DURATION_SEC,
  PILOT_SHOP_DISCOUNT,
  STANDARD_ROOM_COLS,
  STANDARD_ROOM_ROWS,
  TABLE_HALF_H_HORIZ,
  TABLE_HALF_H_VERT,
  TABLE_HALF_W_HORIZ,
  TABLE_HALF_W_VERT,
  TABLE_MAX_HP,
  TILE_SIZE,
  WALL_MARGIN_BOTTOM,
  WALL_MARGIN_TOP,
  WALL_MARGIN_X,
} from "./constants.ts";
import type {
  ActiveItemId,
  BossEncounterId,
  BreakableKind,
  BreakableState,
  ChamberFloor,
  ChamberNumber,
  ChestRarity,
  ChestState,
  Direction,
  DoorConnection,
  GunId,
  NpcKind,
  NpcState,
  PassiveId,
  PickupState,
  RectBox,
  RoomData,
  RoomKind,
  RoomShape,
  SecretWallState,
  ShopItemState,
  ShrineKind,
  ShrineState,
  TableState,
  TileRect,
} from "./types.ts";

const CHAMBER_SHOP_PRICE_SCALE: Readonly<Record<ChamberNumber, number>> = {
  1: 1.0,
  2: 1.2,
  3: 1.35,
  4: 1.5,
  5: 1.65,
};

const SECRET_WALL_HP = 30;
const SHOP_ITEM_HALF_SPAN = 150;
const CURSULA_DISCOUNT = 0.65;
const MIMIC_CHANCE = 0.14;
const CHEST_FUSE_CHANCE = 0.12;
const ITEM_CHEST_ACTIVE_CHANCE = 0.3;
const COMBAT_TEMPLATE_COUNT = 12;

const SHRINE_KINDS: readonly ShrineKind[] = ["dice", "angel", "cleanse"];
const NPC_KINDS: readonly NpcKind[] = ["sell-creep", "cursula"];

export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function oppositeDirection(dir: Direction): Direction {
  switch (dir) {
    case "north":
      return "south";
    case "south":
      return "north";
    case "east":
      return "west";
    case "west":
      return "east";
  }
}

export function getRoomDoorPosition(
  room: Pick<RoomData, "width" | "height">,
  dir: Direction,
): { readonly x: number; readonly y: number } {
  const cx = room.width * 0.5;
  const cy = (WALL_MARGIN_TOP + (room.height - WALL_MARGIN_BOTTOM)) * 0.5;
  switch (dir) {
    case "north":
      return { x: cx, y: WALL_MARGIN_TOP };
    case "south":
      return { x: cx, y: room.height - WALL_MARGIN_BOTTOM };
    case "west":
      return { x: WALL_MARGIN_X, y: cy };
    case "east":
      return { x: room.width - WALL_MARGIN_X, y: cy };
  }
}

export function getRoomSpawnAfterDoor(
  room: Pick<RoomData, "width" | "height">,
  enteredDoorDir: Direction,
): { readonly x: number; readonly y: number } {
  const cx = room.width * 0.5;
  const cy = (WALL_MARGIN_TOP + (room.height - WALL_MARGIN_BOTTOM)) * 0.5;
  const inset = 54;
  switch (enteredDoorDir) {
    case "north":
      return { x: cx, y: WALL_MARGIN_TOP + inset };
    case "south":
      return { x: cx, y: room.height - WALL_MARGIN_BOTTOM - inset };
    case "west":
      return { x: WALL_MARGIN_X + inset, y: cy };
    case "east":
      return { x: room.width - WALL_MARGIN_X - inset, y: cy };
  }
}

export function getRoomElevatorPosition(room: Pick<RoomData, "width">): {
  readonly x: number;
  readonly y: number;
} {
  return {
    x: room.width * 0.5,
    y: WALL_MARGIN_TOP + 68,
  };
}

function getHeartDispenserCoords(kind: RoomKind): { readonly x: number; readonly y: number } {
  return {
    x: TILE_SIZE + 88,
    y: kind === "boss" ? TILE_SIZE * 1.5 + 76 : TILE_SIZE * 1.5 + 84,
  };
}

function getTeleporterCoords(
  kind: RoomKind,
  width: number,
  height: number,
): { readonly x: number; readonly y: number } {
  return kind === "entry"
    ? { x: width * 0.5, y: height * 0.5 }
    : { x: TILE_SIZE * 2.3, y: TILE_SIZE * 2.4 };
}

function getShopCounterBox(room: Pick<RoomData, "width">): RectBox {
  // L-shaped Bello counter footprint anchored cleanly clear of north door spawn and Heart Dispenser
  const counterW = TILE_SIZE * 7.0;
  const counterH = TILE_SIZE * 1.1;
  return {
    x: room.width * 0.5 - counterW * 0.5,
    y: TILE_SIZE * 3.3,
    w: counterW,
    h: counterH,
  };
}

export function clampToRoomInterior(
  room: Pick<RoomData, "width" | "height">,
  x: number,
  y: number,
  radius: number,
): { readonly x: number; readonly y: number } {
  const minX = WALL_MARGIN_X + radius;
  const maxX = room.width - WALL_MARGIN_X - radius;
  const minY = WALL_MARGIN_TOP + radius;
  const maxY = room.height - WALL_MARGIN_BOTTOM - radius;
  return {
    x: Math.max(minX, Math.min(maxX, x)),
    y: Math.max(minY, Math.min(maxY, y)),
  };
}

export function circleIntersectsBox(cx: number, cy: number, radius: number, box: RectBox): boolean {
  const closestX = Math.max(box.x, Math.min(cx, box.x + box.w));
  const closestY = Math.max(box.y, Math.min(cy, box.y + box.h));
  const dx = cx - closestX;
  const dy = cy - closestY;
  return dx * dx + dy * dy < radius * radius;
}

export function isPointInBox(x: number, y: number, box: RectBox, margin = 0): boolean {
  return (
    x >= box.x - margin &&
    x <= box.x + box.w + margin &&
    y >= box.y - margin &&
    y <= box.y + box.h + margin
  );
}

function boxesOverlap(a: RectBox, b: RectBox, margin = 0): boolean {
  return (
    a.x < b.x + b.w + margin &&
    a.x + a.w + margin > b.x &&
    a.y < b.y + b.h + margin &&
    a.y + a.h + margin > b.y
  );
}

export function isCircleClearOfRoomObstacles(
  room: Pick<RoomData, "width" | "height" | "pillarBoxes" | "pitBoxes"> & {
    readonly voidBoxes?: readonly RectBox[];
  },
  x: number,
  y: number,
  radius: number,
): boolean {
  if (
    x < WALL_MARGIN_X + radius ||
    x > room.width - WALL_MARGIN_X - radius ||
    y < WALL_MARGIN_TOP + radius ||
    y > room.height - WALL_MARGIN_BOTTOM - radius
  ) {
    return false;
  }
  if (room.voidBoxes) {
    for (const vBox of room.voidBoxes) {
      if (circleIntersectsBox(x, y, radius, vBox)) {
        return false;
      }
    }
  }
  for (const box of room.pillarBoxes) {
    if (circleIntersectsBox(x, y, radius, box)) {
      return false;
    }
  }
  for (const pit of room.pitBoxes) {
    if (circleIntersectsBox(x, y, radius, pit)) {
      return false;
    }
  }
  return true;
}

interface GraphNode {
  readonly id: number;
  readonly gridX: number;
  readonly gridY: number;
  readonly neighbors: { readonly dir: Direction; readonly targetId: number }[];
}

const DIRECTIONS: readonly {
  readonly dir: Direction;
  readonly dx: number;
  readonly dy: number;
}[] = [
  { dir: "north", dx: 0, dy: -1 },
  { dir: "south", dx: 0, dy: 1 },
  { dir: "east", dx: 1, dy: 0 },
  { dir: "west", dx: -1, dy: 0 },
];

function directionStep(dir: Direction): { readonly dx: number; readonly dy: number } {
  switch (dir) {
    case "north":
      return { dx: 0, dy: -1 };
    case "south":
      return { dx: 0, dy: 1 };
    case "east":
      return { dx: 1, dy: 0 };
    case "west":
      return { dx: -1, dy: 0 };
  }
}

function tileRectToBox(rect: TileRect): RectBox {
  return {
    x: rect.col * TILE_SIZE,
    y: rect.row * TILE_SIZE,
    w: rect.w * TILE_SIZE,
    h: rect.h * TILE_SIZE,
  };
}

function shuffleInPlace(items: unknown[], rng: () => number): void {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = items[i];
    const swap = items[j];
    if (tmp !== undefined && swap !== undefined) {
      items[i] = swap;
      items[j] = tmp;
    }
  }
}

function buildFloorTree(rng: () => number, roomCount: number): GraphNode[] {
  const nodes: GraphNode[] = [{ id: 0, gridX: 0, gridY: 0, neighbors: [] }];
  const occupied = new Map<string, number>([["0,0", 0]]);

  let guard = 0;
  while (nodes.length < roomCount && guard < 300) {
    guard += 1;
    // Slight bias toward later nodes produces longer corridors so Boss sits meaningfully far from Entry
    const parentIdx =
      rng() < 0.62 ? Math.floor(rng() * nodes.length) : Math.max(0, nodes.length - 1);
    const parent = nodes[parentIdx];
    if (!parent) {
      continue;
    }
    const dirOrder = [...DIRECTIONS];
    shuffleInPlace(dirOrder, rng);

    for (const step of dirOrder) {
      const nx = parent.gridX + step.dx;
      const ny = parent.gridY + step.dy;
      const key = `${String(nx)},${String(ny)}`;
      if (occupied.has(key)) {
        continue;
      }
      const nextId = nodes.length;
      const nextNode: GraphNode = {
        id: nextId,
        gridX: nx,
        gridY: ny,
        neighbors: [{ dir: oppositeDirection(step.dir), targetId: parent.id }],
      };
      parent.neighbors.push({ dir: step.dir, targetId: nextId });
      nodes.push(nextNode);
      occupied.set(key, nextId);
      break;
    }
  }

  return nodes;
}

function computeDistances(nodes: readonly GraphNode[], startId: number): number[] {
  const dist = new Array<number>(nodes.length).fill(-1);
  const queue: number[] = [startId];
  dist[startId] = 0;
  let head = 0;
  while (head < queue.length) {
    const id = queue[head];
    head += 1;
    if (id === undefined) {
      break;
    }
    const node = nodes[id];
    const currentDist = dist[id] ?? 0;
    if (!node) {
      continue;
    }
    for (const edge of node.neighbors) {
      if ((dist[edge.targetId] ?? -1) === -1) {
        dist[edge.targetId] = currentDist + 1;
        queue.push(edge.targetId);
      }
    }
  }
  return dist;
}

function addLoopShortcuts(
  nodes: readonly GraphNode[],
  bossRoomId: number,
  rng: () => number,
  maxShortcuts: number,
): void {
  const coordToId = new Map<string, number>();
  for (const node of nodes) {
    coordToId.set(`${String(node.gridX)},${String(node.gridY)}`, node.id);
  }

  interface LoopCandidate {
    readonly aId: number;
    readonly bId: number;
    readonly dirFromA: Direction;
  }

  const candidates: LoopCandidate[] = [];
  for (const node of nodes) {
    if (node.id === bossRoomId) {
      continue;
    }
    for (const step of DIRECTIONS) {
      const neighborId = coordToId.get(
        `${String(node.gridX + step.dx)},${String(node.gridY + step.dy)}`,
      );
      if (neighborId === undefined || neighborId <= node.id || neighborId === bossRoomId) {
        continue;
      }
      const alreadyConnected = node.neighbors.some((edge) => edge.targetId === neighborId);
      if (!alreadyConnected) {
        candidates.push({ aId: node.id, bId: neighborId, dirFromA: step.dir });
      }
    }
  }

  shuffleInPlace(candidates, rng);
  let added = 0;
  for (const cand of candidates) {
    if (added >= maxShortcuts) {
      break;
    }
    const nodeA = nodes[cand.aId];
    const nodeB = nodes[cand.bId];
    if (!nodeA || !nodeB) {
      continue;
    }

    nodeA.neighbors.push({ dir: cand.dirFromA, targetId: cand.bId });
    nodeB.neighbors.push({ dir: oppositeDirection(cand.dirFromA), targetId: cand.aId });

    const testDist = computeDistances(nodes, 0);
    const bossDist = testDist[bossRoomId] ?? 0;
    let maxDist = 0;
    for (const d of testDist) {
      if (d > maxDist) {
        maxDist = d;
      }
    }

    if (bossDist === maxDist && bossDist >= 2) {
      added += 1;
    } else {
      nodeA.neighbors.pop();
      nodeB.neighbors.pop();
    }
  }
}

function computePathToRoot(
  nodes: readonly GraphNode[],
  startId: number,
  targetId: number,
): number[] {
  const parent = new Array<number>(nodes.length).fill(-1);
  const visited = new Array<boolean>(nodes.length).fill(false);
  const queue: number[] = [startId];
  visited[startId] = true;
  let head = 0;
  while (head < queue.length) {
    const id = queue[head];
    head += 1;
    if (id === undefined) {
      break;
    }
    if (id === targetId) {
      break;
    }
    const node = nodes[id];
    if (!node) {
      continue;
    }
    for (const edge of node.neighbors) {
      if (!visited[edge.targetId]) {
        visited[edge.targetId] = true;
        parent[edge.targetId] = id;
        queue.push(edge.targetId);
      }
    }
  }
  const path: number[] = [];
  let cursor = targetId;
  while (cursor !== -1) {
    path.push(cursor);
    cursor = parent[cursor] ?? -1;
  }
  return path;
}

function getVoidBoxesForShape(shape: RoomShape): readonly RectBox[] {
  // All cutouts strictly clear of all 4 door corridors (north/south cols 10..14, east/west rows 5..9)
  // AND strictly clear of the NW teleporter pad (cols 1.5..3.5, rows 1.5..3.5).
  switch (shape) {
    case "rect":
      return [];
    case "chamfered":
      return [
        tileRectToBox({ col: 19, row: 1, w: 4, h: 3 }),
        tileRectToBox({ col: 19, row: 10, w: 4, h: 3 }),
        tileRectToBox({ col: 1, row: 10, w: 4, h: 3 }),
      ];
    case "l-north-east":
      return [tileRectToBox({ col: 16, row: 1, w: 7, h: 4 })];
    case "l-south-west":
      return [tileRectToBox({ col: 1, row: 9, w: 7, h: 4 })];
    case "t-north":
      return [
        tileRectToBox({ col: 1, row: 9, w: 6, h: 4 }),
        tileRectToBox({ col: 17, row: 9, w: 6, h: 4 }),
      ];
    case "bridge-arena":
      return [
        tileRectToBox({ col: 18, row: 1, w: 5, h: 3 }),
        tileRectToBox({ col: 18, row: 10, w: 5, h: 3 }),
        tileRectToBox({ col: 1, row: 10, w: 5, h: 3 }),
      ];
  }
}

interface CombatTemplateResult {
  readonly shape: RoomShape;
  readonly voidBoxes: readonly RectBox[];
  readonly pits: readonly TileRect[];
  readonly pillars: readonly TileRect[];
  readonly tables: TableState[];
  readonly breakables: BreakableState[];
}

function createTableState(
  id: number,
  x: number,
  y: number,
  orientation: "horizontal" | "vertical",
  flipDir: Direction,
): TableState {
  const hw = orientation === "horizontal" ? TABLE_HALF_W_HORIZ : TABLE_HALF_W_VERT;
  const hh = orientation === "horizontal" ? TABLE_HALF_H_HORIZ : TABLE_HALF_H_VERT;
  return {
    id,
    x,
    y,
    orientation,
    box: { x: x - hw, y: y - hh, w: hw * 2, h: hh * 2 },
    flipped: false,
    flipDir,
    hp: TABLE_MAX_HP,
    maxHp: TABLE_MAX_HP,
    slideWear: 0,
    broken: false,
  };
}

function createBreakableState(
  id: number,
  kind: BreakableKind,
  x: number,
  y: number,
): BreakableState {
  const hp = kind === "pot" ? 8 : BREAKABLE_HP;
  return {
    id,
    kind,
    x,
    y,
    hp,
    broken: false,
  };
}

function buildCombatTemplate(templateIndex: number, nextId: () => number): CombatTemplateResult {
  const idx =
    ((templateIndex % COMBAT_TEMPLATE_COUNT) + COMBAT_TEMPLATE_COUNT) % COMBAT_TEMPLATE_COUNT;
  switch (idx) {
    case 0: {
      // 4-pillar rectangular arena with two flanking wooden tables
      const shape: RoomShape = "rect";
      const pillars: TileRect[] = [
        { col: 5, row: 3, w: 2, h: 2 },
        { col: 17, row: 3, w: 2, h: 2 },
        { col: 5, row: 9, w: 2, h: 2 },
        { col: 17, row: 9, w: 2, h: 2 },
      ];
      const tables: TableState[] = [
        createTableState(nextId(), 12 * TILE_SIZE, 5 * TILE_SIZE, "horizontal", "south"),
        createTableState(nextId(), 12 * TILE_SIZE, 9.5 * TILE_SIZE, "horizontal", "north"),
      ];
      const breakables: BreakableState[] = [
        createBreakableState(nextId(), "barrel-explosive", 3.8 * TILE_SIZE, 3.8 * TILE_SIZE),
        createBreakableState(nextId(), "crate", 20.2 * TILE_SIZE, 3.8 * TILE_SIZE),
        createBreakableState(nextId(), "pot", 3.8 * TILE_SIZE, 10.6 * TILE_SIZE),
        createBreakableState(nextId(), "barrel-water", 20.2 * TILE_SIZE, 10.6 * TILE_SIZE),
      ];
      return {
        shape,
        voidBoxes: getVoidBoxesForShape(shape),
        pits: [],
        pillars,
        tables,
        breakables,
      };
    }
    case 1: {
      // Central wooden table barricade with oil & explosive barrels
      const shape: RoomShape = "rect";
      const pillars: TileRect[] = [
        { col: 5, row: 6, w: 2, h: 2 },
        { col: 17, row: 6, w: 2, h: 2 },
      ];
      const tables: TableState[] = [
        createTableState(nextId(), 9 * TILE_SIZE, 7.2 * TILE_SIZE, "vertical", "east"),
        createTableState(nextId(), 15 * TILE_SIZE, 7.2 * TILE_SIZE, "vertical", "west"),
        createTableState(nextId(), 12 * TILE_SIZE, 5.4 * TILE_SIZE, "horizontal", "south"),
      ];
      const breakables: BreakableState[] = [
        createBreakableState(nextId(), "barrel-explosive", 7.2 * TILE_SIZE, 3.8 * TILE_SIZE),
        createBreakableState(nextId(), "barrel", 16.8 * TILE_SIZE, 3.8 * TILE_SIZE),
        createBreakableState(nextId(), "crate", 16.8 * TILE_SIZE, 10.4 * TILE_SIZE),
        createBreakableState(nextId(), "pot", 7.2 * TILE_SIZE, 10.4 * TILE_SIZE),
      ];
      return {
        shape,
        voidBoxes: getVoidBoxesForShape(shape),
        pits: [],
        pillars,
        tables,
        breakables,
      };
    }
    case 2: {
      // Twin-pit skirmish (2-tile-wide pits vaultable by dodge roll; clear of doors & center)
      const shape: RoomShape = "rect";
      const pits: TileRect[] = [
        { col: 5, row: 4, w: 2, h: 6 },
        { col: 17, row: 4, w: 2, h: 6 },
      ];
      const tables: TableState[] = [
        createTableState(nextId(), 12 * TILE_SIZE, 5.2 * TILE_SIZE, "horizontal", "south"),
        createTableState(nextId(), 12 * TILE_SIZE, 9.2 * TILE_SIZE, "horizontal", "north"),
      ];
      const breakables: BreakableState[] = [
        createBreakableState(nextId(), "barrel-water", 3.6 * TILE_SIZE, 4.0 * TILE_SIZE),
        createBreakableState(nextId(), "barrel-poison", 20.4 * TILE_SIZE, 10.5 * TILE_SIZE),
        createBreakableState(nextId(), "barrel", 20.4 * TILE_SIZE, 3.8 * TILE_SIZE),
        createBreakableState(nextId(), "crate", 3.6 * TILE_SIZE, 10.5 * TILE_SIZE),
      ];
      return {
        shape,
        voidBoxes: getVoidBoxesForShape(shape),
        pits,
        pillars: [],
        tables,
        breakables,
      };
    }
    case 3: {
      // Chamfered Library cover hall (NE, SE, SW corner chamfers; all props strictly inside floor)
      const shape: RoomShape = "chamfered";
      const pillars: TileRect[] = [
        { col: 7, row: 4, w: 1, h: 2 },
        { col: 16, row: 4, w: 1, h: 2 },
        { col: 7, row: 8, w: 1, h: 2 },
        { col: 16, row: 8, w: 1, h: 2 },
      ];
      const tables: TableState[] = [
        createTableState(nextId(), 12 * TILE_SIZE, 7.2 * TILE_SIZE, "horizontal", "south"),
        createTableState(nextId(), 4.8 * TILE_SIZE, 7.2 * TILE_SIZE, "vertical", "east"),
      ];
      const breakables: BreakableState[] = [
        createBreakableState(nextId(), "barrel-explosive", 5.2 * TILE_SIZE, 4.0 * TILE_SIZE),
        createBreakableState(nextId(), "barrel", 14.5 * TILE_SIZE, 4.5 * TILE_SIZE),
        createBreakableState(nextId(), "crate", 14.5 * TILE_SIZE, 10.0 * TILE_SIZE),
        createBreakableState(nextId(), "pot", 9.2 * TILE_SIZE, 10.0 * TILE_SIZE),
      ];
      return {
        shape,
        voidBoxes: getVoidBoxesForShape(shape),
        pits: [],
        pillars,
        tables,
        breakables,
      };
    }
    case 4: {
      // L-North-East ambush courtyard (NE cols 16..23, rows 1..5 cut out)
      const shape: RoomShape = "l-north-east";
      const pillars: TileRect[] = [
        { col: 6, row: 4, w: 2, h: 2 },
        { col: 6, row: 9, w: 2, h: 2 },
        { col: 15, row: 9, w: 2, h: 2 },
      ];
      const tables: TableState[] = [
        createTableState(nextId(), 11.5 * TILE_SIZE, 6.2 * TILE_SIZE, "horizontal", "south"),
        createTableState(nextId(), 18.5 * TILE_SIZE, 7.2 * TILE_SIZE, "vertical", "west"),
      ];
      const breakables: BreakableState[] = [
        createBreakableState(nextId(), "barrel-explosive", 10.5 * TILE_SIZE, 8.8 * TILE_SIZE),
        createBreakableState(nextId(), "barrel", 13.5 * TILE_SIZE, 8.8 * TILE_SIZE),
        createBreakableState(nextId(), "crate", 4.0 * TILE_SIZE, 10.6 * TILE_SIZE),
        createBreakableState(nextId(), "pot", 20.2 * TILE_SIZE, 10.6 * TILE_SIZE),
      ];
      return {
        shape,
        voidBoxes: getVoidBoxesForShape(shape),
        pits: [],
        pillars,
        tables,
        breakables,
      };
    }
    case 5: {
      // Twin explosive-barrel trench (2-tile-tall pits easily vaulted vertically, clear of door lanes)
      const shape: RoomShape = "rect";
      const pits: TileRect[] = [
        { col: 5, row: 4, w: 4, h: 2 },
        { col: 15, row: 8, w: 4, h: 2 },
      ];
      const tables: TableState[] = [
        createTableState(nextId(), 17 * TILE_SIZE, 5 * TILE_SIZE, "horizontal", "south"),
        createTableState(nextId(), 7 * TILE_SIZE, 9.2 * TILE_SIZE, "horizontal", "north"),
      ];
      const breakables: BreakableState[] = [
        createBreakableState(nextId(), "barrel-explosive", 11 * TILE_SIZE, 5.0 * TILE_SIZE),
        createBreakableState(nextId(), "barrel-explosive", 13 * TILE_SIZE, 9.2 * TILE_SIZE),
        createBreakableState(nextId(), "barrel-water", 13.4 * TILE_SIZE, 5.0 * TILE_SIZE),
        createBreakableState(nextId(), "barrel", 3.6 * TILE_SIZE, 10.6 * TILE_SIZE),
      ];
      return {
        shape,
        voidBoxes: getVoidBoxesForShape(shape),
        pits,
        pillars: [],
        tables,
        breakables,
      };
    }
    case 6: {
      // L-South-West four-table gallery (SW cols 1..8, rows 9..13 cut out)
      const shape: RoomShape = "l-south-west";
      const pillars: TileRect[] = [
        { col: 6, row: 3, w: 2, h: 2 },
        { col: 18, row: 9, w: 2, h: 2 },
      ];
      const tables: TableState[] = [
        createTableState(nextId(), 12.2 * TILE_SIZE, 4.8 * TILE_SIZE, "horizontal", "south"),
        createTableState(nextId(), 12.2 * TILE_SIZE, 9.4 * TILE_SIZE, "horizontal", "north"),
        createTableState(nextId(), 16.5 * TILE_SIZE, 7.1 * TILE_SIZE, "vertical", "west"),
      ];
      const breakables: BreakableState[] = [
        createBreakableState(nextId(), "pot", 20.2 * TILE_SIZE, 3.8 * TILE_SIZE),
        createBreakableState(nextId(), "barrel-poison", 9.6 * TILE_SIZE, 10.4 * TILE_SIZE),
        createBreakableState(nextId(), "barrel-explosive", 19.2 * TILE_SIZE, 6.2 * TILE_SIZE),
        createBreakableState(nextId(), "barrel", 9.2 * TILE_SIZE, 4.0 * TILE_SIZE),
      ];
      return {
        shape,
        voidBoxes: getVoidBoxesForShape(shape),
        pits: [],
        pillars,
        tables,
        breakables,
      };
    }
    case 7: {
      // Bridge Arena bottleneck (3 corner cutouts + 2-tile-wide moats framing wide cross-bridge)
      const shape: RoomShape = "bridge-arena";
      const pits: TileRect[] = [
        { col: 7, row: 3, w: 2, h: 3 },
        { col: 7, row: 8, w: 2, h: 3 },
        { col: 15, row: 3, w: 2, h: 3 },
        { col: 15, row: 8, w: 2, h: 3 },
      ];
      const tables: TableState[] = [
        createTableState(nextId(), 12 * TILE_SIZE, 5.4 * TILE_SIZE, "horizontal", "south"),
        createTableState(nextId(), 12 * TILE_SIZE, 9.0 * TILE_SIZE, "horizontal", "north"),
      ];
      const breakables: BreakableState[] = [
        createBreakableState(nextId(), "barrel-explosive", 5.2 * TILE_SIZE, 4.2 * TILE_SIZE),
        createBreakableState(nextId(), "barrel-water", 13.4 * TILE_SIZE, 7.2 * TILE_SIZE),
        createBreakableState(nextId(), "barrel", 10.6 * TILE_SIZE, 7.2 * TILE_SIZE),
      ];
      return {
        shape,
        voidBoxes: getVoidBoxesForShape(shape),
        pits,
        pillars: [],
        tables,
        breakables,
      };
    }
    case 8: {
      // T-North bastion (SW cols 1..7 & SE cols 17..23, rows 9..13 cut out)
      const shape: RoomShape = "t-north";
      const pillars: TileRect[] = [
        { col: 6, row: 3, w: 2, h: 2 },
        { col: 16, row: 3, w: 2, h: 2 },
      ];
      const tables: TableState[] = [
        createTableState(nextId(), 12 * TILE_SIZE, 5.8 * TILE_SIZE, "horizontal", "south"),
        createTableState(nextId(), 8.8 * TILE_SIZE, 8.6 * TILE_SIZE, "vertical", "east"),
        createTableState(nextId(), 15.2 * TILE_SIZE, 8.6 * TILE_SIZE, "vertical", "west"),
      ];
      const breakables: BreakableState[] = [
        createBreakableState(nextId(), "barrel-explosive", 20.2 * TILE_SIZE, 3.8 * TILE_SIZE),
        createBreakableState(nextId(), "barrel", 9.6 * TILE_SIZE, 4.2 * TILE_SIZE),
        createBreakableState(nextId(), "barrel-water", 14.4 * TILE_SIZE, 4.2 * TILE_SIZE),
        createBreakableState(nextId(), "crate", 14.2 * TILE_SIZE, 10.6 * TILE_SIZE),
      ];
      return {
        shape,
        voidBoxes: getVoidBoxesForShape(shape),
        pits: [],
        pillars,
        tables,
        breakables,
      };
    }
    case 9: {
      // Chamfered crucible pit-ring with central safe diamond
      const shape: RoomShape = "chamfered";
      const pits: TileRect[] = [
        { col: 7, row: 4, w: 2, h: 2 },
        { col: 15, row: 4, w: 2, h: 2 },
        { col: 7, row: 8, w: 2, h: 2 },
        { col: 15, row: 8, w: 2, h: 2 },
      ];
      const tables: TableState[] = [
        createTableState(nextId(), 12 * TILE_SIZE, 5.2 * TILE_SIZE, "horizontal", "south"),
        createTableState(nextId(), 12 * TILE_SIZE, 9.2 * TILE_SIZE, "horizontal", "north"),
      ];
      const breakables: BreakableState[] = [
        createBreakableState(nextId(), "barrel", 10.4 * TILE_SIZE, 7.2 * TILE_SIZE),
        createBreakableState(nextId(), "barrel-explosive", 13.6 * TILE_SIZE, 7.2 * TILE_SIZE),
        createBreakableState(nextId(), "barrel-water", 5.2 * TILE_SIZE, 4.2 * TILE_SIZE),
      ];
      return {
        shape,
        voidBoxes: getVoidBoxesForShape(shape),
        pits,
        pillars: [],
        tables,
        breakables,
      };
    }
    case 10: {
      // L-North-East choke-point firing range
      const shape: RoomShape = "l-north-east";
      const pillars: TileRect[] = [
        { col: 8, row: 5, w: 2, h: 2 },
        { col: 14, row: 7, w: 2, h: 2 },
      ];
      const tables: TableState[] = [
        createTableState(nextId(), 5.5 * TILE_SIZE, 7.2 * TILE_SIZE, "vertical", "east"),
        createTableState(nextId(), 11.8 * TILE_SIZE, 9.6 * TILE_SIZE, "horizontal", "north"),
        createTableState(nextId(), 18.2 * TILE_SIZE, 7.2 * TILE_SIZE, "vertical", "west"),
      ];
      const breakables: BreakableState[] = [
        createBreakableState(nextId(), "barrel-poison", 4.0 * TILE_SIZE, 10.4 * TILE_SIZE),
        createBreakableState(nextId(), "barrel-explosive", 12.2 * TILE_SIZE, 4.8 * TILE_SIZE),
        createBreakableState(nextId(), "barrel", 20.0 * TILE_SIZE, 10.4 * TILE_SIZE),
        createBreakableState(nextId(), "pot", 6.2 * TILE_SIZE, 3.8 * TILE_SIZE),
      ];
      return {
        shape,
        voidBoxes: getVoidBoxesForShape(shape),
        pits: [],
        pillars,
        tables,
        breakables,
      };
    }
    default: {
      // T-North twin-pillar gauntlet
      const shape: RoomShape = "t-north";
      const pillars: TileRect[] = [
        { col: 8, row: 4, w: 2, h: 2 },
        { col: 14, row: 4, w: 2, h: 2 },
      ];
      const tables: TableState[] = [
        createTableState(nextId(), 12 * TILE_SIZE, 7.4 * TILE_SIZE, "horizontal", "south"),
        createTableState(nextId(), 5.2 * TILE_SIZE, 6.2 * TILE_SIZE, "vertical", "east"),
        createTableState(nextId(), 18.8 * TILE_SIZE, 6.2 * TILE_SIZE, "vertical", "west"),
      ];
      const breakables: BreakableState[] = [
        createBreakableState(nextId(), "barrel-explosive", 19.6 * TILE_SIZE, 3.8 * TILE_SIZE),
        createBreakableState(nextId(), "barrel-water", 12 * TILE_SIZE, 4.4 * TILE_SIZE),
        createBreakableState(nextId(), "barrel", 9.2 * TILE_SIZE, 10.2 * TILE_SIZE),
        createBreakableState(nextId(), "crate", 14.8 * TILE_SIZE, 10.2 * TILE_SIZE),
      ];
      return {
        shape,
        voidBoxes: getVoidBoxesForShape(shape),
        pits: [],
        pillars,
        tables,
        breakables,
      };
    }
  }
}

function buildHollowIcePatches(
  shape: RoomShape,
  voidBoxes: readonly RectBox[],
  pillarBoxes: readonly RectBox[],
  pitBoxes: readonly RectBox[],
): readonly RectBox[] {
  const candidates: TileRect[] =
    shape === "t-north" || shape === "l-south-west"
      ? [
          { col: 9, row: 3, w: 3, h: 2 },
          { col: 13, row: 6, w: 3, h: 2 },
        ]
      : [
          { col: 9, row: 5, w: 3, h: 2 },
          { col: 12, row: 8, w: 3, h: 2 },
        ];

  const accepted: RectBox[] = [];
  for (const cand of candidates) {
    const box = tileRectToBox(cand);
    const blocked =
      voidBoxes.some((v) => boxesOverlap(box, v, 4)) ||
      pillarBoxes.some((p) => boxesOverlap(box, p, 4)) ||
      pitBoxes.some((pit) => boxesOverlap(box, pit, 4));
    if (!blocked) {
      accepted.push(box);
    }
  }
  return accepted;
}

interface BossArenaLayout {
  readonly pits: readonly TileRect[];
  readonly pillars: readonly TileRect[];
  readonly iceBoxes: readonly RectBox[];
  readonly breakables: BreakableState[];
}

function buildBossArenaLayout(
  bossEncounter: BossEncounterId,
  nextId: () => number,
): BossArenaLayout {
  switch (bossEncounter) {
    case "bullet-king": {
      // Bullet King: regal throne colonnade with flanking throne-alcove urns & lower barrels
      return {
        pits: [],
        pillars: [
          { col: 6, row: 4, w: 2, h: 2 },
          { col: 20, row: 4, w: 2, h: 2 },
          { col: 6, row: 10, w: 2, h: 2 },
          { col: 20, row: 10, w: 2, h: 2 },
        ],
        iceBoxes: [],
        breakables: [
          createBreakableState(nextId(), "pot", 10.5 * TILE_SIZE, 4.2 * TILE_SIZE),
          createBreakableState(nextId(), "pot", 17.5 * TILE_SIZE, 4.2 * TILE_SIZE),
          createBreakableState(nextId(), "barrel", 4 * TILE_SIZE, 12.2 * TILE_SIZE),
          createBreakableState(nextId(), "barrel", 24 * TILE_SIZE, 12.2 * TILE_SIZE),
        ],
      };
    }
    case "trigger-twins": {
      // Trigger Twins: open dueling court with 4 symmetrical pillars & lower corner cover crates
      return {
        pits: [],
        pillars: [
          { col: 5, row: 4, w: 2, h: 2 },
          { col: 21, row: 4, w: 2, h: 2 },
          { col: 5, row: 10, w: 2, h: 2 },
          { col: 21, row: 10, w: 2, h: 2 },
        ],
        iceBoxes: [],
        breakables: [
          createBreakableState(nextId(), "crate", 3.8 * TILE_SIZE, 12.2 * TILE_SIZE),
          createBreakableState(nextId(), "crate", 24.2 * TILE_SIZE, 12.2 * TILE_SIZE),
        ],
      };
    }
    case "gatling-gull": {
      // Gatling Gull: iconic 6-pillar arena providing line-of-sight cover vs minigun spray
      return {
        pits: [],
        pillars: [
          { col: 5, row: 4, w: 2, h: 2 },
          { col: 5, row: 10, w: 2, h: 2 },
          { col: 10, row: 7, w: 2, h: 2 },
          { col: 16, row: 7, w: 2, h: 2 },
          { col: 21, row: 4, w: 2, h: 2 },
          { col: 21, row: 10, w: 2, h: 2 },
        ],
        iceBoxes: [],
        breakables: [
          createBreakableState(nextId(), "barrel-explosive", 8.5 * TILE_SIZE, 4.5 * TILE_SIZE),
          createBreakableState(nextId(), "barrel-water", 19.5 * TILE_SIZE, 11.5 * TILE_SIZE),
        ],
      };
    }
    case "beholster": {
      // Beholster: 4 mid-ring cover pillars to break sweeping eye-laser LOS
      return {
        pits: [],
        pillars: [
          { col: 7, row: 4, w: 2, h: 2 },
          { col: 19, row: 4, w: 2, h: 2 },
          { col: 7, row: 10, w: 2, h: 2 },
          { col: 19, row: 10, w: 2, h: 2 },
        ],
        iceBoxes: [],
        breakables: [
          createBreakableState(nextId(), "barrel-explosive", 4 * TILE_SIZE, 12.2 * TILE_SIZE),
          createBreakableState(nextId(), "barrel-water", 24 * TILE_SIZE, 12.2 * TILE_SIZE),
        ],
      };
    }
    case "gorgun": {
      // The Gorgun: flooded side-pool perimeter with twin flank pillars & water/poison barrels
      return {
        pits: [
          { col: 4, row: 11, w: 3, h: 2 },
          { col: 21, row: 11, w: 3, h: 2 },
        ],
        pillars: [
          { col: 7, row: 6, w: 2, h: 2 },
          { col: 19, row: 6, w: 2, h: 2 },
        ],
        iceBoxes: [],
        breakables: [
          createBreakableState(nextId(), "barrel-water", 10.5 * TILE_SIZE, 4.5 * TILE_SIZE),
          createBreakableState(nextId(), "barrel-water", 17.5 * TILE_SIZE, 4.5 * TILE_SIZE),
          createBreakableState(nextId(), "barrel-poison", 17.5 * TILE_SIZE, 11.5 * TILE_SIZE),
        ],
      };
    }
    case "cannonbalrog": {
      // Cannonbalrog: Black Powder Mine rolling court with recessed corner pillars & powder barrels
      return {
        pits: [],
        pillars: [
          { col: 6, row: 4, w: 2, h: 2 },
          { col: 20, row: 4, w: 2, h: 2 },
          { col: 6, row: 10, w: 2, h: 2 },
          { col: 20, row: 10, w: 2, h: 2 },
        ],
        iceBoxes: [],
        breakables: [
          createBreakableState(nextId(), "barrel-explosive", 4 * TILE_SIZE, 12.2 * TILE_SIZE),
          createBreakableState(nextId(), "barrel-explosive", 24 * TILE_SIZE, 12.2 * TILE_SIZE),
          createBreakableState(nextId(), "crate", 19.5 * TILE_SIZE, 4.5 * TILE_SIZE),
        ],
      };
    }
    case "kill-pillars": {
      // Kill Pillars: Hollow symmetrical Kaliber sanctum with open center & outer ice corridors
      return {
        pits: [],
        pillars: [
          { col: 5, row: 4, w: 2, h: 2 },
          { col: 21, row: 4, w: 2, h: 2 },
          { col: 5, row: 10, w: 2, h: 2 },
          { col: 21, row: 10, w: 2, h: 2 },
        ],
        iceBoxes: [
          tileRectToBox({ col: 8, row: 4, w: 3, h: 2 }),
          tileRectToBox({ col: 17, row: 4, w: 3, h: 2 }),
          tileRectToBox({ col: 8, row: 10, w: 3, h: 2 }),
          tileRectToBox({ col: 17, row: 10, w: 3, h: 2 }),
        ],
        breakables: [
          createBreakableState(nextId(), "pot", 3.8 * TILE_SIZE, 12.2 * TILE_SIZE),
          createBreakableState(nextId(), "pot", 24.2 * TILE_SIZE, 12.2 * TILE_SIZE),
        ],
      };
    }
    case "high-dragun": {
      // High Dragun: wide open Forge apex chamber with 2 far-south side pillars for breath cover
      return {
        pits: [],
        pillars: [
          { col: 5, row: 10, w: 2, h: 2 },
          { col: 21, row: 10, w: 2, h: 2 },
        ],
        iceBoxes: [],
        breakables: [
          createBreakableState(nextId(), "crate", 3.8 * TILE_SIZE, 12.2 * TILE_SIZE),
          createBreakableState(nextId(), "pot", 24.2 * TILE_SIZE, 12.2 * TILE_SIZE),
        ],
      };
    }
  }
}

interface ShopItemDraft {
  readonly kind: ShopItemState["kind"];
  readonly label: string;
  readonly price: number;
  readonly gunId?: GunId;
  readonly passiveId?: PassiveId;
  readonly activeItemId?: ActiveItemId;
}

function buildShopItems(
  roomWidth: number,
  chamber: ChamberNumber,
  hasShopDiscount: boolean,
  rng: () => number,
  nextId: () => number,
  ownedGuns: readonly GunId[] = [],
  ownedPassives: readonly PassiveId[] = [],
  ownedActives: readonly ActiveItemId[] = [],
  unlockedGuns?: readonly GunId[],
): ShopItemState[] {
  const chamberScale = CHAMBER_SHOP_PRICE_SCALE[chamber];
  const applyPrice = (base: number): number => {
    const scaled = Math.round(base * chamberScale);
    return hasShopDiscount ? Math.max(1, Math.round(scaled * PILOT_SHOP_DISCOUNT)) : scaled;
  };

  const drafts: ShopItemDraft[] = [
    {
      kind: "key",
      label: "Key",
      price: applyPrice(25),
    },
  ];

  // Heart or Half Heart
  if (rng() < 0.72) {
    drafts.push({
      kind: "heart",
      label: "Full Heart",
      price: applyPrice(20),
    });
  } else {
    drafts.push({
      kind: "heart-half",
      label: "Half Heart",
      price: applyPrice(12),
    });
  }

  // Blank or Armor
  const stockedBlank = rng() < 0.6;
  if (stockedBlank) {
    drafts.push({
      kind: "blank",
      label: "Blank",
      price: applyPrice(15),
    });
  } else {
    drafts.push({
      kind: "armor",
      label: "Armor",
      price: applyPrice(28),
    });
  }

  // Featured Gun, Passive, Active Item, or Ammo Box (filtering already owned items)
  const specialRoll = rng();
  let stockedAmmo = false;
  if (specialRoll < 0.38) {
    const gunId = pickLootGun(pickChestRarity(chamber, rng), ownedGuns, rng, unlockedGuns);
    drafts.push({
      kind: "gun",
      label: GUNS[gunId].name,
      price: applyPrice(40),
      gunId,
    });
  } else if (specialRoll < 0.68) {
    const passiveId = pickLootPassive(pickChestRarity(chamber, rng), ownedPassives, rng);
    drafts.push({
      kind: "passive",
      label: PASSIVES[passiveId].name,
      price: applyPrice(40),
      passiveId,
    });
  } else if (specialRoll < 0.9) {
    const activeItemId = pickLootActive(pickChestRarity(chamber, rng), ownedActives, rng);
    drafts.push({
      kind: "active",
      label: ACTIVE_ITEMS[activeItemId].name,
      price: applyPrice(35),
      activeItemId,
    });
  } else {
    stockedAmmo = true;
    drafts.push({
      kind: "ammo",
      label: "Ammo Box",
      price: applyPrice(35),
    });
  }

  // Optional 5th shelf slot (4-5 items total), cleanly centered on Bello's red carpet
  if (rng() < 0.55) {
    if (!stockedAmmo && rng() < 0.45) {
      drafts.push({
        kind: "ammo",
        label: "Ammo Box",
        price: applyPrice(35),
      });
    } else if (stockedBlank) {
      drafts.push({
        kind: "armor",
        label: "Armor",
        price: applyPrice(28),
      });
    } else {
      drafts.push({
        kind: "blank",
        label: "Blank",
        price: applyPrice(15),
      });
    }
  }

  const baseY = 8.4 * TILE_SIZE;
  const leftX = roomWidth * 0.5 - SHOP_ITEM_HALF_SPAN;
  const rightX = roomWidth * 0.5 + SHOP_ITEM_HALF_SPAN;
  const stepX = drafts.length > 1 ? (rightX - leftX) / (drafts.length - 1) : 0;

  return drafts.map((draft, index): ShopItemState => {
    const x = Math.round(leftX + stepX * index);
    return {
      id: nextId(),
      x,
      y: baseY,
      kind: draft.kind,
      label: draft.label,
      price: draft.price,
      ...(draft.gunId !== undefined ? { gunId: draft.gunId } : {}),
      ...(draft.passiveId !== undefined ? { passiveId: draft.passiveId } : {}),
      ...(draft.activeItemId !== undefined ? { activeItemId: draft.activeItemId } : {}),
      purchased: false,
    };
  });
}

function buildCursulaItems(
  roomWidth: number,
  chamber: ChamberNumber,
  hasShopDiscount: boolean,
  rng: () => number,
  nextId: () => number,
  ownedGuns: readonly GunId[] = [],
  ownedPassives: readonly PassiveId[] = [],
  ownedActives: readonly ActiveItemId[] = [],
  unlockedGuns?: readonly GunId[],
): ShopItemState[] {
  const chamberScale = CHAMBER_SHOP_PRICE_SCALE[chamber];
  const applyPrice = (base: number): number => {
    const discounted = base * chamberScale * CURSULA_DISCOUNT;
    return hasShopDiscount
      ? Math.max(1, Math.round(discounted * PILOT_SHOP_DISCOUNT))
      : Math.max(1, Math.round(discounted));
  };

  const gunId = pickLootGun(pickChestRarity(chamber, rng), ownedGuns, rng, unlockedGuns);
  const passiveId = pickLootPassive(pickChestRarity(chamber, rng), ownedPassives, rng);
  const activeItemId = pickLootActive(pickChestRarity(chamber, rng), ownedActives, rng);

  const drafts: ShopItemDraft[] = [
    {
      kind: "gun",
      label: GUNS[gunId].name,
      price: applyPrice(42),
      gunId,
    },
    {
      kind: "passive",
      label: PASSIVES[passiveId].name,
      price: applyPrice(38),
      passiveId,
    },
    {
      kind: "active",
      label: ACTIVE_ITEMS[activeItemId].name,
      price: applyPrice(34),
      activeItemId,
    },
  ];

  const baseY = 8.4 * TILE_SIZE;
  const halfSpan = 120;
  const leftX = roomWidth * 0.5 - halfSpan;
  const stepX = halfSpan;

  return drafts.map((draft, index): ShopItemState => ({
    id: nextId(),
    x: Math.round(leftX + stepX * index),
    y: baseY,
    kind: draft.kind,
    label: draft.label,
    price: draft.price,
    ...(draft.gunId !== undefined ? { gunId: draft.gunId } : {}),
    ...(draft.passiveId !== undefined ? { passiveId: draft.passiveId } : {}),
    ...(draft.activeItemId !== undefined ? { activeItemId: draft.activeItemId } : {}),
    purchased: false,
  }));
}

function createChestState(
  id: number,
  x: number,
  y: number,
  rarity: ChestRarity,
  rewardKind: "gun" | "passive" | "active",
  rng: () => number,
  allowHazards: boolean,
): ChestState {
  const isMimic = allowHazards && rarity !== "brown" && rng() < MIMIC_CHANCE;
  const hasFuse = allowHazards && !isMimic && rng() < CHEST_FUSE_CHANCE;
  return {
    id,
    x,
    y,
    rarity,
    rewardKind,
    opened: false,
    broken: false,
    jammed: false,
    hp: CHEST_BREAK_HP,
    isMimic,
    mimicRevealed: false,
    fuseTimerSec: hasFuse ? CHEST_FUSE_DURATION_SEC : 0,
    fuseDoused: false,
  };
}

function createSecretPickup(
  id: number,
  kind: PickupState["kind"],
  x: number,
  y: number,
  value = 1,
): PickupState {
  return {
    id,
    kind,
    x,
    y,
    vx: 0,
    vy: 0,
    value,
    collected: false,
    magnetized: false,
    ageSec: 0,
  };
}

function filterClearBreakables(
  breakables: readonly BreakableState[],
  room: {
    readonly kind: RoomKind;
    readonly width: number;
    readonly height: number;
    readonly voidBoxes: readonly RectBox[];
    readonly pillarBoxes: readonly RectBox[];
    readonly pitBoxes: readonly RectBox[];
    readonly shopCounterBox: RectBox | null;
    readonly doors: readonly DoorConnection[];
    readonly hasTeleporter: boolean;
    readonly hasHeartDispenser: boolean;
    readonly secretWall: SecretWallState | null;
  },
): BreakableState[] {
  const minDoorDist = 2.5 * TILE_SIZE;
  const disp = room.hasHeartDispenser ? getHeartDispenserCoords(room.kind) : null;
  const tp = room.hasTeleporter ? getTeleporterCoords(room.kind, room.width, room.height) : null;

  return breakables.filter((brk) => {
    if (!isCircleClearOfRoomObstacles(room, brk.x, brk.y, 18)) {
      return false;
    }
    if (room.shopCounterBox && circleIntersectsBox(brk.x, brk.y, 20, room.shopCounterBox)) {
      return false;
    }
    if (disp && Math.hypot(brk.x - disp.x, brk.y - disp.y) < minDoorDist) {
      return false;
    }
    if (tp && Math.hypot(brk.x - tp.x, brk.y - tp.y) < TILE_SIZE * 1.6) {
      return false;
    }
    for (const door of room.doors) {
      const doorPos = getRoomDoorPosition(room, door.dir);
      const spawnPos = getRoomSpawnAfterDoor(room, door.dir);
      if (
        Math.hypot(brk.x - doorPos.x, brk.y - doorPos.y) < minDoorDist ||
        Math.hypot(brk.x - spawnPos.x, brk.y - spawnPos.y) < minDoorDist
      ) {
        return false;
      }
    }
    if (room.secretWall) {
      const wallPos = getRoomDoorPosition(room, room.secretWall.dir);
      const wallSpawn = getRoomSpawnAfterDoor(room, room.secretWall.dir);
      if (
        Math.hypot(brk.x - wallPos.x, brk.y - wallPos.y) < minDoorDist ||
        Math.hypot(brk.x - wallSpawn.x, brk.y - wallSpawn.y) < minDoorDist
      ) {
        return false;
      }
    }
    return true;
  });
}

function attachEnterableSecretRoom(
  rooms: RoomData[],
  chamber: ChamberNumber,
  seed: number,
  rng: () => number,
  nextId: () => number,
): number | null {
  const occupied = new Set<string>(rooms.map((r) => `${String(r.gridX)},${String(r.gridY)}`));

  const chestAndShop = rooms.filter((r) => r.kind === "chest" || r.kind === "shop");
  const shrineAndNpc = rooms.filter((r) => r.kind === "shrine" || r.kind === "npc");
  const entryRooms = rooms.filter((r) => r.kind === "entry");
  const combatRooms = rooms.filter((r) => r.kind === "combat");

  shuffleInPlace(chestAndShop, rng);
  shuffleInPlace(shrineAndNpc, rng);
  shuffleInPlace(combatRooms, rng);

  const orderedCandidates = [...chestAndShop, ...shrineAndNpc, ...entryRooms, ...combatRooms];

  for (const host of orderedCandidates) {
    const doorDirs = new Set<Direction>(host.doors.map((d) => d.dir));
    // Avoid north wall in Shop and NPC rooms so the secret alcove never clips Bello/NPC counters
    const allowedDirs: Direction[] =
      host.kind === "shop" || host.kind === "npc"
        ? ["east", "west", "south"]
        : ["north", "east", "west", "south"];
    const freeDirs = allowedDirs.filter((dir) => !doorDirs.has(dir));
    shuffleInPlace(freeDirs, rng);

    for (const chosenDir of freeDirs) {
      const step = directionStep(chosenDir);
      const sx = host.gridX + step.dx;
      const sy = host.gridY + step.dy;
      const coordKey = `${String(sx)},${String(sy)}`;
      if (occupied.has(coordKey)) {
        continue;
      }
      const wallPos = getRoomDoorPosition(host, chosenDir);
      const wallSpawn = getRoomSpawnAfterDoor(host, chosenDir);
      if (
        host.voidBoxes.some(
          (v) =>
            circleIntersectsBox(wallPos.x, wallPos.y, 18, v) ||
            circleIntersectsBox(wallSpawn.x, wallSpawn.y, 18, v),
        )
      ) {
        continue;
      }

      const secretRoomId = rooms.length;
      const hostWall: SecretWallState = {
        dir: chosenDir,
        x: wallPos.x,
        y: wallPos.y,
        hp: SECRET_WALL_HP,
        revealed: false,
        opened: false,
      };

      // Replace host room entry with linked secretTargetRoomId and secretWall, pruning any breakable blocking the alcove
      const hostIndex = rooms.findIndex((r) => r.id === host.id);
      if (hostIndex < 0) {
        continue;
      }
      const updatedHost: RoomData = {
        ...host,
        secretTargetRoomId: secretRoomId,
        secretWall: hostWall,
      };
      updatedHost.breakables = filterClearBreakables(updatedHost.breakables, updatedHost);
      rooms[hostIndex] = updatedHost;

      // Build the enterable Secret Room stocked with 2 bonus chests + floor pickups
      const cols = STANDARD_ROOM_COLS;
      const rows = STANDARD_ROOM_ROWS;
      const width = cols * TILE_SIZE;
      const height = rows * TILE_SIZE;
      const backDir = oppositeDirection(chosenDir);
      const backPos = getRoomDoorPosition({ width, height }, backDir);
      const secretSeed = (seed + secretRoomId * 7919 + chamber * 104729 + 31337) >>> 0 || 1;
      const secretRng = createRng(secretSeed);

      const bumpedChamber = Math.min(5, chamber + 1) as ChamberNumber;
      const chest1Rarity = pickChestRarity(bumpedChamber, secretRng);
      const chest2Rarity = pickChestRarity(chamber, secretRng);
      const chest2Reward: "passive" | "active" =
        secretRng() < ITEM_CHEST_ACTIVE_CHANCE ? "active" : "passive";

      const chests: ChestState[] = [
        createChestState(
          nextId(),
          width * 0.36,
          height * 0.5,
          chest1Rarity,
          "gun",
          secretRng,
          false,
        ),
        createChestState(
          nextId(),
          width * 0.64,
          height * 0.5,
          chest2Rarity,
          chest2Reward,
          secretRng,
          false,
        ),
      ];

      const pickups: PickupState[] = [
        createSecretPickup(nextId(), "blank", width * 0.5, height * 0.38, 1),
        createSecretPickup(
          nextId(),
          secretRng() < 0.5 ? "armor" : "key",
          width * 0.5,
          height * 0.64,
          1,
        ),
      ];
      if (secretRng() < 0.7) {
        pickups.push(createSecretPickup(nextId(), "ammo-box", width * 0.5, height * 0.5, 1));
      }

      const rawBreakables: BreakableState[] = [
        createBreakableState(nextId(), "pot", 3.6 * TILE_SIZE, 3.6 * TILE_SIZE),
        createBreakableState(nextId(), "pot", 20.4 * TILE_SIZE, 3.6 * TILE_SIZE),
        createBreakableState(nextId(), "crate", 3.6 * TILE_SIZE, 10.6 * TILE_SIZE),
        createBreakableState(nextId(), "crate", 20.4 * TILE_SIZE, 10.6 * TILE_SIZE),
      ];

      const secretBackWall: SecretWallState = {
        dir: backDir,
        x: backPos.x,
        y: backPos.y,
        hp: 0,
        revealed: true,
        opened: true,
      };

      const secretRoom: RoomData = {
        id: secretRoomId,
        gridX: sx,
        gridY: sy,
        kind: "secret",
        shape: "rect",
        cols,
        rows,
        width,
        height,
        pits: [],
        pillars: [],
        pillarBoxes: [],
        pitBoxes: [],
        voidBoxes: [],
        iceBoxes: [],
        shopCounterBox: null,
        doors: [],
        hasTeleporter: false,
        hasHeartDispenser: false,
        secretTargetRoomId: host.id,
        seed: secretSeed,
        visited: false,
        cleared: true,
        locked: false,
        enemiesSpawned: false,
        waveIndex: 0,
        waveCount: 0,
        pillarDamage: [],
        tables: [],
        chests,
        shrines: [],
        npcs: [],
        corpses: [],
        shopItems: [],
        breakables: [],
        pickups,
        decals: [],
        secretWall: secretBackWall,
        elevatorOpen: false,
      };
      secretRoom.breakables = filterClearBreakables(rawBreakables, secretRoom);
      rooms.push(secretRoom);
      return secretRoomId;
    }
  }

  return null;
}

export function generateChamberFloor(
  chamber: ChamberNumber,
  seed: number,
  hasShopDiscount = false,
  ownedGuns: readonly GunId[] = [],
  ownedPassives: readonly PassiveId[] = [],
  ownedActives: readonly ActiveItemId[] = [],
  unlockedGuns?: readonly GunId[],
): ChamberFloor {
  const rng = createRng(seed ^ (chamber * 0x9e3779b1));
  // 11 connected main rooms (1 entry, 4 combat, 2 chest, 1 shop, 1 shrine, 1 npc, 1 boss) + 1 enterable secret room
  const nodes = buildFloorTree(rng, 11);
  const initialDistances = computeDistances(nodes, 0);

  // Pick boss node at maximum graph distance from entry (always a leaf in the spanning tree)
  let bossRoomId = nodes.length - 1;
  let maxDist = -1;
  for (const node of nodes) {
    const d = initialDistances[node.id] ?? 0;
    if (node.id !== 0 && d > maxDist) {
      maxDist = d;
      bossRoomId = node.id;
    }
  }

  // Add 1-2 loop shortcut corridors between adjacent non-boss grid rooms while preserving boss max-distance >= 2
  addLoopShortcuts(nodes, bossRoomId, rng, 2);

  const distances = computeDistances(nodes, 0);
  const mainPath = new Set<number>(computePathToRoot(nodes, 0, bossRoomId));
  const remaining = nodes.filter((n) => n.id !== 0 && n.id !== bossRoomId);

  // Prefer off-path leaves for shop, chests, shrine, and NPC rooms; combat rooms anchor the main path
  const offPath = remaining
    .filter((n) => !mainPath.has(n.id))
    .sort(
      (a, b) =>
        a.neighbors.length - b.neighbors.length || (distances[b.id] ?? 0) - (distances[a.id] ?? 0),
    );
  const onPath = remaining
    .filter((n) => mainPath.has(n.id))
    .sort((a, b) => (distances[a.id] ?? 0) - (distances[b.id] ?? 0));

  const specialOrder = [...offPath, ...onPath];

  // Prefer a shop node without a north door so Bello's north-wall counter never faces an entry lane
  const shopIndex = specialOrder.findIndex((n) => !n.neighbors.some((e) => e.dir === "north"));
  const chosenShopIdx = shopIndex >= 0 ? shopIndex : 0;
  const shopNode = specialOrder[chosenShopIdx];
  const afterShop = specialOrder.filter((_, i) => i !== chosenShopIdx);

  const gunChestNode = afterShop[0];
  const itemChestNode = afterShop[1];
  const shrineNode = afterShop[2];
  const npcNode = afterShop[3];

  const kindById = new Map<number, RoomKind>();
  const chestKindById = new Map<number, "gun" | "passive" | "active">();
  kindById.set(0, "entry");
  kindById.set(bossRoomId, "boss");
  if (shopNode) {
    kindById.set(shopNode.id, "shop");
  }
  if (gunChestNode) {
    kindById.set(gunChestNode.id, "chest");
    chestKindById.set(gunChestNode.id, "gun");
  }
  if (itemChestNode) {
    kindById.set(itemChestNode.id, "chest");
    chestKindById.set(itemChestNode.id, rng() < ITEM_CHEST_ACTIVE_CHANCE ? "active" : "passive");
  }
  if (shrineNode) {
    kindById.set(shrineNode.id, "shrine");
  }
  if (npcNode) {
    kindById.set(npcNode.id, "npc");
  }
  for (const node of nodes) {
    if (!kindById.has(node.id)) {
      kindById.set(node.id, "combat");
    }
  }

  // Randomized Boss Encounter selection from the chamber's canonical pool
  const bossPool = CHAMBERS[chamber].bossPool;
  const bossEncounter: BossEncounterId =
    bossPool[Math.floor(rng() * bossPool.length)] ?? bossPool[0] ?? "bullet-king";

  // Seed-shuffled 12-template permutation for combat rooms (never sequential modulo)
  const shuffledTemplates: number[] = [];
  for (let i = 0; i < COMBAT_TEMPLATE_COUNT; i += 1) {
    shuffledTemplates.push(i);
  }
  shuffleInPlace(shuffledTemplates, rng);

  let propIdCounter = chamber * 1000 + 1;
  const nextPropId = (): number => {
    const id = propIdCounter;
    propIdCounter += 1;
    return id;
  };

  let combatCounter = 0;
  const rooms: RoomData[] = nodes.map((node) => {
    const kind = kindById.get(node.id) ?? "combat";
    const isBoss = kind === "boss";
    const cols = isBoss ? BOSS_ROOM_COLS : STANDARD_ROOM_COLS;
    const rows = isBoss ? BOSS_ROOM_ROWS : STANDARD_ROOM_ROWS;
    const width = cols * TILE_SIZE;
    const height = rows * TILE_SIZE;
    const roomSeed = (seed + node.id * 7919 + chamber * 104729) >>> 0 || 1;
    const roomRng = createRng(roomSeed);

    const doors: DoorConnection[] = node.neighbors.map((edge) => ({
      dir: edge.dir,
      targetRoomId: edge.targetId,
      isBossDoor: isBoss || edge.targetId === bossRoomId,
    }));

    let shape: RoomShape = "rect";
    let voidBoxes: readonly RectBox[] = [];
    let iceBoxes: readonly RectBox[] = [];
    let pits: readonly TileRect[] = [];
    let pillars: readonly TileRect[] = [];
    let tables: TableState[] = [];
    const chests: ChestState[] = [];
    const shrines: ShrineState[] = [];
    const npcs: NpcState[] = [];
    let shopItems: ShopItemState[] = [];
    let breakables: BreakableState[] = [];
    const chestRewardKind = chestKindById.get(node.id);

    if (kind === "combat") {
      const tplIndex = shuffledTemplates[combatCounter % shuffledTemplates.length] ?? 0;
      const tpl = buildCombatTemplate(tplIndex, nextPropId);
      combatCounter += 1;
      shape = tpl.shape;
      voidBoxes = tpl.voidBoxes;
      pits = tpl.pits;
      pillars = tpl.pillars;
      tables = tpl.tables;
      breakables = tpl.breakables;
    } else if (kind === "chest") {
      const rarity = pickChestRarity(chamber, roomRng);
      chests.push(
        createChestState(
          nextPropId(),
          width * 0.5,
          height * 0.5,
          rarity,
          chestRewardKind ?? "gun",
          roomRng,
          true,
        ),
      );
    } else if (kind === "shop") {
      shopItems = buildShopItems(
        width,
        chamber,
        hasShopDiscount,
        roomRng,
        nextPropId,
        ownedGuns,
        ownedPassives,
        ownedActives,
        unlockedGuns,
      );
      breakables = [
        createBreakableState(nextPropId(), "barrel", 3.4 * TILE_SIZE, 10.6 * TILE_SIZE),
        createBreakableState(nextPropId(), "crate", 20.6 * TILE_SIZE, 10.6 * TILE_SIZE),
        createBreakableState(nextPropId(), "pot", 20.6 * TILE_SIZE, 3.8 * TILE_SIZE),
      ];
    } else if (kind === "shrine") {
      const shrineKind: ShrineKind =
        SHRINE_KINDS[Math.floor(roomRng() * SHRINE_KINDS.length)] ?? "dice";
      shrines.push({
        id: nextPropId(),
        kind: shrineKind,
        x: width * 0.5,
        y: height * 0.5,
        used: false,
      });
      pillars = [
        { col: 6, row: 4, w: 1, h: 2 },
        { col: 17, row: 4, w: 1, h: 2 },
        { col: 6, row: 8, w: 1, h: 2 },
        { col: 17, row: 8, w: 1, h: 2 },
      ];
      breakables = [
        createBreakableState(nextPropId(), "pot", 4.0 * TILE_SIZE, 10.6 * TILE_SIZE),
        createBreakableState(nextPropId(), "pot", 20.0 * TILE_SIZE, 10.6 * TILE_SIZE),
      ];
    } else if (kind === "npc") {
      const npcKind: NpcKind = NPC_KINDS[Math.floor(roomRng() * NPC_KINDS.length)] ?? "sell-creep";
      npcs.push({
        id: nextPropId(),
        kind: npcKind,
        x: width * 0.5,
        y: TILE_SIZE * 4.4,
        itemsSold: 0,
        speechText: NPCS[npcKind].greeting,
        speechTimerSec: 0,
      });
      if (npcKind === "cursula") {
        shopItems = buildCursulaItems(
          width,
          chamber,
          hasShopDiscount,
          roomRng,
          nextPropId,
          ownedGuns,
          ownedPassives,
          ownedActives,
          unlockedGuns,
        );
      }
      breakables = [
        createBreakableState(nextPropId(), "crate", 3.8 * TILE_SIZE, 10.6 * TILE_SIZE),
        createBreakableState(nextPropId(), "barrel", 20.2 * TILE_SIZE, 10.6 * TILE_SIZE),
      ];
    } else if (kind === "boss") {
      const layout = buildBossArenaLayout(bossEncounter, nextPropId);
      pits = layout.pits;
      pillars = layout.pillars;
      iceBoxes = layout.iceBoxes;
      breakables = layout.breakables;
    }

    const pillarBoxes = pillars.map(tileRectToBox);
    const pitBoxes = pits.map(tileRectToBox);
    const shopCounterBox = kind === "shop" ? getShopCounterBox({ width }) : null;

    if (kind === "combat" && chamber === 4) {
      iceBoxes = buildHollowIcePatches(shape, voidBoxes, pillarBoxes, pitBoxes);
    }

    const hasTeleporter = kind !== "boss";
    const hasHeartDispenser = kind === "shop" || kind === "boss";

    const room: RoomData = {
      id: node.id,
      gridX: node.gridX,
      gridY: node.gridY,
      kind,
      shape,
      cols,
      rows,
      width,
      height,
      pits,
      pillars,
      pillarBoxes,
      pitBoxes,
      voidBoxes,
      iceBoxes,
      shopCounterBox,
      doors,
      hasTeleporter,
      hasHeartDispenser,
      ...(chestRewardKind !== undefined ? { chestRewardKind } : {}),
      seed: roomSeed,
      visited: node.id === 0,
      cleared:
        kind === "entry" ||
        kind === "chest" ||
        kind === "shop" ||
        kind === "shrine" ||
        kind === "npc",
      locked: false,
      enemiesSpawned: false,
      waveIndex: 0,
      waveCount: kind === "combat" ? 2 : 0,
      pillarDamage: pillars.map(() => 0),
      tables,
      chests,
      shrines,
      npcs,
      corpses: [],
      shopItems,
      breakables: [],
      pickups: [],
      decals: [],
      secretWall: null,
      elevatorOpen: false,
    };

    room.breakables = filterClearBreakables(breakables, room);
    return room;
  });

  const secretRoomId = attachEnterableSecretRoom(rooms, chamber, seed, rng, nextPropId);
  const shopRoomId = shopNode ? shopNode.id : 0;
  const shrineRoomId = shrineNode ? shrineNode.id : null;
  const npcRoomId = npcNode ? npcNode.id : null;

  return {
    chamber,
    name: CHAMBER_NAMES[chamber],
    seed,
    bossEncounter,
    shopDiscountApplied: hasShopDiscount,
    rooms,
    entryRoomId: 0,
    bossRoomId,
    shopRoomId,
    secretRoomId,
    shrineRoomId,
    npcRoomId,
  };
}
