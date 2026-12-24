import type {
  BaseStrainDef,
  BaseStrainId,
  CustomerDef,
  IngredientDef,
  IngredientId,
  RankDef,
  RankId,
  ShopItemDef,
} from "./types.ts";

export const GAME_ID = "schedule-one";
export const GAME_TITLE = "Schedule I";

// World & Player physics constants
export const WORLD_HALF_SIZE = 60;
export const WORLD_PLAYABLE_LIMIT = 57;
export const PLAYER_RADIUS = 0.42;
export const EYE_HEIGHT_STAND = 1.62;
export const EYE_HEIGHT_CROUCH = 1.05;
export const EYE_HEIGHT_SKATEBOARD = 1.76;

export const WALK_SPEED = 4.6;
export const SPRINT_SPEED = 7.2;
export const CROUCH_SPEED = 2.5;
export const SKATEBOARD_CRUISE_SPEED = 9.8;
export const SKATEBOARD_PUSH_SPEED = 12.2;
export const JUMP_IMPULSE = 6.2;
export const OLLIE_IMPULSE = 7.0;
export const GRAVITY = 18.5;

export const MOUSE_LOOK_SENSITIVITY = 0.0024;
export const GAMEPAD_LOOK_SENSITIVITY = 2.45;
export const MAX_PITCH_RAD = 1.28;

// Clock & Curfew constants
export const DAY_START_MINUTE = 420; // 7:00 AM
export const AFTERNOON_START_MINUTE = 720; // 12:00 PM
export const DUSK_START_MINUTE = 1080; // 6:00 PM
export const CURFEW_START_MINUTE = 1260; // 9:00 PM
export const FREEZE_MINUTE = 1680; // 4:00 AM next day
const REAL_SECONDS_PER_GAME_HOUR = 20;
export const GAME_MINUTES_PER_REAL_SECOND = 60 / REAL_SECONDS_PER_GAME_HOUR;
export const CURFEW_BONUS_MULTIPLIER = 0.2;

// Gameplay & Economy balance
export const HOTBAR_SIZE = 8;
export const STARTING_CASH = 150;
export const STARTING_BANK = 200;
export const INTERACT_RANGE = 3.2;
export const HOLD_INTERACT_DURATION_SEC = 0.55;
export const GROW_DURATION_SEC = 45;
export const HARVEST_YIELD_BUDS = 4;
export const DEAD_DROP_DELIVERY_SEC = 18;
export const CUSTOMER_MUTATION_DURATION_SEC = 45;
export const POLICE_HEAT_DURATION_SEC = 22;
export const BODY_SEARCH_DURATION_SEC = 2.2;
export const MAX_POLICE_FINE = 120;

export const RANKS: readonly RankDef[] = [
  {
    id: "street-rat-1",
    title: "Street Rat I",
    minXp: 0,
    unlockSummary: "Motel Room #1, OG Kush, 4 Northtown locals",
  },
  {
    id: "street-rat-2",
    title: "Street Rat II",
    minXp: 120,
    unlockSummary: "Sour Diesel seeds, Kathy & Peggy, Energy Drink & Mouth Wash",
  },
  {
    id: "street-rat-3",
    title: "Street Rat III",
    minXp: 280,
    unlockSummary: "Green Crack seeds, Sweatshop Key ($500), Battery, Mick & Beth",
  },
  {
    id: "hoodlum",
    title: "Hoodlum",
    minXp: 500,
    unlockSummary: "Granddaddy Purple seeds, Turbo Pill, Geraldine & Benji",
  },
  {
    id: "peddler",
    title: "Peddler",
    minXp: 850,
    unlockSummary: "+10% street credibility & larger bulk orders",
  },
  {
    id: "hustler",
    title: "Hustler",
    minXp: 1300,
    unlockSummary: "High-roller Northtown clientele & jar orders",
  },
  {
    id: "kingpin",
    title: "Kingpin",
    minXp: 2000,
    unlockSummary: "Ruler of Hyland Point — maximum street prestige",
  },
];

