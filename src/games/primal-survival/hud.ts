import { clamp01Finite } from "../../shared/gameMath.ts";
import { createSvgElement, fitHudToCanvas } from "../../shared/hudDom.ts";
import { appendInlineHintElements, type InlineHintToken } from "../../shared/xboxIcons.ts";
import {
  ALL_PLAYER_STATS,
  ALL_RESOURCE_IDS,
  BIOME_LABELS,
  DINO_SPECIES_SPECS,
  GAME_TITLE,
  HOTBAR_SLOT_COUNT,
  MAX_WATERSKIN_CHARGES,
  OBELISK_POS,
  RESOURCE_META,
  SUPPLY_BEACON_COLORS,
  WATER_Y,
  formatClockTime,
} from "./constants.ts";
import {
  CODEX_TABS,
  type CodexTabView,
  type ContainerFocusColumn,
  type ContainerFocusState,
  getCodexControlHints,
  hasNearbyStation,
  renderContainerTab,
  renderCraftTab,
  renderDinosTab,
  renderBlueprintsTab,
  renderIslandTab,
  renderStatAllocBar,
} from "./hudCodex.ts";
import {
  HUD_STYLES,
  LOGICAL_H,
  LOGICAL_W,
  STATUS_ICON_SPECS,
  STATUS_ORDER,
  TOOL_ICON_COLORS,
  TOOL_ICON_PATHS,
  VITAL_ICON_PATHS,
  VITAL_ORDER,
  type ControlHint,
  type StatusIconKey,
  type VitalKey,
  appendControlHint,
  buildIconSvg,
  createKeycap,
  renderControlHints,
} from "./hudStyles.ts";
import { isModularStructureKind } from "./survivalSystems.ts";
import type {
  PrimalSnapshot,
  DinoSnapshot,
  DinoSpeciesId,
  DinoStance,
  BlueprintId,
  HotbarSlotSnapshot,
  HudActions,
  CodexTab,
  ContextPromptSnapshot,
  InputMode,
  PromptAction,
  PromptHint,
  StegoPlateMode,
  ToolTierId,
  WeatherKind,
  WhistleWheelOption,
} from "./types.ts";
import { sampleTerrainHeight } from "./worldData.ts";

export type { HudActions } from "./types.ts";

export interface PrimalLoadingState {
  readonly active: boolean;
  /** Clamped 0..1 overall startup progress. */
  readonly progress: number;
  readonly stageLabel: string;
  readonly detailLabel: string;
}

const MAX_HARVEST_FEED_ROWS = 5;
const DAMAGE_NUMBER_POOL_SIZE = 6;
const HITMARKER_DURATION_SEC = 0.28;
const DAMAGE_NUMBER_DURATION_SEC = 0.9;
const COMPASS_MIN_PCT = 9;
const COMPASS_MAX_PCT = 91;
const COMPASS_MIN_GAP_PCT = 16;
/** Wider spacing while any marker carries its off-edge arrow. */
const COMPASS_ARROW_GAP_PCT = 19;
/** Half-angle the compass strip covers; anything further round is off its edge. */
const COMPASS_EDGE_DEG = 90;

const AUDIO_ON_ICON_PATH =
  "M3 9v6h4l5 4V5L7 9H3Zm13.5 3a4.5 4.5 0 0 0-2.5-4.03v8.05A4.5 4.5 0 0 0 16.5 12ZM14 3.23v2.06a7 7 0 0 1 0 13.42v2.06a9 9 0 0 0 0-17.54Z";
const AUDIO_MUTED_ICON_PATH =
  "M3 9v6h4l5 4V5L7 9H3Zm12.5 1.5L18 8l1.5 1.5L17 12l2.5 2.5L18 16l-2.5-2.5L13 16l-1.5-1.5L14 12l-2.5-2.5L13 8l2.5 2.5Z";
const HITMARKER_PATH = "M3 3l6.5 6.5M21 3l-6.5 6.5M3 21l6.5-6.5M21 21l-6.5-6.5";

/** Buttons whose second press overwrites the saved island. */
type ConfirmTarget = "new-run" | "restart";

const TITLE_START_LABEL = "Wake on Primeval Isle";
const ASCEND_NEW_LABEL = "New Island Run";
const PAUSE_RESTART_LABEL = "Restart Island";
const PAUSE_RESTART_INDEX = 1;
const CONFIRM_NEW_LABEL = "Erase save & start new?";
const CONFIRM_RESTART_LABEL = "Erase save & restart?";

const WHISTLE_WHEEL_RADIUS_PX = 164;

/** Depth at which B / Backspace dives instead of opening the Codex (matches sceneController.ts). */
const DEEP_WATER_MIN_DEPTH = 0.85;

/** The one control each prompt action uses, per device. `label` comes from the prompt itself. */
const PROMPT_CONTROLS: Readonly<Record<PromptAction, Omit<ControlHint, "label">>> = {
  place: { xbox: [{ glyph: "RT" }], keys: ["LMB"] },
  rotate: { xbox: [{ glyph: "RB" }], keys: ["R"] },
  "cycle-tier": { xbox: [{ glyph: "DPAD" }, "↑"], keys: ["1"] },
  // Esc releases the pointer lock first, which pauses instead of cancelling.
  cancel: { xbox: [{ glyph: "B" }], keys: ["B"] },
  interact: { xbox: [{ glyph: "X" }], keys: ["R"] },
  "mount-or-sedative": { xbox: [{ glyph: "Y" }], keys: ["Q"] },
  "demolish-hold": { xbox: ["Hold", { glyph: "Y" }], keys: ["Hold Q"] },
};

const PROMPT_HOLD_STEPS = 50;

/** Prompt hints, or the two classic labels paired with their controls when a prompt has none. */
export function resolvePromptHints(prompt: ContextPromptSnapshot): readonly PromptHint[] {
  if (prompt.hints && prompt.hints.length > 0) {
    return prompt.hints;
  }
  const primary: PromptAction =
    prompt.kind === "placement"
      ? "place"
      : prompt.kind === "mount-dino"
        ? "mount-or-sedative"
        : prompt.kind === "demolish-structure"
          ? "demolish-hold"
          : "interact";
  const hints: PromptHint[] = [{ action: primary, label: prompt.primaryLabel }];
  if (prompt.secondaryLabel) {
    const secondary: PromptAction =
      prompt.kind === "placement"
        ? "cancel"
        : prompt.kind === "mount-dino"
          ? "interact"
          : prompt.secondaryLabel.startsWith("Demolish")
            ? "demolish-hold"
            : "mount-or-sedative";
    hints.push({ action: secondary, label: prompt.secondaryLabel });
  }
  return hints;
}

function samePromptHints(
  a: readonly PromptHint[] | undefined,
  b: readonly PromptHint[] | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i]?.action !== b[i]?.action || a[i]?.label !== b[i]?.label) return false;
  }
  return true;
}

type HintStripState =
  | "foot"
  | "swimming"
  | "mounted"
  | "mounted-deep"
  | "perched"
  | "flying"
  | "placing"
  | "placing-modular";

const STRIP_CODEX: ControlHint = { xbox: [{ glyph: "B" }], keys: ["B"], label: "Codex" };
const STRIP_CODEX_UP: ControlHint = {
  xbox: [{ glyph: "DPAD" }, "↑"],
  keys: ["1"],
  label: "Codex",
};
const STRIP_WHISTLE: ControlHint = {
  xbox: [{ glyph: "DPAD" }, "↓"],
  keys: ["3"],
  label: "Whistle",
};
const STRIP_CAMERA: ControlHint = {
  xbox: [{ glyph: "LB" }, "+", { glyph: "DPAD" }, "↓"],
  keys: ["Shift+3"],
  label: "Cam",
};
const STRIP_PAUSE: ControlHint = { xbox: [{ glyph: "MENU" }], keys: ["Esc"], label: "Pause" };
const STRIP_SLOT: ControlHint = { xbox: [{ glyph: "RB" }], keys: ["F", "Wheel"], label: "Slot" };
const STRIP_ATTACK: ControlHint = { xbox: [{ glyph: "RT" }], keys: ["LMB"], label: "Attack" };
const STRIP_DISMOUNT: ControlHint = { xbox: [{ glyph: "Y" }], keys: ["Q"], label: "Dismount" };
const stripJump = (label: string): ControlHint => ({
  xbox: [{ glyph: "A" }],
  keys: ["Space"],
  label,
});
const stripHoldB = (label: string): ControlHint => ({
  xbox: ["Hold", { glyph: "B" }],
  keys: ["Hold B"],
  label,
});
const STRIP_PLACE: ControlHint = { ...PROMPT_CONTROLS.place, label: "Place" };
const STRIP_ROTATE: ControlHint = { ...PROMPT_CONTROLS.rotate, label: "Rotate" };
const STRIP_CANCEL: ControlHint = { ...PROMPT_CONTROLS.cancel, label: "Cancel Build" };

const HINT_STRIPS: Readonly<Record<HintStripState, readonly ControlHint[]>> = {
  foot: [STRIP_SLOT, STRIP_CODEX, STRIP_WHISTLE, STRIP_CAMERA, STRIP_PAUSE],
  swimming: [
    stripJump("Swim Up"),
    stripHoldB("Dive"),
    STRIP_SLOT,
    STRIP_CODEX_UP,
    STRIP_WHISTLE,
    STRIP_PAUSE,
  ],
  mounted: [
    STRIP_ATTACK,
    stripJump("Jump"),
    STRIP_DISMOUNT,
    STRIP_CODEX,
    STRIP_WHISTLE,
    STRIP_PAUSE,
  ],
  "mounted-deep": [
    STRIP_ATTACK,
    stripJump("Jump"),
    STRIP_DISMOUNT,
    STRIP_CODEX_UP,
    STRIP_WHISTLE,
    STRIP_PAUSE,
  ],
  perched: [
    STRIP_ATTACK,
    stripJump("Take Off"),
    STRIP_DISMOUNT,
    STRIP_CODEX,
    STRIP_WHISTLE,
    STRIP_PAUSE,
  ],
  flying: [
    stripJump("Climb"),
    stripHoldB("Descend"),
    STRIP_ATTACK,
    STRIP_DISMOUNT,
    STRIP_CODEX_UP,
    STRIP_PAUSE,
  ],
  placing: [STRIP_PLACE, STRIP_ROTATE, STRIP_CANCEL],
  "placing-modular": [
    STRIP_PLACE,
    STRIP_ROTATE,
    { ...PROMPT_CONTROLS["cycle-tier"], label: "Material" },
    STRIP_CANCEL,
  ],
};

function getHintStripState(snapshot: PrimalSnapshot): HintStripState {
  const p = snapshot.player;
  if (p.placementKind !== null) {
    return isModularStructureKind(p.placementKind) ? "placing-modular" : "placing";
  }
  const deep =
    p.underwater || (p.inWater && WATER_Y - sampleTerrainHeight(p.x, p.z) >= DEEP_WATER_MIN_DEPTH);
  if (p.mountedDinoId === null) {
    return deep ? "swimming" : "foot";
  }
  const dinos = snapshot.dinos;
  for (let i = 0; i < dinos.length; i += 1) {
    const d = dinos[i];
    if (d?.id !== p.mountedDinoId) continue;
    if (d.flying) return "flying";
    if (deep) return "mounted-deep";
    return d.species === "pteranodon" ? "perched" : "mounted";
  }
  return "mounted";
}

const WHISTLE_WHEEL_HINTS: readonly ControlHint[] = [
  { xbox: [{ glyph: "LS" }], keys: ["WASD"], label: "Aim" },
  {
    xbox: ["Release", { glyph: "DPAD" }, "↓ or", { glyph: "A" }],
    keys: ["Release 3", "Enter", "Click"],
    label: "Whistle",
  },
  { xbox: [{ glyph: "B" }], keys: ["Esc"], label: "Cancel" },
];

const TITLE_HINTS: readonly ControlHint[] = [
  { xbox: [{ glyph: "DPAD" }], keys: ["A", "D"], label: "Select" },
  { xbox: [{ glyph: "A" }], keys: ["Enter", "Click"], label: "Confirm" },
  { xbox: [{ glyph: "B" }], keys: ["Esc"], label: "Return to Launcher" },
];

/** While "Erase save?" is armed, cancel only disarms it. */
const TITLE_ARMED_HINTS: readonly ControlHint[] = [
  ...TITLE_HINTS.slice(0, 2),
  { xbox: [{ glyph: "B" }], keys: ["Esc"], label: "Keep Save" },
];

const CARDINALS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;

const WEATHER_LABELS: Readonly<Record<WeatherKind, string>> = {
  clear: "☀ CLEAR",
  rain: "🌧 RAIN",
  fog: "🌫 FOG",
};

export interface WhistleWheelSectorSpec {
  readonly index: number;
  readonly option: WhistleWheelOption;
  readonly label: string;
  readonly sublabel: string;
  readonly angleDeg: number;
}

const WHISTLE_STEP_DEG = 360 / 7;

export const WHISTLE_WHEEL_SECTORS: readonly WhistleWheelSectorSpec[] = [
  {
    index: 0,
    option: "follow",
    label: "FOLLOW ALL",
    sublabel: "Call pack",
    angleDeg: -90,
  },
  {
    index: 1,
    option: "stay",
    label: "STOP ALL",
    sublabel: "Hold position",
    angleDeg: -90 + WHISTLE_STEP_DEG,
  },
  {
    index: 2,
    option: "attack-target",
    label: "ATTACK TARGET",
    sublabel: "Focus aimed dino",
    angleDeg: -90 + WHISTLE_STEP_DEG * 2,
  },
  {
    index: 3,
    option: "move-to",
    label: "MOVE TO",
    sublabel: "Send to marker",
    angleDeg: -90 + WHISTLE_STEP_DEG * 3,
  },
  {
    index: 4,
    option: "stance-passive",
    label: "PASSIVE",
    sublabel: "Ignore threats",
    angleDeg: -90 + WHISTLE_STEP_DEG * 4,
  },
  {
    index: 5,
    option: "stance-neutral",
    label: "NEUTRAL",
    sublabel: "Defend pack",
    angleDeg: -90 + WHISTLE_STEP_DEG * 5,
  },
  {
    index: 6,
    option: "stance-aggressive",
    label: "AGGRESSIVE",
    sublabel: "Attack on sight",
    angleDeg: -90 + WHISTLE_STEP_DEG * 6,
  },
];

function optionToSectorIndex(option: WhistleWheelOption): number {
  switch (option) {
    case "follow":
      return 0;
    case "stay":
      return 1;
    case "attack-target":
      return 2;
    case "move-to":
      return 3;
    case "stance-passive":
      return 4;
    case "stance-neutral":
      return 5;
    case "stance-aggressive":
      return 6;
  }
}

interface PauseControlRow {
  readonly action: string;
  readonly xboxTokens: readonly InlineHintToken[];
  readonly keyboardKeys: readonly string[];
}

interface PauseTipSpec {
  readonly title: string;
  readonly colorHex: string;
  readonly xboxTokens: readonly InlineHintToken[];
  readonly keyboardParts: readonly (string | { readonly key: string })[];
}

const PAUSE_CONTROL_ROWS: readonly PauseControlRow[] = [
  { action: "Move / Steer Mount / Swim", xboxTokens: [{ glyph: "LS" }], keyboardKeys: ["WASD"] },
  { action: "Look / Orbit Camera", xboxTokens: [{ glyph: "RS" }], keyboardKeys: ["Mouse"] },
  { action: "Harvest / Attack / Place", xboxTokens: [{ glyph: "RT" }], keyboardKeys: ["LMB"] },
  {
    action: "Aim / Throw / Mount Special",
    xboxTokens: [{ glyph: "LT" }],
    keyboardKeys: ["RMB", "E"],
  },
  { action: "Jump / Swim Up / Take Off", xboxTokens: [{ glyph: "A" }], keyboardKeys: ["Space"] },
  {
    action: "Sprint / Crouch",
    xboxTokens: ["Hold ", { glyph: "LB" }, " / ", { glyph: "LB" }, "+", { glyph: "Y" }],
    keyboardKeys: ["Hold Shift", "Shift+Q"],
  },
  {
    action: "Dive Underwater / Flyer Descend",
    xboxTokens: ["Hold ", { glyph: "B" }],
    keyboardKeys: ["Hold B"],
  },
  {
    action: "Interact / Open Tame Inventory",
    xboxTokens: [{ glyph: "X" }],
    keyboardKeys: ["R"],
  },
  {
    action: "Ride / Dismount / Feed Sedative",
    xboxTokens: [{ glyph: "Y" }],
    keyboardKeys: ["Q"],
  },
  {
    action: "Demolish Structure",
    xboxTokens: ["Hold ", { glyph: "Y" }],
    keyboardKeys: ["Hold Q"],
  },
  {
    action: "Hotbar Next / Previous",
    xboxTokens: [{ glyph: "RB" }, " / ", { glyph: "DPAD" }, "←"],
    keyboardKeys: ["F", "4", "Wheel"],
  },
  {
    action: "Rotate Build Right / Left",
    xboxTokens: [{ glyph: "RB" }, " / ", { glyph: "LB" }],
    keyboardKeys: ["R", "Q", "Wheel"],
  },
  {
    action: "Codex / Build Tier Cycle",
    xboxTokens: [{ glyph: "B" }, " / ", { glyph: "DPAD" }, "↑"],
    keyboardKeys: ["B", "1"],
  },
  {
    action: "Whistle (Hold for Wheel) / 3rd-Person View",
    xboxTokens: [{ glyph: "DPAD" }, "↓ / ", { glyph: "LB" }, "+", { glyph: "DPAD" }, "↓"],
    keyboardKeys: ["3", "Shift+3"],
  },
  {
    action: "Pause / Cancel Build",
    xboxTokens: [{ glyph: "MENU" }, " / ", { glyph: "B" }],
    keyboardKeys: ["Esc", "B"],
  },
];

const PAUSE_TIPS: readonly PauseTipSpec[] = [
  {
    title: "MODULAR BASES, CONTAINERS & METAL TIER",
    colorHex: "#4FE8FF",
    xboxTokens: [
      "Snap Foundations, Walls, Doorframes & Roofs (cycle Thatch/Wood/Stone with ",
      { glyph: "DPAD" },
      "↑). In 3-column Containers use ",
      { glyph: "DPAD" },
      "←→ for center recipes/fuel. On the Codex Craft tab, repair tools (",
      { glyph: "RT" },
      ") or drop heavy items (",
      { glyph: "X" },
      ").",
    ],
    keyboardParts: [
      "Snap Foundations, Walls, Doorframes & Roofs (cycle Thatch/Wood/Stone with ",
      { key: "1" },
      "). In 3-column Containers use ",
      { key: "A/D" },
      " for center recipes/fuel. On the Codex Craft tab, click Repair or press ",
      { key: "R" },
      " to drop heavy items.",
    ],
  },
  {
    title: "PASSIVE & KNOCKOUT TAMING + LEVELING",
    colorHex: "#C084FC",
    xboxTokens: [
      "Hand-feed Dodos with ",
      { glyph: "X" },
      ", or Bola & KO 10 other species. Press ",
      { glyph: "Y" },
      " to Ride Mount or ",
      { glyph: "X" },
      " to Open Inventory & spend Dino Stat Points in the center column!",
    ],
    keyboardParts: [
      "Hand-feed Dodos with ",
      { key: "R" },
      ", or Bola & KO 10 other species. Press ",
      { key: "Q" },
      " to Ride Mount or ",
      { key: "R" },
      " to Open Inventory & spend Dino Stat Points in the center column!",
    ],
  },
  {
    title: "7-SECTOR WHISTLE WHEEL, FLYERS & DIVING",
    colorHex: "#4ADE80",
    xboxTokens: [
      "Hold ",
      { glyph: "DPAD" },
      "↓ for the 7-sector Whistle Wheel. Hold ",
      { glyph: "B" },
      " to dive for Silica Pearls or descend on a Pteranodon, and trigger mount specials with ",
      { glyph: "LT" },
      "!",
    ],
    keyboardParts: [
      "Hold ",
      { key: "3" },
      " for the 7-sector Whistle Wheel. Hold ",
      { key: "B" },
      " to dive for Silica Pearls or descend on a Pteranodon, and trigger mount specials with ",
      { key: "RMB" },
      "!",
    ],
  },
  {
    title: "FIELD JOURNALS, ARTIFACT CAVE & BOSS",
    colorHex: "#FBBF24",
    xboxTokens: [
      "Discover 5 Field Journals for stacking 2× XP boosts, brave the NW Highland Artifact Cave & Supply Beacons for 3 Artifacts, and defeat the Obelisk Guardian!",
    ],
    keyboardParts: [
      "Discover 5 Field Journals for stacking 2× XP boosts, brave the NW Highland Artifact Cave & Supply Beacons for 3 Artifacts, and defeat the Obelisk Guardian!",
    ],
  },
];

