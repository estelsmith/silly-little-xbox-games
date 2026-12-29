import { appendInlineHintElements, type InlineHintToken } from "../../shared/xboxIcons.ts";
import type { CraftRecipeId, ToolTierId } from "./types.ts";

export const LOGICAL_W = 1280;
export const LOGICAL_H = 720;
const SVG_NS = "http://www.w3.org/2000/svg";

export type VitalKey = "xp" | "weight" | "oxygen" | "water" | "food" | "stamina" | "health";
export type StatusIconKey =
  | "cold"
  | "hot"
  | "injured"
  | "encumbered"
  | "venom"
  | "fire"
  | "shelter"
  | "home"
  | "xp-boost"
  | "crouch";

export const VITAL_ORDER: readonly VitalKey[] = [
  "xp",
  "weight",
  "oxygen",
  "water",
  "food",
  "stamina",
  "health",
];

export const STATUS_ORDER: readonly StatusIconKey[] = [
  "cold",
  "hot",
  "injured",
  "encumbered",
  "venom",
  "fire",
  "shelter",
  "home",
  "xp-boost",
  "crouch",
];

export const VITAL_ICON_PATHS: Readonly<Record<VitalKey, string>> = {
  // Upward level-up arrow with crisp inner plus bar
  xp: "M12 2.5L4.5 10.5h4.2V21h6.6V10.5h4.2L12 2.5Zm-1 9h2v2h2v2h-2v2h-2v-2H9v-2h2v-2Z",
  // Carry weight / anvil silhouette
  weight:
    "M8.5 5a3.5 3.5 0 0 1 7 0v1.5h2.2l1.8 12.5a1.5 1.5 0 0 1-1.5 1.7H6a1.5 1.5 0 0 1-1.5-1.7L6.3 6.5h2.2V5Zm2 1.5h3V5a1.5 1.5 0 0 0-3 0v1.5Z",
  // Oxygen rising air bubbles silhouette
  oxygen:
    "M9.5 13a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Zm7-5.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM12 2.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z",
  water: "M12 2.8C12 2.8 5.5 10.2 5.5 14.8a6.5 6.5 0 0 0 13 0C18.5 10.2 12 2.8 12 2.8Z",
  food: "M15.8 4.2a4.6 4.6 0 0 1 4 6.8c-1.1 2-3.4 3.4-5.9 4.2l-3.7 3.7a1.8 1.8 0 0 1-2.5 0 1.8 1.8 0 0 1-2.5-2.5 1.8 1.8 0 0 1 0-2.5l3.7-3.7c.8-2.5 2.2-4.8 4.2-5.9.9-.5 1.8-.3 2.7-.1Z",
  stamina: "M13.5 2.5L5.2 13.5h5.6l-1.3 8 8.3-11h-5.6l1.3-8Z",
  health: "M9 3.5h6v5.5h5.5v6H15v5.5H9V15H3.5V9H9V3.5Z",
};

export const STATUS_ICON_SPECS: Readonly<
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
  home: {
    label: "HOME",
    color: "#4FE8FF",
    path: "M12 2.8L2.5 10.5h2.2V20.5h14.6V10.5h2.2L12 2.8Zm0 4.2l4.5 3.6V18h-3v-4.5h-3V18h-3v-7.4L12 7Z",
  },
  "xp-boost": {
    label: "2X XP",
    color: "#FACC15",
    path: "M12 2.5l2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 16.5l-5.4 2.8 1-6.1-4.4-4.3 6.1-.9L12 2.5Z",
  },
  crouch: {
    label: "CROUCH",
    color: "#93C5FD",
    path: "M13 4.5a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4Zm-5.5 6.8l3.8-1.5 3.4 2.4-2.1 2.7 3.8 1.6-1 2.2-5.4-2.1 1.6-2.8-2.3-1-2.5 2.3-1.4-1.5 2.1-2.3Z",
  },
};

export const TOOL_ICON_PATHS: Readonly<Record<ToolTierId, string>> = {
  fists:
    "M7 12V7.5a1.5 1.5 0 0 1 3 0V11h1V6.5a1.5 1.5 0 0 1 3 0V11h1V7.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6H9.5A4.5 4.5 0 0 1 5 15.5V11a1.5 1.5 0 0 1 2 1Z",
  "stone-pick":
    "M4.5 19.5l9.2-9.2 1.8 1.8-9.2 9.2-1.8-1.8ZM10 5.5c3.5-1.5 7.5-.8 10.5 2.2l-2.8 2.8c-1.8-1.8-4.2-2.4-6.2-1.6L10 5.5Z",
  "metal-pick":
    "M4 20l9.6-9.6 2 2L6 22l-2-2ZM9.2 5c3.9-1.8 8.4-.9 11.6 2.3l-3 3c-2-2-4.6-2.6-6.8-1.8L9.2 5Z",
  "stone-hatchet":
    "M5 19.5l9.5-9.5 1.8 1.8-9.5 9.5L5 19.5ZM12 5l6.5 1.2c1.4 2.4 1.5 5.4-.3 7.5L13.5 9 12 5Z",
  "metal-hatchet":
    "M4.5 20l9.8-9.8 2 2-9.8 9.8-2-2ZM11.5 4.5l7.4 1.4c1.6 2.6 1.6 5.8-.4 8.1l-5-5-2-4.5Z",
  "wooden-spear": "M4.5 19.5l11-11 1.4 1.4-11 11-1.4-1.4ZM14.5 5.5L20.5 3.5l-2 6-4-4Z",
  pike: "M3.5 20.5l11.6-11.6 1.6 1.6L5.1 22.1l-1.6-1.6ZM13.5 4.5L21 2.8l-1.7 7.5-2.1-2.1-1.8 1.8-1.9-1.9 1.8-1.8-1.8-1.8Z",
  "wooden-club":
    "M5 19l4.8-4.8 1.4 1.4L6.4 20.4 5 19Zm5.2-6.2l5.6-7.6c1.1-1.4 3.2-1.3 4.1.2s.3 3.4-1.2 4.3l-7.2 4.8-1.3-1.7Z",
  slingshot:
    "M11 21v-7.2L6.2 6.2a1.3 1.3 0 0 1 2.2-1.4L12 10.5l3.6-5.7a1.3 1.3 0 0 1 2.2 1.4L13 13.8V21h-2ZM8 6.5h8",
  "tranq-bow": "M7.5 4.5c6.5 2.5 9 7.5 9 15M7.5 4.5v15M5 12h14m-2.5-2.5L19.5 12l-3 2.5",
  crossbow: "M4 12h16M13 4v16M7.5 6.5L13 4l5.5 2.5M17.5 9.5L20.5 12l-3 2.5",
  torch:
    "M10.5 12h3l-.7 9h-1.6l-.7-9ZM12 3c2.4 2.2 3.8 4.4 3.8 6.3a3.8 3.8 0 0 1-7.6 0C8.2 7.4 9.6 5.2 12 3Z",
  food: VITAL_ICON_PATHS.food,
  bola: "M6.5 17.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm11-5a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8.8 12.6C10.5 9.8 13 8.4 15.2 9.4",
};

export const TOOL_ICON_COLORS: Readonly<Record<ToolTierId, string>> = {
  fists: "#d8c3a5",
  "stone-pick": "#9ec5d8",
  "metal-pick": "#b8dcff",
  "stone-hatchet": "#cbd5e1",
  "metal-hatchet": "#d6ecff",
  "wooden-spear": "#e8c488",
  pike: "#c7e4ff",
  "wooden-club": "#c79663",
  slingshot: "#d6a46c",
  "tranq-bow": "#c084fc",
  crossbow: "#a78bfa",
  torch: "#ff9f43",
  food: "#f59e0b",
  bola: "#e2b872",
};

export const RECIPE_ICON_META: Readonly<
  Record<
    CraftRecipeId,
    { readonly path: string; readonly color: string; readonly stroke?: boolean }
  >
