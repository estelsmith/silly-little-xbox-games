import type { PartKind, PartLook } from "../contracts.ts";
import { type ArtSheet, box, gouge, oval, type Press } from "./press.ts";

const CELL = 64;
/** Room around the footprint for knobs, wheels and slipped plates. */
const PART_PAD = 8;
/** Trestles and piano legs stand this far down, on top of the barrel or tub in the cell below. */
const LEG_FOOT = CELL + 5;

interface PartDrawing {
  /** Footprint in cells. */
  readonly w: number;
  readonly h: number;
  /** Centre and reach of the hole when wrecked. */
  readonly hole: readonly [x: number, y: number, r: number];
  /** The corner that snaps off first: tip x, tip y, then size with sign pointing inward. */
  readonly corner: readonly [x: number, y: number, dx: number, dy: number];
  readonly cracks: readonly (readonly [x: number, y: number, angle: number, length: number])[];
  paint(p: Press, broken: boolean): void;
}

function barrelBody(p: Press, part: string, x: number, w: number): void {
  const bulge = 3.5;
  p.cut(
    part,
    [
      x + 3,
      5,
      x + w - 3,
      4,
      x + w + bulge - 3,
      22,
      x + w + bulge - 3,
      42,
      x + w - 3,
      62,
      x + 3,
      62,
      x - bulge + 3,
      42,
      x - bulge + 3,
      22,
    ],
    "mustard",
    { c: 3, gouge: gouge("straw", Math.PI / 2, 7, 17, 1.7, 0.6) },
  );
  for (const y of [15, 49]) {
    p.ribbon(`${part}hoop${String(y)}`, [x, y, x + w / 2, y + 2.5, x + w, y], 5, 5, null);
  }
}

