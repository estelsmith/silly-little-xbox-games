import type { AnimalPose, FaceId, SpeciesId } from "../contracts.ts";
import { INK, type InkName } from "./palette.ts";
import { type ArtSheet, gouge, oval, type Press } from "./press.ts";

/** The captain is an otter in a folded-newspaper hat, so the player never loses them in the crew. */
type AnimalArtSpecies = SpeciesId | "captain";
type Mood = FaceId;

interface Rig {
  readonly lean: number;
  readonly dx: number;
  readonly dy: number;
  /** Foot offsets: positive is forward, lift is up. */
  readonly near: number;
  readonly far: number;
  readonly nearLift: number;
  readonly farLift: number;
  readonly arm: "down" | "swing" | "climb" | "work" | "flail";
  readonly mood: Mood;
}

const RIGS: Readonly<Record<AnimalPose, Rig>> = {
  stand: {
    lean: 0,
    dx: 0,
    dy: 0,
    near: 0,
    far: 0,
    nearLift: 0,
    farLift: 0,
    arm: "down",
    mood: "fine",
  },
  step: {
    lean: 0.07,
    dx: 0,
    dy: -2,
    near: 6,
    far: -6,
    nearLift: 3,
    farLift: 0,
    arm: "swing",
    mood: "fine",
  },
  climb: {
    lean: -0.17,
    dx: 1,
    dy: -2,
    near: 7,
    far: -2,
    nearLift: 7,
    farLift: 1,
    arm: "climb",
    mood: "fine",
  },
  work: {
    lean: 0.13,
    dx: -1,
    dy: 0,
    near: 3,
    far: -4,
    nearLift: 0,
    farLift: 0,
    arm: "work",
    mood: "fine",
  },
  dizzy: {
    lean: -0.2,
    dx: 3,
    dy: 0,
    near: 3,
    far: -3,
    nearLift: 0,
    farLift: 0,
    arm: "flail",
    mood: "dizzy",
  },
};

function eye(p: Press, x: number, y: number, r: number, mood: Mood): void {
  if (mood === "dizzy") {
    const big = r + 1.6;
    p.dot(x, y, big + 1.1);
    p.dot(x, y, big, big, "cream");
    const { ctx } = p;
    ctx.strokeStyle = INK.ink;
    ctx.lineWidth = Math.max(1.1, r * 0.36);
    ctx.lineCap = "round";
    ctx.beginPath();
    for (let i = 0; i <= 22; i += 1) {
      const a = i * 0.46;
      const reach = (i / 22) * (big - 0.8);
      ctx.lineTo(x + Math.cos(a) * reach, y + Math.sin(a) * reach);
    }
    ctx.stroke();
    return;
  }
  p.dot(x, y, r + 0.7);
  p.dot(x, y, r, r * 1.08, "cream");
  const lookUp = mood === "hungry";
  p.dot(x + r * 0.28, y + (lookUp ? -r * 0.3 : r * 0.12), r * 0.56);
  if (mood === "glum") {
    // A drooping lid and a tear: sad reads from the shape, not the colour.
    const { ctx } = p;
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(x, y, r + 0.7, r + 0.9, 0, 0, Math.PI * 2);
    ctx.clip();
    p.flat(
      "lid",
      [x - r - 2, y + r * 0.1, x + r + 2, y - r * 0.75, x + r + 2, y - r - 3, x - r - 2, y - r - 3],
      "ink",
      0,
      0,
    );
    ctx.restore();
    p.cut(
      `tear${String(x)}`,
      [x, y + r + 0.5, x + 2.5, y + r + 5, x, y + r + 7.4, x - 2.5, y + r + 5],
      "foam",
      { c: 0.9, jitter: 0 },
    );
  }
}

