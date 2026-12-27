import {
  appendInlineHintElements,
  createXboxGlyphElement,
  type InlineHintToken,
  type XboxGlyphId,
} from "../../shared/xboxIcons.ts";
import {
  ALL_PLAYER_STATS,
  ALL_RESOURCE_IDS,
  BIOME_LABELS,
  CRAFT_RECIPES,
  DINO_SPECIES_SPECS,
  ENGRAM_SPECS,
  GAME_TITLE,
  HOTBAR_SLOT_COUNT,
  MAX_WATERSKIN_CHARGES,
  OBELISK_POS,
  RESOURCE_META,
  SUPPLY_BEACON_COLORS,
  formatClockTime,
} from "./constants.ts";
import type {
  ArkSnapshot,
  CraftRecipeId,
  CraftRecipeSpec,
  DinoSnapshot,
  DinoSpeciesId,
  DinoStance,
  EngramId,
  HotbarSlotSnapshot,
  HudActions,
  ImplantTab,
  InputMode,
  PlayerStatKey,
  ResourceId,
  ToolTierId,
  WeatherKind,
} from "./types.ts";
import {
  DISTANT_OBELISKS,
  ISLAND_MAP_BOUNDS,
  sampleCoastRadius,
  sampleRiverCenterZ,
} from "./worldData.ts";

export type { HudActions } from "./types.ts";

const LOGICAL_W = 1280;
const LOGICAL_H = 720;
const SVG_NS = "http://www.w3.org/2000/svg";
const MAX_HARVEST_FEED_ROWS = 5;
const MAP_SIZE = 240;
const COMPASS_MIN_PCT = 9;
const COMPASS_MAX_PCT = 91;
const COMPASS_MIN_GAP_PCT = 16;
const AUDIO_ON_ICON_PATH =
  "M3 9v6h4l5 4V5L7 9H3Zm13.5 3a4.5 4.5 0 0 0-2.5-4.03v8.05A4.5 4.5 0 0 0 16.5 12ZM14 3.23v2.06a7 7 0 0 1 0 13.42v2.06a9 9 0 0 0 0-17.54Z";
const AUDIO_MUTED_ICON_PATH =
  "M3 9v6h4l5 4V5L7 9H3Zm12.5 1.5L18 8l1.5 1.5L17 12l2.5 2.5L18 16l-2.5-2.5L13 16l-1.5-1.5L14 12l-2.5-2.5L13 8l2.5 2.5Z";

const IMPLANT_TABS: readonly { readonly id: ImplantTab; readonly label: string }[] = [
  { id: "craft", label: "CRAFT" },
  { id: "engrams", label: "ENGRAMS" },
  { id: "dinos", label: "TRIBE DINOS" },
  { id: "island", label: "ISLAND & OBELISK" },
];

const CARDINALS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;

const DINO_STANCES: readonly { readonly id: DinoStance; readonly label: string }[] = [
  { id: "passive", label: "Passive" },
  { id: "neutral", label: "Neutral" },
  { id: "aggressive", label: "Aggressive" },
];

const STAT_META: Readonly<
  Record<PlayerStatKey, { readonly label: string; readonly short: string; readonly gain: string }>
> = {
  health: { label: "Health", short: "HP", gain: "+20" },
  stamina: { label: "Stamina", short: "STAM", gain: "+20" },
  weight: { label: "Weight", short: "WT", gain: "+35" },
  melee: { label: "Melee", short: "DMG", gain: "+12%" },
};

const WEATHER_LABELS: Readonly<Record<WeatherKind, string>> = {
  clear: "☀ CLEAR",
  rain: "🌧 RAIN",
  fog: "🌫 FOG",
};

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
  { action: "Move / Steer Mount", xboxTokens: [{ glyph: "LS" }], keyboardKeys: ["WASD"] },
  { action: "Look / Orbit Camera", xboxTokens: [{ glyph: "RS" }], keyboardKeys: ["Mouse"] },
  {
    action: "Harvest / Attack / Place",
    xboxTokens: [{ glyph: "RT" }],
    keyboardKeys: ["LMB"],
  },
  {
    action: "Aim / Throw / Dino Special",
    xboxTokens: [{ glyph: "LT" }],
    keyboardKeys: ["RMB", "E"],
  },
  { action: "Jump / Confirm", xboxTokens: [{ glyph: "A" }], keyboardKeys: ["Space"] },
  {
    action: "Sprint (Hold)",
    xboxTokens: [{ glyph: "LB" }, " / ", { glyph: "LS" }],
    keyboardKeys: ["Shift"],
  },
  {
    action: "Interact / Forage / Drink / Feed",
    xboxTokens: [{ glyph: "X" }],
    keyboardKeys: ["R", "X"],
  },
  {
    action: "Mount / Narcotic / Demolish",
    xboxTokens: [{ glyph: "Y" }],
    keyboardKeys: ["Q"],
  },
  {
    action: "7-Slot Hotbar (incl. Bola) / Rotate",
    xboxTokens: [{ glyph: "RB" }, " / ", { glyph: "DPAD" }, "←→"],
    keyboardKeys: ["F", "Wheel", "2/4"],
  },
  {
    action: "Implant Menu (Stats / Map / Craft)",
    xboxTokens: [{ glyph: "B" }, " / ", { glyph: "DPAD" }, "↑"],
    keyboardKeys: ["B", "1"],
  },
  {
    action: "Whistle Pack / 3rd-Person View",
    xboxTokens: [{ glyph: "DPAD" }, "↓ / ", { glyph: "LB" }, "+", { glyph: "DPAD" }, "↓"],
    keyboardKeys: ["3", "Shift+3"],
  },
  { action: "Pause / Back", xboxTokens: [{ glyph: "MENU" }], keyboardKeys: ["Esc"] },
];

const PAUSE_TIPS: readonly PauseTipSpec[] = [
  {
    title: "CRAFT GEAR, WATERSKIN & SHELTER",
    colorHex: "#4FE8FF",
    xboxTokens: [
      "Pick harvests Flint & Raw Meat; Hatchet harvests Wood & Hide. Open Implant with ",
      { glyph: "B" },
      " to spend Stat Points, learn Bola/Waterskin, and build a sheltered Respawn Bed.",
    ],
    keyboardParts: [
      "Pick harvests Flint & Raw Meat; Hatchet harvests Wood & Hide. Open Implant with ",
      { key: "B" },
      " to spend Stat Points, learn Bola/Waterskin, and build a sheltered Respawn Bed.",
    ],
  },
  {
    title: "BOLA SNARE & HIGH-EFFICIENCY TAMING",
    colorHex: "#C084FC",
    xboxTokens: [
      "Snare fast dinos with the Bola (Slot 7), knock them out with Torpor weapons, then feed Raw Meat or Mejoberries with ",
      { glyph: "X" },
      " and Narcotics with ",
      { glyph: "Y" },
      " without hitting them for bonus levels!",
    ],
    keyboardParts: [
      "Snare fast dinos with the Bola (Slot 7), knock them out with Torpor weapons, then feed Raw Meat or Mejoberries with ",
      { key: "R" },
      " and Narcotics with ",
      { key: "Q" },
      " without hitting them for bonus levels!",
    ],
  },
  {
    title: "MOUNTS, STANCES & ISLAND MAP",
    colorHex: "#4ADE80",
    xboxTokens: [
      "Set Passive/Neutral/Aggressive stances in Tribe Dinos, track beacons on the Island Map, mount saddled dinos with ",
      { glyph: "Y" },
      ", and trigger specials with ",
      { glyph: "LT" },
      "!",
    ],
    keyboardParts: [
      "Set Passive/Neutral/Aggressive stances in Tribe Dinos, track beacons on the Island Map, mount saddled dinos with ",
      { key: "Q" },
      ", and trigger specials with ",
      { key: "RMB" },
      "!",
    ],
  },
  {
    title: "WEATHER, WEIGHT & OBELISK GUARDIAN",
    colorHex: "#FBBF24",
    xboxTokens: [
      "Rain refills Water & Waterskins; Storage Boxes boost carry Weight. Gather 3 Artifacts, defeat the Alpha Rex Obelisk Guardian, and Ascend!",
    ],
    keyboardParts: [
      "Rain refills Water & Waterskins; Storage Boxes boost carry Weight. Gather 3 Artifacts, defeat the Alpha Rex Obelisk Guardian, and Ascend!",
    ],
  },
];

type VitalKey = "xp" | "weight" | "water" | "food" | "stamina" | "health";
type StatusIconKey = "cold" | "hot" | "injured" | "encumbered" | "venom" | "fire" | "shelter";

const VITAL_ORDER: readonly VitalKey[] = ["xp", "weight", "water", "food", "stamina", "health"];

const VITAL_ICON_PATHS: Readonly<Record<VitalKey, string>> = {
  // Canonical ARK upward level-up arrow with crisp inner plus bar
  xp: "M12 2.5L4.5 10.5h4.2V21h6.6V10.5h4.2L12 2.5Zm-1 9h2v2h2v2h-2v2h-2v-2H9v-2h2v-2Z",
  // Canonical ARK weight / anvil silhouette
  weight:
    "M8.5 5a3.5 3.5 0 0 1 7 0v1.5h2.2l1.8 12.5a1.5 1.5 0 0 1-1.5 1.7H6a1.5 1.5 0 0 1-1.5-1.7L6.3 6.5h2.2V5Zm2 1.5h3V5a1.5 1.5 0 0 0-3 0v1.5Z",
  water: "M12 2.8C12 2.8 5.5 10.2 5.5 14.8a6.5 6.5 0 0 0 13 0C18.5 10.2 12 2.8 12 2.8Z",
  food: "M15.8 4.2a4.6 4.6 0 0 1 4 6.8c-1.1 2-3.4 3.4-5.9 4.2l-3.7 3.7a1.8 1.8 0 0 1-2.5 0 1.8 1.8 0 0 1-2.5-2.5 1.8 1.8 0 0 1 0-2.5l3.7-3.7c.8-2.5 2.2-4.8 4.2-5.9.9-.5 1.8-.3 2.7-.1Z",
  stamina: "M13.5 2.5L5.2 13.5h5.6l-1.3 8 8.3-11h-5.6l1.3-8Z",
  health: "M9 3.5h6v5.5h5.5v6H15v5.5H9V15H3.5V9H9V3.5Z",
};

const STATUS_ICON_SPECS: Readonly<
  Record<
    StatusIconKey,
    {
      readonly label: string;
      readonly color: string;
      readonly path: string;
      readonly stroke?: boolean;
    }
  >
> = {
  cold: {
    label: "COLD",
    color: "#7DD3FC",
    path: "M12 2.5v19M2.5 12h19M5.2 5.2l13.6 13.6M18.8 5.2L5.2 18.8",
    stroke: true,
  },
  hot: {
    label: "HOT",
    color: "#FF8A38",
    path: "M12.6 2.5c1.8 3 4.8 5.1 4.8 9.2a5.4 5.4 0 0 1-10.8 0c0-2.1 1-4.1 2.4-5.6.3 1.5 1.1 2.4 2.1 2.7-.4-2.3.1-4.6 1.5-6.3Z",
  },
  injured: {
    label: "INJURED",
    color: "#F87171",
    path: "M6.5 4.5a2.3 2.3 0 0 1 3.7 1.8l1.6 1.6-2.3 2.3 1.9 1.9-1.8 1.8-2.4-2.4-1.6-1.6a2.3 2.3 0 1 1-1-4.3 2.3 2.3 0 0 1 1.9-1.1Zm11 15a2.3 2.3 0 0 1-3.7-1.8l-1.6-1.6 2.3-2.3-1.9-1.9 1.8-1.8 2.4 2.4 1.6 1.6a2.3 2.3 0 1 1 1 4.3 2.3 2.3 0 0 1-1.9 1.1Z",
  },
  encumbered: {
    label: "HEAVY",
    color: "#FBBF24",
    path: VITAL_ICON_PATHS.weight,
  },
  venom: {
    label: "VENOM",
    color: "#65E85A",
    path: "M12 3C12 3 6.5 9.8 6.5 14a5.5 5.5 0 0 0 11 0C17.5 9.8 12 3 12 3Zm-1.8 10.5a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6Zm3.6-1.5a1.1 1.1 0 1 1 0 2.2 1.1 1.1 0 0 1 0-2.2Z",
  },
  fire: {
    label: "WARM",
    color: "#FDBA74",
    path: "M12 3c2.5 2.8 4.4 5.2 4.4 8.2a4.4 4.4 0 0 1-8.8 0C7.6 8.2 9.5 5.8 12 3ZM6 19.5l12-3m-12 0l12 3",
    stroke: true,
  },
  shelter: {
    label: "SHELTER",
    color: "#6EE7B7",
    path: "M12 3.5L3 10.5h2.5V20h13v-9.5H21L12 3.5Zm-2 9.5h4v5h-4v-5Z",
  },
};

const TOOL_ICON_PATHS: Readonly<Record<ToolTierId, string>> = {
  fists:
    "M7 12V7.5a1.5 1.5 0 0 1 3 0V11h1V6.5a1.5 1.5 0 0 1 3 0V11h1V7.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6H9.5A4.5 4.5 0 0 1 5 15.5V11a1.5 1.5 0 0 1 2 1Z",
  "stone-pick":
    "M4.5 19.5l9.2-9.2 1.8 1.8-9.2 9.2-1.8-1.8ZM10 5.5c3.5-1.5 7.5-.8 10.5 2.2l-2.8 2.8c-1.8-1.8-4.2-2.4-6.2-1.6L10 5.5Z",
  "stone-hatchet":
    "M5 19.5l9.5-9.5 1.8 1.8-9.5 9.5L5 19.5ZM12 5l6.5 1.2c1.4 2.4 1.5 5.4-.3 7.5L13.5 9 12 5Z",
  "wooden-spear": "M4.5 19.5l11-11 1.4 1.4-11 11-1.4-1.4ZM14.5 5.5L20.5 3.5l-2 6-4-4Z",
  "wooden-club":
    "M5 19l4.8-4.8 1.4 1.4L6.4 20.4 5 19Zm5.2-6.2l5.6-7.6c1.1-1.4 3.2-1.3 4.1.2s.3 3.4-1.2 4.3l-7.2 4.8-1.3-1.7Z",
  slingshot:
    "M11 21v-7.2L6.2 6.2a1.3 1.3 0 0 1 2.2-1.4L12 10.5l3.6-5.7a1.3 1.3 0 0 1 2.2 1.4L13 13.8V21h-2ZM8 6.5h8",
  "tranq-bow": "M7.5 4.5c6.5 2.5 9 7.5 9 15M7.5 4.5v15M5 12h14m-2.5-2.5L19.5 12l-3 2.5",
  torch:
    "M10.5 12h3l-.7 9h-1.6l-.7-9ZM12 3c2.4 2.2 3.8 4.4 3.8 6.3a3.8 3.8 0 0 1-7.6 0C8.2 7.4 9.6 5.2 12 3Z",
  food: VITAL_ICON_PATHS.food,
  bola: "M6.5 17.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm11-5a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8.8 12.6C10.5 9.8 13 8.4 15.2 9.4",
};

const TOOL_ICON_COLORS: Readonly<Record<ToolTierId, string>> = {
  fists: "#d8c3a5",
  "stone-pick": "#9ec5d8",
  "stone-hatchet": "#cbd5e1",
  "wooden-spear": "#e8c488",
  "wooden-club": "#c79663",
  slingshot: "#d6a46c",
  "tranq-bow": "#c084fc",
  torch: "#ff9f43",
  food: "#f59e0b",
  bola: "#e2b872",
};

const RECIPE_ICON_META: Readonly<
  Record<
    CraftRecipeId,
    { readonly path: string; readonly color: string; readonly stroke?: boolean }
  >
> = {
  "stone-pick": { path: TOOL_ICON_PATHS["stone-pick"], color: TOOL_ICON_COLORS["stone-pick"] },
  "stone-hatchet": {
    path: TOOL_ICON_PATHS["stone-hatchet"],
    color: TOOL_ICON_COLORS["stone-hatchet"],
  },
  torch: { path: TOOL_ICON_PATHS.torch, color: TOOL_ICON_COLORS.torch },
  waterskin: {
    path: "M9 3.5h6l-1 2.8c3 1.4 4.5 4.4 4 8.2-.4 3.2-2.7 5.5-6 5.5s-5.6-2.3-6-5.5c-.5-3.8 1-6.8 4-8.2L9 3.5Z",
    color: "#5cebff",
  },
  campfire: {
    path: "M12 3c2.5 2.4 4.2 4.8 4.2 7.4a4.2 4.2 0 0 1-8.4 0C7.8 7.8 9.5 5.4 12 3ZM5 19.5l14-4.2m-14 0l14 4.2",
    color: "#fb923c",
    stroke: true,
  },
  "wooden-spear": {
    path: TOOL_ICON_PATHS["wooden-spear"],
    color: TOOL_ICON_COLORS["wooden-spear"],
  },
  "wooden-club": { path: TOOL_ICON_PATHS["wooden-club"], color: TOOL_ICON_COLORS["wooden-club"] },
  bola: { path: TOOL_ICON_PATHS.bola, color: TOOL_ICON_COLORS.bola, stroke: true },
  "thatch-hut": {
    path: "M12 3.5L3 11h2.5v9h13v-9H21L12 3.5Zm-2 9.5h4v7h-4v-7Z",
    color: "#d8be7b",
  },
  "storage-box": {
    path: "M4 7.5h16v12H4v-12Zm0 4h16M10 11.5v3h4v-3",
    color: "#c69257",
    stroke: true,
  },
  "hide-armor": {
    path: "M8 4l4 2 4-2 4 3-2 4-2-1v10H8V10l-2 1-2-4 4-3Z",
    color: "#d6a46c",
  },
  slingshot: { path: TOOL_ICON_PATHS.slingshot, color: TOOL_ICON_COLORS.slingshot, stroke: true },
  "parasaur-saddle": {
    path: "M5 14c1-5 5-7 7-7s6 2 7 7l-2.5 4h-9L5 14Zm4-2h6",
    color: "#86efac",
    stroke: true,
  },
  "wood-shelter": {
    path: "M12 3L2.5 10.5H5V20h14v-9.5h2.5L12 3ZM8 13h3v7H8v-7Zm5 0h3v3.5h-3V13Z",
    color: "#b07d4f",
  },
  narcotic: {
    path: "M9 3.5h6v2l3.5 6.8a5.5 5.5 0 0 1-5 7.7h-3a5.5 5.5 0 0 1-5-7.7L9 5.5v-2Z",
    color: "#a855f7",
  },
  "tranq-bow": {
    path: TOOL_ICON_PATHS["tranq-bow"],
    color: TOOL_ICON_COLORS["tranq-bow"],
    stroke: true,
  },
  "tranq-arrows": {
    path: "M4.5 19.5l14-14M13 5.5h5.5V11M4.5 19.5l3.5-.5m-3.5.5.5-3.5",
    color: "#c084fc",
    stroke: true,
  },
  "apex-saddle": {
    path: "M4.5 13.5c1-5.5 5-7.5 7.5-7.5s6.5 2 7.5 7.5L17 19H7l-2.5-5.5ZM8.5 10.5l3.5-2 3.5 2",
    color: "#fbbf24",
    stroke: true,
  },
  "cook-meat": { path: TOOL_ICON_PATHS.food, color: "#fb923c" },
};

// Subtle inline SVG hexagonal honeycomb data-URI for authentic ARK holographic slate panels (ZERO backdrop-filter!)
const HEX_GRID_BG =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='28' height='24' viewBox='0 0 28 24'%3E%3Cpath d='M7 0L14 4V12L7 16L0 12V4Z M21 12L28 16V24L21 28L14 24V16Z' fill='none' stroke='%234fe8ff' stroke-opacity='0.085' stroke-width='0.9'/%3E%3C/svg%3E\")";

