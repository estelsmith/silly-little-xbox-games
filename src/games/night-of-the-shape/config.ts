export const GAME_ID = "night-of-the-shape";
export const GAME_TITLE = "Night of the Shape";

export type PlayableCharacterId = "the-shape" | "jason" | "ghost";

export interface PlayableCharacterSpec {
  readonly id: PlayableCharacterId;
  readonly displayName: string;
  readonly weaponName: string;
  readonly tagline: string;
  readonly modelId: "the-shape" | "jason-slasher" | "ghost-slasher";
  readonly fpWeaponModelId: "kitchen-knife" | "camp-machete" | "hunting-knife";
}

export const PLAYABLE_CHARACTERS: readonly PlayableCharacterSpec[] = [
  {
    id: "the-shape",
    displayName: "The Shape",
    weaponName: "Kitchen Knife",
    tagline: "Silent Suburban Stalker",
    modelId: "the-shape",
    fpWeaponModelId: "kitchen-knife",
  },
  {
    id: "jason",
    displayName: "Jason",
    weaponName: "Camp Machete",
    tagline: "Camp Lake Slasher",
    modelId: "jason-slasher",
    fpWeaponModelId: "camp-machete",
  },
  {
    id: "ghost",
    displayName: "Ghost",
    weaponName: "Hunting Knife",
    tagline: "Hooded Night Caller",
    modelId: "ghost-slasher",
    fpWeaponModelId: "hunting-knife",
  },
];

export function getPlayableCharacterIndex(id: PlayableCharacterId): number {
  const idx = PLAYABLE_CHARACTERS.findIndex((spec) => spec.id === id);
  return idx >= 0 ? idx : 0;
}

export function getPlayableCharacterSpec(id: PlayableCharacterId): PlayableCharacterSpec {
  for (const spec of PLAYABLE_CHARACTERS) {
    if (spec.id === id) {
      return spec;
    }
  }
  return {
    id: "the-shape",
    displayName: "The Shape",
    weaponName: "Kitchen Knife",
    tagline: "Silent Suburban Stalker",
    modelId: "the-shape",
    fpWeaponModelId: "kitchen-knife",
  };
}

export const TOWN_HALF_SIZE = 40;
export const STREET_HALF_WIDTH = 4.5;
export const SIDEWALK_OUTER_HALF_WIDTH = 6.8;

export const PLAYER_RADIUS = 0.48;
export const PLAYER_EYE_HEIGHT = 1.68;
export const PLAYER_WALK_SPEED = 4.25;
export const PLAYER_STALK_SPEED = 2.45;
export const PLAYER_LUNGE_SPEED = 7.4;
export const PLAYER_TURN_SPEED = 2.35;
export const PLAYER_PITCH_SPEED = 1.65;
export const PLAYER_MIN_PITCH = -0.58;
export const PLAYER_MAX_PITCH = 0.45;

export const SLASH_RANGE = 2.55;
export const SLASH_HALF_ANGLE_RAD = 0.88; // ~50 degrees each side (100 deg front arc)
export const SLASH_COOLDOWN_SEC = 0.68;
export const SLASH_DURATION_SEC = 0.32;
export const SLASH_HIT_WINDOW_START = 0.06;
export const SLASH_HIT_WINDOW_END = 0.22;
export const SLASH_LUNGE_DURATION_SEC = 0.16;

export const TOWNSPERSON_RADIUS = 0.44;
export const TOWNSPERSON_WALK_SPEED = 1.95;
export const TOWNSPERSON_FLEE_SPEED = 3.85;
export const TOWNSPERSON_INJURED_FLEE_SPEED = 3.45;
export const TOWNSPERSON_MAX_HP = 2;

export const DETECT_VISION_WALK_RANGE = 13.5;
export const DETECT_VISION_STALK_RANGE = 6.8;
export const DETECT_FOV_COS = Math.cos((64 * Math.PI) / 180);
export const DETECT_HEAR_WALK_RANGE = 5.4;
export const DETECT_HEAR_STALK_RANGE = 1.5;
export const DETECT_WITNESS_RANGE = 15.0;
export const SUSPICION_FILL_RATE = 1.15;
export const SUSPICION_DECAY_RATE = 0.42;
export const FLEE_CALM_DURATION_SEC = 9.5;
export const HEARTBEAT_MAX_RANGE = 20.0;

