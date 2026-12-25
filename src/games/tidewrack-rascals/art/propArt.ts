import type { PropId } from "../contracts.ts";
import { INK, overprint } from "./palette.ts";
import { type ArtSheet, box, gouge, oval, type Press } from "./press.ts";
import { hesterSheet } from "./rivalArt.ts";

/**
 * Props anchor at the canvas centre. Anything that stands on the ground has its base
 * exactly GROUND_PAD above the canvas bottom.
 */
export const GROUND_PAD = 8;

interface PropDrawing {
  readonly w: number;
  readonly h: number;
  /** No paper margin: pieces that belong to the scenery. */
  readonly flush?: boolean;
  readonly flat?: boolean;
  readonly paint: (p: Press) => void;
}

function apple(p: Press, part: string, x: number, y: number, r: number): void {
  p.cut(
    part,
    [
      x - r,
      y - r * 0.2,
      x - r * 0.7,
      y - r * 0.85,
      x - r * 0.1,
      y - r * 0.72,
      x + r * 0.6,
      y - r * 0.9,
      x + r,
      y - r * 0.2,
      x + r * 0.7,
      y + r * 0.75,
      x + r * 0.15,
      y + r,
      x - r * 0.3,
      y + r * 0.95,
      x - r * 0.8,
      y + r * 0.6,
    ],
    "coral",
    { c: Math.max(1.6, r * 0.2), gouge: gouge("cream", 1.1, 6, r, 1.6, 0.4) },
  );
  p.ribbon(`${part}stalk`, [x, y - r * 0.7, x + r * 0.2, y - r * 1.35], 3, 2.4, null);
  p.cut(
    `${part}leaf`,
    [
      x + r * 0.2,
      y - r * 1.05,
      x + r * 0.7,
      y - r * 1.5,
      x + r * 1.2,
      y - r * 1.2,
      x + r * 0.7,
      y - r * 0.9,
    ],
    "moss",
    { c: 1.3, jitter: 0.3 },
  );
}

function keg(p: Press, x: number, y: number, w: number, h: number): void {
  p.cut(
    "keg",
    [
      x - w / 2,
      y - h * 0.36,
      x - w * 0.2,
      y - h / 2,
      x + w * 0.2,
      y - h / 2,
      x + w / 2,
      y - h * 0.36,
      x + w / 2,
      y + h * 0.36,
      x + w * 0.2,
      y + h / 2,
      x - w * 0.2,
      y + h / 2,
      x - w / 2,
      y + h * 0.36,
    ],
    "brick",
    { c: 2.8, gouge: gouge("coral", 0, 6, 14, 1.7, 0.6) },
  );
  for (const dx of [-0.3, 0.3])
    p.ribbon(
      `hoop${String(dx)}`,
      [x + w * dx, y - h * 0.46, x + w * dx, y + h * 0.46],
      4.4,
      4.4,
      "mustard",
      { c: 1 },
    );
  p.cut("bung", oval(x, y, 4.4, 4.4, 8), "cream", { c: 1.5 });
}

function chestBox(p: Press, x: number, y: number, w: number, h: number): void {
  p.cut("chest", box(x, y + h * 0.42, w, h * 0.58), "teal", {
    c: 2.8,
    gouge: gouge("foam", 0, 7, 16, 1.7, 0.5),
  });
  p.cut(
    "lid",
    [
      x - 2,
      y + h * 0.46,
      x,
      y + h * 0.16,
      x + w * 0.16,
      y,
      x + w * 0.84,
      y,
      x + w,
      y + h * 0.16,
      x + w + 2,
      y + h * 0.46,
    ],
    "teal",
    { c: 2.8, gouge: gouge("foam", 0, 6, 16, 1.7, 0.4) },
  );
  for (const t of [0.18, 0.82])
    p.ribbon(`strap${String(t)}`, [x + w * t, y + 1, x + w * t, y + h - 1], 5.5, 5.5, "mustard", {
      c: 1.3,
    });
  p.cut(
    "lock",
    [
      x + w * 0.4,
      y + h * 0.36,
      x + w * 0.6,
      y + h * 0.36,
      x + w * 0.58,
      y + h * 0.68,
      x + w * 0.42,
      y + h * 0.68,
    ],
    "mustard",
    { c: 1.7 },
  );
  p.dot(x + w / 2, y + h * 0.52, 1.9, 2.6);
}

