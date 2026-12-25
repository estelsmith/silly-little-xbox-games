import type { RegionId, StripId } from "../contracts.ts";
import { INK, type InkName, overprint, type Plate, plateColor } from "./palette.ts";
import { fillGouge } from "./paperCut.ts";
import { type ArtSheet, box, gouge, oval, type Press } from "./press.ts";

export type SceneryId = RegionId | "finale";

/** Period of every scrolling strip. The right edge continues at the left one. */
const W = 1344;

interface Scenery {
  /** Sky roller: top, middle, horizon. */
  readonly sky: readonly [Plate, Plate, Plate];
  readonly cloud: Plate;
  /** Air between us and the landmark. */
  readonly haze: number;
  readonly farHill: Plate;
  readonly nearHill: Plate;
  readonly hillCut: Plate;
  readonly rough: number;
  readonly backSea: Plate;
  readonly backCut: InkName;
  /** Flat colour under the front wave strip; the world fills the rest of the sea with it. */
  readonly sea: InkName;
  readonly seaCut: InkName;
}

/** Far plates are thinned toward the sky, so the rafts in front keep the strongest contrast. */
const SCENERY: Readonly<Record<SceneryId, Scenery>> = {
  pippin: {
    sky: ["coral", overprint("coral", "straw", 0.72), "cream"],
    cloud: overprint("coral", "straw", 0.45),
    haze: 0.3,
    farHill: overprint("coral", "straw", 0.5),
    nearHill: overprint("coral", "card", 0.3),
    hillCut: "straw",
    rough: 1,
    backSea: overprint("teal", "foam", 0.3),
    backCut: "cream",
    sea: "teal",
    seaCut: "foam",
  },
  lights: {
    sky: ["plum", overprint("plum", "coral", 0.35), overprint("plum", "straw", 0.62)],
    cloud: overprint("plum", "ink", 0.3),
    haze: 0.34,
    farHill: overprint("plum", "card", 0.34),
    nearHill: overprint("plum", "card", 0.14),
    hillCut: overprint("plum", "straw", 0.6),
    rough: 1.4,
    backSea: overprint("dusk", "foam", 0.22),
    backCut: "straw",
    sea: "dusk",
    seaCut: "straw",
  },
  steps: {
    sky: [overprint("foam", "teal", 0.4), "foam", "cream"],
    cloud: overprint("foam", "cream", 0.65),
    haze: 0.3,
    farHill: overprint("foam", "moss", 0.35),
    nearHill: overprint("moss", "foam", 0.4),
    hillCut: "cream",
    rough: 1.7,
    backSea: overprint("teal", "foam", 0.45),
    backCut: "cream",
    sea: "teal",
    seaCut: "cream",
  },
  finale: {
    sky: ["ink", "plum", overprint("plum", "coral", 0.6)],
    cloud: overprint("plum", "ink", 0.45),
    haze: 0.3,
    farHill: overprint("plum", "coral", 0.22),
    nearHill: overprint("plum", "ink", 0.25),
    hillCut: overprint("plum", "coral", 0.6),
    rough: 2.1,
    backSea: overprint("dusk", "plum", 0.35),
    backCut: "foam",
    sea: "ink",
    seaCut: "foam",
  },
};

/** The ink to fill the sea with, below the front wave strip. */
export function seaInk(scene: SceneryId): InkName {
  return SCENERY[scene].sea;
}

/** Paints near an edge appear again one period away, so the seam never shows. */
function tiled(p: Press, x: number, reach: number, paint: () => void): void {
  const shifts = [0, ...(x - reach < 0 ? [W] : []), ...(x + reach > W ? [-W] : [])];
  for (const shift of shifts) {
    p.ctx.save();
    p.ctx.translate(shift, 0);
    paint();
    p.ctx.restore();
  }
}