// Evil Within / Stalk Meter (Classic DbD Myers Tiers I -> II -> III)
export const STALK_MAX_RANGE = 18.0;
export const STALK_VIEW_COS = Math.cos((34 * Math.PI) / 180);
export const EVIL_TIER_1_TO_2_CHARGE = 100;
export const EVIL_TIER_2_TO_3_CHARGE = 100;
export const EVIL_TIER_3_DURATION_SEC = 28.0;
export const STALK_FILL_RATE_PER_SEC = 24.0;

export const ENV_KILL_SEDAN_RANGE = 2.55;
export const ENV_KILL_WALL_RANGE = 2.15;
export const FUSE_BOX_INTERACT_RANGE = 2.55;
export const BODY_DISCOVERY_RANGE = 9.5;
export const BODY_DISCOVERY_CLOSE_RANGE = 3.2;
export const WATCH_VISION_MULT = 1.38;
export const WATCH_FOV_COS = Math.cos((42 * Math.PI) / 180);
export const CAUTIOUS_GLANCE_INTERVAL_SEC = 7.5;
export const CAUTIOUS_GLANCE_DURATION_SEC = 1.65;

export type NightId = 1 | 2 | 3;
export type TownspersonArchetype = "stroller" | "watch" | "cautious" | "indoor";

export interface NightPreset {
  readonly id: NightId;
  readonly name: string;
  readonly subtitle: string;
  readonly targetCount: number;
  readonly visionMult: number;
  readonly suspicionMult: number;
  readonly fleeSpeedMult: number;
  readonly parTimeSec: number;
  readonly bloodMoon: boolean;
  /** Archetype overrides by townsperson index for escalating nights */
  readonly archetypeOverrides: Partial<Record<number, TownspersonArchetype>>;
}

export const NIGHT_PRESETS: readonly NightPreset[] = [
  {
    id: 1,
    name: "Night 1",
    subtitle: "Hollowbrook Eve",
    targetCount: 12,
    visionMult: 1.0,
    suspicionMult: 1.0,
    fleeSpeedMult: 1.0,
    parTimeSec: 185,
    bloodMoon: false,
    archetypeOverrides: {},
  },
  {
    id: 2,
    name: "Night 2",
    subtitle: "Curfew Watch",
    targetCount: 12,
    visionMult: 1.15,
    suspicionMult: 1.2,
    fleeSpeedMult: 1.06,
    parTimeSec: 170,
    bloodMoon: false,
    archetypeOverrides: {
      0: "cautious",
      3: "watch",
      6: "watch",
      10: "cautious",
    },
  },
  {
    id: 3,
    name: "Night 3",
    subtitle: "Blood Moon",
    targetCount: 12,
    visionMult: 1.28,
    suspicionMult: 1.38,
    fleeSpeedMult: 1.12,
    parTimeSec: 160,
    bloodMoon: true,
    archetypeOverrides: {
      0: "cautious",
      3: "watch",
      5: "watch",
      6: "watch",
      8: "cautious",
      10: "watch",
    },
  },
];

export function getNightPreset(nightId: NightId): NightPreset {
  for (const preset of NIGHT_PRESETS) {
    if (preset.id === nightId) {
      return preset;
    }
  }
  return {
    id: 1,
    name: "Night 1",
    subtitle: "Hollowbrook Eve",
    targetCount: 12,
    visionMult: 1.0,
    suspicionMult: 1.0,
    fleeSpeedMult: 1.0,
    parTimeSec: 185,
    bloodMoon: false,
    archetypeOverrides: {},
  };
}

export interface FuseBoxSpec {
  readonly id: string;
  readonly houseId: string;
  readonly label: string;
  readonly x: number;
  readonly z: number;
  /** Outward facing yaw of the fuse box mounted on the siding */
  readonly yaw: number;
  /** Point outside the fuse box where a lured resident walks to inspect */
  readonly inspectX: number;
  readonly inspectZ: number;
}

