import { clamp01Finite } from "../../shared/gameMath.ts";
import {
  ALL_DINO_STATS,
  ALL_PLAYER_STATS,
  ALL_RESOURCE_IDS,
  CRAFT_RECIPES,
  DINO_SPECIES_SPECS,
  BLUEPRINT_SPECS,
  OBELISK_POS,
  RESOURCE_META,
  RESOURCE_WEIGHTS,
} from "./constants.ts";
import { buildIslandMapSvg } from "./hudMap.ts";
import {
  RECIPE_ICON_META,
  type ControlHint,
  appendControlHint,
  buildIconSvg,
  renderControlHints,
} from "./hudStyles.ts";
import {
  computeModularBuildCosts,
  formatDinoStatGainLabel,
  isModularStructureKind,
} from "./survivalSystems.ts";
import type {
  ActiveContainerSnapshot,
  PrimalSnapshot,
  CraftRecipeId,
  CraftRecipeSpec,
  DinoSnapshot,
  DinoStance,
  DinoStatKey,
  BlueprintId,
  HudActions,
  CodexTab,
  PlayerStatKey,
  ResourceId,
  StructureKind,
} from "./types.ts";

export const CODEX_TABS: readonly { readonly id: CodexTab; readonly label: string }[] = [
  { id: "craft", label: "CRAFT" },
  { id: "blueprints", label: "BLUEPRINTS" },
  { id: "dinos", label: "TRIBE DINOS" },
  { id: "island", label: "ISLAND & LORE" },
  { id: "container", label: "CONTAINER" },
];

/**
 * Single source of truth for Codex CSS grid column counts, shared between
 * hudCodex.ts/hudStyles.ts and sceneController.ts D-Pad / arrow navigation.
 */
export function getCodexGridColumns(tab: CodexTab): number {
  switch (tab) {
    case "blueprints":
      return 4;
    case "craft":
      return 3;
    case "dinos":
      return 2;
    default:
      return 1;
  }
}

/**
 * Steps a flat Codex grid selection index by `(dRow, dCol)` while preserving exact column
 * alignment on vertical moves and vertical wraps, including ragged final rows.
 */
export function stepCodexGridSelection(
  current: number,
  count: number,
  columns: number,
  dRow: number,
  dCol: number,
): number {
  const safeCount = Number.isFinite(count) ? Math.trunc(count) : 0;
  if (safeCount <= 0) {
    return 0;
  }
  const cols = Math.max(1, Number.isFinite(columns) ? Math.trunc(columns) : 1);
  const rawCurrent = Number.isFinite(current) ? Math.trunc(current) : 0;
  let idx = ((rawCurrent % safeCount) + safeCount) % safeCount;

  const colDelta = Number.isFinite(dCol) ? Math.trunc(dCol) : 0;
  if (colDelta !== 0) {
    idx = (((idx + colDelta) % safeCount) + safeCount) % safeCount;
  }

  const rowDelta = Number.isFinite(dRow) ? Math.trunc(dRow) : 0;
  if (rowDelta !== 0) {
    const row = Math.floor(idx / cols);
    const col = idx % cols;
    const rowsInCol = Math.floor((safeCount - 1 - col) / cols) + 1;
    const nextRow = (((row + rowDelta) % rowsInCol) + rowsInCol) % rowsInCol;
    idx = nextRow * cols + col;
  }

  return idx;
}

const DINO_STANCES: readonly { readonly id: DinoStance; readonly label: string }[] = [
  { id: "passive", label: "Passive" },
  { id: "neutral", label: "Neutral" },
  { id: "aggressive", label: "Aggressive" },
];

const STAT_GAINS: Readonly<Record<PlayerStatKey, string>> = {
  health: "+20",
  stamina: "+20",
  oxygen: "+20",
  weight: "+35",
  melee: "+12%",
};

const DINO_STAT_META: Readonly<
  Record<DinoStatKey, { readonly label: string; readonly short: string }>
> = {
  health: { label: "Health", short: "HP" },
  stamina: { label: "Stamina", short: "STAM" },
  weight: { label: "Weight", short: "WT" },
  melee: { label: "Melee", short: "DMG" },
};

const MAP_LEGEND = [
  "▲ You",
  "◆ Obelisks",
  "◇ Beacons",
  "△ Cave",
  "★ Journals",
  "■ Base",
  "● Tames",
] as const;

const STATION_LABELS: Readonly<
  Record<"campfire" | "mortar-pestle" | "refining-forge" | "smithy", string>
> = {
  campfire: "CAMPFIRE",
  "mortar-pestle": "MORTAR",
  "refining-forge": "FORGE",
  smithy: "SMITHY",
};

export type ContainerFocusColumn = "player" | "center" | "container";

export interface ContainerFocusState {
  readonly column: ContainerFocusColumn;
  readonly index: number;
}

export type ContainerCenterAction =
  | { readonly kind: "toggle-power"; readonly containerId: string }
  | { readonly kind: "craft-recipe"; readonly recipeId: CraftRecipeId }
  | { readonly kind: "dino-stat"; readonly dinoId: string; readonly stat: DinoStatKey }
  | { readonly kind: "unclaim-dino"; readonly dinoId: string };

/**
 * Pure deterministic list of focusable center-column actions for the active container,
 * shared identically by hudCodex.ts (rendering focus highlights) and sceneController.ts (Xbox/KBM navigation).
 */
export function getContainerCenterActions(
  snapshot: PrimalSnapshot,
): readonly ContainerCenterAction[] {
  const container = snapshot.activeContainer;
  if (!container) {
    return [];
  }
  const actions: ContainerCenterAction[] = [];

  if (container.canToggleLit) {
    actions.push({ kind: "toggle-power", containerId: container.id });
  }

  if (
    container.structureKind === "campfire" ||
    container.structureKind === "mortar-pestle" ||
    container.structureKind === "refining-forge" ||
    container.structureKind === "smithy"
  ) {
    const stationKind = container.structureKind;
    for (const rec of CRAFT_RECIPES) {
      if (
        rec.requiresStation === stationKind ||
        (stationKind === "campfire" && rec.requiresCampfire)
      ) {
        actions.push({ kind: "craft-recipe", recipeId: rec.id });
      }
    }
  }

  if (container.kind === "dino" && container.dinoId) {
    const dino = snapshot.dinos.find((d) => d.id === container.dinoId) ?? null;
    if (dino) {
      for (const stat of ALL_DINO_STATS) {
        actions.push({ kind: "dino-stat", dinoId: dino.id, stat });
      }
      actions.push({ kind: "unclaim-dino", dinoId: dino.id });
    }
  }

  return actions;
}

/** What one Codex tab drew: the focused element and every element that scrolls inside it. */
export interface CodexTabView {
  readonly selected: HTMLElement | null;
  /** Stable order per tab, so scroll positions can be carried across a rebuild. */
  readonly scrollers: readonly HTMLElement[];
  /** Scroller the "more below" cue tracks, or `null` when the tab needs none. */
  readonly cueTarget: HTMLElement | null;
}