export const BASE_STRAINS: readonly BaseStrainDef[] = [
  {
    id: "og-kush",
    name: "OG Kush",
    shortLabel: "OG Kush",
    seedPrice: 30,
    fairPrice: 35,
    baseEffect: "calming",
    unlockRank: "street-rat-1",
    colorHex: "#4ade80",
    nouns: ["Kush", "Dream", "Haze", "Breeze"],
  },
  {
    id: "sour-diesel",
    name: "Sour Diesel",
    shortLabel: "Diesel",
    seedPrice: 35,
    fairPrice: 42,
    baseEffect: "refreshing",
    unlockRank: "street-rat-2",
    colorHex: "#a3e635",
    nouns: ["Diesel", "Fuel", "Octane", "Fizz"],
  },
  {
    id: "green-crack",
    name: "Green Crack",
    shortLabel: "G.Crack",
    seedPrice: 40,
    fairPrice: 50,
    baseEffect: "energizing",
    unlockRank: "street-rat-3",
    colorHex: "#22c55e",
    nouns: ["Bolt", "Spark", "Surge", "Rocket"],
  },
  {
    id: "granddaddy-purple",
    name: "Granddaddy Purple",
    shortLabel: "GDP",
    seedPrice: 45,
    fairPrice: 60,
    baseEffect: "sedating",
    unlockRank: "hoodlum",
    colorHex: "#a855f7",
    nouns: ["Granddaddy", "Velvet", "Nebula", "Plum"],
  },
];

export const INGREDIENTS: readonly IngredientDef[] = [
  {
    id: "cuke",
    name: "Cuke Soda",
    shortLabel: "Cuke",
    price: 2,
    effect: "energizing",
    valueMultiplier: 1.18,
    unlockRank: "street-rat-1",
    colorHex: "#f97316",
    description: "Crisp orange soda. Adds Energizing zoomies.",
    adjectives: ["Fizzy", "Cuked", "Hyper", "Zesty"],
  },
  {
    id: "donut",
    name: "Glazed Donut",
    shortLabel: "Donut",
    price: 3,
    effect: "calorie-dense",
    valueMultiplier: 1.2,
    unlockRank: "street-rat-1",
    colorHex: "#f472b6",
    description: "Extra frosting. Adds Calorie-Dense puffiness.",
    adjectives: ["Glazed", "Chonky", "Puffy", "Frosted"],
  },
  {
    id: "banana",
    name: "Ripe Banana",
    shortLabel: "Banana",
    price: 3,
    effect: "gingeritis",
    valueMultiplier: 1.22,
    unlockRank: "street-rat-1",
    colorHex: "#facc15",
    description: "Potassium-packed. Adds Gingeritis orange hair.",
    adjectives: ["Banana", "Carrot", "Peely", "Sunset"],
  },
  {
    id: "chili",
    name: "Chili Peppers",
    shortLabel: "Chili",
    price: 7,
    effect: "spicy",
    valueMultiplier: 1.32,
    unlockRank: "street-rat-1",
    colorHex: "#ef4444",
    description: "Blistering heat! Adds Spicy flaming-head effect.",
    adjectives: ["Spicy", "Blazing", "Inferno", "Sriracha"],
  },
  {
    id: "energy-drink",
    name: "Mega Energy Drink",
    shortLabel: "Energy",
    price: 6,
    effect: "anti-gravity",
    valueMultiplier: 1.3,
    unlockRank: "street-rat-2",
    colorHex: "#38bdf8",
    description: "Defies physics. Adds Anti-Gravity moon bounces.",
    adjectives: ["Lunar", "Floating", "Cosmic", "Astro"],
  },
  {
    id: "mouth-wash",
    name: "Mint Mouth Wash",
    shortLabel: "M.Wash",
    price: 4,
    effect: "balding",
    valueMultiplier: 1.24,
    unlockRank: "street-rat-2",
    colorHex: "#2dd4bf",
    description: "So fresh it pops your hair off! Adds Balding.",
    adjectives: ["Minty", "Chrome", "Baldy", "Gleaming"],
  },
  {
    id: "battery",
    name: "9V Battery",
    shortLabel: "Battery",
    price: 8,
    effect: "bright-eyed",
    valueMultiplier: 1.36,
    unlockRank: "street-rat-3",
    colorHex: "#60a5fa",
    description: "High voltage. Adds Bright-Eyed flashlight beams.",
    adjectives: ["Laser", "Volt", "Beacon", "Electric"],
  },
  {
    id: "turbo-pill",
    name: "Mega Turbo Pill",
    shortLabel: "Turbo",
    price: 10,
    effect: "glowing",
    valueMultiplier: 1.44,
    unlockRank: "hoodlum",
    colorHex: "#39ff14",
    description: "Radioactive novelty mint. Adds Neon Glowing skin.",
    adjectives: ["Atomic", "Neon", "Turbo", "Reactor"],
  },
];