/** Cut-paper skyline that repeats every W. */
function ridge(p: Press, part: string, base: number, swell: number, rough: number): number[] {
  const rng = p.rng(part);
  const waves = [2, 3, 5, 9].map((cycles, i) => ({
    cycles,
    size: (swell * (i === 0 ? 1 : 1 / (i + 0.6))) / 1.7,
    phase: rng.next() * Math.PI * 2,
  }));
  const step = 28;
  const count = W / step;
  const jags = Array.from({ length: count }, () => (rng.next() - 0.5) * 5 * rough);
  const outline: number[] = [];
  for (let i = -1; i <= count + 1; i += 1) {
    const x = i * step;
    let y = base + (jags[((i % count) + count) % count] ?? 0);
    for (const wave of waves) {
      y += Math.sin((x / W) * Math.PI * 2 * wave.cycles + wave.phase) * wave.size;
    }
    outline.push(x, y);
  }
  return outline;
}

function ridgeAt(outline: readonly number[], x: number): number {
  const i = Math.max(0, Math.min(outline.length / 2 - 2, Math.floor(x / 28) + 1));
  return ((outline[i * 2 + 1] ?? 0) + (outline[i * 2 + 3] ?? 0)) / 2;
}

function sky(p: Press, scenery: Scenery): void {
  const { ctx } = p;
  const roller = ctx.createLinearGradient(0, 0, 0, 540);
  roller.addColorStop(0, plateColor(scenery.sky[0]));
  roller.addColorStop(0.5, plateColor(scenery.sky[1]));
  roller.addColorStop(1, plateColor(scenery.sky[2]));
  ctx.fillStyle = roller;
  ctx.fillRect(0, 0, W, 560);
  // Roller chatter: long flat lens cuts, thinning toward the horizon.
  const rng = p.rng("chatter");
  ctx.fillStyle = plateColor(scenery.sky[2]);
  for (let i = 0; i < 64; i += 1) {
    const x = rng.next() * W;
    const y = 14 + rng.next() * rng.next() * 470;
    const length = 60 + rng.next() * 120;
    ctx.globalAlpha = 0.16 + rng.next() * 0.16;
    tiled(p, x, length, () => {
      fillGouge(ctx, x, y, length, 1.6 + rng.next() * 1.4, 0);
    });
  }
  ctx.globalAlpha = 1;
  for (let i = 0; i < 5; i += 1) {
    const x = (i + 0.25 + rng.next() * 0.5) * (W / 5);
    const y = 70 + rng.next() * 190;
    const w = 90 + rng.next() * 80;
    tiled(p, x, w + 20, () => {
      const outline = [
        x - w,
        y + 14,
        x - w * 0.72,
        y - 6,
        x - w * 0.36,
        y - 9,
        x - w * 0.16,
        y - 29,
        x + w * 0.2,
        y - 32,
        x + w * 0.4,
        y - 12,
        x + w * 0.76,
        y - 10,
        x + w,
        y + 12,
        x + w * 0.4,
        y + 20,
        x - w * 0.4,
        y + 19,
      ];
      p.flat(`cloud${String(i)}`, outline, scenery.cloud, 2, 2);
      p.gouged(`cloud${String(i)}`, outline, {
        ...gouge("cream", 0.03, 13, 42, 2.4, 0.4),
        ink: scenery.sky[1],
      });
    });
  }
}

function hills(p: Press, scene: SceneryId, scenery: Scenery): void {
  for (const [part, base, swell, plate] of [
    ["far", 56, 34, scenery.farHill],
    ["near", 100, 26, scenery.nearHill],
  ] as const) {
    const top = ridge(p, part, base, swell, scenery.rough);
    p.flat(part, [...top, W + 28, 164, -28, 164], plate, 0, 0);
    // Contour cuts follow the slope: terraces in the Steps, ploughed furrows elsewhere.
    const rng = p.rng(`${part}cuts`);
    const rows = scene === "steps" ? 4 : 3;
    p.ctx.fillStyle = plateColor(scenery.hillCut);
    p.ctx.globalAlpha = part === "far" ? 0.45 : 0.6;
    for (let row = 0; row < rows; row += 1) {
      for (let x = 20; x < W; x += scene === "steps" ? 34 : 46) {
        if (rng.next() > (scene === "steps" ? 0.86 : 0.55)) continue;
        const px = x + rng.next() * 12;
        const lean = (ridgeAt(top, px + 20) - ridgeAt(top, px - 20)) / 40;
        const y = ridgeAt(top, px) + 11 + row * 15;
        const length = (scene === "steps" ? 32 : 26) * (0.7 + rng.next() * 0.5);
        tiled(p, px, length, () => {
          fillGouge(p.ctx, px, y, length, 2.6 - row * 0.4, Math.atan(lean));
        });
      }
    }
    p.ctx.globalAlpha = 1;
  }
}