function mouth(p: Press, x0: number, x1: number, y: number, dip: number, mood: Mood): void {
  const mid = (x0 + x1) / 2;
  if (mood === "hungry") {
    p.dot(mid, y + 1.5, (x1 - x0) * 0.32, Math.max(3, dip));
    p.dot(mid + 1, y + 3.4, (x1 - x0) * 0.2, Math.max(1.6, dip * 0.5), "coral");
    return;
  }
  const bend = mood === "fine" ? dip : -dip * 0.9;
  p.curve([x0, y - bend * 0.3, mid, y + bend, x1, y - bend * 0.3], 2.1);
}

/** One arm as a tapered band with a round paw. Working paws swing a mallet clear of the body. */
function arm(
  p: Press,
  x: number,
  y: number,
  rig: Rig,
  reach: number,
  width: number,
  fill: InkName | null,
  paw: InkName,
  tilt = 0,
): void {
  const poses: Record<Rig["arm"], readonly number[]> = {
    down: [x - 8, y, x - 4, y + reach * 0.5, x + 1, y + reach * 0.7],
    swing: [x - 6, y, x + 1, y + reach * 0.35, x + reach * 0.55, y + reach * 0.3],
    climb: [x, y, x + reach * 0.55, y - 1, x + reach, y - reach * 0.45],
    work: [x, y, x + reach * 0.5, y + 2, x + reach * 0.95, y - 2],
    flail: [x - 4, y, x + reach * 0.5, y + 2, x + reach, y - reach * 0.3],
  };
  const spine = poses[rig.arm];
  const tipX = spine[4] ?? x;
  const tipY = spine[5] ?? y;
  if (rig.arm === "climb") {
    p.ribbon(
      "arm2",
      [x - 1, y + 8, x + reach * 0.5, y + 9, x + reach * 0.95, y + 5],
      width,
      width * 0.8,
      fill,
      {
        c: 1.4,
      },
    );
    p.dot(x + reach * 0.95, y + 5, width * 0.56);
  }
  if (rig.arm === "work") {
    p.posed(tipX, tipY, tilt, 0, 0, () => {
      p.ribbon("shaft", [tipX - 2, tipY + 4, tipX + 4, tipY - 12], 3.4, 3.4, "mustard", { c: 1 });
      p.cut(
        "mallet",
        [tipX - 3, tipY - 20, tipX + 12, tipY - 15, tipX + 9, tipY - 7, tipX - 6, tipY - 12],
        "straw",
        { c: 1.8, jitter: 0.4 },
      );
    });
  }
  p.ribbon("arm", spine, width, width * 0.8, fill, { c: 1.4 });
  p.dot(tipX, tipY, width * 0.56 + 1);
  p.dot(tipX, tipY, width * 0.56 - 0.4, width * 0.56 - 0.4, paw);
}

function foot(p: Press, part: string, x: number, y: number, fill: InkName | null): void {
  p.cut(part, [x - 5, y - 6, x + 3, y - 6, x + 8, y - 1, x + 7, y, x - 5, y], fill, {
    c: 1.3,
    jitter: 0.4,
  });
}

// ------------------------------------------------------------------ otter
function otterHead(p: Press, mood: Mood, captain: boolean): void {
  p.cut("ear", oval(24, 13, 4, 4.4, 8), null, { jitter: 0.3 });
  p.dot(24, 13, 1.6, 1.8, "coral");
  // Flat crown and a blunt, whiskery muzzle: pointed snouts read as badgers.
  p.cut(
    "head",
    [19, 21, 24, 11, 35, 7, 48, 7, 58, 12, 62, 20, 59, 29, 48, 33, 33, 33, 22, 30],
    null,
  );
  p.cut("muzzle", [44, 19, 52, 15.5, 60, 17, 63.5, 23, 60, 29, 51, 31.5, 43, 28], "cream", {
    c: 1.4,
  });
  p.dot(58.5, 15.8, 4.6, 3.4);
  mouth(p, 47, 60, 25.4, 2.6, mood);
  for (const y of [20.5, 23.5]) p.curve([46.5, y, 49.5, y, 52, y - 0.4], 0.9);
  eye(p, 40.5, 15, 3.5, mood);
  if (captain) {
    // Folded newspaper boat hat with column lines.
    p.cut("hat", [17, 12, 25, 7, 32, -8, 41, 3, 52, 4, 47, 10, 31, 13], "cream", { c: 1.8 });
    p.curve([32, -5, 32, 3, 31, 11], 1.3);
    p.curve([34, 6, 38, 6, 43, 7], 1.1);
    p.curve([21, 9.6, 24, 9.4, 27, 9.6], 1.1);
  }
}

