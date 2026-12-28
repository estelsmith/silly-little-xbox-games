import {
  Actor,
  Color,
  CoordPlane,
  Sprite,
  vec,
  type Canvas,
  type Graphic,
  type Scene,
  type Subscription,
} from "excalibur";
import type { InputReader } from "../../shared/input.ts";
import { detachNonLabelGraphics, optimizeStaticActor } from "../../shared/poolable.ts";
import type { CompiledSpriteAsset } from "../../shared/spriteAssets.ts";
import {
  UI_FONT_FAMILY,
  createCrispCanvas,
  createDimBackdropActor,
  createUiButton,
  isPrimaryPointerButton,
  traceRoundedRect,
  type UiButtonHandle,
} from "../../shared/ui.ts";
import { drawInlineHintLine, type InlineHintToken } from "../../shared/xboxIcons.ts";
import type { GungeonSpriteAtlas } from "./art.ts";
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
  ACTIVE_ITEMS,
  BOSSES,
  CHEST_RARITY_COLORS,
  ENEMIES,
  GUNGEONEERS,
  GUNS,
  PASSIVES,
  SYNERGIES,
} from "./catalog.ts";
import type { GungeonSimulation } from "./simulation.ts";
import type {
  ActiveItemId,
  AmmonomiconTab,
  BossKind,
  ChestRarity,
  EnemyKind,
  GunId,
  GungeonRecords,
  PassiveId,
  PickupState,
  SynergyDef,
} from "./types.ts";

// ============================================================================
// Lazy Sprite Sheet Image Cache (Zero Idle VRAM, Shared with Overlays)
// ============================================================================

export class SpriteSheetImageCache {
  private readonly atlas: GungeonSpriteAtlas | null;
  private readonly sharedImages = new Map<string, HTMLImageElement>();
  private readonly images = new Map<string, HTMLImageElement>();
  private readonly listeners = new Set<() => void>();
  private unsubAtlasLoaded: (() => void) | null = null;
  private silhouetteCanvas: HTMLCanvasElement | null = null;
  private silhouetteCtx: CanvasRenderingContext2D | null = null;

  constructor(atlas?: GungeonSpriteAtlas) {
    this.atlas = atlas ?? null;
    if (this.atlas) {
      this.unsubAtlasLoaded = this.atlas.onAnyLoaded(() => {
        this.notifyListeners();
      });
    }
  }

