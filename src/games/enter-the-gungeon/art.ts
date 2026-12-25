import { Canvas, vec, type Graphic } from "excalibur";
import { createManagedSpriteSheet, type ManagedSpriteSheet } from "../../shared/spriteAssets.ts";
import { createCrispCanvas, traceRoundedRect } from "../../shared/ui.ts";
import {
  BOSSES_ASSET,
  GUNDEAD_ASSET,
  GUNGEONEERS_ASSET,
  GUNS_ASSET,
  PICKUPS_ASSET,
  PROPS_ASSET,
} from "./assets/assets.generated.ts";

export type GungeoneerArtKey = "marine" | "hunter" | "convict" | "pilot";
export type EnemyArtKey =
  | "bullet-kin"
  | "red-shotgun"
  | "blue-shotgun"
  | "bullet-bat"
  | "bookllet"
  | "blobulon"
  | "mini-blobulon"
  | "gun-nut"
  | "gun-cultist";
export type BossArtKey = "bullet-king" | "trigger-smiley" | "trigger-shades" | "gatling-gull";
export type PropArtKey =
  | "table-flat"
  | "table-flipped"
  | "chest-brown"
  | "chest-blue"
  | "chest-green"
  | "chest-red"
  | "chest-black"
  | "chest-open"
  | "barrel"
  | "bello";
export type GunArtKey =
  | "marine-sidearm"
  | "rusty-sidearm"
  | "budget-revolver"
  | "rogue-special"
  | "crossbow"
  | "sawed-off"
  | "ak-47"
  | "shotgun-full"
  | "laser-rifle"
  | "rpg-launcher"
  | "hexagun"
  | "scrambler";
export type PickupArtKey =
  "heart-full" | "heart-half" | "armor" | "blank" | "key" | "casing" | "ammo-box" | "master-round";
type ChamberNumber = 1 | 2 | 3;
type RoomKindArt = "entry" | "combat" | "chest" | "shop" | "boss";
type DoorDir = "north" | "south" | "east" | "west";

export interface RoomRenderDescriptor {
  readonly chamber: ChamberNumber;
  readonly kind: RoomKindArt;
  readonly cols: number;
  readonly rows: number;
  readonly tileSize: number;
  readonly pits: readonly {
    readonly col: number;
    readonly row: number;
    readonly w: number;
    readonly h: number;
  }[];
  readonly pillars: readonly {
    readonly col: number;
    readonly row: number;
    readonly w: number;
    readonly h: number;
  }[];
  readonly doors: readonly {
    readonly dir: DoorDir;
    readonly locked: boolean;
    readonly isBossDoor: boolean;
  }[];
  readonly hasTeleporter: boolean;
  readonly teleporterActive: boolean;
  readonly hasElevator: boolean;
  readonly elevatorOpen: boolean;
  readonly seed: number;
}

export type BulletArtKind =
  | "enemy-red"
  | "enemy-orange"
  | "enemy-magenta"
  | "enemy-large"
  | "player-brass"
  | "player-cyan"
  | "player-magenta"
  | "player-rocket"
  | "player-bolt";

export type ShellCasingArtKind = "brass" | "red" | "blue";

export type HudIconArtKind =
  "heart-full" | "heart-half" | "heart-empty" | "armor" | "blank" | "key" | "casing";

const INK = "#141010";
const MINI_BLOBULON_SCALE = 0.62;

const GUNGEONEER_FALLBACK_COLORS: Readonly<Record<GungeoneerArtKey, string>> = {
  marine: "#5A7A4A",
  hunter: "#A66F3E",
  convict: "#F06818",
  pilot: "#465878",
};

const ENEMY_FALLBACK_COLORS: Readonly<Record<EnemyArtKey, string>> = {
  "bullet-kin": "#E6AE2C",
  "red-shotgun": "#D83028",
  "blue-shotgun": "#2D6CD6",
  "bullet-bat": "#F4C236",
  bookllet: "#F2E4C2",
  blobulon: "#D82638",
  "mini-blobulon": "#E84858",
  "gun-nut": "#5A657A",
  "gun-cultist": "#7D2C76",
};

const BOSS_FALLBACK_COLORS: Readonly<Record<BossArtKey, string>> = {
  "bullet-king": "#E6AE2C",
  "trigger-smiley": "#F0B828",
  "trigger-shades": "#C89828",
  "gatling-gull": "#EEF2F8",
};

const PROP_FALLBACK_COLORS: Readonly<Record<PropArtKey, string>> = {
  "table-flat": "#9A5C30",
  "table-flipped": "#8C5028",
  "chest-brown": "#8F562C",
  "chest-blue": "#265BB8",
  "chest-green": "#248C4C",
  "chest-red": "#C4222B",
  "chest-black": "#241D32",
  "chest-open": "#6E4222",
  barrel: "#C42B26",
  bello: "#7D2432",
};

const GUN_FALLBACK_COLORS: Readonly<Record<GunArtKey, string>> = {
  "marine-sidearm": "#5A7254",
  "rusty-sidearm": "#8F6044",
  "budget-revolver": "#CBD4E0",
  "rogue-special": "#BAC6D8",
  crossbow: "#9A5C30",
  "sawed-off": "#647082",
  "ak-47": "#A65E2A",
  "shotgun-full": "#5A6678",
  "laser-rifle": "#EDF2FA",
  "rpg-launcher": "#526B40",
  hexagun: "#7D2EA0",
  scrambler: "#22A89C",
};

