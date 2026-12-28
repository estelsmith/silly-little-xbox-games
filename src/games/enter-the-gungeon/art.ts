import { Canvas, type Graphic } from "excalibur";
import {
  createManagedSpriteSheet,
  selectAnimationFrameIndex,
  type ManagedSpriteSheet,
} from "../../shared/spriteAssets.ts";
import { createCrispCanvas, traceRoundedRect } from "../../shared/ui.ts";
import {
  BOSSES_ASSET,
  BOSS_PORTRAITS_ASSET,
  GUNDEAD_ASSET,
  GUNGEONEERS_ASSET,
  GUNS_ASSET,
  ITEMS_ASSET,
  PICKUPS_ASSET,
  PROPS_ASSET,
  VFX_ASSET,
} from "./assets/assets.generated.ts";
import {
  drawNonRectRoomShell,
  getBiomePalette,
  type BiomePalette,
  type RoomRenderDescriptor,
} from "./biomeArt.ts";
import type {
  ActiveItemId,
  BossEncounterId,
  BossKind,
  ChamberNumber,
  EnemyKind,
  Facing6,
  GunId,
  GungeoneerId,
  PassiveId,
} from "./types.ts";

export type { RoomRenderDescriptor };

export type GungeoneerArtKey = GungeoneerId;
export type EnemyArtKey = EnemyKind;
export type BossArtKey = BossKind;
export type GunArtKey = GunId;

export type EnemySpritePose = "idle" | "walk" | "attack" | "corpse" | "closed" | "skull";
export type BossSpritePose = "idle" | "walk" | "attack" | "leap" | "ball" | "heart";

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
  | "junk"
  | "chest-mimic-blink"
  | "shrine-dice"
  | "shrine-angel"
  | "shrine-cleanse"
  | "npc-sell-creep"
  | "npc-cursula"
  | "breach-orb-table"
  | "breach-couch"
  | "breach-ox-stand"
  | "chest-statue";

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
  | "dog-run"
  | "hegemony-credit"
  | "curse-skull"
  | "synergy-arrow"
  | "dog-bark"
  | "dog-dig";

export type VfxArtKey =
  | "fireball-0"
  | "fireball-1"
  | "fireball-2"
  | "fireball-3"
  | "smoke-0"
  | "smoke-1"
  | "smoke-2"
  | "goop-fire"
  | "goop-water"
  | "goop-poison"
  | "goop-oil"
  | "goop-electric"
  | "spark-0"
  | "spark-1"
  | "mag-brass"
  | "mag-red"
  | "mag-blue"
  | "dust-0"
  | "dust-1"
  | "slash-0"
  | "slash-1";

export type BulletArtKind =
  | "enemy-red"
  | "enemy-orange"
  | "enemy-magenta"
  | "enemy-large"
  | "enemy-jammed"
  | "player-brass"
  | "player-cyan"
  | "player-magenta"
  | "player-rocket"
  | "player-bolt"
  | "player-charge"
  | "player-electric"
  | "player-thrown-gun"
  | "player-sword-beam";

export type ShellCasingArtKind = "brass" | "red" | "blue";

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
  pinhead: "#3C7A3C",
  "rubber-kin": "#646E82",
  spent: "#78726C",
  cubulon: "#D44848",
  "lead-maiden": "#52586A",
  "veteran-kin": "#9A6228",
  "sniper-shell": "#7A2430",
  "phaser-spider": "#6E38A8",
  shelleton: "#DCD4C0",
  "chest-mimic": "#8C5228",
  beadie: "#648C48",
  "dragun-knife": "#C0CAD8",
};

const BOSS_FALLBACK_COLORS: Readonly<Record<BossArtKey, string>> = {
  "bullet-king": "#ED9500",
  "trigger-smiley": "#F0B828",
  "trigger-shades": "#C89828",
  "gatling-gull": "#3E497A",
  beholster: "#5A8A4E",
  gorgun: "#3E8C7A",
  cannonbalrog: "#4C4E5A",
  "kill-pillar": "#6A5A78",
  "high-dragun": "#B82420",
};

