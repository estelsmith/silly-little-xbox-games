import type { RivalId, RivalPose } from "../contracts.ts";
import type { InkName } from "./palette.ts";
import { type ArtSheet, gouge, oval, type Press } from "./press.ts";

interface RivalRig {
  readonly lean: number;
  readonly dy: number;
  readonly stride: number;
  readonly lift: number;
  readonly hit: boolean;
}

const RIGS: Readonly<Record<RivalPose, RivalRig>> = {
  stand: { lean: 0, dy: 0, stride: 0, lift: 0, hit: false },
  step: { lean: 0.09, dy: -2, stride: 6, lift: 3, hit: false },
  hit: { lean: -0.3, dy: -1, stride: 4, lift: 5, hit: true },
};

const FEET = 70;

/** Rivals scowl: a flat heavy brow. When hit, a carved cross. */
function rivalEye(
  p: Press,
  x: number,
  y: number,
  r: number,
  hit: boolean,
  rim: InkName = "ink",
): void {
  p.dot(x, y, r + 0.9, r + 0.9, rim);
  p.dot(x, y, r, r, "cream");
  if (hit) {
    p.curve([x - r * 0.6, y - r * 0.6, x, y, x + r * 0.6, y + r * 0.6], 1.5);
    p.curve([x + r * 0.6, y - r * 0.6, x, y, x - r * 0.6, y + r * 0.6], 1.5);
    return;
  }
  p.dot(x + r * 0.3, y + r * 0.2, r * 0.58);
  p.ribbon(`brow${String(x)}`, [x - r - 2, y - r - 0.8, x + r + 2, y - r + 1.2], 2.8, 2.8, null, {
    key: rim,
  });
}

function birdLeg(p: Press, part: string, x: number, top: number, dx: number, lift: number): void {
  const base = FEET - lift;
  p.ribbon(part, [x, top, x + dx, base - 2], 3.6, 3.2, "mustard", { c: 0.9 });
  p.cut(`${part}web`, [x + dx - 4, base, x + dx, base - 5, x + dx + 9, base], "mustard", {
    c: 1.2,
    jitter: 0.3,
  });
}

function gull(p: Press, rig: RivalRig): void {
  birdLeg(p, "legA", 29, 54, -rig.stride, 0);
  birdLeg(p, "legB", 38, 54, rig.stride, rig.lift);
  p.cut("tail", [17, 47, 5, 53, 6, 58, 24, 57], null);
  p.cut("body", [19, 34, 29, 26, 43, 28, 49, 41, 45, 54, 33, 60, 20, 56, 14, 45], "cream", {
    c: 2.6,
  });
  // Clerk's waistcoat, buttoned to the top.
  p.cut("vest", [32, 32, 45, 31, 49, 42, 45, 54, 34, 58, 30, 46], "coral", { c: 2 });
  for (const [x, y] of [
    [42, 38],
    [43, 44],
    [42, 50],
  ] as const) {
    p.dot(x, y, 2);
    p.dot(x, y, 1.1, 1.1, "cream");
  }
  p.cut("wing", [19, 35, 31, 34, 32, 45, 22, 55, 8, 55, 13, 44], "dusk", {
    c: 2,
    gouge: gouge("cream", 2.4, 7, 9, 1.4, 0.7),
  });
  p.cut("head", [25, 24, 28, 13, 40, 11, 47, 17, 47, 27, 38, 33, 28, 32], "cream", { c: 2.4 });
  p.cut("bill", [44, 18, 56, 19, 61, 24, 60, 29, 56, 25, 45, 27], "mustard", { c: 1.7 });
  // Rubber stamp clamped in the bill.
  p.cut("stamp", [54, 27, 60, 27, 60, 34, 65, 35, 65, 40, 49, 40, 49, 35, 54, 34], "coral", {
    c: 1.6,
  });
  rivalEye(p, 38, 19.5, 3.4, rig.hit);
  p.posed(33, 11, rig.hit ? -0.45 : -0.06, rig.hit ? -4 : 0, rig.hit ? -2 : 0, () => {
    p.cut("bowler", [24, 12, 23.5, 5, 26, 0, 31, -3.5, 38, -4, 43, -1, 46, 4, 46, 11], null);
    p.ribbon("brim", [18, 9.5, 23, 12.5, 35, 12.5, 47, 11, 51, 7.5], 4.2, 4.2, null);
    p.ribbon("band", [25, 8, 45, 7], 2.6, 2.6, "coral", { c: 0 });
  });
}