const HINT_TABS: ControlHint = {
  xbox: [{ glyph: "LB" }, { glyph: "RB" }],
  keys: ["Shift", "F"],
  label: "Tabs",
};
const HINT_CLOSE: ControlHint = { xbox: [{ glyph: "B" }], keys: ["Esc"], label: "Close" };
const HINT_SELECT: ControlHint = { xbox: [{ glyph: "DPAD" }], keys: ["WASD"], label: "Select" };
const HINT_REPAIR: ControlHint = {
  xbox: [{ glyph: "RT" }],
  keys: ["Click"],
  label: "Repair Tool",
};
const HINT_DROP_HEAVY: ControlHint = {
  xbox: [{ glyph: "X" }],
  keys: ["R"],
  label: "Drop Heavy",
};
const HINT_COLUMN: ControlHint = {
  xbox: [{ glyph: "DPAD" }, "←→"],
  keys: ["A", "D"],
  label: "Column",
};
const HINT_ROW: ControlHint = {
  xbox: [{ glyph: "DPAD" }, "↑↓"],
  keys: ["W", "S"],
  label: "Select",
};
const HINT_NEXT_STAT: ControlHint = { xbox: [{ glyph: "Y" }], keys: ["Q"], label: "Next Stat" };
const HINT_UPGRADE_STAT: ControlHint = {
  xbox: [{ glyph: "LT" }],
  keys: ["E"],
  label: "Upgrade",
};
const HINT_CLICK_STAT: ControlHint = { xbox: [], keys: ["Click"], label: "+ to Upgrade" };

const hintConfirm = (label: string, tone?: "danger"): ControlHint => ({
  xbox: [{ glyph: "A" }],
  keys: ["Enter"],
  label,
  ...(tone ? { tone } : {}),
});
const hintBulk = (label: string): ControlHint => ({ xbox: [{ glyph: "X" }], keys: ["R"], label });
const hintTertiary = (label: string): ControlHint => ({
  xbox: [{ glyph: "Y" }],
  keys: ["Q"],
  label,
});

function hasTamedDino(snapshot: PrimalSnapshot): boolean {
  return snapshot.dinos.some((d) => d.tamed && d.aiState !== "dead");
}

/** Y / LT (Q / E) spend Survivor points except where the tab gives those buttons another job. */
function statButtonsApply(snapshot: PrimalSnapshot): boolean {
  if (snapshot.codexTab === "container") return false;
  return snapshot.codexTab !== "dinos" || !hasTamedDino(snapshot);
}

function isActiveToolWorn(snapshot: PrimalSnapshot): boolean {
  const slot = snapshot.hotbar[snapshot.player.selectedSlot];
  return Boolean(slot && slot.durability !== null && slot.durability < 0.99);
}

function getContainerHints(
  snapshot: PrimalSnapshot,
  container: ActiveContainerSnapshot,
  focus: ContainerFocusState,
  armedUnclaimDinoId: string | null,
): ControlHint[] {
  const hints: ControlHint[] = [HINT_COLUMN, HINT_ROW];
  const fireHint = container.canToggleLit
    ? hintTertiary(container.lit ? "Put Out Fire" : "Light Fire")
    : null;

  if (focus.column === "center") {
    const action = getContainerCenterActions(snapshot)[focus.index];
    if (action?.kind === "toggle-power") {
      hints.push(hintConfirm(container.lit ? "Put Out Fire" : "Light Fire"));
    } else if (action?.kind === "craft-recipe") {
      hints.push(hintConfirm("Craft"));
    } else if (action?.kind === "dino-stat") {
      hints.push(hintConfirm("Upgrade Stat"));
    } else if (action?.kind === "unclaim-dino") {
      hints.push(
        hintConfirm(
          armedUnclaimDinoId === action.dinoId ? "Confirm Release" : "Release Dino",
          "danger",
        ),
      );
    }
    if (fireHint) hints.push(fireHint);
    return hints;
  }

  const fromPlayer = focus.column === "player";
  const hasItems = ALL_RESOURCE_IDS.some(
    (id) => (fromPlayer ? snapshot.resources[id] : (container.inventory[id] ?? 0)) > 0,
  );
  if (hasItems) {
    const verb = fromPlayer ? "Give" : "Take";
    hints.push(hintConfirm(`${verb} 1`), hintBulk(`${verb} 5`));
  }
  if (fromPlayer && hasItems) {
    hints.push(hintTertiary("Drop 5"));
  } else if (fireHint) {
    hints.push(fireHint);
  }
  return hints;
}

/**
 * Button hints for the open Codex tab. Mirrors `handleCodexInput()` in sceneController.ts: a button
 * is listed only where it does something, under the name of what it does there.
 */
export function getCodexControlHints(
  snapshot: PrimalSnapshot,
  focus: ContainerFocusState,
  armedUnclaimDinoId: string | null = null,
): readonly ControlHint[] {
  const tab = snapshot.codexTab;
  const container = snapshot.activeContainer;
  const hints: ControlHint[] = [];
  const releaseTab = tab === "dinos";

  if (tab === "container") {
    if (container) {
      hints.push(...getContainerHints(snapshot, container, focus, armedUnclaimDinoId));
    }
  } else if (releaseTab) {
    const tamed = snapshot.dinos.filter((d) => d.tamed && d.aiState !== "dead");
    if (tamed.length > 0) {
      const selected = tamed[snapshot.codexSelection];
      const armed = selected !== undefined && selected.id === armedUnclaimDinoId;
      hints.push(
        HINT_SELECT,
        hintConfirm(selected?.whistleOrder === "follow" ? "Order Stay" : "Order Follow"),
        hintBulk("Next Stance"),
        {
          xbox: [{ glyph: "LT" }, "/", { glyph: "Y" }],
          keys: ["E", "Q"],
          label: "Open Inventory",
        },
        {
          xbox: [{ glyph: "RT" }],
          keys: ["Click"],
          label: armed ? "Confirm Release" : "Release Dino",
          tone: "danger",
        },
      );
    }
  } else {
    if (tab === "craft") hints.push(HINT_SELECT, hintConfirm("Craft"));
    if (tab === "blueprints") hints.push(HINT_SELECT, hintConfirm("Learn"));
    if (findHeaviestDroppableResource(snapshot)) hints.push(HINT_DROP_HEAVY);
  }
  // Keyboard players click the repair button itself, which carries its own "Click" keycap.
  if (!releaseTab && isActiveToolWorn(snapshot)) hints.push({ ...HINT_REPAIR, keys: [] });
  hints.push(HINT_TABS, HINT_CLOSE);
  return hints;
}

function findHeaviestDroppableResource(
  snapshot: PrimalSnapshot,
  qty = 5,
): { readonly id: ResourceId; readonly qty: number } | null {
  let bestKey: ResourceId | null = null;
  let bestDropQty = 0;
  let bestShedWeight = 0;
  let bestUnitWeight = -1;
  for (const key of ALL_RESOURCE_IDS) {
    if (key === "artifact") {
      continue;
    }
    const owned = snapshot.resources[key];
    if (owned <= 0) {
      continue;
    }
    const dropQty = Math.min(owned, qty);
    const unitWeight = RESOURCE_WEIGHTS[key];
    const shedWeight = dropQty * unitWeight;
    if (
      shedWeight > bestShedWeight ||
      (shedWeight === bestShedWeight && unitWeight > bestUnitWeight)
    ) {
      bestKey = key;
      bestDropQty = dropQty;
      bestShedWeight = shedWeight;
      bestUnitWeight = unitWeight;
    }
  }
  return bestKey ? { id: bestKey, qty: bestDropQty } : null;
}

export function isRecipeOwned(snapshot: PrimalSnapshot, recipeId: CraftRecipeId): boolean {
  const p = snapshot.player;
  switch (recipeId) {
    case "stone-pick":
      return p.hasPick;
    case "metal-pick":
      return p.hasMetalPick;
    case "stone-hatchet":
      return p.hasHatchet;
    case "metal-hatchet":
      return p.hasMetalHatchet;
    case "pike":
      return p.hasPike;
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
    case "crossbow":
      return p.hasCrossbow;
    case "hide-armor":
      return p.hasHideArmor;
    case "flak-armor":
      return p.hasFlakArmor;
    case "parasaur-saddle":
      return p.hasParasaurSaddle;
    case "apex-saddle":
      return p.hasApexSaddle;
    default:
      return false;
  }
}