// ------------------------------------------------------------------ orchard rows
/** Knee-deep fruit tree: one dark crown with a single crescent of light. */
function appleTree(p: Press, part: string, x: number, y: number, s: number, crown: Plate): void {
  const trunk = overprint("plum", "coral", 0.25);
  p.ribbon(
    `${part}trunk`,
    [x, y + 2, x - 2 * s, y - 28 * s, x + 2 * s, y - 52 * s],
    11 * s,
    7 * s,
    null,
    {
      key: trunk,
    },
  );
  p.ribbon(`${part}limb`, [x, y - 26 * s, x + 16 * s, y - 46 * s], 6 * s, 3 * s, null, {
    key: trunk,
  });
  p.flat(part, oval(x, y - 76 * s, 40 * s, 36 * s, 11), crown, 4 * s, 2);
  p.flat(
    `${part}light`,
    [
      x - 32 * s,
      y - 66 * s,
      x - 29 * s,
      y - 90 * s,
      x - 10 * s,
      y - 107 * s,
      x + 8 * s,
      y - 108 * s,
      x - 12 * s,
      y - 96 * s,
      x - 22 * s,
      y - 82 * s,
    ],
    "straw",
    1,
    0,
  );
  for (const [i, spot] of [
    [6, -66],
    [22, -84],
    [-10, -78],
    [24, -58],
    [2, -92],
    [-16, -56],
  ].entries()) {
    const [dx = 0, dy = 0] = spot;
    p.cut(`${part}fruit${String(i)}`, oval(x + dx * s, y + dy * s, 5.4 * s, 5.6 * s, 7), "coral", {
      c: 0,
      jitter: 0.4,
    });
  }
}

/** Bare drowned tree hung with candle jars. */
function lanternTree(p: Press, part: string, x: number, y: number, s: number, wood: Plate): void {
  const side = p.rng(part).next() > 0.5 ? 1 : -1;
  const at = (dx: number): number => x + dx * side * s;
  p.ribbon(
    `${part}trunk`,
    [at(0), y + 2, at(6), y - 50 * s, at(-6), y - 104 * s, at(8), y - 142 * s],
    13 * s,
    3 * s,
    null,
    { key: wood },
  );
  p.ribbon(
    `${part}a`,
    [at(3), y - 62 * s, at(34), y - 86 * s, at(52), y - 80 * s],
    7 * s,
    2.6 * s,
    null,
    { key: wood },
  );
  p.ribbon(
    `${part}b`,
    [at(-4), y - 96 * s, at(-30), y - 114 * s, at(-42), y - 106 * s],
    6 * s,
    2.4 * s,
    null,
    { key: wood },
  );
  for (const [i, spot] of [
    [51, -80],
    [28, -82],
    [-41, -106],
  ].entries()) {
    const [dx = 0, dy = 0] = spot;
    const jx = at(dx);
    const jy = y + dy * s;
    p.ribbon(`${part}cord${String(i)}`, [jx, jy, jx, jy + 13 * s], 1.8, 1.8, null, { key: wood });
    p.flat(`${part}jar${String(i)}`, box(jx - 6 * s, jy + 12 * s, 12 * s, 16 * s), wood, 0.6, 0);
    p.flat(
      `${part}flame${String(i)}`,
      box(jx - 3.4 * s, jy + 15 * s, 6.8 * s, 10 * s),
      "straw",
      0.6,
      0,
    );
  }
}

