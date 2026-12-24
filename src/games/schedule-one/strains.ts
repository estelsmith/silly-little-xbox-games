import { BASE_STRAINS, getBaseStrainDef, getIngredientDef } from "./constants.ts";
import type {
  CustomerState,
  EffectBadge,
  EffectId,
  IngredientId,
  StrainDefinition,
} from "./types.ts";

const MAX_STACKED_EFFECTS = 4;
const MAX_MIX_STEPS = 4;

const EFFECT_BADGES: Readonly<Record<EffectId, EffectBadge>> = {
  calming: { label: "Calming", colorHex: "#60a5fa", icon: "☁" },
  refreshing: { label: "Refreshing", colorHex: "#34d399", icon: "❄" },
  energizing: { label: "Energizing", colorHex: "#facc15", icon: "⚡" },
  sedating: { label: "Sedating", colorHex: "#a78bfa", icon: "☾" },
  "calorie-dense": { label: "Calorie-Dense", colorHex: "#f472b6", icon: "◎" },
  gingeritis: { label: "Gingeritis", colorHex: "#fb923c", icon: "▲" },
  "anti-gravity": { label: "Anti-Gravity", colorHex: "#38bdf8", icon: "↑" },
  balding: { label: "Balding", colorHex: "#cbd5e1", icon: "○" },
  spicy: { label: "Spicy", colorHex: "#ef4444", icon: "🔥" },
  "bright-eyed": { label: "Bright-Eyed", colorHex: "#22d3ee", icon: "◉" },
  glowing: { label: "Glowing", colorHex: "#39ff14", icon: "✦" },
  cyclopean: { label: "Cyclopean", colorHex: "#c084fc", icon: "●" },
  explosive: { label: "Explosive", colorHex: "#fb7185", icon: "✴" },
};

const CHAIN_ADJECTIVES: Readonly<Partial<Record<EffectId, readonly string[]>>> = {
  cyclopean: ["Cyclops", "One-Eyed", "Gazing", "Orbital"],
  explosive: ["Nuclear", "Volcanic", "Boom", "Dynamite"],
};