  onImageLoaded(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  getLoadedImage(asset: CompiledSpriteAsset): HTMLImageElement | null {
    if (this.atlas) {
      const cachedShared = this.sharedImages.get(asset.id);
      if (cachedShared) {
        const w = cachedShared.naturalWidth || cachedShared.width;
        const h = cachedShared.naturalHeight || cachedShared.height;
        if (w > 0 && h > 0) {
          return cachedShared;
        }
        this.sharedImages.delete(asset.id);
      }

      const atlasSample = this.resolveAtlasSampleGraphic(asset.id);
      if (atlasSample !== undefined) {
        if (atlasSample instanceof Sprite && atlasSample.image.isLoaded) {
          const img = atlasSample.image.image;
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          if (w > 0 && h > 0) {
            this.sharedImages.set(asset.id, img);
            return img;
          }
        }
        // Sheet is owned by GungeonSpriteAtlas; wait for atlas load instead of decoding a duplicate PNG
        return null;
      }
    }

    if (typeof Image === "undefined") {
      return null;
    }
    let img = this.images.get(asset.id);
    if (!img) {
      img = new Image();
      img.decoding = "async";
      img.onload = () => {
        if (this.images.get(asset.id) !== img) {
          return;
        }
        this.notifyListeners();
      };
      img.src = asset.url;
      this.images.set(asset.id, img);
    }
    if (!img.complete) {
      return null;
    }
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    return w > 0 && h > 0 ? img : null;
  }

  private notifyListeners(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private resolveAtlasSampleGraphic(assetId: string): Graphic | undefined {
    const atlas = this.atlas;
    if (!atlas) {
      return undefined;
    }
    switch (assetId) {
      case GUNGEONEERS_ASSET.id:
        return atlas.getGungeoneerSprite("marine", "s", false, false, 0);
      case GUNDEAD_ASSET.id:
        return atlas.getEnemySprite("bullet-kin", "idle", 0);
      case BOSSES_ASSET.id:
        return atlas.getBossSprite("bullet-king", "idle", 0);
      case BOSS_PORTRAITS_ASSET.id:
        return atlas.getBossPortraitSprite("bullet-king");
      case GUNS_ASSET.id:
        return atlas.getGunGraphic("marine-sidearm");
      case PICKUPS_ASSET.id:
        return atlas.getPickupGraphic("heart-full");
      case ITEMS_ASSET.id:
        return atlas.getActiveItemGraphic("supply-drop");
      case PROPS_ASSET.id:
        return atlas.getPropGraphic("table-flat");
      case VFX_ASSET.id:
        return atlas.getVfxSprite("fireball-0");
      default:
        return undefined;
    }
  }

  drawFrame(
    ctx: CanvasRenderingContext2D,
    asset: CompiledSpriteAsset,
    frameName: string,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
    silhouetteColor?: string,
  ): boolean {
    const img = this.getLoadedImage(asset);
    if (!img) {
      return false;
    }
    const idx = asset.frameNames.indexOf(frameName);
    const frameIndex = idx >= 0 ? idx : 0;
    const col = frameIndex % asset.columns;
    const row = Math.floor(frameIndex / asset.columns);
    const sx = col * asset.cellWidth;
    const sy = row * asset.cellHeight;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if (silhouetteColor) {
      const scratch = this.ensureSilhouetteCanvas(asset.cellWidth, asset.cellHeight);
      if (scratch) {
        scratch.ctx.clearRect(0, 0, asset.cellWidth, asset.cellHeight);
        scratch.ctx.imageSmoothingEnabled = false;
        scratch.ctx.globalCompositeOperation = "source-over";
        scratch.ctx.drawImage(
          img,
          sx,
          sy,
          asset.cellWidth,
          asset.cellHeight,
          0,
          0,
          asset.cellWidth,
          asset.cellHeight,
        );
        scratch.ctx.globalCompositeOperation = "source-in";
        scratch.ctx.fillStyle = silhouetteColor;
        scratch.ctx.fillRect(0, 0, asset.cellWidth, asset.cellHeight);
        scratch.ctx.globalCompositeOperation = "source-over";
        ctx.drawImage(
          scratch.canvas,
          0,
          0,
          asset.cellWidth,
          asset.cellHeight,
          Math.round(dx),
          Math.round(dy),
          Math.round(dw),
          Math.round(dh),
        );
        ctx.restore();
        return true;
      }
    }

    ctx.drawImage(
      img,
      sx,
      sy,
      asset.cellWidth,
      asset.cellHeight,
      Math.round(dx),
      Math.round(dy),
      Math.round(dw),
      Math.round(dh),
    );
    ctx.restore();
    return true;
  }

  dispose(): void {
    this.unsubAtlasLoaded?.();
    this.unsubAtlasLoaded = null;
    this.sharedImages.clear();
    for (const img of this.images.values()) {
      img.onload = null;
      img.onerror = null;
    }
    this.images.clear();
    this.listeners.clear();
    this.silhouetteCanvas = null;
    this.silhouetteCtx = null;
  }

  private ensureSilhouetteCanvas(
    w: number,
    h: number,
  ): { readonly canvas: HTMLCanvasElement; readonly ctx: CanvasRenderingContext2D } | null {
    if (typeof document === "undefined") {
      return null;
    }
    if (!this.silhouetteCanvas) {
      const created = document.createElement("canvas");
      created.width = Math.max(64, w);
      created.height = Math.max(64, h);
      const ctx = created.getContext("2d");
      if (!ctx) {
        return null;
      }
      this.silhouetteCanvas = created;
      this.silhouetteCtx = ctx;
    }
    if (this.silhouetteCanvas.width < w) {
      this.silhouetteCanvas.width = w;
    }
    if (this.silhouetteCanvas.height < h) {
      this.silhouetteCanvas.height = h;
    }
    return this.silhouetteCtx ? { canvas: this.silhouetteCanvas, ctx: this.silhouetteCtx } : null;
  }
}

// ============================================================================
// Interactive Pause Ammonomicon Book
// ============================================================================

export interface AmmonomiconUiFoley {
  readonly onHover?: () => void;
  readonly onConfirm?: () => void;
  readonly onCancel?: () => void;
  readonly onPageTurn?: () => void;
}

export interface AmmonomiconCallbacks {
  readonly onClose?: () => void;
  readonly onDropWeapon?: (weaponIndex: number) => boolean;
  readonly onDropActive?: (activeIndex: number) => boolean;
  readonly onDropPassive?: (passiveIndex: number) => boolean;
}

const AMMONOMICON_TABS: readonly AmmonomiconTab[] = [
  "equipment",
  "guns",
  "items",
  "enemies",
  "bosses",
];

interface TabVisualMeta {
  readonly id: AmmonomiconTab;
  readonly label: string;
  readonly fillHex: string;
  readonly activeFillHex: string;
  readonly trimHex: string;
}

const TAB_META: readonly TabVisualMeta[] = [
  {
    id: "equipment",
    label: "EQUIPMENT",
    fillHex: "#8C5812",
    activeFillHex: "#D97706",
    trimHex: "#FDE047",
  },
  {
    id: "guns",
    label: "GUNS",
    fillHex: "#7F1D1D",
    activeFillHex: "#B91C1C",
    trimHex: "#FCA5A5",
  },
  {
    id: "items",
    label: "ITEMS",
    fillHex: "#14532D",
    activeFillHex: "#15803D",
    trimHex: "#86EFAC",
  },
  {
    id: "enemies",
    label: "ENEMIES",
    fillHex: "#4C1D95",
    activeFillHex: "#6D28D9",
    trimHex: "#DDD6FE",
  },
  {
    id: "bosses",
    label: "BOSSES",
    fillHex: "#7C2D12",
    activeFillHex: "#C2410C",
    trimHex: "#FDBA74",
  },
];

const BOOK_W = 1040;
const BOOK_H = 580;

const TAB_START_X = 62;
const TAB_W = 176;
const TAB_GAP = 10;
const TAB_TOP_Y = 4;
const TAB_H = 38;

const GRID_COLS = 6;
const GRID_VISIBLE_ROWS = 5;
const GRID_LEFT = 58;
const GRID_TOP = 114;
const GRID_CELL_W = 68;
const GRID_CELL_H = 68;
const GRID_GAP = 6;

const COLOR_BOOK_DIM = Color.fromRGB(10, 7, 10, 0.84);
const COLOR_DROP_BTN = Color.fromHex("#991B1B");
const COLOR_DROP_BTN_FOCUSED = Color.fromHex("#DC2626");
const COLOR_DROP_BTN_STROKE = Color.fromHex("#FCA5A5");
const COLOR_CLOSE_BTN = Color.fromHex("#4A362C");
const COLOR_CLOSE_BTN_FOCUSED = Color.fromHex("#6E4F40");
const COLOR_CLOSE_BTN_STROKE = Color.fromHex("#D4A44C");

const TIER_LETTERS: Readonly<Record<ChestRarity, string>> = {
  brown: "D",
  blue: "C",
  green: "B",
  red: "A",
  black: "S",
};

const CHAMBER_ROMANS: Readonly<Record<number, string>> = {
  1: "CHAMBER I · KEEP",
  2: "CHAMBER II · PROPER",
  3: "CHAMBER III · MINE",
  4: "CHAMBER IV · HOLLOW",
  5: "CHAMBER V · FORGE",
};

const ALL_GUN_IDS: readonly GunId[] = Object.keys(GUNS) as GunId[];
const ALL_ACTIVE_IDS: readonly ActiveItemId[] = Object.keys(ACTIVE_ITEMS) as ActiveItemId[];
const ALL_PASSIVE_IDS: readonly PassiveId[] = Object.keys(PASSIVES) as PassiveId[];
const ALL_ENEMY_KINDS: readonly EnemyKind[] = Object.keys(ENEMIES) as EnemyKind[];
const ALL_BOSS_KINDS: readonly BossKind[] = Object.keys(BOSSES) as BossKind[];

const HINTS_GAMEPAD_DROP: readonly InlineHintToken[] = [
  { glyph: "LB" },
  " / ",
  { glyph: "RB" },
  " Tabs     ",
  { glyph: "DPAD" },
  " Browse     ",
  { glyph: "A" },
  " Drop     ",
  { glyph: "B" },
  " Close",
];

const HINTS_GAMEPAD_NODROP: readonly InlineHintToken[] = [
  { glyph: "LB" },
  " / ",
  { glyph: "RB" },
  " Tabs     ",
  { glyph: "DPAD" },
  " Browse     ",
  { glyph: "B" },
  " Close",
];

const HINTS_KBM_DROP: readonly InlineHintToken[] = [
  "Q / E  Tabs     ·     Arrows / Click  Browse     ·     Enter  Drop     ·     Esc  Close",
];

const HINTS_KBM_NODROP: readonly InlineHintToken[] = [
  "Q / E  Tabs     ·     Arrows / Click  Browse     ·     Esc  Close",
];

type EntryKind = "gun" | "active" | "passive" | "enemy" | "boss";

interface AmmonomiconEntry {
  readonly id: string;
  readonly entryKind: EntryKind;
  readonly asset: CompiledSpriteAsset;
  readonly frameName: string;
  readonly fallbackColorHex: string;
  readonly name: string;
  readonly tagline: string;
  readonly lore: string;
  readonly tier?: ChestRarity;
  readonly discovered: boolean;
  readonly stats: readonly { readonly label: string; readonly value: string }[];
  readonly synergies: readonly {
    readonly def: SynergyDef;
    readonly active: boolean;
    readonly partnerText: string;
  }[];
  readonly badgeText?: string;
  readonly hasActiveSynergy: boolean;
  readonly dropKind?: "weapon" | "active" | "passive";
  readonly dropSlotIndex?: number;
  readonly droppable: boolean;
}

interface BookRenderState {
  tab: AmmonomiconTab;
  entries: AmmonomiconEntry[];
  selectedIndex: number;
  scrollRow: number;
  discoveredCount: number;
  totalCount: number;
  gamepadConnected: boolean;
  dropNotice: string;
}

function formatSynergyPartners(def: SynergyDef, selfId: string): string {
  const parts: string[] = [];
  if (def.requiredGun && def.requiredGun !== selfId) {
    parts.push(GUNS[def.requiredGun].name);
  }
  for (const pid of def.requiredPassives) {
    if (pid !== selfId) {
      parts.push(PASSIVES[pid].name);
    }
  }
  return parts.length > 0 ? parts.join(" + ") : "Paired Gear";
}

function collectSynergiesForItem(
  itemKind: "gun" | "passive",
  itemId: string,
  activeSynergies: readonly string[],
): { readonly def: SynergyDef; readonly active: boolean; readonly partnerText: string }[] {
  const out: {
    readonly def: SynergyDef;
    readonly active: boolean;
    readonly partnerText: string;
  }[] = [];
  for (const syn of SYNERGIES) {
    const matchesGun = itemKind === "gun" && syn.requiredGun === itemId;
    const matchesPassive =
      itemKind === "passive" && syn.requiredPassives.includes(itemId as PassiveId);
    if (matchesGun || matchesPassive) {
      out.push({
        def: syn,
        active: activeSynergies.includes(syn.id),
        partnerText: formatSynergyPartners(syn, itemId),
      });
    }
  }
  return out;
}

function buildGunEntry(
  gunId: GunId,
  discovered: boolean,
  activeSynergies: readonly string[],
  options?: {
    readonly clip?: number;
    readonly reserve?: number;
    readonly equipped?: boolean;
    readonly slotIndex?: number;
    readonly droppable?: boolean;
  },
): AmmonomiconEntry {
  const def = GUNS[gunId];
  const synergies = collectSynergiesForItem("gun", gunId, activeSynergies);
  const modeLabel =
    def.fireMode === "beam"
      ? "BEAM"
      : def.fireMode === "charge"
        ? "CHARGE"
        : def.fireMode === "melee"
          ? "MELEE"
          : def.pelletCount > 1
            ? `${String(def.pelletCount)}× PELLET`
            : "AUTO";
  const ammoVal = def.infiniteReserve
    ? "INFINITE"
    : options?.reserve !== undefined
      ? `${String(Math.floor(options.reserve))} / ${String(def.maxReserve)}`
      : String(def.maxReserve);
  const clipVal =
    options?.clip !== undefined
      ? `${String(options.clip)} / ${String(def.clipSize)}`
      : String(def.clipSize);
  const stats: { readonly label: string; readonly value: string }[] = [
    { label: "DAMAGE", value: String(def.damage) },
    { label: "CLIP", value: clipVal },
    { label: "AMMO", value: ammoVal },
    { label: "CLASS", value: modeLabel },
  ];
  if (def.curseBonus && def.curseBonus > 0) {
    stats.push({ label: "CURSE", value: `+${String(def.curseBonus)}` });
  }

  return {
    id: gunId,
    entryKind: "gun",
    asset: GUNS_ASSET,
    frameName: gunId,
    fallbackColorHex: CHEST_RARITY_COLORS[def.tier],
    name: def.name,
    tagline: def.subtitle,
    lore: def.lore,
    tier: def.tier,
    discovered,
    stats,
    synergies,
    badgeText: options?.equipped ? "HOLD" : undefined,
    hasActiveSynergy: synergies.some((s) => s.active),
    dropKind: options?.slotIndex !== undefined ? "weapon" : undefined,
    dropSlotIndex: options?.slotIndex,
    droppable: options?.droppable ?? false,
  };
}

function buildActiveEntry(
  itemId: ActiveItemId,
  discovered: boolean,
  options?: {
    readonly chargeCurrent?: number;
    readonly slotIndex?: number;
    readonly droppable?: boolean;
  },
): AmmonomiconEntry {
  const def = ACTIVE_ITEMS[itemId];
  const chargeVal = def.singleUse
    ? "1-USE"
    : options?.chargeCurrent !== undefined
      ? `${String(Math.floor((options.chargeCurrent / Math.max(1, def.chargeMax)) * 100))}%`
      : `${String(def.chargeMax)} DMG`;
  const stats: { readonly label: string; readonly value: string }[] = [
    { label: "TYPE", value: "ACTIVE" },
    { label: "CHARGE", value: chargeVal },
    { label: "RARITY", value: `${TIER_LETTERS[def.tier]}-TIER` },
  ];
  if (def.curseBonus && def.curseBonus > 0) {
    stats.push({ label: "CURSE", value: `+${String(def.curseBonus)}` });
  }

  return {
    id: itemId,
    entryKind: "active",
    asset: ITEMS_ASSET,
    frameName: `active-${itemId}`,
    fallbackColorHex: def.colorHex,
    name: def.name,
    tagline: def.subtitle,
    lore: def.lore,
    tier: def.tier,
    discovered,
    stats,
    synergies: [],
    badgeText: options?.slotIndex !== undefined ? "ACT" : undefined,
    hasActiveSynergy: false,
    dropKind: options?.slotIndex !== undefined ? "active" : undefined,
    dropSlotIndex: options?.slotIndex,
    droppable: options?.droppable ?? false,
  };
}

function buildPassiveEntry(
  passiveId: PassiveId,
  discovered: boolean,
  activeSynergies: readonly string[],
  options?: {
    readonly slotIndex?: number;
    readonly droppable?: boolean;
  },
): AmmonomiconEntry {
  const def = PASSIVES[passiveId];
  const synergies = collectSynergiesForItem("passive", passiveId, activeSynergies);
  const stats: { readonly label: string; readonly value: string }[] = [
    { label: "TYPE", value: "PASSIVE" },
    { label: "RARITY", value: `${TIER_LETTERS[def.tier]}-TIER` },
  ];
  if (def.curseBonus && def.curseBonus > 0) {
    stats.push({ label: "CURSE", value: `+${String(def.curseBonus)}` });
  }
  return {
    id: passiveId,
    entryKind: "passive",
    asset: ITEMS_ASSET,
    frameName: `passive-${passiveId}`,
    fallbackColorHex: def.colorHex,
    name: def.name,
    tagline: def.subtitle,
    lore: def.lore,
    tier: def.tier,
    discovered,
    stats,
    synergies,
    badgeText: options?.slotIndex !== undefined ? "PAS" : undefined,
    hasActiveSynergy: synergies.some((s) => s.active),
    dropKind: options?.slotIndex !== undefined ? "passive" : undefined,
    dropSlotIndex: options?.slotIndex,
    droppable: options?.droppable ?? false,
  };
}

function buildEnemyEntry(kind: EnemyKind, discovered: boolean): AmmonomiconEntry {
  const def = ENEMIES[kind];
  return {
    id: kind,
    entryKind: "enemy",
    asset: GUNDEAD_ASSET,
    frameName: `${kind}-0`,
    fallbackColorHex: def.hitColorHex,
    name: def.name,
    tagline: def.subtitle,
    lore: def.lore,
    discovered,
    stats: [
      { label: "BASE HP", value: String(def.maxHp) },
      { label: "SPEED", value: String(def.speed) },
      { label: "SCORE", value: String(def.score) },
      { label: "CASINGS", value: `${String(def.casingMin)}–${String(def.casingMax)}` },
    ],
    synergies: [],
    hasActiveSynergy: false,
    droppable: false,
  };
}

function buildBossEntry(kind: BossKind, discovered: boolean): AmmonomiconEntry {
  const def = BOSSES[kind];
  return {
    id: kind,
    entryKind: "boss",
    asset: BOSSES_ASSET,
    frameName: `${kind}-0`,
    fallbackColorHex: def.hitColorHex,
    name: def.name,
    tagline: def.subtitle,
    lore: def.lore,
    discovered,
    stats: [
      { label: "CHAMBER", value: CHAMBER_ROMANS[def.chamber] ?? `CH ${String(def.chamber)}` },
      { label: "BOSS HP", value: String(def.maxHp) },
      { label: "SCORE", value: String(def.score) },
      { label: "BOUNTY", value: "MASTER ROUND" },
    ],
    synergies: [],
    hasActiveSynergy: false,
    droppable: false,
  };
}

function fitBookText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0 || ctx.measureText(text).width <= maxWidth) {
    return text;
  }
  const ellipsis = "…";
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}${ellipsis}`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1).trimEnd();
  }
  return `${trimmed}${ellipsis}`;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current.length > 0 ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && current.length > 0) {
      lines.push(current);
      if (lines.length >= maxLines) {
        return lines;
      }
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current.length > 0 && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function drawEntrySpriteCentered(
  ctx: CanvasRenderingContext2D,
  imageCache: SpriteSheetImageCache,
  entry: AmmonomiconEntry,
  cx: number,
  cy: number,
  maxW: number,
  maxH: number,
  silhouette: boolean,
): void {
  const aspect = entry.asset.logicalWidth / Math.max(1, entry.asset.logicalHeight);
  let drawW = maxW;
  let drawH = drawW / aspect;
  if (drawH > maxH) {
    drawH = maxH;
    drawW = drawH * aspect;
  }
  const dx = cx - drawW * 0.5;
  const dy = cy - drawH * 0.5;

  const drawn = imageCache.drawFrame(
    ctx,
    entry.asset,
    entry.frameName,
    dx,
    dy,
    drawW,
    drawH,
    silhouette ? "#322924" : undefined,
  );
  if (drawn) {
    return;
  }

  // Headless / pre-load crisp pixel-style fallback
  traceRoundedRect(ctx, dx + 4, dy + 4, Math.max(8, drawW - 8), Math.max(8, drawH - 8), 5);
  ctx.fillStyle = silhouette ? "#322924" : entry.fallbackColorHex;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#1B1512";
  ctx.stroke();
}

function drawMaskingTapeStrip(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  angleRad: number,
  length: number,
  thickness: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);
  const halfL = length * 0.5;
  const halfT = thickness * 0.5;
  ctx.fillStyle = "rgba(232, 217, 174, 0.86)";
  ctx.beginPath();
  ctx.moveTo(-halfL, -halfT);
  ctx.lineTo(halfL, -halfT);
  ctx.lineTo(halfL - 3, 0);
  ctx.lineTo(halfL, halfT);
  ctx.lineTo(-halfL, halfT);
  ctx.lineTo(-halfL + 3, 0);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(130, 112, 78, 0.55)";
  ctx.stroke();
  ctx.restore();
}

function drawAmmonomiconBookCanvas(
  ctx: CanvasRenderingContext2D,
  state: BookRenderState,
  imageCache: SpriteSheetImageCache,
): void {
  ctx.clearRect(0, 0, BOOK_W, BOOK_H);

  // --- 1. 5 Color-Coded Bookmark Tabs (behind leather rim, active tab pops forward) ---
  for (let i = 0; i < TAB_META.length; i += 1) {
    const meta = TAB_META[i];
    if (!meta) continue;
    const isActive = meta.id === state.tab;
    const tx = TAB_START_X + i * (TAB_W + TAB_GAP);
    const ty = isActive ? TAB_TOP_Y : TAB_TOP_Y + 6;
    const th = isActive ? TAB_H + 8 : TAB_H;

    traceRoundedRect(ctx, tx, ty, TAB_W, th, 7);
    ctx.fillStyle = isActive ? meta.activeFillHex : meta.fillHex;
    ctx.fill();
    ctx.lineWidth = isActive ? 2.5 : 1.5;
    ctx.strokeStyle = isActive ? meta.trimHex : "#2B181C";
    ctx.stroke();

    ctx.font = `${isActive ? "900" : "700"} 13px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = isActive ? "#FFFDF5" : "#D6C4B8";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(meta.label, tx + TAB_W * 0.5, ty + 18);
  }

  // --- 2. Open Burgundy-Leather Book Cover ---
  const coverY = 38;
  const coverH = BOOK_H - coverY - 4;
  traceRoundedRect(ctx, 8, coverY, BOOK_W - 16, coverH, 16);
  const leatherGrad = ctx.createLinearGradient(0, coverY, 0, BOOK_H);
  leatherGrad.addColorStop(0, "#6E2C36");
  leatherGrad.addColorStop(0.5, "#5A212A");
  leatherGrad.addColorStop(1, "#44171F");
  ctx.fillStyle = leatherGrad;
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = "#2A0F14";
  ctx.stroke();

  // Embossed antique-gold leather border & corner brackets
  traceRoundedRect(ctx, 16, coverY + 8, BOOK_W - 32, coverH - 16, 11);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(212, 164, 76, 0.65)";
  ctx.stroke();

  // Layered cream page-stack rims on left & right edges
  ctx.fillStyle = "#8F877B";
  ctx.fillRect(26, coverY + 14, BOOK_W - 52, coverH - 28);
  ctx.fillStyle = "#A29B8F";
  ctx.fillRect(30, coverY + 14, BOOK_W - 60, coverH - 28);

  // --- 3. Weathered Ammonomicon Parchment Spread ---
  const pageX = 36;
  const pageY = coverY + 14;
  const pageW = BOOK_W - 72;
  const pageH = coverH - 30;
  const spineX = BOOK_W * 0.5;

  const leftPaper = ctx.createLinearGradient(pageX, 0, spineX, 0);
  leftPaper.addColorStop(0, "#ABA59A");
  leftPaper.addColorStop(0.18, "#C6C0B4");
  leftPaper.addColorStop(0.86, "#C2BCB0");
  leftPaper.addColorStop(1, "#8D867B");
  ctx.fillStyle = leftPaper;
  ctx.fillRect(pageX, pageY, spineX - pageX, pageH);

  const rightPaper = ctx.createLinearGradient(spineX, 0, pageX + pageW, 0);
  rightPaper.addColorStop(0, "#8D867B");
  rightPaper.addColorStop(0.14, "#C5BFB3");
  rightPaper.addColorStop(0.84, "#C8C2B6");
  rightPaper.addColorStop(1, "#A8A297");
  ctx.fillStyle = rightPaper;
  ctx.fillRect(spineX, pageY, spineX - pageX, pageH);

  // Subtle vertical aged parchment grain lines
  ctx.fillStyle = "rgba(62, 52, 44, 0.06)";
  for (let gx = pageX + 18; gx < pageX + pageW - 14; gx += 26) {
    ctx.fillRect(gx, pageY + 8, 2, pageH - 16);
  }

  // Spine crease & stitched binding thread
  ctx.fillStyle = "rgba(28, 18, 18, 0.42)";
  ctx.fillRect(spineX - 2, pageY, 4, pageH);
  ctx.strokeStyle = "#3A2A24";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(pageX, pageY, pageW, pageH);

  // --- 4. Left Page: Tab Title + 6-Column Pixel-Art Icon Grid ---
  const tabMeta = TAB_META.find((t) => t.id === state.tab) ?? TAB_META[0];
  ctx.font = `900 22px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#261E1C";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(tabMeta ? tabMeta.label : "AMMONOMICON", GRID_LEFT, 78);

  const countText =
    state.tab === "equipment"
      ? `${String(state.totalCount)} EQUIPPED`
      : `${String(state.discoveredCount)} / ${String(state.totalCount)} FOUND`;
  ctx.font = `800 13px ${UI_FONT_FAMILY}`;
  ctx.fillStyle = "#5B4A3E";
  ctx.textAlign = "right";
  ctx.fillText(countText, spineX - 22, 79);

  // Left page divider
  ctx.fillStyle = "#4A3B31";
  ctx.fillRect(GRID_LEFT, 96, spineX - GRID_LEFT - 22, 2);

  if (state.entries.length === 0) {
    ctx.font = `700 15px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = "#5A4A40";
    ctx.textAlign = "center";
    ctx.fillText("No gear carried yet.", GRID_LEFT + 216, 260);
  } else {
    const startIndex = state.scrollRow * GRID_COLS;
    const maxVisible = GRID_COLS * GRID_VISIBLE_ROWS;
    const endIndex = Math.min(state.entries.length, startIndex + maxVisible);

    for (let idx = startIndex; idx < endIndex; idx += 1) {
      const entry = state.entries[idx];
      if (!entry) continue;
      const localIdx = idx - startIndex;
      const col = localIdx % GRID_COLS;
      const row = Math.floor(localIdx / GRID_COLS);
      const cx = GRID_LEFT + col * (GRID_CELL_W + GRID_GAP);
      const cy = GRID_TOP + row * (GRID_CELL_H + GRID_GAP);
      const isSelected = idx === state.selectedIndex;

      // Cell backing
      traceRoundedRect(ctx, cx, cy, GRID_CELL_W, GRID_CELL_H, 6);
      ctx.fillStyle = isSelected
        ? "rgba(250, 232, 168, 0.72)"
        : entry.discovered
          ? "rgba(232, 224, 206, 0.56)"
          : "rgba(56, 48, 44, 0.20)";
      ctx.fill();

      ctx.lineWidth = isSelected ? 3 : 1.5;
      ctx.strokeStyle = isSelected ? "#B45309" : "#6B5E52";
      ctx.stroke();

      if (isSelected) {
        traceRoundedRect(ctx, cx - 2, cy - 2, GRID_CELL_W + 4, GRID_CELL_H + 4, 8);
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#FACC15";
        ctx.stroke();
      }

      // Rarity pip top-right
      if (entry.discovered && entry.tier) {
        ctx.fillStyle = CHEST_RARITY_COLORS[entry.tier];
        ctx.fillRect(cx + GRID_CELL_W - 11, cy + 5, 6, 6);
        ctx.strokeStyle = "#1C1410";
        ctx.lineWidth = 1;
        ctx.strokeRect(cx + GRID_CELL_W - 11, cy + 5, 6, 6);
      }

      // Sprite or dark mystery silhouette
      drawEntrySpriteCentered(
        ctx,
        imageCache,
        entry,
        cx + GRID_CELL_W * 0.5,
        cy + GRID_CELL_H * 0.5 + (entry.badgeText ? -3 : 0),
        GRID_CELL_W - 16,
        GRID_CELL_H - 18,
        !entry.discovered,
      );

      if (!entry.discovered) {
        ctx.font = `900 18px ${UI_FONT_FAMILY}`;
        ctx.fillStyle = "rgba(245, 236, 218, 0.85)";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("?", cx + GRID_CELL_W * 0.5, cy + GRID_CELL_H * 0.5 + 1);
      }

      // Equipment badge or active Synergy blue arrow pip
      if (entry.badgeText) {
        ctx.fillStyle = entry.badgeText === "HOLD" ? "#15803D" : "#334155";
        ctx.fillRect(cx + 4, cy + GRID_CELL_H - 15, GRID_CELL_W - 8, 11);
        ctx.font = `800 8px ${UI_FONT_FAMILY}`;
        ctx.fillStyle = "#F8FAFC";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(entry.badgeText, cx + GRID_CELL_W * 0.5, cy + GRID_CELL_H - 9);
      }
      if (entry.hasActiveSynergy) {
        imageCache.drawFrame(ctx, PICKUPS_ASSET, "synergy-arrow", cx + 4, cy + 4, 14, 14);
      }
    }

    // Subtle scroll indicator when entries span > 5 rows
    const totalRows = Math.ceil(state.entries.length / GRID_COLS);
    if (totalRows > GRID_VISIBLE_ROWS) {
      const trackX = GRID_LEFT + GRID_COLS * (GRID_CELL_W + GRID_GAP) + 2;
      const trackH = GRID_VISIBLE_ROWS * (GRID_CELL_H + GRID_GAP) - GRID_GAP;
      ctx.fillStyle = "rgba(54, 42, 34, 0.22)";
      ctx.fillRect(trackX, GRID_TOP, 5, trackH);
      const thumbH = Math.max(28, (GRID_VISIBLE_ROWS / totalRows) * trackH);
      const maxScroll = Math.max(1, totalRows - GRID_VISIBLE_ROWS);
      const thumbY = GRID_TOP + (state.scrollRow / maxScroll) * (trackH - thumbH);
      ctx.fillStyle = "#6E2C36";
      ctx.fillRect(trackX, thumbY, 5, thumbH);
    }
  }

  // --- 5. Right Page: Taped Specimen Pedestal, Stats, Synergies & Lore ---
  const rightLeft = spineX + 26;
  const rightW = pageX + pageW - rightLeft - 18;
  const selected = state.entries[state.selectedIndex] ?? null;

  if (selected) {
    // Specimen parchment card with masking-tape corners
    const cardX = rightLeft + 18;
    const cardY = 66;
    const cardW = rightW - 36;
    const cardH = 112;

    ctx.fillStyle = "rgba(42, 32, 26, 0.22)";
    ctx.fillRect(cardX + 4, cardY + 5, cardW, cardH);

    ctx.fillStyle = "#EAE2CF";
    ctx.fillRect(cardX, cardY, cardW, cardH);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#7D6F5D";
    ctx.strokeRect(cardX, cardY, cardW, cardH);

    // Subtle specimen crosshatch plinth
    ctx.fillStyle = "rgba(96, 84, 70, 0.14)";
    ctx.beginPath();
    ctx.ellipse(cardX + cardW * 0.5, cardY + cardH - 19, 58, 11, 0, 0, Math.PI * 2);
    ctx.fill();

    // Large crisp pixel sprite taped to card
    drawEntrySpriteCentered(
      ctx,
      imageCache,
      selected,
      cardX + cardW * 0.5,
      cardY + cardH * 0.5 - 2,
      114,
      84,
      !selected.discovered,
    );

    if (!selected.discovered) {
      ctx.font = `900 32px ${UI_FONT_FAMILY}`;
      ctx.fillStyle = "rgba(245, 236, 218, 0.9)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("???", cardX + cardW * 0.5, cardY + cardH * 0.5);
    }

    // Masking-tape strips across top-left and bottom-right corners!
    drawMaskingTapeStrip(ctx, cardX + 12, cardY + 10, -0.58, 46, 13);
    drawMaskingTapeStrip(ctx, cardX + cardW - 12, cardY + cardH - 10, -0.58, 46, 13);

    // Rarity seal badge in top-right of specimen card
    if (selected.discovered && selected.tier) {
      const badgeX = cardX + cardW - 44;
      const badgeY = cardY + 10;
      traceRoundedRect(ctx, badgeX, badgeY, 34, 22, 4);
      ctx.fillStyle = CHEST_RARITY_COLORS[selected.tier];
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#1E1612";
      ctx.stroke();
      ctx.font = `900 13px ${UI_FONT_FAMILY}`;
      ctx.fillStyle = "#FFFFFF";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(TIER_LETTERS[selected.tier], badgeX + 17, badgeY + 11.5);
    }

    // Title & Italic Tagline
    const titleY = cardY + cardH + 20;
    ctx.font = `900 21px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = "#1D1614";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      selected.discovered ? selected.name.toUpperCase() : "UNDISCOVERED ENTRY",
      rightLeft + rightW * 0.5,
      titleY,
    );

    ctx.font = `italic 700 12.5px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = "#6E2C36";
    ctx.fillText(
      selected.discovered ? `"${selected.tagline}"` : "Seek this entry inside the Gungeon",
      rightLeft + rightW * 0.5,
      titleY + 19,
    );

    // Ink rule
    ctx.fillStyle = "#4A3B31";
    ctx.fillRect(rightLeft + 10, titleY + 32, rightW - 20, 2);

    // Stats Grid (2 columns)
    let cursorY = titleY + 46;
    if (selected.discovered && selected.stats.length > 0) {
      const colW = (rightW - 18) * 0.5;
      for (let i = 0; i < selected.stats.length; i += 1) {
        const st = selected.stats[i];
        if (!st) continue;
        const col = i % 2;
        const row = Math.floor(i / 2);
        const sx = rightLeft + col * (colW + 18);
        const sy = cursorY + row * 25;

        traceRoundedRect(ctx, sx, sy - 10, colW, 21, 4);
        ctx.fillStyle = "rgba(42, 34, 30, 0.12)";
        ctx.fill();

        ctx.font = `800 10px ${UI_FONT_FAMILY}`;
        ctx.fillStyle = "#5B4A3E";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(st.label, sx + 8, sy + 0.5);

        ctx.font = `900 12px ${UI_FONT_FAMILY}`;
        ctx.fillStyle = st.label === "CURSE" ? "#6D28D9" : "#1D1614";
        ctx.textAlign = "right";
        ctx.fillText(st.value, sx + colW - 8, sy + 0.5);
      }
      cursorY += Math.ceil(selected.stats.length / 2) * 25 + 6;
    }

    // ALL Active / Potential Synergy Pairings highlighted in cyan-blue!
    if (selected.discovered && selected.synergies.length > 0) {
      const orderedSynergies = [...selected.synergies].sort(
        (a, b) => Number(b.active) - Number(a.active),
      );
      const synCount = orderedSynergies.length;
      const compactMode = synCount >= 3;
      const synH = synCount === 1 ? 38 : synCount === 2 ? 32 : 22;
      const synGap = compactMode ? 3 : 4;

      for (let sIdx = 0; sIdx < synCount; sIdx += 1) {
        const syn = orderedSynergies[sIdx];
        if (!syn) continue;
        traceRoundedRect(ctx, rightLeft, cursorY - 5, rightW, synH, 5);
        ctx.fillStyle = syn.active ? "rgba(14, 165, 233, 0.24)" : "rgba(56, 108, 152, 0.14)";
        ctx.fill();
        ctx.lineWidth = syn.active ? 1.8 : 1.2;
        ctx.strokeStyle = syn.active ? "#0284C7" : "#475569";
        ctx.stroke();

        const iconSize = compactMode ? 14 : 18;
        imageCache.drawFrame(
          ctx,
          PICKUPS_ASSET,
          "synergy-arrow",
          rightLeft + 7,
          cursorY - 5 + (synH - iconSize) * 0.5,
          iconSize,
          iconSize,
        );

        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        const textX = rightLeft + (compactMode ? 26 : 32);
        const textMaxW = rightW - (compactMode ? 34 : 40);
        if (compactMode) {
          ctx.font = `800 10.5px ${UI_FONT_FAMILY}`;
          ctx.fillStyle = syn.active ? "#0369A1" : "#334155";
          const line = syn.active
            ? `ACTIVE: ${syn.def.name.toUpperCase()} — ${syn.def.subtitle}`
            : `${syn.def.name} (+ ${syn.partnerText}) — ${syn.def.subtitle}`;
          ctx.fillText(fitBookText(ctx, line, textMaxW), textX, cursorY - 5 + synH * 0.5);
        } else {
          ctx.font = `900 11.5px ${UI_FONT_FAMILY}`;
          ctx.fillStyle = syn.active ? "#0369A1" : "#334155";
          const heading = syn.active
            ? `SYNERGY ACTIVE: ${syn.def.name.toUpperCase()}`
            : `SYNERGY: ${syn.def.name} (+ ${syn.partnerText})`;
          ctx.fillText(
            fitBookText(ctx, heading, textMaxW),
            textX,
            cursorY + (synCount === 1 ? 6 : 4),
          );

          ctx.font = `600 10.5px ${UI_FONT_FAMILY}`;
          ctx.fillStyle = syn.active ? "#0C4A6E" : "#475569";
          ctx.fillText(
            fitBookText(ctx, syn.def.subtitle, textMaxW),
            textX,
            cursorY + (synCount === 1 ? 21 : 17),
          );
        }

        cursorY += synH + synGap;
      }
      cursorY += 2;
    }

    // Lore Paragraph (dynamically bounded above buttons / drop notice)
    const loreText = selected.discovered
      ? selected.lore
      : "Encounter or collect this entry during a Gungeon descent to transcribe its lore into the Ammonomicon.";
    const loreMaxBottom = state.tab === "equipment" && state.dropNotice.length > 0 ? 452 : 466;
    const availLines = Math.max(1, Math.floor((loreMaxBottom - cursorY) / 16));
    const maxLoreLines = Math.min(state.tab === "equipment" ? 3 : 5, availLines);
    ctx.font = `600 12px ${UI_FONT_FAMILY}`;
    ctx.fillStyle = "#2E2420";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    const lines = wrapLines(ctx, loreText, rightW - 8, maxLoreLines);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (line) {
        ctx.fillText(line, rightLeft + 4, cursorY + i * 16);
      }
    }

    // Status toast on Equipment tab after drop (sits cleanly above Drop/Close buttons)
    if (state.tab === "equipment" && state.dropNotice.length > 0) {
      ctx.font = `800 11px ${UI_FONT_FAMILY}`;
      ctx.fillStyle = "#991B1B";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(state.dropNotice, rightLeft + 4, 462);
    }
  }

  // --- 6. Bottom Controls Hint Footer (cleanly inside bottom parchment margin, zero leather rim slicing!) ---
  const footerX = 56;
  const footerY = 524;
  const footerW = BOOK_W - 112;
  const footerH = 26;
  traceRoundedRect(ctx, footerX, footerY, footerW, footerH, 6);
  ctx.fillStyle = "rgba(46, 22, 27, 0.90)";
  ctx.fill();
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = "rgba(212, 164, 76, 0.72)";
  ctx.stroke();

  const canDropNow =
    state.tab === "equipment" &&
    Boolean(selected && selected.droppable && selected.dropSlotIndex !== undefined);
  const hintTokens = state.gamepadConnected
    ? canDropNow
      ? HINTS_GAMEPAD_DROP
      : HINTS_GAMEPAD_NODROP
    : canDropNow
      ? HINTS_KBM_DROP
      : HINTS_KBM_NODROP;
  drawInlineHintLine(ctx, hintTokens, BOOK_W * 0.5, footerY + footerH * 0.5, {
    fontSize: 12,
    bold: true,
    color: "#F5EAD8",
    align: "center",
    glyphHeight: 16,
  });
}

