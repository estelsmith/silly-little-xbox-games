import type { IconId } from "../contracts.ts";
import { INK } from "./palette.ts";
import { type ArtSheet, box, gouge, oval, type Press } from "./press.ts";

const SIZE = 50;

/** Drawn inside 1..43: one bold idea each, readable at 24 px. */
const ICONS: Readonly<Record<IconId, (p: Press) => void>> = {
  guns(p) {
    p.posed(20, 26, -0.6, 0, 0, () => {
      p.cut("barrel", [6, 18, 32, 19, 32, 33, 6, 34], "teal", { c: 2.4 });
      p.cut("mouth", box(30, 16, 8, 20), "teal", { c: 2.2 });
    });
    p.cut("wheel", oval(17, 31, 8.5, 8.5, 11), "mustard", { c: 2.4 });
    p.dot(17, 31, 2.2);
  },
  patch(p) {
    p.ribbon("shaft", [9, 38, 26, 16], 6, 6, "mustard", { c: 1.8 });
    p.cut("head", [15, 6, 24, 4, 40, 17, 34, 25, 27, 19, 20, 17], "coral", { c: 2.4 });
  },
  bail(p) {
    p.ctx.strokeStyle = INK.ink;
    p.ctx.lineWidth = 3;
    p.ctx.beginPath();
    p.ctx.ellipse(21, 17, 12, 12, 0, Math.PI, Math.PI * 2);
    p.ctx.stroke();
    p.cut("bucket", [6, 16, 36, 16, 31, 39, 11, 39], "teal", { c: 2.6 });
    p.cut("water", oval(21, 17, 13.5, 3.8, 11), "foam", { c: 1.7 });
    p.cut("drop", [37, 24, 41, 32, 37, 37, 33, 32], "foam", { c: 1.7 });
  },
  bash(p) {
    const burst: number[] = [];
    for (let i = 0; i < 18; i += 1) {
      const a = (i / 18) * Math.PI * 2;
      const r = i % 2 === 0 ? 18 : 10.5;
      burst.push(22 + Math.cos(a) * r, 22 + Math.sin(a) * r);
    }
    p.cut("burst", burst, "coral", { c: 2.6 });
    p.cut("core", oval(22, 22, 5, 5, 8), "cream", { c: 1.4 });
  },
  sails(p) {
    p.ribbon("mast", [15, 4, 15, 40], 4, 4, null);
    p.cut("sail", [17, 5, 34, 14, 38, 28, 17, 32], "cream", { c: 2.6 });
    p.cut("patch", [22, 15, 30, 17, 30, 25, 22, 24], "coral", { c: 1.5 });
    p.ribbon("boom", [8, 36, 38, 36], 5, 5, "mustard", { c: 1.5 });
  },
  eat(p) {
    p.cut("bowl", [4, 21, 40, 21, 34, 35, 28, 39, 16, 39, 10, 35], "coral", { c: 2.6 });
    p.ribbon("lip", [3, 21, 41, 21], 5, 5, "cream", { c: 1.6 });
    p.ribbon("spoon", [28, 19, 37, 4], 4.4, 4, "mustard", { c: 1.4 });
    p.hollow("steam", [15, 17, 10, 11, 15, 3, 16, 10, 20, 16], "cream", { c: 1.5 });
  },
  sing(p) {
    p.ribbon("stemA", [16, 32, 16, 8], 4, 4, null);
    p.ribbon("stemB", [36, 28, 36, 5], 4, 4, null);
    p.cut("beam", [14, 7, 38, 3, 38, 11, 14, 15], null);
    p.cut("noteA", oval(11.5, 33, 7, 5.4, 9), "mustard", { c: 2 });
    p.cut("noteB", oval(31.5, 29, 7, 5.4, 9), "mustard", { c: 2 });
  },
  idle(p) {
    for (const [i, spot] of [
      [5, 25, 15],
      [18, 14, 13],
      [30, 4, 11],
    ].entries()) {
      const [x = 0, y = 0, s = 0] = spot;
      p.hollow(
        `z${String(i)}`,
        [
          x,
          y,
          x + s,
          y,
          x + s,
          y + s * 0.3,
          x + s * 0.45,
          y + s * 0.72,
          x + s,
          y + s * 0.72,
          x + s,
          y + s,
          x,
          y + s,
          x,
          y + s * 0.7,
          x + s * 0.55,
          y + s * 0.28,
          x,
          y + s * 0.28,
        ],
        "ink",
        { c: 0, jitter: 0.3, bow: 0 },
      );
    }
  },
  noPaws(p) {
    p.cut("pad", [12, 31, 16, 22, 22, 19, 28, 22, 32, 31, 27, 37, 17, 37], "mustard", { c: 2.2 });
    for (const [i, spot] of [
      [8, 20],
      [16, 12],
      [27, 12],
      [35, 20],
    ].entries()) {
      p.cut(`toe${String(i)}`, oval(spot[0] ?? 0, spot[1] ?? 0, 4.6, 5.4, 8), "mustard", {
        c: 1.8,
      });
    }
    p.ribbon("bar", [5, 5, 39, 39], 7, 7, "coral", { c: 1.8 });
  },
  pips(p) {
    p.cut("coin", oval(22, 22, 17, 17, 14), "mustard", {
      c: 2.8,
      gouge: gouge("straw", 0.5, 7, 9, 1.6, 0.5),
    });
    p.cut("pip", [22, 10, 29, 23, 26, 31, 18, 31, 15, 23], null);
    p.curve([20, 18, 18, 23, 19, 27], 1.6, "straw");
  },
  scrap(p) {
    p.ribbon("plank", [6, 34, 36, 9], 11, 11, "mustard", { c: 2.2 });
    p.ribbon("nail", [10, 8, 33, 36], 4.6, 2.4, "foam", { c: 1.3 });
    p.cut("nailhead", [4, 9, 12, 3, 15, 7, 7, 13], "foam", { c: 1.7 });
  },
  grub(p) {
    // A turnip. Everyone knows one.
    p.cut("leafA", [20, 16, 9, 9, 13, 2, 22, 11], "moss", { c: 1.8 });
    p.cut("leafB", [22, 16, 24, 3, 33, 4, 28, 14], "moss", { c: 1.8 });
    p.cut(
      "root",
      [7, 22, 13, 14, 30, 14, 37, 22, 33, 32, 24, 37, 22, 42, 19, 37, 11, 32],
      "cream",
      { c: 2.5 },
    );
    p.cut("blush", [11, 19, 15, 16, 29, 16, 33, 20, 22, 23], "coral", { c: 0 });
  },
  thorn(p) {
    p.hollow("thorn", [8, 38, 13, 21, 25, 9, 38, 4, 31, 16, 29, 28, 33, 38], "coral", { c: 2.6 });
    p.ribbon("stem", [4, 38, 40, 38], 5.4, 5.4, null);
  },
  fight(p) {
    for (const side of [-1, 1] as const) {
      p.posed(22, 23, side * 0.72, 0, 0, () => {
        p.ribbon(`stem${String(side)}`, [22, 40, 22, 14], 4.4, 4.4, "mustard", { c: 1.3 });
        p.cut(`bowl${String(side)}`, oval(22, 9, 6.6, 8, 10), side < 0 ? "coral" : "teal", {
          c: 2.2,
        });
      });
    }
  },
  dig(p) {
    p.ribbon("shaft", [35, 7, 19, 25], 5, 5, "mustard", { c: 1.6 });
    p.ribbon("grip", [29, 3, 40, 12], 5.4, 5.4, "mustard", { c: 1.6 });
    p.cut("blade", [11, 19, 25, 32, 17, 39, 5, 40, 4, 29], "foam", { c: 2.5 });
  },
  oddity(p) {
    // A door standing ajar with an eye behind it.
    p.cut("frame", box(8, 4, 28, 36), "plum", { c: 2.6 });
    p.cut("dark", box(12, 8, 19, 32), null);
    p.dot(20, 20, 5.4, 5.4, "cream");
    p.dot(21, 20.4, 2.6);
    p.hollow("door", [27, 8, 38, 3, 38, 42, 27, 39], "plum", { c: 2 });
    p.dot(30.5, 24, 1.9, 1.9, "straw");
  },
  harbour(p) {
    p.cut("ring", oval(22, 9, 6, 6, 10), "teal", { c: 2.2 });
    p.dot(22, 9, 2, 2, "cream");
    p.hollow(
      "anchor",
      [
        19, 14, 25, 14, 25, 31, 32, 28, 30, 24, 40, 22, 38, 32, 34, 31, 28, 38, 22, 41, 16, 38, 10,
        31, 6, 32, 4, 22, 14, 24, 12, 28, 19, 31,
      ],
      "teal",
      { c: 2 },
    );
    p.ribbon("stock", [12, 18, 32, 18], 5, 5, "teal", { c: 1.7 });
  },
  finale(p) {
    p.cut("cork", [8, 17, 36, 17, 32, 40, 12, 40], "mustard", {
      c: 2.6,
      gouge: gouge("brick", 0.1, 8, 7, 1.9, 0.6),
    });
    p.cut("top", oval(22, 16.5, 14.5, 5, 12), "straw", { c: 2 });
    p.ctx.strokeStyle = INK.ink;
    p.ctx.lineWidth = 3.4;
    p.ctx.beginPath();
    p.ctx.ellipse(22, 9.5, 5, 6, 0, 0, Math.PI * 2);
    p.ctx.stroke();
  },
  tick(p) {
    p.hollow("tick", [5, 22, 12, 16, 18, 24, 32, 6, 39, 11, 19, 38], "moss", { c: 2.4 });
  },
  cross(p) {
    p.hollow(
      "cross",
      [6, 12, 12, 6, 22, 16, 32, 6, 38, 12, 28, 22, 38, 32, 32, 38, 22, 28, 12, 38, 6, 32, 16, 22],
      "coral",
      { c: 2.4 },
    );
  },
  berth(p) {
    p.ribbon("ropeA", [4, 8, 12, 25], 3, 3, null);
    p.ribbon("ropeB", [40, 8, 32, 25], 3, 3, null);
    p.hollow("hammock", [6, 21, 22, 27, 38, 21, 34, 33, 22, 39, 10, 33], "teal", { c: 2.4 });
    p.cut("pillow", [9, 21, 14, 14, 22, 18, 19, 26], "cream", { c: 1.8 });
  },
  float(p) {
    p.cut("ring", oval(22, 21, 17, 17, 16), "cream", { c: 2.6 });
    for (let i = 0; i < 4; i += 1) {
      p.posed(22, 21, (i * Math.PI) / 2 + Math.PI / 4, 0, 0, () => {
        p.cut(`band${String(i)}`, [18, 4.6, 26, 4.6, 25, 14, 19, 14], "coral", { c: 1.6 });
      });
    }
    p.dot(22, 21, 7.6);
    p.dot(22, 21, 5.6, 5.6, "cream");
  },
  weight(p) {
    p.ctx.strokeStyle = INK.ink;
    p.ctx.lineWidth = 4;
    p.ctx.beginPath();
    p.ctx.ellipse(22, 11, 6, 6, 0, 0, Math.PI * 2);
    p.ctx.stroke();
    p.cut("weight", [13, 16, 31, 16, 39, 39, 5, 39], "dusk", {
      c: 2.6,
      gouge: gouge("foam", 1.2, 9, 10, 1.7, 0.5),
    });
    p.cut("plate", oval(22, 29, 6, 5, 9), "straw", { c: 1.5 });
  },
  arrow(p) {
    p.hollow("arrow", [4, 16, 21, 16, 21, 6, 40, 22, 21, 38, 21, 28, 4, 28], "coral", { c: 2.6 });
  },
  undo(p) {
    p.hollow(
      "undo",
      [
        4, 17, 17, 5, 18, 12, 29, 13, 38, 21, 38, 32, 30, 39, 17, 39, 17, 32, 27, 32, 31, 28, 30,
        22, 26, 20, 18, 20, 18, 28,
      ],
      "teal",
      { c: 2.2 },
    );
  },
};

export function iconSheet(id: IconId): ArtSheet {
  return {
    width: SIZE,
    height: SIZE,
    anchorX: SIZE / 2,
    anchorY: SIZE / 2,
    wear: 0,
    margin: 2,
    lift: false,
    paint(p) {
      p.ctx.translate(3, 3);
      ICONS[id](p);
    },
  };
}