const DRAWINGS: Readonly<Record<PartKind, PartDrawing>> = {
  barrel: {
    w: 1,
    h: 1,
    hole: [32, 33, 17],
    corner: [62, 3, -16, 15],
    cracks: [
      [14, 20, 1.2, 26],
      [48, 28, 1.9, 24],
    ],
    paint(p) {
      barrelBody(p, "a", 1, 30);
      barrelBody(p, "b", 33, 30);
      p.ribbon("rope", [0, 31, 20, 35, 32, 32, 46, 36, 64, 31], 7, 7, "cream", { c: 1.7 });
      for (const x of [8, 16, 24, 42, 50, 58]) p.curve([x - 2, 30, x, 33, x + 1, 37], 1.3);
      p.cut("knot", oval(32, 33, 6, 5.5, 8), "cream", { c: 1.7 });
    },
  },
  doorDeck: {
    w: 1,
    h: 1,
    hole: [33, 12, 13],
    corner: [64, 0, -13, 10],
    cracks: [
      [16, 3, 1.1, 17],
      [44, 4, 2, 16],
    ],
    paint(p) {
      p.ribbon("legA", [14, 18, 5, LEG_FOOT], 7, 6, "mustard", { c: 1.9 });
      p.ribbon("legB", [14, 18, 23, LEG_FOOT], 7, 6, "mustard", { c: 1.9 });
      p.ribbon("legC", [50, 18, 41, LEG_FOOT], 7, 6, "mustard", { c: 1.9 });
      p.ribbon("legD", [50, 18, 59, LEG_FOOT], 7, 6, "mustard", { c: 1.9 });
      p.ribbon("brace", [6, 46, 58, 45], 5, 5, "mustard", { c: 1.5 });
      p.cut("door", box(0, 0, 64, 21), "coral", { c: 3 });
      for (const x of [7, 35]) {
        p.hollow(`panel${String(x)}`, box(x, 5.5, 20, 10), "coral", { c: 1.5, jitter: 0.4 });
        p.gouged(
          `panelcut${String(x)}`,
          box(x + 2, 7, 17, 7),
          gouge("cream", 0.05, 4, 14, 1.1, 0.6),
        );
      }
      p.dot(59, 10.5, 3.4);
      p.dot(58.6, 10, 1.9, 1.9, "straw");
    },
  },
  wardrobe: {
    w: 1,
    h: 2,
    hole: [31, 66, 20],
    corner: [63, 3, -18, 17],
    cracks: [
      [9, 40, 1.5, 34],
      [40, 6, 0.8, 22],
      [55, 90, 1.7, 26],
    ],
    paint(p) {
      p.cut("feet", [3, 118, 61, 118, 60, 128, 48, 128, 46, 123, 18, 123, 16, 128, 4, 128], null);
      p.cut("frame", box(2, 10, 60, 112), "teal", {
        c: 3,
        gouge: gouge("foam", Math.PI / 2, 8, 18, 1.6, 0.4),
      });
      p.flat("inside", box(9, 19, 44, 96), "ink");
      p.gouged("dark", box(9, 19, 44, 26), gouge("dusk", Math.PI / 2, 7, 18, 1.8, 0.8));
      // Coat rail with one lonely hanger.
      p.ribbon("rail", [9, 27, 53, 27], 3, 3, "mustard", { c: 0.7 });
      p.curve([22, 28, 23, 33, 22, 33], 1.4, "cream");
      p.curve([14, 39, 22, 30, 31, 39], 1.7, "cream");
      p.curve([14, 39, 22, 40, 31, 39], 1.7, "cream");
      p.hollow("door", [50, 19, 62, 14, 62, 121, 50, 115], "teal", {
        c: 2.2,
        gouge: gouge("foam", Math.PI / 2, 5, 16, 1.4, 0.6),
      });
      p.dot(54.5, 67, 2.7);
      p.dot(54.2, 66.6, 1.5, 1.5, "straw");
      p.cut("cornice", [0, 0, 64, 0, 61, 13, 3, 13], "teal", { c: 2.8 });
      p.ribbon("bead", [6, 7, 58, 7], 2.4, 2.4, "mustard", { c: 0 });
    },
  },
  lobber: {
    w: 1,
    h: 1,
    hole: [30, 44, 14],
    corner: [66, 3, -13, 12],
    cracks: [
      [20, 38, 1.2, 20],
      [40, 34, 1.9, 22],
    ],
    paint(p, broken) {
      lobberBase(p);
      p.posed(GUN_PIVOT_X, GUN_PIVOT_Y, broken ? 0.42 : -0.72, 0, 0, () => {
        lobberBarrel(p);
      });
      lobberHub(p);
    },
  },
  bathtub: {
    w: 2,
    h: 1,
    hole: [70, 37, 18],
    corner: [4, 8, 18, 15],
    cracks: [
      [30, 20, 1.3, 34],
      [88, 18, 1.8, 36],
    ],
    paint(p) {
      p.cut("footL", [22, 52, 36, 52, 32, 63, 20, 63], "mustard", { c: 2 });
      p.cut("footR", [92, 52, 106, 52, 110, 63, 98, 63], "mustard", { c: 2 });
      p.cut("tub", [6, 11, 122, 11, 117, 36, 103, 55, 64, 59, 25, 55, 11, 36], "cream", {
        c: 3.4,
        gouge: gouge("foam", 0.05, 8, 22, 2, 0.45),
      });
      for (const [i, x] of [22, 38, 55, 72, 90].entries()) {
        p.cut(`suds${String(i)}`, oval(x, 8, 11, i % 2 === 0 ? 7 : 9, 9), "foam", { c: 2 });
      }
      p.cut("rim", [1, 10, 127, 10, 125, 19, 3, 19], "cream", { c: 2.6 });
      p.ribbon("tap", [112, 12, 112, 1, 103, 1, 102, 7], 6, 6, "mustard", { c: 1.7 });
      p.dot(112, 0, 4, 2.6);
      p.cut("plug", oval(64, 38, 5, 5, 8), "mustard", { c: 1.8 });
      p.curve([64, 33, 50, 26, 44, 20], 1.8);
    },
  },
  pianoLid: {
    w: 2,
    h: 1,
    hole: [66, 15, 15],
    corner: [128, 0, -18, 14],
    cracks: [
      [30, 2, 1.2, 24],
      [96, 3, 2, 24],
    ],
    paint(p) {
      for (const [x, i] of [
        [14, 0],
        [102, 1],
      ] as const) {
        p.cut(
          `leg${String(i)}`,
          [
            x,
            28,
            x + 13,
            28,
            x + 9,
            42,
            x + 13,
            50,
            x + 9,
            LEG_FOOT,
            x + 4,
            LEG_FOOT,
            x,
            50,
            x + 4,
            42,
          ],
          "brick",
          { c: 2 },
        );
      }
      p.ribbon("pedal", [20, 55, 108, 55], 4, 4, "brick", { c: 1.3 });
      p.cut("keys", box(4, 14, 120, 17), "cream", { c: 2.4, jitter: 0.4 });
      for (let i = 0; i < 12; i += 1) {
        const x = 13 + i * 9.4;
        p.curve([x, 17, x, 23, x, 29], 1.2);
        if (i % 7 !== 2 && i % 7 !== 6)
          p.flat(`black${String(i)}`, box(x - 2.4, 16, 4.8, 8), "ink", 0.2, 0);
      }
      p.cut("lid", [0, 0, 128, 0, 128, 14, 122, 17, 6, 17, 0, 14], null);
      p.gouged("shine", box(5, 3, 116, 10), gouge("foam", 0.02, 5, 24, 1.4, 0.5));
    },
  },
  doubleBass: {
    w: 2,
    h: 1,
    hole: [38, 32, 16],
    corner: [124, 4, -16, 14],
    cracks: [
      [24, 24, 0.9, 26],
      [66, 24, 0.7, 22],
    ],
    paint(p, broken) {
      bassBase(p);
      p.posed(BASS_PIVOT_X, BASS_PIVOT_Y, broken ? 0.1 : -0.2, 0, 0, () => {
        bassBarrel(p);
      });
    },
  },
  bedsheetSail: {
    w: 1,
    h: 2,
    hole: [27, 48, 11],
    corner: [62, 24, -20, 16],
    cracks: [
      [18, 40, 0.5, 26],
      [30, 82, 0.2, 26],
    ],
    paint(p, broken) {
      p.ribbon("mast", [13, 16, 14, 126], 6, 7, "mustard", { c: 1.7 });
      p.cut("bristle", [7, 0, 20, 0, 24, 18, 3, 18], "straw", {
        c: 2.2,
        gouge: gouge("ink", Math.PI / 2, 4, 14, 1, 0.8),
      });
      p.cut("bucket", [2, 108, 27, 108, 24, 128, 5, 128], "teal", { c: 2.6 });
      if (broken) {
        p.hollow(
          "sheet",
          [14, 24, 44, 30, 40, 52, 48, 70, 34, 76, 30, 98, 20, 84, 13, 92],
          "cream",
          {
            c: 2.6,
          },
        );
      } else {
        p.hollow(
          "sheet",
          [13, 21, 40, 25, 61, 24, 63, 46, 61, 70, 54, 94, 34, 90, 13, 98],
          "cream",
          {
            c: 2.8,
            gouge: gouge("foam", 1.35, 9, 22, 1.9, 0.5),
          },
        );
        p.hollow("patchA", [38, 34, 53, 33, 54, 48, 39, 49], "coral", { c: 1.5 });
        p.hollow("patchB", [22, 66, 35, 64, 37, 78, 23, 79], "teal", { c: 1.5 });
        for (const [x, y] of [
          [36, 37],
          [36, 44],
          [56, 38],
          [56, 45],
          [20, 69],
          [20, 75],
          [39, 68],
        ] as const) {
          p.curve([x - 1.6, y, x, y, x + 2, y], 1.2);
        }
      }
      p.ribbon("spar", [6, 21, 62, 22], 5, 4, "mustard", { c: 1.5 });
      for (const x of [24, 38, 52])
        p.cut(`peg${String(x)}`, box(x, 17, 5, 12), "coral", { c: 1.2 });
    },
  },
  galley: {
    w: 1,
    h: 1,
    hole: [29, 36, 13],
    corner: [56, 64, -13, -9],
    cracks: [
      [16, 28, 1.1, 20],
      [44, 26, 1.9, 18],
    ],
    paint(p, broken) {
      p.cut("stove", [7, 48, 53, 48, 55, 63, 5, 63], "brick", { c: 2.6 });
      for (const x of [15, 26, 37])
        p.flat(`fire${String(x)}`, [x, 61, x + 4, 51, x + 9, 61], "mustard");
      p.ribbon("ladle", [46, 30, 53, 14, 59, 7], 4, 4, "mustard", { c: 1.4 });
      p.cut("pot", [8, 25, 52, 25, 52, 42, 46, 50, 14, 50, 8, 42], "teal", {
        c: 3,
        gouge: gouge("foam", 1.3, 8, 12, 1.7, 0.5),
      });
      p.ribbon("handleL", [9, 29, 1, 31, 8, 37], 4, 4, null);
      p.ribbon("handleR", [51, 29, 60, 31, 52, 37], 4, 4, null);
      p.cut("lip", [4, 20, 56, 20, 55, 28, 5, 28], "teal", { c: 2.2 });
      if (!broken) {
        p.hollow("steamA", [18, 17, 11, 10, 16, 1, 17, 9, 23, 16], "cream", { c: 1.3 });
        p.hollow("steamB", [32, 17, 25, 9, 31, -2, 32, 8, 38, 16], "cream", { c: 1.3 });
      }
    },
  },
  manglePump: {
    w: 1,
    h: 1,
    hole: [28, 34, 13],
    corner: [-1, 1, 13, 11],
    cracks: [
      [10, 12, 1.4, 26],
      [36, 22, 1.7, 26],
    ],
    paint(p, broken) {
      p.cut("base", [2, 54, 50, 54, 53, 63, 0, 63], "teal", { c: 2.4 });
      p.cut("postL", box(3, 5, 9, 52), "teal", { c: 2.2 });
      p.cut("postR", box(39, 5, 9, 52), "teal", { c: 2.2 });
      p.cut("top", box(0, 2, 51, 10), "teal", { c: 2.4 });
      p.cut("rollerA", box(9, 15, 33, 13), "cream", {
        c: 2.2,
        gouge: gouge("teal", 0, 4, 12, 1, 0.6),
      });
      p.cut("rollerB", box(9, 28, 33, 13), "cream", {
        c: 2.2,
        gouge: gouge("teal", 0, 4, 12, 1, 0.6),
      });
      p.hollow("spout", [10, 42, 30, 42, 24, 50, 12, 51, 7, 59, -3, 58, 2, 47], "mustard", {
        c: 1.7,
      });
      if (!broken) {
        p.cut("wheel", oval(48, 30, 15, 17, 14), "coral", { c: 2.4 });
        p.cut("gap", oval(48, 30, 8.6, 10.4, 12), "cream", { c: 1.8 });
        p.ribbon("spokeA", [36, 24, 60, 36], 3, 3, null);
        p.ribbon("spokeB", [36, 36, 60, 24], 3, 3, null);
        p.cut("grip", oval(58, 16, 4.6, 4.6, 8), "mustard", { c: 1.6 });
      }
      p.dot(48, 30, 3.4);
      p.dot(-2, 62, 2.2, 3, "foam");
    },
  },
  lamp: {
    w: 1,
    h: 1,
    hole: [32, 15, 10],
    corner: [19, -2, 11, 10],
    cracks: [
      [24, 6, 1.2, 18],
      [42, 8, 1.9, 16],
    ],
    paint(p, broken) {
      if (!broken) {
        // Light is carved as rays, never a glow.
        for (let i = 0; i < 9; i += 1) {
          const a = 0.18 + i * 0.35;
          const near = 27 + (i % 2) * 3;
          const x = 32 + Math.cos(a) * near;
          const y = 22 + Math.sin(a) * near;
          if (Math.abs(x - 32) < 5) continue;
          p.ribbon(
            `ray${String(i)}`,
            [x, y, 32 + Math.cos(a) * 38, 22 + Math.sin(a) * 40],
            5,
            1.4,
            "straw",
            {
              c: 0.9,
            },
          );
        }
      }
      p.ribbon("pole", [32, 26, 33, 58], 5, 5, "mustard", { c: 1.5 });
      p.cut("knob", oval(32.5, 43, 5, 4.4, 8), "mustard", { c: 1.5 });
      p.cut("foot", [22, 63, 25, 56, 40, 56, 43, 63], "mustard", { c: 2.2 });
      p.curve([40, 26, 41, 32, 40, 36], 1.4);
      p.dot(40, 37, 2);
      p.cut("shade", [22, 0, 42, 0, 53, 25, 11, 25], "coral", {
        c: 2.8,
        gouge: gouge("straw", Math.PI / 2, 7, 13, 1.7, 0.7),
      });
      p.ribbon("fringe", [10, 26, 54, 26], 5, 5, "straw", { c: 1.4 });
      for (let x = 14; x < 54; x += 6) p.curve([x, 25, x, 28, x, 30], 1.3);
    },
  },
  gramophone: {
    w: 1,
    h: 1,
    hole: [28, 51, 11],
    corner: [62, 4, -14, 12],
    cracks: [
      [34, 12, 0.6, 22],
      [14, 42, 0.8, 20],
    ],
    paint(p, broken) {
      p.cut("box", [4, 40, 50, 40, 52, 63, 2, 63], "brick", {
        c: 3,
        gouge: gouge("coral", 0, 7, 14, 1.6, 0.5),
      });
      p.cut("plinth", box(0, 57, 54, 6), null);
      p.cut("record", oval(25, 38, 22, 5, 12), null);
      p.dot(25, 37, 6, 1.7, "straw");
      p.ribbon("crank", [51, 50, 60, 50, 60, 42], 3.4, 3.4, null);
      if (broken) {
        p.hollow("horn", [18, 36, 14, 26, 20, 18, 3, 4, 33, 0, 38, 16, 27, 26, 25, 36], "mustard", {
          c: 2.4,
        });
        return;
      }
      p.ribbon("neck", [21, 36, 15, 24, 24, 17, 36, 19], 6, 9, "mustard", { c: 1.8 });
      p.cut("horn", [31, 13, 47, 4, 58, -3, 63, 10, 63, 28, 55, 38, 45, 29, 32, 24], "mustard", {
        c: 2.6,
        gouge: gouge("straw", 0.05, 6, 14, 1.8, 0.7),
      });
      p.cut("bell", oval(58, 17, 6, 20, 12), "coral", { c: 2.2 });
      p.dot(58.5, 17, 2, 9);
    },
  },
};