export class GungeonAmmonomicon {
  private readonly imageCache: SpriteSheetImageCache;
  private readonly callbacks: AmmonomiconCallbacks;
  private readonly bookLeft: number;
  private readonly bookTop: number;
  private readonly backdropActor: Actor;
  private readonly bookActor: Actor;
  private bookCanvas: Canvas | null = null;
  private readonly dropBtn: UiButtonHandle;
  private readonly closeBtn: UiButtonHandle;
  private readonly nonLabelActors: Actor[] = [];
  private readonly pointerSubs: Subscription[] = [];
  private readonly unsubImageLoaded: () => void;

  private openFlag = false;
  private pointerDownTarget: { readonly kind: "tab" | "cell"; readonly index: number } | null =
    null;
  private lastSim: GungeonSimulation | null = null;
  private lastRecords: GungeonRecords | null = null;
  private lastUiFoley: AmmonomiconUiFoley | undefined;
  private lastSyncFingerprint = "";

  private readonly state: BookRenderState = {
    tab: "equipment",
    entries: [],
    selectedIndex: 0,
    scrollRow: 0,
    discoveredCount: 0,
    totalCount: 0,
    gamepadConnected: false,
    dropNotice: "",
  };

  constructor(
    scene: Scene,
    width: number,
    height: number,
    imageCache: SpriteSheetImageCache,
    callbacks: AmmonomiconCallbacks = {},
  ) {
    this.imageCache = imageCache;
    this.callbacks = callbacks;
    this.bookLeft = (width - BOOK_W) * 0.5;
    this.bookTop = (height - BOOK_H) * 0.5;

    this.backdropActor = createDimBackdropActor({
      name: "gungeon-ammonomicon-backdrop",
      width,
      height,
      color: COLOR_BOOK_DIM,
      z: 70,
      coordPlane: CoordPlane.Screen,
    });
    this.backdropActor.graphics.isVisible = false;
    scene.add(this.backdropActor);

    this.bookActor = new Actor({
      name: "gungeon-ammonomicon-book",
      pos: vec(width * 0.5, height * 0.5),
      width: BOOK_W,
      height: BOOK_H,
      z: 72,
      coordPlane: CoordPlane.Screen,
    });
    optimizeStaticActor(this.bookActor, { screenSpace: true, keepPointer: true });
    this.bookActor.graphics.isVisible = false;
    scene.add(this.bookActor);
    this.nonLabelActors.push(this.bookActor);

    // Interactive click/hover hit-testing on Tabs & 6-column Grid
    this.pointerSubs.push(
      this.bookActor.on("pointerdown", (event) => {
        if (!this.openFlag || !isPrimaryPointerButton(event)) {
          return;
        }
        this.pointerDownTarget = this.hitTestBook(event.screenPos.x, event.screenPos.y);
      }),
    );
    this.pointerSubs.push(
      this.bookActor.on("pointerleave", () => {
        this.pointerDownTarget = null;
      }),
    );
    this.pointerSubs.push(
      this.bookActor.on("pointerup", (event) => {
        if (!this.openFlag || !isPrimaryPointerButton(event)) {
          return;
        }
        const down = this.pointerDownTarget;
        this.pointerDownTarget = null;
        if (!down) {
          return;
        }
        const up = this.hitTestBook(event.screenPos.x, event.screenPos.y);
        if (!up || up.kind !== down.kind || up.index !== down.index) {
          return;
        }
        if (up.kind === "tab") {
          const nextTab = AMMONOMICON_TABS[up.index];
          if (nextTab && nextTab !== this.state.tab) {
            this.switchTab(nextTab, this.lastUiFoley);
          }
        } else if (up.index >= 0 && up.index < this.state.entries.length) {
          if (this.state.selectedIndex !== up.index) {
            this.state.selectedIndex = up.index;
            this.ensureSelectedVisible();
            this.state.dropNotice = "";
            this.updateDropButtonState();
            this.bookCanvas?.flagDirty();
            this.lastUiFoley?.onHover?.();
          }
        }
      }),
    );

    // Live Drop Gear button (right page bottom-left, visible on Equipment tab when droppable)
    this.dropBtn = createUiButton({
      text: "Drop Gear",
      pos: vec(this.bookLeft + 678, this.bookTop + 494),
      width: 190,
      height: 36,
      color: COLOR_DROP_BTN,
      selectedColor: COLOR_DROP_BTN_FOCUSED,
      strokeColor: COLOR_DROP_BTN_STROKE,
      fontSize: 15,
      z: 74,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.openFlag && this.canDropSelected(),
      onHover: () => {
        this.dropBtn.setFocused(true);
        this.closeBtn.setFocused(false);
      },
      onClick: () => {
        this.triggerDropSelected(this.lastUiFoley);
      },
    });
    this.dropBtn.setVisible(false);
    scene.add(this.dropBtn.actor);

    // Close Book button (right page bottom-right)
    this.closeBtn = createUiButton({
      text: "Close Book",
      pos: vec(this.bookLeft + 886, this.bookTop + 494),
      width: 162,
      height: 36,
      color: COLOR_CLOSE_BTN,
      selectedColor: COLOR_CLOSE_BTN_FOCUSED,
      strokeColor: COLOR_CLOSE_BTN_STROKE,
      fontSize: 15,
      z: 74,
      coordPlane: CoordPlane.Screen,
      isEnabled: () => this.openFlag,
      onHover: () => {
        this.closeBtn.setFocused(true);
        this.dropBtn.setFocused(false);
      },
      onClick: () => {
        this.lastUiFoley?.onCancel?.();
        this.close();
        this.callbacks.onClose?.();
      },
    });
    this.closeBtn.setVisible(false);
    scene.add(this.closeBtn.actor);

    this.unsubImageLoaded = this.imageCache.onImageLoaded(() => {
      if (this.openFlag) {
        this.bookCanvas?.flagDirty();
      }
    });
  }

