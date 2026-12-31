import { acquireAudioContext, subscribeVisibilityChange } from "../../shared/audio.ts";
import {
  type AudioBufferDecoder,
  type PlaySfxOptions,
  SoundBank,
  type SyncLoopOptions,
} from "../../shared/soundAssets.ts";
import { AUDIO_ASSET_LIST } from "./assets/audio.generated.ts";
import type {
  BiomeId,
  CommandoClassId,
  EnemyKind,
  FootstepGait,
  FootstepSurface,
  FortificationKind,
  MeleeWeaponId,
  SimEvent,
  ThrowableKind,
  VehicleKind,
  WeaponId,
} from "./types.ts";

export type MusicIntensityState = "silent" | "hub" | "explore" | "horde" | "boss";

export interface ChannelVolumes {
  readonly sfx: number;
  readonly music: number;
  readonly voice: number;
}

export interface ContinuousAudioState {
  readonly music: MusicIntensityState;
  readonly engineActive: boolean;
  readonly engineSpeedNorm: number;
  readonly engineInMud: boolean;
  readonly engineRevBoost?: number;
  readonly rainActive?: boolean;
  readonly rainDampened?: boolean;
  readonly lowHpActive?: boolean;
  readonly lowHpIntensity?: number;
  readonly listenerX?: number;
  readonly listenerZ?: number;
  readonly listenerYaw?: number;
  readonly biomeId?: BiomeId;
  readonly firePoolActive?: boolean;
  readonly generatorActive?: boolean;
  readonly vehicleKind?: VehicleKind;
}

export interface AudioListenerPosition {
  readonly x: number;
  readonly z: number;
  readonly yaw?: number;
}

export interface SludgeSquadAudioOptions {
  readonly loader?: AudioBufferDecoder;
}

/**
 * Output ceiling. Levels of individual sounds are NOT set here: each clip is mastered to its place in
 * the level plan (`targetMomentaryLufs` / `targetLufs` in audio.json, table in the README), so every
 * gain in this file is a change for context (distance, gait, kind) and 1 means "as planned".
 */
/** Trim ahead of the limiter; sets how loud a full fight is without touching the balance. */
const MASTER_GAIN = 0.85;
const OUTPUT_LIMITER = { ceilingDb: -1.5, thresholdDb: -3.5, releaseSec: 0.12 } as const;
const THUNDER_MIN_GAP_MS = 14000;
const THUNDER_GAP_RANGE_MS = 24000;
const FLAMER_HOLD_MS = 190;
const RADIO_SQUELCH_OUT_DELAY_MS = 1800;
const ZOMBIE_VOCAL_COOLDOWN_SEC = 0.9;
/** The swing leads and the impact lands on the arc, not on the button press. */
const MELEE_IMPACT_DELAY_SEC = 0.09;
const SHELL_DROP_DELAY_SEC = 0.42;
/** A throttle blip with no road speed (winching out of mud) starts with one rev. */
const REV_BOOST_START = 0.4;
/** With the darker tone below, keeps the squad well behind the player's own weapon at arm's length. */
const SQUAD_FIRE_GAIN = 0.56;
/** Even a squadmate beside you sounds like someone else's gun: the crack belongs to the player's. */
const SQUAD_FIRE_LOWPASS_HZ = 5200;
const OPEN_LOWPASS_HZ = 18000;
const MIN_AUDIBLE_GAIN = 0.02;
const LAYER_GAIN_EPSILON = 0.002;
const LAYER_RATE_EPSILON = 0.002;
const LAYER_LOWPASS_EPSILON = 2;

/**
 * One row per one-shot sound. `clip` is a clip id, or a group of shuffled takes when `takes` is set.
 * `nearM`/`farM` make it positional: full level up to `nearM`, silent (not played) past `farM`.
 */
interface SfxSpec {
  readonly clip: string;
  readonly takes?: true;
  readonly rateJitter?: number;
  readonly gainJitterDb?: number;
  readonly reverb?: number;
  readonly duck?: number;
  readonly cooldownSec?: number;
  readonly voices: number;
  readonly nearM?: number;
  readonly farM?: number;
  /** Tone ceiling at any distance. */
  readonly lowpassHz?: number;
}

const GUN_VARIATION = { takes: true, rateJitter: 0.04, gainJitterDb: 1.5 } as const;
const FOLEY_VARIATION = { rateJitter: 0.05, gainJitterDb: 1.5 } as const;
const STEP_VARIATION = {
  takes: true,
  rateJitter: 0.07,
  gainJitterDb: 2,
  cooldownSec: 0.12,
  voices: 3,
} as const;
/** Voices of ordinary enemies: a wall of them at 40 m must not sit on top of the one behind you. */
const CREATURE_RANGE = { nearM: 6, farM: 45 } as const;
/** Lethal tells carry further because the player has to react to them. */
const TELL_RANGE = { nearM: 9, farM: 60 } as const;
const BOSS_RANGE = { nearM: 14, farM: 130 } as const;
const BLAST_RANGE = { nearM: 14, farM: 150 } as const;
const PROP_RANGE = { nearM: 5, farM: 50 } as const;

