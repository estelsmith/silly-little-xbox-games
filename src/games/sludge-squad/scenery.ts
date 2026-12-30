import type { WorldLayout } from "./types.ts";

/**
 * Where the trees and rocks that are not part of `WorldLayout` stand. The renderer draws them, the
 * simulation collides with them and the chase camera avoids them, all from these lists, so what is
 * seen and what is solid cannot drift apart.
 */
export interface PinePlacement {
  readonly model: "douglas-fir" | "roadside-conifer";
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly tiltX: number;
  readonly tiltZ: number;
  readonly width: number;
  readonly height: number;
  /** How far the root is sunk below the terrain, in metres. */
  readonly sink: number;
  readonly trunkRadius: number;
}

export interface RockPlacement {
  readonly shape: "cliff" | "escarpment";
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly tiltX: number;
  readonly tiltZ: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly scaleZ: number;
  /** Half extents of the solid part along the rock's own axes. A cliff is round, so they are equal. */
  readonly solidX: number;
  readonly solidZ: number;
  /** Height of the solid part above the terrain. */
  readonly solidHeight: number;
}

/** Sparse branch tips are left out: this is the part of the crown that fills the screen. */
const DENSE_CROWN_RATIO = 0.75;

/** Unscaled dense foliage cone of each tree model, measured from its mesh. */
export const PINE_CROWNS: Readonly<
  Record<PinePlacement["model"], { radius: number; bottomY: number; topY: number }>
> = {
  "douglas-fir": { radius: 2.5 * DENSE_CROWN_RATIO, bottomY: 0.56, topY: 7.2 },
  "roadside-conifer": { radius: 2.9 * DENSE_CROWN_RATIO, bottomY: 2.85, topY: 14.4 },
};

/** `cliff-boulder.glb` at scale 1: half width between knee and head height, bumps included. */
const CLIFF_SOLID_RADIUS = 3;
/** The escarpment cylinder is 1.28 wide at its sunk base and 0.84 at the top. */
const ESCARPMENT_SOLID_HALF = 0.54;
const FIR_TRUNK_RADIUS = 0.48;
const CONIFER_TRUNK_RADIUS = 0.45;
/** Room for a person between a trunk and a crate, nest or defence. */
const TREE_ROOM_M = 1;

const pineCache = new WeakMap<WorldLayout, readonly PinePlacement[]>();
const rockCache = new WeakMap<WorldLayout, readonly RockPlacement[]>();

export function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Centre line of the church highway. The world mesh, terrain, mud and footsteps all follow it. */
export function churchHighwayCenterX(z: number): number {
  // Long, overlapping blends: shorter ones bent the centre line with a 3 m radius before the gate.
  const midBlend = smoothstep(-44, -14, z) * (1 - smoothstep(-12, 15, z));
  return 12 * Math.sin((z + 20) * 0.035) * midBlend;
}

/** Every pine of a map: those in `layout.props`, the framing firs and the roadside conifers. */
export function getWorldPines(layout: WorldLayout): readonly PinePlacement[] {
  let pines = pineCache.get(layout);
  if (!pines) {
    pines = [...placeDouglasFirs(layout), ...placeRoadsideConifers(layout)];
    pineCache.set(layout, pines);
  }
  return pines;
}

/** Large rocks drawn beside the routes. `layout.boulders` are separate: those can be climbed. */
export function getWorldRocks(layout: WorldLayout): readonly RockPlacement[] {
  let rocks = rockCache.get(layout);
  if (!rocks) {
    rocks = [...placeCliffs(layout), ...placeEscarpments(layout)];
    rockCache.set(layout, rocks);
  }
  return rocks;
}