/** Lobber barrel pivot inside its footprint, measured from the top-left. */
const GUN_PIVOT_X = 29;
const GUN_PIVOT_Y = 32;

function lobberBase(p: Press): void {
  p.cut("cradle", [12, 26, 24, 22, 46, 36, 54, 53, 6, 53], "mustard", {
    c: 2.8,
    gouge: gouge("straw", 1.25, 7, 15, 1.7, 0.55),
  });
  for (const x of [15, 46]) {
    p.cut(`wheel${String(x)}`, oval(x, 53, 10.5, 10.5, 12), "cream", { c: 2.8 });
    p.ribbon(`spokeA${String(x)}`, [x - 8, 53, x + 8, 53], 2.4, 2.4, null);
    p.ribbon(`spokeB${String(x)}`, [x, 45, x, 61], 2.4, 2.4, null);
    p.dot(x, 53, 3);
  }
}

/** Drawn level, pointing right, turning about the pivot. */
function lobberBarrel(p: Press): void {
  const x = GUN_PIVOT_X;
  const y = GUN_PIVOT_Y;
  p.cut("pipe", [x - 14, y - 8, x + 29, y - 7, x + 29, y + 7, x - 14, y + 8], "teal", {
    c: 2.5,
    gouge: gouge("foam", 0, 5, 15, 1.6, 0.6),
  });
  p.cut("mouth", [x + 26, y - 9, x + 36, y - 11, x + 36, y + 11, x + 26, y + 9], "teal", {
    c: 2.4,
  });
  p.cut("breech", [x - 18, y - 9, x - 10, y - 10, x - 10, y + 10, x - 18, y + 9], "coral", {
    c: 2,
  });
  p.ribbon("band", [x + 12, y - 8.5, x + 12, y + 8.5], 4, 4, null);
}