const SFX = {
  ar: { clip: "ar-shot", ...GUN_VARIATION, reverb: 0.08, voices: 5 },
  smg: { clip: "smg-shot", ...GUN_VARIATION, reverb: 0.07, voices: 6 },
  shotgun: { clip: "shotgun-shot", ...GUN_VARIATION, reverb: 0.16, duck: 0.22, voices: 3 },
  revolver: { clip: "revolver-shot", ...GUN_VARIATION, reverb: 0.16, duck: 0.14, voices: 3 },
  sniper: { clip: "sniper-shot", ...GUN_VARIATION, reverb: 0.24, duck: 0.25, voices: 2 },
  thumper: { clip: "gl-thump", ...GUN_VARIATION, reverb: 0.16, duck: 0.16, voices: 2 },
  hmg: { clip: "turret-hmg-shot", ...GUN_VARIATION, reverb: 0.08, voices: 6, nearM: 10, farM: 110 },
  drone: { clip: "drone-shot", ...GUN_VARIATION, reverb: 0.08, cooldownSec: 0.08, voices: 2 },
  squadRifle: squadGun("squad-rifle"),
  squadSmg: squadGun("squad-smg"),
  squadShotgun: squadGun("squad-shotgun"),

  shotgunPump: { clip: "shotgun-pump", takes: true, ...FOLEY_VARIATION, voices: 2 },
  sniperBolt: { clip: "sniper-bolt", takes: true, ...FOLEY_VARIATION, voices: 2 },
  arMagOut: { clip: "reload-mag-out", ...FOLEY_VARIATION, voices: 2 },
  arMagIn: { clip: "ar-reload-mag-in", ...FOLEY_VARIATION, voices: 2 },
  arBolt: { clip: "reload-bolt-rack", ...FOLEY_VARIATION, voices: 2 },
  smgMagOut: { clip: "smg-mag-out", ...FOLEY_VARIATION, voices: 2 },
  smgMagIn: { clip: "smg-mag-in", ...FOLEY_VARIATION, voices: 2 },
  smgBolt: { clip: "smg-bolt", ...FOLEY_VARIATION, voices: 2 },
  sniperMagOut: { clip: "sniper-mag-out", ...FOLEY_VARIATION, voices: 2 },
  sniperMagIn: { clip: "sniper-mag-in", ...FOLEY_VARIATION, voices: 2 },
  revolverOpen: { clip: "revolver-open", ...FOLEY_VARIATION, voices: 2 },
  revolverLoad: { clip: "revolver-load", ...FOLEY_VARIATION, voices: 2 },
  revolverClose: { clip: "revolver-close", ...FOLEY_VARIATION, voices: 2 },
  thumperOpen: { clip: "thumper-open", ...FOLEY_VARIATION, voices: 2 },
  thumperLoad: { clip: "thumper-load", ...FOLEY_VARIATION, voices: 2 },
  thumperClose: { clip: "thumper-close", ...FOLEY_VARIATION, voices: 2 },
  shellInsert: { clip: "reload-shell-insert", takes: true, ...FOLEY_VARIATION, voices: 2 },
  tankHiss: { clip: "reload-tank-hiss", rateJitter: 0.03, voices: 2 },
  dryFire: { clip: "weapon-dry-fire", ...FOLEY_VARIATION, cooldownSec: 0.12, voices: 2 },
  weaponSwap: { clip: "weapon-swap", ...FOLEY_VARIATION, voices: 1 },
  casing: { clip: "casing-drop", takes: true, ...FOLEY_VARIATION, cooldownSec: 0.2, voices: 2 },
  shell: { clip: "shell-drop", takes: true, ...FOLEY_VARIATION, voices: 2 },

  meleeSwing: { clip: "melee-swing", takes: true, ...FOLEY_VARIATION, voices: 2 },
  bladeSlice: { clip: "melee-blade-slice", ...FOLEY_VARIATION, reverb: 0.08, voices: 2 },
  meleeHit: { clip: "melee-hit", takes: true, ...FOLEY_VARIATION, reverb: 0.1, voices: 2 },
  hitBody: { clip: "hit-body", takes: true, ...FOLEY_VARIATION, cooldownSec: 0.06, voices: 3 },
  hitCrit: { clip: "hit-crit", takes: true, ...FOLEY_VARIATION, cooldownSec: 0.06, voices: 2 },
  roadkill: { clip: "roadkill-crunch", rateJitter: 0.08, reverb: 0.12, duck: 0.12, voices: 2 },
  rangeTarget: { clip: "range-target-steel", reverb: 0.22, voices: 4 },

  stepConcrete: { clip: "footstep-concrete", ...STEP_VARIATION },
  stepDirt: { clip: "footstep-dirt", ...STEP_VARIATION },
  stepGrass: { clip: "footstep-grass", ...STEP_VARIATION },
  stepMud: { clip: "footstep-mud", ...STEP_VARIATION },
  stepWood: { clip: "footstep-wood", ...STEP_VARIATION },
  stepMetal: { clip: "footstep-metal", ...STEP_VARIATION },
  land: { clip: "player-land", takes: true, ...FOLEY_VARIATION, voices: 1 },
  jump: { clip: "player-jump", ...FOLEY_VARIATION, voices: 1 },
  dodge: { clip: "player-dodge", ...FOLEY_VARIATION, voices: 1 },
  throwArm: { clip: "grenade-throw", ...FOLEY_VARIATION, voices: 2 },

  growl: { clip: "zombie-growl", ...creature(0.09), voices: 2 },
  shriek: { clip: "sprinter-shriek", ...creature(0.08), voices: 2 },
  gurgle: { clip: "spitter-gurgle", ...creature(0.08), takes: undefined, voices: 2 },
  death: { clip: "zombie-death", ...creature(0.1), cooldownSec: 0.16, voices: 3 },
  emerge: {
    clip: "sludge-emerge",
    ...creature(0.08),
    takes: undefined,
    cooldownSec: 0.35,
    voices: 2,
  },
  nukerTell: { clip: "nuker-fuse-shriek", ...tell(0.14), voices: 2 },
  stalker: { clip: "stalker-screech", ...tell(0.16), voices: 2 },
  skunk: { clip: "skunk-hiss", ...tell(0.12), voices: 2 },
  snare: { clip: "snare-vine-snap", ...tell(0.14), voices: 2 },
  goon: { clip: "goon-roar", ...tell(0.2), voices: 2 },
  hordeRoar: {
    clip: "horde-swarm-roar",
    takes: true,
    rateJitter: 0.14,
    gainJitterDb: 2,
    reverb: 0.24,
    duck: 0.16,
    cooldownSec: 11,
    voices: 1,
    nearM: 10,
    farM: 70,
  },
  bossRoar: {
    clip: "boss-roar",
    rateJitter: 0.05,
    reverb: 0.28,
    duck: 0.28,
    voices: 2,
    ...BOSS_RANGE,
  },
  bossSlam: {
    clip: "boss-slam",
    rateJitter: 0.04,
    reverb: 0.26,
    duck: 0.3,
    voices: 2,
    ...BOSS_RANGE,
  },
  artillery: {
    clip: "artillery-launch",
    rateJitter: 0.05,
    reverb: 0.24,
    duck: 0.22,
    voices: 2,
    ...BOSS_RANGE,
  },

  blast: { clip: "grenade-explosion", ...blast(0.24) },
  heavyBlast: { clip: "explosion-heavy", ...blast(0.26) },
  molotov: {
    clip: "molotov-shatter",
    rateJitter: 0.05,
    reverb: 0.18,
    duck: 0.14,
    cooldownSec: 0.12,
    voices: 2,
    nearM: 8,
    farM: 70,
  },
  emp: { clip: "emp-blast", reverb: 0.2, duck: 0.28, voices: 1 },
  shockZap: {
    clip: "shock-coil-zap",
    rateJitter: 0.06,
    reverb: 0.1,
    cooldownSec: 0.12,
    voices: 2,
    ...PROP_RANGE,
  },
  grenadeBounce: {
    clip: "grenade-pin-bounce",
    rateJitter: 0.06,
    reverb: 0.1,
    voices: 2,
    ...PROP_RANGE,
  },

  winch: { clip: "winch-ratchet", rateJitter: 0.03, cooldownSec: 0.5, voices: 2 },
  winchSnap: { clip: "winch-cable-snap", rateJitter: 0.03, reverb: 0.18, duck: 0.14, voices: 1 },
  ignition: { clip: "vehicle-ignition", rateJitter: 0.03, reverb: 0.1, voices: 1 },
  shutoff: { clip: "vehicle-shutoff", rateJitter: 0.03, reverb: 0.08, voices: 1 },
  rev: { clip: "maverick-rev", rateJitter: 0.03, reverb: 0.12, cooldownSec: 3, voices: 1 },
  horn: { clip: "vehicle-horn", rateJitter: 0.02, reverb: 0.18, voices: 1 },
  hullHit: {
    clip: "vehicle-hull-hit",
    rateJitter: 0.08,
    gainJitterDb: 2,
    reverb: 0.1,
    cooldownSec: 0.14,
    voices: 2,
    ...PROP_RANGE,
  },
  mudSplash: {
    clip: "mud-splash",
    rateJitter: 0.08,
    reverb: 0.06,
    cooldownSec: 0.24,
    voices: 2,
    ...PROP_RANGE,
  },
  healPulse: {
    clip: "ambulance-heal-pulse",
    rateJitter: 0.02,
    reverb: 0.16,
    voices: 2,
    ...PROP_RANGE,
  },
  chopper: { clip: "extraction-chopper", reverb: 0.16, duck: 0.12, voices: 1 },
  refuel: { clip: "reload-tank-hiss", rateJitter: 0.03, voices: 1 },

  thunder: {
    clip: "thunder-clap",
    takes: true,
    rateJitter: 0.1,
    gainJitterDb: 2,
    reverb: 0.16,
    voices: 1,
  },
  farThunder: { clip: "thunder-distant", rateJitter: 0.14, gainJitterDb: 3, voices: 1 },
  churchBell: { clip: "church-bell", reverb: 0.3, duck: 0.2, voices: 1 },
  alarm: { clip: "perimeter-alarm", reverb: 0.24, duck: 0.2, cooldownSec: 1, voices: 1 },

  fireball: { clip: "skill-fireball", rateJitter: 0.04, reverb: 0.16, voices: 2 },
  droneDeploy: { clip: "skill-drone", rateJitter: 0.03, reverb: 0.12, voices: 2 },
  healDome: { clip: "skill-heal-dome", rateJitter: 0.03, reverb: 0.16, voices: 2 },
  barricade: { clip: "skill-barricade", rateJitter: 0.03, reverb: 0.16, voices: 2 },
  fortify: { clip: "fortification-build", rateJitter: 0.03, reverb: 0.14, voices: 2 },
  crate: { clip: "pickup-crate", rateJitter: 0.05, voices: 2 },
  hurt: {
    clip: "player-hurt",
    rateJitter: 0.07,
    gainJitterDb: 1.5,
    duck: 0.16,
    cooldownSec: 0.12,
    voices: 2,
  },
  revive: { clip: "player-revive", rateJitter: 0.02, reverb: 0.16, duck: 0.14, voices: 1 },
  medkit: { clip: "medkit-use", rateJitter: 0.03, reverb: 0.08, voices: 1 },
  ping: { clip: "ping-chime", rateJitter: 0.02, voices: 2 },
  radioIn: { clip: "radio-squelch-in", rateJitter: 0.03, voices: 2 },
  radioAlert: { clip: "radio-callout-alert", rateJitter: 0.02, voices: 2 },
  radioOut: { clip: "radio-squelch-out", rateJitter: 0.03, voices: 2 },

  uiFocus: { clip: "ui-focus", rateJitter: 0.03, voices: 2 },
  uiConfirm: { clip: "ui-confirm", rateJitter: 0.02, voices: 2 },
  uiBack: { clip: "ui-back", rateJitter: 0.02, voices: 2 },
  uiTerminal: { clip: "ui-terminal-open", reverb: 0.1, voices: 1 },
  stingerHorror: { clip: "stinger-horror-alert", reverb: 0.2, duck: 0.3, voices: 1 },
  stingerVictory: { clip: "stinger-victory", reverb: 0.16, voices: 1 },
  stingerDefeat: { clip: "stinger-defeat", reverb: 0.2, voices: 1 },
} as const satisfies Record<string, SfxSpec>;

type SfxName = keyof typeof SFX;

function squadGun(clip: string) {
  // One voice cap per gun type keeps four firing squadmates from burying the player's own gun.
  return {
    clip,
    ...GUN_VARIATION,
    reverb: 0.14,
    cooldownSec: 0.07,
    voices: 2,
    nearM: 3,
    farM: 80,
    lowpassHz: SQUAD_FIRE_LOWPASS_HZ,
  };
}

function creature(rateJitter: number) {
  return { takes: true, rateJitter, gainJitterDb: 2, reverb: 0.08, ...CREATURE_RANGE } as const;
}

function tell(duck: number) {
  return { rateJitter: 0.05, reverb: 0.16, duck, cooldownSec: 0.3, ...TELL_RANGE } as const;
}

function blast(reverb: number) {
  return {
    takes: true,
    rateJitter: 0.07,
    gainJitterDb: 1,
    reverb,
    duck: 0.26,
    voices: 3,
    ...BLAST_RANGE,
  } as const;
}

interface ReloadFoley {
  readonly "mag-out": SfxName;
  readonly "mag-in": SfxName;
  readonly "bolt-rack": SfxName;
}

const AR_RELOAD: ReloadFoley = {
  "mag-out": "arMagOut",
  "mag-in": "arMagIn",
  "bolt-rack": "arBolt",
};
const RELOAD_FOLEY: Readonly<Record<WeaponId, ReloadFoley>> = {
  "assault-rifle": AR_RELOAD,
  "holo-shotgun": AR_RELOAD,
  flamethrower: AR_RELOAD,
  "keris-smg": { "mag-out": "smgMagOut", "mag-in": "smgMagIn", "bolt-rack": "smgBolt" },
  "mk110-sniper": { "mag-out": "sniperMagOut", "mag-in": "sniperMagIn", "bolt-rack": "sniperBolt" },
  "casull-revolver": {
    "mag-out": "revolverOpen",
    "mag-in": "revolverLoad",
    "bolt-rack": "revolverClose",
  },
  "thumper-gl": { "mag-out": "thumperOpen", "mag-in": "thumperLoad", "bolt-rack": "thumperClose" },
};