function stoat(p: Press, rig: RivalRig): void {
  p.ribbon("tail", [22, 62, 11, 60, 6, 50, 10, 41], 8, 5, "brick", { c: 1.6 });
  p.ribbon("tip", [7, 48, 10, 40, 14, 34], 7, 2.5, null);
  // Bare paw, then the one good gumboot.
  p.cut(
    "paw",
    [20 - rig.stride, 63, 30 - rig.stride, 62, 34 - rig.stride, 70, 19 - rig.stride, 70],
    "brick",
    {
      c: 1.7,
    },
  );
  p.hollow(
    "body",
    [21, 63, 20, 48, 26, 34, 27, 22, 40, 20, 44, 30, 43, 44, 45, 58, 42, 66, 26, 67],
    "brick",
    { c: 2.4, gouge: gouge("mustard", 1.4, 7, 9, 1.4, 0.45) },
  );
  p.cut("bib", [35, 27, 42, 28, 41, 44, 43, 58, 37, 61, 33, 46], "cream", { c: 0.8 });
  const bx = rig.stride;
  const by = -rig.lift;
  p.hollow(
    "boot",
    [
      34 + bx,
      50 + by,
      49 + bx,
      50 + by,
      48 + bx,
      61 + by,
      57 + bx,
      64 + by,
      57 + bx,
      70 + by,
      34 + bx,
      70 + by,
    ],
    "moss",
    { c: 2.2 },
  );
  p.ribbon("cuff", [32 + bx, 51 + by, 50 + bx, 51 + by], 5, 5, "cream", { c: 1.3 });
  p.cut("ear", oval(28, 10, 4.6, 5, 8), "brick", { c: 1.8 });
  p.cut("head", [22, 18, 27, 9, 40, 6, 50, 11, 61, 19, 57, 25, 42, 29, 28, 28], "brick", {
    c: 2.3,
  });
  p.cut("jaw", [40, 20, 51, 17, 60, 20, 56, 25, 42, 28], "cream", { c: 0.9 });
  p.dot(60.5, 18.5, 3.2, 2.8);
  p.curve([46, 24, 52, rig.hit ? 21 : 25, 57, 22], 1.6);
  if (!rig.hit) p.flat("fang", [50, 23.6, 53, 23.4, 51.6, 28], "cream", 0, 0);
  rivalEye(p, 40, 14, 3.1, rig.hit);
  // Grappling twine over one shoulder.
  p.ribbon("twine", [26, 33, 35, 40, 44, 37], 4, 4, "cream", { c: 1.2 });
  const reach = rig.hit ? 9 : 0;
  p.ribbon("arm", [35, 40, 47, 43, 56, 37 + reach], 6, 5, "brick", { c: 1.6 });
  p.hollow(
    "hook",
    [
      54,
      38 + reach,
      58,
      25 + reach,
      66,
      24 + reach,
      68,
      31 + reach,
      64,
      33 + reach,
      63,
      28 + reach,
      60,
      29 + reach,
      58,
      39 + reach,
    ],
    "cream",
    { c: 1.4 },
  );
}