/** Wall of a flooded terrace with a poplar row and a spill of water. */
function terrace(p: Press, part: string, x: number, y: number, s: number, leaf: Plate): void {
  const stone = overprint("teal", "foam", 0.34);
  for (const [i, dx] of [-56, -26, 34, 62].entries()) {
    const h = (i % 2 === 0 ? 92 : 76) * s;
    const tx = x + dx * s;
    p.flat(
      `${part}tree${String(i)}`,
      [
        tx - 4 * s,
        y - 34 * s,
        tx - 13 * s,
        y - 34 * s - h * 0.34,
        tx,
        y - 34 * s - h,
        tx + 12 * s,
        y - 34 * s - h * 0.36,
        tx + 4 * s,
        y - 34 * s,
      ],
      leaf,
      1.4,
      1,
    );
    p.flat(
      `${part}treelight${String(i)}`,
      [
        tx - 9 * s,
        y - 34 * s - h * 0.32,
        tx - 1 * s,
        y - 34 * s - h * 0.88,
        tx - 4 * s,
        y - 34 * s - h * 0.36,
      ],
      overprint("moss", "straw", 0.6),
      0.8,
      0,
    );
  }
  const wall = [
    x - 84 * s,
    y - 38 * s,
    x + 86 * s,
    y - 36 * s,
    x + 80 * s,
    y + 4,
    x - 78 * s,
    y + 4,
  ];
  p.flat(part, wall, stone, 2, 1);
  p.gouged(part, wall, { ...gouge("foam", 0, 11, 24, 2, 0.45), ink: "foam" });
  p.flat(
    `${part}fall`,
    [x - 8 * s, y - 39 * s, x + 18 * s, y - 38 * s, x + 24 * s, y + 4, x - 13 * s, y + 4],
    "cream",
    1.5,
    1,
  );
  for (const dx of [-3, 6, 14]) {
    p.ribbon(
      `${part}drop${String(dx)}`,
      [x + dx * s, y - 30 * s, x + dx * 1.15 * s, y],
      2.6,
      1.2,
      null,
      { key: stone },
    );
  }
}

/** Mooring posts and slack chain, all leading to the Stopper. */
function chainPost(p: Press, part: string, x: number, y: number, s: number, wood: Plate): void {
  p.flat(
    part,
    [
      x - 12 * s,
      y + 3,
      x - 8 * s,
      y - 88 * s,
      x + 2 * s,
      y - 100 * s,
      x + 11 * s,
      y - 86 * s,
      x + 14 * s,
      y + 3,
    ],
    wood,
    1.4,
    1,
  );
  p.flat(
    `${part}light`,
    [x - 7 * s, y - 10, x - 5 * s, y - 80 * s, x - 1 * s, y - 86 * s, x - 2 * s, y - 20],
    overprint("plum", "coral", 0.55),
    0.6,
    0,
  );
  const span = 112;
  for (let i = 0; i < 7; i += 1) {
    const t = (i + 0.5) / 7;
    const lx = x + t * span;
    const ly = y - 74 * s + Math.sin(t * Math.PI) * 40;
    p.ctx.strokeStyle = plateColor(wood);
    p.ctx.lineWidth = 3.4;
    p.ctx.beginPath();
    p.ctx.ellipse(lx, ly, 9, i % 2 === 0 ? 5.6 : 2.6, Math.cos(t * Math.PI) * 0.6, 0, Math.PI * 2);
    p.ctx.stroke();
  }
}

function orchard(p: Press, scene: SceneryId): void {
  const rows =
    scene === "finale"
      ? ([[12, 176, 0.92, 0]] as const)
      : ([
          [scene === "steps" ? 8 : 14, 156, 0.72, 0.42],
          [scene === "steps" ? 7 : 9, 188, scene === "steps" ? 1.15 : 1.06, 0.12],
        ] as const);
  rows.forEach(([count, y, s, thin], row) => {
    const rng = p.rng(`row${String(row)}`);
    for (let i = 0; i < count; i += 1) {
      // Planted in rows, so the spacing is nearly regular.
      const x =
        scene === "finale"
          ? i * 112 + 20
          : (i + 0.5 + (rng.next() - 0.5) * (scene === "steps" ? 0.08 : 0.3)) * (W / count);
      const size = s * (scene === "finale" ? 1 : 0.92 + rng.next() * 0.16);
      const part = `tree${String(row)}-${String(i)}`;
      tiled(p, x, 130, () => {
        if (scene === "pippin") {
          appleTree(p, part, x, y, size, overprint("moss", "straw", 0.1 + thin));
        } else if (scene === "lights") {
          lanternTree(p, part, x, y, size, overprint("ink", "plum", 0.45 + thin));
        } else if (scene === "steps") {
          terrace(p, part, x, y, size, overprint("moss", "foam", 0.05 + thin));
        } else {
          chainPost(p, part, x, y, size, overprint("ink", "plum", 0.35));
        }
      });
    }
    // Broken reflections where the trunks meet the water.
    p.ctx.fillStyle = plateColor(SCENERY[scene].hillCut);
    for (let i = 0; i < 30; i += 1) {
      const x = rng.next() * W;
      const length = 18 + rng.next() * 34;
      const fy = y + 3 + rng.next() * 6;
      tiled(p, x, length, () => {
        fillGouge(p.ctx, x, fy, length, 1.7, 0);
      });
    }
  });
}