const GUN_SFX: Readonly<Record<Exclude<WeaponId, "flamethrower">, SfxName>> = {
  "assault-rifle": "ar",
  "holo-shotgun": "shotgun",
  "keris-smg": "smg",
  "mk110-sniper": "sniper",
  "casull-revolver": "revolver",
  "thumper-gl": "thumper",
};

const SQUAD_GUN_SFX: Readonly<Record<CommandoClassId, SfxName>> = {
  strike: "squadRifle",
  operator: "squadSmg",
  medic: "squadSmg",
  defender: "squadShotgun",
};

const STEP_SFX: Readonly<Record<FootstepSurface, SfxName>> = {
  concrete: "stepConcrete",
  dirt: "stepDirt",
  grass: "stepGrass",
  mud: "stepMud",
  wood: "stepWood",
  metal: "stepMetal",
};

const STEP_GAIN_BY_GAIT: Readonly<Record<FootstepGait, number>> = {
  sprint: 1.3,
  walk: 0.95,
  crouch: 0.5,
};
const STEP_RATE_BY_GAIT: Readonly<Record<FootstepGait, number>> = {
  sprint: 1.06,
  walk: 1,
  crouch: 0.94,
};

const SKILL_SFX: Readonly<Record<CommandoClassId, SfxName>> = {
  strike: "fireball",
  operator: "droneDeploy",
  medic: "healDome",
  defender: "barricade",
};

/** Spent brass only rings on something hard; on dirt, grass and mud it is silent. */
function isHardSurface(surface: FootstepSurface): boolean {
  return surface === "concrete" || surface === "metal" || surface === "wood";
}

const AMBIENCE_OFF_OPTS: SyncLoopOptions = {
  active: false,
  gain: 0,
  fadeSec: 0.45,
  bus: "ambience",
};
const HEARTBEAT_OFF_OPTS: SyncLoopOptions = { active: false, gain: 0, fadeSec: 0.2 };
const FIRE_POOL_ON_OPTS: SyncLoopOptions = {
  active: true,
  gain: 1,
  lowpassHz: 6500,
  fadeSec: 0.28,
  bus: "ambience",
};
const GENERATOR_ON_OPTS: SyncLoopOptions = {
  active: true,
  gain: 1,
  lowpassHz: 5000,
  fadeSec: 0.32,
  bus: "ambience",
};
const AMBIENT_OPEN_OPTS: SyncLoopOptions = {
  active: true,
  gain: 1,
  lowpassHz: 9500,
  fadeSec: 0.42,
  bus: "ambience",
};
/** Under a roof or inside a cab. */
const AMBIENT_DAMPENED_OPTS: SyncLoopOptions = {
  active: true,
  gain: 0.7,
  lowpassHz: 1500,
  fadeSec: 0.42,
  bus: "ambience",
};
const FLAMER_ON_OPTS: SyncLoopOptions = {
  active: true,
  gain: 1,
  playbackRate: 1.0,
  lowpassHz: 9000,
  fadeSec: 0.05,
};
const FLAMER_OFF_RELEASE_OPTS: SyncLoopOptions = { active: false, gain: 0, fadeSec: 0.14 };

type AmbientBedClipId = "rain-ambience" | "ambience-daylight-wind" | "ambience-church-dusk";

const AMBIENT_CLIP_BY_BIOME: Readonly<Record<BiomeId, AmbientBedClipId>> = {
  "sludge-valley": "rain-ambience",
  "church-damned": "ambience-daylight-wind",
  "neon-motel": "ambience-church-dusk",
};

const VEHICLE_ENGINE_PITCH_MULT: Readonly<Record<VehicleKind, number>> = {
  maverick: 1.0,
  thunder: 0.93,
  ambulance: 1.07,
};

const MUSIC_CLIP_BY_STATE: Readonly<Record<Exclude<MusicIntensityState, "silent">, string>> = {
  hub: "music-hub",
  explore: "music-explore",
  horde: "music-horde",
  boss: "music-boss",
};

/**
 * Compact Outpost Hub + first-shot audio boot gate decoded ahead of the remaining combat bank so
 * the loading screen clears quickly while remaining weapon takes & ambience finish in background.
 */
const HUB_BOOT_CLIP_IDS = [
  "ui-focus",
  "ui-confirm",
  "ui-back",
  "ui-terminal-open",
  "music-hub",
  "rain-ambience",
  "ar-shot-1",
  "ar-shot-2",
  "shotgun-shot-1",
  "shotgun-pump-1",
  "range-target-steel",
  "footstep-dirt-1",
  "footstep-concrete-1",
  "reload-mag-out",
  "ar-reload-mag-in",
  "reload-bolt-rack",
  "weapon-swap",
  "melee-swing-1",
  "melee-hit-1",
  "hit-body-1",
  "hit-crit-1",
] as const;

const AVAILABLE_AUDIO_ID_SET: ReadonlySet<string> = new Set(
  AUDIO_ASSET_LIST.map((asset) => asset.id),
);

export const HUB_BOOT_AUDIO_IDS: readonly string[] = HUB_BOOT_CLIP_IDS.filter((id) =>
  AVAILABLE_AUDIO_ID_SET.has(id),
);

/** Decode order. Hub boot clips decode first, followed by combat takes before scenery/vehicles. */
const COMBAT_CLIP_PREFIXES: readonly string[] = [
  "ui-",
  "music-hub",
  "ar-",
  "shotgun-",
  "smg-",
  "revolver-",
  "hit-",
  "footstep-",
  "reload-",
  "melee-",
  "weapon-",
  "squad-",
  "zombie-",
  "grenade-",
  "sniper-",
  "thumper-",
  "gl-",
  "turret-",
  "drone-",
  "flamethrower-",
  "player-",
  "explosion-",
  "music-explore",
  "music-horde",
  "rain-",
  "ambience-",
];

export const PRIORITY_AUDIO_IDS: readonly string[] = (() => {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const id of HUB_BOOT_AUDIO_IDS) {
    if (!seen.has(id)) {
      seen.add(id);
      ordered.push(id);
    }
  }
  for (const prefix of COMBAT_CLIP_PREFIXES) {
    for (const asset of AUDIO_ASSET_LIST) {
      if (asset.id.startsWith(prefix) && !seen.has(asset.id)) {
        seen.add(asset.id);
        ordered.push(asset.id);
      }
    }
  }
  return ordered;
})();

const FORTIFICATION_RATE_BY_KIND: Readonly<Record<FortificationKind, number>> = {
  "barbed-wire": 1.08,
  "shock-coil": 1.0,
  "auto-turret": 0.92,
  "floodlight-generator": 1.14,
  "saw-trap": 0.96,
  mortar: 0.86,
};

const THROW_RATE_BY_KIND: Readonly<Record<ThrowableKind, number>> = {
  frag: 1,
  molotov: 0.9,
  "bait-grenade": 1.08,
};

/**
 * Pure 3-gear V8 transmission pitch helper.
 * Produces authentic upshift RPM dips at Gear 1->2 (0.36) and Gear 2->3 (0.72)
 * while staying deterministic on steady frames so zero redundant AudioParam ramps occur.
 */
export function computeVehicleTransmission(
  speedNorm: number,
  inMud: boolean,
  revBoost = 0,
  vehicleKind: VehicleKind = "maverick",
): { readonly gear: 1 | 2 | 3; readonly playbackRate: number } {
  const safeSpeed = clamp(speedNorm, 0, 1);
  const safeRev = clamp(revBoost, 0, 1);
  const effectiveThrottle = Math.max(safeSpeed, safeRev);
  const kindMult = VEHICLE_ENGINE_PITCH_MULT[vehicleKind];

  if (inMud) {
    // Low-range mud lugging stays in 1st gear with labored torque curve
    const rate = (0.72 + effectiveThrottle * 0.44) * kindMult;
    return { gear: 1, playbackRate: clamp(rate, 0.55, 1.8) };
  }

  let gear: 1 | 2 | 3;
  let baseRate: number;
  if (effectiveThrottle < 0.36) {
    gear = 1;
    const t = effectiveThrottle / 0.36;
    baseRate = 0.78 + t * 0.38; // 0.78 -> 1.16
  } else if (effectiveThrottle < 0.72) {
    gear = 2;
    const t = (effectiveThrottle - 0.36) / 0.36;
    baseRate = 0.94 + t * 0.34; // shift dip 1.16 -> 0.94, climbs to 1.28
  } else {
    gear = 3;
    const t = (effectiveThrottle - 0.72) / 0.28;
    baseRate = 1.08 + t * 0.36; // shift dip 1.28 -> 1.08, climbs to 1.44
  }

  return { gear, playbackRate: clamp(baseRate * kindMult, 0.55, 1.85) };
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(max, value));
}

/**
 * Pure 3D stereo panning helper.
 * Forward = (sin(yaw), cos(yaw)); Right (+strafe) = (cos(yaw), -sin(yaw)).
 * Returns clamped stereo pan in [-0.85, +0.85] (0 when source is within 0.5m or non-finite).
 */
export function computeStereoPan(
  listenerX: number,
  listenerZ: number,
  listenerYaw: number,
  srcX: number,
  srcZ: number,
): number {
  if (
    !Number.isFinite(listenerX) ||
    !Number.isFinite(listenerZ) ||
    !Number.isFinite(listenerYaw) ||
    !Number.isFinite(srcX) ||
    !Number.isFinite(srcZ)
  ) {
    return 0;
  }
  const dx = srcX - listenerX;
  const dz = srcZ - listenerZ;
  const dist = Math.hypot(dx, dz);
  if (dist < 0.5) {
    return 0;
  }
  const rightX = Math.cos(listenerYaw);
  const rightZ = -Math.sin(listenerYaw);
  const dot = (dx * rightX + dz * rightZ) / dist;
  return clamp(dot * 0.85, -0.85, 0.85);
}