function otterBody(p: Press, rig: Rig, captain: boolean): void {
  p.ribbon("tail", [26, 54, 16, 56, 9, 48, 7, 37, 11, 28], 13, 6.5, null);
  p.curve([10, 40, 11, 46, 15, 50], 1.4, "cream");
  p.curve([13, 38, 14, 42, 17, 46], 1.2, "cream");
  foot(p, "far", 25 + rig.far, 60 - rig.farLift, null);
  p.cut("body", [19, 36, 32, 25, 45, 33, 47, 46, 44, 59, 20, 59, 15, 49], null);
  p.cut("belly", [35, 35, 43, 35, 44, 47, 42, 57, 34, 57, 32, 46], "cream", { c: 0.6 });
  p.gouged("fur", [16, 38, 30, 32, 31, 56, 18, 56], gouge("cream", 1.35, 7, 8, 1.2, 0.5));
  foot(p, "near", 38 + rig.near, 60 - rig.nearLift, null);

  otterHead(p, rig.mood, captain);
  const scarf: InkName = captain ? "mustard" : "coral";
  p.hollow("scarftail", [19, 34, 26, 36, 20, 53, 11, 50], scarf, { c: 1.5 });
  p.curve([14, 47, 17, 48, 20, 49], 1.2);
  if (rig.arm === "down" || rig.arm === "swing") arm(p, 38, 41, rig, 17, 6.5, null, "cream");
  p.hollow("scarf", [19, 29, 34, 33, 48, 29, 49, 36, 34, 41, 18, 37], scarf, { c: 1.6 });
  if (rig.arm !== "down" && rig.arm !== "swing") arm(p, 42, 43, rig, 20, 6.5, null, "cream");
}

// ------------------------------------------------------------------ puffin
function puffinHead(p: Press, mood: Mood): void {
  p.cut("head", [19, 15, 27, 6, 39, 7, 45, 16, 43, 28, 25, 31, 17, 23], null);
  p.cut("face", [27, 12, 38, 10, 43, 18, 40, 26, 29, 26, 25, 19], "cream", { c: 0.4 });
  if (mood === "hungry") {
    p.cut("lower", [40, 23, 51, 25, 58, 31, 48, 31, 40, 28], "mustard", { c: 1.7 });
    p.cut("bill", [38, 8, 50, 7, 63, 17, 51, 21, 40, 22], "coral", { c: 1.9 });
  } else {
    p.cut("bill", [38, 8, 50, 9, 63, 21, 52, 27, 39, 27], "coral", { c: 1.9 });
    p.curve([42, 19, 50, 20, 59, mood === "fine" ? 21 : 24], 1.5);
  }
  p.flat("stripe", [44, 10, 47.5, 10.5, 47, 24, 43, 24], "mustard", 0.2, 0);
  eye(p, 34, 17, 3.1, mood);
  p.curve([28, 21, 31, 24, 36, 24], 1.3);
}