// ------------------------------------------------------------------ landmarks
function fruitMarket(p: Press): void {
  const wood = overprint("mustard", "straw", 0.25);
  const dark = overprint("plum", "ink", 0.25);
  const ladder = (part: string, x0: number, x1: number, top: number): void => {
    for (const side of [-1, 1]) {
      p.ribbon(
        `${part}rail${String(side)}`,
        [x0 + side * 15, 418, x1 + side * 8, top],
        8,
        6,
        wood,
        { c: 1.7, key: dark },
      );
    }
    for (let y = top + 18; y < 410; y += 24) {
      const t = (418 - y) / (418 - top);
      const x = x0 + (x1 - x0) * t;
      const half = 15 - 7 * t;
      p.ribbon(`${part}rung${String(y)}`, [x - half, y, x + half, y], 4, 4, null, { key: dark });
    }
  };
  ladder("a", 66, 196, 22);
  ladder("b", 398, 262, 40);
  ladder("c", 236, 232, 4);
  const stall = (part: string, x: number, y: number, w: number, cloth: InkName): void => {
    p.cut(`${part}post`, box(x + 6, y - 52, 6, 54), wood, { c: 1.6, key: dark });
    p.cut(`${part}post2`, box(x + w - 12, y - 52, 6, 54), wood, { c: 1.6, key: dark });
    p.cut(`${part}floor`, box(x - 8, y, w + 16, 11), wood, { c: 2.2, key: dark });
    const stripes = Math.round(w / 18);
    for (let i = 0; i < stripes; i += 1) {
      const sx = x + (i * w) / stripes;
      const sw = w / stripes;
      p.cut(
        `${part}awn${String(i)}`,
        [
          sx + 3,
          y - 76,
          sx + sw + 1,
          y - 76,
          sx + sw + 3,
          y - 50,
          sx + sw / 2 + 2,
          y - 41,
          sx - 1,
          y - 50,
        ],
        i % 2 === 0 ? cloth : "cream",
        { c: 1.7, key: dark },
      );
    }
    for (let i = 0; i * 26 + 20 < w - 12; i += 1) {
      const bx = x + 20 + i * 26;
      p.cut(
        `${part}fruit${String(i)}`,
        oval(bx + 8, y - 17, 9, 7, 8),
        i % 2 === 0 ? "coral" : "moss",
        { c: 1.5, key: dark },
      );
      p.cut(`${part}crate${String(i)}`, box(bx - 2, y - 15, 21, 15), wood, { c: 1.6, key: dark });
    }
  };
  stall("s1", 48, 352, 126, "coral");
  stall("s2", 292, 330, 132, "teal");
  stall("s3", 158, 236, 140, "coral");
  stall("s4", 194, 122, 74, "teal");
  // Bunting from the tallest ladder.
  const flags = [234, 14, 330, 78, 440, 118];
  p.ribbon("line", flags, 2, 2, null, { key: dark });
  for (const [i, t] of [0.15, 0.32, 0.5, 0.68, 0.86].entries()) {
    const x = t < 0.5 ? 234 + 96 * t * 2 : 330 + 110 * (t - 0.5) * 2;
    const y = t < 0.5 ? 14 + 64 * t * 2 : 78 + 40 * (t - 0.5) * 2;
    p.cut(
      `flag${String(i)}`,
      [x - 9, y, x + 9, y + 5, x - 2, y + 24],
      i % 2 === 0 ? "coral" : "cream",
      { c: 1.5, key: dark },
    );
  }
}