function fnv1aHash(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function createStarterStrains(): StrainDefinition[] {
  return BASE_STRAINS.map((def) => ({
    id: def.id,
    name: def.name,
    baseStrainId: def.id,
    effects: [def.baseEffect],
    ingredientsUsed: [],
    fairPrice: def.fairPrice,
    askingPrice: def.fairPrice,
    listed: def.id === "og-kush",
    colorHex: def.colorHex,
    discoveredDay: 1,
  }));
}

export function formatEffectBadge(effect: EffectId): EffectBadge {
  return EFFECT_BADGES[effect];
}

function resolveCombinedEffects(
  existing: readonly EffectId[],
  addedEffect: EffectId,
): { readonly effects: readonly EffectId[]; readonly chainTriggered: EffectId | null } {
  const pool: EffectId[] = [...existing];
  if (!pool.includes(addedEffect)) {
    pool.push(addedEffect);
  }

  let chainTriggered: EffectId | null = null;

  // Chain mutation 1: energizing + bright-eyed -> cyclopean
  if (pool.includes("energizing") && pool.includes("bright-eyed") && !pool.includes("cyclopean")) {
    const filtered = pool.filter((e) => e !== "bright-eyed");
    filtered.push("cyclopean");
    pool.length = 0;
    pool.push(...filtered);
    chainTriggered = "cyclopean";
  }

  // Chain mutation 2: spicy + energizing -> explosive
  if (pool.includes("spicy") && pool.includes("energizing") && !pool.includes("explosive")) {
    const filtered = pool.filter((e) => e !== "energizing");
    filtered.push("explosive");
    pool.length = 0;
    pool.push(...filtered);
    chainTriggered = "explosive";
  }

  // Keep the most recent / highest-impact effects up to MAX_STACKED_EFFECTS
  const capped =
    pool.length > MAX_STACKED_EFFECTS ? pool.slice(pool.length - MAX_STACKED_EFFECTS) : pool;

  return { effects: capped, chainTriggered };
}

function buildMixedStrainName(
  baseStrainId: StrainDefinition["baseStrainId"],
  ingredientId: IngredientId,
  chainTriggered: EffectId | null,
  signature: string,
): string {
  const baseDef = getBaseStrainDef(baseStrainId);
  const ingDef = getIngredientDef(ingredientId);
  const hash = fnv1aHash(signature);

  const adjList =
    (chainTriggered ? CHAIN_ADJECTIVES[chainTriggered] : undefined) ?? ingDef.adjectives;
  const nounList = baseDef.nouns;

  const adj = adjList[hash % adjList.length] ?? "Super";
  const noun = nounList[(hash >>> 8) % nounList.length] ?? "Kush";
  return `${adj} ${noun}`;
}

export function mixStrain(
  base: StrainDefinition,
  ingredient: IngredientId,
  day: number,
): StrainDefinition {
  const baseDef = getBaseStrainDef(base.baseStrainId);
  const ingDef = getIngredientDef(ingredient);

  const nextIngredients: IngredientId[] = [...base.ingredientsUsed, ingredient].slice(
    -MAX_MIX_STEPS,
  );
  const { effects, chainTriggered } = resolveCombinedEffects(base.effects, ingDef.effect);

  // Deterministic signature based on base strain + ordered ingredient history
  const signature = `${base.baseStrainId}:${nextIngredients.join("+")}`;
  const hashHex = fnv1aHash(signature).toString(16).padStart(8, "0").slice(0, 6);
  const id = `mix-${base.baseStrainId}-${hashHex}`;

  const name = buildMixedStrainName(base.baseStrainId, ingredient, chainTriggered, signature);

  // Value scaling: compound ingredient multipliers + chain mutation bonus
  let value = baseDef.fairPrice;
  for (const usedId of nextIngredients) {
    const usedDef = getIngredientDef(usedId);
    value = value * usedDef.valueMultiplier + usedDef.price * 0.8;
  }
  if (effects.includes("cyclopean")) {
    value += 22;
  }
  if (effects.includes("explosive")) {
    value += 28;
  }
  const fairPrice = Math.max(base.fairPrice + 5, Math.round(value / 5) * 5);

  const highlightEffect = chainTriggered ?? ingDef.effect;
  const colorHex = EFFECT_BADGES[highlightEffect].colorHex;

  return {
    id,
    name,
    baseStrainId: base.baseStrainId,
    effects,
    ingredientsUsed: nextIngredients,
    fairPrice,
    askingPrice: fairPrice,
    listed: true,
    colorHex,
    discoveredDay: Number.isFinite(day) ? Math.max(1, Math.floor(day)) : 1,
  };
}

export function computeAcceptanceChance(
  strain: StrainDefinition,
  customer: CustomerState,
  pricePerUnit: number,
  isSample: boolean,
): number {
  const safeFair = Number.isFinite(strain.fairPrice) ? Math.max(1, strain.fairPrice) : 35;
  const safeRelationship = Number.isFinite(customer.relationship)
    ? Math.max(0, Math.min(100, customer.relationship))
    : 0;
  const safeAddiction = Number.isFinite(customer.addiction)
    ? Math.max(0, Math.min(100, customer.addiction))
    : 0;
  const hasFavorite = strain.effects.includes(customer.favoriteEffect);
  const favoriteBonus = hasFavorite ? 0.25 : 0;
  const relationBonus = (safeRelationship / 100) * 0.18;
  const addictionBonus = (safeAddiction / 100) * 0.16;
  const effectVarietyBonus = Math.min(0.15, Math.max(0, strain.effects.length - 1) * 0.05);

  if (isSample) {
    const chance = 0.56 + favoriteBonus + relationBonus + addictionBonus + effectVarietyBonus;
    return Number.isFinite(chance) ? Math.max(0.05, Math.min(0.98, chance)) : 0.56;
  }

  const safePrice = Number.isFinite(pricePerUnit) ? Math.max(0, pricePerUnit) : safeFair;
  const priceRatio = safePrice / safeFair;
  const priceAdjustment =
    priceRatio <= 1.0 ? (1.0 - priceRatio) * 0.25 : -Math.pow(priceRatio - 1.0, 1.35) * 1.15;

  const raw =
    0.72 + favoriteBonus + relationBonus + addictionBonus + effectVarietyBonus + priceAdjustment;
  return Number.isFinite(raw) ? Math.max(0.05, Math.min(0.98, raw)) : 0.05;
}