function puffinBody(p: Press, rig: Rig): void {
  p.cut("far", footWeb(29 + rig.far, 60 - rig.farLift), "mustard", { c: 1.3, jitter: 0.3 });
  p.cut("body", [18, 30, 30, 24, 44, 28, 49, 41, 43, 57, 23, 57, 13, 46], null);
  p.cut("front", [33, 31, 43, 31, 46, 43, 41, 55, 31, 55, 30, 42], "cream", { c: 0.8 });
  p.cut("near", footWeb(41 + rig.near, 60 - rig.nearLift), "mustard", { c: 1.3, jitter: 0.3 });
  if (rig.arm === "work" || rig.arm === "climb") {
    if (rig.arm === "climb") p.ribbon("wing2", [38, 44, 48, 43, 57, 39], 7, 4.5, null);
    if (rig.arm === "work") {
      p.ribbon("shaft", [57, 46, 65, 31], 3.4, 3.4, "mustard", { c: 1 });
      p.cut("mallet", [58, 27, 72, 32, 69, 40, 56, 35], "straw", { c: 1.8, jitter: 0.4 });
    }
    p.ribbon(
      "wing",
      [34, 38, 48, 39, rig.arm === "work" ? 60 : 59, 36 + (rig.arm === "work" ? 6 : -3)],
      8.5,
      5,
      null,
    );
  }
  // Tea-towel cape with a woven border.
  const flap = rig.arm === "swing" ? -5 : 0;
  p.hollow("cape", [21, 28, 31, 30, 29, 46, 22, 52, 8 + flap, 52, 11, 40], "teal", {
    c: 1.7,
    gouge: gouge("cream", 1.15, 7, 8, 1.3, 0.75),
  });
  p.ribbon("knot", [18, 28, 30, 32, 43, 28], 4.5, 4.5, "teal", { c: 1.2 });
  puffinHead(p, rig.mood);
}

function footWeb(x: number, y: number): number[] {
  return [x - 6, y, x - 2, y - 7, x + 2, y - 7, x + 9, y];
}

// ------------------------------------------------------------------ crab
function crabShell(p: Press, mood: Mood): void {
  for (const x of [28, 43]) {
    p.ribbon(`stalk${String(x)}`, [x + 1, 32, x, 22], 5, 4, null);
    eye(p, x, 19, 4.2, mood);
  }
  p.cut("shell", [9, 39, 17, 29, 35, 26, 53, 29, 61, 39, 56, 51, 36, 55, 15, 51], "coral", {
    c: 2.8,
    gouge: gouge("straw", 0.08, 7, 10, 1.5, 0.45),
  });
  mouth(p, 28, 44, 43, 4, mood);
  p.cut("thimble", [28, 4, 41, 3, 44, 13, 26, 14], "mustard", { c: 1.6 });
  for (const x of [32, 36, 40]) p.dot(x, 8.4, 1.1);
  for (const x of [31, 35, 39]) p.dot(x, 11.2, 0.9);
}

function claw(p: Press, part: string, x: number, y: number, side: 1 | -1, open: number): void {
  // Two unequal fingers around a deep notch, so the claw reads as a solid black shape.
  const s = side;
  p.hollow(
    part,
    [
      x - 5 * s,
      y + 13,
      x - 9 * s,
      y + 2,
      x - 6 * s,
      y - 9,
      x - open * s,
      y - 12,
      x - 1 * s,
      y - 1,
      x + 4 * s,
      y - 9,
      x + 9 * s,
      y - 5,
      x + 8 * s,
      y + 5,
      x + 2 * s,
      y + 13,
    ],
    "coral",
    { c: 1.9 },
  );
}

function crabBody(p: Press, rig: Rig): void {
  const legs = [15, 23, 47, 55];
  legs.forEach((x, i) => {
    const side = i < 2 ? -1 : 1;
    const shift = i % 2 === 0 ? rig.near * 0.5 : rig.far * 0.5;
    const lift = i % 2 === 0 ? rig.nearLift * 0.6 : rig.farLift;
    p.ribbon(
      `leg${String(i)}`,
      [x, 47, x + side * 6 + shift, 51, x + side * 6 + shift, 60 - lift],
      6,
      3,
      null,
    );
  });
  const up = rig.arm === "work" || rig.arm === "climb" ? -4 : 0;
  const droop = rig.arm === "flail" ? 6 : 0;
  const left = rig.arm === "work" ? 8 : rig.arm === "climb" ? -4 : droop;
  p.ribbon("armL", [15, 38, 7, 34, 11, 26 + left], 6, 5, "coral", { c: 1.4 });
  p.ribbon("armR", [55, 38, 64, 34, 60, 26 + droop + up], 6, 5, "coral", { c: 1.4 });
  claw(p, "clawL", 13, 17 + left, -1, 1);
  claw(p, "clawR", 59, 17 + droop + up, 1, rig.arm === "work" ? 5 : 2);
  crabShell(p, rig.mood);
}

