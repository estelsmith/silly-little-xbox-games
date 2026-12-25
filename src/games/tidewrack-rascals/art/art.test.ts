import { Actor, type Canvas, vec } from "excalibur";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { installCanvasMock } from "../../../../tests/helpers/canvasMock.ts";
import { PART_ORDER, PARTS } from "../config.ts";
import type {
  ArtId,
  DuelTarget,
  DuelTargetKind,
  PartKind,
  PlacedPart,
  RivalId,
  Shot,
  ShotKind,
  SpeciesId,
  Walker,
} from "../contracts.ts";
import { CELL } from "../contracts.ts";
import {
  animalArtId,
  captainArtId,
  duelTargetArtId,
  gunRig,
  partArtId,
  rivalArtId,
  shotArtId,
} from "./artMap.ts";
import {
  type AnyArtId,
  artInfo,
  clearTidewrackArt,
  drawArt,
  getArt,
  listArtIds,
  prebakeArt,
  releaseArt,
  useArt,
} from "./artRegistry.ts";
import { freePicture } from "./bitmaps.ts";
import { INK, overprint, plateColor, plateSlip } from "./palette.ts";
import { drawPaperPanel, drawPaperText } from "./paperUi.ts";
import { partSheet } from "./partArt.ts";
import { Press } from "./press.ts";
import { rivalSheet } from "./rivalArt.ts";
import { seaInk, stripSheet } from "./stripArt.ts";
import { createTextureEngine } from "./testTextures.ts";

const EXTRA_IDS: readonly AnyArtId[] = [
  "captain/stand/0",
  "captain/step/1",
  "captain/climb/0",
  "captain/work/1",
  "captain/dizzy/0",
  "gun/lobber/base",
  "gun/lobber/barrel",
  "gun/doubleBass/base",
  "gun/doubleBass/barrel",
  "set/groundTopA",
  "set/groundTopB",
  "set/groundFill",
  "set/bubble",
  "set/beam",
];
const SPECIES: readonly SpeciesId[] = ["otter", "puffin", "crab", "toad", "hedgehog"];
const RIVALS: readonly RivalId[] = ["gulls", "stoats", "hushmoths", "wrens"];