const STATION_CRAFT_RANGE = 6.8;
const CAMPFIRE_CRAFT_RANGE = 9.0;

export function hasNearbyStation(
  snapshot: PrimalSnapshot,
  station: "campfire" | "mortar-pestle" | "refining-forge" | "smithy",
): boolean {
  const active = snapshot.activeContainer;
  if (active && active.kind === "structure" && active.structureKind === station) {
    if (station === "campfire" || station === "refining-forge") {
      return active.lit;
    }
    return true;
  }
  const px = snapshot.player.x;
  const pz = snapshot.player.z;
  const maxDist = station === "campfire" ? CAMPFIRE_CRAFT_RANGE : STATION_CRAFT_RANGE;
  for (const s of snapshot.structures) {
    if (s.kind !== station) continue;
    const dist = Math.hypot(s.x - px, s.z - pz);
    if (dist <= maxDist) {
      if (station === "campfire" || station === "refining-forge") {
        if (s.lit) return true;
      } else {
        return true;
      }
    }
  }
  return false;
}

export function renderStatAllocBar(
  statBarEl: HTMLDivElement,
  statBtnsOut: HTMLButtonElement[],
  snapshot: PrimalSnapshot,
  useXbox: boolean,
  focusIndex: number | null,
  onFocusStat: (index: number) => void,
  actions: HudActions,
): void {
  const doc = statBarEl.ownerDocument;
  const p = snapshot.player;
  statBarEl.textContent = "";
  statBtnsOut.length = 0;

  const head = doc.createElement("div");
  head.className = "primal-stat-alloc-head";

  const lbl = doc.createElement("span");
  lbl.className = "primal-stat-alloc-label";
  lbl.textContent = p.statPoints > 0 ? `STATS · ${String(p.statPoints)} TO SPEND` : "STATS";
  head.appendChild(lbl);

  const buttonsApply = statButtonsApply(snapshot);
  if (p.statPoints > 0) {
    const hint = doc.createElement("span");
    hint.className = "primal-stat-alloc-hint";
    hint.dataset["codexField"] = "stat-hint";
    if (buttonsApply) {
      renderControlHints(hint, [HINT_NEXT_STAT, HINT_UPGRADE_STAT], useXbox, 17);
    } else if (useXbox) {
      hint.textContent = "Spend them on the Craft tab";
    } else {
      renderControlHints(hint, [HINT_CLICK_STAT], useXbox, 17);
    }
    head.appendChild(hint);
  }

  statBarEl.appendChild(head);

  const items = doc.createElement("div");
  items.className = "primal-stat-alloc-items";

  const statValues: Readonly<Record<PlayerStatKey, string>> = {
    health: `${String(Math.round(p.maxHp))} HP`,
    stamina: `${String(Math.round(p.maxStamina))} ST`,
    oxygen: `${String(Math.round(p.maxOxygen))} O₂`,
    weight: `${String(Math.round(p.maxWeight))} WT`,
    melee: `${String(100 + p.statLevels.melee * 12)}% DMG`,
  };

  for (let i = 0; i < ALL_PLAYER_STATS.length; i += 1) {
    const stat = ALL_PLAYER_STATS[i];
    if (!stat) continue;
    const chip = doc.createElement("span");
    chip.className = "primal-stat-alloc-chip";

    const txt = doc.createElement("span");
    txt.textContent = statValues[stat];
    chip.appendChild(txt);

    const isFocused = p.statPoints > 0 && buttonsApply && i === focusIndex;
    const plusBtn = doc.createElement("button");
    plusBtn.type = "button";
    plusBtn.tabIndex = -1;
    // The pad cannot reach these on tabs where Y / LT do something else.
    plusBtn.disabled = p.statPoints <= 0 || (useXbox && !buttonsApply);
    plusBtn.className =
      p.statPoints > 0
        ? isFocused
          ? "primal-stat-plus-btn ready focused"
          : "primal-stat-plus-btn ready"
        : "primal-stat-plus-btn";
    plusBtn.dataset["codexStat"] = stat;
    plusBtn.dataset["focused"] = isFocused ? "true" : "false";
    plusBtn.textContent = STAT_GAINS[stat];
    const statIndex = i;
    plusBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      onFocusStat(statIndex);
      actions.onAllocateStat(stat);
    });
    chip.appendChild(plusBtn);
    items.appendChild(chip);
    statBtnsOut.push(plusBtn);
  }

  // On Xbox a quick button appears only on tabs where its glyph really triggers it.
  const tab = snapshot.codexTab;
  const activeSlot = snapshot.hotbar[p.selectedSlot];
  if (activeSlot && isActiveToolWorn(snapshot) && (!useXbox || tab !== "dinos")) {
    const repairBtn = doc.createElement("button");
    repairBtn.type = "button";
    repairBtn.tabIndex = -1;
    repairBtn.className = "primal-stat-plus-btn ready";
    repairBtn.dataset["codexAction"] = "repair-tool";
    const pctText = `${String(Math.round((activeSlot.durability ?? 1) * 100))}%`;
    appendControlHint(
      doc,
      repairBtn,
      { ...HINT_REPAIR, label: `REPAIR ${activeSlot.label.toUpperCase()} (${pctText})` },
      useXbox,
      16,
    );
    repairBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      actions.onRepairActiveTool();
    });
    items.appendChild(repairBtn);
  }

  // Drop Heavy Item quick button (prevents Xbox/KBM overweight softlock)
  const heaviest = findHeaviestDroppableResource(snapshot, 5);
  const dropKeyApplies = tab !== "dinos" && tab !== "container";
  if (heaviest && (!useXbox || dropKeyApplies)) {
    const dropBtn = doc.createElement("button");
    dropBtn.type = "button";
    dropBtn.tabIndex = -1;
    dropBtn.className = p.isOverweight
      ? "primal-stat-plus-btn drop-btn danger"
      : p.isEncumbered
        ? "primal-stat-plus-btn drop-btn warn"
        : "primal-stat-plus-btn drop-btn";
    dropBtn.dataset["codexAction"] = "drop-heavy";
    dropBtn.dataset["dropResource"] = heaviest.id;
    appendControlHint(
      doc,
      dropBtn,
      {
        xbox: HINT_DROP_HEAVY.xbox,
        keys: dropKeyApplies ? HINT_DROP_HEAVY.keys : ["Click"],
        label: `DROP HEAVY (-${String(heaviest.qty)})`,
      },
      useXbox,
      16,
    );
    const targetRes = heaviest.id;
    const targetQty = heaviest.qty;
    dropBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      actions.onDropResource(targetRes, targetQty);
    });
    items.appendChild(dropBtn);
  }

  statBarEl.appendChild(items);
}