const PICKUP_FALLBACK_COLORS: Readonly<Record<PickupArtKey, string>> = {
  "heart-full": "#E82C2A",
  "heart-half": "#E82C2A",
  armor: "#5DA8FF",
  blank: "#2BB8FF",
  key: "#CBD5E1",
  casing: "#F0B41C",
  "ammo-box": "#369E44",
  "master-round": "#F2B828",
};

function createSolidSilhouetteCanvas(
  width: number,
  height: number,
  fill: string,
  outline: string,
  rounded: number,
): Canvas {
  return createCrispCanvas({
    width,
    height,
    draw(ctx) {
      const pad = 3;
      traceRoundedRect(ctx, pad, pad, width - pad * 2, height - pad * 2, rounded);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = outline;
      ctx.stroke();
    },
  });
}

function createHitFlashCanvas(width: number, height: number, rounded: number): Canvas {
  return createCrispCanvas({
    width,
    height,
    draw(ctx) {
      const pad = 4;
      traceRoundedRect(ctx, pad, pad, width - pad * 2, height - pad * 2, rounded);
      ctx.fillStyle = "#FFFFFF";
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#FFE8A0";
      ctx.stroke();
    },
  });
}

export class GungeonSpriteAtlas {
  private readonly gungeoneers: ManagedSpriteSheet;
  private readonly gundead: ManagedSpriteSheet;
  private readonly bosses: ManagedSpriteSheet;
  private readonly props: ManagedSpriteSheet;
  private readonly guns: ManagedSpriteSheet;
  private readonly pickups: ManagedSpriteSheet;
  private readonly allSheets: readonly ManagedSpriteSheet[];
  private readonly fallbackCache = new Map<string, Canvas>();

  constructor() {
    this.gungeoneers = createManagedSpriteSheet(GUNGEONEERS_ASSET);
    this.gundead = createManagedSpriteSheet(GUNDEAD_ASSET);
    this.bosses = createManagedSpriteSheet(BOSSES_ASSET);
    this.props = createManagedSpriteSheet(PROPS_ASSET);
    this.guns = createManagedSpriteSheet(GUNS_ASSET);
    this.pickups = createManagedSpriteSheet(PICKUPS_ASSET);
    this.allSheets = [
      this.gungeoneers,
      this.gundead,
      this.bosses,
      this.props,
      this.guns,
      this.pickups,
    ];
  }

  ensureLoaded(): Promise<void> {
    return Promise.all(this.allSheets.map((sheet) => sheet.ensureLoaded())).then(() => undefined);
  }

  isAllLoaded(): boolean {
    return this.allSheets.every((sheet) => sheet.isLoaded());
  }

  onAnyLoaded(cb: () => void): () => void {
    const unsubs = this.allSheets.map((sheet) => sheet.onLoaded(cb));
    return () => {
      for (const unsub of unsubs) {
        unsub();
      }
    };
  }

  getGungeoneerGraphic(
    id: GungeoneerArtKey,
    running: boolean,
    elapsedSec: number,
    flashWhite = false,
  ): Graphic {
    if (flashWhite) {
      return this.getCachedFallback("flash:char", () => createHitFlashCanvas(36, 42, 10));
    }
    const animName = running ? `${id}-run` : `${id}-idle`;
    const sprite = this.gungeoneers.getAnimationSprite(animName, elapsedSec);
    if (sprite) {
      return sprite;
    }
    return this.getCachedFallback(`gungeoneer:${id}`, () =>
      createSolidSilhouetteCanvas(36, 42, GUNGEONEER_FALLBACK_COLORS[id], INK, 10),
    );
  }

  getEnemyGraphic(id: EnemyArtKey, elapsedSec: number, flashWhite = false): Graphic {
    const isMini = id === "mini-blobulon";
    if (flashWhite) {
      return isMini
        ? this.getCachedFallback("flash:mini", () => createHitFlashCanvas(22, 26, 8))
        : this.getCachedFallback("flash:enemy", () => createHitFlashCanvas(36, 42, 10));
    }
    const animName = isMini ? "blobulon" : id;
    const sprite = this.gundead.getAnimationSprite(animName, elapsedSec);
    if (sprite) {
      if (isMini) {
        sprite.scale = vec(
          sprite.scale.x * MINI_BLOBULON_SCALE,
          sprite.scale.y * MINI_BLOBULON_SCALE,
        );
      }
      return sprite;
    }
    const w = isMini ? 22 : 36;
    const h = isMini ? 26 : 42;
    return this.getCachedFallback(`enemy:${id}`, () =>
      createSolidSilhouetteCanvas(w, h, ENEMY_FALLBACK_COLORS[id], INK, 10),
    );
  }

  getBossGraphic(id: BossArtKey, flashWhite = false): Graphic {
    if (flashWhite) {
      return this.getCachedFallback("flash:boss", () => createHitFlashCanvas(80, 84, 18));
    }
    const sprite = this.bosses.getFrameSpriteByName(id);
    if (sprite) {
      return sprite;
    }
    return this.getCachedFallback(`boss:${id}`, () =>
      createSolidSilhouetteCanvas(80, 84, BOSS_FALLBACK_COLORS[id], INK, 16),
    );
  }