const HUD_STYLES = `
.ark-hud-root {
  position: fixed;
  left: 50%;
  top: 50%;
  width: 1280px;
  height: 720px;
  transform-origin: center center;
  pointer-events: none;
  z-index: 4;
  font-family: "Bahnschrift", "Barlow Condensed", "Segoe UI", "Trebuchet MS", system-ui, sans-serif;
  color: #e8faff;
  user-select: none;
  box-sizing: border-box;
  overflow: hidden;
}
.ark-hud-root * {
  box-sizing: border-box;
}

/* ---- Authentic ARK Holographic Hex-Grid Slate Panel (Opaque/Translucent Only) ---- */
.ark-panel {
  background-color: rgba(8, 28, 36, 0.86);
  background-image: ${HEX_GRID_BG}, linear-gradient(155deg, rgba(16, 48, 62, 0.84) 0%, rgba(7, 22, 32, 0.9) 100%);
  border: 1.5px solid rgba(79, 232, 255, 0.68);
  border-radius: 6px;
  box-shadow:
    0 8px 24px rgba(0, 8, 16, 0.62),
    inset 0 1px 0 rgba(142, 255, 255, 0.24),
    inset 0 0 0 1px rgba(79, 232, 255, 0.14);
}
.ark-keycap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  padding: 2px 7px;
  border-radius: 4px;
  background: #0d2a3a;
  border: 1.5px solid #4fe8ff;
  color: #ecfbff;
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.45px;
  line-height: 1.2;
  box-shadow: 0 2px 0 rgba(0, 10, 18, 0.78);
  white-space: nowrap;
}
.ark-keycap.inline {
  padding: 1px 5px;
  font-size: 10.5px;
  margin: 0 2px;
}

/* ---- Full-Screen Edge Vignettes ---- */
.ark-vignette {
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0;
}
.ark-vignette.hurt {
  background: radial-gradient(circle at center, rgba(230, 69, 69, 0) 52%, rgba(220, 38, 38, 0.66) 100%);
}
.ark-vignette.cold {
  background: radial-gradient(circle at center, rgba(59, 184, 255, 0) 56%, rgba(56, 189, 248, 0.42) 100%);
}
.ark-vignette.venom {
  background: radial-gradient(circle at center, rgba(54, 196, 48, 0.08) 38%, rgba(44, 188, 38, 0.56) 82%, rgba(18, 92, 16, 0.78) 100%);
}

/* ---- Live Gameplay Layer ---- */
.ark-playing-hud {
  position: absolute;
  inset: 0;
  display: none;
}
.ark-playing-hud.visible {
  display: block;
}

/* ---- Top-Left: Day/Clock/Biome, Milestones & Stacked Harvest Feed ---- */
.ark-top-left {
  position: absolute;
  top: 14px;
  left: 18px;
  width: 298px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.ark-env-card {
  padding: 8px 12px;
  border-left: 3.5px solid #4fe8ff;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.ark-env-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.ark-clock-text {
  font-size: 16.5px;
  font-weight: 900;
  letter-spacing: 0.65px;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.ark-temp-pill {
  font-size: 13px;
  font-weight: 900;
  color: #93e7ff;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.ark-temp-pill.cold {
  color: #7dd3fc;
}
.ark-temp-pill.warm {
  color: #fdba74;
}
.ark-temp-pill.hot {
  color: #ff8a38;
}
.ark-biome-text {
  font-size: 11.5px;
  font-weight: 800;
  letter-spacing: 1.1px;
  text-transform: uppercase;
  color: #8cefff;
  white-space: nowrap;
}
.ark-obelisk-dist {
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.6px;
  color: #5cebff;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.ark-env-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  margin-top: 2px;
}
.ark-milestones-card {
  padding: 7px 11px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.ark-milestones-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #66f0ff;
  border-bottom: 1px solid rgba(79, 232, 255, 0.28);
  padding-bottom: 3px;
}
.ark-milestone-row {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 11.5px;
  font-weight: 700;
  color: #d2f2fa;
}
.ark-milestone-row.done {
  color: #6ee7b7;
}
.ark-milestone-check {
  width: 14px;
  height: 14px;
  border-radius: 3px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 9.5px;
  font-weight: 900;
  border: 1.5px solid rgba(79, 232, 255, 0.58);
  color: #4fe8ff;
  flex-shrink: 0;
}
.ark-milestone-row.done .ark-milestone-check {
  background: rgba(16, 185, 129, 0.28);
  border-color: #34d399;
  color: #a7f3d0;
}
.ark-pack-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  margin-top: 2px;
}
.ark-mini-chip {
  padding: 2px 7px;
  border-radius: 4px;
  background: rgba(10, 36, 50, 0.92);
  border: 1px solid rgba(79, 232, 255, 0.52);
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 0.6px;
  text-transform: uppercase;
  color: #9befff;
  white-space: nowrap;
  flex-shrink: 0;
}
.ark-mini-chip.armor {
  border-color: rgba(251, 191, 36, 0.72);
  color: #fde68a;
}
.ark-mini-chip.weather-rain {
  border-color: rgba(56, 189, 248, 0.72);
  color: #bae6fd;
}
.ark-mini-chip.weather-fog {
  border-color: rgba(148, 163, 184, 0.72);
  color: #e2e8f0;
}
.ark-mini-chip.waterskin {
  border-color: rgba(59, 184, 255, 0.75);
  color: #7ee7ff;
}
.ark-mini-chip.camera {
  border-color: rgba(192, 132, 252, 0.72);
  color: #e9d5ff;
}

/* ---- Left-Side Stacked Harvest & Event Feed (Pooled Fixed Rows) ---- */
.ark-harvest-feed {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  margin-top: 2px;
}
.ark-feed-row {
  display: none;
  max-width: 288px;
  padding: 4px 10px;
  border-radius: 4px;
  background: rgba(6, 22, 30, 0.86);
  border-left: 3px solid #4fe8ff;
  border-top: 1px solid rgba(79, 232, 255, 0.25);
  border-right: 1px solid rgba(79, 232, 255, 0.2);
  border-bottom: 1px solid rgba(79, 232, 255, 0.2);
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.3px;
  color: #ebfbff;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.9);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ark-feed-row.visible {
  display: block;
}

/* ---- Top-Center: Holographic Compass, Boss HP Bar & Toast ---- */
.ark-compass-wrap {
  position: absolute;
  top: 14px;
  left: 50%;
  transform: translateX(-50%);
  width: 436px;
  padding: 5px 13px 7px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.ark-compass-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 1.1px;
  color: #8be8ff;
  font-variant-numeric: tabular-nums;
}
.ark-compass-track {
  position: relative;
  height: 20px;
  border-radius: 4px;
  background: rgba(4, 15, 24, 0.88);
  border: 1px solid rgba(79, 232, 255, 0.36);
  overflow: hidden;
}
.ark-compass-center-tick {
  position: absolute;
  left: 50%;
  top: 0;
  bottom: 0;
  width: 2px;
  margin-left: -1px;
  background: rgba(142, 255, 255, 0.72);
}
.ark-compass-marker {
  position: absolute;
  top: 50%;
  transform: translate(-50%, -50%);
  display: none;
  align-items: center;
  gap: 3px;
  padding: 0 4px;
  border-radius: 3px;
  background: rgba(4, 15, 24, 0.8);
  font-size: 11px;
  font-weight: 900;
  line-height: 1.25;
  white-space: nowrap;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.9);
}
.ark-compass-marker.visible {
  display: inline-flex;
}
.ark-compass-marker.obelisk {
  color: #4fe8ff;
}
.ark-compass-marker.beacon {
  color: #ffcb47;
}
.ark-compass-marker.bed {
  color: #6ee7b7;
}
.ark-compass-marker.death {
  color: #4ade80;
}

/* ---- Alpha Rex Obelisk Guardian Boss Bar ---- */
.ark-boss-bar {
  position: absolute;
  top: 72px;
  left: 50%;
  transform: translateX(-50%);
  width: 454px;
  padding: 7px 14px 9px;
  display: none;
  flex-direction: column;
  gap: 5px;
  background-color: rgba(24, 8, 12, 0.92);
  background-image: ${HEX_GRID_BG}, linear-gradient(180deg, rgba(46, 12, 16, 0.9) 0%, rgba(18, 6, 10, 0.94) 100%);
  border: 2px solid #f59e0b;
  border-radius: 6px;
  box-shadow: 0 0 22px rgba(245, 158, 11, 0.35), 0 8px 20px rgba(0, 0, 0, 0.65);
  z-index: 15;
}
.ark-boss-bar.visible {
  display: flex;
}
.ark-boss-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.ark-boss-name {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #fef08a;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.9);
}
.ark-boss-hp {
  font-size: 12px;
  font-weight: 900;
  color: #fecaca;
  font-variant-numeric: tabular-nums;
}
.ark-boss-track {
  height: 11px;
  border-radius: 4px;
  background: rgba(8, 4, 6, 0.94);
  border: 1px solid rgba(251, 191, 36, 0.55);
  overflow: hidden;
}
.ark-boss-fill {
  height: 100%;
  width: 100%;
  transform-origin: left center;
  transform: scaleX(1);
  background: linear-gradient(90deg, #b91c1c 0%, #ef4444 55%, #f59e0b 100%);
}

.ark-toast {
  position: absolute;
  top: 72px;
  left: 50%;
  transform: translateX(-50%);
  display: none;
  max-width: 560px;
  padding: 6px 16px;
  border-radius: 999px;
  background: rgba(7, 22, 32, 0.94);
  border: 2px solid #4fe8ff;
  color: #ecfbff;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.35px;
  text-align: center;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.55);
  z-index: 20;
}
.ark-toast.visible {
  display: block;
}
.ark-toast.boss-offset {
  top: 132px;
}
.ark-toast.gain {
  border-color: #34d399;
  color: #d1fae5;
}
.ark-toast.warn {
  border-color: #f59e0b;
  color: #fef3c7;
  background: rgba(38, 22, 8, 0.95);
}
.ark-toast.tame {
  border-color: #4ade80;
  color: #dcfce7;
  background: rgba(8, 34, 24, 0.95);
}
.ark-toast.level {
  border-color: #facc15;
  color: #fef9c3;
  background: rgba(24, 28, 12, 0.95);
}

/* ---- Compact Non-Obstructing Dino Scan (Right-Aligned so Obelisk Spire Stays Clear) ---- */
.ark-dino-scan {
  position: absolute;
  top: 16px;
  right: 18px;
  min-width: 316px;
  max-width: 382px;
  width: auto;
  padding: 8px 11px;
  display: none;
  flex-direction: column;
  gap: 5px;
  border: 2px solid #f5d061;
  box-shadow: 0 0 16px rgba(79, 232, 255, 0.22), 0 8px 20px rgba(0, 0, 0, 0.58);
}
.ark-dino-scan.visible {
  display: flex;
}
.ark-dino-scan.mount-below {
  top: 150px;
}
.ark-dino-scan.hostile {
  border-color: #ff5a4e;
}
.ark-dino-scan.unconscious {
  border-color: #c084fc;
}
.ark-dino-scan.tamed {
  border-color: #4ade80;
}
.ark-scan-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.ark-scan-name {
  font-size: 14.5px;
  font-weight: 900;
  letter-spacing: 0.45px;
  line-height: 1.2;
  color: #fde68a;
  white-space: normal;
  overflow-wrap: break-word;
}
.ark-dino-scan.boss .ark-scan-name {
  font-size: 13.5px;
  letter-spacing: 0.3px;
}
.ark-dino-scan.hostile .ark-scan-name {
  color: #fca5a5;
}
.ark-dino-scan.tamed .ark-scan-name {
  color: #86efac;
}
.ark-dino-scan.unconscious .ark-scan-name {
  color: #e9d5ff;
}
.ark-scan-badges {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
.ark-scan-tag {
  padding: 1.5px 6px;
  border-radius: 4px;
  font-size: 9.5px;
  font-weight: 900;
  letter-spacing: 0.75px;
  text-transform: uppercase;
  background: rgba(245, 208, 97, 0.18);
  border: 1px solid #f5d061;
  color: #fef3c7;
  white-space: nowrap;
}
.ark-scan-tag.hostile {
  background: rgba(255, 90, 78, 0.22);
  border-color: #ff5a4e;
  color: #fecaca;
}
.ark-scan-tag.unconscious {
  background: rgba(192, 132, 252, 0.22);
  border-color: #c084fc;
  color: #f3e8ff;
}
.ark-scan-tag.tamed {
  background: rgba(74, 222, 128, 0.22);
  border-color: #4ade80;
  color: #dcfce7;
}
.ark-scan-sub {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.ark-scan-diet {
  font-size: 9.5px;
  font-weight: 800;
  letter-spacing: 0.7px;
  text-transform: uppercase;
  color: #9dd9eb;
}
.ark-scan-extra {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.ark-scan-chip {
  display: none;
  padding: 1px 6px;
  border-radius: 3px;
  font-size: 9.5px;
  font-weight: 900;
  letter-spacing: 0.6px;
  text-transform: uppercase;
  white-space: nowrap;
}
.ark-scan-chip.visible {
  display: inline-block;
}
.ark-scan-chip.stance {
  background: rgba(79, 232, 255, 0.16);
  border: 1px solid rgba(79, 232, 255, 0.65);
  color: #aef4ff;
}
.ark-scan-chip.bola {
  background: rgba(251, 191, 36, 0.2);
  border: 1px solid #fbbf24;
  color: #fef08a;
}
.ark-bar-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ark-bar-row.hidden {
  display: none;
}
.ark-bar-meta {
  display: flex;
  justify-content: space-between;
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: 0.45px;
  color: #d4f3fc;
  font-variant-numeric: tabular-nums;
}
.ark-bar-track {
  height: 7px;
  border-radius: 3px;
  background: rgba(4, 14, 22, 0.94);
  border: 1px solid rgba(148, 163, 184, 0.3);
  overflow: hidden;
}
.ark-bar-fill {
  height: 100%;
  width: 100%;
  transform-origin: left center;
  transform: scaleX(1);
}
.ark-bar-fill.hp {
  background: linear-gradient(90deg, #dc2626, #f87171);
}
.ark-dino-scan.tamed .ark-bar-fill.hp {
  background: linear-gradient(90deg, #16a34a, #4ade80);
}
.ark-bar-fill.torpor {
  background: linear-gradient(90deg, #7e22ce, #c084fc);
}
.ark-bar-fill.tame {
  background: linear-gradient(90deg, #d97706, #fbbf24);
}
.ark-bar-fill.stamina {
  background: linear-gradient(90deg, #d97706, #facc15);
}

/* ---- Top-Right: Mounted Dino Vitals ---- */
.ark-mount-card {
  position: absolute;
  top: 16px;
  right: 18px;
  width: 316px;
  padding: 9px 12px;
  display: none;
  flex-direction: column;
  gap: 5px;
  border-right: 3.5px solid #4ade80;
}
.ark-mount-card.visible {
  display: flex;
}
.ark-mount-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.ark-mount-kicker {
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #6ee7b7;
}
.ark-mount-name {
  font-size: 15px;
  font-weight: 900;
  color: #ffffff;
}
.ark-mount-hints {
  margin-top: 2px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 800;
  color: #bae6fd;
}

/* ---- Center Crosshair & Context Prompt ---- */
.ark-crosshair {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 22px;
  height: 22px;
  margin-left: -11px;
  margin-top: -11px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.ark-crosshair-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #ecfbff;
  border: 1px solid rgba(4, 15, 24, 0.9);
  box-shadow: 0 0 6px rgba(79, 232, 255, 0.9);
}
.ark-crosshair.active .ark-crosshair-dot {
  width: 7px;
  height: 7px;
  background: #4ade80;
  box-shadow: 0 0 9px rgba(74, 222, 128, 0.95);
}

.ark-prompt-pill {
  position: absolute;
  left: 50%;
  top: calc(50% + 28px);
  transform: translateX(-50%);
  display: none;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  min-width: 230px;
  max-width: 460px;
  padding: 8px 15px;
  border: 1.5px solid #4fe8ff;
}
.ark-prompt-pill.visible {
  display: flex;
}
.ark-prompt-pill.invalid {
  border-color: #f87171;
}
.ark-prompt-title {
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 1.3px;
  text-transform: uppercase;
  color: #8cefff;
}
.ark-prompt-line {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 13.5px;
  font-weight: 900;
  color: #ffffff;
  white-space: nowrap;
}
.ark-prompt-line.secondary {
  font-size: 12px;
  font-weight: 800;
  color: #d8b4fe;
}
.ark-prompt-line.hidden {
  display: none;
}

/* ---- Bottom-Left: Canonical ARK Status Effects Strip ---- */
.ark-status-strip {
  position: absolute;
  left: 18px;
  bottom: 16px;
  display: flex;
  align-items: flex-end;
  gap: 7px;
  flex-wrap: wrap;
  max-width: 320px;
}
.ark-status-badge {
  display: none;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 46px;
  height: 46px;
  border-radius: 6px;
  background: rgba(6, 20, 28, 0.9);
  border: 1.5px solid rgba(79, 232, 255, 0.65);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.56);
  gap: 2px;
}
.ark-status-badge.visible {
  display: flex;
}
.ark-status-badge.cold {
  border-color: #38bdf8;
}
.ark-status-badge.hot {
  border-color: #ff8a38;
}
.ark-status-badge.injured {
  border-color: #f87171;
}
.ark-status-badge.encumbered {
  border-color: #fbbf24;
}
.ark-status-badge.venom {
  border-color: #4ade80;
}
.ark-status-badge.fire {
  border-color: #fb923c;
}
.ark-status-badge.shelter {
  border-color: #34d399;
}
.ark-status-label {
  font-size: 8px;
  font-weight: 900;
  letter-spacing: 0.45px;
  color: #e8faff;
  line-height: 1;
}

/* ---- Bottom-Right: Canonical ARK Vertical 6-Icon Vitals Stack ---- */
.ark-vitals-dock {
  position: absolute;
  right: 18px;
  bottom: 16px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
}
.ark-vitals-stack {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.ark-vital-row {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 7px;
}
.ark-vital-num {
  font-size: 11.5px;
  font-weight: 900;
  letter-spacing: 0.4px;
  color: #f0fcff;
  background: rgba(6, 20, 28, 0.84);
  border: 1px solid rgba(79, 232, 255, 0.36);
  border-radius: 5px;
  padding: 2px 7px;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.9);
  font-variant-numeric: tabular-nums;
  min-width: 56px;
  text-align: right;
  white-space: nowrap;
}
.ark-vital-num.level-ready {
  background: rgba(42, 30, 6, 0.92);
  border-color: #facc15;
  color: #fef08a;
}
.ark-vital-num.warn {
  background: rgba(46, 12, 12, 0.9);
  border-color: #f87171;
  color: #fecaca;
}
.ark-vital-cell {
  position: relative;
  width: 38px;
  height: 38px;
  border-radius: 6px;
  background: rgba(6, 18, 28, 0.92);
  border: 1.5px solid rgba(79, 232, 255, 0.65);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.52);
}
.ark-vital-cell.low {
  border-color: #f87171;
  box-shadow: 0 0 11px rgba(239, 68, 68, 0.62);
}
.ark-vital-cell.level-ready {
  border-color: #facc15;
  box-shadow: 0 0 12px rgba(250, 204, 21, 0.65);
}
.ark-vital-fill {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 100%;
  transform-origin: bottom center;
  transform: scaleY(1);
  opacity: 0.88;
}
.ark-vital-fill.xp {
  background: linear-gradient(0deg, #0284c7, #66f0ff);
}
.ark-vital-cell.level-ready .ark-vital-fill.xp {
  background: linear-gradient(0deg, #ca8a04, #fde047);
}
.ark-vital-fill.weight {
  background: linear-gradient(0deg, #0e7490, #4fe8ff);
}
.ark-vital-cell.warn-weight .ark-vital-fill.weight {
  background: linear-gradient(0deg, #b45309, #fbbf24);
}
.ark-vital-cell.low .ark-vital-fill.weight {
  background: linear-gradient(0deg, #991b1b, #ef4444);
}
.ark-vital-fill.water {
  background: linear-gradient(0deg, #0284c7, #3bb8ff);
}
.ark-vital-fill.food {
  background: linear-gradient(0deg, #b45309, #e8883a);
}
.ark-vital-fill.stamina {
  background: linear-gradient(0deg, #ca8a04, #f5c43d);
}
.ark-vital-fill.health {
  background: linear-gradient(0deg, #991b1b, #e64545);
}
.ark-vital-icon {
  position: relative;
  z-index: 1;
  width: 21px;
  height: 21px;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* ---- Bottom-Center: 7-Slot Holographic Hotbar ---- */
.ark-hotbar-dock {
  position: absolute;
  left: 50%;
  bottom: 12px;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
}
.ark-hotbar-row {
  display: flex;
  align-items: center;
  gap: 7px;
  pointer-events: auto;
}
.ark-slot {
  position: relative;
  width: 64px;
  height: 60px;
  border-radius: 6px;
  background-color: rgba(8, 28, 38, 0.86);
  background-image: ${HEX_GRID_BG};
  border: 1.5px solid rgba(79, 232, 255, 0.44);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 4px 3px 4px;
  cursor: pointer;
  color: #ecfbff;
  font-family: inherit;
  box-shadow: 0 5px 14px rgba(0, 0, 0, 0.54);
}
.ark-slot:hover {
  border-color: #8effff;
}
.ark-slot.locked {
  opacity: 0.44;
  border-color: rgba(148, 163, 184, 0.25);
}
.ark-slot.active {
  background-color: rgba(18, 62, 84, 0.94);
  border: 2px solid #ffffff;
  box-shadow:
    0 0 0 2px rgba(79, 232, 255, 0.48),
    0 0 18px rgba(79, 232, 255, 0.46);
  transform: translateY(-2px);
}
.ark-slot-idx {
  position: absolute;
  top: 3px;
  left: 5px;
  font-size: 9.5px;
  font-weight: 900;
  color: #8cefff;
  line-height: 1;
}
.ark-slot-count {
  position: absolute;
  top: 3px;
  right: 5px;
  font-size: 10px;
  font-weight: 900;
  color: #fde68a;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.ark-slot-svg {
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-top: 5px;
}
.ark-slot-label {
  font-size: 9px;
  font-weight: 800;
  color: #dff8ff;
  max-width: 60px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-top: 2px;
}
.ark-slot-bar {
  position: absolute;
  left: 4px;
  right: 4px;
  bottom: 2px;
  height: 2.5px;
  border-radius: 2px;
  background: rgba(79, 232, 255, 0.35);
}
.ark-slot.active .ark-slot-bar {
  background: #54f27a;
}
.ark-slot.locked .ark-slot-bar {
  background: rgba(148, 163, 184, 0.2);
}
.ark-hotbar-hints {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 3px 13px;
  border-radius: 999px;
  background: rgba(7, 22, 32, 0.86);
  border: 1px solid rgba(79, 232, 255, 0.4);
  font-size: 11px;
  font-weight: 800;
  color: #bdeeff;
}
.ark-hint-pair {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

/* ---- Shared Overlay Backdrop & High-Contrast White-Focus Buttons ---- */
.ark-overlay {
  position: absolute;
  inset: 0;
  display: none;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  pointer-events: auto;
}
.ark-overlay.visible {
  display: flex;
}
.ark-btn {
  padding: 10px 20px;
  border-radius: 6px;
  background: rgba(20, 68, 86, 0.88);
  border: 1.5px solid rgba(79, 232, 255, 0.62);
  color: #ecfbff;
  font-family: inherit;
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 0.75px;
  text-transform: uppercase;
  cursor: pointer;
}
.ark-btn:hover {
  border-color: #8effff;
  background: rgba(34, 102, 128, 0.94);
}
.ark-btn.selected {
  background: rgba(36, 114, 140, 0.96);
  border: 2px solid #ffffff;
  outline: 2px solid #8effff;
  outline-offset: 2px;
  color: #ffffff;
  box-shadow: 0 0 20px rgba(79, 232, 255, 0.5);
}
.ark-btn.primary {
  background: rgba(24, 88, 112, 0.94);
  border-color: #4fe8ff;
}
.ark-btn.danger {
  border-color: rgba(248, 113, 113, 0.72);
  background: rgba(74, 20, 26, 0.9);
}
.ark-btn.danger.selected {
  border-color: #ffffff;
  outline-color: #f87171;
  box-shadow: 0 0 18px rgba(239, 68, 68, 0.5);
}
.ark-btn.gold {
  border-color: rgba(250, 204, 21, 0.78);
  color: #fef9c3;
}
.ark-btn.gold.selected {
  border-color: #ffffff;
  outline-color: #fde047;
  box-shadow: 0 0 18px rgba(250, 204, 21, 0.5);
}

/* ---- Title Screen Overlay ---- */
.ark-title-overlay {
  justify-content: space-between;
  padding: 38px 48px 28px;
  background: linear-gradient(
    180deg,
    rgba(4, 14, 24, 0.56) 0%,
    rgba(4, 14, 24, 0.14) 45%,
    rgba(4, 14, 24, 0.72) 100%
  );
}
.ark-title-header {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 15px 36px;
  border: 2px solid rgba(79, 232, 255, 0.75);
  box-shadow: 0 12px 34px rgba(0, 0, 0, 0.62), 0 0 28px rgba(79, 232, 255, 0.25);
}
.ark-title-eyebrow {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 3.4px;
  text-transform: uppercase;
  color: #66f0ff;
}
.ark-title-main {
  margin: 0;
  font-size: 46px;
  font-weight: 900;
  letter-spacing: 3px;
  line-height: 1;
  color: #ffffff;
  text-shadow: 0 4px 16px rgba(0, 12, 24, 0.85);
}
.ark-title-sub {
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 1px;
  color: #baefff;
}
.ark-title-bottom {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 13px;
}
.ark-title-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
}
.ark-title-actions .ark-btn {
  min-width: 224px;
  padding: 12px 24px;
  font-size: 15px;
}
.ark-title-btn-hidden {
  display: none;
}
.ark-title-hints {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 5px 18px;
  border-radius: 999px;
  background: rgba(7, 22, 32, 0.88);
  border: 1.5px solid rgba(79, 232, 255, 0.5);
  font-size: 12.5px;
  font-weight: 800;
  color: #cfeffb;
}

/* ---- Holographic Implant Menu Overlay ---- */
.ark-implant-overlay {
  background: rgba(4, 12, 20, 0.8);
  padding: 12px 24px;
}
.ark-implant-shell {
  width: 1216px;
  height: 696px;
  padding: 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  border: 2px solid #4fe8ff;
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.75), 0 0 28px rgba(79, 232, 255, 0.24);
}
.ark-implant-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-bottom: 1.5px solid rgba(79, 232, 255, 0.35);
  padding-bottom: 5px;
}
.ark-implant-brand {
  display: flex;
  align-items: center;
  gap: 10px;
}
.ark-implant-diamond {
  width: 22px;
  height: 22px;
  transform: rotate(45deg);
  background: linear-gradient(135deg, #66f0ff, #0ea5e9);
  border: 2px solid #ecfbff;
  box-shadow: 0 0 12px rgba(79, 232, 255, 0.82);
  flex-shrink: 0;
}
.ark-implant-title {
  font-size: 18px;
  font-weight: 900;
  letter-spacing: 2px;
  color: #8cefff;
  text-shadow: 0 0 8px rgba(79, 232, 255, 0.4);
}
.ark-implant-stats {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ark-implant-pill {
  padding: 3px 10px;
  border-radius: 5px;
  background: rgba(10, 38, 54, 0.92);
  border: 1.5px solid rgba(79, 232, 255, 0.55);
  font-size: 12px;
  font-weight: 900;
  color: #ecfbff;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.ark-implant-pill.ep {
  border-color: #facc15;
  color: #fef08a;
}
.ark-implant-pill.stat-pts {
  border-color: #4ade80;
  color: #bbf7d0;
  background: rgba(12, 46, 30, 0.92);
}
.ark-implant-close {
  padding: 4px 12px;
  font-size: 12px;
}

.ark-implant-tabs {
  display: flex;
  align-items: center;
  gap: 6px;
}
.ark-tab-btn {
  flex: 1;
  padding: 5px 10px;
  border-radius: 5px;
  background: rgba(10, 30, 44, 0.9);
  border: 1.5px solid rgba(79, 232, 255, 0.36);
  color: #9dd9eb;
  font-family: inherit;
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 1.2px;
  cursor: pointer;
}
.ark-tab-btn:hover {
  border-color: #8effff;
  color: #ffffff;
}
.ark-tab-btn.active {
  background: rgba(24, 88, 114, 0.96);
  border: 2px solid #ffffff;
  color: #ffffff;
  box-shadow: 0 0 12px rgba(79, 232, 255, 0.42);
}

/* ---- Survivor Stat Allocation Bar Inside Implant ---- */
.ark-stat-alloc-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 9px;
  border-radius: 5px;
  background: rgba(6, 22, 32, 0.9);
  border: 1px solid rgba(79, 232, 255, 0.34);
}
.ark-stat-alloc-head {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.ark-stat-alloc-label {
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: #7ee7ff;
  white-space: nowrap;
}
.ark-stat-alloc-hint {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10.5px;
  font-weight: 800;
  color: #c8f3ff;
  white-space: nowrap;
}
.ark-stat-alloc-items {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  justify-content: flex-end;
}
.ark-stat-alloc-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 5px 2px 8px;
  border-radius: 4px;
  background: rgba(12, 38, 52, 0.92);
  border: 1px solid rgba(79, 232, 255, 0.38);
  font-size: 10.5px;
  font-weight: 800;
  color: #e2f8ff;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.ark-stat-plus-btn {
  padding: 1px 6px;
  border-radius: 4px;
  background: rgba(22, 64, 80, 0.85);
  border: 1.5px solid rgba(79, 232, 255, 0.45);
  color: #8eeeff;
  font-family: inherit;
  font-size: 10.5px;
  font-weight: 900;
  cursor: pointer;
}
.ark-stat-plus-btn.ready {
  background: rgba(202, 138, 4, 0.92);
  border-color: #fef08a;
  color: #ffffff;
  box-shadow: 0 0 10px rgba(250, 204, 21, 0.45);
}
.ark-stat-plus-btn.focused {
  border-color: #ffffff;
  outline: 2px solid #4fe8ff;
  outline-offset: 1px;
  box-shadow: 0 0 12px rgba(79, 232, 255, 0.72), 0 0 8px rgba(250, 204, 21, 0.55);
  color: #ffffff;
}
.ark-stat-plus-btn:disabled {
  opacity: 0.38;
  cursor: default;
}

.ark-pouch-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 4px 8px;
  border-radius: 5px;
  background: rgba(4, 15, 24, 0.88);
  border: 1px solid rgba(79, 232, 255, 0.28);
}
.ark-pouch-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1.5px 6px;
  border-radius: 4px;
  background: rgba(12, 34, 48, 0.9);
  border: 1px solid rgba(148, 163, 184, 0.25);
  font-size: 10.5px;
  font-weight: 800;
  color: #d9f4fc;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.ark-pouch-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
}

.ark-implant-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 3px 4px 3px 3px;
}
.ark-recipe-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 5px;
}
.ark-item-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 3px;
  padding: 5px 8px;
  border-radius: 6px;
  background: rgba(10, 32, 46, 0.92);
  border: 1.5px solid rgba(79, 232, 255, 0.36);
  color: #ecfbff;
  text-align: left;
  font-family: inherit;
  cursor: pointer;
}
.ark-item-card:hover {
  border-color: #8effff;
}
.ark-item-card.selected {
  background: rgba(20, 68, 92, 0.96);
  border: 2px solid #ffffff;
  outline: 2px solid #4fe8ff;
  outline-offset: 1px;
}
.ark-item-card.locked {
  border-color: rgba(73, 181, 204, 0.56);
  background: rgba(8, 22, 34, 0.92);
}
.ark-item-card.locked .ark-item-name {
  color: #cdecf7;
}
.ark-item-card.locked .ark-item-desc {
  color: #93c4d6;
}
.ark-item-card.unlocked-engram {
  border-color: rgba(74, 222, 128, 0.68);
  background: rgba(10, 40, 38, 0.9);
}
.ark-item-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.ark-item-title-wrap {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.ark-item-icon {
  width: 20px;
  height: 20px;
  border-radius: 4px;
  background: rgba(5, 18, 26, 0.88);
  border: 1px solid rgba(79, 232, 255, 0.45);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.ark-item-icon.silhouette {
  background: rgba(10, 34, 48, 0.92);
  border-color: #49b5cc;
  opacity: 0.62;
}
.ark-item-name {
  font-size: 12.5px;
  font-weight: 900;
  color: #ffffff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ark-item-badge {
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 9.5px;
  font-weight: 900;
  letter-spacing: 0.6px;
  text-transform: uppercase;
  background: rgba(79, 232, 255, 0.16);
  border: 1px solid rgba(79, 232, 255, 0.55);
  color: #9beeff;
  white-space: nowrap;
  flex-shrink: 0;
}
.ark-item-badge.ready {
  background: rgba(34, 197, 94, 0.24);
  border-color: #4ade80;
  color: #bbf7d0;
}
.ark-item-badge.warn {
  background: rgba(239, 68, 68, 0.26);
  border-color: #f87171;
  color: #fee2e2;
}
.ark-item-badge.ep {
  background: rgba(250, 204, 21, 0.22);
  border-color: #facc15;
  color: #fef08a;
}
.ark-item-desc {
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1.22;
  color: #b2dfee;
}
.ark-cost-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.ark-cost-pill {
  padding: 1px 5px;
  border-radius: 3px;
  font-size: 10px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.ark-cost-pill.ok {
  background: rgba(16, 185, 129, 0.2);
  border: 1px solid rgba(52, 211, 153, 0.65);
  color: #a7f3d0;
}
.ark-cost-pill.miss {
  background: rgba(239, 68, 68, 0.2);
  border: 1px solid rgba(248, 113, 113, 0.65);
  color: #fecaca;
}

/* ---- Tribe Dinos Tab (Order + Stance Controls) ---- */
.ark-dino-list {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 9px;
}
.ark-dino-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 13px;
  border-radius: 6px;
  background: rgba(10, 32, 46, 0.92);
  border: 1.5px solid rgba(79, 232, 255, 0.4);
}
.ark-dino-card.selected {
  border: 2px solid #ffffff;
  outline: 2px solid #4fe8ff;
  outline-offset: 1px;
}
.ark-dino-actions {
  display: flex;
  gap: 6px;
}
.ark-mini-btn {
  flex: 1;
  padding: 4px 8px;
  border-radius: 4px;
  background: rgba(14, 42, 58, 0.9);
  border: 1.5px solid rgba(79, 232, 255, 0.44);
  color: #d9f4fc;
  font-family: inherit;
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.6px;
  text-transform: uppercase;
  cursor: pointer;
}
.ark-mini-btn.active {
  background: rgba(16, 185, 129, 0.3);
  border-color: #4ade80;
  color: #dcfce7;
}
.ark-mini-btn.stance-neutral.active {
  background: rgba(14, 116, 144, 0.45);
  border-color: #4fe8ff;
  color: #ecfbff;
}
.ark-mini-btn.stance-aggressive.active {
  background: rgba(185, 28, 28, 0.42);
  border-color: #f87171;
  color: #fee2e2;
}
.ark-empty-note {
  padding: 28px;
  text-align: center;
  font-size: 14.5px;
  font-weight: 700;
  color: #9bd9ea;
}

/* ---- Island Map & Obelisk Tab ---- */
.ark-island-grid {
  display: grid;
  grid-template-columns: 340px 1fr;
  gap: 12px;
  height: 100%;
}
.ark-island-col {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.ark-island-card {
  padding: 11px 14px;
  border-radius: 6px;
  background: rgba(10, 32, 46, 0.92);
  border: 1.5px solid rgba(79, 232, 255, 0.4);
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.ark-island-h3 {
  margin: 0;
  font-size: 12.5px;
  font-weight: 900;
  letter-spacing: 1.3px;
  text-transform: uppercase;
  color: #66f0ff;
  border-bottom: 1px solid rgba(79, 232, 255, 0.28);
  padding-bottom: 4px;
}
.ark-island-line {
  font-size: 12px;
  font-weight: 700;
  line-height: 1.38;
  color: #d6f3fb;
}
.ark-map-frame {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
}
.ark-map-svg {
  width: 240px;
  height: 240px;
  border-radius: 6px;
  background: #0a263c;
  border: 1.5px solid rgba(79, 232, 255, 0.65);
  box-shadow: inset 0 0 24px rgba(0, 12, 24, 0.65);
}
.ark-map-legend {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  font-size: 10.5px;
  font-weight: 800;
  color: #bdeeff;
}
.ark-implant-footer {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  padding-top: 4px;
  border-top: 1px solid rgba(79, 232, 255, 0.26);
  font-size: 11px;
  font-weight: 800;
  color: #9ee3f5;
}

/* ---- Pause Overlay (Dual 10-Foot KBM / Xbox Guide Cards + Audio Mute Toggle) ---- */
.ark-pause-overlay {
  gap: 14px;
  padding: 20px 34px;
  background: rgba(4, 12, 20, 0.88);
}
.ark-pause-header {
  width: 100%;
  max-width: 1120px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.ark-pause-head-center {
  text-align: center;
  flex: 1;
}
.ark-pause-spacer {
  width: 174px;
  flex-shrink: 0;
}
.ark-pause-audio-btn {
  width: 174px;
  flex-shrink: 0;
  padding: 8px 12px;
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
}
.ark-pause-audio-btn.muted {
  border-color: #f87171;
  background: rgba(68, 20, 26, 0.9);
  color: #fecaca;
}
.ark-pause-title {
  margin: 0;
  font-size: 31px;
  font-weight: 900;
  letter-spacing: 2.5px;
  color: #ffffff;
}
.ark-pause-sub {
  margin-top: 2px;
  font-size: 12.5px;
  font-weight: 800;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #66f0ff;
}
.ark-pause-cards {
  width: 100%;
  max-width: 1120px;
  display: grid;
  grid-template-columns: 1.12fr 0.88fr;
  gap: 16px;
}
.ark-guide-card {
  padding: 13px 16px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.ark-guide-title {
  font-size: 13.5px;
  font-weight: 900;
  letter-spacing: 1.6px;
  text-transform: uppercase;
  color: #66f0ff;
  border-bottom: 1px solid rgba(79, 232, 255, 0.32);
  padding-bottom: 5px;
}
.ark-ctrl-list {
  display: flex;
  flex-direction: column;
  gap: 4.5px;
}
.ark-ctrl-row {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  font-weight: 800;
}
.ark-ctrl-action {
  color: #e4f8ff;
  white-space: nowrap;
}
.ark-ctrl-dots {
  flex: 1;
  border-bottom: 1px dotted rgba(79, 232, 255, 0.35);
}
.ark-ctrl-keys {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: #bae6fd;
}
.ark-tip-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.ark-tip-title {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.8px;
}
.ark-tip-body {
  margin-top: 2px;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.38;
  color: #cdecf5;
}
.ark-pause-actions {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 14px;
  width: 100%;
  max-width: 820px;
}

/* ---- Death / Respawn Overlay ---- */
.ark-death-overlay {
  background: rgba(24, 6, 8, 0.86);
}
.ark-modal-card {
  width: 580px;
  padding: 26px 32px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 14px;
}
.ark-death-card {
  border: 2px solid #f87171;
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.72), 0 0 28px rgba(239, 68, 68, 0.32);
}
.ark-modal-eyebrow {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 2.5px;
  text-transform: uppercase;
  color: #fca5a5;
}
.ark-modal-title {
  margin: 0;
  font-size: 34px;
  font-weight: 900;
  letter-spacing: 2px;
  color: #ffffff;
}
.ark-modal-desc {
  font-size: 14px;
  font-weight: 700;
  line-height: 1.45;
  color: #e2e8f0;
}
.ark-modal-actions {
  display: flex;
  gap: 12px;
  width: 100%;
  margin-top: 4px;
}
.ark-modal-actions .ark-btn {
  flex: 1;
}

/* ---- Obelisk Ascension Victory Overlay ---- */
.ark-ascend-overlay {
  background: rgba(4, 14, 24, 0.86);
}
.ark-ascend-card {
  width: 680px;
  border: 2px solid #66f0ff;
  box-shadow: 0 16px 46px rgba(0, 0, 0, 0.75), 0 0 34px rgba(79, 232, 255, 0.36);
}
.ark-ascend-eyebrow {
  color: #fde047;
}
.ark-ascend-top {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  text-align: left;
}
.ark-rank-badge {
  width: 78px;
  height: 78px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 46px;
  font-weight: 900;
  flex-shrink: 0;
  border: 3px solid #fde047;
  background: linear-gradient(135deg, #f59e0b, #fde047);
  color: #1c1917;
  box-shadow: 0 0 22px rgba(250, 204, 21, 0.45);
}
.ark-rank-badge.rank-A {
  border-color: #5cebff;
  background: linear-gradient(135deg, #0284c7, #5cebff);
  color: #062130;
}
.ark-rank-badge.rank-B {
  border-color: #4ade80;
  background: linear-gradient(135deg, #059669, #4ade80);
  color: #052e16;
}
.ark-rank-badge.rank-C {
  border-color: #94a3b8;
  background: linear-gradient(135deg, #475569, #cbd5e1);
  color: #0f172a;
}
.ark-stats-grid {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}
.ark-stat-box {
  padding: 10px 12px;
  border-radius: 6px;
  background: rgba(10, 32, 46, 0.92);
  border: 1px solid rgba(79, 232, 255, 0.36);
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.ark-stat-label {
  font-size: 10.5px;
  font-weight: 900;
  letter-spacing: 1.1px;
  text-transform: uppercase;
  color: #88d8ed;
}
.ark-stat-val {
  font-size: 22px;
  font-weight: 900;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
}
.ark-stat-val.score {
  color: #fde047;
}
`;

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