function leaningLights(p: Press): void {
  const dark = overprint("ink", "plum", 0.3);
  const tower = (part: string, x: number, lean: number, h: number, w: number): void => {
    p.posed(x, 418, lean, 0, 0, () => {
      const top = 418 - h;
      const lampY = top - 24;
      for (let i = 0; i < 13; i += 1) {
        // Light is carved as tapering rays around the lamp.
        const a = -Math.PI * 1.08 + (i / 12) * Math.PI * 1.16;
        const near = w * 0.62 + 12;
        const far = near + (i % 2 === 0 ? 50 : 32) * (w / 70);
        p.ribbon(
          `${part}ray${String(i)}`,
          [
            x + Math.cos(a) * near,
            lampY + Math.sin(a) * near,
            x + Math.cos(a) * far,
            lampY + Math.sin(a) * far,
          ],
          6,
          1,
          null,
          { key: "straw" },
        );
      }
      p.cut(
        part,
        [x - w * 0.36, top, x + w * 0.36, top, x + w * 0.58, 424, x - w * 0.58, 424],
        "cream",
        {
          c: 3,
          key: dark,
          gouge: gouge("foam", Math.PI / 2, 12, 24, 2, 0.4),
        },
      );
      for (const [i, t] of [0.16, 0.5, 0.84].entries()) {
        const y0 = top + h * t - h * 0.075;
        const y1 = y0 + h * 0.15;
        const half = (y: number): number => w * (0.36 + 0.22 * ((y - top) / h));
        p.cut(
          `${part}band${String(i)}`,
          [x - half(y0), y0, x + half(y0), y0, x + half(y1), y1, x - half(y1), y1],
          "brick",
          { c: 2.4, key: dark },
        );
      }
      p.cut(
        `${part}door`,
        [x - w * 0.16, 424, x - w * 0.15, 392, x, 380, x + w * 0.15, 392, x + w * 0.16, 424],
        null,
        { key: dark },
      );
      p.cut(
        `${part}rail`,
        [x - w * 0.6, top - 8, x + w * 0.6, top - 8, x + w * 0.42, top + 9, x - w * 0.42, top + 9],
        "brick",
        { c: 2.4, key: dark },
      );
      p.cut(`${part}lamp`, box(x - w * 0.27, top - 41, w * 0.54, 34), "straw", { c: 3, key: dark });
      p.ribbon(`${part}mullion`, [x, top - 40, x, top - 8], 3, 3, null, { key: dark });
      p.cut(`${part}cap`, [x - w * 0.4, top - 38, x, top - 66, x + w * 0.4, top - 38], "brick", {
        c: 2.6,
        key: dark,
      });
    });
  };
  tower("c", 360, 0.15, 196, 54);
  tower("a", 126, -0.12, 236, 62);
  tower("b", 242, 0.06, 280, 76);
}