  getPropGraphic(id: PropArtKey): Graphic {
    const sprite = this.props.getFrameSpriteByName(id);
    if (sprite) {
      return sprite;
    }
    return this.getCachedFallback(`prop:${id}`, () =>
      createSolidSilhouetteCanvas(44, 36, PROP_FALLBACK_COLORS[id], INK, 6),
    );
  }

  getGunGraphic(id: GunArtKey): Graphic {
    const sprite = this.guns.getFrameSpriteByName(id);
    if (sprite) {
      return sprite;
    }
    return this.getCachedFallback(`gun:${id}`, () =>
      createSolidSilhouetteCanvas(36, 20, GUN_FALLBACK_COLORS[id], INK, 4),
    );
  }

  getPickupGraphic(id: PickupArtKey): Graphic {
    const sprite = this.pickups.getFrameSpriteByName(id);
    if (sprite) {
      return sprite;
    }
    return this.getCachedFallback(`pickup:${id}`, () =>
      createSolidSilhouetteCanvas(24, 24, PICKUP_FALLBACK_COLORS[id], INK, 6),
    );
  }

  dispose(): void {
    for (const sheet of this.allSheets) {
      sheet.dispose();
    }
    this.fallbackCache.clear();
  }

  private getCachedFallback(key: string, factory: () => Canvas): Canvas {
    let cached = this.fallbackCache.get(key);
    if (!cached) {
      cached = factory();
      this.fallbackCache.set(key, cached);
    }
    return cached;
  }
}

// ============================================================================
// Procedural Chamber Room Renderer (3/4 Perspective Dungeon Floors & Walls)
// ============================================================================

interface ChamberPalette {
  readonly outerVoid: string;
  readonly wallCap: string;
  readonly wallBevel: string;
  readonly brickLight: string;
  readonly brickDark: string;
  readonly brickMortar: string;
  readonly floorA: string;
  readonly floorB: string;
  readonly floorC: string;
  readonly floorGrout: string;
  readonly pitVoid: string;
  readonly pitBrick: string;
  readonly pitCurb: string;
  readonly pitCurbHighlight: string;
  readonly torchGlow: string;
  readonly torchCore: string;
  readonly rugMain: string;
  readonly rugTrim: string;
}

const CHAMBER_PALETTES: Readonly<Record<ChamberNumber, ChamberPalette>> = {
  1: {
    outerVoid: "#090808",
    wallCap: "#201E1B",
    wallBevel: "#C8A878",
    brickLight: "#9E6334",
    brickDark: "#724020",
    brickMortar: "#2B1910",
    floorA: "#2C221E",
    floorB: "#3A2C25",
    floorC: "#251C18",
    floorGrout: "#191310",
    pitVoid: "#0C0708",
    pitBrick: "#4E2019",
    pitCurb: "#6B2920",
    pitCurbHighlight: "#9E4030",
    torchGlow: "rgba(255, 140, 36, 0.30)",
    torchCore: "#FFB84A",
    rugMain: "#7C1E26",
    rugTrim: "#D8A842",
  },
  2: {
    outerVoid: "#080A0F",
    wallCap: "#141922",
    wallBevel: "#7A889E",
    brickLight: "#465368",
    brickDark: "#303A4A",
    brickMortar: "#161C26",
    floorA: "#1E2634",
    floorB: "#263142",
    floorC: "#18202C",
    floorGrout: "#101520",
    pitVoid: "#070A12",
    pitBrick: "#1E2838",
    pitCurb: "#2A3548",
    pitCurbHighlight: "#4D5F7D",
    torchGlow: "rgba(60, 228, 255, 0.28)",
    torchCore: "#7EF2FF",
    rugMain: "#6B2030",
    rugTrim: "#C89B42",
  },
  3: {
    outerVoid: "#0A0707",
    wallCap: "#1C1414",
    wallBevel: "#8A6B5C",
    brickLight: "#5C362C",
    brickDark: "#3D221D",
    brickMortar: "#1B0F0E",
    floorA: "#251D1E",
    floorB: "#332524",
    floorC: "#1D1617",
    floorGrout: "#130E0F",
    pitVoid: "#1A0805",
    pitBrick: "#42160F",
    pitCurb: "#5A1E14",
    pitCurbHighlight: "#A83A1E",
    torchGlow: "rgba(255, 82, 27, 0.34)",
    torchCore: "#FFB82E",
    rugMain: "#521C22",
    rugTrim: "#D88E30",
  },
};

function createSeededRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawBrickFacade(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  palette: ChamberPalette,
): void {
  ctx.fillStyle = palette.brickMortar;
  ctx.fillRect(x, y, w, h);

  const brickRows = Math.max(2, Math.round(h / 12));
  const rowH = h / brickRows;
  const brickW = 22;

  for (let r = 0; r < brickRows; r += 1) {
    const by = y + r * rowH;
    const offset = r % 2 === 0 ? 0 : brickW * 0.5;
    for (let bx = x - offset; bx < x + w; bx += brickW) {
      const rx = Math.max(x + 1, bx + 1);
      const rw = Math.min(x + w - 1, bx + brickW - 1) - rx;
      if (rw <= 1) continue;
      const shadeIdx = (Math.floor(bx / brickW) + r * 3) & 3;
      ctx.fillStyle = shadeIdx === 0 || shadeIdx === 2 ? palette.brickLight : palette.brickDark;
      ctx.fillRect(rx, by + 1, rw, Math.max(2, rowH - 2));
      ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
      ctx.fillRect(rx, by + 1, rw, 2);
    }
  }
}