export function renderCraftTab(
  bodyEl: HTMLDivElement,
  snapshot: PrimalSnapshot,
  unlockedSet: ReadonlySet<BlueprintId>,
  actions: HudActions,
): CodexTabView {
  const doc = bodyEl.ownerDocument;
  const grid = doc.createElement("div");
  grid.className = "primal-recipe-grid";
  let selectedCard: HTMLElement | null = null;

  for (let i = 0; i < CRAFT_RECIPES.length; i += 1) {
    const recipe: CraftRecipeSpec | undefined = CRAFT_RECIPES[i];
    if (!recipe) continue;

    const owned = isRecipeOwned(snapshot, recipe.id);
    const blueprintOk = !recipe.requiresBlueprint || unlockedSet.has(recipe.requiresBlueprint);
    const reqStation = recipe.requiresStation ?? (recipe.requiresCampfire ? "campfire" : undefined);
    const stationOk = !reqStation || hasNearbyStation(snapshot, reqStation);
    const isModular =
      recipe.category === "structure" && isModularStructureKind(recipe.id as StructureKind);
    const effectiveCosts = isModular
      ? computeModularBuildCosts(recipe.id as StructureKind, snapshot.player.placementTier)
      : recipe.costs;
    let canAfford = true;
    for (const [k, qty] of Object.entries(effectiveCosts) as [ResourceId, number | undefined][]) {
      if (qty !== undefined && snapshot.resources[k] < qty) {
        canAfford = false;
      }
    }
    const craftable = !owned && blueprintOk && stationOk && canAfford;

    const card = doc.createElement("button");
    card.type = "button";
    card.tabIndex = -1;
    card.className = "primal-item-card";
    if (i === snapshot.codexSelection) {
      card.classList.add("selected");
      selectedCard = card;
    }
    if (owned) card.classList.add("unlocked-blueprint");
    else if (!blueprintOk) card.classList.add("locked");
    card.dataset["codexItem"] = String(i);
    card.dataset["recipeId"] = recipe.id;
    if (isModular) {
      card.dataset["modularTier"] = snapshot.player.placementTier;
    }

    const head = doc.createElement("div");
    head.className = "primal-item-head";
    const titleWrap = doc.createElement("span");
    titleWrap.className = "primal-item-title-wrap";

    const iconMeta = RECIPE_ICON_META[recipe.id];
    const iconBox = doc.createElement("span");
    iconBox.className = blueprintOk ? "primal-item-icon" : "primal-item-icon silhouette";
    iconBox.appendChild(
      buildIconSvg(
        doc,
        iconMeta.path,
        blueprintOk ? iconMeta.color : "#4fe8ff",
        15,
        Boolean(iconMeta.stroke),
        blueprintOk ? undefined : "#4fe8ff",
      ),
    );

    const name = doc.createElement("span");
    name.className = "primal-item-name";
    name.textContent = recipe.label;
    titleWrap.appendChild(iconBox);
    titleWrap.appendChild(name);

    const badge = doc.createElement("span");
    badge.className = owned
      ? "primal-item-badge bp"
      : craftable
        ? "primal-item-badge ready"
        : !blueprintOk || !stationOk
          ? "primal-item-badge warn"
          : "primal-item-badge";
    badge.textContent = owned
      ? "OWNED"
      : !blueprintOk
        ? "LOCKED BLUEPRINT"
        : reqStation && !stationOk
          ? `NEEDS ${STATION_LABELS[reqStation]}`
          : craftable
            ? recipe.category === "structure"
              ? "BUILD"
              : "CRAFT"
            : "MISSING MATS";
    head.appendChild(titleWrap);
    head.appendChild(badge);

    const desc = doc.createElement("div");
    desc.className = "primal-item-desc";
    desc.textContent = recipe.description;

    const costRow = doc.createElement("div");
    costRow.className = "primal-cost-row";
    if (isModular) {
      const tierPill = doc.createElement("span");
      tierPill.className = "primal-cost-pill tier";
      tierPill.textContent = `${snapshot.player.placementTier.toUpperCase()} TIER`;
      costRow.appendChild(tierPill);
    }
    if (reqStation) {
      const stPill = doc.createElement("span");
      stPill.className = stationOk ? "primal-cost-pill ok" : "primal-cost-pill miss";
      stPill.textContent = STATION_LABELS[reqStation];
      costRow.appendChild(stPill);
    }
    for (const [k, qty] of Object.entries(effectiveCosts) as [ResourceId, number | undefined][]) {
      if (qty === undefined) continue;
      const have = snapshot.resources[k];
      const pill = doc.createElement("span");
      pill.className = have >= qty ? "primal-cost-pill ok" : "primal-cost-pill miss";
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
      actions.onSelectCodexItem(itemIdx);
      actions.onCraftRecipe(recipeId);
    });

    grid.appendChild(card);
  }

  bodyEl.appendChild(grid);
  return { selected: selectedCard, scrollers: [bodyEl], cueTarget: bodyEl };
}

export function renderBlueprintsTab(
  bodyEl: HTMLDivElement,
  snapshot: PrimalSnapshot,
  unlockedSet: ReadonlySet<BlueprintId>,
  actions: HudActions,
): CodexTabView {
  const doc = bodyEl.ownerDocument;
  const layout = doc.createElement("div");
  layout.className = "primal-blueprint-layout";

  const clampedSelection = Math.max(
    0,
    Math.min(BLUEPRINT_SPECS.length - 1, snapshot.codexSelection),
  );
  const selectedSpec = BLUEPRINT_SPECS[clampedSelection] ?? BLUEPRINT_SPECS[0];

  // Pinned non-scrolling Blueprint header bar above the scrollable card grid
  const bar = doc.createElement("div");
  bar.className = "primal-blueprint-bar";
  bar.dataset["codexField"] = "blueprint-bar";

  const pts = doc.createElement("span");
  pts.className = "primal-blueprint-pts";
  pts.textContent = `POINTS AVAILABLE: ${String(snapshot.player.blueprintPoints)} BP · LEARNED ${String(unlockedSet.size)}/${String(BLUEPRINT_SPECS.length)}`;
  bar.appendChild(pts);

  if (selectedSpec) {
    const isLearned = unlockedSet.has(selectedSpec.id);
    const learnBtn = doc.createElement("button");
    learnBtn.type = "button";
    learnBtn.tabIndex = -1;
    learnBtn.className = isLearned ? "primal-mini-btn active" : "primal-btn primary";
    learnBtn.dataset["blueprintAction"] = "learn-selected";
    learnBtn.disabled = isLearned;
    learnBtn.textContent = isLearned
      ? `${selectedSpec.label.toUpperCase()} LEARNED`
      : `LEARN BLUEPRINT: ${selectedSpec.label.toUpperCase()} (${String(selectedSpec.bpCost)} BP)`;
    const selectedId = selectedSpec.id;
    learnBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      actions.onUnlockBlueprint(selectedId);
    });
    bar.appendChild(learnBtn);
  }
  layout.appendChild(bar);

  const scrollWrap = doc.createElement("div");
  scrollWrap.className = "primal-blueprint-grid-scroll";
  scrollWrap.dataset["codexField"] = "blueprint-scroll";

  const grid = doc.createElement("div");
  grid.className = "primal-blueprint-grid";
  let selectedCard: HTMLElement | null = null;

  for (let i = 0; i < BLUEPRINT_SPECS.length; i += 1) {
    const spec = BLUEPRINT_SPECS[i];
    if (!spec) continue;

    const unlocked = unlockedSet.has(spec.id);
    const levelOk = snapshot.player.level >= spec.minLevel;
    const bpOk = snapshot.player.blueprintPoints >= spec.bpCost;
    const canUnlock = !unlocked && levelOk && bpOk;

    const card = doc.createElement("button");
    card.type = "button";
    card.tabIndex = -1;
    card.className = "primal-item-card";
    if (i === clampedSelection) {
      card.classList.add("selected");
      selectedCard = card;
    }
    if (unlocked) card.classList.add("unlocked-blueprint");
    else card.classList.add("locked");
    card.dataset["codexItem"] = String(i);
    card.dataset["blueprintId"] = spec.id;
    card.dataset["blueprintState"] = unlocked ? "unlocked" : "locked";

    const head = doc.createElement("div");
    head.className = "primal-item-head";
    const titleWrap = doc.createElement("span");
    titleWrap.className = "primal-item-title-wrap";

    const iconMeta = RECIPE_ICON_META[spec.id];
    const iconBox = doc.createElement("span");
    iconBox.className = unlocked ? "primal-item-icon" : "primal-item-icon silhouette";
    iconBox.appendChild(
      buildIconSvg(
        doc,
        iconMeta.path,
        unlocked ? iconMeta.color : "#4fe8ff",
        15,
        Boolean(iconMeta.stroke),
        unlocked ? undefined : "#4fe8ff",
      ),
    );

    const name = doc.createElement("span");
    name.className = "primal-item-name";
    name.textContent = spec.label;
    titleWrap.appendChild(iconBox);
    titleWrap.appendChild(name);

    const badge = doc.createElement("span");
    badge.className = unlocked
      ? "primal-item-badge ready"
      : canUnlock
        ? "primal-item-badge bp"
        : "primal-item-badge warn";
    badge.textContent = unlocked
      ? "LEARNED"
      : !levelOk
        ? `LV ${String(spec.minLevel)}`
        : `${String(spec.bpCost)} BP`;
    head.appendChild(titleWrap);
    head.appendChild(badge);

    const desc = doc.createElement("div");
    desc.className = "primal-item-desc";
    desc.textContent = spec.description;

    const metaRow = doc.createElement("div");
    metaRow.className = "primal-cost-row";
    const lvPill = doc.createElement("span");
    lvPill.className = levelOk ? "primal-cost-pill ok" : "primal-cost-pill miss";
    lvPill.textContent = `Min Lv ${String(spec.minLevel)}`;
    const bpPill = doc.createElement("span");
    bpPill.className = unlocked || bpOk ? "primal-cost-pill ok" : "primal-cost-pill miss";
    bpPill.textContent = `${String(spec.bpCost)} BP`;
    metaRow.appendChild(lvPill);
    metaRow.appendChild(bpPill);

    card.appendChild(head);
    card.appendChild(desc);
    card.appendChild(metaRow);

    const itemIdx = i;
    const blueprintId = spec.id;
    card.addEventListener("click", (e) => {
      e.stopPropagation();
      actions.onSelectCodexItem(itemIdx);
      actions.onUnlockBlueprint(blueprintId);
    });

    grid.appendChild(card);
  }

  scrollWrap.appendChild(grid);
  layout.appendChild(scrollWrap);
  bodyEl.appendChild(layout);
  return { selected: selectedCard, scrollers: [scrollWrap], cueTarget: scrollWrap };
}