function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

function bearingToCompassPercent(bearingDeg: number): number {
  const clamped = Math.max(-90, Math.min(90, bearingDeg));
  return Math.round(50 + clamped * (45 / 90));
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

function worldToMapCoord(
  worldX: number,
  worldZ: number,
): { readonly mx: number; readonly my: number } {
  const span = ISLAND_MAP_BOUNDS.max - ISLAND_MAP_BOUNDS.min;
  const nx = clamp01((worldX - ISLAND_MAP_BOUNDS.min) / span);
  // North (+Z) is top of the map (my = 0)
  const ny = clamp01((ISLAND_MAP_BOUNDS.max - worldZ) / span);
  return {
    mx: Math.round((12 + nx * (MAP_SIZE - 24)) * 10) / 10,
    my: Math.round((12 + ny * (MAP_SIZE - 24)) * 10) / 10,
  };
}

function buildCoastlinePoints(): string {
  const pts: string[] = [];
  const segments = 48;
  for (let i = 0; i < segments; i += 1) {
    const angle = (i / segments) * Math.PI * 2;
    const ux = Math.cos(angle);
    const uz = Math.sin(angle);
    const r = sampleCoastRadius(ux, uz);
    const { mx, my } = worldToMapCoord(ux * r, uz * r);
    pts.push(`${String(mx)},${String(my)}`);
  }
  return pts.join(" ");
}

function buildRiverPoints(): string {
  const pts: string[] = [];
  for (let x = -74; x <= 74; x += 8) {
    const z = sampleRiverCenterZ(x);
    const { mx, my } = worldToMapCoord(x, z);
    pts.push(`${String(mx)},${String(my)}`);
  }
  return pts.join(" ");
}

const CACHED_COASTLINE_POINTS = buildCoastlinePoints();
const CACHED_RIVER_POINTS = buildRiverPoints();

function createKeycap(doc: Document, label: string, inline = false): HTMLSpanElement {
  const el = doc.createElement("span");
  el.className = inline ? "ark-keycap inline" : "ark-keycap";
  el.textContent = label;
  return el;
}

type SvgTagName = "svg" | "path" | "polygon" | "polyline" | "circle" | "rect" | "line" | "g";

function createSvgElement(doc: Document, tag: SvgTagName): Element {
  if (typeof doc.createElementNS === "function") {
    return doc.createElementNS(SVG_NS, tag);
  }
  return doc.createElement("span");
}

function buildIconSvg(
  doc: Document,
  pathData: string,
  fillHex: string,
  sizePx: number,
  strokeOnly = false,
): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(sizePx));
  svg.setAttribute("height", String(sizePx));

  const path = createSvgElement(doc, "path");
  path.setAttribute("d", pathData);
  const useStroke =
    strokeOnly ||
    pathData.includes("M7.5 4.5") ||
    pathData.includes("M8 6.5") ||
    pathData.includes("M8.8 12.6");
  if (useStroke) {
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", fillHex);
    path.setAttribute("stroke-width", "2");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
  } else {
    path.setAttribute("fill", fillHex);
  }
  svg.appendChild(path);
  return svg;
}