> = {
  "stone-pick": { path: TOOL_ICON_PATHS["stone-pick"], color: TOOL_ICON_COLORS["stone-pick"] },
  "metal-pick": { path: TOOL_ICON_PATHS["metal-pick"], color: TOOL_ICON_COLORS["metal-pick"] },
  "stone-hatchet": {
    path: TOOL_ICON_PATHS["stone-hatchet"],
    color: TOOL_ICON_COLORS["stone-hatchet"],
  },
  "metal-hatchet": {
    path: TOOL_ICON_PATHS["metal-hatchet"],
    color: TOOL_ICON_COLORS["metal-hatchet"],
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
  pike: { path: TOOL_ICON_PATHS.pike, color: TOOL_ICON_COLORS.pike },
  "wooden-club": { path: TOOL_ICON_PATHS["wooden-club"], color: TOOL_ICON_COLORS["wooden-club"] },
  bola: { path: TOOL_ICON_PATHS.bola, color: TOOL_ICON_COLORS.bola, stroke: true },
  "thatch-hut": {
    path: "M12 3.5L3 11h2.5v9h13v-9H21L12 3.5Zm-2 9.5h4v7h-4v-7Z",
    color: "#d8be7b",
  },
  foundation: {
    path: "M3 13l9-5 9 5-9 5-9-5Zm0 3.5l9 5 9-5",
    color: "#d8be7b",
    stroke: true,
  },
  wall: {
    path: "M4 5h16v14H4V5Zm0 4.5h16M4 14.5h16M10 5v4.5M14 9.5v5M10 14.5V19",
    color: "#c69c6d",
    stroke: true,
  },
  doorframe: {
    path: "M4 4.5h16v15H4v-15ZM9 19.5v-9h6v9",
    color: "#b88a58",
    stroke: true,
  },
  roof: {
    path: "M2.5 14L12 6l9.5 8H2.5Zm4 0v5h11v-5",
    color: "#d2aa74",
    stroke: true,
  },
  "storage-box": {
    path: "M4 7.5h16v12H4v-12Zm0 4h16M10 11.5v3h4v-3",
    color: "#c69257",
    stroke: true,
  },
  "mortar-pestle": {
    path: "M4.5 11.5h15a7.5 7.5 0 0 1-15 0Zm9.5-6.5l4-2-2.2 7.5",
    color: "#94a3b8",
    stroke: true,
  },
  "hide-armor": {
    path: "M8 4l4 2 4-2 4 3-2 4-2-1v10H8V10l-2 1-2-4 4-3Z",
    color: "#d6a46c",
  },
  "flak-armor": {
    path: "M7.5 3.5L12 5.8l4.5-2.3 4.2 3.2-2.2 4.5-2-1V20.5h-9V10.2l-2 1-2.2-4.5 4.2-3.2Z",
    color: "#b6d5eb",
  },
  slingshot: { path: TOOL_ICON_PATHS.slingshot, color: TOOL_ICON_COLORS.slingshot, stroke: true },
  "parasaur-saddle": {
    path: "M5 14c1-5 5-7 7-7s6 2 7 7l-2.5 4h-9L5 14Zm4-2h6",
    color: "#86efac",
    stroke: true,
  },
  "dino-saddle": {
    path: "M5 14c1-5 5-7 7-7s6 2 7 7l-2.5 4h-9L5 14Zm3-1h8M12 7v5",
    color: "#5eead4",
    stroke: true,
  },
  "wood-shelter": {
    path: "M12 3L2.5 10.5H5V20h14v-9.5h2.5L12 3ZM8 13h3v7H8v-7Zm5 0h3v3.5h-3V13Z",
    color: "#b07d4f",
  },
  "refining-forge": {
    path: "M7 20V10l2-6h6l2 6v10H7Zm2.5-6a2.5 2.5 0 0 1 5 0v6h-5v-6Z",
    color: "#fb923c",
    stroke: true,
  },
  smithy: {
    path: "M3.5 9.5h15l2 2.5-3 2v5.5H6.5V14l-3-2V9.5Zm4-4.5h9v4.5h-9V5Z",
    color: "#cbd5e1",
    stroke: true,
  },
  sedative: {
    path: "M9 3.5h6v2l3.5 6.8a5.5 5.5 0 0 1-5 7.7h-3a5.5 5.5 0 0 1-5-7.7L9 5.5v-2Z",
    color: "#a855f7",
  },
  flintpowder: {
    path: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z",
    color: "#facc15",
  },
  gunpowder: {
    path: "M6 17l4-8h4l4 8H6Zm4-11.5h4",
    color: "#94a3b8",
    stroke: true,
  },
  "smelt-ingot": {
    path: "M5 17l3-8h8l3 8H5Zm3-5h8",
    color: "#cbd5e1",
    stroke: true,
  },
  "tranq-bow": {
    path: TOOL_ICON_PATHS["tranq-bow"],
    color: TOOL_ICON_COLORS["tranq-bow"],
    stroke: true,
  },
  crossbow: {
    path: TOOL_ICON_PATHS.crossbow,
    color: TOOL_ICON_COLORS.crossbow,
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

// Subtle inline SVG hexagonal honeycomb data-URI for holographic slate panels
const HEX_GRID_BG =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='28' height='24' viewBox='0 0 28 24'%3E%3Cpath d='M7 0L14 4V12L7 16L0 12V4Z M21 12L28 16V24L21 28L14 24V16Z' fill='none' stroke='%234fe8ff' stroke-opacity='0.085' stroke-width='0.9'/%3E%3C/svg%3E\")";

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

export function createKeycap(doc: Document, label: string, inline = false): HTMLSpanElement {
  const el = doc.createElement("span");
  el.className = inline ? "primal-keycap inline" : "primal-keycap";
  el.textContent = label;
  return el;
}

export type SvgTagName = "svg" | "path" | "polygon" | "polyline" | "circle" | "rect" | "line" | "g";

export function createSvgElement(doc: Document, tag: SvgTagName): Element {
  if (typeof doc.createElementNS === "function") {
    return doc.createElementNS(SVG_NS, tag);
  }
  return doc.createElement("span");
}

export function buildIconSvg(
  doc: Document,
  pathData: string,
  fillHex: string,
  sizePx: number,
  strokeOnly = false,
  silhouetteOutlineHex?: string,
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
    pathData.includes("M8.8 12.6") ||
    pathData.includes("M4 12h16M13 4v16");
  if (silhouetteOutlineHex) {
    path.setAttribute("fill", useStroke ? "none" : "#0D1F29");
    path.setAttribute("stroke", silhouetteOutlineHex);
    path.setAttribute("stroke-width", "1.65");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
  } else if (useStroke) {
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

/** One control and what it does, for both devices. An empty device list hides the hint there. */
export interface ControlHint {
  readonly xbox: readonly InlineHintToken[];
  readonly keys: readonly string[];
  readonly label: string;
  readonly tone?: "danger";
}

/** Appends `[button] label`, or nothing when the hint has no control on this device. */
export function appendControlHint(
  doc: Document,
  parent: HTMLElement,
  hint: ControlHint,
  useXbox: boolean,
  sizePx: number,
): HTMLSpanElement | null {
  if ((useXbox ? hint.xbox.length : hint.keys.length) === 0) {
    return null;
  }
  const pair = doc.createElement("span");
  pair.className = hint.tone ? `primal-hint-pair ${hint.tone}` : "primal-hint-pair";
  if (useXbox) {
    appendInlineHintElements(doc, pair, hint.xbox, { sizePx, inline: true });
  } else {
    for (let i = 0; i < hint.keys.length; i += 1) {
      if (i > 0) {
        const sep = doc.createElement("span");
        sep.textContent = "/";
        pair.appendChild(sep);
      }
      pair.appendChild(createKeycap(doc, hint.keys[i] ?? "", true));
    }
  }
  const label = doc.createElement("span");
  label.textContent = hint.label;
  pair.appendChild(label);
  parent.appendChild(pair);
  return pair;
}

export function renderControlHints(
  parent: HTMLElement,
  hints: readonly ControlHint[],
  useXbox: boolean,
  sizePx: number,
): void {
  parent.textContent = "";
  for (const hint of hints) {
    appendControlHint(parent.ownerDocument, parent, hint, useXbox, sizePx);
  }
}

export const HUD_STYLES = `
.primal-hud-root {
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
.primal-hud-root * {
  box-sizing: border-box;
}

@keyframes primal-pulse-crimson {
  0%, 100% {
    border-color: #ff4545;
    box-shadow: 0 0 12px rgba(239, 68, 68, 0.72);
  }
  50% {
    border-color: #fca5a5;
    box-shadow: 0 0 20px rgba(239, 68, 68, 0.96);
  }
}

/* ---- Holographic Hex-Grid Slate Panel (Translucent Slate Only) ---- */
.primal-panel {
  background-color: rgba(8, 28, 36, 0.86);
  background-image: ${HEX_GRID_BG}, linear-gradient(155deg, rgba(16, 48, 62, 0.84) 0%, rgba(7, 22, 32, 0.9) 100%);
  border: 1.5px solid rgba(79, 232, 255, 0.68);
  border-radius: 6px;
  box-shadow:
    0 8px 24px rgba(0, 8, 16, 0.62),
    inset 0 1px 0 rgba(142, 255, 255, 0.24),
    inset 0 0 0 1px rgba(79, 232, 255, 0.14);
}
.primal-keycap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  padding: 2px 6px;
  border-radius: 4px;
  background: #0d2a3a;
  border: 1.5px solid #4fe8ff;
  color: #ecfbff;
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.3px;
  line-height: 1.2;
  box-shadow: 0 2px 0 rgba(0, 10, 18, 0.78);
  white-space: nowrap;
}
.primal-keycap.inline {
  padding: 1px 5px;
  font-size: 12px;
  margin: 0 2px;
}

/* ---- Full-Screen Edge Vignettes ---- */
.primal-vignette {
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0;
}
.primal-vignette.hurt {
  background: radial-gradient(circle at center, rgba(230, 69, 69, 0) 52%, rgba(220, 38, 38, 0.66) 100%);
}
.primal-vignette.cold {
  background: radial-gradient(circle at center, rgba(59, 184, 255, 0) 56%, rgba(56, 189, 248, 0.42) 100%);
}
.primal-vignette.venom {
  background: radial-gradient(circle at center, rgba(54, 196, 48, 0.08) 38%, rgba(44, 188, 38, 0.56) 82%, rgba(18, 92, 16, 0.78) 100%);
}
.primal-vignette.underwater {
  background: radial-gradient(circle at center, rgba(16, 148, 178, 0.06) 44%, rgba(8, 86, 120, 0.52) 86%, rgba(4, 38, 62, 0.76) 100%);
}
.primal-vignette.heat {
  background: radial-gradient(circle at center, rgba(255, 132, 42, 0) 54%, rgba(234, 88, 12, 0.44) 88%, rgba(185, 28, 28, 0.58) 100%);
}

/* ---- Live Gameplay Layer ---- */
.primal-playing-hud {
  position: absolute;
  inset: 0;
  display: none;
}
.primal-playing-hud.visible {
  display: block;
}

/* ---- Top-Left: Day/Clock/Biome, Milestones & Stacked Harvest Feed ---- */
.primal-top-left {
  position: absolute;
  top: 14px;
  left: 18px;
  width: 304px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.primal-env-card {
  padding: 8px 12px;
  border-left: 3.5px solid #4fe8ff;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.primal-env-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.primal-clock-text {
  font-size: 16.5px;
  font-weight: 900;
  letter-spacing: 0.65px;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.primal-temp-pill {
  font-size: 13px;
  font-weight: 900;
  color: #93e7ff;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.primal-temp-pill.cold {
  color: #7dd3fc;
}
.primal-temp-pill.warm {
  color: #fdba74;
}
.primal-temp-pill.hot {
  color: #ff8a38;
}
.primal-biome-text {
  font-size: 12.5px;
  font-weight: 800;
  letter-spacing: 0.8px;
  text-transform: uppercase;
  color: #8cefff;
  white-space: nowrap;
}
.primal-obelisk-dist {
  font-size: 12.5px;
  font-weight: 900;
  letter-spacing: 0.3px;
  color: #5cebff;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.primal-env-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  margin-top: 2px;
}
.primal-milestones-card {
  padding: 7px 11px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.primal-milestones-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 1.2px;
  text-transform: uppercase;
  color: #66f0ff;
  border-bottom: 1px solid rgba(79, 232, 255, 0.28);
  padding-bottom: 3px;
}
.primal-milestone-row {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 13px;
  font-weight: 700;
  color: #d2f2fa;
}
.primal-milestone-row.done {
  color: #6ee7b7;
}
.primal-milestone-check {
  width: 16px;
  height: 16px;
  border-radius: 3px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 900;
  border: 1.5px solid rgba(79, 232, 255, 0.58);
  color: #4fe8ff;
  flex-shrink: 0;
}
.primal-milestone-row.done .primal-milestone-check {
  background: rgba(16, 185, 129, 0.28);
  border-color: #34d399;
  color: #a7f3d0;
}
.primal-pack-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  margin-top: 2px;
}
.primal-mini-chip {
  padding: 2px 7px;
  border-radius: 4px;
  background: rgba(10, 36, 50, 0.92);
  border: 1px solid rgba(79, 232, 255, 0.52);
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.3px;
  text-transform: uppercase;
  color: #9befff;
  white-space: nowrap;
  flex-shrink: 0;
}
.primal-mini-chip.armor {
  border-color: rgba(251, 191, 36, 0.72);
  color: #fde68a;
}
.primal-mini-chip.weather-rain {
  border-color: rgba(56, 189, 248, 0.72);
  color: #bae6fd;
}
.primal-mini-chip.weather-fog {
  border-color: rgba(148, 163, 184, 0.72);
  color: #e2e8f0;
}
.primal-mini-chip.waterskin {
  border-color: rgba(59, 184, 255, 0.75);
  color: #7ee7ff;
}
.primal-mini-chip.camera {
  border-color: rgba(192, 132, 252, 0.72);
  color: #e9d5ff;
}
.primal-mini-chip.xp-boost {
  border-color: rgba(250, 204, 21, 0.82);
  background: rgba(42, 32, 6, 0.92);
  color: #fef08a;
}
.primal-mini-chip.spoil {
  border-color: rgba(134, 239, 172, 0.68);
  background: rgba(10, 38, 30, 0.92);
  color: #bbf7d0;
  font-variant-numeric: tabular-nums;
}
.primal-mini-chip.spoil.urgent {
  border-color: rgba(251, 191, 36, 0.9);
  background: rgba(54, 32, 6, 0.94);
  color: #fef08a;
}

/* ---- Left-Side Stacked Harvest & Event Feed (Pooled Fixed Rows) ---- */
.primal-harvest-feed {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  margin-top: 2px;
}
.primal-feed-row {
  display: none;
  max-width: 292px;
  padding: 4px 10px;
  border-radius: 4px;
  background: rgba(6, 22, 30, 0.86);
  border-left: 3px solid #4fe8ff;
  border-top: 1px solid rgba(79, 232, 255, 0.25);
  border-right: 1px solid rgba(79, 232, 255, 0.2);
  border-bottom: 1px solid rgba(79, 232, 255, 0.2);
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.3px;
  color: #ebfbff;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.9);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.primal-feed-row.visible {
  display: block;
}

/* ---- Top-Center: Holographic Compass, Boss HP Bar, Journal Dossier & Toast ---- */
.primal-compass-wrap {
  position: absolute;
  top: 14px;
  left: 50%;
  transform: translateX(-50%);
  width: 460px;
  padding: 5px 13px 7px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.primal-compass-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.8px;
  color: #8be8ff;
  font-variant-numeric: tabular-nums;
}
.primal-compass-track {
  position: relative;
  height: 22px;
  border-radius: 4px;
  background: rgba(4, 15, 24, 0.88);
  border: 1px solid rgba(79, 232, 255, 0.36);
  overflow: hidden;
}
.primal-compass-center-tick {
  position: absolute;
  left: 50%;
  top: 0;
  bottom: 0;
  width: 2px;
  margin-left: -1px;
  background: rgba(142, 255, 255, 0.72);
}
.primal-compass-marker {
  position: absolute;
  top: 50%;
  transform: translate(-50%, -50%);
  display: none;
  align-items: center;
  gap: 3px;
  padding: 0 4px;
  border-radius: 3px;
  background: rgba(4, 15, 24, 0.8);
  font-size: 13px;
  font-weight: 900;
  line-height: 1.25;
  white-space: nowrap;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.9);
}
.primal-compass-marker.visible {
  display: inline-flex;
}
.primal-compass-marker.off-edge {
  opacity: 0.58;
  background: none;
}
.primal-compass-marker.obelisk {
  color: #4fe8ff;
}
.primal-compass-marker.beacon {
  color: #ffcb47;
}
.primal-compass-marker.bed {
  color: #6ee7b7;
}
.primal-compass-marker.death {
  color: #4ade80;
}

/* ---- Alpha Rex Obelisk Guardian Boss Bar ---- */
.primal-boss-bar {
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
.primal-boss-bar.visible {
  display: flex;
}
.primal-boss-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.primal-boss-name {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #fef08a;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.9);
}
.primal-boss-hp {
  font-size: 13px;
  font-weight: 900;
  color: #fecaca;
  font-variant-numeric: tabular-nums;
}
.primal-boss-track {
  height: 11px;
  border-radius: 4px;
  background: rgba(8, 4, 6, 0.94);
  border: 1px solid rgba(251, 191, 36, 0.55);
  overflow: hidden;
}
.primal-boss-fill {
  height: 100%;
  width: 100%;
  transform-origin: left center;
  transform: scaleX(1);
  background: linear-gradient(90deg, #b91c1c 0%, #ef4444 55%, #f59e0b 100%);
}

/* ---- Field Journal Dossier Banner ---- */
.primal-journal-banner {
  position: absolute;
  top: 74px;
  left: 50%;
  transform: translateX(-50%);
  width: 520px;
  padding: 10px 16px;
  display: none;
  flex-direction: column;
  gap: 4px;
  background-color: rgba(24, 20, 14, 0.94);
  background-image: ${HEX_GRID_BG}, linear-gradient(150deg, rgba(46, 36, 22, 0.92) 0%, rgba(12, 28, 36, 0.94) 100%);
  border: 2px solid #facc15;
  border-radius: 6px;
  box-shadow: 0 0 24px rgba(250, 204, 21, 0.32), 0 10px 26px rgba(0, 0, 0, 0.72);
  z-index: 22;
}
.primal-journal-banner.visible {
  display: flex;
}
.primal-journal-banner.boss-offset {
  top: 132px;
}
.primal-journal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.primal-journal-kicker {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 1.2px;
  text-transform: uppercase;
  color: #fde047;
}
.primal-journal-xp-pill {
  padding: 1.5px 7px;
  border-radius: 4px;
  background: rgba(250, 204, 21, 0.22);
  border: 1px solid #facc15;
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.4px;
  color: #fef9c3;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.primal-journal-title {
  font-size: 15px;
  font-weight: 900;
  letter-spacing: 0.5px;
  color: #ffffff;
}
.primal-journal-excerpt {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.35;
  color: #f3e8d2;
  font-style: italic;
}

.primal-toast {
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
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.35px;
  text-align: center;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.55);
  z-index: 20;
}
.primal-toast.visible {
  display: block;
}
.primal-toast.boss-offset {
  top: 132px;
}
.primal-toast.journal-offset {
  top: 208px;
}
.primal-toast.boss-offset.journal-offset {
  top: 266px;
}
.primal-toast.gain {
  border-color: #34d399;
  color: #d1fae5;
}
.primal-toast.warn {
  border-color: #f59e0b;
  color: #fef3c7;
  background: rgba(38, 22, 8, 0.95);
}
.primal-toast.tame {
  border-color: #4ade80;
  color: #dcfce7;
  background: rgba(8, 34, 24, 0.95);
}
.primal-toast.level {
  border-color: #facc15;
  color: #fef9c3;
  background: rgba(24, 28, 12, 0.95);
}

/* ---- Compact Non-Obstructing Dino Scan (Right-Aligned so Obelisk Spire Stays Clear) ---- */
.primal-dino-scan {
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
.primal-dino-scan.visible {
  display: flex;
}
.primal-dino-scan.mount-below {
  top: 158px;
}
.primal-dino-scan.hostile {
  border-color: #ff5a4e;
}
.primal-dino-scan.unconscious {
  border-color: #c084fc;
}
.primal-dino-scan.tamed {
  border-color: #4ade80;
}
.primal-scan-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.primal-scan-name {
  font-size: 14.5px;
  font-weight: 900;
  letter-spacing: 0.45px;
  line-height: 1.2;
  color: #fde68a;
  white-space: normal;
  overflow-wrap: break-word;
}
.primal-dino-scan.boss .primal-scan-name {
  font-size: 13.5px;
  letter-spacing: 0.3px;
}
.primal-dino-scan.hostile .primal-scan-name {
  color: #fca5a5;
}
.primal-dino-scan.tamed .primal-scan-name {
  color: #86efac;
}
.primal-dino-scan.unconscious .primal-scan-name {
  color: #e9d5ff;
}
.primal-scan-badges {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
.primal-scan-tag {
  padding: 1.5px 6px;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  background: rgba(245, 208, 97, 0.18);
  border: 1px solid #f5d061;
  color: #fef3c7;
  white-space: nowrap;
}
.primal-scan-tag.hostile {
  background: rgba(255, 90, 78, 0.22);
  border-color: #ff5a4e;
  color: #fecaca;
}
.primal-scan-tag.unconscious {
  background: rgba(192, 132, 252, 0.22);
  border-color: #c084fc;
  color: #f3e8ff;
}
.primal-scan-tag.tamed {
  background: rgba(74, 222, 128, 0.22);
  border-color: #4ade80;
  color: #dcfce7;
}
.primal-scan-sub {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
}
.primal-scan-diet {
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #9dd9eb;
}
.primal-scan-extra {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.primal-scan-chip {
  display: none;
  padding: 1px 6px;
  border-radius: 3px;
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.3px;
  text-transform: uppercase;
  white-space: nowrap;
}
.primal-scan-chip.visible {
  display: inline-block;
}
.primal-scan-chip.stance {
  background: rgba(79, 232, 255, 0.16);
  border: 1px solid rgba(79, 232, 255, 0.65);
  color: #aef4ff;
}
.primal-scan-chip.bola {
  background: rgba(251, 191, 36, 0.2);
  border: 1px solid #fbbf24;
  color: #fef08a;
}
.primal-scan-chip.bleed {
  background: rgba(239, 68, 68, 0.26);
  border: 1px solid #f87171;
  color: #fecaca;
}
.primal-scan-chip.passive {
  background: rgba(16, 185, 129, 0.22);
  border: 1px solid #34d399;
  color: #a7f3d0;
}
.primal-bar-row {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.primal-bar-row.hidden {
  display: none;
}
.primal-bar-meta {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.45px;
  color: #d4f3fc;
  font-variant-numeric: tabular-nums;
}
.primal-bar-track {
  height: 7px;
  border-radius: 3px;
  background: rgba(4, 14, 22, 0.94);
  border: 1px solid rgba(148, 163, 184, 0.3);
  overflow: hidden;
}
.primal-bar-fill {
  height: 100%;
  width: 100%;
  transform-origin: left center;
  transform: scaleX(1);
}
.primal-bar-fill.hp {
  background: linear-gradient(90deg, #dc2626, #f87171);
}
.primal-dino-scan.tamed .primal-bar-fill.hp {
  background: linear-gradient(90deg, #16a34a, #4ade80);
}
.primal-bar-fill.torpor {
  background: linear-gradient(90deg, #7e22ce, #c084fc);
}
.primal-bar-fill.tame {
  background: linear-gradient(90deg, #d97706, #fbbf24);
}
.primal-bar-fill.stamina {
  background: linear-gradient(90deg, #d97706, #facc15);
}

/* ---- Top-Right: Mounted Dino Vitals ---- */
.primal-mount-card {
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
.primal-mount-card.visible {
  display: flex;
}
.primal-mount-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.primal-mount-kicker {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: #6ee7b7;
}
.primal-mount-name {
  font-size: 15px;
  font-weight: 900;
  color: #ffffff;
}
.primal-mount-mode-badge {
  display: none;
  padding: 1px 6px;
  border-radius: 3px;
  background: rgba(79, 232, 255, 0.18);
  border: 1px solid #4fe8ff;
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.3px;
  text-transform: uppercase;
  color: #bef7ff;
  align-self: flex-start;
}
.primal-mount-mode-badge.visible {
  display: inline-block;
}
.primal-mount-hints {
  margin-top: 2px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 800;
  color: #bae6fd;
}

/* ---- Center Crosshair, ADS Tension Brackets, Hitmarker & Pooled Damage Numbers ---- */
.primal-crosshair {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 34px;
  height: 34px;
  margin-left: -17px;
  margin-top: -17px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.primal-crosshair-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #ecfbff;
  border: 1px solid rgba(4, 15, 24, 0.9);
  box-shadow: 0 0 6px rgba(79, 232, 255, 0.9);
}
.primal-crosshair.active .primal-crosshair-dot {
  width: 7px;
  height: 7px;
  background: #4ade80;
  box-shadow: 0 0 9px rgba(74, 222, 128, 0.95);
}
.primal-ads-brackets {
  position: absolute;
  inset: 0;
  display: none;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}
.primal-ads-brackets.visible {
  display: flex;
}
.primal-ads-bracket {
  position: absolute;
  width: 7px;
  height: 18px;
  border: 2px solid #4fe8ff;
  box-shadow: 0 0 6px rgba(79, 232, 255, 0.75);
}
.primal-ads-bracket.left {
  border-right: none;
  border-radius: 3px 0 0 3px;
}
.primal-ads-bracket.right {
  border-left: none;
  border-radius: 0 3px 3px 0;
}
.primal-hitmarker {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 34px;
  height: 34px;
  margin-left: -17px;
  margin-top: -17px;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  opacity: 0;
  z-index: 14;
}
.primal-hitmarker.visible {
  opacity: 1;
  filter: drop-shadow(0 0 4px rgba(255, 46, 46, 0.8));
}
.primal-hitmarker.visible.torpor {
  filter: drop-shadow(0 0 4px rgba(192, 132, 252, 0.85));
}
.primal-dmg-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
  z-index: 15;
}
.primal-dmg-num {
  position: absolute;
  left: 0;
  top: 0;
  display: none;
  font-size: 21px;
  font-weight: 900;
  letter-spacing: 0.5px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  -webkit-text-stroke: 1.5px rgba(4, 12, 18, 0.96);
  paint-order: stroke fill;
  text-shadow:
    -1.5px -1.5px 0 #040d14,
    1.5px -1.5px 0 #040d14,
    -1.5px 1.5px 0 #040d14,
    1.5px 1.5px 0 #040d14,
    0 3px 7px rgba(0, 0, 0, 0.95);
}
.primal-dmg-num.visible {
  display: block;
}
.primal-dmg-num.damage {
  color: #fde047;
}
.primal-dmg-num.torpor {
  color: #e9d5ff;
}

.primal-prompt-pill {
  position: absolute;
  left: 50%;
  top: calc(50% + 28px);
  transform: translateX(-50%);
  display: none;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  min-width: 230px;
  max-width: 560px;
  padding: 8px 15px;
  border: 1.5px solid #4fe8ff;
}
.primal-prompt-pill.visible {
  display: flex;
}
.primal-prompt-pill.invalid {
  border-color: #f87171;
}
.primal-prompt-title {
  font-size: 12.5px;
  font-weight: 900;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  color: #8cefff;
  text-align: center;
}
.primal-prompt-line {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  font-size: 15px;
  font-weight: 900;
  color: #ffffff;
  white-space: nowrap;
}
.primal-prompt-line.secondary {
  font-size: 13.5px;
  font-weight: 800;
  color: #d8b4fe;
}
.primal-prompt-line.hidden {
  display: none;
}

/* ---- Bottom-Left: Status Effects Strip ---- */
.primal-status-strip {
  position: absolute;
  left: 18px;
  bottom: 16px;
  display: flex;
  align-items: flex-end;
  gap: 6px;
  flex-wrap: wrap;
  max-width: 326px;
}
.primal-status-badge {
  display: none;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 60px;
  height: 48px;
  border-radius: 6px;
  background: rgba(6, 20, 28, 0.9);
  border: 1.5px solid rgba(79, 232, 255, 0.65);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.56);
  gap: 2px;
}
.primal-status-badge.visible {
  display: flex;
}
.primal-status-badge.cold {
  border-color: #38bdf8;
}
.primal-status-badge.hot {
  border-color: #ff8a38;
}
.primal-status-badge.injured {
  border-color: #f87171;
}
.primal-status-badge.encumbered {
  border-color: #fbbf24;
}
.primal-status-badge.venom {
  border-color: #4ade80;
}
.primal-status-badge.fire {
  border-color: #fb923c;
}
.primal-status-badge.shelter {
  border-color: #34d399;
}
.primal-status-badge.home {
  border-color: #4fe8ff;
}
.primal-status-badge.xp-boost {
  border-color: #facc15;
  background: rgba(42, 32, 6, 0.92);
}
.primal-status-badge.crouch {
  border-color: #93c5fd;
}
.primal-status-label {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.2px;
  color: #e8faff;
  line-height: 1;
}

/* ---- Bottom-Right: Player Torpor Alert + Vertical Vitals Stack ---- */
.primal-vitals-dock {
  position: absolute;
  right: 18px;
  bottom: 16px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
}
.primal-player-torpor {
  display: none;
  flex-direction: column;
  gap: 3px;
  width: 172px;
  padding: 5px 8px;
  border-radius: 5px;
  background: rgba(24, 10, 38, 0.92);
  border: 1.5px solid #c084fc;
  box-shadow: 0 0 14px rgba(192, 132, 252, 0.44);
}
.primal-player-torpor.visible {
  display: flex;
}
.primal-player-torpor.unconscious {
  border-color: #f87171;
  background: rgba(44, 10, 24, 0.94);
}
.primal-torpor-head {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.3px;
  color: #e9d5ff;
  font-variant-numeric: tabular-nums;
}
.primal-vitals-stack {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.primal-vital-row {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 7px;
}
.primal-vital-row.conditional {
  display: none;
}
.primal-vital-row.conditional.visible {
  display: flex;
}
.primal-vital-num {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.4px;
  color: #f0fcff;
  background: rgba(6, 20, 28, 0.84);
  border: 1px solid rgba(79, 232, 255, 0.36);
  border-radius: 5px;
  padding: 2px 7px;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.9);
  font-variant-numeric: tabular-nums;
  min-width: 62px;
  text-align: right;
  white-space: nowrap;
}
.primal-vital-num.level-ready {
  background: rgba(42, 30, 6, 0.92);
  border-color: #facc15;
  color: #fef08a;
}
.primal-vital-num.warn {
  background: rgba(46, 12, 12, 0.9);
  border-color: #f87171;
  color: #fecaca;
}
.primal-vital-cell {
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
.primal-vital-cell.low {
  border-color: #f87171;
  box-shadow: 0 0 11px rgba(239, 68, 68, 0.62);
}
.primal-vital-cell.oxygen-low {
  animation: primal-pulse-crimson 0.9s ease-in-out infinite;
}
.primal-vital-cell.level-ready {
  border-color: #facc15;
  box-shadow: 0 0 12px rgba(250, 204, 21, 0.65);
}
.primal-vital-fill {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 100%;
  transform-origin: bottom center;
  transform: scaleY(1);
  opacity: 0.88;
}
.primal-vital-fill.xp {
  background: linear-gradient(0deg, #0284c7, #66f0ff);
}
.primal-vital-cell.level-ready .primal-vital-fill.xp {
  background: linear-gradient(0deg, #ca8a04, #fde047);
}
.primal-vital-fill.weight {
  background: linear-gradient(0deg, #0e7490, #4fe8ff);
}
.primal-vital-cell.warn-weight .primal-vital-fill.weight {
  background: linear-gradient(0deg, #b45309, #fbbf24);
}
.primal-vital-cell.low .primal-vital-fill.weight {
  background: linear-gradient(0deg, #991b1b, #ef4444);
}
.primal-vital-fill.oxygen {
  background: linear-gradient(0deg, #0284c7, #52e5ff);
}
.primal-vital-cell.oxygen-low .primal-vital-fill.oxygen {
  background: linear-gradient(0deg, #991b1b, #ef4444);
}
.primal-vital-fill.water {
  background: linear-gradient(0deg, #0284c7, #3bb8ff);
}
.primal-vital-fill.food {
  background: linear-gradient(0deg, #b45309, #e8883a);
}
.primal-vital-fill.stamina {
  background: linear-gradient(0deg, #ca8a04, #f5c43d);
}
.primal-vital-fill.health {
  background: linear-gradient(0deg, #991b1b, #e64545);
}
.primal-vital-icon {
  position: relative;
  z-index: 1;
  width: 21px;
  height: 21px;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* ---- Bottom-Center: 7-Slot Holographic Hotbar with 3px Durability/Fuel Strips ---- */
.primal-hotbar-dock {
  position: absolute;
  left: 50%;
  bottom: 12px;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
}
.primal-hotbar-row {
  display: flex;
  align-items: center;
  gap: 6px;
  pointer-events: auto;
}
.primal-slot {
  position: relative;
  width: 78px;
  height: 64px;
  border-radius: 6px;
  background-color: rgba(8, 28, 38, 0.86);
  background-image: ${HEX_GRID_BG};
  border: 1.5px solid rgba(79, 232, 255, 0.44);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 4px 3px 5px;
  cursor: pointer;
  color: #ecfbff;
  font-family: inherit;
  box-shadow: 0 5px 14px rgba(0, 0, 0, 0.54);
}
.primal-slot:hover {
  border-color: #8effff;
}
.primal-slot.locked {
  opacity: 0.44;
  border-color: rgba(148, 163, 184, 0.25);
}
.primal-slot.active {
  background-color: rgba(18, 62, 84, 0.94);
  border: 2px solid #ffffff;
  box-shadow:
    0 0 0 2px rgba(79, 232, 255, 0.48),
    0 0 18px rgba(79, 232, 255, 0.46);
  transform: translateY(-2px);
}
.primal-slot-idx {
  position: absolute;
  top: 3px;
  left: 5px;
  font-size: 12px;
  font-weight: 900;
  color: #8cefff;
  line-height: 1;
}
.primal-slot-count {
  position: absolute;
  top: 3px;
  right: 5px;
  font-size: 12.5px;
  font-weight: 900;
  color: #fde68a;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.primal-slot-svg {
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-top: 5px;
}
.primal-slot-label {
  font-size: 12px;
  font-weight: 800;
  color: #dff8ff;
  max-width: 74px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-top: 2px;
}
.primal-slot-bar {
  position: absolute;
  left: 4px;
  right: 4px;
  bottom: 2px;
  height: 3px;
  border-radius: 2px;
  background: rgba(4, 14, 22, 0.85);
  overflow: hidden;
}
.primal-slot-bar-fill {
  display: block;
  width: 100%;
  height: 100%;
  transform-origin: left center;
  transform: scaleX(1);
  background: rgba(79, 232, 255, 0.55);
}
.primal-slot.active .primal-slot-bar-fill.ok {
  background: #54f27a;
}
.primal-slot-bar-fill.ok {
  background: #4fe8ff;
}
.primal-slot-bar-fill.mid {
  background: #fbbf24;
}
.primal-slot-bar-fill.low {
  background: #ef4444;
}
.primal-slot-bar-fill.fuel {
  background: #ff9f43;
}
.primal-slot.locked .primal-slot-bar-fill {
  background: rgba(148, 163, 184, 0.2);
}
.primal-hotbar-hints {
  display: inline-flex;
  align-items: center;
  gap: 14px;
  padding: 4px 14px;
  border-radius: 999px;
  background: rgba(7, 22, 32, 0.86);
  border: 1px solid rgba(79, 232, 255, 0.4);
  font-size: 13px;
  font-weight: 800;
  color: #bdeeff;
  white-space: nowrap;
}
.primal-hint-pair {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}

.primal-hint-pair.danger {
  padding: 1px 8px;
  border-radius: 4px;
  background: rgba(138, 22, 28, 0.94);
  box-shadow: 0 0 0 1px #f87171;
  color: #fee2e2;
}
.primal-hint-pair.hold {
  position: relative;
  padding: 2px 9px;
  border-radius: 4px;
  overflow: hidden;
  background: rgba(88, 18, 24, 0.92);
  box-shadow: inset 0 0 0 1px #f87171;
  color: #fee2e2;
}
.primal-hold-fill {
  position: absolute;
  inset: 0;
  transform-origin: left center;
  transform: scaleX(0);
  background: rgba(239, 68, 68, 0.72);
}
.primal-hint-pair.hold > :not(.primal-hold-fill) {
  position: relative;
  z-index: 1;
}

/* The open wheel owns the middle of the screen and its own button hints. */
.primal-playing-hud.wheel-open .primal-journal-banner,
.primal-playing-hud.wheel-open .primal-prompt-pill,
.primal-playing-hud.wheel-open .primal-crosshair,
.primal-playing-hud.wheel-open .primal-hotbar-hints {
  visibility: hidden;
}
.primal-playing-hud.wheel-open .primal-toast.journal-offset {
  top: 72px;
}

/* ---- Whistle Radial Wheel Overlay ---- */
.primal-whistle-overlay {
  background: rgba(4, 12, 20, 0.34);
  z-index: 26;
}
.primal-whistle-wheel {
  position: relative;
  width: 456px;
  height: 456px;
  border-radius: 50%;
  background-color: rgba(7, 24, 34, 0.84);
  background-image: ${HEX_GRID_BG};
  border: 2px solid rgba(79, 232, 255, 0.72);
  box-shadow: 0 0 34px rgba(79, 232, 255, 0.28), 0 14px 40px rgba(0, 0, 0, 0.65);
}
.primal-whistle-sector {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 128px;
  padding: 7px 6px;
  border-radius: 8px;
  background: rgba(10, 36, 50, 0.92);
  border: 1.5px solid rgba(79, 232, 255, 0.56);
  color: #dff9ff;
  font-family: inherit;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  cursor: pointer;
  text-align: center;
}
.primal-whistle-sector:hover {
  border-color: #8effff;
  background: rgba(18, 60, 82, 0.96);
}
.primal-whistle-sector.selected {
  background: rgba(24, 92, 118, 0.98);
  border: 2px solid #ffffff;
  outline: 2px solid #4fe8ff;
  outline-offset: 2px;
  color: #ffffff;
  box-shadow: 0 0 18px rgba(79, 232, 255, 0.6);
}
.primal-whistle-sector-title {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.2px;
  text-transform: uppercase;
  white-space: nowrap;
}
.primal-whistle-sector-sub {
  font-size: 12px;
  font-weight: 700;
  color: #9befff;
  white-space: nowrap;
}
.primal-whistle-center {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 126px;
  height: 126px;
  margin-left: -63px;
  margin-top: -63px;
  border-radius: 50%;
  background: rgba(6, 20, 30, 0.96);
  border: 2px solid #4fe8ff;
  color: #ecfbff;
  font-family: inherit;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  cursor: pointer;
  padding: 8px;
  text-align: center;
}
.primal-whistle-center-kicker {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.8px;
  color: #66f0ff;
}
.primal-whistle-center-active {
  font-size: 13px;
  font-weight: 900;
  color: #ffffff;
  line-height: 1.15;
}
.primal-whistle-center-close {
  font-size: 12px;
  font-weight: 800;
  color: #94a3b8;
}
.primal-whistle-hints {
  margin-top: 6px;
  display: inline-flex;
  align-items: center;
  gap: 16px;
  padding: 5px 16px;
  border-radius: 999px;
  background: rgba(7, 22, 32, 0.92);
  border: 1.5px solid rgba(79, 232, 255, 0.56);
  font-size: 13.5px;
  font-weight: 800;
  color: #cfeffb;
}

/* ---- Shared Overlay Backdrop & High-Contrast White-Focus Buttons ---- */
.primal-overlay {
  position: absolute;
  inset: 0;
  display: none;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  pointer-events: auto;
}
.primal-overlay.visible {
  display: flex;
}
.primal-btn {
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
.primal-btn:hover {
  border-color: #8effff;
  background: rgba(34, 102, 128, 0.94);
}
.primal-btn.selected {
  background: rgba(36, 114, 140, 0.96);
  border: 2px solid #ffffff;
  outline: 2px solid #8effff;
  outline-offset: 2px;
  color: #ffffff;
  box-shadow: 0 0 20px rgba(79, 232, 255, 0.5);
}
.primal-btn.primary {
  background: rgba(24, 88, 112, 0.94);
  border-color: #4fe8ff;
}
.primal-btn.danger {
  border-color: rgba(248, 113, 113, 0.72);
  background: rgba(74, 20, 26, 0.9);
}
.primal-btn.danger.selected {
  border-color: #ffffff;
  outline-color: #f87171;
  box-shadow: 0 0 18px rgba(239, 68, 68, 0.5);
}
.primal-btn.gold {
  border-color: rgba(250, 204, 21, 0.78);
  color: #fef9c3;
}
.primal-btn.gold.selected {
  border-color: #ffffff;
  outline-color: #fde047;
  box-shadow: 0 0 18px rgba(250, 204, 21, 0.5);
}

.primal-btn.confirm-armed,
.primal-btn.confirm-armed.selected {
  border-color: #fecaca;
  background: rgba(185, 28, 28, 0.96);
  color: #ffffff;
}
.primal-btn.confirm-armed.selected {
  border-color: #ffffff;
  outline-color: #ff6b6b;
  box-shadow: 0 0 18px rgba(239, 68, 68, 0.62);
}

/* ---- Title Screen Overlay ---- */
.primal-title-overlay {
  justify-content: space-between;
  padding: 38px 48px 28px;
  background: linear-gradient(
    180deg,
    rgba(4, 14, 24, 0.56) 0%,
    rgba(4, 14, 24, 0.14) 45%,
    rgba(4, 14, 24, 0.72) 100%
  );
}
.primal-title-header {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 15px 36px;
  border: 2px solid rgba(79, 232, 255, 0.75);
  box-shadow: 0 12px 34px rgba(0, 0, 0, 0.62), 0 0 28px rgba(79, 232, 255, 0.25);
}
.primal-title-eyebrow {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 3.4px;
  text-transform: uppercase;
  color: #66f0ff;
}
.primal-title-main {
  margin: 0;
  font-size: 46px;
  font-weight: 900;
  letter-spacing: 3px;
  line-height: 1;
  color: #ffffff;
  text-shadow: 0 4px 16px rgba(0, 12, 24, 0.85);
}
.primal-title-sub {
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 1px;
  color: #baefff;
}
.primal-title-bottom {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 13px;
}
.primal-title-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
}
.primal-title-actions .primal-btn {
  width: 288px;
  padding: 12px 16px;
  font-size: 15px;
  white-space: nowrap;
}
.primal-title-btn-hidden {
  display: none;
}
.primal-title-hints {
  display: inline-flex;
  align-items: center;
  gap: 16px;
  padding: 5px 18px;
  border-radius: 999px;
  background: rgba(7, 22, 32, 0.88);
  border: 1.5px solid rgba(79, 232, 255, 0.5);
  font-size: 14px;
  font-weight: 800;
  color: #cfeffb;
}

/* ---- Holographic Wrist Codex Menu Overlay ---- */
.primal-codex-overlay {
  background: rgba(4, 12, 20, 0.8);
  padding: 12px 24px;
}
.primal-codex-shell {
  width: 1216px;
  height: 696px;
  padding: 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  border: 2px solid #4fe8ff;
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.75), 0 0 28px rgba(79, 232, 255, 0.24);
}
.primal-codex-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-bottom: 1.5px solid rgba(79, 232, 255, 0.35);
  padding-bottom: 5px;
}
.primal-codex-brand {
  display: flex;
  align-items: center;
  gap: 10px;
}
.primal-codex-diamond {
  width: 22px;
  height: 22px;
  transform: rotate(45deg);
  background: linear-gradient(135deg, #66f0ff, #0ea5e9);
  border: 2px solid #ecfbff;
  box-shadow: 0 0 12px rgba(79, 232, 255, 0.82);
  flex-shrink: 0;
}
.primal-codex-title {
  font-size: 18px;
  font-weight: 900;
  letter-spacing: 2px;
  color: #8cefff;
  text-shadow: 0 0 8px rgba(79, 232, 255, 0.4);
}
.primal-codex-stats {
  display: flex;
  align-items: center;
  gap: 8px;
}
.primal-codex-pill {
  padding: 3px 10px;
  border-radius: 5px;
  background: rgba(10, 38, 54, 0.92);
  border: 1.5px solid rgba(79, 232, 255, 0.55);
  font-size: 13px;
  font-weight: 900;
  color: #ecfbff;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.primal-codex-pill.bp {
  border-color: #facc15;
  color: #fef08a;
}
.primal-codex-pill.stat-pts {
  border-color: #4ade80;
  color: #bbf7d0;
  background: rgba(12, 46, 30, 0.92);
}
.primal-codex-close {
  padding: 4px 12px;
  font-size: 13px;
}

.primal-codex-tabs {
  display: flex;
  align-items: center;
  gap: 6px;
}
.primal-tab-btn {
  flex: 1;
  padding: 5px 10px;
  border-radius: 5px;
  background: rgba(10, 30, 44, 0.9);
  border: 1.5px solid rgba(79, 232, 255, 0.36);
  color: #9dd9eb;
  font-family: inherit;
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 1.2px;
  cursor: pointer;
}
.primal-tab-btn:hover {
  border-color: #8effff;
  color: #ffffff;
}
.primal-tab-btn.active {
  background: rgba(24, 88, 114, 0.96);
  border: 2px solid #ffffff;
  color: #ffffff;
  box-shadow: 0 0 12px rgba(79, 232, 255, 0.42);
}
.primal-tab-btn.hidden {
  display: none;
}

/* ---- Survivor Stat Allocation Bar Inside Codex ---- */
.primal-stat-alloc-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 9px;
  border-radius: 5px;
  background: rgba(6, 22, 32, 0.9);
  border: 1px solid rgba(79, 232, 255, 0.34);
}
.primal-stat-alloc-head {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.primal-stat-alloc-label {
  font-size: 12.5px;
  font-weight: 900;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  color: #7ee7ff;
  white-space: nowrap;
}
.primal-stat-alloc-hint {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  font-weight: 800;
  color: #c8f3ff;
  white-space: nowrap;
}
.primal-stat-alloc-items {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: 1;
  justify-content: flex-end;
  flex-wrap: wrap;
}
.primal-stat-alloc-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 4px 2px 7px;
  border-radius: 4px;
  background: rgba(12, 38, 52, 0.92);
  border: 1px solid rgba(79, 232, 255, 0.38);
  font-size: 13px;
  font-weight: 800;
  color: #e2f8ff;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.primal-stat-plus-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1.5px 6px;
  border-radius: 4px;
  background: rgba(22, 64, 80, 0.85);
  border: 1.5px solid rgba(79, 232, 255, 0.45);
  color: #8eeeff;
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 900;
  white-space: nowrap;
  cursor: pointer;
}
.primal-stat-plus-btn.ready {
  background: rgba(202, 138, 4, 0.92);
  border-color: #fef08a;
  color: #ffffff;
  box-shadow: 0 0 10px rgba(250, 204, 21, 0.45);
}
.primal-stat-plus-btn.drop-btn {
  background: rgba(18, 48, 64, 0.92);
  border-color: rgba(79, 232, 255, 0.56);
  color: #d9f4fc;
}
.primal-stat-plus-btn.drop-btn.warn {
  background: rgba(120, 62, 8, 0.94);
  border-color: #fbbf24;
  color: #fef3c7;
  box-shadow: 0 0 8px rgba(251, 191, 36, 0.42);
}
.primal-stat-plus-btn.drop-btn.danger {
  background: rgba(138, 22, 28, 0.96);
  border-color: #f87171;
  color: #fee2e2;
  box-shadow: 0 0 10px rgba(239, 68, 68, 0.55);
}
.primal-stat-plus-btn.focused {
  border-color: #ffffff;
  outline: 2px solid #4fe8ff;
  outline-offset: 1px;
  box-shadow: 0 0 12px rgba(79, 232, 255, 0.72), 0 0 8px rgba(250, 204, 21, 0.55);
  color: #ffffff;
}
.primal-stat-plus-btn:disabled {
  display: none;
}

.primal-pouch-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 4px 8px;
  border-radius: 5px;
  background: rgba(4, 15, 24, 0.88);
  border: 1px solid rgba(79, 232, 255, 0.28);
}
.primal-pouch-bar.hidden {
  display: none;
}
.primal-pouch-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1.5px 6px;
  border-radius: 4px;
  background: rgba(12, 34, 48, 0.9);
  border: 1px solid rgba(148, 163, 184, 0.25);
  font-size: 13px;
  font-weight: 800;
  color: #d9f4fc;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.primal-pouch-chip.spoil-warn {
  border-color: rgba(251, 191, 36, 0.85);
  background: rgba(52, 30, 8, 0.94);
  color: #fef08a;
}
.primal-pouch-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
}

.primal-codex-body-wrap {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.primal-codex-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 3px 6px 12px 3px;
  scrollbar-width: thin;
  scrollbar-color: rgba(79, 232, 255, 0.58) rgba(6, 20, 30, 0.45);
}
.primal-codex-body::-webkit-scrollbar,
.primal-blueprint-grid-scroll::-webkit-scrollbar,
.primal-center-box::-webkit-scrollbar,
.primal-transfer-list::-webkit-scrollbar {
  width: 6px;
}
.primal-codex-body::-webkit-scrollbar-track,
.primal-blueprint-grid-scroll::-webkit-scrollbar-track,
.primal-center-box::-webkit-scrollbar-track,
.primal-transfer-list::-webkit-scrollbar-track {
  background: rgba(6, 20, 30, 0.48);
  border-radius: 3px;
}
.primal-codex-body::-webkit-scrollbar-thumb,
.primal-blueprint-grid-scroll::-webkit-scrollbar-thumb,
.primal-center-box::-webkit-scrollbar-thumb,
.primal-transfer-list::-webkit-scrollbar-thumb {
  background: rgba(79, 232, 255, 0.58);
  border-radius: 3px;
}
.primal-codex-scroll-cue {
  position: absolute;
  left: 0;
  right: 8px;
  bottom: 0;
  height: 36px;
  display: none;
  align-items: flex-end;
  justify-content: center;
  padding-bottom: 3px;
  pointer-events: none;
  background: linear-gradient(
    180deg,
    rgba(6, 20, 30, 0) 0%,
    rgba(6, 20, 30, 0.88) 65%,
    rgba(6, 20, 30, 0.98) 100%
  );
  z-index: 4;
}
.primal-codex-scroll-cue.visible {
  display: flex;
}
.primal-codex-scroll-pill {
  padding: 1.5px 10px;
  border-radius: 999px;
  background: rgba(8, 32, 46, 0.96);
  border: 1px solid rgba(79, 232, 255, 0.72);
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: #8cefff;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.65);
}
.primal-recipe-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 7px;
}
.primal-blueprint-layout {
  display: flex;
  flex-direction: column;
  gap: 5px;
  height: 100%;
  min-height: 0;
}
.primal-blueprint-grid-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 3px 6px 12px 3px;
  scrollbar-width: thin;
  scrollbar-color: rgba(79, 232, 255, 0.58) rgba(6, 20, 30, 0.45);
}
.primal-blueprint-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 7px;
}
.primal-blueprint-bar {
  flex-shrink: 0;
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 5px 10px;
  border-radius: 5px;
  background: #061620;
  border: 1.5px solid rgba(79, 232, 255, 0.56);
}
.primal-blueprint-bar .primal-btn,
.primal-blueprint-bar .primal-mini-btn {
  padding: 5px 12px;
  font-size: 13px;
  flex: 0 0 auto;
}
.primal-blueprint-pts {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.5px;
  color: #fef08a;
  font-variant-numeric: tabular-nums;
}
.primal-item-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 5px;
  padding: 7px 9px;
  border-radius: 6px;
  background: rgba(10, 32, 46, 0.92);
  border: 1.5px solid rgba(79, 232, 255, 0.36);
  color: #ecfbff;
  text-align: left;
  font-family: inherit;
  cursor: pointer;
  scroll-margin: 8px 0 44px;
}
.primal-item-card:hover {
  border-color: #8effff;
}
.primal-item-card.selected {
  background: rgba(20, 68, 92, 0.96);
  border: 2px solid #ffffff;
  outline: 2px solid #4fe8ff;
  outline-offset: 1px;
}
.primal-item-card.locked {
  border-color: rgba(73, 181, 204, 0.56);
  background: rgba(8, 22, 34, 0.92);
}
.primal-item-card.locked .primal-item-name {
  color: #cdecf7;
}
.primal-item-card.locked .primal-item-desc {
  color: #93c4d6;
}
.primal-item-card.unlocked-blueprint {
  border-color: rgba(74, 222, 128, 0.68);
  background: rgba(10, 40, 38, 0.9);
}
.primal-item-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.primal-item-title-wrap {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.primal-item-icon {
  width: 22px;
  height: 22px;
  border-radius: 4px;
  background: rgba(5, 18, 26, 0.88);
  border: 1px solid rgba(79, 232, 255, 0.45);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.primal-item-icon.silhouette {
  background: #0d1f29;
  border-color: #49b5cc;
  opacity: 0.92;
}
.primal-item-name {
  font-size: 15px;
  font-weight: 900;
  color: #ffffff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.primal-item-badge {
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.2px;
  text-transform: uppercase;
  background: rgba(79, 232, 255, 0.16);
  border: 1px solid rgba(79, 232, 255, 0.55);
  color: #9beeff;
  white-space: nowrap;
  flex-shrink: 0;
}
.primal-item-badge.ready {
  background: rgba(34, 197, 94, 0.24);
  border-color: #4ade80;
  color: #bbf7d0;
}
.primal-item-badge.warn {
  background: rgba(239, 68, 68, 0.26);
  border-color: #f87171;
  color: #fee2e2;
}
.primal-item-badge.bp {
  background: rgba(250, 204, 21, 0.22);
  border-color: #facc15;
  color: #fef08a;
}
.primal-item-desc {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.25;
  color: #b2dfee;
}
.primal-cost-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.primal-cost-pill {
  padding: 1px 5px;
  border-radius: 3px;
  font-size: 13px;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.primal-cost-pill.ok {
  background: rgba(16, 185, 129, 0.2);
  border: 1px solid rgba(52, 211, 153, 0.65);
  color: #a7f3d0;
}
.primal-cost-pill.miss {
  background: rgba(239, 68, 68, 0.2);
  border: 1px solid rgba(248, 113, 113, 0.65);
  color: #fecaca;
}
.primal-cost-pill.tier {
  background: rgba(14, 116, 144, 0.3);
  border: 1px solid rgba(79, 232, 255, 0.62);
  color: #bef7ff;
  text-transform: uppercase;
}

/* ---- 3-Column Container Transfer Overlay Inside Codex ---- */
.primal-container-grid {
  display: grid;
  grid-template-columns: 1fr 290px 1fr;
  gap: 10px;
  height: 100%;
  min-height: 0;
}
.primal-container-col {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 10px;
  border-radius: 6px;
  background: rgba(8, 28, 40, 0.92);
  border: 1.5px solid rgba(79, 232, 255, 0.45);
  min-height: 0;
  overflow-y: hidden;
  scrollbar-width: thin;
  scrollbar-color: rgba(79, 232, 255, 0.58) rgba(6, 20, 30, 0.45);
}
.primal-container-col.focused-col {
  border: 2px solid #66f0ff;
  box-shadow: inset 0 0 0 1px rgba(79, 232, 255, 0.34), 0 0 14px rgba(79, 232, 255, 0.22);
}
.primal-container-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
  border-bottom: 1px solid rgba(79, 232, 255, 0.3);
  padding-bottom: 4px;
}
.primal-container-title {
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 0.8px;
  text-transform: uppercase;
  color: #66f0ff;
}
.primal-container-sub {
  font-size: 13px;
  font-weight: 800;
  color: #b4e9f8;
  font-variant-numeric: tabular-nums;
}
.primal-transfer-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 3px;
  scrollbar-width: thin;
  scrollbar-color: rgba(79, 232, 255, 0.58) rgba(6, 20, 30, 0.45);
}
.primal-transfer-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 5px 7px;
  border-radius: 5px;
  background: rgba(12, 36, 50, 0.92);
  border: 1.5px solid rgba(79, 232, 255, 0.28);
  scroll-margin: 12px 0;
  flex-shrink: 0;
}
.primal-transfer-row.selected {
  background: rgba(22, 74, 98, 0.96);
  border: 2px solid #ffffff;
  outline: 1.5px solid #4fe8ff;
}
.primal-transfer-meta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 14px;
  font-weight: 800;
  color: #ecfbff;
}
.primal-transfer-btns {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
.primal-xfer-btn {
  padding: 2px 7px;
  border-radius: 4px;
  background: rgba(16, 52, 70, 0.92);
  border: 1px solid rgba(79, 232, 255, 0.56);
  color: #ecfbff;
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 900;
  cursor: pointer;
  white-space: nowrap;
}
.primal-xfer-btn:hover {
  border-color: #ffffff;
  background: rgba(28, 86, 114, 0.96);
}
.primal-xfer-btn.danger {
  border-color: rgba(248, 113, 113, 0.65);
  color: #fecaca;
}
.primal-center-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
}
.primal-center-box > .primal-mini-btn {
  flex: 0 0 auto;
  width: 100%;
  padding: 7px 10px;
}
.primal-center-stat-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 5px;
}

/* ---- Tribe Dinos Tab (Order + Stance + Leveling + Inventory Controls) ---- */
.primal-dino-list {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 9px;
}
.primal-dino-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 12px;
  border-radius: 6px;
  background: rgba(10, 32, 46, 0.92);
  border: 1.5px solid rgba(79, 232, 255, 0.4);
  scroll-margin: 8px 0 44px;
}
.primal-dino-card.selected {
  border: 2px solid #ffffff;
  outline: 2px solid #4fe8ff;
  outline-offset: 1px;
}
.primal-dino-actions {
  display: flex;
  gap: 5px;
  flex-wrap: wrap;
}
.primal-dino-actions .primal-mini-btn {
  flex: 1;
}
.primal-mini-btn {
  padding: 4px 7px;
  border-radius: 4px;
  background: rgba(14, 42, 58, 0.9);
  border: 1.5px solid rgba(79, 232, 255, 0.44);
  color: #d9f4fc;
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 900;
  letter-spacing: 0.3px;
  text-transform: uppercase;
  cursor: pointer;
  white-space: nowrap;
  scroll-margin: 12px 0;
}
.primal-mini-btn.active {
  background: rgba(16, 185, 129, 0.3);
  border-color: #4ade80;
  color: #dcfce7;
}
.primal-mini-btn.stance-neutral.active {
  background: rgba(14, 116, 144, 0.45);
  border-color: #4fe8ff;
  color: #ecfbff;
}
.primal-mini-btn.stance-aggressive.active {
  background: rgba(185, 28, 28, 0.42);
  border-color: #f87171;
  color: #fee2e2;
}
.primal-mini-btn.gold {
  border-color: #facc15;
  color: #fef08a;
  background: rgba(62, 44, 10, 0.9);
}
.primal-mini-btn.selected {
  background: rgba(24, 86, 112, 0.96);
  border: 2px solid #ffffff;
  outline: 1.5px solid #4fe8ff;
  outline-offset: 1px;
  color: #ffffff;
  box-shadow: 0 0 12px rgba(79, 232, 255, 0.52);
}
.primal-mini-btn.gold.selected {
  background: rgba(110, 78, 12, 0.96);
  border: 2px solid #ffffff;
  outline: 1.5px solid #fde047;
  outline-offset: 1px;
  color: #ffffff;
  box-shadow: 0 0 12px rgba(250, 204, 21, 0.55);
}
.primal-mini-btn.danger {
  background: rgba(88, 18, 24, 0.92);
  border-color: #f87171;
  color: #fee2e2;
}
.primal-mini-btn.danger:hover {
  background: rgba(127, 29, 29, 0.96);
  border-color: #fecaca;
  color: #ffffff;
}
.primal-mini-btn.danger.selected {
  background: rgba(138, 24, 32, 0.98);
  border: 2px solid #ffffff;
  outline: 1.5px solid #f87171;
  outline-offset: 1px;
  color: #ffffff;
  box-shadow: 0 0 14px rgba(248, 113, 113, 0.65);
}
.primal-mini-btn.danger.armed {
  background: rgba(185, 28, 28, 0.98);
  border: 2px solid #ff4545;
  color: #ffffff;
  box-shadow: 0 0 16px rgba(239, 68, 68, 0.85);
  animation: primal-pulse-crimson 0.9s ease-in-out infinite;
}
.primal-mini-btn.danger.armed.selected {
  border: 2px solid #ffffff;
  outline: 2px solid #ff6b6b;
  outline-offset: 1px;
}
.primal-empty-note {
  padding: 24px;
  text-align: center;
  font-size: 14px;
  font-weight: 700;
  color: #9bd9ea;
}

/* ---- Island Map, Obelisk & Field Journals Codex Tab ---- */
.primal-island-grid {
  display: grid;
  grid-template-columns: 332px 1fr;
  gap: 12px;
  height: 100%;
}
.primal-island-col {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.primal-island-card {
  padding: 6px 12px;
  border-radius: 6px;
  background: rgba(10, 32, 46, 0.92);
  border: 1.5px solid rgba(79, 232, 255, 0.4);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.primal-island-h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  color: #66f0ff;
  border-bottom: 1px solid rgba(79, 232, 255, 0.28);
  padding-bottom: 3px;
}
.primal-island-line {
  font-size: 13px;
  font-weight: 700;
  line-height: 1.25;
  color: #d6f3fb;
}
.primal-codex-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.primal-codex-entry {
  padding: 3px 8px;
  border-radius: 4px;
  background: rgba(6, 22, 32, 0.92);
  border: 1px solid rgba(79, 232, 255, 0.28);
}
.primal-codex-entry.discovered {
  border-color: rgba(250, 204, 21, 0.65);
  background: rgba(28, 28, 18, 0.9);
}
.primal-journal-entry-title {
  font-size: 13px;
  font-weight: 900;
  color: #fef08a;
}
.primal-codex-entry:not(.discovered) .primal-journal-entry-title {
  color: #7eaec0;
}
.primal-codex-excerpt {
  margin-top: 1px;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.22;
  color: #e6dfd0;
}
.primal-map-frame {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
}
.primal-map-svg {
  width: 300px;
  height: 300px;
  border-radius: 6px;
  background: #0a263c;
  border: 1.5px solid rgba(79, 232, 255, 0.65);
  box-shadow: inset 0 0 24px rgba(0, 12, 24, 0.65);
}
.primal-map-legend {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 3px 12px;
  font-size: 12px;
  font-weight: 800;
  color: #bdeeff;
  text-align: center;
}
.primal-codex-footer {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: nowrap;
  gap: 18px;
  padding-top: 4px;
  border-top: 1px solid rgba(79, 232, 255, 0.26);
  font-size: 14px;
  font-weight: 800;
  color: #9ee3f5;
  white-space: nowrap;
}

/* ---- Pause Overlay (Dual 10-Foot KBM / Xbox Guide Cards + Audio Mute Toggle) ---- */
.primal-pause-overlay {
  gap: 14px;
  padding: 20px 34px;
  background: rgba(4, 12, 20, 0.88);
}
.primal-pause-header {
  width: 100%;
  max-width: 1120px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.primal-pause-head-center {
  text-align: center;
  flex: 1;
}
.primal-pause-spacer {
  width: 196px;
  flex-shrink: 0;
}
.primal-pause-audio-btn {
  width: 196px;
  flex-shrink: 0;
  padding: 8px 12px;
  font-size: 13px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
}
.primal-pause-audio-btn.muted {
  border-color: #f87171;
  background: rgba(68, 20, 26, 0.9);
  color: #fecaca;
}
.primal-pause-title {
  margin: 0;
  font-size: 31px;
  font-weight: 900;
  letter-spacing: 2.5px;
  color: #ffffff;
}
.primal-pause-sub {
  margin-top: 2px;
  font-size: 12.5px;
  font-weight: 800;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #66f0ff;
}
.primal-pause-cards {
  width: 100%;
  max-width: 1120px;
  display: grid;
  grid-template-columns: 1.12fr 0.88fr;
  gap: 16px;
}
.primal-guide-card {
  padding: 13px 16px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.primal-guide-title {
  font-size: 13.5px;
  font-weight: 900;
  letter-spacing: 1.6px;
  text-transform: uppercase;
  color: #66f0ff;
  border-bottom: 1px solid rgba(79, 232, 255, 0.32);
  padding-bottom: 5px;
}
.primal-ctrl-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.primal-ctrl-row {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  font-weight: 800;
}
.primal-ctrl-action {
  color: #e4f8ff;
  white-space: nowrap;
}
.primal-ctrl-dots {
  flex: 1;
  border-bottom: 1px dotted rgba(79, 232, 255, 0.35);
}
.primal-ctrl-keys {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: #bae6fd;
}
.primal-tip-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.primal-tip-title {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.4px;
}
.primal-tip-body {
  margin-top: 2px;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.38;
  color: #cdecf5;
}
.primal-pause-actions {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 14px;
  width: 100%;
  max-width: 820px;
}

/* ---- Death / Respawn Overlay ---- */
.primal-death-overlay {
  background: rgba(24, 6, 8, 0.86);
}
.primal-modal-card {
  width: 580px;
  padding: 26px 32px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 14px;
}
.primal-death-card {
  border: 2px solid #f87171;
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.72), 0 0 28px rgba(239, 68, 68, 0.32);
}
.primal-modal-eyebrow {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 2.5px;
  text-transform: uppercase;
  color: #fca5a5;
}
.primal-modal-title {
  margin: 0;
  font-size: 34px;
  font-weight: 900;
  letter-spacing: 2px;
  color: #ffffff;
}
.primal-modal-desc {
  font-size: 14px;
  font-weight: 700;
  line-height: 1.45;
  color: #e2e8f0;
}
.primal-modal-actions {
  display: flex;
  gap: 12px;
  width: 100%;
  margin-top: 4px;
}
.primal-modal-actions .primal-btn {
  flex: 1;
}

/* ---- Obelisk Ascension Victory Overlay ---- */
.primal-ascend-overlay {
  background: rgba(4, 14, 24, 0.86);
}
.primal-ascend-card {
  width: 680px;
  border: 2px solid #66f0ff;
  box-shadow: 0 16px 46px rgba(0, 0, 0, 0.75), 0 0 34px rgba(79, 232, 255, 0.36);
}
.primal-ascend-eyebrow {
  color: #fde047;
}
.primal-ascend-top {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  text-align: left;
}
.primal-rank-badge {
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
.primal-rank-badge.rank-A {
  border-color: #5cebff;
  background: linear-gradient(135deg, #0284c7, #5cebff);
  color: #062130;
}
.primal-rank-badge.rank-B {
  border-color: #4ade80;
  background: linear-gradient(135deg, #059669, #4ade80);
  color: #052e16;
}
.primal-rank-badge.rank-C {
  border-color: #94a3b8;
  background: linear-gradient(135deg, #475569, #cbd5e1);
  color: #0f172a;
}
.primal-stats-grid {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}
.primal-stat-box {
  padding: 10px 12px;
  border-radius: 6px;
  background: rgba(10, 32, 46, 0.92);
  border: 1px solid rgba(79, 232, 255, 0.36);
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.primal-stat-label {
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.8px;
  text-transform: uppercase;
  color: #88d8ed;
}
.primal-stat-val {
  font-size: 22px;
  font-weight: 900;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
}
.primal-stat-val.score {
  color: #fde047;
}

/* ---- Dedicated Opaque Loading Screen Overlay (Oceanic Slate + Cyan Obelisk) ---- */
.primal-loading-overlay {
  background-color: #040d14;
  background-image: ${HEX_GRID_BG}, radial-gradient(ellipse at 50% 24%, #0f3245 0%, #071925 58%, #040d14 100%);
  justify-content: space-between;
  padding: 62px 72px 34px;
  z-index: 40;
}
.primal-loading-header {
  width: 100%;
  max-width: 820px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 7px;
}
.primal-loading-eyebrow {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 3.2px;
  text-transform: uppercase;
  color: #66f0ff;
}
.primal-loading-title {
  margin: 0;
  font-size: 62px;
  font-weight: 900;
  letter-spacing: 3.5px;
  line-height: 0.98;
  text-transform: uppercase;
  color: #ffffff;
  text-shadow: 0 4px 18px rgba(0, 10, 18, 0.92), 0 0 24px rgba(79, 232, 255, 0.24);
}
.primal-loading-sub {
  font-size: 14.5px;
  font-weight: 700;
  letter-spacing: 1px;
  color: #baefff;
}
.primal-loading-accent {
  width: 100%;
  max-width: 480px;
  height: 2px;
  margin-top: 10px;
  background: linear-gradient(90deg, transparent 0%, #4fe8ff 24%, #9cf6ff 50%, #4fe8ff 76%, transparent 100%);
  box-shadow: 0 0 12px rgba(79, 232, 255, 0.55);
}
.primal-loading-card {
  width: 100%;
  max-width: 740px;
  padding: 22px 28px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  border-radius: 8px;
  background-color: #071925;
  background-image: ${HEX_GRID_BG}, linear-gradient(160deg, #0d2b3c 0%, #061622 100%);
  border: 1.5px solid rgba(79, 232, 255, 0.52);
  border-top: 2.5px solid #4fe8ff;
  box-shadow: 0 16px 40px rgba(0, 6, 12, 0.78), 0 0 26px rgba(79, 232, 255, 0.16);
}
.primal-loading-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
}
.primal-loading-stage {
  font-size: 18px;
  font-weight: 900;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: #ecfbff;
}
.primal-loading-pct {
  font-size: 26px;
  font-weight: 900;
  letter-spacing: 1px;
  color: #4fe8ff;
  font-variant-numeric: tabular-nums;
}
.primal-loading-track {
  width: 100%;
  height: 8px;
  border-radius: 999px;
  background: rgba(79, 232, 255, 0.14);
  border: 1px solid rgba(79, 232, 255, 0.28);
  overflow: hidden;
}
.primal-loading-bar {
  width: 100%;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #0284c7 0%, #4fe8ff 74%, #d6fcff 100%);
  box-shadow: 0 0 14px rgba(79, 232, 255, 0.72);
  transform-origin: left center;
  transform: scaleX(0);
  will-change: transform;
  contain: layout style;
}
.primal-loading-detail {
  font-size: 13.5px;
  font-weight: 700;
  letter-spacing: 0.5px;
  color: #9be3f5;
  min-height: 20px;
}
.primal-loading-hints {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 20px;
  border-radius: 999px;
  background: #071824;
  border: 1.5px solid rgba(79, 232, 255, 0.5);
  font-size: 13px;
  font-weight: 800;
  color: #d6f5ff;
}
`;