function lobberHub(p: Press): void {
  p.cut("hub", oval(GUN_PIVOT_X, GUN_PIVOT_Y, 6.4, 6.4, 9), "mustard", { c: 2 });
  p.dot(GUN_PIVOT_X, GUN_PIVOT_Y, 1.7);
}

const BASS_PIVOT_X = 46;
const BASS_PIVOT_Y = 32;

function bassBase(p: Press): void {
  p.cut("cradle", [26, 40, 70, 40, 78, 58, 18, 58], "mustard", {
    c: 2.8,
    gouge: gouge("straw", 0.1, 7, 16, 1.7, 0.5),
  });
  p.ribbon("prop", [70, 57, 92, 30], 6, 5, "mustard", { c: 1.8 });
  for (const x of [28, 68]) {
    p.cut(`wheel${String(x)}`, oval(x, 55, 8.6, 8.6, 11), "cream", { c: 2.5 });
    p.dot(x, 55, 2.6);
  }
}

/** The instrument itself, lying level and pointing its neck to the right. */
function bassBarrel(p: Press): void {
  const x = BASS_PIVOT_X;
  const y = BASS_PIVOT_Y;
  p.hollow("neck", [x + 20, y - 4, x + 62, y - 3.4, x + 62, y + 3.4, x + 20, y + 4], "ink", {
    c: 0,
  });
  p.hollow(
    "body",
    [
      x - 41,
      y - 6,
      x - 36,
      y - 19,
      x - 22,
      y - 22,
      x - 9,
      y - 16,
      x - 2,
      y - 11,
      x + 7,
      y - 15,
      x + 18,
      y - 15,
      x + 27,
      y - 6,
      x + 27,
      y + 6,
      x + 18,
      y + 15,
      x + 7,
      y + 15,
      x - 2,
      y + 11,
      x - 9,
      y + 16,
      x - 22,
      y + 22,
      x - 36,
      y + 19,
      x - 41,
      y + 6,
    ],
    "brick",
    { c: 2.6, gouge: gouge("coral", 0, 7, 18, 1.8, 0.55) },
  );
  p.curve([x - 13, y - 13, x - 5, y - 10, x + 3, y - 10], 2.2);
  p.curve([x - 13, y + 13, x - 5, y + 10, x + 3, y + 10], 2.2);
  p.flat("bridge", box(x - 19, y - 8, 4, 16), "straw");
  for (const dy of [-2, 0.6, 3])
    p.curve([x - 32, y + dy, x, y + dy, x + 63, y + dy * 0.7], 0.9, "straw");
  p.cut("scroll", oval(x + 68, y, 7.5, 7.5, 9), "brick", { c: 2.2 });
  p.dot(x + 68, y, 2.2);
  for (const dy of [-9, 9]) p.ribbon(`peg${String(dy)}`, [x + 60, y, x + 60, y + dy], 3, 4, null);
}

