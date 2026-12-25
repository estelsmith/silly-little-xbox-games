import type { ArtId } from "../contracts.ts";
import type { InkName } from "./palette.ts";
import { type ArtSheet, box, gouge, oval, type Press } from "./press.ts";

export type HullName = Extract<ArtId, `hull/${string}`> extends `hull/${infer Name}` ? Name : never;

interface HullDrawing {
  readonly w: number;
  readonly h: number;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly lift?: boolean;
  readonly margin?: number;
  paint(p: Press): void;
}

/**
 * Rival rafts: the 330 x 150 target box runs from (35, 175) to (365, 325), centred on the anchor.
 * The deck is flat along the whole box at y 183, where guns stand and brawls happen.
 */
const DECK_Y = 183;
const RAFT = { w: 400, h: 334, anchorX: 200, anchorY: 250 } as const;

function cabinet(
  p: Press,
  part: string,
  x: number,
  y: number,
  w: number,
  drawers: number,
  drawerH: number,
  fill: InkName,
  openAt = -1,
): void {
  const h = drawers * drawerH + 8;
  p.cut(part, box(x, y, w, h), fill, { c: 3 });
  for (let i = 0; i < drawers; i += 1) {
    const dy = y + 4 + i * drawerH;
    const pull = i === openAt ? 12 : 0;
    if (pull > 0) {
      p.cut(
        `${part}paper`,
        [x - 3, dy + 4, x + 5, dy - 12, x + 26, dy - 15, x + 30, dy + 4],
        "cream",
        { c: 2 },
      );
      p.cut(
        `${part}paper2`,
        [x + 14, dy + 4, x + 20, dy - 9, x + 40, dy - 7, x + 42, dy + 4],
        "cream",
        { c: 2 },
      );
    }
    p.hollow(
      `${part}drawer${String(i)}`,
      box(x + 4 - pull, dy + 1.5, w - 8 + pull * 0.4, drawerH - 3),
      fill,
      { c: 2, gouge: gouge("cream", 0.03, 8, 18, 1.6, 0.35) },
    );
    const mid = x + w / 2 - pull;
    p.cut(`${part}card${String(i)}`, box(mid - 10, dy + 5, 20, 8), "cream", {
      c: 1.4,
      jitter: 0.4,
    });
    p.ribbon(`${part}pull${String(i)}`, [mid - 8, dy + 18, mid + 8, dy + 18], 4, 4, null);
  }
}

function gulls(p: Press): void {
  // Great rubber stamp for a mast.
  p.cut("stamphandle", [300, 32, 296, 12, 312, 3, 328, 12, 324, 32, 330, 60, 294, 60], "coral", {
    c: 3.2,
    gouge: gouge("cream", 1.4, 9, 16, 2, 0.45),
  });
  p.cut("stampbase", [274, 56, 350, 56, 354, 74, 270, 74], "coral", { c: 3.2 });
  p.cut("stamprubber", box(276, 72, 72, 9), null);
  cabinet(p, "tall", 252, 80, 50, 4, 24, "foam", 1);
  cabinet(p, "short", 302, 104, 52, 3, 24, "foam");
  // Desk lamp and in-tray for the clerk on watch.
  p.ribbon("lampA", [226, 182, 236, 160, 220, 142], 4, 4, null);
  p.cut("lampshade", [210, 150, 214, 134, 228, 134, 234, 146], "coral", { c: 2.2 });
  // Drawers laid on their backs: a barge made of paperwork.
  for (let i = 0; i < 5; i += 1) cabinet(p, `low${String(i)}`, 40 + i * 64, 196, 64, 2, 54, "foam");
  p.cut("deck", [24, DECK_Y, 376, DECK_Y, 372, 200, 28, 200], "coral", {
    c: 3.4,
    gouge: gouge("cream", 0.02, 6, 26, 1.8, 0.4),
  });
  p.cut("fender", [18, 292, 382, 292, 366, 328, 34, 328], "dusk", {
    c: 3,
    gouge: gouge("foam", 0.02, 9, 26, 2, 0.35),
  });
}