  open(tab: AmmonomiconTab = "equipment"): void {
    this.openFlag = true;
    this.state.tab = tab;
    this.state.selectedIndex = 0;
    this.state.scrollRow = 0;
    this.state.dropNotice = "";
    this.lastSyncFingerprint = "";
    this.ensureBookCanvas();
    this.backdropActor.graphics.isVisible = true;
    this.bookActor.graphics.isVisible = true;
    this.closeBtn.setVisible(true);
    this.closeBtn.setFocused(false);
    this.updateDropButtonState();
    this.resetPointers();
    this.bookCanvas?.flagDirty();
  }

  close(): void {
    if (!this.openFlag && this.bookCanvas === null) {
      return;
    }
    this.openFlag = false;
    this.pointerDownTarget = null;
    this.backdropActor.graphics.isVisible = false;
    this.bookActor.graphics.isVisible = false;
    this.dropBtn.setVisible(false);
    this.closeBtn.setVisible(false);
    this.resetPointers();
    this.releaseBookCanvas();
    this.state.entries = [];
    this.lastSyncFingerprint = "";
  }

  isOpen(): boolean {
    return this.openFlag;
  }

  getActiveTab(): AmmonomiconTab {
    return this.state.tab;
  }

  getSelectedIndex(): number {
    return this.state.selectedIndex;
  }