export const TOWN_FUSE_BOXES: readonly FuseBoxSpec[] = [
  {
    id: "fuse-nw-1",
    houseId: "house-nw-1",
    label: "NW House Breaker",
    x: -13.22,
    z: 20.1,
    yaw: Math.PI / 2,
    inspectX: -12.1,
    inspectZ: 20.1,
  },
  {
    id: "fuse-se-1",
    houseId: "house-se-1",
    label: "SE House Breaker",
    x: 14.22,
    z: -16.6,
    yaw: -Math.PI / 2,
    inspectX: 13.1,
    inspectZ: -16.6,
  },
];

export const CAMERA_THIRD_PERSON_DISTANCE = 4.4;
export const CAMERA_THIRD_PERSON_STALK_DISTANCE = 3.35;
export const CAMERA_THIRD_PERSON_HEIGHT = 2.05;
export const CAMERA_THIRD_PERSON_SHOULDER_X = 0.58;

export const PLAYER_SPAWN = {
  x: -2.4,
  z: -29.0,
  yaw: 0.08,
  pitch: -0.06,
} as const;

export type TownspersonModelVariant =
  "townsperson-jacket" | "townsperson-coat" | "townsperson-sweater";

export interface TownspersonSpec {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly variant: TownspersonModelVariant;
  readonly archetype: TownspersonArchetype;
  readonly homeHouseId?: string;
  readonly route: readonly number[];
  readonly startWaypoint: number;
}

export interface WaypointSpec {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly idleSec: number;
  readonly label: string;
}

export interface HousePlacement {
  readonly id: string;
  readonly variant: "suburban-house-a" | "suburban-house-b" | "suburban-house-open";
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly halfX: number;
  readonly halfZ: number;
  readonly enterable?: boolean;
}

export interface PropPlacement {
  readonly id: string;
  readonly modelId:
    | "retro-sedan"
    | "street-lamp"
    | "autumn-tree"
    | "hedge-row"
    | "jack-o-lantern"
    | "park-bench"
    | "wooden-fence";
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale?: number;
  readonly collider?:
    | {
        readonly kind: "box";
        readonly halfX: number;
        readonly halfZ: number;
        readonly blocksSight?: boolean;
      }
    | { readonly kind: "circle"; readonly radius: number; readonly blocksSight?: boolean };
}

export const TOWN_HOUSES: readonly HousePlacement[] = [
  // NW Residential Block (front porches facing Elm Lane / South; house-nw-1 is enterable!)
  {
    id: "house-nw-1",
    variant: "suburban-house-open",
    x: -17.5,
    z: 22.0,
    yaw: Math.PI,
    halfX: 4.2,
    halfZ: 3.2,
    enterable: true,
  },
  {
    id: "house-nw-2",
    variant: "suburban-house-b",
    x: -31.5,
    z: 22.5,
    yaw: Math.PI,
    halfX: 4.3,
    halfZ: 4.2,
  },
  // NE Corner (spooky 2-story facing Main St + craftsman up Elm)
  {
    id: "house-ne-1",
    variant: "suburban-house-a",
    x: 19.5,
    z: 18.5,
    yaw: -Math.PI / 2,
    halfX: 4.2,
    halfZ: 4.5,
  },
  {
    id: "house-ne-2",
    variant: "suburban-house-b",
    x: 27.5,
    z: 32.5,
    yaw: Math.PI,
    halfX: 4.3,
    halfZ: 4.2,
  },
  // SW Corner overlooking mini-park
  {
    id: "house-sw-1",
    variant: "suburban-house-b",
    x: -31.0,
    z: -26.5,
    yaw: Math.PI / 2,
    halfX: 4.2,
    halfZ: 4.3,
  },
  // SE Residential Strip (front porches facing Elm Lane / North; house-se-1 is enterable!)
  {
    id: "house-se-1",
    variant: "suburban-house-open",
    x: 18.5,
    z: -18.5,
    yaw: 0,
    halfX: 4.2,
    halfZ: 3.2,
    enterable: true,
  },
  {
    id: "house-se-2",
    variant: "suburban-house-b",
    x: 32.0,
    z: -23.0,
    yaw: 0,
    halfX: 4.3,
    halfZ: 4.2,
  },
];

