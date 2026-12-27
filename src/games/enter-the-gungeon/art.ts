import { Canvas, type Graphic } from "excalibur";
import {
  createManagedSpriteSheet,
  selectAnimationFrameIndex,
  type ManagedSpriteSheet,
} from "../../shared/spriteAssets.ts";
import { createCrispCanvas, traceRoundedRect } from "../../shared/ui.ts";
import {
  BOSSES_ASSET,
  GUNDEAD_ASSET,
  GUNGEONEERS_ASSET,
  GUNS_ASSET,
  ITEMS_ASSET,
  PICKUPS_ASSET,
  PROPS_ASSET,
} from "./assets/assets.generated.ts";
import type { ActiveItemId, PassiveId } from "./types.ts";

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
  | "gun-cultist"
  | "chancellor";
export type BossArtKey = "bullet-king" | "trigger-smiley" | "trigger-shades" | "gatling-gull";
export type PropArtKey =
  | "table-flat"
  | "table-flipped"
  | "table-flat-vert"
  | "table-flipped-vert"
  | "chest-brown"
  | "chest-blue"
  | "chest-green"
  | "chest-red"
  | "chest-black"
  | "chest-open"
  | "chest-brown-open"
  | "chest-blue-open"
  | "chest-green-open"
  | "chest-red-open"
  | "chest-black-open"
  | "barrel"
  | "barrel-explosive"
  | "barrel-water"
  | "barrel-poison"
  | "crate"
  | "pot"
  | "bello"
  | "bello-angry"
  | "heart-dispenser"
  | "junk";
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
  | "heart-full"
  | "heart-half"
  | "heart-empty"
  | "armor"
  | "blank"
  | "key"
  | "casing"
  | "ammo-box"
  | "spread-ammo-box"
  | "master-round"
  | "dog-idle"
  | "dog-run";

type ChamberNumber = 1 | 2 | 3;
type RoomKindArt = "entry" | "combat" | "chest" | "shop" | "boss";
type DoorDir = "north" | "south" | "east" | "west";

export interface RoomSecretWallDescriptor {
  readonly dir: DoorDir;
  readonly revealed: boolean;
  readonly opened: boolean;
}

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
  readonly secretWall?: RoomSecretWallDescriptor | null;
  readonly hasHeartDispenser?: boolean;
  readonly shopCounterBox?: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  } | null;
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

export type OutlineSheetCategory = "prop" | "gun" | "pickup" | "active" | "passive";

const INK = "#0E0C12";

const GUNGEONEER_FALLBACK_COLORS: Readonly<Record<GungeoneerArtKey, string>> = {
  marine: "#4C6B53",
  hunter: "#E5A928",
  convict: "#E86A17",
  pilot: "#465878",
};

const ENEMY_FALLBACK_COLORS: Readonly<Record<EnemyArtKey, string>> = {
  "bullet-kin": "#ED9500",
  "red-shotgun": "#CC1F2B",
  "blue-shotgun": "#2B62C9",
  "bullet-bat": "#F4C236",
  bookllet: "#F2E4C2",
  blobulon: "#D82638",
  "mini-blobulon": "#E84858",
  "gun-nut": "#5A657A",
  "gun-cultist": "#7D2C76",
  chancellor: "#B83030",
};

const BOSS_FALLBACK_COLORS: Readonly<Record<BossArtKey, string>> = {
  "bullet-king": "#ED9500",
  "trigger-smiley": "#F0B828",
  "trigger-shades": "#C89828",
  "gatling-gull": "#3E497A",
};

const PROP_FALLBACK_COLORS: Readonly<Record<PropArtKey, string>> = {
  "table-flat": "#7A4824",
  "table-flipped": "#6E3F1E",
  "table-flat-vert": "#7A4824",
  "table-flipped-vert": "#6E3F1E",
  "chest-brown": "#6E4427",
  "chest-blue": "#2A58B8",
  "chest-green": "#238748",
  "chest-red": "#D00000",
  "chest-black": "#1D1B26",
  "chest-open": "#5C381F",
  "chest-brown-open": "#5C381F",
  "chest-blue-open": "#1F4490",
  "chest-green-open": "#1A6B38",
  "chest-red-open": "#A01018",
  "chest-black-open": "#181524",
  barrel: "#6E4726",
  "barrel-explosive": "#CC2229",
  "barrel-water": "#2674C8",
  "barrel-poison": "#389A34",
  crate: "#8A5A2B",
  pot: "#324998",
  bello: "#8A3628",
  "bello-angry": "#B82024",
  "heart-dispenser": "#C8A040",
  junk: "#7B6854",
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
  "heart-full": "#F01820",
  "heart-half": "#F01820",
  "heart-empty": "#241A20",
  armor: "#5DA8FF",
  blank: "#26B2E7",
  key: "#CBD5E1",
  casing: "#E0A800",
  "ammo-box": "#369E44",
  "spread-ammo-box": "#9C4A2C",
  "master-round": "#F2B828",
  "dog-idle": "#D98829",
  "dog-run": "#D98829",
};

const ACTIVE_FALLBACK_COLORS: Readonly<Record<ActiveItemId, string>> = {
  "supply-drop": "#3B82F6",
  "trusty-lockpicks": "#CBD5E1",
  molotov: "#F97316",
  medkit: "#EF4444",
  "potion-of-lead-skin": "#94A3B8",
  bomb: "#475569",
};

const PASSIVE_FALLBACK_COLORS: Readonly<Record<PassiveId | "junk", string>> = {
  "military-training": "#3B82F6",
  "dog-sense": "#EAB308",
  "enraging-photo": "#EF4444",
  "disarming-personality": "#F59E0B",
  "heart-holster": "#E8332A",
  "fat-bullets": "#F97316",
  scope: "#38BDF8",
  "shotgun-coffee": "#A855F7",
  "omega-bullets": "#EAB308",
  "table-tech-blank": "#06B6D4",
  "bouncy-bullets": "#10B981",
  "armor-vest": "#60A5FA",
  "master-round": "#FACC15",
  junk: "#8B7355",
};

const hitFlashCache = new Map<string, Canvas>();
const outlineCache = new Map<string, Canvas>();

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
    cache: true,
    draw(ctx) {
      const pad = 3;
      traceRoundedRect(ctx, pad, pad, width - pad * 2, height - pad * 2, rounded);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = outline;
      ctx.stroke();
    },
  });
}

function getLoadedSheetImage(sheet: ManagedSpriteSheet): HTMLImageElement | null {
  if (!sheet.isLoaded()) {
    return null;
  }
  const source = sheet.getImageSource();
  const img = source?.image ?? null;
  if (!img) {
    return null;
  }
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  return w > 0 && h > 0 ? img : null;
}

function getOrCreateSilhouetteHitFlash(
  sheet: ManagedSpriteSheet,
  frameIndex: number,
  fallbackRounded: number,
): Canvas {
  const asset = sheet.asset;
  const clamped = Math.max(0, Math.min(asset.frameCount - 1, Math.floor(frameIndex)));
  const loadedImage = getLoadedSheetImage(sheet);
  const key = `${asset.id}|${String(clamped)}|${loadedImage ? "s" : "f"}`;
  const existing = hitFlashCache.get(key);
  if (existing) {
    return existing;
  }

  const logicalW = asset.logicalWidth;
  const logicalH = asset.logicalHeight;
  const canvas = createCrispCanvas({
    width: logicalW,
    height: logicalH,
    cache: true,
    draw(ctx) {
      if (loadedImage) {
        const col = clamped % asset.columns;
        const row = Math.floor(clamped / asset.columns);
        const sx = col * asset.cellWidth;
        const sy = row * asset.cellHeight;
        ctx.imageSmoothingEnabled = false;
        ctx.clearRect(0, 0, logicalW, logicalH);
        ctx.drawImage(
          loadedImage,
          sx,
          sy,
          asset.cellWidth,
          asset.cellHeight,
          0,
          0,
          logicalW,
          logicalH,
        );
        ctx.globalCompositeOperation = "source-in";
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, logicalW, logicalH);
        ctx.globalCompositeOperation = "source-over";
        return;
      }

      // Headless / pre-load fallback: tight crisp silhouette capsule (not a blocky box)
      const cx = logicalW * 0.5;
      const cy = logicalH * 0.52;
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.ellipse(
        cx,
        cy,
        Math.max(4, logicalW * 0.34),
        Math.max(4, logicalH * 0.38),
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
      if (fallbackRounded > 0) {
        ctx.strokeStyle = "#FFE8A8";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    },
  });

  hitFlashCache.set(key, canvas);
  return canvas;
}

const OUTLINE_OFFSETS: readonly (readonly [number, number])[] = [
  [-2, 0],
  [2, 0],
  [0, -2],
  [0, 2],
  [-1.5, -1.5],
  [1.5, -1.5],
  [-1.5, 1.5],
  [1.5, 1.5],
];

function getOrCreateWhiteOutlineCanvas(sheet: ManagedSpriteSheet, frameName: string): Canvas {
  const asset = sheet.asset;
  const frameIndex = Math.max(0, asset.frameNames.indexOf(frameName));
  const loadedImage = getLoadedSheetImage(sheet);
  const key = `out|${asset.id}|${String(frameIndex)}|${loadedImage ? "s" : "f"}`;
  const existing = outlineCache.get(key);
  if (existing) {
    return existing;
  }

  const pad = 4;
  const logicalW = asset.logicalWidth;
  const logicalH = asset.logicalHeight;
  const outW = logicalW + pad * 2;
  const outH = logicalH + pad * 2;

  const canvas = createCrispCanvas({
    width: outW,
    height: outH,
    cache: true,
    draw(ctx) {
      ctx.clearRect(0, 0, outW, outH);
      if (loadedImage) {
        const col = frameIndex % asset.columns;
        const row = Math.floor(frameIndex / asset.columns);
        const sx = col * asset.cellWidth;
        const sy = row * asset.cellHeight;
        ctx.imageSmoothingEnabled = false;
        for (const [ox, oy] of OUTLINE_OFFSETS) {
          ctx.drawImage(
            loadedImage,
            sx,
            sy,
            asset.cellWidth,
            asset.cellHeight,
            pad + ox,
            pad + oy,
            logicalW,
            logicalH,
          );
        }
        ctx.globalCompositeOperation = "source-in";
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, outW, outH);
        ctx.globalCompositeOperation = "source-over";
        return;
      }

      // Headless / pre-load fallback: crisp 2px white selection outline
      traceRoundedRect(ctx, 2, 2, outW - 4, outH - 4, 6);
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 2;
      ctx.stroke();
    },
  });

  outlineCache.set(key, canvas);
  return canvas;
}