  resetPointers(): void {
    this.pointerDownTarget = null;
    this.dropBtn.resetPointer();
    this.closeBtn.resetPointer();
  }

  sync(sim: GungeonSimulation, records: GungeonRecords, gamepadConnected: boolean): void {
    this.lastSim = sim;
    this.lastRecords = records;
    if (!this.openFlag) {
      return;
    }

    const fingerprint = this.computeFingerprint(sim, records, gamepadConnected);
    if (fingerprint !== this.lastSyncFingerprint) {
      this.lastSyncFingerprint = fingerprint;
      this.state.gamepadConnected = gamepadConnected;
      this.rebuildEntries(sim, records);
      this.ensureSelectedVisible();
      this.updateDropButtonState();
      this.bookCanvas?.flagDirty();
    }
  }

  handleInput(
    sim: GungeonSimulation,
    records: GungeonRecords,
    input: InputReader,
    uiFoley?: AmmonomiconUiFoley,
  ): boolean {
    this.lastSim = sim;
    this.lastRecords = records;
    this.lastUiFoley = uiFoley;
    if (!this.openFlag) {
      return false;
    }

    // Close book on Cancel / Pause (B / Esc / Menu)
    if (input.justPressed("cancel") || input.justPressed("pause")) {
      uiFoley?.onCancel?.();
      this.close();
      this.callbacks.onClose?.();
      return true;
    }

    // Switch Tabs: LB / RB or Q (actionTertiary) / E (triggerLeft)
    if (input.justPressed("bumperLeft") || input.justPressed("actionTertiary")) {
      const idx = AMMONOMICON_TABS.indexOf(this.state.tab);
      const next =
        AMMONOMICON_TABS[(idx - 1 + AMMONOMICON_TABS.length) % AMMONOMICON_TABS.length] ??
        "equipment";
      this.switchTab(next, uiFoley);
      return true;
    }
    if (input.justPressed("bumperRight") || input.justPressed("triggerLeft")) {
      const idx = AMMONOMICON_TABS.indexOf(this.state.tab);
      const next = AMMONOMICON_TABS[(idx + 1) % AMMONOMICON_TABS.length] ?? "equipment";
      this.switchTab(next, uiFoley);
      return true;
    }

    const total = this.state.entries.length;
    if (total > 0) {
      let nextIdx = this.state.selectedIndex;
      if (input.justPressed("left") || input.justPressed("dpadLeft")) {
        nextIdx = (nextIdx - 1 + total) % total;
      } else if (input.justPressed("right") || input.justPressed("dpadRight")) {
        nextIdx = (nextIdx + 1) % total;
      } else if (input.justPressed("up") || input.justPressed("dpadUp")) {
        nextIdx = nextIdx - GRID_COLS >= 0 ? nextIdx - GRID_COLS : Math.max(0, total - 1);
      } else if (input.justPressed("down") || input.justPressed("dpadDown")) {
        nextIdx = nextIdx + GRID_COLS < total ? nextIdx + GRID_COLS : nextIdx % GRID_COLS;
      }
      if (nextIdx !== this.state.selectedIndex) {
        this.state.selectedIndex = Math.max(0, Math.min(total - 1, nextIdx));
        this.state.dropNotice = "";
        this.ensureSelectedVisible();
        this.updateDropButtonState();
        this.bookCanvas?.flagDirty();
        uiFoley?.onHover?.();
        return true;
      }
    }

    // Confirm / Reload (X) drops selected equipment when on Equipment tab (disabled in Breach)
    if (
      this.state.tab === "equipment" &&
      sim.phase !== "select" &&
      (input.justPressed("confirm") || input.justPressed("actionSecondary"))
    ) {
      this.triggerDropSelected(uiFoley);
      return true;
    }

    return true;
  }

