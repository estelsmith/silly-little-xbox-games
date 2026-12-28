import type { Canvas } from "excalibur";
import { createCrispCanvas, traceRoundedRect } from "../../shared/ui.ts";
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

const INK = "#0E0C12";

const BIOME_PALETTES: Readonly<Record<ChamberNumber, BiomePalette>> = {
  // Chamber 1: Keep of the Lead Lord (ref-01, ref-02, ref-05, ref-08)
  1: {
    chamber: 1,
    outerVoid: "#060608",
    capLight: "#D5C09B",
    capMid: "#BFA98B",
    capDark: "#8F7A62",
    capRecess: "#141216",
    brickLight: "#B76732",
    brickMid: "#8E4B21",
    brickDark: "#683416",
    brickMortar: "#24130C",
    floorA: "#241A1C",
    floorB: "#332322",
    floorC: "#1D1416",
    floorGrout: "#140F11",
    wearOchre: "#584830",
    wearOchreLight: "#6B563A",
    mossAccent: "#3A492E",
    pitVoid: "#080608",
    pitBrick: "#462018",
    pitBrickDark: "#2A120D",
    pitCurb: "#642C20",
    pitCurbHi: "#944632",
    rugMain: "#58151C",
    rugHi: "#731F27",
    rugTrim: "#C89444",
    rugTrimDark: "#8A5F26",
    bannerColors: ["#7E2E36", "#596070", "#9D7B4A"],
    torchAccent: "#FF8A1F",
    torchGlowRgb: {
      core: [255, 208, 102],
      mid: [255, 138, 31],
      outer: [214, 92, 16],
      peakAlpha: 0.34,
    },
    wallStyle: "brick",
  },
  // Chamber 2: Gungeon Proper (cool navy-slate cathedral stone, ref-06)
  2: {
    chamber: 2,
    outerVoid: "#06080E",
    capLight: "#9CB4A8",
    capMid: "#708878",
    capDark: "#4B5D56",
    capRecess: "#111620",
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
    pitVoid: "#060810",
    pitBrick: "#243044",
    pitBrickDark: "#151D2B",
    pitCurb: "#36455E",
    pitCurbHi: "#5B7094",
    rugMain: "#521626",
    rugHi: "#6F2035",
    rugTrim: "#CCA04A",
    rugTrimDark: "#86622A",
    bannerColors: ["#7C2232", "#4A5EA8", "#8F7448"],
    torchAccent: "#88C0D0",
    torchGlowRgb: {
      core: [184, 242, 252],
      mid: [136, 192, 208],
      outer: [24, 88, 136],
      peakAlpha: 0.34,
    },
    wallStyle: "slate",
  },
  // Chamber 3: Black Powder Mine (coal dirt, oak planks, iron flame grates, steel rails, ref-11)
  3: {
    chamber: 3,
    outerVoid: "#070605",
    capLight: "#A07A54",
    capMid: "#78583B",
    capDark: "#4B3522",
    capRecess: "#14100C",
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
    pitVoid: "#080604",
    pitBrick: "#462A14",
    pitBrickDark: "#28170A",
    pitCurb: "#6A6860",
    pitCurbHi: "#8E8A7E",
    rugMain: "#521E18",
    rugHi: "#6C2B22",
    rugTrim: "#D49638",
    rugTrimDark: "#8A5B1E",
    bannerColors: ["#8C3220", "#584A3C", "#B07C2E"],
    torchAccent: "#FF941A",
    torchGlowRgb: {
      core: [255, 212, 108],
      mid: [255, 148, 26],
      outer: [198, 78, 12],
      peakAlpha: 0.35,
    },
    wallStyle: "timber-rock",
  },
  // Chamber 4: The Hollow (frozen indigo flagstones, skull columns, frosted cornice, spectral cyan, ref-12)
  4: {
    chamber: 4,
    outerVoid: "#040614",
    capLight: "#96BCE0",
    capMid: "#6B96BD",
    capDark: "#2D4C7A",
    capRecess: "#0B0E2A",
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
    pitVoid: "#030514",
    pitBrick: "#18245E",
    pitBrickDark: "#0B1234",
    pitCurb: "#3A5A98",
    pitCurbHi: "#84C8F8",
    rugMain: "#2C1238",
    rugHi: "#421B54",
    rugTrim: "#84B4E8",
    rugTrimDark: "#46689E",
    bannerColors: ["#48266E", "#284484", "#6B88B8"],
    torchAccent: "#6EEEFF",
    torchGlowRgb: {
      core: [220, 254, 255],
      mid: [110, 238, 255],
      outer: [48, 136, 240],
      peakAlpha: 0.36,
    },
    wallStyle: "crypt-ice",
  },
  // Chamber 5: The Forge (riveted forged steel, obsidian slag w/ molten rim, anvil steel caps, lava pits)
  5: {
    chamber: 5,
    outerVoid: "#080406",
    capLight: "#C2B9BD",
    capMid: "#9C9498",
    capDark: "#60585C",
    capRecess: "#160A0E",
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
    pitBrick: "#6E1810",
    pitBrickDark: "#380B08",
    pitCurb: "#6E2318",
    pitCurbHi: "#C82820",
    rugMain: "#4C1018",
    rugHi: "#6A1822",
    rugTrim: "#E0922C",
    rugTrimDark: "#8C4E16",
    bannerColors: ["#8C1C1C", "#4A3A40", "#B86E22"],
    torchAccent: "#F87800",
    torchGlowRgb: {
      core: [255, 224, 96],
      mid: [248, 120, 0],
      outer: [200, 40, 32],
      peakAlpha: 0.38,
    },
    wallStyle: "forge-slag",
  },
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

function drawCobbleBlock(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  palette: BiomePalette,
  brightVariant = false,
): void {
  ctx.fillStyle = INK;
  ctx.fillRect(x, y, w, h);
  const ix = x + 1;
  const iy = y + 1;
  const iw = Math.max(1, w - 2);
  const ih = Math.max(1, h - 2);

  if (palette.wallStyle === "crypt-ice") {
    // Ornate icy-snow Greek-key crypt cornice (ref-12)
    ctx.fillStyle = palette.capDark;
    ctx.fillRect(ix, iy, iw, ih);
    ctx.fillStyle = brightVariant ? palette.capLight : palette.capMid;
    ctx.fillRect(ix + 1, iy + 1, Math.max(1, iw - 2), Math.min(4, Math.max(1, ih * 0.42)));
    // Subtle dark geometric fret inset
    if (iw >= 8 && ih >= 7) {
      ctx.fillStyle = "#141D52";
      ctx.fillRect(ix + 3, iy + Math.floor(ih * 0.46), iw - 6, Math.max(2, Math.floor(ih * 0.34)));
      ctx.fillStyle = palette.capMid;
      ctx.fillRect(ix + 5, iy + Math.floor(ih * 0.56), Math.max(2, iw - 10), 2);
    }
    return;
  }

  if (palette.wallStyle === "forge-slag") {
    // Riveted anvil-steel cap plates (Chamber 5)
    ctx.fillStyle = brightVariant ? palette.capLight : palette.capMid;
    ctx.fillRect(ix, iy, iw, ih);
    ctx.fillStyle = "rgba(255, 240, 236, 0.24)";
    ctx.fillRect(ix, iy, iw, 2);
    ctx.fillStyle = palette.capDark;
    ctx.fillRect(ix, iy + ih - 3, iw, 3);
    if (iw >= 10 && ih >= 6) {
      ctx.fillStyle = "#3E383C";
      ctx.fillRect(ix + 2, iy + 2, 2, 2);
      ctx.fillRect(ix + iw - 4, iy + 2, 2, 2);
    }
    return;
  }

  ctx.fillStyle = brightVariant ? palette.capLight : palette.capMid;
  ctx.fillRect(ix, iy, iw, ih);
  ctx.fillStyle = "rgba(255, 248, 228, 0.28)";
  ctx.fillRect(ix, iy, iw, Math.min(3, Math.max(1, ih * 0.28)));
  ctx.fillStyle = palette.capDark;
  ctx.fillRect(
    ix,
    iy + ih - Math.min(4, Math.max(1, ih * 0.28)),
    iw,
    Math.min(4, Math.max(1, ih * 0.28)),
  );
}

function drawCobbleRow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  palette: BiomePalette,
  stepW: number,
  rng: () => number,
): void {
  let cursor = x;
  let idx = 0;
  while (cursor < x + w - 1) {
    const bw = Math.min(x + w - cursor, stepW + (idx % 2 === 0 ? 2 : -2));
    if (bw <= 2) {
      break;
    }
    drawCobbleBlock(ctx, cursor, y, bw, h, palette, rng() < 0.36);
    cursor += bw;
    idx += 1;
  }
}

function drawCobbleColumn(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  palette: BiomePalette,
  stepH: number,
  rng: () => number,
): void {
  let cursor = y;
  let idx = 0;
  while (cursor < y + h - 1) {
    const bh = Math.min(y + h - cursor, stepH + (idx % 2 === 0 ? 2 : -2));
    if (bh <= 2) {
      break;
    }
    drawCobbleBlock(ctx, x, cursor, w, bh, palette, rng() < 0.34);
    cursor += bh;
    idx += 1;
  }
}

function drawHangingIcicles(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  rng: () => number,
): void {
  let cx = x + 6;
  while (cx < x + w - 8) {
    if (rng() < 0.55) {
      const iw = 4 + Math.floor(rng() * 4);
      const ih = 5 + Math.floor(rng() * 8);
      ctx.fillStyle = "#5098F0";
      ctx.fillRect(cx, y, iw, Math.max(2, ih - 2));
      ctx.fillStyle = "#D0F8F8";
      ctx.fillRect(cx + 1, y, Math.max(2, iw - 2), ih);
      ctx.fillStyle = "#F8F8F8";
      ctx.fillRect(cx + 1, y, Math.max(1, iw - 3), Math.max(2, ih * 0.45));
    }
    cx += 10 + Math.floor(rng() * 14);
  }
}

function drawBrickFacade(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  palette: BiomePalette,
  rng: () => number,
): void {
  ctx.fillStyle = palette.brickMortar;
  ctx.fillRect(x, y, w, h);

  if (palette.wallStyle === "timber-rock") {
    // Chamber 3 Black Powder Mine: rough coal-rock strata framed by heavy oak timber beams (ref-11)
    const rockRows = Math.max(2, Math.round(h / 12));
    const rowH = h / rockRows;
    for (let r = 0; r < rockRows; r += 1) {
      const by = y + r * rowH;
      const off = r % 2 === 0 ? 0 : 12;
      for (let bx = x - off; bx < x + w; bx += 24) {
        const rx = Math.max(x + 1, bx + 1);
        const rw = Math.min(x + w - 1, bx + 23) - rx;
        if (rw <= 2) {
          continue;
        }
        const roll = rng();
        ctx.fillStyle = roll < 0.35 ? "#3E3228" : roll < 0.72 ? "#2E241C" : "#221A14";
        ctx.fillRect(rx, by + 1, rw, Math.max(2, rowH - 2));
        ctx.fillStyle = "rgba(255, 210, 150, 0.08)";
        ctx.fillRect(rx, by + 1, rw, 2);
      }
    }
    // Horizontal top timber lintel beam
    ctx.fillStyle = palette.brickMid;
    ctx.fillRect(x, y, w, 7);
    ctx.fillStyle = palette.brickLight;
    ctx.fillRect(x, y + 1, w, 2);
    // Vertical timber mine-shaft support posts with iron bolts
    for (let px = x + 36; px < x + w - 24; px += 92) {
      ctx.fillStyle = INK;
      ctx.fillRect(px - 1, y, 12, h);
      ctx.fillStyle = palette.brickMid;
      ctx.fillRect(px, y + 1, 10, h - 2);
      ctx.fillStyle = palette.brickLight;
      ctx.fillRect(px + 2, y + 1, 3, h - 2);
      ctx.fillStyle = "#6A6860";
      ctx.fillRect(px + 3, y + 5, 3, 3);
      ctx.fillRect(px + 3, y + h - 8, 3, 3);
    }
    return;
  }

  const brickRows = Math.max(2, Math.round(h / 11));
  const rowH = h / brickRows;
  const brickW = palette.wallStyle === "crypt-ice" ? 24 : 20;

  for (let r = 0; r < brickRows; r += 1) {
    const by = y + r * rowH;
    const offset = r % 2 === 0 ? 0 : brickW * 0.5;
    for (let bx = x - offset; bx < x + w; bx += brickW) {
      const rx = Math.max(x + 1, bx + 1);
      const rw = Math.min(x + w - 1, bx + brickW - 1) - rx;
      if (rw <= 2) {
        continue;
      }
      const shadeRoll = rng();
      ctx.fillStyle =
        shadeRoll < 0.32
          ? palette.brickLight
          : shadeRoll < 0.74
            ? palette.brickMid
            : palette.brickDark;
      const rh = Math.max(2, rowH - 2);
      ctx.fillRect(rx, by + 1, rw, rh);

      ctx.fillStyle =
        palette.wallStyle === "crypt-ice"
          ? "rgba(140, 210, 255, 0.16)"
          : palette.wallStyle === "forge-slag"
            ? "rgba(255, 110, 80, 0.14)"
            : "rgba(255, 224, 178, 0.14)";
      ctx.fillRect(rx, by + 1, rw, 2);
      ctx.fillStyle = "rgba(0, 0, 0, 0.24)";
      ctx.fillRect(rx, by + rh - 1, rw, 2);

      if (shadeRoll > 0.86 && rw > 8) {
        ctx.fillStyle = palette.brickMortar;
        ctx.fillRect(rx + Math.floor(rw * 0.45), by + 3, 3, 2);
      }
    }
  }

  // Chamber 5 Forge: glowing molten slag rim & lava vents along wall base
  if (palette.wallStyle === "forge-slag") {
    ctx.fillStyle = "#C82820";
    ctx.fillRect(x, y + h - 3, w, 3);
    ctx.fillStyle = "rgba(248, 120, 0, 0.42)";
    for (let vx = x + 28; vx < x + w - 24; vx += 64) {
      ctx.fillRect(vx, y + h - 5, 14, 4);
    }
  }

  // Chamber 4 Hollow: snow frost ledge & hanging pale-cyan icicles
  if (palette.wallStyle === "crypt-ice") {
    ctx.fillStyle = "rgba(208, 248, 248, 0.55)";
    ctx.fillRect(x, y, w, 3);
    drawHangingIcicles(ctx, x, y + 2, w, rng);
  }
}

function drawStoneFloorMosaics(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  palette: BiomePalette,
  rng: () => number,
): void {
  const tile = desc.tileSize;
  const width = desc.cols * tile;
  const height = desc.rows * tile;
  const floorLeft = tile;
  const floorTop = tile * 1.5;
  const floorRight = width - tile;
  const floorBottom = height - tile;

  ctx.fillStyle = palette.floorGrout;
  ctx.fillRect(floorLeft, floorTop, floorRight - floorLeft, floorBottom - floorTop);

  // Chamber 3 Black Powder Mine: coal dirt + oak plank workways + riveted iron flame grates + steel rails (ref-11)
  if (desc.chamber === 3) {
    drawMineIndustrialFloor(ctx, desc, palette, rng);
    return;
  }

  // Chamber 5 The Forge: riveted forged-steel deck plates w/ obsidian seams
  if (desc.chamber === 5) {
    drawForgeSteelFloor(ctx, desc, palette, rng);
    return;
  }

  // Track which cells are consumed by 2x2 large flagstones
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
      const tx = c * tile;
      const ty = r * tile;
      const roll = rng();

      // Chamber 4 Hollow: elongated crypt brick flagstones (ref-12)
      if (desc.chamber === 4) {
        const halfH = tile * 0.5;
        for (let sr = 0; sr < 2; sr += 1) {
          const offset = sr % 2 === 0 ? 0 : 8;
          const sRoll = rng();
          ctx.fillStyle =
            sRoll < 0.48 ? palette.floorA : sRoll < 0.8 ? palette.floorB : palette.floorC;
          ctx.fillRect(tx + 1, ty + sr * halfH + 1, tile - 2, halfH - 2);
          ctx.fillStyle = "rgba(140, 210, 255, 0.05)";
          ctx.fillRect(tx + 2, ty + sr * halfH + 2, tile - 4, 2);
          ctx.fillStyle = palette.floorGrout;
          ctx.fillRect(tx + ((tile * 0.5 + offset) % (tile - 4)), ty + sr * halfH, 2, halfH);
        }
        if (rng() < 0.08) {
          ctx.fillStyle = "rgba(80, 152, 240, 0.14)";
          ctx.fillRect(tx + 4, ty + 4, 8, 5);
        }
        continue;
      }

      // 2x2 large hero flagstones (ref-01 / ref-02)
      if (
        roll < 0.22 &&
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
        const sz = tile * 2 - 2;
        ctx.fillStyle = rng() < 0.55 ? palette.floorB : palette.floorA;
        ctx.fillRect(tx + 1, ty + 1, sz, sz);
        ctx.fillStyle = "rgba(255, 232, 200, 0.045)";
        ctx.fillRect(tx + 2, ty + 2, sz - 2, 3);
        ctx.fillRect(tx + 2, ty + 2, 3, sz - 2);
        ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
        ctx.fillRect(tx + 2, ty + sz - 2, sz - 2, 3);
        if (rng() < 0.45) {
          ctx.strokeStyle = "rgba(10, 6, 8, 0.42)";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          const sx = tx + 10 + rng() * 24;
          const sy = ty + 8 + rng() * 22;
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + 10 + rng() * 14, sy + 8 + rng() * 12);
          ctx.lineTo(sx + 18 + rng() * 16, sy + 18 + rng() * 16);
          ctx.stroke();
        }
        continue;
      }

      // 0.5x0.5 mosaic quad cobbles
      if (roll > 0.78) {
        const half = tile * 0.5;
        for (let qy = 0; qy < 2; qy += 1) {
          for (let qx = 0; qx < 2; qx += 1) {
            const qRoll = rng();
            ctx.fillStyle =
              qRoll < 0.48 ? palette.floorA : qRoll < 0.82 ? palette.floorB : palette.floorC;
            ctx.fillRect(tx + qx * half + 1, ty + qy * half + 1, half - 2, half - 2);
            ctx.fillStyle = "rgba(255, 240, 210, 0.035)";
            ctx.fillRect(tx + qx * half + 2, ty + qy * half + 2, half - 4, 2);
          }
        }
        continue;
      }

      // Standard 1x1 stone flagstone
      ctx.fillStyle = roll < 0.52 ? palette.floorA : roll < 0.72 ? palette.floorB : palette.floorC;
      ctx.fillRect(tx + 1, ty + 1, tile - 2, tile - 2);
      ctx.fillStyle = "rgba(255, 232, 200, 0.04)";
      ctx.fillRect(tx + 2, ty + 2, tile - 4, 2.5);
      ctx.fillStyle = "rgba(0, 0, 0, 0.16)";
      ctx.fillRect(tx + 2, ty + tile - 3, tile - 4, 2);

      if (rng() < 0.07) {
        ctx.fillStyle = palette.mossAccent;
        ctx.fillRect(tx + 3, ty + tile - 7, 6, 4);
      }

      if (rng() < 0.2) {
        ctx.strokeStyle = "rgba(12, 8, 10, 0.38)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(tx + 6 + rng() * 14, ty + 6 + rng() * 12);
        ctx.lineTo(tx + 16 + rng() * 16, ty + 18 + rng() * 14);
        ctx.stroke();
      }
    }
  }

  // Organic ochre wear paths connecting doorways through room center (Ch.1 Keep ref-01)
  if (desc.chamber === 1 && (desc.kind === "combat" || desc.kind === "entry")) {
    const cx = width * 0.5;
    const cy = height * 0.5 + tile * 0.15;
    ctx.save();
    ctx.globalAlpha = 0.26;
    for (const door of desc.doors) {
      let endX = cx;
      let endY = cy;
      if (door.dir === "north") {
        endY = floorTop + 8;
      } else if (door.dir === "south") {
        endY = floorBottom - 8;
      } else if (door.dir === "west") {
        endX = floorLeft + 8;
      } else {
        endX = floorRight - 8;
      }
      const steps = 10;
      for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        const px = cx + (endX - cx) * t + (rng() - 0.5) * 14;
        const py = cy + (endY - cy) * t + (rng() - 0.5) * 14;
        const pw = 18 + rng() * 16;
        const ph = 14 + rng() * 12;
        ctx.fillStyle = i % 2 === 0 ? palette.wearOchre : palette.wearOchreLight;
        ctx.fillRect(px - pw * 0.5, py - ph * 0.5, pw, ph);
      }
    }
    ctx.restore();
  }

  // Chamber 4 Hollow: glossy translucent ice patches (room.iceBoxes)
  if (desc.iceBoxes && desc.iceBoxes.length > 0) {
    drawHollowIcePatches(ctx, desc.iceBoxes);
  }
}