/** Beach goose with opinions. Feet at y = ground. */
function goose(p: Press, ground: number, carrying: boolean): void {
  for (const [i, x] of [40, 52].entries()) {
    p.ribbon(`leg${String(i)}`, [x, ground - 20, x, ground - 2], 4, 3.4, "mustard", { c: 1 });
    p.cut(`web${String(i)}`, [x - 5, ground, x - 1, ground - 6, x + 10, ground], "mustard", {
      c: 1.3,
      jitter: 0.3,
    });
  }
  p.cut(
    "body",
    [
      8,
      ground - 44,
      20,
      ground - 38,
      40,
      ground - 46,
      60,
      ground - 40,
      64,
      ground - 27,
      52,
      ground - 15,
      30,
      ground - 14,
      16,
      ground - 24,
    ],
    "cream",
    { c: 2.6 },
  );
  p.cut(
    "wing",
    [16, ground - 36, 38, ground - 39, 50, ground - 30, 36, ground - 21, 22, ground - 24],
    "foam",
    { c: 2, gouge: gouge("dusk", 0.2, 5, 10, 1.4, 0.6) },
  );
  p.hollow(
    "neck",
    [
      48,
      ground - 38,
      54,
      ground - 52,
      53,
      ground - 66,
      60,
      ground - 74,
      71,
      ground - 72,
      74,
      ground - 64,
      67,
      ground - 58,
      65,
      ground - 44,
      62,
      ground - 32,
    ],
    "cream",
    { c: 2.4 },
  );
  p.cut("bill", [71, ground - 71, 86, ground - 64, 72, ground - 60], "mustard", { c: 1.7 });
  p.dot(66, ground - 67, 2.4);
  p.ribbon("brow", [61, ground - 72.5, 70, ground - 69], 2.6, 2.6, null);
  if (carrying) {
    p.ctx.save();
    p.ctx.translate(66, ground - 60);
    chestBox(p, 0, 0, 34, 27);
    p.ctx.restore();
  }
}

function chainLink(p: Press, x: number, y: number, r: number, flat: boolean, angle: number): void {
  const { ctx } = p;
  for (const [ink, width] of [
    [INK.ink, 11],
    [INK.foam, 4.5],
  ] as const) {
    ctx.strokeStyle = ink;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.ellipse(x, y, r, flat ? r * 0.28 : r * 0.62, angle, 0, Math.PI * 2);
    ctx.stroke();
  }
}