// ------------------------------------------------------------------ toad
function toadHead(p: Press, mood: Mood): void {
  p.cut("domeL", oval(30, 10, 8, 8.5, 9), "moss", { c: 2 });
  p.cut("domeR", oval(48, 10, 7.5, 8, 9), "moss", { c: 2 });
  p.cut("head", [14, 26, 19, 15, 30, 13, 47, 13, 58, 16, 65, 26, 59, 34, 38, 37, 18, 34], "moss", {
    c: 2.4,
  });
  eye(p, 31, 10, 4.5, mood);
  eye(p, 49, 10, 4.5, mood);
  if (mood === "hungry") {
    p.cut("gape", [24, 25, 42, 28, 62, 24, 56, 34, 40, 37, 28, 33], null, { jitter: 0.3 });
    p.dot(43, 33, 8, 3, "coral");
  } else {
    const dip = mood === "fine" ? 6 : -4;
    p.curve([21, 25 - dip * 0.1, 42, 26 + dip, 62, 23 - dip * 0.1], 2.6);
  }
  p.dot(58, 19.5, 1);
  p.dot(55, 19, 1);
  for (const [x, y] of [
    [20, 21],
    [24, 18],
  ] as const) {
    p.dot(x, y, 1.6, 1.4, "straw");
  }
}

function toadBody(p: Press, rig: Rig): void {
  foot(p, "far", 21 + rig.far, 60 - rig.farLift, "moss");
  p.cut("haunch", [4, 50, 9, 40, 20, 38, 24, 50, 21, 59, 6, 59], "moss", { c: 2.4 });
  p.cut("body", [13, 38, 24, 28, 48, 27, 58, 38, 59, 52, 53, 59, 16, 59, 10, 50], "moss", {
    c: 2.8,
    gouge: gouge("straw", 1.3, 8, 7, 1.6, 0.4),
  });
  p.cut("belly", [31, 38, 54, 37, 55, 50, 50, 57, 32, 57, 27, 48], "cream", { c: 0.9 });
  foot(p, "near", 45 + rig.near, 60 - rig.nearLift, "moss");
  p.ribbon("braceA", [33, 34, 35, 46, 34, 57], 5, 5, "coral", { c: 1.1 });
  p.ribbon("braceB", [50, 34, 52, 46, 49, 57], 5, 5, "coral", { c: 1.1 });
  p.dot(34.6, 47, 1.5, 1.5, "cream");
  p.dot(51.3, 47, 1.5, 1.5, "cream");
  arm(p, rig.arm === "down" || rig.arm === "swing" ? 30 : 48, 42, rig, 18, 7, "moss", "straw");
  toadHead(p, rig.mood);
}

// ------------------------------------------------------------------ hedgehog
function spines(): number[] {
  const outline: number[] = [];
  for (let i = 0; i <= 15; i += 1) {
    const a = Math.PI * (0.95 + (i / 15) * 0.86);
    const reach = i % 2 === 0 ? 24.5 : 33;
    outline.push(37 + Math.cos(a) * reach, 45 + Math.sin(a) * reach);
  }
  return [...outline, 51, 57, 14, 59];
}

function hedgehogHead(p: Press, mood: Mood): void {
  p.cut("spines", spines(), null, {
    jitter: 0.5,
    bow: 1.6,
    gouge: gouge("mustard", 0.75, 8, 9, 1.5, 0.7),
  });
  p.cut("face", [37, 33, 51, 33, 66, 44, 63, 49, 53, 54, 39, 55, 33, 45], "cream", { c: 1.9 });
  p.dot(65, 45, 3.9, 3.4);
  eye(p, 48, 40.5, 3.2, mood);
  mouth(p, 51, 61, 49, 2.2, mood);
  p.dot(43, 47, 2.4, 1.7, "coral");
}