  dispose(): void {
    this.close();
    this.unsubImageLoaded();
    for (const sub of this.pointerSubs) {
      sub.close();
    }
    this.pointerSubs.length = 0;
    this.dropBtn.dispose();
    this.closeBtn.dispose();
    this.backdropActor.graphics.onPostDraw = null;
    detachNonLabelGraphics(this.nonLabelActors);
    this.lastSim = null;
    this.lastRecords = null;
    this.lastUiFoley = undefined;
  }

  private switchTab(nextTab: AmmonomiconTab, uiFoley?: AmmonomiconUiFoley): void {
    this.state.tab = nextTab;
    this.state.selectedIndex = 0;
    this.state.scrollRow = 0;
    this.state.dropNotice = "";
    this.lastSyncFingerprint = "";
    if (this.lastSim && this.lastRecords) {
      this.rebuildEntries(this.lastSim, this.lastRecords);
      this.lastSyncFingerprint = this.computeFingerprint(
        this.lastSim,
        this.lastRecords,
        this.state.gamepadConnected,
      );
    }
    this.updateDropButtonState();
    this.bookCanvas?.flagDirty();
    uiFoley?.onPageTurn?.();
  }

  private computeFingerprint(
    sim: GungeonSimulation,
    records: GungeonRecords,
    gamepadConnected: boolean,
  ): string {
    const p = sim.player;
    return [
      this.state.tab,
      sim.phase,
      gamepadConnected ? "g" : "k",
      p.weapons.map((w) => `${w.gunId}:${String(w.clip)}:${String(w.reserve)}`).join(","),
      String(p.activeWeaponIndex),
      p.activeItems
        .map((a) => `${a.itemId}:${a.consumed ? "x" : String(Math.floor(a.chargeCurrent))}`)
        .join(","),
      p.passives.join(","),
      p.activeSynergies.join(","),
      String(records.discoveredGuns.length),
      String(records.discoveredPassives.length),
      String(records.discoveredActives.length),
      String(records.discoveredEnemies.length),
      String(records.discoveredBosses.length),
    ].join("|");
  }