export const SHOP_ITEMS: readonly ShopItemDef[] = [
  {
    id: "shop-soil-basic",
    name: "Lenny's Soil (×1)",
    category: "hardware",
    price: 10,
    description: "Standard potting soil for 1 grow cycle.",
    unlockRank: "street-rat-1",
    itemKey: "soil:lennys",
    bundleQty: 1,
  },
  {
    id: "shop-soil-long",
    name: "Long-Life Soil (×1)",
    category: "hardware",
    price: 25,
    description: "Premium mix lasting 3 full harvests per pot.",
    unlockRank: "street-rat-1",
    itemKey: "soil:long-life",
    bundleQty: 1,
  },
  {
    id: "shop-baggies",
    name: "Baggies (×5)",
    category: "hardware",
    price: 5,
    description: "Pack 1 bud per baggie at the Packaging Station.",
    unlockRank: "street-rat-1",
    itemKey: "pkg:baggie",
    bundleQty: 5,
  },
  {
    id: "shop-jars",
    name: "Glass Jars (×3)",
    category: "hardware",
    price: 12,
    description: "Pack 5 buds per jar for heavy bulk deals.",
    unlockRank: "street-rat-1",
    itemKey: "pkg:jar",
    bundleQty: 3,
  },
  {
    id: "shop-ing-cuke",
    name: "Cuke Soda (×2)",
    category: "gas-mart",
    price: 4,
    description: "Mixer: Energizing zoomies.",
    unlockRank: "street-rat-1",
    itemKey: "ing:cuke",
    bundleQty: 2,
  },
  {
    id: "shop-ing-donut",
    name: "Glazed Donut (×2)",
    category: "gas-mart",
    price: 6,
    description: "Mixer: Calorie-Dense chubby torso.",
    unlockRank: "street-rat-1",
    itemKey: "ing:donut",
    bundleQty: 2,
  },
  {
    id: "shop-ing-banana",
    name: "Ripe Banana (×2)",
    category: "gas-mart",
    price: 6,
    description: "Mixer: Gingeritis carrot-orange hair.",
    unlockRank: "street-rat-1",
    itemKey: "ing:banana",
    bundleQty: 2,
  },
  {
    id: "shop-ing-chili",
    name: "Chili Peppers (×2)",
    category: "gas-mart",
    price: 14,
    description: "Mixer: Spicy flaming-head mutation!",
    unlockRank: "street-rat-1",
    itemKey: "ing:chili",
    bundleQty: 2,
  },
  {
    id: "shop-ing-energy",
    name: "Mega Energy Drink (×2)",
    category: "gas-mart",
    price: 12,
    description: "Mixer: Anti-Gravity moon bounces.",
    unlockRank: "street-rat-2",
    itemKey: "ing:energy-drink",
    bundleQty: 2,
  },
  {
    id: "shop-ing-mouthwash",
    name: "Mint Mouth Wash (×2)",
    category: "gas-mart",
    price: 8,
    description: "Mixer: Balding shiny chrome dome.",
    unlockRank: "street-rat-2",
    itemKey: "ing:mouth-wash",
    bundleQty: 2,
  },
  {
    id: "shop-ing-battery",
    name: "9V Battery (×2)",
    category: "gas-mart",
    price: 16,
    description: "Mixer: Bright-Eyed flashlight beams.",
    unlockRank: "street-rat-3",
    itemKey: "ing:battery",
    bundleQty: 2,
  },
  {
    id: "shop-ing-turbo",
    name: "Mega Turbo Pill (×2)",
    category: "gas-mart",
    price: 20,
    description: "Mixer: Radioactive neon Glowing skin.",
    unlockRank: "hoodlum",
    itemKey: "ing:turbo-pill",
    bundleQty: 2,
  },
  {
    id: "shop-upgrade-skateboard",
    name: "Street Skateboard",
    category: "upgrade",
    price: 150,
    description: "Cruise Hyland Point fast! Toggle with D-Pad Down / 3.",
    unlockRank: "street-rat-1",
    itemKey: "gear:skateboard",
    bundleQty: 1,
    oneTimeUpgrade: "skateboard",
  },
  {
    id: "shop-upgrade-sweatshop",
    name: "Sweatshop Key",
    category: "upgrade",
    price: 500,
    description: "Unlock the NE Sweatshop: +4 Grow Pots & extra stations!",
    unlockRank: "street-rat-3",
    itemKey: "upgrade:sweatshop",
    bundleQty: 1,
    oneTimeUpgrade: "sweatshop",
  },
];