const PROPS: Readonly<Record<Exclude<PropId, "hester">, PropDrawing>> = {
  fruit: {
    w: 40,
    h: 44,
    paint: (p) => {
      apple(p, "apple", 19, 25, 12);
    },
  },
  bigFruit: {
    w: 64,
    h: 64,
    paint(p) {
      // A pumpkin with ambitions.
      p.cut("back", oval(31, 36, 23, 18, 13), "mustard", { c: 2.8 });
      p.cut("ribL", oval(20, 36, 9, 17, 10), "mustard", {
        c: 1.8,
        gouge: gouge("straw", 1.4, 6, 11, 1.6, 0.6),
      });
      p.cut("ribR", oval(43, 36, 9, 17, 10), "mustard", { c: 1.8 });
      p.cut("mid", oval(31.5, 36, 9.5, 18.5, 11), "mustard", {
        c: 2,
        gouge: gouge("straw", 1.5, 6, 12, 1.8, 0.7),
      });
      p.cut("stalk", [27, 20, 28, 9, 37, 6, 35, 20], "moss", { c: 1.9 });
    },
  },
  paperwork: {
    w: 48,
    h: 44,
    paint(p) {
      p.cut("under", [8, 14, 38, 8, 42, 30, 12, 36], "card", { c: 2 });
      p.cut("top", [6, 9, 38, 11, 37, 31, 5, 30], "cream", { c: 2.2 });
      for (const y of [16, 20.5, 25])
        p.ribbon(`line${String(y)}`, [10, y, 32, y + 1], 1.8, 1.4, null);
      p.ribbon("tapeA", [21, 9, 21, 33], 4, 4, "coral", { c: 1.1 });
      p.ribbon("tapeB", [5, 20, 39, 21], 4, 4, "coral", { c: 1.1 });
      p.cut("seal", oval(21, 20.6, 5.6, 5.6, 9), "coral", { c: 1.7 });
    },
  },
  ciderBarrel: {
    w: 60,
    h: 48,
    paint: (p) => {
      keg(p, 29, 23, 44, 32);
    },
  },
  landingMarker: {
    w: 64,
    h: 64,
    flat: true,
    paint(p) {
      // Four darts around a gap: shape first, colour second.
      for (let i = 0; i < 4; i += 1) {
        p.posed(32, 32, (i * Math.PI) / 2, 0, 0, () => {
          p.cut(`dart${String(i)}`, [22, 5, 42, 5, 32, 23], "coral", { c: 2.4 });
        });
      }
      p.cut("ring", oval(32, 32, 7, 7, 10), "coral", { c: 2.2 });
      p.dot(32, 32, 2.2, 2.2, "cream");
    },
  },
  crate: {
    w: 64,
    h: 62,
    paint(p) {
      p.cut("box", box(8, 8, 46, 44), "straw", { c: 3, gouge: gouge("mustard", 0, 8, 18, 2, 0.6) });
      p.ribbon("diag", [13, 48, 49, 12], 8, 8, "mustard", { c: 1.9 });
      for (const y of [12, 48])
        p.ribbon(`slat${String(y)}`, [7, y, 55, y], 9, 9, "mustard", { c: 1.9 });
      for (const [x, y] of [
        [12, 12],
        [50, 12],
        [12, 48],
        [50, 48],
      ] as const) {
        p.dot(x, y, 1.6);
      }
    },
  },
  plank: {
    w: 92,
    h: 40,
    paint(p) {
      p.cut("under", [18, 18, 78, 9, 82, 19, 22, 29], "brick", { c: 2.2 });
      p.cut("plank", [6, 13, 80, 19, 78, 31, 60, 28, 5, 25], "mustard", {
        c: 2.6,
        gouge: gouge("ink", 0.08, 5, 20, 1.2, 0.5),
      });
      p.dot(13, 19, 1.8);
      p.dot(72, 24, 1.8);
    },
  },
  driftFruit: {
    w: 72,
    h: 62,
    paint(p) {
      p.ctx.strokeStyle = INK.ink;
      p.ctx.lineWidth = 6;
      p.ctx.beginPath();
      p.ctx.ellipse(34, 29, 20, 21, 0, Math.PI, Math.PI * 2);
      p.ctx.stroke();
      p.ctx.strokeStyle = INK.mustard;
      p.ctx.lineWidth = 2.6;
      p.ctx.stroke();
      apple(p, "a", 22, 27, 9);
      apple(p, "b", 47, 27, 9);
      apple(p, "c", 34, 23, 10);
      p.cut("basket", [8, 30, 60, 30, 53, 52, 15, 52], "mustard", {
        c: 2.6,
        gouge: gouge("ink", 0.7, 7, 9, 1.4, 0.8),
      });
      p.ribbon("lip", [6, 31, 62, 31], 6.5, 6.5, "straw", { c: 1.7 });
    },
  },
  chest: {
    w: 64,
    h: 60,
    paint: (p) => {
      chestBox(p, 8, 9, 46, 60 - GROUND_PAD - 9);
    },
  },
  digMound: {
    w: 80,
    h: 48,
    paint(p) {
      p.cut("mound", [6, 40, 14, 28, 28, 18, 42, 15, 56, 21, 66, 31, 73, 40], "straw", {
        c: 2.8,
        gouge: gouge("mustard", 0.35, 7, 13, 1.9, 0.7),
      });
      // Crossed twigs: x marks the spot, more or less.
      p.ribbon("twigA", [30, 27, 50, 5], 5, 4, "coral", { c: 1.6 });
      p.ribbon("twigB", [50, 27, 31, 5], 5, 4, "coral", { c: 1.6 });
    },
  },
  digHole: {
    w: 80,
    h: 48,
    paint(p) {
      p.cut("spoil", [44, 40, 52, 22, 62, 17, 70, 26, 75, 40], "straw", {
        c: 2.4,
        gouge: gouge("mustard", 0.5, 6, 11, 1.8, 0.7),
      });
      p.cut("lip", oval(32, 33, 26, 9, 14), "straw", { c: 2.2 });
      p.cut("hole", oval(32, 34, 19, 5.6, 12), null);
    },
  },
  goose: {
    w: 100,
    h: 96,
    paint: (p) => {
      goose(p, 96 - GROUND_PAD, false);
    },
  },
  gooseWithChest: {
    w: 116,
    h: 96,
    paint: (p) => {
      goose(p, 96 - GROUND_PAD, true);
    },
  },
  weathervane: {
    w: 100,
    h: 132,
    paint(p) {
      p.ribbon("pole", [50, 36, 50, 122], 6, 7, "mustard", { c: 1.8 });
      p.cut("cairn", [30, 124, 36, 110, 48, 105, 62, 109, 70, 124], "foam", {
        c: 2.4,
        gouge: gouge("dusk", 0.3, 7, 10, 1.5, 0.5),
      });
      // Arrow and a leaping pilchard; it points to the right.
      p.ribbon("shaft", [12, 48, 80, 48], 5, 5, "mustard", { c: 1.5 });
      p.cut("point", [76, 37, 94, 48, 76, 59], "coral", { c: 2.2 });
      p.cut("vane", [6, 38, 20, 38, 26, 48, 20, 58, 6, 58, 13, 48], "coral", { c: 2 });
      p.cut("tail", [31, 24, 16, 12, 18, 27, 14, 36], "teal", { c: 2 });
      p.cut("fish", [25, 25, 38, 13, 55, 9, 71, 17, 76, 25, 66, 33, 48, 37, 34, 32], "teal", {
        c: 2.5,
        gouge: gouge("foam", 1.2, 6, 8, 1.6, 0.6),
      });
      p.dot(66, 21, 3.4);
      p.dot(66, 21, 2, 2, "cream");
      p.cut("ball", oval(50, 66, 6, 6, 9), "mustard", { c: 1.8 });
    },
  },
  hook: {
    w: 44,
    h: 48,
    paint(p) {
      // An umbrella handle on a string.
      p.hollow(
        "hook",
        [17, 5, 25, 5, 26, 27, 24, 37, 15, 41, 6, 37, 4, 28, 10, 26, 12, 32, 16, 33, 18, 28],
        "coral",
        { c: 2.2 },
      );
      p.cut("cap", [14, 3, 28, 3, 27, 12, 15, 12], "mustard", { c: 1.8 });
      p.cut("barb", [3, 29, 7, 20, 13, 28], "cream", { c: 1.4 });
    },
  },
  ladle: {
    w: 84,
    h: 36,
    paint(p) {
      p.ribbon("stem", [6, 11, 30, 13, 58, 13], 5.4, 6.4, "mustard", { c: 1.7 });
      p.hollow("bowl", [54, 9, 76, 9, 74, 21, 66, 27, 58, 24, 54, 17], "mustard", {
        c: 2.4,
        gouge: gouge("straw", 0.4, 6, 8, 1.7, 0.7),
      });
      p.cut("lip", oval(65, 9.5, 11.5, 3.4, 11), null);
      p.dot(8, 11, 1.6);
    },
  },
  cork: {
    w: 40,
    h: 48,
    paint(p) {
      p.cut("cork", [7, 11, 31, 11, 28, 39, 10, 39], "straw", {
        c: 2.4,
        gouge: gouge("brick", 0.1, 8, 6, 1.7, 0.7),
      });
      p.cut("top", oval(19, 10.5, 12.5, 5, 11), "cream", { c: 2 });
      p.curve([13, 24, 19, 30, 25, 24], 1.9);
      p.dot(14, 20, 1.7);
      p.dot(24, 20, 1.7);
    },
  },
  bellBuoy: {
    w: 88,
    h: 124,
    paint(p) {
      p.cut("float", [12, 92, 74, 92, 68, 114, 18, 114], "coral", {
        c: 3,
        gouge: gouge("cream", 0, 7, 16, 1.8, 0.5),
      });
      p.ribbon("legA", [22, 94, 38, 24], 6, 5, "teal", { c: 1.8 });
      p.ribbon("legB", [64, 94, 48, 24], 6, 5, "teal", { c: 1.8 });
      p.ribbon("bar", [27, 72, 59, 72], 5, 5, "teal", { c: 1.6 });
      p.cut("cap", [28, 28, 43, 8, 58, 28], "coral", { c: 2.4 });
      p.cut("bell", [36, 34, 50, 34, 54, 53, 61, 60, 25, 60, 32, 53], "mustard", {
        c: 2.4,
        gouge: gouge("straw", 1.4, 6, 11, 1.6, 0.6),
      });
      p.cut("clapper", oval(43, 64, 4.6, 4.6, 8), "mustard", { c: 1.7 });
    },
  },
  sun: {
    w: 200,
    h: 200,
    flush: true,
    flat: true,
    paint(p) {
      for (let i = 0; i < 20; i += 1) {
        const a = (i / 20) * Math.PI * 2;
        const far = i % 2 === 0 ? 96 : 82;
        p.ribbon(
          `ray${String(i)}`,
          [
            100 + Math.cos(a) * 68,
            100 + Math.sin(a) * 68,
            100 + Math.cos(a) * far,
            100 + Math.sin(a) * far,
          ],
          11,
          2,
          null,
          { key: "straw" },
        );
      }
      p.flat("disc", oval(100, 100, 60, 60, 22), "straw", 1.4);
      p.gouged("discs", oval(100, 100, 57, 57, 22), gouge("cream", 0.4, 13, 30, 3, 0.6));
    },
  },
  moon: {
    w: 160,
    h: 160,
    flush: true,
    flat: true,
    paint(p) {
      p.flat("disc", oval(80, 80, 70, 70, 24), "cream", 1.4);
      p.gouged("discs", oval(80, 80, 66, 66, 24), gouge("straw", 0.5, 15, 28, 2.6, 0.5));
      p.flat("seaA", oval(58, 58, 15, 12, 9), "card", 1);
      p.flat("seaB", oval(100, 90, 21, 17, 10), "card", 1);
      p.flat("seaC", oval(66, 112, 9, 7, 8), "card", 1);
    },
  },
  gangplank: {
    w: 256,
    h: 44,
    paint(p) {
      p.cut("board", [6, 10, 248, 10, 246, 25, 8, 25], "mustard", {
        c: 3,
        gouge: gouge("straw", 0, 6, 26, 1.8, 0.5),
      });
      for (let x = 30; x < 240; x += 32)
        p.cut(`cleat${String(x)}`, box(x, 6, 8, 22), "coral", { c: 1.7 });
      p.ribbon("hookA", [14, 24, 12, 36], 6, 5, null);
      p.ribbon("hookB", [240, 24, 242, 36], 6, 5, null);
    },
  },
  stopper: {
    w: 264,
    h: 300,
    flush: true,
    paint(p) {
      for (let i = 0; i < 5; i += 1) chainLink(p, 130 + i * 21, 74 - i * 14, 15, i % 2 === 1, -0.6);
      p.cut("body", [16, 110, 244, 110, 230, 210, 214, 292, 46, 292, 30, 210], "mustard", {
        c: 4.4,
        gouge: gouge("brick", 0.05, 17, 24, 3.2, 0.6),
      });
      p.cut("top", oval(130, 108, 116, 25, 20), "straw", {
        c: 4,
        gouge: gouge("mustard", 0, 11, 30, 2.4, 0.5),
      });
      p.cut("plate", oval(130, 101, 27, 9, 12), "coral", { c: 2.8 });
      chainLink(p, 130, 84, 17, false, 1.57);
    },
  },
  hedge: {
    w: 184,
    h: 92,
    paint(p) {
      p.cut(
        "hedge",
        [
          8, 84, 6, 56, 18, 40, 34, 34, 46, 20, 68, 22, 82, 11, 106, 14, 120, 27, 142, 26, 156, 42,
          172, 50, 176, 84,
        ],
        "moss",
        { c: 3.4, bow: 2.4, gouge: gouge("straw", 0.9, 11, 13, 2.2, 0.55) },
      );
      for (const [i, spot] of [
        [40, 52],
        [74, 38],
        [104, 58],
        [138, 46],
        [66, 68],
        [152, 70],
      ].entries()) {
        p.cut(`berry${String(i)}`, oval(spot[0] ?? 0, spot[1] ?? 0, 5.4, 5.4, 8), "coral", {
          c: 1.6,
        });
      }
    },
  },
};