function evictPreloadPlaceholderCaches(): void {
  for (const key of hitFlashCache.keys()) {
    if (key.endsWith("|f")) {
      hitFlashCache.delete(key);
    }
  }
  for (const key of outlineCache.keys()) {
    if (key.endsWith("|f")) {
      outlineCache.delete(key);
    }
  }
}

export class GungeonSpriteAtlas {
  private readonly gungeoneers: ManagedSpriteSheet;
  private readonly gundead: ManagedSpriteSheet;
  private readonly bosses: ManagedSpriteSheet;
  private readonly props: ManagedSpriteSheet;
  private readonly guns: ManagedSpriteSheet;
  private readonly pickups: ManagedSpriteSheet;
  private readonly items: ManagedSpriteSheet;
  private readonly allSheets: readonly ManagedSpriteSheet[];
  private readonly fallbackCache = new Map<string, Canvas>();
  private fallbackClearedAfterLoad = false;

  constructor() {
    this.gungeoneers = createManagedSpriteSheet(GUNGEONEERS_ASSET);
    this.gundead = createManagedSpriteSheet(GUNDEAD_ASSET);
    this.bosses = createManagedSpriteSheet(BOSSES_ASSET);
    this.props = createManagedSpriteSheet(PROPS_ASSET);
    this.guns = createManagedSpriteSheet(GUNS_ASSET);
    this.pickups = createManagedSpriteSheet(PICKUPS_ASSET);
    this.items = createManagedSpriteSheet(ITEMS_ASSET);
    this.allSheets = [
      this.gungeoneers,
      this.gundead,
      this.bosses,
      this.props,
      this.guns,
      this.pickups,
      this.items,
    ];
  }

  ensureLoaded(): Promise<void> {
    return Promise.all(this.allSheets.map((sheet) => sheet.ensureLoaded())).then(() => {
      this.clearFallbackCacheIfLoaded();
      return undefined;
    });
  }

  isAllLoaded(): boolean {
    return this.allSheets.every((sheet) => sheet.isLoaded());
  }

  clearFallbackCache(): void {
    this.fallbackCache.clear();
    evictPreloadPlaceholderCaches();
  }

  onAnyLoaded(cb: () => void): () => void {
    const wrapped = (): void => {
      this.clearFallbackCacheIfLoaded();
      cb();
    };
    const unsubs = this.allSheets.map((sheet) => sheet.onLoaded(wrapped));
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
    facingNorth = false,
    rolling = false,
  ): Graphic {
    const animName = rolling
      ? `${id}-roll`
      : facingNorth
        ? running
          ? `${id}-back-run`
          : `${id}-back-idle`
        : running
          ? `${id}-run`
          : `${id}-idle`;

    if (flashWhite) {
      const anim = GUNGEONEERS_ASSET.animations[animName];
      const frameIdx = anim ? selectAnimationFrameIndex(anim, elapsedSec) : 0;
      return getOrCreateSilhouetteHitFlash(this.gungeoneers, frameIdx, 10);
    }

    const sprite = this.gungeoneers.getAnimationSprite(animName, elapsedSec);
    if (sprite) {
      return sprite;
    }
    return this.getCachedFallback(
      `gungeoneer:${id}:${rolling ? "r" : facingNorth ? "n" : "s"}`,
      () => createSolidSilhouetteCanvas(36, 42, GUNGEONEER_FALLBACK_COLORS[id], INK, 10),
    );
  }

  getEnemyGraphic(id: EnemyArtKey, elapsedSec: number, flashWhite = false): Graphic {
    const animName = id === "mini-blobulon" ? "blobulon" : id;
    if (flashWhite) {
      const anim = GUNDEAD_ASSET.animations[animName];
      const frameIdx = anim ? selectAnimationFrameIndex(anim, elapsedSec) : 0;
      return getOrCreateSilhouetteHitFlash(this.gundead, frameIdx, 10);
    }

    const sprite = this.gundead.getAnimationSprite(animName, elapsedSec);
    if (sprite) {
      return sprite;
    }
    return this.getCachedFallback(`enemy:${id}`, () =>
      createSolidSilhouetteCanvas(36, 42, ENEMY_FALLBACK_COLORS[id], INK, 10),
    );
  }