export function formatSpoilCountdown(seconds: number): string {
  const total = Math.max(0, Math.ceil(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins)}:${String(secs).padStart(2, "0")}`;
}

export function formatHeadingCardinal(yawRad: number): string {
  const safe = Number.isFinite(yawRad) ? yawRad : 0;
  const deg = ((((safe * 180) / Math.PI) % 360) + 360) % 360;
  const idx = Math.round(deg / 45) % 8;
  return CARDINALS[idx] ?? "N";
}

export function computeRelativeBearingDeg(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  targetX: number,
  targetZ: number,
): number {
  const dx = targetX - playerX;
  const dz = targetZ - playerZ;
  if (Math.hypot(dx, dz) < 0.01) {
    return 0;
  }
  const targetYaw = Math.atan2(dx, dz);
  const diff = Math.atan2(Math.sin(targetYaw - playerYaw), Math.cos(targetYaw - playerYaw));
  return Math.round((diff * 180) / Math.PI);
}

export function computeDistanceMeters(x1: number, z1: number, x2: number, z2: number): number {
  const dist = Math.hypot(x2 - x1, z2 - z1);
  return Number.isFinite(dist) ? Math.round(dist) : 0;
}

function bearingToCompassPercent(bearingDeg: number): number {
  const clamped = Math.max(-COMPASS_EDGE_DEG, Math.min(COMPASS_EDGE_DEG, bearingDeg));
  return Math.round(50 + clamped * (45 / COMPASS_EDGE_DEG));
}

/**
 * Separates horizontally colliding compass marker percentages via Pool Adjacent Violators (PAV)
 * so every visible marker stays within `[minPct, maxPct]` with at least `minGapPct` center spacing.
 */
export function resolveCompassMarkerPositions(
  rawPcts: readonly number[],
  minGapPct = COMPASS_MIN_GAP_PCT,
  minPct = COMPASS_MIN_PCT,
  maxPct = COMPASS_MAX_PCT,
): number[] {
  const n = rawPcts.length;
  if (n === 0) {
    return [];
  }
  if (n === 1) {
    const val = Math.max(minPct, Math.min(maxPct, rawPcts[0] ?? 50));
    return [Math.round(val * 10) / 10];
  }

  const order: number[] = [];
  for (let i = 0; i < n; i += 1) {
    order.push(i);
  }
  order.sort((a, b) => (rawPcts[a] ?? 50) - (rawPcts[b] ?? 50) || a - b);

  const gap = Math.min(minGapPct, (maxPct - minPct) / (n - 1));
  const blocks: { start: number; end: number; sum: number; count: number }[] = [];
  for (let i = 0; i < n; i += 1) {
    const origIdx = order[i] ?? 0;
    const clampedX = Math.max(minPct, Math.min(maxPct, rawPcts[origIdx] ?? 50));
    blocks.push({ start: i, end: i, sum: clampedX - i * gap, count: 1 });
    while (blocks.length >= 2) {
      const curr = blocks[blocks.length - 1];
      const prev = blocks[blocks.length - 2];
      if (!curr || !prev) break;
      if (prev.sum / prev.count <= curr.sum / curr.count) break;
      prev.end = curr.end;
      prev.sum += curr.sum;
      prev.count += curr.count;
      blocks.pop();
    }
  }

  const upper = maxPct - (n - 1) * gap;
  const out = new Array<number>(n).fill(50);
  for (let b = 0; b < blocks.length; b += 1) {
    const block = blocks[b];
    if (!block) continue;
    const z = Math.max(minPct, Math.min(upper, block.sum / block.count));
    for (let i = block.start; i <= block.end; i += 1) {
      const origIdx = order[i] ?? 0;
      out[origIdx] = Math.round((z + i * gap) * 10) / 10;
    }
  }
  return out;
}

interface CompassMarkerRefs {
  readonly el: HTMLSpanElement;
  readonly icon: string;
  visible: boolean | null;
  dist: number;
  /** `-1` / `1` when the target is behind the left / right edge, `0` while it is on the strip. */
  side: -1 | 0 | 1;
  rawPct: number;
  pct: number;
}

function createCompassMarkerRefs(el: HTMLSpanElement, icon: string): CompassMarkerRefs {
  return { el, icon, visible: null, dist: -1, side: 0, rawPct: -1, pct: -1 };
}

interface VitalCellRefs {
  readonly row: HTMLDivElement;
  readonly cell: HTMLDivElement;
  readonly fill: HTMLDivElement;
  readonly num: HTMLSpanElement;
}

interface HotbarSlotRefs {
  readonly btn: HTMLButtonElement;
  readonly count: HTMLSpanElement;
  readonly iconWrap: HTMLDivElement;
  readonly label: HTMLSpanElement;
  readonly durabilityFill: HTMLSpanElement;
  lastToolId: ToolTierId | null;
  lastLabel: string;
  lastUnlocked: boolean | null;
  lastCount: number | null;
  lastActive: boolean | null;
  lastDurabilityPct: number;
  lastDurabilityClass: string;
}

interface MilestoneRowRefs {
  readonly row: HTMLDivElement;
  readonly check: HTMLSpanElement;
  readonly text: HTMLSpanElement;
}

interface HarvestFeedRowRefs {
  readonly el: HTMLDivElement;
  lastVisible: boolean;
  lastId: number;
  lastText: string;
  lastColor: string;
  lastAlphaBucket: number;
}

interface PooledDamageNumberSlot {
  readonly el: HTMLDivElement;
  active: boolean;
  remaining: number;
  startX: number;
  startY: number;
  torpor: boolean;
}

interface WhistleSectorRefs {
  readonly btn: HTMLButtonElement;
  readonly spec: WhistleWheelSectorSpec;
}

/**
 * 10-foot Xbox TV & PC holographic Wrist Codex HUD for Primal Survival (`primal-survival`).
 * Uses strict dirty-checking caches for zero per-frame DOM churn and zero `backdrop-filter`.
 */
export class PrimalHud {
  private readonly actions: HudActions;
  private readonly styleEl: HTMLStyleElement | null;
  private readonly root: HTMLDivElement | null;

  // Vignettes (5 edge effects)
  private readonly hurtVignetteEl: HTMLDivElement | null = null;
  private readonly coldVignetteEl: HTMLDivElement | null = null;
  private readonly venomVignetteEl: HTMLDivElement | null = null;
  private readonly underwaterVignetteEl: HTMLDivElement | null = null;
  private readonly heatVignetteEl: HTMLDivElement | null = null;

  // Live Playing HUD
  private readonly playingHudEl: HTMLDivElement | null = null;
  private readonly clockEl: HTMLSpanElement | null = null;
  private readonly tempEl: HTMLSpanElement | null = null;
  private readonly biomeEl: HTMLSpanElement | null = null;
  private readonly obeliskDistEl: HTMLSpanElement | null = null;
  private readonly weatherChipEl: HTMLSpanElement | null = null;
  private readonly waterskinChipEl: HTMLSpanElement | null = null;
  private readonly cameraChipEl: HTMLSpanElement | null = null;
  private readonly xpBoostChipEl: HTMLSpanElement | null = null;
  private readonly spoilChipEl: HTMLSpanElement | null = null;
  private readonly milestoneRows: MilestoneRowRefs[] = [];
  private readonly packChipEl: HTMLSpanElement | null = null;
  private readonly armorChipEl: HTMLSpanElement | null = null;
  private readonly harvestFeedRows: HarvestFeedRowRefs[] = [];

  // Compass, Boss Bar, Field Journal Dossier & Toast
  private readonly compassHeadingEl: HTMLSpanElement | null = null;
  private readonly compassObelisk: CompassMarkerRefs | null = null;
  private readonly compassBeacon: CompassMarkerRefs | null = null;
  private readonly compassBed: CompassMarkerRefs | null = null;
  private readonly compassDeath: CompassMarkerRefs | null = null;
  private readonly compassMarkers: readonly CompassMarkerRefs[] = [];
  private readonly bossBarEl: HTMLDivElement | null = null;
  private readonly bossNameEl: HTMLSpanElement | null = null;
  private readonly bossHpTextEl: HTMLSpanElement | null = null;
  private readonly bossHpFillEl: HTMLDivElement | null = null;
  private readonly journalBannerEl: HTMLDivElement | null = null;
  private readonly journalKickerEl: HTMLSpanElement | null = null;
  private readonly journalXpPillEl: HTMLSpanElement | null = null;
  private readonly journalTitleEl: HTMLDivElement | null = null;
  private readonly journalExcerptEl: HTMLDivElement | null = null;
  private readonly toastEl: HTMLDivElement | null = null;

  // Dino Scan Bracket
  private readonly dinoScanEl: HTMLDivElement | null = null;
  private readonly scanNameEl: HTMLSpanElement | null = null;
  private readonly scanTagEl: HTMLSpanElement | null = null;
  private readonly scanDietEl: HTMLSpanElement | null = null;
  private readonly scanStanceChipEl: HTMLSpanElement | null = null;
  private readonly scanBolaChipEl: HTMLSpanElement | null = null;
  private readonly scanBleedChipEl: HTMLSpanElement | null = null;
  private readonly scanPassiveChipEl: HTMLSpanElement | null = null;
  private readonly scanHpTextEl: HTMLSpanElement | null = null;
  private readonly scanHpFillEl: HTMLDivElement | null = null;
  private readonly scanTorporRowEl: HTMLDivElement | null = null;
  private readonly scanTorporTextEl: HTMLSpanElement | null = null;
  private readonly scanTorporFillEl: HTMLDivElement | null = null;
  private readonly scanTameRowEl: HTMLDivElement | null = null;
  private readonly scanTameTextEl: HTMLSpanElement | null = null;
  private readonly scanTameFillEl: HTMLDivElement | null = null;

  // Mount Vitals
  private readonly mountCardEl: HTMLDivElement | null = null;
  private readonly mountNameEl: HTMLSpanElement | null = null;
  private readonly mountModeBadgeEl: HTMLSpanElement | null = null;
  private readonly mountHpTextEl: HTMLSpanElement | null = null;
  private readonly mountHpFillEl: HTMLDivElement | null = null;
  private readonly mountStamTextEl: HTMLSpanElement | null = null;
  private readonly mountStamFillEl: HTMLDivElement | null = null;
  private readonly mountHintsEl: HTMLDivElement | null = null;

  // Center Crosshair, ADS Tension Brackets, Hitmarker, Pooled Damage Numbers & Prompt
  private readonly crosshairEl: HTMLDivElement | null = null;
  private readonly adsBracketsEl: HTMLDivElement | null = null;
  private readonly adsLeftBracketEl: HTMLSpanElement | null = null;
  private readonly adsRightBracketEl: HTMLSpanElement | null = null;
  private readonly hitmarkerEl: HTMLDivElement | null = null;
  private readonly hitmarkerPathEl: Element | null = null;
  private readonly damageNumberPool: PooledDamageNumberSlot[] = [];
  private damagePoolCursor = 0;
  private hitmarkerRemaining = 0;
  private hitmarkerTorpor = false;
  private readonly promptEl: HTMLDivElement | null = null;
  private readonly promptTitleEl: HTMLDivElement | null = null;
  private readonly promptPrimaryEl: HTMLDivElement | null = null;
  private readonly promptSecondaryEl: HTMLDivElement | null = null;

  // Bottom-Left Status Badges & Bottom-Right Player Torpor + Vitals Stack
  private readonly statusBadges = new Map<StatusIconKey, HTMLDivElement>();
  private readonly playerTorporEl: HTMLDivElement | null = null;
  private readonly playerTorporLabelEl: HTMLSpanElement | null = null;
  private readonly playerTorporValEl: HTMLSpanElement | null = null;
  private readonly playerTorporFillEl: HTMLDivElement | null = null;
  private readonly vitalCells = new Map<VitalKey, VitalCellRefs>();

  // Hotbar
  private readonly hotbarSlots: HotbarSlotRefs[] = [];
  private readonly hotbarHintsEl: HTMLDivElement | null = null;

  // Whistle Radial Wheel Overlay
  private readonly whistleOverlayEl: HTMLDivElement | null = null;
  private readonly whistleSectorRefs: WhistleSectorRefs[] = [];
  private readonly whistleCenterActiveEl: HTMLSpanElement | null = null;
  private readonly whistleHintsEl: HTMLDivElement | null = null;
  private whistleWheelOverrideOpen = false;
  private whistleWheelOverrideIndex: number | null = null;
  private lastWhistleOpen = false;
  private lastWhistleSectorIdx = -1;
  private lastWhistleHintsXbox: boolean | null = null;

  // Title Overlay
  private readonly titleOverlayEl: HTMLDivElement | null = null;
  private readonly titleStartBtn: HTMLButtonElement | null = null;
  private readonly titleContinueBtn: HTMLButtonElement | null = null;
  private readonly titleLauncherBtn: HTMLButtonElement | null = null;
  private readonly titleHintsEl: HTMLDivElement | null = null;

  // Wrist Codex Overlay
  private readonly codexOverlayEl: HTMLDivElement | null = null;
  private readonly codexLevelEl: HTMLSpanElement | null = null;
  private readonly codexWeightEl: HTMLSpanElement | null = null;
  private readonly codexBpEl: HTMLSpanElement | null = null;
  private readonly codexStatPtsEl: HTMLSpanElement | null = null;
  private readonly codexTabBtns = new Map<CodexTab, HTMLButtonElement>();
  private readonly codexStatBarEl: HTMLDivElement | null = null;
  private readonly codexStatBtns: HTMLButtonElement[] = [];
  private codexStatFocusIndex: number | null = 0;
  private containerFocus: ContainerFocusState = { column: "player", index: 0 };
  private armedUnclaimDinoId: string | null = null;
  private readonly codexPouchEl: HTMLDivElement | null = null;
  private readonly codexBodyEl: HTMLDivElement | null = null;
  private readonly codexScrollCueEl: HTMLDivElement | null = null;
  private readonly codexFooterEl: HTMLDivElement | null = null;
  private lastCodexTab: CodexTab | null = null;
  private lastCodexScrollCueVisible = false;

  // Pause Overlay
  private readonly pauseOverlayEl: HTMLDivElement | null = null;
  private readonly pauseSubEl: HTMLDivElement | null = null;
  private readonly pauseAudioBtn: HTMLButtonElement | null = null;
  private readonly pauseCtrlListEl: HTMLDivElement | null = null;
  private readonly pauseTipListEl: HTMLDivElement | null = null;
  private readonly pauseButtons: HTMLButtonElement[] = [];

  // Death Overlay
  private readonly deathOverlayEl: HTMLDivElement | null = null;
  private readonly deathDescEl: HTMLDivElement | null = null;
  private readonly deathRespawnBtn: HTMLButtonElement | null = null;
  private readonly deathLauncherBtn: HTMLButtonElement | null = null;

  // Ascension Overlay
  private readonly ascendOverlayEl: HTMLDivElement | null = null;
  private readonly ascendRankEl: HTMLDivElement | null = null;
  private readonly ascendScoreEl: HTMLDivElement | null = null;
  private readonly ascendDaysEl: HTMLDivElement | null = null;
  private readonly ascendLevelEl: HTMLDivElement | null = null;
  private readonly ascendTamedEl: HTMLDivElement | null = null;
  private readonly ascendBeaconsEl: HTMLDivElement | null = null;
  private readonly ascendStructuresEl: HTMLDivElement | null = null;
  private readonly ascendContinueBtn: HTMLButtonElement | null = null;
  private readonly ascendNewBtn: HTMLButtonElement | null = null;
  private readonly ascendLauncherBtn: HTMLButtonElement | null = null;

  // Dedicated Opaque Loading Overlay
  private readonly loadingOverlayEl: HTMLDivElement | null = null;
  private readonly loadingStageEl: HTMLDivElement | null = null;
  private readonly loadingPctEl: HTMLSpanElement | null = null;
  private readonly loadingBarEl: HTMLDivElement | null = null;
  private readonly loadingDetailEl: HTMLDivElement | null = null;
  private readonly loadingHintsEl: HTMLDivElement | null = null;
  private lastLoadingVisible = false;
  private lastLoadingPct = -1;
  private lastLoadingBarScale = "";
  private lastLoadingStage: string | null = null;
  private lastLoadingDetail: string | null = null;
  private lastLoadingHintXbox: boolean | null = null;

  // Dirty-check caches for zero per-frame DOM churn
  private lastInputMode: InputMode | null = null;
  private lastMode: PrimalSnapshot["mode"] | null = null;
  private lastOverlay: PrimalSnapshot["activeOverlay"] | null = null;
  private lastVigHurtBucket = -1;
  private lastVigCold: boolean | null = null;
  private lastVigVenom: boolean | null = null;
  private lastVigUnderwater: boolean | null = null;
  private lastVigHeat: boolean | null = null;
  private lastEnvDay = -1;
  private lastEnvMins = -1;
  private lastEnvBiome: PrimalSnapshot["biome"] | null = null;
  private lastEnvTempInt = Number.NaN;
  private lastEnvTempState = -1;
  private lastEnvObDist = -1;
  private lastEnvWeather: WeatherKind | null = null;
  private lastHasWaterskin: boolean | null = null;
  private lastWaterskinCharges = -1;
  private lastCameraView: PrimalSnapshot["player"]["cameraView"] | null = null;
  private lastXpBoostSec = -1;
  private lastSpoilKind: 0 | 1 | 2 = 0;
  private lastSpoilSec = -1;
  private lastSpoilUrgent: boolean | null = null;
  private lastMsSurvived: boolean | null = null;
  private lastMsMastered: boolean | null = null;
  private lastMsArtifacts = -1;
  private lastMsArtifactsReq = -1;
  private lastMsTamedCount = -1;
  private lastMsWhistle: PrimalSnapshot["whistleMode"] | null = null;
  private lastMsArmorTier = -1;
  private lastCompassYawDeg = -1;
  private lastCompassCardinal = "";
  private lastCompassBeaconColor = "";
  private lastBossActive: boolean | null = null;
  private lastBossName = "";
  private lastBossHpInt = -1;
  private lastBossMaxHpInt = -1;
  private lastJournalBannerId: string | null = null;
  private lastJournalBoostSec = -1;
  private lastJournalBannerBossOffset: boolean | null = null;
  private lastToastText: string | null = null;
  private lastToastTone: string | null = null;
  private lastToastBossOffset: boolean | null = null;
  private lastToastJournalOffset: boolean | null = null;
  private lastScanVisible = false;
  private lastScanMountOffset: boolean | null = null;
  private lastScanId: string | null = null;
  private lastScanLevel = -1;
  private lastScanAiState: DinoSnapshot["aiState"] | null = null;
  private lastScanTamed: boolean | null = null;
  private lastScanHostile: boolean | null = null;
  private lastScanBoss: boolean | null = null;
  private lastScanStance: DinoStance | null = null;
  private lastScanBolaSec = -1;
  private lastScanBleedSec = -1;
  private lastScanPassive: boolean | null = null;
  private lastScanPlateMode: StegoPlateMode | null = null;
  private lastScanHpInt = -1;
  private lastScanMaxHpInt = -1;
  private lastScanTorporInt = -1;
  private lastScanMaxTorporInt = -1;
  private lastScanTamePct = -1;
  private lastScanTePct = -1;
  private lastScanHungerReady: boolean | null = null;
  private lastScanShowTorpor: boolean | null = null;
  private lastScanShowTame: boolean | null = null;
  private lastMountVisible = false;
  private lastMountId: string | null = null;
  private lastMountLevel = -1;
  private lastMountHpInt = -1;
  private lastMountMaxHpInt = -1;
  private lastMountStamInt = -1;
  private lastMountMaxStamInt = -1;
  private lastMountModeLabel = "";
  private lastMountHintsSpecies: DinoSpeciesId | null = null;
  private lastMountHintsXbox: boolean | null = null;
  private lastVitalHp = -1;
  private lastVitalMaxHp = -1;
  private lastVitalStam = -1;
  private lastVitalMaxStam = -1;
  private lastVitalFood = -1;
  private lastVitalMaxFood = -1;
  private lastVitalWater = -1;
  private lastVitalMaxWater = -1;
  private lastVitalOxygenVisible: boolean | null = null;
  private lastVitalOxygen = -1;
  private lastVitalMaxOxygen = -1;
  private lastVitalWeight = -1;
  private lastVitalMaxWeight = -1;
  private lastVitalEncumbered: boolean | null = null;
  private lastVitalInjured: boolean | null = null;
  private lastVitalLevel = -1;
  private lastVitalXpPct = -1;
  private lastVitalStatPoints = -1;
  private lastPlayerTorporVisible: boolean | null = null;
  private lastPlayerTorporInt = -1;
  private lastPlayerTorporMax = -1;
  private lastPlayerUnconscious: boolean | null = null;
  private lastStatusCold: boolean | null = null;
  private lastStatusHot: boolean | null = null;
  private lastStatusInjured: boolean | null = null;
  private lastStatusEncumbered: boolean | null = null;
  private lastStatusFire: boolean | null = null;
  private lastStatusSheltered: boolean | null = null;
  private lastStatusHome: boolean | null = null;
  private lastStatusXpBoost: boolean | null = null;
  private lastStatusCrouch: boolean | null = null;
  private lastStatusVenom: boolean | null = null;
  private lastAdsDrawBucket = 0;
  private lastPromptKind: PrimalSnapshot["prompt"]["kind"] | null = null;
  private lastPromptTitle = "";
  private lastPromptPrimary = "";
  private lastPromptSecondary: string | null = null;
  private lastPromptActiveTarget: boolean | null = null;
  private lastPromptInvalid: boolean | null = null;
  private lastPromptXbox: boolean | null = null;
  private lastPromptHints: readonly PromptHint[] | undefined = undefined;
  private lastPromptHoldStep = 0;
  private promptHoldFillEl: HTMLSpanElement | null = null;
  private lastHintStripState: HintStripState | null = null;
  private lastHintStripXbox: boolean | null = null;
  private confirmArmed: ConfirmTarget | null = null;
  private lastTitleSig = "";
  private lastCodexSig = "";
  private lastCodexViewKey: string | null = null;
  private lastCodexSelectionKey = "";
  private codexView: CodexTabView | null = null;
  /** Set while the mouse owns the scroll position; the next selection change takes it back. */
  private codexPointerScroll = false;
  private lastPauseGuideSig = "";
  private lastPauseFocus = -1;
  private lastAudioMuted: boolean | null = null;
  private lastAudioHintXbox: boolean | null = null;
  private lastDeathSig = "";
  private lastAscendSig = "";
  private disposed = false;

  constructor(
    container: HTMLElement,
    actions: HudActions,
    initialWidth = LOGICAL_W,
    initialHeight = LOGICAL_H,
  ) {
    this.actions = actions;
    const doc = container.ownerDocument as Document | null | undefined;
    if (
      !doc ||
      typeof container.appendChild !== "function" ||
      typeof Reflect.get(doc, "createElement") !== "function"
    ) {
      this.styleEl = null;
      this.root = null;
      return;
    }

    const probe = doc.createElement("div");
    if (!("classList" in probe) || typeof probe.appendChild !== "function") {
      this.styleEl = null;
      this.root = null;
      return;
    }

    const style = doc.createElement("style");
    style.setAttribute("id", "primal-hud-styles");
    style.textContent = HUD_STYLES;
    const styleTarget = doc.head as HTMLElement | null;
    (styleTarget ?? container).appendChild(style);
    this.styleEl = style;

    const root = doc.createElement("div");
    root.className = "primal-hud-root";
    root.dataset["primalHud"] = "true";
    root.dataset["inputMode"] = "keyboard-mouse";
    container.appendChild(root);
    this.root = root;
    // A clicked button must not keep DOM focus: Enter would click it again besides confirming
    root.addEventListener("mousedown", (e) => {
      if (e.target instanceof Element && e.target.closest("button")) {
        e.preventDefault();
      }
    });

    // 5 Full-Screen Edge Vignettes
    const makeVignette = (kind: string, field: string): HTMLDivElement => {
      const el = doc.createElement("div");
      el.className = `primal-vignette ${kind}`;
      el.dataset["hudField"] = field;
      root.appendChild(el);
      return el;
    };
    this.hurtVignetteEl = makeVignette("hurt", "hurt-vignette");
    this.coldVignetteEl = makeVignette("cold", "cold-vignette");
    this.venomVignetteEl = makeVignette("venom", "venom-vignette");
    this.underwaterVignetteEl = makeVignette("underwater", "underwater-vignette");
    this.heatVignetteEl = makeVignette("heat", "heat-vignette");

    // Live Playing HUD
    const playing = this.buildPlayingHud(doc);
    root.appendChild(playing.layer);
    this.playingHudEl = playing.layer;
    this.clockEl = playing.clock;
    this.tempEl = playing.temp;
    this.biomeEl = playing.biome;
    this.obeliskDistEl = playing.obeliskDist;
    this.weatherChipEl = playing.weatherChip;
    this.waterskinChipEl = playing.waterskinChip;
    this.cameraChipEl = playing.cameraChip;
    this.xpBoostChipEl = playing.xpBoostChip;
    this.spoilChipEl = playing.spoilChip;
    this.packChipEl = playing.packChip;
    this.armorChipEl = playing.armorChip;
    this.compassHeadingEl = playing.compassHeading;
    this.compassObelisk = createCompassMarkerRefs(playing.compassObelisk, "▲");
    this.compassBeacon = createCompassMarkerRefs(playing.compassBeacon, "◆");
    this.compassBed = createCompassMarkerRefs(playing.compassBed, "⌂");
    this.compassDeath = createCompassMarkerRefs(playing.compassDeath, "✚");
    this.compassMarkers = [
      this.compassObelisk,
      this.compassBeacon,
      this.compassBed,
      this.compassDeath,
    ];
    this.bossBarEl = playing.bossBar;
    this.bossNameEl = playing.bossName;
    this.bossHpTextEl = playing.bossHpText;
    this.bossHpFillEl = playing.bossHpFill;
    this.journalBannerEl = playing.journalBanner;
    this.journalKickerEl = playing.journalKicker;
    this.journalXpPillEl = playing.journalXpPill;
    this.journalTitleEl = playing.journalTitle;
    this.journalExcerptEl = playing.journalExcerpt;
    this.toastEl = playing.toast;
    this.dinoScanEl = playing.dinoScan;
    this.scanNameEl = playing.scanName;
    this.scanTagEl = playing.scanTag;
    this.scanDietEl = playing.scanDiet;
    this.scanStanceChipEl = playing.scanStanceChip;
    this.scanBolaChipEl = playing.scanBolaChip;
    this.scanBleedChipEl = playing.scanBleedChip;
    this.scanPassiveChipEl = playing.scanPassiveChip;
    this.scanHpTextEl = playing.scanHpText;
    this.scanHpFillEl = playing.scanHpFill;
    this.scanTorporRowEl = playing.scanTorporRow;
    this.scanTorporTextEl = playing.scanTorporText;
    this.scanTorporFillEl = playing.scanTorporFill;
    this.scanTameRowEl = playing.scanTameRow;
    this.scanTameTextEl = playing.scanTameText;
    this.scanTameFillEl = playing.scanTameFill;
    this.mountCardEl = playing.mountCard;
    this.mountNameEl = playing.mountName;
    this.mountModeBadgeEl = playing.mountModeBadge;
    this.mountHpTextEl = playing.mountHpText;
    this.mountHpFillEl = playing.mountHpFill;
    this.mountStamTextEl = playing.mountStamText;
    this.mountStamFillEl = playing.mountStamFill;
    this.mountHintsEl = playing.mountHints;
    this.crosshairEl = playing.crosshair;
    this.adsBracketsEl = playing.adsBrackets;
    this.adsLeftBracketEl = playing.adsLeftBracket;
    this.adsRightBracketEl = playing.adsRightBracket;
    this.hitmarkerEl = playing.hitmarker;
    this.hitmarkerPathEl = playing.hitmarkerPath;
    this.promptEl = playing.prompt;
    this.promptTitleEl = playing.promptTitle;
    this.promptPrimaryEl = playing.promptPrimary;
    this.promptSecondaryEl = playing.promptSecondary;
    this.playerTorporEl = playing.playerTorpor;
    this.playerTorporLabelEl = playing.playerTorporLabel;
    this.playerTorporValEl = playing.playerTorporVal;
    this.playerTorporFillEl = playing.playerTorporFill;
    this.hotbarHintsEl = playing.hotbarHints;

    // Whistle Radial Wheel Overlay
    const whistleLayer = this.buildWhistleOverlay(doc);
    root.appendChild(whistleLayer.overlay);
    this.whistleOverlayEl = whistleLayer.overlay;
    this.whistleCenterActiveEl = whistleLayer.centerActive;
    this.whistleHintsEl = whistleLayer.hints;

    // Modal Overlays
    const titleLayer = this.buildTitleOverlay(doc);
    root.appendChild(titleLayer.overlay);
    this.titleOverlayEl = titleLayer.overlay;
    this.titleStartBtn = titleLayer.startBtn;
    this.titleContinueBtn = titleLayer.continueBtn;
    this.titleLauncherBtn = titleLayer.launcherBtn;
    this.titleHintsEl = titleLayer.hints;

    const codexLayer = this.buildCodexOverlay(doc);
    root.appendChild(codexLayer.overlay);
    this.codexOverlayEl = codexLayer.overlay;
    this.codexLevelEl = codexLayer.levelEl;
    this.codexWeightEl = codexLayer.weightEl;
    this.codexBpEl = codexLayer.bpEl;
    this.codexStatPtsEl = codexLayer.statPtsEl;
    this.codexStatBarEl = codexLayer.statBarEl;
    this.codexPouchEl = codexLayer.pouchEl;
    this.codexBodyEl = codexLayer.bodyEl;
    this.codexScrollCueEl = codexLayer.scrollCueEl;
    this.codexFooterEl = codexLayer.footerEl;

    const pauseLayer = this.buildPauseOverlay(doc);
    root.appendChild(pauseLayer.overlay);
    this.pauseOverlayEl = pauseLayer.overlay;
    this.pauseSubEl = pauseLayer.sub;
    this.pauseAudioBtn = pauseLayer.audioBtn;
    this.pauseCtrlListEl = pauseLayer.ctrlList;
    this.pauseTipListEl = pauseLayer.tipList;

    const deathLayer = this.buildDeathOverlay(doc);
    root.appendChild(deathLayer.overlay);
    this.deathOverlayEl = deathLayer.overlay;
    this.deathDescEl = deathLayer.desc;
    this.deathRespawnBtn = deathLayer.respawnBtn;
    this.deathLauncherBtn = deathLayer.launcherBtn;

    const ascendLayer = this.buildAscendOverlay(doc);
    root.appendChild(ascendLayer.overlay);
    this.ascendOverlayEl = ascendLayer.overlay;
    this.ascendRankEl = ascendLayer.rankEl;
    this.ascendScoreEl = ascendLayer.scoreEl;
    this.ascendDaysEl = ascendLayer.daysEl;
    this.ascendLevelEl = ascendLayer.levelEl;
    this.ascendTamedEl = ascendLayer.tamedEl;
    this.ascendBeaconsEl = ascendLayer.beaconsEl;
    this.ascendStructuresEl = ascendLayer.structuresEl;
    this.ascendContinueBtn = ascendLayer.continueBtn;
    this.ascendNewBtn = ascendLayer.newBtn;
    this.ascendLauncherBtn = ascendLayer.launcherBtn;

    const loadingLayer = this.buildLoadingOverlay(doc);
    root.appendChild(loadingLayer.overlay);
    this.loadingOverlayEl = loadingLayer.overlay;
    this.loadingStageEl = loadingLayer.stage;
    this.loadingPctEl = loadingLayer.pct;
    this.loadingBarEl = loadingLayer.bar;
    this.loadingDetailEl = loadingLayer.detail;
    this.loadingHintsEl = loadingLayer.hints;

    this.resize(initialWidth, initialHeight);
  }

  private buildPlayingHud(doc: Document): {
    readonly layer: HTMLDivElement;
    readonly clock: HTMLSpanElement;
    readonly temp: HTMLSpanElement;
    readonly biome: HTMLSpanElement;
    readonly obeliskDist: HTMLSpanElement;
    readonly weatherChip: HTMLSpanElement;
    readonly waterskinChip: HTMLSpanElement;
    readonly cameraChip: HTMLSpanElement;
    readonly xpBoostChip: HTMLSpanElement;
    readonly spoilChip: HTMLSpanElement;
    readonly packChip: HTMLSpanElement;
    readonly armorChip: HTMLSpanElement;
    readonly compassHeading: HTMLSpanElement;
    readonly compassObelisk: HTMLSpanElement;
    readonly compassBeacon: HTMLSpanElement;
    readonly compassBed: HTMLSpanElement;
    readonly compassDeath: HTMLSpanElement;
    readonly bossBar: HTMLDivElement;
    readonly bossName: HTMLSpanElement;
    readonly bossHpText: HTMLSpanElement;
    readonly bossHpFill: HTMLDivElement;
    readonly journalBanner: HTMLDivElement;
    readonly journalKicker: HTMLSpanElement;
    readonly journalXpPill: HTMLSpanElement;
    readonly journalTitle: HTMLDivElement;
    readonly journalExcerpt: HTMLDivElement;
    readonly toast: HTMLDivElement;
    readonly dinoScan: HTMLDivElement;
    readonly scanName: HTMLSpanElement;
    readonly scanTag: HTMLSpanElement;
    readonly scanDiet: HTMLSpanElement;
    readonly scanStanceChip: HTMLSpanElement;
    readonly scanBolaChip: HTMLSpanElement;
    readonly scanBleedChip: HTMLSpanElement;
    readonly scanPassiveChip: HTMLSpanElement;
    readonly scanHpText: HTMLSpanElement;
    readonly scanHpFill: HTMLDivElement;
    readonly scanTorporRow: HTMLDivElement;
    readonly scanTorporText: HTMLSpanElement;
    readonly scanTorporFill: HTMLDivElement;
    readonly scanTameRow: HTMLDivElement;
    readonly scanTameText: HTMLSpanElement;
    readonly scanTameFill: HTMLDivElement;
    readonly mountCard: HTMLDivElement;
    readonly mountName: HTMLSpanElement;
    readonly mountModeBadge: HTMLSpanElement;
    readonly mountHpText: HTMLSpanElement;
    readonly mountHpFill: HTMLDivElement;
    readonly mountStamText: HTMLSpanElement;
    readonly mountStamFill: HTMLDivElement;
    readonly mountHints: HTMLDivElement;
    readonly crosshair: HTMLDivElement;
    readonly adsBrackets: HTMLDivElement;
    readonly adsLeftBracket: HTMLSpanElement;
    readonly adsRightBracket: HTMLSpanElement;
    readonly hitmarker: HTMLDivElement;
    readonly hitmarkerPath: Element;
    readonly prompt: HTMLDivElement;
    readonly promptTitle: HTMLDivElement;
    readonly promptPrimary: HTMLDivElement;
    readonly promptSecondary: HTMLDivElement;
    readonly playerTorpor: HTMLDivElement;
    readonly playerTorporLabel: HTMLSpanElement;
    readonly playerTorporVal: HTMLSpanElement;
    readonly playerTorporFill: HTMLDivElement;
    readonly hotbarHints: HTMLDivElement;
  } {
    const layer = doc.createElement("div");
    layer.className = "primal-playing-hud";
    layer.dataset["hud"] = "playing";

    // Top-Left: Environment, Milestones & Stacked Harvest Feed
    const topLeft = doc.createElement("div");
    topLeft.className = "primal-top-left";

    const envCard = doc.createElement("div");
    envCard.className = "primal-panel primal-env-card";

    const envTop = doc.createElement("div");
    envTop.className = "primal-env-row";
    const clock = doc.createElement("span");
    clock.className = "primal-clock-text";
    clock.dataset["hudField"] = "clock";
    clock.textContent = "Day 1 · 8:30 AM";
    const temp = doc.createElement("span");
    temp.className = "primal-temp-pill";
    temp.dataset["hudField"] = "temp";
    temp.textContent = "24°C";
    envTop.appendChild(clock);
    envTop.appendChild(temp);

    const envBot = doc.createElement("div");
    envBot.className = "primal-env-row";
    const biome = doc.createElement("span");
    biome.className = "primal-biome-text";
    biome.dataset["hudField"] = "biome";
    biome.textContent = "South Beach";
    const obeliskDist = doc.createElement("span");
    obeliskDist.className = "primal-obelisk-dist";
    obeliskDist.dataset["hudField"] = "obelisk-dist";
    obeliskDist.textContent = "▲ Obelisk 134m";
    envBot.appendChild(biome);
    envBot.appendChild(obeliskDist);

    const envChips = doc.createElement("div");
    envChips.className = "primal-env-chips";
    const weatherChip = doc.createElement("span");
    weatherChip.className = "primal-mini-chip";
    weatherChip.dataset["hudField"] = "weather-chip";
    weatherChip.textContent = WEATHER_LABELS.clear;
    const waterskinChip = doc.createElement("span");
    waterskinChip.className = "primal-mini-chip waterskin";
    waterskinChip.dataset["hudField"] = "waterskin-chip";
    waterskinChip.style.display = "none";
    const cameraChip = doc.createElement("span");
    cameraChip.className = "primal-mini-chip camera";
    cameraChip.dataset["hudField"] = "camera-chip";
    cameraChip.textContent = "3RD PERSON";
    cameraChip.style.display = "none";
    const xpBoostChip = doc.createElement("span");
    xpBoostChip.className = "primal-mini-chip xp-boost";
    xpBoostChip.dataset["hudField"] = "xp-boost-chip";
    xpBoostChip.style.display = "none";
    const spoilChip = doc.createElement("span");
    spoilChip.className = "primal-mini-chip spoil";
    spoilChip.dataset["hudField"] = "spoil-chip";
    spoilChip.style.display = "none";
    envChips.appendChild(weatherChip);
    envChips.appendChild(waterskinChip);
    envChips.appendChild(cameraChip);
    envChips.appendChild(xpBoostChip);
    envChips.appendChild(spoilChip);

    envCard.appendChild(envTop);
    envCard.appendChild(envBot);
    envCard.appendChild(envChips);
    topLeft.appendChild(envCard);

    const milestonesCard = doc.createElement("div");
    milestonesCard.className = "primal-panel primal-milestones-card";
    milestonesCard.dataset["hudField"] = "milestones";

    const msHead = doc.createElement("div");
    msHead.className = "primal-milestones-head";
    const msTitle = doc.createElement("span");
    msTitle.textContent = "ISLAND OBJECTIVES";
    msHead.appendChild(msTitle);
    milestonesCard.appendChild(msHead);

    const defaultMsLabels = [
      "Craft Pick & Build Shelter",
      "Tame 2 Dinos or 1 Mount",
      "Artifacts: 0/3 (Ascend North)",
    ];
    for (const label of defaultMsLabels) {
      const row = doc.createElement("div");
      row.className = "primal-milestone-row";
      const check = doc.createElement("span");
      check.className = "primal-milestone-check";
      check.textContent = "○";
      const text = doc.createElement("span");
      text.textContent = label;
      row.appendChild(check);
      row.appendChild(text);
      milestonesCard.appendChild(row);
      this.milestoneRows.push({ row, check, text });
    }

    const packRow = doc.createElement("div");
    packRow.className = "primal-pack-row";
    const packChip = doc.createElement("span");
    packChip.className = "primal-mini-chip";
    packChip.style.display = "none";
    const armorChip = doc.createElement("span");
    armorChip.className = "primal-mini-chip armor";
    armorChip.dataset["hudField"] = "armor-chip";
    armorChip.textContent = "HIDE ARMOR -35%";
    armorChip.style.display = "none";
    packRow.appendChild(packChip);
    packRow.appendChild(armorChip);
    milestonesCard.appendChild(packRow);

    topLeft.appendChild(milestonesCard);

    // Pooled Left-Side Harvest & Event Feed (5 fixed DOM nodes, zero churn)
    const harvestFeed = doc.createElement("div");
    harvestFeed.className = "primal-harvest-feed";
    harvestFeed.dataset["hudField"] = "harvest-feed";
    for (let i = 0; i < MAX_HARVEST_FEED_ROWS; i += 1) {
      const el = doc.createElement("div");
      el.className = "primal-feed-row";
      el.dataset["feedSlot"] = String(i);
      harvestFeed.appendChild(el);
      this.harvestFeedRows.push({
        el,
        lastVisible: false,
        lastId: -1,
        lastText: "",
        lastColor: "",
        lastAlphaBucket: -1,
      });
    }
    topLeft.appendChild(harvestFeed);
    layer.appendChild(topLeft);

    // Top-Center: Compass Strip
    const compassWrap = doc.createElement("div");
    compassWrap.className = "primal-panel primal-compass-wrap";
    compassWrap.dataset["hudField"] = "compass";

    const compassHead = doc.createElement("div");
    compassHead.className = "primal-compass-head";
    const compassHeading = doc.createElement("span");
    compassHeading.textContent = "N · 000°";
    const compassLegend = doc.createElement("span");
    compassLegend.textContent = "▲ OBELISK   ◆ BEACON   ⌂ CAMP";
    compassHead.appendChild(compassHeading);
    compassHead.appendChild(compassLegend);

    const compassTrack = doc.createElement("div");
    compassTrack.className = "primal-compass-track";
    const centerTick = doc.createElement("div");
    centerTick.className = "primal-compass-center-tick";
    compassTrack.appendChild(centerTick);

    const compassObelisk = doc.createElement("span");
    compassObelisk.className = "primal-compass-marker obelisk";
    compassObelisk.dataset["compassMarker"] = "obelisk";
    const compassBeacon = doc.createElement("span");
    compassBeacon.className = "primal-compass-marker beacon";
    compassBeacon.dataset["compassMarker"] = "beacon";
    const compassBed = doc.createElement("span");
    compassBed.className = "primal-compass-marker bed";
    compassBed.dataset["compassMarker"] = "bed";
    const compassDeath = doc.createElement("span");
    compassDeath.className = "primal-compass-marker death";
    compassDeath.dataset["compassMarker"] = "death";

    compassTrack.appendChild(compassObelisk);
    compassTrack.appendChild(compassBeacon);
    compassTrack.appendChild(compassBed);
    compassTrack.appendChild(compassDeath);

    compassWrap.appendChild(compassHead);
    compassWrap.appendChild(compassTrack);
    layer.appendChild(compassWrap);

    // Top-Center Alpha Rex Obelisk Guardian Boss HP Bar
    const bossBar = doc.createElement("div");
    bossBar.className = "primal-boss-bar";
    bossBar.dataset["hudField"] = "boss-bar";
    const bossHead = doc.createElement("div");
    bossHead.className = "primal-boss-head";
    const bossName = doc.createElement("span");
    bossName.className = "primal-boss-name";
    bossName.textContent = "ALPHA REX OBELISK GUARDIAN";
    const bossHpText = doc.createElement("span");
    bossHpText.className = "primal-boss-hp";
    bossHpText.textContent = "1150 / 1150";
    bossHead.appendChild(bossName);
    bossHead.appendChild(bossHpText);
    const bossTrack = doc.createElement("div");
    bossTrack.className = "primal-boss-track";
    const bossHpFill = doc.createElement("div");
    bossHpFill.className = "primal-boss-fill";
    bossTrack.appendChild(bossHpFill);
    bossBar.appendChild(bossHead);
    bossBar.appendChild(bossTrack);
    layer.appendChild(bossBar);

    // Field Journal Dossier Banner
    const journalBanner = doc.createElement("div");
    journalBanner.className = "primal-journal-banner";
    journalBanner.dataset["hudField"] = "journal-banner";
    const journalHead = doc.createElement("div");
    journalHead.className = "primal-journal-head";
    const journalKicker = doc.createElement("span");
    journalKicker.className = "primal-journal-kicker";
    journalKicker.textContent = "FIELD JOURNAL DISCOVERED";
    const journalXpPill = doc.createElement("span");
    journalXpPill.className = "primal-journal-xp-pill";
    journalXpPill.dataset["hudField"] = "journal-boost";
    journalHead.appendChild(journalKicker);
    journalHead.appendChild(journalXpPill);
    const journalTitle = doc.createElement("div");
    journalTitle.className = "primal-journal-title";
    const journalExcerpt = doc.createElement("div");
    journalExcerpt.className = "primal-journal-excerpt";
    journalBanner.appendChild(journalHead);
    journalBanner.appendChild(journalTitle);
    journalBanner.appendChild(journalExcerpt);
    layer.appendChild(journalBanner);

    // Toast Notification
    const toast = doc.createElement("div");
    toast.className = "primal-toast";
    toast.dataset["hudField"] = "toast";
    layer.appendChild(toast);

    // Compact Right-Side Dino Scan Bracket
    const dinoScan = doc.createElement("div");
    dinoScan.className = "primal-panel primal-dino-scan";
    dinoScan.dataset["hudField"] = "dino-scan";

    const scanHead = doc.createElement("div");
    scanHead.className = "primal-scan-head";
    const scanName = doc.createElement("span");
    scanName.className = "primal-scan-name";
    const scanBadges = doc.createElement("span");
    scanBadges.className = "primal-scan-badges";
    const scanTag = doc.createElement("span");
    scanTag.className = "primal-scan-tag";
    scanBadges.appendChild(scanTag);
    scanHead.appendChild(scanName);
    scanHead.appendChild(scanBadges);
    dinoScan.appendChild(scanHead);

    const scanSub = doc.createElement("div");
    scanSub.className = "primal-scan-sub";
    const scanDiet = doc.createElement("span");
    scanDiet.className = "primal-scan-diet";
    const scanExtra = doc.createElement("span");
    scanExtra.className = "primal-scan-extra";
    const scanStanceChip = doc.createElement("span");
    scanStanceChip.className = "primal-scan-chip stance";
    scanStanceChip.dataset["scanField"] = "stance";
    const scanBolaChip = doc.createElement("span");
    scanBolaChip.className = "primal-scan-chip bola";
    scanBolaChip.dataset["scanField"] = "bola";
    const scanBleedChip = doc.createElement("span");
    scanBleedChip.className = "primal-scan-chip bleed";
    scanBleedChip.dataset["scanField"] = "bleed";
    const scanPassiveChip = doc.createElement("span");
    scanPassiveChip.className = "primal-scan-chip passive";
    scanPassiveChip.dataset["scanField"] = "passive";
    scanPassiveChip.textContent = "PASSIVE TAME";
    scanExtra.appendChild(scanStanceChip);
    scanExtra.appendChild(scanBolaChip);
    scanExtra.appendChild(scanBleedChip);
    scanExtra.appendChild(scanPassiveChip);
    scanSub.appendChild(scanDiet);
    scanSub.appendChild(scanExtra);
    dinoScan.appendChild(scanSub);

    const hpBar = this.createBarRow(doc, "HEALTH", "hp");
    const torporBar = this.createBarRow(doc, "TORPOR", "torpor");
    const tameBar = this.createBarRow(doc, "TAMING", "tame");
    dinoScan.appendChild(hpBar.row);
    dinoScan.appendChild(torporBar.row);
    dinoScan.appendChild(tameBar.row);
    layer.appendChild(dinoScan);

    // Top-Right Mount Vitals
    const mountCard = doc.createElement("div");
    mountCard.className = "primal-panel primal-mount-card";
    mountCard.dataset["hudField"] = "mount-vitals";

    const mountHead = doc.createElement("div");
    mountHead.className = "primal-mount-head";
    const mountKicker = doc.createElement("span");
    mountKicker.className = "primal-mount-kicker";
    mountKicker.textContent = "MOUNTED";
    const mountName = doc.createElement("span");
    mountName.className = "primal-mount-name";
    mountHead.appendChild(mountKicker);
    mountHead.appendChild(mountName);

    const mountModeBadge = doc.createElement("span");
    mountModeBadge.className = "primal-mount-mode-badge";
    mountModeBadge.dataset["mountField"] = "mode-badge";

    const mountHpBar = this.createBarRow(doc, "MOUNT HP", "hp");
    const mountStamBar = this.createBarRow(doc, "STAMINA", "stamina");
    const mountHints = doc.createElement("div");
    mountHints.className = "primal-mount-hints";

    mountCard.appendChild(mountHead);
    mountCard.appendChild(mountModeBadge);
    mountCard.appendChild(mountHpBar.row);
    mountCard.appendChild(mountStamBar.row);
    mountCard.appendChild(mountHints);
    layer.appendChild(mountCard);

    // Center Crosshair + ADS Bow/Crossbow Tension Brackets
    const crosshair = doc.createElement("div");
    crosshair.className = "primal-crosshair";
    crosshair.dataset["hudField"] = "crosshair";
    const dot = doc.createElement("div");
    dot.className = "primal-crosshair-dot";
    const adsBrackets = doc.createElement("div");
    adsBrackets.className = "primal-ads-brackets";
    adsBrackets.dataset["hudField"] = "ads-brackets";
    const adsLeftBracket = doc.createElement("span");
    adsLeftBracket.className = "primal-ads-bracket left";
    const adsRightBracket = doc.createElement("span");
    adsRightBracket.className = "primal-ads-bracket right";
    adsBrackets.appendChild(adsLeftBracket);
    adsBrackets.appendChild(adsRightBracket);
    crosshair.appendChild(dot);
    crosshair.appendChild(adsBrackets);
    layer.appendChild(crosshair);

    // Center High-Contrast Crimson / Violet × Hitmarker
    const hitmarker = doc.createElement("div");
    hitmarker.className = "primal-hitmarker";
    hitmarker.dataset["hudField"] = "hitmarker";
    hitmarker.dataset["hitmarkerMode"] = "damage";
    const hmSvg = createSvgElement(doc, "svg");
    hmSvg.setAttribute("viewBox", "0 0 24 24");
    hmSvg.setAttribute("width", "32");
    hmSvg.setAttribute("height", "32");
    const hitmarkerOutline = createSvgElement(doc, "path");
    hitmarkerOutline.setAttribute("d", HITMARKER_PATH);
    hitmarkerOutline.setAttribute("fill", "none");
    hitmarkerOutline.setAttribute("stroke", "#040d14");
    hitmarkerOutline.setAttribute("stroke-width", "5.2");
    hitmarkerOutline.setAttribute("stroke-opacity", "0.92");
    hitmarkerOutline.setAttribute("stroke-linecap", "round");
    const hitmarkerPath = createSvgElement(doc, "path");
    hitmarkerPath.setAttribute("d", HITMARKER_PATH);
    hitmarkerPath.setAttribute("fill", "none");
    hitmarkerPath.setAttribute("stroke", "#ff2e2e");
    hitmarkerPath.setAttribute("stroke-width", "3.0");
    hitmarkerPath.setAttribute("stroke-linecap", "round");
    hmSvg.appendChild(hitmarkerOutline);
    hmSvg.appendChild(hitmarkerPath);
    hitmarker.appendChild(hmSvg);
    layer.appendChild(hitmarker);

    // Pre-allocated 6-Slot Pooled Floating Damage / Torpor Number Layer (Zero runtime createElement)
    const dmgLayer = doc.createElement("div");
    dmgLayer.className = "primal-dmg-layer";
    dmgLayer.dataset["hudField"] = "damage-numbers";
    for (let i = 0; i < DAMAGE_NUMBER_POOL_SIZE; i += 1) {
      const el = doc.createElement("div");
      el.className = "primal-dmg-num";
      el.dataset["damageSlot"] = String(i);
      dmgLayer.appendChild(el);
      this.damageNumberPool.push({
        el,
        active: false,
        remaining: 0,
        startX: LOGICAL_W * 0.5,
        startY: LOGICAL_H * 0.45,
        torpor: false,
      });
    }
    layer.appendChild(dmgLayer);

    // Context Interact Prompt
    const prompt = doc.createElement("div");
    prompt.className = "primal-panel primal-prompt-pill";
    prompt.dataset["hudField"] = "prompt";
    const promptTitle = doc.createElement("div");
    promptTitle.className = "primal-prompt-title";
    const promptPrimary = doc.createElement("div");
    promptPrimary.className = "primal-prompt-line";
    const promptSecondary = doc.createElement("div");
    promptSecondary.className = "primal-prompt-line secondary hidden";
    prompt.appendChild(promptTitle);
    prompt.appendChild(promptPrimary);
    prompt.appendChild(promptSecondary);
    layer.appendChild(prompt);

    // Bottom-Left Canonical Status Effects Strip (10 badges incl. Home, 2x XP & Crouch)
    const statusStrip = doc.createElement("div");
    statusStrip.className = "primal-status-strip";
    statusStrip.dataset["hudField"] = "status-alerts";
    for (const key of STATUS_ORDER) {
      const spec = STATUS_ICON_SPECS[key];
      const badge = doc.createElement("div");
      badge.className = `primal-status-badge ${key}`;
      badge.dataset["statusIcon"] = key;
      badge.appendChild(buildIconSvg(doc, spec.path, spec.color, 21, Boolean(spec.stroke)));
      const lbl = doc.createElement("span");
      lbl.className = "primal-status-label";
      lbl.textContent = spec.label;
      badge.appendChild(lbl);
      statusStrip.appendChild(badge);
      this.statusBadges.set(key, badge);
    }
    layer.appendChild(statusStrip);

    // Bottom-Right: Conditional Player Torpor Alert + Vertical 7-Icon Vitals Stack (with Conditional Oxygen)
    const vitalsDock = doc.createElement("div");
    vitalsDock.className = "primal-vitals-dock";

    const playerTorpor = doc.createElement("div");
    playerTorpor.className = "primal-player-torpor";
    playerTorpor.dataset["hudField"] = "player-torpor";
    const torporHead = doc.createElement("div");
    torporHead.className = "primal-torpor-head";
    const playerTorporLabel = doc.createElement("span");
    playerTorporLabel.textContent = "TORPOR";
    const playerTorporVal = doc.createElement("span");
    playerTorporVal.textContent = "0 / 100";
    torporHead.appendChild(playerTorporLabel);
    torporHead.appendChild(playerTorporVal);
    const torporTrack = doc.createElement("div");
    torporTrack.className = "primal-bar-track";
    const playerTorporFill = doc.createElement("div");
    playerTorporFill.className = "primal-bar-fill torpor";
    torporTrack.appendChild(playerTorporFill);
    playerTorpor.appendChild(torporHead);
    playerTorpor.appendChild(torporTrack);
    vitalsDock.appendChild(playerTorpor);

    const vitalsStack = doc.createElement("div");
    vitalsStack.className = "primal-vitals-stack";
    vitalsStack.dataset["hudField"] = "vitals";

    for (const key of VITAL_ORDER) {
      const row = doc.createElement("div");
      row.className = key === "oxygen" ? "primal-vital-row conditional" : "primal-vital-row";
      row.dataset["vital"] = key;

      const num = doc.createElement("span");
      num.className = "primal-vital-num";
      num.textContent =
        key === "xp" ? "LV 1" : key === "weight" ? "0/180" : key === "oxygen" ? "100 O₂" : "100";

      const cell = doc.createElement("div");
      cell.className = "primal-vital-cell";

      const fill = doc.createElement("div");
      fill.className = `primal-vital-fill ${key}`;

      const iconWrap = doc.createElement("div");
      iconWrap.className = "primal-vital-icon";
      iconWrap.appendChild(buildIconSvg(doc, VITAL_ICON_PATHS[key], "#ffffff", 19));

      cell.appendChild(fill);
      cell.appendChild(iconWrap);
      row.appendChild(num);
      row.appendChild(cell);
      vitalsStack.appendChild(row);
      this.vitalCells.set(key, { row, cell, fill, num });
    }

    vitalsDock.appendChild(vitalsStack);
    layer.appendChild(vitalsDock);

    // Bottom-Center 7-Slot Hotbar with 3px Durability/Fuel Progress Strips
    const hotbarDock = doc.createElement("div");
    hotbarDock.className = "primal-hotbar-dock";

    const hotbarRow = doc.createElement("div");
    hotbarRow.className = "primal-hotbar-row";
    hotbarRow.dataset["hudField"] = "hotbar";

    for (let i = 0; i < HOTBAR_SLOT_COUNT; i += 1) {
      const slotBtn = doc.createElement("button");
      slotBtn.type = "button";
      slotBtn.tabIndex = -1;
      slotBtn.className = "primal-slot";
      slotBtn.dataset["hotbarSlot"] = String(i);
      slotBtn.dataset["active"] = i === 0 ? "true" : "false";

      const idxEl = doc.createElement("span");
      idxEl.className = "primal-slot-idx";
      idxEl.textContent = String(i + 1);

      const countEl = doc.createElement("span");
      countEl.className = "primal-slot-count";

      const iconWrap = doc.createElement("div");
      iconWrap.className = "primal-slot-svg";

      const labelEl = doc.createElement("span");
      labelEl.className = "primal-slot-label";

      const barTrack = doc.createElement("span");
      barTrack.className = "primal-slot-bar";
      const durabilityFill = doc.createElement("span");
      durabilityFill.className = "primal-slot-bar-fill ok";
      durabilityFill.dataset["slotDurability"] = "true";
      barTrack.appendChild(durabilityFill);

      slotBtn.appendChild(idxEl);
      slotBtn.appendChild(countEl);
      slotBtn.appendChild(iconWrap);
      slotBtn.appendChild(labelEl);
      slotBtn.appendChild(barTrack);

      const slotIndex = i;
      slotBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onSelectHotbarSlot(slotIndex);
      });

      hotbarRow.appendChild(slotBtn);
      this.hotbarSlots.push({
        btn: slotBtn,
        count: countEl,
        iconWrap,
        label: labelEl,
        durabilityFill,
        lastToolId: null,
        lastLabel: "",
        lastUnlocked: null,
        lastCount: null,
        lastActive: null,
        lastDurabilityPct: -1,
        lastDurabilityClass: "",
      });
    }

    const hotbarHints = doc.createElement("div");
    hotbarHints.className = "primal-hotbar-hints";
    hotbarDock.appendChild(hotbarRow);
    hotbarDock.appendChild(hotbarHints);
    layer.appendChild(hotbarDock);

    return {
      layer,
      clock,
      temp,
      biome,
      obeliskDist,
      weatherChip,
      waterskinChip,
      cameraChip,
      xpBoostChip,
      spoilChip,
      packChip,
      armorChip,
      compassHeading,
      compassObelisk,
      compassBeacon,
      compassBed,
      compassDeath,
      bossBar,
      bossName,
      bossHpText,
      bossHpFill,
      journalBanner,
      journalKicker,
      journalXpPill,
      journalTitle,
      journalExcerpt,
      toast,
      dinoScan,
      scanName,
      scanTag,
      scanDiet,
      scanStanceChip,
      scanBolaChip,
      scanBleedChip,
      scanPassiveChip,
      scanHpText: hpBar.valueEl,
      scanHpFill: hpBar.fillEl,
      scanTorporRow: torporBar.row,
      scanTorporText: torporBar.valueEl,
      scanTorporFill: torporBar.fillEl,
      scanTameRow: tameBar.row,
      scanTameText: tameBar.valueEl,
      scanTameFill: tameBar.fillEl,
      mountCard,
      mountName,
      mountModeBadge,
      mountHpText: mountHpBar.valueEl,
      mountHpFill: mountHpBar.fillEl,
      mountStamText: mountStamBar.valueEl,
      mountStamFill: mountStamBar.fillEl,
      mountHints,
      crosshair,
      adsBrackets,
      adsLeftBracket,
      adsRightBracket,
      hitmarker,
      hitmarkerPath,
      prompt,
      promptTitle,
      promptPrimary,
      promptSecondary,
      playerTorpor,
      playerTorporLabel,
      playerTorporVal,
      playerTorporFill,
      hotbarHints,
    };
  }

  private buildWhistleOverlay(doc: Document): {
    readonly overlay: HTMLDivElement;
    readonly centerActive: HTMLSpanElement;
    readonly hints: HTMLDivElement;
  } {
    const overlay = doc.createElement("div");
    overlay.className = "primal-overlay primal-whistle-overlay";
    overlay.dataset["overlay"] = "whistle-wheel";

    const wheel = doc.createElement("div");
    wheel.className = "primal-whistle-wheel";
    wheel.dataset["whistleWheel"] = "true";

    for (const spec of WHISTLE_WHEEL_SECTORS) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "primal-whistle-sector";
      btn.dataset["whistleSector"] = String(spec.index);
      btn.dataset["whistleOption"] = spec.option;

      const rad = (spec.angleDeg * Math.PI) / 180;
      const dx = Math.round(Math.cos(rad) * WHISTLE_WHEEL_RADIUS_PX);
      const dy = Math.round(Math.sin(rad) * WHISTLE_WHEEL_RADIUS_PX);
      btn.style.transform = `translate(calc(-50% + ${String(dx)}px), calc(-50% + ${String(dy)}px))`;

      const title = doc.createElement("span");
      title.className = "primal-whistle-sector-title";
      title.textContent = spec.label;
      const subEl = doc.createElement("span");
      subEl.className = "primal-whistle-sector-sub";
      subEl.textContent = spec.sublabel;

      btn.appendChild(title);
      btn.appendChild(subEl);

      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onSelectWhistleOption(spec.option);
      });

      wheel.appendChild(btn);
      this.whistleSectorRefs.push({ btn, spec });
    }

    const center = doc.createElement("button");
    center.type = "button";
    center.tabIndex = -1;
    center.className = "primal-whistle-center";
    center.dataset["whistleAction"] = "close";
    const kicker = doc.createElement("span");
    kicker.className = "primal-whistle-center-kicker";
    kicker.textContent = "WHISTLE";
    const centerActive = doc.createElement("span");
    centerActive.className = "primal-whistle-center-active";
    centerActive.textContent = "FOLLOW ALL";
    const closeLbl = doc.createElement("span");
    closeLbl.className = "primal-whistle-center-close";
    closeLbl.textContent = "CANCEL";
    center.appendChild(kicker);
    center.appendChild(centerActive);
    center.appendChild(closeLbl);
    center.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onCloseWhistleWheel();
    });
    wheel.appendChild(center);

    const hints = doc.createElement("div");
    hints.className = "primal-whistle-hints";
    hints.dataset["whistleField"] = "hints";

    overlay.appendChild(wheel);
    overlay.appendChild(hints);
    return { overlay, centerActive, hints };
  }

  private createBarRow(
    doc: Document,
    label: string,
    fillVariant: "hp" | "torpor" | "tame" | "stamina",
  ): {
    readonly row: HTMLDivElement;
    readonly valueEl: HTMLSpanElement;
    readonly fillEl: HTMLDivElement;
  } {
    const row = doc.createElement("div");
    row.className = "primal-bar-row";

    const meta = doc.createElement("div");
    meta.className = "primal-bar-meta";
    const lbl = doc.createElement("span");
    lbl.textContent = label;
    const valueEl = doc.createElement("span");
    meta.appendChild(lbl);
    meta.appendChild(valueEl);

    const track = doc.createElement("div");
    track.className = "primal-bar-track";
    const fillEl = doc.createElement("div");
    fillEl.className = `primal-bar-fill ${fillVariant}`;
    track.appendChild(fillEl);

    row.appendChild(meta);
    row.appendChild(track);
    return { row, valueEl, fillEl };
  }

  private buildTitleOverlay(doc: Document): {
    readonly overlay: HTMLDivElement;
    readonly startBtn: HTMLButtonElement;
    readonly continueBtn: HTMLButtonElement;
    readonly launcherBtn: HTMLButtonElement;
    readonly hints: HTMLDivElement;
  } {
    const overlay = doc.createElement("div");
    overlay.className = "primal-overlay primal-title-overlay";
    overlay.dataset["overlay"] = "title";

    const header = doc.createElement("div");
    header.className = "primal-panel primal-title-header";

    const eyebrow = doc.createElement("div");
    eyebrow.className = "primal-title-eyebrow";
    eyebrow.textContent = "PRIMEVAL ISLE · SURVIVAL · TAMING · ASCENSION";

    const mainTitle = doc.createElement("h1");
    mainTitle.className = "primal-title-main";
    mainTitle.textContent = GAME_TITLE.toUpperCase();

    const subtitle = doc.createElement("div");
    subtitle.className = "primal-title-sub";
    subtitle.textContent = "Harvest · Build · Dive · Tame 11 Species · Defeat the Obelisk Guardian";

    header.appendChild(eyebrow);
    header.appendChild(mainTitle);
    header.appendChild(subtitle);
    overlay.appendChild(header);

    const bottom = doc.createElement("div");
    bottom.className = "primal-title-bottom";

    const btnRow = doc.createElement("div");
    btnRow.className = "primal-title-actions";

    const startBtn = doc.createElement("button");
    startBtn.type = "button";
    startBtn.tabIndex = -1;
    startBtn.className = "primal-btn primary selected";
    startBtn.dataset["titleOption"] = "0";
    startBtn.dataset["titleAction"] = "start-new";
    startBtn.textContent = TITLE_START_LABEL;
    startBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onStartNew();
    });

    const continueBtn = doc.createElement("button");
    continueBtn.type = "button";
    continueBtn.tabIndex = -1;
    continueBtn.className = "primal-btn primal-title-btn-hidden";
    continueBtn.dataset["titleOption"] = "1";
    continueBtn.dataset["titleAction"] = "continue";
    continueBtn.textContent = "Continue Island";
    continueBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onContinueSave();
    });

    const launcherBtn = doc.createElement("button");
    launcherBtn.type = "button";
    launcherBtn.tabIndex = -1;
    launcherBtn.className = "primal-btn";
    launcherBtn.dataset["titleOption"] = "2";
    launcherBtn.dataset["titleAction"] = "launcher";
    launcherBtn.textContent = "Return to Launcher";
    launcherBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onReturnToLauncher();
    });

    btnRow.appendChild(startBtn);
    btnRow.appendChild(continueBtn);
    btnRow.appendChild(launcherBtn);

    const hints = doc.createElement("div");
    hints.className = "primal-title-hints";
    hints.dataset["titleField"] = "hints";

    bottom.appendChild(btnRow);
    bottom.appendChild(hints);
    overlay.appendChild(bottom);

    return { overlay, startBtn, continueBtn, launcherBtn, hints };
  }

  private buildCodexOverlay(doc: Document): {
    readonly overlay: HTMLDivElement;
    readonly levelEl: HTMLSpanElement;
    readonly weightEl: HTMLSpanElement;
    readonly bpEl: HTMLSpanElement;
    readonly statPtsEl: HTMLSpanElement;
    readonly statBarEl: HTMLDivElement;
    readonly pouchEl: HTMLDivElement;
    readonly bodyEl: HTMLDivElement;
    readonly scrollCueEl: HTMLDivElement;
    readonly footerEl: HTMLDivElement;
  } {
    const overlay = doc.createElement("div");
    overlay.className = "primal-overlay primal-codex-overlay";
    overlay.dataset["overlay"] = "codex";

    const shell = doc.createElement("div");
    shell.className = "primal-panel primal-codex-shell";

    const top = doc.createElement("div");
    top.className = "primal-codex-top";

    const brand = doc.createElement("div");
    brand.className = "primal-codex-brand";
    const diamond = doc.createElement("div");
    diamond.className = "primal-codex-diamond";
    const title = doc.createElement("div");
    title.className = "primal-codex-title";
    title.textContent = "WRIST CODEX";
    brand.appendChild(diamond);
    brand.appendChild(title);

    const stats = doc.createElement("div");
    stats.className = "primal-codex-stats";

    const levelEl = doc.createElement("span");
    levelEl.className = "primal-codex-pill";
    levelEl.dataset["codexField"] = "level";
    levelEl.textContent = "SURVIVOR LV 1 · XP 0/60";

    const weightEl = doc.createElement("span");
    weightEl.className = "primal-codex-pill";
    weightEl.dataset["codexField"] = "weight";
    weightEl.textContent = "WT 0/180";

    const bpEl = doc.createElement("span");
    bpEl.className = "primal-codex-pill bp";
    bpEl.dataset["codexField"] = "bp";
    bpEl.textContent = "6 BP";

    const statPtsEl = doc.createElement("span");
    statPtsEl.className = "primal-codex-pill stat-pts";
    statPtsEl.dataset["codexField"] = "stat-points";
    statPtsEl.style.display = "none";

    const closeBtn = doc.createElement("button");
    closeBtn.type = "button";
    closeBtn.tabIndex = -1;
    closeBtn.className = "primal-btn primal-codex-close";
    closeBtn.dataset["codexAction"] = "close";
    closeBtn.textContent = "Close";
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onCloseCodex();
    });

    stats.appendChild(levelEl);
    stats.appendChild(weightEl);
    stats.appendChild(bpEl);
    stats.appendChild(statPtsEl);
    stats.appendChild(closeBtn);
    top.appendChild(brand);
    top.appendChild(stats);
    shell.appendChild(top);

    const tabsRow = doc.createElement("div");
    tabsRow.className = "primal-codex-tabs";
    for (const tab of CODEX_TABS) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = tab.id === "container" ? "primal-tab-btn hidden" : "primal-tab-btn";
      btn.dataset["codexTab"] = tab.id;
      btn.textContent = tab.label;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onSelectCodexTab(tab.id);
      });
      tabsRow.appendChild(btn);
      this.codexTabBtns.set(tab.id, btn);
    }
    shell.appendChild(tabsRow);

    const statBarEl = doc.createElement("div");
    statBarEl.className = "primal-stat-alloc-bar";
    statBarEl.dataset["codexField"] = "stats";
    shell.appendChild(statBarEl);

    const pouchEl = doc.createElement("div");
    pouchEl.className = "primal-pouch-bar";
    pouchEl.dataset["codexField"] = "resources";
    shell.appendChild(pouchEl);

    const bodyWrap = doc.createElement("div");
    bodyWrap.className = "primal-codex-body-wrap";

    const bodyEl = doc.createElement("div");
    bodyEl.className = "primal-codex-body";
    bodyEl.dataset["codexField"] = "body";
    bodyEl.addEventListener("scroll", () => {
      this.syncCodexScrollCue(this.codexView?.cueTarget ?? null);
    });
    const claimScroll = (): void => {
      this.codexPointerScroll = true;
    };
    bodyEl.addEventListener("wheel", claimScroll, { passive: true });
    bodyEl.addEventListener("pointerdown", claimScroll);

    const scrollCueEl = doc.createElement("div");
    scrollCueEl.className = "primal-codex-scroll-cue";
    scrollCueEl.dataset["codexField"] = "scroll-cue";
    const scrollPill = doc.createElement("span");
    scrollPill.className = "primal-codex-scroll-pill";
    scrollPill.textContent = "▼ MORE BELOW";
    scrollCueEl.appendChild(scrollPill);

    bodyWrap.appendChild(bodyEl);
    bodyWrap.appendChild(scrollCueEl);
    shell.appendChild(bodyWrap);

    const footerEl = doc.createElement("div");
    footerEl.className = "primal-codex-footer";
    footerEl.dataset["codexField"] = "footer";
    shell.appendChild(footerEl);

    overlay.appendChild(shell);
    return {
      overlay,
      levelEl,
      weightEl,
      bpEl,
      statPtsEl,
      statBarEl,
      pouchEl,
      bodyEl,
      scrollCueEl,
      footerEl,
    };
  }

  private buildPauseOverlay(doc: Document): {
    readonly overlay: HTMLDivElement;
    readonly sub: HTMLDivElement;
    readonly audioBtn: HTMLButtonElement;
    readonly ctrlList: HTMLDivElement;
    readonly tipList: HTMLDivElement;
  } {
    const overlay = doc.createElement("div");
    overlay.className = "primal-overlay primal-pause-overlay";
    overlay.dataset["overlay"] = "paused";

    const header = doc.createElement("div");
    header.className = "primal-pause-header";
    const spacer = doc.createElement("div");
    spacer.className = "primal-pause-spacer";

    const headCenter = doc.createElement("div");
    headCenter.className = "primal-pause-head-center";
    const title = doc.createElement("h2");
    title.className = "primal-pause-title";
    title.textContent = "PAUSED";
    const sub = doc.createElement("div");
    sub.className = "primal-pause-sub";
    sub.textContent = "DAY 1 · SOUTH BEACH · LV 1";
    headCenter.appendChild(title);
    headCenter.appendChild(sub);

    const audioBtn = doc.createElement("button");
    audioBtn.type = "button";
    audioBtn.tabIndex = 0;
    audioBtn.className = "primal-btn primal-pause-audio-btn";
    audioBtn.dataset["pauseAction"] = "toggle-audio";
    audioBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onToggleAudioMute();
    });

    header.appendChild(spacer);
    header.appendChild(headCenter);
    header.appendChild(audioBtn);
    overlay.appendChild(header);

    const cards = doc.createElement("div");
    cards.className = "primal-pause-cards";

    const ctrlCard = doc.createElement("div");
    ctrlCard.className = "primal-panel primal-guide-card";
    ctrlCard.dataset["pauseControlsCard"] = "true";
    const ctrlTitle = doc.createElement("div");
    ctrlTitle.className = "primal-guide-title";
    ctrlTitle.textContent = "CONTROLS";
    const ctrlList = doc.createElement("div");
    ctrlList.className = "primal-ctrl-list";
    ctrlCard.appendChild(ctrlTitle);
    ctrlCard.appendChild(ctrlList);

    const tipsCard = doc.createElement("div");
    tipsCard.className = "primal-panel primal-guide-card";
    tipsCard.dataset["pauseTipsCard"] = "true";
    const tipsTitle = doc.createElement("div");
    tipsTitle.className = "primal-guide-title";
    tipsTitle.textContent = "SURVIVAL & TAMING TIPS";
    const tipList = doc.createElement("div");
    tipList.className = "primal-tip-list";
    tipsCard.appendChild(tipsTitle);
    tipsCard.appendChild(tipList);

    cards.appendChild(ctrlCard);
    cards.appendChild(tipsCard);
    overlay.appendChild(cards);

    const btnRow = doc.createElement("div");
    btnRow.className = "primal-pause-actions";

    const defs: readonly { readonly label: string; readonly fn: () => void }[] = [
      {
        label: "Resume",
        fn: () => {
          this.actions.onResume();
        },
      },
      {
        label: PAUSE_RESTART_LABEL,
        fn: () => {
          this.actions.onResetRun();
        },
      },
      {
        label: "Save & Exit to Launcher",
        fn: () => {
          this.actions.onReturnToLauncher();
        },
      },
    ];

    for (let i = 0; i < defs.length; i += 1) {
      const def = defs[i];
      if (!def) continue;
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = i === 0 ? "primal-btn primary" : "primal-btn";
      btn.dataset["pauseOption"] = String(i);
      btn.textContent = def.label;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        def.fn();
      });
      btnRow.appendChild(btn);
      this.pauseButtons.push(btn);
    }

    overlay.appendChild(btnRow);
    return { overlay, sub, audioBtn, ctrlList, tipList };
  }

  private buildDeathOverlay(doc: Document): {
    readonly overlay: HTMLDivElement;
    readonly desc: HTMLDivElement;
    readonly respawnBtn: HTMLButtonElement;
    readonly launcherBtn: HTMLButtonElement;
  } {
    const overlay = doc.createElement("div");
    overlay.className = "primal-overlay primal-death-overlay";
    overlay.dataset["overlay"] = "dead";

    const card = doc.createElement("div");
    card.className = "primal-panel primal-modal-card primal-death-card";

    const eyebrow = doc.createElement("div");
    eyebrow.className = "primal-modal-eyebrow";
    eyebrow.textContent = "CODEX VITALS FLATLINED";

    const title = doc.createElement("h2");
    title.className = "primal-modal-title";
    title.textContent = "YOU DIED";

    const desc = doc.createElement("div");
    desc.className = "primal-modal-desc";
    desc.textContent =
      "Your dropped materials glow beneath a green Death Beacon. Respawn and reclaim them!";

    const actionsRow = doc.createElement("div");
    actionsRow.className = "primal-modal-actions";

    const respawnBtn = doc.createElement("button");
    respawnBtn.type = "button";
    respawnBtn.tabIndex = -1;
    respawnBtn.className = "primal-btn danger selected";
    respawnBtn.dataset["deathAction"] = "respawn";
    respawnBtn.dataset["deathOption"] = "0";
    respawnBtn.textContent = "Respawn at South Beach";
    respawnBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onRespawn();
    });

    const launcherBtn = doc.createElement("button");
    launcherBtn.type = "button";
    launcherBtn.tabIndex = -1;
    launcherBtn.className = "primal-btn";
    launcherBtn.dataset["deathAction"] = "launcher";
    launcherBtn.dataset["deathOption"] = "1";
    launcherBtn.textContent = "Return to Launcher";
    launcherBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onReturnToLauncher();
    });

    actionsRow.appendChild(respawnBtn);
    actionsRow.appendChild(launcherBtn);

    card.appendChild(eyebrow);
    card.appendChild(title);
    card.appendChild(desc);
    card.appendChild(actionsRow);
    overlay.appendChild(card);

    return { overlay, desc, respawnBtn, launcherBtn };
  }

  private buildAscendOverlay(doc: Document): {
    readonly overlay: HTMLDivElement;
    readonly rankEl: HTMLDivElement;
    readonly scoreEl: HTMLDivElement;
    readonly daysEl: HTMLDivElement;
    readonly levelEl: HTMLDivElement;
    readonly tamedEl: HTMLDivElement;
    readonly beaconsEl: HTMLDivElement;
    readonly structuresEl: HTMLDivElement;
    readonly continueBtn: HTMLButtonElement;
    readonly newBtn: HTMLButtonElement;
    readonly launcherBtn: HTMLButtonElement;
  } {
    const overlay = doc.createElement("div");
    overlay.className = "primal-overlay primal-ascend-overlay";
    overlay.dataset["overlay"] = "ascended";

    const card = doc.createElement("div");
    card.className = "primal-panel primal-modal-card primal-ascend-card";

    const top = doc.createElement("div");
    top.className = "primal-ascend-top";

    const titleWrap = doc.createElement("div");
    const eyebrow = doc.createElement("div");
    eyebrow.className = "primal-modal-eyebrow primal-ascend-eyebrow";
    eyebrow.textContent = "OBELISK TRIBUTE ACCEPTED · SURVIVOR ASCENDED";
    const title = doc.createElement("h2");
    title.className = "primal-modal-title";
    title.textContent = "PRIMEVAL ISLE CONQUERED";
    const desc = doc.createElement("div");
    desc.className = "primal-modal-desc";
    desc.textContent =
      "All 3 Artifacts aligned with the Alien Obelisk. Continue in Endless Sandbox or begin a fresh expedition.";
    titleWrap.appendChild(eyebrow);
    titleWrap.appendChild(title);
    titleWrap.appendChild(desc);

    const rankEl = doc.createElement("div");
    rankEl.className = "primal-rank-badge";
    rankEl.dataset["ascendField"] = "rank";
    rankEl.textContent = "A";

    top.appendChild(titleWrap);
    top.appendChild(rankEl);
    card.appendChild(top);

    const statsGrid = doc.createElement("div");
    statsGrid.className = "primal-stats-grid";

    const makeStat = (label: string, field: string, isScore = false): HTMLDivElement => {
      const box = doc.createElement("div");
      box.className = "primal-stat-box";
      const lbl = doc.createElement("span");
      lbl.className = "primal-stat-label";
      lbl.textContent = label;
      const val = doc.createElement("div");
      val.className = isScore ? "primal-stat-val score" : "primal-stat-val";
      val.dataset["ascendField"] = field;
      val.textContent = "0";
      box.appendChild(lbl);
      box.appendChild(val);
      statsGrid.appendChild(box);
      return val;
    };

    const scoreEl = makeStat("TOTAL SCORE", "score", true);
    const daysEl = makeStat("DAYS SURVIVED", "days");
    const levelEl = makeStat("SURVIVOR LEVEL", "level");
    const tamedEl = makeStat("DINOS TAMED", "tamed");
    const beaconsEl = makeStat("BEACONS LOOTED", "beacons");
    const structuresEl = makeStat("STRUCTURES BUILT", "structures");
    card.appendChild(statsGrid);

    const actionsRow = doc.createElement("div");
    actionsRow.className = "primal-modal-actions";

    const continueBtn = doc.createElement("button");
    continueBtn.type = "button";
    continueBtn.tabIndex = -1;
    continueBtn.className = "primal-btn gold selected";
    continueBtn.dataset["ascendAction"] = "continue";
    continueBtn.dataset["ascendOption"] = "0";
    continueBtn.textContent = "Continue Exploring (Sandbox)";
    continueBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onContinueSandbox();
    });

    const newBtn = doc.createElement("button");
    newBtn.type = "button";
    newBtn.tabIndex = -1;
    newBtn.className = "primal-btn primary";
    newBtn.dataset["ascendAction"] = "new-run";
    newBtn.dataset["ascendOption"] = "1";
    newBtn.textContent = ASCEND_NEW_LABEL;
    newBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onStartNew();
    });

    const launcherBtn = doc.createElement("button");
    launcherBtn.type = "button";
    launcherBtn.tabIndex = -1;
    launcherBtn.className = "primal-btn";
    launcherBtn.dataset["ascendAction"] = "launcher";
    launcherBtn.dataset["ascendOption"] = "2";
    launcherBtn.textContent = "Return to Launcher";
    launcherBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onReturnToLauncher();
    });

    actionsRow.appendChild(continueBtn);
    actionsRow.appendChild(newBtn);
    actionsRow.appendChild(launcherBtn);
    card.appendChild(actionsRow);
    overlay.appendChild(card);

    return {
      overlay,
      rankEl,
      scoreEl,
      daysEl,
      levelEl,
      tamedEl,
      beaconsEl,
      structuresEl,
      continueBtn,
      newBtn,
      launcherBtn,
    };
  }

  private buildLoadingOverlay(doc: Document): {
    readonly overlay: HTMLDivElement;
    readonly stage: HTMLDivElement;
    readonly pct: HTMLSpanElement;
    readonly bar: HTMLDivElement;
    readonly detail: HTMLDivElement;
    readonly hints: HTMLDivElement;
  } {
    const overlay = doc.createElement("div");
    overlay.className = "primal-overlay primal-loading-overlay";
    overlay.dataset["overlay"] = "loading";

    const header = doc.createElement("div");
    header.className = "primal-loading-header";

    const eyebrow = doc.createElement("div");
    eyebrow.className = "primal-loading-eyebrow";
    eyebrow.textContent = "PRIMEVAL ISLE · SURVIVAL · TAMING · ASCENSION";

    const title = doc.createElement("h1");
    title.className = "primal-loading-title";
    title.textContent = GAME_TITLE.toUpperCase();

    const sub = doc.createElement("div");
    sub.className = "primal-loading-sub";
    sub.textContent = "Harvest · Build · Dive · Tame 11 Species · Defeat the Obelisk Guardian";

    const accent = doc.createElement("div");
    accent.className = "primal-loading-accent";

    header.appendChild(eyebrow);
    header.appendChild(title);
    header.appendChild(sub);
    header.appendChild(accent);

    const card = doc.createElement("div");
    card.className = "primal-loading-card";

    const headRow = doc.createElement("div");
    headRow.className = "primal-loading-head";

    const stage = doc.createElement("div");
    stage.className = "primal-loading-stage";
    stage.dataset["loadingField"] = "stage";
    stage.textContent = "INITIALIZING ISLAND";

    const pct = doc.createElement("span");
    pct.className = "primal-loading-pct";
    pct.dataset["loadingField"] = "pct";
    pct.textContent = "0%";

    headRow.appendChild(stage);
    headRow.appendChild(pct);

    const track = doc.createElement("div");
    track.className = "primal-loading-track";

    const bar = doc.createElement("div");
    bar.className = "primal-loading-bar";
    bar.dataset["loadingField"] = "bar";
    track.appendChild(bar);

    const detail = doc.createElement("div");
    detail.className = "primal-loading-detail";
    detail.dataset["loadingField"] = "detail";

    card.appendChild(headRow);
    card.appendChild(track);
    card.appendChild(detail);

    const hints = doc.createElement("div");
    hints.className = "primal-loading-hints";
    hints.dataset["loadingField"] = "hints";

    overlay.appendChild(header);
    overlay.appendChild(card);
    overlay.appendChild(hints);

    return { overlay, stage, pct, bar, detail, hints };
  }

  resize(fittedWidth: number, fittedHeight: number): void {
    if (this.disposed || !this.root) {
      return;
    }
    fitHudToCanvas(this.root, fittedWidth, fittedHeight);
  }

  /**
   * Highlights the focused Survivor Attribute `+STAT` button inside the Wrist Codex overlay
   * for Xbox Gamepad & Keyboard stat point allocation.
   */
  setCodexStatFocus(index: number | null): void {
    const count = ALL_PLAYER_STATS.length;
    const normalized =
      index === null
        ? null
        : Number.isFinite(index)
          ? ((Math.trunc(index) % count) + count) % count
          : 0;
    if (normalized === this.codexStatFocusIndex) {
      return;
    }
    this.codexStatFocusIndex = normalized;
    for (let i = 0; i < this.codexStatBtns.length; i += 1) {
      const btn = this.codexStatBtns[i];
      if (!btn) continue;
      const isFocused = !btn.disabled && normalized === i;
      btn.classList.toggle("focused", isFocused);
      btn.dataset["focused"] = isFocused ? "true" : "false";
    }
  }

  /**
   * Sets active Xbox/KBM focus column & row inside the 3-column Container Transfer overlay.
   */
  setContainerFocus(column: ContainerFocusColumn, index: number): void {
    const safeIdx = Number.isFinite(index) ? Math.max(0, Math.trunc(index)) : 0;
    if (this.containerFocus.column === column && this.containerFocus.index === safeIdx) {
      return;
    }
    this.containerFocus = { column, index: safeIdx };
  }

  /**
   * Shows (or clears with `null`) the second-press warning on the buttons that overwrite the save.
   * The controller owns the arm / confirm / disarm logic; button boxes are sized for both labels.
   */
  setConfirmArmed(target: ConfirmTarget | null): void {
    if (this.disposed || target === this.confirmArmed) {
      return;
    }
    this.confirmArmed = target;
    const newRunArmed = target === "new-run";
    this.setConfirmButton(this.titleStartBtn, newRunArmed, TITLE_START_LABEL, CONFIRM_NEW_LABEL);
    this.setConfirmButton(this.ascendNewBtn, newRunArmed, ASCEND_NEW_LABEL, CONFIRM_NEW_LABEL);
    this.setConfirmButton(
      this.pauseButtons[PAUSE_RESTART_INDEX] ?? null,
      target === "restart",
      PAUSE_RESTART_LABEL,
      CONFIRM_RESTART_LABEL,
    );
    this.renderTitleHints(this.lastInputMode === "xbox");
  }

  private setConfirmButton(
    btn: HTMLButtonElement | null,
    armed: boolean,
    label: string,
    armedLabel: string,
  ): void {
    if (!btn) return;
    btn.textContent = armed ? armedLabel : label;
    btn.classList.toggle("confirm-armed", armed);
    btn.dataset["confirmArmed"] = armed ? "true" : "false";
  }

  /**
   * Sets or clears the currently armed dinosaur ID for the 2-step Release / Unclaim safeguard.
   */
  setArmedUnclaimDinoId(dinoId: string | null): void {
    this.armedUnclaimDinoId = dinoId;
  }

  /**
   * Returns the currently armed dinosaur ID awaiting Release / Unclaim confirmation, or null.
   */
  getArmedUnclaimDinoId(): string | null {
    return this.armedUnclaimDinoId;
  }

  private syncCodexScrollCue(scrollTarget: HTMLElement | null): void {
    if (!this.codexScrollCueEl) {
      return;
    }
    let hasMore = false;
    if (scrollTarget) {
      const sh = scrollTarget.scrollHeight;
      const ch = scrollTarget.clientHeight;
      const st = scrollTarget.scrollTop;
      if (
        typeof sh === "number" &&
        typeof ch === "number" &&
        typeof st === "number" &&
        sh > ch + 6 &&
        st + ch < sh - 6
      ) {
        hasMore = true;
      }
    }
    if (hasMore !== this.lastCodexScrollCueVisible) {
      this.lastCodexScrollCueVisible = hasMore;
      this.codexScrollCueEl.classList.toggle("visible", hasMore);
    }
  }

  /**
   * Directly opens/updates/closes the 7-sector holographic Whistle Radial Wheel.
   */
  setWhistleWheelState(open: boolean, selectedIndex?: number): void {
    if (this.disposed || !this.root) {
      return;
    }
    this.whistleWheelOverrideOpen = open;
    if (selectedIndex !== undefined && Number.isFinite(selectedIndex)) {
      const count = WHISTLE_WHEEL_SECTORS.length;
      this.whistleWheelOverrideIndex = ((Math.trunc(selectedIndex) % count) + count) % count;
    } else if (!open) {
      this.whistleWheelOverrideIndex = null;
    }
    this.syncWhistleWheelDom(
      open,
      this.whistleWheelOverrideIndex ?? Math.max(0, this.lastWhistleSectorIdx),
      this.lastInputMode === "xbox",
    );
  }

  /**
   * Triggers a crisp 0.28s crimson/violet reticle hit-confirm flash and activates
   * one pre-allocated slot in the 6-slot pooled floating damage/torpor number layer (0.9s).
   */
  triggerHitFeedback(amount: number, torporHit: boolean, screenX?: number, screenY?: number): void {
    if (this.disposed || !this.root) {
      return;
    }
    this.hitmarkerRemaining = HITMARKER_DURATION_SEC;
    if (torporHit !== this.hitmarkerTorpor) {
      this.hitmarkerTorpor = torporHit;
      this.hitmarkerPathEl?.setAttribute("stroke", torporHit ? "#c084fc" : "#ff2e2e");
      if (this.hitmarkerEl) {
        this.hitmarkerEl.classList.toggle("torpor", torporHit);
        this.hitmarkerEl.dataset["hitmarkerMode"] = torporHit ? "torpor" : "damage";
      }
    }
    this.hitmarkerEl?.classList.add("visible");

    const slot = this.damageNumberPool[this.damagePoolCursor];
    this.damagePoolCursor = (this.damagePoolCursor + 1) % this.damageNumberPool.length;
    if (!slot) {
      return;
    }

    const safeAmt = Math.max(1, Math.round(Number.isFinite(amount) ? amount : 0));
    const jitterX = ((this.damagePoolCursor - 3) * 14) | 0;
    const x =
      screenX !== undefined && Number.isFinite(screenX)
        ? Math.max(80, Math.min(LOGICAL_W - 80, Math.round(screenX)))
        : LOGICAL_W * 0.5 + jitterX;
    const y =
      screenY !== undefined && Number.isFinite(screenY)
        ? Math.max(70, Math.min(LOGICAL_H - 90, Math.round(screenY)))
        : LOGICAL_H * 0.44;

    slot.active = true;
    slot.remaining = DAMAGE_NUMBER_DURATION_SEC;
    slot.startX = x;
    slot.startY = y;
    slot.torpor = torporHit;
    slot.el.textContent = torporHit ? `+${String(safeAmt)} TORPOR` : `-${String(safeAmt)}`;
    slot.el.className = torporHit
      ? "primal-dmg-num visible torpor"
      : "primal-dmg-num visible damage";
    slot.el.style.transform = `translate(calc(${String(Math.round(x))}px - 50%), ${String(Math.round(y))}px)`;
    slot.el.style.opacity = "1";
  }

  update(
    snapshot: PrimalSnapshot,
    inputMode: InputMode,
    menuFocusIndex = 0,
    audioMuted = false,
    aimDrawProgress = 0,
    dtSeconds = 1 / 60,
    loadingState: PrimalLoadingState | null = null,
  ): void {
    if (this.disposed || !this.root) {
      return;
    }

    const useXbox = inputMode === "xbox";
    if (this.lastInputMode !== inputMode) {
      this.lastInputMode = inputMode;
      this.root.dataset["inputMode"] = inputMode;
      this.renderTitleHints(useXbox);
    }

    // 0. Dedicated opaque loading screen overlay (gates all other HUD & modal layers)
    const isLoading = Boolean(loadingState?.active);
    if (isLoading !== this.lastLoadingVisible) {
      this.lastLoadingVisible = isLoading;
      this.loadingOverlayEl?.classList.toggle("visible", isLoading);
      if (isLoading) {
        this.playingHudEl?.classList.toggle("visible", false);
        this.titleOverlayEl?.classList.toggle("visible", false);
        this.codexOverlayEl?.classList.toggle("visible", false);
        this.pauseOverlayEl?.classList.toggle("visible", false);
        this.deathOverlayEl?.classList.toggle("visible", false);
        this.ascendOverlayEl?.classList.toggle("visible", false);
        this.whistleOverlayEl?.classList.toggle("visible", false);
        this.lastMode = null;
        this.lastOverlay = null;
        this.lastWhistleOpen = false;
        this.armedUnclaimDinoId = null;
        this.lastCodexTab = null;
      }
    }

    if (isLoading && loadingState) {
      this.updateLoadingOverlay(loadingState, useXbox);
      return;
    }

    // 1. Layer visibility diff
    if (snapshot.mode !== this.lastMode || snapshot.activeOverlay !== this.lastOverlay) {
      this.lastMode = snapshot.mode;
      this.lastOverlay = snapshot.activeOverlay;
      const inPlaying = snapshot.mode === "playing";
      const showLiveHud =
        inPlaying &&
        (snapshot.activeOverlay === "none" || snapshot.activeOverlay === "whistle-wheel");

      const showCodex = inPlaying && snapshot.activeOverlay === "codex";
      if (!showCodex) {
        this.armedUnclaimDinoId = null;
        this.lastCodexTab = null;
      }
      this.playingHudEl?.classList.toggle("visible", showLiveHud);
      this.titleOverlayEl?.classList.toggle("visible", snapshot.mode === "title");
      this.codexOverlayEl?.classList.toggle("visible", showCodex);
      if (showCodex && this.codexBodyEl) {
        // Closing dropped the scroll positions, so always redraw on open.
        this.lastCodexSig = "";
        this.lastCodexViewKey = null;
      }
      this.pauseOverlayEl?.classList.toggle("visible", snapshot.mode === "paused");
      this.deathOverlayEl?.classList.toggle("visible", snapshot.mode === "dead");
      this.ascendOverlayEl?.classList.toggle("visible", snapshot.mode === "ascended");
    }

    // 2. Full-screen vignettes
    this.updateVignettes(snapshot);

    // 3. Mode-specific updates
    if (snapshot.mode === "title") {
      this.syncWhistleWheelDom(false, 0, useXbox);
      this.updateTitleOverlay(snapshot, menuFocusIndex);
      return;
    }

    if (snapshot.mode === "paused") {
      this.syncWhistleWheelDom(false, 0, useXbox);
      this.updatePauseOverlay(snapshot, useXbox, menuFocusIndex, audioMuted);
      return;
    }

    if (snapshot.mode === "dead") {
      this.syncWhistleWheelDom(false, 0, useXbox);
      this.updateDeathOverlay(snapshot, menuFocusIndex);
      return;
    }

    if (snapshot.mode === "ascended") {
      this.syncWhistleWheelDom(false, 0, useXbox);
      this.updateAscendOverlay(snapshot, menuFocusIndex);
      return;
    }

    if (snapshot.activeOverlay === "codex") {
      this.syncWhistleWheelDom(false, 0, useXbox);
      this.updateCodexOverlay(snapshot, inputMode);
      return;
    }

    // Live gameplay HUD
    this.updateEnvironmentCard(snapshot);
    this.updateMilestones(snapshot);
    this.updateHarvestFeed(snapshot);
    this.updateCompass(snapshot);
    this.updateBossBar(snapshot);
    this.updateJournalBanner(snapshot);
    this.updateToast(snapshot);
    this.updateMountVitals(snapshot, useXbox);
    this.updateDinoScan(snapshot);
    this.updateVitals(snapshot);
    this.updateHotbar(snapshot);
    this.updateHotbarHints(snapshot, useXbox);
    this.updateAdsBrackets(aimDrawProgress);
    this.updateHitFeedback(dtSeconds);
    this.updatePromptAndCrosshair(snapshot, useXbox);

    // Whistle Radial Wheel overlay
    const wheelOpen = snapshot.activeOverlay === "whistle-wheel" || this.whistleWheelOverrideOpen;
    const wheelIdx =
      this.whistleWheelOverrideOpen && this.whistleWheelOverrideIndex !== null
        ? this.whistleWheelOverrideIndex
        : optionToSectorIndex(snapshot.whistleWheelSelection);
    this.syncWhistleWheelDom(wheelOpen, wheelIdx, useXbox);
  }

  private updateLoadingOverlay(loading: PrimalLoadingState, useXbox: boolean): void {
    const clamped = clamp01Finite(loading.progress);
    const pct = Math.round(clamped * 100);
    if (pct !== this.lastLoadingPct) {
      this.lastLoadingPct = pct;
      if (this.loadingPctEl) {
        this.loadingPctEl.textContent = `${String(pct)}%`;
      }
    }

    const scaleStr = clamped.toFixed(4);
    if (scaleStr !== this.lastLoadingBarScale) {
      this.lastLoadingBarScale = scaleStr;
      if (this.loadingBarEl) {
        this.loadingBarEl.style.transform = `scaleX(${scaleStr})`;
      }
    }

    if (loading.stageLabel !== this.lastLoadingStage) {
      this.lastLoadingStage = loading.stageLabel;
      if (this.loadingStageEl) {
        this.loadingStageEl.textContent = loading.stageLabel;
      }
    }

    if (loading.detailLabel !== this.lastLoadingDetail) {
      this.lastLoadingDetail = loading.detailLabel;
      if (this.loadingDetailEl) {
        this.loadingDetailEl.textContent = loading.detailLabel;
      }
    }

    if (this.loadingHintsEl && useXbox !== this.lastLoadingHintXbox) {
      this.lastLoadingHintXbox = useXbox;
      const doc = this.loadingHintsEl.ownerDocument;
      this.loadingHintsEl.textContent = "";
      if (useXbox) {
        appendInlineHintElements(
          doc,
          this.loadingHintsEl,
          [{ glyph: "B" }, " Return to Launcher"],
          { sizePx: 18, inline: true },
        );
      } else {
        this.loadingHintsEl.appendChild(createKeycap(doc, "Esc", true));
        const label = doc.createElement("span");
        label.textContent = " Return to Launcher";
        this.loadingHintsEl.appendChild(label);
      }
    }
  }

  private syncWhistleWheelDom(open: boolean, selectedIdx: number, useXbox: boolean): void {
    const safeIdx =
      ((selectedIdx % WHISTLE_WHEEL_SECTORS.length) + WHISTLE_WHEEL_SECTORS.length) %
      WHISTLE_WHEEL_SECTORS.length;

    if (open !== this.lastWhistleOpen) {
      this.lastWhistleOpen = open;
      this.whistleOverlayEl?.classList.toggle("visible", open);
      this.playingHudEl?.classList.toggle("wheel-open", open);
    }

    if (!open) {
      return;
    }

    if (safeIdx !== this.lastWhistleSectorIdx) {
      this.lastWhistleSectorIdx = safeIdx;
      for (const ref of this.whistleSectorRefs) {
        const isSel = ref.spec.index === safeIdx;
        ref.btn.classList.toggle("selected", isSel);
        ref.btn.dataset["selected"] = isSel ? "true" : "false";
      }
      const activeSpec = WHISTLE_WHEEL_SECTORS[safeIdx];
      if (this.whistleCenterActiveEl && activeSpec) {
        this.whistleCenterActiveEl.textContent = activeSpec.label;
      }
    }

    if (useXbox !== this.lastWhistleHintsXbox && this.whistleHintsEl) {
      this.lastWhistleHintsXbox = useXbox;
      renderControlHints(this.whistleHintsEl, WHISTLE_WHEEL_HINTS, useXbox, 18);
    }
  }

  private updateVignettes(snapshot: PrimalSnapshot): void {
    const inPlay = snapshot.mode === "playing";
    const p = snapshot.player;
    const hurtBucket = inPlay ? Math.round(clamp01Finite(p.hurtFlash) * 20) : 0;
    const coldOn = inPlay && p.isCold;
    const venomOn = inPlay && p.venomTimer > 0;
    const underwaterOn = inPlay && p.underwater;
    const heatOn = inPlay && (p.isHot || p.water <= 18);

    if (hurtBucket !== this.lastVigHurtBucket) {
      this.lastVigHurtBucket = hurtBucket;
      if (this.hurtVignetteEl) {
        this.hurtVignetteEl.style.opacity = String(hurtBucket / 20);
      }
    }
    if (coldOn !== this.lastVigCold) {
      this.lastVigCold = coldOn;
      if (this.coldVignetteEl) {
        this.coldVignetteEl.style.opacity = coldOn ? "0.75" : "0";
      }
    }
    if (venomOn !== this.lastVigVenom) {
      this.lastVigVenom = venomOn;
      if (this.venomVignetteEl) {
        this.venomVignetteEl.style.opacity = venomOn ? "0.8" : "0";
      }
    }
    if (underwaterOn !== this.lastVigUnderwater) {
      this.lastVigUnderwater = underwaterOn;
      if (this.underwaterVignetteEl) {
        this.underwaterVignetteEl.style.opacity = underwaterOn ? "0.82" : "0";
      }
    }
    if (heatOn !== this.lastVigHeat) {
      this.lastVigHeat = heatOn;
      if (this.heatVignetteEl) {
        this.heatVignetteEl.style.opacity = heatOn ? "0.68" : "0";
      }
    }
  }

  private updateEnvironmentCard(snapshot: PrimalSnapshot): void {
    const p = snapshot.player;
    const mins = Math.floor(snapshot.timeMinutes);
    const tempInt = Math.round(p.temperatureC);
    const tempState = p.isCold ? 1 : p.isHot ? 3 : p.nearFire ? 2 : 0;
    const obDist = computeDistanceMeters(p.x, p.z, OBELISK_POS.x, OBELISK_POS.z);
    const xpBoostSec = p.xpBoostTimer > 0 ? Math.ceil(p.xpBoostTimer) : 0;

    if (snapshot.day !== this.lastEnvDay || mins !== this.lastEnvMins) {
      this.lastEnvDay = snapshot.day;
      this.lastEnvMins = mins;
      if (this.clockEl) {
        this.clockEl.textContent = `Day ${String(snapshot.day)} · ${formatClockTime(mins)}`;
      }
    }
    if (snapshot.biome !== this.lastEnvBiome) {
      this.lastEnvBiome = snapshot.biome;
      if (this.biomeEl) {
        this.biomeEl.textContent = BIOME_LABELS[snapshot.biome];
      }
    }
    if (tempInt !== this.lastEnvTempInt || tempState !== this.lastEnvTempState) {
      const tempTextChanged = tempInt !== this.lastEnvTempInt;
      const tempClassChanged = tempState !== this.lastEnvTempState;
      this.lastEnvTempInt = tempInt;
      this.lastEnvTempState = tempState;
      if (this.tempEl) {
        if (tempTextChanged) {
          this.tempEl.textContent = `${String(tempInt)}°C`;
        }
        if (tempClassChanged) {
          this.tempEl.className =
            tempState === 1
              ? "primal-temp-pill cold"
              : tempState === 3
                ? "primal-temp-pill hot"
                : tempState === 2
                  ? "primal-temp-pill warm"
                  : "primal-temp-pill";
        }
      }
    }
    if (obDist !== this.lastEnvObDist) {
      this.lastEnvObDist = obDist;
      if (this.obeliskDistEl) {
        this.obeliskDistEl.textContent = `▲ Obelisk ${String(obDist)}m`;
      }
    }
    if (snapshot.weather !== this.lastEnvWeather) {
      this.lastEnvWeather = snapshot.weather;
      if (this.weatherChipEl) {
        this.weatherChipEl.textContent = WEATHER_LABELS[snapshot.weather];
        this.weatherChipEl.className =
          snapshot.weather === "rain"
            ? "primal-mini-chip weather-rain"
            : snapshot.weather === "fog"
              ? "primal-mini-chip weather-fog"
              : "primal-mini-chip";
      }
    }
    if (
      p.hasWaterskin !== this.lastHasWaterskin ||
      p.waterskinCharges !== this.lastWaterskinCharges
    ) {
      this.lastHasWaterskin = p.hasWaterskin;
      this.lastWaterskinCharges = p.waterskinCharges;
      if (this.waterskinChipEl) {
        if (p.hasWaterskin) {
          this.waterskinChipEl.style.display = "inline-block";
          this.waterskinChipEl.textContent = `💧 SKIN ${String(p.waterskinCharges)}/${String(MAX_WATERSKIN_CHARGES)}`;
        } else {
          this.waterskinChipEl.style.display = "none";
        }
      }
    }
    if (p.cameraView !== this.lastCameraView) {
      this.lastCameraView = p.cameraView;
      if (this.cameraChipEl) {
        this.cameraChipEl.style.display = p.cameraView === "third-person" ? "inline-block" : "none";
      }
    }
    if (xpBoostSec !== this.lastXpBoostSec) {
      this.lastXpBoostSec = xpBoostSec;
      if (this.xpBoostChipEl) {
        if (xpBoostSec > 0) {
          this.xpBoostChipEl.style.display = "inline-block";
          this.xpBoostChipEl.textContent = `★ 2× XP ${String(xpBoostSec)}s`;
        } else {
          this.xpBoostChipEl.style.display = "none";
        }
      }
    }

    // Live Raw / Cooked Meat spoilage countdown chip (integer-second cached, zero churn)
    const hasRaw = snapshot.resources.rawMeat > 0 && p.rawMeatSpoilTimer > 0;
    const hasCooked = snapshot.resources.cookedMeat > 0 && p.cookedMeatSpoilTimer > 0;
    let spoilKind: 0 | 1 | 2 = 0;
    let spoilSec = 0;
    if (hasRaw && hasCooked) {
      if (p.rawMeatSpoilTimer <= p.cookedMeatSpoilTimer) {
        spoilKind = 1;
        spoilSec = Math.ceil(p.rawMeatSpoilTimer);
      } else {
        spoilKind = 2;
        spoilSec = Math.ceil(p.cookedMeatSpoilTimer);
      }
    } else if (hasRaw) {
      spoilKind = 1;
      spoilSec = Math.ceil(p.rawMeatSpoilTimer);
    } else if (hasCooked) {
      spoilKind = 2;
      spoilSec = Math.ceil(p.cookedMeatSpoilTimer);
    }
    const spoilUrgent = spoilKind !== 0 && spoilSec < 30;
    if (
      spoilKind !== this.lastSpoilKind ||
      spoilSec !== this.lastSpoilSec ||
      spoilUrgent !== this.lastSpoilUrgent
    ) {
      const wasKind = this.lastSpoilKind;
      const wasUrgent = this.lastSpoilUrgent;
      this.lastSpoilKind = spoilKind;
      this.lastSpoilSec = spoilSec;
      this.lastSpoilUrgent = spoilUrgent;
      if (this.spoilChipEl) {
        if (spoilKind === 0) {
          this.spoilChipEl.style.display = "none";
        } else {
          if (wasKind === 0) {
            this.spoilChipEl.style.display = "inline-block";
          }
          if (wasUrgent !== spoilUrgent || wasKind === 0) {
            this.spoilChipEl.className = spoilUrgent
              ? "primal-mini-chip spoil urgent"
              : "primal-mini-chip spoil";
          }
          this.spoilChipEl.textContent =
            spoilKind === 1
              ? `🥩 Raw ${formatSpoilCountdown(spoilSec)}`
              : `🍖 Cooked ${formatSpoilCountdown(spoilSec)}`;
        }
      }
    }
  }

  private updateMilestones(snapshot: PrimalSnapshot): void {
    const ms = snapshot.milestones;
    let tamedCount = 0;
    const dinos = snapshot.dinos;
    for (let i = 0; i < dinos.length; i += 1) {
      const d = dinos[i];
      if (d && d.tamed && d.aiState !== "dead") {
        tamedCount += 1;
      }
    }

    const armorTier = snapshot.player.hasFlakArmor ? 2 : snapshot.player.hasHideArmor ? 1 : 0;
    if (
      ms.survivedBuilt === this.lastMsSurvived &&
      ms.masteredBeasts === this.lastMsMastered &&
      ms.artifactsCollected === this.lastMsArtifacts &&
      ms.artifactsRequired === this.lastMsArtifactsReq &&
      tamedCount === this.lastMsTamedCount &&
      snapshot.whistleMode === this.lastMsWhistle &&
      armorTier === this.lastMsArmorTier
    ) {
      return;
    }

    if (ms.survivedBuilt !== this.lastMsSurvived) {
      this.lastMsSurvived = ms.survivedBuilt;
      const row0 = this.milestoneRows[0];
      if (row0) {
        row0.row.classList.toggle("done", ms.survivedBuilt);
        row0.check.textContent = ms.survivedBuilt ? "✓" : "○";
        row0.text.textContent = "Craft Pick & Build Shelter";
      }
    }

    if (ms.masteredBeasts !== this.lastMsMastered) {
      this.lastMsMastered = ms.masteredBeasts;
      const row1 = this.milestoneRows[1];
      if (row1) {
        row1.row.classList.toggle("done", ms.masteredBeasts);
        row1.check.textContent = ms.masteredBeasts ? "✓" : "○";
        row1.text.textContent = "Tame 2 Dinos or 1 Mount";
      }
    }

    if (
      ms.artifactsCollected !== this.lastMsArtifacts ||
      ms.artifactsRequired !== this.lastMsArtifactsReq
    ) {
      this.lastMsArtifacts = ms.artifactsCollected;
      this.lastMsArtifactsReq = ms.artifactsRequired;
      const row2 = this.milestoneRows[2];
      if (row2) {
        const done = ms.artifactsCollected >= ms.artifactsRequired;
        row2.row.classList.toggle("done", done);
        row2.check.textContent = done ? "✓" : "○";
        row2.text.textContent = `Artifacts: ${String(ms.artifactsCollected)}/${String(ms.artifactsRequired)}`;
      }
    }

    if (tamedCount !== this.lastMsTamedCount || snapshot.whistleMode !== this.lastMsWhistle) {
      this.lastMsTamedCount = tamedCount;
      this.lastMsWhistle = snapshot.whistleMode;
      if (this.packChipEl) {
        if (tamedCount > 0) {
          this.packChipEl.style.display = "inline-block";
          this.packChipEl.textContent = `PACK (${String(tamedCount)}): ${snapshot.whistleMode.toUpperCase()}`;
        } else {
          this.packChipEl.style.display = "none";
        }
      }
    }

    if (armorTier !== this.lastMsArmorTier) {
      this.lastMsArmorTier = armorTier;
      if (this.armorChipEl) {
        if (armorTier === 2) {
          this.armorChipEl.style.display = "inline-block";
          this.armorChipEl.textContent = "FLAK ARMOR -55%";
        } else if (armorTier === 1) {
          this.armorChipEl.style.display = "inline-block";
          this.armorChipEl.textContent = "HIDE ARMOR -35%";
        } else {
          this.armorChipEl.style.display = "none";
        }
      }
    }
  }

  private updateHarvestFeed(snapshot: PrimalSnapshot): void {
    const feed = snapshot.harvestFeed;
    for (let i = 0; i < this.harvestFeedRows.length; i += 1) {
      const ref = this.harvestFeedRows[i];
      if (!ref) continue;
      const item = feed[i];
      if (!item || item.remaining <= 0) {
        if (ref.lastVisible) {
          ref.lastVisible = false;
          ref.lastId = -1;
          ref.el.classList.remove("visible");
        }
        continue;
      }

      const alphaBucket = Math.round(clamp01Finite(item.remaining) * 10);
      if (!ref.lastVisible) {
        ref.lastVisible = true;
        ref.el.classList.add("visible");
      }
      if (item.id !== ref.lastId || item.text !== ref.lastText) {
        ref.lastId = item.id;
        ref.lastText = item.text;
        ref.el.textContent = item.text;
      }
      if (item.color !== ref.lastColor) {
        ref.lastColor = item.color;
        ref.el.style.borderLeftColor = item.color;
      }
      if (alphaBucket !== ref.lastAlphaBucket) {
        ref.lastAlphaBucket = alphaBucket;
        ref.el.style.opacity = String(alphaBucket / 10);
      }
    }
  }

  private updateCompass(snapshot: PrimalSnapshot): void {
    const p = snapshot.player;
    const yawDeg = ((Math.round((p.yaw * 180) / Math.PI) % 360) + 360) % 360;
    const cardinal = formatHeadingCardinal(p.yaw);

    if (yawDeg !== this.lastCompassYawDeg || cardinal !== this.lastCompassCardinal) {
      this.lastCompassYawDeg = yawDeg;
      this.lastCompassCardinal = cardinal;
      if (this.compassHeadingEl) {
        this.compassHeadingEl.textContent = `${cardinal} · ${String(yawDeg).padStart(3, "0")}°`;
      }
    }

    let dirty = this.syncCompassMarker(this.compassObelisk, p, true, OBELISK_POS.x, OBELISK_POS.z);

    // Nearest active unlooted beacon
    let beacon: PrimalSnapshot["beacons"][number] | null = null;
    let beaconDist = 0;
    const beacons = snapshot.beacons;
    for (let i = 0; i < beacons.length; i += 1) {
      const b = beacons[i];
      if (!b || b.looted) continue;
      const d = computeDistanceMeters(p.x, p.z, b.x, b.z);
      if (!beacon || d < beaconDist) {
        beacon = b;
        beaconDist = d;
      }
    }
    if (beacon) {
      const beaconColor = SUPPLY_BEACON_COLORS[beacon.tier];
      if (beaconColor !== this.lastCompassBeaconColor && this.compassBeacon) {
        this.lastCompassBeaconColor = beaconColor;
        this.compassBeacon.el.style.color = beaconColor;
      }
    }
    dirty =
      this.syncCompassMarker(
        this.compassBeacon,
        p,
        beacon !== null,
        beacon?.x ?? 0,
        beacon?.z ?? 0,
      ) || dirty;

    // Latest Respawn Shelter or fallback to latest placed structure
    let homeStruct = null;
    const structures = snapshot.structures;
    for (let i = structures.length - 1; i >= 0; i -= 1) {
      const s = structures[i];
      if (s && (s.kind === "wood-shelter" || s.kind === "thatch-hut")) {
        homeStruct = s;
        break;
      }
    }
    if (!homeStruct && structures.length > 0) {
      homeStruct = structures[structures.length - 1] ?? null;
    }
    dirty =
      this.syncCompassMarker(
        this.compassBed,
        p,
        homeStruct !== null,
        homeStruct?.x ?? 0,
        homeStruct?.z ?? 0,
      ) || dirty;

    const death = snapshot.deathBeacon;
    dirty = this.syncCompassMarker(this.compassDeath, p, death.active, death.x, death.z) || dirty;

    if (!dirty) {
      return;
    }
    const shown = this.compassMarkers.filter((m) => m.visible);
    const resolved = resolveCompassMarkerPositions(
      shown.map((m) => m.rawPct),
      shown.some((m) => m.side !== 0) ? COMPASS_ARROW_GAP_PCT : COMPASS_MIN_GAP_PCT,
    );
    for (let i = 0; i < shown.length; i += 1) {
      const marker = shown[i];
      if (!marker) continue;
      const pct = resolved[i] ?? marker.rawPct;
      if (pct !== marker.pct) {
        marker.pct = pct;
        marker.el.style.left = `${String(pct)}%`;
      }
    }
  }

  /**
   * Updates one marker's visibility, distance and off-edge arrow.
   * Returns `true` when the strip positions must be laid out again.
   */
  private syncCompassMarker(
    ref: CompassMarkerRefs | null,
    player: PrimalSnapshot["player"],
    visible: boolean,
    x: number,
    z: number,
  ): boolean {
    if (!ref) return false;
    const visibilityChanged = visible !== ref.visible;
    if (visibilityChanged) {
      ref.visible = visible;
      ref.el.classList.toggle("visible", visible);
    }
    if (!visible) {
      return visibilityChanged;
    }

    const bearing = computeRelativeBearingDeg(player.x, player.z, player.yaw, x, z);
    const dist = computeDistanceMeters(player.x, player.z, x, z);
    const side = bearing > COMPASS_EDGE_DEG ? 1 : bearing < -COMPASS_EDGE_DEG ? -1 : 0;
    const sideChanged = side !== ref.side;
    if (sideChanged) {
      ref.el.classList.toggle("off-edge", side !== 0);
      ref.el.dataset["compassSide"] = side < 0 ? "left" : side > 0 ? "right" : "on";
    }
    if (sideChanged || dist !== ref.dist) {
      ref.side = side;
      ref.dist = dist;
      const label = `${ref.icon} ${String(dist)}m`;
      ref.el.textContent = side < 0 ? `◀ ${label}` : side > 0 ? `${label} ▶` : label;
    }

    const rawPct = bearingToCompassPercent(bearing);
    const moved = rawPct !== ref.rawPct;
    ref.rawPct = rawPct;
    return visibilityChanged || sideChanged || moved;
  }

  private updateBossBar(snapshot: PrimalSnapshot): void {
    const boss = snapshot.boss;
    const active = boss.active;
    if (active !== this.lastBossActive) {
      this.lastBossActive = active;
      this.bossBarEl?.classList.toggle("visible", active);
    }
    if (!active) {
      return;
    }

    const hpInt = Math.max(0, Math.ceil(boss.hp));
    const maxHpInt = Math.max(1, Math.round(boss.maxHp));
    if (boss.name !== this.lastBossName) {
      this.lastBossName = boss.name;
      if (this.bossNameEl) {
        this.bossNameEl.textContent = boss.name.toUpperCase();
      }
    }
    if (hpInt !== this.lastBossHpInt || maxHpInt !== this.lastBossMaxHpInt) {
      this.lastBossHpInt = hpInt;
      this.lastBossMaxHpInt = maxHpInt;
      if (this.bossHpTextEl) {
        this.bossHpTextEl.textContent = `${String(hpInt)} / ${String(maxHpInt)}`;
      }
      if (this.bossHpFillEl) {
        this.bossHpFillEl.style.transform = `scaleX(${String(clamp01Finite(boss.hp / maxHpInt))})`;
      }
    }
  }

  private updateJournalBanner(snapshot: PrimalSnapshot): void {
    const banner = snapshot.activeJournalBanner;
    const nextId = banner && banner.remaining > 0 ? banner.id : null;
    const bossOffset = snapshot.boss.active;
    if (nextId !== null) {
      const boostSec = Math.max(0, Math.ceil(snapshot.player.xpBoostTimer));
      if (boostSec !== this.lastJournalBoostSec) {
        this.lastJournalBoostSec = boostSec;
        if (this.journalXpPillEl) {
          this.journalXpPillEl.textContent =
            boostSec > 0 ? `2× XP BOOST · ${formatSpoilCountdown(boostSec)}` : "XP BOOST OVER";
        }
      }
    }
    if (nextId === this.lastJournalBannerId && bossOffset === this.lastJournalBannerBossOffset) {
      return;
    }
    this.lastJournalBannerId = nextId;
    this.lastJournalBannerBossOffset = bossOffset;
    if (!this.journalBannerEl) {
      return;
    }
    if (!banner || nextId === null) {
      this.journalBannerEl.className = "primal-journal-banner";
      return;
    }
    this.journalBannerEl.className = bossOffset
      ? "primal-journal-banner visible boss-offset"
      : "primal-journal-banner visible";
    if (this.journalKickerEl) {
      this.journalKickerEl.textContent = `FIELD JOURNAL · ${banner.author.toUpperCase()}`;
    }
    if (this.journalTitleEl) {
      this.journalTitleEl.textContent = banner.title;
    }
    if (this.journalExcerptEl) {
      this.journalExcerptEl.textContent = `"${banner.excerpt}"`;
    }
  }

  private updateToast(snapshot: PrimalSnapshot): void {
    const toast = snapshot.toast;
    const nextText = toast ? toast.text : null;
    const nextTone = toast ? toast.tone : null;
    const bossOffset = snapshot.boss.active;
    const journalOffset =
      snapshot.activeJournalBanner !== null && snapshot.activeJournalBanner.remaining > 0;
    if (
      nextText === this.lastToastText &&
      nextTone === this.lastToastTone &&
      bossOffset === this.lastToastBossOffset &&
      journalOffset === this.lastToastJournalOffset
    ) {
      return;
    }
    this.lastToastText = nextText;
    this.lastToastTone = nextTone;
    this.lastToastBossOffset = bossOffset;
    this.lastToastJournalOffset = journalOffset;
    if (!this.toastEl) {
      return;
    }
    if (!toast) {
      this.toastEl.className = "primal-toast";
      this.toastEl.textContent = "";
      return;
    }
    const offsetCls = `${bossOffset ? " boss-offset" : ""}${journalOffset ? " journal-offset" : ""}`;
    this.toastEl.className = `primal-toast visible${offsetCls} ${toast.tone}`;
    this.toastEl.textContent = toast.text;
  }

  private updateDinoScan(snapshot: PrimalSnapshot): void {
    let focused: DinoSnapshot | null = null;
    const focusedId = snapshot.focusedDinoId;
    if (focusedId !== null && focusedId !== snapshot.player.mountedDinoId) {
      const dinos = snapshot.dinos;
      for (let i = 0; i < dinos.length; i += 1) {
        const d = dinos[i];
        if (d && d.id === focusedId && d.aiState !== "dead") {
          focused = d;
          break;
        }
      }
    }

    if (!focused) {
      if (this.lastScanVisible) {
        this.lastScanVisible = false;
        this.lastScanId = null;
        this.dinoScanEl?.classList.remove("visible", "unconscious", "tamed", "hostile", "boss");
      }
      return;
    }

    const mountOffset = snapshot.player.mountedDinoId !== null;
    if (mountOffset !== this.lastScanMountOffset) {
      this.lastScanMountOffset = mountOffset;
      this.dinoScanEl?.classList.toggle("mount-below", mountOffset);
    }

    const hpInt = Math.ceil(focused.hp);
    const maxHpInt = Math.max(1, Math.round(focused.maxHp));
    const torporInt = Math.round(focused.torpor);
    const maxTorporInt = Math.max(1, Math.round(focused.maxTorpor));
    const tamePct = Math.round(focused.tameProgress);
    const tePct = Math.round(focused.tameEffectiveness);
    const hungerReady = focused.hungerProgress >= 0.95;
    const bolaSec = focused.bolaTimer > 0 ? Math.ceil(focused.bolaTimer) : 0;
    const bleedSec = focused.bleedTimer > 0 ? Math.ceil(focused.bleedTimer) : 0;
    const isKo = focused.aiState === "unconscious";
    const isPassiveReady = !focused.tamed && !isKo && focused.passiveTameable;
    const spec = DINO_SPECIES_SPECS[focused.species];
    const isHostile =
      !focused.tamed &&
      !isKo &&
      (focused.isBoss ||
        spec.temperament === "aggressive" ||
        focused.aiState === "chase" ||
        focused.aiState === "attack");

    if (
      this.lastScanVisible &&
      focused.id === this.lastScanId &&
      focused.level === this.lastScanLevel &&
      focused.aiState === this.lastScanAiState &&
      focused.tamed === this.lastScanTamed &&
      isHostile === this.lastScanHostile &&
      focused.isBoss === this.lastScanBoss &&
      focused.stance === this.lastScanStance &&
      bolaSec === this.lastScanBolaSec &&
      bleedSec === this.lastScanBleedSec &&
      isPassiveReady === this.lastScanPassive &&
      focused.plateMode === this.lastScanPlateMode &&
      hpInt === this.lastScanHpInt &&
      maxHpInt === this.lastScanMaxHpInt &&
      torporInt === this.lastScanTorporInt &&
      maxTorporInt === this.lastScanMaxTorporInt &&
      tamePct === this.lastScanTamePct &&
      tePct === this.lastScanTePct &&
      hungerReady === this.lastScanHungerReady
    ) {
      return;
    }

    const identityChanged = !this.lastScanVisible || focused.id !== this.lastScanId;
    const stateChanged =
      identityChanged ||
      focused.aiState !== this.lastScanAiState ||
      focused.tamed !== this.lastScanTamed ||
      isHostile !== this.lastScanHostile ||
      focused.isBoss !== this.lastScanBoss;
    const hpChanged =
      identityChanged || hpInt !== this.lastScanHpInt || maxHpInt !== this.lastScanMaxHpInt;
    const torporChanged =
      identityChanged ||
      torporInt !== this.lastScanTorporInt ||
      maxTorporInt !== this.lastScanMaxTorporInt;
    const tameChanged =
      identityChanged ||
      tamePct !== this.lastScanTamePct ||
      tePct !== this.lastScanTePct ||
      hungerReady !== this.lastScanHungerReady;

    if (!this.lastScanVisible) {
      this.lastScanVisible = true;
      this.dinoScanEl?.classList.add("visible");
    }

    if (stateChanged) {
      if (this.dinoScanEl) {
        this.dinoScanEl.classList.toggle("unconscious", isKo);
        this.dinoScanEl.classList.toggle("tamed", focused.tamed);
        this.dinoScanEl.classList.toggle("hostile", isHostile);
        this.dinoScanEl.classList.toggle("boss", focused.isBoss);
      }
      if (this.scanTagEl) {
        const tagText = focused.tamed
          ? "TAMED"
          : isKo
            ? "UNCONSCIOUS"
            : focused.isBoss
              ? "ALPHA BOSS"
              : isHostile
                ? "HOSTILE"
                : "WILD";
        this.scanTagEl.textContent = tagText;
        this.scanTagEl.className = focused.tamed
          ? "primal-scan-tag tamed"
          : isKo
            ? "primal-scan-tag unconscious"
            : isHostile
              ? "primal-scan-tag hostile"
              : "primal-scan-tag";
      }
    }

    if (identityChanged || focused.level !== this.lastScanLevel) {
      if (this.scanNameEl) {
        this.scanNameEl.textContent = `${focused.name} · Lv ${String(focused.level)}`;
      }
    }
    if ((identityChanged || focused.plateMode !== this.lastScanPlateMode) && this.scanDietEl) {
      const baseDiet = focused.diet === "herbivore" ? "HERBIVORE" : "CARNIVORE";
      const extraTrait =
        focused.species === "stego"
          ? ` · ${focused.plateMode.toUpperCase()} PLATES`
          : focused.aquatic
            ? " · AQUATIC"
            : spec.flying
              ? " · FLYER"
              : "";
      this.scanDietEl.textContent = `${baseDiet}${extraTrait}`;
    }

    if (stateChanged || focused.stance !== this.lastScanStance) {
      if (this.scanStanceChipEl) {
        if (focused.tamed) {
          this.scanStanceChipEl.classList.add("visible");
          this.scanStanceChipEl.textContent = focused.stance.toUpperCase();
        } else {
          this.scanStanceChipEl.classList.remove("visible");
        }
      }
    }

    if (identityChanged || bolaSec !== this.lastScanBolaSec) {
      if (this.scanBolaChipEl) {
        if (bolaSec > 0) {
          this.scanBolaChipEl.classList.add("visible");
          this.scanBolaChipEl.textContent = `SNARED ${String(bolaSec)}s`;
        } else {
          this.scanBolaChipEl.classList.remove("visible");
        }
      }
    }

    if (identityChanged || bleedSec !== this.lastScanBleedSec) {
      if (this.scanBleedChipEl) {
        if (bleedSec > 0) {
          this.scanBleedChipEl.classList.add("visible");
          this.scanBleedChipEl.textContent = `BLEED ${String(bleedSec)}s`;
        } else {
          this.scanBleedChipEl.classList.remove("visible");
        }
      }
    }

    if (identityChanged || isPassiveReady !== this.lastScanPassive) {
      this.scanPassiveChipEl?.classList.toggle("visible", isPassiveReady);
    }

    if (hpChanged) {
      if (this.scanHpTextEl) {
        this.scanHpTextEl.textContent = `${String(hpInt)} / ${String(maxHpInt)}`;
      }
      if (this.scanHpFillEl) {
        this.scanHpFillEl.style.transform = `scaleX(${String(clamp01Finite(focused.hp / maxHpInt))})`;
      }
    }

    const showTorpor = !focused.tamed;
    if (showTorpor !== this.lastScanShowTorpor) {
      this.lastScanShowTorpor = showTorpor;
      this.scanTorporRowEl?.classList.toggle("hidden", !showTorpor);
    }
    if (showTorpor && (torporChanged || stateChanged)) {
      if (this.scanTorporTextEl) {
        this.scanTorporTextEl.textContent = `${String(torporInt)} / ${String(maxTorporInt)}`;
      }
      if (this.scanTorporFillEl) {
        this.scanTorporFillEl.style.transform = `scaleX(${String(clamp01Finite(focused.torpor / maxTorporInt))})`;
      }
    }

    const showTame = !focused.tamed && (isKo || tamePct > 0);
    if (showTame !== this.lastScanShowTame) {
      this.lastScanShowTame = showTame;
      this.scanTameRowEl?.classList.toggle("hidden", !showTame);
    }
    if (showTame && (tameChanged || stateChanged)) {
      if (this.scanTameTextEl) {
        this.scanTameTextEl.textContent = `${String(tamePct)}% · ${String(tePct)}% TE${hungerReady ? " · HUNGRY" : ""}`;
      }
      if (this.scanTameFillEl) {
        this.scanTameFillEl.style.transform = `scaleX(${String(clamp01Finite(focused.tameProgress / 100))})`;
      }
    }

    this.lastScanId = focused.id;
    this.lastScanLevel = focused.level;
    this.lastScanAiState = focused.aiState;
    this.lastScanTamed = focused.tamed;
    this.lastScanHostile = isHostile;
    this.lastScanBoss = focused.isBoss;
    this.lastScanStance = focused.stance;
    this.lastScanBolaSec = bolaSec;
    this.lastScanBleedSec = bleedSec;
    this.lastScanPassive = isPassiveReady;
    this.lastScanPlateMode = focused.plateMode;
    this.lastScanHpInt = hpInt;
    this.lastScanMaxHpInt = maxHpInt;
    this.lastScanTorporInt = torporInt;
    this.lastScanMaxTorporInt = maxTorporInt;
    this.lastScanTamePct = tamePct;
    this.lastScanTePct = tePct;
    this.lastScanHungerReady = hungerReady;
  }

  private updateMountVitals(snapshot: PrimalSnapshot, useXbox: boolean): void {
    const mountId = snapshot.player.mountedDinoId;
    let mount: DinoSnapshot | null = null;
    if (mountId !== null) {
      const dinos = snapshot.dinos;
      for (let i = 0; i < dinos.length; i += 1) {
        const d = dinos[i];
        if (d && d.id === mountId) {
          mount = d;
          break;
        }
      }
    }

    if (!mount) {
      if (this.lastMountVisible) {
        this.lastMountVisible = false;
        this.lastMountId = null;
        this.lastMountLevel = -1;
        this.lastMountHpInt = -1;
        this.lastMountMaxHpInt = -1;
        this.lastMountStamInt = -1;
        this.lastMountMaxStamInt = -1;
        this.lastMountModeLabel = "";
        this.lastMountHintsSpecies = null;
        this.lastMountHintsXbox = null;
        this.mountCardEl?.classList.remove("visible");
      }
      return;
    }

    const hpInt = Math.ceil(mount.hp);
    const maxHpInt = Math.max(1, Math.round(mount.maxHp));
    const stamInt = Math.round(mount.stamina);
    const maxStamInt = Math.max(1, Math.round(mount.maxStamina));
    const modeLabel =
      mount.species === "pteranodon"
        ? mount.flying
          ? "AIRBORNE FLIGHT · BARREL ROLL READY"
          : "PERCHED · JUMP TO TAKE OFF"
        : mount.species === "stego"
          ? `PLATE MODE: ${mount.plateMode.toUpperCase()}`
          : "";

    const becameVisible = !this.lastMountVisible;
    if (becameVisible) {
      this.lastMountVisible = true;
      this.mountCardEl?.classList.add("visible");
    }

    const mountChanged = becameVisible || mount.id !== this.lastMountId;
    if (mountChanged || mount.level !== this.lastMountLevel) {
      this.lastMountId = mount.id;
      this.lastMountLevel = mount.level;
      if (this.mountNameEl) {
        this.mountNameEl.textContent = `${mount.name} Lv ${String(mount.level)}`;
      }
    }

    if (mountChanged || modeLabel !== this.lastMountModeLabel) {
      this.lastMountModeLabel = modeLabel;
      if (this.mountModeBadgeEl) {
        if (modeLabel) {
          this.mountModeBadgeEl.classList.add("visible");
          this.mountModeBadgeEl.textContent = modeLabel;
        } else {
          this.mountModeBadgeEl.classList.remove("visible");
        }
      }
    }

    if (mountChanged || hpInt !== this.lastMountHpInt || maxHpInt !== this.lastMountMaxHpInt) {
      this.lastMountHpInt = hpInt;
      this.lastMountMaxHpInt = maxHpInt;
      if (this.mountHpTextEl) {
        this.mountHpTextEl.textContent = `${String(hpInt)} / ${String(maxHpInt)}`;
      }
      if (this.mountHpFillEl) {
        this.mountHpFillEl.style.transform = `scaleX(${String(clamp01Finite(mount.hp / maxHpInt))})`;
      }
    }

    if (
      mountChanged ||
      stamInt !== this.lastMountStamInt ||
      maxStamInt !== this.lastMountMaxStamInt
    ) {
      this.lastMountStamInt = stamInt;
      this.lastMountMaxStamInt = maxStamInt;
      if (this.mountStamTextEl) {
        this.mountStamTextEl.textContent = `${String(stamInt)} / ${String(maxStamInt)}`;
      }
      if (this.mountStamFillEl) {
        this.mountStamFillEl.style.transform = `scaleX(${String(clamp01Finite(mount.stamina / maxStamInt))})`;
      }
    }

    if (mount.species !== this.lastMountHintsSpecies || useXbox !== this.lastMountHintsXbox) {
      this.lastMountHintsSpecies = mount.species;
      this.lastMountHintsXbox = useXbox;
      if (this.mountHintsEl) {
        const doc = this.mountHintsEl.ownerDocument;
        const spec = DINO_SPECIES_SPECS[mount.species];
        this.mountHintsEl.textContent = "";
        if (spec.specialLabel) {
          appendControlHint(
            doc,
            this.mountHintsEl,
            { xbox: [{ glyph: "LT" }], keys: ["RMB"], label: spec.specialLabel },
            useXbox,
            18,
          );
        }
        appendControlHint(doc, this.mountHintsEl, STRIP_DISMOUNT, useXbox, 18);
      }
    }
  }

  private setVitalCell(
    key: VitalKey,
    ratio: number,
    label: string,
    isLow: boolean,
    extraClass?: "level-ready" | "warn-weight" | "oxygen-low",
  ): void {
    const ref = this.vitalCells.get(key);
    if (!ref) return;
    ref.fill.style.transform = `scaleY(${String(clamp01Finite(ratio))})`;
    ref.num.textContent = label;
    ref.cell.classList.toggle("low", isLow);
    ref.cell.classList.toggle("level-ready", extraClass === "level-ready");
    ref.cell.classList.toggle("warn-weight", extraClass === "warn-weight");
    ref.cell.classList.toggle("oxygen-low", extraClass === "oxygen-low");
    ref.num.classList.toggle("level-ready", extraClass === "level-ready");
    ref.num.classList.toggle("warn", isLow);
  }

  private updateVitals(snapshot: PrimalSnapshot): void {
    const p = snapshot.player;
    const hp = Math.ceil(p.hp);
    const maxHp = Math.max(1, p.maxHp);
    const stam = Math.round(p.stamina);
    const maxStam = Math.max(1, p.maxStamina);
    const food = Math.round(p.food);
    const maxFood = Math.max(1, p.maxFood);
    const water = Math.round(p.water);
    const maxWater = Math.max(1, p.maxWater);
    const oxygen = Math.round(p.oxygen);
    const maxOxygen = Math.max(1, Math.round(p.maxOxygen));
    const showOxygen = p.inWater || p.underwater || p.oxygen < p.maxOxygen - 0.5;
    const weight = Math.round(p.weight);
    const maxWeight = Math.max(1, Math.round(p.maxWeight));
    const xpPct = Math.round(clamp01Finite(p.xp / Math.max(1, p.xpToNext)) * 100);
    const venom = p.venomTimer > 0;
    const xpBoostOn = p.xpBoostTimer > 0;

    // Conditional Player Torpor Alert Meter
    const showTorpor = p.torpor > 0.25 || p.isUnconscious;
    const torporInt = Math.round(p.torpor);
    const maxTorporInt = Math.max(1, Math.round(p.maxTorpor));
    if (showTorpor !== this.lastPlayerTorporVisible) {
      this.lastPlayerTorporVisible = showTorpor;
      this.playerTorporEl?.classList.toggle("visible", showTorpor);
    }
    if (
      showTorpor &&
      (torporInt !== this.lastPlayerTorporInt ||
        maxTorporInt !== this.lastPlayerTorporMax ||
        p.isUnconscious !== this.lastPlayerUnconscious)
    ) {
      this.lastPlayerTorporInt = torporInt;
      this.lastPlayerTorporMax = maxTorporInt;
      this.lastPlayerUnconscious = p.isUnconscious;
      this.playerTorporEl?.classList.toggle("unconscious", p.isUnconscious);
      if (this.playerTorporLabelEl) {
        this.playerTorporLabelEl.textContent = p.isUnconscious ? "UNCONSCIOUS!" : "TORPOR";
      }
      if (this.playerTorporValEl) {
        this.playerTorporValEl.textContent = `${String(torporInt)} / ${String(maxTorporInt)}`;
      }
      if (this.playerTorporFillEl) {
        this.playerTorporFillEl.style.transform = `scaleX(${String(clamp01Finite(p.torpor / maxTorporInt))})`;
      }
    }

    if (
      xpPct !== this.lastVitalXpPct ||
      p.level !== this.lastVitalLevel ||
      p.statPoints !== this.lastVitalStatPoints
    ) {
      this.lastVitalXpPct = xpPct;
      this.lastVitalLevel = p.level;
      this.lastVitalStatPoints = p.statPoints;
      const hasPts = p.statPoints > 0;
      this.setVitalCell(
        "xp",
        hasPts ? 1 : xpPct / 100,
        hasPts ? `LV ${String(p.level)} +${String(p.statPoints)}` : `LV ${String(p.level)}`,
        false,
        hasPts ? "level-ready" : undefined,
      );
    }

    if (
      weight !== this.lastVitalWeight ||
      maxWeight !== this.lastVitalMaxWeight ||
      p.isEncumbered !== this.lastVitalEncumbered
    ) {
      this.lastVitalWeight = weight;
      this.lastVitalMaxWeight = maxWeight;
      this.lastVitalEncumbered = p.isEncumbered;
      const ratio = weight / maxWeight;
      this.setVitalCell(
        "weight",
        ratio,
        `${String(weight)}/${String(maxWeight)}`,
        p.isEncumbered || ratio >= 0.85,
        !p.isEncumbered && ratio >= 0.7 ? "warn-weight" : undefined,
      );
    }

    // Conditional Oxygen vital icon
    if (showOxygen !== this.lastVitalOxygenVisible) {
      this.lastVitalOxygenVisible = showOxygen;
      this.vitalCells.get("oxygen")?.row.classList.toggle("visible", showOxygen);
    }
    if (showOxygen && (oxygen !== this.lastVitalOxygen || maxOxygen !== this.lastVitalMaxOxygen)) {
      this.lastVitalOxygen = oxygen;
      this.lastVitalMaxOxygen = maxOxygen;
      const o2Ratio = p.oxygen / maxOxygen;
      const o2Low = o2Ratio < 0.25;
      this.setVitalCell(
        "oxygen",
        o2Ratio,
        `${String(oxygen)} O₂`,
        o2Low,
        o2Low ? "oxygen-low" : undefined,
      );
    }

    if (water !== this.lastVitalWater || maxWater !== this.lastVitalMaxWater) {
      this.lastVitalWater = water;
      this.lastVitalMaxWater = maxWater;
      this.setVitalCell("water", p.water / maxWater, `${String(water)}%`, water <= 22);
    }
    if (food !== this.lastVitalFood || maxFood !== this.lastVitalMaxFood) {
      this.lastVitalFood = food;
      this.lastVitalMaxFood = maxFood;
      this.setVitalCell("food", p.food / maxFood, `${String(food)}%`, food <= 22);
    }
    if (stam !== this.lastVitalStam || maxStam !== this.lastVitalMaxStam) {
      this.lastVitalStam = stam;
      this.lastVitalMaxStam = maxStam;
      this.setVitalCell("stamina", p.stamina / maxStam, `${String(stam)}%`, stam <= 18);
    }
    if (
      hp !== this.lastVitalHp ||
      maxHp !== this.lastVitalMaxHp ||
      p.isInjured !== this.lastVitalInjured
    ) {
      this.lastVitalHp = hp;
      this.lastVitalMaxHp = maxHp;
      this.lastVitalInjured = p.isInjured;
      this.setVitalCell("health", p.hp / maxHp, `${String(hp)} HP`, hp <= 30 || p.isInjured);
    }

    // Bottom-left status badges (10 dirty-checked badges)
    if (p.isCold !== this.lastStatusCold) {
      this.lastStatusCold = p.isCold;
      this.statusBadges.get("cold")?.classList.toggle("visible", p.isCold);
    }
    if (p.isHot !== this.lastStatusHot) {
      this.lastStatusHot = p.isHot;
      this.statusBadges.get("hot")?.classList.toggle("visible", p.isHot);
    }
    if (p.isInjured !== this.lastStatusInjured) {
      this.lastStatusInjured = p.isInjured;
      this.statusBadges.get("injured")?.classList.toggle("visible", p.isInjured);
    }
    if (p.isEncumbered !== this.lastStatusEncumbered) {
      this.lastStatusEncumbered = p.isEncumbered;
      this.statusBadges.get("encumbered")?.classList.toggle("visible", p.isEncumbered);
    }
    if (p.nearFire !== this.lastStatusFire) {
      this.lastStatusFire = p.nearFire;
      this.statusBadges.get("fire")?.classList.toggle("visible", p.nearFire);
    }
    if (p.sheltered !== this.lastStatusSheltered) {
      this.lastStatusSheltered = p.sheltered;
      this.statusBadges.get("shelter")?.classList.toggle("visible", p.sheltered);
    }
    if (p.hasHomeShelter !== this.lastStatusHome) {
      this.lastStatusHome = p.hasHomeShelter;
      this.statusBadges.get("home")?.classList.toggle("visible", p.hasHomeShelter);
    }
    if (xpBoostOn !== this.lastStatusXpBoost) {
      this.lastStatusXpBoost = xpBoostOn;
      this.statusBadges.get("xp-boost")?.classList.toggle("visible", xpBoostOn);
    }
    if (p.crouching !== this.lastStatusCrouch) {
      this.lastStatusCrouch = p.crouching;
      this.statusBadges.get("crouch")?.classList.toggle("visible", p.crouching);
    }
    if (venom !== this.lastStatusVenom) {
      this.lastStatusVenom = venom;
      this.statusBadges.get("venom")?.classList.toggle("visible", venom);
    }
  }

  private updateHotbar(snapshot: PrimalSnapshot): void {
    const selected = snapshot.player.selectedSlot;

    for (let i = 0; i < this.hotbarSlots.length; i += 1) {
      const ref = this.hotbarSlots[i];
      const slot: HotbarSlotSnapshot | undefined = snapshot.hotbar[i];
      if (!ref || !slot) continue;

      const active = i === selected;
      if (active !== ref.lastActive) {
        ref.lastActive = active;
        ref.btn.dataset["active"] = active ? "true" : "false";
        ref.btn.classList.toggle("active", active);
      }
      if (slot.unlocked !== ref.lastUnlocked) {
        ref.lastUnlocked = slot.unlocked;
        ref.btn.classList.toggle("locked", !slot.unlocked);
      }
      if (slot.label !== ref.lastLabel) {
        ref.lastLabel = slot.label;
        ref.label.textContent = slot.label;
      }
      if (slot.count !== ref.lastCount) {
        ref.lastCount = slot.count;
        ref.count.textContent = slot.count !== null ? String(slot.count) : "";
      }
      if (ref.lastToolId !== slot.itemId) {
        ref.lastToolId = slot.itemId;
        const doc = ref.iconWrap.ownerDocument;
        ref.iconWrap.textContent = "";
        ref.iconWrap.appendChild(
          buildIconSvg(doc, TOOL_ICON_PATHS[slot.itemId], TOOL_ICON_COLORS[slot.itemId], 22),
        );
      }

      // 3px Bottom Durability / Torch Fuel Strip
      const durRatio = slot.unlocked
        ? slot.durability !== null
          ? clamp01Finite(slot.durability)
          : 1
        : 0;
      const durPct = Math.round(durRatio * 100);
      const durCls =
        slot.itemId === "torch" && slot.durability !== null
          ? durRatio <= 0.25
            ? "primal-slot-bar-fill low"
            : "primal-slot-bar-fill fuel"
          : durRatio <= 0.25
            ? "primal-slot-bar-fill low"
            : durRatio <= 0.55
              ? "primal-slot-bar-fill mid"
              : "primal-slot-bar-fill ok";
      if (durPct !== ref.lastDurabilityPct) {
        ref.lastDurabilityPct = durPct;
        ref.durabilityFill.style.transform = `scaleX(${String(durPct / 100)})`;
      }
      if (durCls !== ref.lastDurabilityClass) {
        ref.lastDurabilityClass = durCls;
        ref.durabilityFill.className = durCls;
      }
    }
  }

  private updateAdsBrackets(aimDrawProgress: number): void {
    const drawBucket = Math.round(clamp01Finite(aimDrawProgress) * 20);
    if (drawBucket === this.lastAdsDrawBucket) {
      return;
    }
    this.lastAdsDrawBucket = drawBucket;
    const visible = drawBucket > 0;
    this.adsBracketsEl?.classList.toggle("visible", visible);
    if (!visible) {
      return;
    }
    const spreadPx = Math.round(24 - (drawBucket / 20) * 14);
    if (this.adsLeftBracketEl) {
      this.adsLeftBracketEl.style.transform = `translateX(-${String(spreadPx)}px)`;
    }
    if (this.adsRightBracketEl) {
      this.adsRightBracketEl.style.transform = `translateX(${String(spreadPx)}px)`;
    }
  }

  private updateHitFeedback(dtSeconds: number): void {
    const dt = Number.isFinite(dtSeconds) && dtSeconds > 0 ? Math.min(0.1, dtSeconds) : 0;
    if (this.hitmarkerRemaining > 0) {
      this.hitmarkerRemaining = Math.max(0, this.hitmarkerRemaining - dt);
      if (this.hitmarkerRemaining <= 0) {
        this.hitmarkerEl?.classList.remove("visible");
      }
    }

    for (let i = 0; i < this.damageNumberPool.length; i += 1) {
      const slot = this.damageNumberPool[i];
      if (!slot || !slot.active) continue;
      slot.remaining -= dt;
      if (slot.remaining <= 0) {
        slot.active = false;
        slot.remaining = 0;
        slot.el.className = "primal-dmg-num";
        continue;
      }
      const progress = 1 - slot.remaining / DAMAGE_NUMBER_DURATION_SEC;
      const y = Math.round(slot.startY - progress * 48);
      const alpha =
        Math.round(clamp01Finite(slot.remaining / (DAMAGE_NUMBER_DURATION_SEC * 0.45)) * 10) / 10;
      slot.el.style.transform = `translate(calc(${String(Math.round(slot.startX))}px - 50%), ${String(y)}px)`;
      slot.el.style.opacity = String(alpha);
    }
  }

  private updateHotbarHints(snapshot: PrimalSnapshot, useXbox: boolean): void {
    const state = getHintStripState(snapshot);
    if (state === this.lastHintStripState && useXbox === this.lastHintStripXbox) {
      return;
    }
    this.lastHintStripState = state;
    this.lastHintStripXbox = useXbox;
    if (this.hotbarHintsEl) {
      this.hotbarHintsEl.dataset["hintState"] = state;
      renderControlHints(this.hotbarHintsEl, HINT_STRIPS[state], useXbox, 18);
    }
  }

  private updatePromptAndCrosshair(snapshot: PrimalSnapshot, useXbox: boolean): void {
    const prompt = snapshot.prompt;
    const hasPrompt = prompt.kind !== "none";
    const activeTarget = hasPrompt || snapshot.focusedDinoId !== null;
    const invalidPlacement = prompt.kind === "placement" && !snapshot.player.placementValid;
    const nextSecondary = prompt.secondaryLabel ?? null;

    if (activeTarget !== this.lastPromptActiveTarget) {
      this.lastPromptActiveTarget = activeTarget;
      this.crosshairEl?.classList.toggle("active", activeTarget);
    }

    if (
      prompt.kind === this.lastPromptKind &&
      prompt.title === this.lastPromptTitle &&
      prompt.primaryLabel === this.lastPromptPrimary &&
      nextSecondary === this.lastPromptSecondary &&
      invalidPlacement === this.lastPromptInvalid &&
      useXbox === this.lastPromptXbox &&
      samePromptHints(prompt.hints, this.lastPromptHints)
    ) {
      this.syncPromptHoldFill(prompt.holdProgress ?? 0);
      return;
    }

    this.lastPromptKind = prompt.kind;
    this.lastPromptTitle = prompt.title;
    this.lastPromptPrimary = prompt.primaryLabel;
    this.lastPromptSecondary = nextSecondary;
    this.lastPromptInvalid = invalidPlacement;
    this.lastPromptXbox = useXbox;
    this.lastPromptHints = prompt.hints;
    this.promptHoldFillEl = null;
    this.lastPromptHoldStep = 0;

    if (!this.promptEl || !this.promptTitleEl || !this.promptPrimaryEl || !this.promptSecondaryEl) {
      return;
    }

    if (!hasPrompt) {
      this.promptEl.classList.remove("visible", "invalid");
      return;
    }

    this.promptEl.classList.add("visible");
    this.promptEl.classList.toggle("invalid", invalidPlacement);
    this.promptTitleEl.textContent = prompt.title;

    const hints = resolvePromptHints(prompt);
    this.promptPrimaryEl.textContent = "";
    this.promptSecondaryEl.textContent = "";
    this.promptSecondaryEl.classList.toggle("hidden", hints.length < 2);
    for (let i = 0; i < hints.length; i += 1) {
      const hint = hints[i];
      if (hint) {
        this.appendPromptHint(
          i === 0 ? this.promptPrimaryEl : this.promptSecondaryEl,
          hint,
          useXbox,
        );
      }
    }
    this.syncPromptHoldFill(prompt.holdProgress ?? 0);
  }

  private appendPromptHint(line: HTMLDivElement, hint: PromptHint, useXbox: boolean): void {
    const doc = line.ownerDocument;
    const pair = appendControlHint(
      doc,
      line,
      { ...PROMPT_CONTROLS[hint.action], label: hint.label },
      useXbox,
      20,
    );
    if (!pair) return;
    pair.dataset["promptAction"] = hint.action;
    if (hint.action === "demolish-hold") {
      pair.classList.add("hold");
      const fill = doc.createElement("span");
      fill.className = "primal-hold-fill";
      fill.dataset["promptField"] = "hold-fill";
      pair.appendChild(fill);
      this.promptHoldFillEl = fill;
    }
  }

  private syncPromptHoldFill(progress: number): void {
    const step = Math.round(clamp01Finite(progress) * PROMPT_HOLD_STEPS);
    if (step === this.lastPromptHoldStep || !this.promptHoldFillEl) {
      return;
    }
    this.lastPromptHoldStep = step;
    this.promptHoldFillEl.style.transform = `scaleX(${String(step / PROMPT_HOLD_STEPS)})`;
  }

  private renderTitleHints(useXbox: boolean): void {
    if (!this.titleHintsEl) return;
    const hints = this.confirmArmed === "new-run" ? TITLE_ARMED_HINTS : TITLE_HINTS;
    renderControlHints(this.titleHintsEl, hints, useXbox, 20);
  }

  private updateTitleOverlay(snapshot: PrimalSnapshot, menuFocusIndex: number): void {
    const sig = `${snapshot.hasSavedRun ? "1" : "0"}:${String(menuFocusIndex)}`;
    if (sig === this.lastTitleSig) {
      return;
    }
    this.lastTitleSig = sig;

    if (this.titleContinueBtn) {
      this.titleContinueBtn.classList.toggle("primal-title-btn-hidden", !snapshot.hasSavedRun);
    }

    const visibleBtns: HTMLButtonElement[] = [];
    if (this.titleStartBtn) visibleBtns.push(this.titleStartBtn);
    if (snapshot.hasSavedRun && this.titleContinueBtn) visibleBtns.push(this.titleContinueBtn);
    if (this.titleLauncherBtn) visibleBtns.push(this.titleLauncherBtn);

    const safeFocus =
      visibleBtns.length > 0
        ? ((menuFocusIndex % visibleBtns.length) + visibleBtns.length) % visibleBtns.length
        : 0;
    for (let i = 0; i < visibleBtns.length; i += 1) {
      visibleBtns[i]?.classList.toggle("selected", i === safeFocus);
    }
  }

  private updateCodexOverlay(snapshot: PrimalSnapshot, inputMode: InputMode): void {
    const useXbox = inputMode === "xbox";
    let resSig = "";
    for (const id of ALL_RESOURCE_IDS) {
      resSig += `${String(snapshot.resources[id])},`;
    }
    const tamedDinos = snapshot.dinos.filter((d) => d.tamed && d.aiState !== "dead");
    const dinoSig = tamedDinos
      .map(
        (d) =>
          `${d.id}:${String(Math.ceil(d.hp))}:${d.saddled ? "s" : ""}:${d.whistleOrder}:${d.stance}:${String(d.statPoints)}:${d.plateMode}`,
      )
      .join("|");
    const ms = snapshot.milestones;
    const p = snapshot.player;
    const statSig = `${String(p.statPoints)}:${String(p.statLevels.health)},${String(p.statLevels.stamina)},${String(p.statLevels.oxygen)},${String(p.statLevels.weight)},${String(p.statLevels.melee)}:${String(Math.round(p.weight))}/${String(Math.round(p.maxWeight))}:${p.isEncumbered ? "1" : "0"}${p.isOverweight ? "1" : "0"}`;
    const ownedSig = `${p.hasPick ? "1" : "0"}${p.hasMetalPick ? "1" : "0"}${p.hasHatchet ? "1" : "0"}${p.hasMetalHatchet ? "1" : "0"}${p.hasPike ? "1" : "0"}${p.hasTorch ? "1" : "0"}${p.hasClub ? "1" : "0"}${p.hasSlingshot ? "1" : "0"}${p.hasTranqBow ? "1" : "0"}${p.hasCrossbow ? "1" : "0"}${p.hasHideArmor ? "1" : "0"}${p.hasFlakArmor ? "1" : "0"}${p.hasParasaurSaddle ? "1" : "0"}${p.hasApexSaddle ? "1" : "0"}${p.hasWaterskin ? "1" : "0"}`;
    const stationSig = `${hasNearbyStation(snapshot, "campfire") ? "1" : "0"}${hasNearbyStation(snapshot, "mortar-pestle") ? "1" : "0"}${hasNearbyStation(snapshot, "refining-forge") ? "1" : "0"}${hasNearbyStation(snapshot, "smithy") ? "1" : "0"}`;
    const rawSpoilSec =
      snapshot.resources.rawMeat > 0 && p.rawMeatSpoilTimer > 0
        ? Math.ceil(p.rawMeatSpoilTimer)
        : 0;
    const cookedSpoilSec =
      snapshot.resources.cookedMeat > 0 && p.cookedMeatSpoilTimer > 0
        ? Math.ceil(p.cookedMeatSpoilTimer)
        : 0;
    const activeSlot = snapshot.hotbar[p.selectedSlot];
    const durSig =
      activeSlot?.durability !== null && activeSlot
        ? String(Math.round(activeSlot.durability * 100))
        : "n";
    const ac = snapshot.activeContainer;
    const containerSig = ac
      ? `${ac.id}:${ac.lit ? "1" : "0"}:${String(Math.ceil(ac.fuelSeconds))}:${String(Math.round(ac.processProgress * 20))}:${String(Math.round(ac.weight))}:${ALL_RESOURCE_IDS.map((id) => String(ac.inventory[id] ?? 0)).join(",")}:${this.containerFocus.column}:${String(this.containerFocus.index)}`
      : "none";
    if (this.lastCodexTab !== null && snapshot.codexTab !== this.lastCodexTab) {
      this.armedUnclaimDinoId = null;
    }

    const armedSig = this.armedUnclaimDinoId ?? "";
    const mapSig =
      snapshot.codexTab === "island"
        ? `:${String(Math.round(p.x))},${String(Math.round(p.z))},${String(Math.round((p.yaw * 36) / Math.PI))}:${String(snapshot.structures.length)}:${snapshot.beacons.map((b) => (b.looted ? "0" : b.tier[0])).join("")}:${snapshot.boss.active ? "a" : snapshot.boss.defeated ? "d" : "i"}:${snapshot.deathBeacon.active ? "1" : "0"}:${snapshot.artifactCave.artifactReady ? "1" : "0"}:${snapshot.fieldJournals.map((n) => (n.discovered ? "1" : "0")).join("")}`
        : "";
    const sig = `${inputMode}:${snapshot.codexTab}:${String(snapshot.codexSelection)}:${p.placementTier}:${String(p.level)}:${String(p.xp)}/${String(p.xpToNext)}:${String(p.blueprintPoints)}:${statSig}:${stationSig}:${String(rawSpoilSec)}:${String(cookedSpoilSec)}:${ownedSig}:${durSig}:${snapshot.unlockedBlueprints.join(",")}:${resSig}:${dinoSig}:${ms.survivedBuilt ? "1" : "0"}:${ms.masteredBeasts ? "1" : "0"}:${String(ms.artifactsCollected)}:${containerSig}:${armedSig}${mapSig}`;
    if (sig === this.lastCodexSig) {
      return;
    }
    this.lastCodexSig = sig;

    if (this.codexFooterEl) {
      renderControlHints(
        this.codexFooterEl,
        getCodexControlHints(snapshot, this.containerFocus, this.armedUnclaimDinoId),
        useXbox,
        19,
      );
    }
    if (this.codexLevelEl) {
      this.codexLevelEl.textContent = `SURVIVOR LV ${String(p.level)} · XP ${String(p.xp)}/${String(p.xpToNext)}`;
    }
    if (this.codexWeightEl) {
      this.codexWeightEl.textContent = `WT ${String(Math.round(p.weight))}/${String(Math.round(p.maxWeight))}`;
    }
    if (this.codexBpEl) {
      this.codexBpEl.textContent = `${String(p.blueprintPoints)} BP`;
    }
    if (this.codexStatPtsEl) {
      if (p.statPoints > 0) {
        this.codexStatPtsEl.style.display = "inline-block";
        this.codexStatPtsEl.textContent = `+${String(p.statPoints)} STAT PT${p.statPoints === 1 ? "" : "S"}`;
      } else {
        this.codexStatPtsEl.style.display = "none";
      }
    }

    const showContainerTab = ac !== null || snapshot.codexTab === "container";
    for (const [tabId, btn] of this.codexTabBtns) {
      btn.classList.toggle("active", tabId === snapshot.codexTab);
      if (tabId === "container") {
        btn.classList.toggle("hidden", !showContainerTab);
        btn.textContent = ac ? ac.title.toUpperCase() : "CONTAINER";
      }
    }

    if (this.codexStatBarEl) {
      renderStatAllocBar(
        this.codexStatBarEl,
        this.codexStatBtns,
        snapshot,
        useXbox,
        this.codexStatFocusIndex,
        (idx) => {
          this.setCodexStatFocus(idx);
        },
        this.actions,
      );
    }

    if (this.codexPouchEl) {
      const doc = this.codexPouchEl.ownerDocument;
      this.codexPouchEl.textContent = "";
      // The container view lists the same items in its left column.
      let carried = 0;
      for (const resId of ALL_RESOURCE_IDS) {
        const count = snapshot.resources[resId];
        if (count === 0 || snapshot.codexTab === "container") {
          continue;
        }
        carried += 1;
        const meta = RESOURCE_META[resId];
        const chip = doc.createElement("span");
        const spoilTimerSec =
          resId === "rawMeat" ? rawSpoilSec : resId === "cookedMeat" ? cookedSpoilSec : 0;
        chip.className =
          spoilTimerSec > 0 && spoilTimerSec < 30
            ? "primal-pouch-chip spoil-warn"
            : "primal-pouch-chip";
        const dot = doc.createElement("span");
        dot.className = "primal-pouch-dot";
        dot.style.backgroundColor = meta.color;
        const txt = doc.createElement("span");
        txt.textContent =
          spoilTimerSec > 0
            ? `${meta.label}: ${String(count)} (${formatSpoilCountdown(spoilTimerSec)})`
            : `${meta.label}: ${String(count)}`;
        chip.appendChild(dot);
        chip.appendChild(txt);
        this.codexPouchEl.appendChild(chip);
      }
      this.codexPouchEl.classList.toggle("hidden", carried === 0);
    }

    if (!this.codexBodyEl) {
      return;
    }
    this.lastCodexTab = snapshot.codexTab;
    this.renderCodexBody(this.codexBodyEl, snapshot, tamedDinos, useXbox);
  }

  /**
   * Rebuilds the tab body while keeping each column where the player left it, then brings the
   * focused element into view unless the mouse is what scrolled it away.
   */
  private renderCodexBody(
    body: HTMLDivElement,
    snapshot: PrimalSnapshot,
    tamedDinos: readonly DinoSnapshot[],
    useXbox: boolean,
  ): void {
    const tab = snapshot.codexTab;
    const viewKey = tab === "container" ? `container:${snapshot.activeContainer?.id ?? ""}` : tab;
    const selectionKey =
      tab === "container"
        ? `${this.containerFocus.column}:${String(this.containerFocus.index)}`
        : String(snapshot.codexSelection);
    const sameView = viewKey === this.lastCodexViewKey;
    if (!sameView || selectionKey !== this.lastCodexSelectionKey) {
      this.codexPointerScroll = false;
    }
    this.lastCodexViewKey = viewKey;
    this.lastCodexSelectionKey = selectionKey;
    const scrollTops = sameView ? this.codexView?.scrollers.map((el) => el.scrollTop) : undefined;

    body.textContent = "";
    if (!sameView) body.scrollTop = 0;
    const view = this.drawCodexTab(body, snapshot, tamedDinos);
    this.codexView = view;
    for (let i = 0; i < view.scrollers.length; i += 1) {
      const scroller = view.scrollers[i];
      if (!scroller) continue;
      scroller.scrollTop = scrollTops?.[i] ?? 0;
      if (scroller === view.cueTarget && scroller !== body) {
        scroller.addEventListener("scroll", () => {
          this.syncCodexScrollCue(scroller);
        });
      }
    }
    if (
      view.selected &&
      typeof view.selected.scrollIntoView === "function" &&
      (useXbox || !this.codexPointerScroll)
    ) {
      view.selected.scrollIntoView({ block: "nearest" });
    }
    this.syncCodexScrollCue(view.cueTarget);
  }

  private drawCodexTab(
    body: HTMLDivElement,
    snapshot: PrimalSnapshot,
    tamedDinos: readonly DinoSnapshot[],
  ): CodexTabView {
    switch (snapshot.codexTab) {
      case "craft":
        return renderCraftTab(
          body,
          snapshot,
          new Set<BlueprintId>(snapshot.unlockedBlueprints),
          this.actions,
        );
      case "blueprints":
        return renderBlueprintsTab(
          body,
          snapshot,
          new Set<BlueprintId>(snapshot.unlockedBlueprints),
          this.actions,
        );
      case "dinos":
        return renderDinosTab(body, snapshot, tamedDinos, this.actions, this.armedUnclaimDinoId);
      case "container":
        return renderContainerTab(
          body,
          snapshot,
          this.containerFocus,
          this.actions,
          this.armedUnclaimDinoId,
        );
      case "island":
        return renderIslandTab(body, snapshot, tamedDinos, computeDistanceMeters);
    }
  }

  private updatePauseOverlay(
    snapshot: PrimalSnapshot,
    useXbox: boolean,
    menuFocusIndex: number,
    audioMuted: boolean,
  ): void {
    const guideSig = `${useXbox ? "xbox" : "kbm"}:${String(snapshot.day)}:${snapshot.biome}:${String(snapshot.player.level)}`;
    if (guideSig !== this.lastPauseGuideSig) {
      this.lastPauseGuideSig = guideSig;
      if (this.pauseSubEl) {
        this.pauseSubEl.textContent = `DAY ${String(snapshot.day)} · ${BIOME_LABELS[snapshot.biome].toUpperCase()} · SURVIVOR LV ${String(snapshot.player.level)}`;
      }
      this.renderPauseGuide(useXbox);
    }

    if (audioMuted !== this.lastAudioMuted || useXbox !== this.lastAudioHintXbox) {
      this.lastAudioMuted = audioMuted;
      this.lastAudioHintXbox = useXbox;
      if (this.pauseAudioBtn) {
        const doc = this.pauseAudioBtn.ownerDocument;
        this.pauseAudioBtn.textContent = "";
        this.pauseAudioBtn.appendChild(
          buildIconSvg(
            doc,
            audioMuted ? AUDIO_MUTED_ICON_PATH : AUDIO_ON_ICON_PATH,
            audioMuted ? "#fca5a5" : "#8cefff",
            15,
          ),
        );
        appendControlHint(
          doc,
          this.pauseAudioBtn,
          {
            xbox: [{ glyph: "X" }],
            keys: ["R"],
            label: audioMuted ? "AUDIO: MUTED" : "AUDIO: ON",
          },
          useXbox,
          18,
        );
        this.pauseAudioBtn.classList.toggle("muted", audioMuted);
        this.pauseAudioBtn.dataset["audioMuted"] = audioMuted ? "true" : "false";
      }
    }

    const safeFocus =
      this.pauseButtons.length > 0
        ? ((menuFocusIndex % this.pauseButtons.length) + this.pauseButtons.length) %
          this.pauseButtons.length
        : 0;
    if (this.lastPauseFocus !== safeFocus) {
      this.lastPauseFocus = safeFocus;
      for (let i = 0; i < this.pauseButtons.length; i += 1) {
        this.pauseButtons[i]?.classList.toggle("selected", i === safeFocus);
      }
    }
  }

  private renderPauseGuide(useXbox: boolean): void {
    if (!this.pauseCtrlListEl || !this.pauseTipListEl) return;
    const doc = this.pauseCtrlListEl.ownerDocument;
    this.pauseCtrlListEl.dataset["inputMode"] = useXbox ? "xbox" : "keyboard-mouse";
    this.pauseCtrlListEl.textContent = "";
    this.pauseTipListEl.textContent = "";

    for (const row of PAUSE_CONTROL_ROWS) {
      const rowEl = doc.createElement("div");
      rowEl.className = "primal-ctrl-row";

      const actionEl = doc.createElement("span");
      actionEl.className = "primal-ctrl-action";
      actionEl.textContent = row.action;
      rowEl.appendChild(actionEl);

      const dotsEl = doc.createElement("span");
      dotsEl.className = "primal-ctrl-dots";
      rowEl.appendChild(dotsEl);

      const keysEl = doc.createElement("span");
      keysEl.className = "primal-ctrl-keys";
      if (useXbox) {
        appendInlineHintElements(doc, keysEl, row.xboxTokens, { sizePx: 18 });
      } else {
        for (let i = 0; i < row.keyboardKeys.length; i += 1) {
          if (i > 0) {
            const sep = doc.createElement("span");
            sep.textContent = "/";
            keysEl.appendChild(sep);
          }
          const key = row.keyboardKeys[i];
          if (key) keysEl.appendChild(createKeycap(doc, key));
        }
      }
      rowEl.appendChild(keysEl);
      this.pauseCtrlListEl.appendChild(rowEl);
    }

    for (const tip of PAUSE_TIPS) {
      const item = doc.createElement("div");
      const titleEl = doc.createElement("div");
      titleEl.className = "primal-tip-title";
      titleEl.style.color = tip.colorHex;
      titleEl.textContent = tip.title;
      item.appendChild(titleEl);

      const bodyEl = doc.createElement("div");
      bodyEl.className = "primal-tip-body";
      if (useXbox) {
        appendInlineHintElements(doc, bodyEl, tip.xboxTokens, { sizePx: 16, inline: true });
      } else {
        for (const part of tip.keyboardParts) {
          if (typeof part === "string") {
            const span = doc.createElement("span");
            span.textContent = part;
            bodyEl.appendChild(span);
          } else {
            bodyEl.appendChild(createKeycap(doc, part.key, true));
          }
        }
      }
      item.appendChild(bodyEl);
      this.pauseTipListEl.appendChild(item);
    }
  }

  private updateDeathOverlay(snapshot: PrimalSnapshot, menuFocusIndex: number): void {
    let bedKind: "none" | "thatch-hut" | "wood-shelter" = "none";
    for (let i = snapshot.structures.length - 1; i >= 0; i -= 1) {
      const s = snapshot.structures[i];
      if (s && (s.kind === "wood-shelter" || s.kind === "thatch-hut")) {
        bedKind = s.kind;
        break;
      }
    }
    const cacheMin = snapshot.deathBeacon.active
      ? Math.max(1, Math.ceil(snapshot.deathBeacon.remainingSeconds / 60))
      : 0;
    const sig = `${bedKind}:${String(snapshot.stats.deaths)}:${String(cacheMin)}:${String(menuFocusIndex)}`;
    if (sig === this.lastDeathSig) {
      return;
    }
    this.lastDeathSig = sig;

    if (this.deathRespawnBtn) {
      this.deathRespawnBtn.textContent =
        bedKind === "wood-shelter"
          ? "Respawn at Wood Shelter Bed"
          : bedKind === "thatch-hut"
            ? "Respawn at Thatch Hut Bed"
            : "Respawn at South Beach";
    }
    if (this.deathDescEl) {
      const timerNote = cacheMin > 0 ? ` (${String(cacheMin)}m remaining)` : "";
      this.deathDescEl.textContent =
        bedKind !== "none"
          ? `Your shelter bed is ready. A green Death Beacon marks your dropped supplies${timerNote}.`
          : `A green Death Beacon marks your dropped materials${timerNote}. Build a Thatch Hut or Wood Shelter to unlock a camp respawn bed!`;
    }

    const focus = ((menuFocusIndex % 2) + 2) % 2;
    this.deathRespawnBtn?.classList.toggle("selected", focus === 0);
    this.deathLauncherBtn?.classList.toggle("selected", focus === 1);
  }

  private updateAscendOverlay(snapshot: PrimalSnapshot, menuFocusIndex: number): void {
    const st = snapshot.stats;
    const sig = `${st.rank}:${String(st.totalScore)}:${String(snapshot.day)}:${String(snapshot.player.level)}:${String(st.dinosTamed)}:${String(st.beaconsLooted)}:${String(st.structuresBuilt)}:${String(menuFocusIndex)}`;
    if (sig === this.lastAscendSig) {
      return;
    }
    this.lastAscendSig = sig;

    if (this.ascendRankEl) {
      this.ascendRankEl.textContent = st.rank;
      this.ascendRankEl.className = `primal-rank-badge rank-${st.rank}`;
    }
    if (this.ascendScoreEl) this.ascendScoreEl.textContent = `${String(st.totalScore)} PTS`;
    if (this.ascendDaysEl) this.ascendDaysEl.textContent = String(snapshot.day);
    if (this.ascendLevelEl) this.ascendLevelEl.textContent = `Lv ${String(snapshot.player.level)}`;
    if (this.ascendTamedEl) this.ascendTamedEl.textContent = String(st.dinosTamed);
    if (this.ascendBeaconsEl) this.ascendBeaconsEl.textContent = String(st.beaconsLooted);
    if (this.ascendStructuresEl) this.ascendStructuresEl.textContent = String(st.structuresBuilt);

    const focus = ((menuFocusIndex % 3) + 3) % 3;
    this.ascendContinueBtn?.classList.toggle("selected", focus === 0);
    this.ascendNewBtn?.classList.toggle("selected", focus === 1);
    this.ascendLauncherBtn?.classList.toggle("selected", focus === 2);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.root?.remove();
    this.styleEl?.remove();
  }
}