function drawMineIndustrialFloor(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  palette: BiomePalette,
  rng: () => number,
): void {
  const tile = desc.tileSize;
  const width = desc.cols * tile;
  const height = desc.rows * tile;
  const floorLeft = tile;
  const floorTop = tile * 1.5;
  const floorRight = width - tile;
  const floorBottom = height - tile;

  // Base coal dirt & rough mine stone
  ctx.fillStyle = palette.floorA;
  ctx.fillRect(floorLeft, floorTop, floorRight - floorLeft, floorBottom - floorTop);

  for (let r = 1; r < desc.rows - 1; r += 1) {
    for (let c = 1; c < desc.cols - 1; c += 1) {
      const tx = c * tile;
      const ty = r * tile;
      const isCenterLane =
        Math.abs(c - desc.cols * 0.5) < 4.5 || Math.abs(r - desc.rows * 0.5) < 2.2;
      const roll = rng();

      if (isCenterLane || roll < 0.45) {
        // Dark oak mine floorboards with iron rivets (ref-11)
        const plankH = tile * 0.333;
        for (let p = 0; p < 3; p += 1) {
          const py = ty + p * plankH;
          ctx.fillStyle = (c + p) % 2 === 0 ? "#301810" : "#28140D";
          ctx.fillRect(tx + 1, py + 1, tile - 2, plankH - 1.5);
          ctx.fillStyle = "rgba(160, 88, 32, 0.12)";
          ctx.fillRect(tx + 2, py + 1.5, tile - 4, 1.5);
          // Iron plank nail heads
          ctx.fillStyle = "#140B06";
          ctx.fillRect(tx + 4, py + 3, 2, 2);
          ctx.fillRect(tx + tile - 6, py + 3, 2, 2);
        }
      } else if (roll < 0.78) {
        // Riveted iron perforated flame-grate floor plate (ref-11!)
        ctx.fillStyle = "#181410";
        ctx.fillRect(tx + 1, ty + 1, tile - 2, tile - 2);
        ctx.fillStyle = "#302820";
        ctx.fillRect(tx + 2, ty + 2, tile - 4, tile - 4);
        ctx.strokeStyle = "#483E34";
        ctx.lineWidth = 1;
        ctx.strokeRect(tx + 2.5, ty + 2.5, tile - 5, tile - 5);

        const hasEmber = (c + r) % 5 === 0 && rng() < 0.55;
        for (let gy = 0; gy < 3; gy += 1) {
          for (let gx = 0; gx < 3; gx += 1) {
            const hx = tx + 7 + gx * 10;
            const hy = ty + 7 + gy * 10;
            ctx.fillStyle = hasEmber && gx === 1 && gy === 1 ? "#FF941A" : "#120E0B";
            ctx.fillRect(hx, hy, 5, 5);
            if (hasEmber && gx === 1 && gy === 1) {
              ctx.fillStyle = "rgba(255, 148, 26, 0.28)";
              ctx.fillRect(hx - 3, hy - 3, 11, 11);
            }
          }
        }
      } else {
        // Dark coal dirt slab with grit specks
        ctx.fillStyle = roll < 0.9 ? palette.floorA : palette.floorC;
        ctx.fillRect(tx + 1, ty + 1, tile - 2, tile - 2);
        ctx.fillStyle = "#2A2218";
        ctx.fillRect(tx + 6 + Math.floor(rng() * 18), ty + 8 + Math.floor(rng() * 16), 4, 3);
      }
    }
  }

  // Steel minecart rails with oak sleepers running along a clean track band (combat / entry / boss)
  if (desc.kind === "combat" || desc.kind === "entry" || desc.kind === "boss") {
    const railY = Math.round(height * 0.5 + tile * 0.15);
    const railGap = 18;
    const startX = floorLeft + tile * 0.5;
    const endX = floorRight - tile * 0.5;

    // Wooden sleepers
    ctx.fillStyle = "#3A2010";
    for (let sx = startX; sx < endX; sx += 16) {
      ctx.fillRect(sx, railY - railGap * 0.5 - 4, 6, railGap + 8);
      ctx.fillStyle = "#180D06";
      ctx.fillRect(sx + 2, railY - railGap * 0.5 - 3, 2, 2);
      ctx.fillRect(sx + 2, railY + railGap * 0.5 + 1, 2, 2);
      ctx.fillStyle = "#3A2010";
    }
    // Twin steel rails (#6a6860)
    ctx.fillStyle = "#22201C";
    ctx.fillRect(startX - 2, railY - railGap * 0.5 - 1, endX - startX + 4, 5);
    ctx.fillRect(startX - 2, railY + railGap * 0.5 - 3, endX - startX + 4, 5);
    ctx.fillStyle = "#6A6860";
    ctx.fillRect(startX - 2, railY - railGap * 0.5, endX - startX + 4, 3);
    ctx.fillRect(startX - 2, railY + railGap * 0.5 - 2, endX - startX + 4, 3);
    ctx.fillStyle = "#9C988C";
    ctx.fillRect(startX - 2, railY - railGap * 0.5, endX - startX + 4, 1);
    ctx.fillRect(startX - 2, railY + railGap * 0.5 - 2, endX - startX + 4, 1);
  }
}

function drawForgeSteelFloor(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  palette: BiomePalette,
  rng: () => number,
): void {
  const tile = desc.tileSize;

  for (let r = 1; r < desc.rows - 1; r += 1) {
    for (let c = 1; c < desc.cols - 1; c += 1) {
      const tx = c * tile;
      const ty = r * tile;
      const roll = rng();

      // Riveted forged-steel deck plate (kept strictly <= 30% luminance!)
      ctx.fillStyle = roll < 0.52 ? palette.floorA : roll < 0.8 ? palette.floorB : palette.floorC;
      ctx.fillRect(tx + 1, ty + 1, tile - 2, tile - 2);

      // Subtle bevel & forged plate seam
      ctx.fillStyle = "rgba(180, 120, 130, 0.08)";
      ctx.fillRect(tx + 2, ty + 2, tile - 4, 2);
      ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
      ctx.fillRect(tx + 2, ty + tile - 3, tile - 4, 2);

      // Corner forged steel rivets
      ctx.fillStyle = "#501828";
      ctx.fillRect(tx + 4, ty + 4, 3, 3);
      ctx.fillRect(tx + tile - 7, ty + 4, 3, 3);
      ctx.fillRect(tx + 4, ty + tile - 7, 3, 3);
      ctx.fillRect(tx + tile - 7, ty + tile - 7, 3, 3);

      // Occasional glowing slag grate slit
      if (roll > 0.92) {
        ctx.fillStyle = "#16060A";
        ctx.fillRect(tx + 10, ty + 14, tile - 20, 10);
        ctx.fillStyle = "rgba(200, 40, 32, 0.55)";
        ctx.fillRect(tx + 12, ty + 17, tile - 24, 4);
      }
    }
  }
}

function drawHollowIcePatches(ctx: CanvasRenderingContext2D, iceBoxes: readonly RectBox[]): void {
  const px = 4;
  ctx.save();
  for (const box of iceBoxes) {
    const x0 = Math.round(box.x / px) * px;
    const y0 = Math.round(box.y / px) * px;
    const cols = Math.max(4, Math.floor(box.w / px));
    const rows = Math.max(4, Math.floor(box.h / px));
    const rng = createSeededRng(
      (Math.floor(box.x) * 73856093) ^ (Math.floor(box.y) * 19349663) ^ 0x4c17,
    );

    // Build deterministic jagged crystalline slab mask per row/column
    const topInset = new Int8Array(cols);
    const botInset = new Int8Array(cols);
    const leftInset = new Int8Array(rows);
    const rightInset = new Int8Array(rows);

    for (let c = 0; c < cols; c += 1) {
      const cornerDist = Math.min(c, cols - 1 - c);
      const cornerStep = cornerDist === 0 ? 3 : cornerDist === 1 ? 2 : cornerDist === 2 ? 1 : 0;
      const jag = cornerDist > 2 && rng() < 0.34 ? 1 : 0;
      topInset[c] = cornerStep + jag;
      botInset[c] = cornerStep + (cornerDist > 2 && rng() < 0.34 ? 1 : 0);
    }
    for (let r = 0; r < rows; r += 1) {
      const cornerDist = Math.min(r, rows - 1 - r);
      const cornerStep = cornerDist === 0 ? 3 : cornerDist === 1 ? 2 : cornerDist === 2 ? 1 : 0;
      leftInset[r] = cornerStep + (cornerDist > 2 && rng() < 0.34 ? 1 : 0);
      rightInset[r] = cornerStep + (cornerDist > 2 && rng() < 0.34 ? 1 : 0);
    }

    const isInside = (c: number, r: number): boolean => {
      if (c < 0 || c >= cols || r < 0 || r >= rows) {
        return false;
      }
      const ti = topInset[c] ?? 0;
      const bi = botInset[c] ?? 0;
      const li = leftInset[r] ?? 0;
      const ri = rightInset[r] ?? 0;
      return r >= ti && r < rows - bi && c >= li && c < cols - ri;
    };

    // 1. Subdued translucent glacier-blue body + stepped crystalline edge outline (<= 28% luminance)
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if (!isInside(c, r)) {
          continue;
        }
        const cx = x0 + c * px;
        const cy = y0 + r * px;
        const nTop = isInside(c, r - 1);
        const nBot = isInside(c, r + 1);
        const nLeft = isInside(c - 1, r);
        const nRight = isInside(c + 1, r);

        // Dark outer ice-crust seam on exposed jagged border cells
        if (!nTop || !nBot || !nLeft || !nRight) {
          ctx.fillStyle = "rgba(8, 16, 48, 0.78)";
          ctx.fillRect(cx, cy, px, px);
          // Crisp frosted pixel rim on lit north/west jagged faces, deeper indigo on south/east
          ctx.fillStyle = !nTop || !nLeft ? "rgba(107, 150, 189, 0.56)" : "rgba(45, 76, 122, 0.62)";
          ctx.fillRect(cx + (!nLeft ? 1 : 0), cy + (!nTop ? 1 : 0), px - 1, px - 1);
          continue;
        }

        // Interior translucent deep glacier fill
        ctx.fillStyle = (c + r) % 7 === 0 ? "rgba(48, 98, 174, 0.34)" : "rgba(32, 76, 152, 0.3)";
        ctx.fillRect(cx, cy, px, px);

        // Stepped inner frost highlight band near north/west edges
        const nearTopLeft = !isInside(c, r - 2) || !isInside(c - 2, r);
        if (nearTopLeft) {
          ctx.fillStyle = "rgba(116, 178, 224, 0.16)";
          ctx.fillRect(cx, cy, px, px);
        }

        // Crisp 45-degree pixel-stepped diagonal crystalline glint streaks
        const diag = (c + r) % 11;
        if (diag === 0 && c > 2 && c < cols - 3 && r > 2 && r < rows - 3) {
          ctx.fillStyle = "rgba(168, 218, 246, 0.24)";
          ctx.fillRect(cx, cy, px, px);
        } else if (diag === 1 && (c * 3 + r) % 5 === 0 && r > 3 && r < rows - 3) {
          ctx.fillStyle = "rgba(214, 242, 255, 0.32)";
          ctx.fillRect(cx, cy, px, px);
        }
      }
    }

    // 2. Stepped internal ice fracture cracks (orthogonal pixel stairs, zero smooth strokes)
    const crackCount = Math.max(2, Math.floor((cols + rows) / 14));
    for (let k = 0; k < crackCount; k += 1) {
      let cc = 3 + Math.floor(rng() * Math.max(2, cols - 6));
      let cr = 3 + Math.floor(rng() * Math.max(2, rows - 6));
      const steps = 4 + Math.floor(rng() * 5);
      const dirX = rng() < 0.5 ? 1 : -1;
      for (let s = 0; s < steps; s += 1) {
        if (!isInside(cc, cr)) {
          break;
        }
        ctx.fillStyle = "rgba(10, 18, 56, 0.52)";
        ctx.fillRect(x0 + cc * px, y0 + cr * px, px, 2);
        ctx.fillStyle = "rgba(148, 204, 236, 0.28)";
        ctx.fillRect(x0 + cc * px, y0 + cr * px + 2, px, 2);
        if (s % 2 === 0) {
          cc += dirX;
        } else {
          cr += 1;
        }
      }
    }
  }
  ctx.restore();
}

function drawWoodPlankFloor(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  rng: () => number,
): void {
  const tile = desc.tileSize;
  const width = desc.cols * tile;
  const height = desc.rows * tile;
  const floorLeft = tile;
  const floorTop = tile * 1.5;
  const floorRight = width - tile;
  const floorBottom = height - tile;

  ctx.fillStyle = "#1C0E04";
  ctx.fillRect(floorLeft, floorTop, floorRight - floorLeft, floorBottom - floorTop);

  const plankH = 14;
  const plankW = 68;
  let rowIdx = 0;
  for (let py = floorTop; py < floorBottom; py += plankH) {
    const offset = (rowIdx % 3) * 24;
    const h = Math.min(plankH - 1.5, floorBottom - py);
    for (let px = floorLeft - offset; px < floorRight; px += plankW) {
      const rx = Math.max(floorLeft, px + 1);
      const rw = Math.min(floorRight, px + plankW - 1) - rx;
      if (rw <= 2) {
        continue;
      }
      const tone = rng();
      ctx.fillStyle = tone < 0.35 ? "#39200C" : tone < 0.75 ? "#452710" : "#301908";
      ctx.fillRect(rx, py + 1, rw, h);
      ctx.fillStyle = "rgba(140, 88, 42, 0.15)";
      ctx.fillRect(rx + 2, py + 2, rw - 4, 2);

      if (rw > 18) {
        ctx.fillStyle = "#170B03";
        ctx.fillRect(rx + 4, py + 3, 2, 2);
        ctx.fillRect(rx + 4, py + h - 3, 2, 2);
        ctx.fillRect(rx + rw - 6, py + 3, 2, 2);
        ctx.fillRect(rx + rw - 6, py + h - 3, 2, 2);
      }

      if (rng() < 0.14) {
        ctx.strokeStyle = "rgba(18, 8, 2, 0.35)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(rx + 8, py + h * 0.5);
        ctx.lineTo(rx + rw - 8, py + h * 0.5);
        ctx.stroke();
      }
    }
    rowIdx += 1;
  }
}

function drawOrnateCarpet(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  palette: BiomePalette,
  withTassels: boolean,
): void {
  ctx.save();
  ctx.fillStyle = "rgba(6, 4, 8, 0.42)";
  ctx.fillRect(x + 3, y + 4, w, h);

  if (withTassels) {
    ctx.fillStyle = palette.rugTrim;
    for (let ty = y + 4; ty < y + h - 4; ty += 7) {
      ctx.fillRect(x - 5, ty, 5, 3);
      ctx.fillRect(x + w, ty, 5, 3);
    }
  }

  ctx.fillStyle = palette.rugMain;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = palette.rugHi;
  ctx.fillRect(x + 10, y + 10, w - 20, h - 20);

  ctx.strokeStyle = "rgba(200, 148, 68, 0.16)";
  ctx.lineWidth = 1.5;
  const step = 26;
  for (let cy = y + 24; cy < y + h - 18; cy += step) {
    for (let cx = x + 24; cx < x + w - 18; cx += step) {
      ctx.beginPath();
      ctx.moveTo(cx, cy - 7);
      ctx.lineTo(cx + 7, cy);
      ctx.lineTo(cx, cy + 7);
      ctx.lineTo(cx - 7, cy);
      ctx.closePath();
      ctx.stroke();
    }
  }

  ctx.strokeStyle = palette.rugTrim;
  ctx.lineWidth = 3;
  ctx.strokeRect(x + 5, y + 5, w - 10, h - 10);
  ctx.strokeStyle = palette.rugTrimDark;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x + 10, y + 10, w - 20, h - 20);

  ctx.fillStyle = palette.rugTrim;
  const corners: readonly (readonly [number, number])[] = [
    [x + 8, y + 8],
    [x + w - 12, y + 8],
    [x + 8, y + h - 12],
    [x + w - 12, y + h - 12],
  ];
  for (const [rx, ry] of corners) {
    ctx.fillRect(rx, ry, 5, 5);
  }
  ctx.restore();
}

function drawFloorCandleCluster(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  flameColor = "#FF8C24",
  glowRgba = "rgba(255, 178, 64, 0.32)",
): void {
  const glow = ctx.createRadialGradient(x, y - 2, 2, x, y - 2, 26);
  glow.addColorStop(0, glowRgba);
  glow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y - 2, 26, 0, Math.PI * 2);
  ctx.fill();

  const offsets: readonly (readonly [number, number, number])[] = [
    [-5, 2, 7],
    [2, -1, 9],
    [7, 3, 6],
  ];
  for (const [ox, oy, h] of offsets) {
    ctx.fillStyle = INK;
    ctx.fillRect(x + ox - 2.5, y + oy - h - 1, 5, h + 2);
    ctx.fillStyle = "#E8DEC4";
    ctx.fillRect(x + ox - 1.5, y + oy - h, 3, h);
    ctx.fillStyle = flameColor;
    ctx.fillRect(x + ox - 1.5, y + oy - h - 3.5, 3, 3.5);
    ctx.fillStyle = "#FFF5C8";
    ctx.fillRect(x + ox - 0.8, y + oy - h - 2.5, 1.6, 2);
  }
}