function placeDouglasFirs(layout: WorldLayout): PinePlacement[] {
  const out: PinePlacement[] = [];
  const church = layout.biomeId === "church-damned";
  const add = (
    plannedX: number,
    z: number,
    tiltX: number,
    yaw: number,
    tiltZ: number,
    width: number,
    height: number,
    sink: number,
    movable = true,
  ): void => {
    const trunkRadius = FIR_TRUNK_RADIUS * width;
    out.push({
      model: "douglas-fir",
      x: movable ? clearOfPlayPoints(layout, plannedX, z, trunkRadius + TREE_ROOM_M) : plannedX,
      z,
      yaw,
      tiltX,
      tiltZ,
      width,
      height,
      sink,
      trunkRadius,
    });
  };

  const rng = createRng(41333);
  for (const prop of layout.props) {
    if (prop.kind !== "dead-pine") continue;
    const tiltAmt = church ? 0.075 : 0.03;
    const tiltX = (rng() - 0.5) * tiltAmt;
    const tiltZ = (rng() - 0.5) * tiltAmt;
    const stretch = church ? 0.92 + rng() * 0.28 : 1;
    add(prop.x, prop.z, tiltX, prop.yaw, tiltZ, prop.scale, prop.scale * stretch, 0.14, false);
  }

  if (church) {
    // Varied, tilted firs masking the flat left concrete wall and framing the church ridge
    for (const [x, z, scale, tiltX, tiltZ] of [
      [-24, -21, 0.88, 0.08, -0.06],
      [-14.6, -9.0, 1.32, -0.06, 0.07],
      [-13.4, 2.5, 1.05, 0.07, 0.05],
      [-15.2, 11.5, 1.44, -0.05, -0.08],
      [-14.0, 24.5, 1.26, 0.06, 0.06],
      [-18.6, 50.5, 1.48, -0.06, 0.05],
      [18.8, 44.5, 1.38, 0.05, -0.06],
    ] as const) {
      const yaw = rng() * Math.PI * 2;
      add(x, z, tiltX, yaw, tiltZ, scale, scale * (0.96 + rng() * 0.24), 0.18);
    }
  }

  if (layout.biomeId === "neon-motel") {
    const motelRng = createRng(43117);
    const addFir = (x: number, z: number, scale: number): void => {
      const tiltX = (motelRng() - 0.5) * 0.05;
      const yaw = motelRng() * Math.PI * 2;
      const tiltZ = (motelRng() - 0.5) * 0.05;
      add(x, z, tiltX, yaw, tiltZ, scale, scale * (0.95 + motelRng() * 0.25), 0.18);
    };
    // Northern horizon clusters framing the sunrise corridor, saplings in front of old growth
    // (3 tiers per grove trims far fog-occluded >90m conifers for peak Cataclysm triangle headroom)
    for (const gx of [-60, -45, -32, -21, 21, 33, 46, 60] as const) {
      for (let k = 0; k < 3; k += 1) {
        const x = gx + (motelRng() - 0.5) * 10.5;
        if (Math.abs(x) < 13.5) continue;
        const z = 65 + k * 7.4 + motelRng() * 7.5;
        const scale =
          k === 0
            ? 0.78 + motelRng() * 0.42
            : k === 1
              ? 1.22 + motelRng() * 0.55
              : 1.54 + motelRng() * 0.65;
        addFir(x, z, scale);
      }
    }
    // Irregular flanking groves along the west and east valley approaches
    for (let z = -32; z <= 54; z += 10.5) {
      for (const side of [-1, 1] as const) {
        const baseDist = z > 14 ? 27.5 : 17.5;
        const clusterCount = motelRng() > 0.5 ? 2 : 1;
        for (let c = 0; c < clusterCount; c += 1) {
          const x = side * (baseDist + c * 6.5 + motelRng() * 9.5);
          const pz = z + (motelRng() - 0.5) * 4.5;
          addFir(x, pz, c === 0 ? 0.85 + motelRng() * 0.9 : 1.35 + motelRng() * 0.7);
        }
      }
    }
  }
  return out;
}

/** Layered irregular groves of saplings, mid-size and old-growth trees along the church highway. */
function placeRoadsideConifers(layout: WorldLayout): PinePlacement[] {
  if (layout.biomeId !== "church-damned") {
    return [];
  }
  const out: PinePlacement[] = [];
  const rng = createRng(41809);
  const add = (
    plannedX: number,
    z: number,
    width: number,
    height: number,
    tilt: number,
    sink: number,
  ): void => {
    const tiltX = (rng() - 0.5) * tilt;
    const yaw = rng() * Math.PI * 2;
    const tiltZ = (rng() - 0.5) * tilt;
    const trunkRadius = CONIFER_TRUNK_RADIUS * width;
    out.push({
      model: "roadside-conifer",
      x: clearOfPlayPoints(layout, plannedX, z, trunkRadius + TREE_ROOM_M),
      z,
      yaw,
      tiltX,
      tiltZ,
      width,
      height,
      sink,
      trunkRadius,
    });
  };
  for (let z = -40; z <= 76; z += 5) {
    const roadX = z <= 36 ? churchHighwayCenterX(z) : 0;
    const clearHalf = z <= 36 ? 9.8 : 24.5;
    for (const side of [-1, 1] as const) {
      for (let row = 0; row < 3; row += 1) {
        if (row === 2 && rng() < 0.35) continue;
        const x = roadX + side * (clearHalf + row * 7.8 + rng() * 9.5);
        const pz = z + (rng() - 0.5) * 5.2;
        const height =
          row === 0 ? 0.52 + rng() * 0.78 : row === 1 ? 0.95 + rng() * 0.9 : 1.35 + rng() * 0.85;
        const width = height * (0.76 + rng() * 0.38);
        add(x, pz, width, height, 0.08, 0.5);
      }
    }
  }
  // Misty valley groves in clustered height tiers around St. Godard's spire
  for (const gx of [-68, -52, -36, -21, -13, 13, 22, 37, 53, 69] as const) {
    for (let k = 0; k < 4; k += 1) {
      const x = gx + (rng() - 0.5) * 11.5;
      if (Math.abs(x) < 10.5) continue;
      const z = 80 + k * 12.5 + rng() * 14;
      const height =
        k === 0 ? 0.62 + rng() * 0.55 : k === 1 ? 1.05 + rng() * 0.72 : 1.48 + rng() * 0.82;
      const width = height * (0.78 + rng() * 0.36);
      add(x, z, width, height, 0.07, 1);
    }
  }
  return out;
}