  private rebuildEntries(sim: GungeonSimulation, records: GungeonRecords): void {
    const p = sim.player;
    const entries: AmmonomiconEntry[] = [];
    const activeSyns = p.activeSynergies;

    if (this.state.tab === "equipment") {
      const allowDrops = sim.phase !== "select";
      const starterGun = GUNGEONEERS[p.gungeoneerId].startingGuns[0];
      const starterPassive = GUNGEONEERS[p.gungeoneerId].startingPassive;
      for (let i = 0; i < p.weapons.length; i += 1) {
        const slot = p.weapons[i];
        if (!slot) continue;
        entries.push(
          buildGunEntry(slot.gunId, true, activeSyns, {
            clip: slot.clip,
            reserve: slot.reserve,
            equipped: i === p.activeWeaponIndex,
            slotIndex: i,
            droppable: allowDrops && p.weapons.length > 1 && slot.gunId !== starterGun,
          }),
        );
      }
      for (let i = 0; i < p.activeItems.length; i += 1) {
        const slot = p.activeItems[i];
        if (!slot || slot.consumed) continue;
        entries.push(
          buildActiveEntry(slot.itemId, true, {
            chargeCurrent: slot.chargeCurrent,
            slotIndex: i,
            droppable: allowDrops,
          }),
        );
      }
      for (let i = 0; i < p.passives.length; i += 1) {
        const pid = p.passives[i];
        if (!pid) continue;
        entries.push(
          buildPassiveEntry(pid, true, activeSyns, {
            slotIndex: i,
            droppable: allowDrops && pid !== starterPassive && pid !== "master-round",
          }),
        );
      }
      this.state.entries = entries;
      this.state.discoveredCount = entries.length;
      this.state.totalCount = entries.length;
    } else if (this.state.tab === "guns") {
      const discovered = new Set<GunId>(records.discoveredGuns);
      for (const w of p.weapons) {
        discovered.add(w.gunId);
      }
      for (const gid of GUNGEONEERS[p.gungeoneerId].startingGuns) {
        discovered.add(gid);
      }
      for (const gid of ALL_GUN_IDS) {
        entries.push(buildGunEntry(gid, discovered.has(gid), activeSyns));
      }
      this.state.entries = entries;
      this.state.discoveredCount = discovered.size;
      this.state.totalCount = ALL_GUN_IDS.length;
    } else if (this.state.tab === "items") {
      const discActives = new Set<ActiveItemId>(records.discoveredActives);
      for (const a of p.activeItems) {
        discActives.add(a.itemId);
      }
      const discPassives = new Set<PassiveId>(records.discoveredPassives);
      for (const pid of p.passives) {
        discPassives.add(pid);
      }
      let foundCount = 0;
      for (const aid of ALL_ACTIVE_IDS) {
        const has = discActives.has(aid);
        if (has) foundCount += 1;
        entries.push(buildActiveEntry(aid, has));
      }
      for (const pid of ALL_PASSIVE_IDS) {
        const has = discPassives.has(pid);
        if (has) foundCount += 1;
        entries.push(buildPassiveEntry(pid, has, activeSyns));
      }
      this.state.entries = entries;
      this.state.discoveredCount = foundCount;
      this.state.totalCount = ALL_ACTIVE_IDS.length + ALL_PASSIVE_IDS.length;
    } else if (this.state.tab === "enemies") {
      const discEnemies = new Set<EnemyKind>(records.discoveredEnemies);
      for (const e of sim.enemies) {
        if (!e.isBoss && e.kind in ENEMIES) {
          discEnemies.add(e.kind as EnemyKind);
        }
      }
      let foundCount = 0;
      for (const ek of ALL_ENEMY_KINDS) {
        const has = discEnemies.has(ek);
        if (has) foundCount += 1;
        entries.push(buildEnemyEntry(ek, has));
      }
      this.state.entries = entries;
      this.state.discoveredCount = foundCount;
      this.state.totalCount = ALL_ENEMY_KINDS.length;
    } else {
      const discBosses = new Set<BossKind>(records.discoveredBosses);
      for (const e of sim.enemies) {
        if (e.isBoss && e.kind in BOSSES) {
          discBosses.add(e.kind as BossKind);
        }
      }
      let foundCount = 0;
      for (const bk of ALL_BOSS_KINDS) {
        const has = discBosses.has(bk);
        if (has) foundCount += 1;
        entries.push(buildBossEntry(bk, has));
      }
      this.state.entries = entries;
      this.state.discoveredCount = foundCount;
      this.state.totalCount = ALL_BOSS_KINDS.length;
    }

    if (this.state.entries.length === 0) {
      this.state.selectedIndex = 0;
    } else if (this.state.selectedIndex >= this.state.entries.length) {
      this.state.selectedIndex = this.state.entries.length - 1;
    }
  }

  private ensureSelectedVisible(): void {
    const selectedRow = Math.floor(this.state.selectedIndex / GRID_COLS);
    if (selectedRow < this.state.scrollRow) {
      this.state.scrollRow = selectedRow;
    } else if (selectedRow >= this.state.scrollRow + GRID_VISIBLE_ROWS) {
      this.state.scrollRow = selectedRow - GRID_VISIBLE_ROWS + 1;
    }
  }