/**
 * Level, low-pass and extra reverb for a source `distanceM` away. Past `nearM` the level falls with
 * distance and the last quarter of the range fades to nothing, so culling at `farM` is never a pop.
 */
export function computeDistanceMix(
  distanceM: number,
  nearM: number,
  farM: number,
): { readonly gain: number; readonly lowpassHz: number; readonly reverb: number } {
  if (!Number.isFinite(distanceM) || distanceM <= nearM) {
    return { gain: 1, lowpassHz: OPEN_LOWPASS_HZ, reverb: 0 };
  }
  if (distanceM >= farM) {
    return { gain: 0, lowpassHz: OPEN_LOWPASS_HZ, reverb: 0 };
  }
  const pastNear = distanceM - nearM;
  const edgeFade = Math.min(1, (farM - distanceM) / (farM * 0.25));
  return {
    gain: (nearM / distanceM) ** 0.85 * edgeFade,
    lowpassHz: Math.max(1100, OPEN_LOWPASS_HZ * 2 ** (-pastNear / 13)),
    reverb: 0.3 * (pastNear / (farM - nearM)),
  };
}

/** One continuous loop whose parameters are only sent when they really change. */
class LoopLayer {
  private active = false;
  private gain = Number.NaN;
  private rate = Number.NaN;
  private lowpassHz = Number.NaN;
  private readonly options = { active: true, gain: 0, playbackRate: 1, lowpassHz: 0, fadeSec: 0.1 };

  private readonly bank: SoundBank;
  private readonly clipId: string;

  constructor(bank: SoundBank, clipId: string) {
    this.bank = bank;
    this.clipId = clipId;
  }

  sync(gain: number, rate: number, lowpassHz: number, fadeInSec: number): void {
    if (
      this.active &&
      Math.abs(gain - this.gain) < LAYER_GAIN_EPSILON &&
      Math.abs(rate - this.rate) < LAYER_RATE_EPSILON &&
      Math.abs(lowpassHz - this.lowpassHz) < LAYER_LOWPASS_EPSILON
    ) {
      return;
    }
    const options = this.options;
    options.active = true;
    options.gain = gain;
    options.playbackRate = rate;
    options.lowpassHz = lowpassHz;
    options.fadeSec = this.active ? 0.1 : fadeInSec;
    if (this.bank.syncLoop(this.clipId, options)) {
      this.active = true;
      this.gain = gain;
      this.rate = rate;
      this.lowpassHz = lowpassHz;
    }
  }

  stop(fadeSec: number): void {
    if (!this.active) {
      return;
    }
    this.active = false;
    this.options.active = false;
    this.options.gain = 0;
    this.options.fadeSec = fadeSec;
    this.bank.syncLoop(this.clipId, this.options);
  }
}

/**
 * Sludge Squad sound: a `SoundBank` of mastered clips behind one table of one-shots (`SFX`) plus the
 * continuous layers (score, weather, engine, fire, generator, heartbeat). Everything is a sample; a
 * clip that has not decoded yet is silent rather than replaced by a synthetic beep.
 */
export class SludgeSquadAudio {
  private ctx: AudioContext | null = null;
  private ownedContext = false;

  private readonly soundBank: SoundBank;
  private readonly getSharedContext: (() => AudioContext | null) | undefined;
  private readonly unsubscribeVisibility: () => void;

  private preloadStarted = false;
  private preloadSettled = false;
  private resumePending = false;
  private pageHidden = typeof document !== "undefined" ? document.hidden : false;
  private muted = false;
  private disposed = false;

  private sfxVolume = 1;
  private musicVolume = 1;
  private voiceVolume = 1;

  private targetMusicState: MusicIntensityState = "silent";
  private jukeboxOverride: MusicIntensityState | null = null;
  private appliedMusicState: MusicIntensityState = "silent";

  private activeBiomeId: BiomeId = "sludge-valley";
  private rainWanted = false;
  private rainDampened = false;
  private rainExplicitlyControlled = false;
  private rainLoopAppliedActive = false;
  private rainLoopAppliedDampened = false;
  private appliedAmbientClipId: AmbientBedClipId | null = null;
  private thunderTimer: ReturnType<typeof setTimeout> | null = null;

  private firePoolWanted = false;
  private firePoolLoopActive = false;
  private generatorWanted = false;
  private generatorLoopActive = false;

  private engineWanted = false;
  private engineSpeedNorm = 0;
  private engineInMud = false;
  private engineRevBoost = 0;
  private vehicleKind: VehicleKind = "maverick";
  private currentVehicleGear: 1 | 2 | 3 = 1;
  private readonly engineIdle: LoopLayer;
  private readonly engineLoad: LoopLayer;
  private readonly mudChurn: LoopLayer;
  private readonly flamerOffScratch = { active: false, gain: 0, fadeSec: 0.05 };
  private readonly heartbeatLoopScratch = {
    active: true,
    gain: 0.72,
    playbackRate: 1,
    fadeSec: 0.18,
  };

  private flamerActive = false;
  private flamerStopTimer: ReturnType<typeof setTimeout> | null = null;
  private radioSquelchOutTimer: ReturnType<typeof setTimeout> | null = null;

  private heartbeatWanted = false;
  private heartbeatLoopWasActive = false;
  private heartbeatIntensity = 1;
  private lastAppliedHeartbeatGain = Number.NaN;
  private lastAppliedHeartbeatRate = Number.NaN;

  /** Reused for every one-shot; `SoundBank` reads it synchronously. */
  private readonly voice = {
    gain: 1,
    rate: 1,
    rateJitter: 0,
    gainJitterDb: 0,
    lowpassHz: OPEN_LOWPASS_HZ,
    delaySec: 0,
    pan: 0,
    sendToReverb: 0,
    duckMusic: 0,
    cooldownSec: 0,
    maxConcurrent: 0,
    maxGroupConcurrent: 0,
    groupCooldownSec: 0,
  } satisfies PlaySfxOptions;
  private groundSurface: FootstepSurface = "dirt";

  private lastZombieVocalTimeSec = -999;
  private hasListenerPos = false;
  private listenerX = 0;
  private listenerZ = 0;
  private listenerYaw = 0;

  constructor(getSharedContext?: () => AudioContext | null, options: SludgeSquadAudioOptions = {}) {
    this.getSharedContext = getSharedContext;
    this.soundBank = new SoundBank(AUDIO_ASSET_LIST, {
      loader: options.loader,
      masterGain: MASTER_GAIN,
      reverbWet: 1,
      musicGain: 1,
      limiter: OUTPUT_LIMITER,
      variation: "shuffle",
      resumeMusic: true,
      priorityIds: PRIORITY_AUDIO_IDS,
    });
    this.engineIdle = new LoopLayer(this.soundBank, "v8-idle-loop");
    this.engineLoad = new LoopLayer(this.soundBank, "v8-load-loop");
    this.mudChurn = new LoopLayer(this.soundBank, "mud-churn-loop");

    this.unsubscribeVisibility = subscribeVisibilityChange((hidden) => {
      this.pageHidden = hidden;
      this.applyMuteState();
      if (hidden) {
        this.stopThunderTimer();
        this.stopRadioSquelchTimer();
        this.stopFlamerLoop(0.05);
        this.stopHeartbeatLoopIfActive();
        this.stopFirePoolLoopIfActive();
        this.stopGeneratorLoopIfActive();
      } else {
        this.syncActiveContinuousLayers();
      }
    });
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMuteState();
    if (muted) {
      this.stopThunderTimer();
      this.stopRadioSquelchTimer();
      this.stopFlamerLoop(0.05);
      this.stopHeartbeatLoopIfActive();
      this.stopFirePoolLoopIfActive();
      this.stopGeneratorLoopIfActive();
    } else if (!this.pageHidden) {
      this.syncActiveContinuousLayers();
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setChannelVolumes(volumes: {
    readonly sfx?: number;
    readonly music?: number;
    readonly voice?: number;
  }): void {
    if (volumes.sfx !== undefined) {
      this.sfxVolume = clamp(volumes.sfx, 0, 1);
    }
    if (volumes.music !== undefined) {
      this.musicVolume = clamp(volumes.music, 0, 1);
    }
    if (volumes.voice !== undefined) {
      this.voiceVolume = clamp(volumes.voice, 0, 1);
    }
    this.applyChannelBusVolumes();
  }

  getChannelVolumes(): ChannelVolumes {
    return {
      sfx: this.sfxVolume,
      music: this.musicVolume,
      voice: this.voiceVolume,
    };
  }

  getCurrentVehicleGear(): 1 | 2 | 3 {
    return this.currentVehicleGear;
  }

  /** Starts downloading and decoding, which needs no user gesture, only an audio context. */
  beginPreload(): void {
    this.ensureContext();
  }

  /** True while the compact Outpost Hub boot audio is still on its way. False without audio or once loading ended. */
  isCombatAudioPending(): boolean {
    return this.preloadStarted && !this.preloadSettled && !this.isHubBootAudioReady();
  }

  /** True once the compact Outpost Hub + first-shot boot clips have decoded. */
  isHubBootAudioReady(): boolean {
    return HUB_BOOT_AUDIO_IDS.every((id) => this.soundBank.hasBuffer(id));
  }

  /** True once every sound a mission can need in its first seconds has decoded. */
  isCombatAudioReady(): boolean {
    return PRIORITY_AUDIO_IDS.every((id) => this.soundBank.hasBuffer(id));
  }

  /**
   * Overrides the adaptive music track (e.g., Outpost Jukebox preview) until cleared with `null`.
   */
  setJukeboxOverride(track: MusicIntensityState | null): void {
    this.jukeboxOverride = track;
    this.syncMusicLayer();
  }

  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }
    if (ctx.state === "suspended") {
      this.requestContextResume(ctx);
      return;
    }
    if (ctx.state === "running") {
      this.ensureAudioGraphReady(ctx);
      this.applyMuteState();
      this.syncActiveContinuousLayers();
    }
  }