/** Logs every call and property write, with a measurable text width. */
function recorder(textWidth = 100): { ctx: CanvasRenderingContext2D; log: string[] } {
  const log: string[] = [];
  const target: Record<string, unknown> = {};
  const ctx = new Proxy(target, {
    get:
      (_, name) =>
      (...args: unknown[]): unknown => {
        log.push(`${String(name)}(${JSON.stringify(args)})`);
        if (name === "measureText") return { width: textWidth };
        return { addColorStop: () => undefined };
      },
    set: (_, name, value) => {
      log.push(`${String(name)}=${String(value)}`);
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, log };
}

function part(kind: PartKind, change: Partial<PlacedPart> = {}): PlacedPart {
  return {
    id: 1,
    kind,
    col: 0,
    row: 0,
    hp: PARTS[kind].hp,
    holed: false,
    wrecked: false,
    reloadSec: 0,
    jamSec: 0,
    ...change,
  };
}

function walker(change: Partial<Walker> = {}): Walker {
  return {
    cell: 13,
    nextCell: -1,
    t: 0,
    path: [],
    pathPos: 0,
    navVersion: 0,
    stuckSec: 0,
    popSec: 0,
    popFromX: 0,
    popFromY: 0,
    facing: 1,
    ...change,
  };
}

function target(kind: DuelTargetKind, hp: number): DuelTarget {
  return { kind, x: 0, y: 0, w: 1, h: 1, hp, maxHp: 10, reloadSec: 0 };
}

function shot(kind: ShotKind): Shot {
  return {
    active: true,
    owner: "crew",
    kind,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    ageSec: 0,
    flightSec: 1,
    landX: 0,
    landY: 0,
    willHit: true,
    targetId: 0,
    damage: 1,
  };
}

let restore: () => void = () => undefined;
beforeAll(() => {
  restore = installCanvasMock();
});
afterEach(() => {
  clearTidewrackArt();
});
afterAll(() => {
  restore();
});

describe("tidewrack art registry", () => {
  it("lists every contract id exactly once", () => {
    const ids = listArtIds();
    expect(new Set(ids).size).toBe(ids.length);
    const count = (prefix: string): number => ids.filter((id) => id.startsWith(prefix)).length;
    expect(count("part/")).toBe(12 * 3);
    expect(count("animal/")).toBe(5 * 5 * 2);
    expect(count("rival/")).toBe(4 * 3);
    expect(count("hull/")).toBe(10);
    expect(count("strip/")).toBe(4 * 6);
    expect(count("face/")).toBe(5 * 4);
    expect(count("prop/")).toBe(24);
    expect(count("icon/")).toBe(25);
    expect(ids).toHaveLength(201);
  });

  it("prints every id, with the anchor inside a sane canvas", () => {
    for (const id of [...listArtIds(), ...EXTRA_IDS]) {
      const info = artInfo(id);
      expect(info.width, id).toBeGreaterThan(20);
      expect(info.height, id).toBeGreaterThan(20);
      expect(info.anchorX, id).toBeGreaterThanOrEqual(0);
      expect(info.anchorX, id).toBeLessThanOrEqual(info.width);
      expect(info.anchorY, id).toBeGreaterThanOrEqual(0);
      expect(info.anchorY, id).toBeLessThanOrEqual(info.height);
      expect(() => {
        getArt(id).execute(recorder().ctx);
      }, id).not.toThrow();
    }
  });

  it("anchors parts on their footprint, bodies on their feet and strips at the top left", () => {
    for (const kind of PART_ORDER) {
      const { width, height, anchorX, anchorY } = artInfo(`part/${kind}/whole`);
      // Equal padding on every side of the footprint.
      expect(width - anchorX * 2).toBe(PARTS[kind].w * 64);
      expect(anchorY - anchorX).toBe(PARTS[kind].h * 64);
      expect(height - anchorY).toBe(anchorX);
    }
    for (const id of listArtIds()) {
      const { width, height, anchorX, anchorY } = artInfo(id);
      // Flipping mirrors the canvas, so anything with a facing must be anchored mid-width.
      if (/^(animal|rival|prop|face|icon)\//.test(id)) expect(anchorX, id).toBe(width / 2);
      if (/^(prop|face|icon)\//.test(id)) expect(anchorY, id).toBe(height / 2);
      if (id.startsWith("strip/")) expect([anchorX, anchorY], id).toEqual([0, 0]);
    }
    expect(artInfo("captain/stand/0").anchorX * 2).toBe(artInfo("captain/stand/0").width);
  });

  it("keeps the agreed strip sizes and a cheap sky", () => {
    const size = (id: ArtId): readonly number[] => [artInfo(id).width, artInfo(id).height];
    expect(size("strip/pippin/sky")).toEqual([1344, 560]);
    expect(size("strip/lights/hills")).toEqual([1344, 160]);
    expect(size("strip/steps/orchard")).toEqual([1344, 200]);
    expect(size("strip/finale/landmark")).toEqual([480, 420]);
    expect(size("strip/pippin/waveBack")).toEqual([1344, 70]);
    expect(size("strip/pippin/waveFront")).toEqual([1344, 90]);
    expect(getArt("strip/pippin/sky").quality).toBe(1);
    expect(getArt("strip/pippin/hills").quality).toBe(2);
    expect(seaInk("pippin")).toBe("teal");
  });

  it("bakes once, releases by prefix and clears everything", () => {
    const old = getArt("strip/pippin/hills");
    const kept = getArt("strip/lights/hills");
    expect(getArt("strip/pippin/hills")).toBe(old);

    releaseArt("strip/pippin/");
    expect(getArt("strip/lights/hills")).toBe(kept);
    expect(getArt("strip/pippin/hills")).not.toBe(old);

    clearTidewrackArt();
    expect(getArt("strip/lights/hills")).not.toBe(kept);
  });

  it("hands back the texture and the pixels of what it forgets, and nothing else", () => {
    clearTidewrackArt();
    const { engine, freed } = createTextureEngine();
    prebakeArt(["strip/pippin/hills", "strip/lights/hills", "prop/fruit"]);
    releaseArt("strip/pippin/", engine);
    expect(freed).toHaveBeenCalledTimes(1);
    clearTidewrackArt(engine);
    expect(freed).toHaveBeenCalledTimes(3);
    clearTidewrackArt(engine);
    expect(freed).toHaveBeenCalledTimes(3);

    const bitmap = { width: 2688, height: 140 } as HTMLCanvasElement;
    const picture = { ctx: { canvas: bitmap } } as Canvas;
    freePicture(picture, engine);
    expect(freed).toHaveBeenLastCalledWith(bitmap);
    expect(bitmap).toEqual({ width: 1, height: 1 });
    // Without WebGL, or without an engine at all, there are still pixels to hand back.
    bitmap.width = 500;
    freePicture(picture, undefined);
    expect(bitmap.width).toBe(1);
  });

  it("leaves no working canvas behind after printing", () => {
    const made: HTMLCanvasElement[] = [];
    const real = document;
    vi.stubGlobal("document", {
      createElement: () => {
        const canvas = real.createElement("canvas");
        made.push(canvas);
        return canvas;
      },
    });
    clearTidewrackArt();
    const art = getArt("animal/otter/stand/0");
    const kept = made.length;
    art.rasterize();
    vi.unstubAllGlobals();
    const working = made.slice(kept);
    expect(working.length).toBeGreaterThan(1);
    expect(working.every(({ width, height }) => width * height === 1)).toBe(true);
  });

  it("rasterizes ahead of time, once", () => {
    const art = getArt("prop/fruit");
    expect(art.dirty).toBe(true);
    prebakeArt(["prop/fruit", "prop/fruit"]);
    expect(art.dirty).toBe(false);
    expect(getArt("prop/fruit")).toBe(art);
  });

  it("sets an actor's graphic and anchor only when the id changes", () => {
    const actor = new Actor({ pos: vec(10, 20) });
    let swaps = 0;
    const use = actor.graphics.use.bind(actor.graphics);
    actor.graphics.use = ((graphic: Parameters<typeof use>[0]) => {
      swaps += 1;
      return use(graphic);
    }) as typeof actor.graphics.use;

    for (let i = 0; i < 5; i += 1) useArt(actor, "part/lobber/whole");
    expect(swaps).toBe(1);
    const lobber = artInfo("part/lobber/whole");
    expect(actor.graphics.anchor.x).toBeCloseTo(lobber.anchorX / lobber.width);
    expect(actor.graphics.anchor.y).toBeCloseTo(lobber.anchorY / lobber.height);

    useArt(actor, "part/lobber/cracked");
    expect(swaps).toBe(2);
    expect(actor.graphics.current).toBe(getArt("part/lobber/cracked"));

    // A released id is baked again rather than left stale on the actor.
    releaseArt("part/");
    useArt(actor, "part/lobber/cracked");
    expect(swaps).toBe(3);
  });

  it("draws into other canvases around the anchor pixel", () => {
    const { ctx, log } = recorder();
    drawArt(ctx, "icon/pips", 100, 50, 2);
    const { width, height } = artInfo("icon/pips");
    expect(log).toHaveLength(1);
    expect(log[0]).toContain(
      `${String(100 - width)},${String(50 - height)},${String(width * 2)},${String(height * 2)}`,
    );
    expect(getArt("icon/pips").dirty).toBe(false);
    drawArt(ctx, "icon/pips", 0, 0);
    expect(log[1]).toContain(`${String(width)},${String(height)}`);
  });
});

describe("tidewrack prints are repeatable", () => {
  const print = (key: string, paint: (press: Press) => void): string => {
    const { ctx, log } = recorder();
    paint(new Press(ctx, key));
    return log.join("\n");
  };

  it("draws the same calls for the same key and different ones for the other pull", () => {
    const { paint } = rivalSheet("stoats", "step");
    expect(print("a", paint)).toBe(print("a", paint));
    expect(print("a", paint)).not.toBe(print("b", paint));
    const strip = stripSheet("steps", "orchard");
    expect(print("s", strip.paint)).toBe(print("s", strip.paint));
  });

  it("stands decks on whatever is in the cell below, without a gap", () => {
    for (const kind of ["doorDeck", "pianoLid"] as const) {
      const ends = print("k", partSheet(kind, "whole").paint).matchAll(
        /quadraticCurveTo\(\[.*,(-?[\d.]+)\]\)/g,
      );
      const feet = Math.max(...[...ends].map((end) => Number(end[1])));
      expect(feet, kind).toBeGreaterThan(CELL + 3);
      // Beyond the padding they would be cut off.
      expect(feet, kind).toBeLessThan(CELL + 8);
    }
  });

  it("adds cuts to a damaged part and drops a flooded float in the water", () => {
    const whole = print("k", partSheet("barrel", "whole").paint);
    const cracked = print("k", partSheet("barrel", "cracked").paint);
    const wrecked = print("k", partSheet("barrel", "wrecked").paint);
    expect(whole).not.toContain("destination-out");
    expect(cracked).toContain("destination-out");
    expect(wrecked.length).toBeGreaterThan(cracked.length);
    expect(wrecked).toContain("translate([0,6])");
    expect(print("k", partSheet("lamp", "wrecked").paint)).not.toContain("translate([0,6])");
  });
});

describe("tidewrack art map", () => {
  it("gives every part a look for each state", () => {
    for (const kind of PART_ORDER) {
      const max = PARTS[kind].hp;
      expect(partArtId(part(kind), max)).toBe(`part/${kind}/whole`);
      expect(partArtId(part(kind, { hp: max * 0.6 }), max)).toBe(`part/${kind}/whole`);
      expect(partArtId(part(kind, { hp: max * 0.59 }), max)).toBe(`part/${kind}/cracked`);
      expect(partArtId(part(kind, { hp: 5, holed: true }), max)).toBe(`part/${kind}/wrecked`);
      expect(partArtId(part(kind, { hp: 5, wrecked: true }), max)).toBe(`part/${kind}/wrecked`);
    }
  });

  it("poses animals by what they are doing", () => {
    for (const species of SPECIES) {
      const id = `animal/${species}`;
      expect(animalArtId(species, walker(), false, false, 0, 0)).toBe(`${id}/stand/0`);
      expect(animalArtId(species, walker(), true, false, 1, 0)).toBe(`${id}/work/1`);
      expect(animalArtId(species, walker({ popSec: 0.2 }), true, true, 0, 0)).toBe(`${id}/dizzy/0`);
    }
    const walking = walker({ nextCell: 14 });
    expect(animalArtId("crab", walking, true, false, 0, 0)).toBe("animal/crab/stand/0");
    expect(animalArtId("crab", walking, true, false, 0, 0.2)).toBe("animal/crab/step/0");
    expect(animalArtId("toad", walker({ nextCell: 25 }), false, false, 0, 0)).toBe(
      "animal/toad/climb/0",
    );
    expect(animalArtId("toad", walker({ popSec: 0.2 }), false, false, 0, 0)).toBe(
      "animal/toad/climb/0",
    );
    expect(captainArtId(walker(), true, false, 1, 0)).toBe("captain/work/1");
  });

  it("maps rivals, targets and shots", () => {
    for (const rival of RIVALS) {
      expect(rivalArtId(rival, false, false, 0.2)).toBe(`rival/${rival}/stand`);
      expect(rivalArtId(rival, true, false, 0.2)).toBe(`rival/${rival}/step`);
      expect(rivalArtId(rival, true, true, 0.2)).toBe(`rival/${rival}/hit`);
    }
    expect(duelTargetArtId(target("hull", 9), "gulls")).toBe("hull/gulls");
    expect(duelTargetArtId(target("hull", 9), "wrens")).toBe("hull/mill");
    expect(duelTargetArtId(target("gun", 9), "stoats")).toBe("hull/gun");
    expect(duelTargetArtId(target("gun", 0), "stoats")).toBe("hull/gunBroken");
    expect(duelTargetArtId(target("stilt", 9), "wrens")).toBe("hull/stilt");
    expect(duelTargetArtId(target("stilt", 0), "wrens")).toBe("hull/stiltBroken");
    expect(duelTargetArtId(target("winchPin", 9), "wrens")).toBe("hull/pin");
    expect(duelTargetArtId(target("winchPin", 0), "wrens")).toBe("hull/pinBroken");
    const shots = (["fruit", "bigFruit", "paperwork", "barrel"] as const).map((k) =>
      shotArtId(shot(k)),
    );
    expect(shots).toEqual(["prop/fruit", "prop/bigFruit", "prop/paperwork", "prop/ciderBarrel"]);
  });

  it("offers a turning barrel only for working guns", () => {
    const lobber = gunRig(part("lobber"));
    expect(lobber).toMatchObject({ baseId: "gun/lobber/base", barrelId: "gun/lobber/barrel" });
    expect(lobber?.pivotY).toBeLessThan(0);
    expect(gunRig(part("doubleBass"))?.barrelId).toBe("gun/doubleBass/barrel");
    expect(gunRig(part("lobber", { wrecked: true }))).toBeNull();
    expect(gunRig(part("lamp"))).toBeNull();
  });
});

describe("tidewrack paper UI and inks", () => {
  it("cuts the same panel for the same key and marks focus", () => {
    const panel = (key: string, options: { focused?: boolean; dashed?: boolean } = {}): string => {
      const { ctx, log } = recorder();
      drawPaperPanel(ctx, 0, 0, 300, 100, { key, fill: "cream", ...options });
      return log.join("\n");
    };
    expect(panel("a")).toBe(panel("a"));
    expect(panel("a")).not.toBe(panel("b"));
    expect(panel("a")).not.toContain(INK.mustard);
    expect(panel("a", { focused: true })).toContain(INK.mustard);
    expect(panel("a", { dashed: true })).toContain("setLineDash([[12,8]])");
  });

  it("shrinks type only when it is too wide", () => {
    const wide = recorder(400);
    drawPaperText(wide.ctx, "Hello", 0, 0, { size: 30, ink: "ink", bold: true, maxWidth: 200 });
    expect(wide.log.some((line) => line.startsWith("font=bold 15.0px"))).toBe(true);
    const fits = recorder(100);
    drawPaperText(fits.ctx, "Hello", 0, 0, {
      size: 30,
      ink: "ink",
      align: "center",
      maxWidth: 200,
    });
    expect(fits.log.filter((line) => line.startsWith("font="))).toHaveLength(1);
    expect(fits.log).toContain("textAlign=center");
  });

  it("slips each plate globally and mixes overprints", () => {
    expect(plateSlip("coral")).toEqual({ x: 1.4, y: -0.8 });
    expect(plateSlip("ink")).toEqual({ x: 0, y: 0 });
    expect(plateColor("teal")).toBe(INK.teal);
    expect(overprint("ink", "cream", 0)).toBe(INK.ink.toLowerCase());
    expect(plateColor(overprint("ink", "cream", 1))).toBe(INK.cream.toLowerCase());
  });
});