const BOSS_PORTRAIT_FALLBACK_COLORS: Readonly<Record<BossEncounterId, string>> = {
  "bullet-king": "#D99418",
  "trigger-twins": "#E0AC28",
  "gatling-gull": "#4B5A92",
  beholster: "#4B7E42",
  gorgun: "#307A6E",
  cannonbalrog: "#4A4E5C",
  "kill-pillars": "#64527A",
  "high-dragun": "#B8201C",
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
  "chest-mimic-blink": "#A64428",
  "shrine-dice": "#C89B42",
  "shrine-angel": "#88C8E8",
  "shrine-cleanse": "#A864D8",
  "npc-sell-creep": "#3E6B4A",
  "npc-cursula": "#74308E",
  "breach-orb-table": "#38B8F8",
  "breach-couch": "#2C44B8",
  "breach-ox-stand": "#7A5230",
  "chest-statue": "#646C7E",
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
  "demon-head": "#C83224",
  "proton-backpack": "#38A8F0",
  flamethrower: "#E06A22",
  "mega-douser": "#34B8F0",
  megahand: "#2C7CE8",
  railgun: "#6880A0",
  blasphemy: "#C8DCE8",
  casey: "#B8844A",
  magnum: "#A4B0C2",
  thompson: "#6C4C34",
  "sniper-rifle": "#4A5648",
  "shock-rifle": "#38D8F8",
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
  "hegemony-credit": "#4ADE80",
  "curse-skull": "#A855F7",
  "synergy-arrow": "#38BDF8",
  "dog-bark": "#E59A3A",
  "dog-dig": "#D98829",
};

const ACTIVE_FALLBACK_COLORS: Readonly<Record<ActiveItemId, string>> = {
  "supply-drop": "#3B82F6",
  "trusty-lockpicks": "#CBD5E1",
  molotov: "#F97316",
  medkit: "#EF4444",
  "potion-of-lead-skin": "#94A3B8",
  bomb: "#475569",
  "ice-cube": "#60D8FF",
  "double-vision": "#D97706",
  "elder-blank": "#38BDF8",
  "chaff-grenade": "#9CA3AF",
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
  "table-tech-sight": "#38BDF8",
  "table-tech-rage": "#EF4444",
  "homing-bullets": "#A855F7",
  "heavy-bullets": "#64748B",
  "frost-bullets": "#67E8F9",
  "battery-bullets": "#38BDF8",
  "alpha-bullets": "#F59E0B",
  "cursed-bullets": "#9333EA",
  junk: "#8B7355",
};

const VFX_FALLBACK_COLORS: Readonly<Record<VfxArtKey, string>> = {
  "fireball-0": "#FFF2A0",
  "fireball-1": "#FF9818",
  "fireball-2": "#E83814",
  "fireball-3": "#7C2014",
  "smoke-0": "#94A3B8",
  "smoke-1": "#64748B",
  "smoke-2": "#475569",
  "goop-fire": "#FF6A14",
  "goop-water": "#38BDF8",
  "goop-poison": "#4ADE80",
  "goop-oil": "#1E1B26",
  "goop-electric": "#67E8F9",
  "spark-0": "#FFE45C",
  "spark-1": "#FF9A28",
  "mag-brass": "#E8B42A",
  "mag-red": "#D82824",
  "mag-blue": "#2E6ED6",
  "dust-0": "#B8C0CC",
  "dust-1": "#8C96A6",
  "slash-0": "#E0F8FF",
  "slash-1": "#38BDF8",
};

const hitFlashCache = new Map<string, Canvas>();
const outlineCache = new Map<string, Canvas>();