function hushmoth(p: Press, rig: RivalRig): void {
  const flare = rig.stride * 0.5;
  for (const [i, x] of [29, 42].entries()) {
    const lift = i === 0 ? 0 : rig.lift;
    p.ribbon(`leg${String(i)}`, [x, 60, x + (i === 0 ? -flare : flare), 69 - lift], 4.5, 3.5, null);
  }
  // Wings folded into one furry triangular cloak.
  p.cut(
    "cloak",
    [
      36,
      20,
      46,
      28,
      52,
      40,
      60 + flare,
      54,
      65 + flare,
      64,
      54,
      62,
      48,
      66,
      41,
      62,
      35,
      67,
      28,
      62,
      21,
      66,
      16,
      61,
      6 - flare * 0.4,
      64,
      12,
      52,
      21,
      37,
      27,
      27,
    ],
    "plum",
    { c: 2.6, gouge: gouge("straw", 1.9, 9, 10, 1.6, 0.35) },
  );
  for (const [x, y] of [
    [20, 53],
    [53, 53],
  ] as const) {
    p.cut(`spot${String(x)}`, oval(x, y, 6.4, 6, 9), "straw", { c: 1.7 });
    p.dot(x, y, 2.6);
  }
  p.cut("ruff", [24, 36, 28, 29, 44, 29, 49, 36, 45, 42, 41, 39, 37, 44, 32, 39, 28, 43], "cream", {
    c: 1.7,
  });
  p.cut("face", oval(37, 28, 12, 10, 11), "plum", { c: 1.8 });
  rivalEye(p, 33, 28, 3.7, rig.hit);
  rivalEye(p, 43, 28, 3.7, rig.hit);
  p.posed(37, 20, rig.hit ? -0.3 : 0.05, rig.hit ? -4 : 0, rig.hit ? -3 : 0, () => {
    for (const side of [-1, 1] as const) {
      p.ribbon(
        `feeler${String(side)}`,
        [37 + side * 6, 6, 37 + side * 13, 1, 37 + side * 19, 5],
        2.6,
        1.6,
        null,
      );
      for (const t of [11, 15, 18]) {
        p.curve([37 + side * t, 2.5, 37 + side * (t + 1), 5, 37 + side * (t + 2), 8], 1.4);
      }
    }
    p.cut("shade", [28, 0, 46, 0, 57, 20, 17, 20], "coral", {
      c: 2.4,
      gouge: gouge("straw", Math.PI / 2, 7, 11, 1.7, 0.75),
    });
    p.ribbon("fringe", [15, 21, 59, 21], 4.6, 4.6, "straw", { c: 1.3 });
  });
}

function wren(p: Press, rig: RivalRig): void {
  birdLeg(p, "legA", 33, 60, -rig.stride * 0.6, 0);
  birdLeg(p, "legB", 40, 60, rig.stride * 0.6, rig.lift);
  p.cut("tail", [22, 52, 11, 34, 16, 30, 23, 33, 31, 47], "brick", {
    c: 1.9,
    gouge: gouge("mustard", 1.1, 5, 8, 1.2, 0.8),
  });
  p.cut("ball", oval(36, 50, 16, 15, 12), "brick", { c: 2.2 });
  p.cut("apron", [38, 46, 50, 45, 51, 54, 45, 63, 34, 63, 33, 53], "cream", { c: 1.4 });
  p.ribbon("strap", [24, 50, 39, 48], 2.6, 2.6, "cream", { c: 0.7 });
  p.cut("wing", [24, 46, 35, 46, 34, 56, 21, 58], "brick", {
    c: 1.7,
    gouge: gouge("mustard", 2.6, 5, 7, 1.2, 0.8),
  });
  p.cut("bill", [48, 38, 62, 38.5, 49, 44], "mustard", { c: 1.1 });
  p.ribbon("stripe", [33, 38.5, 40, 37], 3, 2, "cream", { c: 0 });
  rivalEye(p, 44, 40, 3, rig.hit);
  p.posed(47, 55, rig.hit ? 0.7 : 0, 0, 0, () => {
    p.ribbon("handle", [44, 56, 62, 53], 3, 3, "mustard", { c: 0.9 });
    p.cut(
      "duster",
      [57, 53, 58, 45, 64, 47, 68, 42, 71, 48, 76, 50, 72, 55, 75, 61, 67, 60, 61, 63],
      "coral",
      {
        c: 1.7,
      },
    );
  });
}

const PAINTERS: Readonly<Record<RivalId, (p: Press, rig: RivalRig) => void>> = {
  gulls: gull,
  stoats: stoat,
  hushmoths: hushmoth,
  wrens: wren,
};

export function rivalSheet(rival: RivalId, pose: RivalPose): ArtSheet {
  const rig = RIGS[pose];
  return {
    width: 112,
    height: 92,
    anchorX: 56,
    anchorY: 84,
    wear: 0.012,
    margin: 2,
    lift: true,
    paint(p) {
      p.ctx.translate(20, 14);
      if (rival === "wrens") {
        p.ctx.translate(36, FEET);
        p.ctx.scale(1.18, 1.18);
        p.ctx.translate(-36, -FEET);
      }
      p.posed(36, FEET, rig.lean, rig.hit ? 7 : 0, rig.dy, () => {
        PAINTERS[rival](p, rig);
      });
    },
  };
}