function barrow(p: Press, part: string, x: number, flip: 1 | -1): void {
  const at = (dx: number): number => x + dx * flip;
  p.hollow(part, [at(-46), 214, at(40), 214, at(26), 262, at(-30), 262], "moss", {
    c: 3.2,
    gouge: gouge("cream", 0.4, 10, 18, 2, 0.35),
  });
  p.cut(`${part}wheel`, oval(at(38), 284, 25, 25, 14), "cream", { c: 5 });
  for (const a of [0.2, 1.25, 2.3]) {
    p.ribbon(
      `${part}spoke${String(a)}`,
      [
        at(38) - Math.cos(a) * 21,
        284 - Math.sin(a) * 21,
        at(38) + Math.cos(a) * 21,
        284 + Math.sin(a) * 21,
      ],
      3.4,
      3.4,
      null,
    );
  }
  p.dot(at(38), 284, 6);
  p.ribbon(`${part}fork`, [at(4), 258, at(40), 284], 7, 6, "mustard", { c: 2 });
  p.ribbon(`${part}leg`, [at(-24), 260, at(-30), 300], 7, 6, "mustard", { c: 2 });
}

function stoats(p: Press): void {
  // A garden shed, a little crooked.
  p.cut("wall", [250, 84, 346, 78, 350, 186, 246, 186], "mustard", {
    c: 3.4,
    gouge: gouge("ink", Math.PI / 2, 15, 30, 1.6, 0.85),
  });
  p.cut("doorway", [264, 116, 296, 114, 297, 184, 263, 184], null);
  p.cut("window", box(309, 110, 28, 28), "straw", { c: 3 });
  p.ribbon("barA", [309, 124, 337, 124], 3, 3, null);
  p.ribbon("barB", [323, 110, 323, 138], 3, 3, null);
  p.cut("roof", [232, 86, 256, 36, 338, 28, 366, 78, 352, 88, 246, 96], "brick", {
    c: 3.6,
    gouge: gouge("coral", 1.95, 11, 22, 2.2, 0.6),
  });
  p.cut("stovepipe", [310, 34, 310, 8, 326, 6, 327, 32], null);
  p.cut("cowl", [302, 13, 318, 3, 335, 10, 334, 16, 304, 18], null);
  // Odd boots, drying.
  p.ribbon("line", [60, 108, 150, 122, 250, 100], 2.6, 2.6, null);
  p.ribbon("linepost", [59, 184, 59, 100], 7, 6, "mustard", { c: 2 });
  for (const [i, x] of [92, 142, 196].entries()) {
    const y = [115, 121, 114][i] ?? 116;
    p.hollow(
      `boot${String(i)}`,
      [x, y, x + 13, y, x + 13, y + 19, x + 23, y + 22, x + 23, y + 29, x, y + 29],
      "moss",
      { c: 2.2 },
    );
  }
  barrow(p, "barrowA", 92, -1);
  barrow(p, "barrowB", 308, 1);
  p.cut("crate", box(148, 206, 104, 76), "mustard", {
    c: 3.4,
    gouge: gouge("ink", 0, 17, 34, 1.7, 0.85),
  });
  p.ribbon("crateX", [154, 212, 246, 276], 10, 10, "mustard", { c: 2.4 });
  p.cut("deck", [22, DECK_Y, 378, DECK_Y, 374, 206, 26, 206], "mustard", {
    c: 3.4,
    gouge: gouge("ink", 0, 9, 34, 1.7, 0.6),
  });
  p.cut("bilge", [28, 282, 372, 282, 356, 328, 44, 328], "brick", {
    c: 3.2,
    gouge: gouge("coral", 0.02, 10, 28, 2.2, 0.45),
  });
}

function shade(p: Press, part: string, x: number, y: number, w: number, h: number): void {
  p.cut(part, [x - w * 0.24, y, x + w * 0.24, y, x + w * 0.5, y + h, x - w * 0.5, y + h], "coral", {
    c: 3,
    gouge: gouge("straw", Math.PI / 2, 9, h * 0.4, 2, 0.6),
  });
  p.ribbon(`${part}fringe`, [x - w * 0.53, y + h, x + w * 0.53, y + h], 7, 7, "straw", { c: 1.9 });
}