  getBossGraphic(id: BossArtKey, flashWhite = false, elapsedSec = 0): Graphic {
    if (flashWhite) {
      const anim = BOSSES_ASSET.animations[id];
      const frameIdx = anim ? selectAnimationFrameIndex(anim, elapsedSec) : 0;
      return getOrCreateSilhouetteHitFlash(this.bosses, frameIdx, 16);
    }

    const sprite = this.bosses.getAnimationSprite(id, elapsedSec);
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

  getActiveItemGraphic(id: ActiveItemId): Graphic {
    const sprite = this.items.getFrameSpriteByName(`active-${id}`);
    if (sprite) {
      return sprite;
    }
    return this.getCachedFallback(`active:${id}`, () =>
      createSolidSilhouetteCanvas(24, 24, ACTIVE_FALLBACK_COLORS[id], INK, 5),
    );
  }

  getPassiveItemGraphic(id: PassiveId | "junk"): Graphic {
    const sprite = this.items.getFrameSpriteByName(`passive-${id}`);
    if (sprite) {
      return sprite;
    }
    return this.getCachedFallback(`passive:${id}`, () =>
      createSolidSilhouetteCanvas(24, 24, PASSIVE_FALLBACK_COLORS[id], INK, 5),
    );
  }

  getCompanionGraphic(moving: boolean, elapsedSec: number): Graphic {
    const animName = moving ? "dog-run" : "dog-idle";
    const sprite = this.pickups.getAnimationSprite(animName, elapsedSec);
    if (sprite) {
      return sprite;
    }
    return this.getCachedFallback("companion:dog", () =>
      createSolidSilhouetteCanvas(24, 24, "#D98829", INK, 6),
    );
  }

  getSelectionOutlineGraphic(category: OutlineSheetCategory, frameName: string): Graphic {
    switch (category) {
      case "prop":
        return getOrCreateWhiteOutlineCanvas(this.props, frameName);
      case "gun":
        return getOrCreateWhiteOutlineCanvas(this.guns, frameName);
      case "pickup":
        return getOrCreateWhiteOutlineCanvas(this.pickups, frameName);
      case "active":
        return getOrCreateWhiteOutlineCanvas(this.items, `active-${frameName}`);
      case "passive":
        return getOrCreateWhiteOutlineCanvas(this.items, `passive-${frameName}`);
    }
  }

  dispose(): void {
    for (const sheet of this.allSheets) {
      sheet.dispose();
    }
    this.fallbackCache.clear();
    this.fallbackClearedAfterLoad = false;
    hitFlashCache.clear();
    outlineCache.clear();
  }

  private clearFallbackCacheIfLoaded(): void {
    if (!this.fallbackClearedAfterLoad && this.isAllLoaded()) {
      this.fallbackClearedAfterLoad = true;
      this.clearFallbackCache();
    }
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
// Procedural 2.5D Chamber Room Renderer (Keep / Gungeon Proper / The Forge)
// ============================================================================

interface ChamberPalette {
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
  readonly floorLit: string;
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
}

const CHAMBER_PALETTES: Readonly<Record<ChamberNumber, ChamberPalette>> = {
  // Chamber 1: Keep of the Lead Lord (ref-01, ref-02, ref-05, ref-08)
  1: {
    outerVoid: "#060608",
    capLight: "#D5C09B",
    capMid: "#BFA98B",
    capDark: "#826C54",
    capRecess: "#141216",
    brickLight: "#B76732",
    brickMid: "#8E4B21",
    brickDark: "#683416",
    brickMortar: "#24130C",
    floorA: "#2D2022",
    floorB: "#3A2825",
    floorC: "#24191B",
    floorLit: "#483028",
    floorGrout: "#171214",
    wearOchre: "#5A4530",
    wearOchreLight: "#6B543B",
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
  },
  // Chamber 2: Gungeon Proper (cool slate-indigo cathedral stone, ref-06)
  2: {
    outerVoid: "#06070C",
    capLight: "#A6B5CC",
    capMid: "#8291AA",
    capDark: "#536076",
    capRecess: "#12151E",
    brickLight: "#6B7C9A",
    brickMid: "#4F5E78",
    brickDark: "#384358",
    brickMortar: "#171C28",
    floorA: "#232836",
    floorB: "#2D3446",
    floorC: "#1B202C",
    floorLit: "#374056",
    floorGrout: "#12151E",
    wearOchre: "#3E475C",
    wearOchreLight: "#4C566E",
    mossAccent: "#2A4A4C",
    pitVoid: "#060810",
    pitBrick: "#243044",
    pitBrickDark: "#151D2B",
    pitCurb: "#36455E",
    pitCurbHi: "#5B7094",
    rugMain: "#521626",
    rugHi: "#6F2035",
    rugTrim: "#CCA04A",
    rugTrimDark: "#86622A",
    bannerColors: ["#7C2232", "#4B5D82", "#8F7448"],
  },
  // Chamber 3: The Forge (charred obsidian basalt & iron-crimson masonry)
  3: {
    outerVoid: "#070506",
    capLight: "#A8887A",
    capMid: "#80645A",
    capDark: "#523D37",
    capRecess: "#140D0E",
    brickLight: "#824432",
    brickMid: "#5D2E23",
    brickDark: "#3F1E18",
    brickMortar: "#1A0C0A",
    floorA: "#241A1C",
    floorB: "#302122",
    floorC: "#1C1416",
    floorLit: "#3E2824",
    floorGrout: "#110B0C",
    wearOchre: "#4B2E26",
    wearOchreLight: "#5E3A2E",
    mossAccent: "#5C2A1A",
    pitVoid: "#150604",
    pitBrick: "#4C1810",
    pitBrickDark: "#2B0C07",
    pitCurb: "#6E2316",
    pitCurbHi: "#BC4222",
    rugMain: "#4C141A",
    rugHi: "#681D25",
    rugTrim: "#DA8E32",
    rugTrimDark: "#8A521C",
    bannerColors: ["#8B2420", "#4A3C40", "#A66A2C"],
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

function drawCobbleBlock(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  palette: ChamberPalette,
  brightVariant = false,
): void {
  ctx.fillStyle = INK;
  ctx.fillRect(x, y, w, h);
  const ix = x + 1;
  const iy = y + 1;
  const iw = Math.max(1, w - 2);
  const ih = Math.max(1, h - 2);
  ctx.fillStyle = brightVariant ? palette.capLight : palette.capMid;
  ctx.fillRect(ix, iy, iw, ih);
  // Top highlight & bottom shadow bevel
  ctx.fillStyle = "rgba(255, 248, 228, 0.28)";
  ctx.fillRect(ix, iy, iw, Math.min(3, Math.max(1, ih * 0.28)));
  ctx.fillStyle = palette.capDark;
  ctx.fillRect(ix, iy + ih - Math.min(4, Math.max(1, ih * 0.28)), iw, Math.min(4, ih * 0.28));
}

function drawCobbleRow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  palette: ChamberPalette,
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
  palette: ChamberPalette,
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

function drawBrickFacade(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  palette: ChamberPalette,
  rng: () => number,
): void {
  ctx.fillStyle = palette.brickMortar;
  ctx.fillRect(x, y, w, h);

  const brickRows = Math.max(2, Math.round(h / 11));
  const rowH = h / brickRows;
  const brickW = 20;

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

      // Warm top edge highlight & deep bottom edge shade
      ctx.fillStyle = "rgba(255, 224, 178, 0.14)";
      ctx.fillRect(rx, by + 1, rw, 2);
      ctx.fillStyle = "rgba(0, 0, 0, 0.22)";
      ctx.fillRect(rx, by + rh - 1, rw, 2);

      // Occasional stone chip speckle
      if (shadeRoll > 0.86 && rw > 8) {
        ctx.fillStyle = palette.brickMortar;
        ctx.fillRect(rx + Math.floor(rw * 0.45), by + 3, 3, 2);
      }
    }
  }
}

function drawStoneFloorMosaics(
  ctx: CanvasRenderingContext2D,
  desc: RoomRenderDescriptor,
  palette: ChamberPalette,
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
        ctx.fillStyle = "rgba(255, 232, 200, 0.05)";
        ctx.fillRect(tx + 2, ty + 2, sz - 2, 3);
        ctx.fillRect(tx + 2, ty + 2, 3, sz - 2);
        ctx.fillStyle = "rgba(0, 0, 0, 0.2)";
        ctx.fillRect(tx + 2, ty + sz - 2, sz - 2, 3);
        // Deterministic stone fracture line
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

      // 0.5x0.5 mosaic quad cobbles for visual rhythm
      if (roll > 0.78) {
        const half = tile * 0.5;
        for (let qy = 0; qy < 2; qy += 1) {
          for (let qx = 0; qx < 2; qx += 1) {
            const qRoll = rng();
            ctx.fillStyle =
              qRoll < 0.48 ? palette.floorA : qRoll < 0.82 ? palette.floorB : palette.floorC;
            ctx.fillRect(tx + qx * half + 1, ty + qy * half + 1, half - 2, half - 2);
            ctx.fillStyle = "rgba(255, 240, 210, 0.04)";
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

      // Subtle mossy/weathered stone corner accent
      if (rng() < 0.07) {
        ctx.fillStyle = palette.mossAccent;
        ctx.fillRect(tx + 3, ty + tile - 7, 6, 4);
      }

      // Hairline stone cracks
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

  // Subtle organic ochre wear paths connecting doorways through room center (ref-01)
  if (desc.kind === "combat" || desc.kind === "entry") {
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

      // Wood grain highlight
      ctx.fillStyle = "rgba(140, 88, 42, 0.15)";
      ctx.fillRect(rx + 2, py + 2, rw - 4, 2);

      // Subtle iron nail dots at plank ends (ref-03 / ref-04)
      if (rw > 18) {
        ctx.fillStyle = "#170B03";
        ctx.fillRect(rx + 4, py + 3, 2, 2);
        ctx.fillRect(rx + 4, py + h - 3, 2, 2);
        ctx.fillRect(rx + rw - 6, py + 3, 2, 2);
        ctx.fillRect(rx + rw - 6, py + h - 3, 2, 2);
      }

      // Deterministic wood grain seam line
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
  palette: ChamberPalette,
  withTassels: boolean,
): void {
  ctx.save();
  // Soft drop shadow beneath rug
  ctx.fillStyle = "rgba(6, 4, 8, 0.42)";
  ctx.fillRect(x + 3, y + 4, w, h);

  // Gold fringe tassels on left/right edges (ref-04)
  if (withTassels) {
    ctx.fillStyle = palette.rugTrim;
    for (let ty = y + 4; ty < y + h - 4; ty += 7) {
      ctx.fillRect(x - 5, ty, 5, 3);
      ctx.fillRect(x + w, ty, 5, 3);
    }
  }

  // Deep burgundy body
  ctx.fillStyle = palette.rugMain;
  ctx.fillRect(x, y, w, h);

  // Inner woven damask sheen
  ctx.fillStyle = palette.rugHi;
  ctx.fillRect(x + 10, y + 10, w - 20, h - 20);

  // Subtle geometric diamond pattern across carpet interior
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

  // Double gold woven border
  ctx.strokeStyle = palette.rugTrim;
  ctx.lineWidth = 3;
  ctx.strokeRect(x + 5, y + 5, w - 10, h - 10);
  ctx.strokeStyle = palette.rugTrimDark;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x + 10, y + 10, w - 20, h - 20);

  // Corner gold rosettes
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

function drawFloorCandleCluster(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  const glow = ctx.createRadialGradient(x, y - 2, 2, x, y - 2, 26);
  glow.addColorStop(0, "rgba(255, 178, 64, 0.32)");
  glow.addColorStop(1, "rgba(255, 120, 20, 0)");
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
    ctx.fillStyle = "#FF8C24";
    ctx.fillRect(x + ox - 1.5, y + oy - h - 3.5, 3, 3.5);
    ctx.fillStyle = "#FFF5A8";
    ctx.fillRect(x + ox - 0.8, y + oy - h - 2.5, 1.6, 2);
  }
}

function drawDecorativeBarrel(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  const w = 20;
  const h = 24;
  const x = cx - w * 0.5;
  const y = cy - h * 0.5;

  // Soft floor shadow
  ctx.fillStyle = "rgba(6, 4, 8, 0.44)";
  ctx.beginPath();
  ctx.ellipse(cx + 1, cy + h * 0.48, w * 0.54, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Barrel silhouette & ink outline
  traceRoundedRect(ctx, x - 1, y - 1, w + 2, h + 2, 5);
  ctx.fillStyle = INK;
  ctx.fill();

  // Oak staves body
  traceRoundedRect(ctx, x, y, w, h, 4);
  ctx.fillStyle = "#6B4223";
  ctx.fill();
  ctx.fillStyle = "#82522C";
  ctx.fillRect(x + 3, y + 2, 5, h - 4);
  ctx.fillStyle = "#4D2E16";
  ctx.fillRect(x + w - 5, y + 2, 4, h - 4);

  // Recessed lid rim on top
  ctx.fillStyle = "#8C5B32";
  ctx.fillRect(x + 2, y + 1.5, w - 4, 5);
  ctx.fillStyle = "#3E2412";
  ctx.fillRect(x + 4, y + 3, w - 8, 2);

  // Twin dark iron bands with metallic specular ticks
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
  // Floor drop shadow
  ctx.fillStyle = "rgba(6, 4, 8, 0.45)";
  ctx.fillRect(x + 2, y + 4, size, size);

  // Ink frame & oak plank face
  ctx.fillStyle = INK;
  ctx.fillRect(x - 1, y - 1, size + 2, size + 2);
  ctx.fillStyle = "#7A4C24";
  ctx.fillRect(x, y, size, size);
  ctx.fillStyle = "#5B3618";
  ctx.fillRect(x + 3, y + 3, size - 6, size - 6);

  // Diagonal cross-brace slat
  ctx.strokeStyle = "#8F5C2E";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x + 4, y + size - 4);
  ctx.lineTo(x + size - 4, y + 4);
  ctx.stroke();

  // Top bevel highlight & corner nails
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

function drawStockedShopShelf(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  variant: "left" | "right",
): void {
  // Cast floor shadow under bookcase base
  ctx.fillStyle = "rgba(6, 4, 8, 0.5)";
  ctx.fillRect(x + 2, y + h, w, 7);

  // Dark ink border + warm oak bookcase shell
  ctx.fillStyle = INK;
  ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
  ctx.fillStyle = "#5C351A";
  ctx.fillRect(x, y, w, h);
  // Top cap highlight & side trim bevels
  ctx.fillStyle = "#84522A";
  ctx.fillRect(x + 1, y + 1, w - 2, 3);
  ctx.fillStyle = "#3E220E";
  ctx.fillRect(x + 1, y + h - 3, w - 2, 2.5);

  // Two recessed dark interior shelf bays
  const bayH = Math.floor((h - 12) * 0.5);
  const bay1Y = y + 5;
  const bay2Y = y + 8 + bayH;
  ctx.fillStyle = "#221209";
  ctx.fillRect(x + 4, bay1Y, w - 8, bayH);
  ctx.fillRect(x + 4, bay2Y, w - 8, bayH);
  // Shelf ledge edge highlight
  ctx.fillStyle = "#7D4C26";
  ctx.fillRect(x + 4, bay1Y + bayH, w - 8, 2);

  // Top-of-bookcase curios (ref-04: green helmet/bust, leather tome, miniature orange shop cat, ammo tin)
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
    // Tiny orange shop cat figurine (ref-04 easter egg!)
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
    // Stacked brass ammo crate & glowing bottle curio
    ctx.fillStyle = INK;
    ctx.fillRect(x + 12, y - 9, 18, 9);
    ctx.fillStyle = "#3E6B42";
    ctx.fillRect(x + 13, y - 8, 16, 7);
    ctx.fillStyle = "#E2B23A";
    ctx.fillRect(x + 15, y - 6, 12, 3);
    // Crimson chalice
    ctx.fillStyle = INK;
    ctx.fillRect(x + 52, y - 10, 11, 10);
    ctx.fillStyle = "#D4A036";
    ctx.fillRect(x + 53, y - 9, 9, 5);
    ctx.fillRect(x + 56, y - 4, 3, 4);
    // Blue mana flask
    ctx.fillStyle = INK;
    ctx.fillRect(x + w - 26, y - 10, 12, 10);
    ctx.fillStyle = "#3B82F6";
    ctx.fillRect(x + w - 25, y - 7, 10, 6);
    ctx.fillStyle = "#93C5FD";
    ctx.fillRect(x + w - 23, y - 9, 6, 3);
  }

  // Stocked merchandise rows (potions, shells, rolled maps, armor plates, ammo packs)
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
  palette: ChamberPalette,
): void {
  const tile = desc.tileSize;
  const width = desc.cols * tile;
  const height = desc.rows * tile;
  const centerX = width * 0.5;

  // 1. Lush centered burgundy-gold tasseled rug directly under ALL shop items (y = 8.4*tile, x in [centerX-150..+150])
  const rugW = tile * 10.6;
  const rugH = tile * 3.8;
  const rugX = centerX - rugW * 0.5;
  const rugY = tile * 6.8;
  drawOrnateCarpet(ctx, rugX, rugY, rugW, rugH, palette, true);

  // 2. Behind-counter checkered stone tile floor nook (ref-04 — replaces blank dark rectangle!)
  const counterBox = desc.shopCounterBox ?? {
    x: centerX - tile * 3.25,
    y: tile * 3.2,
    w: tile * 6.5,
    h: tile * 0.9,
  };
  const nookX = counterBox.x + 2;
  const nookY = tile * 1.5;
  const nookW = counterBox.w - 4;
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
  // Subtle dark oak trim framing behind-counter stone floor
  ctx.strokeStyle = "#4A2C16";
  ctx.lineWidth = 2;
  ctx.strokeRect(nookX + 1, nookY + 1, nookW - 2, nookH - 2);

  // Behind-counter shopkeeper clutter flanking Bello (ref-04: storage crate, coin sack, spare gun barrel, lantern)
  drawDecorativeCrate(ctx, counterBox.x + 12, counterBox.y - 34, 24);
  // Tied gold casing sack next to crate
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

  // Right behind-counter weapon-barrel (spare guns sticking out, ref-04!) + ammo box
  drawDecorativeBarrel(ctx, counterBox.x + counterBox.w - 22, counterBox.y - 18);
  ctx.fillStyle = INK;
  ctx.fillRect(counterBox.x + counterBox.w - 29, counterBox.y - 36, 4, 14);
  ctx.fillRect(counterBox.x + counterBox.w - 22, counterBox.y - 38, 4, 16);
  ctx.fillRect(counterBox.x + counterBox.w - 16, counterBox.y - 34, 4, 12);
  ctx.fillStyle = "#7E8BA0";
  ctx.fillRect(counterBox.x + counterBox.w - 28, counterBox.y - 35, 2, 11);
  ctx.fillRect(counterBox.x + counterBox.w - 21, counterBox.y - 37, 2, 13);
  ctx.fillStyle = "#B87234";
  ctx.fillRect(counterBox.x + counterBox.w - 15, counterBox.y - 33, 2, 10);
  drawShopBrassLantern(ctx, counterBox.x + counterBox.w - 48, counterBox.y - 14);

  // 3. Decorative flanking barrel rows, crates & corner lanterns matching ref-04 (clear of doors/props)
  // Flanking counter edges against north wall base
  drawDecorativeBarrel(ctx, counterBox.x - 18, tile * 1.85);
  drawDecorativeBarrel(ctx, counterBox.x + counterBox.w + 18, tile * 1.85);
  drawDecorativeBarrel(ctx, counterBox.x + counterBox.w + 40, tile * 1.85);

  // Upper-east north wall signature oak barrel row (east of right sconce, above NE pot)
  drawDecorativeBarrel(ctx, width - tile * 2.55, tile * 1.85);
  drawDecorativeBarrel(ctx, width - tile * 1.95, tile * 1.85);
  drawDecorativeBarrel(ctx, width - tile * 1.38, tile * 1.85);
  drawShopBrassLantern(ctx, width - tile * 1.45, tile * 2.55);

  // East wall vertical barrel row (ref-04 signature east barrel line, clear of east doorway y=242..338)
  drawDecorativeBarrel(ctx, width - tile * 1.36, tile * 4.55);
  drawDecorativeBarrel(ctx, width - tile * 1.36, tile * 5.25);
  drawDecorativeBarrel(ctx, width - tile * 1.36, tile * 9.55);
  drawDecorativeBarrel(ctx, width - tile * 1.36, tile * 10.25);
  drawDecorativeBarrel(ctx, width - tile * 1.36, tile * 10.95);

  // West wall compact supply crates & corner lantern (below Heart Dispenser & below west doorway)
  drawDecorativeCrate(ctx, tile + 3, tile * 4.55, 22);
  drawDecorativeCrate(ctx, tile + 3, tile * 5.2, 22);
  drawDecorativeCrate(ctx, tile + 3, height - tile * 2.75, 24);
  drawDecorativeCrate(ctx, tile + 3, height - tile * 1.95, 24);
  drawShopBrassLantern(ctx, tile + 14, height - tile * 2.95);

  // 4. Heavy Stone & Oak Shop Counter with Slate-Blue Draped Cloth Runners (ref-04)
  // Cast floor shadow
  ctx.fillStyle = "rgba(8, 6, 10, 0.45)";
  ctx.fillRect(counterBox.x + 4, counterBox.y + counterBox.h, counterBox.w, 12);

  // Dark front apron
  ctx.fillStyle = "#3E2A1C";
  ctx.fillRect(counterBox.x, counterBox.y + counterBox.h - 10, counterBox.w, 14);
  // Countertop stone/oak slab
  ctx.fillStyle = "#7D6F5B";
  ctx.fillRect(counterBox.x, counterBox.y, counterBox.w, counterBox.h - 4);
  ctx.fillStyle = "#9C8E78";
  ctx.fillRect(counterBox.x + 2, counterBox.y + 2, counterBox.w - 4, 6);

  // Two slate-blue draped cloth runners (signature Bello counter look in ref-04!)
  const clothW = counterBox.w * 0.32;
  const clothPositions = [counterBox.x + 18, counterBox.x + counterBox.w - clothW - 18];
  for (const cx of clothPositions) {
    ctx.fillStyle = "#565F8A";
    ctx.fillRect(cx, counterBox.y + 1, clothW, counterBox.h + 2);
    ctx.fillStyle = "#7884B5";
    ctx.fillRect(cx + 3, counterBox.y + 3, clothW - 6, 6);
    ctx.fillStyle = "#3C4468";
    ctx.fillRect(cx, counterBox.y + counterBox.h - 5, clothW, 8);
    // Tiny cloth seam stitching
    ctx.fillStyle = "#9AA6D4";
    for (let sx = cx + 6; sx < cx + clothW - 6; sx += 8) {
      ctx.fillRect(sx, counterBox.y + counterBox.h - 2, 4, 2);
    }
  }

  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(counterBox.x, counterBox.y, counterBox.w, counterBox.h);

  // 5. Warm floor candles flanking the shop rug & counter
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

  // Two stocked display shelves flanking left & right of center:
  // completely clear of both north doorway (x=427..533), Bello's wide speech bubble (x=316..644),
  // and north wall sconces (x=140 and x=820)!
  const shelfW = 122;
  const shelfH = 40;
  const shelfY = tile * 0.85;
  drawStockedShopShelf(ctx, 184, shelfY, shelfW, shelfH, "left");
  drawStockedShopShelf(ctx, width - 184 - shelfW, shelfY, shelfW, shelfH, "right");

  // Mounted broadsword / wall plaque decor on brick wall between shelves and north doorway (ref-04!)
  const drawWallBladePlaque = (bx: number, by: number): void => {
    ctx.fillStyle = INK;
    ctx.fillRect(bx - 24, by - 4, 48, 8);
    ctx.fillStyle = "#94A3B8";
    ctx.fillRect(bx - 12, by - 2.5, 32, 5);
    ctx.fillStyle = "#E2E8F0";
    ctx.fillRect(bx - 10, by - 2, 28, 2);
    // Crossguard & hilt
    ctx.fillStyle = "#C89436";
    ctx.fillRect(bx - 14, by - 6, 4, 12);
    ctx.fillStyle = "#5C351A";
    ctx.fillRect(bx - 22, by - 2, 8, 4);
  };
  drawWallBladePlaque(354, tile * 0.98);
  drawWallBladePlaque(width - 354, tile * 0.98);

  if (!hasNorthDoor) {
    // Center shop crest plaque when there is no north doorway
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
  ctx.fillStyle = chamber === 2 ? "#253044" : chamber === 3 ? "#30201E" : "#3A2B24";
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = chamber === 2 ? "#7C90B0" : "#B88A4C";
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.85, 0, Math.PI * 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(0, 0, 0, 0.5)";
  ctx.stroke();

  // 6 bullet chambers around cylinder
  for (let i = 0; i < 6; i += 1) {
    const angle = (i * Math.PI) / 3 - Math.PI / 6;
    const hx = cx + Math.cos(angle) * radius * 0.52;
    const hy = cy + Math.sin(angle) * radius * 0.52;
    ctx.beginPath();
    ctx.arc(hx, hy, radius * 0.19, 0, Math.PI * 2);
    ctx.fillStyle = "#141014";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = chamber === 2 ? "#8BA0C0" : "#C89B54";
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.14, 0, Math.PI * 2);
  ctx.fillStyle = chamber === 2 ? "#8BA0C0" : "#D4A64A";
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
  // Square 2x2 dark gunmetal floor plate (ref-09)
  traceRoundedRect(ctx, cx - half, cy - half, half * 2, half * 2, 5);
  ctx.fillStyle = "#222630";
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = active ? "#6BFF9C" : "#4A5264";
  ctx.stroke();

  // Corner mounting rivets
  ctx.fillStyle = "#626C80";
  ctx.fillRect(cx - half + 4, cy - half + 4, 3, 3);
  ctx.fillRect(cx + half - 7, cy - half + 4, 3, 3);
  ctx.fillRect(cx - half + 4, cy + half - 7, 3, 3);
  ctx.fillRect(cx + half - 7, cy + half - 7, 3, 3);

  // Soft mint-emerald glow when active
  if (active) {
    const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, 32);
    glow.addColorStop(0, "rgba(107, 255, 156, 0.42)");
    glow.addColorStop(1, "rgba(107, 255, 156, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, 32, 0, Math.PI * 2);
    ctx.fill();
  }

  // Inlaid revolver cylinder disc
  ctx.beginPath();
  ctx.arc(cx, cy, 18, 0, Math.PI * 2);
  ctx.fillStyle = "#161922";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = active ? "#4AE082" : "#3E4554";
  ctx.stroke();

  // 6 glowing mint-emerald revolver chambers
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

  // Center spindle hub
  ctx.beginPath();
  ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = active ? "#B8FFD0" : "#444C5C";
  ctx.fill();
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

  // Recessed stone surround bevel
  ctx.fillStyle = "#121318";
  ctx.fillRect(x - 6, y - 6, w + 12, h + 12);
  ctx.strokeStyle = "#8C7D68";
  ctx.lineWidth = 2.5;
  ctx.strokeRect(x - 5, y - 5, w + 10, h + 10);

  // Heavy riveted gunmetal & brass elevator housing
  traceRoundedRect(ctx, x, y, w, h, 4);
  ctx.fillStyle = "#2E333E";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#9C8454";
  ctx.stroke();

  // Corner steel rivets
  ctx.fillStyle = "#D4B678";
  ctx.fillRect(x + 4, y + 4, 3, 3);
  ctx.fillRect(x + w - 7, y + 4, 3, 3);
  ctx.fillRect(x + 4, y + h - 7, 3, 3);
  ctx.fillRect(x + w - 7, y + h - 7, 3, 3);

  // Recessed shaft interior
  ctx.fillStyle = open ? "#0B1915" : "#171B24";
  ctx.fillRect(x + 11, y + 10, w - 22, h - 20);

  // Side guide rails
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

    // Inviting brass descend chevrons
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
    // Closed heavy iron portcullis grate over elevator shaft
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
  palette: ChamberPalette,
  rng: () => number,
): void {
  const tile = desc.tileSize;
  const width = desc.cols * tile;
  const centerX = width * 0.5;
  const hasNorthDoor = desc.doors.some((d) => d.dir === "north");

  // Cathedral wall arches in Boss Rooms (ref-06)
  if (desc.kind === "boss") {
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

  // Skip tattered banners in Shop (shelves take north wall)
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
    const isRoyal = desc.kind === "boss" || desc.kind === "chest";
    const color = isRoyal
      ? i % 2 === 0
        ? "#8B1B24"
        : "#681822"
      : (palette.bannerColors[i % palette.bannerColors.length] ?? "#7E2E36");
    const bw = isRoyal ? 22 : 16;
    const bh = isRoyal ? 36 : 32;
    const by = tile * 0.56;

    // Hanging rod
    ctx.fillStyle = "#52463A";
    ctx.fillRect(bx - bw * 0.6, by - 2, bw * 1.2, 3);

    // Notched pennant body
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

    // Embroidered emblem (gold crown/bullet motif on boss banners, stitch stripes on Keep banners)
    ctx.fillStyle = isRoyal ? "#E6B84C" : "rgba(255, 240, 210, 0.42)";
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

function drawWallSconceBracket(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  // Iron wall-mount sconce holder (live flickering flames & glow pools drawn in fxOverlay)
  ctx.fillStyle = INK;
  ctx.fillRect(x - 5, y - 3, 10, 12);
  ctx.fillStyle = "#484E5A";
  ctx.fillRect(x - 4, y - 2, 8, 4);
  ctx.fillStyle = "#323640";
  ctx.fillRect(x - 2.5, y + 2, 5, 6);
  ctx.fillStyle = "#768092";
  ctx.fillRect(x - 3, y - 1, 6, 1.5);
}

function drawStandingBrazierBase(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  // Iron corner brazier bowl (live flickering flames drawn in fxOverlay)
  ctx.fillStyle = "rgba(6, 4, 8, 0.48)";
  ctx.beginPath();
  ctx.ellipse(x, y + 6, 11, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = INK;
  ctx.fillRect(x - 8, y - 4, 16, 10);
  ctx.fillStyle = "#383E4A";
  ctx.fillRect(x - 7, y - 3, 14, 7);
  ctx.fillStyle = "#5A6274";
  ctx.fillRect(x - 7, y - 3, 14, 2);
  ctx.fillStyle = "#521A10";
  ctx.fillRect(x - 5, y - 2, 10, 3);
}

function drawSecretWallMark(
  ctx: CanvasRenderingContext2D,
  secretWall: RoomSecretWallDescriptor,
  width: number,
  height: number,
  tile: number,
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
    // Blasted dark secret alcove with warm hidden-loot glow
    ctx.fillStyle = "#0E0A10";
    ctx.fillRect(x, y, w, h);
    const glow = ctx.createRadialGradient(
      x + w * 0.5,
      y + h * 0.5,
      3,
      x + w * 0.5,
      y + h * 0.5,
      tile * 1.1,
    );
    glow.addColorStop(0, "rgba(255, 214, 96, 0.36)");
    glow.addColorStop(1, "rgba(255, 214, 96, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(x - 10, y - 10, w + 20, h + 20);
    ctx.strokeStyle = "#A89070";
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
  } else {
    // Cracked mortar fissure lines hinting a Blank/explosion will blast it open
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
  dir: DoorDir,
  locked: boolean,
  isBossDoor: boolean,
  width: number,
  height: number,
  tile: number,
  palette: ChamberPalette,
): void {
  const doorSpan = tile * 2.4;
  const cx = width * 0.5;
  const cy = (tile * 1.5 + (height - tile)) * 0.5;

  ctx.save();
  let x: number;
  let y: number;
  let w: number;
  let h: number;

  // Flush inside perimeter wall thickness (never protruding outside room bounds!)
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

  // Heavy Stone Jambs & Threshold
  ctx.fillStyle = isBossDoor ? "#4C181E" : "#3A3638";
  ctx.fillRect(x - 5, y, w + 10, h);
  ctx.strokeStyle = isBossDoor ? "#E8B838" : palette.capDark;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(x - 4, y + 1, w + 8, h - 2);

  // Recessed Corridor Throat or Heavy Portcullis Bars
  if (locked) {
    ctx.fillStyle = "#141820";
    ctx.fillRect(x, y + 2, w, h - 4);
    // Vertical/horizontal riveted portcullis bars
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
    // Crimson lock seal emblem
    ctx.fillStyle = "#FF2434";
    ctx.beginPath();
    ctx.arc(x + w * 0.5, y + h * 0.5, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.stroke();
  } else {
    // Open dark recessed passage with subtle warm threshold glow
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

  // Flush Carved Stone Gargoyle Lintel on North Normal Doors (ref-01 top-right!)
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
    // Angry stone gargoyle brow, eyes & mouth
    ctx.fillStyle = "#16181E";
    ctx.fillRect(lx + 6, ly + 8, 6, 4);
    ctx.fillRect(lx + lw - 12, ly + 8, 6, 4);
    ctx.fillRect(lx + 10, ly + 15, lw - 20, 3);
  }

  // Ornate Horned Crimson-Eyed Skull Archway for Boss Doors (ref-06)
  if (isBossDoor) {
    const sx = x + w * 0.5;
    const sy = dir === "north" ? y + 16 : dir === "south" ? y + h - 13 : y + h * 0.5;

    // Curved bleached-bone horns flanking skull
    ctx.strokeStyle = "#D8CEB8";
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(sx - 9, sy - 2);
    ctx.quadraticCurveTo(sx - 20, sy - 6, sx - 16, sy - 14);
    ctx.moveTo(sx + 9, sy - 2);
    ctx.quadraticCurveTo(sx + 20, sy - 6, sx + 16, sy - 14);
    ctx.stroke();

    // Skull cranium
    ctx.fillStyle = "#F0E8D4";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(sx, sy, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Glowing crimson eyes
    ctx.fillStyle = "#FF1E32";
    ctx.fillRect(sx - 6, sy - 3, 4, 4);
    ctx.fillRect(sx + 2, sy - 3, 4, 4);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(sx - 5, sy - 2, 1.5, 1.5);
    ctx.fillRect(sx + 3, sy - 2, 1.5, 1.5);

    // Jaw teeth
    ctx.fillStyle = INK;
    ctx.fillRect(sx - 5, sy + 4, 10, 3);
    ctx.fillStyle = "#F0E8D4";
    ctx.fillRect(sx - 3, sy + 4.5, 2, 2);
    ctx.fillRect(sx + 1, sy + 4.5, 2, 2);
  }

  ctx.restore();
}

export function drawRoomCanvas(ctx: CanvasRenderingContext2D, desc: RoomRenderDescriptor): void {
  const tile = desc.tileSize;
  const width = desc.cols * tile;
  const height = desc.rows * tile;
  const palette = CHAMBER_PALETTES[desc.chamber];
  const rng = createSeededRng(desc.seed);

  // 1. Deep Void Backdrop (#060608)
  ctx.fillStyle = palette.outerVoid;
  ctx.fillRect(0, 0, width, height);

  // 2. Interior Floor (Wood Planks in Bello's Shop, Multi-Size Stone Cobble Mosaics everywhere else)
  if (desc.kind === "shop") {
    drawWoodPlankFloor(ctx, desc, rng);
  } else {
    drawStoneFloorMosaics(ctx, desc, palette, rng);
  }

  // 3. Room-Kind Floor Setpieces
  const centerX = width * 0.5;
  const centerY = height * 0.5 + tile * 0.15;

  if (desc.kind === "entry") {
    drawRevolverCylinderInlay(ctx, centerX, centerY, tile * 2.1, desc.chamber);
  } else if (desc.kind === "chest") {
    // Ornate Crimson-Gold Carpet Runner + Raised 2-Tier Stepped Stone Dais (ref-08)
    const rugW = tile * 4.6;
    const rugH = height - tile * 3.5;
    drawOrnateCarpet(ctx, centerX - rugW * 0.5, tile * 2.1, rugW, rugH, palette, false);

    // Lower step of stone dais
    const outerW = tile * 3.8;
    const outerH = tile * 2.7;
    const daisCenterY = height * 0.5;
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

    // Upper stone dais platform
    const innerW = tile * 2.9;
    const innerH = tile * 1.9;
    ctx.fillStyle = "#525666";
    ctx.fillRect(centerX - innerW * 0.5, daisCenterY - innerH * 0.5 - 2, innerW, innerH);
    ctx.fillStyle = "rgba(255, 248, 224, 0.14)";
    ctx.fillRect(centerX - innerW * 0.5 + 2, daisCenterY - innerH * 0.5, innerW - 4, 4);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.strokeRect(centerX - innerW * 0.5, daisCenterY - innerH * 0.5 - 2, innerW, innerH);

    // Floor candles clustering around dais (ref-08)
    drawFloorCandleCluster(ctx, centerX - outerW * 0.5 - 24, daisCenterY - 22);
    drawFloorCandleCluster(ctx, centerX + outerW * 0.5 + 24, daisCenterY - 22);
    drawFloorCandleCluster(ctx, centerX - outerW * 0.5 - 18, daisCenterY + 38);
    drawFloorCandleCluster(ctx, centerX + outerW * 0.5 + 18, daisCenterY + 38);
  } else if (desc.kind === "shop") {
    drawBelloShopDecor(ctx, desc, palette);
  } else if (desc.kind === "boss") {
    // Bullet King Royal Throne Carpet (Chamber 1, ref-06) + Grand Arena Crest
    if (desc.chamber === 1) {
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
    ctx.save();
    ctx.beginPath();
    ctx.arc(centerX, centerY, tile * 3.4, 0, Math.PI * 2);
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "rgba(216, 168, 66, 0.26)";
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(centerX, centerY, tile * 2.1, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(216, 48, 42, 0.30)";
    ctx.stroke();
    ctx.restore();
  }

  // 4. Teleporter Pad (6-chamber mint-green revolver cylinder plate, ref-09)
  if (desc.hasTeleporter) {
    const tpX = desc.kind === "entry" ? centerX : tile * 2.3;
    const tpY = desc.kind === "entry" ? centerY : tile * 2.4;
    drawTeleporterPad(ctx, tpX, tpY, desc.teleporterActive);
  }

  // 4b. Heart Dispenser recessed stone plinth (Shop & Boss rooms)
  if (desc.hasHeartDispenser) {
    const dispX = tile + 88;
    const dispY = desc.kind === "boss" ? tile * 1.5 + 76 : tile * 1.5 + 84;
    drawHeartDispenserPlinth(ctx, dispX, dispY);
  }

  // 5. Pits (Abyssal void + shaded vertical brick drop-off wall + raised curb, ref-02)
  for (const pit of desc.pits) {
    const px = pit.col * tile;
    const py = pit.row * tile;
    const pw = pit.w * tile;
    const ph = pit.h * tile;

    // Outer raised brick curb
    ctx.fillStyle = palette.pitCurb;
    ctx.fillRect(px - 4, py - 4, pw + 8, ph + 8);
    ctx.strokeStyle = palette.pitCurbHi;
    ctx.lineWidth = 2;
    ctx.strokeRect(px - 3, py - 3, pw + 6, ph + 6);

    // Deep pitch void interior
    ctx.fillStyle = palette.pitVoid;
    ctx.fillRect(px, py, pw, ph);

    // 3/4 north interior masonry drop-off wall
    const dropH = Math.min(ph * 0.44, tile * 0.72);
    ctx.fillStyle = palette.pitBrickDark;
    ctx.fillRect(px, py, pw, dropH);
    // Brick courses along pit lip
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

  // 6. 2.5D Perimeter Walls (Chunky Crenellated Cobbles + Staggered Brick Facade + Soft Floor AO)
  // 6a. North Wall Brick Facade (y = 20..60)
  drawBrickFacade(ctx, tile * 0.5, tile * 0.5, width - tile, tile * 1.0, palette, rng);
  // Wall Banners & Boss Cathedral Arches mounted on north brick plane
  drawWallBannersAndArches(ctx, desc, palette, rng);

  // Soft 18px ambient occlusion shadow cast by north wall onto floor
  const northAo = ctx.createLinearGradient(0, tile * 1.5, 0, tile * 1.5 + 18);
  northAo.addColorStop(0, "rgba(10, 6, 8, 0.65)");
  northAo.addColorStop(1, "rgba(10, 6, 8, 0)");
  ctx.fillStyle = northAo;
  ctx.fillRect(tile, tile * 1.5, width - tile * 2, 18);

  // 6b. North Crenellated Pale Cobble Cap (y = 2..22)
  drawCobbleRow(ctx, tile * 0.45, 2, width - tile * 0.9, tile * 0.5, palette, 18, rng);

  // 6b-2. Bello's Shop Flanking Stocked Display Shelves & Wall Plaques (in front of north bricks!)
  if (desc.kind === "shop") {
    drawBelloShopNorthWallShelves(ctx, desc);
  }

  // 6c. East & West Walls (0.5-tile outer void + 0.5-tile chunky vertical cobble rim + subtle inner AO)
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

  // Subtle side-wall floor AO strips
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

  // 6d. South Wall Cutaway Cap (thin 0.5-tile pale cobble strip that NEVER obscures player feet!)
  ctx.fillStyle = palette.outerVoid;
  ctx.fillRect(0, height - tile * 0.42, width, tile * 0.42);
  drawCobbleRow(ctx, tile * 0.45, height - tile, width - tile * 0.9, tile * 0.58, palette, 18, rng);

  // 7. Interior 2.5D Stone Pillars (Dark recessed top + chunky individual cobble rim + brick facade + AO, ref-05)
  for (const pillar of desc.pillars) {
    const px = pillar.col * tile;
    const py = pillar.row * tile;
    const pw = pillar.w * tile;
    const ph = pillar.h * tile;
    const facadeH = Math.min(ph * 0.48, tile * 0.9);
    const capH = ph - facadeH;

    // Grounded ambient occlusion shadow south & east of pillar base
    const pShadow = ctx.createLinearGradient(0, py + ph, 0, py + ph + 14);
    pShadow.addColorStop(0, "rgba(8, 5, 8, 0.62)");
    pShadow.addColorStop(1, "rgba(8, 5, 8, 0)");
    ctx.fillStyle = pShadow;
    ctx.fillRect(px + 3, py + ph, pw + 3, 14);

    // Dark recessed stone center top
    ctx.fillStyle = palette.capRecess;
    ctx.fillRect(px, py, pw, capH);

    // Chunky pale cobble blocks framing all 4 edges of pillar top (ZERO "TV screen" flat lines!)
    const rim = 10;
    drawCobbleRow(ctx, px, py, pw, rim, palette, 14, rng);
    drawCobbleRow(ctx, px, py + capH - rim, pw, rim, palette, 14, rng);
    if (capH > rim * 2 + 2) {
      drawCobbleColumn(ctx, px, py + rim, rim, capH - rim * 2, palette, 12, rng);
      drawCobbleColumn(ctx, px + pw - rim, py + rim, rim, capH - rim * 2, palette, 12, rng);
    }

    // Staggered brick south face
    drawBrickFacade(ctx, px, py + capH, pw, facadeH, palette, rng);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.strokeRect(px, py, pw, ph);
  }

  // 8. Static Iron Wall Sconce Brackets & Corner Brazier Bowls (Live Flickering Flames in fxOverlay!)
  drawWallSconceBracket(ctx, tile * 3.5, tile * 1.12);
  drawWallSconceBracket(ctx, width - tile * 3.5, tile * 1.12);
  if (desc.cols >= 26) {
    // Extra flanking sconces in wide Boss Rooms
    drawWallSconceBracket(ctx, tile * 8.5, tile * 1.12);
    drawWallSconceBracket(ctx, width - tile * 8.5, tile * 1.12);
  }
  // Standing corner iron braziers tucked cleanly near south-west & south-east corners
  if (desc.kind !== "shop") {
    drawStandingBrazierBase(ctx, tile * 1.55, height - tile * 1.55);
    drawStandingBrazierBase(ctx, width - tile * 1.55, height - tile * 1.55);
  }

  // 9. Recessed Chamber Elevator (Boss Room)
  if (desc.hasElevator) {
    drawChamberElevator(ctx, centerX, tile * 1.5 + 68, desc.elevatorOpen);
  }

  // 10. Secret Wall cracks / blasted alcove
  if (desc.secretWall) {
    drawSecretWallMark(ctx, desc.secretWall, width, height, tile);
  }

  // 11. Doors (Flush Stone Gargoyle Lintels, Portcullis Bars, Horned Skull Boss Gate)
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
    // Baked +4px outer glow margin per side replaces per-frame fxOverlay drawCircle halos
    const bodyR = kind === "enemy-large" ? 14 : 9;
    const size = kind === "enemy-large" ? 38 : 28;
    const outerColor =
      kind === "enemy-orange" ? "#FF7B14" : kind === "enemy-magenta" ? "#FF32D2" : "#FF1E32";
    const glowInner =
      kind === "enemy-orange"
        ? "rgba(255, 123, 20, 0.56)"
        : kind === "enemy-magenta"
          ? "rgba(255, 50, 210, 0.56)"
          : "rgba(255, 30, 50, 0.58)";
    const glowMid =
      kind === "enemy-orange"
        ? "rgba(255, 128, 20, 0.26)"
        : kind === "enemy-magenta"
          ? "rgba(255, 56, 212, 0.26)"
          : "rgba(255, 24, 44, 0.28)";
    const glowZero =
      kind === "enemy-orange"
        ? "rgba(255, 123, 20, 0)"
        : kind === "enemy-magenta"
          ? "rgba(255, 50, 210, 0)"
          : "rgba(255, 20, 40, 0)";
    canvas = createCrispCanvas({
      width: size,
      height: size,
      cache: true,
      draw(ctx) {
        const c = size * 0.5;
        const haloR = c - 1;

        // Soft wide outer luminous halo baked into sprite (ref-01 / ref-05 / ref-06)
        const halo = ctx.createRadialGradient(c, c, bodyR * 0.52, c, c, haloR);
        halo.addColorStop(0, glowInner);
        halo.addColorStop(0.5, glowMid);
        halo.addColorStop(1, glowZero);
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(c, c, haloR, 0, Math.PI * 2);
        ctx.fill();

        // Crisp dark contrast contour + vivid neon-crimson rim
        ctx.fillStyle = outerColor;
        ctx.beginPath();
        ctx.arc(c, c, bodyR * 0.72, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = "#2A0408";
        ctx.stroke();

        // Iconic pure hot white center core (~55% of rim radius)
        ctx.fillStyle = "#FFFFFF";
        ctx.beginPath();
        ctx.arc(c, c, bodyR * 0.44, 0, Math.PI * 2);
        ctx.fill();
      },
    });
  } else if (kind === "player-rocket") {
    canvas = createCrispCanvas({
      width: 26,
      height: 14,
      cache: true,
      draw(ctx) {
        // Jagged thruster flame
        ctx.fillStyle = "#FF6A14";
        ctx.beginPath();
        ctx.moveTo(7, 2.5);
        ctx.lineTo(0.5, 7);
        ctx.lineTo(7, 11.5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#FFF284";
        ctx.beginPath();
        ctx.moveTo(7, 4.5);
        ctx.lineTo(3, 7);
        ctx.lineTo(7, 9.5);
        ctx.closePath();
        ctx.fill();
        // Rocket tube body
        traceRoundedRect(ctx, 6, 3, 12, 8, 2);
        ctx.fillStyle = "#5A704E";
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = INK;
        ctx.stroke();
        // Crimson warhead cone
        ctx.fillStyle = "#E82824";
        ctx.beginPath();
        ctx.moveTo(17, 2);
        ctx.lineTo(25, 7);
        ctx.lineTo(17, 12);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      },
    });
  } else if (kind === "player-bolt") {
    canvas = createCrispCanvas({
      width: 24,
      height: 10,
      cache: true,
      draw(ctx) {
        ctx.fillStyle = "#D8E4F2";
        ctx.fillRect(2, 3.5, 14, 3);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1;
        ctx.strokeRect(2, 3.5, 14, 3);
        ctx.fillStyle = "#FFE45C";
        ctx.beginPath();
        ctx.moveTo(15, 1);
        ctx.lineTo(23, 5);
        ctx.lineTo(15, 9);
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = 1.3;
        ctx.stroke();
      },
    });
  } else {
    const outer =
      kind === "player-cyan" ? "#3CE8FF" : kind === "player-magenta" ? "#E854FF" : "#FFBE24";
    const glow =
      kind === "player-cyan"
        ? "rgba(60, 232, 255, 0.35)"
        : kind === "player-magenta"
          ? "rgba(232, 84, 255, 0.35)"
          : "rgba(255, 190, 36, 0.36)";
    const core =
      kind === "player-cyan" ? "#FFFFFF" : kind === "player-magenta" ? "#FFF0FF" : "#FFF8C8";
    canvas = createCrispCanvas({
      width: 18,
      height: 12,
      cache: true,
      draw(ctx) {
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.ellipse(9, 6, 8.5, 5.5, 0, 0, Math.PI * 2);
        ctx.fill();

        traceRoundedRect(ctx, 2, 2.5, 14, 7, 3.5);
        ctx.fillStyle = outer;
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = INK;
        ctx.stroke();

        traceRoundedRect(ctx, 5, 4, 8, 4, 2);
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

  const body = kind === "red" ? "#D82824" : kind === "blue" ? "#2E6ED6" : "#E8B42A";
  const canvas = createCrispCanvas({
    width: 8,
    height: 5,
    cache: true,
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
    cache: true,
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

        ctx.fillStyle = icon === "heart-full" ? "#F01820" : "#241A20";
        ctx.fill();

        if (icon === "heart-half") {
          ctx.save();
          ctx.clip();
          ctx.fillStyle = "#F01820";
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
        ctx.fillStyle = "#445F88";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.fillStyle = "#E8B824";
        ctx.fillRect(10, 7, 4, 9);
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
        ctx.fillStyle = "#26B2E7";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.fillStyle = "#7BE3FF";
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
      ctx.fillStyle = "#E0A800";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.fillStyle = "#B8251E";
      ctx.fillRect(7.5, 14, 9, 4);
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

export type TorchGlowVariant = "sconce" | "brazier-sw" | "brazier-se";

const TORCH_SCONCE_GLOW_W = 192;
const TORCH_SCONCE_GLOW_H = 148;
const BRAZIER_GLOW_SIZE = 144;
const CHEST_SUNBEAM_W = 320;
const CHEST_SUNBEAM_H = 340;

const torchGlowCache = new Map<string, Canvas>();
let chestSunbeamCache: Canvas | null = null;

interface TorchGlowRgb {
  readonly core: readonly [number, number, number];
  readonly mid: readonly [number, number, number];
  readonly outer: readonly [number, number, number];
  readonly peakAlpha: number;
}

const TORCH_GLOW_PALETTE: Readonly<Record<ChamberNumber, TorchGlowRgb>> = {
  1: { core: [255, 208, 102], mid: [255, 146, 36], outer: [214, 92, 16], peakAlpha: 0.34 },
  2: { core: [172, 246, 255], mid: [66, 214, 255], outer: [24, 134, 220], peakAlpha: 0.34 },
  3: { core: [255, 186, 76], mid: [255, 102, 24], outer: [194, 48, 14], peakAlpha: 0.36 },
};

function rgbaStr(rgb: readonly [number, number, number], alpha: number): string {
  return `rgba(${String(rgb[0])}, ${String(rgb[1])}, ${String(rgb[2])}, ${alpha.toFixed(4)})`;
}

/**
 * Returns a cached soft multi-stop radial-gradient torch or corner-brazier light pool canvas.
 * Clipped strictly to the room interior wall edges so light never bleeds into the outer void.
 */
export function getTorchGlowCanvas(chamber: ChamberNumber, variant: TorchGlowVariant): Canvas {
  const key = `${String(chamber)}|${variant}`;
  const existing = torchGlowCache.get(key);
  if (existing) {
    return existing;
  }

  const pal = TORCH_GLOW_PALETTE[chamber];
  const isSconce = variant === "sconce";
  const w = isSconce ? TORCH_SCONCE_GLOW_W : BRAZIER_GLOW_SIZE;
  const h = isSconce ? TORCH_SCONCE_GLOW_H : BRAZIER_GLOW_SIZE;

  const canvas = createCrispCanvas({
    width: w,
    height: h,
    quality: 1,
    cache: true,
    draw(ctx) {
      ctx.clearRect(0, 0, w, h);

      if (isSconce) {
        const cx = w * 0.5;
        // 1. Soft warm floor-wash glow descending below the brick sconce
        const floorGrad = ctx.createRadialGradient(cx, 54, 4, cx, 54, 92);
        floorGrad.addColorStop(0, rgbaStr(pal.mid, pal.peakAlpha * 0.62));
        floorGrad.addColorStop(0.24, rgbaStr(pal.mid, pal.peakAlpha * 0.42));
        floorGrad.addColorStop(0.48, rgbaStr(pal.outer, pal.peakAlpha * 0.21));
        floorGrad.addColorStop(0.72, rgbaStr(pal.outer, pal.peakAlpha * 0.07));
        floorGrad.addColorStop(0.9, rgbaStr(pal.outer, pal.peakAlpha * 0.015));
        floorGrad.addColorStop(1, rgbaStr(pal.outer, 0));
        ctx.fillStyle = floorGrad;
        ctx.fillRect(0, 0, w, h);

        // 2. Concentrated warm flame halo kissing the terracotta brick wall right around sconce
        const wallGrad = ctx.createRadialGradient(cx, 24, 2, cx, 24, 72);
        wallGrad.addColorStop(0, rgbaStr(pal.core, pal.peakAlpha * 0.85));
        wallGrad.addColorStop(0.22, rgbaStr(pal.mid, pal.peakAlpha * 0.52));
        wallGrad.addColorStop(0.5, rgbaStr(pal.outer, pal.peakAlpha * 0.22));
        wallGrad.addColorStop(0.78, rgbaStr(pal.outer, pal.peakAlpha * 0.055));
        wallGrad.addColorStop(1, rgbaStr(pal.outer, 0));
        ctx.fillStyle = wallGrad;
        ctx.fillRect(0, 0, w, h);

        // 3. Feather the very top 10px smoothly to zero at the north brick-to-cap seam
        ctx.save();
        ctx.globalCompositeOperation = "destination-in";
        const topFade = ctx.createLinearGradient(0, 0, 0, h);
        topFade.addColorStop(0, "rgba(255, 255, 255, 0)");
        topFade.addColorStop(0.08, "rgba(255, 255, 255, 1)");
        topFade.addColorStop(1, "rgba(255, 255, 255, 1)");
        ctx.fillStyle = topFade;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
        return;
      }

      // Corner standing brazier: canvas bounds align directly with the interior corner walls
      // (x >= tile, y <= height - tile), mathematically guaranteeing zero outer-void spill.
      const gx = variant === "brazier-sw" ? 22 : w - 22;
      const gy = h - 25;
      const brazierGrad = ctx.createRadialGradient(gx, gy, 3, gx, gy, 114);
      brazierGrad.addColorStop(0, rgbaStr(pal.core, pal.peakAlpha * 0.96));
      brazierGrad.addColorStop(0.18, rgbaStr(pal.mid, pal.peakAlpha * 0.68));
      brazierGrad.addColorStop(0.4, rgbaStr(pal.mid, pal.peakAlpha * 0.38));
      brazierGrad.addColorStop(0.64, rgbaStr(pal.outer, pal.peakAlpha * 0.15));
      brazierGrad.addColorStop(0.84, rgbaStr(pal.outer, pal.peakAlpha * 0.038));
      brazierGrad.addColorStop(1, rgbaStr(pal.outer, 0));
      ctx.fillStyle = brazierGrad;
      ctx.fillRect(0, 0, w, h);
    },
  });

  torchGlowCache.set(key, canvas);
  return canvas;
}

export function evictTorchGlowsExcept(chamber: ChamberNumber): void {
  const keepPrefix = `${String(chamber)}|`;
  for (const key of torchGlowCache.keys()) {
    if (!key.startsWith(keepPrefix)) {
      torchGlowCache.delete(key);
    }
  }
}

/**
 * Returns a cached smooth tapered volumetric sunbeam canvas for Chest Rooms (ref-08),
 * using layered feathered trapezoids + lengthwise gradient + soft golden dais halo.
 */
export function getChestSunbeamCanvas(): Canvas {
  if (chestSunbeamCache) {
    return chestSunbeamCache;
  }

  const w = CHEST_SUNBEAM_W;
  const h = CHEST_SUNBEAM_H;
  const topX = 204;
  const topY = 0;
  const botX = 120;
  const botY = 278;
  const chestX = 120;
  const chestY = 260;

  const canvas = createCrispCanvas({
    width: w,
    height: h,
    quality: 1,
    cache: true,
    draw(ctx) {
      ctx.clearRect(0, 0, w, h);

      const dx = botX - topX;
      const dy = botY - topY;
      const beamLen = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx) - Math.PI * 0.5;

      // 1. Smooth Gaussian-feathered tapered volumetric shaft (14 nested trapezoids -> zero scallops!)
      ctx.save();
      ctx.translate(topX, topY);
      ctx.rotate(angle);

      const beamGrad = ctx.createLinearGradient(0, 0, 0, beamLen);
      beamGrad.addColorStop(0, "rgba(255, 240, 184, 0)");
      beamGrad.addColorStop(0.12, "rgba(255, 242, 192, 0.014)");
      beamGrad.addColorStop(0.5, "rgba(255, 246, 206, 0.017)");
      beamGrad.addColorStop(0.84, "rgba(255, 250, 220, 0.018)");
      beamGrad.addColorStop(0.95, "rgba(255, 244, 198, 0.008)");
      beamGrad.addColorStop(1, "rgba(255, 236, 174, 0)");
      ctx.fillStyle = beamGrad;

      const layers = 14;
      for (let k = layers; k >= 1; k -= 1) {
        const u = k / layers;
        const topHalf = 28 * u;
        const botHalf = 68 * u;
        ctx.beginPath();
        ctx.moveTo(-topHalf, 0);
        ctx.lineTo(topHalf, 0);
        ctx.lineTo(botHalf, beamLen);
        ctx.lineTo(-botHalf, beamLen);
        ctx.closePath();
        ctx.fill();
      }

      // Subtle interior golden god-ray filaments for realistic dusty shaft depth
      const rayGrad = ctx.createLinearGradient(0, 0, 0, beamLen);
      rayGrad.addColorStop(0, "rgba(255, 252, 226, 0)");
      rayGrad.addColorStop(0.2, "rgba(255, 252, 226, 0.032)");
      rayGrad.addColorStop(0.75, "rgba(255, 252, 226, 0.038)");
      rayGrad.addColorStop(1, "rgba(255, 248, 210, 0)");
      ctx.fillStyle = rayGrad;

      const filaments: readonly (readonly [number, number, number, number])[] = [
        [-9, 3, -24, 10],
        [4, 4, 12, 13],
      ];
      for (const [topOff, topW, botOff, botW] of filaments) {
        ctx.beginPath();
        ctx.moveTo(topOff - topW, 0);
        ctx.lineTo(topOff + topW, 0);
        ctx.lineTo(botOff + botW, beamLen * 0.96);
        ctx.lineTo(botOff - botW, beamLen * 0.96);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // 2. Soft golden radial pool kissing the raised stone chest dais
      const daisGlow = ctx.createRadialGradient(chestX, chestY + 2, 6, chestX, chestY + 2, 82);
      daisGlow.addColorStop(0, "rgba(255, 250, 220, 0.19)");
      daisGlow.addColorStop(0.32, "rgba(255, 240, 184, 0.12)");
      daisGlow.addColorStop(0.64, "rgba(255, 224, 146, 0.045)");
      daisGlow.addColorStop(1, "rgba(255, 204, 112, 0)");
      ctx.fillStyle = daisGlow;
      ctx.beginPath();
      ctx.arc(chestX, chestY + 2, 82, 0, Math.PI * 2);
      ctx.fill();
    },
  });

  chestSunbeamCache = canvas;
  return canvas;
}

export function releaseChestSunbeamCache(): void {
  chestSunbeamCache = null;
}

export function clearGungeonArtCaches(): void {
  bulletCache.clear();
  casingCache.clear();
  hudIconCache.clear();
  hitFlashCache.clear();
  outlineCache.clear();
  torchGlowCache.clear();
  chestSunbeamCache = null;
}