export function renderDinosTab(
  bodyEl: HTMLDivElement,
  snapshot: PrimalSnapshot,
  tamedDinos: readonly DinoSnapshot[],
  actions: HudActions,
  armedUnclaimDinoId: string | null = null,
): CodexTabView {
  const doc = bodyEl.ownerDocument;
  if (tamedDinos.length === 0) {
    const empty = doc.createElement("div");
    empty.className = "primal-empty-note";
    empty.textContent =
      "No dinosaurs tamed yet. Hand-feed a docile Dodo, or Bola & knock out Parasaurs, Pteranodons, Trikes, Stegos, Ankys, Raptors, Carnos, Megalodons, or T-Rexes!";
    bodyEl.appendChild(empty);
    return { selected: null, scrollers: [bodyEl], cueTarget: null };
  }

  const list = doc.createElement("div");
  list.className = "primal-dino-list";
  let selectedCard: HTMLElement | null = null;

  for (let i = 0; i < tamedDinos.length; i += 1) {
    const dino = tamedDinos[i];
    if (!dino) continue;

    const card = doc.createElement("div");
    card.className = "primal-dino-card";
    if (i === snapshot.codexSelection) {
      card.classList.add("selected");
      selectedCard = card;
    }
    card.dataset["codexItem"] = String(i);
    card.dataset["dinoId"] = dino.id;

    const head = doc.createElement("div");
    head.className = "primal-item-head";
    const name = doc.createElement("span");
    name.className = "primal-item-name";
    name.textContent = `${dino.name} · Lv ${String(dino.level)}${dino.statPoints > 0 ? ` (+${String(dino.statPoints)} PT)` : ""}`;
    const status = doc.createElement("span");
    status.className = dino.saddled ? "primal-item-badge ready" : "primal-item-badge";
    status.textContent = !dino.rideable
      ? "COMPANION"
      : dino.saddled
        ? `SADDLED (+${String(Math.round(dino.saddleArmor))} ARM)`
        : "NEEDS SADDLE";
    head.appendChild(name);
    head.appendChild(status);

    const desc = doc.createElement("div");
    desc.className = "primal-item-desc";
    const spec = DINO_SPECIES_SPECS[dino.species];
    const plateTag = dino.species === "stego" ? ` · Plates: ${dino.plateMode.toUpperCase()}` : "";
    const flyTag = dino.flying ? " · AIRBORNE" : "";
    desc.textContent = `HP ${String(Math.ceil(dino.hp))}/${String(Math.round(dino.maxHp))} · ST ${String(Math.round(dino.stamina))}/${String(Math.round(dino.maxStamina))} · WT ${String(Math.round(dino.weight))}/${String(Math.round(dino.maxWeight))} · XP ${String(Math.round(dino.xp))}/${String(Math.round(dino.xpToNext))}${plateTag}${flyTag}${spec.specialLabel ? ` · ${spec.specialLabel}` : ""}`;

    const orderRow = doc.createElement("div");
    orderRow.className = "primal-dino-actions";

    const followBtn = doc.createElement("button");
    followBtn.type = "button";
    followBtn.tabIndex = -1;
    followBtn.className =
      dino.whistleOrder === "follow" ? "primal-mini-btn active" : "primal-mini-btn";
    followBtn.dataset["dinoOrder"] = "follow";
    followBtn.textContent = "Follow";
    followBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      actions.onSelectCodexItem(i);
      actions.onCommandDino(dino.id, "follow");
    });

    const stayBtn = doc.createElement("button");
    stayBtn.type = "button";
    stayBtn.tabIndex = -1;
    stayBtn.className = dino.whistleOrder === "stay" ? "primal-mini-btn active" : "primal-mini-btn";
    stayBtn.dataset["dinoOrder"] = "stay";
    stayBtn.textContent = "Stay";
    stayBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      actions.onSelectCodexItem(i);
      actions.onCommandDino(dino.id, "stay");
    });

    const invBtn = doc.createElement("button");
    invBtn.type = "button";
    invBtn.tabIndex = -1;
    invBtn.className = "primal-mini-btn gold";
    invBtn.dataset["dinoAction"] = "open-inventory";
    invBtn.textContent = "Inventory";
    invBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      actions.onSelectCodexItem(i);
      actions.onOpenDinoInventory(dino.id);
    });

    const isArmed = armedUnclaimDinoId === dino.id;
    const unclaimBtn = doc.createElement("button");
    unclaimBtn.type = "button";
    unclaimBtn.tabIndex = -1;
    unclaimBtn.className = isArmed ? "primal-mini-btn danger armed" : "primal-mini-btn danger";
    unclaimBtn.dataset["dinoAction"] = "unclaim";
    unclaimBtn.dataset["dinoArmed"] = isArmed ? "true" : "false";
    unclaimBtn.textContent = isArmed ? "Confirm?" : "Release";
    unclaimBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      actions.onSelectCodexItem(i);
      actions.onUnclaimDino(dino.id);
    });

    orderRow.appendChild(followBtn);
    orderRow.appendChild(stayBtn);
    orderRow.appendChild(invBtn);
    orderRow.appendChild(unclaimBtn);

    // Stance selector row (Passive / Neutral / Aggressive)
    const stanceRow = doc.createElement("div");
    stanceRow.className = "primal-dino-actions";
    for (const st of DINO_STANCES) {
      const stBtn = doc.createElement("button");
      stBtn.type = "button";
      stBtn.tabIndex = -1;
      const activeClass = dino.stance === st.id ? " active" : "";
      stBtn.className = `primal-mini-btn stance-${st.id}${activeClass}`;
      stBtn.dataset["dinoStance"] = st.id;
      stBtn.textContent = st.label;
      stBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        actions.onSelectCodexItem(i);
        actions.onSetDinoStance(dino.id, st.id);
      });
      stanceRow.appendChild(stBtn);
    }

    card.addEventListener("click", (e) => {
      e.stopPropagation();
      actions.onSelectCodexItem(i);
    });

    card.appendChild(head);
    card.appendChild(desc);
    card.appendChild(orderRow);
    card.appendChild(stanceRow);

    // Post-tame Dino Stat Leveling row when stat points are available
    if (dino.statPoints > 0) {
      const levelRow = doc.createElement("div");
      levelRow.className = "primal-dino-actions";
      for (const statKey of ALL_DINO_STATS) {
        const stMeta = DINO_STAT_META[statKey];
        const gain = formatDinoStatGainLabel(dino.species, statKey);
        const upBtn = doc.createElement("button");
        upBtn.type = "button";
        upBtn.tabIndex = -1;
        upBtn.className = "primal-mini-btn gold";
        upBtn.dataset["dinoStat"] = statKey;
        upBtn.textContent = `+${stMeta.short} (${gain})`;
        upBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          actions.onAllocateDinoStat(dino.id, statKey);
        });
        levelRow.appendChild(upBtn);
      }
      card.appendChild(levelRow);
    }

    list.appendChild(card);
  }

  bodyEl.appendChild(list);
  return { selected: selectedCard, scrollers: [bodyEl], cueTarget: bodyEl };
}