function hushmoths(p: Press): void {
  // One enormous lampshade, lived in.
  p.ribbon("bigpole", [298, 186, 298, 100], 12, 12, "straw", { c: 2.4 });
  shade(p, "bigshade", 298, 12, 148, 104);
  p.cut("finial", oval(298, 8, 8, 8, 9), "straw", { c: 2.2 });
  p.cut("hatch", [282, 114, 284, 82, 298, 72, 312, 82, 314, 114], null);
  p.dot(293, 96, 3.4, 4, "cream");
  p.dot(305, 96, 3.4, 4, "cream");
  p.ribbon("smallpole", [66, 186, 66, 130], 7, 7, "straw", { c: 2 });
  shade(p, "smallshade", 66, 92, 58, 42);
  p.ribbon("cord", [84, 118, 150, 142, 236, 112], 3, 3, null);
  for (const [i, x] of [118, 160, 202].entries()) {
    p.cut(`bulb${String(i)}`, oval(x, [137, 143, 134][i] ?? 138, 7, 9, 9), "straw", { c: 2 });
  }
  // Hull hung with velvet curtains.
  p.flat("backing", box(40, 196, 320, 124), "ink");
  for (let i = 0; i < 6; i += 1) {
    const x = 32 + i * 56;
    p.hollow(
      `drape${String(i)}`,
      [
        x,
        194,
        x + 58,
        194,
        x + 55,
        250,
        x + 46,
        292,
        x + 57,
        322,
        x + 3,
        322,
        x + 12,
        292,
        x + 4,
        250,
      ],
      "plum",
      { c: 3.2, gouge: gouge("coral", Math.PI / 2, 9, 34, 2.4, 0.45) },
    );
    p.ribbon(`tie${String(i)}`, [x + 9, 290, x + 49, 290], 8, 8, "straw", { c: 2 });
    p.cut(`tassel${String(i)}`, [x + 26, 292, x + 33, 292, x + 36, 310, x + 23, 310], "straw", {
      c: 1.8,
    });
  }
  p.cut("deck", [22, DECK_Y, 378, DECK_Y, 374, 203, 26, 203], "straw", {
    c: 3.4,
    gouge: gouge("coral", 0.02, 7, 28, 1.8, 0.45),
  });
  for (let i = 0; i < 9; i += 1) {
    p.cut(`scallop${String(i)}`, [31 + i * 38, 200, 67 + i * 38, 200, 49 + i * 38, 218], "coral", {
      c: 2.2,
    });
  }
}

/** The cider mill. Its platform underside is the anchor: put it at the top of the stilts. */
function mill(p: Press): void {
  // Tall half: the press house.
  p.cut("tower", [64, 118, 188, 118, 194, 322, 56, 322], "cream", {
    c: 3.6,
    gouge: gouge("teal", 0.02, 15, 22, 1.8, 0.3),
  });
  for (const x of [92, 126, 160])
    p.ribbon(`beam${String(x)}`, [x, 200, x, 320], 7, 7, "brick", { c: 1.8 });
  p.ribbon("beamH", [58, 206, 192, 206], 9, 9, "brick", { c: 2 });
  p.ribbon("beamD", [60, 318, 92, 210], 7, 7, "brick", { c: 1.8 });
  p.cut("roof", [40, 126, 100, 44, 146, 44, 208, 126, 196, 136, 52, 136], "teal", {
    c: 3.8,
    gouge: gouge("foam", 1.2, 12, 20, 2.2, 0.5),
  });
  p.cut("cupola", [108, 46, 110, 24, 136, 24, 138, 46], "cream", { c: 2.8 });
  p.cut("cap", [100, 28, 123, 6, 146, 28], "teal", { c: 2.8 });
  // The Long Spoon: a ladle the size of a tree, slung across the roof.
  p.ribbon("spoonstem", [60, 122, 200, 70, 370, 14], 11, 8, "mustard", {
    c: 2.4,
    gouge: gouge("straw", -0.36, 5, 20, 1.6, 0.6),
  });
  p.hollow(
    "spoonbowl",
    [86, 104, 88, 128, 74, 150, 48, 158, 22, 148, 8, 126, 8, 108, 24, 112, 46, 116, 68, 112],
    "mustard",
    { c: 3.4, gouge: gouge("straw", -0.2, 9, 18, 2.2, 0.6) },
  );
  p.cut("spoonlip", oval(47, 108, 40, 9, 14), null);
  p.cut("windowA", [108, 156, 108, 146, 125, 138, 142, 146, 142, 186, 108, 186], "mustard", {
    c: 3,
  });
  p.ribbon("glazeA", [125, 142, 125, 184], 3, 3, null);
  p.ribbon("glazeB", [110, 164, 140, 164], 3, 3, null);
  // Millwheel of apple scoops.
  p.cut("wheel", oval(46, 252, 42, 42, 16), "brick", { c: 4 });
  p.cut("wheelgap", oval(46, 252, 29, 29, 14), "cream", { c: 3 });
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI + 0.3;
    p.ribbon(
      `spoke${String(i)}`,
      [
        46 - Math.cos(a) * 38,
        252 - Math.sin(a) * 38,
        46 + Math.cos(a) * 38,
        252 + Math.sin(a) * 38,
      ],
      5,
      5,
      null,
    );
  }
  p.cut("axle", oval(46, 252, 8, 8, 9), "mustard", { c: 2.4 });
  // Low half: the balcony where Hester stands, with barrels stacked beneath.
  p.cut("cellar", [194, 236, 366, 236, 366, 322, 194, 322], "brick", {
    c: 3.4,
    gouge: gouge("coral", Math.PI / 2, 12, 26, 2, 0.45),
  });
  for (const [i, x] of [226, 278, 330].entries()) {
    p.cut(`vat${String(i)}`, oval(x, 284, 22, 23, 13), "mustard", { c: 3.2 });
    p.cut(`vatlid${String(i)}`, oval(x, 284, 13, 14, 11), "mustard", {
      c: 2,
      gouge: gouge("straw", 0.4, 7, 12, 1.8, 0.7),
    });
    p.dot(x, 290, 2.8);
  }
  p.cut("balcony", [188, 226, 382, 226, 380, 240, 190, 240], "cream", { c: 3 });
  p.cut("platform", [18, 314, 388, 314, 384, 334, 22, 334], "teal", {
    c: 3.6,
    gouge: gouge("foam", 0.02, 8, 26, 2, 0.45),
  });
}