function appendHintToken(
  doc: Document,
  parent: HTMLElement,
  useXbox: boolean,
  glyph: XboxGlyphId,
  kbKey: string,
  sizePx = 18,
): void {
  if (useXbox) {
    parent.appendChild(createXboxGlyphElement(doc, glyph, { sizePx, inline: true }));
  } else {
    parent.appendChild(createKeycap(doc, kbKey, true));
  }
}

interface VitalCellRefs {
  readonly cell: HTMLDivElement;
  readonly fill: HTMLDivElement;
  readonly num: HTMLSpanElement;
}

interface HotbarSlotRefs {
  readonly btn: HTMLButtonElement;
  readonly count: HTMLSpanElement;
  readonly iconWrap: HTMLDivElement;
  readonly label: HTMLSpanElement;
  lastToolId: ToolTierId | null;
  lastLabel: string;
  lastUnlocked: boolean | null;
  lastCount: number | null;
  lastActive: boolean | null;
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

/**
 * 10-foot Xbox TV & PC holographic Implant HUD for ARK: Survival Evolved (`ark-survival`).
 * Uses strict dirty-checking caches for zero per-frame DOM churn and zero `backdrop-filter`.
 */
export class ArkHud {
  private readonly actions: HudActions;
  private readonly styleEl: HTMLStyleElement | null;
  private readonly root: HTMLDivElement | null;

  // Vignettes
  private readonly hurtVignetteEl: HTMLDivElement | null = null;
  private readonly coldVignetteEl: HTMLDivElement | null = null;
  private readonly venomVignetteEl: HTMLDivElement | null = null;

  // Live Playing HUD
  private readonly playingHudEl: HTMLDivElement | null = null;
  private readonly clockEl: HTMLSpanElement | null = null;
  private readonly tempEl: HTMLSpanElement | null = null;
  private readonly biomeEl: HTMLSpanElement | null = null;
  private readonly obeliskDistEl: HTMLSpanElement | null = null;
  private readonly weatherChipEl: HTMLSpanElement | null = null;
  private readonly waterskinChipEl: HTMLSpanElement | null = null;
  private readonly cameraChipEl: HTMLSpanElement | null = null;
  private readonly milestoneRows: MilestoneRowRefs[] = [];
  private readonly packChipEl: HTMLSpanElement | null = null;
  private readonly armorChipEl: HTMLSpanElement | null = null;
  private readonly harvestFeedRows: HarvestFeedRowRefs[] = [];

  // Compass & Boss Bar
  private readonly compassHeadingEl: HTMLSpanElement | null = null;
  private readonly compassObeliskEl: HTMLSpanElement | null = null;
  private readonly compassBeaconEl: HTMLSpanElement | null = null;
  private readonly compassBedEl: HTMLSpanElement | null = null;
  private readonly compassDeathEl: HTMLSpanElement | null = null;
  private readonly bossBarEl: HTMLDivElement | null = null;
  private readonly bossNameEl: HTMLSpanElement | null = null;
  private readonly bossHpTextEl: HTMLSpanElement | null = null;
  private readonly bossHpFillEl: HTMLDivElement | null = null;

  // Toast
  private readonly toastEl: HTMLDivElement | null = null;

  // Dino Scan Bracket
  private readonly dinoScanEl: HTMLDivElement | null = null;
  private readonly scanNameEl: HTMLSpanElement | null = null;
  private readonly scanTagEl: HTMLSpanElement | null = null;
  private readonly scanDietEl: HTMLSpanElement | null = null;
  private readonly scanStanceChipEl: HTMLSpanElement | null = null;
  private readonly scanBolaChipEl: HTMLSpanElement | null = null;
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
  private readonly mountHpTextEl: HTMLSpanElement | null = null;
  private readonly mountHpFillEl: HTMLDivElement | null = null;
  private readonly mountStamTextEl: HTMLSpanElement | null = null;
  private readonly mountStamFillEl: HTMLDivElement | null = null;
  private readonly mountHintsEl: HTMLDivElement | null = null;

  // Center Crosshair & Prompt
  private readonly crosshairEl: HTMLDivElement | null = null;
  private readonly promptEl: HTMLDivElement | null = null;
  private readonly promptTitleEl: HTMLDivElement | null = null;
  private readonly promptPrimaryEl: HTMLDivElement | null = null;
  private readonly promptSecondaryEl: HTMLDivElement | null = null;

  // Bottom-Left Status Badges & Bottom-Right Vitals Stack
  private readonly statusBadges = new Map<StatusIconKey, HTMLDivElement>();
  private readonly vitalCells = new Map<VitalKey, VitalCellRefs>();

  // Hotbar
  private readonly hotbarSlots: HotbarSlotRefs[] = [];
  private readonly hotbarHintsEl: HTMLDivElement | null = null;

  // Title Overlay
  private readonly titleOverlayEl: HTMLDivElement | null = null;
  private readonly titleStartBtn: HTMLButtonElement | null = null;
  private readonly titleContinueBtn: HTMLButtonElement | null = null;
  private readonly titleLauncherBtn: HTMLButtonElement | null = null;
  private readonly titleHintsEl: HTMLDivElement | null = null;

  // Implant Overlay
  private readonly implantOverlayEl: HTMLDivElement | null = null;
  private readonly implantLevelEl: HTMLSpanElement | null = null;
  private readonly implantWeightEl: HTMLSpanElement | null = null;
  private readonly implantEpEl: HTMLSpanElement | null = null;
  private readonly implantStatPtsEl: HTMLSpanElement | null = null;
  private readonly implantTabBtns = new Map<ImplantTab, HTMLButtonElement>();
  private readonly implantStatBarEl: HTMLDivElement | null = null;
  private readonly implantStatBtns: HTMLButtonElement[] = [];
  private implantStatFocusIndex: number | null = 0;
  private readonly implantPouchEl: HTMLDivElement | null = null;
  private readonly implantBodyEl: HTMLDivElement | null = null;
  private readonly implantFooterEl: HTMLDivElement | null = null;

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

  // Dirty-check caches for zero per-frame DOM churn and zero hot-path allocations
  private lastInputMode: InputMode | null = null;
  private lastMode: ArkSnapshot["mode"] | null = null;
  private lastOverlay: ArkSnapshot["activeOverlay"] | null = null;
  private lastVigHurtBucket = -1;
  private lastVigCold: boolean | null = null;
  private lastVigVenom: boolean | null = null;
  private lastEnvDay = -1;
  private lastEnvMins = -1;
  private lastEnvBiome: ArkSnapshot["biome"] | null = null;
  private lastEnvTempInt = Number.NaN;
  private lastEnvTempState = -1;
  private lastEnvObDist = -1;
  private lastEnvWeather: WeatherKind | null = null;
  private lastHasWaterskin: boolean | null = null;
  private lastWaterskinCharges = -1;
  private lastCameraView: ArkSnapshot["player"]["cameraView"] | null = null;
  private lastMsSurvived: boolean | null = null;
  private lastMsMastered: boolean | null = null;
  private lastMsArtifacts = -1;
  private lastMsArtifactsReq = -1;
  private lastMsTamedCount = -1;
  private lastMsWhistle: ArkSnapshot["whistleMode"] | null = null;
  private lastMsHasArmor: boolean | null = null;
  private lastCompassYawDeg = -1;
  private lastCompassCardinal = "";
  private lastCompassObRawPct = -1;
  private lastCompassObPct = -1;
  private lastCompassObDist = -1;
  private lastCompassHasBeacon: boolean | null = null;
  private lastCompassBeaconRawPct = -1;
  private lastCompassBeaconPct = -1;
  private lastCompassBeaconDist = -1;
  private lastCompassBeaconColor = "";
  private lastCompassHasBed: boolean | null = null;
  private lastCompassBedRawPct = -1;
  private lastCompassBedPct = -1;
  private lastCompassBedDist = -1;
  private lastCompassHasDeath: boolean | null = null;
  private lastCompassDeathRawPct = -1;
  private lastCompassDeathPct = -1;
  private lastCompassDeathDist = -1;
  private lastBossActive: boolean | null = null;
  private lastBossName = "";
  private lastBossHpInt = -1;
  private lastBossMaxHpInt = -1;
  private lastToastText: string | null = null;
  private lastToastTone: string | null = null;
  private lastToastBossOffset: boolean | null = null;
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
  private lastVitalWeight = -1;
  private lastVitalMaxWeight = -1;
  private lastVitalEncumbered: boolean | null = null;
  private lastVitalInjured: boolean | null = null;
  private lastVitalLevel = -1;
  private lastVitalXpPct = -1;
  private lastVitalStatPoints = -1;
  private lastStatusCold: boolean | null = null;
  private lastStatusHot: boolean | null = null;
  private lastStatusInjured: boolean | null = null;
  private lastStatusEncumbered: boolean | null = null;
  private lastStatusFire: boolean | null = null;
  private lastStatusSheltered: boolean | null = null;
  private lastStatusVenom: boolean | null = null;
  private lastPromptKind: ArkSnapshot["prompt"]["kind"] | null = null;
  private lastPromptTitle = "";
  private lastPromptPrimary = "";
  private lastPromptSecondary: string | null = null;
  private lastPromptActiveTarget: boolean | null = null;
  private lastPromptInvalid: boolean | null = null;
  private lastPromptXbox: boolean | null = null;
  private lastTitleSig = "";
  private lastImplantSig = "";
  private lastImplantFooterMode: InputMode | null = null;
  private lastPauseGuideSig = "";
  private lastPauseFocus = -1;
  private lastAudioMuted: boolean | null = null;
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
    style.textContent = HUD_STYLES;
    const styleTarget = doc.head as HTMLElement | null;
    (styleTarget ?? container).appendChild(style);
    this.styleEl = style;

    const root = doc.createElement("div");
    root.className = "ark-hud-root";
    root.dataset["arkHud"] = "true";
    root.dataset["inputMode"] = "keyboard-mouse";
    container.appendChild(root);
    this.root = root;

    // Vignettes
    const hurtVig = doc.createElement("div");
    hurtVig.className = "ark-vignette hurt";
    hurtVig.dataset["hudField"] = "hurt-vignette";
    root.appendChild(hurtVig);
    this.hurtVignetteEl = hurtVig;

    const coldVig = doc.createElement("div");
    coldVig.className = "ark-vignette cold";
    coldVig.dataset["hudField"] = "cold-vignette";
    root.appendChild(coldVig);
    this.coldVignetteEl = coldVig;

    const venomVig = doc.createElement("div");
    venomVig.className = "ark-vignette venom";
    venomVig.dataset["hudField"] = "venom-vignette";
    root.appendChild(venomVig);
    this.venomVignetteEl = venomVig;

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
    this.packChipEl = playing.packChip;
    this.armorChipEl = playing.armorChip;
    this.compassHeadingEl = playing.compassHeading;
    this.compassObeliskEl = playing.compassObelisk;
    this.compassBeaconEl = playing.compassBeacon;
    this.compassBedEl = playing.compassBed;
    this.compassDeathEl = playing.compassDeath;
    this.bossBarEl = playing.bossBar;
    this.bossNameEl = playing.bossName;
    this.bossHpTextEl = playing.bossHpText;
    this.bossHpFillEl = playing.bossHpFill;
    this.toastEl = playing.toast;
    this.dinoScanEl = playing.dinoScan;
    this.scanNameEl = playing.scanName;
    this.scanTagEl = playing.scanTag;
    this.scanDietEl = playing.scanDiet;
    this.scanStanceChipEl = playing.scanStanceChip;
    this.scanBolaChipEl = playing.scanBolaChip;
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
    this.mountHpTextEl = playing.mountHpText;
    this.mountHpFillEl = playing.mountHpFill;
    this.mountStamTextEl = playing.mountStamText;
    this.mountStamFillEl = playing.mountStamFill;
    this.mountHintsEl = playing.mountHints;
    this.crosshairEl = playing.crosshair;
    this.promptEl = playing.prompt;
    this.promptTitleEl = playing.promptTitle;
    this.promptPrimaryEl = playing.promptPrimary;
    this.promptSecondaryEl = playing.promptSecondary;
    this.hotbarHintsEl = playing.hotbarHints;

    // Overlays
    const titleLayer = this.buildTitleOverlay(doc);
    root.appendChild(titleLayer.overlay);
    this.titleOverlayEl = titleLayer.overlay;
    this.titleStartBtn = titleLayer.startBtn;
    this.titleContinueBtn = titleLayer.continueBtn;
    this.titleLauncherBtn = titleLayer.launcherBtn;
    this.titleHintsEl = titleLayer.hints;

    const implantLayer = this.buildImplantOverlay(doc);
    root.appendChild(implantLayer.overlay);
    this.implantOverlayEl = implantLayer.overlay;
    this.implantLevelEl = implantLayer.levelEl;
    this.implantWeightEl = implantLayer.weightEl;
    this.implantEpEl = implantLayer.epEl;
    this.implantStatPtsEl = implantLayer.statPtsEl;
    this.implantStatBarEl = implantLayer.statBarEl;
    this.implantPouchEl = implantLayer.pouchEl;
    this.implantBodyEl = implantLayer.bodyEl;
    this.implantFooterEl = implantLayer.footerEl;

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
    readonly toast: HTMLDivElement;
    readonly dinoScan: HTMLDivElement;
    readonly scanName: HTMLSpanElement;
    readonly scanTag: HTMLSpanElement;
    readonly scanDiet: HTMLSpanElement;
    readonly scanStanceChip: HTMLSpanElement;
    readonly scanBolaChip: HTMLSpanElement;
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
    readonly mountHpText: HTMLSpanElement;
    readonly mountHpFill: HTMLDivElement;
    readonly mountStamText: HTMLSpanElement;
    readonly mountStamFill: HTMLDivElement;
    readonly mountHints: HTMLDivElement;
    readonly crosshair: HTMLDivElement;
    readonly prompt: HTMLDivElement;
    readonly promptTitle: HTMLDivElement;
    readonly promptPrimary: HTMLDivElement;
    readonly promptSecondary: HTMLDivElement;
    readonly hotbarHints: HTMLDivElement;
  } {
    const layer = doc.createElement("div");
    layer.className = "ark-playing-hud";
    layer.dataset["hud"] = "playing";

    // Top-Left: Environment, Milestones & Stacked Harvest Feed
    const topLeft = doc.createElement("div");
    topLeft.className = "ark-top-left";

    const envCard = doc.createElement("div");
    envCard.className = "ark-panel ark-env-card";

    const envTop = doc.createElement("div");
    envTop.className = "ark-env-row";
    const clock = doc.createElement("span");
    clock.className = "ark-clock-text";
    clock.dataset["hudField"] = "clock";
    clock.textContent = "Day 1 · 8:30 AM";
    const temp = doc.createElement("span");
    temp.className = "ark-temp-pill";
    temp.dataset["hudField"] = "temp";
    temp.textContent = "24°C";
    envTop.appendChild(clock);
    envTop.appendChild(temp);

    const envBot = doc.createElement("div");
    envBot.className = "ark-env-row";
    const biome = doc.createElement("span");
    biome.className = "ark-biome-text";
    biome.dataset["hudField"] = "biome";
    biome.textContent = "South Beach";
    const obeliskDist = doc.createElement("span");
    obeliskDist.className = "ark-obelisk-dist";
    obeliskDist.dataset["hudField"] = "obelisk-dist";
    obeliskDist.textContent = "▲ Obelisk 134m";
    envBot.appendChild(biome);
    envBot.appendChild(obeliskDist);

    const envChips = doc.createElement("div");
    envChips.className = "ark-env-chips";
    const weatherChip = doc.createElement("span");
    weatherChip.className = "ark-mini-chip";
    weatherChip.dataset["hudField"] = "weather-chip";
    weatherChip.textContent = WEATHER_LABELS.clear;
    const waterskinChip = doc.createElement("span");
    waterskinChip.className = "ark-mini-chip waterskin";
    waterskinChip.dataset["hudField"] = "waterskin-chip";
    waterskinChip.style.display = "none";
    const cameraChip = doc.createElement("span");
    cameraChip.className = "ark-mini-chip camera";
    cameraChip.dataset["hudField"] = "camera-chip";
    cameraChip.textContent = "3RD PERSON";
    cameraChip.style.display = "none";
    envChips.appendChild(weatherChip);
    envChips.appendChild(waterskinChip);
    envChips.appendChild(cameraChip);

    envCard.appendChild(envTop);
    envCard.appendChild(envBot);
    envCard.appendChild(envChips);
    topLeft.appendChild(envCard);

    const milestonesCard = doc.createElement("div");
    milestonesCard.className = "ark-panel ark-milestones-card";
    milestonesCard.dataset["hudField"] = "milestones";

    const msHead = doc.createElement("div");
    msHead.className = "ark-milestones-head";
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
      row.className = "ark-milestone-row";
      const check = doc.createElement("span");
      check.className = "ark-milestone-check";
      check.textContent = "○";
      const text = doc.createElement("span");
      text.textContent = label;
      row.appendChild(check);
      row.appendChild(text);
      milestonesCard.appendChild(row);
      this.milestoneRows.push({ row, check, text });
    }

    const packRow = doc.createElement("div");
    packRow.className = "ark-pack-row";
    const packChip = doc.createElement("span");
    packChip.className = "ark-mini-chip";
    packChip.style.display = "none";
    const armorChip = doc.createElement("span");
    armorChip.className = "ark-mini-chip armor";
    armorChip.textContent = "HIDE ARMOR -35%";
    armorChip.style.display = "none";
    packRow.appendChild(packChip);
    packRow.appendChild(armorChip);
    milestonesCard.appendChild(packRow);

    topLeft.appendChild(milestonesCard);