function bellSteps(p: Press): void {
  const dark = overprint("dusk", "teal", 0.25);
  const stone = overprint("teal", "foam", 0.5);
  const levels = [
    [150, 330, 96],
    [104, 384, 176],
    [58, 430, 256],
    [16, 470, 336],
  ] as const;
  // The bell house on the top step.
  p.cut("house", box(196, 40, 88, 62), "cream", { c: 2.8, key: dark });
  p.cut("houseroof", [182, 44, 240, 2, 298, 44], "brick", {
    c: 3,
    key: dark,
    gouge: gouge("coral", 1.1, 9, 16, 2, 0.6),
  });
  p.cut("arch", [220, 102, 220, 66, 240, 54, 260, 66, 260, 102], null, { key: dark });
  p.cut("bell", [232, 66, 248, 66, 251, 84, 256, 90, 224, 90, 229, 84], "mustard", {
    c: 1.9,
    key: dark,
  });
  p.dot(240, 93, 3.4, 3.4, "mustard");
  levels.forEach(([x0, x1, y], i) => {
    const n = String(i);
    const wall = [x0, y, x1, y, x1 + 8, y + 84, x0 - 8, y + 84];
    p.cut(`wall${n}`, wall, stone, { c: 3, key: dark, gouge: gouge("cream", 0, 13, 24, 2, 0.45) });
    p.cut(`turf${n}`, [x0 - 7, y - 7, x1 + 7, y - 7, x1 + 3, y + 9, x0 - 3, y + 9], "moss", {
      c: 2.4,
      key: dark,
      gouge: gouge("straw", 0, 5, 18, 1.6, 0.4),
    });
    for (const side of [-1, 1]) {
      const tx = side < 0 ? x0 + 20 : x1 - 20;
      const h = 52 + ((i * 7) % 12);
      p.cut(
        `poplar${n}${String(side)}`,
        [tx - 4, y - 6, tx - 13, y - 24, tx, y - h, tx + 13, y - 24, tx + 4, y - 6],
        "moss",
        { c: 2, key: dark },
      );
    }
    const fx = 240 + (i % 2 === 0 ? -34 : 30);
    p.cut(`fall${n}`, [fx - 20, y - 5, fx + 22, y - 5, fx + 28, y + 86, fx - 27, y + 86], "cream", {
      c: 2.2,
      key: dark,
    });
    for (const dx of [-12, 1, 13])
      p.ribbon(`drip${n}${String(dx)}`, [fx + dx, y + 8, fx + dx * 1.25, y + 78], 4, 1.6, null, {
        key: "foam",
      });
    p.cut(
      `foam${n}`,
      [
        fx - 34,
        y + 87,
        fx - 22,
        y + 74,
        fx - 6,
        y + 80,
        fx + 8,
        y + 72,
        fx + 24,
        y + 79,
        fx + 36,
        y + 87,
      ],
      "cream",
      { c: 1.9, key: dark },
    );
  });
}

/** The Great Stopper seen across the water: a cork the size of a village, on its chain. */
function farStopper(p: Press): void {
  const dark = overprint("ink", "plum", 0.2);
  p.dot(330, 118, 104, 104, "cream");
  p.gouged("moon", oval(330, 118, 100, 100, 20), gouge("straw", 0.5, 17, 34, 3, 0.5));
  p.dot(300, 92, 15, 13, "card");
  p.dot(362, 142, 21, 18, "card");
  p.dot(330, 60, 9, 8, "card");
  // The chain swings over the moon and down into the sea.
  for (let i = 0; i < 24; i += 1) {
    const t = i / 23;
    const u = 1 - t;
    const x = u * u * 232 + 2 * u * t * 380 + t * t * 446;
    const y = u * u * 150 + 2 * u * t * -80 + t * t * 412;
    const angle = Math.atan2(u * -230 + t * 492, u * 148 + t * 66);
    p.ctx.strokeStyle = plateColor(dark);
    p.ctx.lineWidth = 5.5;
    p.ctx.beginPath();
    p.ctx.ellipse(x, y, 13, i % 2 === 0 ? 8 : 3.4, angle, 0, Math.PI * 2);
    p.ctx.stroke();
  }
  p.cut("body", [92, 206, 372, 206, 350, 330, 330, 424, 134, 424, 114, 330], "mustard", {
    c: 4,
    key: dark,
    gouge: gouge("brick", 0.05, 17, 26, 3.4, 0.6),
  });
  p.cut("top", oval(232, 204, 142, 32, 18), overprint("mustard", "straw", 0.55), {
    c: 4,
    key: dark,
    gouge: gouge("mustard", 0, 12, 34, 2.6, 0.5),
  });
  p.cut("plate", oval(232, 194, 34, 11, 12), "plum", { c: 3, key: dark });
  p.ctx.strokeStyle = plateColor(dark);
  p.ctx.lineWidth = 9;
  p.ctx.beginPath();
  p.ctx.ellipse(232, 170, 19, 25, 0, 0, Math.PI * 2);
  p.ctx.stroke();
  // Tiny boats give away the size.
  for (const [x, y] of [
    [58, 408],
    [420, 402],
  ] as const) {
    p.cut(`hull${String(x)}`, [x - 22, y, x + 22, y, x + 14, y + 13, x - 14, y + 13], "coral", {
      c: 2,
      key: dark,
    });
    p.cut(`sail${String(x)}`, [x - 2, y - 3, x - 2, y - 32, x + 16, y - 5], "cream", {
      c: 2,
      key: dark,
    });
  }
}