/** Slides a planned tree or rock outwards until it covers no place people fight, build or loot. */
function clearOfPlayPoints(
  layout: WorldLayout,
  plannedX: number,
  z: number,
  reach: number,
): number {
  const covers = (x: number, px: number, pz: number, clear: number): boolean =>
    Math.hypot(px - x, pz - z) < reach + clear;
  const blocked = (x: number): boolean =>
    covers(
      x,
      layout.extractionCenter.x,
      layout.extractionCenter.z,
      layout.extractionCenter.radius,
    ) ||
    layout.fortificationSlots.some((p) => covers(x, p.x, p.z, 2)) ||
    layout.nestSpawns.some((p) => covers(x, p.x, p.z, 2.5)) ||
    [
      ...layout.crateSpawns,
      ...layout.barrelSpawns,
      ...layout.fuelCanSpawns,
      ...layout.winchAnchors,
      ...layout.wreckedCars,
      ...layout.sandbagBunkers,
      layout.sludgeSeedSpawn,
    ].some((p) => covers(x, p.x, p.z, 1));
  let x = plannedX;
  while (blocked(x)) x += Math.sign(plannedX);
  return x;
}

function placeCliffs(layout: WorldLayout): RockPlacement[] {
  const { biomeId } = layout;
  const out: RockPlacement[] = [];
  const rng = createRng(
    biomeId === "church-damned" ? 51203 : biomeId === "neon-motel" ? 51307 : 51109,
  );
  const add = (plannedX: number, z: number, sx: number, sy: number, sz: number): void => {
    const x = clearOfPlayPoints(layout, plannedX, z, Math.max(sx, sz) * CLIFF_SOLID_RADIUS);
    const solid = ((sx + sz) / 2) * CLIFF_SOLID_RADIUS;
    const tiltX = (rng() - 0.5) * 0.08;
    const yaw = rng() * Math.PI * 2;
    const tiltZ = (rng() - 0.5) * 0.08;
    out.push({
      shape: "cliff",
      x,
      z,
      yaw,
      tiltX,
      tiltZ,
      scaleX: sx,
      scaleY: sy,
      scaleZ: sz,
      solidX: solid,
      solidZ: solid,
      solidHeight: 3.2 * sy,
    });
  };

  if (biomeId === "church-damned") {
    // Mossy basalt embankments lining the highway shoulders and church cloister flanks
    for (let z = -34; z <= 32; z += 11) {
      const roadX = churchHighwayCenterX(z);
      for (const side of [-1, 1] as const) {
        const x = roadX + side * (16.5 + rng() * 9.5);
        const cz = z + (rng() - 0.5) * 3.5;
        if (Math.abs(cz - 16) < 4.5 && Math.abs(x) < 16) continue;
        const sx = 1.45 + rng() * 0.95;
        const sy = 1.0 + rng() * 0.7;
        add(x, cz, sx, sy, 1.35 + rng() * 0.85);
      }
    }
    for (const [x, z, sx, sy, sz] of [
      [-27, 42, 1.9, 1.35, 1.8],
      [27, 42, 1.9, 1.35, 1.8],
      [-30, 56, 2.2, 1.65, 2.1],
      [30, 56, 2.2, 1.65, 2.1],
      [-28, 70, 2.4, 1.85, 2.2],
      [28, 70, 2.4, 1.85, 2.2],
      [-19, 77, 1.8, 1.35, 1.7],
      [19, 77, 1.8, 1.35, 1.7],
    ] as const) {
      add(x, z, sx, sy, sz);
    }
  } else if (biomeId === "neon-motel") {
    // Craggy roadside embankments, motel outer flanks and northern canyon rocks (kept few: triangles)
    for (let z = -30; z <= 14; z += 14.5) {
      for (const side of [-1, 1] as const) {
        const x = side * (16 + rng() * 10.5);
        const cz = z + (rng() - 0.5) * 3.5;
        const sx = 1.4 + rng() * 0.85;
        const sy = 0.98 + rng() * 0.65;
        add(x, cz, sx, sy, 1.35 + rng() * 0.8);
      }
    }
    for (const [x, z, sx, sy, sz] of [
      [-31, 28, 2.0, 1.5, 1.9],
      [31, 28, 2.0, 1.5, 1.9],
      [-22, 68, 2.1, 1.55, 2.0],
      [22, 68, 2.1, 1.55, 2.0],
    ] as const) {
      add(x, z, sx, sy, sz);
    }
  } else {
    // Mossy basalt shelves breaking up the concrete perimeter walls and bog margins
    for (const [x, z, sx, sy, sz] of [
      [-42, 62, 2.2, 1.65, 1.9],
      [-26, 63, 1.95, 1.45, 1.8],
      [-12, 64, 1.65, 1.2, 1.6],
      [14, 64, 1.75, 1.25, 1.65],
      [28, 63, 2.1, 1.55, 1.9],
      [44, 62, 2.3, 1.7, 2.0],
      [-46, 36, 2.0, 1.45, 1.9],
      [46, 36, 2.0, 1.45, 1.9],
      [-46, 8, 1.9, 1.35, 1.8],
      [46, 8, 1.9, 1.35, 1.8],
      [-44, -22, 1.85, 1.3, 1.75],
      [44, -22, 1.85, 1.3, 1.75],
    ] as const) {
      add(x, z, sx, sy, sz);
    }
  }

  // Outpost ridge outcrops beside the gate and flanks, seen from the hub in every operation
  for (const [x, z, sx, sy, sz] of [
    [-31, -56, 1.55, 1.15, 1.5],
    [27, -56, 1.55, 1.15, 1.5],
    [-32, -74, 1.65, 1.2, 1.6],
    [27, -74, 1.65, 1.2, 1.6],
    [-26, -34, 1.95, 1.4, 1.8],
    [26, -34, 1.95, 1.4, 1.8],
  ] as const) {
    add(x, z, sx, sy, sz);
  }
  return out;
}