/** Dame Hester: very tall, very straight, very disappointed. Centre-anchored, feet 6 px off the bottom. */
export function hesterSheet(): ArtSheet {
  return {
    width: 132,
    height: 204,
    anchorX: 66,
    anchorY: 102,
    wear: 0.01,
    margin: 2,
    lift: true,
    paint(p) {
      for (const [i, x] of [54, 68].entries()) {
        p.ribbon(`leg${String(i)}`, [x, 136, x + 1, 164, x, 194], 5.5, 4.5, "mustard", { c: 1.4 });
        p.cut(`knee${String(i)}`, oval(x + 1, 163, 4.4, 4.4, 8), "mustard", { c: 1.4 });
        p.cut(`toes${String(i)}`, [x - 9, 198, x - 1, 190, x + 5, 191, x + 17, 198], "mustard", {
          c: 1.6,
        });
      }
      p.cut("tail", [34, 116, 8, 142, 14, 150, 44, 140], null);
      p.cut("body", [33, 92, 50, 78, 72, 82, 84, 100, 80, 126, 66, 143, 44, 143, 28, 122], "teal", {
        c: 3.2,
        gouge: gouge("foam", 1.3, 9, 14, 1.8, 0.4),
      });
      // Neck: straight as a rule, with the ink ticks of a grey heron.
      p.cut("neck", [58, 34, 72, 34, 76, 92, 58, 92], "cream", { c: 2.6 });
      for (const y of [48, 58, 68, 78])
        p.ribbon(`tick${String(y)}`, [68, y, 69, y + 6], 3, 1.4, null);
      p.cut("apron", [60, 96, 82, 94, 88, 120, 78, 142, 54, 142, 54, 116], "cream", { c: 2.4 });
      for (const [i, x] of [56, 64, 72].entries())
        p.cut(`frill${String(i)}`, oval(x + 3, 143, 5.4, 4.4, 8), "cream", { c: 1.5 });
      p.hollow("pocket", [64, 110, 79, 109, 79, 122, 65, 123], "coral", { c: 1.5 });
      p.ribbon("string", [30, 108, 46, 111, 62, 108], 4, 4, "cream", { c: 1.1 });

      p.cut("wing", [36, 90, 56, 90, 56, 112, 40, 132, 20, 136, 26, 110], "teal", {
        c: 2.6,
        gouge: gouge("foam", 2.2, 7, 14, 1.8, 0.75),
      });
      p.cut("bowA", [31, 110, 13, 96, 12, 112], "cream", { c: 1.9 });
      p.cut("bowB", [31, 111, 11, 116, 21, 128], "cream", { c: 1.9 });
      p.cut("knot", oval(31, 110, 4.4, 4.4, 8), "cream", { c: 1.6 });
      p.cut("collar", [55, 88, 78, 86, 82, 96, 68, 101, 53, 98], "cream", { c: 1.9 });
      p.cut("brooch", oval(68, 95, 4, 4, 8), "coral", { c: 1.4 });
      p.cut("head", [52, 24, 60, 14, 74, 13, 83, 21, 82, 32, 70, 39, 56, 37], "cream", { c: 2.5 });
      p.cut("crest", [58, 22, 66, 14, 77, 14, 70, 19, 60, 24, 40, 25, 24, 20, 42, 19], null);
      p.cut("bill", [80, 21, 104, 26, 124, 32, 102, 32, 80, 33], "mustard", { c: 1.9 });
      p.curve([84, 27.5, 100, 29, 114, 30.5], 1.4);
      // Pince-nez on a chain.
      p.dot(74, 25, 6.6);
      p.dot(74, 25, 4.9, 4.9, "cream");
      p.dot(75.6, 25.6, 2.3);
      p.ribbon("lid", [68, 21, 81, 23], 3.4, 3.4, null);
      p.curve([70, 30, 62, 60, 68, 92], 1.2, "mustard");
    },
  };
}
