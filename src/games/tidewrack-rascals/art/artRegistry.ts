import { type Actor, type Canvas, type Engine, vec } from "excalibur";
import { createCrispCanvas } from "../../../shared/ui.ts";
import { PART_ORDER } from "../config.ts";
import type {
  AnimalPose,
  ArtId,
  FaceId,
  IconId,
  PartLook,
  PropId,
  RivalId,
  RivalPose,
  SpeciesId,
  StripId,
} from "../contracts.ts";
import { animalSheet, faceSheet } from "./animalArt.ts";
import { freePicture } from "./bitmaps.ts";
import { type HullName, hullSheet } from "./hullArt.ts";
import { iconSheet } from "./iconArt.ts";
import { INK, SHADOW } from "./palette.ts";
import { bakePrint } from "./paperCut.ts";
import { gunBarrelSheet, gunBaseSheet, type GunKind, partSheet } from "./partArt.ts";
import { type ArtSheet, Press } from "./press.ts";
import { propSheet, setPieceSheet, type SetPieceId } from "./propArt.ts";
import { rivalSheet } from "./rivalArt.ts";
import { type SceneryId, stripSheet } from "./stripArt.ts";

export interface ArtInfo {
  readonly width: number;
  readonly height: number;
  /** Pixel inside the canvas that sits on the entity's position. */
  readonly anchorX: number;
  readonly anchorY: number;
}

/** Art the shared `ArtId` contract has no name for. Every function here accepts both. */
export type ExtraArtId =
  | `captain/${AnimalPose}/${"0" | "1"}`
  | `gun/${GunKind}/${"base" | "barrel"}`
  | `set/${SetPieceId}`;
export type AnyArtId = ArtId | ExtraArtId;

// Records, not arrays, so a new id in the contract is a type error here until it is drawn.
const LOOKS = keys<PartLook>({ whole: 0, cracked: 0, wrecked: 0 });
const SPECIES = keys<SpeciesId>({ otter: 0, puffin: 0, crab: 0, toad: 0, hedgehog: 0 });
const POSES = keys<AnimalPose>({ stand: 0, step: 0, climb: 0, work: 0, dizzy: 0 });
const PULLS = keys<"0" | "1">({ 0: 0, 1: 0 });
const RIVALS = keys<RivalId>({ gulls: 0, stoats: 0, hushmoths: 0, wrens: 0 });
const RIVAL_POSES = keys<RivalPose>({ stand: 0, step: 0, hit: 0 });
const HULLS = keys<HullName>({
  gulls: 0,
  stoats: 0,
  hushmoths: 0,
  mill: 0,
  stilt: 0,
  stiltBroken: 0,
  pin: 0,
  pinBroken: 0,
  gun: 0,
  gunBroken: 0,
});
const SCENES = keys<SceneryId>({ pippin: 0, lights: 0, steps: 0, finale: 0 });
const STRIPS = keys<StripId>({
  sky: 0,
  hills: 0,
  orchard: 0,
  landmark: 0,
  waveBack: 0,
  waveFront: 0,
});
const FACES = keys<FaceId>({ fine: 0, hungry: 0, glum: 0, dizzy: 0 });
const PROPS = keys<PropId>({
  fruit: 0,
  bigFruit: 0,
  paperwork: 0,
  ciderBarrel: 0,
  landingMarker: 0,
  crate: 0,
  plank: 0,
  driftFruit: 0,
  chest: 0,
  digMound: 0,
  digHole: 0,
  goose: 0,
  gooseWithChest: 0,
  weathervane: 0,
  hook: 0,
  ladle: 0,
  cork: 0,
  bellBuoy: 0,
  sun: 0,
  moon: 0,
  gangplank: 0,
  stopper: 0,
  hester: 0,
  hedge: 0,
});
const ICONS = keys<IconId>({
  guns: 0,
  patch: 0,
  bail: 0,
  bash: 0,
  sails: 0,
  eat: 0,
  sing: 0,
  idle: 0,
  noPaws: 0,
  pips: 0,
  scrap: 0,
  grub: 0,
  thorn: 0,
  fight: 0,
  dig: 0,
  oddity: 0,
  harbour: 0,
  finale: 0,
  tick: 0,
  cross: 0,
  berth: 0,
  float: 0,
  weight: 0,
  arrow: 0,
  undo: 0,
});
const GUNS = keys<GunKind>({ lobber: 0, doubleBass: 0 });
const SET_PIECES = keys<SetPieceId>({
  groundTopA: 0,
  groundTopB: 0,
  groundFill: 0,
  bubble: 0,
  beam: 0,
});

function keys<T extends string>(record: Readonly<Record<T, 0>>): readonly T[] {
  return Object.keys(record) as T[];
}

/** id -> how to print it. Built on first use; nothing is drawn until a sprite is needed. */
let sheets: ReadonlyMap<AnyArtId, () => ArtSheet> | null = null;
let shared: readonly ArtId[] = [];