function stilt(p: Press): void {
  p.cut("post", [8, 4, 38, 4, 36, 60, 40, 154, 4, 154, 9, 60], "mustard", {
    c: 3.4,
    gouge: gouge("straw", Math.PI / 2, 8, 24, 2, 0.55),
  });
  p.ribbon("ropeA", [5, 22, 23, 26, 41, 22], 8, 8, "cream", { c: 2 });
  p.ribbon("ropeB", [4, 128, 23, 132, 43, 128], 8, 8, "cream", { c: 2 });
  // Painted target: rings, so it reads without colour.
  p.cut("ringA", oval(23, 76, 18, 21, 13), "cream", { c: 2.8 });
  p.cut("ringB", oval(23, 76, 12, 14.5, 12), "coral", { c: 2 });
  p.cut("ringC", oval(23, 76, 5.4, 7, 9), "cream", { c: 1.6 });
}

function stiltBroken(p: Press): void {
  p.cut("top", [8, 4, 38, 4, 36, 30, 31, 22, 26, 42, 20, 25, 14, 36, 9, 24], "mustard", { c: 3 });
  p.cut("stump", [8, 116, 14, 98, 19, 112, 26, 92, 30, 110, 37, 102, 40, 154, 4, 154], "mustard", {
    c: 3.2,
    gouge: gouge("straw", Math.PI / 2, 8, 18, 2, 0.55),
  });
  p.ribbon("rope", [4, 134, 23, 138, 43, 134], 8, 8, "cream", { c: 2 });
  p.cut("chip", [30, 58, 42, 66, 28, 74], "cream", { c: 1.8 });
  p.cut("chipB", [6, 62, 16, 70, 4, 82], "mustard", { c: 1.8 });
}

function pin(p: Press): void {
  p.ctx.translate(7, 7);
  // A capstan cog with one fat peg through it.
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    p.cut(
      `tooth${String(i)}`,
      oval(24 + Math.cos(a) * 17, 24 + Math.sin(a) * 17, 5.6, 5.6, 6),
      "mustard",
      { c: 2 },
    );
  }
  p.cut("cog", oval(24, 24, 17, 17, 13), "mustard", { c: 2.8 });
  p.cut("ring", oval(24, 24, 11, 11, 11), "coral", { c: 2 });
  p.cut("peg", [18, 12, 30, 12, 28, 37, 20, 37], "cream", { c: 2.2 });
  p.cut("head", [15, 6, 33, 6, 32, 15, 16, 15], "cream", { c: 2.2 });
}