  private canDropSelected(): boolean {
    if (this.state.tab !== "equipment" || this.lastSim?.phase === "select") {
      return false;
    }
    const entry = this.state.entries[this.state.selectedIndex];
    return Boolean(entry && entry.droppable && entry.dropSlotIndex !== undefined);
  }

  private updateDropButtonState(): void {
    if (!this.openFlag || this.state.tab !== "equipment" || this.lastSim?.phase === "select") {
      this.dropBtn.setVisible(false);
      return;
    }
    const entry = this.state.entries[this.state.selectedIndex];
    if (!entry || !entry.droppable) {
      this.dropBtn.setVisible(false);
      return;
    }
    const label =
      entry.dropKind === "weapon"
        ? "Drop Gun"
        : entry.dropKind === "active"
          ? "Drop Active"
          : "Drop Passive";
    this.dropBtn.label.text = label;
    this.dropBtn.setVisible(true);
    this.dropBtn.setFocused(true);
  }

  private triggerDropSelected(uiFoley?: AmmonomiconUiFoley): void {
    const sim = this.lastSim;
    if (!sim || sim.phase === "select") {
      return;
    }
    const entry = this.state.entries[this.state.selectedIndex];
    if (!entry || !entry.droppable || entry.dropSlotIndex === undefined) {
      this.state.dropNotice = "Starter gear cannot be dropped.";
      this.bookCanvas?.flagDirty();
      uiFoley?.onCancel?.();
      return;
    }

    const slotIdx = entry.dropSlotIndex;
    let dropped = false;
    if (entry.dropKind === "weapon") {
      dropped = this.callbacks.onDropWeapon
        ? this.callbacks.onDropWeapon(slotIdx)
        : this.fallbackDropWeapon(sim, slotIdx);
    } else if (entry.dropKind === "active") {
      dropped = this.callbacks.onDropActive
        ? this.callbacks.onDropActive(slotIdx)
        : this.fallbackDropActive(sim, slotIdx);
    } else if (entry.dropKind === "passive") {
      dropped = this.callbacks.onDropPassive
        ? this.callbacks.onDropPassive(slotIdx)
        : this.fallbackDropPassive(sim, slotIdx);
    }

    if (dropped) {
      this.state.dropNotice = `Dropped ${entry.name} onto the floor!`;
      this.lastSyncFingerprint = "";
      if (this.lastRecords) {
        this.rebuildEntries(sim, this.lastRecords);
      }
      this.ensureSelectedVisible();
      this.updateDropButtonState();
      this.bookCanvas?.flagDirty();
      uiFoley?.onConfirm?.();
    } else {
      this.state.dropNotice = "Cannot drop this item right now.";
      this.bookCanvas?.flagDirty();
      uiFoley?.onCancel?.();
    }
  }

  private fallbackDropWeapon(sim: GungeonSimulation, slotIndex: number): boolean {
    if (sim.phase === "select") {
      return false;
    }
    const weapons = sim.player.weapons;
    const slot = weapons[slotIndex];
    const starterGun = GUNGEONEERS[sim.player.gungeoneerId].startingGuns[0];
    if (!slot || weapons.length <= 1 || slot.gunId === starterGun) {
      return false;
    }
    const room = sim.getCurrentRoom();
    const dropPickup: PickupState = {
      id: 90_000 + room.pickups.length + Math.floor(sim.runTimeSec * 100),
      kind: "gun-drop",
      x: sim.player.x + sim.player.facingX * 28,
      y: sim.player.y + 10,
      vx: sim.player.facingX * 65,
      vy: 18,
      value: Math.max(0, Math.floor(slot.reserve)),
      gunId: slot.gunId,
      label: GUNS[slot.gunId].name,
      collected: false,
      magnetized: false,
      ageSec: 0,
    };
    room.pickups.push(dropPickup);
    weapons.splice(slotIndex, 1);
    if (sim.player.activeWeaponIndex >= weapons.length) {
      sim.player.activeWeaponIndex = Math.max(0, weapons.length - 1);
    }
    this.recomputeSynergies(sim);
    return true;
  }

  private fallbackDropActive(sim: GungeonSimulation, slotIndex: number): boolean {
    if (sim.phase === "select") {
      return false;
    }
    const slot = sim.player.activeItems[slotIndex];
    if (!slot || slot.consumed) {
      return false;
    }
    const room = sim.getCurrentRoom();
    const dropPickup: PickupState = {
      id: 91_000 + room.pickups.length + Math.floor(sim.runTimeSec * 100),
      kind: "active-drop",
      x: sim.player.x + sim.player.facingX * 28,
      y: sim.player.y + 10,
      vx: sim.player.facingX * 65,
      vy: 18,
      value: 1,
      activeItemId: slot.itemId,
      activeCharge: slot.chargeCurrent,
      label: ACTIVE_ITEMS[slot.itemId].name,
      collected: false,
      magnetized: false,
      ageSec: 0,
    };
    room.pickups.push(dropPickup);
    sim.player.activeItems.splice(slotIndex, 1);
    if (sim.player.activeItemIndex >= sim.player.activeItems.length) {
      sim.player.activeItemIndex = Math.max(0, sim.player.activeItems.length - 1);
    }
    return true;
  }

  private fallbackDropPassive(sim: GungeonSimulation, slotIndex: number): boolean {
    if (sim.phase === "select") {
      return false;
    }
    const passiveId = sim.player.passives[slotIndex];
    if (
      !passiveId ||
      passiveId === GUNGEONEERS[sim.player.gungeoneerId].startingPassive ||
      passiveId === "master-round"
    ) {
      return false;
    }
    const room = sim.getCurrentRoom();
    const dropPickup: PickupState = {
      id: 92_000 + room.pickups.length + Math.floor(sim.runTimeSec * 100),
      kind: "passive-drop",
      x: sim.player.x + sim.player.facingX * 28,
      y: sim.player.y + 10,
      vx: sim.player.facingX * 65,
      vy: 18,
      value: 1,
      passiveId,
      label: PASSIVES[passiveId].name,
      collected: false,
      magnetized: false,
      ageSec: 0,
    };
    room.pickups.push(dropPickup);
    sim.player.passives.splice(slotIndex, 1);
    this.recomputeSynergies(sim);
    return true;
  }

  private recomputeSynergies(sim: GungeonSimulation): void {
    const p = sim.player;
    const gunSet = new Set<GunId>(p.weapons.map((w) => w.gunId));
    const passiveSet = new Set<PassiveId>(p.passives);
    const next: typeof p.activeSynergies = [];
    for (const syn of SYNERGIES) {
      const gunOk = !syn.requiredGun || gunSet.has(syn.requiredGun);
      const passivesOk = syn.requiredPassives.every((pid) => passiveSet.has(pid));
      if (gunOk && passivesOk) {
        next.push(syn.id);
      }
    }
    p.activeSynergies = next;
  }

  private hitTestBook(
    screenX: number,
    screenY: number,
  ): { readonly kind: "tab" | "cell"; readonly index: number } | null {
    const lx = screenX - this.bookLeft;
    const ly = screenY - this.bookTop;

    // 1. Bookmark tabs
    if (ly >= TAB_TOP_Y && ly <= TAB_TOP_Y + TAB_H + 10) {
      for (let i = 0; i < TAB_META.length; i += 1) {
        const tx = TAB_START_X + i * (TAB_W + TAB_GAP);
        if (lx >= tx && lx <= tx + TAB_W) {
          return { kind: "tab", index: i };
        }
      }
    }

    // 2. 6-column left-page entry grid
    const relX = lx - GRID_LEFT;
    const relY = ly - GRID_TOP;
    if (relX >= 0 && relY >= 0) {
      const colSpan = GRID_CELL_W + GRID_GAP;
      const rowSpan = GRID_CELL_H + GRID_GAP;
      const col = Math.floor(relX / colSpan);
      const row = Math.floor(relY / rowSpan);
      if (
        col >= 0 &&
        col < GRID_COLS &&
        row >= 0 &&
        row < GRID_VISIBLE_ROWS &&
        relX - col * colSpan <= GRID_CELL_W &&
        relY - row * rowSpan <= GRID_CELL_H
      ) {
        const entryIndex = (this.state.scrollRow + row) * GRID_COLS + col;
        if (entryIndex >= 0 && entryIndex < this.state.entries.length) {
          return { kind: "cell", index: entryIndex };
        }
      }
    }

    return null;
  }

  private ensureBookCanvas(): void {
    if (this.bookCanvas === null) {
      this.bookCanvas = createCrispCanvas({
        width: BOOK_W,
        height: BOOK_H,
        quality: 1.5,
        cache: true,
        draw: (ctx) => {
          drawAmmonomiconBookCanvas(ctx, this.state, this.imageCache);
        },
      });
      this.bookActor.graphics.use(this.bookCanvas);
    }
  }

  private releaseBookCanvas(): void {
    if (this.bookCanvas !== null) {
      this.bookActor.graphics.remove("default");
      this.bookCanvas = null;
    }
  }
}