export function renderContainerTab(
  bodyEl: HTMLDivElement,
  snapshot: PrimalSnapshot,
  containerFocus: ContainerFocusState,
  actions: HudActions,
  armedUnclaimDinoId: string | null = null,
): CodexTabView {
  const doc = bodyEl.ownerDocument;
  let selected: HTMLElement | null = null;
  const container: ActiveContainerSnapshot | null = snapshot.activeContainer;
  if (!container) {
    const empty = doc.createElement("div");
    empty.className = "primal-empty-note";
    empty.dataset["containerField"] = "empty";
    empty.textContent =
      "No active container or tame inventory selected. Interact with a Storage Box, Campfire, Mortar & Pestle, Refining Forge, Smithy, or open a Tamed Dino's Inventory.";
    bodyEl.appendChild(empty);
    return { selected: null, scrollers: [bodyEl], cueTarget: null };
  }

  const grid = doc.createElement("div");
  grid.className = "primal-container-grid";
  grid.dataset["containerView"] = container.id;

  // ---- Column 1: Player Inventory ----
  const playerCol = doc.createElement("div");
  playerCol.className =
    containerFocus.column === "player"
      ? "primal-container-col focused-col"
      : "primal-container-col";
  playerCol.dataset["containerColumn"] = "player";

  const pHead = doc.createElement("div");
  pHead.className = "primal-container-head";
  const pTitle = doc.createElement("span");
  pTitle.className = "primal-container-title";
  pTitle.textContent = "PLAYER INVENTORY";
  const pSub = doc.createElement("span");
  pSub.className = "primal-container-sub";
  pSub.textContent = `WT ${String(Math.round(snapshot.player.weight))}/${String(Math.round(snapshot.player.maxWeight))}`;
  pHead.appendChild(pTitle);
  pHead.appendChild(pSub);
  playerCol.appendChild(pHead);

  const pList = doc.createElement("div");
  pList.className = "primal-transfer-list";
  const playerItems: ResourceId[] = ALL_RESOURCE_IDS.filter((id) => snapshot.resources[id] > 0);
  if (playerItems.length === 0) {
    const none = doc.createElement("div");
    none.className = "primal-empty-note";
    none.textContent = "Player inventory is empty.";
    pList.appendChild(none);
  } else {
    for (let i = 0; i < playerItems.length; i += 1) {
      const resId = playerItems[i];
      if (!resId) continue;
      const qty = snapshot.resources[resId];
      const meta = RESOURCE_META[resId];
      const itemWt = Math.round(qty * RESOURCE_WEIGHTS[resId] * 10) / 10;

      const row = doc.createElement("div");
      const focused = containerFocus.column === "player" && containerFocus.index === i;
      row.className = focused ? "primal-transfer-row selected" : "primal-transfer-row";
      if (focused) selected = row;
      row.dataset["transferRow"] = `player:${resId}`;

      const info = doc.createElement("span");
      info.className = "primal-transfer-meta";
      const dot = doc.createElement("span");
      dot.className = "primal-pouch-dot";
      dot.style.backgroundColor = meta.color;
      const lbl = doc.createElement("span");
      lbl.textContent = `${meta.label} ×${String(qty)} (${String(itemWt)}w)`;
      info.appendChild(dot);
      info.appendChild(lbl);

      const btns = doc.createElement("span");
      btns.className = "primal-transfer-btns";

      const giveOne = doc.createElement("button");
      giveOne.type = "button";
      giveOne.tabIndex = -1;
      giveOne.className = "primal-xfer-btn";
      giveOne.dataset["transferAction"] = `deposit-one:${resId}`;
      giveOne.textContent = "→ 1";
      giveOne.addEventListener("click", (e) => {
        e.stopPropagation();
        actions.onTransferItem(container.id, resId, 1);
      });

      const giveAll = doc.createElement("button");
      giveAll.type = "button";
      giveAll.tabIndex = -1;
      giveAll.className = "primal-xfer-btn";
      giveAll.dataset["transferAction"] = `deposit-all:${resId}`;
      giveAll.textContent = "→ ALL";
      giveAll.addEventListener("click", (e) => {
        e.stopPropagation();
        actions.onTransferItem(container.id, resId, qty);
      });

      const dropBtn = doc.createElement("button");
      dropBtn.type = "button";
      dropBtn.tabIndex = -1;
      dropBtn.className = "primal-xfer-btn danger";
      dropBtn.dataset["transferAction"] = `drop:${resId}`;
      dropBtn.textContent = "DROP";
      dropBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        actions.onDropResource(resId, Math.min(5, qty));
      });

      btns.appendChild(giveOne);
      btns.appendChild(giveAll);
      btns.appendChild(dropBtn);
      row.appendChild(info);
      row.appendChild(btns);
      pList.appendChild(row);
    }
  }
  playerCol.appendChild(pList);

  // ---- Column 2: Center Control / Fuel / Processing / Dino Leveling ----
  const centerCol = doc.createElement("div");
  centerCol.className =
    containerFocus.column === "center"
      ? "primal-container-col primal-center-box focused-col"
      : "primal-container-col primal-center-box";
  centerCol.dataset["containerColumn"] = "center";

  let centerActionIdx = 0;
  const consumeCenterFocus = (): boolean => {
    const focused = containerFocus.column === "center" && containerFocus.index === centerActionIdx;
    centerActionIdx += 1;
    return focused;
  };

  const cHead = doc.createElement("div");
  cHead.className = "primal-container-head";
  const cTitle = doc.createElement("span");
  cTitle.className = "primal-container-title";
  cTitle.textContent = container.title.toUpperCase();
  cHead.appendChild(cTitle);
  centerCol.appendChild(cHead);

  const cSub = doc.createElement("div");
  cSub.className = "primal-island-line";
  cSub.textContent = container.subtitle;
  centerCol.appendChild(cSub);

  // Weight bar
  const wtBar = buildCenterBar(
    doc,
    "CAPACITY",
    `${String(Math.round(container.weight))} / ${String(Math.round(container.maxWeight))} WT`,
    container.weight / Math.max(1, container.maxWeight),
    "stamina",
  );
  centerCol.appendChild(wtBar);

  // Fuel & Ignite / Extinguish toggle for Campfire & Refining Forge
  if (container.canToggleLit) {
    const fuelBar = buildCenterBar(
      doc,
      container.lit ? "FUEL (BURNING)" : "FUEL (IDLE)",
      `${String(Math.ceil(container.fuelSeconds))}s / ${String(Math.round(container.maxFuelSeconds))}s`,
      container.fuelSeconds / Math.max(1, container.maxFuelSeconds),
      "tame",
    );
    centerCol.appendChild(fuelBar);

    if (container.processProgress > 0) {
      const procBar = buildCenterBar(
        doc,
        container.structureKind === "refining-forge" ? "SMELTING INGOT" : "COOKING MEAT",
        `${String(Math.round(container.processProgress * 100))}%`,
        container.processProgress,
        "hp",
      );
      centerCol.appendChild(procBar);
    }

    const powerFocused = consumeCenterFocus();
    const powerBtn = doc.createElement("button");
    powerBtn.type = "button";
    powerBtn.tabIndex = -1;
    powerBtn.className = container.lit
      ? powerFocused
        ? "primal-btn danger selected"
        : "primal-btn danger"
      : powerFocused
        ? "primal-btn primary selected"
        : "primal-btn primary";
    powerBtn.dataset["containerAction"] = "toggle-power";
    powerBtn.dataset["focused"] = powerFocused ? "true" : "false";
    powerBtn.textContent = container.lit ? "EXTINGUISH FIRE" : "IGNITE FIRE";
    powerBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      actions.onToggleContainerPower(container.id);
    });
    centerCol.appendChild(powerBtn);
    if (powerFocused) selected = powerBtn;
  }

  // Station recipes quick-craft section
  if (
    container.structureKind === "campfire" ||
    container.structureKind === "mortar-pestle" ||
    container.structureKind === "refining-forge" ||
    container.structureKind === "smithy"
  ) {
    const stationKind = container.structureKind;
    const stationRecipes = CRAFT_RECIPES.filter(
      (r) =>
        r.requiresStation === stationKind || (stationKind === "campfire" && r.requiresCampfire),
    );
    if (stationRecipes.length > 0) {
      const sLbl = doc.createElement("div");
      sLbl.className = "primal-stat-alloc-label";
      sLbl.textContent = `${STATION_LABELS[stationKind]} RECIPES`;
      centerCol.appendChild(sLbl);

      for (const rec of stationRecipes) {
        const craftFocused = consumeCenterFocus();
        const craftBtn = doc.createElement("button");
        craftBtn.type = "button";
        craftBtn.tabIndex = -1;
        craftBtn.className = craftFocused ? "primal-mini-btn selected" : "primal-mini-btn";
        craftBtn.dataset["containerCraft"] = rec.id;
        craftBtn.dataset["focused"] = craftFocused ? "true" : "false";
        craftBtn.textContent = `CRAFT ${rec.label.toUpperCase()}`;
        const recId = rec.id;
        craftBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          actions.onCraftRecipe(recId);
        });
        centerCol.appendChild(craftBtn);
        if (craftFocused) selected = craftBtn;
      }
    }
  }

  // Tamed Dino Stat Leveling & Info inside Center Column
  if (container.kind === "dino" && container.dinoId) {
    const dino = snapshot.dinos.find((d) => d.id === container.dinoId) ?? null;
    if (dino) {
      const dinoInfo = doc.createElement("div");
      dinoInfo.className = "primal-island-line";
      dinoInfo.textContent = `Lv ${String(dino.level)} · HP ${String(Math.ceil(dino.hp))}/${String(Math.round(dino.maxHp))} · Saddle +${String(Math.round(dino.saddleArmor))} Armor · XP ${String(Math.round(dino.xp))}/${String(Math.round(dino.xpToNext))}`;
      centerCol.appendChild(dinoInfo);

      const lvLbl = doc.createElement("div");
      lvLbl.className = "primal-stat-alloc-label";
      lvLbl.textContent =
        dino.statPoints > 0 ? `DINO LEVEL UP (+${String(dino.statPoints)} PTS)` : "DINO ATTRIBUTES";
      centerCol.appendChild(lvLbl);

      const statGrid = doc.createElement("div");
      statGrid.className = "primal-center-stat-grid";
      for (const statKey of ALL_DINO_STATS) {
        const meta = DINO_STAT_META[statKey];
        const gain = formatDinoStatGainLabel(dino.species, statKey);
        const statFocused = consumeCenterFocus();
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.tabIndex = -1;
        btn.disabled = dino.statPoints <= 0;
        const baseCls = dino.statPoints > 0 ? "primal-mini-btn gold" : "primal-mini-btn";
        btn.className = statFocused ? `${baseCls} selected` : baseCls;
        btn.dataset["containerDinoStat"] = statKey;
        btn.dataset["focused"] = statFocused ? "true" : "false";
        btn.textContent = `+${meta.short} (${gain})`;
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          actions.onAllocateDinoStat(dino.id, statKey);
        });
        statGrid.appendChild(btn);
        if (statFocused) selected = btn;
      }
      centerCol.appendChild(statGrid);

      const unclaimFocused = consumeCenterFocus();
      const isArmed = armedUnclaimDinoId === dino.id;
      const unclaimBtn = doc.createElement("button");
      unclaimBtn.type = "button";
      unclaimBtn.tabIndex = -1;
      const unclaimBaseCls = isArmed ? "primal-mini-btn danger armed" : "primal-mini-btn danger";
      unclaimBtn.className = unclaimFocused ? `${unclaimBaseCls} selected` : unclaimBaseCls;
      unclaimBtn.dataset["containerAction"] = "unclaim-dino";
      unclaimBtn.dataset["dinoArmed"] = isArmed ? "true" : "false";
      unclaimBtn.dataset["focused"] = unclaimFocused ? "true" : "false";
      unclaimBtn.textContent = isArmed ? "CONFIRM RELEASE?" : "RELEASE DINO";
      unclaimBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        actions.onUnclaimDino(dino.id);
      });
      centerCol.appendChild(unclaimBtn);
      if (unclaimFocused) selected = unclaimBtn;
    }
  }

  // ---- Column 3: Active Container / Dino Inventory ----
  const rightCol = doc.createElement("div");
  rightCol.className =
    containerFocus.column === "container"
      ? "primal-container-col focused-col"
      : "primal-container-col";
  rightCol.dataset["containerColumn"] = "container";

  const rHead = doc.createElement("div");
  rHead.className = "primal-container-head";
  const rTitle = doc.createElement("span");
  rTitle.className = "primal-container-title";
  rTitle.textContent = container.kind === "dino" ? "DINO INVENTORY" : "CONTAINER STORAGE";
  const rSub = doc.createElement("span");
  rSub.className = "primal-container-sub";
  rSub.textContent = `${String(Math.round(container.weight))}/${String(Math.round(container.maxWeight))} WT`;
  rHead.appendChild(rTitle);
  rHead.appendChild(rSub);
  rightCol.appendChild(rHead);

  const rList = doc.createElement("div");
  rList.className = "primal-transfer-list";
  const containerItems: ResourceId[] = ALL_RESOURCE_IDS.filter(
    (id) => (container.inventory[id] ?? 0) > 0,
  );
  if (containerItems.length === 0) {
    const none = doc.createElement("div");
    none.className = "primal-empty-note";
    none.textContent = "Stored inventory is empty. Deposit fuel, ore, meat, or heavy materials.";
    rList.appendChild(none);
  } else {
    for (let i = 0; i < containerItems.length; i += 1) {
      const resId = containerItems[i];
      if (!resId) continue;
      const qty = container.inventory[resId] ?? 0;
      const meta = RESOURCE_META[resId];

      const row = doc.createElement("div");
      const focused = containerFocus.column === "container" && containerFocus.index === i;
      row.className = focused ? "primal-transfer-row selected" : "primal-transfer-row";
      if (focused) selected = row;
      row.dataset["transferRow"] = `container:${resId}`;

      const info = doc.createElement("span");
      info.className = "primal-transfer-meta";
      const dot = doc.createElement("span");
      dot.className = "primal-pouch-dot";
      dot.style.backgroundColor = meta.color;
      const lbl = doc.createElement("span");
      lbl.textContent = `${meta.label} ×${String(qty)}`;
      info.appendChild(dot);
      info.appendChild(lbl);

      const btns = doc.createElement("span");
      btns.className = "primal-transfer-btns";

      const takeOne = doc.createElement("button");
      takeOne.type = "button";
      takeOne.tabIndex = -1;
      takeOne.className = "primal-xfer-btn";
      takeOne.dataset["transferAction"] = `take-one:${resId}`;
      takeOne.textContent = "← 1";
      takeOne.addEventListener("click", (e) => {
        e.stopPropagation();
        actions.onTransferItem(container.id, resId, -1);
      });

      const takeAll = doc.createElement("button");
      takeAll.type = "button";
      takeAll.tabIndex = -1;
      takeAll.className = "primal-xfer-btn";
      takeAll.dataset["transferAction"] = `take-all:${resId}`;
      takeAll.textContent = "← ALL";
      takeAll.addEventListener("click", (e) => {
        e.stopPropagation();
        actions.onTransferItem(container.id, resId, -qty);
      });

      btns.appendChild(takeOne);
      btns.appendChild(takeAll);
      row.appendChild(info);
      row.appendChild(btns);
      rList.appendChild(row);
    }
  }
  rightCol.appendChild(rList);

  grid.appendChild(playerCol);
  grid.appendChild(centerCol);
  grid.appendChild(rightCol);
  bodyEl.appendChild(grid);
  return { selected, scrollers: [pList, centerCol, rList], cueTarget: null };
}

