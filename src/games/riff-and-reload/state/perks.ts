export type EncorePerkId =
  | "cluster_grenades"
  | "ricochet_rounds"
  | "vampiric_riff"
  | "shockwave_dash"
  | "overclocked_mag"
  | "mega_blast"
  | "amp_surge"
  | "heavy_metal_jacket"
  | "steady_hands";

export interface EncorePerkDefinition {
  readonly id: EncorePerkId;
  readonly title: string;
  readonly subtitle: string;
  readonly accentHex: string;
}

const ENCORE_PERKS_BY_ID: Readonly<Record<EncorePerkId, EncorePerkDefinition>> = {
  cluster_grenades: {
    id: "cluster_grenades",
    title: "CLUSTER BOMBS",
    subtitle: "Grenades split into 3 mini-blasts",
    accentHex: "#f97316",
  },
  ricochet_rounds: {
    id: "ricochet_rounds",
    title: "RICOCHET ROUNDS",
    subtitle: "Bullets bounce off walls & amp pillars",
    accentHex: "#fde047",
  },
  vampiric_riff: {
    id: "vampiric_riff",
    title: "VAMPIRIC RIFF",
    subtitle: "Heal +6 HP every 4 kills",
    accentHex: "#ef4444",
  },
  shockwave_dash: {
    id: "shockwave_dash",
    title: "STAGE-DIVE SLAM",
    subtitle: "Dash damages foes & -25% cooldown",
    accentHex: "#22c55e",
  },
  overclocked_mag: {
    id: "overclocked_mag",
    title: "EXTENDED MAG",
    subtitle: "+35% mag size & wider Perfect Reload",
    accentHex: "#38bdf8",
  },
  mega_blast: {
    id: "mega_blast",
    title: "MEGA PYRO",
    subtitle: "+35% grenade radius & +1 grenade slot",
    accentHex: "#f59e0b",
  },
  amp_surge: {
    id: "amp_surge",
    title: "AMP SURGE",
    subtitle: "+35% Amp Blast charge & huge radius",
    accentHex: "#a855f7",
  },
  heavy_metal_jacket: {
    id: "heavy_metal_jacket",
    title: "METAL JACKET",
    subtitle: "+25 Max HP & heal +35 HP now",
    accentHex: "#10b981",
  },
  steady_hands: {
    id: "steady_hands",
    title: "STEADY HANDS",
    subtitle: "-50% weapon recoil & tighter spread",
    accentHex: "#2dd4bf",
  },
};

export const ENCORE_PERKS: readonly EncorePerkDefinition[] = Object.values(ENCORE_PERKS_BY_ID);

export function getPerkDefinition(id: EncorePerkId): EncorePerkDefinition {
  return ENCORE_PERKS_BY_ID[id];
}

export function rollEncorePerkChoices(
  owned: ReadonlySet<EncorePerkId>,
  count = 3,
  rng: () => number = Math.random,
): EncorePerkDefinition[] {
  const pool = ENCORE_PERKS.filter((p) => !owned.has(p.id));
  const choices: EncorePerkDefinition[] = [];
  while (choices.length < count && pool.length > 0) {
    const idx = Math.floor(rng() * pool.length);
    const picked = pool.splice(idx, 1)[0];
    if (picked) {
      choices.push(picked);
    }
  }
  return choices;
}