function isEnemyKind(kind: EnemyArtKey | BossArtKey): kind is EnemyArtKey {
  return kind in ENEMY_FALLBACK_COLORS;
}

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
  private readonly bossPortraits: ManagedSpriteSheet;
  private readonly props: ManagedSpriteSheet;
  private readonly guns: ManagedSpriteSheet;
  private readonly pickups: ManagedSpriteSheet;
  private readonly items: ManagedSpriteSheet;
  private readonly vfx: ManagedSpriteSheet;
  private readonly allSheets: readonly ManagedSpriteSheet[];
  private readonly fallbackCache = new Map<string, Canvas>();
  private fallbackClearedAfterLoad = false;

  constructor() {
    this.gungeoneers = createManagedSpriteSheet(GUNGEONEERS_ASSET);
    this.gundead = createManagedSpriteSheet(GUNDEAD_ASSET);
    this.bosses = createManagedSpriteSheet(BOSSES_ASSET);
    this.bossPortraits = createManagedSpriteSheet(BOSS_PORTRAITS_ASSET);
    this.props = createManagedSpriteSheet(PROPS_ASSET);
    this.guns = createManagedSpriteSheet(GUNS_ASSET);
    this.pickups = createManagedSpriteSheet(PICKUPS_ASSET);
    this.items = createManagedSpriteSheet(ITEMS_ASSET);
    this.vfx = createManagedSpriteSheet(VFX_ASSET);
    this.allSheets = [
      this.gungeoneers,
      this.gundead,
      this.bosses,
      this.bossPortraits,
      this.props,
      this.guns,
      this.pickups,
      this.items,
      this.vfx,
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

  getGungeoneerSprite(
    id: GungeoneerArtKey,
    facing6: Facing6,
    moving: boolean,
    rolling: boolean,
    frameIdx: number,
    flashWhite = false,
  ): Graphic {
    const safeIdx = Math.abs(Math.floor(frameIdx));
    const isNorth = facing6 === "n" || facing6 === "ne" || facing6 === "nw";
    const isSideSouth = facing6 === "se" || facing6 === "sw";

    let frameName: string;
    if (rolling) {
      frameName = isNorth
        ? `${id}-roll-b-${String(safeIdx % 2)}`
        : `${id}-roll-f-${String(safeIdx % 2)}`;
    } else if (!moving) {
      frameName = isNorth
        ? `${id}-walk-b-${String(safeIdx % 2)}`
        : `${id}-idle-${String(safeIdx % 2)}`;
    } else if (isNorth) {
      frameName = `${id}-walk-b-${String(safeIdx % 4)}`;
    } else if (isSideSouth) {
      frameName = `${id}-walk-s-${String(safeIdx % 2)}`;
    } else {
      frameName = `${id}-walk-f-${String(safeIdx % 4)}`;
    }

    if (flashWhite) {
      const idx = Math.max(0, GUNGEONEERS_ASSET.frameNames.indexOf(frameName));
      return getOrCreateSilhouetteHitFlash(this.gungeoneers, idx, 10);
    }

    const sprite = this.gungeoneers.getFrameSpriteByName(frameName);
    if (sprite) {
      return sprite;
    }
    return this.getCachedFallback(`gungeoneer:${id}:${rolling ? "r" : isNorth ? "n" : "s"}`, () =>
      createSolidSilhouetteCanvas(36, 42, GUNGEONEER_FALLBACK_COLORS[id], INK, 10),
    );
  }

  getGungeoneerGraphic(
    id: GungeoneerArtKey,
    running: boolean,
    elapsedSec: number,
    flashWhite = false,
    facingNorth = false,
    rolling = false,
    facing6?: Facing6,
  ): Graphic {
    if (facing6 !== undefined) {
      const fps = rolling ? 8 : running ? (facing6 === "se" || facing6 === "sw" ? 8 : 10) : 3;
      const frameIdx = Math.floor(Math.max(0, elapsedSec) * fps);
      return this.getGungeoneerSprite(id, facing6, running, rolling, frameIdx, flashWhite);
    }

    const animName = rolling
      ? facingNorth
        ? `${id}-roll-back`
        : `${id}-roll-front`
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

  getEnemySprite(
    kind: EnemyArtKey,
    pose: EnemySpritePose,
    frameIdx: number,
    flashWhite = false,
  ): Graphic {
    const safeIdx = Math.abs(Math.floor(frameIdx));
    let frameName: string;
    if (pose === "closed" && kind === "lead-maiden") {
      frameName = "lead-maiden-closed";
    } else if (pose === "skull" && kind === "shelleton") {
      frameName = "shelleton-skull";
    } else if (pose === "corpse") {
      frameName = `${kind}-corpse`;
    } else if (pose === "attack") {
      frameName = `${kind}-attack`;
    } else {
      frameName = `${kind}-${String(safeIdx % 2)}`;
    }

    if (flashWhite) {
      const idx = Math.max(0, GUNDEAD_ASSET.frameNames.indexOf(frameName));
      return getOrCreateSilhouetteHitFlash(this.gundead, idx, 10);
    }

    const sprite = this.gundead.getFrameSpriteByName(frameName);
    if (sprite) {
      return sprite;
    }
    return this.getCachedFallback(`enemy:${kind}:${pose}`, () =>
      createSolidSilhouetteCanvas(36, 42, ENEMY_FALLBACK_COLORS[kind], INK, 10),
    );
  }

  getEnemyCorpseSprite(kind: EnemyArtKey | BossArtKey): Graphic {
    if (isEnemyKind(kind)) {
      return this.getEnemySprite(kind, "corpse", 0, false);
    }
    const sprite = this.bosses.getFrameSpriteByName(`${kind}-0`);
    if (sprite) {
      return sprite;
    }
    return this.getCachedFallback(`boss-corpse:${kind}`, () =>
      createSolidSilhouetteCanvas(80, 84, BOSS_FALLBACK_COLORS[kind], INK, 16),
    );
  }

  getEnemyGraphic(
    id: EnemyArtKey,
    elapsedSec: number,
    flashWhite = false,
    pose?: EnemySpritePose,
  ): Graphic {
    if (pose !== undefined) {
      const frameIdx = Math.floor(Math.max(0, elapsedSec) * 6);
      return this.getEnemySprite(id, pose, frameIdx, flashWhite);
    }

    if (flashWhite) {
      const anim = GUNDEAD_ASSET.animations[id];
      const frameIdx = anim ? selectAnimationFrameIndex(anim, elapsedSec) : 0;
      return getOrCreateSilhouetteHitFlash(this.gundead, frameIdx, 10);
    }

    const sprite = this.gundead.getAnimationSprite(id, elapsedSec);
    if (sprite) {
      return sprite;
    }
    return this.getCachedFallback(`enemy:${id}`, () =>
      createSolidSilhouetteCanvas(36, 42, ENEMY_FALLBACK_COLORS[id], INK, 10),
    );
  }

  getBossSprite(
    kind: BossArtKey,
    pose: BossSpritePose,
    frameIdx: number,
    flashWhite = false,
  ): Graphic {
    const safeIdx = Math.abs(Math.floor(frameIdx));
    let frameName: string;
    if (pose === "leap" && kind === "gatling-gull") {
      frameName = "gatling-gull-leap";
    } else if (pose === "ball" && kind === "cannonbalrog") {
      frameName = "cannonbalrog-ball";
    } else if (pose === "heart" && kind === "high-dragun") {
      frameName = "high-dragun-heart";
    } else if (pose === "attack") {
      frameName = `${kind}-attack`;
    } else {
      frameName = `${kind}-${String(safeIdx % 2)}`;
    }

    if (flashWhite) {
      const idx = Math.max(0, BOSSES_ASSET.frameNames.indexOf(frameName));
      return getOrCreateSilhouetteHitFlash(this.bosses, idx, 16);
    }

    const sprite = this.bosses.getFrameSpriteByName(frameName);
    if (sprite) {
      return sprite;
    }
    return this.getCachedFallback(`boss:${kind}:${pose}`, () =>
      createSolidSilhouetteCanvas(80, 84, BOSS_FALLBACK_COLORS[kind], INK, 16),
    );
  }

  getBossGraphic(
    id: BossArtKey,
    flashWhite = false,
    elapsedSec = 0,
    pose?: BossSpritePose,
  ): Graphic {
    if (pose !== undefined) {
      const frameIdx = Math.floor(Math.max(0, elapsedSec) * 6);
      return this.getBossSprite(id, pose, frameIdx, flashWhite);
    }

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

  getBossPortraitSprite(encounterId: BossEncounterId): Graphic {
    const sprite = this.bossPortraits.getFrameSpriteByName(`portrait-${encounterId}`);
    if (sprite) {
      return sprite;
    }
    return this.getCachedFallback(`boss-portrait:${encounterId}`, () =>
      createSolidSilhouetteCanvas(112, 112, BOSS_PORTRAIT_FALLBACK_COLORS[encounterId], INK, 12),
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

  getPropSprite(id: PropArtKey): Graphic {
    return this.getPropGraphic(id);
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

  getGunSprite(id: GunArtKey): Graphic {
    return this.getGunGraphic(id);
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

  getPickupSprite(id: PickupArtKey): Graphic {
    return this.getPickupGraphic(id);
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

  getActiveItemSprite(id: ActiveItemId): Graphic {
    return this.getActiveItemGraphic(id);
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

  getPassiveItemSprite(id: PassiveId | "junk"): Graphic {
    return this.getPassiveItemGraphic(id);
  }

  getVfxSprite(frameName: VfxArtKey): Graphic {
    const sprite = this.vfx.getFrameSpriteByName(frameName);
    if (sprite) {
      return sprite;
    }
    return this.getCachedFallback(`vfx:${frameName}`, () =>
      createSolidSilhouetteCanvas(32, 32, VFX_FALLBACK_COLORS[frameName], INK, 8),
    );
  }

  getCompanionGraphic(
    moving: boolean,
    elapsedSec: number,
    state?: "idle" | "run" | "bark" | "dig",
  ): Graphic {
    const animName =
      state === "bark"
        ? "dog-bark"
        : state === "dig"
          ? "dog-dig"
          : state === "run" || (state === undefined && moving)
            ? "dog-run"
            : "dog-idle";
    const sprite = this.pickups.getAnimationSprite(animName, elapsedSec);
    if (sprite) {
      return sprite;
    }
    return this.getCachedFallback(`companion:${animName}`, () =>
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
// 5-Biome 2.5D Room Canvas Entry Point (Delegates to biomeArt.ts)
// ============================================================================

export function drawRoomCanvas(ctx: CanvasRenderingContext2D, desc: RoomRenderDescriptor): void {
  const palette: BiomePalette = getBiomePalette(desc.chamber);
  drawNonRectRoomShell(ctx, desc, palette);
}

// ============================================================================
// Cached Procedural Projectile & Shell Casing Canvases
// ============================================================================

const bulletCache = new Map<BulletArtKind, Canvas>();
const casingCache = new Map<ShellCasingArtKind, Canvas>();

export function createBulletGraphic(kind: BulletArtKind): Canvas {
  const existing = bulletCache.get(kind);
  if (existing) {
    return existing;
  }

  let canvas: Canvas;
  if (kind === "enemy-jammed") {
    // Iconic Enter the Gungeon Jammed Bullet: dark obsidian core + searing crimson-scarlet glow!
    const bodyR = 10.5;
    const size = 32;
    canvas = createCrispCanvas({
      width: size,
      height: size,
      cache: true,
      draw(ctx) {
        const c = size * 0.5;
        const haloR = c - 1;
        const halo = ctx.createRadialGradient(c, c, bodyR * 0.45, c, c, haloR);
        halo.addColorStop(0, "rgba(255, 20, 44, 0.72)");
        halo.addColorStop(0.5, "rgba(180, 12, 36, 0.36)");
        halo.addColorStop(1, "rgba(120, 4, 24, 0)");
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(c, c, haloR, 0, Math.PI * 2);
        ctx.fill();

        // Vivid cursed crimson outer rim
        ctx.fillStyle = "#FF1830";
        ctx.beginPath();
        ctx.arc(c, c, bodyR * 0.76, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = "#180206";
        ctx.stroke();

        // Dark cursed black-violet center core (distinguishes Jammed full-heart bullets at a glance!)
        ctx.fillStyle = "#14040A";
        ctx.beginPath();
        ctx.arc(c, c, bodyR * 0.48, 0, Math.PI * 2);
        ctx.fill();

        // Tiny hot crimson ember glint inside dark core
        ctx.fillStyle = "#FF4860";
        ctx.fillRect(c - 2, c - 2, 2.5, 2.5);
      },
    });
  } else if (
    kind === "enemy-red" ||
    kind === "enemy-orange" ||
    kind === "enemy-magenta" ||
    kind === "enemy-large"
  ) {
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

        const halo = ctx.createRadialGradient(c, c, bodyR * 0.52, c, c, haloR);
        halo.addColorStop(0, glowInner);
        halo.addColorStop(0.5, glowMid);
        halo.addColorStop(1, glowZero);
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(c, c, haloR, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = outerColor;
        ctx.beginPath();
        ctx.arc(c, c, bodyR * 0.72, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = "#2A0408";
        ctx.stroke();

        ctx.fillStyle = "#FFFFFF";
        ctx.beginPath();
        ctx.arc(c, c, bodyR * 0.44, 0, Math.PI * 2);
        ctx.fill();
      },
    });
  } else if (kind === "player-charge") {
    // Oversized luminous cyan-gold Megahand / charge plasma orb
    canvas = createCrispCanvas({
      width: 26,
      height: 26,
      cache: true,
      draw(ctx) {
        const c = 13;
        const halo = ctx.createRadialGradient(c, c, 3, c, c, 12);
        halo.addColorStop(0, "rgba(120, 240, 255, 0.72)");
        halo.addColorStop(0.55, "rgba(56, 189, 248, 0.34)");
        halo.addColorStop(1, "rgba(56, 189, 248, 0)");
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(c, c, 12, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#38D8FF";
        ctx.beginPath();
        ctx.arc(c, c, 8.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.fillStyle = "#FFF8C8";
        ctx.beginPath();
        ctx.arc(c, c, 5, 0, Math.PI * 2);
        ctx.fill();
      },
    });
  } else if (kind === "player-electric") {
    // Crackling high-voltage cyan-white electric arc bolt (Shock Rifle / Railgun)
    canvas = createCrispCanvas({
      width: 24,
      height: 14,
      cache: true,
      draw(ctx) {
        const halo = ctx.createRadialGradient(12, 7, 2, 12, 7, 11);
        halo.addColorStop(0, "rgba(103, 232, 249, 0.65)");
        halo.addColorStop(1, "rgba(56, 189, 248, 0)");
        ctx.fillStyle = halo;
        ctx.fillRect(0, 0, 24, 14);

        ctx.strokeStyle = "#18A8F8";
        ctx.lineWidth = 4.2;
        ctx.lineJoin = "miter";
        ctx.beginPath();
        ctx.moveTo(2, 7);
        ctx.lineTo(8, 3);
        ctx.lineTo(13, 10);
        ctx.lineTo(22, 6);
        ctx.stroke();

        ctx.strokeStyle = "#F0FFFF";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(3, 7);
        ctx.lineTo(8, 3.5);
        ctx.lineTo(13, 9.5);
        ctx.lineTo(21, 6.2);
        ctx.stroke();
      },
    });
  } else if (kind === "player-sword-beam") {
    // Blasphemy full-heart gleaming crescent sword wave
    canvas = createCrispCanvas({
      width: 24,
      height: 24,
      cache: true,
      draw(ctx) {
        ctx.strokeStyle = "rgba(56, 200, 255, 0.55)";
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(10, 12, 9, -Math.PI * 0.44, Math.PI * 0.44);
        ctx.stroke();

        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.arc(11, 12, 9, -Math.PI * 0.42, Math.PI * 0.42);
        ctx.stroke();
      },
    });
  } else if (kind === "player-thrown-gun") {
    // Spinning empty-gun projectile silhouette
    canvas = createCrispCanvas({
      width: 22,
      height: 16,
      cache: true,
      draw(ctx) {
        ctx.fillStyle = INK;
        ctx.fillRect(2, 2, 18, 7);
        ctx.fillRect(3, 7, 7, 7);
        ctx.fillStyle = "#8C98AC";
        ctx.fillRect(3, 3, 16, 5);
        ctx.fillStyle = "#CBD5E1";
        ctx.fillRect(4, 3, 14, 2);
        ctx.fillStyle = "#6E4424";
        ctx.fillRect(4, 8, 5, 5);
      },
    });
  } else if (kind === "player-rocket") {
    canvas = createCrispCanvas({
      width: 26,
      height: 14,
      cache: true,
      draw(ctx) {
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
        traceRoundedRect(ctx, 6, 3, 12, 8, 2);
        ctx.fillStyle = "#5A704E";
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = INK;
        ctx.stroke();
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

export type TorchGlowVariant = "sconce" | "brazier-sw" | "brazier-se";

const TORCH_SCONCE_GLOW_W = 192;
const TORCH_SCONCE_GLOW_H = 148;
const BRAZIER_GLOW_SIZE = 144;
const CHEST_SUNBEAM_W = 320;
const CHEST_SUNBEAM_H = 340;

const torchGlowCache = new Map<string, Canvas>();
let chestSunbeamCache: Canvas | null = null;

function rgbaStr(rgb: readonly [number, number, number], alpha: number): string {
  return `rgba(${String(rgb[0])}, ${String(rgb[1])}, ${String(rgb[2])}, ${alpha.toFixed(4)})`;
}

/**
 * Returns a cached soft multi-stop radial-gradient torch or corner-brazier light pool canvas
 * supporting all 5 Chambers (`1..5`), rendered at `quality: 1` for tight VRAM usage.
 */
export function getTorchGlowCanvas(chamber: ChamberNumber, variant: TorchGlowVariant): Canvas {
  const key = `${String(chamber)}|${variant}`;
  const existing = torchGlowCache.get(key);
  if (existing) {
    return existing;
  }

  const pal = getBiomePalette(chamber).torchGlowRgb;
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
        const floorGrad = ctx.createRadialGradient(cx, 54, 4, cx, 54, 92);
        floorGrad.addColorStop(0, rgbaStr(pal.mid, pal.peakAlpha * 0.62));
        floorGrad.addColorStop(0.24, rgbaStr(pal.mid, pal.peakAlpha * 0.42));
        floorGrad.addColorStop(0.48, rgbaStr(pal.outer, pal.peakAlpha * 0.21));
        floorGrad.addColorStop(0.72, rgbaStr(pal.outer, pal.peakAlpha * 0.07));
        floorGrad.addColorStop(0.9, rgbaStr(pal.outer, pal.peakAlpha * 0.015));
        floorGrad.addColorStop(1, rgbaStr(pal.outer, 0));
        ctx.fillStyle = floorGrad;
        ctx.fillRect(0, 0, w, h);

        const wallGrad = ctx.createRadialGradient(cx, 24, 2, cx, 24, 72);
        wallGrad.addColorStop(0, rgbaStr(pal.core, pal.peakAlpha * 0.85));
        wallGrad.addColorStop(0.22, rgbaStr(pal.mid, pal.peakAlpha * 0.52));
        wallGrad.addColorStop(0.5, rgbaStr(pal.outer, pal.peakAlpha * 0.22));
        wallGrad.addColorStop(0.78, rgbaStr(pal.outer, pal.peakAlpha * 0.055));
        wallGrad.addColorStop(1, rgbaStr(pal.outer, 0));
        ctx.fillStyle = wallGrad;
        ctx.fillRect(0, 0, w, h);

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
 * Returns a cached smooth tapered volumetric sunbeam canvas for Chest Rooms (`ref-08`).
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
  hitFlashCache.clear();
  outlineCache.clear();
  torchGlowCache.clear();
  chestSunbeamCache = null;
}