function drawTorchPool(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  palette: ChamberPalette,
  chamber: ChamberNumber,
): void {
  const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, radius);
  grad.addColorStop(0, palette.torchGlow);
  grad.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();

  if (chamber === 3) {
    // Glowing lava grate in The Forge
    ctx.fillStyle = "#2A1816";
    ctx.fillRect(cx - 10, cy - 6, 20, 12);
    ctx.fillStyle = "#FF521B";
    ctx.fillRect(cx - 8, cy - 4, 16, 8);
    ctx.fillStyle = palette.torchCore;
    ctx.fillRect(cx - 5, cy - 2, 10, 4);
    ctx.fillStyle = "#2A1816";
    ctx.fillRect(cx - 3, cy - 5, 2, 10);
    ctx.fillRect(cx + 2, cy - 5, 2, 10);
  } else {
    // Wall torch / cyan brazier sconce
    ctx.fillStyle = "#2A2424";
    ctx.fillRect(cx - 4, cy - 1, 8, 10);
    ctx.fillStyle = chamber === 2 ? "#3CE4FF" : "#FF741C";
    ctx.beginPath();
    ctx.arc(cx, cy - 4, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = palette.torchCore;
    ctx.beginPath();
    ctx.arc(cx, cy - 4, 3, 0, Math.PI * 2);
    ctx.fill();
  }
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
  ctx.fillStyle = chamber === 2 ? "#253246" : "#3E2E24";
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = chamber === 2 ? "#6E829E" : "#B88A4C";
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.84, 0, Math.PI * 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(0, 0, 0, 0.45)";
  ctx.stroke();

  // 6 bullet chambers around the cylinder
  for (let i = 0; i < 6; i += 1) {
    const angle = (i * Math.PI) / 3 - Math.PI / 6;
    const hx = cx + Math.cos(angle) * radius * 0.52;
    const hy = cy + Math.sin(angle) * radius * 0.52;
    ctx.beginPath();
    ctx.arc(hx, hy, radius * 0.19, 0, Math.PI * 2);
    ctx.fillStyle = "#161214";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = chamber === 2 ? "#7C92B0" : "#C89B54";
    ctx.stroke();
  }

  // Center spindle hub
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.14, 0, Math.PI * 2);
  ctx.fillStyle = chamber === 2 ? "#7C92B0" : "#D4A64A";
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
  ctx.beginPath();
  ctx.arc(cx, cy, 24, 0, Math.PI * 2);
  ctx.fillStyle = "#1B202C";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = active ? "#46E8FF" : "#566074";
  ctx.stroke();

  if (active) {
    const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 26);
    glow.addColorStop(0, "rgba(70, 232, 255, 0.45)");
    glow.addColorStop(1, "rgba(70, 232, 255, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, 26, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, 13, 0, Math.PI * 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = active ? "#B8FAFF" : "#444C5C";
  ctx.stroke();

  // Arcane crosshair glyph
  ctx.strokeStyle = active ? "#5CE8FF" : "#4A5262";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 18, cy);
  ctx.lineTo(cx + 18, cy);
  ctx.moveTo(cx, cy - 18);
  ctx.lineTo(cx, cy + 18);
  ctx.stroke();
  ctx.restore();
}