function sheetTable(): ReadonlyMap<AnyArtId, () => ArtSheet> {
  if (sheets) return sheets;
  const table = new Map<AnyArtId, () => ArtSheet>();
  for (const kind of PART_ORDER) {
    for (const look of LOOKS) table.set(`part/${kind}/${look}`, () => partSheet(kind, look));
  }
  for (const species of SPECIES) {
    for (const pose of POSES) {
      for (const pull of PULLS) {
        table.set(`animal/${species}/${pose}/${pull}`, () => animalSheet(species, pose));
      }
    }
    for (const face of FACES) table.set(`face/${species}/${face}`, () => faceSheet(species, face));
  }
  for (const rival of RIVALS) {
    for (const pose of RIVAL_POSES) {
      table.set(`rival/${rival}/${pose}`, () => rivalSheet(rival, pose));
    }
  }
  for (const hull of HULLS) table.set(`hull/${hull}`, () => hullSheet(hull));
  for (const scene of SCENES) {
    for (const strip of STRIPS) {
      table.set(`strip/${scene}/${strip}`, () => stripSheet(scene, strip));
    }
  }
  for (const prop of PROPS) table.set(`prop/${prop}`, () => propSheet(prop));
  for (const icon of ICONS) table.set(`icon/${icon}`, () => iconSheet(icon));
  // Only contract ids are in the table so far.
  shared = [...table.keys()] as ArtId[];

  for (const pose of POSES) {
    for (const pull of PULLS) {
      table.set(`captain/${pose}/${pull}`, () => animalSheet("captain", pose));
    }
  }
  for (const gun of GUNS) {
    table.set(`gun/${gun}/base`, () => gunBaseSheet(gun));
    table.set(`gun/${gun}/barrel`, () => gunBarrelSheet(gun));
  }
  for (const piece of SET_PIECES) table.set(`set/${piece}`, () => setPieceSheet(piece));
  sheets = table;
  return table;
}

const sheetCache = new Map<AnyArtId, ArtSheet>();
const artCache = new Map<AnyArtId, Canvas>();

function sheetFor(id: AnyArtId): ArtSheet {
  const cached = sheetCache.get(id);
  if (cached) return cached;
  const make = sheetTable().get(id);
  if (!make) throw new Error(`No art for ${id}`);
  const sheet = make();
  sheetCache.set(id, sheet);
  return sheet;
}

export function artInfo(id: AnyArtId): ArtInfo {
  return sheetFor(id);
}

/** Baked once, cached by id. Never clone or resize the result; scale the actor instead. */
export function getArt(id: AnyArtId): Canvas {
  const cached = artCache.get(id);
  if (cached) return cached;
  const sheet = sheetFor(id);
  const art = createCrispCanvas({
    width: sheet.width,
    height: sheet.height,
    quality: sheet.quality ?? 2,
    draw: (ctx) => {
      printSheet(ctx, id, sheet);
    },
  });
  artCache.set(id, art);
  return art;
}

function printSheet(target: CanvasRenderingContext2D, id: AnyArtId, sheet: ArtSheet): void {
  if (sheet.plain) {
    target.save();
    sheet.paint(new Press(target, id));
    target.restore();
    return;
  }
  bakePrint(
    target,
    {
      key: id,
      w: sheet.width,
      h: sheet.height,
      wear: sheet.wear,
      margin: sheet.margin,
      marginColor: INK.cream,
      liftX: sheet.lift ? 3 : 0,
      liftY: sheet.lift ? 4 : 0,
      shadowColor: SHADOW,
    },
    (ctx) => {
      sheet.paint(new Press(ctx, id));
    },
  );
}

/** Puts the art on the actor so that its anchor pixel sits on `actor.pos`. Free when unchanged. */
export function useArt(actor: Actor, id: AnyArtId): void {
  const art = getArt(id);
  const { graphics } = actor;
  if (graphics.current === art) return;
  const info = sheetFor(id);
  // Anchor rather than offset: Excalibur applies the actor's scale to offsets twice.
  const x = info.anchorX / info.width;
  const y = info.anchorY / info.height;
  if (graphics.anchor.x !== x || graphics.anchor.y !== y) graphics.anchor = vec(x, y);
  graphics.use(art);
}

/** Draws baked art into another canvas, anchor pixel at (x, y). */
export function drawArt(
  ctx: CanvasRenderingContext2D,
  id: AnyArtId,
  x: number,
  y: number,
  scale = 1,
): void {
  const { width, height, anchorX, anchorY } = sheetFor(id);
  const art = getArt(id);
  if (art.dirty) art.rasterize();
  ctx.drawImage(
    art.ctx.canvas,
    x - anchorX * scale,
    y - anchorY * scale,
    width * scale,
    height * scale,
  );
}

/** Every id in the shared contract. */
export function listArtIds(): readonly ArtId[] {
  sheetTable();
  return shared;
}

/** Rasterizes now, avoiding a hitch on the first visible frame. */
export function prebakeArt(ids: readonly AnyArtId[]): void {
  for (const id of ids) {
    const art = getArt(id);
    if (art.dirty) art.rasterize();
  }
}

/** Forgets every id starting with `prefix`. Take it off all actors first. */
export function releaseArt(prefix: string, engine?: Engine): void {
  for (const [id, art] of artCache) {
    if (id.startsWith(prefix)) {
      artCache.delete(id);
      freePicture(art, engine);
    }
  }
}

/** Forgets everything. Pass the engine to hand the textures back now rather than later. */
export function clearTidewrackArt(engine?: Engine): void {
  releaseArt("", engine);
  sheetCache.clear();
}