export const CUSTOMER_ROSTER: readonly CustomerDef[] = [
  {
    id: "trent-sherman",
    name: "Trent Sherman",
    favoriteEffect: "calming",
    unlockRank: "street-rat-1",
    homeSpotId: "spot-motel-courtyard",
    appearance: {
      skinHex: "#f1c29b",
      shirtHex: "#2563eb",
      pantsHex: "#334155",
      hairHex: "#451a03",
      hairStyle: "short",
      heightScale: 1.0,
    },
  },
  {
    id: "jessi-waters",
    name: "Jessi Waters",
    favoriteEffect: "energizing",
    unlockRank: "street-rat-1",
    homeSpotId: "spot-skate-west",
    appearance: {
      skinHex: "#f5cba7",
      shirtHex: "#ec4899",
      pantsHex: "#1e293b",
      hairHex: "#7c2d12",
      hairStyle: "bob",
      heightScale: 0.96,
    },
  },
  {
    id: "kyle-cooley",
    name: "Kyle Cooley",
    favoriteEffect: "spicy",
    unlockRank: "street-rat-1",
    homeSpotId: "spot-taco-front",
    appearance: {
      skinHex: "#e8b68c",
      shirtHex: "#f97316",
      pantsHex: "#475569",
      hairHex: "#1e293b",
      hairStyle: "cap",
      heightScale: 1.03,
    },
  },
  {
    id: "austin-steiner",
    name: "Austin Steiner",
    favoriteEffect: "calorie-dense",
    unlockRank: "street-rat-1",
    homeSpotId: "spot-gas-mart",
    appearance: {
      skinHex: "#f3c7a2",
      shirtHex: "#16a34a",
      pantsHex: "#3f3f46",
      hairHex: "#a16207",
      hairStyle: "spiky",
      heightScale: 0.98,
    },
  },
  {
    id: "kathy-henderson",
    name: "Kathy Henderson",
    favoriteEffect: "anti-gravity",
    unlockRank: "street-rat-2",
    homeSpotId: "spot-atm-plaza",
    appearance: {
      skinHex: "#f4ccb0",
      shirtHex: "#9333ea",
      pantsHex: "#1f2937",
      hairHex: "#eab308",
      hairStyle: "bob",
      heightScale: 0.97,
    },
  },
  {
    id: "peggy-myers",
    name: "Peggy Myers",
    favoriteEffect: "gingeritis",
    unlockRank: "street-rat-2",
    homeSpotId: "spot-skate-east",
    appearance: {
      skinHex: "#d69e72",
      shirtHex: "#0d9488",
      pantsHex: "#27272a",
      hairHex: "#18181b",
      hairStyle: "beanie",
      heightScale: 0.95,
    },
  },
  {
    id: "mick-lubbin",
    name: "Mick Lubbin",
    favoriteEffect: "bright-eyed",
    unlockRank: "street-rat-3",
    homeSpotId: "spot-south-corner",
    appearance: {
      skinHex: "#ebb990",
      shirtHex: "#dc2626",
      pantsHex: "#1e293b",
      hairHex: "#78350f",
      hairStyle: "bald",
      heightScale: 1.05,
    },
  },
  {
    id: "beth-penn",
    name: "Beth Penn",
    favoriteEffect: "balding",
    unlockRank: "street-rat-3",
    homeSpotId: "spot-motel-south",
    appearance: {
      skinHex: "#c68657",
      shirtHex: "#eab308",
      pantsHex: "#334155",
      hairHex: "#0f172a",
      hairStyle: "short",
      heightScale: 0.97,
    },
  },
  {
    id: "geraldine-poon",
    name: "Geraldine Poon",
    favoriteEffect: "glowing",
    unlockRank: "hoodlum",
    homeSpotId: "spot-canal-north",
    appearance: {
      skinHex: "#f2c6a0",
      shirtHex: "#0284c7",
      pantsHex: "#312e81",
      hairHex: "#64748b",
      hairStyle: "beanie",
      heightScale: 0.94,
    },
  },
  {
    id: "benji-coleman",
    name: "Benji Coleman",
    favoriteEffect: "explosive",
    unlockRank: "hoodlum",
    homeSpotId: "spot-sweatshop-lane",
    appearance: {
      skinHex: "#b6794d",
      shirtHex: "#111827",
      pantsHex: "#374151",
      hairHex: "#09090b",
      hairStyle: "cap",
      heightScale: 1.06,
    },
  },
];

