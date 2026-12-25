import { GUNS, PASSIVES, pickChestRarity, pickLootGun, pickLootPassive } from "./catalog.ts";
import {
  BOSS_ROOM_COLS,
  BOSS_ROOM_ROWS,
  BREAKABLE_HP,
  CHAMBER_NAMES,
  CHEST_BREAK_HP,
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
  BreakableState,
  ChamberFloor,
  ChestState,
  Direction,
  DoorConnection,
  GunId,
  PassiveId,
  RectBox,
  RoomData,
  RoomKind,
  ShopItemState,
  TableState,
  TileRect,
} from "./types.ts";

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

function getShopCounterBox(room: Pick<RoomData, "width">): RectBox {
  const counterW = TILE_SIZE * 6.5;
  const counterH = TILE_SIZE * 0.9;
  return {
    x: room.width * 0.5 - counterW * 0.5,
    y: TILE_SIZE * 3.2,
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

export function isCircleClearOfRoomObstacles(
  room: Pick<RoomData, "width" | "height" | "pillarBoxes" | "pitBoxes">,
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

function tileRectToBox(rect: TileRect): RectBox {
  return {
    x: rect.col * TILE_SIZE,
    y: rect.row * TILE_SIZE,
    w: rect.w * TILE_SIZE,
    h: rect.h * TILE_SIZE,
  };
}

function buildFloorTree(rng: () => number, roomCount: number): GraphNode[] {
  const nodes: GraphNode[] = [{ id: 0, gridX: 0, gridY: 0, neighbors: [] }];
  const occupied = new Map<string, number>([["0,0", 0]]);

  let guard = 0;
  while (nodes.length < roomCount && guard < 200) {
    guard += 1;
    // Slight bias toward later nodes produces longer corridors so Boss sits meaningfully far from Entry
    const parentIdx =
      rng() < 0.62 ? Math.floor(rng() * nodes.length) : Math.max(0, nodes.length - 1);
    const parent = nodes[parentIdx];
    if (!parent) {
      continue;
    }
    const dirOrder = [...DIRECTIONS];
    for (let i = dirOrder.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = dirOrder[i];
      const swap = dirOrder[j];
      if (tmp && swap) {
        dirOrder[i] = swap;
        dirOrder[j] = tmp;
      }
    }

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

interface CombatTemplateResult {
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
    broken: false,
  };
}

function buildCombatTemplate(templateIndex: number, nextId: () => number): CombatTemplateResult {
  switch (templateIndex % 4) {
    case 0: {
      // 4-pillar arena with two flanking wooden tables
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
        { id: nextId(), x: 3.5 * TILE_SIZE, y: 3.5 * TILE_SIZE, hp: BREAKABLE_HP, broken: false },
        { id: nextId(), x: 20.5 * TILE_SIZE, y: 3.5 * TILE_SIZE, hp: BREAKABLE_HP, broken: false },
        { id: nextId(), x: 3.5 * TILE_SIZE, y: 10.5 * TILE_SIZE, hp: BREAKABLE_HP, broken: false },
        { id: nextId(), x: 20.5 * TILE_SIZE, y: 10.5 * TILE_SIZE, hp: BREAKABLE_HP, broken: false },
      ];
      return { pits: [], pillars, tables, breakables };
    }
    case 1: {
      // Central wooden table barricade
      const pillars: TileRect[] = [
        { col: 4, row: 6, w: 2, h: 2 },
        { col: 18, row: 6, w: 2, h: 2 },
      ];
      const tables: TableState[] = [
        createTableState(nextId(), 9 * TILE_SIZE, 7 * TILE_SIZE, "vertical", "east"),
        createTableState(nextId(), 15 * TILE_SIZE, 7 * TILE_SIZE, "vertical", "west"),
        createTableState(nextId(), 12 * TILE_SIZE, 5.5 * TILE_SIZE, "horizontal", "south"),
      ];
      const breakables: BreakableState[] = [
        { id: nextId(), x: 7 * TILE_SIZE, y: 3.8 * TILE_SIZE, hp: BREAKABLE_HP, broken: false },
        { id: nextId(), x: 17 * TILE_SIZE, y: 10.2 * TILE_SIZE, hp: BREAKABLE_HP, broken: false },
      ];
      return { pits: [], pillars, tables, breakables };
    }
    case 2: {
      // Twin-pit skirmish (2-tile-wide pits so dodge-roll cleanly leaps across; clear of doors & center)
      const pits: TileRect[] = [
        { col: 5, row: 4, w: 2, h: 6 },
        { col: 17, row: 4, w: 2, h: 6 },
      ];
      const tables: TableState[] = [
        createTableState(nextId(), 12 * TILE_SIZE, 5.2 * TILE_SIZE, "horizontal", "south"),
        createTableState(nextId(), 12 * TILE_SIZE, 9.2 * TILE_SIZE, "horizontal", "north"),
      ];
      const breakables: BreakableState[] = [
        { id: nextId(), x: 3 * TILE_SIZE, y: 3.5 * TILE_SIZE, hp: BREAKABLE_HP, broken: false },
        { id: nextId(), x: 21 * TILE_SIZE, y: 10.5 * TILE_SIZE, hp: BREAKABLE_HP, broken: false },
      ];
      return { pits, pillars: [], tables, breakables };
    }
    default: {
      // Library cover hall
      const pillars: TileRect[] = [
        { col: 7, row: 4, w: 1, h: 2 },
        { col: 16, row: 4, w: 1, h: 2 },
        { col: 7, row: 8, w: 1, h: 2 },
        { col: 16, row: 8, w: 1, h: 2 },
      ];
      const tables: TableState[] = [
        createTableState(nextId(), 12 * TILE_SIZE, 7 * TILE_SIZE, "horizontal", "south"),
        createTableState(nextId(), 4.5 * TILE_SIZE, 7 * TILE_SIZE, "vertical", "east"),
      ];
      const breakables: BreakableState[] = [
        { id: nextId(), x: 19.5 * TILE_SIZE, y: 4 * TILE_SIZE, hp: BREAKABLE_HP, broken: false },
        { id: nextId(), x: 19.5 * TILE_SIZE, y: 10 * TILE_SIZE, hp: BREAKABLE_HP, broken: false },
        { id: nextId(), x: 4.5 * TILE_SIZE, y: 4 * TILE_SIZE, hp: BREAKABLE_HP, broken: false },
      ];
      return { pits: [], pillars, tables, breakables };
    }
  }
}

function buildShopItems(
  chamber: 1 | 2 | 3,
  hasShopDiscount: boolean,
  rng: () => number,
  nextId: () => number,
  ownedGuns: readonly GunId[] = [],
  ownedPassives: readonly PassiveId[] = [],
): ShopItemState[] {
  const applyPrice = (base: number): number =>
    hasShopDiscount ? Math.max(1, Math.round(base * PILOT_SHOP_DISCOUNT)) : base;

  const specialRoll = rng();
  const baseY = 8.4 * TILE_SIZE;
  const items: ShopItemState[] = [
    {
      id: nextId(),
      x: 6.5 * TILE_SIZE,
      y: baseY,
      kind: "key",
      label: "Key",
      price: applyPrice(25),
      purchased: false,
    },
    {
      id: nextId(),
      x: 10 * TILE_SIZE,
      y: baseY,
      kind: "heart",
      label: "Full Heart",
      price: applyPrice(20),
      purchased: false,
    },
    {
      id: nextId(),
      x: 13.5 * TILE_SIZE,
      y: baseY,
      kind: "blank",
      label: "Blank",
      price: applyPrice(15),
      purchased: false,
    },
  ];

  if (specialRoll < 0.45) {
    const gunId = pickLootGun(pickChestRarity(chamber, rng), ownedGuns, rng);
    items.push({
      id: nextId(),
      x: 17 * TILE_SIZE,
      y: baseY,
      kind: "gun",
      label: GUNS[gunId].name,
      price: applyPrice(40),
      gunId,
      purchased: false,
    });
  } else if (specialRoll < 0.8) {
    const passiveId = pickLootPassive(pickChestRarity(chamber, rng), ownedPassives, rng);
    items.push({
      id: nextId(),
      x: 17 * TILE_SIZE,
      y: baseY,
      kind: "passive",
      label: PASSIVES[passiveId].name,
      price: applyPrice(40),
      passiveId,
      purchased: false,
    });
  } else {
    items.push({
      id: nextId(),
      x: 17 * TILE_SIZE,
      y: baseY,
      kind: "ammo",
      label: "Ammo Box",
      price: applyPrice(35),
      purchased: false,
    });
  }

  return items;
}

export function generateChamberFloor(
  chamber: 1 | 2 | 3,
  seed: number,
  hasShopDiscount = false,
  ownedGuns: readonly GunId[] = [],
  ownedPassives: readonly PassiveId[] = [],
): ChamberFloor {
  const rng = createRng(seed ^ (chamber * 0x9e3779b1));
  const nodes = buildFloorTree(rng, 9);
  const distances = computeDistances(nodes, 0);

  // Pick boss node at maximum graph distance from entry (in a tree, max-distance node is always a leaf)
  let bossRoomId = nodes.length - 1;
  let maxDist = -1;
  for (const node of nodes) {
    const d = distances[node.id] ?? 0;
    if (node.id !== 0 && d > maxDist) {
      maxDist = d;
      bossRoomId = node.id;
    }
  }

  const mainPath = new Set<number>(computePathToRoot(nodes, 0, bossRoomId));
  const remaining = nodes.filter((n) => n.id !== 0 && n.id !== bossRoomId);

  // Prefer leaves off the main path for shop and chest rooms; combat rooms anchor the main path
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
  const shopNode = specialOrder[0];
  const gunChestNode = specialOrder[1];
  const passiveChestNode = specialOrder[2];

  const kindById = new Map<number, RoomKind>();
  const chestKindById = new Map<number, "gun" | "passive">();
  kindById.set(0, "entry");
  kindById.set(bossRoomId, "boss");
  if (shopNode) {
    kindById.set(shopNode.id, "shop");
  }
  if (gunChestNode) {
    kindById.set(gunChestNode.id, "chest");
    chestKindById.set(gunChestNode.id, "gun");
  }
  if (passiveChestNode) {
    kindById.set(passiveChestNode.id, "chest");
    chestKindById.set(passiveChestNode.id, "passive");
  }
  for (const node of nodes) {
    if (!kindById.has(node.id)) {
      kindById.set(node.id, "combat");
    }
  }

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

    let pits: readonly TileRect[] = [];
    let pillars: readonly TileRect[] = [];
    let tables: TableState[] = [];
    const chests: ChestState[] = [];
    let shopItems: ShopItemState[] = [];
    let breakables: BreakableState[] = [];
    const chestRewardKind = chestKindById.get(node.id);

    if (kind === "combat") {
      const tpl = buildCombatTemplate(combatCounter + chamber - 1, nextPropId);
      combatCounter += 1;
      pits = tpl.pits;
      pillars = tpl.pillars;
      tables = tpl.tables;
      breakables = tpl.breakables;
    } else if (kind === "chest") {
      const rarity = pickChestRarity(chamber, roomRng);
      chests.push({
        id: nextPropId(),
        x: width * 0.5,
        y: height * 0.5,
        rarity,
        rewardKind: chestRewardKind ?? "gun",
        opened: false,
        broken: false,
        hp: CHEST_BREAK_HP,
      });
    } else if (kind === "shop") {
      shopItems = buildShopItems(
        chamber,
        hasShopDiscount,
        roomRng,
        nextPropId,
        ownedGuns,
        ownedPassives,
      );
    } else if (kind === "boss") {
      // Four wide corner pillars for boss arena cover (clear of center & doors)
      pillars = [
        { col: 5, row: 4, w: 2, h: 2 },
        { col: 21, row: 4, w: 2, h: 2 },
        { col: 5, row: 10, w: 2, h: 2 },
        { col: 21, row: 10, w: 2, h: 2 },
      ];
    }

    const pillarBoxes = pillars.map(tileRectToBox);
    const pitBoxes = pits.map(tileRectToBox);
    const shopCounterBox = kind === "shop" ? getShopCounterBox({ width }) : null;

    return {
      id: node.id,
      gridX: node.gridX,
      gridY: node.gridY,
      kind,
      cols,
      rows,
      width,
      height,
      pits,
      pillars,
      pillarBoxes,
      pitBoxes,
      shopCounterBox,
      doors,
      hasTeleporter: kind !== "boss",
      chestRewardKind,
      seed: roomSeed,
      visited: node.id === 0,
      cleared: kind === "entry" || kind === "chest" || kind === "shop",
      locked: false,
      enemiesSpawned: false,
      tables,
      chests,
      shopItems,
      breakables,
      pickups: [],
      elevatorOpen: false,
    };
  });

  const shopRoomId = shopNode ? shopNode.id : 0;

  return {
    chamber,
    name: CHAMBER_NAMES[chamber],
    seed,
    shopDiscountApplied: hasShopDiscount,
    rooms,
    entryRoomId: 0,
    bossRoomId,
    shopRoomId,
  };
}