export const TOWN_STREETLAMPS: readonly {
  readonly id: string;
  readonly x: number;
  readonly z: number;
}[] = [
  { id: "lamp-nw-corner", x: -7.2, z: 7.2 },
  { id: "lamp-ne-corner", x: 7.2, z: 7.2 },
  { id: "lamp-sw-corner", x: -7.2, z: -7.2 },
  { id: "lamp-se-corner", x: 7.2, z: -7.2 },
  { id: "lamp-north-mid", x: -7.2, z: 24.5 },
  { id: "lamp-south-mid", x: 7.2, z: -23.5 },
  { id: "lamp-west-mid", x: -24.0, z: 7.2 },
  { id: "lamp-east-mid", x: 24.0, z: -7.2 },
  { id: "lamp-park-center", x: -17.5, z: -17.5 },
];

export const TOWN_PROPS: readonly PropPlacement[] = [
  // Streetlamps with slender post colliders
  ...TOWN_STREETLAMPS.map((lamp): PropPlacement => ({
    id: lamp.id,
    modelId: "street-lamp",
    x: lamp.x,
    z: lamp.z,
    yaw: 0,
    collider: { kind: "circle", radius: 0.34, blocksSight: false },
  })),

  // Parked 1970s station wagons along the curb
  {
    id: "car-main-north",
    modelId: "retro-sedan",
    x: -3.2,
    z: 14.5,
    yaw: 0,
    collider: { kind: "box", halfX: 1.02, halfZ: 2.28, blocksSight: true },
  },
  {
    id: "car-main-south",
    modelId: "retro-sedan",
    x: 3.2,
    z: -14.5,
    yaw: Math.PI,
    collider: { kind: "box", halfX: 1.02, halfZ: 2.28, blocksSight: true },
  },
  {
    id: "car-elm-east",
    modelId: "retro-sedan",
    x: 15.5,
    z: 3.2,
    yaw: Math.PI / 2,
    collider: { kind: "box", halfX: 2.28, halfZ: 1.02, blocksSight: true },
  },
  {
    id: "car-elm-west",
    modelId: "retro-sedan",
    x: -16.5,
    z: -3.2,
    yaw: -Math.PI / 2,
    collider: { kind: "box", halfX: 2.28, halfZ: 1.02, blocksSight: true },
  },

  // Classic Halloween privet hedges (block line of sight for stalking!)
  {
    id: "hedge-nw-1",
    modelId: "hedge-row",
    x: -12.5,
    z: 11.2,
    yaw: 0,
    collider: { kind: "box", halfX: 2.0, halfZ: 0.62, blocksSight: true },
  },
  {
    id: "hedge-nw-2",
    modelId: "hedge-row",
    x: -23.0,
    z: 11.2,
    yaw: 0,
    collider: { kind: "box", halfX: 2.0, halfZ: 0.62, blocksSight: true },
  },
  {
    id: "hedge-ne-1",
    modelId: "hedge-row",
    x: 10.6,
    z: 14.0,
    yaw: Math.PI / 2,
    collider: { kind: "box", halfX: 0.62, halfZ: 2.0, blocksSight: true },
  },
  {
    id: "hedge-ne-2",
    modelId: "hedge-row",
    x: 10.6,
    z: 24.0,
    yaw: Math.PI / 2,
    collider: { kind: "box", halfX: 0.62, halfZ: 2.0, blocksSight: true },
  },
  {
    id: "hedge-se-1",
    modelId: "hedge-row",
    x: 13.5,
    z: -10.8,
    yaw: 0,
    collider: { kind: "box", halfX: 2.0, halfZ: 0.62, blocksSight: true },
  },
  {
    id: "hedge-se-2",
    modelId: "hedge-row",
    x: 24.5,
    z: -10.8,
    yaw: 0,
    collider: { kind: "box", halfX: 2.0, halfZ: 0.62, blocksSight: true },
  },
  {
    id: "hedge-park-n",
    modelId: "hedge-row",
    x: -14.5,
    z: -10.2,
    yaw: 0,
    collider: { kind: "box", halfX: 2.0, halfZ: 0.62, blocksSight: true },
  },
  {
    id: "hedge-park-e",
    modelId: "hedge-row",
    x: -10.2,
    z: -21.5,
    yaw: Math.PI / 2,
    collider: { kind: "box", halfX: 0.62, halfZ: 2.0, blocksSight: true },
  },

  // Backyard wooden fences creating alleys and ambushes
  {
    id: "fence-nw-alley",
    modelId: "wooden-fence",
    x: -24.5,
    z: 27.5,
    yaw: Math.PI / 2,
    collider: { kind: "box", halfX: 0.25, halfZ: 1.5, blocksSight: true },
  },
  {
    id: "fence-ne-yard",
    modelId: "wooden-fence",
    x: 16.0,
    z: 29.0,
    yaw: 0,
    collider: { kind: "box", halfX: 1.5, halfZ: 0.25, blocksSight: true },
  },
  {
    id: "fence-se-yard",
    modelId: "wooden-fence",
    x: 25.5,
    z: -26.5,
    yaw: Math.PI / 2,
    collider: { kind: "box", halfX: 0.25, halfZ: 1.5, blocksSight: true },
  },

  // Mini-park benches (SW quadrant)
  {
    id: "bench-park-1",
    modelId: "park-bench",
    x: -17.5,
    z: -14.2,
    yaw: Math.PI,
    collider: { kind: "box", halfX: 0.95, halfZ: 0.42, blocksSight: false },
  },
  {
    id: "bench-park-2",
    modelId: "park-bench",
    x: -21.5,
    z: -18.0,
    yaw: Math.PI / 2,
    collider: { kind: "box", halfX: 0.42, halfZ: 0.95, blocksSight: false },
  },
  {
    id: "bench-park-3",
    modelId: "park-bench",
    x: -17.5,
    z: -22.0,
    yaw: 0,
    collider: { kind: "box", halfX: 0.95, halfZ: 0.42, blocksSight: false },
  },

  // Autumn oak trees across yards & park
  {
    id: "tree-nw-1",
    modelId: "autumn-tree",
    x: -10.2,
    z: 16.0,
    yaw: 0.4,
    scale: 1.05,
    collider: { kind: "circle", radius: 0.58, blocksSight: false },
  },
  {
    id: "tree-nw-2",
    modelId: "autumn-tree",
    x: -25.0,
    z: 14.5,
    yaw: 1.8,
    scale: 0.95,
    collider: { kind: "circle", radius: 0.54, blocksSight: false },
  },
  {
    id: "tree-ne-1",
    modelId: "autumn-tree",
    x: 13.0,
    z: 9.8,
    yaw: 2.3,
    scale: 1.1,
    collider: { kind: "circle", radius: 0.6, blocksSight: false },
  },
  {
    id: "tree-ne-2",
    modelId: "autumn-tree",
    x: 32.5,
    z: 14.5,
    yaw: 0.9,
    scale: 1.0,
    collider: { kind: "circle", radius: 0.55, blocksSight: false },
  },
  {
    id: "tree-sw-1",
    modelId: "autumn-tree",
    x: -25.5,
    z: -11.5,
    yaw: 1.2,
    scale: 1.12,
    collider: { kind: "circle", radius: 0.62, blocksSight: false },
  },
  {
    id: "tree-sw-2",
    modelId: "autumn-tree",
    x: -12.5,
    z: -29.0,
    yaw: 2.9,
    scale: 1.04,
    collider: { kind: "circle", radius: 0.58, blocksSight: false },
  },
  {
    id: "tree-se-1",
    modelId: "autumn-tree",
    x: 11.2,
    z: -28.0,
    yaw: 0.2,
    scale: 1.06,
    collider: { kind: "circle", radius: 0.58, blocksSight: false },
  },
  {
    id: "tree-se-2",
    modelId: "autumn-tree",
    x: 34.0,
    z: -11.5,
    yaw: 1.5,
    scale: 0.96,
    collider: { kind: "circle", radius: 0.54, blocksSight: false },
  },

  // Carved glowing Jack-o'-lanterns on porches & park corners
  { id: "pumpkin-1", modelId: "jack-o-lantern", x: -16.1, z: 16.9, yaw: Math.PI + 0.15 },
  { id: "pumpkin-2", modelId: "jack-o-lantern", x: -18.9, z: 16.9, yaw: Math.PI - 0.2 },
  { id: "pumpkin-3", modelId: "jack-o-lantern", x: -30.2, z: 17.5, yaw: Math.PI + 0.1 },
  { id: "pumpkin-4", modelId: "jack-o-lantern", x: 14.4, z: 17.2, yaw: -Math.PI / 2 - 0.15 },
  { id: "pumpkin-5", modelId: "jack-o-lantern", x: 14.4, z: 19.8, yaw: -Math.PI / 2 + 0.2 },
  { id: "pumpkin-6", modelId: "jack-o-lantern", x: 17.0, z: -13.4, yaw: 0.15 },
  { id: "pumpkin-7", modelId: "jack-o-lantern", x: 20.0, z: -13.4, yaw: -0.2 },
  { id: "pumpkin-8", modelId: "jack-o-lantern", x: -16.2, z: -17.5, yaw: 0.5 },
  { id: "pumpkin-9", modelId: "jack-o-lantern", x: -26.2, z: -25.1, yaw: Math.PI / 2 },
  { id: "pumpkin-10", modelId: "jack-o-lantern", x: 30.8, z: -18.0, yaw: 0.1 },
];