  /**
   * Crossfades between the 4 studio-mixed D-minor 80s horror darksynth tracks
   * (`hub` 94 BPM, `explore` 102 BPM, `horde` 111 BPM, `boss` 100 BPM) or fades to `"silent"`.
   */
  setMusicIntensity(state: MusicIntensityState): void {
    this.targetMusicState = state;

    if (!this.rainExplicitlyControlled) {
      this.rainWanted = state !== "silent";
      this.rainDampened = state === "hub";
    }

    if (state === "silent" && this.jukeboxOverride === null) {
      this.stopFlamerLoop(0.08);
      this.stopRadioSquelchTimer();
      this.stopFirePoolLoopIfActive();
      this.stopGeneratorLoopIfActive();
    }

    this.syncMusicLayer();

    if (this.pageHidden || this.muted || this.disposed) {
      this.stopFlamerLoop(0.08);
      this.stopRadioSquelchTimer();
      this.syncRainLayer();
      return;
    }

    if (this.getEffectiveMusicState() === "silent") {
      if (!this.rainWanted) {
        this.syncRainLayer();
      }
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== "running") {
      return;
    }
    this.syncRainLayer();
  }

  private getEffectiveMusicState(): MusicIntensityState {
    if (this.jukeboxOverride !== null) {
      return this.jukeboxOverride;
    }
    return this.targetMusicState;
  }

  private syncMusicLayer(): void {
    const effective = this.getEffectiveMusicState();
    if (effective === "silent" || this.pageHidden || this.muted || this.disposed) {
      if (this.appliedMusicState !== "silent") {
        this.appliedMusicState = "silent";
        this.soundBank.setMusicTrack(null, 0.55);
      }
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== "running") {
      return;
    }

    this.ensureAudioGraphReady(ctx);
    if (this.appliedMusicState !== effective) {
      const clipId = MUSIC_CLIP_BY_STATE[effective];
      const fadeSec = effective === "horde" || effective === "boss" ? 0.95 : 1.35;
      if (this.soundBank.setMusicTrack(clipId, fadeSec)) {
        this.appliedMusicState = effective;
      }
    }
  }

  /**
   * Controls the continuous multi-biome ambient bed (`rain-ambience`, `ambience-daylight-wind`,
   * `ambience-church-dusk`) and periodic rolling thunder when in storm rain.
   */
  setRainAmbience(active: boolean, dampened = false, biomeId?: BiomeId): void {
    this.rainExplicitlyControlled = true;
    this.rainWanted = active;
    this.rainDampened = dampened;
    if (biomeId !== undefined) {
      this.activeBiomeId = biomeId;
    }

    const targetClip = AMBIENT_CLIP_BY_BIOME[this.activeBiomeId];

    if (!active || this.pageHidden || this.muted || this.disposed) {
      this.syncRainLayer();
      return;
    }

    const thunderReady = targetClip !== "rain-ambience" || this.thunderTimer !== null;
    if (
      this.rainLoopAppliedActive &&
      this.appliedAmbientClipId === targetClip &&
      this.rainLoopAppliedDampened === dampened &&
      thunderReady &&
      this.ctx !== null &&
      this.ctx.state === "running"
    ) {
      return;
    }

    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    this.ensureAudioGraphReady(ctx);
    this.syncRainLayer();
  }

  /**
   * Controls continuous burning fire pool loop (`fire-pool-loop`) when Molotov / Thunder pools burn.
   */
  setFirePoolLoop(active: boolean): void {
    this.firePoolWanted = active;
    if (!active || this.pageHidden || this.muted || this.disposed) {
      this.stopFirePoolLoopIfActive();
      return;
    }
    if (this.firePoolLoopActive && this.ctx !== null && this.ctx.state === "running") {
      return;
    }
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    this.ensureAudioGraphReady(ctx);
    this.syncFirePoolLayer();
  }

  /**
   * Controls continuous diesel floodlight generator hum (`generator-loop`).
   */
  setGeneratorLoop(active: boolean): void {
    this.generatorWanted = active;
    if (!active || this.pageHidden || this.muted || this.disposed) {
      this.stopGeneratorLoopIfActive();
      return;
    }
    if (this.generatorLoopActive && this.ctx !== null && this.ctx.state === "running") {
      return;
    }
    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    this.ensureAudioGraphReady(ctx);
    this.syncGeneratorLayer();
  }

  /**
   * Convenience per-frame sync for continuous audio layers (adaptive score, 3-gear V8 + mud,
   * multi-biome ambience, fire pools, floodlight generator, and low-HP heartbeat).
   */
  syncContinuous(state: ContinuousAudioState): void {
    if (
      state.listenerX !== undefined &&
      state.listenerZ !== undefined &&
      Number.isFinite(state.listenerX) &&
      Number.isFinite(state.listenerZ)
    ) {
      this.setListenerPosition(state.listenerX, state.listenerZ, state.listenerYaw);
    }
    if (state.vehicleKind !== undefined) {
      this.vehicleKind = state.vehicleKind;
    }
    const rainActive = state.rainActive ?? state.music !== "silent";
    const rainDampened = state.rainDampened ?? (state.music === "hub" || state.engineActive);
    this.setRainAmbience(rainActive, rainDampened, state.biomeId);
    this.setMusicIntensity(state.music);
    this.setEngineLoop(
      state.engineActive,
      state.engineSpeedNorm,
      state.engineInMud,
      state.engineRevBoost ?? 0,
      state.vehicleKind,
    );
    this.setLowHpHeartbeat(state.lowHpActive === true, state.lowHpIntensity ?? 1);
    if (state.firePoolActive !== undefined || this.firePoolLoopActive) {
      this.setFirePoolLoop(state.firePoolActive === true);
    }
    if (state.generatorActive !== undefined || this.generatorLoopActive) {
      this.setGeneratorLoop(state.generatorActive === true);
    }
  }

  /**
   * Controls the seamless low-HP / downed cardiac heartbeat loop (`heartbeat-low-hp`).
   */
  setLowHpHeartbeat(active: boolean, intensity = 1): void {
    this.heartbeatWanted = active;
    this.heartbeatIntensity = clamp(intensity, 0, 1);

    if (!active || this.pageHidden || this.muted || this.disposed) {
      this.stopHeartbeatLoopIfActive();
      return;
    }

    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    this.ensureAudioGraphReady(ctx);
    this.syncHeartbeatLayer();
  }

  /**
   * Modulates the continuous 3-gear V8 engine loop and wet mud-churning tire loop.
   */
  setEngineLoop(
    active: boolean,
    speedNorm: number,
    inMud: boolean,
    revBoost = 0,
    vehicleKind?: VehicleKind,
  ): void {
    this.engineWanted = active;
    this.engineSpeedNorm = clamp(speedNorm, 0, 1);
    this.engineInMud = inMud;
    const revving = active && revBoost >= REV_BOOST_START && this.engineRevBoost < REV_BOOST_START;
    this.engineRevBoost = clamp(revBoost, 0, 1);
    if (revving) {
      this.play("rev", 1, VEHICLE_ENGINE_PITCH_MULT[this.vehicleKind]);
    }
    if (vehicleKind !== undefined) {
      this.vehicleKind = vehicleKind;
    }

    if (!active || this.pageHidden || this.muted || this.disposed) {
      this.stopEngineLoops();
      return;
    }

    const ctx = this.getRunningContext();
    if (!ctx) {
      return;
    }
    this.ensureAudioGraphReady(ctx);
    this.syncEngineLayers();
  }

  setListenerPosition(x: number, z: number, yaw?: number): void {
    if (Number.isFinite(x) && Number.isFinite(z)) {
      this.hasListenerPos = true;
      this.listenerX = x;
      this.listenerZ = z;
      if (yaw !== undefined && Number.isFinite(yaw)) {
        this.listenerYaw = yaw;
      }
    }
  }

  handleEvents(events: readonly SimEvent[], listenerPos?: AudioListenerPosition): void {
    if (listenerPos && Number.isFinite(listenerPos.x) && Number.isFinite(listenerPos.z)) {
      this.setListenerPosition(listenerPos.x, listenerPos.z, listenerPos.yaw);
    }
    // A shotgun blast or an explosion hits many targets in one tick: play each kind once.
    let hitNormalPlayed = false;
    let hitCritPlayed = false;
    let killNormalPlayed = false;
    let killRoadPlayed = false;
    let molotovShatterPlayed = false;
    let explosionsPlayed = 0;
    // Hits caused by a melee swing arrive in the same tick as the swing; they wait for the arc.
    const impactDelaySec = events.some((event) => event.type === "melee-swing")
      ? MELEE_IMPACT_DELAY_SEC
      : 0;

    for (const event of events) {
      if (event.type === "enemy-hit") {
        if (event.crit) {
          if (hitCritPlayed) continue;
          hitCritPlayed = true;
        } else {
          if (hitNormalPlayed) continue;
          hitNormalPlayed = true;
        }
        this.play(event.crit ? "hitCrit" : "hitBody", 1, 1, impactDelaySec);
        continue;
      } else if (event.type === "enemy-killed") {
        if (event.roadkill) {
          if (killRoadPlayed) continue;
          killRoadPlayed = true;
        } else {
          if (killNormalPlayed) continue;
          killNormalPlayed = true;
        }
      } else if (event.type === "molotov-shatter") {
        if (molotovShatterPlayed) continue;
        molotovShatterPlayed = true;
      } else if (event.type === "explosion") {
        if (event.kind === "molotov") {
          if (molotovShatterPlayed) continue;
          molotovShatterPlayed = true;
        }
        if (explosionsPlayed >= 2) continue;
        explosionsPlayed += 1;
      }
      this.handleEvent(event);
    }
  }