// ------------------------------------------------------------------ damage
function crack(p: Press, part: string, x: number, y: number, angle: number, length: number): void {
  const rng = p.rng(part);
  const spine = [x, y];
  const steps = 5;
  for (let i = 1; i <= steps; i += 1) {
    const side = (i % 2 === 0 ? 1 : -1) * (2.5 + rng.next() * 2.5);
    const along = (length * i) / steps;
    spine.push(
      x + Math.cos(angle) * along - Math.sin(angle) * side,
      y + Math.sin(angle) * along + Math.cos(angle) * side,
    );
  }
  p.ribbon(part, spine, 4.2, 0.8, null, { jitter: 0.2 });
}

function star(p: Press, part: string, x: number, y: number, r: number): number[] {
  const rng = p.rng(part);
  const outline: number[] = [];
  const spikes = 9;
  for (let i = 0; i < spikes * 2; i += 1) {
    const a = (i / (spikes * 2)) * Math.PI * 2 + 0.2;
    const reach = r * (i % 2 === 0 ? 0.85 + rng.next() * 0.3 : 0.5 + rng.next() * 0.12);
    outline.push(x + Math.cos(a) * reach, y + Math.sin(a) * reach);
  }
  return outline;
}

function damage(p: Press, drawing: PartDrawing, look: PartLook): void {
  if (look === "whole") return;
  const { ctx } = p;
  ctx.save();
  ctx.globalCompositeOperation = "source-atop";
  drawing.cracks.forEach(([x, y, angle, length], i) => {
    crack(p, `crack${String(i)}`, x, y, angle, length);
  });
  const [tx, ty, dx, dy] = drawing.corner;
  const jag = [
    tx + dx * 1.15,
    ty - dy * 1.3,
    tx + dx * 1.1,
    ty + dy * 0.05,
    tx + dx * 0.8,
    ty + dy * 0.3,
    tx + dx * 0.45,
    ty + dy * 0.35,
    tx + dx * 0.4,
    ty + dy * 0.8,
    tx - dx * 0.4,
    ty + dy * 1.15,
    tx - dx,
    ty - dy,
  ];
  ctx.translate(dx * 0.13, dy * 0.13);
  p.flat("jagink", jag, "ink", 0, 0);
  ctx.translate(-dx * 0.13, -dy * 0.13);
  ctx.globalCompositeOperation = "destination-out";
  p.flat("jag", jag, "ink", 0, 0);
  if (look === "wrecked") {
    const [x, y, r] = drawing.hole;
    ctx.globalCompositeOperation = "source-atop";
    p.flat("burst", star(p, "burst", x, y, r * 1.22), "ink", 0, 0);
    ctx.globalCompositeOperation = "destination-out";
    p.flat("hole", star(p, "hole", x, y, r * 0.86), "ink", 0, 0);
    ctx.globalCompositeOperation = "source-over";
    for (let i = 0; i < 6; i += 1) {
      const a = i * 1.05 + 0.4;
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      p.cut(
        `splinter${String(i)}`,
        [
          x + ux * r * 1.12 - uy * 3.4,
          y + uy * r * 1.12 + ux * 3.4,
          x + ux * r * 1.12 + uy * 3.4,
          y + uy * r * 1.12 - ux * 3.4,
          x + ux * r * 0.45,
          y + uy * r * 0.45,
        ],
        "cream",
        { c: 1, jitter: 0.3 },
      );
    }
  }
  ctx.restore();
}