export const TOWN_WAYPOINTS: readonly WaypointSpec[] = [
  // Sidewalk loop around central intersection
  { id: 0, x: -5.6, z: -16.0, idleSec: 2.2, label: "South Main Sidewalk" },
  { id: 1, x: -5.6, z: -5.6, idleSec: 1.6, label: "SW Corner" },
  { id: 2, x: -5.6, z: 5.6, idleSec: 1.6, label: "NW Corner" },
  { id: 3, x: -5.6, z: 21.0, idleSec: 2.8, label: "North Main Sidewalk" },
  { id: 4, x: 5.6, z: 21.0, idleSec: 2.4, label: "NE Main Sidewalk" },
  { id: 5, x: 5.6, z: 5.6, idleSec: 1.5, label: "NE Corner" },
  { id: 6, x: 5.6, z: -5.6, idleSec: 1.6, label: "SE Corner" },
  { id: 7, x: 5.6, z: -22.0, idleSec: 2.6, label: "SE Main Sidewalk" },
  // Elm Lane East & West sidewalks
  { id: 8, x: -19.5, z: 5.6, idleSec: 2.8, label: "West Elm North Walk" },
  { id: 9, x: -32.0, z: 5.6, idleSec: 3.0, label: "Far West Elm" },
  { id: 10, x: -32.0, z: -5.6, idleSec: 2.4, label: "West Elm South Walk" },
  { id: 11, x: -18.0, z: -5.6, idleSec: 2.0, label: "Park North Entry" },
  { id: 12, x: 19.0, z: 5.6, idleSec: 2.6, label: "East Elm North Walk" },
  { id: 13, x: 32.0, z: 5.6, idleSec: 3.0, label: "Far East Elm" },
  { id: 14, x: 32.0, z: -5.6, idleSec: 2.5, label: "East Elm South Walk" },
  { id: 15, x: 18.5, z: -5.6, idleSec: 2.4, label: "SE Yard Walk" },
  // Interior yard & park points of interest
  { id: 16, x: -17.5, z: -15.6, idleSec: 3.8, label: "Park North Bench" },
  { id: 17, x: -20.0, z: -18.5, idleSec: 3.4, label: "Park West Bench" },
  { id: 18, x: -17.5, z: -20.6, idleSec: 3.6, label: "Park South Bench" },
  { id: 19, x: -17.5, z: 14.8, idleSec: 3.5, label: "NW Colonial Porch" },
  { id: 20, x: -31.5, z: 15.2, idleSec: 3.2, label: "NW Craftsman Porch" },
  { id: 21, x: 12.6, z: 18.5, idleSec: 3.5, label: "NE Corner Porch" },
  { id: 22, x: 27.5, z: 25.5, idleSec: 3.0, label: "NE Back Yard" },
  { id: 23, x: 18.5, z: -11.8, idleSec: 3.4, label: "SE Colonial Porch" },
  { id: 24, x: 31.5, z: -15.8, idleSec: 3.2, label: "SE Craftsman Porch" },
  { id: 25, x: -24.5, z: -26.5, idleSec: 3.5, label: "SW Parkside Porch" },
  // Interior & back-door waypoints inside the two enterable houses
  { id: 26, x: -17.5, z: 22.0, idleSec: 3.8, label: "NW Living Room" },
  { id: 27, x: -19.2, z: 21.0, idleSec: 3.2, label: "NW Front Window" },
  { id: 28, x: -17.5, z: 27.2, idleSec: 2.6, label: "NW Back Door Yard" },
  { id: 29, x: 18.5, z: -18.5, idleSec: 3.8, label: "SE Living Room" },
  { id: 30, x: 16.8, z: -17.5, idleSec: 3.2, label: "SE Front Window" },
  { id: 31, x: 18.5, z: -23.6, idleSec: 2.6, label: "SE Back Door Yard" },
];

