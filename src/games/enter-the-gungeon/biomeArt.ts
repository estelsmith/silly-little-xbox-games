import type { Canvas } from "excalibur";
import { createCrispCanvas } from "../../shared/ui.ts";
import {
  BREACH_CHAR_SPOTS,
  BREACH_KEEP_DOOR_POS,
  BREACH_ROOM_HEIGHT,
  BREACH_ROOM_WIDTH,
  BREACH_UNLOCK_STAND_POS,
} from "./breach.ts";
import type {
  ChamberNumber,
  Direction,
  NpcKind,
  RectBox,
  RoomKind,
  RoomShape,
  ShrineKind,
  TileRect,
} from "./types.ts";

interface TorchGlowRgb {
  readonly core: readonly [number, number, number];
  readonly mid: readonly [number, number, number];
  readonly outer: readonly [number, number, number];
  readonly peakAlpha: number;
}

export interface BiomePalette {
  readonly chamber: ChamberNumber;
  readonly outerVoid: string;
  readonly capLight: string;
  readonly capMid: string;
  readonly capDark: string;
  readonly capRecess: string;
  readonly brickLight: string;
  readonly brickMid: string;
  readonly brickDark: string;
  readonly brickMortar: string;
  readonly floorA: string;
  readonly floorB: string;
  readonly floorC: string;
  readonly floorGrout: string;
  readonly wearOchre: string;
  readonly wearOchreLight: string;
  readonly mossAccent: string;
  readonly pitVoid: string;
  readonly pitBrick: string;
  readonly pitBrickDark: string;
  readonly pitCurb: string;
  readonly pitCurbHi: string;
  readonly rugMain: string;
  readonly rugHi: string;
  readonly rugTrim: string;
  readonly rugTrimDark: string;
  readonly bannerColors: readonly [string, string, string];
  readonly torchAccent: string;
  readonly torchGlowRgb: TorchGlowRgb;
  readonly wallStyle: "brick" | "slate" | "timber-rock" | "crypt-ice" | "forge-slag";
}

interface RoomSecretWallDescriptor {
  readonly dir: Direction;
  readonly revealed: boolean;
  readonly opened: boolean;
}

export interface RoomRenderDescriptor {
  readonly chamber: ChamberNumber;
  readonly kind: RoomKind;
  readonly shape?: RoomShape;
  readonly cols: number;
  readonly rows: number;
  readonly tileSize: number;
  readonly pits: readonly TileRect[];
  readonly pillars: readonly TileRect[];
  readonly pillarDamage?: readonly number[];
  readonly voidBoxes?: readonly RectBox[];
  readonly iceBoxes?: readonly RectBox[];
  readonly doors: readonly {
    readonly dir: Direction;
    readonly locked: boolean;
    readonly isBossDoor: boolean;
  }[];
  readonly hasTeleporter: boolean;
  readonly teleporterActive: boolean;
  readonly hasElevator: boolean;
  readonly elevatorOpen: boolean;
  readonly seed: number;
  readonly secretWall?: RoomSecretWallDescriptor | null;
  readonly hasHeartDispenser?: boolean;
  readonly heartDispenserPos?: { readonly x: number; readonly y: number } | null;
  readonly shopCounterBox?: RectBox | null;
  readonly shrineKind?: ShrineKind | null;
  readonly npcKind?: NpcKind | null;
}

interface SoftGlow {
  readonly x: number;
  readonly y: number;
  readonly innerR: number;
  readonly outerR: number;
  readonly stops: readonly (readonly [number, string])[];
  readonly blend?: "screen" | "lighter" | "source-over";
}

interface PixelBufferSurface {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
}

type BiomeStampKey = ChamberNumber | "breach" | "shop-wood" | "chest-slate" | "boss-slate";

interface BiomeStampSet {
  readonly floor1x1: readonly HTMLCanvasElement[];
  readonly floor2x2: readonly HTMLCanvasElement[];
  readonly floorQuad: readonly HTMLCanvasElement[];
  readonly minePlanks?: readonly HTMLCanvasElement[];
  readonly mineGrates?: readonly HTMLCanvasElement[];
  readonly mineCoal?: readonly HTMLCanvasElement[];
}

const INK = "#0E0C12";
const TEXELS_PER_TILE = 16;

// 2x2 Bayer ordered dither thresholds in [0, 1)
const BAYER_2X2: readonly (readonly [number, number])[] = [
  [0.125, 0.625],
  [0.875, 0.375],
];

const BIOME_PALETTES: Readonly<Record<ChamberNumber, BiomePalette>> = {
  // Chamber 1: Keep of the Lead Lord (ref-01, ref-02, ref-05, ref-08)
  1: {
    chamber: 1,
    outerVoid: "#08060C",
    capLight: "#312A36",
    capMid: "#25202B",
    capDark: "#1B1721",
    capRecess: "#100D16",
    brickLight: "#B76732",
    brickMid: "#8E4B21",
    brickDark: "#683416",
    brickMortar: "#24130C",
    floorA: "#281D1E",
    floorB: "#302221",
    floorC: "#22181A",
    floorGrout: "#1B1315",
    wearOchre: "#5A4B35",
    wearOchreLight: "#64533B",
    mossAccent: "#3A492E",
    pitVoid: "#050408",
    pitBrick: "#3A272A",
    pitBrickDark: "#22161A",
    pitCurb: "#4A3838",
    pitCurbHi: "#6A504C",
    rugMain: "#441118",
    rugHi: "#51161F",
    rugTrim: "#B8883C",
    rugTrimDark: "#704C1F",
    bannerColors: ["#7E2E36", "#596070", "#9D7B4A"],
    torchAccent: "#FF8A1F",
    torchGlowRgb: {
      core: [255, 208, 102],
      mid: [255, 138, 31],
      outer: [214, 92, 16],
      peakAlpha: 0.36,
    },
    wallStyle: "brick",
  },
  // Chamber 2: Gungeon Proper (cool navy-slate cathedral stone, ref-06)
  2: {
    chamber: 2,
    outerVoid: "#06080E",
    capLight: "#2E354A",
    capMid: "#222738",
    capDark: "#171B28",
    capRecess: "#0E101A",
    brickLight: "#4A5EA8",
    brickMid: "#303844",
    brickDark: "#222938",
    brickMortar: "#141824",
    floorA: "#182030",
    floorB: "#212B3F",
    floorC: "#121826",
    floorGrout: "#0E131D",
    wearOchre: "#2D3950",
    wearOchreLight: "#394864",
    mossAccent: "#3A5A52",
    pitVoid: "#04060C",
    pitBrick: "#243044",
    pitBrickDark: "#141B29",
    pitCurb: "#323F56",
    pitCurbHi: "#506384",
    rugMain: "#4C1524",
    rugHi: "#621C30",
    rugTrim: "#C89B48",
    rugTrimDark: "#7C5A26",
    bannerColors: ["#7C2232", "#4A5EA8", "#8F7448"],
    torchAccent: "#88C0D0",
    torchGlowRgb: {
      core: [184, 242, 252],
      mid: [136, 192, 208],
      outer: [24, 88, 136],
      peakAlpha: 0.36,
    },
    wallStyle: "slate",
  },
  // Chamber 3: Black Powder Mine (coal dirt, oak planks, iron flame grates, steel rails, ref-11)
  3: {
    chamber: 3,
    outerVoid: "#070606",
    capLight: "#352A24",
    capMid: "#271F1B",
    capDark: "#1B1512",
    capRecess: "#110D0A",
    brickLight: "#A05008",
    brickMid: "#502408",
    brickDark: "#341C10",
    brickMortar: "#18100A",
    floorA: "#1C1810",
    floorB: "#301810",
    floorC: "#16120C",
    floorGrout: "#100D08",
    wearOchre: "#3A281A",
    wearOchreLight: "#4A3422",
    mossAccent: "#4E3A1E",
    pitVoid: "#050404",
    pitBrick: "#422714",
    pitBrickDark: "#24140A",
    pitCurb: "#50463C",
    pitCurbHi: "#746454",
    rugMain: "#4C1B16",
    rugHi: "#61251E",
    rugTrim: "#CC9036",
    rugTrimDark: "#80531C",
    bannerColors: ["#8C3220", "#584A3C", "#B07C2E"],
    torchAccent: "#FF941A",
    torchGlowRgb: {
      core: [255, 212, 108],
      mid: [255, 148, 26],
      outer: [198, 78, 12],
      peakAlpha: 0.37,
    },
    wallStyle: "timber-rock",
  },
  // Chamber 4: The Hollow (frozen indigo flagstones, skull columns, frosted cornice, spectral cyan, ref-12)
  4: {
    chamber: 4,
    outerVoid: "#040612",
    capLight: "#26365A",
    capMid: "#1B2744",
    capDark: "#121A30",
    capRecess: "#090D1F",
    brickLight: "#28367A",
    brickMid: "#101850",
    brickDark: "#0A1038",
    brickMortar: "#06081E",
    floorA: "#0C1038",
    floorB: "#182058",
    floorC: "#090D2C",
    floorGrout: "#05081E",
    wearOchre: "#222E6A",
    wearOchreLight: "#2E4088",
    mossAccent: "#36649C",
    pitVoid: "#030510",
    pitBrick: "#18245E",
    pitBrickDark: "#0B1234",
    pitCurb: "#2D4678",
    pitCurbHi: "#5B88C4",
    rugMain: "#291134",
    rugHi: "#3A184A",
    rugTrim: "#7CA8DC",
    rugTrimDark: "#405E92",
    bannerColors: ["#48266E", "#284484", "#6B88B8"],
    torchAccent: "#6EEEFF",
    torchGlowRgb: {
      core: [220, 254, 255],
      mid: [110, 238, 255],
      outer: [48, 136, 240],
      peakAlpha: 0.38,
    },
    wallStyle: "crypt-ice",
  },
  // Chamber 5: The Forge (riveted forged steel, obsidian slag w/ molten rim, anvil steel caps, lava pits)
  5: {
    chamber: 5,
    outerVoid: "#080406",
    capLight: "#382C32",
    capMid: "#292026",
    capDark: "#1B1519",
    capRecess: "#11090D",
    brickLight: "#501828",
    brickMid: "#281018",
    brickDark: "#1A0A10",
    brickMortar: "#100508",
    floorA: "#281018",
    floorB: "#3A1420",
    floorC: "#1D0B12",
    floorGrout: "#12060A",
    wearOchre: "#501828",
    wearOchreLight: "#662032",
    mossAccent: "#7A2018",
    pitVoid: "#F82800",
    pitBrick: "#5E1610",
    pitBrickDark: "#300908",
    pitCurb: "#4A221C",
    pitCurbHi: "#8E3426",
    rugMain: "#460F16",
    rugHi: "#5E151E",
    rugTrim: "#D68A2A",
    rugTrimDark: "#824814",
    bannerColors: ["#8C1C1C", "#4A3A40", "#B86E22"],
    torchAccent: "#F87800",
    torchGlowRgb: {
      core: [255, 224, 96],
      mid: [248, 120, 0],
      outer: [200, 40, 32],
      peakAlpha: 0.4,
    },
    wallStyle: "forge-slag",
  },
};

const BREACH_PALETTE: BiomePalette = {
  chamber: 2,
  outerVoid: "#07060C",
  capLight: "#2E3042",
  capMid: "#222434",
  capDark: "#171925",
  capRecess: "#0E0F18",
  brickLight: "#4B526E",
  brickMid: "#343A52",
  brickDark: "#24283A",
  brickMortar: "#121420",
  floorA: "#212132",
  floorB: "#262639",
  floorC: "#1C1C2B",
  floorGrout: "#151522",
  wearOchre: "#2D2A3C",
  wearOchreLight: "#3A364C",
  mossAccent: "#2A3E44",
  pitVoid: "#05060C",
  pitBrick: "#24283A",
  pitBrickDark: "#141624",
  pitCurb: "#32374A",
  pitCurbHi: "#4E5570",
  rugMain: "#41121B",
  rugHi: "#4F1722",
  rugTrim: "#B4863E",
  rugTrimDark: "#6E4B20",
  bannerColors: ["#7C2232", "#3A4E82", "#8E6E3E"],
  torchAccent: "#FF9828",
  torchGlowRgb: {
    core: [255, 208, 108],
    mid: [255, 148, 36],
    outer: [214, 86, 18],
    peakAlpha: 0.38,
  },
  wallStyle: "slate",
};

const CHEST_SLATE_PALETTE: BiomePalette = {
  chamber: 1,
  outerVoid: "#06080F",
  capLight: "#343B52",
  capMid: "#272D40",
  capDark: "#1B2030",
  capRecess: "#101420",
  brickLight: "#4B5470",
  brickMid: "#343C54",
  brickDark: "#242A3E",
  brickMortar: "#141826",
  floorA: "#262B3B",
  floorB: "#2D3345",
  floorC: "#202534",
  floorGrout: "#171B27",
  wearOchre: "#30384D",
  wearOchreLight: "#3B445E",
  mossAccent: "#2B4652",
  pitVoid: "#050812",
  pitBrick: "#273046",
  pitBrickDark: "#161C2C",
  pitCurb: "#35405A",
  pitCurbHi: "#506084",
  rugMain: "#3E1018",
  rugHi: "#4C151F",
  rugTrim: "#B2843C",
  rugTrimDark: "#6C4A1E",
  bannerColors: ["#6E1824", "#36466E", "#8A6B38"],
  torchAccent: "#6CE8FF",
  torchGlowRgb: {
    core: [184, 246, 255],
    mid: [72, 208, 252],
    outer: [26, 114, 188],
    peakAlpha: 0.4,
  },
  wallStyle: "slate",
};

const BOSS_GOTHIC_PALETTE: BiomePalette = {
  chamber: 2,
  outerVoid: "#05070E",
  capLight: "#364062",
  capMid: "#262E4A",
  capDark: "#1A2036",
  capRecess: "#0F1324",
  brickLight: "#4C5E9C",
  brickMid: "#313C66",
  brickDark: "#222A48",
  brickMortar: "#13182B",
  floorA: "#1D243A",
  floorB: "#242D47",
  floorC: "#171D30",
  floorGrout: "#121728",
  wearOchre: "#2B3654",
  wearOchreLight: "#36446A",
  mossAccent: "#2F4A58",
  pitVoid: "#04060D",
  pitBrick: "#242E4C",
  pitBrickDark: "#141A2E",
  pitCurb: "#323F60",
  pitCurbHi: "#4F6290",
  rugMain: "#46111B",
  rugHi: "#561622",
  rugTrim: "#C2923E",
  rugTrimDark: "#745020",
  bannerColors: ["#8A1826", "#6A1320", "#B88A3C"],
  torchAccent: "#FF9224",
  torchGlowRgb: {
    core: [255, 214, 108],
    mid: [255, 138, 34],
    outer: [220, 82, 18],
    peakAlpha: 0.42,
  },
  wallStyle: "slate",
};

export function getBiomePalette(chamber: ChamberNumber): BiomePalette {
  return BIOME_PALETTES[chamber];
}

function createSeededRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2i(x: number, y: number, seed: number): number {
  let h =
    Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ============================================================================
// Reusable Native Pixel-Art Offscreen Surface & Stamp Cache (Zero GC Churn)
// ============================================================================

let scratchSurface: PixelBufferSurface | null = null;
const biomeStampCache = new Map<BiomeStampKey, BiomeStampSet>();

function createOffscreenCanvas(width: number, height: number): PixelBufferSurface | null {
  if (typeof document === "undefined") {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    return null;
  }
  ctx.imageSmoothingEnabled = false;
  return { canvas, ctx };
}

function acquireScratchBuffer(width: number, height: number): PixelBufferSurface | null {
  if (typeof document === "undefined") {
    return null;
  }
  if (!scratchSurface) {
    scratchSurface = createOffscreenCanvas(width, height);
    return scratchSurface;
  }
  if (scratchSurface.canvas.width !== width || scratchSurface.canvas.height !== height) {
    scratchSurface.canvas.width = width;
    scratchSurface.canvas.height = height;
  }
  scratchSurface.ctx.imageSmoothingEnabled = false;
  return scratchSurface;
}

function px(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iw = Math.floor(w);
  const ih = Math.floor(h);
  if (iw <= 0 || ih <= 0) {
    return;
  }
  ctx.fillStyle = color;
  ctx.fillRect(ix, iy, iw, ih);
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.floor(x), Math.floor(y), 1, 1);
}

function drawPixelLine(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
): void {
  let ix0 = Math.round(x0);
  let iy0 = Math.round(y0);
  const ix1 = Math.round(x1);
  const iy1 = Math.round(y1);
  const dx = Math.abs(ix1 - ix0);
  const dy = Math.abs(iy1 - iy0);
  const sx = ix0 < ix1 ? 1 : -1;
  const sy = iy0 < iy1 ? 1 : -1;
  let err = dx - dy;
  ctx.fillStyle = color;
  for (let guard = 0; guard < 256; guard += 1) {
    ctx.fillRect(ix0, iy0, 1, 1);
    if (ix0 === ix1 && iy0 === iy1) {
      break;
    }
    const e2 = err * 2;
    if (e2 > -dy) {
      err -= dy;
      ix0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      iy0 += sy;
    }
  }
}

function drawPixelDisc(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  color: string,
): void {
  const icx = Math.round(cx);
  const icy = Math.round(cy);
  const r = Math.max(1, Math.round(radius));
  const r2 = r * r;
  ctx.fillStyle = color;
  for (let dy = -r; dy <= r; dy += 1) {
    const span = Math.floor(Math.sqrt(Math.max(0, r2 - dy * dy)));
    ctx.fillRect(icx - span, icy + dy, span * 2 + 1, 1);
  }
}

function drawPixelEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: string,
): void {
  const icx = Math.round(cx);
  const icy = Math.round(cy);
  const irx = Math.max(1, Math.round(rx));
  const iry = Math.max(1, Math.round(ry));
  ctx.fillStyle = color;
  for (let dy = -iry; dy <= iry; dy += 1) {
    const norm = dy / iry;
    const span = Math.floor(irx * Math.sqrt(Math.max(0, 1 - norm * norm)));
    ctx.fillRect(icx - span, icy + dy, span * 2 + 1, 1);
  }
}

function drawPixelRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  color: string,
): void {
  const icx = Math.round(cx);
  const icy = Math.round(cy);
  const ro = Math.max(1, Math.round(outerR));
  const ri = Math.max(0, Math.round(innerR));
  const ro2 = ro * ro;
  const ri2 = ri * ri;
  ctx.fillStyle = color;
  for (let dy = -ro; dy <= ro; dy += 1) {
    for (let dx = -ro; dx <= ro; dx += 1) {
      const d2 = dx * dx + dy * dy;
      if (d2 <= ro2 && d2 >= ri2) {
        ctx.fillRect(icx + dx, icy + dy, 1, 1);
      }
    }
  }
}

function drawPixelRectOutline(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iw = Math.floor(w);
  const ih = Math.floor(h);
  if (iw <= 0 || ih <= 0) {
    return;
  }
  ctx.fillStyle = color;
  ctx.fillRect(ix, iy, iw, 1);
  ctx.fillRect(ix, iy + ih - 1, iw, 1);
  ctx.fillRect(ix, iy, 1, ih);
  ctx.fillRect(ix + iw - 1, iy, 1, ih);
}

/**
 * 3-step pixel-dithered ambient occlusion (solid -> 50% checkerboard -> 25% sparse).
 */
function drawDitheredAO(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  direction: "south" | "east" | "west",
): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iw = Math.floor(w);
  const ih = Math.floor(h);
  if (iw <= 0 || ih <= 0) {
    return;
  }

  if (direction === "south") {
    // Band 0: solid dark shadow right under wall base
    const b0 = Math.min(2, ih);
    px(ctx, ix, iy, iw, b0, "rgba(6, 4, 10, 0.64)");
    // Band 1: 50% checkerboard dither
    const b1Start = iy + b0;
    const b1End = Math.min(iy + ih, b1Start + 2);
    ctx.fillStyle = "rgba(6, 4, 10, 0.44)";
    for (let py = b1Start; py < b1End; py += 1) {
      for (let px0 = ix; px0 < ix + iw; px0 += 1) {
        if (((px0 + py) & 1) === 0) {
          ctx.fillRect(px0, py, 1, 1);
        }
      }
    }
    // Band 2: 25% sparse dither
    const b2Start = b1End;
    const b2End = Math.min(iy + ih, b2Start + 2);
    ctx.fillStyle = "rgba(6, 4, 10, 0.28)";
    for (let py = b2Start; py < b2End; py += 1) {
      for (let px0 = ix; px0 < ix + iw; px0 += 1) {
        if ((px0 & 1) === 0 && (py & 1) === 0) {
          ctx.fillRect(px0, py, 1, 1);
        }
      }
    }
    return;
  }

  const isEast = direction === "east";
  for (let dx = 0; dx < iw; dx += 1) {
    const dist = isEast ? dx : iw - 1 - dx;
    const colX = ix + dx;
    if (dist === 0) {
      px(ctx, colX, iy, 1, ih, "rgba(6, 4, 10, 0.52)");
    } else if (dist === 1 || dist === 2) {
      ctx.fillStyle = "rgba(6, 4, 10, 0.36)";
      for (let py = iy; py < iy + ih; py += 1) {
        if (((colX + py) & 1) === 0) {
          ctx.fillRect(colX, py, 1, 1);
        }
      }
    } else if (dist === 3) {
      ctx.fillStyle = "rgba(6, 4, 10, 0.22)";
      for (let py = iy; py < iy + ih; py += 1) {
        if ((py & 3) === (colX & 1) * 2) {
          ctx.fillRect(colX, py, 1, 1);
        }
      }
    }
  }
}

/**
 * Draws a calm, smoothly shaded pixel-art stone slab with soft low-contrast bevels so gameplay pops.
 */
function drawWeatheredStoneSlab(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  baseColor: string,
  grainLight: string,
  grainDark: string,
  hiEdge: string,
  loEdge: string,
  grout: string,
  rng: () => number,
  roundCorners = true,
): void {
  if (w < 3 || h < 3) {
    px(ctx, x, y, w, h, baseColor);
    return;
  }

  // Smooth, cohesive matte stone fill
  px(ctx, x, y, w, h, baseColor);

  // Ultra-subtle sparse stone mottling (no noisy salt-and-pepper static!)
  const speckCount = w >= 20 ? 3 : w >= 12 ? 1 : 0;
  for (let i = 0; i < speckCount; i += 1) {
    if (rng() > 0.65) {
      continue;
    }
    const sx = x + 2 + Math.floor(rng() * Math.max(1, w - 4));
    const sy = y + 2 + Math.floor(rng() * Math.max(1, h - 4));
    const sw = sx + 2 < x + w - 1 ? 2 : 1;
    px(ctx, sx, sy, sw, 1, rng() < 0.5 ? grainDark : grainLight);
  }

  // Clean subtle 1px top & left bevel highlight
  px(ctx, x + 1, y, Math.max(1, w - 2), 1, hiEdge);
  px(ctx, x, y + 1, 1, Math.max(1, h - 2), hiEdge);

  // Clean subtle 1px bottom & right recessed bevel
  px(ctx, x + 1, y + h - 1, Math.max(1, w - 2), 1, loEdge);
  px(ctx, x + w - 1, y + 1, 1, Math.max(1, h - 2), loEdge);

  // Softly rounded stone corners exposing muted mortar groove (sparse extra wear)
  if (roundCorners && w >= 6 && h >= 6) {
    dot(ctx, x, y, grout);
    dot(ctx, x + w - 1, y, grout);
    dot(ctx, x, y + h - 1, grout);
    dot(ctx, x + w - 1, y + h - 1, grout);
    if (rng() < 0.08 && w >= 12) {
      const corner = Math.floor(rng() * 4);
      if (corner === 0) {
        dot(ctx, x + 1, y, grout);
      } else if (corner === 1) {
        dot(ctx, x + w - 2, y, grout);
      } else if (corner === 2) {
        dot(ctx, x, y + h - 2, grout);
      } else {
        dot(ctx, x + w - 1, y + h - 2, grout);
      }
    }
  }
}

/**
 * Draws a jagged 1-texel stepped pixel fissure crack with subtle edge catchlight.
 */
function drawSteppedPixelCrack(
  ctx: CanvasRenderingContext2D,
  startX: number,
  startY: number,
  steps: number,
  darkColor: string,
  hiColor: string,
  rng: () => number,
  boundsX: number,
  boundsY: number,
  boundsW: number,
  boundsH: number,
): void {
  let cx = Math.floor(startX);
  let cy = Math.floor(startY);
  const dxPref = rng() < 0.5 ? 1 : -1;
  const dyPref = rng() < 0.65 ? 1 : -1;

  for (let i = 0; i < steps; i += 1) {
    if (
      cx <= boundsX ||
      cx >= boundsX + boundsW - 1 ||
      cy <= boundsY ||
      cy >= boundsY + boundsH - 1
    ) {
      break;
    }
    dot(ctx, cx, cy, darkColor);
    if (cy + 1 < boundsY + boundsH - 1 && i % 2 === 0) {
      dot(ctx, cx, cy + 1, hiColor);
    }
    const move = rng();
    if (move < 0.45) {
      cx += dxPref;
    } else if (move < 0.85) {
      cy += dyPref;
    } else {
      cx += dxPref;
      cy += dyPref;
    }
  }
}

// ============================================================================
// Pre-Baked Cached 16x16 & 32x32 Biome Floor Tile Stamps
// ============================================================================

interface StoneToneSet {
  readonly baseA: string;
  readonly baseB: string;
  readonly baseC: string;
  readonly grainLight: string;
  readonly grainDark: string;
  readonly hiEdge: string;
  readonly loEdge: string;
  readonly grout: string;
  readonly crackDark: string;
  readonly crackHi: string;
  readonly mossA: string;
  readonly mossB: string;
  readonly pebble: string;
}

function getStoneTones(key: BiomeStampKey): StoneToneSet {
  if (key === "chest-slate") {
    // Chest Room handcrafted cool slate-blue flagstones with crisp dark mortar & bevels (ref-08!)
    return {
      baseA: "#242A3B",
      baseB: "#2D3448",
      baseC: "#1D2232",
      grainLight: "#353E56",
      grainDark: "#191E2D",
      hiEdge: "#3E4864",
      loEdge: "#151927",
      grout: "#0F121D",
      crackDark: "#0B0E18",
      crackHi: "#3A4460",
      mossA: "#274350",
      mossB: "#3A5D6C",
      pebble: "#3D4762",
    };
  }
  if (key === "boss-slate") {
    // Bullet King & Gothic Boss Arena cool dark slate-blue cathedral floor (ref-06!)
    return {
      baseA: "#1C2339",
      baseB: "#232C47",
      baseC: "#161C30",
      grainLight: "#2B3656",
      grainDark: "#13192B",
      hiEdge: "#35436A",
      loEdge: "#111626",
      grout: "#0D1120",
      crackDark: "#0A0D1A",
      crackHi: "#313E62",
      mossA: "#284252",
      mossB: "#36566A",
      pebble: "#323F62",
    };
  }
  if (key === 2) {
    return {
      baseA: "#1B2335",
      baseB: "#212B40",
      baseC: "#171E2E",
      grainLight: "#263149",
      grainDark: "#141A29",
      hiEdge: "#2A3650",
      loEdge: "#121825",
      grout: "#101522",
      crackDark: "#0D121E",
      crackHi: "#26334C",
      mossA: "#2E4A44",
      mossB: "#3E6258",
      pebble: "#303F58",
    };
  }
  if (key === 4) {
    return {
      baseA: "#0E143E",
      baseB: "#151D52",
      baseC: "#0B1033",
      grainLight: "#1C2664",
      grainDark: "#090D2A",
      hiEdge: "#233174",
      loEdge: "#080C26",
      grout: "#070A22",
      crackDark: "#05081B",
      crackHi: "#324E8C",
      mossA: "#36649C",
      mossB: "#6EAAD8",
      pebble: "#4670A8",
    };
  }
  if (key === 5) {
    return {
      baseA: "#27121A",
      baseB: "#311621",
      baseC: "#200E15",
      grainLight: "#3A1C28",
      grainDark: "#1B0B11",
      hiEdge: "#442130",
      loEdge: "#17090E",
      grout: "#14070B",
      crackDark: "#100508",
      crackHi: "#4E2230",
      mossA: "#7A1E14",
      mossB: "#C83418",
      pebble: "#482630",
    };
  }
  if (key === "breach") {
    return {
      baseA: "#212132",
      baseB: "#262639",
      baseC: "#1C1C2B",
      grainLight: "#2A2B40",
      grainDark: "#191927",
      hiEdge: "#2E3046",
      loEdge: "#171724",
      grout: "#151522",
      crackDark: "#12121E",
      crackHi: "#2B2D42",
      mossA: "#283B44",
      mossB: "#3B5560",
      pebble: "#353850",
    };
  }
  // Chamber 1 Keep (smooth, calm low-contrast warm dark plum-cocoa flagstones, ref-01)
  return {
    baseA: "#281D1E",
    baseB: "#302221",
    baseC: "#22181A",
    grainLight: "#332524",
    grainDark: "#1F1517",
    hiEdge: "#362726",
    loEdge: "#1D1416",
    grout: "#1B1315",
    crackDark: "#171012",
    crackHi: "#322422",
    mossA: "#344428",
    mossB: "#465A35",
    pebble: "#40302B",
  };
}

function buildStandardStoneStamp(
  key: BiomeStampKey,
  size: number,
  variantIndex: number,
): HTMLCanvasElement {
  const surf = createOffscreenCanvas(size, size);
  if (!surf) {
    return {} as HTMLCanvasElement;
  }
  const { ctx, canvas } = surf;
  const tones = getStoneTones(key);
  const rng = createSeededRng(
    (typeof key === "number"
      ? key * 9187
      : key === "breach"
        ? 41231
        : key === "chest-slate"
          ? 53177
          : key === "boss-slate"
            ? 64921
            : 77113) ^
      (size * 313) ^
      (variantIndex * 7919),
  );

  // Full recessed dark mortar backing
  px(ctx, 0, 0, size, size, tones.grout);

  // Chamber 4 Hollow: elongated staggered crypt flagstones (ref-12!)
  if (key === 4 && size === 16) {
    const rows = [
      { y: 0, h: 7, split: 7 + (variantIndex % 3) * 2 },
      { y: 8, h: 7, split: 3 + ((variantIndex + 1) % 3) * 3 },
    ];
    for (const row of rows) {
      const b1Tone = rng() < 0.5 ? tones.baseA : rng() < 0.82 ? tones.baseB : tones.baseC;
      const b2Tone = rng() < 0.5 ? tones.baseB : rng() < 0.82 ? tones.baseA : tones.baseC;
      drawWeatheredStoneSlab(
        ctx,
        0,
        row.y,
        row.split,
        row.h,
        b1Tone,
        tones.grainLight,
        tones.grainDark,
        tones.hiEdge,
        tones.loEdge,
        tones.grout,
        rng,
      );
      drawWeatheredStoneSlab(
        ctx,
        row.split + 1,
        row.y,
        size - row.split - 1,
        row.h,
        b2Tone,
        tones.grainLight,
        tones.grainDark,
        tones.hiEdge,
        tones.loEdge,
        tones.grout,
        rng,
      );
    }
    // Frost crystals / snow specks on select variants
    if (variantIndex === 2 || variantIndex === 5 || variantIndex === 7) {
      const fx = 2 + Math.floor(rng() * 10);
      const fy = variantIndex === 5 ? 7 : 1 + Math.floor(rng() * 12);
      dot(ctx, fx, fy, tones.mossA);
      dot(ctx, fx + 1, fy, tones.mossB);
      if (variantIndex === 7) {
        dot(ctx, fx, fy + 1, tones.mossA);
      }
    }
    return canvas;
  }

  // Chamber 5 Forge: riveted forged-steel diamond plate with ember slit variant
  if (key === 5 && size === 16) {
    const base =
      variantIndex % 3 === 0 ? tones.baseA : variantIndex % 3 === 1 ? tones.baseB : tones.baseC;
    drawWeatheredStoneSlab(
      ctx,
      1,
      1,
      14,
      14,
      base,
      tones.grainLight,
      tones.grainDark,
      tones.hiEdge,
      tones.loEdge,
      tones.grout,
      rng,
      false,
    );
    // Corner iron rivets (1px highlight + 1px dark recess)
    const rivets: readonly (readonly [number, number])[] = [
      [2, 2],
      [13, 2],
      [2, 13],
      [13, 13],
    ];
    for (const [rx, ry] of rivets) {
      dot(ctx, rx, ry, "#582838");
      if (ry + 1 < 15) {
        dot(ctx, rx, ry + 1, "#12060A");
      }
    }
    // Diamond-plate tread pips
    if (variantIndex % 2 === 0) {
      const pips: readonly (readonly [number, number])[] = [
        [5, 5],
        [10, 5],
        [7, 8],
        [5, 10],
        [10, 10],
      ];
      for (const [px0, py0] of pips) {
        dot(ctx, px0, py0, tones.hiEdge);
        dot(ctx, px0 + 1, py0 + 1, tones.loEdge);
      }
    }
    // Glowing molten slag floor slit on variant 7
    if (variantIndex === 7) {
      px(ctx, 4, 6, 8, 4, "#120508");
      px(ctx, 5, 7, 6, 2, "#B82410");
      px(ctx, 6, 7, 4, 1, "#F87800");
      dot(ctx, 7, 7, "#F8D840");
    }
    return canvas;
  }

  // Standard 16x16 or 32x32 weathered stone flagstone (Keep, Proper, Breach)
  const base =
    variantIndex % 4 === 0 ? tones.baseB : variantIndex % 4 === 3 ? tones.baseC : tones.baseA;
  drawWeatheredStoneSlab(
    ctx,
    1,
    1,
    size - 2,
    size - 2,
    base,
    tones.grainLight,
    tones.grainDark,
    tones.hiEdge,
    tones.loEdge,
    tones.grout,
    rng,
    true,
  );

  // Chamber 2 Proper & Boss Gothic Slate: carved cathedral scroll frames & crisp dark-outlined skull reliefs (ref-06!)
  if ((key === 2 || key === "boss-slate") && size === 16 && variantIndex === 6) {
    drawPixelRectOutline(ctx, 2, 2, 12, 12, tones.grout);
    drawPixelRectOutline(ctx, 3, 3, 10, 10, tones.loEdge);
    drawPixelRectOutline(ctx, 4, 4, 8, 8, tones.grainLight);
    px(ctx, 6, 6, 4, 4, tones.baseC);
    dot(ctx, 7, 7, tones.hiEdge);
  } else if (key === "boss-slate" && size === 16 && variantIndex === 5) {
    // Crisp carved cathedral diamond-scroll relief with dark recessed border
    drawPixelRectOutline(ctx, 2, 2, 12, 12, tones.grout);
    drawPixelRectOutline(ctx, 3, 3, 10, 10, tones.grainLight);
    dot(ctx, 7, 5, tones.hiEdge);
    dot(ctx, 8, 5, tones.hiEdge);
    dot(ctx, 5, 7, tones.hiEdge);
    dot(ctx, 10, 7, tones.hiEdge);
    dot(ctx, 7, 10, tones.hiEdge);
    dot(ctx, 8, 10, tones.hiEdge);
    px(ctx, 7, 7, 2, 2, tones.grout);
  } else if (
    (key === 2 && size === 32 && variantIndex === 2) ||
    (key === "boss-slate" && size === 32 && (variantIndex === 1 || variantIndex === 2))
  ) {
    // Crisp dark-bordered gothic cathedral skull-and-scroll floor relief (ref-06!)
    drawPixelRectOutline(ctx, 2, 2, 28, 28, tones.grout);
    drawPixelRectOutline(ctx, 3, 3, 26, 26, tones.loEdge);
    drawPixelRectOutline(ctx, 4, 4, 24, 24, tones.grainLight);
    // Corner gothic scroll curls
    dot(ctx, 6, 6, tones.hiEdge);
    dot(ctx, 7, 5, tones.hiEdge);
    dot(ctx, 25, 6, tones.hiEdge);
    dot(ctx, 24, 5, tones.hiEdge);
    dot(ctx, 6, 25, tones.hiEdge);
    dot(ctx, 7, 26, tones.hiEdge);
    dot(ctx, 25, 25, tones.hiEdge);
    dot(ctx, 24, 26, tones.hiEdge);
    // Crisp dark recessed outline cradling the carved stone skull relief
    px(ctx, 9, 6, 14, 12, tones.grout);
    px(ctx, 8, 8, 16, 9, tones.grout);
    px(ctx, 10, 17, 12, 6, tones.grout);
    // Carved stone skull cranium & cheekbones with chiseled rim catchlight
    px(ctx, 10, 7, 12, 10, tones.grainLight);
    px(ctx, 9, 9, 14, 7, tones.grainLight);
    px(ctx, 11, 7, 10, 1, tones.hiEdge);
    px(ctx, 10, 8, 2, 1, tones.hiEdge);
    px(ctx, 20, 8, 2, 1, tones.hiEdge);
    px(ctx, 11, 17, 10, 5, tones.grainLight);
    px(ctx, 11, 16, 10, 1, tones.baseB);
    // Deep recessed eye sockets, nasal cavity & jaw teeth
    px(ctx, 11, 11, 3, 3, tones.crackDark);
    px(ctx, 18, 11, 3, 3, tones.crackDark);
    px(ctx, 15, 15, 2, 2, tones.crackDark);
    px(ctx, 12, 19, 1, 3, tones.crackDark);
    px(ctx, 15, 19, 2, 3, tones.crackDark);
    px(ctx, 19, 19, 1, 3, tones.crackDark);
  } else if (key === "boss-slate" && size === 32 && variantIndex === 0) {
    // Crisp carved cathedral gothic scroll-rosette slab
    drawPixelRectOutline(ctx, 2, 2, 28, 28, tones.grout);
    drawPixelRectOutline(ctx, 3, 3, 26, 26, tones.loEdge);
    drawPixelRectOutline(ctx, 7, 7, 18, 18, tones.grout);
    drawPixelRectOutline(ctx, 8, 8, 16, 16, tones.loEdge);
    drawPixelRectOutline(ctx, 9, 9, 14, 14, tones.grainLight);
    px(ctx, 14, 14, 4, 4, tones.baseC);
    dot(ctx, 15, 15, tones.hiEdge);
    dot(ctx, 16, 16, tones.hiEdge);
  } else if (key === "chest-slate" && size === 16 && (variantIndex === 2 || variantIndex === 5)) {
    // Subtle chiseled stone edge notches & weathered pit marks on Chest Room slate flagstones (ref-08!)
    px(ctx, 2, 2, 12, 1, tones.hiEdge);
    px(ctx, 2, 13, 12, 1, tones.loEdge);
    dot(ctx, 4 + (variantIndex % 3) * 3, 5, tones.grout);
    dot(ctx, 5 + (variantIndex % 3) * 3, 5, tones.hiEdge);
    if (variantIndex === 5) {
      px(ctx, 9, 10, 3, 1, tones.grainDark);
      px(ctx, 9, 11, 2, 1, tones.grainLight);
    }
  } else if (key === "chest-slate" && size === 32 && (variantIndex === 1 || variantIndex === 2)) {
    // Hand-chiseled inner stone bevel & subtle weathered corner chip on 2x2 Chest Room slabs (ref-08!)
    drawPixelRectOutline(ctx, 3, 3, 26, 26, tones.loEdge);
    px(ctx, 4, 4, 24, 1, tones.hiEdge);
    px(ctx, 4, 4, 1, 24, tones.grainLight);
    px(ctx, 26, 5, 2, 2, tones.grout);
  }

  // Sparse low-contrast stepped pixel cracks (~12-25% of slabs; richer handcrafted weathering on chest-slate!)
  if (
    (size === 16 && (variantIndex === 7 || (key === "chest-slate" && variantIndex === 4))) ||
    (size === 32 && (variantIndex === 3 || (key === "chest-slate" && variantIndex === 2)))
  ) {
    const crackSteps = size === 32 ? 6 + Math.floor(rng() * 4) : 4 + Math.floor(rng() * 2);
    const sx = 4 + Math.floor(rng() * (size - 9));
    const sy = 4 + Math.floor(rng() * (size - 9));
    drawSteppedPixelCrack(
      ctx,
      sx,
      sy,
      crackSteps,
      tones.crackDark,
      tones.crackHi,
      rng,
      2,
      2,
      size - 4,
      size - 4,
    );
  }

  // Subtle moss tufts tucked into mortar corners (sparse on Keep & Proper only)
  if ((key === 1 || key === 2) && variantIndex === 3) {
    const mx = 1;
    const my = size - 3;
    dot(ctx, mx, my, tones.mossA);
    dot(ctx, mx + 1, my, tones.mossB);
  }

  // Sparse low-contrast pebble accent on a single variant
  if (variantIndex === 5 && size === 16 && key !== "chest-slate" && key !== "boss-slate") {
    const rx = 4 + Math.floor(rng() * (size - 8));
    const ry = 4 + Math.floor(rng() * (size - 8));
    dot(ctx, rx, ry, tones.pebble);
  }

  return canvas;
}

function buildQuadCobbleStamp(key: BiomeStampKey, variantIndex: number): HTMLCanvasElement {
  const surf = createOffscreenCanvas(16, 16);
  if (!surf) {
    return {} as HTMLCanvasElement;
  }
  const { ctx, canvas } = surf;
  const tones = getStoneTones(key);
  const rng = createSeededRng(
    (typeof key === "number" ? key * 6131 : 22991) ^ (variantIndex * 4219) ^ 0x9931,
  );

  px(ctx, 0, 0, 16, 16, tones.grout);
  const splitX = 7 + (variantIndex % 2);
  const splitY = 7 + ((variantIndex >> 1) % 2);
  const quads: readonly (readonly [number, number, number, number])[] = [
    [0, 0, splitX, splitY],
    [splitX + 1, 0, 15 - splitX, splitY],
    [0, splitY + 1, splitX, 15 - splitY],
    [splitX + 1, splitY + 1, 15 - splitX, 15 - splitY],
  ];
  for (const [qx, qy, qw, qh] of quads) {
    const r = rng();
    const base = r < 0.45 ? tones.baseA : r < 0.8 ? tones.baseB : tones.baseC;
    drawWeatheredStoneSlab(
      ctx,
      qx,
      qy,
      qw,
      qh,
      base,
      tones.grainLight,
      tones.grainDark,
      tones.hiEdge,
      tones.loEdge,
      tones.grout,
      rng,
      true,
    );
  }
  return canvas;
}

function buildWoodPlankStamp(variantIndex: number, isMine: boolean): HTMLCanvasElement {
  const surf = createOffscreenCanvas(16, 16);
  if (!surf) {
    return {} as HTMLCanvasElement;
  }
  const { ctx, canvas } = surf;
  const rng = createSeededRng((isMine ? 0x3310 : 0x5520) ^ (variantIndex * 3571));

  // Hand-pixeled warm chestnut/mahogany floorboards with rich tonal variation & occasional wood knots (ref-04, ref-11!)
  const seam = isMine ? "#150B06" : "#1B0E07";
  const tones = isMine
    ? ["#2E190F", "#26140C", "#361E12", "#2A160D"]
    : ["#3E2210", "#492913", "#341C0D", "#4D2C15"];
  const grainHi = isMine ? "#3F2416" : "#5B361B";
  const grainLo = isMine ? "#201009" : "#2B160A";
  const knotDark = isMine ? "#190C06" : "#211007";

  px(ctx, 0, 0, 16, 16, seam);
  const bands: readonly (readonly [number, number])[] = [
    [0, 5],
    [6, 4],
    [11, 4],
  ];

  for (let b = 0; b < bands.length; b += 1) {
    const band = bands[b];
    if (!band) {
      continue;
    }
    const [by, bh] = band;
    const base = tones[(variantIndex * 3 + b) % tones.length] ?? tones[0] ?? "#3E2210";
    px(ctx, 0, by, 16, bh, base);

    // Crisp upper board bevel sheen & lower board groove shadow
    px(ctx, 0, by, 16, 1, grainHi);
    if (bh >= 4) {
      px(ctx, 0, by + bh - 1, 16, 1, grainLo);
    }

    // Natural horizontal wood-grain fiber streaks along board length
    const streakCount = bh >= 5 ? 2 : 1;
    for (let s = 0; s < streakCount; s += 1) {
      if ((variantIndex + b + s) % 2 === 0 || rng() < 0.55) {
        const streakX = Math.floor(rng() * 7);
        const streakW = 4 + Math.floor(rng() * 7);
        const sy = by + 1 + ((s + variantIndex) % Math.max(1, bh - 2));
        px(ctx, streakX, sy, Math.min(16 - streakX, streakW), 1, s === 0 ? grainLo : grainHi);
      }
    }

    // Occasional organic wood knot on select floorboard variants (handcrafted pixel texture!)
    if (!isMine && (variantIndex === 2 || variantIndex === 5) && b === variantIndex % 3) {
      const kx = 4 + ((variantIndex * 3) % 7);
      const ky = by + 1;
      px(ctx, kx, ky, 3, Math.min(2, bh - 1), grainLo);
      dot(ctx, kx + 1, ky + 1, knotDark);
      if (kx > 0) {
        dot(ctx, kx - 1, ky, grainHi);
      }
      if (kx + 3 < 16) {
        dot(ctx, kx + 3, ky, grainHi);
      }
    }

    // Staggered vertical board butt-joint with subtle dark seam, highlight lip & subtle peg indent
    if ((variantIndex + b) % 2 === 0 || variantIndex % 3 === b) {
      const joint = ((variantIndex * 5 + b * 7 + 3) % 12) + 2;
      px(ctx, joint, by, 1, bh, seam);
      if (joint + 1 < 16) {
        px(ctx, joint + 1, by + 1, 1, Math.max(1, bh - 2), grainHi);
        if (bh >= 4 && joint + 2 < 16 && (variantIndex + b) % 3 === 0) {
          dot(ctx, joint + 2, by + 1, knotDark);
          dot(ctx, joint + 2, by + bh - 2, knotDark);
        }
      }
      if (joint - 1 >= 0) {
        px(ctx, joint - 1, by + 1, 1, Math.max(1, bh - 2), grainLo);
      }
    }
  }
  return canvas;
}

function buildMineGrateStamp(variantIndex: number): HTMLCanvasElement {
  const surf = createOffscreenCanvas(16, 16);
  if (!surf) {
    return {} as HTMLCanvasElement;
  }
  const { ctx, canvas } = surf;
  const hasEmber = variantIndex === 3;

  // Heavy riveted cast-iron flame grate housing with crisp dark plate outline (ref-11!)
  px(ctx, 0, 0, 16, 16, INK);
  px(ctx, 1, 1, 14, 14, "#2B2520");
  px(ctx, 1, 1, 14, 1, "#584E44");
  px(ctx, 1, 1, 1, 14, "#473F37");
  px(ctx, 1, 14, 14, 1, "#181410");
  px(ctx, 14, 1, 1, 14, "#181410");
  // Subtle recessed inner steel frame
  drawPixelRectOutline(ctx, 2, 2, 12, 12, "#1C1814");

  // 4 shaded corner steel rivets (bright catchlight + dark under-shadow)
  const rivets: readonly (readonly [number, number])[] = [
    [2, 2],
    [13, 2],
    [2, 13],
    [13, 13],
  ];
  for (const [rx, ry] of rivets) {
    dot(ctx, rx, ry, "#857A6C");
    if (ry + 1 < 15) {
      dot(ctx, rx, ry + 1, "#120E0B");
    }
  }

  // 3x3 perforated flame grate holes (ref-11!)
  for (let gy = 0; gy < 3; gy += 1) {
    for (let gx = 0; gx < 3; gx += 1) {
      const hx = 3 + gx * 4;
      const hy = 3 + gy * 4;
      const isCenterEmber = hasEmber && gx === 1 && gy === 1;
      px(ctx, hx, hy, 2, 2, isCenterEmber ? "#FF941A" : "#0B0807");
      if (isCenterEmber) {
        dot(ctx, hx, hy, "#FFE874");
        // Crisp warm rim glint on iron bars immediately hugging ember hole
        dot(ctx, hx - 1, hy, "#7C3E16");
        dot(ctx, hx + 2, hy, "#7C3E16");
        dot(ctx, hx, hy - 1, "#7C3E16");
        dot(ctx, hx, hy + 2, "#7C3E16");
      } else {
        dot(ctx, hx, hy + 2, "#463D34");
        dot(ctx, hx + 1, hy + 2, "#383029");
      }
    }
  }
  return canvas;
}

function buildMineCoalStamp(variantIndex: number): HTMLCanvasElement {
  const surf = createOffscreenCanvas(16, 16);
  if (!surf) {
    return {} as HTMLCanvasElement;
  }
  const { ctx, canvas } = surf;
  const rng = createSeededRng(0x3a90 ^ (variantIndex * 5233));

  // Alternate between riveted dark industrial steel deck plates & dark coal-stone tiles (ref-11!)
  if (variantIndex === 0 || variantIndex === 2) {
    px(ctx, 0, 0, 16, 16, INK);
    px(ctx, 1, 1, 14, 14, variantIndex === 0 ? "#24201C" : "#1F1B18");
    px(ctx, 1, 1, 14, 1, "#443D35");
    px(ctx, 1, 1, 1, 14, "#38322B");
    px(ctx, 1, 14, 14, 1, "#14110E");
    px(ctx, 14, 1, 1, 14, "#14110E");
    // Center seam weld line & corner steel rivets
    px(ctx, 2, 8, 12, 1, "#161310");
    px(ctx, 2, 9, 12, 1, "#322C26");
    for (const [rx, ry] of [
      [2, 2],
      [13, 2],
      [2, 13],
      [13, 13],
    ] as const) {
      dot(ctx, rx, ry, "#70665A");
      if (ry + 1 < 15) {
        dot(ctx, rx, ry + 1, "#100D0A");
      }
    }
    return canvas;
  }

  px(ctx, 0, 0, 16, 16, "#120F0C");
  drawWeatheredStoneSlab(
    ctx,
    1,
    1,
    14,
    14,
    variantIndex === 1 ? "#211C16" : "#1C1712",
    "#2A231B",
    "#18140F",
    "#322A20",
    "#14100C",
    "#120F0C",
    rng,
    true,
  );
  // Subtle sparse ochre mine dust fleck
  const cx = 4 + Math.floor(rng() * 8);
  const cy = 4 + Math.floor(rng() * 8);
  dot(ctx, cx, cy, "#3F3020");
  return canvas;
}

function getBiomeStamps(key: BiomeStampKey): BiomeStampSet {
  const cached = biomeStampCache.get(key);
  if (cached) {
    return cached;
  }

  if (key === "shop-wood") {
    const wood: HTMLCanvasElement[] = [];
    for (let i = 0; i < 8; i += 1) {
      wood.push(buildWoodPlankStamp(i, false));
    }
    const set: BiomeStampSet = { floor1x1: wood, floor2x2: [], floorQuad: [] };
    biomeStampCache.set(key, set);
    return set;
  }

  if (key === 3) {
    const minePlanks: HTMLCanvasElement[] = [];
    const mineGrates: HTMLCanvasElement[] = [];
    const mineCoal: HTMLCanvasElement[] = [];
    for (let i = 0; i < 4; i += 1) {
      minePlanks.push(buildWoodPlankStamp(i, true));
      mineGrates.push(buildMineGrateStamp(i));
      mineCoal.push(buildMineCoalStamp(i));
    }
    const set: BiomeStampSet = {
      floor1x1: mineCoal,
      floor2x2: [],
      floorQuad: [],
      minePlanks,
      mineGrates,
      mineCoal,
    };
    biomeStampCache.set(key, set);
    return set;
  }

  const floor1x1: HTMLCanvasElement[] = [];
  for (let i = 0; i < 8; i += 1) {
    floor1x1.push(buildStandardStoneStamp(key, 16, i));
  }
  const floor2x2: HTMLCanvasElement[] = [];
  const floorQuad: HTMLCanvasElement[] = [];
  if (key === 1 || key === 2 || key === "breach" || key === "chest-slate" || key === "boss-slate") {
    for (let i = 0; i < 4; i += 1) {
      floor2x2.push(buildStandardStoneStamp(key, 32, i));
      floorQuad.push(buildQuadCobbleStamp(key, i));
    }
  }

  const set: BiomeStampSet = { floor1x1, floor2x2, floorQuad };
  biomeStampCache.set(key, set);
  return set;
}

// ============================================================================
// Hand-Crafted Shadowed Slate/Charcoal Stone Wall Capping & Ashlar Masonry
// ============================================================================

type CapFacing = "south" | "north" | "east" | "west" | "pillar";

const CAP_VOID_EDGE = "#0B0910";

function getCapInnerLipColor(palette: BiomePalette): string {
  if (palette.wallStyle === "crypt-ice") {
    return "#3D5A8E";
  }
  if (palette.wallStyle === "forge-slag") {
    return "#544048";
  }
  if (palette.wallStyle === "timber-rock") {
    return "#4E3E34";
  }
  if (palette.wallStyle === "slate") {
    return "#464F6C";
  }
  return "#473E52";
}

function drawPixelCobbleStone(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  palette: BiomePalette,
  rng: () => number,
  brightVariant: boolean,
  facing: CapFacing = "south",
): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iw = Math.floor(w);
  const ih = Math.floor(h);
  if (iw < 2 || ih < 2) {
    return;
  }

  const lipColor = getCapInnerLipColor(palette);
  const body = brightVariant ? palette.capLight : palette.capMid;

  // Base dark architectural stone slab with thin 1-texel mortar hairline (no glowing bright beads!)
  px(ctx, ix, iy, iw, ih, palette.capDark);
  const bx = ix;
  const by = iy;
  const bw = Math.max(1, iw - 1);
  const bh = Math.max(1, ih - 1);
  px(ctx, bx, by, bw, bh, body);

  // Subtle low-contrast stone grain speckles inside the shadowed slate block
  if (bw >= 3 && bh >= 3) {
    const specks = Math.max(1, Math.floor((bw * bh) / 14));
    for (let i = 0; i < specks; i += 1) {
      const sx = bx + Math.floor(rng() * bw);
      const sy = by + Math.floor(rng() * bh);
      dot(ctx, sx, sy, rng() < 0.65 ? palette.capDark : palette.capLight);
    }
  }

  // Chamber 4 Hollow: subdued frosted midnight-indigo recessed cornice link
  if (palette.wallStyle === "crypt-ice" && bw >= 4 && bh >= 4) {
    px(ctx, bx + 1, by + 1, bw - 2, bh - 2, "#11183A");
    if (bw >= 6 && bh >= 5) {
      px(ctx, bx + 2, by + 2, bw - 4, bh - 4, palette.capMid);
    }
  }

  // Chamber 5 Forge: dark gunmetal-obsidian riveted parapet plates
  if (palette.wallStyle === "forge-slag" && bw >= 5 && bh >= 4) {
    dot(ctx, bx + 1, by + 1, "#4A3C42");
    dot(ctx, bx + bw - 2, by + 1, "#4A3C42");
    dot(ctx, bx + 1, by + bh - 2, "#140D11");
    dot(ctx, bx + bw - 2, by + bh - 2, "#140D11");
  }

  // Hairline 1-texel dark mortar seam separating adjacent stones
  if (facing === "east" || facing === "west") {
    px(ctx, ix, iy + ih - 1, iw, 1, palette.capRecess);
  } else {
    px(ctx, ix + iw - 1, iy, 1, ih, palette.capRecess);
  }

  // Outer void-facing fade into #0B0910 + thin subtle 1-texel room-facing inner bevel lip!
  if (facing === "south") {
    // North perimeter wall top: north edge blends into void, south edge gets subtle bevel lip
    px(ctx, ix, iy, iw, 1, CAP_VOID_EDGE);
    if (ih >= 4) {
      px(ctx, ix, iy + 1, iw, 1, palette.capDark);
    }
    if (ih >= 3) {
      for (let cx = ix; cx < ix + iw - 1; cx += 1) {
        if (rng() < 0.82) {
          dot(ctx, cx, iy + ih - 2, lipColor);
        }
      }
      px(ctx, ix, iy + ih - 1, iw, 1, CAP_VOID_EDGE);
    }
  } else if (facing === "north") {
    // South perimeter cutaway wall: south edge blends into void, north (room-facing) gets subtle lip
    px(ctx, ix, iy + ih - 1, iw, 1, CAP_VOID_EDGE);
    if (ih >= 4) {
      px(ctx, ix, iy + ih - 2, iw, 1, palette.capDark);
    }
    px(ctx, ix, iy, iw, 1, CAP_VOID_EDGE);
    if (ih >= 3) {
      for (let cx = ix; cx < ix + iw - 1; cx += 1) {
        if (rng() < 0.8) {
          dot(ctx, cx, iy + 1, lipColor);
        }
      }
    }
  } else if (facing === "east") {
    // West perimeter wall: west edge blends into void, east (room-facing) gets subtle lip
    px(ctx, ix, iy, 1, ih, CAP_VOID_EDGE);
    if (iw >= 4) {
      px(ctx, ix + 1, iy, 1, ih, palette.capDark);
    }
    if (iw >= 3) {
      for (let cy = iy; cy < iy + ih - 1; cy += 1) {
        if (rng() < 0.8) {
          dot(ctx, ix + iw - 2, cy, lipColor);
        }
      }
      px(ctx, ix + iw - 1, iy, 1, ih, CAP_VOID_EDGE);
    }
  } else if (facing === "west") {
    // East perimeter wall: east edge blends into void, west (room-facing) gets subtle lip
    px(ctx, ix + iw - 1, iy, 1, ih, CAP_VOID_EDGE);
    if (iw >= 4) {
      px(ctx, ix + iw - 2, iy, 1, ih, palette.capDark);
    }
    px(ctx, ix, iy, 1, ih, CAP_VOID_EDGE);
    if (iw >= 3) {
      for (let cy = iy; cy < iy + ih - 1; cy += 1) {
        if (rng() < 0.8) {
          dot(ctx, ix + 1, cy, lipColor);
        }
      }
    }
  } else {
    // Pillar architectural cap rim: dark shadowed slate with crisp subtle 1-texel inner edge
    px(ctx, ix, iy, iw, 1, palette.capDark);
    if (ih >= 3) {
      for (let cx = ix; cx < ix + iw - 1; cx += 1) {
        if (rng() < 0.72) {
          dot(ctx, cx, iy + ih - 2, lipColor);
        }
      }
      px(ctx, ix, iy + ih - 1, iw, 1, CAP_VOID_EDGE);
    }
  }
}

function drawPixelCobbleRow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  palette: BiomePalette,
  baseStepW: number,
  rng: () => number,
  facing: CapFacing = "south",
): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iw = Math.floor(w);
  const ih = Math.floor(h);
  let cursor = ix;
  let idx = 0;

  // Cohesive architectural stone capping slabs (broader, smoother dark masonry)
  const stoneSpan = Math.max(8, baseStepW + 3);
  while (cursor < ix + iw - 1) {
    const jitter = Math.floor(rng() * 3) - 1;
    const rawW = Math.max(6, stoneSpan + jitter + (idx % 3 === 0 ? 2 : 0));
    const bw = Math.min(ix + iw - cursor, rawW);
    if (bw < 2) {
      break;
    }
    const bright = rng() < 0.32;
    drawPixelCobbleStone(ctx, cursor, iy, bw, ih, palette, rng, bright, facing);
    cursor += bw;
    idx += 1;
  }
}

function drawPixelCobbleColumn(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  palette: BiomePalette,
  baseStepH: number,
  rng: () => number,
  facing: CapFacing = "east",
): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iw = Math.floor(w);
  const ih = Math.floor(h);
  let cursor = iy;
  let idx = 0;

  const stoneSpan = Math.max(8, baseStepH + 3);
  while (cursor < iy + ih - 1) {
    const jitter = Math.floor(rng() * 3) - 1;
    const rawH = Math.max(6, stoneSpan + jitter + (idx % 3 === 0 ? 2 : 0));
    const bh = Math.min(iy + ih - cursor, rawH);
    if (bh < 2) {
      break;
    }
    drawPixelCobbleStone(ctx, ix, cursor, iw, bh, palette, rng, rng() < 0.32, facing);
    cursor += bh;
    idx += 1;
  }
}

function drawPixelHangingIcicles(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  rng: () => number,
): void {
  let cx = Math.floor(x) + 2;
  const endX = Math.floor(x + w) - 3;
  while (cx < endX) {
    if (rng() < 0.62) {
      const iw = 2 + Math.floor(rng() * 2);
      const ih = 2 + Math.floor(rng() * 4);
      px(ctx, cx, y, iw, Math.max(1, ih - 1), "#5098F0");
      px(ctx, cx, y, Math.max(1, iw - 1), ih, "#C8F4FA");
      dot(ctx, cx, y, "#F8FFFF");
      dot(ctx, cx, y + ih - 1, "#E8FFFF");
    }
    cx += 4 + Math.floor(rng() * 6);
  }
}

/**
 * Hand-crafted irregular multi-height pixel-art ashlar masonry (ref-01, ref-05, ref-06, ref-11, ref-12).
 */
function drawPixelBrickFacade(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  palette: BiomePalette,
  rng: () => number,
): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iw = Math.floor(w);
  const ih = Math.floor(h);
  if (iw <= 0 || ih <= 0) {
    return;
  }

  px(ctx, ix, iy, iw, ih, palette.brickMortar);

  // Chamber 3 Black Powder Mine: rough coal-rock strata + heavy oak timber lintel & support posts (ref-11)
  if (palette.wallStyle === "timber-rock") {
    let rowY = iy + 3;
    let rIdx = 0;
    while (rowY < iy + ih - 1) {
      const rowH = Math.min(iy + ih - rowY, rIdx % 2 === 0 ? 4 : 5);
      let bx = ix - (rIdx % 2 === 0 ? 0 : 4);
      while (bx < ix + iw) {
        const bw = 6 + Math.floor(rng() * 5);
        const rx = Math.max(ix + 1, bx + 1);
        const rw = Math.min(ix + iw - 1, bx + bw) - rx;
        if (rw >= 2 && rowH >= 2) {
          const roll = rng();
          const base = roll < 0.34 ? "#3E3228" : roll < 0.72 ? "#2E241C" : "#221A14";
          px(ctx, rx, rowY, rw, rowH - 1, base);
          px(ctx, rx, rowY, rw, 1, "#504034");
          px(ctx, rx, rowY + rowH - 2, rw, 1, "#18110C");
          if (rw >= 4) {
            dot(ctx, rx, rowY, palette.brickMortar);
            dot(ctx, rx + rw - 1, rowY, palette.brickMortar);
          }
        }
        bx += bw + 1;
      }
      rowY += rowH;
      rIdx += 1;
    }

    // Horizontal heavy oak top lintel beam
    px(ctx, ix, iy, iw, 3, palette.brickMid);
    px(ctx, ix, iy, iw, 1, palette.brickLight);
    px(ctx, ix, iy + 2, iw, 1, "#241208");

    // Vertical timber mine-shaft support posts with iron bolts
    for (let postX = ix + 14; postX < ix + iw - 10; postX += 36) {
      px(ctx, postX - 1, iy, 6, ih, INK);
      px(ctx, postX, iy, 4, ih, palette.brickMid);
      px(ctx, postX + 1, iy, 1, ih, palette.brickLight);
      px(ctx, postX + 3, iy, 1, ih, "#2A1408");
      // Iron bolts
      dot(ctx, postX + 1, iy + 2, "#7C7870");
      if (ih >= 8) {
        dot(ctx, postX + 1, iy + ih - 3, "#7C7870");
      }
    }
    return;
  }

  // Irregular multi-height ashlar stone courses (Keep, Proper, Hollow, Forge, Breach)
  const courseHeights: number[] = [];
  let accH = 0;
  let cIdx = 0;
  while (accH < ih) {
    const remaining = ih - accH;
    const ch =
      remaining <= 5 ? remaining : palette.wallStyle === "crypt-ice" ? 4 : cIdx % 2 === 0 ? 4 : 5;
    courseHeights.push(ch);
    accH += ch;
    cIdx += 1;
  }

  const hiTint =
    palette.wallStyle === "crypt-ice"
      ? "rgba(148, 214, 255, 0.24)"
      : palette.wallStyle === "forge-slag"
        ? "rgba(255, 118, 86, 0.2)"
        : palette.wallStyle === "slate"
          ? "rgba(164, 186, 236, 0.18)"
          : "rgba(255, 226, 174, 0.22)";

  let curY = iy;
  for (let r = 0; r < courseHeights.length; r += 1) {
    const ch = courseHeights[r] ?? 4;
    const isBottomCourse = r === courseHeights.length - 1;
    const brickH = Math.max(2, ch - 1);
    const stagger = (r % 2) * 4 + (r % 3);
    let bx = ix - stagger;

    while (bx < ix + iw) {
      // Irregular varied widths (5..9 texels!) so masonry looks hand-laid like ref-01 & ref-05
      const bw =
        palette.wallStyle === "crypt-ice" ? 7 + Math.floor(rng() * 4) : 5 + Math.floor(rng() * 5);
      const rx = Math.max(ix, bx + 1);
      const rxEnd = Math.min(ix + iw, bx + bw);
      const rw = rxEnd - rx;

      if (rw >= 2) {
        const roll = rng();
        const brickBase = isBottomCourse
          ? roll < 0.55
            ? palette.brickDark
            : palette.brickMid
          : roll < 0.34
            ? palette.brickLight
            : roll < 0.74
              ? palette.brickMid
              : palette.brickDark;

        px(ctx, rx, curY, rw, brickH, brickBase);

        // Crisp 1px top highlight bevel & deep mortar bottom shade edge
        px(ctx, rx, curY, rw, 1, hiTint);
        px(ctx, rx, curY + brickH - 1, rw, 1, "rgba(6, 4, 10, 0.44)");
        if (rw >= 4) {
          dot(ctx, rx, curY + 1, hiTint);
          dot(ctx, rx + rw - 1, curY + 1, "rgba(6, 4, 10, 0.34)");
          // Chipped corners letting dark mortar peek through
          dot(ctx, rx, curY, palette.brickMortar);
          dot(ctx, rx + rw - 1, curY, palette.brickMortar);
          if (brickH >= 3) {
            dot(ctx, rx, curY + brickH - 1, palette.brickMortar);
            dot(ctx, rx + rw - 1, curY + brickH - 1, palette.brickMortar);
          }
        }

        // Subtle interior stone grain / pit speck
        if (rw >= 5 && brickH >= 3 && rng() < 0.38) {
          dot(
            ctx,
            rx + 1 + Math.floor(rng() * (rw - 2)),
            curY + 1 + Math.floor(rng() * Math.max(1, brickH - 2)),
            rng() < 0.5 ? palette.brickDark : palette.brickLight,
          );
        }
        // Occasional weathered mortar notch
        if (rw >= 6 && rng() < 0.16) {
          dot(ctx, rx + Math.floor(rw * 0.5), curY + 1, palette.brickMortar);
        }
      }

      bx += bw;
    }
    curY += ch;
  }

  // Chamber 5 Forge: glowing molten slag veins & furnace vents along wall base
  if (palette.wallStyle === "forge-slag") {
    px(ctx, ix, iy + ih - 2, iw, 2, "#981C14");
    for (let vx = ix + 4; vx < ix + iw - 4; vx += 6) {
      if (rng() < 0.55) {
        px(ctx, vx, iy + ih - 1, 3, 1, "#F86808");
      }
    }
    for (let vx = ix + 12; vx < ix + iw - 10; vx += 26) {
      px(ctx, vx, iy + ih - 4, 6, 3, "#140608");
      px(ctx, vx + 1, iy + ih - 3, 4, 2, "#E84408");
      px(ctx, vx + 2, iy + ih - 2, 2, 1, "#FFE040");
    }
  }

  // Chamber 4 Hollow: frosted snow ledge & hanging pale-cyan icicles (ref-12!)
  if (palette.wallStyle === "crypt-ice") {
    for (let sx = ix; sx < ix + iw; sx += 1) {
      const snowH = rng() < 0.4 ? 2 : 1;
      px(ctx, sx, iy, 1, snowH, rng() < 0.6 ? "#C8F4FA" : "#84C8F8");
    }
    drawPixelHangingIcicles(ctx, ix, iy + 1, iw, rng);
  }
  // Crisp dark architectural floor-contact outline at the bottom of the masonry facade
  px(ctx, ix, iy + ih - 1, iw, 1, INK);
}

/**
 * Outline-preserving 3-band Bayer-dithered pixel-art light integrator baked directly into the
 * native 16x16 pixel buffer. Boosts saturation and warm/cool bounce on stone, brick, and wood
 * while guarding `#0E0C12` ink outlines, dark mortar seams, and tile grout against milky washout.
 */
function applyOutlinePreservingPixelLight(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radX: number,
  radY: number,
  coreRgb: readonly [number, number, number],
  midRgb: readonly [number, number, number],
  outerRgb: readonly [number, number, number],
  strength: number,
  clipX: number,
  clipY: number,
  clipW: number,
  clipH: number,
): boolean {
  const x0 = Math.max(Math.floor(clipX), Math.floor(cx - radX));
  const x1 = Math.min(Math.floor(clipX + clipW) - 1, Math.ceil(cx + radX));
  const y0 = Math.max(Math.floor(clipY), Math.floor(cy - radY));
  const y1 = Math.min(Math.floor(clipY + clipH) - 1, Math.ceil(cy + radY));
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  if (bw <= 0 || bh <= 0) {
    return true;
  }

  const maybeImageData: unknown = ctx.getImageData(x0, y0, bw, bh);
  if (
    typeof maybeImageData !== "object" ||
    maybeImageData === null ||
    !("data" in maybeImageData) ||
    !(maybeImageData.data instanceof Uint8ClampedArray) ||
    maybeImageData.data.length < bw * bh * 4
  ) {
    return false;
  }

  const imgData = maybeImageData as ImageData;
  const data = imgData.data;

  for (let py = y0; py <= y1; py += 1) {
    const dy = (py - cy) / radY;
    const bayerRow = BAYER_2X2[py & 1];
    const rowOffset = (py - y0) * bw;
    for (let px0 = x0; px0 <= x1; px0 += 1) {
      const dx = (px0 - cx) / radX;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist >= 1) {
        continue;
      }
      const falloff = 1 - dist;
      const threshold = bayerRow ? (bayerRow[px0 & 1] ?? 0.5) : 0.5;

      let rgb: readonly [number, number, number];
      let bandGain: number;
      if (falloff > 0.66) {
        rgb = coreRgb;
        bandGain = strength;
      } else if (falloff > 0.52) {
        const useCore = (falloff - 0.52) / 0.14 > threshold;
        rgb = useCore ? coreRgb : midRgb;
        bandGain = strength * (useCore ? 1 : 0.62);
      } else if (falloff > 0.32) {
        rgb = midRgb;
        bandGain = strength * 0.62;
      } else if (falloff > 0.2) {
        const useMid = (falloff - 0.2) / 0.12 > threshold;
        rgb = useMid ? midRgb : outerRgb;
        bandGain = strength * (useMid ? 0.62 : 0.3);
      } else if (falloff > 0.06 && (falloff - 0.06) / 0.14 > threshold) {
        rgb = outerRgb;
        bandGain = strength * 0.3;
      } else {
        continue;
      }

      const idx = (rowOffset + (px0 - x0)) * 4;
      const r = data[idx] ?? 0;
      const g = data[idx + 1] ?? 0;
      const b = data[idx + 2] ?? 0;

      // Preserve crisp `#0E0C12` outlines, deep mortar joints, and stone grout
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const t = Math.max(0, Math.min(1, (lum - 0.058) / 0.062));
      const outlineGuard = 0.12 + 0.88 * t * t;
      const hiDamp = Math.max(0.22, 1 - lum * 0.85);
      const gEff = bandGain * outlineGuard;

      const lr = rgb[0] / 255;
      const lg = rgb[1] / 255;
      const lb = rgb[2] / 255;

      const nr = r * (1 + gEff * (0.42 + lr * 1.18)) + gEff * rgb[0] * 0.19 * hiDamp;
      const ng = g * (1 + gEff * (0.42 + lg * 1.18)) + gEff * rgb[1] * 0.19 * hiDamp;
      const nb = b * (1 + gEff * (0.42 + lb * 1.18)) + gEff * rgb[2] * 0.19 * hiDamp;

      data[idx] = nr >= 255 ? 255 : Math.round(nr);
      data[idx + 1] = ng >= 255 ? 255 : Math.round(ng);
      data[idx + 2] = nb >= 255 ? 255 : Math.round(nb);
    }
  }

  ctx.putImageData(imgData, x0, y0);
  return true;
}

/**
 * Bakes crisp, outline-preserving warm amber/cyan/molten pixel-dithered torchlight bounce directly
 * onto north & pillar ashlar bricks (ref-01!). Mortar joints stay dark and razor-sharp.
 */
function applySconceMasonryBounce(
  ctx: CanvasRenderingContext2D,
  sconceTexels: readonly (readonly [number, number])[],
  wallX: number,
  wallY: number,
  wallW: number,
  wallH: number,
  palette: BiomePalette,
  overrideRgb?: {
    readonly core: readonly [number, number, number];
    readonly mid: readonly [number, number, number];
  },
): void {
  const coreRgb = overrideRgb ? overrideRgb.core : palette.torchGlowRgb.core;
  const midRgb = overrideRgb ? overrideRgb.mid : palette.torchGlowRgb.mid;
  const outerRgb = overrideRgb ? overrideRgb.mid : palette.torchGlowRgb.outer;
  const [cr, cg, cb] = coreRgb;
  const [mr, mg, mb] = midRgb;
  const coreTint = `rgba(${String(cr)}, ${String(cg)}, ${String(cb)}, 0.34)`;
  const midTint = `rgba(${String(mr)}, ${String(mg)}, ${String(mb)}, 0.22)`;
  const outerTint = `rgba(${String(mr)}, ${String(mg)}, ${String(mb)}, 0.11)`;

  const radX = 24;
  const radY = 15;

  for (const [sx, sy] of sconceTexels) {
    if (
      applyOutlinePreservingPixelLight(
        ctx,
        sx,
        sy,
        radX,
        radY,
        coreRgb,
        midRgb,
        outerRgb,
        0.64,
        wallX,
        wallY,
        wallW,
        wallH,
      )
    ) {
      continue;
    }

    const x0 = Math.max(Math.floor(wallX), Math.floor(sx - radX));
    const x1 = Math.min(Math.floor(wallX + wallW) - 1, Math.ceil(sx + radX));
    const y0 = Math.max(Math.floor(wallY), Math.floor(sy - radY));
    const y1 = Math.min(Math.floor(wallY + wallH) - 1, Math.ceil(sy + radY));

    for (let py = y0; py <= y1; py += 1) {
      const dy = (py - sy) / radY;
      for (let px0 = x0; px0 <= x1; px0 += 1) {
        const dx = (px0 - sx) / radX;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist >= 1) {
          continue;
        }
        const falloff = 1 - dist;
        const bayerRow = BAYER_2X2[py & 1];
        const threshold = bayerRow ? (bayerRow[px0 & 1] ?? 0.5) : 0.5;
        if (falloff > 0.58 && falloff - 0.3 > threshold * 0.65) {
          dot(ctx, px0, py, coreTint);
        } else if (falloff > 0.28 && falloff > threshold * 0.82) {
          dot(ctx, px0, py, midTint);
        } else if (falloff > threshold * 0.52) {
          dot(ctx, px0, py, outerTint);
        }
      }
    }
  }
}

/**
 * Crisp 3-band pixel-stepped + 2x2 Bayer-dithered floor light pool baked directly into the 16-bit buffer
 * (replaces smooth airbrushed gradients while preserving dark `#0E0C12` outlines and stone/wood seams).
 */
function applyPixelSteppedLightPool(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radX: number,
  radY: number,
  coreRgb: readonly [number, number, number],
  midRgb: readonly [number, number, number],
  outerRgb: readonly [number, number, number],
  peakAlpha: number,
  clipX: number,
  clipY: number,
  clipW: number,
  clipH: number,
): void {
  const strength = Math.min(0.76, Math.max(0.32, peakAlpha * 2.35));
  if (
    applyOutlinePreservingPixelLight(
      ctx,
      cx,
      cy,
      radX,
      radY,
      coreRgb,
      midRgb,
      outerRgb,
      strength,
      clipX,
      clipY,
      clipW,
      clipH,
    )
  ) {
    return;
  }

  const [cr, cg, cb] = coreRgb;
  const [mr, mg, mb] = midRgb;
  const [or, og, ob] = outerRgb;
  const bandCore = `rgba(${String(cr)}, ${String(cg)}, ${String(cb)}, ${peakAlpha.toFixed(3)})`;
  const bandMid = `rgba(${String(mr)}, ${String(mg)}, ${String(mb)}, ${(peakAlpha * 0.62).toFixed(3)})`;
  const bandOuter = `rgba(${String(or)}, ${String(og)}, ${String(ob)}, ${(peakAlpha * 0.34).toFixed(3)})`;

  const x0 = Math.max(Math.floor(clipX), Math.floor(cx - radX));
  const x1 = Math.min(Math.floor(clipX + clipW) - 1, Math.ceil(cx + radX));
  const y0 = Math.max(Math.floor(clipY), Math.floor(cy - radY));
  const y1 = Math.min(Math.floor(clipY + clipH) - 1, Math.ceil(cy + radY));

  for (let py = y0; py <= y1; py += 1) {
    const dy = (py - cy) / radY;
    const bayerRow = BAYER_2X2[py & 1];
    for (let px0 = x0; px0 <= x1; px0 += 1) {
      const dx = (px0 - cx) / radX;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist >= 1) {
        continue;
      }
      const falloff = 1 - dist;
      const threshold = bayerRow ? (bayerRow[px0 & 1] ?? 0.5) : 0.5;
      if (falloff > 0.68) {
        dot(ctx, px0, py, bandCore);
      } else if (falloff > 0.56) {
        dot(ctx, px0, py, (falloff - 0.56) / 0.12 > threshold ? bandCore : bandMid);
      } else if (falloff > 0.34) {
        dot(ctx, px0, py, bandMid);
      } else if (falloff > 0.22) {
        dot(ctx, px0, py, (falloff - 0.22) / 0.12 > threshold ? bandMid : bandOuter);
      } else if (falloff > 0.08 && (falloff - 0.08) / 0.14 > threshold) {
        dot(ctx, px0, py, bandOuter);
      }
    }
  }
}

// ============================================================================
// Organic Pixel-Autotiled Dirt Wear Path (Chamber 1 Keep, ref-01)
// ============================================================================

function drawOrganicPixelDirtPath(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  palette: BiomePalette,
  pixelW: number,
  pixelH: number,
): void {
  const floorLeft = TEXELS_PER_TILE;
  const floorTop = Math.round(TEXELS_PER_TILE * 1.5);
  const floorRight = pixelW - TEXELS_PER_TILE;
  const floorBottom = pixelH - TEXELS_PER_TILE;
  const cx = Math.floor(pixelW * 0.5);
  const cy = Math.floor(pixelH * 0.5 + 2);

  // Build segments from room center to each doorway
  const segments: { x0: number; y0: number; x1: number; y1: number }[] = [];
  for (const door of desc.doors) {
    let endX = cx;
    let endY = cy;
    if (door.dir === "north") {
      endY = floorTop + 1;
    } else if (door.dir === "south") {
      endY = floorBottom - 1;
    } else if (door.dir === "west") {
      endX = floorLeft + 1;
    } else {
      endX = floorRight - 1;
    }
    segments.push({ x0: cx, y0: cy, x1: endX, y1: endY });
  }
  if (segments.length === 0) {
    return;
  }

  // Carve exclusion zones for pits & pillars so dirt naturally borders obstacles
  const mask = new Uint8Array(pixelW * pixelH);
  const seed = desc.seed;

  for (let py = floorTop + 1; py < floorBottom - 1; py += 1) {
    for (let px0 = floorLeft + 1; px0 < floorRight - 1; px0 += 1) {
      let minD = 999;
      for (const seg of segments) {
        const vx = seg.x1 - seg.x0;
        const vy = seg.y1 - seg.y0;
        const len2 = vx * vx + vy * vy || 1;
        const t = Math.max(0, Math.min(1, ((px0 - seg.x0) * vx + (py - seg.y0) * vy) / len2));
        // Gentle organic S-curve wobble perpendicular to the path
        const wobble = Math.sin(t * Math.PI * 2.5 + seed * 0.01) * 3.2;
        const invLen = 1 / Math.sqrt(len2);
        const nx = -vy * invLen;
        const ny = vx * invLen;
        const projX = seg.x0 + vx * t + nx * wobble;
        const projY = seg.y0 + vy * t + ny * wobble;
        const d = Math.hypot(px0 - projX, py - projY);
        if (d < minD) {
          minD = d;
        }
      }

      // Smooth organic width (~5.6-7.0 texels half-width) with gentle low-frequency stone-edge curve
      const wave =
        Math.sin(px0 * 0.14 + py * 0.09 + seed * 0.02) * 0.85 +
        Math.cos(px0 * 0.07 - py * 0.15 + seed * 0.013) * 0.65;
      const coarseNoise = hash2i(px0 >> 3, py >> 3, seed ^ 0x131) * 1.1;
      const threshold = 5.6 + wave + coarseNoise;
      if (minD < threshold) {
        mask[py * pixelW + px0] = minD < 2.9 ? 2 : 1;
      }
    }
  }

  const isMask = (x: number, y: number): number => {
    if (x < floorLeft || x >= floorRight || y < floorTop || y >= floorBottom) {
      return 0;
    }
    return mask[y * pixelW + x] ?? 0;
  };

  // Render smooth, cohesive warm sandy-ochre clay path with clean dark stone-lip overhang (ref-01!)
  for (let py = floorTop + 1; py < floorBottom - 1; py += 1) {
    for (let px0 = floorLeft + 1; px0 < floorRight - 1; px0 += 1) {
      const m = isMask(px0, py);
      if (m === 0) {
        continue;
      }

      const nTop = isMask(px0, py - 1) > 0;
      const nBot = isMask(px0, py + 1) > 0;
      const nLeft = isMask(px0 - 1, py) > 0;
      const nRight = isMask(px0 + 1, py) > 0;

      // North border casts a clean 1px dark stone-slab lip shadow onto the clay (ref-01!)
      if (!nTop) {
        dot(ctx, px0, py, "#1C1414");
        continue;
      }
      if (isMask(px0, py - 2) === 0) {
        dot(ctx, px0, py, "#463928");
        continue;
      }
      // Clean muted umber stone-to-clay contact border on south/sides
      if (!nBot || !nLeft || !nRight) {
        dot(ctx, px0, py, "#3B3023");
        continue;
      }

      // Smooth cohesive warm sandy-ochre clay interior (zero salt-and-pepper speckle noise!)
      const broadTone = hash2i(px0 >> 2, py >> 2, seed ^ 0x993);
      if (m === 2) {
        dot(
          ctx,
          px0,
          py,
          broadTone < 0.25 ? "#574833" : broadTone < 0.78 ? palette.wearOchre : "#62513A",
        );
      } else {
        dot(ctx, px0, py, broadTone < 0.42 ? "#50422F" : "#564732");
      }
    }
  }
}

// ============================================================================
// Biome Floor Renderers (All 5 Biomes + Bello Wood + Breach)
// ============================================================================

function drawPixelMineIndustrialFloor(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  pixelW: number,
  pixelH: number,
  rng: () => number,
): void {
  const stamps = getBiomeStamps(3);
  const planks = stamps.minePlanks ?? stamps.floor1x1;
  const grates = stamps.mineGrates ?? stamps.floor1x1;
  const coals = stamps.mineCoal ?? stamps.floor1x1;

  for (let r = 1; r < desc.rows - 1; r += 1) {
    for (let c = 1; c < desc.cols - 1; c += 1) {
      const tx = c * TEXELS_PER_TILE;
      const ty = r * TEXELS_PER_TILE;
      const isCenterLane =
        Math.abs(c - desc.cols * 0.5) < 4.5 || Math.abs(r - desc.rows * 0.5) < 2.2;
      const roll = rng();

      if (isCenterLane || roll < 0.45) {
        const stamp = planks[Math.floor(rng() * planks.length)];
        if (stamp) {
          ctx.drawImage(stamp, tx, ty);
        }
      } else if (roll < 0.78) {
        const hasEmber = (c + r) % 5 === 0 && rng() < 0.55;
        const idx = hasEmber ? 3 : Math.floor(rng() * Math.min(3, grates.length));
        const stamp = grates[idx] ?? grates[0];
        if (stamp) {
          ctx.drawImage(stamp, tx, ty);
        }
      } else {
        const stamp = coals[Math.floor(rng() * coals.length)];
        if (stamp) {
          ctx.drawImage(stamp, tx, ty);
        }
      }
    }
  }

  // Pixel-art steel minecart rails with oak sleepers & spike plates (ref-11)
  if (desc.kind === "combat" || desc.kind === "entry" || desc.kind === "boss") {
    const railY = Math.round(pixelH * 0.5 + 2);
    const railGap = 7;
    const startX = TEXELS_PER_TILE + 8;
    const endX = pixelW - TEXELS_PER_TILE - 8;

    for (let sx = startX; sx < endX; sx += 6) {
      px(ctx, sx, railY - 5, 3, railGap + 4, "#160B06");
      px(ctx, sx, railY - 4, 2, railGap + 2, "#3E2212");
      dot(ctx, sx, railY - 3, "#543018");
      dot(ctx, sx + 1, railY - 4, "#100804");
      dot(ctx, sx + 1, railY + railGap - 3, "#100804");
    }
    // Twin steel rails with specular glint & cast shadow
    const rTop = railY - 3;
    const rBot = railY + railGap - 4;
    px(ctx, startX - 1, rTop + 1, endX - startX + 2, 2, "#1A1815");
    px(ctx, startX - 1, rBot + 1, endX - startX + 2, 2, "#1A1815");
    px(ctx, startX - 1, rTop, endX - startX + 2, 2, "#6E6A62");
    px(ctx, startX - 1, rBot, endX - startX + 2, 2, "#6E6A62");
    px(ctx, startX - 1, rTop, endX - startX + 2, 1, "#A49E92");
    px(ctx, startX - 1, rBot, endX - startX + 2, 1, "#A49E92");
  }
}

function drawPixelHollowIcePatches(
  ctx: CanvasRenderingContext2D,
  iceBoxes: readonly RectBox[],
  scale: number,
): void {
  for (const box of iceBoxes) {
    const x0 = Math.round(box.x * scale);
    const y0 = Math.round(box.y * scale);
    const cols = Math.max(6, Math.round(box.w * scale));
    const rows = Math.max(6, Math.round(box.h * scale));
    const rng = createSeededRng(
      (Math.floor(box.x) * 73856093) ^ (Math.floor(box.y) * 19349663) ^ 0x4c17,
    );

    const topInset = new Int8Array(cols);
    const botInset = new Int8Array(cols);
    const leftInset = new Int8Array(rows);
    const rightInset = new Int8Array(rows);

    for (let c = 0; c < cols; c += 1) {
      const cd = Math.min(c, cols - 1 - c);
      const step = cd === 0 ? 3 : cd === 1 ? 2 : cd === 2 ? 1 : 0;
      topInset[c] = step + (cd > 2 && rng() < 0.32 ? 1 : 0);
      botInset[c] = step + (cd > 2 && rng() < 0.32 ? 1 : 0);
    }
    for (let r = 0; r < rows; r += 1) {
      const cd = Math.min(r, rows - 1 - r);
      const step = cd === 0 ? 3 : cd === 1 ? 2 : cd === 2 ? 1 : 0;
      leftInset[r] = step + (cd > 2 && rng() < 0.32 ? 1 : 0);
      rightInset[r] = step + (cd > 2 && rng() < 0.32 ? 1 : 0);
    }

    const isInside = (c: number, r: number): boolean => {
      if (c < 0 || c >= cols || r < 0 || r >= rows) {
        return false;
      }
      return (
        r >= (topInset[c] ?? 0) &&
        r < rows - (botInset[c] ?? 0) &&
        c >= (leftInset[r] ?? 0) &&
        c < cols - (rightInset[r] ?? 0)
      );
    };

    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if (!isInside(c, r)) {
          continue;
        }
        const cx = x0 + c;
        const cy = y0 + r;
        const nTop = isInside(c, r - 1);
        const nBot = isInside(c, r + 1);
        const nLeft = isInside(c - 1, r);
        const nRight = isInside(c + 1, r);

        if (!nTop || !nBot || !nLeft || !nRight) {
          dot(
            ctx,
            cx,
            cy,
            !nTop || !nLeft ? "rgba(130, 190, 232, 0.62)" : "rgba(38, 70, 128, 0.68)",
          );
          continue;
        }
        dot(
          ctx,
          cx,
          cy,
          (c + r) % 7 === 0 ? "rgba(48, 102, 182, 0.38)" : "rgba(30, 74, 150, 0.34)",
        );
        if (!isInside(c, r - 2) || !isInside(c - 2, r)) {
          dot(ctx, cx, cy, "rgba(140, 204, 244, 0.2)");
        }
        const diag = (c + r) % 13;
        if (diag === 0 && c > 2 && c < cols - 3 && r > 2 && r < rows - 3) {
          dot(ctx, cx, cy, "rgba(196, 234, 255, 0.36)");
        }
      }
    }

    // Internal stepped ice fracture cracks
    const crackCount = Math.max(2, Math.floor((cols + rows) / 20));
    for (let k = 0; k < crackCount; k += 1) {
      let cc = 3 + Math.floor(rng() * Math.max(2, cols - 6));
      let cr = 3 + Math.floor(rng() * Math.max(2, rows - 6));
      const steps = 4 + Math.floor(rng() * 6);
      const dirX = rng() < 0.5 ? 1 : -1;
      for (let s = 0; s < steps; s += 1) {
        if (!isInside(cc, cr)) {
          break;
        }
        dot(ctx, x0 + cc, y0 + cr, "rgba(8, 16, 52, 0.55)");
        dot(ctx, x0 + cc, y0 + cr + 1, "rgba(176, 226, 252, 0.34)");
        if (s % 2 === 0) {
          cc += dirX;
        } else {
          cr += 1;
        }
      }
    }
  }
}

function drawPixelStoneFloorMosaics(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  palette: BiomePalette,
  pixelW: number,
  pixelH: number,
  scale: number,
  rng: () => number,
): void {
  const floorLeft = TEXELS_PER_TILE;
  const floorTop = Math.round(TEXELS_PER_TILE * 1.5);
  const floorRight = pixelW - TEXELS_PER_TILE;
  const floorBottom = pixelH - TEXELS_PER_TILE;

  px(ctx, floorLeft, floorTop, floorRight - floorLeft, floorBottom - floorTop, palette.floorGrout);

  if (desc.chamber === 3 && desc.kind !== "chest") {
    drawPixelMineIndustrialFloor(ctx, desc, pixelW, pixelH, rng);
    return;
  }

  const stampKey: BiomeStampKey =
    desc.kind === "chest"
      ? "chest-slate"
      : desc.kind === "boss" && (desc.chamber === 1 || desc.chamber === 2)
        ? "boss-slate"
        : desc.chamber;
  const stamps = getBiomeStamps(stampKey);
  const used = new Uint8Array(desc.cols * desc.rows);
  const markUsed = (c: number, r: number): void => {
    if (c >= 0 && c < desc.cols && r >= 0 && r < desc.rows) {
      used[r * desc.cols + c] = 1;
    }
  };
  const isUsed = (c: number, r: number): boolean =>
    c >= 0 && c < desc.cols && r >= 0 && r < desc.rows && used[r * desc.cols + c] === 1;

  for (let r = 1; r < desc.rows - 1; r += 1) {
    for (let c = 1; c < desc.cols - 1; c += 1) {
      if (isUsed(c, r)) {
        continue;
      }
      const tx = c * TEXELS_PER_TILE;
      const ty = r * TEXELS_PER_TILE;
      const roll = rng();

      // 2x2 large hero flagstones (Keep, Chest Slate, Proper & Gothic Boss Arena, ref-01 / ref-06 / ref-08)
      const heroChance = stampKey === "boss-slate" ? 0.28 : 0.22;
      if (
        stamps.floor2x2.length > 0 &&
        roll < heroChance &&
        c + 1 < desc.cols - 1 &&
        r + 1 < desc.rows - 1 &&
        !isUsed(c + 1, r) &&
        !isUsed(c, r + 1) &&
        !isUsed(c + 1, r + 1)
      ) {
        markUsed(c, r);
        markUsed(c + 1, r);
        markUsed(c, r + 1);
        markUsed(c + 1, r + 1);
        const hero = stamps.floor2x2[Math.floor(rng() * stamps.floor2x2.length)];
        if (hero) {
          ctx.drawImage(hero, tx, ty);
        }
        continue;
      }

      // Sparse 0.5x0.5 quad-cobble accents (kept subtle so floors stay calm & readable)
      if (stamps.floorQuad.length > 0 && roll > 0.89) {
        const quad = stamps.floorQuad[Math.floor(rng() * stamps.floorQuad.length)];
        if (quad) {
          ctx.drawImage(quad, tx, ty);
        }
        continue;
      }

      // Standard 16x16 biome tile stamp
      const tileStamp = stamps.floor1x1[Math.floor(rng() * stamps.floor1x1.length)];
      if (tileStamp) {
        ctx.drawImage(tileStamp, tx, ty);
      }
    }
  }

  // Organic pixel-autotiled ragged dirt wear path (Chamber 1 Keep, ref-01!)
  if (desc.chamber === 1 && (desc.kind === "combat" || desc.kind === "entry")) {
    drawOrganicPixelDirtPath(ctx, desc, palette, pixelW, pixelH);
  }

  // Chamber 4 Hollow: stepped crystalline ice patches
  if (desc.iceBoxes && desc.iceBoxes.length > 0) {
    drawPixelHollowIcePatches(ctx, desc.iceBoxes, scale);
  }
}

function drawPixelShopWoodFloor(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  rng: () => number,
): void {
  const stamps = getBiomeStamps("shop-wood");
  for (let r = 1; r < desc.rows - 1; r += 1) {
    for (let c = 1; c < desc.cols - 1; c += 1) {
      const stamp = stamps.floor1x1[Math.floor(rng() * stamps.floor1x1.length)];
      if (stamp) {
        ctx.drawImage(stamp, c * TEXELS_PER_TILE, r * TEXELS_PER_TILE);
      }
    }
  }
}

// ============================================================================
// Pixel-Art Carpets, Props, Candles, Bello Shop, Chest Dais & Setpieces
// ============================================================================

function drawPixelOrnateCarpet(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  palette: BiomePalette,
  withTassels: boolean,
  frayedEdges = false,
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  const iw = Math.round(w);
  const ih = Math.round(h);
  if (iw < 12 || ih < 12) {
    return;
  }

  // Ground shadow
  px(ctx, ix + 1, iy + 2, iw, ih, "rgba(6, 4, 8, 0.45)");

  // Gold fringe tassels on left/right edges (ref-04!)
  if (withTassels) {
    for (let ty = iy + 2; ty < iy + ih - 2; ty += 3) {
      px(ctx, ix - 2, ty, 2, 1, palette.rugTrim);
      dot(ctx, ix - 2, ty + 1, palette.rugTrimDark);
      px(ctx, ix + iw, ty, 2, 1, palette.rugTrim);
      dot(ctx, ix + iw + 1, ty + 1, palette.rugTrimDark);
    }
  }

  // Deep crimson-burgundy velvet base & woven inner brocade field (ref-04 / ref-08!)
  px(ctx, ix, iy, iw, ih, INK);
  px(ctx, ix + 1, iy + 1, iw - 2, ih - 2, palette.rugMain);
  const fieldX = ix + 7;
  const fieldY = iy + 7;
  const fieldW = iw - 14;
  const fieldH = ih - 14;
  if (fieldW > 2 && fieldH > 2) {
    px(ctx, fieldX, fieldY, fieldW, fieldH, palette.rugHi);
    drawPixelRectOutline(ctx, fieldX, fieldY, fieldW, fieldH, "rgba(18, 4, 8, 0.42)");

    // Intricate woven damask brocade lattice & scroll medallions (NOT simple repeating dots!)
    const weaveDark = "rgba(18, 4, 10, 0.34)";
    const weaveSheen = "rgba(128, 36, 52, 0.22)";
    const goldThread = "rgba(196, 148, 66, 0.16)";
    const cell = 14;
    for (let py = fieldY + 1; py < fieldY + fieldH - 1; py += 1) {
      const ly = (py - fieldY) % cell;
      const dy = Math.abs(ly - 7);
      for (let px0 = fieldX + 1; px0 < fieldX + fieldW - 1; px0 += 1) {
        const lx = (px0 - fieldX) % cell;
        const dx = Math.abs(lx - 7);
        const manhattan = dx + dy;

        // Interlocking brocade diamond trellis connecting each medallion
        if (manhattan === 7) {
          dot(ctx, px0, py, weaveDark);
        } else if (manhattan === 6 && ((lx + ly) & 1) === 0) {
          dot(ctx, px0, py, goldThread);
        } else if (manhattan === 4 || (dx === 2 && dy === 2)) {
          // Ornate inner scroll petal ring
          dot(ctx, px0, py, weaveDark);
        } else if (manhattan === 3) {
          dot(ctx, px0, py, weaveSheen);
        } else if ((dx === 0 && dy === 5) || (dx === 5 && dy === 0)) {
          // Subtle cardinal fleur-de-lis accent
          dot(ctx, px0, py, goldThread);
        } else if (dx <= 1 && dy <= 1) {
          // Hollow medallion core with delicate central thread
          dot(ctx, px0, py, dx === 0 && dy === 0 ? goldThread : weaveDark);
        } else if (dx === 6 && dy === 6) {
          // Corner scroll knot between medallions
          dot(ctx, px0, py, weaveSheen);
        }
      }
    }
    // Fine horizontal woven tapestry weft texture
    for (let wy = fieldY + 2; wy < fieldY + fieldH - 2; wy += 3) {
      px(ctx, fieldX + 1, wy, fieldW - 2, 1, "rgba(10, 3, 6, 0.1)");
    }
  }

  // Ornate antique-gold double-scroll brocade border (ref-04, ref-08!)
  drawPixelRectOutline(ctx, ix + 2, iy + 2, iw - 4, ih - 4, palette.rugTrim);
  drawPixelRectOutline(ctx, ix + 3, iy + 3, iw - 6, ih - 6, "rgba(24, 8, 12, 0.55)");
  drawPixelRectOutline(ctx, ix + 6, iy + 6, iw - 12, ih - 12, palette.rugTrimDark);
  // Repeating interlocking Greek-key / scroll fretwork inside border track (px +4..+5)
  for (let bx = ix + 5; bx < ix + iw - 5; bx += 4) {
    px(ctx, bx, iy + 4, 2, 1, palette.rugTrim);
    dot(ctx, bx + 2, iy + 5, palette.rugTrimDark);
    px(ctx, bx, iy + ih - 5, 2, 1, palette.rugTrim);
    dot(ctx, bx + 2, iy + ih - 6, palette.rugTrimDark);
  }
  for (let by = iy + 5; by < iy + ih - 5; by += 4) {
    px(ctx, ix + 4, by, 1, 2, palette.rugTrim);
    dot(ctx, ix + 5, by + 2, palette.rugTrimDark);
    px(ctx, ix + iw - 5, by, 1, 2, palette.rugTrim);
    dot(ctx, ix + iw - 6, by + 2, palette.rugTrimDark);
  }

  // Ornate corner brocade rosettes
  const corners: readonly (readonly [number, number])[] = [
    [ix + 3, iy + 3],
    [ix + iw - 7, iy + 3],
    [ix + 3, iy + ih - 7],
    [ix + iw - 7, iy + ih - 7],
  ];
  for (const [rx, ry] of corners) {
    px(ctx, rx, ry, 4, 4, palette.rugTrimDark);
    px(ctx, rx + 1, ry + 1, 2, 2, palette.rugTrim);
    dot(ctx, rx + 1, ry + 1, palette.rugMain);
  }

  // Organic worn tattered notches, missing edge stitches & uneven gold-tassel fringe along Breach rug (ref-07!)
  if (frayedEdges) {
    // Uneven frayed gold-thread fringe tufts along left & right edges
    for (let ty = iy + 4; ty < iy + ih - 4; ty += 3) {
      const hL = (ty * 7 + ix) % 5;
      if (hL !== 1) {
        const lenL = hL === 0 ? 3 : 2;
        px(ctx, ix - lenL, ty, lenL, 1, hL === 2 ? palette.rugTrimDark : palette.rugTrim);
        dot(ctx, ix - 1, ty + 1, "rgba(6, 4, 10, 0.48)");
      }
      const hR = (ty * 11 + ix + 3) % 5;
      if (hR !== 2) {
        const lenR = hR === 0 ? 3 : 2;
        px(ctx, ix + iw, ty, lenR, 1, hR === 3 ? palette.rugTrimDark : palette.rugTrim);
        dot(ctx, ix + iw, ty + 1, "rgba(6, 4, 10, 0.48)");
      }
    }
    // Uneven worn notches & ragged tears exposing underlying twilight floor flagstones
    px(ctx, ix, iy + Math.floor(ih * 0.58), 3, 6, palette.floorA);
    px(ctx, ix + 1, iy + Math.floor(ih * 0.6) + 1, 2, 3, palette.floorGrout);
    dot(ctx, ix + 3, iy + Math.floor(ih * 0.58), INK);
    dot(ctx, ix + 3, iy + Math.floor(ih * 0.58) + 5, INK);

    px(ctx, ix + Math.floor(iw * 0.66), iy + ih - 3, 7, 3, palette.floorA);
    px(ctx, ix + Math.floor(iw * 0.67), iy + ih - 2, 5, 2, palette.floorGrout);
    px(ctx, ix + Math.floor(iw * 0.22), iy + ih - 2, 5, 2, palette.floorA);

    px(ctx, ix + iw - 3, iy + Math.floor(ih * 0.25), 3, 5, palette.floorA);
    dot(ctx, ix + iw - 3, iy + Math.floor(ih * 0.25) + 2, palette.rugTrimDark);

    // Frayed worn patch along upper-left rug hem
    px(ctx, ix + Math.floor(iw * 0.14), iy, 5, 2, palette.floorA);
    dot(ctx, ix + Math.floor(iw * 0.15), iy + 2, palette.rugTrimDark);
  }
}

function drawPixelCandleCluster(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  glows: SoftGlow[],
  scale: number,
  flameColor = "#FF8C24",
  glowRgba = "rgba(255, 178, 56, 0.11)",
  _outerRgba = "rgba(255, 120, 38, 0)",
  radiusLogical = 56,
  bakePool = true,
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  // Crisp pixel-stepped warm/biome candlelight baked directly into the 16-bit buffer (zero milky fog!)
  if (bakePool) {
    const isPurple =
      flameColor === "#D946EF" || flameColor === "#A855F7" || flameColor === "#C084FC";
    const isCyan = flameColor === "#6EEEFF";
    const coreRgb: readonly [number, number, number] = isPurple
      ? [224, 146, 255]
      : isCyan
        ? [132, 238, 255]
        : [255, 198, 86];
    const midRgb: readonly [number, number, number] = isPurple
      ? [176, 86, 238]
      : isCyan
        ? [54, 198, 248]
        : [255, 142, 38];
    const outerRgb: readonly [number, number, number] = isPurple
      ? [120, 46, 180]
      : isCyan
        ? [28, 122, 206]
        : [204, 86, 20];
    applyPixelSteppedLightPool(
      ctx,
      ix,
      iy,
      14,
      11,
      coreRgb,
      midRgb,
      outerRgb,
      0.22,
      ix - 15,
      iy - 12,
      30,
      24,
    );
  }

  // Tiny tight subtle wick-core spark only (<= 0.11 alpha, NEVER a wide blurry white-yellow halo!)
  const tightR = Math.min(18, Math.max(10, Math.round(radiusLogical * 0.22)));
  glows.push({
    x: ix / scale,
    y: (iy - 2) / scale,
    innerR: 1,
    outerR: tightR,
    blend: "screen",
    stops: [
      [0, glowRgba],
      [1, "rgba(0, 0, 0, 0)"],
    ],
  });

  // Grounded contact shadow & melted wax puddle base under candles
  px(ctx, ix - 4, iy + 2, 10, 2, "rgba(6, 4, 10, 0.56)");
  px(ctx, ix - 3, iy + 1, 8, 2, "rgba(218, 206, 178, 0.36)");

  const offsets: readonly (readonly [number, number, number])[] = [
    [-2, 1, 3],
    [1, 0, 4],
    [3, 1, 3],
  ];
  for (const [ox, oy, ch] of offsets) {
    px(ctx, ix + ox - 1, iy + oy - ch, 3, ch + 1, INK);
    px(ctx, ix + ox, iy + oy - ch, 1, ch, "#EAE0C8");
    dot(ctx, ix + ox, iy + oy - ch + 1, "#CFC2A4");
    dot(ctx, ix + ox, iy + oy - ch - 1, flameColor);
    dot(ctx, ix + ox, iy + oy - ch - 2, "#FFF6C8");
  }
}

function drawPixelBarrel(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  const x = Math.round(cx) - 4;
  const y = Math.round(cy) - 5;

  px(ctx, x, y + 9, 8, 2, "rgba(6, 4, 8, 0.45)");
  // Ink outline silhouette
  px(ctx, x, y + 1, 8, 8, INK);
  px(ctx, x + 1, y, 6, 10, INK);
  // Staves
  px(ctx, x + 1, y + 1, 6, 8, "#6B4223");
  px(ctx, x + 2, y + 1, 2, 8, "#86542E");
  px(ctx, x + 5, y + 1, 2, 8, "#4D2E16");
  // Lid rim
  px(ctx, x + 2, y + 1, 4, 2, "#926036");
  px(ctx, x + 3, y + 2, 2, 1, "#3E2412");
  // Twin iron hoops
  px(ctx, x + 1, y + 3, 6, 1, "#383E4A");
  px(ctx, x + 1, y + 7, 6, 1, "#383E4A");
  px(ctx, x + 2, y + 3, 2, 1, "#828CA0");
  px(ctx, x + 2, y + 7, 2, 1, "#828CA0");
}

function drawPixelCrate(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  const sz = Math.max(6, Math.round(size));

  px(ctx, ix + 1, iy + 2, sz, sz, "rgba(6, 4, 8, 0.45)");
  px(ctx, ix - 1, iy - 1, sz + 2, sz + 2, INK);
  px(ctx, ix, iy, sz, sz, "#7A4C24");
  px(ctx, ix + 1, iy + 1, sz - 2, sz - 2, "#593518");
  // Diagonal brace
  drawPixelLine(ctx, ix + 1, iy + sz - 2, ix + sz - 2, iy + 1, "#8F5C2E");
  drawPixelLine(ctx, ix + 2, iy + sz - 2, ix + sz - 2, iy + 2, "#6C421F");
  // Top rim highlight + corner nails
  px(ctx, ix, iy, sz, 1, "#A87240");
  dot(ctx, ix + 1, iy + 1, "#24140B");
  dot(ctx, ix + sz - 2, iy + 1, "#24140B");
  dot(ctx, ix + 1, iy + sz - 2, "#24140B");
  dot(ctx, ix + sz - 2, iy + sz - 2, "#24140B");
}

function drawPixelBrassLantern(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  glows: SoftGlow[],
  scale: number,
  bakePool = true,
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (bakePool) {
    applyPixelSteppedLightPool(
      ctx,
      ix,
      iy,
      16,
      13,
      [255, 202, 88],
      [255, 142, 34],
      [204, 84, 18],
      0.24,
      ix - 17,
      iy - 14,
      34,
      28,
    );
  }
  // Tiny subtle warm wick-core spark only (pixel-stepped pool carries the floor illumination!)
  glows.push({
    x: ix / scale,
    y: iy / scale,
    innerR: 1,
    outerR: 16,
    blend: "screen",
    stops: [
      [0, "rgba(255, 184, 62, 0.12)"],
      [1, "rgba(255, 110, 20, 0)"],
    ],
  });

  px(ctx, ix - 2, iy + 3, 5, 2, "rgba(6, 4, 10, 0.52)");
  px(ctx, ix - 2, iy - 3, 5, 6, INK);
  px(ctx, ix - 1, iy - 2, 3, 1, "#9C7A3C");
  px(ctx, ix - 1, iy + 2, 3, 1, "#9C7A3C");
  px(ctx, ix - 1, iy - 1, 3, 3, "#FFB838");
  dot(ctx, ix, iy, "#FFF8C0");
}

function drawPixelCandlelitMapTable(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  glows: SoftGlow[],
  scale: number,
): void {
  const ix = Math.round(cx);
  const iy = Math.round(cy);
  const r = 16;

  // Deep oak pedestal drop shadow grounding the round map table firmly onto the planks (ref-04!)
  drawPixelEllipse(ctx, ix + 1, iy + 4, r + 3, r, "rgba(6, 4, 8, 0.72)");
  drawPixelEllipse(ctx, ix + 1, iy + 3, r + 2, r - 1, "rgba(4, 3, 8, 0.68)");

  // Ornate beveled round stone/oak table with crisp 3/4 rim thickness & plank grain
  drawPixelDisc(ctx, ix, iy + 2, r + 1, INK);
  drawPixelDisc(ctx, ix, iy + 1, r + 1, INK);
  drawPixelDisc(ctx, ix, iy + 1, r, "#2C1D11"); // deep underside 3/4 skirt
  drawPixelDisc(ctx, ix, iy, r, "#3F2B1A"); // underside rim thickness
  drawPixelDisc(ctx, ix, iy - 1, r, "#62533B"); // outer carved bevel lip
  drawPixelDisc(ctx, ix, iy - 1, r - 1, "#7B6B4F"); // top edge catchlight
  drawPixelDisc(ctx, ix, iy - 1, r - 2, "#65573F"); // tabletop main surface
  drawPixelDisc(ctx, ix, iy - 1, r - 3, "#594C36"); // recessed center texture

  // Subtle horizontal oak plank seams & brass edge studs
  for (let py = iy - r + 5; py < iy + r - 5; py += 4) {
    const dy = py - (iy - 1);
    const span = Math.floor(Math.sqrt(Math.max(0, (r - 3) * (r - 3) - dy * dy)));
    if (span > 4) {
      px(ctx, ix - span + 1, py, span * 2 - 2, 1, "rgba(32, 16, 6, 0.36)");
      px(ctx, ix - span + 2, py + 1, span * 2 - 4, 1, "rgba(255, 206, 138, 0.08)");
    }
  }
  const studAngles = [
    0,
    Math.PI * 0.25,
    Math.PI * 0.5,
    Math.PI * 0.75,
    Math.PI,
    -Math.PI * 0.75,
    -Math.PI * 0.5,
    -Math.PI * 0.25,
  ];
  for (const ang of studAngles) {
    const sx = Math.round(ix + Math.cos(ang) * (r - 1.5));
    const sy = Math.round(iy - 1 + Math.sin(ang) * (r - 1.5));
    dot(ctx, sx, sy, "#C89844");
  }

  // Unrolled inked dungeon parchment map with ragged corners & turned wooden scroll rods
  const mx = ix - 10;
  const my = iy - 8;
  const mw = 20;
  const mh = 15;
  px(ctx, mx + 1, my + 1, mw, mh, "rgba(18, 10, 4, 0.45)");
  px(ctx, mx - 1, my - 1, mw + 2, mh + 2, INK);
  px(ctx, mx, my, mw, mh, "#CBB684");
  px(ctx, mx + 1, my + 1, mw - 2, mh - 2, "#D8C696");
  // Aged parchment shading & fold crease
  px(ctx, mx, my + mh - 2, mw, 2, "#A99262");
  px(ctx, mx + Math.floor(mw * 0.5), my + 1, 1, mh - 2, "rgba(110, 82, 46, 0.28)");
  // Chipped/ragged parchment corners
  dot(ctx, mx + mw - 1, my, "#5C3A1E");
  dot(ctx, mx, my + mh - 1, "#5C3A1E");
  // Turned wooden scroll spindles with brass finials
  px(ctx, mx - 1, my - 1, 2, mh + 2, "#4C2C14");
  px(ctx, mx + mw - 1, my - 1, 2, mh + 2, "#4C2C14");
  dot(ctx, mx - 1, my - 1, "#D4A43C");
  dot(ctx, mx - 1, my + mh, "#D4A43C");
  dot(ctx, mx + mw, my - 1, "#D4A43C");
  dot(ctx, mx + mw, my + mh, "#D4A43C");

  // Fine inked dungeon room & corridor blueprint on parchment
  const inkSepia = "#5A4126";
  // Interconnected dungeon chambers
  drawPixelRectOutline(ctx, mx + 3, my + 3, 5, 4, inkSepia);
  px(ctx, mx + 4, my + 4, 3, 2, "#B7A070");
  drawPixelRectOutline(ctx, mx + 11, my + 2, 5, 5, inkSepia);
  px(ctx, mx + 12, my + 3, 3, 3, "#B7A070");
  drawPixelRectOutline(ctx, mx + 8, my + 9, 6, 4, inkSepia);
  px(ctx, mx + 9, my + 10, 4, 2, "#B7A070");
  // Corridors & dotted scout route
  px(ctx, mx + 8, my + 4, 3, 1, inkSepia);
  px(ctx, mx + 13, my + 7, 1, 2, inkSepia);
  px(ctx, mx + 5, my + 7, 1, 3, inkSepia);
  px(ctx, mx + 6, my + 10, 2, 1, inkSepia);
  // Subtle blue-ink river & tiny compass rose in SW corner of parchment
  dot(ctx, mx + 3, my + 11, "#3E628C");
  dot(ctx, mx + 4, my + 12, "#3E628C");
  dot(ctx, mx + 5, my + 12, "#3E628C");
  dot(ctx, mx + 3, my + 10, inkSepia);
  dot(ctx, mx + 2, my + 11, inkSepia);
  dot(ctx, mx + 4, my + 11, inkSepia);
  // Red wax-pin markers on target rooms
  dot(ctx, mx + 13, my + 4, "#C82E32");
  dot(ctx, mx + 14, my + 4, "#F06060");
  dot(ctx, mx + 5, my + 4, "#C82E32");

  // Melted wax drips & tiny stub candles perched directly on the oak rim
  px(ctx, ix - 12, iy + 6, 3, 2, "#DED2B0");
  dot(ctx, ix - 11, iy + 5, "#FF9828");
  dot(ctx, ix - 11, iy + 4, "#FFF5B8");
  px(ctx, ix + 10, iy - 10, 3, 2, "#DED2B0");
  dot(ctx, ix + 11, iy - 11, "#FF9828");
  dot(ctx, ix + 11, iy - 12, "#FFF5B8");

  // 4 warm candle clusters around map table (ref-04!)
  drawPixelCandleCluster(ctx, ix, iy - r - 3, glows, scale);
  drawPixelCandleCluster(ctx, ix + r + 4, iy, glows, scale);
  drawPixelCandleCluster(ctx, ix, iy + r + 4, glows, scale);
  drawPixelCandleCluster(ctx, ix - r - 4, iy, glows, scale);
}

function drawPixelShelfBottle(
  ctx: CanvasRenderingContext2D,
  x: number,
  bottomY: number,
  bodyW: number,
  bodyH: number,
  liquidColor: string,
  shadeColor: string,
): void {
  const bx = Math.round(x);
  const by = Math.round(bottomY - bodyH);
  const neckX = bx + Math.floor((bodyW - 1) * 0.5);
  // Dark pixel silhouette outline
  px(ctx, bx - 1, by, bodyW + 2, bodyH + 1, INK);
  px(ctx, neckX - 1, by - 2, 3, 3, INK);
  // Cork stopper & narrow glass neck
  dot(ctx, neckX, by - 2, "#B88B54");
  dot(ctx, neckX, by - 1, "#D8E8F4");
  // Glass body + shaded lower half + crisp 1px white specular highlight
  px(ctx, bx, by, bodyW, bodyH, liquidColor);
  if (bodyH >= 3) {
    px(ctx, bx, by + bodyH - 1, bodyW, 1, shadeColor);
    px(ctx, bx + bodyW - 1, by + 1, 1, bodyH - 1, shadeColor);
  }
  dot(ctx, bx, by, "rgba(255, 255, 255, 0.72)");
}

function drawPixelShelfScroll(ctx: CanvasRenderingContext2D, x: number, bottomY: number): void {
  const sx = Math.round(x);
  const sy = Math.round(bottomY - 3);
  px(ctx, sx - 1, sy - 1, 9, 5, INK);
  px(ctx, sx, sy, 7, 3, "#DCCB9E");
  px(ctx, sx, sy, 7, 1, "#F0E4C0");
  px(ctx, sx, sy + 2, 7, 1, "#9E8A5E");
  // Spiral roll ends + crimson ribbon tie
  dot(ctx, sx, sy + 1, "#7A643E");
  dot(ctx, sx + 6, sy + 1, "#7A643E");
  px(ctx, sx + 3, sy, 1, 3, "#B82834");
  dot(ctx, sx + 3, sy + 2, "#7C1822");
}

function drawPixelShelfAmmoTin(
  ctx: CanvasRenderingContext2D,
  x: number,
  bottomY: number,
  w: number,
  h: number,
  base: string,
  trim: string,
): void {
  const tx = Math.round(x);
  const ty = Math.round(bottomY - h);
  px(ctx, tx - 1, ty - 1, w + 2, h + 2, INK);
  px(ctx, tx, ty, w, h, base);
  px(ctx, tx, ty, w, 1, trim);
  px(ctx, tx, ty + h - 1, w, 1, "rgba(0, 0, 0, 0.35)");
  // Center brass latch clasp
  dot(ctx, tx + Math.floor(w * 0.5), ty + 1, "#E8BA42");
  if (w >= 6 && h >= 4) {
    px(ctx, tx + 1, ty + 2, w - 2, 1, "rgba(255, 232, 168, 0.24)");
  }
}

function drawPixelShelfBookStack(
  ctx: CanvasRenderingContext2D,
  x: number,
  bottomY: number,
  colors: readonly string[],
): void {
  let cursor = Math.round(x);
  for (let i = 0; i < colors.length; i += 1) {
    const col = colors[i] ?? "#7C2430";
    const bh = i % 2 === 0 ? 5 : 4;
    const by = Math.round(bottomY - bh);
    px(ctx, cursor - 1, by - 1, 4, bh + 2, INK);
    px(ctx, cursor, by, 2, bh, col);
    dot(ctx, cursor, by + 1, "#E6D8B4"); // gold/parchment spine band
    dot(ctx, cursor + 1, by + bh - 1, "rgba(0, 0, 0, 0.32)");
    cursor += 3;
  }
}

function drawPixelStockedShopShelf(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  variant: "left" | "right",
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  const iw = Math.round(w);
  const ih = Math.round(h);

  // Deep grounded wall & floor shadow + dark carved oak bookcase frame
  drawDitheredAO(ctx, ix - 1, iy + ih, iw + 2, 5, "south");
  px(ctx, ix + 1, iy + ih, iw, 2, "rgba(4, 3, 8, 0.72)");
  px(ctx, ix - 1, iy - 1, iw + 2, ih + 2, INK);
  px(ctx, ix, iy, iw, ih, "#4F2D15");
  px(ctx, ix, iy, iw, 2, "#7A4A24");
  px(ctx, ix + 1, iy, iw - 2, 1, "#9B6234");
  px(ctx, ix, iy + ih - 1, iw, 1, "#2E190B");
  // Brass corner pegs
  dot(ctx, ix + 1, iy + 1, "#C89A3E");
  dot(ctx, ix + iw - 2, iy + 1, "#C89A3E");

  const bayH = Math.floor((ih - 5) * 0.5);
  const bay1Y = iy + 2;
  const bay2Y = iy + 3 + bayH;
  const bay1Bot = bay1Y + bayH;
  const bay2Bot = bay2Y + bayH;

  // Deep shadowy recessed wood backboards with subtle vertical plank seams
  px(ctx, ix + 2, bay1Y, iw - 4, bayH, "#1A0E07");
  px(ctx, ix + 2, bay2Y, iw - 4, bayH, "#1A0E07");
  for (let px0 = ix + 6; px0 < ix + iw - 3; px0 += 6) {
    px(ctx, px0, bay1Y, 1, bayH, "#24140B");
    px(ctx, px0, bay2Y, 1, bayH, "#24140B");
  }
  // Under-plank recessed shadow strips + middle shelf lip
  px(ctx, ix + 2, bay1Y, iw - 4, 1, "rgba(0, 0, 0, 0.55)");
  px(ctx, ix + 2, bay2Y, iw - 4, 1, "rgba(0, 0, 0, 0.55)");
  px(ctx, ix + 1, bay1Bot, iw - 2, 1, "#825029");

  // Top-of-shelf curios (green bullet-helm bust, spellbook, tiny orange shop cat ref-04!)
  if (variant === "left") {
    px(ctx, ix + 4, iy - 5, 6, 5, INK);
    px(ctx, ix + 5, iy - 4, 4, 3, "#4F6A4A");
    px(ctx, ix + 5, iy - 4, 4, 1, "#79986E");
    dot(ctx, ix + 6, iy - 2, "#D4A438");
    dot(ctx, ix + 8, iy - 2, "#D4A438");
    // Slate spellbook with gold clasp
    px(ctx, ix + 17, iy - 4, 7, 4, INK);
    px(ctx, ix + 18, iy - 3, 5, 2, "#4F627C");
    px(ctx, ix + 18, iy - 2, 5, 1, "#E4DEC8");
    dot(ctx, ix + 20, iy - 3, "#D8A63C");
    // Tiny orange shop cat figurine
    px(ctx, ix + iw - 11, iy - 5, 6, 5, INK);
    px(ctx, ix + iw - 10, iy - 4, 4, 3, "#DF8434");
    dot(ctx, ix + iw - 10, iy - 5, "#DF8434");
    dot(ctx, ix + iw - 7, iy - 5, "#DF8434");
    dot(ctx, ix + iw - 9, iy - 3, "#161010");
    dot(ctx, ix + iw - 8, iy - 3, "#161010");
  } else {
    // Olive ammo box, brass chalice, and glowing blue tonic flask
    drawPixelShelfAmmoTin(ctx, ix + 5, iy, 7, 3, "#3E6440", "#688C62");
    px(ctx, ix + 21, iy - 4, 5, 4, INK);
    px(ctx, ix + 22, iy - 3, 3, 2, "#D4A036");
    dot(ctx, ix + 23, iy - 1, "#9E7022");
    drawPixelShelfBottle(ctx, ix + iw - 10, iy, 3, 3, "#3894E8", "#1D4E8C");
  }

  // Hand-crafted 16-bit shelf silhouettes (potion bottles w/ corks, rolled scrolls, ammo tins, books!)
  if (variant === "left") {
    // Upper bay: ruby flask, sapphire vial, emerald potion, rolled parchment scroll, leather books
    drawPixelShelfBottle(ctx, ix + 4, bay1Bot, 3, 4, "#C82834", "#7C141E");
    drawPixelShelfBottle(ctx, ix + 9, bay1Bot, 2, 3, "#3686DC", "#1D4B8A");
    drawPixelShelfBottle(ctx, ix + 13, bay1Bot, 3, 4, "#2EA654", "#186232");
    drawPixelShelfScroll(ctx, ix + 19, bay1Bot);
    drawPixelShelfBookStack(ctx, ix + 29, bay1Bot, ["#8A2B36", "#3E547A", "#6A4E2A"]);
    if (iw >= 46) {
      drawPixelShelfBottle(ctx, ix + 40, bay1Bot, 3, 3, "#9C4CD8", "#5A2484");
    }

    // Lower bay: brass ammo tin, olive crate tin, rolled scroll, apothecary jars, copper casings
    drawPixelShelfAmmoTin(ctx, ix + 4, bay2Bot, 7, 4, "#A67C2E", "#DFB24C");
    drawPixelShelfAmmoTin(ctx, ix + 13, bay2Bot, 7, 4, "#405B45", "#68886E");
    drawPixelShelfScroll(ctx, ix + 23, bay2Bot);
    drawPixelShelfBookStack(ctx, ix + 33, bay2Bot, ["#74262E", "#4D3B2C", "#345C4E"]);
  } else {
    // Upper bay: book stack, amber & violet potions, brass ammo tin, scroll
    drawPixelShelfBookStack(ctx, ix + 4, bay1Bot, ["#6E242E", "#465A7C", "#886634"]);
    drawPixelShelfBottle(ctx, ix + 16, bay1Bot, 3, 4, "#E29824", "#8E5810");
    drawPixelShelfBottle(ctx, ix + 21, bay1Bot, 3, 3, "#3CAAD8", "#1E5C82");
    drawPixelShelfScroll(ctx, ix + 27, bay1Bot);
    if (iw >= 44) {
      drawPixelShelfBottle(ctx, ix + 37, bay1Bot, 3, 4, "#B83442", "#6A1822");
    }

    // Lower bay: olive ammo box, tall elixir flasks, brass tin, leather tomes
    drawPixelShelfAmmoTin(ctx, ix + 4, bay2Bot, 7, 4, "#405B45", "#68886E");
    drawPixelShelfScroll(ctx, ix + 14, bay2Bot);
    drawPixelShelfAmmoTin(ctx, ix + 24, bay2Bot, 7, 4, "#9A6E2A", "#D4A446");
    drawPixelShelfBottle(ctx, ix + 34, bay2Bot, 3, 4, "#36A456", "#1A5E30");
    if (iw >= 46) {
      drawPixelShelfBottle(ctx, ix + 39, bay2Bot, 3, 3, "#8C48C8", "#4E2278");
    }
  }
}

function drawPixelBelloShopDecor(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  palette: BiomePalette,
  pixelW: number,
  pixelH: number,
  scale: number,
  glows: SoftGlow[],
): void {
  const tile = desc.tileSize;
  const centerX = pixelW * 0.5;

  // 1. Centered burgundy-gold tasseled rug under shop items (ref-04)
  const rugW = Math.round(10.6 * TEXELS_PER_TILE);
  const rugH = Math.round(3.8 * TEXELS_PER_TILE);
  const rugX = Math.round(centerX - rugW * 0.5);
  const rugY = Math.round(6.8 * TEXELS_PER_TILE);
  drawPixelOrnateCarpet(ctx, rugX, rugY, rugW, rugH, palette, true);

  // 2. Behind-counter checkered slate tile floor nook (ref-04)
  const counterBox = desc.shopCounterBox ?? {
    x: desc.cols * tile * 0.5 - tile * 3.5,
    y: tile * 3.3,
    w: tile * 7.0,
    h: tile * 1.1,
  };
  const cx0 = Math.round(counterBox.x * scale);
  const cy0 = Math.round(counterBox.y * scale);
  const cw = Math.round(counterBox.w * scale);
  const ch = Math.round(counterBox.h * scale);

  const armW = 13;
  const nookX = cx0 + 1;
  const nookY = Math.round(1.5 * TEXELS_PER_TILE);
  const nookW = cw - armW;
  const nookH = cy0 - nookY;

  px(ctx, nookX, nookY, nookW, nookH, "#140F0E");
  const cellSz = 6;
  const nookCols = Math.ceil(nookW / cellSz);
  const nookRows = Math.ceil(nookH / cellSz);
  for (let r = 0; r < nookRows; r += 1) {
    for (let c = 0; c < nookCols; c += 1) {
      const tx = nookX + c * cellSz + 1;
      const ty = nookY + r * cellSz + 1;
      const tw = Math.min(nookX + nookW - 1, tx + cellSz - 1) - tx;
      const th = Math.min(nookY + nookH - 1, ty + cellSz - 1) - ty;
      if (tw <= 0 || th <= 0) {
        continue;
      }
      const hash = (r * 7 + c * 13) % 5;
      const base = hash === 0 ? "#352923" : hash === 1 || hash === 3 ? "#2B211D" : "#221A17";
      px(ctx, tx, ty, tw, th, base);
      px(ctx, tx, ty, tw, 1, "rgba(255, 224, 180, 0.08)");
      px(ctx, tx, ty + th - 1, tw, 1, "rgba(0, 0, 0, 0.28)");
    }
  }
  drawPixelRectOutline(ctx, nookX, nookY, nookW, nookH, "#4A2C16");

  // Behind-counter shopkeeper clutter flanking Bello
  drawPixelCrate(ctx, cx0 + 5, cy0 - 14, 10);
  // Sack of casings
  drawPixelDisc(ctx, cx0 + 19, cy0 - 6, 4, INK);
  drawPixelDisc(ctx, cx0 + 19, cy0 - 6, 3, "#C8A464");
  px(ctx, cx0 + 18, cy0 - 9, 3, 1, "#8A6836");
  dot(ctx, cx0 + 22, cy0 - 4, "#F4B41B");
  dot(ctx, cx0 + 24, cy0 - 5, "#F4B41B");

  // Weapon-barrel tucked inside the L-nook
  const barrelX = cx0 + cw - armW - 7;
  drawPixelBarrel(ctx, barrelX, cy0 - 7);
  px(ctx, barrelX - 3, cy0 - 14, 2, 6, INK);
  px(ctx, barrelX, cy0 - 15, 2, 7, INK);
  px(ctx, barrelX + 2, cy0 - 13, 2, 5, INK);
  px(ctx, barrelX - 2, cy0 - 14, 1, 5, "#8895AA");
  px(ctx, barrelX + 1, cy0 - 15, 1, 6, "#8895AA");
  px(ctx, barrelX + 3, cy0 - 13, 1, 4, "#B87234");
  drawPixelBrassLantern(ctx, barrelX - 10, cy0 - 6, glows, scale);

  // 3. Round candlelit Gungeon map table to the right of the L-counter (ref-04!)
  drawPixelCandlelitMapTable(
    ctx,
    pixelW - Math.round(4.3 * TEXELS_PER_TILE),
    Math.round(4.1 * TEXELS_PER_TILE),
    glows,
    scale,
  );

  // 4. Flanking barrel rows, crates & corner lanterns
  drawPixelBarrel(ctx, cx0 - 7, Math.round(1.85 * TEXELS_PER_TILE));
  drawPixelBarrel(ctx, cx0 + cw + 9, Math.round(1.85 * TEXELS_PER_TILE));
  drawPixelBarrel(ctx, cx0 + cw + 18, Math.round(1.85 * TEXELS_PER_TILE));

  drawPixelBarrel(
    ctx,
    pixelW - Math.round(2.55 * TEXELS_PER_TILE),
    Math.round(1.85 * TEXELS_PER_TILE),
  );
  drawPixelBarrel(
    ctx,
    pixelW - Math.round(1.95 * TEXELS_PER_TILE),
    Math.round(1.85 * TEXELS_PER_TILE),
  );
  drawPixelBarrel(
    ctx,
    pixelW - Math.round(1.38 * TEXELS_PER_TILE),
    Math.round(1.85 * TEXELS_PER_TILE),
  );
  drawPixelBrassLantern(
    ctx,
    pixelW - Math.round(1.45 * TEXELS_PER_TILE),
    Math.round(2.55 * TEXELS_PER_TILE),
    glows,
    scale,
  );

  drawPixelBarrel(
    ctx,
    pixelW - Math.round(1.36 * TEXELS_PER_TILE),
    Math.round(4.55 * TEXELS_PER_TILE),
  );
  drawPixelBarrel(
    ctx,
    pixelW - Math.round(1.36 * TEXELS_PER_TILE),
    Math.round(5.25 * TEXELS_PER_TILE),
  );
  drawPixelBarrel(
    ctx,
    pixelW - Math.round(1.36 * TEXELS_PER_TILE),
    Math.round(9.55 * TEXELS_PER_TILE),
  );
  drawPixelBarrel(
    ctx,
    pixelW - Math.round(1.36 * TEXELS_PER_TILE),
    Math.round(10.25 * TEXELS_PER_TILE),
  );
  drawPixelBarrel(
    ctx,
    pixelW - Math.round(1.36 * TEXELS_PER_TILE),
    Math.round(10.95 * TEXELS_PER_TILE),
  );

  drawPixelCrate(ctx, TEXELS_PER_TILE + 2, Math.round(4.55 * TEXELS_PER_TILE), 9);
  drawPixelCrate(ctx, TEXELS_PER_TILE + 2, Math.round(5.2 * TEXELS_PER_TILE), 9);
  drawPixelCrate(ctx, TEXELS_PER_TILE + 2, pixelH - Math.round(2.75 * TEXELS_PER_TILE), 10);
  drawPixelCrate(ctx, TEXELS_PER_TILE + 2, pixelH - Math.round(1.95 * TEXELS_PER_TILE), 10);
  drawPixelBrassLantern(
    ctx,
    TEXELS_PER_TILE + 6,
    pixelH - Math.round(2.95 * TEXELS_PER_TILE),
    glows,
    scale,
  );

  // 5. Authentic L-Shaped Pixel-Textured Timber & Stone Counter with Iron Brackets & Pleated Cloth Runners (ref-04!)
  const armX = cx0 + cw - armW;
  const armY = Math.round(1.6 * TEXELS_PER_TILE);
  const armH = cy0 - armY + 3;
  const apronH = 7;

  // Deep grounded contact AO shadow around entire L-counter (creates rich dark-vs-light contrast!)
  drawDitheredAO(ctx, armX + armW, armY + 1, 5, armH + ch - 2, "east");
  drawDitheredAO(ctx, cx0 - 1, cy0 + ch + 2, cw + 3, 7, "south");
  px(ctx, cx0, cy0 + ch + 2, cw + 1, 2, "rgba(4, 3, 8, 0.78)");
  px(ctx, armX + armW, armY + 1, 2, armH + ch - 2, "rgba(4, 3, 8, 0.68)");

  // --- Vertical L-arm (right side of counter) ---
  px(ctx, armX - 1, armY - 1, armW + 2, armH + 1, INK);
  px(ctx, armX, armY, armW, armH, "#6D5E44");
  px(ctx, armX + 1, armY + 1, armW - 2, 2, "#9B8C68"); // crisp north bevel
  px(ctx, armX + 1, armY + 1, 1, armH - 2, "#877758"); // west catchlight rim
  px(ctx, armX + armW - 2, armY + 1, 1, armH - 2, "#463B2A"); // east depth bevel
  // Pixel wood-plank grain along vertical L-arm surface
  for (let py = armY + 4; py < armY + armH - 3; py += 4) {
    px(ctx, armX + 2, py, armW - 4, 1, "#5B4D36");
    if (py + 1 < armY + armH - 3) {
      px(ctx, armX + 3, py + 1, armW - 6, 1, "#7B6B4F");
    }
  }
  // Forged iron corner bracket on north end of L-arm
  px(ctx, armX, armY, 4, 3, "#323746");
  px(ctx, armX + armW - 4, armY, 4, 3, "#323746");
  dot(ctx, armX + 1, armY + 1, "#8A96B0");
  dot(ctx, armX + armW - 2, armY + 1, "#8A96B0");
  dot(ctx, armX + 2, armY + 2, "#D4A438");

  // Pleated slate-blue cloth runner draped across vertical L-arm (ref-04!)
  const armClothY = armY + 6;
  const armClothH = Math.max(10, armH - 11);
  px(ctx, armX, armClothY - 1, armW + 1, armClothH + 2, INK);
  px(ctx, armX + 1, armClothY, armW - 1, armClothH, "#5C6896");
  px(ctx, armX + 1, armClothY, armW - 2, 1, "#909CD2"); // north crisp fold catchlight
  px(ctx, armX + 1, armClothY + armClothH - 1, armW - 1, 1, "#353D60"); // south shaded edge
  // Woven horizontal cloth pleats & subtle stitching
  for (let fy = armClothY + 2; fy < armClothY + armClothH - 1; fy += 3) {
    px(ctx, armX + 2, fy, armW - 4, 1, "#7C88BC");
    if (fy + 1 < armClothY + armClothH - 1) {
      px(ctx, armX + 2, fy + 1, armW - 3, 1, "#444D76");
    }
  }
  // Overhanging east cloth edge drape with scalloped frayed hem
  px(ctx, armX + armW - 2, armClothY, 2, armClothH, "#3B4368");
  for (let fy = armClothY + 1; fy < armClothY + armClothH - 1; fy += 2) {
    dot(ctx, armX + armW - 1, fy, "#8E9AD0");
    dot(ctx, armX + armW, fy, INK);
  }

  // --- Horizontal main counter top & 3/4 beveled timber front paneling ---
  const topH = Math.max(8, ch - apronH + 2);
  const frontY = cy0 + topH;

  // Outer `#0E0C12` 3/4 silhouette outline around entire horizontal counter + apron
  px(ctx, cx0 - 1, cy0 - 1, cw + 2, topH + apronH + 2, INK);

  // Counter top: pixel-textured wood-plank / chiseled olive-oak surface (no flat gradient!)
  px(ctx, cx0, cy0, cw, topH, "#6F5F44");
  px(ctx, cx0 + 1, cy0, cw - 2, 1, "#A89872"); // top north highlight bevel
  px(ctx, cx0 + 1, cy0 + 1, cw - 2, 1, "#8C7B5A");
  px(ctx, cx0, cy0 + 1, 1, topH - 2, "#877656");
  px(ctx, cx0 + cw - 1, cy0 + 1, 1, topH - 2, "#463B2A");
  // Plank seams & subtle grain variation across tabletop
  for (let ty = cy0 + 3; ty < cy0 + topH - 2; ty += 3) {
    px(ctx, cx0 + 1, ty, cw - 2, 1, "#584A34");
    px(ctx, cx0 + 2, ty + 1, cw - 4, 1, "#7D6C4E");
  }
  for (let bx = cx0 + 14; bx < cx0 + cw - 10; bx += 22) {
    px(ctx, bx, cy0 + 2, 1, Math.max(2, topH - 4), "#4E412C");
    dot(ctx, bx + 1, cy0 + 3, "#8E7E5C");
  }
  // Crisp counter-top front overhang lip & dark shadow line above front paneling
  px(ctx, cx0, frontY - 2, cw, 1, "#8A7A5A");
  px(ctx, cx0, frontY - 1, cw, 1, "#3A2F1F");
  px(ctx, cx0, frontY, cw, 1, INK);

  // 3/4 Beveled dark walnut timber front paneling below overhang
  px(ctx, cx0, frontY + 1, cw, apronH - 1, "#3B2414");
  px(ctx, cx0 + 1, frontY + 1, cw - 2, 1, "#5A381F"); // top rail bevel
  px(ctx, cx0 + 1, frontY + apronH - 1, cw - 2, 1, "#20120A"); // bottom kick-plate shadow
  // Recessed carved wood panels & vertical timber stiles
  const panelStep = 14;
  for (let px0 = cx0 + 4; px0 < cx0 + cw - 8; px0 += panelStep) {
    const pw = Math.min(panelStep - 3, cx0 + cw - 5 - px0);
    if (pw >= 5) {
      px(ctx, px0, frontY + 2, pw, apronH - 3, "#1E1109");
      px(ctx, px0 + 1, frontY + 3, pw - 2, Math.max(1, apronH - 5), "#2D1A0E");
      px(ctx, px0 + 1, frontY + apronH - 2, pw - 2, 1, "#4E311B"); // recessed bottom catchlight
    }
  }
  // Forged iron corner brackets + brass rivets reinforcing counter corners
  const cornerBrackets: readonly (readonly [number, number])[] = [
    [cx0, cy0],
    [cx0 + cw - 4, cy0],
    [cx0, frontY + 1],
    [cx0 + cw - 4, frontY + 1],
  ];
  for (const [bx, by] of cornerBrackets) {
    px(ctx, bx, by, 4, 3, "#2E3342");
    px(ctx, bx, by, 4, 1, "#5A647E");
    dot(ctx, bx + 1, by + 1, "#D4A438");
    dot(ctx, bx + 2, by + 1, "#8C98B4");
  }
  // Seamlessly join the vertical L-arm into the horizontal counter corner
  px(ctx, armX + 1, cy0 - 1, armW - 2, 2, "#7C6B4E");
  px(ctx, armX + 1, cy0, armW - 2, 1, "#9B8C68");

  // Two pixel-shaded pleated slate-blue cloth runners with woven vertical folds & frayed tasseled bottom hem (ref-04!)
  const clothW = Math.round((cw - armW) * 0.35);
  const clothPositions = [cx0 + 6, cx0 + cw - armW - clothW - 5];
  for (const rcx of clothPositions) {
    const drapeTopY = cy0;
    const drapeBotY = frontY + apronH - 1;
    const totalH = drapeBotY - drapeTopY + 1;

    // Cast shadow beneath cloth drape on front timber apron
    px(ctx, rcx - 1, frontY + 1, clothW + 2, apronH, "rgba(6, 4, 10, 0.52)");
    // Crisp dark `#0E0C12` cloth border framing left, right & top edges
    px(ctx, rcx - 1, drapeTopY, 1, totalH, INK);
    px(ctx, rcx + clothW, drapeTopY, 1, totalH, INK);
    px(ctx, rcx, drapeTopY, clothW, 1, INK);

    // Cloth top surface resting on counter top (woven blue linen w/ edge piping)
    px(ctx, rcx, drapeTopY + 1, clothW, topH - 1, "#626E9E");
    px(ctx, rcx + 1, drapeTopY + 1, clothW - 2, 1, "#929FD4"); // north fold edge highlight
    px(ctx, rcx + 1, drapeTopY + 2, clothW - 2, 1, "#7B87BC");
    // Subtle woven horizontal thread rib & side trim stripes on top cloth
    px(ctx, rcx + 1, drapeTopY + 1, 1, topH - 1, "#454F78");
    px(ctx, rcx + clothW - 2, drapeTopY + 1, 1, topH - 1, "#454F78");
    px(ctx, rcx + 2, drapeTopY + Math.floor(topH * 0.55), clothW - 4, 1, "#7480B4");
    // Crisp sunlit crest where cloth bends 90 degrees over the front counter edge!
    px(ctx, rcx, frontY - 1, clothW, 1, "#A0ACD8");
    px(ctx, rcx, frontY, clothW, 1, "#505A86");

    // 3/4 Front overhanging pleated drape with alternating ridge highlights & deep fold shadows
    const overhangH = apronH - 1;
    for (let dx = 0; dx < clothW; dx += 1) {
      const fx = rcx + dx;
      const pleat = dx % 5;
      let foldCol: string;
      if (dx === 0 || dx === clothW - 1) {
        foldCol = "#333A5C";
      } else if (pleat === 1) {
        foldCol = "#8390C4"; // sunlit pleat ridge
      } else if (pleat === 2) {
        foldCol = "#626E9E"; // mid cloth
      } else if (pleat === 3) {
        foldCol = "#454E78"; // shaded slope
      } else if (pleat === 4) {
        foldCol = "#2A304E"; // deep vertical pleat crease!
      } else {
        foldCol = "#55608E";
      }
      const hemDrop = pleat === 1 || pleat === 2 ? 1 : 0;
      px(ctx, fx, frontY + 1, 1, overhangH - 1 + hemDrop, foldCol);
      // Decorative woven pale-lavender trim band just above frayed hem
      if (overhangH >= 4 && dx > 0 && dx < clothW - 1) {
        dot(ctx, fx, frontY + overhangH - 2, pleat === 4 ? "#5E6894" : "#A6B2DE");
      }
      // Scalloped frayed tasseled bottom fringe + crisp dark outline under hem
      const hemY = frontY + overhangH + hemDrop;
      if ((dx & 1) === 0) {
        dot(ctx, fx, hemY - 1, "#9BA8D6");
      }
      dot(ctx, fx, hemY, INK);
    }
  }

  // Warm floor candles flanking rug & counter with crisp outline-preserving pixel-stepped light pools!
  const shopFloorClipX = TEXELS_PER_TILE;
  const shopFloorClipY = Math.round(1.5 * TEXELS_PER_TILE);
  const shopFloorClipW = pixelW - TEXELS_PER_TILE * 2;
  const shopFloorClipH = pixelH - Math.round(2.5 * TEXELS_PER_TILE);
  const shopCandleSpots: readonly (readonly [number, number])[] = [
    [rugX - 7, rugY + 6],
    [rugX + rugW + 7, rugY + 6],
    [cx0 - 6, cy0 + ch - 2],
    [cx0 + cw + 6, cy0 + ch - 2],
  ];
  for (const [scx, scy] of shopCandleSpots) {
    applyPixelSteppedLightPool(
      ctx,
      scx,
      scy,
      17,
      14,
      [255, 198, 86],
      [255, 142, 36],
      [206, 86, 18],
      0.23,
      shopFloorClipX,
      shopFloorClipY,
      shopFloorClipW,
      shopFloorClipH,
    );
    drawPixelCandleCluster(
      ctx,
      scx,
      scy,
      glows,
      scale,
      "#FF9628",
      "rgba(255, 178, 56, 0.11)",
      "rgba(255, 128, 36, 0)",
      64,
      false,
    );
  }
}

function drawPixelBelloNorthShelves(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  pixelW: number,
  scale: number,
): void {
  const centerX = Math.round(pixelW * 0.5);
  const hasNorthDoor = desc.doors.some((d) => d.dir === "north");

  const shelfW = Math.round(122 * scale);
  const shelfH = Math.round(40 * scale);
  const shelfY = Math.round(0.85 * TEXELS_PER_TILE);
  const leftX = Math.round(184 * scale);
  drawPixelStockedShopShelf(ctx, leftX, shelfY, shelfW, shelfH, "left");
  drawPixelStockedShopShelf(ctx, pixelW - leftX - shelfW, shelfY, shelfW, shelfH, "right");

  const drawWallBladePlaque = (bx: number, by: number): void => {
    px(ctx, bx - 10, by - 2, 20, 4, INK);
    px(ctx, bx - 5, by - 1, 13, 2, "#94A3B8");
    px(ctx, bx - 4, by - 1, 11, 1, "#E2E8F0");
    px(ctx, bx - 6, by - 2, 2, 4, "#C89436");
    px(ctx, bx - 9, by - 1, 3, 2, "#5C351A");
  };
  const bladeX = Math.round(354 * scale);
  const bladeY = Math.round(0.98 * TEXELS_PER_TILE);
  drawWallBladePlaque(bladeX, bladeY);
  drawWallBladePlaque(pixelW - bladeX, bladeY);

  if (!hasNorthDoor) {
    const signY = Math.round(0.72 * TEXELS_PER_TILE);
    px(ctx, centerX - 12, signY, 24, 10, INK);
    px(ctx, centerX - 11, signY + 1, 22, 8, "#4A2C18");
    drawPixelRectOutline(ctx, centerX - 10, signY + 2, 20, 6, "#C89444");
    px(ctx, centerX - 4, signY + 4, 8, 2, "#E8B838");
  }
}

function drawPixelHoodedAcolyteNiche(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  const ix = Math.round(cx);
  const iy = Math.round(cy);

  // Recessed gothic stone alcove + outer silhouette arch
  px(ctx, ix - 6, iy - 6, 12, 13, "rgba(8, 8, 14, 0.72)");
  px(ctx, ix - 5, iy - 7, 10, 2, "rgba(8, 8, 14, 0.72)");
  px(ctx, ix - 5, iy - 4, 10, 11, INK);
  px(ctx, ix - 4, iy - 6, 8, 2, INK);
  px(ctx, ix - 3, iy - 7, 6, 1, INK);
  // Sculpted stone cowl cloak with fold highlights
  px(ctx, ix - 4, iy - 4, 8, 10, "#464C5C");
  px(ctx, ix - 3, iy - 5, 6, 2, "#5E677C");
  px(ctx, ix - 2, iy - 6, 4, 1, "#7B859C");
  px(ctx, ix + 2, iy - 3, 2, 8, "#2F3442");
  // Deep shadow under hood + faint gold/cyan pinprick eyes
  px(ctx, ix - 2, iy - 3, 4, 4, "#0D0E16");
  dot(ctx, ix - 1, iy - 2, "#6EE0FF");
  dot(ctx, ix + 1, iy - 2, "#6EE0FF");
  // Gold monastic robe sash clasp
  px(ctx, ix - 3, iy + 3, 6, 1, "#C89A3E");
  dot(ctx, ix, iy + 3, "#F2CA66");
}

/**
 * Tall sculpted hooded-monk pixel acolyte statue on a stepped stone pedestal (ref-08!).
 */
function drawPixelAcolyteStatue(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  eyeColor = "#6EE8FF",
): void {
  const ix = Math.round(cx);
  const iy = Math.round(cy);

  // Ground shadow beneath stepped pedestal
  drawPixelEllipse(ctx, ix, iy + 9, 8, 3, "rgba(6, 4, 12, 0.62)");

  // 2-step carved stone pedestal
  px(ctx, ix - 7, iy + 4, 14, 6, INK);
  px(ctx, ix - 6, iy + 5, 12, 4, "#353946");
  px(ctx, ix - 6, iy + 5, 12, 1, "#5C6378");
  px(ctx, ix - 6, iy + 8, 12, 1, "#1D202A");
  px(ctx, ix - 5, iy + 3, 10, 2, "#4B5164");
  px(ctx, ix - 5, iy + 3, 10, 1, "#747D94");

  // Draped cloaked stone robe silhouette (tall 12x14 body)
  px(ctx, ix - 6, iy - 7, 12, 11, INK);
  px(ctx, ix - 5, iy - 10, 10, 4, INK);
  px(ctx, ix - 4, iy - 12, 8, 3, INK);
  px(ctx, ix - 2, iy - 13, 4, 2, INK);

  // Robe stone body with vertical fold highlights & deep shadow creases
  px(ctx, ix - 5, iy - 6, 10, 9, "#464C5E");
  px(ctx, ix - 4, iy - 6, 2, 9, "#606880"); // NW highlight fold
  px(ctx, ix - 1, iy - 5, 2, 8, "#52596E"); // center pleat
  px(ctx, ix + 2, iy - 6, 3, 9, "#2B2F3C"); // east shadow crease
  px(ctx, ix - 2, iy - 3, 1, 6, "#272A36");
  px(ctx, ix + 1, iy - 3, 1, 6, "#272A36");

  // Clasped stone praying hands & gold monastic stole over chest
  px(ctx, ix - 3, iy - 3, 6, 3, "#6E768E");
  px(ctx, ix - 2, iy - 2, 4, 2, "#868FA8");
  px(ctx, ix - 4, iy, 8, 1, "#B88C34");
  px(ctx, ix - 1, iy, 2, 3, "#D8AA46");
  dot(ctx, ix, iy, "#FFE082");

  // Sculpted pointed cowl hood & deep recessed face shadow
  px(ctx, ix - 4, iy - 10, 8, 5, "#50576C");
  px(ctx, ix - 3, iy - 11, 6, 2, "#6C758E");
  px(ctx, ix - 2, iy - 12, 4, 1, "#828CA8");
  px(ctx, ix + 2, iy - 10, 2, 5, "#2F3444");
  // Shadowed hollow under hood + glowing pinprick eyes
  px(ctx, ix - 2, iy - 9, 4, 4, "#0C0D16");
  px(ctx, ix - 1, iy - 10, 2, 1, "#161826");
  dot(ctx, ix - 1, iy - 7, eyeColor);
  dot(ctx, ix + 1, iy - 7, eyeColor);
}

function drawPixelChestRoomSetpiece(
  ctx: CanvasRenderingContext2D,
  palette: BiomePalette,
  pixelW: number,
  pixelH: number,
  scale: number,
  glows: SoftGlow[],
): void {
  const centerX = Math.round(pixelW * 0.5);
  const daisCenterY = Math.round(pixelH * 0.5);

  // 1. Flanking abyssal cyan water moat channels with sculpted glowing cyan corner braziers (ref-08!)
  const moatW = 12;
  const moatTop = Math.round(2.1 * TEXELS_PER_TILE);
  const moatBot = pixelH - Math.round(1.9 * TEXELS_PER_TILE);
  const moatPositions = [TEXELS_PER_TILE + 2, pixelW - TEXELS_PER_TILE - moatW - 2];

  for (const mx of moatPositions) {
    const upperH = Math.round(pixelH * 0.5 - 1.65 * TEXELS_PER_TILE) - moatTop;
    const lowerY = Math.round(pixelH * 0.5 + 1.65 * TEXELS_PER_TILE);
    const lowerH = moatBot - lowerY;
    for (const [ry, rh, isTop] of [
      [moatTop, upperH, true],
      [lowerY, lowerH, false],
    ] as const) {
      if (rh < 8) {
        continue;
      }
      // Deep beveled stone moat trough
      px(ctx, mx - 2, ry - 2, moatW + 4, rh + 4, "#1C2030");
      drawPixelRectOutline(ctx, mx - 2, ry - 2, moatW + 4, rh + 4, "#353B52");
      px(ctx, mx - 1, ry - 1, moatW + 2, rh + 2, "#0B1626");
      px(ctx, mx, ry, moatW, rh, "#0E2944");
      px(ctx, mx + 1, ry + 1, moatW - 2, rh - 2, "#164A70");
      // Shimmer ripples
      for (let wy = ry + 3; wy < ry + rh - 3; wy += 5) {
        px(ctx, mx + 2, wy, moatW - 4, 1, "#4EC4EC");
      }

      // Sculpted stone corner brazier pillar rising from moat with luminous cerulean flame!
      const brazX = Math.round(mx + moatW * 0.5);
      const brazY = isTop
        ? ry + Math.min(12, Math.floor(rh * 0.45))
        : ry + Math.max(rh - 12, Math.floor(rh * 0.55));

      // Crisp outline-preserving pixel-stepped cool cyan light bounce onto moat stone & adjacent floor FIRST
      applyPixelSteppedLightPool(
        ctx,
        brazX,
        brazY,
        18,
        15,
        [108, 232, 255],
        [44, 194, 248],
        [20, 110, 198],
        0.24,
        TEXELS_PER_TILE,
        Math.round(1.5 * TEXELS_PER_TILE),
        pixelW - TEXELS_PER_TILE * 2,
        pixelH - Math.round(2.5 * TEXELS_PER_TILE),
      );

      px(ctx, brazX - 5, brazY - 5, 10, 12, INK);
      px(ctx, brazX - 4, brazY - 4, 8, 10, "#3D4458");
      px(ctx, brazX - 4, brazY - 4, 8, 2, "#7684A6");
      px(ctx, brazX - 4, brazY + 4, 8, 2, "#1E2230");
      px(ctx, brazX - 3, brazY - 3, 6, 4, "#0F263E");
      // Glowing cerulean-cyan fire
      px(ctx, brazX - 2, brazY - 4, 4, 4, "#24B8F0");
      px(ctx, brazX - 1, brazY - 6, 2, 5, "#74EEFF");
      dot(ctx, brazX, brazY - 5, "#E8FFFF");

      // Tiny tight cerulean flame-wick spark only (ZERO hazy cyan fog washing out floor or statues!)
      glows.push({
        x: brazX / scale,
        y: (brazY - 3) / scale,
        innerR: 1,
        outerR: 22,
        blend: "screen",
        stops: [
          [0, "rgba(96, 232, 255, 0.13)"],
          [1, "rgba(28, 148, 232, 0)"],
        ],
      });
    }
  }

  // 2. Worn muted crimson-gold velvet runner + handcrafted 2-tier beveled carved stone dais (ref-08)
  const rugW = Math.round(4.6 * TEXELS_PER_TILE);
  const rugH = pixelH - Math.round(3.5 * TEXELS_PER_TILE);
  drawPixelOrnateCarpet(
    ctx,
    centerX - rugW * 0.5,
    Math.round(2.1 * TEXELS_PER_TILE),
    rugW,
    rugH,
    palette,
    false,
  );

  // 2.5 Four sculpted cerulean-cyan sanctum corner braziers baked BEFORE dais & statues (zero fog bleed!)
  const innerBrazDx = Math.min(Math.round(pixelW * 0.5) - TEXELS_PER_TILE - 16, 94);
  const innerBrazDy = Math.min(Math.round(pixelH * 0.5) - Math.round(2.4 * TEXELS_PER_TILE), 44);
  const innerBrazPoints: readonly (readonly [number, number])[] = [
    [centerX - innerBrazDx, daisCenterY - innerBrazDy],
    [centerX + innerBrazDx, daisCenterY - innerBrazDy],
    [centerX - innerBrazDx, daisCenterY + innerBrazDy],
    [centerX + innerBrazDx, daisCenterY + innerBrazDy],
  ];
  for (const [bx, by] of innerBrazPoints) {
    // Tight crisp 16-bit Bayer-dithered cyan pool illuminating nearby slate tiles while keeping statues crisp
    applyPixelSteppedLightPool(
      ctx,
      bx,
      by,
      21,
      16,
      [112, 234, 255],
      [42, 194, 252],
      [20, 112, 206],
      0.26,
      TEXELS_PER_TILE,
      Math.round(1.5 * TEXELS_PER_TILE),
      pixelW - TEXELS_PER_TILE * 2,
      pixelH - Math.round(2.5 * TEXELS_PER_TILE),
    );
    // Deep contact shadow & crisp dark-outlined stone brazier pedestal
    drawPixelEllipse(ctx, bx, by + 6, 8, 3, "rgba(4, 5, 12, 0.78)");
    px(ctx, bx - 5, by - 4, 10, 11, INK);
    px(ctx, bx - 4, by - 3, 8, 9, "#363E54");
    px(ctx, bx - 4, by - 3, 8, 2, "#7689AE");
    px(ctx, bx - 4, by - 3, 1, 9, "#546080");
    px(ctx, bx + 3, by - 3, 1, 9, "#222738");
    px(ctx, bx - 4, by + 4, 8, 2, "#191E2D");
    px(ctx, bx - 3, by - 2, 6, 4, "#0D243C");
    px(ctx, bx - 2, by - 4, 4, 4, "#24C4F8");
    px(ctx, bx - 1, by - 6, 2, 5, "#82F2FF");
    dot(ctx, bx, by - 5, "#F2FFFF");

    glows.push({
      x: bx / scale,
      y: (by - 3) / scale,
      innerR: 1,
      outerR: 22,
      blend: "screen",
      stops: [
        [0, "rgba(104, 234, 255, 0.13)"],
        [1, "rgba(28, 152, 240, 0)"],
      ],
    });
  }

  // Lower carved stone plinth tier with deep dark under-step contact AO & crisp `#0E0C12` outline
  const outerW = Math.round(4.2 * TEXELS_PER_TILE);
  const outerH = Math.round(2.95 * TEXELS_PER_TILE);
  const ox = Math.round(centerX - outerW * 0.5);
  const oy = Math.round(daisCenterY - outerH * 0.5);

  drawDitheredAO(ctx, ox - 2, oy + outerH + 1, outerW + 5, 7, "south");
  drawDitheredAO(ctx, ox + outerW + 1, oy + 1, 4, outerH, "east");
  drawDitheredAO(ctx, ox - 4, oy + 1, 3, outerH, "west");
  px(ctx, ox, oy + outerH + 1, outerW + 2, 2, "rgba(4, 4, 10, 0.84)");

  px(ctx, ox - 1, oy - 1, outerW + 2, outerH + 2, INK);
  px(ctx, ox, oy, outerW, outerH, "#343948");
  // Crisp chiseled top & west stone step bevels + bright corner catchlights
  px(ctx, ox, oy, outerW, 2, "#636C86");
  px(ctx, ox + 1, oy, outerW - 2, 1, "#7B86A4");
  px(ctx, ox, oy + 2, 2, outerH - 6, "#4D5468");
  px(ctx, ox + outerW - 2, oy + 2, 2, outerH - 6, "#242836");
  // Weathered step top inner recess groove
  drawPixelRectOutline(ctx, ox + 2, oy + 2, outerW - 4, outerH - 6, "#252936");
  // 3/4 South step riser face with crisp shadow lip & chiseled stone masonry block seams
  px(ctx, ox, oy + outerH - 5, outerW, 1, INK);
  px(ctx, ox, oy + outerH - 4, outerW, 3, "#212532");
  px(ctx, ox + 1, oy + outerH - 4, outerW - 2, 1, "#33394A");
  px(ctx, ox, oy + outerH - 1, outerW, 1, "#12151E");

  for (let sx = ox + 7; sx < ox + outerW - 5; sx += 9) {
    px(ctx, sx, oy, 1, 4, "#151822");
    dot(ctx, sx + 1, oy + 1, "#8C98B8");
    px(ctx, sx, oy + outerH - 4, 1, 3, "#0E1018");
    dot(ctx, sx + 1, oy + outerH - 3, "#3D4458");
  }
  for (let sy = oy + 6; sy < oy + outerH - 6; sy += 8) {
    px(ctx, ox, sy, 4, 1, "#151822");
    dot(ctx, ox + 1, sy + 1, "#6C7590");
    px(ctx, ox + outerW - 4, sy, 4, 1, "#151822");
  }
  // Chiseled corner stone brackets with `#0E0C12` anchor pins
  for (const [cxB, cyB] of [
    [ox, oy],
    [ox + outerW - 3, oy],
    [ox, oy + outerH - 4],
    [ox + outerW - 3, oy + outerH - 4],
  ] as const) {
    px(ctx, cxB, cyB, 3, 3, "#4A5268");
    dot(ctx, cxB, cyB, "#909CBC");
    dot(ctx, cxB + 2, cyB + 2, INK);
  }
  drawPixelRectOutline(ctx, ox - 1, oy - 1, outerW + 2, outerH + 2, INK);

  // Upper carved stone dais tier with deep contact shadow, crisp `#0E0C12` outline & cracked stone seams
  const innerW = Math.round(3.1 * TEXELS_PER_TILE);
  const innerH = Math.round(2.05 * TEXELS_PER_TILE);
  const ix = Math.round(centerX - innerW * 0.5);
  const iy = Math.round(daisCenterY - innerH * 0.5) - 1;

  px(ctx, ix - 1, iy + innerH + 1, innerW + 3, 3, "rgba(4, 4, 10, 0.78)");
  px(ctx, ix + innerW + 1, iy + 1, 2, innerH + 1, "rgba(4, 4, 10, 0.58)");
  px(ctx, ix - 1, iy - 1, innerW + 2, innerH + 2, INK);
  px(ctx, ix, iy, innerW, innerH, "#4A5066");
  // Crisp north & west beveled stone catchlights + weathered slab joints
  px(ctx, ix, iy, innerW, 2, "#7C86A4");
  px(ctx, ix + 1, iy, innerW - 2, 1, "#9BA6C4");
  px(ctx, ix, iy + 2, 1, innerH - 5, "#6E7792");
  px(ctx, ix + innerW - 1, iy + 2, 1, innerH - 5, "#2D3140");
  // 3/4 Upper step south riser face
  px(ctx, ix, iy + innerH - 4, innerW, 1, INK);
  px(ctx, ix, iy + innerH - 3, innerW, 2, "#292E3E");
  px(ctx, ix + 1, iy + innerH - 3, innerW - 2, 1, "#3E455A");
  px(ctx, ix, iy + innerH - 1, innerW, 1, "#161924");
  // Upper stone slab seams & subtle chiseled hairline crack
  for (let sx = ix + 10; sx < ix + innerW - 8; sx += 12) {
    px(ctx, sx, iy + 1, 1, 2, "#232736");
    px(ctx, sx, iy + innerH - 3, 1, 2, "#12151E");
  }
  drawPixelRectOutline(ctx, ix + 3, iy + 3, innerW - 6, innerH - 8, "#252A38");
  drawPixelRectOutline(ctx, ix + 4, iy + 4, innerW - 8, innerH - 10, "#606984");
  // Subtle handcrafted corner fracture on top stone slab (ref-08!)
  dot(ctx, ix + 7, iy + 6, "#1E2230");
  dot(ctx, ix + 8, iy + 7, "#1E2230");
  dot(ctx, ix + 9, iy + 7, "#1E2230");
  dot(ctx, ix + 8, iy + 8, "#707A96");
  dot(ctx, ix + innerW - 9, iy + innerH - 9, "#1E2230");
  dot(ctx, ix + innerW - 8, iy + innerH - 8, "#1E2230");

  // Corner brass-stone runic inlays with crisp dark outline pins
  for (const [rx, ry] of [
    [ix + 3, iy + 3],
    [ix + innerW - 6, iy + 3],
    [ix + 3, iy + innerH - 7],
    [ix + innerW - 6, iy + innerH - 7],
  ] as const) {
    px(ctx, rx, ry, 3, 3, INK);
    px(ctx, rx, ry, 2, 2, "#9A824C");
    dot(ctx, rx, ry, "#DFBE6A");
  }
  drawPixelRectOutline(ctx, ix - 1, iy - 1, innerW + 2, innerH + 2, INK);

  // Subtle warm pixel-stepped golden highlight centered on the upper dais stone (zero blurry halo!)
  applyPixelSteppedLightPool(
    ctx,
    centerX,
    daisCenterY - 2,
    20,
    13,
    [255, 214, 118],
    [238, 168, 66],
    [188, 114, 38],
    0.18,
    ix,
    iy,
    innerW,
    innerH,
  );

  // Worn deep-crimson velvet runner tongue descending from upper dais onto carpet with crisp outlines & step creases
  const tongueH = oy + outerH - (iy + innerH - 1);
  px(ctx, centerX - 11, iy + innerH - 1, 22, tongueH + 1, INK);
  px(ctx, centerX - 10, iy + innerH - 1, 20, tongueH, palette.rugMain);
  px(ctx, centerX - 9, iy + innerH - 1, 1, tongueH, palette.rugTrim);
  px(ctx, centerX + 8, iy + innerH - 1, 1, tongueH, palette.rugTrim);
  // Step fold shadow crease where velvet bends over upper & lower stone risers
  px(ctx, centerX - 10, iy + innerH, 20, 1, "rgba(0, 0, 0, 0.52)");
  px(ctx, centerX - 10, oy + outerH - 4, 20, 1, "rgba(0, 0, 0, 0.44)");

  // 3. Four tall sculpted hooded-monk pixel acolyte statues flanking the chest dais (drawn crisp over floor!)
  drawPixelAcolyteStatue(ctx, ox - 20, daisCenterY - 11, "#6EE8FF");
  drawPixelAcolyteStatue(ctx, ox + outerW + 20, daisCenterY - 11, "#6EE8FF");
  drawPixelAcolyteStatue(ctx, ox - 20, daisCenterY + 14, "#FFD464");
  drawPixelAcolyteStatue(ctx, ox + outerW + 20, daisCenterY + 14, "#FFD464");

  // 4. Warm golden candle pools flanking the chest dais (crisp pixel-stepped warm-vs-cool contrast!)
  const candlePoints: readonly (readonly [number, number])[] = [
    [ox - 9, daisCenterY - 10],
    [ox + outerW + 9, daisCenterY - 10],
    [ox - 8, daisCenterY + 15],
    [ox + outerW + 8, daisCenterY + 15],
  ];
  for (const [cx0, cy0] of candlePoints) {
    applyPixelSteppedLightPool(
      ctx,
      cx0,
      cy0,
      15,
      12,
      [255, 204, 96],
      [255, 148, 42],
      [208, 92, 22],
      0.22,
      TEXELS_PER_TILE,
      Math.round(1.5 * TEXELS_PER_TILE),
      pixelW - TEXELS_PER_TILE * 2,
      pixelH - Math.round(2.5 * TEXELS_PER_TILE),
    );
    drawPixelCandleCluster(
      ctx,
      cx0,
      cy0,
      glows,
      scale,
      "#FF9628",
      "rgba(255, 184, 62, 0.11)",
      "rgba(255, 132, 36, 0)",
      64,
      false,
    );
  }
}

function drawPixelShrineRoomSetpiece(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  palette: BiomePalette,
  pixelW: number,
  pixelH: number,
  scale: number,
  glows: SoftGlow[],
): void {
  const cx = Math.round(pixelW * 0.5);
  const cy = Math.round(pixelH * 0.5);
  const kind = desc.shrineKind ?? "dice";

  drawPixelOrnateCarpet(
    ctx,
    cx - Math.round(2.4 * TEXELS_PER_TILE),
    Math.round(2.1 * TEXELS_PER_TILE),
    Math.round(4.8 * TEXELS_PER_TILE),
    pixelH - Math.round(3.5 * TEXELS_PER_TILE),
    palette,
    false,
  );

  const plinthW = Math.round(3.6 * TEXELS_PER_TILE);
  const plinthH = Math.round(3.0 * TEXELS_PER_TILE);
  const px0 = Math.round(cx - plinthW * 0.5);
  const py0 = Math.round(cy - plinthH * 0.5);

  px(ctx, px0 + 2, py0 + 2, plinthW, plinthH, "rgba(6, 4, 10, 0.58)");
  px(ctx, px0 - 1, py0 - 1, plinthW + 2, plinthH + 2, INK);
  px(ctx, px0, py0, plinthW, plinthH, "#2E303C");
  drawPixelRectOutline(ctx, px0 + 1, py0 + 1, plinthW - 2, plinthH - 2, palette.capMid);

  const sigilColor = kind === "angel" ? "#7CE8FF" : kind === "cleanse" ? "#C084FC" : "#F5C242";
  drawPixelRing(ctx, cx, cy, 18, 17, sigilColor);
  drawPixelRing(ctx, cx, cy, 13, 12, sigilColor);

  const sigilRgb: readonly [number, number, number] =
    kind === "angel" ? [110, 224, 255] : kind === "cleanse" ? [192, 132, 252] : [245, 194, 66];
  applyPixelSteppedLightPool(
    ctx,
    cx,
    cy,
    22,
    18,
    sigilRgb,
    sigilRgb,
    sigilRgb,
    0.2,
    px0,
    py0,
    plinthW,
    plinthH,
  );
  glows.push({
    x: cx / scale,
    y: cy / scale,
    innerR: 2,
    outerR: 26,
    stops: [
      [
        0,
        kind === "angel"
          ? "rgba(124, 232, 255, 0.12)"
          : kind === "cleanse"
            ? "rgba(192, 132, 252, 0.12)"
            : "rgba(245, 194, 66, 0.12)",
      ],
      [1, "rgba(0, 0, 0, 0)"],
    ],
  });

  const flame = kind === "cleanse" ? "#C084FC" : kind === "angel" ? "#6EEEFF" : "#FF8C24";
  const glow =
    kind === "cleanse"
      ? "rgba(192, 132, 252, 0.11)"
      : kind === "angel"
        ? "rgba(110, 238, 255, 0.11)"
        : "rgba(255, 178, 64, 0.11)";
  drawPixelCandleCluster(ctx, px0 - 6, py0 + 3, glows, scale, flame, glow);
  drawPixelCandleCluster(ctx, px0 + plinthW + 6, py0 + 3, glows, scale, flame, glow);
  drawPixelCandleCluster(ctx, px0 - 6, py0 + plinthH - 3, glows, scale, flame, glow);
  drawPixelCandleCluster(ctx, px0 + plinthW + 6, py0 + plinthH - 3, glows, scale, flame, glow);
}

function drawPixelNpcRoomSetpiece(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  palette: BiomePalette,
  pixelW: number,
  scale: number,
  glows: SoftGlow[],
): void {
  const cx = Math.round(pixelW * 0.5);
  const npcY = Math.round(4.4 * TEXELS_PER_TILE);

  if (desc.npcKind === "cursula") {
    const rugW = Math.round(8.4 * TEXELS_PER_TILE);
    const rugH = Math.round(3.4 * TEXELS_PER_TILE);
    const cursulaPalette: BiomePalette = {
      ...palette,
      rugMain: "#361248",
      rugHi: "#4E1B68",
      rugTrim: "#C084FC",
      rugTrimDark: "#6E3A9A",
    };
    drawPixelOrnateCarpet(
      ctx,
      cx - rugW * 0.5,
      Math.round(6.9 * TEXELS_PER_TILE),
      rugW,
      rugH,
      cursulaPalette,
      true,
    );

    const tw = Math.round(5.2 * TEXELS_PER_TILE);
    const th = 12;
    const tx = Math.round(cx - tw * 0.5);
    const ty = npcY + 6;
    px(ctx, tx + 1, ty + th, tw, 4, "rgba(6, 4, 12, 0.52)");
    px(ctx, tx - 1, ty - 1, tw + 2, th + 2, INK);
    px(ctx, tx, ty, tw, th, "#3E1454");
    px(ctx, tx + 1, ty + 1, tw - 2, 3, "#6B268C");
    px(ctx, tx + 2, ty + th - 2, tw - 4, 1, "#C084FC");

    glows.push({
      x: cx / scale,
      y: npcY / scale,
      innerR: 2,
      outerR: 28,
      stops: [
        [0, "rgba(192, 132, 252, 0.12)"],
        [1, "rgba(100, 30, 140, 0)"],
      ],
    });

    drawPixelCandleCluster(
      ctx,
      tx - 6,
      ty + 7,
      glows,
      scale,
      "#D946EF",
      "rgba(217, 70, 239, 0.11)",
    );
    drawPixelCandleCluster(
      ctx,
      tx + tw + 6,
      ty + 7,
      glows,
      scale,
      "#D946EF",
      "rgba(217, 70, 239, 0.11)",
    );
    drawPixelCandleCluster(
      ctx,
      cx - rugW * 0.5 - 6,
      Math.round(8.4 * TEXELS_PER_TILE),
      glows,
      scale,
      "#A855F7",
      "rgba(168, 85, 247, 0.11)",
    );
    drawPixelCandleCluster(
      ctx,
      cx + rugW * 0.5 + 6,
      Math.round(8.4 * TEXELS_PER_TILE),
      glows,
      scale,
      "#A855F7",
      "rgba(168, 85, 247, 0.11)",
    );
    return;
  }

  // Sell Creep's riveted iron sewer grate
  const gw = 44;
  const gh = 28;
  const gx = Math.round(cx - gw * 0.5);
  const gy = Math.round(npcY - gh * 0.5) + 3;

  px(ctx, gx - 3, gy - 3, gw + 6, gh + 6, "#2E3A36");
  drawPixelRectOutline(ctx, gx - 3, gy - 3, gw + 6, gh + 6, "#566B62");
  px(ctx, gx, gy, gw, gh, "#0A1210");
  // Subtle green sewer reflection inside pit
  px(ctx, gx + 6, gy + 5, gw - 12, gh - 10, "#102820");

  for (let bx = gx + 4; bx < gx + gw - 3; bx += 6) {
    px(ctx, bx, gy, 2, gh, "#3E464E");
    px(ctx, bx, gy, 1, gh, "#6A7682");
  }
  px(ctx, gx, gy + Math.floor(gh * 0.46), gw, 2, "#2C333A");
  drawPixelRectOutline(ctx, gx, gy, gw, gh, INK);

  glows.push({
    x: cx / scale,
    y: (gy + gh * 0.5) / scale,
    innerR: 2,
    outerR: 24,
    stops: [
      [0, "rgba(64, 212, 132, 0.12)"],
      [1, "rgba(10, 24, 18, 0)"],
    ],
  });

  drawPixelCrate(ctx, gx - 16, gy + 5, 9);
  drawPixelBarrel(ctx, gx + gw + 11, gy + 10);
  px(ctx, cx - 10, gy + gh + 7, 2, 1, "#E8B42A");
  px(ctx, cx - 5, gy + gh + 10, 2, 1, "#E8B42A");
  px(ctx, cx + 7, gy + gh + 8, 2, 1, "#E8B42A");
}

function drawPixelSecretRoomSetpiece(
  ctx: CanvasRenderingContext2D,
  palette: BiomePalette,
  pixelW: number,
  pixelH: number,
  scale: number,
  glows: SoftGlow[],
  rng: () => number,
): void {
  const cx = Math.round(pixelW * 0.5);
  drawPixelOrnateCarpet(
    ctx,
    cx - Math.round(5.2 * TEXELS_PER_TILE),
    Math.round(5.0 * TEXELS_PER_TILE),
    Math.round(10.4 * TEXELS_PER_TILE),
    Math.round(4.2 * TEXELS_PER_TILE),
    palette,
    false,
  );

  // Dusty rubble stones
  for (let i = 0; i < 24; i += 1) {
    const rx = Math.round(1.6 * TEXELS_PER_TILE + rng() * (pixelW - 3.2 * TEXELS_PER_TILE));
    const ry = Math.round(2.0 * TEXELS_PER_TILE + rng() * (pixelH - 3.6 * TEXELS_PER_TILE));
    const rw = 2 + Math.floor(rng() * 3);
    const rh = 1 + Math.floor(rng() * 2);
    px(ctx, rx, ry, rw, rh, i % 2 === 0 ? palette.capDark : palette.brickDark);
    dot(ctx, rx, ry, "rgba(255, 240, 210, 0.2)");
  }

  // Pixel corner cobwebs
  const drawWeb = (wx: number, wy: number, sx: number): void => {
    for (let i = 1; i <= 4; i += 1) {
      drawPixelLine(ctx, wx, wy, wx + sx * 16, wy + i * 4, "rgba(216, 224, 236, 0.24)");
    }
    drawPixelLine(ctx, wx + sx * 10, wy, wx, wy + 10, "rgba(216, 224, 236, 0.2)");
  };
  drawWeb(TEXELS_PER_TILE + 1, Math.round(1.5 * TEXELS_PER_TILE) + 1, 1);
  drawWeb(pixelW - TEXELS_PER_TILE - 2, Math.round(1.5 * TEXELS_PER_TILE) + 1, -1);

  drawPixelCandleCluster(
    ctx,
    cx - Math.round(5.5 * TEXELS_PER_TILE),
    Math.round(5.4 * TEXELS_PER_TILE),
    glows,
    scale,
  );
  drawPixelCandleCluster(
    ctx,
    cx + Math.round(5.5 * TEXELS_PER_TILE),
    Math.round(5.4 * TEXELS_PER_TILE),
    glows,
    scale,
  );
}

function drawPixelHeartDispenserPlinth(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  px(ctx, ix - 9, iy - 4, 18, 11, "rgba(8, 6, 10, 0.45)");
  px(ctx, ix - 8, iy - 6, 16, 11, "#363A46");
  drawPixelRectOutline(ctx, ix - 8, iy - 6, 16, 11, "#8C96A8");
  px(ctx, ix - 6, iy - 3, 12, 6, "rgba(239, 68, 68, 0.24)");
}

function drawPixelRevolverCylinderInlay(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  chamber: ChamberNumber,
): void {
  const fill =
    chamber === 2
      ? "#1E283C"
      : chamber === 3
        ? "#2C1E14"
        : chamber === 4
          ? "#141D4C"
          : chamber === 5
            ? "#34141C"
            : "#3A2B24";
  const rim =
    chamber === 2
      ? "#708878"
      : chamber === 3
        ? "#9E7840"
        : chamber === 4
          ? "#5098F0"
          : chamber === 5
            ? "#9C9498"
            : "#B88A4C";
  const holeRim =
    chamber === 2 ? "#88C0D0" : chamber === 4 ? "#6EEEFF" : chamber === 5 ? "#C82820" : "#C89B54";

  const r = Math.round(radius);
  drawPixelDisc(ctx, cx, cy, r + 1, INK);
  drawPixelDisc(ctx, cx, cy, r, rim);
  drawPixelDisc(ctx, cx, cy, r - 2, fill);
  drawPixelRing(ctx, cx, cy, r - 4, r - 5, "rgba(0, 0, 0, 0.45)");

  for (let i = 0; i < 6; i += 1) {
    const angle = (i * Math.PI) / 3 - Math.PI / 6;
    const hx = Math.round(cx + Math.cos(angle) * r * 0.52);
    const hy = Math.round(cy + Math.sin(angle) * r * 0.52);
    const hr = Math.max(3, Math.round(r * 0.19));
    drawPixelDisc(ctx, hx, hy, hr + 1, holeRim);
    drawPixelDisc(ctx, hx, hy, hr, "#120E14");
  }
  drawPixelDisc(ctx, cx, cy, Math.max(2, Math.round(r * 0.14)), holeRim);
}

function drawPixelTeleporterPad(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  active: boolean,
  scale: number,
  glows: SoftGlow[],
): void {
  const ix = Math.round(cx);
  const iy = Math.round(cy);
  const half = 10;

  px(ctx, ix - half, iy - half, half * 2, half * 2, "#222630");
  drawPixelRectOutline(
    ctx,
    ix - half,
    iy - half,
    half * 2,
    half * 2,
    active ? "#6BFF9C" : "#4A5264",
  );
  // Corner studs
  dot(ctx, ix - half + 2, iy - half + 2, "#626C80");
  dot(ctx, ix + half - 3, iy - half + 2, "#626C80");
  dot(ctx, ix - half + 2, iy + half - 3, "#626C80");
  dot(ctx, ix + half - 3, iy + half - 3, "#626C80");

  drawPixelDisc(ctx, ix, iy, 7, active ? "#4AE082" : "#3E4554");
  drawPixelDisc(ctx, ix, iy, 6, "#161922");

  for (let i = 0; i < 6; i += 1) {
    const angle = (i * Math.PI) / 3 - Math.PI / 6;
    const hx = Math.round(ix + Math.cos(angle) * 4.2);
    const hy = Math.round(iy + Math.sin(angle) * 4.2);
    drawPixelDisc(ctx, hx, hy, 1, active ? "#6BFF9C" : "#2C303A");
    if (active) {
      dot(ctx, hx, hy, "#FFFFFF");
    }
  }
  dot(ctx, ix, iy, active ? "#B8FFD0" : "#444C5C");

  if (active) {
    glows.push({
      x: ix / scale,
      y: iy / scale,
      innerR: 2,
      outerR: 20,
      stops: [
        [0, "rgba(107, 255, 156, 0.13)"],
        [1, "rgba(107, 255, 156, 0)"],
      ],
    });
  }
}

function drawPixelOctagonBorder(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  chamfer: number,
  thick: number,
  fillStyle: string,
): void {
  const s = Math.max(1, Math.round(thick));
  const hw = Math.round(halfW);
  const hh = Math.round(halfH);
  const ch = Math.min(Math.round(chamfer), Math.min(hw, hh) - s * 2);
  const x0 = Math.round(cx);
  const y0 = Math.round(cy);

  px(ctx, x0 - hw + ch, y0 - hh, (hw - ch) * 2, s, fillStyle);
  px(ctx, x0 - hw + ch, y0 + hh - s, (hw - ch) * 2, s, fillStyle);
  px(ctx, x0 - hw, y0 - hh + ch, s, (hh - ch) * 2, fillStyle);
  px(ctx, x0 + hw - s, y0 - hh + ch, s, (hh - ch) * 2, fillStyle);

  const steps = Math.floor(ch / s);
  for (let i = 0; i < steps; i += 1) {
    const d = i * s;
    px(ctx, x0 - hw + d, y0 - hh + ch - d - s, s, s, fillStyle);
    px(ctx, x0 + hw - s - d, y0 - hh + ch - d - s, s, s, fillStyle);
    px(ctx, x0 - hw + d, y0 + hh - ch + d, s, s, fillStyle);
    px(ctx, x0 + hw - s - d, y0 + hh - ch + d, s, s, fillStyle);
  }
}

function drawPixelSteppedMedallion(
  ctx: CanvasRenderingContext2D,
  mx: number,
  my: number,
  accentColor: string,
  trimColor: string,
): void {
  const x = Math.round(mx);
  const y = Math.round(my);
  px(ctx, x - 4, y - 2, 8, 4, "rgba(8, 6, 12, 0.56)");
  px(ctx, x - 2, y - 4, 4, 8, "rgba(8, 6, 12, 0.56)");
  px(ctx, x - 3, y - 1, 6, 2, trimColor);
  px(ctx, x - 1, y - 3, 2, 6, trimColor);
  px(ctx, x - 2, y - 2, 4, 4, "rgba(12, 10, 18, 0.62)");
  px(ctx, x - 1, y - 1, 2, 2, accentColor);
}

function drawPixelBossFloorInlay(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  desc: RoomRenderDescriptor,
): void {
  const trimColor =
    desc.chamber === 2
      ? "rgba(116, 152, 178, 0.28)"
      : desc.chamber === 3
        ? "rgba(176, 124, 62, 0.28)"
        : desc.chamber === 4
          ? "rgba(96, 148, 206, 0.28)"
          : desc.chamber === 5
            ? "rgba(196, 78, 42, 0.3)"
            : "rgba(192, 148, 72, 0.28)";
  const accentColor =
    desc.chamber === 2
      ? "rgba(136, 192, 208, 0.38)"
      : desc.chamber === 3
        ? "rgba(224, 152, 54, 0.36)"
        : desc.chamber === 4
          ? "rgba(110, 216, 242, 0.36)"
          : desc.chamber === 5
            ? "rgba(248, 120, 28, 0.4)"
            : "rgba(216, 168, 66, 0.38)";

  const outerHalfW = Math.round(4.4 * TEXELS_PER_TILE);
  const outerHalfH = Math.round(2.9 * TEXELS_PER_TILE);
  const innerHalfW = Math.round(2.4 * TEXELS_PER_TILE);
  const innerHalfH = Math.round(1.6 * TEXELS_PER_TILE);

  drawPixelOctagonBorder(
    ctx,
    centerX,
    centerY,
    outerHalfW + 2,
    outerHalfH + 2,
    16,
    2,
    "rgba(8, 6, 12, 0.46)",
  );
  drawPixelOctagonBorder(ctx, centerX, centerY, outerHalfW, outerHalfH, 14, 2, trimColor);
  drawPixelOctagonBorder(
    ctx,
    centerX,
    centerY,
    innerHalfW + 1,
    innerHalfH + 1,
    10,
    1,
    "rgba(8, 6, 12, 0.4)",
  );
  drawPixelOctagonBorder(ctx, centerX, centerY, innerHalfW, innerHalfH, 9, 1, accentColor);

  const medOffX = outerHalfW - 6;
  const medOffY = outerHalfH - 5;
  drawPixelSteppedMedallion(ctx, centerX - medOffX, centerY - medOffY, accentColor, trimColor);
  drawPixelSteppedMedallion(ctx, centerX + medOffX, centerY - medOffY, accentColor, trimColor);
  drawPixelSteppedMedallion(ctx, centerX - medOffX, centerY + medOffY, accentColor, trimColor);
  drawPixelSteppedMedallion(ctx, centerX + medOffX, centerY + medOffY, accentColor, trimColor);

  // Crisp gothic cathedral throne-hall stepped stone molding across upper arena (ref-06!)
  if (desc.chamber === 1 || desc.chamber === 2) {
    const stepY = centerY - Math.round(2.45 * TEXELS_PER_TILE);
    const spanW = Math.round(12.4 * TEXELS_PER_TILE);
    const stepX = Math.round(centerX - spanW * 0.5);
    px(ctx, stepX, stepY - 1, spanW, 1, "rgba(8, 10, 20, 0.72)");
    px(ctx, stepX, stepY, spanW, 1, "rgba(86, 108, 168, 0.48)");
    px(ctx, stepX, stepY + 1, spanW, 2, "rgba(8, 10, 22, 0.72)");
    px(ctx, stepX, stepY + 4, spanW, 1, "rgba(82, 102, 158, 0.42)");
    px(ctx, stepX, stepY + 5, spanW, 2, "rgba(8, 10, 22, 0.68)");
  }
}

/**
 * Bubbling multi-tone incandescent pixel lava chasm & riveted obsidian Dragun parapet (Chamber 5 Boss).
 */
function drawPixelForgeDragunParapet(
  ctx: CanvasRenderingContext2D,
  pixelW: number,
  scale: number,
  glows: SoftGlow[],
  rng: () => number,
): void {
  const cx = Math.round(pixelW * 0.5);
  const topY = Math.round(1.5 * TEXELS_PER_TILE);
  const chasmW = Math.min(pixelW - 6 * TEXELS_PER_TILE, 186);
  const chasmH = 22;
  const chasmX = Math.round(cx - chasmW * 0.5);
  const parapetW = chasmW + 10;
  const parapetX = Math.round(cx - parapetW * 0.5);
  const parapetY = topY + chasmH - 2;
  const parapetH = 14;

  glows.push({
    x: cx / scale,
    y: (topY + chasmH * 0.5) / scale,
    innerR: 12,
    outerR: (chasmW * 0.42) / scale,
    stops: [
      [0, "rgba(255, 112, 16, 0.13)"],
      [0.6, "rgba(220, 42, 12, 0.06)"],
      [1, "rgba(200, 28, 10, 0)"],
    ],
  });

  // 1. Deep multi-tone bubbling pixel lava chasm (#7A1414 -> #F82800 -> #F87800 -> #F8F808)
  px(ctx, chasmX - 2, topY, chasmW + 4, chasmH + 1, INK);
  px(ctx, chasmX, topY + 1, chasmW, chasmH - 1, "#7A1414");
  px(ctx, chasmX + 1, topY + 3, chasmW - 2, chasmH - 4, "#C81C00");
  px(ctx, chasmX + 2, topY + 4, chasmW - 4, chasmH - 6, "#F82800");

  // Swirling pixel magma convection bands
  for (let ly = topY + 5; ly < topY + chasmH - 3; ly += 3) {
    for (let lx = chasmX + 4; lx < chasmX + chasmW - 8; lx += 11) {
      const lw = 5 + Math.floor(rng() * 6);
      px(ctx, lx + Math.floor(rng() * 3), ly, lw, 2, "#F87800");
    }
  }
  // Incandescent yellow magma bubbles & veins
  for (let i = 0; i < 20; i += 1) {
    const vx = chasmX + 6 + Math.floor(rng() * Math.max(4, chasmW - 16));
    const vy = topY + 5 + Math.floor(rng() * Math.max(2, chasmH - 9));
    const vw = 3 + Math.floor(rng() * 5);
    px(ctx, vx, vy, vw, 1, "#F8F808");
    if (rng() < 0.45) {
      dot(ctx, vx + 1, vy + 1, "#FFCC24");
    }
  }
  // Floating dark obsidian slag islands
  for (let i = 0; i < 8; i += 1) {
    const ox = chasmX + 8 + Math.floor(rng() * Math.max(6, chasmW - 22));
    const oy = topY + 6 + Math.floor(rng() * Math.max(2, chasmH - 11));
    const ow = 5 + Math.floor(rng() * 6);
    const oh = 2 + Math.floor(rng() * 2);
    px(ctx, ox, oy, ow, oh, "#240B12");
    px(ctx, ox + 1, oy, Math.max(1, ow - 2), 1, "#441A24");
  }
  // North drop-off ledge + heavy forged iron anchor chains
  px(ctx, chasmX, topY + 1, chasmW, 3, "#2A1218");
  px(ctx, chasmX, topY + 3, chasmW, 1, "#F84800");
  for (const chainX of [cx - 58, cx + 58]) {
    for (let cy = topY + 3; cy < parapetY; cy += 3) {
      px(ctx, chainX - 1, cy, 3, 2, "#544C52");
      dot(ctx, chainX, cy, INK);
      dot(ctx, chainX - 1, cy, "#8A828A");
    }
  }

  // 2. Dithered AO south of parapet
  drawDitheredAO(ctx, parapetX - 2, parapetY + parapetH, parapetW + 4, 6, "south");

  // 3. Riveted obsidian battlement parapet (where High Dragun perches)
  px(ctx, parapetX - 1, parapetY - 1, parapetW + 2, parapetH + 2, INK);
  px(ctx, parapetX, parapetY, parapetW, 1, "#F86818");
  px(ctx, parapetX, parapetY + 1, parapetW, 1, "#8C2218");

  const slabW = 10;
  for (let sx = parapetX; sx < parapetX + parapetW; sx += slabW) {
    const sw = Math.min(slabW, parapetX + parapetW - sx);
    px(ctx, sx, parapetY + 2, sw, 6, INK);
    px(
      ctx,
      sx + 1,
      parapetY + 3,
      Math.max(1, sw - 2),
      4,
      ((sx - parapetX) / slabW) % 2 === 0 ? "#463C42" : "#383036",
    );
    px(ctx, sx + 1, parapetY + 3, Math.max(1, sw - 2), 1, "rgba(255, 136, 42, 0.36)");
    if (sw >= 7) {
      dot(ctx, sx + 2, parapetY + 4, "#7C727A");
      dot(ctx, sx + sw - 3, parapetY + 4, "#7C727A");
    }
  }

  // South basalt riser beneath parapet
  px(ctx, parapetX, parapetY + 8, parapetW, parapetH - 8, "#1E0E14");
  for (let bx = parapetX + 1; bx < parapetX + parapetW - 2; bx += 8) {
    const bw = Math.min(7, parapetX + parapetW - bx - 1);
    px(ctx, bx, parapetY + 9, bw, parapetH - 10, "#34141E");
    px(ctx, bx, parapetY + 9, bw, 1, "#521E2A");
  }

  // Corner obsidian buttress bastions + glowing coal braziers
  for (const bx of [parapetX + 4, parapetX + parapetW - 12]) {
    px(ctx, bx - 1, parapetY - 3, 10, parapetH + 4, INK);
    px(ctx, bx, parapetY - 2, 8, 7, "#544A52");
    px(ctx, bx + 1, parapetY - 2, 6, 2, "#7C727A");
    px(ctx, bx + 1, parapetY - 1, 6, 4, "#1A080C");
    px(ctx, bx + 2, parapetY, 4, 2, "#F84800");
    px(ctx, bx + 3, parapetY, 2, 1, "#FFE448");
    px(ctx, bx, parapetY + 5, 8, parapetH - 5, "#2A121A");
  }
}

function drawPixelChamberElevator(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  open: boolean,
  scale: number,
  glows: SoftGlow[],
): void {
  const w = 42;
  const h = 28;
  const x = Math.round(cx - w * 0.5);
  const y = Math.round(cy - h * 0.5);

  px(ctx, x - 3, y - 3, w + 6, h + 6, "#121318");
  drawPixelRectOutline(ctx, x - 2, y - 2, w + 4, h + 4, "#8C7D68");
  px(ctx, x, y, w, h, "#2E333E");
  drawPixelRectOutline(ctx, x, y, w, h, "#9C8454");

  dot(ctx, x + 2, y + 2, "#D4B678");
  dot(ctx, x + w - 3, y + 2, "#D4B678");
  dot(ctx, x + 2, y + h - 3, "#D4B678");
  dot(ctx, x + w - 3, y + h - 3, "#D4B678");

  px(ctx, x + 4, y + 4, w - 8, h - 8, open ? "#0B1915" : "#171B24");
  px(ctx, x + 4, y + 4, 2, h - 8, "#525C6E");
  px(ctx, x + w - 6, y + 4, 2, h - 8, "#525C6E");

  if (open) {
    glows.push({
      x: cx / scale,
      y: cy / scale,
      innerR: 2,
      outerR: 28,
      stops: [
        [0, "rgba(107, 255, 168, 0.14)"],
        [0.6, "rgba(255, 224, 110, 0.06)"],
        [1, "rgba(0, 0, 0, 0)"],
      ],
    });
    for (let i = 0; i < 2; i += 1) {
      const cyOff = Math.round(cy) - 3 + i * 5;
      drawPixelLine(ctx, cx - 6, cyOff - 2, cx, cyOff + 2, "#FFE472");
      drawPixelLine(ctx, cx, cyOff + 2, cx + 6, cyOff - 2, "#FFE472");
    }
  } else {
    for (let bx = x + 8; bx < x + w - 7; bx += 5) {
      px(ctx, bx, y + 4, 2, h - 8, "#485264");
      px(ctx, bx, y + 4, 1, h - 8, "#6A768C");
    }
    px(ctx, x + 4, Math.round(cy) - 1, w - 8, 2, "#353D4B");
  }
}

// ============================================================================
// Frayed Pixel-Art Heraldic Banners, Cathedral Arches, Sconces & Braziers
// ============================================================================

function drawPixelWallBannersAndArches(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  palette: BiomePalette,
  pixelW: number,
  rng: () => number,
): void {
  const centerX = Math.round(pixelW * 0.5);
  const hasNorthDoor = desc.doors.some((d) => d.dir === "north");

  // Chest Room: row of hooded stone acolyte niches along the north wall (ref-08!)
  if (desc.kind === "chest") {
    const nicheXs = [centerX - 41, centerX - 26, centerX + 26, centerX + 41];
    for (const nx of nicheXs) {
      if (hasNorthDoor && Math.abs(nx - centerX) < Math.round(1.6 * TEXELS_PER_TILE)) {
        continue;
      }
      drawPixelHoodedAcolyteNiche(ctx, nx, Math.round(0.96 * TEXELS_PER_TILE));
    }
  }

  // Boss / Proper Ornate Pointed Gothic North Arches + Carved Skull Spandrels (ref-06!)
  if (desc.kind === "boss" || desc.chamber === 2) {
    const startX = Math.round(2.2 * TEXELS_PER_TILE);
    const endX = pixelW - Math.round(2.2 * TEXELS_PER_TILE);
    const stepX =
      desc.kind === "boss" ? Math.round(2.2 * TEXELS_PER_TILE) : Math.round(2.6 * TEXELS_PER_TILE);
    const archRim = getCapInnerLipColor(palette);
    for (let ax = startX; ax < endX; ax += stepX) {
      if (hasNorthDoor && Math.abs(ax - centerX) < Math.round(2.2 * TEXELS_PER_TILE)) {
        continue;
      }
      const ay = Math.round(0.8 * TEXELS_PER_TILE);
      // Crisp `#0E0C12` outer dark shadow framing around pointed gothic arch voussoirs (ref-06!)
      px(ctx, ax - 9, ay + 1, 1, 11, INK);
      px(ctx, ax + 8, ay + 1, 1, 11, INK);
      px(ctx, ax - 8, ay - 1, 1, 2, INK);
      px(ctx, ax + 7, ay - 1, 1, 2, INK);
      px(ctx, ax - 6, ay - 4, 2, 1, INK);
      px(ctx, ax + 4, ay - 4, 2, 1, INK);
      px(ctx, ax - 4, ay - 6, 2, 1, INK);
      px(ctx, ax + 2, ay - 6, 2, 1, INK);
      px(ctx, ax - 2, ay - 7, 4, 1, INK);
      // Deep pointed gothic lancet arch recess
      px(ctx, ax - 7, ay + 1, 14, 11, "rgba(6, 5, 13, 0.88)");
      px(ctx, ax - 6, ay - 1, 12, 2, "rgba(6, 5, 13, 0.88)");
      px(ctx, ax - 4, ay - 3, 8, 2, "rgba(6, 5, 13, 0.88)");
      px(ctx, ax - 2, ay - 5, 4, 2, "rgba(6, 5, 13, 0.88)");
      px(ctx, ax - 1, ay - 6, 2, 1, "rgba(6, 5, 13, 0.88)");
      // Recessed stone masonry & central gothic lancet tracery rib + rose oculus
      px(ctx, ax - 5, ay + 2, 10, 9, "rgba(16, 18, 34, 0.48)");
      px(ctx, ax, ay - 3, 1, 14, "rgba(48, 58, 92, 0.62)");
      px(ctx, ax - 3, ay + 1, 7, 1, "rgba(48, 58, 92, 0.48)");
      dot(ctx, ax, ay - 2, archRim);
      // Double-beveled pointed stone arch voussoirs & sculpted keystone
      px(ctx, ax - 8, ay + 1, 1, 11, palette.brickDark);
      px(ctx, ax + 7, ay + 1, 1, 11, palette.brickDark);
      px(ctx, ax - 7, ay - 1, 1, 2, archRim);
      px(ctx, ax + 6, ay - 1, 1, 2, archRim);
      px(ctx, ax - 6, ay - 3, 2, 1, archRim);
      px(ctx, ax + 4, ay - 3, 2, 1, archRim);
      px(ctx, ax - 4, ay - 5, 2, 1, archRim);
      px(ctx, ax + 2, ay - 5, 2, 1, archRim);
      px(ctx, ax - 2, ay - 6, 4, 1, palette.brickLight);
      dot(ctx, ax, ay - 6, "#9CB0EC");

      // Boss arenas: carved stone skull medallion set into crisp dark-outlined spandrel between arches (ref-06!)
      if (desc.kind === "boss" && ax + Math.floor(stepX * 0.5) < endX - 10) {
        const mx = Math.round(ax + stepX * 0.5);
        const my = Math.round(0.95 * TEXELS_PER_TILE);
        if (!hasNorthDoor || Math.abs(mx - centerX) >= Math.round(2.2 * TEXELS_PER_TILE)) {
          px(ctx, mx - 5, my - 5, 10, 10, "rgba(6, 5, 14, 0.65)");
          px(ctx, mx - 4, my - 4, 8, 8, INK);
          px(ctx, mx - 3, my - 3, 6, 6, "#2A314C");
          px(ctx, mx - 2, my - 3, 4, 4, "#6676A6");
          px(ctx, mx - 2, my - 3, 4, 1, "#8A9CD0");
          px(ctx, mx - 1, my + 1, 2, 2, "#465278");
          dot(ctx, mx - 2, my - 1, "#0B0D18");
          dot(ctx, mx + 1, my - 1, "#0B0D18");
          dot(ctx, mx, my + 1, "#0B0D18");
        }
      }
    }
  }

  // Hanging iron chains on north wall in Black Powder Mine & The Forge
  if ((desc.chamber === 3 || desc.chamber === 5) && desc.kind !== "shop") {
    const startX = Math.round(5.2 * TEXELS_PER_TILE);
    const endX = pixelW - Math.round(5.0 * TEXELS_PER_TILE);
    const stepX = Math.round(4.5 * TEXELS_PER_TILE);
    for (let cx = startX; cx < endX; cx += stepX) {
      if (hasNorthDoor && Math.abs(cx - centerX) < Math.round(2.2 * TEXELS_PER_TILE)) {
        continue;
      }
      for (
        let cy = Math.round(0.55 * TEXELS_PER_TILE);
        cy < Math.round(1.45 * TEXELS_PER_TILE);
        cy += 3
      ) {
        px(ctx, cx - 1, cy, 2, 2, "#5E5A62");
        dot(ctx, cx, cy, INK);
        dot(ctx, cx - 1, cy, "#8A8690");
      }
    }
  }

  if (desc.kind === "shop") {
    return;
  }

  // Wider, richer frayed pixel-art heraldic banners w/ golden tassel fringe & swallowtail notches (ref-01, ref-06!)
  const keepBannerPalette = [
    palette.bannerColors[0],
    palette.bannerColors[1],
    palette.bannerColors[2],
    palette.chamber === 1 ? "#4C5E46" : palette.bannerColors[0],
  ];
  const torchLeftX = Math.round(3.5 * TEXELS_PER_TILE);
  const torchRightX = pixelW - Math.round(3.5 * TEXELS_PER_TILE);
  const slots = desc.kind === "boss" ? 8 : 7;
  for (let i = 0; i < slots; i += 1) {
    const frac = (i + 1) / (slots + 1);
    const bx = Math.round(2 * TEXELS_PER_TILE + frac * (pixelW - 4 * TEXELS_PER_TILE));
    if (hasNorthDoor && Math.abs(bx - centerX) < Math.round(2.1 * TEXELS_PER_TILE)) {
      continue;
    }
    if (Math.abs(bx - torchLeftX) < 10 || Math.abs(bx - torchRightX) < 10) {
      continue;
    }
    if (desc.kind === "chest" && Math.abs(bx - centerX) < 52) {
      continue;
    }

    const isRoyal = desc.kind === "boss" || desc.kind === "chest" || desc.kind === "shrine";
    const color = isRoyal
      ? i % 2 === 0
        ? "#8A1925"
        : "#6E131D"
      : (keepBannerPalette[i % keepBannerPalette.length] ?? "#7E2E36");
    const bw = desc.kind === "boss" ? 13 : isRoyal ? 12 : 10;
    const bh = desc.kind === "boss" ? 18 : isRoyal ? 16 : 15;
    const by = Math.round(0.48 * TEXELS_PER_TILE);
    const left = Math.round(bx - bw * 0.5);

    // Ornate iron & brass hanging crossbar with finials + crisp 1px wall drop shadow behind tattered banner
    px(ctx, left - 2, by, bw + 4, 2, "rgba(6, 4, 10, 0.58)");
    px(ctx, left, by + 1, bw + 2, bh - 1, "rgba(6, 4, 10, 0.44)");
    px(ctx, left - 3, by - 1, bw + 6, 1, "#5C5044");
    px(ctx, left - 2, by - 1, bw + 4, 1, "#7E6D58");
    dot(ctx, left - 3, by - 1, "#D8A842");
    dot(ctx, left + bw + 2, by - 1, "#D8A842");

    // 1px dark outline + cloth body with dramatic torn swallowtail notches & golden tassel fringe!
    const notchCenter = Math.floor(bw * 0.5);
    const frayShift = Math.floor(rng() * 2);
    for (let col = -1; col <= bw; col += 1) {
      const isEdge = col === -1 || col === bw;
      const distCenter = Math.abs(col - notchCenter);
      const colLen = isEdge
        ? bh - 1
        : bh -
          (distCenter === 0
            ? 4
            : distCenter === 1
              ? 2 + frayShift
              : distCenter === 2
                ? 1
                : rng() < 0.25
                  ? 1
                  : 0);

      for (let row = 0; row <= colLen; row += 1) {
        const px0 = left + col;
        const py0 = by + row;
        if (isEdge || row === colLen) {
          dot(ctx, px0, py0, INK);
        } else {
          dot(ctx, px0, py0, color);
          // Deep woven vertical cloth fold shading
          if (col === 0 || col === bw - 1) {
            dot(ctx, px0, py0, "rgba(0, 0, 0, 0.34)");
          } else if (col === 2 || col === bw - 3) {
            dot(ctx, px0, py0, "rgba(255, 244, 220, 0.16)");
          } else if (col === Math.floor(bw * 0.5)) {
            dot(ctx, px0, py0, "rgba(0, 0, 0, 0.14)");
          }
          // Gold edge piping on royal/boss banners
          if (isRoyal && (col === 1 || col === bw - 2) && row > 0 && row < colLen - 1) {
            dot(ctx, px0, py0, palette.rugTrimDark);
          }
          // Golden tassel fringe along frayed swallowtail bottom!
          if (row === colLen - 1 && (col & 1) === 0) {
            dot(ctx, px0, py0, isRoyal ? palette.rugTrim : "#C89B4C");
          }
        }
      }
    }

    // Woven 1px heraldic pixel crest (crown + bullet, bullet casing, or ancient gungeon runes)
    const sigil = isRoyal ? palette.rugTrim : "rgba(255, 238, 198, 0.64)";
    const sigilHi = isRoyal ? "#FFE07A" : "rgba(255, 248, 226, 0.78)";
    const cxSig = left + Math.floor(bw * 0.5);
    if (isRoyal) {
      // Pixel royal crown + bullet-skull emblem (ref-06!)
      px(ctx, cxSig - 3, by + 4, 6, 2, sigil);
      dot(ctx, cxSig - 3, by + 3, sigilHi);
      dot(ctx, cxSig - 1, by + 2, sigilHi);
      dot(ctx, cxSig, by + 2, sigilHi);
      dot(ctx, cxSig + 2, by + 3, sigilHi);
      px(ctx, cxSig - 2, by + 7, 4, 4, sigil);
      dot(ctx, cxSig - 1, by + 8, color);
      dot(ctx, cxSig + 1, by + 8, color);
    } else if (i % 3 === 0) {
      // Woven bullet crest with primer band
      px(ctx, cxSig - 1, by + 3, 2, 1, sigilHi);
      px(ctx, cxSig - 2, by + 4, 4, 6, sigil);
      px(ctx, cxSig - 2, by + 8, 4, 1, color);
      dot(ctx, cxSig - 1, by + 5, sigilHi);
    } else if (i % 3 === 1) {
      // Woven heraldic shield & cross-keys crest
      px(ctx, cxSig - 2, by + 3, 4, 5, sigil);
      px(ctx, cxSig - 1, by + 8, 2, 2, sigil);
      px(ctx, cxSig - 1, by + 4, 2, 3, color);
      dot(ctx, cxSig - 1, by + 5, sigilHi);
    } else {
      // Woven Gungeon rune glyphs (ref-01)
      px(ctx, cxSig - 2, by + 3, 4, 1, sigil);
      px(ctx, cxSig - 3, by + 5, 6, 1, sigilHi);
      px(ctx, cxSig - 2, by + 7, 4, 1, sigil);
      px(ctx, cxSig - 1, by + 9, 2, 1, sigil);
    }
  }
}

function drawPixelWallSconceBracket(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  palette: BiomePalette,
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (palette.chamber === 3) {
    // Black Powder Mine: caged amber cave lantern
    px(ctx, ix - 2, iy - 3, 5, 6, INK);
    px(ctx, ix - 2, iy - 2, 5, 1, "#5A5248");
    px(ctx, ix - 2, iy + 2, 5, 1, "#5A5248");
    px(ctx, ix - 1, iy - 1, 3, 3, "#FF941A");
    dot(ctx, ix, iy, "#FFF5B8");
    return;
  }

  px(ctx, ix - 2, iy - 1, 5, 5, INK);
  px(ctx, ix - 2, iy - 1, 5, 2, palette.chamber === 4 ? "#5098F0" : "#4E5564");
  px(ctx, ix - 1, iy + 1, 3, 3, "#323640");
  px(ctx, ix - 1, iy - 1, 3, 1, palette.torchAccent);
}

function drawPixelStandingBrazierBase(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  palette: BiomePalette,
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  drawPixelEllipse(ctx, ix, iy + 2, 4, 2, "rgba(6, 4, 8, 0.5)");
  px(ctx, ix - 3, iy - 2, 7, 4, INK);
  px(ctx, ix - 2, iy - 1, 5, 2, palette.chamber === 4 ? "#364A7A" : "#3E4452");
  px(ctx, ix - 2, iy - 1, 5, 1, palette.chamber === 4 ? "#84C8F8" : "#646E82");
  px(ctx, ix - 2, iy, 5, 1, palette.chamber === 2 || palette.chamber === 4 ? "#185888" : "#5E1E12");
}

// ============================================================================
// Non-Rectangular Void Cutouts, Chunky Weathered Pillars & Pits
// ============================================================================

function drawPixelNonRectVoidCutouts(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  palette: BiomePalette,
  pixelW: number,
  pixelH: number,
  scale: number,
  rng: () => number,
): void {
  const voidBoxes = desc.voidBoxes;
  if (!voidBoxes || voidBoxes.length === 0) {
    return;
  }
  const tile = desc.tileSize;
  const width = desc.cols * tile;
  const height = desc.rows * tile;
  const capThick = Math.round(0.52 * TEXELS_PER_TILE);

  for (const box of voidBoxes) {
    const touchesWest = box.x <= tile * 1.15;
    const touchesEast = box.x + box.w >= width - tile * 1.15;
    const touchesNorth = box.y <= tile * 1.65;
    const touchesSouth = box.y + box.h >= height - tile * 1.15;

    const bx = Math.round(box.x * scale);
    const by = Math.round(box.y * scale);
    const bw = Math.round(box.w * scale);
    const bh = Math.round(box.h * scale);

    const fillX = touchesWest ? 0 : bx;
    const fillY = touchesNorth ? 0 : by;
    const fillRight = touchesEast ? pixelW : bx + bw;
    const fillBottom = touchesSouth ? pixelH : by + bh;
    px(ctx, fillX, fillY, fillRight - fillX, fillBottom - fillY, palette.outerVoid);

    // Interior SOUTH-FACING edge -> full 2.5D masonry facade + cobble cap + dithered AO
    if (!touchesSouth) {
      const facadeH = Math.min(
        TEXELS_PER_TILE,
        Math.max(Math.round(TEXELS_PER_TILE * 0.72), Math.round(bh * 0.42)),
      );
      const facadeY = by + bh - facadeH;
      const wallX = touchesWest ? Math.round(0.45 * TEXELS_PER_TILE) : bx;
      const wallRight = touchesEast ? pixelW - Math.round(0.45 * TEXELS_PER_TILE) : bx + bw;
      const wallW = wallRight - wallX;

      drawDitheredAO(ctx, wallX, by + bh, wallW, 6, "south");
      drawPixelBrickFacade(ctx, wallX, facadeY, wallW, facadeH, palette, rng);
      drawPixelCobbleRow(ctx, wallX, facadeY - capThick, wallW, capThick, palette, 6, rng, "south");
      drawPixelRectOutline(ctx, wallX, facadeY, wallW, facadeH, INK);
    }

    // Interior NORTH-FACING edge -> cutaway dark stone cap strip
    if (!touchesNorth) {
      const capX = touchesWest ? Math.round(0.45 * TEXELS_PER_TILE) : bx;
      const capRight = touchesEast ? pixelW - Math.round(0.45 * TEXELS_PER_TILE) : bx + bw;
      drawPixelCobbleRow(ctx, capX, by, capRight - capX, capThick, palette, 6, rng, "north");
    }

    // Interior WEST-FACING edge -> vertical dark stone cap column + AO
    if (!touchesWest) {
      const colTop = touchesNorth ? 1 : by;
      const colBot = touchesSouth ? pixelH - Math.round(0.42 * TEXELS_PER_TILE) : by + bh;
      drawPixelCobbleColumn(ctx, bx, colTop, capThick, colBot - colTop, palette, 6, rng, "west");
      const aoTop = Math.max(Math.round(1.5 * TEXELS_PER_TILE), colTop);
      drawDitheredAO(ctx, bx - 4, aoTop, 4, Math.max(0, colBot - aoTop), "west");
    }

    // Interior EAST-FACING edge -> vertical dark stone cap column + AO
    if (!touchesEast) {
      const colTop = touchesNorth ? 1 : by;
      const colBot = touchesSouth ? pixelH - Math.round(0.42 * TEXELS_PER_TILE) : by + bh;
      const colX = bx + bw - capThick;
      drawPixelCobbleColumn(ctx, colX, colTop, capThick, colBot - colTop, palette, 6, rng, "east");
      const aoTop = Math.max(Math.round(1.5 * TEXELS_PER_TILE), colTop);
      drawDitheredAO(ctx, bx + bw, aoTop, 4, Math.max(0, colBot - aoTop), "east");
    }
  }
}

interface PillarDecorOptions {
  readonly roomKind: RoomKind;
  readonly pillarIndex: number;
  readonly scale: number;
  readonly glows: SoftGlow[];
  readonly floorClipX: number;
  readonly floorClipY: number;
  readonly floorClipW: number;
  readonly floorClipH: number;
}

function drawPixelPillarMiniBanner(
  ctx: CanvasRenderingContext2D,
  cx: number,
  topY: number,
  maxH: number,
  color: string,
  trimColor: string,
  isRoyal: boolean,
): void {
  const bw = isRoyal ? 9 : 7;
  const bh = Math.min(maxH, isRoyal ? 13 : 11);
  if (bh < 7) {
    return;
  }
  const left = Math.round(cx - bw * 0.5);
  const by = Math.round(topY);

  // Brass/iron crossbar
  px(ctx, left - 2, by - 1, bw + 4, 1, "#6C5E4E");
  dot(ctx, left - 2, by - 1, "#D8A842");
  dot(ctx, left + bw + 1, by - 1, "#D8A842");

  const mid = Math.floor(bw * 0.5);
  for (let col = -1; col <= bw; col += 1) {
    const isEdge = col === -1 || col === bw;
    const dist = Math.abs(col - mid);
    const colLen = isEdge ? bh - 1 : bh - (dist === 0 ? 3 : dist === 1 ? 1 : 0);
    for (let row = 0; row <= colLen; row += 1) {
      if (isEdge || row === colLen) {
        dot(ctx, left + col, by + row, INK);
      } else {
        dot(ctx, left + col, by + row, color);
        if (col === 0 || col === bw - 1) {
          dot(ctx, left + col, by + row, "rgba(0, 0, 0, 0.3)");
        } else if (isRoyal && (col === 1 || col === bw - 2) && row > 0 && row < colLen - 1) {
          dot(ctx, left + col, by + row, trimColor);
        }
        if (row === colLen - 1 && (col & 1) === 0) {
          dot(ctx, left + col, by + row, trimColor);
        }
      }
    }
  }
  // Tiny woven gold crest
  px(ctx, left + mid - 1, by + 2, 2, 4, trimColor);
  dot(ctx, left + mid, by + 1, "#FFE482");
}

function drawPixelPillarWithDamage(
  ctx: CanvasRenderingContext2D,
  pillar: TileRect,
  damageTier: number,
  palette: BiomePalette,
  rng: () => number,
  decor?: PillarDecorOptions,
): void {
  const px0 = pillar.col * TEXELS_PER_TILE;
  const py0 = pillar.row * TEXELS_PER_TILE;
  const pw = pillar.w * TEXELS_PER_TILE;
  const ph = pillar.h * TEXELS_PER_TILE;
  const facadeH = Math.min(Math.round(ph * 0.48), Math.round(TEXELS_PER_TILE * 0.9));
  const capH = ph - facadeH;

  // Grounded deep pixel-dithered contact AO shadow south & east of pillar base
  drawDitheredAO(ctx, px0 - 1, py0 + ph, pw + 3, 7, "south");
  px(ctx, px0, py0 + ph, pw + 1, 2, "rgba(4, 3, 8, 0.78)");
  drawDitheredAO(ctx, px0 + pw, py0 + 2, 4, ph, "east");
  px(ctx, px0 + pw, py0 + 2, 1, ph - 1, "rgba(4, 3, 8, 0.64)");

  // Dark recessed hollow stone top with inner bevel shadows (ref-05!)
  px(ctx, px0, py0, pw, capH, palette.capRecess);
  const rim = 4;
  if (pw > rim * 2 && capH > rim * 2) {
    // Subtle dark debris/stone texture inside recessed hollow cap
    px(ctx, px0 + rim, py0 + rim, pw - rim * 2, 1, "rgba(0, 0, 0, 0.55)");
    px(ctx, px0 + rim, py0 + rim, 1, capH - rim * 2, "rgba(0, 0, 0, 0.45)");
    for (let sx = px0 + rim + 1; sx < px0 + pw - rim - 1; sx += 3) {
      if (rng() < 0.35) {
        dot(ctx, sx, py0 + capH - rim - 1, "#201D24");
      }
    }
  }

  // Dark shadowed architectural slate stone capping framing all 4 edges of pillar top
  drawPixelCobbleRow(ctx, px0, py0, pw, rim, palette, 6, rng, "pillar");
  drawPixelCobbleRow(ctx, px0, py0 + capH - rim, pw, rim, palette, 6, rng, "south");
  if (capH > rim * 2 + 1) {
    drawPixelCobbleColumn(ctx, px0, py0 + rim, rim, capH - rim * 2, palette, 6, rng, "west");
    drawPixelCobbleColumn(
      ctx,
      px0 + pw - rim,
      py0 + rim,
      rim,
      capH - rim * 2,
      palette,
      6,
      rng,
      "east",
    );
  }

  // Biome-authentic pillar south face
  const faceY = py0 + capH;
  if (palette.chamber === 3) {
    // Black Powder Mine: heavy timber-boarded wooden pillar with iron corner rivets (ref-11!)
    px(ctx, px0, faceY, pw, facadeH, "#381B08");
    const planks = Math.max(4, Math.floor(pw / 4));
    const plankW = Math.floor(pw / planks);
    for (let i = 0; i < planks; i += 1) {
      const lx = px0 + i * plankW;
      const lw = i === planks - 1 ? px0 + pw - lx : plankW;
      px(ctx, lx, faceY + 1, Math.max(1, lw - 1), facadeH - 2, i % 2 === 0 ? "#824618" : "#6A3610");
      px(ctx, lx, faceY + 1, Math.max(1, lw - 2), 1, "#A85E24");
      if (facadeH >= 8) {
        dot(ctx, lx + 1, faceY + Math.floor(facadeH * 0.5), "#4A240C");
      }
    }
    // Iron straps top & bottom
    px(ctx, px0 + 1, faceY + 2, pw - 2, 2, "#3E3C38");
    px(ctx, px0 + 1, faceY + facadeH - 3, pw - 2, 2, "#3E3C38");
    dot(ctx, px0 + 2, faceY + 2, "#86827A");
    dot(ctx, px0 + pw - 3, faceY + 2, "#86827A");
    dot(ctx, px0 + 2, faceY + facadeH - 3, "#86827A");
    dot(ctx, px0 + pw - 3, faceY + facadeH - 3, "#86827A");
  } else {
    drawPixelBrickFacade(ctx, px0, faceY, pw, facadeH, palette, rng);
  }

  // Chamber 4 Hollow: carved stone skull relief on pillar face (ref-12!)
  if (palette.chamber === 4 && pw >= Math.round(1.4 * TEXELS_PER_TILE)) {
    const sx = Math.round(px0 + pw * 0.5);
    const sy = Math.round(faceY + facadeH * 0.5);
    px(ctx, sx - 5, sy - 4, 10, 8, INK);
    px(ctx, sx - 4, sy - 4, 8, 7, "#485470");
    px(ctx, sx - 3, sy - 4, 6, 2, "#7486AA");
    // Dark hollow eye sockets, nose & jaw teeth
    px(ctx, sx - 3, sy - 1, 2, 2, "#0C1028");
    px(ctx, sx + 1, sy - 1, 2, 2, "#0C1028");
    dot(ctx, sx, sy + 1, "#0C1028");
    dot(ctx, sx - 2, sy + 3, "#0C1028");
    dot(ctx, sx, sy + 3, "#0C1028");
    dot(ctx, sx + 2, sy + 3, "#0C1028");
  }

  // Directional NW warm catchlight vs SE deep shadow contrast
  const [litR, litG, litB] = palette.torchGlowRgb.core;
  const [midR, midG, midB] = palette.torchGlowRgb.mid;
  px(
    ctx,
    px0 + 1,
    py0 + 1,
    pw - 3,
    1,
    `rgba(${String(litR)}, ${String(litG)}, ${String(litB)}, 0.2)`,
  );
  px(
    ctx,
    px0 + 1,
    py0 + 1,
    1,
    ph - 2,
    `rgba(${String(litR)}, ${String(litG)}, ${String(litB)}, 0.18)`,
  );
  px(
    ctx,
    px0 + 1,
    faceY + 1,
    Math.max(4, Math.floor(pw * 0.42)),
    Math.max(1, facadeH - 2),
    `rgba(${String(midR)}, ${String(midG)}, ${String(midB)}, 0.12)`,
  );
  // Cap-overhang shadow lip & east shade
  px(ctx, px0 + 1, faceY, pw - 2, 1, "rgba(6, 4, 12, 0.54)");
  px(
    ctx,
    px0 + pw - Math.max(4, Math.floor(pw * 0.36)) - 1,
    faceY + 1,
    Math.max(4, Math.floor(pw * 0.36)),
    Math.max(1, facadeH - 2),
    "rgba(8, 6, 16, 0.26)",
  );
  px(ctx, px0 + pw - 3, py0 + 1, 2, ph - 2, "rgba(8, 6, 16, 0.34)");
  drawPixelRectOutline(ctx, px0, py0, pw, ph, INK);

  // Interior pillar wall sconces, hanging banners, gothic arches & downward floor light pools!
  if (decor && pw >= 22 && facadeH >= 10) {
    const isBossPillar = decor.roomKind === "boss";
    const isMinePillar = palette.chamber === 3;
    const flip = (decor.pillarIndex & 1) === 1;
    const sconceX =
      pw >= 28 ? Math.round(flip ? px0 + pw * 0.28 : px0 + pw * 0.72) : Math.round(px0 + pw * 0.5);
    const bannerX = Math.round(flip ? px0 + pw * 0.72 : px0 + pw * 0.28);
    const sconceY = Math.round(faceY + Math.min(facadeH - 4, Math.max(5, facadeH * 0.52)));

    if (isBossPillar && (palette.chamber === 1 || palette.chamber === 2)) {
      // Gothic pointed arch recess + tall crimson-and-gold banner + warm flickering brazier sconce!
      if (pw >= 28) {
        const archRim = getCapInnerLipColor(palette);
        px(ctx, bannerX - 5, faceY + 2, 10, Math.max(4, facadeH - 3), "rgba(7, 6, 14, 0.72)");
        px(ctx, bannerX - 4, faceY + 1, 8, 2, "rgba(7, 6, 14, 0.72)");
        px(ctx, bannerX - 5, faceY + 1, 1, Math.max(4, facadeH - 2), archRim);
        px(ctx, bannerX + 4, faceY + 1, 1, Math.max(4, facadeH - 2), archRim);
        drawPixelPillarMiniBanner(ctx, bannerX, faceY + 2, facadeH - 1, "#8A1925", "#D8A642", true);
      }

      // Warm firelight bounce onto cool gothic slate pillar bricks & floor below
      applySconceMasonryBounce(
        ctx,
        [[sconceX, sconceY]],
        px0 + 1,
        faceY + 1,
        pw - 2,
        facadeH - 2,
        palette,
        {
          core: [255, 214, 106],
          mid: [255, 134, 34],
        },
      );
      drawPixelWallSconceBracket(ctx, sconceX, sconceY, palette);
      px(ctx, sconceX - 1, sconceY - 4, 3, 3, "#FF7E1E");
      px(ctx, sconceX - 1, sconceY - 5, 2, 2, "#FFD24C");
      dot(ctx, sconceX, sconceY - 4, "#FFF8C8");

      applyPixelSteppedLightPool(
        ctx,
        sconceX,
        py0 + ph + 7,
        21,
        14,
        [255, 206, 98],
        [255, 134, 34],
        [210, 74, 16],
        0.25,
        decor.floorClipX,
        decor.floorClipY,
        decor.floorClipW,
        decor.floorClipH,
      );
      // Tiny tight flame-wick spark only (ZERO wide blurry yellow blob washing over pillar bricks!)
      decor.glows.push({
        x: sconceX / decor.scale,
        y: (sconceY - 3) / decor.scale,
        innerR: 1,
        outerR: 20,
        blend: "screen",
        stops: [
          [0, "rgba(255, 198, 78, 0.12)"],
          [1, "rgba(255, 124, 28, 0)"],
        ],
      });
    } else if (isMinePillar) {
      // Black Powder Mine: warm brass caged lantern mounted on timber pillar face (ref-11!)
      const lanternX = Math.round(px0 + pw * 0.5);
      applySconceMasonryBounce(
        ctx,
        [[lanternX, sconceY]],
        px0 + 1,
        faceY + 1,
        pw - 2,
        facadeH - 2,
        palette,
      );
      drawPixelWallSconceBracket(ctx, lanternX, sconceY, palette);
      applyPixelSteppedLightPool(
        ctx,
        lanternX,
        py0 + ph + 6,
        20,
        14,
        [255, 208, 102],
        [255, 144, 30],
        [196, 80, 14],
        0.25,
        decor.floorClipX,
        decor.floorClipY,
        decor.floorClipW,
        decor.floorClipH,
      );
      decor.glows.push({
        x: lanternX / decor.scale,
        y: sconceY / decor.scale,
        innerR: 1,
        outerR: 18,
        blend: "screen",
        stops: [
          [0, "rgba(255, 194, 72, 0.12)"],
          [1, "rgba(196, 78, 14, 0)"],
        ],
      });
    } else if (palette.chamber === 1 || palette.chamber === 2) {
      // Keep & Proper interior pillars: flickering wall sconce + hanging heraldic banner (visible at 1.74x zoom!)
      if (pw >= 28) {
        const bannerColor =
          palette.bannerColors[decor.pillarIndex % palette.bannerColors.length] ?? "#7E2E36";
        drawPixelPillarMiniBanner(
          ctx,
          bannerX,
          faceY + 2,
          facadeH - 1,
          bannerColor,
          palette.rugTrim,
          false,
        );
      }
      applySconceMasonryBounce(
        ctx,
        [[sconceX, sconceY]],
        px0 + 1,
        faceY + 1,
        pw - 2,
        facadeH - 2,
        palette,
      );
      drawPixelWallSconceBracket(ctx, sconceX, sconceY, palette);
      const [cr, cg, cb] = palette.torchGlowRgb.core;
      const [mr, mg, mb] = palette.torchGlowRgb.mid;
      const [or, og, ob] = palette.torchGlowRgb.outer;
      px(ctx, sconceX - 1, sconceY - 4, 3, 3, palette.torchAccent);
      dot(ctx, sconceX, sconceY - 4, "#FFF8C8");

      applyPixelSteppedLightPool(
        ctx,
        sconceX,
        py0 + ph + 6,
        20,
        14,
        [cr, cg, cb],
        [mr, mg, mb],
        [or, og, ob],
        0.24,
        decor.floorClipX,
        decor.floorClipY,
        decor.floorClipW,
        decor.floorClipH,
      );
      decor.glows.push({
        x: sconceX / decor.scale,
        y: (sconceY - 3) / decor.scale,
        innerR: 1,
        outerR: 18,
        blend: "screen",
        stops: [
          [0, `rgba(${String(cr)}, ${String(cg)}, ${String(cb)}, 0.12)`],
          [1, `rgba(${String(or)}, ${String(og)}, ${String(ob)}, 0)`],
        ],
      });
    }
  }

  // Bullet-chipped pillar damage craters, pixel cracks & floor masonry rubble (ref-05!)
  if (damageTier > 0) {
    const clampedTier = Math.min(3, Math.floor(damageTier));
    const chipRng = createSeededRng((pillar.col * 73856093) ^ (pillar.row * 19349663) ^ 0x51a7);
    const craterCount = clampedTier * 3;

    for (let i = 0; i < craterCount; i += 1) {
      const cx = px0 + 2 + Math.floor(chipRng() * Math.max(4, pw - 6));
      const cy = faceY + 2 + Math.floor(chipRng() * Math.max(3, facadeH - 5));
      const cw = 2 + Math.floor(chipRng() * 2);
      const ch = 1 + Math.floor(chipRng() * 2);
      px(ctx, cx, cy, cw, ch, "#0E090C");
      px(ctx, cx, cy + ch, cw + 1, 1, palette.capLight);
      if (clampedTier >= 2 && i % 2 === 0) {
        drawSteppedPixelCrack(
          ctx,
          cx + 1,
          cy + 1,
          4,
          "#120A0C",
          palette.capMid,
          chipRng,
          px0 + 1,
          faceY + 1,
          pw - 2,
          facadeH - 2,
        );
      }
    }

    // Tier 2+: bitten corner notches out of cobble cap rim
    if (clampedTier >= 2) {
      px(ctx, px0 + 1, faceY - 2, 3, 2, palette.brickMortar);
      if (clampedTier >= 3) {
        px(ctx, px0 + pw - 5, faceY - 2, 4, 3, palette.brickMortar);
      }
    }

    // Scattered masonry rubble flecks on floor around pillar base
    const fleckCount = clampedTier * 5;
    for (let i = 0; i < fleckCount; i += 1) {
      const fx = px0 - 2 + Math.floor(chipRng() * (pw + 4));
      const fy = py0 + ph + 1 + Math.floor(chipRng() * 6);
      const fs = 1 + (chipRng() < 0.45 ? 1 : 0);
      px(
        ctx,
        fx,
        fy,
        fs,
        1,
        i % 3 === 0 ? palette.brickLight : i % 3 === 1 ? palette.capMid : palette.brickDark,
      );
      if (fs > 1) {
        dot(ctx, fx, fy + 1, "#120B0D");
      }
    }
  }
}

function drawPixelPit(
  ctx: CanvasRenderingContext2D,
  pit: TileRect,
  palette: BiomePalette,
  scale: number,
  glows: SoftGlow[],
  rng: () => number,
): void {
  const px0 = pit.col * TEXELS_PER_TILE;
  const py0 = pit.row * TEXELS_PER_TILE;
  const pw = pit.w * TEXELS_PER_TILE;
  const ph = pit.h * TEXELS_PER_TILE;

  // 1. Hand-crafted ragged chipped floor coping lip around all 4 edges + scattered rim pebbles
  const curbBase = palette.pitCurb;
  const curbHi = palette.pitCurbHi;
  const curbDark = palette.pitBrickDark;

  // Outer recessed crack shadow under coping
  px(ctx, px0 - 3, py0 - 3, pw + 6, ph + 6, "rgba(6, 4, 10, 0.56)");
  px(ctx, px0 - 2, py0 - 2, pw + 4, ph + 4, curbDark);

  // Irregular chipped stone / timber coping slabs along north & south rims
  for (let cx = px0 - 2; cx < px0 + pw + 2;) {
    const sw = Math.min(px0 + pw + 2 - cx, 5 + Math.floor(rng() * 4));
    // North floor lip (chipped overhang into chasm)
    px(ctx, cx, py0 - 2, Math.max(1, sw - 1), 2, rng() < 0.4 ? curbHi : curbBase);
    dot(ctx, cx + sw - 1, py0 - 2, INK);
    if (rng() < 0.32 && sw >= 4) {
      // Ragged chipped floor tooth overhanging the pit top
      px(ctx, cx + 1, py0, Math.max(1, sw - 3), 1, curbBase);
    }
    // South floor lip (catches subtle top rim bevel light!)
    px(ctx, cx, py0 + ph, Math.max(1, sw - 1), 2, rng() < 0.45 ? curbHi : curbBase);
    px(ctx, cx, py0 + ph, Math.max(1, sw - 1), 1, curbHi);
    dot(ctx, cx + sw - 1, py0 + ph + 1, INK);
    cx += sw;
  }

  // Irregular chipped stone coping slabs along west & east rims
  for (let cy = py0; cy < py0 + ph;) {
    const sh = Math.min(py0 + ph - cy, 5 + Math.floor(rng() * 4));
    px(ctx, px0 - 2, cy, 2, Math.max(1, sh - 1), curbBase);
    dot(ctx, px0 - 1, cy, curbHi);
    px(ctx, px0 + pw, cy, 2, Math.max(1, sh - 1), curbBase);
    dot(ctx, px0 + pw, cy, curbHi);
    cy += sh;
  }

  // Scattered chipped floor pebbles & dust near the chasm rim
  const pebbleCount = Math.max(5, Math.floor((pw + ph) / 14));
  for (let i = 0; i < pebbleCount; i += 1) {
    const side = i % 4;
    let rx: number;
    let ry: number;
    if (side === 0) {
      rx = px0 + Math.floor(rng() * pw);
      ry = py0 - 3 - Math.floor(rng() * 2);
    } else if (side === 1) {
      rx = px0 + Math.floor(rng() * pw);
      ry = py0 + ph + 2 + Math.floor(rng() * 2);
    } else if (side === 2) {
      rx = px0 - 4 - Math.floor(rng() * 2);
      ry = py0 + Math.floor(rng() * ph);
    } else {
      rx = px0 + pw + 2 + Math.floor(rng() * 2);
      ry = py0 + Math.floor(rng() * ph);
    }
    dot(ctx, rx, ry, rng() < 0.5 ? curbHi : curbBase);
    dot(ctx, rx, ry + 1, "rgba(6, 4, 10, 0.55)");
  }

  // Chamber 5 The Forge: incandescent pixel lava pit with chipped obsidian lip & volcanic drop wall
  if (palette.chamber === 5) {
    glows.push({
      x: (px0 + pw * 0.5) / scale,
      y: (py0 + ph * 0.5) / scale,
      innerR: (Math.min(pw, ph) * 0.2) / scale,
      outerR: (Math.max(pw, ph) * 0.58) / scale,
      blend: "screen",
      stops: [
        [0, "rgba(255, 128, 24, 0.14)"],
        [0.55, "rgba(232, 54, 12, 0.06)"],
        [1, "rgba(200, 28, 0, 0)"],
      ],
    });

    px(ctx, px0, py0, pw, ph, "#F82800");
    for (let ly = py0 + 4; ly < py0 + ph - 3; ly += 5) {
      for (let lx = px0 + 3; lx < px0 + pw - 6; lx += 9) {
        px(ctx, lx + Math.floor(rng() * 3), ly, 4 + Math.floor(rng() * 5), 3, "#F87800");
      }
    }
    for (let i = 0; i < Math.max(4, Math.floor((pw * ph) / 200)); i += 1) {
      const vx = px0 + 3 + Math.floor(rng() * Math.max(2, pw - 9));
      const vy = py0 + 6 + Math.floor(rng() * Math.max(2, ph - 10));
      px(ctx, vx, vy, 3 + Math.floor(rng() * 4), 1, "#F8F808");
    }
    for (let i = 0; i < Math.max(2, Math.floor((pw * ph) / 340)); i += 1) {
      const ox = px0 + 4 + Math.floor(rng() * Math.max(3, pw - 10));
      const oy = py0 + 7 + Math.floor(rng() * Math.max(3, ph - 11));
      px(ctx, ox, oy, 4 + Math.floor(rng() * 4), 2 + Math.floor(rng() * 2), "#2A0E12");
    }

    const dropH = Math.min(Math.round(ph * 0.38), 12);
    px(ctx, px0, py0, pw, dropH, "#1D090A");
    const rowH = Math.max(3, Math.floor(dropH * 0.5));
    for (let r = 0; r < 2; r += 1) {
      for (let bx = px0 - r * 3; bx < px0 + pw; bx += 7) {
        const rx = Math.max(px0 + 1, bx + 1);
        const rw = Math.min(px0 + pw - 1, bx + 6) - rx;
        if (rw >= 2) {
          px(
            ctx,
            rx,
            py0 + r * rowH + 1,
            rw,
            Math.max(2, rowH - 1),
            r === 0 ? "#4C1914" : "#300E0C",
          );
        }
      }
    }
    // Molten underglow on north drop lip + dark obsidian side bevels
    px(ctx, px0, py0 + dropH - 1, pw, 1, "#E84414");
    px(ctx, px0, py0, 2, ph, "rgba(24, 6, 8, 0.72)");
    px(ctx, px0 + pw - 2, py0, 2, ph, "rgba(24, 6, 8, 0.72)");
    drawPixelRectOutline(ctx, px0, py0, pw, ph, INK);
    return;
  }

  // 2. Chambers 1-4: Multi-layer stepped gradient abyss (#2A2430 -> #18141E -> #0C0A12 -> #050408)
  const abyssBands: readonly [string, string, string, string] =
    palette.chamber === 2
      ? ["#1E2536", "#121724", "#0A0D16", "#04060C"]
      : palette.chamber === 3
        ? ["#29201A", "#19130F", "#0E0A08", "#050404"]
        : palette.chamber === 4
          ? ["#172146", "#0E1532", "#080C20", "#030510"]
          : ["#2A2430", "#18141E", "#0C0A12", "#050408"];

  const dropH = Math.min(Math.round(ph * 0.52), 16);
  const abyssY = py0 + dropH;
  const abyssH = Math.max(1, ph - dropH);

  // Fill deepest abyss base
  px(ctx, px0, py0, pw, ph, abyssBands[3]);

  // Paint stepped receding gradient abyss with 2x2 Bayer pixel dither transitions!
  for (let dy = 0; dy < abyssH; dy += 1) {
    const t = dy / Math.max(1, abyssH - 1);
    const py = abyssY + dy;
    const bayerRow = BAYER_2X2[py & 1];
    for (let dx = 0; dx < pw; dx += 1) {
      const px1 = px0 + dx;
      const thr = bayerRow ? (bayerRow[px1 & 1] ?? 0.5) : 0.5;
      // Darken slightly near left/right chasm side walls for cylindrical depth
      const sideDist = Math.min(dx, pw - 1 - dx);
      const sideBias = sideDist < 3 ? (3 - sideDist) * 0.14 : 0;
      const depth = t + sideBias;
      let col: string;
      if (depth < 0.22) {
        col = abyssBands[0];
      } else if (depth < 0.34) {
        col = (depth - 0.22) / 0.12 > thr ? abyssBands[1] : abyssBands[0];
      } else if (depth < 0.56) {
        col = abyssBands[1];
      } else if (depth < 0.7) {
        col = (depth - 0.56) / 0.14 > thr ? abyssBands[2] : abyssBands[1];
      } else if (depth < 0.86) {
        col = abyssBands[2];
      } else {
        col = (depth - 0.86) / 0.14 > thr ? abyssBands[3] : abyssBands[2];
      }
      dot(ctx, px1, py, col);
    }
  }

  // 3. North receding chasm wall: 3 courses of dark masonry (or timber cross-beams in Mine!)
  px(ctx, px0, py0, pw, dropH, "#0F0C14");
  if (palette.chamber === 3) {
    // Black Powder Mine: heavy horizontal timber cross-beams + vertical struts over dark coal rock!
    const rockRows = [
      { y: py0 + 1, h: Math.max(3, Math.floor(dropH * 0.34)), tone: "#36281E" },
      {
        y: py0 + 1 + Math.max(3, Math.floor(dropH * 0.34)),
        h: Math.max(3, Math.floor(dropH * 0.34)),
        tone: "#251A13",
      },
      {
        y: py0 + 1 + Math.max(6, Math.floor(dropH * 0.68)),
        h: Math.max(2, dropH - Math.max(6, Math.floor(dropH * 0.68)) - 1),
        tone: "#18100C",
      },
    ];
    for (let r = 0; r < rockRows.length; r += 1) {
      const rr = rockRows[r];
      if (!rr || rr.h <= 0) {
        continue;
      }
      for (let bx = px0 - (r % 2) * 3; bx < px0 + pw; bx += 7) {
        const rx = Math.max(px0 + 1, bx + 1);
        const rw = Math.min(px0 + pw - 1, bx + 6) - rx;
        if (rw >= 2) {
          px(ctx, rx, rr.y, rw, Math.max(1, rr.h - 1), rr.tone);
        }
      }
    }
    // Horizontal oak shoring cross-beams with iron rivets
    px(ctx, px0 + 1, py0 + 1, pw - 2, 3, "#583216");
    px(ctx, px0 + 1, py0 + 1, pw - 2, 1, "#7A4822");
    px(ctx, px0 + 1, py0 + 3, pw - 2, 1, "#2A1508");
    if (dropH >= 11) {
      const midBeamY = py0 + Math.floor(dropH * 0.56);
      px(ctx, px0 + 1, midBeamY, pw - 2, 3, "#3D2210");
      px(ctx, px0 + 1, midBeamY, pw - 2, 1, "#543018");
      px(ctx, px0 + 1, midBeamY + 2, pw - 2, 1, "#1B0E06");
    }
    // Vertical timber pit struts descending into the mine shaft
    for (let sx = px0 + 6; sx < px0 + pw - 5; sx += 14) {
      px(ctx, sx, py0 + 1, 3, dropH + 2, "#381E0E");
      px(ctx, sx, py0 + 1, 1, dropH + 1, "#5C361A");
      dot(ctx, sx + 1, py0 + 2, "#868078");
      if (dropH >= 11) {
        dot(ctx, sx + 1, py0 + Math.floor(dropH * 0.56) + 1, "#6A645E");
      }
    }
  } else {
    // Chambers 1, 2, 4: 3 receding progressively darker stone masonry courses
    const courses = dropH >= 12 ? 3 : 2;
    const courseTones: readonly string[] = [palette.pitBrick, palette.pitBrickDark, abyssBands[0]];
    const courseHi: readonly string[] = [palette.pitCurb, palette.pitBrick, palette.pitBrickDark];
    let curY = py0 + 1;
    for (let r = 0; r < courses; r += 1) {
      const remaining = py0 + dropH - curY;
      const ch = r === courses - 1 ? remaining : Math.max(3, Math.floor(dropH / courses));
      const brickH = Math.max(2, ch - 1);
      const stagger = (r % 2) * 4 + r;
      let bx = px0 - stagger;
      while (bx < px0 + pw) {
        const bw = 6 + Math.floor(rng() * 4);
        const rx = Math.max(px0 + 1, bx + 1);
        const rw = Math.min(px0 + pw - 1, bx + bw) - rx;
        if (rw >= 2 && brickH >= 1) {
          const base = courseTones[r] ?? palette.pitBrickDark;
          const hi = courseHi[r] ?? palette.pitBrickDark;
          px(ctx, rx, curY, rw, brickH, base);
          if (r < 2) {
            px(ctx, rx, curY, rw, 1, hi);
          }
          // Chipped mortar corner
          if (rw >= 4) {
            dot(ctx, rx, curY, "#0F0C14");
            dot(ctx, rx + rw - 1, curY, "#0F0C14");
          }
        }
        bx += bw;
      }
      curY += ch;
    }
  }

  // Deep shadow right beneath north floor lip overhang
  px(ctx, px0 + 1, py0, pw - 2, 1, "rgba(4, 3, 8, 0.78)");

  // 4. Vertical side-edge bevel shading descending along west & east inner chasm walls
  const sideBevelW = Math.min(3, Math.floor(pw * 0.14));
  for (let s = 0; s < sideBevelW; s += 1) {
    const shade = s === 0 ? palette.pitBrickDark : s === 1 ? abyssBands[0] : abyssBands[1];
    px(ctx, px0 + 1 + s, py0 + 1, 1, ph - 2, shade);
    px(ctx, px0 + pw - 2 - s, py0 + 1, 1, ph - 2, shade);
  }
  // Subtle broken side stone seams
  for (let sy = py0 + 4; sy < py0 + ph - 3; sy += 6) {
    px(ctx, px0 + 1, sy, sideBevelW, 1, "#0B0910");
    px(ctx, px0 + pw - 1 - sideBevelW, sy, sideBevelW, 1, "#0B0910");
  }

  // Soft pixel-dithered chasm shadow fading from masonry base into abyss
  drawDitheredAO(ctx, px0 + 1, py0 + dropH - 1, pw - 2, 5, "south");
  drawPixelRectOutline(ctx, px0, py0, pw, ph, INK);
}

// ============================================================================
// Secret Wall & Doorways (Gargoyle Lintel ref-01 & Horned Boss Skull ref-06)
// ============================================================================

function drawPixelSecretWallMark(
  ctx: CanvasRenderingContext2D,
  secretWall: RoomSecretWallDescriptor,
  pixelW: number,
  pixelH: number,
  scale: number,
  palette: BiomePalette,
  glows: SoftGlow[],
): void {
  if (!secretWall.revealed && !secretWall.opened) {
    return;
  }
  const cx = Math.round(pixelW * 0.5);
  const cy = Math.round((1.5 * TEXELS_PER_TILE + (pixelH - TEXELS_PER_TILE)) * 0.5);
  let x: number;
  let y: number;
  let w: number;
  let h: number;

  if (secretWall.dir === "north") {
    x = cx - TEXELS_PER_TILE;
    y = Math.round(0.5 * TEXELS_PER_TILE);
    w = TEXELS_PER_TILE * 2;
    h = TEXELS_PER_TILE;
  } else if (secretWall.dir === "south") {
    x = cx - TEXELS_PER_TILE;
    y = pixelH - TEXELS_PER_TILE;
    w = TEXELS_PER_TILE * 2;
    h = Math.round(0.6 * TEXELS_PER_TILE);
  } else if (secretWall.dir === "west") {
    x = Math.round(0.45 * TEXELS_PER_TILE);
    y = cy - TEXELS_PER_TILE;
    w = Math.round(0.6 * TEXELS_PER_TILE);
    h = TEXELS_PER_TILE * 2;
  } else {
    x = pixelW - Math.round(1.05 * TEXELS_PER_TILE);
    y = cy - TEXELS_PER_TILE;
    w = Math.round(0.6 * TEXELS_PER_TILE);
    h = TEXELS_PER_TILE * 2;
  }

  if (secretWall.opened) {
    px(ctx, x, y, w, h, "#0E0A10");
    drawPixelRectOutline(ctx, x, y, w, h, palette.capMid);
    glows.push({
      x: (x + w * 0.5) / scale,
      y: (y + h * 0.5) / scale,
      innerR: 2,
      outerR: (0.7 * TEXELS_PER_TILE) / scale,
      stops: [
        [0, "rgba(255, 214, 96, 0.14)"],
        [1, "rgba(255, 214, 96, 0)"],
      ],
    });
    const rubblePts: readonly (readonly [number, number])[] = [
      [x - 3, y + h - 2],
      [x + w + 1, y + h - 3],
      [x + 2, y + h + 1],
      [x + w - 5, y + h + 1],
    ];
    for (const [rx, ry] of rubblePts) {
      px(ctx, rx, ry, 3, 2, palette.capDark);
      dot(ctx, rx, ry, palette.brickLight);
    }
  } else {
    const mx = Math.round(x + w * 0.5);
    const my = Math.round(y + h * 0.5);
    drawPixelLine(ctx, mx - 6, my - 5, mx - 2, my - 1, "#0A0708");
    drawPixelLine(ctx, mx - 2, my - 1, mx + 2, my + 2, "#0A0708");
    drawPixelLine(ctx, mx + 2, my + 2, mx + 7, my + 5, "#0A0708");
    drawPixelLine(ctx, mx - 2, my - 1, mx - 4, my + 5, "#0A0708");
    drawPixelLine(ctx, mx + 2, my + 2, mx + 6, my - 4, "#0A0708");
    // Subtle pale fissure catchlight
    drawPixelLine(ctx, mx - 5, my - 5, mx + 6, my + 4, "rgba(255, 224, 150, 0.48)");
  }
}

function drawPixelDoorway(
  ctx: CanvasRenderingContext2D,
  dir: Direction,
  locked: boolean,
  isBossDoor: boolean,
  pixelW: number,
  pixelH: number,
  scale: number,
  palette: BiomePalette,
  glows: SoftGlow[],
): void {
  const doorSpan = Math.round(2.4 * TEXELS_PER_TILE);
  const cx = Math.round(pixelW * 0.5);
  const cy = Math.round((1.5 * TEXELS_PER_TILE + (pixelH - TEXELS_PER_TILE)) * 0.5);
  let x: number;
  let y: number;
  let w: number;
  let h: number;

  if (dir === "north") {
    x = Math.round(cx - doorSpan * 0.5);
    y = 2;
    w = doorSpan;
    h = Math.round(1.4 * TEXELS_PER_TILE);
  } else if (dir === "south") {
    x = Math.round(cx - doorSpan * 0.5);
    y = pixelH - TEXELS_PER_TILE;
    w = doorSpan;
    h = Math.round(0.72 * TEXELS_PER_TILE);
  } else if (dir === "west") {
    x = Math.round(0.25 * TEXELS_PER_TILE);
    y = Math.round(cy - doorSpan * 0.5);
    w = Math.round(0.75 * TEXELS_PER_TILE);
    h = doorSpan;
  } else {
    x = pixelW - TEXELS_PER_TILE;
    y = Math.round(cy - doorSpan * 0.5);
    w = Math.round(0.75 * TEXELS_PER_TILE);
    h = doorSpan;
  }

  px(ctx, x - 2, y, w + 4, h, isBossDoor ? "#4C181E" : "#3A3638");
  drawPixelRectOutline(ctx, x - 2, y, w + 4, h, isBossDoor ? "#E8B838" : palette.capDark);

  if (locked) {
    px(ctx, x, y + 1, w, h - 2, "#141820");
    if (dir === "north" || dir === "south") {
      for (let bx = x + 3; bx < x + w - 2; bx += 5) {
        px(ctx, bx, y + 1, 2, h - 2, "#6C788C");
        px(ctx, bx, y + 1, 1, h - 2, "#9BA6BA");
      }
      px(ctx, x, y + Math.floor(h * 0.45), w, 3, "#3E4756");
    } else {
      for (let by = y + 3; by < y + h - 2; by += 5) {
        px(ctx, x + 1, by, w - 2, 2, "#6C788C");
      }
      px(ctx, x + Math.floor(w * 0.38), y, 3, h, "#3E4756");
    }
    drawPixelDisc(ctx, x + w * 0.5, y + h * 0.5, 3, INK);
    drawPixelDisc(ctx, x + w * 0.5, y + h * 0.5, 2, "#FF2434");
  } else {
    px(ctx, x, y + 1, w, h - 2, "#120E10");
    if (dir === "north") {
      px(ctx, x + 2, y + h - 6, w - 4, 6, palette.floorB);
    } else if (dir === "south") {
      px(ctx, x + 2, y, w - 4, 5, palette.floorB);
    } else if (dir === "west") {
      px(ctx, x + w - 5, y + 2, 5, h - 4, palette.floorB);
    } else {
      px(ctx, x, y + 2, 5, h - 4, palette.floorB);
    }
    glows.push({
      x: (x + w * 0.5) / scale,
      y: (y + h * 0.5) / scale,
      innerR: 2,
      outerR: (doorSpan * 0.36) / scale,
      stops: [
        [0, isBossDoor ? "rgba(255, 52, 48, 0.13)" : "rgba(255, 214, 124, 0.1)"],
        [1, "rgba(0, 0, 0, 0)"],
      ],
    });
  }

  // Carved Stone Gargoyle Lintel on North Normal Doors (ref-01!)
  if (dir === "north" && !isBossDoor) {
    const lw = 14;
    const lh = 9;
    const lx = Math.round(x + w * 0.5 - lw * 0.5);
    const ly = y + 1;
    px(ctx, lx - 1, ly - 1, lw + 2, lh + 2, INK);
    px(ctx, lx, ly, lw, lh, "#505660");
    px(ctx, lx + 1, ly + 1, lw - 2, 2, "#747D8C");
    // Scowling gargoyle eyes & mouth
    px(ctx, lx + 2, ly + 3, 3, 2, "#16181E");
    px(ctx, lx + lw - 5, ly + 3, 3, 2, "#16181E");
    dot(ctx, lx + 3, ly + 3, "#8A94A6");
    dot(ctx, lx + lw - 4, ly + 3, "#8A94A6");
    px(ctx, lx + 4, ly + 6, lw - 8, 2, "#16181E");
  }

  // Horned Crimson-Eyed Pixel Skull Archway for Boss Doors (ref-06!)
  if (isBossDoor) {
    const sx = Math.round(x + w * 0.5);
    const sy = Math.round(dir === "north" ? y + 6 : dir === "south" ? y + h - 5 : y + h * 0.5);
    // Curved ivory horns
    drawPixelLine(ctx, sx - 4, sy - 1, sx - 7, sy - 3, "#D8CEB8");
    drawPixelLine(ctx, sx - 7, sy - 3, sx - 6, sy - 6, "#F0E8D4");
    drawPixelLine(ctx, sx + 4, sy - 1, sx + 7, sy - 3, "#D8CEB8");
    drawPixelLine(ctx, sx + 7, sy - 3, sx + 6, sy - 6, "#F0E8D4");
    // Skull cranium
    drawPixelDisc(ctx, sx, sy, 5, INK);
    drawPixelDisc(ctx, sx, sy, 4, "#F0E8D4");
    // Glowing crimson eye sockets
    px(ctx, sx - 3, sy - 1, 2, 2, "#FF1E32");
    px(ctx, sx + 1, sy - 1, 2, 2, "#FF1E32");
    dot(ctx, sx - 2, sy - 1, "#FFFFFF");
    dot(ctx, sx + 2, sy - 1, "#FFFFFF");
    // Jaw teeth
    px(ctx, sx - 2, sy + 2, 4, 1, INK);
    dot(ctx, sx - 1, sy + 2, "#F0E8D4");
    dot(ctx, sx + 1, sy + 2, "#F0E8D4");
  }
}

function isPointInsideBoxes(x: number, y: number, boxes: readonly RectBox[] | undefined): boolean {
  if (!boxes) {
    return false;
  }
  for (const b of boxes) {
    if (x >= b.x - 10 && x <= b.x + b.w + 10 && y >= b.y - 10 && y <= b.y + b.h + 10) {
      return true;
    }
  }
  return false;
}

type VignetteMood = RoomKind | "breach";

function renderAtmosphericVignette(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  tile: number,
  mood: VignetteMood,
  chamber: ChamberNumber,
): void {
  // Deep ambient edge vignette & shadowed corners (zero per-frame cost: baked once per room!)
  let edgeAlpha = 0.6;
  let cornerAlpha = 0.72;
  let rimWScale = 3.0;
  let rimHScale = 2.75;
  let radialInnerFrac = 0.32;
  let r = 8;
  let g = 6;
  let b = 16;

  if (mood === "shop") {
    // Rich dark perimeter shadow framing Bello's cozy pixel-lit mahogany shop interior (ref-04!)
    edgeAlpha = 0.78;
    cornerAlpha = 0.9;
    rimWScale = 4.6;
    rimHScale = 3.7;
    radialInnerFrac = 0.21;
    r = 6;
    g = 4;
    b = 10;
  } else if (mood === "chest") {
    // Deep twilight slate gloom framing the crisp cyan braziers & golden chest dais (ref-08!)
    edgeAlpha = 0.82;
    cornerAlpha = 0.92;
    rimWScale = 4.7;
    rimHScale = 3.8;
    radialInnerFrac = 0.19;
    r = 4;
    g = 7;
    b = 20;
  } else if (mood === "boss") {
    // Dramatic gothic slate-indigo perimeter vignette contrasting against crisp torchlight pools (ref-06!)
    edgeAlpha = 0.74;
    cornerAlpha = 0.86;
    rimWScale = 4.2;
    rimHScale = 3.5;
    radialInnerFrac = 0.23;
    r = 6;
    g = 9;
    b = 24;
  } else if (mood === "breach") {
    // Deeper shadowed outer Breach alcoves so the central orb & crackling hearth pop through contrast (ref-07!)
    edgeAlpha = 0.72;
    cornerAlpha = 0.86;
    rimWScale = 3.8;
    rimHScale = 3.3;
    radialInnerFrac = 0.24;
    r = 5;
    g = 6;
    b = 18;
  } else if (mood === "shrine" || mood === "npc") {
    edgeAlpha = 0.68;
    cornerAlpha = 0.8;
    rimWScale = 3.6;
    rimHScale = 3.1;
    radialInnerFrac = 0.25;
    r = 6;
    g = 6;
    b = 16;
  } else if (chamber === 2 || chamber === 4) {
    edgeAlpha = 0.62;
    cornerAlpha = 0.74;
    r = 5;
    g = 8;
    b = 22;
  } else if (chamber === 3 || chamber === 5) {
    edgeAlpha = 0.62;
    cornerAlpha = 0.74;
    r = 9;
    g = 5;
    b = 9;
  }

  const rgba = (a: number): string =>
    `rgba(${String(r)}, ${String(g)}, ${String(b)}, ${a.toFixed(3)})`;

  ctx.save();

  // 1. Directional outer perimeter shadow rims fading smoothly inward
  const rimH = Math.min(height * 0.4, tile * rimHScale);
  const rimW = Math.min(width * 0.36, tile * rimWScale);

  const topGrad = ctx.createLinearGradient(0, 0, 0, rimH);
  topGrad.addColorStop(0, rgba(edgeAlpha * 0.72));
  topGrad.addColorStop(0.55, rgba(edgeAlpha * 0.26));
  topGrad.addColorStop(1, rgba(0));
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, width, rimH);

  const botGrad = ctx.createLinearGradient(0, height, 0, height - rimH);
  botGrad.addColorStop(0, rgba(edgeAlpha * 0.8));
  botGrad.addColorStop(0.55, rgba(edgeAlpha * 0.3));
  botGrad.addColorStop(1, rgba(0));
  ctx.fillStyle = botGrad;
  ctx.fillRect(0, height - rimH, width, rimH);

  const leftGrad = ctx.createLinearGradient(0, 0, rimW, 0);
  leftGrad.addColorStop(0, rgba(edgeAlpha * 0.78));
  leftGrad.addColorStop(0.55, rgba(edgeAlpha * 0.28));
  leftGrad.addColorStop(1, rgba(0));
  ctx.fillStyle = leftGrad;
  ctx.fillRect(0, 0, rimW, height);

  const rightGrad = ctx.createLinearGradient(width, 0, width - rimW, 0);
  rightGrad.addColorStop(0, rgba(edgeAlpha * 0.78));
  rightGrad.addColorStop(0.55, rgba(edgeAlpha * 0.28));
  rightGrad.addColorStop(1, rgba(0));
  ctx.fillStyle = rightGrad;
  ctx.fillRect(width - rimW, 0, rimW, height);

  // 2. Deep shadowed corner pools grounding all 4 room corners into atmospheric dungeon gloom
  const cornerR = Math.min(Math.max(width, height) * 0.34, tile * 5.8);
  const corners: readonly (readonly [number, number])[] = [
    [0, 0],
    [width, 0],
    [0, height],
    [width, height],
  ];
  for (const [cx0, cy0] of corners) {
    const cg = ctx.createRadialGradient(cx0, cy0, tile * 0.4, cx0, cy0, cornerR);
    cg.addColorStop(0, rgba(cornerAlpha * 0.68));
    cg.addColorStop(0.52, rgba(cornerAlpha * 0.26));
    cg.addColorStop(1, rgba(0));
    ctx.fillStyle = cg;
    ctx.fillRect(0, 0, width, height);
  }

  // 3. Soft room-wide radial framing vignette keeping center bright and periphery moody
  const cx = width * 0.5;
  const cy = height * 0.52;
  const innerR = Math.min(width, height) * radialInnerFrac;
  const outerR = Math.hypot(width * 0.54, height * 0.54);
  const vig = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
  vig.addColorStop(0, rgba(0));
  vig.addColorStop(0.58, rgba(edgeAlpha * 0.28));
  vig.addColorStop(1, rgba(edgeAlpha * 0.66));
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  ctx.restore();
}

function renderChestSanctumGodRay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  // Refined subtle diagonal golden light shaft illuminating the chest dais without washing out stone detail (ref-08!)
  const cx = width * 0.5;
  const cy = height * 0.5;
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  const shaftGrad = ctx.createLinearGradient(cx + 84, 0, cx - 18, cy + 56);
  shaftGrad.addColorStop(0, "rgba(255, 218, 128, 0.13)");
  shaftGrad.addColorStop(0.55, "rgba(255, 188, 84, 0.06)");
  shaftGrad.addColorStop(1, "rgba(255, 168, 56, 0)");
  ctx.fillStyle = shaftGrad;
  ctx.beginPath();
  ctx.moveTo(cx + 46, 0);
  ctx.lineTo(cx + 114, 0);
  ctx.lineTo(cx + 38, cy + 48);
  ctx.lineTo(cx - 42, cy + 48);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function renderSoftGlows(ctx: CanvasRenderingContext2D, glows: readonly SoftGlow[]): void {
  if (glows.length === 0) {
    return;
  }
  ctx.save();
  for (const g of glows) {
    ctx.globalCompositeOperation = g.blend ?? "screen";
    const grad = ctx.createRadialGradient(g.x, g.y, g.innerR, g.x, g.y, g.outerR);
    for (const [stop, color] of g.stops) {
      grad.addColorStop(stop, color);
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(g.x, g.y, g.outerR, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draws a small set of deterministic, pixel-grid-aligned orthogonal micro-fissures on the
 * destination context after the nearest-neighbor blit (adds crisp hairline mortar fractures while
 * keeping deterministic draw-path telemetry verifiable on `ctx`).
 */
function drawPixelSnappedFloorMicroCracks(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
): void {
  if (desc.kind === "shop") {
    return;
  }
  const tile = desc.tileSize;
  const texel = tile / TEXELS_PER_TILE;
  const crackRng = createSeededRng(desc.seed ^ 0x4f1bbcdc);
  const minX = tile * 1.5;
  const maxX = (desc.cols - 1.5) * tile;
  const minY = tile * 2.0;
  const maxY = (desc.rows - 1.5) * tile;

  ctx.save();
  ctx.strokeStyle = "rgba(10, 6, 8, 0.11)";
  ctx.lineWidth = Math.max(1, Math.round(texel * 0.5));
  ctx.beginPath();
  const count = Math.max(4, Math.min(10, Math.floor((desc.cols * desc.rows) / 48)));
  for (let i = 0; i < count; i += 1) {
    const sx = Math.floor((minX + crackRng() * (maxX - minX)) / texel) * texel + 0.5;
    const sy = Math.floor((minY + crackRng() * (maxY - minY)) / texel) * texel + 0.5;
    const dx1 = (crackRng() < 0.5 ? 1 : -1) * (2 + Math.floor(crackRng() * 3)) * texel;
    const dy1 = (crackRng() < 0.5 ? 1 : -1) * (1 + Math.floor(crackRng() * 2)) * texel;
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + dx1, sy);
    ctx.lineTo(sx + dx1, sy + dy1);
  }
  ctx.stroke();
  ctx.restore();
}

// ============================================================================
// Public 5-Biome 2.5D Native 16x16 Pixel-Art Room Renderer
// ============================================================================

/**
 * Full 5-Biome 2.5D Room Architecture Renderer supporting rectangular and non-rectangular
 * (`chamfered`, `l-north-east`, `l-south-west`, `t-north`, `bridge-arena`) rooms, bullet-chipped
 * pillars, Hollow ice patches, Forge lava pits, Mine rails/flame-grates, Chest Room acolytes & moat,
 * L-shaped Bello counter + map table, Shrine alcoves, Sell Creep grate, Cursula stall, and Secret Rooms.
 *
 * Renders all architecture onto an internal native `16x16` pixel-art buffer (`cols*16 x rows*16`)
 * and blits nearest-neighbor (`imageSmoothingEnabled = false`) onto `ctx` before soft light blooms.
 */
export function drawNonRectRoomShell(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  palette: BiomePalette,
): void {
  const tile = desc.tileSize;
  const width = desc.cols * tile;
  const height = desc.rows * tile;
  const pixelW = desc.cols * TEXELS_PER_TILE;
  const pixelH = desc.rows * TEXELS_PER_TILE;
  const scale = TEXELS_PER_TILE / tile;
  const rng = createSeededRng(desc.seed);
  const glows: SoftGlow[] = [];

  const surface = acquireScratchBuffer(pixelW, pixelH);
  const pctx = surface ? surface.ctx : ctx;
  const useBuffer = surface !== null;

  // Room-specific architectural palette overrides (Chest Room cool slate ref-08, Boss gothic cathedral ref-06!)
  const activePalette: BiomePalette =
    desc.kind === "chest"
      ? CHEST_SLATE_PALETTE
      : desc.kind === "boss" && (desc.chamber === 1 || desc.chamber === 2)
        ? BOSS_GOTHIC_PALETTE
        : palette;

  if (!useBuffer) {
    ctx.save();
    ctx.scale(tile / TEXELS_PER_TILE, tile / TEXELS_PER_TILE);
  }

  // 1. Deep Void Backdrop
  px(pctx, 0, 0, pixelW, pixelH, activePalette.outerVoid);

  // 2. Interior Biome Floor (Cached 16x16 & 32x32 Hand-Pixelled Tile Stamps)
  if (desc.kind === "shop") {
    drawPixelShopWoodFloor(pctx, desc, rng);
  } else {
    drawPixelStoneFloorMosaics(pctx, desc, activePalette, pixelW, pixelH, scale, rng);
  }

  // 3. Room-Kind Floor Setpieces & Environmental Storytelling
  const centerX = Math.round(pixelW * 0.5);
  const centerY = Math.round(pixelH * 0.5 + 2);

  if (desc.kind === "entry") {
    drawPixelRevolverCylinderInlay(
      pctx,
      centerX,
      centerY,
      Math.round(2.1 * TEXELS_PER_TILE),
      desc.chamber,
    );
  } else if (desc.kind === "chest") {
    drawPixelChestRoomSetpiece(pctx, activePalette, pixelW, pixelH, scale, glows);
  } else if (desc.kind === "shop") {
    drawPixelBelloShopDecor(pctx, desc, activePalette, pixelW, pixelH, scale, glows);
  } else if (desc.kind === "shrine") {
    drawPixelShrineRoomSetpiece(pctx, desc, activePalette, pixelW, pixelH, scale, glows);
  } else if (desc.kind === "npc") {
    drawPixelNpcRoomSetpiece(pctx, desc, activePalette, pixelW, scale, glows);
  } else if (desc.kind === "secret") {
    drawPixelSecretRoomSetpiece(pctx, activePalette, pixelW, pixelH, scale, glows, rng);
  } else if (desc.kind === "boss") {
    drawPixelBossFloorInlay(pctx, centerX, centerY, desc);
    if (desc.chamber === 1 || desc.chamber === 2 || desc.chamber === 4) {
      const throneRugW = Math.round(5.2 * TEXELS_PER_TILE);
      const throneRugH = pixelH - Math.round(4.4 * TEXELS_PER_TILE);
      drawPixelOrnateCarpet(
        pctx,
        centerX - throneRugW * 0.5,
        Math.round(2.6 * TEXELS_PER_TILE),
        throneRugW,
        throneRugH,
        activePalette,
        false,
      );
    }
  }

  // 4. Teleporter Pad & Heart Dispenser Plinth
  if (desc.hasTeleporter) {
    const tpX = desc.kind === "entry" ? centerX : Math.round(6.4 * TEXELS_PER_TILE);
    const tpY =
      desc.kind === "entry"
        ? centerY
        : desc.kind === "shop"
          ? Math.round(2.75 * TEXELS_PER_TILE)
          : Math.round(2.35 * TEXELS_PER_TILE);
    drawPixelTeleporterPad(pctx, tpX, tpY, desc.teleporterActive, scale, glows);
  }

  if (desc.hasHeartDispenser) {
    const dispX = Math.round((desc.heartDispenserPos?.x ?? tile + 88) * scale);
    const dispY = Math.round(
      (desc.heartDispenserPos?.y ?? (desc.kind === "boss" ? tile * 1.5 + 76 : tile * 1.5 + 84)) *
        scale,
    );
    drawPixelHeartDispenserPlinth(pctx, dispX, dispY);
  }

  // 5. Pits (Abyssal Masonry or Chamber 5 Incandescent Lava Pits)
  for (const pit of desc.pits) {
    drawPixelPit(pctx, pit, activePalette, scale, glows, rng);
  }

  // Compute active wall sconce positions early so we can bake warm torchlight bounce onto north bricks!
  const hasNorthDoor = desc.doors.some((d) => d.dir === "north");
  const activeSconcesLogical: (readonly [number, number])[] = [];
  const rawSconces: (readonly [number, number])[] = [
    [tile * 3.5, tile * 1.12],
    [width - tile * 3.5, tile * 1.12],
  ];
  if (desc.cols >= 18 && desc.kind !== "shop") {
    rawSconces.push([tile * 6.8, tile * 1.12], [width - tile * 6.8, tile * 1.12]);
  }
  if (desc.cols >= 26) {
    rawSconces.push([tile * 10.2, tile * 1.12], [width - tile * 10.2, tile * 1.12]);
  }
  for (const [sx, sy] of rawSconces) {
    if (hasNorthDoor && Math.abs(sx - width * 0.5) < tile * 2.15) {
      continue;
    }
    if (!isPointInsideBoxes(sx, sy + 12, desc.voidBoxes)) {
      activeSconcesLogical.push([sx, sy]);
    }
  }
  const activeSconcesTexels: (readonly [number, number])[] = activeSconcesLogical.map(
    ([sx, sy]) => [Math.round(sx * scale), Math.round(sy * scale)],
  );

  // 6. 2.5D Perimeter Walls (Irregular Ashlar Masonry + Warm Sconce Bounce + Frayed Banners + Dark Shadowed Stone Caps)
  const northWallX = Math.round(0.5 * TEXELS_PER_TILE);
  const northWallY = Math.round(0.5 * TEXELS_PER_TILE);
  const northWallW = pixelW - TEXELS_PER_TILE;
  const northWallH = TEXELS_PER_TILE;
  const isBossWarmContrast = desc.kind === "boss";
  const sconceBounceOverride = isBossWarmContrast
    ? {
        core: [255, 210, 102] as const,
        mid: [255, 134, 34] as const,
      }
    : undefined;

  drawPixelBrickFacade(pctx, northWallX, northWallY, northWallW, northWallH, activePalette, rng);
  applySconceMasonryBounce(
    pctx,
    activeSconcesTexels,
    northWallX,
    northWallY,
    northWallW,
    northWallH,
    activePalette,
    sconceBounceOverride,
  );
  drawPixelWallBannersAndArches(pctx, desc, activePalette, pixelW, rng);

  // Rich 3-step pixel-dithered floor AO under north wall
  drawDitheredAO(
    pctx,
    TEXELS_PER_TILE,
    Math.round(1.5 * TEXELS_PER_TILE),
    pixelW - TEXELS_PER_TILE * 2,
    6,
    "south",
  );

  // Bake crisp pixel-stepped warm/biome sconce light spill onto floor tiles directly below each torch!
  const floorClipX = TEXELS_PER_TILE;
  const floorClipY = Math.round(1.5 * TEXELS_PER_TILE);
  const floorClipW = pixelW - TEXELS_PER_TILE * 2;
  const floorClipH = pixelH - Math.round(2.5 * TEXELS_PER_TILE);
  const sconceFloorRgb: readonly [number, number, number] = isBossWarmContrast
    ? [255, 168, 62]
    : activePalette.torchGlowRgb.mid;
  for (const [stx, sty] of activeSconcesTexels) {
    applyPixelSteppedLightPool(
      pctx,
      stx,
      sty + 11,
      24,
      16,
      isBossWarmContrast ? [255, 212, 104] : activePalette.torchGlowRgb.core,
      sconceFloorRgb,
      isBossWarmContrast ? [216, 82, 18] : activePalette.torchGlowRgb.outer,
      0.24,
      floorClipX,
      floorClipY,
      floorClipW,
      floorClipH,
    );
  }

  // North wall dark shadowed architectural stone capping (void-blended outer edge + subtle south bevel lip)
  drawPixelCobbleRow(
    pctx,
    Math.round(0.45 * TEXELS_PER_TILE),
    1,
    pixelW - Math.round(0.9 * TEXELS_PER_TILE),
    Math.round(0.5 * TEXELS_PER_TILE),
    activePalette,
    7,
    rng,
    "south",
  );

  if (desc.kind === "shop") {
    drawPixelBelloNorthShelves(pctx, desc, pixelW, scale);
  }

  // Side outer voids & dark shadowed vertical stone capping columns
  const sideVoidW = Math.round(0.45 * TEXELS_PER_TILE);
  px(pctx, 0, 0, sideVoidW, pixelH, activePalette.outerVoid);
  px(pctx, pixelW - sideVoidW, 0, sideVoidW, pixelH, activePalette.outerVoid);

  const sideCapW = Math.round(0.55 * TEXELS_PER_TILE);
  drawPixelCobbleColumn(
    pctx,
    sideVoidW,
    Math.round(0.5 * TEXELS_PER_TILE),
    sideCapW,
    pixelH - TEXELS_PER_TILE,
    activePalette,
    7,
    rng,
    "east",
  );
  drawPixelCobbleColumn(
    pctx,
    pixelW - TEXELS_PER_TILE,
    Math.round(0.5 * TEXELS_PER_TILE),
    sideCapW,
    pixelH - TEXELS_PER_TILE,
    activePalette,
    7,
    rng,
    "west",
  );

  // Side wall dithered floor AO
  drawDitheredAO(
    pctx,
    TEXELS_PER_TILE,
    Math.round(1.5 * TEXELS_PER_TILE),
    4,
    pixelH - Math.round(2.5 * TEXELS_PER_TILE),
    "east",
  );
  drawDitheredAO(
    pctx,
    pixelW - TEXELS_PER_TILE - 4,
    Math.round(1.5 * TEXELS_PER_TILE),
    4,
    pixelH - Math.round(2.5 * TEXELS_PER_TILE),
    "west",
  );

  // South outer void & dark shadowed cutaway stone cap
  const southVoidH = Math.round(0.42 * TEXELS_PER_TILE);
  px(pctx, 0, pixelH - southVoidH, pixelW, southVoidH, activePalette.outerVoid);
  drawPixelCobbleRow(
    pctx,
    sideVoidW,
    pixelH - TEXELS_PER_TILE,
    pixelW - sideVoidW * 2,
    Math.round(0.58 * TEXELS_PER_TILE),
    activePalette,
    7,
    rng,
    "north",
  );

  // 7. Non-Rectangular Room Cutouts (`voidBoxes`)
  drawPixelNonRectVoidCutouts(pctx, desc, activePalette, pixelW, pixelH, scale, rng);

  // 8. Interior 2.5D Stone/Timber/Skull/Obsidian Pillars + Sconces, Banners & Bullet-Chipped Damage
  for (let i = 0; i < desc.pillars.length; i += 1) {
    const pillar = desc.pillars[i];
    if (!pillar) {
      continue;
    }
    const damageTier = desc.pillarDamage?.[i] ?? 0;
    drawPixelPillarWithDamage(pctx, pillar, damageTier, activePalette, rng, {
      roomKind: desc.kind,
      pillarIndex: i,
      scale,
      glows,
      floorClipX,
      floorClipY,
      floorClipW,
      floorClipH,
    });
  }

  // 8.5 Environmental storytelling props tucked flush along walls (Keep ref-01 & Mine ref-11!)
  if (desc.chamber === 1 && desc.kind === "combat") {
    const propY = Math.round(1.58 * TEXELS_PER_TILE);
    const keepCrateSpots = [
      Math.round(2.3 * TEXELS_PER_TILE),
      pixelW - Math.round(3.1 * TEXELS_PER_TILE),
    ];
    for (const kcx of keepCrateSpots) {
      if (!isPointInsideBoxes(kcx / scale, propY / scale, desc.voidBoxes)) {
        drawPixelCrate(pctx, kcx, propY, 9);
      }
    }
    // Warm floor candles tucked beside north wall masonry (ref-01!)
    const wallCandles = [
      Math.round(4.9 * TEXELS_PER_TILE),
      pixelW - Math.round(4.9 * TEXELS_PER_TILE),
    ];
    for (const wcx of wallCandles) {
      if (
        (!hasNorthDoor || Math.abs(wcx - centerX) > Math.round(2.4 * TEXELS_PER_TILE)) &&
        !isPointInsideBoxes(wcx / scale, propY / scale, desc.voidBoxes)
      ) {
        drawPixelCandleCluster(pctx, wcx, propY + 4, glows, scale);
      }
    }
  } else if (desc.chamber === 3 && (desc.kind === "combat" || desc.kind === "entry")) {
    // Black Powder Mine: wooden mine crates, timber corner framing & warm brass lanterns (ref-11!)
    const mineNorthY = Math.round(1.58 * TEXELS_PER_TILE);
    const mineCrateXs = [
      Math.round(2.1 * TEXELS_PER_TILE),
      Math.round(2.9 * TEXELS_PER_TILE),
      pixelW - Math.round(3.0 * TEXELS_PER_TILE),
    ];
    for (const mcx of mineCrateXs) {
      if (!isPointInsideBoxes(mcx / scale, mineNorthY / scale, desc.voidBoxes)) {
        drawPixelCrate(pctx, mcx, mineNorthY, 9);
      }
    }
    // Warm brass side-wall mine lanterns casting crisp pixel-stepped golden pools onto planks & steel plates
    const sideLanternYs = [Math.round(pixelH * 0.36), Math.round(pixelH * 0.68)];
    for (const ly of sideLanternYs) {
      const leftLx = TEXELS_PER_TILE + 3;
      const rightLx = pixelW - TEXELS_PER_TILE - 4;
      if (!isPointInsideBoxes(leftLx / scale, ly / scale, desc.voidBoxes)) {
        applyPixelSteppedLightPool(
          pctx,
          leftLx + 4,
          ly,
          20,
          16,
          [255, 208, 102],
          [255, 144, 30],
          [196, 80, 14],
          0.24,
          floorClipX,
          floorClipY,
          floorClipW,
          floorClipH,
        );
        drawPixelBrassLantern(pctx, leftLx, ly, glows, scale, false);
      }
      if (!isPointInsideBoxes(rightLx / scale, ly / scale, desc.voidBoxes)) {
        applyPixelSteppedLightPool(
          pctx,
          rightLx - 4,
          ly,
          20,
          16,
          [255, 208, 102],
          [255, 144, 30],
          [196, 80, 14],
          0.24,
          floorClipX,
          floorClipY,
          floorClipW,
          floorClipH,
        );
        drawPixelBrassLantern(pctx, rightLx, ly, glows, scale, false);
      }
    }
  }

  // 9. Static Wall Sconce Brackets, Corner Brazier Bowls & Crisp Flame-Wick Accents!
  const [torchCr, torchCg, torchCb] = isBossWarmContrast
    ? ([255, 212, 104] as const)
    : activePalette.torchGlowRgb.core;
  const [torchMr, torchMg, torchMb] = isBossWarmContrast
    ? ([255, 138, 36] as const)
    : activePalette.torchGlowRgb.mid;
  const [torchOr, torchOg, torchOb] = isBossWarmContrast
    ? ([220, 82, 20] as const)
    : activePalette.torchGlowRgb.outer;

  for (let i = 0; i < activeSconcesTexels.length; i += 1) {
    const texPos = activeSconcesTexels[i];
    const logPos = activeSconcesLogical[i];
    if (!texPos || !logPos) {
      continue;
    }
    drawPixelWallSconceBracket(pctx, texPos[0], texPos[1], activePalette);
    // Crisp flame tip right inside static bracket so north torches glow brightly even at rest
    if (activePalette.chamber !== 3) {
      px(pctx, texPos[0] - 1, texPos[1] - 4, 3, 3, activePalette.torchAccent);
      dot(pctx, texPos[0], texPos[1] - 4, "#FFF8C8");
    }
    // Tiny tight flame-wick spark only (crisp pixel-stepped bounce on bricks & floor already baked!)
    glows.push({
      x: logPos[0],
      y: logPos[1] - tile * 0.14,
      innerR: 1,
      outerR: tile * 0.55,
      blend: "screen",
      stops: [
        [0, `rgba(${String(torchCr)}, ${String(torchCg)}, ${String(torchCb)}, 0.12)`],
        [1, `rgba(${String(torchMr)}, ${String(torchMg)}, ${String(torchMb)}, 0)`],
      ],
    });
  }

  // Boss arenas: 4 interior flanking cathedral fire braziers visible right inside 1.74x camera framing (ref-06!)
  if (desc.kind === "boss") {
    const brazDx = Math.min(
      Math.round(pixelW * 0.5) - TEXELS_PER_TILE - 18,
      Math.round(4.6 * TEXELS_PER_TILE),
    );
    const brazTopY = Math.round(3.1 * TEXELS_PER_TILE);
    const brazBotY = pixelH - Math.round(2.7 * TEXELS_PER_TILE);
    const bossBraziers: readonly (readonly [number, number])[] = [
      [centerX - brazDx, brazTopY],
      [centerX + brazDx, brazTopY],
      [centerX - brazDx, brazBotY],
      [centerX + brazDx, brazBotY],
    ];
    const overlapsObstacle = (tx: number, ty: number): boolean => {
      for (const p of desc.pillars) {
        const px0 = p.col * TEXELS_PER_TILE - 8;
        const py0 = p.row * TEXELS_PER_TILE - 8;
        if (
          tx >= px0 &&
          tx <= px0 + p.w * TEXELS_PER_TILE + 16 &&
          ty >= py0 &&
          ty <= py0 + p.h * TEXELS_PER_TILE + 16
        ) {
          return true;
        }
      }
      for (const pit of desc.pits) {
        const px0 = pit.col * TEXELS_PER_TILE - 6;
        const py0 = pit.row * TEXELS_PER_TILE - 6;
        if (
          tx >= px0 &&
          tx <= px0 + pit.w * TEXELS_PER_TILE + 12 &&
          ty >= py0 &&
          ty <= py0 + pit.h * TEXELS_PER_TILE + 12
        ) {
          return true;
        }
      }
      return isPointInsideBoxes(tx / scale, ty / scale, desc.voidBoxes);
    };

    for (const [btx, bty] of bossBraziers) {
      if (overlapsObstacle(btx, bty)) {
        continue;
      }
      applyPixelSteppedLightPool(
        pctx,
        btx,
        bty,
        22,
        16,
        [255, 208, 98],
        [255, 134, 34],
        [212, 74, 16],
        0.26,
        floorClipX,
        floorClipY,
        floorClipW,
        floorClipH,
      );
      drawPixelStandingBrazierBase(pctx, btx, bty, activePalette);
      px(pctx, btx - 2, bty - 4, 4, 3, "#FF7218");
      px(pctx, btx - 1, bty - 6, 2, 4, "#FFD048");
      dot(pctx, btx, bty - 5, "#FFF8C8");
      glows.push({
        x: btx / scale,
        y: (bty - 4) / scale,
        innerR: 1,
        outerR: tile * 0.55,
        blend: "screen",
        stops: [
          [0, "rgba(255, 198, 78, 0.12)"],
          [1, "rgba(216, 72, 16, 0)"],
        ],
      });
    }
  }

  if (desc.kind !== "shop") {
    const swX = tile * 1.55;
    const seX = width - tile * 1.55;
    const bY = height - tile * 1.55;
    for (const bxLogical of [swX, seX]) {
      if (!isPointInsideBoxes(bxLogical, bY, desc.voidBoxes)) {
        const btx = Math.round(bxLogical * scale);
        const bty = Math.round(bY * scale);
        applyPixelSteppedLightPool(
          pctx,
          btx,
          bty,
          18,
          14,
          [torchCr, torchCg, torchCb],
          [torchMr, torchMg, torchMb],
          [torchOr, torchOg, torchOb],
          0.22,
          floorClipX,
          floorClipY,
          floorClipW,
          floorClipH,
        );
        drawPixelStandingBrazierBase(pctx, btx, bty, activePalette);
        glows.push({
          x: bxLogical,
          y: bY - 4,
          innerR: 1,
          outerR: tile * 0.5,
          blend: "screen",
          stops: [
            [0, `rgba(${String(torchCr)}, ${String(torchCg)}, ${String(torchCb)}, 0.11)`],
            [1, `rgba(${String(torchOr)}, ${String(torchOg)}, ${String(torchOb)}, 0)`],
          ],
        });
      }
    }
  }

  // 10. Boss Room North Focal Setpiece: Ch.5 Forge Dragun Parapet vs Ch.1-4 Elevator
  if (desc.chamber === 5 && desc.kind === "boss") {
    drawPixelForgeDragunParapet(pctx, pixelW, scale, glows, rng);
  } else if (desc.hasElevator && desc.chamber < 5) {
    drawPixelChamberElevator(
      pctx,
      centerX,
      Math.round((tile * 1.5 + 68) * scale),
      desc.elevatorOpen,
      scale,
      glows,
    );
  }

  // 11. Secret Wall cracks / blasted alcove
  if (desc.secretWall) {
    drawPixelSecretWallMark(pctx, desc.secretWall, pixelW, pixelH, scale, activePalette, glows);
  }

  // 12. Doors
  for (const door of desc.doors) {
    drawPixelDoorway(
      pctx,
      door.dir,
      door.locked,
      door.isBossDoor,
      pixelW,
      pixelH,
      scale,
      activePalette,
      glows,
    );
  }

  // Blit native 16x16 pixel-art buffer nearest-neighbor onto destination ctx
  if (useBuffer) {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(surface.canvas, 0, 0, pixelW, pixelH, 0, 0, width, height);
    ctx.restore();
  } else {
    ctx.restore();
  }

  // Crisp pixel-grid-aligned micro-fissure accents & multi-layer baked atmospheric lighting pass!
  drawPixelSnappedFloorMicroCracks(ctx, desc);
  renderAtmosphericVignette(ctx, width, height, tile, desc.kind, desc.chamber);
  renderSoftGlows(ctx, glows);
  if (desc.kind === "chest") {
    renderChestSanctumGodRay(ctx, width, height);
  }
}

// ============================================================================
// Walkable Twilight Stone Breach Backdrop (ref-07, 960x560)
// ============================================================================

/**
 * Renders the walkable twilight stone Breach hub courtyard (`ref-07`, `960x560`):
 * native `16x16` pixel-art stone flagstones, flickering fireplace hearth alcove, stone columns,
 * central crimson rug with blue-orb round table, sofas, Ox & Cadence stand pad, Ammonomicon lectern
 * pad, and north stone stairwell archway leading down into Chamber 1.
 */
export function drawWalkableBreachBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  const tile = 40;
  const cols = Math.max(1, Math.round(width / tile));
  const rows = Math.max(1, Math.round(height / tile));
  const pixelW = cols * TEXELS_PER_TILE;
  const pixelH = rows * TEXELS_PER_TILE;
  const scale = TEXELS_PER_TILE / tile;
  const rng = createSeededRng(0xbeac01);
  const cx = Math.round(pixelW * 0.5);
  const glows: SoftGlow[] = [];

  const surface = acquireScratchBuffer(pixelW, pixelH);
  const pctx = surface ? surface.ctx : ctx;
  const useBuffer = surface !== null;

  if (!useBuffer) {
    ctx.save();
    ctx.scale(tile / TEXELS_PER_TILE, tile / TEXELS_PER_TILE);
  }

  // 1. Twilight outer void & native 16x16 pixel-art courtyard flagstones
  px(pctx, 0, 0, pixelW, pixelH, BREACH_PALETTE.outerVoid);
  px(
    pctx,
    TEXELS_PER_TILE,
    Math.round(1.5 * TEXELS_PER_TILE),
    pixelW - TEXELS_PER_TILE * 2,
    pixelH - Math.round(2.5 * TEXELS_PER_TILE),
    BREACH_PALETTE.floorGrout,
  );

  const stamps = getBiomeStamps("breach");
  const used = new Uint8Array(cols * rows);
  for (let r = 1; r < rows - 1; r += 1) {
    for (let c = 1; c < cols - 1; c += 1) {
      if (used[r * cols + c] === 1) {
        continue;
      }
      const tx = c * TEXELS_PER_TILE;
      const ty = r * TEXELS_PER_TILE;
      const roll = rng();
      if (
        stamps.floor2x2.length > 0 &&
        roll < 0.16 &&
        c + 1 < cols - 1 &&
        r + 1 < rows - 1 &&
        used[r * cols + (c + 1)] !== 1 &&
        used[(r + 1) * cols + c] !== 1 &&
        used[(r + 1) * cols + (c + 1)] !== 1
      ) {
        used[r * cols + c] = 1;
        used[r * cols + (c + 1)] = 1;
        used[(r + 1) * cols + c] = 1;
        used[(r + 1) * cols + (c + 1)] = 1;
        const hero = stamps.floor2x2[Math.floor(rng() * stamps.floor2x2.length)];
        if (hero) {
          pctx.drawImage(hero, tx, ty);
        }
        continue;
      }
      const tileStamp = stamps.floor1x1[Math.floor(rng() * stamps.floor1x1.length)];
      if (tileStamp) {
        pctx.drawImage(tileStamp, tx, ty);
      }
    }
  }

  // 2. Northwest wooden loft planks & Ox & Cadence Stand pad
  const standX = Math.round(BREACH_UNLOCK_STAND_POS.x * scale);
  const standY = Math.round(BREACH_UNLOCK_STAND_POS.y * scale);
  const loftX = standX - 31;
  const loftY = standY - 21;
  const loftW = 62;
  const loftH = 37;
  px(pctx, loftX, loftY, loftW, loftH, "#26160C");
  for (let py = loftY + 1; py < loftY + loftH - 1; py += 5) {
    const bh = Math.min(4, loftY + loftH - 1 - py);
    px(pctx, loftX + 1, py, loftW - 2, bh, ((py - loftY) / 5) % 2 === 0 ? "#432714" : "#3A2111");
    px(pctx, loftX + 1, py, loftW - 2, 1, "#4F2E18");
  }
  drawPixelRectOutline(pctx, loftX, loftY, loftW, loftH, "#6E4826");
  drawPixelCrate(pctx, standX - 26, standY - 16, 9);
  drawPixelCrate(pctx, standX - 26, standY - 5, 9);
  drawPixelBarrel(pctx, standX + 22, standY - 10);
  drawPixelRectOutline(pctx, standX - 11, standY - 9, 22, 18, "rgba(96, 232, 140, 0.52)");

  // 2.5 Lived-in Breach Environmental Storytelling: Runner Rugs, Weapon Racks, Bookshelves & Clutter!
  const drawBreachWeaponRack = (rx: number, ry: number): void => {
    const ix = Math.round(rx);
    const iy = Math.round(ry);
    px(pctx, ix + 1, iy + 14, 14, 3, "rgba(6, 4, 12, 0.5)");
    px(pctx, ix - 1, iy - 1, 16, 16, INK);
    // Dark oak & riveted iron frame
    px(pctx, ix, iy, 14, 14, "#2B1B10");
    px(pctx, ix + 1, iy + 1, 12, 12, "#1A1318");
    px(pctx, ix, iy + 3, 14, 2, "#5B3A1E");
    px(pctx, ix, iy + 11, 14, 2, "#5B3A1E");
    dot(pctx, ix + 1, iy + 3, "#8C96A8");
    dot(pctx, ix + 12, iy + 3, "#8C96A8");
    // 3 upright pixel rifles/swords racked vertically
    px(pctx, ix + 3, iy + 1, 2, 11, "#748096");
    px(pctx, ix + 3, iy + 8, 2, 3, "#8A5428");
    px(pctx, ix + 7, iy, 2, 12, "#98A4BA");
    px(pctx, ix + 7, iy + 9, 2, 3, "#7A4420");
    px(pctx, ix + 11, iy + 2, 1, 10, "#C4D0E4");
    px(pctx, ix + 10, iy + 9, 3, 1, "#D4A438");
  };

  const drawBreachBookshelf = (bx: number, by: number, bw: number): void => {
    const ix = Math.round(bx);
    const iy = Math.round(by);
    px(pctx, ix + 1, iy + 14, bw, 3, "rgba(6, 4, 12, 0.5)");
    px(pctx, ix - 1, iy - 1, bw + 2, 16, INK);
    px(pctx, ix, iy, bw, 14, "#4A2B16");
    px(pctx, ix + 1, iy, bw - 2, 1, "#7A4C28");
    px(pctx, ix + 2, iy + 2, bw - 4, 4, "#190E08");
    px(pctx, ix + 2, iy + 8, bw - 4, 4, "#190E08");
    px(pctx, ix + 1, iy + 6, bw - 2, 2, "#663D20");
    drawPixelShelfBookStack(pctx, ix + 3, iy + 6, ["#862632", "#3B527A", "#684B28", "#345C46"]);
    drawPixelShelfScroll(pctx, ix + 3, iy + 12);
    if (bw >= 24) {
      drawPixelShelfBookStack(pctx, ix + 13, iy + 12, ["#6C2858", "#8A6228", "#3E587C"]);
    }
  };

  const drawBreachFloorBrazier = (bx: number, by: number): void => {
    const ix = Math.round(bx);
    const iy = Math.round(by);
    // 100% crisp 16-bit pixel-stepped + Bayer-dithered warm brazier pool (ZERO blurry radial circles!)
    applyPixelSteppedLightPool(
      pctx,
      ix,
      iy,
      23,
      18,
      [255, 206, 96],
      [255, 146, 42],
      [208, 86, 18],
      0.28,
      TEXELS_PER_TILE,
      Math.round(1.5 * TEXELS_PER_TILE),
      pixelW - TEXELS_PER_TILE * 2,
      pixelH - Math.round(2.5 * TEXELS_PER_TILE),
    );
    drawPixelStandingBrazierBase(pctx, ix, iy, BREACH_PALETTE);
    // Warm flickering pixel fire inside brazier bowl
    px(pctx, ix - 2, iy - 3, 4, 3, "#FF781C");
    px(pctx, ix - 1, iy - 5, 2, 4, "#FFC244");
    dot(pctx, ix, iy - 4, "#FFF6B8");
  };

  // Subtle woven runner rug approaching Keep entrance + study rug beneath Ammonomicon nook
  drawPixelOrnateCarpet(
    pctx,
    cx - 22,
    Math.round(1.65 * TEXELS_PER_TILE),
    44,
    Math.round(178 * scale) - Math.round(1.65 * TEXELS_PER_TILE) + 2,
    BREACH_PALETTE,
    false,
  );
  const lectX = Math.round((BREACH_ROOM_WIDTH - BREACH_UNLOCK_STAND_POS.x) * scale);
  const lectY = Math.round(BREACH_UNLOCK_STAND_POS.y * scale);
  drawPixelOrnateCarpet(pctx, lectX - 24, lectY - 14, 48, 28, BREACH_PALETTE, false, true);

  // Asymmetric organic Breach environmental clutter breaking mirror symmetry (ref-07!)
  drawBreachWeaponRack(TEXELS_PER_TILE + 4, Math.round(4.5 * TEXELS_PER_TILE));
  drawBreachWeaponRack(pixelW - TEXELS_PER_TILE - 18, Math.round(5.1 * TEXELS_PER_TILE));
  drawPixelBarrel(pctx, TEXELS_PER_TILE + 10, Math.round(5.9 * TEXELS_PER_TILE));
  drawPixelBarrel(pctx, TEXELS_PER_TILE + 19, Math.round(6.35 * TEXELS_PER_TILE));
  drawPixelBarrel(pctx, pixelW - TEXELS_PER_TILE - 10, Math.round(4.45 * TEXELS_PER_TILE));
  drawPixelCrate(pctx, pixelW - TEXELS_PER_TILE - 22, Math.round(6.3 * TEXELS_PER_TILE), 8);
  // Coin sack & rolled scrolls tucked near the NW wooden loft (ref-07!)
  drawPixelDisc(pctx, standX + 34, standY + 5, 4, INK);
  drawPixelDisc(pctx, standX + 34, standY + 5, 3, "#B89458");
  px(pctx, standX + 33, standY + 2, 3, 1, "#7A5B2C");
  dot(pctx, standX + 38, standY + 7, "#F4B824");
  dot(pctx, standX + 40, standY + 6, "#F4B824");
  drawPixelShelfScroll(pctx, standX + 26, standY + 14);
  // Extra olive ammo tin & stacked crates in SE corner (breaking SW/SE symmetry!)
  drawPixelCrate(
    pctx,
    pixelW - TEXELS_PER_TILE - 21,
    pixelH - Math.round(2.7 * TEXELS_PER_TILE),
    10,
  );
  drawPixelCrate(
    pctx,
    pixelW - TEXELS_PER_TILE - 13,
    pixelH - Math.round(1.95 * TEXELS_PER_TILE),
    9,
  );
  drawPixelShelfAmmoTin(
    pctx,
    pixelW - TEXELS_PER_TILE - 29,
    pixelH - Math.round(1.8 * TEXELS_PER_TILE),
    8,
    4,
    "#3F5C44",
    "#6C926E",
  );
  // Rolled camping bedroll & stray wooden box tucked by the SW rug edge (ref-07 lower-left!)
  px(pctx, cx - 98, Math.round(354 * scale), 12, 6, INK);
  px(pctx, cx - 97, Math.round(354 * scale) + 1, 10, 4, "#4A5C38");
  px(pctx, cx - 97, Math.round(354 * scale) + 1, 10, 1, "#6C8452");
  px(pctx, cx - 95, Math.round(354 * scale) + 1, 1, 4, "#2B2014");
  px(pctx, cx - 90, Math.round(354 * scale) + 1, 1, 4, "#2B2014");
  drawPixelCrate(pctx, cx - 80, Math.round(366 * scale), 8);

  // Scattered parchment pages, rolled scrolls, bottle & spilled brass casings asynchronously around courtyard
  px(pctx, cx - 88, Math.round(218 * scale), 6, 4, "#CBB88A");
  px(pctx, cx - 87, Math.round(218 * scale) + 1, 4, 1, "#6C5638");
  px(pctx, cx + 82, Math.round(224 * scale), 5, 4, "#CBB88A");
  px(pctx, cx + 89, Math.round(230 * scale), 4, 3, "#B8A476");
  drawPixelShelfScroll(pctx, cx + 68, Math.round(364 * scale));
  drawPixelShelfBottle(pctx, cx - 64, Math.round(206 * scale), 2, 3, "#3A88D8", "#1D4A82");
  dot(pctx, cx - 74, Math.round(320 * scale), "#E6B43C");
  dot(pctx, cx - 71, Math.round(322 * scale), "#E6B43C");
  dot(pctx, cx - 76, Math.round(324 * scale), "#C89228");
  dot(pctx, cx + 76, Math.round(316 * scale), "#E6B43C");
  dot(pctx, cx + 79, Math.round(319 * scale), "#E6B43C");

  // 3. Central Worn Crimson Rug + Glowing Blue-Orb Round Table + Plush Pixel Sofas (ref-07!)
  const rugW = Math.round(344 * scale);
  const rugH = Math.round(228 * scale);
  const rugX = Math.round(cx - rugW * 0.5);
  const rugY = Math.round(178 * scale);
  drawPixelOrnateCarpet(pctx, rugX, rugY, rugW, rugH, BREACH_PALETTE, false, true);

  // Subtle pixel oval pads beneath the 4 lounging Gungeoneer stations
  for (const spot of BREACH_CHAR_SPOTS) {
    const sx = Math.round(spot.x * scale);
    const sy = Math.round((spot.y + 10) * scale);
    drawPixelEllipse(pctx, sx, sy, 11, 5, "rgba(18, 22, 36, 0.58)");
    drawPixelEllipse(pctx, sx, sy, 10, 4, "rgba(32, 38, 60, 0.42)");
  }

  // Fixed multi-pass pixel-stepped angled Blue Breach Sofa (SW) & Purple Armchair (SE, ref-07!)
  const drawAngledSofa = (
    sx: number,
    sy: number,
    len: number,
    slope: number,
    shadow: string,
    mid: string,
    light: string,
  ): void => {
    // Pass 1: Drop shadow + dark outline silhouette (so outline NEVER overwrites cushions!)
    for (let i = -len; i <= len; i += 1) {
      const px0 = sx + i;
      const py0 = sy + Math.round(i * slope);
      px(pctx, px0 - 2, py0 - 2, 6, 9, "rgba(6, 4, 12, 0.45)");
      px(pctx, px0 - 2, py0 - 4, 5, 9, INK);
    }
    // Pass 2: Deep cushion & backrest body
    for (let i = -len; i <= len; i += 1) {
      const px0 = sx + i;
      const py0 = sy + Math.round(i * slope);
      px(pctx, px0 - 1, py0 - 3, 3, 7, shadow);
      px(pctx, px0 - 1, py0 - 3, 3, 5, mid);
    }
    // Pass 3: Plush top backrest catchlight & stitched cushion tuft pips
    for (let i = -len; i <= len; i += 1) {
      const px0 = sx + i;
      const py0 = sy + Math.round(i * slope);
      px(pctx, px0 - 1, py0 - 3, 3, 2, light);
      if (Math.abs(i) % 5 === 0) {
        dot(pctx, px0, py0, shadow);
      }
    }
  };
  drawAngledSofa(cx - 43, Math.round(354 * scale), 10, 0.65, "#192678", "#273EB8", "#4868EE");
  drawAngledSofa(cx + 43, Math.round(356 * scale), 6, -0.62, "#3E143C", "#662262", "#943C8E");

  // Central round wooden table + 4 tucked chairs + glowing blue Breach Orb
  const tableX = cx;
  const tableY = Math.round(290 * scale);
  const tableR = 18;
  drawPixelEllipse(
    pctx,
    tableX + 1,
    tableY + 3,
    tableR + 2,
    Math.round(tableR * 0.85),
    "rgba(6, 4, 12, 0.58)",
  );

  const chairAngles = [-Math.PI * 0.78, -Math.PI * 0.22, Math.PI * 0.28, Math.PI * 0.72];
  for (const ang of chairAngles) {
    const chx = Math.round(tableX + Math.cos(ang) * (tableR + 3));
    const chy = Math.round(tableY + Math.sin(ang) * (tableR * 0.8 + 2));
    px(pctx, chx - 3, chy - 3, 6, 6, INK);
    px(pctx, chx - 2, chy - 2, 4, 4, "#4A669C");
    px(pctx, chx - 2, chy - 2, 4, 1, "#82A2DA");
  }

  drawPixelDisc(pctx, tableX, tableY, tableR + 1, INK);
  drawPixelDisc(pctx, tableX, tableY, tableR, "#54371F");
  drawPixelDisc(pctx, tableX, tableY - 1, tableR - 2, "#744F2E");
  drawPixelDisc(pctx, tableX, tableY - 1, tableR - 3, "#644326");

  // Scattered notes, dice, lantern mug & ammo on Breach table
  px(pctx, tableX - 11, tableY - 6, 6, 4, "#DCE4F0");
  px(pctx, tableX - 10, tableY - 5, 4, 1, "#70809C");
  px(pctx, tableX + 5, tableY + 3, 4, 3, "#D4A438");
  px(pctx, tableX - 7, tableY + 5, 4, 3, "#38C868");
  px(pctx, tableX + 6, tableY - 7, 3, 3, "#C8423C");

  // Crisp 100% pixel-dithered cyan-blue orb pool across table, chairs & central rug (ZERO blurry circle, ref-07!)
  applyPixelSteppedLightPool(
    pctx,
    tableX,
    tableY - 2,
    46,
    36,
    [136, 238, 255],
    [48, 198, 255],
    [26, 118, 224],
    0.32,
    rugX,
    rugY,
    rugW,
    rugH,
  );

  // Iconic Glowing Cyan-Blue Breach Orb (ref-07!)
  drawPixelDisc(pctx, tableX, tableY - 2, 7, "#0E3C8C");
  drawPixelDisc(pctx, tableX, tableY - 2, 6, "#1862C8");
  drawPixelDisc(pctx, tableX, tableY - 2, 4, "#38C8FF");
  drawPixelDisc(pctx, tableX - 1, tableY - 3, 2, "#E8FFFF");

  // 4. Ammonomicon Lectern stone dais & cozy stocked bookshelves opposite Ox & Cadence
  px(pctx, lectX - 10, lectY - 6, 20, 15, "rgba(6, 4, 12, 0.5)");
  px(pctx, lectX - 9, lectY - 7, 18, 14, "#3A3E52");
  drawPixelRectOutline(pctx, lectX - 9, lectY - 7, 18, 14, "#6E7692");
  drawPixelCandleCluster(pctx, lectX - 13, lectY + 6, glows, scale);
  drawPixelCandleCluster(pctx, lectX + 13, lectY + 6, glows, scale);
  // Cozy bookshelves & stacked tomes flanking Ammonomicon study alcove
  drawBreachBookshelf(lectX + 15, lectY - 14, 26);

  // Two flickering courtyard floor braziers grounding the mid-lower flanks
  drawBreachFloorBrazier(cx - 88, Math.round(398 * scale));
  drawBreachFloorBrazier(cx + 88, Math.round(398 * scale));

  // 5. Perimeter 2.5D Twilight Stone Walls with Baked Hearth & Torch Masonry Bounce!
  const northWallX = Math.round(0.5 * TEXELS_PER_TILE);
  const northWallY = Math.round(0.5 * TEXELS_PER_TILE);
  const northWallW = pixelW - TEXELS_PER_TILE;
  const northWallH = TEXELS_PER_TILE;
  drawPixelBrickFacade(pctx, northWallX, northWallY, northWallW, northWallH, BREACH_PALETTE, rng);

  const fireX = Math.round(736 * scale);
  const archX = Math.round(BREACH_KEEP_DOOR_POS.x * scale);
  const breachLights: (readonly [number, number])[] = [
    [archX - Math.round(92 * scale), Math.round(1.12 * TEXELS_PER_TILE)],
    [archX + Math.round(92 * scale), Math.round(1.12 * TEXELS_PER_TILE)],
    [fireX, Math.round(1.12 * TEXELS_PER_TILE)],
  ];
  applySconceMasonryBounce(
    pctx,
    breachLights,
    northWallX,
    northWallY,
    northWallW,
    northWallH,
    BREACH_PALETTE,
  );

  // Cozy north-wall study bookshelf beside the NE hearth & flanking banners around Keep entrance
  drawBreachBookshelf(fireX + 20, Math.round(0.75 * TEXELS_PER_TILE), 22);

  drawDitheredAO(
    pctx,
    TEXELS_PER_TILE,
    Math.round(1.5 * TEXELS_PER_TILE),
    pixelW - TEXELS_PER_TILE * 2,
    6,
    "south",
  );
  // Dark shadowed architectural slate capping around all 4 Breach walls (no bright silver beads!)
  drawPixelCobbleRow(
    pctx,
    Math.round(0.45 * TEXELS_PER_TILE),
    1,
    pixelW - Math.round(0.9 * TEXELS_PER_TILE),
    Math.round(0.5 * TEXELS_PER_TILE),
    BREACH_PALETTE,
    7,
    rng,
    "south",
  );

  const sideVoidW = Math.round(0.45 * TEXELS_PER_TILE);
  px(pctx, 0, 0, sideVoidW, pixelH, BREACH_PALETTE.outerVoid);
  px(pctx, pixelW - sideVoidW, 0, sideVoidW, pixelH, BREACH_PALETTE.outerVoid);
  drawPixelCobbleColumn(
    pctx,
    sideVoidW,
    Math.round(0.5 * TEXELS_PER_TILE),
    Math.round(0.55 * TEXELS_PER_TILE),
    pixelH - TEXELS_PER_TILE,
    BREACH_PALETTE,
    7,
    rng,
    "east",
  );
  drawPixelCobbleColumn(
    pctx,
    pixelW - TEXELS_PER_TILE,
    Math.round(0.5 * TEXELS_PER_TILE),
    Math.round(0.55 * TEXELS_PER_TILE),
    pixelH - TEXELS_PER_TILE,
    BREACH_PALETTE,
    7,
    rng,
    "west",
  );
  drawDitheredAO(
    pctx,
    TEXELS_PER_TILE,
    Math.round(1.5 * TEXELS_PER_TILE),
    4,
    pixelH - Math.round(2.5 * TEXELS_PER_TILE),
    "east",
  );
  drawDitheredAO(
    pctx,
    pixelW - TEXELS_PER_TILE - 4,
    Math.round(1.5 * TEXELS_PER_TILE),
    4,
    pixelH - Math.round(2.5 * TEXELS_PER_TILE),
    "west",
  );

  px(
    pctx,
    0,
    pixelH - Math.round(0.42 * TEXELS_PER_TILE),
    pixelW,
    Math.round(0.42 * TEXELS_PER_TILE),
    BREACH_PALETTE.outerVoid,
  );
  drawPixelCobbleRow(
    pctx,
    sideVoidW,
    pixelH - TEXELS_PER_TILE,
    pixelW - sideVoidW * 2,
    Math.round(0.58 * TEXELS_PER_TILE),
    BREACH_PALETTE,
    7,
    rng,
    "north",
  );

  // 6. Warm Crackling Stone Fireplace Hearth Alcove on NE wall with 100% Pixel-Dithered Firelight!
  const fireTopY = Math.round(0.52 * TEXELS_PER_TILE);
  // Stone hearth apron & crisp 3-band pixel-stepped amber hearth pool spilling onto the floor
  px(pctx, fireX - 15, Math.round(1.52 * TEXELS_PER_TILE), 30, 7, "#2E2B3A");
  drawPixelRectOutline(pctx, fireX - 15, Math.round(1.52 * TEXELS_PER_TILE), 30, 7, "#4A485E");
  applyPixelSteppedLightPool(
    pctx,
    fireX,
    Math.round(1.95 * TEXELS_PER_TILE),
    38,
    28,
    [255, 214, 108],
    [255, 152, 44],
    [214, 86, 18],
    0.32,
    TEXELS_PER_TILE,
    Math.round(1.5 * TEXELS_PER_TILE),
    pixelW - TEXELS_PER_TILE * 2,
    pixelH - Math.round(2.5 * TEXELS_PER_TILE),
  );
  px(pctx, fireX - 13, fireTopY, 26, 17, INK);
  px(pctx, fireX - 12, fireTopY + 1, 24, 15, "#3E4358");
  px(pctx, fireX - 12, fireTopY + 1, 24, 2, "#626A88");
  px(pctx, fireX - 8, fireTopY + 5, 16, 11, "#140A08");
  // Stacked burning firewood logs + warm crackling flames
  px(pctx, fireX - 6, fireTopY + 13, 12, 2, "#542C14");
  px(pctx, fireX - 5, fireTopY + 9, 10, 5, "#FF6A14");
  px(pctx, fireX - 3, fireTopY + 7, 6, 7, "#FFB830");
  px(pctx, fireX - 2, fireTopY + 10, 4, 4, "#FFF4A8");
  dot(pctx, fireX, fireTopY + 6, "#FFB830");
  dot(pctx, fireX - 3, fireTopY + 6, "#FF8A22");

  // 7. Flanking Twilight Stone Columns
  drawPixelPillarWithDamage(pctx, { col: 2, row: 7, w: 1, h: 2 }, 0, BREACH_PALETTE, rng);
  drawPixelPillarWithDamage(pctx, { col: 21, row: 7, w: 1, h: 2 }, 0, BREACH_PALETTE, rng);

  // 8. Sculpted North Stone Stairwell Archway into Chamber 1 (BREACH_KEEP_DOOR_POS = 480, 100)
  const archW = Math.round(116 * scale);
  const archH = Math.round(64 * scale);
  const ax = Math.round(archX - archW * 0.5);
  const ay = 2;

  applyPixelSteppedLightPool(
    pctx,
    archX,
    ay + archH + 8,
    30,
    18,
    [255, 214, 114],
    [255, 158, 52],
    [212, 98, 24],
    0.26,
    TEXELS_PER_TILE,
    Math.round(1.5 * TEXELS_PER_TILE),
    pixelW - TEXELS_PER_TILE * 2,
    pixelH - Math.round(2.5 * TEXELS_PER_TILE),
  );

  // Outer stepped stone archway pilasters & brass trim
  px(pctx, ax - 5, ay, archW + 10, archH + 1, INK);
  px(pctx, ax - 4, ay + 1, archW + 8, archH - 1, "#3A4054");
  px(pctx, ax - 3, ay + 1, 4, archH - 1, "#525A74");
  px(pctx, ax + archW - 1, ay + 1, 4, archH - 1, "#2A2E3E");
  drawPixelRectOutline(pctx, ax - 3, ay + 1, archW + 6, archH - 1, "#B88C40");
  px(pctx, ax + 2, ay + 3, archW - 4, archH - 3, "#0D0B14");

  // Iron portcullis teeth under archway lintel
  for (let tx = ax + 5; tx < ax + archW - 4; tx += 5) {
    px(pctx, tx, ay + 3, 2, 4, "#4A5266");
    dot(pctx, tx, ay + 6, "#808BA4");
  }

  for (let s = 0; s < 4; s += 1) {
    const sy = ay + archH - 5 - s * 4;
    const inset = 3 + s * 2;
    px(
      pctx,
      ax + inset,
      sy,
      archW - inset * 2,
      3,
      s === 0 ? "#48403A" : s === 1 ? "#36302E" : s === 2 ? "#262226" : "#18161C",
    );
    px(pctx, ax + inset, sy, archW - inset * 2, 1, "rgba(255, 224, 150, 0.16)");
  }

  // Carved bullet-crest keystone at top of Keep archway
  px(pctx, archX - 7, ay, 14, 7, INK);
  px(pctx, archX - 6, ay + 1, 12, 5, "#C89838");
  px(pctx, archX - 4, ay + 1, 8, 2, "#FFE896");
  px(pctx, archX - 1, ay + 2, 2, 3, "#5C3C14");

  // Flanking crimson & gold tapestries framing the Keep archway
  for (const bx of [ax - 13, ax + archW + 5]) {
    px(pctx, bx - 1, Math.round(0.56 * TEXELS_PER_TILE), 10, 14, INK);
    px(pctx, bx, Math.round(0.56 * TEXELS_PER_TILE), 8, 12, "#6E1D28");
    px(pctx, bx + 1, Math.round(0.56 * TEXELS_PER_TILE) + 1, 1, 10, "#B88A3E");
    px(pctx, bx + 6, Math.round(0.56 * TEXELS_PER_TILE) + 1, 1, 10, "#B88A3E");
    px(pctx, bx + 3, Math.round(0.56 * TEXELS_PER_TILE) + 3, 2, 5, "#D8AA46");
  }

  // 100% pixel-dithered warm torchlight pools flanking stairwell archway (ZERO blurry gradient circles!)
  const torchXs = [archX - Math.round(92 * scale), archX + Math.round(92 * scale)];
  for (const tx of torchXs) {
    const ty = Math.round(1.12 * TEXELS_PER_TILE);
    applyPixelSteppedLightPool(
      pctx,
      tx,
      ty + 11,
      26,
      18,
      [255, 212, 108],
      [255, 148, 42],
      [212, 86, 18],
      0.28,
      TEXELS_PER_TILE,
      Math.round(1.5 * TEXELS_PER_TILE),
      pixelW - TEXELS_PER_TILE * 2,
      pixelH - Math.round(2.5 * TEXELS_PER_TILE),
    );
    drawPixelWallSconceBracket(pctx, tx, ty, BREACH_PALETTE);
    px(pctx, tx - 1, ty - 4, 3, 3, "#FF8C24");
    dot(pctx, tx, ty - 3, "#FFF5A8");
  }

  // Corner supply crates & warm lanterns (ref-07 lower-left boxes)
  drawPixelCrate(pctx, TEXELS_PER_TILE + 5, pixelH - Math.round(2.5 * TEXELS_PER_TILE), 10);
  drawPixelCrate(pctx, TEXELS_PER_TILE + 17, pixelH - Math.round(2.2 * TEXELS_PER_TILE), 9);
  drawPixelCrate(pctx, TEXELS_PER_TILE + 6, pixelH - Math.round(1.75 * TEXELS_PER_TILE), 9);
  drawPixelBrassLantern(
    pctx,
    TEXELS_PER_TILE + 29,
    pixelH - Math.round(1.65 * TEXELS_PER_TILE),
    glows,
    scale,
  );
  drawPixelBrassLantern(
    pctx,
    pixelW - TEXELS_PER_TILE - 10,
    pixelH - Math.round(1.65 * TEXELS_PER_TILE),
    glows,
    scale,
  );

  // Blit native 16x16 pixel buffer nearest-neighbor onto destination ctx
  if (useBuffer) {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(surface.canvas, 0, 0, pixelW, pixelH, 0, 0, width, height);
    ctx.restore();
  } else {
    ctx.restore();
  }

  // Multi-layer twilight atmospheric vignette framing the 100% pixel-dithered orb & hearth (zero blurry glows!)
  renderAtmosphericVignette(ctx, width, height, tile, "breach", 2);
}

/**
 * Bakes the Walkable Twilight Stone Breach courtyard into a cached HiDPI `Canvas` (`quality: 1.5`).
 */
export function createBreachCanvas(width = BREACH_ROOM_WIDTH, height = BREACH_ROOM_HEIGHT): Canvas {
  return createCrispCanvas({
    width,
    height,
    quality: 1.5,
    cache: true,
    draw(ctx) {
      drawWalkableBreachBackdrop(ctx, width, height);
    },
  });
}