export function partSheet(kind: PartKind, look: PartLook): ArtSheet {
  const drawing = DRAWINGS[kind];
  const isFloat = kind === "barrel" || kind === "bathtub";
  return {
    width: drawing.w * CELL + PART_PAD * 2,
    height: drawing.h * CELL + PART_PAD * 2,
    anchorX: PART_PAD,
    anchorY: drawing.h * CELL + PART_PAD,
    wear: 0.014,
    margin: 0,
    lift: false,
    paint(p) {
      p.ctx.translate(PART_PAD, PART_PAD);
      // A flooded float sits lower in the water.
      if (isFloat && look === "wrecked") p.ctx.translate(0, 6);
      drawing.paint(p, look === "wrecked");
      damage(p, drawing, look);
    },
  };
}

/** Guns whose barrel can be shown turning. The finished part art already includes a resting barrel. */
export type GunKind = Extract<PartKind, "lobber" | "doubleBass">;

const GUN_RIGS: Readonly<
  Record<
    GunKind,
    {
      /** Barrel pivot from the part's bottom-left corner; y is negative upwards. */
      readonly pivotX: number;
      readonly pivotY: number;
      readonly w: number;
      readonly h: number;
      readonly anchorX: number;
      readonly base: (p: Press) => void;
      readonly barrel: (p: Press) => void;
    }
  >