export function propSheet(id: PropId): ArtSheet {
  if (id === "hester") return hesterSheet();
  const { w, h, flush, flat, paint } = PROPS[id];
  return {
    width: w,
    height: h,
    anchorX: w / 2,
    anchorY: h / 2,
    wear: 0.012,
    margin: flush ? 0 : 2,
    lift: !flat && !flush,
    paint,
  };
}

// ------------------------------------------------------------------ pieces ArtId has no name for
export type SetPieceId = "groundTopA" | "groundTopB" | "groundFill" | "bubble" | "beam";

const SET_PIECES: Readonly<Record<SetPieceId, Omit<ArtSheet, "wear" | "margin">>> = {
  groundTopA: {
    width: 64,
    height: 64,
    anchorX: 0,
    anchorY: 0,
    lift: false,
    paint: (p) => {
      groundTop(p, 0);
    },
  },
  groundTopB: {
    width: 64,
    height: 64,
    anchorX: 0,
    anchorY: 0,
    lift: false,
    paint: (p) => {
      groundTop(p, 1);
    },
  },
  groundFill: {
    width: 64,
    height: 64,
    anchorX: 0,
    anchorY: 0,
    lift: false,
    paint: (p) => {
      soil(p, 0);
    },
  },
  bubble: {
    width: 56,
    height: 64,
    anchorX: 28,
    anchorY: 60,
    lift: true,
    paint(p) {
      p.cut(
        "bubble",
        [5, 8, 27, 3, 48, 7, 50, 28, 47, 43, 34, 46, 27, 57, 22, 46, 7, 43, 3, 26],
        "cream",
        { c: 2.6 },
      );
    },
  },
  beam: {
    width: 640,
    height: 220,
    anchorX: 0,
    anchorY: 110,
    lift: false,
    paint(p) {
      p.ctx.globalAlpha = 0.34;
      p.flat("wedge", [0, 102, 640, 0, 640, 220, 0, 118], "straw", 0, 0);
      p.ctx.globalAlpha = 0.5;
      for (let i = 0; i < 9; i += 1) {
        const a = -0.13 + i * 0.0325;
        const from = 60 + (i % 3) * 90;
        p.ribbon(`ray${String(i)}`, [from, 110 + from * a, 660, 110 + 660 * a], 1, 8, null, {
          key: "straw",
        });
      }
    },
  },
};