  playUiMove(): void {
    this.play("uiFocus");
  }

  playUiConfirm(): void {
    this.play("uiConfirm");
  }

  playUiBack(): void {
    this.play("uiBack");
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.resumePending = false;
    this.preloadStarted = false;
    this.targetMusicState = "silent";
    this.jukeboxOverride = null;
    this.appliedMusicState = "silent";
    this.engineWanted = false;
    this.currentVehicleGear = 1;
    this.heartbeatWanted = false;
    this.heartbeatLoopWasActive = false;
    this.lastAppliedHeartbeatGain = Number.NaN;
    this.lastAppliedHeartbeatRate = Number.NaN;
    this.rainWanted = false;
    this.rainLoopAppliedActive = false;
    this.rainLoopAppliedDampened = false;
    this.appliedAmbientClipId = null;
    this.firePoolWanted = false;
    this.firePoolLoopActive = false;
    this.generatorWanted = false;
    this.generatorLoopActive = false;
    this.stopThunderTimer();
    this.stopRadioSquelchTimer();
    this.stopFlamerLoop(0.02);
    this.unsubscribeVisibility();

    this.soundBank.dispose();

    if (this.ctx) {
      if (this.ownedContext) {
        void this.ctx.close().catch(() => {});
      }
      this.ctx = null;
      this.ownedContext = false;
    }
  }

  // ============================================================================
  // One-shot sounds
  // ============================================================================