    // Pooled Left-Side Harvest & Event Feed (5 fixed DOM nodes, zero churn)
    const harvestFeed = doc.createElement("div");
    harvestFeed.className = "ark-harvest-feed";
    harvestFeed.dataset["hudField"] = "harvest-feed";
    for (let i = 0; i < MAX_HARVEST_FEED_ROWS; i += 1) {
      const el = doc.createElement("div");
      el.className = "ark-feed-row";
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
    compassWrap.className = "ark-panel ark-compass-wrap";
    compassWrap.dataset["hudField"] = "compass";

    const compassHead = doc.createElement("div");
    compassHead.className = "ark-compass-head";
    const compassHeading = doc.createElement("span");
    compassHeading.textContent = "N · 000°";
    const compassLegend = doc.createElement("span");
    compassLegend.textContent = "▲ OBELISK   ◆ BEACON   ⌂ CAMP";
    compassHead.appendChild(compassHeading);
    compassHead.appendChild(compassLegend);

    const compassTrack = doc.createElement("div");
    compassTrack.className = "ark-compass-track";
    const centerTick = doc.createElement("div");
    centerTick.className = "ark-compass-center-tick";
    compassTrack.appendChild(centerTick);

    const compassObelisk = doc.createElement("span");
    compassObelisk.className = "ark-compass-marker obelisk visible";
    compassObelisk.dataset["compassMarker"] = "obelisk";
    compassObelisk.textContent = "▲ 134m";
    const compassBeacon = doc.createElement("span");
    compassBeacon.className = "ark-compass-marker beacon";
    compassBeacon.dataset["compassMarker"] = "beacon";
    const compassBed = doc.createElement("span");
    compassBed.className = "ark-compass-marker bed";
    compassBed.dataset["compassMarker"] = "bed";
    const compassDeath = doc.createElement("span");
    compassDeath.className = "ark-compass-marker death";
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
    bossBar.className = "ark-boss-bar";
    bossBar.dataset["hudField"] = "boss-bar";
    const bossHead = doc.createElement("div");
    bossHead.className = "ark-boss-head";
    const bossName = doc.createElement("span");
    bossName.className = "ark-boss-name";
    bossName.textContent = "ALPHA REX OBELISK GUARDIAN";
    const bossHpText = doc.createElement("span");
    bossHpText.className = "ark-boss-hp";
    bossHpText.textContent = "1150 / 1150";
    bossHead.appendChild(bossName);
    bossHead.appendChild(bossHpText);
    const bossTrack = doc.createElement("div");
    bossTrack.className = "ark-boss-track";
    const bossHpFill = doc.createElement("div");
    bossHpFill.className = "ark-boss-fill";
    bossTrack.appendChild(bossHpFill);
    bossBar.appendChild(bossHead);
    bossBar.appendChild(bossTrack);
    layer.appendChild(bossBar);

    // Toast Notification
    const toast = doc.createElement("div");
    toast.className = "ark-toast";
    toast.dataset["hudField"] = "toast";
    layer.appendChild(toast);

    // Compact Right-Side Dino Scan Bracket (Never Obstructs Center Obelisk Spire)
    const dinoScan = doc.createElement("div");
    dinoScan.className = "ark-panel ark-dino-scan";
    dinoScan.dataset["hudField"] = "dino-scan";

    const scanHead = doc.createElement("div");
    scanHead.className = "ark-scan-head";
    const scanName = doc.createElement("span");
    scanName.className = "ark-scan-name";
    const scanBadges = doc.createElement("span");
    scanBadges.className = "ark-scan-badges";
    const scanTag = doc.createElement("span");
    scanTag.className = "ark-scan-tag";
    scanBadges.appendChild(scanTag);
    scanHead.appendChild(scanName);
    scanHead.appendChild(scanBadges);
    dinoScan.appendChild(scanHead);

    const scanSub = doc.createElement("div");
    scanSub.className = "ark-scan-sub";
    const scanDiet = doc.createElement("span");
    scanDiet.className = "ark-scan-diet";
    const scanExtra = doc.createElement("span");
    scanExtra.className = "ark-scan-extra";
    const scanStanceChip = doc.createElement("span");
    scanStanceChip.className = "ark-scan-chip stance";
    scanStanceChip.dataset["scanField"] = "stance";
    const scanBolaChip = doc.createElement("span");
    scanBolaChip.className = "ark-scan-chip bola";
    scanBolaChip.dataset["scanField"] = "bola";
    scanExtra.appendChild(scanStanceChip);
    scanExtra.appendChild(scanBolaChip);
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
    mountCard.className = "ark-panel ark-mount-card";
    mountCard.dataset["hudField"] = "mount-vitals";

    const mountHead = doc.createElement("div");
    mountHead.className = "ark-mount-head";
    const mountKicker = doc.createElement("span");
    mountKicker.className = "ark-mount-kicker";
    mountKicker.textContent = "MOUNTED";
    const mountName = doc.createElement("span");
    mountName.className = "ark-mount-name";
    mountHead.appendChild(mountKicker);
    mountHead.appendChild(mountName);

    const mountHpBar = this.createBarRow(doc, "MOUNT HP", "hp");
    const mountStamBar = this.createBarRow(doc, "STAMINA", "stamina");
    const mountHints = doc.createElement("div");
    mountHints.className = "ark-mount-hints";

    mountCard.appendChild(mountHead);
    mountCard.appendChild(mountHpBar.row);
    mountCard.appendChild(mountStamBar.row);
    mountCard.appendChild(mountHints);
    layer.appendChild(mountCard);

    // Center Crosshair
    const crosshair = doc.createElement("div");
    crosshair.className = "ark-crosshair";
    crosshair.dataset["hudField"] = "crosshair";
    const dot = doc.createElement("div");
    dot.className = "ark-crosshair-dot";
    crosshair.appendChild(dot);
    layer.appendChild(crosshair);

    // Context Interact Prompt
    const prompt = doc.createElement("div");
    prompt.className = "ark-panel ark-prompt-pill";
    prompt.dataset["hudField"] = "prompt";
    const promptTitle = doc.createElement("div");
    promptTitle.className = "ark-prompt-title";
    const promptPrimary = doc.createElement("div");
    promptPrimary.className = "ark-prompt-line";
    const promptSecondary = doc.createElement("div");
    promptSecondary.className = "ark-prompt-line secondary hidden";
    prompt.appendChild(promptTitle);
    prompt.appendChild(promptPrimary);
    prompt.appendChild(promptSecondary);
    layer.appendChild(prompt);

    // Bottom-Left Canonical Status Effects Strip
    const statusStrip = doc.createElement("div");
    statusStrip.className = "ark-status-strip";
    statusStrip.dataset["hudField"] = "status-alerts";
    const statusOrder: readonly StatusIconKey[] = [
      "cold",
      "hot",
      "injured",
      "encumbered",
      "venom",
      "fire",
      "shelter",
    ];
    for (const key of statusOrder) {
      const spec = STATUS_ICON_SPECS[key];
      const badge = doc.createElement("div");
      badge.className = `ark-status-badge ${key}`;
      badge.dataset["statusIcon"] = key;
      badge.appendChild(buildIconSvg(doc, spec.path, spec.color, 22, Boolean(spec.stroke)));
      const lbl = doc.createElement("span");
      lbl.className = "ark-status-label";
      lbl.textContent = spec.label;
      badge.appendChild(lbl);
      statusStrip.appendChild(badge);
      this.statusBadges.set(key, badge);
    }
    layer.appendChild(statusStrip);

    // Bottom-Right Canonical ARK Vertical 6-Icon Vitals Stack
    const vitalsDock = doc.createElement("div");
    vitalsDock.className = "ark-vitals-dock";

    const vitalsStack = doc.createElement("div");
    vitalsStack.className = "ark-vitals-stack";
    vitalsStack.dataset["hudField"] = "vitals";

    for (const key of VITAL_ORDER) {
      const row = doc.createElement("div");
      row.className = "ark-vital-row";
      row.dataset["vital"] = key;

      const num = doc.createElement("span");
      num.className = "ark-vital-num";
      num.textContent = key === "xp" ? "LV 1" : key === "weight" ? "0/180" : "100";

      const cell = doc.createElement("div");
      cell.className = "ark-vital-cell";

      const fill = doc.createElement("div");
      fill.className = `ark-vital-fill ${key}`;

      const iconWrap = doc.createElement("div");
      iconWrap.className = "ark-vital-icon";
      iconWrap.appendChild(buildIconSvg(doc, VITAL_ICON_PATHS[key], "#ffffff", 19));

      cell.appendChild(fill);
      cell.appendChild(iconWrap);
      row.appendChild(num);
      row.appendChild(cell);
      vitalsStack.appendChild(row);
      this.vitalCells.set(key, { cell, fill, num });
    }

    vitalsDock.appendChild(vitalsStack);
    layer.appendChild(vitalsDock);

    // Bottom-Center 7-Slot Hotbar (Slots 1–7 including Bola)
    const hotbarDock = doc.createElement("div");
    hotbarDock.className = "ark-hotbar-dock";

    const hotbarRow = doc.createElement("div");
    hotbarRow.className = "ark-hotbar-row";
    hotbarRow.dataset["hudField"] = "hotbar";

    for (let i = 0; i < HOTBAR_SLOT_COUNT; i += 1) {
      const slotBtn = doc.createElement("button");
      slotBtn.type = "button";
      slotBtn.tabIndex = -1;
      slotBtn.className = "ark-slot";
      slotBtn.dataset["hotbarSlot"] = String(i);
      slotBtn.dataset["active"] = i === 0 ? "true" : "false";

      const idxEl = doc.createElement("span");
      idxEl.className = "ark-slot-idx";
      idxEl.textContent = String(i + 1);

      const countEl = doc.createElement("span");
      countEl.className = "ark-slot-count";

      const iconWrap = doc.createElement("div");
      iconWrap.className = "ark-slot-svg";

      const labelEl = doc.createElement("span");
      labelEl.className = "ark-slot-label";

      const barEl = doc.createElement("span");
      barEl.className = "ark-slot-bar";

      slotBtn.appendChild(idxEl);
      slotBtn.appendChild(countEl);
      slotBtn.appendChild(iconWrap);
      slotBtn.appendChild(labelEl);
      slotBtn.appendChild(barEl);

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
        lastToolId: null,
        lastLabel: "",
        lastUnlocked: null,
        lastCount: null,
        lastActive: null,
      });
    }

    const hotbarHints = doc.createElement("div");
    hotbarHints.className = "ark-hotbar-hints";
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
      toast,
      dinoScan,
      scanName,
      scanTag,
      scanDiet,
      scanStanceChip,
      scanBolaChip,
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
      mountHpText: mountHpBar.valueEl,
      mountHpFill: mountHpBar.fillEl,
      mountStamText: mountStamBar.valueEl,
      mountStamFill: mountStamBar.fillEl,
      mountHints,
      crosshair,
      prompt,
      promptTitle,
      promptPrimary,
      promptSecondary,
      hotbarHints,
    };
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
    row.className = "ark-bar-row";

    const meta = doc.createElement("div");
    meta.className = "ark-bar-meta";
    const lbl = doc.createElement("span");
    lbl.textContent = label;
    const valueEl = doc.createElement("span");
    meta.appendChild(lbl);
    meta.appendChild(valueEl);

    const track = doc.createElement("div");
    track.className = "ark-bar-track";
    const fillEl = doc.createElement("div");
    fillEl.className = `ark-bar-fill ${fillVariant}`;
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
    overlay.className = "ark-overlay ark-title-overlay";
    overlay.dataset["overlay"] = "title";

    const header = doc.createElement("div");
    header.className = "ark-panel ark-title-header";

    const eyebrow = doc.createElement("div");
    eyebrow.className = "ark-title-eyebrow";
    eyebrow.textContent = "THE ISLAND · SURVIVAL · TAMING · ASCENSION";

    const mainTitle = doc.createElement("h1");
    mainTitle.className = "ark-title-main";
    mainTitle.textContent = GAME_TITLE.toUpperCase();

    const subtitle = doc.createElement("div");
    subtitle.className = "ark-title-sub";
    subtitle.textContent = "Harvest · Craft · Tame Dinosaurs · Defeat the Obelisk Guardian";

    header.appendChild(eyebrow);
    header.appendChild(mainTitle);
    header.appendChild(subtitle);
    overlay.appendChild(header);

    const bottom = doc.createElement("div");
    bottom.className = "ark-title-bottom";

    const btnRow = doc.createElement("div");
    btnRow.className = "ark-title-actions";

    const startBtn = doc.createElement("button");
    startBtn.type = "button";
    startBtn.tabIndex = -1;
    startBtn.className = "ark-btn primary selected";
    startBtn.dataset["titleOption"] = "0";
    startBtn.dataset["titleAction"] = "start-new";
    startBtn.textContent = "Wake on The Island";
    startBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onStartNew();
    });

    const continueBtn = doc.createElement("button");
    continueBtn.type = "button";
    continueBtn.tabIndex = -1;
    continueBtn.className = "ark-btn ark-title-btn-hidden";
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
    launcherBtn.className = "ark-btn";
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
    hints.className = "ark-title-hints";
    hints.dataset["titleField"] = "hints";

    bottom.appendChild(btnRow);
    bottom.appendChild(hints);
    overlay.appendChild(bottom);

    return { overlay, startBtn, continueBtn, launcherBtn, hints };
  }

  private buildImplantOverlay(doc: Document): {
    readonly overlay: HTMLDivElement;
    readonly levelEl: HTMLSpanElement;
    readonly weightEl: HTMLSpanElement;
    readonly epEl: HTMLSpanElement;
    readonly statPtsEl: HTMLSpanElement;
    readonly statBarEl: HTMLDivElement;
    readonly pouchEl: HTMLDivElement;
    readonly bodyEl: HTMLDivElement;
    readonly footerEl: HTMLDivElement;
  } {
    const overlay = doc.createElement("div");
    overlay.className = "ark-overlay ark-implant-overlay";
    overlay.dataset["overlay"] = "implant";

    const shell = doc.createElement("div");
    shell.className = "ark-panel ark-implant-shell";

    const top = doc.createElement("div");
    top.className = "ark-implant-top";

    const brand = doc.createElement("div");
    brand.className = "ark-implant-brand";
    const diamond = doc.createElement("div");
    diamond.className = "ark-implant-diamond";
    const title = doc.createElement("div");
    title.className = "ark-implant-title";
    title.textContent = "SPECIMEN IMPLANT";
    brand.appendChild(diamond);
    brand.appendChild(title);

    const stats = doc.createElement("div");
    stats.className = "ark-implant-stats";

    const levelEl = doc.createElement("span");
    levelEl.className = "ark-implant-pill";
    levelEl.dataset["implantField"] = "level";
    levelEl.textContent = "SURVIVOR LV 1 · XP 0/60";

    const weightEl = doc.createElement("span");
    weightEl.className = "ark-implant-pill";
    weightEl.dataset["implantField"] = "weight";
    weightEl.textContent = "WT 0/180";

    const epEl = doc.createElement("span");
    epEl.className = "ark-implant-pill ep";
    epEl.dataset["implantField"] = "ep";
    epEl.textContent = "6 EP";

    const statPtsEl = doc.createElement("span");
    statPtsEl.className = "ark-implant-pill stat-pts";
    statPtsEl.dataset["implantField"] = "stat-points";
    statPtsEl.style.display = "none";

    const closeBtn = doc.createElement("button");
    closeBtn.type = "button";
    closeBtn.tabIndex = -1;
    closeBtn.className = "ark-btn ark-implant-close";
    closeBtn.dataset["implantAction"] = "close";
    closeBtn.textContent = "Close";
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onCloseImplant();
    });

    stats.appendChild(levelEl);
    stats.appendChild(weightEl);
    stats.appendChild(epEl);
    stats.appendChild(statPtsEl);
    stats.appendChild(closeBtn);
    top.appendChild(brand);
    top.appendChild(stats);
    shell.appendChild(top);

    const tabsRow = doc.createElement("div");
    tabsRow.className = "ark-implant-tabs";
    for (const tab of IMPLANT_TABS) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "ark-tab-btn";
      btn.dataset["implantTab"] = tab.id;
      btn.textContent = tab.label;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onSelectImplantTab(tab.id);
      });
      tabsRow.appendChild(btn);
      this.implantTabBtns.set(tab.id, btn);
    }
    shell.appendChild(tabsRow);

    const statBarEl = doc.createElement("div");
    statBarEl.className = "ark-stat-alloc-bar";
    statBarEl.dataset["implantField"] = "stats";
    shell.appendChild(statBarEl);

    const pouchEl = doc.createElement("div");
    pouchEl.className = "ark-pouch-bar";
    pouchEl.dataset["implantField"] = "resources";
    shell.appendChild(pouchEl);

    const bodyEl = doc.createElement("div");
    bodyEl.className = "ark-implant-body";
    bodyEl.dataset["implantField"] = "body";
    shell.appendChild(bodyEl);

    const footerEl = doc.createElement("div");
    footerEl.className = "ark-implant-footer";
    shell.appendChild(footerEl);

    overlay.appendChild(shell);
    return { overlay, levelEl, weightEl, epEl, statPtsEl, statBarEl, pouchEl, bodyEl, footerEl };
  }

  private buildPauseOverlay(doc: Document): {
    readonly overlay: HTMLDivElement;
    readonly sub: HTMLDivElement;
    readonly audioBtn: HTMLButtonElement;
    readonly ctrlList: HTMLDivElement;
    readonly tipList: HTMLDivElement;
  } {
    const overlay = doc.createElement("div");
    overlay.className = "ark-overlay ark-pause-overlay";
    overlay.dataset["overlay"] = "paused";

    const header = doc.createElement("div");
    header.className = "ark-pause-header";
    const spacer = doc.createElement("div");
    spacer.className = "ark-pause-spacer";

    const headCenter = doc.createElement("div");
    headCenter.className = "ark-pause-head-center";
    const title = doc.createElement("h2");
    title.className = "ark-pause-title";
    title.textContent = "PAUSED";
    const sub = doc.createElement("div");
    sub.className = "ark-pause-sub";
    sub.textContent = "DAY 1 · SOUTH BEACH · LV 1";
    headCenter.appendChild(title);
    headCenter.appendChild(sub);

    const audioBtn = doc.createElement("button");
    audioBtn.type = "button";
    audioBtn.tabIndex = 0;
    audioBtn.className = "ark-btn ark-pause-audio-btn";
    audioBtn.dataset["pauseAction"] = "toggle-audio";
    audioBtn.appendChild(buildIconSvg(doc, AUDIO_ON_ICON_PATH, "#8cefff", 15));
    const audioBtnLabel = doc.createElement("span");
    audioBtnLabel.textContent = "AUDIO: ON";
    audioBtn.appendChild(audioBtnLabel);
    audioBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onToggleAudioMute();
    });

    header.appendChild(spacer);
    header.appendChild(headCenter);
    header.appendChild(audioBtn);
    overlay.appendChild(header);

    const cards = doc.createElement("div");
    cards.className = "ark-pause-cards";

    const ctrlCard = doc.createElement("div");
    ctrlCard.className = "ark-panel ark-guide-card";
    ctrlCard.dataset["pauseControlsCard"] = "true";
    const ctrlTitle = doc.createElement("div");
    ctrlTitle.className = "ark-guide-title";
    ctrlTitle.textContent = "CONTROLS";
    const ctrlList = doc.createElement("div");
    ctrlList.className = "ark-ctrl-list";
    ctrlCard.appendChild(ctrlTitle);
    ctrlCard.appendChild(ctrlList);

    const tipsCard = doc.createElement("div");
    tipsCard.className = "ark-panel ark-guide-card";
    tipsCard.dataset["pauseTipsCard"] = "true";
    const tipsTitle = doc.createElement("div");
    tipsTitle.className = "ark-guide-title";
    tipsTitle.textContent = "SURVIVAL & TAMING TIPS";
    const tipList = doc.createElement("div");
    tipList.className = "ark-tip-list";
    tipsCard.appendChild(tipsTitle);
    tipsCard.appendChild(tipList);

    cards.appendChild(ctrlCard);
    cards.appendChild(tipsCard);
    overlay.appendChild(cards);

    const btnRow = doc.createElement("div");
    btnRow.className = "ark-pause-actions";

    const defs: readonly { readonly label: string; readonly fn: () => void }[] = [
      {
        label: "Resume",
        fn: () => {
          this.actions.onResume();
        },
      },
      {
        label: "Restart Island",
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
      btn.className = i === 0 ? "ark-btn primary" : "ark-btn";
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
    overlay.className = "ark-overlay ark-death-overlay";
    overlay.dataset["overlay"] = "dead";

    const card = doc.createElement("div");
    card.className = "ark-panel ark-modal-card ark-death-card";

    const eyebrow = doc.createElement("div");
    eyebrow.className = "ark-modal-eyebrow";
    eyebrow.textContent = "IMPLANT VITALS FLATLINED";

    const title = doc.createElement("h2");
    title.className = "ark-modal-title";
    title.textContent = "YOU DIED";

    const desc = doc.createElement("div");
    desc.className = "ark-modal-desc";
    desc.textContent =
      "Your dropped materials glow beneath a green Death Beacon. Respawn and reclaim them!";

    const actionsRow = doc.createElement("div");
    actionsRow.className = "ark-modal-actions";

    const respawnBtn = doc.createElement("button");
    respawnBtn.type = "button";
    respawnBtn.tabIndex = -1;
    respawnBtn.className = "ark-btn danger selected";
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
    launcherBtn.className = "ark-btn";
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
    overlay.className = "ark-overlay ark-ascend-overlay";
    overlay.dataset["overlay"] = "ascended";

    const card = doc.createElement("div");
    card.className = "ark-panel ark-modal-card ark-ascend-card";

    const top = doc.createElement("div");
    top.className = "ark-ascend-top";

    const titleWrap = doc.createElement("div");
    const eyebrow = doc.createElement("div");
    eyebrow.className = "ark-modal-eyebrow ark-ascend-eyebrow";
    eyebrow.textContent = "OBELISK TRIBUTE ACCEPTED · SURVIVOR ASCENDED";
    const title = doc.createElement("h2");
    title.className = "ark-modal-title";
    title.textContent = "THE ISLAND CONQUERED";
    const desc = doc.createElement("div");
    desc.className = "ark-modal-desc";
    desc.textContent =
      "All 3 Artifacts aligned with the Alien Obelisk. Continue in Endless Sandbox or begin a fresh expedition.";
    titleWrap.appendChild(eyebrow);
    titleWrap.appendChild(title);
    titleWrap.appendChild(desc);

    const rankEl = doc.createElement("div");
    rankEl.className = "ark-rank-badge";
    rankEl.dataset["ascendField"] = "rank";
    rankEl.textContent = "A";

    top.appendChild(titleWrap);
    top.appendChild(rankEl);
    card.appendChild(top);

    const statsGrid = doc.createElement("div");
    statsGrid.className = "ark-stats-grid";

    const makeStat = (label: string, field: string, isScore = false): HTMLDivElement => {
      const box = doc.createElement("div");
      box.className = "ark-stat-box";
      const lbl = doc.createElement("span");
      lbl.className = "ark-stat-label";
      lbl.textContent = label;
      const val = doc.createElement("div");
      val.className = isScore ? "ark-stat-val score" : "ark-stat-val";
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
    actionsRow.className = "ark-modal-actions";

    const continueBtn = doc.createElement("button");
    continueBtn.type = "button";
    continueBtn.tabIndex = -1;
    continueBtn.className = "ark-btn gold selected";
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
    newBtn.className = "ark-btn primary";
    newBtn.dataset["ascendAction"] = "new-run";
    newBtn.dataset["ascendOption"] = "1";
    newBtn.textContent = "New Island Run";
    newBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.actions.onStartNew();
    });

    const launcherBtn = doc.createElement("button");
    launcherBtn.type = "button";
    launcherBtn.tabIndex = -1;
    launcherBtn.className = "ark-btn";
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

  resize(fittedWidth: number, fittedHeight: number): void {
    if (this.disposed || !this.root) {
      return;
    }
    const scaleX = fittedWidth / LOGICAL_W;
    const scaleY = fittedHeight / LOGICAL_H;
    const scale = Math.max(0.25, Math.min(scaleX, scaleY));
    this.root.style.transform = `translate(-50%, -50%) scale(${String(scale)})`;
  }

  /**
   * Highlights the focused Survivor Attribute `+STAT` button inside the Implant overlay
   * for Xbox Gamepad & Keyboard stat point allocation.
   */
  setImplantStatFocus(index: number | null): void {
    const count = ALL_PLAYER_STATS.length;
    const normalized =
      index === null
        ? null
        : Number.isFinite(index)
          ? ((Math.trunc(index) % count) + count) % count
          : 0;
    if (normalized === this.implantStatFocusIndex) {
      return;
    }
    this.implantStatFocusIndex = normalized;
    for (let i = 0; i < this.implantStatBtns.length; i += 1) {
      const btn = this.implantStatBtns[i];
      if (!btn) continue;
      const isFocused = !btn.disabled && normalized === i;
      btn.classList.toggle("focused", isFocused);
      btn.dataset["focused"] = isFocused ? "true" : "false";
    }
  }

  update(
    snapshot: ArkSnapshot,
    inputMode: InputMode,
    menuFocusIndex = 0,
    audioMuted = false,
  ): void {
    if (this.disposed || !this.root) {
      return;
    }

    const useXbox = inputMode === "xbox";
    if (this.lastInputMode !== inputMode) {
      this.lastInputMode = inputMode;
      this.root.dataset["inputMode"] = inputMode;
      this.renderTitleHints(useXbox);
      this.renderHotbarHints(useXbox);
    }

    // 1. Layer visibility diff
    if (snapshot.mode !== this.lastMode || snapshot.activeOverlay !== this.lastOverlay) {
      this.lastMode = snapshot.mode;
      this.lastOverlay = snapshot.activeOverlay;
      const inPlaying = snapshot.mode === "playing";
      const showLiveHud = inPlaying && snapshot.activeOverlay === "none";

      this.playingHudEl?.classList.toggle("visible", showLiveHud);
      this.titleOverlayEl?.classList.toggle("visible", snapshot.mode === "title");
      this.implantOverlayEl?.classList.toggle(
        "visible",
        inPlaying && snapshot.activeOverlay === "implant",
      );
      this.pauseOverlayEl?.classList.toggle("visible", snapshot.mode === "paused");
      this.deathOverlayEl?.classList.toggle("visible", snapshot.mode === "dead");
      this.ascendOverlayEl?.classList.toggle("visible", snapshot.mode === "ascended");
    }

    // 2. Full-screen vignettes
    this.updateVignettes(snapshot);

    // 3. Mode-specific updates
    if (snapshot.mode === "title") {
      this.updateTitleOverlay(snapshot, menuFocusIndex);
      return;
    }

    if (snapshot.mode === "paused") {
      this.updatePauseOverlay(snapshot, useXbox, menuFocusIndex, audioMuted);
      return;
    }

    if (snapshot.mode === "dead") {
      this.updateDeathOverlay(snapshot, menuFocusIndex);
      return;
    }

    if (snapshot.mode === "ascended") {
      this.updateAscendOverlay(snapshot, menuFocusIndex);
      return;
    }

    if (snapshot.activeOverlay === "implant") {
      this.updateImplantOverlay(snapshot, inputMode);
      return;
    }

    // Live gameplay HUD
    this.updateEnvironmentCard(snapshot);
    this.updateMilestones(snapshot);
    this.updateHarvestFeed(snapshot);
    this.updateCompass(snapshot);
    this.updateBossBar(snapshot);
    this.updateToast(snapshot);
    this.updateMountVitals(snapshot, useXbox);
    this.updateDinoScan(snapshot);
    this.updateVitals(snapshot);
    this.updateHotbar(snapshot);
    this.updatePromptAndCrosshair(snapshot, useXbox);
  }

  private updateVignettes(snapshot: ArkSnapshot): void {
    const inPlay = snapshot.mode === "playing";
    const hurtBucket = inPlay ? Math.round(clamp01(snapshot.player.hurtFlash) * 20) : 0;
    const coldOn = inPlay && snapshot.player.isCold;
    const venomOn = inPlay && snapshot.player.venomTimer > 0;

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
  }

  private updateEnvironmentCard(snapshot: ArkSnapshot): void {
    const p = snapshot.player;
    const mins = Math.floor(snapshot.timeMinutes);
    const tempInt = Math.round(p.temperatureC);
    const tempState = p.isCold ? 1 : p.isHot ? 3 : p.nearFire ? 2 : 0;
    const obDist = computeDistanceMeters(p.x, p.z, OBELISK_POS.x, OBELISK_POS.z);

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
              ? "ark-temp-pill cold"
              : tempState === 3
                ? "ark-temp-pill hot"
                : tempState === 2
                  ? "ark-temp-pill warm"
                  : "ark-temp-pill";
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
            ? "ark-mini-chip weather-rain"
            : snapshot.weather === "fog"
              ? "ark-mini-chip weather-fog"
              : "ark-mini-chip";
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
  }

  private updateMilestones(snapshot: ArkSnapshot): void {
    const ms = snapshot.milestones;
    let tamedCount = 0;
    const dinos = snapshot.dinos;
    for (let i = 0; i < dinos.length; i += 1) {
      const d = dinos[i];
      if (d && d.tamed && d.aiState !== "dead") {
        tamedCount += 1;
      }
    }

    const hasArmor = snapshot.player.hasHideArmor;
    if (
      ms.survivedBuilt === this.lastMsSurvived &&
      ms.masteredBeasts === this.lastMsMastered &&
      ms.artifactsCollected === this.lastMsArtifacts &&
      ms.artifactsRequired === this.lastMsArtifactsReq &&
      tamedCount === this.lastMsTamedCount &&
      snapshot.whistleMode === this.lastMsWhistle &&
      hasArmor === this.lastMsHasArmor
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

    if (hasArmor !== this.lastMsHasArmor) {
      this.lastMsHasArmor = hasArmor;
      if (this.armorChipEl) {
        this.armorChipEl.style.display = hasArmor ? "inline-block" : "none";
      }
    }
  }

  private updateHarvestFeed(snapshot: ArkSnapshot): void {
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

      const alphaBucket = Math.round(clamp01(item.remaining) * 10);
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

  private updateCompass(snapshot: ArkSnapshot): void {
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

    const obBearing = computeRelativeBearingDeg(p.x, p.z, p.yaw, OBELISK_POS.x, OBELISK_POS.z);
    const obDist = computeDistanceMeters(p.x, p.z, OBELISK_POS.x, OBELISK_POS.z);
    const obRawPct = bearingToCompassPercent(obBearing);
    if (obDist !== this.lastCompassObDist) {
      this.lastCompassObDist = obDist;
      if (this.compassObeliskEl) {
        this.compassObeliskEl.textContent = `▲ ${String(obDist)}m`;
      }
    }

    // Nearest active unlooted beacon (zero temporary objects)
    let hasBeacon = false;
    let beaconDist = 0;
    let beaconX = 0;
    let beaconZ = 0;
    let beaconColor = "";
    const beacons = snapshot.beacons;
    for (let i = 0; i < beacons.length; i += 1) {
      const b = beacons[i];
      if (!b || b.looted) continue;
      const d = computeDistanceMeters(p.x, p.z, b.x, b.z);
      if (!hasBeacon || d < beaconDist) {
        hasBeacon = true;
        beaconDist = d;
        beaconX = b.x;
        beaconZ = b.z;
        beaconColor = SUPPLY_BEACON_COLORS[b.tier];
      }
    }

    const beaconRawPct = hasBeacon
      ? bearingToCompassPercent(computeRelativeBearingDeg(p.x, p.z, p.yaw, beaconX, beaconZ))
      : -1;
    if (this.compassBeaconEl) {
      if (hasBeacon) {
        const wasBeacon = this.lastCompassHasBeacon === true;
        if (!wasBeacon) {
          this.compassBeaconEl.classList.add("visible");
        }
        if (!wasBeacon || beaconColor !== this.lastCompassBeaconColor) {
          this.lastCompassBeaconColor = beaconColor;
          this.compassBeaconEl.style.color = beaconColor;
        }
        if (!wasBeacon || beaconDist !== this.lastCompassBeaconDist) {
          this.lastCompassBeaconDist = beaconDist;
          this.compassBeaconEl.textContent = `◆ ${String(beaconDist)}m`;
        }
      } else if (this.lastCompassHasBeacon !== false) {
        this.compassBeaconEl.classList.remove("visible");
      }
    }

    // Latest Respawn Shelter (Wood Shelter or Thatch Hut) or fallback to latest placed structure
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

    const hasBed = homeStruct !== null;
    const bedRawPct = homeStruct
      ? bearingToCompassPercent(
          computeRelativeBearingDeg(p.x, p.z, p.yaw, homeStruct.x, homeStruct.z),
        )
      : -1;
    if (this.compassBedEl) {
      if (homeStruct) {
        const bedDist = computeDistanceMeters(p.x, p.z, homeStruct.x, homeStruct.z);
        const wasBed = this.lastCompassHasBed === true;
        if (!wasBed) {
          this.compassBedEl.classList.add("visible");
        }
        if (!wasBed || bedDist !== this.lastCompassBedDist) {
          this.lastCompassBedDist = bedDist;
          this.compassBedEl.textContent = `⌂ ${String(bedDist)}m`;
        }
      } else if (this.lastCompassHasBed !== false) {
        this.compassBedEl.classList.remove("visible");
      }
    }

    const hasDeath = snapshot.deathBeacon.active;
    const deathRawPct = hasDeath
      ? bearingToCompassPercent(
          computeRelativeBearingDeg(
            p.x,
            p.z,
            p.yaw,
            snapshot.deathBeacon.x,
            snapshot.deathBeacon.z,
          ),
        )
      : -1;
    if (this.compassDeathEl) {
      if (hasDeath) {
        const deathDist = computeDistanceMeters(
          p.x,
          p.z,
          snapshot.deathBeacon.x,
          snapshot.deathBeacon.z,
        );
        const wasDeath = this.lastCompassHasDeath === true;
        if (!wasDeath) {
          this.compassDeathEl.classList.add("visible");
        }
        if (!wasDeath || deathDist !== this.lastCompassDeathDist) {
          this.lastCompassDeathDist = deathDist;
          this.compassDeathEl.textContent = `✚ ${String(deathDist)}m`;
        }
      } else if (this.lastCompassHasDeath !== false) {
        this.compassDeathEl.classList.remove("visible");
      }
    }

    // Recompute de-overlapped marker X positions only when visibility or raw bearings change
    const positionsDirty =
      obRawPct !== this.lastCompassObRawPct ||
      hasBeacon !== this.lastCompassHasBeacon ||
      beaconRawPct !== this.lastCompassBeaconRawPct ||
      hasBed !== this.lastCompassHasBed ||
      bedRawPct !== this.lastCompassBedRawPct ||
      hasDeath !== this.lastCompassHasDeath ||
      deathRawPct !== this.lastCompassDeathRawPct;

    if (positionsDirty) {
      this.lastCompassObRawPct = obRawPct;
      this.lastCompassHasBeacon = hasBeacon;
      this.lastCompassBeaconRawPct = beaconRawPct;
      this.lastCompassHasBed = hasBed;
      this.lastCompassBedRawPct = bedRawPct;
      this.lastCompassHasDeath = hasDeath;
      this.lastCompassDeathRawPct = deathRawPct;

      const rawPcts: number[] = [obRawPct];
      let beaconSlot = -1;
      let bedSlot = -1;
      let deathSlot = -1;
      if (hasBeacon) {
        beaconSlot = rawPcts.length;
        rawPcts.push(beaconRawPct);
      }
      if (hasBed) {
        bedSlot = rawPcts.length;
        rawPcts.push(bedRawPct);
      }
      if (hasDeath) {
        deathSlot = rawPcts.length;
        rawPcts.push(deathRawPct);
      }

      const resolved = resolveCompassMarkerPositions(rawPcts);
      const obPct = resolved[0] ?? obRawPct;
      if (obPct !== this.lastCompassObPct) {
        this.lastCompassObPct = obPct;
        if (this.compassObeliskEl) {
          this.compassObeliskEl.style.left = `${String(obPct)}%`;
        }
      }
      if (beaconSlot >= 0) {
        const beaconPct = resolved[beaconSlot] ?? beaconRawPct;
        if (beaconPct !== this.lastCompassBeaconPct) {
          this.lastCompassBeaconPct = beaconPct;
          if (this.compassBeaconEl) {
            this.compassBeaconEl.style.left = `${String(beaconPct)}%`;
          }
        }
      }
      if (bedSlot >= 0) {
        const bedPct = resolved[bedSlot] ?? bedRawPct;
        if (bedPct !== this.lastCompassBedPct) {
          this.lastCompassBedPct = bedPct;
          if (this.compassBedEl) {
            this.compassBedEl.style.left = `${String(bedPct)}%`;
          }
        }
      }
      if (deathSlot >= 0) {
        const deathPct = resolved[deathSlot] ?? deathRawPct;
        if (deathPct !== this.lastCompassDeathPct) {
          this.lastCompassDeathPct = deathPct;
          if (this.compassDeathEl) {
            this.compassDeathEl.style.left = `${String(deathPct)}%`;
          }
        }
      }
    }
  }

  private updateBossBar(snapshot: ArkSnapshot): void {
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
        this.bossHpFillEl.style.transform = `scaleX(${String(clamp01(boss.hp / maxHpInt))})`;
      }
    }
  }

  private updateToast(snapshot: ArkSnapshot): void {
    const toast = snapshot.toast;
    const nextText = toast ? toast.text : null;
    const nextTone = toast ? toast.tone : null;
    const bossOffset = snapshot.boss.active;
    if (
      nextText === this.lastToastText &&
      nextTone === this.lastToastTone &&
      bossOffset === this.lastToastBossOffset
    ) {
      return;
    }
    this.lastToastText = nextText;
    this.lastToastTone = nextTone;
    this.lastToastBossOffset = bossOffset;
    if (!this.toastEl) {
      return;
    }
    if (!toast) {
      this.toastEl.className = "ark-toast";
      this.toastEl.textContent = "";
      return;
    }
    this.toastEl.className = bossOffset
      ? `ark-toast visible boss-offset ${toast.tone}`
      : `ark-toast visible ${toast.tone}`;
    this.toastEl.textContent = toast.text;
  }

  private updateDinoScan(snapshot: ArkSnapshot): void {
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
    const isKo = focused.aiState === "unconscious";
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
          ? "ark-scan-tag tamed"
          : isKo
            ? "ark-scan-tag unconscious"
            : isHostile
              ? "ark-scan-tag hostile"
              : "ark-scan-tag";
      }
    }

    if (identityChanged || focused.level !== this.lastScanLevel) {
      if (this.scanNameEl) {
        this.scanNameEl.textContent = `${focused.name} · Lv ${String(focused.level)}`;
      }
    }
    if (identityChanged && this.scanDietEl) {
      this.scanDietEl.textContent = focused.diet === "herbivore" ? "HERBIVORE" : "CARNIVORE";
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

    if (hpChanged) {
      if (this.scanHpTextEl) {
        this.scanHpTextEl.textContent = `${String(hpInt)} / ${String(maxHpInt)}`;
      }
      if (this.scanHpFillEl) {
        this.scanHpFillEl.style.transform = `scaleX(${String(clamp01(focused.hp / maxHpInt))})`;
      }
    }

    const showTorpor = !focused.tamed;
    if (showTorpor !== this.lastScanShowTorpor) {
      this.lastScanShowTorpor = showTorpor;
      if (this.scanTorporRowEl) {
        this.scanTorporRowEl.classList.toggle("hidden", !showTorpor);
      }
    }
    if (showTorpor && (torporChanged || stateChanged)) {
      if (this.scanTorporTextEl) {
        this.scanTorporTextEl.textContent = `${String(torporInt)} / ${String(maxTorporInt)}`;
      }
      if (this.scanTorporFillEl) {
        this.scanTorporFillEl.style.transform = `scaleX(${String(clamp01(focused.torpor / maxTorporInt))})`;
      }
    }

    const showTame = !focused.tamed && (isKo || tamePct > 0);
    if (showTame !== this.lastScanShowTame) {
      this.lastScanShowTame = showTame;
      if (this.scanTameRowEl) {
        this.scanTameRowEl.classList.toggle("hidden", !showTame);
      }
    }
    if (showTame && (tameChanged || stateChanged)) {
      if (this.scanTameTextEl) {
        this.scanTameTextEl.textContent = `${String(tamePct)}% · ${String(tePct)}% TE${hungerReady ? " · HUNGRY" : ""}`;
      }
      if (this.scanTameFillEl) {
        this.scanTameFillEl.style.transform = `scaleX(${String(clamp01(focused.tameProgress / 100))})`;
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
    this.lastScanHpInt = hpInt;
    this.lastScanMaxHpInt = maxHpInt;
    this.lastScanTorporInt = torporInt;
    this.lastScanMaxTorporInt = maxTorporInt;
    this.lastScanTamePct = tamePct;
    this.lastScanTePct = tePct;
    this.lastScanHungerReady = hungerReady;
  }

  private updateMountVitals(snapshot: ArkSnapshot, useXbox: boolean): void {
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

    if (mountChanged || hpInt !== this.lastMountHpInt || maxHpInt !== this.lastMountMaxHpInt) {
      this.lastMountHpInt = hpInt;
      this.lastMountMaxHpInt = maxHpInt;
      if (this.mountHpTextEl) {
        this.mountHpTextEl.textContent = `${String(hpInt)} / ${String(maxHpInt)}`;
      }
      if (this.mountHpFillEl) {
        this.mountHpFillEl.style.transform = `scaleX(${String(clamp01(mount.hp / maxHpInt))})`;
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
        this.mountStamFillEl.style.transform = `scaleX(${String(clamp01(mount.stamina / maxStamInt))})`;
      }
    }

    // Separate hint-mode dirty tracking: rebuild mountHintsEl only on species or inputMode changes
    if (mount.species !== this.lastMountHintsSpecies || useXbox !== this.lastMountHintsXbox) {
      this.lastMountHintsSpecies = mount.species;
      this.lastMountHintsXbox = useXbox;
      if (this.mountHintsEl) {
        const doc = this.mountHintsEl.ownerDocument;
        const spec = DINO_SPECIES_SPECS[mount.species];
        this.mountHintsEl.textContent = "";
        if (spec.specialLabel) {
          appendHintToken(doc, this.mountHintsEl, useXbox, "LT", "RMB", 16);
          const sp = doc.createElement("span");
          sp.textContent = spec.specialLabel;
          this.mountHintsEl.appendChild(sp);
        }
        appendHintToken(doc, this.mountHintsEl, useXbox, "Y", "Q", 16);
        const dis = doc.createElement("span");
        dis.textContent = "Dismount";
        this.mountHintsEl.appendChild(dis);
      }
    }
  }

  private setVitalCell(
    key: VitalKey,
    ratio: number,
    label: string,
    isLow: boolean,
    extraClass?: "level-ready" | "warn-weight",
  ): void {
    const ref = this.vitalCells.get(key);
    if (!ref) return;
    ref.fill.style.transform = `scaleY(${String(clamp01(ratio))})`;
    ref.num.textContent = label;
    ref.cell.classList.toggle("low", isLow);
    ref.cell.classList.toggle("level-ready", extraClass === "level-ready");
    ref.cell.classList.toggle("warn-weight", extraClass === "warn-weight");
    ref.num.classList.toggle("level-ready", extraClass === "level-ready");
    ref.num.classList.toggle("warn", isLow);
  }

  private updateVitals(snapshot: ArkSnapshot): void {
    const p = snapshot.player;
    const hp = Math.ceil(p.hp);
    const maxHp = Math.max(1, p.maxHp);
    const stam = Math.round(p.stamina);
    const maxStam = Math.max(1, p.maxStamina);
    const food = Math.round(p.food);
    const maxFood = Math.max(1, p.maxFood);
    const water = Math.round(p.water);
    const maxWater = Math.max(1, p.maxWater);
    const weight = Math.round(p.weight);
    const maxWeight = Math.max(1, Math.round(p.maxWeight));
    const xpPct = Math.round(clamp01(p.xp / Math.max(1, p.xpToNext)) * 100);
    const venom = p.venomTimer > 0;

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

    // Bottom-left status badges (dirty-checked individually)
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
    if (venom !== this.lastStatusVenom) {
      this.lastStatusVenom = venom;
      this.statusBadges.get("venom")?.classList.toggle("visible", venom);
    }
  }

  private updateHotbar(snapshot: ArkSnapshot): void {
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
    }
  }

  private renderHotbarHints(useXbox: boolean): void {
    if (!this.hotbarHintsEl) return;
    const doc = this.hotbarHintsEl.ownerDocument;
    this.hotbarHintsEl.textContent = "";

    const addPair = (glyph: XboxGlyphId, kb: string, label: string): void => {
      const pair = doc.createElement("span");
      pair.className = "ark-hint-pair";
      appendHintToken(doc, pair, useXbox, glyph, kb, 15);
      const txt = doc.createElement("span");
      txt.textContent = label;
      pair.appendChild(txt);
      this.hotbarHintsEl?.appendChild(pair);
    };

    const addComboPair = (
      xboxTokens: readonly InlineHintToken[],
      kb: string,
      label: string,
    ): void => {
      const pair = doc.createElement("span");
      pair.className = "ark-hint-pair";
      if (useXbox) {
        appendInlineHintElements(doc, pair, xboxTokens, { sizePx: 15, inline: true });
      } else {
        pair.appendChild(createKeycap(doc, kb, true));
      }
      const txt = doc.createElement("span");
      txt.textContent = label;
      pair.appendChild(txt);
      this.hotbarHintsEl?.appendChild(pair);
    };

    addPair("RB", "F / Wheel", "Slot");
    addPair("B", "B / 1", "Implant");
    addPair("DPAD", "3", useXbox ? "↓ Whistle" : "Whistle");
    addComboPair([{ glyph: "LB" }, "+", { glyph: "DPAD" }, "↓"], "Shift+3", "Cam");
    addPair("MENU", "Esc", "Pause");
  }

  private updatePromptAndCrosshair(snapshot: ArkSnapshot, useXbox: boolean): void {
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
      useXbox === this.lastPromptXbox
    ) {
      return;
    }

    this.lastPromptKind = prompt.kind;
    this.lastPromptTitle = prompt.title;
    this.lastPromptPrimary = prompt.primaryLabel;
    this.lastPromptSecondary = nextSecondary;
    this.lastPromptInvalid = invalidPlacement;
    this.lastPromptXbox = useXbox;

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

    const doc = this.promptEl.ownerDocument;
    this.promptPrimaryEl.textContent = "";
    const primaryGlyph: XboxGlyphId =
      prompt.kind === "placement"
        ? "RT"
        : prompt.kind === "mount-dino" || prompt.kind === "demolish-structure"
          ? "Y"
          : "X";
    const primaryKey =
      prompt.kind === "placement"
        ? "LMB"
        : prompt.kind === "mount-dino" || prompt.kind === "demolish-structure"
          ? "Q"
          : "R";

    appendHintToken(doc, this.promptPrimaryEl, useXbox, primaryGlyph, primaryKey, 18);
    const primSpan = doc.createElement("span");
    primSpan.textContent = prompt.primaryLabel;
    this.promptPrimaryEl.appendChild(primSpan);

    if (nextSecondary) {
      this.promptSecondaryEl.classList.remove("hidden");
      this.promptSecondaryEl.textContent = "";
      const secGlyph: XboxGlyphId = prompt.kind === "placement" ? "B" : "Y";
      const secKey = prompt.kind === "placement" ? "Esc" : "Q";
      appendHintToken(doc, this.promptSecondaryEl, useXbox, secGlyph, secKey, 16);
      const secSpan = doc.createElement("span");
      secSpan.textContent = nextSecondary;
      this.promptSecondaryEl.appendChild(secSpan);
    } else {
      this.promptSecondaryEl.classList.add("hidden");
      this.promptSecondaryEl.textContent = "";
    }
  }

  private renderTitleHints(useXbox: boolean): void {
    if (!this.titleHintsEl) return;
    const doc = this.titleHintsEl.ownerDocument;
    this.titleHintsEl.textContent = "";

    if (useXbox) {
      appendInlineHintElements(
        doc,
        this.titleHintsEl,
        [
          { glyph: "LS" },
          " / ",
          { glyph: "DPAD" },
          " Select   ",
          { glyph: "A" },
          " Confirm   ",
          { glyph: "B" },
          " Back",
        ],
        { sizePx: 18, inline: true },
      );
    } else {
      this.titleHintsEl.appendChild(createKeycap(doc, "A / D"));
      const nav = doc.createElement("span");
      nav.textContent = "Select";
      this.titleHintsEl.appendChild(nav);
      this.titleHintsEl.appendChild(createKeycap(doc, "Enter / Click"));
      const go = doc.createElement("span");
      go.textContent = "Confirm";
      this.titleHintsEl.appendChild(go);
    }
  }

  private updateTitleOverlay(snapshot: ArkSnapshot, menuFocusIndex: number): void {
    const sig = `${snapshot.hasSavedRun ? "1" : "0"}:${String(menuFocusIndex)}`;
    if (sig === this.lastTitleSig) {
      return;
    }
    this.lastTitleSig = sig;

    if (this.titleContinueBtn) {
      this.titleContinueBtn.classList.toggle("ark-title-btn-hidden", !snapshot.hasSavedRun);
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

  private updateImplantOverlay(snapshot: ArkSnapshot, inputMode: InputMode): void {
    const useXbox = inputMode === "xbox";
    if (this.lastImplantFooterMode !== inputMode && this.implantFooterEl) {
      this.lastImplantFooterMode = inputMode;
      const doc = this.implantFooterEl.ownerDocument;
      this.implantFooterEl.textContent = "";
      if (useXbox) {
        appendInlineHintElements(
          doc,
          this.implantFooterEl,
          [
            { glyph: "LB" },
            " / ",
            { glyph: "RB" },
            " Switch Tab   ",
            { glyph: "DPAD" },
            " Select   ",
            { glyph: "A" },
            " Craft / Unlock   ",
            { glyph: "B" },
            " Close",
          ],
          { sizePx: 17, inline: true },
        );
      } else {
        const addKb = (k: string, t: string): void => {
          this.implantFooterEl?.appendChild(createKeycap(doc, k, true));
          const sp = doc.createElement("span");
          sp.textContent = t;
          this.implantFooterEl?.appendChild(sp);
        };
        addKb("Shift / F", "Switch Tab");
        addKb("WASD / Click", "Select");
        addKb("Enter / Click", "Craft / Unlock");
        addKb("B / Esc", "Close");
      }
    }

    let resSig = "";
    for (const id of ALL_RESOURCE_IDS) {
      resSig += `${String(snapshot.resources[id])},`;
    }
    const tamedDinos = snapshot.dinos.filter((d) => d.tamed && d.aiState !== "dead");
    const dinoSig = tamedDinos
      .map(
        (d) =>
          `${d.id}:${String(Math.ceil(d.hp))}:${d.saddled ? "s" : ""}:${d.whistleOrder}:${d.stance}`,
      )
      .join("|");
    const ms = snapshot.milestones;
    const p = snapshot.player;
    const statSig = `${String(p.statPoints)}:${String(p.statLevels.health)},${String(p.statLevels.stamina)},${String(p.statLevels.weight)},${String(p.statLevels.melee)}:${String(Math.round(p.weight))}/${String(Math.round(p.maxWeight))}`;
    const ownedSig = `${p.hasPick ? "1" : "0"}${p.hasHatchet ? "1" : "0"}${p.hasTorch ? "1" : "0"}${p.hasClub ? "1" : "0"}${p.hasSlingshot ? "1" : "0"}${p.hasTranqBow ? "1" : "0"}${p.hasHideArmor ? "1" : "0"}${p.hasParasaurSaddle ? "1" : "0"}${p.hasApexSaddle ? "1" : "0"}${p.hasWaterskin ? "1" : "0"}`;
    const mapSig =
      snapshot.implantTab === "island"
        ? `:${String(Math.round(p.x))},${String(Math.round(p.z))},${String(Math.round((p.yaw * 36) / Math.PI))}:${String(snapshot.structures.length)}:${snapshot.beacons.map((b) => (b.looted ? "0" : b.tier[0])).join("")}:${snapshot.boss.active ? "a" : snapshot.boss.defeated ? "d" : "i"}:${snapshot.deathBeacon.active ? "1" : "0"}`
        : "";
    const sig = `${inputMode}:${snapshot.implantTab}:${String(snapshot.implantSelection)}:${String(p.level)}:${String(p.xp)}/${String(p.xpToNext)}:${String(p.engramPoints)}:${statSig}:${p.nearFire ? "1" : "0"}:${ownedSig}:${snapshot.unlockedEngrams.join(",")}:${resSig}:${dinoSig}:${ms.survivedBuilt ? "1" : "0"}:${ms.masteredBeasts ? "1" : "0"}:${String(ms.artifactsCollected)}${mapSig}`;
    if (sig === this.lastImplantSig) {
      return;
    }
    this.lastImplantSig = sig;

    if (this.implantLevelEl) {
      this.implantLevelEl.textContent = `SURVIVOR LV ${String(p.level)} · XP ${String(p.xp)}/${String(p.xpToNext)}`;
    }
    if (this.implantWeightEl) {
      this.implantWeightEl.textContent = `WT ${String(Math.round(p.weight))}/${String(Math.round(p.maxWeight))}`;
    }
    if (this.implantEpEl) {
      this.implantEpEl.textContent = `${String(p.engramPoints)} EP`;
    }
    if (this.implantStatPtsEl) {
      if (p.statPoints > 0) {
        this.implantStatPtsEl.style.display = "inline-block";
        this.implantStatPtsEl.textContent = `+${String(p.statPoints)} STAT PT${p.statPoints === 1 ? "" : "S"}`;
      } else {
        this.implantStatPtsEl.style.display = "none";
      }
    }
    for (const [tabId, btn] of this.implantTabBtns) {
      btn.classList.toggle("active", tabId === snapshot.implantTab);
    }

    this.renderStatAllocBar(snapshot, useXbox);

    if (this.implantPouchEl) {
      const doc = this.implantPouchEl.ownerDocument;
      this.implantPouchEl.textContent = "";
      for (const resId of ALL_RESOURCE_IDS) {
        const count = snapshot.resources[resId];
        const meta = RESOURCE_META[resId];
        const chip = doc.createElement("span");
        chip.className = "ark-pouch-chip";
        const dot = doc.createElement("span");
        dot.className = "ark-pouch-dot";
        dot.style.backgroundColor = meta.color;
        const txt = doc.createElement("span");
        txt.textContent = `${meta.label}: ${String(count)}`;
        chip.appendChild(dot);
        chip.appendChild(txt);
        this.implantPouchEl.appendChild(chip);
      }
    }

    if (!this.implantBodyEl) {
      return;
    }
    const doc = this.implantBodyEl.ownerDocument;
    this.implantBodyEl.textContent = "";

    const unlockedSet = new Set<EngramId>(snapshot.unlockedEngrams);

    if (snapshot.implantTab === "craft") {
      this.renderCraftTab(doc, snapshot, unlockedSet);
    } else if (snapshot.implantTab === "engrams") {
      this.renderEngramsTab(doc, snapshot, unlockedSet);
    } else if (snapshot.implantTab === "dinos") {
      this.renderDinosTab(doc, snapshot, tamedDinos);
    } else {
      this.renderIslandTab(doc, snapshot, tamedDinos);
    }
  }

  private renderStatAllocBar(snapshot: ArkSnapshot, useXbox: boolean): void {
    if (!this.implantStatBarEl) return;
    const doc = this.implantStatBarEl.ownerDocument;
    const p = snapshot.player;
    this.implantStatBarEl.textContent = "";
    this.implantStatBtns.length = 0;

    const head = doc.createElement("div");
    head.className = "ark-stat-alloc-head";

    const lbl = doc.createElement("span");
    lbl.className = "ark-stat-alloc-label";
    lbl.textContent =
      p.statPoints > 0
        ? `ATTRIBUTES (${String(p.statPoints)} PTS AVAILABLE)`
        : "SURVIVOR ATTRIBUTES";
    head.appendChild(lbl);

    if (p.statPoints > 0) {
      const hint = doc.createElement("span");
      hint.className = "ark-stat-alloc-hint";
      hint.dataset["implantField"] = "stat-hint";
      if (useXbox) {
        appendInlineHintElements(
          doc,
          hint,
          [{ glyph: "Y" }, " Cycle · ", { glyph: "LT" }, " Upgrade"],
          { sizePx: 15, inline: true },
        );
      } else {
        hint.appendChild(createKeycap(doc, "Q", true));
        const cycleTxt = doc.createElement("span");
        cycleTxt.textContent = "Cycle ·";
        hint.appendChild(cycleTxt);
        hint.appendChild(createKeycap(doc, "E", true));
        const upgradeTxt = doc.createElement("span");
        upgradeTxt.textContent = "Upgrade";
        hint.appendChild(upgradeTxt);
      }
      head.appendChild(hint);
    }

    this.implantStatBarEl.appendChild(head);

    const items = doc.createElement("div");
    items.className = "ark-stat-alloc-items";

    const statValues: Readonly<Record<PlayerStatKey, string>> = {
      health: `${String(Math.round(p.maxHp))} HP`,
      stamina: `${String(Math.round(p.maxStamina))} ST`,
      weight: `${String(Math.round(p.maxWeight))} WT`,
      melee: `${String(100 + p.statLevels.melee * 12)}% DMG`,
    };

    for (let i = 0; i < ALL_PLAYER_STATS.length; i += 1) {
      const stat = ALL_PLAYER_STATS[i];
      if (!stat) continue;
      const meta = STAT_META[stat];
      const chip = doc.createElement("span");
      chip.className = "ark-stat-alloc-chip";

      const txt = doc.createElement("span");
      txt.textContent = `${meta.label}: ${statValues[stat]}`;
      chip.appendChild(txt);

      const isFocused = p.statPoints > 0 && i === this.implantStatFocusIndex;
      const plusBtn = doc.createElement("button");
      plusBtn.type = "button";
      plusBtn.tabIndex = -1;
      plusBtn.disabled = p.statPoints <= 0;
      plusBtn.className =
        p.statPoints > 0
          ? isFocused
            ? "ark-stat-plus-btn ready focused"
            : "ark-stat-plus-btn ready"
          : "ark-stat-plus-btn";
      plusBtn.dataset["implantStat"] = stat;
      plusBtn.dataset["focused"] = isFocused ? "true" : "false";
      plusBtn.textContent = `+${meta.short} (${meta.gain})`;
      const statIndex = i;
      plusBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.setImplantStatFocus(statIndex);
        this.actions.onAllocateStat(stat);
      });
      chip.appendChild(plusBtn);
      items.appendChild(chip);
      this.implantStatBtns.push(plusBtn);
    }

    this.implantStatBarEl.appendChild(items);
  }

  private isRecipeOwned(snapshot: ArkSnapshot, recipeId: CraftRecipeSpec["id"]): boolean {
    const p = snapshot.player;
    switch (recipeId) {
      case "stone-pick":
        return p.hasPick;
      case "stone-hatchet":
        return p.hasHatchet;
      case "torch":
        return p.hasTorch;
      case "waterskin":
        return p.hasWaterskin;
      case "wooden-club":
        return p.hasClub;
      case "slingshot":
        return p.hasSlingshot;
      case "tranq-bow":
        return p.hasTranqBow;
      case "hide-armor":
        return p.hasHideArmor;
      case "parasaur-saddle":
        return p.hasParasaurSaddle;
      case "apex-saddle":
        return p.hasApexSaddle;
      default:
        return false;
    }
  }

  private renderCraftTab(
    doc: Document,
    snapshot: ArkSnapshot,
    unlockedSet: ReadonlySet<EngramId>,
  ): void {
    const grid = doc.createElement("div");
    grid.className = "ark-recipe-grid";

    for (let i = 0; i < CRAFT_RECIPES.length; i += 1) {
      const recipe: CraftRecipeSpec | undefined = CRAFT_RECIPES[i];
      if (!recipe) continue;

      const owned = this.isRecipeOwned(snapshot, recipe.id);
      const engramOk = !recipe.requiresEngram || unlockedSet.has(recipe.requiresEngram);
      const fireOk = !recipe.requiresCampfire || snapshot.player.nearFire;
      let canAfford = true;
      for (const [k, qty] of Object.entries(recipe.costs) as [ResourceId, number | undefined][]) {
        if (qty !== undefined && snapshot.resources[k] < qty) {
          canAfford = false;
        }
      }
      const craftable = !owned && engramOk && fireOk && canAfford;

      const card = doc.createElement("button");
      card.type = "button";
      card.tabIndex = -1;
      card.className = "ark-item-card";
      if (i === snapshot.implantSelection) card.classList.add("selected");
      if (owned) card.classList.add("unlocked-engram");
      else if (!engramOk) card.classList.add("locked");
      card.dataset["implantItem"] = String(i);
      card.dataset["recipeId"] = recipe.id;

      const head = doc.createElement("div");
      head.className = "ark-item-head";
      const titleWrap = doc.createElement("span");
      titleWrap.className = "ark-item-title-wrap";

      const iconMeta = RECIPE_ICON_META[recipe.id];
      const iconBox = doc.createElement("span");
      iconBox.className = engramOk ? "ark-item-icon" : "ark-item-icon silhouette";
      iconBox.appendChild(
        buildIconSvg(
          doc,
          iconMeta.path,
          engramOk ? iconMeta.color : "#67d4ea",
          14,
          Boolean(iconMeta.stroke),
        ),
      );

      const name = doc.createElement("span");
      name.className = "ark-item-name";
      name.textContent = recipe.label;
      titleWrap.appendChild(iconBox);
      titleWrap.appendChild(name);

      const badge = doc.createElement("span");
      badge.className = owned
        ? "ark-item-badge ep"
        : craftable
          ? "ark-item-badge ready"
          : !engramOk || !fireOk
            ? "ark-item-badge warn"
            : "ark-item-badge";
      badge.textContent = owned
        ? "OWNED"
        : !engramOk
          ? "LOCKED ENGRAM"
          : !fireOk
            ? "NEEDS CAMPFIRE"
            : craftable
              ? recipe.category === "structure"
                ? "BUILD"
                : "CRAFT"
              : "MISSING MATS";
      head.appendChild(titleWrap);
      head.appendChild(badge);

      const desc = doc.createElement("div");
      desc.className = "ark-item-desc";
      desc.textContent = recipe.description;

      const costRow = doc.createElement("div");
      costRow.className = "ark-cost-row";
      for (const [k, qty] of Object.entries(recipe.costs) as [ResourceId, number | undefined][]) {
        if (qty === undefined) continue;
        const have = snapshot.resources[k];
        const pill = doc.createElement("span");
        pill.className = have >= qty ? "ark-cost-pill ok" : "ark-cost-pill miss";
        pill.textContent = `${RESOURCE_META[k].label} ${String(have)}/${String(qty)}`;
        costRow.appendChild(pill);
      }

      card.appendChild(head);
      card.appendChild(desc);
      card.appendChild(costRow);

      const itemIdx = i;
      const recipeId = recipe.id;
      card.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onSelectImplantItem(itemIdx);
        this.actions.onCraftRecipe(recipeId);
      });

      grid.appendChild(card);
    }

    this.implantBodyEl?.appendChild(grid);
  }

  private renderEngramsTab(
    doc: Document,
    snapshot: ArkSnapshot,
    unlockedSet: ReadonlySet<EngramId>,
  ): void {
    const grid = doc.createElement("div");
    grid.className = "ark-recipe-grid";

    for (let i = 0; i < ENGRAM_SPECS.length; i += 1) {
      const spec = ENGRAM_SPECS[i];
      if (!spec) continue;

      const unlocked = unlockedSet.has(spec.id);
      const levelOk = snapshot.player.level >= spec.minLevel;
      const epOk = snapshot.player.engramPoints >= spec.epCost;
      const canUnlock = !unlocked && levelOk && epOk;

      const card = doc.createElement("button");
      card.type = "button";
      card.tabIndex = -1;
      card.className = "ark-item-card";
      if (i === snapshot.implantSelection) card.classList.add("selected");
      if (unlocked) card.classList.add("unlocked-engram");
      else if (!levelOk) card.classList.add("locked");
      card.dataset["implantItem"] = String(i);
      card.dataset["engramId"] = spec.id;

      const head = doc.createElement("div");
      head.className = "ark-item-head";
      const titleWrap = doc.createElement("span");
      titleWrap.className = "ark-item-title-wrap";

      const iconMeta = RECIPE_ICON_META[spec.id];
      const iconBox = doc.createElement("span");
      iconBox.className = unlocked || levelOk ? "ark-item-icon" : "ark-item-icon silhouette";
      iconBox.appendChild(
        buildIconSvg(
          doc,
          iconMeta.path,
          unlocked ? iconMeta.color : levelOk ? "#8cefff" : "#67d4ea",
          14,
          Boolean(iconMeta.stroke),
        ),
      );

      const name = doc.createElement("span");
      name.className = "ark-item-name";
      name.textContent = spec.label;
      titleWrap.appendChild(iconBox);
      titleWrap.appendChild(name);

      const badge = doc.createElement("span");
      badge.className = unlocked
        ? "ark-item-badge ready"
        : canUnlock
          ? "ark-item-badge ep"
          : "ark-item-badge warn";
      badge.textContent = unlocked
        ? "LEARNED"
        : !levelOk
          ? `REQ LV ${String(spec.minLevel)}`
          : `UNLOCK (${String(spec.epCost)} EP)`;
      head.appendChild(titleWrap);
      head.appendChild(badge);

      const desc = doc.createElement("div");
      desc.className = "ark-item-desc";
      desc.textContent = spec.description;

      const metaRow = doc.createElement("div");
      metaRow.className = "ark-cost-row";
      const lvPill = doc.createElement("span");
      lvPill.className = levelOk ? "ark-cost-pill ok" : "ark-cost-pill miss";
      lvPill.textContent = `Min Lv ${String(spec.minLevel)}`;
      const epPill = doc.createElement("span");
      epPill.className = unlocked || epOk ? "ark-cost-pill ok" : "ark-cost-pill miss";
      epPill.textContent = `${String(spec.epCost)} EP`;
      metaRow.appendChild(lvPill);
      metaRow.appendChild(epPill);

      card.appendChild(head);
      card.appendChild(desc);
      card.appendChild(metaRow);

      const itemIdx = i;
      const engramId = spec.id;
      card.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onSelectImplantItem(itemIdx);
        this.actions.onUnlockEngram(engramId);
      });

      grid.appendChild(card);
    }

    this.implantBodyEl?.appendChild(grid);
  }

  private renderDinosTab(
    doc: Document,
    snapshot: ArkSnapshot,
    tamedDinos: readonly DinoSnapshot[],
  ): void {
    if (tamedDinos.length === 0) {
      const empty = doc.createElement("div");
      empty.className = "ark-empty-note";
      empty.textContent =
        "No dinosaurs tamed yet. Snare agile prey with a Bola, knock out a wild Dodo, Parasaur, Trike, Raptor, or T-Rex with Torpor weapons, then feed it Mejoberries or Meat!";
      this.implantBodyEl?.appendChild(empty);
      return;
    }

    const list = doc.createElement("div");
    list.className = "ark-dino-list";

    for (let i = 0; i < tamedDinos.length; i += 1) {
      const dino = tamedDinos[i];
      if (!dino) continue;

      const card = doc.createElement("div");
      card.className = "ark-dino-card";
      if (i === snapshot.implantSelection) {
        card.classList.add("selected");
      }
      card.dataset["implantItem"] = String(i);
      card.dataset["dinoId"] = dino.id;

      const head = doc.createElement("div");
      head.className = "ark-item-head";
      const name = doc.createElement("span");
      name.className = "ark-item-name";
      name.textContent = `${dino.name} · Lv ${String(dino.level)}`;
      const status = doc.createElement("span");
      status.className = dino.saddled ? "ark-item-badge ready" : "ark-item-badge";
      status.textContent = !dino.rideable
        ? "COMPANION"
        : dino.saddled
          ? "SADDLED MOUNT"
          : "NEEDS SADDLE";
      head.appendChild(name);
      head.appendChild(status);

      const desc = doc.createElement("div");
      desc.className = "ark-item-desc";
      const spec = DINO_SPECIES_SPECS[dino.species];
      desc.textContent = `HP ${String(Math.ceil(dino.hp))}/${String(Math.round(dino.maxHp))} · Stamina ${String(Math.round(dino.stamina))}/${String(Math.round(dino.maxStamina))} · Stance: ${dino.stance.toUpperCase()}${spec.specialLabel ? ` · ${spec.specialLabel}` : ""}`;

      const orderRow = doc.createElement("div");
      orderRow.className = "ark-dino-actions";

      const followBtn = doc.createElement("button");
      followBtn.type = "button";
      followBtn.tabIndex = -1;
      followBtn.className = dino.whistleOrder === "follow" ? "ark-mini-btn active" : "ark-mini-btn";
      followBtn.dataset["dinoOrder"] = "follow";
      followBtn.textContent = "Follow";
      followBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onSelectImplantItem(i);
        this.actions.onCommandDino(dino.id, "follow");
      });

      const stayBtn = doc.createElement("button");
      stayBtn.type = "button";
      stayBtn.tabIndex = -1;
      stayBtn.className = dino.whistleOrder === "stay" ? "ark-mini-btn active" : "ark-mini-btn";
      stayBtn.dataset["dinoOrder"] = "stay";
      stayBtn.textContent = "Stay";
      stayBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onSelectImplantItem(i);
        this.actions.onCommandDino(dino.id, "stay");
      });

      orderRow.appendChild(followBtn);
      orderRow.appendChild(stayBtn);

      // Stance selector row (Passive / Neutral / Aggressive)
      const stanceRow = doc.createElement("div");
      stanceRow.className = "ark-dino-actions";
      for (const st of DINO_STANCES) {
        const stBtn = doc.createElement("button");
        stBtn.type = "button";
        stBtn.tabIndex = -1;
        const activeClass = dino.stance === st.id ? " active" : "";
        stBtn.className = `ark-mini-btn stance-${st.id}${activeClass}`;
        stBtn.dataset["dinoStance"] = st.id;
        stBtn.textContent = st.label;
        stBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.actions.onSelectImplantItem(i);
          this.actions.onSetDinoStance(dino.id, st.id);
        });
        stanceRow.appendChild(stBtn);
      }

      card.addEventListener("click", (e) => {
        e.stopPropagation();
        this.actions.onSelectImplantItem(i);
      });

      card.appendChild(head);
      card.appendChild(desc);
      card.appendChild(orderRow);
      card.appendChild(stanceRow);
      list.appendChild(card);
    }

    this.implantBodyEl?.appendChild(list);
  }

  private buildIslandMapSvg(
    doc: Document,
    snapshot: ArkSnapshot,
    tamedDinos: readonly DinoSnapshot[],
  ): Element {
    const svg = createSvgElement(doc, "svg");
    svg.setAttribute("class", "ark-map-svg");
    svg.setAttribute("viewBox", `0 0 ${String(MAP_SIZE)} ${String(MAP_SIZE)}`);
    svg.setAttribute("width", String(MAP_SIZE));
    svg.setAttribute("height", String(MAP_SIZE));
    svg.setAttribute("data-island-map", "true");

    // Holographic coordinate grid
    for (let g = 40; g < MAP_SIZE; g += 40) {
      const hLine = createSvgElement(doc, "line");
      hLine.setAttribute("x1", "0");
      hLine.setAttribute("y1", String(g));
      hLine.setAttribute("x2", String(MAP_SIZE));
      hLine.setAttribute("y2", String(g));
      hLine.setAttribute("stroke", "rgba(79, 232, 255, 0.14)");
      hLine.setAttribute("stroke-width", "0.75");
      svg.appendChild(hLine);

      const vLine = createSvgElement(doc, "line");
      vLine.setAttribute("x1", String(g));
      vLine.setAttribute("y1", "0");
      vLine.setAttribute("x2", String(g));
      vLine.setAttribute("y2", String(MAP_SIZE));
      vLine.setAttribute("stroke", "rgba(79, 232, 255, 0.14)");
      vLine.setAttribute("stroke-width", "0.75");
      svg.appendChild(vLine);
    }

    // Island shoreline silhouette sampled from sampleCoastRadius()
    const coast = createSvgElement(doc, "polygon");
    coast.setAttribute("points", CACHED_COASTLINE_POINTS);
    coast.setAttribute("fill", "#2c5f41");
    coast.setAttribute("stroke", "#d8be7b");
    coast.setAttribute("stroke-width", "3");
    coast.setAttribute("data-map-feature", "coastline");
    svg.appendChild(coast);

    // Highland Ridge & Obelisk Plateau elevation hint
    const highlands = createSvgElement(doc, "circle");
    const highPos = worldToMapCoord(0, 44);
    highlands.setAttribute("cx", String(highPos.mx));
    highlands.setAttribute("cy", String(highPos.my));
    highlands.setAttribute("r", "34");
    highlands.setAttribute("fill", "rgba(116, 132, 86, 0.45)");
    svg.appendChild(highlands);

    // Emerald Jungle turquoise river sampled from sampleRiverCenterZ()
    const river = createSvgElement(doc, "polyline");
    river.setAttribute("points", CACHED_RIVER_POINTS);
    river.setAttribute("fill", "none");
    river.setAttribute("stroke", "#35b3c4");
    river.setAttribute("stroke-width", "5");
    river.setAttribute("stroke-linecap", "round");
    river.setAttribute("data-map-feature", "river");
    svg.appendChild(river);

    // Distant Red & Blue horizon Obelisk edge indicators
    for (const distOb of DISTANT_OBELISKS) {
      const clampedX = Math.max(ISLAND_MAP_BOUNDS.min, Math.min(ISLAND_MAP_BOUNDS.max, distOb.x));
      const clampedZ = Math.max(ISLAND_MAP_BOUNDS.min, Math.min(ISLAND_MAP_BOUNDS.max, distOb.z));
      const pos = worldToMapCoord(clampedX, clampedZ);
      const marker = createSvgElement(doc, "circle");
      marker.setAttribute("cx", String(pos.mx));
      marker.setAttribute("cy", String(pos.my));
      marker.setAttribute("r", "4.5");
      marker.setAttribute("fill", distOb.colorHex);
      marker.setAttribute("stroke", "#ffffff");
      marker.setAttribute("stroke-width", "1.2");
      marker.setAttribute("data-map-marker", `obelisk-${distOb.id}`);
      svg.appendChild(marker);
    }

    // Central North Green Obelisk marker
    const obPos = worldToMapCoord(OBELISK_POS.x, OBELISK_POS.z);
    const obDiamond = createSvgElement(doc, "polygon");
    obDiamond.setAttribute(
      "points",
      `${String(obPos.mx)},${String(obPos.my - 7)} ${String(obPos.mx + 6)},${String(obPos.my)} ${String(obPos.mx)},${String(obPos.my + 7)} ${String(obPos.mx - 6)},${String(obPos.my)}`,
    );
    obDiamond.setAttribute("fill", "#58ff92");
    obDiamond.setAttribute("stroke", "#ecfbff");
    obDiamond.setAttribute("stroke-width", "1.5");
    obDiamond.setAttribute("data-map-marker", "obelisk-green");
    svg.appendChild(obDiamond);

    // Active Supply Beacons
    for (const beacon of snapshot.beacons) {
      if (beacon.looted) continue;
      const pos = worldToMapCoord(beacon.x, beacon.z);
      const bMark = createSvgElement(doc, "polygon");
      bMark.setAttribute(
        "points",
        `${String(pos.mx)},${String(pos.my - 5)} ${String(pos.mx + 5)},${String(pos.my)} ${String(pos.mx)},${String(pos.my + 5)} ${String(pos.mx - 5)},${String(pos.my)}`,
      );
      bMark.setAttribute("fill", SUPPLY_BEACON_COLORS[beacon.tier]);
      bMark.setAttribute("stroke", "#081c24");
      bMark.setAttribute("stroke-width", "1");
      bMark.setAttribute("data-map-marker", "beacon");
      svg.appendChild(bMark);
    }

    // Placed Base Structures
    for (const s of snapshot.structures) {
      const pos = worldToMapCoord(s.x, s.z);
      const rect = createSvgElement(doc, "rect");
      rect.setAttribute("x", String(pos.mx - 3.5));
      rect.setAttribute("y", String(pos.my - 3.5));
      rect.setAttribute("width", "7");
      rect.setAttribute("height", "7");
      rect.setAttribute("rx", "1");
      rect.setAttribute(
        "fill",
        s.kind === "campfire" ? "#fb923c" : s.kind === "storage-box" ? "#fbbf24" : "#6ee7b7",
      );
      rect.setAttribute("stroke", "#081c24");
      rect.setAttribute("stroke-width", "1");
      rect.setAttribute("data-map-marker", `structure-${s.kind}`);
      svg.appendChild(rect);
    }

    // Tamed Dinosaurs
    for (const dino of tamedDinos) {
      const pos = worldToMapCoord(dino.x, dino.z);
      const dot = createSvgElement(doc, "circle");
      dot.setAttribute("cx", String(pos.mx));
      dot.setAttribute("cy", String(pos.my));
      dot.setAttribute("r", "3.5");
      dot.setAttribute("fill", "#4ade80");
      dot.setAttribute("stroke", "#052e16");
      dot.setAttribute("stroke-width", "1");
      dot.setAttribute("data-map-marker", "tamed-dino");
      svg.appendChild(dot);
    }

    // Death Beacon
    if (snapshot.deathBeacon.active) {
      const pos = worldToMapCoord(snapshot.deathBeacon.x, snapshot.deathBeacon.z);
      const mark = createSvgElement(doc, "circle");
      mark.setAttribute("cx", String(pos.mx));
      mark.setAttribute("cy", String(pos.my));
      mark.setAttribute("r", "5");
      mark.setAttribute("fill", "none");
      mark.setAttribute("stroke", "#4ade80");
      mark.setAttribute("stroke-width", "2");
      mark.setAttribute("data-map-marker", "death-beacon");
      svg.appendChild(mark);
    }

    // Player Directional Arrow (yaw = 0 faces North / -Y on map)
    const pPos = worldToMapCoord(snapshot.player.x, snapshot.player.z);
    const yawDeg = Math.round((snapshot.player.yaw * 180) / Math.PI);
    const playerArrow = createSvgElement(doc, "polygon");
    playerArrow.setAttribute("points", "0,-7 5,5 0,2 -5,5");
    playerArrow.setAttribute("fill", "#ffffff");
    playerArrow.setAttribute("stroke", "#4fe8ff");
    playerArrow.setAttribute("stroke-width", "1.4");
    playerArrow.setAttribute(
      "transform",
      `translate(${String(pPos.mx)}, ${String(pPos.my)}) rotate(${String(yawDeg)})`,
    );
    playerArrow.setAttribute("data-map-marker", "player");
    svg.appendChild(playerArrow);

    return svg;
  }

  private renderIslandTab(
    doc: Document,
    snapshot: ArkSnapshot,
    tamedDinos: readonly DinoSnapshot[],
  ): void {
    const grid = doc.createElement("div");
    grid.className = "ark-island-grid";

    // Left Column: Crisp 2D Holographic Island Map
    const mapCard = doc.createElement("div");
    mapCard.className = "ark-island-card ark-map-frame";
    const mapTitle = doc.createElement("h3");
    mapTitle.className = "ark-island-h3";
    mapTitle.textContent = "THE ISLAND · TACTICAL MAP";
    mapCard.appendChild(mapTitle);
    mapCard.appendChild(this.buildIslandMapSvg(doc, snapshot, tamedDinos));

    const legend = doc.createElement("div");
    legend.className = "ark-map-legend";
    legend.textContent = "▲ You · ◆ Obelisks · ◇ Beacons · ■ Base · ● Tames";
    mapCard.appendChild(legend);

    // Right Column: Obelisk Tribute + Biomes Guide
    const rightCol = doc.createElement("div");
    rightCol.className = "ark-island-col";

    const obCard = doc.createElement("div");
    obCard.className = "ark-island-card";
    const obTitle = doc.createElement("h3");
    obTitle.className = "ark-island-h3";
    obTitle.textContent = "OBELISK TRIBUTE & ASCENSION";
    obCard.appendChild(obTitle);

    const obDist = computeDistanceMeters(
      snapshot.player.x,
      snapshot.player.z,
      OBELISK_POS.x,
      OBELISK_POS.z,
    );
    const bossStatus = snapshot.boss.active
      ? `Guardian Active: ${snapshot.boss.name} (${String(Math.ceil(snapshot.boss.hp))}/${String(Math.round(snapshot.boss.maxHp))} HP)`
      : snapshot.boss.defeated
        ? "Obelisk Guardian Defeated — Terminal Ready for Ascension!"
        : "Bring 3 Artifacts to summon & defeat the Alpha Rex Guardian.";
    const obLines = [
      `Artifacts Collected: ${String(snapshot.milestones.artifactsCollected)} / ${String(snapshot.milestones.artifactsRequired)} · Obelisk ${String(obDist)}m`,
      bossStatus,
      "Earn Artifacts by looting descending Supply Beacons or slaying apex Highland predators.",
    ];
    for (const line of obLines) {
      const p = doc.createElement("div");
      p.className = "ark-island-line";
      p.textContent = line;
      obCard.appendChild(p);
    }

    const guideCard = doc.createElement("div");
    guideCard.className = "ark-island-card";
    const guideTitle = doc.createElement("h3");
    guideTitle.className = "ark-island-h3";
    guideTitle.textContent = "ISLAND BIOMES & TAMING GUIDE";
    guideCard.appendChild(guideTitle);

    const biomeLines = [
      "South Beach: Starter golden cove — Dodos, Parasaurs, palm trees, berry bushes & fresh water.",
      "Emerald Jungle: Shallow river valley — Triceratops herds, venomous Dilophosaurs & Beacon Pad #1.",
      "Highland Ridge: Sunlit rocky slopes — Raptors, Apex T-Rex clearing & Beacon Pads #2–#3.",
      "Taming Rule: Herbivores eat Mejoberries; Carnivores prefer Raw Meat for peak Taming Effectiveness & bonus levels.",
    ];
    for (const line of biomeLines) {
      const p = doc.createElement("div");
      p.className = "ark-island-line";
      p.textContent = line;
      guideCard.appendChild(p);
    }

    rightCol.appendChild(obCard);
    rightCol.appendChild(guideCard);

    grid.appendChild(mapCard);
    grid.appendChild(rightCol);
    this.implantBodyEl?.appendChild(grid);
  }

  private updatePauseOverlay(
    snapshot: ArkSnapshot,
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

    if (audioMuted !== this.lastAudioMuted) {
      this.lastAudioMuted = audioMuted;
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
        const label = doc.createElement("span");
        label.textContent = audioMuted ? "AUDIO: MUTED" : "AUDIO: ON";
        this.pauseAudioBtn.appendChild(label);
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
      rowEl.className = "ark-ctrl-row";

      const actionEl = doc.createElement("span");
      actionEl.className = "ark-ctrl-action";
      actionEl.textContent = row.action;
      rowEl.appendChild(actionEl);

      const dotsEl = doc.createElement("span");
      dotsEl.className = "ark-ctrl-dots";
      rowEl.appendChild(dotsEl);

      const keysEl = doc.createElement("span");
      keysEl.className = "ark-ctrl-keys";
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
      titleEl.className = "ark-tip-title";
      titleEl.style.color = tip.colorHex;
      titleEl.textContent = tip.title;
      item.appendChild(titleEl);

      const bodyEl = doc.createElement("div");
      bodyEl.className = "ark-tip-body";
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

  private updateDeathOverlay(snapshot: ArkSnapshot, menuFocusIndex: number): void {
    let bedKind: "none" | "thatch-hut" | "wood-shelter" = "none";
    for (let i = snapshot.structures.length - 1; i >= 0; i -= 1) {
      const s = snapshot.structures[i];
      if (s && (s.kind === "wood-shelter" || s.kind === "thatch-hut")) {
        bedKind = s.kind;
        break;
      }
    }
    const sig = `${bedKind}:${String(snapshot.stats.deaths)}:${String(menuFocusIndex)}`;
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
      this.deathDescEl.textContent =
        bedKind !== "none"
          ? "Your shelter bed is ready. A green Death Beacon marks your dropped supplies on the island."
          : "A green Death Beacon marks your dropped materials. Build a Thatch Hut or Wood Shelter to unlock a camp respawn bed!";
    }

    const focus = ((menuFocusIndex % 2) + 2) % 2;
    this.deathRespawnBtn?.classList.toggle("selected", focus === 0);
    this.deathLauncherBtn?.classList.toggle("selected", focus === 1);
  }

  private updateAscendOverlay(snapshot: ArkSnapshot, menuFocusIndex: number): void {
    const st = snapshot.stats;
    const sig = `${st.rank}:${String(st.totalScore)}:${String(snapshot.day)}:${String(snapshot.player.level)}:${String(st.dinosTamed)}:${String(st.beaconsLooted)}:${String(st.structuresBuilt)}:${String(menuFocusIndex)}`;
    if (sig === this.lastAscendSig) {
      return;
    }
    this.lastAscendSig = sig;

    if (this.ascendRankEl) {
      this.ascendRankEl.textContent = st.rank;
      this.ascendRankEl.className = `ark-rank-badge rank-${st.rank}`;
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