function drawDecorativeBarrel(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  const w = 20;
  const h = 24;
  const x = cx - w * 0.5;
  const y = cy - h * 0.5;

  ctx.fillStyle = "rgba(6, 4, 8, 0.44)";
  ctx.beginPath();
  ctx.ellipse(cx + 1, cy + h * 0.48, w * 0.54, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  traceRoundedRect(ctx, x - 1, y - 1, w + 2, h + 2, 5);
  ctx.fillStyle = INK;
  ctx.fill();

  traceRoundedRect(ctx, x, y, w, h, 4);
  ctx.fillStyle = "#6B4223";
  ctx.fill();
  ctx.fillStyle = "#82522C";
  ctx.fillRect(x + 3, y + 2, 5, h - 4);
  ctx.fillStyle = "#4D2E16";
  ctx.fillRect(x + w - 5, y + 2, 4, h - 4);

  ctx.fillStyle = "#8C5B32";
  ctx.fillRect(x + 2, y + 1.5, w - 4, 5);
  ctx.fillStyle = "#3E2412";
  ctx.fillRect(x + 4, y + 3, w - 8, 2);

  ctx.fillStyle = "#383E4A";
  ctx.fillRect(x, y + 6, w, 3.2);
  ctx.fillRect(x, y + h - 8.5, w, 3.2);
  ctx.fillStyle = "#7D879A";
  ctx.fillRect(x + 3, y + 6.5, 5, 1.4);
  ctx.fillRect(x + 3, y + h - 8, 5, 1.4);
}

function drawDecorativeCrate(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
): void {
  ctx.fillStyle = "rgba(6, 4, 8, 0.45)";
  ctx.fillRect(x + 2, y + 4, size, size);

  ctx.fillStyle = INK;
  ctx.fillRect(x - 1, y - 1, size + 2, size + 2);
  ctx.fillStyle = "#7A4C24";
  ctx.fillRect(x, y, size, size);
  ctx.fillStyle = "#5B3618";
  ctx.fillRect(x + 3, y + 3, size - 6, size - 6);

  ctx.strokeStyle = "#8F5C2E";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x + 4, y + size - 4);
  ctx.lineTo(x + size - 4, y + 4);
  ctx.stroke();

  ctx.fillStyle = "#A46E3C";
  ctx.fillRect(x + 1, y + 1, size - 2, 3);
  ctx.fillStyle = "#26180E";
  ctx.fillRect(x + 2, y + 2, 2, 2);
  ctx.fillRect(x + size - 4, y + 2, 2, 2);
  ctx.fillRect(x + 2, y + size - 4, 2, 2);
  ctx.fillRect(x + size - 4, y + size - 4, 2, 2);
}