function getRankIndex(rankId: RankId): number {
  for (let i = 0; i < RANKS.length; i += 1) {
    if (RANKS[i]?.id === rankId) {
      return i;
    }
  }
  return 0;
}

export function getRankDefByXp(xp: number): RankDef {
  let current = RANKS[0];
  if (!current) {
    throw new Error("RANKS must not be empty");
  }
  const safeXp = Number.isFinite(xp) ? xp : 0;
  for (let i = 0; i < RANKS.length; i += 1) {
    const rank = RANKS[i];
    if (rank && safeXp >= rank.minXp) {
      current = rank;
    }
  }
  return current;
}

export function getNextRankXp(rankId: RankId): number | null {
  const index = getRankIndex(rankId);
  const next = RANKS[index + 1];
  return next ? next.minXp : null;
}

export function isRankUnlocked(currentRank: RankId, requiredRank: RankId): boolean {
  return getRankIndex(currentRank) >= getRankIndex(requiredRank);
}

export function getBaseStrainDef(id: BaseStrainId): BaseStrainDef {
  for (let i = 0; i < BASE_STRAINS.length; i += 1) {
    const strain = BASE_STRAINS[i];
    if (strain?.id === id) {
      return strain;
    }
  }
  const fallback = BASE_STRAINS[0];
  if (!fallback) {
    throw new Error("BASE_STRAINS must not be empty");
  }
  return fallback;
}

export function getIngredientDef(id: IngredientId): IngredientDef {
  for (let i = 0; i < INGREDIENTS.length; i += 1) {
    const ing = INGREDIENTS[i];
    if (ing?.id === id) {
      return ing;
    }
  }
  const fallback = INGREDIENTS[0];
  if (!fallback) {
    throw new Error("INGREDIENTS must not be empty");
  }
  return fallback;
}

export function formatClockMinutes(totalMinutes: number): string {
  const safeMinutes = Number.isFinite(totalMinutes) ? totalMinutes : DAY_START_MINUTE;
  const normalized = ((Math.floor(safeMinutes) % 1440) + 1440) % 1440;
  const hour24 = Math.floor(normalized / 60);
  const minute = normalized % 60;
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const minuteStr = minute < 10 ? `0${String(minute)}` : String(minute);
  return `${String(hour12)}:${minuteStr} ${suffix}`;
}