function drawChamberElevator(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  open: boolean,
): void {
  ctx.save();
  const w = 96;
  const h = 68;
  const x = cx - w / 2;
  const y = cy - h / 2;

  // Heavy Iron Shaft Casing
  traceRoundedRect(ctx, x, y, w, h, 8);
  ctx.fillStyle = "#2A303B";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#8C98AA";
  ctx.stroke();

  // Inner shaft
  ctx.fillStyle = open ? "#0C1816" : "#181C24";
  ctx.fillRect(x + 10, y + 10, w - 20, h - 20);

  if (open) {
    const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, 52);
    glow.addColorStop(0, "rgba(92, 255, 178, 0.42)");
    glow.addColorStop(1, "rgba(92, 255, 178, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(x - 16, y - 16, w + 32, h + 32);

    // Inviting brass descend chevrons
    ctx.strokeStyle = "#FFE26A";
    ctx.lineWidth = 3;
    for (let i = 0; i < 2; i += 1) {
      const cyOff = cy - 6 + i * 12;
      ctx.beginPath();
      ctx.moveTo(cx - 14, cyOff - 4);
      ctx.lineTo(cx, cyOff + 6);
      ctx.lineTo(cx + 14, cyOff - 4);
      ctx.stroke();
    }
  } else {
    // Closed riveted iron elevator doors
    ctx.strokeStyle = "#4A5568";
    ctx.lineWidth = 3;
    for (let bx = x + 18; bx < x + w - 12; bx += 14) {
      ctx.beginPath();
      ctx.moveTo(bx, y + 10);
      ctx.lineTo(bx, y + h - 10);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawDoorway(
  ctx: CanvasRenderingContext2D,
  dir: DoorDir,
  locked: boolean,
  isBossDoor: boolean,
  width: number,
  height: number,
  tile: number,
  palette: ChamberPalette,
): void {
  const doorSpan = tile * 2.5;
  const cx = width / 2;
  const cy = height / 2;

  ctx.save();
  let x: number;
  let y: number;
  let w: number;
  let h: number;

  if (dir === "north") {
    x = cx - doorSpan / 2;
    y = 4;
    w = doorSpan;
    h = tile * 1.45;
  } else if (dir === "south") {
    x = cx - doorSpan / 2;
    y = height - tile;
    w = doorSpan;
    h = tile;
  } else if (dir === "west") {
    x = 0;
    y = cy - doorSpan / 2;
    w = tile;
    h = doorSpan;
  } else {
    x = width - tile;
    y = cy - doorSpan / 2;
    w = tile;
    h = doorSpan;
  }

  // Stone Arch Frame
  ctx.fillStyle = isBossDoor ? "#5E1E24" : "#3E3836";
  ctx.fillRect(x - 6, y - 4, w + 12, h + 8);
  ctx.strokeStyle = isBossDoor ? "#E8B838" : palette.wallBevel;
  ctx.lineWidth = 3;
  ctx.strokeRect(x - 5, y - 3, w + 10, h + 6);

  if (locked) {
    // Heavy Blast Gate Bars
    ctx.fillStyle = "#1D222C";
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "#6E7B90";
    if (dir === "north" || dir === "south") {
      for (let bx = x + 10; bx < x + w - 6; bx += 14) {
        ctx.fillRect(bx, y + 2, 6, h - 4);
      }
      ctx.fillStyle = "#485262";
      ctx.fillRect(x, y + h * 0.42, w, 8);
    } else {
      for (let by = y + 10; by < y + h - 6; by += 14) {
        ctx.fillRect(x + 2, by, w - 4, 6);
      }
      ctx.fillStyle = "#485262";
      ctx.fillRect(x + w * 0.42, y, 8, h);
    }
    // Red Locked Seal Indicator
    ctx.fillStyle = "#FF2B38";
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.stroke();
  } else {
    // Open Passage Floor + Soft Invite Glow
    ctx.fillStyle = palette.floorB;
    ctx.fillRect(x, y, w, h);
    const glow = ctx.createRadialGradient(
      x + w / 2,
      y + h / 2,
      4,
      x + w / 2,
      y + h / 2,
      doorSpan * 0.65,
    );
    glow.addColorStop(0, isBossDoor ? "rgba(255, 62, 54, 0.34)" : "rgba(255, 224, 148, 0.24)");
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(x, y, w, h);
  }

  // Boss Skull Emblem on Boss Door Frame
  if (isBossDoor) {
    const sx = x + w / 2;
    const sy = dir === "north" ? y + 14 : dir === "south" ? y + h - 14 : y + h / 2;
    ctx.fillStyle = "#F4EFE4";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(sx, sy, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#D8242C";
    ctx.fillRect(sx - 5, sy - 2, 3, 3);
    ctx.fillRect(sx + 2, sy - 2, 3, 3);
    ctx.fillStyle = INK;
    ctx.fillRect(sx - 3, sy + 4, 6, 2);
  }

  ctx.restore();
}

export function drawRoomCanvas(ctx: CanvasRenderingContext2D, desc: RoomRenderDescriptor): void {
  const tile = desc.tileSize;
  const width = desc.cols * tile;
  const height = desc.rows * tile;
  const palette = CHAMBER_PALETTES[desc.chamber];
  const rng = createSeededRng(desc.seed);

  // 1. Deep Void Backdrop
  ctx.fillStyle = palette.outerVoid;
  ctx.fillRect(0, 0, width, height);

  // 2. Interior Floor Flagstones (cols 1..cols-2, rows 1..rows-2)
  const floorLeft = tile;
  const floorTop = tile * 1.5;
  const floorRight = width - tile;
  const floorBottom = height - tile;

  ctx.fillStyle = palette.floorGrout;
  ctx.fillRect(floorLeft, floorTop, floorRight - floorLeft, floorBottom - floorTop);

  for (let r = 1; r < desc.rows - 1; r += 1) {
    for (let c = 1; c < desc.cols - 1; c += 1) {
      const tx = c * tile;
      const ty = r * tile;
      const roll = rng();
      ctx.fillStyle = roll < 0.5 ? palette.floorA : roll < 0.82 ? palette.floorB : palette.floorC;
      ctx.fillRect(tx + 1, ty + 1, tile - 2, tile - 2);

      // Subtle top-left bevel & worn cracks
      ctx.fillStyle = "rgba(255, 255, 255, 0.035)";
      ctx.fillRect(tx + 2, ty + 2, tile - 4, 3);
      if (rng() < 0.16) {
        ctx.strokeStyle = "rgba(0, 0, 0, 0.32)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(tx + 8 + rng() * 14, ty + 6 + rng() * 12);
        ctx.lineTo(tx + 16 + rng() * 16, ty + 18 + rng() * 14);
        ctx.stroke();
      }
    }
  }

  // 3. Room-Kind Floor Setpieces
  const centerX = width / 2;
  const centerY = height / 2 + tile * 0.25;

  if (desc.kind === "entry") {
    drawRevolverCylinderInlay(ctx, centerX, centerY, tile * 2.1, desc.chamber);
  } else if (desc.kind === "chest") {
    // Ornate Carpet Runner & Raised Stone Chest Dais (Ref 06)
    const rugW = tile * 4.5;
    const rugH = height - tile * 3.8;
    ctx.fillStyle = palette.rugMain;
    ctx.fillRect(centerX - rugW / 2, tile * 2.2, rugW, rugH);
    ctx.strokeStyle = palette.rugTrim;
    ctx.lineWidth = 3;
    ctx.strokeRect(centerX - rugW / 2 + 6, tile * 2.2 + 6, rugW - 12, rugH - 12);

    const daisW = tile * 3.4;
    const daisH = tile * 2.4;
    ctx.fillStyle = "#141216";
    ctx.fillRect(centerX - daisW / 2 + 4, centerY - daisH / 2 + 8, daisW, daisH);
    ctx.fillStyle = "#484C5A";
    ctx.fillRect(centerX - daisW / 2, centerY - daisH / 2, daisW, daisH);
    ctx.strokeStyle = palette.wallBevel;
    ctx.lineWidth = 3;
    ctx.strokeRect(centerX - daisW / 2 + 2, centerY - daisH / 2 + 2, daisW - 4, daisH - 4);
  } else if (desc.kind === "shop") {
    // Bello's Cozy Shop Rug & Timber Counter
    const shopW = tile * 10;
    const shopH = tile * 4.2;
    ctx.fillStyle = palette.rugMain;
    ctx.fillRect(centerX - shopW / 2, centerY - tile * 0.5, shopW, shopH);
    ctx.strokeStyle = palette.rugTrim;
    ctx.lineWidth = 3;
    ctx.strokeRect(centerX - shopW / 2 + 6, centerY - tile * 0.5 + 6, shopW - 12, shopH - 12);

    // Timber Shopkeeper Counter behind Bello
    const counterW = tile * 6.5;
    const counterH = tile * 0.9;
    const counterX = centerX - counterW / 2;
    const counterY = tile * 3.2;
    ctx.fillStyle = "#4E2B16";
    ctx.fillRect(counterX, counterY + counterH - 6, counterW, 12);
    ctx.fillStyle = "#8C5028";
    ctx.fillRect(counterX, counterY, counterW, counterH);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.strokeRect(counterX, counterY, counterW, counterH);
  } else if (desc.kind === "boss") {
    // Grand Boss Arena Floor Sigil
    ctx.save();
    ctx.beginPath();
    ctx.arc(centerX, centerY, tile * 3.4, 0, Math.PI * 2);
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(216, 168, 66, 0.30)";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(centerX, centerY, tile * 2.1, 0, Math.PI * 2);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "rgba(216, 48, 42, 0.35)";
    ctx.stroke();
    ctx.restore();
  }

  // 4. Teleporter Pad (near upper-left corner, safely clear of corner barrels & pillars)
  if (desc.hasTeleporter) {
    const tpX = desc.kind === "entry" ? centerX : tile * 2.3;
    const tpY = desc.kind === "entry" ? centerY : tile * 2.4;
    drawTeleporterPad(ctx, tpX, tpY, desc.teleporterActive);
  }

  // 5. Pits (Abyssal void + 3/4 north brick depth + raised curb)
  for (const pit of desc.pits) {
    const px = pit.col * tile;
    const py = pit.row * tile;
    const pw = pit.w * tile;
    const ph = pit.h * tile;

    // Outer raised brick curb
    ctx.fillStyle = palette.pitCurb;
    ctx.fillRect(px - 4, py - 4, pw + 8, ph + 8);
    ctx.strokeStyle = palette.pitCurbHighlight;
    ctx.lineWidth = 2;
    ctx.strokeRect(px - 3, py - 3, pw + 6, ph + 6);

    // Deep void interior
    ctx.fillStyle = palette.pitVoid;
    ctx.fillRect(px, py, pw, ph);

    // 3/4 north interior masonry drop wall
    const dropH = Math.min(ph * 0.45, tile * 0.65);
    ctx.fillStyle = palette.pitBrick;
    ctx.fillRect(px, py, pw, dropH);
    ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
    ctx.fillRect(px, py + dropH - 6, pw, 6);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.strokeRect(px, py, pw, ph);
  }

  // 6. Perimeter 3/4 Walls
  // Top Wall Cap + Highlight Bevel + South Brick Facade (1.5x tile)
  ctx.fillStyle = palette.wallCap;
  ctx.fillRect(0, 0, width, tile * 0.55);
  ctx.fillStyle = palette.wallBevel;
  ctx.fillRect(tile - 4, tile * 0.48, width - tile * 2 + 8, 5);
  drawBrickFacade(ctx, tile, tile * 0.55, width - tile * 2, tile * 0.95, palette);
  // Soft shadow cast by north wall onto floor
  ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
  ctx.fillRect(tile, tile * 1.5, width - tile * 2, 10);

  // Left, Right & Bottom Perimeter Caps
  ctx.fillStyle = palette.wallCap;
  ctx.fillRect(0, 0, tile, height);
  ctx.fillRect(width - tile, 0, tile, height);
  ctx.fillRect(0, height - tile, width, tile);

  // Crisp Inner Bevel Rim around Left / Right / South walls
  ctx.strokeStyle = palette.wallBevel;
  ctx.lineWidth = 4;
  ctx.strokeRect(tile - 2, tile * 0.5, width - tile * 2 + 4, height - tile * 1.5 + 2);

  // 7. Interior 3/4 Pillars (Ref 02 style: dark cap + bright stone rim + brick facade)
  for (const pillar of desc.pillars) {
    const px = pillar.col * tile;
    const py = pillar.row * tile;
    const pw = pillar.w * tile;
    const ph = pillar.h * tile;
    const facadeH = Math.min(ph * 0.45, tile * 0.85);
    const capH = ph - facadeH;

    // Cast ground shadow
    ctx.fillStyle = "rgba(0, 0, 0, 0.40)";
    ctx.fillRect(px + 4, py + ph, pw, 10);

    // Top dark cap + highlight rim
    ctx.fillStyle = palette.wallCap;
    ctx.fillRect(px, py, pw, capH);
    ctx.strokeStyle = palette.wallBevel;
    ctx.lineWidth = 3;
    ctx.strokeRect(px + 1.5, py + 1.5, pw - 3, capH - 3);

    // Brick south facade
    drawBrickFacade(ctx, px, py + capH, pw, facadeH, palette);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(px, py, pw, ph);
  }

  // 8. Wall Torches / Braziers / Forge Lava Grates
  const torchXs = [tile * 3.5, width - tile * 3.5];
  for (const tx of torchXs) {
    drawTorchPool(ctx, tx, tile * 1.15, tile * 2.4, palette, desc.chamber);
  }
  if (desc.cols >= 20) {
    drawTorchPool(ctx, tile * 1.35, height - tile * 2.5, tile * 2.1, palette, desc.chamber);
    drawTorchPool(ctx, width - tile * 1.35, height - tile * 2.5, tile * 2.1, palette, desc.chamber);
  }

  // 9. Chamber Elevator (Boss Room after boss defeat)
  if (desc.hasElevator) {
    drawChamberElevator(ctx, centerX, tile * 2.75, desc.elevatorOpen);
  }

  // 10. Doors (Open, Locked Blast Gate, or Boss Skull Door)
  for (const door of desc.doors) {
    drawDoorway(ctx, door.dir, door.locked, door.isBossDoor, width, height, tile, palette);
  }
}

// ============================================================================
// Cached Procedural Projectile, Shell Casing & HUD Icon Canvases
// ============================================================================

const bulletCache = new Map<BulletArtKind, Canvas>();
const casingCache = new Map<ShellCasingArtKind, Canvas>();
const hudIconCache = new Map<HudIconArtKind, Canvas>();

export function createBulletGraphic(kind: BulletArtKind): Canvas {
  const existing = bulletCache.get(kind);
  if (existing) {
    return existing;
  }

  let canvas: Canvas;
  if (
    kind === "enemy-red" ||
    kind === "enemy-orange" ||
    kind === "enemy-magenta" ||
    kind === "enemy-large"
  ) {
    const size = kind === "enemy-large" ? 26 : 16;
    const outerColor =
      kind === "enemy-orange" ? "#FF8800" : kind === "enemy-magenta" ? "#FF38D4" : "#FF1E2D";
    const glowColor =
      kind === "enemy-orange"
        ? "rgba(255, 136, 0, 0.45)"
        : kind === "enemy-magenta"
          ? "rgba(255, 56, 212, 0.45)"
          : "rgba(255, 30, 45, 0.48)";
    canvas = createCrispCanvas({
      width: size,
      height: size,
      draw(ctx) {
        const c = size / 2;
        const r = size / 2 - 1.5;
        ctx.fillStyle = glowColor;
        ctx.beginPath();
        ctx.arc(c, c, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = outerColor;
        ctx.beginPath();
        ctx.arc(c, c, r * 0.84, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = INK;
        ctx.stroke();

        // Iconic pure white glowing core
        ctx.fillStyle = "#FFFFFF";
        ctx.beginPath();
        ctx.arc(c, c, r * 0.48, 0, Math.PI * 2);
        ctx.fill();
      },
    });
  } else if (kind === "player-rocket") {
    canvas = createCrispCanvas({
      width: 24,
      height: 14,
      draw(ctx) {
        // Exhaust flame
        ctx.fillStyle = "#FF841C";
        ctx.beginPath();
        ctx.moveTo(6, 3);
        ctx.lineTo(1, 7);
        ctx.lineTo(6, 11);
        ctx.closePath();
        ctx.fill();
        // Rocket body
        traceRoundedRect(ctx, 5, 3, 12, 8, 2);
        ctx.fillStyle = "#627452";
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = INK;
        ctx.stroke();
        // Red warhead nose
        ctx.fillStyle = "#E83028";
        ctx.beginPath();
        ctx.moveTo(16, 2);
        ctx.lineTo(23, 7);
        ctx.lineTo(16, 12);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      },
    });
  } else if (kind === "player-bolt") {
    canvas = createCrispCanvas({
      width: 22,
      height: 10,
      draw(ctx) {
        ctx.fillStyle = "#DCE6F4";
        ctx.fillRect(2, 3.5, 14, 3);
        ctx.fillStyle = "#FFE254";
        ctx.beginPath();
        ctx.moveTo(14, 1);
        ctx.lineTo(21, 5);
        ctx.lineTo(14, 9);
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = 1.3;
        ctx.strokeStyle = INK;
        ctx.stroke();
      },
    });
  } else {
    const outer =
      kind === "player-cyan" ? "#3CE8FF" : kind === "player-magenta" ? "#E84AFF" : "#FFAE1A";
    const core =
      kind === "player-cyan" ? "#E4FDFF" : kind === "player-magenta" ? "#FFE0FF" : "#FFF6B8";
    canvas = createCrispCanvas({
      width: 16,
      height: 10,
      draw(ctx) {
        traceRoundedRect(ctx, 1.5, 1.5, 13, 7, 3.5);
        ctx.fillStyle = outer;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = INK;
        ctx.stroke();
        traceRoundedRect(ctx, 4.5, 3, 7, 4, 2);
        ctx.fillStyle = core;
        ctx.fill();
      },
    });
  }

  bulletCache.set(kind, canvas);
  return canvas;
}

export function createShellCasingGraphic(kind: ShellCasingArtKind): Canvas {
  const existing = casingCache.get(kind);
  if (existing) {
    return existing;
  }

  const body = kind === "red" ? "#D83028" : kind === "blue" ? "#2E6ED6" : "#E8B42A";
  const canvas = createCrispCanvas({
    width: 8,
    height: 5,
    draw(ctx) {
      ctx.fillStyle = body;
      ctx.fillRect(0.5, 0.5, 7, 4);
      ctx.fillStyle = "#FFE678";
      ctx.fillRect(0.5, 0.5, 2.5, 4);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1;
      ctx.strokeRect(0.5, 0.5, 7, 4);
    },
  });

  casingCache.set(kind, canvas);
  return canvas;
}

export function createHudIconCanvas(icon: HudIconArtKind): Canvas {
  const existing = hudIconCache.get(icon);
  if (existing) {
    return existing;
  }

  const canvas = createCrispCanvas({
    width: 24,
    height: 24,
    draw(ctx) {
      ctx.lineJoin = "round";
      ctx.lineCap = "round";

      if (icon === "heart-full" || icon === "heart-half" || icon === "heart-empty") {
        ctx.beginPath();
        ctx.moveTo(12, 21);
        ctx.bezierCurveTo(5, 16, 2, 12, 2, 8);
        ctx.bezierCurveTo(2, 4.5, 5, 2.5, 8, 2.5);
        ctx.bezierCurveTo(10, 2.5, 11.3, 3.8, 12, 5.5);
        ctx.bezierCurveTo(12.7, 3.8, 14, 2.5, 16, 2.5);
        ctx.bezierCurveTo(19, 2.5, 22, 4.5, 22, 8);
        ctx.bezierCurveTo(22, 12, 19, 16, 12, 21);
        ctx.closePath();

        ctx.fillStyle = icon === "heart-full" ? "#E8332A" : "#241E26";
        ctx.fill();

        if (icon === "heart-half") {
          ctx.save();
          ctx.clip();
          ctx.fillStyle = "#E8332A";
          ctx.fillRect(0, 0, 12, 24);
          ctx.restore();
        }

        ctx.lineWidth = 2;
        ctx.strokeStyle = INK;
        ctx.stroke();

        if (icon !== "heart-empty") {
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(5.5, 6.2, 2.8, 2.2);
        }
        return;
      }

      if (icon === "armor") {
        ctx.beginPath();
        ctx.moveTo(12, 2);
        ctx.lineTo(20.5, 5);
        ctx.lineTo(20.5, 12.5);
        ctx.quadraticCurveTo(20.5, 18.5, 12, 22);
        ctx.quadraticCurveTo(3.5, 18.5, 3.5, 12.5);
        ctx.lineTo(3.5, 5);
        ctx.closePath();
        ctx.fillStyle = "#72B8FF";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.fillStyle = "#D6EEFF";
        ctx.fillRect(6, 6.5, 4.5, 4.5);
        return;
      }

      if (icon === "blank") {
        ctx.beginPath();
        ctx.moveTo(6, 11);
        ctx.quadraticCurveTo(6, 3, 12, 3);
        ctx.quadraticCurveTo(18, 3, 18, 11);
        ctx.lineTo(18, 19);
        ctx.quadraticCurveTo(18, 21, 12, 21);
        ctx.quadraticCurveTo(6, 21, 6, 19);
        ctx.closePath();
        ctx.fillStyle = "#32B8FF";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.fillStyle = "#A8EEFF";
        ctx.fillRect(7.5, 15.5, 9, 3);
        ctx.fillStyle = "#FFFFFF";
        ctx.beginPath();
        ctx.arc(10.5, 8.5, 2, 0, Math.PI * 2);
        ctx.fill();
        return;
      }

      if (icon === "key") {
        ctx.save();
        ctx.translate(12, 12);
        ctx.rotate(-0.55);
        ctx.fillStyle = "#CBD5E1";
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(-5, 0, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#1E2430";
        ctx.beginPath();
        ctx.arc(-5, 0, 1.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#CBD5E1";
        ctx.fillRect(-0.5, -2.2, 10.5, 4.4);
        ctx.strokeRect(-0.5, -2.2, 10.5, 4.4);
        ctx.fillRect(5, 2, 2.5, 3.5);
        ctx.fillRect(8, 2, 2.5, 2.8);
        ctx.restore();
        return;
      }

      // casing
      traceRoundedRect(ctx, 6.5, 9, 11, 12, 2);
      ctx.fillStyle = "#F4B41B";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(6.5, 10);
      ctx.quadraticCurveTo(6.5, 3, 12, 3);
      ctx.quadraticCurveTo(17.5, 3, 17.5, 10);
      ctx.closePath();
      ctx.fillStyle = "#FFE878";
      ctx.fill();
      ctx.stroke();
    },
  });

  hudIconCache.set(icon, canvas);
  return canvas;
}

export function clearGungeonArtCaches(): void {
  bulletCache.clear();
  casingCache.clear();
  hudIconCache.clear();
}