function pinBroken(p: Press): void {
  p.ctx.translate(7, 7);
  p.cut("cog", [10, 16, 20, 9, 24, 20, 34, 10, 41, 20, 38, 34, 27, 41, 13, 37, 7, 27], "mustard", {
    c: 2.8,
  });
  p.cut("hole", [18, 20, 27, 17, 31, 27, 23, 32, 16, 28], null);
  p.cut("pegA", [30, 2, 43, 6, 38, 17, 31, 11], "cream", { c: 1.9 });
  p.cut("pegB", [5, 38, 15, 31, 18, 41, 10, 46], "cream", { c: 1.9 });
}

/** A pressure teapot: every rival's idea of artillery. Fires to the left. */
function rivalGun(p: Press): void {
  p.cut("block", [14, 48, 58, 48, 62, 64, 10, 64], "dusk", { c: 2.6 });
  p.hollow("handle", [48, 22, 64, 20, 66, 40, 50, 48, 50, 42, 60, 36, 59, 27, 48, 29], "coral", {
    c: 1.8,
  });
  p.cut("spout", [22, 46, 9, 28, 2, 12, 16, 6, 21, 18, 34, 28], "coral", { c: 2.6 });
  p.dot(9, 9.5, 6.4, 4.4);
  p.cut("pot", [18, 40, 23, 25, 38, 20, 51, 26, 55, 40, 49, 53, 24, 53], "coral", {
    c: 3,
    gouge: gouge("cream", 1.2, 9, 12, 1.9, 0.45),
  });
  p.cut("lid", [25, 23, 30, 15, 45, 15, 50, 23], "coral", { c: 2.2 });
  p.cut("knob", oval(37.5, 12, 4.4, 4, 8), "cream", { c: 1.7 });
}

function rivalGunBroken(p: Press): void {
  p.cut("block", [14, 48, 58, 48, 62, 64, 10, 64], "dusk", { c: 2.6 });
  p.cut(
    "pot",
    [18, 42, 21, 32, 28, 36, 31, 26, 38, 35, 44, 25, 48, 34, 55, 32, 53, 46, 48, 53, 24, 53],
    "coral",
    {
      c: 2.8,
    },
  );
  p.cut("gash", [30, 40, 38, 37, 42, 46, 34, 50], null);
  p.cut("spout", [2, 62, 10, 50, 19, 52, 16, 63], "coral", { c: 2 });
  p.hollow("puffA", [30, 22, 24, 14, 29, 3, 31, 11, 37, 20], "cream", { c: 1.5 });
  p.hollow("puffB", [44, 20, 39, 13, 43, 5, 45, 12, 50, 18], "cream", { c: 1.5 });
}

const HULLS: Readonly<Record<HullName, HullDrawing>> = {
  gulls: { ...RAFT, paint: gulls },
  stoats: { ...RAFT, paint: stoats },
  hushmoths: { ...RAFT, paint: hushmoths },
  mill: { w: 400, h: 340, anchorX: 200, anchorY: 334, paint: mill },
  stilt: { w: 46, h: 158, anchorX: 23, anchorY: 79, paint: stilt },
  stiltBroken: { w: 46, h: 158, anchorX: 23, anchorY: 79, paint: stiltBroken },
  pin: { w: 62, h: 62, anchorX: 31, anchorY: 31, lift: true, margin: 2, paint: pin },
  pinBroken: { w: 62, h: 62, anchorX: 31, anchorY: 31, lift: true, paint: pinBroken },
  gun: { w: 72, h: 72, anchorX: 36, anchorY: 36, paint: rivalGun },
  gunBroken: { w: 72, h: 72, anchorX: 36, anchorY: 36, paint: rivalGunBroken },
};

export function hullSheet(name: HullName): ArtSheet {
  const drawing = HULLS[name];
  return {
    width: drawing.w,
    height: drawing.h,
    anchorX: drawing.anchorX,
    anchorY: drawing.anchorY,
    wear: 0.012,
    margin: drawing.margin ?? 0,
    lift: drawing.lift ?? false,
    paint(p) {
      drawing.paint(p);
    },
  };
}
