import {
  appendInlineHintElements,
  createXboxGlyphElement,
  type InlineHintToken,
  type XboxGlyphId,
} from "../../shared/xboxIcons.ts";
import {
  ALL_WEAPON_IDS,
  CLASS_ORDER,
  CLASS_SPECS,
  DEFAULT_LOADOUT,
  DEFAULT_PERSONALIZATION,
  FORTIFICATION_COSTS,
  FORTIFICATION_CYCLE_ORDER,
  GAME_TITLE,
  HEAVY_WEAPON_ORDER,
  MELEE_WEAPON_ORDER,
  MELEE_WEAPON_SPECS,
  OPERATION_ORDER,
  OPERATION_SPECS,
  PLAYER_COCOON_RESPAWN_SEC,
  PLAYER_DOWNED_BLEEDOUT_SEC,
  PLAYER_MAX_HEARTS,
  PRIMARY_WEAPON_ORDER,
  SECONDARY_WEAPON_ORDER,
  SKILL_MORPH_SPECS,
  SQUAD_PATCH_ORDER,
  THROWABLE_ORDER,
  VEHICLE_LIVERY_ORDER,
  VEHICLE_LIVERY_PAINT,
  WEAPONS_WITH_SIGHT_RETICLE,
  VEHICLE_ORDER,
  VEHICLE_SPECS,
  VISOR_ACCENT_ORDER,
  WEAPON_ORDER,
  WEAPON_RARITY_DAMAGE_MULT,
  WEAPON_RARITY_HEX,
  WEAPON_RARITY_LABELS,
  WEAPON_RARITY_RELOAD_MULT,
  WEAPON_SPECS,
} from "./constants.ts";
import type { BarracksArtId } from "./barracksArt.ts";
import { type GearSheet, getMeleeSheet, getThrowableSheet, getWeaponSheet } from "./gearStats.ts";
import { createScreenGrimeCanvas, type ScreenGrimeKind } from "./screenGrime.ts";
import { getClassLevel, getWeaponTier, getWeaponUpgradeCost, isMorphUnlocked } from "./storage.ts";
import type {
  BarracksTabId,
  ClassSpec,
  CommandoClassId,
  CompassPoiMarker,
  ContextPrompt,
  FortificationKind,
  GameMode,
  HitMarkerKind,
  HubModalKind,
  InputDisplayMode,
  KillFeedEntry,
  LoadoutSelection,
  MeleeWeaponId,
  MissionRank,
  MissionStage,
  OperationId,
  PersonalizationSelection,
  ProjectedScreenMarker,
  SkillMorphId,
  SludgeEyePhase,
  SquadDebriefEntry,
  SquadPatchId,
  SquadmateHudEntry,
  ThrowableKind,
  ToxicHudActions,
  ToxicHudSnapshot,
  ToxicLoadingState,
  VehicleCameraMode,
  VehicleKind,
  VehicleLiveryId,
  VisorAccentId,
  WeaponId,
  WeaponRarityTier,
} from "./types.ts";

const LOGICAL_W = 1280;
const LOGICAL_H = 720;
const SVG_NS = "http://www.w3.org/2000/svg";
const COMPASS_HALF_TRAVEL_PX = 152;
const COMPASS_PX_PER_DEG = COMPASS_HALF_TRAVEL_PX / 90;
/** The heading tape repeats past 0-360 so both edges stay filled at any heading. */
const COMPASS_TAPE_FIRST_DEG = -120;
const COMPASS_TAPE_LAST_DEG = 480;
const COMPASS_CARDINALS: Readonly<Record<number, string>> = { 0: "N", 90: "E", 180: "S", 270: "W" };
const GAUGE_RADIUS = 14.5;
const GAUGE_CIRCUMFERENCE = Number((2 * Math.PI * GAUGE_RADIUS).toFixed(2));
const PROMPT_RING_RADIUS = 19;
const PROMPT_RING_CIRCUMFERENCE = Number((2 * Math.PI * PROMPT_RING_RADIUS).toFixed(2));
const DOWNED_RING_RADIUS = 30;
const DOWNED_RING_CIRCUMFERENCE = Number((2 * Math.PI * DOWNED_RING_RADIUS).toFixed(2));
const SLUDGE_EYE_RING_RADIUS = 19;
const SLUDGE_EYE_RING_CIRCUMFERENCE = Number((2 * Math.PI * SLUDGE_EYE_RING_RADIUS).toFixed(2));
const MAX_KILLFEED_ROWS = 3;
const MAX_SQUAD_ROWS = 3;
const MAX_COMPASS_POI_PINS = 6;
const MAX_DEBRIEF_ROWS = 4;
const KILLFEED_FADE_SEC = 0.8;
const CLASS_XP_PER_LEVEL = 250;
const EMPTY_KILL_FEED: readonly KillFeedEntry[] = [];
const EMPTY_SQUADMATES: readonly SquadmateHudEntry[] = [];
const EMPTY_REVIVE_MARKERS: readonly ProjectedScreenMarker[] = [];
const EMPTY_COMPASS_POIS: readonly CompassPoiMarker[] = [];
const EMPTY_DEBRIEF: readonly SquadDebriefEntry[] = [];

const BARRACKS_TAB_ORDER: readonly BarracksTabId[] = [
  "play",
  "class",
  "loadout",
  "armory",
  "personalization",
];
const BARRACKS_TAB_LABELS: Readonly<Record<BarracksTabId, string>> = {
  play: "PLAY",
  class: "CLASS",
  loadout: "LOADOUT",
  armory: "ARMORY",
  personalization: "PERSONALIZATION",
};

const VISOR_ACCENT_META: Readonly<
  Record<VisorAccentId, { readonly label: string; readonly hex: string }>
> = {
  "sludge-cyan": { label: "SLUDGE CYAN", hex: "#38BDF8" },
  "crimson-ops": { label: "CRIMSON OPS", hex: "#DC2626" },
  "hazard-amber": { label: "HAZARD AMBER", hex: "#F59E0B" },
  "toxic-lime": { label: "TOXIC LIME", hex: "#2CE66D" },
};

const SQUAD_PATCH_LABELS: Readonly<Record<SquadPatchId, string>> = {
  "skull-ops": "SKULL OPS",
  "hazard-core": "BIO-CORE",
  "v8-turbo": "V8 TURBO",
  "omega-shield": "AEGIS UNIT",
};

const VEHICLE_LIVERY_LABELS: Readonly<Record<VehicleLiveryId, string>> = {
  "olive-drab": "FACTORY PAINT",
  "midnight-ops": "MIDNIGHT OPS",
  "bio-hazard": "BIO-HAZARD",
  "crimson-raider": "CRIMSON RAIDER",
};

/** One-sentence briefs that fit the Barracks cards. The long taglines still show in the mission intro. */
const OPERATION_BRIEFS: Readonly<Record<OperationId, string>> = {
  "sludge-valley": "Burn out three nests, kill the Slob, then hold the helipad.",
  "red-tide": "Fight up the highway to St. Godard's and survive a church siege.",
  "slob-blitz": "The Slob hits the motel in seconds. Fortify, then hold out.",
};

/** What each class skill does, short enough for the Barracks quick-select cards. */
const CLASS_SKILL_BRIEFS: Readonly<Record<CommandoClassId, string>> = {
  strike: "Fires an explosive orb: 180 damage over 7.5 m.",
  operator: "Drone shoots the horde and repairs the truck for 12 s.",
  medic: "Heals 55 HP, clears sludge and shoves the horde back.",
  defender: "Electric barrier slows and shocks the horde for 10 s.",
};

const LOADOUT_ROW_ORDER: readonly (keyof LoadoutSelection)[] = [
  "primary",
  "secondary",
  "heavy",
  "melee",
  "throwable",
];

/** The most stats any gear sheet lists. */
const GEAR_STAT_ROWS = 5;

const JUKEBOX_TRACK_ORDER: readonly ("hub" | "explore" | "horde" | "boss")[] = [
  "hub",
  "explore",
  "horde",
  "boss",
];
const JUKEBOX_TRACK_LABELS: Readonly<Record<"hub" | "explore" | "horde" | "boss", string>> = {
  hub: "OUTPOST",
  explore: "PROWL",
  horde: "HORDE",
  boss: "SLOB BOSS",
};

const THROWABLE_LABELS: Readonly<Record<ThrowableKind, string>> = {
  frag: "FRAG",
  molotov: "MOLOTOV",
  "bait-grenade": "BAIT",
};

const FORTIFICATION_SHORT_LABELS: Readonly<Record<FortificationKind, string>> = {
  "auto-turret": "TURRET",
  "shock-coil": "COIL",
  "floodlight-generator": "FLOOD",
  "saw-trap": "SAW",
  mortar: "MORTAR",
  "barbed-wire": "WIRE",
};

const VEHICLE_SPECIAL_SHORT: Readonly<Record<VehicleKind, string>> = {
  maverick: "EMP",
  thunder: "BURN",
  ambulance: "HEAL",
};

const VEHICLE_WEAPON_SHORT: Readonly<Record<VehicleKind, string>> = {
  maverick: "HMG",
  thunder: "FLAME",
  ambulance: "SMG",
};

type TextOrKeyPart = string | { readonly key: string };
type BarracksFocusSection = ToxicHudSnapshot["barracksFocusSection"];
type BossTelegraphKind = ToxicHudSnapshot["bossTelegraph"];

interface PauseControlRow {
  readonly action: string;
  readonly xboxTokens: readonly InlineHintToken[];
  readonly keyboardKeys: readonly string[];
}

interface PauseTipSpec {
  readonly title: string;
  readonly accentHex: string;
  readonly xboxTokens: readonly InlineHintToken[];
  readonly keyboardParts: readonly TextOrKeyPart[];
}

const VEHICLE_WEAPON_NAME: Readonly<Record<VehicleKind, string>> = {
  maverick: "Roof HMG",
  thunder: "Flame Bed",
  ambulance: "Roof SMG",
};

const VEHICLE_SPECIAL_NAME: Readonly<Record<VehicleKind, string>> = {
  maverick: "EMP Blast",
  thunder: "Flame Ring",
  ambulance: "Heal Pulse",
};

const THROWABLE_NAMES: Readonly<Record<ThrowableKind, string>> = {
  frag: "Frag Grenade",
  molotov: "Molotov",
  "bait-grenade": "Bait Grenade",
};

function buildOnFootControlRows(
  melee: MeleeWeaponId,
  throwable: ThrowableKind,
  classId: CommandoClassId,
): readonly PauseControlRow[] {
  return [
    {
      action: "Move / Look",
      xboxTokens: [{ glyph: "LS" }, " / ", { glyph: "RS" }],
      keyboardKeys: ["W A S D", "Mouse"],
    },
    {
      action: "Fire / Aim",
      xboxTokens: [{ glyph: "RT" }, " / ", { glyph: "LT" }],
      keyboardKeys: ["LMB", "RMB / E"],
    },
    {
      action: "Jump / Sprint",
      xboxTokens: [{ glyph: "A" }, " / ", { glyph: "LS" }, " Click"],
      keyboardKeys: ["Space", "Shift"],
    },
    {
      action: "Dodge (Moving) / Crouch",
      xboxTokens: [{ glyph: "DPAD" }, " ↓"],
      keyboardKeys: ["RMB+Space"],
    },
    {
      action: MELEE_WEAPON_SPECS[melee].name,
      xboxTokens: [{ glyph: "B" }],
      keyboardKeys: ["B"],
    },
    {
      action: "Reload / Hold to Interact",
      xboxTokens: [{ glyph: "X" }],
      keyboardKeys: ["R"],
    },
    {
      action: "Swap / Pick Weapon",
      xboxTokens: [{ glyph: "Y" }],
      keyboardKeys: ["Q", "1 2 3"],
    },
    {
      action: `Throw ${THROWABLE_NAMES[throwable]}`,
      xboxTokens: [{ glyph: "LB" }],
      keyboardKeys: ["G"],
    },
    {
      action: CLASS_SPECS[classId].skillName,
      xboxTokens: [{ glyph: "RB" }],
      keyboardKeys: ["F"],
    },
    {
      action: "Ping / Medkit",
      xboxTokens: [{ glyph: "DPAD" }, " ↑ / ", { glyph: "DPAD" }, " →"],
      keyboardKeys: ["RMB+Q", "RMB+G"],
    },
  ];
}

function buildVehicleControlRows(kind: VehicleKind): readonly PauseControlRow[] {
  return [
    {
      action: "Drive / Steer",
      xboxTokens: [{ glyph: "LS" }],
      keyboardKeys: ["W A S D"],
    },
    {
      action: `${VEHICLE_WEAPON_NAME[kind]} Aim / Fire`,
      xboxTokens: [{ glyph: "RS" }, " / ", { glyph: "RT" }],
      keyboardKeys: ["Mouse", "LMB"],
    },
    {
      action: "Steel Winch",
      xboxTokens: [{ glyph: "LT" }, " / ", { glyph: "LB" }],
      keyboardKeys: ["RMB", "Shift"],
    },
    {
      action: VEHICLE_SPECIAL_NAME[kind],
      xboxTokens: [{ glyph: "RB" }, " / ", { glyph: "A" }],
      keyboardKeys: ["F", "Space"],
    },
    {
      action: "Horn / Ping",
      xboxTokens: [{ glyph: "B" }, " / ", { glyph: "DPAD" }, " ↑"],
      keyboardKeys: ["B", "Q"],
    },
    {
      action: "Medkit / Camera",
      xboxTokens: [{ glyph: "DPAD" }, " → / ", { glyph: "DPAD" }, " ↓"],
      keyboardKeys: ["G", "3"],
    },
    {
      action: "Hold to Exit",
      xboxTokens: [{ glyph: "X" }],
      keyboardKeys: ["R"],
    },
  ];
}

function buildPauseTips(melee: MeleeWeaponId, vehicle: VehicleKind): readonly PauseTipSpec[] {
  const truck = VEHICLE_SPECS[vehicle].shortName;
  const meleeName = MELEE_WEAPON_SPECS[melee].name;
  const special = VEHICLE_SPECIAL_NAME[vehicle];
  return [
    {
      title: "FORTIFY THE HELIPAD",
      accentHex: "#3B82F6",
      xboxTokens: [
        "Nests and crates drop Spare Parts. At a helipad pad, tap ",
        { glyph: "Y" },
        " to pick a defence and hold ",
        { glyph: "X" },
        " to build it.",
      ],
      keyboardParts: [
        "Nests and crates drop Spare Parts. At a helipad pad, tap ",
        { key: "Q" },
        " to pick a defence and hold ",
        { key: "R" },
        " to build it.",
      ],
    },
    {
      title: "KILLING THE SLOB",
      accentHex: "#EF4444",
      xboxTokens: [
        "Aim with ",
        { glyph: "LT" },
        " at the glowing shoulder pustules for 2.5× damage. Move as soon as a slam or rush warning shows.",
      ],
      keyboardParts: [
        "Aim with ",
        { key: "RMB" },
        " at the glowing shoulder pustules for 2.5× damage. Move as soon as a slam or rush warning shows.",
      ],
    },
    {
      title: "GETTING UNSTUCK",
      accentHex: "#2CE66D",
      xboxTokens: [
        `In the ${truck}, hold `,
        { glyph: "LT" },
        " to winch out of mud or pull down the Blast Gate. Surrounded? ",
        { glyph: "RB" },
        ` sets off the ${special}.`,
      ],
      keyboardParts: [
        `In the ${truck}, hold `,
        { key: "RMB" },
        " to winch out of mud or pull down the Blast Gate. Surrounded? ",
        { key: "F" },
        ` sets off the ${special}.`,
      ],
    },
    {
      title: "ON FOOT IN A CROWD",
      accentHex: "#E8C938",
      xboxTokens: [
        `The ${meleeName} (`,
        { glyph: "B" },
        ") knocks attackers back but tires you after a few swings. It recovers when you stop.",
      ],
      keyboardParts: [
        `The ${meleeName} (`,
        { key: "B" },
        ") knocks attackers back but tires you after a few swings. It recovers when you stop.",
      ],
    },
  ];
}

const CLASS_ICON_PATHS: Readonly<Record<CommandoClassId, string>> = {
  strike:
    "M14 2.5 16.4 9l5.8-2.6-3.2 5.4L24.5 14l-6 1.8 2.8 5.2-5.4-3-1.9 6.5-1.9-6.5-5.4 3 2.8-5.2-6-1.8 5.5-2.2-3.2-5.4L11.6 9 14 2.5Z",
  operator:
    "M4 8h6l2 2h4l2-2h6v3h-5l-1 4 3 3-2 2-3-3h-4l-3 3-2-2 3-3-1-4H4V8Zm10 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z",
  medic: "M11 4h6v7h7v6h-7v7h-6v-7H4v-6h7V4Z",
  defender:
    "M14 3 23 7v6.5c0 5.4-3.8 9.9-9 11.5-5.2-1.6-9-6.1-9-11.5V7l9-4Zm0 5-4 6h3.5l-1 5 4.5-6.5h-3.4L14 8Z",
};

const WEAPON_SILHOUETTE_PATHS: Readonly<Record<WeaponId, string>> = {
  "assault-rifle":
    "M4 13h10l3-4h16v-2h5v2h10l2 2h14v2H50l-2 1h-8l1 6h-4l-1.5-5h-7l-2.5 5h-3.5l1.5-5h-8L7 19H4v-6Z",
  "holo-shotgun": "M3 14h11l3-3h10v-2h6v2h31v2.5H45v2.5H31v-2h-7l-5 5.5h-4.5l3-4.5H3v-1Z",
  "keris-smg":
    "M12 12h8l3-3h18v-2h4v2h11v3h-5v1.5h-7l1.5 6.5h-4l-1.5-5h-6l-2 5.5h-3.5l1.5-5.5h-6l-4 3h-4v-6Z",
  "mk110-sniper":
    "M2 13.5h11l2.5-2.5h9v-2.5h12v2.5h29v2H52l-2 1h-11l-1 4.5h-3.5l.8-4.5h-7l-2 4.5H22l1.5-4.5h-8L6 18H2v-4.5Z",
  "casull-revolver": "M16 11h10l2-2h18v2.5h6v2H37l-2 2.5h-7l-3.5 5.5h-5l3-6.5h-6.5V11Z",
  flamethrower:
    "M5 12h13l2-3h18l3 2h14l4-2 3 2-3 2.5-4-1.5H42v4H26v3h-4v-3h-6l-4 3H5v-7Zm23 2h10v-2H28v2Z",
  "thumper-gl": "M6 12h12l3-3h24v-1.5h4V9h10v5H45v1.5h-9l-2 4.5h-4l1.5-4.5h-9l-5 4H6v-7.5Z",
};

const HUD_STYLES = `
${VISOR_ACCENT_ORDER.map((id) => `.tc-hud-root[data-accent="${id}"] { --tc-user-accent: ${VISOR_ACCENT_META[id].hex}; }`).join("\n")}
.tc-hud-root {
  --tc-bg-obsidian: rgba(5, 5, 8, 0.92);
  --tc-surface-dark: rgba(12, 13, 17, 0.88);
  --tc-crimson-accent: #dc2626;
  --tc-crimson-bar: #b91c1c;
  --tc-crimson-fill: linear-gradient(90deg, rgba(118, 16, 22, 0.94) 0%, rgba(42, 7, 11, 0.82) 100%);
  --tc-focus-white: #ffffff;
  --tc-hairline: rgba(255, 255, 255, 0.16);
  --tc-hairline-strong: rgba(255, 255, 255, 0.48);
  --tc-hp-mint: #2ce66d;
  --tc-obj-gold: #e8c938;
  --tc-cobalt-tech: #3b82f6;
  --tc-text-primary: #f5f7fa;
  --tc-text-muted: #9ca3af;
  --tc-hud-shadow: 0 1px 4px rgba(0, 0, 0, 0.96), 0 0 11px rgba(0, 0, 0, 0.72);
  position: fixed;
  left: 50%;
  top: 50%;
  width: 1280px;
  height: 720px;
  transform-origin: center center;
  pointer-events: none;
  z-index: 4;
  font-family: "Bahnschrift", "Segoe UI", "Trebuchet MS", system-ui, -apple-system, sans-serif;
  color: var(--tc-text-primary);
  user-select: none;
  box-sizing: border-box;
  overflow: hidden;
}
.tc-hud-root * {
  box-sizing: border-box;
}
.tc-condensed {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", "Segoe UI", sans-serif;
}

/* ---- Flat Tactical PC Keycaps & Razor-White Focus ---- */
.tc-keycap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 22px;
  height: 20px;
  padding: 0 6px;
  border-radius: 2px;
  background: rgba(10, 12, 14, 0.78);
  border: 1px solid rgba(255, 255, 255, 0.62);
  color: #f5f7fa;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.45px;
  line-height: 1;
  text-shadow: none;
  white-space: nowrap;
}
.tc-keycap.inline {
  height: 18px;
  min-width: 19px;
  padding: 0 5px;
  font-size: 16px;
  margin: 0 2px;
}
.tc-focus-ring {
  outline: 2px solid #ffffff;
  outline-offset: -1px;
}

/* ---- Vignettes & Screen-Edge Blood Spatter ---- */
.tc-vignette {
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0;
  display: none;
  will-change: opacity;
  z-index: 1;
}
.tc-vignette.damage {
  background: radial-gradient(circle at center, rgba(220, 38, 38, 0) 48%, rgba(185, 20, 28, 0.74) 100%);
}
.tc-vignette canvas,
.tc-blood-spatter canvas {
  display: block;
  width: 100%;
  height: 100%;
}
@keyframes tc-heal-pulse {
  0%, 100% {
    opacity: 0.78;
  }
  50% {
    opacity: 1;
  }
}
.tc-vignette.heal {
  background: radial-gradient(
    ellipse at center,
    rgba(44, 230, 109, 0) 56%,
    rgba(44, 230, 109, 0.2) 84%,
    rgba(255, 208, 59, 0.24) 95%,
    rgba(255, 208, 59, 0.34) 100%
  );
  box-shadow:
    inset 0 0 44px rgba(255, 208, 59, 0.22),
    inset 0 0 88px rgba(44, 230, 109, 0.2);
}
.tc-vignette.heal.active {
  animation: tc-heal-pulse 1.5s ease-in-out infinite;
}
.tc-blood-spatter {
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0;
  display: none;
  will-change: opacity;
  z-index: 1;
}
/* ---- Live HUD Root (Playable Outpost Hub + Active Mission) ---- */
.tc-playing-hud {
  position: absolute;
  inset: 0;
  display: none;
  z-index: 2;
}
.tc-playing-hud.visible {
  display: block;
}

/* ---- Top-Left: Box-Free Floating Tactical Objectives & Radio ---- */
.tc-top-left {
  position: absolute;
  top: 22px;
  left: 28px;
  width: 400px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  contain: layout style;
}
.tc-hub-banner {
  display: none;
  flex-direction: column;
  gap: 5px;
  padding: 2px 6px 6px 0;
  background: linear-gradient(90deg, rgba(0, 0, 0, 0.42) 0%, rgba(0, 0, 0, 0) 100%);
  contain: layout style paint;
}
.tc-hub-banner.visible {
  display: flex;
}
.tc-hub-title {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 18px;
  font-weight: 900;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #f5f7fa;
  text-shadow: var(--tc-hud-shadow);
  line-height: 1.05;
}
.tc-obj-line {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.4px;
  color: #f5f7fa;
  text-shadow: var(--tc-hud-shadow);
  line-height: 1.25;
}
.tc-obj-line.secondary {
  font-size: 16px;
  color: rgba(245, 247, 250, 0.8);
}
.tc-diamond-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.92));
}
.tc-objective-card {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 2px 8px 6px 0;
  background: linear-gradient(90deg, rgba(0, 0, 0, 0.44) 0%, rgba(0, 0, 0, 0) 100%);
  contain: layout style paint;
}
.tc-objective-card.hidden {
  display: none;
}
.tc-stage-tag {
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: rgba(245, 247, 250, 0.72);
  text-shadow: var(--tc-hud-shadow);
}
.tc-obj-title {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 19px;
  font-weight: 900;
  letter-spacing: 1.2px;
  text-transform: uppercase;
  color: #ffffff;
  text-shadow: var(--tc-hud-shadow);
  line-height: 1.08;
}
.tc-obj-detail {
  font-size: 16px;
  font-weight: 700;
  color: #f5f7fa;
  text-shadow: var(--tc-hud-shadow);
}
.tc-gate-progress {
  display: none;
  width: 280px;
  margin-top: 2px;
}
.tc-gate-progress.visible {
  display: block;
}
.tc-gate-label {
  display: flex;
  justify-content: space-between;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  color: #e8c938;
  text-shadow: var(--tc-hud-shadow);
  margin-bottom: 3px;
}
.tc-bar-track {
  width: 100%;
  height: 6px;
  border-radius: 0;
  background: rgba(10, 12, 15, 0.8);
  border: 1px solid rgba(255, 255, 255, 0.24);
  overflow: hidden;
}
.tc-bar-fill {
  height: 100%;
  width: 100%;
  transform-origin: left center;
  transform: scaleX(0);
  will-change: transform;
  contain: layout style;
}
.tc-bar-fill.gate {
  background: linear-gradient(90deg, #ca8a04, #e8c938);
}
.tc-radio-banner {
  display: none;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-left: 2px solid #dc2626;
  background: linear-gradient(90deg, rgba(6, 7, 10, 0.84) 0%, rgba(6, 7, 10, 0.22) 100%);
  contain: layout style paint;
}
.tc-radio-banner.visible {
  display: flex;
}
.tc-radio-portrait {
  width: 30px;
  height: 30px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(12, 16, 22, 0.88);
  border: 1px solid rgba(255, 255, 255, 0.34);
  overflow: hidden;
}
.tc-radio-body {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.tc-radio-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 2px;
}
.tc-radio-dot {
  width: 6px;
  height: 6px;
  background: #dc2626;
}
.tc-radio-speaker {
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #e8c938;
  text-shadow: var(--tc-hud-shadow);
}
.tc-radio-text {
  font-size: 16px;
  font-weight: 700;
  line-height: 1.28;
  color: #f5f7fa;
  text-shadow: var(--tc-hud-shadow);
}

/* ---- Top-Center: Razor-Thin Hairline Compass, Compact Boss Bar & Extraction ---- */
.tc-top-center {
  position: absolute;
  top: 16px;
  left: 50%;
  transform: translateX(-50%);
  width: 440px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  contain: layout style;
  z-index: 4;
}
.tc-compass-strip {
  position: relative;
  width: 380px;
  height: 66px;
  display: flex;
  flex-direction: column;
  align-items: center;
  contain: layout style;
}
.tc-compass-pin-row {
  position: relative;
  width: 100%;
  height: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.tc-compass-pin {
  position: absolute;
  left: 50%;
  top: 0;
  margin-left: -46px;
  width: 92px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  will-change: transform;
  contain: layout style;
}
.tc-compass-chev {
  font-size: 16px;
  font-weight: 900;
  color: #e8c938;
  text-shadow: var(--tc-hud-shadow);
  opacity: 0;
  line-height: 1;
}
.tc-compass-chev.visible {
  opacity: 1;
}
.tc-compass-arrow {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  will-change: transform;
  contain: layout style;
  filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.94));
}
.tc-compass-dist {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.5px;
  color: #f5f7fa;
  text-shadow: var(--tc-hud-shadow);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.tc-compass-rail {
  position: relative;
  width: 100%;
  height: 1px;
  margin-top: 2px;
  background: linear-gradient(
    90deg,
    rgba(255, 255, 255, 0) 0%,
    rgba(255, 255, 255, 0.48) 18%,
    rgba(255, 255, 255, 0.58) 50%,
    rgba(255, 255, 255, 0.48) 82%,
    rgba(255, 255, 255, 0) 100%
  );
}
.tc-compass-center-notch {
  position: absolute;
  left: 50%;
  top: -2px;
  width: 2px;
  margin-left: -1px;
  height: 8px;
  background: var(--tc-user-accent);
}
.tc-compass-ticks {
  position: relative;
  width: 340px;
  height: 26px;
  margin-top: 2px;
  overflow: hidden;
  contain: strict;
}
.tc-compass-tape {
  position: absolute;
  left: 50%;
  top: 0;
  width: 0;
  height: 100%;
  will-change: transform;
}
.tc-compass-tick {
  position: absolute;
  top: 0;
  width: 44px;
  margin-left: -22px;
  display: flex;
  flex-direction: column;
  align-items: center;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  line-height: 1.1;
  font-weight: 700;
  letter-spacing: 0.4px;
  color: rgba(245, 247, 250, 0.72);
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.96);
}
.tc-compass-tick::before {
  content: "";
  display: block;
  width: 1px;
  height: 4px;
  background: rgba(255, 255, 255, 0.42);
}
.tc-compass-tick.cardinal {
  color: rgba(245, 247, 250, 0.9);
}
.tc-compass-tick.cardinal::before {
  height: 6px;
  background: rgba(255, 255, 255, 0.72);
}
.tc-compass-aux-pin {
  position: absolute;
  left: 50%;
  top: 46px;
  margin-left: -34px;
  width: 68px;
  display: none;
  align-items: center;
  justify-content: center;
  gap: 3px;
  padding: 0 3px;
  background: rgba(6, 10, 16, 0.96);
  will-change: transform;
  contain: layout style;
  z-index: 3;
}
.tc-compass-aux-pin.visible {
  display: flex;
}
.tc-compass-aux-pin.ping {
  color: #19b8ff;
}
.tc-compass-aux-pin.revive {
  color: #f8fafc;
}
.tc-compass-aux-dist {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  font-variant-numeric: tabular-nums;
  text-shadow: var(--tc-hud-shadow);
  white-space: nowrap;
}

/* ---- Box-Free 1px Gold Hairline Phase / Objective Transition Banner ---- */
.tc-phase-banner {
  display: none;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  width: 420px;
  padding: 6px 14px 7px;
  background: transparent;
  contain: layout style paint;
}
.tc-phase-banner.visible {
  display: flex;
}
.tc-phase-hairline {
  width: 100%;
  height: 1px;
  background: linear-gradient(
    90deg,
    rgba(232, 201, 56, 0) 0%,
    #e8c938 22%,
    #e8c938 78%,
    rgba(232, 201, 56, 0) 100%
  );
}
.tc-phase-title {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 20px;
  font-weight: 900;
  letter-spacing: 2.6px;
  text-transform: uppercase;
  color: #e8c938;
  text-shadow: var(--tc-hud-shadow);
  line-height: 1.05;
  text-align: center;
}
.tc-phase-sub {
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #f5f7fa;
  text-shadow: var(--tc-hud-shadow);
  line-height: 1.15;
  text-align: center;
}

/* ---- Sleek Compact Crimson Boss Bar & Telegraph ---- */
.tc-boss-bar {
  display: none;
  width: 440px;
  padding: 5px 10px 4px;
  background: linear-gradient(
    90deg,
    rgba(8, 6, 8, 0.25) 0%,
    rgba(12, 6, 8, 0.86) 15%,
    rgba(12, 6, 8, 0.86) 85%,
    rgba(8, 6, 8, 0.25) 100%
  );
  border-top: 1px solid rgba(220, 38, 38, 0.55);
  border-bottom: 1px solid rgba(255, 255, 255, 0.14);
  contain: layout style paint;
}
.tc-boss-bar.visible {
  display: block;
}
.tc-boss-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 3px;
}
.tc-boss-name {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #f5f7fa;
  text-shadow: var(--tc-hud-shadow);
}
.tc-boss-hp {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  color: #fca5a5;
  font-variant-numeric: tabular-nums;
  text-shadow: var(--tc-hud-shadow);
}
.tc-boss-track {
  height: 9px;
  border-radius: 0;
  background: rgba(14, 6, 8, 0.9);
  border: 1px solid rgba(220, 38, 38, 0.65);
  overflow: hidden;
}
.tc-boss-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #991b1b 0%, #dc2626 78%, #ef4444 100%);
  transform-origin: left center;
  transform: scaleX(1);
  will-change: transform;
  contain: layout style;
}
.tc-boss-hint {
  margin-top: 3px;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: rgba(252, 165, 165, 0.88);
  text-align: center;
  text-shadow: var(--tc-hud-shadow);
}
@keyframes tc-telegraph-pulse {
  0%, 100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.74;
    transform: scale(1.015);
  }
}
.tc-boss-telegraph {
  display: none;
  width: 440px;
  padding: 5px 14px;
  border-radius: 0;
  background: rgba(58, 7, 12, 0.92);
  border-top: 1px solid rgba(220, 38, 38, 0.7);
  border-bottom: 1px solid rgba(220, 38, 38, 0.7);
  border-left: 3px solid #dc2626;
  border-right: 3px solid #dc2626;
  color: #fff1f2;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  text-align: center;
  will-change: transform, opacity;
  animation: tc-telegraph-pulse 0.65s ease-in-out infinite;
}
.tc-boss-telegraph.visible {
  display: block;
}

/* ---- Sleek Sharp Extraction Bar ---- */
.tc-extract-bar {
  display: none;
  width: 440px;
  padding: 5px 10px 6px;
  background: rgba(6, 8, 11, 0.82);
  border-top: 2px solid #e8c938;
  border-bottom: 1px solid rgba(255, 255, 255, 0.16);
  contain: layout style paint;
}
.tc-extract-bar.visible {
  display: block;
}
.tc-extract-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}
.tc-extract-title {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #f5f7fa;
  text-shadow: var(--tc-hud-shadow);
}
.tc-extract-status {
  padding: 1px 7px;
  border-radius: 0;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  background: rgba(120, 18, 24, 0.85);
  border: 1px solid #dc2626;
  color: #fecaca;
}
.tc-extract-status.inside {
  background: rgba(12, 54, 28, 0.88);
  border-color: #2ce66d;
  color: #bbf7d0;
}
.tc-extract-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #e8c938, #2ce66d);
  transform-origin: left center;
  transform: scaleX(0);
  will-change: transform;
  contain: layout style;
}

/* ---- Top-Right: Borderless Compact Telemetry & Hub Range Status ---- */
.tc-top-right {
  position: absolute;
  top: 22px;
  right: 28px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  contain: layout style;
}
.tc-score-strip {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 2px 0 4px 12px;
  background: linear-gradient(270deg, rgba(0, 0, 0, 0.42) 0%, rgba(0, 0, 0, 0) 100%);
  contain: layout style paint;
}
.tc-score-strip.hidden {
  display: none;
}
.tc-stat-mini {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  line-height: 1.05;
  padding-left: 12px;
  border-left: 1px solid rgba(255, 255, 255, 0.18);
}
.tc-stat-mini:first-child {
  padding-left: 0;
  border-left: none;
}
.tc-stat-mini-lbl {
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: rgba(245, 247, 250, 0.66);
  text-shadow: var(--tc-hud-shadow);
}
.tc-stat-mini-val {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 19px;
  font-weight: 900;
  font-variant-numeric: tabular-nums;
  color: #f5f7fa;
  text-shadow: var(--tc-hud-shadow);
}
.tc-stat-mini-val.score {
  color: #e8c938;
}
.tc-stat-mini-val.horde {
  color: #ef4444;
}
.tc-hub-status-wrap {
  display: none;
  flex-direction: column;
  align-items: flex-end;
  gap: 5px;
  contain: layout style paint;
}
.tc-hub-status-wrap.visible {
  display: flex;
}
.tc-hub-op-chip {
  padding: 2px 0 2px 10px;
  border-left: 2px solid #dc2626;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #f5f7fa;
  text-shadow: var(--tc-hud-shadow);
  white-space: nowrap;
}
.tc-range-badge {
  display: none;
  align-items: center;
  gap: 8px;
  padding: 2px 0 2px 10px;
  border-left: 2px solid #2ce66d;
  background: linear-gradient(270deg, rgba(0, 0, 0, 0.4) 0%, rgba(0, 0, 0, 0) 100%);
}
.tc-range-badge.visible {
  display: inline-flex;
}
.tc-range-tag {
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #e8c938;
  text-shadow: var(--tc-hud-shadow);
}
.tc-range-stats {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #2ce66d;
  font-variant-numeric: tabular-nums;
  text-shadow: var(--tc-hud-shadow);
}
.tc-killfeed {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 3px;
  margin-top: 4px;
  pointer-events: none;
  contain: layout style;
}
.tc-killfeed-row {
  display: none;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  padding: 1px 7px 1px 12px;
  background: linear-gradient(270deg, rgba(5, 6, 9, 0.44) 0%, rgba(5, 6, 9, 0) 100%);
  border-right: 2px solid rgba(239, 68, 68, 0.82);
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  line-height: 1.15;
  color: #f5f7fa;
  text-shadow: var(--tc-hud-shadow);
  white-space: nowrap;
  will-change: opacity;
}
.tc-killfeed-row.headshot {
  border-right-color: #e8c938;
  color: #fef3c7;
}
.tc-kf-badge {
  display: none;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.95));
}
.tc-killfeed-row.headshot .tc-kf-badge {
  display: inline-flex;
}
.tc-kf-label {
  color: inherit;
}
.tc-kf-points {
  color: #e8c938;
  font-variant-numeric: tabular-nums;
}
.tc-killfeed-row.headshot .tc-kf-points {
  color: #f87171;
}

/* ---- Center Crosshair, Hitmarker & Tactical Context Prompt ---- */
.tc-crosshair {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 40px;
  height: 40px;
  margin-left: -20px;
  margin-top: -20px;
  pointer-events: none;
  will-change: transform;
  contain: layout style;
}
.tc-ch-arm {
  position: absolute;
  background: rgba(248, 250, 252, 0.9);
  box-shadow: 0 0 3px rgba(0, 0, 0, 0.95);
}
.tc-ch-top {
  left: 19.25px;
  top: 5px;
  width: 1.5px;
  height: 8px;
}
.tc-ch-bottom {
  left: 19.25px;
  bottom: 5px;
  width: 1.5px;
  height: 8px;
}
.tc-ch-left {
  top: 19.25px;
  left: 5px;
  width: 8px;
  height: 1.5px;
}
.tc-ch-right {
  top: 19.25px;
  right: 5px;
  width: 8px;
  height: 1.5px;
}
.tc-ch-dot {
  position: absolute;
  left: 19px;
  top: 19px;
  width: 2px;
  height: 2px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.92);
  box-shadow: 0 0 2px rgba(0, 0, 0, 0.95);
}
/* Aiming keeps a fine red reticle; only optics that draw their own reticle (ads-holo) hide it. */
.tc-crosshair.ads .tc-ch-arm {
  opacity: 0.75;
}
.tc-crosshair.ads .tc-ch-dot {
  left: 17.5px;
  top: 17.5px;
  width: 5px;
  height: 5px;
  background: #ff3b30;
  box-shadow: 0 0 3px rgba(0, 0, 0, 0.95);
}
.tc-crosshair.ads-holo .tc-ch-arm,
.tc-crosshair.ads-holo .tc-ch-bracket,
.tc-crosshair.ads-holo .tc-ch-dot,
.tc-crosshair.downed .tc-ch-arm,
.tc-crosshair.downed .tc-ch-bracket,
.tc-crosshair.downed .tc-ch-flame-ring {
  opacity: 0;
}
.tc-crosshair.vehicle .tc-ch-arm {
  background: rgba(232, 201, 56, 0.92);
}
.tc-ch-bracket {
  position: absolute;
  display: none;
  width: 8px;
  height: 8px;
  border-color: rgba(248, 250, 252, 0.92);
  border-style: solid;
  border-width: 0;
  filter: drop-shadow(0 0 2px rgba(0, 0, 0, 0.95));
}
.tc-ch-bracket.tl {
  left: 4px;
  top: 4px;
  border-top-width: 2px;
  border-left-width: 2px;
}
.tc-ch-bracket.tr {
  right: 4px;
  top: 4px;
  border-top-width: 2px;
  border-right-width: 2px;
}
.tc-ch-bracket.bl {
  left: 4px;
  bottom: 4px;
  border-bottom-width: 2px;
  border-left-width: 2px;
}
.tc-ch-bracket.br {
  right: 4px;
  bottom: 4px;
  border-bottom-width: 2px;
  border-right-width: 2px;
}
.tc-crosshair.reticle-shotgun .tc-ch-arm {
  display: none;
}
.tc-crosshair.reticle-shotgun .tc-ch-bracket {
  display: block;
}
.tc-ch-flame-ring {
  position: absolute;
  left: 4px;
  top: 4px;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: 1.5px dashed rgba(251, 146, 60, 0.9);
  display: none;
  filter: drop-shadow(0 0 3px rgba(0, 0, 0, 0.92));
}
.tc-crosshair.reticle-flamer .tc-ch-arm {
  opacity: 0.45;
}
.tc-crosshair.reticle-flamer .tc-ch-flame-ring {
  display: block;
}
.tc-crosshair.ads.reticle-flamer .tc-ch-flame-ring {
  opacity: 0.7;
}
.tc-crosshair.ads-holo.reticle-flamer .tc-ch-flame-ring {
  opacity: 0;
}
.tc-ch-melee-flash {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  display: none;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 18px;
  font-weight: 900;
  letter-spacing: 3px;
  color: #fef08a;
  text-shadow: 0 0 6px rgba(239, 68, 68, 0.9), 0 1px 3px rgba(0, 0, 0, 0.96);
  white-space: nowrap;
}
.tc-crosshair.melee-active .tc-ch-melee-flash {
  display: block;
}

/* ---- Directional Red Damage Hit-Arc ---- */
.tc-hit-arc {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 148px;
  height: 148px;
  margin-left: -74px;
  margin-top: -74px;
  display: none;
  opacity: 0;
  pointer-events: none;
  will-change: transform, opacity;
  z-index: 3;
}
.tc-hit-arc svg {
  display: block;
  width: 148px;
  height: 148px;
  filter: drop-shadow(0 0 6px rgba(220, 38, 38, 0.85));
}

/* ---- Projected World-Space Ping & Revive Markers ---- */
.tc-world-ping {
  position: absolute;
  left: 0;
  top: 0;
  display: none;
  flex-direction: column;
  align-items: center;
  margin-left: -34px;
  margin-top: -46px;
  width: 68px;
  pointer-events: none;
  will-change: transform;
  z-index: 3;
}
.tc-world-ping.visible {
  display: flex;
}
.tc-world-ping-dist {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.6px;
  color: #e0f2fe;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.96), 0 0 8px rgba(25, 184, 255, 0.72);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.tc-world-ping-needle {
  width: 1.5px;
  height: 18px;
  background: linear-gradient(180deg, #19b8ff 0%, rgba(25, 184, 255, 0.15) 100%);
  box-shadow: 0 0 6px rgba(25, 184, 255, 0.85);
}
.tc-world-revive {
  position: absolute;
  left: 0;
  top: 0;
  display: none;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  margin-left: -26px;
  margin-top: -32px;
  width: 52px;
  pointer-events: none;
  will-change: transform;
  z-index: 3;
}
.tc-world-revive.visible {
  display: flex;
}
.tc-world-revive-dist {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.5px;
  color: #f8fafc;
  text-shadow: var(--tc-hud-shadow);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* ---- Player Downed Bleedout Overlay ---- */
.tc-downed-overlay {
  position: absolute;
  inset: 0;
  display: none;
  flex-direction: column;
  align-items: center;
  justify-content: flex-end;
  padding-bottom: 132px;
  background: radial-gradient(circle at center, rgba(120, 12, 18, 0) 50%, rgba(127, 15, 22, 0.36) 100%);
  pointer-events: none;
  z-index: 3;
  contain: layout style;
}
.tc-downed-overlay.visible {
  display: flex;
}
.tc-downed-ring-wrap {
  position: relative;
  width: 72px;
  height: 72px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 6px;
}
.tc-downed-ring-wrap svg {
  position: absolute;
  inset: 0;
  width: 72px;
  height: 72px;
}
.tc-downed-sec {
  position: relative;
  z-index: 1;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 22px;
  font-weight: 900;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
  text-shadow: var(--tc-hud-shadow);
}
.tc-downed-title {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 18px;
  font-weight: 900;
  letter-spacing: 2.2px;
  text-transform: uppercase;
  color: #fecaca;
  text-shadow: var(--tc-hud-shadow);
}
.tc-downed-prompt {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #38bdf8;
  text-shadow: var(--tc-hud-shadow);
}
.tc-hitmarker {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 34px;
  height: 34px;
  margin-left: -17px;
  margin-top: -17px;
  display: none;
  pointer-events: none;
  will-change: transform;
  filter: drop-shadow(0 0 2px rgba(0, 0, 0, 0.92));
}
.tc-hitmarker.visible {
  display: block;
}
.tc-hitmarker.crit {
  transform: scale(1.08);
}
.tc-hitmarker.kill {
  transform: scale(1.24);
  filter: drop-shadow(0 0 6px rgba(239, 68, 68, 0.85));
}
.tc-hm-kill-outer {
  opacity: 0;
}
.tc-hitmarker.kill .tc-hm-kill-outer {
  opacity: 1;
}
.tc-hitmarker-crit-tag {
  position: absolute;
  left: 50%;
  top: -17px;
  transform: translateX(-50%);
  display: none;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  color: #f5b82e;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.96);
  white-space: nowrap;
}
.tc-hitmarker.crit .tc-hitmarker-crit-tag {
  display: block;
}
.tc-hitmarker.kill.crit .tc-hitmarker-crit-tag {
  color: #ef4444;
}
.tc-grenade-hazard {
  position: absolute;
  left: 50%;
  bottom: 146px;
  margin-left: -34px;
  width: 68px;
  display: none;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  pointer-events: none;
  will-change: transform;
  contain: layout style;
}
.tc-grenade-hazard.visible {
  display: flex;
}
.tc-grenade-diamond-stage {
  position: relative;
  width: 46px;
  height: 46px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.tc-grenade-diamond {
  position: absolute;
  width: 32px;
  height: 32px;
  transform: rotate(45deg);
  background: rgba(24, 6, 8, 0.84);
  border: 2px solid #dc2626;
  box-shadow: 0 0 10px rgba(220, 38, 38, 0.58);
}
.tc-grenade-hazard.urgent .tc-grenade-diamond {
  border-color: #fca5a5;
  background: rgba(112, 14, 18, 0.92);
  box-shadow: 0 0 16px rgba(239, 68, 68, 0.9);
}
.tc-grenade-diamond-icon {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #ffffff;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.95));
}
.tc-grenade-hazard-dir {
  position: absolute;
  inset: -6px;
  display: none;
  align-items: flex-start;
  justify-content: center;
  pointer-events: none;
  will-change: transform;
}
.tc-grenade-hazard-dir.visible {
  display: flex;
}
.tc-grenade-hazard-dist {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  line-height: 1;
  color: #fecaca;
  font-variant-numeric: tabular-nums;
  text-shadow: var(--tc-hud-shadow);
}
.tc-prompt-pill {
  position: absolute;
  left: 50%;
  bottom: 84px;
  transform: translateX(-50%);
  display: none;
  align-items: center;
  gap: 10px;
  padding: 0;
  background: transparent;
  border: none;
  color: #ffffff;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  white-space: nowrap;
  pointer-events: none;
  contain: layout style;
}
.tc-prompt-pill.visible {
  display: inline-flex;
}
.tc-prompt-ring-wrap {
  position: relative;
  width: 44px;
  height: 44px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.tc-prompt-ring-svg {
  position: absolute;
  inset: 0;
  width: 44px;
  height: 44px;
  display: none;
  pointer-events: none;
  filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.86));
}
.tc-prompt-ring-svg.visible {
  display: block;
}
.tc-prompt-badge-slot {
  position: relative;
  z-index: 1;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: rgba(14, 16, 20, 0.78);
  border: 1px solid rgba(255, 255, 255, 0.65);
  box-shadow: 0 1px 6px rgba(0, 0, 0, 0.74);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.tc-prompt-key {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  padding: 0;
  color: #ffffff;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  line-height: 1;
  letter-spacing: 0.2px;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.92);
}
.tc-prompt-key.compact {
  font-size: 16px;
  letter-spacing: 0.1px;
}
.tc-prompt-label {
  color: #ffffff;
  text-shadow:
    0 1px 4px rgba(0, 0, 0, 0.96),
    0 0 10px rgba(0, 0, 0, 0.75);
  line-height: 1.1;
}
.tc-prompt-pill.winch .tc-prompt-label {
  color: #fef3c7;
}
.tc-prompt-pill.hub .tc-prompt-label {
  color: #ffffff;
}
.tc-prompt-pill.fortification .tc-prompt-label {
  color: #eff6ff;
}

/* ---- Bottom-Left: 3-Row Squad Vitals Strip + Box-Free Self Vitals & Diamond Class Skill ---- */
.tc-bottom-left {
  position: absolute;
  left: 28px;
  bottom: 24px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 4px 12px 2px 0;
  background: linear-gradient(90deg, rgba(0, 0, 0, 0.38) 0%, rgba(0, 0, 0, 0) 100%);
  contain: layout style paint;
}
@keyframes tc-ecg-pulse {
  0%, 100% {
    opacity: 0.72;
  }
  50% {
    opacity: 1;
  }
}
.tc-squad-vitals {
  display: none;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 4px;
  contain: layout style;
}
.tc-squad-vitals.visible {
  display: flex;
}
.tc-sq-row {
  display: none;
  align-items: center;
  gap: 7px;
  width: 224px;
  padding: 2px 8px 2px 3px;
  background: linear-gradient(90deg, rgba(8, 11, 16, 0.56) 0%, rgba(8, 11, 16, 0.08) 100%);
  border-left: 2px solid rgba(255, 255, 255, 0.22);
  contain: layout style paint;
}
.tc-sq-row.visible {
  display: flex;
}
.tc-sq-row.downed {
  background: linear-gradient(
    90deg,
    rgba(32, 74, 118, 0.84) 0%,
    rgba(28, 66, 108, 0.7) 68%,
    rgba(28, 66, 108, 0.08) 100%
  );
  border-left: 2px solid #38bdf8;
}
.tc-sq-avatar-wrap {
  position: relative;
  width: 28px;
  height: 28px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(10, 14, 20, 0.84);
  border: 1px solid rgba(255, 255, 255, 0.28);
}
.tc-sq-row.downed .tc-sq-avatar-wrap {
  background: transparent;
  border-color: transparent;
}
.tc-sq-portrait {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
}
.tc-sq-row.downed .tc-sq-portrait {
  display: none;
}
.tc-sq-mini-emblem {
  position: absolute;
  left: -3px;
  bottom: -3px;
  width: 13px;
  height: 13px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(7, 10, 14, 0.94);
  border: 1px solid rgba(255, 255, 255, 0.45);
}
.tc-sq-row.downed .tc-sq-mini-emblem {
  display: none;
}
.tc-sq-downed-skull {
  display: none;
  align-items: center;
  justify-content: center;
}
.tc-sq-row.downed .tc-sq-downed-skull {
  display: flex;
}
.tc-sq-mid {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.tc-sq-name-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}
.tc-sq-name {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  color: #f5f7fa;
  text-shadow: var(--tc-hud-shadow);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  line-height: 1;
}
.tc-sq-name-diamond {
  color: #38bdf8;
  margin-right: 3px;
  font-size: 16px;
}
.tc-sq-downed-tag {
  display: none;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.6px;
  color: #bae6fd;
  font-variant-numeric: tabular-nums;
  text-shadow: var(--tc-hud-shadow);
  white-space: nowrap;
}
.tc-sq-row.downed .tc-sq-downed-tag {
  display: inline;
}
.tc-sq-hp-track {
  height: 4px;
  width: 100%;
  background: rgba(8, 12, 14, 0.84);
  overflow: hidden;
}
.tc-sq-row.downed .tc-sq-hp-track {
  display: none;
}
.tc-sq-hp-fill {
  height: 100%;
  width: 100%;
  background: #2ce66d;
  transform-origin: left center;
  transform: scaleX(1);
  will-change: transform;
}
.tc-sq-hp-fill.mid {
  background: #e8c938;
}
.tc-sq-hp-fill.low {
  background: #dc2626;
}
.tc-sq-ecg-wrap {
  display: none;
  width: 100%;
  height: 12px;
  align-items: center;
  will-change: opacity;
  animation: tc-ecg-pulse 1.1s ease-in-out infinite;
}
.tc-sq-row.downed .tc-sq-ecg-wrap {
  display: flex;
}
.tc-sq-micro-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  color: rgba(245, 247, 250, 0.84);
  font-variant-numeric: tabular-nums;
  text-shadow: var(--tc-hud-shadow);
  line-height: 1;
}
.tc-sq-row.downed .tc-sq-micro-row {
  display: none;
}
.tc-sq-micro-item {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}
.tc-sq-micro-item.parts {
  color: #e8c938;
}
.tc-sq-skill-diamond {
  width: 11px;
  height: 11px;
  flex-shrink: 0;
  transform: rotate(45deg);
  border: 1.5px solid rgba(148, 163, 184, 0.48);
  background: rgba(12, 18, 26, 0.72);
  margin-left: 2px;
}
.tc-sq-skill-diamond.ready {
  border-color: #32f5c8;
  background: rgba(50, 245, 200, 0.35);
  box-shadow: 0 0 7px rgba(50, 245, 200, 0.85);
}
.tc-sq-row.downed .tc-sq-skill-diamond {
  display: none;
}

.tc-hearts-row {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 12px;
}
.tc-heart-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: rgba(148, 163, 184, 0.32);
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.92));
}
.tc-heart-icon.filled {
  color: #2ce66d;
}
.tc-vitals-main-row {
  display: flex;
  align-items: flex-end;
  gap: 10px;
}
.tc-vitals-emblem {
  width: 34px;
  height: 34px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(8, 10, 13, 0.78);
  border: 1px solid var(--tc-user-accent);
  border-radius: 0;
  flex-shrink: 0;
}
.tc-vitals-bars-col {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 152px;
}
.tc-class-tag-row {
  display: flex;
  align-items: center;
  gap: 5px;
}
.tc-class-patch {
  display: flex;
  color: var(--tc-user-accent);
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.9));
}
.tc-class-tag {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: rgba(245, 247, 250, 0.92);
  text-shadow: var(--tc-hud-shadow);
  line-height: 1;
}
.tc-hp-track {
  height: 10px;
  border-radius: 0;
  background: rgba(8, 12, 10, 0.78);
  border-right: 1px solid rgba(255, 255, 255, 0.65);
  overflow: hidden;
}
.tc-hp-fill {
  height: 100%;
  width: 100%;
  background: #2ce66d;
  transform-origin: left center;
  transform: scaleX(1);
  will-change: transform;
  contain: layout style;
}
.tc-hp-fill.mid {
  background: #e8c938;
}
.tc-hp-fill.low {
  background: #dc2626;
}
.tc-hp-fill.overheal {
  background: #38bdf8;
}
.tc-hp-readout {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 34px;
  font-weight: 900;
  line-height: 0.84;
  letter-spacing: -0.5px;
  font-variant-numeric: tabular-nums;
  color: #ffffff;
  text-shadow: var(--tc-hud-shadow);
  min-width: 44px;
}
.tc-hp-readout.mid {
  color: #e8c938;
}
.tc-hp-readout.low {
  color: #ef4444;
}
.tc-hp-readout.overheal {
  color: #38bdf8;
}
.tc-onfoot-row {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  margin-left: 4px;
}
.tc-onfoot-row.hidden {
  display: none;
}
.tc-skill-pill {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}
.tc-skill-diamond-wrap {
  position: relative;
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.tc-skill-diamond {
  position: absolute;
  width: 26px;
  height: 26px;
  transform: rotate(45deg);
  background: rgba(8, 12, 18, 0.82);
  border: 1.5px solid rgba(255, 255, 255, 0.82);
}
.tc-skill-pill.active .tc-skill-diamond {
  border-color: #2ce66d;
  background: rgba(14, 58, 30, 0.86);
}
.tc-skill-pill.cooldown .tc-skill-diamond {
  border-color: rgba(255, 255, 255, 0.34);
  background: rgba(8, 10, 14, 0.72);
}
.tc-skill-emblem {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.9));
}
.tc-skill-pill.cooldown .tc-skill-emblem {
  opacity: 0.45;
}
.tc-skill-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  line-height: 1.05;
}
.tc-skill-top-line {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.tc-skill-name {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: rgba(245, 247, 250, 0.92);
  text-shadow: var(--tc-hud-shadow);
  white-space: nowrap;
}
.tc-skill-status {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  color: #2ce66d;
  font-variant-numeric: tabular-nums;
  text-shadow: var(--tc-hud-shadow);
}
.tc-skill-pill.cooldown .tc-skill-status {
  color: #9ca3af;
}
.tc-vitals-sub-row {
  display: flex;
  align-items: center;
  gap: 14px;
  padding-left: 2px;
}
.tc-spare-parts-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  contain: layout style paint;
}
.tc-spare-parts-badge.hidden {
  display: none;
}
.tc-spare-parts-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.92));
}
.tc-spare-parts-main {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #e8c938;
  font-variant-numeric: tabular-nums;
  text-shadow: var(--tc-hud-shadow);
}
.tc-spare-parts-badge.empty .tc-spare-parts-main {
  color: rgba(245, 247, 250, 0.54);
}
.tc-spare-parts-badge.empty .tc-spare-parts-icon {
  opacity: 0.45;
}
.tc-medkit-slot {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  color: #f5f7fa;
  font-variant-numeric: tabular-nums;
  text-shadow: var(--tc-hud-shadow);
  white-space: nowrap;
}
.tc-medkit-slot.empty {
  color: rgba(245, 247, 250, 0.45);
}
.tc-dpad-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 18px;
  padding: 0 5px;
  border-radius: 2px;
  background: rgba(15, 23, 42, 0.86);
  border: 1px solid rgba(148, 163, 184, 0.65);
  color: #f8fafc;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  line-height: 1;
  text-shadow: none;
}
.tc-sludge-seed-badge {
  display: none;
  align-items: center;
  gap: 4px;
  padding: 1px 6px;
  background: rgba(12, 36, 58, 0.84);
  border: 1px solid #38bdf8;
  color: #bae6fd;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  text-shadow: var(--tc-hud-shadow);
  white-space: nowrap;
}
.tc-sludge-seed-badge.visible {
  display: inline-flex;
}
.tc-sludge-row {
  display: none;
  flex-direction: column;
  gap: 2px;
  width: 204px;
}
.tc-sludge-row.visible {
  display: flex;
}
.tc-sludge-head {
  display: flex;
  justify-content: space-between;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  color: #2ce66d;
  text-shadow: var(--tc-hud-shadow);
}
.tc-sludge-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #16a34a, #2ce66d);
  transform-origin: left center;
  transform: scaleX(0);
  will-change: transform;
  contain: layout style;
}
.tc-vehicle-recover-badge {
  display: none;
  padding: 2px 8px;
  border-radius: 0;
  background: rgba(12, 10, 8, 0.82);
  border-left: 2px solid #e8c938;
  color: #fde68a;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  width: fit-content;
}
.tc-vehicle-recover-badge.visible {
  display: block;
}

/* ---- Bottom-Center Floating Maverick Control Strip & Mud Alert ---- */
.tc-veh-bottom-center {
  position: absolute;
  left: 50%;
  bottom: 20px;
  transform: translateX(-50%);
  display: none;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  contain: layout style;
}
.tc-veh-bottom-center.visible {
  display: flex;
}
.tc-mud-badge {
  display: none;
  padding: 3px 12px;
  border-radius: 0;
  background: rgba(58, 12, 10, 0.88);
  border-left: 3px solid #e8c938;
  border-right: 3px solid #e8c938;
  color: #fef08a;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
}
.tc-mud-badge.visible {
  display: inline-block;
}
.tc-veh-control-strip {
  display: inline-flex;
  align-items: center;
  gap: 16px;
  padding: 3px 14px;
  background: linear-gradient(
    90deg,
    rgba(0, 0, 0, 0) 0%,
    rgba(0, 0, 0, 0.44) 15%,
    rgba(0, 0, 0, 0.44) 85%,
    rgba(0, 0, 0, 0) 100%
  );
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #f5f7fa;
  text-shadow: var(--tc-hud-shadow);
  white-space: nowrap;
}
.tc-hint-inline {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

/* ---- Bottom-Right: Box-Free Weapon Stack & Authentic Maverick Cluster ---- */
.tc-bottom-right {
  position: absolute;
  right: 28px;
  bottom: 24px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  contain: layout style paint;
}
.tc-onfoot-weapons {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 5px;
  padding: 4px 0 2px 14px;
  background: linear-gradient(270deg, rgba(0, 0, 0, 0.4) 0%, rgba(0, 0, 0, 0) 100%);
}
.tc-onfoot-weapons.hidden {
  display: none;
}
.tc-weapon-slots {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
}
.tc-wslot {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: rgba(245, 247, 250, 0.36);
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  text-shadow: var(--tc-hud-shadow);
}
.tc-wslot-svg {
  display: inline-flex;
  align-items: center;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.9));
}
.tc-wslot-key {
  font-size: 16px;
  opacity: 0.72;
  min-width: 12px;
  text-align: right;
}
.tc-wslot.active {
  color: #f4f7fa;
}
.tc-wslot.active .tc-wslot-svg {
  filter: drop-shadow(0 0 6px rgba(244, 247, 250, 0.35));
}
.tc-weapon-meta-row {
  display: flex;
  align-items: baseline;
  justify-content: flex-end;
  gap: 10px;
}
.tc-weapon-name {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: rgba(245, 247, 250, 0.8);
  text-shadow: var(--tc-hud-shadow);
}
.tc-ammo-counter {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}
.tc-ammo-mag {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 38px;
  font-weight: 900;
  color: #ffffff;
  text-shadow: var(--tc-hud-shadow);
  line-height: 0.86;
}
.tc-ammo-mag.low {
  color: #dc2626;
}
.tc-ammo-sep {
  width: 1.5px;
  height: 26px;
  background: rgba(255, 255, 255, 0.84);
}
.tc-ammo-res {
  min-width: 48px;
  padding: 3px 8px;
  border-radius: 0;
  border: 1px solid rgba(255, 255, 255, 0.45);
  background: rgba(8, 10, 13, 0.56);
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 20px;
  font-weight: 800;
  color: #f5f7fa;
  text-align: center;
  line-height: 1;
}
.tc-ammo-res.empty-reserve {
  background: #dc2626;
  border-color: #fca5a5;
  color: #ffffff;
}
.tc-reload-wrap {
  display: none;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  width: 170px;
}
.tc-reload-wrap.visible {
  display: flex;
}
.tc-reload-label {
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  color: #e8c938;
  text-shadow: var(--tc-hud-shadow);
}
.tc-bar-fill.reload {
  background: #e8c938;
}
.tc-weapons-sub-row {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 14px;
  margin-top: 2px;
}
.tc-grenade-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #f5f7fa;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.6px;
  font-variant-numeric: tabular-nums;
  text-shadow: var(--tc-hud-shadow);
  white-space: nowrap;
}
.tc-grenade-pill.empty {
  color: rgba(245, 247, 250, 0.6);
}
@keyframes tc-dry-shake-a {
  0%, 100% { transform: translateX(0); opacity: 1; }
  20%, 60% { transform: translateX(-6px); opacity: 0.55; }
  40%, 80% { transform: translateX(6px); opacity: 1; }
}
@keyframes tc-dry-shake-b {
  0%, 100% { transform: translateX(0); opacity: 1; }
  20%, 60% { transform: translateX(-6px); opacity: 0.55; }
  40%, 80% { transform: translateX(6px); opacity: 1; }
}
.tc-grenade-pill.empty.dry-a {
  color: #ff6b5e;
  animation: tc-dry-shake-a 0.36s ease-out 1;
}
.tc-grenade-pill.empty.dry-b {
  color: #ff6b5e;
  animation: tc-dry-shake-b 0.36s ease-out 1;
}
.tc-melee-hint {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  color: rgba(245, 247, 250, 0.88);
  text-shadow: var(--tc-hud-shadow);
}
.tc-melee-stamina {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-left: 2px;
}
.tc-melee-pip {
  position: relative;
  width: 10px;
  height: 4px;
  background: rgba(255, 255, 255, 0.22);
  overflow: hidden;
}
.tc-melee-pip-fill {
  position: absolute;
  inset: 0;
  background: #e8edf2;
  transform-origin: left center;
  transform: scaleX(1);
}
.tc-melee-pip-fill.recharging {
  background: #f59e20;
}

/* ---- Maverick 4x4 Authentic Bottom-Right Cluster (Winch + EMP Diamond + 3 Circular SVG Gauges) ---- */
.tc-vehicle-hud {
  display: none;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  contain: layout style paint;
}
.tc-vehicle-hud.visible {
  display: flex;
}
.tc-veh-header {
  display: flex;
  align-items: baseline;
  justify-content: flex-end;
  gap: 10px;
}
.tc-veh-title {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: rgba(245, 247, 250, 0.78);
  text-shadow: var(--tc-hud-shadow);
}
.tc-veh-speed {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 24px;
  font-weight: 900;
  line-height: 0.9;
  color: #f5f7fa;
  font-variant-numeric: tabular-nums;
  text-shadow: var(--tc-hud-shadow);
}
.tc-turret-panel {
  display: none;
  align-items: flex-end;
  gap: 18px;
}
.tc-turret-panel.visible {
  display: flex;
}
.tc-veh-winch-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
}
.tc-veh-winch-circle {
  width: 42px;
  height: 42px;
  border-radius: 50%;
  background: rgba(10, 12, 16, 0.72);
  border: 1.5px solid rgba(255, 255, 255, 0.34);
  display: flex;
  align-items: center;
  justify-content: center;
  color: rgba(245, 247, 250, 0.56);
}
.tc-veh-winch-col.ready .tc-veh-winch-circle {
  border-color: #2ce66d;
  color: #2ce66d;
}
.tc-veh-winch-col.active .tc-veh-winch-circle {
  border-color: #e8c938;
  background: rgba(74, 52, 10, 0.78);
  color: #e8c938;
}
.tc-veh-sub-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: rgba(245, 247, 250, 0.86);
  text-shadow: var(--tc-hud-shadow);
  white-space: nowrap;
}
.tc-veh-emp-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}
.tc-emp-diamond-box {
  position: relative;
  width: 60px;
  height: 60px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.tc-emp-diamond-shape {
  position: absolute;
  width: 44px;
  height: 44px;
  transform: rotate(45deg);
  background: rgba(10, 12, 16, 0.78);
  border: 1.5px solid rgba(255, 255, 255, 0.42);
}
.tc-veh-emp-col.ready .tc-emp-diamond-shape {
  border-color: #ffffff;
  background: rgba(14, 16, 22, 0.82);
}
.tc-emp-diamond-icon {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: rgba(245, 247, 250, 0.42);
  filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.92));
}
.tc-veh-emp-col.ready .tc-emp-diamond-icon {
  color: #ffffff;
}
.tc-veh-gauges-stack {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 5px;
}
.tc-veh-gauge-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.tc-veh-gauge-val {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.5px;
  color: rgba(245, 247, 250, 0.82);
  font-variant-numeric: tabular-nums;
  text-shadow: var(--tc-hud-shadow);
  min-width: 34px;
  text-align: right;
}
.tc-veh-gauge-ring {
  position: relative;
  width: 34px;
  height: 34px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.tc-veh-gauge-ring svg {
  display: block;
  width: 34px;
  height: 34px;
}
.tc-ring-bg {
  fill: rgba(8, 10, 14, 0.74);
  stroke: rgba(255, 255, 255, 0.22);
  stroke-width: 2.4;
}
.tc-ring-fg {
  fill: none;
  stroke-width: 2.6;
  stroke-linecap: butt;
  transform: rotate(-90deg);
  transform-origin: 17px 17px;
}
.tc-ring-fg.turret {
  stroke: #e8c938;
}
.tc-ring-fg.armor {
  stroke: #f5f7fa;
}
.tc-ring-fg.armor.low {
  stroke: #dc2626;
}
.tc-ring-fg.fuel {
  stroke: #e8c938;
}
.tc-ring-fg.fuel.low {
  stroke: #dc2626;
}

/* ---- Shared Obsidian + Blood Crimson Modal Base ---- */
.tc-overlay {
  position: absolute;
  inset: 0;
  display: none;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 24px 36px;
  pointer-events: auto;
  z-index: 5;
}
.tc-overlay.visible {
  display: flex;
}
.tc-kicker {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #dc2626;
}
.tc-title-sub {
  margin-top: 4px;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #9ca3af;
}
.tc-best-badge {
  padding: 6px 12px;
  border-radius: 0;
  background: rgba(12, 13, 17, 0.88);
  border: 1px solid rgba(255, 255, 255, 0.22);
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  min-width: 224px;
}
.tc-best-top {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  color: #e8c938;
  font-variant-numeric: tabular-nums;
}
.tc-best-sub {
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.4px;
  color: #9ca3af;
  font-variant-numeric: tabular-nums;
}
.tc-close-btn {
  padding: 7px 14px;
  border-radius: 0;
  border: 1px solid rgba(255, 255, 255, 0.34);
  background: rgba(12, 13, 17, 0.9);
  color: #f5f7fa;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  cursor: pointer;
}
.tc-close-btn:hover {
  border-color: #ffffff;
  background: rgba(110, 16, 22, 0.65);
}
.tc-btn {
  min-width: 210px;
  padding: 11px 20px;
  border-radius: 0;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 17px;
  font-weight: 800;
  letter-spacing: 1.6px;
  text-transform: uppercase;
  cursor: pointer;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(14, 15, 19, 0.86);
  color: #f5f7fa;
}
.tc-btn.primary {
  background: linear-gradient(180deg, #b91c1c 0%, #7f1d1d 100%);
  border-color: #ef4444;
  color: #ffffff;
}
.tc-btn.selected {
  background: var(--tc-crimson-fill);
  border-color: #ffffff;
  color: #ffffff;
}
.tc-btn.primary.selected {
  background: linear-gradient(180deg, #dc2626 0%, #991b1b 100%);
  border-color: #ffffff;
  color: #ffffff;
}
.tc-hints-footer {
  width: 100%;
  max-width: 1208px;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  flex-wrap: wrap;
  gap: 14px;
  padding: 4px 0 0;
  border-radius: 0;
  background: transparent;
  border: none;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.6px;
  color: rgba(245, 247, 250, 0.84);
}

/* ---- Barracks // OPS Mission Terminal Overlay (Obsidian + Blood Crimson + Razor White) ---- */
.tc-barracks-overlay {
  background:
    radial-gradient(ellipse at 0% 50%, rgba(118, 14, 20, 0.28) 0%, rgba(5, 5, 7, 0) 46%),
    rgba(5, 5, 7, 0.96);
  justify-content: space-between;
  gap: 8px;
  padding: 14px 36px 12px;
}
.tc-barracks-frame {
  width: 100%;
  max-width: 1208px;
  display: flex;
  flex-direction: column;
  gap: 11px;
  flex: 1;
  min-height: 0;
  padding: 0;
  border-radius: 0;
  background: transparent;
  border: none;
}
.tc-barracks-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding-bottom: 8px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.16);
}
.tc-barracks-title-wrap {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.tc-barracks-title {
  margin: 0;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 30px;
  font-weight: 900;
  letter-spacing: 2.2px;
  text-transform: uppercase;
  color: #ffffff;
  line-height: 1;
}
.tc-camp-tabs {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
}
.tc-camp-tab {
  padding: 3px 10px;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #9ca3af;
  border-bottom: 2px solid transparent;
}
.tc-camp-tab.active {
  color: #ffffff;
  background: linear-gradient(180deg, rgba(125, 16, 22, 0.56) 0%, rgba(125, 16, 22, 0.88) 100%);
  border-bottom-color: #dc2626;
}
.tc-barracks-header-right {
  display: flex;
  align-items: center;
  gap: 10px;
}
.tc-terminal-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 2px 0 2px 12px;
  border-radius: 0;
  background: transparent;
  border-left: 2px solid rgba(255, 255, 255, 0.14);
}
.tc-terminal-section.focused {
  border-left-color: #dc2626;
}
.tc-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 4px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.12);
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #9ca3af;
}
.tc-terminal-section.focused .tc-section-head {
  color: #f5f7fa;
  border-bottom-color: rgba(220, 38, 38, 0.55);
}
.tc-op-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
}
.tc-op-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 6px;
  padding: 10px 12px;
  border-radius: 0;
  background: rgba(13, 14, 18, 0.92);
  border: 1px solid rgba(255, 255, 255, 0.18);
  color: #f5f7fa;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
}
.tc-op-card:hover {
  border-color: rgba(255, 255, 255, 0.55);
}
.tc-op-card.selected {
  background: linear-gradient(90deg, rgba(110, 16, 22, 0.72) 0%, rgba(28, 6, 10, 0.88) 100%);
  border-color: #dc2626;
}
.tc-op-card.tc-focus-ring {
  border-color: #ffffff;
}
.tc-op-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.tc-op-code-name {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 20px;
  font-weight: 900;
  letter-spacing: 0.6px;
  text-transform: uppercase;
  color: #ffffff;
}
.tc-op-badges {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
.tc-op-tag {
  padding: 1px 6px;
  border-radius: 0;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  background: rgba(8, 9, 12, 0.9);
  border: 1px solid rgba(255, 255, 255, 0.34);
  color: #f5f7fa;
}
.tc-op-mult {
  padding: 1px 6px;
  border-radius: 0;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  background: rgba(14, 24, 18, 0.9);
  border: 1px solid rgba(44, 230, 109, 0.55);
  color: #2ce66d;
}
.tc-op-tagline {
  font-size: 16px;
  font-weight: 500;
  line-height: 1.32;
  color: #cbd5e1;
}
.tc-op-meta {
  margin-left: auto;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #e8c938;
}
.tc-class-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
}
.tc-class-card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 0;
  background: rgba(13, 14, 18, 0.92);
  border: 1px solid rgba(255, 255, 255, 0.18);
  color: #f5f7fa;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
}
.tc-class-card.compact {
  gap: 6px;
  padding: 8px 10px;
}
.tc-class-card.locker {
  min-height: 312px;
  padding: 14px 16px;
  gap: 12px;
}
.tc-class-card:hover {
  border-color: rgba(255, 255, 255, 0.58);
}
.tc-class-card.selected {
  background: linear-gradient(90deg, rgba(110, 16, 22, 0.78) 0%, rgba(28, 6, 10, 0.9) 100%);
  border-color: #dc2626;
}
.tc-class-card.tc-focus-ring {
  border-color: #ffffff;
}
.tc-class-accent-bar {
  height: 2px;
  width: 100%;
  border-radius: 0;
}
.tc-class-card-top {
  display: flex;
  align-items: center;
  gap: 10px;
}
.tc-class-icon-box {
  width: 36px;
  height: 36px;
  border-radius: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(6, 7, 10, 0.9);
  border: 1px solid rgba(255, 255, 255, 0.28);
  flex-shrink: 0;
}
.tc-class-card.locker .tc-class-icon-box {
  width: 44px;
  height: 44px;
}
.tc-class-names {
  display: flex;
  flex-direction: column;
  line-height: 1.08;
  min-width: 0;
  flex: 1;
}
.tc-class-name {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 18px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: #ffffff;
}
.tc-class-card.locker .tc-class-name {
  font-size: 22px;
}
.tc-class-merc {
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #9ca3af;
}
.tc-class-role {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #e8c938;
}
.tc-equipped-pill {
  display: none;
  padding: 2px 6px;
  border-radius: 0;
  background: rgba(14, 48, 26, 0.92);
  border: 1px solid #2ce66d;
  color: #2ce66d;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  white-space: nowrap;
}
.tc-equipped-pill.visible {
  display: inline-block;
}
.tc-class-skill-box {
  padding: 7px 9px;
  border-radius: 0;
  background: linear-gradient(135deg, rgba(11, 37, 94, 0.48) 0%, rgba(10, 15, 26, 0.88) 100%);
  border: 1px solid rgba(59, 130, 246, 0.36);
  border-left: 2px solid #3b82f6;
  display: flex;
  flex-direction: column;
  gap: 3px;
  flex: 1;
}
.tc-class-skill-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.tc-class-skill-name {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  color: #ffffff;
}
.tc-class-skill-cd {
  font-size: 16px;
  font-weight: 800;
  color: #93c5fd;
  white-space: nowrap;
}
.tc-class-skill-desc {
  font-size: 16px;
  font-weight: 500;
  line-height: 1.3;
  color: #d1d5db;
}
.tc-class-card.locker .tc-class-skill-desc {
  font-size: 16px;
  line-height: 1.38;
}
.tc-class-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.tc-stat-chip {
  padding: 2px 7px;
  border-radius: 0;
  background: rgba(8, 9, 12, 0.86);
  border: 1px solid rgba(255, 255, 255, 0.26);
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  color: #f5f7fa;
}
.tc-barracks-deploy-row {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding-top: 4px;
  border-top: 1px solid rgba(255, 255, 255, 0.14);
}
.tc-deploy-btn {
  min-width: 320px;
  padding: 11px 30px;
  font-size: 18px;
  letter-spacing: 2.2px;
}
.tc-personalization-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 392px;
  gap: 18px;
  min-height: 0;
  flex: 1;
}
.tc-pers-rows {
  display: grid;
  grid-auto-rows: 1fr;
  gap: 14px;
  min-height: 0;
}
.tc-pers-preview {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 16px;
  background: linear-gradient(180deg, rgba(24, 28, 36, 0.95) 0%, rgba(9, 10, 14, 0.95) 100%);
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-top: 3px solid #38bdf8;
  min-height: 0;
}
.tc-pers-portrait-frame {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: radial-gradient(ellipse at 50% 40%, rgba(150, 165, 185, 0.36), rgba(9, 10, 14, 0) 74%);
  border-bottom: 3px solid #38bdf8;
}
.tc-pers-portrait-frame canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  object-position: 50% 100%;
}
.tc-pers-preview-patch {
  position: absolute;
  right: 8px;
  top: 8px;
  padding: 6px;
  display: flex;
  background: rgba(8, 10, 14, 0.9);
  border: 2px solid #38bdf8;
  color: #f5f7fa;
}
.tc-pers-patch {
  display: block;
  margin-bottom: 8px;
  color: #f5f7fa;
}
.tc-pers-patch svg {
  display: block;
}
.tc-pers-caption {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.tc-pers-preview-name {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 22px;
  font-weight: 900;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: #ffffff;
}
.tc-pers-preview-meta {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #b6bfcc;
}
.tc-pers-swatch {
  display: block;
  width: 100%;
  height: 26px;
  margin-bottom: 10px;
  border: 1px solid rgba(255, 255, 255, 0.28);
  box-sizing: border-box;
}

/* ---- Armory // Class Locker Overlay ---- */
.tc-locker-overlay {
  background:
    radial-gradient(ellipse at 0% 50%, rgba(118, 14, 20, 0.28) 0%, rgba(5, 5, 7, 0) 46%),
    rgba(5, 5, 7, 0.96);
  justify-content: space-between;
  gap: 16px;
  padding: 28px 36px 22px;
}
.tc-locker-frame {
  width: 100%;
  max-width: 1208px;
  display: flex;
  flex-direction: column;
  gap: 18px;
  flex: 1;
  justify-content: center;
}
.tc-locker-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding-bottom: 12px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.18);
}
.tc-locker-title {
  margin: 0;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 34px;
  font-weight: 900;
  letter-spacing: 2.4px;
  text-transform: uppercase;
  color: #ffffff;
}
.tc-locker-sub {
  margin-top: 4px;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #9ca3af;
}

/* ---- Pause Overlay (Obsidian + Vertical Command Stack + Hairline Split Reference Panel) ---- */
.tc-pause-overlay {
  background:
    radial-gradient(ellipse at 0% 50%, rgba(110, 12, 18, 0.26) 0%, rgba(5, 5, 8, 0) 48%),
    rgba(5, 5, 8, 0.91);
  justify-content: space-between;
  gap: 16px;
  padding: 24px 36px 20px;
}
.tc-pause-header {
  width: 100%;
  max-width: 1208px;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  padding-bottom: 10px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.18);
}
.tc-pause-title-col {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.tc-pause-title {
  margin: 0;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 36px;
  font-weight: 900;
  letter-spacing: 3px;
  text-transform: uppercase;
  color: #ffffff;
  line-height: 1;
}
.tc-pause-accent-bar {
  width: 68px;
  height: 3px;
  background: #dc2626;
}
.tc-pause-sub {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #9ca3af;
  text-align: right;
}
.tc-pause-body {
  width: 100%;
  max-width: 1208px;
  display: grid;
  grid-template-columns: 310px 1px 1fr;
  gap: 24px;
  flex: 1;
  min-height: 0;
  align-items: stretch;
}
.tc-pause-divider-v {
  width: 1px;
  background: rgba(255, 255, 255, 0.16);
}
.tc-pause-actions {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 0;
}
.tc-pause-actions .tc-btn {
  width: 100%;
  min-width: 0;
  padding: 7px 14px;
  text-align: left;
  font-size: 16px;
  letter-spacing: 0.4px;
  border: none;
  border-top: 1px solid rgba(255, 255, 255, 0.16);
  border-bottom: 1px solid rgba(255, 255, 255, 0.16);
  margin-top: -1px;
  background: rgba(10, 11, 14, 0.54);
  color: #d1d5db;
}
.tc-pause-actions .tc-btn.primary {
  background: rgba(16, 17, 21, 0.72);
  color: #ffffff;
}
.tc-pause-actions .tc-btn.selected {
  position: relative;
  z-index: 2;
  background: var(--tc-crimson-fill);
  color: #ffffff;
  border-left: 3px solid #dc2626;
}
.tc-pause-settings-label {
  margin-top: 8px;
  padding: 4px 2px 3px;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #9ca3af;
  border-bottom: 1px solid rgba(255, 255, 255, 0.16);
}
.tc-pause-actions .tc-btn.setting {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 14px;
  font-size: 16px;
  letter-spacing: 0.4px;
}
.tc-pause-setting-val {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  color: #f5f7fa;
}
.tc-pause-setting-val.on {
  color: #2ce66d;
}
.tc-pause-setting-val.muted {
  color: #ef4444;
}
.tc-pause-setting-val.accent {
  color: #e8c938;
}
.tc-pause-cards {
  display: grid;
  grid-template-columns: 1.18fr 1fr;
  gap: 22px;
  min-height: 0;
}
.tc-guide-card {
  padding: 4px 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
}
.tc-guide-title {
  display: inline-block;
  align-self: flex-start;
  padding: 4px 12px;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #ffffff;
  background: linear-gradient(180deg, rgba(125, 16, 22, 0.52) 0%, rgba(125, 16, 22, 0.88) 100%);
  border-bottom: 2px solid #dc2626;
}
.tc-guide-title.secondary {
  background: transparent;
  border-bottom: 2px solid rgba(255, 255, 255, 0.28);
  padding-left: 0;
}
.tc-ctrl-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.tc-ctrl-subhead {
  margin-top: 4px;
  padding-bottom: 3px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.14);
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #e8c938;
}
.tc-ctrl-subhead.vehicle {
  color: #f5f7fa;
  margin-top: 8px;
}
.tc-ctrl-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 22px;
}
.tc-ctrl-action {
  font-size: 16px;
  font-weight: 600;
  color: #e5e7eb;
  white-space: nowrap;
}
.tc-ctrl-dots {
  flex: 1;
  border-bottom: 1px dotted rgba(255, 255, 255, 0.18);
  height: 1px;
}
.tc-ctrl-keys {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 16px;
  font-weight: 700;
  color: #9ca3af;
}
.tc-tip-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.tc-tip-item {
  padding: 8px 10px;
  border-radius: 0;
  background: rgba(14, 15, 19, 0.72);
  border-top: 1px solid rgba(255, 255, 255, 0.1);
  border-left: 2px solid #dc2626;
}
.tc-tip-title {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  margin-bottom: 3px;
}
.tc-tip-body {
  font-size: 16px;
  font-weight: 500;
  line-height: 1.38;
  color: #d1d5db;
}

/* ---- Victory / Defeat Overlay (Obsidian Debrief + Diamond Rank) ---- */
.tc-gameover-overlay {
  background:
    radial-gradient(ellipse at 0% 50%, rgba(118, 14, 20, 0.26) 0%, rgba(5, 5, 7, 0) 48%),
    rgba(5, 5, 8, 0.94);
  justify-content: space-between;
  gap: 8px;
  padding: 14px 36px 18px;
}
.tc-gameover-card {
  width: 100%;
  max-width: 920px;
  margin: auto 0;
  padding: 16px 28px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  border-radius: 0;
  background: rgba(10, 11, 15, 0.94);
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-top: 3px solid #2ce66d;
}
.tc-gameover-card.defeat {
  border-top-color: #dc2626;
}
.tc-go-header {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-bottom: 8px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.14);
}
.tc-go-title {
  margin: 0;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 44px;
  font-weight: 900;
  letter-spacing: 3px;
  text-transform: uppercase;
  color: #ffffff;
  line-height: 0.98;
}
.tc-gameover-card.defeat .tc-go-title {
  color: #ef4444;
}
.tc-go-sub {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #9ca3af;
}
.tc-go-hero {
  display: flex;
  align-items: center;
  gap: 32px;
  padding: 8px 20px;
  border-radius: 0;
  background: rgba(14, 15, 20, 0.86);
  border: 1px solid rgba(255, 255, 255, 0.14);
}
.tc-rank-stage {
  position: relative;
  width: 88px;
  height: 88px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.tc-rank-diamond {
  position: absolute;
  width: 64px;
  height: 64px;
  transform: rotate(45deg);
  background: rgba(8, 9, 12, 0.96);
  border: 2px solid #e8c938;
}
.tc-rank-badge {
  position: relative;
  z-index: 1;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 48px;
  font-weight: 900;
  line-height: 1;
  color: #e8c938;
}
.tc-rank-badge.rank-S {
  color: #e8c938;
}
.tc-rank-badge.rank-A {
  color: #2ce66d;
}
.tc-rank-badge.rank-B {
  color: #3b82f6;
}
.tc-rank-badge.rank-C {
  color: #e59430;
}
.tc-go-score-col {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.tc-go-score-lbl {
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #9ca3af;
}
.tc-go-score-val {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 42px;
  font-weight: 900;
  line-height: 1;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
}
.tc-go-best-row {
  display: flex;
  align-items: center;
  gap: 10px;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  color: #e8c938;
  font-variant-numeric: tabular-nums;
}
.tc-new-best-pill {
  display: none;
  padding: 1px 7px;
  border-radius: 0;
  background: rgba(125, 16, 22, 0.85);
  border: 1px solid #dc2626;
  color: #ffffff;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
}
.tc-new-best-pill.visible {
  display: inline-block;
}
.tc-go-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}
.tc-go-stat-box {
  padding: 6px 14px;
  border-radius: 0;
  background: rgba(14, 15, 20, 0.88);
  border: 1px solid rgba(255, 255, 255, 0.14);
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.tc-go-stat-lbl {
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #9ca3af;
}
.tc-go-stat-val {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 24px;
  font-weight: 900;
  color: #f5f7fa;
  font-variant-numeric: tabular-nums;
}
.tc-go-actions {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 9px;
  width: 100%;
  max-width: 340px;
  margin: 4px auto 0;
  padding-top: 10px;
  border-top: 1px solid rgba(255, 255, 255, 0.14);
}
.tc-go-actions .tc-btn {
  width: 100%;
  min-width: 0;
  padding: 10px 18px;
  font-size: 16px;
  letter-spacing: 1.6px;
  text-align: center;
}
.tc-go-actions .tc-btn.selected {
  position: relative;
  z-index: 2;
  background: var(--tc-crimson-fill);
  color: #ffffff;
  border-left: 3px solid #dc2626;
}

/* ---- Dedicated Loading Screen Overlay (Pitch Obsidian + Crimson Horizon) ---- */
.tc-loading-overlay {
  background:
    radial-gradient(ellipse at 50% 88%, rgba(125, 16, 22, 0.26) 0%, rgba(5, 5, 7, 0) 56%),
    #050507;
  justify-content: space-between;
  padding: 64px 72px 32px;
  z-index: 6;
}
.tc-loading-header {
  width: 100%;
  max-width: 820px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 6px;
}
.tc-loading-title {
  margin: 0;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 68px;
  font-weight: 900;
  letter-spacing: 4px;
  line-height: 0.94;
  text-transform: uppercase;
  color: #f5f7fa;
}
.tc-loading-accent {
  width: 100%;
  max-width: 480px;
  height: 2px;
  margin-top: 10px;
  background: linear-gradient(90deg, transparent 0%, #dc2626 22%, #dc2626 78%, transparent 100%);
}
.tc-loading-card {
  width: 100%;
  max-width: 740px;
  padding: 20px 26px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  border-radius: 0;
  background: rgba(11, 12, 16, 0.94);
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-top: 2px solid #dc2626;
}
.tc-loading-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
}
.tc-loading-stage {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 18px;
  font-weight: 900;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: #f5f7fa;
}
.tc-loading-pct {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 26px;
  font-weight: 900;
  letter-spacing: 1px;
  color: #dc2626;
  font-variant-numeric: tabular-nums;
}
.tc-loading-track {
  width: 100%;
  height: 6px;
  border-radius: 0;
  background: rgba(255, 255, 255, 0.12);
  overflow: hidden;
}
.tc-loading-bar {
  width: 100%;
  height: 100%;
  background: linear-gradient(90deg, #991b1b 0%, #dc2626 72%, #f5f7fa 100%);
  transform-origin: left center;
  transform: scaleX(0);
  will-change: transform;
  contain: layout style;
}
.tc-loading-detail {
  font-size: 16px;
  font-weight: 600;
  letter-spacing: 0.6px;
  color: #9ca3af;
  min-height: 18px;
}

/* ---- Wave 2/3: Sniper Optical Metallic Tube Scope Housing + Recessed Rangefinder ---- */
.tc-sniper-scope {
  position: absolute;
  inset: 0;
  display: none;
  pointer-events: none;
  z-index: 3;
}
.tc-sniper-scope.visible {
  display: block;
}
.tc-sniper-scope svg {
  display: block;
  width: 100%;
  height: 100%;
}
.tc-sniper-range-housing {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, 212px);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 3px 11px 2px;
  background: linear-gradient(180deg, rgba(5, 9, 14, 0.94) 0%, rgba(11, 17, 24, 0.9) 100%);
  border: 1px solid rgba(56, 189, 248, 0.38);
  border-top-color: rgba(148, 163, 184, 0.42);
  border-radius: 2px;
  box-shadow:
    inset 0 2px 5px rgba(0, 0, 0, 0.92),
    inset 0 0 8px rgba(56, 189, 248, 0.12),
    0 2px 8px rgba(0, 0, 0, 0.85);
}
.tc-sniper-range-tag {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", monospace;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  color: rgba(56, 189, 248, 0.86);
  text-shadow: 0 0 6px rgba(56, 189, 248, 0.45);
}
.tc-sniper-range-sep {
  width: 1px;
  height: 12px;
  background: rgba(56, 189, 248, 0.32);
}
.tc-sniper-range {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", monospace;
  font-size: 19px;
  font-weight: 900;
  letter-spacing: 1.4px;
  line-height: 1;
  color: #f59e0b;
  font-variant-numeric: tabular-nums;
  text-shadow:
    0 0 8px rgba(245, 158, 11, 0.72),
    0 1px 2px rgba(0, 0, 0, 0.96);
  min-width: 40px;
  text-align: center;
}

/* ---- Wave 2/3: Compass POI Pins, Sludge God Eye Dial & Church Wave ---- */
.tc-compass-poi-pin {
  position: absolute;
  left: 50%;
  top: 48px;
  margin-left: -10px;
  width: 20px;
  height: 16px;
  display: none;
  align-items: center;
  justify-content: center;
  will-change: transform;
  pointer-events: none;
  z-index: 2;
}
.tc-compass-poi-pin.visible {
  display: flex;
}
.tc-sludge-eye-dial {
  display: none;
  align-items: center;
  gap: 10px;
  padding: 2px 12px;
  background: linear-gradient(90deg, rgba(16, 6, 8, 0) 0%, rgba(22, 7, 10, 0.84) 20%, rgba(22, 7, 10, 0.84) 80%, rgba(16, 6, 8, 0) 100%);
  border-top: 1px solid rgba(245, 158, 11, 0.55);
  contain: layout style paint;
}
.tc-sludge-eye-dial.visible {
  display: inline-flex;
}
.tc-sludge-eye-dial.cataclysm {
  border-top-color: #dc2626;
}
.tc-sludge-eye-ring {
  position: relative;
  width: 44px;
  height: 44px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.tc-sludge-eye-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.tc-sludge-eye-label {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #f59e0b;
  text-shadow: var(--tc-hud-shadow);
}
.tc-sludge-eye-dial.cataclysm .tc-sludge-eye-label {
  color: #ef4444;
}
.tc-sludge-eye-pips {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.tc-sludge-eye-pip {
  width: 7px;
  height: 7px;
  transform: rotate(45deg);
  border: 1px solid rgba(245, 158, 11, 0.5);
  background: rgba(16, 10, 12, 0.8);
}
.tc-sludge-eye-pip.active {
  background: #ef4444;
  border-color: #fef08a;
}
.tc-church-wave-badge {
  display: none;
  padding: 2px 12px;
  background: rgba(14, 10, 8, 0.84);
  border-left: 2px solid #e8c938;
  border-right: 2px solid #e8c938;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #fef08a;
  text-shadow: var(--tc-hud-shadow);
}
.tc-church-wave-badge.visible {
  display: inline-block;
}

/* ---- Wave 2/3: Mechanic Repair Skill-Check Bar & Fortification Cycle Strip ---- */
.tc-repair-skillcheck {
  position: absolute;
  left: 50%;
  bottom: 138px;
  transform: translateX(-50%);
  display: none;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  pointer-events: none;
  z-index: 3;
}
.tc-repair-skillcheck.visible {
  display: flex;
}
.tc-skillcheck-head {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #fef08a;
  text-shadow: var(--tc-hud-shadow);
}
.tc-skillcheck-track {
  position: relative;
  width: 240px;
  height: 14px;
  background: rgba(8, 10, 14, 0.88);
  border: 1px solid rgba(255, 255, 255, 0.55);
}
.tc-repair-skillcheck.success .tc-skillcheck-track {
  border-color: #2ce66d;
}
.tc-repair-skillcheck.fail .tc-skillcheck-track {
  border-color: #dc2626;
}
.tc-skillcheck-zone {
  position: absolute;
  top: 0;
  bottom: 0;
  background: rgba(44, 230, 109, 0.56);
  border-left: 1px solid #2ce66d;
  border-right: 1px solid #2ce66d;
}
.tc-skillcheck-needle {
  position: absolute;
  top: -3px;
  bottom: -3px;
  left: 0;
  width: 4px;
  margin-left: -2px;
  background: #ffffff;
  will-change: transform;
}
.tc-fort-cycle-strip {
  position: absolute;
  left: 50%;
  bottom: 42px;
  transform: translateX(-50%);
  display: none;
  align-items: center;
  gap: 6px;
  padding: 3px 10px;
  background: rgba(6, 10, 16, 0.82);
  border-top: 1px solid rgba(25, 184, 255, 0.55);
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: rgba(245, 247, 250, 0.65);
  text-shadow: var(--tc-hud-shadow);
  pointer-events: none;
  z-index: 3;
  white-space: nowrap;
}
.tc-fort-cycle-strip.visible {
  display: inline-flex;
}
.tc-fort-chip {
  padding: 1px 6px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  color: rgba(245, 247, 250, 0.56);
}
.tc-fort-chip.active {
  border-color: #19b8ff;
  background: rgba(25, 184, 255, 0.22);
  color: #ffffff;
}
.tc-fort-cost {
  color: #e8c938;
  margin-left: 4px;
}

/* ---- Wave 2/3: Weapon Rarity Pips, Status Chips & Adaptive Vehicle Crew ---- */
.tc-weapon-rarity-pips {
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  line-height: 1;
  text-shadow: var(--tc-hud-shadow);
  min-height: 12px;
}
.tc-status-tags {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.tc-status-chip {
  display: none;
  padding: 1px 6px;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  background: rgba(10, 14, 20, 0.84);
  border: 1px solid rgba(255, 255, 255, 0.35);
  color: #f5f7fa;
}
.tc-status-chip.visible {
  display: inline-flex;
}
.tc-status-chip.snared {
  border-color: #e11d48;
  background: rgba(110, 10, 32, 0.88);
  color: #fecdd3;
}
.tc-status-chip.fuel {
  border-color: #f59e0b;
  background: rgba(68, 36, 8, 0.88);
  color: #fde68a;
}
.tc-veh-crew-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.tc-veh-crew-tag {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #93c5fd;
  text-shadow: var(--tc-hud-shadow);
}
.tc-veh-clinger-badge {
  display: none;
  padding: 1px 6px;
  background: rgba(127, 29, 29, 0.9);
  border: 1px solid #ef4444;
  color: #fecaca;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
}
.tc-veh-clinger-badge.visible {
  display: inline-block;
}

/* ---- Wave 2/3: 4-Tab Outpost Barracks (PLAY | CLASS | LOADOUT | ARMORY) ---- */
.tc-camp-tab-btn {
  padding: 4px 12px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-bottom: 2px solid transparent;
  background: rgba(12, 13, 18, 0.88);
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #9ca3af;
  cursor: pointer;
}
.tc-camp-tab-btn:hover {
  border-color: rgba(255, 255, 255, 0.55);
  color: #f5f7fa;
}
.tc-camp-tab-btn.active {
  color: #ffffff;
  background: linear-gradient(180deg, rgba(138, 18, 24, 0.62) 0%, rgba(120, 14, 20, 0.95) 100%);
  border-color: #dc2626;
  border-bottom-color: #ffffff;
}
.tc-barracks-currencies {
  display: flex;
  align-items: center;
  gap: 8px;
}
.tc-currency-chip {
  padding: 5px 10px;
  background: rgba(12, 13, 18, 0.92);
  border: 1px solid rgba(255, 255, 255, 0.22);
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.tc-currency-chip.sludgite {
  border-color: rgba(245, 158, 11, 0.6);
  color: #fbbf24;
}
.tc-currency-chip.level {
  border-color: rgba(59, 130, 246, 0.6);
  color: #93c5fd;
}
.tc-barracks-panel {
  display: none;
  flex-direction: column;
  gap: 10px;
  flex: 1;
  min-height: 0;
}
.tc-barracks-panel.visible {
  display: flex;
}
/* The two card rows share whatever height the header and the deploy row leave. */
.tc-barracks-panel .tc-terminal-section {
  flex: 1;
}
.tc-barracks-panel .tc-terminal-section .tc-op-grid,
.tc-barracks-panel .tc-terminal-section .tc-class-grid {
  flex: 1;
}
.tc-play-bottom-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-top: 6px;
  border-top: 1px solid rgba(255, 255, 255, 0.14);
}
.tc-mini-selector-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.tc-mini-selector-lbl {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #9ca3af;
}
.tc-mini-btn-row {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.tc-mini-choice-btn {
  padding: 5px 9px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(14, 15, 20, 0.9);
  color: #cbd5e1;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  cursor: pointer;
}
.tc-mini-choice-btn:hover {
  border-color: rgba(255, 255, 255, 0.55);
}
.tc-mini-choice-btn.selected {
  background: linear-gradient(90deg, rgba(130, 18, 24, 0.85) 0%, rgba(42, 7, 11, 0.92) 100%);
  border-color: #dc2626;
  color: #ffffff;
}
.tc-class-tab-split {
  display: grid;
  grid-template-columns: 330px 1fr;
  gap: 16px;
  flex: 1;
  min-height: 0;
}
.tc-class-tree-list {
  display: grid;
  grid-auto-rows: 1fr;
  gap: 8px;
}
.tc-class-tree-item {
  font-family: inherit;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 8px;
  padding: 9px 12px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(13, 14, 19, 0.92);
  color: #f5f7fa;
  text-align: left;
  cursor: pointer;
}
.tc-class-tree-name {
  color: #ffffff;
}
.tc-class-hero {
  display: grid;
  grid-template-columns: 250px 1fr;
  gap: 20px;
  flex: 1;
  min-height: 0;
}
.tc-class-hero-art {
  position: relative;
  min-height: 0;
  overflow: hidden;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: radial-gradient(ellipse at 50% 40%, rgba(96, 150, 230, 0.4), rgba(6, 15, 42, 0) 72%);
  border-bottom: 3px solid #38bdf8;
}
.tc-class-hero-art canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  object-position: 50% 100%;
}
.tc-class-hero-info {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 12px;
}
.tc-class-hero-name {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 34px;
  font-weight: 900;
  letter-spacing: 1.2px;
  line-height: 1;
  text-transform: uppercase;
  color: #ffffff;
}
.tc-class-hero-skill {
  font-size: 18px;
  line-height: 1.4;
  color: #e2e8f0;
}
.tc-class-tree-item.selected {
  background: linear-gradient(90deg, rgba(118, 16, 22, 0.78) 0%, rgba(24, 6, 10, 0.92) 100%);
  border-color: #dc2626;
}
.tc-class-xp-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
  color: #93c5fd;
  font-variant-numeric: tabular-nums;
}
.tc-class-xp-track {
  width: 100%;
  height: 5px;
  background: rgba(8, 12, 24, 0.92);
  border: 1px solid rgba(59, 130, 246, 0.35);
}
.tc-class-xp-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #2563eb, #38bdf8);
  transform-origin: left center;
  transform: scaleX(0);
}
.tc-cobalt-tree-panel {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 8px;
  padding: 14px 18px;
  background: linear-gradient(180deg, #081b4b 0%, #051130 100%);
  border: 1px solid rgba(59, 130, 246, 0.55);
  min-height: 0;
}
.tc-cobalt-tree-svg-wrap {
  width: 100%;
  height: 52px;
}
.tc-cobalt-morph-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
}
.tc-morph-card {
  font-family: inherit;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  background: rgba(6, 15, 42, 0.9);
  border: 1px solid rgba(147, 197, 253, 0.32);
  color: #f5f7fa;
  text-align: left;
  cursor: pointer;
}
.tc-morph-card.selected {
  background: linear-gradient(90deg, rgba(130, 18, 24, 0.85) 0%, rgba(20, 32, 72, 0.92) 100%);
  border-color: #ffffff;
}
.tc-morph-card.locked {
  opacity: 0.52;
  cursor: not-allowed;
}
.tc-morph-lvl {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  color: #38bdf8;
}
.tc-morph-name {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: #ffffff;
}
.tc-morph-desc {
  font-size: 16px;
  color: #cbd5e1;
  line-height: 1.28;
}
.tc-loadout-rows {
  display: grid;
  grid-auto-rows: 1fr;
  gap: 8px;
  min-height: 0;
}
.tc-loadout-row {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-left: 10px;
  border-left: 2px solid rgba(255, 255, 255, 0.2);
  min-width: 0;
}
.tc-loadout-row-lbl {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  color: #9ca3af;
}
.tc-loadout-options {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  flex: 1;
  min-height: 0;
}
.tc-loadout-card {
  font-family: inherit;
  padding: 6px 12px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  background: rgba(13, 14, 19, 0.92);
  color: #f5f7fa;
  text-align: left;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
  min-width: 0;
}
.tc-loadout-card.selected {
  background: linear-gradient(90deg, rgba(118, 16, 22, 0.78) 0%, rgba(24, 6, 10, 0.92) 100%);
  border-color: #dc2626;
}
.tc-loadout-card-name {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
}
.tc-loadout-card-sub {
  font-size: 16px;
  line-height: 1.15;
  color: #b6bfcc;
}
.tc-armory-grid {
  display: grid;
  grid-auto-rows: 1fr;
  gap: 8px;
  min-height: 0;
}
.tc-armory-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 14px;
  background: rgba(13, 14, 19, 0.92);
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-left: 3px solid #e2e8f0;
}
.tc-armory-card.focused {
  background: linear-gradient(90deg, rgba(118, 16, 22, 0.6) 0%, rgba(24, 6, 10, 0.92) 100%);
}
.tc-gear-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 392px;
  gap: 18px;
  flex: 1;
  min-height: 0;
}
.tc-gear-preview {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px;
  background: linear-gradient(180deg, rgba(24, 28, 36, 0.95) 0%, rgba(9, 10, 14, 0.95) 100%);
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-top: 3px solid #dc2626;
  min-height: 0;
}
.tc-gear-art {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: radial-gradient(ellipse at 50% 55%, rgba(150, 165, 185, 0.34), rgba(9, 10, 14, 0) 70%);
  color: #cbd5e1;
}
.tc-gear-art canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.tc-gear-art svg {
  width: 74%;
  height: 46%;
  opacity: 0.72;
}
.tc-gear-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.tc-gear-name {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 24px;
  font-weight: 900;
  letter-spacing: 0.6px;
  line-height: 1.05;
  text-transform: uppercase;
  color: #ffffff;
}
.tc-gear-tag {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  white-space: nowrap;
}
.tc-gear-note {
  font-size: 16px;
  line-height: 1.3;
  color: #cbd5e1;
}
.tc-gear-stats {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.tc-gear-stat {
  display: grid;
  grid-template-columns: 96px 1fr 124px;
  align-items: center;
  gap: 10px;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: 0.4px;
}
.tc-gear-stat-label {
  color: #9ca3af;
}
.tc-gear-stat-value {
  text-align: right;
  white-space: nowrap;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
}
.tc-gear-stat-value.upgrade {
  color: #86efac;
}
.tc-gear-stat-track {
  position: relative;
  height: 8px;
  background: rgba(255, 255, 255, 0.12);
  overflow: hidden;
}
.tc-gear-stat-fill {
  position: absolute;
  inset: 0;
  background: #f5f7fa;
  transform-origin: left center;
}
.tc-gear-stat-fill.next {
  background: #2ce66d;
}
.tc-armory-info {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.tc-armory-name-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.tc-armory-name {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.8px;
  text-transform: uppercase;
  color: #ffffff;
}
.tc-armory-rarity {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
}
.tc-armory-delta {
  font-size: 16px;
  color: #cbd5e1;
  font-variant-numeric: tabular-nums;
}
.tc-armory-upgrade-btn {
  padding: 7px 12px;
  min-width: 132px;
  border: 1px solid rgba(245, 158, 11, 0.65);
  background: rgba(54, 28, 8, 0.88);
  color: #fef08a;
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  cursor: pointer;
  white-space: nowrap;
}
.tc-armory-upgrade-btn.disabled {
  opacity: 0.45;
  border-color: rgba(255, 255, 255, 0.22);
  background: rgba(16, 17, 22, 0.88);
  color: #9ca3af;
}

/* ---- Wave 2/3: Victory Earned Rewards & 4-Squad Debrief Table ---- */
.tc-go-rewards-strip {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-left: auto;
}
.tc-go-reward-pill {
  padding: 5px 12px;
  background: rgba(10, 14, 22, 0.92);
  border: 1px solid rgba(255, 255, 255, 0.24);
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  font-variant-numeric: tabular-nums;
}
.tc-go-reward-pill.xp {
  border-color: rgba(59, 130, 246, 0.6);
  color: #93c5fd;
}
.tc-go-reward-pill.sludgite {
  border-color: rgba(245, 158, 11, 0.6);
  color: #fbbf24;
}
.tc-go-debrief-grid {
  display: none;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
}
.tc-go-debrief-grid.visible {
  display: grid;
}
.tc-go-debrief-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  background: rgba(14, 15, 20, 0.9);
  border: 1px solid rgba(255, 255, 255, 0.14);
}
.tc-go-debrief-row.player {
  border-color: rgba(44, 230, 109, 0.55);
}
.tc-go-debrief-meta {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}
.tc-go-debrief-name {
  font-family: "Bahnschrift Condensed", "DIN Condensed", "Arial Narrow", "Bahnschrift", sans-serif;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 0.4px;
  color: #ffffff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tc-go-debrief-stats {
  font-size: 16px;
  font-weight: 700;
  color: #9ca3af;
  font-variant-numeric: tabular-nums;
}
`;

export function formatMissionTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/** Hit blood fades in a second; near death some of it has to stay on screen. */
function getLowHealthBlood(snapshot: ToxicHudSnapshot): number {
  if (snapshot.downed === true || snapshot.maxHp <= 0) {
    return 0;
  }
  const ratio = snapshot.hp / snapshot.maxHp;
  return ratio > 0 && ratio < 0.3 ? 0.35 + (1 - ratio / 0.3) * 0.3 : 0;
}

export function formatBearingLabel(bearingDeg: number): string {
  const safe = Number.isFinite(bearingDeg) ? bearingDeg : 0;
  const abs = Math.abs(safe);
  if (abs <= 22) return "AHEAD";
  if (abs >= 158) return "BEHIND";
  return safe > 0 ? "RIGHT" : "LEFT";
}

function formatScoreMultiplier(mult: number): string {
  const roundedHundredths = Math.round(mult * 100);
  return roundedHundredths % 10 !== 0 ? `${mult.toFixed(2)}×` : `${mult.toFixed(1)}×`;
}

function getStageTagText(stage: MissionStage): string {
  switch (stage) {
    case "nests":
      return "STAGE 1/3 • SLUDGE NESTS";
    case "boss":
      return "STAGE 2/3 • BOSS ENCOUNTER";
    case "extraction":
      return "STAGE 3/3 • EXTRACTION";
  }
}

function getBossTelegraphText(telegraph: BossTelegraphKind): string {
  if (telegraph === "slam") {
    return "INCOMING GROUND SLAM — EVADE!";
  }
  if (telegraph === "charge") {
    return "SLOB BULL RUSH — DODGE!";
  }
  if (telegraph === "artillery") {
    return "SLUDGE ARTILLERY!";
  }
  return "";
}

function createKeycap(doc: Document, label: string, inline = false): HTMLElement {
  const kbd = doc.createElement("kbd");
  kbd.className = inline ? "tc-keycap inline" : "tc-keycap";
  kbd.dataset["keycap"] = "true";
  kbd.textContent = label;
  return kbd;
}

function createSvgElement(
  doc: Document,
  tag:
    | "svg"
    | "defs"
    | "linearGradient"
    | "radialGradient"
    | "stop"
    | "g"
    | "path"
    | "line"
    | "circle"
    | "ellipse"
    | "rect"
    | "polygon"
    | "text",
): SVGElement | HTMLElement {
  if (typeof doc.createElementNS === "function") {
    return doc.createElementNS(SVG_NS, tag);
  }
  return doc.createElement("span");
}

function buildGrenadeDirChevronSvg(doc: Document): SVGElement | HTMLElement {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 12 8");
  svg.setAttribute("width", "12");
  svg.setAttribute("height", "8");
  svg.setAttribute("aria-hidden", "true");

  const arrow = createSvgElement(doc, "polygon");
  arrow.setAttribute("points", "6,0.5 11.2,7.2 0.8,7.2");
  arrow.setAttribute("fill", "#DC2626");
  arrow.setAttribute("stroke", "#FFFFFF");
  arrow.setAttribute("stroke-width", "0.8");
  svg.appendChild(arrow);
  return svg;
}

function buildPromptHoldRingSvg(doc: Document): {
  readonly svg: SVGElement | HTMLElement;
  readonly holdArc: SVGElement | HTMLElement;
} {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("class", "tc-prompt-ring-svg");
  svg.setAttribute("viewBox", "0 0 44 44");
  svg.setAttribute("width", "44");
  svg.setAttribute("height", "44");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("data-hud-field", "prompt-hold-ring");
  svg.dataset["hudField"] = "prompt-hold-ring";

  const track = createSvgElement(doc, "circle");
  track.setAttribute("cx", "22");
  track.setAttribute("cy", "22");
  track.setAttribute("r", String(PROMPT_RING_RADIUS));
  track.setAttribute("fill", "none");
  track.setAttribute("stroke", "rgba(255,255,255,0.26)");
  track.setAttribute("stroke-width", "2.2");

  const caret = createSvgElement(doc, "polygon");
  caret.setAttribute("points", "22,4.5 19.6,0.8 24.4,0.8");
  caret.setAttribute("fill", "#FFFFFF");

  const initialOffset = PROMPT_RING_CIRCUMFERENCE.toFixed(2);
  const holdArc = createSvgElement(doc, "circle");
  holdArc.setAttribute("cx", "22");
  holdArc.setAttribute("cy", "22");
  holdArc.setAttribute("r", String(PROMPT_RING_RADIUS));
  holdArc.setAttribute("fill", "none");
  holdArc.setAttribute("stroke", "#FFFFFF");
  holdArc.setAttribute("stroke-width", "3");
  holdArc.setAttribute("stroke-linecap", "butt");
  holdArc.setAttribute("stroke-dasharray", initialOffset);
  holdArc.setAttribute("stroke-dashoffset", initialOffset);
  holdArc.setAttribute("transform", "rotate(-90 22 22)");
  holdArc.setAttribute("data-hud-field", "prompt-hold-arc");
  holdArc.dataset["hudField"] = "prompt-hold-arc";
  holdArc.style.strokeDashoffset = initialOffset;

  svg.appendChild(track);
  svg.appendChild(caret);
  svg.appendChild(holdArc);
  return { svg, holdArc };
}

function buildObjectiveDiamondSvg(doc: Document, primary: boolean, size = 14): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");

  const outer = createSvgElement(doc, "polygon");
  outer.setAttribute("points", "8,1.2 14.8,8 8,14.8 1.2,8");
  outer.setAttribute("fill", primary ? "rgba(232,201,56,0.12)" : "none");
  outer.setAttribute("stroke", primary ? "#E8C938" : "rgba(245,247,250,0.72)");
  outer.setAttribute("stroke-width", primary ? "1.6" : "1.3");
  svg.appendChild(outer);

  const inner = createSvgElement(doc, "polygon");
  inner.setAttribute("points", "8,5.2 10.8,8 8,10.8 5.2,8");
  inner.setAttribute("fill", primary ? "#E8C938" : "rgba(245,247,250,0.68)");
  svg.appendChild(inner);

  return svg;
}

function buildGearSvg(doc: Document, size = 14): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");

  const path = createSvgElement(doc, "path");
  path.setAttribute(
    "d",
    "M8.4 2h3.2l.5 2.1c.6.2 1.1.4 1.6.8l1.9-1.1 2.2 2.2-1.1 1.9c.3.5.6 1 .8 1.6l2.1.5v3.2l-2.1.5c-.2.6-.4 1.1-.8 1.6l1.1 1.9-2.2 2.2-1.9-1.1c-.5.3-1 .6-1.6.8L11.6 18H8.4l-.5-2.1c-.6-.2-1.1-.4-1.6-.8l-1.9 1.1-2.2-2.2 1.1-1.9c-.3-.5-.6-1-.8-1.6L.4 10V6.8l2.1-.5c.2-.6.4-1.1.8-1.6L2.2 2.8 4.4.6l1.9 1.1c.5-.3 1-.6 1.6-.8L8.4 2ZM10 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
  );
  path.setAttribute("fill", "#E8C938");
  svg.appendChild(path);
  return svg;
}

function buildWeaponSilhouetteSvg(doc: Document, weaponId: WeaponId): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 68 22");
  svg.setAttribute("width", "66");
  svg.setAttribute("height", "21");
  svg.setAttribute("aria-hidden", "true");

  const path = createSvgElement(doc, "path");
  path.setAttribute("d", WEAPON_SILHOUETTE_PATHS[weaponId]);
  path.setAttribute("fill", "currentColor");
  svg.appendChild(path);
  return svg;
}

function buildGrenadeSvg(doc: Document): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 18 18");
  svg.setAttribute("width", "15");
  svg.setAttribute("height", "15");
  svg.setAttribute("aria-hidden", "true");

  const path = createSvgElement(doc, "path");
  path.setAttribute(
    "d",
    "M7 2h4v2h1.5l1.5 2-1.2 1.1-.8-.9V7c1.8.8 3 2.6 3 4.6 0 2.9-2.2 5-6 5s-6-2.1-6-5c0-2 1.2-3.8 3-4.6V4h1V2Zm-1.6 8h7.2M5.4 13h7.2",
  );
  path.setAttribute("fill", "currentColor");
  svg.appendChild(path);
  return svg;
}

function buildThrowableSvg(doc: Document, kind: ThrowableKind): Element {
  if (kind !== "molotov") {
    return buildGrenadeSvg(doc);
  }
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 18 18");
  svg.setAttribute("width", "15");
  svg.setAttribute("height", "15");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("data-throwable-icon", kind);
  const path = createSvgElement(doc, "path");
  // Bottle with a burning rag
  path.setAttribute(
    "d",
    "M7.4 6.4h3.200v2.100c1.700.8 2.500 1.900 2.500 3.500v3.600c0 .8-.5 1.300-1.300 1.300H6.200c-.8 0-1.300-.5-1.300-1.300V12c0-1.600.8-2.700 2.500-3.500V6.400ZM9.400.8c.2 1.300 2 1.900 2 3.500 0 .6-.2 1.100-.6 1.500H7.200c-.6-.5-.8-1-.8-1.700 0-1 .8-1.400 1-2.400.5.300.8.700.9 1.200.5-.5.9-1.200 1.100-2.100ZM6.200 12.600v1.200h5.600v-1.200H6.200Z",
  );
  path.setAttribute("fill", "currentColor");
  path.setAttribute("fill-rule", "evenodd");
  svg.appendChild(path);
  return svg;
}

function buildMeleeSvg(doc: Document, meleeId: MeleeWeaponId): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 34 12");
  svg.setAttribute("width", "28");
  svg.setAttribute("height", "10");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("data-melee-icon", meleeId);

  const path = createSvgElement(doc, "path");
  if (meleeId === "katana") {
    path.setAttribute(
      "d",
      "M2 6.8h7.5V4.2h1.8v5.2H9.5V8.1H2V6.8Zm9.8-.9 19.6-2.4c.8-.1 1.6.3 1.8 1l-2.4 1.6-19 1.6V5.9Z",
    );
  } else if (meleeId === "fire-axe") {
    path.setAttribute(
      "d",
      "M2 5.4h22V2.2c2.8.2 5.2 1.2 6.8 3.6-1.6 2.6-4 3.8-6.8 4V7.2H2V5.4Zm23.5-2.6L28.5 1l1.2 1.8h-4.2Z",
    );
  } else {
    path.setAttribute(
      "d",
      "M2 5.2h9l4-1.6 15-1.2c1.2 0 2 .9 2 3.6s-.8 3.6-2 3.6l-15-1.2-4-1.6H2V5.2Z",
    );
  }
  path.setAttribute("fill", "currentColor");
  svg.appendChild(path);
  return svg;
}

function addSvgGradientStop(
  doc: Document,
  gradient: Element,
  offset: string,
  color: string,
  opacity?: string,
): void {
  const stop = createSvgElement(doc, "stop");
  stop.setAttribute("offset", offset);
  stop.setAttribute("stop-color", color);
  if (opacity !== undefined) {
    stop.setAttribute("stop-opacity", opacity);
  }
  gradient.appendChild(stop);
}

function buildSniperScopeSvg(doc: Document): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", `0 0 ${String(LOGICAL_W)} ${String(LOGICAL_H)}`);
  svg.setAttribute("width", String(LOGICAL_W));
  svg.setAttribute("height", String(LOGICAL_H));
  svg.setAttribute("aria-hidden", "true");

  const defs = createSvgElement(doc, "defs");

  // Ultra-subtle outer corner vignette only — real WebGL2 peripheral bokeh blur & 3D scope housing own the outside!
  const outerVignette = createSvgElement(doc, "radialGradient");
  outerVignette.setAttribute("id", "tc-scope-outer-vignette");
  outerVignette.setAttribute("cx", "50%");
  outerVignette.setAttribute("cy", "50%");
  outerVignette.setAttribute("r", "70%");
  addSvgGradientStop(doc, outerVignette, "0%", "#020306", "0");
  addSvgGradientStop(doc, outerVignette, "52%", "#030408", "0");
  addSvgGradientStop(doc, outerVignette, "68%", "#04060b", "0.08");
  addSvgGradientStop(doc, outerVignette, "86%", "#020306", "0.18");
  addSvgGradientStop(doc, outerVignette, "100%", "#010204", "0.28");
  defs.appendChild(outerVignette);

  // Ultra-light outer drop-shadow framing the 3D optical barrel (ZERO CSS blur!)
  const outerTubeShadow = createSvgElement(doc, "radialGradient");
  outerTubeShadow.setAttribute("id", "tc-scope-outer-tube-shadow");
  outerTubeShadow.setAttribute("cx", "50%");
  outerTubeShadow.setAttribute("cy", "50%");
  outerTubeShadow.setAttribute("r", "56%");
  addSvgGradientStop(doc, outerTubeShadow, "54%", "#010204", "0.22");
  addSvgGradientStop(doc, outerTubeShadow, "63%", "#020408", "0.1");
  addSvgGradientStop(doc, outerTubeShadow, "75%", "#04060c", "0.02");
  addSvgGradientStop(doc, outerTubeShadow, "100%", "#04060c", "0");
  defs.appendChild(outerTubeShadow);

  // Heavy weathered brushed-gunmetal 3D cylindrical directional metallic shading for main ocular tube housing
  const barrelMetal = createSvgElement(doc, "linearGradient");
  barrelMetal.setAttribute("id", "tc-scope-barrel-metal");
  barrelMetal.setAttribute("x1", "10%");
  barrelMetal.setAttribute("y1", "6%");
  barrelMetal.setAttribute("x2", "90%");
  barrelMetal.setAttribute("y2", "94%");
  addSvgGradientStop(doc, barrelMetal, "0%", "#687382");
  addSvgGradientStop(doc, barrelMetal, "12%", "#3c4552");
  addSvgGradientStop(doc, barrelMetal, "26%", "#1b2028");
  addSvgGradientStop(doc, barrelMetal, "48%", "#0a0d12");
  addSvgGradientStop(doc, barrelMetal, "68%", "#1d242e");
  addSvgGradientStop(doc, barrelMetal, "82%", "#495362");
  addSvgGradientStop(doc, barrelMetal, "92%", "#222832");
  addSvgGradientStop(doc, barrelMetal, "100%", "#080a0e");
  defs.appendChild(barrelMetal);

  // Recessed internal lens barrel tunnel radial shading (creates deep physical 3D optical barrel depth)
  const innerTunnelGrad = createSvgElement(doc, "radialGradient");
  innerTunnelGrad.setAttribute("id", "tc-scope-inner-tunnel");
  innerTunnelGrad.setAttribute("cx", "48%");
  innerTunnelGrad.setAttribute("cy", "47%");
  innerTunnelGrad.setAttribute("r", "50%");
  addSvgGradientStop(doc, innerTunnelGrad, "80%", "#020305", "0");
  addSvgGradientStop(doc, innerTunnelGrad, "84%", "#04060a", "0.96");
  addSvgGradientStop(doc, innerTunnelGrad, "89%", "#181e27", "0.98");
  addSvgGradientStop(doc, innerTunnelGrad, "93%", "#06080d", "0.99");
  addSvgGradientStop(doc, innerTunnelGrad, "97%", "#2c3440", "0.98");
  addSvgGradientStop(doc, innerTunnelGrad, "100%", "#0b0e14", "1");
  defs.appendChild(innerTunnelGrad);

  // Specular chamfered outer gunmetal edge highlight (warm sunset rim top-left + cool steel opposing edge)
  const bevelRim = createSvgElement(doc, "linearGradient");
  bevelRim.setAttribute("id", "tc-scope-bevel-rim");
  bevelRim.setAttribute("x1", "8%");
  bevelRim.setAttribute("y1", "4%");
  bevelRim.setAttribute("x2", "92%");
  bevelRim.setAttribute("y2", "96%");
  addSvgGradientStop(doc, bevelRim, "0%", "#f1d7b4", "0.86");
  addSvgGradientStop(doc, bevelRim, "16%", "#cbd5e1", "0.62");
  addSvgGradientStop(doc, bevelRim, "34%", "#475569", "0.38");
  addSvgGradientStop(doc, bevelRim, "56%", "#0f172a", "0.84");
  addSvgGradientStop(doc, bevelRim, "78%", "#94a3b8", "0.58");
  addSvgGradientStop(doc, bevelRim, "91%", "#e2e8f0", "0.42");
  addSvgGradientStop(doc, bevelRim, "100%", "#1e293b", "0.72");
  defs.appendChild(bevelRim);

  // Cylindrical machined turret shading (elevation & windage drums)
  const turretMetal = createSvgElement(doc, "linearGradient");
  turretMetal.setAttribute("id", "tc-scope-turret-metal");
  turretMetal.setAttribute("x1", "0%");
  turretMetal.setAttribute("y1", "0%");
  turretMetal.setAttribute("x2", "0%");
  turretMetal.setAttribute("y2", "100%");
  addSvgGradientStop(doc, turretMetal, "0%", "#647080");
  addSvgGradientStop(doc, turretMetal, "16%", "#353e4a");
  addSvgGradientStop(doc, turretMetal, "42%", "#171c23");
  addSvgGradientStop(doc, turretMetal, "68%", "#090c10");
  addSvgGradientStop(doc, turretMetal, "86%", "#2b3340");
  addSvgGradientStop(doc, turretMetal, "100%", "#080a0e");
  defs.appendChild(turretMetal);

  // Horizontal cylindrical turret shading for top elevation drum
  const topTurretMetal = createSvgElement(doc, "linearGradient");
  topTurretMetal.setAttribute("id", "tc-scope-top-turret-metal");
  topTurretMetal.setAttribute("x1", "0%");
  topTurretMetal.setAttribute("y1", "0%");
  topTurretMetal.setAttribute("x2", "100%");
  topTurretMetal.setAttribute("y2", "0%");
  addSvgGradientStop(doc, topTurretMetal, "0%", "#0d1117");
  addSvgGradientStop(doc, topTurretMetal, "22%", "#556070");
  addSvgGradientStop(doc, topTurretMetal, "44%", "#252d38");
  addSvgGradientStop(doc, topTurretMetal, "76%", "#0a0d12");
  addSvgGradientStop(doc, topTurretMetal, "92%", "#36404e");
  addSvgGradientStop(doc, topTurretMetal, "100%", "#141820");
  defs.appendChild(topTurretMetal);

  // Weathered tactical crimson receiver/scope-mount lug accent (matches MK110 receiver silhouette)
  const mountCrimson = createSvgElement(doc, "linearGradient");
  mountCrimson.setAttribute("id", "tc-scope-mount-crimson");
  mountCrimson.setAttribute("x1", "0%");
  mountCrimson.setAttribute("y1", "0%");
  mountCrimson.setAttribute("x2", "100%");
  mountCrimson.setAttribute("y2", "100%");
  addSvgGradientStop(doc, mountCrimson, "0%", "#8a2222");
  addSvgGradientStop(doc, mountCrimson, "45%", "#470c0c");
  addSvgGradientStop(doc, mountCrimson, "100%", "#140507");
  defs.appendChild(mountCrimson);

  // Realistic inner eye-relief shadow & peripheral optical lens vignetting inside glass aperture (r=288)
  const eyeRelief = createSvgElement(doc, "radialGradient");
  eyeRelief.setAttribute("id", "tc-scope-eye-relief");
  eyeRelief.setAttribute("cx", "50%");
  eyeRelief.setAttribute("cy", "50%");
  eyeRelief.setAttribute("r", "50%");
  addSvgGradientStop(doc, eyeRelief, "0%", "#000000", "0");
  addSvgGradientStop(doc, eyeRelief, "64%", "#000000", "0");
  addSvgGradientStop(doc, eyeRelief, "76%", "#04080a", "0.14");
  addSvgGradientStop(doc, eyeRelief, "85%", "#04070b", "0.34");
  addSvgGradientStop(doc, eyeRelief, "92%", "#030508", "0.64");
  addSvgGradientStop(doc, eyeRelief, "97%", "#020306", "0.88");
  addSvgGradientStop(doc, eyeRelief, "100%", "#010204", "0.98");
  defs.appendChild(eyeRelief);

  // Subtle green-cyan anti-reflective lens coating glass tint around outer optical ring
  const arCoatingRing = createSvgElement(doc, "radialGradient");
  arCoatingRing.setAttribute("id", "tc-scope-ar-coating");
  arCoatingRing.setAttribute("cx", "46%");
  arCoatingRing.setAttribute("cy", "44%");
  arCoatingRing.setAttribute("r", "54%");
  addSvgGradientStop(doc, arCoatingRing, "0%", "#10b981", "0");
  addSvgGradientStop(doc, arCoatingRing, "68%", "#0d9488", "0");
  addSvgGradientStop(doc, arCoatingRing, "84%", "#14b8a6", "0.09");
  addSvgGradientStop(doc, arCoatingRing, "94%", "#22d3ee", "0.16");
  addSvgGradientStop(doc, arCoatingRing, "100%", "#0891b2", "0.04");
  defs.appendChild(arCoatingRing);

  // Warm amber-bronze anti-reflective multi-coat lens rim sheen (upper-left arc)
  const warmSheen = createSvgElement(doc, "linearGradient");
  warmSheen.setAttribute("id", "tc-scope-lens-sheen-warm");
  warmSheen.setAttribute("x1", "0%");
  warmSheen.setAttribute("y1", "0%");
  warmSheen.setAttribute("x2", "100%");
  warmSheen.setAttribute("y2", "100%");
  addSvgGradientStop(doc, warmSheen, "0%", "#ffe0b2", "0.42");
  addSvgGradientStop(doc, warmSheen, "38%", "#fb923c", "0.18");
  addSvgGradientStop(doc, warmSheen, "72%", "#34d399", "0.08");
  addSvgGradientStop(doc, warmSheen, "100%", "#fb923c", "0");
  defs.appendChild(warmSheen);

  // Green-cyan opposing optical AR coating rim sheen (lower-right arc)
  const coolSheen = createSvgElement(doc, "linearGradient");
  coolSheen.setAttribute("id", "tc-scope-lens-sheen-cool");
  coolSheen.setAttribute("x1", "100%");
  coolSheen.setAttribute("y1", "100%");
  coolSheen.setAttribute("x2", "0%");
  coolSheen.setAttribute("y2", "0%");
  addSvgGradientStop(doc, coolSheen, "0%", "#34d399", "0.34");
  addSvgGradientStop(doc, coolSheen, "42%", "#22d3ee", "0.18");
  addSvgGradientStop(doc, coolSheen, "78%", "#38bdf8", "0.06");
  addSvgGradientStop(doc, coolSheen, "100%", "#38bdf8", "0");
  defs.appendChild(coolSheen);

  // Subtle curved specular glass reflection band across upper-left objective lens surface
  const glassGlare = createSvgElement(doc, "linearGradient");
  glassGlare.setAttribute("id", "tc-scope-glass-glare");
  glassGlare.setAttribute("x1", "12%");
  glassGlare.setAttribute("y1", "8%");
  glassGlare.setAttribute("x2", "68%");
  glassGlare.setAttribute("y2", "62%");
  addSvgGradientStop(doc, glassGlare, "0%", "#e2f8f5", "0.14");
  addSvgGradientStop(doc, glassGlare, "35%", "#67e8f9", "0.06");
  addSvgGradientStop(doc, glassGlare, "100%", "#ffffff", "0");
  defs.appendChild(glassGlare);

  // Illuminated crimson reticle core halo (pure radial gradient, zero filter blur)
  const centerGlow = createSvgElement(doc, "radialGradient");
  centerGlow.setAttribute("id", "tc-scope-center-glow");
  centerGlow.setAttribute("cx", "50%");
  centerGlow.setAttribute("cy", "50%");
  centerGlow.setAttribute("r", "50%");
  addSvgGradientStop(doc, centerGlow, "0%", "#ff3b3b", "0.62");
  addSvgGradientStop(doc, centerGlow, "42%", "#dc2626", "0.22");
  addSvgGradientStop(doc, centerGlow, "100%", "#dc2626", "0");
  defs.appendChild(centerGlow);

  svg.appendChild(defs);

  // 1. Darkened soft-edge outer eye-relief mask outside the metallic barrel (outer barrel radius r=344)
  const mask = createSvgElement(doc, "path");
  mask.setAttribute("data-scope-part", "eye-relief-mask");
  mask.setAttribute(
    "d",
    "M0 0 H1280 V720 H0 Z M640 16 A344 344 0 1 0 640 704 A344 344 0 1 0 640 16 Z",
  );
  mask.setAttribute("fill", "url(#tc-scope-outer-vignette)");
  mask.setAttribute("fill-rule", "evenodd");
  svg.appendChild(mask);

  // Soft unfocused eyepiece cast-shadow halo around outer barrel (no CSS blur!)
  const tubeShadowHalo = createSvgElement(doc, "path");
  tubeShadowHalo.setAttribute(
    "d",
    "M0 0 H1280 V720 H0 Z M640 16 A344 344 0 1 0 640 704 A344 344 0 1 0 640 16 Z",
  );
  tubeShadowHalo.setAttribute("fill", "url(#tc-scope-outer-tube-shadow)");
  tubeShadowHalo.setAttribute("fill-rule", "evenodd");
  svg.appendChild(tubeShadowHalo);

  // 2. 2D turret silhouettes kept semantically in DOM at opacity=0 so the real physically-lit 3D scope housing mesh renders cleanly
  const hardwareGroup = createSvgElement(doc, "g");
  hardwareGroup.setAttribute("data-scope-part", "turrets");
  hardwareGroup.setAttribute("opacity", "0");

  // 2a. Top Elevation Turret (machined knurled cylindrical drum crowning upper-left/top shoulder, clear of compass)
  const elevTurretGroup = createSvgElement(doc, "g");
  elevTurretGroup.setAttribute("data-scope-turret", "elevation");
  elevTurretGroup.setAttribute("transform", "rotate(-28 640 360)");

  const elevSaddle = createSvgElement(doc, "rect");
  elevSaddle.setAttribute("x", "596");
  elevSaddle.setAttribute("y", "-6");
  elevSaddle.setAttribute("width", "88");
  elevSaddle.setAttribute("height", "34");
  elevSaddle.setAttribute("rx", "4");
  elevSaddle.setAttribute("fill", "url(#tc-scope-top-turret-metal)");
  elevSaddle.setAttribute("stroke", "rgba(148, 163, 184, 0.34)");
  elevSaddle.setAttribute("stroke-width", "1.4");
  elevTurretGroup.appendChild(elevSaddle);

  const elevCap = createSvgElement(doc, "rect");
  elevCap.setAttribute("x", "604");
  elevCap.setAttribute("y", "-28");
  elevCap.setAttribute("width", "72");
  elevCap.setAttribute("height", "26");
  elevCap.setAttribute("rx", "3");
  elevCap.setAttribute("fill", "url(#tc-scope-top-turret-metal)");
  elevCap.setAttribute("stroke", "rgba(203, 213, 225, 0.36)");
  elevCap.setAttribute("stroke-width", "1.2");
  elevTurretGroup.appendChild(elevCap);

  const elevKnurl = createSvgElement(doc, "path");
  elevKnurl.setAttribute(
    "d",
    "M612 -25 V-4 M620 -25 V-4 M628 -25 V-4 M636 -25 V-4 M644 -25 V-4 M652 -25 V-4 M660 -25 V-4 M668 -25 V-4",
  );
  elevKnurl.setAttribute("stroke", "rgba(7, 10, 14, 0.72)");
  elevKnurl.setAttribute("stroke-width", "2.2");
  elevTurretGroup.appendChild(elevKnurl);
  hardwareGroup.appendChild(elevTurretGroup);

  // 2b. Right Windage Turret (heavy knurled gunmetal drum protruding right at 3 o'clock)
  const windTurretGroup = createSvgElement(doc, "g");
  windTurretGroup.setAttribute("data-scope-turret", "windage");

  const windCollar = createSvgElement(doc, "rect");
  windCollar.setAttribute("x", "966");
  windCollar.setAttribute("y", "306");
  windCollar.setAttribute("width", "34");
  windCollar.setAttribute("height", "108");
  windCollar.setAttribute("rx", "4");
  windCollar.setAttribute("fill", "url(#tc-scope-turret-metal)");
  windCollar.setAttribute("stroke", "rgba(148, 163, 184, 0.32)");
  windCollar.setAttribute("stroke-width", "1.4");
  windTurretGroup.appendChild(windCollar);

  const windDrum = createSvgElement(doc, "rect");
  windDrum.setAttribute("x", "996");
  windDrum.setAttribute("y", "314");
  windDrum.setAttribute("width", "44");
  windDrum.setAttribute("height", "92");
  windDrum.setAttribute("rx", "4");
  windDrum.setAttribute("fill", "url(#tc-scope-turret-metal)");
  windDrum.setAttribute("stroke", "rgba(203, 213, 225, 0.38)");
  windDrum.setAttribute("stroke-width", "1.4");
  windTurretGroup.appendChild(windDrum);

  const windEndCap = createSvgElement(doc, "rect");
  windEndCap.setAttribute("x", "1038");
  windEndCap.setAttribute("y", "324");
  windEndCap.setAttribute("width", "12");
  windEndCap.setAttribute("height", "72");
  windEndCap.setAttribute("rx", "2");
  windEndCap.setAttribute("fill", "#151a21");
  windEndCap.setAttribute("stroke", "rgba(148, 163, 184, 0.34)");
  windEndCap.setAttribute("stroke-width", "1.2");
  windTurretGroup.appendChild(windEndCap);

  const windKnurl = createSvgElement(doc, "path");
  windKnurl.setAttribute(
    "d",
    "M1000 322 H1036 M1000 331 H1036 M1000 340 H1036 M1000 349 H1036 M1000 358 H1036 M1000 367 H1036 M1000 376 H1036 M1000 385 H1036 M1000 394 H1036",
  );
  windKnurl.setAttribute("stroke", "rgba(6, 8, 12, 0.72)");
  windKnurl.setAttribute("stroke-width", "2.4");
  windTurretGroup.appendChild(windKnurl);

  const windHighlight = createSvgElement(doc, "path");
  windHighlight.setAttribute("d", "M970 318 H1038");
  windHighlight.setAttribute("stroke", "rgba(226, 232, 240, 0.32)");
  windHighlight.setAttribute("stroke-width", "1.6");
  windTurretGroup.appendChild(windHighlight);
  hardwareGroup.appendChild(windTurretGroup);

  // 2c. Upper-Right Magnification Throw-Lever / Rail Cantilever Strut (echoes reference 1:30 hardware silhouette)
  const upperRightStrut = createSvgElement(doc, "path");
  upperRightStrut.setAttribute("d", "M860 96 L948 0 H1044 L918 158 Z");
  upperRightStrut.setAttribute("fill", "url(#tc-scope-barrel-metal)");
  upperRightStrut.setAttribute("stroke", "rgba(148, 163, 184, 0.32)");
  upperRightStrut.setAttribute("stroke-width", "1.6");
  hardwareGroup.appendChild(upperRightStrut);

  const upperRightRib = createSvgElement(doc, "path");
  upperRightRib.setAttribute("d", "M886 118 L992 0");
  upperRightRib.setAttribute("stroke", "rgba(203, 213, 225, 0.24)");
  upperRightRib.setAttribute("stroke-width", "2");
  hardwareGroup.appendChild(upperRightRib);

  // 2d. Lower-Left Crimson-Anodized Receiver / Scope-Mount Lug (echoes reference 7:30 weapon housing)
  const lowerLeftMount = createSvgElement(doc, "path");
  lowerLeftMount.setAttribute("d", "M384 576 L458 648 L368 720 H218 Z");
  lowerLeftMount.setAttribute("fill", "url(#tc-scope-barrel-metal)");
  lowerLeftMount.setAttribute("stroke", "rgba(148, 163, 184, 0.3)");
  lowerLeftMount.setAttribute("stroke-width", "1.6");
  hardwareGroup.appendChild(lowerLeftMount);

  const lowerLeftCrimsonPlate = createSvgElement(doc, "path");
  lowerLeftCrimsonPlate.setAttribute("d", "M366 606 L418 656 L338 720 H252 Z");
  lowerLeftCrimsonPlate.setAttribute("fill", "url(#tc-scope-mount-crimson)");
  lowerLeftCrimsonPlate.setAttribute("stroke", "rgba(239, 68, 68, 0.35)");
  lowerLeftCrimsonPlate.setAttribute("stroke-width", "1.2");
  hardwareGroup.appendChild(lowerLeftCrimsonPlate);

  const lowerLeftBolt = createSvgElement(doc, "circle");
  lowerLeftBolt.setAttribute("cx", "342");
  lowerLeftBolt.setAttribute("cy", "668");
  lowerLeftBolt.setAttribute("r", "7");
  lowerLeftBolt.setAttribute("fill", "#11161d");
  lowerLeftBolt.setAttribute("stroke", "rgba(148, 163, 184, 0.45)");
  lowerLeftBolt.setAttribute("stroke-width", "1.6");
  hardwareGroup.appendChild(lowerLeftBolt);

  svg.appendChild(hardwareGroup);

  // 3. 2D barrel housing kept semantically in DOM at opacity=0 so the physically-lit 3D PBR scope barrel renders unobstructed
  const housingGroup = createSvgElement(doc, "g");
  housingGroup.setAttribute("data-scope-part", "housing");
  housingGroup.setAttribute("opacity", "0");

  const barrelBody = createSvgElement(doc, "path");
  barrelBody.setAttribute(
    "d",
    "M640 14 A346 346 0 1 0 640 706 A346 346 0 1 0 640 14 Z M640 72 A288 288 0 1 1 640 648 A288 288 0 1 1 640 72 Z",
  );
  barrelBody.setAttribute("fill", "url(#tc-scope-barrel-metal)");
  barrelBody.setAttribute("fill-rule", "evenodd");
  housingGroup.appendChild(barrelBody);

  // Deep internal recessed lens barrel shadow tunnel (r=288..324)
  const barrelTunnel = createSvgElement(doc, "path");
  barrelTunnel.setAttribute(
    "d",
    "M640 36 A324 324 0 1 0 640 684 A324 324 0 1 0 640 36 Z M640 72 A288 288 0 1 1 640 648 A288 288 0 1 1 640 72 Z",
  );
  barrelTunnel.setAttribute("fill", "url(#tc-scope-inner-tunnel)");
  barrelTunnel.setAttribute("fill-rule", "evenodd");
  housingGroup.appendChild(barrelTunnel);

  // Outer chamfered brushed-steel rim highlight + weathered edge wear ticks
  const outerRim = createSvgElement(doc, "circle");
  outerRim.setAttribute("cx", "640");
  outerRim.setAttribute("cy", "360");
  outerRim.setAttribute("r", "345");
  outerRim.setAttribute("fill", "none");
  outerRim.setAttribute("stroke", "url(#tc-scope-bevel-rim)");
  outerRim.setAttribute("stroke-width", "3.2");
  housingGroup.appendChild(outerRim);

  // Heavy machined rubberized diopter knurling (dual offset groove rings for physical 3D relief)
  const knurlDark = createSvgElement(doc, "circle");
  knurlDark.setAttribute("cx", "640");
  knurlDark.setAttribute("cy", "360");
  knurlDark.setAttribute("r", "337");
  knurlDark.setAttribute("fill", "none");
  knurlDark.setAttribute("stroke", "rgba(4, 6, 10, 0.85)");
  knurlDark.setAttribute("stroke-width", "7");
  knurlDark.setAttribute("stroke-dasharray", "3 4");
  housingGroup.appendChild(knurlDark);

  const knurlRing = createSvgElement(doc, "circle");
  knurlRing.setAttribute("cx", "640");
  knurlRing.setAttribute("cy", "360");
  knurlRing.setAttribute("r", "336.5");
  knurlRing.setAttribute("fill", "none");
  knurlRing.setAttribute("stroke", "rgba(226, 232, 240, 0.24)");
  knurlRing.setAttribute("stroke-width", "4.2");
  knurlRing.setAttribute("stroke-dasharray", "1.4 5.6");
  housingGroup.appendChild(knurlRing);

  const diopterGroove = createSvgElement(doc, "circle");
  diopterGroove.setAttribute("cx", "640");
  diopterGroove.setAttribute("cy", "360");
  diopterGroove.setAttribute("r", "327");
  diopterGroove.setAttribute("fill", "none");
  diopterGroove.setAttribute("stroke", "#05070b");
  diopterGroove.setAttribute("stroke-width", "6.2");
  housingGroup.appendChild(diopterGroove);

  // Stepped concentric anti-glare internal baffle rings receding into the lens barrel
  const barrelRings: ReadonlyArray<{
    readonly r: number;
    readonly stroke: string;
    readonly width: string;
  }> = [
    { r: 330, stroke: "rgba(203, 213, 225, 0.34)", width: "1.4" },
    { r: 323, stroke: "rgba(148, 163, 184, 0.26)", width: "1.2" },
    { r: 315, stroke: "#07090e", width: "8.5" },
    { r: 311, stroke: "rgba(148, 163, 184, 0.32)", width: "1.3" },
    { r: 304, stroke: "#04060a", width: "8.5" },
    { r: 300, stroke: "rgba(100, 116, 139, 0.28)", width: "1.1" },
    { r: 294, stroke: "#030407", width: "6.5" },
    { r: 290, stroke: "rgba(148, 163, 184, 0.22)", width: "1.0" },
    { r: 288.5, stroke: "#020305", width: "3.5" },
  ];
  for (const ring of barrelRings) {
    const c = createSvgElement(doc, "circle");
    c.setAttribute("cx", "640");
    c.setAttribute("cy", "360");
    c.setAttribute("r", String(ring.r));
    c.setAttribute("fill", "none");
    c.setAttribute("stroke", ring.stroke);
    c.setAttribute("stroke-width", ring.width);
    housingGroup.appendChild(c);
  }

  // Weathered gunmetal micro-scratches & worn bare-steel edge chips along outer bezel
  const bezelWear = createSvgElement(doc, "path");
  bezelWear.setAttribute(
    "d",
    "M404 128 L414 134 M420 112 L429 116 M358 214 L366 218 M326 440 L335 436 M882 132 L874 139 M946 244 L938 249 M912 536 L902 529 M468 626 L478 618 M784 644 L774 636 M548 34 L559 38",
  );
  bezelWear.setAttribute("stroke", "rgba(226, 232, 240, 0.34)");
  bezelWear.setAttribute("stroke-width", "1.1");
  bezelWear.setAttribute("stroke-linecap", "round");
  housingGroup.appendChild(bezelWear);

  // Subtle etched optical housing markings on the anodized ring
  const opticMarkingLeft = createSvgElement(doc, "text");
  opticMarkingLeft.setAttribute("x", "336");
  opticMarkingLeft.setAttribute("y", "364");
  opticMarkingLeft.setAttribute("fill", "rgba(148, 163, 184, 0.44)");
  opticMarkingLeft.setAttribute("font-size", "9");
  opticMarkingLeft.setAttribute("font-weight", "800");
  opticMarkingLeft.setAttribute("letter-spacing", "1.2");
  opticMarkingLeft.setAttribute("text-anchor", "middle");
  opticMarkingLeft.setAttribute("transform", "rotate(-90 336 360)");
  opticMarkingLeft.textContent = "MK110 // 10×42 MIL-RAD";
  housingGroup.appendChild(opticMarkingLeft);

  svg.appendChild(housingGroup);

  // 4. Physical Lens Optics: Peripheral Eye-Relief Vignetting, Green-Cyan AR Coating, Glare & Micro Dust Specks
  const lensOpticsGroup = createSvgElement(doc, "g");
  lensOpticsGroup.setAttribute("data-scope-part", "lens-optics");

  // Green-cyan anti-reflective multi-coating edge sheen across outer aperture glass
  const arCoatingDisc = createSvgElement(doc, "circle");
  arCoatingDisc.setAttribute("cx", "640");
  arCoatingDisc.setAttribute("cy", "360");
  arCoatingDisc.setAttribute("r", "288");
  arCoatingDisc.setAttribute("fill", "url(#tc-scope-ar-coating)");
  lensOpticsGroup.appendChild(arCoatingDisc);

  // Deep internal optical eye-relief shadow ring inside glass aperture (r=288)
  const eyeReliefDisc = createSvgElement(doc, "circle");
  eyeReliefDisc.setAttribute("cx", "640");
  eyeReliefDisc.setAttribute("cy", "360");
  eyeReliefDisc.setAttribute("r", "288");
  eyeReliefDisc.setAttribute("fill", "url(#tc-scope-eye-relief)");
  lensOpticsGroup.appendChild(eyeReliefDisc);

  // Subtle curved specular glass glare reflection on upper-left quadrant
  const glareArc = createSvgElement(doc, "path");
  glareArc.setAttribute("d", "M408 212 A266 266 0 0 1 686 98 A230 230 0 0 0 432 238 Z");
  glareArc.setAttribute("fill", "url(#tc-scope-glass-glare)");
  lensOpticsGroup.appendChild(glareArc);

  // Warm amber-bronze AR coating rim glint along upper-left lens edge
  const warmArc = createSvgElement(doc, "path");
  warmArc.setAttribute("d", "M380 250 A282 282 0 0 1 736 95");
  warmArc.setAttribute("fill", "none");
  warmArc.setAttribute("stroke", "url(#tc-scope-lens-sheen-warm)");
  warmArc.setAttribute("stroke-width", "7.5");
  warmArc.setAttribute("stroke-linecap", "round");
  lensOpticsGroup.appendChild(warmArc);

  const warmInnerFlare = createSvgElement(doc, "path");
  warmInnerFlare.setAttribute("d", "M405 220 A275 275 0 0 1 650 86");
  warmInnerFlare.setAttribute("fill", "none");
  warmInnerFlare.setAttribute("stroke", "rgba(255, 224, 178, 0.22)");
  warmInnerFlare.setAttribute("stroke-width", "2.2");
  warmInnerFlare.setAttribute("stroke-linecap", "round");
  lensOpticsGroup.appendChild(warmInnerFlare);

  // Green-cyan opposing AR coating glint along lower-right & right lens edge
  const coolArc = createSvgElement(doc, "path");
  coolArc.setAttribute("d", "M904 456 A282 282 0 0 1 682 640");
  coolArc.setAttribute("fill", "none");
  coolArc.setAttribute("stroke", "url(#tc-scope-lens-sheen-cool)");
  coolArc.setAttribute("stroke-width", "6.5");
  coolArc.setAttribute("stroke-linecap", "round");
  lensOpticsGroup.appendChild(coolArc);

  const cyanCausticRim = createSvgElement(doc, "path");
  cyanCausticRim.setAttribute("d", "M886 242 A278 278 0 0 1 898 468");
  cyanCausticRim.setAttribute("fill", "none");
  cyanCausticRim.setAttribute("stroke", "rgba(45, 212, 191, 0.18)");
  cyanCausticRim.setAttribute("stroke-width", "2.4");
  cyanCausticRim.setAttribute("stroke-linecap", "round");
  lensOpticsGroup.appendChild(cyanCausticRim);

  // Micro glass dust specks & faint peripheral lens-edge micro-scratches (strictly r > 195 so center sightline is spotless!)
  const dustSpecks: ReadonlyArray<readonly [number, number, number, string]> = [
    [438, 232, 1.3, "rgba(226, 245, 242, 0.28)"],
    [462, 198, 0.9, "rgba(255, 232, 196, 0.24)"],
    [418, 444, 1.4, "rgba(186, 230, 253, 0.22)"],
    [474, 526, 1.1, "rgba(226, 232, 240, 0.24)"],
    [838, 216, 1.2, "rgba(204, 251, 241, 0.26)"],
    [864, 294, 0.95, "rgba(255, 237, 213, 0.24)"],
    [852, 468, 1.5, "rgba(167, 243, 208, 0.26)"],
    [796, 542, 1.0, "rgba(226, 232, 240, 0.22)"],
    [542, 128, 1.1, "rgba(254, 243, 199, 0.25)"],
    [742, 136, 0.9, "rgba(165, 243, 252, 0.22)"],
    [396, 336, 1.2, "rgba(226, 232, 240, 0.2)"],
    [882, 388, 1.1, "rgba(153, 246, 228, 0.22)"],
  ];
  for (const [dx, dy, dr, fill] of dustSpecks) {
    const speck = createSvgElement(doc, "circle");
    speck.setAttribute("cx", String(dx));
    speck.setAttribute("cy", String(dy));
    speck.setAttribute("r", String(dr));
    speck.setAttribute("fill", fill);
    lensOpticsGroup.appendChild(speck);
  }

  const microGlassScratches = createSvgElement(doc, "path");
  microGlassScratches.setAttribute(
    "d",
    "M432 246 L448 238 M822 496 L838 484 M468 512 L480 520 M808 198 L820 205",
  );
  microGlassScratches.setAttribute("stroke", "rgba(226, 248, 245, 0.16)");
  microGlassScratches.setAttribute("stroke-width", "0.85");
  microGlassScratches.setAttribute("stroke-linecap", "round");
  lensOpticsGroup.appendChild(microGlassScratches);

  svg.appendChild(lensOpticsGroup);

  // 5. Precision Mil-Dot Crosshair Reticle + Illuminated Crimson Center Cross
  // Heavy tapered outer duplex posts near the rim
  const duplexPosts = createSvgElement(doc, "path");
  duplexPosts.setAttribute("d", "M352 360 H458 M822 360 H928 M640 72 V166 M640 554 V648");
  duplexPosts.setAttribute("stroke", "rgba(8, 11, 16, 0.96)");
  duplexPosts.setAttribute("stroke-width", "4.2");
  svg.appendChild(duplexPosts);

  // Fine full-span stadia hairlines + dense alternating long/short mil-hash ticks along all 4 axes
  const stadiaSegments: string[] = [
    "M354 360 H620",
    "M660 360 H926",
    "M640 74 V340",
    "M640 380 V646",
  ];
  // Horizontal mil-dot ticks every 14px from +/-28 to +/-252
  for (let offset = 28; offset <= 252; offset += 14) {
    const isMajor = offset % 56 === 0;
    const halfH = isMajor ? 8 : offset % 28 === 0 ? 5.5 : 3.2;
    stadiaSegments.push(
      `M${String(640 - offset)} ${String(360 - halfH)} V${String(360 + halfH)}`,
      `M${String(640 + offset)} ${String(360 - halfH)} V${String(360 + halfH)}`,
    );
  }
  // Vertical mil-dot ticks every 14px from +/-28 to +/-252 (skipping lower OLED rangefinder clearance > 200)
  for (let offset = 28; offset <= 252; offset += 14) {
    const isMajor = offset % 56 === 0;
    const halfW = isMajor ? 8 : offset % 28 === 0 ? 5.5 : 3.2;
    stadiaSegments.push(`M${String(640 - halfW)} ${String(360 - offset)} H${String(640 + halfW)}`);
    if (offset <= 196) {
      stadiaSegments.push(
        `M${String(640 - halfW)} ${String(360 + offset)} H${String(640 + halfW)}`,
      );
    }
  }
  const crosshairPath = createSvgElement(doc, "path");
  crosshairPath.setAttribute("d", stadiaSegments.join(" "));
  crosshairPath.setAttribute("stroke", "rgba(8, 12, 18, 0.94)");
  crosshairPath.setAttribute("stroke-width", "1.45");
  svg.appendChild(crosshairPath);

  // Crisp subtle hairline micro-sheen so dark stadia stays legible against shadowed bosses
  const fineHighlight = createSvgElement(doc, "path");
  fineHighlight.setAttribute("d", "M458 360 H620 M660 360 H822 M640 166 V340 M640 380 V554");
  fineHighlight.setAttribute("stroke", "rgba(248, 250, 252, 0.22)");
  fineHighlight.setAttribute("stroke-width", "0.65");
  svg.appendChild(fineHighlight);

  // Subtle BDC windage holdover mil-dots below horizontal axis
  for (const dropY of [416, 472, 528]) {
    for (const windX of [-28, 28]) {
      const dot = createSvgElement(doc, "circle");
      dot.setAttribute("cx", String(640 + windX));
      dot.setAttribute("cy", String(dropY));
      dot.setAttribute("r", "1.6");
      dot.setAttribute("fill", "rgba(10, 14, 20, 0.88)");
      svg.appendChild(dot);
    }
  }

  // Illuminated crimson tactical center glow + fine inner cross + ruby pinpoint dot
  const centerHalo = createSvgElement(doc, "circle");
  centerHalo.setAttribute("cx", "640");
  centerHalo.setAttribute("cy", "360");
  centerHalo.setAttribute("r", "13");
  centerHalo.setAttribute("fill", "url(#tc-scope-center-glow)");
  svg.appendChild(centerHalo);

  const illumCross = createSvgElement(doc, "path");
  illumCross.setAttribute(
    "d",
    "M620 360 H634 M646 360 H660 M640 340 V354 M640 366 V380 M627 357 V363 M653 357 V363 M637 347 H643 M637 373 H643",
  );
  illumCross.setAttribute("stroke", "#EF4444");
  illumCross.setAttribute("stroke-width", "1.45");
  svg.appendChild(illumCross);

  const centerDot = createSvgElement(doc, "circle");
  centerDot.setAttribute("cx", "640");
  centerDot.setAttribute("cy", "360");
  centerDot.setAttribute("r", "2.1");
  centerDot.setAttribute("fill", "#FF3B3B");
  svg.appendChild(centerDot);

  return svg;
}

function buildSludgeEyeSvg(doc: Document): { readonly svg: Element; readonly arc: Element } {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 44 44");
  svg.setAttribute("width", "44");
  svg.setAttribute("height", "44");
  svg.setAttribute("aria-hidden", "true");

  const track = createSvgElement(doc, "circle");
  track.setAttribute("cx", "22");
  track.setAttribute("cy", "22");
  track.setAttribute("r", String(SLUDGE_EYE_RING_RADIUS));
  track.setAttribute("fill", "rgba(18, 6, 8, 0.88)");
  track.setAttribute("stroke", "rgba(245, 158, 11, 0.28)");
  track.setAttribute("stroke-width", "2.6");
  svg.appendChild(track);

  const arc = createSvgElement(doc, "circle");
  arc.setAttribute("cx", "22");
  arc.setAttribute("cy", "22");
  arc.setAttribute("r", String(SLUDGE_EYE_RING_RADIUS));
  arc.setAttribute("fill", "none");
  arc.setAttribute("stroke", "#F59E0B");
  arc.setAttribute("stroke-width", "2.8");
  arc.setAttribute("stroke-dasharray", String(SLUDGE_EYE_RING_CIRCUMFERENCE));
  arc.setAttribute("stroke-dashoffset", "0");
  arc.setAttribute("transform", "rotate(-90 22 22)");
  svg.appendChild(arc);

  const eyeShape = createSvgElement(doc, "path");
  eyeShape.setAttribute("d", "M9 22 C13 15 31 15 35 22 C31 29 13 29 9 22 Z");
  eyeShape.setAttribute("fill", "rgba(220, 38, 38, 0.35)");
  eyeShape.setAttribute("stroke", "#F59E0B");
  eyeShape.setAttribute("stroke-width", "1.4");
  svg.appendChild(eyeShape);

  const iris = createSvgElement(doc, "circle");
  iris.setAttribute("cx", "22");
  iris.setAttribute("cy", "22");
  iris.setAttribute("r", "4.8");
  iris.setAttribute("fill", "#DC2626");
  svg.appendChild(iris);

  const pupil = createSvgElement(doc, "ellipse");
  pupil.setAttribute("cx", "22");
  pupil.setAttribute("cy", "22");
  pupil.setAttribute("rx", "1.5");
  pupil.setAttribute("ry", "4.2");
  pupil.setAttribute("fill", "#FEF08A");
  svg.appendChild(pupil);

  return { svg, arc };
}

function buildCompassPoiSvg(doc: Document, kind: CompassPoiMarker["kind"]): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 14 14");
  svg.setAttribute("width", "12");
  svg.setAttribute("height", "12");
  svg.setAttribute("aria-hidden", "true");
  const path = createSvgElement(doc, "path");
  if (kind === "vehicle") {
    path.setAttribute("d", "M1.5 8.5L3 4.5h8l1.5 4v3h-1.8v-1.2H3.3v1.2H1.5v-3Z");
    path.setAttribute("fill", "#F59E0B");
  } else if (kind === "fuel") {
    path.setAttribute("d", "M3.5 3h5l2 2v7h-7V3Zm1.5 2v2h3V5H5Z");
    path.setAttribute("fill", "#FB923C");
  } else if (kind === "medkit") {
    path.setAttribute("d", "M5.5 2h3v3.5H12v3H8.5V12h-3V8.5H2v-3h3.5V2Z");
    path.setAttribute("fill", "#2CE66D");
  } else if (kind === "purple-drop") {
    path.setAttribute("d", "M7 1l5 6-5 6-5-6 5-6Z");
    path.setAttribute("fill", "#A855F7");
  } else {
    path.setAttribute("d", "M2 4h10v7H2V4Zm2-2h6v1.5H4V2Z");
    path.setAttribute("fill", "#38BDF8");
  }
  svg.appendChild(path);
  return svg;
}

/** Level track above the four skill cards: one node over each card, in the same four columns. */
function buildCobaltSkillTreeSvg(doc: Document): {
  readonly svg: Element;
  readonly tierNodes: readonly Element[];
} {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 800 52");
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", "52");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("data-barracks-field", "skill-tree-svg");
  svg.dataset["barracksField"] = "skill-tree-svg";

  const spine = createSvgElement(doc, "line");
  spine.setAttribute("x1", "100");
  spine.setAttribute("y1", "38");
  spine.setAttribute("x2", "700");
  spine.setAttribute("y2", "38");
  spine.setAttribute("stroke", "rgba(56, 189, 248, 0.6)");
  spine.setAttribute("stroke-width", "2");
  svg.appendChild(spine);

  const levels: readonly number[] = [1, 5, 10, 15];
  const tierNodes: Element[] = [];
  for (let i = 0; i < levels.length; i += 1) {
    const cx = 100 + i * 200;
    const lbl = createSvgElement(doc, "text");
    lbl.setAttribute("x", String(cx));
    lbl.setAttribute("y", "18");
    lbl.setAttribute("text-anchor", "middle");
    lbl.setAttribute("fill", "#93C5FD");
    lbl.setAttribute("font-size", "16");
    lbl.setAttribute("font-weight", "800");
    lbl.textContent = `LVL ${String(levels[i] ?? 1)}`;
    svg.appendChild(lbl);

    const node = createSvgElement(doc, "polygon");
    const r = i === 3 ? 12 : 10;
    node.setAttribute(
      "points",
      `${String(cx)},${String(38 - r)} ${String(cx + r)},38 ${String(cx)},${String(38 + r)} ${String(cx - r)},38`,
    );
    node.setAttribute("fill", "#0B1E4F");
    node.setAttribute("stroke", "#38BDF8");
    node.setAttribute("stroke-width", "2");
    node.setAttribute("data-tree-node", String(i));
    svg.appendChild(node);
    tierNodes.push(node);
  }

  return { svg, tierNodes };
}

const SQUAD_PATCH_PATHS: Readonly<Record<SquadPatchId, string>> = {
  // Skull over crossed bones
  "skull-ops":
    "M16 5c-4.6 0-7.8 3-7.8 7.2 0 2.6 1.3 4.5 3 5.6V21h9.6v-3.2c1.7-1.1 3-3 3-5.6C23.800 8 20.600 5 16 5Zm-3 10a1.900 1.900 0 1 1 0-3.800 1.900 1.900 0 0 1 0 3.800Zm6 0a1.900 1.900 0 1 1 0-3.800 1.900 1.900 0 0 1 0 3.800ZM7 22l3.200.6L16 25l5.800-2.400L25 22l.6 2.200-5.800 2.200 5.800 2.200L25 30l-9-3.200L7 30l-.6-1.400 5.800-2.200-5.800-2.200L7 22Z",
  // Three blades round a core
  "hazard-core":
    "M16 13.200a2.800 2.800 0 1 1 0 5.600 2.800 2.800 0 0 1 0-5.600ZM10.500 6.500 14 12.400a4.300 4.300 0 0 0-2.300 3.600H4.900c0-4.100 2.200-7.600 5.600-9.500Zm11 0c3.400 1.900 5.600 5.400 5.600 9.500h-6.800a4.300 4.300 0 0 0-2.300-3.600l3.500-5.900ZM10.500 25.500 14 19.600a4.300 4.300 0 0 0 4 0l3.500 5.900a11.200 11.200 0 0 1-11 0Z",
  // Two cylinder banks in a V over a crank
  "v8-turbo":
    "M4.500 6.500 9.800 4l6.200 13L22.200 4l5.300 2.500-8.300 17.300h-6.400L4.500 6.500Zm7.300 19h8.400v3h-8.400v-3Z",
  // Shield with a bar
  "omega-shield":
    "M16 3.500 27 7v8.500c0 6.500-4.500 11-11 13.500-6.500-2.500-11-7-11-13.500V7l11-3.500Zm-6 8.300v3.400h12v-3.400H10Zm2.600 6.400c.8 2 2 3.500 3.400 4.700 1.400-1.200 2.600-2.700 3.400-4.700h-6.800Z",
};

function buildSquadPatchSvg(doc: Document, patch: SquadPatchId, size: number): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 32 32");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("data-squad-patch", patch);
  const path = createSvgElement(doc, "path");
  path.setAttribute("d", SQUAD_PATCH_PATHS[patch]);
  path.setAttribute("fill", "currentColor");
  path.setAttribute("fill-rule", "evenodd");
  svg.appendChild(path);
  return svg;
}

function buildWinchHookSvg(doc: Document): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "22");
  svg.setAttribute("height", "22");
  svg.setAttribute("aria-hidden", "true");

  const path = createSvgElement(doc, "path");
  path.setAttribute(
    "d",
    "M3 19 14.2 7.8M11 4.5l8.5 8.5M14.5 3.5l6 1-1 6-2-2-3.5 3.5-1.5-1.5 3.5-3.5-1.5-3.5Z",
  );
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.9");
  path.setAttribute("stroke-linecap", "square");
  svg.appendChild(path);
  return svg;
}

function buildEmpBurstSvg(doc: Document): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 28 28");
  svg.setAttribute("width", "26");
  svg.setAttribute("height", "26");
  svg.setAttribute("aria-hidden", "true");

  const path = createSvgElement(doc, "path");
  path.setAttribute(
    "d",
    "M15.2 3 7.5 14.5h5.7L11.8 25l8.7-12.2h-5.6L15.2 3ZM4 9.5l3 2m17-2-3 2M4 18.5l3-2m17 2-3-2",
  );
  path.setAttribute("fill", "currentColor");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.2");
  path.setAttribute("stroke-linejoin", "miter");
  svg.appendChild(path);
  return svg;
}

function buildCircularGauge(
  doc: Document,
  kind: "turret" | "armor" | "fuel",
  iconPath: string,
): { readonly item: HTMLDivElement; readonly val: HTMLSpanElement; readonly fgCircle: Element } {
  const item = doc.createElement("div");
  item.className = "tc-veh-gauge-item";
  item.dataset["vehicleGauge"] = kind;

  const val = doc.createElement("span");
  val.className = "tc-veh-gauge-val";
  val.textContent = kind === "turret" ? "∞" : "100%";

  const ringWrap = doc.createElement("div");
  ringWrap.className = "tc-veh-gauge-ring";

  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 34 34");
  svg.setAttribute("width", "34");
  svg.setAttribute("height", "34");
  svg.setAttribute("aria-hidden", "true");

  const bgCircle = createSvgElement(doc, "circle");
  bgCircle.setAttribute("class", "tc-ring-bg");
  bgCircle.setAttribute("cx", "17");
  bgCircle.setAttribute("cy", "17");
  bgCircle.setAttribute("r", String(GAUGE_RADIUS));

  const fgCircle = createSvgElement(doc, "circle");
  fgCircle.setAttribute("class", `tc-ring-fg ${kind}`);
  fgCircle.setAttribute("data-gauge-ring", kind);
  fgCircle.setAttribute("cx", "17");
  fgCircle.setAttribute("cy", "17");
  fgCircle.setAttribute("r", String(GAUGE_RADIUS));
  fgCircle.setAttribute("stroke-dasharray", String(GAUGE_CIRCUMFERENCE));
  fgCircle.setAttribute("stroke-dashoffset", "0");

  const icon = createSvgElement(doc, "path");
  icon.setAttribute("d", iconPath);
  icon.setAttribute("fill", kind === "armor" ? "#F5F7FA" : "#E8C938");

  svg.appendChild(bgCircle);
  svg.appendChild(fgCircle);
  svg.appendChild(icon);
  ringWrap.appendChild(svg);

  item.appendChild(val);
  item.appendChild(ringWrap);
  return { item, val, fgCircle };
}

function buildScreenGrimeOverlay(
  doc: Document,
  kind: ScreenGrimeKind,
  className: string,
  hudField: string,
): HTMLDivElement {
  const root = doc.createElement("div");
  root.className = className;
  root.dataset["hudField"] = hudField;
  root.appendChild(createScreenGrimeCanvas(doc, kind));
  return root;
}

function buildHeadshotBadgeSvg(doc: Document): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 14 14");
  svg.setAttribute("width", "12");
  svg.setAttribute("height", "12");
  svg.setAttribute("aria-hidden", "true");

  const ring = createSvgElement(doc, "circle");
  ring.setAttribute("cx", "7");
  ring.setAttribute("cy", "7");
  ring.setAttribute("r", "4.4");
  ring.setAttribute("fill", "rgba(184,20,34,0.38)");
  ring.setAttribute("stroke", "#E8C938");
  ring.setAttribute("stroke-width", "1.3");
  svg.appendChild(ring);

  const cross = createSvgElement(doc, "path");
  cross.setAttribute("d", "M7 0.8 V3.6 M7 10.4 V13.2 M0.8 7 H3.6 M10.4 7 H13.2");
  cross.setAttribute("stroke", "#EF4444");
  cross.setAttribute("stroke-width", "1.4");
  cross.setAttribute("stroke-linecap", "square");
  svg.appendChild(cross);

  const dot = createSvgElement(doc, "circle");
  dot.setAttribute("cx", "7");
  dot.setAttribute("cy", "7");
  dot.setAttribute("r", "1.3");
  dot.setAttribute("fill", "#FEF3C7");
  svg.appendChild(dot);

  return svg;
}

function buildClassIconSvg(doc: Document, classId: CommandoClassId, size = 22): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 28 28");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");

  const path = createSvgElement(doc, "path");
  path.setAttribute("d", CLASS_ICON_PATHS[classId]);
  path.setAttribute("fill", "#F5F7FA");
  svg.appendChild(path);
  return svg;
}

type PortraitKey = "walter" | "ruby" | "cato" | "astrid" | "leon" | "radio";

function resolveSpeakerPortraitKey(speaker: string): PortraitKey {
  const upper = speaker.toUpperCase();
  if (upper.includes("LEON")) return "leon";
  if (upper.includes("WALTER") || upper.includes("STRIKE")) return "walter";
  if (upper.includes("RUBY") || upper.includes("OPERATOR")) return "ruby";
  if (upper.includes("CATO") || upper.includes("DEFENDER")) return "cato";
  if (upper.includes("ASTRID") || upper.includes("MEDIC")) return "astrid";
  return "radio";
}

function classIdToPortraitKey(classId: CommandoClassId): PortraitKey {
  switch (classId) {
    case "strike":
      return "walter";
    case "operator":
      return "ruby";
    case "defender":
      return "cato";
    case "medic":
      return "astrid";
  }
}

const PORTRAIT_PALETTE: Readonly<
  Record<
    PortraitKey,
    { readonly bg: string; readonly accent: string; readonly hair: string; readonly skin: string }
  >
> = {
  walter: { bg: "#1c241d", accent: "#d94a22", hair: "#4a3222", skin: "#d9a982" },
  ruby: { bg: "#27171d", accent: "#f59e20", hair: "#26181c", skin: "#e0b394" },
  cato: { bg: "#15212c", accent: "#3de8ff", hair: "#334155", skin: "#c99672" },
  astrid: { bg: "#142725", accent: "#32d94e", hair: "#d4b46a", skin: "#ebd0b8" },
  leon: { bg: "#1a202c", accent: "#e8c938", hair: "#94a3b8", skin: "#d6a988" },
  radio: { bg: "#161922", accent: "#38bdf8", hair: "#475569", skin: "#94a3b8" },
};

function buildMercPortraitSvg(doc: Document, key: PortraitKey, size = 26): Element {
  const pal = PORTRAIT_PALETTE[key];
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 28 28");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");

  const bg = createSvgElement(doc, "rect");
  bg.setAttribute("width", "28");
  bg.setAttribute("height", "28");
  bg.setAttribute("fill", pal.bg);
  svg.appendChild(bg);

  if (key === "radio") {
    const wave = createSvgElement(doc, "path");
    wave.setAttribute("d", "M4 16h4l2-6 3 11 3-8 2 3h6");
    wave.setAttribute("fill", "none");
    wave.setAttribute("stroke", pal.accent);
    wave.setAttribute("stroke-width", "2");
    wave.setAttribute("stroke-linecap", "square");
    svg.appendChild(wave);
    return svg;
  }

  // Shoulders / tactical vest
  const shoulders = createSvgElement(doc, "path");
  shoulders.setAttribute("d", "M3 28c1-6 5-8.5 11-8.5S24 22 25 28H3Z");
  shoulders.setAttribute("fill", key === "leon" ? "#cbd5e1" : "#27313d");
  svg.appendChild(shoulders);

  // Glowing cyan Sludge-Core medallion on commandos (amber lapel on Leon)
  const core = createSvgElement(doc, "circle");
  core.setAttribute("cx", "14");
  core.setAttribute("cy", "23.5");
  core.setAttribute("r", "2.1");
  core.setAttribute("fill", key === "leon" ? "#e8c938" : "#32f5c8");
  svg.appendChild(core);

  // Head
  const head = createSvgElement(doc, "circle");
  head.setAttribute("cx", "14");
  head.setAttribute("cy", "11.5");
  head.setAttribute("r", "5.5");
  head.setAttribute("fill", pal.skin);
  svg.appendChild(head);

  // Hair / helmet / glasses distinguishing silhouette
  const headgear = createSvgElement(doc, "path");
  if (key === "cato") {
    headgear.setAttribute("d", "M8 11c0-4 2.7-6.5 6-6.5s6 2.5 6 6.5H8Z");
    headgear.setAttribute("fill", "#3b4c63");
  } else if (key === "leon") {
    headgear.setAttribute("d", "M8.5 10c.5-3.4 2.6-5.2 5.5-5.2s5 1.8 5.5 5.2c-2-1.2-9-1.2-11 0Z");
    headgear.setAttribute("fill", pal.hair);
  } else {
    headgear.setAttribute(
      "d",
      "M8.4 10.6c.4-3.8 2.7-5.8 5.6-5.8s5.2 2 5.6 5.8c-1.8-1.4-9.4-1.4-11.2 0Z",
    );
    headgear.setAttribute("fill", pal.hair);
  }
  svg.appendChild(headgear);

  // Accent stripe
  const stripe = createSvgElement(doc, "rect");
  stripe.setAttribute("x", "0");
  stripe.setAttribute("y", "0");
  stripe.setAttribute("width", "28");
  stripe.setAttribute("height", "2.2");
  stripe.setAttribute("fill", pal.accent);
  svg.appendChild(stripe);

  return svg;
}

function buildSkullDiamondSvg(doc: Document, size = 24): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 28 28");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");

  const diamond = createSvgElement(doc, "polygon");
  diamond.setAttribute("points", "14,1.5 26.5,14 14,26.5 1.5,14");
  diamond.setAttribute("fill", "rgba(15, 29, 46, 0.92)");
  diamond.setAttribute("stroke", "#FFFFFF");
  diamond.setAttribute("stroke-width", "1.8");
  svg.appendChild(diamond);

  const cranium = createSvgElement(doc, "path");
  cranium.setAttribute(
    "d",
    "M14 7.5c-3.1 0-5.4 2.2-5.4 5 0 1.8.9 3.2 2.2 4v2.3h6.4v-2.3c1.3-.8 2.2-2.2 2.2-4 0-2.8-2.3-5-5.4-5Z",
  );
  cranium.setAttribute("fill", "#FFFFFF");
  svg.appendChild(cranium);

  const eyeL = createSvgElement(doc, "circle");
  eyeL.setAttribute("cx", "12.1");
  eyeL.setAttribute("cy", "12.8");
  eyeL.setAttribute("r", "1.2");
  eyeL.setAttribute("fill", "#0F1D2E");
  svg.appendChild(eyeL);

  const eyeR = createSvgElement(doc, "circle");
  eyeR.setAttribute("cx", "15.9");
  eyeR.setAttribute("cy", "12.8");
  eyeR.setAttribute("r", "1.2");
  eyeR.setAttribute("fill", "#0F1D2E");
  svg.appendChild(eyeR);

  return svg;
}

function buildEcgFlatlineSvg(doc: Document): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 140 16");
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", "12");
  svg.setAttribute("aria-hidden", "true");

  const line = createSvgElement(doc, "path");
  line.setAttribute("d", "M0 9 H24 L29 3 L34 14 L39 7 L43 9 H140");
  line.setAttribute("fill", "none");
  line.setAttribute("stroke", "#38BDF8");
  line.setAttribute("stroke-width", "1.6");
  line.setAttribute("stroke-linecap", "round");
  line.setAttribute("stroke-linejoin", "round");
  svg.appendChild(line);
  return svg;
}

function buildHeartSvg(doc: Document): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 16 14");
  svg.setAttribute("width", "12");
  svg.setAttribute("height", "11");
  svg.setAttribute("aria-hidden", "true");

  const path = createSvgElement(doc, "path");
  path.setAttribute(
    "d",
    "M8 13 1.8 7.2C.4 5.8.4 3.4 1.9 2c1.4-1.3 3.6-1.2 4.9.2L8 3.5l1.2-1.3c1.3-1.4 3.5-1.5 4.9-.2 1.5 1.4 1.5 3.8.1 5.2L8 13Z",
  );
  path.setAttribute("fill", "currentColor");
  svg.appendChild(path);
  return svg;
}

function buildMedkitCrossSvg(doc: Document, size = 12): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");

  const box = createSvgElement(doc, "rect");
  box.setAttribute("x", "1.5");
  box.setAttribute("y", "2.5");
  box.setAttribute("width", "13");
  box.setAttribute("height", "11");
  box.setAttribute("fill", "rgba(14, 24, 34, 0.85)");
  box.setAttribute("stroke", "#38BDF8");
  box.setAttribute("stroke-width", "1.2");
  svg.appendChild(box);

  const cross = createSvgElement(doc, "path");
  cross.setAttribute("d", "M7 4.8h2v2.2h2.2v2H9v2.2H7V9H4.8V7H7V4.8Z");
  cross.setAttribute("fill", "#2CE66D");
  svg.appendChild(cross);
  return svg;
}

function buildSludgeSeedSvg(doc: Document, size = 12): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");

  const crystal = createSvgElement(doc, "polygon");
  crystal.setAttribute("points", "8,1 13.5,6.5 8,15 2.5,6.5");
  crystal.setAttribute("fill", "#38BDF8");
  crystal.setAttribute("stroke", "#E0F2FE");
  crystal.setAttribute("stroke-width", "1.1");
  svg.appendChild(crystal);
  return svg;
}

function buildPingDiamondSvg(doc: Document, size = 14): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");

  const outer = createSvgElement(doc, "polygon");
  outer.setAttribute("points", "8,1 15,8 8,15 1,8");
  outer.setAttribute("fill", "rgba(25, 184, 255, 0.28)");
  outer.setAttribute("stroke", "#19B8FF");
  outer.setAttribute("stroke-width", "1.6");
  svg.appendChild(outer);

  const inner = createSvgElement(doc, "polygon");
  inner.setAttribute("points", "8,4.6 11.4,8 8,11.4 4.6,8");
  inner.setAttribute("fill", "#E0F2FE");
  svg.appendChild(inner);
  return svg;
}

function buildHitArcSvg(doc: Document): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 148 148");
  svg.setAttribute("width", "148");
  svg.setAttribute("height", "148");
  svg.setAttribute("aria-hidden", "true");

  const outerArc = createSvgElement(doc, "path");
  outerArc.setAttribute("d", "M 42 20 A 60 60 0 0 1 106 20");
  outerArc.setAttribute("fill", "none");
  outerArc.setAttribute("stroke", "#DC2626");
  outerArc.setAttribute("stroke-width", "6");
  outerArc.setAttribute("stroke-linecap", "round");
  svg.appendChild(outerArc);

  const innerArc = createSvgElement(doc, "path");
  innerArc.setAttribute("d", "M 50 23 A 54 54 0 0 1 98 23");
  innerArc.setAttribute("fill", "none");
  innerArc.setAttribute("stroke", "#FCA5A5");
  innerArc.setAttribute("stroke-width", "2.2");
  innerArc.setAttribute("stroke-linecap", "round");
  svg.appendChild(innerArc);
  return svg;
}

function buildDownedCountdownRingSvg(doc: Document): {
  readonly svg: Element;
  readonly arc: Element;
} {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 72 72");
  svg.setAttribute("width", "72");
  svg.setAttribute("height", "72");
  svg.setAttribute("aria-hidden", "true");

  const bg = createSvgElement(doc, "circle");
  bg.setAttribute("cx", "36");
  bg.setAttribute("cy", "36");
  bg.setAttribute("r", String(DOWNED_RING_RADIUS));
  bg.setAttribute("fill", "rgba(18, 6, 10, 0.72)");
  bg.setAttribute("stroke", "rgba(255, 255, 255, 0.22)");
  bg.setAttribute("stroke-width", "4");
  svg.appendChild(bg);

  const arc = createSvgElement(doc, "circle");
  arc.setAttribute("cx", "36");
  arc.setAttribute("cy", "36");
  arc.setAttribute("r", String(DOWNED_RING_RADIUS));
  arc.setAttribute("fill", "none");
  arc.setAttribute("stroke", "#EF4444");
  arc.setAttribute("stroke-width", "4");
  arc.setAttribute("stroke-dasharray", String(DOWNED_RING_CIRCUMFERENCE));
  arc.setAttribute("stroke-dashoffset", "0");
  arc.setAttribute("transform", "rotate(-90 36 36)");
  svg.appendChild(arc);

  return { svg, arc };
}

function buildHitmarkerSvg(doc: Document): Element {
  const svg = createSvgElement(doc, "svg");
  svg.setAttribute("viewBox", "0 0 34 34");
  svg.setAttribute("width", "34");
  svg.setAttribute("height", "34");

  const outerGroup = createSvgElement(doc, "g");
  outerGroup.setAttribute("class", "tc-hm-kill-outer");
  const outerPaths: readonly string[] = [
    "M2.5 2.5 L10 10",
    "M31.5 2.5 L24 10",
    "M2.5 31.5 L10 24",
    "M31.5 31.5 L24 24",
  ];
  for (const d of outerPaths) {
    const p = createSvgElement(doc, "path");
    p.setAttribute("d", d);
    p.setAttribute("stroke", "#EF4444");
    p.setAttribute("stroke-width", "2.8");
    p.setAttribute("stroke-linecap", "square");
    outerGroup.appendChild(p);
  }
  svg.appendChild(outerGroup);

  const paths: readonly string[] = ["M6 6 L13 13", "M28 6 L21 13", "M6 28 L13 21", "M28 28 L21 21"];
  for (const d of paths) {
    const p = createSvgElement(doc, "path");
    p.setAttribute("d", d);
    p.setAttribute("stroke", "currentColor");
    p.setAttribute("stroke-width", "2.4");
    p.setAttribute("stroke-linecap", "square");
    svg.appendChild(p);
  }
  return svg;
}

function appendBindingBadge(
  doc: Document,
  parent: HTMLElement,
  useXbox: boolean,
  glyph: XboxGlyphId,
  keyLabel: string,
  sizePx = 18,
): void {
  if (useXbox) {
    parent.appendChild(createXboxGlyphElement(doc, glyph, { sizePx }));
  } else {
    parent.appendChild(createKeycap(doc, keyLabel));
  }
}

function isSniperScopeVisible(snapshot: ToxicHudSnapshot): boolean {
  return (
    !snapshot.inVehicle && snapshot.activeWeapon === "mk110-sniper" && snapshot.adsBlend > 0.72
  );
}

function getPromptBinding(kind: ContextPrompt["kind"]): {
  readonly glyph: XboxGlyphId;
  readonly keyLabel: string;
  readonly variant: "winch" | "hub" | "fortification" | "default";
} {
  if (kind === "winch-gate" || kind === "winch-mud") {
    return { glyph: "LT", keyLabel: "RMB", variant: "winch" };
  }
  if (kind === "hub-barracks" || kind === "hub-locker" || kind === "hub-ammo") {
    return { glyph: "X", keyLabel: "R", variant: "hub" };
  }
  if (
    kind === "build-fortification" ||
    kind === "repair-fortification" ||
    kind === "revive-squadmate" ||
    kind === "pickup-sludge-seed" ||
    kind === "pickup-fuel-can" ||
    kind === "refuel-vehicle"
  ) {
    return { glyph: "X", keyLabel: "R", variant: "fortification" };
  }
  return { glyph: "X", keyLabel: "R", variant: "default" };
}

function appendCircularPromptBadge(
  doc: Document,
  slot: HTMLElement,
  useXbox: boolean,
  glyph: XboxGlyphId,
  keyLabel: string,
): void {
  if (useXbox) {
    slot.appendChild(createXboxGlyphElement(doc, glyph, { sizePx: 18 }));
  } else {
    const kbd = doc.createElement("kbd");
    kbd.className = keyLabel.length > 1 ? "tc-prompt-key compact" : "tc-prompt-key";
    kbd.dataset["keycap"] = "true";
    kbd.textContent = keyLabel;
    slot.appendChild(kbd);
  }
}

function getClassPassiveChip(spec: ClassSpec): string {
  if (spec.damageMult > 1) return `+${String(Math.round((spec.damageMult - 1) * 100))}% GUN DMG`;
  if (spec.vehicleArmorMult > 1)
    return `+${String(Math.round((spec.vehicleArmorMult - 1) * 100))}% ARMOR & WINCH`;
  if (spec.reloadSpeedMult > 1)
    return `+${String(Math.round((spec.reloadSpeedMult - 1) * 100))}% RELOAD`;
  return `+${String(Math.round((spec.meleeMult - 1) * 100))}% MELEE`;
}

function isPrimaryPointerButton(event: Event): boolean {
  if ("button" in event && typeof event.button === "number") {
    return event.button === 0;
  }
  return true;
}

function clampIndex(index: number, count: number): number {
  if (count <= 0 || !Number.isFinite(index)) {
    return 0;
  }
  return Math.max(0, Math.min(count - 1, Math.floor(index)));
}

interface KillFeedRowSlot {
  readonly rowEl: HTMLDivElement;
  readonly labelEl: HTMLSpanElement;
  readonly pointsEl: HTMLSpanElement;
  lastVisible: boolean | null;
  lastId: number;
  lastLabel: string;
  lastPoints: number;
  lastHeadshot: boolean | null;
  lastOpacityBucket: number;
}

interface SquadRowSlot {
  readonly rowEl: HTMLDivElement;
  readonly portraitEl: HTMLSpanElement;
  readonly miniEmblemEl: HTMLSpanElement;
  readonly nameTextEl: HTMLSpanElement;
  readonly downedTagEl: HTMLSpanElement;
  readonly hpFillEl: HTMLDivElement;
  readonly partsValEl: HTMLSpanElement;
  readonly medkitsValEl: HTMLSpanElement;
  readonly skillDiamondEl: HTMLSpanElement;
  lastVisible: boolean | null;
  lastClassId: CommandoClassId | null;
  lastMercName: string;
  lastHpRatioStep: number;
  lastHpTier: "high" | "mid" | "low" | null;
  lastDowned: boolean | null;
  lastDownedLabel: string;
  lastSpareParts: number;
  lastMedkits: number;
  lastSkillReady: boolean | null;
}

interface WorldReviveSlot {
  readonly el: HTMLDivElement;
  readonly distEl: HTMLSpanElement;
  lastVisible: boolean | null;
  lastX: number;
  lastY: number;
  lastDist: number;
}

interface CompassPoiSlot {
  readonly el: HTMLDivElement;
  lastVisible: boolean | null;
  lastKind: CompassPoiMarker["kind"] | null;
  lastBearing: number;
}

interface WeaponSlotView {
  readonly slotEl: HTMLDivElement;
  readonly nameEl: HTMLSpanElement;
  readonly svgWrapEl: HTMLSpanElement;
  weaponId: WeaponId;
  lastTier: WeaponRarityTier;
  lastActive: boolean | null;
}

interface ClassTreeRowView {
  readonly btn: HTMLButtonElement;
  readonly lvlEl: HTMLSpanElement;
  readonly xpFillEl: HTMLDivElement;
  readonly morphEl: HTMLSpanElement;
}

interface MorphCardSlot {
  readonly btn: HTMLButtonElement;
  readonly lvlEl: HTMLSpanElement;
  readonly nameEl: HTMLSpanElement;
  readonly descEl: HTMLDivElement;
  classId: CommandoClassId;
  morphId: SkillMorphId;
  unlocked: boolean;
}

interface ClassHeroView {
  readonly artEl: HTMLDivElement;
  readonly nameEl: HTMLDivElement;
  readonly roleEl: HTMLDivElement;
  readonly skillEl: HTMLDivElement;
  readonly hpEl: HTMLSpanElement;
  readonly passiveEl: HTMLSpanElement;
  readonly cooldownEl: HTMLSpanElement;
}

interface GearStatRowView {
  readonly rowEl: HTMLDivElement;
  readonly labelEl: HTMLSpanElement;
  readonly valueEl: HTMLSpanElement;
  readonly fillEl: HTMLDivElement;
  readonly nextFillEl: HTMLDivElement;
}

interface GearPreviewView {
  readonly rootEl: HTMLDivElement;
  readonly artEl: HTMLDivElement;
  readonly nameEl: HTMLSpanElement;
  readonly tagEl: HTMLSpanElement;
  readonly noteEl: HTMLDivElement;
  readonly statRows: readonly GearStatRowView[];
}

/** Returns a finished picture of the item, or null while there is none; then a silhouette shows. */
export type BarracksArtSource = (id: BarracksArtId) => HTMLCanvasElement | null;

interface ArmoryWeaponView {
  readonly weaponId: WeaponId;
  readonly cardEl: HTMLDivElement;
  readonly rarityEl: HTMLSpanElement;
  readonly deltaEl: HTMLDivElement;
  readonly upgradeBtn: HTMLButtonElement;
}

interface DebriefRowSlot {
  readonly rowEl: HTMLDivElement;
  readonly portraitEl: HTMLSpanElement;
  readonly nameEl: HTMLSpanElement;
  readonly statsEl: HTMLSpanElement;
  lastClassId: CommandoClassId | null;
}

export class SludgeSquadHud {
  private readonly actions: ToxicHudActions;
  private readonly styleEl: HTMLStyleElement | null;
  private readonly root: HTMLDivElement | null;
  private readonly cleanups: (() => void)[] = [];

  // Vignettes & Screen-Edge Blood Spatter
  private readonly damageVignetteEl: HTMLDivElement | null = null;
  private readonly sludgeVignetteEl: HTMLDivElement | null = null;
  private readonly healVignetteEl: HTMLDivElement | null = null;
  private readonly bloodSpatterEl: HTMLDivElement | null = null;

  // Live HUD containers (shared by Playable Outpost Hub + Active Mission)
  private readonly playingHudEl: HTMLDivElement | null = null;
  private readonly scoreStripEl: HTMLDivElement | null = null;
  private readonly scoreValEl: HTMLSpanElement | null = null;
  private readonly killsValEl: HTMLSpanElement | null = null;
  private readonly hordeValEl: HTMLSpanElement | null = null;
  private readonly timeValEl: HTMLSpanElement | null = null;
  private readonly killFeedRows: readonly KillFeedRowSlot[] = [];
  private readonly sparePartsBadgeEl: HTMLDivElement | null = null;
  private readonly sparePartsValEl: HTMLSpanElement | null = null;
  private readonly radioBannerEl: HTMLDivElement | null = null;
  private readonly radioPortraitEl: HTMLDivElement | null = null;
  private readonly radioSpeakerEl: HTMLSpanElement | null = null;
  private readonly radioTextEl: HTMLDivElement | null = null;

  // Top-Left Hub Objectives & Top-Right Hub Operation / Firing Range Status
  private readonly hubBannerEl: HTMLDivElement | null = null;
  private readonly hubStatusWrapEl: HTMLDivElement | null = null;
  private readonly hubOpChipEl: HTMLSpanElement | null = null;
  private readonly rangeBadgeEl: HTMLDivElement | null = null;
  private readonly rangeStatsEl: HTMLSpanElement | null = null;

  // Top-Left Mission Objectives & Top-Center Hairline Compass, Boss, Telegraph & Extraction
  private readonly objCardEl: HTMLDivElement | null = null;
  private readonly stageTagEl: HTMLSpanElement | null = null;
  private readonly compassPinEl: HTMLDivElement | null = null;
  private readonly compassPingPinEl: HTMLDivElement | null = null;
  private readonly compassPingDistEl: HTMLSpanElement | null = null;
  private readonly compassRevivePinEl: HTMLDivElement | null = null;
  private readonly compassReviveDistEl: HTMLSpanElement | null = null;
  private readonly compassPoiSlots: readonly CompassPoiSlot[] = [];
  private readonly compassChevLeftEl: HTMLSpanElement | null = null;
  private readonly compassChevRightEl: HTMLSpanElement | null = null;
  private readonly compassArrowEl: HTMLSpanElement | null = null;
  private readonly compassDistEl: HTMLSpanElement | null = null;
  private readonly sludgeEyeDialEl: HTMLDivElement | null = null;
  private readonly sludgeEyeArcEl: Element | null = null;
  private readonly sludgeEyeLabelEl: HTMLSpanElement | null = null;
  private readonly sludgeEyePipEls: readonly HTMLSpanElement[] = [];
  private readonly churchWaveBadgeEl: HTMLDivElement | null = null;
  private readonly phaseBannerEl: HTMLDivElement | null = null;
  private readonly phaseTitleEl: HTMLDivElement | null = null;
  private readonly phaseSubEl: HTMLDivElement | null = null;
  private readonly objTitleEl: HTMLDivElement | null = null;
  private readonly objDetailEl: HTMLSpanElement | null = null;
  private readonly gateProgressEl: HTMLDivElement | null = null;
  private readonly gatePctEl: HTMLSpanElement | null = null;
  private readonly gateFillEl: HTMLDivElement | null = null;
  private readonly bossBarEl: HTMLDivElement | null = null;
  private readonly bossHpEl: HTMLSpanElement | null = null;
  private readonly bossFillEl: HTMLDivElement | null = null;
  private readonly bossTelegraphEl: HTMLDivElement | null = null;
  private readonly extractBarEl: HTMLDivElement | null = null;
  private readonly extractTitleEl: HTMLSpanElement | null = null;
  private readonly extractStatusEl: HTMLSpanElement | null = null;
  private readonly extractFillEl: HTMLDivElement | null = null;

  // Center reticle, sniper scope, hitmarker, hit-arc, world ping/revive markers, downed overlay, skill-check & prompts
  private readonly crosshairEl: HTMLDivElement | null = null;
  private readonly sniperScopeEl: HTMLDivElement | null = null;
  private readonly sniperRangeEl: HTMLSpanElement | null = null;
  private readonly hitmarkerEl: HTMLDivElement | null = null;
  private readonly hitArcEl: HTMLDivElement | null = null;
  private readonly worldPingEl: HTMLDivElement | null = null;
  private readonly worldPingDistEl: HTMLSpanElement | null = null;
  private readonly worldReviveSlots: readonly WorldReviveSlot[] = [];
  private readonly downedOverlayEl: HTMLDivElement | null = null;
  private readonly downedRingArcEl: Element | null = null;
  private readonly downedTitleEl: HTMLDivElement | null = null;
  private readonly downedSecEl: HTMLSpanElement | null = null;
  private readonly downedPromptTextEl: HTMLSpanElement | null = null;
  private readonly downedPromptBadgeEl: HTMLSpanElement | null = null;
  private readonly grenadeHazardEl: HTMLDivElement | null = null;
  private readonly grenadeHazardDirEl: HTMLSpanElement | null = null;
  private readonly grenadeHazardDistEl: HTMLSpanElement | null = null;
  private readonly repairSkillCheckEl: HTMLDivElement | null = null;
  private readonly repairSkillCheckZoneEl: HTMLDivElement | null = null;
  private readonly repairSkillCheckNeedleEl: HTMLDivElement | null = null;
  private readonly repairSkillCheckHintEl: HTMLSpanElement | null = null;
  private readonly promptPillEl: HTMLDivElement | null = null;
  private readonly promptRingSvgEl: SVGElement | HTMLElement | null = null;
  private readonly promptHoldArcEl: SVGElement | HTMLElement | null = null;
  private readonly promptBadgeSlotEl: HTMLSpanElement | null = null;
  private readonly promptLabelEl: HTMLSpanElement | null = null;
  private readonly fortCycleStripEl: HTMLDivElement | null = null;
  private readonly fortCycleBadgeSlotEl: HTMLSpanElement | null = null;
  private readonly fortCycleChipEls = new Map<FortificationKind, HTMLSpanElement>();
  private readonly fortCycleCostEl: HTMLSpanElement | null = null;

  // Bottom-Left squad vitals strip + compact self vitals
  private readonly squadVitalsEl: HTMLDivElement | null = null;
  private readonly squadRows: readonly SquadRowSlot[] = [];
  private readonly heartsRowEl: HTMLDivElement | null = null;
  private readonly heartIconEls: readonly HTMLSpanElement[] = [];
  private readonly medkitSlotEl: HTMLDivElement | null = null;
  private readonly medkitKeySlotEl: HTMLSpanElement | null = null;
  private readonly medkitValEl: HTMLSpanElement | null = null;
  private readonly sludgeSeedBadgeEl: HTMLDivElement | null = null;
  private readonly snaredChipEl: HTMLSpanElement | null = null;
  private readonly crouchChipEl: HTMLSpanElement | null = null;
  private readonly fuelCanChipEl: HTMLSpanElement | null = null;
  private readonly vitalsEmblemEl: HTMLDivElement | null = null;
  private readonly classTagEl: HTMLSpanElement | null = null;
  private readonly classPatchEl: HTMLSpanElement | null = null;
  private lastAccentId: VisorAccentId | null = null;
  private lastPatchId: SquadPatchId | null = null;
  private readonly hpReadoutEl: HTMLSpanElement | null = null;
  private readonly hpFillEl: HTMLDivElement | null = null;
  private readonly sludgeRowEl: HTMLDivElement | null = null;
  private readonly sludgeValEl: HTMLSpanElement | null = null;
  private readonly sludgeFillEl: HTMLDivElement | null = null;
  private readonly onFootRowEl: HTMLDivElement | null = null;
  private readonly skillPillEl: HTMLDivElement | null = null;
  private readonly skillEmblemEl: HTMLSpanElement | null = null;
  private readonly skillIconSlotEl: HTMLSpanElement | null = null;
  private readonly skillNameEl: HTMLSpanElement | null = null;
  private readonly skillStatusEl: HTMLSpanElement | null = null;
  private readonly vehicleRecoverBadgeEl: HTMLDivElement | null = null;

  // Bottom-Center Vehicle Control Strip & Mud Alert
  private readonly vehBottomCenterEl: HTMLDivElement | null = null;
  private readonly mudBadgeEl: HTMLSpanElement | null = null;
  private readonly vehControlStripEl: HTMLDivElement | null = null;

  // Bottom-Right Weapons Stack & Adaptive Vehicle Cluster
  private readonly onFootWeaponsEl: HTMLDivElement | null = null;
  private readonly weaponNameEl: HTMLSpanElement | null = null;
  private readonly weaponRarityPipsEl: HTMLDivElement | null = null;
  private readonly ammoMagEl: HTMLSpanElement | null = null;
  private readonly ammoResEl: HTMLSpanElement | null = null;
  private readonly reloadWrapEl: HTMLDivElement | null = null;
  private readonly reloadFillEl: HTMLDivElement | null = null;
  private readonly weaponSlotViews: readonly WeaponSlotView[] = [];
  private readonly grenadePillEl: HTMLDivElement | null = null;
  private readonly compassTapeEl: HTMLDivElement | null = null;
  private lastCompassTapePx = Number.NaN;
  private emptyThrowableFlip = false;
  private readonly grenadeIconSlotEl: HTMLSpanElement | null = null;
  private readonly grenadeCountEl: HTMLSpanElement | null = null;
  private readonly grenadeIconEl: HTMLSpanElement | null = null;
  private readonly meleeHintEl: HTMLDivElement | null = null;
  private readonly meleeSvgSlotEl: HTMLSpanElement | null = null;
  private readonly meleeStaminaEl: HTMLSpanElement | null = null;
  private readonly meleePipFillEls: HTMLSpanElement[] = [];

  private readonly vehicleHudEl: HTMLDivElement | null = null;
  private readonly vehicleTitleEl: HTMLSpanElement | null = null;
  private readonly vehicleCrewEl: HTMLSpanElement | null = null;
  private readonly vehicleClingerEl: HTMLSpanElement | null = null;
  private readonly vehicleSpeedEl: HTMLSpanElement | null = null;
  private readonly turretPanelEl: HTMLDivElement | null = null;
  private readonly turretGaugeItemEl: HTMLDivElement | null = null;
  private readonly winchPillEl: HTMLDivElement | null = null;
  private readonly winchIconSlotEl: HTMLSpanElement | null = null;
  private readonly winchLabelEl: HTMLSpanElement | null = null;
  private readonly empPillEl: HTMLDivElement | null = null;
  private readonly empIconSlotEl: HTMLSpanElement | null = null;
  private readonly empLabelEl: HTMLSpanElement | null = null;
  private readonly vehicleArmorValEl: HTMLSpanElement | null = null;
  private readonly vehicleArmorRingEl: Element | null = null;
  private readonly vehicleFuelValEl: HTMLSpanElement | null = null;
  private readonly vehicleFuelRingEl: Element | null = null;

  // Loading overlay
  private readonly loadingOverlayEl: HTMLDivElement | null = null;
  private readonly loadingStageEl: HTMLDivElement | null = null;
  private readonly loadingPctEl: HTMLSpanElement | null = null;
  private readonly loadingBarEl: HTMLDivElement | null = null;
  private readonly loadingDetailEl: HTMLDivElement | null = null;
  private readonly loadingHintsEl: HTMLDivElement | null = null;

  // Barracks // 4-Tab Outpost Camp Terminal overlay (PLAY | CLASS | LOADOUT | ARMORY)
  private readonly barracksOverlayEl: HTMLDivElement | null = null;
  private readonly barracksBestTopEl: HTMLDivElement | null = null;
  private readonly barracksBestSubEl: HTMLDivElement | null = null;
  private readonly barracksSludgiteEl: HTMLDivElement | null = null;
  private readonly barracksClassLvlEl: HTMLDivElement | null = null;
  private readonly barracksTabLbEl: HTMLSpanElement | null = null;
  private readonly barracksTabRbEl: HTMLSpanElement | null = null;
  private readonly barracksTabBtns = new Map<BarracksTabId, HTMLButtonElement>();
  private readonly barracksPanels = new Map<BarracksTabId, HTMLDivElement>();
  private readonly barracksOpSectionEl: HTMLDivElement | null = null;
  private readonly barracksClassSectionEl: HTMLDivElement | null = null;
  private readonly barracksOpCards = new Map<OperationId, HTMLButtonElement>();
  private readonly barracksClassCards = new Map<CommandoClassId, HTMLButtonElement>();
  private readonly barracksVehicleBtns = new Map<VehicleKind | "auto", HTMLButtonElement>();
  private readonly barracksJukeboxGroupEl: HTMLDivElement | null = null;
  private readonly barracksJukeboxBtns = new Map<
    "hub" | "explore" | "horde" | "boss",
    HTMLButtonElement
  >();
  private readonly barracksDeployBtnEl: HTMLButtonElement | null = null;
  private readonly barracksClassTreeRows = new Map<CommandoClassId, ClassTreeRowView>();
  private readonly barracksSkillTreeNodes: readonly Element[] = [];
  private readonly barracksMorphCards: MorphCardSlot[] = [];
  private readonly barracksMasteryBadgeEl: HTMLDivElement | null = null;
  private readonly barracksLoadoutCards: {
    readonly slot: keyof LoadoutSelection;
    readonly value: string;
    readonly btn: HTMLButtonElement;
  }[] = [];
  private readonly barracksArmoryViews: ArmoryWeaponView[] = [];
  private readonly barracksPersonalizationCards: {
    readonly slot: keyof PersonalizationSelection;
    readonly value: string;
    readonly btn: HTMLButtonElement;
  }[] = [];
  private readonly barracksPersPreviewEl: HTMLDivElement | null = null;
  private readonly barracksPersPortraitEl: HTMLDivElement | null = null;
  private readonly barracksPersPatchEl: HTMLDivElement | null = null;
  private readonly barracksMasteryLvlEl: HTMLSpanElement | null = null;
  private readonly barracksClassHero: ClassHeroView | null = null;
  private readonly barracksLoadoutPreview: GearPreviewView | null = null;
  private readonly barracksArmoryPreview: GearPreviewView | null = null;
  private barracksArtSource: BarracksArtSource | null = null;
  private readonly barracksPersNameEl: HTMLDivElement | null = null;
  private readonly barracksPersMetaEl: HTMLDivElement | null = null;
  private readonly barracksHintsEl: HTMLDivElement | null = null;

  // Armory // Class Locker overlay
  private readonly lockerOverlayEl: HTMLDivElement | null = null;
  private readonly lockerClassCards = new Map<CommandoClassId, HTMLButtonElement>();
  private readonly lockerEquippedPills = new Map<CommandoClassId, HTMLSpanElement>();
  private readonly lockerHintsEl: HTMLDivElement | null = null;

  // Pause overlay
  private readonly pauseOverlayEl: HTMLDivElement | null = null;
  private readonly pauseTitleEl: HTMLHeadingElement | null = null;
  private readonly pauseSubEl: HTMLDivElement | null = null;
  private readonly pauseCtrlListEl: HTMLDivElement | null = null;
  private readonly pauseTipListEl: HTMLDivElement | null = null;
  private readonly pauseButtons: HTMLButtonElement[] = [];
  private readonly pauseAudioValEl: HTMLSpanElement | null = null;
  private readonly pauseSensValEl: HTMLSpanElement | null = null;
  private readonly pauseInvertValEl: HTMLSpanElement | null = null;
  private readonly pauseSfxVolValEl: HTMLSpanElement | null = null;
  private readonly pauseMusicVolValEl: HTMLSpanElement | null = null;
  private readonly pauseVoiceVolValEl: HTMLSpanElement | null = null;
  private readonly pauseSubtitlesValEl: HTMLSpanElement | null = null;
  private readonly pauseHintsEl: HTMLDivElement | null = null;

  // Victory / Defeat overlay
  private readonly gameOverOverlayEl: HTMLDivElement | null = null;
  private readonly gameOverCardEl: HTMLDivElement | null = null;
  private readonly gameOverTitleEl: HTMLHeadingElement | null = null;
  private readonly gameOverSubEl: HTMLDivElement | null = null;
  private readonly gameOverRankDiamondEl: HTMLDivElement | null = null;
  private readonly gameOverRankEl: HTMLDivElement | null = null;
  private readonly gameOverScoreEl: HTMLDivElement | null = null;
  private readonly gameOverBestEl: HTMLSpanElement | null = null;
  private readonly gameOverNewBestEl: HTMLSpanElement | null = null;
  private readonly gameOverEarnedXpEl: HTMLSpanElement | null = null;
  private readonly gameOverEarnedSludgiteEl: HTMLSpanElement | null = null;
  private readonly gameOverDebriefGridEl: HTMLDivElement | null = null;
  private readonly gameOverDebriefRows: readonly DebriefRowSlot[] = [];
  private readonly gameOverKillsEl: HTMLSpanElement | null = null;
  private readonly gameOverCritsEl: HTMLSpanElement | null = null;
  private readonly gameOverRoadkillsEl: HTMLSpanElement | null = null;
  private readonly gameOverMeleeEl: HTMLSpanElement | null = null;
  private readonly gameOverTimeEl: HTMLSpanElement | null = null;
  private readonly gameOverDamageEl: HTMLSpanElement | null = null;
  private readonly gameOverButtons: HTMLButtonElement[] = [];
  private readonly gameOverHintsEl: HTMLDivElement | null = null;

  // Dirty-check caches (primitive fields for zero per-frame string/DOM churn)
  private lastInputMode: InputDisplayMode | null = null;
  private lastOverlayMode: GameMode | null = null;
  private lastOverlayHubModal: HubModalKind | null = null;
  private lastOverlayPaused: boolean | null = null;
  private lastOverlayLoading: boolean | null = null;

  private lastLoadingPct = -1;
  private lastLoadingStage: string | null = null;
  private lastLoadingDetail: string | null = null;
  private lastLoadingHintMode: InputDisplayMode | null = null;

  private lastHubOpId: OperationId | null = null;
  private lastRangeHits = -1;
  private lastRangeHeadshots = -1;

  private lastBarracksBestScore = -1;
  private lastBarracksBestRank: MissionRank | null | undefined = undefined;
  private lastBarracksTotalKills = -1;
  private lastBarracksMissionsCompleted = -1;
  private lastBarracksTab: BarracksTabId | null = null;
  private lastBarracksOpId: OperationId | null = null;
  private lastBarracksClassId: CommandoClassId | null = null;
  private lastBarracksFocusSection: BarracksFocusSection | null = null;
  private lastBarracksFocusIndex = -1;
  private lastBarracksVehicle: VehicleKind | "auto" | null = null;
  private lastBarracksJukebox: "hub" | "explore" | "horde" | "boss" | null = null;
  private lastBarracksSludgite = -1;
  private lastBarracksClassKey = "";
  private lastBarracksLoadoutKey = "";
  private lastBarracksArmoryKey = "";
  private lastBarracksPersKey = "";
  private lastBarracksHintMode: InputDisplayMode | null = null;

  private lastLockerClassId: CommandoClassId | null = null;
  private lastLockerFocusIndex = -1;
  private lastLockerHintMode: InputDisplayMode | null = null;

  private lastScore = -1;
  private lastKills = -1;
  private lastHorde = -1;
  private lastElapsedFloor = -1;
  private lastSpareParts = -1;

  private lastRadioPresent: boolean | null = null;
  private lastRadioSpeaker = "";
  private lastRadioPortraitKey: PortraitKey | null = null;
  private lastRadioText = "";

  private lastStage: MissionStage | null = null;
  private lastObjTitle = "";
  private lastObjDetail = "";
  private lastCompassBearing = Number.NaN;
  private lastCompassDist = -1;
  private lastCompassLabel = "";
  private lastCompassPingVisible: boolean | null = null;
  private lastCompassPingBearing = Number.NaN;
  private lastCompassPingDist = -1;
  private lastCompassReviveVisible: boolean | null = null;
  private lastCompassReviveBearing = Number.NaN;
  private lastCompassReviveDist = -1;
  private lastSludgeEyeVisible: boolean | null = null;
  private lastSludgeEyePhase: SludgeEyePhase | null = null;
  private lastSludgeEyeTimerCeil = -1;
  private lastChurchWave: 0 | 1 | 2 | 3 = 0;
  private lastPhaseBannerVisible: boolean | null = null;
  private lastPhaseTitle = "";
  private lastPhaseSub = "";
  private lastGateVisible: boolean | null = null;
  private lastGatePct = -1;

  private lastBossVisible: boolean | null = null;
  private lastBossHp = -1;
  private lastBossMaxHp = -1;
  private lastBossTelegraph: BossTelegraphKind | null = null;

  private lastExtractVisible: boolean | null = null;
  private lastExtractRemainCeil = -1;
  private lastExtractInside: boolean | null = null;
  private lastExtractPct = -1;

  private lastChInVehicle: boolean | null = null;
  private lastChWeapon: WeaponId | null = null;
  private lastChAdsBucket = -1;
  private lastChMeleeActive: boolean | null = null;
  private lastSniperScopeVisible: boolean | null = null;
  private lastSniperRangeM = -1;
  private lastHitState: -1 | 0 | 1 | 2 | 3 | 4 = -1;
  private lastHitArcVisible: boolean | null = null;
  private lastHitArcBearing = Number.NaN;
  private lastHitArcOpacityBucket = -1;
  private lastWorldPingVisible: boolean | null = null;
  private lastWorldPingX = Number.NaN;
  private lastWorldPingY = Number.NaN;
  private lastWorldPingDist = -1;
  private lastDownedOverlayVisible: boolean | null = null;
  private lastDownedSecCeil = -1;
  private lastDownedRingStep = -1;
  private lastDownedText = "";
  private lastDownedBadgeKey = "";
  private lastDownedCocooned: boolean | null = null;

  private lastSkillCheckVisible: boolean | null = null;
  private lastSkillCheckCursorPx = -1;
  private lastSkillCheckZoneKey = "";
  private lastSkillCheckFlashState: -1 | 0 | 1 | 2 = -1;
  private lastSkillCheckInputMode: InputDisplayMode | null = null;

  private lastFortCycleVisible: boolean | null = null;
  private lastFortCycleKind: FortificationKind | null = null;
  private lastFortCycleCost = -1;
  private lastFortCycleInputMode: InputDisplayMode | null = null;

  private lastSquadStripVisible: boolean | null = null;
  private lastHeartsCount = -1;
  private lastMedkitsCount = -1;
  private lastMedkitInputMode: InputDisplayMode | null = null;
  private lastMedkitInVehicle: boolean | null = null;
  private lastSludgeSeedVisible: boolean | null = null;
  private lastSnaredVisible: boolean | null = null;
  private lastCrouchVisible: boolean | null = null;
  private lastFuelCanVisible: boolean | null = null;
  private lastWepReserveEmpty: boolean | null = null;

  private lastDamageBucket = -1;
  private lastSludgeBucket = -1;
  private lastHealVignetteVisible: boolean | null = null;
  private lastBloodBucket = -1;
  private lastBloodSeed = -1;

  private lastPromptVisible: boolean | null = null;
  private lastPromptKind: ContextPrompt["kind"] | null | undefined = undefined;
  private lastPromptLabel = "";
  private lastPromptInputMode: InputDisplayMode | null = null;
  private lastPromptIsHold: boolean | null = null;
  private lastPromptHoldStep = -1;

  private lastGrenadeHazardVisible: boolean | null = null;
  private lastGrenadeHazardDist = -1;
  private lastGrenadeHazardBearing = Number.NaN;
  private lastGrenadeHazardFuseStep = -1;
  private lastGrenadeHazardUrgent: boolean | null = null;

  private lastVitalsClassId: CommandoClassId | null = null;
  private lastVitalsHp = -1;
  private lastVitalsMaxHp = -1;
  private lastVitalsHpTier: "overheal" | "high" | "mid" | "low" | null = null;
  private lastVitalsSludge = -1;
  private lastVitalsSludgeVisible: boolean | null = null;
  private lastVitalsInVehicle: boolean | null = null;
  private lastVitalsSkillMode: -1 | 0 | 1 | 2 = -1;
  private lastVitalsSkillSec = -1;
  private lastVitalsGrenades = -1;
  private lastVitalsThrowable: ThrowableKind | null = null;
  private lastVitalsRecoverVisible: boolean | null = null;
  private lastVitalsDisabledCeil = -1;
  private lastVitalsIconMode: InputDisplayMode | null = null;

  private lastVehVisible: boolean | null = null;
  private lastVehKind: VehicleKind | null = null;
  private lastVehCamMode: VehicleCameraMode | null = null;
  private lastVehClingerCount = -1;
  private lastVehSpeedKph = Number.NaN;
  private lastVehArmor = -1;
  private lastVehMaxArmor = -1;
  private lastVehArmorLow: boolean | null = null;
  private lastVehFuel = -1;
  private lastVehMaxFuel = -1;
  private lastVehFuelLow: boolean | null = null;
  private lastVehInMud: boolean | null = null;
  private lastVehIconMode: InputDisplayMode | null = null;
  private lastVehWinchState: -1 | 0 | 1 | 2 = -1;
  private lastVehEmpCeil = -1;
  private lastVehEmpKind: VehicleKind | null = null;

  private lastWepInVehicle: boolean | null = null;
  private lastWepActive: WeaponId | null = null;
  private lastWepActiveTier: WeaponRarityTier | -1 = -1;
  private lastWepMelee: MeleeWeaponId | null = null;
  private lastWepMag = -1;
  private lastWepMagSize = -1;
  private lastWepReserve = -1;
  private lastWepReloading: boolean | null = null;
  private lastWepReloadPct = -1;
  private lastMeleeStaminaStep = -1;
  private lastMeleeStaminaMax = -1;
  private lastWeaponsHintMode: InputDisplayMode | null = null;
  private lastVehStripKey = "";

  private lastPauseMode: GameMode | null = null;
  private lastPauseOpId: OperationId | null = null;
  private lastPauseGuideKey = "";
  private lastPauseClassId: CommandoClassId | null = null;
  private lastPauseStage: MissionStage | null = null;
  private lastPauseFocus = -1;
  private lastPauseAudioMuted: boolean | null = null;
  private lastPauseSensitivity: string | null = null;
  private lastPauseInvertY: boolean | null = null;
  private lastPauseSfxPct = -1;
  private lastPauseMusicPct = -1;
  private lastPauseVoicePct = -1;
  private lastPauseSubtitles: boolean | null = null;

  private lastGoMode: GameMode | null = null;
  private lastGoOpId: OperationId | null = null;
  private lastGoClassId: CommandoClassId | null = null;
  private lastGoRank: MissionRank | null = null;
  private lastGoScore = -1;
  private lastGoBestScore = -1;
  private lastGoProgressBestScore = -1;
  private lastGoEarnedXp = -1;
  private lastGoEarnedSludgite = -1;
  private lastGoDebriefKey = "";
  private lastGoKills = -1;
  private lastGoCrits = -1;
  private lastGoRoadkills = -1;
  private lastGoMeleeKills = -1;
  private lastGoElapsedFloor = -1;
  private lastGoDamageTaken = -1;
  private lastGoFocus = -1;
  private lastGameOverHintMode: InputDisplayMode | null = null;

  private disposed = false;

  constructor(container: HTMLElement, actions: ToxicHudActions) {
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
    if (
      !("classList" in probe) ||
      typeof probe.appendChild !== "function" ||
      typeof probe.addEventListener !== "function"
    ) {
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
    root.className = "tc-hud-root";
    root.dataset["toxicHud"] = "true";
    root.dataset["inputMode"] = "keyboard-mouse";
    container.appendChild(root);
    this.root = root;

    // Vignettes & Screen-Edge Blood Spatter
    const damageVig = doc.createElement("div");
    damageVig.className = "tc-vignette damage";
    damageVig.dataset["hudField"] = "damage-vignette";
    root.appendChild(damageVig);
    this.damageVignetteEl = damageVig;

    const sludgeVig = buildScreenGrimeOverlay(doc, "tar", "tc-vignette sludge", "sludge-vignette");
    root.appendChild(sludgeVig);
    this.sludgeVignetteEl = sludgeVig;

    const healVig = doc.createElement("div");
    healVig.className = "tc-vignette heal";
    healVig.dataset["hudField"] = "heal-vignette";
    root.appendChild(healVig);
    this.healVignetteEl = healVig;

    const bloodSpatter = buildScreenGrimeOverlay(doc, "blood", "tc-blood-spatter", "blood-spatter");
    root.appendChild(bloodSpatter);
    this.bloodSpatterEl = bloodSpatter;

    // Build Live HUD (shared between Playable Outpost Hub & Active Mission)
    const playing = this.buildPlayingHud(doc);
    root.appendChild(playing.root);
    this.playingHudEl = playing.root;
    this.scoreStripEl = playing.scoreStrip;
    this.scoreValEl = playing.scoreVal;
    this.killsValEl = playing.killsVal;
    this.hordeValEl = playing.hordeVal;
    this.timeValEl = playing.timeVal;
    this.killFeedRows = playing.killFeedRows;
    this.sparePartsBadgeEl = playing.sparePartsBadge;
    this.sparePartsValEl = playing.sparePartsVal;
    this.radioBannerEl = playing.radioBanner;
    this.radioPortraitEl = playing.radioPortrait;
    this.radioSpeakerEl = playing.radioSpeaker;
    this.radioTextEl = playing.radioText;
    this.hubBannerEl = playing.hubBanner;
    this.hubStatusWrapEl = playing.hubStatusWrap;
    this.hubOpChipEl = playing.hubOpChip;
    this.rangeBadgeEl = playing.rangeBadge;
    this.rangeStatsEl = playing.rangeStats;
    this.objCardEl = playing.objCard;
    this.stageTagEl = playing.stageTag;
    this.compassPinEl = playing.compassPin;
    this.compassPingPinEl = playing.compassPingPin;
    this.compassPingDistEl = playing.compassPingDist;
    this.compassRevivePinEl = playing.compassRevivePin;
    this.compassReviveDistEl = playing.compassReviveDist;
    this.compassPoiSlots = playing.compassPoiSlots;
    this.compassChevLeftEl = playing.compassChevLeft;
    this.compassChevRightEl = playing.compassChevRight;
    this.compassArrowEl = playing.compassArrow;
    this.compassDistEl = playing.compassDist;
    this.sludgeEyeDialEl = playing.sludgeEyeDial;
    this.sludgeEyeArcEl = playing.sludgeEyeArc;
    this.sludgeEyeLabelEl = playing.sludgeEyeLabel;
    this.sludgeEyePipEls = playing.sludgeEyePips;
    this.churchWaveBadgeEl = playing.churchWaveBadge;
    this.phaseBannerEl = playing.phaseBanner;
    this.phaseTitleEl = playing.phaseTitle;
    this.phaseSubEl = playing.phaseSub;
    this.objTitleEl = playing.objTitle;
    this.objDetailEl = playing.objDetail;
    this.gateProgressEl = playing.gateProgress;
    this.gatePctEl = playing.gatePct;
    this.gateFillEl = playing.gateFill;
    this.bossBarEl = playing.bossBar;
    this.bossHpEl = playing.bossHp;
    this.bossFillEl = playing.bossFill;
    this.bossTelegraphEl = playing.bossTelegraph;
    this.extractBarEl = playing.extractBar;
    this.extractTitleEl = playing.extractTitle;
    this.extractStatusEl = playing.extractStatus;
    this.extractFillEl = playing.extractFill;
    this.crosshairEl = playing.crosshair;
    this.sniperScopeEl = playing.sniperScope;
    this.sniperRangeEl = playing.sniperRange;
    this.hitmarkerEl = playing.hitmarker;
    this.hitArcEl = playing.hitArc;
    this.worldPingEl = playing.worldPing;
    this.worldPingDistEl = playing.worldPingDist;
    this.worldReviveSlots = playing.worldReviveSlots;
    this.downedOverlayEl = playing.downedOverlay;
    this.downedRingArcEl = playing.downedRingArc;
    this.downedTitleEl = playing.downedTitle;
    this.downedSecEl = playing.downedSec;
    this.downedPromptTextEl = playing.downedPromptText;
    this.downedPromptBadgeEl = playing.downedPromptBadge;
    this.grenadeHazardEl = playing.grenadeHazard;
    this.grenadeHazardDirEl = playing.grenadeHazardDir;
    this.grenadeHazardDistEl = playing.grenadeHazardDist;
    this.repairSkillCheckEl = playing.repairSkillCheck;
    this.repairSkillCheckZoneEl = playing.repairSkillCheckZone;
    this.repairSkillCheckNeedleEl = playing.repairSkillCheckNeedle;
    this.repairSkillCheckHintEl = playing.repairSkillCheckHint;
    this.promptPillEl = playing.promptPill;
    this.promptRingSvgEl = playing.promptRingSvg;
    this.promptHoldArcEl = playing.promptHoldArc;
    this.promptBadgeSlotEl = playing.promptBadgeSlot;
    this.promptLabelEl = playing.promptLabel;
    this.fortCycleStripEl = playing.fortCycleStrip;
    this.fortCycleBadgeSlotEl = playing.fortCycleBadgeSlot;
    this.fortCycleCostEl = playing.fortCycleCost;
    this.squadVitalsEl = playing.squadVitals;
    this.squadRows = playing.squadRows;
    this.heartsRowEl = playing.heartsRow;
    this.heartIconEls = playing.heartIcons;
    this.medkitSlotEl = playing.medkitSlot;
    this.medkitKeySlotEl = playing.medkitKeySlot;
    this.medkitValEl = playing.medkitVal;
    this.sludgeSeedBadgeEl = playing.sludgeSeedBadge;
    this.snaredChipEl = playing.snaredChip;
    this.crouchChipEl = playing.crouchChip;
    this.fuelCanChipEl = playing.fuelCanChip;
    this.vitalsEmblemEl = playing.vitalsEmblem;
    this.classTagEl = playing.classTag;
    this.classPatchEl = playing.classPatch;
    this.hpReadoutEl = playing.hpReadout;
    this.hpFillEl = playing.hpFill;
    this.sludgeRowEl = playing.sludgeRow;
    this.sludgeValEl = playing.sludgeVal;
    this.sludgeFillEl = playing.sludgeFill;
    this.onFootRowEl = playing.onFootRow;
    this.skillPillEl = playing.skillPill;
    this.skillEmblemEl = playing.skillEmblem;
    this.skillIconSlotEl = playing.skillIconSlot;
    this.skillNameEl = playing.skillName;
    this.skillStatusEl = playing.skillStatus;
    this.vehicleRecoverBadgeEl = playing.vehicleRecoverBadge;
    this.vehBottomCenterEl = playing.vehBottomCenter;
    this.mudBadgeEl = playing.mudBadge;
    this.vehControlStripEl = playing.vehControlStrip;
    this.onFootWeaponsEl = playing.onFootWeapons;
    this.weaponNameEl = playing.weaponName;
    this.weaponRarityPipsEl = playing.weaponRarityPips;
    this.ammoMagEl = playing.ammoMag;
    this.ammoResEl = playing.ammoRes;
    this.reloadWrapEl = playing.reloadWrap;
    this.reloadFillEl = playing.reloadFill;
    this.weaponSlotViews = playing.weaponSlotViews;
    this.grenadePillEl = playing.grenadePill;
    this.compassTapeEl = playing.compassTape;
    this.grenadeIconSlotEl = playing.grenadeIconSlot;
    this.grenadeCountEl = playing.grenadeCount;
    this.grenadeIconEl = playing.grenadeSvg;
    this.meleeHintEl = playing.meleeHint;
    this.meleeSvgSlotEl = playing.meleeSvgSlot;
    this.meleeStaminaEl = playing.meleeStamina;
    this.meleePipFillEls = playing.meleePipFills;
    this.vehicleHudEl = playing.vehicleHud;
    this.vehicleTitleEl = playing.vehicleTitle;
    this.vehicleCrewEl = playing.vehicleCrew;
    this.vehicleClingerEl = playing.vehicleClinger;
    this.vehicleSpeedEl = playing.vehicleSpeed;
    this.turretPanelEl = playing.turretPanel;
    this.turretGaugeItemEl = playing.turretGaugeItem;
    this.winchPillEl = playing.winchPill;
    this.winchIconSlotEl = playing.winchIconSlot;
    this.winchLabelEl = playing.winchLabel;
    this.empPillEl = playing.empPill;
    this.empIconSlotEl = playing.empIconSlot;
    this.empLabelEl = playing.empLabel;
    this.vehicleArmorValEl = playing.vehicleArmorVal;
    this.vehicleArmorRingEl = playing.vehicleArmorRing;
    this.vehicleFuelValEl = playing.vehicleFuelVal;
    this.vehicleFuelRingEl = playing.vehicleFuelRing;

    // Build Loading Overlay
    const loading = this.buildLoadingOverlay(doc);
    root.appendChild(loading.overlay);
    this.loadingOverlayEl = loading.overlay;
    this.loadingStageEl = loading.stage;
    this.loadingPctEl = loading.pct;
    this.loadingBarEl = loading.bar;
    this.loadingDetailEl = loading.detail;
    this.loadingHintsEl = loading.hints;

    // Build Barracks // 4-Tab Outpost Camp Terminal Overlay
    const barracks = this.buildBarracksOverlay(doc);
    root.appendChild(barracks.overlay);
    this.barracksOverlayEl = barracks.overlay;
    this.barracksBestTopEl = barracks.bestTop;
    this.barracksBestSubEl = barracks.bestSub;
    this.barracksSludgiteEl = barracks.sludgiteEl;
    this.barracksClassLvlEl = barracks.classLvlEl;
    this.barracksTabLbEl = barracks.tabLbEl;
    this.barracksTabRbEl = barracks.tabRbEl;
    this.barracksOpSectionEl = barracks.opSection;
    this.barracksClassSectionEl = barracks.classSection;
    this.barracksJukeboxGroupEl = barracks.jukeboxGroup;
    this.barracksDeployBtnEl = barracks.deployBtn;
    this.barracksSkillTreeNodes = barracks.skillTreeNodes;
    this.barracksMasteryBadgeEl = barracks.masteryBadgeEl;
    this.barracksPersPreviewEl = barracks.persPreview;
    this.barracksPersPortraitEl = barracks.persPortrait;
    this.barracksPersPatchEl = barracks.persPatch;
    this.barracksMasteryLvlEl = barracks.masteryLvlEl;
    this.barracksClassHero = barracks.classHero;
    this.barracksLoadoutPreview = barracks.loadoutPreview;
    this.barracksArmoryPreview = barracks.armoryPreview;
    this.barracksPersNameEl = barracks.persName;
    this.barracksPersMetaEl = barracks.persMeta;
    this.barracksHintsEl = barracks.hints;

    // Build Armory // Class Locker Overlay
    const locker = this.buildLockerOverlay(doc);
    root.appendChild(locker.overlay);
    this.lockerOverlayEl = locker.overlay;
    this.lockerHintsEl = locker.hints;

    // Build Pause Overlay
    const pause = this.buildPauseOverlay(doc);
    root.appendChild(pause.overlay);
    this.pauseOverlayEl = pause.overlay;
    this.pauseTitleEl = pause.title;
    this.pauseSubEl = pause.sub;
    this.pauseCtrlListEl = pause.ctrlList;
    this.pauseTipListEl = pause.tipList;
    this.pauseAudioValEl = pause.audioVal;
    this.pauseSensValEl = pause.sensVal;
    this.pauseInvertValEl = pause.invertVal;
    this.pauseSfxVolValEl = pause.sfxVolVal;
    this.pauseMusicVolValEl = pause.musicVolVal;
    this.pauseVoiceVolValEl = pause.voiceVolVal;
    this.pauseSubtitlesValEl = pause.subtitlesVal;
    this.pauseHintsEl = pause.hints;

    // Build Victory / Defeat Overlay
    const gameOver = this.buildGameOverOverlay(doc);
    root.appendChild(gameOver.overlay);
    this.gameOverOverlayEl = gameOver.overlay;
    this.gameOverCardEl = gameOver.card;
    this.gameOverTitleEl = gameOver.title;
    this.gameOverSubEl = gameOver.sub;
    this.gameOverRankDiamondEl = gameOver.rankDiamond;
    this.gameOverRankEl = gameOver.rank;
    this.gameOverScoreEl = gameOver.score;
    this.gameOverBestEl = gameOver.best;
    this.gameOverNewBestEl = gameOver.newBest;
    this.gameOverEarnedXpEl = gameOver.earnedXp;
    this.gameOverEarnedSludgiteEl = gameOver.earnedSludgite;
    this.gameOverDebriefGridEl = gameOver.debriefGrid;
    this.gameOverDebriefRows = gameOver.debriefRows;
    this.gameOverKillsEl = gameOver.kills;
    this.gameOverCritsEl = gameOver.crits;
    this.gameOverRoadkillsEl = gameOver.roadkills;
    this.gameOverMeleeEl = gameOver.melee;
    this.gameOverTimeEl = gameOver.time;
    this.gameOverDamageEl = gameOver.damage;
    this.gameOverHintsEl = gameOver.hints;
  }

  private bindClick(el: HTMLElement, handler: () => void): void {
    let armed = false;
    let suppressNextClick = false;

    const onPointerDown = (event: Event): void => {
      if (!isPrimaryPointerButton(event)) {
        armed = false;
        return;
      }
      armed = true;
      suppressNextClick = false;
      event.stopPropagation();
    };

    const onPointerCancel = (): void => {
      armed = false;
    };

    const onPointerUp = (event: Event): void => {
      if (!armed || !isPrimaryPointerButton(event)) {
        armed = false;
        return;
      }
      armed = false;
      suppressNextClick = true;
      event.stopPropagation();
      handler();
    };

    const onClick = (event: Event): void => {
      if (suppressNextClick) {
        suppressNextClick = false;
        event.stopPropagation();
        return;
      }
      if (!isPrimaryPointerButton(event)) {
        return;
      }
      // Reject stray mouse clicks (detail > 0) that did not complete matched pointerdown->pointerup
      if ("detail" in event && typeof event.detail === "number" && event.detail > 0) {
        return;
      }
      event.stopPropagation();
      handler();
    };

    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("pointerleave", onPointerCancel);
    el.addEventListener("pointercancel", onPointerCancel);
    el.addEventListener("pointerup", onPointerUp);
    el.addEventListener("click", onClick);

    this.cleanups.push(() => {
      armed = false;
      suppressNextClick = false;
      if (typeof el.removeEventListener === "function") {
        el.removeEventListener("pointerdown", onPointerDown);
        el.removeEventListener("pointerleave", onPointerCancel);
        el.removeEventListener("pointercancel", onPointerCancel);
        el.removeEventListener("pointerup", onPointerUp);
        el.removeEventListener("click", onClick);
      }
    });
  }

  private buildPlayingHud(doc: Document) {
    const root = doc.createElement("div");
    root.className = "tc-playing-hud";
    root.dataset["hudRoot"] = "playing";

    // Top-Left: Box-Free Floating Objectives (Hub OR Mission) + Radio Comms
    const topLeft = doc.createElement("div");
    topLeft.className = "tc-top-left";

    // Outpost Hub Borderless Objective Lines
    const hubBanner = doc.createElement("div");
    hubBanner.className = "tc-hub-banner";
    hubBanner.dataset["hudField"] = "hub-banner";
    const hubTitle = doc.createElement("div");
    hubTitle.className = "tc-hub-title";
    hubTitle.textContent = "OUTPOST HUB • LEON'S RIDGE";

    const hubLine1 = doc.createElement("div");
    hubLine1.className = "tc-obj-line";
    const hubDiamond1 = doc.createElement("span");
    hubDiamond1.className = "tc-diamond-icon";
    hubDiamond1.appendChild(buildObjectiveDiamondSvg(doc, true, 14));
    const hubText1 = doc.createElement("span");
    hubText1.textContent = "VISIT BARRACKS TERMINAL TO DEPLOY";
    hubLine1.appendChild(hubDiamond1);
    hubLine1.appendChild(hubText1);

    const hubLine2 = doc.createElement("div");
    hubLine2.className = "tc-obj-line secondary";
    const hubDiamond2 = doc.createElement("span");
    hubDiamond2.className = "tc-diamond-icon";
    hubDiamond2.appendChild(buildObjectiveDiamondSvg(doc, false, 12));
    const hubText2 = doc.createElement("span");
    hubText2.textContent = "TEST WEAPONS AT FIRING RANGE / CLASS LOCKER";
    hubLine2.appendChild(hubDiamond2);
    hubLine2.appendChild(hubText2);

    hubBanner.appendChild(hubTitle);
    hubBanner.appendChild(hubLine1);
    hubBanner.appendChild(hubLine2);
    topLeft.appendChild(hubBanner);

    // Mission Floating Objectives
    const objCard = doc.createElement("div");
    objCard.className = "tc-objective-card";
    objCard.dataset["hudField"] = "objective";

    const stageTag = doc.createElement("span");
    stageTag.className = "tc-stage-tag";

    const objTitle = doc.createElement("div");
    objTitle.className = "tc-obj-title";

    const objDetailRow = doc.createElement("div");
    objDetailRow.className = "tc-obj-line";
    const objDiamond = doc.createElement("span");
    objDiamond.className = "tc-diamond-icon";
    objDiamond.appendChild(buildObjectiveDiamondSvg(doc, true, 14));
    const objDetail = doc.createElement("span");
    objDetail.className = "tc-obj-detail";
    objDetailRow.appendChild(objDiamond);
    objDetailRow.appendChild(objDetail);

    const gateProgress = doc.createElement("div");
    gateProgress.className = "tc-gate-progress";
    gateProgress.dataset["hudField"] = "gate-bar";
    const gateLabel = doc.createElement("div");
    gateLabel.className = "tc-gate-label";
    const gateTitle = doc.createElement("span");
    gateTitle.textContent = "WINCHING STEEL BLAST GATE";
    const gatePct = doc.createElement("span");
    gatePct.textContent = "0%";
    gateLabel.appendChild(gateTitle);
    gateLabel.appendChild(gatePct);
    const gateTrack = doc.createElement("div");
    gateTrack.className = "tc-bar-track";
    const gateFill = doc.createElement("div");
    gateFill.className = "tc-bar-fill gate";
    gateTrack.appendChild(gateFill);
    gateProgress.appendChild(gateLabel);
    gateProgress.appendChild(gateTrack);

    objCard.appendChild(stageTag);
    objCard.appendChild(objTitle);
    objCard.appendChild(objDetailRow);
    objCard.appendChild(gateProgress);
    topLeft.appendChild(objCard);

    // Tactical Radio Comms Strip with compact SVG speaker portrait
    const radioBanner = doc.createElement("div");
    radioBanner.className = "tc-radio-banner";
    radioBanner.dataset["hudField"] = "radio";
    const radioPortrait = doc.createElement("div");
    radioPortrait.className = "tc-radio-portrait";
    radioPortrait.dataset["hudField"] = "radio-portrait";
    const radioBody = doc.createElement("div");
    radioBody.className = "tc-radio-body";
    const radioHead = doc.createElement("div");
    radioHead.className = "tc-radio-head";
    const radioDot = doc.createElement("span");
    radioDot.className = "tc-radio-dot";
    const radioSpeaker = doc.createElement("span");
    radioSpeaker.className = "tc-radio-speaker";
    radioHead.appendChild(radioDot);
    radioHead.appendChild(radioSpeaker);
    const radioText = doc.createElement("div");
    radioText.className = "tc-radio-text";
    radioBody.appendChild(radioHead);
    radioBody.appendChild(radioText);
    radioBanner.appendChild(radioPortrait);
    radioBanner.appendChild(radioBody);
    topLeft.appendChild(radioBanner);
    root.appendChild(topLeft);

    // Top-Center: Razor-Thin Hairline Compass + Sleek Crimson Boss Bar + Telegraph + Extraction
    const topCenter = doc.createElement("div");
    topCenter.className = "tc-top-center";

    const compassStrip = doc.createElement("div");
    compassStrip.className = "tc-compass-strip";
    compassStrip.dataset["hudField"] = "compass";

    const compassPinRow = doc.createElement("div");
    compassPinRow.className = "tc-compass-pin-row";
    const compassPin = doc.createElement("div");
    compassPin.className = "tc-compass-pin";
    compassPin.dataset["hudField"] = "compass-pin";
    const compassChevLeft = doc.createElement("span");
    compassChevLeft.className = "tc-compass-chev";
    compassChevLeft.textContent = "‹";
    const compassArrow = doc.createElement("span");
    compassArrow.className = "tc-compass-arrow";
    compassArrow.appendChild(buildObjectiveDiamondSvg(doc, true, 13));
    const compassDist = doc.createElement("span");
    compassDist.className = "tc-compass-dist";
    compassDist.textContent = "0m AHEAD";
    const compassChevRight = doc.createElement("span");
    compassChevRight.className = "tc-compass-chev";
    compassChevRight.textContent = "›";
    compassPin.appendChild(compassChevLeft);
    compassPin.appendChild(compassArrow);
    compassPin.appendChild(compassDist);
    compassPin.appendChild(compassChevRight);
    compassPinRow.appendChild(compassPin);

    // Sliding Cyan Ping & White Skull Revive compass pins
    const compassPingPin = doc.createElement("div");
    compassPingPin.className = "tc-compass-aux-pin ping";
    compassPingPin.dataset["hudField"] = "compass-ping-pin";
    compassPingPin.appendChild(buildPingDiamondSvg(doc, 12));
    const compassPingDist = doc.createElement("span");
    compassPingDist.className = "tc-compass-aux-dist";
    compassPingDist.textContent = "0m";
    compassPingPin.appendChild(compassPingDist);
    compassPinRow.appendChild(compassPingPin);

    const compassRevivePin = doc.createElement("div");
    compassRevivePin.className = "tc-compass-aux-pin revive";
    compassRevivePin.dataset["hudField"] = "compass-revive-pin";
    compassRevivePin.appendChild(buildSkullDiamondSvg(doc, 14));
    const compassReviveDist = doc.createElement("span");
    compassReviveDist.className = "tc-compass-aux-dist";
    compassReviveDist.textContent = "0m";
    compassRevivePin.appendChild(compassReviveDist);
    compassPinRow.appendChild(compassRevivePin);

    // Pre-allocated sliding POI pins (Gas, Weapon, Medkit, Vehicle, Purple Drop)
    const compassPoiSlots: CompassPoiSlot[] = [];
    for (let i = 0; i < MAX_COMPASS_POI_PINS; i += 1) {
      const poiEl = doc.createElement("div");
      poiEl.className = "tc-compass-poi-pin";
      poiEl.dataset["hudField"] = "compass-poi";
      poiEl.dataset["poiSlot"] = String(i);
      compassPinRow.appendChild(poiEl);
      compassPoiSlots.push({
        el: poiEl,
        lastVisible: null,
        lastKind: null,
        lastBearing: Number.NaN,
      });
    }

    const compassRail = doc.createElement("div");
    compassRail.className = "tc-compass-rail";
    const compassCenterNotch = doc.createElement("span");
    compassCenterNotch.className = "tc-compass-center-notch";
    compassRail.appendChild(compassCenterNotch);

    const compassTicks = doc.createElement("div");
    compassTicks.className = "tc-compass-ticks";
    const compassTape = doc.createElement("div");
    compassTape.className = "tc-compass-tape";
    compassTape.dataset["hudField"] = "compass-tape";
    for (let deg = COMPASS_TAPE_FIRST_DEG; deg <= COMPASS_TAPE_LAST_DEG; deg += 30) {
      const heading = (deg + 360) % 360;
      const cardinal = COMPASS_CARDINALS[heading];
      const t = doc.createElement("span");
      t.className = cardinal ? "tc-compass-tick cardinal" : "tc-compass-tick";
      t.textContent = cardinal ?? String(heading).padStart(3, "0");
      t.style.left = `${(deg * COMPASS_PX_PER_DEG).toFixed(1)}px`;
      compassTape.appendChild(t);
    }
    compassTicks.appendChild(compassTape);

    compassStrip.appendChild(compassPinRow);
    compassStrip.appendChild(compassRail);
    compassStrip.appendChild(compassTicks);
    topCenter.appendChild(compassStrip);

    // Circular Sludge God Eye Threat Dial (OP 03 Neon Motel Cataclysm)
    const sludgeEyeDial = doc.createElement("div");
    sludgeEyeDial.className = "tc-sludge-eye-dial";
    sludgeEyeDial.dataset["hudField"] = "sludge-eye-dial";
    const sludgeEyeRing = doc.createElement("div");
    sludgeEyeRing.className = "tc-sludge-eye-ring";
    const eyeSvg = buildSludgeEyeSvg(doc);
    sludgeEyeRing.appendChild(eyeSvg.svg);
    const sludgeEyeMeta = doc.createElement("div");
    sludgeEyeMeta.className = "tc-sludge-eye-meta";
    const sludgeEyeLabel = doc.createElement("span");
    sludgeEyeLabel.className = "tc-sludge-eye-label";
    sludgeEyeLabel.dataset["hudField"] = "sludge-eye-label";
    sludgeEyeLabel.textContent = "SLUDGE EYE • DORMANT";
    const sludgeEyePipsWrap = doc.createElement("div");
    sludgeEyePipsWrap.className = "tc-sludge-eye-pips";
    const sludgeEyePips: HTMLSpanElement[] = [];
    for (let i = 0; i < 4; i += 1) {
      const pip = doc.createElement("span");
      pip.className = "tc-sludge-eye-pip";
      sludgeEyePipsWrap.appendChild(pip);
      sludgeEyePips.push(pip);
    }
    sludgeEyeMeta.appendChild(sludgeEyeLabel);
    sludgeEyeMeta.appendChild(sludgeEyePipsWrap);
    sludgeEyeDial.appendChild(sludgeEyeRing);
    sludgeEyeDial.appendChild(sludgeEyeMeta);
    topCenter.appendChild(sludgeEyeDial);

    // Church Siege 3-Wave Counter Badge (OP 02 Church of the Damned)
    const churchWaveBadge = doc.createElement("div");
    churchWaveBadge.className = "tc-church-wave-badge";
    churchWaveBadge.dataset["hudField"] = "church-wave";
    topCenter.appendChild(churchWaveBadge);

    // Centered Box-Free 1px Gold Hairline Phase / Objective Transition Banner
    const phaseBanner = doc.createElement("div");
    phaseBanner.className = "tc-phase-banner";
    phaseBanner.dataset["hudField"] = "phase-banner";
    const phaseTopLine = doc.createElement("div");
    phaseTopLine.className = "tc-phase-hairline";
    const phaseTitle = doc.createElement("div");
    phaseTitle.className = "tc-phase-title";
    const phaseSub = doc.createElement("div");
    phaseSub.className = "tc-phase-sub";
    const phaseBotLine = doc.createElement("div");
    phaseBotLine.className = "tc-phase-hairline";
    phaseBanner.appendChild(phaseTopLine);
    phaseBanner.appendChild(phaseTitle);
    phaseBanner.appendChild(phaseSub);
    phaseBanner.appendChild(phaseBotLine);
    topCenter.appendChild(phaseBanner);

    // Compact Crimson Slob Boss Health Bar
    const bossBar = doc.createElement("div");
    bossBar.className = "tc-boss-bar";
    bossBar.dataset["hudField"] = "boss-bar";
    const bossHead = doc.createElement("div");
    bossHead.className = "tc-boss-head";
    const bossName = doc.createElement("span");
    bossName.className = "tc-boss-name";
    bossName.textContent = "THE SLOB ABOMINATION";
    const bossHp = doc.createElement("span");
    bossHp.className = "tc-boss-hp";
    bossHead.appendChild(bossName);
    bossHead.appendChild(bossHp);
    const bossTrack = doc.createElement("div");
    bossTrack.className = "tc-boss-track";
    const bossFill = doc.createElement("div");
    bossFill.className = "tc-boss-fill";
    bossTrack.appendChild(bossFill);
    const bossHint = doc.createElement("div");
    bossHint.className = "tc-boss-hint";
    bossHint.textContent = "WEAK SPOT: RED SHOULDER PUSTULES";
    bossBar.appendChild(bossHead);
    bossBar.appendChild(bossTrack);
    bossBar.appendChild(bossHint);
    topCenter.appendChild(bossBar);

    // Slob Boss Attack Telegraph Warning Banner
    const bossTelegraph = doc.createElement("div");
    bossTelegraph.className = "tc-boss-telegraph";
    bossTelegraph.dataset["hudField"] = "boss-telegraph";
    bossTelegraph.dataset["telegraphKind"] = "none";
    topCenter.appendChild(bossTelegraph);

    // Extraction Holdout Bar
    const extractBar = doc.createElement("div");
    extractBar.className = "tc-extract-bar";
    extractBar.dataset["hudField"] = "extraction-bar";
    const extractHead = doc.createElement("div");
    extractHead.className = "tc-extract-head";
    const extractTitle = doc.createElement("span");
    extractTitle.className = "tc-extract-title";
    const extractStatus = doc.createElement("span");
    extractStatus.className = "tc-extract-status";
    extractHead.appendChild(extractTitle);
    extractHead.appendChild(extractStatus);
    const extractTrack = doc.createElement("div");
    extractTrack.className = "tc-bar-track";
    const extractFill = doc.createElement("div");
    extractFill.className = "tc-extract-fill";
    extractTrack.appendChild(extractFill);
    extractBar.appendChild(extractHead);
    extractBar.appendChild(extractTrack);
    topCenter.appendChild(extractBar);

    root.appendChild(topCenter);

    // Top-Right: Compact Borderless Telemetry (Mission) & Operation/Range Readout (Hub)
    const topRight = doc.createElement("div");
    topRight.className = "tc-top-right";

    const scoreStrip = doc.createElement("div");
    scoreStrip.className = "tc-score-strip";
    scoreStrip.dataset["hudField"] = "score-strip";

    const makeMiniStat = (label: string, valClass = ""): HTMLSpanElement => {
      const box = doc.createElement("div");
      box.className = "tc-stat-mini";
      const lbl = doc.createElement("span");
      lbl.className = "tc-stat-mini-lbl";
      lbl.textContent = label;
      const val = doc.createElement("span");
      val.className = valClass ? `tc-stat-mini-val ${valClass}` : "tc-stat-mini-val";
      val.textContent = "0";
      box.appendChild(lbl);
      box.appendChild(val);
      scoreStrip.appendChild(box);
      return val;
    };

    const scoreVal = makeMiniStat("SCORE", "score");
    const killsVal = makeMiniStat("KILLS");
    const hordeVal = makeMiniStat("HORDE", "horde");
    const timeVal = makeMiniStat("TIME");
    timeVal.textContent = "00:00";
    topRight.appendChild(scoreStrip);

    const hubStatusWrap = doc.createElement("div");
    hubStatusWrap.className = "tc-hub-status-wrap";
    const hubOpChip = doc.createElement("span");
    hubOpChip.className = "tc-hub-op-chip";
    hubOpChip.dataset["hudField"] = "hub-op-chip";

    const rangeBadge = doc.createElement("div");
    rangeBadge.className = "tc-range-badge";
    rangeBadge.dataset["hudField"] = "range-badge";
    const rangeTag = doc.createElement("span");
    rangeTag.className = "tc-range-tag";
    rangeTag.textContent = "FIRING RANGE";
    const rangeStats = doc.createElement("span");
    rangeStats.className = "tc-range-stats";
    rangeStats.dataset["hudField"] = "range-stats";
    rangeStats.textContent = "HITS: 0 • HEADSHOTS: 0";
    rangeBadge.appendChild(rangeTag);
    rangeBadge.appendChild(rangeStats);

    hubStatusWrap.appendChild(hubOpChip);
    hubStatusWrap.appendChild(rangeBadge);
    topRight.appendChild(hubStatusWrap);

    // Compact Borderless Tactical Killfeed (3 pre-allocated persistent rows, zero DOM churn)
    const killFeedWrap = doc.createElement("div");
    killFeedWrap.className = "tc-killfeed";
    killFeedWrap.dataset["hudField"] = "killfeed";
    const killFeedRows: KillFeedRowSlot[] = [];
    for (let i = 0; i < MAX_KILLFEED_ROWS; i += 1) {
      const rowEl = doc.createElement("div");
      rowEl.className = "tc-killfeed-row";
      rowEl.dataset["killfeedRow"] = String(i);

      const badgeEl = doc.createElement("span");
      badgeEl.className = "tc-kf-badge";
      badgeEl.dataset["kfBadge"] = "headshot";
      badgeEl.appendChild(buildHeadshotBadgeSvg(doc));

      const labelEl = doc.createElement("span");
      labelEl.className = "tc-kf-label";
      labelEl.dataset["kfLabel"] = "true";

      const pointsEl = doc.createElement("span");
      pointsEl.className = "tc-kf-points";
      pointsEl.dataset["kfPoints"] = "true";

      rowEl.appendChild(badgeEl);
      rowEl.appendChild(labelEl);
      rowEl.appendChild(pointsEl);
      killFeedWrap.appendChild(rowEl);
      killFeedRows.push({
        rowEl,
        labelEl,
        pointsEl,
        lastVisible: null,
        lastId: -1,
        lastLabel: "",
        lastPoints: Number.NaN,
        lastHeadshot: null,
        lastOpacityBucket: -1,
      });
    }
    topRight.appendChild(killFeedWrap);
    root.appendChild(topRight);

    // Center Crosshair (adaptive rifle / 4-corner shotgun / flame ring / melee flash), Hitmarker & Hit-Arc
    const crosshair = doc.createElement("div");
    crosshair.className = "tc-crosshair";
    crosshair.dataset["hudField"] = "crosshair";
    crosshair.dataset["reticle"] = "rifle";
    for (const cls of [
      "tc-ch-arm tc-ch-top",
      "tc-ch-arm tc-ch-bottom",
      "tc-ch-arm tc-ch-left",
      "tc-ch-arm tc-ch-right",
      "tc-ch-bracket tl",
      "tc-ch-bracket tr",
      "tc-ch-bracket bl",
      "tc-ch-bracket br",
      "tc-ch-flame-ring",
      "tc-ch-dot",
    ]) {
      const part = doc.createElement("span");
      part.className = cls;
      crosshair.appendChild(part);
    }
    const meleeFlash = doc.createElement("span");
    meleeFlash.className = "tc-ch-melee-flash";
    meleeFlash.textContent = "< × >";
    crosshair.appendChild(meleeFlash);
    root.appendChild(crosshair);

    // MK110 Sniper Layered Metallic Optical Scope Tube + Recessed Amber/Cyan Rangefinder
    const sniperScope = doc.createElement("div");
    sniperScope.className = "tc-sniper-scope";
    sniperScope.dataset["hudField"] = "sniper-scope";
    sniperScope.appendChild(buildSniperScopeSvg(doc));
    const sniperRangeHousing = doc.createElement("div");
    sniperRangeHousing.className = "tc-sniper-range-housing";
    sniperRangeHousing.dataset["hudField"] = "sniper-range-housing";
    const sniperRangeTag = doc.createElement("span");
    sniperRangeTag.className = "tc-sniper-range-tag";
    sniperRangeTag.textContent = "LRF";
    sniperRangeHousing.appendChild(sniperRangeTag);
    const sniperRangeSepA = doc.createElement("span");
    sniperRangeSepA.className = "tc-sniper-range-sep";
    sniperRangeHousing.appendChild(sniperRangeSepA);
    const sniperRange = doc.createElement("span");
    sniperRange.className = "tc-sniper-range";
    sniperRange.dataset["hudField"] = "sniper-range";
    sniperRange.textContent = "0m";
    sniperRangeHousing.appendChild(sniperRange);
    const sniperRangeSepB = doc.createElement("span");
    sniperRangeSepB.className = "tc-sniper-range-sep";
    sniperRangeHousing.appendChild(sniperRangeSepB);
    const sniperMagTag = doc.createElement("span");
    sniperMagTag.className = "tc-sniper-range-tag";
    sniperMagTag.textContent = "10×";
    sniperRangeHousing.appendChild(sniperMagTag);
    sniperScope.appendChild(sniperRangeHousing);
    root.appendChild(sniperScope);

    const hitmarker = doc.createElement("div");
    hitmarker.className = "tc-hitmarker";
    hitmarker.dataset["hudField"] = "hitmarker";
    hitmarker.appendChild(buildHitmarkerSvg(doc));
    const critTag = doc.createElement("span");
    critTag.className = "tc-hitmarker-crit-tag";
    critTag.textContent = "CRIT!";
    hitmarker.appendChild(critTag);
    root.appendChild(hitmarker);

    // Curved red directional damage hit-arc around center crosshair
    const hitArc = doc.createElement("div");
    hitArc.className = "tc-hit-arc";
    hitArc.dataset["hudField"] = "hit-arc";
    hitArc.appendChild(buildHitArcSvg(doc));
    root.appendChild(hitArc);

    // Projected World-Space Vertical Cyan Ping Marker (21m ▼)
    const worldPing = doc.createElement("div");
    worldPing.className = "tc-world-ping";
    worldPing.dataset["hudField"] = "world-ping";
    const worldPingDist = doc.createElement("span");
    worldPingDist.className = "tc-world-ping-dist";
    worldPingDist.textContent = "0m ▼";
    worldPing.appendChild(worldPingDist);
    worldPing.appendChild(buildPingDiamondSvg(doc, 16));
    const worldPingNeedle = doc.createElement("span");
    worldPingNeedle.className = "tc-world-ping-needle";
    worldPing.appendChild(worldPingNeedle);
    root.appendChild(worldPing);

    // 3 Pre-Allocated World-Space White Skull Revive Diamonds (87m)
    const worldReviveSlots: WorldReviveSlot[] = [];
    for (let i = 0; i < MAX_SQUAD_ROWS; i += 1) {
      const el = doc.createElement("div");
      el.className = "tc-world-revive";
      el.dataset["hudField"] = "world-revive";
      el.dataset["reviveSlot"] = String(i);
      el.appendChild(buildSkullDiamondSvg(doc, 26));
      const distEl = doc.createElement("span");
      distEl.className = "tc-world-revive-dist";
      distEl.textContent = "0m";
      el.appendChild(distEl);
      root.appendChild(el);
      worldReviveSlots.push({
        el,
        distEl,
        lastVisible: null,
        lastX: Number.NaN,
        lastY: Number.NaN,
        lastDist: -1,
      });
    }

    // Player Downed Bleedout Countdown Overlay
    const downedOverlay = doc.createElement("div");
    downedOverlay.className = "tc-downed-overlay";
    downedOverlay.dataset["hudField"] = "downed-overlay";
    const downedRingWrap = doc.createElement("div");
    downedRingWrap.className = "tc-downed-ring-wrap";
    const downedRing = buildDownedCountdownRingSvg(doc);
    const downedSec = doc.createElement("span");
    downedSec.className = "tc-downed-sec";
    downedSec.textContent = `${String(PLAYER_DOWNED_BLEEDOUT_SEC)}s`;
    downedRingWrap.appendChild(downedRing.svg);
    downedRingWrap.appendChild(downedSec);
    const downedTitle = doc.createElement("div");
    downedTitle.className = "tc-downed-title";
    downedTitle.textContent = "DOWNED — BLEEDING OUT";
    const downedPrompt = doc.createElement("div");
    downedPrompt.className = "tc-downed-prompt";
    downedPrompt.dataset["hudField"] = "downed-prompt";
    const downedPromptText = doc.createElement("span");
    downedPromptText.dataset["hudField"] = "downed-prompt-text";
    const downedPromptBadge = doc.createElement("span");
    downedPromptBadge.dataset["hudField"] = "downed-prompt-badge";
    downedPrompt.appendChild(downedPromptText);
    downedPrompt.appendChild(downedPromptBadge);
    downedOverlay.appendChild(downedRingWrap);
    downedOverlay.appendChild(downedTitle);
    downedOverlay.appendChild(downedPrompt);
    root.appendChild(downedOverlay);

    const grenadeHazard = doc.createElement("div");
    grenadeHazard.className = "tc-grenade-hazard";
    grenadeHazard.dataset["hudField"] = "grenade-hazard";
    const grenadeDiamondStage = doc.createElement("div");
    grenadeDiamondStage.className = "tc-grenade-diamond-stage";
    const grenadeHazardDir = doc.createElement("span");
    grenadeHazardDir.className = "tc-grenade-hazard-dir";
    grenadeHazardDir.appendChild(buildGrenadeDirChevronSvg(doc));
    const grenadeDiamond = doc.createElement("span");
    grenadeDiamond.className = "tc-grenade-diamond";
    const grenadeIcon = doc.createElement("span");
    grenadeIcon.className = "tc-grenade-diamond-icon";
    grenadeIcon.appendChild(buildGrenadeSvg(doc));
    grenadeDiamondStage.appendChild(grenadeHazardDir);
    grenadeDiamondStage.appendChild(grenadeDiamond);
    grenadeDiamondStage.appendChild(grenadeIcon);
    const grenadeHazardDist = doc.createElement("span");
    grenadeHazardDist.className = "tc-grenade-hazard-dist";
    grenadeHazardDist.dataset["hudField"] = "grenade-hazard-dist";
    grenadeHazardDist.textContent = "0M";
    grenadeHazard.appendChild(grenadeDiamondStage);
    grenadeHazard.appendChild(grenadeHazardDist);
    root.appendChild(grenadeHazard);

    // Mechanic Repair Timing Skill-Check Bar
    const repairSkillCheck = doc.createElement("div");
    repairSkillCheck.className = "tc-repair-skillcheck";
    repairSkillCheck.dataset["hudField"] = "repair-skill-check";
    const repairSkillCheckHead = doc.createElement("div");
    repairSkillCheckHead.className = "tc-skillcheck-head";
    const repairSkillCheckHint = doc.createElement("span");
    repairSkillCheckHint.textContent = "REPAIR TIMING CHECK";
    repairSkillCheckHead.appendChild(repairSkillCheckHint);
    const repairSkillCheckTrack = doc.createElement("div");
    repairSkillCheckTrack.className = "tc-skillcheck-track";
    const repairSkillCheckZone = doc.createElement("div");
    repairSkillCheckZone.className = "tc-skillcheck-zone";
    repairSkillCheckZone.style.left = "35%";
    repairSkillCheckZone.style.width = "20%";
    const repairSkillCheckNeedle = doc.createElement("div");
    repairSkillCheckNeedle.className = "tc-skillcheck-needle";
    repairSkillCheckTrack.appendChild(repairSkillCheckZone);
    repairSkillCheckTrack.appendChild(repairSkillCheckNeedle);
    repairSkillCheck.appendChild(repairSkillCheckHead);
    repairSkillCheck.appendChild(repairSkillCheckTrack);
    root.appendChild(repairSkillCheck);

    const promptPill = doc.createElement("div");
    promptPill.className = "tc-prompt-pill";
    promptPill.dataset["hudField"] = "prompt";
    const promptRingWrap = doc.createElement("div");
    promptRingWrap.className = "tc-prompt-ring-wrap";
    const promptHoldRing = buildPromptHoldRingSvg(doc);
    const promptBadgeSlot = doc.createElement("span");
    promptBadgeSlot.className = "tc-prompt-badge-slot";
    promptRingWrap.appendChild(promptHoldRing.svg);
    promptRingWrap.appendChild(promptBadgeSlot);
    const promptLabel = doc.createElement("span");
    promptLabel.className = "tc-prompt-label";
    promptPill.appendChild(promptRingWrap);
    promptPill.appendChild(promptLabel);
    root.appendChild(promptPill);

    // Fortification Cycle Prompt Strip (shown when standing on an unbuilt defense pad)
    const fortCycleStrip = doc.createElement("div");
    fortCycleStrip.className = "tc-fort-cycle-strip";
    fortCycleStrip.dataset["hudField"] = "fort-cycle-strip";
    const fortCycleBadgeSlot = doc.createElement("span");
    fortCycleStrip.appendChild(fortCycleBadgeSlot);
    const fortCycleTitle = doc.createElement("span");
    fortCycleTitle.textContent = "CYCLE DEFENSE:";
    fortCycleStrip.appendChild(fortCycleTitle);
    for (const kind of FORTIFICATION_CYCLE_ORDER) {
      const chip = doc.createElement("span");
      chip.className = "tc-fort-chip";
      chip.dataset["fortKind"] = kind;
      chip.textContent = FORTIFICATION_SHORT_LABELS[kind];
      fortCycleStrip.appendChild(chip);
      this.fortCycleChipEls.set(kind, chip);
    }
    const fortCycleCost = doc.createElement("span");
    fortCycleCost.className = "tc-fort-cost";
    fortCycleCost.dataset["hudField"] = "fort-cycle-cost";
    fortCycleStrip.appendChild(fortCycleCost);
    root.appendChild(fortCycleStrip);

    // Bottom-Left: 3-Row Squad Vitals Strip + Compact Borderless Self Vitals + 4 Hearts + Medkit + Seed
    const vitalsCard = doc.createElement("div");
    vitalsCard.className = "tc-bottom-left";
    vitalsCard.dataset["hudField"] = "vitals";

    const squadVitals = doc.createElement("div");
    squadVitals.className = "tc-squad-vitals";
    squadVitals.dataset["hudField"] = "squad-vitals";
    const squadRows: SquadRowSlot[] = [];
    for (let i = 0; i < MAX_SQUAD_ROWS; i += 1) {
      const rowEl = doc.createElement("div");
      rowEl.className = "tc-sq-row";
      rowEl.dataset["squadRow"] = String(i);

      const avatarWrap = doc.createElement("div");
      avatarWrap.className = "tc-sq-avatar-wrap";
      const portraitEl = doc.createElement("span");
      portraitEl.className = "tc-sq-portrait";
      const miniEmblemEl = doc.createElement("span");
      miniEmblemEl.className = "tc-sq-mini-emblem";
      const downedSkull = doc.createElement("span");
      downedSkull.className = "tc-sq-downed-skull";
      downedSkull.appendChild(buildSkullDiamondSvg(doc, 26));
      avatarWrap.appendChild(portraitEl);
      avatarWrap.appendChild(miniEmblemEl);
      avatarWrap.appendChild(downedSkull);

      const mid = doc.createElement("div");
      mid.className = "tc-sq-mid";

      const nameRow = doc.createElement("div");
      nameRow.className = "tc-sq-name-row";
      const nameWrap = doc.createElement("span");
      nameWrap.className = "tc-sq-name";
      const nameDiamond = doc.createElement("span");
      nameDiamond.className = "tc-sq-name-diamond";
      nameDiamond.textContent = "◆";
      const nameTextEl = doc.createElement("span");
      nameWrap.appendChild(nameDiamond);
      nameWrap.appendChild(nameTextEl);
      const downedTagEl = doc.createElement("span");
      downedTagEl.className = "tc-sq-downed-tag";
      nameRow.appendChild(nameWrap);
      nameRow.appendChild(downedTagEl);

      const sqHpTrack = doc.createElement("div");
      sqHpTrack.className = "tc-sq-hp-track";
      const hpFillEl = doc.createElement("div");
      hpFillEl.className = "tc-sq-hp-fill";
      sqHpTrack.appendChild(hpFillEl);

      const ecgWrap = doc.createElement("div");
      ecgWrap.className = "tc-sq-ecg-wrap";
      ecgWrap.dataset["squadEcg"] = "true";
      ecgWrap.appendChild(buildEcgFlatlineSvg(doc));

      const microRow = doc.createElement("div");
      microRow.className = "tc-sq-micro-row";
      const partsItem = doc.createElement("span");
      partsItem.className = "tc-sq-micro-item parts";
      partsItem.appendChild(buildGearSvg(doc, 10));
      const partsValEl = doc.createElement("span");
      partsValEl.textContent = "0";
      partsItem.appendChild(partsValEl);
      const medItem = doc.createElement("span");
      medItem.className = "tc-sq-micro-item";
      medItem.appendChild(buildMedkitCrossSvg(doc, 10));
      const medkitsValEl = doc.createElement("span");
      medkitsValEl.textContent = "0";
      medItem.appendChild(medkitsValEl);
      microRow.appendChild(partsItem);
      microRow.appendChild(medItem);

      mid.appendChild(nameRow);
      mid.appendChild(sqHpTrack);
      mid.appendChild(ecgWrap);
      mid.appendChild(microRow);

      const skillDiamondEl = doc.createElement("span");
      skillDiamondEl.className = "tc-sq-skill-diamond";
      skillDiamondEl.dataset["squadSkillReady"] = "false";

      rowEl.appendChild(avatarWrap);
      rowEl.appendChild(mid);
      rowEl.appendChild(skillDiamondEl);
      squadVitals.appendChild(rowEl);

      squadRows.push({
        rowEl,
        portraitEl,
        miniEmblemEl,
        nameTextEl,
        downedTagEl,
        hpFillEl,
        partsValEl,
        medkitsValEl,
        skillDiamondEl,
        lastVisible: null,
        lastClassId: null,
        lastMercName: "",
        lastHpRatioStep: -1,
        lastHpTier: null,
        lastDowned: null,
        lastDownedLabel: "",
        lastSpareParts: -1,
        lastMedkits: -1,
        lastSkillReady: null,
      });
    }
    vitalsCard.appendChild(squadVitals);

    const vitalsMainRow = doc.createElement("div");
    vitalsMainRow.className = "tc-vitals-main-row";

    const vitalsEmblem = doc.createElement("div");
    vitalsEmblem.className = "tc-vitals-emblem";

    const vitalsBarsCol = doc.createElement("div");
    vitalsBarsCol.className = "tc-vitals-bars-col";

    const heartsRow = doc.createElement("div");
    heartsRow.className = "tc-hearts-row";
    heartsRow.dataset["hudField"] = "hearts";
    heartsRow.dataset["hearts"] = String(PLAYER_MAX_HEARTS);
    const heartIcons: HTMLSpanElement[] = [];
    for (let i = 0; i < PLAYER_MAX_HEARTS; i += 1) {
      const heart = doc.createElement("span");
      heart.className = "tc-heart-icon filled";
      heart.dataset["heartIndex"] = String(i);
      heart.appendChild(buildHeartSvg(doc));
      heartsRow.appendChild(heart);
      heartIcons.push(heart);
    }

    const classTag = doc.createElement("span");
    classTag.className = "tc-class-tag";
    const classPatch = doc.createElement("span");
    classPatch.className = "tc-class-patch";
    classPatch.dataset["hudField"] = "squad-patch";
    const classTagRow = doc.createElement("div");
    classTagRow.className = "tc-class-tag-row";
    classTagRow.appendChild(classPatch);
    classTagRow.appendChild(classTag);
    const hpTrack = doc.createElement("div");
    hpTrack.className = "tc-hp-track";
    const hpFill = doc.createElement("div");
    hpFill.className = "tc-hp-fill";
    hpTrack.appendChild(hpFill);
    vitalsBarsCol.appendChild(heartsRow);
    vitalsBarsCol.appendChild(classTagRow);
    vitalsBarsCol.appendChild(hpTrack);

    const hpReadout = doc.createElement("span");
    hpReadout.className = "tc-hp-readout";

    // On-Foot 45°-Rotated Diamond Class Skill Badge
    const onFootRow = doc.createElement("div");
    onFootRow.className = "tc-onfoot-row";
    onFootRow.dataset["hudField"] = "onfoot-vitals";

    const skillPill = doc.createElement("div");
    skillPill.className = "tc-skill-pill";
    skillPill.dataset["hudField"] = "skill-pill";
    const skillDiamondWrap = doc.createElement("div");
    skillDiamondWrap.className = "tc-skill-diamond-wrap";
    const skillDiamond = doc.createElement("span");
    skillDiamond.className = "tc-skill-diamond";
    const skillEmblem = doc.createElement("span");
    skillEmblem.className = "tc-skill-emblem";
    skillDiamondWrap.appendChild(skillDiamond);
    skillDiamondWrap.appendChild(skillEmblem);

    const skillMeta = doc.createElement("div");
    skillMeta.className = "tc-skill-meta";
    const skillTopLine = doc.createElement("div");
    skillTopLine.className = "tc-skill-top-line";
    const skillIconSlot = doc.createElement("span");
    const skillName = doc.createElement("span");
    skillName.className = "tc-skill-name";
    skillTopLine.appendChild(skillIconSlot);
    skillTopLine.appendChild(skillName);
    const skillStatus = doc.createElement("span");
    skillStatus.className = "tc-skill-status";
    skillMeta.appendChild(skillTopLine);
    skillMeta.appendChild(skillStatus);

    skillPill.appendChild(skillDiamondWrap);
    skillPill.appendChild(skillMeta);
    onFootRow.appendChild(skillPill);

    vitalsMainRow.appendChild(vitalsEmblem);
    vitalsMainRow.appendChild(vitalsBarsCol);
    vitalsMainRow.appendChild(hpReadout);
    vitalsMainRow.appendChild(onFootRow);

    // Bottom-Left Sub-Row: Inline Spare Parts Gear & Count
    const vitalsSubRow = doc.createElement("div");
    vitalsSubRow.className = "tc-vitals-sub-row";

    const sparePartsBadge = doc.createElement("div");
    sparePartsBadge.className = "tc-spare-parts-badge";
    sparePartsBadge.dataset["hudField"] = "spare-parts";
    const sparePartsIcon = doc.createElement("span");
    sparePartsIcon.className = "tc-spare-parts-icon";
    sparePartsIcon.appendChild(buildGearSvg(doc, 14));
    const sparePartsVal = doc.createElement("span");
    sparePartsVal.className = "tc-spare-parts-main";
    sparePartsVal.textContent = "SPARE PARTS: 0";
    sparePartsBadge.appendChild(sparePartsIcon);
    sparePartsBadge.appendChild(sparePartsVal);
    vitalsSubRow.appendChild(sparePartsBadge);

    const medkitSlot = doc.createElement("div");
    medkitSlot.className = "tc-medkit-slot";
    medkitSlot.dataset["hudField"] = "medkit-slot";
    const medkitKeySlot = doc.createElement("span");
    medkitSlot.appendChild(medkitKeySlot);
    medkitSlot.appendChild(buildMedkitCrossSvg(doc, 13));
    const medkitVal = doc.createElement("span");
    medkitVal.textContent = "MED ×1";
    medkitSlot.appendChild(medkitVal);
    vitalsSubRow.appendChild(medkitSlot);

    const sludgeSeedBadge = doc.createElement("div");
    sludgeSeedBadge.className = "tc-sludge-seed-badge";
    sludgeSeedBadge.dataset["hudField"] = "sludge-seed";
    sludgeSeedBadge.appendChild(buildSludgeSeedSvg(doc, 12));
    const seedLabel = doc.createElement("span");
    seedLabel.textContent = "SLUDGE SEED";
    sludgeSeedBadge.appendChild(seedLabel);
    vitalsSubRow.appendChild(sludgeSeedBadge);

    const statusTags = doc.createElement("div");
    statusTags.className = "tc-status-tags";
    const snaredChip = doc.createElement("span");
    snaredChip.className = "tc-status-chip snared";
    snaredChip.dataset["hudField"] = "snared-chip";
    snaredChip.textContent = "SNARED — MELEE!";
    const crouchChip = doc.createElement("span");
    crouchChip.className = "tc-status-chip";
    crouchChip.dataset["hudField"] = "crouch-chip";
    crouchChip.textContent = "CROUCH";
    const fuelCanChip = doc.createElement("span");
    fuelCanChip.className = "tc-status-chip fuel";
    fuelCanChip.dataset["hudField"] = "fuel-can-chip";
    fuelCanChip.textContent = "FUEL CAN";
    statusTags.appendChild(snaredChip);
    statusTags.appendChild(crouchChip);
    statusTags.appendChild(fuelCanChip);
    vitalsSubRow.appendChild(statusTags);

    const sludgeRow = doc.createElement("div");
    sludgeRow.className = "tc-sludge-row";
    sludgeRow.dataset["hudField"] = "sludge-meter";
    const sludgeHead = doc.createElement("div");
    sludgeHead.className = "tc-sludge-head";
    const sludgeTitle = doc.createElement("span");
    sludgeTitle.textContent = "SLUDGE";
    const sludgeVal = doc.createElement("span");
    sludgeHead.appendChild(sludgeTitle);
    sludgeHead.appendChild(sludgeVal);
    const sludgeTrack = doc.createElement("div");
    sludgeTrack.className = "tc-bar-track";
    const sludgeFill = doc.createElement("div");
    sludgeFill.className = "tc-sludge-fill";
    sludgeTrack.appendChild(sludgeFill);
    sludgeRow.appendChild(sludgeHead);
    sludgeRow.appendChild(sludgeTrack);

    const vehicleRecoverBadge = doc.createElement("div");
    vehicleRecoverBadge.className = "tc-vehicle-recover-badge";
    vehicleRecoverBadge.dataset["hudField"] = "vehicle-recover";

    vitalsCard.appendChild(vitalsMainRow);
    vitalsCard.appendChild(vitalsSubRow);
    vitalsCard.appendChild(sludgeRow);
    vitalsCard.appendChild(vehicleRecoverBadge);
    root.appendChild(vitalsCard);

    // Bottom-Center: Single-Line Maverick Control Strip & Mud Warning
    const vehBottomCenter = doc.createElement("div");
    vehBottomCenter.className = "tc-veh-bottom-center";
    vehBottomCenter.dataset["hudField"] = "vehicle-controls";

    const mudBadge = doc.createElement("span");
    mudBadge.className = "tc-mud-badge";
    mudBadge.dataset["hudField"] = "mud-badge";
    mudBadge.textContent = "MUD BOGGED!";

    const vehControlStrip = doc.createElement("div");
    vehControlStrip.className = "tc-veh-control-strip";

    vehBottomCenter.appendChild(mudBadge);
    vehBottomCenter.appendChild(vehControlStrip);
    root.appendChild(vehBottomCenter);

    // Bottom-Right: Box-Free Weapon Stack (On-Foot) OR Authentic Maverick Cluster (In-Vehicle)
    const weaponsCard = doc.createElement("div");
    weaponsCard.className = "tc-bottom-right";
    weaponsCard.dataset["hudField"] = "weapons";

    const onFootWeapons = doc.createElement("div");
    onFootWeapons.className = "tc-onfoot-weapons";
    onFootWeapons.dataset["hudField"] = "onfoot-weapons";

    const weaponSlots = doc.createElement("div");
    weaponSlots.className = "tc-weapon-slots";
    const weaponSlotViews: WeaponSlotView[] = [];
    for (let i = 0; i < WEAPON_ORDER.length; i += 1) {
      const weaponId = WEAPON_ORDER[i];
      if (!weaponId) continue;
      const spec = WEAPON_SPECS[weaponId];
      const slotEl = doc.createElement("div");
      slotEl.className = "tc-wslot";
      slotEl.dataset["weaponSlot"] = weaponId;

      const slotName = doc.createElement("span");
      slotName.textContent = spec.shortName;
      const slotSvg = doc.createElement("span");
      slotSvg.className = "tc-wslot-svg";
      slotSvg.appendChild(buildWeaponSilhouetteSvg(doc, weaponId));
      const slotKey = doc.createElement("span");
      slotKey.className = "tc-wslot-key";
      slotKey.textContent = String(i + 1);

      slotEl.appendChild(slotName);
      slotEl.appendChild(slotSvg);
      slotEl.appendChild(slotKey);
      weaponSlots.appendChild(slotEl);
      weaponSlotViews.push({
        slotEl,
        nameEl: slotName,
        svgWrapEl: slotSvg,
        weaponId,
        lastTier: 0,
        lastActive: null,
      });
    }

    const weaponMetaRow = doc.createElement("div");
    weaponMetaRow.className = "tc-weapon-meta-row";
    const weaponNameCol = doc.createElement("div");
    weaponNameCol.style.display = "flex";
    weaponNameCol.style.flexDirection = "column";
    weaponNameCol.style.alignItems = "flex-end";
    weaponNameCol.style.gap = "2px";
    const weaponName = doc.createElement("span");
    weaponName.className = "tc-weapon-name";
    const weaponRarityPips = doc.createElement("div");
    weaponRarityPips.className = "tc-weapon-rarity-pips";
    weaponRarityPips.dataset["hudField"] = "weapon-rarity-pips";
    weaponNameCol.appendChild(weaponName);
    weaponNameCol.appendChild(weaponRarityPips);

    const ammoCounter = doc.createElement("div");
    ammoCounter.className = "tc-ammo-counter";
    const ammoMag = doc.createElement("span");
    ammoMag.className = "tc-ammo-mag";
    const ammoSep = doc.createElement("span");
    ammoSep.className = "tc-ammo-sep";
    const ammoRes = doc.createElement("span");
    ammoRes.className = "tc-ammo-res";
    ammoCounter.appendChild(ammoMag);
    ammoCounter.appendChild(ammoSep);
    ammoCounter.appendChild(ammoRes);

    weaponMetaRow.appendChild(weaponNameCol);
    weaponMetaRow.appendChild(ammoCounter);

    const reloadWrap = doc.createElement("div");
    reloadWrap.className = "tc-reload-wrap";
    reloadWrap.dataset["hudField"] = "reload-bar";
    const reloadLabel = doc.createElement("div");
    reloadLabel.className = "tc-reload-label";
    reloadLabel.textContent = "RELOADING...";
    const reloadTrack = doc.createElement("div");
    reloadTrack.className = "tc-bar-track";
    const reloadFill = doc.createElement("div");
    reloadFill.className = "tc-bar-fill reload";
    reloadTrack.appendChild(reloadFill);
    reloadWrap.appendChild(reloadLabel);
    reloadWrap.appendChild(reloadTrack);

    const weaponsSubRow = doc.createElement("div");
    weaponsSubRow.className = "tc-weapons-sub-row";

    const grenadePill = doc.createElement("div");
    grenadePill.className = "tc-grenade-pill";
    grenadePill.dataset["hudField"] = "grenades";
    const grenadeIconSlot = doc.createElement("span");
    const grenadeSvg = doc.createElement("span");
    grenadeSvg.appendChild(buildGrenadeSvg(doc));
    const grenadeCount = doc.createElement("span");
    grenadePill.appendChild(grenadeIconSlot);
    grenadePill.appendChild(grenadeSvg);
    grenadePill.appendChild(grenadeCount);

    const meleeHint = doc.createElement("div");
    meleeHint.className = "tc-melee-hint";

    const meleeSvgSlot = doc.createElement("span");
    meleeSvgSlot.dataset["hudField"] = "melee-svg-slot";
    meleeSvgSlot.appendChild(buildMeleeSvg(doc, "wonderboy-bat"));

    const meleeStamina = doc.createElement("span");
    meleeStamina.className = "tc-melee-stamina";
    meleeStamina.dataset["hudField"] = "melee-stamina";
    const meleePipFills: HTMLSpanElement[] = [];
    for (let i = 0; i < 3; i += 1) {
      const pip = doc.createElement("span");
      pip.className = "tc-melee-pip";
      const fill = doc.createElement("span");
      fill.className = "tc-melee-pip-fill";
      pip.appendChild(fill);
      meleeStamina.appendChild(pip);
      meleePipFills.push(fill);
    }

    weaponsSubRow.appendChild(grenadePill);
    weaponsSubRow.appendChild(meleeHint);

    onFootWeapons.appendChild(weaponSlots);
    onFootWeapons.appendChild(weaponMetaRow);
    onFootWeapons.appendChild(reloadWrap);
    onFootWeapons.appendChild(weaponsSubRow);

    // Authentic Maverick 4x4 Bottom-Right Cluster: Winch + 45° EMP Diamond + 3 Circular SVG Gauges
    const vehicleHud = doc.createElement("div");
    vehicleHud.className = "tc-vehicle-hud";
    vehicleHud.dataset["hudField"] = "vehicle-hud";

    const vehHeader = doc.createElement("div");
    vehHeader.className = "tc-veh-header";
    const vehicleTitle = doc.createElement("span");
    vehicleTitle.className = "tc-veh-title";
    vehicleTitle.dataset["hudField"] = "vehicle-title";
    vehicleTitle.textContent = "MAVERICK 4x4";
    const vehicleSpeed = doc.createElement("span");
    vehicleSpeed.className = "tc-veh-speed";
    vehicleSpeed.dataset["hudField"] = "vehicle-speed";
    vehHeader.appendChild(vehicleTitle);
    vehHeader.appendChild(vehicleSpeed);

    const vehCrewRow = doc.createElement("div");
    vehCrewRow.className = "tc-veh-crew-row";
    const vehicleCrew = doc.createElement("span");
    vehicleCrew.className = "tc-veh-crew-tag";
    vehicleCrew.dataset["hudField"] = "vehicle-crew";
    vehicleCrew.textContent = "DRIVER • 3 CREW • 3P";
    const vehicleClinger = doc.createElement("span");
    vehicleClinger.className = "tc-veh-clinger-badge";
    vehicleClinger.dataset["hudField"] = "vehicle-clingers";
    vehCrewRow.appendChild(vehicleClinger);
    vehCrewRow.appendChild(vehicleCrew);

    const turretPanel = doc.createElement("div");
    turretPanel.className = "tc-turret-panel";
    turretPanel.dataset["hudField"] = "turret-panel";

    // Left: Winch Grapple Module
    const winchPill = doc.createElement("div");
    winchPill.className = "tc-veh-winch-col";
    winchPill.dataset["hudField"] = "winch-pill";
    const winchCircle = doc.createElement("div");
    winchCircle.className = "tc-veh-winch-circle";
    winchCircle.appendChild(buildWinchHookSvg(doc));
    const winchSub = doc.createElement("div");
    winchSub.className = "tc-veh-sub-pill";
    const winchIconSlot = doc.createElement("span");
    const winchLabel = doc.createElement("span");
    winchSub.appendChild(winchIconSlot);
    winchSub.appendChild(winchLabel);
    winchPill.appendChild(winchCircle);
    winchPill.appendChild(winchSub);

    // Center: Prominent 45°-Rotated White EMP Diamond
    const empPill = doc.createElement("div");
    empPill.className = "tc-veh-emp-col";
    empPill.dataset["hudField"] = "emp-pill";
    const empDiamondBox = doc.createElement("div");
    empDiamondBox.className = "tc-emp-diamond-box";
    const empDiamondShape = doc.createElement("span");
    empDiamondShape.className = "tc-emp-diamond-shape";
    const empDiamondIcon = doc.createElement("span");
    empDiamondIcon.className = "tc-emp-diamond-icon";
    empDiamondIcon.appendChild(buildEmpBurstSvg(doc));
    empDiamondBox.appendChild(empDiamondShape);
    empDiamondBox.appendChild(empDiamondIcon);
    const empSub = doc.createElement("div");
    empSub.className = "tc-veh-sub-pill";
    const empIconSlot = doc.createElement("span");
    const empLabel = doc.createElement("span");
    empSub.appendChild(empIconSlot);
    empSub.appendChild(empLabel);
    empPill.appendChild(empDiamondBox);
    empPill.appendChild(empSub);

    // Far-Right: 3 Vertical Circular SVG Radial-Progress Gauges (Turret HMG, Hull Armor, Fuel)
    const gaugesStack = doc.createElement("div");
    gaugesStack.className = "tc-veh-gauges-stack";

    const turretGauge = buildCircularGauge(
      doc,
      "turret",
      "M12 12h10v2.5h-4V22h-2v-7.5h-4V12Zm2.5-2h5v1.5h-5V10Z",
    );
    const armorGauge = buildCircularGauge(
      doc,
      "armor",
      "M17 10.5 22.5 13v4c0 3.2-2.2 5.7-5.5 6.8-3.3-1.1-5.5-3.6-5.5-6.8v-4l5.5-2.5Z",
    );
    const fuelGauge = buildCircularGauge(
      doc,
      "fuel",
      "M13 11.5h6.5l2 2v8.5h-8.5v-10.5Zm1.5 2v2.5h4v-2.5h-4Z",
    );

    gaugesStack.appendChild(turretGauge.item);
    gaugesStack.appendChild(armorGauge.item);
    gaugesStack.appendChild(fuelGauge.item);

    turretPanel.appendChild(winchPill);
    turretPanel.appendChild(empPill);
    turretPanel.appendChild(gaugesStack);

    vehicleHud.appendChild(vehHeader);
    vehicleHud.appendChild(vehCrewRow);
    vehicleHud.appendChild(turretPanel);

    weaponsCard.appendChild(onFootWeapons);
    weaponsCard.appendChild(vehicleHud);
    root.appendChild(weaponsCard);

    return {
      root,
      scoreStrip,
      scoreVal,
      killsVal,
      hordeVal,
      timeVal,
      killFeedRows,
      sparePartsBadge,
      sparePartsVal,
      radioBanner,
      radioPortrait,
      radioSpeaker,
      radioText,
      hubBanner,
      hubStatusWrap,
      hubOpChip,
      rangeBadge,
      rangeStats,
      objCard,
      stageTag,
      compassPin,
      compassPingPin,
      compassPingDist,
      compassRevivePin,
      compassReviveDist,
      compassPoiSlots,
      compassChevLeft,
      compassChevRight,
      compassArrow,
      compassDist,
      sludgeEyeDial,
      sludgeEyeArc: eyeSvg.arc,
      sludgeEyeLabel,
      sludgeEyePips,
      churchWaveBadge,
      phaseBanner,
      phaseTitle,
      phaseSub,
      objTitle,
      objDetail,
      gateProgress,
      gatePct,
      gateFill,
      bossBar,
      bossHp,
      bossFill,
      bossTelegraph,
      extractBar,
      extractTitle,
      extractStatus,
      extractFill,
      crosshair,
      sniperScope,
      sniperRange,
      hitmarker,
      hitArc,
      worldPing,
      worldPingDist,
      worldReviveSlots,
      downedOverlay,
      downedRingArc: downedRing.arc,
      downedTitle,
      downedSec,
      downedPrompt,
      downedPromptText,
      downedPromptBadge,
      grenadeHazard,
      grenadeHazardDir,
      grenadeHazardDist,
      repairSkillCheck,
      repairSkillCheckZone,
      repairSkillCheckNeedle,
      repairSkillCheckHint,
      promptPill,
      promptRingSvg: promptHoldRing.svg,
      promptHoldArc: promptHoldRing.holdArc,
      promptBadgeSlot,
      promptLabel,
      fortCycleStrip,
      fortCycleBadgeSlot,
      fortCycleCost,
      squadVitals,
      squadRows,
      heartsRow,
      heartIcons,
      medkitSlot,
      medkitKeySlot,
      medkitVal,
      sludgeSeedBadge,
      snaredChip,
      crouchChip,
      fuelCanChip,
      vitalsEmblem,
      classTag,
      classPatch,
      hpReadout,
      hpFill,
      sludgeRow,
      sludgeVal,
      sludgeFill,
      onFootRow,
      skillPill,
      skillEmblem,
      skillIconSlot,
      skillName,
      skillStatus,
      vehicleRecoverBadge,
      vehBottomCenter,
      mudBadge,
      vehControlStrip,
      onFootWeapons,
      weaponName,
      weaponRarityPips,
      ammoMag,
      ammoRes,
      reloadWrap,
      reloadFill,
      weaponSlotViews,
      grenadePill,
      compassTape,
      grenadeIconSlot,
      grenadeCount,
      grenadeSvg,
      meleeHint,
      meleeSvgSlot,
      meleeStamina,
      meleePipFills,
      vehicleHud,
      vehicleTitle,
      vehicleCrew,
      vehicleClinger,
      vehicleSpeed,
      turretPanel,
      turretGaugeItem: turretGauge.item,
      winchPill,
      winchIconSlot,
      winchLabel,
      empPill,
      empIconSlot,
      empLabel,
      vehicleArmorVal: armorGauge.val,
      vehicleArmorRing: armorGauge.fgCircle,
      vehicleFuelVal: fuelGauge.val,
      vehicleFuelRing: fuelGauge.fgCircle,
    };
  }

  private buildLoadingOverlay(doc: Document) {
    const overlay = doc.createElement("div");
    overlay.className = "tc-overlay tc-loading-overlay";
    overlay.dataset["overlay"] = "loading";

    const header = doc.createElement("div");
    header.className = "tc-loading-header";

    const kicker = doc.createElement("div");
    kicker.className = "tc-kicker";
    kicker.textContent = "SLUDGE VALLEY // HORDE OPS";

    const title = doc.createElement("h1");
    title.className = "tc-loading-title";
    title.textContent = GAME_TITLE.toUpperCase();

    const sub = doc.createElement("div");
    sub.className = "tc-title-sub";
    sub.textContent = "80s HORDE SURVIVAL • MAVERICK 4x4 OFF-ROAD EXTRACTION";

    const accent = doc.createElement("div");
    accent.className = "tc-loading-accent";

    header.appendChild(kicker);
    header.appendChild(title);
    header.appendChild(sub);
    header.appendChild(accent);

    const card = doc.createElement("div");
    card.className = "tc-loading-card";

    const headRow = doc.createElement("div");
    headRow.className = "tc-loading-head";

    const stage = doc.createElement("div");
    stage.className = "tc-loading-stage";
    stage.dataset["loadingField"] = "stage";
    stage.textContent = "INITIALIZING...";

    const pct = doc.createElement("span");
    pct.className = "tc-loading-pct";
    pct.dataset["loadingField"] = "pct";
    pct.textContent = "0%";

    headRow.appendChild(stage);
    headRow.appendChild(pct);

    const track = doc.createElement("div");
    track.className = "tc-loading-track";

    const bar = doc.createElement("div");
    bar.className = "tc-loading-bar";
    bar.dataset["loadingField"] = "bar";
    track.appendChild(bar);

    const detail = doc.createElement("div");
    detail.className = "tc-loading-detail";
    detail.dataset["loadingField"] = "detail";

    card.appendChild(headRow);
    card.appendChild(track);
    card.appendChild(detail);

    const hints = doc.createElement("div");
    hints.className = "tc-hints-footer";
    hints.dataset["loadingField"] = "hints";

    overlay.appendChild(header);
    overlay.appendChild(card);
    overlay.appendChild(hints);

    return { overlay, stage, pct, bar, detail, hints };
  }

  private buildClassCard(
    doc: Document,
    spec: ClassSpec,
    variant: "compact" | "locker",
  ): { readonly card: HTMLButtonElement; readonly equippedPill: HTMLSpanElement | null } {
    const card = doc.createElement("button");
    card.type = "button";
    card.tabIndex = -1;
    card.className = variant === "compact" ? "tc-class-card compact" : "tc-class-card locker";
    card.dataset["classId"] = spec.id;

    const accentBar = doc.createElement("div");
    accentBar.className = "tc-class-accent-bar";
    accentBar.style.backgroundColor = spec.accentHex;

    const topRow = doc.createElement("div");
    topRow.className = "tc-class-card-top";
    const iconBox = doc.createElement("div");
    iconBox.className = "tc-class-icon-box";
    iconBox.appendChild(buildClassIconSvg(doc, spec.id, variant === "locker" ? 26 : 22));

    const names = doc.createElement("div");
    names.className = "tc-class-names";
    const nameEl = doc.createElement("span");
    nameEl.className = "tc-class-name";
    nameEl.textContent = spec.name;
    const mercEl = doc.createElement("span");
    mercEl.className = "tc-class-merc";
    mercEl.textContent = spec.mercName;
    const roleEl = doc.createElement("span");
    roleEl.className = "tc-class-role";
    roleEl.textContent = spec.roleTag;
    names.appendChild(nameEl);
    if (variant === "locker") {
      names.appendChild(mercEl);
      names.appendChild(roleEl);
    } else {
      mercEl.textContent = `${spec.mercName} • ${spec.roleTag.split(" / ")[0] ?? spec.roleTag}`;
      names.appendChild(mercEl);
    }
    topRow.appendChild(iconBox);
    topRow.appendChild(names);

    let equippedPill: HTMLSpanElement | null = null;
    if (variant === "locker") {
      equippedPill = doc.createElement("span");
      equippedPill.className = "tc-equipped-pill";
      equippedPill.textContent = "EQUIPPED";
      topRow.appendChild(equippedPill);
    }

    const skillBox = doc.createElement("div");
    skillBox.className = "tc-class-skill-box";
    const skillHead = doc.createElement("div");
    skillHead.className = "tc-class-skill-head";
    const skillNameEl = doc.createElement("span");
    skillNameEl.className = "tc-class-skill-name";
    skillNameEl.textContent = spec.skillName;
    const skillCdEl = doc.createElement("span");
    skillCdEl.className = "tc-class-skill-cd";
    skillCdEl.textContent = `${String(spec.skillCooldownSec)}s CD`;
    skillHead.appendChild(skillNameEl);
    skillHead.appendChild(skillCdEl);
    const skillDesc = doc.createElement("div");
    skillDesc.className = "tc-class-skill-desc";
    skillDesc.textContent = variant === "locker" ? spec.skillSummary : CLASS_SKILL_BRIEFS[spec.id];
    skillBox.appendChild(skillHead);
    skillBox.appendChild(skillDesc);

    const statsRow = doc.createElement("div");
    statsRow.className = "tc-class-stats";
    const hpChip = doc.createElement("span");
    hpChip.className = "tc-stat-chip";
    hpChip.textContent = `HP ${String(spec.maxHp)}`;
    const bonusChip = doc.createElement("span");
    bonusChip.className = "tc-stat-chip";
    bonusChip.textContent = getClassPassiveChip(spec);
    statsRow.appendChild(hpChip);
    statsRow.appendChild(bonusChip);

    card.appendChild(accentBar);
    card.appendChild(topRow);
    card.appendChild(skillBox);
    card.appendChild(statsRow);

    this.bindClick(card, () => {
      this.actions.onSelectClass(spec.id);
    });

    return { card, equippedPill };
  }

  private buildGearPreview(doc: Document, field: string): GearPreviewView {
    const rootEl = doc.createElement("div");
    rootEl.className = "tc-gear-preview";
    rootEl.dataset["barracksField"] = field;
    const artEl = doc.createElement("div");
    artEl.className = "tc-gear-art";
    const head = doc.createElement("div");
    head.className = "tc-gear-head";
    const nameEl = doc.createElement("span");
    nameEl.className = "tc-gear-name";
    const tagEl = doc.createElement("span");
    tagEl.className = "tc-gear-tag";
    head.appendChild(nameEl);
    head.appendChild(tagEl);
    const noteEl = doc.createElement("div");
    noteEl.className = "tc-gear-note";
    const statsEl = doc.createElement("div");
    statsEl.className = "tc-gear-stats";
    const statRows: GearStatRowView[] = [];
    for (let i = 0; i < GEAR_STAT_ROWS; i += 1) {
      const rowEl = doc.createElement("div");
      rowEl.className = "tc-gear-stat";
      const labelEl = doc.createElement("span");
      labelEl.className = "tc-gear-stat-label";
      const trackEl = doc.createElement("div");
      trackEl.className = "tc-gear-stat-track";
      const nextFillEl = doc.createElement("div");
      nextFillEl.className = "tc-gear-stat-fill next";
      const fillEl = doc.createElement("div");
      fillEl.className = "tc-gear-stat-fill";
      trackEl.appendChild(nextFillEl);
      trackEl.appendChild(fillEl);
      const valueEl = doc.createElement("span");
      valueEl.className = "tc-gear-stat-value";
      rowEl.appendChild(labelEl);
      rowEl.appendChild(trackEl);
      rowEl.appendChild(valueEl);
      statsEl.appendChild(rowEl);
      statRows.push({ rowEl, labelEl, valueEl, fillEl, nextFillEl });
    }
    rootEl.appendChild(artEl);
    rootEl.appendChild(head);
    rootEl.appendChild(noteEl);
    rootEl.appendChild(statsEl);
    return { rootEl, artEl, nameEl, tagEl, noteEl, statRows };
  }

  /** Where the Barracks pictures come from. Without one it shows the drawn silhouettes. */
  setBarracksArtSource(source: BarracksArtSource): void {
    this.barracksArtSource = source;
  }

  /** Call when a new picture is ready: the next update shows it. */
  refreshBarracksArt(): void {
    this.lastBarracksClassKey = "";
    this.lastBarracksLoadoutKey = "";
    this.lastBarracksArmoryKey = "";
    this.lastBarracksPersKey = "";
  }

  private showGear(
    view: GearPreviewView | null,
    sheet: GearSheet,
    artId: BarracksArtId | null,
    drawn: (doc: Document) => Element,
    tagHex: string,
  ): void {
    if (!view) return;
    view.nameEl.textContent = sheet.title;
    view.tagEl.textContent = sheet.tag;
    view.tagEl.style.color = tagHex;
    view.noteEl.textContent = sheet.note;
    this.showArt(view.artEl, artId, drawn);
    for (let i = 0; i < view.statRows.length; i += 1) {
      const row = view.statRows[i];
      if (!row) continue;
      const stat = sheet.stats[i];
      row.rowEl.style.display = stat ? "" : "none";
      if (!stat) continue;
      row.labelEl.textContent = stat.label;
      row.valueEl.textContent = stat.next ? `${stat.value} → ${stat.next.value}` : stat.value;
      row.valueEl.classList.toggle("upgrade", stat.next !== undefined);
      row.fillEl.style.transform = `scaleX(${stat.fraction.toFixed(3)})`;
      row.nextFillEl.style.transform = `scaleX(${(stat.next?.fraction ?? 0).toFixed(3)})`;
    }
  }

  private showArt(
    slotEl: HTMLDivElement,
    artId: BarracksArtId | null,
    drawn: (doc: Document) => Element,
  ): void {
    const image = artId ? (this.barracksArtSource?.(artId) ?? null) : null;
    slotEl.classList.toggle("drawn", image === null);
    slotEl.textContent = "";
    slotEl.appendChild(image ?? drawn(slotEl.ownerDocument));
  }

  private buildBarracksOverlay(doc: Document) {
    const overlay = doc.createElement("div");
    overlay.className = "tc-overlay tc-barracks-overlay";
    overlay.dataset["overlay"] = "barracks";

    const frame = doc.createElement("div");
    frame.className = "tc-barracks-frame";

    // Top Camp Navigation / Header Bar
    const header = doc.createElement("div");
    header.className = "tc-barracks-header";

    const titleWrap = doc.createElement("div");
    titleWrap.className = "tc-barracks-title-wrap";
    const title = doc.createElement("h2");
    title.className = "tc-barracks-title";
    title.textContent = "BARRACKS // OPS MISSION TERMINAL";

    const tabs = doc.createElement("div");
    tabs.className = "tc-camp-tabs";
    const tabLbEl = doc.createElement("span");
    tabLbEl.dataset["barracksTabHint"] = "lb";
    tabs.appendChild(tabLbEl);
    for (const tabId of BARRACKS_TAB_ORDER) {
      const tabBtn = doc.createElement("button");
      tabBtn.type = "button";
      tabBtn.tabIndex = -1;
      tabBtn.className = tabId === "play" ? "tc-camp-tab-btn active" : "tc-camp-tab-btn";
      tabBtn.dataset["barracksTab"] = tabId;
      tabBtn.textContent = BARRACKS_TAB_LABELS[tabId];
      this.bindClick(tabBtn, () => {
        this.actions.onSelectBarracksTab?.(tabId);
      });
      tabs.appendChild(tabBtn);
      this.barracksTabBtns.set(tabId, tabBtn);
    }
    const tabRbEl = doc.createElement("span");
    tabRbEl.dataset["barracksTabHint"] = "rb";
    tabs.appendChild(tabRbEl);

    titleWrap.appendChild(title);
    titleWrap.appendChild(tabs);

    const headerRight = doc.createElement("div");
    headerRight.className = "tc-barracks-header-right";

    const currencies = doc.createElement("div");
    currencies.className = "tc-barracks-currencies";
    const sludgiteEl = doc.createElement("div");
    sludgiteEl.className = "tc-currency-chip sludgite";
    sludgiteEl.dataset["barracksField"] = "sludgite";
    sludgiteEl.textContent = "◆ 0 SLUDGITE";
    const classLvlEl = doc.createElement("div");
    classLvlEl.className = "tc-currency-chip level";
    classLvlEl.dataset["barracksField"] = "class-level";
    classLvlEl.textContent = "LVL 1";
    currencies.appendChild(sludgiteEl);
    currencies.appendChild(classLvlEl);

    const bestBadge = doc.createElement("div");
    bestBadge.className = "tc-best-badge";
    bestBadge.dataset["barracksField"] = "best-badge";
    const bestTop = doc.createElement("div");
    bestTop.className = "tc-best-top";
    const bestSub = doc.createElement("div");
    bestSub.className = "tc-best-sub";
    bestBadge.appendChild(bestTop);
    bestBadge.appendChild(bestSub);

    const closeBtn = doc.createElement("button");
    closeBtn.type = "button";
    closeBtn.tabIndex = -1;
    closeBtn.className = "tc-close-btn";
    closeBtn.dataset["action"] = "close-barracks";
    closeBtn.textContent = "CLOSE";
    this.bindClick(closeBtn, () => {
      this.actions.onCloseHubModal();
    });

    headerRight.appendChild(currencies);
    headerRight.appendChild(bestBadge);
    headerRight.appendChild(closeBtn);
    header.appendChild(titleWrap);
    header.appendChild(headerRight);
    frame.appendChild(header);

    // ---- TAB 1: PLAY (Operations, Class Quick-Select, Vehicle Bay, Jukebox & Deploy) ----
    const playPanel = doc.createElement("div");
    playPanel.className = "tc-barracks-panel visible";
    playPanel.dataset["barracksPanel"] = "play";
    this.barracksPanels.set("play", playPanel);

    // Row 1: Select Operation (3 Interactive Sharp Cards)
    const opSection = doc.createElement("div");
    opSection.className = "tc-terminal-section";
    opSection.dataset["barracksSection"] = "operation";
    const opHead = doc.createElement("div");
    opHead.className = "tc-section-head";
    const opHeadLeft = doc.createElement("span");
    opHeadLeft.textContent = "01 // SELECT OPERATION";
    const opHeadRight = doc.createElement("span");
    opHeadRight.textContent = "3 DEPLOYMENT PROFILES";
    opHead.appendChild(opHeadLeft);
    opHead.appendChild(opHeadRight);
    opSection.appendChild(opHead);

    const opGrid = doc.createElement("div");
    opGrid.className = "tc-op-grid";
    for (const opId of OPERATION_ORDER) {
      const spec = OPERATION_SPECS[opId];
      const card = doc.createElement("button");
      card.type = "button";
      card.tabIndex = -1;
      card.className = "tc-op-card";
      card.dataset["opId"] = opId;

      const accentBar = doc.createElement("div");
      accentBar.className = "tc-class-accent-bar";
      accentBar.style.backgroundColor = spec.accentHex;

      const topRow = doc.createElement("div");
      topRow.className = "tc-op-top";
      const opName = doc.createElement("span");
      opName.className = "tc-op-code-name";
      opName.textContent = `${spec.code}: ${spec.name}`;
      topRow.appendChild(opName);

      // One line: difficulty, score bonus, parts and the hold time.
      const badges = doc.createElement("div");
      badges.className = "tc-op-badges";
      const diffTag = doc.createElement("span");
      diffTag.className = "tc-op-tag";
      diffTag.textContent = spec.difficultyTag;
      const multTag = doc.createElement("span");
      multTag.className = "tc-op-mult";
      multTag.textContent = `${formatScoreMultiplier(spec.scoreMult)} SCORE`;
      badges.appendChild(diffTag);
      badges.appendChild(multTag);

      const tagline = doc.createElement("div");
      tagline.className = "tc-op-tagline";
      tagline.textContent = OPERATION_BRIEFS[opId];

      const meta = doc.createElement("span");
      meta.className = "tc-op-meta";
      const partsWord = spec.startingSpareParts === 1 ? "PART" : "PARTS";
      meta.textContent = `${String(spec.startingSpareParts)} ${partsWord} • ${String(spec.extractionDurationSec)}s HOLD`;
      badges.appendChild(meta);

      card.appendChild(accentBar);
      card.appendChild(topRow);
      card.appendChild(badges);
      card.appendChild(tagline);

      this.bindClick(card, () => {
        this.actions.onSelectOperation(opId);
      });

      opGrid.appendChild(card);
      this.barracksOpCards.set(opId, card);
    }
    opSection.appendChild(opGrid);
    playPanel.appendChild(opSection);

    // Row 2: Select Commando Class (4 Sharp Obsidian Cards)
    const classSection = doc.createElement("div");
    classSection.className = "tc-terminal-section";
    classSection.dataset["barracksSection"] = "class";
    const classHead = doc.createElement("div");
    classHead.className = "tc-section-head";
    const classHeadLeft = doc.createElement("span");
    classHeadLeft.textContent = "02 // SELECT COMMANDO CLASS";
    const classHeadRight = doc.createElement("span");
    classHeadRight.textContent = "4 MERCENARY LOADOUTS";
    classHead.appendChild(classHeadLeft);
    classHead.appendChild(classHeadRight);
    classSection.appendChild(classHead);

    const classGrid = doc.createElement("div");
    classGrid.className = "tc-class-grid";
    for (const classId of CLASS_ORDER) {
      const spec = CLASS_SPECS[classId];
      const { card } = this.buildClassCard(doc, spec, "compact");
      classGrid.appendChild(card);
      this.barracksClassCards.set(classId, card);
    }
    classSection.appendChild(classGrid);
    playPanel.appendChild(classSection);

    // Row 3: Vehicle Bay Selector + Outpost Jukebox + Crimson Deploy CTA
    const playBottomRow = doc.createElement("div");
    playBottomRow.className = "tc-play-bottom-row";

    const vehGroup = doc.createElement("div");
    vehGroup.className = "tc-mini-selector-group";
    const vehLbl = doc.createElement("span");
    vehLbl.className = "tc-mini-selector-lbl";
    vehLbl.textContent = "VEHICLE BAY";
    const vehRow = doc.createElement("div");
    vehRow.className = "tc-mini-btn-row";
    const vehicleChoices: readonly { readonly id: VehicleKind | "auto"; readonly label: string }[] =
      [
        { id: "auto", label: "AUTO" },
        ...VEHICLE_ORDER.map((id) => ({ id, label: VEHICLE_SPECS[id].shortName })),
      ];
    for (const choice of vehicleChoices) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "tc-mini-choice-btn";
      btn.dataset["vehicleId"] = choice.id;
      btn.textContent = choice.label;
      this.bindClick(btn, () => {
        this.actions.onSelectVehicle?.(choice.id);
      });
      vehRow.appendChild(btn);
      this.barracksVehicleBtns.set(choice.id, btn);
    }
    vehGroup.appendChild(vehLbl);
    vehGroup.appendChild(vehRow);

    const jukeboxGroup = doc.createElement("div");
    jukeboxGroup.className = "tc-mini-selector-group";
    const jukeboxLbl = doc.createElement("span");
    jukeboxLbl.className = "tc-mini-selector-lbl";
    jukeboxLbl.textContent = "OUTPOST JUKEBOX";
    const jukeboxRow = doc.createElement("div");
    jukeboxRow.className = "tc-mini-btn-row";
    for (const track of JUKEBOX_TRACK_ORDER) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "tc-mini-choice-btn";
      btn.dataset["jukeboxTrack"] = track;
      btn.textContent = JUKEBOX_TRACK_LABELS[track];
      this.bindClick(btn, () => {
        this.actions.onSelectJukeboxTrack?.(track);
      });
      jukeboxRow.appendChild(btn);
      this.barracksJukeboxBtns.set(track, btn);
    }
    jukeboxGroup.appendChild(jukeboxLbl);
    jukeboxGroup.appendChild(jukeboxRow);

    const deployBtn = doc.createElement("button");
    deployBtn.type = "button";
    deployBtn.tabIndex = -1;
    deployBtn.className = "tc-btn primary tc-deploy-btn";
    deployBtn.dataset["action"] = "deploy-mission";
    deployBtn.textContent = "DEPLOY ON OPERATION";
    this.bindClick(deployBtn, () => {
      this.actions.onDeployMission();
    });

    playBottomRow.appendChild(vehGroup);
    playBottomRow.appendChild(jukeboxGroup);
    playBottomRow.appendChild(deployBtn);
    playPanel.appendChild(playBottomRow);
    frame.appendChild(playPanel);

    // ---- TAB 2: CLASS (Class XP Bars + Cobalt #081B4B Semicircular Lvl 1/5/10/15 Skill Tree) ----
    const classPanel = doc.createElement("div");
    classPanel.className = "tc-barracks-panel";
    classPanel.dataset["barracksPanel"] = "class";
    this.barracksPanels.set("class", classPanel);

    const classSplit = doc.createElement("div");
    classSplit.className = "tc-class-tab-split";

    const classTreeList = doc.createElement("div");
    classTreeList.className = "tc-class-tree-list";
    for (const classId of CLASS_ORDER) {
      const spec = CLASS_SPECS[classId];
      const rowBtn = doc.createElement("button");
      rowBtn.type = "button";
      rowBtn.tabIndex = -1;
      rowBtn.className = "tc-class-tree-item";
      rowBtn.dataset["classTreeId"] = classId;

      const head = doc.createElement("div");
      head.className = "tc-class-xp-row";
      const nameLbl = doc.createElement("span");
      nameLbl.className = "tc-class-tree-name";
      nameLbl.textContent = `${spec.name.toUpperCase()} • ${spec.mercName.toUpperCase()}`;
      const lvlEl = doc.createElement("span");
      lvlEl.dataset["classTreeLevel"] = classId;
      lvlEl.textContent = "LVL 1";
      head.appendChild(nameLbl);
      head.appendChild(lvlEl);

      const xpTrack = doc.createElement("div");
      xpTrack.className = "tc-class-xp-track";
      const xpFillEl = doc.createElement("div");
      xpFillEl.className = "tc-class-xp-fill";
      xpTrack.appendChild(xpFillEl);

      const morphEl = doc.createElement("span");
      morphEl.className = "tc-loadout-card-sub";
      morphEl.textContent = `ACTIVE: ${spec.skillName.toUpperCase()}`;

      rowBtn.appendChild(head);
      rowBtn.appendChild(xpTrack);
      rowBtn.appendChild(morphEl);
      this.bindClick(rowBtn, () => {
        this.actions.onSelectClass(classId);
      });
      classTreeList.appendChild(rowBtn);
      this.barracksClassTreeRows.set(classId, { btn: rowBtn, lvlEl, xpFillEl, morphEl });
    }

    const cobaltPanel = doc.createElement("div");
    cobaltPanel.className = "tc-cobalt-tree-panel";
    cobaltPanel.dataset["barracksField"] = "cobalt-skill-tree";

    const classHero = doc.createElement("div");
    classHero.className = "tc-class-hero";
    const classArt = doc.createElement("div");
    classArt.className = "tc-class-hero-art";
    const classHeroInfo = doc.createElement("div");
    classHeroInfo.className = "tc-class-hero-info";
    const classHeroName = doc.createElement("div");
    classHeroName.className = "tc-class-hero-name";
    const classHeroRole = doc.createElement("div");
    classHeroRole.className = "tc-class-role";
    const classHeroSkill = doc.createElement("div");
    classHeroSkill.className = "tc-class-hero-skill";
    const classHeroChips = doc.createElement("div");
    classHeroChips.className = "tc-class-stats";
    const classHeroHp = doc.createElement("span");
    classHeroHp.className = "tc-stat-chip";
    const classHeroPassive = doc.createElement("span");
    classHeroPassive.className = "tc-stat-chip";
    const classHeroCooldown = doc.createElement("span");
    classHeroCooldown.className = "tc-stat-chip";
    classHeroChips.appendChild(classHeroHp);
    classHeroChips.appendChild(classHeroPassive);
    classHeroChips.appendChild(classHeroCooldown);
    classHeroInfo.appendChild(classHeroName);
    classHeroInfo.appendChild(classHeroRole);
    classHeroInfo.appendChild(classHeroSkill);
    classHeroInfo.appendChild(classHeroChips);
    classHero.appendChild(classArt);
    classHero.appendChild(classHeroInfo);

    const treeSvgWrap = doc.createElement("div");
    treeSvgWrap.className = "tc-cobalt-tree-svg-wrap";
    const cobaltSvg = buildCobaltSkillTreeSvg(doc);
    treeSvgWrap.appendChild(cobaltSvg.svg);

    const morphListEl = doc.createElement("div");
    morphListEl.className = "tc-cobalt-morph-grid";
    morphListEl.dataset["barracksField"] = "morph-list";
    for (let i = 0; i < 3; i += 1) {
      const mBtn = doc.createElement("button");
      mBtn.type = "button";
      mBtn.tabIndex = -1;
      mBtn.className = "tc-morph-card";
      mBtn.dataset["morphSlot"] = String(i);
      const lvlEl = doc.createElement("span");
      lvlEl.className = "tc-morph-lvl";
      const nameEl = doc.createElement("span");
      nameEl.className = "tc-morph-name";
      const descEl = doc.createElement("div");
      descEl.className = "tc-morph-desc";
      mBtn.appendChild(lvlEl);
      mBtn.appendChild(nameEl);
      mBtn.appendChild(descEl);

      const slot: MorphCardSlot = {
        btn: mBtn,
        lvlEl,
        nameEl,
        descEl,
        classId: "strike",
        morphId: "base",
        unlocked: true,
      };
      this.bindClick(mBtn, () => {
        if (slot.unlocked) {
          this.actions.onSelectSkillMorph?.(slot.classId, slot.morphId);
        }
      });
      morphListEl.appendChild(mBtn);
      this.barracksMorphCards.push(slot);
    }

    const masteryBadgeEl = doc.createElement("div");
    masteryBadgeEl.className = "tc-morph-card mastery";
    masteryBadgeEl.dataset["barracksField"] = "mastery-badge";
    const masteryLvlEl = doc.createElement("span");
    masteryLvlEl.className = "tc-morph-lvl";
    const masteryNameEl = doc.createElement("span");
    masteryNameEl.className = "tc-morph-name";
    masteryNameEl.textContent = "Mastery";
    const masteryDescEl = doc.createElement("div");
    masteryDescEl.className = "tc-morph-desc";
    masteryDescEl.textContent = "Skill recharges 15% faster and lasts or hits 20% harder.";
    masteryBadgeEl.appendChild(masteryLvlEl);
    masteryBadgeEl.appendChild(masteryNameEl);
    masteryBadgeEl.appendChild(masteryDescEl);
    morphListEl.appendChild(masteryBadgeEl);

    cobaltPanel.appendChild(classHero);
    cobaltPanel.appendChild(treeSvgWrap);
    cobaltPanel.appendChild(morphListEl);

    classSplit.appendChild(classTreeList);
    classSplit.appendChild(cobaltPanel);
    classPanel.appendChild(classSplit);
    frame.appendChild(classPanel);

    // ---- TAB 3: LOADOUT (Primary / Secondary / Heavy / Melee / Throwable) ----
    const loadoutPanel = doc.createElement("div");
    loadoutPanel.className = "tc-barracks-panel";
    loadoutPanel.dataset["barracksPanel"] = "loadout";
    this.barracksPanels.set("loadout", loadoutPanel);

    const loadoutRows = doc.createElement("div");
    loadoutRows.className = "tc-loadout-rows";
    const loadoutDefs: readonly {
      readonly slot: keyof LoadoutSelection;
      readonly heading: string;
      readonly items: readonly {
        readonly value: string;
        readonly name: string;
        readonly sub: string;
      }[];
    }[] = [
      {
        slot: "primary",
        heading: "PRIMARY FIREARM",
        items: PRIMARY_WEAPON_ORDER.map((id) => ({
          value: id,
          name: WEAPON_SPECS[id].name,
          sub: `${String(WEAPON_SPECS[id].damage)} DMG • ${String(WEAPON_SPECS[id].magSize)} MAG`,
        })),
      },
      {
        slot: "secondary",
        heading: "SECONDARY FIREARM",
        items: SECONDARY_WEAPON_ORDER.map((id) => ({
          value: id,
          name: WEAPON_SPECS[id].name,
          sub: `${String(WEAPON_SPECS[id].damage)} DMG • ${String(WEAPON_SPECS[id].magSize)} MAG`,
        })),
      },
      {
        slot: "heavy",
        heading: "HEAVY WEAPON",
        items: HEAVY_WEAPON_ORDER.map((id) => ({
          value: id,
          name: WEAPON_SPECS[id].name,
          sub: `${String(WEAPON_SPECS[id].damage)} DMG • ${String(WEAPON_SPECS[id].magSize)} MAG`,
        })),
      },
      {
        slot: "melee",
        heading: "MELEE WEAPON",
        items: MELEE_WEAPON_ORDER.map((id) => ({
          value: id,
          name: MELEE_WEAPON_SPECS[id].name,
          sub: `${String(MELEE_WEAPON_SPECS[id].damage)} DMG • ${MELEE_WEAPON_SPECS[id].isBladed ? "BLADED" : "BLUNT"}`,
        })),
      },
      {
        slot: "throwable",
        heading: "THROWABLE",
        items: THROWABLE_ORDER.map((id) => ({
          value: id,
          name: THROWABLE_NAMES[id],
          sub: id === "frag" ? "BIG BLAST" : id === "molotov" ? "POOLS OF FIRE" : "LURES HORDE",
        })),
      },
    ];

    for (const def of loadoutDefs) {
      const row = doc.createElement("div");
      row.className = "tc-loadout-row";
      const rowLbl = doc.createElement("div");
      rowLbl.className = "tc-loadout-row-lbl";
      rowLbl.textContent = def.heading;
      const opts = doc.createElement("div");
      opts.className = "tc-loadout-options";
      for (const item of def.items) {
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.tabIndex = -1;
        btn.className = "tc-loadout-card";
        btn.dataset["loadoutSlot"] = def.slot;
        btn.dataset["loadoutValue"] = item.value;
        const nameEl = doc.createElement("span");
        nameEl.className = "tc-loadout-card-name";
        nameEl.textContent = item.name;
        const subEl = doc.createElement("span");
        subEl.className = "tc-loadout-card-sub";
        subEl.textContent = item.sub;
        btn.appendChild(nameEl);
        btn.appendChild(subEl);
        this.bindClick(btn, () => {
          this.actions.onSelectLoadout?.({ [def.slot]: item.value });
        });
        opts.appendChild(btn);
        this.barracksLoadoutCards.push({ slot: def.slot, value: item.value, btn });
      }
      row.appendChild(rowLbl);
      row.appendChild(opts);
      loadoutRows.appendChild(row);
    }
    const loadoutPreview = this.buildGearPreview(doc, "loadout-preview");
    const loadoutSplit = doc.createElement("div");
    loadoutSplit.className = "tc-gear-split";
    loadoutSplit.appendChild(loadoutRows);
    loadoutSplit.appendChild(loadoutPreview.rootEl);
    loadoutPanel.appendChild(loadoutSplit);
    frame.appendChild(loadoutPanel);

    // ---- TAB 4: ARMORY (Sludgite 5-Tier Rarity Upgrades for all 7 Firearms) ----
    const armoryPanel = doc.createElement("div");
    armoryPanel.className = "tc-barracks-panel";
    armoryPanel.dataset["barracksPanel"] = "armory";
    this.barracksPanels.set("armory", armoryPanel);

    const armoryGrid = doc.createElement("div");
    armoryGrid.className = "tc-armory-grid";
    for (const weaponId of ALL_WEAPON_IDS) {
      const spec = WEAPON_SPECS[weaponId];
      const cardEl = doc.createElement("div");
      cardEl.className = "tc-armory-card";
      cardEl.dataset["armoryWeapon"] = weaponId;

      const info = doc.createElement("div");
      info.className = "tc-armory-info";
      const nameRow = doc.createElement("div");
      nameRow.className = "tc-armory-name-row";
      const nameEl = doc.createElement("span");
      nameEl.className = "tc-armory-name";
      nameEl.textContent = spec.name;
      const rarityEl = doc.createElement("span");
      rarityEl.className = "tc-armory-rarity";
      rarityEl.dataset["armoryRarity"] = weaponId;
      nameRow.appendChild(nameEl);
      nameRow.appendChild(rarityEl);

      const deltaEl = doc.createElement("div");
      deltaEl.className = "tc-armory-delta";
      deltaEl.dataset["armoryDelta"] = weaponId;
      info.appendChild(nameRow);
      info.appendChild(deltaEl);

      const upgradeBtn = doc.createElement("button");
      upgradeBtn.type = "button";
      upgradeBtn.tabIndex = -1;
      upgradeBtn.className = "tc-armory-upgrade-btn";
      upgradeBtn.dataset["armoryUpgrade"] = weaponId;
      upgradeBtn.textContent = "UPGRADE";
      this.bindClick(upgradeBtn, () => {
        this.actions.onUpgradeWeapon?.(weaponId);
      });

      cardEl.appendChild(info);
      cardEl.appendChild(upgradeBtn);
      armoryGrid.appendChild(cardEl);
      this.barracksArmoryViews.push({ weaponId, cardEl, rarityEl, deltaEl, upgradeBtn });
    }
    const armoryPreview = this.buildGearPreview(doc, "armory-preview");
    const armorySplit = doc.createElement("div");
    armorySplit.className = "tc-gear-split";
    armorySplit.appendChild(armoryGrid);
    armorySplit.appendChild(armoryPreview.rootEl);
    armoryPanel.appendChild(armorySplit);
    frame.appendChild(armoryPanel);

    // ---- TAB 5: PERSONALIZATION (Visor Accent, Squad Patch Emblem & Vehicle Livery Trim) ----
    const persPanel = doc.createElement("div");
    persPanel.className = "tc-barracks-panel";
    persPanel.dataset["barracksPanel"] = "personalization";
    this.barracksPanels.set("personalization", persPanel);

    const persSplit = doc.createElement("div");
    persSplit.className = "tc-personalization-split";

    const persRows = doc.createElement("div");
    persRows.className = "tc-pers-rows";

    const persDefs: readonly {
      readonly slot: keyof PersonalizationSelection;
      readonly heading: string;
      readonly items: readonly {
        readonly value: string;
        readonly label: string;
        readonly swatchHex?: string;
      }[];
    }[] = [
      {
        slot: "visorAccent",
        heading: "01 // HUD ACCENT COLOR",
        items: VISOR_ACCENT_ORDER.map((id) => ({
          value: id,
          label: VISOR_ACCENT_META[id].label,
          swatchHex: VISOR_ACCENT_META[id].hex,
        })),
      },
      {
        slot: "squadPatch",
        heading: "02 // SQUAD PATCH",
        items: SQUAD_PATCH_ORDER.map((id) => ({
          value: id,
          label: SQUAD_PATCH_LABELS[id],
        })),
      },
      {
        slot: "vehicleLivery",
        heading: "03 // VEHICLE LIVERY",
        items: VEHICLE_LIVERY_ORDER.map((id) => ({
          value: id,
          label: VEHICLE_LIVERY_LABELS[id],
          swatchHex: VEHICLE_LIVERY_PAINT[id] ?? "#6B7A3A",
        })),
      },
    ];

    for (const def of persDefs) {
      const row = doc.createElement("div");
      row.className = "tc-loadout-row";
      const rowLbl = doc.createElement("div");
      rowLbl.className = "tc-loadout-row-lbl";
      rowLbl.textContent = def.heading;
      const opts = doc.createElement("div");
      opts.className = "tc-loadout-options";
      for (const item of def.items) {
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.tabIndex = -1;
        btn.className = "tc-loadout-card personal";
        btn.dataset["personalizationSlot"] = def.slot;
        btn.dataset["personalizationValue"] = item.value;
        const nameEl = doc.createElement("span");
        nameEl.className = "tc-loadout-card-name";
        if (def.slot === "squadPatch") {
          const patchEl = doc.createElement("span");
          patchEl.className = "tc-pers-patch";
          patchEl.appendChild(buildSquadPatchSvg(doc, item.value as SquadPatchId, 34));
          nameEl.appendChild(patchEl);
        }
        if (item.swatchHex) {
          const swatch = doc.createElement("span");
          swatch.className = "tc-pers-swatch";
          swatch.style.backgroundColor = item.swatchHex;
          nameEl.appendChild(swatch);
        }
        const lblSpan = doc.createElement("span");
        lblSpan.textContent = item.label;
        nameEl.appendChild(lblSpan);
        btn.appendChild(nameEl);
        this.bindClick(btn, () => {
          this.actions.onSelectPersonalization?.({ [def.slot]: item.value });
        });
        opts.appendChild(btn);
        this.barracksPersonalizationCards.push({ slot: def.slot, value: item.value, btn });
      }
      row.appendChild(rowLbl);
      row.appendChild(opts);
      persRows.appendChild(row);
    }

    const persPreview = doc.createElement("div");
    persPreview.className = "tc-pers-preview";
    persPreview.dataset["barracksField"] = "personalization-preview";
    const persPortrait = doc.createElement("div");
    persPortrait.className = "tc-pers-portrait-frame";
    const persName = doc.createElement("div");
    persName.className = "tc-pers-preview-name";
    const persMeta = doc.createElement("div");
    persMeta.className = "tc-pers-preview-meta";
    const persPatch = doc.createElement("div");
    persPatch.className = "tc-pers-preview-patch";
    persPortrait.appendChild(persPatch);
    const persCaption = doc.createElement("div");
    persCaption.className = "tc-pers-caption";
    persCaption.appendChild(persName);
    persCaption.appendChild(persMeta);
    persPreview.appendChild(persPortrait);
    persPreview.appendChild(persCaption);

    persSplit.appendChild(persRows);
    persSplit.appendChild(persPreview);
    persPanel.appendChild(persSplit);
    frame.appendChild(persPanel);

    overlay.appendChild(frame);

    const hints = doc.createElement("div");
    hints.className = "tc-hints-footer";
    hints.dataset["barracksField"] = "hints";
    overlay.appendChild(hints);

    return {
      overlay,
      bestTop,
      bestSub,
      sludgiteEl,
      classLvlEl,
      tabLbEl,
      tabRbEl,
      opSection,
      classSection,
      jukeboxGroup,
      deployBtn,
      skillTreeNodes: cobaltSvg.tierNodes,
      morphListEl,
      masteryBadgeEl,
      masteryLvlEl,
      classHero: {
        artEl: classArt,
        nameEl: classHeroName,
        roleEl: classHeroRole,
        skillEl: classHeroSkill,
        hpEl: classHeroHp,
        passiveEl: classHeroPassive,
        cooldownEl: classHeroCooldown,
      },
      loadoutPreview,
      armoryPreview,
      persPreview,
      persPortrait,
      persPatch,
      persName,
      persMeta,
      hints,
    };
  }

  private buildLockerOverlay(doc: Document) {
    const overlay = doc.createElement("div");
    overlay.className = "tc-overlay tc-locker-overlay";
    overlay.dataset["overlay"] = "locker";

    const frame = doc.createElement("div");
    frame.className = "tc-locker-frame";

    const header = doc.createElement("div");
    header.className = "tc-locker-header";
    const titleWrap = doc.createElement("div");
    const kicker = doc.createElement("div");
    kicker.className = "tc-barracks-kicker";
    kicker.textContent = "LEON'S RIDGE OUTPOST • LIVE LOADOUT SWAP";
    const title = doc.createElement("h2");
    title.className = "tc-locker-title";
    title.textContent = "ARMORY // CLASS LOCKER";
    const sub = doc.createElement("div");
    sub.className = "tc-locker-sub";
    sub.textContent =
      "SELECT A MERCENARY CLASS TO SWAP IMMEDIATELY & TEST SKILLS ON THE FIRING RANGE";
    titleWrap.appendChild(kicker);
    titleWrap.appendChild(title);
    titleWrap.appendChild(sub);

    const closeBtn = doc.createElement("button");
    closeBtn.type = "button";
    closeBtn.tabIndex = -1;
    closeBtn.className = "tc-close-btn";
    closeBtn.dataset["action"] = "close-locker";
    closeBtn.textContent = "CLOSE";
    this.bindClick(closeBtn, () => {
      this.actions.onCloseHubModal();
    });

    header.appendChild(titleWrap);
    header.appendChild(closeBtn);
    frame.appendChild(header);

    const grid = doc.createElement("div");
    grid.className = "tc-class-grid";
    for (const classId of CLASS_ORDER) {
      const spec = CLASS_SPECS[classId];
      const { card, equippedPill } = this.buildClassCard(doc, spec, "locker");
      grid.appendChild(card);
      this.lockerClassCards.set(classId, card);
      if (equippedPill) {
        this.lockerEquippedPills.set(classId, equippedPill);
      }
    }
    frame.appendChild(grid);
    overlay.appendChild(frame);

    const hints = doc.createElement("div");
    hints.className = "tc-hints-footer";
    hints.dataset["lockerField"] = "hints";
    overlay.appendChild(hints);

    return { overlay, hints };
  }

  private buildPauseOverlay(doc: Document) {
    const overlay = doc.createElement("div");
    overlay.className = "tc-overlay tc-pause-overlay";
    overlay.dataset["overlay"] = "paused";

    const header = doc.createElement("div");
    header.className = "tc-pause-header";
    const titleCol = doc.createElement("div");
    titleCol.className = "tc-pause-title-col";
    const title = doc.createElement("h2");
    title.className = "tc-pause-title";
    title.textContent = "MISSION PAUSED";
    const accentBar = doc.createElement("div");
    accentBar.className = "tc-pause-accent-bar";
    titleCol.appendChild(title);
    titleCol.appendChild(accentBar);
    const sub = doc.createElement("div");
    sub.className = "tc-pause-sub";
    header.appendChild(titleCol);
    header.appendChild(sub);
    overlay.appendChild(header);

    // Authentic 2-Column Split: Left Vertical Command Stack | 1px Rule | Right Controls & Field Briefing
    const body = doc.createElement("div");
    body.className = "tc-pause-body";

    const actionsCol = doc.createElement("div");
    actionsCol.className = "tc-pause-actions";
    const pauseDefs: readonly {
      readonly action: "resume" | "restart" | "hub" | "launcher";
      readonly label: string;
      readonly primary?: boolean;
      readonly fn: () => void;
    }[] = [
      {
        action: "resume",
        label: "RESUME MISSION",
        primary: true,
        fn: () => {
          this.actions.onResume();
        },
      },
      {
        action: "restart",
        label: "RETRY OPERATION",
        fn: () => {
          this.actions.onRestart();
        },
      },
      {
        action: "hub",
        label: "RETURN TO OUTPOST HUB",
        fn: () => {
          this.actions.onReturnToHub();
        },
      },
      {
        action: "launcher",
        label: "RETURN TO LAUNCHER",
        fn: () => {
          this.actions.onReturnToLauncher();
        },
      },
    ];

    for (const def of pauseDefs) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = def.primary ? "tc-btn primary" : "tc-btn";
      btn.dataset["pauseAction"] = def.action;
      btn.textContent = def.label;
      this.bindClick(btn, def.fn);
      actionsCol.appendChild(btn);
      this.pauseButtons.push(btn);
    }

    const settingsLabel = doc.createElement("div");
    settingsLabel.className = "tc-pause-settings-label";
    settingsLabel.textContent = "SETTINGS";
    actionsCol.appendChild(settingsLabel);

    const makeSettingBtn = (
      action:
        | "toggle-audio"
        | "cycle-sensitivity"
        | "toggle-invert-y"
        | "adjust-sfx"
        | "adjust-music"
        | "adjust-voice"
        | "toggle-subtitles",
      settingKey:
        | "audio"
        | "sensitivity"
        | "invert-y"
        | "sfx-volume"
        | "music-volume"
        | "voice-volume"
        | "subtitles",
      labelText: string,
      initialValue: string,
      initialValClass: string,
      fn: () => void,
    ): HTMLSpanElement => {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "tc-btn setting";
      btn.dataset["pauseAction"] = action;
      const lbl = doc.createElement("span");
      lbl.textContent = labelText;
      const val = doc.createElement("span");
      val.className = initialValClass;
      val.dataset["pauseSetting"] = settingKey;
      val.textContent = initialValue;
      btn.appendChild(lbl);
      btn.appendChild(val);
      this.bindClick(btn, fn);
      actionsCol.appendChild(btn);
      this.pauseButtons.push(btn);
      return val;
    };

    const audioVal = makeSettingBtn(
      "toggle-audio",
      "audio",
      "AUDIO",
      "ON",
      "tc-pause-setting-val on",
      () => {
        this.actions.onToggleAudioMute?.();
      },
    );
    const sensVal = makeSettingBtn(
      "cycle-sensitivity",
      "sensitivity",
      "LOOK SENSITIVITY",
      "MED",
      "tc-pause-setting-val accent",
      () => {
        this.actions.onCycleLookSensitivity?.(1);
      },
    );
    const invertVal = makeSettingBtn(
      "toggle-invert-y",
      "invert-y",
      "INVERT Y",
      "OFF",
      "tc-pause-setting-val",
      () => {
        this.actions.onToggleInvertY?.();
      },
    );
    const sfxVolVal = makeSettingBtn(
      "adjust-sfx",
      "sfx-volume",
      "SFX VOLUME",
      "100%",
      "tc-pause-setting-val accent",
      () => {
        this.actions.onAdjustVolume?.("sfx", 0.1);
      },
    );
    const musicVolVal = makeSettingBtn(
      "adjust-music",
      "music-volume",
      "MUSIC VOLUME",
      "100%",
      "tc-pause-setting-val accent",
      () => {
        this.actions.onAdjustVolume?.("music", 0.1);
      },
    );
    const voiceVolVal = makeSettingBtn(
      "adjust-voice",
      "voice-volume",
      "VOICE / RADIO",
      "100%",
      "tc-pause-setting-val accent",
      () => {
        this.actions.onAdjustVolume?.("voice", 0.1);
      },
    );
    const subtitlesVal = makeSettingBtn(
      "toggle-subtitles",
      "subtitles",
      "SUBTITLES",
      "ON",
      "tc-pause-setting-val on",
      () => {
        this.actions.onToggleSubtitles?.();
      },
    );

    const divider = doc.createElement("div");
    divider.className = "tc-pause-divider-v";

    const cards = doc.createElement("div");
    cards.className = "tc-pause-cards";

    const ctrlCard = doc.createElement("div");
    ctrlCard.className = "tc-guide-card";
    ctrlCard.dataset["pauseControlsCard"] = "true";
    const ctrlTitle = doc.createElement("div");
    ctrlTitle.className = "tc-guide-title";
    ctrlTitle.textContent = "CONTROLS";
    const ctrlList = doc.createElement("div");
    ctrlList.className = "tc-ctrl-list";
    ctrlList.dataset["inputMode"] = "keyboard-mouse";
    ctrlCard.appendChild(ctrlTitle);
    ctrlCard.appendChild(ctrlList);

    const tipCard = doc.createElement("div");
    tipCard.className = "tc-guide-card";
    tipCard.dataset["pauseTipsCard"] = "true";
    const tipTitle = doc.createElement("div");
    tipTitle.className = "tc-guide-title secondary";
    tipTitle.textContent = "FIELD NOTES";
    const tipList = doc.createElement("div");
    tipList.className = "tc-tip-list";
    tipCard.appendChild(tipTitle);
    tipCard.appendChild(tipList);

    cards.appendChild(ctrlCard);
    cards.appendChild(tipCard);

    body.appendChild(actionsCol);
    body.appendChild(divider);
    body.appendChild(cards);
    overlay.appendChild(body);

    const hints = doc.createElement("div");
    hints.className = "tc-hints-footer";
    hints.dataset["pauseField"] = "hints";
    overlay.appendChild(hints);

    return {
      overlay,
      title,
      sub,
      ctrlList,
      tipList,
      audioVal,
      sensVal,
      invertVal,
      sfxVolVal,
      musicVolVal,
      voiceVolVal,
      subtitlesVal,
      hints,
    };
  }

  private buildGameOverOverlay(doc: Document) {
    const overlay = doc.createElement("div");
    overlay.className = "tc-overlay tc-gameover-overlay";
    overlay.dataset["overlay"] = "gameover";

    const card = doc.createElement("div");
    card.className = "tc-gameover-card";

    const header = doc.createElement("div");
    header.className = "tc-go-header";
    const title = doc.createElement("h2");
    title.className = "tc-go-title";
    const sub = doc.createElement("div");
    sub.className = "tc-go-sub";
    header.appendChild(title);
    header.appendChild(sub);

    const hero = doc.createElement("div");
    hero.className = "tc-go-hero";
    const rankStage = doc.createElement("div");
    rankStage.className = "tc-rank-stage";
    const rankDiamond = doc.createElement("div");
    rankDiamond.className = "tc-rank-diamond";
    const rank = doc.createElement("div");
    rank.className = "tc-rank-badge";
    rank.dataset["gameoverField"] = "rank";
    rank.textContent = "C";
    rankStage.appendChild(rankDiamond);
    rankStage.appendChild(rank);

    const scoreCol = doc.createElement("div");
    scoreCol.className = "tc-go-score-col";
    const scoreLbl = doc.createElement("div");
    scoreLbl.className = "tc-go-score-lbl";
    scoreLbl.textContent = "MISSION SCORE";
    const score = doc.createElement("div");
    score.className = "tc-go-score-val";
    score.dataset["gameoverField"] = "score";
    const bestRow = doc.createElement("div");
    bestRow.className = "tc-go-best-row";
    const best = doc.createElement("span");
    best.dataset["gameoverField"] = "best-score";
    const newBest = doc.createElement("span");
    newBest.className = "tc-new-best-pill";
    newBest.textContent = "NEW RECORD!";
    bestRow.appendChild(best);
    bestRow.appendChild(newBest);
    scoreCol.appendChild(scoreLbl);
    scoreCol.appendChild(score);
    scoreCol.appendChild(bestRow);

    const rewardsStrip = doc.createElement("div");
    rewardsStrip.className = "tc-go-rewards-strip";
    const earnedXp = doc.createElement("span");
    earnedXp.className = "tc-go-reward-pill xp";
    earnedXp.dataset["gameoverField"] = "earned-xp";
    earnedXp.textContent = "+0 CLASS XP";
    const earnedSludgite = doc.createElement("span");
    earnedSludgite.className = "tc-go-reward-pill sludgite";
    earnedSludgite.dataset["gameoverField"] = "earned-sludgite";
    earnedSludgite.textContent = "+0 ◆ SLUDGITE";
    rewardsStrip.appendChild(earnedXp);
    rewardsStrip.appendChild(earnedSludgite);

    hero.appendChild(rankStage);
    hero.appendChild(scoreCol);
    hero.appendChild(rewardsStrip);

    const statsGrid = doc.createElement("div");
    statsGrid.className = "tc-go-stats";
    const makeStatBox = (label: string, field: string): HTMLSpanElement => {
      const box = doc.createElement("div");
      box.className = "tc-go-stat-box";
      const lbl = doc.createElement("span");
      lbl.className = "tc-go-stat-lbl";
      lbl.textContent = label;
      const val = doc.createElement("span");
      val.className = "tc-go-stat-val";
      val.dataset["gameoverField"] = field;
      val.textContent = "0";
      box.appendChild(lbl);
      box.appendChild(val);
      statsGrid.appendChild(box);
      return val;
    };

    const kills = makeStatBox("ZOMBIES SLAIN", "kills");
    const crits = makeStatBox("WEAK-SPOT CRITS", "crits");
    const roadkills = makeStatBox("MAVERICK ROADKILLS", "roadkills");
    const melee = makeStatBox("WONDERBOY MELEE", "melee");
    const time = makeStatBox("MISSION TIME", "time");
    const damage = makeStatBox("DAMAGE TAKEN", "damage");

    // 4-Squad Commando Debrief Table (kills / revives / role per squadmate)
    const debriefGrid = doc.createElement("div");
    debriefGrid.className = "tc-go-debrief-grid";
    debriefGrid.dataset["gameoverField"] = "squad-debrief";
    const debriefRows: DebriefRowSlot[] = [];
    for (let i = 0; i < MAX_DEBRIEF_ROWS; i += 1) {
      const rowEl = doc.createElement("div");
      rowEl.className = "tc-go-debrief-row";
      rowEl.dataset["debriefRow"] = String(i);
      const portraitEl = doc.createElement("span");
      portraitEl.className = "tc-sq-portrait";
      const meta = doc.createElement("div");
      meta.className = "tc-go-debrief-meta";
      const nameEl = doc.createElement("span");
      nameEl.className = "tc-go-debrief-name";
      const statsEl = doc.createElement("span");
      statsEl.className = "tc-go-debrief-stats";
      meta.appendChild(nameEl);
      meta.appendChild(statsEl);
      rowEl.appendChild(portraitEl);
      rowEl.appendChild(meta);
      debriefGrid.appendChild(rowEl);
      debriefRows.push({
        rowEl,
        portraitEl,
        nameEl,
        statsEl,
        lastClassId: null,
      });
    }

    const actionsRow = doc.createElement("div");
    actionsRow.className = "tc-go-actions";
    const goDefs: readonly {
      readonly action: "retry" | "hub" | "launcher";
      readonly label: string;
      readonly primary?: boolean;
      readonly fn: () => void;
    }[] = [
      {
        action: "retry",
        label: "RETRY OPERATION",
        primary: true,
        fn: () => {
          this.actions.onRestart();
        },
      },
      {
        action: "hub",
        label: "RETURN TO OUTPOST HUB",
        fn: () => {
          this.actions.onReturnToHub();
        },
      },
      {
        action: "launcher",
        label: "RETURN TO LAUNCHER",
        fn: () => {
          this.actions.onReturnToLauncher();
        },
      },
    ];

    for (const def of goDefs) {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = def.primary ? "tc-btn primary" : "tc-btn";
      btn.dataset["gameoverAction"] = def.action;
      btn.textContent = def.label;
      this.bindClick(btn, def.fn);
      actionsRow.appendChild(btn);
      this.gameOverButtons.push(btn);
    }

    const hints = doc.createElement("div");
    hints.className = "tc-hints-footer";
    hints.dataset["gameoverField"] = "hints";

    card.appendChild(header);
    card.appendChild(hero);
    card.appendChild(statsGrid);
    card.appendChild(debriefGrid);
    card.appendChild(actionsRow);
    overlay.appendChild(card);
    overlay.appendChild(hints);

    return {
      overlay,
      card,
      title,
      sub,
      rankDiamond,
      rank,
      score,
      best,
      newBest,
      earnedXp,
      earnedSludgite,
      debriefGrid,
      debriefRows,
      kills,
      crits,
      roadkills,
      melee,
      time,
      damage,
      hints,
    };
  }

  resize(fittedWidth: number, fittedHeight: number): void {
    if (this.disposed || !this.root) {
      return;
    }
    const safeWidth = Number.isFinite(fittedWidth) ? fittedWidth : LOGICAL_W;
    const safeHeight = Number.isFinite(fittedHeight) ? fittedHeight : LOGICAL_H;
    const scaleX = safeWidth / LOGICAL_W;
    const scaleY = safeHeight / LOGICAL_H;
    const scale = Math.max(0.25, Math.min(scaleX, scaleY));
    this.root.style.transform = `translate(-50%, -50%) scale(${String(scale)})`;
  }

  update(snapshot: ToxicHudSnapshot): void {
    if (this.disposed || !this.root) {
      return;
    }

    const useXbox = snapshot.inputMode === "xbox";
    if (this.lastInputMode !== snapshot.inputMode) {
      this.lastInputMode = snapshot.inputMode;
      this.root.dataset["inputMode"] = snapshot.inputMode;
    }

    const loadingState = snapshot.loading?.active === true ? snapshot.loading : null;
    const isLoading = loadingState !== null;
    this.updateOverlayVisibility(snapshot.mode, snapshot.hubModal, snapshot.isPaused, isLoading);

    if (loadingState) {
      this.updateLoadingOverlay(loadingState, snapshot.inputMode, useXbox);
      this.clearPlayingVignettes();
      return;
    }

    if (snapshot.isPaused && (snapshot.mode === "playing" || snapshot.mode === "hub")) {
      this.clearPlayingVignettes();
      this.updatePauseOverlay(snapshot, useXbox);
      return;
    }

    if (snapshot.mode === "hub") {
      if (snapshot.hubModal === "barracks") {
        this.clearPlayingVignettes();
        this.updateBarracksOverlay(snapshot, useXbox);
        return;
      }
      if (snapshot.hubModal === "locker") {
        this.clearPlayingVignettes();
        this.updateLockerOverlay(snapshot, useXbox);
        return;
      }
      this.updateHubLiveHud(snapshot, useXbox);
      return;
    }

    if (snapshot.mode === "playing") {
      this.updatePlayingHud(snapshot, useXbox);
      return;
    }

    this.clearPlayingVignettes();
    this.updateGameOverOverlay(snapshot, useXbox);
  }

  private updateOverlayVisibility(
    mode: GameMode,
    hubModal: HubModalKind,
    isPaused: boolean,
    isLoading: boolean,
  ): void {
    if (
      mode === this.lastOverlayMode &&
      hubModal === this.lastOverlayHubModal &&
      isPaused === this.lastOverlayPaused &&
      isLoading === this.lastOverlayLoading
    ) {
      return;
    }
    this.lastOverlayMode = mode;
    this.lastOverlayHubModal = hubModal;
    this.lastOverlayPaused = isPaused;
    this.lastOverlayLoading = isLoading;

    const showLoading = isLoading;
    const showPaused = !isLoading && isPaused && (mode === "playing" || mode === "hub");
    const showBarracks = !isLoading && !isPaused && mode === "hub" && hubModal === "barracks";
    const showLocker = !isLoading && !isPaused && mode === "hub" && hubModal === "locker";
    const isHubLive = !isLoading && !isPaused && mode === "hub" && hubModal === "none";
    const isPlayingLive = !isLoading && !isPaused && mode === "playing";
    const showLiveHud = isHubLive || isPlayingLive;
    const showGameOver = !isLoading && (mode === "victory" || mode === "defeat");

    this.loadingOverlayEl?.classList.toggle("visible", showLoading);
    this.barracksOverlayEl?.classList.toggle("visible", showBarracks);
    this.lockerOverlayEl?.classList.toggle("visible", showLocker);
    this.playingHudEl?.classList.toggle("visible", showLiveHud);
    this.playingHudEl?.classList.toggle("hub-mode", isHubLive);
    this.pauseOverlayEl?.classList.toggle("visible", showPaused);
    this.gameOverOverlayEl?.classList.toggle("visible", showGameOver);

    // Toggle Hub vs Mission top-chrome cleanly
    this.hubBannerEl?.classList.toggle("visible", isHubLive);
    this.hubStatusWrapEl?.classList.toggle("visible", isHubLive);
    if (!isHubLive) {
      this.rangeBadgeEl?.classList.toggle("visible", false);
      this.lastRangeHits = -1;
      this.lastRangeHeadshots = -1;
    }
    this.scoreStripEl?.classList.toggle("hidden", !isPlayingLive);
    this.sparePartsBadgeEl?.classList.toggle("hidden", !isPlayingLive);
    this.objCardEl?.classList.toggle("hidden", !isPlayingLive);

    if (!isPlayingLive) {
      this.hideMissionOnlyBars();
    }

    if (this.crosshairEl) {
      this.crosshairEl.style.display = showLiveHud ? "block" : "none";
    }
  }

  private hideMissionOnlyBars(): void {
    if (this.lastGateVisible !== false) {
      this.lastGateVisible = false;
      this.lastGatePct = 0;
      this.gateProgressEl?.classList.toggle("visible", false);
    }
    if (this.lastBossVisible !== false) {
      this.lastBossVisible = false;
      this.bossBarEl?.classList.toggle("visible", false);
    }
    if (this.lastBossTelegraph !== "none") {
      this.lastBossTelegraph = "none";
      if (this.bossTelegraphEl) {
        this.bossTelegraphEl.classList.toggle("visible", false);
        this.bossTelegraphEl.dataset["telegraphKind"] = "none";
        this.bossTelegraphEl.textContent = "";
      }
    }
    if (this.lastExtractVisible !== false) {
      this.lastExtractVisible = false;
      this.extractBarEl?.classList.toggle("visible", false);
    }
    if (this.lastPhaseBannerVisible !== false) {
      this.lastPhaseBannerVisible = false;
      this.phaseBannerEl?.classList.toggle("visible", false);
    }
    if (this.lastSquadStripVisible !== false) {
      this.lastSquadStripVisible = false;
      this.squadVitalsEl?.classList.toggle("visible", false);
    }
    if (this.lastCompassReviveVisible !== false) {
      this.lastCompassReviveVisible = false;
      this.compassRevivePinEl?.classList.toggle("visible", false);
    }
    if (this.lastDownedOverlayVisible !== false) {
      this.lastDownedOverlayVisible = false;
      this.downedOverlayEl?.classList.toggle("visible", false);
    }
    for (const slot of this.worldReviveSlots) {
      if (slot.lastVisible !== false) {
        slot.lastVisible = false;
        slot.el.classList.toggle("visible", false);
      }
    }
    if (this.lastSludgeEyeVisible !== false) {
      this.lastSludgeEyeVisible = false;
      this.sludgeEyeDialEl?.classList.toggle("visible", false);
    }
    if (this.lastChurchWave !== 0) {
      this.lastChurchWave = 0;
      this.churchWaveBadgeEl?.classList.toggle("visible", false);
    }
    if (this.lastSkillCheckVisible !== false) {
      this.lastSkillCheckVisible = false;
      this.repairSkillCheckEl?.classList.toggle("visible", false);
    }
    if (this.lastFortCycleVisible !== false) {
      this.lastFortCycleVisible = false;
      this.fortCycleStripEl?.classList.toggle("visible", false);
    }
    for (const poi of this.compassPoiSlots) {
      if (poi.lastVisible !== false) {
        poi.lastVisible = false;
        poi.el.classList.toggle("visible", false);
      }
    }
    this.clearKillFeed();
  }

  private updateLoadingOverlay(
    loading: ToxicLoadingState,
    inputMode: InputDisplayMode,
    useXbox: boolean,
  ): void {
    const safeProgress = Number.isFinite(loading.progress)
      ? Math.max(0, Math.min(1, loading.progress))
      : 0;
    const pct = Math.round(safeProgress * 100);
    if (pct !== this.lastLoadingPct) {
      this.lastLoadingPct = pct;
      if (this.loadingPctEl) {
        this.loadingPctEl.textContent = `${String(pct)}%`;
      }
      if (this.loadingBarEl) {
        this.loadingBarEl.style.transform = `scaleX(${(pct / 100).toFixed(2)})`;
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

    if (this.loadingHintsEl && this.lastLoadingHintMode !== inputMode) {
      this.lastLoadingHintMode = inputMode;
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
        this.appendKeyboardHintParts(doc, this.loadingHintsEl, [
          { key: "Esc" },
          " Return to Launcher",
        ]);
      }
    }
  }

  private clearPlayingVignettes(): void {
    if (this.lastDamageBucket !== 0) {
      this.lastDamageBucket = 0;
      if (this.damageVignetteEl) {
        this.damageVignetteEl.style.opacity = "0";
        this.damageVignetteEl.style.display = "none";
      }
    }
    if (this.lastSludgeBucket !== 0) {
      this.lastSludgeBucket = 0;
      if (this.sludgeVignetteEl) {
        this.sludgeVignetteEl.style.opacity = "0";
        this.sludgeVignetteEl.style.display = "none";
      }
    }
    if (this.lastHealVignetteVisible !== false) {
      this.lastHealVignetteVisible = false;
      if (this.healVignetteEl) {
        this.healVignetteEl.classList.toggle("active", false);
        this.healVignetteEl.style.opacity = "0";
        this.healVignetteEl.style.display = "none";
      }
    }
    if (this.lastBloodBucket !== 0) {
      this.lastBloodBucket = 0;
      if (this.bloodSpatterEl) {
        this.bloodSpatterEl.style.opacity = "0";
        this.bloodSpatterEl.style.display = "none";
      }
    }
    if (this.lastGrenadeHazardVisible !== false) {
      this.lastGrenadeHazardVisible = false;
      this.lastGrenadeHazardDist = -1;
      this.lastGrenadeHazardBearing = Number.NaN;
      this.lastGrenadeHazardFuseStep = -1;
      this.lastGrenadeHazardUrgent = null;
      this.grenadeHazardEl?.classList.toggle("visible", false);
    }
    if (this.lastHitArcVisible !== false) {
      this.lastHitArcVisible = false;
      this.lastHitArcOpacityBucket = 0;
      if (this.hitArcEl) {
        this.hitArcEl.style.display = "none";
        this.hitArcEl.style.opacity = "0";
      }
    }
    if (this.lastWorldPingVisible !== false) {
      this.lastWorldPingVisible = false;
      this.worldPingEl?.classList.toggle("visible", false);
    }
    if (this.lastCompassPingVisible !== false) {
      this.lastCompassPingVisible = false;
      this.compassPingPinEl?.classList.toggle("visible", false);
    }
    if (this.lastCompassReviveVisible !== false) {
      this.lastCompassReviveVisible = false;
      this.compassRevivePinEl?.classList.toggle("visible", false);
    }
    if (this.lastDownedOverlayVisible !== false) {
      this.lastDownedOverlayVisible = false;
      this.downedOverlayEl?.classList.toggle("visible", false);
    }
    if (this.lastPhaseBannerVisible !== false) {
      this.lastPhaseBannerVisible = false;
      this.phaseBannerEl?.classList.toggle("visible", false);
    }
    for (const slot of this.worldReviveSlots) {
      if (slot.lastVisible !== false) {
        slot.lastVisible = false;
        slot.el.classList.toggle("visible", false);
      }
    }
    if (this.lastSniperScopeVisible !== false) {
      this.lastSniperScopeVisible = false;
      this.sniperScopeEl?.classList.toggle("visible", false);
    }
    if (this.lastSkillCheckVisible !== false) {
      this.lastSkillCheckVisible = false;
      this.repairSkillCheckEl?.classList.toggle("visible", false);
    }
    if (this.lastFortCycleVisible !== false) {
      this.lastFortCycleVisible = false;
      this.fortCycleStripEl?.classList.toggle("visible", false);
    }
    for (const poi of this.compassPoiSlots) {
      if (poi.lastVisible !== false) {
        poi.lastVisible = false;
        poi.el.classList.toggle("visible", false);
      }
    }
    this.clearKillFeed();
  }

  private clearKillFeed(): void {
    for (const slot of this.killFeedRows) {
      if (slot.lastVisible !== false) {
        slot.lastVisible = false;
        slot.lastId = -1;
        slot.lastOpacityBucket = 0;
        slot.rowEl.style.display = "none";
        slot.rowEl.style.opacity = "0";
      }
    }
  }

  private updateKillFeed(entries: readonly KillFeedEntry[] | undefined): void {
    const list = entries ?? EMPTY_KILL_FEED;
    const total = list.length;
    for (let i = 0; i < this.killFeedRows.length; i += 1) {
      const slot = this.killFeedRows[i];
      if (!slot) continue;
      // Display newest entries at top, up to 3 persistent rows
      const entry = i < total ? list[total - 1 - i] : undefined;
      const safeTtl = entry && Number.isFinite(entry.ttlSec) ? entry.ttlSec : 0;
      const visible = entry !== undefined && safeTtl > 0;

      if (!visible) {
        if (slot.lastVisible !== false) {
          slot.lastVisible = false;
          slot.lastId = -1;
          slot.lastOpacityBucket = 0;
          slot.rowEl.style.display = "none";
          slot.rowEl.style.opacity = "0";
        }
        continue;
      }

      if (slot.lastVisible !== true) {
        slot.lastVisible = true;
        slot.rowEl.style.display = "flex";
      }

      if (
        entry.id !== slot.lastId ||
        entry.label !== slot.lastLabel ||
        entry.points !== slot.lastPoints ||
        entry.isHeadshot !== slot.lastHeadshot
      ) {
        slot.lastId = entry.id;
        if (entry.label !== slot.lastLabel) {
          slot.lastLabel = entry.label;
          slot.labelEl.textContent = entry.label;
        }
        if (entry.points !== slot.lastPoints) {
          slot.lastPoints = entry.points;
          slot.pointsEl.textContent = entry.points > 0 ? `+${String(entry.points)}` : "";
        }
        if (entry.isHeadshot !== slot.lastHeadshot) {
          slot.lastHeadshot = entry.isHeadshot;
          slot.rowEl.classList.toggle("headshot", entry.isHeadshot);
        }
      }

      const opacityBucket =
        safeTtl >= KILLFEED_FADE_SEC
          ? 10
          : Math.max(1, Math.min(10, Math.round((safeTtl / KILLFEED_FADE_SEC) * 10)));
      if (opacityBucket !== slot.lastOpacityBucket) {
        slot.lastOpacityBucket = opacityBucket;
        slot.rowEl.style.opacity = (opacityBucket / 10).toFixed(1);
      }
    }
  }

  /** Scrolls the compass tape. `yawRad` 0 faces +Z (north) and grows clockwise. */
  setHeading(yawRad: number): void {
    const turn = Math.PI * 2;
    const safeYaw = Number.isFinite(yawRad) ? ((yawRad % turn) + turn) % turn : 0;
    const offsetPx = -Math.round(((safeYaw * 180) / Math.PI) * COMPASS_PX_PER_DEG);
    if (offsetPx !== this.lastCompassTapePx) {
      this.lastCompassTapePx = offsetPx;
      if (this.compassTapeEl) {
        this.compassTapeEl.style.transform = `translateX(${String(offsetPx)}px)`;
      }
    }
  }

  /** Shakes the throwable counter: the player pressed throw with none left. */
  flashEmptyThrowable(): void {
    // Two identical animations under different names, so alternating them restarts the shake.
    this.emptyThrowableFlip = !this.emptyThrowableFlip;
    this.grenadePillEl?.classList.toggle("dry-a", this.emptyThrowableFlip);
    this.grenadePillEl?.classList.toggle("dry-b", !this.emptyThrowableFlip);
  }

  private updateCompass(bearingDeg: number, distanceM: number): void {
    const safeBearing = Number.isFinite(bearingDeg) ? bearingDeg : 0;
    const quantizedBearing = Math.round(safeBearing / 2) * 2 || 0;
    if (quantizedBearing !== this.lastCompassBearing) {
      this.lastCompassBearing = quantizedBearing;
      const clampedDeg = Math.max(-90, Math.min(90, quantizedBearing));
      const offsetPx = Math.round((clampedDeg / 90) * COMPASS_HALF_TRAVEL_PX);
      if (this.compassPinEl) {
        this.compassPinEl.style.transform = `translateX(${String(offsetPx)}px)`;
      }
      if (this.compassArrowEl) {
        this.compassArrowEl.style.transform = `rotate(${String(quantizedBearing)}deg)`;
      }
      this.compassChevLeftEl?.classList.toggle("visible", quantizedBearing < -68);
      this.compassChevRightEl?.classList.toggle("visible", quantizedBearing > 68);
    }

    const bearingLabel = formatBearingLabel(bearingDeg);
    if (distanceM !== this.lastCompassDist || bearingLabel !== this.lastCompassLabel) {
      this.lastCompassDist = distanceM;
      this.lastCompassLabel = bearingLabel;
      if (this.compassDistEl) {
        this.compassDistEl.textContent = `${String(distanceM)}m ${bearingLabel}`;
      }
    }
  }

  private updateHubLiveHud(snapshot: ToxicHudSnapshot, useXbox: boolean): void {
    if (snapshot.operationId !== this.lastHubOpId) {
      this.lastHubOpId = snapshot.operationId;
      const opSpec = OPERATION_SPECS[snapshot.operationId];
      if (this.hubOpChipEl) {
        this.hubOpChipEl.textContent = `${opSpec.code}: ${opSpec.name}`;
      }
    }

    const safeHits = Math.max(
      0,
      Math.floor(Number.isFinite(snapshot.rangeHits) ? snapshot.rangeHits : 0),
    );
    const safeHeads = Math.max(
      0,
      Math.floor(Number.isFinite(snapshot.rangeHeadshots) ? snapshot.rangeHeadshots : 0),
    );
    if (safeHits !== this.lastRangeHits || safeHeads !== this.lastRangeHeadshots) {
      this.lastRangeHits = safeHits;
      this.lastRangeHeadshots = safeHeads;
      this.rangeBadgeEl?.classList.toggle("visible", safeHits > 0);
      if (this.rangeStatsEl) {
        this.rangeStatsEl.textContent = `HITS: ${String(safeHits)} • HEADSHOTS: ${String(safeHeads)}`;
      }
    }

    this.updateCompass(snapshot.objectiveBearingDeg, snapshot.objectiveDistanceM);
    this.updateLiveHudCommon(snapshot, useXbox);
  }

  private updateBarracksOverlay(snapshot: ToxicHudSnapshot, useXbox: boolean): void {
    const p = snapshot.progress;
    const activeTab: BarracksTabId = snapshot.barracksTab ?? "play";
    const sludgite = Math.max(0, Math.floor(p.sludgite ?? 0));
    const activeClassLevel = getClassLevel(p, snapshot.classId);

    if (
      p.bestScore !== this.lastBarracksBestScore ||
      p.bestRank !== this.lastBarracksBestRank ||
      p.totalKills !== this.lastBarracksTotalKills ||
      p.missionsCompleted !== this.lastBarracksMissionsCompleted
    ) {
      this.lastBarracksBestScore = p.bestScore;
      this.lastBarracksBestRank = p.bestRank;
      this.lastBarracksTotalKills = p.totalKills;
      this.lastBarracksMissionsCompleted = p.missionsCompleted;
      if (this.barracksBestTopEl) {
        const rankLabel = p.bestRank ? `RANK ${p.bestRank}` : "UNRANKED";
        this.barracksBestTopEl.textContent = `BEST ${String(p.bestScore)} PTS • ${rankLabel}`;
      }
      if (this.barracksBestSubEl) {
        this.barracksBestSubEl.textContent = `${String(p.totalKills)} KILLS • ${String(p.missionsCompleted)} CLEARED`;
      }
    }

    if (sludgite !== this.lastBarracksSludgite) {
      this.lastBarracksSludgite = sludgite;
      if (this.barracksSludgiteEl) {
        this.barracksSludgiteEl.textContent = `◆ ${String(sludgite)} SLUDGITE`;
      }
    }

    if (activeTab !== this.lastBarracksTab) {
      this.lastBarracksTab = activeTab;
      for (const [tabId, tabBtn] of this.barracksTabBtns) {
        tabBtn.classList.toggle("active", tabId === activeTab);
      }
      for (const [tabId, panelEl] of this.barracksPanels) {
        panelEl.classList.toggle("visible", tabId === activeTab);
      }
    }

    // PLAY tab: Operations, Class Quick-Select, Vehicle Bay, Jukebox & Deploy CTA
    if (
      snapshot.operationId !== this.lastBarracksOpId ||
      snapshot.classId !== this.lastBarracksClassId ||
      snapshot.barracksFocusSection !== this.lastBarracksFocusSection ||
      snapshot.focusIndex !== this.lastBarracksFocusIndex
    ) {
      this.lastBarracksOpId = snapshot.operationId;
      this.lastBarracksClassId = snapshot.classId;
      this.lastBarracksFocusSection = snapshot.barracksFocusSection;
      this.lastBarracksFocusIndex = snapshot.focusIndex;

      if (this.barracksClassLvlEl) {
        const spec = CLASS_SPECS[snapshot.classId];
        this.barracksClassLvlEl.textContent = `${spec.name.toUpperCase()} LVL ${String(activeClassLevel)}`;
      }

      const isOpSection = activeTab === "play" && snapshot.barracksFocusSection === "operation";
      const isClassSection = activeTab === "play" && snapshot.barracksFocusSection === "class";
      const isDeploySection = activeTab === "play" && snapshot.barracksFocusSection === "deploy";
      const isJukeboxSection = activeTab === "play" && snapshot.barracksFocusSection === "jukebox";

      this.barracksOpSectionEl?.classList.toggle("focused", isOpSection);
      this.barracksClassSectionEl?.classList.toggle("focused", isClassSection);
      this.barracksJukeboxGroupEl?.classList.toggle("tc-focus-ring", isJukeboxSection);

      const focusedOpIdx = clampIndex(snapshot.focusIndex, OPERATION_ORDER.length);
      for (let i = 0; i < OPERATION_ORDER.length; i += 1) {
        const opId = OPERATION_ORDER[i];
        if (!opId) continue;
        const btn = this.barracksOpCards.get(opId);
        if (!btn) continue;
        const isSelected = opId === snapshot.operationId;
        const isFocused = isOpSection && i === focusedOpIdx;
        btn.classList.toggle("selected", isSelected);
        btn.classList.toggle("tc-focus-ring", isFocused);
      }

      const focusedClassIdx = clampIndex(snapshot.focusIndex, CLASS_ORDER.length);
      for (let i = 0; i < CLASS_ORDER.length; i += 1) {
        const classId = CLASS_ORDER[i];
        if (!classId) continue;
        const btn = this.barracksClassCards.get(classId);
        if (!btn) continue;
        const isSelected = classId === snapshot.classId;
        const isFocused = isClassSection && i === focusedClassIdx;
        btn.classList.toggle("selected", isSelected);
        btn.classList.toggle("tc-focus-ring", isFocused);
      }

      if (this.barracksDeployBtnEl) {
        this.barracksDeployBtnEl.classList.toggle("selected", isDeploySection);
        this.barracksDeployBtnEl.classList.toggle("tc-focus-ring", isDeploySection);
      }
    }

    const selectedVehicle: VehicleKind | "auto" =
      snapshot.selectedVehicle ?? p.selectedVehicle ?? "auto";
    if (selectedVehicle !== this.lastBarracksVehicle) {
      this.lastBarracksVehicle = selectedVehicle;
      for (const [vehId, btn] of this.barracksVehicleBtns) {
        btn.classList.toggle("selected", vehId === selectedVehicle);
      }
    }

    const jukeboxTrack = snapshot.jukeboxTrack ?? "hub";
    if (jukeboxTrack !== this.lastBarracksJukebox) {
      this.lastBarracksJukebox = jukeboxTrack;
      for (const [trackId, btn] of this.barracksJukeboxBtns) {
        btn.classList.toggle("selected", trackId === jukeboxTrack);
      }
    }

    // CLASS tab: XP bars + cobalt semicircular Lvl 1/5/10/15 SVG radial skill tree
    const activeMorphId: SkillMorphId = p.selectedMorphs?.[snapshot.classId] ?? "base";
    const classKey = `${activeTab}|${snapshot.classId}|${String(activeClassLevel)}|${activeMorphId}|${CLASS_ORDER.map((id) => `${String(p.classXp?.[id] ?? 0)}:${p.selectedMorphs?.[id] ?? "base"}`).join(",")}|${String(snapshot.focusIndex)}`;
    if (classKey !== this.lastBarracksClassKey) {
      this.lastBarracksClassKey = classKey;
      if (this.barracksClassLvlEl) {
        const spec = CLASS_SPECS[snapshot.classId];
        this.barracksClassLvlEl.textContent = `${spec.name.toUpperCase()} LVL ${String(activeClassLevel)}`;
      }
      for (const classId of CLASS_ORDER) {
        const row = this.barracksClassTreeRows.get(classId);
        if (!row) continue;
        const xp = Math.max(0, Math.floor(p.classXp?.[classId] ?? 0));
        const lvl = getClassLevel(p, classId);
        const xpFrac = (xp % CLASS_XP_PER_LEVEL) / CLASS_XP_PER_LEVEL;
        const morphId = p.selectedMorphs?.[classId] ?? "base";
        const morphSpec = SKILL_MORPH_SPECS.find(
          (spec) => spec.classId === classId && spec.id === morphId,
        );
        row.btn.classList.toggle("selected", classId === snapshot.classId);
        row.lvlEl.textContent = `LVL ${String(lvl)} • ${String(xp)} XP`;
        row.xpFillEl.style.transform = `scaleX(${xpFrac.toFixed(2)})`;
        row.morphEl.textContent = `ACTIVE: ${(morphSpec?.name ?? CLASS_SPECS[classId].skillName).toUpperCase()}`;
      }

      this.updateClassHero(snapshot.classId, activeTab === "class");

      // Highlight unlocked tier diamonds on the level track (Lvl 1, 5, 10, 15)
      const unlockThresholds: readonly number[] = [1, 5, 10, 15];
      for (let i = 0; i < this.barracksSkillTreeNodes.length; i += 1) {
        const node = this.barracksSkillTreeNodes[i];
        const reqLvl = unlockThresholds[i] ?? 1;
        if (!node) continue;
        const unlocked = activeClassLevel >= reqLvl;
        node.setAttribute("fill", unlocked ? (i === 3 ? "#F59E0B" : "#38BDF8") : "#0B1E4F");
        node.setAttribute("stroke", unlocked ? "#FFFFFF" : "rgba(147,197,253,0.45)");
      }

      // Populate 3 persistent morph cards for currently selected class
      const classMorphs = SKILL_MORPH_SPECS.filter((spec) => spec.classId === snapshot.classId);
      for (let i = 0; i < this.barracksMorphCards.length; i += 1) {
        const slot = this.barracksMorphCards[i];
        const spec = classMorphs[i];
        if (!slot || !spec) continue;
        const unlocked = isMorphUnlocked(p, spec.id);
        const selected = activeMorphId === spec.id;
        slot.classId = snapshot.classId;
        slot.morphId = spec.id;
        slot.unlocked = unlocked;
        slot.btn.dataset["morphId"] = spec.id;
        slot.btn.classList.toggle("selected", selected);
        slot.btn.classList.toggle("locked", !unlocked);
        slot.btn.classList.toggle("tc-focus-ring", activeTab === "class" && selected);
        slot.lvlEl.textContent = unlocked
          ? `LVL ${String(spec.unlockLevel)} • ${selected ? "EQUIPPED" : "UNLOCKED"}`
          : `LOCKED • LVL ${String(spec.unlockLevel)}`;
        slot.nameEl.textContent = spec.name;
        slot.descEl.textContent = spec.summary;
      }

      const mastered = activeClassLevel >= 15;
      this.barracksMasteryBadgeEl?.classList.toggle("locked", !mastered);
      if (this.barracksMasteryLvlEl) {
        this.barracksMasteryLvlEl.textContent = mastered ? "LVL 15 • ACTIVE" : "LOCKED • LVL 15";
      }
    }

    // LOADOUT tab: Primary / Secondary / Heavy / Melee / Throwable
    const loadout = p.selectedLoadout ?? DEFAULT_LOADOUT;
    const loadoutKey = `${activeTab}|${loadout.primary}|${loadout.secondary}|${loadout.heavy}|${loadout.melee}|${loadout.throwable}|${String(snapshot.focusIndex)}`;
    if (loadoutKey !== this.lastBarracksLoadoutKey) {
      this.lastBarracksLoadoutKey = loadoutKey;
      // Up/Down picks a row and Left/Right changes what is equipped in it, so the focused card is
      // always the equipped card of the focused row.
      const focusedSlot =
        LOADOUT_ROW_ORDER[clampIndex(snapshot.focusIndex, LOADOUT_ROW_ORDER.length)] ?? "primary";
      for (let i = 0; i < this.barracksLoadoutCards.length; i += 1) {
        const card = this.barracksLoadoutCards[i];
        if (!card) continue;
        const isSelected = loadout[card.slot] === card.value;
        card.btn.classList.toggle("selected", isSelected);
        card.btn.classList.toggle(
          "tc-focus-ring",
          activeTab === "loadout" && isSelected && card.slot === focusedSlot,
        );
      }
      if (activeTab === "loadout") {
        this.showLoadoutGear(focusedSlot, loadout, p);
      }
    }

    // ARMORY tab: Sludgite 5-tier rarity upgrades + stat delta previews
    const armoryKey = `${activeTab}|${String(sludgite)}|${ALL_WEAPON_IDS.map((id) => String(getWeaponTier(p, id))).join(",")}|${String(snapshot.focusIndex)}`;
    if (armoryKey !== this.lastBarracksArmoryKey) {
      this.lastBarracksArmoryKey = armoryKey;
      const focusedArmoryIdx = clampIndex(snapshot.focusIndex, this.barracksArmoryViews.length);
      for (let i = 0; i < this.barracksArmoryViews.length; i += 1) {
        const view = this.barracksArmoryViews[i];
        if (!view) continue;
        const spec = WEAPON_SPECS[view.weaponId];
        const tier = getWeaponTier(p, view.weaponId);
        const tierHex = WEAPON_RARITY_HEX[tier];
        const tierLabel = WEAPON_RARITY_LABELS[tier];
        const pips = tier > 0 ? ` ${"♦".repeat(tier)}` : "";
        const dmgNow = Math.round(spec.damage * WEAPON_RARITY_DAMAGE_MULT[tier]);
        const reloadNow = (spec.reloadSec * WEAPON_RARITY_RELOAD_MULT[tier]).toFixed(2);
        const cost = getWeaponUpgradeCost(tier);

        view.cardEl.style.borderLeftColor = tierHex;
        view.rarityEl.style.color = tierHex;
        view.rarityEl.textContent = `${tierLabel.toUpperCase()}${pips}`;

        if (cost !== null) {
          const nextTier = (tier + 1) as WeaponRarityTier;
          const dmgNext = Math.round(spec.damage * WEAPON_RARITY_DAMAGE_MULT[nextTier]);
          const reloadNext = (spec.reloadSec * WEAPON_RARITY_RELOAD_MULT[nextTier]).toFixed(2);
          view.deltaEl.textContent = `DMG ${String(dmgNow)} → ${String(dmgNext)}  •  RELOAD ${reloadNow}s → ${reloadNext}s`;
          const canAfford = sludgite >= cost;
          view.upgradeBtn.textContent = `UPGRADE • ◆ ${String(cost)}`;
          view.upgradeBtn.classList.toggle("disabled", !canAfford);
        } else {
          view.deltaEl.textContent = `MAX TIER • DMG ${String(dmgNow)} • RELOAD ${reloadNow}s`;
          view.upgradeBtn.textContent = "MAX LEGENDARY";
          view.upgradeBtn.classList.toggle("disabled", true);
        }

        view.upgradeBtn.classList.toggle(
          "tc-focus-ring",
          activeTab === "armory" && i === focusedArmoryIdx,
        );
        view.cardEl.classList.toggle("focused", activeTab === "armory" && i === focusedArmoryIdx);
      }
      const focusedWeapon = this.barracksArmoryViews[focusedArmoryIdx]?.weaponId;
      if (activeTab === "armory" && focusedWeapon) {
        const tier = getWeaponTier(p, focusedWeapon);
        this.showGear(
          this.barracksArmoryPreview,
          getWeaponSheet(focusedWeapon, tier, true),
          focusedWeapon,
          (doc) => buildWeaponSilhouetteSvg(doc, focusedWeapon),
          WEAPON_RARITY_HEX[tier],
        );
      }
    }

    // PERSONALIZATION tab: Visor Accent, Squad Patch Emblem, Vehicle Livery Trim & Live Merc Preview
    const pers = snapshot.personalization ?? DEFAULT_PERSONALIZATION;
    const persKey = `${activeTab}|${snapshot.classId}|${pers.visorAccent}|${pers.squadPatch}|${pers.vehicleLivery}|${String(snapshot.focusIndex)}`;
    if (persKey !== this.lastBarracksPersKey) {
      this.lastBarracksPersKey = persKey;
      const focusedRow = clampIndex(snapshot.focusIndex, 3);
      const rowSlots: readonly (keyof PersonalizationSelection)[] = [
        "visorAccent",
        "squadPatch",
        "vehicleLivery",
      ];
      const focusedSlot = rowSlots[focusedRow];
      for (const card of this.barracksPersonalizationCards) {
        const isSelected = pers[card.slot] === card.value;
        card.btn.classList.toggle("selected", isSelected);
        card.btn.classList.toggle(
          "tc-focus-ring",
          activeTab === "personalization" && card.slot === focusedSlot && isSelected,
        );
      }
      const accentMeta = VISOR_ACCENT_META[pers.visorAccent];
      const spec = CLASS_SPECS[snapshot.classId];
      if (this.barracksPersPreviewEl) {
        this.barracksPersPreviewEl.style.borderTopColor = accentMeta.hex;
      }
      if (this.barracksPersPortraitEl && this.barracksPersPatchEl) {
        const portraitKey = classIdToPortraitKey(snapshot.classId);
        this.barracksPersPortraitEl.style.borderColor = accentMeta.hex;
        if (activeTab === "personalization") {
          this.showArt(this.barracksPersPortraitEl, snapshot.classId, (doc) =>
            buildMercPortraitSvg(doc, portraitKey, 220),
          );
          this.barracksPersPortraitEl.appendChild(this.barracksPersPatchEl);
        }
        const doc = this.barracksPersPatchEl.ownerDocument;
        this.barracksPersPatchEl.textContent = "";
        this.barracksPersPatchEl.style.borderColor = accentMeta.hex;
        this.barracksPersPatchEl.appendChild(buildSquadPatchSvg(doc, pers.squadPatch, 52));
      }
      if (this.barracksPersNameEl) {
        this.barracksPersNameEl.textContent = `${spec.mercName.toUpperCase()} • ${spec.name.toUpperCase()}`;
      }
      if (this.barracksPersMetaEl) {
        this.barracksPersMetaEl.textContent = `${accentMeta.label} • ${SQUAD_PATCH_LABELS[pers.squadPatch]} • ${VEHICLE_LIVERY_LABELS[pers.vehicleLivery]}`;
      }
    }

    if (this.lastBarracksHintMode !== snapshot.inputMode) {
      this.lastBarracksHintMode = snapshot.inputMode;
      if (this.barracksTabLbEl) {
        const doc = this.barracksTabLbEl.ownerDocument;
        this.barracksTabLbEl.textContent = "";
        appendBindingBadge(doc, this.barracksTabLbEl, useXbox, "LB", "Shift", 16);
      }
      if (this.barracksTabRbEl) {
        const doc = this.barracksTabRbEl.ownerDocument;
        this.barracksTabRbEl.textContent = "";
        appendBindingBadge(doc, this.barracksTabRbEl, useXbox, "RB", "F", 16);
      }
      if (this.barracksHintsEl) {
        const doc = this.barracksHintsEl.ownerDocument;
        this.barracksHintsEl.textContent = "";
        if (useXbox) {
          appendInlineHintElements(
            doc,
            this.barracksHintsEl,
            [
              { glyph: "LB" },
              " / ",
              { glyph: "RB" },
              " Switch Tab   ",
              { glyph: "LS" },
              " / ",
              { glyph: "DPAD" },
              " Navigate   ",
              { glyph: "A" },
              " Select / Deploy   ",
              { glyph: "B" },
              " Close Terminal",
            ],
            { sizePx: 18, inline: true },
          );
        } else {
          this.appendKeyboardHintParts(doc, this.barracksHintsEl, [
            { key: "Shift / F" },
            " Switch Tab   ",
            { key: "W A S D" },
            " / ",
            { key: "Arrows" },
            " Navigate   ",
            { key: "Enter" },
            " / ",
            { key: "Click" },
            " Select / Deploy   ",
            { key: "Esc" },
            " Close Terminal",
          ]);
        }
      }
    }
  }

  /** Shows the Barracks accent colour and squad patch on the live HUD. */
  private updatePersonalization(personalization: PersonalizationSelection): void {
    if (personalization.visorAccent !== this.lastAccentId) {
      this.lastAccentId = personalization.visorAccent;
      if (this.root) {
        this.root.dataset["accent"] = personalization.visorAccent;
      }
    }
    if (personalization.squadPatch !== this.lastPatchId && this.classPatchEl) {
      this.lastPatchId = personalization.squadPatch;
      this.classPatchEl.textContent = "";
      this.classPatchEl.appendChild(
        buildSquadPatchSvg(this.classPatchEl.ownerDocument, personalization.squadPatch, 18),
      );
    }
  }

  private updateClassHero(classId: CommandoClassId, tabOpen: boolean): void {
    const hero = this.barracksClassHero;
    if (!hero) return;
    const spec = CLASS_SPECS[classId];
    hero.nameEl.textContent = `${spec.mercName} • ${spec.name}`;
    hero.roleEl.textContent = spec.roleTag;
    hero.skillEl.textContent = spec.skillSummary;
    hero.hpEl.textContent = `HP ${String(spec.maxHp)}`;
    hero.passiveEl.textContent = getClassPassiveChip(spec);
    hero.cooldownEl.textContent = `SKILL ${String(spec.skillCooldownSec)}s`;
    hero.artEl.style.borderBottomColor = spec.accentHex;
    if (tabOpen) {
      const portraitKey = classIdToPortraitKey(classId);
      this.showArt(hero.artEl, classId, (doc) => buildMercPortraitSvg(doc, portraitKey, 150));
    }
  }

  private showLoadoutGear(
    slot: keyof LoadoutSelection,
    loadout: LoadoutSelection,
    progress: ToxicHudSnapshot["progress"],
  ): void {
    const view = this.barracksLoadoutPreview;
    if (slot === "melee") {
      const melee = loadout.melee;
      const drawn = (doc: Document): Element => buildMeleeSvg(doc, melee);
      this.showGear(view, getMeleeSheet(melee), melee, drawn, "#cbd5e1");
      return;
    }
    if (slot === "throwable") {
      // The bait grenade is the frag body in game too. There is no molotov model to photograph.
      const kind = loadout.throwable;
      const artId = kind === "molotov" ? null : "frag";
      const drawn = (doc: Document): Element => buildThrowableSvg(doc, kind);
      this.showGear(view, getThrowableSheet(kind), artId, drawn, "#cbd5e1");
      return;
    }
    const weapon = loadout[slot];
    const tier = getWeaponTier(progress, weapon);
    this.showGear(
      view,
      getWeaponSheet(weapon, tier, false),
      weapon,
      (doc) => buildWeaponSilhouetteSvg(doc, weapon),
      WEAPON_RARITY_HEX[tier],
    );
  }

  private updateLockerOverlay(snapshot: ToxicHudSnapshot, useXbox: boolean): void {
    if (
      snapshot.classId !== this.lastLockerClassId ||
      snapshot.focusIndex !== this.lastLockerFocusIndex
    ) {
      this.lastLockerClassId = snapshot.classId;
      this.lastLockerFocusIndex = snapshot.focusIndex;

      const focusedIdx = clampIndex(snapshot.focusIndex, CLASS_ORDER.length);
      for (let i = 0; i < CLASS_ORDER.length; i += 1) {
        const classId = CLASS_ORDER[i];
        if (!classId) continue;
        const btn = this.lockerClassCards.get(classId);
        const equipped = this.lockerEquippedPills.get(classId);
        const isSelected = classId === snapshot.classId;
        const isFocused = i === focusedIdx;
        if (btn) {
          btn.classList.toggle("selected", isSelected);
          btn.classList.toggle("tc-focus-ring", isFocused);
        }
        equipped?.classList.toggle("visible", isSelected);
      }
    }

    if (this.lockerHintsEl && this.lastLockerHintMode !== snapshot.inputMode) {
      this.lastLockerHintMode = snapshot.inputMode;
      const doc = this.lockerHintsEl.ownerDocument;
      this.lockerHintsEl.textContent = "";
      if (useXbox) {
        appendInlineHintElements(
          doc,
          this.lockerHintsEl,
          [
            { glyph: "LS" },
            " / ",
            { glyph: "DPAD" },
            " Pick Class   ",
            { glyph: "A" },
            " Equip & Close   ",
            { glyph: "B" },
            " Back to Outpost",
          ],
          { sizePx: 18, inline: true },
        );
      } else {
        this.appendKeyboardHintParts(doc, this.lockerHintsEl, [
          { key: "A / D" },
          " / ",
          { key: "Arrows" },
          " Pick Class   ",
          { key: "Enter" },
          " / ",
          { key: "Click" },
          " Equip & Close   ",
          { key: "Esc" },
          " Back to Outpost",
        ]);
      }
    }
  }

  private updatePlayingHud(snapshot: ToxicHudSnapshot, useXbox: boolean): void {
    // Top-Right Compact Telemetry
    const elapsedFloor = Math.floor(Math.max(0, snapshot.stats.elapsedSec));
    if (snapshot.score !== this.lastScore) {
      this.lastScore = snapshot.score;
      if (this.scoreValEl) this.scoreValEl.textContent = String(snapshot.score);
    }
    if (snapshot.stats.kills !== this.lastKills) {
      this.lastKills = snapshot.stats.kills;
      if (this.killsValEl) this.killsValEl.textContent = String(snapshot.stats.kills);
    }
    if (snapshot.activeHordeCount !== this.lastHorde) {
      this.lastHorde = snapshot.activeHordeCount;
      if (this.hordeValEl) this.hordeValEl.textContent = String(snapshot.activeHordeCount);
    }
    if (elapsedFloor !== this.lastElapsedFloor) {
      this.lastElapsedFloor = elapsedFloor;
      if (this.timeValEl) this.timeValEl.textContent = formatMissionTime(elapsedFloor);
    }
    this.updateKillFeed(snapshot.killFeed);

    // Bottom-Left Inline Spare Parts
    const safeParts = Math.max(
      0,
      Math.floor(Number.isFinite(snapshot.spareParts) ? snapshot.spareParts : 0),
    );
    if (safeParts !== this.lastSpareParts) {
      this.lastSpareParts = safeParts;
      if (this.sparePartsValEl) {
        this.sparePartsValEl.textContent = `SPARE PARTS: ${String(safeParts)}`;
      }
      this.sparePartsBadgeEl?.classList.toggle("empty", safeParts <= 0);
    }

    // Top-Left Floating Objectives (decoupled from compass bearing so mouse look never rewrites text)
    if (snapshot.stage !== this.lastStage) {
      this.lastStage = snapshot.stage;
      if (this.stageTagEl) {
        this.stageTagEl.textContent = getStageTagText(snapshot.stage);
      }
    }
    if (snapshot.objectiveTitle !== this.lastObjTitle) {
      this.lastObjTitle = snapshot.objectiveTitle;
      if (this.objTitleEl) {
        this.objTitleEl.textContent = snapshot.objectiveTitle;
      }
    }
    if (snapshot.objectiveDetail !== this.lastObjDetail) {
      this.lastObjDetail = snapshot.objectiveDetail;
      if (this.objDetailEl) {
        this.objDetailEl.textContent = snapshot.objectiveDetail;
      }
    }

    // Top-Center Razor-Thin Hairline Compass + Sliding POI Icons + Sludge God Eye + Church Wave
    const showSniperScope = isSniperScopeVisible(snapshot);
    this.updateCompass(snapshot.objectiveBearingDeg, snapshot.objectiveDistanceM);
    this.updateCompassPois(snapshot.compassPois);
    this.updateSludgeEyeAndChurch(snapshot, showSniperScope);
    this.updateRepairSkillCheck(snapshot, useXbox);
    this.updateFortCycleStrip(snapshot, useXbox);

    // Centered Box-Free 1px Gold Hairline Phase Banner
    const phaseBanner = snapshot.phaseBanner ?? null;
    const showPhaseBanner = phaseBanner !== null && phaseBanner.remainingSec > 0;
    if (showPhaseBanner !== this.lastPhaseBannerVisible) {
      this.lastPhaseBannerVisible = showPhaseBanner;
      this.phaseBannerEl?.classList.toggle("visible", showPhaseBanner);
    }
    if (showPhaseBanner) {
      if (phaseBanner.title !== this.lastPhaseTitle) {
        this.lastPhaseTitle = phaseBanner.title;
        if (this.phaseTitleEl) this.phaseTitleEl.textContent = phaseBanner.title;
      }
      if (phaseBanner.subtitle !== this.lastPhaseSub) {
        this.lastPhaseSub = phaseBanner.subtitle;
        if (this.phaseSubEl) this.phaseSubEl.textContent = phaseBanner.subtitle;
      }
    }

    // 3-Row Squad Vitals Strip + Downed ECG Banner + Compass Revive Pin
    this.updateSquadVitals(snapshot.squadmates);

    // Player Downed Bleedout Countdown Overlay
    this.updatePlayerDownedOverlay(snapshot, useXbox);

    // Blast Gate Pull Progress
    const gatePct = Math.round(Math.max(0, Math.min(1, snapshot.blastGatePullRatio)) * 100);
    const showGateBar = !snapshot.blastGateOpen && gatePct > 0;
    if (showGateBar !== this.lastGateVisible || (showGateBar && gatePct !== this.lastGatePct)) {
      this.lastGateVisible = showGateBar;
      this.lastGatePct = showGateBar ? gatePct : 0;
      if (this.gateProgressEl) {
        this.gateProgressEl.classList.toggle("visible", showGateBar);
      }
      if (showGateBar) {
        if (this.gatePctEl) this.gatePctEl.textContent = `${String(gatePct)}%`;
        if (this.gateFillEl) {
          this.gateFillEl.style.transform = `scaleX(${(gatePct / 100).toFixed(2)})`;
        }
      }
    }

    // Compact Crimson Slob Boss Health Bar
    if (
      snapshot.bossVisible !== this.lastBossVisible ||
      (snapshot.bossVisible &&
        (snapshot.bossHp !== this.lastBossHp || snapshot.bossMaxHp !== this.lastBossMaxHp))
    ) {
      this.lastBossVisible = snapshot.bossVisible;
      this.lastBossHp = snapshot.bossHp;
      this.lastBossMaxHp = snapshot.bossMaxHp;
      this.bossBarEl?.classList.toggle("visible", snapshot.bossVisible);
      if (snapshot.bossVisible) {
        const ratio =
          snapshot.bossMaxHp > 0
            ? Math.max(0, Math.min(1, snapshot.bossHp / snapshot.bossMaxHp))
            : 0;
        if (this.bossHpEl) {
          this.bossHpEl.textContent = `${String(snapshot.bossHp)} / ${String(snapshot.bossMaxHp)}`;
        }
        if (this.bossFillEl) {
          this.bossFillEl.style.transform = `scaleX(${ratio.toFixed(3)})`;
        }
      }
    }

    // Slob Boss Attack Telegraph Warning Banner
    if (snapshot.bossTelegraph !== this.lastBossTelegraph) {
      this.lastBossTelegraph = snapshot.bossTelegraph;
      const showTelegraph = snapshot.bossTelegraph !== "none";
      if (this.bossTelegraphEl) {
        this.bossTelegraphEl.classList.toggle("visible", showTelegraph);
        this.bossTelegraphEl.dataset["telegraphKind"] = snapshot.bossTelegraph;
        this.bossTelegraphEl.textContent = getBossTelegraphText(snapshot.bossTelegraph);
      }
    }

    // Extraction Holdout Bar (decoupled so progress ticks never rewrite title/status DOM)
    const showExtract = snapshot.stage === "extraction";
    if (showExtract !== this.lastExtractVisible) {
      this.lastExtractVisible = showExtract;
      this.extractBarEl?.classList.toggle("visible", showExtract);
    }
    if (showExtract) {
      const extRemainCeil = Math.ceil(Math.max(0, snapshot.extractionRemainingSec));
      if (extRemainCeil !== this.lastExtractRemainCeil) {
        this.lastExtractRemainCeil = extRemainCeil;
        if (this.extractTitleEl) {
          this.extractTitleEl.textContent = `EXTRACTION CHOPPER • ${String(extRemainCeil)}s`;
        }
      }
      if (snapshot.extractionInside !== this.lastExtractInside) {
        this.lastExtractInside = snapshot.extractionInside;
        if (this.extractStatusEl) {
          this.extractStatusEl.textContent = snapshot.extractionInside
            ? "HOLDING HELIPAD"
            : "ENTER HELIPAD RING!";
          this.extractStatusEl.classList.toggle("inside", snapshot.extractionInside);
        }
      }
      const extProgressPct =
        snapshot.extractionTotalSec > 0
          ? Math.round(
              Math.max(
                0,
                Math.min(
                  1,
                  (snapshot.extractionTotalSec - snapshot.extractionRemainingSec) /
                    snapshot.extractionTotalSec,
                ),
              ) * 100,
            )
          : 0;
      if (extProgressPct !== this.lastExtractPct) {
        this.lastExtractPct = extProgressPct;
        if (this.extractFillEl) {
          this.extractFillEl.style.transform = `scaleX(${(extProgressPct / 100).toFixed(2)})`;
        }
      }
    }

    this.updateLiveHudCommon(snapshot, useXbox);
  }

  private updateLiveHudCommon(snapshot: ToxicHudSnapshot, useXbox: boolean): void {
    // Damage & Sludge Vignettes (hidden via display:none when opacity === 0)
    const dmgBucket = Math.min(20, Math.round(Math.max(0, snapshot.damageFlashSec) * 60));
    if (dmgBucket !== this.lastDamageBucket) {
      const firstWrite = this.lastDamageBucket < 0;
      const prevVisible = this.lastDamageBucket > 0;
      const nextVisible = dmgBucket > 0;
      this.lastDamageBucket = dmgBucket;
      if (this.damageVignetteEl) {
        const opacity = Math.min(1, dmgBucket / 20);
        this.damageVignetteEl.style.opacity = opacity > 0 ? opacity.toFixed(2) : "0";
        if (firstWrite || nextVisible !== prevVisible) {
          this.damageVignetteEl.style.display = nextVisible ? "block" : "none";
        }
      }
    }

    const rawCoating =
      snapshot.sludgeCoating !== undefined
        ? snapshot.sludgeCoating
        : snapshot.sludgeContamination / 100;
    // Inside a cocoon the player sees out through tar, whatever the contamination meter says.
    const safeCoating =
      snapshot.cocooned === true
        ? 1
        : Number.isFinite(rawCoating)
          ? Math.max(0, Math.min(1, rawCoating))
          : 0;
    const sludgeBucket =
      safeCoating <= 0.005 ? 0 : Math.min(20, Math.max(1, Math.round(safeCoating * 20)));
    if (sludgeBucket !== this.lastSludgeBucket) {
      const firstWrite = this.lastSludgeBucket < 0;
      const prevVisible = this.lastSludgeBucket > 0;
      const nextVisible = sludgeBucket > 0;
      this.lastSludgeBucket = sludgeBucket;
      if (this.sludgeVignetteEl) {
        const opacity = sludgeBucket > 0 ? Math.min(0.88, 0.16 + (sludgeBucket / 20) * 0.72) : 0;
        this.sludgeVignetteEl.style.opacity = opacity > 0 ? opacity.toFixed(2) : "0";
        if (firstWrite || nextVisible !== prevVisible) {
          this.sludgeVignetteEl.style.display = nextVisible ? "block" : "none";
        }
      }
    }

    const showHeal = snapshot.isHealingVignette === true;
    if (showHeal !== this.lastHealVignetteVisible) {
      this.lastHealVignetteVisible = showHeal;
      if (this.healVignetteEl) {
        this.healVignetteEl.classList.toggle("active", showHeal);
        this.healVignetteEl.style.opacity = showHeal ? "1" : "0";
        this.healVignetteEl.style.display = showHeal ? "block" : "none";
      }
    }

    // Screen-Edge Blood: a pre-painted bitmap, so fades only change opacity
    const rawBlood = snapshot.screenBloodIntensity ?? 0;
    const hitBlood = Number.isFinite(rawBlood) ? Math.max(0, Math.min(1, rawBlood)) : 0;
    const safeBlood = Math.max(hitBlood, getLowHealthBlood(snapshot));
    const bloodBucket = snapshot.isPaused ? 0 : Math.min(25, Math.round(safeBlood * 25));
    const rawSeed = snapshot.screenBloodSeed ?? 0;
    const bloodSeed = Number.isFinite(rawSeed) ? Math.max(0, Math.floor(rawSeed)) : 0;
    if (bloodBucket !== this.lastBloodBucket) {
      const firstWrite = this.lastBloodBucket < 0;
      const prevVisible = this.lastBloodBucket > 0;
      const nextVisible = bloodBucket > 0;
      this.lastBloodBucket = bloodBucket;
      if (this.bloodSpatterEl) {
        const opacity = Math.min(0.92, (bloodBucket / 25) * 0.92);
        this.bloodSpatterEl.style.opacity = opacity > 0 ? opacity.toFixed(2) : "0";
        if (firstWrite || nextVisible !== prevVisible) {
          this.bloodSpatterEl.style.display = nextVisible ? "block" : "none";
        }
      }
    }

    if (bloodBucket > 0 && bloodSeed !== this.lastBloodSeed) {
      this.lastBloodSeed = bloodSeed;
      if (this.bloodSpatterEl) {
        // Mirroring the one bitmap gives four variants without repainting anything.
        const flipX = bloodSeed % 2 === 1 ? -1 : 1;
        const flipY = Math.floor(bloodSeed / 2) % 2 === 1 ? -1 : 1;
        this.bloodSpatterEl.style.transform = `scale(${String(flipX)}, ${String(flipY)})`;
      }
    }

    // Radio / Toast Banner (cleanly cleared when null or subtitles disabled) + compact speaker portrait SVG
    const subtitlesOn = snapshot.subtitlesEnabled ?? snapshot.progress.subtitlesEnabled ?? true;
    const hasRadio = snapshot.radio !== null && subtitlesOn;
    const radioSpeaker = snapshot.radio ? snapshot.radio.speaker : "";
    const radioText = snapshot.radio ? snapshot.radio.text : "";
    if (
      hasRadio !== this.lastRadioPresent ||
      radioSpeaker !== this.lastRadioSpeaker ||
      radioText !== this.lastRadioText
    ) {
      this.lastRadioPresent = hasRadio;
      this.lastRadioSpeaker = radioSpeaker;
      this.lastRadioText = radioText;
      if (this.radioBannerEl) {
        this.radioBannerEl.classList.toggle("visible", hasRadio);
      }
      if (hasRadio && this.radioPortraitEl) {
        const portraitKey = resolveSpeakerPortraitKey(radioSpeaker);
        if (portraitKey !== this.lastRadioPortraitKey) {
          this.lastRadioPortraitKey = portraitKey;
          this.radioPortraitEl.dataset["portrait"] = portraitKey;
          this.radioPortraitEl.textContent = "";
          this.radioPortraitEl.appendChild(
            buildMercPortraitSvg(this.radioPortraitEl.ownerDocument, portraitKey, 28),
          );
        }
      }
      if (this.radioSpeakerEl) this.radioSpeakerEl.textContent = radioSpeaker;
      if (this.radioTextEl) this.radioTextEl.textContent = radioText;
    }

    // Sliding Cyan Ping Compass Pin + Projected Vertical Cyan World Ping Marker + World Revive Diamonds
    this.updatePingAndWorldMarkers(snapshot);

    // Directional Red Damage Hit-Arc around center crosshair
    this.updateHitArc(snapshot.hitIndicator);

    // MK110 Sniper Full Circular Glass Scope + Live Digital Rangefinder
    const showSniperScope = isSniperScopeVisible(snapshot);
    if (showSniperScope !== this.lastSniperScopeVisible) {
      this.lastSniperScopeVisible = showSniperScope;
      this.sniperScopeEl?.classList.toggle("visible", showSniperScope);
      if (this.crosshairEl) {
        this.crosshairEl.style.display = showSniperScope ? "none" : "block";
      }
    }
    if (showSniperScope) {
      const rangeM = Math.max(0, Math.round(snapshot.sniperRangeM ?? 0));
      if (rangeM !== this.lastSniperRangeM) {
        this.lastSniperRangeM = rangeM;
        if (this.sniperRangeEl) {
          this.sniperRangeEl.textContent = `${String(rangeM)}m`;
        }
      }
    }

    // Compact live status chips (Snared / Crouch / Carrying Fuel Can)
    const isSnared = snapshot.snared === true;
    if (isSnared !== this.lastSnaredVisible) {
      this.lastSnaredVisible = isSnared;
      this.snaredChipEl?.classList.toggle("visible", isSnared);
    }
    const isCrouching =
      snapshot.crouching === true && !snapshot.inVehicle && snapshot.downed !== true;
    if (isCrouching !== this.lastCrouchVisible) {
      this.lastCrouchVisible = isCrouching;
      this.crouchChipEl?.classList.toggle("visible", isCrouching);
    }
    const hasFuelCan = snapshot.carryingFuelCan === true;
    if (hasFuelCan !== this.lastFuelCanVisible) {
      this.lastFuelCanVisible = hasFuelCan;
      this.fuelCanChipEl?.classList.toggle("visible", hasFuelCan);
    }

    // Center Crosshair (adaptive weapon reticle + melee flash) & Hitmarker
    const adsBucket = Math.round(Math.max(0, Math.min(1, snapshot.adsBlend)) * 10);
    const meleeActive = !snapshot.inVehicle && snapshot.meleeSwingActive === true;
    if (
      snapshot.inVehicle !== this.lastChInVehicle ||
      (!snapshot.inVehicle && snapshot.activeWeapon !== this.lastChWeapon) ||
      adsBucket !== this.lastChAdsBucket ||
      meleeActive !== this.lastChMeleeActive
    ) {
      this.lastChInVehicle = snapshot.inVehicle;
      this.lastChWeapon = snapshot.activeWeapon;
      this.lastChAdsBucket = adsBucket;
      this.lastChMeleeActive = meleeActive;
      if (this.crosshairEl) {
        const isShotgun = !snapshot.inVehicle && snapshot.activeWeapon === "holo-shotgun";
        const isFlamer = !snapshot.inVehicle && snapshot.activeWeapon === "flamethrower";
        const isHoloOpticWeapon =
          !snapshot.inVehicle && WEAPONS_WITH_SIGHT_RETICLE.has(snapshot.activeWeapon);
        const baseScale = snapshot.inVehicle ? 1.15 : isShotgun ? 1.25 : isFlamer ? 1.35 : 1;
        // Only the optics that draw their own reticle need the drawn one to shrink out of the way.
        const adsShrink = isHoloOpticWeapon ? 0.42 : 0;
        const scale = Math.max(0.55, baseScale * (1 - (adsBucket / 10) * adsShrink));
        this.crosshairEl.style.transform = `scale(${scale.toFixed(2)})`;
        this.crosshairEl.classList.toggle("ads", !snapshot.inVehicle && adsBucket >= 4);
        this.crosshairEl.classList.toggle("ads-holo", isHoloOpticWeapon && adsBucket >= 6);
        this.crosshairEl.classList.toggle("vehicle", snapshot.inVehicle);
        this.crosshairEl.classList.toggle("reticle-shotgun", isShotgun);
        this.crosshairEl.classList.toggle("reticle-flamer", isFlamer);
        this.crosshairEl.classList.toggle("melee-active", meleeActive);
        this.crosshairEl.dataset["reticle"] = snapshot.inVehicle
          ? "vehicle"
          : isShotgun
            ? "shotgun"
            : isFlamer
              ? "flamer"
              : "rifle";
      }
    }

    const hitVisible = snapshot.hitMarkerSec > 0;
    const resolvedHitKind: HitMarkerKind =
      snapshot.hitMarkerKind ?? (snapshot.hitMarkerCrit ? "crit" : "hit");
    const hitState: 0 | 1 | 2 | 3 | 4 = !hitVisible
      ? 0
      : resolvedHitKind === "kill"
        ? snapshot.hitMarkerCrit
          ? 4
          : 3
        : resolvedHitKind === "crit" || snapshot.hitMarkerCrit
          ? 2
          : 1;
    if (hitState !== this.lastHitState) {
      this.lastHitState = hitState;
      if (this.hitmarkerEl) {
        const isCrit = hitState === 2 || hitState === 4;
        const isKill = hitState === 3 || hitState === 4;
        this.hitmarkerEl.classList.toggle("visible", hitState !== 0);
        this.hitmarkerEl.classList.toggle("crit", isCrit);
        this.hitmarkerEl.classList.toggle("kill", isKill);
        this.hitmarkerEl.dataset["hitKind"] =
          hitState === 0 ? "none" : isKill ? "kill" : isCrit ? "crit" : "hit";
        this.hitmarkerEl.style.color = isKill ? "#EF4444" : isCrit ? "#F5B82E" : "#FFFFFF";
      }
    }

    // Live Grenade Proximity Crimson Diamond Indicator (zero per-frame DOM churn)
    const hazard = snapshot.grenadeHazard ?? null;
    const showHazard = hazard !== null;
    if (showHazard !== this.lastGrenadeHazardVisible) {
      this.lastGrenadeHazardVisible = showHazard;
      this.grenadeHazardEl?.classList.toggle("visible", showHazard);
      if (!showHazard) {
        this.lastGrenadeHazardDist = -1;
        this.lastGrenadeHazardBearing = Number.NaN;
        this.lastGrenadeHazardFuseStep = -1;
        this.lastGrenadeHazardUrgent = null;
      }
    }
    if (showHazard) {
      const distM = Math.max(
        0,
        Math.round(Number.isFinite(hazard.distanceM) ? hazard.distanceM : 0),
      );
      if (distM !== this.lastGrenadeHazardDist) {
        this.lastGrenadeHazardDist = distM;
        if (this.grenadeHazardDistEl) {
          this.grenadeHazardDistEl.textContent = `${String(distM)}M`;
        }
      }

      const safeBearing = Number.isFinite(hazard.bearingDeg) ? hazard.bearingDeg : 0;
      const bearingStep = Math.round(safeBearing / 6) * 6 || 0;
      const safeFuse = Number.isFinite(hazard.fuseRatio)
        ? Math.max(0, Math.min(1, hazard.fuseRatio))
        : 0;
      const fuseStep = Math.round(safeFuse * 20);
      const bearingChanged = bearingStep !== this.lastGrenadeHazardBearing;
      const fuseChanged = fuseStep !== this.lastGrenadeHazardFuseStep;

      if (bearingChanged || fuseChanged) {
        this.lastGrenadeHazardBearing = bearingStep;
        this.lastGrenadeHazardFuseStep = fuseStep;
        if (this.grenadeHazardEl) {
          const clampedBearing = Math.max(-90, Math.min(90, bearingStep));
          const offsetPx = Math.round((clampedBearing / 90) * 64);
          const fuseNorm = fuseStep / 20;
          const pulseWave = Math.sin(fuseNorm * Math.PI * 6) * 0.5 + 0.5;
          const scale = 0.96 + fuseNorm * 0.14 + pulseWave * 0.08 * fuseNorm;
          this.grenadeHazardEl.style.transform = `translateX(${String(offsetPx)}px) scale(${scale.toFixed(2)})`;
        }
        if (bearingChanged && this.grenadeHazardDirEl) {
          const showDir = Math.abs(bearingStep) > 18;
          this.grenadeHazardDirEl.classList.toggle("visible", showDir);
          if (showDir) {
            this.grenadeHazardDirEl.style.transform = `rotate(${String(bearingStep)}deg)`;
          }
        }
      }

      const urgent = fuseStep >= 13;
      if (urgent !== this.lastGrenadeHazardUrgent) {
        this.lastGrenadeHazardUrgent = urgent;
        this.grenadeHazardEl?.classList.toggle("urgent", urgent);
      }
    }

    // Box-Free Circular Hold-to-Interact Context Prompt (zero per-frame DOM churn)
    const promptVisible = snapshot.prompt !== null;
    const promptKind = snapshot.prompt ? snapshot.prompt.kind : null;
    const promptLabel = snapshot.prompt ? snapshot.prompt.label : "";

    if (promptVisible !== this.lastPromptVisible) {
      this.lastPromptVisible = promptVisible;
      this.promptPillEl?.classList.toggle("visible", promptVisible);
    }

    if (
      promptKind !== this.lastPromptKind ||
      (promptKind !== null && snapshot.inputMode !== this.lastPromptInputMode)
    ) {
      const kindChanged = promptKind !== this.lastPromptKind;
      this.lastPromptKind = promptKind;
      this.lastPromptInputMode = snapshot.inputMode;
      if (this.promptPillEl && kindChanged) {
        if (promptKind !== null) {
          const binding = getPromptBinding(promptKind);
          this.promptPillEl.classList.toggle("winch", binding.variant === "winch");
          this.promptPillEl.classList.toggle("hub", binding.variant === "hub");
          this.promptPillEl.classList.toggle("fortification", binding.variant === "fortification");
        } else {
          this.promptPillEl.classList.toggle("winch", false);
          this.promptPillEl.classList.toggle("hub", false);
          this.promptPillEl.classList.toggle("fortification", false);
        }
      }
      if (this.promptBadgeSlotEl) {
        this.promptBadgeSlotEl.textContent = "";
        if (promptKind !== null) {
          const binding = getPromptBinding(promptKind);
          appendCircularPromptBadge(
            this.promptBadgeSlotEl.ownerDocument,
            this.promptBadgeSlotEl,
            useXbox,
            binding.glyph,
            binding.keyLabel,
          );
        }
      }
    }

    if (promptLabel !== this.lastPromptLabel) {
      this.lastPromptLabel = promptLabel;
      if (this.promptLabelEl) {
        this.promptLabelEl.textContent = promptLabel;
      }
    }

    const rawHoldDuration = snapshot.interactHoldDurationSec ?? 0;
    const isHoldPrompt = promptVisible && Number.isFinite(rawHoldDuration) && rawHoldDuration > 0;
    if (isHoldPrompt !== this.lastPromptIsHold) {
      this.lastPromptIsHold = isHoldPrompt;
      this.promptRingSvgEl?.classList.toggle("visible", isHoldPrompt);
    }

    const rawHoldProgress = isHoldPrompt ? (snapshot.interactHoldProgress ?? 0) : 0;
    const clampedHold = Number.isFinite(rawHoldProgress)
      ? Math.max(0, Math.min(1, rawHoldProgress))
      : 0;
    const holdStep = Math.round(clampedHold * 200);
    if (holdStep !== this.lastPromptHoldStep) {
      this.lastPromptHoldStep = holdStep;
      if (this.promptHoldArcEl) {
        const dashOffset = (PROMPT_RING_CIRCUMFERENCE * (1 - holdStep / 200)).toFixed(2);
        this.promptHoldArcEl.style.strokeDashoffset = dashOffset;
        this.promptHoldArcEl.setAttribute("stroke-dashoffset", dashOffset);
      }
    }

    // Bottom-Left Compact Vitals & Maverick Vehicle Telemetry
    this.updateVitalsAndVehicle(snapshot, useXbox);

    // Bottom-Right Weapons Stack & Vehicle Controls
    this.updateWeaponsPanel(snapshot, useXbox);
  }

  private updateSquadVitals(squadmates: readonly SquadmateHudEntry[] | undefined): void {
    const list = squadmates ?? EMPTY_SQUADMATES;
    const showStrip = list.length > 0;
    if (showStrip !== this.lastSquadStripVisible) {
      this.lastSquadStripVisible = showStrip;
      this.squadVitalsEl?.classList.toggle("visible", showStrip);
    }

    let nearestDowned: SquadmateHudEntry | null = null;
    for (let i = 0; i < this.squadRows.length; i += 1) {
      const slot = this.squadRows[i];
      if (!slot) continue;
      const mate = i < list.length ? list[i] : undefined;
      const visible = mate !== undefined;
      if (visible !== slot.lastVisible) {
        slot.lastVisible = visible;
        slot.rowEl.classList.toggle("visible", visible);
      }
      if (!mate) continue;

      if (mate.downed && (!nearestDowned || mate.distanceM < nearestDowned.distanceM)) {
        nearestDowned = mate;
      }

      if (mate.classId !== slot.lastClassId) {
        slot.lastClassId = mate.classId;
        const doc = slot.rowEl.ownerDocument;
        slot.portraitEl.textContent = "";
        slot.portraitEl.appendChild(
          buildMercPortraitSvg(doc, classIdToPortraitKey(mate.classId), 26),
        );
        slot.miniEmblemEl.textContent = "";
        slot.miniEmblemEl.appendChild(buildClassIconSvg(doc, mate.classId, 10));
      }

      if (mate.mercName !== slot.lastMercName) {
        slot.lastMercName = mate.mercName;
        slot.nameTextEl.textContent = mate.mercName;
      }

      if (mate.downed !== slot.lastDowned) {
        slot.lastDowned = mate.downed;
        slot.rowEl.classList.toggle("downed", mate.downed);
        slot.rowEl.dataset["squadDowned"] = mate.downed ? "true" : "false";
      }

      if (mate.downed) {
        const revPct = Math.round(Math.max(0, Math.min(1, mate.reviveProgress)) * 100);
        const bleedCeil = Math.ceil(Math.max(0, mate.bleedoutSec));
        const downedLabel = revPct > 0 ? `REV ${String(revPct)}%` : `${String(bleedCeil)}s`;
        if (downedLabel !== slot.lastDownedLabel) {
          slot.lastDownedLabel = downedLabel;
          slot.downedTagEl.textContent = downedLabel;
        }
      } else {
        const hpRatio = mate.maxHp > 0 ? Math.max(0, Math.min(1, mate.hp / mate.maxHp)) : 0;
        const hpStep = Math.round(hpRatio * 100);
        if (hpStep !== slot.lastHpRatioStep) {
          slot.lastHpRatioStep = hpStep;
          slot.hpFillEl.style.transform = `scaleX(${(hpStep / 100).toFixed(2)})`;
        }
        const hpTier: "high" | "mid" | "low" =
          hpRatio <= 0.25 ? "low" : hpRatio <= 0.6 ? "mid" : "high";
        if (hpTier !== slot.lastHpTier) {
          slot.lastHpTier = hpTier;
          slot.hpFillEl.classList.toggle("mid", hpTier === "mid");
          slot.hpFillEl.classList.toggle("low", hpTier === "low");
        }
        if (mate.spareParts !== slot.lastSpareParts) {
          slot.lastSpareParts = mate.spareParts;
          slot.partsValEl.textContent = String(mate.spareParts);
        }
        if (mate.medkits !== slot.lastMedkits) {
          slot.lastMedkits = mate.medkits;
          slot.medkitsValEl.textContent = String(mate.medkits);
        }
        if (mate.skillReady !== slot.lastSkillReady) {
          slot.lastSkillReady = mate.skillReady;
          slot.skillDiamondEl.classList.toggle("ready", mate.skillReady);
          slot.skillDiamondEl.dataset["squadSkillReady"] = mate.skillReady ? "true" : "false";
        }
      }
    }

    // Sliding White Skull Revive Pin on top-center hairline compass
    const showCompassRevive = nearestDowned !== null;
    if (showCompassRevive !== this.lastCompassReviveVisible) {
      this.lastCompassReviveVisible = showCompassRevive;
      this.compassRevivePinEl?.classList.toggle("visible", showCompassRevive);
    }
    if (nearestDowned) {
      const safeBearing = Number.isFinite(nearestDowned.bearingDeg) ? nearestDowned.bearingDeg : 0;
      const quantized = Math.round(safeBearing / 2) * 2 || 0;
      if (quantized !== this.lastCompassReviveBearing) {
        this.lastCompassReviveBearing = quantized;
        const clamped = Math.max(-90, Math.min(90, quantized));
        const offsetPx = Math.round((clamped / 90) * COMPASS_HALF_TRAVEL_PX);
        if (this.compassRevivePinEl) {
          this.compassRevivePinEl.style.transform = `translateX(${String(offsetPx)}px)`;
        }
      }
      const dist = Math.max(0, Math.round(nearestDowned.distanceM));
      if (dist !== this.lastCompassReviveDist) {
        this.lastCompassReviveDist = dist;
        if (this.compassReviveDistEl) {
          this.compassReviveDistEl.textContent = `${String(dist)}m`;
        }
      }
    }
  }

  private updatePingAndWorldMarkers(snapshot: ToxicHudSnapshot): void {
    // 1. Sliding Cyan ◆ Ping pin on top-center hairline compass
    const ping = snapshot.activePing ?? null;
    const showCompassPing = ping !== null;
    if (showCompassPing !== this.lastCompassPingVisible) {
      this.lastCompassPingVisible = showCompassPing;
      this.compassPingPinEl?.classList.toggle("visible", showCompassPing);
    }
    if (ping) {
      const safeBearing = Number.isFinite(ping.bearingDeg) ? ping.bearingDeg : 0;
      const quantized = Math.round(safeBearing / 2) * 2 || 0;
      if (quantized !== this.lastCompassPingBearing) {
        this.lastCompassPingBearing = quantized;
        const clamped = Math.max(-90, Math.min(90, quantized));
        const offsetPx = Math.round((clamped / 90) * COMPASS_HALF_TRAVEL_PX);
        if (this.compassPingPinEl) {
          this.compassPingPinEl.style.transform = `translateX(${String(offsetPx)}px)`;
        }
      }
      const dist = Math.max(0, Math.round(ping.distanceM));
      if (dist !== this.lastCompassPingDist) {
        this.lastCompassPingDist = dist;
        if (this.compassPingDistEl) {
          this.compassPingDistEl.textContent = `${String(dist)}m`;
        }
      }
    }

    // 2. Projected Vertical Cyan World Ping Marker (21m ▼)
    const screenPing = snapshot.screenPingMarker ?? null;
    const showWorldPing = screenPing !== null && screenPing.visible;
    if (showWorldPing !== this.lastWorldPingVisible) {
      this.lastWorldPingVisible = showWorldPing;
      this.worldPingEl?.classList.toggle("visible", showWorldPing);
    }
    if (showWorldPing) {
      const px = Math.round(Math.max(0.04, Math.min(0.96, screenPing.screenX)) * LOGICAL_W);
      let py = Math.round(Math.max(0.08, Math.min(0.88, screenPing.screenY)) * LOGICAL_H);
      // Keep projected world ping cleanly clear of top-center boss/phase/extraction banners
      // (.tc-world-ping uses margin-top: -46px, so its top text edge sits at py - 46)
      if (px >= 360 && px <= 920) {
        const hasPhaseBanner =
          snapshot.phaseBanner !== null &&
          snapshot.phaseBanner !== undefined &&
          snapshot.phaseBanner.remainingSec > 0;
        const hasBossBar = snapshot.bossVisible;
        const hasBossTelegraph = hasBossBar && snapshot.bossTelegraph !== "none";
        const hasExtractBar = snapshot.stage === "extraction";
        if (hasBossBar || hasPhaseBanner || hasExtractBar) {
          let topCenterBottom = 82;
          if (hasPhaseBanner) topCenterBottom += 66;
          if (hasBossBar) topCenterBottom += 66;
          if (hasBossTelegraph) topCenterBottom += 38;
          if (hasExtractBar) topCenterBottom += 60;
          const minClearPy = Math.max(146, topCenterBottom + 52);
          if (py < minClearPy) {
            py = minClearPy;
          }
        }
      }
      if (px !== this.lastWorldPingX || py !== this.lastWorldPingY) {
        this.lastWorldPingX = px;
        this.lastWorldPingY = py;
        if (this.worldPingEl) {
          this.worldPingEl.style.transform = `translate3d(${String(px)}px, ${String(py)}px, 0)`;
        }
      }
      const dist = Math.max(0, Math.round(screenPing.distanceM));
      if (dist !== this.lastWorldPingDist) {
        this.lastWorldPingDist = dist;
        if (this.worldPingDistEl) {
          this.worldPingDistEl.textContent = `${String(dist)}m ▼`;
        }
      }
    }

    // 3. Projected World-Space Revive Diamonds (87m)
    const revMarkers = snapshot.screenReviveMarkers ?? EMPTY_REVIVE_MARKERS;
    for (let i = 0; i < this.worldReviveSlots.length; i += 1) {
      const slot = this.worldReviveSlots[i];
      if (!slot) continue;
      const marker = i < revMarkers.length ? revMarkers[i] : undefined;
      const visible = marker !== undefined && marker.visible;
      if (visible !== slot.lastVisible) {
        slot.lastVisible = visible;
        slot.el.classList.toggle("visible", visible);
      }
      if (!visible) continue;
      const px = Math.round(Math.max(0.04, Math.min(0.96, marker.screenX)) * LOGICAL_W);
      const py = Math.round(Math.max(0.08, Math.min(0.88, marker.screenY)) * LOGICAL_H);
      if (px !== slot.lastX || py !== slot.lastY) {
        slot.lastX = px;
        slot.lastY = py;
        slot.el.style.transform = `translate3d(${String(px)}px, ${String(py)}px, 0)`;
      }
      const dist = Math.max(0, Math.round(marker.distanceM));
      if (dist !== slot.lastDist) {
        slot.lastDist = dist;
        slot.distEl.textContent = `${String(dist)}m`;
      }
    }
  }

  private updateHitArc(hitIndicator: ToxicHudSnapshot["hitIndicator"]): void {
    const rawIntensity = hitIndicator?.intensity ?? 0;
    const safeIntensity = Number.isFinite(rawIntensity)
      ? Math.max(0, Math.min(1, rawIntensity))
      : 0;
    const opacityBucket = Math.round(safeIntensity * 20);
    const visible = hitIndicator !== null && hitIndicator !== undefined && opacityBucket > 0;

    if (visible !== this.lastHitArcVisible) {
      this.lastHitArcVisible = visible;
      if (this.hitArcEl) {
        this.hitArcEl.style.display = visible ? "block" : "none";
        if (!visible) {
          this.hitArcEl.style.opacity = "0";
          this.lastHitArcOpacityBucket = 0;
        }
      }
    }
    if (!visible || !this.hitArcEl) {
      return;
    }

    if (opacityBucket !== this.lastHitArcOpacityBucket) {
      this.lastHitArcOpacityBucket = opacityBucket;
      this.hitArcEl.style.opacity = (opacityBucket / 20).toFixed(2);
    }

    const safeBearing = Number.isFinite(hitIndicator.bearingDeg) ? hitIndicator.bearingDeg : 0;
    const quantizedDeg = Math.round(safeBearing / 3) * 3 || 0;
    if (quantizedDeg !== this.lastHitArcBearing) {
      this.lastHitArcBearing = quantizedDeg;
      this.hitArcEl.style.transform = `rotate(${String(quantizedDeg)}deg)`;
      this.hitArcEl.dataset["bearingDeg"] = String(quantizedDeg);
    }
  }

  private updatePlayerDownedOverlay(snapshot: ToxicHudSnapshot, useXbox: boolean): void {
    const showDowned = snapshot.downed === true && snapshot.mode === "playing";
    if (showDowned !== this.lastDownedOverlayVisible) {
      this.lastDownedOverlayVisible = showDowned;
      this.downedOverlayEl?.classList.toggle("visible", showDowned);
      this.crosshairEl?.classList.toggle("downed", showDowned);
    }
    if (!showDowned) {
      return;
    }

    const isCocooned = snapshot.cocooned === true;
    const maxWindowSec = isCocooned ? PLAYER_COCOON_RESPAWN_SEC : PLAYER_DOWNED_BLEEDOUT_SEC;
    const rawRemain = isCocooned
      ? (snapshot.cocoonSec ?? PLAYER_COCOON_RESPAWN_SEC)
      : (snapshot.bleedoutSec ?? PLAYER_DOWNED_BLEEDOUT_SEC);
    const clampedRemain = Number.isFinite(rawRemain)
      ? Math.max(0, Math.min(maxWindowSec, rawRemain))
      : 0;
    const secCeil = Math.ceil(clampedRemain);
    if (secCeil !== this.lastDownedSecCeil || isCocooned !== this.lastDownedCocooned) {
      this.lastDownedSecCeil = secCeil;
      this.lastDownedCocooned = isCocooned;
      if (this.downedSecEl) {
        this.downedSecEl.textContent = `${String(secCeil)}s`;
      }
      if (this.downedTitleEl) {
        this.downedTitleEl.textContent = isCocooned ? "SLUDGE COCOON" : "DOWNED — BLEEDING OUT";
      }
      this.downedOverlayEl?.classList.toggle("cocooned", isCocooned);
    }

    const ringStep = Math.round((clampedRemain / Math.max(1, maxWindowSec)) * 100);
    if (ringStep !== this.lastDownedRingStep) {
      this.lastDownedRingStep = ringStep;
      if (this.downedRingArcEl) {
        const dashOffset = (DOWNED_RING_CIRCUMFERENCE * (1 - ringStep / 100)).toFixed(2);
        this.downedRingArcEl.setAttribute("stroke-dashoffset", dashOffset);
      }
    }

    const revPct = Math.round(Math.max(0, Math.min(1, snapshot.reviveProgress ?? 0)) * 100);
    const hasSeed = snapshot.hasSludgeSeed === true;
    let anyMateUp = false;
    for (const mate of snapshot.squadmates ?? []) {
      if (!mate.downed) {
        anyMateUp = true;
        break;
      }
    }
    const rescueText = isCocooned
      ? "SQUAD IS CUTTING YOU FREE"
      : revPct > 0
        ? `SQUAD REVIVING — ${String(revPct)}%`
        : anyMateUp
          ? "HELP IS COMING — CRAWL TO COVER"
          : "SQUAD IS DOWN";
    const nextText = hasSeed ? `${rescueText} • USE SLUDGE SEED` : rescueText;
    if (nextText !== this.lastDownedText) {
      this.lastDownedText = nextText;
      if (this.downedPromptTextEl) {
        this.downedPromptTextEl.textContent = nextText;
      }
    }
    const badgeKey = hasSeed ? snapshot.inputMode : "none";
    if (badgeKey !== this.lastDownedBadgeKey) {
      this.lastDownedBadgeKey = badgeKey;
      if (this.downedPromptBadgeEl) {
        this.downedPromptBadgeEl.textContent = "";
        if (hasSeed) {
          appendBindingBadge(
            this.downedPromptBadgeEl.ownerDocument,
            this.downedPromptBadgeEl,
            useXbox,
            "A",
            "Space",
            18,
          );
        }
      }
    }
  }

  private updateCompassPois(pois: readonly CompassPoiMarker[] | undefined): void {
    const list = pois ?? EMPTY_COMPASS_POIS;
    for (let i = 0; i < this.compassPoiSlots.length; i += 1) {
      const slot = this.compassPoiSlots[i];
      if (!slot) continue;
      const poi = i < list.length ? list[i] : undefined;
      const visible = poi !== undefined;
      if (visible !== slot.lastVisible) {
        slot.lastVisible = visible;
        slot.el.classList.toggle("visible", visible);
      }
      if (!poi) continue;
      if (poi.kind !== slot.lastKind) {
        slot.lastKind = poi.kind;
        slot.el.dataset["poiKind"] = poi.kind;
        slot.el.textContent = "";
        slot.el.appendChild(buildCompassPoiSvg(slot.el.ownerDocument, poi.kind));
      }
      const safeBearing = Number.isFinite(poi.bearingDeg) ? poi.bearingDeg : 0;
      const quantized = Math.round(safeBearing / 3) * 3 || 0;
      if (quantized !== slot.lastBearing) {
        slot.lastBearing = quantized;
        const clamped = Math.max(-90, Math.min(90, quantized));
        const offsetPx = Math.round((clamped / 90) * COMPASS_HALF_TRAVEL_PX);
        slot.el.style.transform = `translateX(${String(offsetPx)}px)`;
      }
    }
  }

  private updateSludgeEyeAndChurch(snapshot: ToxicHudSnapshot, showSniperScope: boolean): void {
    const eyePhase = snapshot.sludgeEyePhase;
    const showEye = eyePhase !== undefined && eyePhase !== "dormant" && !showSniperScope;
    if (showEye !== this.lastSludgeEyeVisible) {
      this.lastSludgeEyeVisible = showEye;
      this.sludgeEyeDialEl?.classList.toggle("visible", showEye);
    }
    if (showEye) {
      const timerCeil = Math.ceil(Math.max(0, snapshot.sludgeEyeTimerSec ?? 0));
      if (eyePhase !== this.lastSludgeEyePhase || timerCeil !== this.lastSludgeEyeTimerCeil) {
        this.lastSludgeEyePhase = eyePhase;
        this.lastSludgeEyeTimerCeil = timerCeil;
        const isCataclysm = eyePhase === "cataclysm" || snapshot.cataclysmStormActive === true;
        this.sludgeEyeDialEl?.classList.toggle("cataclysm", isCataclysm);
        if (this.sludgeEyeDialEl) {
          this.sludgeEyeDialEl.dataset["eyePhase"] = eyePhase;
        }
        const phaseIndex = eyePhase === "cataclysm" ? 4 : eyePhase === "surge" ? 3 : 2;
        for (let i = 0; i < this.sludgeEyePipEls.length; i += 1) {
          this.sludgeEyePipEls[i]?.classList.toggle("active", i < phaseIndex);
        }
        if (this.sludgeEyeLabelEl) {
          const timerSuffix = timerCeil > 0 ? ` • ${String(timerCeil)}s` : "";
          this.sludgeEyeLabelEl.textContent = `SLUDGE EYE • ${eyePhase.toUpperCase()}${timerSuffix}`;
        }
        if (this.sludgeEyeArcEl) {
          const ratio = Math.max(0.15, Math.min(1, phaseIndex / 4));
          const offset = (SLUDGE_EYE_RING_CIRCUMFERENCE * (1 - ratio)).toFixed(1);
          this.sludgeEyeArcEl.setAttribute("stroke-dashoffset", offset);
          this.sludgeEyeArcEl.setAttribute("stroke", isCataclysm ? "#DC2626" : "#F59E0B");
        }
      }
    }

    const churchWave = snapshot.churchWave ?? 0;
    if (churchWave !== this.lastChurchWave) {
      this.lastChurchWave = churchWave;
      const showChurch = churchWave > 0;
      this.churchWaveBadgeEl?.classList.toggle("visible", showChurch);
      if (showChurch && this.churchWaveBadgeEl) {
        this.churchWaveBadgeEl.textContent = `CHURCH SIEGE • WAVE ${String(churchWave)} / 3`;
      }
    }
  }

  private updateRepairSkillCheck(snapshot: ToxicHudSnapshot, useXbox: boolean): void {
    const sc = snapshot.repairSkillCheck ?? null;
    const showSc = sc !== null && sc.active;
    if (showSc !== this.lastSkillCheckVisible) {
      this.lastSkillCheckVisible = showSc;
      this.repairSkillCheckEl?.classList.toggle("visible", showSc);
    }
    if (!showSc) return;

    if (snapshot.inputMode !== this.lastSkillCheckInputMode) {
      this.lastSkillCheckInputMode = snapshot.inputMode;
      if (this.repairSkillCheckHintEl) {
        this.repairSkillCheckHintEl.textContent = useXbox
          ? "TAP A IN GREEN ZONE — FAST REPAIR"
          : "TAP SPACE IN GREEN ZONE — FAST REPAIR";
      }
    }

    const startPct = Math.round(Math.max(0, Math.min(1, sc.zoneStart)) * 100);
    const widthPct = Math.max(
      4,
      Math.round(Math.max(0, Math.min(1, sc.zoneEnd - sc.zoneStart)) * 100),
    );
    const zoneKey = `${String(startPct)}:${String(widthPct)}`;
    if (zoneKey !== this.lastSkillCheckZoneKey) {
      this.lastSkillCheckZoneKey = zoneKey;
      if (this.repairSkillCheckZoneEl) {
        this.repairSkillCheckZoneEl.style.left = `${String(startPct)}%`;
        this.repairSkillCheckZoneEl.style.width = `${String(widthPct)}%`;
      }
    }

    const cursorPx = Math.round(Math.max(0, Math.min(1, sc.cursor)) * 240);
    if (cursorPx !== this.lastSkillCheckCursorPx) {
      this.lastSkillCheckCursorPx = cursorPx;
      if (this.repairSkillCheckNeedleEl) {
        this.repairSkillCheckNeedleEl.style.transform = `translateX(${String(cursorPx)}px)`;
      }
    }

    const flashState: 0 | 1 | 2 = sc.successFlashSec > 0 ? 1 : sc.failedFlashSec > 0 ? 2 : 0;
    if (flashState !== this.lastSkillCheckFlashState) {
      this.lastSkillCheckFlashState = flashState;
      this.repairSkillCheckEl?.classList.toggle("success", flashState === 1);
      this.repairSkillCheckEl?.classList.toggle("fail", flashState === 2);
    }
  }

  private updateFortCycleStrip(snapshot: ToxicHudSnapshot, useXbox: boolean): void {
    const kind = snapshot.nearbyUnbuiltFortKind ?? null;
    const skillCheckActive = snapshot.repairSkillCheck?.active === true;
    const showStrip = kind !== null && !skillCheckActive;
    if (showStrip !== this.lastFortCycleVisible) {
      this.lastFortCycleVisible = showStrip;
      this.fortCycleStripEl?.classList.toggle("visible", showStrip);
    }
    if (!showStrip) return;

    if (snapshot.inputMode !== this.lastFortCycleInputMode) {
      this.lastFortCycleInputMode = snapshot.inputMode;
      if (this.fortCycleBadgeSlotEl) {
        const doc = this.fortCycleBadgeSlotEl.ownerDocument;
        this.fortCycleBadgeSlotEl.textContent = "";
        appendBindingBadge(doc, this.fortCycleBadgeSlotEl, useXbox, "Y", "Q", 15);
      }
    }

    if (kind !== this.lastFortCycleKind) {
      this.lastFortCycleKind = kind;
      for (const [chipKind, chipEl] of this.fortCycleChipEls) {
        chipEl.classList.toggle("active", chipKind === kind);
      }
    }

    const cost = snapshot.nearbyUnbuiltFortCost ?? FORTIFICATION_COSTS[kind];
    if (cost !== this.lastFortCycleCost) {
      this.lastFortCycleCost = cost;
      if (this.fortCycleCostEl) {
        this.fortCycleCostEl.textContent = `${String(cost)} PARTS`;
      }
    }
  }

  private updateVitalsAndVehicle(snapshot: ToxicHudSnapshot, useXbox: boolean): void {
    // 4-Heart down counter above self HP bar
    const hearts = Math.max(
      0,
      Math.min(
        PLAYER_MAX_HEARTS,
        Math.floor(
          Number.isFinite(snapshot.hearts)
            ? (snapshot.hearts ?? PLAYER_MAX_HEARTS)
            : PLAYER_MAX_HEARTS,
        ),
      ),
    );
    if (hearts !== this.lastHeartsCount) {
      this.lastHeartsCount = hearts;
      if (this.heartsRowEl) {
        this.heartsRowEl.dataset["hearts"] = String(hearts);
      }
      for (let i = 0; i < this.heartIconEls.length; i += 1) {
        this.heartIconEls[i]?.classList.toggle("filled", i < hearts);
      }
    }

    this.updatePersonalization(snapshot.personalization ?? DEFAULT_PERSONALIZATION);

    // Class emblem, tag & tactical skill name
    if (snapshot.classId !== this.lastVitalsClassId) {
      this.lastVitalsClassId = snapshot.classId;
      const classSpec = CLASS_SPECS[snapshot.classId];
      if (this.vitalsEmblemEl) {
        const doc = this.vitalsEmblemEl.ownerDocument;
        this.vitalsEmblemEl.textContent = "";
        this.vitalsEmblemEl.appendChild(buildClassIconSvg(doc, snapshot.classId, 20));
      }
      if (this.skillEmblemEl) {
        const doc = this.skillEmblemEl.ownerDocument;
        this.skillEmblemEl.textContent = "";
        this.skillEmblemEl.appendChild(buildClassIconSvg(doc, snapshot.classId, 16));
      }
      if (this.classTagEl) {
        this.classTagEl.textContent = `${classSpec.mercName} • ${classSpec.name}`;
      }
      if (this.skillNameEl) {
        this.skillNameEl.textContent = classSpec.skillName;
      }
    }

    // HP readout & sharp flat fill bar (#FFFFFF -> #E8C938 <60 -> #EF4444 <25; #38BDF8 overheal > maxHp)
    if (snapshot.hp !== this.lastVitalsHp || snapshot.maxHp !== this.lastVitalsMaxHp) {
      this.lastVitalsHp = snapshot.hp;
      this.lastVitalsMaxHp = snapshot.maxHp;
      const isOverheal = snapshot.maxHp > 0 && snapshot.hp > snapshot.maxHp;
      const hpRatio =
        snapshot.maxHp > 0 ? Math.max(0, Math.min(1, snapshot.hp / snapshot.maxHp)) : 0;
      const hpTier: "overheal" | "high" | "mid" | "low" = isOverheal
        ? "overheal"
        : snapshot.hp < 25 || hpRatio <= 0.25
          ? "low"
          : snapshot.hp < 60 || hpRatio <= 0.6
            ? "mid"
            : "high";
      if (this.hpReadoutEl) {
        this.hpReadoutEl.textContent = String(snapshot.hp);
      }
      if (this.hpFillEl) {
        this.hpFillEl.style.transform = `scaleX(${hpRatio.toFixed(3)})`;
      }
      if (hpTier !== this.lastVitalsHpTier) {
        this.lastVitalsHpTier = hpTier;
        if (this.hpReadoutEl) {
          this.hpReadoutEl.classList.toggle("overheal", hpTier === "overheal");
          this.hpReadoutEl.classList.toggle("mid", hpTier === "mid");
          this.hpReadoutEl.classList.toggle("low", hpTier === "low");
        }
        if (this.hpFillEl) {
          this.hpFillEl.classList.toggle("overheal", hpTier === "overheal");
          this.hpFillEl.classList.toggle("mid", hpTier === "mid");
          this.hpFillEl.classList.toggle("low", hpTier === "low");
        }
      }
    }

    // Medkit counter & binding cue + Sludge Seed badge
    const medkits = Math.max(
      0,
      Math.floor(Number.isFinite(snapshot.medkits) ? (snapshot.medkits ?? 1) : 1),
    );
    if (medkits !== this.lastMedkitsCount) {
      this.lastMedkitsCount = medkits;
      if (this.medkitValEl) {
        this.medkitValEl.textContent = `MED ×${String(medkits)}`;
      }
      this.medkitSlotEl?.classList.toggle("empty", medkits <= 0);
    }
    if (
      snapshot.inputMode !== this.lastMedkitInputMode ||
      snapshot.inVehicle !== this.lastMedkitInVehicle
    ) {
      this.lastMedkitInputMode = snapshot.inputMode;
      this.lastMedkitInVehicle = snapshot.inVehicle;
      if (this.medkitKeySlotEl) {
        const doc = this.medkitKeySlotEl.ownerDocument;
        this.medkitKeySlotEl.textContent = "";
        if (useXbox) {
          const pill = doc.createElement("span");
          pill.className = "tc-dpad-pill";
          pill.textContent = "D-PAD →";
          this.medkitKeySlotEl.appendChild(pill);
        } else {
          this.medkitKeySlotEl.appendChild(createKeycap(doc, snapshot.inVehicle ? "G" : "RMB+G"));
        }
      }
    }

    const hasSeed = snapshot.hasSludgeSeed === true;
    if (hasSeed !== this.lastSludgeSeedVisible) {
      this.lastSludgeSeedVisible = hasSeed;
      this.sludgeSeedBadgeEl?.classList.toggle("visible", hasSeed);
    }

    // Sludge contamination meter
    if (snapshot.sludgeContamination !== this.lastVitalsSludge) {
      this.lastVitalsSludge = snapshot.sludgeContamination;
      const showSludge = snapshot.sludgeContamination > 0;
      if (showSludge !== this.lastVitalsSludgeVisible) {
        this.lastVitalsSludgeVisible = showSludge;
        this.sludgeRowEl?.classList.toggle("visible", showSludge);
      }
      if (showSludge) {
        if (this.sludgeValEl) {
          this.sludgeValEl.textContent = `${String(snapshot.sludgeContamination)}%`;
        }
        if (this.sludgeFillEl) {
          const sRatio = Math.max(0, Math.min(1, snapshot.sludgeContamination / 100));
          this.sludgeFillEl.style.transform = `scaleX(${sRatio.toFixed(2)})`;
        }
      }
    }

    // On-foot skill badge visibility (hidden when driving so bottom-left stays compact)
    if (snapshot.inVehicle !== this.lastVitalsInVehicle) {
      this.lastVitalsInVehicle = snapshot.inVehicle;
      this.onFootRowEl?.classList.toggle("hidden", snapshot.inVehicle);
    }

    // Input binding icons for skill & grenades
    if (this.lastVitalsIconMode !== snapshot.inputMode) {
      this.lastVitalsIconMode = snapshot.inputMode;
      if (this.skillIconSlotEl) {
        const doc = this.skillIconSlotEl.ownerDocument;
        this.skillIconSlotEl.textContent = "";
        appendBindingBadge(doc, this.skillIconSlotEl, useXbox, "RB", "F", 16);
      }
      if (this.grenadeIconSlotEl) {
        const doc = this.grenadeIconSlotEl.ownerDocument;
        this.grenadeIconSlotEl.textContent = "";
        appendBindingBadge(doc, this.grenadeIconSlotEl, useXbox, "LB", "G", 16);
      }
    }

    // Skill status / cooldown
    const skillMode: 0 | 1 | 2 =
      snapshot.skillActiveSec > 0 ? 2 : snapshot.skillCooldownSec > 0 ? 1 : 0;
    const skillSec =
      skillMode === 2
        ? Math.ceil(snapshot.skillActiveSec)
        : skillMode === 1
          ? Math.ceil(snapshot.skillCooldownSec)
          : 0;
    if (skillMode !== this.lastVitalsSkillMode || skillSec !== this.lastVitalsSkillSec) {
      const modeChanged = skillMode !== this.lastVitalsSkillMode;
      this.lastVitalsSkillMode = skillMode;
      this.lastVitalsSkillSec = skillSec;
      if (modeChanged && this.skillPillEl) {
        this.skillPillEl.classList.toggle("active", skillMode === 2);
        this.skillPillEl.classList.toggle("cooldown", skillMode === 1);
      }
      if (this.skillStatusEl) {
        this.skillStatusEl.textContent =
          skillMode === 2
            ? `ACTIVE ${String(skillSec)}s`
            : skillMode === 1
              ? `COOLDOWN ${String(skillSec)}s`
              : "READY";
      }
    }

    // Active throwable (Frag / Molotov / Bait) in bottom-right sub-row
    const throwableKind: ThrowableKind =
      snapshot.equippedThrowable ?? snapshot.progress.selectedLoadout?.throwable ?? "frag";
    if (
      snapshot.grenades !== this.lastVitalsGrenades ||
      throwableKind !== this.lastVitalsThrowable
    ) {
      if (throwableKind !== this.lastVitalsThrowable && this.grenadeIconEl) {
        this.grenadeIconEl.textContent = "";
        this.grenadeIconEl.appendChild(
          buildThrowableSvg(this.grenadeIconEl.ownerDocument, throwableKind),
        );
      }
      this.lastVitalsGrenades = snapshot.grenades;
      this.lastVitalsThrowable = throwableKind;
      this.grenadePillEl?.classList.toggle("empty", snapshot.grenades <= 0);
      if (this.grenadePillEl) {
        this.grenadePillEl.dataset["throwable"] = throwableKind;
      }
      if (this.grenadeCountEl) {
        this.grenadeCountEl.textContent = `${THROWABLE_LABELS[throwableKind]} ×${String(snapshot.grenades)}`;
      }
    }

    const vehicleKind: VehicleKind = snapshot.vehicleKind ?? "maverick";

    // Vehicle auto-recovery badge
    const disabledCeil = Math.ceil(Math.max(0, snapshot.vehicleDisabledSec));
    const showRecover = !snapshot.inVehicle && disabledCeil > 0;
    if (
      showRecover !== this.lastVitalsRecoverVisible ||
      (showRecover && disabledCeil !== this.lastVitalsDisabledCeil)
    ) {
      this.lastVitalsRecoverVisible = showRecover;
      this.lastVitalsDisabledCeil = disabledCeil;
      if (this.vehicleRecoverBadgeEl) {
        this.vehicleRecoverBadgeEl.classList.toggle("visible", showRecover);
        if (showRecover) {
          this.vehicleRecoverBadgeEl.textContent = `${VEHICLE_SPECS[vehicleKind].shortName} AUTO-RECOVERING: ${String(disabledCeil)}s`;
        }
      }
    }

    // Adaptive Vehicle Telemetry (Maverick / Thunder / Ambulance)
    if (snapshot.inVehicle !== this.lastVehVisible) {
      this.lastVehVisible = snapshot.inVehicle;
      this.vehicleHudEl?.classList.toggle("visible", snapshot.inVehicle);
      this.vehBottomCenterEl?.classList.toggle("visible", snapshot.inVehicle);
    }

    if (!snapshot.inVehicle) {
      return;
    }

    const camMode: VehicleCameraMode = snapshot.vehicleCameraMode ?? "chase";
    if (vehicleKind !== this.lastVehKind || camMode !== this.lastVehCamMode) {
      this.lastVehKind = vehicleKind;
      this.lastVehCamMode = camMode;
      if (this.vehicleTitleEl) {
        this.vehicleTitleEl.textContent =
          vehicleKind === "maverick"
            ? "MAVERICK 4x4"
            : VEHICLE_SPECS[vehicleKind].name.toUpperCase();
      }
      if (this.vehicleCrewEl) {
        this.vehicleCrewEl.textContent = `DRIVER • 3 CREW • ${camMode === "cab" ? "1P" : "3P"}`;
      }
      if (this.turretGaugeItemEl) {
        this.turretGaugeItemEl.dataset["vehicleWeapon"] = VEHICLE_WEAPON_SHORT[vehicleKind];
      }
      if (this.vehicleHudEl) {
        this.vehicleHudEl.dataset["vehicleKind"] = vehicleKind;
      }
    }

    const clingerCount = Math.max(0, Math.floor(snapshot.vehicleClingerCount ?? 0));
    if (clingerCount !== this.lastVehClingerCount) {
      this.lastVehClingerCount = clingerCount;
      this.vehicleClingerEl?.classList.toggle("visible", clingerCount > 0);
      if (clingerCount > 0 && this.vehicleClingerEl) {
        this.vehicleClingerEl.textContent = `${String(clingerCount)} CLINGING — SHAKE!`;
      }
    }

    if (snapshot.vehicleSpeedKph !== this.lastVehSpeedKph) {
      this.lastVehSpeedKph = snapshot.vehicleSpeedKph;
      if (this.vehicleSpeedEl) {
        this.vehicleSpeedEl.textContent = `${String(snapshot.vehicleSpeedKph)} KPH`;
      }
    }

    // Circular SVG Radial-Progress Gauge: Hull Armor
    if (
      snapshot.vehicleArmor !== this.lastVehArmor ||
      snapshot.vehicleMaxArmor !== this.lastVehMaxArmor
    ) {
      this.lastVehArmor = snapshot.vehicleArmor;
      this.lastVehMaxArmor = snapshot.vehicleMaxArmor;
      const armorRatio =
        snapshot.vehicleMaxArmor > 0
          ? Math.max(0, Math.min(1, snapshot.vehicleArmor / snapshot.vehicleMaxArmor))
          : 0;
      const armorPct = Math.round(armorRatio * 100);
      if (this.vehicleArmorValEl) {
        this.vehicleArmorValEl.textContent = `${String(armorPct)}%`;
      }
      if (this.vehicleArmorRingEl) {
        const dashOffset = (GAUGE_CIRCUMFERENCE * (1 - armorRatio)).toFixed(1);
        this.vehicleArmorRingEl.setAttribute("stroke-dashoffset", dashOffset);
      }
      const isArmorLow = armorRatio <= 0.35;
      if (isArmorLow !== this.lastVehArmorLow) {
        this.lastVehArmorLow = isArmorLow;
        this.vehicleArmorRingEl?.classList.toggle("low", isArmorLow);
      }
    }

    // Circular SVG Radial-Progress Gauge: Fuel
    if (
      snapshot.vehicleFuel !== this.lastVehFuel ||
      snapshot.vehicleMaxFuel !== this.lastVehMaxFuel
    ) {
      this.lastVehFuel = snapshot.vehicleFuel;
      this.lastVehMaxFuel = snapshot.vehicleMaxFuel;
      const fuelRatio =
        snapshot.vehicleMaxFuel > 0
          ? Math.max(0, Math.min(1, snapshot.vehicleFuel / snapshot.vehicleMaxFuel))
          : 0;
      if (this.vehicleFuelValEl) {
        this.vehicleFuelValEl.textContent = `${String(snapshot.vehicleFuel)}%`;
      }
      if (this.vehicleFuelRingEl) {
        const dashOffset = (GAUGE_CIRCUMFERENCE * (1 - fuelRatio)).toFixed(1);
        this.vehicleFuelRingEl.setAttribute("stroke-dashoffset", dashOffset);
      }
      const isFuelLow = fuelRatio <= 0.2;
      if (isFuelLow !== this.lastVehFuelLow) {
        this.lastVehFuelLow = isFuelLow;
        this.vehicleFuelRingEl?.classList.toggle("low", isFuelLow);
      }
    }

    if (snapshot.vehicleInMud !== this.lastVehInMud) {
      this.lastVehInMud = snapshot.vehicleInMud;
      this.mudBadgeEl?.classList.toggle("visible", snapshot.vehicleInMud);
    }

    if (this.lastVehIconMode !== snapshot.inputMode) {
      this.lastVehIconMode = snapshot.inputMode;
      if (this.winchIconSlotEl) {
        const doc = this.winchIconSlotEl.ownerDocument;
        this.winchIconSlotEl.textContent = "";
        appendBindingBadge(doc, this.winchIconSlotEl, useXbox, "LT", "RMB", 16);
      }
      if (this.empIconSlotEl) {
        const doc = this.empIconSlotEl.ownerDocument;
        this.empIconSlotEl.textContent = "";
        appendBindingBadge(doc, this.empIconSlotEl, useXbox, "RB", "F", 16);
      }
    }

    const winchState: 0 | 1 | 2 = snapshot.vehicleWinchActive
      ? 2
      : snapshot.vehicleWinchAvailable
        ? 1
        : 0;
    if (winchState !== this.lastVehWinchState) {
      this.lastVehWinchState = winchState;
      if (this.winchPillEl) {
        this.winchPillEl.classList.toggle("active", winchState === 2);
        this.winchPillEl.classList.toggle("ready", winchState === 1);
      }
      if (this.winchLabelEl) {
        this.winchLabelEl.textContent =
          winchState === 2 ? "WINCHING" : winchState === 1 ? "WINCH READY" : "NO ANCHOR";
      }
    }

    const empCeil = Math.ceil(Math.max(0, snapshot.vehicleEmpCooldownSec));
    if (empCeil !== this.lastVehEmpCeil || vehicleKind !== this.lastVehEmpKind) {
      this.lastVehEmpCeil = empCeil;
      this.lastVehEmpKind = vehicleKind;
      const specialShort = VEHICLE_SPECIAL_SHORT[vehicleKind];
      if (this.empPillEl) {
        this.empPillEl.classList.toggle("ready", empCeil <= 0);
      }
      if (this.empLabelEl) {
        this.empLabelEl.textContent =
          empCeil <= 0 ? `${specialShort} READY` : `${specialShort} ${String(empCeil)}s`;
      }
    }
  }

  private updateWeaponsPanel(snapshot: ToxicHudSnapshot, useXbox: boolean): void {
    if (snapshot.inVehicle !== this.lastWepInVehicle) {
      this.lastWepInVehicle = snapshot.inVehicle;
      this.onFootWeaponsEl?.classList.toggle("hidden", snapshot.inVehicle);
      this.turretPanelEl?.classList.toggle("visible", snapshot.inVehicle);
    }

    const resolveWeaponTier = (weaponId: WeaponId): WeaponRarityTier =>
      snapshot.weaponTiers?.[weaponId] ?? getWeaponTier(snapshot.progress, weaponId);

    if (!snapshot.inVehicle) {
      const equippedSlots = snapshot.equippedSlots ?? WEAPON_ORDER;
      for (let i = 0; i < this.weaponSlotViews.length; i += 1) {
        const slot = this.weaponSlotViews[i];
        if (!slot) continue;
        const slotWeaponId = equippedSlots[i] ?? WEAPON_ORDER[i] ?? "assault-rifle";
        const slotTier = resolveWeaponTier(slotWeaponId);
        const isActive = slotWeaponId === snapshot.activeWeapon;
        if (slot.weaponId !== slotWeaponId) {
          slot.weaponId = slotWeaponId;
          slot.slotEl.dataset["weaponSlot"] = slotWeaponId;
          slot.nameEl.textContent = WEAPON_SPECS[slotWeaponId].shortName;
          slot.svgWrapEl.textContent = "";
          slot.svgWrapEl.appendChild(
            buildWeaponSilhouetteSvg(slot.svgWrapEl.ownerDocument, slotWeaponId),
          );
        }
        if (slot.lastTier !== slotTier || slot.lastActive !== isActive) {
          slot.lastTier = slotTier;
          slot.lastActive = isActive;
          slot.slotEl.classList.toggle("active", isActive);
          slot.slotEl.dataset["rarityTier"] = String(slotTier);
          slot.slotEl.style.color = isActive
            ? slotTier > 0
              ? WEAPON_RARITY_HEX[slotTier]
              : "#F4F7FA"
            : "";
        }
      }

      // Active weapon name, 5-tier rarity color (Common tier-0 = crisp white #F4F7FA, no blank pips)
      const activeTier = resolveWeaponTier(snapshot.activeWeapon);
      if (snapshot.activeWeapon !== this.lastWepActive || activeTier !== this.lastWepActiveTier) {
        this.lastWepActive = snapshot.activeWeapon;
        this.lastWepActiveTier = activeTier;
        const spec = WEAPON_SPECS[snapshot.activeWeapon];
        if (this.weaponNameEl) {
          this.weaponNameEl.textContent = spec.name;
          this.weaponNameEl.style.color =
            activeTier > 0 ? WEAPON_RARITY_HEX[activeTier] : "#F4F7FA";
        }
        if (this.weaponRarityPipsEl) {
          this.weaponRarityPipsEl.textContent = activeTier > 0 ? "♦".repeat(activeTier) : "";
          this.weaponRarityPipsEl.style.display = activeTier > 0 ? "" : "none";
          this.weaponRarityPipsEl.style.color =
            activeTier > 0 ? WEAPON_RARITY_HEX[activeTier] : "#F4F7FA";
          this.weaponRarityPipsEl.dataset["rarityTier"] = String(activeTier);
        }
      }

      // Active melee silhouette (Bat / Katana / Fire Axe)
      const equippedMelee: MeleeWeaponId =
        snapshot.equippedMelee ?? snapshot.progress.selectedLoadout?.melee ?? "wonderboy-bat";
      if (equippedMelee !== this.lastWepMelee) {
        this.lastWepMelee = equippedMelee;
        if (this.meleeSvgSlotEl) {
          this.meleeSvgSlotEl.textContent = "";
          this.meleeSvgSlotEl.appendChild(
            buildMeleeSvg(this.meleeSvgSlotEl.ownerDocument, equippedMelee),
          );
        }
      }

      // Magazine count & low-ammo indicator
      if (snapshot.mag !== this.lastWepMag || snapshot.magSize !== this.lastWepMagSize) {
        this.lastWepMag = snapshot.mag;
        this.lastWepMagSize = snapshot.magSize;
        if (this.ammoMagEl) {
          this.ammoMagEl.textContent = String(snapshot.mag);
          const lowAmmo =
            snapshot.magSize > 0 && snapshot.mag <= Math.ceil(snapshot.magSize * 0.25);
          this.ammoMagEl.classList.toggle("low", lowAmmo);
        }
      }

      // Reserve ammo count + solid crimson #DC2626 frame when reserve hits 0
      if (snapshot.reserve !== this.lastWepReserve) {
        this.lastWepReserve = snapshot.reserve;
        if (this.ammoResEl) {
          this.ammoResEl.textContent = String(snapshot.reserve);
        }
      }
      const reserveEmpty = snapshot.reserve <= 0;
      if (reserveEmpty !== this.lastWepReserveEmpty) {
        this.lastWepReserveEmpty = reserveEmpty;
        this.ammoResEl?.classList.toggle("empty-reserve", reserveEmpty);
      }

      // Reload progress bar
      const reloadPct = Math.round(Math.max(0, Math.min(1, snapshot.reloadingRatio)) * 100);
      const reloading = reloadPct > 0;
      if (reloading !== this.lastWepReloading) {
        this.lastWepReloading = reloading;
        this.reloadWrapEl?.classList.toggle("visible", reloading);
      }
      if (reloadPct !== this.lastWepReloadPct) {
        this.lastWepReloadPct = reloadPct;
        if (reloading && this.reloadFillEl) {
          this.reloadFillEl.style.transform = `scaleX(${(reloadPct / 100).toFixed(2)})`;
        }
      }

      // 3-pip melee stamina micro-bar (quantized for zero per-frame DOM churn)
      const maxStamina = Math.max(1, snapshot.maxMeleeStamina ?? 3);
      const rawStamina = Math.max(0, Math.min(maxStamina, snapshot.meleeStamina ?? maxStamina));
      const staminaStep = Math.round(rawStamina * 20);
      if (staminaStep !== this.lastMeleeStaminaStep || maxStamina !== this.lastMeleeStaminaMax) {
        this.lastMeleeStaminaStep = staminaStep;
        this.lastMeleeStaminaMax = maxStamina;
        const exhausted = rawStamina < 1;
        const pipCount = this.meleePipFillEls.length;
        for (let i = 0; i < pipCount; i += 1) {
          const fillEl = this.meleePipFillEls[i];
          if (!fillEl) {
            continue;
          }
          const pipFill = Math.max(0, Math.min(1, rawStamina - i));
          fillEl.style.transform = `scaleX(${pipFill.toFixed(2)})`;
          fillEl.classList.toggle("recharging", exhausted || (pipFill > 0 && pipFill < 1));
        }
        if (this.meleeStaminaEl) {
          this.meleeStaminaEl.dataset["staminaPips"] = String(Math.floor(rawStamina));
        }
      }
    }

    if (this.lastWeaponsHintMode !== snapshot.inputMode) {
      this.lastWeaponsHintMode = snapshot.inputMode;
      if (this.meleeHintEl) {
        const doc = this.meleeHintEl.ownerDocument;
        this.meleeHintEl.textContent = "";

        const meleeGroup = doc.createElement("span");
        meleeGroup.className = "tc-hint-inline";
        if (this.meleeSvgSlotEl) {
          meleeGroup.appendChild(this.meleeSvgSlotEl);
        }
        appendBindingBadge(doc, meleeGroup, useXbox, "B", "B", 16);
        if (this.meleeStaminaEl) {
          meleeGroup.appendChild(this.meleeStaminaEl);
        }

        const swapGroup = doc.createElement("span");
        swapGroup.className = "tc-hint-inline";
        appendBindingBadge(doc, swapGroup, useXbox, "Y", "Q", 16);
        const swapLbl = doc.createElement("span");
        swapLbl.textContent = "SWAP";
        swapGroup.appendChild(swapLbl);

        this.meleeHintEl.appendChild(meleeGroup);
        this.meleeHintEl.appendChild(swapGroup);
      }
    }

    const vehicleKind: VehicleKind = snapshot.vehicleKind ?? "maverick";
    const camMode: VehicleCameraMode = snapshot.vehicleCameraMode ?? "chase";
    const stripKey = `${snapshot.inputMode}|${vehicleKind}|${camMode}`;
    if (stripKey !== this.lastVehStripKey && this.vehControlStripEl) {
      this.lastVehStripKey = stripKey;
      const doc = this.vehControlStripEl.ownerDocument;
      this.vehControlStripEl.textContent = "";
      const items: readonly {
        readonly g: XboxGlyphId;
        readonly k: string;
        readonly label: string;
      }[] = [
        // The winch and the special have their own badges, with keys, beside the gauges.
        { g: "LS", k: "W A S D", label: "Drive" },
        { g: "RT", k: "LMB", label: VEHICLE_WEAPON_NAME[vehicleKind] },
        { g: "X", k: "R", label: "Exit" },
      ];
      for (const item of items) {
        const grp = doc.createElement("span");
        grp.className = "tc-hint-inline";
        appendBindingBadge(doc, grp, useXbox, item.g, item.k, 16);
        const lbl = doc.createElement("span");
        lbl.textContent = item.label;
        grp.appendChild(lbl);
        this.vehControlStripEl.appendChild(grp);
      }
      // 1P / 3P camera toggle cue (uses D-PAD pill in Xbox, keycap 3 in KBM)
      const camGrp = doc.createElement("span");
      camGrp.className = "tc-hint-inline";
      if (useXbox) {
        const pill = doc.createElement("span");
        pill.className = "tc-dpad-pill";
        pill.textContent = "D-PAD ↓";
        camGrp.appendChild(pill);
      } else {
        camGrp.appendChild(createKeycap(doc, "3"));
      }
      const camLbl = doc.createElement("span");
      camLbl.textContent = camMode === "cab" ? "3P Cam" : "1P Cam";
      camGrp.appendChild(camLbl);
      this.vehControlStripEl.appendChild(camGrp);
    }
  }

  private updatePauseOverlay(snapshot: ToxicHudSnapshot, useXbox: boolean): void {
    if (
      snapshot.mode !== this.lastPauseMode ||
      snapshot.operationId !== this.lastPauseOpId ||
      snapshot.classId !== this.lastPauseClassId ||
      snapshot.stage !== this.lastPauseStage
    ) {
      this.lastPauseMode = snapshot.mode;
      this.lastPauseOpId = snapshot.operationId;
      this.lastPauseClassId = snapshot.classId;
      this.lastPauseStage = snapshot.stage;
      const spec = CLASS_SPECS[snapshot.classId];
      const opSpec = OPERATION_SPECS[snapshot.operationId];
      if (this.pauseTitleEl) {
        this.pauseTitleEl.textContent =
          snapshot.mode === "hub" ? "OUTPOST PAUSED" : "MISSION PAUSED";
      }
      if (this.pauseSubEl) {
        this.pauseSubEl.textContent =
          snapshot.mode === "hub"
            ? `OUTPOST HUB • LEON'S RIDGE • ${spec.mercName.toUpperCase()} (${spec.name.toUpperCase()})`
            : `${opSpec.code}: ${opSpec.name} • ${spec.mercName.toUpperCase()} (${spec.name.toUpperCase()}) • ${getStageTagText(snapshot.stage)}`;
      }
    }

    const melee: MeleeWeaponId =
      snapshot.equippedMelee ?? snapshot.progress.selectedLoadout?.melee ?? "wonderboy-bat";
    const throwable: ThrowableKind =
      snapshot.equippedThrowable ?? snapshot.progress.selectedLoadout?.throwable ?? "frag";
    const vehicle: VehicleKind = snapshot.vehicleKind ?? "maverick";
    const guideKey = `${snapshot.inputMode}|${melee}|${throwable}|${vehicle}|${snapshot.classId}`;
    if (guideKey !== this.lastPauseGuideKey) {
      this.lastPauseGuideKey = guideKey;
      this.renderPauseGuide(useXbox, melee, throwable, vehicle, snapshot.classId);
    }

    if (this.lastPauseFocus !== snapshot.focusIndex) {
      this.lastPauseFocus = snapshot.focusIndex;
      for (let i = 0; i < this.pauseButtons.length; i += 1) {
        const focused = i === snapshot.focusIndex;
        this.pauseButtons[i]?.classList.toggle("selected", focused);
        this.pauseButtons[i]?.classList.toggle("tc-focus-ring", focused);
      }
    }

    const audioMuted = snapshot.audioMuted ?? snapshot.progress.audioMuted ?? false;
    if (audioMuted !== this.lastPauseAudioMuted) {
      this.lastPauseAudioMuted = audioMuted;
      if (this.pauseAudioValEl) {
        this.pauseAudioValEl.textContent = audioMuted ? "MUTED" : "ON";
        this.pauseAudioValEl.className = audioMuted
          ? "tc-pause-setting-val muted"
          : "tc-pause-setting-val on";
      }
    }

    const sensitivity = snapshot.lookSensitivity ?? snapshot.progress.lookSensitivity ?? "medium";
    if (sensitivity !== this.lastPauseSensitivity) {
      this.lastPauseSensitivity = sensitivity;
      if (this.pauseSensValEl) {
        this.pauseSensValEl.textContent =
          sensitivity === "low" ? "LOW" : sensitivity === "high" ? "HIGH" : "MED";
        this.pauseSensValEl.className = "tc-pause-setting-val accent";
      }
    }

    const invertY = snapshot.invertY ?? snapshot.progress.invertY ?? false;
    if (invertY !== this.lastPauseInvertY) {
      this.lastPauseInvertY = invertY;
      if (this.pauseInvertValEl) {
        this.pauseInvertValEl.textContent = invertY ? "ON" : "OFF";
        this.pauseInvertValEl.className = invertY
          ? "tc-pause-setting-val on"
          : "tc-pause-setting-val";
      }
    }

    const sfxPct = Math.round(
      Math.max(0, Math.min(1, snapshot.sfxVolume ?? snapshot.progress.sfxVolume ?? 1)) * 100,
    );
    if (sfxPct !== this.lastPauseSfxPct) {
      this.lastPauseSfxPct = sfxPct;
      if (this.pauseSfxVolValEl) {
        this.pauseSfxVolValEl.textContent = `${String(sfxPct)}%`;
      }
    }

    const musicPct = Math.round(
      Math.max(0, Math.min(1, snapshot.musicVolume ?? snapshot.progress.musicVolume ?? 1)) * 100,
    );
    if (musicPct !== this.lastPauseMusicPct) {
      this.lastPauseMusicPct = musicPct;
      if (this.pauseMusicVolValEl) {
        this.pauseMusicVolValEl.textContent = `${String(musicPct)}%`;
      }
    }

    const voicePct = Math.round(
      Math.max(0, Math.min(1, snapshot.voiceVolume ?? snapshot.progress.voiceVolume ?? 1)) * 100,
    );
    if (voicePct !== this.lastPauseVoicePct) {
      this.lastPauseVoicePct = voicePct;
      if (this.pauseVoiceVolValEl) {
        this.pauseVoiceVolValEl.textContent = `${String(voicePct)}%`;
      }
    }

    const subtitlesOn = snapshot.subtitlesEnabled ?? snapshot.progress.subtitlesEnabled ?? true;
    if (subtitlesOn !== this.lastPauseSubtitles) {
      this.lastPauseSubtitles = subtitlesOn;
      if (this.pauseSubtitlesValEl) {
        this.pauseSubtitlesValEl.textContent = subtitlesOn ? "ON" : "OFF";
        this.pauseSubtitlesValEl.className = subtitlesOn
          ? "tc-pause-setting-val on"
          : "tc-pause-setting-val";
      }
    }
  }

  private renderPauseGuide(
    useXbox: boolean,
    melee: MeleeWeaponId,
    throwable: ThrowableKind,
    vehicle: VehicleKind,
    classId: CommandoClassId,
  ): void {
    if (!this.pauseCtrlListEl || !this.pauseTipListEl) {
      return;
    }
    const doc = this.pauseCtrlListEl.ownerDocument;
    this.pauseCtrlListEl.dataset["inputMode"] = useXbox ? "xbox" : "keyboard-mouse";
    this.pauseCtrlListEl.textContent = "";
    this.pauseTipListEl.textContent = "";

    const renderSection = (
      heading: string,
      rows: readonly PauseControlRow[],
      isVehicle: boolean,
    ) => {
      const subHead = doc.createElement("div");
      subHead.className = isVehicle ? "tc-ctrl-subhead vehicle" : "tc-ctrl-subhead";
      subHead.textContent = heading;
      this.pauseCtrlListEl?.appendChild(subHead);

      for (const row of rows) {
        const rowEl = doc.createElement("div");
        rowEl.className = "tc-ctrl-row";

        const actionEl = doc.createElement("span");
        actionEl.className = "tc-ctrl-action";
        actionEl.textContent = row.action;
        rowEl.appendChild(actionEl);

        const dotsEl = doc.createElement("span");
        dotsEl.className = "tc-ctrl-dots";
        rowEl.appendChild(dotsEl);

        const keysEl = doc.createElement("span");
        keysEl.className = "tc-ctrl-keys";
        if (useXbox) {
          appendInlineHintElements(doc, keysEl, row.xboxTokens, { sizePx: 18 });
        } else {
          for (let i = 0; i < row.keyboardKeys.length; i += 1) {
            if (i > 0) {
              const sep = doc.createElement("span");
              sep.textContent = "/";
              keysEl.appendChild(sep);
            }
            const k = row.keyboardKeys[i];
            if (k) {
              keysEl.appendChild(createKeycap(doc, k));
            }
          }
        }
        rowEl.appendChild(keysEl);
        this.pauseCtrlListEl?.appendChild(rowEl);
      }
    };

    renderSection("ON FOOT", buildOnFootControlRows(melee, throwable, classId), false);
    renderSection(
      `DRIVING THE ${VEHICLE_SPECS[vehicle].shortName.toUpperCase()}`,
      buildVehicleControlRows(vehicle),
      true,
    );

    for (const tip of buildPauseTips(melee, vehicle)) {
      const item = doc.createElement("div");
      item.className = "tc-tip-item";
      item.style.borderLeftColor = tip.accentHex;

      const titleEl = doc.createElement("div");
      titleEl.className = "tc-tip-title";
      titleEl.style.color = tip.accentHex;
      titleEl.textContent = tip.title;
      item.appendChild(titleEl);

      const bodyEl = doc.createElement("div");
      bodyEl.className = "tc-tip-body";
      if (useXbox) {
        appendInlineHintElements(doc, bodyEl, tip.xboxTokens, { sizePx: 16, inline: true });
      } else {
        this.appendKeyboardHintParts(doc, bodyEl, tip.keyboardParts);
      }
      item.appendChild(bodyEl);
      this.pauseTipListEl.appendChild(item);
    }

    if (this.pauseHintsEl) {
      this.pauseHintsEl.textContent = "";
      if (useXbox) {
        appendInlineHintElements(
          doc,
          this.pauseHintsEl,
          [
            { glyph: "B" },
            " Resume   ",
            { glyph: "LS" },
            " Navigate   ",
            { glyph: "A" },
            " / ",
            { glyph: "DPAD" },
            " Adjust",
          ],
          { sizePx: 18, inline: true },
        );
      } else {
        this.appendKeyboardHintParts(doc, this.pauseHintsEl, [
          { key: "Esc" },
          " Resume   ",
          { key: "W / S" },
          " / ",
          { key: "↑ ↓" },
          " Navigate   ",
          { key: "Enter" },
          " / ",
          { key: "← →" },
          " Adjust",
        ]);
      }
    }
  }

  private updateGameOverOverlay(snapshot: ToxicHudSnapshot, useXbox: boolean): void {
    const elapsedFloor = Math.floor(Math.max(0, snapshot.stats.elapsedSec));
    const bestScore = Math.max(snapshot.progress.bestScore, snapshot.score);
    const damageRounded = Math.round(snapshot.stats.damageTaken);

    if (
      snapshot.mode !== this.lastGoMode ||
      snapshot.operationId !== this.lastGoOpId ||
      snapshot.classId !== this.lastGoClassId ||
      snapshot.rank !== this.lastGoRank ||
      snapshot.score !== this.lastGoScore ||
      bestScore !== this.lastGoBestScore ||
      snapshot.progress.bestScore !== this.lastGoProgressBestScore ||
      snapshot.stats.kills !== this.lastGoKills ||
      snapshot.stats.crits !== this.lastGoCrits ||
      snapshot.stats.roadkills !== this.lastGoRoadkills ||
      snapshot.stats.meleeKills !== this.lastGoMeleeKills ||
      elapsedFloor !== this.lastGoElapsedFloor ||
      damageRounded !== this.lastGoDamageTaken
    ) {
      this.lastGoMode = snapshot.mode;
      this.lastGoOpId = snapshot.operationId;
      this.lastGoClassId = snapshot.classId;
      this.lastGoRank = snapshot.rank;
      this.lastGoScore = snapshot.score;
      this.lastGoBestScore = bestScore;
      this.lastGoProgressBestScore = snapshot.progress.bestScore;
      this.lastGoKills = snapshot.stats.kills;
      this.lastGoCrits = snapshot.stats.crits;
      this.lastGoRoadkills = snapshot.stats.roadkills;
      this.lastGoMeleeKills = snapshot.stats.meleeKills;
      this.lastGoElapsedFloor = elapsedFloor;
      this.lastGoDamageTaken = damageRounded;

      const isVictory = snapshot.mode === "victory";
      const spec = CLASS_SPECS[snapshot.classId];
      const opSpec = OPERATION_SPECS[snapshot.operationId];
      this.gameOverCardEl?.classList.toggle("defeat", !isVictory);
      if (this.gameOverTitleEl) {
        this.gameOverTitleEl.textContent = isVictory ? "MISSION COMPLETE" : "SQUAD OVERRUN";
      }
      if (this.gameOverSubEl) {
        this.gameOverSubEl.textContent = isVictory
          ? `${opSpec.code}: ${opSpec.name} • EXTRACTION SUCCESSFUL • ${spec.mercName.toUpperCase()} (${spec.name.toUpperCase()})`
          : `${opSpec.code}: ${opSpec.name} • THE SLUDGE HORDE PREVAILED • REDEPLOY FROM OUTPOST`;
      }
      const rank: MissionRank = snapshot.rank;
      if (this.gameOverRankEl) {
        this.gameOverRankEl.textContent = rank;
        this.gameOverRankEl.className = `tc-rank-badge rank-${rank}`;
      }
      if (this.gameOverRankDiamondEl) {
        this.gameOverRankDiamondEl.style.borderColor =
          rank === "S"
            ? "#E8C938"
            : rank === "A"
              ? "#2CE66D"
              : rank === "B"
                ? "#3B82F6"
                : "#E59430";
      }
      if (this.gameOverScoreEl) {
        this.gameOverScoreEl.textContent = `${String(snapshot.score)} PTS`;
      }
      if (this.gameOverBestEl) {
        this.gameOverBestEl.textContent = `BEST SCORE: ${String(bestScore)} PTS`;
      }
      const isNewBest = snapshot.score > 0 && snapshot.score >= snapshot.progress.bestScore;
      this.gameOverNewBestEl?.classList.toggle("visible", isNewBest);

      if (this.gameOverKillsEl) this.gameOverKillsEl.textContent = String(snapshot.stats.kills);
      if (this.gameOverCritsEl) this.gameOverCritsEl.textContent = String(snapshot.stats.crits);
      if (this.gameOverRoadkillsEl) {
        this.gameOverRoadkillsEl.textContent = String(snapshot.stats.roadkills);
      }
      if (this.gameOverMeleeEl) {
        this.gameOverMeleeEl.textContent = String(snapshot.stats.meleeKills);
      }
      if (this.gameOverTimeEl) {
        this.gameOverTimeEl.textContent = formatMissionTime(elapsedFloor);
      }
      if (this.gameOverDamageEl) {
        this.gameOverDamageEl.textContent = String(damageRounded);
      }
    }

    const earnedXp = Math.max(0, Math.floor(snapshot.lastEarnedXp ?? 0));
    if (earnedXp !== this.lastGoEarnedXp) {
      this.lastGoEarnedXp = earnedXp;
      if (this.gameOverEarnedXpEl) {
        this.gameOverEarnedXpEl.textContent = `+${String(earnedXp)} CLASS XP`;
      }
    }

    const earnedSludgite = Math.max(0, Math.floor(snapshot.lastEarnedSludgite ?? 0));
    if (earnedSludgite !== this.lastGoEarnedSludgite) {
      this.lastGoEarnedSludgite = earnedSludgite;
      if (this.gameOverEarnedSludgiteEl) {
        this.gameOverEarnedSludgiteEl.textContent = `+${String(earnedSludgite)} ◆ SLUDGITE`;
      }
    }

    const debrief = snapshot.squadDebrief ?? EMPTY_DEBRIEF;
    const debriefKey = debrief
      .map(
        (d) =>
          `${d.name}:${d.classId}:${String(d.kills)}:${String(d.revives)}:${d.isPlayer ? "P" : "B"}`,
      )
      .join("|");
    if (debriefKey !== this.lastGoDebriefKey) {
      this.lastGoDebriefKey = debriefKey;
      const showDebrief = debrief.length > 0;
      this.gameOverDebriefGridEl?.classList.toggle("visible", showDebrief);
      for (let i = 0; i < this.gameOverDebriefRows.length; i += 1) {
        const slot = this.gameOverDebriefRows[i];
        if (!slot) continue;
        const entry = i < debrief.length ? debrief[i] : undefined;
        slot.rowEl.style.display = entry ? "flex" : "none";
        if (!entry) continue;
        slot.rowEl.classList.toggle("player", entry.isPlayer);
        if (entry.classId !== slot.lastClassId) {
          slot.lastClassId = entry.classId;
          slot.portraitEl.textContent = "";
          slot.portraitEl.appendChild(
            buildMercPortraitSvg(slot.rowEl.ownerDocument, classIdToPortraitKey(entry.classId), 26),
          );
        }
        slot.nameEl.textContent = entry.isPlayer ? `YOU • ${entry.name}` : entry.name;
        slot.statsEl.textContent = `${String(entry.kills)} KILLS • ${String(entry.revives)} REV`;
      }
    }

    if (snapshot.focusIndex !== this.lastGoFocus) {
      this.lastGoFocus = snapshot.focusIndex;
      for (let i = 0; i < this.gameOverButtons.length; i += 1) {
        const focused = i === snapshot.focusIndex;
        this.gameOverButtons[i]?.classList.toggle("selected", focused);
        this.gameOverButtons[i]?.classList.toggle("tc-focus-ring", focused);
      }
    }

    if (this.gameOverHintsEl && this.lastGameOverHintMode !== snapshot.inputMode) {
      this.lastGameOverHintMode = snapshot.inputMode;
      const doc = this.gameOverHintsEl.ownerDocument;
      this.gameOverHintsEl.textContent = "";
      if (useXbox) {
        appendInlineHintElements(
          doc,
          this.gameOverHintsEl,
          [
            { glyph: "DPAD" },
            " / ",
            { glyph: "LS" },
            " Choose Option   ",
            { glyph: "A" },
            " Confirm   ",
            { glyph: "B" },
            " Outpost Hub",
          ],
          { sizePx: 18, inline: true },
        );
      } else {
        this.appendKeyboardHintParts(doc, this.gameOverHintsEl, [
          { key: "W / S" },
          " / ",
          { key: "↑ ↓" },
          " Choose Option   ",
          { key: "Enter" },
          " / ",
          { key: "Click" },
          " Confirm   ",
          { key: "Esc" },
          " Outpost Hub",
        ]);
      }
    }
  }

  private appendKeyboardHintParts(
    doc: Document,
    parent: HTMLElement,
    parts: readonly TextOrKeyPart[],
  ): void {
    for (const part of parts) {
      if (typeof part === "string") {
        const span = doc.createElement("span");
        span.textContent = part;
        parent.appendChild(span);
      } else {
        parent.appendChild(createKeycap(doc, part.key, true));
      }
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    for (const cleanup of this.cleanups) {
      cleanup();
    }
    this.cleanups.length = 0;
    this.root?.remove();
    this.styleEl?.remove();
  }
}