function hedgehogBody(p: Press, rig: Rig): void {
  foot(p, "far", 21 + rig.far, 60 - rig.farLift, null);
  foot(p, "far2", 32 + rig.near, 60 - rig.nearLift, null);
  hedgehogHead(p, rig.mood);
  foot(p, "near", 43 + rig.near, 60 - rig.nearLift, null);
  if (rig.arm !== "down") arm(p, 43, 55, rig, 16, 5.5, null, "cream", 0.95);
  colander(p);
}

function colander(p: Press): void {
  p.hollow("handle", [26, 27, 32, 23, 35, 26, 30, 31], "foam", { c: 1.5 });
  p.cut("colander", [31, 29, 34, 17, 43, 11, 53, 14, 60, 24, 61, 30, 46, 31], "foam", { c: 2 });
  p.ribbon("rim", [30, 30, 45, 32, 63, 31], 4.5, 4.5, "foam", { c: 1.3 });
  for (const [x, y] of [
    [40, 19],
    [47, 17],
    [54, 21],
    [43, 25],
    [50, 24],
  ] as const) {
    p.dot(x, y, 1.4);
  }
}

// ------------------------------------------------------------------ sheets
const BODIES: Readonly<Record<AnimalArtSpecies, (p: Press, rig: Rig) => void>> = {
  otter: (p, rig) => {
    otterBody(p, rig, false);
  },
  captain: (p, rig) => {
    otterBody(p, rig, true);
  },
  puffin: puffinBody,
  crab: crabBody,
  toad: toadBody,
  hedgehog: hedgehogBody,
};

export function animalSheet(species: AnimalArtSpecies, pose: AnimalPose): ArtSheet {
  const rig = RIGS[pose];
  const top = species === "captain" ? 18 : 8;
  return {
    width: 96,
    height: 72 + top,
    anchorX: 48,
    anchorY: 60 + top,
    wear: 0.012,
    margin: 2,
    lift: true,
    paint(p) {
      p.ctx.translate(12, top);
      // Crabs keep level: they are proud of it.
      const lean = species === "crab" ? rig.lean * 0.6 : rig.lean;
      p.posed(36, 60, lean, rig.dx, rig.dy, () => {
        BODIES[species](p, rig);
      });
    },
  };
}

interface FaceFrame {
  readonly cx: number;
  readonly cy: number;
  readonly scale: number;
  readonly head: (p: Press, mood: Mood) => void;
}

const FACES: Readonly<Record<SpeciesId, FaceFrame>> = {
  otter: {
    cx: 41,
    cy: 20,
    scale: 1.22,
    head: (p, mood) => {
      otterHead(p, mood, false);
    },
  },
  puffin: { cx: 40, cy: 18.5, scale: 1.2, head: puffinHead },
  crab: { cx: 35, cy: 29, scale: 1.02, head: crabShell },
  toad: { cx: 39, cy: 20, scale: 1.08, head: toadHead },
  hedgehog: {
    cx: 35,
    cy: 34,
    scale: 0.82,
    head: (p, mood) => {
      hedgehogHead(p, mood);
      colander(p);
    },
  },
};

/** Head only, for tags and crew cards. */
export function faceSheet(species: SpeciesId, mood: FaceId): ArtSheet {
  const frame = FACES[species];
  return {
    width: 64,
    height: 64,
    anchorX: 32,
    anchorY: 32,
    wear: 0.008,
    margin: 2,
    lift: false,
    paint(p) {
      const { ctx } = p;
      ctx.translate(32, 32);
      ctx.scale(frame.scale, frame.scale);
      if (mood === "dizzy") ctx.rotate(-0.16);
      if (mood === "glum") ctx.rotate(0.07);
      ctx.translate(-frame.cx, -frame.cy);
      frame.head(p, mood);
    },
  };
}