/** Low broad mossy-slate embankments behind the church highway shoulders. */
function placeEscarpments(layout: WorldLayout): RockPlacement[] {
  if (layout.biomeId !== "church-damned") {
    return [];
  }
  const out: RockPlacement[] = [];
  const rng = createRng(41711);
  const add = (
    plannedX: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    tiltX: number,
    yaw: number,
    tiltZ: number,
  ): void => {
    const reach = Math.max(sx, sz) * ESCARPMENT_SOLID_HALF;
    out.push({
      shape: "escarpment",
      x: clearOfPlayPoints(layout, plannedX, z, reach),
      z,
      yaw,
      tiltX,
      tiltZ,
      scaleX: sx,
      scaleY: sy,
      scaleZ: sz,
      solidX: sx * ESCARPMENT_SOLID_HALF,
      solidZ: sz * ESCARPMENT_SOLID_HALF,
      solidHeight: sy * 0.7,
    });
  };
  for (let z = -38; z <= 32; z += 10.5) {
    const roadX = churchHighwayCenterX(z);
    for (const side of [-1, 1] as const) {
      const x = roadX + side * (21.5 + rng() * 12);
      const cz = z + (rng() - 0.5) * 4;
      if (Math.abs(cz - 16) < 4.5 && Math.abs(x) < 16) continue;
      const sy = 2.8 + rng() * 2.2;
      const sx = 9 + rng() * 5.5;
      const sz = 8 + rng() * 5;
      const tiltX = (rng() - 0.5) * 0.1;
      const yaw = rng() * Math.PI * 2;
      add(x, cz, sx, sy, sz, tiltX, yaw, (rng() - 0.5) * 0.1);
    }
  }
  for (const [x, z, sx, sy, sz] of [
    [-40, 48, 13, 3.8, 12],
    [40, 48, 13, 3.8, 12],
    [-44, 68, 14, 4.4, 13],
    [44, 68, 14, 4.4, 13],
  ] as const) {
    add(x, z, sx, sy, sz, 0, rng() * Math.PI * 2, 0);
  }
  return out;
}