const LANDMARKS: Readonly<Record<SceneryId, (p: Press) => void>> = {
  pippin: fruitMarket,
  lights: leaningLights,
  steps: bellSteps,
  finale: farStopper,
};

function landmark(p: Press, scene: SceneryId, scenery: Scenery): void {
  LANDMARKS[scene](p);
  // A thin roll of sky over the finished print, so it never competes with the rafts.
  const { ctx } = p;
  ctx.globalCompositeOperation = "source-atop";
  ctx.globalAlpha = scenery.haze;
  ctx.fillStyle = plateColor(scenery.sky[1]);
  ctx.fillRect(0, 0, 480, 424);
}

// ------------------------------------------------------------------ sea
function waves(
  p: Press,
  plate: Plate,
  cut: InkName,
  height: number,
  pitch: number,
  crest: number,
): void {
  const { ctx } = p;
  const rng = p.rng("sea");
  const count = W / pitch;
  const lifts = Array.from({ length: count }, () => rng.next());
  const peak = (i: number): number =>
    4 + (1 - (lifts[((i % count) + count) % count] ?? 0)) * crest * 0.55;
  // Scooped scallops with sharp peaks, like knife turns.
  ctx.fillStyle = plateColor(plate);
  ctx.beginPath();
  ctx.moveTo(-pitch, height + 2);
  ctx.lineTo(-pitch, peak(-1));
  for (let i = -1; i <= count; i += 1) {
    const x = i * pitch;
    ctx.quadraticCurveTo(x + pitch * 0.42, crest + 16, x + pitch, peak(i + 1));
  }
  ctx.lineTo(W + pitch, height + 2);
  ctx.closePath();
  ctx.fill();
  // One long crescent under each crest, then lens flecks that shorten with depth.
  ctx.fillStyle = INK[cut];
  for (let i = 0; i < count; i += 1) {
    const x = i * pitch;
    const y = peak(i);
    tiled(p, x, pitch, () => {
      ctx.beginPath();
      ctx.moveTo(x - pitch * 0.62, y + crest * 0.95);
      ctx.quadraticCurveTo(x - pitch * 0.2, y + crest * 0.82, x - 1, y + 5);
      ctx.quadraticCurveTo(x - pitch * 0.12, y + crest * 1.2, x - pitch * 0.62, y + crest * 0.95);
      ctx.closePath();
      ctx.fill();
    });
  }
  const rows = Math.floor((height - crest - 22) / 13);
  for (let row = 0; row < rows; row += 1) {
    for (let x = 0; x < W; x += 58) {
      if (rng.next() > 0.62 - row * 0.05) continue;
      const px = x + rng.next() * 40;
      const py = crest + 24 + row * 13 + rng.next() * 5;
      const length = 18 + rng.next() * 30;
      tiled(p, px, length, () => {
        fillGouge(ctx, px, py, length, 2 + rng.next(), 0);
      });
    }
  }
}

interface StripSize {
  readonly w: number;
  readonly h: number;
}

const SIZES: Readonly<Record<StripId, StripSize>> = {
  sky: { w: W, h: 560 },
  hills: { w: W, h: 160 },
  orchard: { w: W, h: 200 },
  landmark: { w: 480, h: 420 },
  waveBack: { w: W, h: 70 },
  waveFront: { w: W, h: 90 },
};

export function stripSheet(scene: SceneryId, strip: StripId): ArtSheet {
  const scenery = SCENERY[scene];
  const { w, h } = SIZES[strip];
  return {
    width: w,
    height: h,
    anchorX: 0,
    anchorY: 0,
    // Wear is not periodic, so it stays off anything that tiles.
    wear: strip === "landmark" ? 0.012 : 0,
    margin: 0,
    lift: false,
    quality: strip === "sky" ? 1 : 2,
    plain: strip !== "landmark",
    paint(p) {
      if (strip === "sky") sky(p, scenery);
      else if (strip === "hills") hills(p, scene, scenery);
      else if (strip === "orchard") orchard(p, scene);
      else if (strip === "landmark") landmark(p, scene, scenery);
      else if (strip === "waveBack") waves(p, scenery.backSea, scenery.backCut, h, 56, 16);
      else waves(p, scenery.sea, scenery.seaCut, h, 84, 22);
    },
  };
}