  /** Plays a sound at the listener (own gun, UI, own body). */
  private play(name: SfxName, gain = 1, rate = 1, delaySec = 0): boolean {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return false;
    }
    this.ensureAudioGraphReady(ctx);
    return this.playVoice(SFX[name], gain, rate, delaySec, 0, OPEN_LOWPASS_HZ, 0);
  }

  /** Plays a sound in the world. Without a known position (or listener) it plays at the listener. */
  private playAt(name: SfxName, x: number | undefined, z: number | undefined, gain = 1, rate = 1) {
    const ctx = this.getRunningContext();
    if (!ctx) {
      return false;
    }
    this.ensureAudioGraphReady(ctx);
    const spec: SfxSpec = SFX[name];
    if (!this.hasListenerPos || x === undefined || z === undefined || spec.farM === undefined) {
      return this.playVoice(spec, gain, rate, 0, 0, OPEN_LOWPASS_HZ, 0);
    }
    const distanceM = Math.hypot(x - this.listenerX, z - this.listenerZ);
    const mix = computeDistanceMix(distanceM, spec.nearM ?? 1, spec.farM);
    if (mix.gain < MIN_AUDIBLE_GAIN) {
      return false;
    }
    const pan = computeStereoPan(this.listenerX, this.listenerZ, this.listenerYaw, x, z);
    const lowpassHz = Math.min(mix.lowpassHz, spec.lowpassHz ?? OPEN_LOWPASS_HZ);
    return this.playVoice(spec, gain * mix.gain, rate, 0, pan, lowpassHz, mix.reverb);
  }

  private playVoice(
    spec: SfxSpec,
    gain: number,
    rate: number,
    delaySec: number,
    pan: number,
    lowpassHz: number,
    extraReverb: number,
  ): boolean {
    const voice = this.voice;
    voice.gain = gain;
    voice.rate = rate;
    voice.rateJitter = spec.rateJitter ?? 0;
    voice.gainJitterDb = spec.gainJitterDb ?? 0;
    voice.delaySec = delaySec;
    voice.pan = pan;
    voice.lowpassHz = lowpassHz;
    voice.sendToReverb = (spec.reverb ?? 0) + extraReverb;
    voice.duckMusic = (spec.duck ?? 0) * Math.min(1, gain);
    voice.maxConcurrent = spec.voices;
    voice.maxGroupConcurrent = spec.voices;
    voice.cooldownSec = spec.takes ? 0 : (spec.cooldownSec ?? 0);
    voice.groupCooldownSec = spec.cooldownSec ?? 0;
    return spec.takes
      ? this.soundBank.playGroup(spec.clip, voice)
      : this.soundBank.playClip(spec.clip, voice);
  }

  private handleEvent(event: SimEvent): void {
    switch (event.type) {
      case "weapon-fire":
        this.playWeaponFire(event.weapon);
        break;
      case "weapon-cycle":
        this.playWeaponCycle(event.weapon);
        break;
      case "squad-fire":
        this.playAt(SQUAD_GUN_SFX[event.classId], event.x, event.z, SQUAD_FIRE_GAIN);
        break;
      case "turret-fire":
        this.playAt("hmg", event.x, event.z);
        break;
      case "drone-fire":
        this.play("drone");
        break;
      case "reload-shell":
        this.play("shellInsert");
        break;
      case "reload-stage":
        this.playReloadStage(event.weapon, event.stage);
        break;
      case "range-target-hit": {
        const streakRate = 1 + clamp(event.streak - 1, 0, 10) * 0.045;
        this.play(
          "rangeTarget",
          event.headshot ? 1.2 : 1,
          event.headshot ? 1.1 * streakRate : 0.94,
        );
        break;
      }
      case "hub-interact":
        if (event.station === "barracks") {
          this.play("uiTerminal");
        } else {
          this.play("crate", 1, event.station === "locker" ? 0.88 : 1.05);
        }
        break;
      case "fortification-built":
        this.play("fortify", 1, FORTIFICATION_RATE_BY_KIND[event.kind]);
        break;
      case "fortification-cycle":
        this.playUiMove();
        break;
      case "boss-attack":
        this.playBossAttack(event.kind, event.x, event.z);
        break;
      case "zombie-vocal":
        this.playZombieVocal(event.kind, event.x, event.z);
        break;
      case "weapon-swap":
        this.play("weaponSwap");
        break;
      case "footstep":
        this.playFootstep(event.surface, event.gait ?? "walk");
        break;
      case "player-jump":
        this.play("jump");
        break;
      case "player-land":
        this.groundSurface = event.surface;
        this.play("land", 0.5 + 0.7 * clamp(event.impact, 0, 1));
        this.play(STEP_SFX[event.surface], 1 + 0.5 * clamp(event.impact, 0, 1), 0.94);
        break;
      case "player-dodge":
        this.play("dodge");
        break;
      case "grenade-throw":
        this.play("throwArm", 1, THROW_RATE_BY_KIND[event.kind]);
        break;
      case "sludge-emerge":
        this.playAt("emerge", event.x, event.z);
        break;
      case "melee-swing":
        this.playMeleeSwing(event.hitCount, event.meleeWeapon);
        break;
      case "enemy-killed":
        this.playAt(event.roadkill ? "roadkill" : "death", event.x, event.z);
        break;
      case "explosion":
        this.playExplosion(event.kind, event.x, event.z);
        break;
      case "emp-blast":
        this.play("emp");
        break;
      case "winch-tick":
        this.play("winch", 1, event.pullingGate ? 0.86 : 1.04);
        break;
      case "winch-cable-snap":
        this.play("winchSnap");
        break;
      case "vehicle-toggle":
        if (!event.entered) {
          this.stopEngineLoops();
        }
        this.play(event.entered ? "ignition" : "shutoff");
        break;
      case "vehicle-horn":
        this.play("horn");
        break;
      case "vehicle-hull-hit":
        this.playAt("hullHit", event.x, event.z);
        break;
      case "vehicle-clinger-latch":
        this.play("hullHit");
        break;
      case "vehicle-refuel":
        this.play("refuel", 1, 0.92);
        break;
      case "pickup-crate":
        this.play("crate");
        break;
      case "skill-used":
        this.play(SKILL_SFX[event.classId]);
        break;
      case "player-hurt":
        this.play("hurt");
        break;
      case "boss-spawned":
        this.play("bossRoar", 1.12, 0.88);
        this.play("thunder");
        break;
      case "extraction-started":
        this.play("chopper");
        break;
      case "mission-end":
        this.play(event.victory ? "chopper" : "thunder", 0.8);
        this.play(event.victory ? "stingerVictory" : "stingerDefeat");
        break;
      case "radio-transmission":
        this.playRadioTransmission(event.urgent === true);
        break;
      case "squad-ping":
        this.play("ping");
        break;
      case "skill-check-result":
        this.play(event.success ? "ping" : "dryFire");
        break;
      case "player-downed":
      case "horror-stinger":
        this.play("stingerHorror");
        break;
      case "gallagher-shockwave":
        this.playExplosion("gallagher", event.x, event.z);
        this.play("stingerHorror");
        break;
      case "player-revived":
        this.play("revive");
        break;
      case "medkit-used":
        this.play("medkit");
        break;
      case "dry-fire":
        this.play("dryFire");
        break;
      case "grenade-bounce":
        this.playAt("grenadeBounce", event.x, event.z);
        break;
      case "nuker-tell":
        this.playAt("nukerTell", event.x, event.z);
        break;
      case "horde-roar":
        this.playAt("hordeRoar", event.x, event.z);
        break;
      case "shock-zap":
        this.playAt("shockZap", event.x, event.z);
        break;
      case "mud-splash":
        this.playAt("mudSplash", event.x, event.z);
        break;
      case "ambulance-heal-pulse":
        this.playAt("healPulse", event.x, event.z);
        break;
      case "molotov-shatter":
        this.playAt("molotov", event.x, event.z);
        break;
      case "skunk-hiss":
        this.playAt("skunk", event.x, event.z);
        break;
      case "skunk-tank-pop":
        this.playExplosion("grenade", event.x, event.z);
        this.playAt("skunk", event.x, event.z);
        break;
      case "snare-vine-snap":
        this.playAt("snare", event.x, event.z);
        break;
      case "stalker-screech":
        this.playAt("stalker", event.x, event.z);
        break;
      case "perimeter-alarm":
        this.play("alarm");
        break;
      case "church-bell":
        this.play("churchBell");
        break;
      case "reload-start":
      case "enemy-hit":
        // Reloads sound per stage; hits are played by `handleEvents`.
        break;
    }
  }

  private playWeaponFire(weapon: WeaponId): void {
    if (weapon === "flamethrower") {
      this.pulseFlamerLoop();
      return;
    }
    this.play(GUN_SFX[weapon]);
    if (
      (weapon === "assault-rifle" || weapon === "keris-smg") &&
      isHardSurface(this.groundSurface)
    ) {
      this.play("casing", 1, 1, SHELL_DROP_DELAY_SEC);
    }
  }

  private playWeaponCycle(weapon: "holo-shotgun" | "mk110-sniper"): void {
    this.play(weapon === "holo-shotgun" ? "shotgunPump" : "sniperBolt");
    if (isHardSurface(this.groundSurface)) {
      this.play(weapon === "holo-shotgun" ? "shell" : "casing", 1, 1, SHELL_DROP_DELAY_SEC);
    }
  }

  private playReloadStage(
    weapon: WeaponId,
    stage: "mag-out" | "mag-in" | "bolt-rack" | "pump-rack" | "tank-hiss",
  ): void {
    if (stage === "pump-rack") {
      this.play("shotgunPump");
    } else if (stage === "tank-hiss") {
      this.play("tankHiss");
    } else {
      this.play(RELOAD_FOLEY[weapon][stage]);
    }
  }

  private playFootstep(surface: FootstepSurface, gait: FootstepGait): void {
    this.groundSurface = surface;
    this.play(STEP_SFX[surface], STEP_GAIN_BY_GAIT[gait], STEP_RATE_BY_GAIT[gait]);
  }

  private playMeleeSwing(hitCount: number, meleeWeapon?: MeleeWeaponId): void {
    if (meleeWeapon === "katana" || meleeWeapon === "fire-axe") {
      this.play("bladeSlice", 1, meleeWeapon === "fire-axe" ? 0.84 : 1.04);
    } else {
      this.play("meleeSwing");
    }
    if (hitCount > 0) {
      this.play("meleeHit", 1, 1, MELEE_IMPACT_DELAY_SEC);
    }
  }

  private playBossAttack(
    kind:
      | "slam-windup"
      | "slam-impact"
      | "charge-roar"
      | "charge-crash"
      | "artillery-launch"
      | "goon-slam",
    x?: number,
    z?: number,
  ): void {
    switch (kind) {
      case "slam-windup":
        this.playAt("bossRoar", x, z, 0.8, 1.14);
        break;
      case "slam-impact":
        this.playAt("bossSlam", x, z, 1, 0.96);
        break;
      case "charge-roar":
        this.playAt("bossRoar", x, z, 1, 0.95);
        break;
      case "charge-crash":
        this.playAt("bossSlam", x, z, 0.9, 1.08);
        break;
      case "artillery-launch":
        this.playAt("artillery", x, z);
        break;
      case "goon-slam":
        this.playAt("bossSlam", x, z, 0.8, 1.18);
        break;
    }
  }

  private playZombieVocal(kind: EnemyKind, x?: number, z?: number): void {
    // Tells of special enemies ignore the shared vocal cooldown: the player must always hear them.
    switch (kind) {
      case "nuker":
        this.playAt("nukerTell", x, z);
        return;
      case "stalker":
        this.playAt("stalker", x, z);
        return;
      case "skunk":
        this.playAt("skunk", x, z);
        return;
      case "snare":
        this.playAt("snare", x, z);
        return;
      case "goon":
        this.playAt("goon", x, z);
        return;
      case "slob-boss":
        this.playAt("bossRoar", x, z);
        return;
      default:
        break;
    }

    const now = this.ctx?.currentTime ?? 0;
    if (now - this.lastZombieVocalTimeSec < ZOMBIE_VOCAL_COOLDOWN_SEC) {
      return;
    }
    const name = kind === "sprinter" ? "shriek" : kind === "spitter" ? "gurgle" : "growl";
    // Only a voice that was heard starts the cooldown, so far enemies cannot silence a near one.
    if (this.playAt(name, x, z)) {
      this.lastZombieVocalTimeSec = now;
    }
  }

  private playExplosion(
    kind: Extract<SimEvent, { readonly type: "explosion" }>["kind"],
    x: number,
    z: number,
  ): void {
    switch (kind) {
      case "molotov":
        this.playAt("molotov", x, z);
        break;
      case "barrel":
      case "nest":
        this.playAt("heavyBlast", x, z, 0.95, 0.96);
        break;
      case "gate":
        this.playAt("heavyBlast", x, z, 0.95, 0.9);
        break;
      case "gallagher":
        this.playAt("heavyBlast", x, z, 1.12, 0.9);
        break;
      case "fireball":
        this.playAt("blast", x, z, 0.7, 1.08);
        break;
      case "nuker":
      case "mortar":
        this.playAt("blast", x, z, 1, 0.92);
        break;
      case "grenade":
      case "thumper":
        this.playAt("blast", x, z);
        break;
    }
  }

  private playRadioTransmission(urgent: boolean): void {
    if (this.voiceVolume <= 0) {
      return;
    }
    this.stopRadioSquelchTimer();
    this.play("radioIn", this.voiceVolume);
    if (urgent) {
      this.play("radioAlert", this.voiceVolume);
    }
    this.radioSquelchOutTimer = setTimeout(() => {
      this.radioSquelchOutTimer = null;
      if (this.voiceVolume > 0) {
        this.play("radioOut", this.voiceVolume);
      }
    }, RADIO_SQUELCH_OUT_DELAY_MS);
  }

  // ============================================================================
  // Continuous Loop & Context Lifecycle Helpers
  // ============================================================================

  private applyChannelBusVolumes(): void {
    this.soundBank.setBusVolumes({
      sfx: this.sfxVolume,
      ambience: this.sfxVolume,
      music: this.musicVolume,
    });
  }

  private applyMuteState(): void {
    this.soundBank.setSuspended(this.pageHidden || this.muted);
    this.soundBank.setBusVolumes({
      master: this.muted ? 0 : MASTER_GAIN,
      sfx: this.sfxVolume,
      ambience: this.sfxVolume,
      music: this.musicVolume,
    });
  }

  private ensureContext(): AudioContext | null {
    if (this.disposed) {
      return null;
    }
    if (this.ctx) {
      return this.ctx;
    }
    const acquired = acquireAudioContext(this.getSharedContext);
    if (!acquired) {
      return null;
    }
    this.ctx = acquired.context;
    this.ownedContext = acquired.owned;

    this.soundBank.setSuspended(this.pageHidden || this.muted);
    this.soundBank.setBusVolumes({
      master: this.muted ? 0 : MASTER_GAIN,
      sfx: this.sfxVolume,
      ambience: this.sfxVolume,
      music: this.musicVolume,
    });
    // Decoding works on a suspended context, so the bank loads while the player is still in the hub.
    this.ensureAudioGraphReady(acquired.context);
    return acquired.context;
  }

  private getRunningContext(): AudioContext | null {
    if (this.disposed || this.pageHidden || this.muted) {
      return null;
    }
    const ctx = this.ensureContext();
    if (!ctx) {
      return null;
    }
    if (ctx.state === "suspended") {
      this.requestContextResume(ctx);
      return null;
    }
    if (ctx.state !== "running") {
      return null;
    }
    return ctx;
  }

  private requestContextResume(ctx: AudioContext): void {
    if (this.resumePending || this.disposed) {
      return;
    }
    this.resumePending = true;
    void ctx
      .resume()
      .then(() => {
        this.resumePending = false;
        if (this.disposed || this.ctx !== ctx || ctx.state !== "running") {
          return;
        }
        this.ensureAudioGraphReady(ctx);
        this.applyMuteState();
        this.syncActiveContinuousLayers();
      })
      .catch(() => {
        this.resumePending = false;
      });
  }

  private ensureAudioGraphReady(ctx: AudioContext): void {
    this.soundBank.attachContext(ctx);
    if (!this.preloadStarted) {
      this.preloadStarted = true;
      const settle = (): void => {
        this.preloadSettled = true;
      };
      this.soundBank
        .preload(ctx, {
          concurrency: 6,
          onClipLoaded: (_loaded, _total, id) => {
            this.handleClipLoaded(id);
          },
        })
        .then(settle, settle);
    }
  }

  private handleClipLoaded(clipId: string): void {
    if (
      this.disposed ||
      this.pageHidden ||
      this.muted ||
      !this.ctx ||
      this.ctx.state !== "running"
    ) {
      return;
    }
    const effectiveMusic = this.getEffectiveMusicState();
    if (effectiveMusic !== "silent" && MUSIC_CLIP_BY_STATE[effectiveMusic] === clipId) {
      const fadeSec = effectiveMusic === "horde" || effectiveMusic === "boss" ? 0.95 : 1.35;
      if (this.soundBank.setMusicTrack(clipId, fadeSec)) {
        this.appliedMusicState = effectiveMusic;
      }
    }
    if (
      (clipId === "rain-ambience" ||
        clipId === "ambience-daylight-wind" ||
        clipId === "ambience-church-dusk") &&
      this.rainWanted
    ) {
      this.syncRainLayer();
    }
    if (
      (clipId === "v8-idle-loop" || clipId === "v8-load-loop" || clipId === "mud-churn-loop") &&
      this.engineWanted
    ) {
      this.syncEngineLayers();
    }
    if (clipId === "heartbeat-low-hp" && this.heartbeatWanted) {
      this.syncHeartbeatLayer();
    }
    if (clipId === "fire-pool-loop" && this.firePoolWanted) {
      this.syncFirePoolLayer();
    }
    if (clipId === "generator-loop" && this.generatorWanted) {
      this.syncGeneratorLayer();
    }
    if (clipId === "flamethrower-loop" && this.flamerActive) {
      this.soundBank.syncLoop("flamethrower-loop", FLAMER_ON_OPTS);
    }
  }

  private syncActiveContinuousLayers(): void {
    if (
      this.disposed ||
      this.pageHidden ||
      this.muted ||
      !this.ctx ||
      this.ctx.state !== "running"
    ) {
      return;
    }
    this.syncMusicLayer();
    this.syncRainLayer();
    if (this.engineWanted) {
      this.syncEngineLayers();
    }
    if (this.heartbeatWanted) {
      this.syncHeartbeatLayer();
    }
    if (this.firePoolWanted) {
      this.syncFirePoolLayer();
    }
    if (this.generatorWanted) {
      this.syncGeneratorLayer();
    }
  }

  private syncRainLayer(): void {
    const shouldPlay =
      this.rainWanted &&
      !this.pageHidden &&
      !this.muted &&
      !this.disposed &&
      this.ctx !== null &&
      this.ctx.state === "running";

    if (!shouldPlay) {
      if (this.rainLoopAppliedActive && this.appliedAmbientClipId !== null) {
        const prevClip = this.appliedAmbientClipId;
        this.rainLoopAppliedActive = false;
        this.appliedAmbientClipId = null;
        this.soundBank.syncLoop(prevClip, AMBIENCE_OFF_OPTS);
      }
      this.stopThunderTimer();
      return;
    }

    const targetClip = AMBIENT_CLIP_BY_BIOME[this.activeBiomeId];

    // Crossfade out previous biome's ambient bed if biome changed
    if (
      this.rainLoopAppliedActive &&
      this.appliedAmbientClipId !== null &&
      this.appliedAmbientClipId !== targetClip
    ) {
      this.soundBank.syncLoop(this.appliedAmbientClipId, AMBIENCE_OFF_OPTS);
      this.rainLoopAppliedActive = false;
      this.appliedAmbientClipId = null;
    }

    if (
      !this.rainLoopAppliedActive ||
      this.appliedAmbientClipId !== targetClip ||
      this.rainLoopAppliedDampened !== this.rainDampened
    ) {
      const started = this.soundBank.syncLoop(
        targetClip,
        this.rainDampened ? AMBIENT_DAMPENED_OPTS : AMBIENT_OPEN_OPTS,
      );
      if (started) {
        this.rainLoopAppliedActive = true;
        this.appliedAmbientClipId = targetClip;
        this.rainLoopAppliedDampened = this.rainDampened;
      }
    }

    if (targetClip !== "rain-ambience") {
      this.stopThunderTimer();
      return;
    }

    if (this.thunderTimer === null) {
      this.scheduleThunder();
    }
  }

  /** Thunder at uneven gaps, near or far. */
  private scheduleThunder(): void {
    this.thunderTimer = setTimeout(
      () => {
        this.scheduleThunder();
        this.play(Math.random() < 0.45 ? "thunder" : "farThunder", this.rainDampened ? 0.6 : 1);
      },
      THUNDER_MIN_GAP_MS + Math.random() * THUNDER_GAP_RANGE_MS,
    );
  }

  private stopFirePoolLoopIfActive(): void {
    if (this.firePoolLoopActive) {
      this.firePoolLoopActive = false;
      this.soundBank.syncLoop("fire-pool-loop", AMBIENCE_OFF_OPTS);
    }
  }

  private syncFirePoolLayer(): void {
    if (
      this.disposed ||
      this.pageHidden ||
      this.muted ||
      !this.ctx ||
      this.ctx.state !== "running"
    ) {
      return;
    }
    if (!this.firePoolLoopActive) {
      if (this.soundBank.syncLoop("fire-pool-loop", FIRE_POOL_ON_OPTS)) {
        this.firePoolLoopActive = true;
      }
    }
  }

  private stopGeneratorLoopIfActive(): void {
    if (this.generatorLoopActive) {
      this.generatorLoopActive = false;
      this.soundBank.syncLoop("generator-loop", AMBIENCE_OFF_OPTS);
    }
  }

  private syncGeneratorLayer(): void {
    if (
      this.disposed ||
      this.pageHidden ||
      this.muted ||
      !this.ctx ||
      this.ctx.state !== "running"
    ) {
      return;
    }
    if (!this.generatorLoopActive) {
      if (this.soundBank.syncLoop("generator-loop", GENERATOR_ON_OPTS)) {
        this.generatorLoopActive = true;
      }
    }
  }

  private stopThunderTimer(): void {
    if (this.thunderTimer !== null) {
      clearTimeout(this.thunderTimer);
      this.thunderTimer = null;
    }
  }

  private stopRadioSquelchTimer(): void {
    if (this.radioSquelchOutTimer !== null) {
      clearTimeout(this.radioSquelchOutTimer);
      this.radioSquelchOutTimer = null;
    }
  }

  private stopHeartbeatLoopIfActive(): void {
    if (this.heartbeatLoopWasActive) {
      this.heartbeatLoopWasActive = false;
      this.lastAppliedHeartbeatGain = Number.NaN;
      this.lastAppliedHeartbeatRate = Number.NaN;
      this.soundBank.syncLoop("heartbeat-low-hp", HEARTBEAT_OFF_OPTS);
    }
  }

  private syncHeartbeatLayer(): void {
    if (
      this.disposed ||
      this.pageHidden ||
      this.muted ||
      !this.ctx ||
      this.ctx.state !== "running"
    ) {
      return;
    }
    const gain = 0.52 + this.heartbeatIntensity * 0.36;
    const rate = 0.92 + this.heartbeatIntensity * 0.24;
    if (
      !this.heartbeatLoopWasActive ||
      !(Math.abs(gain - this.lastAppliedHeartbeatGain) < LAYER_GAIN_EPSILON) ||
      !(Math.abs(rate - this.lastAppliedHeartbeatRate) < LAYER_RATE_EPSILON)
    ) {
      const opts = this.heartbeatLoopScratch;
      opts.active = true;
      opts.gain = gain;
      opts.playbackRate = rate;
      opts.fadeSec = this.heartbeatLoopWasActive ? 0.14 : 0.22;
      const started = this.soundBank.syncLoop("heartbeat-low-hp", opts);
      if (started) {
        this.heartbeatLoopWasActive = true;
        this.lastAppliedHeartbeatGain = gain;
        this.lastAppliedHeartbeatRate = rate;
      }
    }
  }

  private pulseFlamerLoop(): void {
    if (!this.getRunningContext()) {
      return;
    }
    this.flamerActive = true;
    this.soundBank.syncLoop("flamethrower-loop", FLAMER_ON_OPTS);
    if (this.flamerStopTimer !== null) {
      clearTimeout(this.flamerStopTimer);
    }
    this.flamerStopTimer = setTimeout(() => {
      this.flamerStopTimer = null;
      this.flamerActive = false;
      if (!this.disposed) {
        this.soundBank.syncLoop("flamethrower-loop", FLAMER_OFF_RELEASE_OPTS);
      }
    }, FLAMER_HOLD_MS);
  }

  private stopFlamerLoop(fadeSec: number): void {
    if (this.flamerStopTimer !== null) {
      clearTimeout(this.flamerStopTimer);
      this.flamerStopTimer = null;
    }
    if (!this.flamerActive) {
      return;
    }
    this.flamerActive = false;
    this.flamerOffScratch.fadeSec = fadeSec;
    this.soundBank.syncLoop("flamethrower-loop", this.flamerOffScratch);
  }

  private stopEngineLoops(): void {
    this.engineIdle.stop(0.12);
    this.engineLoad.stop(0.12);
    this.mudChurn.stop(0.14);
  }

  /**
   * Two recordings of a V8 crossfaded by throttle: an idle that fades under load and a full-load
   * note that takes over. Both follow the gearbox rpm, each only over a range it can be stretched.
   */
  private syncEngineLayers(): void {
    if (!this.getRunningContext()) {
      return;
    }
    const throttle = Math.max(this.engineSpeedNorm, this.engineRevBoost);
    const transmission = computeVehicleTransmission(
      this.engineSpeedNorm,
      this.engineInMud,
      this.engineRevBoost,
      this.vehicleKind,
    );
    this.currentVehicleGear = transmission.gear;
    const rpm = transmission.playbackRate;
    const cutoffHz = (this.engineInMud ? 1300 : 2400) + throttle * 5000;
    this.engineIdle.sync(1 - 0.65 * throttle, 0.25 + rpm, cutoffHz, 0.35);
    this.engineLoad.sync(0.06 + 0.94 * throttle ** 0.8, 0.86 * rpm, cutoffHz, 0.35);

    if (this.engineInMud && this.engineSpeedNorm > 0.05) {
      const speed = this.engineSpeedNorm;
      this.mudChurn.sync(0.55 + speed * 0.45, 0.85 + speed * 0.45, 2500 + speed * 3000, 0.12);
    } else {
      this.mudChurn.stop(0.14);
    }
  }
}