> = {
  lobber: {
    pivotX: GUN_PIVOT_X,
    pivotY: GUN_PIVOT_Y - CELL,
    w: 68,
    h: 32,
    anchorX: 24,
    base: lobberBase,
    barrel: (p) => {
      lobberBarrel(p);
      lobberHub(p);
    },
  },
  doubleBass: {
    pivotX: BASS_PIVOT_X,
    pivotY: BASS_PIVOT_Y - CELL,
    w: 132,
    h: 56,
    anchorX: 47,
    base: bassBase,
    barrel: bassBarrel,
  },
};

export function gunPivot(kind: GunKind): { readonly x: number; readonly y: number } {
  const { pivotX, pivotY } = GUN_RIGS[kind];
  return { x: pivotX, y: pivotY };
}

export function gunBaseSheet(kind: GunKind): ArtSheet {
  return {
    ...partSheet(kind, "whole"),
    paint(p) {
      p.ctx.translate(PART_PAD, PART_PAD);
      GUN_RIGS[kind].base(p);
    },
  };
}

export function gunBarrelSheet(kind: GunKind): ArtSheet {
  const rig = GUN_RIGS[kind];
  return {
    width: rig.w,
    height: rig.h,
    anchorX: rig.anchorX,
    anchorY: rig.h / 2,
    wear: 0.014,
    margin: 0,
    lift: false,
    paint(p) {
      p.ctx.translate(rig.anchorX - rig.pivotX, rig.h / 2 - (rig.pivotY + CELL));
      rig.barrel(p);
    },
  };
}
