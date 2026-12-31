/** The planting plan: ten columns, always forwards, always with a gentle option. */
import { nextRandom } from "../../../shared/gameMath.ts";
import { CHART_COLUMNS, REGION_COLUMNS, REGIONS } from "../config.ts";
import type { ChartColumn, ChartNode, ChartNodeKind, OddityId, RivalId } from "../contracts.ts";
import { shuffle } from "./rng.ts";

type EncounterKind = "fight" | "dig" | "oddity";

const KIND_WEIGHTS: readonly (readonly [EncounterKind, number])[] = [
  ["fight", 0.4],
  ["dig", 0.35],
  ["oddity", 0.25],
];
const DANGER_WEIGHTS: readonly (readonly [number, number])[] = [
  [1, 0.5],
  [2, 0.35],
  [3, 0.15],
];

type Rng = { value: number };

function weighted<T>(rng: Rng, options: readonly (readonly [T, number])[], fallback: T): T {
  let total = 0;
  for (const [, weight] of options) {
    total += weight;
  }
  let roll = nextRandom(rng) * total;
  for (const [option, weight] of options) {
    roll -= weight;
    if (roll < 0) {
      return option;
    }
  }
  return fallback;
}

function rollKinds(rng: Rng): EncounterKind[] {
  const count = nextRandom(rng) < 0.5 ? 2 : 3;
  const kinds: EncounterKind[] = [];
  while (kinds.length < count) {
    const kind = weighted(rng, KIND_WEIGHTS, "fight");
    const repeats = kinds.filter((other) => other === kind).length;
    // Two nodes always differ; three may hold one pair.
    if (repeats === 0 || (count === 3 && repeats === 1 && new Set(kinds).size > 1)) {
      kinds.push(kind);
    }
  }
  return kinds;
}

/** Swaps one node so the region has both a fight and a dig, without losing the other. */
function ensureBoth(columns: readonly EncounterKind[][], wanted: "fight" | "dig"): void {
  if (columns.some((kinds) => kinds.includes(wanted))) {
    return;
  }
  const other = wanted === "fight" ? "dig" : "fight";
  for (const kinds of [...columns].reverse()) {
    const last = kinds[kinds.length - 1];
    kinds[kinds.length - 1] = wanted;
    if (columns.some((column) => column.includes(other)) || last === undefined) {
      return;
    }
    kinds[kinds.length - 1] = last;
  }
}

export function createChart(rng: { value: number }): ChartColumn[] {
  const columns: ChartColumn[] = [];
  const oddities = shuffle<OddityId>(rng, [
    "wardrobeGuest",
    "gooseToll",
    "lonelyKeeper",
    "notBees",
  ]);
  let oddityCount = 0;
  const addColumn = (region: number, nodes: Omit<ChartNode, "id" | "status">[]): void => {
    const index = columns.length;
    columns.push({
      region,
      nodes: nodes.map((node, i) => ({
        ...node,
        id: `n${String(index)}-${String(i)}`,
        status: "ahead",
      })),
    });
  };
  const single = (kind: ChartNodeKind, danger: number): Omit<ChartNode, "id" | "status">[] => [
    { kind, danger, rival: kind === "finale" ? "wrens" : null, oddity: null },
  ];
  REGIONS.forEach((spec, region) => {
    const kindColumns = [rollKinds(rng), rollKinds(rng)];
    ensureBoth(kindColumns, "fight");
    ensureBoth(kindColumns, "dig");
    for (const kinds of kindColumns) {
      const dangers = kinds.map((kind) => rollDanger(rng, kind, region));
      if (!dangers.includes(1)) {
        dangers[0] = 1;
      }
      addColumn(
        region,
        kinds.map((kind, i) => {
          const rival: RivalId | null =
            kind === "fight" ? (spec.rivals[nextRandom(rng) < 0.5 ? 0 : 1] ?? "gulls") : null;
          const oddity =
            kind === "oddity" ? (oddities[oddityCount++ % oddities.length] ?? "notBees") : null;
          return { kind, danger: dangers[i] ?? 1, rival, oddity };
        }),
      );
    }
    addColumn(region, single("harbour", 0));
  });
  addColumn(REGIONS.length - 1, single("finale", 3));
  return columns;
}

function rollDanger(rng: Rng, kind: EncounterKind, region: number): number {
  if (kind === "oddity") {
    return 1;
  }
  return weighted(rng, region === 0 ? DANGER_WEIGHTS.slice(0, 2) : DANGER_WEIGHTS, 1);
}

/** What a column at `index` is meant to hold. */
export function expectedColumnKind(index: number): "encounter" | "harbour" | "finale" {
  if (index === CHART_COLUMNS - 1) {
    return "finale";
  }
  return index % REGION_COLUMNS === REGION_COLUMNS - 1 ? "harbour" : "encounter";
}