function buildCenterBar(
  doc: Document,
  label: string,
  valueText: string,
  ratio: number,
  variant: "hp" | "torpor" | "tame" | "stamina",
): HTMLDivElement {
  const row = doc.createElement("div");
  row.className = "primal-bar-row";
  const meta = doc.createElement("div");
  meta.className = "primal-bar-meta";
  const lbl = doc.createElement("span");
  lbl.textContent = label;
  const val = doc.createElement("span");
  val.textContent = valueText;
  meta.appendChild(lbl);
  meta.appendChild(val);

  const track = doc.createElement("div");
  track.className = "primal-bar-track";
  const fill = doc.createElement("div");
  fill.className = `primal-bar-fill ${variant}`;
  fill.style.transform = `scaleX(${String(clamp01Finite(ratio))})`;
  track.appendChild(fill);

  row.appendChild(meta);
  row.appendChild(track);
  return row;
}

export function renderIslandTab(
  bodyEl: HTMLDivElement,
  snapshot: PrimalSnapshot,
  tamedDinos: readonly DinoSnapshot[],
  computeDistanceMeters: (x1: number, z1: number, x2: number, z2: number) => number,
): CodexTabView {
  const doc = bodyEl.ownerDocument;
  const grid = doc.createElement("div");
  grid.className = "primal-island-grid";

  // Left Column: Crisp 2D Holographic Island Map
  const mapCard = doc.createElement("div");
  mapCard.className = "primal-island-card primal-map-frame";
  const mapTitle = doc.createElement("h3");
  mapTitle.className = "primal-island-h3";
  mapTitle.textContent = "PRIMEVAL ISLE · TACTICAL MAP";
  mapCard.appendChild(mapTitle);
  mapCard.appendChild(buildIslandMapSvg(doc, snapshot, tamedDinos));

  const legend = doc.createElement("div");
  legend.className = "primal-map-legend";
  for (const entry of MAP_LEGEND) {
    const item = doc.createElement("span");
    item.textContent = entry;
    legend.appendChild(item);
  }
  mapCard.appendChild(legend);

  // Right Column: Obelisk Tribute + Field Journals Lore Codex + Biome Survival Guide
  const rightCol = doc.createElement("div");
  rightCol.className = "primal-island-col";

  const obCard = doc.createElement("div");
  obCard.className = "primal-island-card";
  const obTitle = doc.createElement("h3");
  obTitle.className = "primal-island-h3";
  obTitle.textContent = "OBELISK TRIBUTE & ARTIFACT CAVE";
  obCard.appendChild(obTitle);

  const obDist = computeDistanceMeters(
    snapshot.player.x,
    snapshot.player.z,
    OBELISK_POS.x,
    OBELISK_POS.z,
  );
  const caveDist = computeDistanceMeters(
    snapshot.player.x,
    snapshot.player.z,
    snapshot.artifactCave.entranceX,
    snapshot.artifactCave.entranceZ,
  );
  const bossStatus = snapshot.boss.active
    ? `Guardian Active: ${snapshot.boss.name} (${String(Math.ceil(snapshot.boss.hp))}/${String(Math.round(snapshot.boss.maxHp))} HP)`
    : snapshot.boss.defeated
      ? "Obelisk Guardian Defeated — Terminal Ready for Ascension!"
      : "Bring 3 Artifacts to summon & defeat the Alpha Rex Guardian.";
  const caveStatus = snapshot.artifactCave.artifactReady
    ? `Artifact Cave (${String(caveDist)}m NW): Artifact Pedestal READY`
    : `Artifact Cave (${String(caveDist)}m NW): Respawning in ${String(Math.ceil(snapshot.artifactCave.respawnRemaining))}s`;
  const obLines = [
    `Artifacts: ${String(snapshot.milestones.artifactsCollected)} / ${String(snapshot.milestones.artifactsRequired)} · Green Obelisk ${String(obDist)}m`,
    bossStatus,
    caveStatus,
  ];
  for (const line of obLines) {
    const p = doc.createElement("div");
    p.className = "primal-island-line";
    p.textContent = line;
    obCard.appendChild(p);
  }

  // Field Journals Lore Codex
  const codexCard = doc.createElement("div");
  codexCard.className = "primal-island-card";
  codexCard.dataset["codexField"] = "lore-codex";
  const discoveredCount = snapshot.fieldJournals.filter((n) => n.discovered).length;
  const codexTitle = doc.createElement("h3");
  codexTitle.className = "primal-island-h3";
  codexTitle.textContent = `FIELD JOURNALS CODEX (${String(discoveredCount)} / ${String(snapshot.fieldJournals.length)} DISCOVERED)`;
  codexCard.appendChild(codexTitle);

  const codexList = doc.createElement("div");
  codexList.className = "primal-codex-list";
  for (const journal of snapshot.fieldJournals) {
    const entry = doc.createElement("div");
    entry.className = journal.discovered ? "primal-codex-entry discovered" : "primal-codex-entry";
    entry.dataset["codexJournal"] = journal.id;
    const titleEl = doc.createElement("div");
    titleEl.className = "primal-journal-entry-title";
    titleEl.textContent = journal.discovered
      ? `★ ${journal.title} — ${journal.author}`
      : `◇ Undiscovered Field Journal`;
    entry.appendChild(titleEl);
    if (journal.discovered) {
      const ex = doc.createElement("div");
      ex.className = "primal-codex-excerpt";
      ex.textContent = journal.excerpt;
      entry.appendChild(ex);
    }
    codexList.appendChild(entry);
  }
  codexCard.appendChild(codexList);

  rightCol.appendChild(obCard);
  rightCol.appendChild(codexCard);

  grid.appendChild(mapCard);
  grid.appendChild(rightCol);
  bodyEl.appendChild(grid);
  return { selected: null, scrollers: [bodyEl], cueTarget: bodyEl };
}