export const TOWNSPEOPLE_SPECS: readonly TownspersonSpec[] = [
  {
    id: "laurie",
    name: "Clara",
    role: "Evening Stroller",
    variant: "townsperson-sweater",
    archetype: "stroller",
    route: [0, 1, 11, 16, 18, 1, 0],
    startWaypoint: 0,
  },
  {
    id: "tommy",
    name: "Danny",
    role: "NW Resident",
    variant: "townsperson-jacket",
    archetype: "indoor",
    homeHouseId: "house-nw-1",
    route: [19, 26, 27, 26, 28, 26, 19, 8, 19],
    startWaypoint: 26,
  },
  {
    id: "arthur",
    name: "Arthur",
    role: "Flashlight Watch",
    variant: "townsperson-coat",
    archetype: "watch",
    route: [5, 12, 13, 14, 15, 6, 5],
    startWaypoint: 12,
  },
  {
    id: "martha",
    name: "Martha",
    role: "Porch Decorator",
    variant: "townsperson-sweater",
    archetype: "stroller",
    route: [3, 4, 21, 5, 2, 3],
    startWaypoint: 21,
  },
  {
    id: "ricky",
    name: "Ricky",
    role: "SE Resident",
    variant: "townsperson-jacket",
    archetype: "indoor",
    homeHouseId: "house-se-1",
    route: [23, 29, 30, 29, 31, 29, 23, 15, 23],
    startWaypoint: 29,
  },
  {
    id: "helen",
    name: "Helen",
    role: "Park Bench Reader",
    variant: "townsperson-coat",
    archetype: "cautious",
    route: [16, 17, 18, 25, 10, 11, 16],
    startWaypoint: 17,
  },
  {
    id: "bobby",
    name: "Bobby",
    role: "Late Errand",
    variant: "townsperson-jacket",
    archetype: "cautious",
    route: [9, 20, 8, 2, 3, 2, 8, 9],
    startWaypoint: 20,
  },
  {
    id: "walter",
    name: "Walter",
    role: "Flashlight Watch",
    variant: "townsperson-coat",
    archetype: "watch",
    route: [4, 22, 13, 12, 5, 2, 3, 4],
    startWaypoint: 22,
  },
  {
    id: "nadia",
    name: "Nadia",
    role: "Main St Jogger",
    variant: "townsperson-sweater",
    archetype: "stroller",
    route: [7, 6, 5, 4, 3, 2, 1, 0, 7],
    startWaypoint: 7,
  },
  {
    id: "graham",
    name: "Graham",
    role: "Nervous Commuter",
    variant: "townsperson-coat",
    archetype: "cautious",
    route: [14, 24, 15, 6, 7, 6, 15, 14],
    startWaypoint: 24,
  },
  {
    id: "tessa",
    name: "Tessa",
    role: "Elm Lane Stroller",
    variant: "townsperson-sweater",
    archetype: "stroller",
    route: [10, 9, 8, 2, 5, 12, 5, 2, 8, 10],
    startWaypoint: 10,
  },
  {
    id: "owen",
    name: "Owen",
    role: "NW Backyard Guest",
    variant: "townsperson-jacket",
    archetype: "indoor",
    homeHouseId: "house-nw-1",
    route: [28, 26, 19, 8, 9, 20, 8, 19, 26, 28],
    startWaypoint: 28,
  },
];