function soil(p: Press, top: number): void {
  // Bleeds past the tile, so neighbours meet without a seam.
  p.flat("soil", box(-4, top, 72, 72), overprint("brick", "plum", 0.6), 0, 0);
  p.gouged("soil", box(0, top + 6, 64, 58 - top), gouge("brick", 0.06, 13, 20, 2.4, 0.6));
}

function groundTop(p: Press, variant: number): void {
  soil(p, 8);
  const lip = variant === 0 ? [21, 17, 24, 18, 22] : [18, 23, 17, 22, 19];
  const edge = [-6, 20, ...lip.flatMap((y, i) => [6 + i * 13, y]), 70, 20];
  p.flat("under", [-6, 4, 70, 4, 70, 23, ...pairsReversed(edge, 3.5), -6, 23], "ink", 0, 0);
  p.flat("turf", [-6, 3, 70, 3, 70, 20, ...pairsReversed(edge, 0), -6, 20], "moss", 0, 0);
  p.gouged("turf", box(0, 4, 64, 11), gouge("straw", 1.3, 7, 8, 1.7, 0.6));
  p.flat("rim", [-6, 0, 70, 0, 70, 3.4, -6, 3.4], "ink", 0, 0);
}

function pairsReversed(outline: readonly number[], drop: number): number[] {
  const out: number[] = [];
  for (let i = outline.length - 2; i >= 0; i -= 2) {
    out.push(outline[i] ?? 0, (outline[i + 1] ?? 0) + drop);
  }
  return out;
}

export function setPieceSheet(id: SetPieceId): ArtSheet {
  return { ...SET_PIECES[id], wear: 0, margin: 0 };
}