function drawShopBrassLantern(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  const glow = ctx.createRadialGradient(x, y, 2, x, y, 28);
  glow.addColorStop(0, "rgba(255, 198, 86, 0.34)");
  glow.addColorStop(0.55, "rgba(255, 148, 36, 0.12)");
  glow.addColorStop(1, "rgba(255, 120, 20, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, 28, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = INK;
  ctx.fillRect(x - 5, y - 7, 10, 14);
  ctx.fillStyle = "#9C7A3C";
  ctx.fillRect(x - 4, y - 6, 8, 2.5);
  ctx.fillRect(x - 4, y + 3.5, 8, 2.5);
  ctx.fillStyle = "#FFB838";
  ctx.fillRect(x - 3, y - 3.5, 6, 7);
  ctx.fillStyle = "#FFF7B8";
  ctx.fillRect(x - 1.5, y - 2, 3, 4);
}

function drawCandlelitMapTable(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  // Authentic round candlelit Gungeon map table to the right of Bello's L-counter (ref-04)
  const r = 34;
  ctx.save();
  // Drop shadow
  ctx.fillStyle = "rgba(6, 4, 8, 0.5)";
  ctx.beginPath();
  ctx.ellipse(cx + 2, cy + 5, r + 2, r * 0.92, 0, 0, Math.PI * 2);
  ctx.fill();

  // Table outer oak rim
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#6E5A3E";
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#8C7654";
  ctx.beginPath();
  ctx.arc(cx, cy - 1, r - 4, 0, Math.PI * 2);
  ctx.fill();

  // Unrolled parchment map in center
  ctx.fillStyle = INK;
  ctx.fillRect(cx - 21, cy - 17, 42, 34);
  ctx.fillStyle = "#C8B88A";
  ctx.fillRect(cx - 19, cy - 15, 38, 30);
  // Wooden scroll rods left/right
  ctx.fillStyle = "#5C3A1C";
  ctx.fillRect(cx - 22, cy - 16, 4, 32);
  ctx.fillRect(cx + 18, cy - 16, 4, 32);
  // Hand-drawn map regions (blue river, green grove, crimson citadel dot)
  ctx.fillStyle = "#3E6EB8";
  ctx.fillRect(cx - 14, cy - 11, 5, 12);
  ctx.fillRect(cx + 2, cy + 2, 11, 4);
  ctx.fillStyle = "#3E8C44";
  ctx.fillRect(cx - 8, cy + 4, 9, 6);
  ctx.fillStyle = "#A4343C";
  ctx.fillRect(cx + 5, cy - 10, 6, 6);
  ctx.fillStyle = "#6E5838";
  ctx.fillRect(cx - 5, cy - 4, 10, 3);

  // Ring of 4 warm floor candles around the map table
  const candlePts: readonly (readonly [number, number])[] = [
    [cx, cy - r - 8],
    [cx + r + 8, cy],
    [cx, cy + r + 10],
    [cx - r - 8, cy],
  ];
  for (const [kx, ky] of candlePts) {
    drawFloorCandleCluster(ctx, kx, ky);
  }
  ctx.restore();
}

function drawStockedShopShelf(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  variant: "left" | "right",
): void {
  ctx.fillStyle = "rgba(6, 4, 8, 0.5)";
  ctx.fillRect(x + 2, y + h, w, 7);

  ctx.fillStyle = INK;
  ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
  ctx.fillStyle = "#5C351A";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "#84522A";
  ctx.fillRect(x + 1, y + 1, w - 2, 3);
  ctx.fillStyle = "#3E220E";
  ctx.fillRect(x + 1, y + h - 3, w - 2, 2.5);

  const bayH = Math.floor((h - 12) * 0.5);
  const bay1Y = y + 5;
  const bay2Y = y + 8 + bayH;
  ctx.fillStyle = "#221209";
  ctx.fillRect(x + 4, bay1Y, w - 8, bayH);
  ctx.fillRect(x + 4, bay2Y, w - 8, bayH);
  ctx.fillStyle = "#7D4C26";
  ctx.fillRect(x + 4, bay1Y + bayH, w - 8, 2);

  if (variant === "left") {
    // Green Bullet-helm bust
    ctx.fillStyle = INK;
    ctx.fillRect(x + 9, y - 11, 14, 11);
    ctx.fillStyle = "#4F6A4A";
    ctx.fillRect(x + 10, y - 10, 12, 9);
    ctx.fillStyle = "#79986E";
    ctx.fillRect(x + 11, y - 9, 10, 3);
    ctx.fillStyle = "#D4A438";
    ctx.fillRect(x + 12, y - 5, 3, 2);
    ctx.fillRect(x + 17, y - 5, 3, 2);
    // Slate spellbook
    ctx.fillStyle = INK;
    ctx.fillRect(x + 42, y - 8, 16, 8);
    ctx.fillStyle = "#58687E";
    ctx.fillRect(x + 43, y - 7, 14, 6);
    ctx.fillStyle = "#E4DEC8";
    ctx.fillRect(x + 44, y - 4, 12, 2);
    // Tiny orange shop cat figurine (ref-04!)
    ctx.fillStyle = INK;
    ctx.fillRect(x + w - 28, y - 11, 13, 11);
    ctx.fillStyle = "#DF8434";
    ctx.fillRect(x + w - 27, y - 9, 11, 8);
    ctx.fillRect(x + w - 27, y - 11, 3, 3);
    ctx.fillRect(x + w - 19, y - 11, 3, 3);
    ctx.fillStyle = "#161010";
    ctx.fillRect(x + w - 25, y - 7, 2, 2);
    ctx.fillRect(x + w - 20, y - 7, 2, 2);
  } else {
    ctx.fillStyle = INK;
    ctx.fillRect(x + 12, y - 9, 18, 9);
    ctx.fillStyle = "#3E6B42";
    ctx.fillRect(x + 13, y - 8, 16, 7);
    ctx.fillStyle = "#E2B23A";
    ctx.fillRect(x + 15, y - 6, 12, 3);
    ctx.fillStyle = INK;
    ctx.fillRect(x + 52, y - 10, 11, 10);
    ctx.fillStyle = "#D4A036";
    ctx.fillRect(x + 53, y - 9, 9, 5);
    ctx.fillRect(x + 56, y - 4, 3, 4);
    ctx.fillStyle = INK;
    ctx.fillRect(x + w - 26, y - 10, 12, 10);
    ctx.fillStyle = "#3B82F6";
    ctx.fillRect(x + w - 25, y - 7, 10, 6);
    ctx.fillStyle = "#93C5FD";
    ctx.fillRect(x + w - 23, y - 9, 6, 3);
  }

  const items: readonly (readonly [number, number, number, number, string])[] =
    variant === "left"
      ? [
          [8, bay1Y + 4, 7, bayH - 5, "#DC2626"],
          [19, bay1Y + 5, 6, bayH - 6, "#3B82F6"],
          [29, bay1Y + 3, 7, bayH - 4, "#22C55E"],
          [42, bay1Y + 5, 14, bayH - 6, "#CBD5E1"],
          [62, bay1Y + 4, 9, bayH - 5, "#F59E0B"],
          [77, bay1Y + 5, 11, bayH - 6, "#A855F7"],
          [94, bay1Y + 4, 18, bayH - 5, "#8C98AA"],
          [10, bay2Y + 4, 12, bayH - 5, "#F0B41C"],
          [28, bay2Y + 3, 15, bayH - 4, "#4C6B53"],
          [49, bay2Y + 4, 13, bayH - 5, "#D8A842"],
          [68, bay2Y + 3, 17, bayH - 4, "#8E2836"],
          [91, bay2Y + 4, 18, bayH - 5, "#38BDF8"],
        ]
      : [
          [10, bay1Y + 4, 15, bayH - 5, "#8E2836"],
          [31, bay1Y + 5, 8, bayH - 6, "#FACC15"],
          [44, bay1Y + 3, 8, bayH - 4, "#38BDF8"],
          [57, bay1Y + 5, 13, bayH - 6, "#4C6B53"],
          [76, bay1Y + 4, 7, bayH - 5, "#EF4444"],
          [88, bay1Y + 4, 7, bayH - 5, "#A855F7"],
          [100, bay1Y + 5, 12, bayH - 6, "#CBD5E1"],
          [9, bay2Y + 4, 16, bayH - 5, "#D8A842"],
          [31, bay2Y + 3, 12, bayH - 4, "#5E6B84"],
          [49, bay2Y + 4, 16, bayH - 5, "#B8422C"],
          [71, bay2Y + 3, 14, bayH - 4, "#22C55E"],
          [91, bay2Y + 4, 19, bayH - 5, "#F0B41C"],
        ];

  for (const [ix, iy, iw, ih, color] of items) {
    if (ix + iw > w - 6) {
      continue;
    }
    ctx.fillStyle = INK;
    ctx.fillRect(x + ix - 1, iy - 1, iw + 2, ih + 2);
    ctx.fillStyle = color;
    ctx.fillRect(x + ix, iy, iw, ih);
    ctx.fillStyle = "rgba(255, 255, 255, 0.25)";
    ctx.fillRect(x + ix + 1, iy + 1, Math.max(2, iw - 2), 2);
  }
}

function drawBelloShopDecor(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  palette: BiomePalette,
): void {
  const tile = desc.tileSize;
  const width = desc.cols * tile;
  const height = desc.rows * tile;
  const centerX = width * 0.5;

  // 1. Centered burgundy-gold tasseled rug under all shop items (ref-04)
  const rugW = tile * 10.6;
  const rugH = tile * 3.8;
  const rugX = centerX - rugW * 0.5;
  const rugY = tile * 6.8;
  drawOrnateCarpet(ctx, rugX, rugY, rugW, rugH, palette, true);

  // 2. Behind-counter checkered stone tile floor nook (ref-04)
  const counterBox = desc.shopCounterBox ?? {
    x: centerX - tile * 3.5,
    y: tile * 3.3,
    w: tile * 7.0,
    h: tile * 1.1,
  };
  const armW = 32;
  const nookX = counterBox.x + 2;
  const nookY = tile * 1.5;
  const nookW = counterBox.w - armW;
  const nookH = counterBox.y - nookY;

  ctx.fillStyle = "#161110";
  ctx.fillRect(nookX, nookY, nookW, nookH);

  const cellSz = 16;
  const nookCols = Math.ceil(nookW / cellSz);
  const nookRows = Math.ceil(nookH / cellSz);
  for (let r = 0; r < nookRows; r += 1) {
    for (let c = 0; c < nookCols; c += 1) {
      const tx = nookX + c * cellSz + 1;
      const ty = nookY + r * cellSz + 1;
      const tw = Math.min(nookX + nookW - 1, tx + cellSz - 2) - tx;
      const th = Math.min(nookY + nookH - 1, ty + cellSz - 2) - ty;
      if (tw <= 1 || th <= 1) {
        continue;
      }
      const hash = (r * 7 + c * 13) % 5;
      ctx.fillStyle = hash === 0 ? "#342923" : hash === 1 || hash === 3 ? "#2B211D" : "#241B18";
      ctx.fillRect(tx, ty, tw, th);
      ctx.fillStyle = "rgba(255, 224, 180, 0.05)";
      ctx.fillRect(tx, ty, tw, 2);
      ctx.fillStyle = "rgba(0, 0, 0, 0.24)";
      ctx.fillRect(tx, ty + th - 2, tw, 2);
    }
  }
  ctx.strokeStyle = "#4A2C16";
  ctx.lineWidth = 2;
  ctx.strokeRect(nookX + 1, nookY + 1, nookW - 2, nookH - 2);

  // Behind-counter shopkeeper clutter flanking Bello
  drawDecorativeCrate(ctx, counterBox.x + 12, counterBox.y - 34, 24);
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(counterBox.x + 48, counterBox.y - 16, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#C8A464";
  ctx.beginPath();
  ctx.arc(counterBox.x + 48, counterBox.y - 15, 7.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#8A6836";
  ctx.fillRect(counterBox.x + 44, counterBox.y - 22, 8, 3);
  ctx.fillStyle = "#F4B41B";
  ctx.fillRect(counterBox.x + 54, counterBox.y - 11, 3, 2);
  ctx.fillRect(counterBox.x + 58, counterBox.y - 13, 3, 2);

  // Weapon-barrel tucked inside the L-nook
  const barrelX = counterBox.x + counterBox.w - armW - 18;
  drawDecorativeBarrel(ctx, barrelX, counterBox.y - 18);
  ctx.fillStyle = INK;
  ctx.fillRect(barrelX - 7, counterBox.y - 36, 4, 14);
  ctx.fillRect(barrelX, counterBox.y - 38, 4, 16);
  ctx.fillRect(barrelX + 6, counterBox.y - 34, 4, 12);
  ctx.fillStyle = "#7E8BA0";
  ctx.fillRect(barrelX - 6, counterBox.y - 35, 2, 11);
  ctx.fillRect(barrelX + 1, counterBox.y - 37, 2, 13);
  ctx.fillStyle = "#B87234";
  ctx.fillRect(barrelX + 7, counterBox.y - 33, 2, 10);
  drawShopBrassLantern(ctx, barrelX - 24, counterBox.y - 14);

  // 3. Round candlelit Gungeon map table to the right of the L-counter (ref-04!)
  drawCandlelitMapTable(ctx, width - tile * 4.3, tile * 4.1);

  // 4. Flanking barrel rows, crates & corner lanterns (clear of doors/props)
  drawDecorativeBarrel(ctx, counterBox.x - 18, tile * 1.85);
  drawDecorativeBarrel(ctx, counterBox.x + counterBox.w + 22, tile * 1.85);
  drawDecorativeBarrel(ctx, counterBox.x + counterBox.w + 44, tile * 1.85);

  drawDecorativeBarrel(ctx, width - tile * 2.55, tile * 1.85);
  drawDecorativeBarrel(ctx, width - tile * 1.95, tile * 1.85);
  drawDecorativeBarrel(ctx, width - tile * 1.38, tile * 1.85);
  drawShopBrassLantern(ctx, width - tile * 1.45, tile * 2.55);

  drawDecorativeBarrel(ctx, width - tile * 1.36, tile * 4.55);
  drawDecorativeBarrel(ctx, width - tile * 1.36, tile * 5.25);
  drawDecorativeBarrel(ctx, width - tile * 1.36, tile * 9.55);
  drawDecorativeBarrel(ctx, width - tile * 1.36, tile * 10.25);
  drawDecorativeBarrel(ctx, width - tile * 1.36, tile * 10.95);

  drawDecorativeCrate(ctx, tile + 3, tile * 4.55, 22);
  drawDecorativeCrate(ctx, tile + 3, tile * 5.2, 22);
  drawDecorativeCrate(ctx, tile + 3, height - tile * 2.75, 24);
  drawDecorativeCrate(ctx, tile + 3, height - tile * 1.95, 24);
  drawShopBrassLantern(ctx, tile + 14, height - tile * 2.95);

  // 5. Authentic L-Shaped Stone & Oak Counter with Slate-Blue Draped Cloth Runners (ref-04!)
  const armX = counterBox.x + counterBox.w - armW;
  const armY = tile * 1.6;
  const armH = counterBox.y - armY + 6;

  // Vertical L-arm drop shadow + body
  ctx.fillStyle = "rgba(8, 6, 10, 0.42)";
  ctx.fillRect(armX + armW, armY + 4, 8, armH);
  ctx.fillStyle = "#7D6F5B";
  ctx.fillRect(armX, armY, armW, armH);
  ctx.fillStyle = "#9C8E78";
  ctx.fillRect(armX + 2, armY + 2, armW - 4, 6);
  // Slate-blue draped cloth on vertical arm
  ctx.fillStyle = "#565F8A";
  ctx.fillRect(armX + 2, armY + 14, armW - 2, armH - 24);
  ctx.fillStyle = "#7884B5";
  ctx.fillRect(armX + 4, armY + 16, armW - 8, armH - 28);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(armX, armY, armW, armH);

  // Main horizontal counter shadow + front apron + slab
  ctx.fillStyle = "rgba(8, 6, 10, 0.45)";
  ctx.fillRect(counterBox.x + 4, counterBox.y + counterBox.h, counterBox.w, 12);
  ctx.fillStyle = "#3E2A1C";
  ctx.fillRect(counterBox.x, counterBox.y + counterBox.h - 10, counterBox.w, 14);
  ctx.fillStyle = "#7D6F5B";
  ctx.fillRect(counterBox.x, counterBox.y, counterBox.w, counterBox.h - 4);
  ctx.fillStyle = "#9C8E78";
  ctx.fillRect(counterBox.x + 2, counterBox.y + 2, counterBox.w - 4, 6);

  // Two slate-blue draped cloth runners along horizontal bar
  const clothW = (counterBox.w - armW) * 0.34;
  const clothPositions = [counterBox.x + 18, counterBox.x + counterBox.w - armW - clothW - 14];
  for (const cx of clothPositions) {
    ctx.fillStyle = "#565F8A";
    ctx.fillRect(cx, counterBox.y + 1, clothW, counterBox.h + 2);
    ctx.fillStyle = "#7884B5";
    ctx.fillRect(cx + 3, counterBox.y + 3, clothW - 6, 6);
    ctx.fillStyle = "#3C4468";
    ctx.fillRect(cx, counterBox.y + counterBox.h - 5, clothW, 8);
    ctx.fillStyle = "#9AA6D4";
    for (let sx = cx + 6; sx < cx + clothW - 6; sx += 8) {
      ctx.fillRect(sx, counterBox.y + counterBox.h - 2, 4, 2);
    }
  }

  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(counterBox.x, counterBox.y, counterBox.w, counterBox.h);

  // Warm floor candles flanking shop rug & counter
  drawFloorCandleCluster(ctx, rugX - 18, rugY + 14);
  drawFloorCandleCluster(ctx, rugX + rugW + 18, rugY + 14);
  drawFloorCandleCluster(ctx, counterBox.x - 16, counterBox.y + counterBox.h - 6);
  drawFloorCandleCluster(ctx, counterBox.x + counterBox.w + 16, counterBox.y + counterBox.h - 6);
}

function drawBelloShopNorthWallShelves(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
): void {
  const tile = desc.tileSize;
  const width = desc.cols * tile;
  const centerX = width * 0.5;
  const hasNorthDoor = desc.doors.some((d) => d.dir === "north");

  const shelfW = 122;
  const shelfH = 40;
  const shelfY = tile * 0.85;
  drawStockedShopShelf(ctx, 184, shelfY, shelfW, shelfH, "left");
  drawStockedShopShelf(ctx, width - 184 - shelfW, shelfY, shelfW, shelfH, "right");

  const drawWallBladePlaque = (bx: number, by: number): void => {
    ctx.fillStyle = INK;
    ctx.fillRect(bx - 24, by - 4, 48, 8);
    ctx.fillStyle = "#94A3B8";
    ctx.fillRect(bx - 12, by - 2.5, 32, 5);
    ctx.fillStyle = "#E2E8F0";
    ctx.fillRect(bx - 10, by - 2, 28, 2);
    ctx.fillStyle = "#C89436";
    ctx.fillRect(bx - 14, by - 6, 4, 12);
    ctx.fillStyle = "#5C351A";
    ctx.fillRect(bx - 22, by - 2, 8, 4);
  };
  drawWallBladePlaque(354, tile * 0.98);
  drawWallBladePlaque(width - 354, tile * 0.98);

  if (!hasNorthDoor) {
    ctx.fillStyle = INK;
    ctx.fillRect(centerX - 30, tile * 0.72, 60, 24);
    ctx.fillStyle = "#4A2C18";
    ctx.fillRect(centerX - 28, tile * 0.72 + 2, 56, 20);
    ctx.strokeStyle = "#C89444";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(centerX - 26, tile * 0.72 + 4, 52, 16);
    ctx.fillStyle = "#E8B838";
    ctx.fillRect(centerX - 10, tile * 0.72 + 9, 20, 6);
  }
}

function drawHoodedAcolyteNiche(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  // Carved hooded stone acolyte niche statue flanking Chest Rooms (ref-08!)
  ctx.save();
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(cx, cy - 4, 12, Math.PI, 0);
  ctx.lineTo(cx + 12, cy + 16);
  ctx.lineTo(cx - 12, cy + 16);
  ctx.closePath();
  ctx.fill();

  // Hooded stone cloak silhouette
  ctx.fillStyle = "#545A68";
  ctx.beginPath();
  ctx.arc(cx, cy - 4, 10, Math.PI, 0);
  ctx.lineTo(cx + 10, cy + 14);
  ctx.lineTo(cx - 10, cy + 14);
  ctx.closePath();
  ctx.fill();

  // Deep shadow under hood
  ctx.fillStyle = "#12131A";
  ctx.beginPath();
  ctx.arc(cx, cy - 3, 6, 0, Math.PI * 2);
  ctx.fill();

  // Gold robe sash clasp
  ctx.fillStyle = "#C89A3E";
  ctx.fillRect(cx - 7, cy + 8, 14, 3);
  ctx.fillStyle = "#7D8596";
  ctx.fillRect(cx - 8, cy - 11, 16, 2);
  ctx.restore();
}

function drawChestRoomSetpiece(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  palette: BiomePalette,
): void {
  const tile = desc.tileSize;
  const width = desc.cols * tile;
  const height = desc.rows * tile;
  const centerX = width * 0.5;
  const daisCenterY = height * 0.5;

  // 1. Flanking decorative cyan water moat channels with glowing cyan corner braziers (ref-08)
  const moatW = 28;
  const moatTop = tile * 2.2;
  const moatBot = height - tile * 2.0;
  const moatPositions = [tile + 6, width - tile - moatW - 6];
  for (const mx of moatPositions) {
    // Skip central doorway lane on east/west sides so player walks cleanly through doors
    const upperH = height * 0.5 - tile * 1.7 - moatTop;
    const lowerY = height * 0.5 + tile * 1.7;
    const lowerH = moatBot - lowerY;
    for (const [ry, rh] of [
      [moatTop, upperH],
      [lowerY, lowerH],
    ] as const) {
      if (rh < 20) {
        continue;
      }
      ctx.fillStyle = "#0E1C2E";
      ctx.fillRect(mx - 2, ry - 2, moatW + 4, rh + 4);
      ctx.fillStyle = "#123452";
      ctx.fillRect(mx, ry, moatW, rh);
      ctx.fillStyle = "#1D5E82";
      ctx.fillRect(mx + 3, ry + 3, moatW - 6, rh - 6);
      // Soft cyan water shimmer ripples
      ctx.fillStyle = "rgba(136, 224, 248, 0.35)";
      for (let wy = ry + 10; wy < ry + rh - 8; wy += 16) {
        ctx.fillRect(mx + 6, wy, moatW - 12, 2);
      }
      // Cyan brazier lantern glow on moat edge
      const bx = mx + moatW * 0.5;
      const by = ry + rh * 0.5;
      const bGlow = ctx.createRadialGradient(bx, by, 2, bx, by, 28);
      bGlow.addColorStop(0, "rgba(110, 238, 255, 0.45)");
      bGlow.addColorStop(1, "rgba(24, 88, 136, 0)");
      ctx.fillStyle = bGlow;
      ctx.beginPath();
      ctx.arc(bx, by, 28, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 2. Ornate crimson-gold carpet runner + 2-tier stepped stone dais (ref-08)
  const rugW = tile * 4.6;
  const rugH = height - tile * 3.5;
  drawOrnateCarpet(ctx, centerX - rugW * 0.5, tile * 2.1, rugW, rugH, palette, false);

  const outerW = tile * 3.8;
  const outerH = tile * 2.7;
  ctx.fillStyle = "rgba(6, 4, 10, 0.55)";
  ctx.fillRect(centerX - outerW * 0.5 + 5, daisCenterY - outerH * 0.5 + 8, outerW, outerH);
  ctx.fillStyle = "#3B3E4A";
  ctx.fillRect(centerX - outerW * 0.5, daisCenterY - outerH * 0.5, outerW, outerH);
  ctx.strokeStyle = palette.capMid;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(
    centerX - outerW * 0.5 + 1.5,
    daisCenterY - outerH * 0.5 + 1.5,
    outerW - 3,
    outerH - 3,
  );

  const innerW = tile * 2.9;
  const innerH = tile * 1.9;
  ctx.fillStyle = "#525666";
  ctx.fillRect(centerX - innerW * 0.5, daisCenterY - innerH * 0.5 - 2, innerW, innerH);
  ctx.fillStyle = "rgba(255, 248, 224, 0.14)";
  ctx.fillRect(centerX - innerW * 0.5 + 2, daisCenterY - innerH * 0.5, innerW - 4, 4);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.strokeRect(centerX - innerW * 0.5, daisCenterY - innerH * 0.5 - 2, innerW, innerH);

  // Flanking kneeling stone acolytes & warm candle clusters (ref-08)
  drawHoodedAcolyteNiche(ctx, centerX - outerW * 0.5 - 52, daisCenterY + 6);
  drawHoodedAcolyteNiche(ctx, centerX + outerW * 0.5 + 52, daisCenterY + 6);

  drawFloorCandleCluster(ctx, centerX - outerW * 0.5 - 24, daisCenterY - 22);
  drawFloorCandleCluster(ctx, centerX + outerW * 0.5 + 24, daisCenterY - 22);
  drawFloorCandleCluster(ctx, centerX - outerW * 0.5 - 18, daisCenterY + 38);
  drawFloorCandleCluster(ctx, centerX + outerW * 0.5 + 18, daisCenterY + 38);
}

function drawShrineRoomSetpiece(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  palette: BiomePalette,
): void {
  const tile = desc.tileSize;
  const width = desc.cols * tile;
  const height = desc.rows * tile;
  const cx = width * 0.5;
  const cy = height * 0.5;
  const kind = desc.shrineKind ?? "dice";

  // Ceremonial carpet runner leading to recessed Shrine alcove
  drawOrnateCarpet(
    ctx,
    cx - tile * 2.4,
    tile * 2.1,
    tile * 4.8,
    height - tile * 3.5,
    palette,
    false,
  );

  // Recessed octagonal stone shrine plinth
  const plinthW = tile * 3.6;
  const plinthH = tile * 3.0;
  ctx.fillStyle = "rgba(6, 4, 10, 0.58)";
  ctx.fillRect(cx - plinthW * 0.5 + 4, cy - plinthH * 0.5 + 6, plinthW, plinthH);
  ctx.fillStyle = "#2E303C";
  ctx.fillRect(cx - plinthW * 0.5, cy - plinthH * 0.5, plinthW, plinthH);
  ctx.strokeStyle = palette.capMid;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(cx - plinthW * 0.5 + 2, cy - plinthH * 0.5 + 2, plinthW - 4, plinthH - 4);

  // Glowing sacred floor sigil keyed to shrine kind
  const sigilColor = kind === "angel" ? "#7CE8FF" : kind === "cleanse" ? "#C084FC" : "#F5C242";
  const sigilGlow = ctx.createRadialGradient(cx, cy, 4, cx, cy, 62);
  sigilGlow.addColorStop(
    0,
    kind === "angel"
      ? "rgba(124, 232, 255, 0.28)"
      : kind === "cleanse"
        ? "rgba(192, 132, 252, 0.28)"
        : "rgba(245, 194, 66, 0.28)",
  );
  sigilGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = sigilGlow;
  ctx.beginPath();
  ctx.arc(cx, cy, 62, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.strokeStyle = sigilColor;
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.arc(cx, cy, 46, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 34, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 4 corner ceremonial candle clusters
  const flame = kind === "cleanse" ? "#C084FC" : kind === "angel" ? "#6EEEFF" : "#FF8C24";
  const glow =
    kind === "cleanse"
      ? "rgba(192, 132, 252, 0.34)"
      : kind === "angel"
        ? "rgba(110, 238, 255, 0.34)"
        : "rgba(255, 178, 64, 0.32)";
  drawFloorCandleCluster(ctx, cx - plinthW * 0.5 - 16, cy - plinthH * 0.5 + 8, flame, glow);
  drawFloorCandleCluster(ctx, cx + plinthW * 0.5 + 16, cy - plinthH * 0.5 + 8, flame, glow);
  drawFloorCandleCluster(ctx, cx - plinthW * 0.5 - 16, cy + plinthH * 0.5 - 8, flame, glow);
  drawFloorCandleCluster(ctx, cx + plinthW * 0.5 + 16, cy + plinthH * 0.5 - 8, flame, glow);
}

function drawNpcRoomSetpiece(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  palette: BiomePalette,
): void {
  const tile = desc.tileSize;
  const width = desc.cols * tile;
  const cx = width * 0.5;
  const npcY = tile * 4.4;

  if (desc.npcKind === "cursula") {
    // Cursula's purple-draped cursed stall + violet candle circle
    const rugW = tile * 8.4;
    const rugH = tile * 3.4;
    const cursulaPalette: BiomePalette = {
      ...palette,
      rugMain: "#361248",
      rugHi: "#4E1B68",
      rugTrim: "#C084FC",
      rugTrimDark: "#6E3A9A",
    };
    drawOrnateCarpet(ctx, cx - rugW * 0.5, tile * 6.9, rugW, rugH, cursulaPalette, true);

    // Purple-draped cursed merchant table behind Cursula's goods
    const tw = tile * 5.2;
    const th = 30;
    const tx = cx - tw * 0.5;
    const ty = npcY + 14;
    ctx.fillStyle = "rgba(6, 4, 12, 0.52)";
    ctx.fillRect(tx + 3, ty + th, tw, 10);
    ctx.fillStyle = "#3E1454";
    ctx.fillRect(tx, ty, tw, th);
    ctx.fillStyle = "#6B268C";
    ctx.fillRect(tx + 3, ty + 3, tw - 6, 8);
    ctx.fillStyle = "#C084FC";
    ctx.fillRect(tx + 6, ty + th - 4, tw - 12, 2);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.strokeRect(tx, ty, tw, th);

    // Eerie violet cursed aura & candles
    const aura = ctx.createRadialGradient(cx, npcY, 6, cx, npcY, 84);
    aura.addColorStop(0, "rgba(192, 132, 252, 0.28)");
    aura.addColorStop(1, "rgba(100, 30, 140, 0)");
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, npcY, 84, 0, Math.PI * 2);
    ctx.fill();

    drawFloorCandleCluster(ctx, tx - 16, ty + 18, "#D946EF", "rgba(217, 70, 239, 0.34)");
    drawFloorCandleCluster(ctx, tx + tw + 16, ty + 18, "#D946EF", "rgba(217, 70, 239, 0.34)");
    drawFloorCandleCluster(
      ctx,
      cx - rugW * 0.5 - 14,
      tile * 8.4,
      "#A855F7",
      "rgba(168, 85, 247, 0.3)",
    );
    drawFloorCandleCluster(
      ctx,
      cx + rugW * 0.5 + 14,
      tile * 8.4,
      "#A855F7",
      "rgba(168, 85, 247, 0.3)",
    );
    return;
  }

  // Sell Creep's recessed sewer grate (default NPC room)
  const gw = 112;
  const gh = 68;
  const gx = cx - gw * 0.5;
  const gy = npcY - gh * 0.5 + 8;

  // Damp stone curb framing the sewer grate
  ctx.fillStyle = "#2E3A36";
  ctx.fillRect(gx - 8, gy - 8, gw + 16, gh + 16);
  ctx.strokeStyle = "#566B62";
  ctx.lineWidth = 2.5;
  ctx.strokeRect(gx - 7, gy - 7, gw + 14, gh + 14);

  // Dark flooded sewer pit interior
  ctx.fillStyle = "#0A1210";
  ctx.fillRect(gx, gy, gw, gh);
  const sewerGlow = ctx.createRadialGradient(cx, gy + gh * 0.5, 4, cx, gy + gh * 0.5, 56);
  sewerGlow.addColorStop(0, "rgba(64, 212, 132, 0.26)");
  sewerGlow.addColorStop(1, "rgba(10, 24, 18, 0)");
  ctx.fillStyle = sewerGlow;
  ctx.fillRect(gx, gy, gw, gh);

  // Heavy riveted iron vertical sewer bars
  ctx.fillStyle = "#3E464E";
  for (let bx = gx + 10; bx < gx + gw - 6; bx += 14) {
    ctx.fillRect(bx, gy, 5, gh);
    ctx.fillStyle = "#6A7682";
    ctx.fillRect(bx, gy, 1.5, gh);
    ctx.fillStyle = "#3E464E";
  }
  ctx.fillStyle = "#2C333A";
  ctx.fillRect(gx, gy + gh * 0.45, gw, 6);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.strokeRect(gx, gy, gw, gh);

  // Scattered loose casings & supply crates near the grate
  drawDecorativeCrate(ctx, gx - 42, gy + 12, 22);
  drawDecorativeBarrel(ctx, gx + gw + 28, gy + 24);
  ctx.fillStyle = "#E8B42A";
  ctx.fillRect(cx - 24, gy + gh + 18, 4, 3);
  ctx.fillRect(cx - 12, gy + gh + 24, 4, 3);
  ctx.fillRect(cx + 18, gy + gh + 20, 4, 3);
}

function drawSecretRoomSetpiece(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  palette: BiomePalette,
  rng: () => number,
): void {
  const tile = desc.tileSize;
  const width = desc.cols * tile;
  const height = desc.rows * tile;
  const cx = width * 0.5;

  // Worn ancient vault runner under dual bonus chests
  drawOrnateCarpet(ctx, cx - tile * 5.2, tile * 5.0, tile * 10.4, tile * 4.2, palette, false);

  // Dusty rubble stones & masonry debris scattered across secret room
  for (let i = 0; i < 24; i += 1) {
    const rx = tile * 1.6 + rng() * (width - tile * 3.2);
    const ry = tile * 2.0 + rng() * (height - tile * 3.6);
    const rw = 4 + Math.floor(rng() * 6);
    const rh = 3 + Math.floor(rng() * 4);
    ctx.fillStyle = i % 2 === 0 ? palette.capDark : palette.brickDark;
    ctx.fillRect(rx, ry, rw, rh);
    ctx.fillStyle = "rgba(255, 240, 210, 0.14)";
    ctx.fillRect(rx, ry, rw, 1);
  }

  // Corner cobwebs in upper-west & upper-east ceiling corners
  ctx.save();
  ctx.strokeStyle = "rgba(216, 224, 236, 0.24)";
  ctx.lineWidth = 1.2;
  const drawWeb = (wx: number, wy: number, sx: number): void => {
    for (let i = 1; i <= 4; i += 1) {
      ctx.beginPath();
      ctx.moveTo(wx, wy);
      ctx.lineTo(wx + sx * 42, wy + i * 10);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(wx, wy, 26, sx > 0 ? 0 : Math.PI * 0.5, sx > 0 ? Math.PI * 0.5 : Math.PI);
    ctx.stroke();
  };
  drawWeb(tile + 2, tile * 1.5 + 2, 1);
  drawWeb(width - tile - 2, tile * 1.5 + 2, -1);
  ctx.restore();

  drawFloorCandleCluster(ctx, cx - tile * 5.5, tile * 5.4);
  drawFloorCandleCluster(ctx, cx + tile * 5.5, tile * 5.4);
}

function drawHeartDispenserPlinth(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.save();
  ctx.fillStyle = "rgba(8, 6, 10, 0.45)";
  ctx.fillRect(x - 22, y - 10, 44, 28);
  ctx.fillStyle = "#363A46";
  ctx.fillRect(x - 20, y - 14, 40, 26);
  ctx.strokeStyle = "#8C96A8";
  ctx.lineWidth = 2;
  ctx.strokeRect(x - 19, y - 13, 38, 24);
  ctx.fillStyle = "rgba(239, 68, 68, 0.2)";
  ctx.fillRect(x - 14, y - 8, 28, 14);
  ctx.restore();
}

function drawRevolverCylinderInlay(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  chamber: ChamberNumber,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle =
    chamber === 2
      ? "#1E283C"
      : chamber === 3
        ? "#2C1E14"
        : chamber === 4
          ? "#141D4C"
          : chamber === 5
            ? "#34141C"
            : "#3A2B24";
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle =
    chamber === 2
      ? "#708878"
      : chamber === 3
        ? "#9E7840"
        : chamber === 4
          ? "#5098F0"
          : chamber === 5
            ? "#9C9498"
            : "#B88A4C";
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.85, 0, Math.PI * 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(0, 0, 0, 0.5)";
  ctx.stroke();

  const holeRim =
    chamber === 2 ? "#88C0D0" : chamber === 4 ? "#6EEEFF" : chamber === 5 ? "#C82820" : "#C89B54";
  for (let i = 0; i < 6; i += 1) {
    const angle = (i * Math.PI) / 3 - Math.PI / 6;
    const hx = cx + Math.cos(angle) * radius * 0.52;
    const hy = cy + Math.sin(angle) * radius * 0.52;
    ctx.beginPath();
    ctx.arc(hx, hy, radius * 0.19, 0, Math.PI * 2);
    ctx.fillStyle = "#120E14";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = holeRim;
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.14, 0, Math.PI * 2);
  ctx.fillStyle = holeRim;
  ctx.fill();
  ctx.restore();
}

function drawTeleporterPad(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  active: boolean,
): void {
  ctx.save();
  const half = 24;
  traceRoundedRect(ctx, cx - half, cy - half, half * 2, half * 2, 5);
  ctx.fillStyle = "#222630";
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = active ? "#6BFF9C" : "#4A5264";
  ctx.stroke();

  ctx.fillStyle = "#626C80";
  ctx.fillRect(cx - half + 4, cy - half + 4, 3, 3);
  ctx.fillRect(cx + half - 7, cy - half + 4, 3, 3);
  ctx.fillRect(cx - half + 4, cy + half - 7, 3, 3);
  ctx.fillRect(cx + half - 7, cy + half - 7, 3, 3);

  if (active) {
    const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 32);
    glow.addColorStop(0, "rgba(107, 255, 156, 0.42)");
    glow.addColorStop(1, "rgba(107, 255, 156, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, 32, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, 18, 0, Math.PI * 2);
  ctx.fillStyle = "#161922";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = active ? "#4AE082" : "#3E4554";
  ctx.stroke();

  for (let i = 0; i < 6; i += 1) {
    const angle = (i * Math.PI) / 3 - Math.PI / 6;
    const hx = cx + Math.cos(angle) * 10.5;
    const hy = cy + Math.sin(angle) * 10.5;
    ctx.beginPath();
    ctx.arc(hx, hy, 3.8, 0, Math.PI * 2);
    ctx.fillStyle = active ? "#6BFF9C" : "#2C303A";
    ctx.fill();
    if (active) {
      ctx.beginPath();
      ctx.arc(hx, hy, 1.7, 0, Math.PI * 2);
      ctx.fillStyle = "#FFFFFF";
      ctx.fill();
    }
  }

  ctx.beginPath();
  ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = active ? "#B8FFD0" : "#444C5C";
  ctx.fill();
  ctx.restore();
}

function drawPixelOctagonBorder(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  chamfer: number,
  step: number,
  fillStyle: string,
): void {
  const s = Math.max(2, step);
  const hw = Math.round(halfW / s) * s;
  const hh = Math.round(halfH / s) * s;
  const ch = Math.min(Math.round(chamfer / s) * s, Math.min(hw, hh) - s * 2);
  const x0 = Math.round(cx / s) * s;
  const y0 = Math.round(cy / s) * s;

  ctx.fillStyle = fillStyle;
  // Top & bottom straight inlaid stone bars
  ctx.fillRect(x0 - hw + ch, y0 - hh, (hw - ch) * 2, s);
  ctx.fillRect(x0 - hw + ch, y0 + hh - s, (hw - ch) * 2, s);
  // Left & right straight inlaid stone bars
  ctx.fillRect(x0 - hw, y0 - hh + ch, s, (hh - ch) * 2);
  ctx.fillRect(x0 + hw - s, y0 - hh + ch, s, (hh - ch) * 2);

  // 4 pixel-stepped 45-degree chamfer staircases
  const steps = Math.floor(ch / s);
  for (let i = 0; i < steps; i += 1) {
    const d = i * s;
    // NW chamfer
    ctx.fillRect(x0 - hw + d, y0 - hh + ch - d - s, s, s);
    // NE chamfer
    ctx.fillRect(x0 + hw - s - d, y0 - hh + ch - d - s, s, s);
    // SW chamfer
    ctx.fillRect(x0 - hw + d, y0 + hh - ch + d, s, s);
    // SE chamfer
    ctx.fillRect(x0 + hw - s - d, y0 + hh - ch + d, s, s);
  }
}

function drawSteppedCornerMedallion(
  ctx: CanvasRenderingContext2D,
  mx: number,
  my: number,
  accentColor: string,
  trimColor: string,
): void {
  const x = Math.round(mx / 2) * 2;
  const y = Math.round(my / 2) * 2;
  // Stepped octagonal pixel stone recess
  ctx.fillStyle = "rgba(8, 6, 12, 0.56)";
  ctx.fillRect(x - 10, y - 6, 20, 12);
  ctx.fillRect(x - 6, y - 10, 12, 20);
  // Carved inlaid trim cross
  ctx.fillStyle = trimColor;
  ctx.fillRect(x - 8, y - 4, 16, 8);
  ctx.fillRect(x - 4, y - 8, 8, 16);
  // Recessed dark core & crisp center keystone pip
  ctx.fillStyle = "rgba(12, 10, 18, 0.62)";
  ctx.fillRect(x - 4, y - 4, 8, 8);
  ctx.fillStyle = accentColor;
  ctx.fillRect(x - 2, y - 2, 4, 4);
}

function drawBossFloorInlay(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  desc: RoomRenderDescriptor,
): void {
  const tile = desc.tileSize;
  const trimColor =
    desc.chamber === 2
      ? "rgba(116, 152, 178, 0.24)"
      : desc.chamber === 3
        ? "rgba(176, 124, 62, 0.24)"
        : desc.chamber === 4
          ? "rgba(96, 148, 206, 0.24)"
          : desc.chamber === 5
            ? "rgba(196, 78, 42, 0.26)"
            : "rgba(192, 148, 72, 0.24)";
  const accentColor =
    desc.chamber === 2
      ? "rgba(136, 192, 208, 0.34)"
      : desc.chamber === 3
        ? "rgba(224, 152, 54, 0.32)"
        : desc.chamber === 4
          ? "rgba(110, 216, 242, 0.32)"
          : desc.chamber === 5
            ? "rgba(248, 120, 28, 0.36)"
            : "rgba(216, 168, 66, 0.34)";

  const outerHalfW = tile * 4.4;
  const outerHalfH = tile * 2.9;
  const innerHalfW = tile * 2.4;
  const innerHalfH = tile * 1.6;

  // Recessed outer octagonal stone border groove + inlaid trim
  drawPixelOctagonBorder(
    ctx,
    centerX,
    centerY,
    outerHalfW + 4,
    outerHalfH + 4,
    40,
    4,
    "rgba(8, 6, 12, 0.44)",
  );
  drawPixelOctagonBorder(ctx, centerX, centerY, outerHalfW, outerHalfH, 36, 4, trimColor);

  // Subtle inner pixel-stepped octagonal floor mosaic
  drawPixelOctagonBorder(
    ctx,
    centerX,
    centerY,
    innerHalfW + 2,
    innerHalfH + 2,
    24,
    2,
    "rgba(8, 6, 12, 0.38)",
  );
  drawPixelOctagonBorder(ctx, centerX, centerY, innerHalfW, innerHalfH, 22, 2, accentColor);

  // 4 stepped corner medallions flanking the arena octagon
  const medOffX = outerHalfW - 14;
  const medOffY = outerHalfH - 12;
  drawSteppedCornerMedallion(ctx, centerX - medOffX, centerY - medOffY, accentColor, trimColor);
  drawSteppedCornerMedallion(ctx, centerX + medOffX, centerY - medOffY, accentColor, trimColor);
  drawSteppedCornerMedallion(ctx, centerX - medOffX, centerY + medOffY, accentColor, trimColor);
  drawSteppedCornerMedallion(ctx, centerX + medOffX, centerY + medOffY, accentColor, trimColor);
}

function drawForgeDragunParapet(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  rng: () => number,
): void {
  const tile = desc.tileSize;
  const width = desc.cols * tile;
  const cx = width * 0.5;
  const topY = tile * 1.5;
  const chasmW = Math.min(width - tile * 6, 464);
  const chasmH = 54;
  const chasmX = Math.round((cx - chasmW * 0.5) / 2) * 2;
  const parapetW = chasmW + 24;
  const parapetX = Math.round((cx - parapetW * 0.5) / 2) * 2;
  const parapetY = topY + chasmH - 4;
  const parapetH = 34;

  ctx.save();

  // 1. Warm fiery magma ambient glow spilling onto north wall base & surrounding forged deck
  const magmaGlow = ctx.createRadialGradient(
    cx,
    topY + chasmH * 0.5,
    18,
    cx,
    topY + chasmH * 0.5,
    chasmW * 0.62,
  );
  magmaGlow.addColorStop(0, "rgba(255, 112, 16, 0.34)");
  magmaGlow.addColorStop(0.55, "rgba(220, 42, 12, 0.16)");
  magmaGlow.addColorStop(1, "rgba(200, 28, 10, 0)");
  ctx.fillStyle = magmaGlow;
  ctx.fillRect(parapetX - 44, topY - 18, parapetW + 88, chasmH + parapetH + 54);

  // 2. Deep Molten Lava Chasm trench directly behind High Dragun
  ctx.fillStyle = INK;
  ctx.fillRect(chasmX - 4, topY, chasmW + 8, chasmH + 2);
  ctx.fillStyle = "#C81C00";
  ctx.fillRect(chasmX, topY + 2, chasmW, chasmH - 2);

  // Pixel-stepped molten orange convection bands
  ctx.fillStyle = "#F85400";
  for (let ly = topY + 8; ly < topY + chasmH - 6; ly += 10) {
    for (let lx = chasmX + 8; lx < chasmX + chasmW - 22; lx += 32) {
      const lw = 14 + Math.floor(rng() * 14);
      ctx.fillRect(lx + Math.floor(rng() * 6), ly, lw, 6);
    }
  }
  // Incandescent yellow magma veins
  ctx.fillStyle = "#FFE638";
  for (let i = 0; i < 16; i += 1) {
    const vx = chasmX + 14 + Math.floor(rng() * (chasmW - 44));
    const vy = topY + 10 + Math.floor(rng() * (chasmH - 22));
    const vw = 8 + Math.floor(rng() * 14);
    ctx.fillRect(vx, vy, vw, 4);
  }
  // Floating dark obsidian slag islands & heavy forged iron abyssal chains
  ctx.fillStyle = "#220A10";
  for (let i = 0; i < 8; i += 1) {
    const ox = chasmX + 18 + Math.floor(rng() * (chasmW - 56));
    const oy = topY + 14 + Math.floor(rng() * (chasmH - 28));
    ctx.fillRect(ox, oy, 14 + Math.floor(rng() * 12), 6 + Math.floor(rng() * 4));
  }
  // Flanking obsidian drop-off side ledges + iron anchor chains
  ctx.fillStyle = "#2A1218";
  ctx.fillRect(chasmX, topY + 2, chasmW, 8);
  ctx.fillStyle = "#F84800";
  ctx.fillRect(chasmX, topY + 8, chasmW, 2);
  for (const chainX of [cx - 148, cx + 148]) {
    for (let cy = topY + 6; cy < parapetY; cy += 6) {
      ctx.fillStyle = "#4E464C";
      ctx.fillRect(chainX - 3, cy, 6, 4);
      ctx.fillStyle = INK;
      ctx.fillRect(chainX - 1, cy + 1, 2, 2);
    }
  }

  // 3. Grounded AO shadow south of the obsidian parapet onto the riveted steel arena floor
  const aoGrad = ctx.createLinearGradient(0, parapetY + parapetH, 0, parapetY + parapetH + 18);
  aoGrad.addColorStop(0, "rgba(8, 4, 6, 0.72)");
  aoGrad.addColorStop(1, "rgba(8, 4, 6, 0)");
  ctx.fillStyle = aoGrad;
  ctx.fillRect(parapetX - 4, parapetY + parapetH, parapetW + 8, 18);

  // 4. Stepped Obsidian Battlement Parapet Ledge (where High Dragun perches!)
  ctx.fillStyle = INK;
  ctx.fillRect(parapetX - 2, parapetY - 2, parapetW + 4, parapetH + 4);
  // North lava-lit rim highlight
  ctx.fillStyle = "#F86818";
  ctx.fillRect(parapetX, parapetY, parapetW, 3);
  ctx.fillStyle = "#8C2218";
  ctx.fillRect(parapetX, parapetY + 3, parapetW, 3);

  // Chunky dark obsidian parapet cap slabs
  const slabW = 24;
  for (let sx = parapetX; sx < parapetX + parapetW; sx += slabW) {
    const sw = Math.min(slabW, parapetX + parapetW - sx);
    ctx.fillStyle = INK;
    ctx.fillRect(sx, parapetY + 6, sw, 14);
    ctx.fillStyle = (sx / slabW) % 2 === 0 ? "#463C42" : "#383036";
    ctx.fillRect(sx + 1, parapetY + 7, Math.max(1, sw - 2), 11);
    // Warm lava back-rim catchlight along top of each obsidian block
    ctx.fillStyle = "rgba(255, 136, 42, 0.34)";
    ctx.fillRect(sx + 1, parapetY + 7, Math.max(1, sw - 2), 2);
    // Forged steel rivets
    if (sw >= 16) {
      ctx.fillStyle = "#766D74";
      ctx.fillRect(sx + 4, parapetY + 11, 2, 2);
      ctx.fillRect(sx + sw - 6, parapetY + 11, 2, 2);
    }
  }

  // Stepped south-facing basalt masonry riser beneath parapet ledge
  ctx.fillStyle = "#1E0E14";
  ctx.fillRect(parapetX, parapetY + 20, parapetW, parapetH - 20);
  for (let bx = parapetX + 2; bx < parapetX + parapetW - 4; bx += 20) {
    const bw = Math.min(18, parapetX + parapetW - bx - 2);
    ctx.fillStyle = "#34141E";
    ctx.fillRect(bx, parapetY + 21, bw, parapetH - 23);
    ctx.fillStyle = "#521E2A";
    ctx.fillRect(bx, parapetY + 21, bw, 2);
  }

  // Pixel-stepped obsidian corner buttress bastions & molten braziers flanking Dragun's perch
  for (const bx of [parapetX + 10, parapetX + parapetW - 26]) {
    ctx.fillStyle = INK;
    ctx.fillRect(bx - 2, parapetY - 8, 20, parapetH + 10);
    ctx.fillStyle = "#544A52";
    ctx.fillRect(bx, parapetY - 6, 16, 18);
    ctx.fillStyle = "#7C727A";
    ctx.fillRect(bx + 2, parapetY - 4, 12, 4);
    // Glowing molten coal bowl atop corner bastion
    ctx.fillStyle = "#1A080C";
    ctx.fillRect(bx + 3, parapetY - 2, 10, 8);
    ctx.fillStyle = "#F84800";
    ctx.fillRect(bx + 4, parapetY - 1, 8, 6);
    ctx.fillStyle = "#FFE448";
    ctx.fillRect(bx + 6, parapetY + 1, 4, 3);
    // Lower bastion front face
    ctx.fillStyle = "#2A121A";
    ctx.fillRect(bx, parapetY + 12, 16, parapetH - 12);
  }

  ctx.restore();
}

function drawChamberElevator(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  open: boolean,
): void {
  ctx.save();
  const w = 104;
  const h = 72;
  const x = cx - w / 2;
  const y = cy - h / 2;

  ctx.fillStyle = "#121318";
  ctx.fillRect(x - 6, y - 6, w + 12, h + 12);
  ctx.strokeStyle = "#8C7D68";
  ctx.lineWidth = 2.5;
  ctx.strokeRect(x - 5, y - 5, w + 10, h + 10);

  traceRoundedRect(ctx, x, y, w, h, 4);
  ctx.fillStyle = "#2E333E";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#9C8454";
  ctx.stroke();

  ctx.fillStyle = "#D4B678";
  ctx.fillRect(x + 4, y + 4, 3, 3);
  ctx.fillRect(x + w - 7, y + 4, 3, 3);
  ctx.fillRect(x + 4, y + h - 7, 3, 3);
  ctx.fillRect(x + w - 7, y + h - 7, 3, 3);

  ctx.fillStyle = open ? "#0B1915" : "#171B24";
  ctx.fillRect(x + 11, y + 10, w - 22, h - 20);

  ctx.fillStyle = "#525C6E";
  ctx.fillRect(x + 11, y + 10, 4, h - 20);
  ctx.fillRect(x + w - 15, y + 10, 4, h - 20);

  if (open) {
    const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, 56);
    glow.addColorStop(0, "rgba(107, 255, 168, 0.48)");
    glow.addColorStop(0.6, "rgba(255, 224, 110, 0.2)");
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(x - 16, y - 16, w + 32, h + 32);

    ctx.strokeStyle = "#FFE472";
    ctx.lineWidth = 3;
    for (let i = 0; i < 2; i += 1) {
      const cyOff = cy - 7 + i * 13;
      ctx.beginPath();
      ctx.moveTo(cx - 15, cyOff - 4);
      ctx.lineTo(cx, cyOff + 6);
      ctx.lineTo(cx + 15, cyOff - 4);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = "#485264";
    for (let bx = x + 20; bx < x + w - 16; bx += 12) {
      ctx.fillRect(bx, y + 10, 4, h - 20);
    }
    ctx.fillStyle = "#353D4B";
    ctx.fillRect(x + 11, cy - 3, w - 22, 6);
  }
  ctx.restore();
}

function drawWallBannersAndArches(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  palette: BiomePalette,
  rng: () => number,
): void {
  const tile = desc.tileSize;
  const width = desc.cols * tile;
  const centerX = width * 0.5;
  const hasNorthDoor = desc.doors.some((d) => d.dir === "north");

  // Chest Room: row of hooded stone acolyte niches along the north wall (ref-08!)
  if (desc.kind === "chest") {
    const nicheXs = [centerX - 102, centerX - 66, centerX + 66, centerX + 102];
    for (const nx of nicheXs) {
      if (hasNorthDoor && Math.abs(nx - centerX) < tile * 1.6) {
        continue;
      }
      drawHoodedAcolyteNiche(ctx, nx, tile * 0.96);
    }
  }

  // Boss / Proper / Hollow Cathedral Arches (ref-06)
  if (desc.kind === "boss" || desc.chamber === 2) {
    ctx.save();
    for (let ax = tile * 2.4; ax < width - tile * 2.4; ax += tile * 2.8) {
      if (hasNorthDoor && Math.abs(ax - centerX) < tile * 2.4) {
        continue;
      }
      ctx.fillStyle = "rgba(10, 8, 14, 0.52)";
      ctx.beginPath();
      ctx.arc(ax, tile * 0.96, 13, Math.PI, 0);
      ctx.lineTo(ax + 13, tile * 1.48);
      ctx.lineTo(ax - 13, tile * 1.48);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = palette.capDark;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Hanging iron chains on north wall in Black Powder Mine & The Forge
  if ((desc.chamber === 3 || desc.chamber === 5) && desc.kind !== "shop") {
    ctx.fillStyle = "#524E54";
    for (let cx = tile * 5.2; cx < width - tile * 5.0; cx += tile * 4.5) {
      if (hasNorthDoor && Math.abs(cx - centerX) < tile * 2.2) {
        continue;
      }
      for (let cy = tile * 0.55; cy < tile * 1.45; cy += 6) {
        ctx.fillRect(cx - 2, cy, 4, 4);
        ctx.fillStyle = INK;
        ctx.fillRect(cx - 1, cy + 1, 2, 2);
        ctx.fillStyle = "#6E6A72";
      }
    }
  }

  if (desc.kind === "shop") {
    return;
  }

  const torchLeftX = tile * 3.5;
  const torchRightX = width - tile * 3.5;
  const slots = desc.kind === "boss" ? 6 : 4;
  for (let i = 0; i < slots; i += 1) {
    const frac = (i + 1) / (slots + 1);
    const bx = tile * 2 + frac * (width - tile * 4);
    if (hasNorthDoor && Math.abs(bx - centerX) < tile * 2.1) {
      continue;
    }
    if (Math.abs(bx - torchLeftX) < 34 || Math.abs(bx - torchRightX) < 34) {
      continue;
    }
    if (desc.kind === "chest" && Math.abs(bx - centerX) < 126) {
      continue;
    }
    const isRoyal = desc.kind === "boss" || desc.kind === "chest" || desc.kind === "shrine";
    const color = isRoyal
      ? i % 2 === 0
        ? palette.rugMain
        : palette.rugHi
      : (palette.bannerColors[i % palette.bannerColors.length] ?? "#7E2E36");
    const bw = isRoyal ? 22 : 16;
    const bh = isRoyal ? 36 : 32;
    const by = tile * 0.56;

    ctx.fillStyle = "#52463A";
    ctx.fillRect(bx - bw * 0.6, by - 2, bw * 1.2, 3);

    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.moveTo(bx - bw * 0.5 - 1, by);
    ctx.lineTo(bx + bw * 0.5 + 1, by);
    ctx.lineTo(bx + bw * 0.5 + 1, by + bh + 1);
    ctx.lineTo(bx, by + bh - 6);
    ctx.lineTo(bx - bw * 0.5 - 1, by + bh + 1);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(bx - bw * 0.5, by + 1);
    ctx.lineTo(bx + bw * 0.5, by + 1);
    ctx.lineTo(bx + bw * 0.5, by + bh - 1);
    ctx.lineTo(bx, by + bh - 7);
    ctx.lineTo(bx - bw * 0.5, by + bh - 1);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = isRoyal ? palette.rugTrim : "rgba(255, 240, 210, 0.42)";
    if (isRoyal) {
      ctx.fillRect(bx - 5, by + 8, 10, 4);
      ctx.fillRect(bx - 5, by + 5, 2, 3);
      ctx.fillRect(bx - 1, by + 4, 2, 4);
      ctx.fillRect(bx + 3, by + 5, 2, 3);
      ctx.fillRect(bx - 3, by + 15, 6, 6);
    } else {
      const stitchOffset = rng() < 0.5 ? 0 : 2;
      ctx.fillRect(bx - 3, by + 8 + stitchOffset, 6, 2);
      ctx.fillRect(bx - 4, by + 14 + stitchOffset, 8, 2);
      ctx.fillRect(bx - 2, by + 20, 4, 2);
    }
  }
}

function drawWallSconceBracket(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  palette: BiomePalette,
): void {
  if (palette.chamber === 3) {
    // Black Powder Mine: caged amber cave lantern
    ctx.fillStyle = INK;
    ctx.fillRect(x - 6, y - 6, 12, 14);
    ctx.fillStyle = "#5A5248";
    ctx.fillRect(x - 5, y - 5, 10, 3);
    ctx.fillRect(x - 5, y + 4, 10, 3);
    ctx.fillStyle = "#FF941A";
    ctx.fillRect(x - 4, y - 2, 8, 6);
    ctx.fillStyle = "#FFF5B8";
    ctx.fillRect(x - 2, y - 1, 4, 4);
    return;
  }

  ctx.fillStyle = INK;
  ctx.fillRect(x - 5, y - 3, 10, 12);
  ctx.fillStyle = palette.chamber === 4 ? "#5098F0" : "#484E5A";
  ctx.fillRect(x - 4, y - 2, 8, 4);
  ctx.fillStyle = "#323640";
  ctx.fillRect(x - 2.5, y + 2, 5, 6);
  ctx.fillStyle = palette.torchAccent;
  ctx.fillRect(x - 3, y - 1, 6, 2);
}

function drawStandingBrazierBase(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  palette: BiomePalette,
): void {
  ctx.fillStyle = "rgba(6, 4, 8, 0.48)";
  ctx.beginPath();
  ctx.ellipse(x, y + 6, 11, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = INK;
  ctx.fillRect(x - 8, y - 4, 16, 10);
  ctx.fillStyle = palette.chamber === 4 ? "#364A7A" : "#383E4A";
  ctx.fillRect(x - 7, y - 3, 14, 7);
  ctx.fillStyle = palette.chamber === 4 ? "#84C8F8" : "#5A6274";
  ctx.fillRect(x - 7, y - 3, 14, 2);
  ctx.fillStyle = palette.chamber === 2 || palette.chamber === 4 ? "#185888" : "#521A10";
  ctx.fillRect(x - 5, y - 2, 10, 3);
}

function drawNonRectVoidCutouts(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  palette: BiomePalette,
  rng: () => number,
): void {
  const voidBoxes = desc.voidBoxes;
  if (!voidBoxes || voidBoxes.length === 0) {
    return;
  }
  const tile = desc.tileSize;
  const width = desc.cols * tile;
  const height = desc.rows * tile;
  const capThick = Math.round(tile * 0.52);

  for (const box of voidBoxes) {
    const touchesWest = box.x <= tile * 1.15;
    const touchesEast = box.x + box.w >= width - tile * 1.15;
    const touchesNorth = box.y <= tile * 1.65;
    const touchesSouth = box.y + box.h >= height - tile * 1.15;

    // 1. Carve cutout interior cleanly into outer void so room silhouette is genuinely L/T/chamfered
    const fillX = touchesWest ? 0 : box.x;
    const fillY = touchesNorth ? 0 : box.y;
    const fillRight = touchesEast ? width : box.x + box.w;
    const fillBottom = touchesSouth ? height : box.y + box.h;
    ctx.fillStyle = palette.outerVoid;
    ctx.fillRect(fillX, fillY, fillRight - fillX, fillBottom - fillY);

    // 2. If cutout has an interior SOUTH-FACING edge (e.g., NE L-cutout or NE chamfer),
    //    render a full 2.5D north masonry wall facade + pale cobble cap + soft floor AO!
    if (!touchesSouth) {
      const facadeH = Math.min(tile, Math.max(tile * 0.72, box.h * 0.42));
      const facadeY = box.y + box.h - facadeH;
      const wallX = touchesWest ? tile * 0.45 : box.x;
      const wallRight = touchesEast ? width - tile * 0.45 : box.x + box.w;
      const wallW = wallRight - wallX;

      // Soft 16px floor AO shadow south of cutout wall
      const ao = ctx.createLinearGradient(0, box.y + box.h, 0, box.y + box.h + 16);
      ao.addColorStop(0, "rgba(10, 6, 8, 0.65)");
      ao.addColorStop(1, "rgba(10, 6, 8, 0)");
      ctx.fillStyle = ao;
      ctx.fillRect(wallX, box.y + box.h, wallW, 16);

      // Masonry brick facade
      drawBrickFacade(ctx, wallX, facadeY, wallW, facadeH, palette, rng);
      // Crenellated cobble/cornice cap row directly above facade
      drawCobbleRow(ctx, wallX, facadeY - capThick, wallW, capThick, palette, 16, rng);

      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.strokeRect(wallX, facadeY, wallW, facadeH);
    }

    // 3. If cutout has an interior NORTH-FACING edge (e.g., SW/SE cutouts in T-North / L-SW),
    //    render a crisp south-style cutaway cobble cap strip along its top edge!
    if (!touchesNorth) {
      const capX = touchesWest ? tile * 0.45 : box.x;
      const capRight = touchesEast ? width - tile * 0.45 : box.x + box.w;
      drawCobbleRow(ctx, capX, box.y, capRight - capX, capThick, palette, 16, rng);
    }

    // 4. Interior WEST-FACING edge (NE or SE cutouts) -> vertical cobble column + floor AO to its left
    if (!touchesWest) {
      const colTop = touchesNorth ? 2 : box.y;
      const colBot = touchesSouth ? height - tile * 0.42 : box.y + box.h;
      drawCobbleColumn(ctx, box.x, colTop, capThick, colBot - colTop, palette, 16, rng);

      const leftAo = ctx.createLinearGradient(box.x, 0, box.x - 10, 0);
      leftAo.addColorStop(0, "rgba(10, 6, 8, 0.45)");
      leftAo.addColorStop(1, "rgba(10, 6, 8, 0)");
      ctx.fillStyle = leftAo;
      ctx.fillRect(
        box.x - 10,
        Math.max(tile * 1.5, colTop),
        10,
        Math.max(0, colBot - Math.max(tile * 1.5, colTop)),
      );
    }

    // 5. Interior EAST-FACING edge (SW cutouts) -> vertical cobble column + floor AO to its right
    if (!touchesEast) {
      const colTop = touchesNorth ? 2 : box.y;
      const colBot = touchesSouth ? height - tile * 0.42 : box.y + box.h;
      const colX = box.x + box.w - capThick;
      drawCobbleColumn(ctx, colX, colTop, capThick, colBot - colTop, palette, 16, rng);

      const rightAo = ctx.createLinearGradient(box.x + box.w, 0, box.x + box.w + 10, 0);
      rightAo.addColorStop(0, "rgba(10, 6, 8, 0.45)");
      rightAo.addColorStop(1, "rgba(10, 6, 8, 0)");
      ctx.fillStyle = rightAo;
      ctx.fillRect(
        box.x + box.w,
        Math.max(tile * 1.5, colTop),
        10,
        Math.max(0, colBot - Math.max(tile * 1.5, colTop)),
      );
    }
  }
}

function drawPillarWithDamage(
  ctx: CanvasRenderingContext2D,
  pillar: TileRect,
  damageTier: number,
  tile: number,
  palette: BiomePalette,
  rng: () => number,
): void {
  const px = pillar.col * tile;
  const py = pillar.row * tile;
  const pw = pillar.w * tile;
  const ph = pillar.h * tile;
  const facadeH = Math.min(ph * 0.48, tile * 0.9);
  const capH = ph - facadeH;

  // Grounded ambient occlusion shadow south of pillar base
  const pShadow = ctx.createLinearGradient(0, py + ph, 0, py + ph + 14);
  pShadow.addColorStop(0, "rgba(8, 5, 8, 0.62)");
  pShadow.addColorStop(1, "rgba(8, 5, 8, 0)");
  ctx.fillStyle = pShadow;
  ctx.fillRect(px + 3, py + ph, pw + 3, 14);

  // Dark recessed stone center top
  ctx.fillStyle = palette.capRecess;
  ctx.fillRect(px, py, pw, capH);

  // Chunky cobble/cornice rim framing all 4 edges of pillar top
  const rim = 10;
  drawCobbleRow(ctx, px, py, pw, rim, palette, 14, rng);
  drawCobbleRow(ctx, px, py + capH - rim, pw, rim, palette, 14, rng);
  if (capH > rim * 2 + 2) {
    drawCobbleColumn(ctx, px, py + rim, rim, capH - rim * 2, palette, 12, rng);
    drawCobbleColumn(ctx, px + pw - rim, py + rim, rim, capH - rim * 2, palette, 12, rng);
  }

  // Biome-authentic pillar south face
  const faceY = py + capH;
  if (palette.chamber === 3) {
    // Black Powder Mine: heavy timber-boarded wooden pillar with iron corner rivets (ref-11!)
    ctx.fillStyle = "#48220A";
    ctx.fillRect(px, faceY, pw, facadeH);
    const planks = Math.max(4, Math.floor(pw / 10));
    const plankW = pw / planks;
    for (let i = 0; i < planks; i += 1) {
      ctx.fillStyle = i % 2 === 0 ? "#824618" : "#6A3610";
      ctx.fillRect(px + i * plankW + 1, faceY + 1, Math.max(2, plankW - 2), facadeH - 2);
      ctx.fillStyle = "#A05822";
      ctx.fillRect(px + i * plankW + 2, faceY + 2, Math.max(1, plankW - 4), 2);
    }
    // Iron straps top & bottom
    ctx.fillStyle = "#3E3C38";
    ctx.fillRect(px + 1, faceY + 3, pw - 2, 4);
    ctx.fillRect(px + 1, faceY + facadeH - 7, pw - 2, 4);
    ctx.fillStyle = "#7A766E";
    ctx.fillRect(px + 5, faceY + 4, 2, 2);
    ctx.fillRect(px + pw - 7, faceY + 4, 2, 2);
  } else {
    drawBrickFacade(ctx, px, faceY, pw, facadeH, palette, rng);
  }

  // Chamber 4 Hollow: carved stone skull relief on pillar face (ref-12!)
  if (palette.chamber === 4 && pw >= tile * 1.4) {
    const sx = px + pw * 0.5;
    const sy = faceY + facadeH * 0.48;
    ctx.fillStyle = INK;
    ctx.fillRect(sx - 11, sy - 10, 22, 20);
    ctx.fillStyle = "#485470";
    ctx.fillRect(sx - 10, sy - 9, 20, 17);
    ctx.fillStyle = "#6C7C9C";
    ctx.fillRect(sx - 8, sy - 8, 16, 5);
    // Dark hollow eye sockets & nasal cavity
    ctx.fillStyle = "#0C1028";
    ctx.fillRect(sx - 7, sy - 2, 5, 5);
    ctx.fillRect(sx + 2, sy - 2, 5, 5);
    ctx.fillRect(sx - 1.5, sy + 4, 3, 3);
    // Jaw teeth slits
    ctx.fillRect(sx - 6, sy + 8, 2, 3);
    ctx.fillRect(sx - 1, sy + 8, 2, 3);
    ctx.fillRect(sx + 4, sy + 8, 2, 3);
  }

  // Directional light-vs-shadow side contrast (V6): NW faces catch biome torch warmth, SE stay deep
  const [litR, litG, litB] = palette.torchGlowRgb.core;
  const [midR, midG, midB] = palette.torchGlowRgb.mid;
  // Warm/biome-tinted NW cap bevel & left rim catchlight
  ctx.fillStyle = `rgba(${String(litR)}, ${String(litG)}, ${String(litB)}, 0.16)`;
  ctx.fillRect(px + 2, py + 2, pw - 6, 3);
  ctx.fillRect(px + 2, py + 2, 4, ph - 4);
  // Subtle directional wash on west half of south facade
  const westLitW = Math.max(8, Math.floor(pw * 0.42));
  ctx.fillStyle = `rgba(${String(midR)}, ${String(midG)}, ${String(midB)}, 0.11)`;
  ctx.fillRect(px + 2, faceY + 2, westLitW, Math.max(2, facadeH - 4));

  // Crisp cap-overhang shadow lip & deep shaded east/south side contrast
  ctx.fillStyle = "rgba(6, 4, 12, 0.44)";
  ctx.fillRect(px + 2, faceY, pw - 4, 3);
  const eastShadeW = Math.max(8, Math.floor(pw * 0.38));
  ctx.fillStyle = "rgba(8, 6, 16, 0.24)";
  ctx.fillRect(px + pw - eastShadeW - 1, faceY + 3, eastShadeW, Math.max(2, facadeH - 4));
  ctx.fillStyle = "rgba(8, 6, 16, 0.34)";
  ctx.fillRect(px + pw - 7, py + 2, 6, ph - 4);
  // Subtle grounded cast shadow along east flank of pillar
  ctx.fillStyle = "rgba(6, 4, 10, 0.28)";
  ctx.fillRect(px + pw + 1, py + 6, 6, ph - 4);

  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.strokeRect(px, py, pw, ph);

  // Bullet-chipped pillar damage (ref-05!): crisp stone craters, fracture lines & floor rubble flecks
  if (damageTier > 0) {
    const clampedTier = Math.min(3, Math.floor(damageTier));
    const chipRng = createSeededRng((pillar.col * 73856093) ^ (pillar.row * 19349663) ^ 0x51a7);
    const craterCount = clampedTier * 3;

    for (let i = 0; i < craterCount; i += 1) {
      const cx = px + 6 + chipRng() * Math.max(8, pw - 12);
      const cy = faceY + 4 + chipRng() * Math.max(6, facadeH - 10);
      const cw = 4 + Math.floor(chipRng() * 5);
      const ch = 3 + Math.floor(chipRng() * 4);
      // Dark bullet-chip cavity
      ctx.fillStyle = "#0E090C";
      ctx.fillRect(cx, cy, cw, ch);
      // Exposed light chipped stone bevel around crater
      ctx.fillStyle = palette.capLight;
      ctx.fillRect(cx - 1, cy + ch, cw + 1, 1.5);
      if (clampedTier >= 2 && i % 2 === 0) {
        // Jagged crack hairline radiating from impact
        ctx.strokeStyle = "#120A0C";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(cx + cw * 0.5, cy + ch * 0.5);
        ctx.lineTo(cx + cw + 4, cy - 3);
        ctx.lineTo(cx + cw + 8, cy + 2);
        ctx.stroke();
      }
    }

    // Tier 2+: notched corner bite taken out of cap edge
    if (clampedTier >= 2) {
      ctx.fillStyle = palette.brickMortar;
      ctx.fillRect(px + 2, faceY - 4, 8, 6);
      if (clampedTier >= 3) {
        ctx.fillRect(px + pw - 11, faceY - 3, 9, 7);
      }
    }

    // Scattered masonry rubble flecks at pillar base on floor (ref-05!)
    const fleckCount = clampedTier * 4;
    for (let i = 0; i < fleckCount; i += 1) {
      const fx = px - 6 + chipRng() * (pw + 12);
      const fy = py + ph + 2 + chipRng() * 14;
      const fs = 2 + Math.floor(chipRng() * 3.5);
      ctx.fillStyle =
        i % 3 === 0 ? palette.brickLight : i % 3 === 1 ? palette.capMid : palette.brickDark;
      ctx.fillRect(fx, fy, fs, Math.max(2, fs - 1));
    }
  }
}

function drawPit(
  ctx: CanvasRenderingContext2D,
  pit: TileRect,
  tile: number,
  palette: BiomePalette,
  rng: () => number,
): void {
  const px = pit.col * tile;
  const py = pit.row * tile;
  const pw = pit.w * tile;
  const ph = pit.h * tile;

  // Outer raised curb
  ctx.fillStyle = palette.pitCurb;
  ctx.fillRect(px - 4, py - 4, pw + 8, ph + 8);
  ctx.strokeStyle = palette.pitCurbHi;
  ctx.lineWidth = 2;
  ctx.strokeRect(px - 3, py - 3, pw + 6, ph + 6);

  // Chamber 5 The Forge: incandescent glowing lava pit (#f82800 / #f87800 / #f8f808)!
  if (palette.chamber === 5) {
    // Hot ambient orange-red rim spill on surrounding floor
    const rimGlow = ctx.createRadialGradient(
      px + pw * 0.5,
      py + ph * 0.5,
      Math.min(pw, ph) * 0.3,
      px + pw * 0.5,
      py + ph * 0.5,
      Math.max(pw, ph) * 0.72,
    );
    rimGlow.addColorStop(0, "rgba(248, 120, 0, 0.32)");
    rimGlow.addColorStop(1, "rgba(248, 40, 0, 0)");
    ctx.fillStyle = rimGlow;
    ctx.fillRect(px - 18, py - 18, pw + 36, ph + 36);

    ctx.fillStyle = "#F82800";
    ctx.fillRect(px, py, pw, ph);

    // Molten orange convection pools & incandescent yellow veins
    ctx.fillStyle = "#F87800";
    for (let ly = py + 6; ly < py + ph - 8; ly += 14) {
      for (let lx = px + 6; lx < px + pw - 14; lx += 22) {
        const lw = 10 + Math.floor(rng() * 14);
        ctx.fillRect(lx + Math.floor(rng() * 6), ly, lw, 7);
      }
    }
    ctx.fillStyle = "#F8F808";
    for (let i = 0; i < Math.max(3, Math.floor((pw * ph) / 1400)); i += 1) {
      const vx = px + 8 + rng() * Math.max(4, pw - 22);
      const vy = py + 12 + rng() * Math.max(4, ph - 22);
      ctx.fillRect(vx, vy, 8 + Math.floor(rng() * 10), 3);
    }

    // Floating dark obsidian slag crust islands
    ctx.fillStyle = "#2A0E12";
    for (let i = 0; i < Math.max(2, Math.floor((pw * ph) / 2200)); i += 1) {
      const ox = px + 10 + rng() * Math.max(6, pw - 26);
      const oy = py + 16 + rng() * Math.max(6, ph - 26);
      ctx.fillRect(ox, oy, 10 + Math.floor(rng() * 10), 6 + Math.floor(rng() * 6));
    }

    // North interior obsidian wall lip
    const dropH = Math.min(ph * 0.35, tile * 0.55);
    ctx.fillStyle = palette.pitBrickDark;
    ctx.fillRect(px, py, pw, dropH);
    ctx.fillStyle = "#C82820";
    ctx.fillRect(px, py + dropH - 3, pw, 3);

    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.strokeRect(px, py, pw, ph);
    return;
  }

  // Chambers 1–4: Deep abyssal void + 3/4 north interior masonry drop-off wall
  ctx.fillStyle = palette.pitVoid;
  ctx.fillRect(px, py, pw, ph);

  const dropH = Math.min(ph * 0.44, tile * 0.72);
  ctx.fillStyle = palette.pitBrickDark;
  ctx.fillRect(px, py, pw, dropH);
  const pitRows = 2;
  const pRowH = dropH / pitRows;
  for (let r = 0; r < pitRows; r += 1) {
    const off = r % 2 === 0 ? 0 : 10;
    for (let bx = px - off; bx < px + pw; bx += 20) {
      const rx = Math.max(px + 1, bx + 1);
      const rw = Math.min(px + pw - 1, bx + 19) - rx;
      if (rw > 2) {
        ctx.fillStyle = r === 0 ? palette.pitBrick : palette.pitBrickDark;
        ctx.fillRect(rx, py + r * pRowH + 1, rw, Math.max(2, pRowH - 2));
      }
    }
  }
  const abyssGrad = ctx.createLinearGradient(0, py + dropH - 8, 0, py + dropH + 10);
  abyssGrad.addColorStop(0, "rgba(0, 0, 0, 0.1)");
  abyssGrad.addColorStop(1, "rgba(0, 0, 0, 0.85)");
  ctx.fillStyle = abyssGrad;
  ctx.fillRect(px, py + dropH - 8, pw, 18);

  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.strokeRect(px, py, pw, ph);
}

function drawSecretWallMark(
  ctx: CanvasRenderingContext2D,
  secretWall: RoomSecretWallDescriptor,
  width: number,
  height: number,
  tile: number,
  palette: BiomePalette,
): void {
  if (!secretWall.revealed && !secretWall.opened) {
    return;
  }
  const cx = width * 0.5;
  const cy = (tile * 1.5 + (height - tile)) * 0.5;
  ctx.save();
  let x: number;
  let y: number;
  let w: number;
  let h: number;

  if (secretWall.dir === "north") {
    x = cx - tile;
    y = tile * 0.5;
    w = tile * 2;
    h = tile;
  } else if (secretWall.dir === "south") {
    x = cx - tile;
    y = height - tile;
    w = tile * 2;
    h = tile * 0.6;
  } else if (secretWall.dir === "west") {
    x = tile * 0.45;
    y = cy - tile;
    w = tile * 0.6;
    h = tile * 2;
  } else {
    x = width - tile * 1.05;
    y = cy - tile;
    w = tile * 0.6;
    h = tile * 2;
  }

  if (secretWall.opened) {
    ctx.fillStyle = "#0E0A10";
    ctx.fillRect(x, y, w, h);
    const glow = ctx.createRadialGradient(
      x + w * 0.5,
      y + h * 0.5,
      3,
      x + w * 0.5,
      y + h * 0.5,
      tile * 1.15,
    );
    glow.addColorStop(0, "rgba(255, 214, 96, 0.38)");
    glow.addColorStop(1, "rgba(255, 214, 96, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(x - 12, y - 12, w + 24, h + 24);
    ctx.strokeStyle = palette.capMid;
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);

    // Cracked-open stone rubble flanking the blasted secret passage
    const rubblePts: readonly (readonly [number, number])[] = [
      [x - 6, y + h - 4],
      [x + w + 2, y + h - 6],
      [x + 6, y + h + 4],
      [x + w - 12, y + h + 3],
    ];
    for (const [rx, ry] of rubblePts) {
      ctx.fillStyle = palette.capDark;
      ctx.fillRect(rx, ry, 7, 5);
      ctx.fillStyle = palette.brickLight;
      ctx.fillRect(rx + 1, ry + 1, 4, 2);
    }
  } else {
    const midX = x + w * 0.5;
    const midY = y + h * 0.5;
    ctx.strokeStyle = "#0A0708";
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(midX - 16, midY - 12);
    ctx.lineTo(midX - 4, midY - 2);
    ctx.lineTo(midX + 6, midY + 4);
    ctx.lineTo(midX + 18, midY + 12);
    ctx.moveTo(midX - 4, midY - 2);
    ctx.lineTo(midX - 10, midY + 12);
    ctx.moveTo(midX + 6, midY + 4);
    ctx.lineTo(midX + 14, midY - 10);
    ctx.stroke();

    ctx.strokeStyle = "rgba(255, 224, 150, 0.55)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  ctx.restore();
}

function drawDoorway(
  ctx: CanvasRenderingContext2D,
  dir: Direction,
  locked: boolean,
  isBossDoor: boolean,
  width: number,
  height: number,
  tile: number,
  palette: BiomePalette,
): void {
  const doorSpan = tile * 2.4;
  const cx = width * 0.5;
  const cy = (tile * 1.5 + (height - tile)) * 0.5;

  ctx.save();
  let x: number;
  let y: number;
  let w: number;
  let h: number;

  if (dir === "north") {
    x = cx - doorSpan * 0.5;
    y = 4;
    w = doorSpan;
    h = tile * 1.4;
  } else if (dir === "south") {
    x = cx - doorSpan * 0.5;
    y = height - tile;
    w = doorSpan;
    h = tile * 0.72;
  } else if (dir === "west") {
    x = tile * 0.25;
    y = cy - doorSpan * 0.5;
    w = tile * 0.75;
    h = doorSpan;
  } else {
    x = width - tile;
    y = cy - doorSpan * 0.5;
    w = tile * 0.75;
    h = doorSpan;
  }

  ctx.fillStyle = isBossDoor ? "#4C181E" : "#3A3638";
  ctx.fillRect(x - 5, y, w + 10, h);
  ctx.strokeStyle = isBossDoor ? "#E8B838" : palette.capDark;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(x - 4, y + 1, w + 8, h - 2);

  if (locked) {
    ctx.fillStyle = "#141820";
    ctx.fillRect(x, y + 2, w, h - 4);
    ctx.fillStyle = "#6C788C";
    if (dir === "north" || dir === "south") {
      for (let bx = x + 8; bx < x + w - 6; bx += 12) {
        ctx.fillRect(bx, y + 3, 5, h - 6);
        ctx.fillStyle = "#9BA6BA";
        ctx.fillRect(bx, y + 3, 1.5, h - 6);
        ctx.fillStyle = "#6C788C";
      }
      ctx.fillStyle = "#3E4756";
      ctx.fillRect(x, y + h * 0.45, w, 7);
    } else {
      for (let by = y + 8; by < y + h - 6; by += 12) {
        ctx.fillRect(x + 2, by, w - 4, 5);
      }
      ctx.fillStyle = "#3E4756";
      ctx.fillRect(x + w * 0.38, y, 7, h);
    }
    ctx.fillStyle = "#FF2434";
    ctx.beginPath();
    ctx.arc(x + w * 0.5, y + h * 0.5, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.stroke();
  } else {
    ctx.fillStyle = "#120E10";
    ctx.fillRect(x, y + 2, w, h - 4);
    ctx.fillStyle = palette.floorB;
    if (dir === "north") {
      ctx.fillRect(x + 4, y + h - 14, w - 8, 14);
    } else if (dir === "south") {
      ctx.fillRect(x + 4, y, w - 8, 12);
    } else if (dir === "west") {
      ctx.fillRect(x + w - 12, y + 4, 12, h - 8);
    } else {
      ctx.fillRect(x, y + 4, 12, h - 8);
    }
    const glow = ctx.createRadialGradient(
      x + w * 0.5,
      y + h * 0.5,
      4,
      x + w * 0.5,
      y + h * 0.5,
      doorSpan * 0.55,
    );
    glow.addColorStop(0, isBossDoor ? "rgba(255, 52, 48, 0.34)" : "rgba(255, 220, 140, 0.22)");
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(x, y, w, h);
  }

  // Carved Stone Gargoyle Lintel on North Normal Doors (ref-01)
  if (dir === "north" && !isBossDoor) {
    const lw = 34;
    const lh = 22;
    const lx = x + w * 0.5 - lw * 0.5;
    const ly = y + 3;
    ctx.fillStyle = INK;
    ctx.fillRect(lx - 1, ly - 1, lw + 2, lh + 2);
    ctx.fillStyle = "#505660";
    ctx.fillRect(lx, ly, lw, lh);
    ctx.fillStyle = "#6C7482";
    ctx.fillRect(lx + 2, ly + 2, lw - 4, 4);
    ctx.fillStyle = "#16181E";
    ctx.fillRect(lx + 6, ly + 8, 6, 4);
    ctx.fillRect(lx + lw - 12, ly + 8, 6, 4);
    ctx.fillRect(lx + 10, ly + 15, lw - 20, 3);
  }

  // Horned Crimson-Eyed Skull Archway for Boss Doors (ref-06)
  if (isBossDoor) {
    const sx = x + w * 0.5;
    const sy = dir === "north" ? y + 16 : dir === "south" ? y + h - 13 : y + h * 0.5;

    ctx.strokeStyle = "#D8CEB8";
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(sx - 9, sy - 2);
    ctx.quadraticCurveTo(sx - 20, sy - 6, sx - 16, sy - 14);
    ctx.moveTo(sx + 9, sy - 2);
    ctx.quadraticCurveTo(sx + 20, sy - 6, sx + 16, sy - 14);
    ctx.stroke();

    ctx.fillStyle = "#F0E8D4";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(sx, sy, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#FF1E32";
    ctx.fillRect(sx - 6, sy - 3, 4, 4);
    ctx.fillRect(sx + 2, sy - 3, 4, 4);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(sx - 5, sy - 2, 1.5, 1.5);
    ctx.fillRect(sx + 3, sy - 2, 1.5, 1.5);

    ctx.fillStyle = INK;
    ctx.fillRect(sx - 5, sy + 4, 10, 3);
    ctx.fillStyle = "#F0E8D4";
    ctx.fillRect(sx - 3, sy + 4.5, 2, 2);
    ctx.fillRect(sx + 1, sy + 4.5, 2, 2);
  }

  ctx.restore();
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

/**
 * Full 5-Biome 2.5D Room Architecture Renderer supporting rectangular and non-rectangular
 * (`chamfered`, `l-north-east`, `l-south-west`, `t-north`, `bridge-arena`) rooms, bullet-chipped
 * pillars, Hollow ice patches, Forge lava pits, Mine rails/flame-grates, Chest Room acolytes & moat,
 * L-shaped Bello counter + map table, Shrine alcoves, Sell Creep grate, Cursula stall, and Secret Rooms.
 */
export function drawNonRectRoomShell(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  palette: BiomePalette,
): void {
  const tile = desc.tileSize;
  const width = desc.cols * tile;
  const height = desc.rows * tile;
  const rng = createSeededRng(desc.seed);

  // 1. Deep Void Backdrop
  ctx.fillStyle = palette.outerVoid;
  ctx.fillRect(0, 0, width, height);

  // 2. Interior Biome Floor
  if (desc.kind === "shop") {
    drawWoodPlankFloor(ctx, desc, rng);
  } else {
    drawStoneFloorMosaics(ctx, desc, palette, rng);
  }

  // 3. Room-Kind Floor Setpieces & Environmental Storytelling
  const centerX = width * 0.5;
  const centerY = height * 0.5 + tile * 0.15;

  if (desc.kind === "entry") {
    drawRevolverCylinderInlay(ctx, centerX, centerY, tile * 2.1, desc.chamber);
  } else if (desc.kind === "chest") {
    drawChestRoomSetpiece(ctx, desc, palette);
  } else if (desc.kind === "shop") {
    drawBelloShopDecor(ctx, desc, palette);
  } else if (desc.kind === "shrine") {
    drawShrineRoomSetpiece(ctx, desc, palette);
  } else if (desc.kind === "npc") {
    drawNpcRoomSetpiece(ctx, desc, palette);
  } else if (desc.kind === "secret") {
    drawSecretRoomSetpiece(ctx, desc, palette, rng);
  } else if (desc.kind === "boss") {
    // Pixel-stepped inlaid octagonal stone arena border & 4 corner medallions (replaces smooth arcs)
    drawBossFloorInlay(ctx, centerX, centerY, desc);
    if (desc.chamber === 1 || desc.chamber === 4) {
      const throneRugW = tile * 5.2;
      const throneRugH = height - tile * 4.4;
      drawOrnateCarpet(
        ctx,
        centerX - throneRugW * 0.5,
        tile * 2.6,
        throneRugW,
        throneRugH,
        palette,
        false,
      );
    }
  }

  // 4. Teleporter Pad & Heart Dispenser Plinth
  if (desc.hasTeleporter) {
    // Shift non-entry Teleporter Pad inward/right (+4.1 tiles right) so it stays clear of top-left HUD at 1.55x zoom
    const tpX = desc.kind === "entry" ? centerX : tile * 6.4;
    const tpY = desc.kind === "entry" ? centerY : desc.kind === "shop" ? tile * 2.75 : tile * 2.35;
    drawTeleporterPad(ctx, tpX, tpY, desc.teleporterActive);
  }

  if (desc.hasHeartDispenser) {
    const dispX = desc.heartDispenserPos?.x ?? tile + 88;
    const dispY =
      desc.heartDispenserPos?.y ?? (desc.kind === "boss" ? tile * 1.5 + 76 : tile * 1.5 + 84);
    drawHeartDispenserPlinth(ctx, dispX, dispY);
  }

  // 5. Pits (Abyssal Masonry or Chamber 5 Incandescent Lava Pits)
  for (const pit of desc.pits) {
    drawPit(ctx, pit, tile, palette, rng);
  }

  // 6. 2.5D Perimeter Walls
  drawBrickFacade(ctx, tile * 0.5, tile * 0.5, width - tile, tile * 1.0, palette, rng);
  drawWallBannersAndArches(ctx, desc, palette, rng);

  const northAo = ctx.createLinearGradient(0, tile * 1.5, 0, tile * 1.5 + 18);
  northAo.addColorStop(0, "rgba(10, 6, 8, 0.65)");
  northAo.addColorStop(1, "rgba(10, 6, 8, 0)");
  ctx.fillStyle = northAo;
  ctx.fillRect(tile, tile * 1.5, width - tile * 2, 18);

  drawCobbleRow(ctx, tile * 0.45, 2, width - tile * 0.9, tile * 0.5, palette, 18, rng);

  if (desc.kind === "shop") {
    drawBelloShopNorthWallShelves(ctx, desc);
  }

  ctx.fillStyle = palette.outerVoid;
  ctx.fillRect(0, 0, tile * 0.45, height);
  ctx.fillRect(width - tile * 0.45, 0, tile * 0.45, height);

  drawCobbleColumn(
    ctx,
    tile * 0.45,
    tile * 0.5,
    tile * 0.55,
    height - tile * 1.0,
    palette,
    18,
    rng,
  );
  drawCobbleColumn(
    ctx,
    width - tile,
    tile * 0.5,
    tile * 0.55,
    height - tile * 1.0,
    palette,
    18,
    rng,
  );

  const westAo = ctx.createLinearGradient(tile, 0, tile + 10, 0);
  westAo.addColorStop(0, "rgba(10, 6, 8, 0.45)");
  westAo.addColorStop(1, "rgba(10, 6, 8, 0)");
  ctx.fillStyle = westAo;
  ctx.fillRect(tile, tile * 1.5, 10, height - tile * 2.5);

  const eastAo = ctx.createLinearGradient(width - tile, 0, width - tile - 10, 0);
  eastAo.addColorStop(0, "rgba(10, 6, 8, 0.45)");
  eastAo.addColorStop(1, "rgba(10, 6, 8, 0)");
  ctx.fillStyle = eastAo;
  ctx.fillRect(width - tile - 10, tile * 1.5, 10, height - tile * 2.5);

  ctx.fillStyle = palette.outerVoid;
  ctx.fillRect(0, height - tile * 0.42, width, tile * 0.42);
  // Subdue Chamber 4 Hollow south cutaway cap luminance so bottom HUD labels & Boss Name stay 100% high-contrast
  const southCapPalette: BiomePalette =
    desc.chamber === 4
      ? {
          ...palette,
          capLight: "#6B96BD",
          capMid: "#4E749E",
          capDark: "#2D4C7A",
        }
      : palette;
  drawCobbleRow(
    ctx,
    tile * 0.45,
    height - tile,
    width - tile * 0.9,
    tile * 0.58,
    southCapPalette,
    18,
    rng,
  );

  // 7. Non-Rectangular Room Cutouts (`voidBoxes`: true 2.5D walls, caps, bevels & floor AO!)
  drawNonRectVoidCutouts(ctx, desc, palette, rng);

  // 8. Interior 2.5D Stone/Timber/Skull/Obsidian Pillars + Bullet-Chipped Damage (`pillarDamage`)
  for (let i = 0; i < desc.pillars.length; i += 1) {
    const pillar = desc.pillars[i];
    if (!pillar) {
      continue;
    }
    const damageTier = desc.pillarDamage?.[i] ?? 0;
    drawPillarWithDamage(ctx, pillar, damageTier, tile, palette, rng);
  }

  // 9. Static Wall Sconce Brackets & Corner Brazier Bowls (skipping positions carved by voidBoxes!)
  const sconces: (readonly [number, number])[] = [
    [tile * 3.5, tile * 1.12],
    [width - tile * 3.5, tile * 1.12],
  ];
  if (desc.cols >= 26) {
    sconces.push([tile * 8.5, tile * 1.12], [width - tile * 8.5, tile * 1.12]);
  }
  for (const [sx, sy] of sconces) {
    if (!isPointInsideBoxes(sx, sy + 12, desc.voidBoxes)) {
      drawWallSconceBracket(ctx, sx, sy, palette);
    }
  }
  if (desc.kind !== "shop") {
    const swX = tile * 1.55;
    const seX = width - tile * 1.55;
    const bY = height - tile * 1.55;
    if (!isPointInsideBoxes(swX, bY, desc.voidBoxes)) {
      drawStandingBrazierBase(ctx, swX, bY, palette);
    }
    if (!isPointInsideBoxes(seX, bY, desc.voidBoxes)) {
      drawStandingBrazierBase(ctx, seX, bY, palette);
    }
  }

  // 10. Boss Room North Focal Setpiece: Ch.5 Forge Obsidian Parapet & Lava Chasm vs Ch.1-4 Elevator
  if (desc.chamber === 5 && desc.kind === "boss") {
    drawForgeDragunParapet(ctx, desc, rng);
  } else if (desc.hasElevator && desc.chamber < 5) {
    drawChamberElevator(ctx, centerX, tile * 1.5 + 68, desc.elevatorOpen);
  }

  // 11. Secret Wall cracks / blasted alcove
  if (desc.secretWall) {
    drawSecretWallMark(ctx, desc.secretWall, width, height, tile, palette);
  }

  // 12. Doors
  for (const door of desc.doors) {
    drawDoorway(ctx, door.dir, door.locked, door.isBossDoor, width, height, tile, palette);
  }
}

// ============================================================================
// Walkable Twilight Stone Breach Backdrop (ref-07, 960x560)
// ============================================================================

const BREACH_PALETTE: BiomePalette = {
  chamber: 2,
  outerVoid: "#06060C",
  capLight: "#8E96B2",
  capMid: "#666E88",
  capDark: "#40465C",
  capRecess: "#11121E",
  brickLight: "#4B526E",
  brickMid: "#343A52",
  brickDark: "#24283A",
  brickMortar: "#121420",
  floorA: "#1C1C2C",
  floorB: "#242438",
  floorC: "#161624",
  floorGrout: "#0E0E18",
  wearOchre: "#2D2A3C",
  wearOchreLight: "#3A364C",
  mossAccent: "#2A3E44",
  pitVoid: "#05060C",
  pitBrick: "#24283A",
  pitBrickDark: "#141624",
  pitCurb: "#3A4054",
  pitCurbHi: "#5A627C",
  rugMain: "#4C1A24",
  rugHi: "#642430",
  rugTrim: "#C49246",
  rugTrimDark: "#7E5824",
  bannerColors: ["#7C2232", "#3A4E82", "#8E6E3E"],
  torchAccent: "#FF9828",
  torchGlowRgb: {
    core: [255, 208, 108],
    mid: [255, 148, 36],
    outer: [214, 86, 18],
    peakAlpha: 0.36,
  },
  wallStyle: "slate",
};

/**
 * Renders the walkable twilight stone Breach hub courtyard (`ref-07`, `960x560`):
 * stone flagstones, warm flickering fireplace/torch alcoves, stone columns, central crimson rug
 * with blue-orb round table, sofas, Ox & Cadence stand pad, Ammonomicon lectern pad, and
 * north stone stairwell archway leading down into Chamber 1.
 */
export function drawWalkableBreachBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  const tile = 40;
  const rng = createSeededRng(0xbeac01);
  const cx = width * 0.5;

  // 1. Twilight outer void & stone flagstone floor
  ctx.fillStyle = BREACH_PALETTE.outerVoid;
  ctx.fillRect(0, 0, width, height);

  const floorLeft = tile;
  const floorTop = tile * 1.5;
  const floorRight = width - tile;
  const floorBottom = height - tile;
  ctx.fillStyle = BREACH_PALETTE.floorGrout;
  ctx.fillRect(floorLeft, floorTop, floorRight - floorLeft, floorBottom - floorTop);

  const cols = Math.floor(width / tile);
  const rows = Math.floor(height / tile);
  for (let r = 1; r < rows - 1; r += 1) {
    for (let c = 1; c < cols - 1; c += 1) {
      const tx = c * tile;
      const ty = r * tile;
      const roll = rng();
      ctx.fillStyle =
        roll < 0.52
          ? BREACH_PALETTE.floorA
          : roll < 0.82
            ? BREACH_PALETTE.floorB
            : BREACH_PALETTE.floorC;
      ctx.fillRect(tx + 1, ty + 1, tile - 2, tile - 2);
      ctx.fillStyle = "rgba(180, 196, 240, 0.04)";
      ctx.fillRect(tx + 2, ty + 2, tile - 4, 2);
      ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
      ctx.fillRect(tx + 2, ty + tile - 3, tile - 4, 2);
      if (rng() < 0.16) {
        ctx.strokeStyle = "rgba(8, 8, 16, 0.45)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(tx + 6 + rng() * 12, ty + 6 + rng() * 10);
        ctx.lineTo(tx + 18 + rng() * 14, ty + 20 + rng() * 12);
        ctx.stroke();
      }
    }
  }

  // 2. Northwest wooden loft planks & Ox & Cadence Stand pad (BREACH_UNLOCK_STAND_POS = 185, 145)
  const standX = BREACH_UNLOCK_STAND_POS.x;
  const standY = BREACH_UNLOCK_STAND_POS.y;
  ctx.fillStyle = "#2E1C10";
  ctx.fillRect(standX - 78, standY - 52, 156, 92);
  for (let py = standY - 50; py < standY + 38; py += 12) {
    ctx.fillStyle = (py / 12) % 2 === 0 ? "#462A16" : "#3B2212";
    ctx.fillRect(standX - 76, py, 152, 10);
    ctx.fillStyle = "#1E1008";
    ctx.fillRect(standX - 72, py + 3, 2, 2);
    ctx.fillRect(standX + 70, py + 3, 2, 2);
  }
  ctx.strokeStyle = "#6E4826";
  ctx.lineWidth = 2;
  ctx.strokeRect(standX - 78, standY - 52, 156, 92);
  drawDecorativeCrate(ctx, standX - 66, standY - 40, 22);
  drawDecorativeCrate(ctx, standX - 66, standY - 12, 22);
  drawDecorativeBarrel(ctx, standX + 54, standY - 26);
  // Subtle brass Hegemony pad border
  ctx.strokeStyle = "rgba(96, 232, 140, 0.42)";
  ctx.lineWidth = 2;
  ctx.strokeRect(standX - 28, standY - 22, 56, 44);

  // 3. Central Worn Crimson Rug + Glowing Blue-Orb Round Table + Sofas (ref-07!)
  const rugW = 344;
  const rugH = 228;
  const rugX = cx - rugW * 0.5;
  const rugY = 178;
  drawOrnateCarpet(ctx, rugX, rugY, rugW, rugH, BREACH_PALETTE, false);

  // Subtle floor pads beneath the 4 lounging Gungeoneer spots
  for (const spot of BREACH_CHAR_SPOTS) {
    ctx.save();
    ctx.fillStyle = "rgba(18, 22, 36, 0.55)";
    ctx.beginPath();
    ctx.ellipse(spot.x, spot.y + 10, 28, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(180, 192, 224, 0.24)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  // Blue Breach sofa (SW rug edge) & Purple armchair (SE rug edge, ref-07!)
  ctx.save();
  ctx.translate(cx - 108, 354);
  ctx.rotate(0.65);
  ctx.fillStyle = INK;
  ctx.fillRect(-34, -14, 68, 28);
  ctx.fillStyle = "#2234A8";
  ctx.fillRect(-32, -12, 64, 24);
  ctx.fillStyle = "#3A54D8";
  ctx.fillRect(-30, -10, 60, 8);
  ctx.restore();

  ctx.save();
  ctx.translate(cx + 108, 356);
  ctx.rotate(-0.62);
  ctx.fillStyle = INK;
  ctx.fillRect(-20, -16, 40, 32);
  ctx.fillStyle = "#5C1E58";
  ctx.fillRect(-18, -14, 36, 28);
  ctx.fillStyle = "#7D2C78";
  ctx.fillRect(-16, -12, 32, 9);
  ctx.restore();

  // Central round wooden table at BREACH_CENTER_TABLE_BOX (center = 480, 290)
  const tableX = cx;
  const tableY = 290;
  const tableR = 44;
  ctx.fillStyle = "rgba(6, 4, 12, 0.55)";
  ctx.beginPath();
  ctx.ellipse(tableX + 2, tableY + 8, tableR + 4, tableR * 0.84, 0, 0, Math.PI * 2);
  ctx.fill();

  // 4 chairs tucked around the round table
  const chairAngles = [-Math.PI * 0.78, -Math.PI * 0.22, Math.PI * 0.28, Math.PI * 0.72];
  for (const ang of chairAngles) {
    const chx = tableX + Math.cos(ang) * (tableR + 8);
    const chy = tableY + Math.sin(ang) * (tableR * 0.8 + 6);
    ctx.fillStyle = INK;
    ctx.fillRect(chx - 8, chy - 8, 16, 16);
    ctx.fillStyle = "#4A669C";
    ctx.fillRect(chx - 6, chy - 6, 12, 12);
    ctx.fillStyle = "#7898D0";
    ctx.fillRect(chx - 5, chy - 5, 10, 4);
  }

  // Round oak tabletop
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(tableX, tableY, tableR + 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#5E3F24";
  ctx.beginPath();
  ctx.arc(tableX, tableY, tableR, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#7A5432";
  ctx.beginPath();
  ctx.arc(tableX, tableY - 2, tableR - 5, 0, Math.PI * 2);
  ctx.fill();

  // Scattered notes/dice on table
  ctx.fillStyle = "#DCE4F0";
  ctx.fillRect(tableX - 24, tableY - 12, 12, 9);
  ctx.fillStyle = "#D4A438";
  ctx.fillRect(tableX + 14, tableY + 8, 10, 8);
  ctx.fillStyle = "#38C868";
  ctx.fillRect(tableX - 18, tableY + 12, 11, 7);

  // Iconic Glowing Cyan-Blue Breach Orb in table center (ref-07!)
  const orbGlow = ctx.createRadialGradient(tableX, tableY - 4, 4, tableX, tableY - 4, 68);
  orbGlow.addColorStop(0, "rgba(120, 238, 255, 0.78)");
  orbGlow.addColorStop(0.35, "rgba(42, 174, 255, 0.34)");
  orbGlow.addColorStop(1, "rgba(24, 90, 200, 0)");
  ctx.fillStyle = orbGlow;
  ctx.beginPath();
  ctx.arc(tableX, tableY - 4, 68, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#1862C8";
  ctx.beginPath();
  ctx.arc(tableX, tableY - 4, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#38C8FF";
  ctx.beginPath();
  ctx.arc(tableX, tableY - 5, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#E8FFFF";
  ctx.beginPath();
  ctx.arc(tableX - 3, tableY - 8, 5, 0, Math.PI * 2);
  ctx.fill();

  // 4. Ammonomicon Lectern stone dais opposite Ox & Cadence (interactive lectern sprite renders in entityRenderer.ts)
  const lectX = BREACH_ROOM_WIDTH - BREACH_UNLOCK_STAND_POS.x;
  const lectY = BREACH_UNLOCK_STAND_POS.y;
  ctx.fillStyle = "rgba(6, 4, 12, 0.42)";
  ctx.fillRect(lectX - 24, lectY - 16, 48, 38);
  ctx.fillStyle = "#3A3E52";
  ctx.fillRect(lectX - 22, lectY - 18, 44, 34);
  ctx.strokeStyle = "#8C94B2";
  ctx.lineWidth = 2;
  ctx.strokeRect(lectX - 21, lectY - 17, 42, 32);
  drawFloorCandleCluster(ctx, lectX - 28, lectY + 14);

  // 5. Perimeter 2.5D Twilight Stone Walls
  drawBrickFacade(ctx, tile * 0.5, tile * 0.5, width - tile, tile * 1.0, BREACH_PALETTE, rng);

  const northAo = ctx.createLinearGradient(0, tile * 1.5, 0, tile * 1.5 + 18);
  northAo.addColorStop(0, "rgba(8, 6, 14, 0.68)");
  northAo.addColorStop(1, "rgba(8, 6, 14, 0)");
  ctx.fillStyle = northAo;
  ctx.fillRect(tile, tile * 1.5, width - tile * 2, 18);

  drawCobbleRow(ctx, tile * 0.45, 2, width - tile * 0.9, tile * 0.5, BREACH_PALETTE, 18, rng);
  ctx.fillStyle = BREACH_PALETTE.outerVoid;
  ctx.fillRect(0, 0, tile * 0.45, height);
  ctx.fillRect(width - tile * 0.45, 0, tile * 0.45, height);
  drawCobbleColumn(
    ctx,
    tile * 0.45,
    tile * 0.5,
    tile * 0.55,
    height - tile * 1.0,
    BREACH_PALETTE,
    18,
    rng,
  );
  drawCobbleColumn(
    ctx,
    width - tile,
    tile * 0.5,
    tile * 0.55,
    height - tile * 1.0,
    BREACH_PALETTE,
    18,
    rng,
  );
  ctx.fillStyle = BREACH_PALETTE.outerVoid;
  ctx.fillRect(0, height - tile * 0.42, width, tile * 0.42);
  drawCobbleRow(
    ctx,
    tile * 0.45,
    height - tile,
    width - tile * 0.9,
    tile * 0.58,
    BREACH_PALETTE,
    18,
    rng,
  );

  // 6. Warm Flickering Fireplace Hearth Alcove on north-east wall
  const fireX = 736;
  const fireY = tile * 1.05;
  const hearthGlow = ctx.createRadialGradient(fireX, fireY + 26, 6, fireX, fireY + 34, 118);
  hearthGlow.addColorStop(0, "rgba(255, 168, 52, 0.44)");
  hearthGlow.addColorStop(0.5, "rgba(255, 108, 22, 0.16)");
  hearthGlow.addColorStop(1, "rgba(255, 92, 16, 0)");
  ctx.fillStyle = hearthGlow;
  ctx.beginPath();
  ctx.arc(fireX, fireY + 34, 118, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = INK;
  ctx.fillRect(fireX - 30, tile * 0.55, 60, tile * 0.98);
  ctx.fillStyle = "#484E64";
  ctx.fillRect(fireX - 28, tile * 0.58, 56, tile * 0.92);
  ctx.fillStyle = "#140A08";
  ctx.fillRect(fireX - 18, tile * 0.85, 36, tile * 0.65);
  // Hearth flames
  ctx.fillStyle = "#FF6A14";
  ctx.fillRect(fireX - 12, tile * 1.12, 24, 14);
  ctx.fillStyle = "#FFB830";
  ctx.fillRect(fireX - 8, tile * 1.06, 16, 16);
  ctx.fillStyle = "#FFF4A8";
  ctx.fillRect(fireX - 4, tile * 1.15, 8, 9);

  // 7. Flanking Stone Columns tucked clear of player & character stations
  drawPillarWithDamage(ctx, { col: 2, row: 7, w: 1, h: 2 }, 0, tile, BREACH_PALETTE, rng);
  drawPillarWithDamage(ctx, { col: 21, row: 7, w: 1, h: 2 }, 0, tile, BREACH_PALETTE, rng);

  // 8. North Stone Stairwell Archway into Chamber 1 (BREACH_KEEP_DOOR_POS = 480, 100)
  const archX = BREACH_KEEP_DOOR_POS.x;
  const archW = 108;
  const archH = 62;
  const ax = archX - archW * 0.5;
  const ay = 6;

  // Warm golden stairwell beckoning light onto floor below archway
  const stairGlow = ctx.createRadialGradient(archX, ay + archH + 14, 6, archX, ay + archH + 22, 86);
  stairGlow.addColorStop(0, "rgba(255, 212, 112, 0.36)");
  stairGlow.addColorStop(1, "rgba(255, 180, 64, 0)");
  ctx.fillStyle = stairGlow;
  ctx.beginPath();
  ctx.arc(archX, ay + archH + 22, 86, 0, Math.PI * 2);
  ctx.fill();

  // Carved stone arch jambs
  ctx.fillStyle = "#4E566E";
  ctx.fillRect(ax - 8, ay, archW + 16, archH);
  ctx.strokeStyle = "#C89A48";
  ctx.lineWidth = 2.5;
  ctx.strokeRect(ax - 7, ay + 1, archW + 14, archH - 2);

  // Dark descending stairwell steps
  ctx.fillStyle = "#0E0C14";
  ctx.fillRect(ax + 4, ay + 6, archW - 8, archH - 6);
  for (let s = 0; s < 4; s += 1) {
    const sy = ay + archH - 12 - s * 10;
    const inset = 6 + s * 4;
    ctx.fillStyle = s === 0 ? "#48403A" : s === 1 ? "#36302E" : s === 2 ? "#262226" : "#18161C";
    ctx.fillRect(ax + inset, sy, archW - inset * 2, 8);
    ctx.fillStyle = "rgba(255, 224, 150, 0.12)";
    ctx.fillRect(ax + inset, sy, archW - inset * 2, 2);
  }

  // Bullet-crest keystone at top of Keep archway
  ctx.fillStyle = INK;
  ctx.fillRect(archX - 14, ay - 1, 28, 16);
  ctx.fillStyle = "#D4A438";
  ctx.fillRect(archX - 12, ay + 1, 24, 12);
  ctx.fillStyle = "#FFF0A8";
  ctx.fillRect(archX - 8, ay + 3, 16, 4);

  // Warm torch alcoves flanking the stairwell archway
  const torchXs = [archX - 92, archX + 92];
  for (const tx of torchXs) {
    const tGlow = ctx.createRadialGradient(tx, tile * 1.15, 2, tx, tile * 1.15, 48);
    tGlow.addColorStop(0, "rgba(255, 178, 68, 0.45)");
    tGlow.addColorStop(1, "rgba(255, 120, 20, 0)");
    ctx.fillStyle = tGlow;
    ctx.beginPath();
    ctx.arc(tx, tile * 1.15, 48, 0, Math.PI * 2);
    ctx.fill();
    drawWallSconceBracket(ctx, tx, tile * 1.12, BREACH_PALETTE);
    ctx.fillStyle = "#FF8C24";
    ctx.fillRect(tx - 3, tile * 1.12 - 9, 6, 7);
    ctx.fillStyle = "#FFF5A8";
    ctx.fillRect(tx - 1.5, tile * 1.12 - 7, 3, 4);
  }

  // Corner supply crates & warm lanterns (ref-07 lower-left boxes)
  drawDecorativeCrate(ctx, tile + 12, height - tile * 2.5, 24);
  drawDecorativeCrate(ctx, tile + 42, height - tile * 2.2, 22);
  drawDecorativeCrate(ctx, tile + 16, height - tile * 1.75, 22);
  drawShopBrassLantern(ctx, tile + 72, height - tile * 1.65);
  drawShopBrassLantern(ctx, width - tile - 24, height - tile * 1.65);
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
